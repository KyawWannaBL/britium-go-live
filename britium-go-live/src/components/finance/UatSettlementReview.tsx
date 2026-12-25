import {useEffect,useRef,useState} from "react";
import CodSettlementReview from "@/components/finance/CodSettlementReview";
import {supabase} from "@/integrations/supabase/client";
import {downloadParcelXlsx,openParcelPrintWindow,renderParcelPdf,type ReportRow} from "@/lib/parcelReportExport";
const PAGE=100;
const btn="rounded-lg border border-slate-600 px-3 py-2 text-sm font-semibold hover:bg-slate-700 disabled:opacity-40";
const input="rounded-lg border border-slate-500 bg-slate-950 p-2 text-white";
const providerColumns=[["delivery_way_id","Way ID"],["merchant_code","Merchant"],["provider_code","Provider"],["cs_outcome","CS outcome"],["cs_revision","CS revision"],["finance_review_status","Finance review status"],["expected_cod_mmk","Expected COD (MMK)"],["verified_cash_received_mmk","Verified receipt (MMK)"],["actual_settlement_posted","Posted in source"],["updated_at","Source updated"]];
type Data={ok:boolean;rows:ReportRow[];total:number;basis:string};
type PostingData={ok:boolean;rows:any[];total:number;can_review:boolean;can_sync:boolean};
const postingColumns=[["delivery_way_id","Way ID"],["wayplan_id","Wayplan"],["cod_expected","Expected COD (MMK)"],["cod_collected","Field collected (MMK)"],["cashier_actual_mmk","Cashier receipt (MMK)"],["cashier_payment_method","Receipt method"],["evidence_reference","Receipt reference"],["proof_status","Proof"],["settlement_status","COD settlement"],["settlement_reference","Settlement reference"],["ledger_summary","Accounting events"]];
function UatCodPosting(){
 const [q,setQ]=useState(""),[search,setSearch]=useState(""),[page,setPage]=useState(0),[refresh,setRefresh]=useState(0),[plan,setPlan]=useState("");
 const [data,setData]=useState<PostingData|null>(null),[error,setError]=useState(""),[notice,setNotice]=useState(""),[busy,setBusy]=useState(false);
 const lock=useRef(false);
 const cols=postingColumns.map(([key,label])=>({key,label}));
 useEffect(()=>{let alive=true;setData(null);setError("");(async()=>{try{
  const r=await (supabase as any).rpc("be_uat_cod_posting_rows_v1",{p_search:search,p_offset:page*PAGE,p_limit:PAGE});
  if(r.error||!r.data?.ok||!Array.isArray(r.data.rows))throw Error(r.error?.message||"COD posting register unavailable");
  if(alive)setData(r.data);
 }catch(e){if(alive)setError(e instanceof Error?e.message:"COD posting register unavailable");}})();return()=>{alive=false;};},[search,page,refresh]);
 const rows=data?.rows??[];
 const ledgerSummary=(r:any)=>Array.isArray(r.accounting_events)&&r.accounting_events.length?r.accounting_events.map((e:any)=>e.event_type+": "+e.review_status).join("; "):"No accounting event";
 const exportRows=rows.map(r=>({...Object.fromEntries(cols.map(c=>[c.key,r[c.key]??null])),ledger_summary:ledgerSummary(r)}));
 const basis="UAT TEST RECORDS ONLY — verified source register, current page; accounting approval and journal posting are separate";
 async function sync(){if(!data?.can_sync||!plan.trim()||lock.current)return;lock.current=true;setBusy(true);setNotice("");setError("");try{
  const r=await (supabase as any).rpc("be_finance_cod_sync_v48",{p_wayplan_id:plan.trim()});
  if(r.error||!r.data?.ok)throw Error(r.error?.message||"Wayplan synchronization failed");
  setNotice("Wayplan synchronized. Review the actual cashier receipt before settlement. Source updates: "+r.data.synced_rows);
  setQ(plan.trim());setSearch(plan.trim());setPage(0);setRefresh(v=>v+1);
 }catch(e){setError(e instanceof Error?e.message:"Wayplan synchronization failed");}finally{lock.current=false;setBusy(false);}}
 async function excel(){try{await downloadParcelXlsx(exportRows,cols,"","","Britium_UAT_COD_Posting_Page_"+(page+1)+".xlsx","Verified COD settlement",basis);}catch(e){setError(e instanceof Error?e.message:"Excel export failed");}}
 function pdf(){const w=openParcelPrintWindow();if(!w){setError("Allow pop-ups for PDF preview.");return;}try{renderParcelPdf(w,exportRows,cols,"","","Verified COD settlement",basis);}catch(e){w.close();setError(e instanceof Error?e.message:"PDF preview failed");}}
 return <section className="space-y-4 rounded-xl border border-slate-600 bg-slate-900/60 p-4">
 <h2 className="text-xl font-bold text-slate-100">Verified COD settlement — UAT</h2>
 <p className="rounded-lg border border-sky-500/60 bg-sky-950/40 p-3 text-sm">Synchronize a delivered Wayplan, register actual receipts in Cashier Intake, then reconcile the original Way, delivery proof, receipt reference and payment breakdown. An independent Finance reviewer confirms. Accounting ERP separately approves and posts the balanced journals; digital destinations require evidence. This is the isolated sandbox.</p>
 <div className="flex flex-wrap items-end gap-2"><label className="text-sm">Delivered Wayplan ID<input className={input+" block mt-1"} value={plan} onChange={e=>setPlan(e.target.value)} maxLength={90}/></label><button type="button" className={btn} disabled={!data?.can_sync||!plan.trim()||busy} onClick={()=>void sync()}>{busy?"Synchronizing…":"Synchronize Wayplan"}</button></div>
 <form className="flex flex-wrap items-end gap-2" onSubmit={e=>{e.preventDefault();setPage(0);setSearch(q.trim());setRefresh(v=>v+1);}}>
 <label className="text-sm">Search Way or Wayplan<input className={input+" block mt-1"} value={q} onChange={e=>setQ(e.target.value)} maxLength={90}/></label><button type="submit" className={btn}>Search / refresh</button>
 <button type="button" className={btn} disabled={!rows.length} onClick={()=>void excel()}>Excel — current page</button><button type="button" className={btn} disabled={!rows.length} onClick={pdf}>PDF — current page</button>
 </form>
 {error&&<p role="alert" className="text-red-200">{error}</p>}{notice&&<p role="status" className="text-emerald-200">{notice}</p>}
 {!data&&!error&&<p role="status">Loading authorized COD posting register…</p>}
 {data&&<><p className="text-sm text-slate-300">{data.total} matching records · {data.can_review?"Review authority verified":"Read / source synchronization only; review requires independent authority"}</p>
 <div className="overflow-x-auto"><table className="w-full border-collapse text-left text-sm"><thead><tr>{cols.map(c=><th key={c.key} className="border-b border-slate-600 px-3 py-2">{c.label}</th>)}<th className="px-3 py-2">Finance review</th></tr></thead><tbody>{rows.map(r=><tr key={r.id}>{cols.map(c=><td key={c.key} className="border-b border-slate-700 px-3 py-2">{c.key==="ledger_summary"?ledgerSummary(r):r[c.key]==null?"—":String(r[c.key])}</td>)}<td className="border-b border-slate-700 px-3 py-2"><CodSettlementReview row={r} canReview={data.can_review} onChanged={async()=>setRefresh(v=>v+1)}/></td></tr>)}</tbody></table></div>
 {!rows.length&&<p className="text-slate-300">No synchronized COD records. Enter a delivered UAT Wayplan ID above.</p>}
 <div className="flex items-center gap-3"><button className={btn} disabled={page===0} onClick={()=>setPage(p=>p-1)}>Previous</button><span>Page {page+1} of {Math.max(1,Math.ceil(data.total/PAGE))}</span><button className={btn} disabled={(page+1)*PAGE>=data.total} onClick={()=>setPage(p=>p+1)}>Next</button></div></>}
 </section>;
}
export default function UatSettlementReview({kind}:{kind:"COD"|"PROVIDER"}){return kind==="COD"?<UatCodPosting/>:<UatProviderReview kind={kind}/>;}
function UatProviderReview({kind}:{kind:"PROVIDER"}){
 const title="Provider settlement review — UAT source register";
 const columns=providerColumns.map(([key,label])=>({key,label}));
 const [q,setQ]=useState(""),[search,setSearch]=useState(""),[page,setPage]=useState(0),[refresh,setRefresh]=useState(0);
 const [data,setData]=useState<Data|null>(null),[error,setError]=useState(""),[exportError,setExportError]=useState("");
 useEffect(()=>{let alive=true;setData(null);setError("");setExportError("");(async()=>{try{
 const r=await (supabase as any).rpc("be_uat_finance_review_rows_v1",{p_kind:kind,p_search:search,p_offset:page*PAGE,p_limit:PAGE});
 if(r.error||!r.data?.ok||!Array.isArray(r.data.rows))throw Error(r.error?.message||"UAT source unavailable");
 if(alive)setData(r.data);
 }catch(e){if(alive)setError(e instanceof Error?e.message:"UAT source unavailable");}})();return()=>{alive=false;};},[kind,search,page,refresh]);
 const rows=data?.rows??[];
 const basis="UAT TEST RECORDS ONLY — source snapshot; filtered page "+(page+1)+". "+(data?.basis??"");
 async function excel(){try{setExportError("");await downloadParcelXlsx(rows,columns,"","","Britium_UAT_"+kind+"_Review_Page_"+(page+1)+".xlsx",title,basis);}catch(e){setExportError(e instanceof Error?e.message:"Excel export failed");}}
 function pdf(){const w=openParcelPrintWindow();if(!w){setExportError("Allow pop-ups to open the PDF preview.");return;}try{setExportError("");renderParcelPdf(w,rows,columns,"","",title,basis);}catch(e){w.close();setExportError(e instanceof Error?e.message:"PDF preview failed");}}
 return <section className="space-y-4 rounded-xl border border-slate-600 bg-slate-900/60 p-4">
 <h2 className="text-xl font-bold text-slate-100">{title}</h2>
 <div role="status" className="rounded-lg border border-amber-400/60 bg-amber-950/40 p-3 text-sm text-amber-100">Read-only training evidence. Final confirmation, adjustment and payment posting remain unavailable until the respective production ledger dependencies have been synchronized. A missing amount is not zero.</div>
 <form className="flex flex-wrap items-end gap-2" onSubmit={e=>{e.preventDefault();setPage(0);setSearch(q.trim());setRefresh(x=>x+1);}}>
 <label className="text-sm">Search Way ID, status or provider<input className={input+" block mt-1"} maxLength={90} value={q} onChange={e=>setQ(e.target.value)} /></label>
 <button className={btn} type="submit">Search / refresh</button>
 <button type="button" className={btn} disabled={!data||!rows.length} onClick={()=>void excel()}>Excel — current page</button>
 <button type="button" className={btn} disabled={!data||!rows.length} onClick={pdf}>PDF — current page</button>
 </form>
 {error?<div role="alert" className="text-red-200">{error}</div>:!data?<p role="status">Loading authorized UAT records…</p>:<>
 <p className="text-sm text-slate-300">{data.total} matching records · {data.basis}</p>
 <div className="overflow-x-auto"><table className="w-full border-collapse text-left text-sm"><thead><tr>{columns.map(c=><th key={c.key} className="border-b border-slate-600 px-3 py-2">{c.label}</th>)}</tr></thead><tbody>{rows.map((row,i)=><tr key={String(row.delivery_way_id??i)}>{columns.map(c=><td key={c.key} className="border-b border-slate-700 px-3 py-2 whitespace-nowrap">{row[c.key]==null?"—":typeof row[c.key]==="boolean"?(row[c.key]?"Yes":"No"):String(row[c.key])}</td>)}</tr>)}</tbody></table></div>
 {!rows.length&&<p className="text-slate-300">No matching UAT source records.</p>}
 <div className="flex items-center gap-3"><button className={btn} disabled={page===0} onClick={()=>setPage(p=>p-1)}>Previous</button><span>Page {page+1} of {Math.max(1,Math.ceil(data.total/PAGE))}</span><button className={btn} disabled={(page+1)*PAGE>=data.total} onClick={()=>setPage(p=>p+1)}>Next</button></div></>}
 {exportError&&<p role="alert" className="text-red-200">{exportError}</p>}
 </section>;
}
