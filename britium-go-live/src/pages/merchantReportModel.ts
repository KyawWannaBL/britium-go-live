export type StatementBatch = {
  id: string;
  batch_number: string;
  created_at: string;
  status: string;
  parcel_count: number;
  batch_net_payable: number;
  paid_amount: number;
  outstanding_amount: number;
};

export type StatementItem = {
  waybill: string;
  pickup_date: string | null;
  delivered_date: string | null;
  recipient: string | null;
  base: number;
  credit: number;
  charge: number;
  net: number;
};

export type MerchantStatement = Omit<StatementBatch, "parcel_count"> & {
  merchant_name: string;
  payment_method: string | null;
  reference: string | null;
  parcel_settlement_total: number;
  batch_credits: number;
  batch_deductions: number;
  advance_recovery: number;
  withholding_tax: number;
  items: StatementItem[];
};

export const statementMoney = (value: number) =>
  new Intl.NumberFormat("en-MM", { maximumFractionDigits: 2 }).format(value) + " MMK";

const statusFormat = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Yangon",
});
export const statementDate = (value: string) => statusFormat.format(new Date(value));
export const displayReportStatus = (value: string) =>
  value.toLowerCase().replaceAll("_", " ").replace(/^./, letter => letter.toUpperCase());

export function statementAdjustments(item: StatementItem) {
  return [
    { label: "Merchant credit", amount: item.credit },
    { label: "Merchant charge", amount: -item.charge },
  ].filter(entry => entry.amount !== 0);
}

export function statementTotals(statement: MerchantStatement) {
  const base = statement.items.reduce((sum, row) => sum + Math.round(row.base * 100), 0) / 100;
  const adjustment = statement.items.reduce((sum, row) => sum + Math.round(row.credit * 100) - Math.round(row.charge * 100), 0) / 100;
  return {
    summary: [
      { label: "Gross base", amount: base },
      { label: "Total parcel adjustments", amount: adjustment },
      ...[
        { label: "Batch credits", amount: statement.batch_credits },
        { label: "Batch deductions", amount: -statement.batch_deductions },
        { label: "Advance recovery", amount: -statement.advance_recovery },
        { label: "Withholding tax", amount: -statement.withholding_tax },
      ].filter(entry => entry.amount !== 0),
    ],
    payout: statement.batch_net_payable,
  };
}

export type ShipmentPeriod = "today" | "this-month" | "last-month" | "all" | "custom";
export function shipmentDateRange(period: ShipmentPeriod, businessDay: string, from: string, to: string) {
  if (period === "today") return { from: businessDay, to: businessDay };
  if (period === "custom") return { from, to };
  if (period === "all") return { from: "", to: "" };
  const [year, month] = businessDay.split("-").map(Number);
  const offset = period === "last-month" ? -1 : 0;
  const iso = (m: number, day: number) => new Date(Date.UTC(year, m, day)).toISOString().slice(0, 10);
  return { from: iso(month - 1 + offset, 1), to: iso(month + offset, 0) };
}
