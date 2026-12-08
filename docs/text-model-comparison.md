# Sequential text-model comparison / 順序文字模型比較

2026-12-04 (Asia/Hong_Kong). Run `npm run benchmark:compare` separately from all other model workflows. It uses only the installed local Ollama models; no download, X request, Google write or vision inference is performed. The current result is **partial**: Qwen was measured; gpt-oss was held before loading.
比較只用現有本機模型，執行時要停止其他模型流程。目前 Qwen 已實測，gpt-oss 未載入，未有準確度或延遲結果。

## Method / 方法

The operator benchmark inspects `/api/tags`, `/api/show` and `/api/ps`, refuses an already resident model, then runs Qwen followed by gpt-oss. Each admitted model receives one cold and one resident-warm request, then is unloaded and checked absent before the next model. Failure cleanup unloads only the model this run attempted to load. This is a single-operator guard, not a lock against concurrent external clients.

Both requests use the existing coordinator's prompt/schema, context 8192, prediction limit 2500, temperature 0 and seed 7. Installed metadata supports `think:false` for Qwen and `think:"low"` for gpt-oss. Candidate responses pass through the current Qwen coordinator's validation envelope using an in-memory adapter. This checks extraction compatibility without adding gpt-oss to the production model allowlist.

Before every load, actual system free RAM and whole-card GPU free memory are sampled. Admission requires free host RAM at least `max(0, installed-file-size - max(0, GPU-free - 512 MiB)) + 2 GiB`. This is a **conservative admission policy**, not a resident-memory prediction, a proof that a held model cannot fit, or a guarantee that an admitted model fits. Missing resource metrics also hold the candidate. CPU offloading remains the existing runtime's decision; this comparison does not tune it.
資源門檻係保守操作規則，唔代表模型實際一定要用咁多 RAM；未達門檻唔等於證明模型放唔落。

RAM and GPU are sampled every two seconds; peaks can miss transients. GPU numbers cover the entire card, including other apps. Process Working Set is resident memory; private commit is reported separately and must not be interpreted as resident RAM. Detailed samples, requests, runtime metadata and cleanup are preserved in [the JSON report](../outputs/text-model-comparison.json); model thinking text is omitted.

## Actual result / 實測結果

Ollama 0.40.19, RTX 5060 with 8151 MiB VRAM:

| Model | Result / 結果 |
| --- | --- |
| Qwen3.5 9B Q4_K_M | Cold 41.50 s; warm 26.54 s; both runs retained 6/6 labelled fields and both ticket periods. Sampled whole-card peak 7373 MiB; runner Working Set peak 1.52 GiB; private commit peak 8.23 GiB. Model absent after unload. |
| gpt-oss 20B MXFP4 | Not loaded. Available host RAM about 5.97 GiB versus conservative policy budget 8.67 GiB. No accuracy/latency result. |

The fixture is one manually transcribed screenshot with one Event. It cannot establish real-X accuracy, robust field precision/recall across announcements, false-merge rate or maximum safe batch size. Reported field scores are after the existing validator, not raw-generation accuracy. The earlier [Qwen baseline](model-benchmark.md) remains intact; runtime version and background resource usage differ, so elapsed-time differences do not establish a model regression.

The comparison harness and available local evaluation are complete. Actual gpt-oss inference remains pending until the machine has sufficient headroom under this policy. Production continues with Qwen; real-source validation and conditional vision remain deferred.
比較工具同目前可做嘅本機評估已完成；gpt-oss 真實推論仍待資源足夠先做。現階段繼續用 Qwen，唔根據未量度嘅結果揀模型。
