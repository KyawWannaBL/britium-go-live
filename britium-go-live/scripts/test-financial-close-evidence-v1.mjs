import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {resolve} from "node:path";
import ts from "typescript";
const root=resolve(import.meta.dirname,"..");
const read=p=>readFileSync(resolve(root,p),"utf8");
const source=read("src/components/finance/FinancialCloseEvidencePanel.tsx");
for(const path of ["src/components/finance/FinancialCloseEvidencePanel.tsx","src/pages/FinancePortalPage.tsx","src/pages/AccountingPortalPage.tsx","src/pages/MerchantSettlementPage.tsx"]){
 const text=read(path);const out=ts.transpileModule(text,{fileName:path,reportDiagnostics:true,compilerOptions:{jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}});
 assert.deepEqual(out.diagnostics?.filter(d=>d.category===ts.DiagnosticCategory.Error),[],path);
 assert.ok(text.includes("FinancialCloseEvidencePanel"));
}
for(const stream of ["earned_revenue","provider_cod","payroll_ssb","operating_expenses","funding_bank","assets_accruals","tax_other","trial_balance"])assert.ok(source.includes(stream),stream);
assert.ok(source.includes("လိုအပ်သည့်စာရွက်စာတမ်း"));
assert.ok(source.includes("crypto.subtle.digest"));
assert.ok(source.includes("upsert:false"));
assert.ok(!source.includes("getPublicUrl"));
assert.ok(!/\.update\(|\.delete\(|\.upsert\(/.test(source));
assert.deepEqual([...source.matchAll(/\.from\("([^"]+)"\)\.insert\(/g)].map(m=>m[1]).sort(),["be_close_document_reviews_v1","be_close_documents_v1"]);
const sql=read("../sql/financial_close_document_verification_v1_20261224.sql");
assert.ok(sql.includes("false,10485760"));
assert.ok(sql.includes("unique(month_start, workstream, sha256)"));
assert.ok(sql.includes("security_invoker=true"));
assert.ok(sql.includes("d.uploaded_by<>(select auth.uid())"));
assert.ok(sql.includes("as restrictive for update"));
assert.ok(sql.includes("as restrictive for delete"));
assert.deepEqual([...sql.matchAll(/^insert into ([\w.]+)/gmi)].map(m=>m[1]),["storage.buckets"]);
assert.ok(!/^\s*(?:update|delete from|truncate|drop table)\s+public\./mi.test(sql));
console.log("PASS: Myanmar evidence, shared screens, private upload, immutable review, duplicate checks, and no financial posting targets");
