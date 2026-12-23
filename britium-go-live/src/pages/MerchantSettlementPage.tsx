import FinancialCloseEvidencePanel from "@/components/finance/FinancialCloseEvidencePanel";
import {useNavigate} from "react-router-dom";
import {completeReport} from "@/lib/completeReport";
import { useEffect, useMemo, useRef, useState } from "react";
import { Download, FileText, RefreshCw, WalletCards } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { MAX_MERCHANT_TRANSFERS, MERCHANT_PAYMENT_METHODS, newMerchantTransfer, prepareMerchantTransfers, type MerchantTransfer } from "@/lib/merchantPaymentTransfers";
import { uploadSettlementReceipt } from "@/lib/merchantSettlementReceipt";
import MerchantReturnQueue from "@/components/warehouse/MerchantReturnQueue";
import { EnterpriseMerchantFinanceInbox } from "@/components/MerchantFinanceWorkspace";
import SettlementReceiptLink from "@/components/SettlementReceiptLink";
import HistoricalMerchantReconciliation from "@/components/finance/HistoricalMerchantReconciliation";
type Row = Record<string, any>;
type RtoRow = {
  delivery_way_id: string;
  policy_month: string;
  monthly_ways: number;
  waiver_limit: number;
  rto_position: number | null;
  one_way_fee: number | null;
  return_fee: number | null;
  fee_status: "BATCHED" | "MONTH_OPEN" | "EXEMPT" | "ON_HOLD" | "TARIFF_REVIEW" | "PENDING_DEDUCTION" | "THIRD_PARTY" | "PROVIDER_REVIEW";
  batch_number: string | null;
};
const rtoStatus: Record<RtoRow["fee_status"], string> = {
  BATCHED: "Included in batch",
  MONTH_OPEN: "Finalizes at month-end",
  EXEMPT: "Return fee waived",
  ON_HOLD: "Finance hold or dispute",
  TARIFF_REVIEW: "One-way tariff needs review",
  PENDING_DEDUCTION: "Awaiting settlement",
  THIRD_PARTY: "Third-party fee applies",
  PROVIDER_REVIEW: "Provider needs verification",
};
const money=(n:unknown)=>Number(n||0).toLocaleString("en-US")+" MMK";
const field="rounded-xl border border-slate-700 bg-slate-950 p-3 text-white";
const button="rounded-xl border border-sky-700 px-4 py-2 font-bold disabled:opacity-40";
type ReportCell = string | number;
type SettlementReport = {
  title:string;
  scope:string;
  headings:string[];
  lines:ReportCell[][];
  totals:ReportCell[];
  firstAmount:number;
  summary:[string,ReportCell][];
};

function settlementReport(source:Row[], scope:string, name:(id:string)=>string, settled:(r:Row)=>boolean,
  summary:[string,ReportCell][], history=false):SettlementReport {
  if (!source.length) throw new Error("No matching records.");
  const amounts = history ? ["amount"] : ["customer_total_collection","cod_reported","cod_received","net_system_delivery_charge","merchant_final_settlement_amount"];
  const headings = history
    ? ["Payment date","Batch","Code","Merchant","Method","Reference","Status","Amount"]
    : ["Report date","Way ID","Code","Merchant","Delivery status","Settlement","Collection","COD reported","COD received","Britium fee","Net payable"];
  const firstAmount = headings.length - amounts.length;
  const sums = amounts.map(()=>0), counts = amounts.map(()=>0);
  const lines = source.map(r=>{
    const labels = history
      ? [r.payment_date,r.batch_number,r.merchant_id,name(r.merchant_id),r.payment_method,r.payment_reference,r.status]
      : [r.report_date,r.delivery_way_id,r.merchant_id,name(r.merchant_id),r.status,settled(r)?"Settled":r.settlement_state||"Unsettled"];
    const values = amounts.map((key,i)=>{
      const raw = r[key];
      if(raw==null || String(raw).trim()==="") return "—";
      const value=Number(raw), cents=Math.round(value*100);
      if(!Number.isSafeInteger(cents)||Math.abs(value*100-cents)>0.001||!Number.isSafeInteger(sums[i]+cents))
        throw new Error("Check "+key+" for "+(r.delivery_way_id||r.batch_number));
      sums[i]+=cents;
      counts[i]++;
      return cents/100;
    });
    return [...labels.map(v=>String(v??"—")),...values];
  });
  const totals:ReportCell[]=["Grand total",...Array(firstAmount-1).fill(""),...sums.map((sum,i)=>counts[i]?sum/100:"—")];
  const title=history?"Merchant payment history":"Merchant settlement";
  return {title,scope,headings,firstAmount,lines,totals,summary:[
    ["Scope",scope],["Records",lines.length],...summary,
    ["Generated (Myanmar time)",new Date().toLocaleString("en-GB",{timeZone:"Asia/Yangon"})],
    ["Amounts","MMK · Totals include recorded amounts only. A dash indicates missing data."],
    ["Reference",history?"Verify payments against bank records.":"Parcel amounts exclude batch-level adjustments. This report does not authorize payment."]
  ]};
}

async function saveSettlementExcel(report:SettlementReport) {
  const XLSX=await import("xlsx");
  const book=XLSX.utils.book_new();
  // SheetJS stores string cells as text, including Way IDs and formula-like names.
  const sheet=XLSX.utils.aoa_to_sheet([report.headings,...report.lines,report.totals]);
  sheet["!cols"]=report.headings.map((h,i)=>({wch:i===3?34:i===1?25:Math.max(18,h.length+4)}));
  sheet["!autofilter"]={ref:XLSX.utils.encode_range({s:{r:0,c:0},e:{r:report.lines.length,c:report.headings.length-1}})};
  const info=XLSX.utils.aoa_to_sheet([["Britium Express",report.title],...report.summary]);
  info["!cols"]=[{wch:32},{wch:105}];
  XLSX.utils.book_append_sheet(book,sheet,"Report");
  XLSX.utils.book_append_sheet(book,info,"Summary");
  XLSX.writeFile(book,(report.title+"-"+report.scope).replace(/[^a-z0-9]+/gi,"-")+".xlsx",{compression:true});
}

function printSettlement(report:SettlementReport,pdf:boolean) {
  const pop=window.open("","_blank");
  if(!pop) throw new Error("Allow pop-ups for Britium Express to print or save a PDF.");
  const doc=pop.document;
  doc.title="Britium Express - "+report.title+" - "+report.scope;
  const style=doc.createElement("style");
  style.textContent=`
    @page { size:A4 landscape; margin:10mm }
    body{color:#132c46;font:12px Arial,"Myanmar Text","Noto Sans Myanmar",sans-serif}
    h1{font-size:19px;border-bottom:2px solid #de921b;padding-bottom:8px}
    p{margin:4px 0}table{width:100%;border-collapse:collapse;font-size:9px;margin-top:12px}
    th,td{border:1px solid #bcc8d3;padding:5px 3px;text-align:left;overflow-wrap:anywhere}
    thead{display:table-header-group}th,tbody tr:last-child{background:#e6eff7;font-weight:bold}
    tr{break-inside:avoid}td.num{text-align:right;font-variant-numeric:tabular-nums}
    button{padding:10px;background:#12416c;color:white} @media print{button{display:none}body{margin:0}}
  `;
  doc.head.append(style);
  function add(tag:string,value:ReportCell){
    const el=doc.createElement(tag);
    el.textContent=String(value);
    doc.body.append(el);
    return el;
  }
  add("button",pdf?"Choose Save as PDF in the print dialog · Open dialog again":"Print again").onclick=()=>pop.print();
  add("h1","Britium Express · "+report.title);
  for(const [key,value] of report.summary) add("p",key+" · "+value);
  const table=doc.createElement("table");
  const header=table.createTHead().insertRow();
  for(const label of report.headings){
    const th=doc.createElement("th");
    th.textContent=label;
    header.append(th);
  }
  const body=table.createTBody();
  const format=new Intl.NumberFormat("en-US",{maximumFractionDigits:2});
  for(const line of [...report.lines,report.totals]){
    const tr=body.insertRow();
    line.forEach((value,i)=>{
      const cell=tr.insertCell();
      if(i>=report.firstAmount) cell.className="num";
      cell.textContent=typeof value==="number"?format.format(value):value;
    });
  }
  doc.body.append(table);
  pop.focus();
  void doc.fonts.ready.then(()=>{if(!pop.closed) pop.print();});
}

export default function MerchantSettlementPage(){
 const [closeEvidenceOpen,setCloseEvidenceOpen]=useState(false);
 const navigateCloseEvidence=useNavigate();
 const [data,setData]=useState<Row>({rows:[],batches:[],payments:[],wallet:{}});
 const [canonicalMerchantNames,setCanonicalMerchantNames]=useState<Record<string,string>>({});
 const [loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(""),[message,setMessage]=useState("");
 const [activeTab,setActiveTab]=useState<"parcels"|"batches"|"payments"|"adjustments"|"history"|"inbox"|"historical">("parcels");
 const [statusFilter,setStatusFilter]=useState<"ALL_UNSETTLED"|"READY"|"RTO"|"IN_TRANSIT">("ALL_UNSETTLED");
 const [drawer,setDrawer]=useState<"history"|"rto"|"adjustments"|null>(null);
 const [mobilePayout,setMobilePayout]=useState(false);
 const [search,setSearch]=useState(""),[merchant,setMerchant]=useState(""),[from,setFrom]=useState(""),[to,setTo]=useState("");
 const [selected,setSelected]=useState<string[]>([]);
 const [transfers,setTransfers]=useState(()=>[newMerchantTransfer("1")]);
 const nextTransferId=useRef(2);
 const payment=transfers[0];
 function updateTransfer(id:string,patch:Partial<MerchantTransfer>){
   setTransfers(current=>current.map(transfer=>transfer.id===id?{...transfer,...patch}:transfer));
 }
 const [adjustment,setAdjustment]=useState({type:"NONE",direction:"CREDIT",amount:"",reason:""});
 const [post,setPost]=useState({batch:"",type:"REFUND",direction:"CREDIT",amount:"",reason:"",evidence:""});
 const [review,setReview]=useState({id:"",action:"APPROVE",note:""});
 const [requests,setRequests]=useState<Row[]>([]);
 const [rtoPreview,setRtoPreview]=useState<{ merchant: string; snapshot: Row; rows: RtoRow[]; error?: string }>();
 const mutation=useRef(false),uploadLock=useRef(false);
 const [uploading,setUploading]=useState<string|null>(null);
 async function uploadReceipt(event:React.ChangeEvent<HTMLInputElement>,id:string){
   const file=event.target.files?.[0];event.target.value="";
   if(!file||uploadLock.current||mutation.current||!canUploadReceipt)return;
   uploadLock.current=true;setUploading(id);setError("");setMessage("");
   try{
     const receipt=await uploadSettlementReceipt(file);
     updateTransfer(id,{evidence:receipt.url,receiptName:receipt.filename});
   }catch(e:any){setError(e.message||"Receipt upload failed. Please try again.");}
   finally{uploadLock.current=false;setUploading(null);}
 }
 async function rpc(name:string,args:Row){ const r=await (supabase as any).rpc(name,args); if(r.error||r.data?.ok===false) throw Object.assign(new Error(r.error?.message||r.data?.error||r.data?.code||"Request failed"),{code:r.error?.code}); return r.data; }
 const sequence=useRef(0);
 const [page,setPage]=useState(0);
 useEffect(()=>setPage(0),[merchant,from,to,statusFilter,search,data]);
 async function load(afterPayment=false){
   const token=++sequence.current,current=()=>token===sequence.current;

   setLoading(true); setError("");
   try {
     // Resolve the actual merchant display name from merchant masters, not from
     // the queue's sometimes code-only merchant_name field.
     const source=(table:string,fields:string)=>
       typeof (supabase as any).from==="function"
         ?(supabase as any).from(table).select(fields).limit(1000)
         :Promise.resolve({data:[],error:null});
     const [legacyMaster,profiles,canonical,next]=await Promise.all([
       source("be_merchant_master","merchant_code,merchant_name"),
       source("be_merchant_financial_profiles_v2","merchant_id,merchant_name"),
       source("merchant_master","merchant_code,merchant_name,business_name"),
       completeReport(supabase,"be_report_merchant_page_v2",{p_from:from||null,p_to:to||null,p_merchant_id:null,p_search:null},r=>r.parcel_id,current),
     ]);
     if(!current()) return;
     const names:Record<string,string>={};
     for(const r of [...(profiles.data||[]),...(legacyMaster.data||[]),...(canonical.data||[])]){
       const code=String(r.merchant_code||r.merchant_id||"").trim().toUpperCase();
       const name=String(r.merchant_name||r.business_name||"").trim();
       if(code&&name&&name.toUpperCase()!==code) names[code]=name;
     }
     setCanonicalMerchantNames(names);
     setData(next);setMerchant((current:string)=>current||String(next.rows?.find((r:Row)=>r.merchant_id)?.merchant_id||""));
   }
   catch(e:any){if(!current())return;setData({rows:[],payments:[],batches:[],wallet:{}});setError(afterPayment?"Payment was recorded. Refresh to reload balances and payment history.":e.message);} finally{if(current())setLoading(false);}
 }
 async function loadRequests(){try{const x=await rpc("be_finance_post_payment_adjustments_list_v1",{});setRequests(Array.isArray(x)?x:[]);}catch(e:any){setError(e.message);}}
 function exportAdjustments(){
  const headers=["batch_number","merchant_id","adjustment_type","difference","status","reason","requested_by","approved_by","created_at","updated_at","supporting_document_url"];
   const clean=(v:unknown)=>'"'+String(v??"").replace(/^[=+@-]/,"'$&").replace(/"/g,'""')+'"';
  const csv=[headers.map(clean).join(","),...requests.map((r:Row)=>headers.map(h=>clean(r[h])).join(","))].join("\r\n");
  const url=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"}));
  const a=document.createElement("a");a.href=url;a.download="merchant-post-payment-adjustments.csv";a.click();URL.revokeObjectURL(url);
 }
 async function requestPost(){const ok=await mutate(()=>rpc("be_finance_post_payment_adjustment_request_v1",{p_batch_id:post.batch,p_type:post.type,p_direction:post.direction,p_amount:Number(post.amount),p_reason:post.reason,p_evidence_url:post.evidence.trim()||null}),"Adjustment requested without transferring funds.");if(ok)await loadRequests();}
 async function reviewPost(){const ok=await mutate(()=>rpc("be_finance_post_payment_adjustment_review_v1",{p_adjustment_id:review.id,p_action:review.action,p_note:review.note}),"Review recorded; funds have not been transferred.");if(ok){setReview({id:"",action:"APPROVE",note:""});await loadRequests();}}
 useEffect(()=>{void loadRequests();},[]);
 useEffect(()=>{setLoading(true);setSelected([]);setData({rows:[],payments:[],batches:[],wallet:{}});
  void load();
  return()=>{sequence.current++;};
 },[from,to]);
 useEffect(() => {
   if (!merchant) return;
   let current = true;
   void rpc("be_finance_monthly_rto_preview", {p_merchant_id: merchant})
     .then(rows => {
       if (!Array.isArray(rows)) throw new Error("The RTO preview returned an invalid response.");
       if (current) setRtoPreview({merchant, snapshot: data, rows});
     })
     .catch((error: Error) => {
       if (current) setRtoPreview({merchant, snapshot: data, rows: [], error: error.message});
     });
   return () => { current = false; };
 }, [merchant, data]);
 const currentRtoPreview = rtoPreview?.merchant === merchant && rtoPreview.snapshot === data ? rtoPreview : undefined;
 const rtoRows = currentRtoPreview?.rows || [];
 const pendingReturns = rtoRows.filter(row => row.fee_status === "PENDING_DEDUCTION");
 const pendingReturnFee = pendingReturns.reduce((sum, row) => sum + Number(row.return_fee || 0), 0);
 const role=String(data.scope?.role||"");
 const canCreate=["FINANCE_CREATOR","FINANCE_ADMIN","FINANCE","FINANCE_MANAGER","ACCOUNTS","ADMIN","SUPERADMIN"].includes(role);
 const canUploadReceipt=["FINANCE","FINANCE_CREATOR","FINANCE_REVIEWER","FINANCE_APPROVER","PAYMENT_OFFICER","FINANCE_ADMIN","FINANCE_MANAGER","ACCOUNTS","ADMIN","SUPERADMIN"].includes(role);
 const canPay=["PAYMENT_OFFICER","FINANCE_ADMIN","FINANCE_MANAGER","ACCOUNTS","ADMIN","SUPERADMIN"].includes(role);
 const canReviewPost=["FINANCE_APPROVER","FINANCE_ADMIN","FINANCE_MANAGER","ADMIN","SUPERADMIN"].includes(role);
 const postAmount=Number(post.amount);
 const postAmountValid=post.amount.trim()!==""&&Number.isFinite(postAmount)&&postAmount>0&&postAmount<=1000000000&&Math.round(postAmount*100)/100===postAmount;
 const postEvidenceValid=!post.evidence.trim()||(/^https:\/\/\S+$/i.test(post.evidence.trim())&&post.evidence.trim().length<=2000);
 const rows=useMemo(()=>(data.rows||[]).filter((r:Row)=>{

   return (!merchant||r.merchant_id===merchant)&&(!search||JSON.stringify(r).toLowerCase().includes(search.toLowerCase()));
 }),[data.rows,search,merchant,from,to]);
 const merchantNames=useMemo(()=>{
   const names:Record<string,string>={};
   for(const r of [...(data.rows||[]),...(data.batches||[]),...(data.payments||[])]){
     const id=String(r.merchant_id||"").trim();
     const name=String(r.merchant_name||"").trim();
     if(id&&name&&name.toLowerCase()!==id.toLowerCase()) names[id.toUpperCase()]=name;
   }
   // Canonical active merchant master wins over code-only / stale snapshot labels.
   return {...names,...canonicalMerchantNames};
 },[data.rows,data.batches,data.payments,canonicalMerchantNames]);
 const merchantName=(id:unknown)=>merchantNames[String(id||"").trim().toUpperCase()]||String(id||"Unknown merchant");
 const merchantLabel=(id:unknown)=>{const code=String(id||"");const name=merchantName(code);return name===code?code:`${name} (${code})`;};
 const merchants=useMemo(()=>Array.from(new Set<string>((data.rows||[]).map((r:Row)=>String(r.merchant_id)).filter(Boolean))).sort((a,b)=>(merchantNames[a]||a).localeCompare(merchantNames[b]||b)),[data.rows,merchantNames]);
 const batches=(data.batches||[]).filter((r:Row)=>!merchant||r.merchant_id===merchant);
 const payments=(data.payments||[]).filter((r:Row)=>!merchant||r.merchant_id===merchant);
 const payableBatches=batches.filter((b:Row)=>["APPROVED","PARTIALLY_PAID"].includes(b.status)&&Number(b.outstanding_amount)>0);
 const isRto=(r:Row)=>/RTO|RETURN/.test(String(r.status||"")+" "+String(r.settlement_state||""));
 const isSettled=(r:Row)=>Boolean(r.financial_settled_at)||r.batch_status==="PAID"||r.payment_status==="PAID"||["SETTLED","PAID","FULLY_PAID"].includes(String(r.settlement_state||"").toUpperCase());
 const merchantRows=rows.filter((r:Row)=>!isSettled(r));
 const visibleRows=merchantRows.filter((r:Row)=>statusFilter==="ALL_UNSETTLED"||(statusFilter==="READY"?Boolean(r.settlement_eligible):statusFilter==="RTO"?isRto(r):!r.settlement_eligible&&!isRto(r)));
 const merchantRtoRows=(data.rows||[]).filter((r:Row)=>(!merchant||r.merchant_id===merchant)&&!isSettled(r)&&isRto(r));
 const merchantSettledRows=rows.filter((r:Row)=>(!merchant||r.merchant_id===merchant)&&isSettled(r));
 const chosen=rows.filter((r:Row)=>selected.includes(r.parcel_id));
 const eligibleRows=visibleRows.filter((r:Row)=>r.settlement_eligible&&Number(r.merchant_final_settlement_amount)>0&&(!chosen.length||r.merchant_id===chosen[0].merchant_id));
 const selectableIds=eligibleRows.map((r:Row)=>String(r.parcel_id));
 const allVisibleSelected=selectableIds.length>0&&selectableIds.every(id=>selected.includes(id));
 function toggleVisible(){setError("");setSelected(current=>allVisibleSelected?current.filter(id=>!selectableIds.includes(id)):Array.from(new Set([...current,...selectableIds])));}
 async function openInquiryParcel(code:string,way:string){
   setMerchant(code);setSearch(way);setFrom("");setTo("");setStatusFilter("ALL_UNSETTLED");setActiveTab("parcels");setError("");
   try{
     const target=await rpc("be_finance_settlement_snapshot_v3",{p_merchant_id:code,p_search:way,p_limit:25});
     const exact=(target.rows||[]).filter((row:Row)=>row.delivery_way_id===way&&row.merchant_id===code);
     if(!exact.length){setError("This parcel is no longer available in the Finance settlement queue.");return;}
     const ids=new Set(exact.map((row:Row)=>row.parcel_id));
     setData(current=>({...current,rows:[...exact,...(current.rows||[]).filter((row:Row)=>!ids.has(row.parcel_id))]}));
     if(exact.every(isSettled))setDrawer("history");
   }catch(failure){setError(failure instanceof Error?failure.message:"Could not open the settlement parcel.");}
 }
 const tabs=[{id:"parcels",label:"01 · Merchant settlement"},{id:"batches",label:"02 · Review & approval"},{id:"payments",label:"03 · Record payment"},{id:"adjustments",label:"04 · Adjustments"},{id:"history",label:"05 · Payment history"},{id:"inbox",label:"06 · Merchant messages"},{id:"historical",label:"Historical reconciliation"}] as const;
 async function mutate(action:()=>Promise<any>,success:string,recordingPayment=false){
   if(mutation.current||uploadLock.current)return; mutation.current=true;setBusy(true);setError("");setMessage("");
   try{await action();setSelected([]);setMessage(success);await load(recordingPayment);return true;}
   catch(e:any){setError(recordingPayment&&(e.code==="57014"||/timeout|failed to fetch/i.test(e.message))?"The payment request did not finish. Refresh Payment history and check the transfer references before retrying.":e.message);return false;}finally{mutation.current=false;setBusy(false);}
 }
 function toggle(r:Row){
   if(!r.settlement_eligible||Number(r.merchant_final_settlement_amount)<=0)return;
   if(!selected.includes(r.parcel_id)&&chosen.length&&chosen[0].merchant_id!==r.merchant_id){setError("Create each batch for one merchant. Bulk payments can cover multiple approved batches.");return;}
   setSelected(s=>s.includes(r.parcel_id)?s.filter(x=>x!==r.parcel_id):[...s,r.parcel_id]);
 }
 async function createBatch(){
   if (!currentRtoPreview || currentRtoPreview.error) {
     setError("Refresh the monthly RTO preview before creating a settlement draft.");
     return;
   }
   const amount=adjustment.type==="NONE"?0:Number(adjustment.amount);
   if(adjustment.type!=="NONE"&&(!Number.isFinite(amount)||amount<=0||Math.round(amount*100)/100!==amount||!adjustment.reason.trim())){setError("Provide a positive adjustment amount and manual reason.");return;}
   if(!chosen.length||chosen.length!==selected.length||chosen.some(r=>!r.settlement_eligible||Number(r.merchant_final_settlement_amount)<=0)){setError("Recheck selected parcels against current filters before creating a batch.");return;}
   if(new Set(chosen.map(r=>r.merchant_id)).size!==1){setError("A settlement batch must contain only one merchant.");return;}
   const basePayable=chosen.reduce((sum,row)=>sum+Number(row.merchant_final_settlement_amount||0),0);
   if(basePayable<=0){setError("Merchant payout must be positive before creating a batch.");return;}
   if(adjustment.type!=="NONE"&&adjustment.direction==="DEDUCTION"&&amount>=basePayable){setError("Deduction exceeds this draft merchant payable. Use a separately approved recovery transaction rather than creating negative payout.");return;}
   const reason=adjustment.type==="NONE"?"No adjustment":adjustment.type+" / "+adjustment.direction+": "+adjustment.reason.trim();
   await mutate(()=>rpc("be_finance_create_settlement_batch_v3",{p_parcel_ids:selected,p_period_from:from||null,p_period_to:to||null,p_planned_payment_date:null,p_batch_credits:adjustment.type!=="NONE"&&adjustment.direction==="CREDIT"?amount:0,p_batch_deductions:adjustment.type!=="NONE"&&adjustment.direction==="DEDUCTION"?amount:0,p_advance_recovery:0,p_withholding_tax:0,p_payment_method:payment.method,p_merchant_bank_account:payment.account||null,p_finance_remarks:"Created from live merchant settlement. Manual adjustment: "+reason}),"Draft batch created. Submit for independent review and approval.");
 }
 const paymentDraft=prepareMerchantTransfers(transfers,new Map(payableBatches.map((batch:Row)=>[String(batch.id),Number(batch.outstanding_amount)])));
 const paymentTotal=paymentDraft.total;
 const selectedPayable=chosen.reduce((total,r)=>total+Number(r.merchant_final_settlement_amount||0),0);
 const manualAdjustment=adjustment.type==="NONE"?0:(adjustment.direction==="CREDIT"?1:-1)*Number(adjustment.amount||0);
 const payoutBeforeRto=selectedPayable+manualAdjustment;
 let draftReturnFee=0;
 if (chosen.length) {
   const capacityInCents=Math.round(payoutBeforeRto*100);
   let feesInCents=0;
   for (const row of pendingReturns) {
     const next=feesInCents+Math.round(Number(row.return_fee||0)*100);
     if (next>=capacityInCents) break;
     feesInCents=next;
   }
   draftReturnFee=feesInCents/100;
 }
 const canDraft=canCreate&&Boolean(currentRtoPreview&&!currentRtoPreview.error)&&!loading&&!busy&&selected.length>0&&chosen.length===selected.length&&chosen.every(r=>r.settlement_eligible&&Number(r.merchant_final_settlement_amount)>0)&&selectedPayable>0;
 const canSubmitAdjustment=canCreate&&!busy&&Boolean(post.batch)&&postAmountValid&&postEvidenceValid&&post.reason.trim().length>=8;
 const stageButton="inline-flex min-h-10 shrink-0 items-center justify-center rounded-lg px-3 py-2 text-xs font-extrabold transition disabled:cursor-not-allowed disabled:opacity-50";
 const primaryStageButton=stageButton+" bg-amber-400 text-[#06101e] hover:bg-amber-300";
 const secondaryStageButton=stageButton+" border border-sky-700 bg-[#112240] text-sky-200 hover:bg-[#19385a]";
 const paymentBlocker = !canPay ? "Your role cannot record payments."
   : loading ? "Loading approved batches…"
   : uploading ? "Wait for the receipt upload to finish."
   : busy ? "A settlement action is in progress."
   : paymentDraft.overAllocated ? "Check the amounts across transfers. The total for a batch exceeds its outstanding balance or the batch is unavailable."
   : paymentDraft.payload.some(transfer=>!transfer.allocations.length) ? "Enter an amount for an approved batch on each transfer."
   : paymentDraft.payload.some(transfer=>!transfer.reference) ? "Enter a transfer or receipt reference for each transfer."
   : new Set(paymentDraft.payload.map(transfer=>transfer.reference.toLowerCase())).size!==transfers.length ? "Use a distinct reference for each transfer."
   : paymentDraft.payload.some(transfer=>["BANK_TRANSFER","CHEQUE"].includes(transfer.method)&&!transfer.account) ? "Enter a beneficiary account for each bank transfer or cheque."
   : paymentDraft.payload.some(transfer=>!/^https:\/\/\S+$/.test(transfer.evidence_url)) ? "Attach a receipt or enter an HTTPS evidence URL for each transfer."
   : !paymentDraft.valid ? "Check each amount. Use positive amounts with up to two decimal places."
   : "";
 const receiptPickerDisabled=busy||loading||!!uploading||!canUploadReceipt;
 async function recordPayment(){
   if(paymentBlocker||uploadLock.current)return;
   await mutate(async()=>{
     await rpc("be_finance_record_payment_transfers_v1",{p_transfers:paymentDraft.payload});
     setTransfers([newMerchantTransfer(String(nextTransferId.current++))]);
   },"Confirmed transfers recorded.",true);
 }
 function exportPayments(){
   const headers=["payment_date","confirmed_at","batch_number","merchant_id","merchant_name","amount","payment_method","payment_group_reference","payment_reference","bank_account","evidence_url","entered_by","confirmed_by","status"];
   const cell=(v:any)=>'"'+String(v??"").replace(/^[=+@-]/,"'$&").replace(/"/g,'""')+'"';
   const lines=[headers.map(cell).join(","),...payments.map((r:Row)=>headers.map(k=>cell(k==="merchant_name"?merchantName(r.merchant_id):r[k])).join(","))].join("\r\n");
   const url=URL.createObjectURL(new Blob([lines],{type:"text/csv;charset=utf-8"}));
   const a=document.createElement("a");a.href=url;a.download="merchant-payment-history.csv";a.click();URL.revokeObjectURL(url);
 }
 function exportRows(report:Row[]=visibleRows){
   const headers=["report_date","delivery_way_id","merchant_id","amount_entry_type","status","customer_total_collection","cod_reported","cod_received","net_system_delivery_charge","merchant_final_settlement_amount","settlement_state"];
   const cell=(v:any)=>'"'+String(v??"").replace(/^[=+@-]/,"'$&").replace(/"/g,'""')+'"';
   const csv=[headers.map(cell).join(","),...report.map((r:Row)=>headers.map(h=>cell(r[h])).join(","))].join("\r\n");
   const url=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"}));const a=document.createElement("a");a.href=url;a.download="merchant-settlement.csv";a.click();URL.revokeObjectURL(url);
 }
 const [reportScope,setReportScope]=useState("filtered");
 const [exporting,setExporting]=useState(false);
 function reportButtons(scope:string,source:Row[],label:string){
   const disabled=loading||busy||exporting||!source.length;
   async function run(format:"Excel"|"Print"|"PDF"){
     setExporting(true);
     try {
       const details:[string,ReportCell][]=[["Merchant",merchant?merchantLabel(merchant):"All merchants"]];
       if(scope!=="payments"){
         details.push(["Settlement / calculation dates",(from||"Start")+" to "+(to||"Latest")],["Search",search||"All"]);
         if(scope==="filtered"||scope==="selected") details.push(["Unsettled filter",statusFilter]);
         if(scope==="selected"){
           if(chosen.length!==selected.length||!Number.isFinite(manualAdjustment)||
             (adjustment.type!=="NONE"&&(Number(adjustment.amount)<=0||Math.round(manualAdjustment*100)/100!==manualAdjustment)))
             throw new Error("Check selected parcels and the draft adjustment amount.");
           details.push(["Draft adjustment (signed)",manualAdjustment]);
           if(currentRtoPreview&&!currentRtoPreview.error){
             details.push(["Draft RTO deduction",draftReturnFee],["Draft payout (MMK)",Math.round((payoutBeforeRto-draftReturnFee)*100)/100]);
           }else details.push(["Draft payout","Unavailable until return fees are verified"]);
         }
       }
       const report=settlementReport(source,label,merchantName,isSettled,details,scope==="payments");
       if(format==="Excel") await saveSettlementExcel(report);
       else printSettlement(report,format==="PDF");
     }catch(e:any){setError(e.message||"Report generation failed.");}
     finally{setExporting(false);}
   }
   return <div className="flex flex-wrap items-center gap-2 text-xs">
     {(["Print","Excel","PDF"] as const).map(format=><button type="button" key={format}
       className={button+" bg-sky-950 text-white"} disabled={disabled}
       title={format==="PDF"?"Choose Save as PDF in the print dialog":format+" · "+label}
       onClick={()=>void run(format)}>{format==="Print"?"Print Report":format==="Excel"?"Export Excel":"Save as PDF"}</button>)}
   </div>;
 }
 const scopes=[
   {id:"filtered",label:"Filtered unsettled",source:visibleRows},
   {id:"selected",label:"Selected parcels",source:chosen},
   {id:"settled",label:"Settled parcels",source:merchantSettledRows},
   {id:"both",label:"Settled and unsettled",source:rows}
 ];
 const reportChoice=scopes.find(item=>item.id===reportScope) || scopes[0];
 function actions(b:Row){
   const privileged=["FINANCE_ADMIN","FINANCE_MANAGER","ADMIN","SUPERADMIN"].includes(role);
   const map:Record<string,[string,string,boolean]>={
     DRAFT:["SUBMIT_REVIEW","Submit review",canCreate],
     UNDER_REVIEW:["SUBMIT_APPROVAL","Submit approval",privileged||role==="FINANCE_REVIEWER"],
     PENDING_APPROVAL:["APPROVE","Approve",privileged||role==="FINANCE_APPROVER"]
   };
   const action=map[b.status];if(!action)return null;
   return <button className={button} disabled={busy||!action[2]} onClick={()=>void mutate(()=>rpc("be_finance_transition_batch_v3",{p_batch_id:b.id,p_action:action[0],p_note:"Merchant settlement review"}),"Batch status updated.")}>{action[1]}</button>;
 }
 return <main className="flex min-h-[650px] min-w-0 flex-col overflow-hidden bg-[#06101e] text-slate-100 lg:h-[calc(100vh-92px)]">
  <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 bg-[#0a192f] px-3 py-3 md:px-5">
   <div className="flex items-center gap-3"><span className="flex h-9 w-9 items-center justify-center rounded-lg bg-amber-400 text-sm font-black text-[#06101e]">BE</span><div><p className="text-[10px] font-extrabold uppercase tracking-[.18em] text-amber-400">Finance Operations</p><h1 className="text-base font-extrabold">Merchant Settlement</h1></div></div>
   <div className="flex flex-wrap items-center gap-2 text-xs">
    <span className="hidden rounded-lg border border-slate-700 bg-[#06101e] px-3 py-2 lg:block">Outstanding: <strong className="text-amber-400">{money(data.wallet?.britium_owes)}</strong></span>
    <button className={button} disabled={loading||busy} onClick={()=>{void load();void loadRequests();}}><RefreshCw size={14} className="mr-1 inline"/>Refresh</button>
    <button className={button} disabled={loading||!visibleRows.length} onClick={()=>exportRows()}><Download size={14} className="mr-1 inline"/>Export unsettled ({visibleRows.length})</button>
    <button className={button} onClick={()=>setDrawer("history")}>Settled History</button>
    <button type="button" className={button} onClick={()=>setCloseEvidenceOpen(true)}>Financial Close Evidence</button>
   </div>
  </header>
  {closeEvidenceOpen&&<div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-3"><section role="dialog" aria-modal="true" aria-label="Financial close evidence" className="w-full max-w-5xl max-h-[90vh] overflow-y-auto rounded-xl border border-slate-700 bg-[#0a192f] p-4"><div className="mb-3 flex justify-end"><button type="button" className={button} onClick={()=>setCloseEvidenceOpen(false)}>Close evidence</button></div><FinancialCloseEvidencePanel screen="merchant-settlement" onOpenClosing={(month,stream)=>navigateCloseEvidence("/finance?tab=closing&closeMonth="+month+"&closeWorkstream="+stream)}/></section></div>}
  {activeTab==="parcels"&&<div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-slate-700 bg-[#0a192f] px-4 py-2 text-xs">
    <label>Parcel report <select aria-label="Parcel report scope" className="rounded-lg bg-white p-2 text-slate-900" value={reportScope} onChange={e=>setReportScope(e.target.value)}>
      {scopes.map(s=><option key={s.id} value={s.id}>{s.label} ({s.source.length})</option>)}
    </select></label>
    {reportButtons(reportChoice.id,reportChoice.source,reportChoice.label)}
    <span className="text-slate-300">For PDF, choose Save as PDF in the print dialog.</span>
  </div>}
  {error&&<p role="alert" className="mx-3 mt-2 rounded-lg border border-rose-700 bg-rose-950 px-3 py-2 text-sm text-rose-200">{error}</p>}
  {message&&<p role="status" className="mx-3 mt-2 rounded-lg border border-emerald-700 bg-emerald-950 px-3 py-2 text-sm text-emerald-200">{message}</p>}
  {loading&&<p role="status" className="px-4 py-2 text-sm">Loading live settlement records…</p>}
  <nav aria-label="Merchant settlement workflow" className="shrink-0 border-b border-slate-800 bg-[#0a192f] px-3 py-2">
   <div role="tablist" aria-label="Settlement process tabs" className="flex items-center gap-2 overflow-x-auto whitespace-nowrap pb-1" style={{scrollbarWidth:"thin"}}>
    {tabs.filter(tab=>(tab.id!=="inbox"&&tab.id!=="historical")||canUploadReceipt).map(tab=><button key={tab.id} type="button" role="tab" aria-selected={activeTab===tab.id} aria-controls={"settlement-"+tab.id} className={"shrink-0 rounded-lg px-3 py-2.5 text-xs font-extrabold transition "+(activeTab===tab.id?"bg-amber-400 text-[#06101e]":"bg-[#112240] text-slate-300 hover:bg-[#1d3557]")} onClick={()=>{setActiveTab(tab.id);setDrawer(null);setError("");setMobilePayout(false);}}>{tab.label}</button>)}
   </div>
  </nav>
  <div data-settlement-action-toolbar="true" className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-amber-400/20 bg-[#10213a] px-3 py-3">
    <div className="min-w-0 text-xs">
      <p className="font-extrabold text-amber-300">{activeTab==="parcels"?"01 · Prepare settlement draft":activeTab==="batches"?"02 · Review & approve settlement batches":activeTab==="payments"?"03 · Record verified merchant disbursement":activeTab==="adjustments"?"04 · Handle post-payment adjustments":activeTab==="historical"?"Historical reconciliation · review only":activeTab==="inbox"?"06 · Merchant messages":"05 · Review & export payment history"}</p>
      <p className="mt-1 text-slate-300">{activeTab==="parcels"?(canCreate?(!selected.length?"Select delivered, COD-reconciled parcels to enable draft creation.":selected.length+" selected · "+money(selectedPayable)+" before adjustments"):"Your finance role cannot create settlement batches."):activeTab==="batches"?(!batches.length?"No batches for this merchant. Create a draft in the first tab.":batches.length+" batch(es) · only authorized stages can advance."):activeTab==="payments"?(payableBatches.length?payableBatches.length+" approved / partially paid batch(es) with an outstanding balance.":"No approved batches with a positive outstanding balance for this merchant."):activeTab==="adjustments"?"Requests and approvals never transfer money automatically.":activeTab==="historical"?"Historical source claims, separated from live payment batches.":activeTab==="inbox"?"Review and reply to merchant questions about pending settlements.":"Confirmed transactions for the selected merchant."}</p>
    </div>
    <div className="flex max-w-full flex-wrap items-center gap-2" aria-label="Settlement workflow actions">
      {activeTab==="parcels"&&<>
        <button type="button" data-action="select-eligible" className={secondaryStageButton} disabled={!canCreate||busy||!selectableIds.length} onClick={toggleVisible}>{allVisibleSelected?"Deselect eligible":"Select eligible parcels"}</button>
        <button type="button" data-action="create-draft" className={primaryStageButton} disabled={!canDraft} onClick={()=>void createBatch()}>Create settlement draft ({selected.length})</button>
        <button type="button" className={secondaryStageButton} onClick={()=>setActiveTab("batches")}>Review batches</button>
      </>}
      {activeTab==="batches"&&<>
        <button type="button" className={secondaryStageButton} disabled={loading||busy} onClick={()=>void load()}>Refresh batches</button>
        <button type="button" className={secondaryStageButton} onClick={()=>setActiveTab("parcels")}>New settlement draft</button>
        <button type="button" className={primaryStageButton} onClick={()=>setActiveTab("payments")}>Open payment recorder</button>
      </>}
      {activeTab==="payments"&&<>
        <button type="button" data-action="record-payment" className={primaryStageButton} disabled={Boolean(paymentBlocker)} aria-describedby={paymentBlocker?"settlement-payment-status":undefined} onClick={()=>void recordPayment()}>Record confirmed payment · {money(paymentTotal)}</button>
        <button type="button" className={secondaryStageButton} onClick={()=>setActiveTab("batches")}>Back to approvals</button>
        <button type="button" className={secondaryStageButton} onClick={()=>setActiveTab("history")}>Payment history</button>
      </>}
      {activeTab==="adjustments"&&<>
        <button type="button" data-action="request-adjustment" className={primaryStageButton} disabled={!canSubmitAdjustment} onClick={()=>void requestPost()}>Submit adjustment request</button>
        <button type="button" className={secondaryStageButton} disabled={busy} onClick={()=>void loadRequests()}>Refresh requests</button>
        <button type="button" className={secondaryStageButton} disabled={!requests.length} onClick={exportAdjustments}>Export adjustment CSV</button>
      </>}
      {activeTab==="history"&&<>
        <button type="button" data-action="export-payment-history" className={primaryStageButton} disabled={loading||!payments.length} onClick={exportPayments}>Export payments CSV</button>
        <button type="button" className={secondaryStageButton} disabled={busy||loading} onClick={()=>void load()}>Refresh history</button>
        {reportButtons("payments",payments,"Payment history")}
      </>}
    </div>
  </div>
  {activeTab==="historical"&&canUploadReceipt&&<HistoricalMerchantReconciliation/>}
  {activeTab==="inbox"&&canUploadReceipt&&<EnterpriseMerchantFinanceInbox openWay={(code,way)=>void openInquiryParcel(code,way)}/>}
  {activeTab==="parcels"&&<section id="settlement-parcels" role="tabpanel" className="flex min-h-0 flex-1 flex-col overflow-hidden">
   <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-slate-800 bg-[#0a192f] px-3 py-3">
    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
     <label className="flex min-w-[240px] items-center gap-2 rounded-xl border-2 border-amber-400/70 bg-[#06101e] px-3 py-2 text-xs">
      <span className="shrink-0 rounded bg-amber-400 px-1.5 py-1 font-black text-[#06101e]">STEP 1</span>
      <select aria-label="Merchant filter" className="min-w-0 flex-1 bg-transparent text-sm font-bold text-white" value={merchant} onChange={e=>{setMerchant(e.target.value);setSelected([]);setTransfers(current=>current.map(transfer=>({...transfer,allocations:{}})));setStatusFilter("ALL_UNSETTLED");}}><option value="">All merchants</option>{merchants.map(m=><option key={m} value={m} className="bg-[#0a192f]">{merchantLabel(m)}</option>)}</select>
     </label>
     <div className="hidden max-w-[40vw] gap-1 overflow-x-auto xl:flex">{merchants.slice(0,12).map(m=><button key={m} className={"shrink-0 rounded-lg px-2.5 py-1.5 text-xs font-bold "+(merchant===m?"bg-amber-400 text-[#06101e]":"bg-[#112240] text-slate-300")} onClick={()=>{setMerchant(m);setSelected([]);setStatusFilter("ALL_UNSETTLED");}} title={merchantLabel(m)}><span className="block max-w-44 truncate">{merchantName(m)}</span><span className="block text-[10px] font-medium opacity-75">{m}</span></button>)}</div>
    </div>
    <div className="flex items-center gap-2 text-xs"><span className="rounded-lg bg-[#06101e] px-3 py-2">Unsettled: <strong>{merchantRows.length}</strong></span><button className="rounded-lg border border-sky-600/50 bg-sky-950/40 px-3 py-2 font-bold text-sky-300" onClick={()=>setDrawer("history")}>Settled ({merchantSettledRows.length})</button><button className="rounded-lg bg-emerald-500 px-3 py-2 font-extrabold text-[#06101e] lg:hidden" onClick={()=>setMobilePayout(v=>!v)}>{mobilePayout?"Back to Parcels":"Payout ("+selected.length+")"}</button></div>
   </div>
   {merchant&&(merchantRtoRows.length>0||rtoRows.length>0||currentRtoPreview?.error)&&<div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-rose-700/60 bg-rose-950/60 px-4 py-2 text-xs text-rose-200"><span className="font-bold">Monthly RTO return fees · {currentRtoPreview?.error?"Policy preview unavailable":money(pendingReturnFee)+" awaiting settlement"}</span><button className="rounded-lg border border-rose-500 px-3 py-1.5 font-bold" onClick={()=>setDrawer("rto")}>Review RTO allowance</button></div>}
   <div className="grid min-h-0 flex-1 grid-cols-1 overflow-hidden lg:grid-cols-12">
    <section className={(mobilePayout?"hidden ":"flex ")+"min-h-0 min-w-0 flex-col overflow-hidden border-r border-slate-800 bg-[#06101e] lg:col-span-7 lg:flex xl:col-span-8"}>
     <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-[#0a192f] px-3 py-2">
      <div className="flex gap-2"><button className="rounded-lg border border-amber-500/50 bg-amber-400/10 px-2.5 py-2 text-xs font-extrabold text-amber-300 disabled:opacity-40" disabled={!canCreate||busy||!selectableIds.length} onClick={toggleVisible}>{allVisibleSelected?"Deselect visible":"Select All Delivered"}</button><button className="rounded-lg border border-slate-700 px-2.5 py-2 text-xs" disabled={busy||!selected.length} onClick={()=>setSelected([])}>Clear</button></div>
      <div className="flex min-w-0 flex-wrap items-center gap-2">
       <div className="flex overflow-x-auto rounded-lg border border-slate-700 bg-[#112240] p-1">{([{id:"ALL_UNSETTLED",label:"All Unsettled"},{id:"READY",label:"Ready"},{id:"RTO",label:"RTO"},{id:"IN_TRANSIT",label:"Other"}] as const).map(t=><button key={t.id} onClick={()=>{setStatusFilter(t.id);setSelected([]);}} className={"shrink-0 rounded px-2 py-1 text-[11px] font-bold "+(statusFilter===t.id?"bg-amber-400 text-[#06101e]":"text-slate-300")}>{t.label}</button>)}</div>
       <input aria-label="Search settlements" className="w-36 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-900 sm:w-44" placeholder="Filter Way ID..." value={search} onChange={e=>{setSearch(e.target.value);setSelected([]);}}/>
       <label className="text-[10px] text-slate-400">Settlement / calculation from<input type="date" className="ml-1 rounded bg-white p-1.5 text-xs text-slate-900" value={from} onChange={e=>{setFrom(e.target.value);setSelected([]);}}/></label><label className="text-[10px] text-slate-400">To<input type="date" className="ml-1 rounded bg-white p-1.5 text-xs text-slate-900" value={to} onChange={e=>{setTo(e.target.value);setSelected([]);}}/></label>
      </div>
     </div>
     <div className="min-h-0 flex-1 overflow-auto">
      <table className="w-full min-w-[780px] border-collapse text-left text-xs">
       <thead className="sticky top-0 z-10 bg-amber-400 text-[10px] font-extrabold uppercase tracking-wide text-[#06101e]"><tr>{["Select","Way ID / date","Collection type","Delivery state","Expected COD","Britium Fee","Net Payable"].map(h=><th key={h} className="px-3 py-3">{h}</th>)}</tr></thead>
       <tbody className="divide-y divide-slate-200 bg-slate-50 text-slate-900">{visibleRows.slice(page*200,page*200+200).map((r:Row)=><tr key={r.parcel_id} className={selected.includes(r.parcel_id)?"bg-amber-100":"hover:bg-sky-50"}><td className="px-3 py-2"><input type="checkbox" aria-label={"Select "+r.delivery_way_id} checked={selected.includes(r.parcel_id)} disabled={!r.settlement_eligible||Number(r.merchant_final_settlement_amount)<=0||busy||!canCreate} onChange={()=>toggle(r)}/></td><td className="px-3 py-2 font-mono font-bold text-sky-950">{r.delivery_way_id}<div className="text-[10px] font-normal text-slate-500">{String(r.created_at||"").slice(0,10)}</div></td><td className="px-3 py-2 text-[10px]">{r.amount_entry_type}</td><td className="px-3 py-2"><span className={"rounded px-2 py-1 text-[10px] font-bold "+(r.settlement_eligible?"bg-emerald-100 text-emerald-800":isRto(r)?"bg-rose-100 text-rose-800":"bg-slate-200 text-slate-700")}>{r.status||r.settlement_state||"UNKNOWN"}</span>{r.validation_status!=="OK"&&<p className="mt-1 max-w-[160px] text-[10px] text-rose-700">{r.validation_message}</p>}</td><td className="px-3 py-2 text-right font-mono">{money(r.customer_total_collection)}</td><td className="px-3 py-2 text-right font-mono">{money(r.net_system_delivery_charge)}</td><td className={"px-3 py-2 text-right font-mono font-extrabold "+(Number(r.merchant_final_settlement_amount)<0?"text-rose-700":"text-emerald-800")}>{money(r.merchant_final_settlement_amount)}</td></tr>)}</tbody>
      </table>
      {!loading&&!visibleRows.length&&<p className="p-6 text-center text-sm text-slate-400">No unsettled parcels match this merchant and filter.</p>}
     </div>
     <div className="flex shrink-0 justify-between gap-2 border-t border-slate-800 bg-[#0a192f] px-4 py-2 text-[11px] text-slate-400"><button disabled={!page} onClick={()=>setPage(page-1)}>← Previous</button><button disabled={(page+1)*200>=visibleRows.length} onClick={()=>setPage(page+1)}>Next →</button><span>Page {page+1} · {Math.max(0,Math.min(visibleRows.length-page*200,200))} of {visibleRows.length} unsettled · {selected.length} selected · Settled items hidden</span><button className="font-semibold text-sky-400" onClick={()=>setDrawer("history")}>View settled parcels</button></div>
    </section>
    <section className={(mobilePayout?"flex ":"hidden ")+"min-h-0 min-w-0 flex-col overflow-hidden bg-[#0b1628] lg:col-span-5 lg:flex xl:col-span-4"}>
     <div className="shrink-0 border-b border-slate-800 bg-[#0a192f] px-4 py-3"><p className="text-[10px] font-bold uppercase tracking-wider text-amber-400">STEP 2 · Cashier Payout Sheet</p><h2 className="mt-1 truncate text-sm font-extrabold">{merchant?merchantLabel(merchant):"Select a merchant"} — Settlement builder</h2></div>
     <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
      <div className="space-y-3 rounded-xl border border-slate-800 bg-[#06101e] p-3 text-xs">
       <div className="flex justify-between gap-2"><span className="text-slate-400">Selected parcels to settle</span><strong>{chosen.length} parcels</strong></div>
       <div className="flex justify-between gap-2"><span className="text-slate-400">Finance received COD</span><strong>{money(chosen.reduce((a,r)=>a+Number(r.cod_received||0),0))}</strong></div>
       <div className="flex justify-between gap-2"><span className="text-slate-400">Britium entitlement</span><strong className="text-sky-400">{money(chosen.reduce((a,r)=>a+Number(r.net_system_delivery_charge||0),0))}</strong></div>
       <div className="border-t border-slate-800 pt-2"><p className="text-xs font-semibold text-rose-300">Optional reviewed deduction or credit</p><div className="mt-2 grid grid-cols-2 gap-2"><select aria-label="Adjustment purpose" className={field+" col-span-2 w-full text-xs"} value={adjustment.type} onChange={e=>setAdjustment({...adjustment,type:e.target.value})}>{["NONE","REFUND","PROMOTION","GOODWILL","OTHER"].map(v=><option key={v} value={v}>{v==="NONE"?"No adjustment":v}</option>)}</select><select aria-label="Adjustment direction" className={field+" w-full text-xs"} disabled={adjustment.type==="NONE"} value={adjustment.direction} onChange={e=>setAdjustment({...adjustment,direction:e.target.value})}><option value="CREDIT">Credit (+)</option><option value="DEDUCTION">Deduction (-)</option></select><input aria-label="Adjustment amount" type="number" min="0" step=".01" className="w-full rounded-lg bg-white px-3 py-2 text-xs text-slate-900" disabled={adjustment.type==="NONE"} placeholder="Amount MMK" value={adjustment.amount} onChange={e=>setAdjustment({...adjustment,amount:e.target.value})}/></div><textarea aria-label="Adjustment reason" maxLength={1000} rows={2} className="mt-2 w-full rounded-lg bg-white px-3 py-2 text-xs text-slate-900" disabled={adjustment.type==="NONE"} placeholder="Document the reason and approval reference" value={adjustment.reason} onChange={e=>setAdjustment({...adjustment,reason:e.target.value})}/><button className="text-xs font-bold text-rose-300 underline" onClick={()=>setDrawer("rto")}>Inspect RTO / returns</button></div>
       {merchant&&<div className="flex justify-between gap-2"><span className="text-slate-400">Monthly RTO return fee</span><strong>{!currentRtoPreview?"Checking…":currentRtoPreview.error?"Preview unavailable":money(draftReturnFee)}</strong></div>}
       {pendingReturnFee>draftReturnFee&&<p className="text-slate-400">{money(pendingReturnFee-draftReturnFee)} in return fees will remain available for a later settlement.</p>}
       <div className="flex items-center justify-between gap-2 border-t border-slate-700 pt-3"><span className="font-extrabold uppercase text-amber-400">Net Merchant Payout</span><strong className="text-lg text-emerald-400">{money(payoutBeforeRto-draftReturnFee)}</strong></div>
      </div>
      <div className="space-y-2 rounded-xl border border-slate-800 bg-[#0a192f] p-3 text-xs"><p className="font-extrabold uppercase text-sky-400">Disbursement details · after approval only</p><p className="text-slate-300">Create a draft now, then send it through independent review and approval. Record the bank or wallet transaction only after an actual transfer.</p><button className="font-semibold text-sky-400 underline" onClick={()=>setActiveTab("payments")}>Open confirmed payment recorder</button></div>
     </div>
     <div className="shrink-0 space-y-2 border-t border-slate-800 bg-[#0a192f] p-3"><button className="w-full rounded-xl bg-emerald-500 px-3 py-3 text-sm font-extrabold text-[#06101e] disabled:opacity-40" disabled={!canDraft} onClick={()=>void createBatch()}>Create draft batch · {selected.length} parcels</button><p className="text-[10px] text-slate-400">Approval and confirmed payment recording are separate actions. No automatic funds transfer.</p></div>
    </section>
   </div>
  </section>}
  <div className="min-h-0 flex-1 overflow-y-auto p-3 md:p-5">
  {activeTab==="batches"&&<section id="settlement-batches" role="tabpanel" className="rounded-2xl border border-slate-700 bg-[#0a192f] p-4 md:p-5"><h2 className="text-xl font-bold">Batches and approval</h2><p className="mt-2 text-xs text-slate-300">Use the Action column to submit, review or approve individual batches. Buttons are disabled when your role lacks permission.</p>{!batches.length&&<p className="mt-3 rounded-lg border border-slate-700 p-4 text-sm">No batches yet. Select eligible parcels in Merchant settlement and create a draft.</p>}<div className="mt-4 overflow-auto"><table className="w-full min-w-[750px] text-left text-sm"><thead><tr>{["Batch / merchant","Status","Payable","Paid","Outstanding","Action"].map(h=><th className="p-3" key={h}>{h}</th>)}</tr></thead><tbody>{batches.map((b:Row)=><tr key={b.id} className="border-t border-slate-700"><td className="p-3">{b.batch_number}<br/>{merchantLabel(b.merchant_id)}</td><td className="p-3">{b.status}</td><td className="p-3">{money(b.batch_net_payable)}{Number(b.rto_return_fee_deduction)>0&&<p className="text-xs text-slate-400">RTO return fee: {money(b.rto_return_fee_deduction)}</p>}</td><td className="p-3">{money(b.paid_amount)}</td><td className="p-3">{money(b.outstanding_amount)}</td><td className="p-3">{actions(b)} <button type="button" className={button} onClick={()=>window.print()}><FileText size={14} className="mr-1 inline"/>Print</button>{!actions(b)&&<span className="ml-2 text-xs text-slate-400">{["APPROVED","PARTIALLY_PAID","PAID"].includes(b.status)?"Use Payment tab": "No permitted transition"}</span>}</td></tr>)}</tbody></table></div></section>}
  {activeTab==="payments"&&<section id="settlement-payments" role="tabpanel" className="rounded-2xl border border-slate-700 bg-[#0a192f] p-4 md:p-5">
   <h2 className="text-xl font-bold">Record confirmed payment</h2>
   <p className="mt-2 text-sm text-slate-300">For each completed transfer, enter the batch amounts, reference and receipt. Use Add transfer for each additional transaction.</p>
   {transfers.map((transfer,index)=><fieldset key={transfer.id} disabled={busy||!!uploading} className="mt-4 space-y-3 rounded-xl border border-slate-700 p-3">
    <legend className="px-2 font-bold">Transfer {index+1}</legend>
    {transfers.length>1&&<button type="button" className={button} onClick={()=>setTransfers(current=>current.filter(item=>item.id!==transfer.id))}>Remove transfer {index+1}</button>}
    <div className="grid gap-3 sm:grid-cols-2">{payableBatches.map((b:Row)=><label key={b.id} className="rounded-xl border border-slate-700 p-3">
      {b.batch_number} · {merchantLabel(b.merchant_id)} · outstanding {money(b.outstanding_amount)}
      <input type="number" min="0" step="0.01" max={b.outstanding_amount} className={field+" mt-2 w-full"} aria-label={"Payment amount "+b.batch_number} value={transfer.allocations[b.id]||""} onChange={e=>updateTransfer(transfer.id,{allocations:{...transfer.allocations,[b.id]:e.target.value}})}/>
    </label>)}</div>
    <div className="grid gap-3 md:grid-cols-2">
     <label>Payment method<select className={field+" mt-1 w-full"} value={transfer.method} onChange={e=>updateTransfer(transfer.id,{method:e.target.value})}>
       {MERCHANT_PAYMENT_METHODS.map(method=><option key={method} value={method}>{method==="KBZ_PAY"?"KBZ Pay":method}</option>)}
     </select></label>
     <label>Transfer / receipt reference<input className={field+" mt-1 w-full"} value={transfer.reference} onChange={e=>updateTransfer(transfer.id,{reference:e.target.value})}/></label>
     <label>Beneficiary bank / wallet / cheque account<input className={field+" mt-1 w-full"} value={transfer.account} onChange={e=>updateTransfer(transfer.id,{account:e.target.value})}/></label>
     <label>Receipt / evidence URL (HTTPS)<input type="url" className={field+" mt-1 w-full"} value={transfer.evidence} onChange={e=>updateTransfer(transfer.id,{evidence:e.target.value,receiptName:""})}/></label>
    </div>
    <label className="inline-flex">
     <input aria-label={transfer.receiptName?"Replace receipt":"Upload receipt"} type="file" accept="image/jpeg,image/png,application/pdf" className="peer sr-only" disabled={receiptPickerDisabled} onChange={event=>uploadReceipt(event,transfer.id)}/>
     <span className={button+" cursor-pointer peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-sky-300 peer-disabled:cursor-not-allowed peer-disabled:opacity-40"}>
      {uploading===transfer.id?"Uploading receipt…":transfer.receiptName?"Replace receipt":"Upload receipt"}
     </span>
    </label>
    <p className="text-sm text-slate-300">JPG, PNG or PDF up to 10 MB per transfer.</p>
    <div role="status" className="break-words text-sm text-emerald-200">
     {transfer.receiptName&&<>Receipt attached · {transfer.receiptName} · <SettlementReceiptLink key={transfer.evidence} url={transfer.evidence} label="Preview receipt"/></>}
    </div>
   </fieldset>)}
   <div className="mt-4 flex flex-wrap gap-2">
    <button type="button" className={button} disabled={busy||!!uploading||transfers.length>=MAX_MERCHANT_TRANSFERS} onClick={()=>setTransfers(current=>[...current,newMerchantTransfer(String(nextTransferId.current++))])}>Add transfer</button>
    <button type="button" className={primaryStageButton} disabled={Boolean(paymentBlocker)} aria-describedby={paymentBlocker?"settlement-payment-status":undefined} onClick={()=>void recordPayment()}>Record {money(paymentTotal)} · {transfers.length} {transfers.length===1?"transfer":"transfers"} · {paymentDraft.batchCount} {paymentDraft.batchCount===1?"batch":"batches"}</button>
   </div>
   <p id="settlement-payment-status" role="status" className="mt-2 text-sm text-amber-200">{paymentBlocker}</p>
  </section>}
  {activeTab==="adjustments"&&<section id="settlement-adjustments" role="tabpanel" className="rounded-2xl border border-slate-700 bg-[#0a192f] p-4 md:p-5">
    <h2 className="text-xl font-bold">After-payment refund and promotion requests</h2>
    <p className="mt-2 text-sm text-slate-300">Requests and independent approvals only. No automatic funds transfer or alteration to historical COD.</p><p className="mt-2 text-sm text-amber-300">Approved requests remain unpaid until a separately verified external payment is confirmed. Do not treat approval as a disbursement.</p>
    <div className="mt-3 grid gap-3 md:grid-cols-3">
      <label>Paid settlement<select className={field+" mt-1 w-full"} value={post.batch} onChange={e=>setPost({...post,batch:e.target.value})}><option value="">Choose paid batch</option>{batches.filter((b:Row)=>b.status==="PAID").map((b:Row)=><option key={b.id} value={b.id}>{b.batch_number} / {merchantLabel(b.merchant_id)}</option>)}</select></label>
      <label>Purpose<select className={field+" mt-1 w-full"} value={post.type} onChange={e=>setPost({...post,type:e.target.value})}>{["REFUND","PROMOTION","GOODWILL","OTHER"].map(t=><option key={t}>{t}</option>)}</select></label>
      <label>Direction<select className={field+" mt-1 w-full"} value={post.direction} onChange={e=>setPost({...post,direction:e.target.value})}><option value="CREDIT">Credit merchant</option><option value="DEDUCTION">Merchant deduction</option></select></label>
      <label>Amount (MMK)<input className={field+" mt-1 w-full"} type="number" min="0.01" step="0.01" value={post.amount} onChange={e=>setPost({...post,amount:e.target.value})}/></label>
      <label>Evidence URL (HTTPS)<input className={field+" mt-1 w-full"} type="url" value={post.evidence} onChange={e=>setPost({...post,evidence:e.target.value})} placeholder="https://..."/></label><label className="md:col-span-2">Manual reason<textarea className={field+" mt-1 w-full"} maxLength={1000} rows={2} value={post.reason} onChange={e=>setPost({...post,reason:e.target.value})}/></label>
    </div>
    <button className={button+" mt-3"} disabled={!canSubmitAdjustment} onClick={()=>void requestPost()}>Submit adjustment request (no payment)</button>
    <p className="mt-4 text-sm text-amber-300">This adjustment register is not a refund disbursement ledger. A PAID status alone does not verify the bank reference or receipt; reconcile against external payment records before closing the case.</p><div className="mt-5 flex items-center gap-3"><h3 className="font-bold">Review queue</h3><button className={button} onClick={()=>void loadRequests()}>Refresh requests</button><button className={button} disabled={!requests.length} onClick={exportAdjustments}>Export adjustment register CSV</button></div>
    <div className="mt-3 space-y-2">{requests.map((a:Row)=><div className="rounded-xl border border-slate-700 p-3" key={a.id}><p>{a.batch_number} · {merchantLabel(a.merchant_id)} · {a.adjustment_type} · {money(Math.abs(Number(a.difference||0)))} · {a.status}</p><p className="text-sm text-slate-300">Reason: {a.reason}</p>{a.supporting_document_url&&<p className="mt-1 text-sm"><SettlementReceiptLink url={a.supporting_document_url} label="View adjustment evidence"/></p>}<p className="text-xs text-slate-400">Requested: {a.requested_by||"Unknown"} · Reviewed: {a.approved_by||"Pending"} · {a.created_at?new Date(a.created_at).toLocaleString():""}</p>{a.status==="APPROVED_UNPAID"&&<p className="text-amber-300 text-sm">Approved; payment not yet confirmed.</p>}{a.status==="PAID"&&<p className="text-sky-300 text-sm">Marked paid in Finance. Payment reference and supporting receipt must be reconciled separately; they are not included in this adjustment register.</p>}{a.status==="REJECTED"&&<p className="text-slate-400 text-sm">Rejected; no payment is authorized.</p>}{a.status==="PENDING_APPROVAL"&&canReviewPost&&<button className={button+" mt-2"} onClick={()=>setReview({...review,id:a.id})}>Review this request</button>}</div>)}</div>
    {review.id&&<div className="mt-3 flex flex-wrap gap-3"><select className={field} value={review.action} onChange={e=>setReview({...review,action:e.target.value})}><option value="APPROVE">Approve (unpaid)</option><option value="REJECT">Reject</option></select><input className={field} placeholder="Review note (required)" maxLength={1000} value={review.note} onChange={e=>setReview({...review,note:e.target.value})}/><button className={button} disabled={busy||!canReviewPost||review.note.trim().length<8} onClick={()=>void reviewPost()}>Record independent review</button></div>}
  </section>}
  {activeTab==="history"&&<section id="settlement-history" role="tabpanel" className="rounded-2xl border border-slate-700 bg-[#0a192f] p-4 md:p-5"><h2 className="text-xl font-bold">Payment history</h2><div>Payment date <input className={field} type="date" value={from} onChange={e=>setFrom(e.target.value)}/> to <input className={field} type="date" value={to} onChange={e=>setTo(e.target.value)}/></div><div className="mt-4 overflow-auto"><table className="w-full min-w-[900px] text-left text-sm"><thead><tr>{["Date","Batch / merchant","Amount","Method","Reference","Account","Evidence","Entered / confirmed by","Status"].map(h=><th key={h} className="p-3">{h}</th>)}</tr></thead><tbody>{payments.map((p:Row)=><tr key={p.id} className="border-t border-slate-700"><td className="p-3">{new Date(p.confirmed_at||p.created_at).toLocaleString()}</td><td className="p-3">{p.batch_number}<br/>{merchantLabel(p.merchant_id)}</td><td className="p-3">{money(p.amount)}</td><td className="p-3">{p.payment_method}</td><td className="p-3">{p.payment_group_reference||p.payment_reference}</td><td className="p-3">{p.bank_account||"—"}</td><td className="p-3">{<SettlementReceiptLink url={p.evidence_url||""}/>}</td><td className="p-3">{p.entered_by}<br/>{p.confirmed_by}</td><td className="p-3">{p.status}</td></tr>)}</tbody></table>{!payments.length&&<p className="p-5">No recorded payments.</p>}</div></section>}

  </div>
  {drawer&&<div className="fixed inset-0 z-50 flex justify-end bg-black/70" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget)setDrawer(null);}}><aside role="dialog" aria-modal="true" aria-label={drawer==="rto"?"Return parcel inspection":drawer==="history"?"Settled history":"Adjustment requests"} className={`flex h-full w-full ${drawer==="rto"?"max-w-4xl":"max-w-xl"} flex-col border-l border-slate-700 bg-[#0a192f] text-white shadow-2xl`}><div className="flex shrink-0 items-center justify-between border-b border-slate-700 p-4"><h2 className="font-extrabold">{drawer==="rto"?"RTO Inspector & Fee Review":drawer==="history"?"Settled Parcels & Payment History":"Refund & Promotion Adjustments"}</h2><button aria-label="Close drawer" className={button} onClick={()=>setDrawer(null)}>Close</button></div><div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4 text-sm">
   {drawer==="rto"&&<>
     <MerchantReturnQueue readOnly merchant={merchant} />
     <p className="rounded-lg border border-rose-700 bg-rose-950/40 p-3 text-rose-200">From 27 November 2026, each merchant’s return-fee allowance is 5% of their monthly Britium-managed ways, rounded down to a whole parcel. The earliest eligible RTOs use the allowance first. Excess Britium-managed returns incur the one-way tariff after month-end. Third-party return fees are mandatory and follow the provider settlement process.</p>
     {!currentRtoPreview&&<p>Loading the monthly allowance…</p>}
     {currentRtoPreview?.error&&<p role="alert">Unable to load RTO allowance. {currentRtoPreview.error}</p>}
     {rtoRows.map(row=><div key={row.delivery_way_id} className="rounded-xl border border-slate-700 p-3">
       <div className="flex flex-wrap justify-between gap-2"><strong className="text-rose-300">{row.delivery_way_id}</strong><span>{rtoStatus[row.fee_status]}</span></div>
       <p className="mt-1 text-slate-300">{row.policy_month.slice(0,7)}{row.rto_position!==null&&` · ${row.monthly_ways} Britium-managed ways · ${row.waiver_limit} waived returns allowed · RTO #${row.rto_position}`}</p>
       {row.return_fee!==null&&<p className="mt-1">Return fee: {money(row.return_fee)}{row.batch_number&&` · ${row.batch_number}`}</p>}
     </div>)}
     {merchantRtoRows.filter(row=>!rtoRows.some(rto=>rto.delivery_way_id===String(row.delivery_way_id).trim().toUpperCase())).map((row:Row)=><div key={row.parcel_id} className="rounded-xl border border-slate-700 p-3"><strong className="text-rose-300">{row.delivery_way_id}</strong><p className="mt-1 text-slate-300">{row.status} · Review the recorded return date and service type.</p></div>)}
     {currentRtoPreview&&!currentRtoPreview.error&&!rtoRows.length&&!merchantRtoRows.length&&<p>No RTO items found for this merchant.</p>}
   </>}
   {drawer==="history"&&<><h3 className="font-bold text-amber-400">Settled ways · {merchant?merchantLabel(merchant):"All merchants"}</h3><button className={button} disabled={loading||!merchantSettledRows.length} onClick={()=>exportRows(merchantSettledRows)}>Export settled CSV ({merchantSettledRows.length})</button>{reportButtons("settled",merchantSettledRows,"Settled parcels")}{merchantSettledRows.map((r:Row)=><div key={r.parcel_id} className="flex justify-between gap-3 border-b border-slate-700 py-2"><span>{r.delivery_way_id}</span><strong>{money(r.merchant_final_settlement_amount)}</strong></div>)}{!merchantSettledRows.length&&<p>No settled parcel rows returned in this snapshot.</p>}<h3 className="pt-4 font-bold text-amber-400">Confirmed payment records</h3>{payments.slice(0,100).map((p:Row)=><div key={p.id} className="rounded-lg border border-slate-700 p-3"><p className="font-semibold">{p.batch_number} · {money(p.amount)}</p><p className="text-xs text-slate-400">{p.payment_method} · {p.payment_group_reference||p.payment_reference}</p><SettlementReceiptLink url={p.evidence_url||""}/></div>)}</>}
   {drawer==="adjustments"&&<><p>Use the Adjustments tab to submit and review requests with the existing approval functions.</p><button className={button} onClick={()=>{setDrawer(null);setActiveTab("adjustments");}}>Open adjustment workflow</button></>}
  </div></aside></div>}
 </main>;
}
