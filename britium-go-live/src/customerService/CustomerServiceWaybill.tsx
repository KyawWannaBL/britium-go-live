import { useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { ArrowUpRight, CalendarDays, FilePenLine, History, Phone } from "lucide-react";
import { approvedRecipientAddress } from "@/lib/recipientAddress";
import type { CustomerServiceParcelRow } from "./customerVoiceTypes";
import { CustomerServiceParcelHistory } from "./CustomerServiceParcelHistory";
import "./customerServiceWaybill.css";

export const waybillReference = (row: CustomerServiceParcelRow) => row.waybill_no || row.delivery_way_id;
export const waybillStatus = (row: CustomerServiceParcelRow) => row.parcel_status || row.operation_status || "UNKNOWN";
const statusLabel = (status: string) => status.toLowerCase().replaceAll("_", " ").replace(/^./, (letter) => letter.toUpperCase());
const asLink = (row: CustomerServiceParcelRow) => new URL("/cs-portal?way=" + encodeURIComponent(row.delivery_way_id), window.location.origin).href;
const amount = (value: string | number | null | undefined) =>
  value == null || value === "" || !Number.isFinite(Number(value)) ? "—" : Number(value).toLocaleString("en-US") + " MMK";
const text = (value: string | null | undefined) => value?.trim() || "—";
const address = (row: CustomerServiceParcelRow) =>
  approvedRecipientAddress(row.delivery_address ?? "", row.township ?? "") || text(row.delivery_address);

export function WaybillStatus({ row }: { row: CustomerServiceParcelRow }) {
  const status = waybillStatus(row).toUpperCase();
  const tone = /^(DELIVERED|COMPLETED)$/.test(status) ? "border-emerald-500/40 bg-emerald-950/60 text-emerald-200"
    : /RETURN|CANCEL|FAIL|RTO/.test(status) ? "border-red-500/40 bg-red-950/60 text-red-200"
      : "border-amber-500/40 bg-amber-950/60 text-amber-200";
  return <span className={`inline-block rounded-full border px-2.5 py-0.5 text-xs font-bold ${tone}`}>{statusLabel(status)}</span>;
}

function waybillWeight(row: CustomerServiceParcelRow) {
  return row.weight_kg == null || row.weight_kg === "" ? "—" : `${row.weight_kg} kg`;
}

function WaybillPricing({ row }: { row: CustomerServiceParcelRow }) {
  return <div className="cs-waybill-pricing">
    <div className="cs-waybill-price-line">
      <span>Item <strong>{amount(row.item_price)}</strong></span>
      <span>Delivery (OS) <strong>{amount(row.declared_delivery_fee)}</strong></span>
    </div>
    <div className="cs-waybill-price-line">
      <span>COD (OS) <strong>{amount(row.declared_cod)}</strong></span>
      <span className="cs-waybill-tariffs">Std <strong>{amount(row.standard_delivery_fee)}</strong><span aria-hidden="true"> · </span>Max <strong>{amount(row.maximum_delivery_fee)}</strong></span>
    </div>
    <div className="cs-waybill-price-line">
      <span>Weight <strong>{waybillWeight(row)}</strong></span>
      <span>Surcharge <strong>{amount(row.surcharge)}</strong></span>
    </div>
  </div>;
}

const pricing = (row: CustomerServiceParcelRow) => [
  ["Item price", amount(row.item_price)],
  ["Delivery fee (merchant)", amount(row.declared_delivery_fee)],
  ["COD (merchant)", amount(row.declared_cod)],
  ["Final COD", amount(row.cod_amount)],
  ["Standard delivery", amount(row.standard_delivery_fee)],
  ["Maximum delivery", amount(row.maximum_delivery_fee)],
  ["Weight", waybillWeight(row)],
  ["Surcharge", amount(row.surcharge)],
];

const waybillColumns = [
  ["Waybill & pickup", "10%"],
  ["Status & merchant", "12%"],
  ["Recipient & phone", "13%"],
  ["Town, destination & address", "25%"],
  ["Pricing & delivery", "28%"],
  ["Final COD & remarks", "12%"],
] as const;

function recipientPhones(value?: string | null) {
  return value?.trim().replace(/^["“]|["”]$/g, "")
    .split(/(?:[,;/\r\n]+|\s+(?=(?:\+?95|09)[\s-]*[0-9]))/u)
    .map(phone => phone.trim()).filter(Boolean) ?? [];
}

export function CustomerServiceWaybillTable({ rows, onOpen }: { rows: CustomerServiceParcelRow[]; onOpen: (row: CustomerServiceParcelRow) => void }) {
  return <table className="cs-waybill-table w-full border-collapse text-left">
    <colgroup>{waybillColumns.map(([title, width]) => <col key={title} style={{ width }}/>)}</colgroup>
    <thead className="sticky top-0 z-10 text-xs uppercase tracking-wide">
      <tr>{waybillColumns.map(([title]) => <th key={title} scope="col">{title}</th>)}</tr>
    </thead>
    <tbody>
      {rows.map((row) => {
        const deliveryAddress = address(row);
        const phones = recipientPhones(row.recipient_phone);
        const remarks = text(row.remarks);
        return <tr key={row.delivery_way_id} onClick={() => onOpen(row)} className="cursor-pointer border-t border-[#26435a] align-top hover:bg-[#143047]">
          <td>
            <button type="button" onClick={event => { event.stopPropagation(); onOpen(row); }} className="block text-left font-black text-[#f6cd82] hover:underline">{waybillReference(row)}</button>
            <div className="mt-1 flex items-center gap-1 whitespace-nowrap text-xs text-slate-300"><CalendarDays size={13} className="shrink-0"/> {text(row.pickup_date)}</div>
          </td>
          <td>
            <WaybillStatus row={row}/>
            {row.field_failure_reason && <p className="mt-1 text-xs text-amber-200">Last field failure: {row.field_failure_reason}</p>}
            <div className="mt-1 font-semibold">{text(row.merchant_name)}</div>
            {row.open_voice_count > 0 && <div className="mt-1 text-xs text-sky-200">{row.open_voice_count} open · {row.escalation_flag ? "Escalated" : "Customer Voice"}</div>}
          </td>
          <td>
            <div className="font-semibold">{text(row.recipient_name)}</div>
            <div className="mt-1 flex items-start gap-1 text-slate-300">
              <Phone size={13} className="mt-0.5 shrink-0"/>
              <span>{phones.length ? phones.map((phone, index) => <span className="block" key={index}>{phone}</span>) : "—"}</span>
            </div>
          </td>
          <td>
            <div className="text-xs"><strong className="text-sky-200">{text(row.township)}</strong>{row.destination && <span className="text-slate-300"> · {row.destination}</span>}</div>
            <div className="mt-1 line-clamp-2 text-slate-300" title={deliveryAddress}>{deliveryAddress}</div>
          </td>
          <td>
            <WaybillPricing row={row}/>
          </td>
          <td>
            <strong className="text-emerald-200">{amount(row.cod_amount)}</strong>
            <div className="my-1 line-clamp-2 whitespace-pre-line text-xs text-slate-300" title={remarks}>{remarks}</div>
            <button type="button" onClick={event => { event.stopPropagation(); onOpen(row); }} className="inline-flex items-center gap-1 text-left text-xs font-bold text-[#f6cd82] hover:underline">QR & details <ArrowUpRight size={13} className="shrink-0"/></button>
          </td>
        </tr>;
      })}
    </tbody>
  </table>;
}

export function CustomerServiceWaybillDetails({ row, onAmend }: { row: CustomerServiceParcelRow; onAmend: () => void }) {
  const [showHistory, setShowHistory] = useState(false);
  const card = "cs-waybill-detail-card rounded-xl border border-[#2c4c64] bg-[#081b2c] p-4";
  const label = "text-xs font-bold uppercase tracking-wide text-slate-300";
  const link = asLink(row);
  const phones = recipientPhones(row.recipient_phone);
  return <div className="cs-waybill-detail">
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#2c4c64] pb-3">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-slate-300">
        <WaybillStatus row={row}/><span>Pickup {text(row.pickup_date)} · <strong className="text-[#f6cd82]">{text(row.merchant_name)}</strong></span>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" aria-expanded={showHistory} aria-controls={showHistory ? "cs-parcel-activity-history" : undefined}
          onClick={() => setShowHistory(open => !open)} className="inline-flex items-center gap-2 rounded-lg border border-sky-700 px-3 py-2 text-sm font-bold text-sky-100">
          <History size={15}/> {showHistory ? "Hide parcel history" : "Parcel history"}
        </button>
        <button type="button" onClick={onAmend} className="inline-flex items-center gap-2 rounded-lg bg-[#f6b84b] px-3 py-2 text-sm font-bold text-[#061524]"><FilePenLine size={15}/> Request amendment</button>
      </div>
    </div>
    {row.field_failure_reason && <section className="rounded-xl border border-amber-600/40 p-3 text-sm text-amber-100">
      <h3 className="font-bold">Last field delivery failure</h3>
      <p>{row.field_failure_reason}{row.field_failure_at && <> · {new Date(row.field_failure_at).toLocaleString("en-GB",{timeZone:"Asia/Yangon"})} (Myanmar)</>}</p>
      {row.field_failure_note && <p className="break-words">{row.field_failure_note}</p>}
    </section>}
    {showHistory && <CustomerServiceParcelHistory wayId={row.delivery_way_id}/>}
    <div className="cs-waybill-detail-layout">
      <div className={`${card} cs-waybill-detail-qr flex flex-col items-center text-center`}>
        <a href={link} className="rounded-lg bg-white p-2" aria-label={`Open live status for ${waybillReference(row)}`}>
          <QRCodeSVG value={link} size={144} level="M" title={`Live status for ${waybillReference(row)}`}/>
        </a>
        <strong className="mt-2 text-[#f6cd82]">{waybillReference(row)}</strong>
        <span className="text-xs text-slate-300">Scan for live status · Staff sign-in</span>
      </div>
      <div className="cs-waybill-detail-information">
        <div className="cs-waybill-detail-contact">
          <section className={card}>
            <h3 className={label}>Recipient</h3><div className="mt-2 font-bold">{text(row.recipient_name)}</div>
            {phones.length ? phones.map((phone, index) => <div key={index}>{phone}</div>) : "—"}
          </section>
          <section className={card}>
            <h3 className={label}>Routing</h3>
            <div className="mt-2">Town {text(row.township)}</div>
            {row.ward && <div>Ward {row.ward}</div>}
            <div>Destination {text(row.destination)}</div>
            {row.provider && <div>Provider {row.provider}</div>}
          </section>
        </div>
        <section className={card}><h3 className={label}>Full delivery address</h3><p className="mt-2">{address(row)}</p></section>
        <section className={card}><h3 className={label}>Financial & weight breakdown</h3>
          <dl className="cs-waybill-detail-finance">{pricing(row).map(([name, value]) =>
            <div key={name}><dt>{name}</dt><dd className={`font-bold ${name === "Final COD" ? "text-emerald-200" : ""}`}>{value}</dd></div>)}</dl>
        </section>
        <section className={card}><h3 className={label}>General remarks</h3><p className="mt-2 whitespace-pre-line">{row.remarks?.trim() || "No general remarks recorded."}</p></section>
      </div>
    </div>
  </div>;
}
