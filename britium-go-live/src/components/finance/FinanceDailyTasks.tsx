import {useCallback,useEffect,useRef,useState} from "react";
import {AlertTriangle,CheckCircle2,ClipboardList,RefreshCw,ShieldCheck} from "lucide-react";
import DailyTrainingReadiness from "@/components/DailyTrainingReadiness";
import {supabase} from "@/integrations/supabase/client";
export type DailyTask={task_code:string;title_en:string;title_my:string;instructions_my:string;source_label:string;revision:number;stage:string;outcome:string|null;evidence_reference:string|null;remarks:string|null;created_at:string|null;can_verify:boolean;can_return?:boolean};
export type DailyStatus={ok:boolean;today:string;work_date:string;starts_on:string;business_day_start?:string;business_day_end?:string;business_timezone?:string;workday:boolean;optional:boolean;holiday:string|null;can_manage_holidays:boolean;due_time:string;block_mode:string;oldest_overdue:string|null;overdue_remaining:number;blocked:boolean;enforcement_mode?:"TRAINING"|"SCHEDULED"|"ACTIVE";enforcement_starts_on?:string|null;next_enforcement_date?:string|null;can_activate_enforcement?:boolean;enforcement_required?:boolean;can_submit:boolean;tasks:DailyTask[]};
const dailyGuideClass=" ring-2 ring-amber-300 ring-offset-2 ring-offset-slate-950 motion-safe:animate-pulse";
export function financeDailyNext(tasks: DailyTask[], canSubmit: boolean) {
 return tasks.find(task=>task.stage!=="VERIFIED"&&(
  (task.stage==="SUBMITTED"&&(task.can_verify||task.can_return))||
  (canSubmit&&(task.stage==="PENDING"||task.stage==="RETURNED"))
 ));
}
const api=supabase as any;
const errorText=(e:any)=>e?.message||String(e);
// Myanmar is UTC+06:30. Subtract one minute to use the 00:01 business cutoff.
export function millisecondsUntilNextFinanceDay(now=Date.now()){
 const dayMs=86400000,shifted=now+(390-1)*60000;
 return (Math.floor(shifted/dayMs)+1)*dayMs-shifted+250;
}
export type DailyNavigation={ok:true;blocked:boolean;enforcement_mode:"TRAINING"|"SCHEDULED"|"ACTIVE"};
export function useFinanceDailyControl(){
 const [status,setStatus]=useState<DailyStatus|null>(null),[error,setError]=useState(""),[navigation,setNavigation]=useState<DailyNavigation|null>(null);const seq=useRef(0);
 const refresh=useCallback(async()=>{const n=++seq.current;try{const {data,error:e}=await api.rpc("be_finance_daily_status_v1",{p_day:null});if(e||!data?.ok)throw e||new Error("Daily Finance status unavailable");if(n===seq.current){setStatus(data);setNavigation(null);setError("");}}catch(e){
  if(n!==seq.current)return;
  // Keep the prior view while this independent request is in flight.
  // Checklist permissions and the daily navigation gate are independent.
  try{const {data,error:navError}=await api.rpc("be_finance_daily_navigation_v1");if(navError||data?.ok!==true||typeof data.blocked!=="boolean"||!["TRAINING","SCHEDULED","ACTIVE"].includes(data.enforcement_mode))throw navError||new Error("Finance navigation status unavailable");if(n===seq.current){setStatus(null);setNavigation(data);setError(errorText(e));}}catch{if(n===seq.current){setStatus(null);setNavigation(null);setError(errorText(e));}}
 }},[]);
 useEffect(()=>{
  void refresh();const id=window.setInterval(()=>void refresh(),60000);
  let boundaryTimer:number;const scheduleBoundary=()=>{boundaryTimer=window.setTimeout(()=>{void refresh();scheduleBoundary();},millisecondsUntilNextFinanceDay());};
  scheduleBoundary();const focus=()=>{clearTimeout(boundaryTimer);scheduleBoundary();void refresh();};
  window.addEventListener("focus",focus);window.addEventListener("britium-finance-control-changed",focus);
  return()=>{seq.current++;clearInterval(id);clearTimeout(boundaryTimer);window.removeEventListener("focus",focus);window.removeEventListener("britium-finance-control-changed",focus);};
 },[refresh]);
 return {status,error,refresh,navigation};
}
const field="w-full rounded-lg border border-slate-500 bg-slate-950 p-2.5 text-sm text-white";
const button="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-500 px-3 py-2 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-40";
// Legacy clients retain be_finance_daily_add_holiday_v1 via the database wrapper.
type HolidayKind="GAZETTED"|"COMPANY_APPROVED";
type HolidayRow={holiday_date:string;holiday_kind:HolidayKind;label:string;source_reference:string;registered_by:string|null;created_at:string};
function nextCalendarYear(day:string){const d=new Date(day+"T00:00:00Z");d.setUTCDate(d.getUTCDate()+365);return d.toISOString().slice(0,10);}
function HolidayManager({today,language,onRegistered,busy}:{today:string;language:"en"|"my";onRegistered:()=>Promise<void>;busy:boolean}){
 const t=(en:string,my:string)=>language==="my"?my:en;
 const [date,setDate]=useState(today),[kind,setKind]=useState<HolidayKind>("COMPANY_APPROVED"),[label,setLabel]=useState(""),[source,setSource]=useState("");
 const [from,setFrom]=useState(today),[to,setTo]=useState(()=>nextCalendarYear(today)),[rows,setRows]=useState<HolidayRow[]>([]),[saving,setSaving]=useState(false),[loading,setLoading]=useState(false),[err,setErr]=useState(""),[notice,setNotice]=useState("");
 const seq=useRef(0);
 async function loadCalendar(start=from,end=to){const n=++seq.current;setLoading(true);setErr("");try{const r=await api.rpc("be_finance_daily_holiday_calendar_v3",{p_from:start,p_to:end});if(r.error||!r.data?.ok)throw r.error||new Error("Holiday calendar unavailable");if(n===seq.current)setRows(r.data.holidays||[]);}catch(e){if(n===seq.current){setRows([]);setErr(errorText(e));}}finally{if(n===seq.current)setLoading(false);}}
 useEffect(()=>{void loadCalendar(today,nextCalendarYear(today));return()=>{seq.current++;};},[today]);
 async function register(){
  if(busy||saving||!date||date<today||label.trim().length<3||source.trim().length<8)return;
  if(!window.confirm(t("Declare "+date+" as optional? Finance Lock will not require this date's checklist. Other overdue mandatory dates stay locked. This declaration is recorded permanently.","ရွေးထားသော "+date+" ရက်ကို ရုံးပိတ်ရက်အဖြစ် သတ်မှတ်မည်လား။ ဤရက်အတွက် Finance Lock ဖြေလျှော့မည်။ အခြားနောက်ကျရက်များအတွက် Lock ဆက်ရှိမည်။ မှတ်တမ်းသိမ်းဆည်းမည်။")))return;
  setSaving(true);setErr("");setNotice("");
  try{
   const r=await api.rpc("be_finance_daily_register_holiday_v3",{p_day:date,p_kind:kind,p_label:label.trim(),p_source:source.trim()});
   if(r.error||!r.data?.ok)throw r.error||new Error("Holiday registration failed");
   setNotice(t("Holiday registered: ","ရုံးပိတ်ရက် သတ်မှတ်ပြီး: ")+date);
   setLabel("");setSource("");await onRegistered();
   if(date<from||date>to){setFrom(date);const end=nextCalendarYear(date);setTo(end);await loadCalendar(date,end);}else await loadCalendar();
  }catch(e){setErr(errorText(e));}finally{setSaving(false);}
 }
 const valid=!!date&&date>=today&&label.trim().length>=3&&source.trim().length>=8;
 return <section className="rounded-lg border border-sky-500/60 bg-slate-950/50 p-4 space-y-3" aria-label="Super Admin holiday management">
  <div><h3 className="text-sm font-bold text-sky-200">{t("Holiday Calendar & Finance Lock Override (Super Admin)","ရုံးပိတ်ရက်နှင့် Finance Lock ဖြေလျှော့ခြင်း (Super Admin)")}</h3><p className="mt-1 text-xs text-slate-300">{t("Declare a gazetted or company-approved holiday for today or a future date. Sundays are optional automatically. Only the selected date is exempt; all other overdue mandatory days remain locked. No financial entry or task is marked verified.","ယနေ့ သို့မဟုတ် နောင်လာမည့်ရက်ကို အစိုးရကြေညာချက်အရ သို့မဟုတ် ကုမ္ပဏီအတည်ပြုချက်ဖြင့် ရုံးပိတ်ရက် သတ်မှတ်ပါ။ တနင်္ဂနွေနေ့ အလိုအလျောက် ရွေးချယ်နိုင်ပါသည်။ သတ်မှတ်ထားသည့်ရက်တစ်ရက်သာ ဖြေလျှော့ပါမည်။ အခြားနောက်ကျသည့် လုပ်ငန်းရက်များ Lock ဆက်ရှိမည်။ ငွေစာရင်းနှင့် အတည်ပြုချက်များ မပြောင်းလဲပါ။")}</p></div>
  <div className="grid gap-3 md:grid-cols-2">
   <label className="text-xs text-slate-200">{t("Holiday date (Myanmar business date)","ရုံးပိတ်ရက် (မြန်မာလုပ်ငန်းရက်)")}<input className={field+" mt-1"} type="date" min={today} value={date} onChange={e=>setDate(e.target.value)}/></label>
   <label className="text-xs text-slate-200">{t("Holiday type","ရုံးပိတ်ရက် အမျိုးအစား")}<select className={field+" mt-1"} value={kind} onChange={e=>setKind(e.target.value as HolidayKind)}><option value="COMPANY_APPROVED">{t("Company-approved holiday","ကုမ္ပဏီအတည်ပြု ရုံးပိတ်ရက်")}</option><option value="GAZETTED">{t("Gazetted public holiday","တရားဝင် အစိုးရရုံးပိတ်ရက်")}</option></select></label>
   <label className="text-xs text-slate-200">{t("Holiday name","ရုံးပိတ်ရက်အမည်")}<input className={field+" mt-1"} maxLength={150} value={label} onChange={e=>setLabel(e.target.value)}/></label>
   <label className="text-xs text-slate-200">{kind==="GAZETTED"?t("Official gazette reference","တရားဝင် ကြေညာချက်အမှတ်"):t("Management approval reference / reason","စီမံခန့်ခွဲမှု အတည်ပြုချက် / အကြောင်းပြချက်")}<input className={field+" mt-1"} maxLength={500} value={source} onChange={e=>setSource(e.target.value)}/></label>
  </div>
  <button className={button+" bg-sky-800"} disabled={!valid||busy||saving} onClick={()=>void register()}>{saving?t("Registering…","သိမ်းနေပါသည်…"):t("Declare holiday & apply date-specific override","ရုံးပိတ်ရက်သတ်မှတ်၍ Lock ဖြေလျှော့ရန်")}</button>
  {err&&<p role="alert" className="rounded bg-red-950 p-2 text-sm text-red-200">{err}</p>}{notice&&<p role="status" className="text-sm text-emerald-300">{notice}</p>}
  <details className="rounded-lg border border-slate-600 p-3"><summary className="cursor-pointer font-semibold text-sm">{t("Registered holidays & audit records","သတ်မှတ်ထားသော ရုံးပိတ်ရက်နှင့် စစ်ဆေးမှတ်တမ်း")}</summary>
   <div className="my-3 flex flex-wrap items-end gap-2"><label className="text-xs">{t("From","မှ")}<input className={field+" block"} type="date" value={from} onChange={e=>setFrom(e.target.value)}/></label><label className="text-xs">{t("To","အထိ")}<input className={field+" block"} type="date" value={to} onChange={e=>setTo(e.target.value)}/></label><button className={button} disabled={loading||!from||!to||from>to} onClick={()=>void loadCalendar()}>{t("Load calendar","ရက်စွဲစာရင်းကြည့်ရန်")}</button></div>
   {loading?<p className="text-xs">{t("Loading…","ရယူနေသည်…")}</p>:rows.length===0?<p className="text-xs text-slate-400">{t("No registered holidays in this range (Sundays are automatically optional).","ရွေးထားသည့်ကာလအတွင်း ရုံးပိတ်ရက်စာရင်းမရှိပါ။ တနင်္ဂနွေ အလိုအလျောက် ရွေးချယ်နိုင်သည်။")}</p>:<div className="overflow-x-auto"><table className="w-full text-left text-xs"><thead className="bg-slate-800"><tr>{[t("Date","ရက်စွဲ"),t("Type","အမျိုးအစား"),t("Name","အမည်"),t("Reference / reason","အကြောင်းပြချက်"),t("Recorded by / time","မှတ်တမ်းတင်သူ / အချိန်")].map(h=><th className="p-2" key={h}>{h}</th>)}</tr></thead><tbody>{rows.map(r=><tr className="border-t border-slate-700" key={r.holiday_date}><td className="p-2 whitespace-nowrap">{r.holiday_date}</td><td className="p-2">{r.holiday_kind==="GAZETTED"?t("Gazetted","အစိုးရ"):t("Company-approved","ကုမ္ပဏီ")}</td><td className="p-2">{r.label}</td><td className="p-2 break-words">{r.source_reference}</td><td className="p-2 break-all">{r.registered_by||t("System calendar","စနစ်ပြက္ခဒိန်")}<br/>{new Date(r.created_at).toLocaleString("en-GB",{timeZone:"Asia/Yangon"})} MMT</td></tr>)}</tbody></table></div>}
  </details>
 </section>;
}
function FinanceEnforcementSetup({data,language,busy,onActivated}:{data:DailyStatus;language:"en"|"my";busy:boolean;onActivated:()=>Promise<void>}){
 const t=(en:string,my:string)=>language==="my"?my:en;
 const [startDate,setStartDate]=useState(data.next_enforcement_date||data.today),[reason,setReason]=useState(""),[acknowledged,setAcknowledged]=useState(false),[saving,setSaving]=useState(false),[err,setErr]=useState("");
 const inFlight=useRef(false);
 const training=data.enforcement_mode==="TRAINING",scheduled=data.enforcement_mode==="SCHEDULED";
 const valid=training&&!!data.can_activate_enforcement&&startDate>=data.today&&reason.trim().length>=8&&acknowledged;
 async function activate(){
  if(!valid||busy||inFlight.current)return;
  if(!window.confirm(t("Activate mandatory Finance controls from "+startDate+" (Myanmar time)? From that date, Finance staff must complete independent daily verification before restricted transactions. Earlier training dates will never create overdue locks.",""+startDate+" (မြန်မာစံတော်ချိန်) မှစ၍ နေ့စဉ် ဘဏ္ဍာရေးစစ်ဆေးမှု မဖြစ်မနေ စတင်မည်လား။ ယခင်သင်တန်းရက်များကို နောက်ကျတာဝန်အဖြစ် မပိတ်ပါ။")))return;
  inFlight.current=true;setSaving(true);setErr("");
  try{
   const r=await api.rpc("be_finance_daily_activate_enforcement_v4",{p_start_date:startDate,p_reason:reason.trim()});
   if(r.error||!r.data?.ok)throw r.error||new Error("Activation failed");
   await onActivated();
   window.dispatchEvent(new Event("britium-finance-control-changed"));
  }catch(e){setErr(errorText(e));}finally{setSaving(false);inFlight.current=false;}
 }
 return <section aria-label="Finance daily control activation" className={"rounded-xl border p-4 space-y-3 "+(training||scheduled?"border-emerald-500/60 bg-emerald-950/40":"border-sky-500/60 bg-sky-950/40")}>
  <h3 className="font-bold text-lg">{training?t("Training mode — no Finance lock","သင်တန်းကာလ — ဘဏ္ဍာရေးလုပ်ငန်းများ မပိတ်ထားပါ"):scheduled?t("Mandatory enforcement scheduled","မဖြစ်မနေ စစ်ဆေးမှု စတင်ရက် သတ်မှတ်ပြီး"):t("Mandatory daily controls active","မဖြစ်မနေ နေ့စဉ်စစ်ဆေးမှု စတင်ပြီး")}</h3>
  <p className="text-sm text-slate-200">{training?t("Staff can learn the checklist and submit genuine business evidence for independent review. Use UAT, not production, for simulated practice records. Normal authorized Finance functions remain available. Incomplete training tasks will not block work.","တာဝန်များ လေ့လာ၍ လုပ်ငန်းအထောက်အထားမှန်များကို သီးခြားစစ်ဆေးရန် တင်ပြနိုင်ပါသည်။ သင်တန်းအတွက် ဖန်တီးထားသော အချက်အလက်များကို UAT တွင်သာ အသုံးပြုပါ။ ပုံမှန် ခွင့်ပြုထားသော ဘဏ္ဍာရေးလုပ်ငန်းများ ဆောင်ရွက်နိုင်ပြီး သင်တန်းတာဝန် မပြီးစီးမှုကြောင့် မပိတ်ပါ။"):scheduled?t("Normal authorized Finance functions remain available until "+data.enforcement_starts_on+" (Myanmar business date). Earlier practice dates do not become overdue.",""+data.enforcement_starts_on+" (မြန်မာလုပ်ငန်းရက်) မတိုင်မီ ပုံမှန်လုပ်ငန်းများ ဆောင်ရွက်နိုင်ပါသည်။ ယခင်သင်တန်းရက်များ နောက်ကျတာဝန် မဖြစ်ပါ။"):t("Mandatory checklist enforcement begins on "+data.enforcement_starts_on+". The existing independent-review rule, holiday exceptions and payment approvals remain in effect.",""+data.enforcement_starts_on+" မှစ၍ မဖြစ်မနေ နေ့စဉ်စစ်ဆေးမှု စတင်ပါသည်။")}</p>
  {training&&data.can_activate_enforcement&&<div className="rounded-lg border border-sky-500/50 bg-slate-950/60 p-3 space-y-3">
   <h4 className="font-semibold text-sky-200">{t("Super Admin — start mandatory controls when staff are ready","Super Admin — ဝန်ထမ်းများ အသင့်ဖြစ်မှ စတင်ရန်")}</h4>
   <label className="block text-sm">{t("Effective business date (Myanmar time)","စတင်မည့်လုပ်ငန်းရက် (မြန်မာစံတော်ချိန်)")}<input type="date" className={field+" mt-1"} min={data.today} value={startDate} disabled={saving} onChange={e=>setStartDate(e.target.value)}/></label>
   <label className="block text-sm">{t("Staff briefing / training completion reference","ဝန်ထမ်းရှင်းလင်းပွဲ / သင်တန်းပြီးစီးမှု မှတ်တမ်း")}<textarea className={field+" mt-1"} maxLength={500} minLength={8} value={reason} disabled={saving} onChange={e=>setReason(e.target.value)}/></label>
   <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={acknowledged} disabled={saving} onChange={e=>setAcknowledged(e.target.checked)}/>{t("I confirm staff have been notified and trained, and I approve mandatory enforcement from the selected date.","ဝန်ထမ်းများကို အသိပေး သင်ကြားပြီးဖြစ်၍ ရွေးချယ်ထားသောရက်မှ စတင်ရန် အတည်ပြုပါသည်။")}</label>
   {startDate===data.today&&<p className="text-sm text-amber-200">{t("Selecting today may lock incomplete mandatory Finance tasks immediately.","ယနေ့ကို ရွေးပါက မပြီးစီးသေးသော ဘဏ္ဍာရေးတာဝန်များ ချက်ချင်းပိတ်နိုင်ပါသည်။")}</p>}
   <button type="button" disabled={!valid||busy||saving} onClick={()=>void activate()} className={button+" bg-sky-700"}>{saving?t("Saving…","မှတ်တမ်းတင်နေသည်…"):t("Start mandatory Finance controls","မဖြစ်မနေ ဘဏ္ဍာရေးစစ်ဆေးမှု စတင်ရန်")}</button>
   {err&&<p role="alert" className="text-sm text-red-300">{err}</p>}
  </div>}
 </section>;
}

const outcomes=[{value:"MATCHED",en:"Reconciled / evidence checked",my:"စာရင်းတိုက်စစ်ပြီး"},{value:"NO_ACTIVITY",en:"Confirmed no activity",my:"လှုပ်ရှားမှုမရှိကြောင်း စစ်ပြီး"},{value:"EXCEPTION_OPEN",en:"Exception unresolved — cannot be verified",my:"ကွာခြားချက် မဖြေရှင်းရသေး"},{value:"EXCEPTION_ESCALATED",en:"Exception escalated with reference",my:"ကွာခြားချက် တာဝန်ရှိသူထံ တင်ပြပြီး"}];
const dailyTaskSources:Record<string,readonly (readonly [string,string,string])[]>={
 cash_bank:[["/finance/accounting","Accounting ERP","စာရင်းကိုင် ERP"]],
 cashier_cod:[["cashier","Cashier Intake","ငွေလက်ခံမှတ်တမ်း"],["cod","COD Review","COD စိစစ်ခြင်း"]],
 provider:[["third-party","Third-party Settlement","ပြင်ပပို့ဆောင်သူ ငွေရှင်း"]],
 merchant:[["/finance/merchant-settlement","Merchant Settlement","ကုန်သည် ငွေရှင်း"]],
 journal:[["/finance/accounting","Accounting ERP","စာရင်းကိုင် ERP"]],
 exceptions:[["closing","Financial Closing","လစဉ်စာရင်းပိတ်"]],
 daily_report:[["reports","Reports & Audit","အစီရင်ခံစာနှင့် စာရင်းစစ်"]]
};
export default function FinanceDailyTasks({language="en",onRefresh,businessDate,initialDay,onOpenSource}:{language?:"en"|"my";onRefresh:()=>void;businessDate?:string;initialDay?:string;onOpenSource?:(destination:string,day:string,sourceFrom?:string,sourceTo?:string)=>void}){
 const t=(en:string,my:string)=>language==="my"?my:en;
 const guide=(en:string,my:string)=>language==="my"?my:en+" / "+my;
 const [day,setDay]=useState(initialDay||""),[data,setData]=useState<DailyStatus|null>(null),[sources,setSources]=useState<Record<string,any>>({}),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const [selected,setSelected]=useState<DailyTask|null>(null),[outcome,setOutcome]=useState(""),[reference,setReference]=useState(""),[remarks,setRemarks]=useState(""),[review,setReview]=useState("");const seq=useRef(0), submitting=useRef(false);
 const load=useCallback(async(d:string)=>{const n=++seq.current;setBusy(true);setData(null);setError("");setSources({});try{const r=await api.rpc("be_finance_daily_status_v1",{p_day:d||null});if(r.error||!r.data?.ok)throw r.error||new Error("Daily task status unavailable");if(n!==seq.current)return;setData(r.data);setDay(r.data.work_date);if(r.data.workday){const s=await api.rpc("be_finance_daily_sources_v1",{p_day:r.data.work_date});if(n!==seq.current)return;if(s.error)throw s.error;setSources(s.data||{});}}catch(e){if(n===seq.current)setError(errorText(e));}finally{if(n===seq.current)setBusy(false);}},[]);
 useEffect(()=>{void load(initialDay||"");return()=>{seq.current++;};},[load,initialDay]);
 // Follow a business-day rollover without discarding evidence that is being edited.
 const lastBusinessDate=useRef<string|undefined>(undefined);
 useEffect(()=>{
  if(!businessDate)return;
  if(lastBusinessDate.current&&lastBusinessDate.current!==businessDate){
   if(selected||busy)return;
   lastBusinessDate.current=businessDate;void load("");return;
  }
  lastBusinessDate.current=businessDate;
 },[businessDate,selected,busy,load]);
 function open(task:DailyTask){setSelected(task);setOutcome(task.outcome||"");setReference(task.evidence_reference||"");setRemarks(task.remarks||"");setReview("");setError("");}
 async function save(action:"SUBMIT"|"VERIFY"|"RETURN"){
  if(!selected||!data||busy||submitting.current||day!==data.work_date)return;if(action==="VERIFY"&&!selected.can_verify||action==="RETURN"&&!selected.can_return||action==="SUBMIT"&&!data.can_submit)return;if(action==="VERIFY"&&!window.confirm(t("Confirm independent evidence review?","လွတ်လပ်သော အထောက်အထားစစ်ဆေးမှု အတည်ပြုမည်လား။")))return;
  submitting.current=true;setBusy(true);setError("");setNotice("");try{const r=await api.rpc("be_finance_daily_task_save_v1",{p_day:data.work_date,p_task:selected.task_code,p_action:action,p_outcome:outcome,p_reference:reference,p_remarks:action==="SUBMIT"?remarks:review,p_expected_revision:selected.revision});if(r.error||!r.data?.ok)throw r.error||new Error("Task save failed");setData(r.data);setSelected(null);setNotice(action==="SUBMIT"?t("Submitted for independent review.","လွတ်လပ်စွာ စစ်ဆေးရန် တင်ပြပြီး။"):t("Review recorded.","စစ်ဆေးမှု မှတ်တမ်းတင်ပြီး။"));window.dispatchEvent(new Event("britium-finance-control-changed"));onRefresh();await load(data.work_date);}catch(e){setError(errorText(e));}finally{submitting.current=false;setBusy(false);}
 }
 const done=data?.tasks.filter(task=>task.stage==="VERIFIED").length??0,total=data?.tasks.length??0;
 const nextTask=data?.workday&&day===data.work_date&&!busy&&!error?financeDailyNext(data.tasks,data.can_submit):undefined;
 const guidedTask=selected&&nextTask?.task_code===selected.task_code;
 const submitReady=!!data?.can_submit&&!busy&&!!outcome&&reference.trim().length>=3&&(outcome==="MATCHED"||remarks.trim().length>=8);
 const reviewReady=!busy&&review.trim().length>=8;
 return <section className="space-y-4 rounded-xl border border-sky-400/40 bg-[#0b253b] p-4" aria-label="Daily Finance Tasks">
 <div className="flex flex-wrap justify-between gap-3"><div><h2 className="flex items-center gap-2 text-xl font-bold text-sky-200"><ClipboardList size={21}/>{t("Daily Finance Tasks & Verification","နေ့စဉ် ဘဏ္ဍာရေးတာဝန်နှင့် စစ်ဆေးမှု")}</h2><p className="mt-1 text-sm text-slate-300">{t("Review today’s opening checklist using the prior business-day records and current opening evidence. Mandatory blocking starts only after Super Admin activation. Checklist review never posts financial transactions.","ယမန်နေ့စာရင်းနှင့် ယနေ့ အဖွင့်အထောက်အထားကို စစ်ဆေးပါ။ Super Admin စတင်သတ်မှတ်ပြီးမှ မဖြစ်မနေ စစ်ဆေးမှု သတ်မှတ်ပါမည်။")}</p></div><button className={button} disabled={busy} onClick={()=>{setSelected(null);void load(day);onRefresh();}}><RefreshCw size={16}/>{t("Refresh","ပြန်တင်ရန်")}</button></div>
 <div className="rounded-lg border border-sky-500/40 bg-sky-950/40 px-3 py-2 text-sm text-sky-100">
  {t("Finance business day (Myanmar time):","ဘဏ္ဍာရေး လုပ်ငန်းရက် (မြန်မာစံတော်ချိန်):")} <strong>{data?.business_day_start??"00:01"} AM – {data?.business_day_end==="00:00"?"12:00":data?.business_day_end??"12:00"} AM {t("the next day","နောက်နေ့")}</strong>
  <span className="block text-xs text-slate-300">{t("The midnight minute completes the previous workday. Sundays, gazetted holidays and company-approved holidays are optional.","သန်းခေါင် ၁၂:၀၀ မိနစ်သည် ယခင်လုပ်ငန်းရက်တွင် ပါဝင်သည်။ တနင်္ဂနွေနှင့် အစိုးရ သို့မဟုတ် ကုမ္ပဏီအတည်ပြု ရုံးပိတ်ရက်များတွင် တာဝန်များ ဆန္ဒအလျောက် ဆောင်ရွက်နိုင်သည်။")}</span>
 </div>
 {businessDate&&data&&businessDate!==data.today&&<p role="status" className="rounded-lg bg-amber-950/60 p-2 text-amber-100">{t("A new Finance business day has opened. Finish or close the current evidence edit to load the new day.","ဘဏ္ဍာရေးလုပ်ငန်းရက်အသစ် စတင်ပါပြီ။ လက်ရှိ အထောက်အထားကို သိမ်းပါ သို့မဟုတ် ပိတ်ပါ။")}</p>}
 {data?.oldest_overdue&&<div role="alert" className="flex items-center gap-2 rounded-lg border border-red-500 bg-red-950/70 p-3 text-sm font-bold text-red-200"><AlertTriangle size={20}/>{t("Overdue tasks: ","နောက်ကျနေသော တာဝန်များ: ")}{data.overdue_remaining} · {data.oldest_overdue}<button className={button+" ml-auto"} disabled={busy} onClick={()=>{setSelected(null);void load(data.oldest_overdue!);}}>{t("Open oldest overdue day","နောက်ကျရက် ဖွင့်ရန်")}</button></div>}
 <div className="flex flex-wrap items-end gap-3"><label className="text-xs text-slate-300">{t("Workday","လုပ်ငန်းရက်")}<input className={field+" block"} type="date" min={data?.starts_on} max={data?.today} value={day} onChange={e=>{setDay(e.target.value);setSelected(null);}}/></label><button className={button} disabled={busy||!day} onClick={()=>void load(day)}>{t("Open date","ရက်စွဲဖွင့်ရန်")}</button>{data&&<span className="text-sm text-slate-200">{t("Reminder deadline (Myanmar time)","သတိပေးချိန် (မြန်မာ)")}: {data.due_time.slice(0,5)} · {done}/{total} {t("verified","အတည်ပြုပြီး")}</span>}</div>
 {error&&<p role="alert" className="rounded-lg bg-red-950 p-3 text-red-200">{error}</p>}{notice&&<p role="status" className="text-sm text-emerald-300">{notice}</p>}
 {data?.optional&&<p className="rounded-lg border border-emerald-500/60 bg-emerald-950 p-3 text-sm text-emerald-100">{t("Optional day — no new lock: ","ရွေးချယ်နိုင်သောရက် — ပိတ်ပင်မှုအသစ်မရှိ: ")}{data.holiday||t("Sunday","တနင်္ဂနွေ")}</p>}
 {data?.can_manage_holidays&&<DailyTrainingReadiness openInitially/>}
 {data?.enforcement_mode&&<FinanceEnforcementSetup data={data} language={language} busy={busy} onActivated={async()=>{setSelected(null);await load("");onRefresh();}}/>}
 {data?.can_manage_holidays&&<HolidayManager today={data.today} language={language} busy={busy} onRegistered={async()=>{await load(day);onRefresh();}}/>}
 {data?.workday&&day===data.work_date&&!busy&&!error&&<div role="status" className="rounded-lg border border-amber-400/60 bg-amber-950/30 p-3 text-sm text-amber-100">
  {nextTask?<><strong>{guide("Next step","ဆက်လုပ်ရမည့် အဆင့်")} {data.tasks.indexOf(nextTask)+1}/{total}: {guide(nextTask.title_en,nextTask.title_my)}</strong><p>{nextTask.stage==="SUBMITTED"?guide("Open the task, inspect the source evidence and perform independent review.","တာဝန်ဖွင့်၍ အထောက်အထားကို သီးခြားစစ်ဆေးပါ။"):guide("Open the highlighted task, check its source records and submit evidence.","အရောင်ပြထားသော တာဝန်ကို ဖွင့်၍ မူရင်းစာရင်းစစ်ပြီး အထောက်အထားတင်ပါ။")}</p></>:done===total?guide("All daily tasks independently verified.","နေ့စဉ်တာဝန်အားလုံး သီးခြားစစ်ဆေးပြီးပါပြီ။"):guide("No further action is available for your role. Outstanding tasks require another authorized person.","သင့်တာဝန်အတွက် လောလောဆယ် လုပ်ဆောင်စရာ မရှိပါ။ ကျန်တာဝန်များကို ခွင့်ပြုထားသော အခြားသူ ဆောင်ရွက်ရန်လိုပါသည်။")}
 </div>}
 {data&&!data.workday?<p className="rounded-lg border border-slate-600 p-3">{t("No checklist is required on this date. New daily controls begin ","ယနေ့ တာဝန်မလိုအပ်ပါ။ စနစ်စတင်ရက် ")}{data.starts_on}.</p>:data&&<div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">{data.tasks.map(task=>{
  const source=sources[task.task_code],verified=task.stage==="VERIFIED",pending=task.stage==="PENDING"||task.stage==="RETURNED"||task.outcome==="EXCEPTION_OPEN",optionalPending=(data.optional||data.enforcement_required===false)&&task.stage==="PENDING";
  return <article key={task.task_code} className={"rounded-xl border p-3 "+(verified?"border-emerald-500/60 bg-emerald-950/30":optionalPending?"border-slate-500 bg-slate-900/30":pending?"border-red-500/60 bg-red-950/20":"border-amber-400/50 bg-amber-950/20")}><div className="flex items-start justify-between gap-2"><h3 className="font-bold">{language==="my"?task.title_my:task.title_en}</h3><span className={"whitespace-nowrap rounded px-2 py-1 text-[11px] font-bold "+(verified?"bg-emerald-600":optionalPending?"bg-slate-700":"bg-red-800")}>{verified?t("Verified","အတည်ပြုပြီး"):task.stage==="SUBMITTED"?t("Review pending","စစ်ရန်ကျန်"):task.stage==="RETURNED"?t("Returned","ပြန်ပြင်ရန်"):optionalPending?t("Optional","ရွေးချယ်နိုင်"):t("Incomplete","မပြီးသေး")}</span></div><p className="mt-2 text-xs text-slate-300">{task.instructions_my}</p><p className="mt-2 text-xs text-sky-200">{task.source_label}</p>{onOpenSource&&dailyTaskSources[task.task_code]&&<div className="mt-2 flex flex-wrap gap-2">{dailyTaskSources[task.task_code].map(([destination,en,my])=><button type="button" key={destination} className={button+" border-sky-400/60 text-sky-200 hover:bg-sky-900/50"+(nextTask?.task_code===task.task_code?" ring-1 ring-amber-300":"")} disabled={busy||day!==data.work_date} onClick={()=>{if(selected&&selected.stage!=="VERIFIED"&&!window.confirm(t("Leave the current task evidence without saving?","လက်ရှိ အထောက်အထား မသိမ်းဘဲ ထွက်မည်လား။")))return;onOpenSource(destination,data.work_date,sources.source_from,sources.source_date);}}>{t(en,my)} →</button>)}</div>}{source&&<p className="mt-2 rounded bg-slate-950/50 p-2 text-xs">{sources.source_from} – {sources.source_date}<br/>{t("Opening reconciliation source records","အဖွင့်စာရင်း")}: {source.records??"—"} {source.amount_mmk!=null?` · ${Number(source.amount_mmk).toLocaleString()} MMK`:""}<span className="block text-slate-400">{t("Reference only; not bank evidence.","ရည်ညွှန်းရန်သာ၊ ဘဏ်အထောက်အထားမဟုတ်။")}</span></p>}{task.evidence_reference&&<p className="mt-2 break-all text-xs text-slate-200">{t("Evidence","အထောက်အထား")}: {task.evidence_reference}</p>}<button className={button+" mt-3 w-full "+(verified?"bg-emerald-900/30":"bg-sky-800")+(!selected&&nextTask?.task_code===task.task_code?dailyGuideClass:"")} aria-current={!selected&&nextTask?.task_code===task.task_code?"step":undefined} disabled={busy||day!==data.work_date} onClick={()=>open(task)}>{verified?<CheckCircle2 size={15}/>:<ShieldCheck size={15}/>} {verified?t("View verified record","မှတ်တမ်းကြည့်ရန်"):guide("Open task","တာဝန်ဖွင့်ရန်")}</button></article>;
 })}</div>}
 {selected&&<div role="dialog" aria-modal="false" className="rounded-xl border-2 border-sky-400 bg-slate-900 p-4"><div className="flex justify-between gap-2"><h3 className="font-bold text-sky-200">{language==="my"?selected.title_my:selected.title_en}</h3><button className={button} onClick={()=>setSelected(null)}>{t("Close","ပိတ်ရန်")}</button></div><p className="my-2 text-sm text-slate-300">{selected.instructions_my}</p>{selected.stage!=="VERIFIED"&&<p className="rounded border border-amber-500/50 bg-amber-950/30 p-2 text-sm text-amber-100">{selected.stage==="SUBMITTED"?guide("Review the evidence independently, enter the review remarks, then verify or return.","အထောက်အထားကို သီးခြားစစ်ဆေး၍ မှတ်ချက်ရေးပြီး အတည်ပြုပါ သို့မဟုတ် ပြန်ပြင်ရန် ပို့ပါ။"):guide("1. Open the source records. 2. Select a result and enter the evidence reference. 3. Submit; an independent reviewer must approve.","၁။ မူရင်းစာရင်းဖွင့်၍ စစ်ပါ။ ၂။ ရလဒ်ရွေး၍ အထောက်အထားနံပါတ် ဖြည့်ပါ။ ၃။ တင်ပြပြီး သီးခြားစစ်ဆေးသူ အတည်ပြုချက်ကို စောင့်ပါ။")}</p>}
 {selected.stage==="VERIFIED"?<p className="text-emerald-200">{selected.outcome} · {selected.evidence_reference} · {selected.remarks} · {selected.created_at}</p>:<div className="grid gap-3 md:grid-cols-2"><label className="text-sm">{t("Verification result","စစ်ဆေးရလဒ်")}<select className={field} value={outcome} onChange={e=>setOutcome(e.target.value)} disabled={!data?.can_submit}><option value="">{t("Select result","ရလဒ်ရွေးပါ")}</option>{outcomes.map(o=><option key={o.value} value={o.value}>{language==="my"?o.my:o.en}</option>)}</select></label><label className="text-sm">{t("Evidence ID / voucher / statement reference","အထောက်အထား ID / Voucher / Statement")}<input className={field} value={reference} maxLength={500} onChange={e=>setReference(e.target.value)} disabled={!data?.can_submit}/></label><label className="text-sm md:col-span-2">{t("Remarks / reason / escalation reference","မှတ်ချက် / အကြောင်းရင်း / တင်ပြချက်") }<textarea className={field} maxLength={2000} value={remarks} onChange={e=>setRemarks(e.target.value)} disabled={!data?.can_submit}/></label><button className={button+" bg-sky-700"+(guidedTask&&selected.stage!=="SUBMITTED"&&submitReady?dailyGuideClass:"")} aria-current={guidedTask&&selected.stage!=="SUBMITTED"&&submitReady?"step":undefined} disabled={!submitReady} onClick={()=>void save("SUBMIT")}>{guide("Submit evidence","အထောက်အထား တင်ပြရန်")}</button>
 {selected.stage==="SUBMITTED"&&(selected.can_return||selected.can_verify)&&<div className="md:col-span-2 rounded-lg border border-amber-500/50 p-3"><p className="text-xs text-amber-200">{t("An authorized person other than the preparer must independently verify; an open exception cannot be verified.","ပြုစုသူမဟုတ်သော ခွင့်ပြုထားသူက သီးခြားစစ်ဆေးရမည်။ မဖြေရှင်းရသေးသော ကွာခြားချက် အတည်မပြုနိုင်ပါ။")}</p><label className="mt-2 block text-sm">{t("Independent review remarks","လွတ်လပ်သော စစ်ဆေးသူမှတ်ချက်")}<textarea className={field} maxLength={2000} value={review} onChange={e=>setReview(e.target.value)}/></label><div className="mt-2 flex flex-wrap gap-2"><button className={button+" bg-emerald-800"+(guidedTask&&selected.can_verify&&reviewReady?dailyGuideClass:"")} aria-current={guidedTask&&selected.can_verify&&reviewReady?"step":undefined} disabled={busy||!selected.can_verify||review.trim().length<8} onClick={()=>void save("VERIFY")}>{guide("Verify evidence","အထောက်အထား အတည်ပြုရန်")}</button><button className={button+" bg-red-900"+(guidedTask&&!selected.can_verify&&selected.can_return&&reviewReady?dailyGuideClass:"")} aria-current={guidedTask&&!selected.can_verify&&selected.can_return&&reviewReady?"step":undefined} disabled={busy||!selected.can_return||review.trim().length<8} onClick={()=>void save("RETURN")}>{guide("Return for correction","ပြင်ဆင်ရန် ပြန်ပို့ပါ")}</button></div></div>}</div>}
 </div>}
 </section>;
}


