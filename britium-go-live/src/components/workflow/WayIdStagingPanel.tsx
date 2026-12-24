import { useRef, useState } from "react";
import WayIdGroupingConfirmation from "./WayIdGroupingConfirmation";
import { supabase } from "@/integrations/supabase/client";

type Reserved = { id: string; merchant_code: string; way_id: string };
type Preview = { token: string; eligible_count: number; groups: { merchant_code: string; count: number }[]; reserved: Reserved[] };
const api = supabase as any;

/** Draft UI adapter. Mount only after production-parity UAT and feature cutover. */
export default function WayIdStagingPanel({pickupDate, onFinalized}: {pickupDate: string; onFinalized: () => void}) {
 const [preview,setPreview]=useState<Preview|null>(null);
 const [open,setOpen]=useState(false);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");
 const [message,setMessage]=useState("");
 const lock=useRef(false);
 async function getPreview() {
  const response=await api.rpc("be_wayid_grouping_preview_v1",{p_date:pickupDate});
  if(response.error || !response.data?.ok) throw new Error(response.error?.message||"Unable to load pending registrations");
  const data=response.data as Preview;
  setPreview(data);
  return data;
 }
 async function begin() {
  if(lock.current)return;
  lock.current=true;setBusy(true);setError("");setMessage("");
  try {
   const data=await getPreview();
   if(data.eligible_count>0)setOpen(true);
   else if(data.reserved.length===0)setMessage("No pending registrations for this pickup date.");
  } catch(e){setError(e instanceof Error?e.message:String(e));}
  finally {lock.current=false;setBusy(false);}
 }
 async function commitRows(items: Reserved[]) {
  let completed=0;
  for(const item of items) {
   const response=await api.rpc("be_wayid_grouping_commit_v1",{p_id:item.id});
   if(response.error||!response.data?.ok||!response.data?.persisted) {
    throw new Error(completed+" confirmed. Reservation "+item.way_id+" is retained. Refresh and retry; "+(response.error?.message||"Save was not confirmed"));
   }
   completed++;
   setMessage(completed+"/"+items.length+" registrations confirmed.");
  }
  await getPreview();
  onFinalized();
 }
 async function choose(choice:"ARRANGE"|"KEEP") {
  if(lock.current||!preview)return;
  lock.current=true;setBusy(true);setError("");setMessage("");
  try {
   const response=await api.rpc("be_wayid_grouping_reserve_v1",{p_date:pickupDate,p_arrange:choice==="ARRANGE",p_expected_token:preview.token});
   if(response.error||!response.data?.ok)throw new Error(response.error?.message||"Way ID reservation failed");
   setOpen(false);
   await commitRows(response.data.reserved||[]);
  } catch(e){setOpen(false);setError(e instanceof Error?e.message:String(e));await getPreview().catch(()=>{});}
  finally {lock.current=false;setBusy(false);}
 }
 async function resume() {
  if(lock.current)return;
  lock.current=true;setBusy(true);setError("");setMessage("");
  try {const data=await getPreview();await commitRows(data.reserved);}
  catch(e){setError(e instanceof Error?e.message:String(e));await getPreview().catch(()=>{});}
  finally {lock.current=false;setBusy(false);}
 }
 return <section className="rounded-xl border border-cyan-500/50 p-3 space-y-2" aria-label="Pre-receiving Way ID finalization">
  <h3 className="font-bold">Finalize Way IDs before warehouse receiving</h3>
  <p className="text-sm">Pickup date: {pickupDate}. Only new staged registrations in your authorized scope are included. Issued IDs are not renumbered.</p>
  {preview&&<div className="text-sm">Pending: {preview.eligible_count} · Reserved, awaiting confirmation: {preview.reserved.length}
    <ul>{preview.groups.map(g=><li key={g.merchant_code}>{g.merchant_code}: {g.count}</li>)}</ul></div>}
  <div className="flex gap-2 flex-wrap">
   <button type="button" disabled={busy} onClick={()=>void begin()} className="rounded bg-cyan-600 px-3 py-2 font-semibold">Review and finalize</button>
   {!!preview?.reserved.length&&<button type="button" disabled={busy} onClick={()=>void resume()} className="rounded border border-amber-300 px-3 py-2">Resume reserved Ways</button>}
  </div>
  {message&&<p role="status">{message}</p>}
  {error&&<p role="alert" className="text-rose-300">{error}</p>}
  <WayIdGroupingConfirmation open={open} busy={busy} eligibleCount={preview?.eligible_count||0} protectedCount={0} onChoose={choice=>void choose(choice)} onCancel={()=>setOpen(false)}/>
 </section>
}
