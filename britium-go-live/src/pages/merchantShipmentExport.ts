import { merchantReport } from "./merchantReportApi";
import { displayReportStatus } from "./merchantReportModel";

export type MerchantShipmentRow = {
  delivery_way_id: string;
  waybill_no: string | null;
  recipient_name: string | null;
  recipient_phone: string | null;
  recipient_address: string | null;
  township: string | null;
  pickup_date: string | null;
  created_at: string | null;
  status: string;
  cod_amount: number | null;
  batch_number: string | null;
  settlement_status: string | null;
};
type ShipmentFilter = { from?: string | null; to?: string | null; search: string; status: string; township: string };
type ShipmentPage = { rows: MerchantShipmentRow[]; total: number };
type Label = (str: string) => string;
const myanmarDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Yangon" });

export async function merchantShipmentExportRows(filters: ShipmentFilter, onProgress: (loaded: number, total: number) => void) {
  const request = (page: number) => merchantReport<ShipmentPage>("shipments", { ...filters, page });
  const first = await request(1);
  const rows = [...first.rows];
  onProgress(rows.length, first.total);
  const pageCount = Math.ceil(first.total / 25);

  for (let from = 2; from <= pageCount; from += 4) {
    const count = Math.min(4, pageCount - from + 1);
    const pages = await Promise.all(Array.from({ length: count }, (_, i) => request(from + i)));
    if (pages.some(page => page.total !== first.total)) throw new Error("Shipment records changed while exporting. Try again.");
    for (const page of pages) rows.push(...page.rows);
    onProgress(rows.length, first.total);
  }
  if (rows.length !== first.total || new Set(rows.map(row => row.delivery_way_id)).size !== first.total) {
    throw new Error("Shipment records changed while exporting. Try again.");
  }
  return rows;
}

export async function downloadMerchantShipments(rows: MerchantShipmentRow[], label: Label) {
  const xlsx = await import("xlsx");
  const columns = ["Delivery Way ID", "Waybill", "Pickup date", "Recipient", "Phone", "Township", "Address",
    "Delivery status", "Final COD (MMK)", "Settlement status", "Statement ID"];
  const data = rows.map(row => [
    row.delivery_way_id, row.waybill_no, row.pickup_date || (row.created_at ? myanmarDate.format(new Date(row.created_at)) : null),
    row.recipient_name, row.recipient_phone, row.township, row.recipient_address, label(displayReportStatus(row.status)),
    row.cod_amount == null ? null : Number(row.cod_amount), label(displayReportStatus(row.settlement_status || "UNSETTLED")),
    row.batch_number,
  ]);
  // String cells stay strings, including telephone prefixes and customer-supplied text.
  const sheet = xlsx.utils.aoa_to_sheet([columns.map(label), ...data]);
  sheet["!cols"] = columns.map(name => ({ wch: name === "Address" ? 42 : 21 }));
  sheet["!autofilter"] = { ref: sheet["!ref"]! };
  const workbook = xlsx.utils.book_new();
  xlsx.utils.book_append_sheet(workbook, sheet, "Shipments");
  xlsx.writeFile(workbook, `Britium-Shipments-${myanmarDate.format(new Date())}.xlsx`);
}
