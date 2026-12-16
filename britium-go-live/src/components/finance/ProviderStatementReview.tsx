import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useProviderReconciliationLive } from "@/hooks/useProviderReconciliationLive";

export type StatementEvidence = {
  provider: string; source_document?: string; source_sheet?: string; source_row?: number; statement_way_id: string;
  production_way_id?: string; provider_waybill?: string; status?: string; delivery_date?: string;
  payment_date?: string; statement_cod_mmk?: string; provider_charge_mmk?: string;
  cod_fee_mmk?: string; net_receipt_mmk?: string; source_review?: string; branch_final_mmk?: string; management_verified?: boolean;
};
type Row = { id: number; source_document: string; evidence: StatementEvidence; delivery_way_id: string|null;
  registered_date: string|null; expected_cod_mmk: number|null; live_provider: string|null;
  live_outcome: string|null; review_state: string; posted_receipt_mmk: number|null; };
type Result = { total: number; summary: Record<string,number>; rows: Row[]; documents?:string[]; as_of: string; };
const client = supabase as unknown as { rpc(name:string,args:Record<string,unknown>):Promise<{data:unknown,error:{message:string}|null}> };
const cols = ["Provider","Source sheet","Source row","Statement Way ID","Production Way ID","Provider waybill","Statement delivery status","Drop date","Payment received date","Statement COD MMK","Provider delivery charge MMK","COD fee MMK","Statement net receipt MMK","Reconciliation result","Branch or Sky final delivery MMK"];
const keys = ["provider","source_sheet","source_row","statement_way_id","production_way_id","provider_waybill","status","delivery_date","payment_date","statement_cod_mmk","provider_charge_mmk","cod_fee_mmk","net_receipt_mmk","source_review","branch_final_mmk"] as const;
const btn="rounded-lg border border-sky-400/40 bg-[#123149] px-3 py-2 text-sm text-white disabled:opacity-50";
const money=(v:unknown)=>v==null||v===""?"—":Number(v).toLocaleString("en-US",{maximumFractionDigits:2});
const cell=(v:unknown)=>{const s=String(v??"");return '"'+(/^[=+@\-]/.test(s)?"'"+s:s).replace(/"/g,'""')+'"';};
function download(name:string, rows:unknown[][]){
  const url=URL.createObjectURL(new Blob(["\ufeff",rows.map(r=>r.map(cell).join(",")).join("\r\n")],{type:"text/csv;charset=utf-8"}));
  const a=document.createElement("a");a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
export default function ProviderStatementReview({onReview}:{onReview:(wayId:string,evidence:StatementEvidence)=>void}) {
  const [result,setResult]=useState<Result|null>(null);
  const [error,setError]=useState(""); const [message,setMessage]=useState("");
  const [busy,setBusy]=useState(false);const [expanded,setExpanded]=useState(false);
  const [documentName,setDocumentName]=useState("");
  const [search,setSearch]=useState(""); const [month,setMonth]=useState("");const [filter,setFilter]=useState("OPEN");
  const seq=useRef(0);
  const refresh=useCallback(async()=>{
    const token=++seq.current;
    try{
      const {data,error}=await client.rpc("be_finance_provider_statement_review_v1",{p_document:documentName||null,p_limit:500});
      if(error)throw error;
      if(token===seq.current){setResult(data as Result);setError("");}
    }catch(e){if(token===seq.current)setError((e as Error).message||"Unable to load report evidence");}
  },[documentName]);
  useEffect(()=>{void refresh();return ()=>{seq.current++;};},[refresh]);
  useProviderReconciliationLive(()=>void refresh(),busy);
  const rows=useMemo(()=> (result?.rows||[]).filter(r=>
    (filter==="ALL"||filter==="OPEN"&&r.review_state!=="POSTED_MATCH"||filter===r.review_state)
    &&(!month||r.registered_date?.startsWith(month))
    &&(!search||[r.delivery_way_id,r.evidence.statement_way_id,r.evidence.provider,r.source_document].join(" ").toLowerCase().includes(search.toLowerCase()))
  ),[result,filter,search,month]);
  async function upload(file:File|undefined){
    if(!file)return;setBusy(true);setError("");setMessage("");
    try{
      if(file.size>5*1024*1024)throw Error("Maximum report size is 5 MB.");
      const XLSX=await import("xlsx");
      const book=XLSX.read(await file.arrayBuffer(),{type:"array",raw:true});
      const sheet=book.Sheets[book.SheetNames[0]];
      const records=XLSX.utils.sheet_to_json<Record<string,unknown>>(sheet,{defval:"",raw:false});
      if(!records.length||records.length>500)throw Error("Use one report with 1–500 data rows.");
      if(!["Provider","Statement Way ID","Production Way ID"].every(h=>Object.prototype.hasOwnProperty.call(records[0],h)))throw Error("Use the standard reconciliation template; map source and Production Way IDs first.");
      const normalized=records.map((r,i)=>{
        const row:Record<string,unknown>={};
        keys.forEach((key,j)=>{const value=String(r[cols[j]]??"").trim();row[key]=value||null;});
        row.source_row=Number(row.source_row)||i+2;row.status=String(row.status??"").toUpperCase();return row;
      });
      if(normalized.some(r=>!r.provider||!r.statement_way_id))throw Error("Every row needs a Provider and Statement Way ID.");
      const {data,error}=await client.rpc("be_finance_import_provider_statement_v1",{p_document:file.name,p_rows:normalized});
      if(error)throw error;
      const receipt=data as {inserted:number;submitted:number};
      setMessage(receipt.inserted+" new evidence rows staged; "+(receipt.submitted-receipt.inserted)+" exact duplicates skipped. No cash or revenue posted.");
      await refresh();
    }catch(e){setError((e as Error).message||"Report could not be imported");}finally{setBusy(false);}
  }
  return <section className="rounded-lg border border-slate-500/60 bg-[#102f49] p-3 space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="font-semibold">Live provider statement reconciliation</h3>
      <button className={btn} onClick={()=>setExpanded(v=>!v)} type="button">{expanded?"Hide":"Review reports"}</button>
    </div>
    {result&&<div className="flex flex-wrap gap-3 text-sm"><span>{result.total.toLocaleString()} evidence rows</span><span className="text-emerald-200">{result.summary.READY_FOR_FINANCE_REVIEW||0} ready for Finance review</span><span>{result.total-(result.summary.POSTED_MATCH||0)-(result.summary.READY_FOR_FINANCE_REVIEW||0)} exceptions</span><span>{result.summary.POSTED_MATCH||0} matched posted</span></div>}
    {error&&<p role="alert" className="text-red-300">{error}</p>}{message&&<p role="status" className="text-emerald-200">{message}</p>}
    {expanded&&<>
      <p className="text-sm text-slate-200">Import the standardized provider statement as CSV or Excel. Evidence is compared with current delivery and Finance records; it never posts money automatically.</p>
      <div className="flex flex-wrap gap-2 items-center">
        <button className={btn} type="button" onClick={()=>download("provider-reconciliation-template.csv",[cols])}>Download template</button>
        <label className={btn}>{busy?"Importing…":"Import evidence"} <input className="block max-w-[240px] text-xs" type="file" accept=".csv,.xlsx,.xls" disabled={busy} onChange={e=>{void upload(e.target.files?.[0]);e.target.value="";}}/></label>
        <button className={btn} type="button" onClick={()=>void refresh()}>Refresh</button>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <select className="rounded border border-slate-500 bg-[#071827] p-2" value={documentName} onChange={e=>setDocumentName(e.target.value)}><option value="">All reports (recent 500 rows)</option>{result?.documents?.map(d=><option key={d}>{d}</option>)}</select>
        <input className="rounded border border-slate-500 bg-[#071827] p-2" placeholder="Way ID, provider, report" value={search} onChange={e=>setSearch(e.target.value)}/>
        <label>Registration month <input className="rounded border border-slate-500 bg-[#071827] p-2" type="month" value={month} onChange={e=>setMonth(e.target.value)}/></label>
        <select className="rounded border border-slate-500 bg-[#071827] p-2" value={filter} onChange={e=>setFilter(e.target.value)}><option value="OPEN">Open / review</option><option value="ALL">All evidence</option>{Object.keys(result?.summary||{}).sort().map(s=><option key={s} value={s}>{s.replace(/_/g," ")}</option>)}</select>
        <button className={btn} type="button" onClick={()=>download("provider-reconciliation-exceptions.csv",[["Report","Statement Way ID","Production Way ID","Registered date","Provider","Statement COD","Live COD","Net receipt","Review state","Source finding"],...rows.filter(r=>!["POSTED_MATCH","READY_FOR_FINANCE_REVIEW"].includes(r.review_state)).map(r=>[r.source_document,r.evidence.statement_way_id,r.delivery_way_id,r.registered_date,r.evidence.provider,r.evidence.statement_cod_mmk,r.expected_cod_mmk,r.evidence.net_receipt_mmk,r.review_state,r.evidence.source_review])])}>Export exceptions</button>
      </div>
      <p className="text-xs text-slate-300">Showing {rows.length} of up to 500 recent evidence rows. Filter by actual registered month; unmatched rows have no registered month.</p>
      <div className="overflow-auto max-h-[420px]"><table className="w-full text-sm text-left"><thead className="sticky top-0 bg-[#20415b]"><tr>{["Statement Way","Production Way","Provider","Live COD","Receipt","Status","Action"].map(h=><th className="p-2" key={h}>{h}</th>)}</tr></thead><tbody>{rows.map(r=><tr className="border-b border-slate-600" key={r.id}><td className="p-2">{r.evidence.statement_way_id}</td><td className="p-2">{r.delivery_way_id||"Unmatched"}</td><td className="p-2">{r.evidence.provider}</td><td className="p-2">{money(r.expected_cod_mmk)}</td><td className="p-2">{money(r.evidence.net_receipt_mmk)}</td><td className="p-2">{r.review_state.replace(/_/g," ")}</td><td className="p-2">{r.review_state==="READY_FOR_FINANCE_REVIEW"&&r.delivery_way_id&&<button className={btn} type="button" onClick={()=>onReview(r.delivery_way_id!,{...r.evidence,source_document:r.source_document})}>Review Way</button>}</td></tr>)}</tbody></table></div>
    </>}
  </section>
}
