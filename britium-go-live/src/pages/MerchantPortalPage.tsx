import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Barcode, Bell, Calculator, Camera, CircleHelp, Download, LayoutDashboard, LayoutGrid, LogOut, MapPin, Package, RefreshCw, Search, Truck, Upload, Wallet } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { QRCodeSVG } from "qrcode.react";
import { MerchantShipmentHistory, MerchantStatementHistory, MerchantStatus } from "./MerchantReports";
import { merchantReport } from "./merchantReportApi";
import { MerchantDailyActivities, MerchantOperationNotifications } from "./DailyMerchantParcelActivity";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { merchantLabel } from "./merchantPortalLanguage";
import "./merchantPortal.css";
import { calculateParcelVolume, resolveMerchantQuoteTownship } from "./merchantRateCalculator";
import { MerchantPendingSettlement } from "@/components/MerchantFinanceWorkspace";
import { loadMerchantDashboard, loadMerchantJourney, type MerchantDashboard, type ParcelMilestone } from "@/lib/merchantFinanceWorkspace";
import ParcelPhotoGallery from "@/components/parcel/ParcelPhotoGallery";
import { ProfilePanel, ProfilePortrait } from "@/components/hr/PersonnelProfileCard";
import SettlementReceiptLink from "@/components/SettlementReceiptLink";

const tabs = [
  { key: "overview", title: "Overview", icon: LayoutDashboard },
  { key: "pickups", title: "Pickups", icon: Truck },
  { key: "shipments", title: "Shipments", icon: Package },
  { key: "operations-notifications", title: "Operations notifications", icon: Bell },
  { key: "daily-activity", title: "Daily parcel activity", icon: Package },
  { key: "photos", title: "Parcel Photos", icon: Camera },
  { key: "tracking", title: "Tracking & waybills", icon: Barcode },
  { key: "pending", title: "Pending settlements", icon: Wallet },
  { key: "statements", title: "COD & statements", icon: Wallet },
  { key: "rates", title: "Rate calculator", icon: Calculator },
  { key: "support", title: "Support", icon: CircleHelp },
  { key: "profile", title: "Profile", icon: LayoutDashboard },
] as const;

type Tab = typeof tabs[number]["key"];
type RecordRow = Record<string, string | number | boolean | null | undefined>;
type ShipmentDraft = Pick<Record<string, string>, typeof shipmentFields[number][0]>;
type Snapshot = {
  merchant_code: string;
  merchant_name: string;
  account_name?: string;
  pickups: RecordRow[];
  shipments: RecordRow[];
  settlements: RecordRow[];
  payments: RecordRow[];
  wallet: RecordRow;
  tickets: RecordRow[];
};
type Tracking = { shipment: RecordRow | null; events: RecordRow[]; pricing?: RecordRow | null; journey?: ParcelMilestone[]; journeyError?: boolean };
type Quote = { available: boolean; fee?: number; provider?: string; township?: string };

const panel = "merchant-panel";
const button = "merchant-button";
const primary = "merchant-button merchant-primary";
const input = "merchant-field";
const cbmFormat = new Intl.NumberFormat("en-MM", { maximumFractionDigits: 6 });
const formatCbm = (value: number) => value < 0.000001 ? "< 0.000001" : cbmFormat.format(value);
const money = (value: unknown) => value == null || value === "" || !Number.isFinite(Number(value)) ? "—" : Number(value).toLocaleString("en-MM") + " MMK";
const date = (value: unknown) => value ? new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "Asia/Yangon" }).format(new Date(String(value))) : "—";
const dateTime = (value: unknown) => value ? new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Yangon" }).format(new Date(String(value))) : "—";
const statusText = (value: unknown) => value ? String(value).replaceAll("_", " ").toLowerCase().replace(/^./, letter => letter.toUpperCase()) : "—";
const businessDateFormat = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Yangon" });
const today = () => businessDateFormat.format(new Date());
const errorMessage = (error: unknown) => error instanceof Error ? error.message : "Britium could not complete the request. Try again.";

const shipmentFields = [
  ["recipient_name", "Recipient name", "text", 150],
  ["recipient_phone", "Recipient phone", "tel", 30],
  ["township", "Destination township", "text", 100],
  ["delivery_address", "Delivery address", "text", 500],
  ["weight_kg", "Weight (kg)", "number", undefined],
  ["cod_amount", "Exact amount to collect (MMK)", "number", undefined],
] as const;
const shipmentsPerPage = 10;
const blankShipment = (): ShipmentDraft => ({
  recipient_name: "", recipient_phone: "", township: "", delivery_address: "", weight_kg: "", cod_amount: "",
});

function invalidShipmentField(row: ShipmentDraft): string | null {
  const inRange = (value: string, min: number, max: number) => {
    const length = Array.from(value.trim()).length;
    return length >= min && length <= max;
  };
  if (!inRange(row.recipient_name, 2, 150)) return "Recipient name";
  if (!inRange(row.recipient_phone.replace(/[^0-9၀-၉]/g, ""), 7, 15)) return "Recipient phone";
  if (!inRange(row.township, 2, 100)) return "Destination township";
  if (!inRange(row.delivery_address, 5, 500)) return "Delivery address";
  if (!/^[0-9]{1,3}(\.[0-9]{1,3})?$/.test(row.weight_kg.trim()) || Number(row.weight_kg) <= 0) return "Weight (kg)";
  if (!/^[0-9]{1,9}$/.test(row.cod_amount.trim())) return "Exact amount to collect (MMK)";
  return null;
}

async function merchantCall<T>(action: string, payload: object = {}, signal?: AbortSignal): Promise<T> {
  let query = supabase.rpc("be_merchant_portal_workflow", { p_action: action, p_payload: payload });
  if (signal) query = query.abortSignal(signal);
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return data as T;
}

function shipmentStatus(row: RecordRow) {
  if (row.last_return_scanned_at) return "Returned";
  if (row.provider_outcome) return statusText(row.provider_outcome);
  if (row.delivered_at) return "Delivered";
  const states = [row.rider_status, row.dispatch_status, row.warehouse_status, row.status];
  const current = states.find(value => value && !/^(pending|not_assigned|waiting)/i.test(String(value)));
  return statusText(current || states.find(Boolean));
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="grid gap-1.5 text-sm font-semibold merchant-muted">{label}{children}</label>;
}

type Column = { title: string; value: (row: RecordRow) => ReactNode };
const column = (title: string, key: string, format: (v: unknown) => ReactNode = value => String(value ?? "—")): Column =>
  ({ title, value: row => format(row[key]) });

function Records({ columns, rows, empty }: { columns: Column[]; rows: RecordRow[]; empty: string }) {
  const { lang } = useLanguage();
  if (!rows.length) return <p className="rounded-lg merchant-inset px-4 py-6 text-sm merchant-muted">{empty}</p>;
  return <><div className="merchant-mobile-records">{rows.map((row,index) => <article className="merchant-record-card" key={String(row.id || row.delivery_way_id || row.pickup_id || row.ticket_id || index)}>
    <dl className="merchant-record-dl">{columns.map(c => <div key={c.title}><dt>{merchantLabel(c.title,lang)}</dt><dd>{c.title === "Status" ? <MerchantStatus value={String(c.value(row))} label={v => merchantLabel(v, lang)} /> : c.value(row)}</dd></div>)}</dl>
  </article>)}</div><div className="merchant-table-wrap merchant-desktop-records" tabIndex={0} aria-label={merchantLabel("Scrollable records table", lang)}>
    <table className="merchant-table">
      <thead><tr>{columns.map(c => <th key={c.title} scope="col" >{merchantLabel(c.title, lang)}</th>)}</tr></thead>
      <tbody >{rows.map((row, index) =>
        <tr key={String(row.id || row.delivery_way_id || row.pickup_id || row.ticket_id || index)}>
          {columns.map(c => <td key={c.title} >{c.title === "Status" ? <MerchantStatus value={String(c.value(row))} label={value => merchantLabel(value, lang)} /> : c.value(row)}</td>)}
        </tr>)}</tbody>
    </table>
  </div></>;
}

const paymentColumns = [column("Date", "confirmed_at", date), column("Reference", "payment_reference"),
  column("Method", "payment_method", statusText), column("Amount", "amount", money),
  { title: "Receipt", value: (row: RecordRow) => <span className="font-semibold"><SettlementReceiptLink url={String(row.evidence_url || "")} /></span> }];
const ticketColumns = [column("Subject", "subject"), column("Details", "description"), column("Status", "status", statusText), column("Created", "created_at", date)];

async function exportStatement(snapshot: Snapshot) {
  const xlsx = await import("xlsx");
  const workbook = xlsx.utils.book_new();
  xlsx.utils.book_append_sheet(workbook, xlsx.utils.aoa_to_sheet([
    ["Batch", "Status", "Payable (MMK)", "Paid (MMK)", "Outstanding (MMK)"],
    ...snapshot.settlements.map(row => [row.batch_number, row.status, row.batch_net_payable, row.paid_amount, row.outstanding_amount]),
  ]), "Settlement batches");
  xlsx.utils.book_append_sheet(workbook, xlsx.utils.aoa_to_sheet([
    ["Date", "Reference", "Method", "Amount (MMK)"],
    ...snapshot.payments.map(row => [row.confirmed_at, row.payment_reference, row.payment_method, row.amount]),
  ]), "Confirmed payments");
  xlsx.writeFile(workbook, `Britium-${snapshot.merchant_code}-COD-${today()}.xlsx`);
}

export default function MerchantPortalPage() {
  const { user } = useAuth();
  // Tear down all merchant-local data when the authentication identity changes.
  return user ? <MerchantPortalSession key={user.id} /> : null;
}

function MerchantPortalSession() {
  const { lang, setLang } = useLanguage();
  const { signOut, user } = useAuth();
  const label = (value: string) => merchantLabel(value, lang);
  const importField = useRef<HTMLInputElement>(null);
  const focusImport = useRef(false);
  useEffect(() => {
    if (focusImport.current && importField.current) {
      importField.current.focus();
      focusImport.current = false;
    }
  });
  const [active, setActive] = useState<Tab>("overview");
  const [toolsOpen, setToolsOpen] = useState(false);
  const [pickupFilter, setPickupFilter] = useState<"all" | "active" | "completed">("all");
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [dashboard, setDashboard] = useState<MerchantDashboard>();
  const [dashboardError, setDashboardError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [lastRefreshed, setLastRefreshed] = useState<string | null>(null);
  const [loadError, setLoadError] = useState("");
  const [notice, setNotice] = useState("");
  const [actionError, setActionError] = useState("");
  const [logoutError, setLogoutError] = useState("");
  const [loggingOut, setLoggingOut] = useState(false);
  const logoutLock = useRef(false);
  const [busy, setBusy] = useState(false);
  const [refreshRevision, setRefreshRevision] = useState(0);
  const [reference, setReference] = useState("");
  const [photoReference, setPhotoReference] = useState("");
  const [tracking, setTracking] = useState<Tracking | null>(null);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [volume, setVolume] = useState<ReturnType<typeof calculateParcelVolume>>(null);
  const [drafts, setDrafts] = useState<ShipmentDraft[]>([]);
  const [draftPage, setDraftPage] = useState(0);
  const [showPickup, setShowPickup] = useState(false);
  const quoteRequest = useRef(0);
  const pickupToken = useRef("");
  const actionLock = useRef(false);
  const snapshotRequest = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    if (snapshotRequest.current) return;
    const controller = new AbortController();
    snapshotRequest.current = controller;
    setLoading(true);
    setLoadError("");
    try {
      const current = await merchantCall<Snapshot>("snapshot", {}, controller.signal);
      if (!controller.signal.aborted) {
        setSnapshot(current);
        setLastRefreshed(new Date().toISOString());
        setRefreshRevision(revision => revision + 1);
      }
    } catch (error) {
      if (!controller.signal.aborted) setLoadError(errorMessage(error));
    } finally {
      if (snapshotRequest.current === controller) {
        snapshotRequest.current = null;
        if (!controller.signal.aborted) setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void load();
    const refreshVisible = () => { if (typeof document === "undefined" || document.visibilityState === "visible") void load(); };
    const timer = window.setInterval(refreshVisible, 20_000);
    window.addEventListener?.("focus", refreshVisible);
    if (typeof document !== "undefined") document.addEventListener("visibilitychange", refreshVisible);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener?.("focus", refreshVisible);
      if (typeof document !== "undefined") document.removeEventListener("visibilitychange", refreshVisible);
      snapshotRequest.current?.abort();
      snapshotRequest.current = null;
    };
  }, [load]);

  useEffect(() => {
    if (active !== "overview" || refreshRevision === 0) return;
    const controller = new AbortController();
    void loadMerchantDashboard(controller.signal).then(summary => {
      if (!controller.signal.aborted) { setDashboard(summary); setDashboardError(false); }
    }).catch(() => { if (!controller.signal.aborted) { setDashboard(undefined); setDashboardError(true); } });
    return () => controller.abort();
  }, [active, refreshRevision]);

  function navigate(next: Tab) {
    setActive(next);
    setToolsOpen(false);
    if (typeof window !== "undefined") window.scrollTo?.(0, 0);
    if (typeof document !== "undefined") document.querySelector("[data-be-main]")?.scrollTo(0, 0);
    if (next !== "photos") setPhotoReference("");
    if (next !== "rates") { quoteRequest.current++; setQuote(null); setVolume(null); }
    setActionError("");
    setNotice("");
  }

  function openParcelPhotos(way: string) {
    setPhotoReference(way);
    navigate("photos");
  }

  async function run(action: () => Promise<void>) {
    if (actionLock.current) return;
    actionLock.current = true;
    setBusy(true);
    setActionError("");
    setNotice("");
    try { await action(); }
    catch (error) { setActionError(errorMessage(error)); }
    finally { actionLock.current = false; setBusy(false); }
  }

  async function findShipment(value: string) {
    if (actionLock.current) return;
    setTracking(null);
    setReference(value);
    navigate("tracking");
    await run(async () => {
      const found = await merchantCall<Tracking>("track", { reference: value });
      setTracking(found);
      if (found.shipment?.delivery_way_id) {
        const way = String(found.shipment.delivery_way_id);
        const [pricing, journey] = await Promise.allSettled([
          merchantReport<RecordRow | null>("waybill", { id: way }),
          loadMerchantJourney(way),
        ]);
        setTracking(current => current === found ? {
          ...found, pricing: pricing.status === "fulfilled" ? pricing.value : null,
          journey: journey.status === "fulfilled" ? journey.value : undefined,
          journeyError: journey.status === "rejected",
        } : current);
        if (pricing.status === "rejected") throw pricing.reason;
      }
    });
  }

  function startPickup(withShipment: boolean, importing = false) {
    focusImport.current = importing;
    pickupToken.current = crypto.randomUUID();
    setDrafts(withShipment ? [blankShipment()] : []);
    setDraftPage(0);
    setShowPickup(true);
    navigate("pickups");
  }

  function submitPickup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    const invalidIndex = drafts.findIndex(row => invalidShipmentField(row) !== null);
    if (invalidIndex !== -1) {
      const field = label(invalidShipmentField(drafts[invalidIndex])!);
      setDraftPage(Math.floor(invalidIndex / shipmentsPerPage));
      setNotice("");
      setActionError(lang === "my" ? `ပို့ဆောင်မှု ${invalidIndex + 1}: ${field}` : `Shipment ${invalidIndex + 1}: check ${field}.`);
      return;
    }
    void run(async () => {
      const result = await merchantCall<{ pickup_id: string }>("pickup", {
        ...values, parcel_count: drafts.length || values.parcel_count, shipments: drafts.map(row => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, value.trim()]))), request_token: pickupToken.current,
      });
      setShowPickup(false);
      setDrafts([]);
      setNotice(lang === "my" ? `လာယူမှု ${result.pickup_id} ကို Britium တာဝန်ပေးစာရင်းသို့ ထည့်ပြီးပါပြီ။` : `Pickup ${result.pickup_id} is in Britium’s assignment queue.`);
      await load();
    });
  }

  async function downloadTemplate() {
    const xlsx = await import("xlsx");
    const workbook = xlsx.utils.book_new();
    xlsx.utils.book_append_sheet(workbook, xlsx.utils.aoa_to_sheet([shipmentFields.map(([key]) => key)]), "Shipments");
    xlsx.writeFile(workbook, "Britium-Shipment-Template.xlsx");
  }

  async function importShipments(file: File) {
    if (file.size > 5_000_000 || !/\.(xlsx|csv)$/i.test(file.name)) throw new Error("Choose an Excel or CSV file under 5 MB.");
    const xlsx = await import("xlsx");
    const workbook = xlsx.read(await file.arrayBuffer(), { type: "array", sheetRows: 502, raw: true });
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    if (!sheet) throw new Error("The file has no shipment sheet.");
    const rows = xlsx.utils.sheet_to_json<Record<string, string>>(sheet, { raw: false, defval: "" });
    if (!rows.length || rows.length > 500 || shipmentFields.some(([key]) => !Object.prototype.hasOwnProperty.call(rows[0], key))) {
      throw new Error("Use the shipment template and include between 1 and 500 rows.");
    }
    const imported = rows.map(row => Object.fromEntries(shipmentFields.map(([key]) => [key, String(row[key]).trim()])) as ShipmentDraft);
    setDrafts(imported);
    const invalidIndex = imported.findIndex(row => invalidShipmentField(row) !== null);
    setDraftPage(invalidIndex < 0 ? 0 : Math.floor(invalidIndex / shipmentsPerPage));
    setNotice(lang === "my" ? `ပို့ဆောင်မှုစာကြောင်း ${rows.length} ခု ထည့်ပြီးပါပြီ။ မတင်သွင်းမီ ပြန်လည်စစ်ဆေးပါ။` : `${rows.length} shipment rows imported. Review them before submitting.`);
  }

  async function logout() {
    if (logoutLock.current) return;
    logoutLock.current = true;
    setLoggingOut(true);
    setLogoutError("");
    try { await signOut(); }
    catch (error) { setLogoutError(errorMessage(error)); }
    finally { logoutLock.current = false; setLoggingOut(false); }
  }

  const bottomTabs = [
    { key: "overview" as const, title: lang === "my" ? "ပင်မ" : "Home", icon: LayoutDashboard, group: ["overview"] },
    { key: "pickups" as const, title: lang === "my" ? "လာယူမှု" : "Pickups", icon: Truck, group: ["pickups"] },
    { key: "shipments" as const, title: lang === "my" ? "ပို့ဆောင်မှု" : "Shipments", icon: Package, group: ["shipments", "tracking", "photos", "daily-activity"] },
    { key: "pending" as const, title: lang === "my" ? "ငွေစာရင်း" : "Finance", icon: Wallet, group: ["pending", "statements", "rates"] },
  ];
  const primaryNav = <nav aria-label={lang === "my" ? "ပင်မ မီနူး" : "Primary navigation"} className="merchant-bottom-nav print:hidden">
    {bottomTabs.map(({key,title,icon:Icon,group}) => <button type="button" key={key} aria-current={group.includes(active) ? "page" : undefined}
      className="merchant-bottom-item" onClick={() => navigate(key)}><Icon size={22} aria-hidden="true" /><span>{title}</span></button>)}
  </nav>;
  const merchantHeader = <div className="merchant-top print:hidden">
      <header className="merchant-header">
        <div className="merchant-header-brand flex min-w-0 items-center gap-3">
          <img src="/merchant-portal/logo-dashboard.webp" alt="" width="40" height="40" className="shrink-0 object-contain bg-transparent" />
          <div className="min-w-0"><p className="merchant-brand"><span>BRITIUM</span> EXPRESS</p>
            <p className="merchant-subline merchant-account">{snapshot ? `${snapshot.merchant_code} · ${snapshot.account_name || snapshot.merchant_name}` : label("Merchant Portal")}</p></div>
        </div>
        {snapshot && <div className="merchant-header-controls">
          <button type="button" className="merchant-icon-button merchant-language" onClick={() => setLang(lang === "en" ? "my" : "en")} aria-label={lang === "my" ? "English သို့ပြောင်းရန်" : "Switch language to Myanmar"}>EN | မြန်မာ</button>
          <button type="button" className="merchant-icon-button" onClick={() => navigate("operations-notifications")}
            title={label("Operations notifications")} aria-label={label("Operations notifications")}><Bell size={20} aria-hidden="true" /></button>
          <button type="button" className="merchant-icon-button" aria-label={lang === "my" ? "ကိရိယာများ" : "Open tools menu"} aria-controls="merchant-app-tools" aria-expanded={toolsOpen} onClick={() => setToolsOpen(value => !value)}><LayoutGrid size={20} aria-hidden="true" /></button>
        </div>}
        <button type="button" data-merchant-logout className="merchant-button merchant-logout" disabled={loggingOut} onClick={() => void logout()}>
          <LogOut size={17} aria-hidden="true" /><span>{loggingOut ? (lang === "my" ? "ထွက်နေပါသည်…" : "Logging out…") : (lang === "my" ? label("Sign out") : "Log out")}</span>
        </button>
      </header>
      {logoutError && <p role="alert" className="merchant-error">{logoutError}</p>}
      {snapshot && toolsOpen && <nav id="merchant-app-tools" aria-label={label("Merchant workflows")} className="merchant-tools-menu">
        {tabs.filter(({key}) => !["overview","pickups","shipments","pending"].includes(key)).map(({ key, title, icon: Icon }) => <button key={key} type="button" onClick={() => navigate(key)}
          aria-current={active === key ? "page" : undefined} className="merchant-tool-link"><Icon size={18} aria-hidden="true" />{key === "profile" ? (lang === "my" ? "ကိုယ်ရေးအချက်အလက်" : "Profile") : label(title)}</button>)}
        <button type="button" className="merchant-tool-link" onClick={() => { setToolsOpen(false); void load(); }} disabled={loading}><RefreshCw size={18} aria-hidden="true" />{label("Refresh")}</button>
      </nav>}
    </div>;

  if (!snapshot) return <div data-merchant-portal data-merchant-workspace className="merchant-workspace" lang={lang}>
    {merchantHeader}
    <div className="merchant-body">
      <section className="merchant-panel space-y-3">
        <h1 className="text-2xl font-bold">{label("Britium Merchant Portal")}</h1>
        <p role={loadError ? "alert" : "status"}>{label(loadError || "Loading your merchant account…")}</p>
        {loadError && <button type="button" className={primary} onClick={() => void load()}>{label("Retry")}</button>}
      </section>
    </div>
  </div>;

  const lastDraftPage = Math.max(0, Math.ceil(drafts.length / shipmentsPerPage) - 1);
  const visibleDraftPage = Math.min(draftPage, lastDraftPage);
  const draftOffset = visibleDraftPage * shipmentsPerPage;
  const tracked = tracking?.shipment;
  const journey = tracking?.journey ?? (tracking?.journeyError
    ? (tracking.events ?? []).flatMap(event => typeof event.status_code === "string" && typeof event.created_at === "string"
      ? [{ status_code: event.status_code, at: event.created_at }] : [])
    : undefined);
  const currentDate = today();
  const deliveredToday = dashboard?.delivered_today ?? "—";
  const pickupsToday = snapshot.pickups.filter(row => row.pickup_date === currentDate && !/cancel|reject/i.test(String(row.status))).length;

  return <div data-merchant-portal data-merchant-workspace className="merchant-workspace" lang={lang}>
    <style>{`@media print {
      body:has([data-merchant-portal]) [data-be-app-shell],
      body:has([data-merchant-portal]) [data-be-workspace],
      body:has([data-merchant-portal]) [data-be-main],
      body:has([data-merchant-portal]) [data-be-content] { display: block; height: auto; overflow: visible; background: white; padding: 0; }
    }`}</style>
    {merchantHeader}
    <div className="merchant-content">
      <div className="merchant-body space-y-5">
        <p className="hidden text-sm font-semibold print:block">Britium Express · {snapshot.merchant_name} ({snapshot.merchant_code})</p>
        {loadError && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900">{label(loadError)} {lastRefreshed && (lang === "my" ? `နောက်ဆုံးရရှိသော အချက်အလက် — ${dateTime(lastRefreshed)}` : `Showing previously loaded data from ${dateTime(lastRefreshed)}.`)}</p>}
        {actionError && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900">{label(actionError)}</p>}
        {lastRefreshed && <p role="status" className="text-xs merchant-muted print:hidden">{loading ? label("Loading your merchant account…") : `${lang === "my" ? "နောက်ဆုံး အချက်အလက်" : "Last successful refresh"}: ${dateTime(lastRefreshed)}`}</p>}
        {notice && <p role="status" className="rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-900">{notice}</p>}

        {active === "profile" && <section aria-labelledby="merchant-profile-title" className="grid gap-4">
          <div className="grid items-center gap-5 rounded-2xl bg-gradient-to-br from-[#10243d] to-[#254869] p-5 text-white sm:grid-cols-[100px_1fr]">
            <ProfilePortrait name={snapshot.merchant_name} className="h-24 w-24" />
            <div><p className="text-sm font-semibold text-amber-200">{lang === "my" ? "ကုန်သည် အကောင့်" : "Merchant account"} · {snapshot.merchant_code}</p>
              <h1 id="merchant-profile-title" className="mt-1 break-words text-2xl font-bold">{snapshot.merchant_name}</h1></div>
          </div>
          <ProfilePanel title={lang === "my" ? "လုပ်ငန်း အချက်အလက်" : "Business profile"} fields={[
            [lang === "my" ? "ကုန်သည်ကုဒ်" : "Merchant code", snapshot.merchant_code],
            [lang === "my" ? "လုပ်ငန်းအမည်" : "Business name", snapshot.merchant_name],
            [lang === "my" ? "အကောင့်အမည်" : "Account name", snapshot.account_name || snapshot.merchant_name],
            [lang === "my" ? "အကောင့် အီးမေးလ်" : "Account email", user?.email],
          ]} />
        </section>}

        {active === "overview" && <>
          <section aria-label={label("Track a shipment")} className="merchant-quick-track">
            <form onSubmit={event => { event.preventDefault(); void findShipment(reference.trim()); }}>
              <Barcode size={22} aria-hidden="true" /><input type="search" aria-label={label("Delivery Way ID or waybill number")} placeholder={label("Enter waybill number")} value={reference} onChange={event => setReference(event.target.value)} minLength={3} maxLength={80} required />
              <button type="submit" className={primary} disabled={busy}>{label("Track")}</button>
            </form>
          </section>
          <section className="merchant-panel merchant-today">
            <div className="merchant-section-line"><h1>{label("Today’s shipments and pickups")}</h1><time>{date(currentDate)}</time></div>
            <p className="merchant-muted">{label("Delivered today")}: <strong>{deliveredToday}</strong> · {label("Pickups scheduled for today")}: <strong>{pickupsToday}</strong></p>
            <div className="merchant-two-actions">
              <button type="button" className={primary} disabled={busy} onClick={() => startPickup(false)}><Truck size={18} aria-hidden="true" />{label("Request pickup")}</button>
              <button type="button" className={button} disabled={busy} onClick={() => startPickup(true)}><Package size={18} aria-hidden="true" />{label("Create a new shipment")}</button>
            </div>
          </section>
          <section className="merchant-home-metrics" aria-label={label("Merchant summary")}>
            {[
              ["Total parcels", dashboard?.total ?? "—", "normal"], ["Delivered", dashboard?.delivered ?? "—", "success"],
              ["In transit", dashboard?.in_transit ?? "—", "info"], ["Returned", dashboard?.returned ?? "—", "normal"],
              ["Needs review", dashboard?.needs_review ?? "—", "error"], ["Pending settlements", dashboard?.pending_settlement ?? "—", "gold"],
            ].map(([title, value, tone]) => <button type="button" className="merchant-panel merchant-metric" key={title} onClick={() => navigate(title === "Pending settlements" ? "pending" : "shipments")}><span>{label(String(title))}</span><strong data-tone={tone}>{value}</strong></button>)}
          </section>
          {dashboard&&!dashboardError&&<p className="merchant-muted text-sm">{label("Last 7 days")}: {dashboard.pending_settlement} · {label("Pending review net")}: {money(dashboard.pending_review_net_mmk)} · {label("Assumed settled")}: {dashboard.assumed_settled??"—"} · {label("Delivery status exceptions")}: {dashboard.delivery_status_exceptions??"—"}</p>}
          {dashboardError && <p role="alert" className="merchant-error">{label("Parcel totals could not be refreshed.")}</p>}
          <section className="merchant-quick-tools" aria-label={lang === "my" ? "အမြန်လုပ်ဆောင်ရန်" : "Quick tools"}>
            <button type="button" onClick={() => navigate("tracking")}><Barcode size={23} aria-hidden="true" /><span>{lang === "my" ? "Waybill" : "Waybill Studio"}</span></button>
            <button type="button" onClick={() => startPickup(false, true)} disabled={busy}><Upload size={23} aria-hidden="true" /><span>{lang === "my" ? "ဖိုင်တင်ရန်" : "Import Waybills"}</span></button>
            <button type="button" onClick={() => navigate("rates")}><Calculator size={23} aria-hidden="true" /><span>{lang === "my" ? "နှုန်းတွက်ရန်" : "Rate & CBM"}</span></button>
            <button type="button" onClick={() => navigate("support")}><CircleHelp size={23} aria-hidden="true" /><span>{label("Support")}</span></button>
          </section>
          <section className="merchant-active-list">
            <div className="merchant-section-line"><h2>{label("Active shipment board")}</h2><button type="button" className="merchant-link" onClick={() => navigate("shipments")}>{label("View all shipments")}</button></div>
            {snapshot.shipments.length ? snapshot.shipments.slice(0, 5).map((row,index) => <article className="merchant-record-card" key={`${row.delivery_way_id}-${index}`}>
              <div className="merchant-section-line"><button type="button" disabled={busy} className="merchant-link break-all text-left" onClick={() => void findShipment(String(row.delivery_way_id))}>{row.delivery_way_id}</button><MerchantStatus value={shipmentStatus(row)} label={label} /></div>
              <p>{row.recipient_name || "—"}</p><p className="merchant-subline">{[row.township, row.cod_amount != null ? money(row.cod_amount) : null].filter(Boolean).join(" · ")}</p>
            </article>) : <p className="merchant-muted merchant-panel">{label("Shipments will appear here after Britium registers them.")}</p>}
          </section>
        </>}

        <div hidden={active !== "pickups"} className="space-y-4">
          {!showPickup && <button type="button" className={`${primary} w-full`} disabled={busy} onClick={() => startPickup(false)}><Truck size={18} aria-hidden="true" />{label("Request pickup")}</button>}
          {showPickup && <form onSubmit={submitPickup} className={`${panel} grid gap-4`}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-lg font-bold">{label(drafts.length ? "Create shipments and request pickup" : "Request a pickup")}</h2>
              <button type="button" className={button} disabled={busy} onClick={() => setShowPickup(false)}>{label("Close form")}</button>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <Field label={label("Contact person")}><input className={input} name="contact_person" minLength={2} maxLength={100} required /></Field>
              <Field label={label("Pickup phone")}><input className={input} name="phone" type="tel" maxLength={30} required /></Field>
              <Field label={label("Pickup township")}><input className={input} name="township" minLength={2} maxLength={100} required /></Field>
              <Field label={label("Pickup address")}><input className={input} name="pickup_address" minLength={5} maxLength={500} required /></Field>
              <Field label={label("City")}><input className={input} name="city" maxLength={100} required /></Field>
              <Field label={label("Pickup date")}><input className={input} name="pickup_date" type="date" min={today()} defaultValue={today()} required /></Field>
              <Field label={label("Preferred pickup time")}><input className={input} name="pickup_time" type="time" /></Field>
              <Field label={label("Parcel count")}><input className={input} name="parcel_count" type="number" min="1" max="500" key={drafts.length} defaultValue={drafts.length || 1} readOnly={drafts.length > 0} required /></Field>
              <Field label={label("Pickup instructions")}><input className={input} name="special_instructions" maxLength={500} /></Field>
            </div>
            <div className="flex flex-wrap items-end gap-3">
              <button type="button" className={button} disabled={busy || drafts.length >= 500} onClick={() => setDrafts(current => [...current, blankShipment()])}>{label("Add shipment")}</button>
              <button type="button" className={button} disabled={busy} onClick={() => void run(downloadTemplate)}>{label("Download Excel template")}</button>
              <Field label={label("Import Excel or CSV")}><input className={input} ref={importField} type="file" accept=".xlsx,.csv" disabled={busy} onChange={event => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (file) void run(() => importShipments(file));
              }} /></Field>
            </div>
            {drafts.length > 0 && <p className="text-sm merchant-muted">{label("Enter 0 if the recipient has already paid. Britium reviews shipment details before issuing waybills.")}</p>}
            {lastDraftPage > 0 && <div className="flex flex-wrap items-center gap-3 text-sm">
              <button type="button" className={button} disabled={visibleDraftPage === 0} onClick={() => setDraftPage(visibleDraftPage - 1)}>{label("Previous rows")}</button>
              <span>{label("Rows")} {draftOffset + 1}–{Math.min(drafts.length, draftOffset + shipmentsPerPage)} / {drafts.length}</span>
              <button type="button" className={button} disabled={visibleDraftPage === lastDraftPage} onClick={() => setDraftPage(visibleDraftPage + 1)}>{label("Next rows")}</button>
            </div>}
            <div className="grid max-h-[32rem] gap-3 overflow-y-auto">
              {drafts.slice(draftOffset, draftOffset + shipmentsPerPage).map((draft, offset) => {
                const index = draftOffset + offset;
                return <fieldset key={index} className="grid min-w-0 gap-3 rounded-xl border merchant-rim p-3 sm:grid-cols-2 lg:grid-cols-3">
                <legend className="px-2 text-sm font-bold">{label("Shipment")} {index + 1}</legend>
                {shipmentFields.map(([key, label, type, maxLength]) => <Field key={key} label={merchantLabel(label, lang)}>
                  <input className={input} type={type} maxLength={maxLength} value={draft[key]} required
                    min={key === "weight_kg" ? "0.001" : "0"} max={key === "weight_kg" ? "999.999" : "999999999"} step={key === "weight_kg" ? "0.001" : "1"}
                    onChange={event => setDrafts(current => current.map((row, rowIndex) => rowIndex === index ? { ...row, [key]: event.target.value } : row))} />
                </Field>)}
                <button type="button" className={`${button} justify-self-start`} disabled={busy} onClick={() => setDrafts(current => current.filter((_, i) => i !== index))}>{label("Remove shipment")} {index + 1}</button>
              </fieldset>})}
            </div>
            <button type="submit" disabled={busy} className={`${primary} justify-self-start`}>{label(busy ? "Submitting…" : "Submit pickup request")}</button>
          </form>}
          <section className="merchant-active-list"><h2 className="merchant-screen-title">{label("Pickup history")}</h2>
            <div className="merchant-segment" aria-label={label("Pickup history")}>
              {(["all","active","completed"] as const).map(filter => <button type="button" key={filter} aria-pressed={pickupFilter === filter} onClick={() => setPickupFilter(filter)}>{lang === "my" ? ({all:"အားလုံး",active:"လုပ်ဆောင်ဆဲ",completed:"ပြီးစီး"}[filter]) : ({all:"All pickups",active:"Active",completed:"Completed"}[filter])}</button>)}
            </div>
            {(() => {
              const completed = (row:RecordRow) => /DELIVERED_TO_WAREHOUSE|WAREHOUSE_ACCEPTED|RECEIVED_AT_ORIGIN|COMPLETED|CANCELLED|CANCELED|REJECTED/i.test(String(row.status || ""));
              const rows = snapshot.pickups.filter(row => pickupFilter === "all" || (pickupFilter === "completed" ? completed(row) : !completed(row)));
              return rows.length ? rows.map((row,index) => <article className="merchant-record-card" key={String(row.pickup_id || row.id || index)}>
                <div className="merchant-section-line"><strong className="merchant-link">{row.pickup_id || "—"}</strong><time>{date(row.pickup_date)}</time></div>
                <p className="merchant-address"><MapPin size={17} aria-hidden="true" /> <span>{row.pickup_address || "—"}</span></p>
                <div className="merchant-section-line"><span className="merchant-tag"><Package size={14} aria-hidden="true" /> {row.parcel_count ?? "—"} {label("Parcels")}</span><MerchantStatus value={statusText(row.status)} label={label} /></div>
                {row.pickup_time && <p className="merchant-subline">{row.pickup_time}</p>}
              </article>) : <p className="merchant-panel merchant-muted">{label("There are no pickup requests for this merchant.")}</p>;
            })()}
          </section>
        </div>

        {["shipments","tracking","photos","daily-activity"].includes(active) && <div className="merchant-segment print:hidden" aria-label={lang === "my" ? "ပို့ဆောင်မှု မီနူး" : "Shipment views"}>{([{key:"shipments",en:"Records",my:"မှတ်တမ်း"},{key:"tracking",en:"Track",my:"စစ်ဆေး"},{key:"photos",en:"Photos",my:"ပုံများ"},{key:"daily-activity",en:"Activity",my:"လုပ်ဆောင်မှု"}] as const).map(item => <button type="button" key={item.key} aria-pressed={active === item.key} onClick={() => navigate(item.key)}>{lang === "my" ? item.my : item.en}</button>)}</div>}
        <div hidden={active !== "shipments"}>
          <MerchantShipmentHistory label={label} onOpen={id => void findShipment(id)} revision={refreshRevision} enabled={active === "shipments"} />
        </div>

        {active === "operations-notifications" &&
          <MerchantOperationNotifications label={label} onOpenWay={way => void findShipment(way)} onOpenPhotos={openParcelPhotos} />}

        {active === "daily-activity" && <MerchantDailyActivities label={label} revision={refreshRevision} onOpenPhotos={openParcelPhotos} />}

        {active === "photos" && <ParcelPhotoGallery key={photoReference} scope="merchant" initialReference={photoReference} translate={label} />}

        {active === "tracking" && <>
          <section className={`${panel} print:hidden`}><h2 className="text-lg font-bold">{label("Track a shipment")}</h2>
            <form className="mt-4 flex flex-wrap items-end gap-3" onSubmit={event => { event.preventDefault(); void findShipment(reference.trim()); }}>
              <Field label={label("Delivery Way ID or waybill number")}><input className={input} value={reference} onChange={event => setReference(event.target.value)} minLength={3} maxLength={80} required /></Field>
              <button className={primary} disabled={busy}><Search size={17} />{label(busy ? "Searching…" : "Track shipment")}</button>
            </form>
            {tracking && !tracked && <p className="mt-4 text-sm" role="status">{label("No shipment matched that reference for this merchant.")}</p>}
          </section>
          {tracked && <section className={`${panel} space-y-4`}>
            <div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-sm font-semibold merchant-muted">Britium Express · {snapshot.merchant_name}</p><h2 className="text-xl font-bold">{tracked.delivery_way_id}</h2></div>
              <button className={`${button} print:hidden`} type="button" onClick={() => openParcelPhotos(String(tracked.delivery_way_id))}><Camera size={16}/>{label("View parcel photos")}</button>
              <button className={`${button} print:hidden`} type="button" onClick={() => window.print()}>{label(tracked.waybill_published ? "Print waybill summary" : "Print shipment summary")}</button></div>
            <div className="grid items-start gap-4 sm:grid-cols-[auto_1fr]">
            <div className="merchant-qr"><QRCodeSVG value={String(tracked.delivery_way_id)} size={114} marginSize={2}
              title={label("Delivery Way ID QR")} /><span>{tracked.delivery_way_id}</span></div>
            <dl className="grid grid-cols-2 gap-4 text-sm lg:grid-cols-3">
              {[
                ["Waybill", tracked.waybill_no], ["Pickup ID", tracked.pickup_id], ["Status", label(shipmentStatus(tracked))],
                ["Recipient", tracked.recipient_name], ["Phone", tracked.recipient_phone], ["Township", tracked.township],
                ["Address", tracked.recipient_address], ["Final COD", money(tracking?.pricing?.final_cod ?? tracked.cod_amount)],
                ["Weight (kg)", tracked.weight_kg], ["Confirmed provider", tracked.provider],
              ].map(([label, value]) => <div key={label}><dt className="font-semibold merchant-muted">{merchantLabel(String(label), lang)}</dt><dd className="mt-0.5 break-words">{value ?? "—"}</dd></div>)}
            </dl>
            </div>
            {tracking?.pricing && <dl className="merchant-kpi-grid">
              {[
                ["Item price", tracking.pricing.item_price], ["Declared delivery fee", tracking.pricing.delivery_charges],
                ["Declared COD", tracking.pricing.declared_cod], ["Standard delivery fee", tracking.pricing.standard_delivery],
                ["Maximum delivery fee", tracking.pricing.maximum_delivery], ["Surcharge", tracking.pricing.surcharge],
              ].filter(([, value]) => value != null).map(([title, value]) => <div className="merchant-kpi" key={String(title)}>
                <dt>{label(String(title))}</dt><dd>{money(value)}</dd>
              </div>)}
            </dl>}
            {/ROYAL/i.test(String(tracked.provider || "")) && <p className="print:hidden"><a href="https://www.royalx.net/tracking" rel="noreferrer" target="_blank" className="text-sm font-bold merchant-link underline">{label("Open Royal Express tracking")}</a></p>}
            <div className="print:hidden"><h3 className="mb-3 font-bold">{label("Parcel journey")}</h3>
              {tracked.provider_updated_at && <p className="mb-3 text-sm merchant-muted">{label("Latest provider update")} · {tracked.provider} · {dateTime(tracked.provider_updated_at)}</p>}
              {tracking?.journeyError && <p role="alert" className="merchant-error">{label("The full parcel journey is unavailable. Try tracking again.")}</p>}
              {!tracking?.journey && !tracking?.journeyError && <p role="status" className="merchant-muted">{label("Loading parcel journey…")}</p>}
              {journey && (journey.length ? <ol className="merchant-journey">
                {journey.map((event,index) => <li key={event.status_code + event.at + index}>
                  <strong>{label(statusText(event.status_code))}</strong>
                  <time className="merchant-subline" dateTime={event.at}>{dateTime(event.at)}</time>
                </li>)}
              </ol> : <p className="merchant-muted">{label("No shipment events have been recorded.")}</p>)}
            </div>
          </section>}
        </>}

        {["pending","statements","rates"].includes(active) && <div className="merchant-segment print:hidden" aria-label={lang === "my" ? "ငွေစာရင်း မီနူး" : "Finance views"}>
          {([{key:"pending",en:"Unsettled",my:"မရှင်းရသေး"},{key:"statements",en:"Statements",my:"စာရင်းရှင်းတမ်း"},{key:"rates",en:"Rate & CBM",my:"နှုန်းတွက်"}] as const).map(item => <button type="button" key={item.key} aria-pressed={active === item.key} onClick={() => navigate(item.key)}>{lang === "my" ? item.my : item.en}</button>)}
        </div>}
        {active === "pending" && <MerchantPendingSettlement label={label} revision={refreshRevision} openWay={way => void findShipment(way)}
          merchant={snapshot.merchant_name || snapshot.merchant_code} balance={money(dashboard?.pending_review_net_mmk)} pendingCount={dashboard?.pending_settlement} assumedCount={dashboard?.assumed_settled} exceptionCount={dashboard?.delivery_status_exceptions} unknownNet={dashboard?.pending_review_unknown_net}
          onRefresh={() => void load()} onStatements={() => navigate("statements")} />}

        {active === "statements" && <section className="merchant-settlement space-y-4">
          <p className="merchant-muted text-sm">{label("Finance balances are system-recorded; assumed settlements are not confirmed payments.")}</p>
          <div className="merchant-panel merchant-settlement-hero space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-lg font-bold">{label("COD and settlements")}</h2>
            <div className="flex flex-wrap gap-2 print:hidden"><button type="button" className={button} onClick={() => navigate("pending")}>{label("Pending settlements")}</button><button type="button" className={button} disabled={busy} onClick={() => void run(async () => await exportStatement(await merchantCall<Snapshot>("snapshot")))}><Download size={17} /> {label("Export Excel")}</button>
              <button type="button" className={button} onClick={() => window.print()}>{label("Print / PDF")}</button></div></div>
          <dl className="grid gap-3 sm:grid-cols-3">
            {[["Britium owes you", snapshot.wallet?.britium_owes], ["Confirmed payments", snapshot.wallet?.paid_amount], ["You owe Britium", snapshot.wallet?.owes_britium]].map(([label, value]) =>
              <div key={label} className="merchant-inset rounded-xl p-4"><dt className="text-sm font-semibold merchant-muted">{merchantLabel(String(label), lang)}</dt><dd className="mt-1 text-xl font-bold">{money(value)}</dd></div>)}
          </dl>
          </div>
          <MerchantStatementHistory label={label} revision={refreshRevision}>
            <section className="merchant-panel space-y-3"><h3 className="merchant-heading">{label("Confirmed payments")}</h3>
              <Records columns={paymentColumns} rows={snapshot.payments || []} empty={label("No confirmed payments are available.")} /></section>
          </MerchantStatementHistory>
        </section>}

        {active === "rates" && <div className="grid gap-4 xl:grid-cols-2">
          <section className={`${panel} space-y-4`} aria-labelledby="merchant-rate-heading">
            <h2 id="merchant-rate-heading" className="text-lg font-bold">{label("Rate calculator")}</h2>
            <form className="grid items-end gap-3 sm:grid-cols-2" onSubmit={event => {
              event.preventDefault();
              const values = new FormData(event.currentTarget);
              const township = String(values.get("township") ?? "").trim();
              const weight = String(values.get("weight_kg") ?? "");
              setQuote(null);
              const request = ++quoteRequest.current;
              void run(async () => {
                const destination = await resolveMerchantQuoteTownship(township);
                const requestQuote = (name: string) => merchantCall<Quote>("quote", { township: name, weight_kg: weight });
                let result = await requestQuote(destination);
                if (!result.available && destination !== township && request === quoteRequest.current) result = await requestQuote(township);
                if (request === quoteRequest.current) setQuote(result);
              });
            }} onChange={() => setQuote(null)}>
              <Field label={label("Destination township")}><input className={input} name="township" minLength={2} maxLength={100} disabled={busy} required /></Field>
              <Field label={label("Parcel weight (kg)")}><input className={input} type="number" name="weight_kg" min="0.001" max="999.999" step="0.001" disabled={busy} required /></Field>
              <button className={`${primary} justify-self-start`} disabled={busy}><Calculator size={17} aria-hidden="true" />{label(busy ? "Calculating…" : "Calculate")}</button>
            </form>
            <div aria-live="polite" aria-atomic="true">
              {quote && <div className="merchant-calculator-result space-y-1" data-available={quote.available}>
                {quote.available
                  ? <><h3>{label("Estimated delivery fee")}</h3><div className="text-2xl font-bold">{money(quote.fee)}</div>
                    {quote.provider && <div className="font-semibold">{quote.provider}</div>}
                    <div>{label("Britium confirms the charge after weighing and reviewing the parcel.")}</div></>
                  : <><h3>{label("No published rate available")}</h3>
                    <div>{label("A published rate could not be calculated for this destination and weight. Contact Britium Support for a quote.")}</div>
                    <button type="button" className={button} onClick={() => navigate("support")}>{label("Contact support")}</button></>}
              </div>}
            </div>
          </section>
          <section className={`${panel} space-y-4`} aria-labelledby="merchant-cbm-heading">
            <h2 id="merchant-cbm-heading" className="text-lg font-bold">{label("CBM calculator")}</h2>
            <p className="text-sm">{label("Measure the outside of the packed parcel. Enter the quantity for parcels of the same size.")}</p>
            <form className="grid items-end gap-3 sm:grid-cols-2" onChange={() => setVolume(null)} onSubmit={event => {
              event.preventDefault();
              const values = new FormData(event.currentTarget);
              setVolume(calculateParcelVolume(Number(values.get("length")), Number(values.get("width")),
                Number(values.get("height")), Number(values.get("quantity"))));
            }}>
              {([["length", "Length (cm)"], ["width", "Width (cm)"], ["height", "Height (cm)"]] as const).map(([name, title]) =>
                <Field key={name} label={label(title)}><input className={input} name={name} type="number" min="0.01" step="any" required /></Field>)}
              <Field label={label("Number of parcels")}><input className={input} name="quantity" type="number" min="1" step="1" defaultValue="1" required /></Field>
              <button className={`${primary} justify-self-start`}>{label("Calculate CBM")}</button>
            </form>
            <div aria-live="polite" aria-atomic="true">
              {volume && <dl className="merchant-calculator-result grid grid-cols-2 gap-3" data-available="true">
                <div><dt>{label("CBM per parcel")}</dt><dd className="font-bold">{formatCbm(volume.perParcel)} m³</dd></div>
                <div><dt>{label("Total CBM")}</dt><dd className="font-bold">{formatCbm(volume.total)} m³</dd></div>
              </dl>}
            </div>
            <p className="text-sm">{label("CBM measures volume. The rate estimate uses the parcel weight entered above.")}</p>
          </section>
        </div>}

        {active === "support" && <section className={`${panel} space-y-4`}><h2 className="text-lg font-bold">{label("Customer Service")}</h2>
          <form className="grid max-w-2xl gap-3" onSubmit={event => {
            event.preventDefault(); const form = event.currentTarget; const values = Object.fromEntries(new FormData(form));
            void run(async () => { await merchantCall("support", values); form.reset(); setNotice(label("Your request was sent to Customer Service.")); await load(); });
          }}>
            <Field label={label("Subject")}><input className={input} name="subject" minLength={3} maxLength={150} required /></Field>
            <Field label={label("Message")}><textarea className={input} name="description" minLength={5} maxLength={2000} rows={4} required /></Field>
            <button className={`${primary} justify-self-start`} disabled={busy}>{label("Send request")}</button>
          </form>
          <h3 className="font-bold">{label("Request history")}</h3><Records columns={ticketColumns} rows={snapshot.tickets} empty={label("No support requests have been submitted.")} />
        </section>}
      </div>
    </div>
    {primaryNav}
  </div>;
}

