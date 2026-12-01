import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import vm from "node:vm";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const module = { exports: {} };
vm.runInNewContext(ts.transpileModule(read("src/lib/consolidatedBulkV115.ts"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText, { exports: module.exports });
const { consolidatedMerchantInput, consolidatedMerchantOptions, originalMerchantReference } = module.exports;
for (const merchant of ["BBB", "BLK"]) {
  const pickup = { merchant_id: merchant };
  assert.equal(consolidatedMerchantInput(pickup, { sourceMerchantName: "" }), "");
  assert.equal(consolidatedMerchantInput(pickup, { sourceMerchantName: " " + merchant.toLowerCase() }), "");
  assert.equal(consolidatedMerchantInput(pickup, { sourceMerchantName: "Merchant Imported Name" }), "Merchant Imported Name");
  assert.equal(consolidatedMerchantInput(pickup, { sourceMerchantCode: "KSC", sourceMerchantName: "KS Cosmetics" }), "KSC");
}
assert.equal(originalMerchantReference(" GEN "), "");
assert.equal(consolidatedMerchantInput({ merchant_id: "KSC" }, { sourceMerchantName: "KS Cosmetics" }), "KS Cosmetics");
const choices = consolidatedMerchantOptions(
  [{merchant_code:"SSF"},{merchant_code:"SSF (ND)"},{merchant_code:"BBB"}],
  [{merchant_code:"SSF",merchant_name:"Su Su Fashion"},{merchant_code:"BBB",merchant_name:"Bulk"},{merchant_code:"PRE",merchant_name:"Premier"}],
);
assert.equal(JSON.stringify(choices), JSON.stringify([{merchant_code:"SSF",merchant_name:"Su Su Fashion"}]));
const page = read("src/pages/DataEntryFinancialV2Page.tsx");
assert.match(page, /source_merchant_name: consolidatedMerchantInput\(pickup,row\)/);
assert.match(page, /consolidatedPickup && <OriginalMerchantField/);
assert.match(page, /'sourceMerchantCode','sourceMerchantName','recipient_name'/);
assert.match(page, /consolidatedMerchantInput\(sourcePickup,row\)/);
assert.match(page, /sourceMerchantName:sourceRow.merchantName,\s+sourceMerchantCode:undefined/);
console.log("PASS consolidated Data Entry: missing and placeholder merchants, approved code, imported name, and shared calculation/save payload");
