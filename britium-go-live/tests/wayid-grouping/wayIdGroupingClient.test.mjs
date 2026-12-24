import {test} from "node:test";
import assert from "node:assert/strict";
import {readGroupingPickupState, groupingDisposition, stageGroupingEditor, groupingProvisionalReference} from "../../src/lib/wayIdGroupingClient.ts";
const row={id:"r1",parcel_sequence:2,revision:1,status:"STAGED",merchant_code:"MMA",owned:true,way_id:null};
const raw={ok:true,managed:true,pickup_date:"2026-12-25",rows:[row],protected_sequences:[1]};
const state={pickup_id:"P1225-MMA-001",...raw};
const client=(data,error=null)=>({rpc:async()=>({data,error})});
test("legacy, protected, prospective and owner boundaries",()=>{
  assert.equal(groupingDisposition({...state,managed:false,rows:[]},1),"LEGACY");
  assert.equal(groupingDisposition(state,1),"PROTECTED");
  assert.equal(groupingDisposition(state,2),"STAGE");
  assert.equal(groupingDisposition(state,3),"STAGE");
  assert.equal(groupingDisposition({...state,rows:[{...row,owned:false}]},2),"LOCKED");
  assert.equal(groupingDisposition({...state,rows:[{...row,status:"FINALIZED"}]},2),"FINALIZED");
});
test("authoritative state never falls back after a network or authorization error",async()=>{
 await assert.rejects(readGroupingPickupState(client(null,{message:"Network failed"}),state.pickup_id),/Network failed/);
 await assert.rejects(readGroupingPickupState(client({...raw,protected_sequences:[2]}),state.pickup_id),/protected/);
 assert.equal((await readGroupingPickupState(client(raw),state.pickup_id)).managed,true);
});
test("other encoder's snapshot and tentative official ID cannot leak",async()=>{
 await assert.rejects(readGroupingPickupState(client({...raw,rows:[{...row,owned:false,editor_snapshot:{name:"sample"}}]}),state.pickup_id),/ownership/);
 await assert.rejects(readGroupingPickupState(client({...raw,rows:[{...row,way_id:"D1225-MMA-0002"}]}),state.pickup_id),/Unexpected grouping/);
});
test("stage accepts only confirmed response, sends provisional ID, strips signed proof",async()=>{
 let args, calls=0;
 const c={rpc:async(name,p)=>{calls++;assert.equal(name,"be_wayid_grouping_stage_editor_v1");args=p;return {data:{ok:true,id:"new",status:"STAGED",merchant_code:"MMA",revision:1,pickup_id:state.pickup_id,parcel_sequence:3},error:null}}};
 const result=await stageGroupingEditor(c,state,3,undefined,{pickup_id:state.pickup_id,parcel_sequence:3,delivery_way_id:"not-final"},{proof_url:"signed",proof_ref:"reference",recipient_name:"TEST"});
 assert.equal(result.status,"STAGED");assert.equal(result.way_id,null);assert.equal(calls,1);
 assert.equal(args.p_payload.delivery_way_id,groupingProvisionalReference(state.pickup_id,3));
 assert.equal(args.p_editor_snapshot.proof_url,undefined);
 assert.equal(args.p_editor_snapshot.recipient_name,"TEST");
 assert.equal(args.p_expected_revision,null);
});
test("stale revision never sends a mutation",async()=>{
 const c={rpc:async()=>{assert.fail("No mutation expected")}};
 await assert.rejects(stageGroupingEditor(c,{...state,rows:[{...row,revision:2}]},2,row,{pickup_id:state.pickup_id,parcel_sequence:2},{}),/changed/);
});
test("reserved corrections keep the same reservation and another owner is blocked",async()=>{
 const reserved={...row,status:"RESERVED"};
 const c=client({ok:true,id:"r1",revision:2,status:"RESERVED",merchant_code:"MMA",pickup_id:state.pickup_id,parcel_sequence:2});
 const result=await stageGroupingEditor(c,{...state,rows:[reserved]},2,reserved,{pickup_id:state.pickup_id,parcel_sequence:2},{});
 assert.equal(result.id,row.id);assert.equal(result.status,"RESERVED");
 await assert.rejects(stageGroupingEditor(c,{...state,rows:[{...reserved,owned:false}]},2,reserved,{pickup_id:state.pickup_id,parcel_sequence:2},{}),/cannot enter/);
});
