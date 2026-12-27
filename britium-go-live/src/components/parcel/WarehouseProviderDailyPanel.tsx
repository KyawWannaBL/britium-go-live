import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import DailyTrainingReadiness from "@/components/DailyTrainingReadiness";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";

type Assignment = { way_id: string; provider_code: string; provider_reference?: string; note?: string };
type Reminder = { id: string; registered_at: string; due_at: string; source_name: string; parcel_count: number };
type Status = { ok: true; branch: string; today: string; starts_on: string | null; active: boolean;
  can_activate: boolean; can_register: boolean; pending_count: number; signed_off: boolean; wayplan_blocked: boolean;
  pending: Assignment[]; evidence_due: Reminder[]; eligible_count?: number; registered_today?: number; no_parcels_allowed?: boolean; signoff_kind?: "NO_PARCELS"|"ASSIGNMENTS_COMPLETE"|null };
const LIMIT = 500;
const BUCKET = "be-wh-provider-daily-evidence-v1";
const HEADERS = ["Delivery Way ID", "Provider Code", "Provider Reference", "Notes"];
const field = "mt-1 block min-h-10 w-full rounded bg-white px-2 text-slate-950";
const button = "rounded bg-cyan-700 px-3 py-2 font-semibold text-white disabled:opacity-50";
const guidedClass = " ring-2 ring-amber-300 ring-offset-2 ring-offset-slate-950 motion-safe:animate-pulse";
export function warehouseDailyNext(status: Status|null, downloaded: boolean) {
  if (!status?.can_register) return null;
  if (status.pending_count>0) return downloaded ? "upload" : "download";
  if (status.signed_off) return status.evidence_due?.length ? "evidence" : "done";
  if (status.no_parcels_allowed===true) return "no-parcels";
  return "complete";
}
const describe = (e: unknown) => e instanceof Error ? e.message : String(e);
const dateTime = (s: string) => new Date(s).toLocaleString("en-GB", { timeZone: "Asia/Yangon" });
const normalize = (s: string) => s.trim().toUpperCase().replace(/[\s_]+/g," ");
async function rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(name as never, args as never);
  if (error || !data || (data as { ok?: boolean }).ok !== true) throw new Error(error?.message || "Warehouse provider daily request failed.");
  return data as T;
}
async function readAssignments(file: File): Promise<Assignment[]> {
  const ext = file.name.split(".").pop()?.toLowerCase();
  if (!["xlsx","xls","csv"].includes(ext || "") || file.size > 5 * 1024 * 1024) throw new Error("Choose Excel or CSV (maximum 5 MB).");
  const { read } = await import("xlsx");
  const book = ext === "csv" ? read((await file.text()).replace(/^\uFEFF/, ""), { type:"string", raw:true, FS:"," })
    : read(await file.arrayBuffer(), { type:"array", raw:true });
  const sheet = book.Sheets["Provider Assignments"] ?? book.Sheets[book.SheetNames[0]];
  if (!sheet || normalize(String(sheet.A1?.v ?? "")) !== "DELIVERY WAY ID" ||
    normalize(String(sheet.B1?.v ?? "")) !== "PROVIDER CODE" || sheet.A1?.f || sheet.B1?.f) {
    throw new Error("Use the template: Delivery Way ID, Provider Code, Provider Reference, Notes.");
  }
  const rowNumbers = [...new Set(Object.keys(sheet).filter(k=>/^[A-D][1-9]\d*$/.test(k) && Number(k.slice(1))>1)
    .filter(k=>sheet[k]?.f || String(sheet[k]?.v ?? "").trim()).map(k=>Number(k.slice(1))))].sort((a,b)=>a-b);
  if (!rowNumbers.length || rowNumbers.length > LIMIT) throw new Error("Enter 1 to 500 parcel rows per import.");
  const seen = new Set<string>();
  return rowNumbers.map(n=>{
    const cells = ["A","B","C","D"].map(k=>sheet[k+n]);
    if(cells.some(c=>c?.f || (c && !["s","n","z"].includes(c.t)))) throw new Error("Row "+n+": use plain text values, not formulas.");
    const [way,provider,ref,note] = cells.map(c=>String(c?.w ?? c?.v ?? "").trim());
    if (!way || !provider || way.length>100 || provider.length>100 || ref.length>200 || note.length>500)
      throw new Error("Row "+n+": Way ID and Provider Code are required; check field lengths.");
    if(seen.has(way.toUpperCase())) throw new Error("Row "+n+": duplicate Way ID.");
    seen.add(way.toUpperCase());
    return {way_id:way,provider_code:provider,provider_reference:ref,note};
  });
}
async function template(rows: Assignment[], branch: string) {
  const { utils, writeFile } = await import("xlsx");
  const book=utils.book_new();
  const tab=utils.aoa_to_sheet([HEADERS,...(rows.length?rows.map(r=>[r.way_id,r.provider_code,"",""]):Array.from({length:LIMIT},()=>["","","",""]))]);
  for(let n=2;n<=(rows.length||LIMIT)+1;n++) for(const c of ["A","B","C","D"]) if(tab[c+n]) tab[c+n].z="@";
  tab["!cols"]=[{wch:30},{wch:33},{wch:32},{wch:55}];
  utils.book_append_sheet(book,tab,"Provider Assignments");
  const guide=utils.aoa_to_sheet([
    ["Warehouse Supervisor — Daily Provider Assignment / ဂိုဒေါင်ကြီးကြပ်သူ နေ့စဉ် ပြင်ပပို့ဆောင်ရေးတာဝန်ပေးခြင်း"],
    ["Fill one Way ID and its system-assigned provider code per row. Keep Way IDs as text. Maximum 500 rows."],
    ["Way ID နှင့် စနစ်တွင် သတ်မှတ်ထားသော ဝန်ဆောင်မှုကုဒ်ကို တစ်ကြောင်းစီ ဖြည့်ပါ။ အများဆုံး ၅၀၀ ကြောင်း။"],
    ["Provider Reference and Notes are optional. No signature, evidence or approval is needed on import."],
    ["ကိုးကားနံပါတ်နှင့် မှတ်ချက် မဖြစ်မနေမဟုတ်ပါ။ တင်သွင်းချိန်တွင် အထောက်အထား သို့မဟုတ် အတည်ပြုချက် မလိုပါ။"],
    ["Supporting evidence reminder appears 24 hours after successful registration. Do not confirm physical handover or COD here."],
    ["စာရင်းသွင်းပြီး ၂၄ နာရီပြည့်မှ အထောက်အထားတင်ရန် သတိပေးမည်။ ပစ္စည်းလွှဲပြောင်းလက်ခံမှုနှင့် COD ကို ဤနေရာတွင် အတည်မပြုပါနှင့်။"],
    ["Use the existing provider correction workflow for a different provider; this file cannot change tariffs or booked routing."],
    ["If the queue exceeds 500, upload the first file, refresh and download the next batch."],
    ["Complete daily assignment after the queue reaches zero. For a genuinely empty day, click No parcel today in the portal."]
  ]);
  guide["!cols"]=[{wch:120}];utils.book_append_sheet(book,guide,"Instructions");
  writeFile(book,"Britium_Provider_Daily_"+branch+".xlsx");
}

export default function WarehouseProviderDailyPanel({onRegistered}:{onRegistered?:()=>void}) {
  const {role}=useAuth();const rc=String(role||"").toLowerCase().replaceAll("-","_");
  const isAdmin=["superadmin","super_admin"].includes(rc);
  const allowed=["superadmin","super_admin","supervisor","warehouse_supervisor","warehouse_lead","warehouse","warehouse_staff","branch_manager","branch_office_manager","operation_manager","operations_manager","operation_supervisor","dispatch","dispatcher","operations","admin"].includes(rc);
  const [branch,setBranch]=useState("");
  const [status,setStatus]=useState<Status|null>(null);
  const [busy,setBusy]=useState(false),[message,setMessage]=useState(""),[error,setError]=useState("");
  const [start,setStart]=useState(""),[reason,setReason]=useState("");
  const [downloadedKey,setDownloadedKey]=useState("");
  const importInput=useRef<HTMLInputElement>(null);
  const running=useRef(false),version=useRef(0);
  const refresh=useCallback(async ()=>{
    const request=++version.current;
    try{
      const r=await rpc<Status>("be_wh_provider_daily_status_v1",{p_branch:branch||null});
      if(request===version.current){setStatus(r);setError("");}
    }catch(e){if(request===version.current){setStatus(null);setError(describe(e));}}
  },[branch]);
  useEffect(()=>{
    if(!allowed)return;
    setStatus(null);void refresh();
    const timer=window.setInterval(()=>{if(!running.current)void refresh();},60000);
    return ()=>{++version.current;window.clearInterval(timer);};
  },[allowed,refresh]);
  async function act(action:()=>Promise<void>){
    if(running.current)return;running.current=true;setBusy(true);setMessage("");setError("");
    try{await action();window.dispatchEvent(new Event("britium-warehouse-control-changed"));}catch(e){setError(describe(e));}finally{running.current=false;setBusy(false);}
  }
  async function importFile(e:ChangeEvent<HTMLInputElement>){
    const file=e.target.files?.[0];e.target.value="";
    if(!file||!status?.can_register)return;
    const activeBranch=status.branch;
    await act(async()=>{
      const rows=await readAssignments(file);
      const result=await rpc<{registered:number;already_registered:number}>("be_wh_provider_daily_register_v1",{p_branch:activeBranch,p_rows:rows,p_source_name:file.name});
      setMessage(result.registered+" parcels registered; "+result.already_registered+" already registered. အထောက်အထားကို ၂၄ နာရီပြည့်မှ တင်ရန် သတိပေးပါမည်။");
      setDownloadedKey("");onRegistered?.();await refresh();
    });
  }
  async function uploadEvidence(reminder:Reminder,file:File){
    const mime:Record<string,string>={"pdf":"application/pdf","png":"image/png","jpg":"image/jpeg","jpeg":"image/jpeg","xlsx":"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"};
    let ext=file.name.split(".").pop()?.toLowerCase()||"";
    if(!mime[ext]||!file.size||file.size>10*1024*1024){setError("Use PDF, PNG, JPG or XLSX (max 10 MB).");return;}
    if(ext==="jpeg")ext="jpg";
    const path=reminder.id+"/"+crypto.randomUUID()+"."+ext;
    await act(async()=>{
      const {error:uploadError}=await supabase.storage.from(BUCKET).upload(path,file,{contentType:mime[ext],upsert:false});
      if(uploadError)throw new Error(uploadError.message);
      await rpc("be_wh_provider_daily_attach_v1",{p_batch_id:reminder.id,p_path:path});
      setMessage("Supporting document uploaded / အထောက်အထား တင်ပြီးပါပြီ။");await refresh();
    });
  }
  function configure(event:FormEvent,pause=false){
    event.preventDefault();
    if(!status?.can_activate || (!pause&&!start) || reason.trim().length<8)return;
    if(!window.confirm(pause?"Pause mandatory provider assignment?":"Start mandatory provider assignment from "+start+" (Myanmar date)?"))return;
    void act(async()=>{
      await rpc("be_wh_provider_daily_activate_v1",{p_start_date:pause?null:start,p_reason:reason.trim()});
      setReason("");setMessage(pause?"Training mode restored.":"Enforcement start date saved.");await refresh();
    });
  }
  const guideKey=status?status.branch+":"+status.today:"";
  const next=warehouseDailyNext(status,downloadedKey===guideKey);
  const activeGuide=(step:string)=>!busy&&next===step?guidedClass:"";
  const nextInstructions:Record<string,string>={
    download:"Step 1 — Download pending assignments / အဆင့် ၁ — ကျန်ရှိစာရင်း Excel ရယူပါ။",
    upload:"Step 2 — Fill and upload the Excel file / အဆင့် ၂ — Excel ဖြည့်၍ စာရင်းတင်ပါ။",
    "no-parcels":"Confirm no provider parcels today / ယနေ့ ပြင်ပဝန်ဆောင်မှုပို့ရန် ပါဆယ်မရှိကြောင်း အတည်ပြုပါ။",
    complete:"Step 3 — Complete daily assignment / အဆင့် ၃ — နေ့စဉ်တာဝန် ပြီးစီးကြောင်း အတည်ပြုပါ။",
    evidence:"Daily assignment complete — upload overdue supporting documents / နေ့စဉ်တာဝန် ပြီးစီးပါပြီ။ ၂၄ နာရီပြည့် အထောက်အထား တင်ပါ။",
    done:status?.signoff_kind==="NO_PARCELS"?"No parcels confirmed today / ယနေ့ ပါဆယ်မရှိကြောင်း အတည်ပြုပြီး။":"Daily assignment complete / နေ့စဉ်တာဝန် ပြီးစီးပါပြီ။"
  };
  if(!allowed)return null;
  return <section className="mb-4 rounded-xl border border-cyan-700 bg-[#0B2133] p-4 text-slate-100" aria-label="Warehouse daily provider assignment">
    <div className="flex flex-wrap items-center gap-3 justify-between">
      <div><h2 className="text-lg font-bold">Daily Provider Assignment / နေ့စဉ် ပြင်ပပို့ဆောင်ရေး တာဝန်ပေးခြင်း</h2>
        <p className="text-sm text-slate-300">Warehouse Supervisor • Third-party, branch and highway providers</p></div>
      <div className="flex items-center gap-2">
        {isAdmin&&<select aria-label="Warehouse branch" className={field} disabled={busy} value={branch} onChange={e=>setBranch(e.target.value)}>
          <option value="">My branch</option><option value="YGN">Yangon</option><option value="MDY">Mandalay</option><option value="NPT">Naypyitaw</option><option value="ISN">Insein</option>
        </select>}
        <button type="button" className={button} disabled={busy} onClick={()=>void refresh()}>Refresh</button>
      </div>
    </div>
    {error&&<p role="alert" className="mt-2 rounded bg-red-950 p-2 text-red-200">{error}</p>}
    {message&&<p role="status" className="mt-2 rounded bg-cyan-950 p-2 text-cyan-200">{message}</p>}
    {!status&&!error&&<p className="mt-2 text-sm">Loading warehouse assignment status…</p>}
    {status&&<>
      <div className="my-3 flex flex-wrap items-center gap-3 text-sm">
        <span className="rounded bg-slate-800 px-3 py-2">{status.branch} · {status.today}</span>
        <span className="rounded bg-slate-800 px-3 py-2">{status.active?"Mandatory":status.starts_on?"Scheduled: "+status.starts_on:"Training / မပိတ်သေးပါ"}</span>
        <span className="rounded bg-slate-800 px-3 py-2">Unregistered / တင်ရန်ကျန်: {status.pending_count}</span>
        <span className="rounded bg-slate-800 px-3 py-2">{status.signed_off&&!status.pending_count?"Daily task complete / ပြီးစီး":"Daily task incomplete / မပြီးသေး"}</span>
      </div>
      {status.wayplan_blocked&&<p role="alert" className="mb-3 rounded bg-amber-950 p-3 text-amber-200">Wayplan creation blocked until daily provider registration is complete. နေ့စဉ်တာဝန် ပြီးစီးမှ Wayplan ဖန်တီးနိုင်ပါမည်။</p>}
      <p className="text-sm text-slate-300">Download the source-backed template, register up to 500 parcels at once, then complete the day. No evidence or approval at initial upload. Physical custody, delivery and COD remain separate.<span className="block">Excel စာရင်းကို အများဆုံး ပါဆယ် ၅၀၀ စီ ဖြည့်တင်ပါ။ အစတွင် အထောက်အထားနှင့် အတည်ပြုချက် မလိုပါ။ ၂၄ နာရီပြည့်မှ အထောက်အထားတင်ရန် သတိပေးပါမည်။ ပစ္စည်းလက်လွှဲခြင်း၊ ပို့ဆောင်ခြင်းနှင့် COD ငွေစာရင်းကို သီးခြားဆောင်ရွက်ပါ။</span></p>
      {next&&<p role="status" className="mt-3 rounded border border-amber-500/60 bg-amber-950/30 p-3 font-semibold text-amber-100">{nextInstructions[next]}</p>}
      {status.can_register&&<div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className={button} disabled={busy} onClick={()=>void act(()=>template([],status.branch))}>Blank Excel template / Excel နမူနာပုံစံ</button>
        <button type="button" className={button+activeGuide("download")} aria-current={next==="download"?"step":undefined} disabled={busy||!status.pending_count} onClick={()=>void act(async()=>{await template(status.pending.slice(0,LIMIT),status.branch);setDownloadedKey(guideKey);})}>Download pending assignments / ကျန်စာရင်းရယူရန် ({Math.min(LIMIT,status.pending_count)})</button>
        <input hidden ref={importInput} type="file" accept=".xlsx,.xls,.csv" onChange={importFile}/>
        <button type="button" className={button+activeGuide("upload")} aria-current={next==="upload"?"step":undefined} disabled={busy} onClick={()=>importInput.current?.click()}>Bulk upload / စာရင်းတင်ရန်</button>
        {status.no_parcels_allowed===true?<button type="button" className={button+activeGuide("no-parcels")} aria-current={next==="no-parcels"?"step":undefined} disabled={busy} onClick={()=>void act(async()=>{
          await rpc("be_wh_provider_daily_no_parcels_v1",{p_branch:status.branch,p_work_date:status.today});setMessage("No provider parcels confirmed for "+status.today+".");await refresh();
        })}>No parcel today / ယနေ့ ပါဆယ်မရှိပါ</button>:
        <button type="button" className={button+activeGuide("complete")} aria-current={next==="complete"?"step":undefined} disabled={busy||status.pending_count>0||(status.signed_off&&!status.pending_count)} onClick={()=>void act(async()=>{
          await rpc("be_wh_provider_daily_complete_v1",{p_branch:status.branch});setMessage("Daily provider assignment completed.");await refresh();
        })}>Complete daily assignment / နေ့စဉ်တာဝန် ပြီးစီးကြောင်း အတည်ပြုရန်</button>}
      </div>}
      {status.pending_count>0&&<details className="mt-3 rounded border border-slate-600 p-2">
        <summary className="cursor-pointer">Pending provider parcels ({status.pending_count})</summary>
        <div className="max-h-48 overflow-auto text-sm"><table className="w-full text-left"><thead><tr><th>Way ID</th><th>Provider</th></tr></thead><tbody>
          {status.pending.slice(0,100).map(r=><tr key={r.way_id}><td className="p-1">{r.way_id}</td><td>{r.provider_code}</td></tr>)}
        </tbody></table></div>
        {status.pending_count>100&&<p className="text-xs text-slate-300">First 100 shown; download the pending template for up to 500.</p>}
      </details>}
      {status.evidence_due.length>0&&<div role="status" className="mt-4 rounded border border-amber-600 bg-amber-950/30 p-3">
        <h3 className="font-semibold text-amber-200">24-hour supporting document reminders / ၂၄ နာရီပြည့် အထောက်အထားတင်ရန်</h3>
        {status.evidence_due.map((r,index)=><div key={r.id} className="mt-2 flex flex-wrap items-center gap-3 border-t border-slate-600 pt-2 text-sm">
          <div className="flex-1 min-w-0"><p className="break-all">{r.source_name} · {r.parcel_count} parcels</p><p className="text-slate-300">Due {dateTime(r.due_at)} (Myanmar)</p></div>
          {status.can_register&&<label className={button+" cursor-pointer"+(index===0?activeGuide("evidence"):"")} aria-current={index===0&&next==="evidence"?"step":undefined}>Upload evidence / အထောက်အထားတင်ရန်<input className="sr-only" type="file" disabled={busy} accept=".pdf,.png,.jpg,.jpeg,.xlsx" onChange={e=>{const f=e.target.files?.[0];e.target.value="";if(f)void uploadEvidence(r,f);}}/></label>}
        </div>)}
      </div>}
      {status.can_activate&&<DailyTrainingReadiness/>}
      {status.can_activate&&<form onSubmit={e=>configure(e)} className="mt-4 grid gap-2 border-t border-slate-600 pt-3 sm:grid-cols-2">
        <h3 className="font-semibold sm:col-span-2">Super Admin • Mandatory enforcement / မဖြစ်မနေ စတင်မည့်ရက်</h3>
        <label>Myanmar start date<input className={field} type="date" min={status.today} value={start} onChange={e=>setStart(e.target.value)} required disabled={busy}/></label>
        <label>Readiness decision / reason<input className={field} value={reason} onChange={e=>setReason(e.target.value)} minLength={8} maxLength={500} required disabled={busy}/></label>
        <button className={button} disabled={busy||!start||reason.trim().length<8}>Schedule mandatory enforcement</button>
        {status.starts_on&&<button type="button" className={button} disabled={busy||reason.trim().length<8} onClick={e=>configure(e,true)}>Pause enforcement / training</button>}
      </form>}
    </>}
  </section>;
}

