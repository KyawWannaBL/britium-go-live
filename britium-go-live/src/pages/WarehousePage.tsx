// @ts-nocheck
import ParcelPhotoGallery from "@/components/parcel/ParcelPhotoGallery";
import React, { useCallback, useEffect, useMemo, useState, useRef } from "react";
import { canonicalDeliveryWayId } from "@/lib/wayId";
import { supabase } from "@/integrations/supabase/client";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Loader2,
  PackageSearch,
  RefreshCw,
  RotateCcw,
  ScanLine,
  Search,
  Truck,
} from "lucide-react";

import WarehouseCameraScanner from "@/components/warehouse/WarehouseCameraScanner";
import WarehouseReviewedBatch from "@/components/warehouse/WarehouseReviewedBatch";
import MerchantReturnQueue from "@/components/warehouse/MerchantReturnQueue";
import WarehouseCustodyMonitor from "@/components/warehouse/WarehouseCustodyMonitor";
import { WarehouseReportedHistory, reportedDateMatches } from "@/components/warehouse/WarehouseReportedHistory";
import { warehouseQueueStatus } from "@/lib/warehouseStatus";
import { categoryOf, categoryLabel, custodyLabels, inventoryGroups, inventoryGroup, inventoryPending, inventoryBlocksDispatch, inventoryReadyForHandoff, inventoryProgress, summarizeInventory, assertLiveInventorySnapshot, publishInventorySummary } from "@/lib/warehouseInventory";
import { normalizeWarehouseScan } from "@/lib/warehouseScan";
import { useAuth } from "@/contexts/AuthContext";
import { normalizeRole } from "@/lib/portalRegistry";
// Keep the full live dataset for scanner resolution, selection, filters and CSV;
// mount only one page of the wide lifecycle table.
const WAREHOUSE_QUEUE_PAGE_SIZE = 100;
const yangonDateFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Yangon", year: "numeric", month: "2-digit", day: "2-digit",
});
const yangonYearFormatter = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Yangon", year: "numeric" });
const yangonMonthFormatter = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Yangon", month: "2-digit" });
const yangonTimestampFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Yangon", year: "numeric", month: "numeric", day: "numeric",
  hour: "numeric", minute: "numeric", second: "numeric",
});
const fmt = (v: any) => {
  if (!v) return "-";
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? "Invalid Date" : yangonTimestampFormatter.format(d);
};

const money = (v: any) => Number(v || 0).toLocaleString("en-US");

const track = (r: any) =>
  r.display_way_id || r.waybill_no || r.tracking_no || r.delivery_way_id || r.delivery_way_no || r.id || "";

function statusClass(status?: string) {
  const s = String(status || "").toUpperCase();
  if (s === "RTO") return "bg-rose-500/15 text-rose-300 border-rose-500/30";
  if (s === "DELIVERED" || s === "DROP_OFF") return "bg-emerald-500/15 text-emerald-300 border-emerald-500/30";
  if (s === "RETURN_SCANNED" || s === "RETURNED_FOR_REATTEMPT") return "bg-amber-500/15 text-amber-300 border-amber-500/30";
  if (s === "DISPATCH_SCANNED" || s === "OUT_FOR_DELIVERY") return "bg-sky-500/15 text-sky-300 border-sky-500/30";
  if (s === "RECEIVED") return "bg-teal-500/15 text-teal-300 border-teal-500/30";
  return "bg-slate-700/40 text-slate-300 border-slate-600/40";
}

function returnReason(row: any) {
  return String(row?.pending_return_reason_code ||
    (row?.scheduled_return_pending ? "CUSTOMER_REQUESTED_RESCHEDULE" : "")).trim().toUpperCase();
}


function ProtectedExactManifestRecovery({onRefresh,manifest}:any) {
  const [status,setStatus]=useState<any>(null);
  const [running,setRunning]=useState(false);
  const [message,setMessage]=useState("");
  const [progress,setProgress]=useState("");
  const lock=useRef(false);
  async function refresh(){
    const {data,error}=await (supabase as any).rpc("be_exact_manifest_recovery_status_v1");
    if(error)throw error;
    if(data?.source_ways!==218||!Array.isArray(data.rows)||data.rows.length!==218)throw new Error("Protected recovery manifest incomplete");
    setStatus(data);return data;
  }
  useEffect(()=>{void refresh().catch((e:any)=>setMessage(e?.message||"Unable to load protected recovery."));},[]);
  async function run(dry:boolean,all:boolean){
    if(lock.current)return;
    lock.current=true;setRunning(true);setMessage("");setProgress("");
    try{
      const snapshot=await refresh();
      if(!dry&&(snapshot.approved_count!==177||snapshot.approved_ready<1))throw new Error("No ready Ways in the approved exact 177-Way set. Refresh or revalidate.");
      if(!dry&&!window.confirm("Register and formally receive "+(all?snapshot.approved_ready:Math.min(5,snapshot.approved_ready))+" Ways from the approved exact 177-Way set? Reconciliation-held Ways remain protected; existing records and financial approvals are preserved."))return;
      const candidates=snapshot.rows.filter((r:any)=>!r.block_reason&&(dry?(r.validation_status!=="VERIFIED_ROLLBACK"&&r.validation_status!=="REGISTERED_AND_RECEIVED"&&r.validation_status!=="ALREADY_RECEIVED"):(r.approved_for_commit===true&&r.ready_to_commit===true)));
      const queue=all?candidates:candidates.slice(0,dry?1:5);
      let completed=0,blocked=0;
      const chunkSize=dry?1:5;
      for(let index=0;index<queue.length;index+=chunkSize){
        const ids=queue.slice(index,index+chunkSize).map((r:any)=>r.way_id);
        const {data,error}=await (supabase as any).rpc("be_exact_manifest_register_receive_v1",{p_way_ids:ids,p_dry_run:dry});
        if(error)throw error;
        if(!Array.isArray(data?.rows)||data.rows.length!==ids.length)throw new Error("Incomplete recovery result. Check status before retrying.");
        blocked+=data.rows.filter((r:any)=>r.status==="BLOCKED").length;completed+=ids.length;
        setProgress(completed+" / "+queue.length+" processed; "+blocked+" blocked.");
        if(!dry&&blocked)throw new Error("Recovery paused at a changed or failed record. Review results before continuing.");
      }
      await refresh();if(!dry)onRefresh();
      setMessage(dry?"Rollback check finished. No parcel registrations or formal receipts were committed.":"Recovery completed. Refresh intake to verify formal warehouse receipts.");
    }catch(e:any){setMessage(e?.message||"Protected recovery stopped; check current status.");try{await refresh();}catch{}}
    finally{lock.current=false;setRunning(false);}
  }
  const exceptions=Array.isArray(manifest?.rows)?manifest.rows.filter((r:any)=>r.intake_state!=="FORMAL_INBOUND_RECORDED").map((r:any)=>({...r,block_reason:r.reconciliation_hold_reason||r.hold_reason,validation_reason:r.reconciliation_required_evidence})):[];
  const originalValidationPending=(status?.rows||[]).some((r:any)=>!r.block_reason&&!["VERIFIED_ROLLBACK","REGISTERED_AND_RECEIVED","ALREADY_RECEIVED"].includes(r.validation_status));
  return <section className="my-4 rounded-xl border border-cyan-700 bg-[#071827] p-4" aria-label="Protected exact-ID recovery">
    <h3 className="font-bold text-cyan-200">Protected exact-ID registration &amp; receiving</h3>
    <p className="my-2 text-sm text-slate-300">Super Admin only. Each rollback check runs the canonical registration and receiving functions in a transaction that is intentionally rolled back. The original 177-Way recovery batch is protected. Current verified supplement and alias results are included in the live manifest totals below; outstanding evidence remains held. Use the Data Entry exact-ID recovery panel for approved supplements.</p>
    {manifest&&<div className="grid grid-cols-2 gap-2 md:grid-cols-4">{[["Source Ways",manifest.source_ways],["Original batch ready",status?.approved_ready??0],["Reconciliation holds",manifest.warehouse_held_received??0],["Formally registered and received",manifest.formal_inbound_recorded]].map(([label,value])=><div key={String(label)} className="rounded border border-slate-700 p-2"><div className="text-xl font-bold text-cyan-200">{value}</div><div className="text-xs text-slate-300">{label}</div></div>)}</div>}
    <div className="my-3 flex flex-wrap gap-2">
      <button type="button" disabled={running||!status||!originalValidationPending} onClick={()=>void run(true,false)} className="rounded border border-cyan-600 px-3 py-2 text-sm text-cyan-200 disabled:opacity-40">Validate next Way (rollback)</button>
      <button type="button" disabled={running||!status||!originalValidationPending} onClick={()=>void run(true,true)} className="rounded border border-cyan-600 px-3 py-2 text-sm text-cyan-200 disabled:opacity-40">Validate all eligible (rollback)</button>
      <button type="button" disabled={running||status?.approved_count!==177||!status?.approved_ready} onClick={()=>void run(false,false)} className="rounded border border-emerald-600 px-3 py-2 text-sm text-emerald-200 disabled:opacity-40">Register &amp; receive next 5 approved</button>
      <button type="button" disabled={running||status?.approved_count!==177||!status?.approved_ready} onClick={()=>void run(false,true)} className="rounded bg-emerald-700 px-3 py-2 text-sm font-bold text-white disabled:opacity-40">Register &amp; receive approved remaining</button>
      <button type="button" disabled={running} onClick={()=>{void refresh().catch((e:any)=>setMessage(e?.message||"Refresh failed."));onRefresh();}} className="rounded border border-slate-600 px-3 py-2 text-sm">Refresh protected status</button>
    </div>
    {(progress||message)&&<p role="status" className="text-sm text-amber-200">{progress} {message}</p>}
    {!!exceptions.length&&<details className="mt-3" open><summary className="cursor-pointer text-sm font-semibold text-amber-200">{exceptions.length} exact Ways require evidence or successful validation</summary><div className="max-h-64 overflow-auto"><table className="w-full text-left text-xs"><thead><tr><th className="p-2">Exact Way ID</th><th className="p-2">Reason</th></tr></thead><tbody>{exceptions.map((r:any)=><tr key={r.way_id} className="border-t border-slate-700"><td className="p-2 font-semibold">{r.way_id}</td><td className="p-2">{r.block_reason||"Review required"}{r.validation_reason&&<div className="text-slate-300">{r.validation_reason}</div>}</td></tr>)}</tbody></table></div></details>}
  </section>;
}

function ManifestIntakePanel({data,error,busy,onRefresh,onOpenInbound,canRecover}:any) {
  const [query,setQuery]=useState("");
  const [page,setPage]=useState(0);
  const [filter,setFilter]=useState("ALL");
  const rows=Array.isArray(data?.rows)?data.rows:[];
  const filtered=rows.filter((r:any)=>{
    if(filter==="OPEN" && r.intake_state==="FORMAL_INBOUND_RECORDED") return false;
    if(filter!=="OPEN" && filter!=="ALL" && r.intake_state!==filter) return false;
    return [r.way_id,r.linked_canonical_way_id,r.merchant_code,r.merchant_name].join(" ").toLowerCase().includes(query.trim().toLowerCase());
  });
  const pageCount=Math.max(1,Math.ceil(filtered.length/25));
  const activePage=Math.min(page,pageCount-1);
  const states:any={REGISTRATION_HOLD:"Registration hold",AWAITING_FORMAL_INBOUND:"Awaiting formal inbound",FORMAL_INBOUND_RECORDED:"Inbound Received — formally registered",IDENTITY_REVIEW:"Identity review",WAREHOUSE_HELD_RECEIVED:"Inbound Received — reconciliation hold",WAREHOUSE_HELD_AWAITING_RECEIPT:"Warehouse-held awaiting receipt"};
  return <section className="rounded-xl border border-slate-700 bg-[#0B2133] p-4" aria-label="Confirmed manifest intake">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h2 className="text-lg font-black text-amber-200">Confirmed manifest intake / စာရင်းအရ လက်ခံထားသော Way များ</h2>
      <p className="mt-1 text-sm text-slate-300">31 December 2026 pickup — management-confirmed physical stocktake at 04:30 Myanmar time, 2 January 2027.</p></div>
      <button type="button" disabled={busy} className="rounded-lg border border-slate-500 px-3 py-2 text-sm text-slate-200 disabled:opacity-50" onClick={onRefresh}><RefreshCw className="mr-1 inline h-4 w-4"/>Refresh intake</button>
    </div>
    <p className="my-3 rounded-lg border border-amber-700 bg-amber-950/30 p-3 text-sm text-amber-200">The Managing Director personally audited and inspected the warehouse parcels. This confirms physical inbound, not a barcode scan or dispatch release. Reconciliation-held Ways remain blocked from Wayplan, dispatch and settlement. OTH is excluded.</p>
    {canRecover&&<ProtectedExactManifestRecovery onRefresh={onRefresh} manifest={data}/>}
    {error?<p role="alert" className="text-sm text-rose-300">Manifest intake unavailable. {error}</p>:!data?<p className="text-sm text-slate-400">{busy?"Loading manifest intake…":"Manifest intake not loaded."}</p>:<>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        {[["Total manifest Ways",data.source_ways],["Inbound Received (MD inspected)",data.physical_inbound_received??data.received_including_held],["Physical parcels received",data.physical_inbound_received_pieces??data.physical_pieces],["Awaiting physical inbound",data.physical_awaiting_inbound??Math.max(0,Number(data.source_ways)-Number(data.received_including_held))],["Formally registered and received",data.formal_inbound_recorded],["Inbound received — held from release",data.warehouse_held_received??0]].map(([label,n])=><div key={String(label)} className="rounded-lg border border-slate-700 bg-[#071827] p-3"><div className="text-2xl font-bold text-amber-200">{Number(n).toLocaleString()}</div><div className="text-xs text-slate-300">{label}</div></div>)}
      </div>
      <div className="my-3 flex flex-wrap items-center gap-2">
        <input aria-label="Search manifest Ways" placeholder="Search exact Way ID or merchant" value={query} onChange={e=>{setQuery(e.target.value);setPage(0);}} className="w-full max-w-md rounded border border-slate-600 bg-[#071827] px-3 py-2 text-sm"/>
        <select aria-label="Manifest intake status" value={filter} onChange={e=>{setFilter(e.target.value);setPage(0);}} className="rounded border border-slate-600 bg-[#071827] px-3 py-2 text-sm">
          <option value="ALL">All manifest Ways</option><option value="OPEN">Registration / reconciliation outstanding</option>{Object.entries(states).map(([value,label])=><option key={value} value={value}>{String(label)}</option>)}
        </select>
        <span className="text-xs text-slate-400">{filtered.length} matching Ways · Updated {fmt(data.as_of)}</span>
      </div>
      {!filtered.length?<p className="text-sm text-slate-400">No matching Ways.</p>:<div className="overflow-x-auto"><table className="w-full min-w-[660px] text-left text-sm">
        <thead className="border-b border-slate-600 text-xs text-slate-400"><tr><th className="p-2">Exact Way ID</th><th className="p-2">Source merchant</th><th className="p-2">Pieces</th><th className="p-2">Registration / inbound status</th><th className="p-2">Action / hold reason</th></tr></thead>
        <tbody className="divide-y divide-slate-700">{filtered.slice(activePage*25,(activePage+1)*25).map((r:any)=><tr key={r.way_id}><td className="p-2 font-bold text-amber-200">{r.way_id}{r.linked_canonical_way_id&&<div className="mt-1 text-xs text-cyan-200">Verified alias → {r.linked_canonical_way_id}</div>}</td><td className="p-2">{r.merchant_code} · {r.merchant_name}</td><td className="p-2">{r.pieces}</td><td className="p-2">{r.physical_inbound_status==="INBOUND_RECEIVED" ? (r.intake_state==="WAREHOUSE_HELD_RECEIVED"?"Inbound Received — reconciliation hold":"Inbound Received — "+(r.intake_state==="FORMAL_INBOUND_RECORDED"?"formally registered":"identity review")) : states[r.intake_state]||"Review required"}{r.md_inspection_confirmed&&<div className="mt-1 text-xs text-emerald-300">MD inspection confirmed</div>}</td><td className="p-2 text-xs text-slate-300">{r.intake_state==="AWAITING_FORMAL_INBOUND"?<button type="button" className="rounded border border-cyan-600 px-2 py-1 text-cyan-200" onClick={()=>onOpenInbound(r.way_id)}>Open inbound scanner</button>:r.intake_state==="REGISTRATION_HOLD"?r.hold_reason||"Exact Way ID not registered":r.intake_state==="FORMAL_INBOUND_RECORDED"?"Formal receipt recorded; follow standard Wayplan workflow":r.intake_state==="WAREHOUSE_HELD_RECEIVED"?<><div className="font-semibold text-amber-200">{r.reconciliation_hold_reason||"Evidence reconciliation required"}</div><div>{r.reconciliation_required_evidence||"Reconcile identity, pickup, recipient or financial evidence before formal release"}</div></>:r.intake_state==="WAREHOUSE_HELD_AWAITING_RECEIPT"?"Awaiting held custody confirmation":"Review identity before proceeding"}</td></tr>)}</tbody>
      </table></div>}
      <div className="mt-3 flex items-center justify-end gap-3 text-sm"><button type="button" disabled={activePage===0} onClick={()=>setPage(activePage-1)} className="rounded border border-slate-600 px-3 py-1.5 disabled:opacity-40">Previous</button><span>Page {activePage+1} / {pageCount}</span><button type="button" disabled={activePage+1>=pageCount} onClick={()=>setPage(activePage+1)} className="rounded border border-slate-600 px-3 py-1.5 disabled:opacity-40">Next</button></div>
    </>}
  </section>;
}

export default function WarehousePage() {
  const { profile } = useAuth();
  const currentRole = normalizeRole(profile?.role);
  const isBranchManager = currentRole === "branch-manager";
  const warehouseCode = isBranchManager ? `${String(profile?.branch_code || "").trim().toUpperCase()}-MAIN` : "YGN-MAIN";
  const isFinanceReadOnly = ["finance","finance-user","accountant"].includes(currentRole);
  const [loading, setLoading] = useState(true);
  const [warehouseView,setWarehouseView]=useState<"operations"|"returns"|"wayplan"|"manifest"|"photos">("operations");
  const [returnWayQuery,setReturnWayQuery]=useState("");
  const [returnWayPage,setReturnWayPage]=useState(0);
  const [readyWayQuery,setReadyWayQuery]=useState("");
  const [readyWayPage,setReadyWayPage]=useState(0);

  const [showMerchantReturns,setShowMerchantReturns]=useState(false);
  const canRecordMerchantReturn = ["superadmin","super-admin","admin","operation-manager","operations-manager",
    "branch-manager","warehouse","warehouse-staff","warehouse-supervisor","warehouse-lead","sorter","supervisor"].includes(currentRole);
  const canViewManifest=canRecordMerchantReturn&&!isBranchManager&&!isFinanceReadOnly;
  const [manifestData,setManifestData]=useState<any>(null);
  const [manifestError,setManifestError]=useState("");
  const [manifestBusy,setManifestBusy]=useState(false);
  const manifestRequestBusy=useRef(false);
  const loadManifest=useCallback(async()=>{
    if(!canViewManifest||manifestRequestBusy.current)return;
    manifestRequestBusy.current=true;setManifestBusy(true);
    try{
      const {data,error}=await (supabase as any).rpc("be_warehouse_manifest_intake_v1");
      if(error)throw error;
      if(data?.ok!==true||!Array.isArray(data.rows)||data.rows.length!==Number(data.source_ways)||new Set(data.rows.map((r:any)=>r.way_id)).size!==data.rows.length)throw new Error("Incomplete manifest intake");
      setManifestData(data);setManifestError("");
    }catch(e:any){setManifestData(null);setManifestError(e?.message||"Refresh to retry.");}
    finally{manifestRequestBusy.current=false;setManifestBusy(false);}
  },[canViewManifest]);
  useEffect(()=>{
    if(!canViewManifest){setManifestData(null);setManifestError("");return;}
    void loadManifest();
    const timer=window.setInterval(()=>{if(document.visibilityState==="visible")void loadManifest();},60000);
    const refresh=()=>{void loadManifest();};
    window.addEventListener("focus",refresh);
    return ()=>{window.clearInterval(timer);window.removeEventListener("focus",refresh);};
  },[canViewManifest,loadManifest]);
  const [showCustodyMonitor,setShowCustodyMonitor]=useState(false);
  const canInspectCrossLedger=["superadmin","super-admin","admin","finance"].includes(currentRole);
  const [snapshotLoadError, setSnapshotLoadError] = useState(false);
  const batchBusyRef=useRef(false);
  const snapshotRequestBusy=useRef(false);
  const [batchBusy,setBatchBusy]=useState(false);
  const [snapshot, setSnapshot] = useState<any>({ stats: {}, rows: [], reasons: [] });
  const scanBusy=useRef(false);
  const scanInputRef=useRef<HTMLInputElement>(null);
  const restoreScanFocus=useRef(true);
  const dispatchQueue=useRef<Array<{code:string; chosen?:any}>>([]);
  const dispatchWorkerBusy=useRef(false);
  const backgroundRefreshTimer=useRef<number|undefined>(undefined);
  const [dispatchQueueCount,setDispatchQueueCount]=useState(0);
  const [dispatchProcessing,setDispatchProcessing]=useState(false);
  const [scanMode,setScanMode]=useState<"inbound"|"dispatch"|"return">("inbound");
  const [scanCode, setScanCode] = useState("");
  const [reason, setReason] = useState("");
  const [rescheduleDate,setRescheduleDate]=useState("");
  const [remark, setRemark] = useState("");
  const [query, setQuery] = useState("");
  const [queuePage, setQueuePage] = useState(1);
  const [progressFilter,setProgressFilter]=useState("ALL");
  const [inventoryCategoryFilter,setInventoryCategoryFilter]=useState("ALL");
  const [dispatchOnly,setDispatchOnly]=useState(false);
  const [pickupFilter,setPickupFilter]=useState("ALL");
  const [townshipFilter,setTownshipFilter]=useState("ALL");
  const [merchantFilter,setMerchantFilter]=useState("ALL");
  const [dateFrom,setDateFrom]=useState("");
  const [dateTo,setDateTo]=useState("");
  const [dateBasis,setDateBasis]=useState<"WAYBILL_CREATION"|"WAREHOUSE_ACTIVITY"|"SOURCE_OPERATION">("WAYBILL_CREATION");
  const [closeWayplanCode, setCloseWayplanCode] = useState("");
  const [message, setMessage] = useState("");
  const [returnScanFeedback, setReturnScanFeedback] = useState<{ text: string; error: boolean } | null>(null);
  const [scanChoices,setScanChoices]=useState<any>(null);
  const [handoffArchive,setHandoffArchive]=useState<any>({rows:[],count:0});
  const [handoffArchiveExpanded,setHandoffArchiveExpanded]=useState(false);

  const rows = snapshot.rows || [];
  const stats = snapshot.stats || {};
  const reasons = useMemo(
    () => (snapshot.reasons || []).filter((r: any) => ["DELIVERY", "WAREHOUSE"].includes(r.process_type)),
    [snapshot.reasons]
  );
  // Warehouse receives the exact field-submitted reason from the server snapshot.
  const fieldReturnForScan = useCallback((rawCode: string) => {
    const needle = String(rawCode || "").trim().toUpperCase();
    if (!needle) return null;
    return rows.find((r: any) => {
      if (!r.field_exception_pending && !r.scheduled_return_pending) return false;
      return [r.canonical_delivery_way_id, r.delivery_way_id, r.display_way_id, r.waybill_no, r.tracking_no]
        .some((id) => String(id || "").trim().toUpperCase() === needle);
    }) || null;
  }, [rows]);
  const scannedFieldReturn = useMemo(() => fieldReturnForScan(scanCode), [fieldReturnForScan, scanCode]);
  const scannedFieldReason = returnReason(scannedFieldReturn);


  const loadAll = useCallback(async (quiet=false) => {
    if(snapshotRequestBusy.current) return;
    snapshotRequestBusy.current=true;
    if(!quiet) setLoading(true);
    try {
      const [snapshotResult,archiveResult,catalogResult] = await Promise.all([
        (supabase as any).rpc("be_warehouse_inventory_snapshot_v1",{p_summary_only:false}),
        isFinanceReadOnly
          ? Promise.resolve({ data: { rows: [], count: 0 }, error: null })
          : (supabase as any).rpc("be_warehouse_wayplan_handoff_archive_v150"),
        (supabase as any).rpc("be_field_delivery_failure_reasons_v214"),
      ]);
      if (snapshotResult.error) throw snapshotResult.error;
      const data=snapshotResult.data;
      assertLiveInventorySnapshot(data);
      publishInventorySummary("warehouse",data);
      // Rider/Driver/Helper, Warehouse and Customer Service use the canonical
      // DELIVERY exception catalog. Do not maintain a separate Warehouse reason list.
      const fieldCatalog=(!catalogResult?.error && catalogResult?.data?.ok!==false
        && Array.isArray(catalogResult?.data?.reasons))
        ? catalogResult.data.reasons.map((rule:any)=>({
            process_type:"DELIVERY",
            exception_code:rule.code,
            exception_name_en:rule.name_en,
            exception_name_mm:rule.name_mm,
            next_action:rule.next_action,
            failure_category:rule.failure_category,
          }))
        : null;
      setSnapshot({ ...(data || {stats:{},rows:[]}), reasons:fieldCatalog || data?.reasons || [] });
      setSnapshotLoadError(false);
      setMessage("");
      if(!archiveResult.error) setHandoffArchive(archiveResult.data || {rows:[],count:0});
    } catch (e: any) {
      publishInventorySummary("warehouse",null);
      setSnapshotLoadError(true);
      setMessage((e.message || "Failed to load warehouse scan data.") + " — Warehouse counts are unavailable. This does not mean there are zero parcels; check Refresh or contact IT.");
    } finally {
      snapshotRequestBusy.current=false;
      if(!quiet) setLoading(false);
    }
  }, [isFinanceReadOnly]);

  useEffect(() => {
    void loadAll(false);
    const timer=window.setInterval(()=>{if(typeof document==="undefined"||document.visibilityState==="visible")void loadAll(true);},60000);
    const refreshOnReturn=()=>{if((typeof document==="undefined"||document.visibilityState==="visible")&&!batchBusyRef.current&&!scanBusy.current&&!dispatchWorkerBusy.current)void loadAll(true);};
    window.addEventListener?.("focus",refreshOnReturn);
    if(typeof document!=="undefined")document.addEventListener("visibilitychange",refreshOnReturn);
    return ()=>{window.clearInterval(timer);window.removeEventListener?.("focus",refreshOnReturn);if(typeof document!=="undefined")document.removeEventListener("visibilitychange",refreshOnReturn);};
  }, [loadAll]);

  const focusScanner=useCallback(()=>{
    if(batchBusyRef.current)return;
    requestAnimationFrame(()=>{
      if(scanInputRef.current && !scanChoices){
        scanInputRef.current.focus({preventScroll:true});
        scanInputRef.current.select();
        restoreScanFocus.current=false;
      }
    });
  },[scanChoices]);

  useEffect(() => {
    if(scanChoices) return;
    if(scanMode==="dispatch" || (!loading && restoreScanFocus.current)) focusScanner();
  },[loading,scanChoices,scanMode,focusScanner]);

  useEffect(()=>()=>{if(backgroundRefreshTimer.current) window.clearTimeout(backgroundRefreshTimer.current);},[]);

  const scheduleBackgroundRefresh=useCallback(()=>{
    if(backgroundRefreshTimer.current) window.clearTimeout(backgroundRefreshTimer.current);
    backgroundRefreshTimer.current=window.setTimeout(()=>{void loadAll(true);},900);
  },[loadAll]);

  const applyDispatchScanLocally=useCallback((data:any)=>{
    const canonical=String(data?.canonical_id||data?.tracking_no||"");
    const display=String(data?.display_id||data?.waybill_no||canonical);
    const when=data?.dispatch_scan_at||new Date().toISOString();
    setSnapshot((prev:any)=>{
      let increment=0;
      const nextRows=(prev?.rows||[]).map((row:any)=>{
        const ids=[row.delivery_way_id,row.canonical_delivery_way_id,row.tracking_no,row.waybill_no,row.display_way_id].map((x:any)=>String(x||"").toUpperCase());
        if(!ids.includes(canonical.toUpperCase()) && !ids.includes(display.toUpperCase())) return row;
        if(!row.dispatch_scan_at) increment=1;
        return {...row,dispatch_scan_at:when,warehouse_scan_status:"DISPATCH_SCANNED",warehouse_status:row.warehouse_status||"WAREHOUSE_READY",inventory_category:"DISPATCHED",inventory_custody:"OUTSIDE_OR_DISPATCHED",inventory_pending_for_wayplan:false,inventory_last_exit_scan_at:when};
      });
      return {...prev,rows:nextRows,stats:{...(prev?.stats||{}),dispatch_scanned:Number(prev?.stats?.dispatch_scanned||0)+increment}};
    });
  },[]);

  const actor = async () => {
    const { data } = await supabase.auth.getUser();
    if(!data?.user?.email) throw new Error("Sign in again before saving a warehouse scan.");
    return data.user.email;
  };

  const processDispatchQueue=useCallback(async ()=>{
    if(batchBusyRef.current)return;
    if(dispatchWorkerBusy.current) return;
    dispatchWorkerBusy.current=true;
    setDispatchProcessing(true);
    try{
      while(dispatchQueue.current.length){
        const item=dispatchQueue.current.shift()!;
        setDispatchQueueCount(dispatchQueue.current.length);
        try{
          const {data,error}=await (supabase as any).rpc("be_warehouse_dispatch_scan_fast_v64",{
            p_scan:item.chosen?.canonical_id||item.code,
            p_warehouse_code:warehouseCode,
          });
          if(error) throw error;
          if(data?.ok===false){
            if(data?.error==="AMBIGUOUS_SCAN" && Array.isArray(data?.matches)){
              setScanChoices({kind:"dispatch",matches:data.matches});
              setMessage("This Way ID belongs to more than one pickup. Choose the parcel below before saving.");
              dispatchQueue.current=[];
              setDispatchQueueCount(0);
              break;
            }
            throw new Error(data?.message||data?.reason||data?.error||"Dispatch scan rejected.");
          }
          applyDispatchScanLocally(data);
          setMessage(`DISPATCH scan saved for ${data?.display_id||data?.waybill_no||item.code}. Ready for next scan.`);
          setScanCode("");
          focusScanner();
        }catch(e:any){
          setMessage(e?.message||"Dispatch scan failed. The scanner remains ready; rescan this parcel after checking status.");
          setScanCode("");
          focusScanner();
        }
      }
    }finally{
      dispatchWorkerBusy.current=false;
      setDispatchProcessing(false);
      setDispatchQueueCount(dispatchQueue.current.length);
      scheduleBackgroundRefresh();
      focusScanner();
    }
  },[applyDispatchScanLocally,focusScanner,scheduleBackgroundRefresh,warehouseCode]);

  const enqueueDispatchScan=useCallback((raw:string,chosen?:any)=>{
    if(batchBusyRef.current){setMessage('Finish the reviewed warehouse batch before scanning dispatch parcels.');return;}
    let tracking:string;
    try{tracking=normalizeWarehouseScan(raw||"");}
    catch(error:any){setMessage(error.message);focusScanner();return;}
    if(!tracking){setMessage("Scan or enter Delivery Way / Tracking No first.");focusScanner();return;}
    setScanCode("");
    dispatchQueue.current.push({code:tracking,chosen});
    setDispatchQueueCount(dispatchQueue.current.length);
    setMessage(dispatchWorkerBusy.current
      ? `Queued ${tracking}. ${dispatchQueue.current.length} scan(s) waiting.`
      : `Read ${tracking}. Saving dispatch scan…`);
    focusScanner();
    void processDispatchQueue();
  },[focusScanner,processDispatchQueue]);

  const doScan = async (kind: "inbound" | "dispatch" | "return", code?: string, chosen?: any) => {
    if(kind==="dispatch"){
      enqueueDispatchScan(chosen?.canonical_id||code||scanCode||"",chosen);
      return;
    }
    if(scanBusy.current) return;
    const reportScanResult = (text: string, error: boolean) => {
      if (kind === "return") setReturnScanFeedback({ text, error });
      else setMessage(text);
    };
    setReturnScanFeedback(null);
    let tracking:string;
    try {tracking=normalizeWarehouseScan(code || scanCode || "");}
    catch(error:any){reportScanResult(error.message, true);return;}
    if (!tracking) {
      reportScanResult("Scan or enter Delivery Way / Tracking No first.", true);
      return;
    }

    restoreScanFocus.current=true;
    scanBusy.current=true;
    setLoading(true);
    try {
      const email = await actor();
      let match=chosen;
      if(!match){
        const lookup=await supabase.rpc("be_warehouse_resolve_scan_v3",{p_scan:tracking});
        if(lookup.error) throw lookup.error;
        if(lookup.data?.ok===false) throw new Error(lookup.data?.message || "Way ID / Waybill was not found.");
        const matches=lookup.data?.matches || [];
        if(!matches.length) throw new Error("Way ID / Waybill not found: "+tracking);
        if(matches.length>1){
          setScanChoices({kind,matches});
          setMessage("This Way ID belongs to more than one pickup. Choose the parcel below before saving.");
          return;
        }
        match=matches[0];
      }
      tracking=match.canonical_id;
      const displayId=match.waybill_no;
      setScanChoices(null);
      let res: any;

      if (kind === "inbound") {
        res = await supabase.rpc("be_warehouse_inbound_scan", {
          p_tracking_no: tracking,
          p_actor_email: email,
          p_warehouse_code: warehouseCode,
        });
      }

      if (kind === "return") {
        // The scanner uses the saved field reason or delivery appointment.
        const filed = fieldReturnForScan(tracking) || fieldReturnForScan(displayId);
        const resolvedReason = returnReason(filed) || String(reason || "").trim().toUpperCase();
        const effectiveRescheduleDate = String(
          filed?.rescheduled_delivery_date || filed?.requested_delivery_date || filed?.next_attempt_date || rescheduleDate
        ).slice(0, 10);
        res = await (supabase as any).rpc("be_warehouse_return_scan_v71", {
          p_tracking_no: tracking,
          p_reason_code: resolvedReason || null,
          p_delivery_date: resolvedReason === "CUSTOMER_REQUESTED_RESCHEDULE" ? effectiveRescheduleDate || null : null,
          p_actor_email: email,
          // This field is only a warehouse-specific observation, not a replacement.
          p_remark: remark || null,
          p_warehouse_code: warehouseCode,
        });
      }

      if (res?.error) throw res.error;
      const data = res?.data || {};
      if (data.ok === false) throw new Error(data.message || data.reason || data.error || "Scan rejected.");

      reportScanResult(
        kind === "return"
          ? data.scheduled_return
            ? `Scheduled Return Scan ${data.duplicate_return_scan ? "already recorded" : "saved"} for ${displayId}. Delivery date: ${data.requested_delivery_date} (Myanmar time).`
            : data.duplicate_return_scan
              ? `Return Scan ${data.physical_return_scan_number || data.attempt_count || ""} already recorded for ${displayId}. No new scan was saved.`
              : `Return Scan ${data.physical_return_scan_number || data.attempt_count || ""} saved for ${displayId}. ${data.rto ? "Explicit RTO state confirmed." : (data.next_attempt_priority ? "Parcel is returned and prioritized for the next Wayplan." : "Third physical return recorded; Operations review is required before any RTO decision.")}`
          : `${kind.toUpperCase()} scan saved for ${displayId}.`,
        false
      );

      setScanCode("");
      if (kind === "return") setRescheduleDate("");
      await loadAll();
    } catch (e: any) {
      reportScanResult(e?.message || "Scan confirmation unavailable. Check the parcel status before retrying.", true);
    } finally {
      scanBusy.current=false;
      setLoading(false);
    }
  };

  const handedOffWayIds = useMemo(
    () => new Set((handoffArchive?.handed_off_ids || []).map((id:any)=>String(id||"").toUpperCase())),
    [handoffArchive]
  );

  const completeInventoryForHandoff=!snapshotLoadError && Boolean(snapshot.inventory_stats) &&
    rows.length===Number(snapshot.inventory_stats.total);
  const readyWays = completeInventoryForHandoff ? Array.from(new Set(
    rows
      .filter(inventoryReadyForHandoff)
      .map((r:any) => canonicalDeliveryWayId(r))
      .filter((id:string) => id && !handedOffWayIds.has(id.toUpperCase()))
  )) as string[] : [];

  const openWayplanHandoff = (deliveryWayIds:string[], notice:string) => {
    if(!deliveryWayIds.length) return;
    try {
      window.sessionStorage.setItem("be_wayplan_handoff_ids_v150",JSON.stringify(deliveryWayIds));
      window.sessionStorage.setItem("be_wayplan_handoff_notice_v150",notice);
    } catch {}
    window.location.hash="/wayplan-command";
  };

  const markReady = async (deliveryWayId:string) => {
    if (loading || scanBusy.current || !readyWays.includes(deliveryWayId)) return;
    if (!window.confirm("Confirm received parcel " + deliveryWayId + " is checked and staged for Wayplan. It will open in Wayplan Command and this button will move to the 7-day handoff archive after the queue sees it.")) return;
    setLoading(true);
    try {
      const {data,error}=await (supabase as any).rpc("be_warehouse_mark_delivery_ready_v150", {p_delivery_way_id:deliveryWayId});
      if(error) throw error;
      if(!data?.ok) throw new Error(data?.message || data?.error || "Could not mark parcel ready.");
      await loadAll();
      const notice=deliveryWayId + " is ready and handed off from Warehouse. It is preselected below for Wayplan creation.";
      setMessage(notice);
      openWayplanHandoff([deliveryWayId],notice);
    } catch(e:any) {setMessage(e.message || "Readiness confirmation unavailable. Refresh before retrying.");}
    finally {setLoading(false);}
  };

  const markAllReady = async () => {
    if (loading || scanBusy.current || !readyWays.length) return;
    const deliveryWayIds=[...readyWays];
    if (!window.confirm(
      "Confirm ALL " + deliveryWayIds.length + " received Delivery Way(s) are checked and staged for Wayplan. " +
      "They will open in Wayplan Command together. Unreceived parcels and exceptions stay on hold."
    )) return;

    setLoading(true);
    setMessage("Marking " + deliveryWayIds.length + " Delivery Way(s) ready for Wayplan…");
    const completed:string[]=[];
    const failed:Array<{deliveryWayId:string;message:string}>=[];

    try {
      for (const deliveryWayId of deliveryWayIds) {
        try {
          const {data,error}=await (supabase as any).rpc("be_warehouse_mark_delivery_ready_v150", {p_delivery_way_id:deliveryWayId});
          if(error) throw error;
          if(!data?.ok) throw new Error(data?.message || data?.error || "Could not mark parcel ready.");
          completed.push(deliveryWayId);
        } catch (error:any) {
          failed.push({deliveryWayId,message:error?.message||"Readiness confirmation failed."});
        }
      }

      await loadAll();

      const notice = !failed.length
        ? completed.length + " Delivery Way(s) handed off from Warehouse and preselected for Wayplan creation."
        : completed.length + " of " + deliveryWayIds.length + " Delivery Way(s) handed off. Failed: " + failed.map(item=>item.deliveryWayId + " — " + item.message).join("; ");
      setMessage(notice);
      if(completed.length) openWayplanHandoff(completed,notice);
    } finally {
      setLoading(false);
    }
  };

  const closeDispatchDay = async () => {
    setLoading(true);
    try {
      const email = await actor();
      const { data, error } = await supabase.rpc("be_close_dispatch_day", {
        p_wayplan_code: closeWayplanCode?.trim() || null,
        p_actor_email: email,
      });
      if (error) throw error;
      setMessage(`End day closed. Drop-off rows updated: ${data?.closed_dropoff_rows ?? 0}.`);
      await loadAll();
    } catch (e: any) {
      setMessage(e.message || "Failed to close dispatch day.");
    } finally {
      setLoading(false);
    }
  };

  const operationalWayId=(r:any)=>canonicalDeliveryWayId(r);

  const isBlkCode=(value:any)=>/(^|[-_])BLK([-_]|$)/i.test(String(value||"").trim());

  const formatYangonDate=(raw:any)=>{
    if(!raw) return "";
    const d=new Date(raw);
    if(Number.isNaN(d.getTime())) return "";
    const parts=yangonDateFormatter.formatToParts(d);
    const y=parts.find(p=>p.type==="year")?.value;
    const m=parts.find(p=>p.type==="month")?.value;
    const day=parts.find(p=>p.type==="day")?.value;
    return y&&m&&day ? `${y}-${m}-${day}` : "";
  };

  const rowOperationalDate=(r:any)=>{
    const raw=r.inbound_scan_at || r.dispatch_scan_at || r.return_scan_1_at || r.return_scan_2_at ||
      r.return_scan_3_at || r.created_at || r.saved_at || r.updated_at || "";
    return formatYangonDate(raw);
  };

  const rowWaybillCreationDate=(r:any)=>{
    const ids=[
      r.source_waybill_no,
      r.waybill_no,
      r.display_way_id,
      r.tracking_no,
      operationalWayId(r),
      r.delivery_way_id,
      r.canonical_delivery_way_id,
    ].map((x:any)=>String(x||"").trim()).filter(Boolean);
    const encoded=ids.map((id:string)=>id.match(/^D(\d{2})(\d{2})-/i)).find(Boolean) as RegExpMatchArray|undefined;
    if(encoded){
      const month=Number(encoded[1]);
      const day=Number(encoded[2]);
      if(month>=1 && month<=12 && day>=1 && day<=31){
        const timestampYear=formatYangonDate(r.created_at || r.saved_at || r.updated_at || "");
        let year = Number(timestampYear.slice(0,4));
        if (!timestampYear) {
          const now = new Date();
          year = Number(yangonYearFormatter.format(now));
          const currentMonth = Number(yangonMonthFormatter.format(now));
          if (month > currentMonth + 1) year -= 1;
        }
        return `${String(year).padStart(4,"0")}-${String(month).padStart(2,"0")}-${String(day).padStart(2,"0")}`;
      }
    }
    return formatYangonDate(r.created_at || r.saved_at || r.updated_at || "");
  };

  const rowFilterDate=(r:any)=>dateBasis==="WAYBILL_CREATION" ? rowWaybillCreationDate(r) : rowOperationalDate(r);

  // Consolidated BLK delivery-way numbers are internal aliases only. Present one
  // operational row per original Way ID and prefer a non-BLK canonical row when
  // both the original and consolidated aliases are present.
  const operationalRows=useMemo(()=>{
    const byWay=new Map<string,any>();
    const normalizeCurrentState=(input:any)=>{
      const row={...input};
      if(inventoryBlocksDispatch(row)) return row;
      const delivery=String(row.delivery_status||row.rider_status||row.stop_status||"").toUpperCase();
      const activeFieldStates=new Set([
        "DISPATCHED","READY_FOR_DELIVERY","RIDER_ACCEPTED","DELIVERY_ACCEPTED",
        "ACCEPTED_FOR_DELIVERY","OUT_FOR_DELIVERY","ARRIVED_AT_CUSTOMER"
      ]);
      // The server's current physical Warehouse custody and schedule stage wins over
      // a historical rider failure. Do not synthesize AWAITING_RETURN_SCAN again
      // after the physical return scan was accepted.
      const authoritativeStage=String(row.dispatch_workflow_stage||"").toUpperCase();
      if(new Set([
        "SCHEDULED_HOLD","AWAITING_RETURN_SCAN","RTO_AWAITING_RETURN_SCAN","RETURNED_WAITING_REPLAN","RTO",
        "DISPATCH_SCAN_REQUIRED","IN_WAYPLAN_AWAITING_SUPERVISOR",
        "SUPERVISOR_APPROVED_AWAITING_RELEASE"
      ]).has(authoritativeStage)) return row;

      if(activeFieldStates.has(delivery)){
        row.rto_at=null;
        row.return_scan_required=false;
        row.field_exception_pending=false;
        row.last_exception_code=null;
        row.last_exception_reason=null;
        row.dispatch_workflow_stage=
          ["RIDER_ACCEPTED","DELIVERY_ACCEPTED","ACCEPTED_FOR_DELIVERY"].includes(delivery) ? "RIDER_ACCEPTED" :
          delivery==="OUT_FOR_DELIVERY" ? "OUT_FOR_DELIVERY" :
          delivery==="ARRIVED_AT_CUSTOMER" ? "ARRIVED_AT_CUSTOMER" :
          "DISPATCHED_TO_FIELD";
      } else if(["ATTEMPTED_FAILED","DELIVERY_FAILED","RETURN_TO_WAREHOUSE"].includes(delivery)){
        row.rto_at=null;
        row.return_scan_required=true;
        row.field_exception_pending=true;
        row.dispatch_workflow_stage="AWAITING_RETURN_SCAN";
      }
      return row;
    };

    for(const rawRow of rows){
      const row=normalizeCurrentState(rawRow);
      const display=operationalWayId(row);
      const key=String(row.inventory_canonical_way_id || display || "").toUpperCase();
      if(!key) continue;
      const current=byWay.get(key);
      if(!current){
        byWay.set(key,row);
        continue;
      }
      const currentInternal=isBlkCode(current.delivery_way_id || current.canonical_delivery_way_id);
      const candidateInternal=isBlkCode(row.delivery_way_id || row.canonical_delivery_way_id);
      if(currentInternal && !candidateInternal) byWay.set(key,row);
    }
    return Array.from(byWay.values());
  },[rows]);

  const inventorySummary=useMemo(()=>summarizeInventory(operationalRows),[operationalRows]);
  const inventoryUnavailable=loading||snapshotLoadError||!snapshot.inventory_stats||inventorySummary.total!==Number(snapshot.inventory_stats.total);
  // Keep the canonical operational inventory and physically received held stock distinct. Never double-count a released Way.
  const heldManifestOnlyCount=useMemo(()=>{
    if(!manifestData||manifestError||!Array.isArray(manifestData.rows))return null;
    const registeredIds=new Set(operationalRows.map((row:any)=>String(canonicalDeliveryWayId(row)||"").toUpperCase()));
    const held=manifestData.rows.filter((r:any)=>r.intake_state==="WAREHOUSE_HELD_RECEIVED"&&r.physical_inbound_status==="INBOUND_RECEIVED");
    return held.length===Number(manifestData.warehouse_held_received)&&held.every((r:any)=>!registeredIds.has(String(r.way_id).toUpperCase()))?held.length:null;
  },[manifestData,manifestError,operationalRows]);
  const filterOptions=useMemo(()=>({
    pickups:Array.from(new Set(operationalRows.map((r:any)=>String(r.pickup_id||"").trim()).filter(Boolean))).sort(),
    townships:Array.from(new Set(operationalRows.map((r:any)=>String(r.delivery_township||"").trim()).filter(Boolean))).sort(),
    merchants:Array.from(new Set(operationalRows.map((r:any)=>String(r.merchant_name||r.merchant_code||"").trim()).filter(Boolean))).sort(),
  }),[operationalRows]);

  const returnScanRows = useMemo(() => operationalRows.filter((row: any) =>
    ["AWAITING_RETURN_SCAN","RTO","SCHEDULED_HOLD"].includes(categoryOf(row)) &&
    warehouseQueueStatus(row) !== "DELIVERED" &&
    (row.scheduled_return_pending || ["AWAITING_RETURN_SCAN", "RTO_AWAITING_RETURN_SCAN"].includes(row.dispatch_workflow_stage))
  ), [operationalRows]);

  const returnQueueFiltered=useMemo(()=>returnScanRows.filter((r:any)=>{
    const q=returnWayQuery.trim().toLowerCase();
    return !q || [canonicalDeliveryWayId(r),r.pending_return_reason_name,returnReason(r),r.rescheduled_delivery_date].join(" ").toLowerCase().includes(q);
  }),[returnScanRows,returnWayQuery]);
  const readyQueueFiltered=readyWays.filter(id=>id.toLowerCase().includes(readyWayQuery.trim().toLowerCase()));
  const workQueuePageSize=25;
  const returnPageCount=Math.max(1,Math.ceil(returnQueueFiltered.length/workQueuePageSize));
  const readyPageCount=Math.max(1,Math.ceil(readyQueueFiltered.length/workQueuePageSize));
  const returnActivePage=Math.min(returnWayPage,returnPageCount-1);
  const readyActivePage=Math.min(readyWayPage,readyPageCount-1);
  const inHandoffArchive=rows.filter((r:any)=>inventoryPending(r)&&categoryOf(r)!=="RETURN_REPLAN"&&handedOffWayIds.has(String(canonicalDeliveryWayId(r)||"").toUpperCase())).length;
  const pendingReturnReplan=rows.filter((r:any)=>inventoryPending(r)&&categoryOf(r)==="RETURN_REPLAN").length;
  const tabs=[
    {id:"operations",label:"Warehouse Operations",count:null},
    ...(!isFinanceReadOnly?[{id:"returns",label:"Return Scan Queue",count:returnScanRows.length},{id:"wayplan",label:"Prepare for Wayplan",count:inventorySummary.pending}]:[]),
    ...(canViewManifest?[{id:"manifest",label:"Confirmed manifest intake",count:manifestData?.physical_inbound_received??manifestData?.received_including_held??null}]:[]),
    {id:"photos",label:"Parcel Photos",count:null},
  ];
  const workflowTabBusy=loading||batchBusy||dispatchProcessing||!!scanChoices;
  function changeWarehouseView(view:any){
    if(workflowTabBusy||scanBusy.current||batchBusyRef.current||dispatchWorkerBusy.current)return;
    setWarehouseView(view);
    if(view==="returns"){setScanMode("return");setReturnScanFeedback(null);}
  }
  const dispatchRequiredRows=useMemo(
    ()=>operationalRows.filter((r:any)=>Boolean(r.dispatch_scan_required)&&!inventoryBlocksDispatch(r)),
    [operationalRows]
  );

  useEffect(()=>{
    if(!dispatchRequiredRows.length && scanMode==="dispatch"){
      setScanMode("inbound");
      dispatchQueue.current=[];
      setDispatchQueueCount(0);
      setDispatchProcessing(false);
    }
  },[dispatchRequiredRows.length,scanMode]);

  const dispatchWayplans=useMemo(()=>{
    const map=new Map<string,{wayplanId:string;vehicle:string;count:number}>();
    for(const r of dispatchRequiredRows){
      const id=String(r.active_wayplan_id||"").trim();
      if(!id) continue;
      const current=map.get(id)||{wayplanId:id,vehicle:String(r.assigned_vehicle_code||r.assigned_vehicle_name||"Unassigned"),count:0};
      current.count+=1;
      map.set(id,current);
    }
    return Array.from(map.values()).sort((a,b)=>a.wayplanId.localeCompare(b.wayplanId));
  },[dispatchRequiredRows]);

  const filteredRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return operationalRows.filter((r:any)=>{
      if(dispatchOnly && (!r.dispatch_scan_required || inventoryBlocksDispatch(r))) return false;
       if(inventoryCategoryFilter!=="ALL" && inventoryGroup(r)!==inventoryCategoryFilter) return false;
      if(progressFilter!=="ALL" && inventoryProgress(r)!==progressFilter) return false;
      if(pickupFilter!=="ALL" && String(r.pickup_id||"")!==pickupFilter) return false;
      if(townshipFilter!=="ALL" && String(r.delivery_township||"")!==townshipFilter) return false;
      if(merchantFilter!=="ALL" && String(r.merchant_name||r.merchant_code||"")!==merchantFilter) return false;

      if(dateBasis==="SOURCE_OPERATION") {
        if(!reportedDateMatches(r,dateFrom,dateTo)) return false;
      } else if (dateFrom || dateTo) {
        const filterDate=rowFilterDate(r);
        if(dateFrom && (!filterDate || filterDate<dateFrom)) return false;
        if(dateTo && (!filterDate || filterDate>dateTo)) return false;
      }

      if(!q) return true;
      return [
        r.waybill_no,
        r.display_way_id,
        r.tracking_no,
        operationalWayId(r),
      ].some((x)=>String(x||"").toLowerCase().includes(q));
    });
  },[operationalRows,query,progressFilter,pickupFilter,townshipFilter,merchantFilter,dateFrom,dateTo,dateBasis,dispatchOnly,inventoryCategoryFilter]);

  // Pagination applies only to rendering, never to the live data or scan/export scope.
  const queuePageCount = Math.max(1, Math.ceil(filteredRows.length / WAREHOUSE_QUEUE_PAGE_SIZE));
  const displayedQueuePage = Math.min(queuePage, queuePageCount);
  const queuePageStart = (displayedQueuePage - 1) * WAREHOUSE_QUEUE_PAGE_SIZE;
  const queuePageEnd = Math.min(queuePageStart + WAREHOUSE_QUEUE_PAGE_SIZE, filteredRows.length);
  const visibleQueueRows = useMemo(
    () => filteredRows.slice(queuePageStart, queuePageEnd),
    [filteredRows, queuePageStart, queuePageEnd],
  );
  useEffect(() => {
    setQueuePage(1);
  }, [query, progressFilter, pickupFilter, townshipFilter, merchantFilter, dateFrom, dateTo, dateBasis, dispatchOnly]);
  useEffect(() => {
    setQueuePage(page => Math.min(page, queuePageCount));
  }, [queuePageCount]);

  const exportCsv = () => {
    const headers = [
      "Waybill",
      "Waybill Creation Date",
      "Pickup",
      "Delivery Way",
      "Merchant",
      "Recipient",
      "Phone",
      "Township",
      "COD",
      "Inventory Category",
      "Custody evidence",
      "Provider-reported outcome (not verification)",
      "Provider evidence reference present",
      "Inventory reconciliation reason",
      "Inbound Scan",
      "Dispatch Scan",
      "Return Scan 1",
      "Reason 1",
      "Return Scan 2",
      "Reason 2",
      "Return Scan 3",
      "Reason 3",
      "Priority Next Wayplan",
      "RTO",
      "Reported Source History (not scan evidence)",
    ];
    const csv = [
      headers,
      ...filteredRows.map((r: any) => [
        r.waybill_no,
        rowWaybillCreationDate(r),
        r.pickup_id,
        track(r),
        r.merchant_name || r.merchant_code,
        r.recipient_name,
        r.phone_number || r.recipient_phone,
        r.delivery_township,
        r.cod_amount,
        categoryLabel(r),
        custodyLabels[r.inventory_custody]||"Unavailable",
        r.inventory_provider_outcome||"",
        r.inventory_provider_outcome ? (r.inventory_provider_reference_present?"YES":"NO"):"",
        r.inventory_reason||"",
        fmt(r.inbound_scan_at),
        fmt(r.dispatch_scan_at),
        fmt(r.return_scan_1_at),
        r.return_reason_1_name || r.return_reason_1,
        fmt(r.return_scan_2_at),
        r.return_reason_2_name || r.return_reason_2,
        fmt(r.return_scan_3_at),
        r.return_reason_3_name || r.return_reason_3,
        r.next_attempt_priority ? "YES" : "NO",
        r.rto_at ? "YES" : "NO",
        JSON.stringify(r.reported_source_history || []),
      ]),
    ]
      .map((row) => row.map((c: any) => `"${String(c ?? "").replace(/"/g, '""')}"`).join(","))
      .join("\n");

    const blob = new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    const basisLabel=dateBasis==="SOURCE_OPERATION" ? "source-operation" : dateBasis==="WAYBILL_CREATION" ? "waybill-date" : "warehouse-activity";
    const rangeLabel=dateFrom || dateTo ? `_${dateFrom||"start"}_to_${dateTo||"end"}` : "";
    a.download = `warehouse_${basisLabel}${rangeLabel}_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="min-h-screen bg-[#07111e] p-6 text-slate-100">
      <div role="tablist" aria-label="Warehouse Operations workspace" className="mb-4 flex flex-wrap gap-2 border-b border-slate-700 pb-3">
        {tabs.map((tab,i)=><button key={tab.id} id={"warehouse-tab-"+tab.id} type="button" role="tab"
          aria-selected={warehouseView===tab.id} aria-controls="warehouse-active-panel"
          disabled={workflowTabBusy&&warehouseView!==tab.id} tabIndex={warehouseView===tab.id?0:-1}
          onClick={()=>changeWarehouseView(tab.id)}
          onKeyDown={e=>{
            let next=-1;
            if(e.key==="ArrowRight")next=(i+1)%tabs.length;
            if(e.key==="ArrowLeft")next=(i-1+tabs.length)%tabs.length;
            if(e.key==="Home")next=0;
            if(e.key==="End")next=tabs.length-1;
            if(next<0||workflowTabBusy)return;
            e.preventDefault();changeWarehouseView(tabs[next].id);
            document.getElementById("warehouse-tab-"+tabs[next].id)?.focus();
          }}
          className={"rounded-lg border px-4 py-3 text-sm font-bold disabled:opacity-50 "+(warehouseView===tab.id?"border-amber-400 bg-amber-400/10 text-amber-200":"border-slate-700 bg-[#0B2133] text-slate-300 hover:border-amber-500")}>
          {tab.label}{tab.count!==null&&<span className="ml-2 rounded bg-slate-950/80 px-2 py-0.5 text-xs text-cyan-200">{(tab.id==="manifest"?!!manifestError:inventoryUnavailable)?"—":Number(tab.count).toLocaleString()}</span>}
        </button>)}
      </div>
      <div id="warehouse-active-panel" role="tabpanel" aria-labelledby={"warehouse-tab-"+warehouseView}>
      {warehouseView==="photos" ? <ParcelPhotoGallery /> : warehouseView==="manifest" ? (canViewManifest?<ManifestIntakePanel canRecover={["superadmin","super-admin"].includes(currentRole)} data={manifestData} error={manifestError} busy={manifestBusy} onRefresh={()=>void loadManifest()} onOpenInbound={(id:string)=>{setWarehouseView("operations");setScanMode("inbound");setScanChoices(null);setScanCode(id);restoreScanFocus.current=true;}}/>:<p role="alert">HQ warehouse permission required.</p>) : loading && !rows.length ? (
        <div className="p-4 text-slate-300">
          <Loader2 className="mr-2 inline h-5 w-5 animate-spin" />
          Loading warehouse scan lifecycle...
        </div>
      ) : <>
      <div className="mb-4 flex items-center justify-between border-b border-slate-800 pb-4">
        <div className="flex items-center gap-3">
          <PackageSearch className="text-[#C09B30]" />
          <div>
            <div className="font-bold tracking-[0.12em] text-[#C09B30]">
              {warehouseView==="returns"?"RETURN SCAN QUEUE":warehouseView==="wayplan"?"PREPARE RECEIVED PARCELS FOR WAYPLAN":"WAREHOUSE SCAN LIFECYCLE"}
            </div>
            <div className="text-sm text-slate-400">
              {warehouseView==="returns"?"Confirm physical returns and their recorded delivery reasons.":warehouseView==="wayplan"?"Prepare eligible received Ways and review recent handoffs.":"Inbound scan → Dispatch scan → Drop-off / Return scan 1-3 → RTO / Exceptions"}
            </div>
            {warehouseView!=="operations"&&<p className="mt-1 text-xs text-slate-400">Inventory snapshot: {snapshot.inventory_as_of?fmt(snapshot.inventory_as_of):"—"}</p>}
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {warehouseView==="operations"&&canInspectCrossLedger&&<button type="button" data-open-custody-monitor="true" onClick={()=>setShowCustodyMonitor(v=>!v)} className="rounded-lg border border-amber-500 bg-amber-400/10 px-3 py-2 text-sm font-bold text-amber-200">{showCustodyMonitor?"Close custody monitor":"Custody & Missing-Way Monitor"}</button>}
          <button
            onClick={()=>void loadAll(false)}
            className="rounded-lg bg-blue-600 px-3 py-2 text-sm font-semibold hover:bg-blue-500"
          >
            <RefreshCw className="mr-1 inline h-4 w-4" />
            Refresh
          </button>
          {warehouseView==="operations"&&<button
            onClick={exportCsv}
            className="rounded-lg border border-slate-700 px-3 py-2 text-sm hover:bg-slate-800"
          >
            <Download className="mr-1 inline h-4 w-4" />
            CSV
          </button>}
        </div>
      </div>

      {message && (
        <div className="mb-4 rounded-lg border border-amber-700 bg-amber-950/30 p-3 text-sm text-amber-200">
          {message}
        </div>
      )}

      {warehouseView==="operations"&&<>
      <button type="button" className="rounded-xl border border-amber-500 px-4 py-2 text-sm font-bold text-amber-300"
        aria-expanded={showMerchantReturns} onClick={() => setShowMerchantReturns(value => !value)}>
        Returns to Merchant / ကုန်သည်ထံ ပြန်အပ်ခြင်း
      </button>
      {showMerchantReturns && <MerchantReturnQueue readOnly={!canRecordMerchantReturn} />}

      {showCustodyMonitor&&canInspectCrossLedger&&<div className="mb-5"><WarehouseCustodyMonitor/></div>}
      <section aria-label="Warehouse inventory summary" className="mb-5 rounded-xl border border-slate-700 bg-[#0B2133] p-4">
        <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
          <div><h2 className="text-lg font-black text-amber-200">Inventory status / ကုန်ပစ္စည်းစာရင်း အခြေအနေ</h2>
          <p className="mt-1 text-xs text-slate-300">One Way, one current category. Select a category to view its Ways. Last physical scan is evidence, not a new physical stocktake.</p></div>
          <span className="text-xs text-slate-400">Updated: {snapshot.inventory_as_of?fmt(snapshot.inventory_as_of):"—"}</span>
        </div>
        {inventoryUnavailable&&!loading&&<p role="alert" className="mb-3 text-sm font-semibold text-rose-300">Inventory counts unavailable or incomplete. Refresh before using the totals.</p>}
        <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[["TOTAL REGISTERED TRACKED WAYS",inventorySummary.total],["LAST PHYSICAL SCAN AT WAREHOUSE",inventorySummary.warehouse],["PENDING FOR WAYPLAN",inventorySummary.pending],["CUSTODY / OUTCOME VERIFICATION",inventorySummary.verification]].map(([label,value])=>
            <div key={String(label)} className="rounded-lg border border-slate-600 bg-[#071827] p-3">
              <div className="text-2xl font-black text-amber-200">{inventoryUnavailable?"—":Number(value).toLocaleString()}</div><div className="mt-1 text-[11px] font-bold text-slate-300">{label}</div>
            </div>)}
        </div>
        {canViewManifest&&<div className="mb-3 grid grid-cols-2 gap-2"><div className="rounded-lg border border-slate-600 bg-[#071827] p-3"><div className="text-xl font-black text-amber-200">{inventoryUnavailable||heldManifestOnlyCount===null?"—":(inventorySummary.total+heldManifestOnlyCount).toLocaleString()}</div><div className="text-xs text-slate-300">TOTAL TRACKED WAYS INCLUDING HELD INBOUND</div></div><button type="button" disabled={workflowTabBusy||heldManifestOnlyCount===null} onClick={()=>changeWarehouseView("manifest")} className="rounded-lg border border-amber-700 bg-amber-950/30 p-3 text-left text-amber-200"><div className="text-xl font-black">{heldManifestOnlyCount===null?"—":heldManifestOnlyCount.toLocaleString()}</div><div className="text-xs">INBOUND RECEIVED — RECONCILIATION HOLD</div></button></div>}
        {canViewManifest&&<button type="button" disabled={workflowTabBusy} onClick={()=>changeWarehouseView("manifest")} className="mb-3 w-full rounded-lg border border-amber-700 bg-amber-950/30 p-3 text-left text-sm text-amber-200">
          Confirmed MD-inspected inbound — {manifestData&&!manifestError?Number(manifestData.physical_inbound_received??manifestData.received_including_held).toLocaleString()+" Ways received; "+Number(manifestData.warehouse_held_received??0).toLocaleString()+" received on reconciliation hold":"count unavailable"}. Select to see exact Ways and outstanding evidence.
        </button>}
        <div className="mb-2 flex items-center gap-2"><button type="button" onClick={()=>{setInventoryCategoryFilter("ALL");setProgressFilter("ALL");setDispatchOnly(false);setQueuePage(1);}} className={"rounded-lg border px-3 py-2 text-xs font-bold "+(inventoryCategoryFilter==="ALL"?"border-amber-400 text-amber-200":"border-slate-600 text-slate-300")}>All categories</button><span className="text-xs text-slate-400">Category totals cover registered inventory. Received held Ways are shown separately above; they are not included in Wayplan-ready counts.</span></div>
        <div className="grid grid-cols-2 gap-2 md:grid-cols-4 xl:grid-cols-5">
          {inventoryGroups.map(([key,label])=><button type="button" key={key} aria-pressed={inventoryCategoryFilter===key} disabled={inventoryUnavailable} onClick={()=>{setInventoryCategoryFilter(key);setProgressFilter("ALL");setDispatchOnly(false);setQueuePage(1);}} className={"rounded-lg border p-3 text-left disabled:opacity-60 "+(inventoryCategoryFilter===key?"border-amber-400 bg-amber-950/40":"border-slate-700 bg-[#071827] hover:border-slate-400")}>
            <div className={"text-xl font-black "+(key==="RECONCILIATION_REQUIRED"||key==="RTO"?"text-amber-300":"text-slate-100")}>{inventoryUnavailable?"—":(inventorySummary.groups[key]||0).toLocaleString()}</div><div className="mt-1 text-xs font-semibold text-slate-300">{label}</div>
          </button>)}
        </div>
      </section>

      </>}

      {isFinanceReadOnly && (
        <div className="mb-4 rounded-xl border border-emerald-500/40 bg-emerald-950/20 p-4 text-sm text-emerald-100">
          <div className="font-black uppercase tracking-wide">Finance Surveillance — Read Only</div>
          <div className="mt-1 text-emerald-200/80">
            Live Warehouse Queue conditions are visible for Finance monitoring. Scan, dispatch, return, Wayplan handoff and end-day actions remain Warehouse-only.
          </div>
        </div>
      )}

      {!isFinanceReadOnly && <>
      {warehouseView==="returns"&&<section aria-label="Return Scan Queue" className="mb-4 rounded-xl border border-amber-600/60 bg-amber-950/20 p-4">
        <h2 className="text-base font-bold text-amber-200">Return Scan Queue ({returnScanRows.length})</h2>
        <p className="mb-3 text-xs text-slate-300">Scan each parcel when it physically arrives back at Warehouse. This list is independent of inventory table filters.</p>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <input aria-label="Find return Way" placeholder="Search Way ID, reason or appointment" value={returnWayQuery} onChange={e=>{setReturnWayQuery(e.target.value);setReturnWayPage(0);}} className="w-full max-w-md rounded-lg border border-slate-600 bg-[#071827] px-3 py-2 text-sm"/>
          <span className="text-xs text-slate-400">{inventoryUnavailable?"Inventory unavailable":returnQueueFiltered.length+" matching Ways"}</span>
        </div>
        {inventoryUnavailable?<p role="alert" className="text-sm text-amber-200">Return queue is not current. Refresh before selecting a Way.</p>:!returnQueueFiltered.length?<p className="text-sm text-slate-400">No matching parcels awaiting a Return Scan.</p>:
        <div className="overflow-x-auto"><table className="w-full min-w-[560px] text-left text-sm"><thead className="border-b border-slate-700 text-xs text-slate-400"><tr><th className="p-2">Way ID</th><th className="p-2">Return reason</th><th className="p-2">Appointment</th><th className="p-2">Action</th></tr></thead><tbody className="divide-y divide-slate-700">
          {returnQueueFiltered.slice(returnActivePage*workQueuePageSize,(returnActivePage+1)*workQueuePageSize).map((row:any)=>{
            const id=canonicalDeliveryWayId(row);
            return <tr key={id}><td className="p-2 font-bold text-amber-200">{id}</td><td className="p-2 text-slate-300">{row.pending_return_reason_name||returnReason(row)||"Awaiting physical return"}</td><td className="p-2 text-slate-400">{row.rescheduled_delivery_date||"—"}</td><td className="p-2"><button type="button" disabled={loading||inventoryUnavailable} className="rounded border border-amber-600 px-3 py-1.5 text-xs text-amber-200 disabled:opacity-40"
              onClick={()=>{setScanMode("return");setScanCode(id);setScanChoices(null);setReturnScanFeedback(null);scanInputRef.current?.scrollIntoView({block:"center"});scanInputRef.current?.focus({preventScroll:true});}}>Open in Return Scanner</button></td></tr>;
          })}
        </tbody></table></div>}
        {returnPageCount>1&&!inventoryUnavailable&&<div className="mt-3 flex items-center justify-end gap-3 text-xs text-slate-300">
          <button type="button" disabled={returnActivePage===0} onClick={()=>setReturnWayPage(returnActivePage-1)} className="rounded border border-slate-600 px-3 py-1.5 disabled:opacity-30">Previous</button>
          <span>Page {returnActivePage+1} / {returnPageCount}</span><button type="button" disabled={returnActivePage+1>=returnPageCount} onClick={()=>setReturnWayPage(returnActivePage+1)} className="rounded border border-slate-600 px-3 py-1.5 disabled:opacity-30">Next</button>
        </div>}
      </section>}
      {warehouseView==="operations"&&(dispatchRequiredRows.length ? (
        <section className="mb-4 rounded-xl border border-amber-500 bg-amber-950/20 p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="font-bold text-amber-300">Warehouse Dispatch Scan Queue</h2>
              <p className="mt-1 text-sm text-slate-300">These parcels are now released by Supervisor as DISPATCH_READY and require Warehouse Dispatch Scan.</p>
              <p className="mt-1 text-xs text-slate-400">Correct flow: Warehouse Ready → Create Wayplan → Supervisor confirms/releases → Warehouse Dispatch Scan.</p>
            </div>
            <button
              type="button"
              onClick={()=>{setDispatchOnly(true);setProgressFilter("DISPATCH_SCAN_REQUIRED");setScanMode("dispatch");setTimeout(()=>focusScanner(),0);}}
              className="rounded-lg bg-amber-500 px-4 py-2 text-sm font-bold text-slate-950"
            >
              Show parcels to Dispatch Scan ({dispatchRequiredRows.length})
            </button>
          </div>
          {dispatchWayplans.length ? <div className="mt-3 flex flex-wrap gap-2">
            {dispatchWayplans.map(w=>(
              <span key={w.wayplanId} className="rounded-lg border border-amber-700 bg-slate-950/40 px-3 py-2 text-xs text-slate-200">
                <strong className="text-amber-300">{w.wayplanId}</strong> · {w.count} parcel(s) · Vehicle {w.vehicle}
              </span>
            ))}
          </div> : null}
        </section>
      ) : (
        <section className="mb-4 rounded-xl border border-slate-800 bg-[#0B2133] p-4">
          <h2 className="font-bold text-slate-200">Wayplan / Supervisor workflow status</h2>
          <p className="mt-1 text-sm text-slate-300">No parcel is released for Dispatch Scan. Continue with Wayplan creation or wait for Supervisor confirmation.</p>
          <p className="mt-1 text-xs text-slate-500">Warehouse Dispatch Scan will appear automatically only after Supervisor releases a created Wayplan as DISPATCH_READY.</p>
        </section>
      ))}

      {warehouseView==="wayplan"&&<section aria-label="Prepare received parcels for Wayplan" className="mb-4 rounded-xl border border-slate-800 bg-[#0B2133] p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-bold">Prepare received parcels for Wayplan</h2>
            <p className="mt-1 text-sm text-slate-400">Only currently eligible Ways can be marked ready and handed to Wayplan Command. Previously handed-off Ways and reconciliation cases are excluded from this shortcut.</p>
          </div>
          <div className="rounded-xl border border-cyan-500/50 bg-cyan-950/30 px-4 py-3 text-right">
            <div className="text-2xl font-black text-cyan-300">{inventoryUnavailable ? "—" : inventorySummary.pending}</div>
            <div className="text-[11px] font-bold uppercase tracking-wide text-cyan-100">Pending for Wayplan</div>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-3">
          {[["Newly eligible for handoff",readyWays.length],["Inbound already handed off",inHandoffArchive],["Returned / awaiting replan",pendingReturnReplan]].map(([label,value])=><div key={String(label)} className="rounded-lg border border-slate-700 bg-[#071827] p-3"><div className="text-xl font-black text-cyan-200">{inventoryUnavailable?"—":value}</div><div className="text-xs text-slate-300">{label}</div></div>)}
        </div>
        <div className="mb-3 mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            disabled={loading || !readyWays.length}
            onClick={()=>void markAllReady()}
            className="rounded-lg bg-emerald-400 px-4 py-2 font-black text-emerald-950 shadow-sm hover:bg-emerald-300 disabled:cursor-not-allowed disabled:opacity-40"
          >
            Mark ALL ready for Wayplan ({readyWays.length} way{readyWays.length===1?"":"s"})
          </button>
          <a href="#/wayplan-command" className="rounded-lg bg-blue-600 px-3 py-2">Open Wayplan Command</a>
        </div>

        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <input aria-label="Find eligible Way" placeholder="Search eligible Way ID" value={readyWayQuery} onChange={e=>{setReadyWayQuery(e.target.value);setReadyWayPage(0);}} className="w-full max-w-md rounded-lg border border-slate-600 bg-[#071827] px-3 py-2 text-sm"/>
          <span className="text-xs text-slate-400">{inventoryUnavailable?"Inventory unavailable":readyQueueFiltered.length+" matching eligible Ways"}</span>
        </div>
        {inventoryUnavailable?<p role="alert" className="text-sm text-amber-200">Refresh the inventory before preparing Ways.</p>:readyQueueFiltered.length?
          <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="border-b border-slate-700 text-xs text-slate-400"><tr><th className="p-2">Way ID</th><th className="p-2">Action</th></tr></thead><tbody className="divide-y divide-slate-700">
            {readyQueueFiltered.slice(readyActivePage*workQueuePageSize,(readyActivePage+1)*workQueuePageSize).map(id=><tr key={id}><td className="p-2 font-semibold text-slate-100">{id}</td><td className="p-2"><button disabled={loading} onClick={()=>void markReady(id)} aria-label={"Mark ready for Wayplan: "+id} className="rounded bg-emerald-700 px-3 py-1.5 text-sm font-semibold hover:bg-emerald-600 disabled:opacity-40">Mark ready</button></td></tr>)}
          </tbody></table></div>:<p className="text-sm text-slate-400">{readyWays.length?"No eligible Ways match the search.":"No eligible Delivery Ways are waiting for readiness confirmation. Previously handed-off or returned Ways can be reviewed in Wayplan Command."}</p>}
        {readyPageCount>1&&!inventoryUnavailable&&<div className="mt-3 flex items-center justify-end gap-3 text-xs text-slate-300"><button type="button" disabled={readyActivePage===0} onClick={()=>setReadyWayPage(readyActivePage-1)} className="rounded border border-slate-600 px-3 py-1.5 disabled:opacity-30">Previous</button><span>Page {readyActivePage+1} / {readyPageCount}</span><button type="button" disabled={readyActivePage+1>=readyPageCount} onClick={()=>setReadyWayPage(readyActivePage+1)} className="rounded border border-slate-600 px-3 py-1.5 disabled:opacity-30">Next</button></div>}
        <div className="mt-4 border-t border-slate-700/70 pt-3">
          <button
            type="button"
            onClick={()=>setHandoffArchiveExpanded(value=>!value)}
            className="rounded-lg border border-violet-500/60 bg-violet-950/40 px-4 py-2 text-sm font-bold text-violet-200 hover:bg-violet-900/50"
          >
            {handoffArchiveExpanded ? "Hide" : "Show"} Recent Wayplan Handoffs — 7 days ({Number(handoffArchive?.count || 0)})
          </button>
          <p className="mt-2 text-xs text-slate-500">After a handed-off D-series Way ID is visible in Wayplan Command, its active Warehouse button is archived here for 7 days for checking/audit only.</p>
          {handoffArchiveExpanded && (
            <div className="mt-3 max-h-64 overflow-auto rounded-xl border border-violet-500/30 bg-slate-950/35 p-3">
              {(handoffArchive?.rows || []).length ? (
                <div className="flex flex-wrap gap-2">
                  {(handoffArchive.rows || []).map((item:any)=>(
                    <div key={item.delivery_way_id} className="rounded-lg border border-violet-500/40 bg-violet-950/30 px-3 py-2 text-xs">
                      <div className="font-black text-violet-200">{item.delivery_way_id}</div>
                      <div className="mt-1 text-slate-400">{item.visible_in_wayplan_at ? `Shown in Wayplan: ${fmt(item.visible_in_wayplan_at)}` : "Handed off to Wayplan — awaiting creation/review"}</div>
                      <div className="text-slate-500">Archive expires: {fmt(item.expires_at)}</div>
                    </div>
                  ))}
                </div>
              ) : <div className="text-sm text-slate-500">No Wayplan handoffs archived in the last 7 days.</div>}
            </div>
          )}
        </div>
      </section>}
      {(warehouseView==="operations"||warehouseView==="returns")&&<section aria-label="Warehouse Scan Control" className="mb-4 rounded-xl border border-slate-800 bg-[#0B2133] p-4">
        {warehouseView==="operations"&&<WarehouseReviewedBatch warehouseCode={warehouseCode} receivedWayIds={rows.filter((row:any)=>row.branch_receipt_current!==false && ['RECEIVED','WAREHOUSE_READY'].includes(String(row.warehouse_scan_status||row.warehouse_status||'').toUpperCase())).map((row:any)=>canonicalDeliveryWayId(row))} disabled={loading||dispatchProcessing||!!scanChoices} onBusyChange={busy=>{batchBusyRef.current=busy;setBatchBusy(busy);scanBusy.current=busy;setLoading(busy);}} onChanged={()=>loadAll()} />}
        <div className="mb-2 text-sm font-semibold text-slate-200">Scan Control</div>
        {scanChoices && <div role="dialog" aria-label="Choose matching pickup" className="mb-4 rounded border border-amber-500 p-3">
          <p>Choose the pickup printed on this parcel:</p>
          {scanChoices.matches.map((m:any)=><button key={m.canonical_id} disabled={loading}
            className="m-1 rounded bg-sky-700 p-3"
            onClick={()=>scanChoices.kind==="dispatch"?enqueueDispatchScan(m.waybill_no||m.canonical_id,m):void doScan(scanChoices.kind,m.canonical_id,m)}>
            {m.waybill_no || m.display_id || "Way ID"} · Pickup {m.pickup_id}
          </button>)}
          <button onClick={()=>setScanChoices(null)} className="m-1 p-3">Cancel</button>
        </div>}
        <WarehouseCameraScanner disabled={batchBusy||(loading && scanMode!=="dispatch")} onDetected={code=>{
          if(batchBusyRef.current)return;
          setScanChoices(null);
          if(scanMode==="dispatch") enqueueDispatchScan(code);
          else {setReturnScanFeedback(null);setScanCode(code);setMessage("Read "+code+(warehouseView==="returns"?". Choose Return to save.":". Choose Inbound or Return to save."));}
        }} />
        {!returnScanFeedback && (
          <p role="status" aria-live="polite" className="mb-3 font-semibold text-emerald-300">{scanChoices ? "Choose the matching pickup to continue." : scanMode==="dispatch" && dispatchProcessing ? `Continuous dispatch scanning active · ${dispatchQueueCount} queued · scanner remains ready` : loading ? "Processing scan — please wait…" : "Ready for next scan"}</p>
        )}
        <button type="button" disabled={!!scanChoices} className="mb-3 rounded bg-sky-700 px-3 py-2" onClick={focusScanner}>Focus scanner</button>
        {warehouseView==="operations"&&<label className="mb-3 block text-sm">Scanner Enter action:
          <select value={scanMode} onChange={e=>{setReturnScanFeedback(null);setScanMode(e.target.value as any);}} disabled={loading} className="ml-2 rounded bg-slate-900 p-2">
            <option value="inbound">Inbound</option><option value="dispatch" disabled={!dispatchRequiredRows.length}>Dispatch{dispatchRequiredRows.length ? ` (${dispatchRequiredRows.length} released)` : " — Supervisor release required"}</option><option value="return">Return</option>
          </select>
        </label>}
        <p className="mb-3 text-sm text-slate-300">{warehouseView==="returns"?"Scan or enter a returned Way; Enter saves a physical Return Scan.":dispatchRequiredRows.length ? "USB/Bluetooth scanners: Dispatch is enabled because Supervisor-released parcels are waiting. Choose Dispatch once and keep scanning with an Enter suffix." : "Dispatch is disabled until a created Wayplan is confirmed/released by Supervisor. Inbound and Return scanning remain available."}</p>
        <div className="grid grid-cols-1 gap-3 xl:grid-cols-[1.2fr_1.5fr_1.2fr_1.4fr]">
          <input
            ref={scanInputRef}
            aria-label="Scanned waybill ID"
            autoComplete="off" autoCapitalize="off" spellCheck={false}
            disabled={batchBusy||(loading && scanMode!=="dispatch")}
            value={scanCode}
            onChange={(e) => {setReturnScanFeedback(null);setScanCode(e.target.value);setScanChoices(null);}}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.repeat) {
                e.preventDefault();
                const value=e.currentTarget.value;
                if(scanMode==="dispatch") enqueueDispatchScan(value);
                else void doScan(scanMode,value);
              }
            }}
            placeholder="Scan / enter Way ID / Waybill"
            className="rounded-lg border border-slate-700 bg-[#071827] p-3 outline-none focus:border-[#C09B30]"
          />

          <select
            value={scannedFieldReason || reason}
            onChange={(e) => setReason(e.target.value)}
            disabled={scanMode!=="return" || !!scannedFieldReason}
            className="rounded-lg border border-slate-700 bg-[#071827] p-3 outline-none focus:border-[#C09B30] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <option value="">Use saved rider/driver/helper reason automatically</option>
            {reasons.map((r: any) => (
              <option key={`${r.process_type}-${r.exception_code}`} value={r.exception_code}>
                {r.exception_name_en || r.exception_code} / {r.exception_name_mm || r.exception_code}
              </option>
            ))}
          </select>

          {scanMode === "return" && scannedFieldReason ? (
            <div className="rounded border border-emerald-700/50 bg-emerald-950/20 p-3 text-xs text-emerald-200">
              Field-submitted reason: <strong>{scannedFieldReturn?.pending_return_reason_name || (scannedFieldReturn?.scheduled_return_pending ? "Customer requested a reschedule" : scannedFieldReason)}</strong>.
              This reason is inherited automatically; Warehouse does not need to enter it again.
            </div>
          ) : null}
          {scanMode === "return" && (scannedFieldReason || reason) === "CUSTOMER_REQUESTED_RESCHEDULE" ? (
            <label className="rounded-lg border border-amber-600/60 bg-amber-950/20 p-2 text-xs text-amber-200">
              Customer dedicated delivery date *
              <input
                type="date"
                value={scannedFieldReturn?.rescheduled_delivery_date || rescheduleDate}
                disabled={Boolean(scannedFieldReturn?.rescheduled_delivery_date)}
                min={new Date().toLocaleDateString("en-CA",{timeZone:"Asia/Yangon"})}
                onChange={(e)=>setRescheduleDate(e.target.value)}
                className="mt-1 w-full rounded-lg border border-amber-700 bg-[#071827] p-2 text-slate-100 outline-none focus:border-[#C09B30]"
              />
              <span className="mt-1 block text-[11px] text-slate-400">This parcel stays out of normal Wayplan planning until this Yangon delivery date.</span>
            </label>
          ) : null}

          <input
            value={remark}
            onChange={(e) => setRemark(e.target.value)}
            placeholder="Return remark / phone note"
            className="rounded-lg border border-slate-700 bg-[#071827] p-3 outline-none focus:border-[#C09B30]"
          />

          <div className="grid grid-cols-3 gap-2">
            {warehouseView==="operations"&&<><button
              disabled={loading} onClick={() => doScan("inbound")}
              className="rounded-lg bg-emerald-700 px-3 py-2 text-sm font-semibold hover:bg-emerald-600"
            >
              <ScanLine className="mr-1 inline h-4 w-4" />
              Inbound
            </button>
            <button
              disabled={!dispatchRequiredRows.length || (loading && scanMode!=="dispatch")} onClick={() => {setReturnScanFeedback(null);void doScan("dispatch");}}
              className="rounded-lg bg-blue-700 px-3 py-2 text-sm font-semibold hover:bg-blue-600 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Truck className="mr-1 inline h-4 w-4" />
              Dispatch
            </button></>}
            <button
              disabled={loading} onClick={() => doScan("return")}
              className="rounded-lg bg-amber-700 px-3 py-2 text-sm font-semibold hover:bg-amber-600"
            >
              <RotateCcw className="mr-1 inline h-4 w-4" />
              Return
            </button>
          </div>
        </div>
        {returnScanFeedback && (
          <p
            role={returnScanFeedback.error ? "alert" : "status"}
            className={`mt-3 rounded-lg border p-3 text-sm ${returnScanFeedback.error
              ? "border-red-500/60 bg-red-950/30 text-red-200"
              : "border-emerald-700/50 bg-emerald-950/20 text-emerald-200"}`}
          >
            {returnScanFeedback.text}
          </p>
        )}
      </section>}

      {warehouseView==="operations"&&!isBranchManager && <section className="mb-4 rounded-xl border border-slate-800 bg-[#0B2133] p-4">
        <div className="mb-2 text-sm font-semibold text-slate-200">
          End Day Close / Auto Drop-off
        </div>
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-[1fr_auto]">
          <input
            value={closeWayplanCode}
            onChange={(e) => setCloseWayplanCode(e.target.value)}
            placeholder="Optional Wayplan Code. Empty = close all OUT_FOR_DELIVERY parcels with no return."
            className="rounded-lg border border-slate-700 bg-[#071827] p-3 outline-none focus:border-[#C09B30]"
          />
          <button
            onClick={closeDispatchDay}
            className="rounded-lg bg-[#C09B30] px-5 py-2 text-sm font-bold text-[#07111e] hover:bg-[#d7b94e]"
          >
            End Day: Mark Drop-off
          </button>
        </div>
        <div className="mt-2 text-xs text-slate-400">
          Only parcels with Dispatch Scan / OUT_FOR_DELIVERY and no return scan are converted to DROP_OFF.
        </div>
      </section>}
      {warehouseView==="operations"&&isBranchManager && <p className="mb-4 text-sm text-slate-300">Close trips through Supervisor Wayplan after field delivery proof and reconciliation.</p>}
      </>}

      {warehouseView==="operations"&&<section className="rounded-xl border border-slate-800 bg-[#0B2133]">
        <div className="border-b border-slate-800 p-3">
          <div className="mb-2">
            <div className="font-semibold">Warehouse Queue Rows</div>
            <div className="text-xs text-slate-400">
              Required columns: inbound scan, dispatch scan, return scan 1/2/3, reason, priority, RTO.
            </div>
          </div>

          <div className="w-full overflow-x-auto pb-1">
            <div className="flex min-w-max flex-nowrap items-end gap-2">
              <label className="shrink-0 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                Date Basis
                <select
                  value={dateBasis}
                  onChange={e=>setDateBasis(e.target.value as "WAYBILL_CREATION"|"WAREHOUSE_ACTIVITY"|"SOURCE_OPERATION")}
                  className="mt-1 block w-[190px] rounded-lg border border-slate-700 bg-[#071827] px-2 py-2 text-sm text-slate-100"
                >
                  <option value="WAYBILL_CREATION">Waybill creation date</option>
                  <option value="WAREHOUSE_ACTIVITY">Warehouse activity date</option>
                  <option value="SOURCE_OPERATION">Source operation date</option>
                </select>
              </label>

              <label className="shrink-0 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                From
                <input
                  type="date"
                  value={dateFrom}
                  max={dateTo || undefined}
                  onChange={e=>setDateFrom(e.target.value)}
                  className="mt-1 block w-[150px] rounded-lg border border-slate-700 bg-[#071827] px-2 py-2 text-sm text-slate-100 outline-none focus:border-[#C09B30]"
                />
              </label>

              <label className="shrink-0 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                To
                <input
                  type="date"
                  value={dateTo}
                  min={dateFrom || undefined}
                  onChange={e=>setDateTo(e.target.value)}
                  className="mt-1 block w-[150px] rounded-lg border border-slate-700 bg-[#071827] px-2 py-2 text-sm text-slate-100 outline-none focus:border-[#C09B30]"
                />
              </label>

              <label className="shrink-0 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                Merchant
                <select value={merchantFilter} onChange={e=>setMerchantFilter(e.target.value)} className="mt-1 block w-[170px] rounded-lg border border-slate-700 bg-[#071827] px-2 py-2 text-sm text-slate-100">
                  <option value="ALL">All merchants</option>
                  {filterOptions.merchants.map((x:any)=><option key={x} value={x}>{x}</option>)}
                </select>
              </label>

              <label className="shrink-0 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                Progress
                <select value={progressFilter} onChange={e=>setProgressFilter(e.target.value)} className="mt-1 block w-[190px] rounded-lg border border-slate-700 bg-[#071827] px-2 py-2 text-sm text-slate-100">
                  <option value="ALL">All operational progress</option>
                  <option value="PENDING">Pending / not received</option>
                  <option value="READY_FOR_WAYPLAN">Received / ready for Wayplan</option>
                  <option value="WAITING_SUPERVISOR">In Wayplan / waiting Supervisor release</option>
                  <option value="DISPATCH_SCAN_REQUIRED">Dispatch Scan required now</option>
                  <option value="DISPATCH_SCANNED">Dispatch scanned</option>
                  <option value="DELIVERED">Delivered / successful ways</option>
                  <option value="SCHEDULED_HOLD">Scheduled hold</option>
                  <option value="AWAITING_RETURN_SCAN">Awaiting physical Return Scan</option>
                  <option value="RETURNED_WAITING_REPLAN">Returned / waiting replan</option>
                  <option value="RTO">RTO</option>
                  <option value="RECONCILIATION_REQUIRED">Inventory reconciliation required</option>
                  <option value="REPORTED_DELIVERED">Provider reported delivered</option>
                  <option value="REPORTED_RTO">Provider reported RTO</option>
                  <option value="REPORTED_HANDOVER">Provider reported handover</option>
                  <option value="EXTERNAL_HANDOVER">Physical external handover</option>
                  <option value="MERCHANT_RETURNED">Merchant return confirmed</option>
                  <option value="MERCHANT_RETURN_IN_TRANSIT">Merchant return in transit</option>
                  <option value="OTHER_BRANCH">Other branch custody</option>
                  <option value="WAREHOUSE_EXCEPTION">Warehouse exception</option>
                  <option value="CANCELLED">Cancelled</option>
                  <option value="OTHER">Unclassified / review</option>
                </select>
              </label>

              <label className="shrink-0 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                Pickup
                <select value={pickupFilter} onChange={e=>setPickupFilter(e.target.value)} className="mt-1 block w-[185px] rounded-lg border border-slate-700 bg-[#071827] px-2 py-2 text-sm text-slate-100">
                  <option value="ALL">All pickups</option>
                  {filterOptions.pickups.map((x:any)=><option key={x} value={x}>{x}</option>)}
                </select>
              </label>

              <label className="shrink-0 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                Township
                <select value={townshipFilter} onChange={e=>setTownshipFilter(e.target.value)} className="mt-1 block w-[180px] rounded-lg border border-slate-700 bg-[#071827] px-2 py-2 text-sm text-slate-100">
                  <option value="ALL">All townships</option>
                  {filterOptions.townships.map((x:any)=><option key={x} value={x}>{x}</option>)}
                </select>
              </label>

              <label className="shrink-0 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                Find Way ID
                <div className="relative mt-1 w-[250px]">
                  <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
                  <input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Way ID / Waybill..."
                    className="w-full rounded-lg border border-slate-700 bg-[#071827] py-2 pl-9 pr-3 text-sm outline-none focus:border-[#C09B30]"
                  />
                </div>
              </label>

              <button
                type="button"
                onClick={()=>{setDateFrom("");setDateTo("");setMerchantFilter("ALL");setProgressFilter("ALL");setInventoryCategoryFilter("ALL");setDispatchOnly(false);setPickupFilter("ALL");setTownshipFilter("ALL");setQuery("");}}
                className="shrink-0 rounded-lg border border-slate-700 px-3 py-2 text-sm hover:bg-slate-800"
              >
                Clear
              </button>
              <span className="shrink-0 rounded-lg bg-slate-900 px-3 py-2 text-xs text-slate-300">{filteredRows.length} / {operationalRows.length} rows</span>
            </div>
          </div>
        </div>

        <nav aria-label="Warehouse queue pagination" className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-3 py-2 text-xs">
          <span className="text-slate-400" aria-live="polite">
            {filteredRows.length ? `Showing ${queuePageStart + 1}–${queuePageEnd} of ${filteredRows.length} matching Ways` : "No matching Ways"}
          </span>
          <div className="flex items-center gap-2">
            <button type="button" disabled={displayedQueuePage <= 1} onClick={() => setQueuePage(displayedQueuePage - 1)}
              className="rounded border border-slate-700 px-3 py-1.5 hover:bg-slate-800 disabled:opacity-40">Previous</button>
            <label className="flex items-center gap-1 text-slate-300">
              Page
              <select aria-label="Warehouse queue page" value={displayedQueuePage} onChange={e => setQueuePage(Number(e.target.value))}
                className="rounded border border-slate-700 bg-[#071827] px-2 py-1.5 text-slate-100">
                {Array.from({ length: queuePageCount }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1}</option>)}
              </select>
              of {queuePageCount}
            </label>
            <button type="button" disabled={displayedQueuePage >= queuePageCount} onClick={() => setQueuePage(displayedQueuePage + 1)}
              className="rounded border border-slate-700 px-3 py-1.5 hover:bg-slate-800 disabled:opacity-40">Next</button>
          </div>
        </nav>
        <div className="max-h-[70vh] overflow-auto">
          <table className="w-full min-w-[1980px] text-sm">
            <thead className="sticky top-0 z-10 bg-[#0B2133] text-left text-xs uppercase text-slate-400">
              <tr>
                <th className="p-2">#</th>
                <th className="p-2">Way ID / Waybill</th>
                <th className="p-2">Merchant</th>
                <th className="p-2">Recipient</th>
                <th className="p-2">Phone</th>
                <th className="p-2">Township</th>
                <th className="p-2 text-right">COD</th>
                <th className="p-2">Inventory status / custody</th>
                <th className="p-2">Inbound Scan</th>
                <th className="p-2">Dispatch Stage</th>
                <th className="p-2">Wayplan</th>
                <th className="p-2">Reported source history</th>
                <th className="p-2">Dispatch Scan</th>
                <th className="p-2">Return Scan 1</th>
                <th className="p-2">Reason</th>
                <th className="p-2">Return Scan 2</th>
                <th className="p-2">Reason</th>
                <th className="p-2">Return Scan 3</th>
                <th className="p-2">Reason</th>
                <th className="p-2">Priority / RTO</th>
                <th className="p-2">Actions</th>
              </tr>
            </thead>

            <tbody>
              {visibleQueueRows.map((r: any, pageIndex: number) => {
                const idx = queuePageStart + pageIndex;
                const status = warehouseQueueStatus(r);
                const code = track(r);
                return (
                  <tr key={`${code}-${idx}`} className="border-t border-slate-800 align-top hover:bg-slate-900/40">
                    <td className="p-2 text-slate-500">{idx + 1}</td>
                    <td className="p-2 min-w-[150px] font-semibold text-sky-300">{code || "-"}</td>
                    <td className="p-2">{r.merchant_name || r.merchant_code || "-"}</td>
                    <td className="p-2 min-w-[180px]">{r.recipient_name || "-"}</td>
                    <td className="p-2">{r.phone_number || r.recipient_phone || "-"}</td>
                    <td className="p-2">{r.delivery_township || "-"}</td>
                    <td className="p-2 text-right">{money(r.cod_amount)}</td>
                    <td className="p-2">
                      <span className={`inline-flex items-center rounded-full border px-2 py-1 text-xs font-semibold ${statusClass(status)}`}>
                        {categoryLabel(r)}
                      </span>
                      <div className="mt-1 text-[11px] text-slate-400">{custodyLabels[r.inventory_custody]||"Unavailable"}</div>
                      {r.inventory_provider_outcome&&<div className="mt-1 text-[11px] text-sky-300">{r.inventory_provider_code||"Provider"}: {r.inventory_provider_outcome} · {r.inventory_provider_reference_present?"reference recorded":"reference missing"}</div>}
                      {r.inventory_reason&&<div className="mt-1 text-[11px] text-amber-300">{String(r.inventory_reason).replaceAll("_"," ")}</div>}
                    </td>
                    <td className="p-2 min-w-[150px]">{fmt(r.inbound_scan_at)}</td>
                    <td className="p-2 min-w-[240px]">
                      {inventoryBlocksDispatch(r)?<span className="text-xs text-slate-400">Not in actionable dispatch inventory</span>:r.dispatch_scan_required ? (
                        <span className="inline-flex rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-1 text-xs font-bold text-amber-300">SCAN NOW</span>
                      ) : r.dispatch_workflow_stage==="DISPATCH_SCANNED" ? (
                        <span className="inline-flex rounded-full border border-sky-500/40 bg-sky-500/15 px-2 py-1 text-xs font-semibold text-sky-300">SCANNED</span>
                      ) : (
                        <span className="text-xs text-slate-400">{String(r.dispatch_workflow_stage||"").replaceAll("_"," ") || "-"}</span>
                      )}
                      <div className="mt-1 text-[11px] text-slate-500">{inventoryBlocksDispatch(r)?"":r.dispatch_scan_instruction || ""}</div>
                    </td>
                    <td className="p-2 min-w-[210px]">
                      <div className="text-xs font-semibold text-slate-200">{r.active_wayplan_id || "-"}</div>
                      {r.assigned_vehicle_code ? <div className="mt-1 text-[11px] text-slate-500">Vehicle {r.assigned_vehicle_code}</div> : null}
                    </td>
                    <td className="p-2 min-w-[320px] max-w-[420px]"><WarehouseReportedHistory history={r.reported_source_history} /></td>
                    <td className="p-2 min-w-[150px]">{fmt(r.dispatch_scan_at)}</td>
                    <td className="p-2 min-w-[150px]">{fmt(r.return_scan_1_at)}</td>
                    <td className="p-2 min-w-[220px]">{r.return_reason_1_name || r.return_reason_1 || r.pending_return_reason_name || r.pending_return_reason_code || "-"}</td>
                    <td className="p-2 min-w-[150px]">{fmt(r.return_scan_2_at)}</td>
                    <td className="p-2 min-w-[220px]">{r.return_reason_2_name || r.return_reason_2 || "-"}</td>
                    <td className="p-2 min-w-[150px]">{fmt(r.return_scan_3_at)}</td>
                    <td className="p-2 min-w-[220px]">{r.return_reason_3_name || r.return_reason_3 || "-"}</td>
                    <td className="p-2 min-w-[140px]">
                      {r.rto_at || r.pending_return_is_rto ? (
                        <span className="inline-flex items-center rounded-full border border-rose-500/30 bg-rose-500/15 px-2 py-1 text-xs font-semibold text-rose-300">
                          <AlertTriangle className="mr-1 h-3 w-3" />
                          RTO
                        </span>
                      ) : r.scheduled_return_pending ? (
                        <span className="text-amber-300">Scheduled Return Scan required</span>
                      ) : r.field_exception_pending ? (
                        <span className="inline-flex items-center rounded-full border border-orange-500/30 bg-orange-500/15 px-2 py-1 text-xs font-semibold text-orange-300">
                          Return Scan required · Attempt {r.pending_return_attempt_no || "-"}
                        </span>
                      ) : r.next_attempt_priority ? (
                        <span className="inline-flex items-center rounded-full border border-amber-500/30 bg-amber-500/15 px-2 py-1 text-xs font-semibold text-amber-300">
                          Priority next wayplan
                        </span>
                      ) : (
                        <span className="text-slate-500">-</span>
                      )}
                    </td>
                    <td className="p-2 min-w-[260px]">
                      <div className="flex flex-wrap gap-1">
                        <button
                          disabled={loading} onClick={() => doScan("inbound", code)}
                          className="rounded bg-emerald-700 px-2 py-1 text-xs font-semibold hover:bg-emerald-600"
                        >
                          Inbound Scan
                        </button>
                        <button
                          disabled={loading || !r.dispatch_scan_allowed || inventoryBlocksDispatch(r)}
                          title={inventoryBlocksDispatch(r)?"Inventory requires reconciliation or is no longer pending":r.dispatch_scan_allowed ? "Supervisor released this Wayplan — Dispatch Scan required." : (r.dispatch_scan_instruction || "Dispatch Scan is not currently required.")}
                          onClick={() => doScan("dispatch", code)}
                          className={`rounded px-2 py-1 text-xs font-semibold ${r.dispatch_scan_allowed ? "bg-blue-700 hover:bg-blue-600" : "cursor-not-allowed bg-slate-700 text-slate-500"}`}
                        >
                          {r.dispatch_scan_required&&!inventoryBlocksDispatch(r) ? "Dispatch Scan Now" : "Dispatch Scan"}
                        </button>
                        <button
                          disabled={loading} onClick={() => doScan("return", code)}
                          className="rounded bg-amber-700 px-2 py-1 text-xs font-semibold hover:bg-amber-600"
                        >
                          Return Scan
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          {!filteredRows.length && (
            <div className="p-10 text-center text-slate-500">
              No warehouse scan rows.
            </div>
          )}
        </div>
      </section>}
      </>}
      </div>
    </div>
  );
}
