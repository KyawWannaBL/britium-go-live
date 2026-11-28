import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { read, utils, write } from "xlsx";
import {
  downloadTransferWayplanTemplate,
  readTransferWayplanFile,
  TRANSFER_WAYPLAN_PARCEL_LIMIT,
  validateTransferWayplanRows,
} from "../src/lib/transferWayplanBulkImport.ts";

const csv = (text) => new File([text], "transfer.csv");

test("CSV preserves leading zeroes and reports original row numbers for rejected IDs", async () => {
  const file = csv('\uFEFFDelivery Way ID\r\n 00124 \r\n"D-YGN-1"\r\n\r\nd-ygn-1\r\nD-MDY-2\r\n');
  const imported = await readTransferWayplanFile(file);
  assert.deepEqual(validateTransferWayplanRows(imported, ["00124", "D-YGN-1"]), {
    ids: ["00124", "D-YGN-1"],
    errors: ["Row 5: d-ygn-1 duplicates row 3.", "Row 6: D-MDY-2 is unavailable in the selected transfer group."],
  });
});

test("Excel reads the named parcel sheet and rejects formula cells", async () => {
  const book = utils.book_new();
  utils.book_append_sheet(book, utils.aoa_to_sheet([["Read me"]]), "Instructions");
  const sheet = utils.aoa_to_sheet([["Delivery Way ID"], [" d-ygn-1 "], ["00013"], [123]]);
  sheet.A4.f = "120+3";
  utils.book_append_sheet(book, sheet, "Transfer Parcels");
  const file = new File([write(book, { type: "array", bookType: "xlsx" })], "transfer.xlsx");
  assert.deepEqual(validateTransferWayplanRows(await readTransferWayplanFile(file), ["D-YGN-1", "00013", "123"]), {
    ids: ["D-YGN-1", "00013"],
    errors: ["Row 4: enter a Delivery Way ID as text."],
  });
});

test("imports reject a wrong header, an empty template, and more than 75 rows", async () => {
  await assert.rejects(readTransferWayplanFile(csv("Pickup ID\nPICKUP-1")), /A1/);
  await assert.rejects(readTransferWayplanFile(csv("Delivery Way ID\n")), /Enter 1 to 75/);
  const ids = Array.from({ length: TRANSFER_WAYPLAN_PARCEL_LIMIT }, (_, index) => `WAY-${index}`);
  const accepted = await readTransferWayplanFile(csv(["Way ID", ...ids].join("\n")));
  assert.deepEqual(validateTransferWayplanRows(accepted, ids), { ids, errors: [] });
  await assert.rejects(readTransferWayplanFile(csv(["Way ID", ...ids, "EXTRA"].join("\n"))), /Enter 1 to 75/);
});

test("the generated templates have the correct headers and Excel ID cells use text format", async () => {
  const cwd = process.cwd();
  const directory = mkdtempSync(join(tmpdir(), "transfer-wayplan-template-"));
  try {
    process.chdir(directory);
    await downloadTransferWayplanTemplate("csv");
    const csvTemplate = readFileSync("Britium_Transfer_Wayplan_Bulk_Template.csv", "utf8");
    assert.equal(csvTemplate.replace(/^\uFEFF/, "").trim(), "Delivery Way ID");
    await downloadTransferWayplanTemplate("xlsx");
    const book = read(readFileSync("Britium_Transfer_Wayplan_Bulk_Template.xlsx"), { cellNF: true });
    assert.deepEqual(book.SheetNames, ["Transfer Parcels", "Instructions"]);
    const sheet = book.Sheets["Transfer Parcels"];
    assert.equal(sheet.A1.v, "Delivery Way ID");
    assert.equal(sheet.A2.z, "@");
    assert.equal(sheet.A76.z, "@");
  } finally {
    process.chdir(cwd);
    rmSync(directory, { recursive: true, force: true });
  }
});
