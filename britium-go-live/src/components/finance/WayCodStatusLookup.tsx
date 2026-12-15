import { useState, type FormEvent } from "react";
import { useLanguage } from "@/contexts/LanguageContext";
import { supabase } from "@/integrations/supabase/client";

const labels = {
  AWAITING_PICKUP_CONFIRMATION: ["Awaiting pickup confirmation", "ပစ္စည်းလက်ခံရရှိကြောင်း အတည်ပြုရန်"],
  PICKUP_ADVANCE_ELIGIBLE: ["Eligible for pickup advance", "ပစ္စည်းလက်ခံစဉ် ကြိုတင်ငွေပေးနိုင်သည်"],
  ADVANCE_RECORDED: ["Pickup advance recorded", "ကြိုတင်ငွေပေးချေမှု မှတ်တမ်းတင်ပြီး"],
  AWAITING_DELIVERY: ["Awaiting delivery", "ပို့ဆောင်ပြီးစီးရန်"],
  FINANCE_RECONCILIATION_PENDING: ["Awaiting Finance reconciliation", "ငွေစာရင်း တိုက်ဆိုင်စစ်ဆေးရန်"],
  READY_FOR_FINANCE_DRAFT: ["Ready for Finance draft", "ငွေရှင်းမူကြမ်း ပြုလုပ်နိုင်သည်"],
  PENDING_FINANCE_APPROVAL: ["Pending Finance approval", "ငွေစာရင်းဌာန အတည်ပြုရန်"],
  APPROVED_UNPAID: ["Approved, unpaid", "အတည်ပြုပြီး၊ ငွေမပေးချေရသေးပါ"],
  PARTIALLY_PAID: ["Partially paid", "ငွေတစ်စိတ်တစ်ပိုင်း ပေးချေပြီး"],
  SETTLED: ["Settled", "ငွေရှင်းပြီး"],
  CLOSED_WITHOUT_PAYMENT: ["Closed at zero balance", "လက်ကျန် သုညဖြင့် ပိတ်ပြီး"],
  ON_HOLD: ["On hold", "ငွေရှင်းဆိုင်းငံ့ထားသည်"],
  NO_CUSTOMER_COD: ["No customer COD", "လက်ခံသူထံ ငွေကောက်ခံရန်မရှိပါ"],
  ADVANCE_REVIEW: ["Pickup advance policy", "ပစ္စည်းလက်ခံစဉ် ကြိုတင်ငွေပေးချေမှု"],
  AFTER_DELIVERY: ["After delivery", "ပို့ဆောင်ပြီးမှ ငွေရှင်းရန်"],
} as const;

type Status = {
  way_id: string;
  region: string | null;
  registered_provider: string | null;
  item_price_mmk: number | null;
  pickup_confirmed: boolean;
  delivery_status: string | null;
  settlement_timing: keyof typeof labels;
  settlement_status: keyof typeof labels;
  batch_reference: string | null;
};

export default function WayCodStatusLookup() {
  const { lang } = useLanguage();
  const my = lang !== "en";
  const label = (en: string, mm: string) => my ? mm : en;
  const statusLabel = (key: keyof typeof labels) => labels[key]?.[my ? 1 : 0] ?? key;
  const [way, setWay] = useState("");
  const [record, setRecord] = useState<Status>();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  async function lookup(event: FormEvent) {
    event.preventDefault();
    if (busy || !way.trim()) return;
    setBusy(true);
    setRecord(undefined);
    setNotice("");
    try {
      const client = supabase as unknown as {
        rpc(name: string, args: { p_way_id: string }): Promise<{
          data: Status | null; error: { message: string } | null;
        }>;
      };
      const result = await client.rpc("be_cod_settlement_status_by_way", { p_way_id: way.trim() });
      if (result.error) throw new Error(result.error.message);
      if (result.data) setRecord(result.data);
      else setNotice(label("No accessible Way matches that ID.", "ဤ Way ID ဖြင့် ကြည့်ရှုနိုင်သော Way မတွေ့ပါ။"));
    } catch (error) {
      setNotice(error instanceof Error ? error.message : label("Status lookup failed.", "အခြေအနေ ရှာမတွေ့ပါ။"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <details className="mb-3 rounded-xl border border-slate-700 bg-slate-900 p-3 text-white">
      <summary className="cursor-pointer font-semibold">{label("COD settlement status by Way ID", "Way ID အလိုက် COD ငွေရှင်းအခြေအနေ")}</summary>
      <form onSubmit={lookup} className="mt-3 flex flex-wrap items-end gap-2">
        <label className="text-sm">
          {label("System Way ID", "စနစ် Way ID")}
          <input className="mt-1 block rounded-lg border border-slate-500 bg-slate-950 px-3 py-2 text-white"
            value={way} maxLength={64} disabled={busy} onChange={e => { setWay(e.target.value); setRecord(undefined); setNotice(""); }} required />
        </label>
        <button className="rounded-lg border border-sky-400 px-3 py-2 font-semibold disabled:opacity-50"
          type="submit" disabled={busy || !way.trim()}>
          {busy ? label("Checking…", "စစ်ဆေးနေသည်…") : label("Check status", "အခြေအနေ စစ်ဆေးရန်")}
        </button>
      </form>
      {notice && <p role="status" className="mt-2 text-sm text-amber-200">{notice}</p>}
      {record && (
        <section aria-live="polite" className="mt-3 rounded-lg bg-slate-800 p-3 text-sm">
          <p className="font-bold">{record.way_id} · {statusLabel(record.settlement_status)}</p>
          <dl className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
            <div><dt>{label("Settlement policy", "ငွေရှင်းစည်းမျဉ်း")}</dt><dd>{statusLabel(record.settlement_timing)}</dd></div>
            <div><dt>{label("Region", "ဒေသ")}</dt><dd>{record.region ?? "—"}</dd></div>
            <div><dt>{label("Registered provider", "မှတ်ပုံတင်ထားသည့် ပို့ဆောင်သူ")}</dt><dd>{record.registered_provider ?? "—"}</dd></div>
            <div><dt>{label("Item price", "ပစ္စည်းတန်ဖိုး")}</dt><dd>{record.item_price_mmk == null ? "—" : Number(record.item_price_mmk).toLocaleString("en-US") + " MMK"}</dd></div>
            <div><dt>{label("Pickup confirmed", "ပစ္စည်းလက်ခံရရှိကြောင်း အတည်ပြုပြီး")}</dt><dd>{record.pickup_confirmed ? label("Yes", "အတည်ပြုပြီး") : label("Pending", "စောင့်ဆိုင်းနေသည်")}</dd></div>
            <div><dt>{label("Delivery status", "ပို့ဆောင်မှုအခြေအနေ")}</dt><dd>{record.delivery_status ?? "—"}</dd></div>
            {record.batch_reference && <div><dt>{label("Finance batch", "ငွေစာရင်းအုပ်စု")}</dt><dd>{record.batch_reference}</dd></div>}
          </dl>
        </section>
      )}
    </details>
  );
}
