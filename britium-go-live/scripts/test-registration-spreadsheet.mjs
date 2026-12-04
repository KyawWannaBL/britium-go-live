import assert from "node:assert/strict";
import { createServer } from "vite";
import xlsx from "xlsx";

const server = await createServer({ server: { middlewareMode: true, watch: null }, appType: "custom" });
try {
  const { registrationCsv, registrationXlsx, registrationMatrix, REGISTRATION_SHEET } =
    await server.ssrLoadModule("/src/lib/dataEntryRegistrationSpreadsheet.ts");
  const { parseUploadMatrix, buildOsImportPlan } =
    await server.ssrLoadModule("/src/components/workflow/DataEntryOsBulkImport.tsx");

  const fixture = {
    wayId: "P1201-BBB-001",
    sourceWayId: "D1201-GRS-108",
    merchantName: "GRS",
    recipientName: "မောင်မောင်",
    recipientPhone: "+959123456789",
    city: "Yangon Region",
    townshipProvider: "Insein Township",
    actualWeight: 1.25,
    deliveryAddress: 'အင်းစိန်, "အိမ်"\nလမ်း ၁',
    serviceType: "NEXT_DAY",
    paymentType: "EXACT_COLLECTION_AMOUNT",
    exactCollection: 0,
    merchantTier: "COMMITMENT",
    cbmSurcharge: 123,
    otherSurcharge: 45,
    remarks: "=review",
  };
  const readMatrix = (input, csv) => {
    const workbook = xlsx.read(input, { type: "array", raw: csv, codepage: 65001 });
    return xlsx.utils.sheet_to_json(workbook.Sheets[REGISTRATION_SHEET] ?? workbook.Sheets[workbook.SheetNames[0]], {
      header: 1, raw: false, defval: "",
    });
  };
  const workbook = await registrationXlsx([fixture]);
  const csv = registrationCsv([fixture]);
  assert.equal(csv.includes("'=review"), true);
  for (const [matrix, isCsv] of [
    [readMatrix(workbook, false), false],
    [readMatrix(new TextEncoder().encode(csv), true), true],
  ]) {
    const { rows: [row], missingHeaders, missingBulkRoutingHeaders } = parseUploadMatrix(matrix, isCsv);
    assert.deepEqual(missingHeaders, []);
    assert.deepEqual(missingBulkRoutingHeaders, []);
    for (const key of Object.keys(fixture)) assert.equal(row[key], fixture[key], key);
  }

  const archive = xlsx.CFB.read(new Uint8Array(workbook), { type: "array" });
  const sheet = new TextDecoder().decode(xlsx.CFB.find(archive, "/xl/worksheets/sheet1.xml").content);
  assert.match(sheet, /<dataValidations count="6">/);
  assert.match(sheet, /sqref="E2:E501"><formula1>RegistrationRegions/);
  assert.match(sheet, /sqref="F2:F501"><formula1>RegistrationTownships/);
  assert.throws(() => parseUploadMatrix(readMatrix(new TextEncoder().encode(registrationCsv([])), true), true), /template is empty/);
  assert.equal(parseUploadMatrix(registrationMatrix(Array(500).fill(fixture))).rows.length, 500);
  assert.throws(() => parseUploadMatrix(registrationMatrix(Array(501).fill(fixture))), /no more than 500/);
  assert.throws(() => parseUploadMatrix(registrationMatrix([{ ...fixture, exactCollection: "bad" }])), /whole MMK/);

  const legacyHeaders = [
    "Way ID / Pickup ID", "Merchant Name / Merchant ID", "Receiver Name", "Receiver Phone", "City / Region",
    "Township / Service Provider", "Actual Weight", "Receiver Address", "Service Type",
    "Payment Type", "Item Price", "OS Set Price", "Merchant Tier",
  ];
  const legacy = parseUploadMatrix([legacyHeaders, [
    "P1201-BBB-001", "GRS", "Example", "09123456789", "Yangon Region", "Insein Township", 2,
    "Example address", "STANDARD", "EXACT_COLLECTION_AMOUNT", 0, 0, "STANDARD",
  ]]);
  assert.equal(legacy.rows[0].recipientPhone, "09123456789");
  assert.equal(legacy.rows[0].itemPrice, 0);
  assert.deepEqual(legacy.missingHeaders, []);

  const pickup = { pickup_id: "P1201-BBB", merchant_id: "BBB", expected_parcels: 4 };
  const plan = buildOsImportPlan(legacy.rows, [pickup]);
  assert.equal(plan.batches[0].rows[0].targetSequence, 1);
  assert.match(buildOsImportPlan(legacy.rows, [pickup], { "P1201-BBB": 1 }).issues[0], /earlier upload/);
  assert.match(buildOsImportPlan([{ ...legacy.rows[0], wayId: "P1201-BBB-99999999999" }], [pickup]).issues[0], /outside the authorized/);
  console.log("PASS XLSX and CSV round-trip, workbook dropdowns, legacy headers, zero COD, routing safeguards, and 500-row limit");
} finally {
  await server.close();
}
