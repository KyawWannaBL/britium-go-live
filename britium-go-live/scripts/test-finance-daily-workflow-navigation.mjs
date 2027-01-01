import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import {createRequire} from "node:module";
import React from "react";
import Renderer,{act} from "react-test-renderer";
import {MemoryRouter,Routes,Route,useLocation} from "react-router-dom";
import ts from "typescript";

const require=createRequire(import.meta.url);
const scrolls=[],focuses=[],calls=[];
const date="2026-12-25";
const taskCodes=["cash_bank","cashier_cod","provider","merchant","journal","exceptions","daily_report"];
const dailyStatus={ok:true,today:date,work_date:date,starts_on:date,workday:true,optional:false,due_time:"17:00",blocked:false,enforcement_mode:"TRAINING",can_submit:true,tasks:taskCodes.map(code=>({task_code:code,title_en:code,title_my:code,source_label:code,instructions_my:"Fixture",stage:"PENDING",revision:0}))};
let gate=dailyStatus,navigation=null,confirmAnswer=true,refreshes=0;
const api={rpc:async(name,args)=>{calls.push({name,args});return {data:name==="be_finance_daily_status_v1"?dailyStatus:{source_date:date},error:null};}};
const browser={localStorage:{getItem:()=>null,setItem:()=>{}},confirm:()=>confirmAnswer};
const stub=(name)=>props=>React.createElement("div",{"data-workflow":name,...(props.section?{"data-section":props.section}:{}),...(props.readOnly?{"data-read-only":true}:{})},name);
const assignment=stub("FinanceAssignmentReports");
const load=(file,resolveImport)=>{
 const mod={exports:{}};
 const result=ts.transpileModule(fs.readFileSync(file,"utf8"),{fileName:file,reportDiagnostics:true,compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022}});
 assert.deepEqual((result.diagnostics||[]).filter(d=>d.category===ts.DiagnosticCategory.Error).map(d=>ts.flattenDiagnosticMessageText(d.messageText," ")),[]);
 vm.runInNewContext(result.outputText,{module:mod,exports:mod.exports,require:resolveImport,URLSearchParams,window:browser,document:{title:""},requestAnimationFrame:fn=>{fn();return 1;},cancelAnimationFrame:()=>{},setTimeout,clearTimeout},{filename:file});
 return mod.exports;
};
const daily=load("src/components/finance/FinanceDailyTasks.tsx",id=>id==="@/integrations/supabase/client"?{supabase:api}:id==="@/components/DailyTrainingReadiness"?{default:stub("DailyTrainingReadiness")}:require(id));
const portal=load("src/pages/FinancePortalPage.tsx",id=>{
 if(id.endsWith("FinanceDailyTasks"))return {...daily,useFinanceDailyControl:()=>({status:gate,navigation,error:gate?"":"Fixture status unavailable",refresh:async()=>{refreshes++;}})};
 if(id.endsWith("FinanceAssignmentReports"))return {default:assignment};
 if(id.endsWith("EnterpriseLiveCenterPages"))return {FinancePortalLivePage:stub("FinancePortalLivePage")};
 if(id.endsWith("CorporateTariffPanel"))return {CorporateFinanceReviewPanel:stub("CorporateFinanceReviewPanel")};
 if(id.startsWith("@/"))return {default:stub(id.split("/").at(-1))};
 return require(id);
});
let tree;
const locations=[];
function Where(){const p=useLocation();locations.push(p.pathname+p.search);return null;}
function App(){return React.createElement(MemoryRouter,{initialEntries:["/finance?tab=assignment"],future:{v7_startTransition:true,v7_relativeSplatPath:true}},React.createElement(Where),React.createElement(Routes,null,
 React.createElement(Route,{path:"/finance",element:React.createElement(portal.default)}),
 React.createElement(Route,{path:"/finance/accounting",element:React.createElement("div",{"data-workflow":"Accounting"})}),
 React.createElement(Route,{path:"/finance/merchant-settlement",element:React.createElement("div",{"data-workflow":"Merchant"})})));
}
const opts={createNodeMock:element=>({getBoundingClientRect:()=>({left:0,right:100}),scrollBy:()=>{},focus:()=>focuses.push(element.props.role==="tabpanel"?panel().props.id:element.props.id),scrollIntoView:()=>scrolls.push(element.props.role==="tabpanel"?panel().props.id:element.props.id)})};
const caption=x=>typeof x==="string"?x:Array.isArray(x)?x.map(caption).join(""):x?.props?caption(x.props.children):"";
const button=(label,within=tree.root)=>{const b=within.findAllByType("button").find(b=>caption(b.props.children).includes(label));assert.ok(b,"Missing button "+label);return b;};
const click=async(label,within=tree.root)=>act(async()=>button(label,within).props.onClick());
const panel=()=>tree.root.findByProps({role:"tabpanel"});
const selected=tab=>{assert.equal(panel().props.id,"finance-panel-"+tab);assert.equal(tree.root.findByProps({id:"finance-tab-"+tab}).props["aria-selected"],true);};
const quick=()=>tree.root.findByProps({"aria-label":"Finance quick actions"});
const mount=async()=>act(async()=>{tree=Renderer.create(React.createElement(App),opts);});
await mount();
selected("assignment");
await click("Complete daily tasks");
assert.equal(scrolls.at(-1),"finance-panel-assignment");
const routes=[
 ["Register actual receipt","cashier","DailyCashierSettlementPanel",null],
 ["Clear team settlement","field","FinancePortalLivePage","wayplans"],
 ["Review COD differences","cod","FinancePortalLivePage","cod"],
 ["Review provider settlements","third-party","ThirdPartySettlementPanel",null],
 ["Review monthly financial close","closing","FinanceCloseVerification",null],
 ["Download daily report","reports","FinanceSettlementDayEvents",null],
];
for(const [label,tab,component,section] of routes){
 await click(label,quick());selected(tab);
 const actual=panel().findAllByProps({"data-workflow":component})[0];assert.ok(actual,"Expected original "+component);
 if(section)assert.equal(actual.props["data-section"],section);
 assert.equal(scrolls.at(-1),"finance-panel-"+tab);
 assert.equal(focuses.at(-1),"finance-panel-"+tab);
 assert.match(locations.at(-1),new RegExp("tab="+tab));
 if(tab==="reports"){
  assert.equal(panel().findByProps({"data-workflow":"DailyCashierSettlementPanel"}).props["data-read-only"],true);
  const workflows=panel().findAll(n=>n.type==="div"&&n.props["data-workflow"]).map(n=>n.props["data-workflow"]);
  assert.equal(workflows[0],"FinanceSettlementDayEvents","reports must come before closing evidence");
 }
 await click("Back to Daily Finance Tasks");selected("assignment");
}
const dailyPanel=()=>tree.root.findByProps({"aria-label":"Daily Finance Tasks"});
const sourceButtons=[["cash_bank","Accounting ERP"],["cashier_cod","Cashier Intake"],["cashier_cod","COD Review"],["provider","Third-party Settlement"],["merchant","Merchant Settlement"],["journal","Accounting ERP"],["exceptions","Financial Closing"],["daily_report","Reports & Audit"]];
for(const [code,label] of sourceButtons){
 const card=dailyPanel().findAllByType("article").find(a=>a.findByType("h3").children.join("")===code);
 assert.ok(card,code);assert.ok(button(label,card));
}
const before=calls.length;await click("Cashier Intake",dailyPanel());selected("cashier");
await click("Back to Daily Finance Tasks");selected("assignment");
assert.ok(calls.length>before,"daily status/source reads refresh when returning");
assert.ok(calls.every(c=>["be_finance_daily_status_v1","be_finance_daily_sources_v1"].includes(c.name)),"shortcut clicks must not mutate Finance data");
await act(async()=>tree.root.findByType(assignment).props.onDirtyChange(true));
confirmAnswer=false;await click("Register actual receipt",quick());selected("assignment");
confirmAnswer=true;await click("Register actual receipt",quick());selected("cashier");
await act(async()=>tree.unmount());
gate=null;await mount();await click("Register actual receipt",quick());selected("assignment");
assert.match(JSON.stringify(tree.toJSON()),/authorization is not ready/);
await click("Refresh status",quick());assert.equal(refreshes,1);
await act(async()=>tree.unmount());
navigation={ok:true,blocked:false,enforcement_mode:"TRAINING"};await mount();
await click("Register actual receipt",quick());selected("cashier");
assert.match(JSON.stringify(tree.toJSON()),/Daily checklist access is unavailable/);
await act(async()=>tree.unmount());
navigation={ok:true,blocked:true,enforcement_mode:"ACTIVE"};await mount();
await click("Register actual receipt",quick());selected("assignment");
assert.ok(tree.root.findByProps({role:"alertdialog"}));
await act(async()=>tree.unmount());navigation=null;
gate={...dailyStatus,blocked:true,enforcement_mode:"ACTIVE"};await mount();await click("Register actual receipt",quick());selected("assignment");
assert.ok(tree.root.findByProps({role:"alertdialog"}),"mandatory lock must still explain denial");
await act(async()=>tree.unmount());
gate=dailyStatus;await mount();await click("Merchant Settlement",dailyPanel());assert.equal(locations.at(-1),"/finance/merchant-settlement");
assert.equal(tree.root.findByProps({"data-workflow":"Merchant"}).type,"div");
await act(async()=>tree.unmount());
assert.ok(calls.every(c=>["be_finance_daily_status_v1","be_finance_daily_sources_v1"].includes(c.name)));
console.log("PASS: six source-backed quick actions, focus/scroll, report order/read-only, return/source refresh, eight checklist links, shared-draft protection, loading feedback, active lock, external route, no finance mutations.");

