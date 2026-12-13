// @ts-nocheck
import WorkspaceSections from "@/components/WorkspaceSections";
import { useEffect, useRef, useState } from "react";
import { Activity, Building2, DollarSign, RefreshCw, Store, Truck, Users, Warehouse } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";

const C={panel:"#0b2236",border:"#1a3a5c",sub:"#8fb2c9",gold:"#f6b84b",green:"#34d399",blue:"#38bdf8",red:"#fb7185"};
const money=(v:any)=>v===null||v===undefined||v===""||!Number.isFinite(Number(v))?"Not available":Number(v).toLocaleString()+" MMK";
const num=(v:any)=>v===null||v===undefined||v===""||!Number.isFinite(Number(v))?"Not available":Number(v).toLocaleString();

function Card({title,value,icon:Icon,accent=C.gold,sub}:{title:string;value:any;icon:any;accent?:string;sub?:string}){
  return <div className="min-w-0 rounded-xl border p-3 md:p-4" style={{background:C.panel,borderColor:C.border}}>
    <div className="flex items-center justify-between gap-3"><div className="text-[11px] font-black uppercase tracking-wider" style={{color:C.sub}}>{title}</div><Icon size={18} color={accent}/></div>
    <div className="mt-2 text-xl font-black tabular-nums text-white md:text-2xl">{value}</div>
    {sub&&<div className="mt-1 text-xs" style={{color:C.sub}}>{sub}</div>}
  </div>;
}

function myanmarMonth(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en", { timeZone: "Asia/Yangon", year: "numeric", month: "2-digit" }).formatToParts(now);
  return `${parts.find(part => part.type === "year")?.value}-${parts.find(part => part.type === "month")?.value}`;
}

export default function DashboardPage(){
  const { user, profile }=useAuth();
  const viewer = JSON.stringify([user?.id, profile?.role, profile?.branch_code]);
  const [month, setMonth] = useState(myanmarMonth);
  const [refresh, setRefresh] = useState(0);
  const [result, setResult] = useState<any>(null);
  const requestId = useRef(0);

  useEffect(() => {
    let active = true;
    async function load() {
      const current = ++requestId.current;
      setResult(previous => ({
        month, viewer, data: previous?.month === month && previous?.viewer === viewer ? previous.data : null,
        loading: true, error: "",
      }));
      try {
        const { data, error } = await (supabase as any).rpc("be_role_dashboard_monthly_v1", { p_month: month + "-01" });
        if (error || data?.ok !== true || data?.month !== month + "-01") {
          throw new Error(error?.message || data?.code || "Monthly dashboard unavailable.");
        }
        if (active && current === requestId.current) setResult({ month, viewer, data, loading: false, error: "" });
      } catch (error: any) {
        if (active && current === requestId.current) setResult({
          month, viewer, data: null, loading: false, error: error?.message || "Monthly dashboard unavailable.",
        });
      }
    }
    void load();
    const refreshVisible = () => { if (document.visibilityState === "visible") void load(); };
    const timer = window.setInterval(refreshVisible, 60_000);
    document.addEventListener("visibilitychange", refreshVisible);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshVisible);
    };
  }, [month, refresh, viewer]);

  const current = result?.month === month && result?.viewer === viewer ? result : null;
  const { data, loading = true, error = "" } = current || {};
  const role=String(data?.role||profile?.role||"").replaceAll("-","_").toLowerCase();
  const { bird_eye: superView, finance: financeView, operations: opsView, hr: hrView,
    growth: growthView, branches: branchView } = data?.permissions || {};
  const monthLabel = new Date(month + "-01T00:00:00Z").toLocaleDateString("en-GB", {
    timeZone: "UTC", month: "long", year: "numeric",
  });
  const o=data?.operations||{},f=data?.finance||{},w=data?.warehouse||{},h=data?.hr||{},g=data?.growth||{},b=data?.branches||{};
  const cod=f.cod||{},merchant=f.merchant||{};
  const codReconciles=[cod.total,cod.settled,cod.pending,cod.other].every(x=>x!==undefined&&x!==null)?Number(cod.total)===Number(cod.settled)+Number(cod.pending)+Number(cod.other):null;
  const merchantReconciles=[merchant.total,merchant.waiting_delivery,merchant.waiting_cod_remittance,merchant.ready_to_settle,merchant.settled,merchant.other].every(x=>x!==undefined&&x!==null)?Number(merchant.total)===Number(merchant.waiting_delivery)+Number(merchant.waiting_cod_remittance)+Number(merchant.ready_to_settle)+Number(merchant.settled)+Number(merchant.other):null;
  const snapshotAge=data?.as_of?Math.floor((Date.now()-new Date(data.as_of).getTime())/60000):null;
  return <div className="be-operations-page min-h-full bg-[#061524] text-[#eef8ff]">
    <header data-scroll-screen-chrome className="be-reporting-header rounded-xl border p-3" style={{background:C.panel,borderColor:C.border}}>
      <div className="be-operations-heading">
        <div>
          <h1 className="be-workflow-title">{superView?"Britium Express Monthly Dashboard":"Monthly Dashboard"}</h1>
          <p className="mt-1 text-xs" style={{color:C.sub}}>Role: {role||"—"} · Scope: {data?.scope||"—"} · Branch: {data?.branch_code||"—"} · {monthLabel} · Myanmar time</p>
        </div>
        <div className="flex min-w-0 flex-wrap items-end gap-2">
          <label className="grid gap-1 text-xs font-bold text-slate-300">
            Reporting month
            <input type="month" value={month} max={myanmarMonth()} className="h-11 rounded-xl border border-slate-700 bg-[#061524] px-3 text-white [color-scheme:dark]"
              onChange={event => { if (event.target.value) setMonth(event.target.value); }} />
          </label>
          <button onClick={()=>setRefresh(value=>value+1)} disabled={loading} className="flex h-11 items-center gap-2 rounded-xl border px-4 font-black" style={{borderColor:C.border,background:"#061524"}}><RefreshCw size={16} className={loading?"animate-spin":""}/>Refresh</button>
        </div>
      </div>
      {loading&&!data&&<p role="status" className="mt-3 text-sm text-slate-300">Loading {monthLabel} statistics…</p>}
      {error&&<div role="alert" className="mt-4 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-sm font-bold text-rose-300">{error}</div>}
    </header>
    {(opsView || financeView || hrView || growthView || branchView) && <WorkspaceSections label="Dashboard sections" sections={[
      ...(opsView ? [["dashboard-operations", "Operations"]] : []),
      ...(financeView ? [["dashboard-finance", "Finance & Settlement"]] : []),
      ...(opsView ? [["dashboard-warehouse", "Warehouse"]] : []),
      ...(hrView ? [["dashboard-hr", "Admin / HR"]] : []),
      ...(growthView ? [["dashboard-growth", "Marketing & Business Development"]] : []),
      ...(branchView ? [["dashboard-branches", "Branch Network"]] : []),
    ]} />}

    {opsView&&<section id="dashboard-operations" tabIndex={-1} className="be-reporting-target mt-4">
      <div className="mb-3 flex items-center gap-2"><Activity size={19} color={C.blue}/><h2 className="font-black">Operations</h2></div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-6">
        <Card title="Pickup Requests" value={num(o.pickup_requests)} icon={Truck} accent={C.blue} sub="Requests created in the selected month"/>
        <Card title="Parcels Registered" value={num(o.parcels_registered)} icon={Truck} accent={C.green} sub="Parcels saved in the selected month"/>
        <Card title="Pickup Batches Registered" value={num(o.pickup_batches_registered)} icon={Truck} accent={C.blue} sub="Distinct pickup IDs of parcels saved in the selected month"/>
        <Card title="Awaiting Pickup Assignment" value={num(o.pending_pickups)} icon={Activity} accent={C.gold} sub="Open requests created in the selected month"/>
        <Card title="Pickups In Progress" value={num(o.pickups_in_progress)} icon={Activity} accent={C.blue} sub="Requests created in the selected month"/>
        <Card title="Pickups Completed" value={num(o.pickups_completed)} icon={Truck} accent={C.green} sub="Completed requests created in the selected month"/>
        <Card title="Active Shipments" value={num(o.active_shipments)} icon={Truck} accent={C.blue} sub="Active stops created in the selected month"/>
        <Card title="Delivered" value={num(o.delivered)} icon={Truck} accent={C.green} sub="Delivery completed in the selected month"/>
        <Card title="Failed" value={num(o.failed)} icon={Activity} accent={C.red} sub="Latest failed stop updated in the selected month"/>
        <Card title="Open Pickup Exceptions" value={num(o.exceptions_open)} icon={Activity} accent={C.red} sub="Open exceptions on requests created in the selected month"/>
      </div>
    </section>}

    {financeView&&<section id="dashboard-finance" tabIndex={-1} className="be-reporting-target mt-4" data-dual-finance-settlement="true">
      <div className="mb-3 flex items-center gap-2"><DollarSign size={19} color={C.green}/><h2 className="font-black">Finance & Settlement</h2></div>
      <div className="mb-4 be-dashboard-metrics">
        <Card title="COD Handovers Confirmed This Month" value={num(f.cod_settled_in_month)} icon={DollarSign} accent={C.green} sub="Counted by COD settlement date"/>
        <Card title="Merchant Settlements Completed This Month" value={num(f.merchant_settled_in_month)} icon={DollarSign} accent={C.green} sub="Counted by merchant settlement date"/>
      </div>
      <p className="mb-4 rounded-xl border border-sky-900 bg-[#0b2236] p-3 text-xs text-slate-300">The queues below show the current status of records created in the selected month.</p>
      <h3 className="mb-2 font-extrabold text-sky-300">01 · COD Collection Settlement</h3>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card title="COD Collection Records" value={num(cod.total)} icon={DollarSign} accent={C.blue} sub="Way-level COD handover records created in the selected month"/>
        <Card title="COD Collections Settled" value={num(cod.settled)} icon={DollarSign} accent={C.green} sub="Confirmed COD collection handovers"/>
        <Card title="COD Collections Pending" value={num(cod.pending)} icon={DollarSign} accent={C.gold} sub="COD handovers pending"/>
        {Number(cod.other||0)>0&&<Card title="Other COD Statuses" value={num(cod.other)} icon={DollarSign} accent={C.red} sub="Review unknown status values"/>}
      </div>
      <p role="status" className={"mt-2 text-xs "+(codReconciles===true?"text-emerald-300":"text-amber-300")}>COD reconciliation: {codReconciles===true?"PASS — all COD statuses accounted for":codReconciles===false?"MISMATCH — check COD statuses":"Unavailable — COD source not loaded"}.</p>
      <h3 className="mb-2 mt-6 font-extrabold text-amber-300">02 · Merchant Payout Settlement</h3>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card title="Merchant Queue Records" value={num(merchant.total)} icon={DollarSign} accent={C.blue} sub="Merchant settlement records created in the selected month"/>
        <Card title="Waiting Delivery" value={num(merchant.waiting_delivery)} icon={Truck} accent={C.blue} sub="Not ready for merchant payout"/>
        <Card title="Waiting COD Remittance" value={num(merchant.waiting_cod_remittance)} icon={DollarSign} accent={C.gold} sub="Requires COD handover or reconciliation"/>
        <Card title="Ready to Settle Merchant" value={num(merchant.ready_to_settle)} icon={DollarSign} accent={C.green} sub="Eligible for review; approval and payment still required"/>
        <Card title="Merchant Settled" value={num(merchant.settled)} icon={DollarSign} accent={C.green} sub="Merchant projection marked SETTLED"/>
        {Number(merchant.other||0)>0&&<Card title="Other Merchant Statuses" value={num(merchant.other)} icon={DollarSign} accent={C.red} sub="Review unclassified merchant statuses"/>}
      </div>
      <div role="status" className={"mt-3 rounded-xl border p-3 text-sm "+(Number(f.cod_settled_waiting_merchant_remittance||0)>0?"border-amber-600/60 bg-amber-950/30 text-amber-200":"border-slate-700 bg-[#0b2236] text-slate-300")}><strong>Cross-ledger exception:</strong> {f.cod?num(f.cod_settled_waiting_merchant_remittance)+" COD-settled way(s) still marked waiting COD remittance in the merchant projection. Review evidence before changing a status.":"Settlement reconciliation unavailable."}</div>
      <p role="status" className={"mt-2 text-xs "+(merchantReconciles===true?"text-emerald-300":"text-amber-300")}>Merchant queue reconciliation: {merchantReconciles===true?"PASS — all merchant stages accounted for":merchantReconciles===false?"MISMATCH — check merchant projection stages":"Unavailable — merchant stage source not loaded"}.</p>
      <h3 className="mb-2 mt-6 font-extrabold text-slate-200">03 · Finance Projections</h3>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card title="Expected Customer Collections" value={money(f.cod_expected)} icon={DollarSign} accent={C.green} sub="Projected total; not confirmed cash received"/>
        <Card title="Projected Merchant Payable" value={money(f.merchant_payable)} icon={DollarSign} accent={C.gold} sub="Includes stages not approved for transfer"/>
        <Card title="Projected Merchant Receivable" value={money(f.merchant_receivable)} icon={DollarSign} accent={C.blue} sub="Projected merchant obligations"/>
        <Card title="Projected Delivery Entitlement" value={money(f.delivery_revenue)} icon={DollarSign} accent={C.green} sub="Not bank-confirmed revenue"/>
      </div>
    </section>}

    {opsView&&<section id="dashboard-warehouse" tabIndex={-1} className="be-reporting-target mt-4">
      <div className="mb-3 flex items-center gap-2"><Warehouse size={19} color={C.gold}/><h2 className="font-black">Warehouse Activity</h2></div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card title="Received" value={num(w.inbound)} icon={Warehouse} accent={C.blue}/>
        <Card title="Dispatch Scanned" value={num(w.dispatch)} icon={Truck} accent={C.green}/>
        <Card title="Return Scans" value={num(w.returns)} icon={Warehouse} accent={C.red}/>
      </div>
      <p className="mt-2 text-xs" style={{color:C.sub}}>Counts use each parcel’s receipt, dispatch scan, or return scan date. A parcel can appear in more than one total.</p>
    </section>}

    {hrView&&<section id="dashboard-hr" tabIndex={-1} className="be-reporting-target mt-4">
      <div className="mb-3 flex items-center gap-2"><Users size={19} color={C.blue}/><h2 className="font-black">Admin / HR · Current</h2></div>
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

    {growthView&&<section id="dashboard-growth" tabIndex={-1} className="be-reporting-target mt-4">
      <div className="mb-3 flex items-center gap-2"><Store size={19} color={C.gold}/><h2 className="font-black">Marketing & Business Development</h2></div>
      <p className="mb-3 text-xs text-slate-300">Current stages and pipeline value for records created during the selected month.</p>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Card title="New Merchant Records" value={num(g.merchants)} icon={Store}/>
        <Card title="New Marketing Leads" value={num(g.leads)} icon={Store} accent={C.blue}/>
        <Card title="Active Prospects" value={num(g.active_prospects)} icon={Store} accent={C.gold}/>
        <Card title="Closed Won" value={num(g.closed_won)} icon={Store} accent={C.green}/>
        <Card title="Pipeline Value" value={money(g.pipeline_value)} icon={DollarSign} accent={C.green}/>
      </div>
    </section>}

    {branchView&&<section id="dashboard-branches" tabIndex={-1} className="be-reporting-target mt-4">
      <div className="mb-3 flex items-center gap-2"><Building2 size={19} color={C.blue}/><h2 className="font-black">Branch Network · Current</h2></div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card title="Branches" value={num(b.total_branches)} icon={Building2}/>
        <Card title="Active Branches" value={num(b.active_branches)} icon={Building2} accent={C.green}/>
        <Card title="Branch Staff" value={num(b.staff)} icon={Users}/>
        <Card title="Pending Amendments" value={num(b.pending_amendments)} icon={Activity} accent={C.gold}/>
      </div>
    </section>}

    <p className="mt-6 text-xs" style={{color:C.sub}}>{snapshotAge!==null?`Snapshot age: ${Math.max(snapshotAge,0)} min`: "Snapshot unavailable"} · Live backend snapshot · {data?.as_of?new Date(data.as_of).toLocaleString("en-GB",{timeZone:"Asia/Yangon",dateStyle:"medium",timeStyle:"medium"})+" Myanmar Time":"not synchronized"} · Auto-refresh every 60 seconds while active</p>
  </div>;
}
