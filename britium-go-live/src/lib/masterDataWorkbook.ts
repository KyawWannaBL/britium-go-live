import type { WorkBook } from "xlsx";

export function appendMasterDataSheet(
  xlsx: typeof import("xlsx"),
  workbook: WorkBook,
  title: string,
  headers: string[],
  rows: unknown[][],
) {
  const safeTitle = title.replace(/[\\/?*:[\]]/g, " ").trim().replace(/^'+|'+$/g, "").trim() || "Master Data";
  let name = safeTitle.slice(0, 31).replace(/'+$/g, "");
  for (let sequence = 2; workbook.SheetNames.some(sheet => sheet.toLowerCase() === name.toLowerCase()); sequence++) {
    const suffix = " " + sequence;
    name = safeTitle.slice(0, 31 - suffix.length) + suffix;
  }

  const sheet = xlsx.utils.aoa_to_sheet([headers, ...rows.map(row => row.map(spreadsheetValue))]);
  sheet["!autofilter"] = { ref: sheet["!ref"]! };
  sheet["!cols"] = headers.map(header => ({ wch: Math.max(20, Math.min(header.length + 6, 55)) }));
  xlsx.utils.book_append_sheet(workbook, sheet, name);
}

function spreadsheetValue(value: unknown): string | number | boolean {
  if (value == null) return "";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return value;
  return JSON.stringify(value) ?? "";
}

type RecordData = Record<string, unknown>;
type Dataset = {
  dataset_key: string;
  display_name_en?: string;
  fields?: { field_key?: string; options?: unknown[] }[];
};
type MasterSnapshot = {
  tabs: Dataset[];
  records_by_dataset: Record<string, RecordData[]>;
  options?: Record<string, unknown[]>;
  rows?: RecordData[];
};

export function masterDataWorkbook(xlsx: typeof import("xlsx"), snapshot: MasterSnapshot) {
  const workbook = xlsx.utils.book_new();
  const legacyRows = snapshot.rows?.filter(row => typeof row.entity_type === "string") ?? [];
  const records = new Map(Object.entries(snapshot.records_by_dataset));
  let tabs = snapshot.tabs;
  if (legacyRows.length && tabs.every(tab => /^entity_\d+$/.test(tab.dataset_key))) {
    // Legacy snapshots return the same flat records in both rows and entities.
    records.clear();
    tabs = [];
    for (const row of legacyRows) {
      const key = String(row.entity_type);
      const group = records.get(key) ?? [];
      group.push(row);
      records.set(key, group);
    }
  }

  const keys = new Set([...tabs.map(tab => tab.dataset_key), ...records.keys()]);
  for (const key of keys) {
    const tab = tabs.find(tab => tab.dataset_key === key);
    const rows = (records.get(key) ?? []).map(({ payload, data, ...row }) => {
      const values = payload ?? data;
      return values && typeof values === "object" ? { ...row, ...values } : row;
    });
    const fields = new Set<string>();
    for (const { field_key } of tab?.fields ?? []) {
      if (field_key) fields.add(field_key);
    }
    for (const row of rows) {
      for (const field of Object.keys(row)) fields.add(field);
    }
    const columns = fields.size ? [...fields] : ["record_key"];
    appendMasterDataSheet(xlsx, workbook, tab?.display_name_en || key, columns,
      rows.map(row => columns.map(field => row[field])));
  }
  const options = Object.entries(snapshot.options ?? {}).flatMap(([name, values]) =>
    Array.isArray(values) ? values.map(value => [name, value]) : []);
  for (const tab of tabs) {
    for (const field of tab.fields ?? []) {
      if (!field.field_key || !Array.isArray(field.options)) continue;
      for (const value of field.options) options.push([tab.dataset_key + "." + field.field_key, value]);
    }
  }
  if (options.length) appendMasterDataSheet(xlsx, workbook, "Dropdown Options", ["List", "Value"], options);
  if (!workbook.SheetNames.length) throw new Error("No master data is available to download.");
  return workbook;
}
