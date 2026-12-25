import {useEffect,useState} from "react";
import {supabase} from "@/integrations/supabase/client";
import {downloadParcelXlsx,openParcelPrintWindow,renderParcelPdf,type ReportRow} from "@/lib/parcelReportExport";
const PAGE=100;
const btn="rounded-lg border border-slate-600 px-3 py-2 text-sm font-semibold hover:bg-slate-700 disabled:opacity-40";
const input="rounded-lg border border-slate-500 bg-slate-950 p-2 text-white";
const codColumns=[["delivery_way_id","Way ID"],["wayplan_id","Wayplan"],["settlement_status","Finance status"],["expected_cod","Expected COD (MMK)"],["reported_collected","Reported collected (MMK)"],["rider_remittance","Remitted (MMK)"],["settled_amount","Settled (MMK)"],["variance_type","Exception"],["variance_amount","Variance (MMK)"],["proof_status","Proof status"],["settlement_reference","Settlement reference"],["updated_at","Source updated"]];
const providerColumns=[["delivery_way_id","Way ID"],["merchant_code","Merchant"],["provider_code","Provider"],["cs_outcome","CS outcome"],["cs_revision","CS revision"],["finance_review_status","Finance review status"],["expected_cod_mmk","Expected COD (MMK)"],["verified_cash_received_mmk","Verified receipt (MMK)"],["actual_settlement_posted","Posted in source"],["updated_at","Source updated"]];
type Data={ok:boolean;rows:ReportRow[];total:number;basis:string};
export default function UatSettlementReview({kind}:{kind:"COD"|"PROVIDER"}){
 const title=kind==="COD"?"COD review — UAT source register":"Provider settlement review — UAT source register";
 const columns=(kind==="COD"?codColumns:providerColumns).map(([key,label])=>({key,label}));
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
 <label className="text-sm">Search Way ID, status or {kind==="COD"?"Wayplan":"provider"}<input className={input+" block mt-1"} maxLength={90} value={q} onChange={e=>setQ(e.target.value)} /></label>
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
