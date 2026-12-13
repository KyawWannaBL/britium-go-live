import "@/styles/enterpriseWorkflow.css";
import { useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  Clock,
  MapPin,
  Package,
  RefreshCw,
  ShieldCheck,
  Truck,
  UserRound,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";

type Pair = [string, string];

type RosterOption = {
  code: string;
  name: string;
  branchCode?: string;
  mobileAuthReady: boolean;
};

type Pickup = {
  pickup_id: string;
  pickup_way_id?: string;
  merchant_name?: string;
  pickup_address?: string;
  pickup_township?: string;
  expected_parcels?: number;
  expected_parcel_count?: number;
  parcel_count?: number;
  delivery_count?: number;
  total_weight_kg?: number;
  pickup_status?: string;
  assignment_status?: string;
  workflow_stage?: string;
  supervisor_status?: string;
  rider_status?: string;
  driver_status?: string;
  helper_status?: string;
  team_acceptance_status?: string;
  assigned_rider_code?: string;
  assigned_driver_code?: string;
  assigned_helper_code?: string;
  assigned_rider_name?: string;
  assigned_driver_name?: string;
  assigned_helper_name?: string;
  assigned_vehicle_code?: string;
  assigned_vehicle_id?: string;
};

function asText(value: any) {
  return String(value ?? "").trim();
}

function normalizeAssignmentStatus(status?: string) {
  const value = asText(status).toUpperCase();

  if (["ACCEPTED", "ACCEPT", "ACCEPTED_PICKUP", "ACCEPTED_BY_RIDER", "PICKUP_VERIFIED", "DELIVERED", "COD_SETTLED"].includes(value)) {
    return "ACCEPTED";
  }

  if (["REJECTED", "REJECT", "DECLINED", "CANCELLED", "FAILED"].includes(value)) {
    return "REJECTED";
  }

  return value || "WAITING_ACCEPTANCE";
}

function statusColor(status?: string) {
  switch (normalizeAssignmentStatus(status)) {
    case "ACCEPTED":
      return "border-emerald-400/30 bg-emerald-500/15 text-emerald-300";
    case "REJECTED":
      return "border-red-400/30 bg-red-500/15 text-red-300";
    case "NOT_ASSIGNED":
      return "border-slate-400/20 bg-slate-500/10 text-slate-400";
    default:
      return "border-amber-400/30 bg-amber-500/15 text-amber-300";
  }
}

function TeamStatusCard({ label, name, code, status }: { label: string; name?: string; code?: string; status?: string }) {
  const visibleStatus = name || code ? normalizeAssignmentStatus(status) : "NOT_ASSIGNED";

  return (
    <div className="rounded-xl border border-white/10 bg-white/5 p-3">
      <div className="text-[10px] font-black uppercase tracking-wider text-[#9cc2d9]">{label}</div>
      <div className="mt-1 truncate text-sm font-bold text-white">{name || code || "Not assigned"}</div>
      <span className={`mt-2 inline-flex rounded-full border px-2 py-1 text-[10px] font-black uppercase ${statusColor(visibleStatus)}`}>
        {visibleStatus.replace(/_/g, " ")}
      </span>
    </div>
  );
}

function teamStatus(pickup: Pickup) {
  if (pickup.team_acceptance_status) {
    const stored = asText(pickup.team_acceptance_status).toUpperCase();
    if (["TEAM_READY", "NEEDS_REASSIGNMENT", "WAITING_TEAM_ACCEPTANCE", "NOT_ASSIGNED"].includes(stored)) return stored;
  }
  const statuses = [
    pickup.assigned_rider_code ? normalizeAssignmentStatus(pickup.rider_status) : null,
    pickup.assigned_driver_code ? normalizeAssignmentStatus(pickup.driver_status) : null,
    pickup.assigned_helper_code ? normalizeAssignmentStatus(pickup.helper_status) : null,
  ].filter(Boolean) as string[];

  if (!statuses.length) return "NOT_ASSIGNED";
  if (statuses.some((status) => status === "REJECTED")) return "NEEDS_REASSIGNMENT";
  if (statuses.every((status) => status === "ACCEPTED")) return "TEAM_READY";
  return "WAITING_TEAM_ACCEPTANCE";
}

function isAssignableOrAssigned(pickup: Pickup) {
  const values = [
    pickup.assignment_status,
    pickup.pickup_status,
    pickup.workflow_stage,
    pickup.supervisor_status,
  ].map((status) => asText(status).toUpperCase());

  if (values.some((status) => ["DELIVERED", "COD_SETTLED", "FINANCE_CLOSED", "CANCELLED"].includes(status))) {
    return false;
  }

  return true;
}

export default function SupervisorPickupAssignmentGoLivePage() {
  const [pickups, setPickups] = useState<Pickup[]>([]);
  const [riders, setRiders] = useState<RosterOption[]>([]);
  const [drivers, setDrivers] = useState<RosterOption[]>([]);
  const [helpers, setHelpers] = useState<RosterOption[]>([]);
  const [fleet, setFleet] = useState<Pair[]>([]);
  const [choice, setChoice] = useState<Record<string, any>>({});
  const [msg, setMsg] = useState("");
  const [loading, setLoading] = useState(false);
  const [pickupSearch, setPickupSearch] = useState("");
  const [acceptanceFilter, setAcceptanceFilter] = useState("");
  const visiblePickups = useMemo(() => {
    const terms = pickupSearch.toLowerCase().trim().split(/\s+/).filter(Boolean);
    return pickups.filter((pickup) => {
      const searchable = [pickup.pickup_id, pickup.pickup_way_id, pickup.merchant_name, pickup.pickup_township, pickup.pickup_address]
        .map((value) => asText(value).toLowerCase()).join(" ");
      return (!acceptanceFilter || teamStatus(pickup) === acceptanceFilter) && terms.every((term) => searchable.includes(term));
    });
  }, [pickups, pickupSearch, acceptanceFilter]);

  const pendingCount = useMemo(
    () => pickups.filter((p) => !p.assigned_rider_code && !p.assigned_driver_code && !p.assigned_helper_code).length,
    [pickups]
  );

  const waitingAcceptanceCount = useMemo(
    () => pickups.filter((p) => teamStatus(p) === "WAITING_TEAM_ACCEPTANCE" && (p.assigned_rider_code || p.assigned_driver_code || p.assigned_helper_code)).length,
    [pickups]
  );

  const teamReadyCount = useMemo(
    () => pickups.filter((p) => teamStatus(p) === "TEAM_READY").length,
    [pickups]
  );

  async function tryLoad(table: string, codeKeys: string[], nameKeys: string[]) {
    try {
      const { data, error } = await supabase.from(table).select("*").limit(200);
      if (error) throw error;

      return (data || [])
        .filter((x: any) => {
          const status = String(x.status || "ACTIVE").toUpperCase();
          return status === "ACTIVE" || x.is_active === true || x.active === true;
        })
        .map((x: any) => {
          const code =
            x.value ||
            x.code ||
            codeKeys.map((k) => x[k]).find(Boolean) ||
            x.id;

          const name =
            x.label ||
            x.display_name ||
            x.name ||
            nameKeys.map((k) => x[k]).find(Boolean) ||
            code;

          return code && name ? ([String(code), String(name)] as Pair) : null;
        })
        .filter(Boolean) as Pair[];
    } catch (err) {
      console.warn(`Could not load ${table}`, err);
      return [];
    }
  }

  function normalizeRoster(rows: any[]): RosterOption[] {
    const seen = new Set<string>();
    return (rows || [])
      .map((row: any) => ({
        code: asText(row.id || row.record_key || row.code || row.workforce_code),
        name: asText(row.name || row.display_name || row.label || row.code || row.id),
        branchCode: asText(row.branch_code),
        mobileAuthReady: row.mobile_auth_ready !== false,
      }))
      .filter((row) => {
        const key = row.code.toUpperCase();
        if (!key || !row.name || seen.has(key)) return false;
        seen.add(key);
        return true;
      });
  }

  async function loadMasterData() {
    let riderRows: RosterOption[] = [];
    let driverRows: RosterOption[] = [];
    let helperRows: RosterOption[] = [];

    // V68 is the approved operational roster sourced from the attached
    // Rider / Driver / Helper spreadsheets. Use it first so every Supervisor
    // assignment surface reads the same master list as Wayplan.
    try {
      const { data, error } = await (supabase as any).rpc("be_wayplan_assignment_options_v44");
      if (error) throw error;
      riderRows = normalizeRoster(data?.riders || []);
      driverRows = normalizeRoster(data?.drivers || []);
      helperRows = normalizeRoster(data?.helpers || []);
    } catch (err) {
      console.warn("Could not load approved workforce roster", err);
    }

    // Compatibility fallback for older environments. Production should use
    // the V68 roster above; importantly, there is no public be_drivers table.
    if (!riderRows.length) {
      const rows = await tryLoad(
        "be_riders",
        ["rider_code", "rider_id", "code", "id"],
        ["rider_name", "name", "label", "display_name"]
      );
      riderRows = rows.map(([code, name]) => ({ code, name, mobileAuthReady: true }));
    }

    if (!driverRows.length) {
      const rows = await tryLoad(
        "be_v_active_drivers",
        ["driver_code", "driver_id", "code", "id"],
        ["driver_name", "name", "label", "display_name"]
      );
      driverRows = rows.map(([code, name]) => ({ code, name, mobileAuthReady: true }));
    }

    if (!helperRows.length) {
      const rows = await tryLoad(
        "be_helpers",
        ["helper_code", "helper_id", "code", "id"],
        ["helper_name", "name", "label", "display_name"]
      );
      helperRows = rows.map(([code, name]) => ({ code, name, mobileAuthReady: true }));
    }

    const fleetRows = await tryLoad(
      "be_fleet_vehicles",
      ["vehicle_code", "vehicle_id", "vehicle_no", "fleet_id", "code", "id"],
      ["label", "display_name", "vehicle_name", "vehicle_no", "name"]
    );

    setRiders(riderRows);
    setDrivers(driverRows);
    setHelpers(helperRows);
    setFleet(fleetRows);
  }

  async function loadPickups() {
    setLoading(true);
    setMsg("");

    try {
      const { data, error } = await supabase
        .from("be_portal_pickup_requests")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(150);

      if (error) throw error;

      setPickups(((data || []) as Pickup[]).filter(isAssignableOrAssigned));
    } catch (err: any) {
      console.error("Pickup queue load failed", err);
      setMsg(err?.message || "Could not load pickup assignment queue.");
    } finally {
      setLoading(false);
    }
  }

  function setPick(pickupId: string, key: string, value: string) {
    setChoice((prev) => ({
      ...prev,
      [pickupId]: {
        ...(prev[pickupId] || {}),
        [key]: value,
      },
    }));
  }

  function findName(rows: RosterOption[], code?: string) {
    return rows.find((row) => row.code === code)?.name || "";
  }

  function rosterSelectionReady(rows: RosterOption[], code?: string) {
    if (!code) return true;
    const row = rows.find((item) => item.code === code);
    return !row || row.mobileAuthReady;
  }

  async function assign(pickup: Pickup) {
    const selected = {
      rider: pickup.assigned_rider_code || "",
      driver: pickup.assigned_driver_code || "",
      helper: pickup.assigned_helper_code || "",
      vehicle: pickup.assigned_vehicle_code || pickup.assigned_vehicle_id || "",
      ...(choice[pickup.pickup_id] || {}),
    };

    if (!selected.rider && !selected.driver && !selected.helper && !selected.vehicle) {
      setMsg("Please select at least one rider, driver, helper, or vehicle.");
      return;
    }

    if (!rosterSelectionReady(riders, selected.rider)) {
      setMsg("Selected Rider is in the approved roster but has no active mobile login yet.");
      return;
    }
    if (!rosterSelectionReady(drivers, selected.driver)) {
      setMsg("Selected Driver is in the approved roster but has no active mobile login yet.");
      return;
    }
    if (!rosterSelectionReady(helpers, selected.helper)) {
      setMsg("Selected Helper is in the approved roster but has no active mobile login yet.");
      return;
    }

    setLoading(true);
    setMsg("");

    try {
      const payload = {
        pickup_id: pickup.pickup_id,
        pickup_way_id: pickup.pickup_way_id || pickup.pickup_id,

        rider_code: selected.rider || null,
        rider_name: findName(riders, selected.rider),

        driver_code: selected.driver || null,
        driver_name: findName(drivers, selected.driver),

        helper_code: selected.helper || null,
        helper_name: findName(helpers, selected.helper),

        vehicle_code: selected.vehicle || null,
        vehicle_name: findName(fleet, selected.vehicle),

        actor_email: "supervisor@britiumexpress.com",
      };

      const { data, error } = await supabase.rpc("be_supervisor_assign_job", {
        p_payload: payload,
      });

      if (error) throw error;

      if ((data as any)?.ok === false) {
        throw new Error((data as any)?.error || "Assignment failed.");
      }

      setMsg(`${pickup.pickup_id} assigned successfully.`);

      setChoice((prev) => {
        const next = { ...prev };
        delete next[pickup.pickup_id];
        return next;
      });

      await loadPickups();
    } catch (err: any) {
      console.error("Assignment failed", err);
      setMsg(err?.message || "Could not confirm dispatch.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadMasterData();
    void loadPickups();

    const refresh = () => {
      void loadPickups();
    };

    const channel = supabase
      .channel("supervisor-pickup-assignment-live-status")
      .on("postgres_changes", { event: "*", schema: "public", table: "be_portal_pickup_requests" }, refresh)
      .subscribe();

    const timer = window.setInterval(refresh, 8000);

    return () => {
      window.clearInterval(timer);
      void supabase.removeChannel(channel);
    };
  }, []);

  return (
    <div className="be-operations-page min-h-screen bg-[#061524] text-[#eef8ff]">
      <header className="be-operations-heading mb-4 border-b border-[#1a3a5c] pb-3">
        <div>
          <h1 className="be-workflow-title">Supervisor Assignment</h1>
          <p className="mt-2 text-[#9cc2d9]">
            Live pickup assignment queue with Rider / Driver / Helper acceptance status.
          </p>
        </div>

        <button
          onClick={() => {
            void loadMasterData();
            void loadPickups();
          }}
          className="rounded-xl bg-[#1f4770] px-5 py-3 font-bold"
        >
          <RefreshCw className="mr-2 inline" size={16} />
          Refresh
        </button>
      </header>

      {msg && (
        <div className="mb-5 rounded-xl border border-[#f6b84b]/40 bg-[#f6b84b]/10 px-4 py-3 text-[#f6b84b]">
          {msg}
        </div>
      )}

      <div className="mb-4 grid gap-3 md:grid-cols-4">
        <span className="rounded-xl border border-[#1a3a5c] bg-[#0b2236] px-5 py-3 font-bold">
          <Clock className="mr-2 inline text-[#f6b84b]" size={18} />
          Queue: {pickups.length}
        </span>
        <span className="rounded-xl border border-[#1a3a5c] bg-[#0b2236] px-5 py-3 font-bold text-[#f6b84b]">
          Pending Assignment: {pendingCount}
        </span>
        <span className="rounded-xl border border-amber-400/30 bg-amber-500/10 px-5 py-3 font-bold text-amber-300">
          Waiting Accept: {waitingAcceptanceCount}
        </span>
        <span className="rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-5 py-3 font-bold text-emerald-300">
          Team Ready: {teamReadyCount}
        </span>
      </div>

      <section aria-labelledby="supervisor-pickup-queue" className="space-y-3">
        <div className="be-workflow-section">
          <div className="be-workflow-section-heading mb-3">
            <h2 id="supervisor-pickup-queue">Pickup assignment queue</h2>
            <span role="status">{visiblePickups.length} of {pickups.length} pickups</span>
          </div>
          <div className="be-supervisor-filters">
            <label className="text-xs font-semibold text-slate-300">Find pickup
              <input type="search" value={pickupSearch} onChange={(event) => setPickupSearch(event.target.value)}
                placeholder="Pickup ID, merchant or address" className="mt-1 rounded-lg border border-slate-600 bg-[#061524] px-3 py-2 text-sm text-white" />
            </label>
            <label className="text-xs font-semibold text-slate-300">Team status
              <select value={acceptanceFilter} onChange={(event) => setAcceptanceFilter(event.target.value)}
                className="mt-1 rounded-lg border border-slate-600 bg-[#061524] px-3 py-2 text-sm text-white">
                <option value="">All statuses</option>
                <option value="NOT_ASSIGNED">Not assigned</option>
                <option value="WAITING_TEAM_ACCEPTANCE">Waiting for team acceptance</option>
                <option value="NEEDS_REASSIGNMENT">Needs reassignment</option>
                <option value="TEAM_READY">Team ready</option>
              </select>
            </label>
            <button type="button" disabled={!pickupSearch && !acceptanceFilter} onClick={() => { setPickupSearch(""); setAcceptanceFilter(""); }}
              className="rounded-lg border border-slate-600 px-3 py-2 text-sm text-white disabled:opacity-50">Clear filters</button>
          </div>
        </div>
        {visiblePickups.map((p) => (
          <article
            key={p.pickup_id}
            className="grid overflow-hidden rounded-2xl border border-[#1a3a5c] bg-[#0b2236] xl:grid-cols-[minmax(0,1fr)_minmax(0,420px)]"
          >
            <div className="min-w-0 p-4 md:p-5">
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-lg font-black text-[#f6b84b]">
                  {p.pickup_way_id || p.pickup_id}
                </span>
                <span className="rounded-lg bg-[#1f4770] px-3 py-1 text-sm font-bold text-[#4ea8de]">
                  {p.pickup_status || "Pending"}
                </span>
              </div>

              <div className="mt-6 grid gap-5 md:grid-cols-2">
                <div>
                  <div className="text-sm font-bold text-[#9cc2d9]">
                    <UserRound className="mr-2 inline" size={16} />
                    MERCHANT
                  </div>
                  <div className="mt-1 font-bold">{p.merchant_name || "-"}</div>
                </div>

                <div>
                  <div className="text-sm font-bold text-[#9cc2d9]">
                    <MapPin className="mr-2 inline text-[#ff5d73]" size={16} />
                    LOCATION
                  </div>
                  <div className="mt-1 font-bold">
                    {p.pickup_address || p.pickup_township || "-"}
                  </div>
                </div>

                <div>
                  <Package className="mr-2 inline text-[#22c55e]" size={18} />
                  <b>
                    {p.parcel_count ||
                      p.expected_parcels ||
                      p.expected_parcel_count ||
                      p.delivery_count ||
                      1}{" "}
                    Parcels
                  </b>
                </div>

                <div>
                  <ShieldCheck className="mr-2 inline text-[#f6b84b]" size={18} />
                  <b>{p.total_weight_kg || 0} kg Est.</b>
                </div>
              </div>

              <div className="mt-6 rounded-2xl border border-[#1a3a5c] bg-[#061524] p-4">
                <div className="mb-3 flex items-center justify-between gap-3">
                  <span className="text-[11px] font-black uppercase tracking-wider text-[#9cc2d9]">
                    Team Acceptance Status
                  </span>
                  <span className={`rounded-full border px-3 py-1 text-[10px] font-black uppercase ${statusColor(teamStatus(p))}`}>
                    {teamStatus(p).replace(/_/g, " ")}
                  </span>
                </div>
                <div className="grid gap-3 md:grid-cols-3">
                  <TeamStatusCard
                    label="Rider"
                    name={p.assigned_rider_name}
                    code={p.assigned_rider_code}
                    status={p.rider_status}
                  />
                  <TeamStatusCard
                    label="Driver"
                    name={p.assigned_driver_name}
                    code={p.assigned_driver_code}
                    status={p.driver_status}
                  />
                  <TeamStatusCard
                    label="Helper"
                    name={p.assigned_helper_name}
                    code={p.assigned_helper_code}
                    status={p.helper_status}
                  />
                </div>
              </div>
            </div>

            <div className="border-l border-[#1a3a5c] p-7">
              <div className="grid gap-4">
                <label className="grid gap-2 text-sm font-bold text-[#9cc2d9]">
                  ASSIGN FIELD RIDER
                  <input
                    list={"rider-options-"+p.pickup_id}
                    value={choice[p.pickup_id]?.rider ?? p.assigned_rider_code ?? ""}
                    onChange={(e) => setPick(p.pickup_id, "rider", e.target.value)}
                    placeholder="Type Rider code/name or choose..."
                    className="rounded-xl border border-[#1a3a5c] bg-[#061524] px-4 py-3 text-white"
                  />
                  <datalist id={"rider-options-"+p.pickup_id}>
                    {p.assigned_rider_code && <option value={p.assigned_rider_code}>{p.assigned_rider_name || "Current assignment"}</option>}
                    {riders.filter((row)=>row.mobileAuthReady).map((row) => <option key={row.code} value={row.code}>{row.name}</option>)}
                  </datalist>
                </label>

                <label className="grid gap-2 text-sm font-bold text-[#9cc2d9]">
                  ASSIGN DRIVER
                  <input
                    list={"driver-options-"+p.pickup_id}
                    value={choice[p.pickup_id]?.driver ?? p.assigned_driver_code ?? ""}
                    onChange={(e) => setPick(p.pickup_id, "driver", e.target.value)}
                    placeholder="Type Driver code/name or choose..."
                    className="rounded-xl border border-[#1a3a5c] bg-[#061524] px-4 py-3 text-white"
                  />
                  <datalist id={"driver-options-"+p.pickup_id}>
                    {p.assigned_driver_code && <option value={p.assigned_driver_code}>{p.assigned_driver_name || "Current assignment"}</option>}
                    {drivers.filter((row)=>row.mobileAuthReady).map((row) => <option key={row.code} value={row.code}>{row.name}</option>)}
                  </datalist>
                </label>

                <label className="grid gap-2 text-sm font-bold text-[#9cc2d9]">
                  ASSIGN HELPER
                  <input
                    list={"helper-options-"+p.pickup_id}
                    value={choice[p.pickup_id]?.helper ?? p.assigned_helper_code ?? ""}
                    onChange={(e) => setPick(p.pickup_id, "helper", e.target.value)}
                    placeholder="Type Helper code/name or choose..."
                    className="rounded-xl border border-[#1a3a5c] bg-[#061524] px-4 py-3 text-white"
                  />
                  <datalist id={"helper-options-"+p.pickup_id}>
                    {p.assigned_helper_code && <option value={p.assigned_helper_code}>{p.assigned_helper_name || "Current assignment"}</option>}
                    {helpers.filter((row)=>row.mobileAuthReady).map((row) => <option key={row.code} value={row.code}>{row.name}</option>)}
                  </datalist>
                </label>

                <label className="grid gap-2 text-sm font-bold text-[#9cc2d9]">
                  REQUIRED FLEET VEHICLE
                  <input
                    list={"vehicle-options-"+p.pickup_id}
                    value={choice[p.pickup_id]?.vehicle ?? p.assigned_vehicle_code ?? p.assigned_vehicle_id ?? ""}
                    onChange={(e) => setPick(p.pickup_id, "vehicle", e.target.value)}
                    placeholder="Type Vehicle code/name or choose..."
                    className="rounded-xl border border-[#1a3a5c] bg-[#061524] px-4 py-3 text-white"
                  />
                  <datalist id={"vehicle-options-"+p.pickup_id}>
                    {fleet.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
                  </datalist>
                </label>

                <button
                  disabled={loading}
                  onClick={() => assign(p)}
                  className="mt-2 rounded-xl bg-[#f6b84b] px-5 py-4 font-black text-[#061524] disabled:opacity-60"
                >
                  <Truck className="mr-2 inline" size={18} />
                  Confirm Dispatch
                  <ArrowRight className="ml-2 inline" size={18} />
                </button>
              </div>
            </div>
          </article>
        ))}

        {!visiblePickups.length && !loading && (
          <div className="rounded-2xl border border-[#1a3a5c] bg-[#0b2236] p-8 text-center text-[#9cc2d9]">
            {pickups.length ? "No pickups match these filters." : "No pickup requests are waiting in this queue."}
          </div>
        )}
      </section>
    </div>
  );
}