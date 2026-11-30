import ParcelPhotoGallery, { ParcelPhotoTabs } from "@/components/parcel/ParcelPhotoGallery";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { CustomerServiceWaybillDetails, CustomerServiceWaybillTable, waybillReference } from "@/customerService/CustomerServiceWaybill";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import {
  AlertTriangle,
  CheckCircle2,
  Clock3,
  Headphones,
  History,
  MessageSquarePlus,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
} from "lucide-react";
import {
  acknowledgeCustomerVoice,
  closeCustomerVoice,
  confirmCustomerVoice,
  createCustomerVoice,
  escalateCustomerVoice,
  csWaybillPageSize,
  loadCustomerServiceParcels,
  loadCustomerVoiceHistory,
  markCustomerVoiceSeen,
  reopenCustomerVoice,
  resolveCustomerVoice,
  superadminOverrideCustomerVoiceRoute,
  updateCustomerVoiceAction,
} from "@/customerService/customerVoiceApi";
import {
  customerVoiceDepartmentLabel,
  customerVoicePriorityLabel,
  customerVoiceStatusLabel,
} from "@/customerService/customerVoiceRouting";
import type {
  CustomerServiceParcelQueue,
  CustomerServiceParcelRow,
  CustomerVoiceDepartment,
  CustomerVoiceHistory,
  CustomerVoiceIssueType,
  CustomerVoicePriority,
  CustomerVoiceSourceChannel,
  CustomerVoiceWorkflowStatus,
} from "@/customerService/customerVoiceTypes";

const C = {
  bg: "#061524",
  panel: "#0b2236",
  panel2: "#0e2a42",
  border: "#1a3a5c",
  text: "#eef8ff",
  sub: "#9cc2d9",
  gold: "#f6b84b",
  green: "#34d399",
  red: "#f87171",
  blue: "#60a5fa",
  amber: "#fbbf24",
};

const ISSUE_TYPES: CustomerVoiceIssueType[] = [
  "INQUIRY","REQUEST","COMPLAINT","REDELIVERY","ADDRESS_CORRECTION",
  "LOCATION_CORRECTION","COD_ISSUE","PAYMENT_ISSUE","PARCEL_MISSING",
  "WAREHOUSE_ISSUE","RIDER_ISSUE","PICKUP_ISSUE","OTHER",
];
const CHANNELS: CustomerVoiceSourceChannel[] = ["PHONE","VIBER","MESSENGER","WALK_IN","EMAIL","OTHER"];
const PRIORITIES: CustomerVoicePriority[] = ["low","medium","high","urgent"];
const emptyWaybillFilters = { from: "", to: "", town: "", status: "" };

function myanmarDateRange(period: "today" | "this" | "last") {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Yangon", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  if (period === "today") return { from: today, to: today };
  const [year, month] = today.split("-").map(Number);
  if (period === "this") return { from: today.slice(0, 7) + "-01", to: today };
  const iso = (day: number) => new Date(Date.UTC(year, month - 1, day)).toISOString().slice(0, 10);
  return { from: new Date(Date.UTC(year, month - 2, 1)).toISOString().slice(0, 10), to: iso(0) };
}

const DEPARTMENTS: CustomerVoiceDepartment[] = ["operations","data_entry","warehouse","finance","pickup_supervisor"];

function safe(v: unknown, fallback = "-") {
  const out = String(v ?? "").trim();
  return out || fallback;
}

function money(v: unknown) {
  if (v == null || v === "") return "—";
  const n = Number(v);
  return Number.isFinite(n) ? `${n.toLocaleString()} Ks` : safe(v);
}

function dateText(v?: string | null) {
  if (!v) return "-";
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? v : d.toLocaleString("en-GB", { timeZone: "Asia/Yangon" });
}

function statusColor(status?: string | null) {
  const value = String(status || "").toUpperCase();
  if (["RESOLVED","CS_CONFIRMED","CLOSED","DELIVERED"].includes(value)) return C.green;
  if (["ESCALATED","URGENT","FAILED","EXCEPTION"].some((x) => value.includes(x))) return C.red;
  if (["ACKNOWLEDGED","IN_PROGRESS","ACTION_TAKEN","ROUTED"].includes(value)) return C.amber;
  return C.blue;
}

function ConfirmParcelRto({ wayId, onConfirmed }: { wayId: string; onConfirmed: () => Promise<void> }) {
  const [redelivery, setRedelivery] = useState(false);
  const [deliveryDate, setDeliveryDate] = useState("");
  const [redeliverySaved, setRedeliverySaved] = useState(false);
  const [confirmedWith, setConfirmedWith] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [awaitingWarehouse, setAwaitingWarehouse] = useState(false);

  async function confirm() {
    if (saving || confirmed || !confirmedWith || note.trim().length < 12 || (redelivery && !deliveryDate)) return;
    setSaving(true);
    setFeedback("");
    setRedeliverySaved(false);
    try {
      const { data, error } = await (supabase as any).rpc(redelivery ? "be_cs_confirm_redelivery_v1" : "be_cs_confirm_rto_v1", {
        p_way_id: wayId,
        p_confirmed_with: confirmedWith,
        p_confirmation_note: note.trim(),
        ...(redelivery ? {p_delivery_date: deliveryDate} : {}),
      });
      if (error) throw error;
      if (!data?.ok) throw new Error("Confirmation could not be saved.");
      if (redelivery) {
        setAwaitingWarehouse(false);
        setRedeliverySaved(true);
        return;
      }
      if (data.status === "AWAITING_WAREHOUSE_RETURN") {
        setAwaitingWarehouse(true);
        return;
      }
      setAwaitingWarehouse(false);
      setConfirmed(true);
      await onConfirmed();
    } catch (error: any) {
      setFeedback(error?.message || "RTO confirmation could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  return <form onSubmit={(event) => { event.preventDefault(); void confirm(); }}
    style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 16, padding: 14, marginTop: 14 }}>
    <h3 style={{ marginTop: 0 }}>{redelivery ? "Confirm redelivery" : "Confirm Return to Merchant (RTO) / ပစ္စည်းပြန်အပ်ရန် အတည်ပြု"}</h3>
    <label style={{display:"block",marginBottom:8}}>
      <input type="checkbox" checked={redelivery} disabled={saving || confirmed} onChange={event=>{
        setRedelivery(event.target.checked);setConfirmedWith("");setNote("");setFeedback("");setRedeliverySaved(false);
      }} /> Customer or merchant wants redelivery
    </label>
    {redelivery && <label style={{display:"block",marginBottom:8}}>Agreed delivery date
      <input required type="date" value={deliveryDate} disabled={saving} onChange={event=>setDeliveryDate(event.target.value)} style={fieldStyle}/>
    </label>}
    <p style={{ color: C.sub }}>{redelivery ? "Record who confirmed redelivery and the agreed date. Warehouse verifies custody before Dispatch can replan." : "Record the customer or merchant’s confirmation. A dispatched parcel can only be finalized after Warehouse scans the physical return."}</p>
    <label style={{ display: "block", marginBottom: 8 }}>Confirmed with
      <select required value={confirmedWith} disabled={saving || confirmed} onChange={(e) => setConfirmedWith(e.target.value)} style={fieldStyle}>
        <option value="">Choose Customer or Merchant</option>
        <option value="CUSTOMER">Customer</option>
        <option value="MERCHANT">Merchant</option>
      </select>
    </label>
    <label style={{ display: "block" }}>Confirmation details
      <textarea required minLength={12} maxLength={1000} rows={2} value={note}
        disabled={saving || confirmed} onChange={(e) => setNote(e.target.value)}
        placeholder={redelivery ? "Record who confirmed redelivery, when, and why" : "Record who confirmed the return, when, and why"} style={{ ...fieldStyle, display: "block", width: "100%" }} />
    </label>
    {redeliverySaved && <p role="status" style={{color:C.amber}}>Redelivery confirmed. Ask Warehouse to scan the physical parcel in Return Scan, then check the Wayplan queue on the agreed date.</p>}
    {!redelivery && awaitingWarehouse && <p role="status" style={{ color: C.amber }}>Cancellation recorded. Scan the physical parcel in Warehouse Return Scan, then select Confirm RTO again.</p>}
    {feedback && <p role="alert" style={{ color: C.red }}>{feedback}</p>}
    <button type="submit" disabled={saving || confirmed || !confirmedWith || note.trim().length < 12 || (redelivery && (!deliveryDate || redeliverySaved))}
      style={{ ...secondaryButton, marginTop: 10 }}>
      {confirmed ? "RTO confirmed" : saving ? "Confirming…" : redelivery ? "Confirm redelivery" : "Confirm RTO"}
    </button>
  </form>;
}

export default function CustomerServicePortalPage() {
  const { profile } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const scannedWay = searchParams.get("way")?.trim() || "";
  const queueRequest = useRef(0);
  const historyRequest = useRef(0);
  const selectedWayRef = useRef("");
  const amendmentNote = useRef<HTMLTextAreaElement>(null);
  const isSuperadmin = ["superadmin", "super_admin"].includes(
    String(profile?.role || "").trim().toLowerCase().replace(/[ _-]+/g, "_")
  );
  const canConfirmRto = ["customer_service", "cs", "support", "superadmin", "super_admin", "operation_manager", "operations_manager", "admin", "app_owner"].includes(
    String(profile?.role || "").trim().toLowerCase().replace(/[ _-]+/g, "_")
  );
  const [queue, setQueue] = useState<CustomerServiceParcelQueue>({
    ok: true,
    summary: { total_records: 0, open_voices: 0, escalated: 0, urgent: 0 },
    rows: [],
  });
  const [query, setQuery] = useState("");
  const [photoReference, setPhotoReference] = useState<string | null>(null);
  const [filters, setFilters] = useState(emptyWaybillFilters);
  const [appliedFilters, setAppliedFilters] = useState(emptyWaybillFilters);
  const [appliedSearch, setAppliedSearch] = useState("");
  const [offset, setOffset] = useState(0);
  const [ownerFilter,setOwnerFilter]=useState("");
  const [voicesOnly,setVoicesOnly]=useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [selectedParcel, setSelectedParcel] = useState<CustomerServiceParcelRow | null>(null);
  const [existingAppointment, setExistingAppointment] = useState("");
  const [rebookDate, setRebookDate] = useState("");
  const [rebookConfirmation, setRebookConfirmation] = useState("");
  const [rebookBusy, setRebookBusy] = useState(false);
  const [appointmentLoading, setAppointmentLoading] = useState(false);
  const [appointmentFeedback, setAppointmentFeedback] = useState<{ text: string; error: boolean } | null>(null);
  const selectedWay = selectedParcel?.delivery_way_id;
  const todayInMyanmar = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Yangon", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date());
  const appointmentClosed = selectedParcel && /^(DELIVERED|COMPLETED|RTO|RETURN_TO_SENDER|RETURNED_TO_SENDER|CANCELLED|CANCELED|SETTLED)$/i
    .test(String(selectedParcel.parcel_status ?? ""));
  const [history, setHistory] = useState<CustomerVoiceHistory | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [busy, setBusy] = useState(false);

  const [issueType, setIssueType] = useState<CustomerVoiceIssueType>("INQUIRY");
  const [sourceChannel, setSourceChannel] = useState<CustomerVoiceSourceChannel>("PHONE");
  const [priority, setPriority] = useState<CustomerVoicePriority>("medium");
  const [voiceText, setVoiceText] = useState("");
  const [dueAt, setDueAt] = useState("");
  const [actionNote, setActionNote] = useState("");
  const [escalationReason, setEscalationReason] = useState("");
  const [requestedDepartment, setRequestedDepartment] = useState<CustomerVoiceDepartment | "">("");
  const [overrideDepartment, setOverrideDepartment] = useState<CustomerVoiceDepartment | "">("");
  const [overrideReason, setOverrideReason] = useState("");

  async function load(search = appliedSearch, nextFilters = appliedFilters, nextOffset = offset) {
    if (nextFilters.from && nextFilters.to && nextFilters.from > nextFilters.to) {
      setError("The pickup end date must be on or after the start date.");
      return;
    }
    const request = ++queueRequest.current;
    setLoading(true);
    setError("");
    try {
      const result = await loadCustomerServiceParcels(search, { ...nextFilters, offset: nextOffset });
      if (request !== queueRequest.current) return;
      setQueue(result);
      setAppliedSearch(search);
      setAppliedFilters(nextFilters);
      setOffset(nextOffset);
    } catch (e: any) {
      if (request === queueRequest.current) setError(e?.message || "Could not load Customer Service parcel queue.");
    } finally {
      if (request === queueRequest.current) setLoading(false);
    }
  }

  async function loadHistory(row: CustomerServiceParcelRow) {
    const request = ++historyRequest.current;
    setHistoryLoading(true);
    try {
      const result = await loadCustomerVoiceHistory(row.delivery_way_id);
      if (request === historyRequest.current) setHistory(result);
    } catch (e: any) {
      if (request !== historyRequest.current) return;
      setError(e?.message || "Could not load Customer Voice history.");
      setHistory(null);
    } finally {
      if (request === historyRequest.current) setHistoryLoading(false);
    }
  }

  useEffect(() => { void load(""); }, []);

  useEffect(() => {
    if (!scannedWay) return;
    let active = true;
    if (scannedWay.length > 128) {
      setError("This waybill link is invalid.");
      return;
    }
    void loadCustomerServiceParcels("", { way: scannedWay }).then((result) => {
      if (!active) return;
      const row = result.rows[0];
      if (row && (result.summary.total_records === 1 || row.delivery_way_id.toUpperCase() === scannedWay.toUpperCase())) {
        void openParcel(row);
      } else {
        setError("No single authorized parcel matched this waybill.");
      }
    }).catch((error: any) => {
      if (active) setError(error?.message || "Could not load the scanned waybill.");
    });
    return () => { active = false; };
  }, [scannedWay]);

  useEffect(() => {
    if (!selectedWay) return;
    let current = true;
    setExistingAppointment("");
    setRebookDate("");
    setRebookConfirmation("");
    setAppointmentFeedback(null);
    setAppointmentLoading(true);
    void supabase.from("be_delivery_reschedules_v71")
      .select("requested_delivery_date").eq("delivery_way_id", selectedWay)
      .eq("status", "ACTIVE").maybeSingle()
      .then(({ data, error }) => {
        if (!current) return;
        setAppointmentLoading(false);
        if (error) {
          setAppointmentFeedback({ error: true, text: "Could not load the current appointment. " + error.message });
        } else if (data?.requested_delivery_date) {
          setExistingAppointment(data.requested_delivery_date);
          setRebookDate(data.requested_delivery_date >= todayInMyanmar ? data.requested_delivery_date : "");
        }
      });
    return () => { current = false; };
  }, [selectedWay, todayInMyanmar]);

  async function openParcel(row: CustomerServiceParcelRow) {
    selectedWayRef.current = row.delivery_way_id;
    setSelectedParcel(row);
    setHistory(null);
    setVoiceText("");
    setIssueType("INQUIRY");
    setDueAt("");
    setNotice("");
    setActionNote("");
    setEscalationReason("");
    setOverrideReason("");
    await loadHistory(row);
  }

  function closeParcel() {
    if (rebookBusy || busy) return;
    selectedWayRef.current = "";
    historyRequest.current++;
    setSelectedParcel(null);
    if (scannedWay) setSearchParams({}, { replace: true });
  }

  async function refreshSelected() {
    if (!selectedParcel) return;
    const wayId = selectedParcel.delivery_way_id;
    await Promise.all([
      load(),
      loadHistory(selectedParcel),
      loadCustomerServiceParcels("", { way: wayId }).then(({ rows }) => {
        if (selectedWayRef.current === wayId && rows[0]) setSelectedParcel(rows[0]);
      }).catch(() => {
        if (selectedWayRef.current === wayId) setError("Could not refresh the parcel details.");
      }),
    ]);
  }

  function submitSearch() {
    const lookup = query.trim();
    if (lookup.startsWith(window.location.origin + "/cs-portal?")) {
      const way = new URL(lookup).searchParams.get("way")?.trim();
      if (way) {
        setSearchParams({ way });
        return;
      }
    }
    void load(lookup, filters, 0);
  }

  function setDatePreset(period: "today" | "this" | "last" | "all") {
    const dateRange = period === "all" ? { from: "", to: "" } : myanmarDateRange(period);
    const next = { ...filters, ...dateRange };
    setFilters(next);
    void load(query, next, 0);
  }

  const activeVoice = history?.voices?.[0] || null;
  const actionHistory = useMemo(() => {
    const actions = (history?.voices || []).flatMap((voice) =>
      (voice.actions || []).map((action) => ({ ...action, voiceId: voice.id }))
    );
    return actions.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  }, [history]);

  async function submitCustomerVoice() {
    if (!selectedParcel || !voiceText.trim()) {
      setError("Enter the customer voice / instruction before submitting.");
      return;
    }
    setBusy(true); setError(""); setNotice("");
    try {
      const idempotencyKey = typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `${selectedParcel.delivery_way_id}-${Date.now()}`;
      const result = await createCustomerVoice({
        deliveryWayId: selectedParcel.delivery_way_id,
        pickupId: selectedParcel.pickup_id,
        customerName: selectedParcel.recipient_name,
        customerPhone: selectedParcel.recipient_phone,
        sourceChannel,
        issueType,
        priority,
        customerVoiceText: voiceText.trim(),
        dueAt: dueAt ? new Date(dueAt).toISOString() : null,
        idempotencyKey,
      });
      setVoiceText(""); setDueAt("");
      setNotice(`Customer Voice saved and automatically routed to ${customerVoiceDepartmentLabel(result.route)}.`);
      await refreshSelected();
    } catch (e: any) {
      setError(e?.message || "Could not create Customer Voice.");
    } finally { setBusy(false); }
  }

  async function runTransition(label: string, fn: () => Promise<unknown>) {
    setBusy(true); setError(""); setNotice("");
    try {
      await fn();
      setActionNote("");
      setNotice(`${label} completed.`);
      await refreshSelected();
    } catch (e: any) {
      setError(e?.message || `${label} failed.`);
    } finally { setBusy(false); }
  }

  async function escalate() {
    if (!activeVoice || !escalationReason.trim()) { setError("Enter an escalation reason."); return; }
    await runTransition("Escalation", () => escalateCustomerVoice(activeVoice.id, escalationReason.trim(), requestedDepartment || null));
    setEscalationReason("");
  }

  async function overrideRoute() {
    if (!isSuperadmin || !activeVoice || !overrideDepartment ||
        overrideDepartment === activeVoice.current_department || !overrideReason.trim()) return;
    await runTransition("Superadmin Override", async () => {
      await superadminOverrideCustomerVoiceRoute(activeVoice.id, overrideDepartment, overrideReason.trim());
      setOverrideReason("");
      setOverrideDepartment("");
    });
  }

  async function saveCustomerAppointment() {
    if (!selectedWay || rebookBusy || appointmentLoading || appointmentClosed) return;
    if (!rebookDate || rebookDate < todayInMyanmar || rebookConfirmation.trim().length < 12) {
      setAppointmentFeedback({ error: true, text: "Choose today or a later date and record the customer's confirmation (12+ characters)." });
      return;
    }
    setRebookBusy(true);
    setAppointmentFeedback(null);
    try {
      const { data, error } = await supabase.rpc("be_cs_change_delivery_appointment_v218", {
        p_way_id: selectedWay,
        p_new_delivery_date: rebookDate,
        p_customer_confirmation: rebookConfirmation.trim(),
      });
      if (error || data?.ok !== true || !data.requested_delivery_date) {
        throw new Error(error?.message || "The appointment was not saved.");
      }
      setExistingAppointment(data.requested_delivery_date);
      setRebookDate(data.requested_delivery_date);
      setRebookConfirmation("");
      setAppointmentFeedback({ error: false, text: `Customer-confirmed appointment saved for ${data.requested_delivery_date} (Myanmar time).` });
      await refreshSelected();
    } catch (error) {
      setAppointmentFeedback({ error: true, text: error instanceof Error ? error.message : "The appointment could not be saved." });
    } finally {
      setRebookBusy(false);
    }
  }

  const s = queue.summary;
  const ownerOptions = useMemo(() => Array.from(new Set(queue.rows.map(row => safe(row.current_owner_department, "unassigned")))).sort(), [queue.rows]);
  const visibleRows = useMemo(() => queue.rows.filter(row =>
    (!ownerFilter || safe(row.current_owner_department, "unassigned") === ownerFilter)
      && (!voicesOnly || Number(row.open_voice_count || 0) > 0),
  ), [queue.rows, ownerFilter, voicesOnly]);

  return (
    <main data-be-page="cs-portal-v41" style={{ minHeight: "100vh", background: C.bg, color: C.text, padding: 20, overflow: "auto" }}>
      <ParcelPhotoTabs label="Parcel Support" viewingPhotos={photoReference !== null} onChange={open => setPhotoReference(open ? "" : null)} />
      {photoReference !== null ? <ParcelPhotoGallery key={photoReference} initialReference={photoReference} /> : <>
      <section style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 20, padding: 18, marginBottom: 16 }}>
        <div style={{ color: C.gold, fontWeight: 900, letterSpacing: "0.2em", fontSize: 12 }}>CUSTOMER SERVICE • PARCEL SUPPORT</div>
        <h1 style={{ display: "flex", gap: 10, alignItems: "center", margin: "8px 0" }}><Headphones size={22}/> Customer Service Portal</h1>
        <p style={{ color: C.sub, margin: 0 }}>Live parcel lifecycle, customer voices, automatic routing, acknowledgement and resolution tracking.</p>
        <div style={{ display: "flex", gap: 10, marginTop: 14, flexWrap: "wrap" }}>
          <button onClick={() => void load()} disabled={loading} style={{ background: C.gold, border: 0, borderRadius: 12, padding: "10px 14px", fontWeight: 900, cursor: "pointer" }}><RefreshCw size={15}/> {loading ? "Loading..." : "Refresh"}</button>
          <div style={{ position: "relative", flex: 1, minWidth: 260 }}>
            <Search size={16} style={{ position: "absolute", left: 12, top: 12, color: C.sub }}/>
            <input value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") submitSearch(); }} placeholder="Search Way ID, pickup, merchant, recipient, phone, township, rider…" style={{ width: "100%", padding: "11px 12px 11px 36px", borderRadius: 12, border: `1px solid ${C.border}`, background: C.bg, color: C.text }}/>
          </div>
          <button onClick={submitSearch} disabled={loading} style={{ border: `1px solid ${C.border}`, background: C.panel2, color: C.text, borderRadius: 12, padding: "10px 16px", cursor: "pointer" }}>Search</button>
        </div>
      </section>

      {error && <div style={{ color: C.red, border: `1px solid ${C.red}`, borderRadius: 12, padding: 12, marginBottom: 12 }}>{error}</div>}
      {notice && <div style={{ color: C.green, border: `1px solid ${C.green}`, borderRadius: 12, padding: 12, marginBottom: 12 }}>{notice}</div>}

      <section style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(160px,1fr))", gap: 12, marginBottom: 16 }}>
        {[["Matched waybills",s.total_records],["Open voices on page",s.open_voices],["Escalated on page",s.escalated],["Urgent on page",s.urgent]].map(([label,value]) => (
          <div key={String(label)} style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 16, padding: 14 }}><div style={{ color: C.sub, fontSize: 12 }}>{label}</div><strong style={{ color: C.gold, fontSize: 22 }}>{value}</strong></div>
        ))}
      </section>

      <section aria-label="Customer Service queue filters" className="mb-4 space-y-3 rounded-2xl border border-[#28465e] bg-[#0b2236] p-3">
        <div className="flex flex-wrap items-end gap-2">
          <div className="flex flex-wrap gap-1" aria-label="Pickup date presets">
            {([["today", "Today"], ["this", "This month"], ["last", "Last month"], ["all", "All dates"]] as const).map(([period, label]) =>
              <button key={period} type="button" disabled={loading} style={secondaryButton} onClick={() => setDatePreset(period)}>{label}</button>)}
          </div>
          <label className="text-xs text-slate-300">Pickup from<input type="date" className="block" style={fieldStyle} value={filters.from} onChange={event => setFilters({ ...filters, from: event.target.value })}/></label>
          <label className="text-xs text-slate-300">Pickup through<input type="date" className="block" style={fieldStyle} value={filters.to} onChange={event => setFilters({ ...filters, to: event.target.value })}/></label>
          <button type="button" style={secondaryButton} disabled={loading} onClick={() => void load(query, filters, 0)}>Apply dates</button>
          <button type="button" style={secondaryButton} disabled={loading} onClick={() => {
            setFilters(emptyWaybillFilters); setQuery(""); setOwnerFilter(""); setVoicesOnly(false);
            void load("", emptyWaybillFilters, 0);
          }}>Clear filters</button>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <select aria-label="Filter parcel status" value={filters.status} style={fieldStyle} onChange={event => {
            const next = { ...filters, status: event.target.value };
            setFilters(next); void load(query, next, 0);
          }}><option value="">All statuses</option>{queue.statuses?.map(value => <option key={value}>{value}</option>)}</select>
          <select aria-label="Filter township" value={filters.town} style={fieldStyle} onChange={event => {
            const next = { ...filters, town: event.target.value };
            setFilters(next); void load(query, next, 0);
          }}><option value="">All townships</option>{queue.townships?.map(value => <option key={value}>{value}</option>)}</select>
          <select aria-label="Filter current owner on this page" value={ownerFilter} style={fieldStyle} onChange={event => setOwnerFilter(event.target.value)}>
            <option value="">All owners on page</option>{ownerOptions.map(value => <option key={value} value={value}>{customerVoiceDepartmentLabel(value)}</option>)}
          </select>
          <label className="flex items-center gap-2 text-sm text-slate-200"><input aria-label="Show only parcels with open voices on this page" type="checkbox" checked={voicesOnly} onChange={event => setVoicesOnly(event.target.checked)}/>Open voices on page</label>
        </div>
      </section>
      <section className="max-h-[70vh] overflow-auto rounded-2xl border border-[#28465e] bg-[#0b2236]" aria-label="Customer Service waybills" tabIndex={0}>
        <CustomerServiceWaybillTable rows={visibleRows} onOpen={row => void openParcel(row)} />
        {!loading && !visibleRows.length && <p className="p-6 text-center text-slate-300">No matching parcels on this page.</p>}
      </section>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm text-slate-300">
        <span aria-live="polite">{loading ? "Loading waybills…" : `${s.total_records.toLocaleString()} matched · ${visibleRows.length} shown on page ${Math.floor(offset / csWaybillPageSize) + 1}`}</span>
        <div className="flex gap-2">
          <button type="button" style={secondaryButton} disabled={loading || offset === 0} onClick={() => void load(appliedSearch, appliedFilters, offset - csWaybillPageSize)}>Previous</button>
          <button type="button" style={secondaryButton} disabled={loading || offset + csWaybillPageSize >= s.total_records} onClick={() => void load(appliedSearch, appliedFilters, offset + csWaybillPageSize)}>Next</button>
        </div>
      </div>

      {selectedParcel && (
        <Dialog open onOpenChange={open => { if (!open) closeParcel(); }}>
          <DialogContent className="cs-waybill-dialog" aria-describedby={undefined}>
            <DialogTitle className="pr-8 text-2xl font-black [overflow-wrap:anywhere]">Waybill details · {waybillReference(selectedParcel)}</DialogTitle>
            <CustomerServiceWaybillDetails key={selectedParcel.delivery_way_id} row={selectedParcel} onAmend={() => {
              setIssueType("ADDRESS_CORRECTION");
              amendmentNote.current?.focus();
            }}/>
            {selectedWay && <button type="button" style={secondaryButton} onClick={() => {
              closeParcel();
              setPhotoReference(selectedWay);
            }}>View parcel photos</button>}
            {error && <p role="alert" className="text-sm text-red-200">{error}</p>}
            {notice && <p role="status" className="text-sm text-emerald-200">{notice}</p>}

            {canConfirmRto && !appointmentClosed && selectedWay && <ConfirmParcelRto
              key={selectedWay} wayId={selectedWay}
              onConfirmed={async () => {
                setNotice(`RTO confirmed for ${selectedWay}. Warehouse can manage the handover in Merchant Returns.`);
                await refreshSelected();
              }}
            />}

            {!appointmentClosed && (
              <form onSubmit={event => { event.preventDefault(); void saveCustomerAppointment(); }}
                style={{ background:C.panel, border:`1px solid ${C.gold}`, borderRadius:16, padding:14, marginTop:14 }}>
                <h3 style={{marginTop:0}}>Delivery appointment / ပို့ဆောင်ရက်ချိန်း</h3>
                <p style={{color:C.sub}}>
                  {appointmentLoading ? "Loading the current appointment…" : existingAppointment
                    ? `Current appointment is ${existingAppointment} (Myanmar time).`
                    : "Set the delivery date agreed with the customer."}
                  {" "}Physical Warehouse Return Scan is still mandatory for parcels coming back from the field.
                </p>
                <label style={{display:"block",marginBottom:8}}>Customer-confirmed delivery date
                  <input type="date" required value={rebookDate} min={todayInMyanmar}
                    disabled={appointmentLoading || rebookBusy} onChange={e=>setRebookDate(e.target.value)}
                    style={{display:"block",padding:10,background:C.bg,color:C.text,border:`1px solid ${C.border}`,borderRadius:8}}/>
                </label>
                <label style={{display:"block"}}>Customer confirmation / Customer အတည်ပြုချက်
                  <textarea value={rebookConfirmation} required minLength={12} maxLength={1000} rows={2} disabled={appointmentLoading || rebookBusy}
                    onChange={e=>setRebookConfirmation(e.target.value)} placeholder="Record who confirmed the date and when"
                    style={{display:"block",width:"100%",padding:10,background:C.bg,color:C.text,border:`1px solid ${C.border}`,borderRadius:8}}/>
                </label>
                {appointmentFeedback && <p role={appointmentFeedback.error ? "alert" : "status"}
                  style={{color:appointmentFeedback.error ? C.red : C.green}}>{appointmentFeedback.text}</p>}
                <button type="submit" disabled={appointmentLoading || rebookBusy || !rebookDate || rebookDate===existingAppointment || rebookConfirmation.trim().length < 12}
                  style={{marginTop:10,padding:"10px 15px",background:C.gold,color:C.bg,border:0,borderRadius:9,fontWeight:800}}>
                  {rebookBusy ? "Saving…" : existingAppointment ? "Save revised date" : "Create appointment"}
                </button>
              </form>
            )}

            <section style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 16, padding: 14, marginTop: 14 }}>
              <h3 style={{ marginTop: 0 }}>Parcel handling</h3>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,180px),1fr))", gap: 10, color: C.sub }}>
                <div><strong style={{ color: C.text }}>Delivery</strong><br/>{safe(selectedParcel.parcel_status)}<br/>{safe(selectedParcel.operation_status)}</div>
                <div><strong style={{ color: C.text }}>Rider</strong><br/>{safe(selectedParcel.assigned_rider_code)} / {safe(selectedParcel.assigned_rider_name)}<br/>{safe(selectedParcel.vehicle_plate)}</div>
                <div><strong style={{ color: C.text }}>Finance / COD</strong><br/>{safe(selectedParcel.finance_status)}<br/>{money(selectedParcel.cod_amount)}</div>
                <div><strong style={{ color: C.text }}>Current Owner</strong><br/>{customerVoiceDepartmentLabel(selectedParcel.current_owner_department)}<br/>Open Voices: {selectedParcel.open_voice_count || 0}</div>
              </div>
            </section>

            <section style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 16, padding: 14, marginTop: 14 }}>
              <h3 style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 0 }}><History size={17}/> Status Timeline</h3>
              <div style={{ display: "grid", gap: 8 }}>
                <div style={{ background: C.panel2, borderRadius: 10, padding: 10 }}><strong>Parcel</strong> — {safe(selectedParcel.parcel_status)} <span style={{ color: C.sub }}>{dateText(selectedParcel.updated_at)}</span></div>
                <div style={{ background: C.panel2, borderRadius: 10, padding: 10 }}><strong>Warehouse</strong> — {safe(selectedParcel.latest_warehouse_event || selectedParcel.warehouse_status)} <span style={{ color: C.sub }}>{dateText(selectedParcel.latest_warehouse_event_at)}</span><div style={{ color: C.sub }}>{safe(selectedParcel.latest_warehouse_note)}</div></div>
                <div style={{ background: C.panel2, borderRadius: 10, padding: 10 }}><strong>Operations</strong> — {safe(selectedParcel.latest_operation_event || selectedParcel.operation_status)} <span style={{ color: C.sub }}>{dateText(selectedParcel.latest_operation_event_at)}</span><div style={{ color: C.sub }}>{safe(selectedParcel.latest_operation_note)}</div></div>
                <div style={{ background: C.panel2, borderRadius: 10, padding: 10 }}><strong>Waybill Event</strong> — {safe(selectedParcel.latest_status_event_name || selectedParcel.latest_status_event_code)} <span style={{ color: C.sub }}>{dateText(selectedParcel.latest_status_event_at)}</span></div>
              </div>
            </section>

            <section style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 16, padding: 14, marginTop: 14 }}>
              <h3 style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 0 }}><MessageSquarePlus size={17}/> Add Customer Voice</h3>
              <div className="cs-waybill-detail-fields">
                <select value={issueType} onChange={(e) => setIssueType(e.target.value as CustomerVoiceIssueType)} style={fieldStyle}>{ISSUE_TYPES.map((x) => <option key={x}>{x}</option>)}</select>
                <select value={sourceChannel} onChange={(e) => setSourceChannel(e.target.value as CustomerVoiceSourceChannel)} style={fieldStyle}>{CHANNELS.map((x) => <option key={x}>{x}</option>)}</select>
                <select value={priority} onChange={(e) => setPriority(e.target.value as CustomerVoicePriority)} style={fieldStyle}>{PRIORITIES.map((x) => <option key={x}>{x}</option>)}</select>
                <input type="datetime-local" value={dueAt} onChange={(e) => setDueAt(e.target.value)} style={fieldStyle}/>
              </div>
              <textarea ref={amendmentNote} aria-label="Customer Voice or amendment details" rows={4} value={voiceText} onChange={(e) => setVoiceText(e.target.value)} placeholder="Customer complaint, request, address correction, redelivery instruction, COD concern..." style={{ ...fieldStyle, width: "100%", marginTop: 8, resize: "vertical" }}/>
              <button disabled={busy || !voiceText.trim()} onClick={() => void submitCustomerVoice()} style={primaryButton}><Send size={15}/> Save & Auto-route</button>
            </section>

            <section style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 16, padding: 14, marginTop: 14 }}>
              <h3 style={{ marginTop: 0 }}>Customer Voices</h3>
              {historyLoading && <div style={{ color: C.sub }}>Loading Customer Voice history...</div>}
              {!historyLoading && (history?.voices || []).length === 0 && <div style={{ color: C.sub }}>No Customer Voice has been recorded for this parcel.</div>}
              <div style={{ display: "grid", gap: 10 }}>{(history?.voices || []).map((voice) => (
                <div key={voice.id} style={{ background: C.panel2, border: `1px solid ${C.border}`, borderRadius: 12, padding: 12 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}><strong>{voice.issue_type}</strong><span style={{ color: statusColor(voice.workflow_status), fontWeight: 900 }}>{customerVoiceStatusLabel(voice.workflow_status)}</span></div>
                  <div style={{ marginTop: 6 }}>{voice.customer_voice_text}</div>
                  <div style={{ color: C.sub, fontSize: 12, marginTop: 8 }}>{dateText(voice.created_at)} • {voice.source_channel} • {customerVoicePriorityLabel(voice.priority)} • Current Owner: {customerVoiceDepartmentLabel(voice.current_department)}</div>
                </div>
              ))}</div>
            </section>

            <section style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 16, padding: 14, marginTop: 14 }}>
              <h3 style={{ marginTop: 0 }}>Internal Action History</h3>
              <div style={{ display: "grid", gap: 8 }}>{actionHistory.map((action) => (
                <div key={`${action.voiceId}-${action.id}`} style={{ borderLeft: `3px solid ${statusColor(action.resulting_status)}`, background: C.panel2, borderRadius: 8, padding: 10 }}><strong>{action.action_type}</strong> <span style={{ color: C.sub }}>{dateText(action.created_at)}</span><div>{safe(action.action_note)}</div><div style={{ color: C.sub, fontSize: 12 }}>{customerVoiceDepartmentLabel(action.department)} • {safe(action.actor_role)}</div></div>
              ))}</div>
            </section>

            {activeVoice && <>
              <section style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 16, padding: 14, marginTop: 14 }}>
                <h3 style={{ marginTop: 0 }}>Formal Process Actions</h3>
                <textarea rows={2} value={actionNote} onChange={(e) => setActionNote(e.target.value)} placeholder="Action / resolution note" style={{ ...fieldStyle, width: "100%", resize: "vertical" }}/>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
                  <button disabled={busy} onClick={() => void runTransition("Seen", () => markCustomerVoiceSeen(activeVoice.id))} style={secondaryButton}>Seen</button>
                  <button disabled={busy} onClick={() => void runTransition("Acknowledgement", () => acknowledgeCustomerVoice(activeVoice.id, actionNote || undefined))} style={secondaryButton}>Acknowledge</button>
                  <button disabled={busy || !actionNote.trim()} onClick={() => void runTransition("In Progress", () => updateCustomerVoiceAction(activeVoice.id, actionNote.trim(), "IN_PROGRESS"))} style={secondaryButton}>In Progress</button>
                  <button disabled={busy || !actionNote.trim()} onClick={() => void runTransition("Action Taken", () => updateCustomerVoiceAction(activeVoice.id, actionNote.trim(), "ACTION_TAKEN"))} style={secondaryButton}>Action Taken</button>
                  <button disabled={busy || !actionNote.trim()} onClick={() => void runTransition("Resolution", () => resolveCustomerVoice(activeVoice.id, actionNote.trim()))} style={secondaryButton}>Resolve</button>
                  <button disabled={busy} onClick={() => void runTransition("CS Confirmation", () => confirmCustomerVoice(activeVoice.id, actionNote || undefined))} style={secondaryButton}>CS Confirm</button>
                  <button disabled={busy} onClick={() => void runTransition("Closure", () => closeCustomerVoice(activeVoice.id, actionNote || undefined))} style={secondaryButton}>Close</button>
                  <button disabled={busy || !actionNote.trim()} onClick={() => void runTransition("Reopen", () => reopenCustomerVoice(activeVoice.id, actionNote.trim()))} style={secondaryButton}>Reopen</button>
                </div>
              </section>

              <section style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 16, padding: 14, marginTop: 14 }}>
                <h3 style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 0 }}><AlertTriangle size={17}/> Escalate</h3>
                <p style={{ color: C.sub }}>Escalation requests a routing review but does not change the current department.</p>
                <div className="cs-waybill-detail-fields"><input value={escalationReason} onChange={(e) => setEscalationReason(e.target.value)} placeholder="Reason for escalation" style={fieldStyle}/><select value={requestedDepartment} onChange={(e) => setRequestedDepartment(e.target.value as CustomerVoiceDepartment | "")} style={fieldStyle}><option value="">No department requested</option>{DEPARTMENTS.map((d) => <option key={d} value={d}>{customerVoiceDepartmentLabel(d)}</option>)}</select></div>
                <button disabled={busy || !escalationReason.trim()} onClick={() => void escalate()} style={{ ...secondaryButton, marginTop: 8, borderColor: C.amber, color: C.amber }}>Escalate for Review</button>
              </section>

              {isSuperadmin && <section style={{ background: "rgba(248,113,113,.07)", border: `1px solid ${C.red}`, borderRadius: 16, padding: 14, marginTop: 14 }}>
                <h3 style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 0, color: C.red }}><ShieldAlert size={17}/> Superadmin Override</h3>
                <p style={{ color: C.sub }}>Use this when a Customer Voice case reached the wrong department. Choose the department that should handle the case and record why. The new department is notified and the change is saved to action history.</p>
                <div className="cs-waybill-detail-fields"><select aria-label="New department" value={overrideDepartment === activeVoice.current_department ? "" : overrideDepartment} onChange={(e) => setOverrideDepartment(e.target.value as CustomerVoiceDepartment | "")} style={fieldStyle}><option value="">Choose a new department</option>{DEPARTMENTS.filter((d) => d !== activeVoice.current_department).map((d) => <option key={d} value={d}>{customerVoiceDepartmentLabel(d)}</option>)}</select><input value={overrideReason} onChange={(e) => setOverrideReason(e.target.value)} placeholder="Mandatory override reason" style={fieldStyle}/></div>
                <button disabled={busy || !overrideDepartment || overrideDepartment === activeVoice.current_department || !overrideReason.trim()} onClick={() => void overrideRoute()} style={{ ...secondaryButton, marginTop: 8, borderColor: C.red, color: C.red }}>Apply Superadmin Override</button>
              </section>}
            </>}
            <div className="flex justify-end"><button type="button" style={secondaryButton} onClick={closeParcel}>Close</button></div>
          </DialogContent>
        </Dialog>
      )}
      </>}
    </main>
  );
}

const fieldStyle: React.CSSProperties = { background: C.bg, color: C.text, border: `1px solid ${C.border}`, borderRadius: 9, padding: "9px 10px" };
const primaryButton: React.CSSProperties = { marginTop: 8, display: "inline-flex", alignItems: "center", gap: 7, background: C.gold, color: C.bg, border: 0, borderRadius: 10, padding: "10px 14px", fontWeight: 900, cursor: "pointer" };
const secondaryButton: React.CSSProperties = { display: "inline-flex", alignItems: "center", gap: 7, background: "transparent", color: C.blue, border: `1px solid ${C.blue}`, borderRadius: 9, padding: "8px 10px", fontWeight: 800, cursor: "pointer" };
