# Setlist vision source contract / 歌單視覺來源規格

Task19 changes future requests only. It does not repair old responses or relax evidence checks. The output schema now fixes `identity.title.modality` to `text`; its raw event name and exact quote come from the supplied original post. `identity.date` and `identity.venue` fix modality to `image` and require raw, quote and the original image URL. Identity fields remain optional so missing/unreadable evidence remains held. Songs retain ordered names without printed numbers; their quotes retain entire printed lines and exact image URLs. Overture remains a separate kind. Spotify metadata never enters the request.

The prompt describes a visual transcription task, without requiring audio or external official verification. It asks for all visible card date, venue and song lines while ignoring portraits/incidental photo text. Date must explicitly contain year/month/day; the parser accepts horizontal whitespace around the printed separators, preserving raw and quote. No inferred year or post timestamp substitution is added. The measured8192-context/2500-output settings, sequential residency preflight and owned unload remain unchanged.

The final schema orders identity, songs, then transcription and describes exact quote containment, including printed numbers. This makes the intended output explicit but cannot guarantee that a model obeys it. Runtime evidence validation remains decisive.

## Actual bounded checks / 實際有限測試

Both runs used the [original SPARK post](https://x.com/sukiiro_drop/status/2129156418125312277) and its [original image](https://pbs.twimg.com/media/HYxIc2yawAAbyp_.jpg), **not the supplied screenshot**. The retained native Event was read through n8n and copied unchanged into in-memory tables. The actual media/Ollama adapters and public `runCycle` were used, with image autoSync false, no Spotify review configuration and no Calendar adapter. No X API request, native table/workflow write or Calendar access occurred. Before each run, no active/new/waiting main workflow execution was found and model residency was empty. Each owned model was unloaded and postflight plus final `/api/ps` returned an empty list.

| Check | First source-specific contract | Final transcription-last contract |
| --- | --- | --- |
| UTC start |2026-12-06T14:56:50.183Z |2026-12-06T14:59:21.887Z |
| Cycle latency |49.44s |28.39s |
| Inference HTTP latency |48.46s |27.22s |
| Prompt/output token counts |1440/690 |1511/683 |
| Sampled whole-card peak VRAM |7723MiB |7662MiB |
| Outcome |review: unsupported-setlist-image-evidence |review: unsupported-setlist-image-evidence |

The first response correctly labelled image date/venue and supplied both URLs, but summarized transcription without the song numbers included in song quotes. The second response, after separately authorized schema ordering/descriptions, retained all numbered song quotes in transcription but omitted date and venue from transcription. Both responses also included generic thanks in title raw and kept a leading @ in venue raw despite the request. The six ordered song names in each response matched independent visual reading of this one original image. This is partial transcription progress, not a qualifying extraction or general accuracy evidence. No third model run was performed.

The native Event's title also retains quote wrappers and its general multi-venue field differs from the image's performance venue. Grounded occurrence alias handling belongs to Task20; these runs did not bypass matching or create aliases. No matched Event or Calendar mutation resulted.

Raw responses, requests without binary images, latency/resource samples and cleanup are retained in [first report](../outputs/setlist-contract-original-spark.json) and [final report](../outputs/setlist-contract-original-spark-transcription-last.json). Whole-card GPU samples include other use;3s sampling can miss peaks. These checks establish a safe hold, not reliable automatic Setlist completion. Task16/overall delivery remains in progress.

## Offline verification

The confirmed public `runCycle` seam reproduced a supported explicit spaced image date being incorrectly held, then passed after narrow date parsing. The fixture uses a quoted post title plus image date/venue to enrich one existing owned Event while retaining source evidence and song order. A second case confirms unsupported image quotes and dates without a year still hold with no Calendar plan. All92 tests passed; the final schema-order change was followed by15 passing Setlist tests. After merging integration00a9922 (Task18), all98 tests passed. No private schema mirror test was added. Generated exports and native validation are coordinated after integration with Tasks18/20.
