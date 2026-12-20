import { useMemo, useState, type FormEvent } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { TRANSFER_WAYPLAN_PARCEL_LIMIT } from "@/lib/transferWayplanBulkImport";
import ProviderTransferBulkLoad from "./ProviderTransferBulkLoad";

type Row = {
  canonical_delivery_way_id?: string;
  delivery_way_id: string;
  service_provider_code: string;
  provider_type?: string;
  provider_planning_gate: string;
  handover_origin_branch?: string;
  handover_location_code?: string;
  handover_location_name?: string;
  handoff_station_name?: string;
};

type Option = { code: string; label: string; type?: string; latitude?: number; longitude?: number };
type TransferOptions = { providers: Option[]; locations: Option[] };
type Capabilities = { draft_enabled: boolean; custody_enabled: boolean; mixed_trip_enabled: boolean };
type Group = { provider: string; branch: string; site: string; siteName: string; ids: string[] };

const readyGates = new Set([
  "PROVIDER_TRANSFER_SITE_VERIFIED_AWAITING_WAYPLAN",
  "BRANCH_TRANSFER_SITE_VERIFIED_AWAITING_WAYPLAN",
]);

const field = "mt-1 block min-h-10 w-full rounded bg-white px-2 text-slate-950";
const button = "rounded bg-cyan-700 px-3 py-2 font-semibold text-white disabled:opacity-50";
const providerLabel = (code: string) => code === "H.TERMINAL DROP-OFF" ? "ဂိတ်ချ" : code;
const emptyPickup = () => ({ pickupId: "", latitude: "", longitude: "", evidence: "" });

async function rpc<T>(name: string, args?: Record<string, unknown>): Promise<T> {
  // The provider-transfer RPCs are installed independently of the generated client types.
  const { data, error } = await supabase.rpc(name as never, args as never);
  const response = data as { ok?: boolean; error?: string } | null;
  if (error || response?.ok === false || data == null) {
    throw new Error(error?.message || response?.error || "Provider transfer request failed.");
  }
  return data as T;
}

export default function ProviderTransferPanel({ onDraftCreated }: { onDraftCreated?: () => void }) {
  const { role } = useAuth();
  const roleCode = role.toLowerCase().replaceAll("-", "_");
  const isSuperadmin = ["superadmin", "super_admin"].includes(roleCode);
  const isManager = isSuperadmin || ["operation_manager", "operations_manager"].includes(roleCode);
  const [rows, setRows] = useState<Row[]>([]);
  const [options, setOptions] = useState<TransferOptions>();
  const [flags, setFlags] = useState<Capabilities>();
  const [previewError, setPreviewError] = useState("");
  const [setupError, setSetupError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [groupKey, setGroupKey] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [vehicle, setVehicle] = useState("");
  const [driver, setDriver] = useState("");
  const [site, setSite] = useState({ provider: "", branch: "YGN", location: "", evidence: "" });
  const [newSite, setNewSite] = useState({ name: "", address: "", latitude: "", longitude: "" });
  const [release, setRelease] = useState({ draft: false, custody: false, mixed: false, evidence: "" });
  const [mixedWayplan, setMixedWayplan] = useState("");
  const [mixedSiteCode, setMixedSiteCode] = useState("");
  const [pickups, setPickups] = useState([emptyPickup()]);
  const [planningReason, setPlanningReason] = useState("");
  const [routeEvidence, setRouteEvidence] = useState("");
  const [staged, setStaged] = useState(false);
  const mixedSite = options?.locations.find(location => location.code === mixedSiteCode);
  const releaseNeedsEvidence = release.draft || release.custody || release.mixed;

  const groups = useMemo(() => {
    const result = new Map<string, Group>();
    for (const row of rows) {
      const { service_provider_code: provider, handover_origin_branch: branch, handover_location_code: site } = row;
      const id = row.canonical_delivery_way_id || row.delivery_way_id;
      if (!id || !readyGates.has(row.provider_planning_gate) || !provider || !branch || !site) continue;
      const key = JSON.stringify([provider, branch, site]);
      let group = result.get(key);
      if (!group) {
        group = { provider, branch, site, siteName: row.handover_location_name || site, ids: [] };
        result.set(key, group);
      }
      if (!group.ids.includes(id)) group.ids.push(id);
    }
    return result;
  }, [rows]);
  const [partner,setPartner]=useState("");
  const [waySearch,setWaySearch]=useState("");
  const [queue,setQueue]=useState("all");
  const [limit,setLimit]=useState(30);
  const transfers=rows.filter(r=>r.service_provider_code!=="BRITIUM");
  const partners=Array.from(new Set(transfers.map(r=>r.service_provider_code||"UNSET"))).sort();
  const matches=transfers.filter(r=>(!partner||(r.service_provider_code||"UNSET")===partner)
    && [r.delivery_way_id,r.canonical_delivery_way_id].some(id=>id?.toUpperCase().includes(waySearch.trim().toUpperCase())));
  const ready=matches.filter(r=>readyGates.has(r.provider_planning_gate)).length;
  const filtered=matches.filter(r=>queue==="all"||readyGates.has(r.provider_planning_gate)===(queue==="ready"));
  const group = groups.get(groupKey);
  const ids = selected.filter(id => group?.ids.includes(id));
  const hasUnavailableSelection = ids.length !== selected.length;
  const needsSite = rows.filter(row => ["NEEDS_PROVIDER_TRANSFER_WAYPLAN", "NEEDS_BRANCH_TRANSFER_WAYPLAN"].includes(row.provider_planning_gate));
  const unmatchedGates = needsSite.filter(row => row.provider_type === "TERMINAL" && row.handoff_station_name);

  async function refresh() {
    const [preview, configuration] = await Promise.allSettled([
      rpc<{ provider_transfer_preview?: boolean; rows?: Row[] }>("be_warehouse_provider_transfer_preview_v1"),
      Promise.all([
        rpc<Capabilities>("be_provider_transfer_capabilities_v1"),
        rpc<TransferOptions>("be_provider_transfer_site_options_v1"),
      ]),
    ]);
    if (preview.status === "fulfilled" && preview.value.provider_transfer_preview === true) {
      setRows(preview.value.rows || []);
      setPreviewError("");
    } else {
      setRows([]);
      setPreviewError(preview.status === "rejected" ? preview.reason.message : "Verified transfer preview unavailable.");
    }
    if (configuration.status === "fulfilled") {
      const [current, approvedOptions] = configuration.value;
      setFlags(current);
      setOptions(approvedOptions);
      setRelease(old => ({
        ...old, draft: current.draft_enabled, custody: current.custody_enabled, mixed: current.mixed_trip_enabled,
      }));
      setSetupError("");
    } else {
      setFlags(undefined);
      setOptions(undefined);
      setSetupError(configuration.reason.message);
    }
  }

  async function act(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setMessage("");
    try { await action(); }
    catch (error) { setMessage(error instanceof Error ? error.message : "Provider transfer request failed."); }
    finally { setBusy(false); }
  }

  function approveSite(event: FormEvent) {
    event.preventDefault();
    if (!window.confirm("Approve this physical site for the selected provider and origin branch?")) return;
    void act(async () => {
      if (site.location === "NEW") {
        await rpc("be_provider_transfer_register_site_v1", {
          p_provider_code: site.provider, p_origin_branch_code: site.branch,
          p_name: newSite.name.trim(), p_address: newSite.address.trim(),
          p_latitude: Number(newSite.latitude), p_longitude: Number(newSite.longitude),
          p_verification_note: site.evidence.trim(),
        });
        setNewSite({ name: "", address: "", latitude: "", longitude: "" });
      } else {
        await rpc("be_provider_handover_site_approve_v1", {
          p_provider_code: site.provider, p_origin_branch_code: site.branch,
          p_location_code: site.location, p_verification_note: site.evidence.trim(),
        });
      }
      setSite(old => ({ ...old, location: "", evidence: "" }));
      setMessage("Handover site approved.");
      await refresh();
    });
  }

  function applyRelease(event: FormEvent) {
    event.preventDefault();
    if (!window.confirm("Apply the provider-transfer release settings using the reviewed UAT evidence?")) return;
    void act(async () => {
      await rpc("be_provider_transfer_approve_release_v1", {
        p_draft: release.draft, p_custody: release.custody,
        p_mixed: release.mixed, p_evidence_ref: release.evidence.trim(),
      });
      setRelease(old => ({ ...old, evidence: "" }));
      setMessage("Release settings saved.");
      await refresh();
    });
  }

  function createDraft(event: FormEvent) {
    event.preventDefault();
    if (!group || !ids.length || hasUnavailableSelection || busy || !flags?.draft_enabled) return;
    if (!window.confirm(`Create a draft for ${ids.length} parcel(s) to ${providerLabel(group.provider)} at ${group.siteName}?`)) return;
    void act(async () => {
      const result = await rpc<{ wayplan_id: string }>("be_provider_transfer_wayplan_draft_v1", {
        p_request_id: crypto.randomUUID(), p_provider_code: group.provider, p_origin_branch_code: group.branch,
        p_handover_location_code: group.site, p_delivery_way_ids: ids, p_vehicle_code: vehicle.trim(),
        p_driver_code: driver.trim(),
      });
      setSelected([]);
      setMixedWayplan(result.wayplan_id);
      setMixedSiteCode(group.site);
      setPickups([emptyPickup()]);
      setPlanningReason("");
      setRouteEvidence("");
      setStaged(false);
      setMessage(`Draft ${result.wayplan_id} created. Send it for Supervisor review.`);
      onDraftCreated?.();
      await refresh();
    });
  }

  function stagePickups(event: FormEvent) {
    event.preventDefault();
    void act(async () => {
      await rpc("be_provider_transfer_add_pickups_v1", {
        p_wayplan_id: mixedWayplan.trim(),
        p_pickup_stops: pickups.map((pickup, index) => ({
          pickup_id: pickup.pickupId.trim(), sequence: index + 1,
          latitude: Number(pickup.latitude), longitude: Number(pickup.longitude),
          location_evidence_ref: pickup.evidence.trim(),
        })),
        p_reason: planningReason.trim(),
      });
      setStaged(true);
      setMessage("Pickup stops staged. Verify the ordered route before Supervisor submission.");
    });
  }

  function verifyMixedRoute(event: FormEvent) {
    event.preventDefault();
    if (!mixedSite || mixedSite.latitude == null || mixedSite.longitude == null) return;
    void act(async () => {
      await rpc("be_provider_transfer_review_mixed_route_v1", {
        p_wayplan_id: mixedWayplan.trim(),
        p_ordered_stops: [
          ...pickups.map((pickup, index) => ({
            sequence: index + 1, kind: "PICKUP", reference_id: pickup.pickupId.trim(),
            latitude: Number(pickup.latitude), longitude: Number(pickup.longitude),
          })),
          {
            sequence: pickups.length + 1, kind: "PROVIDER_HANDOVER", reference_id: mixedSite.code,
            latitude: mixedSite.latitude, longitude: mixedSite.longitude,
          },
        ],
        p_route_source: "OPERATOR_VERIFIED",
        p_evidence_ref: routeEvidence.trim(),
      });
      setMessage("Mixed route verified. Submit the draft for review in Supervisor Wayplan.");
    });
  }

  if (!isManager) return null;
  return <details className="mb-4 rounded-xl border border-slate-700 bg-[#0B2133] p-4"
    onToggle={event => { if (event.currentTarget.open && !flags && !busy) void act(refresh); }}>
    <summary className="cursor-pointer font-bold text-slate-100">Provider and branch handovers</summary>
    <div className="my-3 flex flex-wrap items-center gap-3">
      <button type="button" className={button} disabled={busy} onClick={() => void act(refresh)}>
        {busy ? "Working…" : "Refresh transfer queue"}
      </button>
      {flags && <span className="text-sm text-slate-300">
        Drafts {flags.draft_enabled ? "enabled" : "disabled"} · Custody {flags.custody_enabled ? "enabled" : "disabled"}
        {" · "}Mixed trips {flags.mixed_trip_enabled ? "enabled" : "disabled"}
      </span>}
    </div>
    {!previewError && rows.length>0 && <section className="mb-4 space-y-3 rounded-lg border border-slate-600 p-3">
      <h3 className="font-bold">Transfer register · လွှဲပြောင်းရန် စာရင်း</h3>
      <div className="flex flex-wrap gap-3">
      <label>Provider<select className={field} value={partner} onChange={e=>{setPartner(e.target.value);setLimit(30)}}>
        <option value="">All partners & branches</option>{partners.map(p=><option key={p} value={p}>{providerLabel(p)} ({transfers.filter(r=>(r.service_provider_code||"UNSET")===p).length})</option>)}</select></label>
      <label>Way ID<input className={field} value={waySearch} onChange={e=>{setWaySearch(e.target.value);setLimit(30)}} /></label>
      <label>Queue<select className={field} value={queue} onChange={e=>{setQueue(e.target.value);setLimit(30)}}><option value="all">All ({matches.length})</option><option value="ready">Ready ({ready})</option><option value="other">Other stages ({matches.length-ready})</option></select></label>
      </div>
      <p>Loaded rows only · Select a verified group to prepare a draft. Review all selected Ways before creating it.</p>
      <div className="overflow-auto max-h-96"><table className="w-full text-left text-sm"><thead><tr><th>Way ID</th><th>Provider</th><th>Branch / site</th><th>Next step</th></tr></thead>
      <tbody>{filtered.slice(0,limit).map((r,i)=>{
        const id=r.canonical_delivery_way_id||r.delivery_way_id;
        const k=JSON.stringify([r.service_provider_code,r.handover_origin_branch,r.handover_location_code]);
        return <tr key={id+":"+i} className="border-t border-slate-600"><td className="p-2">{id}</td><td>{providerLabel(r.service_provider_code||"UNSET")}</td><td>{r.handover_origin_branch} · {r.handover_location_name||r.handoff_station_name||"—"}</td>
        <td>{flags?.draft_enabled && readyGates.has(r.provider_planning_gate) && groups.get(k)?.ids.includes(id)
        ? <button type="button" disabled={busy} className={button} onClick={()=>{
          if(groupKey!==k&&selected.length&&!window.confirm("Switch provider group and clear the draft selection?"))return;
          setSelected(groupKey===k?Array.from(new Set([...selected,id])):[id]);
          if(groupKey!==k){setVehicle("");setDriver("");setGroupKey(k)}
          document.getElementById("be-provider-draft")?.scrollIntoView({block:"center"});
        }}>{groupKey===k&&ids.includes(id)?"Selected":"Add to draft"}</button>
        :(r.provider_planning_gate||"Check provider").replaceAll("_"," ")}</td></tr>
      })}</tbody></table></div>
      {!filtered.length && <p>No matching transfers in this queue.</p>}
      {filtered.length>limit&&<button type="button" className={button} onClick={()=>setLimit(n=>n+50)}>Show more</button>}
      </section>}
    {setupError && <p role="alert" className="mb-2 text-sm text-amber-300">{setupError}</p>}
    {previewError && <p role="alert" className="mb-2 text-sm text-amber-300">{previewError}</p>}
    {message && <p role="status" className="mb-2 text-sm text-cyan-200">{message}</p>}

    {options && <form onSubmit={approveSite} className="mb-4 grid gap-3 rounded border border-slate-700 p-3 sm:grid-cols-2">
      <h3 className="font-semibold sm:col-span-2">Approve a verified receiving site</h3>
      <label>Provider<select required className={field} value={site.provider} onChange={e => setSite({ ...site, provider: e.target.value })}>
        <option value="">Choose provider</option>
        {options.providers.map(p => <option key={p.code} value={p.code}>{p.type === "TERMINAL" ? providerLabel(p.code) : p.label}</option>)}
      </select></label>
      <label>Origin branch<select className={field} value={site.branch} onChange={e => setSite({ ...site, branch: e.target.value })}>
        <option value="YGN">Yangon</option><option value="MDY">Mandalay</option><option value="NPT">Naypyitaw</option>
      </select></label>
      <label>Physical receiving site<select required className={field} value={site.location} onChange={e => setSite({ ...site, location: e.target.value })}>
        <option value="">Choose a geocoded service location</option>
        <option value="NEW">Register a new receiving site</option>
        {options.locations.map(p => <option key={p.code} value={p.code}>{p.label} ({p.code})</option>)}
      </select></label>
      {site.location === "NEW" && <>
        <p className="text-sm text-slate-300 sm:col-span-2">
          Use the verified receiving address and map coordinates. For ဂိတ်ချ, enter the recorded gate name.
        </p>
        <label>Site name<input required className={field} value={newSite.name}
          onChange={e => setNewSite({ ...newSite, name: e.target.value })} /></label>
        <label>Physical address<input required className={field} value={newSite.address}
          onChange={e => setNewSite({ ...newSite, address: e.target.value })} /></label>
        <label>Latitude<input required type="number" min="9" max="29" step="any" className={field}
          value={newSite.latitude} onChange={e => setNewSite({ ...newSite, latitude: e.target.value })} /></label>
        <label>Longitude<input required type="number" min="92" max="102" step="any" className={field}
          value={newSite.longitude} onChange={e => setNewSite({ ...newSite, longitude: e.target.value })} /></label>
      </>}
      <label>Site verification reference<input required minLength={8} className={field} value={site.evidence}
        onChange={e => setSite({ ...site, evidence: e.target.value })} /></label>
      <button className={button} disabled={busy}>Approve site</button>
    </form>}

    {isSuperadmin && flags && <form onSubmit={applyRelease} className="mb-4 flex flex-wrap gap-3 rounded border border-slate-700 p-3">
      <h3 className="w-full font-semibold">Provider-transfer release</h3>
      <label><input type="checkbox" checked={release.draft} onChange={e => {
        const draft = e.target.checked;
        setRelease(old => ({ ...old, draft, mixed: draft && old.mixed }));
      }} /> Draft creation</label>
      <label><input type="checkbox" checked={release.custody} onChange={e => setRelease({ ...release, custody: e.target.checked })} /> Custody confirmation</label>
      <label><input type="checkbox" checked={release.mixed} disabled={!release.draft}
        onChange={e => setRelease({ ...release, mixed: e.target.checked })} /> Mixed trips</label>
      <label className="w-full">Reviewed UAT and rollback reference<input className={field}
        required={releaseNeedsEvidence} minLength={releaseNeedsEvidence ? 20 : undefined}
        value={release.evidence} onChange={e => setRelease({ ...release, evidence: e.target.value })} /></label>
      <button className={button} disabled={busy}>Save release settings</button>
    </form>}

    {needsSite.length > 0 && <p className="my-2 text-sm text-amber-200">{needsSite.length} received parcel(s) need a matching approved site.</p>}
    {unmatchedGates.length > 0 && <p className="my-2 text-sm text-amber-200">
      ဂိတ်ချ sites to check · {[...new Set(unmatchedGates.map(row => row.handoff_station_name))].join(", ")}
    </p>}

    {flags?.draft_enabled && !previewError && <form id="be-provider-draft" onSubmit={createDraft} className="grid gap-3 rounded border border-slate-700 p-3 sm:grid-cols-2">
      <h3 className="font-semibold sm:col-span-2">Create a transfer Wayplan draft</h3>
      <label className="sm:col-span-2">Verified transfer group<select className={field} value={groupKey} required
        onChange={e => { setGroupKey(e.target.value); setSelected([]); }}>
        <option value="">Choose provider and site</option>
        {[...groups].map(([key, item]) => <option key={key} value={key}>
          {providerLabel(item.provider)} / {item.branch} / {item.siteName} ({item.ids.length})
        </option>)}
      </select></label>
      <label>Vehicle code<input required className={field} value={vehicle} onChange={e => setVehicle(e.target.value)} /></label>
      <label>Driver code<input required className={field} value={driver} onChange={e => setDriver(e.target.value)} /></label>
      <ProviderTransferBulkLoad key={groupKey} busy={busy} eligibleIds={group?.ids} buttonClass={button}
        onApply={setSelected} />
      {hasUnavailableSelection && <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
        <p role="alert" className="text-sm text-amber-200">Some selected parcels are no longer in the verified transfer group.</p>
        <button type="button" className={button} disabled={busy} onClick={() => setSelected(ids)}>Remove unavailable parcels</button>
      </div>}
      {group && <fieldset className="max-h-44 overflow-auto rounded border border-slate-600 p-2 sm:col-span-2">
        <legend>Available parcels · {ids.length}/{TRANSFER_WAYPLAN_PARCEL_LIMIT} selected</legend>
        {group.ids.map(id => <label className="mr-4 inline-flex items-center gap-1 text-sm" key={id}>
          <input type="checkbox" checked={ids.includes(id)} disabled={busy || (ids.length >= TRANSFER_WAYPLAN_PARCEL_LIMIT && !ids.includes(id))}
            onChange={e => setSelected(e.target.checked ? [...selected, id] : selected.filter(value => value !== id))} />{id}
        </label>)}
      </fieldset>}
      <button className={button} disabled={busy || hasUnavailableSelection || !ids.length}>Create draft</button>
    </form>}
    {flags?.mixed_trip_enabled && <section className="mt-4 space-y-3 rounded border border-slate-600 p-3">
      <h3 className="font-semibold">Mixed trip itinerary</h3>
      <p className="text-sm text-slate-300">Stage the verified pickup stops in order. The provider handover is the final stop.</p>
      <form onSubmit={stagePickups} className="space-y-3">
        <label>Transfer draft Wayplan ID<input className={field} required value={mixedWayplan}
          onChange={e => { setMixedWayplan(e.target.value); setStaged(false); }} /></label>
        {pickups.map((pickup, index) => <fieldset key={index} disabled={busy || staged} className="grid gap-3 sm:grid-cols-2">
          <legend>Pickup stop {index + 1}</legend>
          <label>Pickup ID<input className={field} required value={pickup.pickupId}
            onChange={e => setPickups(pickups.map((row, i) => i === index ? { ...row, pickupId: e.target.value } : row))} /></label>
          <label>Location verification reference<input className={field} required minLength={8} value={pickup.evidence}
            onChange={e => setPickups(pickups.map((row, i) => i === index ? { ...row, evidence: e.target.value } : row))} /></label>
          <label>Latitude<input className={field} type="number" min={9} max={29} step="any" required value={pickup.latitude}
            onChange={e => setPickups(pickups.map((row, i) => i === index ? { ...row, latitude: e.target.value } : row))} /></label>
          <label>Longitude<input className={field} type="number" min={92} max={102} step="any" required value={pickup.longitude}
            onChange={e => setPickups(pickups.map((row, i) => i === index ? { ...row, longitude: e.target.value } : row))} /></label>
          {pickups.length > 1 && <button type="button" className={button}
            onClick={() => setPickups(pickups.filter((_, i) => i !== index))}>Remove pickup stop {index + 1}</button>}
        </fieldset>)}
        <button type="button" className={button} disabled={busy || staged || pickups.length >= 30}
          onClick={() => setPickups([...pickups, emptyPickup()])}>Add pickup stop</button>
        <label>Planning reason<input className={field} required minLength={8} disabled={staged} value={planningReason}
          onChange={e => setPlanningReason(e.target.value)} /></label>
        <button className={button} disabled={busy || staged}>Stage pickup stops</button>
      </form>
      <form onSubmit={verifyMixedRoute} className="space-y-3">
        <label>Provider handover site<select className={field} required value={mixedSiteCode}
          onChange={e => setMixedSiteCode(e.target.value)}>
          <option value="">Choose the draft's approved handover site</option>
          {options?.locations.map(location => <option key={location.code} value={location.code}>{location.label}</option>)}
        </select></label>
        <label>Verified road route reference<input className={field} required minLength={8} value={routeEvidence}
          onChange={e => setRouteEvidence(e.target.value)} /></label>
        <button className={button} disabled={busy || !staged || !mixedSite}>Verify mixed route</button>
      </form>
    </section>}
  </details>;
}
