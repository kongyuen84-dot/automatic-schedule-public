# Architecture v1.1 — Working record
# 架構 v1.1 — 工作記錄

The user's original [Architecture Update v1.1](requirements-baseline-v1.1.md) is the authoritative requirements baseline. This file records supplementary answers and observations; unconfirmed suggestions do not amend that baseline.
用戶最初提供嘅 [Architecture Update v1.1](requirements-baseline-v1.1.md) 係需求基準。呢份檔案記錄補充答案同觀察；未確認建議唔會改動原始基準。

Status: approved text-MVP implementation in progress. The user has no X API access yet and requested local preview first. Live X collection, Calendar writes and automatic activation remain deferred. Benchmark results will be recorded only after actual execution.
狀態：已批准嘅純文字 MVP 實作中。用戶暫未有 X API 存取，要求先完成本機預覽；真實收集、日曆寫入同自動啟用留待之後。Benchmark 只會喺實際執行後記錄結果。

## Current destination decision / 最新目的地決定

Date display clarification: the user requires only one Event date, with no separate end-date field to supply, extract or display. The Google Calendar adapter derives its exclusive transport boundary internally; that value is not an announced Event end date. User-facing previews show only the stated Japan date and the individual times in the description.
日期顯示補充：用戶只需要一個活動日期，毋須提供、抽取或顯示另一個結束日期。Google Calendar 傳輸格式需要嘅邊界由程式內部計算，唔當成公告嘅結束日期；預覽只顯示日本活動日期，各時段放描述。

The user selected option 2: their primary Google Calendar. This supersedes the earlier proposed destination name `透色ドロップ(非公式)`. The connected account's primary calendar was returned with ID `primary-user@example.com`; `primary` is its account-relative selector. Any later n8n credential must be checked against the selected account before enabling writes.
用戶已選第二項：自己嘅主日曆，取代之前提出嘅目的地名稱。現有連線傳回主日曆 ID 為 `primary-user@example.com`，相對於該帳戶嘅選擇值為 `primary`。之後啟用 n8n 寫入前，要核對 credential 係同一個選定帳戶。

The source remains `@sukiiro_drop` and event information uses Japan time (`Asia/Tokyo`). The user's subsequent “go on” accepts the proposed all-day item with individual times in the description. A missing performance end is therefore not a reason to invent a timed duration. No n8n binding or Calendar write has been performed.
來源仍為 `@sukiiro_drop`，活動資料用日本時間（`Asia/Tokyo`）。用戶之後回覆「go on」，按上一輪建議採用全日項目，個別時段列喺描述；缺少演出結束時間時，毋須估一個定時活動時長。尚未執行 n8n 綁定或日曆寫入。

## Workspace conventions / 工作區慣例

Task tracking uses local Markdown. Configuration uses English status values and English/Cantonese descriptions, with AGENTS.md as the entry point.
任務用本機 Markdown 追蹤；設定採用英文狀態值，加英文同廣東話解釋，以 AGENTS.md 為入口。

## Read-only environment observations / 唯讀環境檢查

Checked 2026-12-03. These observations are not benchmarks.
檢查日期：2026-12-03。以下係環境資料，唔係效能測試結果。

- `nvidia-smi` reported NVIDIA RTX 5060, 8151 MiB VRAM, driver 610.88.
- Ollama client 0.40.18 exists at `<LOCAL_PATH>`; its version check could not connect to a running instance.
- Local model manifests/configurations and matching model blob sizes were found for `qwen3.5:9b-q4_K_M` (Q4_K_M; 5,629,109,120-byte model and 921,704,832-byte vision projector), `gpt-oss:20b` (MXFP4; 13,793,422,816-byte model), and `nomic-embed-text:latest` (F16).
- `<LOCAL_PATH>` exists, but n8n installation location and version remain unconfirmed. No n8n executable was found on PATH or core package in the checked standard global npm location.
- Docker and LM Studio were not detected on PATH or in the standard installation locations checked; this does not establish that they are uninstalled.
- Node reported v24.18.0. Physical RAM inventory via CIM was denied, so physical RAM capacity remains unverified.

No services were started, models loaded, or extraction tests run. Existing model files do not establish loading success, accuracy, or suitability for this pipeline.
未啟動服務、載入模型或做抽取測試；有模型檔案唔代表已驗證可以成功載入、準確度或適用性。

### Follow-up discovery / 後續檢查

- n8n 2.49.8 exists at `<LOCAL_PATH>`; its Node requirement is >=24, compatible with the observed Node v24.18.0. It is not on PATH.
- The main SQLite database snapshot contains `My workflow` and `My workflow 2`. This check used immutable read-only mode, deliberately ignoring a newer WAL: the database main file was dated 2026-11-24 and WAL 2026-11-30. Latest workflow state remains unverified.
- The stale `My workflow` snapshot calls localhost `/analyze`, writes `run_log` and `events`, and sends Telegram reports/alerts. It contains no direct X API, Ollama, or Google Calendar node. The analysis service's owning source and behavior are unknown; it was not contacted. Do not assume that prototype implements the requested v1.1 pipeline or introduce a replacement custom server.
- Installed Data Table source supports boolean/date/number/string, conditional Upsert, explicit any/all matching, and row mapping. Installed Calendar create/update support all-day dates. The native all-day node does not add the exclusive end day automatically; the workflow must supply it.

以上只係本機來源核對，唔係已驗證運行。原有 workflow 保持原狀；舊分析服務未有核實用途，MVP 會按原始 n8n＋本機模型架構設計。

## Confirmed interview answers — round 1 / 第一輪已確認答案

- Source: the MVP tracks the user-designated X account `@sukiiro_drop`.
  來源：MVP 追蹤用戶指定嘅 X 帳號 `@sukiiro_drop`。
- Consolidation: related performance and meet-and-greet schedules should appear in one calendar item rather than separate items for each time slot. Round 2 below resolves the grouping; the calendar time range remains to be clarified.
  歸納：相關表演同見面會時段歸納成一個日曆項目；第二輪已釐清分組，日曆時間範圍仍待確認。
- Review: retain and flag announcements with missing dates/start times, image-only timing information during the text-only MVP, or conflicting information.
  檢閱：缺日期、開始時間、純文字 MVP 中時間只喺圖片出現，或者資料有衝突嘅公告，先保留並標記待檢閱。
- Destination: synchronize to one designated Google Calendar. Round 2 below supplies its name. Ownership of existing calendar items and cancellation behavior remain unspecified.
  目的地：同步到一個指定 Google Calendar；第二輪已提供名稱，現有項目嘅管理範圍同取消處理仍待定。

## Confirmed interview answers — round 2 / 第二輪已確認答案

- Destination name: `透色ドロップ(非公式)`. Matching the exact calendar ID and write access requires verification; do not substitute the previously suggested `イベンターノート` or create/rename a calendar based only on this name.
  目的地名稱：`透色ドロップ(非公式)`。仍須核實對應 calendar ID 同寫入權限；唔以之前建議嘅日曆代替，亦唔單憑名稱就建立或改名。
- Grouping: one item per actual event; several posts may supplement that item. Different events on the same day remain separate.
  分組：同一場實際活動歸納成一項，多則貼文可以補充同一項；同日不同活動仍然分開。
- Description: list the individual performance and meet-and-greet time slots in the event description. The user did not confirm the proposed earliest-start/latest-end calendar range, or a review policy specifically for a missing end time.
  描述：各表演同見面會時段列喺活動描述。用戶未確認最早開始至最遲結束嘅主時間範圍，亦未確認專門針對缺少結束時間嘅待檢閱規則。
- Timezone: Japan time, represented as `Asia/Tokyo`.
  時區：日本時間，以 `Asia/Tokyo` 表示。
- Baseline: follow the user's initial written Architecture Update v1.1. Interview answers supplement it; proposals remain proposals until confirmed.
  基準：跟返用戶最初嘅 Architecture Update v1.1 文字要求；訪談答案只作補充，建議未經確認仍屬建議。

## Source and Calendar API verification / 來源同 Calendar API 核對

Read-only verification on 2026-12-03:
於 2026-12-03 作唯讀核對：

- The [official website](https://sukiirodrop.com/) directly links `twitter.com/sukiiro_drop` and its [public TimeTree calendar](https://timetreeapp.com/public_calendars/sukiiro_drop). The calendar links back to the website and account, supporting source identity.
  官方網站同公開 TimeTree 日曆互相連結，並連到指定 X 帳號，支持來源身份核對。
- The linked [SPARK 2026 announcement](https://timetreeapp.com/public_calendars/sukiiro_drop/events/3099302711880970436) contains ticket-sale periods but says opening/start times will be announced later. Ticket-sale timestamps are not evidence of performance or meet-and-greet times.
  呢則公告列出票務時段，但入場同開演時間待公布；票務時間唔可以當成表演或見面會時間。
- Direct X post reading was unavailable during this check. No detailed X performance schedule or explicit source timezone statement was verified. The linked calendar is context for source verification, not an approved replacement ingestion source.
  本次未能直接讀取 X 貼文，亦未核實詳細表演時段或來源明示時區；連結日曆只用作來源核對，並非已批准替代 X 嘅資料入口。
- Google Calendar's official [events.insert reference](https://developers.google.com/workspace/calendar/api/v3/reference/events/insert) requires start and end. Timed event boundaries require RFC3339 offsets or an explicit IANA timezone. A missing end therefore requires a deliberate review or duration policy.
  Google Calendar 要有開始同結束邊界；有時間嘅活動需要 RFC3339 offset 或明示 IANA 時區，所以缺少結束時間時，要明確決定待檢閱定採用某個時長規則。
- An earlier connected-account listing exposed writable calendars named `イベンターノート` (Asia/Tokyo) and the primary calendar (UTC). This earlier observation does not identify the subsequently requested `透色ドロップ(非公式)` calendar. No calendar event has been written.
  較早嘅帳戶清單列出可寫入嘅 `イベンターノート`（Asia/Tokyo）同主日曆（UTC）；呢次較早觀察未能識別之後指定嘅目標日曆。未寫入任何活動。
- A subsequent read-only listing returned all three accessible calendars with no next page; `透色ドロップ(非公式)` was absent. Keep the requested destination name unbound until its calendar ID and write access can be established.
  之後再次唯讀查詢，已列出全部三個可存取日曆，冇下一頁，但仍未見到指定名稱；保留目標名稱，等核實 calendar ID 同寫入權限後先綁定。

## Screenshot reference and destination clarification / 截圖參考同目的地釐清

The user supplied screenshot `1000137090.jpg` as a presentation reference and asked to bind an existing Google Calendar. The screenshot is a requirements example, not a pipeline extraction benchmark or authorization to ingest another service.
用戶提供 `1000137090.jpg` 作顯示格式參考，並問可唔可以綁定現有 Google Calendar。截圖係需求例子，唔係流程抽取 benchmark，亦唔代表加入另一個服務作資料來源。

Visible reference content:
截圖可見內容：

- Title: `透色ドロップ単独公演「花のない季節にも咲くと決めたら」`.
- Date: `2026年12月15日(火)`.
- Venue: `SHIBUYA WWW X`.
- Doors / show start: `18:15 / 19:00`.
- Ticket link: `https://livepocket.jp/e/gwee4`.
- Front-area lottery: `11月14日14:00〜11月23日23:59`.
- General sale: `11月27日20:00〜12月15日19:00`.
- No performance end or meet-and-greet range is visible. The year is explicit for the event date, while ticket-sale ranges appear without a year.
  截圖未顯示演出結束或見面會時段；活動日期有年份，票務時段則冇明示年份。

Reference interpretation: one date-level entry with structured live details, venue, attendance times, and ticket information. A date-only all-day Google Calendar entry with these times in its description is a proposed mapping; the screenshot alone does not prove its underlying event is configured as all-day. The user has not yet selected the calendar display representation.
參考理解：一項以日期展示嘅活動，內含演出詳情、場地、入場／開演時間同票務資料。建議可對應成 Google Calendar 全日項目，再將各時間列入描述；但單憑截圖，無法證明原活動底層設定係全日。用戶尚未揀選 Google Calendar 顯示方式。

A current connected-account recheck still lists two writable choices: `イベンターノート` (secondary, Asia/Tokyo) and the primary calendar (UTC). `Holidays in Hong Kong` is read-only. Destination selection remains pending; no binding, creation, rename, or event write has occurred.
再次查詢現有連線，仍有兩個可寫入選擇：`イベンターノート`（次要日曆，Asia/Tokyo）同主日曆（UTC）。香港假期日曆只可讀取。仍待選定目的地；未執行綁定、建立、改名或寫入活動。

## Open decisions / 待定項目

- Which announcements qualify from `@sukiiro_drop`, including reposts and replies.
  `@sukiiro_drop` 邊類公告符合要求，包括轉貼同回覆點處理。
- Required extraction fields and optional supplementary fields. All-day representation, event grouping, and Japan timezone are settled; critical missing information follows the confirmed review policy above.
  必填抽取欄位同可選補充欄位；全日顯示、活動分組同日本時區已確認，關鍵資料缺漏按上述已確認檢閱規則處理。
- Calendar ownership, automatic synchronization, updates, cancellations, and review handling.
  日曆管理範圍、自動同步、更新、取消，同待檢閱資料點處理。
- Polling cadence, initial lookback, and catch-up after downtime.
  檢查頻率、首次回溯範圍，同停機後點補回資料。
- Existing runtime and workflow location; no implementation was present in this workspace during initial inspection.
  現有執行環境同 workflow 位置；最初檢查時，呢個工作區未有實作。
- How the persistent Vision Queue maps onto the four required Data Tables.
  持久 Vision Queue 點樣對應上述四個 Data Table。
- Benchmark samples, correctness criteria, latency targets, and model switching verification.
  測試樣本、正確性要求、可接受處理時間，同模型切換驗證方法。
