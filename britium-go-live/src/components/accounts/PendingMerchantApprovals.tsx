import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/lib/supabase";

type PendingSignup = { auth_user_id: string; business_name: string; email: string; verified_at: string };
type Merchant = { merchant_code: string; merchant_name: string; status: string };
const administrators = new Set(["admin", "superadmin", "super-admin", "app-owner", "sys"]);
const consolidated = new Set(["BBB", "BLK", "GEN"]);
const field = "min-h-10 w-full rounded-lg border border-[#31506a] bg-[#061524] p-2 text-sm";

export default function PendingMerchantApprovals() {
  const { role } = useAuth();
  const allowed = administrators.has(String(role || "").toLowerCase().replace(/[ _]+/g, "-"));
  const [requests, setRequests] = useState<PendingSignup[]>([]);
  const [merchants, setMerchants] = useState<Merchant[]>([]);
  const [requestId, setRequestId] = useState("");
  const [merchantCode, setMerchantCode] = useState("");
  const [loading, setLoading] = useState(true);
  const [approving, setApproving] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [pending, master] = await Promise.all([
        supabase.rpc("be_merchant_signup_review"),
        supabase.rpc("be_get_merchant_options", { p_include_inactive: false }),
      ]);
      if (pending.error || master.error || !Array.isArray(pending.data) || !Array.isArray(master.data?.merchants)) {
        throw new Error("Couldn’t load merchant approvals. Refresh to try again.");
      }
      setRequests(pending.data);
      setMerchants(master.data.merchants.filter((merchant: Merchant) =>
        merchant?.status?.trim().toUpperCase() === "ACTIVE" &&
        /^[A-Z][A-Z0-9]{1,2}$/.test(merchant.merchant_code) &&
        !consolidated.has(merchant.merchant_code)
      ).sort((a: Merchant, b: Merchant) => a.merchant_name.localeCompare(b.merchant_name)));
    } catch (error) {
      setError(error instanceof Error ? error.message : "Couldn’t load merchant approvals.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { if (allowed) void load(); }, [allowed, load]);
  if (!allowed) return null;

  const request = requests.find(item => item.auth_user_id === requestId);
  const merchant = merchants.find(item => item.merchant_code === merchantCode);

  async function approve(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loading || approving || !request || !merchant) return;
    if (!window.confirm(`Give ${request.email} access to shipments and settlement records for ${merchant.merchant_name} (${merchant.merchant_code})?`)) return;

    setApproving(true);
    setError("");
    setStatus("");
    try {
      const { data, error } = await supabase.rpc("be_merchant_signup_review", {
        p_user_id: request.auth_user_id,
        p_merchant_code: merchant.merchant_code,
      });
      if (error) throw new Error(error.message);
      setStatus(`${request.email} can now sign in for ${data.merchant_name} (${data.merchant_code}).`);
      setRequestId("");
      setMerchantCode("");
      await load();
    } catch (error) {
      setError(error instanceof Error ? error.message : "Couldn’t approve this merchant request.");
    } finally {
      setApproving(false);
    }
  }

  return <section id="merchant-signup-approvals" tabIndex={-1} className="be-operations-target space-y-3 rounded-xl border border-[#1a3a5c] bg-[#0b2236] p-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="font-bold">Pending Merchant Approvals</h2>
      <button type="button" className="rounded-lg border border-[#31506a] px-3 py-2 text-sm disabled:opacity-50" onClick={() => void load()} disabled={loading || approving}>Refresh</button>
    </div>
    {loading && <p role="status" className="text-sm text-[#9cc2d9]">Loading merchant requests…</p>}
    {!loading && !error && !requests.length && <p className="text-sm text-[#9cc2d9]">No verified merchant requests are awaiting approval.</p>}
    {!!requests.length && <form onSubmit={approve} className="grid gap-3">
      <fieldset disabled={loading || approving} className="grid gap-3 md:grid-cols-2">
        <label className="grid gap-1 text-sm">Verified request
          <select className={field} value={requestId} onChange={event => { setRequestId(event.target.value); setMerchantCode(""); }} required>
            <option value="">Select a request</option>
            {requests.map(item => <option key={item.auth_user_id} value={item.auth_user_id}>{item.business_name} · {item.email}</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-sm">Merchant master record
          <select className={field} value={merchantCode} onChange={event => setMerchantCode(event.target.value)} required>
            <option value="">Select a merchant</option>
            {merchants.map(item => <option key={item.merchant_code} value={item.merchant_code}>{item.merchant_name} ({item.merchant_code})</option>)}
          </select>
        </label>
      </fieldset>
      {request && <p className="text-sm text-[#9cc2d9]">Gmail verified {new Date(request.verified_at).toLocaleString(undefined, { timeZone: "Asia/Yangon", dateStyle: "medium", timeStyle: "short" })} Myanmar time.</p>}
      <button className="justify-self-start rounded-lg bg-[#f6b84b] px-4 py-2 text-sm font-bold text-[#061524] disabled:opacity-50" disabled={loading || approving || !request || !merchant}>Approve merchant access</button>
    </form>}
    {status && <p role="status" className="text-sm text-emerald-300">{status}</p>}
    {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
  </section>;
}
