import {useState,useEffect} from "react";
import {useSearchParams} from "react-router-dom";
import {useLanguage} from "@/contexts/LanguageContext";
import {FinancePortalLivePage} from "./EnterpriseLiveCenterPages";
import BranchFinanceOversight from "@/components/finance/BranchFinanceOversight";
import {CorporateFinanceReviewPanel} from "@/components/tariff/CorporateTariffPanel";
import RiderWeightAmendmentReviews from "@/components/finance/RiderWeightAmendmentReviews";
import FinanceDailyTasks,{useFinanceDailyControl} from "@/components/finance/FinanceDailyTasks";
import FinanceAssignmentReports from "@/components/finance/FinanceAssignmentReports";
import DocumentaryClosingWorkspace from "@/components/finance/DocumentaryClosingWorkspace";
import PeriodReconciliationReport from "@/components/finance/PeriodReconciliationReport";
import FinancialCloseEvidencePanel from "@/components/finance/FinancialCloseEvidencePanel";
import FinancialClosingProfitability from "@/components/finance/FinancialClosingProfitability";
export default function FinancePortalPage(){
 const daily=useFinanceDailyControl();
 const {lang}=useLanguage(),language=lang==="en"?"en":"my";
 const [params,setParams]=useSearchParams();
 const [dirty,setDirty]=useState(false);
 const locked=!daily.status||daily.status.blocked;
 const assignment=locked||params.get("tab")==="assignment";
 const tab=params.get("tab")??"overview";
 const closing=!assignment&&tab==="closing";
 const month=params.get("closeMonth"),stream=params.get("closeWorkstream");
 const evidenceTab=["income","cod","third-party","cashier","field","reports","controls","branches"].includes(tab);
 const openClosing=(m?:string,workstream?:string)=>{
   if(locked||dirty&&!window.confirm("Discard unsaved practice report edits?"))return;
   const next=new URLSearchParams({tab:"closing"});
   if(m)next.set("closeMonth",m);else if(month)next.set("closeMonth",month);
   if(workstream)next.set("closeWorkstream",workstream);else if(stream)next.set("closeWorkstream",stream);
   setParams(next);
 };
 const evidence=(screen:string)=><FinancialCloseEvidencePanel key={screen+":"+String(month)+":"+String(stream)} screen={screen} initialMonth={month} initialStream={stream} onOpenClosing={openClosing}/>;
 useEffect(()=>{if(daily.status?.blocked&&params.get("tab")!=="assignment")setParams({tab:"assignment"},{replace:true});},[daily.status?.blocked,params,setParams]);
 return <div className="space-y-4 text-white">
 <div className="rounded-lg border border-amber-400 bg-amber-950 p-3 text-amber-100 font-bold">UAT / SANDBOX ONLY — training records. Do not enter actual customer, bank or merchant evidence.</div>
 {daily.status?.enforcement_mode==="TRAINING"&&<div role="status" className="rounded-lg border border-emerald-500/60 bg-emerald-950/40 p-3 text-emerald-200">Finance training mode — normal authorized functions are available. Super Admin can start mandatory enforcement from Daily Tasks &amp; Reports.</div>}
 {!daily.status&&!daily.error&&<p role="status" className="rounded-lg bg-slate-800 p-3 text-slate-200">Checking Finance authorization…</p>}
 {locked&&(daily.status?.blocked||daily.error)&&<div role="alert" className="rounded-lg border-2 border-red-500 bg-red-950 p-4 font-bold text-red-100">{daily.status?.blocked?(language==="en"?"FINANCE LOCKED — complete and independently verify daily tasks first.":"နေ့စဉ် ဘဏ္ဍာရေးတာဝန် အတည်ပြုပြီးမှ အခြားလုပ်ငန်း ဆောင်ရွက်ပါ။"):"Finance authorization could not be checked. Refresh status."} {daily.status?.overdue_remaining??""} {daily.error&&<span>{daily.error}</span>} <button className="ml-2 rounded border px-2 py-1" onClick={()=>void daily.refresh()}>Refresh</button></div>}
 <nav className="flex flex-wrap gap-2"><button className={"rounded-lg px-4 py-2 font-bold "+(assignment?"bg-sky-700":"bg-slate-800")} onClick={()=>setParams({tab:"assignment"})}>Daily Tasks & Reports</button><button className={"rounded-lg px-4 py-2 font-bold disabled:opacity-40 "+(!assignment&&!closing?"bg-sky-700":"bg-slate-800")} disabled={locked} onClick={()=>{if(!dirty||window.confirm("Discard unsaved practice report edits?"))setParams({tab:"overview"});}}>Finance functions</button><button className={"rounded-lg px-4 py-2 font-bold disabled:opacity-40 "+(closing?"bg-sky-700":"bg-slate-800")} disabled={locked} onClick={()=>openClosing()}>Financial Closing &amp; Profitability</button></nav>
 {assignment?<><FinanceDailyTasks language={language} businessDate={daily.status?.today} onRefresh={()=>void daily.refresh()}/><FinanceAssignmentReports language={language} onDirtyChange={setDirty}/></>:closing?<section aria-label="Financial Closing &amp; Profitability" className="space-y-4"><DocumentaryClosingWorkspace key={month??"current"} initialMonth={month}/><PeriodReconciliationReport/>{evidence("closing")}<FinancialClosingProfitability/></section>:<><BranchFinanceOversight/><RiderWeightAmendmentReviews/><CorporateFinanceReviewPanel/><FinancePortalLivePage/>{evidenceTab&&evidence(tab)}</>}
 </div>;
}
