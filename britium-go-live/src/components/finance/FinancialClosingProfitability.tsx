import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, Download, RefreshCw, ShieldCheck, Printer } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";

type Amount = number | string | null;
type Row = {
  month_start: string; source_as_of: string | null; source_filename: string | null;
  historical_ways: number | null; fee_potential_mmk: Amount;
  payroll_net_funding_basis_mmk: Amount; payroll_including_ssb_estimate_mmk: Amount;
  employer_ssb_estimate_mmk: Amount; payroll_rows_without_ssb: number | null;
  classified_nonpayroll_mmk: Amount; additional_reviewed_cost_mmk: Amount;
  identified_cost_mmk: Amount; provisional_comparison_mmk: Amount;
  corroborated_ways: number | null; corroborated_fee_mmk: Amount;
  corroborated_provider_cost_mmk: Amount; corroborated_net_mmk: Amount;
  posted_journals: number | null; posted_revenue_mmk: Amount; posted_cogs_mmk: Amount;
  posted_expense_mmk: Amount; posted_result_mmk: Amount; journal_imbalance_mmk: Amount;
  close_blocker: string; close_status: string;
  review_detail: Record<string, number> | null;
};
const fmt = (v: Amount | undefined) => v == null || !Number.isFinite(Number(v)) ? "—" :
  Number(v).toLocaleString("en-US",{maximumFractionDigits:2,minimumFractionDigits:0});
const money = (v: Amount | undefined) => v == null ? "—" : fmt(v)+" MMK";
const month = (v: string) => new Date(v+"T00:00:00Z").toLocaleDateString("en-GB",{month:"short",year:"numeric",timeZone:"UTC"});
const box = "rounded-xl border border-slate-700 bg-[#10293e] p-4";
const btn = "inline-flex items-center gap-2 rounded-lg border border-slate-600 px-3 py-2 text-sm font-semibold hover:bg-white/10 disabled:opacity-40";
const numeric = (v: Amount) => v == null ? "" : Number(v);
const csvText = (v: unknown) => {
  if (v == null) return "";
  const value = String(v);
  const safe = typeof v === "string" && /^[=+\-@\t\r]/.test(value) ? "'"+value : value;
  return '"'+safe.replace(/"/g,'""')+'"';
};
const checklist = [
  ["Revenue and COD", "Match delivered Way fees, contracts, invoices and service dates; exclude merchant COD principal and duplicate revenue."],
  ["Direct delivery costs", "Reconcile Royal, DK, NPT, gate and other provider invoices to actual completed services."],
  ["Payroll and employer contributions", "Verify Express-only allocation, employer SSB returns and missing withholding; salary cost and MD funding are separate."],
  ["Expenses and duplicate control", "Match cashbook vouchers and existing journal source references before any expense correction; never add the same cost twice."],
  ["Funding and intercompany", "Match MD/parent transfers to bank evidence; approved permanent contributions are equity, not operating revenue. Keep group balances separate."],
  ["Assets, accruals and tax", "Complete depreciation, non-operating items, accruals and tax review."],
  ["Final close authorization", "Reconcile complete trial balance and obtain Finance approval before closing Express or consolidating Ventures."]
] as const;

export default function FinancialClosingProfitability() {
  const [rows,setRows] = useState<Row[]>([]);
  const [period,setPeriod] = useState("all");
  const [rev,setRev] = useState(0);
  const [loading,setLoading] = useState(true);
  const [error,setError] = useState("");
  useEffect(()=>{
    let active = true;
    setLoading(true); setError(""); setRows([]);
    (async()=>{
      try {
        const {data,error:err} = await (supabase as any).from("be_financial_closing_profitability_v1")
          .select("*").order("month_start",{ascending:true});
        if(err) throw err;
        if(active) setRows((data ?? []) as Row[]);
      } catch(e) {
        if(active) setError(typeof e==="object" && e && "message" in e ? String(e.message) : "Unable to load closing evidence.");
      } finally { if(active) setLoading(false); }
    })();
    return ()=>{active=false;};
  },[rev]);
  const selected = useMemo(()=>period==="all"?rows:rows.filter(r=>r.month_start===period),[rows,period]);
  // Comparable months only: an absent source is not zero and December MTD is excluded.
  const comparable = selected.filter(r=>r.fee_potential_mmk!=null && r.identified_cost_mmk!=null);
  const total = (k: "fee_potential_mmk"|"identified_cost_mmk"|"provisional_comparison_mmk") =>
    comparable.length ? comparable.reduce((sum,r)=>sum+Number(r[k]),0) : null;
  const glRows=selected.filter(r=>r.posted_journals!=null);
  const glTotal=(k:"posted_revenue_mmk"|"posted_result_mmk")=>glRows.length?glRows.reduce((s,r)=>s+Number(r[k]),0):null;
  const exportCSV = () => {
    const header = ["Month","Evidence date","Historical pickup fee potential (NOT earned revenue)","Net payroll funding basis (NOT verified receipts)","Payroll incl estimated SSB","Estimated employer SSB","Classified nonpayroll","Additional reviewed cost","Identified cost (provisional)","Fee comparison (NOT P&L)","Posted journals","Posted GL revenue","Posted GL COGS","Posted GL expense","Posted GL result (partial)","Corroborated fee subset (non-additive)","Corroborated provider cost (non-additive)","Close status","Blocker"];
    const data=selected.map(r=>[r.month_start,r.source_as_of,numeric(r.fee_potential_mmk),numeric(r.payroll_net_funding_basis_mmk),numeric(r.payroll_including_ssb_estimate_mmk),numeric(r.employer_ssb_estimate_mmk),numeric(r.classified_nonpayroll_mmk),numeric(r.additional_reviewed_cost_mmk),numeric(r.identified_cost_mmk),numeric(r.provisional_comparison_mmk),r.posted_journals,numeric(r.posted_revenue_mmk),numeric(r.posted_cogs_mmk),numeric(r.posted_expense_mmk),numeric(r.posted_result_mmk),numeric(r.corroborated_fee_mmk),numeric(r.corroborated_provider_cost_mmk),r.close_status,r.close_blocker]);
    const csv="\uFEFF"+[header,...data].map(r=>r.map(csvText).join(",")).join("\r\n");
    const url=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"}));
    const a=document.createElement("a");a.href=url;a.download="Britium_Express_Closing_Review_"+period+".csv";a.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  };
  const sourceDates=Array.from(new Set(selected.map(r=>r.source_as_of).filter(Boolean)));
  return <section className="space-y-4" aria-label="Financial Closing and Profitability">
    <div className={box+" flex flex-wrap items-center justify-between gap-4"}>
      <div><div className="text-xs font-bold uppercase tracking-widest text-sky-300">Britium Express · standalone</div>
      <h2 className="mt-1 text-2xl font-bold">Financial Closing &amp; Profitability</h2>
      <p className="mt-1 max-w-2xl text-sm text-slate-300">Monthly evidence, live posted ledger, funding bridge and close readiness. No transactions are created here.</p></div>
      <div className="flex flex-wrap items-center gap-2">
        <label className="text-sm text-slate-300" htmlFor="close-period">Period</label>
        <select id="close-period" className="rounded-lg border border-slate-600 bg-slate-950 px-3 py-2 text-sm" value={period} onChange={e=>setPeriod(e.target.value)}>
          <option value="all">All evidence months</option>
          {rows.map(r=><option value={r.month_start} key={r.month_start}>{month(r.month_start)}</option>)}
        </select>
        <button type="button" className={btn} onClick={()=>setRev(v=>v+1)} disabled={loading}><RefreshCw size={16}/>Refresh</button>
        <button type="button" className={btn} onClick={exportCSV} disabled={loading||!selected.length}><Download size={16}/>CSV</button>
        <button type="button" className={btn} onClick={()=>window.print()} disabled={loading||!selected.length}><Printer size={16}/>Print / PDF</button>
      </div>
    </div>
    {loading ? <p role="status" className={box}>Loading authorized financial evidence…</p> :
     error ? <p role="alert" className={box+" text-rose-300"}>Unable to load: {error}. Retry or contact an authorized Finance administrator.</p> :
     !selected.length ? <p role="status" className={box}>No authorized closing evidence for this selection. Finance review or ledger administrator access is required.</p> :
     <>
       <div className="flex gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-amber-100">
       <AlertTriangle size={23} className="shrink-0 text-amber-300"/><div><strong>OPEN — actual P&amp;L not certified</strong><p className="mt-1 text-sm">Historical fees use pickup records, not earned revenue. Expense evidence is incomplete. Do not add corroborated fees or GL totals to historical fee potential. December is partial until complete registers arrive.</p></div></div>
       <section aria-label="Comparable evidence" className="grid gap-3 sm:grid-cols-3">
         {([["Historical fee potential",total("fee_potential_mmk")],["Identified cost",total("identified_cost_mmk")],["Provisional comparison — NOT P&L",total("provisional_comparison_mmk")]] as const).map(([label,v])=><div key={label} className={box}><p className="text-sm text-slate-300">{label}</p><p className={"mt-2 text-2xl font-bold tabular-nums "+(v!=null&&v<0?"text-rose-300":"text-white")}>{money(v)}</p><p className="mt-2 text-xs text-slate-400">{comparable.length} month(s) with both sources; incomplete months excluded</p></div>)}
       </section>
       <div className={box}>
         <div className="flex flex-wrap items-end justify-between gap-2"><div><h3 className="font-bold text-sky-200">Historical reconciliation by month</h3><p className="mt-1 text-xs text-slate-400">Evidence date: {sourceDates.join(", ")||"Unavailable"}. All amounts in MMK; — means missing, not zero.</p></div><span className="text-xs text-slate-400">Identified cost includes estimated employer SSB.</span></div>
         <div className="mt-3 overflow-x-auto"><table className="w-full whitespace-nowrap text-right text-xs"><thead className="border-b border-slate-600 text-slate-300"><tr>{["Month","Ways","Pickup fee potential","Payroll incl. SSB","Non-payroll","Additional reviewed","Identified costs","Comparison (NOT profit)","Close status"].map((h,i)=><th key={h} className={"px-3 py-3 font-semibold "+(i===0||i===8?"text-left":"")}>{h}</th>)}</tr></thead><tbody>
         {selected.map(r=><tr key={r.month_start} className="border-b border-slate-700/70 hover:bg-white/5"><th scope="row" className="px-3 py-3 text-left">{month(r.month_start)}</th>{[r.historical_ways,r.fee_potential_mmk,r.payroll_including_ssb_estimate_mmk,r.classified_nonpayroll_mmk,r.additional_reviewed_cost_mmk,r.identified_cost_mmk].map((v,i)=><td key={i} className="px-3 py-3 tabular-nums">{fmt(v)}</td>)}<td className={"px-3 py-3 font-bold tabular-nums "+(r.provisional_comparison_mmk!=null&&Number(r.provisional_comparison_mmk)<0?"text-rose-300":"text-slate-100")}>{fmt(r.provisional_comparison_mmk)}</td><td className="px-3 py-3 text-left text-amber-300">Open · {r.close_blocker}</td></tr>)}
         </tbody></table></div>
       </div>
       <section className={box}><h3 className="font-bold text-sky-200">Live posted GL — accounting-date basis</h3><p className="mt-1 text-sm text-slate-400">Posted MMK revenue {money(glTotal("posted_revenue_mmk"))} · Posted partial result {money(glTotal("posted_result_mmk"))}. The existing ledger has not been established as a complete Express-only trial balance; verify entity allocation before actual P&amp;L.</p>
       <div className="mt-3 overflow-x-auto"><table className="w-full whitespace-nowrap text-right text-xs"><thead className="border-b border-slate-600 text-slate-300"><tr>{["Month","Posted journals","Net revenue","Net COGS","Net expenses","Posted result (partial)","Journal imbalance"].map((h,i)=><th key={h} className={"px-3 py-2 "+(i===0?"text-left":"")}>{h}</th>)}</tr></thead><tbody>{selected.map(r=><tr className="border-b border-slate-700/70" key={r.month_start}><th scope="row" className="px-3 py-2 text-left">{month(r.month_start)}</th>{[r.posted_journals,r.posted_revenue_mmk,r.posted_cogs_mmk,r.posted_expense_mmk,r.posted_result_mmk,r.journal_imbalance_mmk].map((v,i)=><td key={i} className="px-3 py-2 tabular-nums">{fmt(v)}</td>)}</tr>)}</tbody></table></div></section>
       <section className={box}><h3 className="font-bold text-sky-200">Payroll and MD funding bridge</h3><p className="mt-1 text-sm text-slate-400">Net payroll is the MD-confirmed funding basis, not a verified bank receipt. Do not count funding as income or post it again. Employer contributions are estimated from reported withholding.</p>
       <div className="mt-3 overflow-x-auto"><table className="w-full whitespace-nowrap text-right text-xs"><thead className="border-b border-slate-600"><tr>{["Month","Net salary / funding basis","Payroll cost incl. estimated SSB","Employer SSB estimate","Payroll rows without withholding"].map((h,i)=><th key={h} className={"px-3 py-2 "+(i===0?"text-left":"")}>{h}</th>)}</tr></thead><tbody>{selected.map(r=><tr key={r.month_start} className="border-b border-slate-700/70"><th scope="row" className="px-3 py-2 text-left">{month(r.month_start)}</th>{[r.payroll_net_funding_basis_mmk,r.payroll_including_ssb_estimate_mmk,r.employer_ssb_estimate_mmk,r.payroll_rows_without_ssb].map((v,i)=><td key={i} className="px-3 py-2 tabular-nums">{fmt(v)}</td>)}</tr>)}</tbody></table></div></section>
       {selected.filter(r=>r.corroborated_ways!=null).map(r=><section className={box} key={r.month_start}><h3 className="font-bold text-sky-200">{month(r.month_start)} corroborated service-fee subset</h3><p className="mt-1 text-sm text-slate-400">Partial workbook-to-production match, as of {r.source_as_of}. Non-additive; this is neither full revenue nor authorization to settle.</p><div className="mt-3 grid gap-3 sm:grid-cols-4">{([["Matched Ways",fmt(r.corroborated_ways)],["Gross fee",money(r.corroborated_fee_mmk)],["Provider cost",money(r.corroborated_provider_cost_mmk)],["Net contribution",money(r.corroborated_net_mmk)]] as const).map(([label,v])=><div key={label} className="rounded-lg bg-slate-950/40 p-3"><p className="text-xs text-slate-400">{label}</p><p className="mt-1 text-lg font-bold tabular-nums">{v}</p></div>)}</div><div className="mt-3 grid gap-2 text-sm sm:grid-cols-2"><p>Linked discrepancies: {fmt(r.review_detail?.linked_discrepancies)}</p><p>No current review match: {fmt(r.review_detail?.no_matching_current_review)}</p><p>No unique link: {fmt(r.review_detail?.no_unique_link)}</p><p>Held at source: {fmt(r.review_detail?.held_at_source)}</p></div></section>)}
       <section className={box}><div className="flex items-center gap-2"><ShieldCheck className="text-emerald-300" size={21}/><h3 className="font-bold">Close readiness &amp; reconciliation queue</h3></div><p className="mt-1 text-xs text-slate-400">Read-only review. No accounting periods are locked or closed by this workspace.</p><div className="mt-3 divide-y divide-slate-700">{checklist.map(([title,detail])=><div key={title} className="flex flex-wrap items-start justify-between gap-2 py-3"><div className="max-w-[85%]"><p className="font-semibold">{title}</p><p className="mt-1 text-sm text-slate-400">{detail}</p></div><span className="rounded-full bg-amber-500/15 px-3 py-1 text-xs font-bold text-amber-300">OPEN</span></div>)}</div><div className="mt-3 flex flex-wrap gap-3 text-sm"><a className="text-sky-300 underline" href="#/finance/accounting">Accounting workspace</a><a className="text-sky-300 underline" href="#/finance/third-party-settlement">Provider settlement</a><a className="text-sky-300 underline" href="#/finance/merchant-settlement">Merchant settlement</a></div></section>
     </>}
  </section>;
}
