import { useEffect, useState } from "react";
import { Camera, ChevronLeft, ChevronRight, Download, Pause, Play } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { loadParcelPhoto, saveParcelPhoto } from "@/lib/parcelPhotoDownload";

type Evidence = {
  photo_id: string;
  evidence_kind: "PICKUP" | "DELIVERY";
  photo_at: string;
  photo_ref: string;
  way_id: string | null;
  pickup_id: string | null;
  parcel_sequence: number | null;
  merchant_name: string | null;
  merchant_code: string | null;
};
type Label = (value: string) => string;
const identityLabel: Label = value => value;

type Filters = { from: string; through: string; merchant: string; reference: string; kind: string };

const batchSize = 20;
const field = "w-full rounded-lg border border-slate-600 bg-[#071524] px-3 py-2 text-slate-100";
const button = "inline-flex items-center justify-center gap-2 rounded-lg border border-sky-800 px-3 py-2 font-semibold text-sky-100 hover:bg-sky-900/50 disabled:opacity-40";
const localDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Yangon", year: "numeric", month: "2-digit", day: "2-digit" });
const localTime = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Yangon", dateStyle: "medium", timeStyle: "short" });

function defaultFilters(reference: string): Filters {
  return {
    from: reference ? "" : localDate.format(Date.now() - 29 * 86400000),
    through: reference ? "" : localDate.format(Date.now()),
    merchant: "", reference, kind: "",
  };
}

export function ParcelPhotoTabs({ label, viewingPhotos, onChange }: {
  label: string;
  viewingPhotos: boolean;
  onChange: (show: boolean) => void;
}) {
  return (
    <nav role="tablist" aria-label={label + " workspace"} className="mb-4 flex flex-wrap gap-2">
      <button type="button" role="tab" aria-selected={!viewingPhotos} className={`${button} ${!viewingPhotos ? "bg-sky-900/50" : ""}`} onClick={() => onChange(false)}>{label}</button>
      <button type="button" role="tab" aria-selected={viewingPhotos} className={`${button} ${viewingPhotos ? "bg-sky-900/50" : ""}`} onClick={() => onChange(true)}><Camera size={16}/> Parcel Photos</button>
    </nav>
  );
}

function PhotoSlide({ evidence, onStep, previous, next, playing, translate }: {
  evidence: Evidence;
  onStep: (direction: number) => void;
  previous: boolean;
  next: boolean;
  playing: boolean;
  translate: Label;
}) {
  const [state, setState] = useState<{ url: string; photo: Awaited<ReturnType<typeof loadParcelPhoto>> } | null>(null);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    let url = "";
    loadParcelPhoto(evidence.photo_ref).then(photo => {
      if (!active) return;
      url = URL.createObjectURL(photo.blob);
      setState({ url, photo });
    }).catch(() => {
      if (active) setError("This image could not be loaded. It may be unavailable in storage.");
    });
    return () => { active = false; if (url) URL.revokeObjectURL(url); };
  }, [evidence.photo_ref, retry]);

  useEffect(() => {
    if (!playing || !next || (!state && !error)) return;
    const timer = window.setTimeout(() => onStep(1), 4500);
    return () => window.clearTimeout(timer);
  }, [playing, next, state, error, onStep]);

  const reference = evidence.way_id ?? evidence.pickup_id ?? "Parcel";
  const label = translate(evidence.evidence_kind === "PICKUP" ? "Pickup photo" : "Delivery proof");

  return (
    <figure className="min-w-0 rounded-xl border border-slate-700 bg-[#081729]">
      <div
        className="relative grid min-h-56 place-items-center bg-[#030b16] p-4"
        tabIndex={0} aria-label="Photo viewer. Use left and right arrow keys to change photos."
        onKeyDown={event => {
          if (event.key === "ArrowLeft" && previous) { event.preventDefault(); onStep(-1); }
          if (event.key === "ArrowRight" && next) { event.preventDefault(); onStep(1); }
        }}
      >
        {state && !error && <img src={state.url} alt={`${label} · ${reference}`} className="max-h-[61vh] w-full object-contain" onError={() => setError("This image format cannot be previewed in this browser.")}/>}
        {!state && !error && <p role="status">{translate("Loading photo…")}</p>}
        {error && <p role="alert" className="text-sm text-amber-200">{translate(error)} {!state && <button className="underline" type="button" onClick={() => { setError(""); setRetry(value => value + 1); }}>{translate("Retry")}</button>}</p>}
      </div>
      <figcaption className="flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="min-w-0">
          <strong className="break-words">{reference} · {label}</strong>
          <div className="text-sm text-slate-300">
            {evidence.merchant_name || evidence.merchant_code || "Merchant unavailable"} · {localTime.format(new Date(evidence.photo_at))}
          </div>
          {evidence.pickup_id && <div className="text-xs text-slate-400">Pickup {evidence.pickup_id}{evidence.parcel_sequence ? ` · Parcel ${evidence.parcel_sequence}` : ""}</div>}
        </div>
        <button type="button" className={button} disabled={!state} onClick={() => {
          if (state) saveParcelPhoto(state.photo, [reference, evidence.parcel_sequence, evidence.evidence_kind.toLowerCase(), evidence.photo_id.split(":").pop()].filter(Boolean).join("-"));
        }}><Download size={16}/> {translate("Download photo")}</button>
      </figcaption>
    </figure>
  );
}

type MerchantOption = { merchant_code: string; merchant_name: string };

function MerchantMasterFilter({ value, onChange }: { value: string; onChange: (code: string) => void }) {
  const [options, setOptions] = useState<MerchantOption[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const { data, error } = await supabase.rpc("be_parcel_photo_merchant_options_v1").abortSignal(controller.signal);
        if (error) throw error;
        if (!controller.signal.aborted) setOptions((data ?? []) as MerchantOption[]);
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      }
    }
    void load();
    return () => controller.abort();
  }, [retry]);

  return (
    <div className="min-w-0">
      <label className="block text-sm">Merchant name or code
        <select className={field} value={value} onChange={event => onChange(event.target.value)} disabled={!options}>
          <option value="">All merchants</option>
          {options?.map(({ merchant_code, merchant_name }) => (
            <option value={merchant_code} key={merchant_code}>{merchant_code} · {merchant_name}</option>
          ))}
        </select>
      </label>
      {!options && !failed && <span role="status" className="text-xs text-slate-300">Loading merchant list…</span>}
      {failed && <p role="alert" className="text-xs text-amber-200">Merchant list could not be loaded.{" "}
        <button className="underline" type="button" onClick={() => { setFailed(false); setRetry(n => n + 1); }}>Retry</button>
      </p>}
      {options?.length === 0 && <p className="text-xs text-slate-300">No active merchants in Master Data.</p>}
    </div>
  );
}

export default function ParcelPhotoGallery({ initialReference = "", scope = "staff", branchCode, translate = identityLabel }: {
  initialReference?: string;
  scope?: "staff" | "merchant";
  branchCode?: string;
  translate?: Label;
}) {
  const [draft, setDraft] = useState(() => defaultFilters(initialReference));
  const [applied, setApplied] = useState(draft);
  const [page, setPage] = useState(0);
  const [requestedSlide, setRequestedSlide] = useState(0);
  const [result, setResult] = useState<{ rows: Evidence[]; more: boolean } | null>(null);
  const [error, setError] = useState("");
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    let active = true;
    async function search() {
      try {
        const filters = {
          p_from: applied.from || null,
          p_through: applied.through || null,
          p_reference: applied.reference.trim() || null,
          p_kind: applied.kind || null,
          p_offset: page * batchSize,
        };
        const staffFilters = { ...filters, p_merchant: applied.merchant.trim() || null };
        const { data, error } = scope === "merchant"
          ? await supabase.rpc("be_merchant_parcel_photos_v1", filters)
          : branchCode
            ? await supabase.rpc("be_branch_parcel_photo_gallery_v1", { ...staffFilters, p_branch: branchCode })
            : await supabase.rpc("be_parcel_photo_gallery_v1", staffFilters);
        if (error) throw error;
        const photos = (data ?? []) as Evidence[];
        if (active) setResult({ rows: photos.slice(0, batchSize), more: photos.length > batchSize });
      } catch {
        if (active) setError("Photos could not be loaded. Try again.");
      }
    }
    void search();
    return () => { active = false; };
  }, [applied, page, scope, branchCode]);

  const index = Math.min(requestedSlide, Math.max(0, (result?.rows.length ?? 1) - 1));
  const selected = result?.rows[index];
  const previous = index > 0 || page > 0;
  const next = !!result && (index + 1 < result.rows.length || result.more);
  const slideshowRunning = playing && next;

  function goToPage(value: number, slide: number) {
    setResult(null);
    setError("");
    setRequestedSlide(slide);
    setPage(value);
  }

  function step(direction: number) {
    if (!result) return;
    if (direction === -1 && index === 0 && page > 0) goToPage(page - 1, batchSize - 1);
    else if (direction === 1 && index + 1 === result.rows.length && result.more) goToPage(page + 1, 0);
    else setRequestedSlide(Math.max(0, Math.min(index + direction, result.rows.length - 1)));
  }

  function apply(filters: Filters) {
    setPlaying(false);
    goToPage(0, 0);
    setApplied({ ...filters });
  }

  return (
    <section aria-label="Parcel Photos" className="space-y-4 rounded-2xl border border-slate-700 bg-[#0b2236] p-4 text-slate-100">
      <h2 className="text-xl font-bold">{translate("Parcel Photos")}</h2>
      <form className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5" onSubmit={event => { event.preventDefault(); apply(draft); }}>
        <label className="text-sm">{translate("Photo from")} <input type="date" className={field} value={draft.from} max={draft.through || undefined} onChange={event => setDraft({ ...draft, from: event.target.value })}/></label>
        <label className="text-sm">{translate("Photo through")} <input type="date" className={field} value={draft.through} min={draft.from || undefined} onChange={event => setDraft({ ...draft, through: event.target.value })}/></label>
        {scope === "staff" && <MerchantMasterFilter value={draft.merchant} onChange={merchant => setDraft({ ...draft, merchant })} />}
        <label className="text-sm">{translate("Way ID or Pickup ID")} <input className={field} value={draft.reference} maxLength={100} onChange={event => setDraft({ ...draft, reference: event.target.value })}/></label>
        <label className="text-sm">{translate("Photo type")} <select className={field} value={draft.kind} onChange={event => setDraft({ ...draft, kind: event.target.value })}>
          <option value="">{translate("All types")}</option><option value="PICKUP">{translate("Pickup photo")}</option><option value="DELIVERY">{translate("Delivery proof")}</option>
        </select></label>
        <div className="col-span-full flex flex-wrap gap-2">
          <button className="rounded-lg bg-amber-400 px-4 py-2 font-bold text-slate-950" type="submit">{translate("Apply filters")}</button>
          <button className={button} type="button" onClick={() => { const all = { from: "", through: "", merchant: "", reference: "", kind: "" }; setDraft(all); apply(all); }}>{translate("Clear filters")}</button>
        </div>
      </form>

      {!result && !error && <p role="status">{translate("Loading photos…")}</p>}
      {error && <p role="alert" className="text-amber-200">{translate(error)} <button className="underline" type="button" onClick={() => { setError(""); setApplied({ ...applied }); }}>{translate("Retry")}</button></p>}
      {result && !selected && <p role="status">{translate("No photos match these filters.")}</p>}
      {selected && result && <>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span aria-live="polite" className="text-sm text-slate-300">{translate("Photo")} {page * batchSize + index + 1}</span>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={button} disabled={!previous} onClick={() => { setPlaying(false); step(-1); }}><ChevronLeft size={16}/> {translate("Previous")}</button>
            <button type="button" className={button} disabled={!next} onClick={() => { setPlaying(false); step(1); }}>{translate("Next")} <ChevronRight size={16}/></button>
            <button type="button" className={button} disabled={!next} onClick={() => setPlaying(!slideshowRunning)}>
              {slideshowRunning ? <Pause size={16}/> : <Play size={16}/>} {translate(slideshowRunning ? "Pause slideshow" : "Play slideshow")}
            </button>
          </div>
        </div>
        <div className="grid min-w-0 gap-3 lg:grid-cols-[minmax(0,1fr)_15rem]">
          <PhotoSlide key={selected.photo_id} evidence={selected} onStep={step} previous={previous} next={next} playing={slideshowRunning} translate={translate}/>
          <ol aria-label="Photos on this page" className="max-h-[30rem] space-y-1 overflow-y-auto rounded-xl bg-[#071524] p-2">
            {result.rows.map((photo, i) => <li key={photo.photo_id}>
              <button type="button" aria-current={i === index ? "true" : undefined} onClick={() => { setRequestedSlide(i); setPlaying(false); }}
                className={`w-full rounded-lg px-3 py-2 text-left text-sm [overflow-wrap:anywhere] ${i === index ? "bg-amber-400 text-slate-950" : "hover:bg-sky-950"}`}>
                <strong>{photo.way_id ?? photo.pickup_id ?? "Parcel photo"}</strong>
                <span className="block text-xs">{translate(photo.evidence_kind === "PICKUP" ? "Pickup" : "Delivery")} · {localTime.format(new Date(photo.photo_at))}</span>
              </button>
            </li>)}
          </ol>
        </div>
      </>}
    </section>
  );
}
