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
type Reason={key:string;en:string;my:string};
const commonReasons:Reason[]=[
 {key:"login",en:"Login, account activation or access",my:"အကောင့်ဝင်ရောက်မှု / အတည်ပြုမှု"},
 {key:"sync",en:"Account linking or missing / unsynchronized data",my:"အကောင့်ချိတ်ဆက်မှု / အချက်အလက်မပြည့်စုံမှု"},
 {key:"wayid",en:"Incorrect or duplicate Way ID / parcel record",my:"Way ID မှားယွင်းမှု / ထပ်နေသော ပါဆယ်"},
 {key:"technical",en:"App, network or technical issue",my:"အက်ပ် / ကွန်ရက် / နည်းပညာပြဿနာ"},
];
const merchantReasons:Reason[]=[
 {key:"pickup",en:"Pickup request or collection status",my:"ပစ္စည်းလာယူရန် တောင်းဆိုမှု / အခြေအနေ"},
 {key:"tracking",en:"Shipment tracking or delivery status",my:"ပါဆယ်ခြေရာခံမှု / ပို့ဆောင်မှုအခြေအနေ"},
 {key:"return",en:"Failed delivery, return or rescheduling",my:"ပို့ဆောင်မှုမအောင်မြင်ခြင်း / ပြန်အပ်ခြင်း / ရက်ရွှေ့ခြင်း"},
 {key:"cod",en:"COD collection or reconciliation discrepancy",my:"COD ကောက်ခံမှု / စာရင်းတိုက်ဆိုင်မှု"},
 {key:"settlement",en:"Merchant settlement or payment discrepancy",my:"ကုန်သည်ငွေရှင်းမှု / ငွေပေးချေမှု"},
 {key:"tariff",en:"Delivery tariff, surcharge or billing inquiry",my:"ပို့ဆောင်ခ / အပိုဆောင်းခ / ငွေတောင်းခံမှု"},
 {key:"report",en:"Shipment report, statement or missing records",my:"ပါဆယ်အစီရင်ခံစာ / စာရင်းရှင်းတမ်း"},
 {key:"profile",en:"Merchant profile or contact information",my:"ကုန်သည်အချက်အလက် / ဆက်သွယ်ရန်အချက်အလက်"},
];
const fieldReasons:Reason[]=[
 {key:"approval",en:"Enterprise approval or workforce mapping",my:"လုပ်ငန်းခွင့်ပြုချက် / ဝန်ထမ်းချိတ်ဆက်မှု"},
 {key:"assignment",en:"Missing or incorrect assigned jobs",my:"တာဝန်ပေးမှု မတွေ့ခြင်း / မှားယွင်းခြင်း"},
 {key:"photo",en:"Pickup, parcel photo or duplicate upload issue",my:"ပစ္စည်းလာယူမှု / ဓာတ်ပုံ / ထပ်တင်မှု"},
 {key:"route",en:"Wayplan, dispatch scan or navigation issue",my:"Wayplan / Dispatch Scan / လမ်းညွှန်မှု"},
 {key:"proof",en:"Delivery proof or delivery status issue",my:"ပို့ဆောင်မှုအထောက်အထား / အခြေအနေ"},
 {key:"return",en:"Failed delivery, return or rescheduling",my:"ပို့ဆောင်မှုမအောင်မြင်ခြင်း / ပြန်အပ်ခြင်း / ရက်ရွှေ့ခြင်း"},
 {key:"cod",en:"Rider COD collection or remittance discrepancy",my:"Rider COD ကောက်ခံမှု / ငွေလွှဲမှု"},
];
const otherReason:Reason={key:"other",en:"Other support reason",my:"အခြားအကူအညီ အကြောင်းပြချက်"};

export default function AccountSupportView(){
 const { session }=useAuth(); const {t}=useLanguage(); const token=session?.access_token||"";
 const [kind,setKind]=useState<"merchant"|"rider">("merchant");
 const [options,setOptions]=useState<Option[]>([]);
 const [target,setTarget]=useState(""); const [reasonKey,setReasonKey]=useState(""); const [details,setDetails]=useState("");
 const [query,setQuery]=useState(""); const [listRevision,setListRevision]=useState(0); const [listError,setListError]=useState("");
 const reasons=[...commonReasons,...(kind==="merchant"?merchantReasons:fieldReasons),otherReason];
 const selectedReason=reasons.find(item=>item.key===reasonKey);
 const reason=selectedReason?selectedReason.en+(details.trim()?" — "+details.trim():""):"";
 const validReason=!!selectedReason&&(reasonKey!=="other"||details.trim().length>=8)&&reason.length<=500;
 const filteredOptions=options.filter(o=>o.target===target||`${o.code} ${o.label}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
 const [loading,setLoading]=useState(false); const [listing,setListing]=useState(false);
 const [error,setError]=useState(""); const [snapshot,setSnapshot]=useState<Snapshot>();
 const [active,setActive]=useState("overview"); const request=useRef<AbortController>();
 const listRequest=useRef<AbortController>();
 const clear=()=>{request.current?.abort();request.current=undefined;setSnapshot(undefined);setError("");setLoading(false);setActive("overview")};
 useEffect(()=>{
   request.current?.abort();listRequest.current?.abort();
   setOptions([]);setTarget("");setReasonKey("");setDetails("");setQuery("");setListError("");setSnapshot(undefined);setError("");setLoading(false);setActive("overview");
   if(!token){setListing(false);return;}
   const controller=new AbortController();listRequest.current=controller;setListing(true);
   void requestSessionRpc<Option[]>(token,"be_account_support_view_v1",{p_action:"list",p_kind:kind,p_target:"",p_reason:""},controller.signal)
     .then(rows=>{if(!controller.signal.aborted){if(!Array.isArray(rows))throw new Error("Invalid account list");setOptions(rows)}})
     .catch(e=>{if(!controller.signal.aborted)setListError(e instanceof Error?e.message:String(e))})
     .finally(()=>{if(!controller.signal.aborted)setListing(false)});
   return()=>{controller.abort();request.current?.abort()};
 },[token,kind,listRevision]);
 async function inspect(event?:FormEvent){
   event?.preventDefault(); if(!token||!target||!options.some(o=>o.target===target)||!validReason||listing||loading||listError)return;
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
     <div className="flex flex-wrap items-center justify-between gap-2">
       <p className="text-xs text-slate-300" role="status">{listing?t("Loading live accounts…","အကောင့်များ ရယူနေသည်…"):listError?t("Account list unavailable","အကောင့်စာရင်း ရယူ၍မရပါ"):options.length+" "+t("live accounts available","အကောင့်ရရှိနိုင်သည်")}</p>
       <button type="button" disabled={listing} className="min-h-11 rounded-lg border border-slate-600 px-3 text-xs font-semibold disabled:opacity-50" onClick={()=>{clear();setListRevision(v=>v+1)}}>{t("Refresh accounts","အကောင့်စာရင်း ပြန်ယူရန်")}</button>
     </div>
     {listError&&<p role="alert" className="rounded-lg bg-rose-950 p-3 text-sm text-rose-200">{listError}</p>}
     {options.length>0&&<label className="grid gap-1 text-sm">{t("Search account by name or code","အမည် / ကုဒ်ဖြင့် ရှာရန်")}<input type="search" className={input} value={query} onChange={e=>setQuery(e.target.value)} /></label>}
     <label className="grid gap-1 text-sm">{t("Account","အကောင့်")}<select aria-label={t("Account","အကောင့်")} className={input} required value={target} disabled={listing||!!listError||options.length===0} onChange={e=>{clear();setTarget(e.target.value);setReasonKey("");setDetails("")}}>
       <option value="">{listing?t("Loading accounts…","အကောင့်များ ရယူနေသည်…"):listError?t("Unable to load accounts","အကောင့်များ ရယူ၍မရပါ"):t("Select account","အကောင့် ရွေးပါ")}</option>
       {filteredOptions.map(o=><option key={o.target} value={o.target}>{o.code} · {o.label}</option>)}
     </select></label>
     {!listing&&!listError&&filteredOptions.length===0&&<p className="text-xs text-slate-300">{query?t("No accounts match your search.","ရှာဖွေမှုနှင့် ကိုက်ညီသောအကောင့် မရှိပါ။"):t("No active accounts found. Try Refresh accounts.","အသုံးပြုနိုင်သော အကောင့်မတွေ့ပါ။ ပြန်လည်ရယူပါ။")}</p>}
     <label className="grid gap-1 text-sm">{t("Support reason (required)","အကူအညီ အကြောင်းပြချက်")}<select aria-label={t("Support reason (required)","အကူအညီ အကြောင်းပြချက်")} className={input} required value={reasonKey} onChange={e=>{clear();setReasonKey(e.target.value);setDetails("")}}>
       <option value="">{t("Select support reason","အကြောင်းပြချက် ရွေးပါ")}</option>
       {reasons.map(item=><option key={item.key} value={item.key}>{t(item.en,item.my)}</option>)}
     </select></label>
     {reasonKey&&<label className="grid gap-1 text-sm">{reasonKey==="other"?t("Details (required)","အသေးစိတ် (လိုအပ်သည်)"):t("Additional details (optional)","ထပ်ဆောင်းအသေးစိတ် (မလိုအပ်ပါ)")}<textarea rows={2} className={input} required={reasonKey==="other"} minLength={reasonKey==="other"?8:undefined} maxLength={400} value={details} onChange={e=>{if(snapshot||loading)clear();setDetails(e.target.value)}}/></label>}
     <button type="submit" className={primary} disabled={!target||!validReason||listing||loading||!!listError}>{loading?t("Loading live records…","ရယူနေပါသည်…"):snapshot?t("Refresh live account","ပြန်လည်ရယူရန်"):t("Open read-only view","စစ်ဆေးရန် ဖွင့်ပါ")}</button>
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
