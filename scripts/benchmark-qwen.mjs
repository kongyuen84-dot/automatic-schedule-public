import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { writeFile,mkdir } from 'node:fs/promises';
import { sampleLocalResources } from './lib/local-resources.mjs';
import { modelInput, extractionRequest, evaluateExtraction } from './lib/benchmark-fixture.mjs';
import { ollamaAdapter } from '../src/ollama.mjs';
const exec=promisify(execFile),api=ollamaAdapter();
const input=modelInput();
const report={version:1,startedAt:new Date().toISOString(),fixtureType:'screenshot-derived transcription; NOT actual X',fixture:'1000137090.jpg',model:input.model,promptVersion:'qwen-extraction-v2',think:false,stream:false,sampleIntervalMs:2000,metricSources:{gpu:'nvidia-smi whole GPU memory.used MiB; includes background apps',processRam:'PowerShell CIM process parent/name graph rooted in ollama/runner/llama/ggml, then Get-Process WorkingSet64 / PrivateMemorySize64; shared pages may double-count',systemRam:'node os.freemem; whole system',limitations:'Sampled maxima can miss peaks; GPU not attributable to model. No GPU per-process metrics. ps size_vram indicates reported allocation, not isolation.'},samples:[],runs:[]};
async function sample(label){report.samples.push(await sampleLocalResources(label));}
const psRequest={method:'GET',url:'http://127.0.0.1:11434/api/ps'};
report.before=await api.ps(psRequest);if(report.before.body.models?.length)throw new Error('Resident model present; no benchmark or unload attempted');
report.request=await extractionRequest();report.inputUtf8Bytes=Buffer.byteLength(JSON.stringify(report.request.body.messages));
let owned=false,timer,activeSample=Promise.resolve();
try{await sample('baseline');timer=setInterval(()=>{activeSample=activeSample.then(()=>sample('during'));},2000);
for(const kind of ['cold','warm']){owned=true;const start=performance.now();let response;try{response=await api.extract(report.request);}catch(e){response={error:e.message};}
const durationMs=performance.now()-start;const residency=await api.ps(psRequest);const cliResidency=await exec('ollama',['ps']).then(r=>r.stdout.trim()).catch(e=>'unavailable: '+e.message);
const evaluated=await evaluateExtraction(response);
report.runs.push({kind,durationMs,response,residency,cliResidency,evaluation:{status:evaluated.status,reviewItems:evaluated.reviewItems,fieldTruePositive:evaluated.correctFields,fieldFalsePositive:evaluated.incorrectFields,fieldFalseNegative:evaluated.expectedFields-evaluated.correctFields,fieldPrecision:evaluated.fieldPrecision,fieldRecall:evaluated.fieldRecall,ticketPeriodsCorrect:evaluated.ticketPeriodsCorrect,eventCorrect:evaluated.eventCorrect,falseMerges:0,hallucinatedCriticalValues:evaluated.hallucinatedCriticalValues,automaticSyncCoverage:evaluated.previewEligibility,scope:'one screenshot transcription; false merge estimate not meaningful without multi-event corpus'}});
await sample(kind+'-after');if(response.error)break;}
}finally{clearInterval(timer);await activeSample;if(owned){report.unload=await api.unload({method:'POST',url:'http://127.0.0.1:11434/api/generate',body:{model:input.model.name,keep_alive:0}});report.after=await api.ps(psRequest);}await sample('final');report.finishedAt=new Date().toISOString();report.metricQuality={ram:'runner captured by descendant/name graph during inference; individual failed samples remain unavailable',accuracy:'Post-validation screenshot fixture fields and preview eligibility only; automaticSyncCoverage denotes preview eligibility, no Calendar writes. A one-Event corpus cannot establish false-merge rate.'};const ram=report.samples.flatMap(s=>Array.isArray(s.processRam)?s.processRam:[]);report.summary={gpuBaselineMiB:Number(report.samples[0].gpu.split(',')[2]),sampledGpuPeakMiB:Math.max(...report.samples.filter(s=>typeof s.gpu==='string').map(s=>Number(s.gpu.split(',')[2]))),runnerSampledPeakWorkingSetBytes:Math.max(0,...ram.filter(p=>p.ProcessName==='llama-server').map(p=>p.WorkingSet64)),runnerSampledPeakPrivateBytes:Math.max(0,...ram.filter(p=>p.ProcessName==='llama-server').map(p=>p.PrivateMemorySize64))};await mkdir(new URL('../outputs/',import.meta.url),{recursive:true});await writeFile(new URL('../outputs/qwen-benchmark.json',import.meta.url),JSON.stringify(report,null,2)+'\n');}
console.log(JSON.stringify({runs:report.runs.map(r=>({kind:r.kind,durationMs:r.durationMs,evaluation:r.evaluation})),after:report.after}));
