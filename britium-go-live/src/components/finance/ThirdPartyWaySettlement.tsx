import { useEffect, useRef, useState, type FormEvent } from "react";
import { supabase } from "@/integrations/supabase/client";
import ProviderStatementReview, { type StatementEvidence } from "./ProviderStatementReview";
import { useProviderReconciliationLive } from "@/hooks/useProviderReconciliationLive";

type IncomeBasis = "COMMISSION" | "DELIVERY_SHARE" | "PROVIDER_COST";
type Way = {
  delivery_way_id: string;
  manual_way_ids?: string[];
  merchant_code: string | null;
  provider_code: string | null;
  outcome?: string;
  cs_revision?: number;
  cs_evidence_ref?: string | null;
  handover_manifest_ref?: string | null;
  cost_ledger_provider?: string | null;
  pending_cost_mmk?: number | null;
  ready_for_finance?: boolean;
  previously_posted?: boolean;
  expected_cod_mmk: number | null;
  registered_cod_mmk?: number | null;
  additional_customer_delivery_fee_mmk?: number | null;
  received_cod_mmk?: number;
  cod_deduction_mmk?: number;
  income_basis?: IncomeBasis;
  commission_mmk?: number | null;
  delivery_charge_mmk?: number | null;
  provider_share_mmk?: number | null;
  britium_income_mmk?: number;
  settlement_reference?: string;
  delivery_reference?: string;
  confirmed_at?: string;
};
type Provider = { provider_code: string; display_name: string };
type Page = { total: number; rows: Way[]; providers?: Provider[]; britium_income_mmk?: number };
const pageSize = 50;
const input = "mt-1 block w-full rounded-lg border border-slate-500 bg-[#071827] p-2 text-sm text-white";
const button = "rounded-lg border border-sky-400/40 bg-[#123149] px-3 py-2 text-sm text-white hover:bg-[#1c4562] disabled:opacity-50";
const cells = "whitespace-nowrap px-3 py-2";
const money = (value: number | null | undefined) => value == null ? "—" : Number(value).toLocaleString("en-US", { maximumFractionDigits: 2 });
const date = (value: string | undefined) => value
  ? new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "Asia/Yangon" }).format(new Date(value)) : "—";
function errorText(error: unknown) {
  if (!error || typeof error !== "object") return "Unable to complete the Finance request.";
  if ("code" in error && error.code === "PGRST202") return "Third-party settlement is awaiting database setup.";
  if ("message" in error && String(error.message).includes("be_third_party_way_settlements_check")) return "Settlement amounts or evidence failed validation. Confirm the COD total, deduction explanation and delivery-charge/provider-share figures against the statement.";
  return "message" in error ? String(error.message) : "Unable to complete the Finance request.";
}
// The generated Supabase types predate these migration-backed RPCs.
const financeClient = supabase as unknown as {
  rpc(name: string, values: Record<string, unknown>): Promise<{ data: unknown; error: { code: string; message: string } | null }>;
};

export default function ThirdPartyWaySettlement({
  language = "en", incomeOnly = false,
}: { language?: "en" | "my"; incomeOnly?: boolean }) {
  const t = (en: string, my: string) => language === "my" ? my : en;
  const [mode, setMode] = useState<"PENDING" | "CONFIRMED">(incomeOnly ? "CONFIRMED" : "PENDING");
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [offset, setOffset] = useState(0);
  const [revision, setRevision] = useState(0);
  const [page, setPage] = useState<Page | null>(null);
  const [selected, setSelected] = useState<Way | null>(null);
  const [statement, setStatement] = useState<StatementEvidence | null>(null);
  useProviderReconciliationLive(() => setRevision(current => current + 1), !!selected);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    void (async () => {
      try {
        const { data, error } = await financeClient.rpc("be_finance_third_party_settlements_v1", {
          p_status: mode, p_search: search || null, p_offset: offset,
          p_from: mode === "CONFIRMED" ? from || null : null,
          p_to: mode === "CONFIRMED" ? to || null : null,
        });
        if (error) throw error;
        if (active) setPage(data as Page);
      } catch (error) {
        if (active) { setPage(null); setError(errorText(error)); }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [mode, search, from, to, offset, revision]);

  async function openEvidence(wayId: string, evidence: StatementEvidence) {
    setError("");setSuccess("");
    try {
      const { data, error } = await financeClient.rpc("be_finance_third_party_settlements_v1", {
        p_status: "PENDING", p_search: wayId, p_offset: 0, p_from: null, p_to: null,
      });
      if (error) throw error;
      const result = data as Page;
      const way = result.rows.find(row=>row.delivery_way_id===wayId && row.ready_for_finance);
      if (!way) throw new Error("This Way is no longer ready for Finance review. Refresh the evidence.");
      if (Number(way.expected_cod_mmk)!==Number(evidence.statement_cod_mmk) || way.provider_code?.toUpperCase()!==evidence.provider.toUpperCase()) throw new Error("Current COD or provider has changed. Refresh the evidence.");
      setMode("PENDING");setSearch(wayId);setSearchInput(wayId);setOffset(0);setPage(result);setStatement(evidence);setSelected(way);
    } catch (error) { setError(errorText(error)); }
  }
  function switchMode(next: "PENDING" | "CONFIRMED") {
    if (next === mode) return;
    setPage(null);
    setOffset(0);
    setSelected(null);
    setStatement(null);
    setMode(next);
  }
  function saved(way: string) {
    setSelected(null);
    setStatement(null);
    setSuccess(way);
    setOffset(0);
    setRevision(current => current + 1);
  }

  return <section className="space-y-4 rounded-xl border border-slate-600 bg-[#0d253b] p-4 text-white">
    <h2 className="text-lg font-bold">{incomeOnly
      ? t("Confirmed Third-Party Britium Income", "အတည်ပြုပြီး ပြင်ပဝန်ဆောင်မှုမှ Britium ဝင်ငွေ")
      : t("Third-Party Way Settlement", "ပြင်ပဝန်ဆောင်မှု Way ငွေရှင်းခြင်း")}</h2>
    <p className="text-sm text-slate-300">{incomeOnly
      ? t("Totals use the Finance confirmation date in Myanmar and include the confirmed Britium share once per Way. COD and estimated charges are excluded.",
        "မြန်မာစံတော်ချိန် ဘဏ္ဍာရေးအတည်ပြုရက်အလိုက် Way တစ်ခုစီ၏ အတည်ပြုပြီး Britium ဝေစုကို တစ်ကြိမ်သာ တွက်ပါသည်။ COD နှင့် ခန့်မှန်းပို့ဆောင်ခ မပါဝင်ပါ။")
      : t("Use the provider’s delivery evidence and settlement statement to verify each Way, COD and Britium’s share.",
        "Provider ၏ ပို့ဆောင်မှုအထောက်အထားနှင့် ငွေရှင်းစာရင်းကို သုံး၍ Way၊ COD နှင့် Britium ဝေစုကို စစ်ပါ။")}</p>
    {!incomeOnly && <ProviderStatementReview onReview={(id,evidence)=>{void openEvidence(id,evidence);}} />}
    {!incomeOnly && <div className="flex flex-wrap gap-2">
      <button className={button} type="button" aria-pressed={mode === "PENDING"} onClick={() => switchMode("PENDING")}>{t("Pending review","စစ်ဆေးရန်")}</button>
      <button className={button} type="button" aria-pressed={mode === "CONFIRMED"} onClick={() => switchMode("CONFIRMED")}>{t("Confirmed","အတည်ပြုပြီး")}</button>
    </div>}
    <form className="flex flex-wrap items-end gap-3" onSubmit={event => {
      event.preventDefault(); setOffset(0); setSearch(searchInput.trim()); setSelected(null); setStatement(null); setRevision(current => current + 1);
    }}>
      <label className="text-sm">{t("Way ID, provider or merchant","Way ID၊ provider သို့မဟုတ် ကုန်သည်")}
        <input className={input} value={searchInput} onChange={event => setSearchInput(event.target.value)} maxLength={100} />
      </label>
      {mode === "CONFIRMED" && <>
        <label className="text-sm">{t("Confirmed from","အတည်ပြုရက်မှ")}<input className={input} type="date" value={from} max={to || undefined} onChange={event => { setFrom(event.target.value); setOffset(0); }} /></label>
        <label className="text-sm">{t("Confirmed through","အတည်ပြုရက်အထိ")}<input className={input} type="date" value={to} min={from || undefined} onChange={event => { setTo(event.target.value); setOffset(0); }} /></label>
      </>}
      <button className={button} type="submit">{t("Search / Refresh","ရှာရန် / ပြန်တင်ရန်")}</button>
    </form>
    {success && <p role="status" className="text-emerald-300">{success} {t("settlement confirmed","ငွေရှင်းမှု အတည်ပြုပြီး")}</p>}
    {error && <p role="alert" className="text-red-300">{error}</p>}
    {selected && <ReviewForm key={selected.delivery_way_id} way={selected} providers={page?.providers || []} statement={statement} onCancel={() => {setSelected(null);setStatement(null);}} onSave={saved} />}
    {loading && <p role="status" className="text-slate-300">{t("Loading Ways…","Way စာရင်း ရယူနေသည်…")}</p>}
    {!loading && page && <>
      {mode === "CONFIRMED" && <p className="font-semibold text-emerald-200">{t("Confirmed net Britium income","အတည်ပြုပြီး Britium ဝင်ငွေ")} <span className="ml-2">{money(page.britium_income_mmk)} MMK</span></p>}
      <div className="overflow-x-auto rounded-lg border border-slate-600">
        <table className="w-full text-left text-sm">
          <thead className="bg-[#20415b]"><tr>
            <th className={cells}>System Way ID</th><th className={cells}>Manual Way ID</th><th className={cells}>Provider</th><th className={cells}>{t("Merchant","ကုန်သည်")}</th>
            <th className={cells}>{t("Expected COD (MMK)","မျှော်မှန်း COD (MMK)")}</th>
            {mode === "PENDING" ? <>
              <th className={cells}>{t("Delivery status","ပို့ဆောင်မှုအခြေအနေ")}</th>
              <th className={cells}>{t("Pending provider cost (MMK)","စိစစ်ဆဲ provider စရိတ် (MMK)")}</th>
              <th className={cells}>{t("Finance review","ဘဏ္ဍာရေး စစ်ဆေးမှု")}</th>
            </> : <>
              <th className={cells}>COD received (MMK)</th><th className={cells}>COD deduction (MMK)</th>
              <th className={cells}>Commission (MMK)</th><th className={cells}>Delivery charge (MMK)</th>
              <th className={cells}>Provider share or cost (MMK)</th><th className={cells}>Net Britium income (MMK)</th>
              <th className={cells}>Delivery evidence</th><th className={cells}>Settlement reference</th><th className={cells}>Confirmed date</th>
            </>}
          </tr></thead>
          <tbody>{page.rows.map(way => <tr key={way.delivery_way_id} className="border-t border-white/15">
            <td className={cells}>{way.delivery_way_id}</td><td className={cells}>{way.manual_way_ids?.join(", ") || "—"}</td><td className={cells}>{way.provider_code || "—"}</td>
            <td className={cells}>{way.merchant_code || "—"}</td>
            <td className={cells}>
              {money(way.expected_cod_mmk)}
              {Number(way.additional_customer_delivery_fee_mmk) > 0 && <div className="text-xs text-slate-300">
                {money(way.registered_cod_mmk)} + {money(way.additional_customer_delivery_fee_mmk)} {t("delivery fee", "ပို့ဆောင်ခ")}
              </div>}
            </td>
            {mode === "PENDING" ? <>
              <td className={cells}>{way.outcome?.replaceAll("_", " ")}</td>
              <td className={cells}>{money(way.pending_cost_mmk)} {way.cost_ledger_provider && <span className="text-xs text-slate-400">({way.cost_ledger_provider})</span>}</td>
              <td className={cells}>{way.ready_for_finance
                ? <button className={button} type="button" onClick={() => {setStatement(null);setSelected(way);}}>{t("Review Way","Way စစ်ရန်")}</button>
                : way.previously_posted ? t("Previously posted","စာရင်းသွင်းပြီး") : t("Follow-up required","ဆက်လက်စစ်ဆေးရန်")}</td>
            </> : <>
              <td className={cells}>{money(way.received_cod_mmk)}</td><td className={cells}>{money(way.cod_deduction_mmk)}</td>
              <td className={cells}>{money(way.commission_mmk)}</td><td className={cells}>{money(way.delivery_charge_mmk)}</td>
              <td className={cells}>{money(way.provider_share_mmk)}</td><td className={cells}>{money(way.britium_income_mmk)}</td>
              <td className={cells}>{way.delivery_reference}</td><td className={cells}>{way.settlement_reference}</td><td className={cells}>{date(way.confirmed_at)}</td>
            </>}
          </tr>)}</tbody>
        </table>
        {!page.rows.length && <p className="p-3 text-slate-300">{t("No Ways match.","ကိုက်ညီသော Way မရှိပါ။")}</p>}
      </div>
      <div className="flex items-center gap-3">
        <button type="button" className={button} disabled={!offset} onClick={() => setOffset(n => Math.max(0, n - pageSize))}>{t("Previous","ယခင်")}</button>
        <span>{page.total ? offset + 1 : 0}–{Math.min(offset + pageSize, page.total)} / {page.total}</span>
        <button type="button" className={button} disabled={offset + pageSize >= page.total} onClick={() => setOffset(n => n + pageSize)}>{t("Next","နောက်")}</button>
      </div>
    </>}
  </section>;
}

function ReviewForm({ way, providers, statement, onCancel, onSave }: {
  way: Way; providers: Provider[]; statement?: StatementEvidence | null; onCancel: () => void; onSave: (way: string) => void;
}) {
  const [basis, setBasis] = useState<IncomeBasis>(() => way.expected_cod_mmk != null && Number(way.expected_cod_mmk) === 0 ? "PROVIDER_COST" : "DELIVERY_SHARE");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  const deductionFromStatement = statement ? Number(statement.provider_charge_mmk)+Number(statement.cod_fee_mmk) : null;
  useEffect(() => { heading.current?.focus(); }, []);
  const isDeliveryShare = basis === "DELIVERY_SHARE";
  const providerCostOnly = basis === "PROVIDER_COST";
  const confirmedProvider = way.provider_code?.trim().toUpperCase() || "";
  const providerMismatch = way.cost_ledger_provider && way.cost_ledger_provider.toUpperCase() !== confirmedProvider;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const values = new FormData(event.currentTarget);
    const text = (name: string) => String(values.get(name) ?? "").trim();
    const amount = (name: string) => text(name) === "" ? null : Number(text(name));
    const received = providerCostOnly ? 0 : amount("received");
    const deduction = providerCostOnly ? 0 : amount("deduction");
    const charge = isDeliveryShare ? amount("charge") : null;
    const share = isDeliveryShare || providerCostOnly ? amount("share") : null;
    const note = text("note");
    const selectedProvider = text("provider").toUpperCase();
    const cents = (value: number | null) => value == null || !Number.isFinite(value) || value < 0
      ? null : Math.round(value * 100);
    const expected = cents(way.expected_cod_mmk == null ? null : Number(way.expected_cod_mmk));
    const receivedCents = cents(received), deductionCents = cents(deduction);
    if (expected == null || receivedCents == null || deductionCents == null || receivedCents + deductionCents !== expected) {
      setError("COD received + documented deductions must equal " + money(way.expected_cod_mmk) + " MMK. Check the provider statement; do not change amounts just to make them match.");
      return;
    }
    if ((providerCostOnly || (deduction ?? 0) > 0) && note.length < 8) {
      setError("Enter a statement-based explanation of at least 8 characters for the deduction or provider charge.");
      return;
    }
    if (isDeliveryShare && charge != null && share != null && share > charge) {
      if (selectedProvider !== "DK DELIVERY" || confirmedProvider !== "DK DELIVERY") {
        setError("Provider share exceeds delivery charge. Verify the statement and income basis.");
        return;
      }
      if (note.length < 8) {
        setError("DK provider cost exceeds the delivery charge. Explain the verified loss from the statement in at least 8 characters.");
        return;
      }
    }
    setBusy(true);
    setError("");
    try {
      const { error } = await financeClient.rpc("be_finance_confirm_third_party_way_v1", {
        p_way_id: way.delivery_way_id, p_cs_revision: way.cs_revision, p_expected_cod_mmk: way.expected_cod_mmk,
        p_provider_code: selectedProvider, p_delivery_reference: text("delivery_reference"),
        p_settlement_reference: text("settlement_reference"), p_received_cod_mmk: received,
        p_cod_deduction_mmk: deduction, p_deduction_note: note || null,
        p_income_basis: basis, p_commission_mmk: basis === "COMMISSION" ? amount("commission") : null,
        p_delivery_charge_mmk: providerCostOnly ? 0 : charge,
        p_provider_share_mmk: share,
      });
      if (error) throw error;
      onSave(way.delivery_way_id);
    } catch (error) { setError(errorText(error)); }
    finally { setBusy(false); }
  }

  const amountField = (name: string, label: string, defaultValue?: string) =>
    <label className="text-sm" key={name}>{label}<input className={input} name={name} type="number" min="0" step="0.01" required defaultValue={defaultValue} /></label>;

  return <form className="space-y-3 rounded-lg border border-sky-400/40 bg-[#102f49] p-4" onSubmit={submit} aria-label={"Finance settlement for " + way.delivery_way_id}>
    <h3 ref={heading} tabIndex={-1} className="font-semibold">Confirm {way.delivery_way_id}</h3>
    <p>Manual Way ID: {way.manual_way_ids?.join(", ") || "—"}</p>
    <p className="text-sm">
      Expected customer collection {money(way.expected_cod_mmk)} MMK
      {Number(way.additional_customer_delivery_fee_mmk) > 0 && <>
        {" "}({money(way.registered_cod_mmk)} MMK registered COD + {money(way.additional_customer_delivery_fee_mmk)} MMK delivery fee)
      </>}. Use the posted receipt or statement amount.
    </p>
    {confirmedProvider === "DK DELIVERY" && Number(way.additional_customer_delivery_fee_mmk) > 0 && <p role="note" className="rounded-md border border-amber-400/40 bg-amber-950/30 p-2 text-sm text-amber-200">
      DK: The registered COD omitted the stored delivery tariff. Verify the total against the DK statement before confirming. ပစ္စည်းတန်ဖိုး + ပို့ဆောင်ခ စုစုပေါင်းကို DK ငွေရှင်းစာရင်းနှင့် တိုက်စစ်ပါ။
    </p>}
    {confirmedProvider === "DK DELIVERY" && <p className="text-sm text-slate-300">If verified DK provider cost exceeds the delivery charge, enter both actual amounts and explain the loss below. Net Britium income will be negative.</p>}
    {way.handover_manifest_ref && <p className="text-sm">Warehouse manifest {way.handover_manifest_ref}</p>}
    {providerMismatch && <p className="text-sm text-amber-200">Provider ledger lists {way.cost_ledger_provider}. Check this against the delivery evidence and settlement statement.</p>}
    {statement && <p className="rounded border border-emerald-400/40 bg-emerald-950/30 p-2 text-sm">Imported statement: {statement.provider_waybill} · paid {statement.payment_date} · provider fee {money(Number(statement.provider_charge_mmk))} MMK · COD fee {money(Number(statement.cod_fee_mmk))} MMK. Verify the receipt and Britium income before confirming; no income amount is assumed.</p>}
    <div className="grid gap-3 md:grid-cols-3">
      <label className="text-sm">Verified provider
        <select className={input} name="provider" required defaultValue={providers.some(p => p.provider_code === confirmedProvider) ? confirmedProvider : ""}>
          <option value="">Select provider</option>{providers.map(p => <option key={p.provider_code} value={p.provider_code}>{p.display_name}</option>)}
        </select>
      </label>
      <label className="text-sm">Delivery evidence reference<input className={input} name="delivery_reference" required minLength={3} maxLength={500} defaultValue={statement?.provider_waybill || way.cs_evidence_ref || ""} /></label>
      <label className="text-sm">Finance receipt or settlement reference<input className={input} name="settlement_reference" required minLength={3} maxLength={500} defaultValue={statement ? [statement.source_document,statement.payment_date,statement.provider_waybill].filter(Boolean).join(" / ") : ""} /></label>
      {!providerCostOnly && <>
        {amountField("received", "COD actually received (MMK)",statement?.net_receipt_mmk)}
        {amountField("deduction", "Documented deduction from COD (MMK)", deductionFromStatement==null?"0":String(deductionFromStatement))}
      </>}
      <label className="text-sm">{providerCostOnly ? "Provider-only charge explanation" : confirmedProvider === "DK DELIVERY" ? "Deduction / DK loss explanation" : "Deduction explanation"}
        <input className={input} name="note" defaultValue={statement ? "Provider delivery charge "+statement.provider_charge_mmk+" MMK; COD fee "+statement.cod_fee_mmk+" MMK per statement." : ""} required={providerCostOnly} minLength={providerCostOnly ? 8 : undefined} maxLength={1000} />
      </label>
      <label className="text-sm">Britium income basis
        <select className={input} value={basis} onChange={event => setBasis(event.target.value as IncomeBasis)}>
          <option value="DELIVERY_SHARE">Delivery charge less provider share</option><option value="COMMISSION">Commission earned by Britium</option>
          {way.expected_cod_mmk != null && Number(way.expected_cod_mmk) === 0 && <option value="PROVIDER_COST">Provider charge only (zero customer COD)</option>}
        </select>
      </label>
      {isDeliveryShare ? <>
        {amountField("charge", "Verified delivery charge (MMK)")}
        {amountField("share", "Verified provider share (MMK)")}
      </> : providerCostOnly ? amountField("share", "Verified provider cost (MMK)") : amountField("commission", "Verified Britium commission (MMK)")}
    </div>
    <label className="flex gap-2 text-sm"><input type="checkbox" required />I verified delivery, the COD reconciliation and Britium’s income against the supporting evidence.</label>
    {error && <p role="alert" className="text-red-300">{error}</p>}
    <div className="flex gap-2">
      <button className={button} type="submit" disabled={busy}>{busy ? "Confirming…" : "Confirm settlement and income"}</button>
      <button className={button} type="button" disabled={busy} onClick={onCancel}>Cancel</button>
    </div>
  </form>;
}
