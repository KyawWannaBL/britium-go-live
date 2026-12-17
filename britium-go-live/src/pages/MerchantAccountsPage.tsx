import { useSearchParams } from "react-router-dom";
import { lazy, Suspense, useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import MerchantCodPolicy from "@/components/accounts/MerchantCodPolicy";
import { createMerchantTemporaryLogin, merchantGoogleAvailable, requestSessionRpc } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";

const AccountSupportView = lazy(()=>import("@/components/accounts/AccountSupportView"));

type Access = { allowed: boolean; superadmin: boolean };
type Login = { merchant_code: string; display_label: string; email: string | null; state: string | null; activation_method?: string };
type Audit = { actor_email: string; action: string; resource_id: string; created_at: string; details: Record<string, string> };
type Permission = { subject_type: string; subject: string; allowed: boolean };
type Staff = { auth_user_id: string; full_name: string; email: string };

const field = "min-h-10 rounded-lg border border-slate-500 bg-slate-950 px-3 py-2 text-slate-100";
const button = "rounded-lg border border-slate-500 px-3 py-2 text-sm font-semibold hover:bg-slate-700 disabled:opacity-50";
const section = "rounded-xl border border-slate-700 bg-slate-900 p-4";
const primary = "rounded-lg bg-amber-400 px-3 py-2 font-bold text-slate-950 disabled:opacity-50";

export default function MerchantAccountsPage() {
  const { t } = useLanguage();
  const { session, profile } = useAuth();
  const [supportOpen,setSupportOpen] = useState(false);
  const supportAdmin=profile?.authorized && String(profile.role||"").toLowerCase().replace(/[^a-z]/g,"")==="superadmin";
  const token = session?.access_token || "";
  const refreshController = useRef<AbortController | null>(null);
  const call = useCallback(<T,>(action: string, payload: Record<string, string> = {}, signal?: AbortSignal) =>
    requestSessionRpc<T>(token, "be_manage_merchant_logins", { p_action: action, p_payload: payload }, signal),
  [token]);
  const [access, setAccess] = useState<Access>();
  const [rows, setRows] = useState<Login[]>();
  const [loading, setLoading] = useState(false);
  const [adminErrors, setAdminErrors] = useState<string[]>([]);
  const [audit, setAudit] = useState<Audit[]>([]);
  const [permissions, setPermissions] = useState<Permission[]>([]);
  const [staff, setStaff] = useState<Staff[]>([]);
  const [staffSearch, setStaffSearch] = useState("");
  const [search, setSearch] = useState("");
  const [params] = useSearchParams();
  const requestedMerchant = params.get("merchant") || "";
  const [code, setCode] = useState(requestedMerchant);

  useEffect(() => setCode(requestedMerchant), [requestedMerchant]);
  const [email, setEmail] = useState("");
  const [activation, setActivation] = useState("TEMPORARY_PASSWORD");
  const [googleReady, setGoogleReady] = useState(false);
  const [password, setPassword] = useState("");
  const existingAuthorization = (rows ?? []).find(row =>
    row.merchant_code === code && row.email?.toLowerCase() === email.trim().toLowerCase() &&
    row.state === "AUTHORIZED" && row.activation_method === "TEMPORARY_PASSWORD"
  );
  const [scope, setScope] = useState("role");
  const [subject, setSubject] = useState("operations-manager");
  const [setting, setSetting] = useState("REVOKE");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const refresh = useCallback(async () => {
    refreshController.current?.abort();
    const request = new AbortController();
    refreshController.current = request;
    const { signal } = request;
    setLoading(true);
    setError("");
    setAdminErrors([]);
    try {
      const current = await call<Access>("access", {}, signal);
      if (signal.aborted) return;
      setAccess(current);
      if (!current.allowed) {
        setRows(undefined);
        setAudit([]);
        setPermissions([]);
        return;
      }

      const read = async <T,>(action: string, apply: (result: T) => void, report: (message: string) => void) => {
        try {
          const result = await call<T>(action, {}, signal);
          if (!signal.aborted) apply(result);
        } catch (problem) {
          if (!signal.aborted) report(problem instanceof Error ? problem.message : String(problem));
        }
      };
      const reportAdmin = (message: string) => setAdminErrors(previous => [...new Set([...previous, message])]);
      const requests = [read<Login[]>("list", setRows, setError)];
      if (current.superadmin) {
        requests.push(read<Audit[]>("audit", setAudit, reportAdmin));
        requests.push(read<Permission[]>("permissions", setPermissions, reportAdmin));
      } else {
        setAudit([]);
        setPermissions([]);
      }
      await Promise.all(requests);
    } catch (problem) {
      if (!signal.aborted) {
        setAccess(undefined);
        setError(problem instanceof Error ? problem.message : String(problem));
      }
    } finally {
      if (!signal.aborted) setLoading(false);
    }
  }, [call]);

  useEffect(() => {
    void refresh();
    return () => refreshController.current?.abort();
  }, [refresh]);

  useEffect(() => {
    if (!access?.superadmin || scope !== "person") return;
    const request = new AbortController();
    const timer = window.setTimeout(() => {
      void call<Staff[]>("staff", { search: staffSearch }, request.signal).then(next => {
        if (!request.signal.aborted) setStaff(next);
      }).catch(problem => {
        if (!request.signal.aborted) setError(problem instanceof Error ? problem.message : String(problem));
      });
    }, 250);
    return () => { request.abort(); window.clearTimeout(timer); };
  }, [access?.superadmin, call, scope, staffSearch]);

  useEffect(() => {
    const request = new AbortController();
    void merchantGoogleAvailable(request.signal).then(setGoogleReady).catch(() => {});
    return () => request.abort();
  }, []);

  async function mutate(action: string, payload: Record<string, string>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await call(action, payload);
      if (action === "authorize") setEmail("");
      setNotice(t("Saved.", "သိမ်းပြီးပါပြီ။"));
      await refresh();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem));
    } finally {
      setBusy(false);
    }
  }

  const merchants = [...new Map((rows ?? []).map(row => [row.merchant_code, row])).values()];
  const filtered = (rows ?? []).filter(row => row.email &&
    [row.merchant_code, row.display_label, row.email].join(" ").toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()));

  function submitEmail(event: FormEvent) {
    event.preventDefault();
    if (activation === "GOOGLE") {
      if (googleReady) void mutate("authorize", { merchant_code: code, email, activation_method: "GOOGLE" });
      return;
    }
    if (activation === "EMAIL_VERIFICATION") { void mutate("authorize", { merchant_code: code, email, activation_method: "EMAIL_VERIFICATION" }); return; }
    void activatePassword();
  }

  async function activatePassword() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (!existingAuthorization) {
        await call("authorize", { merchant_code: code, email, activation_method: "TEMPORARY_PASSWORD" });
      }
      await createMerchantTemporaryLogin(token, code, email, password);
      setPassword("");
      setEmail("");
      await refresh();
      setNotice(t("Merchant login activated. The merchant must change the temporary password at first sign-in.",
        "ကုန်သည်အကောင့် ဖွင့်ပြီးပါပြီ။ ပထမဆုံး ဝင်ရောက်ချိန်တွင် ယာယီစကားဝှက် ပြောင်းရပါမည်။"));
    } catch (problem) {
      await refresh();
      setError(problem instanceof Error ? problem.message : String(problem));
    } finally {
      setBusy(false);
    }
  }

  return <main className="mx-auto max-w-6xl space-y-5 px-2 pb-10 text-slate-100">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-2xl font-bold">{t("Merchant Accounts", "ကုန်သည်အကောင့်များ")}</h1>
      <button className={button} disabled={busy || loading} onClick={() => void refresh()}>
        {t("Refresh accounts", "အကောင့်စာရင်း ပြန်ဖွင့်ရန်")}
      </button>
    </div>
    {error && <p role="alert" className="text-rose-300">{error}</p>}
    {notice && <p role="status" className="text-emerald-300">{notice}</p>}
    {access && !access.allowed && <p>{t("You don’t have permission to manage merchant accounts.", "ကုန်သည်အကောင့် စီမံခန့်ခွဲခွင့် မရှိပါ။")}</p>}
    {!access && !error && <p role="status">{t("Checking account permissions…", "စီမံခန့်ခွဲခွင့် စစ်ဆေးနေပါသည်။")}</p>}
    {access?.allowed && !rows && !error && <p role="status">{t("Loading merchant accounts…", "ကုန်သည်အကောင့်စာရင်း ရယူနေပါသည်။")}</p>}
    {access?.allowed && rows && <>
      {access.superadmin && supportAdmin && <section className={section}><button type="button" className={primary} aria-expanded={supportOpen} onClick={()=>setSupportOpen(v=>!v)}>{supportOpen?t("Close account support","အကောင့်အကူအညီ ပိတ်ရန်"):t("Open Super Admin Support View","Super Admin အကူအညီ ဖွင့်ရန်")}</button>{supportOpen&&<Suspense fallback={<p role="status">{t("Loading support…","ရယူနေပါသည်…")}</p>}><AccountSupportView key={session?.user?.id}/></Suspense>}</section>}
      <form className={section + " space-y-3"} onSubmit={submitEmail}>
        <h2 className="font-semibold">{t("Authorize a login email", "ဝင်ရောက်မည့် အီးမေးလ် ခွင့်ပြုရန်")}</h2>
        <p className="text-sm text-slate-300">{t("Choose the registered merchant, enter their authorized email, and select how they will activate the account.", "မှတ်ပုံတင်ထားသော ကုန်သည်နှင့် ပေးထားသည့် အီးမေးလ်ကို ရွေးပါ။ အီးမေးလ်အတည်ပြုပြီးမှ ဝင်ရောက်ခွင့် ပေးပါ။ လိပ်စာပြောင်းရန် အသစ်ကို ခွင့်ပြုပြီး အဟောင်းကို ပယ်ဖျက်ပါ။")}</p>
        <div className="flex flex-wrap items-end gap-3">
          <label className="grid gap-1 text-sm">{t("Registered merchant", "မှတ်ပုံတင် ကုန်သည်")}
            <select className={field} value={code} onChange={event => setCode(event.target.value)} required>
              <option value="">{t("Select…", "ရွေးချယ်ပါ")}</option>
              {merchants.map(row => <option key={row.merchant_code} value={row.merchant_code}>{row.display_label} ({row.merchant_code})</option>)}
            </select>
          </label>
          <label className="grid gap-1 text-sm">{t("Login email", "ဝင်ရောက်မည့် အီးမေးလ်")}
            <input className={field} type="email" value={email} onChange={event => setEmail(event.target.value)} maxLength={254} required />
          </label>
          <label className="grid gap-1 text-sm">{t("Activation method", "အကောင့်ဖွင့်မည့်နည်းလမ်း")}
            <select className={field} value={activation} onChange={event => { setActivation(event.target.value); setPassword(""); }}>
              <option value="GOOGLE" disabled={!googleReady}>{t("Sign in with Google", "Google ဖြင့် ဝင်ရောက်ရန်")}</option>
              <option value="EMAIL_VERIFICATION">{t("Verified email (requires approval)","အီးမေးလ် အတည်ပြုခြင်း")}</option>
              <option value="TEMPORARY_PASSWORD">{t("Temporary password", "ယာယီစကားဝှက်")}</option>
            </select>
          </label>
          {activation === "TEMPORARY_PASSWORD" && <label className="grid gap-1 text-sm">{t("Temporary password", "ယာယီစကားဝှက်")}
            <input className={field} type="password" autoComplete="new-password" minLength={12} maxLength={72} value={password}
              onChange={event => setPassword(event.target.value)} required />
          </label>}
          <button className={primary} disabled={busy}>
            {activation !== "TEMPORARY_PASSWORD" ? t("Authorize email", "အီးမေးလ် ခွင့်ပြုရန်") : t("Activate password login", "စကားဝှက်ဖြင့် ဝင်ရောက်ခွင့် ဖွင့်ရန်")}
          </button>
        </div>
        {!googleReady && <p className="text-sm text-slate-300">{t("Google sign-in requires Google to be enabled for this portal.",
          "Google ဖြင့် ဝင်ရောက်ရန် ဤပေါ်တယ်တွင် Google ကို ဖွင့်ထားရန် လိုအပ်ပါသည်။")}</p>}
      </form>
      {merchants.some(merchant => merchant.merchant_code === code) && <MerchantCodPolicy key={code} merchantCode={code} />}
      <section className={section + " space-y-3"}>
        <label className="grid max-w-sm gap-1 text-sm">{t("Search merchant or email", "ကုန်သည် သို့မဟုတ် အီးမေးလ် ရှာရန်")}
          <input className={field} value={search} onChange={event => setSearch(event.target.value)} />
        </label>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead><tr>{[t("Account name", "အကောင့်အမည်"), t("Email", "အီးမေးလ်"), t("Status", "အခြေအနေ"), t("Action", "လုပ်ဆောင်ချက်")].map(label => <th key={label} className="p-2">{label}</th>)}</tr></thead>
            <tbody>{filtered.map(row => <tr className="border-t border-slate-700" key={row.merchant_code + row.email}>
              <td className="p-2">{row.display_label}</td><td className="p-2">{row.email}</td><td className="p-2">{row.state}
                {row.activation_method === "GOOGLE" && <div>{t("Google", "Google")}</div>}
                {row.activation_method === "EMAIL_VERIFICATION" && <div>{t("Email verification","အီးမေးလ် အတည်ပြုခြင်း")}</div>}
                {row.activation_method === "TEMPORARY_PASSWORD" && <div>{t("Temporary password", "ယာယီစကားဝှက်")}</div>}
              </td>
              <td className="flex flex-wrap gap-2 p-2">
                {row.state === "VERIFIED" && <button disabled={busy} className={primary} onClick={() => void mutate("approve", { merchant_code: row.merchant_code, email: row.email! })}>{t("Approve", "အတည်ပြုရန်")}</button>}
                {row.state === "REMOVED"
                  ? <button disabled={busy} className={button} onClick={() => void mutate("restore", { merchant_code: row.merchant_code, email: row.email! })}>{t("Restore", "ပြန်လည်ခွင့်ပြုရန်")}</button>
                  : <button disabled={busy} className={button} onClick={() => {
                    if (window.confirm(t("Remove sign-in access for this email?", "ဤအီးမေးလ်ဖြင့် ဝင်ရောက်ခွင့်ကို ပယ်ဖျက်မည်လား။"))) void mutate("remove", { merchant_code: row.merchant_code, email: row.email! });
                  }}>{t("Remove access", "ဝင်ရောက်ခွင့် ပယ်ဖျက်ရန်")}</button>}
              </td>
            </tr>)}</tbody>
          </table>
          {!filtered.length && <p className="p-2 text-slate-300">{t("No matching logins.", "ကိုက်ညီသော အကောင့် မတွေ့ပါ။")}</p>}
        </div>
      </section>
      {access.superadmin && <>
        {adminErrors.map(message => <p key={message} role="alert" className="text-amber-300">{message}</p>)}
        <form className={section + " space-y-3"} onSubmit={event => {
          event.preventDefault();
          void mutate("permission", { scope, subject, setting });
        }}>
          <h2 className="font-semibold">{t("Management permissions", "စီမံခန့်ခွဲခွင့်များ")}</h2>
          <p className="text-sm text-slate-300">{t("A person’s setting takes priority over their role. Default removes the override.", "လူတစ်ဦးချင်း သတ်မှတ်ချက်က ရာထူးသတ်မှတ်ချက်ထက် အရင်သက်ရောက်ပါသည်။ Default ဖြင့် မူလသတ်မှတ်ချက် ပြန်သုံးနိုင်ပါသည်။")}</p>
          <div className="flex flex-wrap items-end gap-3">
            <label className="grid gap-1 text-sm">{t("Apply to", "သက်ရောက်မည့်အုပ်စု")}
              <select className={field} value={scope} onChange={event => {
                setScope(event.target.value);
                setSubject(event.target.value === "role" ? "operations-manager" : "");
              }}><option value="role">{t("Role", "ရာထူး")}</option><option value="person">{t("Person", "လူတစ်ဦး")}</option></select>
            </label>
            {scope === "role" ? <label className="grid gap-1 text-sm">{t("Staff role", "ဝန်ထမ်းရာထူး")}
              <input className={field} list="merchant-management-roles" value={subject} onChange={event => setSubject(event.target.value)} required />
              <datalist id="merchant-management-roles">{["operations-manager", "marketing", "customer-service", "admin", "business-development-manager", "branch-office-manager"].map(role => <option key={role} value={role} />)}</datalist>
            </label> : <>
              <label className="grid gap-1 text-sm">{t("Find staff", "ဝန်ထမ်း ရှာရန်")}
                <input className={field} value={staffSearch} onChange={event => setStaffSearch(event.target.value)} />
              </label>
              <label className="grid gap-1 text-sm">{t("Staff account", "ဝန်ထမ်းအကောင့်")}
                <select className={field} value={subject} onChange={event => setSubject(event.target.value)} required>
                  <option value="">{t("Select…", "ရွေးချယ်ပါ")}</option>
                  {staff.map(person => <option key={person.auth_user_id} value={person.auth_user_id}>{person.full_name} ({person.email})</option>)}
                </select>
              </label>
            </>}
            <label className="grid gap-1 text-sm">{t("Setting", "သတ်မှတ်ချက်")}
              <select className={field} value={setting} onChange={event => setSetting(event.target.value)}>
                <option value="REVOKE">{t("Revoke", "ရုပ်သိမ်းရန်")}</option><option value="ALLOW">{t("Allow", "ခွင့်ပြုရန်")}</option><option value="DEFAULT">{t("Default", "မူလအတိုင်း")}</option>
              </select>
            </label>
            <button className={primary} disabled={busy}>{t("Save permission", "ခွင့်ပြုချက် သိမ်းရန်")}</button>
          </div>
          {permissions.length > 0 && <details className="text-sm text-slate-300"><summary>{t("Current overrides", "လက်ရှိ သတ်မှတ်ချက်များ")}</summary>
            <ul className="space-y-1 break-all pt-2">{permissions.map(item => <li key={item.subject_type + item.subject}>{item.subject_type} · {item.subject} · {item.allowed ? "ALLOW" : "REVOKE"}</li>)}</ul>
          </details>}
        </form>
        <section className={section + " space-y-2"}>
          <h2 className="font-semibold">{t("Recent audit history", "လတ်တလော လုပ်ဆောင်မှုမှတ်တမ်း")}</h2>
          <ul className="divide-y divide-slate-700 text-sm">{audit.map(item => <li key={item.created_at + item.resource_id + item.action} className="py-2">
            <div>{item.action} · {item.details?.email || item.resource_id}</div>
            <div className="text-slate-300">{item.actor_email} · {new Date(item.created_at).toLocaleString("en-GB", { timeZone: "Asia/Yangon" })}</div>
          </li>)}</ul>
        </section>
      </>}
    </>}
  </main>;
}
