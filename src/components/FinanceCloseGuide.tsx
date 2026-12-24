import React, { useState } from "react";
import { calculateClose, calculateFunding, calculateCustody, type CashFlows } from "../lib/financeCloseMath";

const steps = [
 ["MD Injection Register","K:M, O:P — cleared receipts, actual date, evidence and reviewer. MD/BV injection is financing, not revenue."],
 ["Aug Dec Cashbook","R:T, U:W, Y:AA — BE/BV/Other allocation must equal source; funding and merchant COD portions must not exceed source."],
 ["BE Bank Cash Count","Rows 7–20 — count bank, wallet and cash independently; separate restricted merchant balances."],
 ["BE Cash Verify","Rows 7–27 — actual cash bridge with documented opening balance, cleared receipts and reconciled count."],
 ["Funding decision","BE Cash Verify rows 29–36 — only after reconciled cash, documented due amounts and funding horizon."],
 ["KS Way + bank","COD Gap Ways, KS Bank Ref Check, Merchant Payments Master, KS Provider Review — Way ID and unique bank/batch evidence."],
 ["KS payable","KS Source Trace I:M, O:Q — opening + accrued − paid + approved signed adjustment."],
 ["KS custody","KS COD Review rows 26–36 — reconcile actual collection, BE fee retained, merchant payments and independently held cash."],
 ["BV loan principal","Loan evidence worksheet — BV principal is not BE expenditure or injection; verify actual date and cutoff."],
 ["P&L / GL review","Actual PL Close Inputs and GL Posting Review — earned fees, expenses, assets and entity allocation; exclude financing and merchant principal."],
] as const;
const cashFields: ReadonlyArray<readonly [keyof CashFlows,string]> = [
 ["opening","အဖွင့် cash + bank"],["injection","Cleared MD/BV ထည့်ငွေ"],["fee","အမှန် delivery fee ရငွေ"],["principal","Merchant COD principal ရငွေ"],["otherIn","အခြားရငွေ"],
 ["nonPayroll","BE non-payroll ထုတ်ငွေ"],["payroll","BE လစာ ထုတ်ငွေ"],["merchantPaid","Merchant payouts/refunds"],["capital","BE capex/advances/financing"],["transfers","Transfer to BV/MD"],["otherOut","အခြားထုတ်ငွေ"],
 ["counted","အမှန် bank/cash count (gross)"],["merchantHeld","Merchant custody in counted cash"],["otherHeld","Other restricted cash"]
];
const fundingFields = [["ops","Approved upcoming BE costs/payroll"],["due","Verified merchant due"],["matched","Matched custody for same due"],["reserve","Additional operating reserve"]] as const;
const ksFields = [["ksOpening","Opening KS custody"],["ksCollection","Actual gross KS collection"],["ksFee","BE fee retained"],["ksPayout","Actual paid to KS"],["ksAdjustment","Signed non-overlapping adjustment"],["ksHeld","Actual KS custody held"]] as const;
const planFields = [["estFee","Estimated delivery fee"],["express","Express expenditure"],["allocated","Allocated BE payroll (non-overlap)"],["ownerInjection","Owner-confirmed injection"],["poolReceipts","Recorded pooled receipts"],["poolOut","Recorded pooled outflow"]] as const;
const money = (n:number|null|undefined) => n==null ? "Pending / မသိသေး" : n.toLocaleString("en-US",{maximumFractionDigits:2})+" MMK";
const box:React.CSSProperties={background:"#fff",border:"1px solid #d5e1e8",borderRadius:10,padding:16,marginBottom:16};
const grid:React.CSSProperties={display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(235px,1fr))",gap:12};
const inputStyle:React.CSSProperties={width:"100%",boxSizing:"border-box",border:"1px solid #b7c6d0",borderRadius:6,padding:8,background:"#fff"};
export default function FinanceCloseGuide(){
 const [values,setValues]=useState<Record<string,string>>({});
 const [period,setPeriod]=useState("");
 const [proof,setProof]=useState("");
 const [reviewer,setReviewer]=useState("");
 const [checks,setChecks]=useState<Record<string,boolean>>({});
 const [fundingProof,setFundingProof]=useState("");
 const [ksProof,setKsProof]=useState("");
 const [ksReview,setKsReview]=useState(false);
 const [fundingReview,setFundingReview]=useState(false);
 const [feeIncremental,setFeeIncremental]=useState(false);
 const [noOverlap,setNoOverlap]=useState(false);
 function n(id:string):number|null {
   const v=values[id]; if(v==null || v.trim()==="")return null;
   const x=Number(v); return Number.isFinite(x) && (id==="ksAdjustment" || x>=0)?x:null;
 }
 function field(id:string,title:string){return <label key={id} style={{display:"grid",gap:4,fontSize:13}}>{title}
   <input style={inputStyle} aria-label={title} type="number" step="0.01" min={id==="ksAdjustment"?undefined:0} value={values[id]??""} placeholder="Unknown — blank; verified zero — 0" onChange={e=>{setValues(a=>({...a,[id]:e.target.value}));if(cashFields.some(([key])=>key===id)){setChecks({});setFundingReview(false);}else if(fundingFields.some(([key])=>key===id)){setFundingReview(false);}else if(ksFields.some(([key])=>key===id)){setKsReview(false);}else{setFeeIncremental(false);setNoOverlap(false);}}} /></label>}
 function flag(id:string,label:string){return <label style={{display:"block",margin:"8px 0"}}><input type="checkbox" checked={!!checks[id]} onChange={e=>{setChecks(a=>({...a,[id]:e.target.checked}));setFundingReview(false);}}/> {label}</label>}
 const allCash=cashFields.every(([id])=>n(id)!==null);
 const cash=allCash?calculateClose(Object.fromEntries(cashFields.map(([id])=>[id,n(id)])) as CashFlows):null;
 const hasPeriod=/^\d{4}-\d{2}$/.test(period);
 const ready=!!(hasPeriod&&cash?.balanced&&proof.trim()&&reviewer.trim()&&checks.injections&&checks.allocation&&checks.count&&checks.cash);
 const allFunding=fundingFields.every(([id])=>n(id)!==null);
 const funding=ready&&allFunding&&fundingReview&&fundingProof.trim() ? calculateFunding(cash!.free,n("merchantHeld")!,n("ops")!,n("due")!,n("matched")!,n("reserve")!) : null;
 const ksReady=hasPeriod&&ksReview&&ksProof.trim()&&ksFields.every(([id])=>n(id)!==null);
 const ks=ksReady?calculateCustody(n("ksOpening")!,n("ksCollection")!,n("ksFee")!,n("ksPayout")!,n("ksAdjustment")!,n("ksHeld")!):null;
 const planningReady=planFields.every(([id])=>n(id)!==null);
 const cost=planningReady&&noOverlap?n("express")!+n("allocated")!:null;
 const pooled=planningReady?n("poolReceipts")!-n("poolOut")!:null;
 const status=ready?"Calculation ready for independent review — not posted":"Pending — verification not complete";
 return <section aria-label="Finance Close Guide" style={{maxWidth:1100,margin:"0 auto"}}>
  <div style={box}><h2 style={{marginTop:0}}>Finance Close Guide • လစဉ်စာရင်းပိတ် လမ်းညွှန်</h2>
   <p style={{color:"#92400e",fontWeight:700}}>Training preview only — no database writes, automatic approval, enforcement, payouts or posting. Only enter amounts from the approved Master Workbook. Blank is unknown; explicit zero is verified zero. Inputs reset when leaving this tab.</p>
   <label>Close month <input aria-label="Close month" type="month" value={period} onChange={e=>{setPeriod(e.target.value);setValues({});setChecks({});setFundingReview(false);setKsReview(false);setProof("");setReviewer("");setFundingProof("");setKsProof("");setFeeIncremental(false);setNoOverlap(false);}} style={{...inputStyle,maxWidth:200,marginLeft:8}}/></label>
   <ol style={{paddingLeft:24}}>{steps.map(([title,desc])=><li key={title} style={{marginBottom:8}}><strong>{title}</strong> — {desc}</li>)}</ol>
  </div>
  <div style={box}><h3>Planning comparison • ယာယီတွက်ချက်မှု</h3><p>BE operational cash estimate is not the pooled office cashbook gap or actual retained earnings.</p><div style={grid}>{planFields.map(([id,label])=>field(id,label))}</div>
   <label style={{display:"block",marginTop:12}}><input type="checkbox" checked={noOverlap} onChange={e=>setNoOverlap(e.target.checked)}/> Express expenditure and allocated payroll confirmed non-overlapping for scenario.</label>
   <label style={{display:"block",marginTop:8}}><input type="checkbox" checked={feeIncremental} onChange={e=>setFeeIncremental(e.target.checked)}/> Scenario only: estimated fee is fully collected and incremental to pooled receipts.</label>
   <p>BE operating deficit (estimate): <b>{money(cost==null?null:Math.max(0,cost-n("estFee")!))}</b></p>
   <p>BE modeled monthly net after injection / full fees: <b>{money(cost==null?null:n("ownerInjection")!+n("estFee")!-cost)}</b></p>
   <p>Pooled cashbook net: <b>{money(pooled)}</b>; with non-overlapping estimated fees: <b>{money(pooled==null||!feeIncremental?null:pooled+n("estFee")!)}</b></p>
  </div>
  <div style={box}><h3>Actual cash bridge • BE အမှန် ငွေလက်ကျန်</h3><div style={grid}>{cashFields.map(([id,label])=>field(id,label))}</div>
   <div style={grid}><label>Evidence / refs<input style={inputStyle} value={proof} onChange={e=>{setProof(e.target.value);setChecks({});setFundingReview(false);}}/></label><label>Independent reviewer<input style={inputStyle} value={reviewer} onChange={e=>{setReviewer(e.target.value);setChecks({});setFundingReview(false);}}/></label></div>
   {flag("injections","Cleared MD/BV receipts evidenced")}{flag("allocation","BE/BV/Other and fund-source allocations reconciled")}{flag("count","Independent bank/cash count and restricted funds evidenced")}{flag("cash","Cash bridge checked against ledger and count")}
   <p>Expected gross: <b>{money(cash?.expected)}</b> · Variance (expected − counted): <b>{money(cash?.variance)}</b></p><p>Free BE cash after custody and restrictions: <b>{money(ready?cash?.free:null)}</b></p><p role="status">{status}</p>
  </div>
  <div style={box}><h3>Additional funding • ထပ်မံလိုငွေ</h3><p>Only after reconciled actual cash; matched custody must not exceed held cash or merchant due.</p><div style={grid}>{fundingFields.map(([id,label])=>field(id,label))}</div>
  <label>Budget horizon / supporting refs / independent reviewer<input style={inputStyle} value={fundingProof} onChange={e=>{setFundingProof(e.target.value);setFundingReview(false);}}/></label>
  <label style={{display:"block",marginTop:8}}><input type="checkbox" checked={fundingReview} onChange={e=>setFundingReview(e.target.checked)}/> Funding inputs checked against approved payables and budget (preview attestation only).</label>
  <p>Calculated funding need: <b>{money(funding)}</b></p>{ready&&allFunding&&fundingReview&&fundingProof.trim()&&funding==null&&<p role="alert">Invalid custody or funding inputs — review.</p>}
  </div>
  <div style={box}><h3>KS COD custody • ကွာဟချက်</h3><p>Planned COD, wallet obligations, direct remittance gaps and historical conditional residuals can overlap. Never sum them as missing cash.</p><div style={grid}>{ksFields.map(([id,label])=>field(id,label))}</div>
   <label>Way IDs / unique bank refs / reviewer proof<input style={inputStyle} value={ksProof} onChange={e=>{setKsProof(e.target.value);setKsReview(false);}}/></label>
   <label style={{display:"block",marginTop:8}}><input type="checkbox" checked={ksReview} onChange={e=>setKsReview(e.target.checked)}/> Source reconciliation reviewed (preview only).</label>
   <p>Expected custody: <b>{money(ks?.expected)}</b> • Expected − actual held: <b>{money(ks?.variance)}</b></p><p>Any discrepancy requires trace and independent verification, not a finding of theft.</p>
  </div>
 </section>
}
