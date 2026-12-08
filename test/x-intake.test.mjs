import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runCycle } from '../src/coordinator.mjs';

function memoryTables() {
  const data = new Map();
  return {
    async get(table, key) { return structuredClone(data.get(`${table}/${key}`) ?? []); },
    async upsert(table, key, row) { data.set(`${table}/${key}`, [structuredClone(row)]); return [row]; },
  };
}
function input() {
  return { version: 1, namespace: 'test', sourceId: 'sukiiro_drop', cycleId: 'intake-1', retrievedAt: '2026-12-03T03:00:00Z',
    intake: { kind: 'x', accountId: '1234567890123456789', contract: {
      verified: true, fieldsParameter: 'tweet.fields', longTextPath: 'note_tweet.text', referencesField: 'referenced_tweets', editHistoryField: 'edit_history_tweet_ids',
    }, bounds: { maxPages: 3, maxPosts: 100, pageSize: 5, startTime: '2026-11-03T00:00:00Z' } } };
}
const resolveAccount = async () => ({ statusCode: 200, body: { data: { id: '1234567890123456789', username: 'sukiiro_drop' } } });
const page = (data, nextToken) => ({ statusCode: 200, headers: {}, body: { data: data.map(p => ({ author_id: '1234567890123456789', ...p })), meta: nextToken ? { next_token: nextToken } : {}, includes: { media: [{ media_key: 'photo-1', type: 'photo', url: 'https://pbs.twimg.com/media/original.jpg', alt_text: 'timetable' }] } } });

test('X pages retain precision-safe complete text, original media and references as one frozen durable batch', async () => {
  const tables = memoryTables(), requests = [];
  const pages = [page([{ id: '9007199254740993123', author_id: '1234567890123456789', text: 'short…', note_tweet: { text: 'ライブ情報 2026年12月15日 開演：19:00' }, attachments: { media_keys: ['photo-1'] }, referenced_tweets: [{ type: 'quoted', id: '9007199254740993001' }], edit_history_tweet_ids: ['9007199254740993100', '9007199254740993123'] }], 'older'), page([{ id: '9007199254740993002', text: '追加情報' }])];
  const result = await runCycle(input(), { tables, source: { resolveAccount, async fetchPage(request) { requests.push(request); return pages.shift(); } } });
  assert.equal(result.status, 'text-ready');
  assert.equal(result.frozenBatch.posts.length, 2);
  assert.equal(result.frozenBatch.posts[0].id, '9007199254740993123');
  assert.equal(result.frozenBatch.posts[0].text, 'ライブ情報 2026年12月15日 開演：19:00');
  assert.equal(result.frozenBatch.posts[0].originalPayload.text, 'short…');
  assert.equal(result.frozenBatch.posts[0].textPath, 'note_tweet.text');
  assert.equal(result.frozenBatch.posts[0].media[0].url, 'https://pbs.twimg.com/media/original.jpg');
  assert.equal(result.frozenBatch.posts[0].references[0].id, '9007199254740993001');
  assert.deepEqual(result.frozenBatch.posts[0].editHistory, ['9007199254740993100', '9007199254740993123']);
  assert.equal(result.syncState.completedCursor, '9007199254740993123');
  assert.equal(result.syncState.paginationCheckpoint, null);
  assert.equal(requests[1].query.pagination_token, 'older');
  assert.equal(requests[1].query.since_id, undefined);
  assert.equal(result.calendarPlan.length, 0);
  const replay = await runCycle({ ...input(), cycleId: 'another-run' }, { tables, source: { resolveAccount, async fetchPage() { throw new Error('must use retained batch'); } } });
  assert.deepEqual(replay.frozenBatch, result.frozenBatch);
});

test('a 429 retains the pagination window, honors retry-after, and a fresh run resumes only after the retained retry time', async () => {
  const tables = memoryTables();
  const pages = [page([{ id: '9007199254740993123', text: 'ライブ情報' }], 'older'), { statusCode: 429, headers: { 'retry-after': '120' }, body: { title: 'Too Many Requests' } }];
  const paused = await runCycle(input(), { tables, source: { resolveAccount, async fetchPage() { return pages.shift(); } } });
  assert.equal(paused.status, 'retry');
  assert.equal(paused.syncState.completedCursor, null);
  assert.equal(paused.syncState.paginationCheckpoint, 'older');
  assert.equal(paused.syncState.retryAt, '2026-12-03T03:02:00.000Z');
  assert.equal(paused.frozenBatch, null);
  const early = await runCycle({ ...input(), cycleId: 'early' }, { tables, source: { resolveAccount, async fetchPage() { throw new Error('must respect retry time'); } } });
  assert.equal(early.status, 'retry');
  const later = input(); later.retrievedAt = '2026-12-03T03:02:01Z';
  const recovered = await runCycle(later, { tables, source: { resolveAccount, async fetchPage(request) {
    assert.equal(request.query.pagination_token, 'older');
    return page([{ id: '9007199254740993001', text: '追加情報' }]);
  } } });
  assert.equal(recovered.status, 'text-ready');
  assert.deepEqual(recovered.frozenBatch.sourcePostIds, ['9007199254740993123', '9007199254740993001']);
  assert.equal(recovered.syncState.retryAt, null);
});

test('an expired token restarts from the committed mark, deduplicates replay, and follows even an empty page with a next token', async () => {
  const tables = memoryTables(), requests = [];
  await tables.upsert('Sync State', 'sukiiro_drop', { key: 'sukiiro_drop', source_id: 'sukiiro_drop', status: 'idle', payload_json: JSON.stringify({ version: 1, sourceId: 'sukiiro_drop', completedCursor: '9007199254740993000', paginationCheckpoint: null }) });
  const pages = [page([{ id: '9007199254740993123', text: 'ライブ情報' }], 'expired'),
    { statusCode: 400, body: { title: 'Invalid Request', detail: 'The pagination_token is invalid or expired' } },
    page([{ id: '9007199254740993123', text: 'ライブ情報' }], 'again'), page([], 'empty-page-next'), page([{ id: '9007199254740993001', text: '追加情報' }])];
  const i = input(); i.intake.bounds.maxPages = 8;
  const result = await runCycle(i, { tables, source: { resolveAccount, async fetchPage(request) { requests.push(request); return pages.shift(); } } });
  assert.equal(result.status, 'text-ready');
  assert.deepEqual(result.frozenBatch.sourcePostIds, ['9007199254740993123', '9007199254740993001']);
  assert.equal(requests[2].query.pagination_token, undefined);
  assert.equal(requests[2].query.since_id, '9007199254740993000');
  assert.equal(requests[4].query.pagination_token, 'empty-page-next');
  assert.equal(result.syncState.completedCursor, '9007199254740993123');
});

test('an image announcement keeps a persistent deferred vision job and critical-field Review Item through restart', async () => {
  const tables = memoryTables();
  const result = await runCycle(input(), { tables, source: { resolveAccount, async fetchPage() { return page([{ id: '9007199254740993123', text: 'ライブ情報 詳細は画像をご確認ください', attachments: { media_keys: ['photo-1'] } }]); } } });
  assert.equal(result.status, 'text-ready');
  assert.equal(result.reviewItems[0].reason, 'image-dependent-critical-fields');
  assert.equal(result.queue.find(j => j.kind === 'vision').status, 'deferred');
  assert.equal(result.queue.find(j => j.kind === 'vision').media[0].url, 'https://pbs.twimg.com/media/original.jpg');
  assert.equal(result.calendarPlan.length, 0);
  const replay = await runCycle(input(), { tables });
  assert.equal(replay.reviewItems[0].reason, 'image-dependent-critical-fields');
  assert.equal(replay.queue.find(j => j.kind === 'vision').id, result.queue.find(j => j.kind === 'vision').id);
});


test('the configured username is resolved before collection and a mismatched account is persistently held', async () => {
  const tables = memoryTables();
  const result = await runCycle(input(), { tables, source: {
    async resolveAccount(request) {
      assert.equal(request.url, 'https://api.x.com/2/users/by/username/sukiiro_drop');
      return { statusCode: 200, body: { data: { id: '1234567890123456790', username: 'sukiiro_drop' } } };
    },
    async fetchPage() { throw new Error('must not collect mismatched account'); },
  } });
  assert.equal(result.status, 'review');
  assert.equal(result.reviewItems[0].reason, 'x-resolved-account-mismatch');
  assert.equal(result.syncState.completedCursor, null);
  assert.equal(result.frozenBatch, null);
});

test('capacity retains the complete returned page and holds the window without splitting a text batch or advancing its watermark', async () => {
  const tables = memoryTables();
  const i = input(); i.intake.bounds.maxPosts = 5;
  const pages = [page(Array.from({ length: 5 }, (_, n) => ({ id: `90071992547409931${20 + n}`, text: 'ライブ情報' })), 'older'), page([{ id: '9007199254740993001', text: '追加情報' }])];
  const result = await runCycle(i, { tables, source: { resolveAccount, async fetchPage() { return pages.shift(); } } });
  assert.equal(result.status, 'review');
  assert.equal(result.reviewItems[0].reason, 'intake-capacity-exceeded');
  assert.equal(result.reviewItems[0].sourcePostIds.length, 6);
  assert.equal(result.syncState.completedCursor, null);
  assert.equal(result.syncState.paginationCheckpoint, 'older');
  assert.equal(result.frozenBatch, null);
  const replay = await runCycle(i, { tables });
  assert.equal(replay.status, 'review');
  assert.equal(replay.reviewItems[0].sourcePostIds.length, 6);
});

test('numeric X identifiers are held with the original response instead of accepting already rounded identities', async () => {
  const result = await runCycle(input(), { tables: memoryTables(), source: { resolveAccount, async fetchPage() { return page([{ id: 9007199254740992, text: 'ライブ情報' }]); } } });
  assert.equal(result.status, 'review');
  assert.equal(result.reviewItems[0].reason, 'invalid-precision-safe-x-id');
  assert.equal(result.reviewItems[0].originalPayload.data[0].id, 9007199254740992);
  assert.equal(result.syncState.completedCursor, null);
  assert.equal(result.frozenBatch, null);
});

test('a changed payload under an already retained source revision is reviewed instead of overwriting immutable evidence', async () => {
  const tables = memoryTables();
  await tables.upsert('Raw Posts', 'sukiiro_drop:9007199254740993123:9007199254740993123', { key: 'sukiiro_drop:9007199254740993123:9007199254740993123', source_id: 'sukiiro_drop', status: 'retained', payload_json: JSON.stringify({ version: 1, id: '9007199254740993123', revision: '9007199254740993123', originalPayload: { id: '9007199254740993123', author_id: '1234567890123456789', text: 'original retained evidence' } }) });
  const result = await runCycle(input(), { tables, source: { resolveAccount, async fetchPage() { return page([{ id: '9007199254740993123', text: 'changed without a new revision' }]); } } });
  assert.equal(result.status, 'review');
  assert.equal(result.reviewItems[0].reason, 'source-revision-content-conflict');
  assert.equal(result.reviewItems[0].originalPayload.retained.text, 'original retained evidence');
  assert.equal(result.syncState.completedCursor, null);
  assert.equal(result.frozenBatch, null);
});

test('a bounded invocation resumes its original lookback window after a full restart', async () => {
  const tables = memoryTables(), first = input(); first.intake.bounds.maxPages = 1;
  const paused = await runCycle(first, { tables, source: { resolveAccount, async fetchPage() { return page([{ id: '9007199254740993123', text: 'ライブ情報' }], 'older'); } } });
  assert.equal(paused.status, 'intake-paused');
  assert.equal(paused.syncState.completedCursor, null);
  const later = input(); later.intake.bounds.startTime = '2026-11-04T00:00:00Z';
  const resumed = await runCycle(later, { tables, source: { resolveAccount, async fetchPage(request) {
    assert.equal(request.query.start_time, '2026-11-03T00:00:00Z');
    assert.equal(request.query.pagination_token, 'older');
    return page([{ id: '9007199254740993001', text: '追加情報' }]);
  } } });
  assert.equal(resumed.status, 'text-ready');
  assert.equal(resumed.frozenBatch.posts.length, 2);
});

test('a billing cap response keeps intake retryable without advancing its cursor',async()=>{
  const tables=memoryTables();
  const held=await runCycle(input(),{tables,source:{resolveAccount,async fetchPage(){return {statusCode:402,body:{title:'UsageCapExceeded',detail:'Billing cycle spend cap reached'}};}}});
  assert.equal(held.status,'retry');
  assert.equal(held.syncState.completedCursor,null);
  assert.equal(held.syncState.lastError.statusCode,402);
  const later=input();later.retrievedAt='2026-12-03T04:00:00Z';
  const result=await runCycle(later,{tables,source:{resolveAccount,async fetchPage(){return page([]);}}});
  assert.equal(result.status,'text-ready');
});
