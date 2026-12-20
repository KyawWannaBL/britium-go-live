import assert from 'node:assert/strict';
import {completeReport} from '../src/lib/completeReport.ts';
const key=r=>r.id;
const args={p_from:'2026-11-01',p_to:'2026-11-30'};
for(const total of [0,1,299,300,301,500,1024,2900,5073]){
 const client={rpc:async(_,a)=>{
  assert.equal(a.p_from,args.p_from);
  assert.equal(a.p_to,args.p_to);
  return {data:{ok:true,total,rows:Array.from({length:Math.min(300,total-a.p_offset)},(_,i)=>({id:String(i+a.p_offset+1)}))}};
 }};
 const r=await completeReport(client,'report',args,key);
 assert.equal(r.rows.length,total);
 assert.equal(r.rows.reduce((n,r)=>n+Number(r.id),0),total*(total+1)/2);
}
for(const bad of [{error:{message:'denied'}},{data:{ok:true,total:2,rows:[]}},{data:{ok:true,total:2,rows:[{id:'1'}]}},{data:{ok:true,total:3,rows:[{id:'2'}]}}]){
 await assert.rejects(completeReport({rpc:async(_,a)=>a.p_offset?bad:{data:{ok:true,total:2,rows:[{id:'1'}]}}},'report',args,key));
}
await assert.rejects(completeReport({},'report',{p_from:args.p_to,p_to:args.p_from},key),/date range/);
console.log('Report pagination, totals and partial-result guards passed');
