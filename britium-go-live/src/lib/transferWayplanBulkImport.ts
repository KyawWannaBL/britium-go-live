import type { CellObject, WorkSheet } from "xlsx";

export const TRANSFER_WAYPLAN_PARCEL_LIMIT = 75;
const WAY_ID_HEADER = "Delivery Way ID";
const TEMPLATE_NAME = "Britium_Transfer_Wayplan_Bulk_Template";
const SHEET_NAME = "Transfer Parcels";
const TEMPLATE_INSTRUCTIONS = [
  "Enter one Delivery Way ID per row in the Transfer Parcels sheet, starting at A2.",
  `Use up to ${TRANSFER_WAYPLAN_PARCEL_LIMIT} unique IDs from one verified transfer group.`,
  "Keep IDs as text so any leading zeroes are preserved.",
  "Select the matching transfer group on the Wayplan screen and upload the file.",
];

type ParcelRow = { row: number; id: string };

export type TransferWayplanBulkRows = {
  rows: ParcelRow[];
  errors: string[];
};

function readRows(sheet: WorkSheet): TransferWayplanBulkRows {
  const header = String(sheet.A1?.v ?? "").trim().toLowerCase().replace(/[_\s]+/g, " ");
  if (!["delivery way id", "way id"].includes(header) || sheet.A1?.f) {
    throw new Error(`Put "${WAY_ID_HEADER}" in cell A1, or use the downloaded template.`);
  }

  const cells = Object.entries(sheet)
    .filter(([address]) => /^A[1-9]\d*$/.test(address) && address !== "A1")
    .map(([address, cell]) => ({ row: Number(address.slice(1)), cell: cell as CellObject }))
    .filter(({ cell }) => cell.f || String(cell.v ?? "").trim())
    .sort((a, b) => a.row - b.row);
  if (cells.length === 0 || cells.length > TRANSFER_WAYPLAN_PARCEL_LIMIT) {
    throw new Error(`Enter 1 to ${TRANSFER_WAYPLAN_PARCEL_LIMIT} Delivery Way IDs in column A.`);
  }

  const rows: ParcelRow[] = [];
  const errors: string[] = [];
  for (const { row, cell } of cells) {
    if (cell.f || !["s", "n"].includes(cell.t)) {
      errors.push(`Row ${row}: enter a Delivery Way ID as text.`);
      continue;
    }
    const id = String(cell.w ?? cell.v).trim();
    rows.push({ row, id });
  }
  return { rows, errors };
}

export async function readTransferWayplanFile(file: File): Promise<TransferWayplanBulkRows> {
  const extension = file.name.split(".").pop()?.toLowerCase();
  if (!["xlsx", "xls", "csv"].includes(extension ?? "")) {
    throw new Error("Choose an Excel (.xlsx or .xls) or CSV (.csv) file.");
  }
  if (file.size > 5 * 1024 * 1024) throw new Error("Choose a file of 5 MB or less.");

  const { read } = await import("xlsx");
  const book = extension === "csv"
    ? read((await file.text()).replace(/^\uFEFF/, ""), { type: "string", raw: true, FS: "," })
    : read(await file.arrayBuffer(), { type: "array", raw: true });
  const sheet = book.Sheets[SHEET_NAME] ?? book.Sheets[book.SheetNames[0]];
  if (!sheet) throw new Error("The workbook has no parcel sheet.");
  return readRows(sheet);
}

export function validateTransferWayplanRows(imported: TransferWayplanBulkRows, eligibleIds: readonly string[]) {
  const eligible = new Map(eligibleIds.map(id => [id.trim().toUpperCase(), id]));
  const seen = new Map<string, number>();
  const ids: string[] = [];
  const errors = [...imported.errors];
  for (const { row, id } of imported.rows) {
    const key = id.toUpperCase();
    const previousRow = seen.get(key);
    if (previousRow !== undefined) {
      errors.push(`Row ${row}: ${id} duplicates row ${previousRow}.`);
      continue;
    }
    seen.set(key, row);
    const canonicalId = eligible.get(key);
    if (canonicalId === undefined) {
      errors.push(`Row ${row}: ${id} is unavailable in the selected transfer group.`);
      continue;
    }
    ids.push(canonicalId);
  }
  return { ids, errors };
}

export async function downloadTransferWayplanTemplate(format: "xlsx" | "csv") {
  const { utils, writeFile } = await import("xlsx");
  const book = utils.book_new();
  const parcels = utils.aoa_to_sheet([[WAY_ID_HEADER]]);
  if (format === "xlsx") {
    const blankIds = Array.from({ length: TRANSFER_WAYPLAN_PARCEL_LIMIT }, () => [""]);
    utils.sheet_add_aoa(parcels, blankIds, { origin: "A2" });
    // Excel should keep numeric-looking identifiers as text when staff fill the template.
    blankIds.forEach((_, index) => { parcels[`A${index + 2}`].z = "@"; });
    parcels["!cols"] = [{ wch: 30 }];
  }
  utils.book_append_sheet(book, parcels, SHEET_NAME);
  if (format === "xlsx") {
    const instructions = utils.aoa_to_sheet(TEMPLATE_INSTRUCTIONS.map(instruction => [instruction]));
    instructions["!cols"] = [{ wch: 90 }];
    utils.book_append_sheet(book, instructions, "Instructions");
  }
  writeFile(book, `${TEMPLATE_NAME}.${format}`, { bookType: format });
}
