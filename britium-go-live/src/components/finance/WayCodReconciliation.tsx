import { useState, type FormEvent } from "react";
import { supabase } from "@/integrations/supabase/client";

type Mode = "DIRECT" | "THIRD_PARTY";
type AmountField = "advance" | "gross_cod" | "provider_remitted" | "provider_deductions" |
  "merchant_provider_deductions" | "merchant_delivery_fee" | "merchant_delivery_received" | "britium_fee";
type ReferenceField = "advance_reference" | "fee_receipt_reference" | "statement_reference";
type Inputs = Partial<Record<AmountField, number> & Record<ReferenceField, string>> & {
  mode: Mode;
  delivery_fee_handling: "SEPARATE" | "NETTED";
};
type Reconciliation = {
  way_id: string;
  merchant_id: string;
  status: string;
  settlement_timing: string;
  version: number;
  can_save: boolean;
  locked: boolean;
  provider_confirmed: boolean;
  can_record_advance: boolean;
  can_verify: boolean;
  recorded_advance: number | null;
  verified_version: number | null;
  confirmed_statement_reference?: string;
  inputs: Inputs;
  calculation: {
    gross_cod: number;
    provider_remitted: number | null;
    provider_deductions: number;
    britium_borne_provider_deductions: number;
    existing_merchant_payable: number | null;
    has_balance: boolean;
    merchant_delivery_outstanding: number;
    merchant_payout: number;
    merchant_recovery: number;
  };
};

const input = "mt-1 block w-full rounded-lg border border-slate-500 bg-[#071827] px-3 py-2 text-sm text-white";
const button = "rounded-lg border border-sky-400/50 px-3 py-2 text-sm font-bold text-sky-200 disabled:opacity-50";
const money = (value: number | null) => value == null ? "—" : Number(value).toLocaleString("en-US", {
  style: "currency", currency: "MMK", maximumFractionDigits: 2,
});

export default function WayCodReconciliation() {
  const [way, setWay] = useState("");
  const [data, setData] = useState<Reconciliation>();
  const [inputs, setInputs] = useState<Inputs>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [dirty, setDirty] = useState(false);
  const [method, setMethod] = useState("CASH");
  const [evidence, setEvidence] = useState("");
  const [savedInputKey, setSavedInputKey] = useState("");
  const verified = data?.version != null && data.version === data.verified_version;
  const savedInputs = Boolean(data?.version && inputs && savedInputKey === JSON.stringify(inputs));

  async function request(action: "lookup" | "preview" | "save", event?: FormEvent) {
    event?.preventDefault();
    if (busy || (action === "lookup" ? !way.trim() : !data || !inputs)) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const { data: next, error: failure } = await (supabase as unknown as {
        rpc(name: string, args: Record<string, unknown>): Promise<{ data: Reconciliation; error: { message: string } | null }>;
      }).rpc("be_finance_way_cod_reconciliation", {
        p_way_id: action === "lookup" ? way.trim() : data?.way_id,
        p_inputs: action === "lookup" ? null : inputs,
        p_expected_version: action === "save" ? data?.version : null,
        p_save: action === "save",
      });
      if (failure) throw new Error(failure.message);
      setData(next);
      setInputs(next.inputs);
      setWay(next.way_id);
      setDirty(false);
      if (action !== "preview") setSavedInputKey(JSON.stringify(next.inputs));
      if (action === "lookup") setEvidence("");
      if (action === "save") setNotice("Draft saved · စိစစ်ရန် မူကြမ်း သိမ်းပြီးပါပြီ။");
    } catch (failure) {
      if (action === "lookup") { setData(undefined); setInputs(undefined); }
      setError(failure instanceof Error ? failure.message : "Could not load the COD reconciliation.");
    } finally {
      setBusy(false);
    }
  }

  async function confirm(action: "RECORD_ADVANCE" | "VERIFY") {
    if (!data || busy || !savedInputs) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const client = supabase as unknown as {
        rpc(name: string, args: Record<string, unknown>): Promise<{ data: Reconciliation; error: { message: string } | null }>;
      };
      const result = await client.rpc("be_finance_confirm_way_cod", {
        p_way_id: data.way_id, p_action: action, p_version: data.version,
        p_method: action === "RECORD_ADVANCE" ? method : null,
        p_evidence: action === "RECORD_ADVANCE" ? evidence.trim() : null,
      });
      if (result.error) throw new Error(result.error.message);
      const updated = await client.rpc("be_finance_way_cod_reconciliation", { p_way_id: data.way_id });
      if (updated.error) {
        setNotice("Confirmation succeeded. Reload the Way to see the current status.");
        return;
      }
      setData(updated.data);
      setNotice(action === "VERIFY" ? "Verified for merchant settlement." : "Pickup payment recorded. Accounting entry is ready for review.");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not confirm this Way.");
    } finally {
      setBusy(false);
    }
  }

  function change<K extends keyof Inputs>(key: K, value: Inputs[K]) {
    setInputs(current => current ? { ...current, [key]: value } : current);
    setDirty(true);
    setNotice("");
  }

  function amount(key: AmountField, label: string, placeholder?: number) {
    return <label className="text-sm">{label}
      <input type="number" min={0} max={999999999999.99} step="0.01" className={input}
        value={inputs?.[key] ?? ""} placeholder={placeholder == null ? undefined : String(placeholder)}
        onChange={event => change(key, event.target.value === "" ? undefined : event.target.valueAsNumber)} />
    </label>;
  }

  function reference(key: ReferenceField, label: string) {
    return <label className="text-sm">{label}
      <input type="text" className={input} maxLength={200} value={inputs?.[key] ?? ""}
        onChange={event => change(key, event.target.value)} />
    </label>;
  }

  const calc = data?.calculation;
  return <details className="mx-3 my-3 rounded-xl border border-slate-600 bg-[#0a192f] p-3">
    <summary className="cursor-pointer font-bold text-sky-200">COD reconciliation by Way · Way အလိုက် COD ငွေစာရင်းတိုက်ဆိုင်ခြင်း</summary>
    <p className="my-2 text-sm text-slate-300">Save the calculation, record any confirmed pickup payment, and have a separate Finance approver verify the Way. Verified amounts flow into the payout batch.</p>
    <form className="flex flex-wrap items-end gap-2" onSubmit={event => void request("lookup", event)}>
      <label className="text-sm">Way ID
        <input className={input} value={way} maxLength={100} onChange={event => setWay(event.target.value)} />
      </label>
      <button type="submit" className={button} disabled={busy || !way.trim()}>Load Way</button>
    </form>
    {error && <p role="alert" className="mt-2 text-sm text-rose-300">{error}</p>}
    {notice && <p role="status" className="mt-2 text-sm text-emerald-300">{notice}</p>}
    {data && inputs && calc && <div className="mt-4 space-y-4">
      <p className="text-sm font-bold">{data.way_id} · {data.merchant_id} · {data.status} · {data.settlement_timing.replaceAll("_", " ")}</p>
      {verified && <p className="text-sm font-bold text-emerald-300">Verified for settlement</p>}
      {data.recorded_advance != null && <p className="text-sm text-emerald-300">Pickup advance recorded · {money(data.recorded_advance)}</p>}
      {data.locked && <p className="text-sm text-amber-300">This Way is already settled or in an active batch. Draft editing is locked.</p>}
      <fieldset disabled={busy} className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <label className="text-sm">Collection route · ကောက်ခံပုံ
          <select className={input} value={inputs.mode} disabled={data.provider_confirmed}
            onChange={event => change("mode", event.target.value as Mode)}>
            <option value="DIRECT">Britium direct COD</option>
            <option value="THIRD_PARTY">Royal Express / third-party COD</option>
          </select>
        </label>
        {amount("advance", "Advance paid at pickup · ကြိုပေးငွေ")}
        {reference("advance_reference", "Advance payment reference · ကြိုပေးငွေ ပြေစာ/ရည်ညွှန်းချက်")}
        {inputs.mode === "THIRD_PARTY" && <>
          {data.provider_confirmed ? <p className="text-sm text-emerald-200">
            Confirmed provider statement {data.confirmed_statement_reference}
          </p> : <>
            {amount("gross_cod", "Customer COD collected by provider · ပစ္စည်းတန်ဖိုး COD", calc.gross_cod)}
            {amount("provider_remitted", "Cash remitted to Britium · လွှဲပေးငွေ")}
            {amount("provider_deductions", "Total provider deductions · Provider နုတ်ငွေ")}
            {reference("statement_reference", "Provider statement reference · ငွေရှင်းစာရင်း ရည်ညွှန်းချက်")}
          </>}
          {amount("merchant_provider_deductions", "Provider deductions borne by merchant · ကုန်သည်ကျခံရမည့် Provider နုတ်ငွေ")}
          {amount("britium_fee", "Britium charge to deduct · နုတ်ယူမည့် Britium ဝန်ဆောင်ခ")}
        </>}
        {amount("merchant_delivery_fee", "Delivery fee billed to merchant · ကုန်သည်ထံတောင်းခံသည့် ပို့ဆောင်ခ")}
        {amount("merchant_delivery_received", "Delivery fee already received · လက်ခံပြီး ပို့ဆောင်ခ")}
        {reference("fee_receipt_reference", "Delivery fee receipt reference · ပို့ဆောင်ခ ပြေစာ/ရည်ညွှန်းချက်")}
        <label className="text-sm">Unpaid merchant delivery fee · ကျန်ပို့ဆောင်ခ
          <select className={input} value={inputs.delivery_fee_handling}
            onChange={event => change("delivery_fee_handling", event.target.value as Inputs["delivery_fee_handling"])}>
            <option value="SEPARATE">Collect separately · သီးခြားကောက်ခံမည်</option>
            <option value="NETTED">Deduct from payout · ပေးရန်ငွေမှ နုတ်မည်</option>
          </select>
        </label>
      </fieldset>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={button} disabled={busy} onClick={() => void request("preview")}>Calculate balance</button>
        <button type="button" className={button} disabled={busy || !data.can_save} onClick={() => void request("save")}>Save reconciliation draft</button>
      </div>
      {data.can_record_advance && data.recorded_advance == null && data.settlement_timing === "ADVANCE_REVIEW" && Number(inputs.advance) > 0 && (
        <fieldset className="grid gap-2 rounded-lg border border-slate-600 p-3 sm:grid-cols-3" disabled={!savedInputs || busy}>
          <label className="text-sm">Actual payment method
            <select className={input} value={method} onChange={e=>setMethod(e.target.value)}>
              {["CASH","BANK_TRANSFER","KBZ_PAY","WAVE_PAY","AYA_PAY","CB_PAY","CHEQUE"].map(option=><option key={option}>{option}</option>)}
            </select>
          </label>
          <label className="text-sm">Receipt or evidence reference
            <input className={input} value={evidence} maxLength={500} onChange={e=>setEvidence(e.target.value)}/>
          </label>
          <button className={button+" self-end"} type="button" disabled={evidence.trim().length<3}
            onClick={()=>void confirm("RECORD_ADVANCE")}>Record confirmed pickup payment</button>
        </fieldset>
      )}
      {data.can_verify && !verified && <button type="button" className={button} disabled={!savedInputs||busy}
        onClick={()=>void confirm("VERIFY")}>Verify for payout batch</button>}
      {dirty ? <p className="text-sm text-slate-300">Calculate to refresh the balance.</p> : <dl className="grid grid-cols-2 gap-2 rounded-lg bg-slate-950 p-3 text-sm sm:grid-cols-3">
        <div><dt>Customer COD</dt><dd>{money(calc.gross_cod)}</dd></div>
        {inputs.mode === "THIRD_PARTY" && <>
          <div><dt>Net provider remittance</dt><dd>{money(calc.provider_remitted)}</dd></div>
          <div><dt>Total provider deductions</dt><dd>{money(calc.provider_deductions)}</dd></div>
          <div><dt>Provider costs borne by Britium</dt><dd>{money(calc.britium_borne_provider_deductions)}</dd></div>
        </>}
        <div><dt>Current settlement system payable</dt><dd>{money(calc.existing_merchant_payable)}</dd></div>
        <div><dt>Delivery fee to collect separately</dt><dd>{money(calc.merchant_delivery_outstanding)}</dd></div>
        <div><dt>Remaining merchant payout</dt><dd className="font-bold text-emerald-300">{calc.has_balance ? money(calc.merchant_payout) : "Awaiting figures"}</dd></div>
        <div><dt>Amount to recover from merchant</dt><dd>{calc.has_balance ? money(calc.merchant_recovery) : "—"}</dd></div>
      </dl>}
    </div>}
  </details>;
}
