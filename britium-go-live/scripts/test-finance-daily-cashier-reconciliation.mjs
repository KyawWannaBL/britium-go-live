import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
const root=path.resolve(import.meta.dirname,"..");
const sql=fs.readFileSync(path.resolve(root,"../sql/finance_daily_cashier_reconciliation_v1_20261123.sql"),"utf8");
const panel=fs.readFileSync(path.join(root,"src/components/finance/DailyCashierSettlementPanel.tsx"),"utf8");
const finance=fs.readFileSync(path.join(root,"src/pages/FinancePortalPage.tsx"),"utf8");
const rider=fs.readFileSync(path.join(root,"src/pages/RiderSettlementPage.tsx"),"utf8");
const mobile=fs.readFileSync(path.join(root,"src/pages/RiderFieldPortalApp.tsx"),"utf8");
const has=(txt,re,why)=>assert.match(txt,re,why);
has(sql,/be_finance_cashier_way_receipts_v1/,"receipts register");
has(sql,/ENABLE ROW LEVEL SECURITY/,"protected cashier register");
has(sql,/v_role NOT IN \('finance','accountant','superadmin','super_admin'\)/,"cashier role check");
has(sql,/be_current_field_team_identity/,"server-side field worker identity");
has(sql,/v_code:=upper\(v_field->>'worker_code'\)/,"ignore user-submitted worker filter for field");
has(sql,/public\.be_wayplan_dispatch_stops/,"source Wayplan membership");
has(sql,/public\.be_data_entry_parcel_details/,"source Data Entry values");
has(sql,/public\.be_finance_cod_settlements_v48/,"Finance settlement source");
has(sql,/UNIQUE\(delivery_way_id\)/,"duplicate cashier receipt protection");
has(sql,/FINANCE_SETTLED_CASHIER_UNRECORDED/,"historical finance vs cashier mismatch");
assert.doesNotMatch(sql,/UPDATE\s+public\.be_finance_cod_settlements_v48/i,"cashier cannot post original finance settlement");
assert.doesNotMatch(sql,/UPDATE\s+public\.be_waybill_ledger/i,"cashier cannot change delivery status");
for(const [s,label] of [[finance,"Finance"],[rider,"Rider/Driver/Helper"],[mobile,"Rider mobile"]])
 has(s,/DailyCashierSettlementPanel/,label+" integration");
has(panel,/be_finance_cashier_record_way_v1/,"cashier intake RPC");
has(panel,/be_finance_cashier_daily_report_v1/,"daily reporting RPC");
has(panel,/downloadParcelXlsx/,"Excel report");
has(panel,/renderParcelPdf/,"PDF report");
has(panel,/listed_in_wayplan/,"Wayplan Yes/No indicator");
has(panel,/wayplan_team_assigned/,"team assignment indicator");
has(panel,/MISSING/,"missing records");
has(panel,/No matching ways|No matching rows/,"empty report handling");
console.log("PASS daily cashier immutable intake + role-scoped report integration and exports");

const {default:React}=await import("react");
const {default:Renderer,act}=await import("react-test-renderer");
const {default:ts}=await import("typescript");
const {default:vm}=await import("node:vm");
const {createRequire}=await import("node:module");
const require=createRequire(import.meta.url);
const writes=[];
let role="finance";
const api={rpc:async(name,args)=>{
 if(name==="be_finance_cashier_daily_report_v1")return {data:{ok:true,rows:[]}};
 writes.push({name,args});return {data:{ok:true,receipt_id:"test-receipt"}};
}};
const mod={exports:{}};
vm.runInNewContext(ts.transpileModule(panel,{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText,{
 module:mod,exports:mod.exports,window:{confirm:()=>true},require:id=>({
  "@/integrations/supabase/client":{supabase:api},
  "@/contexts/AuthContext":{useAuth:()=>({profile:{role}})},
  "@/lib/parcelReportExport":{},
 }[id]??require(id)),
});
let view;
await act(async()=>{view=Renderer.create(React.createElement(mod.exports.default));});
const button=text=>view.root.findAllByType("button").find(b=>String(b.props.children).includes(text));
const field=(label,tag="input")=>view.root.findAllByType("label").find(node=>String(node.props.children[0]).includes(label)&&node.findAllByType(tag).length).findByType(tag);
const change=async (label,value,tag)=>act(async()=>field(label,tag).props.onChange({target:{value}}));
await act(async()=>button("Record receipt without Wayplan").props.onClick());
await change("Original Way ID","test-way");
await change("Cash receipt date","2026-11-30");
await change("Actual collected MMK","44000");
await change("Worker code /","RID012");
await change("Receipt / proof reference","test-sheet row 76");
await act(async()=>button("Register cashier receipt").props.onClick());
assert.equal(writes.length,0,"unmatched explanations are required");
await change("Exception reason","Parcel absent from dispatch list");
await act(async()=>button("Register cashier receipt").props.onClick());
assert.equal(writes.length,1);
assert.equal(writes[0].name,"be_finance_cashier_record_way_v1");
assert.deepEqual({...writes[0].args},{p_date:"2026-11-30",p_way_id:"TEST-WAY",p_worker_role:"RIDER",p_worker_code:"RID012",p_actual:44000,p_method:"CASH",p_evidence:"test-sheet row 76",p_exception_note:"Parcel absent from dispatch list"});
await act(async()=>view.update(React.createElement(mod.exports.default,{readOnly:true})));
assert.equal(button("Record receipt without Wayplan"),undefined);
await act(async()=>view.unmount());
console.log("PASS manual cashier intake on an empty report, required evidence, exact receipt payload and read-only gate");
