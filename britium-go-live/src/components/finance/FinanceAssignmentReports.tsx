import {useEffect,useMemo,useRef,useState} from "react";
import * as XLSX from "xlsx";
import {supabase} from "@/integrations/supabase/client";
import {Download,RefreshCw,Save,Upload,FileCheck2} from "lucide-react";
import {specs,editable,inputType,inputOptions,convertInput,validatePatch,wayKey,type Kind,type Patch} from "./financeAssignmentModel";

import {originalHashes,decode,verifyBook,rawValue,cellText,applyPatch} from "./financeAssignmentWorkbook";
import {uatTemplateBase64} from "./uatFinanceFixtures";
const db=supabase as any;
const T="be_finance_assignment_templates_v1",D="be_finance_assignment_drafts_v1";
const MAX=3*1024*1024, PAGE=25;
const btn="inline-flex items-center gap-2 rounded-lg border border-slate-600 px-3 py-2 text-sm font-semibold hover:bg-slate-700 disabled:opacity-40";
const field="rounded-lg border border-slate-500 bg-slate-950 px-3 py-2 text-sm text-white";
const err=(e:unknown)=>e&&typeof e==="object"&&"message" in e?String(e.message):String(e);
const fileNames:Record<Kind,string>={reports:"UAT_Finance_Practice_Reports.xlsx",questions:"UAT_Finance_Practice_Questions.xlsx"};
const titles:Record<Kind,string>={reports:"Finance reports & evidence / အစီရင်ခံစာများ",questions:"104-question response / မေးခွန်း ၁၀၄ ခု"};
type Template={kind:Kind;source_name:string;source_b64:string;source_sha256:string;uploaded_at:string};
type Draft={revision:number;patch:Patch;created_at:string;created_by:string};
type Source={name:string;basis:string;rows:Record<string,unknown>[];loadedAt:string};
async function getSource(name:string,from:string,to:string):Promise<Source>{
 let rows:Record<string,unknown>[]=[],basis="";
 if(name==="Finance settled"){
  const {data,error}=await db.rpc("be_finance_daily_settled_events_v1",{p_from:from,p_to:to});
  if(error||!data?.ok||!Array.isArray(data.rows))throw Error(error?.message||"UAT settlement data unavailable");
  rows=data.rows.map((r:any)=>Object.fromEntries(["settlement_work_date","delivery_way_id","wayplan_id","settled_amount","expected_cod","settlement_reference","cashier_actual_mmk","cashier_receipt_date","cashier_receipt_id","data_entry_registered_mmk","reconciliation_status"].map(k=>[k,r[k]??null])));
  if(rows.length>1000)throw Error("Shorten the UAT date range.");
  basis="UAT SETTLED date, Myanmar; not merchant payout or bank confirmation";
 }else if(name==="Cashier intake"){
  const {data,error}=await db.rpc("be_finance_cashier_daily_report_v1",{p_from:from,p_to:to,p_worker_code:null});
  if(error||!data?.ok||!Array.isArray(data.rows))throw Error(error?.message||"UAT cashier data unavailable");
  rows=data.rows.map((r:any)=>Object.fromEntries(["work_date","delivery_way_id","wayplan_id","data_entry_cod_amount","cashier_actual_mmk","cashier_receipt_work_date","receipt_id","payment_method","evidence_reference","finance_settlement_status","finance_settled_amount","sync_status"].map(k=>[k,r[k]??null])));
  if(rows.length>1000)throw Error("Shorten the UAT date range.");
  basis="UAT Wayplan accountability date; repeated Way IDs may occur; do not total as received cash";
 }else if(name==="Registered Ways"){
  const seen=new Set<string>();const through=new Date(Date.parse(to+"T00:00:00+06:30")+86400000).toISOString();
  for(let offset=0;;offset+=500){const r=await db.from("be_data_entry_parcel_details").select("delivery_way_id,merchant_id,created_at,service_type,delivery_route_mode,item_price,cod_amount,delivery_charges,net_system_delivery_charge,financial_validation_status").not("delivery_way_id","is",null).gte("created_at",from+"T00:00:00+06:30").lt("created_at",through).order("created_at").order("delivery_way_id").range(offset,offset+499);if(r.error)throw r.error;const batch=r.data||[];for(const v of batch){const key=wayKey(v.delivery_way_id);if(!key||seen.has(key))throw Error("Repeated Way in registration source. Review before importing.");seen.add(key);}rows.push(...batch);if(batch.length<500)break;if(offset>=9500)throw Error("Registration range exceeds 10,000 Ways; choose a shorter range.");}
  basis="Data Entry registration date, Myanmar; COD expected, route and income projection are not cash receipts";
 }else{
  throw Error("This source is not installed in the isolated UAT database. Use training evidence; never treat unavailable as zero.");
 }
 return {name,basis:from+" through "+to+" · "+basis,rows,loadedAt:new Date().toISOString()};
}
export default function FinanceAssignmentReports({language="en",onDirtyChange}:{language?:"en"|"my";onDirtyChange?:(dirty:boolean)=>void}){
 const my=language==="my",t=(a:string,b:string)=>my?b:a;
 const [kind,setKind]=useState<Kind>("reports"),[sheet,setSheet]=useState(specs.reports[0].name),[book,setBook]=useState<XLSX.WorkBook|null>(null),[template,setTemplate]=useState<Template|null>(null);
 const [patch,setPatch]=useState<Patch>({}),[revision,setRevision]=useState(0),[dirty,setDirty]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState(""),[loaded,setLoaded]=useState(false);
 const [query,setQuery]=useState(""),[page,setPage]=useState(0),[edit,setEdit]=useState<{addr:string;raw:string}|null>(null),[lastSave,setLastSave]=useState("");
 const [sourceName,setSourceName]=useState("Finance settled"),[from,setFrom]=useState("2026-11-01"),[to,setTo]=useState("2026-11-30"),[sources,setSources]=useState<Source[]>([]),[syncBusy,setSyncBusy]=useState(false);
 const generation=useRef(0), lock=useRef(false);
 const spec=specs[kind].find(s=>s.name===sheet)??specs[kind][0],ws=book?.Sheets[spec.name];
 async function reload(k:Kind){const gen=++generation.current;setBusy(true);setLoaded(false);setBook(null);setTemplate(null);setPatch({});setDirty(false);setError("");setNotice("");setRevision(0);setLastSave("");setEdit(null);
  try{const a=await db.from(T).select("kind,source_name,source_b64,source_sha256,uploaded_at").eq("kind",k).maybeSingle();if(a.error)throw a.error;if(gen!==generation.current)return;
   if(a.data){if(a.data.source_sha256!==originalHashes[k])throw Error("Stored template fingerprint differs from the official original.");const bytes=Uint8Array.from(atob(a.data.source_b64),c=>c.charCodeAt(0));const digest=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),n=>n.toString(16).padStart(2,"0")).join("");if(digest!==a.data.source_sha256)throw Error("Stored template integrity check failed.");const original=decode(a.data.source_b64);verifyBook(k,original);const b=await db.from(D).select("revision,patch,created_at,created_by").eq("kind",k).order("revision",{ascending:false}).limit(1).maybeSingle();if(b.error)throw b.error;if(gen!==generation.current)return;
    const d=b.data as Draft|null;validatePatch(k,d?.patch??{});setBook(original);setTemplate(a.data);setPatch(d?.patch??{});setRevision(d?.revision??0);setLastSave(d?.created_at??a.data.uploaded_at);
   }setLoaded(true);
  }catch(e){if(gen===generation.current)setError(err(e));}finally{if(gen===generation.current)setBusy(false);}
 }
 useEffect(()=>{void reload(kind);return()=>{generation.current++;};},[kind]);
 useEffect(()=>{onDirtyChange?.(dirty||!!edit);return()=>onDirtyChange?.(false);},[dirty,edit,onDirtyChange]);
 useEffect(()=>{if(!dirty&&!edit)return;const handler=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue="";};window.addEventListener("beforeunload",handler);return()=>window.removeEventListener("beforeunload",handler);},[dirty,edit]);
 function choose(k:Kind){if(k===kind||busy||syncBusy)return;if((dirty||edit)&&!window.confirm("Discard unsaved edits?"))return;setSheet(specs[k][0].name);setQuery("");setPage(0);setKind(k);}
 async function upload(file:File){if(lock.current||template||!loaded)return;lock.current=true;setBusy(true);setError("");
  try{if(!file.name.toLowerCase().endsWith(".xlsx")||file.size>MAX)throw Error("Select the original .xlsx template under 3 MB.");const bytes=new Uint8Array(await file.arrayBuffer());const wb=XLSX.read(bytes,{type:"array",cellFormula:true,cellNF:true,cellStyles:true,sheetStubs:true});verifyBook(kind,wb);
   const digest=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),n=>n.toString(16).padStart(2,"0")).join("");if(digest!==originalHashes[kind])throw Error("Register the exact original attached workbook, not a modified copy. Use Import completed fields afterward.");let binary="";for(let i=0;i<bytes.length;i+=32768)binary+=String.fromCharCode(...bytes.subarray(i,i+32768));
   const r=await db.from(T).insert({kind,source_name:file.name,source_sha256:digest,source_b64:btoa(binary)});if(r.error)throw r.error;await reload(kind);setNotice("Template registered once in the private Finance workspace.");
  }catch(e){setError(err(e));}finally{setBusy(false);lock.current=false;}
 }
 async function importFields(file:File){if(!book||!template||busy||edit||lock.current)return;lock.current=true;setBusy(true);setError("");try{
   if(!file.name.toLowerCase().endsWith(".xlsx")||file.size>MAX)throw Error("Select a completed copy under 3 MB.");
   const incoming=XLSX.read(await file.arrayBuffer(),{type:"array",cellFormula:true,cellNF:true,cellStyles:true,cellDates:false,sheetStubs:true});
   // Exports can carry extra provenance/source sheets; only the original template sheets are imported.
   const matching={...incoming,SheetNames:incoming.SheetNames.filter(n=>specs[kind].some(s=>s.name===n))};verifyBook(kind,matching);
   const next:Patch={...patch};let count=0;
   for(const s of specs[kind]){const baseline=book.Sheets[s.name],candidate=incoming.Sheets[s.name];const cells={...next[s.name]};
    for(const addr of Object.keys(baseline)){
     if(addr.startsWith("!"))continue;const a=baseline[addr],b=candidate[addr];
     if(editable(s,addr)&&!a?.f)continue;
     if(a?.f?(b?.f!==a.f):((a?.v??null)!==(b?.v??null)||!!b?.f))throw Error("Original source or formula differs at "+s.name+"!"+addr+". Import cancelled.");
    }
    for(const addr of Object.keys(candidate)){
     if(!editable(s,addr)||baseline[addr]?.f)continue;const value=candidate[addr]?.v;
     if(candidate[addr]?.f)throw Error("Formula found in an input cell: "+s.name+"!"+addr);
     if(value==null||String(value).trim()==="")continue;
     const mode=inputType(s,addr);const raw=mode==="date"&&typeof value==="number"?new Date(Date.UTC(1899,11,30)+value*86400000).toISOString().slice(0,10):String(value);
     const nextValue=convertInput(s,addr,raw);if(nextValue!==rawValue(baseline,next,s.name,addr)){cells[addr]=nextValue;count++;}
    }if(Object.keys(cells).length)next[s.name]=cells;
   }
   if(!count){setNotice("No additional or changed input values were found.");return;}
   if(!window.confirm(`Import ${count} nonblank inputs into this draft? Existing inputs may be replaced; original system rows and formulas remain unchanged.`))return;
   validatePatch(kind,next);setPatch(next);setDirty(true);setNotice(`${count} input cells imported. Save the shared draft to retain changes.`);
  }catch(e){setError(err(e));}finally{setBusy(false);lock.current=false;}
 }
 function commitCell(){if(!edit||!ws)return;try{const v=convertInput(spec,edit.addr,edit.raw);if(ws[edit.addr]?.f)throw Error("Formula protected");setPatch(p=>({...p,[spec.name]:{...p[spec.name],[edit.addr]:v}}));setDirty(true);setEdit(null);setError("");}catch(e){setError(err(e));}}
 async function save(){if(!template||!dirty||edit||lock.current)return;lock.current=true;setBusy(true);setError("");try{validatePatch(kind,patch);const r=await db.from(D).insert({kind,revision:revision+1,patch}).select("revision,created_at").single();if(r.error)throw r.error;setRevision(r.data.revision);setLastSave(r.data.created_at);setDirty(false);setNotice("Shared draft saved. No transaction posted.");}catch(e){setError(err(e)+" — if another user saved first, copy your unsaved entries before reloading the latest revision.");}finally{setBusy(false);lock.current=false;}}
 async function sync(){if(syncBusy||busy)return;setError("");setSyncBusy(true);try{if(!from||!to||from>to||Date.parse(to)-Date.parse(from)>31*86400000)throw Error("Select a date range of up to 32 calendar days.");const s=await getSource(sourceName,from,to);setSources(old=>[...old.filter(x=>x.name!==sourceName),s]);setNotice(`${s.name}: ${s.rows.length} source rows refreshed; existing report cells were not overwritten.`);}catch(e){setError(err(e));setSources(old=>old.filter(x=>x.name!==sourceName));}finally{setSyncBusy(false);}}
 const columns=useMemo(()=>{if(!ws?.["!ref"])return [];const range=XLSX.utils.decode_range(ws["!ref"]);return Array.from({length:range.e.c+1},(_,c)=>({col:XLSX.utils.encode_col(c),label:String(ws[XLSX.utils.encode_cell({r:spec.header-1,c})]?.v??"")})).filter(c=>c.label&&c.col!=="A");},[ws,spec]);
 const rowNums=useMemo(()=>{if(!ws)return [];const end=ws["!ref"]?XLSX.utils.decode_range(ws["!ref"]).e.r+1:spec.end;const start=spec.name==="November COD bridge"?8:spec.name==="ငွေစာရင်းတိုက်ဆိုင်မှု"?7:spec.header+1;const q=query.trim().toLowerCase();return Array.from({length:end-start+1},(_,i)=>i+start).filter(r=>!q||columns.some(c=>cellText(ws,patch,spec,c.col+r).toLowerCase().includes(q)));},[ws,spec,query,columns,patch]);
 const currentSource=sources.find(s=>s.name===sourceName);
 function excel(){if(!template||edit||busy)return;setError("");try{const original=decode(template.source_b64);applyPatch(original,kind,patch);const meta=[["BRITIUM EXPRESS — UAT PRACTICE / NOT CERTIFIED"],["Template",template.source_name],["Template SHA-256",template.source_sha256],["Saved revision",revision],["Unsaved edits included",dirty?"Yes":"No"],["Generated UTC",new Date().toISOString()],["Control","Recalculate formulas in desktop Excel. Verify bank statements, vouchers, reviewer sign-off and Way allocation separately. No financial records posted."],...sources.map(s=>[s.name,s.basis,s.loadedAt,s.rows.length])];XLSX.utils.book_append_sheet(original,XLSX.utils.aoa_to_sheet(meta),"Report provenance");for(const s of sources){const keys=Object.keys(s.rows[0]||{});const rows=[[s.name,s.basis,s.loadedAt],["SYSTEM REFERENCE ONLY — no independent evidence"],keys,...s.rows.map(row=>keys.map(k=>row[k]??null))];XLSX.utils.book_append_sheet(original,XLSX.utils.aoa_to_sheet(rows),"Live "+s.name);}
  XLSX.writeFile(original,"UAT_Britium_Finance_"+kind+"_PRACTICE.xlsx",{compression:true,cellStyles:true});}catch(e){setError(err(e));}}
 return <section className="space-y-4 rounded-xl border border-sky-400/30 bg-[#0b2237] p-4 text-white" aria-label="Finance assignment reports">
  <header className="flex flex-wrap justify-between gap-3"><div><h2 className="text-xl font-bold text-sky-200">{t("Finance Assignment & Evidence Reports","ဘဏ္ဍာရေး တာဝန်ပေးချက်နှင့် အထောက်အထားစာရင်း")}</h2><p className="mt-1 text-sm text-slate-300">{t("SANDBOX ONLY · Fictional practice workbooks","လေ့ကျင့်ရေးအတွက်သာ · စာရင်းမူကြမ်း")}</p></div><button className={btn} disabled={!template||!!edit||busy} onClick={excel}><Download size={16}/> Excel (.xlsx)</button></header>
  <div className="rounded-lg border border-amber-500/40 bg-amber-950/40 p-3 text-sm text-amber-100">{t("Evidence-only workspace. Yellow inputs are editable; source and formula cells are locked. Blank means unverified; zero means confirmed zero. Review names and decisions are recorded evidence, not system approval. No cash, Way, settlement or journal mutation.","အထောက်အထားမူကြမ်းသာဖြစ်သည်။ အဝါရောင်အကွက်များသာ ဖြည့်ပါ။ ကွက်လပ်သည် မစစ်ဆေးရသေးခြင်း၊ သုညသည် အတည်ပြုထားသော သုညဖြစ်သည်။ ငွေပေးချေမှုနှင့် ဂျာနယ် မတင်ပါ။")}</div>
  <div className="flex flex-wrap gap-2">{(Object.keys(titles) as Kind[]).map(k=><button key={k} className={btn+(kind===k?" bg-sky-700":"")} disabled={busy||syncBusy} onClick={()=>choose(k)}>{titles[k]}</button>)}<button className={btn} disabled={busy||syncBusy} onClick={()=>{if(!(dirty||edit)||window.confirm("Reload latest saved values and discard unsaved edits?"))void reload(kind);}}><RefreshCw size={15}/>Reload shared draft</button></div>
  {error&&<p role="alert" className="rounded-lg bg-rose-950 p-3 text-rose-200">{error}</p>}{notice&&<p role="status" className="text-sm text-emerald-200">{notice}</p>}
  {busy&&!book?<p role="status">Loading private report workspace…</p>:loaded&&!template?<div className="rounded-lg border border-slate-600 p-4"><h3 className="font-bold">{t("Register synthetic training template","လေ့ကျင့်ရေး Excel ဖိုင် ထည့်သွင်းပါ")}</h3><p className="my-2 text-sm text-slate-300">{fileNames[kind]} · No live financial data is included. Register once, then fill the practice draft.</p><button className={btn} disabled={busy} onClick={()=>{const bytes=Uint8Array.from(atob(uatTemplateBase64[kind]),c=>c.charCodeAt(0));void upload(new File([bytes],fileNames[kind],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}));}}><Upload size={16}/>Initialize practice workbook</button></div>:null}
  {template&&ws&&<><div className="flex flex-wrap items-end gap-3"><label className="text-xs text-slate-300">Worksheet / စာမျက်နှာ<select className={field+" mt-1 block max-w-[320px]"} value={spec.name} disabled={!!edit||busy} onChange={e=>{setSheet(e.target.value);setPage(0);setQuery("");}}>{specs[kind].map(s=><option key={s.name}>{s.name}</option>)}</select></label><label className="text-xs text-slate-300">Way ID / Search<input className={field+" mt-1 block"} value={query} onChange={e=>{setQuery(e.target.value);setPage(0);}}/></label><button className={btn+" bg-emerald-800"} disabled={!dirty||!!edit||busy} onClick={()=>void save()}><Save size={16}/>{busy?"Saving…":"Save shared draft"}</button><label className={btn}><Upload size={15}/>Import completed UAT fields only<input aria-label="Import completed Finance fields" type="file" accept=".xlsx" className="max-w-[200px] text-xs" disabled={busy||!!edit} onChange={e=>{const f=e.target.files?.[0];if(f)void importFields(f);e.target.value="";}}/></label><span className="text-xs text-slate-300">Revision {revision} · {dirty?"Unsaved changes — save before leaving this tab":lastSave?"Saved "+new Date(lastSave).toLocaleString("en-GB",{timeZone:"Asia/Yangon"}):"Original template"}</span></div>
    <div className="flex items-center gap-3 text-xs"><span className="rounded bg-yellow-100 px-2 py-1 text-slate-900">Input</span><span className="rounded bg-slate-200 px-2 py-1 text-slate-800">Locked source</span><span className="rounded bg-blue-100 px-2 py-1 text-slate-800">Formula (recalculated in Excel)</span><span>{rowNums.length} rows</span></div>
    {edit&&<div className="flex flex-wrap items-end gap-2 rounded-lg border border-yellow-400 p-3"><label className="text-sm">{spec.name}!{edit.addr}{inputOptions(spec,edit.addr)?<select className={field+" block min-w-[280px]"} value={edit.raw} onChange={e=>setEdit({...edit,raw:e.target.value})}><option value="">Select / leave blank</option>{inputOptions(spec,edit.addr)!.map(option=><option key={option} value={option}>{option}</option>)}</select>:<input type={inputType(spec,edit.addr)==="date"?"date":"text"} inputMode={inputType(spec,edit.addr)==="number"?"decimal":"text"} className={field+" block min-w-[280px]"} value={edit.raw} onChange={e=>setEdit({...edit,raw:e.target.value})}/>}</label><button className={btn+" bg-emerald-800"} onClick={commitCell}>Apply input</button><button className={btn} onClick={()=>setEdit(null)}>Cancel</button></div>}
    <div className="max-h-[560px] overflow-auto rounded-lg border border-slate-600"><table className="w-full border-collapse text-left text-xs"><thead className="sticky top-0 bg-slate-900"><tr><th className="p-2">Row</th>{columns.map(c=><th className="min-w-[140px] border border-slate-700 p-2" key={c.col}>{c.label} <small className="text-slate-400">({c.col})</small></th>)}</tr></thead><tbody>{rowNums.slice(page*PAGE,(page+1)*PAGE).map(row=><tr key={row}><th className="p-2">{row}</th>{columns.map(c=>{const addr=c.col+row;const formula=!!ws[addr]?.f;const can=editable(spec,addr)&&!formula;const value=cellText(ws,patch,spec,addr);return <td key={addr} className={"border border-slate-500/40 p-1 align-top "+(formula?"bg-blue-100 text-slate-800":can?"bg-yellow-100 text-slate-900":"bg-slate-200 text-slate-900")}>{can?<button className="min-h-8 w-full break-words p-1 text-left" disabled={!!edit||busy} onClick={()=>setEdit({addr,raw:inputType(spec,addr)==="number"?String(rawValue(ws,patch,spec.name,addr)??""):value})}>{value||"＋ Fill"}</button>:<span className="block p-1">{value||"—"}</span>}</td>;})}</tr>)}</tbody></table></div>
    <div className="flex items-center gap-3"><button className={btn} disabled={page===0||!!edit} onClick={()=>setPage(p=>p-1)}>Previous</button><span className="text-xs">Page {page+1} of {Math.max(1,Math.ceil(rowNums.length/PAGE))}</span><button className={btn} disabled={(page+1)*PAGE>=rowNums.length||!!edit} onClick={()=>setPage(p=>p+1)}>Next</button></div>
  </>}
  <div className="space-y-3 rounded-lg border border-slate-600 p-4"><h3 className="flex items-center gap-2 font-bold text-sky-200"><FileCheck2 size={17}/> {t("Synchronize system evidence (read only)","စနစ်အထောက်အထား တိုက်ဆိုင်ရန်")}</h3><p className="text-xs text-slate-300">Only isolated UAT records are available. Cashier and Finance settlement evidence is read-only. Provider confirmation and merchant batch sources are not installed in this sandbox. Never paste production values into the sandbox.</p><div className="flex flex-wrap items-end gap-2"><label className="text-xs">Source<select className={field+" block"} value={sourceName} disabled={syncBusy} onChange={e=>setSourceName(e.target.value)}>{["Finance settled","Cashier intake","Registered Ways"].map(s=><option key={s}>{s}</option>)}</select></label><label className="text-xs">From<input type="date" className={field+" block"} value={from} onChange={e=>setFrom(e.target.value)}/></label><label className="text-xs">Through<input type="date" className={field+" block"} value={to} onChange={e=>setTo(e.target.value)}/></label><button className={btn} onClick={()=>void sync()} disabled={syncBusy||busy}><RefreshCw size={16}/>{syncBusy?"Synchronizing…":"Refresh source"}</button></div>
  {sources.length>0&&<p className="text-xs text-emerald-100">Excel source extracts: {sources.map(s=>`${s.name} (${s.rows.length})`).join(" · ")}</p>}
  {currentSource&&<div className="space-y-2"><p className="text-sm">{currentSource.basis} · {currentSource.rows.length} rows · {currentSource.loadedAt}</p><div className="max-h-64 overflow-auto"><table className="text-xs whitespace-nowrap"><thead><tr>{Object.keys(currentSource.rows[0]||{}).map(k=><th className="p-2" key={k}>{k}</th>)}</tr></thead><tbody>{currentSource.rows.slice(0,20).map((r,i)=><tr key={i}>{Object.values(r).map((v,j)=><td className="border-t border-slate-700 p-2" key={j}>{v==null?"—":String(v)}</td>)}</tr>)}</tbody></table></div><p className="text-xs text-slate-400">20-row preview; Excel includes all loaded rows.</p></div>}
  </div>
 </section>;
}
