import React, {useCallback, useEffect, useRef, useState} from "react";
import {supabase} from "../lib/supabaseClient";
import {compressRiderPhoto, withRiderUploadTimeout} from "../lib/riderPhotoUpload";

type Capture = {
  capture_id: string; parcel_sequence: number; working_serial: number; delivery_way_id: string;
  original_merchant: string; state: "RESERVED"|"UPLOADED"|"REMOVAL_REQUESTED";
  weight_kg: number|null; proof_url: string|null; owned: boolean; removal_reason: string|null;
};
type Reservation = {sha256:string;capture_id:string;delivery_way_id:string;parcel_sequence:number;object_path:string|null;state:Capture["state"];owned:boolean;duplicate:boolean};
type Snapshot = {ok:boolean;expected_count:number;access:"FIELD"|"DATA_ENTRY";rows:Capture[];reservations:Reservation[]};
type Draft = {id:string;file:File;preview:string;sha256:string;weight:string;merchant:string;way?:string;status:string};
const message = (e:unknown) => e instanceof Error ? e.message : String((e as {message?:string})?.message??e);
async function call(client:any, pickup:string, action:string, payload:unknown={}):Promise<Snapshot> {
  const {data,error} = await withRiderUploadTimeout<any>(client.rpc("be_pickup_photo_queue_v1",{p_pickup_id:pickup,p_action:action,p_payload:payload}));
  if(error) throw new Error(error.message);
  if(!data?.ok) throw new Error("Pickup photo request failed.");
  return data;
}
const button:React.CSSProperties={padding:"9px 12px",borderRadius:8,border:"1px solid #94a3b8",background:"#fff",color:"#0f172a",fontWeight:700};
const primary:React.CSSProperties={...button,background:"#075985",borderColor:"#075985",color:"#fff"};
const field:React.CSSProperties={width:"100%",padding:8,border:"1px solid #cbd5e1",borderRadius:6,background:"#fff",color:"#0f172a"};
const panel:React.CSSProperties={border:"1px solid #cbd5e1",borderRadius:10,padding:12,background:"#fff",color:"#0f172a"};

export default function PickupBulkPhotoQueue({pickupId,onChanged,onClose,fieldTeam=false,canFinalize=true,client=supabase}:{
  pickupId:string;onChanged?:()=>void;onClose?:()=>void;fieldTeam?:boolean;canFinalize?:boolean;client?:any;
}) {
  const [snapshot,setSnapshot]=useState<Snapshot|null>(null);
  const [drafts,setDrafts]=useState<Draft[]>([]);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const [request,setRequest]=useState<{capture:string;retained:string;reason:string}|null>(null);
  const urls=useRef(new Set<string>());
  const current=useRef(true);
  const input=useRef<HTMLInputElement>(null);
  const refresh=useCallback(async()=>{
    try {const s=await call(client,pickupId,"LIST"); if(current.current)setSnapshot(s);}
    catch(e){if(current.current)setError(message(e));}
  },[pickupId,client]);
  useEffect(()=>{current.current=true;void refresh();const all=urls.current;return()=>{current.current=false;all.forEach(URL.revokeObjectURL);all.clear();};},[refresh]);
  const update=(id:string,patch:Partial<Draft>)=>setDrafts(old=>old.map(d=>d.id===id?{...d,...patch}:d));
  const dropDraft=(id:string)=>setDrafts(old=>old.filter(d=>{if(d.id!==id)return true;URL.revokeObjectURL(d.preview);urls.current.delete(d.preview);return false;}));
  const choose=async(files:FileList|null)=>{
    if(!files?.length)return;
    setBusy(true);setError("");setNotice("");
    const next:Draft[]=[];
    try {
      if(drafts.length+files.length>100)throw new Error("Choose up to 100 photos in one batch.");
      const seen=new Set(drafts.map(d=>d.sha256));
      let duplicateCount=0;
      for(const file of Array.from(files)){
        if(!file.type.startsWith("image/"))throw new Error("Only parcel images may be selected.");
        const digest=await crypto.subtle.digest("SHA-256",await file.arrayBuffer());
        const sha256=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,"0")).join("");
        if(seen.has(sha256)){duplicateCount++;continue;}seen.add(sha256);
        const preview=URL.createObjectURL(file);
        urls.current.add(preview);
        next.push({id:crypto.randomUUID(),file,sha256,preview,merchant:"",weight:"",status:"Ready"});
      }
      if(duplicateCount)setNotice(duplicateCount+" identical photo(s) omitted locally.");
      setDrafts(old=>[...old,...next]);
    }catch(e){next.forEach(d=>{URL.revokeObjectURL(d.preview);urls.current.delete(d.preview);});setError(message(e));}
    finally{setBusy(false);if(input.current)input.current.value="";}
  };
  const isMixed=/-(BBB|BLK)-/i.test(pickupId);
  const uploadAll=async()=>{
    if(busy||!drafts.length)return;
    setBusy(true);setError("");setNotice("");
    try{
      if(drafts.some(d=>!Number.isFinite(Number(d.weight))||Number(d.weight)<=0 || Number(d.weight)>1000))throw new Error("Enter a measured positive weight for every selected parcel.");
      if(isMixed&&drafts.some(d=>!d.merchant.trim()))throw new Error("Enter each actual merchant code for consolidated pickups.");
      // Reserve every ID in one transaction BEFORE any image bytes are sent.
      const reserved=await call(client,pickupId,"RESERVE",{items:drafts.map(d=>({sha256:d.sha256,file_name:d.file.name,merchant_code:d.merchant.trim().toUpperCase()}))});
      setSnapshot(reserved);
      const byHash=new Map(reserved.reservations.map(r=>[r.sha256,r]));
      let failures=0,duplicates=0,uploaded=0;
      // Bounded concurrency keeps field phones responsive. Each file has a durable server reservation.
      let index=0;
      async function worker(){
        while(index<drafts.length){
          const d=drafts[index++];const r=byHash.get(d.sha256);
          if(!r){failures++;update(d.id,{status:"Reservation not returned. Retry."});continue;}
          update(d.id,{way:r.delivery_way_id,status:"Reserved"});
          try{
            if(r.state==="UPLOADED"){duplicates++;dropDraft(d.id);continue;}
            if(!r.owned||r.state!=="RESERVED"||!r.object_path)throw new Error("Existing capture belongs to another uploader or requires review.");
            const compressed=await compressRiderPhoto(d.file);
            const upload=await withRiderUploadTimeout<any>(client.storage.from("rider-proofs").upload(r.object_path,compressed,{contentType:"image/jpeg",upsert:false}));
            // A previous transfer may have reached storage despite a lost response. COMPLETE checks the original owner's object.
            if(upload.error && !/already exists|duplicate|resource exists|409/i.test(upload.error.message))throw upload.error;
            await call(client,pickupId,"COMPLETE",{capture_id:r.capture_id,weight_kg:Number(d.weight)});
            uploaded++;dropDraft(d.id);
          }catch(e){failures++;update(d.id,{status:"Retry: "+message(e)});}
        }
      }
      await Promise.all([worker(),worker()]);
      await refresh();onChanged?.();
      setNotice(uploaded+" saved · "+duplicates+" already saved · "+failures+" require attention. Retry keeps the same Way ID.");
    } catch(e){setError(message(e));await refresh();}
    finally{setBusy(false);}
  };
  const mutate=async(action:string,payload:unknown)=>{
    setBusy(true);setError("");
    try{const s=await call(client,pickupId,action,payload);setSnapshot(s);setRequest(null);onChanged?.();setNotice(action==="CONFIRM_REMOVAL"?"Duplicate voided. Other Way IDs retained; working serials re-numbered.":action==="REQUEST_REMOVAL"?"Official removal request submitted.":"Request updated.");}
    catch(e){setError(message(e));}finally{setBusy(false);}
  };
  const finalize=async()=>{
    setBusy(true);setError("");
    try{
      const s=await call(client,pickupId,"FINALIZE",{});setSnapshot(s);onChanged?.();
      setNotice("Pickup verification submitted.");onClose?.();
    }catch(e){setError(message(e));}finally{setBusy(false);}
  };
  return <div style={{...panel,margin:"12px 0",maxWidth:"100%"}}>
    <h3 style={{margin:"0 0 6px"}}>Bulk pickup photos / ပါဆယ်ဓာတ်ပုံများ</h3>
    <div style={{display:"flex",gap:8,alignItems:"center",flexWrap:"wrap"}}>
      <strong>{pickupId}</strong>
      <span>{snapshot?.rows.filter(r=>r.state==="UPLOADED").length??0} uploaded · {snapshot?.expected_count??"…"} authorized parcels</span>
      <button type="button" disabled={busy} style={button} onClick={()=>void refresh()}>Refresh</button>
    </div>
    {error&&<p role="alert" style={{color:"#b91c1c",overflowWrap:"anywhere"}}>{error}</p>}
    {notice&&<p role="status" style={{color:"#166534"}}>{notice}</p>}
    <p style={{fontSize:12,color:"#475569"}}>Select multiple photos, check their order and weights, then approve the batch. Reserved Way IDs remain the same on retry. Re-select the same original files after a restart.</p>
    <input type="file" multiple accept="image/*" ref={input} disabled={busy||!snapshot} onChange={e=>void choose(e.currentTarget.files)}/>
    {drafts.length>0&&<>
      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(155px,1fr))",gap:8,margin:"10px 0"}}>
        {drafts.map((d,i)=><div key={d.id} style={panel}>
          <strong>{d.way||"Photo "+(i+1)}</strong>
          <img src={d.preview} alt={"Selected parcel "+(i+1)} style={{width:"100%",height:120,objectFit:"contain",margin:"6px 0",background:"#f1f5f9"}}/>
          <label style={{fontSize:12}}>Actual kg<input type="number" min="0.01" step="0.01" value={d.weight} onChange={e=>update(d.id,{weight:e.target.value})} disabled={busy} style={field}/></label>
          {isMixed&&<label style={{fontSize:12}}>Original merchant code<input style={field} value={d.merchant} onChange={e=>update(d.id,{merchant:e.target.value.toUpperCase()})} disabled={busy}/></label>}
          <p style={{fontSize:12,overflowWrap:"anywhere"}}>{d.status}</p>
          {!d.way&&<button type="button" style={button} disabled={busy} onClick={()=>dropDraft(d.id)}>Remove selection</button>}
        </div>)}
      </div>
      <button type="button" disabled={busy||!snapshot} style={primary} onClick={()=>void uploadAll()}>{busy?"Processing…":"Approve & upload "+drafts.length+" photos"}</button>
    </>}
    <div style={{marginTop:12,display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(155px,1fr))",gap:8}}>
      {snapshot?.rows.map(row=><div key={row.capture_id} style={panel}>
        <small>Serial {row.working_serial} · slot {row.parcel_sequence}</small>
        <div style={{fontWeight:800,overflowWrap:"anywhere"}}>{row.delivery_way_id}</div>
        {row.proof_url&&<img src={row.proof_url} alt={"Saved "+row.delivery_way_id} loading="lazy" style={{width:"100%",height:115,objectFit:"contain",background:"#f1f5f9"}}/>}
        <p style={{fontSize:12}}>{row.state.replace(/_/g," ")}{row.weight_kg!=null?" · "+row.weight_kg+" kg":""}</p>
        {row.state==="RESERVED"&&<small>Re-select the original image to resume this ID.</small>}
        {row.owned&&row.state!=="REMOVAL_REQUESTED"&&<button type="button" disabled={busy||drafts.length>0} style={button} onClick={()=>setRequest({capture:row.capture_id,retained:"",reason:""})}>Request duplicate removal</button>}
        {row.state==="REMOVAL_REQUESTED"&&<>
          <p style={{fontSize:12}}>{row.removal_reason}</p>
          {(row.owned||snapshot?.access==="DATA_ENTRY")&&<div style={{display:"flex",gap:5,flexWrap:"wrap"}}>
            <button type="button" disabled={busy} style={primary} onClick={()=>{if(window.confirm("Void only this duplicate capture? Its audit record will remain."))void mutate("CONFIRM_REMOVAL",{capture_id:row.capture_id});}}>Confirm removal</button>
            <button type="button" disabled={busy} style={button} onClick={()=>void mutate("REJECT_REMOVAL",{capture_id:row.capture_id})}>Reject</button>
          </div>}
        </>}
      </div>)}
    </div>
    {request&&<div style={{...panel,marginTop:10,borderColor:"#d97706"}}>
      <strong>Official duplicate-removal request</strong>
      <p style={{fontSize:12}}>Select the genuine photo that belongs to this same physical parcel. Registered or printed Ways cannot be removed here.</p>
      <label>Retain<select style={field} value={request.retained} onChange={e=>setRequest({...request,retained:e.target.value})}><option value="">Select genuine photo</option>{snapshot?.rows.filter(r=>r.capture_id!==request.capture&&r.state==="UPLOADED").map(r=><option key={r.capture_id} value={r.capture_id}>{r.delivery_way_id}</option>)}</select></label>
      <label>Reason<textarea style={field} value={request.reason} onChange={e=>setRequest({...request,reason:e.target.value})}/></label>
      <button type="button" disabled={busy||!request.retained||request.reason.trim().length<5} style={primary} onClick={()=>void mutate("REQUEST_REMOVAL",{capture_id:request.capture,retained_capture_id:request.retained,reason:request.reason})}>Submit request</button>{" "}
      <button type="button" style={button} onClick={()=>setRequest(null)}>Cancel</button>
    </div>}
    {fieldTeam&&<div style={{display:"flex",gap:8,marginTop:12}}>
      {canFinalize&&<button type="button" style={primary} disabled={busy||!snapshot||drafts.length>0||snapshot.rows.some(r=>r.state!=="UPLOADED")} onClick={()=>void finalize()}>Submit pickup verification</button>}
      <button type="button" disabled={busy} style={button} onClick={onClose}>Close / resume later</button>
    </div>}
  </div>;
}
