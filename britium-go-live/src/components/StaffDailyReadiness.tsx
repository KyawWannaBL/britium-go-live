import {useCallback,useEffect,useRef,useState} from "react";
import {supabase} from "@/integrations/supabase/client";
import {dateGuidance,makeStaffReadinessTables,mmTime,staffGuidance,staffLabel,staffReadinessPrintHtml,staffSelection,type StaffReadiness} from "@/lib/staffReadinessReport";
const button="rounded border border-sky-500/60 bg-slate-800 px-3 py-2 text-sm font-semibold text-sky-100 hover:bg-sky-900 disabled:opacity-50";
const field="rounded border border-slate-500 bg-slate-900 p-2 text-slate-100";
const cell="border-b border-slate-700 p-2 text-left align-top";
const table="w-full min-w-[740px] text-sm";
const myDay=(value:string,offset:number)=>{const d=new Date(value+"T00:00:00Z");d.setUTCDate(d.getUTCDate()+offset);return d.toISOString().slice(0,10);};

export default function StaffDailyReadiness(){
 const [open,setOpen]=useState(false),[date,setDate]=useState(""),[data,setData]=useState<StaffReadiness|null>(null),[department,setDepartment]=useState("ALL"),[staffKey,setStaffKey]=useState("ALL"),[busy,setBusy]=useState(false),[error,setError]=useState(""),[exportError,setExportError]=useState(""),[exporting,setExporting]=useState(false);
 const sequence=useRef(0);
 const refresh=useCallback(async()=>{
  const n=++sequence.current;setBusy(true);setError("");setData(null);
  try{const r=await (supabase as any).rpc("be_daily_staff_readiness_v1",{p_day:date||null});if(r.error||!r.data?.ok)throw r.error||new Error("Daily staff report unavailable");if(n===sequence.current){setData(r.data);setStaffKey("ALL");}}
  catch(e){if(n===sequence.current){setError((e as Error)?.message||String(e));setData(null);}}
  finally{if(n===sequence.current)setBusy(false);}
 },[date]);
 useEffect(()=>{if(!open)return;void refresh();return()=>{sequence.current++;};},[open,refresh]);
 const selection=data?staffSelection(data,department,staffKey):null;
 const staffOptions=data?.staff.filter(p=>department==="ALL"||p.department===department)||[];
 const staffByKey=new Map(data?.staff.map(p=>[p.staff_key,p])||[]);
 const maxDate=data?([data.finance_today,data.warehouse_today].sort()[0]):undefined;
 async function excel(){
  if(!data||busy||exporting)return;
  setExporting(true);setExportError("");
  try{const x=await import("xlsx");const wb=x.utils.book_new();
   for(const t of makeStaffReadinessTables(data,department,staffKey)){const sheet=x.utils.aoa_to_sheet([t.headers,...t.rows]);sheet["!cols"]=t.headers.map((_,i)=>({wch: Math.min(64,t.rows.reduce((max,row)=>Math.max(max,String(row[i]??"").length+2),18))}));x.utils.book_append_sheet(wb,sheet,t.name);}
   x.writeFile(wb,"Britium_Daily_Staff_Readiness_"+data.finance_date+"_MM.xlsx");
  }catch(e){setExportError((e as Error)?.message||String(e));}finally{setExporting(false);}
 }
 function pdf(){
  if(!data||busy)return;setExportError("");
  const w=window.open("","_blank");
  if(!w){setExportError("ပုံနှိပ်ရန် pop-up ခွင့်ပြုပါ / Allow the print window.");return;}
  try{w.opener=null;w.document.open();w.document.write(staffReadinessPrintHtml(data,department,staffKey));w.document.close();w.focus();}catch(e){w.close();setExportError((e as Error)?.message||String(e));}
 }
 return <details open={open} onToggle={e=>setOpen(e.currentTarget.open)} className="rounded-lg border border-sky-500/70 p-3 bg-slate-900/70">
  <summary className="cursor-pointer font-bold text-sky-200">ဝန်ထမ်းအလိုက် နေ့စဉ်အစီရင်ခံစာ / Staff daily readiness report</summary>
  <div className="mt-3 space-y-3">
   <p className="text-sm text-slate-300">{staffGuidance}</p>
   <div className="flex flex-wrap items-end gap-3">
    <label className="text-sm">အစီရင်ခံရက် / Report date <input className={field+" block"} type="date" value={date} min={maxDate?myDay(maxDate,-89):undefined} max={maxDate} onChange={e=>{setDate(e.target.value);setStaffKey("ALL");}}/></label>
    <button type="button" className={button} onClick={()=>{if(date)setDate("");else void refresh();}} disabled={busy}>ယနေ့ / Today</button>
    <label className="text-sm">ဌာန / Department <select className={field+" block"} value={department} onChange={e=>{setDepartment(e.target.value);setStaffKey("ALL");}}><option value="ALL">အားလုံး / All</option><option value="FINANCE">ဘဏ္ဍာရေး</option><option value="WAREHOUSE">ဂိုဒေါင်</option></select></label>
    <label className="text-sm">ဝန်ထမ်း / Staff <select className={field+" block max-w-[280px]"} value={staffKey} onChange={e=>setStaffKey(e.target.value)} disabled={!data||busy}><option value="ALL">အားလုံး / All</option>{staffOptions.map(p=><option key={p.staff_key} value={p.staff_key}>{p.staff_name} · {p.staff_code} · {staffLabel(p.department)}</option>)}</select></label>
    <button type="button" className={button} onClick={()=>void refresh()} disabled={busy}>ပြန်တင်ရန် / Refresh</button>
    <button type="button" className={button} onClick={()=>void excel()} disabled={!data||busy||exporting}>Excel / စာရင်းထုတ်ရန်</button>
    <button type="button" className={button} onClick={pdf} disabled={!data||busy}>PDF / Print or Save</button>
   </div>
   {busy&&<p role="status">မှတ်တမ်းရယူနေပါသည် / Loading staff records…</p>}
   {error&&<p role="alert" className="rounded bg-red-950 p-2 text-red-200">အစီရင်ခံစာ မရနိုင်ပါ / Report unavailable — {error}</p>}
   {exportError&&<p role="alert" className="rounded bg-red-950 p-2 text-red-200">{exportError}</p>}
   {data&&selection&&<>
    <p className="text-xs text-slate-300">ဘဏ္ဍာရေးရက် {data.finance_date} · {staffLabel(data.finance_mode)} {data.finance_optional?"· ရုံးပိတ်ရက် / Optional":!data.finance_available?"· စနစ်မစတင်မီ":""} | ဂိုဒေါင်ရက် {data.warehouse_date} · {staffLabel(data.warehouse_mode)} | Updated {mmTime(data.generated_at)} MMT</p>
    <div className="grid gap-2 sm:grid-cols-4">{[["ဝန်ထမ်း / Staff",selection.staff.length],["မှတ်တမ်းတင်ပြီး ဆောင်ရွက်ချက်",selection.items.filter(i=>i.kind==="DONE").length],["ဝန်ထမ်းနှင့်ချိတ်ဆက်ထားသော ဆက်လုပ်ရန်",selection.items.filter(i=>i.kind==="OUTSTANDING").length],["စုပေါင်းတာဝန် / Shared",selection.shared.length]].map(([label,n])=><div className="rounded border border-slate-600 p-2" key={String(label)}><p className="text-xs text-slate-300">{label}</p><p className="text-xl font-bold">{n}</p></div>)}</div>
    <h4 className="font-bold">ဝန်ထမ်းအလိုက် / Staff summary</h4>
    <div className="max-h-96 overflow-auto"><table className={table}><thead><tr>{["ဌာန","ဝန်ထမ်းအမည် / ကုဒ်","ရုံးခွဲ","လုပ်ပိုင်ခွင့်","ဆောင်ရွက်ပြီး","ဆက်လုပ်ရန်"].map(h=><th className={cell+" sticky top-0 bg-slate-800"} key={h}>{h}</th>)}</tr></thead><tbody>{selection.staff.map(p=><tr key={p.staff_key}><td className={cell}>{staffLabel(p.department)}</td><td className={cell}><button type="button" className="text-left underline text-sky-200" onClick={()=>setStaffKey(String(p.staff_key))}>{p.staff_name}</button><span className="block text-xs">{p.staff_code}{!p.active?" · Inactive / history":""}</span></td><td className={cell}>{p.branch}</td><td className={cell}>{staffLabel(p.capability)}<span className="block text-xs text-slate-400">{p.role}</span></td><td className={cell+" text-emerald-300"}>{p.done}</td><td className={cell+" text-amber-200"}>{p.outstanding}</td></tr>)}</tbody></table>{!selection.staff.length&&<p className="p-2">ဝန်ထမ်းစာရင်းမတွေ့ပါ။</p>}</div>
    <h4 className="font-bold">ဆောင်ရွက်ပြီး / ဆက်လုပ်ရန် အသေးစိတ်</h4>
    <div className="max-h-96 overflow-auto"><table className={table}><thead><tr>{["ဝန်ထမ်း","အခြေအနေ","တာဝန် / ရည်ညွှန်းချက်","အချိန် (မြန်မာ)","မြန်မာလမ်းညွှန်"].map(h=><th className={cell+" sticky top-0 bg-slate-800"} key={h}>{h}</th>)}</tr></thead><tbody>{selection.items.map((i,index)=><tr key={index}><td className={cell}>{staffByKey.get(i.staff_key??-1)?.staff_name||"အမည်မတွေ့"}</td><td className={cell+" "+(i.kind==="DONE"?"text-emerald-300":"text-amber-200")}>{staffLabel(i.kind)}<span className="block">{staffLabel(i.status)}</span></td><td className={cell}>{i.title}<span className="block text-xs text-slate-400">{i.reference}</span></td><td className={cell}>{mmTime(i.at_time)}</td><td className={cell}>{i.instruction}</td></tr>)}</tbody></table>{!selection.items.length&&<p className="p-2 text-slate-300">ရွေးထားသော ဝန်ထမ်းများအတွက် ဆောင်ရွက်ချက် မတွေ့သေးပါ။ No recorded actions yet.</p>}</div>
    <h4 className="font-bold">ဌာန/ရုံးခွဲ စုပေါင်းတာဝန်များ / Shared tasks</h4>
    <p className="text-xs text-slate-400">ဝန်ထမ်းတစ်ဦးချင်းထံ အလိုအလျောက် တာဝန်မသတ်မှတ်ပါ။ Shared queue is department-wide, even when a staff filter is selected.</p>
    <div className="max-h-80 overflow-auto"><table className={table}><thead><tr>{["ဌာန / ရုံးခွဲ","အခြေအနေ","တာဝန်","ကျန်ပါဆယ်","မြန်မာလမ်းညွှန်"].map(h=><th className={cell+" sticky top-0 bg-slate-800"} key={h}>{h}</th>)}</tr></thead><tbody>{selection.shared.map((i,index)=><tr key={index}><td className={cell}>{staffLabel(i.department)} · {i.branch}</td><td className={cell+" text-amber-200"}>{staffLabel(i.status)}</td><td className={cell}>{i.title}</td><td className={cell}>{i.pending_count??"—"}</td><td className={cell}>{i.instruction}</td></tr>)}</tbody></table>{!selection.shared.length&&<p className="p-2">စုပေါင်းတာဝန် ကျန်မရှိပါ။</p>}</div>
    <p className="text-xs text-slate-400">{dateGuidance}</p>
   </>}
  </div>
 </details>;
}
