import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareTextModels } from '../scripts/lib/model-comparison.mjs';
import { screenshotCycle } from '../fixtures/screenshot-cycle.mjs';

const GiB = 1024 ** 3;
const fixture = screenshotCycle();
const output = { events: fixture.extraction.events.map(e => ({ ...e, fields: Object.fromEntries(Object.entries(e.fields).map(([k, v]) => [k, { raw: v.raw, sourcePostId: v.evidence.sourcePostId, quote: v.evidence.quote }])), ticketSales: e.ticketSales.map(s => Object.fromEntries(Object.entries(s).map(([k, v]) => [k, { raw: v.raw, sourcePostId: v.evidence.sourcePostId, quote: v.evidence.quote }])))})), dispositions: fixture.posts.map(p => ({ sourcePostId: p.id, status: 'event', eventIndexes: [0], reason: '' })) };
function environment(freeGiB = 32) {
  const calls = []; let resident = [];
  const api = {
    async ps() { return { statusCode: 200, body: { models: resident.map(name => ({ name })) } }; },
    async tags() { return { statusCode: 200, body: { models: [{ name: 'qwen3.5:9b-q4_K_M', size: 6 * GiB }, { name: 'gpt-oss:20b', size: 13 * GiB }] } }; },
    async show(name) { return { statusCode: 200, body: { capabilities: ['completion', 'thinking'], thinking: { values: name.startsWith('qwen') ? [false, true] : ['low', 'medium', 'high'] } } }; },
    async extract(request) { resident = [request.body.model]; calls.push(['extract', request.body.model, request.body.think]); return { statusCode: 200, body: { done: true, done_reason: 'stop', message: { content: JSON.stringify(output) } } }; },
    async unload(request) { resident = []; calls.push(['unload', request.body.model]); return { statusCode: 200, body: { done: true } }; },
  };
  const snapshot = async label => ({ at: new Date().toISOString(), label, systemFreeBytes: freeGiB * GiB, systemTotalBytes: 32 * GiB, gpu: 'Test GPU, 8192, 2048, 6144', processRam: [] });
  return { api, snapshot, calls };
}
test('a low-headroom comparison measures the baseline but leaves the larger candidate unmeasured', async () => {
  const env = environment(7);
  const report = await compareTextModels(env);
  assert.equal(report.status, 'partial');
  assert.equal(report.models[0].status, 'measured');
  assert.equal(report.models[0].runs[0].evaluation.eventCorrect, true);
  assert.equal(report.models[1].status, 'resource-held');
  assert.equal(report.models[1].runs.length, 0);
  assert.equal(report.models[1].metrics, null);
  assert.equal(env.calls.some(c => c[0] === 'extract' && c[1] === 'gpt-oss:20b'), false);
});
test('supported minimum-thinking settings are compared sequentially and each owned model is unloaded', async () => {
  const env = environment();
  const report = await compareTextModels(env);
  assert.equal(report.status, 'complete');
  assert.ok(report.models.every(model => model.runs.length === 2 && model.runs.every(run => run.evaluation.eventCorrect)));
  assert.deepEqual(env.calls, [['extract', 'qwen3.5:9b-q4_K_M', false], ['extract', 'qwen3.5:9b-q4_K_M', false], ['unload', 'qwen3.5:9b-q4_K_M'], ['extract', 'gpt-oss:20b', 'low'], ['extract', 'gpt-oss:20b', 'low'], ['unload', 'gpt-oss:20b']]);
});
test('an unrelated resident model holds the comparison without inference or unloading', async () => {
  const env = environment(); env.api.ps = async () => ({ statusCode: 200, body: { models: [{ name: 'user-model' }] } });
  const report = await compareTextModels(env);
  assert.equal(report.status, 'held');
  assert.deepEqual(env.calls, []);
});

test('an incomplete inference is not reported as a measured candidate or retried warm', async () => {
  const env = environment();
  const extract = env.api.extract;
  env.api.extract = async request => { await extract(request); return { statusCode: 500, body: { error: 'runtime failed' } }; };
  const report = await compareTextModels(env);
  assert.equal(report.status, 'partial');
  assert.ok(report.models.every(model => model.status === 'failed' && model.runs.length === 1 && model.runs[0].evaluation === null));
  assert.equal(env.calls.filter(call => call[0] === 'unload').length, 2);
});
test('a failed owned inference is cleaned up and a failed unload prevents the next candidate', async () => {
  const env = environment();
  env.api.extract = async request => { env.calls.push(['extract', request.body.model]); throw new Error('runtime failed'); };
  env.api.unload = async request => { env.calls.push(['unload', request.body.model]); return { error: 'cannot unload' }; };
  env.api.ps = async () => ({ statusCode: 200, body: { models: env.calls.length ? [{ name: 'qwen3.5:9b-q4_K_M' }] : [] } });
  const report = await compareTextModels(env);
  assert.equal(report.status, 'held');
  assert.equal(report.models[0].status, 'cleanup-held');
  assert.equal(report.models[0].runs[0].evaluation, null);
  assert.equal(report.models.length, 1);
  assert.deepEqual(env.calls, [['extract', 'qwen3.5:9b-q4_K_M'], ['unload', 'qwen3.5:9b-q4_K_M']]);
});
