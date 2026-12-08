import {test} from 'node:test';
import assert from 'node:assert/strict';
import {runCycle} from '../src/coordinator.mjs';

import {artistId,imageUrl,input as reviewInput,spotify,save,fixture} from '../fixtures/setlist-cycle.mjs';

const input=()=>{const value=reviewInput();return {...value,setlistReview:{...value.setlistReview,evidencePolicy:'image-source-lines-v2'}};};

test('explicit reader policy accepts direct image lines with audited legacy response and narrow derivations',async()=>{
 for(const explicit of [false,true]){
 const {t,c,job,wire}=await fixture();
 wire.identity.title.raw=job.post.text.split('\n')[0];wire.identity.title.quote=wire.identity.title.raw;
 wire.identity.venue.raw='@ベルサール秋葉原';wire.identity.venue.quote=wire.identity.venue.raw;
 wire.transcription='1 君と歩いて行く';wire.songs[0].quote=wire.transcription;
 job.error='unsupported-setlist-image-evidence';job.modelResponse.body.message.content=JSON.stringify(wire);
 await save(t,'Processing Queue',job);
 const i=input();if(!explicit)delete i.setlistReview.evidencePolicy;
 const r=await runCycle(i,{tables:t,calendar:c,spotify});
 assert.equal(r.status,explicit?'synced':'review');assert.equal(c.patches.length,explicit?1:0);
 const retained=r.queue.find(j=>j.kind==='setlist');assert.deepEqual(retained.modelResponse,job.modelResponse);
 if(explicit){
  assert.equal(retained.approval.evidenceEvaluation.policy,'image-source-lines-v2');
  assert.equal(retained.approval.evidenceEvaluation.originalProtocol,null);
  assert.equal(retained.approval.evidenceEvaluation.originalRejection,'unsupported-setlist-image-evidence');
  assert.equal(r.events[0].setlists[0].identity.title.normalized,'SPARK 2026 -秋葉原冬祭-');
  assert.equal(r.events[0].setlists[0].identity.venue.raw,'@ベルサール秋葉原');
  assert.match(retained.approval.binding,/image-source-lines-v2/);
 }
 }
});

test('versioned direct-image extraction requests explicit source and modality without redundant transcription',async()=>{
 const {t,c,job,wire}=await fixture();job.status='pending';delete job.modelResponse;await save(t,'Processing Queue',job);
 const settings={name:'qwen3.5:9b-q4_K_M',numCtx:8192,numPredict:2500,maxInputBytes:14000};
 Object.assign(wire,{protocol:'image-source-lines-v2',sourcePostId:job.post.id,sourceRevision:job.post.revision,status:'complete',reason:''});delete wire.transcription;
 for(const song of wire.songs)song.modality='image';
 const i={...input(),setlistReview:undefined,identityMatching:true,posts:[job.post],model:settings,setlistVision:{enabled:true,autoSync:false,evidencePolicy:'image-source-lines-v2',model:settings}};
 const r=await runCycle(i,{tables:t,calendar:c,media:{async prepare(){return {images:[{url:imageUrl,base64:'aGVsbG8=',mimeType:'image/jpeg'}]};}},model:{async ps(){return {statusCode:200,body:{models:[]}};},async unload(){return {statusCode:200,body:{}};},async extract(request){
  assert.equal(request.body.format.properties.protocol.const,'image-source-lines-v2');
  assert.equal(request.body.format.required.includes('transcription'),false);
  assert.equal(JSON.parse(request.body.messages[1].content).post.revision,job.post.revision);
  return {statusCode:200,body:{done:true,message:{content:JSON.stringify(wire)}}};
 }}});
 const result=r.queue.find(j=>j.kind==='setlist');assert.equal(result.error,'vision-quality-not-approved');
 assert.equal(result.extraction.evidenceEvaluation.originalProtocol,'image-source-lines-v2');
 assert.equal(result.extraction.transcription,undefined);assert.equal(c.patches.length,0);
});

test('direct reader holds absent or misattributed evidence, uncertain output and ambiguous title grammar',async()=>{
 const cases={
  'missing-image-url':({wire})=>delete wire.identity.date.imageUrl,
  'foreign-image-url':({wire})=>wire.songs[0].imageUrl='https://pbs.twimg.com/media/foreign.jpg',
  'text-date':({wire})=>wire.identity.date.modality='text',
  'missing-modality':({wire})=>delete wire.identity.venue.modality,
  'fabricated-title':({wire})=>wire.identity.title.raw='invented',
  'bad-song-quote':({wire})=>wire.songs[0].quote='unrelated',
  'missing-date':({wire})=>delete wire.identity.date,
  'yearless-date':({wire})=>Object.assign(wire.identity.date,{raw:'12.05',quote:'12.05'}),
  'invalid-date':({wire})=>Object.assign(wire.identity.date,{raw:'2026.02.30',quote:'2026.02.30'}),
  'unknown-venue':({wire})=>Object.assign(wire.identity.venue,{raw:'未知の会場',quote:'未知の会場'}),
  'wrong-source':({job})=>job.post.url='https://x.com/foreign/status/201',
  'ambiguous-title':({job})=>job.post.text='『SPARK 2026 -秋葉原冬祭-』『別公演』ありがとうございました\n#透色セトリ',
  'unknown-thanks':({job})=>job.post.text='『SPARK 2026 -秋葉原冬祭-』大盛況でした\n#透色セトリ',
  'truncated':({job})=>job.modelResponse.body.done_reason='length',
  'wrong-protocol-source':({wire})=>Object.assign(wire,{protocol:'image-source-lines-v2',sourcePostId:'999',sourceRevision:'201'}),
  'v2-song-text':({wire})=>{Object.assign(wire,{protocol:'image-source-lines-v2',sourcePostId:'201',sourceRevision:'201'});wire.songs[0].modality='text';},
  'v2-uncertain':({wire})=>{Object.assign(wire,{protocol:'image-source-lines-v2',sourcePostId:'201',sourceRevision:'201',status:'review',reason:'cropped card'});wire.songs[0].modality='image';},
 };
 for(const [name,mutate]of Object.entries(cases)){
  const f=await fixture();delete f.wire.transcription;mutate(f);f.job.modelResponse.body.message.content=JSON.stringify(f.wire);await save(f.t,'Processing Queue',f.job);
  const r=await runCycle(input(),{tables:f.t,calendar:f.c,spotify});
  assert.equal(r.status,'review',name);assert.equal(f.c.patches.length,0,name);assert.equal(f.c.inserts,1,name);
 }
});

test('Calendar retry rechecks evidence policy and durable evaluation audit before any patch',async()=>{
 for(const mode of ['direct-to-strict','strict-to-direct','audit-tampered']){
  const {t,c,job}=await fixture();let attempts=0;
  c.patch=async()=>{attempts++;return {statusCode:429,headers:{'retry-after':'1'}};};
  const first=input();if(mode==='strict-to-direct')delete first.setlistReview.evidencePolicy;
  await runCycle(first,{tables:t,calendar:c,spotify});assert.equal(attempts,1,mode);
  if(mode==='audit-tampered'){
   const retained=JSON.parse((await t.get('Processing Queue',job.id))[0].payload_json);
   retained.approval.evidenceEvaluation.originalProtocol='fabricated';await save(t,'Processing Queue',retained);
  }
  const next={...input(),retrievedAt:'2026-12-06T13:00:00Z'};
  if(mode==='direct-to-strict')delete next.setlistReview.evidencePolicy;
  const result=await runCycle(next,{tables:t,calendar:c,spotify});
  assert.equal(attempts,1,mode);assert.equal(result.status,'review',mode);
  assert.ok(result.reviewItems.some(v=>v.reason==='setlist-approval-stale-or-rejected'),mode);
 }
});

test('saved original SPARK response is replay-evaluated unchanged without claiming a new inference',async()=>{
 const {readFileSync}=await import('node:fs');
 const report=JSON.parse(readFileSync(new URL('../outputs/setlist-contract-original-spark-transcription-last.json',import.meta.url),'utf8'));
 const {t,c,job}=await fixture();job.status='complete';await save(t,'Processing Queue',job);
 const post=report.sourcePost,original=report.responses.find(v=>v.operation==='extract').response;
 const retained={...job,id:`setlist:sukiiro_drop:${post.id}:${post.revision}`,status:'review',post,sourcePostIds:[post.id],error:'unsupported-setlist-image-evidence',modelResponse:original};await save(t,'Processing Queue',retained);
 const names=['教えてよHashtag','君色クラゲ','最愛','君と夢と桜と恋と','夜明けカンパネラ'];
 const metadata={async catalog(){return {artistId,complete:true,provenance:{source:'spotify-web-api',url:`https://api.spotify.com/v1/artists/${artistId}/albums`,retrievedAt:input().retrievedAt,paginationComplete:true},tracks:names.map((name,n)=>({id:`s${n}`,name,uri:`spotify:track:s${n}`,external_urls:{spotify:`https://open.spotify.com/track/s${n}`},artists:[{id:artistId}]}))};}};
 const r=await runCycle(input(),{tables:t,calendar:c,spotify:metadata});
 assert.equal(r.status,'synced');assert.equal(c.patches.length,1);
 const approved=r.queue.find(j=>j.id===retained.id);assert.deepEqual(approved.modelResponse,original);
 assert.equal(approved.approval.evidenceEvaluation.originalProtocol,null);
 assert.equal(approved.approval.evidenceEvaluation.sourceBinding.attribution,'retained-job');
 assert.deepEqual(r.events[0].setlists[0].songs.map(v=>v.title),['Overture',...names]);
 assert.equal(r.events[0].setlists[0].transcription,JSON.parse(original.body.message.content).transcription);
 assert.equal(report.result.queue.find(j=>j.kind==='setlist').error,'unsupported-setlist-image-evidence');
});


test('vision and automatic review apply their independently configured image evidence policies',async()=>{
 for(const [visionPolicy,reviewPolicy,expectedStatus,expectedPatches] of [
  ['image-transcription-v1','image-source-lines-v2','synced',1],
  ['image-source-lines-v2','image-transcription-v1','review',0],
 ]){
  const {t,c,job,wire}=await fixture();job.status='pending';delete job.modelResponse;await save(t,'Processing Queue',job);
  const settings={name:'qwen3.5:9b-q4_K_M',numCtx:8192,numPredict:2500,maxInputBytes:14000};
  wire.status='complete';wire.reason='';
  if(visionPolicy==='image-source-lines-v2'){
   Object.assign(wire,{protocol:'image-source-lines-v2',sourcePostId:'201',sourceRevision:'201'});delete wire.transcription;wire.songs[0].modality='image';
  }
  const i={...input(),identityMatching:true,posts:[job.post],model:settings,setlistVision:{enabled:true,autoSync:false,evidencePolicy:visionPolicy,model:settings}};
  i.setlistReview.evidencePolicy=reviewPolicy;
  let requestedProtocol;
  const r=await runCycle(i,{tables:t,calendar:c,spotify,media:{async prepare(){return {images:[{url:imageUrl,base64:'aGVsbG8=',mimeType:'image/jpeg'}]};}},model:{
   async ps(){return {statusCode:200,body:{models:[]}};},async unload(){return {statusCode:200,body:{}};},async extract(request){
    requestedProtocol=request.body.format.properties.protocol?.const??'image-transcription-v1';
    return {statusCode:200,body:{done:true,message:{content:JSON.stringify(wire)}}};
   }
  }});
  assert.equal(requestedProtocol,visionPolicy);
  assert.equal(r.status,expectedStatus,visionPolicy);assert.equal(c.patches.length,expectedPatches,visionPolicy);
  assert.deepEqual(r.queue.find(j=>j.id===job.id).modelResponse.body.message.content,JSON.stringify(wire));
 }
});


test('a resumed approved Calendar patch respects current evidence policy while retaining its frozen cycle',async()=>{
 for(const changed of [true,false]){
  const {t,c,job}=await fixture();
  const get=c.get;let unavailable=true;c.get=async request=>unavailable?{error:'temporarily unavailable'}:get.call(c,request);
  const first=await runCycle(input(),{tables:t,calendar:c,spotify});
  assert.equal(first.status,'halted');assert.equal(c.patches.length,0);
  const checkpoint=JSON.parse(JSON.stringify(first.resumeState));
  const next={...input(),cycleId:'replacement',posts:[{id:'999',revision:'999',text:'replacement is not the frozen source',url:'https://x.com/sukiiro_drop/status/999'}]};
  if(changed)delete next.setlistReview.evidencePolicy;
  unavailable=false;
  const resumed=await runCycle(next,{tables:t,calendar:c,resumeState:checkpoint});
  assert.equal(c.patches.length,changed?0:1);assert.equal(resumed.status,changed?'review':'synced');
  assert.deepEqual(resumed.queue.find(j=>j.id===job.id).modelResponse,job.modelResponse);
  assert.equal(resumed.events[0].setlists[0].sourcePostId,'201');
  assert.deepEqual(checkpoint,first.resumeState);
  if(changed)assert.ok(resumed.reviewItems.some(item=>item.reason==='setlist-approval-stale-or-rejected'));
 }
});
