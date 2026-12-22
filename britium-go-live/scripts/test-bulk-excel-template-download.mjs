import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";

const page=readFileSync(new URL("../src/pages/DataEntryFinancialV2Page.tsx",import.meta.url),"utf8");
const source=readFileSync(new URL("../src/components/workflow/DataEntryOsBulkImport.tsx",import.meta.url),"utf8");
assert.equal((page.match(/data-bulk-template-shortcut="true"/g)||[]).length,2);
assert.match(page,/void templateDownloadRef\.current\?\.downloadTemplate\(\)/);
assert.match(page,/templateDownloadRef=\{templateDownloadRef\}/);
assert.match(source,/downloadTemplate: \(\) => downloadXlsxTemplate\(pickups\.filter/);
assert.match(source,/data-bulk-excel-template="true".*Download Excel Template/);
assert.match(source,/role="status" aria-live="polite"/);

// Exercise the shared generator handler without a browser or live database.
const start=source.indexOf("  async function downloadXlsxTemplate(");
const end=source.indexOf("  // The toolbar shortcut",start);
assert.ok(start>=0&&end>start);
const handler=stripTypeScriptTypes(source.slice(start,end));
const fixtures=[{pickup_id:"P1222-ABC-001",merchant_code:"ABC",merchant_name:"Example",pickup_date:"2026-12-22",registered_parcels:1}];
const noop=()=>{};
const build=({fail=false}={})=>{
  const generated=[],downloads=[],messages=[],busy=[],lock={current:false};
  const names=["eligiblePickups","fileBusy","templateRequestRef","setFileBusy","setTemplateBusy","setTemplateMessage","setMessage","loadMerchants","loadRegistrationHandoffOptions","loadRegistrationStreetMaster","loadRegistrationWeightTariffs","supabase","registrationXlsx","registrationPickupDate","sequenceFloorByPickup","isConsolidatedBulkPickup","defaultPickupDate","tariffs","downloadBlob"];
  const query={select(){return this},in(){return this},not(){return this},order(){return this},range(){return Promise.resolve({data:[{pickup_id:"P1222-ABC-001",parcel_sequence:1,delivery_way_id:"D1222-ABC-0001"}]})}};
  const values=[fixtures,false,lock,v=>busy.push(v),noop,v=>messages.push(v),noop,async()=>{if(fail)throw Error("Approved merchant master unavailable");return [{code:"ABC",name:"Example"}]},async()=>({}),async()=>[{}],async()=>[{}],{from(){return query}},async(rows,options)=>{generated.push({rows,options});return new Uint8Array([80,75,3,4])},v=>v,{},()=>false,"2026-12-22",[],(name,blob)=>downloads.push({name,blob})];
  const run=Function(...names,handler+"\nreturn downloadXlsxTemplate;")(...values);
  return {run,generated,downloads,messages,busy,lock};
};
const success=build();
await Promise.all([success.run(),success.run()]);
assert.equal(success.downloads.length,1,"duplicate clicks cannot create multiple downloads");
assert.equal(success.downloads[0].name,"Britium_Registration_Template_v14.xlsx");
assert.equal(success.downloads[0].blob.type,"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
assert.deepEqual(success.generated[0].rows,[],"template must contain no imported parcel data");
assert.equal(success.generated[0].options.pickups[0].id,fixtures[0].pickup_id);
assert.equal(success.generated[0].options.merchants[0].code,"ABC");
assert.equal(success.generated[0].options.allocatedWays[0].wayId,"D1222-ABC-0001");
assert.deepEqual(success.busy,[true,false]);
assert.equal(success.lock.current,false);
assert.match(success.messages.at(-1),/Check your browser downloads/);
const failure=build({fail:true});
await failure.run();
assert.equal(failure.downloads.length,0);
assert.match(failure.messages.at(-1),/Approved merchant master unavailable/);
assert.equal(failure.lock.current,false);
assert.deepEqual(failure.busy,[true,false]);
console.log("PASS Bulk Excel toolbar shortcuts, shared V14 generation, duplicate-click guard, success and failure feedback");
