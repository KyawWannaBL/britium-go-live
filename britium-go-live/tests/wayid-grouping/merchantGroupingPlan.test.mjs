import test from 'node:test';
import assert from 'node:assert/strict';
import { planMerchantGrouping } from './merchantGroupingPlan.mjs';
const date='2026-11-28';
const row=(n,merchantCode,overrides={})=>({ key:`parcel-${n}`,pickupDate:date,merchantCode,wayId:`D1128-${merchantCode}-${String(n).padStart(4,'0')}`,saved:true,issued:false,scanned:false,dispatched:false,settled:false,externallyLinked:false,authorized:true,...overrides });
const example=()=>Array.from({length:34},(_,i)=>row(i+1,i<9||i>=17?'MMA':'KSC'));
const plan=(registrations,extra={})=>planMerchantGrouping({pickupDate:date,registrations,...extra});
test('34-parcel owner example: 26 MMA, 8 KSC, same daily global serial set',()=>{
 const input=example(),copy=structuredClone(input),p=plan(input);
 assert.equal(p.status,'PLAN_ONLY');assert.equal(p.changedCount,25);
 assert.deepEqual(p.rows.filter(r=>r.merchantCode==='MMA').map(r=>r.newWayId),Array.from({length:26},(_,i)=>`D1128-MMA-${String(i+1).padStart(4,'0')}`));
 assert.deepEqual(p.rows.filter(r=>r.merchantCode==='KSC').map(r=>r.newWayId),Array.from({length:8},(_,i)=>`D1128-KSC-${String(i+27).padStart(4,'0')}`));
 assert.deepEqual(input,copy);assert.equal(new Set(p.rows.map(r=>r.newWayId.split('-').at(-1))).size,34);assert.equal(new Set(p.rows.map(r=>r.key)).size,34);
});
test('NO preserves every original ID',()=>{const p=plan(example(),{arrange:false});assert.equal(p.changedCount,0);assert.ok(p.rows.every(r=>r.oldWayId===r.newWayId));});
test('issued, received, dispatched, settled, evidence-linked, unauthorized and unknown rows never move',()=>{
 const flags=[{issued:true},{scanned:true},{dispatched:true},{settled:true},{externallyLinked:true},{authorized:false},{scanned:undefined}];const fixed=flags.map((f,i)=>row(i+1,'ZZZ',f));const p=plan([...fixed,row(8,'MMA'),row(9,'KSC'),row(10,'MMA')]);assert.equal(p.protectedCount,7);assert.ok(p.rows.slice(0,7).every(r=>r.oldWayId===r.newWayId));assert.equal(p.rows.find(r=>r.key==='parcel-10').newWayId,'D1128-MMA-0009');
});
test('protected gap blocks entire regrouping rather than partially changing rows',()=>{const p=plan([row(1,'MMA'),row(2,'KSC',{issued:true}),row(3,'MMA')]);assert.equal(p.status,'BLOCKED_RESERVED_GAP');assert.ok(p.rows.every(r=>r.oldWayId===r.newWayId));});
test('reservation for other staff or territory is not reused',()=>{const p=plan([row(1,'MMA'),row(3,'MMA')],{reservedIds:['D1128-KSC-0002']});assert.equal(p.status,'BLOCKED_RESERVED_GAP');});
test('duplicate serial even under differing merchant rejected',()=>{assert.throws(()=>plan([row(1,'MMA'),row(1,'KSC',{key:'other'})]),/Duplicate/);});
test('duplicate stable identity rejected',()=>{assert.throws(()=>plan([row(1,'MMA'),row(2,'KSC',{key:'parcel-1'})]),/Stable/);});
test('mixed date or unresolved merchant rejected',()=>{assert.throws(()=>plan([row(1,'MMA',{pickupDate:'2026-11-27'})]),/different/);assert.throws(()=>plan([row(1,'BBB')]),/Actual original/);assert.throws(()=>plan([row(1,'MMA',{merchantCode:'KSC'})]),/Actual original/);});
test('deterministic, independent of staff save order in input and stable on retry',()=>{const original=example(),p=plan(original);assert.deepEqual(plan([...original].reverse()),p);const renamed=original.map(r=>({...r,wayId:p.rows.find(x=>x.key===r.key).newWayId}));assert.equal(plan(renamed).status,'ALREADY_GROUPED');});
test('fully protected day has no proposed changes',()=>{const p=plan(example().map(r=>({...r,scanned:true})));assert.equal(p.changedCount,0);assert.equal(p.protectedCount,34);});
