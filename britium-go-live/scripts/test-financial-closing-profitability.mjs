import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {resolve} from "node:path";
import {createRequire} from "node:module";
import vm from "node:vm";
import React from "react";
import Renderer,{act} from "react-test-renderer";
import ts from "typescript";
const root=resolve(import.meta.dirname,"..");
const source=readFileSync(resolve(root,"src/components/finance/FinancialClosingProfitability.tsx"),"utf8");
const page=readFileSync(resolve(root,"src/pages/FinancePortalPage.tsx"),"utf8");
assert.match(page,/id:"closing"/);
assert.match(page,/active==="closing"&&<FinancialClosingProfitability/);
assert.doesNotMatch(source,/\.(insert|update|upsert|delete|rpc)\(/,"Financial close cannot mutate records");
const fixtures=[
 {month_start:"2020-01-01",source_as_of:"2020-02-01",historical_ways:2,fee_potential_mmk:100,payroll_including_ssb_estimate_mmk:110,classified_nonpayroll_mmk:10,additional_reviewed_cost_mmk:0,identified_cost_mmk:120,provisional_comparison_mmk:-20,close_status:"OPEN_EVIDENCE_REQUIRED",close_blocker:"Fixture gap",posted_journals:1,posted_revenue_mmk:10,posted_cogs_mmk:1,posted_expense_mmk:2,posted_result_mmk:7,journal_imbalance_mmk:0},
 {month_start:"2020-02-01",source_as_of:"2020-02-01",historical_ways:1,fee_potential_mmk:50,payroll_including_ssb_estimate_mmk:null,identified_cost_mmk:null,provisional_comparison_mmk:null,close_blocker:"Fixture missing payroll",close_status:"OPEN_EVIDENCE_REQUIRED"}
];
const calls=[];
const api={from(name){calls.push(name);return {select(columns){calls.push(columns);return {order(key){calls.push(key);return Promise.resolve({data:fixtures,error:null});}}}}}};
const require=createRequire(import.meta.url),mod={exports:{}};
const transpiled=ts.transpileModule(source,{reportDiagnostics:true,compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}});
assert.equal(transpiled.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error).length,0);
vm.runInNewContext(transpiled.outputText,{module:mod,exports:mod.exports,require:id=>id==="@/integrations/supabase/client"?{supabase:api}:require(id)});
let tree;
await act(async()=>{tree=Renderer.create(React.createElement(mod.exports.default));});
assert.deepEqual(calls,["be_financial_closing_profitability_v1","*","month_start"]);
let text=JSON.stringify(tree.toJSON());
assert.match(text,/actual P&L not certified/);
assert.match(text,/-20 MMK/);
assert.match(text,/Fixture missing payroll/);
assert.match(text,/—/);
const period=tree.root.findByProps({id:"close-period"});
await act(async()=>period.props.onChange({target:{value:"2020-02-01"}}));
text=JSON.stringify(tree.toJSON());
assert.doesNotMatch(text,/-20 MMK/,"Incomplete months must not include another period comparison");
assert.match(text,/Fixture missing payroll/);
tree.unmount();
console.log("PASS: read-only query, Finance tab, missing-source handling, period selection, and no fabricated P&L");
