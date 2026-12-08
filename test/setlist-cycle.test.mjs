import {test} from 'node:test';
import assert from 'node:assert/strict';
import {runCycle} from '../src/coordinator.mjs';
const settings={name:'qwen3.5:9b-q4_K_M',numCtx:8192,numPredict:2500,maxInputBytes:14000};
const post=(id,text,extra={})=>({id,revision:id,text,url:`https://x.com/sukiiro_drop/status/${id}`,sourceKind:'x-api-text',references:[],media:[],...extra});
const input=posts=>({version:1,namespace:'setlist-test',sourceId:'sukiiro_drop',cycleId:'one',retrievedAt:'2026-12-06T12:00:00Z',identityMatching:true,posts,model:settings});
function tables(){const data=new Map();return {async get(t,k){return data.get(t+k)??[];},async upsert(t,k,r){data.set(t+k,[r]);return [r];},async findEvents(){return [...data.entries()].filter(([k])=>k.startsWith('Events')).flatMap(([,r])=>r);},async findJobs(){return [...data.entries()].filter(([k])=>k.startsWith('Processing Queue')).flatMap(([,r])=>r);}};}
const model=output=>({async ps(){return {statusCode:200,body:{models:[]}};},async extract(){return {statusCode:200,body:{done:true,message:{content:JSON.stringify(output)}}};},async unload(){return {statusCode:200,body:{}};}});
test('labelled #透色セトリ is retained as a durable setlist job before event inference',async()=>{
 const p=post('201','#透色セトリ',{media:[{type:'photo',url:'https://pbs.twimg.com/media/set.jpg'}]});
 const r=await runCycle(input([p]),{tables:tables(),model:{async ps(){throw new Error('setlist cannot enter text inference');}}});
 assert.equal(r.events.length,0); const job=r.queue.find(j=>j.kind==='setlist');assert.ok(job);assert.equal(job.status,'pending');assert.deepEqual(job.post,p);assert.equal(r.queue.find(j=>j.kind==='text-batch').relevance.dispositions[0].status,'setlist');
});

test('emoji and punctuation end explicit setlist tags before Event inference',async()=>{
 for(const text of ['#透色セトリ🎶','#透色セトリ、','#セットリスト「冬公演」','#setlist🎤']){
  const r=await runCycle(input([post('201',text)]),{tables:tables(),model:{async ps(){throw new Error('setlist cannot enter Event inference');}}});
  assert.notEqual(r.status,'halted',text);assert.equal(r.events.length,0,text);
  assert.equal(r.queue.find(j=>j.kind==='setlist')?.status,'pending',text);
  assert.equal(r.queue.find(j=>j.kind==='text-batch').relevance.dispositions[0].status,'setlist',text);
 }
});

test('a longer hashtag stays a text candidate rather than matching its setlist prefix',async()=>{
 for(const text of ['#透色セトリア','#setlist2','#setlist_extra','#セトリ\u0301']){
  const r=await runCycle(input([post('201',text)]),{tables:tables(),model:model({events:[],dispositions:[{sourcePostId:'201',status:'irrelevant',eventIndexes:[],reason:'unrelated hashtag'}]})});
  assert.equal(r.queue.some(j=>j.kind==='setlist'),false,text);
  assert.equal(r.queue.find(j=>j.kind==='text-batch').relevance.dispositions[0].status,'candidate',text);
 }
});
const mediaUrl='https://pbs.twimg.com/media/set.jpg';
const setpost=()=>post('201','#透色セトリ',{references:[{id:'101',type:'quoted'}],media:[{type:'photo',url:mediaUrl}]});
const visionOutput=()=>({status:'complete',reason:'',transcription:'冬公演\n2026.12.06\n会場A\nOverture\n君と歩く\nアンコール：希望',identity:{title:{raw:'冬公演',quote:'冬公演',imageUrl:mediaUrl},date:{raw:'2026.12.06',quote:'2026.12.06',imageUrl:mediaUrl},venue:{raw:'会場A',quote:'会場A',imageUrl:mediaUrl}},songs:[{title:'Overture',kind:'overture',quote:'Overture',imageUrl:mediaUrl},{title:'君と歩く',kind:'song',quote:'君と歩く',imageUrl:mediaUrl},{title:'希望',kind:'encore',quote:'アンコール：希望',imageUrl:mediaUrl}]});
async function seed(t){const p=post('101','冬公演\n日程：2026年12月6日\n会場：会場A\n開演：19:00');const f=(raw,quote)=>({raw,quote,sourcePostId:'101'});return runCycle(input([p]),{tables:t,model:model({events:[{sourcePostIds:['101'],fields:{title:f('冬公演','冬公演'),date:f('2026年12月6日','日程：2026年12月6日'),venue:f('会場A','会場：会場A'),show:f('19:00','開演：19:00')},ticketSales:[]}],dispositions:[{sourcePostId:'101',status:'event',eventIndexes:[0],reason:''}]})});}
const visionInput=posts=>({...input(posts),setlistVision:{enabled:true,autoSync:true,model:settings,maxJobs:10,maxImages:4,maxBytes:8388608}});
const media={async prepare(){return {images:[{url:mediaUrl,base64:'aGVsbG8=',mimeType:'image/jpeg'}]};}};

test('post title and explicit spaced image date preserve source evidence when matching an owned Event',async()=>{
 const t=tables(),first=await seed(t),p=setpost(),out=visionOutput();
 p.references=[];p.text='「冬公演」ありがとうございました\n#透色セトリ';
 out.identity.title={raw:'冬公演',quote:'「冬公演」',modality:'text'};
 out.identity.date={raw:'2026. 12. 06',quote:'2026. 12. 06',modality:'image',imageUrl:mediaUrl};
 out.identity.venue={raw:'会場A',quote:'@会場A',modality:'image',imageUrl:mediaUrl};
 out.transcription='2026. 12. 06\n@会場A\nOverture\n1 君と歩く\nアンコール：希望';
 out.songs[1].quote='1 君と歩く';
 const r=await runCycle(visionInput([p]),{tables:t,model:model(out),media});
 assert.equal(r.queue.find(j=>j.kind==='setlist').status,'complete');
 assert.equal(r.events[0].id,first.events[0].id);
 const extraction=r.events[0].setlists[0];
 assert.equal(extraction.identity.date.normalized,'2026-12-06');
 assert.equal(extraction.identity.date.raw,'2026. 12. 06');
 assert.equal(extraction.identity.date.evidence.imageUrl,mediaUrl);
 assert.equal(extraction.identity.title.evidence.modality,'text');
 assert.deepEqual(extraction.songs.map(s=>s.title),['Overture','君と歩く','希望']);
 assert.equal(extraction.songs[1].evidence.quote,'1 君と歩く');
});

test('image identity still holds unsupported quotes and dates without an explicit year',async()=>{
 for(const kind of ['unsupported-quote','missing-year']){
  const t=tables();await seed(t);const p=setpost(),out=visionOutput();
  p.references=[];p.text='冬公演 ありがとうございました\n#透色セトリ';
  out.identity.title={raw:'冬公演',quote:'冬公演',modality:'text'};
  out.identity.date.modality='image';out.identity.venue.modality='image';
  if(kind==='unsupported-quote')out.identity.venue.quote='架空の会場A';
  else {out.identity.date.raw='12. 06';out.identity.date.quote='12. 06';out.transcription='12. 06\n会場A\nOverture\n君と歩く\nアンコール：希望';}
  const r=await runCycle(visionInput([p]),{tables:t,model:model(out),media});
  assert.equal(r.queue.find(j=>j.kind==='setlist').status,'review',kind);
  assert.equal(r.queue.find(j=>j.kind==='setlist').error,kind==='unsupported-quote'?'unsupported-setlist-image-evidence':'unsupported-setlist-date',kind);
  assert.equal(r.events.length,0,kind);assert.equal(r.calendarPlan.length,0,kind);
 }
});
test('labelled ordered image songs enrich one referenced owned Event, render once and replay without inference',async()=>{
 const t=tables();const first=await seed(t);let calls=0;const m=model(visionOutput());m.extract=async req=>{calls++;assert.deepEqual(req.body.messages[1].images,['aGVsbG8=']);return {statusCode:200,body:{done:true,message:{content:JSON.stringify(visionOutput())}}};};
 const r=await runCycle(visionInput([setpost()]),{tables:t,model:m,media});assert.equal(r.events.length,1);assert.equal(r.events[0].id,first.events[0].id);assert.deepEqual(r.events[0].setlists[0].songs.map(s=>s.title),['Overture','君と歩く','希望']);assert.equal(r.events[0].setlists[0].songs[0].evidence.modality,'image');assert.match(r.calendarPlan[0].payload.description,/【セットリスト】[\s\S]*Overture[\s\S]*君と歩く[\s\S]*希望/);assert.equal(r.queue.find(j=>j.kind==='setlist').status,'complete');
 const again=await runCycle({...visionInput([setpost()]),cycleId:'two'},{tables:t,model:m,media});assert.equal(calls,1);assert.equal(again.queue.find(j=>j.kind==='setlist').status,'complete');
});
test('unmatched, conflicting and foreign setlists remain review-only and never create Events',async()=>{
 for(const kind of ['unmatched','conflicting','foreign','post-date-only']){
  const t=tables();if(kind!=='unmatched')await seed(t);const p=setpost(),out=visionOutput();
  if(kind==='conflicting')out.identity.venue={raw:'会場B',quote:'会場B',imageUrl:mediaUrl},out.transcription+='\n会場B';
  if(kind==='foreign')p.references=[],p.text='#透色セトリ',out.identity.title={raw:'別公演',quote:'別公演',imageUrl:mediaUrl},out.transcription+='\n別公演';
  if(kind==='post-date-only')p.references=[],out.identity={},p.createdAt='2026-12-06T12:00:00Z';
  const r=await runCycle(visionInput([p]),{tables:t,model:model(out),media});assert.equal(r.events.length,0,kind);assert.equal(r.calendarPlan.length,0,kind);assert.equal(r.queue.find(j=>j.kind==='setlist').status,'review',kind);assert.ok(r.reviewItems.length,kind);
 }
});
test('image-derived extraction is retained for review while quality approval is absent',async()=>{
 const t=tables();await seed(t);const i=visionInput([setpost()]);delete i.setlistVision.autoSync;
 const r=await runCycle(i,{tables:t,model:model(visionOutput()),media});assert.equal(r.events.length,0);const job=r.queue.find(j=>j.kind==='setlist');assert.equal(job.status,'review');assert.equal(job.error,'vision-quality-not-approved');assert.equal(job.extraction.songs[1].title,'君と歩く');assert.ok(job.matchedEventId);
});
test('seven-day setlist replay freezes its window, isolates cursor and ignores event announcements',async()=>{
 const t=tables();await t.upsert('Sync State','sukiiro_drop',{key:'sukiiro_drop',source_id:'sukiiro_drop',payload_json:JSON.stringify({version:1,sourceId:'sukiiro_drop',completedCursor:'999',status:'preview-ready'})});
 const i={...visionInput([]),intake:{kind:'x',syncKey:'setlist-backfill:sukiiro_drop',setlistsOnly:true,searchQuery:'from:sukiiro_drop (#透色セトリ OR セトリ OR セットリスト) -is:retweet',accountId:'42',contract:{verified:true,fieldsParameter:'tweet.fields',longTextPath:'note_tweet.text',referencesField:'referenced_tweets',editHistoryField:'edit_history_tweet_ids'},bounds:{maxPages:1,pageSize:10,maxPosts:10,startTime:'2026-11-29T12:00:00Z',endTime:'2026-12-06T12:00:00Z'}}};
 delete i.posts;i.setlistVision.enabled=false;let calls=0;
 const source={async resolveAccount(){return {statusCode:200,body:{data:{id:'42',username:'sukiiro_drop'}}};},async fetchPage(req){calls++;assert.equal(req.url,'https://api.x.com/2/tweets/search/recent');assert.equal(req.query.query,'from:sukiiro_drop (#透色セトリ OR セトリ OR セットリスト) -is:retweet');assert.equal(req.query.start_time,'2026-11-29T12:00:00Z');assert.equal(req.query.end_time,'2026-12-06T12:00:00Z');assert.equal(req.query.since_id,undefined);return {statusCode:200,body:{data:[{id:'201',author_id:'42',text:'#透色セトリ',edit_history_tweet_ids:['201']},{id:'202',author_id:'42',text:'冬公演\n日程：2026年12月6日\n会場：会場A\n開演：19:00',edit_history_tweet_ids:['202']}],meta:{}}};}};
 const r=await runCycle(i,{tables:t,source,model:{async ps(){throw new Error('non-setlist cannot enter extraction');}}});assert.equal(r.events.length,0);assert.ok(r.queue.some(j=>j.kind==='setlist'));assert.equal(JSON.parse((await t.get('Sync State','sukiiro_drop'))[0].payload_json).completedCursor,'999');
 const again=await runCycle({...i,cycleId:'again'},{tables:t,source});assert.equal(calls,1);assert.equal(again.syncState.backfillComplete,true);
});

test('seven-day replay reuses the canonical setlist revision despite changed page context',async()=>{
 const t=tables();
 const original={id:'201',author_id:'42',text:'#透色セトリ',edit_history_tweet_ids:['201']};
 const i={...input([]),intake:{kind:'x',accountId:'42',contract:{verified:true,fieldsParameter:'tweet.fields',longTextPath:'note_tweet.text',referencesField:'referenced_tweets',editHistoryField:'edit_history_tweet_ids'},bounds:{maxPages:1,pageSize:10,maxPosts:10,startTime:'2026-11-29T12:00:00Z'}}};delete i.posts;
 const source=body=>({async resolveAccount(){return {statusCode:200,body:{data:{id:'42',username:'sukiiro_drop'}}};},async fetchPage(){return {statusCode:200,body:{data:[original],meta:{},...body}};}});
 const first=await runCycle(i,{tables:t,source:source({includes:{tweets:[{id:'100',text:'original page context'}]}})});
 const canonical=first.queue.find(j=>j.kind==='setlist');assert.ok(canonical);
 const replay={...i,cycleId:'replay',retrievedAt:'2026-12-06T12:01:00Z',intake:{...i.intake,syncKey:'setlist-backfill:sukiiro_drop',setlistsOnly:true,bounds:{...i.intake.bounds,endTime:'2026-12-06T12:00:00Z'}}};
 const r=await runCycle(replay,{tables:t,source:source({includes:{tweets:[{id:'300',text:'different page context'}]},errors:[{resource_id:'300',detail:'unavailable expansion'}]})});
 assert.notEqual(r.status,'halted');assert.equal(r.syncState.backfillComplete,true);
 assert.deepEqual(r.queue.find(j=>j.kind==='setlist'),{version:1,...canonical});
 assert.deepEqual(JSON.parse((await t.get('Raw Posts','sukiiro_drop:201:201'))[0].payload_json).referenceContext,[{id:'100',text:'original page context'}]);
 assert.equal(JSON.parse((await t.get('Sync State','sukiiro_drop'))[0].payload_json).completedCursor,'201');
 assert.equal(JSON.parse((await t.get('Processing Queue','setlist:sukiiro_drop:201:201'))[0].payload_json).post.sourceErrors.length,0);
});

test('replaying a source revision still rejects changed source content and preserves retained evidence',async()=>{
 for(const field of ['text','originalPayload','url','authorId']){
  const t=tables(),p=post('201','#透色セトリ',{authorId:'42',originalPayload:{id:'201',text:'#透色セトリ'}});
  await runCycle(input([p]),{tables:t});
  const changed={...p};changed[field]=field==='originalPayload'?{id:'201',text:'#透色セトリ changed'}:p[field]+' changed';
  const r=await runCycle({...input([changed]),cycleId:'changed'},{tables:t});
  assert.equal(r.status,'halted',field);assert.match(r.error,/source.*conflict/,field);
  assert.deepEqual(JSON.parse((await t.get('Processing Queue','setlist:sukiiro_drop:201:201'))[0].payload_json).post,p,field);
 }
});
test('a failed Event persistence recovers stored setlist extraction on a fresh cycle without inference',async()=>{
 const t=tables();await seed(t);let fail=true,calls=0;const upsert=t.upsert;t.upsert=async(table,key,row)=>{if(table==='Events'&&fail)throw new Error('table unavailable');return upsert(table,key,row);};const m=model(visionOutput());const extract=m.extract;m.extract=async req=>{calls++;return extract(req);};
 const first=await runCycle(visionInput([setpost()]),{tables:t,model:m,media});assert.equal(first.status,'halted');fail=false;const second=await runCycle({...visionInput([]),cycleId:'recover'},{tables:t,model:m,media});assert.equal(second.events.length,1);assert.equal(calls,1);assert.equal(second.events[0].setlists.length,1);
});
test('setlist runtime failures retain retry state and unload owned inference before retrying',async()=>{
 for(const kind of ['request','unload','residency','media']){
  const t=tables();await seed(t);const m=model(visionOutput());let unloaded=0,extracted=0;const extract=m.extract;m.extract=async req=>{extracted++;return kind==='request'?{error:'local-timeout'}:extract(req);};m.unload=async()=>{unloaded++;return kind==='unload'?{error:'unload-timeout'}:{statusCode:200,body:{}};};let ps=0;m.ps=async()=>({statusCode:200,body:{models:kind==='residency'&&ps++===1?[{name:settings.name}]:[]}});
  const r=await runCycle(visionInput([setpost()]),{tables:t,model:m,media:kind==='media'?{async prepare(){return {error:'network-timeout'};}}:media});const j=r.queue.find(j=>j.kind==='setlist');assert.equal(j.status,'retry',kind);assert.equal(r.events.length,0,kind);assert.equal(unloaded,kind==='media'?0:1,kind);assert.equal(extracted,kind==='media'?0:1,kind);assert.equal(j.retryAt,'2026-12-06T12:01:00.000Z');
  const recovered=await runCycle({...visionInput([]),cycleId:'retry',retrievedAt:'2026-12-06T12:02:00Z'},{tables:t,model:model(visionOutput()),media});assert.equal(recovered.events.length,1,kind);assert.equal(recovered.queue.find(j=>j.kind==='setlist').error,null,kind);
 }
});
test('text unload is confirmed before vision and later announcement updates retain accumulated setlists',async()=>{
 const t=tables();await seed(t);const p=post('101','冬公演\n日程：2026年12月6日\n会場：会場A\n開演：19:00');const f=(raw,quote)=>({raw,quote,sourcePostId:'101'});const text={events:[{sourcePostIds:['101'],fields:{title:f('冬公演','冬公演'),date:f('2026年12月6日','日程：2026年12月6日'),venue:f('会場A','会場：会場A'),show:f('19:00','開演：19:00')},ticketSales:[]}],dispositions:[{sourcePostId:'101',status:'event',eventIndexes:[0],reason:''}]};const calls=[];const m=model(text);m.ps=async()=>{calls.push('ps');return {statusCode:200,body:{models:[]}};};m.extract=async req=>{calls.push(req.phase==='setlist'?'vision':'text');return {statusCode:200,body:{done:true,message:{content:JSON.stringify(req.phase==='setlist'?visionOutput():text)}}};};m.unload=async()=>{calls.push('unload');return {statusCode:200,body:{}};};
 const r=await runCycle(visionInput([p,setpost()]),{tables:t,model:m,media});assert.deepEqual(calls,['ps','text','unload','ps','ps','vision','unload','ps']);assert.equal(r.events[0].setlists.length,1);
 const later=await runCycle({...input([p]),cycleId:'later'},{tables:t,model:model(text)});assert.equal(later.events[0].setlists.length,1);assert.match(later.calendarPlan[0].payload.description,/【セットリスト】/);
});
test('approved setlist updates the same owned Calendar item through its existing fingerprint path',async()=>{
 const t=tables();const first=await seed(t);const event=first.events[0];const data=new Map();let inserts=0,patches=0;
 const calendar={async getPrimary(){return {statusCode:200,body:{id:'primary-user@example.com'}};},async get(r){return data.has(r.eventId)?{statusCode:200,body:data.get(r.eventId)}:{statusCode:404,body:{}};},async insert(r){inserts++;const body={...r.body,etag:'1',colorId:'7'};data.set(r.eventId,body);return {statusCode:200,body};},async patch(r){patches++;assert.equal(r.headers['If-Match'],'1');const body={...data.get(r.eventId),...r.body,etag:'2'};data.set(r.eventId,body);return {statusCode:200,body};}};
 const config={enabled:true,gates:{xAccess:true,oauthVerified:true,qualityValidated:true,allWritersSerialized:true}};
 // Empty core work synchronizes the existing independently labelled Event.
 const initial=await runCycle({...input([]),calendarSync:config},{tables:t,model:model({events:[],dispositions:[]}),calendar});assert.equal(initial.status,'synced');
 const scan=t.findEvents;let scans=0;t.findEvents=async source=>{if(++scans===2)throw new Error('interrupted before Calendar continuation');return scan(source);};
 const interrupted=await runCycle({...visionInput([setpost()]),calendarSync:config},{tables:t,model:model(visionOutput()),media,calendar});assert.equal(interrupted.status,'halted');
 const r=await runCycle({...visionInput([]),cycleId:'recover-calendar',calendarSync:config},{tables:t,model:model({events:[],dispositions:[]}),media,calendar});assert.equal(r.status,'synced');assert.equal(r.events[0].id,event.id);assert.equal(inserts,1);assert.equal(patches,1);assert.equal([...data.values()][0].colorId,'7');assert.match([...data.values()][0].description,/【セットリスト】/);
});
