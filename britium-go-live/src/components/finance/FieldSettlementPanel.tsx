import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";

type Participant = "finance" | "rider" | "driver" | "helper";
type SettlementRow = {
  wayplan_id: string;
  work_date: string;
  vehicle_code?: string;
  status: string;
  expected_cod: number | null;
  cash_collected: number | null;
  digital_collected: number | null;
  total_ways: number;
  delivered_ways: number;
  failed_ways: number;
  actual_collected: number | null;
  remaining_ways: number;
  signature_status?: Partial<Record<Participant, boolean>>;
};

const control = "min-h-11 rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-950";
const action = "min-h-11 rounded-xl bg-blue-700 px-4 text-sm font-bold text-white disabled:opacity-50";
const formatMoney = (value: number | null) => value == null ? "—" : Number(value).toLocaleString() + " MMK";
const participants = ["finance", "rider", "driver", "helper"] as const;

type PanelProps = { client: SupabaseClient; role?: string; language?: string };

export default function FieldSettlementPanel({ client, role, language }: PanelProps) {
  const [date, setDate] = useState(() => new Date(Date.now() + 23_400_000).toISOString().slice(0, 10));
  const t = (en: string, my: string) => language === "my" ? my : en;

  return <section aria-label={t("Financial Settlement", "ဘဏ္ဍာရေး စာရင်းရှင်းတမ်း")} className="rounded-2xl border border-slate-200 bg-white p-4 text-slate-950 sm:p-5">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 className="text-xl font-black">{t("Financial Settlement", "ဘဏ္ဍာရေး စာရင်းရှင်းတမ်း")}</h2>
        <p className="mt-1 text-sm text-slate-600">{t(
          "Review your assigned Wayplan and sign with your full name. Finance clears the settlement after the required signatures and collection reconciliation.",
          "မိမိတာဝန်ကျ Wayplan ၏ စာရင်းကို စစ်ဆေးပြီး အမည်အပြည့်အစုံဖြင့် လက်မှတ်ထိုးပါ။ လိုအပ်သော လက်မှတ်များနှင့် ငွေစာရင်းညှိနှိုင်းမှု ပြည့်စုံလျှင် Finance မှ ရှင်းလင်းပေးပါမည်။"
        )}</p>
      </div>
      <label className="text-sm font-semibold text-slate-700">
        {t("Service date (Myanmar)", "ဝန်ဆောင်မှုရက်စွဲ (မြန်မာ)")}
        <input type="date" value={date} onChange={event => setDate(event.target.value)} className={control + " mt-1 block"} />
      </label>
    </div>
    {date && <SettlementRows key={date} client={client} role={role} language={language} date={date} />}
  </section>;
}

function SettlementRows({ client, role, language, date }: PanelProps & { date: string }) {
  const [rows, setRows] = useState<SettlementRow[]>([]);
  const [actorRole, setActorRole] = useState<string>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const request = useRef(0);
  const t = (en: string, my: string) => language === "my" ? my : en;
  const load = useCallback(async () => {
    const current = ++request.current;
    setLoading(true);
    setError("");
    try {
      const { data, error } = await client.rpc("be_finance_field_settlement_center_v1", { p_work_date: date });
      if (error || data?.ok !== true) throw new Error(error?.message || data?.code || "Unable to load financial settlements.");
      if (current === request.current) {
        setActorRole(typeof data.actor_role === "string" ? data.actor_role : undefined);
        setRows(Array.isArray(data.rows) ? data.rows : []);
      }
    } catch (failure) {
      if (current === request.current) setError(failure instanceof Error ? failure.message : "Unable to load financial settlements.");
    } finally {
      if (current === request.current) setLoading(false);
    }
  }, [client, date]);
  useEffect(() => {
    void load();
    return () => { request.current++; };
  }, [load]);

  return <div className="mt-3 space-y-3">
    <button type="button" className={control} disabled={loading} onClick={() => void load()}>{t("Refresh settlements", "စာရင်း ပြန်တင်ရန်")}</button>
    {loading && <p role="status" className="text-sm">{t("Loading settlements…", "စာရင်း ရယူနေပါသည်…")}</p>}
    {error && <p role="alert" className="break-words text-sm text-rose-800">{error}</p>}
    {!loading && !error && !rows.length && <p className="rounded-xl bg-slate-100 p-3 text-sm">{t("No Wayplan settlement is assigned to you for this date.", "ဤရက်စွဲအတွက် သင့်ထံ တာဝန်ပေးထားသော Wayplan စာရင်း မရှိပါ။")}</p>}
    {rows.map(row => <SettlementCard key={row.wayplan_id} row={row} client={client} role={actorRole || role} language={language} onChanged={load} />)}
  </div>;
}

function SettlementCard({ row, client, role, language, onChanged }: PanelProps & {
  row: SettlementRow;
  onChanged: () => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [recorded, setRecorded] = useState(false);
  const [error, setError] = useState("");
  const submitting = useRef(false);
  const t = (en: string, my: string) => language === "my" ? my : en;
  const labels = { finance: "Finance", rider: "Rider", driver: "Driver", helper: "Helper" };
  const participant = participants.find(person => person === role?.trim().toLowerCase());
  const cleared = row.status === "CLEARED";
  const signed = recorded || Boolean(participant && row.signature_status?.[participant]);
  const canSign = !cleared && !signed && participant !== "finance";

  async function sign(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current || !canSign || !name.trim()) return;
    submitting.current = true;
    setBusy(true);
    setError("");
    try {
      const { data, error } = await client.rpc("be_finance_field_settlement_sign_v1", {
        p_work_date: row.work_date,
        p_wayplan_id: row.wayplan_id,
        p_signed_name: name.trim(),
        p_note: "Field-team end-of-day electronic signature",
      });
      if (error || data?.ok !== true) throw new Error(error?.message || data?.code || "Signature was not recorded.");
      if (data.status !== "CLEARED") setRecorded(true);
      await onChanged();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Signature was not recorded.");
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  return <article className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm">
    <div className="flex flex-wrap justify-between gap-2">
      <h3 className="min-w-0 break-all font-bold">{row.wayplan_id}</h3>
      <span className="font-semibold">{cleared ? t("Cleared by Finance", "Finance မှ ရှင်းလင်းပြီး") : row.status.replace(/_/g, " ")}</span>
    </div>
    {row.vehicle_code && <p className="text-xs text-slate-600">{row.vehicle_code}</p>}
    <dl className="grid gap-2 sm:grid-cols-3">
      <div><dt>{t("Expected collection", "ကောက်ခံရမည့်ငွေ")}</dt><dd className="font-semibold">{formatMoney(row.expected_cod)}</dd></div>
      <div><dt>{t("Recorded collection", "ကောက်ခံပြီးငွေ")}</dt><dd className="font-semibold">{formatMoney(row.actual_collected)}</dd></div>
      <div><dt>{t("Ways remaining / total", "ကျန်ရှိသော Way / စုစုပေါင်း")}</dt><dd className="font-semibold">{row.remaining_ways} / {row.total_ways}</dd></div>
      <div><dt>{t("Cash collected", "ကောက်ခံရရှိသော ငွေသား")}</dt><dd className="font-semibold">{formatMoney(row.cash_collected)}</dd></div>
      <div><dt>{t("Digital collection", "ဒစ်ဂျစ်တယ်ငွေ ကောက်ခံမှု")}</dt><dd className="font-semibold">{formatMoney(row.digital_collected)}</dd></div>
      <div><dt>{t("Delivered / failed", "ပို့ဆောင်ပြီး / မအောင်မြင်")}</dt><dd className="font-semibold">{row.delivered_ways} / {row.failed_ways}</dd></div>
    </dl>
    <p className="text-xs text-slate-700">{participants.map(person => labels[person] + (row.signature_status?.[person] ? " ✓" : " —")).join(" · ")}</p>
    {canSign && <form className="flex flex-wrap items-end gap-2" onSubmit={sign}>
      <label className="min-w-0 text-sm font-semibold text-slate-700">{t("Your full name", "သင့်အမည်အပြည့်အစုံ")}
        <input required value={name} disabled={busy} onChange={event => setName(event.target.value)} className={control + " mt-1 block w-full"} />
      </label>
      <button className={action} type="submit" disabled={busy || !name.trim()}>{busy ? t("Signing…", "လက်မှတ်ထိုးနေပါသည်…") : t("Sign My Settlement", "စာရင်းရှင်းတမ်း လက်မှတ်ထိုးရန်")}</button>
    </form>}
    {!cleared && signed && <p role="status" className="font-semibold text-emerald-800">{t("Your signature is recorded. Awaiting Finance clearance.", "သင့်လက်မှတ်ကို မှတ်တမ်းတင်ပြီးပါပြီ။ Finance ရှင်းလင်းမှု စောင့်ဆိုင်းနေပါသည်။")}</p>}
    {error && <p role="alert" className="break-words text-rose-800">{error}</p>}
  </article>;
}
