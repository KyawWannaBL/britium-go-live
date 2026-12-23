import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

type ReviewState = "DO_NOT_REPAY" | "VERIFY_UNPAID" | "HOLD_OUTCOME_AMOUNT" | "EXCLUDED_REPEAT";
type HistoricalRow = {
  source_sha256:string; source_detail_row:number; source_filename:string; merchant_code:string; merchant_name:string;
  source_way_id:string; normalized_way_id:string; latest_way:boolean; reported_status:string;
  candidate_principal_mmk:number|null; source_possible_payment_mmk:number|null; source_ledger_payment_date:string|null;
  batch_drop_off:string|null; handover_date:string|null; manifest_outcome:string|null; source_match_status:string|null;
  review_state:ReviewState; payment_blocked:boolean;
};
const labels:Record<ReviewState,string> = {
  DO_NOT_REPAY:"Reported paid · do not repay",
  VERIFY_UNPAID:"Reported unpaid · verify",
  HOLD_OUTCOME_AMOUNT:"Hold · outcome / amount",
  EXCLUDED_REPEAT:"Excluded repeated row",
};
const amount=(v:number|null)=>v==null?"Not recorded":Number(v).toLocaleString("en-US",{maximumFractionDigits:2});
const field="rounded-lg border border-slate-600 bg-slate-950 px-3 py-2 text-sm text-white";
const button="rounded-lg border border-sky-600 px-3 py-2 text-sm font-semibold disabled:opacity-40";
const columns="source_sha256,source_detail_row,source_filename,merchant_code,merchant_name,source_way_id,normalized_way_id,latest_way,reported_status,candidate_principal_mmk,source_possible_payment_mmk,source_ledger_payment_date,batch_drop_off,handover_date,manifest_outcome,source_match_status,review_state,payment_blocked";
export default function HistoricalMerchantReconciliation(){
  const [rows,setRows]=useState<HistoricalRow[]>([]);
  const [loading,setLoading]=useState(true),[error,setError]=useState(""),[revision,setRevision]=useState(0);
  const [query,setQuery]=useState(""),[merchant,setMerchant]=useState(""),[state,setState]=useState("ALL"),[page,setPage]=useState(0);
  const [exporting,setExporting]=useState(false),[exportError,setExportError]=useState("");
  useEffect(()=>{
    let active=true;
    async function load(){
      setLoading(true);setError("");setRows([]);
      try {
        const all:HistoricalRow[]=[];let expected:number|null=null;
        for(let offset=0;;offset+=500){
          // The server enforces finance-only SELECT and there is no write or posting endpoint.
          const res=await (supabase as any).from("be_historical_merchant_reconciliation_v1").select(columns,{count:"exact"})
            .order("source_sha256").order("source_detail_row").range(offset,offset+499);
          if(res.error) throw new Error(res.error.message);
          if(!active)return;
          if(expected===null)expected=res.count;
          if(expected===null||res.count!==expected)throw new Error("Register changed during loading. Refresh and try again.");
          const part=(res.data||[]) as HistoricalRow[];
          all.push(...part);
          if(all.length===expected)break;
          if(part.length===0||all.length>expected)throw new Error("Incomplete register. Refresh and try again.");
          // A smaller server page cap is treated as incomplete rather than dropping Ways.
          if(part.length<500)throw new Error("Incomplete register page. Refresh and try again.");
        }
        if(all.some(row=>row.payment_blocked!==true))throw new Error("Unexpected historical payment control. Register blocked.");
        if(active)setRows(all);
      } catch(e){if(active)setError(e instanceof Error?e.message:"Unable to load historical reconciliation.");}
      finally{if(active)setLoading(false);}
    }
    void load();return()=>{active=false;};
  },[revision]);
  const merchants=useMemo(()=>Array.from(new Map(rows.map(r=>[r.merchant_code,r.merchant_name])).entries()).sort(),[rows]);
  const scoped=useMemo(()=>rows.filter(r=>!merchant||r.merchant_code===merchant),[rows,merchant]);
  const counted=scoped.filter(r=>r.latest_way);
  const paid=counted.filter(r=>r.review_state==="DO_NOT_REPAY").length;
  const unpaid=counted.filter(r=>r.review_state==="VERIFY_UNPAID").length;
  const hold=counted.filter(r=>r.review_state==="HOLD_OUTCOME_AMOUNT").length;
  const estimate=counted.filter(r=>r.review_state==="VERIFY_UNPAID").reduce((sum,r)=>sum+Number(r.candidate_principal_mmk||0),0);
  const filtered=useMemo(()=>scoped.filter(r=>(state==="ALL"||r.review_state===state)&&(!query.trim()||(r.source_way_id+" "+r.normalized_way_id).toUpperCase().includes(query.trim().toUpperCase()))),[scoped,state,query]);
  const pageSize=50, pageCount=Math.max(1,Math.ceil(filtered.length/pageSize)), currentPage=Math.min(page,pageCount-1);
  async function download(){
    setExporting(true);setExportError("");
    try{
      const XLSX=await import("xlsx");
      const book=XLSX.utils.book_new();
      const details=XLSX.utils.aoa_to_sheet([["Way ID","Normalized Way ID","Merchant","Report status","Review action","Counted Way","Candidate principal (estimate, MMK)","Possible payment (source estimate, MMK)","Source ledger date","Drop-off date","Handover","Manifest outcome","Source detail row","Source file","Payment authorization"],
        ...filtered.map(r=>[r.source_way_id,r.normalized_way_id,r.merchant_name,r.reported_status,labels[r.review_state],r.latest_way?"Yes":"No",r.latest_way&&r.candidate_principal_mmk!=null?Number(r.candidate_principal_mmk):null,r.latest_way&&r.source_possible_payment_mmk!=null?Number(r.source_possible_payment_mmk):null,r.source_ledger_payment_date,r.batch_drop_off,r.handover_date,r.manifest_outcome,r.source_detail_row,r.source_filename,"BLOCKED — RECONCILIATION ONLY"])]
      );
      details["!cols"]=[{wch:26},{wch:26},{wch:24},{wch:24},{wch:32},{wch:14},{wch:25},{wch:25},{wch:18},{wch:18},{wch:18},{wch:21},{wch:18},{wch:45},{wch:36}];
      details["!autofilter"]={ref:XLSX.utils.encode_range({s:{r:0,c:0},e:{r:filtered.length,c:14}})};
      const f=filtered.filter(r=>r.latest_way);
      const summary=XLSX.utils.aoa_to_sheet([["Historical merchant reconciliation","REVIEW ONLY — NOT A PAYMENT LEDGER"],["Merchant",merchant||"All"],["Status",state],["Way search",query||"All"],["Rows exported",filtered.length],["Unique/latest Ways",f.length],["Reported already paid",f.filter(r=>r.review_state==="DO_NOT_REPAY").length],["Reported unpaid requiring verification",f.filter(r=>r.review_state==="VERIFY_UNPAID").length],["Hold",f.filter(r=>r.review_state==="HOLD_OUTCOME_AMOUNT").length],["Earlier repeated rows excluded",filtered.length-f.length],["Estimated candidate principal (reported unpaid; MMK)",f.filter(r=>r.review_state==="VERIFY_UNPAID").reduce((s,r)=>s+Number(r.candidate_principal_mmk||0),0)],["Payment records","None created by this report. Verify merchant receipts and bank records separately."]]);
      summary["!cols"]=[{wch:58},{wch:95}];
      XLSX.utils.book_append_sheet(book,summary,"Summary");XLSX.utils.book_append_sheet(book,details,"Historical Ways");
      XLSX.writeFile(book,"Britium_Historical_Merchant_Reconciliation.xlsx",{compression:true});
    }catch(e){setExportError(e instanceof Error?e.message:"Export failed.");}finally{setExporting(false);}
  }
  return <section id="settlement-historical" role="tabpanel" className="min-w-0 space-y-4 rounded-2xl border border-slate-700 bg-[#0a192f] p-4">
    <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-xl font-bold">Historical merchant reconciliation</h2><p className="mt-1 text-sm text-slate-300">Separate source register. No operational parcels, payment batches or receipts are created here.</p></div><button className={button} disabled={loading} onClick={()=>setRevision(v=>v+1)}>Refresh</button></div>
    <p className="rounded-lg border border-amber-600 bg-amber-950/40 p-3 text-sm text-amber-200">All historical Ways are payment-blocked. Reported paid means do not repay; reported unpaid means verify outstanding principal against provider and bank evidence. Estimates are not payable balances.</p>
    {loading?<p role="status">Loading historical register…</p>:error?<p role="alert" className="text-rose-300">{error}</p>:<>
      <div className="flex flex-wrap gap-2">
        <label className="text-xs text-slate-300">Merchant<select className={field+" block"} value={merchant} onChange={e=>{setMerchant(e.target.value);setPage(0);}}><option value="">All historical merchants</option>{merchants.map(([code,name])=><option key={code} value={code}>{code} · {name}</option>)}</select></label>
        <label className="text-xs text-slate-300">Review status<select className={field+" block"} value={state} onChange={e=>{setState(e.target.value);setPage(0);}}><option value="ALL">All source rows</option>{Object.entries(labels).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
        <label className="text-xs text-slate-300">Way ID<input className={field+" block"} value={query} placeholder="Search Way ID" onChange={e=>{setQuery(e.target.value);setPage(0);}}/></label>
        <button className={button+" self-end"} disabled={exporting||!filtered.length} onClick={()=>void download()}>{exporting?"Exporting…":"Export filtered Excel"}</button>
      </div>
      {exportError&&<p role="alert" className="text-rose-300">{exportError}</p>}
      <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
        {[["Unique Ways",counted.length],["Reported paid",paid],["Verify unpaid",unpaid],["Hold",hold],["Estimated unpaid principal",amount(estimate)+" MMK"]].map(([label,value])=><div key={label} className="rounded-lg border border-slate-700 bg-slate-950 p-3"><p className="text-xs text-slate-300">{label}</p><p className="mt-1 font-bold text-white">{value}</p></div>)}
      </div>
      <p className="text-sm text-slate-300">{filtered.length} filtered source rows · {scoped.length-counted.length} earlier rows excluded from merchant totals</p>
      <div className="max-h-[55vh] overflow-auto rounded-lg border border-slate-700"><table className="w-full min-w-[1040px] text-left text-sm"><thead className="sticky top-0 bg-[#10213a]"><tr>{["Way ID","Merchant","Drop-off","Review status","Candidate principal (MMK)","Source ledger date","Manifest outcome","Source row"].map(h=><th key={h} className="p-3">{h}</th>)}</tr></thead><tbody>{filtered.slice(currentPage*pageSize,(currentPage+1)*pageSize).map(r=><tr key={r.source_sha256+":"+r.source_detail_row} className="border-t border-slate-700"><td className="p-3 font-mono">{r.source_way_id}</td><td className="p-3">{r.merchant_name}</td><td className="p-3">{r.batch_drop_off||"—"}</td><td className={"p-3 "+(r.review_state==="DO_NOT_REPAY"?"text-emerald-300":r.review_state==="EXCLUDED_REPEAT"?"text-slate-400":"text-amber-300")}>{labels[r.review_state]}</td><td className="p-3 tabular-nums">{r.latest_way?amount(r.candidate_principal_mmk):"Excluded"}</td><td className="p-3">{r.source_ledger_payment_date||"—"}</td><td className="p-3">{r.manifest_outcome||"—"}</td><td className="p-3">{r.source_detail_row}</td></tr>)}</tbody></table>{!filtered.length&&<p className="p-4">No historical rows returned for this filter or your access scope.</p>}</div>
      <div className="flex items-center gap-3 text-sm"><button className={button} disabled={currentPage===0} onClick={()=>setPage(currentPage-1)}>Previous</button><span>Page {currentPage+1} of {pageCount}</span><button className={button} disabled={currentPage+1>=pageCount} onClick={()=>setPage(currentPage+1)}>Next</button></div>
    </>}
  </section>;
}
