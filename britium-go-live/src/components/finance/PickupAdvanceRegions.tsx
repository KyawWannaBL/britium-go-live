import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";

type RegionCode = "YANGON" | "MANDALAY" | "NAYPYITAW";
type Region = { region_code: RegionCode; enabled: boolean; item_price_limit: number };
const names: Record<RegionCode, string> = {
  YANGON: "Yangon",
  MANDALAY: "Mandalay",
  NAYPYITAW: "Naypyitaw",
};

export default function PickupAdvanceRegions({ onSaved }: { onSaved: () => void }) {
  const [regions, setRegions] = useState<Region[]>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function request(region?: Region) {
    if (busy) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const client = supabase as unknown as {
        rpc: (name: string, args: Record<string, unknown>) =>
          Promise<{ data: Region[] | null; error: { message: string } | null }>;
      };
      const { data, error: failure } = await client.rpc(
        "be_finance_pickup_advance_regions",
        region ? { p_region: region.region_code, p_enabled: !region.enabled } : {},
      );
      if (failure || !data) throw new Error(failure?.message ?? "Could not load pickup advance settings.");
      setRegions(data);
      if (region) {
        const saved = data.find(row => row.region_code === region.region_code);
        setMessage(`${names[region.region_code]} pickup advances ${saved?.enabled ? "enabled" : "disabled"}.`);
        onSaved();
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not save pickup advance settings.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <details className="rounded-xl border border-slate-700 bg-slate-900 p-4"
      onToggle={event => { if (event.currentTarget.open && !regions && !busy) void request(); }}>
      <summary className="cursor-pointer font-bold text-white">Pickup advance regions</summary>
      <p className="mt-2 text-sm text-slate-300">
        Applies to confirmed pickups handled directly by Britium, within the item-price limit shown below.
        Royal Express and other carriers settle after delivery.
      </p>
      {busy && !regions && <p role="status" className="mt-2 text-sm">Loading regional settings…</p>}
      {error && (
        <div className="mt-2">
          <p role="alert" className="text-sm text-red-300">{error}</p>
          <button type="button" className="mt-2 rounded-lg border border-slate-500 px-3 py-1"
            disabled={busy} onClick={() => void request()}>Reload settings</button>
        </div>
      )}
      {message && <p role="status" className="mt-2 text-sm text-emerald-300">{message}</p>}
      {regions && (
        <ul className="mt-3 grid gap-2 sm:grid-cols-3">
          {regions.map(region => (
            <li key={region.region_code} className="rounded-lg border border-slate-700 p-3">
              <div className="font-semibold">{names[region.region_code]}</div>
              <div className="text-xs text-slate-300">
                Item price {region.region_code === "YANGON" ? "up to" : "below"} {Number(region.item_price_limit).toLocaleString("en-US")} MMK
              </div>
              {region.region_code === "YANGON" ? (
                <p className="mt-2 text-sm">{region.enabled ? "Enabled" : "Disabled"}</p>
              ) : (
                <button type="button" role="switch" aria-checked={region.enabled}
                  aria-label={`${names[region.region_code]} pickup advances`}
                  className="mt-2 rounded-lg border border-sky-500 px-3 py-1 text-sm font-semibold disabled:opacity-50"
                  disabled={busy} onClick={() => void request(region)}>
                  {region.enabled ? "On" : "Off"}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </details>
  );
}

