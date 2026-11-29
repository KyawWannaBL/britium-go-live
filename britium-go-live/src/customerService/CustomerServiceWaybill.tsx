import { QRCodeSVG } from "qrcode.react";
import { ArrowUpRight, CalendarDays, FilePenLine, Phone } from "lucide-react";
import { approvedRecipientAddress } from "@/lib/recipientAddress";
import type { CustomerServiceParcelRow } from "./customerVoiceTypes";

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

const pricing = (row: CustomerServiceParcelRow) => [
  ["Item price", amount(row.item_price)],
  ["Delivery fee (merchant)", amount(row.declared_delivery_fee)],
  ["COD (merchant)", amount(row.declared_cod)],
  ["Final COD", amount(row.cod_amount)],
  ["Standard delivery", amount(row.standard_delivery_fee)],
  ["Maximum delivery", amount(row.maximum_delivery_fee)],
  ["Weight", row.weight_kg == null || row.weight_kg === "" ? "—" : `${row.weight_kg} kg`],
  ["Surcharge", amount(row.surcharge)],
];

export function CustomerServiceWaybillTable({ rows, onOpen }: { rows: CustomerServiceParcelRow[]; onOpen: (row: CustomerServiceParcelRow) => void }) {
  return <table className="w-full min-w-[1050px] border-collapse text-left text-sm">
    <thead className="sticky top-0 z-10 bg-[#17334c] text-xs uppercase tracking-wide text-[#f6cd82]">
      <tr>{["Waybill & pickup", "Status & merchant", "Recipient & phone", "Town, destination & address", "Pricing & delivery", "Final COD & remarks"].map((title) =>
        <th key={title} scope="col" className="p-3">{title}</th>)}</tr>
    </thead>
    <tbody>
      {rows.map((row) => <tr key={row.delivery_way_id} onClick={() => onOpen(row)} className="cursor-pointer border-t border-[#26435a] align-top hover:bg-[#143047]">
        <td className="p-3">
          <button type="button" onClick={event => { event.stopPropagation(); onOpen(row); }} className="font-black text-[#f6cd82] hover:underline">{waybillReference(row)}</button>
          <div className="mt-1 flex items-center gap-1 whitespace-nowrap text-xs text-slate-300"><CalendarDays size={13}/> {text(row.pickup_date)}</div>
        </td>
        <td className="p-3">
          <WaybillStatus row={row}/>
          <div className="mt-1 font-semibold">{text(row.merchant_name)}</div>
          {row.open_voice_count > 0 && <div className="mt-1 text-xs text-sky-200">{row.open_voice_count} open · {row.escalation_flag ? "Escalated" : "Customer Voice"}</div>}
        </td>
        <td className="p-3"><div className="font-semibold">{text(row.recipient_name)}</div><div className="mt-1 flex items-center gap-1 text-slate-300"><Phone size={13}/> {text(row.recipient_phone)}</div></td>
        <td className="max-w-64 p-3">
          <div className="font-semibold text-sky-200">{text(row.township)}</div>
          {row.destination && <div className="text-xs text-slate-300">{row.destination}</div>}
          <div className="mt-1 break-words text-slate-300">{address(row)}</div>
        </td>
        <td className="max-w-72 p-3"><div className="flex flex-wrap gap-1">
          {pricing(row).filter(([label]) => label !== "Final COD").map(([label, value]) =>
            <span key={label} className="rounded-md border border-[#31506a] bg-[#081d30] px-1.5 py-0.5 text-[11px] text-slate-200">{label} <strong>{value}</strong></span>)}
        </div></td>
        <td className="max-w-48 p-3">
          <strong className="whitespace-nowrap text-emerald-200">{amount(row.cod_amount)}</strong>
          <div className="my-1 line-clamp-2 whitespace-pre-line break-words text-xs text-slate-300">{text(row.remarks)}</div>
          <button type="button" onClick={event => { event.stopPropagation(); onOpen(row); }} className="inline-flex items-center gap-1 text-xs font-bold text-[#f6cd82] hover:underline">QR & details <ArrowUpRight size={13}/></button>
        </td>
      </tr>)}
    </tbody>
  </table>;
}

export function CustomerServiceWaybillDetails({ row, onAmend }: { row: CustomerServiceParcelRow; onAmend: () => void }) {
  const card = "rounded-xl border border-[#2c4c64] bg-[#081b2c] p-4";
  const label = "text-xs font-bold uppercase tracking-wide text-slate-300";
  const link = asLink(row);
  return <>
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#2c4c64] pb-3">
      <div className="text-sm text-slate-300">
        <WaybillStatus row={row}/><span className="ml-2">Pickup {text(row.pickup_date)} · <strong className="text-[#f6cd82]">{text(row.merchant_name)}</strong></span>
      </div>
      <button type="button" onClick={onAmend} className="inline-flex items-center gap-2 rounded-lg bg-[#f6b84b] px-3 py-2 text-sm font-bold text-[#061524]"><FilePenLine size={15}/> Request amendment</button>
    </div>
    <div className="mt-4 grid gap-3 md:grid-cols-[190px_minmax(0,1fr)]">
      <div className={`${card} flex flex-col items-center justify-center text-center`}>
        <a href={link} className="rounded-lg bg-white p-2" aria-label={`Open live status for ${waybillReference(row)}`}>
          <QRCodeSVG value={link} size={148} level="M" title={`Live status for ${waybillReference(row)}`}/>
        </a>
        <strong className="mt-2 text-[#f6cd82]">{waybillReference(row)}</strong>
        <span className="text-xs text-slate-300">Scan for live status · Staff sign-in</span>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <section className={card}><h3 className={label}>Recipient</h3><div className="mt-2 font-bold">{text(row.recipient_name)}</div><div>{text(row.recipient_phone)}</div></section>
        <section className={card}><h3 className={label}>Routing</h3><div className="mt-2">Town {text(row.township)}</div><div>Destination {text(row.destination)}</div>{row.provider && <div>Provider {row.provider}</div>}</section>
        <section className={`${card} sm:col-span-2`}><h3 className={label}>Full delivery address</h3><p className="mt-2 break-words">{address(row)}</p></section>
        <section className={`${card} sm:col-span-2`}><h3 className={label}>Financial & weight breakdown</h3>
          <dl className="mt-2 grid grid-cols-2 gap-3 lg:grid-cols-4">{pricing(row).map(([name, value]) =>
            <div key={name}><dt className="text-xs text-slate-300">{name}</dt><dd className={`font-bold ${name === "Final COD" ? "text-emerald-200" : ""}`}>{value}</dd></div>)}</dl>
        </section>
        <section className={`${card} sm:col-span-2`}><h3 className={label}>General remarks</h3><p className="mt-2 whitespace-pre-line break-words">{row.remarks?.trim() || "No general remarks recorded."}</p></section>
      </div>
    </div>
  </>;
}
