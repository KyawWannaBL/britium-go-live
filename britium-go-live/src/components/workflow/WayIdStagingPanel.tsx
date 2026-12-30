import { forwardRef, useImperativeHandle, useRef, useState } from "react";
import WayIdGroupingConfirmation from "./WayIdGroupingConfirmation";
import { supabase } from "@/integrations/supabase/client";
import { commitReservedWays, validReservation, type ReservedWay as Reserved, type RetainedWay } from "./wayIdResume";

type Preview = { token: string; date: string; eligible_count: number; groups: { merchant_code: string; count: number }[]; reserved: Reserved[] };
export type WayIdStagingPanelHandle = { review: () => Promise<boolean> };
const api = supabase as any;


/** Authoritative date-wide review, reserve, and confirmed standard financial commits. */
export default forwardRef<WayIdStagingPanelHandle,{pickupDate:string; disabled?:boolean; onFinalized:()=>void; onBusyChange:(busy:boolean)=>void}>(
function WayIdStagingPanel({pickupDate,disabled,onFinalized,onBusyChange},ref) {
 const [preview,setPreview]=useState<Preview|null>(null);
 const [open,setOpen]=useState(false);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");
 const [message,setMessage]=useState("");
 const [retained,setRetained]=useState<RetainedWay[]>([]);
 const lock=useRef(false);
 function busyChange(value:boolean){lock.current=value;setBusy(value);onBusyChange(value);}
 async function getPreview() {
  const response=await api.rpc("be_wayid_grouping_preview_v1",{p_date:pickupDate});
  const data=response.data as Preview;
  if(response.error || !response.data?.ok || data.date!==pickupDate ||
   typeof data.token!=="string" || !Number.isInteger(data.eligible_count) ||
   data.eligible_count<0 || !Array.isArray(data.groups)||!Array.isArray(data.reserved)||
   data.groups.reduce((n,g)=>n+Number(g.count),0)!==data.eligible_count ||
   data.reserved.some(item=>!validReservation(item))) {
   throw new Error(response.error?.message||"Unable to verify pending registrations");
  }
  setPreview(data);
  return data;
 }
 // Called by Generate before any publication. False means wait for explicit
 // confirmation or reserved-row recovery. A failed check never permits printing.
 async function review():Promise<boolean> {
  if(lock.current||open)return false;
  busyChange(true);setError("");setMessage("");setRetained([]);
  try {
   const data=await getPreview();
   if(data.reserved.length){setMessage("Finish previously reserved Ways before allocating another group. Their assigned IDs remain unchanged.");return false;}
   if(data.eligible_count>0){setOpen(true);return false;}
   setMessage("No pending registrations for this pickup date.");
   return true;
  }catch(e){setError(e instanceof Error?e.message:String(e));return false;}
  finally {busyChange(false);}
 }
 useImperativeHandle(ref,()=>({review}));
 async function commitRows(items: Reserved[]) {
  const result=await commitReservedWays(items,
   id=>api.rpc("be_wayid_grouping_commit_v1",{p_id:id}),
   (confirmed,retainedCount,processed)=>setMessage(processed+"/"+items.length+" checked · "+confirmed+" confirmed · "+retainedCount+" retained."));
  setRetained(result.retained);
  if(result.stopped) {
   throw new Error(result.confirmed+" confirmations; stopped at "+result.stopped.way_id+". Refresh before retrying. "+result.stopped.reason);
  }
  const refreshed=await getPreview();
  if(result.retained.length) {
   setMessage(result.confirmed+" confirmed; "+result.retained.length+" require correction. Their assigned Way IDs are retained. Ask the original encoder to correct the listed rows and select Resume again. "+refreshed.reserved.length+" still reserved in your scope.");
  } else {
   setMessage(result.confirmed+" finalized. Refresh the current pickup and generate only the completed waybills. "+refreshed.reserved.length+" still reserved in your scope.");
  }
 }
 async function choose(choice:"ARRANGE"|"KEEP") {
  if(lock.current||!preview)return;
  busyChange(true);setError("");setMessage("");setRetained([]);
  try {
   const response=await api.rpc("be_wayid_grouping_reserve_v1",{p_date:pickupDate,p_arrange:choice==="ARRANGE",p_expected_token:preview.token});
   if(response.error||!response.data?.ok||!Array.isArray(response.data.reserved)||
      response.data.count!==preview.eligible_count||response.data.reserved.length!==preview.eligible_count||
      response.data.reserved.some((item:Reserved)=>!validReservation(item)))throw new Error(response.error?.message||"Way ID reservation was not confirmed. Refresh and reconfirm.");
   setOpen(false);
   await commitRows(response.data.reserved);
  }catch(e){setOpen(false);setError(e instanceof Error?e.message:String(e));await getPreview().catch(()=>{});}
  finally {busyChange(false);onFinalized();}
 }
 async function resume() {
  if(lock.current)return;
  busyChange(true);setError("");setMessage("");setRetained([]);
  try {const data=await getPreview();await commitRows(data.reserved);}
  catch(e){setError(e instanceof Error?e.message:String(e));await getPreview().catch(()=>{});}
  finally {busyChange(false);onFinalized();}
 }
 return <section className="rounded-xl border border-cyan-500/50 p-3 space-y-2" aria-label="Pre-receiving Way ID finalization">
  <h3 className="font-bold">Finalize Way IDs before warehouse receiving</h3>
  <p className="text-sm">Pickup date: {pickupDate}. Includes staged registrations across all merchants and encoders in your authorized scope. Previously issued IDs are never renumbered. Save entry first, then finalize before printing or warehouse receiving.</p>
  {preview&&<div className="text-sm">Pending: {preview.eligible_count} · Reserved, awaiting confirmation: {preview.reserved.length}
    <ul>{preview.groups.map(g=><li key={g.merchant_code}>{g.merchant_code}: {g.count}</li>)}</ul></div>}
  <div className="flex gap-2 flex-wrap">
   <button type="button" disabled={busy||disabled||open} onClick={()=>void review()} className="rounded bg-cyan-600 px-3 py-2 font-semibold disabled:opacity-50">Review and finalize</button>
   {!!preview?.reserved.length&&<button type="button" disabled={busy||disabled||open} onClick={()=>void resume()} className="rounded border border-amber-300 px-3 py-2 disabled:opacity-50">Resume reserved Ways</button>}
  </div>
  {message&&<p role="status">{message}</p>}
  {error&&<p role="alert" className="text-rose-300">{error}</p>}
  {!!retained.length&&<div role="status" className="rounded border border-amber-400/60 p-2 text-sm text-amber-200">
   <p>Retained Ways — correction required / ပြင်ဆင်ရန် လိုအပ်သော Way များ:</p>
   <ul className="max-h-48 overflow-y-auto">{retained.map(item=><li key={item.way_id}>{item.way_id}: {item.code}</li>)}</ul>
  </div>}
  <WayIdGroupingConfirmation open={open} busy={busy} eligibleCount={preview?.eligible_count||0} groups={preview?.groups} onChoose={choice=>void choose(choice)} onCancel={()=>setOpen(false)}/>
 </section>
});
