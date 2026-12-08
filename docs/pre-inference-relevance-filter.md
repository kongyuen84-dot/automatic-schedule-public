# Pre-inference relevance filter / 模型前相關性篩選

Task15,2026-12-05. Implemented and tested offline, then published as recorded in outputs/pre-inference-filter-publication.json. Publication metadata and code readback establish the deployed version; no new native execution was made for that change. See the publication follow-up below.

## Exact policy / 規則

`standalone-greeting-v1` excludes only text equal to `おはようございます` or `おやすみなさい`, after trimming surrounding whitespace, optionally followed by one `！`, `!` or `。`. A post stays a candidate if it has any media, outgoing references, an edit history with more than one ID, source errors, or an incoming reference/edit-history link from another post in the same batch. Every other string stays a candidate. No keyword absence, date inference or general Japanese classification is used.

This intentionally narrow policy saves inference only for explicit standalone greetings. Unknown language, punctuation variants, URLs, extra prose, ambiguous announcements, corrections/cancellations and image-bearing posts are retained. It cannot know a greeting's relationship to posts outside the frozen intake window; that limitation is why arbitrary short text is never discarded. The policy is deterministic, not a measured recall/accuracy claim.

## Durable outcomes / 持久結果

The Processing Queue text-batch job retains all original posts/source IDs plus `relevance.policy` and per-revision dispositions: sourcePostId, revision, candidate/irrelevant status, rule and exact source text. This record is acknowledged before model residency or extraction commands. Only candidates enter the model request and source-disposition validation. Model output cannot reuse a filtered ID to manufacture an Event.

Raw Posts remain intact, with their first retrieval time and original payload; model preparation now reads before writing rather than overwriting intake evidence during a retry. A changed source revision is held instead of replacing retained content. Intake continues to persist pages/jobs before advancing the completed cursor. Runtime failure keeps pendingBatch, full posts and rule evidence for retry. All-filtered batches persist an empty extraction result, clear pendingBatch and create no Event or Calendar plan without touching any model endpoint. Existing owned Calendar retry recovery remains independent and can still drain on an otherwise idle cycle.

## Verification / 驗證

Confirmed seam: public coordinator cycle, using external service/table substitutes. The first exclusion test failed before the rule existed, then passed. The all-filtered recovery/replay test exposed changed Raw Posts retrieval time, then passed after immutable persistence was added. A mixed-batch regression additionally verifies model attempts to reconsider filtered IDs are held, then successful candidate-only retry preserves cursor, original posts and one grounded Event.

`node --test test/relevance-cycle.test.mjs`:3/3 passed. `npm test`:62/62 passed. Regenerated base exports using `npm run build:workflow`, then connected JSON/SDK using `node scripts/build-connected-workflow.mjs`. No model inference, paid X call, Calendar write or native publication was executed for this ticket. These tests do not establish broad real-source accuracy or native deployment compatibility.

Overall spec remains in-progress. Task11 requires fully automatic TimeTree shared-calendar synchronization and is explicitly pending; manual import is not completion. Conditional vision and actual gpt-oss20b evaluation remain deferred/unmeasured as recorded by Tasks07/14.

## Native publication follow-up / n8n 發佈更新

2026-12-05: After independent Standards0 and Spec0 implementation findings, clarified the one acceptance wording ambiguity about independent owned Calendar retries. SDK validation passed for24 nodes without warnings; changed Code-node configurations also passed. Updated only Start Cycle and Dispatch code plus the stale workflow description; readback confirmed all other nodes, credentials, settings, groups and connections unchanged. Published version `v0.8-24node`; metadata confirms active/published, active graph same as draft, the three-day09:00 JST trigger activated and Manual Preview disabled. No new workflow execution, paid X call, model inference or Calendar write was made. This establishes deployment of the tested code, not a fresh live extraction benchmark. Evidence: [publication record](../outputs/pre-inference-filter-publication.json).
