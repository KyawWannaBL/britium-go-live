// @ts-nocheck
import {completeReport} from "@/lib/completeReport";
import React, { useEffect, useMemo, useRef, useState } from "react";
import CodSettlementReview from "@/components/finance/CodSettlementReview";
import {paymentAllocationLabel} from '@/lib/paymentAllocations';
import FinanceCollectionTotals from '@/components/finance/FinanceCollectionTotals';
import FieldSettlementAmounts from '@/components/finance/FieldSettlementAmounts';
import UnmatchedCashierReceipts from '@/components/finance/UnmatchedCashierReceipts';
import CodQueueFilters from '@/components/finance/CodQueueFilters';
import {filterCodRows,codDuration} from '@/lib/financeCodFilters';
import {exportFinanceExcel,printFinancePdf,type FinanceReport} from '@/lib/financeReportExports';
import {Link} from 'react-router-dom';
import {useAuth} from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import {
  RefreshCw,
  Search,
  Truck,
  Send,
  Banknote,
  Download,
  CheckCircle2,
  Activity,
} from "lucide-react";

const C = {
  bg: "#061524",
  panel: "#0b2236",
  panel2: "#102b45",
  border: "#1a3a5c",
  text: "#eef8ff",
  sub: "#9cc2d9",
  gold: "#f6b84b",
  blue: "#4ea8de",
  green: "#34d399",
  red: "#f87171",
};

function sourceMoney(v: any, incomplete=false) {
  return v == null ? "Not available" : money(v) + (incomplete ? " (recorded only)" : "");
}

function money(v: any) {
  return `${Number(v || 0).toLocaleString()} Ks`;
}

function text(v: any, fallback = "-") {
  const out = String(v ?? "").trim();
  return out || fallback;
}

function dateText(v: any) {
  if (!v) return "-";
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? String(v) : d.toLocaleString();
}

function codQueueExportReport(rows:any[],filters:any,title="Way-Level COD Settlement Queue"):FinanceReport {
 const numberOrUnknown=(value:any)=>value===null||value===undefined||value===""?"Not recorded":Number(value);
 return {
  title,fileStem:"Britium_Way_Level_COD_Settlement",
  generatedAt:new Date(),
  filters:{
   "Settlement or pending delivery date from":filters?.from||"All",
   "Settlement or pending delivery date to":filters?.to||"All",
   "Settlement status":filters?.status||"All",
   "Payment type":filters?.payment||"All",
   "Rider / Driver / Helper":filters?.worker||"All",
   "Van":filters?.van||"All",
   "Merchant":filters?.merchant||"All",
   "Duration":filters?.duration||"All",
   "Search":filters?.query||"All",
  },
  note:"Read-only filtered report of all authorized Ways matching these filters. Expected collection is amount due, not proof of receipt. 'Not recorded' requires Finance evidence reconciliation. Exporting does not approve or settle any way.",
  columns:[
   {key:"duration",label:"Settlement duration"},
   {key:"status",label:"Settlement status"},
   {key:"way",label:"Waybill"},
   {key:"review",label:"Finance review"},
   {key:"payment",label:"Payment type"},
   {key:"rider",label:"Rider"},
   {key:"driver",label:"Driver"},
   {key:"helper",label:"Helper"},
   {key:"van",label:"Van"},
   {key:"merchant",label:"Merchant"},
   {key:"recipient",label:"Recipient"},
   {key:"service_date",label:"Service date"},
   {key:"original",label:"Original amount (MMK)",kind:"number"},
   {key:"adjustment",label:"Adjustment (MMK)",kind:"number"},
   {key:"revised",label:"Revised expected (MMK)",kind:"number"},
   {key:"recorded",label:"Recorded collection (MMK)",kind:"number"},
   {key:"fee",label:"Delivery fee (MMK)",kind:"number"},
   {key:"reference",label:"Settlement reference"},
   {key:"settled_at",label:"Settled at"}
  ],
  rows:rows.map(r=>({
   duration:codDuration(r),status:r.settlement_status||"Unknown",way:r.delivery_way_id||"",
   review:r.finance_review_status||r.metadata?.finance_review_status||r.metadata?.collection_review_state||"See Finance workflow",
   payment:paymentAllocationLabel(r),
   rider:[r.rider_name,r.rider_code].filter(Boolean).join(" / ")||"—",
   driver:[r.driver_name||r.metadata?.driver_name,r.driver_code||r.metadata?.driver_code].filter(Boolean).join(" / ")||"—",
   helper:[r.helper_name||r.metadata?.helper_name,r.helper_code||r.metadata?.helper_code].filter(Boolean).join(" / ")||"—",
   van:[r.vehicle_name||r.metadata?.vehicle_name,r.vehicle_plate||r.metadata?.vehicle_plate,r.vehicle_code].filter(Boolean).join(" / ")||"—",
   merchant:r.merchant_name||r.merchant_code||r.merchant_id||String(r.delivery_way_id||"").split("-")[1]||"—",
   recipient:r.recipient_name||"—",
   service_date:r.metadata?.source_business_date||dateText(r.delivered_at),
   original:numberOrUnknown(r.metadata?.original_expected_collection??r.cod_expected),
   adjustment:Number(r.metadata?.collection_adjustment_mmk||0),
   revised:numberOrUnknown(r.cod_expected),
   recorded:numberOrUnknown(r.cod_collected),
   fee:numberOrUnknown(r.delivery_fee),
   reference:r.settlement_reference||"—",
   settled_at:r.settled_at?dateText(r.settled_at):"—"
  }))
 };
}

function input() {
  return {
    width: "100%",
    minHeight: 42,
    borderRadius: 12,
    border: `1px solid ${C.border}`,
    background: "#061524",
    color: C.text,
    padding: "10px 12px",
    outline: "none",
  } as React.CSSProperties;
}

function btn(kind: "plain" | "gold" | "blue" | "green" | "red" = "plain") {
  const map: any = {
    plain: { bg: C.panel2, fg: C.text, border: C.border },
    gold: { bg: C.gold, fg: C.bg, border: C.gold },
    blue: { bg: C.blue, fg: C.bg, border: C.blue },
    green: { bg: C.green, fg: C.bg, border: C.green },
    red: { bg: "rgba(248,113,113,0.12)", fg: C.red, border: "rgba(248,113,113,0.65)" },
  };
  const v = map[kind];
  return {
    border: `1px solid ${v.border}`,
    background: v.bg,
    color: v.fg,
    borderRadius: 12,
    padding: "10px 14px",
    minHeight: 42,
    fontWeight: 900,
    cursor: "pointer",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    fontSize: 12,
  } as React.CSSProperties;
}

function Card({ children, style }: any) {
  return (
    <section
      style={{
        border: `1px solid ${C.border}`,
        background: C.panel,
        borderRadius: 20,
        padding: 16,
        boxShadow: "0 12px 34px rgba(0,0,0,0.18)",
        minWidth: 0,
        maxWidth: "100%",
        boxSizing: "border-box",
        ...style,
      }}
    >
      {children}
    </section>
  );
}

function Badge({ status }: any) {
  const s = String(status || "").toUpperCase();
  const color =
    s === "SETTLED" || s === "FINANCE_SETTLED" || s === "DELIVERED" || s === "PAID" ? C.green :
    s.includes("PENDING") || s === "LOADED_TO_VEHICLE" ? C.gold :
    s === "HANDOVER_TO_RIDER" || s === "HANDED_TO_RIDER" ? C.blue :
    s === "REJECTED" || s.includes("FAILED") || s.includes("RETURN") ? C.red :
    C.sub;

  return (
    <span
      style={{
        display: "inline-flex",
        border: `1px solid ${color}`,
        background: `${color}22`,
        color,
        borderRadius: 999,
        padding: "4px 9px",
        fontSize: 11,
        fontWeight: 900,
      }}
    >
      {s || "-"}
    </span>
  );
}

function exportCsv(filename: string, rows: any[]) {
  const allKeys = Array.from(new Set(rows.flatMap((r) => Object.keys(r || {}))));
  const safeKeys = allKeys.filter((k) => typeof rows[0]?.[k] !== "object");
  const csv = [
    safeKeys.join(","),
    ...rows.map((r) => safeKeys.map((k) => `"${String(r?.[k] ?? "").replace(/"/g, '""')}"`).join(",")),
  ].join("\n");

  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function Header({ title, subtitle, tag, onRefresh, loading, actions }: any) {
  return (
    <Card>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 16, flexWrap: "wrap", alignItems: "center" }}>
        <div>
          <div style={{ color: C.gold, fontSize: 12, fontWeight: 900, letterSpacing: "0.28em" }}>{tag}</div>
          <h1 style={{ margin: "8px 0 4px", fontSize: 24 }}>{title}</h1>
          <p style={{ margin: 0, color: C.sub }}>{subtitle}</p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {actions}
          <button onClick={onRefresh} disabled={loading} style={btn("plain")}>
            <RefreshCw size={16} /> {loading ? "Loading..." : "Refresh"}
          </button>
        </div>
      </div>
    </Card>
  );
}

function SummaryCards({ cards }: any) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(145px, 1fr))", gap: 12 }}>
      {cards.map((c: any) => (
        <Card key={c.label} style={{ padding: 12 }}>
          <div style={{ color: C.sub, fontSize: 11 }}>{c.label}</div>
          <strong style={{ color: c.color || C.gold, fontSize: 18 }}>{c.value}</strong>
        </Card>
      ))}
    </div>
  );
}

function SearchBar({ query, setQuery, placeholder }: any) {
  return (
    <div style={{ position: "relative" }}>
      <Search size={16} style={{ position: "absolute", left: 12, top: 13, color: C.sub }} />
      <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={placeholder} style={{ ...input(), paddingLeft: 36 }} />
    </div>
  );
}

function LiveTable({ rows, activeRow, setActiveRow, columns, emptyText, paginate=false }: any) {
  const [page,setPage]=useState(0);
  useEffect(()=>setPage(0),[rows]);
  const display=paginate?rows.slice(page*100,page*100+100):rows;
  return (
    <div data-finance-table-scroll="true" tabIndex={0} aria-label="Scrollable finance table" style={{ width:"100%",maxWidth:"100%", overflowX: "auto", overflowY:"auto",maxHeight:"65vh",scrollbarWidth:"thin",border: `1px solid ${C.border}`, borderRadius: 14 }}>
      {paginate&&<div><button disabled={!page} onClick={()=>setPage(page-1)}>← Previous</button> · Page {page+1} of {Math.max(1,Math.ceil(rows.length/100))} · <button disabled={(page+1)*100>=rows.length} onClick={()=>setPage(page+1)}>Next →</button></div>}
      <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 1200 }}>
        <thead>
          <tr style={{ background: C.gold, color: C.bg, textTransform: "uppercase", fontSize: 11 }}>
            {columns.map((c: any) => (
              <th key={c.key} style={{ padding: 10, textAlign: c.align || "left" }}>{c.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length ? display.map((r: any, i: number) => (
            <tr
              key={`${r.delivery_way_id || r.code || r.rule_id || i}-${i}`}
              onClick={() => setActiveRow(r)}
              style={{
                borderTop: `1px solid ${C.border}`,
                background: activeRow === r ? "rgba(246,184,75,0.08)" : "transparent",
                cursor: "pointer",
              }}
            >
              {columns.map((c: any) => (
                <td key={c.key} style={{ padding: 10, textAlign: c.align || "left" }}>
                  {c.render ? c.render(r) : text(r[c.key])}
                </td>
              ))}
            </tr>
          )) : (
            <tr>
              <td colSpan={columns.length} style={{ padding: 28, color: C.sub, textAlign: "center" }}>
                {emptyText || "No rows found."}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

function useRows(loader: () => Promise<any>, rowSelector: (data: any) => any[], reloadKey = '') {
  const [data, setData] = useState<any>({});
  const [rows, setRows] = useState<any[]>([]);
  const [activeRow, setActiveRow] = useState<any>(null);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const serial=useRef(0);
  async function load() {
    const token=++serial.current;
    if(reloadKey){setRows([]);setData({});setActiveRow(null);}
    setLoading(true);
    setError("");
    setMessage("");
    try {
      const out = await loader();
      if(token!==serial.current)return;
      if (out?.ok === false) throw new Error(out?.error || "Load failed.");
      const nextRows = rowSelector(out);
      setData(out || {});
      setRows(nextRows);
      if (!activeRow && nextRows.length) setActiveRow(nextRows[0]);
    } catch (err: any) {
      if(token!==serial.current)return;
      setError(err?.message || "Could not load data.");
    } finally {
      if(token===serial.current)setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    return ()=>{serial.current++;};
  }, [reloadKey]);

  return { data, rows, setRows, activeRow, setActiveRow, query, setQuery, loading, error, message, setMessage, setError, load };
}

export function WarehouseLifecycleLivePage() {
  const state = useRows(
    async () => {
      const { data, error } = await supabase.rpc("be_warehouse_wayplan_center", { p_limit: 500 });
      if (error) throw error;
      return data;
    },
    (d) => Array.isArray(d?.rows) ? d.rows : []
  );

  const filtered = useMemo(() => {
    const q = state.query.toLowerCase().trim();
    return state.rows.filter((r) => !q || [r.wayplan_id, r.delivery_way_id, r.pickup_id, r.rider_code, r.vehicle_code, r.recipient_name, r.address].join(" ").toLowerCase().includes(q));
  }, [state.rows, state.query]);

  async function run(action: string, whole = false) {
    const row = state.activeRow;
    if (!row?.wayplan_id) {
      state.setError("Select a wayplan row first.");
      return;
    }
    state.setError("");
    const payload: any = { wayplan_id: row.wayplan_id, action, actor: "warehouse_lifecycle", notes: `Warehouse Lifecycle ${action}` };
    if (!whole) payload.delivery_way_id = row.delivery_way_id;

    const { data, error } = await supabase.rpc("be_warehouse_wayplan_action", { p_payload: payload });
    if (error || data?.ok === false) {
      state.setError(error?.message || data?.error || "Warehouse action failed.");
      return;
    }
    state.setMessage(`${action} completed. Affected stops: ${data?.affected_stops || 0}`);
    await state.load();
  }

  const s = state.data?.summary || {};

  return (
    <main style={{ minHeight: "100vh", background: C.bg, color: C.text, padding: 20 }}>
      <div style={{ display: "grid", gap: 16 }}>
        <Header
          tag="WAREHOUSE OPERATIONS"
          title="Warehouse Lifecycle"
          subtitle="Live wayplan loading, handover, dispatch and warehouse stop status."
          loading={state.loading}
          onRefresh={state.load}
          actions={
            <>
              <button onClick={() => run("load_vehicle", true)} style={btn("gold")}><Truck size={16} /> Load Wayplan</button>
              <button onClick={() => run("handover_rider", true)} style={btn("green")}><Send size={16} /> Handover Wayplan</button>
              <button onClick={() => run("dispatch", true)} style={btn("blue")}><CheckCircle2 size={16} /> Mark Dispatched</button>
            </>
          }
        />
        {state.error && <div style={{ border: `1px solid ${C.red}`, color: C.red, borderRadius: 14, padding: 12 }}>{state.error}</div>}
        {state.message && <div style={{ border: `1px solid ${C.green}`, color: C.green, borderRadius: 14, padding: 12 }}>{state.message}</div>}
        <SummaryCards cards={[
          { label: "Total Stops", value: s.total_stops || 0 },
          { label: "Loaded", value: s.loaded_to_vehicle || 0, color: C.gold },
          { label: "Handover", value: s.handed_over_to_rider || 0, color: C.blue },
          { label: "Delivered", value: s.delivered || 0, color: C.green },
          { label: "Pending Field", value: s.pending_field_action || 0, color: C.red },
        ]} />
        <Card><SearchBar query={state.query} setQuery={state.setQuery} placeholder="Search wayplan, waybill, rider, vehicle, customer..." /></Card>
        <Card>
          <LiveTable
            rows={filtered}
            activeRow={state.activeRow}
            setActiveRow={state.setActiveRow}
            columns={[
              { key: "stop_status", label: "Status", render: (r) => <Badge status={r.stop_status} /> },
              { key: "delivery_way_id", label: "Waybill", render: (r) => <><div style={{ color: C.gold, fontWeight: 900 }}>{r.delivery_way_id}</div><div style={{ color: C.sub, fontSize: 11 }}>{r.wayplan_id}</div></> },
              { key: "stop_sequence", label: "Stop" },
              { key: "recipient_name", label: "Recipient" },
              { key: "address", label: "Address", render: (r) => <div style={{ maxWidth: 360, whiteSpace: "normal" }}>{text(r.address, "No address")}</div> },
              { key: "rider_code", label: "Rider / Vehicle", render: (r) => <><div>{text(r.rider_code)} / {text(r.rider_name)}</div><div style={{ color: C.sub, fontSize: 11 }}>{text(r.vehicle_code)} / {text(r.vehicle_name)}</div></> },
              { key: "cod_amount", label: "COD", align: "right", render: (r) => money(r.cod_amount) },
              { key: "handed_over_to_rider_at", label: "Handover", render: (r) => dateText(r.handed_over_to_rider_at) },
            ]}
          />
        </Card>
      </div>
    </main>
  );
}

async function codReport(filters:any) {
  return completeReport(supabase,"be_report_cod_page_v2",{p_from:filters.from||null,p_to:filters.to||null},r=>r.id);
}
function codSums(rows:any[]) {
  const s={total_expected:0,total_collected:0,pending_settlement:0,settled:0,delivered_cod_count:rows.length};
  for(const r of rows){
    s.total_expected+=Number(r.cod_expected||0);
    s.total_collected+=Number(r.cod_collected||0);
    if(r.settlement_status==='SETTLED')s.settled+=Number(r.cod_collected||0);
    if(r.settlement_status==='PENDING_SETTLEMENT')s.pending_settlement+=Number(r.cod_collected||0);
  }
  return s;
}

export function FinancePortalLivePage({section="overview",initialDay}:{section?:"overview"|"wayplans"|"cod";initialDay?:string}) {
  const {role:financeRole}=useAuth();
  const canReviewCod=["finance","accountant","superadmin","super_admin"].includes(String(financeRole||"").toLowerCase());
  const [collectionRefresh,setCollectionRefresh]=useState(0);
  const [codFilters,setCodFilters]=useState({});
  const dateKey=[codFilters.from,codFilters.to].join('|');
  const state = useRows(
    async () => {
      if(section==="cod"){
        const result=await codReport(codFilters);
        return {ok:true,cod_rows:result.rows,finance_summary:codSums(result.rows),settlement_queue:result.total,live_wayplans:[]};
      }
      // These sections must fail independently: a heavy COD request should never hide today's drops.
      // Each workflow tab loads only the source needed for that workflow.
      // Field signatures use their own RPC below and must not wait for a heavy COD query.
      const [centerResult, liveResult] = await Promise.allSettled([
        section==="wayplans"
          ? Promise.resolve({data:{ok:true,cod_rows:[],finance_summary:{},settlement_queue:0},error:null})
          : supabase.rpc("be_finance_portal_center"),
        section==="overview"
          ? supabase.rpc("be_finance_live_wayplan_dashboard_v1", {
              p_work_date: null,
              p_vehicle: null,
              p_worker: null,
              p_status: null,
            })
          : Promise.resolve({data:{ok:true,rows:[]},error:null}),
      ]);
      const center = centerResult.status === "fulfilled" && !centerResult.value.error && centerResult.value.data?.ok !== false ? centerResult.value.data : null;
      const live = liveResult.status === "fulfilled" && !liveResult.value.error && liveResult.value.data?.ok !== false ? liveResult.value.data : null;
      // Keep COD rows available if a dashboard summary RPC times out.
      let codFallback: any = null;
      if (!center) {
        try {
          const data=await codReport({});
          codFallback={...data,count:data.total,summary:codSums(data.rows)};
        } catch (_) { /* Keep the original error if every source fails. */ }
      }
      if (!center && !live && !codFallback) {
        throw new Error(
          (centerResult.status === "fulfilled" ? centerResult.value.error?.message : centerResult.reason?.message)
          || (liveResult.status === "fulfilled" ? liveResult.value.error?.message : liveResult.reason?.message)
          || "Finance services are unavailable."
        );
      }
      return {
        ...(center || {}),
        ok: true,
        cod_rows: Array.isArray(center?.cod_rows) ? center.cod_rows : (codFallback?.rows || []),
        finance_summary: center?.finance_summary || codFallback?.summary || {},
        settlement_queue: center?.settlement_queue ?? codFallback?.count ?? 0,
        live_wayplans: Array.isArray(live?.rows) ? live.rows : [],
        live_work_date: live?.work_date,
        live_cashier_receipt_basis: live?.cashier_receipt_basis,
        partial_error: !center ? (codFallback ? "Finance overview temporarily unavailable; COD queue loaded independently." : "COD queue unavailable; please refresh.") : !live ? "Live wayplan totals temporarily unavailable." : "",
      };
    },
    (d) => Array.isArray(d?.cod_rows) ? d.cod_rows : [], section+dateKey
  );


  const filteredCod=useMemo(()=>filterCodRows(state.rows,codFilters),[state.rows,codFilters]);
  const [reportError,setReportError]=useState("");
  const report=useMemo(()=>codQueueExportReport(filteredCod,codFilters),[filteredCod,codFilters]);
  async function downloadCodExcel(){try{setReportError("");await exportFinanceExcel(report);}catch(e:any){setReportError(e?.message||"Excel export unavailable.");}}
  function printCodPdf(){try{setReportError("");printFinancePdf(report);}catch(e:any){setReportError(e?.message||"PDF preview unavailable.");}}

  const [settlementResult,setSettlementResult] = useState<{ date: string; rows: any[]; error?: string } | null>(null);
  const settlementRequest = useRef(0);
  const [settlementDate,setSettlementDate] = useState(() => initialDay||new Date(Date.now()+23400000).toISOString().slice(0,10));
  const [settlementBusy,setSettlementBusy] = useState("");
  const [settlementMessage,setSettlementMessage] = useState("");
  const [signedNames,setSignedNames] = useState<Record<string,string>>({});

  async function loadSettlements() {
    const request = ++settlementRequest.current;
    setSettlementResult(null);
    if (!settlementDate) return;
    try {
      const { data, error } = await (supabase as any).rpc("be_finance_field_settlement_center_v1", { p_work_date: settlementDate });
      if (error || data?.ok === false) throw new Error(error?.message || data?.code || "Unable to load settlements.");
      if (request === settlementRequest.current) {
        setSettlementResult({ date: settlementDate, rows: Array.isArray(data?.rows) ? data.rows : [] });
      }
    } catch (error) {
      if (request === settlementRequest.current) {
        setSettlementResult({ date: settlementDate, rows: [], error: error instanceof Error ? error.message : "Unable to load settlements." });
      }
    }
  }

  useEffect(() => {
    if (section !== "wayplans") return;
    void loadSettlements();
    return () => { settlementRequest.current++; };
  }, [settlementDate, section]);

  const currentSettlement = settlementResult?.date === settlementDate ? settlementResult : null;
  const settlements = currentSettlement?.rows ?? [];

  async function signFinance(row:any) {
    setSettlementBusy(row.wayplan_id);
    setSettlementMessage("");
    const signedName = (signedNames[row.wayplan_id] || "").trim();
    const { data, error } = await (supabase as any).rpc("be_finance_field_settlement_sign_v1", {
      p_work_date: settlementDate,
      p_wayplan_id: row.wayplan_id,
      p_signed_name: signedName,
      p_note: "Finance electronic signature",
    });
    if (error || data?.ok === false) setSettlementMessage(error?.message || data?.code || "Signature failed.");
    else {
      window.dispatchEvent(new Event("britium-finance-control-changed"));setSettlementMessage(`${row.wayplan_id}: Finance signature recorded.`);
      await loadSettlements();
    }
    setSettlementBusy("");
  }

  async function clearSettlement(row:any) {
    setSettlementBusy(row.wayplan_id);
    setSettlementMessage("");
    const { data, error } = await (supabase as any).rpc("be_finance_field_settlement_clear_v1", {
      p_work_date: settlementDate,
      p_wayplan_id: row.wayplan_id,
      p_note: "End-of-day personal field settlement cleared",
    });
    if (error || data?.ok === false) setSettlementMessage(error?.message || data?.code || "Settlement clear failed.");
    else {
      window.dispatchEvent(new Event("britium-finance-control-changed"));setSettlementMessage(`${row.wayplan_id}: CLEARED. COD, workforce commission and merchant settlement synchronized.`);
      await Promise.all([loadSettlements(),state.load()]);
    }
    setSettlementBusy("");
  }

  const s = state.data || {};
  const fs = s.finance_summary || {};
  const ws = s.wallet_summary || {};
  const liveRows = Array.isArray(s.live_wayplans) ? s.live_wayplans : [];
  const liveTotals = liveRows.reduce((a:any,r:any)=>({
    totalWays:a.totalWays+Number(r.total_ways||0),
    dropped:a.dropped+Number(r.dropped_ways||0),
    failed:a.failed+Number(r.failed_ways||0),
    left:a.left+Number(r.remaining_ways||0),
    opening:a.opening+Number(r.opening_cod_amount||0),
    cash:a.cash+Number(r.cashier_cash_receipts||0),
    mobile:a.mobile+Number(r.cashier_digital_receipts||0),
    other:a.other+Number(r.cashier_other_receipts||0),
    collected:a.collected+Number(r.cashier_total_receipts||0),
    unknown:a.unknown+Number(r.unknown_receipt_count||0),
    openingUnknown:a.openingUnknown+Number(r.opening_cod_unknown_count||0),
  }),{totalWays:0,dropped:0,failed:0,left:0,opening:0,cash:0,mobile:0,other:0,collected:0,unknown:0,openingUnknown:0});
  const receiptSourceAvailable=!state.loading&&s.live_cashier_receipt_basis==="CASHIER_WORK_DATE_V1";

  return (
    <main style={{ background: C.bg, color: C.text, padding: "8px 0 16px", borderRadius: 16 }}>
      <div style={{ display: "grid", gap: 16 }}>
        {section==="overview"&&<div style={{display:"flex",flexWrap:"wrap",justifyContent:"space-between",alignItems:"center",gap:12,padding:"4px 2px"}}>
          <p style={{margin:0,fontSize:13,color:C.sub}}>Live dashboard · Financial health & Wayplan collection</p>
          <button type="button" style={btn("blue")} disabled={state.loading}
           onClick={async()=>{await state.load();setCollectionRefresh(value=>value+1);}}>↻ Refresh live metrics</button>
         </div>}
        {state.error && <div style={{ border: `1px solid ${C.red}`, color: C.red, borderRadius: 14, padding: 12 }}>{state.error}</div>}
        {state.data?.partial_error && <div role="alert" style={{ color: C.gold, padding: 12 }}>{state.data.partial_error}</div>}
        {section==="wayplans"&&<div style={{display:"flex",gap:12,flexWrap:"wrap"}}><button type="button" style={btn("gold")} onClick={()=>document.getElementById("financial-settlement")?.scrollIntoView({behavior:"smooth"})}>Financial Settlement — Sign &amp; Clear</button><Link to="/rider-settlement" style={{color:C.gold,padding:10}}>Rider / Driver / Helper signatures</Link></div>}
        {section==="overview"&&<FinanceCollectionTotals refreshKey={collectionRefresh}/>}
        {section==="wayplans"&&settlementMessage && <div style={{ border: `1px solid ${C.green}`, color: C.green, borderRadius: 14, padding: 12 }}>{settlementMessage}</div>}

        {section==="overview"&&<SummaryCards cards={[
          { label: "Today cashier receipts (all registered, not revenue)", value: sourceMoney(state.loading?null:s.today_cashier_receipts), color: C.green },
          { label: "Opening COD", value: sourceMoney(!receiptSourceAvailable||(liveTotals.totalWays>0&&liveTotals.openingUnknown>=liveTotals.totalWays)?null:liveTotals.opening,liveTotals.openingUnknown>0), color: C.gold },
          { label: "Total Ways", value: liveTotals.totalWays, color: C.blue },
          { label: "Dropped", value: liveTotals.dropped, color: C.green },
          { label: "Failed", value: liveTotals.failed, color: C.red },
          { label: "Still Left", value: liveTotals.left, color: C.gold },
          { label: "Wayplan cashier cash receipts", value: sourceMoney(receiptSourceAvailable?liveTotals.cash:null), color: C.green },
          { label: "Wayplan cashier digital receipts", value: sourceMoney(receiptSourceAvailable?liveTotals.mobile:null), color: C.blue },
          { label: "Wayplan mixed / unclassified receipts", value: sourceMoney(receiptSourceAvailable?liveTotals.other:null), color: C.blue },
          { label: "Recorded Wayplan cashier receipts", value: sourceMoney(receiptSourceAvailable?liveTotals.collected:null), color: C.green },
          { label: "Delivered today without today’s receipt", value: receiptSourceAvailable?liveTotals.unknown:"Not available", color: C.gold },
          { label: "Workforce Pending", value: sourceMoney(state.loading?null:ws.pending_amount), color: C.gold },
        ]} />}

        {section==="overview"&&<Card>
          <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", gap:12, flexWrap:"wrap", marginBottom:12 }}>
            <div>
              <h2 style={{ margin:0 }}>Live Wayplan Financial Status</h2>
              <div style={{ color:C.sub, fontSize:12, marginTop:4 }}>Vehicle, driver, rider/helper, opening COD and registered cashier receipts for the selected work date. Missing receipts are not confirmed zero collections. Mixed receipt amounts are not assumed to be cash or digital.</div>
            </div>
            <Badge status="LIVE" />
          </div>
          <LiveTable
            rows={liveRows}
            activeRow={state.activeRow}
            setActiveRow={state.setActiveRow}
            columns={[
              { key: "vehicle_plate", label: "Vehicle / Plate", render:(r)=><><div style={{fontWeight:900,color:C.gold}}>{text(r.vehicle_plate)}</div><div style={{fontSize:11,color:C.sub}}>{text(r.vehicle_name)}</div></> },
              { key: "driver_name", label: "Driver", render:(r)=><>{text(r.driver_name)}<div style={{fontSize:11,color:C.sub}}>{text(r.driver_code)}</div></> },
              { key: "rider_name", label: "Rider", render:(r)=><>{text(r.rider_name)}<div style={{fontSize:11,color:C.sub}}>{text(r.rider_code)}</div></> },
              { key: "helper_name", label: "Helper", render:(r)=><>{text(r.helper_name)}<div style={{fontSize:11,color:C.sub}}>{text(r.helper_code)}</div></> },
              { key: "total_ways", label: "Total Ways", align:"right" },
              { key: "opening_cod_amount", label: "Opening COD", align:"right", render:(r)=>sourceMoney(!receiptSourceAvailable||(Number(r.total_ways)>0&&Number(r.opening_cod_unknown_count)>=Number(r.total_ways))?null:r.opening_cod_amount,Number(r.opening_cod_unknown_count)>0) },
              { key: "dropped_ways", label: "Dropped", align:"right" },
              { key: "failed_ways", label: "Failed", align:"right" },
              { key: "remaining_ways", label: "Left", align:"right" },
              { key: "cashier_cash_receipts", label: "Cashier cash", align:"right", render:(r)=>sourceMoney(r.cashier_cash_receipts) },
              { key: "cashier_digital_receipts", label: "Cashier digital", align:"right", render:(r)=>sourceMoney(r.cashier_digital_receipts) },
              { key: "cashier_other_receipts", label: "Mixed / other", align:"right", render:(r)=>sourceMoney(r.cashier_other_receipts) },
              { key: "cashier_total_receipts", label: "Registered receipts", align:"right", render:(r)=>sourceMoney(r.cashier_total_receipts) },
              { key: "unknown_receipt_count", label: "Delivered today without receipt", align:"right", render:(r)=>r.unknown_receipt_count??"Not available" },
            ]}
          />
        </Card>}
        {section==="wayplans"&&<Card>
          <div style={{ display:"flex", justifyContent:"space-between", gap:12, alignItems:"center", flexWrap:"wrap", marginBottom:12 }}>
            <div>
              <h2 id="financial-settlement" style={{ margin:0 }}>Financial Settlement</h2>
              <div style={{ color:C.sub, fontSize:12, marginTop:4 }}>Finance + assigned Rider/Driver/Helper must electronically sign. Clear is blocked until all required signatures and collection reconciliation are complete.</div>
            </div>
            <input aria-label="Settlement date" type="date" disabled={!!settlementBusy} value={settlementDate} onChange={(e)=>setSettlementDate(e.target.value)} style={{...input(),width:170}} />
          </div>
          <div style={{ display:"grid", gap:12 }}>
            {!settlementDate && <p>Select a settlement date.</p>}
            {settlementDate && !currentSettlement && <p role="status">Loading settlement rows…</p>}
            {currentSettlement?.error && (
              <div role="alert" style={{ color: C.red }}>
                Settlement rows could not be loaded. {currentSettlement.error}{" "}
                <button type="button" style={btn("blue")} onClick={() => void loadSettlements()}>Retry</button>
              </div>
            )}
            {currentSettlement && !currentSettlement.error && settlements.length === 0 && (
              <div style={{padding:24,textAlign:"center",color:C.sub}}>No settlement rows for this date.</div>
            )}
            {settlements.map((r:any)=>(
              <div key={r.id} style={{ border:`1px solid ${C.border}`, borderRadius:16, padding:14, background:"#081b2e" }}>
                <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(150px,1fr))",gap:10}}>
                  <div><div style={{fontSize:10,color:C.sub}}>WAYPLAN</div><div style={{fontWeight:900,overflowWrap:"anywhere"}}>{r.wayplan_id}</div><div style={{fontSize:11,color:C.gold}}>{text(r.vehicle_code || r.vehicle_name)}</div></div>
                  <div><div style={{fontSize:10,color:C.sub}}>TEAM</div><div>{text(r.driver_name)} / {text(r.rider_name)}</div><div style={{fontSize:11,color:C.sub}}>Helper: {text(r.helper_name)}</div></div>
                  <div><div style={{fontSize:10,color:C.sub}}>WAYS</div><div style={{fontWeight:900}}>{r.total_ways} total · {r.delivered_ways} delivered · {r.failed_ways} failed · {r.remaining_ways} left</div></div>
                  <div><div style={{fontSize:10,color:C.sub}}>STATUS</div><Badge status={r.status} /></div>
                </div>
                <FieldSettlementAmounts row={r}/>
                <div style={{display:"flex",flexWrap:"wrap",gap:8,marginTop:12}}>
                  <input value={signedNames[r.wayplan_id]||""} onChange={(e)=>setSignedNames({...signedNames,[r.wayplan_id]:e.target.value})} placeholder="Finance signer full name" style={{...input(),flex:"1 1 180px",width:"auto",minWidth:0,boxSizing:"border-box"}} />
                  <button disabled={settlementBusy===r.wayplan_id || r.status==="CLEARED"} onClick={()=>signFinance(r)} style={btn("blue")}>Finance Sign</button>
                  <button disabled={settlementBusy===r.wayplan_id || r.status==="CLEARED"} onClick={()=>clearSettlement(r)} style={btn(r.status==="CLEARED"?"green":"gold")}>{r.status==="CLEARED"?"Cleared":"Clear Settlement"}</button>
                </div>
                <div style={{marginTop:10,fontSize:11,color:C.sub}}>
                  Signatures: Finance {r.signature_status?.finance?"✓":"—"} · Rider {r.signature_status?.rider?"✓":"—"} · Driver {r.signature_status?.driver?"✓":"—"} · Helper {r.signature_status?.helper?"✓":"—"}
                </div>
              </div>
            ))}
          </div>
          <UnmatchedCashierReceipts key={settlementDate} workDate={settlementDate} />
        </Card>}
        {section==="cod"&&<Card>
          <div data-cod-report-actions="true" style={{display:"flex",flexDirection:"column",alignItems:"flex-start",width:"100%",maxWidth:"100%",minWidth:0,gap:10,marginBottom:12}}>
           <h2 style={{ marginTop: 0 }}>Way-Level COD Settlement Queue</h2>
           <p>{filteredCod.length} Ways · Expected {money(codSums(filteredCod).total_expected)} · Collected {money(codSums(filteredCod).total_collected)} · Settled {money(codSums(filteredCod).settled)}</p>
           <div style={{display:"flex",gap:8,flexWrap:"wrap",alignItems:"center",width:"100%",maxWidth:"100%"}}>
             <button type="button" disabled={!filteredCod.length||state.loading} onClick={()=>void downloadCodExcel()} style={{padding:"10px 14px",border:0,borderRadius:9,background:"#f6b84b",color:"#071729",fontWeight:900,opacity:!filteredCod.length?0.5:1}}>Export filtered Excel (.xlsx)</button>
             <button type="button" disabled={!filteredCod.length||state.loading} onClick={printCodPdf} style={{padding:"10px 14px",border:0,borderRadius:9,background:"#38bdf8",color:"#071729",fontWeight:900,opacity:!filteredCod.length?0.5:1}}>PDF / Print report</button>
           </div>
          </div>
          {reportError&&<p role="alert" style={{color:"#fb7185",fontSize:12}}>{reportError}</p>}
          <p style={{color:C.sub,fontSize:12}}>Exports include {filteredCod.length} matching Ways across all pages. PDF opens a printable document; choose Save as PDF.</p>
          <CodQueueFilters value={codFilters} onChange={setCodFilters} statuses={[...new Set(state.rows.map(r=>r.settlement_status).filter(Boolean))] as string[]} count={filteredCod.length} total={state.rows.length}/>
          <p style={{ color: C.sub }}>Expected collection is the amount due. Historical rows marked “Not recorded” require collection reconciliation before Finance can settle them.</p>
          <LiveTable
            paginate rows={filteredCod}
            activeRow={state.activeRow}
            setActiveRow={state.setActiveRow}
            columns={[
              { key: "duration", label: "Settlement duration", render:(r)=>codDuration(r) },
              { key: "settlement_status", label: "Status", render: (r) => <Badge status={r.settlement_status} /> },
              { key: "delivery_way_id", label: "Waybill" },
              { key: "review_actions", label: "Finance review", render: (r) => <CodSettlementReview row={r} canReview={canReviewCod} onChanged={async()=>{window.dispatchEvent(new Event("britium-finance-control-changed"));await state.load();setCollectionRefresh(value=>value+1);}} /> },
              { key: "payment_type", label: "Payment type", render: (r) => paymentAllocationLabel(r) },
              { key: "rider_name", label: "Rider" },
              { key: "driver", label: "Driver", render: (r) => <><div>{text(r.driver_name || r.metadata?.driver_name)}</div><small>{text(r.driver_code || r.metadata?.driver_code, "")}</small></> },
              { key: "helper", label: "Helper", render: (r) => <><div>{text(r.helper_name || r.metadata?.helper_name)}</div><small>{text(r.helper_code || r.metadata?.helper_code, "")}</small></> },
              { key: "recipient_name", label: "Recipient" },
              { key: "source_business_date", label: "Service date", render: (r) => text(r.metadata?.source_business_date, dateText(r.delivered_at)) },
              { key: "original_expected", label: "Original amount", align: "right", render: (r) => money(r.metadata?.original_expected_collection ?? r.cod_expected) },
              { key: "adjustment", label: "Adjustment", align: "right", render: (r) => money(r.metadata?.collection_adjustment_mmk ?? 0) },
              { key: "cod_expected", label: "Revised expected", align: "right", render: (r) => money(r.cod_expected) },
              { key: "cod_collected", label: "Recorded collection", align: "right", render: (r) => r.metadata?.historical_source_review && r.cod_collected == null ? "Not recorded" : money(r.cod_collected) },
              { key: "delivery_fee", label: "Fee", align: "right", render: (r) => money(r.delivery_fee) },
              { key: "settlement_reference", label: "Reference" },
              { key: "settled_at", label: "Settled At", render: (r) => dateText(r.settled_at) },
            ]}
          />
        </Card>}
      </div>
    </main>
  );
}

export function CodSettlementLivePage() {
  const {role:financeRole}=useAuth();
  const canReviewCod=["finance","accountant","superadmin","super_admin"].includes(String(financeRole||"").toLowerCase());
  const [collectionRefresh,setCollectionRefresh]=useState(0);
  const [codFilters,setCodFilters]=useState({});
  const dateKey=[codFilters.from,codFilters.to].join('|');
  const state = useRows(
    async () => {
      return codReport(codFilters);
    },
    (d) => d.rows, dateKey
  );


  const filtered=useMemo(()=>filterCodRows(state.rows,{...codFilters,query:state.query}),[state.rows,codFilters,state.query]);
  const [reportError,setReportError]=useState("");
  const report=useMemo(()=>codQueueExportReport(filtered,{...codFilters,query:state.query},"COD Settlement Center — Way-Level Report"),[filtered,codFilters,state.query]);
  async function downloadCodExcel(){try{setReportError("");await exportFinanceExcel(report);}catch(e:any){setReportError(e?.message||"Excel export unavailable.");}}
  function printCodPdf(){try{setReportError("");printFinancePdf(report);}catch(e:any){setReportError(e?.message||"PDF preview unavailable.");}}


  const s = codSums(filtered);

  return (
    <main style={{ minHeight: "100vh", background: C.bg, color: C.text, padding: 20 }}>
      <div style={{ display: "grid", gap: 16 }}>
        <Header
          tag="COD SETTLEMENT"
          title="COD Settlement Center"
          subtitle="Settle rider COD cash collections with finance reference tracking."
          loading={state.loading}
          onRefresh={async()=>{await state.load();setCollectionRefresh(value=>value+1);}}
        />
        {state.error && <div style={{ border: `1px solid ${C.red}`, color: C.red, borderRadius: 14, padding: 12 }}>{state.error}</div>}
        {state.message && <div style={{ border: `1px solid ${C.green}`, color: C.green, borderRadius: 14, padding: 12 }}>{state.message}</div>}
        <SummaryCards cards={[
          { label: "Collected", value: money(s.total_collected), color: C.green },
          { label: "Pending", value: money(s.pending_settlement), color: C.red },
          { label: "Settled", value: money(s.settled), color: C.green },
          { label: "Expected collection", value: money(s.total_expected), color: C.gold },
          { label: "Delivered COD", value: s.delivered_cod_count || 0, color: C.gold },
        ]} />
        <FinanceCollectionTotals refreshKey={collectionRefresh}/>
        <Card>
          <div data-cod-report-actions="true" style={{display:"flex",alignItems:"flex-start",gap:8,flexWrap:"wrap",marginBottom:12,maxWidth:"100%",minWidth:0}}>
            <button type="button" disabled={!filtered.length||state.loading} onClick={()=>void downloadCodExcel()} style={{padding:"10px 14px",borderRadius:9,background:"#f6b84b",color:"#061524",fontWeight:900}}>Export filtered Excel (.xlsx)</button>
            <button type="button" disabled={!filtered.length||state.loading} onClick={printCodPdf} style={{padding:"10px 14px",borderRadius:9,background:"#38bdf8",color:"#061524",fontWeight:900}}>PDF / Print report</button>
            <span style={{fontSize:12,color:C.sub}}>{filtered.length} matching Ways</span>
          </div>
          {reportError&&<p role="alert" style={{color:C.red}}>{reportError}</p>}
          <CodQueueFilters value={{...codFilters,query:state.query}} onChange={next=>{setCodFilters(next);state.setQuery(next.query||"");}} statuses={[...new Set(state.rows.map(r=>r.settlement_status).filter(Boolean))] as string[]} count={filtered.length} total={state.rows.length}/><Link to="/rider-settlement" style={{color:C.gold}}>Open Financial Settlement signatures</Link></Card>
        <Card>
          <LiveTable
            rows={filtered}
            activeRow={state.activeRow}
            setActiveRow={state.setActiveRow}
            columns={[
              { key: "duration", label: "Settlement duration", render:(r)=>codDuration(r) },
              { key: "settlement_status", label: "Status", render: (r) => <Badge status={r.settlement_status} /> },
              { key: "delivery_way_id", label: "Waybill" },
              { key: "review_actions", label: "Finance review", render: (r) => <CodSettlementReview row={r} canReview={canReviewCod} onChanged={async()=>{await state.load();setCollectionRefresh(value=>value+1);}} /> },
              { key: "payment_type", label: "Payment type", render: (r) => paymentAllocationLabel(r) },
              { key: "rider_name", label: "Rider" },
              { key: "driver", label: "Driver", render: (r) => <><div>{text(r.driver_name || r.metadata?.driver_name)}</div><small>{text(r.driver_code || r.metadata?.driver_code, "")}</small></> },
              { key: "helper", label: "Helper", render: (r) => <><div>{text(r.helper_name || r.metadata?.helper_name)}</div><small>{text(r.helper_code || r.metadata?.helper_code, "")}</small></> },
              { key: "recipient_name", label: "Recipient" },
              { key: "source_business_date", label: "Service date", render: (r) => text(r.metadata?.source_business_date, dateText(r.delivered_at)) },
              { key: "original_expected", label: "Original amount", align: "right", render: (r) => money(r.metadata?.original_expected_collection ?? r.cod_expected) },
              { key: "adjustment", label: "Adjustment", align: "right", render: (r) => money(r.metadata?.collection_adjustment_mmk ?? 0) },
              { key: "cod_expected", label: "Revised expected", align: "right", render: (r) => money(r.cod_expected) },
              { key: "cod_collected", label: "Recorded collection", align: "right", render: (r) => r.metadata?.historical_source_review && r.cod_collected == null ? "Not recorded" : money(r.cod_collected) },
              { key: "delivery_fee", label: "Fee", align: "right", render: (r) => money(r.delivery_fee) },
              { key: "settlement_reference", label: "Reference" },
              { key: "settled_at", label: "Settled At", render: (r) => dateText(r.settled_at) },
            ]}
          />
        </Card>
      </div>
    </main>
  );
}

export function FinanceReportLivePage() {
  const state = useRows(
    async () => {
      const { data, error } = await supabase.rpc("be_finance_report_center");
      if (error) throw error;
      return data;
    },
    (d) => Array.isArray(d?.daily_revenue) ? d.daily_revenue : []
  );

  const profit = state.data?.profit_summary || {};
  const cod = state.data?.cod_status_report || {};
  const wallets = Array.isArray(state.data?.workforce_earnings) ? state.data.workforce_earnings : [];

  return (
    <main style={{ minHeight: "100vh", background: C.bg, color: C.text, padding: 20 }}>
      <div style={{ display: "grid", gap: 16 }}>
        <Header
          tag="FINANCE REPORTS"
          title="Finance Report Center"
          subtitle="Live revenue, COD, delivery fee, workforce payout and gross margin report."
          loading={state.loading}
          onRefresh={state.load}
          actions={<button onClick={() => exportCsv("finance-report.csv", [...state.rows, ...wallets])} style={btn("blue")}><Download size={16} /> Export CSV</button>}
        />
        {state.error && <div style={{ border: `1px solid ${C.red}`, color: C.red, borderRadius: 14, padding: 12 }}>{state.error}</div>}
        <SummaryCards cards={[
          { label: "Total Collected", value: money(profit.total_collected), color: C.green },
          { label: "Delivery Fees", value: money(profit.delivery_fees), color: C.gold },
          { label: "Workforce Pending", value: money(profit.workforce_pending), color: C.red },
          { label: "Gross Margin", value: money(profit.estimated_gross_margin), color: C.green },
          { label: "Pending COD", value: money(cod.pending_settlement), color: C.red },
        ]} />
        <Card>
          <h2 style={{ marginTop: 0 }}>COD Settlement Report</h2>
          <LiveTable
            rows={state.rows}
            activeRow={state.activeRow}
            setActiveRow={state.setActiveRow}
            columns={[
              { key: "settlement_status", label: "Status", render: (r) => <Badge status={r.settlement_status} /> },
              { key: "delivery_way_id", label: "Waybill" },
              { key: "rider_name", label: "Rider" },
              { key: "cod_collected", label: "COD", align: "right", render: (r) => money(r.cod_collected) },
              { key: "delivery_fee", label: "Fee", align: "right", render: (r) => money(r.delivery_fee) },
              { key: "settlement_reference", label: "Reference" },
            ]}
          />
        </Card>
        <Card>
          <h2 style={{ marginTop: 0 }}>Workforce Earnings</h2>
          <LiveTable
            rows={wallets}
            activeRow={state.activeRow}
            setActiveRow={state.setActiveRow}
            columns={[
              { key: "wallet_status", label: "Status", render: (r) => <Badge status={r.wallet_status} /> },
              { key: "worker_code", label: "Worker" },
              { key: "worker_name", label: "Name" },
              { key: "worker_role", label: "Role" },
              { key: "amount", label: "Amount", align: "right", render: (r) => money(r.amount) },
              { key: "reference_no", label: "Reference" },
            ]}
          />
        </Card>
      </div>
    </main>
  );
}

export function WorkforceWalletsLivePage() {
  const state = useRows(
    async () => {
      const { data, error } = await supabase.rpc("be_workforce_wallet_center", { p_limit: 500 });
      if (error) throw error;
      return data;
    },
    (d) => Array.isArray(d?.rows) ? d.rows : []
  );

  const s = state.data?.summary || {};

  return (
    <main style={{ minHeight: "100vh", background: C.bg, color: C.text, padding: 20 }}>
      <div style={{ display: "grid", gap: 16 }}>
        <Header tag="WORKFORCE PAYOUTS" title="Workforce Wallets" subtitle="Live rider, driver and helper earnings from delivered wayplan operations." loading={state.loading} onRefresh={state.load} />
        {state.error && <div style={{ border: `1px solid ${C.red}`, color: C.red, borderRadius: 14, padding: 12 }}>{state.error}</div>}
        <SummaryCards cards={[
          { label: "Wallet Records", value: s.total_records || 0 },
          { label: "Pending", value: money(s.pending_amount), color: C.gold },
          { label: "Paid", value: money(s.paid_amount), color: C.green },
          { label: "Rider", value: money(s.rider_amount), color: C.blue },
          { label: "Driver", value: money(s.driver_amount), color: C.green },
          { label: "Helper", value: money(s.helper_amount), color: C.gold },
        ]} />
        <Card>
          <LiveTable
            rows={state.rows}
            activeRow={state.activeRow}
            setActiveRow={state.setActiveRow}
            columns={[
              { key: "wallet_status", label: "Status", render: (r) => <Badge status={r.wallet_status} /> },
              { key: "worker_code", label: "Code" },
              { key: "worker_name", label: "Name" },
              { key: "worker_role", label: "Role" },
              { key: "earning_type", label: "Type" },
              { key: "amount", label: "Amount", align: "right", render: (r) => money(r.amount) },
              { key: "delivery_way_id", label: "Waybill / Wayplan" },
              { key: "earned_at", label: "Earned At", render: (r) => dateText(r.earned_at) },
            ]}
          />
        </Card>
      </div>
    </main>
  );
}

export function CommissionCenterLivePage() {
  const state = useRows(
    async () => {
      const { data, error } = await supabase.rpc("be_commission_center", { p_limit: 500 });
      if (error) throw error;
      return data;
    },
    (d) => Array.isArray(d?.wallets) ? d.wallets : []
  );

  const s = state.data?.summary || {};
  const rules = Array.isArray(state.data?.rules) ? state.data.rules : [];

  return (
    <main style={{ minHeight: "100vh", background: C.bg, color: C.text, padding: 20 }}>
      <div style={{ display: "grid", gap: 16 }}>
        <Header tag="COMMISSION CONTROL" title="Commission Center" subtitle="Active commission rules and calculated workforce commissions." loading={state.loading} onRefresh={state.load} />
        {state.error && <div style={{ border: `1px solid ${C.red}`, color: C.red, borderRadius: 14, padding: 12 }}>{state.error}</div>}
        <SummaryCards cards={[
          { label: "Active Rules", value: s.active_rules || 0, color: C.gold },
          { label: "Wallet Records", value: s.wallet_records || 0, color: C.blue },
          { label: "Pending Commission", value: money(s.total_commission_pending), color: C.gold },
          { label: "Paid Commission", value: money(s.total_commission_paid), color: C.green },
        ]} />
        <Card>
          <h2 style={{ marginTop: 0 }}>Active Rules</h2>
          <LiveTable
            rows={rules}
            activeRow={state.activeRow}
            setActiveRow={state.setActiveRow}
            columns={[
              { key: "rule_id", label: "Rule" },
              { key: "role", label: "Role" },
              { key: "rate_type", label: "Rate Type" },
              { key: "base_rate", label: "Base Rate", align: "right", render: (r) => money(r.base_rate) },
              { key: "is_active", label: "Active", render: (r) => <Badge status={r.is_active ? "ACTIVE" : "INACTIVE"} /> },
            ]}
          />
        </Card>
        <Card>
          <h2 style={{ marginTop: 0 }}>Calculated Commissions</h2>
          <LiveTable
            rows={state.rows}
            activeRow={state.activeRow}
            setActiveRow={state.setActiveRow}
            columns={[
              { key: "wallet_status", label: "Status", render: (r) => <Badge status={r.wallet_status} /> },
              { key: "worker_code", label: "Worker" },
              { key: "worker_name", label: "Name" },
              { key: "worker_role", label: "Role" },
              { key: "earning_type", label: "Type" },
              { key: "amount", label: "Amount", align: "right", render: (r) => money(r.amount) },
              { key: "reference_no", label: "Reference" },
            ]}
          />
        </Card>
      </div>
    </main>
  );
}
