import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import xlsx from "xlsx";

const require = createRequire(import.meta.url);
const module = { exports: {} };
const filters = { from: "2026-11-01", to: "2026-11-30", search: "Way", status: "DELIVERED", township: "Hlaing" };
const records = Array.from({ length: 60 }, (_, index) => ({
  delivery_way_id: `WAY-${index + 1}`,
  recipient_phone: "09123456789",
  recipient_name: "=literal name",
  status: "DELIVERED",
  cod_amount: 44000,
}));
const requests = [];
let changed = false;
let workbook;
const api = { merchantReport: async (action, payload) => {
  assert.equal(action, "shipments");
  const { page, ...query } = payload;
  assert.deepEqual({ ...query }, filters);
  requests.push(page);
  return { total: changed && page > 1 ? 61 : 60, rows: records.slice((page - 1) * 25, page * 25) };
} };
const source = readFileSync(new URL("../src/pages/merchantShipmentExport.ts", import.meta.url), "utf8");
runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, {
  module, exports: module.exports, Intl, Date,
  require: name => name === "./merchantReportApi" ? api : name === "./merchantReportModel" ? { displayReportStatus: value => value }
    : name === "xlsx" ? { ...xlsx, writeFile: document => { workbook = document; } } : require(name),
});
const { merchantShipmentExportRows, downloadMerchantShipments } = module.exports;
const rows = await merchantShipmentExportRows(filters, () => {});
assert.equal(rows.length, 60);
assert.deepEqual(requests, [1, 2, 3]);
await downloadMerchantShipments(rows, text => text);
assert.equal(workbook.Sheets.Shipments.A61.v, "WAY-60");
assert.equal(workbook.Sheets.Shipments.E2.v, "09123456789");
assert.equal(workbook.Sheets.Shipments.I2.t, "n");
assert.equal(workbook.Sheets.Shipments.D2.t, "s");
assert.equal(workbook.Sheets.Shipments.D2.f, undefined);
changed = true;
await assert.rejects(merchantShipmentExportRows(filters, () => {}), /Shipment records changed/);
console.log("PASS merchant Excel: all filtered pages, text-safe phone and names, numeric COD, and changing dataset detection");
