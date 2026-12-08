import { extractionRequest, evaluateExtraction } from './benchmark-fixture.mjs';

const GiB = 1024 ** 3;
const MODEL_NAMES = ['qwen3.5:9b-q4_K_M', 'gpt-oss:20b'];
function gpuMemory(snapshot) {
  if (typeof snapshot.gpu !== 'string' || snapshot.gpu.split('\n').length !== 1) return null;
  const [total, used, free] = snapshot.gpu.split(',').slice(-3).map(Number);
  return [total, used, free].every(Number.isFinite) ? { totalMiB: total, usedMiB: used, freeBytes: free * 1024 ** 2 } : null;
}
function admission(snapshot, size) {
  const gpu = gpuMemory(snapshot);
  if (!gpu || !Number.isFinite(snapshot.systemFreeBytes) || !Number.isFinite(size) || size <= 0) return { allowed: false, reason: 'resource-metrics-unavailable' };
  const gpuReserveBytes = 512 * 1024 ** 2, hostReserveBytes = 2 * GiB;
  const policyHostBudgetBytes = Math.max(0, size - Math.max(0, gpu.freeBytes - gpuReserveBytes)) + hostReserveBytes;
  return { allowed: snapshot.systemFreeBytes >= policyHostBudgetBytes, reason: snapshot.systemFreeBytes >= policyHostBudgetBytes ? null : 'insufficient-conservative-headroom', availableHostBytes: snapshot.systemFreeBytes, policyHostBudgetBytes, modelDiskBytes: size, gpu, gpuReserveBytes, hostReserveBytes, interpretation: 'Conservative admission policy using installed file size; NOT a prediction of actual resident model RAM or a guarantee of fit.' };
}
function summary(samples) {
  const gpu = samples.map(gpuMemory).filter(Boolean), processes = samples.flatMap(s => Array.isArray(s.processRam) ? s.processRam : s.processRam?.ProcessName ? [s.processRam] : []);
  const runners = processes.filter(p => /llama|ggml|runner/i.test(p.ProcessName));
  return { wholeGpuBaselineMiB: gpu[0]?.usedMiB ?? null, sampledWholeGpuPeakMiB: gpu.length ? Math.max(...gpu.map(g => g.usedMiB)) : null, runnerPeakWorkingSetBytes: runners.length ? Math.max(...runners.map(p => p.WorkingSet64)) : null, runnerPeakPrivateCommitBytes: runners.length ? Math.max(...runners.map(p => p.PrivateMemorySize64)) : null, minimumSystemFreeBytes: samples.length ? Math.min(...samples.map(s => s.systemFreeBytes)) : null };
}
function retainedResponse(response) {
  const copy = JSON.parse(JSON.stringify(response));
  if (copy.body?.message?.thinking != null) { copy.thinkingContentOmitted = true; delete copy.body.message.thinking; }
  return copy;
}

// Operator benchmark boundary; api and snapshot represent external runtime/OS I/O.
export async function compareTextModels({ api, snapshot, sampleIntervalMs = 2000, notify = () => {} }) {
  const report = { version: 1, startedAt: new Date().toISOString(), scope: 'screenshot-derived text only; no actual X, Calendar write or production model switch', status: 'complete', context: 8192, predict: 2500, sampleIntervalMs, models: [], limits: 'Whole-GPU/system samples include other applications; sampled peaks can miss transients. Private commit is not resident RAM. No actual-X accuracy or false-merge rate is established.' };
  const before = await api.ps();
  if (before.statusCode !== 200 || !Array.isArray(before.body?.models) || before.body.models.length) return { ...report, status: 'held', reason: 'runtime-unavailable-or-unowned-resident-model' };
  const tags = await api.tags();
  if (tags.statusCode !== 200 || !Array.isArray(tags.body?.models)) return { ...report, status: 'held', reason: 'installed-model-list-unavailable' };
  const request = await extractionRequest();
  for (const name of MODEL_NAMES) {
    const candidate = { name, status: 'unmeasured', runs: [], metrics: null, samples: [] };
    report.models.push(candidate);
    const installed = tags.body?.models?.find(model => model.name === name);
    if (!installed) { candidate.status = 'not-installed'; continue; }
    const metadata = await api.show(name);
    candidate.metadata = metadata.body;
    const values = metadata.body?.thinking?.values;
    if (metadata.statusCode !== 200 || !metadata.body?.capabilities?.includes('completion') || !Array.isArray(values) || (!values.includes(false) && !values.includes('low'))) { candidate.status = 'unsupported-capabilities'; continue; }
    candidate.think = values.includes(false) ? false : 'low';
    const current = await api.ps();
    if (current.statusCode !== 200 || !Array.isArray(current.body?.models) || current.body.models.length) { candidate.status = 'residency-held'; report.status = 'held'; break; }
    const baseline = await snapshot(`${name}:baseline`);
    candidate.samples.push(baseline);
    candidate.preflight = admission(baseline, installed.size);
    if (!candidate.preflight.allowed) { candidate.status = 'resource-held'; notify(`${name}: held by resource policy`); continue; }
    const prepared = JSON.parse(JSON.stringify(request));
    prepared.body.model = name; prepared.body.think = candidate.think;
    candidate.request = prepared;
    let owned = false, timer, activeSample = Promise.resolve();
    try {
      timer = setInterval(() => { activeSample = activeSample.then(async () => { try { candidate.samples.push(await snapshot(`${name}:during`)); } catch (error) { candidate.samples.push({ unavailable: String(error) }); } }); }, sampleIntervalMs);
      for (const kind of ['cold', 'warm']) {
        owned = true;
        const started = performance.now();
        let response;
        try { response = await api.extract(prepared); } catch (error) { response = { error: String(error) }; }
        const durationMs = performance.now() - started;
        const residency = await api.ps();
        const evaluation = response.statusCode === 200 && response.body?.done === true ? await evaluateExtraction(response) : null;
        candidate.runs.push({ kind, durationMs, response: retainedResponse(response), residency, evaluation });
        candidate.samples.push(await snapshot(`${name}:${kind}-after`));
        notify(`${name}: ${kind} ${Math.round(durationMs)}ms`);
        if (response.error || response.statusCode !== 200 || response.body?.done !== true) throw new Error('Inference did not return a completed successful response');
        if (!residency.body?.models?.some(model => model.name === name) || residency.body.models.some(model => model.name !== name)) throw new Error('Cannot establish sole resident model for a warm run');
      }
      candidate.status = 'measured';
    } catch (error) { candidate.status = 'failed'; candidate.error = String(error); }
    finally {
      clearInterval(timer); await activeSample;
      if (owned) {
        try { candidate.unload = await api.unload({ method: 'POST', url: 'http://127.0.0.1:11434/api/generate', body: { model: name, keep_alive: 0 } }); } catch (error) { candidate.unload = { error: String(error) }; }
        try { candidate.after = await api.ps(); } catch (error) { candidate.after = { error: String(error) }; }
      }
      candidate.metrics = summary(candidate.samples.filter(s => !s.unavailable));
    }
    if (candidate.after?.statusCode !== 200 || !Array.isArray(candidate.after.body?.models) || candidate.after.body.models.length) { candidate.status = 'cleanup-held'; report.status = 'held'; break; }
  }
  if (report.status !== 'held' && report.models.some(model => model.status !== 'measured')) report.status = 'partial';
  report.finishedAt = new Date().toISOString();
  return report;
}
