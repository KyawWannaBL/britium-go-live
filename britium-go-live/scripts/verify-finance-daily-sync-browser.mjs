/* Synthetic browser verification: no external network or real financial data. */
import assert from "node:assert/strict";
import fs from "node:fs/promises";import path from "node:path";import http from "node:http";
import {execFileSync} from "node:child_process";import {createRequire} from "node:module";import {pathToFileURL} from "node:url";import {build} from "vite";import {chromium} from "playwright-core";
const root=process.cwd(),dir=path.join(root,".finance-sync-acceptance"),out=path.join(dir,"dist");
let server,browser;
try{
 await fs.mkdir(dir,{recursive:true});
 let portal=await fs.readFile(path.join(root,"src/pages/FinancePortalPage.tsx"),"utf8");
 // Keep the actual navigation, date, gate and task components; replace unrelated child screens with labelled test surfaces.
 portal=portal.replace(/^import (?:\{([^}]+)\}|([A-Za-z0-9_]+)) from ["'](?:\.\/EnterpriseLiveCenterPages|@\/components\/[^"']+)["'];$/gm,(line,named,def)=>{
   if(line.includes("FinanceDailyTasks")||line.includes("FinanceAssignmentReports")||line.includes("DailyCashierSettlementPanel")||line.includes("FinanceSettlementDayEvents"))return line;
   const names=(named||def).split(",").map(x=>x.trim());return names.map(n=>'const '+n+'=(props:any)=><div data-test-source="'+n+'">{'+JSON.stringify(n)+'} {props.section||""} {props.initialDay||""}</div>;').join("\n");
 });
 await fs.writeFile(path.join(dir,"Portal.tsx"),portal);
 await fs.writeFile(path.join(dir,"mock.ts"),`
const task={task_code:"cashier_cod",title_en:"COD and cashier intake",title_my:"COD",instructions_my:"Synthetic only",source_label:"Cashier Intake",revision:0,stage:"PENDING",outcome:null,evidence_reference:null,remarks:null,can_verify:false,can_return:false};
let current={...task};const calls:any[]=[];(window as any).calls=calls;
let selectedRole=new URLSearchParams(location.search).get("role")||"finance";
function status(day:string){return {ok:true,today:"2026-12-26",work_date:day||"2026-12-26",starts_on:"2026-12-24",workday:true,optional:false,holiday:null,due_time:"17:00",block_mode:"START_OF_DAY",blocked:false,can_submit:true,can_manage_holidays:selectedRole==="admin",enforcement_mode:"TRAINING",can_activate_enforcement:false,enforcement_required:false,overdue_remaining:0,tasks:[current]};}
const result=(data:any)=>({data,error:null});
export const supabase={from:()=>({select(){return this},eq(){return this},order(){return this},limit(){return this},maybeSingle:async()=>result(null)}),rpc:async(n:string,a:any)=>{calls.push({n,a});
 if(n==="be_finance_daily_status_v1")return result(status(a.p_day));
 if(n==="be_finance_daily_sources_v1")return result({cashier_cod:{records:1,amount_mmk:1000},source_from:"2026-12-25",source_date:"2026-12-25"});
 if(n==="be_finance_daily_holiday_calendar_v3")return result({ok:true,holidays:[]});
 if(n==="be_finance_daily_task_save_v1"){current={...current,revision:1,stage:"SUBMITTED",outcome:a.p_outcome,evidence_reference:a.p_reference,remarks:a.p_remarks};return result(status(a.p_day));}
 if(n==="be_finance_cashier_daily_report_v1"){
   const d=a.p_from;await new Promise(r=>setTimeout(r,d==="2026-12-24"?500:20));return result({ok:true,rows:[{work_date:d,delivery_way_id:"SYNTH-"+d,receipt_id:null,listed_in_wayplan:false,wayplan_team_assigned:false,sync_status:"NOT_LISTED_IN_WAYPLAN"}]});
 }
 if(n==="be_finance_daily_settled_events_v1")return result({ok:true,rows:[],summary:{}});
 return result({ok:true,rows:[],total:0});
}};
export const useAuth=()=>({profile:{role:selectedRole==="admin"?"superadmin":"finance"},role:selectedRole==="admin"?"superadmin":"finance"});
`);
 await fs.writeFile(path.join(dir,"fixture.tsx"),`import React from "react";import {createRoot} from "react-dom/client";import {MemoryRouter,Routes,Route} from "react-router-dom";import Portal from "./Portal";const start="/finance?tab=assignment";createRoot(document.getElementById("root")!).render(<MemoryRouter initialEntries={[start]}><Routes><Route path="/finance" element={<Portal/>}/><Route path="/finance/accounting" element={<div>Accounting source</div>}/><Route path="/finance/merchant-settlement" element={<div>Merchant source</div>}/></Routes></MemoryRouter>);`);
 await fs.writeFile(path.join(dir,"index.html"),'<!doctype html><meta charset="utf-8"><div id="root"></div><script type="module" src="./fixture.tsx"></script>');
 let executable=process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;let args=["--no-sandbox","--disable-dev-shm-usage"];
 if(!executable){try{await fs.access("/usr/bin/chromium");executable="/usr/bin/chromium";}catch{}}
 if(!executable){const chromeDir=path.join(dir,"browser-dependency");await fs.mkdir(chromeDir,{recursive:true});await fs.writeFile(path.join(chromeDir,"package.json"),'{"private":true}');execFileSync("npm",["install","--prefix",chromeDir,"--no-save","--ignore-scripts","--no-audit","--no-fund","@sparticuz/chromium"],{stdio:"inherit",timeout:240000});const req=createRequire(path.join(chromeDir,"package.json"));const {default:c}=await import(pathToFileURL(req.resolve("@sparticuz/chromium")).href);executable=await c.executablePath();args=[...c.args,...args];}
 await build({root:dir,configFile:false,base:"./",logLevel:"error",resolve:{alias:[{find:"@/integrations/supabase/client",replacement:path.join(dir,"mock.ts")},{find:"@/contexts/AuthContext",replacement:path.join(dir,"mock.ts")},{find:"@",replacement:path.join(root,"src")}]},esbuild:{jsx:"automatic"},build:{outDir:out,emptyOutDir:true}});
 server=http.createServer(async(req,res)=>{try{const u=new URL(req.url||"/","http://127.0.0.1:43932");const t=path.resolve(out,"."+(u.pathname==="/"?"/index.html":u.pathname));if(!t.startsWith(out+path.sep))return res.writeHead(404).end();res.setHeader("Content-Type",t.endsWith(".js")?"text/javascript":t.endsWith(".css")?"text/css":"text/html");res.end(await fs.readFile(t));}catch{res.writeHead(404).end();}});
 await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(43932,"127.0.0.1",resolve);});browser=await chromium.launch({executablePath:executable,args,headless:true});
 const ctx=await browser.newContext({viewport:{width:1280,height:1000}});await ctx.route("**/*",r=>new URL(r.request().url()).origin==="http://127.0.0.1:43932"?r.continue():r.abort());
 const page=await ctx.newPage();page.on("pageerror",e=>console.error("Browser error: "+e.message));page.on("dialog",d=>d.accept());
 await page.goto("http://127.0.0.1:43932");await page.getByRole("button",{name:"Open task",exact:true}).waitFor();
 assert.equal(await page.getByLabel("Upload original Finance template").count(),0);
 await page.getByRole("button",{name:"Open task",exact:true}).click();await page.getByLabel("Verification result").selectOption("MATCHED");await page.getByLabel("Evidence ID / voucher / statement reference").fill("SYNTHETIC-001");await page.getByRole("button",{name:"Submit evidence",exact:true}).click();
 await page.getByText("Submitted for independent review.",{exact:true}).waitFor();
 await page.getByRole("button",{name:/Cashier Intake →/}).click();await page.getByRole("tabpanel").getByText(/Daily Cashier & Waybill Reconciliation/).waitFor();
 assert.equal(await page.getByLabel("From / စတင်ရက်").inputValue(),"2026-12-25");
 await page.getByLabel("Through / နောက်ဆုံးရက်").fill("2026-12-26");await page.getByLabel("From / စတင်ရက်").fill("2026-12-24");await page.getByLabel("From / စတင်ရက်").fill("2026-12-25");
 await page.getByText("SYNTH-2026-12-25",{exact:true}).waitFor();await page.waitForTimeout(650);assert.equal(await page.getByText("SYNTH-2026-12-24",{exact:true}).count(),0);
 for(const [title,tab] of [["Register actual receipt","cashier"],["Clear team settlement","field"],["Review COD differences","cod"],["Review provider settlements","third-party"],["Review monthly financial close","closing"],["Download daily report","reports"]]){
  await page.getByRole("button",{name:new RegExp(title)}).click();await page.locator("#finance-panel-"+tab).waitFor();assert.equal(await page.locator("#finance-tab-"+tab).getAttribute("aria-selected"),"true");
 }
 const admin=await ctx.newPage();await admin.goto("http://127.0.0.1:43932/?role=admin");await admin.getByLabel("Upload original Finance template").waitFor();assert.equal(await admin.getByLabel("Upload original Finance template").count(),1);
 console.log("FINANCE_DAILY_BROWSER_ACCEPTANCE_PASS: six shortcuts, source task date, checklist submission, stale cashier response, Super Admin template registration gate");
}catch(e){console.error("FINANCE_DAILY_BROWSER_ACCEPTANCE_FAIL: "+String(e?.stack||e).slice(0,2000));process.exitCode=1;}finally{await browser?.close().catch(()=>{});if(server)await new Promise(r=>server.close(r));await fs.rm(dir,{force:true,recursive:true});}
