import assert from "node:assert/strict";
import { commitReservedWays } from "../src/components/workflow/wayIdResume.ts";
const rows = Array.from({length: 219}, (_, i) => ({
  id: "00000000-0000-4000-8000-" + String(i+1).padStart(12, "0"),
  merchant_code: "KAL", way_id: "D1230-KAL-" + String(i+18).padStart(4, "0"),
}));
const confirmed = (id) => ({data:{ok:true,persisted:true,way_id:rows.find(r => r.id === id).way_id},error:null});
const rejected = (code) => ({data:null,error:{code:"P0001",message:"Canonical registration save not confirmed; reservation retained for retry ("+code+")"}});
let called = [];
let result = await commitReservedWays(rows, async id => {
  called.push(id);
  if (id===rows[0].id) return rejected("UNREGISTERED_MERCHANT_TIER_REQUIRED");
  if (id===rows[100].id) return rejected("INVALID_PHOTO_EVIDENCE_MODE");
  return confirmed(id);
});
assert.equal(called.length,219);
assert.equal(result.confirmed,217);
assert.deepEqual(result.retained, [{way_id:rows[0].way_id,code:"UNREGISTERED_MERCHANT_TIER_REQUIRED"},{way_id:rows[100].way_id,code:"INVALID_PHOTO_EVIDENCE_MODE"}]);
assert.equal(result.stopped,null);
result=await commitReservedWays(rows, async id=>confirmed(id));
assert.equal(result.confirmed,219);assert.equal(result.retained.length,0);assert.equal(result.stopped,null);
for (const failure of [
  {data:null,error:{code:"42501",message:"Permission denied"}},
  {data:null,error:{code:"40001",message:"Registration changed"}},
  rejected("CANONICAL_WAY_ID_MISMATCH"),
  rejected("REQUEST_IN_PROGRESS"),
  rejected("UNKNOWN_ERROR"),
  {data:{ok:true,persisted:true,way_id:"D1230-KAL-9999"},error:null},
  {data:{ok:true,persisted:false,way_id:rows[1].way_id},error:null},
]) {
  called=[];
  result=await commitReservedWays(rows.slice(0,3),async id=>{called.push(id);return id===rows[1].id?failure:confirmed(id)});
  assert.equal(called.length,2);assert.equal(result.confirmed,1);assert.equal(result.stopped.way_id,rows[1].way_id);
}
called=[];
result=await commitReservedWays(rows.slice(0,3),async id=>{called.push(id);if(id===rows[1].id) throw new Error("Network failure");return confirmed(id)});
assert.equal(called.length,2);assert.equal(result.confirmed,1);assert.equal(result.stopped.way_id,rows[1].way_id);
await assert.rejects(()=>commitReservedWays([rows[0],rows[0]],async()=>{throw new Error("Should not call")}),/duplicate reservation/);
await assert.rejects(()=>commitReservedWays([{...rows[0],id:"not-a-uuid"}],async()=>{throw new Error("Should not call")}),/Invalid or duplicate/);
console.log("Way ID Resume: 219-row full success, isolated row errors, fail-closed RPC conflicts/auth/network/mismatch, and duplicate guards passed.");
