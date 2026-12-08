import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runCycle } from '../src/coordinator.mjs';
import { screenshotCycle } from '../fixtures/screenshot-cycle.mjs';

function memoryTables() {
  const data = new Map();
  return {
    async get(table, key) { return structuredClone(data.get(`${table}/${key}`) ?? []); },
    async upsert(table, key, row) { data.set(`${table}/${key}`, [structuredClone(row)]); return [row]; },
  };
}

test('one complete labelled announcement persists one Event and previews the screenshot Calendar dates and distinct ticket periods', async () => {
  const result = await runCycle(screenshotCycle(), { tables: memoryTables() });
  const expected = JSON.parse(await readFile(new URL('../outputs/calendar-preview.json', import.meta.url)));
  assert.equal(result.events.length, 1);
  assert.equal(result.reviewItems.length, 0);
  const payload = result.calendarPlan[0].payload;
  assert.equal(payload.summary, expected.payload.summary);
  assert.deepEqual(payload.start, { date: '2026-12-15' });
  assert.deepEqual(payload.end, { date: '2026-12-16' });
  assert.equal(payload.location, 'SHIBUYA WWW X');
  assert.match(payload.description, /開場／開演：18:15／19:00/);
  assert.match(payload.description, /前方抽選：11月14日14:00〜11月23日23:59/);
  assert.match(payload.description, /一般発売：11月27日20:00〜12月15日19:00/);
  assert.equal(result.events[0].scheduleSegments.some(s => s.end), false);
  assert.equal(result.events[0].fields.title.evidence.sourcePostId, 'screenshot:1000137090.jpg');
  assert.equal(result.queue[0].status, 'preview-ready');
});

test('an extraction cannot introduce its own Event identity and is retained for review', async () => {
  const input = screenshotCycle();
  input.extraction.events[0].id = 'invented-event';
  const result = await runCycle(input, { tables: memoryTables() });
  assert.equal(result.status, 'review');
  assert.equal(result.events.length, 0);
  assert.equal(result.calendarPlan.length, 0);
  assert.equal(result.queue[0].status, 'review');
  assert.match(result.reviewItems[0].reason, /unsupported-event-property/);
});

test('a ticket-sale closing time cannot become the show time even when quoted exactly', async () => {
  const input = screenshotCycle();
  input.extraction.events[0].fields.show = {
    raw: '19:00', normalized: '19:00', evidence: {
      sourcePostId: input.posts[0].id, sourceUrl: null, modality: 'text', extractionRun: input.extraction.runId,
      quote: '一般発売：11月27日20:00〜12月15日19:00', derivation: null,
    },
  };
  const result = await runCycle(input, { tables: memoryTables() });
  assert.equal(result.status, 'review');
  assert.equal(result.calendarPlan.length, 0);
  assert.match(result.reviewItems[0].reason, /unsupported-time-role:show/);
});

test('an existing Event mapping from another source is held for review', async () => {
  const tables = memoryTables();
  const input = screenshotCycle();
  const first = await runCycle(input, { tables });
  const existing = await tables.get('Events', first.events[0].id);
  const payload = JSON.parse(existing[0].payload_json);
  payload.sourceId = 'another-source';
  existing[0].payload_json = JSON.stringify(payload);
  await tables.upsert('Events', first.events[0].id, existing[0]);
  const result = await runCycle(input, { tables });
  assert.equal(result.status, 'review');
  assert.match(result.reviewItems[0].reason, /event-ownership-mismatch/);
  assert.equal(result.calendarPlan.length, 0);
});

test('a failed Event write retains its frozen work and resumes without advancing the Sync State', async () => {
  const tables = memoryTables();
  const persist = tables.upsert;
  let fail = true;
  tables.upsert = async (table, key, row) => {
    if (table === 'Events' && fail) throw new Error('capacity limit');
    return persist(table, key, row);
  };
  const input = screenshotCycle();
  const failed = await runCycle(input, { tables });
  assert.equal(failed.status, 'halted');
  assert.equal(failed.error, 'capacity limit');
  assert.equal(failed.syncState, null);
  assert.equal(failed.events.length, 0);
  assert.equal(failed.resumeState.pending.table, 'Events');
  fail = false;
  const changedInput = screenshotCycle();
  changedInput.extraction.events = [];
  const resumed = await runCycle(changedInput, { tables, resumeState: JSON.parse(JSON.stringify(failed.resumeState)) });
  assert.equal(resumed.status, 'preview-ready');
  assert.equal(resumed.events.length, 1);
  assert.equal(resumed.calendarPlan[0].payload.start.date, '2026-12-15');
});

// Validation regressions at the same approved cycle seam.
for (const [name, change] of [
  ['fabricated source ID', i => { i.extraction.events[0].fields.venue.evidence.sourcePostId = 'not-in-source'; }],
  ['unmatched quote', i => { i.extraction.events[0].fields.title.evidence.quote = 'made up'; }],
  ['unsupported normalized value', i => { i.extraction.events[0].fields.venue.normalized = 'Different venue'; }],
  ['invalid calendar date', i => { i.posts[0].text = i.posts[0].text.replace('2026年12月15日', '2026年2月30日'); const f = i.extraction.events[0].fields.date; f.raw = '2026年2月30日'; f.normalized = '2026-02-30'; f.evidence.quote = '日程：2026年2月30日'; }],
  ['missing critical date', i => { delete i.extraction.events[0].fields.date; }],
  ['missing attendance time', i => { delete i.extraction.events[0].fields.show; }],
]) test(`${name} is a persistent Review Item with no Calendar plan`, async () => {
  const input = screenshotCycle(); change(input);
  const result = await runCycle(input, { tables: memoryTables() });
  assert.equal(result.status, 'review');
  assert.equal(result.reviewItems.length, 1);
  assert.equal(result.queue[0].status, 'review');
  assert.equal(result.events.length, 0);
  assert.equal(result.calendarPlan.length, 0);
});

test('replaying the same complete announcement preserves its Event identity and all-day dates', async () => {
  const tables = memoryTables();
  const first = await runCycle(screenshotCycle(), { tables });
  const second = await runCycle(screenshotCycle(), { tables });
  assert.equal(second.events.length, 1);
  assert.equal(second.events[0].id, first.events[0].id);
  assert.deepEqual(second.calendarPlan, first.calendarPlan);
});
