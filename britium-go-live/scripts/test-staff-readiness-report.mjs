import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import {createRequire} from "node:module";
import React from "react";
import Renderer,{act} from "react-test-renderer";
import ts from "typescript";
import * as XLSX from "xlsx";
const req=createRequire(import.meta.url);
const load=(file,resolve)=>{const mod={exports:{}};const t=ts.transpileModule(fs.readFileSync(file,"utf8"),{fileName:file,reportDiagnostics:true,compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022}});assert.deepEqual((t.diagnostics||[]).filter(d=>d.category===ts.DiagnosticCategory.Error).map(d=>ts.flattenDiagnosticMessageText(d.messageText," ")),[]);vm.runInNewContext(t.outputText,{module:mod,exports:mod.exports,require:resolve,window:browser,Date,Map,Set,console},{filename:file});return mod.exports;};
let printHtml="",saved,requestCount=0;
const browser={open:()=>({opener:{},document:{open(){},write(html){printHtml=html},close(){}},focus(){},close(){}})};
const lib=load("src/lib/staffReadinessReport.ts",req);
const r={ok:true,generated_at:"2026-12-28T01:00:00Z",finance_date:"2026-12-28",warehouse_date:"2026-12-28",finance_today:"2026-12-28",warehouse_today:"2026-12-28",warehouse_cutoff:"2026-12-28T01:00:00Z",finance_optional:false,finance_available:true,finance_mode:"TRAINING",warehouse_mode:"TRAINING",staff:[
{staff_key:1,department:"FINANCE",staff_name:"စမ်းသပ်သူ <script>alert(1)</script>",staff_code:"F1",role:"finance",branch:"YGN",active:true,capability:"ENTRY",done:1,outstanding:1},
{staff_key:2,department:"WAREHOUSE",staff_name:"ဂိုဒေါင် စမ်းသပ်သူ",staff_code:"W1",role:"supervisor",branch:"YGN",active:true,capability:"SUPERVISOR",done:0,outstanding:0}],
items:[{staff_key:1,department:"FINANCE",kind:"DONE",status:"SUBMITTED",title:"ငွေစာရင်း",instruction:"အထောက်အထားတင်ပါ",at_time:"2026-12-28T01:00:00Z",reference:"A"},
{staff_key:1,department:"FINANCE",kind:"OUTSTANDING",status:"RETURNED_TO_PREPARER",title:"ငွေစာရင်း",instruction:"ပြန်ပြင်ပါ",at_time:null,reference:"B"}],
shared:[{department:"FINANCE",branch:"—",status:"INDEPENDENT_REVIEW",title:"စစ်ရန်",instruction:"သီးခြားစစ်ပါ",pending_count:null,ref:"C"},{department:"WAREHOUSE",branch:"YGN",status:"PARCELS_PENDING",title:"ပါဆယ်တင်ရန်",instruction:"Excel ဖြည့်ပါ",pending_count:12,ref:"YGN"}]};
const sel=lib.staffSelection(r,"FINANCE","1");assert.equal(sel.staff.length,1);assert.equal(sel.items.length,2);assert.equal(sel.shared.length,1);
const tables=lib.makeStaffReadinessTables(r,"FINANCE","1");assert.equal(tables.length,4);assert.equal(tables[1].rows[0][7],1);assert.equal(tables[1].rows[0][8],1);
const html=lib.staffReadinessPrintHtml(r,"FINANCE","1");assert.ok(html.includes("&lt;script&gt;"));assert.ok(!html.includes("<script>alert(1)</script>"));assert.ok(html.includes("မြန်မာလမ်းညွှန်"));assert.ok(!html.includes("ဂိုဒေါင် စမ်းသပ်သူ"));
const api={rpc:async(name,args)=>{assert.equal(name,"be_daily_staff_readiness_v1");assert.equal(args.p_day,null);requestCount++;return {data:r,error:null}}};
const comp=load("src/components/StaffDailyReadiness.tsx",id=>id==="@/integrations/supabase/client"?{supabase:api}:id==="@/lib/staffReadinessReport"?lib:id==="xlsx"?{...XLSX,writeFile:(wb,name)=>{saved={wb,name}}}:req(id));
let tree;await act(async()=>{tree=Renderer.create(React.createElement(comp.default));});assert.equal(requestCount,0);
await act(async()=>tree.root.findByType("details").props.onToggle({currentTarget:{open:true}}));assert.equal(requestCount,1);
const caption=x=>typeof x==="string"?x:Array.isArray(x)?x.map(caption).join(""):x?.props?caption(x.props.children):"";
const btn=name=>tree.root.findAllByType("button").find(x=>caption(x.props.children).includes(name));
assert.ok(btn("Excel /"));assert.ok(!btn("Excel /").props.disabled);
await act(async()=>btn("Excel /").props.onClick());assert.ok(saved);assert.equal(saved.name,"Britium_Daily_Staff_Readiness_2026-12-28_MM.xlsx");
const roundtrip=XLSX.read(XLSX.write(saved.wb,{type:"buffer",bookType:"xlsx"}),{type:"buffer"});assert.equal(roundtrip.SheetNames.length,4);assert.ok(XLSX.utils.sheet_to_json(roundtrip.Sheets["Staff summary"],{header:1})[1][1].includes("စမ်းသပ်သူ"));
await act(async()=>btn("PDF /").props.onClick());assert.ok(printHtml.includes("Print / Save as PDF"));assert.ok(printHtml.includes("မြန်မာလမ်းညွှန်"));assert.ok(!printHtml.includes("<script>alert(1)</script>"));
await act(async()=>tree.unmount());
console.log("PASS: staff report lazy read, employee/department filters, Myanmar workbook round-trip, four sheets, escaped printable report, no writes.");
