import { mkdir, writeFile } from 'node:fs/promises';
import { ollamaAdapter } from '../src/ollama.mjs';
import { compareTextModels } from './lib/model-comparison.mjs';
import { sampleLocalResources } from './lib/local-resources.mjs';

const base = 'http://127.0.0.1:11434/api', transport = ollamaAdapter();
const safe = operation => async (...args) => { try { return await operation(...args); } catch (error) { return { error: error.message }; } };
const api = {
  ps: safe(() => transport.ps({ method: 'GET', url: `${base}/ps` })),
  tags: safe(() => transport.tags({ method: 'GET', url: `${base}/tags` })),
  show: safe(async model => {
    const response = await transport.show({ method: 'POST', url: `${base}/show`, body: { model } });
    return { ...response, body: { capabilities: response.body.capabilities, thinking: response.body.thinking, details: response.body.details, contextMetadata: Object.fromEntries(Object.entries(response.body.model_info ?? {}).filter(([key]) => /context_length|block_count|embedding_length/.test(key))) } };
  }),
  extract: safe(request => transport.extract(request)),
  unload: safe(request => transport.unload(request)),
};
const runtime = await safe(() => transport.version({ method: 'GET', url: `${base}/version` }))();
const report = await compareTextModels({ api, snapshot: sampleLocalResources, notify: message => process.stderr.write(message + '\n') });
report.runtime = runtime;
report.metricSources = { gpu: 'nvidia-smi whole-card total/used/free MiB; other apps included', ram: 'CIM process parent/name graph and Get-Process WorkingSet64/PrivateMemorySize64; shared pages may double-count', systemRam: 'node os total/free bytes', admission: 'Installed disk size minus GPU headroom after512MiB reserve, plus2GiB host reserve. Conservative policy only; not a model-memory prediction.' };
const number = value => Number.isFinite(value) ? value.toFixed(2) : '—';
const lines = ['# Local text-model comparison / 本機文字模型比較', '', `Run status: **${report.status}**. Fixture: one screenshot transcription, not actual X.`, '', '| Model | Status | Cold s | Resident warm s | Correct labelled fields | Sampled whole-GPU peak MiB |', '| --- | --- | ---: | ---: | --- | ---: |'];
for (const model of report.models) {
  const cold = model.runs.find(run => run.kind === 'cold'), warm = model.runs.find(run => run.kind === 'warm');
  lines.push(`| ${model.name} | ${model.status} | ${number(cold?.durationMs / 1000)} | ${number(warm?.durationMs / 1000)} | ${cold?.evaluation ? `${cold.evaluation.correctFields}/${cold.evaluation.expectedFields}` : '— (未量度)'} | ${model.metrics?.sampledWholeGpuPeakMiB ?? '—'} |`);
}
lines.push('', 'A resource-held model was not loaded and has no accuracy/latency score. A measured result may still fail independent extraction validation. Source quotes and ticket periods are validated by the existing coordinator.', '資源不足嘅模型唔會載入，亦唔會填上準確度或延遲分數。實際跑過亦要再經抽取驗證。', '', 'Production Qwen configuration, native workflow allowlist, X/Google connections and vision remain unchanged. Candidate requests share the baseline prompt/schema/context, with the installed model’s supported minimum-thinking setting.', '正式設定保持原狀；比較只用相同提示、schema 同上下文，思考設定按實際模型支援值。', '', 'See text-model-comparison.json for actual settings, admission policy, measurements, validation and cleanup evidence. This one example cannot establish real-X accuracy or a false-merge rate.');
await mkdir(new URL('../outputs/', import.meta.url), { recursive: true });
await writeFile(new URL('../outputs/text-model-comparison.json', import.meta.url), JSON.stringify(report, null, 2) + '\n');
await writeFile(new URL('../outputs/text-model-comparison.md', import.meta.url), lines.join('\n') + '\n');
console.log(JSON.stringify({ status: report.status, models: report.models.map(({ name, status, preflight, runs, metrics, after }) => ({ name, status, preflight, runs: runs.map(({ kind, durationMs, evaluation }) => ({ kind, durationMs, evaluation })), metrics, after })) }, null, 2));
