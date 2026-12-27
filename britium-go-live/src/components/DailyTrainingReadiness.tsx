import {useCallback,useEffect,useRef,useState} from "react";
import StaffDailyReadiness from "@/components/StaffDailyReadiness";
import {supabase} from "@/integrations/supabase/client";

type FinanceDay={day:string;optional:boolean;holiday:string|null;total:number;verified:number;submitted:number;returned:number;pending:number;open_exceptions:number};
type FinanceTask={code:string;title:string;title_en:string;stage:string;outcome:string|null;preparer:string|null;last_actor:string|null;updated_at:string|null};
type WarehouseToday={branch:string;eligible:number;pending:number;registered_today:number;signoff_kind:string|null;complete:boolean;signed_by:string;evidence_overdue:number;evidence_not_due:number};
type WarehouseDay={day:string;branch:string;registered:number;signoff_kind:string|null;signed_by:string;evidence_overdue:number};
type Readiness={ok:boolean;generated_at:string;finance_today:string;warehouse_date:string;finance_mode:string;warehouse_mode:string;finance_start:string|null;warehouse_start:string|null;finance_days:FinanceDay[];finance_tasks:FinanceTask[];warehouse_today:WarehouseToday[];warehouse_days:WarehouseDay[]};
const stageLabels:Record<string,string>={PENDING:"မတင်ရသေး / Pending",SUBMITTED:"စစ်ဆေးရန် / Review pending",RETURNED:"ပြင်ဆင်ရန် / Returned",VERIFIED:"အတည်ပြုပြီး / Verified",EXCEPTION_OPEN:"ကွာခြားချက်ကျန် / Open exception",NO_PARCELS:"ပါဆယ်မရှိ အတည်ပြု / No parcels",TRAINING:"လေ့ကျင့်ဆဲ / Training",SCHEDULED:"စတင်ရက်သတ်မှတ်ပြီး / Scheduled",ACTIVE:"မဖြစ်မနေ / Mandatory"};
const label=(value:string|null)=>value?stageLabels[value]||value:"—";
const signoff=(value:string|null)=>value==="NO_PARCELS"?label(value):value?"အတည်ပြုမှတ်တမ်းရှိ / Sign-off recorded":"မှတ်တမ်းမရှိ / No sign-off";
const cell="border-b border-slate-700 p-2 text-left align-top";
const table="w-full min-w-[680px] text-sm";
const button="rounded border border-sky-500/60 px-3 py-2 font-semibold text-sky-100 hover:bg-sky-900 disabled:opacity-50";
const complete=(d:FinanceDay)=>d.total>0&&d.verified===d.total&&d.open_exceptions===0;

export default function DailyTrainingReadiness({openInitially=false}:{openInitially?:boolean}){
 const [open,setOpen]=useState(openInitially),[days,setDays]=useState(14),[data,setData]=useState<Readiness|null>(null),[error,setError]=useState(""),[loading,setLoading]=useState(false);
 const sequence=useRef(0);
 const refresh=useCallback(async()=>{
  const request=++sequence.current;setLoading(true);setError("");
  try{const r=await (supabase as any).rpc("be_daily_training_readiness_v1",{p_days:days});if(r.error||!r.data?.ok)throw r.error||new Error("Readiness report unavailable");if(request===sequence.current)setData(r.data);}
  catch(e){if(request===sequence.current){setData(null);setError((e as Error)?.message||String(e));}}
  finally{if(request===sequence.current)setLoading(false);}
 },[days]);
 useEffect(()=>{if(!open)return;void refresh();const timer=window.setInterval(()=>void refresh(),60000);window.addEventListener("britium-finance-control-changed",refresh);window.addEventListener("britium-warehouse-control-changed",refresh);return()=>{++sequence.current;window.clearInterval(timer);window.removeEventListener("britium-finance-control-changed",refresh);window.removeEventListener("britium-warehouse-control-changed",refresh);};},[open,refresh]);
 const today=data?.finance_days.find(d=>d.day===data.finance_today);
 const required=data?.finance_days.filter(d=>!d.optional&&d.day!==data.finance_today)||[];
 const warehouseComplete=data?.warehouse_today.filter(d=>d.complete).length??0;
 return <details open={open} onToggle={e=>setOpen(e.currentTarget.open)} className="mt-4 rounded-xl border border-sky-500/60 bg-slate-950/70 p-3 text-slate-100">
  <summary className="cursor-pointer text-lg font-bold text-sky-200">Super Admin · နေ့စဉ်တာဝန်ပြီးစီးမှုနှင့် အဆင်သင့်ဖြစ်မှု / Daily training readiness</summary>
  <div className="mt-3 space-y-4">
   <p className="text-sm text-slate-300">ဤစာရင်းသည် လက်ရှိမှတ်တမ်းများကိုသာ ဖော်ပြပါသည်။ ဝန်ထမ်းကျွမ်းကျင်မှုကို Super Admin ကိုယ်တိုင်ဆုံးဖြတ်ပြီး စတင်ရက်ကို သီးခြားသတ်မှတ်ရပါမည်။ အလိုအလျောက် မဖြစ်မနေ သတ်မှတ်ခြင်း မရှိပါ။ <span className="block">Recorded task completion is evidence for your decision, not an automatic assessment of staff proficiency. This monitor never activates enforcement.</span></p>
   {open&&<StaffDailyReadiness/>}
   <div className="flex flex-wrap items-end gap-3"><label className="text-sm">နောက်ဆုံးရက်များ / History <select className="ml-2 rounded border border-slate-500 bg-slate-900 p-2" value={days} onChange={e=>{setData(null);setDays(Number(e.target.value));}}>{[7,14,30].map(d=><option key={d} value={d}>{d} ရက် / days</option>)}</select></label><button type="button" className={button} disabled={loading} onClick={()=>void refresh()}>ပြန်တင်ရန် / Refresh</button>{data&&<span className="text-xs text-slate-400">Updated: {new Date(data.generated_at).toLocaleString("en-GB",{timeZone:"Asia/Yangon"})} MMT</span>}</div>
   {loading&&!data&&<p role="status">ရယူနေပါသည် / Loading actual records…</p>}
   {error&&<p role="alert" className="rounded bg-red-950 p-3 text-red-200">မှတ်တမ်းမရနိုင်ပါ / Status unavailable — {error}. Do not interpret as zero completion.</p>}
   {data&&<>
    <div className="grid gap-3 md:grid-cols-2">
     <div className="rounded-lg border border-slate-600 p-3"><h3 className="font-bold text-sky-200">ဘဏ္ဍာရေး / Finance · {data.finance_today}</h3><p className="text-sm">{label(data.finance_mode)}{data.finance_start?" · "+data.finance_start:""}</p><p className="mt-2 text-2xl font-bold">{today?today.verified+" / "+today.total:"—"}</p><p>သီးခြားအတည်ပြုပြီး / Independently verified {today?.optional?" · ရုံးပိတ်ရက် / Optional":""}</p><p className="mt-2 text-xs text-slate-300">{required.length?required.filter(complete).length+" / "+required.length:"—"} ယခင်လုပ်ငန်းရက်များ ပြီးစီး / prior workdays complete (excluding today and optional days)</p></div>
     <div className="rounded-lg border border-slate-600 p-3"><h3 className="font-bold text-sky-200">ဂိုဒေါင် / Warehouse · {data.warehouse_date}</h3><p className="text-sm">{label(data.warehouse_mode)}{data.warehouse_start?" · "+data.warehouse_start:""}</p><p className="mt-2 text-2xl font-bold">{warehouseComplete} / {data.warehouse_today.length}</p><p>ယနေ့ပြီးစီးသော ဌာနခွဲ / branches complete today</p><p className="mt-2 text-xs text-slate-300">{data.warehouse_today.reduce((n,d)=>n+d.evidence_overdue,0)} ၂၄ နာရီကျော် အထောက်အထားတင်ရန် / overdue document batches</p></div>
    </div>
    <h3 className="font-bold">ယနေ့ ဘဏ္ဍာရေး တာဝန်အလိုက် / Today's Finance tasks</h3>
    <div className="overflow-x-auto"><table className={table}><thead><tr>{["တာဝန် / Task","အခြေအနေ / Status","ပြုစုသူ / Preparer","နောက်ဆုံးဆောင်ရွက်သူ / Last actor"].map(x=><th key={x} className={cell}>{x}</th>)}</tr></thead><tbody>{data.finance_tasks.map(t=><tr key={t.code}><td className={cell}>{t.title}<span className="block text-xs text-slate-400">{t.title_en}</span></td><td className={cell+" "+(t.stage==="VERIFIED"?"text-emerald-300":"text-amber-200")}>{label(t.stage)}{t.outcome==="EXCEPTION_OPEN"&&<span className="block text-red-300">{label(t.outcome)}</span>}</td><td className={cell}>{t.preparer||"—"}</td><td className={cell}>{t.last_actor||"—"}{t.updated_at&&<span className="block text-xs text-slate-400">{new Date(t.updated_at).toLocaleString("en-GB",{timeZone:"Asia/Yangon"})}</span>}</td></tr>)}</tbody></table></div>
    <h3 className="font-bold">ယနေ့ ဂိုဒေါင် ဌာနခွဲအလိုက် / Today's warehouse branches</h3>
    <div className="overflow-x-auto"><table className={table}><thead><tr>{["ဌာနခွဲ / Branch","တင်ရန်ကျန် / Pending parcels","ယနေ့တင်ပြီး / Registered today","နေ့စဉ်အတည်ပြု / Sign-off","အတည်ပြုသူ / Supervisor","၂၄ နာရီကျော် / Overdue","မပြည့်သေး / Not due"].map(x=><th key={x} className={cell}>{x}</th>)}</tr></thead><tbody>{data.warehouse_today.map(t=><tr key={t.branch}><td className={cell}>{t.branch}</td><td className={cell}>{t.pending}</td><td className={cell}>{t.registered_today}</td><td className={cell+" "+(t.complete?"text-emerald-300":"text-amber-200")}>{t.complete?"ပြီးစီး / Complete":"မပြီးသေး / Incomplete"}<span className="block text-xs">{signoff(t.signoff_kind)}</span></td><td className={cell}>{t.signoff_kind?t.signed_by:"—"}</td><td className={cell}>{t.evidence_overdue}</td><td className={cell}>{t.evidence_not_due}</td></tr>)}</tbody></table></div>
    <details className="rounded border border-slate-700 p-2"><summary className="cursor-pointer font-semibold">ဘဏ္ဍာရေး နေ့စဉ်မှတ်တမ်း / Finance daily history</summary><div className="overflow-x-auto"><table className={table}><thead><tr>{["ရက်စွဲ / Date","ရက်အမျိုးအစား / Day","အတည်ပြုပြီး / Verified","စစ်ရန် / Review","ပြန်ပြင်ရန် / Returned","မပြီးသေး / Pending","ကွာခြားချက် / Exceptions"].map(x=><th key={x} className={cell}>{x}</th>)}</tr></thead><tbody>{data.finance_days.map(d=><tr key={d.day}><td className={cell}>{d.day}</td><td className={cell}>{d.optional?(d.holiday||"Optional / ရုံးပိတ်ရက်"):"Workday / လုပ်ငန်းရက်"}</td><td className={cell+" "+(complete(d)?"text-emerald-300":"text-amber-200")}>{d.verified}/{d.total}</td><td className={cell}>{d.submitted}</td><td className={cell}>{d.returned}</td><td className={cell}>{d.pending}</td><td className={cell}>{d.open_exceptions}</td></tr>)}</tbody></table></div></details>
    <details className="rounded border border-slate-700 p-2"><summary className="cursor-pointer font-semibold">ဂိုဒေါင် နေ့စဉ်မှတ်တမ်း / Warehouse daily history</summary><p className="mt-2 text-xs text-slate-300">ယခင်ရက်များ၏ အတည်ပြုမှတ်တမ်းသာ ဖော်ပြသည်။ ထိုနေ့က ကျန်ပါဆယ်စာရင်းကို ပြန်လည်တွက်ချက်ထားခြင်း မဟုတ်ပါ။ Historical sign-offs are recorded observations, not reconstructed past eligibility. No sign-off does not prove parcels existed.</p><div className="max-h-96 overflow-auto"><table className={table}><thead><tr>{["ရက်စွဲ / Date","ဌာနခွဲ / Branch","တင်ပြီး / Registered","အတည်ပြု / Sign-off","ဆောင်ရွက်သူ / Supervisor","၂၄ နာရီကျော် / Overdue"].map(x=><th key={x} className={cell}>{x}</th>)}</tr></thead><tbody>{data.warehouse_days.map(d=><tr key={d.branch+":"+d.day}><td className={cell}>{d.day}</td><td className={cell}>{d.branch}</td><td className={cell}>{d.registered}</td><td className={cell}>{signoff(d.signoff_kind)}</td><td className={cell}>{d.signoff_kind?d.signed_by:"—"}</td><td className={cell}>{d.evidence_overdue}</td></tr>)}</tbody></table></div></details>
   </>}
  </div>
 </details>;
}
