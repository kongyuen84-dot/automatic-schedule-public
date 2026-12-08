import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runCycle } from '../src/coordinator.mjs';

test('a captured partial X page extracts a preview without advancing live state or allowing Calendar writes', async () => {
  const text='【ライブ情報】\n冬公演\n日程 2026年12月5日(土)\n会場 ベルサール秋葉原\n開場/開演 9:00/9:30\n🎤15:20-15:45 @ ベルサール秋葉原\n📸15:55-16:55 @ 4\n🏮17:40-18:30 @ブース13';
  const post={id:'2128495722005664208',author_id:'1198573574946082817',text,attachments:{media_keys:['photo']},edit_history_tweet_ids:['2128495722005664208']};
  const input={version:1,namespace:'connected',sourceId:'sukiiro_drop',cycleId:'captured-83',retrievedAt:'2026-12-04T15:05:43Z',identityMatching:true,
    intake:{kind:'captured-x-preview',capture:{account:{id:post.author_id,username:'sukiiro_drop'},body:{data:[post],includes:{media:[{media_key:'photo',type:'photo',url:'https://pbs.twimg.com/media/photo.jpg'}]},meta:{next_token:'older-page'}}}},
    model:{name:'qwen3.5:9b-q4_K_M',numCtx:8192,numPredict:2500,maxInputBytes:14000},calendarSync:{enabled:true,gates:{xAccess:true,oauthVerified:true,qualityValidated:true,allWritersSerialized:true}}};
  const data=new Map([['Sync State/sukiiro_drop',[{payload_json:JSON.stringify({version:1,sourceId:'sukiiro_drop',completedCursor:'100'})}]]]);
  const productionRows={
    [`Processing Queue/vision:sukiiro_drop:${post.id}:${post.id}`]:[{payload_json:JSON.stringify({status:'retry',attempts:7,retryAt:'2026-12-05T00:00:00Z'})}],
    [`Processing Queue/review:vision:sukiiro_drop:${post.id}:${post.id}`]:[{payload_json:JSON.stringify({status:'review',manualNote:'keep production review'})}],
    [`Raw Posts/sukiiro_drop:${post.id}:${post.id}`]:[{payload_json:JSON.stringify({productionEvidence:'preserve richer source context'})}]
  };
  for(const [key,value]of Object.entries(productionRows))data.set(key,structuredClone(value));
  const tables={async get(t,k){return data.get(`${t}/${k}`)??[];},async upsert(t,k,r){data.set(`${t}/${k}`,[r]);return [r];},async findEvents(){return [];}};
  const f=(raw,quote)=>({raw,quote,sourcePostId:post.id});
  const wire={events:[{sourcePostIds:[post.id],fields:{title:f('冬公演','冬公演'),date:f('2026年12月5日','日程 2026年12月5日(土)'),venue:f('ベルサール秋葉原','会場 ベルサール秋葉原'),doors:f('9:00','開場/開演 9:00/9:30'),show:f('9:30','開場/開演 9:00/9:30'),performance:f('15:20','🎤15:20-15:45 @ ベルサール秋葉原'),performanceEnd:f('15:45','🎤15:20-15:45 @ ベルサール秋葉原')},ticketSales:[]}],dispositions:[{sourcePostId:post.id,status:'event',eventIndexes:[0],reason:''}]};
  let modelCalls=0;
  for(const name of ['doors','show','performance','performanceEnd'])delete wire.events[0].fields[name];
  const result=await runCycle(input,{tables,model:{async ps(){return {statusCode:200,body:{models:[]}};},async extract(){modelCalls++;return {statusCode:200,body:{done:true,message:{content:JSON.stringify(wire)}}};},async unload(){return {statusCode:200,body:{}};}},calendar:new Proxy({},{get(){throw new Error('preview cannot call Calendar');}})});
  assert.equal(result.status,'preview-ready');
  assert.equal(modelCalls,1);
  assert.equal(result.events.length,1);
  assert.equal(result.events[0].fields.date.normalized,'2026-12-05');
  assert.equal(result.events[0].fields.show.normalized,'09:30');
  assert.equal(result.events[0].fields.show.raw,'9:30');
  assert.equal(result.events[0].fields.performanceEnd.normalized,'15:45');
  assert.match(result.calendarPlan[0].payload.description,/縁日：17:40〜18:30 @ ブース13/);
  assert.match(result.calendarPlan[0].payload.description,/特典会：15:55〜16:55 @ 4/);
  assert.equal(result.activationGates.enabled,false);
  assert.equal(JSON.parse(data.get('Sync State/sukiiro_drop')[0].payload_json).completedCursor,'100');
  for(const [key,value]of Object.entries(productionRows))assert.deepEqual(data.get(key),value,key);
  const job=result.queue.find(q=>q.kind==='text-batch');
  assert.equal(job.capture.nextToken,'older-page');
  assert.equal(job.capture.completeWindow,false);
  assert.ok(result.queue.some(q=>q.kind==='vision'&&q.status==='deferred'));
});

test('linked attendance corrections preserve identity and evidence while an unresolved event conflict does not discard unrelated Events',async()=>{
  for(const corrected of [true,false]){
    const posts=[
      {id:'101',revision:'101',text:'冬公演\n日程：2026年12月5日\n会場：会場A\n開演：19:00',references:[]},
      {id:'102',revision:'102',text:(corrected?'訂正':'追加情報')+'\n開演：20:00',references:[{type:'quoted',id:'101'}]},
      {id:'103',revision:'103',text:'別公演\n日程：2026年12月6日\n会場：会場B\n開演：21:00',references:[]}
    ].map(p=>({...p,sourceKind:'x-api-text',url:`https://x.com/sukiiro_drop/status/${p.id}`}));
    const data=new Map();
    const tables={async get(t,k){return data.get(t+k)??[];},async upsert(t,k,r){data.set(t+k,[r]);return [r];},async findEvents(){return [...data.entries()].filter(([k])=>k.startsWith('Events')).flatMap(([,rows])=>rows);}};
    const field=(raw,quote,id)=>({raw,quote,sourcePostId:id});
    const candidate=(id,title,date,venue,time)=>({sourcePostIds:[id],fields:{title:field(title,title,id),date:field(date,'日程：'+date,id),venue:field(venue,'会場：'+venue,id),show:field(time,'開演：'+time,id)},ticketSales:[]});
    const original=candidate('101','冬公演','2026年12月5日','会場A','19:00');
    const other=candidate('103','別公演','2026年12月6日','会場B','21:00');
    const input={version:1,namespace:'correction',sourceId:'sukiiro_drop',cycleId:'first',retrievedAt:'2026-12-04T15:00:00Z',identityMatching:true,posts:[posts[0]],model:{name:'qwen3.5:9b-q4_K_M',numCtx:8192,numPredict:2500,maxInputBytes:14000}};
    const model=output=>({async ps(){return {statusCode:200,body:{models:[]}};},async extract(){return {statusCode:200,body:{done:true,message:{content:JSON.stringify(output)}}};},async unload(){return {statusCode:200,body:{}};}});
    const first=await runCycle(input,{tables,model:model({events:[original],dispositions:[{sourcePostId:'101',status:'event',eventIndexes:[0],reason:''}]})});
    const incoming={...original,sourcePostIds:['101','102']};
    const output={events:[incoming,other],dispositions:posts.map(p=>({sourcePostId:p.id,status:'event',eventIndexes:[p.id==='103'?1:0],reason:''}))};
    const result=await runCycle({...input,cycleId:'next',posts},{tables,model:model(output)});
    assert.equal(result.events.length,2);
    const event=result.events.find(e=>e.sourcePostIds.includes('101'));
    assert.equal(event.id,first.events[0].id);
    assert.equal(result.events.find(e=>e.sourcePostIds.includes('103')).reviewState,'validated');
    assert.deepEqual(new Set(event.fieldEvidence.show.map(f=>f.normalized)),new Set(['19:00','20:00']));
    if(corrected){assert.equal(event.fields.show.normalized,'20:00');assert.equal(event.reviewState,'validated');}
    else {assert.equal(event.reviewState,'review');assert.ok(event.conflicts.length);assert.equal(result.calendarPlan.length,1);}
  }
});
