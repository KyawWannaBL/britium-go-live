import { useEffect, useMemo, useState } from "react";
import { Download, RefreshCw, AlertTriangle } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";

type Num = number | string | null | undefined;
type Month = {
  month_start: string; source_as_of?: string; historical_ways: Num;
  exact_parcel_matches: Num; reference_only: Num; ambiguous_parcel_matches: Num;
  active_settlement_links: Num; ambiguous_settlement_links: Num;
  historical_review_matches: Num; review_do_not_repay: Num; review_verify_unpaid: Num;
  fee_potential_mmk: Num; payroll_including_ssb_estimate_mmk: Num; employer_ssb_estimate_mmk: Num;
  payroll_net_funding_basis_mmk: Num; classified_nonpayroll_mmk: Num; additional_reviewed_cost_mmk: Num;
  identified_cost_mmk: Num; provisional_comparison_mmk: Num;
  corroborated_ways: Num; corroborated_fee_mmk: Num; corroborated_provider_cost_mmk: Num;
  posted_revenue_mmk: Num; posted_cogs_mmk: Num; posted_expense_mmk: Num; posted_result_mmk: Num; posted_journals: Num;
  close_blocker?: string;
  expense_categories?: Record<string, Num>;
  management_assertion?: {status: string; reported_on: string; basis: string};
};
type Batch = {batch_number:string; merchant_name:string; period_from:string|null; period_to:string|null;
  status:string; payment_status:string; batch_net_payable:Num; paid_amount:Num; outstanding_amount:Num;
  confirmed_payment_mmk:Num; item_count:Num; missing_delivery_dates:Num; duplicate_or_unlinked_items:Num;
  evidence_status:string};
type Report = {from_month:string; through_month:string; cutoff_date:string; snapshot_date:string;
  months:Month[]; batches:Batch[];
  confirmed_in_period:Record<string,Num>; posted_gl_position:Record<string,Num>; unallocated_funding:Record<string,Num>};
const box="rounded-xl border border-slate-700 bg-[#10293e] p-4";
const button="inline-flex items-center gap-2 rounded-lg border border-slate-600 px-3 py-2 text-sm font-semibold hover:bg-white/10 disabled:opacity-40";
const numeric=(v:Num):number|null=>v==null||v===""||!Number.isFinite(Number(v))?null:Number(v);
const sumStrict=(values:Num[]):number|null=>values.length&&values.every(v=>numeric(v)!=null)?values.reduce<number>((a,v)=>a+Number(v),0):null;
const fmt=(v:Num)=>numeric(v)==null?"—":Number(v).toLocaleString("en-US",{maximumFractionDigits:2});
const direct=(m:Month)=>sumStrict(["commission_branch_mmk","fleet_fuel_maintenance_mmk","fleet_branch_rent_mmk","gate_delivery_mmk"].map(k=>m.expense_categories?.[k]));
const admin=(m:Month)=>sumStrict(["communication_it_mmk","office_staff_supplies_mmk"].map(k=>m.expense_categories?.[k]));
const labels:Record<string,string>={
  SYSTEM_PAYMENT_CONFIRMED_DO_NOT_REPAY:"System confirmed paid — do not repay",
  UNAPPROVED_OR_REVIEW_REQUIRED:"Draft/review — unsupported",
  HOLD_PERIOD_OR_PRE_NOV_REVIEW:"Hold — missing period or pre-November overlap",
  HOLD_SERVICE_DATE_EVIDENCE:"Hold — delivery date evidence",
  HOLD_ITEM_RECONCILIATION:"Hold — item reconciliation",
  HOLD_PAYMENT_RECONCILIATION:"Hold — payment reconciliation",
  SYSTEM_SUPPORTED_OUTSTANDING_BANK_REVIEW:"System-supported — bank review required",
  HOLD_OTHER_REVIEW:"Hold — other review"
};
const todayMonth=()=>{const parts=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Yangon",year:"numeric",month:"2-digit"}).formatToParts(new Date());return parts.find(p=>p.type==="year")?.value+"-"+parts.find(p=>p.type==="month")?.value;};
const notes=[
  "Management estimate only: pickup fee potential is NOT earned revenue or a certified profit and loss statement. Missing evidence is blank, not zero.",
  "Classified potential COGS is commission/branch, fleet fuel/maintenance, fleet/branch rent and gate/delivery; provisional classification of existing cashbook evidence. Payroll and additional reviewed costs are unallocated between direct and admin costs.",
  "Identified costs include payroll incl estimated employer SSB, classified nonpayroll and additional reviewed cost once. Corroborated provider costs and posted GL are non-additive. December 2026 lacks full payroll.",
  "Way matches are exact normalized Way ID only; unmatched references are not new parcels. Multiple candidates require review.",
  "Before November 2026: management-reported settled; supporting records pending. Do not repay or change ledger based solely on this assertion. November–December payments ongoing.",
  "Batch snapshot is current, not historical as-of; dated batches selected by period end, undated batches displayed separately and excluded from dated totals. Confirmed payment flow uses payment date. Never add batch balance to GL merchant payable.",
  "Approved unpaid balance is a system candidate, not a verified debt. Service dates, active item amounts, duplicate Way/parcel checks and confirmed payments must reconcile; bank/merchant evidence review still required.",
  "Posted GL position uses journal accounting date through cutoff; not a complete standalone trial balance. Capital movement and unallocated funding are not revenue; unallocated receipts and overlap must not be added to payroll funding.",
  "No expense, journal, parcel, batch or payment is created here. Actual period closure remains open."
];
export function reportSheets(r:Report) {
  const dated=r.batches.filter(b=>b.period_to!=null);
  const supported=dated.filter(b=>b.evidence_status==="SYSTEM_SUPPORTED_OUTSTANDING_BANK_REVIEW");
  const approved=dated.filter(b=>b.status==="APPROVED"||b.status==="PARTIALLY_PAID");
  const unapproved=dated.filter(b=>b.evidence_status==="UNAPPROVED_OR_REVIEW_REQUIRED");
  const total=(xs:Batch[])=>sumStrict(xs.map(b=>b.outstanding_amount));
  const m=r.months;
  const expected=(Number(r.through_month.slice(0,4))-Number(r.from_month.slice(0,4)))*12+Number(r.through_month.slice(5,7))-Number(r.from_month.slice(5,7))+1;
  const completeRange=m.length===expected;
  const periodSum=(get:(row:Month)=>Num)=>completeRange?sumStrict(m.map(get)):null;
  return {
    summary:[
      ["Britium Express — management reconciliation (MMK)","Value","Basis"],
      ["From month",r.from_month,"Whole calendar months"],["Through month",r.through_month,"Cutoff: "+r.cutoff_date],
      ["Snapshot date",r.snapshot_date,"Current batch status"],
      ["Historical fee potential",periodSum(x=>x.fee_potential_mmk),"Not earned revenue"],
      ["Classified potential direct costs",periodSum(direct),"Known cashbook categories only"],
      ["Identified administrative costs",periodSum(admin),"Communication/IT and office/staff supplies only"],
      ["Payroll incl estimated employer SSB",periodSum(x=>x.payroll_including_ssb_estimate_mmk),"Direct/admin allocation not established"],
      ["Additional reviewed costs",periodSum(x=>x.additional_reviewed_cost_mmk),"Non-additive to existing GL; classification pending"],
      ["Total identified costs",periodSum(x=>x.identified_cost_mmk),"Not full expenses"],
      ["Fee potential less identified costs",periodSum(x=>x.provisional_comparison_mmk),"Illustrative only; not actual profit"],
      ["Actual P&L","NOT CERTIFIED","Missing revenue/expense evidence"],
      ["Posted GL revenue (partial)",periodSum(x=>x.posted_revenue_mmk),"Not additive to historical estimates"],
      ["Posted GL COGS (partial)",periodSum(x=>x.posted_cogs_mmk),"Not additive"],
      ["Posted GL expenses (partial)",periodSum(x=>x.posted_expense_mmk),"Not additive"],
      ["Posted GL result (partial)",periodSum(x=>x.posted_result_mmk),"Incomplete ledger coverage"],
      ["Confirmed payments in selected period",numeric(r.confirmed_in_period.confirmed_payment_mmk),"System-confirmed, payment date; external bank review required"],
      ["Confirmed payment records",numeric(r.confirmed_in_period.payment_records),"System records only"],
      ["Approved unpaid candidate balance",total(approved),"Current dated batch snapshot; not verified debt"],
      ["System-supported outstanding",total(supported),"Blank if none supported; bank/merchant evidence still required"],
      ["System-supported batch count",supported.length,"No supported batches does not mean no debt"],
      ["Draft/review balance",total(unapproved),"Unsupported, not payable authorization"],
      ["Undated batches excluded",r.batches.length-dated.length,"See batch sheet"],
    ],
    months:[["Month","As of","Ways","Exact parcel matches","Reference only","Ambiguous parcel","Active batch links","Ambiguous batch links","Review matches","Do not repay review","Verify unpaid review","Fee potential (not revenue)","Potential direct costs","Admin identified","Payroll incl SSB","Employer SSB estimate","Additional reviewed","Identified costs","Illustrative comparison (not P&L)","Corroborated Ways non-additive","Corroborated fee non-additive","Provider cost non-additive","Posted revenue","Posted COGS","Posted expenses","Posted result","Payroll funding basis (not receipt)","Management settlement status","Close blocker"],
      ...m.map(x=>[x.month_start,x.source_as_of??"",numeric(x.historical_ways),numeric(x.exact_parcel_matches),numeric(x.reference_only),numeric(x.ambiguous_parcel_matches),numeric(x.active_settlement_links),numeric(x.ambiguous_settlement_links),numeric(x.historical_review_matches),numeric(x.review_do_not_repay),numeric(x.review_verify_unpaid),numeric(x.fee_potential_mmk),direct(x),admin(x),numeric(x.payroll_including_ssb_estimate_mmk),numeric(x.employer_ssb_estimate_mmk),numeric(x.additional_reviewed_cost_mmk),numeric(x.identified_cost_mmk),numeric(x.provisional_comparison_mmk),numeric(x.corroborated_ways),numeric(x.corroborated_fee_mmk),numeric(x.corroborated_provider_cost_mmk),numeric(x.posted_revenue_mmk),numeric(x.posted_cogs_mmk),numeric(x.posted_expense_mmk),numeric(x.posted_result_mmk),numeric(x.payroll_net_funding_basis_mmk),x.management_assertion?.status??"",x.close_blocker??""])],
    expenses:[["Month","Commission/branch","Fleet fuel/maintenance","Fleet/branch rent","Gate/delivery","Communication/IT","Office/staff supplies","Classified nonpayroll total","Payroll incl estimated SSB","Additional reviewed","Identified cost"],
      ...m.map(x=>[x.month_start,...["commission_branch_mmk","fleet_fuel_maintenance_mmk","fleet_branch_rent_mmk","gate_delivery_mmk","communication_it_mmk","office_staff_supplies_mmk"].map(k=>numeric(x.expense_categories?.[k])),numeric(x.classified_nonpayroll_mmk),numeric(x.payroll_including_ssb_estimate_mmk),numeric(x.additional_reviewed_cost_mmk),numeric(x.identified_cost_mmk)])],
    batches:[["Batch no.","Merchant","Period from","Period end","Batch status","Payment status","Net payable","Recorded paid","Current outstanding","Confirmed records amount (all dates)","Active items","Missing service date","Duplicate or unlinked items","Evidence result","In dated range"],
      ...r.batches.map(b=>[b.batch_number,b.merchant_name,b.period_from,b.period_to,b.status,b.payment_status,numeric(b.batch_net_payable),numeric(b.paid_amount),numeric(b.outstanding_amount),numeric(b.confirmed_payment_mmk),numeric(b.item_count),numeric(b.missing_delivery_dates),numeric(b.duplicate_or_unlinked_items),labels[b.evidence_status]??b.evidence_status,b.period_to?"Yes":"No — undated"])],
    position:[
      ["Posted GL position at "+r.cutoff_date,"MMK","Basis (not complete financial position)"],
      ["Posted journal count",numeric(r.posted_gl_position.posted_journals),"Accounting dates through cutoff"],
      ["Accounts receivable",numeric(r.posted_gl_position.gl_receivables_mmk),"RECEIVABLES group, net debit"],
      ["Accounts payable",numeric(r.posted_gl_position.gl_accounts_payable_mmk),"ACCOUNTS_PAYABLE group, net credit"],
      ["Merchant payable",numeric(r.posted_gl_position.gl_merchant_payable_mmk),"MERCHANT_PAYABLE group, net credit"],
      ["COD liabilities",numeric(r.posted_gl_position.gl_cod_liabilities_mmk),"COD_LIABILITIES group, net credit"],
      ["Capital movement in selected period",numeric(r.posted_gl_position.gl_capital_movement_mmk),"CAPITAL group, net credit; not operating revenue"],
      ["MD receipts awaiting company allocation",numeric(r.unallocated_funding.unallocated_receipts_mmk),"Source reference, not verified Express funding"],
      ["MD funding overlap held",numeric(r.unallocated_funding.held_overlap_mmk),"Not counted again"],
    ],
    controls:[["Control / interpretation"],...notes.map(n=>[n]),...m.filter(x=>x.management_assertion).map(x=>[x.month_start+" — "+x.management_assertion?.basis])]
  };
}

export default function PeriodReconciliationReport(){
  const [from,setFrom]=useState("2026-04");
  const [through,setThrough]=useState("2026-12");
  const [report,setReport]=useState<Report|null>(null);
  const [busy,setBusy]=useState(false);
  const [exporting,setExporting]=useState(false);
  const [error,setError]=useState("");
  const [seq,setSeq]=useState(0);
  const valid=from&&through&&from<=through&&through<=todayMonth();
  useEffect(()=>{
    let mounted=true;
    setReport(null);setError("");setBusy(Boolean(valid));
    if(valid) void (async()=>{
      try{
        const result=await (supabase as any).rpc("be_financial_reconciliation_report_v1",{p_from:from+"-01",p_through:through+"-01"});
        if(result.error)throw result.error;
        if(!result.data||!Array.isArray(result.data.months)||!Array.isArray(result.data.batches))throw new Error("Invalid report response");
        if(mounted)setReport(result.data as Report);
      }catch(e){if(mounted)setError(e instanceof Error?e.message:typeof e==="object"&&e&&"message" in e?String(e.message):"Unable to load the reconciliation.");}
      finally{if(mounted)setBusy(false);}
    })();
    return()=>{mounted=false};
  },[from,through,seq,valid]);
  const current=report&&report.from_month===from+"-01"&&report.through_month===through+"-01"?report:null;
  const sheets=useMemo(()=>current?reportSheets(current):null,[current]);
  const exportWorkbook=async()=>{
    if(!current||!sheets||exporting)return;
    setExporting(true);setError("");
    try{
      const XLSX=await import("xlsx");
      const wb=XLSX.utils.book_new();
      const names={summary:"Period summary",months:"Monthly reconciliation",expenses:"Expense evidence",batches:"Merchant batches",position:"GL and funding",controls:"Controls"};
      for(const key of Object.keys(names) as (keyof typeof names)[]){
        const ws=XLSX.utils.aoa_to_sheet(sheets[key]);
        ws["!cols"]=sheets[key][0].map((h,i)=>({wch:Math.min(70,Math.max(i===0?23:18,String(h).length+2))}));
        XLSX.utils.book_append_sheet(wb,ws,names[key]);
      }
      XLSX.writeFile(wb,"Britium_Express_Reconciliation_"+from+"_to_"+through+".xlsx");
    }catch(e){setError(e instanceof Error?e.message:"Unable to download workbook");}
    finally{setExporting(false);}
  };
  return <section className={box+" space-y-4"} aria-label="Period financial reconciliation">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><h2 className="text-xl font-bold text-sky-200">Period reconciliation &amp; estimated financial report</h2>
      <p className="mt-1 text-sm text-slate-300">Britium Express · historical Way matches, expense evidence, settlement balances and posted accounting position.</p></div>
      <button className={button} type="button" disabled={!sheets||busy||exporting} onClick={exportWorkbook}><Download size={17}/>{exporting?"Preparing…":"Download full Excel report"}</button>
    </div>
    <div className="flex flex-wrap items-end gap-3">
      <label className="text-sm text-slate-300">From month<input type="month" aria-label="Reconciliation from month" className="mt-1 block rounded-lg border border-slate-600 bg-slate-950 p-2" value={from} max={through||todayMonth()} onChange={e=>setFrom(e.target.value)}/></label>
      <label className="text-sm text-slate-300">Through month<input type="month" aria-label="Reconciliation through month" className="mt-1 block rounded-lg border border-slate-600 bg-slate-950 p-2" value={through} min={from} max={todayMonth()} onChange={e=>setThrough(e.target.value)}/></label>
      <button type="button" className={button} onClick={()=>setSeq(n=>n+1)} disabled={busy||!valid}><RefreshCw size={16}/>Refresh</button>
    </div>
    <div className="flex gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-100"><AlertTriangle size={20} className="shrink-0"/>Management evidence only. Actual P&amp;L and merchant liability are not certified; missing values are not zero. No payment or ledger entry is created.</div>
    {!valid?<p role="alert">Choose a valid month range.</p>:busy?<p role="status">Reconciling production evidence…</p>:error?<p role="alert" className="text-rose-300">{error}</p>:null}
    {current&&sheets&&<>
      <p className="text-xs text-slate-400">Ledger cutoff: {current.cutoff_date} · Batch status snapshot: {current.snapshot_date} · MMK</p>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {sheets.summary.slice(4,23).filter(r=>typeof r[1]==="number"||r[1]===null).map((r,i)=><div key={i} className="rounded-lg bg-slate-950/40 p-3"><p className="text-xs text-slate-300">{r[0]}</p><p className="mt-1 text-xl font-bold tabular-nums">{fmt(r[1] as Num)}</p><p className="mt-1 text-xs text-slate-400">{r[2]}</p></div>)}
      </div>
      <h3 className="font-bold text-sky-200">Monthly Way reconciliation &amp; cost evidence</h3>
      <div className="overflow-x-auto"><table className="w-full whitespace-nowrap text-right text-xs"><thead><tr>{["Month","Historical Ways","Exact parcel links","Reference only","Active batch links","Fee potential","Potential direct costs","Admin identified","Unallocated payroll incl SSB","Identified costs","Illustrative result","Settlement statement"].map((h,i)=><th className={"border-b border-slate-600 px-2 py-2 "+(i===0||i===11?"text-left":"")} key={h}>{h}</th>)}</tr></thead>
      <tbody>{current.months.map(m=><tr key={m.month_start} className="border-b border-slate-700"><th scope="row" className="px-2 py-2 text-left">{m.month_start.slice(0,7)}</th>{[m.historical_ways,m.exact_parcel_matches,m.reference_only,m.active_settlement_links,m.fee_potential_mmk,direct(m),admin(m),m.payroll_including_ssb_estimate_mmk,m.identified_cost_mmk,m.provisional_comparison_mmk].map((v,i)=><td key={i} className="px-2 py-2 tabular-nums">{fmt(v)}</td>)}<td className="px-2 py-2 text-left text-amber-200">{m.management_assertion?.status==="MANAGEMENT_REPORTED_SETTLED_EVIDENCE_PENDING"?"Reported settled · evidence pending":m.management_assertion?.status==="ONGOING_VERIFIED_ONLY"?"Ongoing · verify only":"—"}</td></tr>)}</tbody></table></div>
      <h3 className="font-bold text-sky-200">Merchant settlement reconciliation</h3>
      <p className="text-sm text-slate-300">Only current batch balances are shown, by batch period end. Undated batches are shown for review but excluded from dated totals. Confirmed payments use actual payment date. No batch balance is payment authorization.</p>
      <div className="max-h-96 overflow-auto"><table className="w-full whitespace-nowrap text-right text-xs"><thead className="sticky top-0 bg-slate-950"><tr>{["Merchant / batch","Period end","Status","Outstanding","Confirmed paid","Missing date items","Evidence result"].map((h,i)=><th key={h} className={"border-b border-slate-600 px-2 py-2 "+(i===0||i===6?"text-left":"")}>{h}</th>)}</tr></thead>
      <tbody>{current.batches.map((b,i)=><tr key={i} className="border-b border-slate-700"><td className="px-2 py-2 text-left">{b.merchant_name}<div className="text-slate-400">{b.batch_number}</div></td><td className="px-2 py-2">{b.period_to??"Undated"}</td><td className="px-2 py-2">{b.status}</td><td className="px-2 py-2">{fmt(b.outstanding_amount)}</td><td className="px-2 py-2">{fmt(b.confirmed_payment_mmk)}</td><td className="px-2 py-2">{fmt(b.missing_delivery_dates)}</td><td className="px-2 py-2 text-left text-amber-200">{labels[b.evidence_status]??b.evidence_status}</td></tr>)}</tbody></table></div>
      <h3 className="font-bold text-sky-200">Posted GL, AP / AR &amp; funding bridge</h3>
      <div className="overflow-x-auto"><table className="w-full text-sm"><tbody>{sheets.position.slice(1).map((r,i)=><tr key={i} className="border-b border-slate-700"><th scope="row" className="px-2 py-2 text-left">{r[0]}</th><td className="px-2 py-2 text-right tabular-nums">{fmt(r[1] as Num)}</td><td className="px-2 py-2 text-xs text-slate-400">{r[2]}</td></tr>)}</tbody></table></div>
      <details className="text-sm text-slate-300"><summary className="cursor-pointer font-semibold">Financial control and estimate definitions</summary><ul className="mt-2 list-disc space-y-1 pl-5">{notes.map(n=><li key={n}>{n}</li>)}</ul></details>
    </>}
  </section>
}
