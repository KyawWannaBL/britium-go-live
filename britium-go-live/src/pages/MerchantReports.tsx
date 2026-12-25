import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, Download, Search, X } from "lucide-react";
import { merchantReport } from "./merchantReportApi";
import type { MerchantShipmentRow as Shipment } from "./merchantShipmentExport";
import { displayReportStatus, shipmentDateRange, statementAdjustments, statementDate, statementMoney, statementTotals,
  type MerchantStatement, type ShipmentPeriod, type StatementBatch } from "./merchantReportModel";

type Label = (value: string) => string;
type ShipmentResult = { rows: Shipment[]; total: number; statuses: string[]; townships: string[] };

export function MerchantStatus({ value, label }: { value: string; label: Label }) {
  const status = displayReportStatus(value);
  const tone = /return|reject|cancel|fail|clawback/i.test(status) ? "red"
    : /^(paid|delivered|completed)$/i.test(status) ? "green"
    : /transit|dispatch|assigned|collected/i.test(status) && !/unassigned/i.test(status) ? "blue" : "gold";
  return <span className="merchant-tag" data-tone={tone}>{label(status)}</span>;
}

const periods: Array<[ShipmentPeriod, string]> = [["today","Today"],["this-month","This Month"],["last-month","Last Month"],["all","All"]];
const initialFilters = { period: "this-month" as ShipmentPeriod, from: "", to: "", search: "", status: "", township: "", page: 1 };
const dates = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Yangon" });
const day = (row: Shipment) => row.pickup_date || (row.created_at ? dates.format(new Date(row.created_at)) : "—");

export function MerchantShipmentHistory({ label, onOpen, revision, enabled }: { label: Label; onOpen: (id: string) => void; revision: number; enabled: boolean }) {
  const [filters, setFilters] = useState(initialFilters);
  const [query, setQuery] = useState("");
  const [range, setRange] = useState({ from: "", to: "" });
  const [result, setResult] = useState<ShipmentResult>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [filterError, setFilterError] = useState("");
  const [exportProgress, setExportProgress] = useState<{ loaded: number; total: number } | null>(null);
  const [exportError, setExportError] = useState("");
  const exporting = useRef(false);

  async function exportShipments() {
    if (exporting.current) return;
    exporting.current = true;
    setExportError("");
    setExportProgress({ loaded: 0, total: 0 });
    try {
      const { merchantShipmentExportRows, downloadMerchantShipments } = await import("./merchantShipmentExport");
      const bounds = shipmentDateRange(filters.period, dates.format(new Date()), filters.from, filters.to);
      const rows = await merchantShipmentExportRows({
        ...bounds, search: filters.search, status: filters.status, township: filters.township,
      }, (loaded, total) => setExportProgress({ loaded, total }));
      if (rows.length) await downloadMerchantShipments(rows, label);
      else setExportError(label("No matching shipment."));
    } catch (failure) {
      setExportError(label(failure instanceof Error && failure.message === "Shipment records changed while exporting. Try again."
        ? failure.message : "Shipment export failed. Try again."));
    } finally {
      exporting.current = false;
      setExportProgress(null);
    }
  }
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    setLoading(true);
    setError("");
    const bounds = shipmentDateRange(filters.period, dates.format(new Date()), filters.from, filters.to);
    void merchantReport<ShipmentResult>("shipments", { ...filters, ...bounds }, controller.signal)
      .then(data => { if (!controller.signal.aborted) setResult(data); })
      .catch(err => { if (!controller.signal.aborted) setError(err.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [enabled, filters, revision]);

  const totalPages = Math.max(1, Math.ceil((result?.total ?? 0) / 25));
  useEffect(() => {
    if (!loading && !error && filters.page > totalPages) setFilters(current => ({ ...current, page: totalPages }));
  }, [loading, error, filters.page, totalPages]);

  const cod = (row: Shipment) => row.cod_amount == null ? "—" : statementMoney(row.cod_amount);
  const settlement = (row: Shipment) => row.settlement_status
    ? <><MerchantStatus value={row.settlement_status} label={label}/><span className="merchant-subline">{row.batch_number}</span></>
    : <MerchantStatus value="UNSETTLED" label={label}/>;
  const open = (row: Shipment) => <button type="button" className="merchant-link" onClick={() => onOpen(row.delivery_way_id)}>{row.delivery_way_id}</button>;

  return <section className="merchant-panel space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="merchant-heading">{label("Shipment records")}</h2>
      <div className="flex flex-wrap items-center gap-2">
      {!loading && !error && <span className="merchant-tag" data-tone="blue">{result?.total ?? 0} {label("matching parcels")}</span>}
        <button type="button" className="merchant-button merchant-primary" disabled={loading || !!error || !result?.total || !!exportProgress} onClick={() => void exportShipments()}>
          <Download size={16}/>{label("Download matching parcels (Excel)")}
        </button>
      </div>
    </div>
    <div className="merchant-filters">
      <form onSubmit={event => { event.preventDefault(); setFilters(current => ({ ...current, search: query.trim(), page: 1 })); }} className="flex min-w-0 gap-2">
        <input aria-label={label("Search shipments")} className="merchant-field min-w-0" type="search" maxLength={120} value={query}
          onChange={event => setQuery(event.target.value)} placeholder={label("Waybill, phone, recipient or township")}/>
        <button className="merchant-button merchant-primary"><Search size={15} aria-hidden="true"/>{label("Search")}</button>
      </form>
      <div className="flex flex-wrap gap-2" aria-label={label("Shipment date presets")}>
        {periods.map(([key,title]) => <button type="button" className="merchant-button" aria-pressed={filters.period === key}
          key={key} onClick={() => { setFilterError(""); setFilters(current => ({ ...current, period:key, page:1 })); }}>{label(title)}</button>)}
        <button type="button" className="merchant-button" onClick={() => { setFilters(initialFilters); setQuery(""); setRange({ from:"", to:"" }); setFilterError(""); }}>{label("Clear filters")}</button>
      </div>
      <form className="flex flex-wrap items-end gap-2" onSubmit={event => {
        event.preventDefault();
        if ((!range.from && !range.to) || (range.from && range.to && range.from > range.to)) {
          setFilterError(label("Enter a valid shipment date range."));
          return;
        }
        setFilterError("");
        setFilters(current => ({ ...current, ...range, period:"custom", page:1 }));
      }}>
        <label className="merchant-filter-field">{label("From")}<input className="merchant-field" type="date" value={range.from} max={range.to || undefined} onChange={event => setRange(current => ({ ...current, from:event.target.value }))}/></label>
        <label className="merchant-filter-field">{label("To")}<input className="merchant-field" type="date" value={range.to} min={range.from || undefined} onChange={event => setRange(current => ({ ...current, to:event.target.value }))}/></label>
        <button className="merchant-button">{label("Apply dates")}</button>
      </form>
      <div className="flex flex-wrap gap-2">
        <label className="merchant-filter-field">{label("Delivery status")}<select value={filters.status} className="merchant-field"
          onChange={event => setFilters(current => ({ ...current, status:event.target.value, page:1 }))}>
          <option value="">{label("All statuses")}</option>
          {result?.statuses.map(status => <option key={status} value={status}>{label(displayReportStatus(status))}</option>)}
        </select></label>
        <label className="merchant-filter-field">{label("Township")}<select value={filters.township} className="merchant-field"
          onChange={event => setFilters(current => ({ ...current, township:event.target.value, page:1 }))}>
          <option value="">{label("All townships")}</option>
          {result?.townships.map(town => <option key={town}>{town}</option>)}
        </select></label>
      </div>
    </div>
    {filterError && <p role="alert" className="merchant-error">{filterError}</p>}
    {exportError && <p role="alert" className="merchant-error">{exportError}</p>}
    {exportProgress && <p role="status" className="merchant-muted">{label("Preparing shipment export…")}{exportProgress.total > 0 && ` ${exportProgress.loaded} / ${exportProgress.total}`}</p>}
    {loading ? <p className="merchant-muted" role="status">{label("Loading shipments…")}</p>
      : error ? <p role="alert" className="merchant-error">{error}</p>
      : result?.rows.length ? <>
        <div className="merchant-table-wrap merchant-desktop-records" tabIndex={0} aria-label={label("Scrollable records table")}>
          <table className="merchant-table"><thead><tr>{["Waybill & date","Recipient & town","Delivery status","Final COD","Settlement status"].map(title => <th scope="col" key={title}>{label(title)}</th>)}</tr></thead>
            <tbody>{result.rows.map(row => <tr key={row.delivery_way_id}>
              <td>{open(row)}<span className="merchant-subline">{day(row)}</span></td>
              <td>{row.recipient_name || "—"}<span className="merchant-subline">{[row.recipient_phone,row.township].filter(Boolean).join(" · ")}</span></td>
              <td><MerchantStatus value={row.status} label={label}/></td><td>{cod(row)}</td><td>{settlement(row)}</td>
            </tr>)}</tbody></table>
        </div>
        <div className="merchant-mobile-records">{result.rows.map(row => <article className="merchant-record-card" key={row.delivery_way_id}>
          <div className="flex flex-wrap justify-between gap-2">{open(row)}<MerchantStatus value={row.status} label={label}/></div>
          <p className="merchant-subline">{day(row)}</p>
          <p className="mt-2">{row.recipient_name || "—"}</p><p className="merchant-subline">{[row.recipient_phone,row.township].filter(Boolean).join(" · ")}</p>
          <div className="mt-2 flex flex-wrap items-start justify-between gap-2"><div className="merchant-kpi">{label("Final COD")} <strong>{cod(row)}</strong></div><div>{settlement(row)}</div></div>
        </article>)}</div>
      </> : <p className="merchant-muted" role="status">{label("No matching shipment.")}</p>}
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className="merchant-muted">{label("Page")} {filters.page} / {totalPages}</span>
      <div className="flex gap-2">
        <button type="button" className="merchant-button" disabled={loading || filters.page <= 1} onClick={() => setFilters(current => ({ ...current, page:current.page - 1 }))}><ChevronLeft size={16}/>{label("Previous")}</button>
        <button type="button" className="merchant-button" disabled={loading || filters.page >= totalPages} onClick={() => setFilters(current => ({ ...current, page:current.page + 1 }))}>{label("Next")}<ChevronRight size={16}/></button>
      </div>
    </div>
  </section>;
}

function StatementDialog({ statement, label, onClose, download, busy, error }: { statement: MerchantStatement; label: Label; onClose: () => void; download: () => void; busy: boolean; error: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  const { summary, payout } = statementTotals(statement);
  return <dialog ref={ref} className="merchant-dialog" aria-labelledby="merchant-statement-title" onClose={onClose}>
    <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
      <div><div className="flex items-center gap-2"><strong className="merchant-link">{statement.batch_number}</strong><MerchantStatus value={statement.status} label={label}/></div>
        <h3 id="merchant-statement-title" className="merchant-heading mt-1">{label("Merchant Settlement Statement")}</h3>
        <p className="merchant-subline">{statement.merchant_name} · {statementDate(statement.created_at)}</p>
        <p className="merchant-subline">{[statement.payment_method, statement.reference].filter(Boolean).join(" · ")}</p>
      </div>
      <div className="flex gap-2"><button type="button" className="merchant-button merchant-primary" onClick={download} disabled={busy}><Download size={16}/>{label("Download PDF")}</button>
        <button type="button" className="merchant-button" aria-label={label("Close")} onClick={() => ref.current?.close()}><X size={17}/></button></div>
    </div>
    {error && <p role="alert" className="merchant-error mb-3">{error}</p>}
    <div className="merchant-table-wrap" tabIndex={0} aria-label={label("Scrollable records table")}>
      <table className="merchant-table"><thead><tr>{["Waybill & date","Recipient","Base","Adjustments & descriptions","Line net"].map(title => <th scope="col" key={title}>{label(title)}</th>)}</tr></thead>
        <tbody>{statement.items.map((row,index) => <tr key={row.waybill+index}><td><strong>{row.waybill}</strong><span className="merchant-subline">{row.pickup_date || row.delivered_date || "—"}</span></td>
          <td>{row.recipient || "—"}</td><td>{statementMoney(row.base)}</td>
          <td>{statementAdjustments(row).map(entry => <span className="merchant-subline" key={entry.label}>{statementMoney(entry.amount)} · {label(entry.label)}</span>)}{!row.credit && !row.charge && "—"}</td><td>{statementMoney(row.net)}</td></tr>)}</tbody></table>
    </div>
    {!statement.items.length && <p className="merchant-subline">{label("No parcel line items are available for this batch.")}</p>}
    <dl className="merchant-statement-totals">{summary.map(({label: title, amount}) => <div key={title}><dt>{label(title)}</dt><dd>{statementMoney(amount)}</dd></div>)}
      <div><dt>{label(payout < 0 ? "Clawback due" : "Net merchant payout")}</dt><dd>{statementMoney(payout)}</dd></div></dl>
  </dialog>;
}

export function MerchantStatementHistory({ label, revision, children }: { label: Label; revision: number; children: ReactNode }) {
  const [batches, setBatches] = useState<StatementBatch[]>();
  const [statement, setStatement] = useState<MerchantStatement>();
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const lock = useRef(false);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    void merchantReport<StatementBatch[]>("statements", {}, controller.signal)
      .then(data => { if (!controller.signal.aborted) setBatches(data); })
      .catch(err => { if (!controller.signal.aborted) setError(err.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [revision]);

  async function act(action: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setWorking(true);
    setError("");
    try { await action(); }
    catch (failure) { setError(failure instanceof Error ? failure.message : label("Try again.")); }
    finally { lock.current = false; setWorking(false); }
  }

  const get = (id: string) => merchantReport<MerchantStatement>("statement", { id });
  const save = async (document: MerchantStatement) => {
    const { downloadMerchantStatement } = await import("./merchantStatementPdf");
    await downloadMerchantStatement(document);
  };
  const open = (id: string) => void act(async () => setStatement(await get(id)));
  const download = (id: string) => void act(async () => save(statement?.id === id ? statement : await get(id)));

  return <div className="space-y-4">
    <section className="merchant-panel space-y-3">
      <h3 className="merchant-heading">{label("My Settlement Statements")}</h3>
      {error && <p role="alert" className="merchant-error">{error}</p>}
      {loading ? <p role="status" className="merchant-muted">{label("Loading statements…")}</p>
        : batches?.length ? <div className="merchant-table-wrap" tabIndex={0} aria-label={label("Scrollable records table")}>
          <table className="merchant-table"><thead><tr>{["Statement ID","Date","Parcels","Net payout","Paid","Outstanding","Status","PDF"].map(title => <th key={title} scope="col">{label(title)}</th>)}</tr></thead>
            <tbody>{batches.map(batch => <tr key={batch.id}>
              <td><button type="button" className="merchant-link" disabled={working} onClick={() => open(batch.id)}>{batch.batch_number}</button></td>
              <td>{statementDate(batch.created_at)}</td><td>{batch.parcel_count}</td><td>{statementMoney(batch.batch_net_payable)}</td>
              <td>{statementMoney(batch.paid_amount)}</td><td>{statementMoney(batch.outstanding_amount)}</td><td><MerchantStatus value={batch.status} label={label}/></td>
              <td><button type="button" className="merchant-button" disabled={working} aria-label={`${label("Download PDF")} ${batch.batch_number}`} onClick={() => download(batch.id)}><Download size={14}/>PDF</button></td>
            </tr>)}</tbody></table>
        </div> : !error && <p className="merchant-muted">{label("No settlement batches are available.")}</p>}
      {working && <p role="status" className="merchant-muted">{label("Preparing statement…")}</p>}
    </section>
    {statement && <StatementDialog statement={statement} label={label} onClose={() => setStatement(undefined)} download={() => download(statement.id)} busy={working} error={error} />}
    {children}
  </div>;
}
