import React, {useEffect, useRef, useState} from 'react';
import {supabase} from '@/integrations/supabase/client';

type Part = {sub_way_id:string;part_no:number;carrier_waybill:string;weight_kg:number;declared_cod_mmk:number|null;source_received_mmk:number|null;outcome:string;evidence_ref:string|null;note:string|null;revision:number};
type Split = {parent_way_id:string;parent_weight_kg:number;parent_cod_mmk:number|null;part_count:number;total_child_weight_kg:number;source_cod_mmk:number|null;source_received_mmk:number|null;all_delivered:boolean;all_rto:boolean;finance_hold:boolean;already_posted:boolean;group_revision:number;parts:Part[]};
type Loaded={ok:boolean;parent_way_id:string;parent_weight_kg:number;parent_cod_mmk:number|null;split:Split|null;can_manage:boolean;parent_cs_outcome:string};
type NewPart={carrier_waybill:string;weight_kg:string;declared_cod_mmk:string};
type Edit={outcome:string;evidence_ref:string;note:string};
const newPart=():NewPart=>({carrier_waybill:'',weight_kg:'',declared_cod_mmk:''});
const control:React.CSSProperties={width:'100%',minWidth:0,padding:8,background:'#fff',color:'#10283c',border:'1px solid #7692aa',borderRadius:6};
const button:React.CSSProperties={padding:'9px 13px',border:'1px solid #7497ae',borderRadius:6,background:'#0c5b7c',color:'#fff',fontWeight:600};
const amount=(n:number|null|undefined)=>n==null?'Not verified':Number(n).toLocaleString('en-US')+' MMK';
const outcomes=['PENDING','HANDED_TO_PARTNER','DELIVERED','RTO','FAILED','POSTPONED','LOST','DAMAGED'];
export default function RoyalSplitWayPanel({initialWayId}: {initialWayId?:string}){
 const [query,setQuery]=useState(initialWayId||''),[loaded,setLoaded]=useState<Loaded|null>(null),[parts,setParts]=useState<NewPart[]>([newPart(),newPart()]);
 const [note,setNote]=useState(''),[edits,setEdits]=useState<Record<string,Edit>>({}),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState('');
 const seq=useRef(0);
 const display=(d:Loaded)=>{setLoaded(d);setEdits(Object.fromEntries((d.split?.parts||[]).map(p=>[p.sub_way_id,{outcome:p.outcome,evidence_ref:p.evidence_ref||'',note:p.note||''}])));};
 async function run(action:string,way:string,data:Record<string,unknown>={},revision=0){
  const ticket=++seq.current;setBusy(true);setError('');setMessage('');if(action==='LOAD')setLoaded(null);
  try{
   const {data:result,error:rpcError}=await (supabase as any).rpc('be_royal_split_way_v1',{p_action:action,p_way_id:way,p_input:data,p_revision:revision});
   if(rpcError||!result?.ok)throw new Error(rpcError?.message||result?.error||'Royal split request failed');
   if(ticket!==seq.current)return;
   if(action==='CONFIRM_PARENT' && result.idempotent){
    const {data:refreshed,error:reloadError}=await (supabase as any).rpc('be_royal_split_way_v1',{p_action:'LOAD',p_way_id:way,p_input:{},p_revision:0});
    if(reloadError||!refreshed?.ok)throw new Error(reloadError?.message||'Refresh failed');
    if(ticket!==seq.current)return;
    display(refreshed);
   }else display(result);
   if(action!=='LOAD')setMessage('Saved. Original System Way ID and financial records preserved; no cash or settlement posted.');
  }catch(e:unknown){if(ticket===seq.current)setError(e instanceof Error?e.message:String(e));}finally{if(ticket===seq.current)setBusy(false);}
 }
 useEffect(()=>{if(initialWayId)void run('LOAD',initialWayId); return()=>{seq.current++;};},[initialWayId]);
 const split=loaded?.split;
 const canManage=!!loaded?.can_manage&&!split?.already_posted;
 const total=parts.reduce((a,p)=>a+(Number(p.weight_kg)||0),0);
 const changePart=(i:number,field:keyof NewPart,value:string)=>setParts(curr=>curr.map((p,j)=>i===j?{...p,[field]:value}:p));
 const changeEdit=(id:string,field:keyof Edit,value:string)=>setEdits(curr=>({...curr,[id]:{...curr[id],[field]:value}}));
 const readyRegister=!!loaded&&Number(loaded.parent_weight_kg)>5&&parts.length>=2&&parts.every(p=>p.carrier_waybill.trim().length>=3&&Number(p.weight_kg)>0&&Number(p.weight_kg)<=5&&(!p.declared_cod_mmk.trim()||(/^\d+$/.test(p.declared_cod_mmk)&&Number(p.declared_cod_mmk)<1e12)))&&new Set(parts.map(p=>p.carrier_waybill.trim().toUpperCase())).size===parts.length&&Math.abs(total-Number(loaded.parent_weight_kg))<0.000001&&note.trim().length>=8;
 return <section aria-label="Royal split parcel register" style={{padding:14,margin:'14px 0',border:'1px solid #6489a4',borderRadius:9,background:'#153249',color:'#f1f5f9'}}>
  <h2 style={{fontSize:18,fontWeight:700,margin:0}}>Royal split parcel register / ပါဆယ်ခွဲစာရင်း</h2>
  <p style={{fontSize:13,color:'#dbeafe',margin:'5px 0 12px'}}>One parent Way ID, separate physical parcels (maximum 5 kg each). Child IDs end in -1, -2, etc. Finance posts only against the original parent.</p>
  <div style={{display:'flex',gap:8,flexWrap:'wrap',alignItems:'end'}}>
   <label style={{flex:'1 1 260px'}}>System Way ID / sub-waybill / Royal waybill<input aria-label="Royal split way search" style={control} value={query} onChange={e=>setQuery(e.target.value)} placeholder="Enter exact Way or carrier waybill"/></label>
   <button type="button" style={button} disabled={busy||!query.trim()} onClick={()=>void run('LOAD',query)}>Load split details</button>
  </div>
  {busy&&<p role="status">Loading or saving live split details…</p>}{error&&<p role="alert" style={{color:'#fecaca',fontWeight:600}}>{error}</p>}{message&&<p role="status" style={{color:'#bbf7d0'}}>{message}</p>}
  {loaded&&<div style={{marginTop:12}}>
   <p><strong>{loaded.parent_way_id}</strong> · Parent weight {loaded.parent_weight_kg??'Unknown'} kg · Parent expected COD {amount(loaded.parent_cod_mmk)} · CS: {loaded.parent_cs_outcome}</p>
   {!split&&Number(loaded.parent_weight_kg)<=5&&<p>No split registered. This parent does not exceed Royal's 5 kg parcel limit.</p>}
   {!split&&Number(loaded.parent_weight_kg)>5&&canManage&&<>
    <p>Enter the complete carrier waybill list and actual weights. Leave carrier COD blank only if not verified. This does not alter parent COD.</p>
    {parts.map((p,i)=><div key={i} style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(145px,1fr))',gap:8,alignItems:'end',marginBottom:9}}>
     <div style={{fontWeight:600}}>{loaded.parent_way_id}-{i+1}</div>
     <label>Royal waybill<input style={control} aria-label={'Royal waybill '+(i+1)} value={p.carrier_waybill} onChange={e=>changePart(i,'carrier_waybill',e.target.value)} /></label>
     <label>Weight (kg)<input style={control} aria-label={'Weight '+(i+1)} type="number" min="0.01" max="5" step="any" value={p.weight_kg} onChange={e=>changePart(i,'weight_kg',e.target.value)} /></label>
     <label>Carrier COD (MMK)<input style={control} aria-label={'Carrier COD '+(i+1)} type="number" min="0" step="1" value={p.declared_cod_mmk} onChange={e=>changePart(i,'declared_cod_mmk',e.target.value)}/></label>
     <button type="button" style={button} disabled={busy||parts.length<=2} onClick={()=>setParts(curr=>curr.filter((_,j)=>j!==i))}>Remove unsaved row</button>
    </div>)}
    <button type="button" style={button} disabled={busy||parts.length>=100} onClick={()=>setParts(curr=>[...curr,newPart()])}>Add parcel</button>
    <p>Total {total.toLocaleString()} kg / parent {loaded.parent_weight_kg} kg</p>
    <label>Verification note<textarea aria-label="Split registration note" style={control} value={note} onChange={e=>setNote(e.target.value)} placeholder="Carrier statement reference and reason for split" /></label>
    <button type="button" style={button} disabled={busy||!readyRegister} onClick={()=>void run('REGISTER',loaded.parent_way_id,{note,parts:parts.map(p=>({carrier_waybill:p.carrier_waybill,weight_kg:Number(p.weight_kg),declared_cod_mmk:p.declared_cod_mmk.trim()?Number(p.declared_cod_mmk):null}))})}>Save split parcels</button>
   </>}
   {!split&&!canManage&&<p>Read-only access. Only authorized third-party confirmation staff can register parcels.</p>}
   {split&&<>
    <p><strong>{split.part_count} physical parcels · one parent way</strong> · Total weight {split.total_child_weight_kg} kg · Carrier COD {amount(split.source_cod_mmk)} · Carrier statement received {amount(split.source_received_mmk)}</p>
    <p style={{padding:9,border:'1px solid '+(split.finance_hold?'#fbbf24':'#86efac'),borderRadius:6,color:split.finance_hold?'#fde68a':'#bbf7d0'}}>{split.already_posted?'Previously posted — evidence read-only':split.finance_hold?'Finance HOLD — pending child outcomes, weight discrepancy or parent COD discrepancy. Do not post.':'Split delivery and COD checks passed. Finance still must verify receipts and authorize the parent settlement.'}</p>
    {split.parts.map(p=>{const edit=edits[p.sub_way_id]||{outcome:p.outcome,evidence_ref:p.evidence_ref||'',note:p.note||''};return <div key={p.sub_way_id} style={{border:'1px solid #54718c',borderRadius:6,padding:10,margin:'8px 0'}}>
     <div style={{display:'flex',justifyContent:'space-between',flexWrap:'wrap',gap:7}}><strong>{p.sub_way_id}</strong><span>{p.outcome} · {p.carrier_waybill} · {p.weight_kg} kg · COD {amount(p.declared_cod_mmk)}</span></div>
     <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(155px,1fr))',gap:8,marginTop:8}}>
      <label>Outcome<select aria-label={'Outcome '+p.sub_way_id} style={control} value={edit.outcome} disabled={!canManage||busy} onChange={e=>changeEdit(p.sub_way_id,'outcome',e.target.value)}>{outcomes.map(o=><option key={o}>{o}</option>)}</select></label>
      <label>Carrier evidence<input style={control} value={edit.evidence_ref} disabled={!canManage||busy} onChange={e=>changeEdit(p.sub_way_id,'evidence_ref',e.target.value)}/></label>
      <label>Confirmation note<input style={control} value={edit.note} disabled={!canManage||busy} onChange={e=>changeEdit(p.sub_way_id,'note',e.target.value)}/></label>
     </div>
     {canManage&&<button type="button" style={{...button,marginTop:8}} disabled={busy||edit.evidence_ref.trim().length<3||edit.note.trim().length<8} onClick={()=>void run('CONFIRM_CHILD',loaded.parent_way_id,{sub_way_id:p.sub_way_id,...edit},p.revision)}>Save child confirmation</button>}
    </div>;})}
    {canManage&&(split.all_delivered||split.all_rto)&&<div style={{marginTop:10}}>
     <label>Parent confirmation note<textarea aria-label="Parent split confirmation note" style={control} value={note} onChange={e=>setNote(e.target.value)} placeholder="All physical parcels independently verified"/></label>
     <button type="button" style={button} disabled={busy||note.trim().length<8} onClick={()=>void run('CONFIRM_PARENT',loaded.parent_way_id,{note},split.group_revision)}>Confirm parent CS outcome (no financial posting)</button>
    </div>}
   </>}
  </div>}
 </section>;
}
