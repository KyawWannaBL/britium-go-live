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
   if(line.includes("FinanceUnfinishedVerification")||line.includes("FinanceDailyTasks")||line.includes("FinanceAssignmentReports")||line.includes("DailyCashierSettlementPanel")||line.includes("FinanceSettlementDayEvents"))return line;
   const names=(named||def).split(",").map(x=>x.trim());return names.map(n=>'const '+n+'=(props:any)=><div data-test-source="'+n+'">{'+JSON.stringify(n)+'} {props.section||""} {props.initialDay||""}</div>;').join("\n");
 });
 await fs.writeFile(path.join(dir,"Portal.tsx"),portal);
 await fs.writeFile(path.join(dir,"mock.ts"),`
const task={task_code:"cashier_cod",title_en:"COD and cashier intake",title_my:"COD",instructions_my:"Synthetic only",source_label:"Cashier Intake",revision:0,stage:"PENDING",outcome:null,evidence_reference:null,remarks:null,can_verify:false,can_return:false};
let current={...task};const calls:any[]=[];(window as any).calls=calls;
let selectedRole=new URLSearchParams(location.search).get("role")||"finance";
function status(day:string){return {ok:true,today:"2026-12-26",work_date:day||"2026-12-26",starts_on:"2026-12-24",workday:true,optional:false,holiday:null,due_time:"17:00",block_mode:"START_OF_DAY",blocked:false,can_submit:true,can_manage_holidays:selectedRole==="admin",enforcement_mode:"TRAINING",can_activate_enforcement:false,enforcement_required:false,overdue_remaining:0,tasks:[current]};}
const result=(data:any)=>({data,error:null});
const tasks=Array.from({length:24},(_,i)=>({id:"FC-"+String(i+1).padStart(2,"0"),task:"Synthetic task "+(i+1),sheet:"Synthetic workbook",action:"စစ်ဆေးပါ",proof:"Synthetic proof",owner_label:"Finance",due:"2026-12-31",review_label:"Independent",accept:"Match evidence",dependency_label:"No prerequisite",dependencies:[],priority:"TEST",assignee:i<2?"finance-uid":null,reviewer:i<2?"review-uid":null,status:i===1?"RETURNED":"PENDING",notes:"",reference:"",review_notes:"",submitted_at:null,approved_at:null}));
const evidence:any[]=[];
const monthTask={id:"monthly-1",title:"Synthetic monthly check",guidance:{category:"Revenue",stream:"earned_revenue",color:"#38bdf8",title:"Revenue",owner:"Finance",docs:"Synthetic docs",checks:["Synthetic checklist"]},status:"PENDING",response:null,prepared_by:null,prepared_at:null,submitted_by:null,submitted_at:null,reviewer:null,reviewed_at:null,review_note:null};
function query(table:string){let id="";let q:any={select(){return q},eq(key:string,val:string){if(key==="task_id")id=val;return q},order(){return q},limit(){return q},maybeSingle:async()=>result(null),then(fn:any){return Promise.resolve(result(table==="be_fc_tasks_v1"?(selectedRole==="admin"?tasks:tasks.slice(0,2)).map(t=>({...t})):table==="be_fc_evidence_v1"?evidence.filter(e=>e.task_id===id):[])).then(fn)}};return q;}

export const supabase={from:query,storage:{from:()=>({upload:async()=>result({})})},rpc:async(n:string,a:any)=>{calls.push({n,a});
 if(n==="be_fc_context_v1")return result({uid:selectedRole==="admin"?"admin-uid":"finance-uid",admin:selectedRole==="admin"});
 if(n==="be_fc_people_v1")return result([{uid:"finance-uid",label:"Finance",role:"finance"},{uid:"review-uid",label:"Reviewer",role:"finance"}]);
 if(n==="be_fc_attach_v1"){evidence.push({id:"e-1",task_id:a.p_id,file_name:a.p_name,object_path:a.p_path,created_at:"2026-12-26",uploaded_by:"finance-uid"});return result(null)}
 if(n==="be_fc_transition_v1"){const t=tasks.find(t=>t.id===a.p_id)!;t.status=a.p_action==="SUBMIT"?"SUBMITTED":"IN_PROGRESS";t.notes=a.p_notes;t.reference=a.p_reference;return result(null)}
 if(n==="be_close_task_list_v1")return result({actor:"finance-uid",can_entry:true,can_review:false,can_admin:false,period_state:"OPEN",months:[{month_start:a.p_month,state:"OPEN",total:1,verified:0}],tasks:[monthTask],documents:[]});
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
 await fs.writeFile(path.join(dir,"fixture.tsx"),`import React from "react";import {createRoot} from "react-dom/client";import {MemoryRouter,Routes,Route} from "react-router-dom";import Portal from "./Portal";import * as XLSX from "xlsx";import {questionReview,reportReview,appendGuidedInstructions,worksheetGuides} from "@/components/finance/financeGuidedInstructions";import {specs} from "@/components/finance/financeAssignmentModel";const wb=XLSX.utils.book_new(),qs:any[][]=Array.from({length:110},()=>[]),es:any[][]=Array.from({length:266},()=>[]);for(let i=0;i<104;i++){qs[i+6][1]="Q"+String(i+1).padStart(3,"0");qs[i+6][3]="Synthetic question"}es[6][1]="E001";es[6][2]="Q001";XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet(qs),"မေးခွန်းနှင့်အဖြေ");XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet(es),"အထောက်အထား");const patch={"မေးခွန်းနှင့်အဖြေ":{E7:"Answer",F7:0,G7:"SYNTH-REF",I7:"Person",J7:46000,K7:"တင်ပြပြီး"},"အထောက်အထား":{E7:"test.pdf",F7:"Page 1"}};const q=questionReview(wb,patch);if(q.length!==104||q[0].missing.length||q[0].linked!==1||!q[1].missing.length||q[0].reviewReady)throw Error("Question follow-up failed");appendGuidedInstructions(wb,"questions",patch);const reopened=XLSX.read(XLSX.write(wb,{type:"array",bookType:"xlsx"}),{type:"array"});if(!reopened.Sheets["MM Finance Guide"]||!reopened.Sheets["Q Input follow-up"]||q[0].draftState==="စိစစ်ချက် ရေးသွင်းထား")throw Error("Guided export failed");if([...specs.reports,...specs.questions].some(s=>!worksheetGuides[s.name]))throw Error("Worksheet without guidance");const reports=XLSX.utils.book_new(),rows:any[][]=Array.from({length:17},()=>[]);for(let i=0;i<10;i++){rows[i+7][1]=String(i+1);rows[i+7][2]="Synthetic sheet";}XLSX.utils.book_append_sheet(reports,XLSX.utils.aoa_to_sheet(rows),"Submission tracker");if(reportReview(reports,{}).length!==10||reportReview(reports,{})[0].missing.length!==8)throw Error("Report follow-up failed");appendGuidedInstructions(reports,"reports",{});if(!reports.Sheets["Report input follow-up"])throw Error("Report export missing");(window as any).guidedWorkbookPass=true;const start="/finance?tab=assignment";createRoot(document.getElementById("root")!).render(<MemoryRouter initialEntries={[start]}><Routes><Route path="/finance" element={<Portal/>}/><Route path="/finance/accounting" element={<div>Accounting source</div>}/><Route path="/finance/merchant-settlement" element={<div>Merchant source</div>}/></Routes></MemoryRouter>);`);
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

 assert.equal(await page.evaluate(()=>window.guidedWorkbookPass),true);
 await page.locator("#finance-tab-unfinished").click();
 await page.getByRole("heading",{name:/FC-01 — Synthetic task 1/}).waitFor();
 assert.equal(await page.getByText("မပြီးသေးသော တာဝန် 2/2",{exact:true}).count(),1);
 await page.getByRole("button",{name:"နောက်တာဝန်",exact:true}).click();
 await page.getByRole("heading",{name:/FC-02 — Synthetic task 2/}).waitFor();
 await page.getByRole("button",{name:"ယခင်တာဝန်",exact:true}).click();
 await page.getByRole("heading",{name:/FC-01 — Synthetic task 1/}).waitFor();
 await page.getByLabel("ဆောင်ရွက်ချက်၊ ကွာခြားချက်နှင့် ကိန်းဂဏန်း").fill("Synthetic reconciliation difference");
 await page.getByLabel("GL / Voucher / Bank / Way ID အထောက်အထားအညွှန်း").fill("SYNTH-REF");
 assert.equal(await page.getByRole("button",{name:"စိစစ်ရန်တင်ရန်",exact:true}).isDisabled(),true);
 await page.getByLabel("အထောက်အထားဖိုင်").setInputFiles({name:"synthetic.pdf",mimeType:"application/pdf",buffer:Buffer.from("synthetic test file")});
 await page.getByRole("button",{name:"ဖိုင်တင်ရန်",exact:true}).click();await page.getByText("synthetic.pdf",{exact:true}).waitFor({timeout:10000}).catch(async e=>{throw Error(String(e)+" UI: "+(await page.locator("main").innerText()).slice(-2500))});
 await page.getByLabel("ဆောင်ရွက်ချက်၊ ကွာခြားချက်နှင့် ကိန်းဂဏန်း").fill("Synthetic reconciliation difference");
 await page.getByLabel("GL / Voucher / Bank / Way ID အထောက်အထားအညွှန်း").fill("SYNTH-REF");
 await page.getByRole("button",{name:"စိစစ်ရန်တင်ရန်",exact:true}).click();await page.getByText("မှတ်တမ်းတင်ပြီးပါပြီ။",{exact:true}).waitFor();
 assert.equal(await page.evaluate(()=>window.calls.some(x=>x.n==="be_fc_transition_v1"&&x.a.p_action==="SUBMIT"&&x.a.p_id==="FC-01")),true);
 await page.getByRole("button",{name:"လစဉ် စစ်ဆေးရန်",exact:true}).click();await page.getByText("Synthetic monthly check",{exact:true}).first().waitFor();
 await page.getByText("Synthetic checklist",{exact:true}).waitFor();
 await admin.locator("#finance-tab-unfinished").click();await admin.getByText("မပြီးသေးသော တာဝန် 24/24",{exact:true}).waitFor();
 await admin.getByRole("button",{name:"Excel / Q001–Q104 မူကြမ်း",exact:true}).click();await admin.getByText("မြန်မာ လုပ်ငန်းလမ်းညွှန် — Submission tracker",{exact:true}).waitFor();
 console.log("FINANCE_GUIDED_ACCEPTANCE_PASS: 24-task admin visibility, assigned queue, next/previous, upload and submission gate, monthly guidance, all worksheet guides, 104-question and report follow-up export");
 console.log("FINANCE_DAILY_BROWSER_ACCEPTANCE_PASS: six shortcuts, source task date, checklist submission, stale cashier response, Super Admin template registration gate");
}catch(e){console.error("FINANCE_DAILY_BROWSER_ACCEPTANCE_FAIL: "+String(e?.stack||e).slice(0,2000));process.exitCode=1;}finally{await browser?.close().catch(()=>{});if(server)await new Promise(r=>server.close(r));await fs.rm(dir,{force:true,recursive:true});}
