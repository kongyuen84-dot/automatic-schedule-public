import assert from 'node:assert/strict';
import {runCycle} from '../src/coordinator.mjs';

const artistId='32QUb4ma7QmWGJsKI9I2Sx',imageUrl='https://pbs.twimg.com/media/set.jpg';
const title='『SPARK 2026 -秋葉原冬祭-』',venue='ベルサール秋葉原 / 秋葉原コンベンションホール 含む他複数会場';
const performance='🎤15:20-15:45 @ ベルサール秋葉原';
const config={enabled:true,gates:{xAccess:true,oauthVerified:true,qualityValidated:true,allWritersSerialized:true}};
const input=()=>({version:1,namespace:'occurrence-test',sourceId:'sukiiro_drop',cycleId:'review',retrievedAt:'2026-12-06T12:00:00Z',setlistReview:{action:'auto',enabled:true,policy:'spotify-unique-title-v1'},calendarSync:config});
function tables(){const data=new Map();return {async get(t,k){return structuredClone(data.get(t+k)??[]);},async upsert(t,k,r){data.set(t+k,[structuredClone(r)]);return [r];},async findEvents(){return [...data.entries()].filter(([k])=>k.startsWith('Events')).flatMap(([,r])=>structuredClone(r));},async findJobs(){return [...data.entries()].filter(([k])=>k.startsWith('Processing Queue')).flatMap(([,r])=>structuredClone(r));}};}
function calendar(){const data=new Map();return {data,inserts:0,patches:[],async getPrimary(){return {statusCode:200,body:{id:'primary-user@example.com'}};},async get(r){return data.has(r.eventId)?{statusCode:200,body:structuredClone(data.get(r.eventId))}:{statusCode:404};},async insert(r){this.inserts++;const body={...r.body,etag:'one',colorId:'7'};data.set(r.eventId,body);return {statusCode:200,body};},async patch(r){this.patches.push(r);assert.equal(r.headers['If-Match'],data.get(r.eventId).etag);const body={...data.get(r.eventId),...r.body,etag:'two'};data.set(r.eventId,body);return {statusCode:200,body};}};}
const spotify={async catalog(){return {artistId,complete:true,provenance:{source:'spotify-web-api',url:`https://api.spotify.com/v1/artists/${artistId}/albums`,retrievedAt:input().retrievedAt,paginationComplete:true},tracks:[{id:'a',name:'君と歩いて行く',uri:'spotify:track:a',external_urls:{spotify:'https://open.spotify.com/track/a'},artists:[{id:artistId}]}]};}};
async function save(t,table,value){return t.upsert(table,value.id,{key:value.id,source_id:value.sourceId,status:value.status??value.reviewState,payload_json:JSON.stringify({version:1,...value})});}
async function fixture(options={}){
 const t=tables(),c=calendar(),eventTitle=options.eventTitle??title,eventVenue=options.eventVenue??venue;
 const text=[eventTitle,'日程：2026年12月5日',`会場：${eventVenue}`,'開演：09:30',options.performance??performance,options.extra??''].join('\n'),url='https://x.com/sukiiro_drop/status/101';
 const field=(raw,normalized=raw,derivation=null)=>({raw,normalized,evidence:{sourcePostId:'101',sourceUrl:url,quote:text.split('\n').find(l=>l.includes(raw)),modality:'text',extractionRun:'seed',derivation}});
 const fields={title:field(eventTitle),date:field('2026年12月5日','2026-12-05','japanese-date-to-iso'),venue:field(eventVenue),show:field('09:30')};
 if(options.performance!==null)fields.performance=field('15:20');
 const seed={...input(),setlistReview:undefined,cycleId:'seed',identityMatching:true,posts:[{id:'101',revision:'101',text,url,sourceKind:'x-api-text',references:[],media:[]}],extraction:{runId:'seed',events:[{sourcePostIds:['101'],fields,ticketSales:[]}]}};
 const first=await runCycle(seed,{tables:t,calendar:c});assert.equal(first.status,'synced');
 const post={id:'201',revision:'201',text:`${title}ありがとうございました❅\n#透色セトリ`,url:'https://x.com/sukiiro_drop/status/201',sourceKind:'x-api-text',references:options.references??[],media:[{type:'photo',url:imageUrl}]};
 const identity={title:options.setlistTitle??'SPARK 2026 -秋葉原冬祭-',date:options.date??'2026.12.05',venue:options.setlistVenue??'ベルサール秋葉原'};
 const wire={status:'review',reason:'OCR needs spelling review',transcription:[identity.date,identity.venue,'君と歩いて行く'].join('\n'),identity:Object.fromEntries(Object.entries(identity).map(([k,raw])=>[k,{raw,quote:raw,...(k==='title'?{modality:'text'}:{imageUrl,modality:'image'})}])),songs:[{title:'君と歩いて行く',kind:'song',quote:'君と歩いて行く',imageUrl}]};
 if(!post.text.includes(identity.title))post.text=`${identity.title}ありがとうございました❅\n#透色セトリ`;
 const job={version:1,id:'setlist:sukiiro_drop:201:201',kind:'setlist',namespace:input().namespace,sourceId:input().sourceId,status:'review',post,sourcePostIds:['201'],modelResponse:{statusCode:200,body:{done:true,message:{content:JSON.stringify(wire)}}}};
 await save(t,'Processing Queue',job);return {t,c,event:first.events[0],job,wire};
}

export {artistId,imageUrl,title,venue,performance,input,tables,calendar,spotify,save,fixture};
