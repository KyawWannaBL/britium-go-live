import { useEffect, useState, type FormEvent } from "react";
import { supabase } from "@/integrations/supabase/client";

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
  manual_way_ids?: string[];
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

type Pending = Pick<Activity, "delivery_way_id" | "manual_way_ids" | "activity_date" | "merchant_message" | "customer_exception" | "revision">;
type Report = { items: Activity[]; total: number; pending: Pending[] };
type StaffParcel = {
  way_id: string;
  manual_way_ids?: string[];
  merchant_code: string;
  branch: string | null;
  update: Activity | null;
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

export function MerchantDailyActivities({ label, revision }: { label: (value: string) => string; revision: number }) {
  const [date, setDate] = useState(today);
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<Report>();
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [selected, setSelected] = useState<Pending>();
  const [response, setResponse] = useState("");
  const [sending, setSending] = useState(false);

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

  return <section className="merchant-panel space-y-4">
    <h2 className="text-lg font-semibold">{label("Daily parcel activity")}</h2>
    <div className="flex flex-wrap items-end gap-3">
      <label>{label("Activity date")} <input type="date" value={date} max={today()} required
        onChange={event => { if (event.target.value) { setDate(event.target.value); setPage(1); } }} /></label>
      <button className="merchant-button" type="button" onClick={() => setRefresh(value => value + 1)}>{label("Refresh")}</button>
    </div>
    {error && <p role="alert">{error}</p>}
    {!result && !error && <p role="status">{label("Loading parcel activity…")}</p>}
    {!!result?.pending.length && <section className="space-y-2">
      <h3 className="font-semibold">{label("Exceptions awaiting your confirmation")}</h3>
      <ul className="space-y-2">{result.pending.map(item => <li key={item.delivery_way_id + item.activity_date}>
        <button type="button" className="merchant-button" disabled={sending} onClick={() => { setSelected(item); setResponse(""); }}>
          {item.delivery_way_id}{item.manual_way_ids?.length ? " (" + item.manual_way_ids.join(", ") + ")" : ""} · {item.activity_date} · {display(item.customer_exception ?? "")}
        </button>
      </li>)}</ul>
    </section>}
    {selected && <div className="space-y-2 rounded border p-3">
      <p><strong>{selected.delivery_way_id}</strong>{selected.manual_way_ids?.length ? " (" + selected.manual_way_ids.join(", ") + ")" : ""} · {selected.merchant_message}</p>
      <label className="block">{label("Response")}
        <textarea className="block w-full" value={response} maxLength={1000} onChange={event => setResponse(event.target.value)} />
      </label>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="merchant-button merchant-primary" disabled={sending} onClick={() => void answer("CONFIRMED")}>{label("Confirm exception")}</button>
        <button type="button" className="merchant-button" disabled={sending || !response.trim()} onClick={() => void answer("DISPUTED")}>{label("Dispute exception")}</button>
        <button type="button" className="merchant-button" disabled={sending} onClick={() => setSelected(undefined)}>{label("Cancel")}</button>
      </div>
    </div>}
    {result && (result.items.length ? <>
      <div className="overflow-x-auto">
        <table className="w-full text-left">
          <thead><tr>{["System Way ID", "Manual Way ID", "Time", "Outcome", "Branch or provider", "Source", "Update"].map(title =>
            <th key={title} scope="col" className="p-2">{label(title)}</th>)}</tr></thead>
          <tbody>{result.items.map(item => <tr key={[item.delivery_way_id, item.source, item.outcome].join(":")} className="border-t">
            <td className="p-2">{item.delivery_way_id}</td>
            <td className="p-2">{item.manual_way_ids?.join(", ") || "—"}</td>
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

  function populate(current: StaffParcel) {
    setParcel(current);
    setOutcome(current.update?.outcome ?? "");
    setProvider(current.update?.provider ?? current.branch ?? "");
    setException(current.update?.customer_exception ?? "");
    setMessage(current.update?.merchant_message ?? "");
  }

  async function search(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    setParcel(undefined);
    try {
      populate(await activityCall<StaffParcel>("cs_lookup", { date, way_id: way }));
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
      populate(await activityCall<StaffParcel>("cs_save", {
        date, way_id: parcel.way_id, outcome, provider, exception, message, revision: parcel.update?.revision ?? 0,
      }));
      setNotice("Saved to the merchant’s daily report.");
    } catch (error) {
      setError(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  const field = "rounded border border-slate-500 bg-slate-900 p-2 text-slate-100";
  return <section className="my-4 space-y-3 rounded-lg border border-slate-600 p-4">
    <h2 className="text-lg font-semibold">Daily merchant activity / ကုန်သည်အတွက် နေ့စဉ်ပို့ဆောင်မှု</h2>
    <form onSubmit={search} className="flex flex-wrap items-end gap-3">
      <label className="grid gap-1">Activity date <input className={field} type="date" required max={today()} value={date} disabled={busy}
        onChange={event => { setDate(event.target.value); setParcel(undefined); }} /></label>
      <label className="grid gap-1">System or manual Way ID <input className={field} value={way} required maxLength={120} disabled={busy}
        onChange={event => { setWay(event.target.value); setParcel(undefined); }} /></label>
      <button type="submit" className={field} disabled={busy || !way.trim()}>Find parcel</button>
    </form>
    {parcel && <form onSubmit={save} className="space-y-3">
      <p>{parcel.way_id} · Manual Way ID: {parcel.manual_way_ids?.join(", ") || "—"} · {parcel.merchant_code}{parcel.branch && ` · ${parcel.branch}`}</p>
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
      {parcel.update?.merchant_decision && <p>Merchant response: {display(parcel.update.merchant_decision)} {parcel.update.merchant_response}</p>}
      <button type="submit" className={field} disabled={busy || !message.trim()}>Publish merchant update</button>
    </form>}
    {error && <p role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
  </section>;
}
