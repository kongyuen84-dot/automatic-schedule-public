# 自動活動日程（Automatic Schedule）

[English](README.md) | **繁體中文（廣東話）** | [日本語](README.ja.md)

以文字優先嘅 n8n 自動化流程，追蹤 `@sukiiro_drop` 活動公告並同步到指定用戶嘅 Google 主日曆。每場實際活動會歸納成一個對應日本日期嘅全日項目；開場／開演、出演、特典會、縁日同售票時段都會清楚分開列喺描述內。

[已串連主流程](http://localhost:5678/workflow/<YOUR_WORKFLOW_ID>)目前已**發佈及啟用**（33-node 版 `v1.0-33node`），每 3 日日本時間 09:00（香港時間 08:00）自動執行。實機驗證已同步 4 場由本流程管理嘅活動至主日曆（Executions 92–94），並經 Spotify v2（`spotify-unique-title-v2`）同直接圖片證據（`image-source-lines-v2`）完成 1 場 SPARK 演後歌單自動補充與冪等重跑（Executions 108–109）。X 帳戶每個帳單週期上限設為 US$1、自動充值關閉。詳細運作紀錄見[正式啟用與實測證據](docs/calendar-sync.md)及 [SPARK 原生驗證報告](docs/setlist-image-evidence-policy.md)。整體範圍以原始 [Architecture Update v1.1](docs/requirements-baseline-v1.1.md) 為準；圖片自動寫入（`autoSync: false`）、一般活動海報圖像推理同 TimeTree 全自動共用日曆同步仍待後續處理。

[早期本機設定](docs/processing-cycle.md)保留咗原本停用狀態嘅手動預覽流程同四個原生資料表。正式執行會使用已串連主流程同同一組四個資料表。以下指令屬開發及隔離驗證工具；進行手動除錯或模型測試前，請先暫停正式流程。

## 本機檢查

需要 Node.js 24 或以上，毋須安裝額外依賴套件。

```powershell
npm test
npm run build:workflow
node scripts/build-connected-workflow.mjs
npm run preview
```

`preview` 使用**人手轉錄截圖樣本同已標註抽取結果**，透過記憶體資料表適配器示範單一日期嘅活動預覽，並輸出[易讀預覽](outputs/event-preview.md)與 `outputs/event-preview.json`。n8n 最後輸出共用同一套顯示邏輯；活動資料唔要求結束日期，Google Calendar API 邊界欄位保留喺內部處理框架。此指令唔會呼叫 X API、本機模型或寫入日曆。

產生嘅 workflow 內嵌與 Node 週期測試相同嘅純 JSON-safe 核心邏輯；所有外部操作由 n8n 原生 HTTP 同 Data Table 節點負責，無額外分析伺服器。

## 原生 n8n 預覽驗證

使用本機現有 n8n 安裝，以下指令唔會下載安裝。呢部機已核對嘅 CLI 路徑為：

```powershell
node scripts/verify-native-preview.mjs --n8n '<PATH_TO_LOCAL_N8N_CLI>'
```

測試工具會喺 `.runtime/` 建立全新隔離目錄，匯入停用狀態嘅預覽、建立四個真實 n8n Data Tables、執行兩次並核對每個表都只保留一筆紀錄，詳細日誌同報告留喺該目錄，唔會動用原有 n8n 資料庫或真實日曆。

現有 n8n 2.49.8 嘅 CLI `execute` 缺少伺服器模式用嘅 Data Table 模組初始化；測試工具只喺自己進程內補做初始化，唔會改動任何安裝檔，並於報告中明確記錄。流程全用預設 JavaScript task runner，毋須 Python。

首次成功嘅[原生驗證報告](docs/processing-cycle.md)記錄咗實際兩次執行結果；核心邏輯有改動時需重新驗證再更新。

[原生 n8n ＋ Qwen 驗證報告](docs/model-benchmark.md)亦記錄咗經原生 HTTP 同四個真實資料表完成嘅一次完整本機模型推論循環（內含日曆預覽而非真實寫入）。重跑時可喺上述指令加上：

```powershell
--workflow workflows/automatic-schedule-model-preview.json --runs 1
```

原生匯出檔針對本機 Ollama 監聽位址明確採用 IPv4（`127.0.0.1`），並將 GET 同帶 body 嘅 HTTP 節點分開，以常數開關控制 body／header，避免 n8n 匯入動態開關時丟失 JSON payload。

## Qwen 實測基準

```powershell
node scripts/benchmark-qwen.mjs
```

此指令會對現有本機模型發出兩次真實請求，請同其他模型流程分開執行。[基準報告](docs/model-benchmark.md)保留咗初次 prompt 失敗與改進後成功嘅紀錄。喺單一截圖文字樣本上，冷／熱啟動時間為 26.85s / 19.77s，6 個標註欄位與 2 段售票時間全部正確；全卡採樣 GPU 峰值為 7,401 / 8,151 MiB（含部分 CPU offload），推論程序常駐 Working Set 峰值約 1.42 GiB。單一樣本結果唔代表真實 X 公告整體準確度。

`npm run benchmark:compare` 用於順序比較 Qwen 同 `gpt-oss` 並附設主機資源准入檢查。[比較方法與實測結果](docs/text-model-comparison.md)記錄 Qwen 喺 Ollama 0.40.19 為 41.50s / 26.54s；`gpt-oss` 因未達保守主機 RAM 門檻而未載入，準確度與延遲尚未量度，正式模型維持不變。

喺 n8n 手動隔離測試時，請先喺目標專案匯入並執行 `workflows/setup-data-tables.json`，再匯入預覽 workflow。`automatic-schedule-model-preview.json` 使用本機 Ollama；`automatic-schedule-preview.json` 使用預設標註資料。通用 X／模型／日曆範本維持停用，正式串連匯出則使用已批准嘅啟用設定。

## 保存同證據

嚴格使用四個 n8n Data Tables：**Sync State**、**Raw Posts**、**Processing Queue** 同 **Events**。產生嘅[實體欄位契約](workflows/data-table-contracts.json)統一使用 string 欄位與帶版本 JSON payload，保存逐欄引文、原始／標準化值、修訂版本同檢閱原因。待處理嘅一般海報視覺任務、演後歌單視覺／檢閱任務及 Spotify 曲庫快取都集中放喺 **Processing Queue**。

[處理週期契約](docs/processing-cycle.md)、[已批准規格](docs/requirements-baseline-v1.1.md)及[各項任務檔](docs/)載有實作細節同部署檢查。Data Table upsert 唔具原子唯一鎖，所有寫入序列化仍屬啟用前提。

## 部署檢查

以下檢查適用於新環境部署；本機已完成嘅驗證與已發佈版本詳見[正式啟用紀錄](docs/calendar-sync.md)。

- 設定 X API 存取並核對實際欄位契約及拉取上限。
- 設定 n8n Google OAuth 並確認解析至指定嘅主日曆帳號。
- 以真實公告驗證抽取準確度，將截圖／合成樣本與真實來源表現分開評估。
- 確認寫入與模型推論順序執行、本機服務可用性、重試機制同資料表容量。
- 以上全數通過先啟用排程。現時已批准運作設定為：每 3 日日本時間 09:00、每帳單週期上限 US$1、關閉自動充值、由已核對近期基準點開始並以 `since_id` 遞增拉取（更早期歷史回補暫緩）。
