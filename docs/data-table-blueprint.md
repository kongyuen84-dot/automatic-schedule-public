# Data Table blueprint / 資料表草稿

Logical storage blueprint supporting the MVP spec. The implemented physical contract is generated in `workflows/data-table-contracts.json`: each of the four tables uses indexed/filterable string columns `key`, `source_id`, `status`, plus a versioned `payload_json` string. Domain properties below are retained within that payload rather than all being separate physical columns. n8n also manages row IDs/timestamps.
呢份記錄邏輯資料內容。實際欄位由 `workflows/data-table-contracts.json` 定義：四個表都用字串 `key`、`source_id`、`status` 同有版本嘅 `payload_json`。以下領域資料保存喺 JSON payload，唔係全部獨立實體欄位；另有 n8n 管理嘅 row ID 同時間。

The four native tables have been created and exercised only in an isolated test user folder; the user's original n8n database has not been modified.
四個原生表已喺獨立測試目錄建立同執行；用戶原有 n8n 資料庫未有改動。

Installed n8n 2.49.8 source confirms `string`, `number`, `boolean`, and `date`. Structured JSON is serialized into `string` columns and independently validated when read. Business-key equality does not imply a database unique constraint or atomic multi-table transaction.
現有版本支援上述四種欄位；結構化資料用 JSON 字串保存，讀取時驗證。業務 key 相同唔等於資料庫會保證唯一，跨表寫入亦唔視為原子交易。

## Sync State

Purpose: source-level intake checkpoints and operational state. / 用途：來源收集進度同執行狀態。

| Field | Type | Meaning / 意思 |
| --- | --- | --- |
| source_id | string | Verified X user ID / 已核實 X 用戶 ID |
| source_handle | string | Display handle / 顯示帳號 |
| committed_since_id | string | Fully persisted timeline high-water ID / 已完整保存嘅貼文進度 |
| page_window_json | string | Fixed window, resume token, newest seen ID / 本輪範圍、續頁 token 同最新 ID |
| intake_batch_id | string | Current durable intake batch / 當前持久收集批次 |
| last_run_status | string | Last cycle outcome / 上次結果 |
| next_retry_at | date | Retry not before / 最早重試時間 |
| last_error_json | string | Sanitized failure details / 已移除敏感內容嘅錯誤資料 |

Application match: `source_id`. Hold its committed watermark while draining pages. Persist source rows and recoverable work before the next checkpoint. An advisory state row is not a writer lock.
按 source_id 配對；完成各頁保存前保留原 watermark，先保存貼文同可恢復任務再推進。狀態列唔係互斥鎖。

## Raw Posts

Purpose: immutable source revisions and original retrieval evidence. / 用途：原始貼文版本同收集證據。

| Field | Type | Meaning / 意思 |
| --- | --- | --- |
| source_revision_key | string | App-defined post revision key / 貼文版本 key |
| post_id | string | X ID, never a floating-point number / X ID，保持字串 |
| author_id | string | Source author ID / 發文者 ID |
| created_at_source | date | Source timestamp / 原始發文時間 |
| retrieved_at | date | Retrieval timestamp / 取得時間 |
| text | string | Complete selected announcement text / 完整公告文字 |
| text_source_path | string | Verified payload field supplying text / 文字對應原始欄位 |
| raw_post_json | string | Original post and requested metadata / 原始貼文同相關資料 |
| media_json | string | Original URLs, keys, type, alt text / 媒體連結、key、類別同替代文字 |
| references_json | string | Replies, quotes, reposts and edit references / 回覆、引用、轉貼同編輯關係 |
| content_hash | string | Source content fingerprint / 來源內容指紋 |
| intake_state | string | Durable processing disposition / 處理分類狀態 |

Application match: `source_revision_key`. Preserve previous revisions; avoid overwriting the only evidence of an earlier field value. Keep media binaries outside Data Tables; the MVP retains URLs only.
按版本 key 配對，保留舊版本證據；表內只保存媒體連結，唔放圖片二進位資料。

## Processing Queue

Purpose: text batches, deferred vision tasks, retries and Review Items. / 用途：文字批次、待視覺處理任務、重試同待檢閱項目。

| Field | Type | Meaning / 意思 |
| --- | --- | --- |
| job_key | string | Stable job identity / 固定任務身份 |
| task_kind | string | text_batch, vision, or review / 文字批次、視覺或檢閱 |
| state | string | pending, running, retry, review, deferred, done / 執行狀態 |
| batch_id | string | Frozen processing batch / 已固定嘅處理批次 |
| source_keys_json | string | Exact Raw Post revisions / 明確來源版本 |
| target_event_id | string | Optional known Event / 已知活動身份，可空 |
| media_json | string | Selected image references / 選定圖片來源 |
| requested_fields_json | string | Missing fields to investigate / 需要補充嘅欄位 |
| attempts | number | Attempt count / 嘗試次數 |
| available_at | date | Retry eligibility / 可以重試嘅時間 |
| started_at | date | Attempt start / 開始時間 |
| finished_at | date | Attempt finish / 結束時間 |
| run_id | string | Attempt correlation / 本次執行識別 |
| result_json | string | Validated extraction or disposition / 已驗證抽取或分類 |
| last_error_json | string | Sanitized error / 已移除敏感內容嘅錯誤 |
| review_json | string | Evidence, reasons and explicit resolution / 檢閱理由、證據同處理結果 |

Application match: `job_key`. During the text MVP, vision jobs remain `deferred` and survive restarts. This persistent filtered subset is the Vision Queue; it is not a fifth table. Scope each text batch to a frozen source list so retries see the same input.
按 job_key 配對；純文字 MVP 將視覺任務持久保存為 deferred。呢個子集就係 Vision Queue，唔另建第五個表。文字批次固定來源清單，重試時用同一輸入。

## Events

Purpose: validated Event content, identity and Calendar reconciliation. / 用途：活動內容、固定身份同日曆同步。

| Field | Type | Meaning / 意思 |
| --- | --- | --- |
| event_id | string | Immutable app Event identity / 固定活動身份 |
| source_account_id | string | Tracked source / 追蹤來源 |
| event_date | string | Japan calendar date, YYYY-MM-DD / 日本活動日期 |
| title | string | Original event title / 原始活動名稱 |
| venue | string | Supported venue text / 有來源支持嘅場地 |
| timezone | string | Asia/Tokyo / 日本時間 |
| segments_json | string | Typed attendance schedules / 有分類嘅活動時段 |
| tickets_json | string | Ticket links and sale periods / 票務連結同發售時段 |
| supplementary_json | string | Other supported details / 其他有來源資料 |
| evidence_json | string | Versioned field-level Source Evidence / 逐欄來源證據 |
| source_keys_json | string | Supporting source revisions / 支持嘅來源版本 |
| aliases_json | string | Matching references, including earlier identities / 配對資料同舊識別資料 |
| conflicts_json | string | Unresolved competing values / 未解決嘅欄位衝突 |
| review_state | string | clear or review / 清晰或待檢閱 |
| publish_eligibility | string | ready or held, with reason in conflicts/review / 可以同步或保留，另附原因 |
| calendar_id | string | Verified selected Calendar / 已核實日曆 |
| calendar_event_id | string | Stable remote ID / 固定遠端 ID |
| synced_payload_hash | string | Last successful managed content / 上次同步內容指紋 |
| calendar_etag | string | Remote reconciliation version / 遠端版本 |
| sync_status | string | pending, synced, retry, or review / 同步狀態 |

Application match: `event_id`. A title/date/venue change never changes this identity automatically. Exact occurrence references support matching; ambiguous matches remain Review Items. `event_date` deliberately remains a date-only string rather than a timezone-bearing timestamp.
按固定活動身份配對；名稱、日期或場地更改唔會自動換身份。要有明確場次資料支持配對，模糊情況留待檢閱。活動日期用純日期字串，避免時區時間戳改變日期。

Each populated extracted field carries source revision, original quote, normalized value, modality, extraction run and any explicit derivation. Store competing evidence rather than silently selecting the latest model output.
每個抽取欄位保留來源版本、原文引文、標準化值、媒體類型、執行識別同推導依據；有衝突時保留各方證據。

## Operational limits / 運作限制

- Serialize all writers, including manual and sub-workflow paths; a production-only concurrency limit does not cover them all.
- Detect multiple row matches before updating; route ambiguity to review instead of treating it as one Event.
- Check installed effective Data Table capacity before activation. Monitor growth; no automatic evidence deletion is proposed for the MVP.
- Table names and JSON schema versions are configuration contracts. Migration and retention need deliberate treatment, not silent in-place interpretation changes.

以上限制都需要實作時驗證；呢份草稿本身唔代表已啟用或已測試。
