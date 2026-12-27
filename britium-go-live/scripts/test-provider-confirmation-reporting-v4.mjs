import assert from "node:assert/strict";
import fs from "node:fs";
import {createRequire} from "node:module";
const require=createRequire(import.meta.url);
const ts=require("typescript");
const XLSX=require("xlsx");
function load(path,overrides={}){
 const source=fs.readFileSync(path,"utf8");
 const result=ts.transpileModule(source,{fileName:path,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true},reportDiagnostics:true});
 assert.deepEqual((result.diagnostics||[]).filter(d=>d.category===ts.DiagnosticCategory.Error).map(d=>ts.flattenDiagnosticMessageText(d.messageText," ")),[]);
 const module={exports:{}};
 new Function("require","module","exports",result.outputText)(id=>id in overrides?overrides[id]:require(id),module,module.exports);
 return module.exports;
}
const excel=load("src/lib/providerConfirmationImport.ts");
function workbook(rows,formula=false){
 const sheet=XLSX.utils.aoa_to_sheet(rows);
 if(formula)sheet.B2={t:"n",v:1,f:"1+0"};
 const b=XLSX.utils.book_new();XLSX.utils.book_append_sheet(b,sheet,"Confirmations");
 const a=XLSX.write(b,{type:"array",bookType:"xlsx"});
 return {name:"fixture.xlsx",size:a.byteLength,arrayBuffer:async()=>a};
}
const h=excel.custodyHeaders;
assert.deepEqual(await excel.readConfirmationFile(workbook([h,[" way-1 ","Manifest","Actual receiver","Receipt","Proof"]]),h),[["WAY-1","Manifest","Actual receiver","Receipt","Proof"]]);
await assert.rejects(()=>excel.readConfirmationFile(workbook([h,["WAY-1","M","R","R","P"],["way-1","M","R","R","P"]]),h),/duplicate/);
await assert.rejects(()=>excel.readConfirmationFile(workbook([h,["W","M","R","R","P"]],true),h),/formulas/);
await assert.rejects(()=>excel.readConfirmationFile(workbook([["Wrong"],["W"]]),h),/official template/);
await assert.rejects(()=>excel.readConfirmationFile(workbook([h,...Array.from({length:101},(_,i)=>["W"+i,"M","R","R","P"])]),h),/1–100/);
const calls=[];let payload={ok:true,posted_journals_in_period:139,posted_journals_through:139,cash_flow:{rows:[],posted_lines:0},receivables_payables:{rows:[{metric:"Accounts receivable",amount:592000,posted_lines:52},{metric:"Accounts payable",amount:1000,posted_lines:1}]}};
const db={rpc:(name,args)=>{calls.push({name,args});return Promise.resolve({data:payload,error:null});}};
const model=load("src/lib/birdsEyeReports.ts",{"@/integrations/supabase/client":{supabase:db},"@/lib/parcelLifecycleReport":{reportTime:x=>x}});
const dates={from:"2026-11-01",to:"2026-12-28"};
const opts=id=>model.hubReports.find(r=>r.id===id);
const positions=await model.loadHubReport(opts("positions"),dates,"");
assert.equal(positions.report.rows[0].amount,592000);
assert.equal(positions.report.rows[0].posted_lines,52);
assert.match(positions.report.note,/not proof/);
const cash=await model.loadHubReport(opts("cash"),dates,"");
assert.equal(cash.report.rows[0].posted_lines,0);
assert.equal(cash.report.rows[0].net_movement,0);
assert.match(cash.report.rows[0].account_name,/No posted cash/);
assert.match(cash.report.note,/139 posted MMK journals/);
payload={...payload,cash_flow:{posted_lines:1,rows:[{account_code:"111001",account_name:"Cash on Hand",inflows:1000,outflows:200,net_movement:800,posted_lines:1}]}};
assert.equal((await model.loadHubReport(opts("cash"),dates,"")).report.rows[0].net_movement,800);
payload={ok:true,cash_flow:{rows:[]},receivables_payables:{}};
await assert.rejects(()=>model.loadHubReport(opts("cash"),dates,""),/not available/);
await assert.rejects(()=>model.loadHubReport(opts("positions"),dates,""),/not available/);
assert(calls.every(c=>c.name==="be_accounting_periodic_report_v2"));
for(const path of ["src/pages/ThirdPartyDeliveryConfirmationPage.tsx","src/components/parcel/ProviderCustodyForm.tsx"]){
 const src=fs.readFileSync(path,"utf8");
 const result=ts.transpileModule(src,{fileName:path,compilerOptions:{target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX},reportDiagnostics:true});
 assert.deepEqual((result.diagnostics||[]).filter(d=>d.category===ts.DiagnosticCategory.Error).map(d=>ts.flattenDiagnosticMessageText(d.messageText," ")),[]);
 assert(src.includes("motion-safe:animate-pulse"));
}
const cs=fs.readFileSync("src/pages/ThirdPartyDeliveryConfirmationPage.tsx","utf8");
assert(cs.indexOf("setRows(data.rows)")<cs.indexOf("be_cs_thirdparty_reconcile_preview_v2"));
assert(cs.includes("loaded&&!busy&&total===0"));
assert(cs.includes("be_cs_thirdparty_confirm_bulk_v2"));
const custody=fs.readFileSync("src/components/parcel/ProviderCustodyForm.tsx","utf8");
assert(custody.includes("be_provider_custody_lookup_v2"));
assert(custody.includes("be_provider_custody_bulk_v2"));
console.log("PASS provider confirmation/reporting: Excel validation, scope-linked source UI, guarded previews, cash zero semantics, AR/AP values and exportable rows");
