// @ts-nocheck
import { useEffect, useMemo, useState } from "react";
import { Activity, Building2, DollarSign, RefreshCw, Store, Truck, Users, Warehouse } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";

const C={panel:"#0b2236",border:"#1a3a5c",sub:"#8fb2c9",gold:"#f6b84b",green:"#34d399",blue:"#38bdf8",red:"#fb7185"};
const money=(v:any)=>v===null||v===undefined||v===""||!Number.isFinite(Number(v))?"Not available":Number(v).toLocaleString()+" MMK";
const num=(v:any)=>v===null||v===undefined||v===""||!Number.isFinite(Number(v))?"Not available":Number(v).toLocaleString();

// CSV is read-only and spreadsheet-safe for Way IDs and other text.
const exceptionLabels:Record<string,string>={
  COD_AMOUNT_MISMATCH_RECORDED_EXCESS:"COD amount mismatch — recorded excess",
  COD_AMOUNT_MISMATCH_RECORDED_SHORT:"COD amount mismatch — recorded short",
  SETTLEMENT_SHORT_OR_MISSING:"Insufficient recorded settlement",
  STATUS_CONFLICT:"Finance ledger status conflict",
  FINANCE_LEDGER_MISSING:"Finance ledger missing",
  AMBIGUOUS_MATCH:"Ambiguous Way match",
  MATCH_REVIEW_REQUIRED:"Additional evidence review"
};
const caseFields=[
  ["delivery_way_id","Way ID"],["merchant_id","Merchant code"],["exception_category","Exception category"],
  ["parcel_cod","Parcel COD (MMK)"],["wayplan_expected","Wayplan expected (MMK)"],["wayplan_collected","Wayplan collected (MMK)"],
  ["ledger_status","Finance ledger status"],["ledger_expected","Finance ledger expected (MMK)"],["ledger_reported","Finance ledger reported (MMK)"],
  ["ledger_settled","Finance ledger settled (MMK)"],["recorded_variance","Ledger settled less parcel COD (MMK)"],
  ["projected_merchant_payable","Projected merchant payable (MMK)"],["settlement_reference_present","Settlement reference recorded"]
];
function exportReadOnlyCsv(filename:string,headers:string[],rows:any[][]){
  const cell=(value:any)=>{
    let s=value==null?"":String(value);
    if(typeof value==="string"&&/^[=+\-@\t\r]/.test(s)) s="'"+s;
    return '"'+s.replaceAll('"','""')+'"';
  };
  const csv="\uFEFF"+[headers,...rows].map(row=>row.map(cell).join(",")).join("\r\n");
  const url=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8;"}));
  const link=document.createElement("a");link.href=url;link.download=filename;
  document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
}

function Card({title,value,icon:Icon,accent=C.gold,sub}:{title:string;value:any;icon:any;accent?:string;sub?:string}){
  return <div className="rounded-2xl border p-5" style={{background:C.panel,borderColor:C.border}}>
    <div className="flex items-center justify-between gap-3"><div className="text-[11px] font-black uppercase tracking-wider" style={{color:C.sub}}>{title}</div><Icon size={18} color={accent}/></div>
    <div className="mt-2 text-2xl font-black text-white">{value}</div>
    {sub&&<div className="mt-1 text-xs" style={{color:C.sub}}>{sub}</div>}
  </div>;
}

export default function DashboardPage(){
  const { profile }=useAuth();
  const [data,setData]=useState<any>(null);
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState("");
  const [financeStages,setFinanceStages]=useState<any>(null);
  const [financeStageError,setFinanceStageError]=useState("");

  async function load(){
    setLoading(true);setError("");
    const {data,error}=await (supabase as any).rpc("be_role_dashboard_v1");
    if(error||data?.ok===false){setError(error?.message||data?.code||"Dashboard unavailable.");setLoading(false);return;}
    setData(data);setLoading(false);
    const dashboardRole=String(data?.role||"").replaceAll("-","_").toLowerCase();
    if(["superadmin","super_admin","admin","management","director","finance","finance_user","accountant"].includes(dashboardRole)){
      const {data:stages,error:stageErr}=await (supabase as any).rpc("be_dashboard_settlement_reconciliation_v1");
      if(stageErr||stages?.ok===false){setFinanceStages(null);setFinanceStageError(stageErr?.message||stages?.code||"Unable to load finance breakdown");}
      else {setFinanceStages(stages);setFinanceStageError("");}
    }else{setFinanceStages(null);setFinanceStageError("");}
  }
  useEffect(()=>{
    void load();
    // Refresh active dashboards every 60 seconds; avoid hidden-tab queries.
    const timer=window.setInterval(()=>{
      if(document.visibilityState==="visible") void load();
    },60_000);
    const onVisibility=()=>{if(document.visibilityState==="visible") void load();};
    document.addEventListener("visibilitychange",onVisibility);
    return ()=>{window.clearInterval(timer);document.removeEventListener("visibilitychange",onVisibility);};
  },[]);

  const role=String(data?.role||profile?.role||"").replaceAll("-","_").toLowerCase();
  const superView=["superadmin","super_admin","admin","management","director"].includes(role);
  const financeView=superView||["finance","finance_user","accountant"].includes(role);
  const opsView=superView||["operation_manager","operations","operations_admin","supervisor","warehouse","dispatch","cs","customer_service"].includes(role);
  const hrView=superView||["hr_admin"].includes(role);
  const growthView=superView||["marketing","business_development","biz_dev"].includes(role);
  const branchView=superView||["branch_admin","branch_office"].includes(role);

  const o=data?.operations||{},f=data?.finance||{},w=data?.warehouse||{},h=data?.hr||{},g=data?.growth||{},b=data?.branches||{};
  const cod=financeStages?.cod||{},merchant=financeStages?.merchant||{};
  const codReconciles=[cod.total,cod.settled,cod.pending,cod.other].every(x=>x!==undefined&&x!==null)?Number(cod.total)===Number(cod.settled)+Number(cod.pending)+Number(cod.other):null;
  const merchantReconciles=[merchant.total,merchant.waiting_delivery,merchant.waiting_cod_remittance,merchant.ready_to_settle,merchant.settled,merchant.other].every(x=>x!==undefined&&x!==null)?Number(merchant.total)===Number(merchant.waiting_delivery)+Number(merchant.waiting_cod_remittance)+Number(merchant.ready_to_settle)+Number(merchant.settled)+Number(merchant.other):null;
  const validCount=(v:unknown)=>v!==null&&v!==undefined&&v!==""&&Number.isFinite(Number(v));
  const settlementReconciles=validCount(f.settlement_rows)&&validCount(f.pending_rows)&&validCount(f.settled_rows)
    ?Number(f.settlement_rows)===Number(f.pending_rows)+Number(f.settled_rows):null;
  const warehouseReconciles=[w.rows,w.inbound,w.received_rows,w.awaiting_initial_receipt,w.unique_way_ids,w.missing_way_id_rows,w.duplicate_way_rows].every(validCount)
    ?Number(w.rows)===Number(w.received_rows)+Number(w.awaiting_initial_receipt)&&Number(w.inbound)===Number(w.received_rows)&&Number(w.unique_way_ids)===Number(w.rows)&&Number(w.missing_way_id_rows)===0&&Number(w.duplicate_way_rows)===0:null;
  const codCases=Array.isArray(financeStages?.cross_ledger_cases)?financeStages.cross_ledger_cases:null;
  const categoryCounts=codCases?.reduce((acc:any,c:any)=>{const key=c.exception_category||"MATCH_REVIEW_REQUIRED";acc[key]=(acc[key]||0)+1;return acc;},{});
  const whReviewWays=Array.isArray(w.dispatch_evidence_review_ways)?w.dispatch_evidence_review_ways:null;
  const exportFinanceCases=()=>{if(!codCases)return;exportReadOnlyCsv("Britium_COD_Exceptions.csv",caseFields.map(x=>x[1]),codCases.map(c=>caseFields.map(([k])=>c[k])));};
  const exportWarehouseReview=()=>{if(!whReviewWays)return;exportReadOnlyCsv("Britium_Warehouse_Dispatch_Evidence_Review.csv",["Way ID","Evidence review"],whReviewWays.map((way:any)=>[way,"Delivered status; dispatch scan, prior dispatch timestamp and confirmed provider settlement not found in checked sources"]));};
  const snapshotAge=data?.as_of?Math.floor((Date.now()-new Date(data.as_of).getTime())/60000):null;
  const metricMeta="Metrics retain their server-defined scope. 'Today' means Myanmar business date; unlabeled inventory counts are current/cumulative.";


  return <div className="min-h-full bg-[#061524] p-2 text-[#eef8ff]">
    <section className="rounded-3xl border p-6" style={{background:C.panel,borderColor:C.border}}>
      <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
        <div><div className="text-[11px] font-black uppercase tracking-[.24em]" style={{color:C.gold}}>{superView?"SUPER ADMIN BIRD'S-EYE VIEW":"ROLE DASHBOARD"}</div>
          <h1 className="mt-2 text-3xl font-black">{superView?"Britium Express Enterprise Daily Control Tower":"Daily Operations Dashboard"}</h1>
          <p className="mt-2 text-sm" style={{color:C.sub}}>Role: {role||"—"} · Scope: {data?.scope||"—"} · Branch: {data?.branch_code||"—"} · Work date: {data?.work_date||"—"}</p>
        </div>
        <button onClick={()=>void load()} disabled={loading} className="flex h-11 items-center gap-2 rounded-xl border px-4 font-black" style={{borderColor:C.border,background:"#061524"}}><RefreshCw size={16} className={loading?"animate-spin":""}/>Refresh Live Data</button>
      </div>
      {error&&<div className="mt-4 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-sm font-bold text-rose-300">{error}</div>}
    </section>

    {opsView&&<section className="mt-5">
      <div className="mb-3 flex items-center gap-2"><Activity size={19} color={C.blue}/><h2 className="font-black">Operations Today</h2></div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-6">
        <Card title="Pickup Requests Today" value={num(o.pickup_requests_today ?? o.pickups_today)} icon={Truck} accent={C.blue} sub="Pickup request headers created today"/>
        <Card title="Parcels Registered Today" value={num(o.parcels_registered_today)} icon={Truck} accent={C.green} sub="Individual parcel records"/>
        <Card title="Pickup Batches Registered Today" value={num(o.pickup_batches_registered_today)} icon={Truck} accent={C.blue} sub="Distinct pickup IDs of parcels created today"/>
        <Card title="Awaiting Pickup Assignment (open)" value={num(o.pending_pickups)} icon={Activity} accent={C.gold} sub="Current pickup-request statuses, not just today"/>
        <Card title="Pickups In Progress (open)" value={num(o.pickups_in_progress)} icon={Activity} accent={C.blue} sub="Current pickup-request statuses"/>
        <Card title="Pickups Completed (cumulative)" value={num(o.pickups_completed)} icon={Truck} accent={C.green} sub="Completed pickup requests across all dates"/>
        <Card title="Active Shipments (current)" value={num(o.active_shipments)} icon={Truck} accent={C.blue} sub="Latest wayplan dispatch-stop status by Way ID"/>
        <Card title="Delivered Today" value={num(o.delivered_today)} icon={Truck} accent={C.green} sub="Latest dispatch stop completed today, Myanmar time"/>
        <Card title="Failed Today" value={num(o.failed_today)} icon={Activity} accent={C.red} sub="Latest failed dispatch-stop status updated today"/>
        <Card title="Open Pickup Exceptions" value={num(o.exceptions_open)} icon={Activity} accent={C.red} sub="Pickup-request exceptions only; excludes warehouse return queue"/>
      </div>
    </section>}

    {financeView&&<section className="mt-5" data-dual-finance-settlement="true">
      <div className="mb-3 flex items-center gap-2"><DollarSign size={19} color={C.green}/><h2 className="font-black">Finance & Settlement</h2></div>
      <p className="mb-4 rounded-xl border border-sky-900 bg-[#0b2236] p-3 text-xs text-slate-300">COD collection handover and merchant payout are different lifecycles. COD settled does not mean merchant paid. Counts cover all dates in the enterprise Finance scope.</p>
      <h3 className="mb-2 font-extrabold text-sky-300">01 · COD Collection Settlement</h3>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card title="COD Collection Records" value={num(cod.total)} icon={DollarSign} accent={C.blue} sub="All way-level COD handover records"/>
        <Card title="COD Collections Settled" value={num(cod.settled)} icon={DollarSign} accent={C.green} sub="Confirmed COD collection handovers; not merchant payouts"/>
        <Card title="COD Collections Pending" value={num(cod.pending)} icon={DollarSign} accent={C.gold} sub="COD handovers pending"/>
        {Number(cod.other||0)>0&&<Card title="Other COD Statuses" value={num(cod.other)} icon={DollarSign} accent={C.red} sub="Review unknown status values"/>}
      </div>
      <p role="status" className={"mt-2 text-xs "+(codReconciles===true?"text-emerald-300":"text-amber-300")}>COD reconciliation: {codReconciles===true?"PASS — all COD statuses accounted for":codReconciles===false?"MISMATCH — check COD statuses":"Unavailable — COD source not loaded"}.</p>
      <h3 className="mb-2 mt-6 font-extrabold text-amber-300">02 · Merchant Payout Settlement</h3>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card title="Merchant Queue Records" value={num(merchant.total??f.settlement_rows)} icon={DollarSign} accent={C.blue} sub="All merchant settlement projection rows"/>
        <Card title="Waiting Delivery" value={num(merchant.waiting_delivery)} icon={Truck} accent={C.blue} sub="Not ready for merchant payout"/>
        <Card title="Waiting COD Remittance" value={num(merchant.waiting_cod_remittance)} icon={DollarSign} accent={C.gold} sub="Requires COD handover or reconciliation"/>
        <Card title="Ready to Settle Merchant" value={num(merchant.ready_to_settle)} icon={DollarSign} accent={C.green} sub="Eligible for review; approval and payment still required"/>
        <Card title="Merchant Settled" value={num(merchant.settled??f.settled_rows)} icon={DollarSign} accent={C.green} sub="Merchant projection marked SETTLED"/>
        {Number(merchant.other||0)>0&&<Card title="Other Merchant Statuses" value={num(merchant.other)} icon={DollarSign} accent={C.red} sub="Review unclassified merchant statuses"/>}
      </div>
      <div role="status" className={"mt-3 rounded-xl border p-3 text-sm "+(Number(financeStages?.cod_settled_waiting_merchant_remittance||0)>0?"border-amber-600/60 bg-amber-950/30 text-amber-200":"border-slate-700 bg-[#0b2236] text-slate-300")}><strong>Cross-ledger exception:</strong> {financeStages?num(financeStages.cod_settled_waiting_merchant_remittance)+" COD-settled way(s) still marked waiting COD remittance in the merchant projection. Review evidence before changing a status.":financeStageError||"Loading settlement reconciliation."}</div>
      {codCases&&<div className="mt-3 rounded-xl border p-3" style={{borderColor:C.border,background:C.panel}}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h4 className="font-bold">COD exception evidence review</h4>
          <button disabled={!codCases.length} onClick={exportFinanceCases} className="rounded-lg border border-sky-800 px-3 py-2 text-xs font-bold text-sky-200 disabled:opacity-50">Download COD exception CSV</button>
        </div>
        <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {Object.entries(exceptionLabels).filter(([key])=>Number(categoryCounts?.[key]||0)>0).map(([key,label])=>
            <div key={key} className="rounded-lg border border-slate-700 p-3"><div className="text-xs text-slate-300">{label}</div><div className="mt-1 text-xl font-bold text-amber-200">{num(categoryCounts[key])}</div></div>)}
        </div>
        <p className="mt-2 text-xs text-amber-200">Read-only review. Amounts are recorded ledger values, not confirmed bank receipts. A settled COD status does not authorize merchant payout. Resolve the listed evidence differences before any payment approval.</p>
        {codCases.length>0&&<details className="mt-3"><summary className="cursor-pointer text-sm font-bold text-sky-200">View {num(codCases.length)} affected Ways</summary>
          <div className="mt-2 max-h-[55vh] overflow-auto rounded-lg border border-slate-700">
            <table className="w-full text-left text-xs"><thead className="sticky top-0 bg-[#102e45]"><tr>{caseFields.map(([k,label])=><th key={k} className="whitespace-nowrap p-2">{label}</th>)}</tr></thead>
              <tbody>{codCases.map(c=><tr key={c.delivery_way_id} className="border-t border-slate-700">{caseFields.map(([k])=><td key={k} className="whitespace-nowrap p-2">{k==="exception_category"?(exceptionLabels[c[k]]||c[k]):k==="settlement_reference_present"?(c[k]?"Yes":"No"):["parcel_cod","wayplan_expected","wayplan_collected","ledger_expected","ledger_reported","ledger_settled","recorded_variance","projected_merchant_payable"].includes(k)?money(c[k]):String(c[k]??"Not available")}</td>)}</tr>)}</tbody>
            </table>
          </div>
        </details>}
      </div>}
      <p role="status" className={"mt-2 text-xs "+(merchantReconciles===true?"text-emerald-300":"text-amber-300")}>Merchant queue reconciliation: {merchantReconciles===true?"PASS — all merchant stages accounted for":merchantReconciles===false?"MISMATCH — check merchant projection stages":"Unavailable — merchant stage source not loaded"}.</p>
      <h3 className="mb-2 mt-6 font-extrabold text-slate-200">03 · Finance Projections (Not Confirmed Cash)</h3>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card title="Expected Customer Collections" value={money(f.cod_expected)} icon={DollarSign} accent={C.green} sub="Projected total; not confirmed cash received"/>
        <Card title="Projected Merchant Payable" value={money(f.merchant_payable)} icon={DollarSign} accent={C.gold} sub="Includes stages not approved for transfer"/>
        <Card title="Projected Merchant Receivable" value={money(f.merchant_receivable)} icon={DollarSign} accent={C.blue} sub="Projected merchant obligations"/>
        <Card title="Projected Delivery Entitlement" value={money(f.delivery_revenue)} icon={DollarSign} accent={C.green} sub="Not bank-confirmed revenue"/>
      </div>
      {financeStageError&&<p role="alert" className="mt-2 text-xs text-amber-300">Detailed settlement report unavailable: {financeStageError}</p>}
    </section>}

    {opsView&&<section className="mt-5">
      <div className="mb-3 flex items-center gap-2"><Warehouse size={19} color={C.gold}/><h2 className="font-black">Warehouse Live Status</h2></div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card title="Warehouse Rows" value={num(w.rows)} icon={Warehouse}/>
        <Card title="Awaiting Return Scan" value={num(w.awaiting_return_scan)} icon={Warehouse} accent={C.red}/>
        <Card title="Ready for Wayplan" value={num(w.ready_for_wayplan)} icon={Truck} accent={C.blue}/>
        <Card title="Received (Cumulative)" value={num(w.inbound)} icon={Warehouse} accent={C.blue}/>
        <Card title="Awaiting Initial Receipt" value={num(w.awaiting_initial_receipt)} icon={Warehouse} accent={C.gold} sub="No inbound receipt timestamp"/>
        <Card title="Distinct Way IDs" value={num(w.unique_way_ids)} icon={Warehouse} accent={C.blue}/>
        <Card title="Dispatch Scanned" value={num(w.dispatch)} icon={Truck} accent={C.green}/>
        <Card title="Return Scans" value={num(w.returns)} icon={Warehouse} accent={C.red}/>
      </div>
      <p className="mt-2 text-xs" style={{color:C.sub}}>Warehouse source: operational scan lifecycle snapshot (cumulative). Received, dispatch scans and return scans are different milestones; do not add them as if mutually exclusive.</p>
      <p role="status" className={"mt-2 text-xs "+(warehouseReconciles===true?"text-emerald-300":"text-amber-300")}>Warehouse inventory check: {warehouseReconciles===true?"PASS — received and awaiting initial receipt account for all unique warehouse Ways":warehouseReconciles===false?"REVIEW — receipt counts, duplicate or missing Way IDs do not reconcile":"Not checked — metrics unavailable"}.</p>
      {validCount(w.received_awaiting_return)&&<p className="mt-1 text-xs text-slate-300">{num(w.received_awaiting_return)} already-received Ways are awaiting return scan; they are not additional inventory. Duplicate Way rows: {num(w.duplicate_way_rows)} · Missing Way IDs: {num(w.missing_way_id_rows)} · Dispatch scan without inbound receipt: {num(w.dispatch_without_inbound)}.</p>}
      {validCount(w.delivered_without_physical_dispatch)&&<div className="mt-3 rounded-xl border p-3" style={{borderColor:C.border,background:C.panel}}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h4 className="font-bold">Dispatch evidence review</h4>
          <button disabled={!whReviewWays?.length} onClick={exportWarehouseReview} className="rounded-lg border border-sky-800 px-3 py-2 text-xs font-bold text-sky-200 disabled:opacity-50">Download dispatch evidence CSV</button>
        </div>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Card title="Delivered without physical dispatch scan" value={num(w.delivered_without_physical_dispatch)} icon={Warehouse} accent={C.gold}/>
          <Card title="Prior dispatch timestamp found" value={num(w.delivered_legacy_dispatch_evidence)} icon={Warehouse} accent={C.blue}/>
          <Card title="Confirmed provider settlement found" value={num(w.delivered_provider_receipt_evidence)} icon={Warehouse} accent={C.blue}/>
          <Card title="Evidence follow-up required" value={num(w.delivered_dispatch_evidence_review)} icon={Warehouse} accent={C.red}/>
        </div>
        <p className="mt-2 text-xs text-slate-300">Return history without a physical dispatch scan: {num(w.returns_without_physical_dispatch)}; without any prior dispatch timestamp: {num(w.returns_without_any_dispatch_evidence)}. Alternative evidence may reflect provider or branch workflows. This is a documentary check, not a physical stock count. No scan history is synthesized.</p>
      </div>}
    </section>}

    {hrView&&<section className="mt-5">
      <div className="mb-3 flex items-center gap-2"><Users size={19} color={C.blue}/><h2 className="font-black">Admin / HR</h2></div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
        <Card title="Employees" value={num(h.total_employees)} icon={Users}/>
        <Card title="Active" value={num(h.active_employees)} icon={Users} accent={C.green}/>
        <Card title="Departments" value={num(h.departments)} icon={Users}/>
        <Card title="Branches" value={num(h.branches)} icon={Building2}/>
        <Card title="Rider App Accounts" value={num(h.riders)} icon={Users}/>
        <Card title="Driver App Accounts" value={num(h.drivers)} icon={Users}/>
        <Card title="Helper App Accounts" value={num(h.helpers)} icon={Users}/>
      </div>
    </section>}

    {growthView&&<section className="mt-5">
      <div className="mb-3 flex items-center gap-2"><Store size={19} color={C.gold}/><h2 className="font-black">Marketing & Business Development</h2></div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Card title="Active Merchants" value={num(g.merchants)} icon={Store}/>
        <Card title="Marketing Leads" value={num(g.leads)} icon={Store} accent={C.blue}/>
        <Card title="Active Prospects" value={num(g.active_prospects)} icon={Store} accent={C.gold}/>
        <Card title="Closed Won" value={num(g.closed_won)} icon={Store} accent={C.green}/>
        <Card title="Pipeline Value" value={money(g.pipeline_value)} icon={DollarSign} accent={C.green}/>
      </div>
    </section>}

    {branchView&&<section className="mt-5">
      <div className="mb-3 flex items-center gap-2"><Building2 size={19} color={C.blue}/><h2 className="font-black">Branch Network</h2></div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card title="Branches" value={num(b.total_branches)} icon={Building2}/>
        <Card title="Active Branches" value={num(b.active_branches)} icon={Building2} accent={C.green}/>
        <Card title="Branch Staff" value={num(b.staff)} icon={Users}/>
        <Card title="Pending Amendments" value={num(b.pending_amendments)} icon={Activity} accent={C.gold}/>
      </div>
    </section>}

    <p className="mt-6 text-xs" style={{color:C.sub}}>{metricMeta} · {snapshotAge!==null?`Snapshot age: ${Math.max(snapshotAge,0)} min`: "Snapshot unavailable"} · Live backend snapshot · {data?.as_of?new Date(data.as_of).toLocaleString("en-GB",{timeZone:"Asia/Yangon",dateStyle:"medium",timeStyle:"medium"})+" Myanmar Time":"not synchronized"} · Auto-refresh every 60 seconds while active</p>
  </div>;
}
