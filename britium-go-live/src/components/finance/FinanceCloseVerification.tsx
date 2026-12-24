import {useCallback,useEffect,useState} from "react";
import {supabase} from "@/integrations/supabase/client";
type Task={id:string;task:string;sheet:string;action:string;proof:string;owner_label:string;due:string;review_label:string;accept:string;dependency_label:string;dependencies:string[];priority:string;assignee:string|null;reviewer:string|null;status:string;notes:string;reference:string;review_notes:string;submitted_at:string|null;approved_at:string|null};
type Person={uid:string;label:string;role:string};
type Evidence={id:string;file_name:string;object_path:string;created_at:string;uploaded_by:string};
type Event={id:number;actor:string;action:string;old_status:string;new_status:string;created_at:string};
const LABEL:Record<string,string>={PENDING:"စောင့်ဆိုင်းဆဲ",IN_PROGRESS:"ဆောင်ရွက်ဆဲ",BLOCKED:"အခက်အခဲရှိ",SUBMITTED:"စိစစ်ရန်တင်ပြီး",RETURNED:"ပြန်လည်ပြင်ဆင်ရန်",APPROVED:"အတည်ပြုပြီး"};
const REVIEWER_ROLES=["superadmin","super_admin","finance","finance_user","finance_admin","finance_manager","accountant","branch_finance","branch_accountant","finm","bil","ar"];
const db=supabase as any;
const bucket="be-finance-close-evidence-v1";
const cls="rounded-lg border border-slate-600 bg-slate-900 px-3 py-2 text-slate-100";
const btn="rounded-lg border border-teal-600 bg-teal-800 px-3 py-2 text-sm font-semibold text-white disabled:opacity-40";
function fail(r:any){if(r.error)throw r.error;return r.data;}
function message(e:unknown){return typeof e==="object"&&e&&"message" in e?String(e.message):String(e);}
export default function FinanceCloseVerification(){
 const [context,setContext]=useState<{uid:string;admin:boolean}|null>(null);
 const [tasks,setTasks]=useState<Task[]>([]),[people,setPeople]=useState<Person[]>([]);
 const [selected,setSelected]=useState(""),[filter,setFilter]=useState("ALL"),[search,setSearch]=useState("");
 const [busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const [assignee,setAssignee]=useState(""),[reviewer,setReviewer]=useState("");
 const [notes,setNotes]=useState(""),[reference,setReference]=useState(""),[reviewNote,setReviewNote]=useState("");
 const [evidence,setEvidence]=useState<Evidence[]>([]),[events,setEvents]=useState<Event[]>([]);
 const [file,setFile]=useState<File|null>(null),[retry,setRetry]=useState<{id:string;path:string;name:string}|null>(null);
 const [checked,setChecked]=useState(false);
 const t=tasks.find(x=>x.id===selected);
 const load=useCallback(async()=>{
   const c=fail(await db.rpc("be_fc_context_v1"));setContext(c);
   const rows:Task[]=fail(await db.from("be_fc_tasks_v1").select("*").order("id"))??[];
   setTasks(rows);setSelected(v=>rows.some(x=>x.id===v)?v:rows[0]?.id??"");
   setPeople(c.admin?fail(await db.rpc("be_fc_people_v1"))??[]:[]);
 },[]);
 useEffect(()=>{let ignore=false;setBusy(true);load().catch(e=>{if(!ignore)setError(message(e));}).finally(()=>{if(!ignore)setBusy(false);});return()=>{ignore=true;};},[load]);
 useEffect(()=>{
   setAssignee(t?.assignee??"");setReviewer(t?.reviewer??"");setNotes(t?.notes??"");setReference(t?.reference??"");setReviewNote(t?.review_notes??"");setChecked(false);
 },[t?.id,t?.assignee,t?.reviewer,t?.notes,t?.reference,t?.review_notes,t?.status]);
 useEffect(()=>{setFile(null);},[t?.id]);
 useEffect(()=>{
   let ignore=false;setEvidence([]);setEvents([]);
   if(t){Promise.all([db.from("be_fc_evidence_v1").select("*").eq("task_id",t.id).order("created_at"),db.from("be_fc_audit_v1").select("*").eq("task_id",t.id).order("created_at",{ascending:false})]).then(([a,b])=>{if(!ignore){setEvidence(fail(a)??[]);setEvents(fail(b)??[]);}}).catch(e=>{if(!ignore)setError(message(e));});}
   return()=>{ignore=true;};
 },[t]);
 async function run(fn:()=>Promise<void>){setBusy(true);setError("");setNotice("");try{await fn();await load();setNotice("မှတ်တမ်းတင်ပြီးပါပြီ။");}catch(e){setError(message(e));}finally{setBusy(false);}}
 const canEdit=!!t&&context?.uid===t.assignee&&["PENDING","IN_PROGRESS","RETURNED","BLOCKED"].includes(t.status);
 const canReview=!!t&&context?.uid===t.reviewer&&t.status==="SUBMITTED"&&t.assignee!==t.reviewer;
 const canAssign=!!t&&context?.admin&&["PENDING","IN_PROGRESS","RETURNED","BLOCKED"].includes(t.status);
 const label=(uid:string|null)=>uid?(people.find(p=>p.uid===uid)?.label??(uid===context?.uid?"မိမိအကောင့်":"တာဝန်ပေးအပ်ပြီး")):"မသတ်မှတ်ရသေး";
 const visible=tasks.filter(x=>(filter==="ALL"||x.status===filter)&&[x.id,x.task,x.owner_label,x.sheet].join(" ").toLowerCase().includes(search.toLowerCase()));
 const overdueDate=new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Yangon",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
 function transition(action:string){if(!t)return;const review=action==="APPROVE"||action==="RETURN";void run(async()=>{fail(await db.rpc("be_fc_transition_v1",{p_id:t.id,p_action:action,p_notes:review?reviewNote:notes,p_reference:review?"":reference}));});}
 async function upload(){if(!t||!context||!file)return;const f=file;await run(async()=>{
   if(f.size>20*1024*1024||!(/\.(pdf|png|jpe?g|webp|xlsx|xls|docx|csv|txt)$/i.test(f.name)))throw Error("ခွင့်ပြုထားသော PDF၊ ဓာတ်ပုံ၊ Excel၊ Word၊ CSV/TXT (20 MB အထိ) သာ တင်ပါ။");
   const ext=f.name.split(".").pop()?.toLowerCase()??"bin";const path=t.id+"/"+context.uid+"/"+crypto.randomUUID()+"."+ext;
   fail(await db.storage.from(bucket).upload(path,f,{upsert:false}));
   setRetry({id:t.id,path,name:f.name});
   fail(await db.rpc("be_fc_attach_v1",{p_id:t.id,p_path:path,p_name:f.name}));setRetry(null);setFile(null);
 });}
 async function download(e:Evidence){setError("");try{const blob=fail(await db.storage.from(bucket).download(e.object_path));const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download=e.file_name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch(err){setError(message(err));}}
 return <section className="rounded-xl border border-slate-700 bg-slate-950 p-4 text-slate-100 space-y-4" style={{fontFamily:"Pyidaungsu, 'Noto Sans Myanmar', sans-serif",fontSize:13}}>
   <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-xl font-bold text-teal-300">ဘဏ္ဍာရေးစာရင်းပိတ် စိစစ်မှု (FC-01 – FC-24)</h2><p className="mt-2 text-slate-300">တာဝန်ပေးအပ် → အထောက်အထားတင် → သီးခြားစိစစ် → အတည်ပြု။ ဤလုပ်ငန်းစဉ်က GL၊ COD၊ ငွေရှင်းစာရင်း သို့မဟုတ် လစဉ်စာရင်းပိတ်မှုကို အလိုအလျောက် မပြောင်းလဲပါ။</p></div><button className={btn} disabled={busy} onClick={()=>void run(async()=>{})}>ပြန်လည်ကြည့်ရှုရန်</button></div>
   {error&&<div role="alert" className="rounded border border-red-500 bg-red-950 p-3">လုပ်ဆောင်မှု မပြီးမြောက်ပါ — {error}</div>}
   {notice&&<div role="status" className="rounded border border-teal-700 p-3">{notice}</div>}
   {busy&&!context&&<p>အသုံးပြုခွင့် စိစစ်နေပါသည်…</p>}
   {context&&<div className="grid grid-cols-2 gap-2 md:grid-cols-4">{[["မြင်ခွင့်ရှိသောတာဝန်",tasks.length],["အတည်ပြုပြီး",tasks.filter(x=>x.status==="APPROVED").length],["စိစစ်ရန်တင်ပြီး",tasks.filter(x=>x.status==="SUBMITTED").length],["သတ်မှတ်ရက်ကျော်",tasks.filter(x=>x.status!=="APPROVED"&&x.due<overdueDate).length]].map(([k,v])=><div key={k} className="rounded-lg border border-slate-700 p-3"><div className="text-slate-300">{k}</div><strong className="text-2xl">{v}</strong></div>)}</div>}
   {context&&!tasks.length&&<p>တာဝန်ပေးအပ်ထားသော စာရင်းမရှိသေးပါ။ သက်ဆိုင်ရာ Super Admin ထံ ဆက်သွယ်ပါ။</p>}
   {!!tasks.length&&<div className="grid gap-4 xl:grid-cols-[minmax(300px,1fr)_minmax(430px,2fr)]">
     <div className="space-y-2"><input className={cls+" w-full"} placeholder="FC နံပါတ် / စာရင်း / တာဝန်ခံ ရှာရန်" value={search} onChange={e=>setSearch(e.target.value)}/><select aria-label="အခြေအနေ" className={cls+" w-full"} value={filter} onChange={e=>setFilter(e.target.value)}><option value="ALL">အခြေအနေအားလုံး</option>{Object.entries(LABEL).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select>
       <div className="max-h-[600px] space-y-2 overflow-auto">{visible.map(x=><button key={x.id} type="button" disabled={busy} onClick={()=>setSelected(x.id)} className={"w-full rounded-lg border p-3 text-left "+(selected===x.id?"border-teal-400 bg-teal-950":"border-slate-700 bg-slate-900")}><div className="font-semibold">{x.id} — {x.task}</div><div className="mt-1 text-slate-300">{x.owner_label}</div><div className="mt-1 flex flex-wrap justify-between gap-2"><span className={x.due<overdueDate&&x.status!=="APPROVED"?"text-red-300":"text-slate-300"}>{x.due}</span><span className={x.status==="APPROVED"?"text-emerald-300":"text-amber-200"}>{LABEL[x.status]}</span></div></button>)}</div>
     </div>
     {t&&<div className="space-y-4 rounded-lg border border-slate-700 p-4">
       <div><h3 className="text-lg font-bold">{t.id} — {t.task}</h3><p className="text-slate-300">{t.priority} · {t.due} · {LABEL[t.status]}</p></div>
       <dl className="grid gap-2"><dt className="font-bold text-teal-200">Master Workbook အညွှန်း</dt><dd>{t.sheet}</dd><dt className="font-bold text-teal-200">ဆောင်ရွက်ရန်</dt><dd>{t.action}</dd><dt className="font-bold text-teal-200">လိုအပ်သော သက်သေခံစာရွက်စာတမ်း</dt><dd>{t.proof}</dd><dt className="font-bold text-teal-200">အတည်ပြုရန် သတ်မှတ်ချက်</dt><dd>{t.accept}</dd><dt className="font-bold text-teal-200">ကြိုတင်ပြီးစီးရန်</dt><dd>{t.dependency_label}</dd><dt className="font-bold text-teal-200">တာဝန်ခံ / စိစစ်သူ</dt><dd>{t.owner_label} — {label(t.assignee)}<br/>{t.review_label} — {label(t.reviewer)}</dd></dl>
       {canAssign&&<div className="space-y-2 rounded border border-slate-700 p-3"><h4 className="font-semibold">Super Admin — အကောင့်အတည်ပြု၍ တာဝန်ပေးရန်</h4>{t.id==="FC-24"&&<p className="text-amber-200">MD အဖြစ် အတည်ပြုထားသူ၏ Super Admin အကောင့်သာ နောက်ဆုံးစိစစ်သူအဖြစ် ရွေးပါ။</p>}
         <label className="block">တာဝန်ခံ <select className={cls+" w-full"} value={assignee} onChange={e=>setAssignee(e.target.value)}><option value="">အကောင့်ရွေးပါ</option>{people.map(p=><option key={p.uid} value={p.uid}>{p.label} ({p.role})</option>)}</select></label>
         <label className="block">သီးခြားစိစစ်သူ <select className={cls+" w-full"} value={reviewer} onChange={e=>setReviewer(e.target.value)}><option value="">အကောင့်ရွေးပါ</option>{people.filter(p=>REVIEWER_ROLES.includes(p.role)&&p.uid!==assignee&&(t.id!=="FC-24"||["superadmin","super_admin"].includes(p.role))).map(p=><option key={p.uid} value={p.uid}>{p.label} ({p.role})</option>)}</select></label>
         <button className={btn} disabled={busy||!assignee||!reviewer||assignee===reviewer} onClick={()=>void run(async()=>{fail(await db.rpc("be_fc_assign_v1",{p_id:t.id,p_assignee:assignee,p_reviewer:reviewer}));})}>တာဝန်ပေးအပ်ရန်</button></div>}
       <div className="space-y-2 rounded border border-slate-700 p-3"><h4 className="font-semibold">အထောက်အထားနှင့် မှတ်တမ်း</h4>
         {evidence.length===0&&<p className="text-slate-300">ဖိုင်မတင်ရသေးပါ။</p>}
         {evidence.map(e=><div key={e.id} className="flex flex-wrap items-center justify-between gap-2"><span className="break-all">{e.file_name}</span><button className={btn} onClick={()=>void download(e)}>ဖိုင်ကြည့်ရန်</button></div>)}
         {canEdit&&<><input key={t.id} type="file" accept=".pdf,.jpg,.jpeg,.png,.webp,.xlsx,.xls,.docx,.csv,.txt" aria-label="အထောက်အထားဖိုင်" onChange={e=>setFile(e.target.files?.[0]??null)}/><button className={btn} disabled={busy||!file||!!retry} onClick={()=>void upload()}>ဖိုင်တင်ရန်</button>{retry?.id===t.id&&<button className={btn} disabled={busy} onClick={()=>void run(async()=>{fail(await db.rpc("be_fc_attach_v1",{p_id:t.id,p_path:retry.path,p_name:retry.name}));setRetry(null);})}>တင်ထားသောဖိုင် မှတ်ပုံတင်ရန် ပြန်ကြိုးစားပါ</button>}</>}
         <label className="block">ဆောင်ရွက်ချက်၊ ကွာခြားချက်နှင့် ကိန်းဂဏန်း <textarea rows={4} className={cls+" w-full"} disabled={!canEdit||busy} value={notes} onChange={e=>setNotes(e.target.value)}/></label>
         <label className="block">GL / Voucher / Bank / Way ID အထောက်အထားအညွှန်း <input className={cls+" w-full"} disabled={!canEdit||busy} value={reference} onChange={e=>setReference(e.target.value)}/></label>
         {canEdit&&<div className="flex flex-wrap gap-2"><button className={btn} disabled={busy} onClick={()=>transition("SAVE")}>မူကြမ်းသိမ်းရန်</button><button className={btn} disabled={busy||!notes.trim()} onClick={()=>transition("BLOCK")}>အခက်အခဲတင်ပြရန်</button><button className={btn} disabled={busy||!notes.trim()||!reference.trim()||!evidence.length||!!retry} onClick={()=>transition("SUBMIT")}>စိစစ်ရန်တင်ရန်</button></div>}
       </div>
       <div className="space-y-2 rounded border border-slate-700 p-3"><h4 className="font-semibold">သီးခြားစိစစ်မှု / အတည်ပြုချက်</h4><label className="block">စိစစ်မှုတွေ့ရှိချက် <textarea className={cls+" w-full"} rows={3} value={reviewNote} disabled={!canReview||busy} onChange={e=>setReviewNote(e.target.value)}/></label>
         {canReview&&<><label className="flex gap-2"><input type="checkbox" checked={checked} onChange={e=>setChecked(e.target.checked)}/>လိုအပ်သောစာရွက်စာတမ်း၊ ကွာခြားချက်၊ သတ်မှတ်ချက်များအား စိစစ်ပြီးဖြစ်ပါသည်။</label><div className="flex gap-2"><button className={btn} disabled={busy||!reviewNote.trim()} onClick={()=>transition("RETURN")}>ပြန်ပြင်ရန်</button><button className={btn} disabled={busy||!checked||!reviewNote.trim()} onClick={()=>transition("APPROVE")}>အတည်ပြုရန်</button></div></>}
         {t.approved_at&&<p className="text-emerald-300">အတည်ပြုရက်: {new Date(t.approved_at).toLocaleString("en-GB",{timeZone:"Asia/Yangon"})}</p>}</div>
       <details><summary className="cursor-pointer font-semibold">လုပ်ဆောင်မှုမှတ်တမ်း ({events.length})</summary><div className="mt-2 space-y-2">{events.map(e=><div key={e.id} className="border-b border-slate-700 pb-2">{new Date(e.created_at).toLocaleString("en-GB",{timeZone:"Asia/Yangon"})} · {label(e.actor)} · {e.action}: {LABEL[e.old_status]} → {LABEL[e.new_status]}</div>)}</div></details>
     </div>}
   </div>}
 </section>;
}
