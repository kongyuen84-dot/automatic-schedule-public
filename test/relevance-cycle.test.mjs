import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runCycle } from '../src/coordinator.mjs';

function tables() {
  const data=new Map();
  return {async get(t,k){return structuredClone(data.get(t+'/'+k)??[]);},async upsert(t,k,r){data.set(t+'/'+k,[structuredClone(r)]);return [r];}};
}
const model={name:'qwen3.5:9b-q4_K_M',numCtx:8192,numPredict:2500,maxInputBytes:14000};
const post=(id,text,extra={})=>({id,revision:id,text,sourceKind:'synthetic',url:'https://example.test/'+id,...extra});
const input=posts=>({version:1,namespace:'filter',sourceId:'sukiiro_drop',cycleId:'filter-1',retrievedAt:'2026-12-05T00:00:00Z',posts,model});
function reviewingModel(observe) {
  return {async ps(){return {statusCode:200,body:{models:[]}};},async extract(request){const posts=JSON.parse(request.body.messages[1].content).posts;observe(posts);return {statusCode:200,body:{done:true,message:{content:JSON.stringify({events:[],dispositions:posts.map(p=>({sourcePostId:p.id,status:'review',eventIndexes:[],reason:'ambiguous announcement'}))})}}};},async unload(){return {statusCode:200,body:{}};}};
}

test('only standalone greetings are excluded while ambiguous, image, linked and correction Source Posts retain their evidence',async()=>{
  const posts=[post('1','おはようございます！'),post('2','ライブ情報 明日発表'),post('3','おはようございます！',{media:[{type:'photo',url:'https://example.test/image'}]}),post('4','おはようございます！',{references:[{type:'quoted',id:'9'}]}),post('5','訂正：会場変更'),post('6','開催中止のお知らせ'),post('7','謎のお知らせ'),post('8','おはようございます！',{editHistory:['0','8']}),post('9','おはようございます！'),post('10','おはようございます！追加のお知らせ'),post('11','おはようございます！',{sourceErrors:[{detail:'context missing'}]})];
  const t=tables();let sent;
  const result=await runCycle(input(posts),{tables:t,model:reviewingModel(value=>{sent=value;})});
  assert.deepEqual(sent.map(p=>p.id),['2','3','4','5','6','7','8','9','10','11']);
  assert.equal(result.reviewItems.length,10);
  const job=result.queue.find(j=>j.kind==='text-batch');
  assert.deepEqual(job.posts,posts);
  assert.equal(job.relevance.policy,'standalone-greeting-v1');
  assert.deepEqual(job.relevance.dispositions.find(d=>d.sourcePostId==='1'),{sourcePostId:'1',revision:'1',status:'irrelevant',rule:'standalone-greeting',quote:'おはようございます！'});
  for(const p of posts)assert.equal(JSON.parse((await t.get('Raw Posts','sukiiro_drop:'+p.id+':'+p.revision))[0].payload_json).text,p.text);
});

const intakeInput=()=>({...input([]),posts:undefined,intake:{kind:'x',accountId:'123',contract:{verified:true,fieldsParameter:'tweet.fields',longTextPath:'note_tweet.text',referencesField:'referenced_tweets',editHistoryField:'edit_history_tweet_ids'},bounds:{maxPages:1,pageSize:5,maxPosts:5,startTime:'2026-12-01T00:00:00Z'}}});
const greetingPage=()=>({statusCode:200,body:{data:[{id:'101',author_id:'123',text:'おはようございます！',created_at:'2026-12-04T23:00:00Z'}],meta:{}}});
const forbiddenModel=new Proxy({},{get(){throw new Error('all-filtered cycle must not touch model');}});

test('all-filtered X cycles recover durable dispositions and replay without inference, Events, Calendar mutations or Raw Post changes',async()=>{
  const t=tables(),upsert=t.upsert;let interrupt=true;
  t.upsert=async(table,key,row)=>{if(interrupt&&table==='Processing Queue'&&row.status==='preview-ready')throw new Error('table unavailable');return upsert(table,key,row);};
  const first=await runCycle(intakeInput(),{tables:t,source:{async resolveAccount(){return {statusCode:200,body:{data:{id:'123',username:'sukiiro_drop'}}};},async fetchPage(){return greetingPage();}},model:forbiddenModel});
  assert.equal(first.status,'halted');
  const rawBefore=await t.get('Raw Posts','sukiiro_drop:101:101');
  assert.equal(JSON.parse(rawBefore[0].payload_json).originalPayload.text,'おはようございます！');
  interrupt=false;
  const retry={...intakeInput(),cycleId:'retry',retrievedAt:'2026-12-05T01:00:00Z'};
  const recovered=await runCycle(retry,{tables:t,source:{async fetchPage(){throw new Error('must drain pending batch');}},model:forbiddenModel});
  assert.equal(recovered.status,'preview-ready');
  assert.equal(recovered.syncState.completedCursor,'101');
  assert.equal(recovered.syncState.pendingBatch,null);
  assert.deepEqual(recovered.events,[]);
  assert.deepEqual(recovered.calendarPlan,[]);
  assert.deepEqual(recovered.reviewItems,[]);
  assert.deepEqual(recovered.queue.find(j=>j.kind==='text-batch').relevance.dispositions,[{sourcePostId:'101',revision:'101',status:'irrelevant',rule:'standalone-greeting',quote:'おはようございます！'}]);
  const replay=await runCycle({...retry,cycleId:'replay'},{tables:t,source:{async resolveAccount(){return {statusCode:200,body:{data:{id:'123',username:'sukiiro_drop'}}};},async fetchPage(request){assert.equal(request.query.since_id,'101');return greetingPage();}},model:forbiddenModel});
  assert.equal(replay.status,'preview-ready');
  assert.deepEqual(replay.events,[]);
  assert.deepEqual(replay.calendarPlan,[]);
  assert.equal(replay.syncState.pendingBatch,null);
  assert.deepEqual(await t.get('Raw Posts','sukiiro_drop:101:101'),rawBefore);
});


test('mixed X batches recover candidates while rejected model reuse of a filtered Source Post remains retryable',async()=>{
  const t=tables();
  const eventText='冬公演\n日程：2026年12月15日\n会場：会場A\n開演：19:00';
  const page={statusCode:200,body:{data:[{id:'102',author_id:'123',text:eventText},{id:'101',author_id:'123',text:'おやすみなさい。'}],meta:{}}};
  const field=(raw,quote)=>({raw,quote,sourcePostId:'102'});
  const output={events:[{sourcePostIds:['102'],fields:{title:field('冬公演','冬公演'),date:field('2026年12月15日','日程：2026年12月15日'),venue:field('会場A','会場：会場A'),show:field('19:00','開演：19:00')},ticketSales:[]}],dispositions:[{sourcePostId:'102',status:'event',eventIndexes:[0],reason:''}]};
  const m=reviewingModel(()=>{});
  m.extract=async request=>{assert.deepEqual(JSON.parse(request.body.messages[1].content).posts.map(p=>p.id),['102']);return {statusCode:200,body:{done:true,message:{content:JSON.stringify({...output,dispositions:[...output.dispositions,{sourcePostId:'101',status:'irrelevant',eventIndexes:[],reason:'model must not reconsider filtered data'}]})}}};};
  const first=await runCycle(intakeInput(),{tables:t,source:{async resolveAccount(){return {statusCode:200,body:{data:{id:'123',username:'sukiiro_drop'}}};},async fetchPage(){return page;}},model:m});
  assert.equal(first.status,'review');
  assert.deepEqual(first.events,[]);
  assert.deepEqual(first.calendarPlan,[]);
  assert.equal(first.syncState.completedCursor,'102');
  assert.ok(first.syncState.pendingBatch);
  const rawBefore=await t.get('Raw Posts','sukiiro_drop:101:101');
  m.extract=async request=>{assert.deepEqual(JSON.parse(request.body.messages[1].content).posts.map(p=>p.id),['102']);return {statusCode:200,body:{done:true,message:{content:JSON.stringify(output)}}};};
  const recovered=await runCycle({...intakeInput(),cycleId:'mixed-retry',retrievedAt:'2026-12-05T02:00:00Z'},{tables:t,source:{async fetchPage(){throw new Error('retained mixed batch must drain first');}},model:m});
  assert.equal(recovered.status,'preview-ready');
  assert.equal(recovered.events.length,1);
  assert.equal(recovered.calendarPlan[0].payload.start.date,'2026-12-15');
  assert.equal(recovered.syncState.completedCursor,'102');
  assert.equal(recovered.syncState.pendingBatch,null);
  const job=recovered.queue.find(j=>j.kind==='text-batch');
  assert.deepEqual(job.posts.map(p=>p.id),['102','101']);
  assert.equal(job.relevance.dispositions.find(d=>d.sourcePostId==='101').rule,'standalone-greeting');
  assert.deepEqual(await t.get('Raw Posts','sukiiro_drop:101:101'),rawBefore);
});
