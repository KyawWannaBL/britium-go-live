import {completeReport} from "@/lib/completeReport";
import React,{useEffect,useState} from 'react';
import {codPaymentTypeLabel} from '@/lib/paymentAllocations';
import {supabase} from '@/integrations/supabase/client';
import {exportFinanceExcel,printFinancePdf,type FinanceReport} from '@/lib/financeReportExports';
const money=(value:unknown)=>Number(value||0).toLocaleString('en-US',{maximumFractionDigits:2});
const collectionDisplay=(row:any,key:string)=>{const monetary=['total_collected','cash_collected','digital_collected','unclassified_collected','confirmed_total','pending_total'].includes(key);if(monetary&&Number(row?.unknown_count||0)>0&&Number(row?.total_collected||0)===0)return 'Not recorded';if(monetary&&(row?.[key]===null||row?.[key]===undefined))return 'Not recorded';return money(row?.[key]);};
const field:React.CSSProperties={minHeight:40,padding:8,color:'#eef8ff',background:'#061524',border:'1px solid #35516a',borderRadius:6};
export default function FinanceCollectionTotals({refreshKey=0,archiveAvailable=true}:{refreshKey?:number;archiveAvailable?:boolean}){
 const [from,setFrom]=useState('2026-11-01'),[to,setTo]=useState(''),[group,setGroup]=useState('PERSON');
 const [rows,setRows]=useState<any[]>([]),[error,setError]=useState(''),[loading,setLoading]=useState(false);
 const [ground,setGround]=useState<any>(null),[groundError,setGroundError]=useState('');
 const [reviewQueue,setReviewQueue]=useState<any[]>([]),[reviewError,setReviewError]=useState('');
 const [exportError,setExportError]=useState('');
 useEffect(()=>{if(!archiveAvailable){setReviewQueue([]);setReviewError("Historical production source was deliberately not copied to UAT.");return;}let active=true;(async()=>{try{
 const data=await completeReport(supabase,"be_report_ground_page_v2",{p_from:"2026-10-20",p_to:"2026-10-22"},r=>JSON.stringify([r.source_sheet,r.source_row,r.sheet_date,r.delivery_way_id]),()=>active);
 if(active){setReviewQueue(Array.isArray(data.rows)?data.rows:[]);setReviewError('');}
 }catch(e:any){if(active)setReviewError(e?.message||'Review queue unavailable');}})();return()=>{active=false;};},[refreshKey,archiveAvailable]);

 useEffect(()=>{if(!archiveAvailable){setGround(null);setGroundError("Historical production source was deliberately not copied to UAT.");return;}let active=true;(async()=>{try{const {data,error}=await (supabase as any).rpc('be_finance_ground_reported_totals_v1',{p_from:'2026-10-20',p_to:'2026-10-22'});if(error||!data?.ok)throw new Error(error?.message||data?.error||'Unavailable');if(active)setGround(data);}catch(e:any){if(active)setGroundError(e.message);}})();return()=>{active=false};},[refreshKey,archiveAvailable]);
 useEffect(()=>{let active=true;if(from&&to&&from>to){setLoading(false);setError('Start date must be on or before end date.');setRows([]);return;}
 setLoading(true);setRows([]);setError('');
 (async()=>{try{const {data,error}=await (supabase as any).rpc('be_finance_collection_totals_v215',{p_from:from||null,p_to:to||null,p_group:group});if(error||!data?.ok)throw new Error(error?.message||data?.message||data?.error||'Unable to load collection totals.');if(active)setRows(Array.isArray(data.rows)?data.rows:[]);}catch(e:any){if(active)setError(e.message);}finally{if(active)setLoading(false);}})();return()=>{active=false;};
 },[from,to,group,refreshKey]);
 const dailyPosted=(ground?.days||[]).map((d:any)=>{
   const dayRows=rows.filter(r=>String(r.service_date||'')===String(d.service_date));
   return {date:d.service_date,ways:Number(d.ways||0),reported:Number(d.reported_final_cod||0),posted:dayRows.reduce((s:number,r:any)=>s+Number(r.total_collected||0),0),unknown:dayRows.reduce((s:number,r:any)=>s+Number(r.unknown_count||0),0),matched:dayRows.reduce((s:number,r:any)=>s+Number(r.waybill_count||0),0)};
 });
 const columns=[['service_date','Service date'],[group==='VAN'?'vehicle_name':'collector_name',group==='VAN'?'Van':'Delivery person'],['waybill_count','Ways'],['unknown_count','Unknown collection ways'],['total_collected','Total (MMK)'],['cash_collected','Cash'],['digital_collected','Other methods'],['unclassified_collected','Unclassified'],['confirmed_total','Confirmed'],['pending_total','Pending']];
 const collectionReport:FinanceReport={
  title:"Historical Finance Collection Totals — "+(group==="VAN"?"By Van":"By Delivery Person"),
  fileStem:"Britium_Historical_Finance_Collections_"+(group==="VAN"?"Van":"Delivery_Person")+"_"+(from||"all")+"_to_"+(to||"latest"),
  generatedAt:new Date(),
  filters:{"Service date from":from||"All","Service date to":to||"All","Group by":group==="VAN"?"Van":"Delivery person"},
  note:"Historical reconciliation only. Ground reports are unverified and are not confirmed cash receipts or settlement approvals. 'Not recorded' is missing evidence, not zero COD. Rows reflect the selected date range and grouping.",
  columns:[...columns.map(([key,label])=>({key,label,kind:(["waybill_count","unknown_count","total_collected","cash_collected","digital_collected","unclassified_collected","confirmed_total","pending_total"].includes(key)?"number":"text") as "number"|"text"})),{key:"by_method",label:"Method breakdown",kind:"text"}],
  rows:rows.map((row:any)=>Object.fromEntries([...columns.map(([key])=>[key,key==="service_date"?(row[key]||"Service date missing — reconcile"):key.endsWith("_name")?`${row[key]||"Unassigned"} (${row[group==="VAN"?"vehicle_code":"collector_code"]||"—"})`:((row[key]===null||row[key]===undefined||Number(row.unknown_count||0)>0&&Number(row.total_collected||0)===0&&["total_collected","cash_collected","digital_collected","unclassified_collected","confirmed_total","pending_total"].includes(key))?"Not recorded":row[key])]),["by_method",Object.entries(row.by_method||{}).filter(([,amount])=>Number(amount)>0).map(([method,amount])=>`${codPaymentTypeLabel(method)} ${money(amount)} MMK`).join(" + ")||"—"]]))
 };
 async function downloadCollectionExcel(){try{setExportError("");await exportFinanceExcel(collectionReport);}catch(e:any){setExportError(e?.message||"Excel export unavailable.");}}
 function printCollectionPdf(){try{setExportError("");printFinancePdf(collectionReport);}catch(e:any){setExportError(e?.message||"PDF preview unavailable.");}}

 return <section style={{padding:16,border:'1px solid #35516a',borderRadius:12,background:'#0b2236',width:'100%',maxWidth:'100%',minWidth:0,boxSizing:'border-box',overflow:'hidden'}}>
 <h3 style={{marginTop:0}}>Delivery collection totals</h3><p style={{color:'#ffca79',fontSize:12}}>Attention: Historical records without delivery timestamps cannot be assigned to a service date automatically. Do not interpret undated rows as zero or settled; reconcile each Way ID against dispatch, delivery proof and payment evidence.</p><p style={{color:'#ffca79',fontSize:12}}>Expected COD is separate from collected COD. “Not recorded” means collection evidence or allocation is missing, not zero COD. A displayed 0 is not proof of a completed cash handover. Ground-reported schedules are unverified.</p>
 <details><summary style={{cursor:'pointer',padding:12}}>Historical reconciliation evidence · before the November opening</summary><p>Preserved historical reports and unresolved claims. These are separate from current production collections and do not establish payment or settlement.</p>
 <div style={{marginBottom:16,padding:12,border:'1px solid #42617d',borderRadius:8,background:'#0d2a42'}}>
 <h4 style={{margin:'0 0 6px'}}>Ground-reported collections | 20–22 October 2026</h4>
 <p style={{color:'#ffca79',margin:'4px 0 10px'}}>Reported from ground spreadsheets. NOT verified cash receipts, NOT confirmed Finance collections and NOT settled. Do not add third-party schedules to collected totals.</p>
 {groundError&&<p role="alert">Ground reconciliation not available: {groundError}</p>}
 {ground?.days?.length>0&&<div style={{overflowX:'auto'}}><table style={{width:'100%',borderCollapse:'collapse'}}><thead><tr>{['Date','Ways','Reported final COD','Reported cash','Reported KPay','Missing COD','Split mismatches'].map(h=><th key={h} style={{textAlign:'left',padding:6,borderBottom:'1px solid #42617d'}}>{h}</th>)}</tr></thead><tbody>{ground.days.map((d:any)=><tr key={d.service_date}>{[d.service_date,d.ways,money(d.reported_final_cod),money(d.reported_cash),money(d.reported_kpay),d.missing_final_cod,d.payment_split_mismatches].map((v:any,i:number)=><td key={i} style={{padding:6}}>{v}</td>)}</tr>)}</tbody></table></div>}
 {ground?.third_party_schedules?.length>0&&<p style={{margin:'8px 0 0',fontSize:12,color:'#c4d5e1'}}>Third-party outbound schedules: {ground.third_party_schedules.map((x:any)=>`${x.sheet_date}: ${x.schedule_way_rows} scheduled ways / ${money(x.scheduled_final_cod_mmk)} MMK (unverified)`).join(' | ')}</p>}
 </div>

 <div style={{marginBottom:16,padding:12,border:'1px solid #42617d',borderRadius:8}}>
 <h4 style={{margin:'0 0 6px'}}>Reconciliation gap — ground reports versus recorded Finance collection</h4>
 <p style={{color:'#ffca79',fontSize:12,marginTop:4}}>Difference is an investigation amount, not money confirmed received or owed. Counts and amounts come from different datasets and are not parcel-matched.</p>
 <div style={{overflowX:'auto'}}><table style={{width:'100%',fontSize:12,borderCollapse:'collapse'}}>
 <thead><tr>{['Service date','Ground-report ways','Finance dated ways','Ground-reported COD','Finance recorded collected','Unreconciled comparison gap','Unknown Finance ways'].map(h=><th key={h} style={{padding:7,textAlign:'left',borderBottom:'1px solid #42617d'}}>{h}</th>)}</tr></thead>
 <tbody>{dailyPosted.map((d:any)=><tr key={d.date}><td style={{padding:7}}>{d.date}</td><td>{d.ways}</td><td>{d.matched}</td><td>{money(d.reported)}</td><td>{money(d.posted)}</td><td style={{color:'#ffca79'}}>{money(d.reported-d.posted)}</td><td>{d.unknown}</td></tr>)}</tbody>
 </table></div>
 </div>

 <div style={{padding:12,marginBottom:16,border:'1px solid #42617d',borderRadius:8}}>
 <h4>Parcel-level Finance reconciliation queue · 20–22 October 2026 · read-only</h4>
 <p style={{color:'#ffca79',fontSize:12}}>Ground figures are not confirmed receipts. No entries here authorize settlement.</p>
 {reviewError&&<p role="alert">{reviewError}</p>}
 {!reviewError&&<><p>Reported parcel rows: {reviewQueue.length} · Way ID not matched: {reviewQueue.filter(r=>r.review_state==='WAY_ID_NOT_MATCHED').length} · Missing COD: {reviewQueue.filter(r=>r.review_state==='MISSING_COD').length} · Payment split mismatch: {reviewQueue.filter(r=>r.review_state==='SPLIT_MISMATCH').length} · On review hold: {reviewQueue.filter(r=>r.review_state==='REVIEW_HOLD').length}</p><p style={{fontSize:12,color:'#ffca79'}}>These counts indicate the first detected issue per record. A row may have additional issues. Finance must verify receipts before posting any amounts.</p><div style={{maxHeight:340,overflow:'auto'}}>
 <table style={{width:'100%',minWidth:850,fontSize:12}}><thead><tr>{['Date','Way ID','COD reported','Cash','KPay','COD recorded','Finance status','Review status'].map(h=><th key={h} style={{textAlign:'left',padding:6}}>{h}</th>)}</tr></thead>
 <tbody>{reviewQueue.map((r:any,i:number)=><tr key={i}><td>{r.sheet_date||'-'}</td><td>{r.delivery_way_id||'-'}</td><td>{r.reported_final_cod==null?'Missing':money(r.reported_final_cod)}</td><td>{r.reported_cash==null?'-':money(r.reported_cash)}</td><td>{r.reported_kpay==null?'-':money(r.reported_kpay)}</td><td>{r.ledger_recorded_cod==null?'Not recorded':money(r.ledger_recorded_cod)}</td><td>{r.ledger_settlement_status||'Not linked'}</td><td style={{color:r.review_state==='PENDING_FINANCE_VERIFICATION'?'#ffca79':'#f87171'}}>{r.review_state||'Pending review'}</td></tr>)}</tbody></table>
 </div></>}
 </div>
 </details>
 <div data-collection-report-export-actions="true" style={{display:"flex",flexDirection:"column",alignItems:"flex-start",gap:10,width:"100%",maxWidth:"100%",minWidth:0,margin:"12px 0"}}>
  <strong style={{fontSize:13}}>Historical collection report · {rows.length} grouped rows · {rows.reduce((s,r)=>s+Number(r.waybill_count||0),0)} Ways</strong>
  <div style={{display:"flex",gap:8,flexWrap:"wrap",alignItems:"center",width:"100%",maxWidth:"100%"}}>
    <button type="button" disabled={loading||!!error||!rows.length} onClick={()=>void downloadCollectionExcel()} style={{padding:"10px 14px",borderRadius:8,background:"#f6b84b",color:"#061524",border:0,fontWeight:900,opacity:!rows.length?0.5:1}}>Export Excel (.xlsx)</button>
    <button type="button" disabled={loading||!!error||!rows.length} onClick={printCollectionPdf} style={{padding:"10px 14px",borderRadius:8,background:"#38bdf8",color:"#061524",border:0,fontWeight:900,opacity:!rows.length?0.5:1}}>PDF / Print report</button>
  </div>
 </div>
 {exportError&&<p role="alert" style={{color:"#fb7185"}}>{exportError}</p>}
 <div style={{display:'flex',gap:12,flexWrap:'wrap'}}><label>From <input type="date" value={from} onChange={e=>setFrom(e.target.value)} style={field}/></label><label>To <input type="date" value={to} onChange={e=>setTo(e.target.value)} style={field}/></label><label>Group by <select value={group} onChange={e=>setGroup(e.target.value)} style={field}><option value="PERSON">Delivery person</option><option value="VAN">Van</option></select></label></div>
 {error&&<p role="alert">{error}</p>}{loading&&<p role="status">Loading collection totals…</p>}
 {!loading&&!error&&<div data-collection-table-scroll="true" tabIndex={0} aria-label="Scrollable historical collection table" style={{width:'100%',maxWidth:'100%',overflowX:'auto',overflowY:'auto',maxHeight:'65vh',scrollbarWidth:'thin',marginTop:12}}><table style={{minWidth:1350,width:'100%',borderCollapse:'collapse'}}><thead><tr>{columns.map(([key,label])=><th key={key} style={{textAlign:'left',padding:8}}>{label}</th>)}<th>Method breakdown</th></tr></thead><tbody>{rows.map((row,index)=><tr key={`${row.service_date}-${group==='VAN'?row.vehicle_code:row.collector_code}-${index}`}>{columns.map(([key])=><td key={key} style={{padding:8}}>{key==='service_date'?(row[key]||'Service date missing — reconcile'):key.endsWith('_name')?`${row[key]||'Unassigned'} (${row[group==='VAN'?'vehicle_code':'collector_code']||'—'})`:collectionDisplay(row,key)}</td>)}<td style={{padding:8}}>{Object.entries(row.by_method||{}).filter(([,amount])=>Number(amount)>0).map(([method,amount])=>`${codPaymentTypeLabel(method)} ${money(amount)}`).join(' + ')||'—'}</td></tr>)}</tbody></table>{!rows.length&&<p>No collections for these filters.</p>}</div>}
 </section>;
}
