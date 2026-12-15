import { useEffect, useState, type FormEvent } from "react";
import { supabase } from "@/integrations/supabase/client";
import { parcelActivityBilingual } from "./merchantPortalLanguage";

const outcomes = ["DELIVERED", "FAILED", "HANDED_TO_PARTNER", "RTO", "POSTPONED", "NO_ATTEMPT"];
const exceptions = [
  "PHONE_OFF", "NOT_ANSWERING", "RECIPIENT_ABSENT", "RECIPIENT_REFUSED",
  "ADDRESS_INCORRECT", "CUSTOMER_REQUESTED_POSTPONEMENT", "OTHER_CUSTOMER_EXCEPTION",
];
const display = (value: string) => value.replaceAll("_", " ");
const today = () => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Yangon", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date());
  return ["year", "month", "day"].map(type => parts.find(part => part.type === type)?.value).join("-");
};

type Activity = {
  delivery_way_id: string;
  activity_date: string;
  happened_at: string;
  outcome: string;
  source: string;
  provider: string | null;
  merchant_message: string | null;
  customer_exception: string | null;
  merchant_decision: string | null;
  merchant_response: string | null;
  revision: number;
};

type Pending = Pick<Activity, "delivery_way_id" | "activity_date" | "merchant_message" | "customer_exception" | "revision">;
type Report = { items: Activity[]; total: number; pending: Pending[] };
type StaffParcel = {
  way_id: string;
  merchant_code: string;
  branch: string | null;
  update: Activity | null;
  rider_alerted?: boolean;
  rider_attempts?: { created_at: string; result_status: string; reason: string | null }[];
  operation_replies?: { sent_at: string; message: string }[];
};

async function activityCall<T>(action: string, payload: Record<string, string | number>, signal?: AbortSignal) {
  let request = supabase.rpc("be_daily_merchant_parcel_activity" as never, {
    p_action: action, p_payload: payload,
  } as never);
  if (signal) request = request.abortSignal(signal);
  const { data, error } = await request;
  if (error) throw new Error(error.message);
  return data as unknown as T;
}

const errorText = (error: unknown) => error instanceof Error ? error.message : "Unable to load parcel activity.";

export function MerchantDailyActivities({ label, revision, onOpenPhotos }: {
  label: (value: string) => string;
  revision: number;
  onOpenPhotos: (way: string) => void;
}) {
  const [date, setDate] = useState(today);
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<Report>();
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [selected, setSelected] = useState<Pending>();
  const [response, setResponse] = useState("");
  const [sending, setSending] = useState(false);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setResult(undefined);
    setError("");
    void activityCall<Report>("report", { date, page }, controller.signal).then(data => {
      if (!controller.signal.aborted) setResult(data);
    }).catch(error => {
      if (!controller.signal.aborted) setError(errorText(error));
    });
    return () => controller.abort();
  }, [date, page, revision, refresh]);

  async function answer(decision: "CONFIRMED" | "DISPUTED") {
    if (!selected) return;
    setSending(true);
    setError("");
    try {
      await activityCall("respond", {
        date: selected.activity_date, way_id: selected.delivery_way_id,
        revision: selected.revision, decision, message: response,
      });
      setSelected(undefined);
      setRefresh(value => value + 1);
    } catch (error) {
      setError(errorText(error));
    } finally {
      setSending(false);
    }
  }

  async function exportActivity() {
    if (exporting) return;
    setExporting(true);
    setError("");
    try {
      const [xlsx, { buildParcelActivityWorkbook }, { findComplaintPhoto }] = await Promise.all([
        import("xlsx"), import("@/lib/parcelActivityWorkbook"), import("@/lib/parcelActivityPhotos"),
      ]);
      const items: Activity[] = [];
      for (let exportPage = 1; ; exportPage++) {
        const report = await activityCall<Report>("report", { date, page: exportPage });
        items.push(...report.items);
        if (exportPage * 100 >= report.total || report.items.length < 100) break;
      }
      const rows = [];
      // Limit simultaneous downloads so large reports do not flood the photo archive.
      for (let index = 0; index < items.length; index += 4) {
        rows.push(...await Promise.all(items.slice(index, index + 4).map(async item => {
          const pending = !!item.customer_exception && !item.merchant_decision;
          const evidence = pending ? await findComplaintPhoto(item.delivery_way_id, item.activity_date).catch(() => ({
            kind: null, photo: undefined, unavailable: true,
          })) : undefined;
          const photoStatus = !evidence ? "" : evidence.kind === "DELIVERY" ? parcelActivityBilingual("Delivery proof")
            : evidence.kind === "PICKUP" ? parcelActivityBilingual("Pickup photo")
            : parcelActivityBilingual(evidence.unavailable ? "Photo could not be loaded" : "No archived photo");
          return {
            cells: [
              item.activity_date, item.delivery_way_id,
              item.source === "Customer Service" ? "" : new Intl.DateTimeFormat("en-GB", {
                timeStyle: "short", timeZone: "Asia/Yangon", hour12: false,
              }).format(new Date(item.happened_at)),
              parcelActivityBilingual(item.outcome), item.provider ?? "", parcelActivityBilingual(item.source),
              [item.customer_exception && parcelActivityBilingual(item.customer_exception), item.merchant_message].filter(Boolean).join("\n"),
              pending ? parcelActivityBilingual("Awaiting confirmation") : [item.merchant_decision && parcelActivityBilingual(item.merchant_decision), item.merchant_response].filter(Boolean).join("\n"),
              photoStatus, "",
            ],
            photo: evidence?.photo,
          };
        })));
      }
      const headers = ["Activity date", "Way ID", "Time", "Outcome", "Branch or provider", "Source", "Update", "Confirmation", "Photo evidence", "Parcel photo"].map(parcelActivityBilingual);
      const bytes = buildParcelActivityWorkbook(xlsx, headers, rows);
      const url = URL.createObjectURL(new Blob([Uint8Array.from(bytes)], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `Britium-Daily-Parcel-Activity-EN-MY-${date}.xlsx`;
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      setError(errorText(error));
    } finally {
      setExporting(false);
    }
  }

  return <section className="merchant-panel space-y-4">
    <h2 className="text-lg font-semibold">{label("Daily parcel activity")}</h2>
    <div className="flex flex-wrap items-end gap-3">
      <label>{label("Activity date")} <input type="date" value={date} max={today()} required disabled={exporting}
        onChange={event => { if (event.target.value) { setDate(event.target.value); setPage(1); } }} /></label>
      <button className="merchant-button" type="button" onClick={() => setRefresh(value => value + 1)}>{label("Refresh")}</button> 
      <button className="merchant-button" type="button" disabled={exporting || !result?.total} onClick={() => void exportActivity()}>
        {label(exporting ? "Preparing Excel…" : "Export Excel with photos")}
      </button>
    </div>
    {error && <p role="alert">{error}</p>}
    {!result && !error && <p role="status">{label("Loading parcel activity…")}</p>}
    {!!result?.pending.length && <section className="space-y-2">
      <h3 className="font-semibold">{label("Exceptions awaiting your confirmation")}</h3>
      <ul className="space-y-2">{result.pending.map(item => <li key={item.delivery_way_id + item.activity_date}>
        <button type="button" className="merchant-button" disabled={sending} onClick={() => { setSelected(item); setResponse(""); }}>
          {item.delivery_way_id} · {item.activity_date} · {display(item.customer_exception ?? "")}
        </button>
      </li>)}</ul>
    </section>}
    {selected && <div className="space-y-2 rounded border p-3">
      <p><strong>{selected.delivery_way_id}</strong> · {selected.merchant_message}</p>
      <label className="block">{label("Response")}
        <textarea className="block w-full" value={response} maxLength={1000} onChange={event => setResponse(event.target.value)} />
      </label>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="merchant-button merchant-primary" disabled={sending} onClick={() => void answer("CONFIRMED")}>{label("Confirm exception")}</button>
        <button type="button" className="merchant-button" disabled={sending || !response.trim()} onClick={() => void answer("DISPUTED")}>{label("Dispute exception")}</button>
        <button type="button" className="merchant-button" disabled={sending} onClick={() => onOpenPhotos(selected.delivery_way_id)}>{label("View parcel photos")}</button>
        <button type="button" className="merchant-button" disabled={sending} onClick={() => setSelected(undefined)}>{label("Cancel")}</button>
      </div>
    </div>}
    {result && (result.items.length ? <>
      <div className="overflow-x-auto">
        <table className="w-full text-left">
          <thead><tr>{["Way ID", "Time", "Outcome", "Branch or provider", "Source", "Update"].map(title =>
            <th key={title} scope="col" className="p-2">{label(title)}</th>)}</tr></thead>
          <tbody>{result.items.map(item => <tr key={[item.delivery_way_id, item.source, item.outcome].join(":")} className="border-t">
            <td className="p-2">{item.delivery_way_id}</td>
            <td className="p-2">{item.source === "Customer Service" ? item.activity_date : new Intl.DateTimeFormat(undefined, { timeStyle: "short", timeZone: "Asia/Yangon" }).format(new Date(item.happened_at))}</td>
            <td className="p-2">{display(item.outcome)}</td>
            <td className="p-2">{item.provider ?? "—"}</td>
            <td className="p-2">{label(item.source)}</td>
            <td className="p-2">{item.merchant_message ?? "—"}{item.merchant_decision && <p>{display(item.merchant_decision)}{item.merchant_response && ` · ${item.merchant_response}`}</p>}</td>
          </tr>)}</tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="merchant-button" disabled={page === 1} onClick={() => setPage(value => value - 1)}>{label("Previous")}</button>
        <span>{page} / {Math.ceil(result.total / 100)}</span>
        <button type="button" className="merchant-button" disabled={page * 100 >= result.total} onClick={() => setPage(value => value + 1)}>{label("Next")}</button>
      </div>
    </> : <p>{label("No activity was recorded for this date.")}</p>)}
  </section>;
}

export function CustomerServiceDailyActivity() {
  const [date, setDate] = useState(today);
  const [way, setWay] = useState("");
  const [parcel, setParcel] = useState<StaffParcel>();
  const [outcome, setOutcome] = useState("");
  const [provider, setProvider] = useState("");
  const [exception, setException] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [notifyRider, setNotifyRider] = useState(false);
  const [inbox, setInbox] = useState<{id:string; delivery_way_id:string; activity_date:string; merchant_code:string; message:string}[]>([]);
  const [inboxError, setInboxError] = useState("");
  const [inboxRefresh, setInboxRefresh] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    void activityCall<{items: typeof inbox}>("cs_replies", {}, controller.signal).then(result => {
      if (!controller.signal.aborted) { setInbox(result.items); setInboxError(""); }
    }).catch(error => {
      if (!controller.signal.aborted) setInboxError(errorText(error));
    });
    return () => controller.abort();
  }, [inboxRefresh]);

  function populate(current: StaffParcel) {
    setParcel(current);
    setOutcome(current.update?.outcome ?? "");
    setProvider(current.update?.provider ?? current.branch ?? "");
    setException(current.update?.customer_exception ?? "");
    setMessage(current.update?.merchant_message ?? "");
  }

  async function search(reference: string, activityDate: string) {
    setBusy(true);
    setError("");
    setNotice("");
    setParcel(undefined);
    try {
      setNotifyRider(false);
      populate(await activityCall<StaffParcel>("cs_lookup", { date: activityDate, way_id: reference }));
    } catch (error) {
      setError(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!parcel) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const saved = await activityCall<StaffParcel>("cs_save", {
        date, way_id: parcel.way_id, outcome, provider, exception, message, notify_rider: String(notifyRider), revision: parcel.update?.revision ?? 0,
      });
      populate(saved);
      setNotice(saved.rider_alerted === true ? "Published to the merchant and sent to the assigned field team."
        : saved.rider_alerted === false ? "Published to the merchant. No active assignee was found for the rider alert."
        : "Saved to the merchant’s daily report.");
      setNotifyRider(false);
    } catch (error) {
      setError(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  const field = "rounded border border-slate-500 bg-slate-900 p-2 text-slate-100";
  return <section className="my-4 space-y-3 rounded-lg border border-slate-600 p-4">
    <h2 className="text-lg font-semibold">Daily merchant activity / ကုန်သည်အတွက် နေ့စဉ်ပို့ဆောင်မှု</h2>
    <details className="space-y-2 rounded-lg border border-slate-600 p-3">
      <summary className="cursor-pointer font-semibold">Merchant reply inbox / ကုန်သည်ပြန်စာများ</summary>
      <button type="button" className={field} onClick={() => setInboxRefresh(value => value + 1)}>Refresh replies</button>
      {inboxError && <p role="alert">{inboxError}</p>}
      {!inboxError && !inbox.length && <p>No recent replies in your territory.</p>}
      {inbox.map(item => <div key={item.id} className="border-t border-slate-600 pt-2">
        <button type="button" className="text-sky-300 underline" disabled={busy} onClick={() => {
          setWay(item.delivery_way_id);
          setDate(item.activity_date);
          void search(item.delivery_way_id, item.activity_date);
        }}>{item.delivery_way_id}</button> · {item.merchant_code} · {item.activity_date}
        <p className="break-words">{item.message}</p>
      </div>)}
    </details>
    <form onSubmit={event => { event.preventDefault(); void search(way, date); }} className="flex flex-wrap items-end gap-3">
      <label className="grid gap-1">Activity date <input className={field} type="date" required max={today()} value={date} disabled={busy}
        onChange={event => { setDate(event.target.value); setParcel(undefined); }} /></label>
      <label className="grid gap-1">Way ID <input className={field} value={way} required maxLength={120} disabled={busy}
        onChange={event => { setWay(event.target.value); setParcel(undefined); }} /></label>
      <button type="submit" className={field} disabled={busy || !way.trim()}>Find parcel</button>
    </form>
    {parcel && <form onSubmit={save} className="space-y-3">
      <p>{parcel.way_id} · {parcel.merchant_code}{parcel.branch && ` · ${parcel.branch}`}</p>
      <div className="flex flex-wrap items-end gap-3">
        <label className="grid gap-1">Outcome <select className={field} required value={outcome} disabled={busy}
          onChange={event => { setOutcome(event.target.value); if (["DELIVERED","HANDED_TO_PARTNER"].includes(event.target.value)) setException(""); }}>
          <option value="">Select outcome</option>
          {outcomes.map(item => <option key={item} value={item}>{display(item)}</option>)}
        </select></label>
        <label className="grid gap-1">Branch or provider <input className={field} maxLength={100} value={provider} disabled={busy}
          onChange={event => setProvider(event.target.value)} /></label>
        <label className="grid gap-1">Customer exception requiring merchant confirmation
          <select className={field} value={exception} disabled={busy || !outcome || ["DELIVERED","HANDED_TO_PARTNER"].includes(outcome)}
            onChange={event => setException(event.target.value)}>
            <option value="">No confirmation required</option>
            {exceptions.map(item => <option key={item} value={item}>{display(item)}</option>)}
          </select>
        </label>
      </div>
      <label className="grid gap-1">Message visible to merchant
        <textarea className={field} maxLength={1000} required value={message} disabled={busy} onChange={event => setMessage(event.target.value)} />
      </label>
      {Boolean(parcel.rider_attempts?.length) && <section className="space-y-1">
        <h3 className="font-semibold">Recent rider delivery attempts</h3>
        {parcel.rider_attempts?.map((attempt,index)=><p key={attempt.created_at+index} className="break-words text-sm">
          {new Date(attempt.created_at).toLocaleString("en-GB",{timeZone:"Asia/Yangon"})} · {display(attempt.result_status)} {attempt.reason && ` · ${attempt.reason}`}
        </p>)}
      </section>}
      {Boolean(parcel.operation_replies?.length) && <section className="space-y-1">
        <h3 className="font-semibold">Merchant replies</h3>
        {parcel.operation_replies?.map((reply,index)=><p key={reply.sent_at+index} className="break-words text-sm">
          {new Date(reply.sent_at).toLocaleString("en-GB",{timeZone:"Asia/Yangon"})} · {reply.message}
        </p>)}
      </section>}
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={notifyRider} disabled={busy} onChange={event=>setNotifyRider(event.target.checked)} />
        Also alert the assigned rider or driver
      </label>
      {parcel.update?.merchant_decision && <p>Merchant response: {display(parcel.update.merchant_decision)} {parcel.update.merchant_response}</p>}
      <button type="submit" className={field} disabled={busy || !message.trim()}>Publish merchant update</button>
    </form>}
    {error && <p role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
  </section>;
}

type OperationAlert = Activity & { can_call: boolean; latest_reply?: string };
export function MerchantOperationNotifications({ label, onOpenWay, onOpenPhotos }: {
  label: (value: string) => string;
  onOpenWay: (way: string) => void;
  onOpenPhotos: (way: string) => void;
}) {
  const [items, setItems] = useState<OperationAlert[]>();
  const [selected, setSelected] = useState<OperationAlert>();
  const [message, setMessage] = useState("");
  const [phone, setPhone] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [busy, setBusy] = useState(false);

  async function request<T>(action: string, payload: Record<string, string> = {}, signal?: AbortSignal): Promise<T> {
    let call = supabase.rpc("be_merchant_operation_notifications" as never, { p_action: action, p_payload: payload } as never);
    if (signal) call = call.abortSignal(signal);
    const { data, error } = await call;
    if (error) throw new Error(error.message);
    return data as unknown as T;
  }

  useEffect(() => {
    const controller = new AbortController();
    const load = () => void request<{items: OperationAlert[]}>("list", {}, controller.signal)
      .then(result => {
        if (!controller.signal.aborted) { setItems(result.items); setError(""); }
      })
      .catch(error => {
        if (!controller.signal.aborted) setError(errorText(error));
      });
    load();
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") load(); }, 45000);
    return () => { window.clearInterval(timer); controller.abort(); };
  }, [refresh]);

  function open(item: OperationAlert) {
    setSelected(item);
    setMessage("");
    setPhone("");
    setNotice("");
    setError("");
  }

  async function act(action: "reply" | "phone" | "CONFIRMED" | "DISPUTED") {
    if (!selected || busy) return;
    setBusy(true);
    setNotice("");
    setError("");
    const reference = { way_id: selected.delivery_way_id, date: selected.activity_date };
    try {
      if (action === "phone") {
        const result = await request<{phone: string}>("phone", reference);
        setPhone(result.phone);
        return;
      }
      if (action === "reply") await request("reply", { ...reference, message });
      else await activityCall("respond", { ...reference, revision: selected.revision, decision: action, message });
      setSelected(undefined);
      setNotice(label(action === "reply" ? "Reply sent to Customer Service." : "Exception response saved."));
      setRefresh(value => value + 1);
    } catch (error) {
      setError(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  return <section className="merchant-panel space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-lg font-semibold">{label("Operations notifications")}</h2>
      <button className="merchant-button" type="button" disabled={busy} onClick={() => setRefresh(value => value + 1)}>{label("Refresh")}</button>
    </div>
    {error && <p role="alert" className="merchant-error">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {!items && !error && <p role="status">{label("Loading parcel activity…")}</p>}
    {items?.length === 0 && <p>{label("No operations notifications.")}</p>}
    {selected && <section className="space-y-3 rounded-lg border border-slate-500 p-3" aria-label={label("Response")}>
      <h3 className="font-bold">{selected.delivery_way_id} · {label(display(selected.outcome))}</h3>
      <p>{selected.merchant_message || (selected.customer_exception && label(display(selected.customer_exception)))}</p>
      {selected.latest_reply && <p className="merchant-muted">{label("Latest reply")}: {selected.latest_reply}</p>}
      <label className="block">{label("Response")}
        <textarea className="mt-1 block w-full" value={message} maxLength={1000} disabled={busy}
          onChange={event => setMessage(event.target.value)} />
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <button className="merchant-button merchant-primary" type="button" disabled={busy || !message.trim()} onClick={() => void act("reply")}>{label("Send reply")}</button>
        {selected.source === "Customer Service" && selected.customer_exception && !selected.merchant_decision && <>
          <button className="merchant-button" type="button" disabled={busy} onClick={() => void act("CONFIRMED")}>{label("Confirm exception")}</button>
          <button className="merchant-button" type="button" disabled={busy || !message.trim()} onClick={() => void act("DISPUTED")}>{label("Dispute exception")}</button>
        </>}
        {selected.can_call && (phone
          ? <a className="merchant-button" href={"tel:" + phone}>{label("Call recipient")}</a>
          : <button className="merchant-button" type="button" disabled={busy} onClick={() => void act("phone")}>{label("Show call link")}</button>)}
        <button className="merchant-button" type="button" disabled={busy} onClick={() => setSelected(undefined)}>{label("Cancel")}</button>
      </div>
    </section>}
    <ul className="grid gap-2">
      {items?.map(item => <li key={item.delivery_way_id + ":" + item.activity_date}
        className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-600 p-3">
        <div className="min-w-0">
          <p className="text-sm merchant-muted">{item.activity_date} · {label(item.source)}</p>
          <p className="font-semibold">{item.delivery_way_id} · {label(display(item.outcome))}</p>
          {item.merchant_message && <p className="break-words">{item.merchant_message}</p>}
          {item.customer_exception && <p className="text-sm">{label(display(item.customer_exception))}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          <button className="merchant-button" type="button" disabled={busy} onClick={() => open(item)}>{label("Reply or call")}</button>
          <button className="merchant-button" type="button" disabled={busy} onClick={() => onOpenWay(item.delivery_way_id)}>{label("Open Way")}</button>
          <button className="merchant-button" type="button" disabled={busy} onClick={() => onOpenPhotos(item.delivery_way_id)}>{label("View parcel photos")}</button>
        </div>
      </li>)}
    </ul>
  </section>;
}
