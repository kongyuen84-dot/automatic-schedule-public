import {test} from 'node:test';
import assert from 'node:assert/strict';
import {runCycle} from '../src/coordinator.mjs';

import {title,venue,performance,input,spotify,save,fixture} from '../fixtures/setlist-cycle.mjs';

test('SPARK outer title quotes and the grounded artist performance venue identify one existing Event',async()=>{
 const {t,c,event,job}=await fixture();
 const result=await runCycle(input(),{tables:t,calendar:c,spotify});
 assert.equal(result.status,'synced');assert.equal(c.inserts,1);assert.equal(c.patches.length,1);
 assert.equal(result.events.length,1);assert.equal(result.events[0].id,event.id);
 assert.deepEqual(result.events[0].fields,event.fields);assert.deepEqual(result.events[0].sourceReferences,event.sourceReferences);
 const approved=result.queue.find(j=>j.id===job.id);
 assert.deepEqual(approved.modelResponse,job.modelResponse);
 assert.equal(approved.approval.occurrenceMatch.title.equivalence,'outer-japanese-quotes');
 assert.equal(approved.approval.occurrenceMatch.venue.equivalence,'performance-location');
 assert.equal(approved.approval.occurrenceMatch.venue.evidence.quote,performance);
 assert.equal(approved.approval.occurrenceMatch.venue.evidence.sourcePostId,'101');
 const patch=c.patches[0].body;
 assert.equal(patch.summary,title);assert.equal(patch.location,venue);assert.deepEqual(patch.start,{date:'2026-12-05'});
 assert.match(patch.description,/出演：15:20 @ ベルサール秋葉原/);
});

test('one outer Japanese quote pair is cosmetic while full canonical venue remains valid',async()=>{
 const {t,c}=await fixture({eventTitle:'「SPARK 2026 -秋葉原冬祭-」',setlistVenue:venue});
 const result=await runCycle(input(),{tables:t,calendar:c,spotify});
 assert.equal(result.status,'synced');assert.equal(c.patches.length,1);
 assert.equal(result.queue.find(j=>j.kind==='setlist').approval.occurrenceMatch.venue.equivalence,'normalized-exact');
});

test('unknown locations, arbitrary aggregate members and booth locations never identify the artist performance',async()=>{
 for(const options of [
  {setlistVenue:'未知の会場'},
  {setlistVenue:'秋葉原コンベンションホール'},
  {performance:null,extra:'🏮15:20-15:45 @ ベルサール秋葉原'},
  {performance:null,extra:'📸15:20-15:45 @ ベルサール秋葉原'},
  {performance:'🎤15:20-15:45',extra:'会場補足 @ ベルサール秋葉原'},
 ]){
  const {t,c}=await fixture(options);const result=await runCycle(input(),{tables:t,calendar:c,spotify});
  assert.equal(result.status,'review',JSON.stringify(options));assert.equal(c.patches.length,0);assert.equal(c.inserts,1);
  assert.equal(result.queue.find(j=>j.kind==='setlist').error,'setlist-unmatched-identity');
 }
});

test('a performance location must retain the validated time and this Event source provenance',async()=>{
 for(const change of ['unknown-post','wrong-url','image','wrong-time','multiline','booth-label']){
  const {t,c,event}=await fixture(),field=event.fields.performance;
  if(change==='unknown-post')field.evidence.sourcePostId='999';
  if(change==='wrong-url')field.evidence.sourceUrl='https://x.com/sukiiro_drop/status/999';
  if(change==='image')field.evidence.modality='image';
  if(change==='wrong-time')field.raw='16:20';
  if(change==='multiline')field.evidence.quote=`${performance}\n📸17:00 @ 別会場`;
  if(change==='booth-label')field.evidence.quote='🏮15:20-15:45 @ ベルサール秋葉原';
  await save(t,'Events',event);
  const result=await runCycle(input(),{tables:t,calendar:c,spotify});
  assert.equal(result.status,'review',change);assert.equal(c.patches.length,0,change);
  assert.equal(result.queue.find(j=>j.kind==='setlist').error,'setlist-unmatched-identity',change);
 }
});

test('edition, DAY, internal quotes and extra wrappers are never erased from Event titles',async()=>{
 for(const eventTitle of [
  '『SPARK 2026 -秋葉原冬祭- #85』',
  '『SPARK 2026 -秋葉原冬祭- DAY1』',
  '『SPARK 2026 -「秋葉原冬祭」-』',
  '『『SPARK 2026 -秋葉原冬祭-』』',
  '『SPARK 2026』 -秋葉原冬祭-『』',
  '『SPARK 2025 -秋葉原冬祭-』',
 ]){
  const {t,c}=await fixture({eventTitle});const result=await runCycle(input(),{tables:t,calendar:c,spotify});
  assert.equal(result.status,'review',eventTitle);assert.equal(c.patches.length,0,eventTitle);
  assert.equal(result.queue.find(j=>j.kind==='setlist').error,'setlist-unmatched-identity',eventTitle);
 }
});

test('different dates and conflicting explicit original-post references stay held',async()=>{
 for(const options of [{date:'2026.12.06'},{date:'2026.12.06',references:[{id:'101'}]},{setlistTitle:'SPARK 2026 -秋葉原冬祭- DAY2',references:[{id:'101'}]},{setlistVenue:'未知の会場',references:[{id:'101'}]}]){
  const {t,c}=await fixture(options);const result=await runCycle(input(),{tables:t,calendar:c,spotify});
  assert.equal(result.status,'review',JSON.stringify(options));assert.equal(c.patches.length,0);assert.equal(c.inserts,1);
  assert.equal(result.queue.find(j=>j.kind==='setlist').error,options.references?'setlist-conflicting-identity':'setlist-unmatched-identity');
 }
});

test('multiple same-day Events qualifying for a supported venue alias remain ambiguous even with one reference',async()=>{
 for(const references of [[],[{id:'101'}]]){
 const {t,c,event}=await fixture({references});
 const duplicate=structuredClone(event);duplicate.id+='other';duplicate.sourcePostIds=['102'];duplicate.sourceReferences=[{...duplicate.sourceReferences[0],sourcePostId:'102',url:'https://x.com/sukiiro_drop/status/102'}];
 for(const field of Object.values(duplicate.fields)){field.evidence.sourcePostId='102';field.evidence.sourceUrl='https://x.com/sukiiro_drop/status/102';}
 await save(t,'Events',duplicate);
 const result=await runCycle(input(),{tables:t,calendar:c,spotify});
 assert.equal(result.status,'review');assert.equal(c.patches.length,0);assert.equal(c.inserts,1);
 assert.equal(result.queue.find(j=>j.kind==='setlist').error,'setlist-ambiguous-occurrence');
 }
});
