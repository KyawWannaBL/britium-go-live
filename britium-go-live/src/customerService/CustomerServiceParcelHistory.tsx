import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

type ParcelEvent = { id: string; at: string; source: string; status: string | null; note: string | null };
type HistoryPage = { ok: true; delivery_way_id: string; events: ParcelEvent[]; has_more: boolean };

const dateTime = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Yangon", dateStyle: "medium", timeStyle: "medium", hourCycle: "h23",
});
const buttonStyle = "rounded-lg border border-sky-700 px-3 py-1.5 text-sm font-semibold text-sky-100 disabled:opacity-50";
const pageSize = 100;

export function CustomerServiceParcelHistory({ wayId }: { wayId: string }) {
  const [query, setQuery] = useState({ offset: 0 });
  const [result, setResult] = useState<HistoryPage>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const request = new AbortController();

    async function load() {
      setLoading(true);
      setError("");
      try {
        const { data, error: failure } = await supabase.rpc("be_cs_parcel_activity_history_v1", {
          p_way: wayId,
          p_offset: query.offset,
        }).abortSignal(request.signal);
        if (request.signal.aborted) return;
        if (failure) throw failure;
        const page = data as HistoryPage | null;
        if (!page?.ok || page.delivery_way_id !== wayId || !Array.isArray(page.events)) {
          throw new Error("Parcel history returned an unexpected response.");
        }
        setResult(page);
      } catch {
        if (!request.signal.aborted) {
          setResult(undefined);
          setError("Could not load this parcel’s history. Select Refresh history to try again.");
        }
      } finally {
        if (!request.signal.aborted) setLoading(false);
      }
    }

    void load();
    return () => request.abort();
  }, [wayId, query]);

  return <section id="cs-parcel-activity-history" aria-labelledby="cs-parcel-activity-title" className="mt-3 rounded-xl border border-[#2c4c64] bg-[#081b2c] p-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div>
        <h3 id="cs-parcel-activity-title" className="font-bold">Parcel history · {wayId}</h3>
        <p className="text-xs text-slate-300">Newest first · Myanmar time</p>
      </div>
      <button type="button" className={buttonStyle} disabled={loading} onClick={() => setQuery({ offset: 0 })}>Refresh history</button>
    </div>
    {loading && <p role="status" className="mt-3 text-slate-300">Loading parcel history…</p>}
    {error && <p role="alert" className="mt-3 text-red-200">{error}</p>}
    {!loading && result && (result.events.length > 0
      ? <ol className="mt-3 divide-y divide-[#2c4c64]">
        {result.events.map(event => <li key={event.id} className="py-2">
          <div className="flex flex-wrap justify-between gap-x-3 gap-y-1">
            <div><strong>{event.status || "Activity recorded"}</strong><span className="ml-2 text-xs text-sky-200">{event.source}</span></div>
            <time className="text-xs text-slate-300" dateTime={event.at}>{dateTime.format(new Date(event.at))}</time>
          </div>
          {event.note && <p className="mt-1 whitespace-pre-line text-sm text-slate-200">{event.note}</p>}
        </li>)}
      </ol>
      : <p role="status" className="mt-3 text-slate-300">No events found on this page.</p>)}
    {(query.offset > 0 || result?.has_more) && <div className="mt-3 flex flex-wrap gap-2">
      <button type="button" className={buttonStyle} disabled={loading || query.offset === 0} onClick={() => setQuery({ offset: query.offset - pageSize })}>Newer events</button>
      <button type="button" className={buttonStyle} disabled={loading || !result?.has_more} onClick={() => setQuery({ offset: query.offset + pageSize })}>Older events</button>
    </div>}
  </section>;
}
