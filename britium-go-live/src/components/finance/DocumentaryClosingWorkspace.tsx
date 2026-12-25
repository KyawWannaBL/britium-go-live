import {useEffect,useMemo,useRef,useState} from "react";
import {Download,RefreshCw,FileUp,ShieldCheck,AlertTriangle} from "lucide-react";
import {supabase} from "@/integrations/supabase/client";

type Json=Record<string,unknown>;
type Case={id:string;source_key:string;category:string;title:string;amount_mmk:number|null;state:string;source_detail:Json;review_note:string|null;reviewer:string|null;reviewed_at:string|null};
type Doc={id:string;case_id:string;object_path:string;uploaded_by:string;note:string;created_at:string;bucket_id?:string;storage_path?:string|null;external_document_id?:string|null;display_name?:string|null};
type VerifiedDocument={id:string;workstream:string;reference:string;original_filename:string;verified_amount_mmk:number|null;existing_record_ref:string};
type Ref={source_key:string;kind:string;detail:Json};
type Audit={id:number;case_id:string|null;actor:string;action:string;note:string;created_at:string;detail:Json};
type Workspace={month:string;actor:string;can_approve:boolean;period:{state:string;submitted_by:string|null;submitted_at:string|null;approved_at:string|null;approval_snapshot:Json|null}|null;source:Json|null;cases:Case[];documents:Doc[];available_documents?:VerifiedDocument[];references:Ref[];audit:Audit[]};
const db=supabase as any;
const box="rounded-xl border border-slate-700 bg-[#10293e] p-4";
const btn="inline-flex items-center gap-2 rounded-lg border border-slate-600 px-3 py-2 text-sm font-semibold hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40";
const field="w-full rounded-lg border border-slate-600 bg-slate-950 px-3 py-2 text-sm text-white";
const bucket="financial-close-evidence";
const mime:Record<string,string>={pdf:"application/pdf",jpg:"image/jpeg",jpeg:"image/jpeg",png:"image/png",xlsx:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",xls:"application/vnd.ms-excel",csv:"text/csv"};
const label=(k:string)=>k.replaceAll("_"," ").replace(/^./,c=>c.toUpperCase());
const fmt=(v:unknown)=>v==null?"—":typeof v==="number"?v.toLocaleString("en-US",{maximumFractionDigits:2}):typeof v==="object"?JSON.stringify(v):String(v);
const money=(v:unknown)=>v==null?"—":Number(v).toLocaleString("en-US",{maximumFractionDigits:2})+" MMK";
const msg=(e:unknown)=>e&&typeof e==="object"&&"message" in e?String(e.message):String(e);
const today=()=>new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Yangon",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
export function monthCutoff(month:string,todayDate:string){
 const [y,m]=month.split("-").map(Number);const end=new Date(Date.UTC(y,m,0)).toISOString().slice(0,10);
 return end<todayDate?end:todayDate;
}
const val=(v:unknown):string|number|boolean|null=>v==null?null:typeof v==="number"||typeof v==="boolean"?v:typeof v==="object"?JSON.stringify(v):String(v);
function rowsFor(rows:Json[]){const headers=Array.from(new Set(rows.flatMap(x=>Object.keys(x))));return headers.length?[headers,...rows.map(r=>headers.map(h=>val(r[h])))]:[["No records"]]}
export function registerSheets(w:Workspace){
 return {
  "Read me":[["Control","Value"],["Month",w.month],["Evidence pack status",w.period?.state??"Not initialized"],["Scope","Documentary snapshot, not a payment instruction or ledger close. Amounts from different sources are not additive."],["Audit","Latest 200 audit events; full history retained in database."],["Actual P&L","Not certified; posted ledger statements and evidence review separate"]],
  "Monthly evidence":rowsFor(w.source?[w.source]:[]),
  "Exceptions":rowsFor(w.cases.map(c=>({...c,source_detail:JSON.stringify(c.source_detail)}))),
  "Evidence documents":rowsFor(w.documents),
  "Way evidence":rowsFor(w.references.filter(r=>r.kind==="WAY").map(r=>r.detail)),
  "Batch snapshot":rowsFor(w.references.filter(r=>r.kind==="BATCH").map(r=>r.detail)),
  "Payment match":rowsFor(w.references.filter(r=>r.kind==="PAYMENT").map(r=>r.detail)),
  "Allocation match":rowsFor(w.references.filter(r=>r.kind==="ALLOCATION").map(r=>r.detail)),
  "Audit latest":rowsFor(w.audit)
 };
}
export function statementSheets(data:any,month:string,cutoff:string,pack:string){
 if(data?.ok!==true||data?.profit_and_loss?.ok!==true||data?.balance_sheet?.ok!==true)throw Error("Authorized posted-ledger statements unavailable.");
 const pl=data.profit_and_loss,bs=data.balance_sheet,cf=data.cash_flow;
 return {
  "Basis":[["Control","Value"],["Period",month],["Cutoff",cutoff],["Evidence pack",pack],["Basis","Existing posted ledger; incomplete entity allocation and historical coverage. Not certified actual Britium Express statements."],["Cash movement","Gross cash-account debits and credits; transfers may be included. Not a classified cash-flow statement."],["Historical evidence","Not added to posted balances"]],
  "Posted P&L":[["Metric","MMK"],...["revenue","cogs","gross_profit","operating_expenses","net_profit"].map(k=>[k,val(pl[k])])],
  "P&L accounts":rowsFor(pl.rows??[]),
  "Posted balance sheet":[["Metric","MMK"],...["assets","liabilities","equity","current_earnings","liabilities_and_equity","difference"].map(k=>[k,val(bs[k])])],
  "BS accounts":rowsFor(bs.rows??[]),
  "Cash movement":[["Metric","MMK"],...["inflows","outflows","net_movement"].map(k=>[k,val(cf?.[k])])],
  "Cash accounts":rowsFor(cf?.rows??[]),
  "AR AP controls":rowsFor(data.receivables_payables?[data.receivables_payables]:[]),
  "Ledger review controls":rowsFor(data.controls?[data.controls]:[]),
  "Posted journal register":rowsFor(data.journal_register?.rows??[])
 };
}
async function downloadSheets(sheets:Record<string,(string|number|boolean|null)[][]>,name:string){
 const XLSX=await import("xlsx");const wb=XLSX.utils.book_new();
 for(const [title,rows] of Object.entries(sheets)){const ws=XLSX.utils.aoa_to_sheet(rows);ws["!cols"]=(rows[0]??[]).map((h,i)=>({wch:Math.min(55,Math.max(15,String(h??"").length+3,...rows.slice(1,30).map(r=>String(r[i]??"").length+2)))}));XLSX.utils.book_append_sheet(wb,ws,title)}
 XLSX.writeFile(wb,name);
}
export default function DocumentaryClosingWorkspace({initialMonth}: {initialMonth?:string|null}={}){
 const [month,setMonth]=useState(initialMonth&&/^\d{4}-\d{2}$/.test(initialMonth)?initialMonth:today().slice(0,7));
 const [data,setData]=useState<Workspace|null>(null),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false);
 const [error,setError]=useState(""),[info,setInfo]=useState(""),[refresh,setRefresh]=useState(0);
 const [tab,setTab]=useState<"cases"|"refs"|"audit">("cases"),[search,setSearch]=useState(""),[filter,setFilter]=useState("ALL"),[page,setPage]=useState(1);
 const [selected,setSelected]=useState(""),[note,setNote]=useState(""),[periodNote,setPeriodNote]=useState(""),[file,setFile]=useState<File|null>(null),[pendingPath,setPendingPath]=useState(""),[linkedDocument,setLinkedDocument]=useState("");
 const lock=useRef(false),fileInput=useRef<HTMLInputElement>(null);
 const monthStart=month+"-01";const todayDate=today();const valid=/^\d{4}-\d{2}$/.test(month)&&month<=todayDate.slice(0,7);
 useEffect(()=>{let alive=true;setLoading(true);setError("");setData(null);if(!valid){setLoading(false);return}
 void (async()=>{try{const r=await db.rpc("be_close_review_workspace_v1",{p_month:monthStart});if(r.error)throw r.error;if(alive)setData(r.data as Workspace)}catch(e){if(alive)setError(msg(e))}finally{if(alive)setLoading(false)}})();
 return ()=>{alive=false}},[monthStart,refresh,valid]);
 const choose=(id:string)=>{setSelected(id);setNote("");setFile(null);setPendingPath("");setLinkedDocument("");if(fileInput.current)fileInput.current.value=""};
 const active=data?.cases.find(c=>c.id===selected);
 const docs=data?.documents.filter(d=>d.case_id===selected)??[];
 const open=data?.period?.state==="OPEN";
 const openCount=data?.cases.filter(c=>c.state!=="VERIFIED").length??0;
 const visible=useMemo(()=>{const list=tab==="cases"?(data?.cases??[]).filter(c=>!c.source_key.startsWith("CHECK:")):tab==="refs"?(data?.references??[]):(data?.audit??[]);return list.filter(x=>(filter==="ALL"||("state" in x?x.state===filter:"kind" in x?x.kind===filter:true))&&JSON.stringify(x).toLowerCase().includes(search.trim().toLowerCase()))},[data,tab,filter,search]);
 const pageCount=Math.max(1,Math.ceil(visible.length/25)),currentPage=Math.min(page,pageCount),shown=visible.slice((currentPage-1)*25,currentPage*25);
 const run=async(fn:()=>Promise<void>)=>{if(lock.current)return;lock.current=true;setBusy(true);setError("");setInfo("");try{await fn()}catch(e){setError(msg(e))}finally{lock.current=false;setBusy(false)}};
 const mutate=async(action:string,remark:string,caseId:string|null=null,path:string|null=null)=>{const r=await db.rpc("be_close_review_action_v1",{p_month:monthStart,p_action:action,p_case:caseId,p_note:remark,p_path:path});if(r.error)throw r.error;if(!r.data?.ok)throw Error("Action not accepted");setInfo(action==="APPROVE"?"Evidence pack approved. Live accounting period remains unchanged.":"Documentary workflow updated.");setRefresh(x=>x+1)};
 const act=(action:string)=>void run(async()=>{await mutate(action,periodNote);setPeriodNote("")});
 const caseAct=(action:string)=>void run(async()=>{if(!active)return;await mutate(action,note,active.id);setNote("")});
 const attach=()=>void run(async()=>{if(!active||!data)return;if(note.trim().length<8)throw Error("Enter detailed supporting document remarks.");
 let path=pendingPath;
 if(!path){if(!file)throw Error("Select a supporting document.");const ext=file.name.split(".").pop()?.toLowerCase()??"";if(!mime[ext]||file.size<=0||file.size>15728640)throw Error("Select PDF, PNG, JPEG, XLS/XLSX or CSV up to 15 MB.");
 const basename=file.name.replace(/[^a-zA-Z0-9_.-]/g,"_").replaceAll("..","_").slice(-100);
 path=active.id+"/"+data.actor+"/"+crypto.randomUUID()+"-"+basename;
 const r=await supabase.storage.from(bucket).upload(path,file,{upsert:false,contentType:mime[ext]});if(r.error)throw r.error;setPendingPath(path);
 }
 // Failed registration keeps the uploaded path for retry, instead of uploading another copy.
 await mutate("ATTACH",note,active.id,path);setPendingPath("");setFile(null);setNote("");if(fileInput.current)fileInput.current.value="";
 });
 const linkDocument=()=>void run(async()=>{if(!active||!linkedDocument)return;await mutate("LINK_DOCUMENT",note,active.id,linkedDocument);setLinkedDocument("");setNote("")});
 const downloadDoc=(d:Doc)=>void run(async()=>{const r=await supabase.storage.from(d.bucket_id??bucket).download(d.storage_path??d.object_path);if(r.error||!r.data)throw r.error??Error("Evidence unavailable");const url=URL.createObjectURL(r.data);const a=document.createElement("a");a.href=url;a.download=d.display_name??d.object_path.split("/").pop()??"evidence";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)});
 const downloadRegister=()=>void run(async()=>{if(!data)return;await downloadSheets(registerSheets(data),"Britium_Documentary_Register_"+month+".xlsx")});
 const downloadStatements=()=>void run(async()=>{if(!data)return;const cutoff=monthCutoff(month,todayDate);const r=await db.rpc("be_accounting_periodic_report_v2",{p_from:monthStart,p_to:cutoff});if(r.error)throw r.error;await downloadSheets(statementSheets(r.data,month,cutoff,data.period?.state??"OPEN"),"Britium_Posted_Ledger_Statements_"+month+".xlsx")});
 return <section className="space-y-4" aria-label="Documentary closing workspace">
 <div className={box}><div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-xl font-bold text-sky-100">Financial close · evidence &amp; approvals</h2><p className="mt-1 text-sm text-slate-300">လစဉ် စာရင်းပိတ် စစ်ဆေးခြင်း — verify supporting records before an independent approval. No payments, journal postings or live ledger locks are created here.</p></div><label className="text-sm text-slate-300">Review month<input aria-label="Closing workspace month" type="month" max={todayDate.slice(0,7)} value={month} className={field} disabled={busy||!!pendingPath} onChange={e=>{setMonth(e.target.value);choose("");setSearch("");setFilter("ALL");setPage(1);setPeriodNote("")}}/></label></div>
 <div className="mt-4 flex flex-wrap gap-2"><button className={btn} disabled={busy||loading} onClick={()=>{setInfo("");setRefresh(x=>x+1)}}><RefreshCw size={16}/>Refresh</button><button className={btn} disabled={busy||loading||!data} onClick={downloadRegister}><Download size={16}/>Download evidence register</button><button className={btn} disabled={busy||loading||!data} onClick={downloadStatements}><Download size={16}/>Download posted financial statements</button></div>
 <p className="mt-2 text-xs text-amber-200">Statements are partial posted-ledger reports, not certified Express results. Merchant COD and source estimates are kept separate; cash movement is not a classified cash-flow statement.</p></div>
 {error&&<div role="alert" className="rounded-lg border border-rose-500/60 bg-rose-950/40 p-3 text-sm text-rose-200">{error}</div>}
 {info&&<p role="status" className="rounded-lg border border-emerald-700 p-3 text-sm text-emerald-200">{info}</p>}
 {loading?<p role="status" className={box}>Loading authorized closing evidence…</p>:data?<><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
 {[[ "Evidence pack",data.period?.state??"NOT STARTED"],["Open cases",openCount],["Verified cases",data.cases.length-openCount],["Source cross-references",data.references.length]].map(([t,v])=><div className={box} key={t}><p className="text-xs text-slate-300">{t}</p><p className="mt-1 text-2xl font-bold text-white">{v}</p></div>)}</div>
 {data.source&&<div className={box}><h3 className="font-semibold text-sky-200">Documentary evidence snapshot • {String(data.source.review_as_of??"")}</h3><div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{[["Classified non-payroll",money(data.source.initial_mmk)],["Additional cost evidence",money(data.source.additional_mmk)],["Held cashbook rows",fmt(data.source.held_count)],["Corroborated active Ways",fmt(data.source.way_count)],["Matched department payments",money(data.source.matched_department_payment_mmk)],["System-confirmed payments",money(data.source.system_confirmed_paid_mmk)]].map(([t,v])=><div key={t}><span className="text-xs text-slate-400">{t}</span><p className="text-sm font-semibold">{v}</p></div>)}</div><p className="mt-3 text-xs text-slate-400">Source register snapshot; zero counts outside active settlement scope do not establish absence of debt. Cases are not additive expense or payable entries.</p></div>}
 <div className={box}><h3 className="flex items-center gap-2 font-semibold text-sky-200"><ShieldCheck size={18}/>Monthly evidence approval</h3><p className="mt-2 text-sm text-slate-300">Complete eight recurring Monthly Verification Tasks above and independently verify the imported exceptions. The month must be complete before submission. A different ledger administrator approves after checking pending accounting events. This approves the evidence pack only; the accounting-period close remains separate.</p>
 {data.period?.submitted_at&&<p className="mt-2 text-xs text-slate-400">Submitted: {data.period.submitted_at} {data.period.approved_at?" · Approved: "+data.period.approved_at:""}</p>}
 <textarea aria-label="Monthly approval remarks" className={field+" mt-3"} rows={2} maxLength={2000} value={periodNote} onChange={e=>setPeriodNote(e.target.value)} placeholder="Detailed remarks / verification reference"/>
 <div className="mt-2 flex flex-wrap gap-2">{!data.period?<button className={btn} disabled={busy||periodNote.trim().length<8} onClick={()=>act("INIT")}>Initialize month</button>:open?<button className={btn} disabled={busy||openCount>0||month===todayDate.slice(0,7)||periodNote.trim().length<8} onClick={()=>act("SUBMIT")}>Submit evidence pack</button>:<>{data.period.state==="SUBMITTED"&&<button className={btn} disabled={busy||!data.can_approve||data.period.submitted_by===data.actor||periodNote.trim().length<8} onClick={()=>act("APPROVE")}>Approve evidence pack</button>}<button className={btn} disabled={busy||!data.can_approve||periodNote.trim().length<8} onClick={()=>act("REOPEN")}>Return / reopen for review</button></>}</div>
 {openCount>0&&<p className="mt-2 text-xs text-amber-200"><AlertTriangle size={14} className="inline"/> {openCount} case(s) remain unresolved. No payout or ledger close is authorized by this screen.</p>}</div>
 <div className={box}><div className="flex flex-wrap items-center gap-2">{(["cases","refs","audit"] as const).map(t=><button key={t} className={btn+(tab===t?" bg-sky-800/50 border-sky-500":"")} disabled={busy} onClick={()=>{setTab(t);setFilter("ALL");setSearch("");setPage(1)}}>{t==="cases"?"Exception management":t==="refs"?"Source register":"Audit history (latest 200)"}</button>)}</div>
 <div className="mt-3 flex flex-wrap gap-2"><input aria-label="Search close review" className={field+" max-w-md"} value={search} onChange={e=>{setSearch(e.target.value);setPage(1)}} placeholder="Search Way, batch, source row, issue…"/>{tab!=="audit"&&<select aria-label="Filter reconciliation rows" value={filter} className={field+" max-w-[200px]"} onChange={e=>{setFilter(e.target.value);setPage(1)}}>{(tab==="cases"?["ALL","OPEN","EVIDENCE_READY","VERIFIED"]:["ALL","WAY","BATCH","PAYMENT","ALLOCATION"]).map(v=><option key={v}>{v}</option>)}</select>}</div>
 <div className="mt-3 overflow-x-auto"><table className="w-full text-left text-sm"><thead className="text-xs text-slate-300"><tr>{(tab==="cases"?["Source / exception","Category","Amount (source MMK)","Review state","Action"]:tab==="refs"?["Reference","Kind","Reference detail"]:["Date","Action","Remarks"]).map(s=><th key={s} className="px-2 py-2">{s}</th>)}</tr></thead><tbody>{shown.map(x=>"title" in x?<tr key={x.id} className="border-t border-slate-700"><td className="px-2 py-3">{x.title}<span className="block text-xs text-slate-400">{x.source_key}</span></td><td className="px-2 py-3">{label(x.category)}</td><td className="whitespace-nowrap px-2 py-3">{money(x.amount_mmk)}</td><td className="px-2 py-3">{x.state}</td><td className="px-2 py-3"><button type="button" className={btn} disabled={busy||!!pendingPath} onClick={()=>choose(x.id)}>Review</button></td></tr>:"kind" in x?<tr key={x.source_key} className="border-t border-slate-700"><td className="px-2 py-3">{x.source_key}</td><td className="px-2 py-3">{x.kind}</td><td className="px-2 py-3"><details><summary className="cursor-pointer">View source detail</summary><dl>{Object.entries(x.detail).map(([k,v])=><div className="grid grid-cols-2 gap-2 py-1" key={k}><dt className="text-slate-400">{label(k)}</dt><dd className="break-all">{fmt(v)}</dd></div>)}</dl></details></td></tr>:<tr key={x.id} className="border-t border-slate-700"><td className="px-2 py-3">{x.created_at}</td><td className="px-2 py-3">{x.action}</td><td className="px-2 py-3">{x.note}</td></tr>)}</tbody></table>{!shown.length&&<p className="p-3 text-sm text-slate-400">No matching rows.</p>}</div>
 <div className="mt-3 flex items-center justify-between gap-2 text-xs text-slate-300"><span>{visible.length} rows · page {currentPage} of {pageCount}</span><div className="flex gap-2"><button className={btn} disabled={currentPage===1} onClick={()=>setPage(currentPage-1)}>Previous</button><button className={btn} disabled={currentPage===pageCount} onClick={()=>setPage(currentPage+1)}>Next</button></div></div></div>
 {active&&<div className={box} aria-label="Selected exception"><div className="flex items-center justify-between"><h3 className="font-bold text-sky-200">{active.title} · {active.state}</h3><button className={btn} disabled={busy||!!pendingPath} onClick={()=>choose("")}>Close detail</button></div><dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2">{Object.entries(active.source_detail).map(([k,v])=><div key={k}><dt className="text-xs text-slate-400">{label(k)}</dt><dd className="break-words">{fmt(v)}</dd></div>)}</dl>
 <h4 className="mt-4 text-sm font-semibold">Supporting documents ({docs.length})</h4>{docs.map(d=><div key={d.id} className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-700 p-2"><div className="min-w-0 text-sm break-all">{d.display_name??d.object_path.split("/").pop()}{d.external_document_id?" · Linked from Finance screen":""}<p className="text-xs text-slate-400">{d.note} · {d.created_at}</p></div><button className={btn} disabled={busy} onClick={()=>downloadDoc(d)}>Download</button></div>)}
 {active.review_note&&<p className="mt-3 text-sm">Latest review: {active.review_note}</p>}
 {open&&<><textarea aria-label="Evidence review remarks" className={field+" mt-3"} rows={3} placeholder="Document reference, verification result and detailed remarks" value={note} onChange={e=>setNote(e.target.value)} maxLength={2000}/>
 {active.state!=="VERIFIED"&&<div className="mt-3 flex flex-wrap items-center gap-2"><input ref={fileInput} aria-label="Upload supporting document" type="file" disabled={busy||!!pendingPath} accept=".pdf,.jpg,.jpeg,.png,.xls,.xlsx,.csv" onChange={e=>setFile(e.target.files?.[0]??null)}/><button className={btn} disabled={busy||(!file&&!pendingPath)||note.trim().length<8} onClick={attach}><FileUp size={16}/>{pendingPath?"Retry evidence registration":"Upload & register evidence"}</button></div>}
 {active.state!=="VERIFIED"&&<div className="mt-3 rounded-lg border border-slate-600 p-3"><label className="text-sm">Reuse an independently verified document from the related Finance screens<select aria-label="Existing verified Finance document" className={field+" mt-1"} disabled={busy||!!pendingPath} value={linkedDocument} onChange={e=>setLinkedDocument(e.target.value)}><option value="">Select same-month verified document</option>{(data.available_documents??[]).filter(d=>!docs.some(x=>x.external_document_id===d.id)).map(d=><option key={d.id} value={d.id}>{d.original_filename} · {label(d.workstream)} · {d.reference} · {money(d.verified_amount_mmk)}</option>)}</select></label><button className={btn+" mt-2"} disabled={busy||!!pendingPath||!linkedDocument||note.trim().length<8} onClick={linkDocument}>Link verified document (no re-upload)</button><p className="mt-1 text-xs text-slate-400">Confirm the document supports this exact case. Linking does not create a second file or accounting entry.</p></div>}
 <div className="mt-3 flex flex-wrap gap-2"><button className={btn} disabled={busy||active.state!=="EVIDENCE_READY"||docs.some(d=>d.uploaded_by===data.actor)||note.trim().length<8} onClick={()=>caseAct("VERIFY")}>Independently verify</button><button className={btn} disabled={busy||active.state==="OPEN"||note.trim().length<8} onClick={()=>caseAct("RETURN_CASE")}>Return for correction</button></div><p className="mt-2 text-xs text-slate-400">Uploader cannot verify their own case. Uploading evidence does not post a payment or expense.</p></>}</div>}
 </>:!error&&<p className={box}>Select a valid review month.</p>}
 </section>;
}

