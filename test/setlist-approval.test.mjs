import {test} from 'node:test';
import assert from 'node:assert/strict';
import {runCycle} from '../src/coordinator.mjs';
import {tables} from '../fixtures/setlist-cycle.mjs';
const artistId='32QUb4ma7QmWGJsKI9I2Sx',imageUrl='https://pbs.twimg.com/media/set.jpg';
const config={enabled:true,gates:{xAccess:true,oauthVerified:true,qualityValidated:true,allWritersSerialized:true}};
const base=()=>({version:1,namespace:'approval-test',sourceId:'sukiiro_drop',cycleId:'review',retrievedAt:'2026-12-06T12:00:00Z',setlistReview:{action:'auto',enabled:true,policy:'spotify-unique-title-v1'},calendarSync:config});
const track=(id,name,artist=artistId)=>({id,name,uri:`spotify:track:${id}`,external_urls:{spotify:`https://open.spotify.com/track/${id}`},artists:[{id:artist,name:'透色ドロップ'}]});
function calendar(){const data=new Map();return {data,inserts:0,patches:0,async getPrimary(){return {statusCode:200,body:{id:'primary-user@example.com'}};},async get(r){return data.has(r.eventId)?{statusCode:200,body:structuredClone(data.get(r.eventId))}:{statusCode:404};},async insert(r){this.inserts++;const body={...r.body,etag:'one',colorId:'7'};data.set(r.eventId,body);return {statusCode:200,body};},async patch(r){this.patches++;assert.equal(r.headers['If-Match'],data.get(r.eventId).etag);const body={...data.get(r.eventId),...r.body,etag:'two'};data.set(r.eventId,body);return {statusCode:200,body};}};}
async function fixture(t,c,titles=['Overture','君と歩いて行く']){
 const text='冬公演\n日程：2026年12月6日\n会場：会場A\n開演：19:00',url='https://x.com/sukiiro_drop/status/101';
 const f=(raw,normalized=raw,derivation=null)=>({raw,normalized,evidence:{sourcePostId:'101',sourceUrl:url,quote:text.split('\n').find(l=>l.includes(raw)),modality:'text',extractionRun:'seed',derivation}});
 const i={...base(),setlistReview:undefined,cycleId:'seed',identityMatching:true,posts:[{id:'101',revision:'101',text,url,sourceKind:'x-api-text',references:[],media:[]}],extraction:{runId:'seed',events:[{sourcePostIds:['101'],fields:{title:f('冬公演'),date:f('2026年12月6日','2026-12-06','japanese-date-to-iso'),venue:f('会場A'),show:f('19:00')},ticketSales:[]}]}};
 const first=await runCycle(i,{tables:t,calendar:c});assert.equal(first.status,'synced');
 const post={id:'201',revision:'201',text:'#透色セトリ',url:'https://x.com/sukiiro_drop/status/201',sourceKind:'x-api-text',references:[{id:'101'}],media:[{type:'photo',url:imageUrl}]};
 const wire={status:'review',reason:'OCR needs spelling review',transcription:['冬公演','2026.12.06','会場A',...titles].join('\n'),identity:Object.fromEntries([['title','冬公演'],['date','2026.12.06'],['venue','会場A']].map(([k,raw])=>[k,{raw,quote:raw,imageUrl,modality:'image'}])),songs:titles.map(title=>({title,kind:title==='Overture'?'overture':'song',quote:title,imageUrl}))};
 const job={version:1,id:'setlist:sukiiro_drop:201:201',kind:'setlist',namespace:base().namespace,sourceId:'sukiiro_drop',status:'review',post,sourcePostIds:['201'],modelResponse:{statusCode:200,body:{done:true,message:{content:JSON.stringify(wire)}}}};
 await t.upsert('Processing Queue',job.id,{key:job.id,source_id:job.sourceId,status:'review',payload_json:JSON.stringify(job)});return {job,event:first.events[0],wire};
}
const spotify=items=>({async catalog(){return catalog(items);},async search(){return {statusCode:200,body:{tracks:{items}}};}});
const catalog=tracks=>({artistId,complete:true,provenance:{source:'spotify-web-api',url:`https://api.spotify.com/v1/artists/${artistId}/albums`,retrievedAt:base().retrievedAt,paginationComplete:true},tracks});
const v2=()=>({...base(),setlistReview:{...base().setlistReview,policy:'spotify-unique-title-v2'}});
const searchSet=tracks=>({artistId,complete:false,completeArtistCatalog:false,completeSearchSet:true,coverage:'spotify-artist-search-market',observedAt:'2026-12-06T12:00:02Z',tracks,provenance:{source:'spotify-web-api',url:'https://api.spotify.com/v1/search',query:{q:'artist:透色ドロップ',type:'track',market:'JP',limit:10,offset:0},retrievedAt:'2026-12-06T12:00:01Z',paginationComplete:true,complete:false,completeArtistCatalog:false,completeSearchSet:true,coverage:'spotify-artist-search-market',total:tracks.length,requests:1,pages:[{offset:0,count:tracks.length,total:tracks.length,nextPresent:false,trackIds:tracks.map(t=>t.id)}],fallback:{reason:'empty-artist-albums',url:`https://api.spotify.com/v1/artists/${artistId}/albums`,total:0}}});

test('v2 corrects a unique spelling within a complete current-market artist search set and retains its bounded scope',async()=>{
 const t=tables(),c=calendar();await fixture(t,c,['君と歩いて行く']);
 const response=searchSet([track('a','君と歩いてゆく')]);
 const r=await runCycle(v2(),{tables:t,calendar:c,spotify:{async catalog(){return response;}}});
 assert.equal(r.status,'synced');assert.equal(c.patches,1);
 const cache=r.queue.find(j=>j.kind==='spotify-catalog'),approval=r.queue.find(j=>j.kind==='setlist').approval;
 assert.equal(cache.complete,false);assert.equal(cache.completeArtistCatalog,false);assert.equal(cache.completeSearchSet,true);
 assert.equal(approval.policy,'spotify-unique-title-v2');assert.equal(approval.songs[0].title,'君と歩いてゆく');
 assert.deepEqual(approval.songs[0].spotify.provenance,{...response.provenance,observedAt:response.observedAt});
});

test('a search cache falsely marked as a complete catalogue cannot authorize v1 or v2 fuzzy spelling',async()=>{
 for(const input of [base(),v2()]){
  const t=tables(),c=calendar();await fixture(t,c,['君と歩いて行く']);
  const cache={version:1,id:'catalog',kind:'spotify-catalog',namespace:input.namespace,sourceId:input.sourceId,...searchSet([track('a','君と歩いてゆく')]),complete:true};
  cache.provenance.retrievedAt=base().retrievedAt;
  await t.upsert('Processing Queue',cache.id,{key:cache.id,source_id:cache.sourceId,payload_json:JSON.stringify(cache)});
  const r=await runCycle(input,{tables:t,calendar:c});
  assert.equal(r.status,'review');assert.equal(c.patches,0);
 }
});

test('v1 and incomplete, query-mismatched, missing-page, foreign-artist or stale search coverage never authorize fuzzy spelling',async()=>{
 for(const mode of ['v1','partial','query','market','missing-page','repeated-id','foreign-artist','unstable-total','over-cap','old-cache','future-cache']){
  const t=tables(),c=calendar();await fixture(t,c,['君と歩いて行く']);
  const response=searchSet([track('a','君と歩いてゆく')]);
  if(mode==='partial')response.completeSearchSet=false;
  if(mode==='query')response.provenance.query.q+=' track:君と歩いて行く';
  if(mode==='market')response.provenance.query.market='US';
  if(mode==='missing-page')response.provenance.pages=[];
  if(mode==='repeated-id'){response.tracks.push(response.tracks[0]);response.provenance.total=2;Object.assign(response.provenance.pages[0],{count:2,total:2,trackIds:['a','a']});}
  if(mode==='foreign-artist')response.tracks[0].artists[0].id='foreign';
  if(mode==='unstable-total')response.provenance.pages[0].total=2;
  if(mode==='over-cap')response.provenance.total=1001;
  if(mode.endsWith('cache')){
   response.provenance.retrievedAt=mode==='old-cache'?'2026-12-05T11:59:59Z':'2026-12-06T12:00:01Z';
   const cache={version:1,id:'catalog',kind:'spotify-catalog',namespace:base().namespace,sourceId:base().sourceId,...response};
   await t.upsert('Processing Queue',cache.id,{key:cache.id,source_id:cache.sourceId,payload_json:JSON.stringify(cache)});
  }
  const r=await runCycle(mode==='v1'?base():v2(),{tables:t,calendar:c,spotify:{async catalog(){return mode.endsWith('cache')?{error:'offline'}:response;}}});
  assert.equal(r.status,'review',mode);assert.equal(c.patches,0,mode);
 }
});

test('complete market search coverage persists for another v2 Setlist without Spotify access',async()=>{
 const t=tables(),c=calendar();const {job}=await fixture(t,c,['君と歩いて行く']);
 const first=await runCycle(v2(),{tables:t,calendar:c,spotify:{async catalog(){return searchSet([track('a','君と歩いてゆく')]);}}});assert.equal(first.status,'synced');
 job.id='setlist:sukiiro_drop:202:202';job.post.id='202';job.post.revision='202';job.post.url='https://x.com/sukiiro_drop/status/202';job.sourcePostIds=['202'];
 await t.upsert('Processing Queue',job.id,{key:job.id,source_id:job.sourceId,payload_json:JSON.stringify(job)});
 const r=await runCycle({...v2(),retrievedAt:'2026-12-06T12:01:00Z'},{tables:t,calendar:c});
 assert.equal(r.status,'synced');assert.equal(c.patches,2);assert.equal(r.queue.find(j=>j.id===job.id).approval.songs[0].spotify.provenance.coverage,'spotify-artist-search-market');
});

test('v2 requires every page of a multi-page search and holds repeated or missing pages',async()=>{
 for(const mode of ['complete','missing','repeated','empty-extra']){
  const t=tables(),c=calendar();await fixture(t,c,['君と歩いて行く']);
  const tracks=[track('a','君と歩いてゆく'),...Array.from({length:10},(_,i)=>track('b'+i,'別の遠い楽曲名称'+i))],response=searchSet(tracks);
  response.provenance.requests=2;response.provenance.pages=[{offset:0,count:10,total:11,nextPresent:true,trackIds:tracks.slice(0,10).map(t=>t.id)},{offset:10,count:1,total:11,nextPresent:false,trackIds:['b9']}];
  if(mode==='missing')response.provenance.pages.pop();
  if(mode==='repeated')response.provenance.pages[1].offset=0;
  if(mode==='empty-extra'){response.provenance.requests=3;response.provenance.pages[1].nextPresent=true;response.provenance.pages.push({offset:11,count:0,total:11,nextPresent:false,trackIds:[]});}
  const r=await runCycle(v2(),{tables:t,calendar:c,spotify:{async catalog(){return response;}}});
  assert.equal(r.status,mode==='complete'?'synced':'review',mode);assert.equal(c.patches,mode==='complete'?1:0,mode);
 }
});

test('v2 search coverage cannot repair malformed image evidence, unknown or ambiguous songs, unmatched Events or rejected decisions',async()=>{
 for(const mode of ['image','unknown','ambiguous','event','rejected','404']){
  const t=tables(),c=calendar();const {job,wire,event}=await fixture(t,c,['君と歩いて行く']);
  if(mode==='image'){delete wire.songs[0].imageUrl;job.modelResponse.body.message.content=JSON.stringify(wire);}
  if(mode==='rejected')job.approval={rejected:true};
  if(mode==='image'||mode==='rejected')await t.upsert('Processing Queue',job.id,{key:job.id,source_id:job.sourceId,payload_json:JSON.stringify(job)});
  if(mode==='event'){event.fields.venue.normalized='別会場';await t.upsert('Events',event.id,{key:event.id,source_id:event.sourceId,payload_json:JSON.stringify(event)});}
  if(mode==='404')c.data.clear();
  const tracks=mode==='unknown'?[track('a','未発表曲')]:mode==='ambiguous'?[track('a','君と歩いてゆく'),track('b','君と歩いていく')]:[track('a','君と歩いてゆく')];
  const r=await runCycle(v2(),{tables:t,calendar:c,spotify:{async catalog(){return searchSet(tracks);}}});
  assert.equal(r.status,'review',mode);assert.equal(c.patches,0,mode);assert.equal(c.inserts,1,mode);
 }
});

test('automatic artist catalogue spelling policy patches one existing Event and retains raw model evidence',async()=>{
 const t=tables(),c=calendar();await fixture(t,c);
 const cache={version:1,id:'catalog',namespace:base().namespace,sourceId:base().sourceId,kind:'spotify-catalog',artistId,complete:true,provenance:{source:'spotify-web-api',url:`https://api.spotify.com/v1/artists/${artistId}/albums`,retrievedAt:base().retrievedAt,paginationComplete:true},tracks:[track('a','君と歩いてゆく')]};await t.upsert('Processing Queue',cache.id,{key:cache.id,source_id:base().sourceId,payload_json:JSON.stringify(cache)});
 const r=await runCycle(base(),{tables:t,calendar:c,spotify:spotify([track('a','君と歩いてゆく')])});
 assert.equal(r.status,'synced');assert.equal(c.inserts,1);assert.equal(c.patches,1);
 assert.match([...c.data.values()][0].description,/君と歩いてゆく/);assert.equal([...c.data.values()][0].colorId,'7');
 const job=r.queue.find(j=>j.kind==='setlist');assert.equal(job.approval.actor.source,'spotify-policy');assert.equal(job.approval.policy,'spotify-unique-title-v1');
 assert.equal(job.approval.songs[1].rawTitle,'君と歩いて行く');assert.equal(job.approval.songs[1].spotify.trackId,'a');assert.match(job.modelResponse.body.message.content,/君と歩いて行く/);
 const replay=await runCycle(base(),{tables:t,calendar:c,spotify:{async search(){throw new Error('completed proposals cannot search');}}});assert.notEqual(replay.status,'halted');assert.equal(c.patches,1);
});

test('a changed or rejected retained approval cannot reach Calendar',async()=>{
 const t=tables(),c=calendar();const {job}=await fixture(t,c,['君と歩いて行く']);
 const put=t.upsert;t.upsert=async(table,key,row)=>{
  const result=await put(table,key,row);
  if(table==='Processing Queue'&&key===job.id&&JSON.parse(row.payload_json).status==='complete'){const retained=JSON.parse(row.payload_json);retained.modelResponse.body.message.content+=' ';retained.approval.rejected=true;await put('Processing Queue',job.id,{key:job.id,source_id:job.sourceId,payload_json:JSON.stringify(retained)});}
  return result;
 };
 const r=await runCycle(base(),{tables:t,calendar:c,spotify:spotify([track('a','君と歩いて行く')])});
 assert.equal(c.patches,0);assert.equal(r.status,'review');assert.ok(r.reviewItems.some(x=>x.reason==='setlist-approval-stale-or-rejected'));
});

test('a full paginated catalogue is retained before automatic bounded spelling correction',async()=>{
 const t=tables(),c=calendar();await fixture(t,c,['君と歩いて行く']);
 const r=await runCycle(base(),{tables:t,calendar:c,spotify:{async catalog(){return catalog([track('a','君と歩いてゆく')]);},async search(){throw new Error('complete catalogue is sufficient');}}});
 assert.equal(r.status,'synced');assert.equal(c.patches,1);assert.ok(r.queue.some(j=>j.kind==='spotify-catalog'&&j.complete));
});

test('a failed completion acknowledgement recovers the saved approved Event without another inference or insert',async()=>{
 const t=tables(),c=calendar();await fixture(t,c,['君と歩いて行く']);const put=t.upsert;let fail=true;
 t.upsert=async(table,key,row)=>{if(table==='Processing Queue'&&JSON.parse(row.payload_json).kind==='setlist'&&JSON.parse(row.payload_json).status==='complete'&&fail)throw new Error('table unavailable');return put(table,key,row);};
 const first=await runCycle(base(),{tables:t,calendar:c,spotify:spotify([track('a','君と歩いて行く')])});assert.equal(first.status,'halted');assert.equal(c.patches,0);
 fail=false;const recovered=await runCycle(base(),{tables:t,calendar:c});assert.equal(recovered.status,'synced');assert.equal(c.patches,1);assert.equal(c.inserts,1);
});

test('unknown, ambiguous, foreign-artist, version-labelled and short spellings hold the entire Setlist',async()=>{
 for(const [raw,tracks] of [
  ['君と歩いて行く',[track('a','未発表曲')]],
  ['君と歩いて行く',[track('a','君と歩いてゆく'),track('b','君と歩いていく')]],
  ['君と歩いて行く',[track('a','君と歩いて行く','anotherartist')]],
  ['君と歩いて行く',[track('a','君と歩いて行く (Live)')]],
  ['希望',[track('a','希空')]],
 ]){const t=tables(),c=calendar();await fixture(t,c,['Overture',raw]);const r=await runCycle(base(),{tables:t,calendar:c,spotify:spotify(tracks)});assert.equal(r.status,'review',raw);assert.equal(c.patches,0,raw);assert.equal(r.events.length,0,raw);}
});

test('incomplete catalogue cannot authorize fuzzy spelling and missing credentials remain explicit',async()=>{
 for(const mode of ['partial','credential']){const t=tables(),c=calendar();await fixture(t,c,['君と歩いて行く']);const api=mode==='partial'?{async catalog(){return {...catalog([track('a','君と歩いてゆく')]),complete:false};}}:undefined;const r=await runCycle(base(),{tables:t,calendar:c,spotify:api});assert.equal(r.status,'review');assert.equal(c.patches,0);assert.equal(r.queue.find(j=>j.kind==='setlist').error,mode==='partial'?'spotify-catalog-incomplete':'needs-spotify-credential');}
});

test('missing original image evidence, ambiguous occurrences and missing Calendar mappings cannot qualify',async()=>{
 for(const mode of ['image','date','ambiguous','mapping']){const t=tables(),c=calendar();const {job,event,wire}=await fixture(t,c,['君と歩いて行く']);
  if(mode==='image'||mode==='date'){if(mode==='image')delete wire.songs[0].imageUrl;else delete wire.identity.date;job.modelResponse.body.message.content=JSON.stringify(wire);await t.upsert('Processing Queue',job.id,{key:job.id,source_id:job.sourceId,payload_json:JSON.stringify(job)});}
  else{if(mode==='mapping')event.calendar=null;else event.id+='other';await t.upsert('Events',event.id,{key:event.id,source_id:event.sourceId,payload_json:JSON.stringify({version:1,...event})});}
  const r=await runCycle(base(),{tables:t,calendar:c,spotify:spotify([track('a','君と歩いて行く')])});assert.equal(r.status,'review',mode);assert.equal(c.patches,0,mode);
 }
});

test('a disappeared mapped Calendar item is held and never reinserted',async()=>{
 const t=tables(),c=calendar();await fixture(t,c,['君と歩いて行く']);c.data.clear();const r=await runCycle(base(),{tables:t,calendar:c,spotify:spotify([track('a','君と歩いて行く')])});assert.equal(r.status,'review');assert.equal(c.inserts,1);assert.equal(c.patches,0);assert.equal(r.events[0].calendar.patchOnly,true);assert.ok(r.reviewItems.some(x=>x.reason==='calendar-owned-item-missing'));
});

test('a rate-limited approved patch resumes from durable state on the next automatic review cycle',async()=>{
 const t=tables(),c=calendar();await fixture(t,c,['君と歩いて行く']);const patch=c.patch;let limited=true;c.patch=async r=>limited?{statusCode:429,headers:{'retry-after':'60'}}:patch.call(c,r);
 const first=await runCycle(base(),{tables:t,calendar:c,spotify:spotify([track('a','君と歩いて行く')])});assert.equal(first.status,'halted');limited=false;
 const recovered=await runCycle({...base(),retrievedAt:'2026-12-06T12:02:00Z'},{tables:t,calendar:c});assert.equal(recovered.status,'synced');assert.equal(c.patches,1);assert.equal(c.inserts,1);
});


test('a catalogue collected after cycle start qualifies in the same cycle without rewriting retrieval provenance',async()=>{
 const t=tables(),c=calendar();await fixture(t,c,['君と歩いて行く']);
 const response={...catalog([track('a','君と歩いてゆく')]),observedAt:'2026-12-06T12:00:02Z'};
 response.provenance.retrievedAt='2026-12-06T12:00:01Z';
 const r=await runCycle(base(),{tables:t,calendar:c,spotify:{async catalog(){return response;},async search(){return {statusCode:200,body:{tracks:{items:[]}}};}}});
 assert.equal(r.status,'synced');assert.equal(c.patches,1);
 assert.equal(r.queue.find(j=>j.kind==='setlist').approval.songs[0].spotify.provenance.retrievedAt,'2026-12-06T12:00:01Z');
});


test('old or future persisted catalogues and out-of-bound transport clocks cannot authorize fuzzy correction',async()=>{
 for(const mode of ['old-cache','future-cache','future-response','reversed-observation','expired-response']){
  const t=tables(),c=calendar();await fixture(t,c,['君と歩いて行く']);
  const response=catalog([track('a','君と歩いてゆく')]);
  response.provenance.retrievedAt=mode==='old-cache'||mode==='expired-response'?'2026-12-05T11:59:59Z':'2026-12-06T12:10:01Z';
  response.observedAt=mode==='reversed-observation'?'2026-12-06T12:00:02Z':'2026-12-06T12:10:02Z';
  if(mode.endsWith('cache')){
   const cache={version:1,id:'catalog',kind:'spotify-catalog',namespace:base().namespace,sourceId:base().sourceId,...response};
   await t.upsert('Processing Queue',cache.id,{key:cache.id,source_id:cache.sourceId,payload_json:JSON.stringify(cache)});
  }
  const r=await runCycle(base(),{tables:t,calendar:c,spotify:{async catalog(){return mode.endsWith('cache')?{error:'offline'}:response;},async search(){return {statusCode:200,body:{tracks:{items:[]}}};}}});
  assert.equal(r.status,'review',mode);assert.equal(c.patches,0,mode);
 }
});

test('a rejected or rebound approval cannot patch after a halted Calendar read resumes',async()=>{
 for(const change of ['rejected','rebound']){
  const t=tables(),c=calendar();const {job}=await fixture(t,c,['君と歩いて行く']);
  const get=c.get;let unavailable=true;c.get=async r=>unavailable?{error:'temporarily unavailable'}:get.call(c,r);
  const first=await runCycle(base(),{tables:t,calendar:c,spotify:spotify([track('a','君と歩いてゆく')])});
  assert.equal(first.status,'halted');assert.equal(c.patches,0);
  const retained=JSON.parse((await t.get('Processing Queue',job.id))[0].payload_json);
  if(change==='rejected')retained.approval.rejected=true;else retained.modelResponse.body.message.content+=' ';
  await t.upsert('Processing Queue',job.id,{key:job.id,source_id:job.sourceId,payload_json:JSON.stringify(retained)});
  unavailable=false;
  const resumed=await runCycle({...base(),cycleId:'replacement'}, {tables:t,calendar:c,resumeState:JSON.parse(JSON.stringify(first.resumeState))});
  assert.equal(c.patches,0,change);assert.equal(resumed.status,'review',change);
  assert.ok(resumed.reviewItems.some(x=>x.reason==='setlist-approval-stale-or-rejected'),change);
 }
});


test('catalogue collection uses the supported ten-item Spotify page size',async()=>{
 const t=tables(),c=calendar();await fixture(t,c,['君と歩いて行く']);
 const r=await runCycle(base(),{tables:t,calendar:c,spotify:{async catalog(command){
  assert.equal(command.request.query.limit,10);
  return catalog([track('a','君と歩いてゆく')]);
 }}});
 assert.equal(r.status,'synced');assert.equal(c.patches,1);
});


test('a fetched catalogue remains usable from durable storage for another Setlist without Spotify access',async()=>{
 const t=tables(),c=calendar();const {job}=await fixture(t,c,['君と歩いて行く']);
 const first=await runCycle(base(),{tables:t,calendar:c,spotify:spotify([track('a','君と歩いてゆく')])});assert.equal(first.status,'synced');
 job.id='setlist:sukiiro_drop:202:202';job.post.id='202';job.post.revision='202';job.post.url='https://x.com/sukiiro_drop/status/202';job.sourcePostIds=['202'];
 await t.upsert('Processing Queue',job.id,{key:job.id,source_id:job.sourceId,payload_json:JSON.stringify(job)});
 const second=await runCycle({...base(),cycleId:'second',retrievedAt:'2026-12-06T12:01:00Z'},{tables:t,calendar:c});
 assert.equal(second.status,'synced');assert.equal(c.patches,2);assert.equal(second.queue.find(j=>j.id===job.id).approval.songs[0].title,'君と歩いてゆく');
});

test('an uncertain accepted patch is reconciled without another write even if the decision is later rejected',async()=>{
 const t=tables(),c=calendar();const {job}=await fixture(t,c,['君と歩いて行く']);
 const patch=c.patch,get=c.get;let uncertain=false;
 c.patch=async r=>{await patch.call(c,r);uncertain=true;return {error:'response lost'};};
 c.get=async r=>uncertain?{error:'read temporarily unavailable'}:get.call(c,r);
 const first=await runCycle(base(),{tables:t,calendar:c,spotify:spotify([track('a','君と歩いてゆく')])});assert.equal(first.status,'halted');assert.equal(c.patches,1);
 const retained=JSON.parse((await t.get('Processing Queue',job.id))[0].payload_json);retained.approval.rejected=true;
 await t.upsert('Processing Queue',job.id,{key:job.id,source_id:job.sourceId,payload_json:JSON.stringify(retained)});
 uncertain=false;
 const recovered=await runCycle(base(),{tables:t,calendar:c,resumeState:JSON.parse(JSON.stringify(first.resumeState))});
 assert.equal(recovered.status,'synced');assert.equal(c.patches,1);assert.equal(c.inserts,1);
});
