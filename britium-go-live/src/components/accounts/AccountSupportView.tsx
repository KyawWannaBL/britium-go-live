import { useEffect, useRef, useState, type FormEvent } from "react";
import { requestSessionRpc } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";

type Option={target:string;label:string;code:string};
type Row=Record<string,unknown>;
type Snapshot=Row & {support_mode:string;retrieved_at:string;dashboard:Row;identity?:Row;shipments?:Row[];pickups?:Row[];pending?:Row[];settlements?:Row[];payments?:Row[];tickets?:Row[];jobs?:Row[];wallet?:Row};
const input="w-full min-w-0 min-h-12 rounded-xl border border-slate-600 bg-[#0b1528] px-3 py-2 text-slate-100";
const panel="rounded-xl border border-slate-700 bg-[#12213d] p-3";
const primary="min-h-12 w-full rounded-xl bg-amber-400 px-3 py-2 font-bold text-slate-950 disabled:opacity-50";
const value=(x:unknown)=>x==null||x===""?"—":typeof x==="number"?x.toLocaleString("en-MM"):String(x);
const time=(x:unknown)=>x?new Date(String(x)).toLocaleString("en-GB",{timeZone:"Asia/Yangon"}):"—";

export default function AccountSupportView(){
 const { session }=useAuth(); const {t}=useLanguage(); const token=session?.access_token||"";
 const [kind,setKind]=useState<"merchant"|"rider">("merchant");
 const [options,setOptions]=useState<Option[]>([]);
 const [target,setTarget]=useState(""); const [reason,setReason]=useState("");
 const [loading,setLoading]=useState(false); const [listing,setListing]=useState(false);
 const [error,setError]=useState(""); const [snapshot,setSnapshot]=useState<Snapshot>();
 const [active,setActive]=useState("overview"); const request=useRef<AbortController>();
 const listRequest=useRef<AbortController>();
 const clear=()=>{request.current?.abort();request.current=undefined;setSnapshot(undefined);setError("");setLoading(false);setActive("overview")};
 useEffect(()=>{
   request.current?.abort();listRequest.current?.abort();
   setOptions([]);setTarget("");setReason("");setSnapshot(undefined);setError("");setLoading(false);setActive("overview");
   if(!token)return;
   const controller=new AbortController();listRequest.current=controller;setListing(true);
   void requestSessionRpc<Option[]>(token,"be_account_support_view_v1",{p_action:"list",p_kind:kind,p_target:"",p_reason:""},controller.signal)
     .then(rows=>{if(!controller.signal.aborted)setOptions(rows)})
     .catch(e=>{if(!controller.signal.aborted)setError(e instanceof Error?e.message:String(e))})
     .finally(()=>{if(!controller.signal.aborted)setListing(false)});
   return()=>{controller.abort();request.current?.abort()};
 },[token,kind]);
 async function inspect(event?:FormEvent){
   event?.preventDefault(); if(!token||!target||reason.trim().length<8||loading)return;
   request.current?.abort();const controller=new AbortController();request.current=controller;
   setLoading(true);setSnapshot(undefined);setError("");setActive("overview");
   try{
     const next=await requestSessionRpc<Snapshot>(token,"be_account_support_view_v1",{p_action:"inspect",p_kind:kind,p_target:target,p_reason:reason.trim()},controller.signal);
     if(!controller.signal.aborted){
       if(next.support_mode!=="READ_ONLY")throw new Error("Unexpected support response");
       setSnapshot(next);
     }
   }catch(e){if(!controller.signal.aborted)setError(e instanceof Error?e.message:String(e))}
   finally{if(!controller.signal.aborted)setLoading(false)}
 }
 const chosen=options.find(o=>o.target===target);
 const groups=kind==="merchant"?[["overview","Overview"],["pickups","Pickups"],["shipments","Shipments"],["pending","Pending COD"],["settlements","Settlements"],["payments","Payments"],["tickets","Support tickets"]]:[["overview","Overview"],["jobs","Assigned jobs"]];
 const fields:Record<string,[string,string][]>={
   pickups:[["pickup_id","Pickup ID"],["pickup_date","Date"],["parcel_count","Parcels"],["status","Status"]],
   shipments:[["delivery_way_id","Way ID"],["recipient_name","Recipient"],["township","Township"],["provider","Provider"],["status","Status"],["rider_status","Rider status"],["provider_outcome","Provider outcome"],["cod_amount","COD (MMK)"],["updated_at","Updated"]],
   pending:[["delivery_way_id","Way ID"],["recipient_name","Recipient"],["settlement_state","Status"],["parcel_net","Net (MMK)"]],
   settlements:[["batch_number","Batch"],["status","Status"],["batch_net_payable","Payable (MMK)"],["paid_amount","Paid (MMK)"],["outstanding_amount","Outstanding (MMK)"]],
   payments:[["payment_reference","Reference"],["payment_method","Method"],["amount","Amount (MMK)"],["confirmed_at","Confirmed"]],
   tickets:[["ticket_id","Ticket"],["subject","Subject"],["status","Status"],["created_at","Created"]],
   jobs:[["display_way_id","Way ID"],["pickup_id","Pickup ID"],["job_kind","Job type"],["status","Status"],["merchant_name","Merchant"],["recipient_name","Recipient"],["township","Township"],["cod_amount","COD (MMK)"],["updated_at","Updated"]],
 };
 const metrics:Record<string,string>={total:"Total shipments",delivered:"Delivered",returned:"Returned",in_transit:"In transit",needs_review:"Needs review",delivered_today:"Delivered today",pending_settlement:"Pending settlement",jobs:"Assigned jobs",pickup_jobs:"Pickups",delivery_jobs:"Deliveries"};
 const label=(en:string)=>t(en,en);
 const rows=snapshot&&active!=="overview"&&Array.isArray(snapshot[active])?snapshot[active] as Row[]:[];
 return <section data-account-support-view className="my-3 min-w-0 space-y-3 rounded-2xl border border-amber-500/60 bg-[#0b1528] p-3 text-slate-100">
   <h2 className="text-lg font-bold text-amber-300">{t("Super Admin Support View","Super Admin အကူအညီ")}</h2>
   <p className="text-sm text-slate-300">{t("Read-only account inspection. Your own administrator identity is retained; every inspection is audited.","ဖတ်ရှုစစ်ဆေးရန်သာ ဖြစ်ပါသည်။ Super Admin အကောင့်အဖြစ် လုပ်ဆောင်မှုမှတ်တမ်း သိမ်းဆည်းပါမည်။")}</p>
   <div role="group" aria-label="Account type" className="grid grid-cols-2 gap-2">
     {(["merchant","rider"] as const).map(k=><button key={k} type="button" aria-pressed={kind===k} className={kind===k?primary:"min-h-12 rounded-xl border border-slate-600"} onClick={()=>{if(kind!==k){clear();setKind(k)}}}>{k==="merchant"?t("Merchant","ကုန်သည်"):t("Rider / Driver / Helper","Rider / Driver / Helper")}</button>)}
   </div>
   <form className="grid gap-3" onSubmit={inspect}>
     <label className="grid gap-1 text-sm">{t("Account","အကောင့်")}<select className={input} required value={target} disabled={listing} onChange={e=>{clear();setTarget(e.target.value);setReason("")}}>
       <option value="">{listing?t("Loading accounts…","အကောင့်များ ရယူနေသည်…"):t("Select account","အကောင့် ရွေးပါ")}</option>
       {options.map(o=><option key={o.target} value={o.target}>{o.code} · {o.label}</option>)}
     </select></label>
     <label className="grid gap-1 text-sm">{t("Support reason (required)","အကူအညီ အကြောင်းပြချက်")}<textarea rows={2} className={input} required minLength={8} maxLength={500} value={reason} onChange={e=>setReason(e.target.value)}/></label>
     <button type="submit" className={primary} disabled={!target||reason.trim().length<8||listing||loading}>{loading?t("Loading live records…","ရယူနေပါသည်…"):snapshot?t("Refresh live account","ပြန်လည်ရယူရန်"):t("Open read-only view","စစ်ဆေးရန် ဖွင့်ပါ")}</button>
   </form>
   {error&&<p role="alert" className="rounded-lg bg-rose-950 p-3 text-sm text-rose-200">{error}</p>}
   {snapshot&&<div className="space-y-3">
     <div className={panel}><p className="text-xs font-bold text-amber-300">{t("READ ONLY • SUPPORT SESSION","ဖတ်ရှုရန်သာ")}</p><h3 className="mt-1 break-words text-lg font-bold">{chosen?.label||value(snapshot.account_name||snapshot.identity?.display_name)}</h3><p className="text-xs text-slate-300">{chosen?.code} · {time(snapshot.retrieved_at)}</p></div>
     <nav aria-label="Support views" className="flex flex-wrap gap-2">{groups.map(([k,name])=><button type="button" key={k} aria-pressed={active===k} onClick={()=>setActive(k)} className={"min-h-11 rounded-lg border px-3 text-xs font-semibold "+(active===k?"border-amber-400 bg-amber-400 text-slate-950":"border-slate-600 text-slate-100")}>{label(name)}</button>)}</nav>
     {active==="overview"?<>
       <div className="grid grid-cols-2 gap-2">{Object.entries(snapshot.dashboard??{}).map(([key,num])=><div key={key} className={panel}><p className="text-xs text-slate-300">{label(metrics[key]||key)}</p><strong className="text-2xl tabular-nums">{value(num)}</strong></div>)}</div>
       {kind==="rider"&&snapshot.identity&&<dl className={panel}>{["worker_code","role","branch_code"].map(k=><div key={k} className="flex flex-wrap justify-between gap-1 text-sm"><dt className="text-slate-300">{k.replaceAll("_"," ")}</dt><dd>{value(snapshot.identity?.[k])}</dd></div>)}</dl>}
     </>:<><p className="text-xs text-slate-300">{rows.length} {t("recent records","လတ်တလော မှတ်တမ်း")}</p>{rows.map((row,index)=><article key={String(row.id||row.delivery_way_id||row.pickup_id||row.ticket_id||row.batch_number||index)} className={panel}><dl className="grid gap-2">{(fields[active]||[]).map(([key,name])=><div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] gap-2 text-sm" key={key}><dt className="text-slate-300">{label(name)}</dt><dd className="break-words text-right font-medium">{key.endsWith("_at")?time(row[key]):value(row[key])}</dd></div>)}</dl></article>)}{rows.length===0&&<p className="text-sm text-slate-300">{t("No records in this view.","မှတ်တမ်းမရှိပါ။")}</p>}</>}
   </div>}
 </section>;
}
