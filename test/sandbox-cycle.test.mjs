import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { screenshotCycle } from '../fixtures/screenshot-cycle.mjs';

test('the public cycle completes in a JSON-only JS sandbox without structuredClone', async () => {
  // n8n's default JS runner does not expose this Node/browser global.
  // Exercise the public cycle, not internal helper calls or workflow node layout.
  const core = (await readFile(new URL('../src/coordinator.mjs', import.meta.url), 'utf8')).replace(/^export /gm, '');
  const rows = new Map();
  const tables = {
    async get(table, key) { return JSON.parse(JSON.stringify(rows.get(`${table}/${key}`) ?? [])); },
    async upsert(table, key, row) { rows.set(`${table}/${key}`, [JSON.parse(JSON.stringify(row))]); return [row]; },
  };
  const result = await vm.runInNewContext(`${core}\nrunCycle(input, {tables});`, { input: screenshotCycle(), tables, structuredClone: undefined }, { timeout: 1000 });
  assert.equal(result.status, 'preview-ready');
  assert.equal(result.events.length, 1);
  assert.equal(result.calendarPlan[0].payload.start.date, '2026-12-15');
  assert.equal(result.calendarPlan[0].payload.end.date, '2026-12-16');
});
