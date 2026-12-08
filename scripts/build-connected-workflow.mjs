import { readFile, writeFile } from 'node:fs/promises';

const base=new URL('../',import.meta.url);
const flow=JSON.parse(await readFile(new URL('workflows/automatic-schedule-x-model-calendar.json',base),'utf8'));
const pilot=JSON.parse(await readFile(new URL('outputs/x-api-live-pilot.json',base),'utf8'));
const activation=await readFile(new URL('config/production-activation.json',base),'utf8').then(JSON.parse).catch(error=>{if(error.code==='ENOENT')return {};throw error;});
const liveEnabled=['verification','production'].includes(activation.phase);
if(liveEnabled&&(!activation.spendApproved||activation.billingCycleCapUsd!==1||activation.autoRecharge!==false||!activation.contractVerified||!activation.oauthVerified||!activation.qualityValidated||!activation.allWritersSerialized))throw new Error('activation-evidence-incomplete');
const liveName='Live X Settings';
const schedule=flow.nodes.find(n=>n.type==='n8n-nodes-base.scheduleTrigger');
const oldScheduleName=schedule.name;
schedule.name='Every Three Days — 09:00 JST';schedule.disabled=activation.phase!=='production';
flow.connections[schedule.name]=flow.connections[oldScheduleName];delete flow.connections[oldScheduleName];
flow.nodes.find(n=>n.type==='n8n-nodes-base.manualTrigger').disabled=activation.phase==='production';
flow.name='Automatic Schedule — X → Qwen → Calendar';
flow.settings={...flow.settings,timezone:'Asia/Tokyo',executionTimeout:600,callerPolicy:'none'};
const input={version:1,namespace:'automatic-schedule-connected',sourceId:'sukiiro_drop',cycleId:'captured-x-83',retrievedAt:pilot.checkedAt,identityMatching:true,
  intake:{kind:'captured-x-preview',capture:{account:pilot.source,body:pilot.timeline.body}},
  model:{name:'qwen3.5:9b-q4_K_M',numCtx:8192,numPredict:3500,maxInputBytes:14000},calendarSync:{enabled:false}};
const replay=flow.nodes.find(n=>n.name==='Labelled Input');
replay.name='Saved X Posts — Preview Input';
replay.parameters.jsCode=`return [{json:{input:${JSON.stringify(input)}}}];`;
for(const outputs of Object.values(flow.connections))for(const branches of Object.values(outputs))for(const edges of branches)for(const edge of edges)if(edge.node==='Labelled Input')edge.node=replay.name;
flow.connections[replay.name]=flow.connections['Labelled Input'];delete flow.connections['Labelled Input'];
const vision={evidencePolicy:activation.setlistVision?.evidencePolicy??'image-transcription-v1',enabled:activation.setlistVision?.enabled===true,autoSync:activation.setlistVision?.autoSync===true,model:{...input.model,numPredict:2500},maxJobs:1,maxImages:4,maxBytes:8388608};
const review={evidencePolicy:activation.setlistReview?.evidencePolicy??'image-transcription-v1',action:'auto',enabled:activation.setlistReview?.enabled===true,policy:activation.setlistReview?.policy??'spotify-unique-title-v1',maxJobs:4};
const spotifyCredential=activation.spotify?.credentialId?{id:activation.spotify.credentialId,name:activation.spotify.credentialName??'Spotify Catalog — Client Credentials'}:null;
flow.nodes.find(n=>n.name==='Spotify Credential Gate').parameters.output=`={{ $json.spotifyDone ? 2 : ${spotifyCredential?'0':'1'} }}`;
if(spotifyCredential)flow.nodes.find(n=>n.name==='Spotify Catalog HTTP').credentials={oAuth2Api:spotifyCredential};
const live={...input,setlistVision:vision,setlistReview:review,cycleId:'set-at-execution',retrievedAt:'set-at-execution',intake:{kind:'x',accountId:pilot.source.id,contract:{verified:liveEnabled,fieldsParameter:'tweet.fields',longTextPath:'note_tweet.text',referencesField:'referenced_tweets',editHistoryField:'edit_history_tweet_ids'},bounds:{...(activation.bounds??{maxPages:1,maxPosts:5,pageSize:5}),startTime:activation.bootstrapStart??'2026-12-03T11:00:00Z'}},calendarSync:{enabled:liveEnabled,gates:{xAccess:liveEnabled,oauthVerified:liveEnabled,qualityValidated:liveEnabled,allWritersSerialized:liveEnabled}}};
flow.nodes.push({id:'live-input',name:liveName,type:'n8n-nodes-base.code',typeVersion:2,position:[220,-220],parameters:{mode:'runOnceForAllItems',jsCode:`if($execution.mode==='manual'&&${JSON.stringify(activation.phase!=='verification')})throw new Error('Live manual execution is disabled; use the approved schedule');\nconst input=${JSON.stringify(live)};\ninput.cycleId='live:'+Date.now();input.retrievedAt=new Date().toISOString();\nreturn [{json:{input}}];`}});
flow.connections[schedule.name]={main:[[{node:liveName,type:'main',index:0}]]};
flow.connections[liveName]={main:[[{node:'Start Cycle',type:'main',index:0}]]};
const replayConfig=activation.setlistBackfill??{};
const backfill={...live,setlistVision:{...vision,maxJobs:2},intake:{...live.intake,syncKey:'setlist-backfill:'+live.sourceId,setlistsOnly:true,searchQuery:'from:'+live.sourceId+' (#透色セトリ OR セトリ OR セットリスト) -is:retweet',bounds:{maxPages:2,maxPosts:100,pageSize:10,startTime:replayConfig.startTime??'configure-reviewed-window',endTime:replayConfig.endTime??'configure-reviewed-window'}}};
const reviewInput={version:1,namespace:live.namespace,sourceId:live.sourceId,identityMatching:true,setlistReview:{...review,enabled:true,...(activation.setlistReview?.jobId?{jobId:activation.setlistReview.jobId}:{})},calendarSync:live.calendarSync};
replay.parameters.jsCode=`const manualMode=${JSON.stringify(activation.manualMode??'preview')};\nif(manualMode==='setlist-review'){\n const input=${JSON.stringify(reviewInput)};\n input.cycleId='setlist-review:'+Date.now();input.retrievedAt=new Date().toISOString();\n return [{json:{input}}];\n}\nif(manualMode==='setlist-backfill'){\n if(!${JSON.stringify(replayConfig.enabled===true)})throw new Error('Seven-day replay is not configured for controlled execution');\n const input=${JSON.stringify(backfill)};\n input.cycleId='setlist-backfill:'+Date.now();input.retrievedAt=new Date().toISOString();\n return [{json:{input}}];\n}\nreturn [{json:{input:${JSON.stringify(input)}}}];`;
if(activation.phase==='verification'&&!['setlist-backfill','setlist-review'].includes(activation.manualMode))flow.connections['Manual Preview']={main:[[{node:liveName,type:'main',index:0}]]};
const guidance=liveEnabled?`X account cap US$1 per billing cycle; auto recharge Off. Every3days09:00 JST. Phase: ${activation.phase}. Manual live calls only during controlled verification; production Manual Preview is disabled. Bootstrap starts2026-12-03; oversized batches remain retained for review.`:'Manual Preview reuses5 real X posts; no new paid fetch or Calendar writes. Live gates remain closed.';
flow.nodes.push({id:'scope-note',name:'Pipeline Scope',type:'n8n-nodes-base.stickyNote',typeVersion:1,position:[0,-600],parameters:{width:760,height:270,content:'## Text-first pipeline / 文字優先流程\n'+guidance+'\nSetlists route before event inference into Processing Queue. Vision runs after text unload. Automatic Spotify title policy is '+(review.enabled?'enabled':'disabled')+'; catalog credential is '+(spotifyCredential?'bound':'missing (retained hold)')+'. Unique same-artist spelling corrections may patch one owned existing Calendar item. Unmatched/conflicting/ambiguous results remain retained. Seven-day replay keeps its isolated cursor. TimeTree remains later work.'}});
for(const n of flow.nodes){
  if(n.type==='n8n-nodes-base.httpRequest')n.typeVersion=4.5;
  if(n.name==='X Read Only HTTP'){
    n.disabled=!liveEnabled;n.parameters.genericAuthType='httpTemplatedCustomAuth';
    n.parameters.options.redirect={redirect:{followRedirects:false}};
  }
  if(n.name==='Google Calendar OAuth2 HTTP')n.disabled=!liveEnabled;
}
await writeFile(new URL('workflows/automatic-schedule-connected.json',base),JSON.stringify(flow,null,2)+'\n');
function literal(v){
  if(typeof v==='string'&&v.startsWith('=')&&v.includes('{{'))return `expr(${JSON.stringify(v.slice(1))})`;
  if(Array.isArray(v))return '['+v.map(literal).join(',')+']';
  if(v&&typeof v==='object')return '{'+Object.entries(v).map(([k,value])=>JSON.stringify(k)+':'+literal(value)).join(',')+'}';
  return JSON.stringify(v);
}
const lines=["import { workflow, node, trigger, sticky, expr, newCredential } from '@n8n/workflow-sdk';"];
const variables=new Map(flow.nodes.map((n,i)=>[n.name,`step${i}`]));
for(const n of flow.nodes){
  const variable=variables.get(n.name);
  if(n.type==='n8n-nodes-base.stickyNote'){lines.push(`const ${variable}=sticky(${JSON.stringify(n.parameters.content)},[],{color:4});`);continue;}
  const config=Object.fromEntries(['name','disabled','alwaysOutputData','onError','position'].filter(k=>n[k]!==undefined).map(k=>[k,n[k]]));config.parameters=n.parameters;
  let code=literal(config);
  if(n.name==='X Read Only HTTP')code=code.slice(0,-1)+',credentials:{httpTemplatedCustomAuth:newCredential("X API — YOUR_X_ACCOUNT")}}';
  if(n.name.startsWith('Google Calendar '))code=code.slice(0,-1)+',credentials:{googleCalendarOAuth2Api:newCredential("Google Calendar account")}}';
  if(n.name==='Spotify Catalog HTTP'&&spotifyCredential)code=code.slice(0,-1)+',credentials:{oAuth2Api:'+JSON.stringify(spotifyCredential)+'}}';
  const sample=['Dispatch','Route Command'].includes(n.name)?{done:false,halted:false,state:{},command:{type:'table.get',table:'Sync State',key:'example',sourceId:'sukiiro_drop',row:{key:'example',source_id:'sukiiro_drop',status:'processing',payload_json:'{}'},request:{method:'GET',url:'http://127.0.0.1:11434/api/ps',query:{},body:{},headers:{}}}}:n.name==='Prepare Setlist Media'?{mediaUrl:'https://pbs.twimg.com/media/example.jpg'}:['Prepare Spotify Request','Spotify Credential Gate','Acknowledge Spotify Catalog','Spotify Response Route'].includes(n.name)?{state:{},spotifyDone:false,request:{url:'https://api.spotify.com/v1/search',query:{q:'artist:透色ドロップ',type:'track',limit:10}},spotify:{catalog:false}}:{};
  lines.push(`const ${variable}=${n.type.endsWith('Trigger')? 'trigger':'node'}({type:${JSON.stringify(n.type)},version:${n.typeVersion},config:${code},output:[${JSON.stringify(sample)}]});`);
}
lines.push("const connected=workflow('automatic-schedule-connected','Automatic Schedule — X → Qwen → Calendar');");
for(const variable of variables.values())lines.push(`connected.add(${variable});`);
for(const [from,types]of Object.entries(flow.connections))for(const [index,edges]of types.main.entries())for(const edge of edges)lines.push(`connected.add(${variables.get(from)}.output(${index}).to(${variables.get(edge.node)}));`);
const grouped=flow.nodes.filter(n=>!n.type.endsWith('Trigger')&&![replay.name,liveName].includes(n.name));
lines.push(`connected.group('X → Tables → Qwen → Calendar',[${grouped.map(n=>variables.get(n.name)).join(',')}],{description:${JSON.stringify(liveEnabled?'Persist evidence, run one local batch, unload, validate/deduplicate and sync owned Calendar Events under the approved US$1 cycle cap.':'Persist evidence, run one local text batch, unload, validate/deduplicate and route approved Calendar commands. Live gates remain closed.')}});`);
lines.push('export default connected;');
await writeFile(new URL('workflows/automatic-schedule-connected.sdk.mjs',base),lines.join('\n')+'\n');
console.log(`Connected graph generated: ${flow.nodes.length} nodes; phase:${activation.phase??'preview'}.`);
