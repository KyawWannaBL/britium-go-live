import { useEffect, useState } from "react";
import { useLanguage } from "@/contexts/LanguageContext";
import { requestSessionRpc } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";

type Policy = { settlement_mode: string; territory: string; office_scope: string; branch_code: string; threshold_mmk: string };
type Setup = { policy: Policy | null; regions: string[]; branches: { code: string; name: string }[] };

const defaults = { settlement_mode: "DEFAULT", territory: "YANGON", office_scope: "ANY", branch_code: "", threshold_mmk: "200000" };
const field = "min-h-10 rounded-lg border border-slate-500 bg-slate-950 px-3 py-2 text-slate-100";

export default function MerchantCodPolicy({ merchantCode }: { merchantCode: string }) {
  const { t } = useLanguage();
  const { session } = useAuth();
  const token = session?.access_token || "";
  const [setup, setSetup] = useState<Setup>();
  const [policy, setPolicy] = useState(defaults);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const request = new AbortController();
    void requestSessionRpc<Setup>(token, "be_manage_merchant_cod_policy", { p_merchant: merchantCode }, request.signal).then(next => {
      if (request.signal.aborted) return;
      setError("");
      setSetup(next);
      if (next.policy) setPolicy({ ...next.policy, threshold_mmk: String(next.policy.threshold_mmk ?? "") });
    }).catch(problem => {
      if (!request.signal.aborted) setError(problem instanceof Error ? problem.message : String(problem));
    });
    return () => request.abort();
  }, [merchantCode, token]);

  function change(key: keyof Policy, value: string) {
    setSaved(false);
    setPolicy(previous => ({ ...previous, [key]: value }));
  }

  return <form className="space-y-3 rounded-xl border border-slate-700 bg-slate-900 p-4" onSubmit={async event => {
    event.preventDefault();
    setBusy(true);
    setSaved(false);
    setError("");
    try {
      await requestSessionRpc<Setup>(token, "be_manage_merchant_cod_policy", { p_merchant: merchantCode, p_policy: policy });
      setSaved(true);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem));
    } finally {
      setBusy(false);
    }
  }}>
    <h2 className="font-semibold">{t("COD settlement policy", "COD စာရင်းရှင်းလင်းမှု မူဝါဒ")}</h2>
    {!setup && !error && <p>{t("Loading…", "ရယူနေပါသည်။")}</p>}
    {error && <p role="alert" className="text-rose-300">{error}</p>}
    {saved && <p role="status" className="text-emerald-300">{t("Policy saved.", "မူဝါဒ သိမ်းပြီးပါပြီ။")}</p>}
    {setup && <>
      <p className="text-sm text-slate-300">{t("Finance uses this policy to identify advances for review. A blank limit covers any positive COD in the selected direct-delivery territory.", "Finance သည် ကြိုတင်ရှင်းနိုင်သည့်စာရင်းကို ဤမူဝါဒဖြင့် စစ်ဆေးပါသည်။ သတ်မှတ်ငွေ မဖြည့်ပါက ရွေးချယ်ထားသော ဒေသရှိ တိုက်ရိုက်ပို့ဆောင်မှု၏ COD ပမာဏအားလုံးကို သုံးပါသည်။")}</p>
      <div className="flex flex-wrap items-end gap-3">
        <label className="grid gap-1 text-sm">{t("When to settle", "စာရင်းရှင်းမည့်အချိန်")}
          <select className={field} value={policy.settlement_mode} onChange={event => change("settlement_mode", event.target.value)}>
            <option value="DEFAULT">{t("Britium default", "Britium မူလစည်းမျဉ်း")}</option>
            <option value="AFTER_DELIVERY">{t("Always after confirmed delivery", "ပေးပို့ပြီးမှ ရှင်းလင်းရန်")}</option>
            <option value="ADVANCE">{t("Advance in selected territory", "ရွေးထားသော ဒေသတွင် ကြိုတင်ရှင်းရန်")}</option>
          </select>
        </label>
        {policy.settlement_mode === "ADVANCE" && <>
          <label className="grid gap-1 text-sm">{t("Delivery territory", "ပို့ဆောင်မည့်ဒေသ")}
            <select className={field} value={policy.territory ?? ""} onChange={event => change("territory", event.target.value)} required>
              <option value="">{t("Select…", "ရွေးပါ")}</option>
              {setup.regions.map(region => <option key={region}>{region}</option>)}
            </select>
          </label>
          <label className="grid gap-1 text-sm">{t("Office scope", "သက်ဆိုင်ရာရုံး")}
            <select className={field} value={policy.office_scope} onChange={event => change("office_scope", event.target.value)}>
              <option value="ANY">{t("Any office", "ရုံးအားလုံး")}</option>
              <option value="HEAD_OFFICE">{t("Head Office", "ရုံးချုပ်")}</option>
              <option value="BRANCH">{t("Specific branch", "သတ်မှတ်ရုံးခွဲ")}</option>
            </select>
          </label>
          {policy.office_scope === "BRANCH" && <label className="grid gap-1 text-sm">{t("Branch", "ရုံးခွဲ")}
            <select className={field} value={policy.branch_code ?? ""} onChange={event => change("branch_code", event.target.value)} required>
              <option value="">{t("Select…", "ရွေးပါ")}</option>
              {setup.branches.map(branch => <option key={branch.code} value={branch.code}>{branch.name}</option>)}
            </select>
          </label>}
          <label className="grid gap-1 text-sm">{t("Advance for COD below (MMK)", "ကြိုတင်ရှင်းမည့် COD အများဆုံး (ကျပ်)")}
            <input className={field} type="number" min="1" step="1" value={policy.threshold_mmk} onChange={event => change("threshold_mmk", event.target.value)} />
          </label>
        </>}
        <button disabled={busy} className="rounded-lg bg-amber-400 px-3 py-2 font-bold text-slate-950 disabled:opacity-50">{t("Save policy", "မူဝါဒသိမ်းရန်")}</button>
      </div>
    </>}
  </form>;
}
