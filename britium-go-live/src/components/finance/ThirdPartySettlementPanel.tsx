import {useEffect,useRef,useState} from "react";
import * as XLSX from "xlsx";
import {supabase} from "@/integrations/supabase/client";

type Status="PENDING"|"CONFIRMED";
type Row={delivery_way_id:string;merchant_code:string|null;provider_code:string|null;outcome?:string;cs_revision:number|null;cs_evidence_ref?:string|null;handover_manifest_ref?:string|null;cost_ledger_provider?:string|null;pending_cost_mmk?:number|null;expected_cod_mmk:number|null;registered_cod_mmk?:number|null;additional_customer_delivery_fee_mmk?:number|null;previously_posted?:boolean;ready_for_finance?:boolean;manual_way_ids?:string[];received_cod_mmk?:number;cod_deduction_mmk?:number;delivery_reference?:string;settlement_reference?:string;deduction_note?:string;income_basis?:string;commission_mmk?:number|null;delivery_charge_mmk?:number|null;provider_share_mmk?:number|null;britium_income_mmk?:number|null;confirmed_at?:string};
type Provider={provider_code:string;display_name:string};
type Filters={search:string;from:string;to:string};
type Report={total:number;rows:Row[];providers?:Provider[];britium_income_mmk?:number};
type FormData={provider:string;deliveryRef:string;settlementRef:string;received:string;deduction:string;note:string;basis:string;commission:string;charge:string;share:string;reviewed:boolean};
const SIZE=50;
const blank={search:"",from:"",to:""};
const money=(v:unknown)=>v==null?"—":Number(v).toLocaleString("en-US",{maximumFractionDigits:2});
const moneyValue=(v:string)=>/^(?:\d+)(?:\.\d{1,2})?$/.test(v.trim())&&Number(v)<1e12?Number(v):null;
const cents=(v:number)=>Math.round(v*100);
const errorMessage=(e:unknown)=>e instanceof Error?e.message:String(e);
const canConfirm=(r:Row)=>r.ready_for_finance===true&&!r.previously_posted&&r.expected_cod_mmk!==null&&Number.isFinite(Number(r.expected_cod_mmk));
const yangonDate=(v?:string)=>v?new Date(v).toLocaleString("en-GB",{timeZone:"Asia/Yangon"}):"—";
const input="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-400";
const button="rounded-lg border border-slate-500 px-3 py-2 text-sm font-semibold hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40";
const primary="rounded-lg bg-sky-500 px-4 py-2 text-sm font-bold text-slate-950 hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-40";
const rpc=(name:string,args:Record<string,unknown>)=>(supabase as any).rpc(name,args);
async function getPage(status:Status,filters:Filters,offset:number):Promise<Report>{
 if(filters.from&&filters.to&&filters.from>filters.to)throw new Error("From date must not be after Through date.");
 const {data,error}=await rpc("be_finance_third_party_settlements_v1",{p_status:status,p_search:filters.search.trim()||null,p_from:filters.from||null,p_to:filters.to||null,p_offset:offset});
 if(error)throw new Error(error.message);
 if(!data||!Array.isArray(data.rows)||!Number.isSafeInteger(data.total)||data.total<0||data.rows.length>SIZE)throw new Error("Invalid settlement response. Refresh and try again.");
 return data as Report;
}
async function getAll(status:Status,filters:Filters){
 const first=await getPage(status,filters,0), rows=[...first.rows], seen=new Set(rows.map(r=>r.delivery_way_id));
 if(seen.size!==rows.length)throw new Error("Repeated Ways. Refresh and try again.");
 while(rows.length<first.total){
  const next=await getPage(status,filters,rows.length);
  if(next.total!==first.total||!next.rows.length||rows.length+next.rows.length>first.total)throw new Error("The report changed during export. Please refresh and retry.");
  for(const r of next.rows){if(!r.delivery_way_id||seen.has(r.delivery_way_id))throw new Error("Repeated Way during export. Refresh and retry.");seen.add(r.delivery_way_id);rows.push(r);}
 }
 if(rows.length!==first.total)throw new Error("Incomplete report. Refresh and retry.");
 return {...first,rows};
}
function exportRows(status:Status,rows:Row[]){
 return rows.map(r=>({
  "Way ID":r.delivery_way_id,"Manual Way IDs":r.manual_way_ids?.join(", ")||"","Merchant":r.merchant_code||"","Provider":r.provider_code||"",
  "Expected COD (MMK)":r.expected_cod_mmk??"",
  ...(status==="PENDING"?{"CS outcome":r.outcome||"","Registered COD (MMK)":r.registered_cod_mmk??"","Additional delivery fee (MMK)":r.additional_customer_delivery_fee_mmk??"","Pending provider cost (MMK)":r.pending_cost_mmk??"","CS evidence":r.cs_evidence_ref||"","Manifest reference":r.handover_manifest_ref||"","Finance status":r.previously_posted?"Previously posted":canConfirm(r)?"Ready for review":"Follow-up required"}:{"Received COD (MMK)":r.received_cod_mmk??"","COD deduction (MMK)":r.cod_deduction_mmk??"","Delivery reference":r.delivery_reference||"","Settlement reference":r.settlement_reference||"","Deduction / explanation":r.deduction_note||"","Income basis":r.income_basis||"","Commission (MMK)":r.commission_mmk??"","Delivery charge (MMK)":r.delivery_charge_mmk??"","Provider share (MMK)":r.provider_share_mmk??"","Britium income (MMK)":r.britium_income_mmk??"","Confirmed (Yangon)":yangonDate(r.confirmed_at)})
 }));
}
function makePayload(row:Row,f:FormData,providers:Provider[]){
 if(!canConfirm(row))throw new Error("This Way requires follow-up before confirmation.");
 if(!providers.some(p=>p.provider_code===f.provider))throw new Error("Select an active provider.");
 if(row.outcome==="DELIVERED"&&row.provider_code&&f.provider!==row.provider_code)throw new Error("Provider must match the CS delivery confirmation.");
 const references=[f.deliveryRef.trim(),f.settlementRef.trim()];
 if(references.some(v=>v.length<3||v.length>500))throw new Error("Enter delivery and settlement references (3–500 characters).");
 const note=f.note.trim();if(note.length>1000)throw new Error("Explanation is too long.");
 const received=moneyValue(f.received),deduction=moneyValue(f.deduction);
 if(received===null||deduction===null||cents(received)+cents(deduction)!==cents(Number(row.expected_cod_mmk)))throw new Error("Received COD plus documented deduction must equal expected COD.");
 if(deduction>0&&note.length<8)throw new Error("Explain the documented deduction in at least 8 characters.");
 let commission:number|null=null, charge:number|null=null,share:number|null=null;
 if(f.basis==="COMMISSION"){
  commission=moneyValue(f.commission);if(commission===null)throw new Error("Enter the verified commission.");
 }else if(f.basis==="DELIVERY_SHARE"){
  charge=moneyValue(f.charge);share=moneyValue(f.share);
  if(charge===null||share===null)throw new Error("Enter verified delivery charge and provider share.");
  if(share>charge&&(f.provider!=="DK DELIVERY"||row.provider_code!=="DK DELIVERY"||note.length<8))throw new Error("Provider share exceeds delivery charge. Only a documented DK loss is allowed.");
 }else if(f.basis==="PROVIDER_COST"){
  charge=0;share=moneyValue(f.share);
  if(cents(Number(row.expected_cod_mmk))!==0||received!==0||deduction!==0||share===null||share<=0||note.length<8)throw new Error("Provider-only cost requires zero COD, a positive cost and an explanation.");
 }else throw new Error("Choose an income basis.");
 if(!f.reviewed)throw new Error("Confirm you reviewed the original statement and actual receipt.");
 return {p_way_id:row.delivery_way_id,p_cs_revision:row.cs_revision??0,p_expected_cod_mmk:Number(row.expected_cod_mmk),p_provider_code:f.provider,p_delivery_reference:references[0],p_settlement_reference:references[1],p_received_cod_mmk:received,p_cod_deduction_mmk:deduction,p_deduction_note:note,p_income_basis:f.basis,p_commission_mmk:commission,p_delivery_charge_mmk:charge,p_provider_share_mmk:share};
}
export default function ThirdPartySettlementPanel({language="en"}:{language?:"en"|"my"}){
 const t=(en:string,my:string)=>language==="my"?my:en;
 const [status,setStatus]=useState<Status>("PENDING"),[draft,setDraft]=useState<Filters>(blank),[filters,setFilters]=useState<Filters>(blank),[offset,setOffset]=useState(0),[refresh,setRefresh]=useState(0);
 const [report,setReport]=useState<Report|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const [selected,setSelected]=useState<Row|null>(null),[form,setForm]=useState<FormData|null>(null),[saving,setSaving]=useState(false),[exporting,setExporting]=useState(false),[formError,setFormError]=useState("");
 const busy=useRef(false), request=useRef(0), detail=useRef<HTMLDivElement>(null);
 useEffect(()=>{
  const id=++request.current;setLoading(true);setReport(null);setError("");
  getPage(status,filters,offset).then(result=>{if(id!==request.current)return;if(offset>0&&offset>=result.total){setOffset(Math.max(0,Math.floor((result.total-1)/SIZE)*SIZE));return;}setReport(result);}).catch(e=>{if(id===request.current)setError(errorMessage(e));}).finally(()=>{if(id===request.current)setLoading(false);});
  return()=>{request.current++;};
 },[status,filters,offset,refresh]);
 const close=()=>{setSelected(null);setForm(null);setFormError("");};
 const changeStatus=(s:Status)=>{if(s===status)return;close();setNotice("");setReport(null);setLoading(true);setStatus(s);setOffset(0);};
 const apply=(f:Filters)=>{close();setNotice("");setReport(null);setLoading(true);setFilters({...f});setOffset(0);};
 const open=(r:Row)=>{
  setSelected(r);setFormError("");setForm(status==="PENDING"&&canConfirm(r)?{provider:r.provider_code||"",deliveryRef:r.cs_evidence_ref||r.handover_manifest_ref||"",settlementRef:"",received:"",deduction:"0",note:"",basis:"",commission:"",charge:"",share:"",reviewed:false}:null);
  requestAnimationFrame(()=>detail.current?.scrollIntoView({block:"nearest",behavior:"smooth"}));
 };
 const field=(key:keyof FormData,value:string|boolean)=>setForm(f=>f?{...f,[key]:value,reviewed:key==="reviewed"?Boolean(value):false}:null);
 const doConfirm=async()=>{
  if(!selected||!form||!report||busy.current)return;
  setFormError("");let payload:ReturnType<typeof makePayload>;
  try{payload=makePayload(selected,form,report.providers||[]);}catch(e){setFormError(errorMessage(e));return;}
  const question=t("Confirm and record this actual third-party settlement for ","အမှန်တကယ် ငွေရှင်းစာရင်း အတည်ပြုမည် — ")+selected.delivery_way_id+"?";
  if(!window.confirm(question))return;
  busy.current=true;setSaving(true);
  try{
   const {data,error}=await rpc("be_finance_confirm_third_party_way_v1",payload);
   if(error)throw new Error(error.message);
   if(!data||data.delivery_way_id!==selected.delivery_way_id)throw new Error("Unexpected confirmation response. Refresh before trying again.");
   window.dispatchEvent(new Event("britium-finance-control-changed"));setNotice(t("Settlement confirmed: ","ငွေရှင်း အတည်ပြုပြီး — ")+selected.delivery_way_id);close();setReport(null);setLoading(true);setOffset(0);setRefresh(n=>n+1);
  }catch(e){setFormError(errorMessage(e));}finally{busy.current=false;setSaving(false);}
 };
 const exportReport=async(kind:"excel"|"print")=>{
  if(exporting||loading||!report)return;
  const popup=kind==="print"?window.open("","_blank"):null;
  if(kind==="print"&&!popup){setNotice("Allow pop-ups to print the report.");return;}
  if(popup){popup.opener=null;popup.document.title="Loading settlement report";popup.document.body.textContent="Loading full filtered report…";}
  setExporting(true);setNotice("");
  try{
   const all=await getAll(status,filters),rows=exportRows(status,all.rows);
   if(kind==="excel"){
    const wb=XLSX.utils.book_new();const ws=XLSX.utils.json_to_sheet(rows);
    XLSX.utils.book_append_sheet(wb,ws,status);XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet([["Third-party settlement",status],["From",filters.from||"All"],["Through",filters.to||"All"],["Search",filters.search||"All"],["Total Ways",all.total],...(status==="CONFIRMED"?[["Confirmed Britium income (MMK)",all.britium_income_mmk??0]]:[])]),"Summary");XLSX.writeFile(wb,"Britium_Third_Party_"+status+".xlsx");
   }else if(popup){
    const doc=popup.document;doc.title="Third-party Settlement – "+status;doc.body.replaceChildren();
    const style=doc.createElement("style");style.textContent="@page{size:A4 landscape;margin:10mm}body{font:10px Arial,sans-serif;color:#182637}h1{font-size:18px}table{border-collapse:collapse;width:100%;word-break:break-word}th,td{border:1px solid #bbc4cd;padding:4px;text-align:left}th{background:#e8eef3}thead{display:table-header-group}tr{break-inside:avoid}";doc.head.append(style);
    const h=doc.createElement("h1");h.textContent="Britium Express | Third-party Settlement – "+status;doc.body.append(h);
    const p=doc.createElement("p");p.textContent="Yangon dates: "+(filters.from||"All")+" through "+(filters.to||"All")+" | Search: "+(filters.search||"All")+" | Ways: "+all.total+(status==="CONFIRMED"?" | Confirmed Britium income: "+money(all.britium_income_mmk)+" MMK":"");doc.body.append(p);
    const table=doc.createElement("table"),head=table.createTHead().insertRow(),body=table.createTBody();
    const columns=rows.length?Object.keys(rows[0]):["Way ID"];
    columns.forEach(c=>{const th=doc.createElement("th");th.textContent=c;head.append(th);});
    rows.forEach(r=>{const tr=body.insertRow();Object.values(r).forEach(v=>{tr.insertCell().textContent=String(v??"");});});doc.body.append(table);popup.focus();popup.print();
   }
  }catch(e){popup?.close();setNotice(errorMessage(e));}finally{setExporting(false);}
 };
 const numberInput=(label:string,key:keyof FormData)=><label className="space-y-1 text-xs text-slate-300"><span>{label} (MMK)</span><input className={input} inputMode="decimal" value={String(form?.[key]??"")} onChange={e=>field(key,e.target.value)} disabled={saving}/></label>;
 const rowCount=report?.total??0, locked=saving||exporting;
 return <section className="space-y-4 rounded-2xl border border-slate-700 bg-[#10293e] p-3 md:p-5">
  <div className="flex flex-wrap items-center justify-between gap-3">
   <div><h2 className="text-lg font-bold text-white">{t("Third-party Settlement","ပြင်ပပို့ဆောင်သူ ငွေရှင်းစာရင်း")}</h2><p className="mt-1 text-xs text-slate-300">{t("Reconcile actual provider receipts and fees against original Ways.","မူရင်း Way များနှင့် ပြင်ပပို့ဆောင်သူထံမှ လက်ခံငွေ၊ ပို့ခတို့ကို တိုက်စစ်ပါ။")}</p></div>
   <div className="flex flex-wrap gap-2"><button className={button} disabled={locked||loading} onClick={()=>{close();setReport(null);setLoading(true);setRefresh(n=>n+1);}}>{t("Refresh","ပြန်ဖွင့်ရန်")}</button><button className={button} disabled={locked||loading||!report} onClick={()=>exportReport("excel")}>{exporting?t("Exporting…","ထုတ်ယူနေသည်…"):t("Excel – all results","Excel – စာရင်းအားလုံး")}</button><button className={button} disabled={locked||loading||!report} onClick={()=>exportReport("print")}>{t("Print / PDF","ပုံနှိပ် / PDF")}</button></div>
  </div>
  <div className="flex flex-wrap gap-2" role="group" aria-label="Settlement status">{(["PENDING","CONFIRMED"] as const).map(s=><button key={s} aria-pressed={status===s} className={status===s?primary:button} disabled={locked} onClick={()=>changeStatus(s)}>{s==="PENDING"?t("Pending","စောင့်ဆိုင်းဆဲ"):t("Confirmed","အတည်ပြုပြီး")}</button>)}</div>
  <form className="grid items-end gap-3 lg:grid-cols-[2fr_1fr_1fr_auto_auto]" onSubmit={e=>{e.preventDefault();apply(draft);}}>
   <label className="space-y-1 text-xs text-slate-300">{t("Way ID / merchant / provider","Way ID / ကုန်သည် / ပို့ဆောင်သူ")}<input className={input} value={draft.search} disabled={locked} onChange={e=>setDraft(d=>({...d,search:e.target.value}))} placeholder={t("Search…","ရှာရန်…")}/></label>
   <label className="space-y-1 text-xs text-slate-300">{t("From (Yangon)","မှ (မြန်မာရက်စွဲ)")}<input type="date" className={input} value={draft.from} disabled={locked} onChange={e=>setDraft(d=>({...d,from:e.target.value}))}/></label>
   <label className="space-y-1 text-xs text-slate-300">{t("Through (Yangon)","အထိ (မြန်မာရက်စွဲ)")}<input type="date" className={input} value={draft.to} disabled={locked} onChange={e=>setDraft(d=>({...d,to:e.target.value}))}/></label>
   <button type="submit" className={primary} disabled={locked}>{t("Search","ရှာရန်")}</button><button type="button" className={button} disabled={locked} onClick={()=>{setDraft(blank);apply(blank);}}>{t("Clear","ရှင်းရန်")}</button>
  </form>
  <p className="text-xs text-slate-300">{status==="PENDING"?t("Pending dates use CS update date. Leave dates blank to include Ways without CS confirmation.","စောင့်ဆိုင်းစာရင်းသည် CS ပြင်ဆင်ရက်ကို သုံးသည်။ CS မအတည်ပြုရသေးသည့် Way များပါဝင်စေရန် ရက်စွဲမရွေးပါနှင့်။"):t("Confirmed dates use Finance confirmation time, Myanmar time.","အတည်ပြုပြီးစာရင်းသည် Finance အတည်ပြုရက် (မြန်မာစံတော်ချိန်) ကို သုံးသည်။")}</p>
  {notice&&<p role="status" className="rounded-lg border border-sky-400/30 bg-sky-900/40 p-3 text-sm">{notice}</p>}
  {loading&&<p role="status" className="p-3 text-slate-300">{t("Loading settlements…","ငွေရှင်းစာရင်း ဖွင့်နေသည်…")}</p>}
  {error&&<p role="alert" className="rounded-lg border border-rose-400/40 bg-rose-950/50 p-3 text-sm text-rose-100">{error}</p>}
  {report&&!loading&&<>
   <div className="flex flex-wrap items-center gap-3 text-sm"><span className="rounded-lg bg-slate-900/60 px-3 py-2">{t("Matching Ways","ကိုက်ညီသော Way")} <strong>{rowCount.toLocaleString()}</strong></span>{status==="CONFIRMED"&&<span className="rounded-lg bg-slate-900/60 px-3 py-2">{t("Confirmed Britium income","Britium အတည်ပြုဝင်ငွေ")} <strong>{money(report.britium_income_mmk)} MMK</strong></span>}</div>
   <div className="overflow-x-auto rounded-lg border border-slate-600"><table className="w-full whitespace-nowrap text-left text-xs"><thead className="bg-[#071827] text-sky-100"><tr>{["Way ID","Merchant","Provider",status==="PENDING"?"CS outcome":"Confirmed (Yangon)","Expected COD",status==="PENDING"?"Pending cost":"Received COD",status==="PENDING"?"Finance status":"Britium income","Action"].map(v=><th key={v} className="p-3">{v}</th>)}</tr></thead><tbody>
    {report.rows.map(r=><tr key={r.delivery_way_id} className="border-t border-slate-600/60 hover:bg-white/5"><td className="p-3 font-semibold text-white">{r.delivery_way_id}{r.manual_way_ids?.length?<div className="text-[10px] font-normal text-slate-300">{r.manual_way_ids.join(", ")}</div>:null}</td><td className="p-3">{r.merchant_code||"—"}</td><td className="p-3">{r.provider_code||"—"}</td><td className="p-3">{status==="PENDING"?r.outcome:yangonDate(r.confirmed_at)}</td><td className="p-3 tabular-nums">{money(r.expected_cod_mmk)}</td><td className="p-3 tabular-nums">{money(status==="PENDING"?r.pending_cost_mmk:r.received_cod_mmk)}</td><td className="p-3">{status==="PENDING"?(r.previously_posted?t("Previously posted","စာရင်းသွင်းပြီး"):canConfirm(r)?t("Ready for review","စိစစ်ရန်"):t("Follow-up required","ဆက်လက်စစ်ဆေးရန်")):money(r.britium_income_mmk)}</td><td className="p-3"><button className={button} disabled={locked} onClick={()=>open(r)}>{status==="PENDING"&&canConfirm(r)?t("Review settlement","ငွေရှင်း စစ်ရန်"):t("Details","အသေးစိတ်")}</button></td></tr>)}
   </tbody></table>{!rowCount&&<p className="p-4 text-sm text-slate-300">{t("No settlements match these filters.","စစ်ထုတ်ချက်နှင့် ကိုက်ညီသော ငွေရှင်းစာရင်းမရှိပါ။")}</p>}</div>
   <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300"><span>{rowCount?offset+1:0}–{Math.min(offset+SIZE,rowCount)} / {rowCount} · MMK</span><div className="flex gap-2"><button className={button} disabled={locked||offset===0} onClick={()=>{close();setReport(null);setLoading(true);setOffset(n=>Math.max(0,n-SIZE));}}>{t("Previous","ယခင်")}</button><button className={button} disabled={locked||offset+SIZE>=rowCount} onClick={()=>{close();setReport(null);setLoading(true);setOffset(n=>n+SIZE);}}>{t("Next","နောက်")}</button></div></div>
  </>}
  {selected&&<div ref={detail} className="space-y-4 rounded-xl border border-sky-400/40 bg-[#071827] p-4">
   <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-bold text-white">{selected.delivery_way_id} · {t("Settlement details","ငွေရှင်း အသေးစိတ်")}</h3><button className={button} disabled={saving} onClick={close}>{t("Close","ပိတ်ရန်")}</button></div>
   <dl className="grid gap-3 text-xs sm:grid-cols-2 lg:grid-cols-3">{Object.entries(exportRows(status,[selected])[0]).filter(([k])=>k!=="Way ID").map(([k,v])=><div key={k} className="rounded-lg border border-slate-700 p-2"><dt className="text-slate-400">{k}</dt><dd className="mt-1 break-words text-sm font-semibold text-white">{v===""?"—":String(v)}</dd></div>)}</dl>
   {form?<form className="space-y-3 border-t border-slate-700 pt-4" onSubmit={e=>{e.preventDefault();void doConfirm();}}>
    <p className="text-sm text-amber-200">{t("Enter amounts from actual receipts and provider statements. Do not use a tariff as evidence of cash receipt. Posting is subject to server evidence and contract checks.","အမှန်တကယ်ပြေစာနှင့် ပြင်ပပို့ဆောင်သူစာရင်းမှ ငွေပမာဏကို ထည့်ပါ။ နှုန်းထားကို ငွေလက်ခံအထောက်အထားအဖြစ် မသုံးပါနှင့်။")}</p>
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
     <label className="space-y-1 text-xs text-slate-300">{t("Provider","ပို့ဆောင်သူ")}<select className={input} value={form.provider} disabled={saving||Boolean(selected.outcome==="DELIVERED"&&selected.provider_code)} onChange={e=>field("provider",e.target.value)}><option value="">Select provider</option>{(report?.providers||[]).map(p=><option key={p.provider_code} value={p.provider_code}>{p.display_name} ({p.provider_code})</option>)}</select></label>
     <label className="space-y-1 text-xs text-slate-300">{t("Delivery evidence reference","ပို့ဆောင်မှုအထောက်အထား")}<input className={input} value={form.deliveryRef} maxLength={500} disabled={saving} onChange={e=>field("deliveryRef",e.target.value)}/></label>
     <label className="space-y-1 text-xs text-slate-300">{t("Settlement / receipt reference","ငွေရှင်းပြေစာ အမှတ်")}<input className={input} value={form.settlementRef} maxLength={500} disabled={saving} onChange={e=>field("settlementRef",e.target.value)}/></label>
     {numberInput(t("Actual COD received","COD အမှန်တကယ်လက်ခံငွေ"),"received")}{numberInput(t("Documented COD deduction","COD နှုတ်ငွေ"),"deduction")}
     <label className="space-y-1 text-xs text-slate-300">{t("Income basis","ဝင်ငွေ အမျိုးအစား")}<select className={input} value={form.basis} disabled={saving} onChange={e=>field("basis",e.target.value)}><option value="">Select basis</option><option value="COMMISSION">Commission</option><option value="DELIVERY_SHARE">Delivery charge less provider share</option><option value="PROVIDER_COST">Provider-only cost</option></select></label>
     {form.basis==="COMMISSION"&&numberInput(t("Britium commission","Britium ကော်မရှင်"),"commission")}
     {form.basis==="DELIVERY_SHARE"&&numberInput(t("Delivery charge","ပို့ခ"),"charge")}
     {(form.basis==="DELIVERY_SHARE"||form.basis==="PROVIDER_COST")&&numberInput(t("Provider share / cost","ပြင်ပပို့ဆောင်သူ ဝေစု / ကုန်ကျစရိတ်"),"share")}
    </div>
    <label className="block space-y-1 text-xs text-slate-300">{t("Deduction / cost explanation (if applicable)","နှုတ်ငွေ / ကုန်ကျစရိတ် အကြောင်းပြချက်")}<textarea className={input} maxLength={1000} value={form.note} disabled={saving} onChange={e=>field("note",e.target.value)}/></label>
    <div className="flex flex-wrap gap-3 text-sm"><span>{t("Expected COD","မျှော်မှန်း COD")}: <strong>{money(selected.expected_cod_mmk)} MMK</strong></span><span>{t("Received + deduction","လက်ခံငွေ + နှုတ်ငွေ")}: <strong>{money(moneyValue(form.received)!==null&&moneyValue(form.deduction)!==null?Number(form.received)+Number(form.deduction):null)} MMK</strong></span></div>
    <label className="flex items-start gap-2 text-sm text-slate-200"><input type="checkbox" checked={form.reviewed} disabled={saving} onChange={e=>field("reviewed",e.target.checked)}/>{t("I checked the actual receipt, provider statement and amounts against this Way.","ဤ Way ၏ အမှန်တကယ်ပြေစာ၊ ပို့ဆောင်သူစာရင်းနှင့် ငွေပမာဏများကို စစ်ဆေးပြီးပါပြီ။")}</label>
    {formError&&<p role="alert" className="rounded-lg border border-rose-400/40 bg-rose-950/50 p-3 text-sm text-rose-100">{formError}</p>}
    <button type="submit" className={primary} disabled={saving||!form.reviewed}>{saving?t("Confirming…","အတည်ပြုနေသည်…"):t("Confirm actual settlement","အမှန်တကယ် ငွေရှင်းအတည်ပြုရန်")}</button>
   </form>:status==="PENDING"?<p className="text-sm text-amber-200">{t("This Way is not eligible for a new confirmation. Resolve the evidence, merchant or COD issue in the source workflow.","ဤ Way ကို အသစ် အတည်မပြုနိုင်ပါ။ အထောက်အထား၊ ကုန်သည်၊ COD ပြဿနာများကို မူရင်းလုပ်ငန်းတွင် ဖြေရှင်းပါ။")}</p>:null}
  </div>}
 </section>;
}
