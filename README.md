# Automatic Schedule

**English** | [繁體中文（廣東話）](README.zh-HK.md) | [日本語](README.ja.md)

Text-first n8n workflow for `@sukiiro_drop`, targeting the selected user's primary Google Calendar. One actual Event becomes one all-day item on its Japan date; performance, meet-and-greet, doors/show and ticket times remain distinct in its description.

The [connected main workflow](http://localhost:5678/workflow/<YOUR_WORKFLOW_ID>) is **published and active** (33-node version `v1.0-33node`), running every 3 days at 09:00 Japan time (08:00 Hong Kong). Live verification synchronized 4 owned Events to the selected primary Google Calendar (Executions 92–94), plus 1 audited SPARK Setlist enrichment via Spotify v2 (`spotify-unique-title-v2`) and direct image evidence (`image-source-lines-v2`) with idempotent replay (Executions 108–109). X account spending is capped at US$1 per billing cycle, with auto recharge Off. See [current operation and evidence](docs/calendar-sync.md) and [SPARK native verification](docs/setlist-image-evidence-policy.md). The original [Architecture Update v1.1](docs/requirements-baseline-v1.1.md) governs scope; autonomous image `autoSync` (`false`), general schedule-image vision, and TimeTree automatic shared-calendar transfer remain deferred.

The [earlier local setup](docs/processing-cycle.md) preserves the original inactive manual previews and four native project tables. Production uses the connected main flow and the same four tables. The commands below remain development and isolated verification tools; pause production before manual model/debug runs.

## Local checks

Node.js 24 or later; no dependency installation is needed.

```powershell
npm test
npm run build:workflow
node scripts/build-connected-workflow.mjs
npm run preview
```

`preview` uses a **manually transcribed screenshot fixture and supplied labelled extraction** through in-memory table adapters. It prints a single-date Event view and saves [the readable preview](outputs/event-preview.md) plus `outputs/event-preview.json`. Calendar API boundaries remain in internal plans and technical verification reports, outside this Event view. This is not an X fetch, model benchmark or saved Calendar event.

The generated workflow embeds the same JSON-safe coordinator as the Node processing-cycle tests. Native HTTP and Data Table nodes perform external work; there is no custom analysis server.

## Actual n8n preview verification

Use an existing n8n installation; this command does not download one. On this machine the verified CLI path is:

```powershell
node scripts/verify-native-preview.mjs --n8n '<PATH_TO_LOCAL_N8N_CLI>'
```

The harness imports the inactive preview into a new ignored `.runtime/` user folder, creates the four real n8n Data Tables, executes twice, and checks that one Event and one row per table remain. Logs and the full execution report are retained there. The user's original n8n database and existing calendars are not used.

Installed n8n 2.49.8's CLI `execute` omits the Data Table module initialization used by server mode. The harness initializes that installed module in its own test process; it does not patch any installed files. This version-specific compatibility bootstrap is reported explicitly. The default JavaScript task runner is used; no Python code is required.

The first successful [native verification report](docs/processing-cycle.md) records the actual two runs. Later implementation changes require rerunning verification before updating that evidence.

The [actual n8n + Qwen report](docs/model-benchmark.md) also records a successful local inference cycle through native HTTP and all four real Data Tables. Its embedded Calendar payload is a preview, not a saved event. To reproduce it, add these arguments to the native verification command above:

```powershell
--workflow workflows/automatic-schedule-model-preview.json --runs 1
```

Native exports use IPv4 loopback for this installed Ollama listener and separate GET/body HTTP nodes with constant body/header switches. Actual installed-runtime probes found that dynamic body switches dropped JSON on import.

## Measured Qwen baseline

```powershell
node scripts/benchmark-qwen.mjs
```

This command makes two actual requests to the existing local model. Run it separately from other model workflows. The [benchmark report](docs/model-benchmark.md) preserves the initial prompt failure and successful refinement. On one screenshot transcription, that baseline's successful cold/warm pair was 26.85s/19.77s, with six labelled fields and two ticket periods correct. Whole-card sampled GPU peak was 7,401 MiB of 8,151 MiB; partial CPU offload was observed. Model runner resident Working Set peak was about 1.42 GiB; private commit is reported separately.

`npm run benchmark:compare` performs the separate sequential Qwen/gpt-oss evaluation with resource admission checks. The [comparison method and actual result](docs/text-model-comparison.md) record Qwen at 41.50s/26.54s on Ollama 0.40.19. `gpt-oss` was held before loading by the conservative host-RAM policy; its accuracy and latency remain unmeasured. The production model is unchanged.

For isolated manual n8n use, import and execute `workflows/setup-data-tables.json` in the intended project first, then import a preview workflow. `automatic-schedule-model-preview.json` uses local Ollama; `automatic-schedule-preview.json` uses supplied extraction. The generic X/model/Calendar template remains inactive with gates closed and a disabled three-day trigger; the connected production export uses the approved activation config.

## Storage and evidence

Use exactly four n8n Data Tables: **Sync State**, **Raw Posts**, **Processing Queue** and **Events**. The generated [physical contracts](workflows/data-table-contracts.json) specify common string columns and versioned JSON payloads. Individual source quotes, original/normalized field values, revisions and review reasons are retained. Deferred general schedule-image vision jobs, Setlist vision/review jobs, and Spotify catalogue cache rows all live within **Processing Queue**.

The [processing-cycle contract](docs/processing-cycle.md), [approved spec](docs/requirements-baseline-v1.1.md) and [individual tasks](docs/) describe implementation and remaining deployment checks. Data Table upsert is not an atomic uniqueness lock; all-writer serialization remains an activation requirement.

## Deployment checks

These checks apply to a new deployment. The current machine's completed checks and published version are recorded in [production activation](docs/calendar-sync.md).

- Configure X API access and verify its actual field contract and bounded retrieval limits.
- Configure n8n Google OAuth and verify that it resolves to the selected primary account.
- Validate extraction on actual announcements; distinguish screenshot/synthetic measurements from real-world accuracy.
- Confirm sequential writer/model execution, runtime availability, retries and effective table capacity.
- Enable a schedule only after those checks pass. Current approved operation is every 3 days at 09:00 Japan time, US$1 per billing cycle, auto recharge Off and recent verified bootstrap followed by `since_id`. Earlier historical backfill is deferred.
