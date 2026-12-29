import {completeReport} from "@/lib/completeReport";
import React, {useEffect,useMemo,useState} from 'react';
import * as XLSX from 'xlsx';
import {supabase} from '@/integrations/supabase/client';
import {csHeaders,downloadConfirmationTemplate,readConfirmationFile} from '@/lib/providerConfirmationImport';
import ProviderCustodyForm from '@/components/parcel/ProviderCustodyForm';
import {CorporateThirdPartyContext} from '@/components/tariff/CorporateTariffPanel';

const OUTCOMES=['DELIVERED','RTO','FAILED','POSTPONED','NO_ATTEMPT','UNREACHABLE','REFUSED','ADDRESS_ISSUE','LOST','DAMAGED','HANDED_TO_PARTNER','OTHER'];
const REASONS=['','PHONE_OFF','NOT_ANSWERING','UNREACHABLE','OUT_OF_AREA','ADDRESS_INCORRECT','RECIPIENT_REFUSED','RECIPIENT_ABSENT','TIME_NOT_ENOUGH','CUSTOMER_REQUESTED_POSTPONEMENT','DAMAGED','LOST','RTO_REQUESTED','PARTNER_HANDOVER_CONFIRMED','OTHER'];
const HANDOVER_REASON='PARTNER_HANDOVER_CONFIRMED';
const gateOutcomeLabel='Gate drop-off completed / ဂိတ်ချ ပို့ပြီး';
const isTerminal=(r:Row)=>r.provider_type==='TERMINAL';
const outcomeLabel=(r:Row,value:string)=>isTerminal(r)&&value==='HANDED_TO_PARTNER'?gateOutcomeLabel:value==='HANDED_TO_PARTNER'?'Handed to partner / လက်ခံလွှဲပြောင်းပြီး':value;
const reasonLabel=(value:string)=>value===HANDOVER_REASON?'Partner / gate accepted parcel — လက်ခံလွှဲပြောင်းပြီး':value;
type Row={report_date:string|null;delivery_way_id:string;last_schedule_date:string;schedule_occurrences:number;merchant_code:string|null;merchant_name:string|null;recipient_name:string|null;system_parcel_status:string|null;system_cod_amount:number|null;cs_outcome:string;revision:number;finance_review_status:string|null;merchant_prefix_conflict:boolean;provider_code:string|null;reason_code:string|null;notes:string|null;provider_type:string|null;custody_at:string|null;transfer_wayplan_id:string|null;dispatch_scanned_at:string|null;warehouse_status:string|null;provider_settlement_status:string|null;actual_settlement_posted:boolean;master_rows:number;};
const money=(v:unknown)=>v==null||!Number.isFinite(Number(v))?'Unknown':Number(v).toLocaleString('en-US')+' MMK';
const pulse=" ring-2 ring-amber-300 ring-offset-2 ring-offset-slate-950 motion-safe:animate-pulse";
type BulkRow={way_id:string;outcome:string;reason:string;note:string;evidence:string;provider:string;revision:number;problem?:string};
type Reconcile={delivery_way_id:string;township:string|null;city:string|null;region_state:string|null;delivery_route_mode:string|null;handoff_station_name:string|null;system_cod_amount:number|null;inventory_row_count:number;inventory_cod_min:number|null;inventory_cod_max:number|null;inventory_township:string|null;inventory_amount_conflict:boolean;duplicate_inventory_way:boolean;route_review_required:boolean;parcel_master_row_count:number;};
type LocalInventory={amount:number|null;township:string|null;sheet:string;rows:number;amountConflict:boolean};
const input:React.CSSProperties={background:'#f8fafc',color:'#111827',padding:'9px',borderRadius:6,width:'100%',border:'1px solid #64748b'};
export default function ThirdPartyDeliveryConfirmationPage(){
 const [rows,setRows]=useState<Row[]>([]),[search,setSearch]=useState(''),[filter,setFilter]=useState('ALL'),[selected,setSelected]=useState<Row|null>(null);
 const [outcome,setOutcome]=useState('DELIVERED'),[provider,setProvider]=useState(''),[reason,setReason]=useState(''),[note,setNote]=useState(''),[evidence,setEvidence]=useState('');
 const [uploadedInventory,setUploadedInventory]=useState<Record<string,LocalInventory>>({}),[uploadNotice,setUploadNotice]=useState('');
 const [reconciliation,setReconciliation]=useState<Record<string,Reconcile>>({}),[reconcileError,setReconcileError]=useState(''),[reviewOnly,setReviewOnly]=useState(false);
 const [basis,setBasis]=useState('registered');
 const [from,setFrom]=useState(''),[to,setTo]=useState(''),[includeUndated,setIncludeUndated]=useState(true);
 const [busy,setBusy]=useState(false),[message,setMessage]=useState(''),[modalError,setModalError]=useState(''),[total,setTotal]=useState(0);
 const sequence=React.useRef(0);
 const [loaded,setLoaded]=useState(false),[loadError,setLoadError]=useState(''),[canConfirm,setCanConfirm]=useState(false);
 const [bulkRows,setBulkRows]=useState<BulkRow[]>([]),[bulkNotice,setBulkNotice]=useState(''),[bulkBusy,setBulkBusy]=useState(false);
 const [templateDownloaded,setTemplateDownloaded]=useState(false);
 const bulkInput=React.useRef<HTMLInputElement>(null),submitLock=React.useRef(false);
 const [page,setPage]=useState(0);
 async function refresh(){
  const token=++sequence.current, current=()=>token===sequence.current;
  setBusy(true);setRows([]);setTotal(0);setReconciliation({});setReconcileError('');setLoadError('');setLoaded(false);setCanConfirm(false);setSelected(null);setBulkRows([]);setPage(0);
  try{
   const data=await completeReport(supabase,'be_report_partner_page_v4',{
    p_search:search.trim()||null,p_outcome:filter,p_from:from||null,p_to:to||null,p_basis:basis,p_undated:includeUndated&&!from&&!to
   },r=>r.delivery_way_id,current);
   if(!current())return;
   // A comparison failure must never erase a successfully loaded canonical report.
   setRows(data.rows);setTotal(data.total);setCanConfirm(data.can_confirm===true);setLoaded(true);
   const details:Record<string,Reconcile>={};
   const failed:string[]=[];
   for(let i=0;i<data.rows.length;i+=300){
    if(!current())return;
    const ids=data.rows.slice(i,i+300).map((r:Row)=>r.delivery_way_id);
    try {
     const {data:preview,error}=await (supabase as any).rpc('be_cs_thirdparty_reconcile_preview_v2',{p_way_ids:ids});
     if(error||!preview?.ok||!Array.isArray(preview.rows))throw Error(error?.message||preview?.error||'Reconciliation unavailable');
     for(const row of preview.rows)details[row.delivery_way_id]=row;
     if(ids.some((id:string)=>!details[id]))failed.push('Some source rows changed during comparison');
    } catch(e:any) {failed.push(e.message);}
   }
   if(current()){setReconciliation(details);if(failed.length)setReconcileError(failed[0]+'. Refresh before confirming disputed Ways.');}
  }catch(e:any){if(current())setLoadError(e.message);}finally{if(current())setBusy(false);}
 }
 useEffect(()=>{setRows([]);setTotal(0);setLoaded(false);setCanConfirm(false);setBulkRows([]);setSelected(null);setBusy(true);const timer=setTimeout(()=>void refresh(),300);
  return()=>{clearTimeout(timer);sequence.current++;};},[filter,search,from,to,includeUndated,basis]);
 useEffect(()=>setPage(0),[reviewOnly,uploadedInventory]);
 useEffect(()=>{setBulkRows([]);},[uploadedInventory]);
 async function importInventory(file:File|undefined){if(!file)return;
  try{if(file.size>15_000_000)throw new Error('File exceeds 15 MB maximum');
   const book=XLSX.read(await file.arrayBuffer(),{type:'array'});const found=new Map<string,LocalInventory>();let parsed=0;
   for(const sheetName of book.SheetNames){const sheet=book.Sheets[sheetName];if(!sheet)continue;
    const table=XLSX.utils.sheet_to_json<(string|number|null)[]>(sheet,{header:1,defval:null,blankrows:false});
    const headerAt=table.findIndex(row=>Array.isArray(row)&&row.some(v=>/^(way\s*id|delivery\s*way\s*id)$/i.test(String(v||'').trim())));
    if(headerAt<0)continue;const headers=table[headerAt].map(v=>String(v||'').trim().toLowerCase().replace(/[^a-z0-9]/g,''));
    const wayCol=headers.findIndex(v=>v==='wayid'||v==='deliverywayid');const amountCol=headers.findIndex(v=>['finalcod','codamount','cod','amount'].includes(v));const townCol=headers.findIndex(v=>['destination','recipienttown','township'].includes(v));
    if(wayCol<0)continue;
    for(const row of table.slice(headerAt+1)){const id=String(row[wayCol]||'').trim().toUpperCase();if(!/^D[0-9]{4}-[A-Z0-9]+-[0-9]+$/.test(id))continue;
     const raw=amountCol<0?'':String(row[amountCol]??'').replace(/,/g,'').trim();const amount=raw!==''&&Number.isFinite(Number(raw))?Number(raw):null;
     const old=found.get(id);found.set(id,{amount:old?.amount??amount,township:old?.township??(townCol>=0?String(row[townCol]||'').trim():null),sheet:old?.sheet||sheetName,rows:(old?.rows||0)+1,amountConflict:Boolean(old?.amountConflict||(old?.amount!=null&&amount!=null&&old.amount!==amount))});parsed++;
    }
   }
   if(!found.size)throw new Error('No recognized Way ID rows. Required: Way ID; optional: Final COD, Destination.');
   setUploadedInventory(Object.fromEntries(found));setUploadNotice('Local Excel comparison: '+found.size+' unique Way IDs, '+parsed+' rows. No data uploaded.');
  }catch(error:any){setUploadedInventory({});setUploadNotice('Inventory import failed: '+(error?.message||String(error)));}
 }
 const inventoryAmount=(id:string)=>uploadedInventory[id]?.amount??reconciliation[id]?.inventory_cod_min??null;
 const hasDuplicate=(id:string)=>Boolean(uploadedInventory[id]?.rows>1||reconciliation[id]?.duplicate_inventory_way||(reconciliation[id]?.parcel_master_row_count??1)>1);
 const hasConflict=(r:Row)=>Boolean(reconciliation[r.delivery_way_id]?.inventory_amount_conflict||uploadedInventory[r.delivery_way_id]?.amountConflict||(uploadedInventory[r.delivery_way_id]?.amount!=null&&r.system_cod_amount!=null&&uploadedInventory[r.delivery_way_id].amount!==Number(r.system_cod_amount)));
 const visibleRows=useMemo(()=>reviewOnly?rows.filter(r=>{const d=reconciliation[r.delivery_way_id];return !d||hasConflict(r)||hasDuplicate(r.delivery_way_id)||d.route_review_required||(Object.keys(uploadedInventory).length>0?!uploadedInventory[r.delivery_way_id]:d.inventory_row_count===0);}):rows,[rows,reconciliation,reviewOnly,uploadedInventory]);
 const reportRows=visibleRows;
 const settled=(r:Row)=>r.actual_settlement_posted||Boolean(r.provider_settlement_status&&r.provider_settlement_status!=='NOT_CONFIRMED');
 const deliveryProblem=(r:Row)=>!reconciliation[r.delivery_way_id]||hasConflict(r)||hasDuplicate(r.delivery_way_id)||reconciliation[r.delivery_way_id]?.route_review_required;
 function validate(r:Row|undefined,o:string,reason:string,note:string,evidence:string){
  if(!r||!r.provider_code||!r.provider_type)return 'Way not in current provider list';
  if(settled(r))return 'Existing settlement: Finance correction workflow required';
  if(!OUTCOMES.includes(o))return 'Select an actual outcome';
  if(o==='DELIVERED'&&isTerminal(r))return 'ဂိတ်ချအတွက် ပစ္စည်းလက်ခံလွှဲပြောင်းပြီး ရလဒ်ကို ရွေးပါ။ Gate drop-off must be confirmed as HANDED_TO_PARTNER, not recipient DELIVERED.';
  if(o==='DELIVERED'&&deliveryProblem(r))return 'Unresolved COD, duplicate or route review';
  if(o!=='DELIVERED'&&(!reason||!REASONS.includes(reason)))return 'Select a valid reason';
  if(note.trim().length<8||note.length>2000||!evidence.trim()||evidence.length>500)return 'Verification notes (8+ characters) and actual evidence required';
  return '';
 }
 async function prepareBulk(file:File|undefined){
  if(!file||!loaded||busy||bulkBusy||!canConfirm)return;
  setBulkBusy(true);setBulkRows([]);setBulkNotice('');
  const token=sequence.current;
  try{
   const values=await readConfirmationFile(file,csHeaders);
   if(token!==sequence.current)return;
   const byWay=new Map(rows.map(r=>[r.delivery_way_id,r]));
   setBulkRows(values.map(([way_id,rawOutcome,rawReason,note,evidence])=>{
    const r=byWay.get(way_id),outcome=rawOutcome.toUpperCase(),reason=rawReason.toUpperCase()||(outcome==='HANDED_TO_PARTNER'?HANDOVER_REASON:'');
    return {way_id,outcome,reason,note,evidence,provider:r?.provider_code||'',revision:r?.revision??0,problem:validate(r,outcome,reason,note,evidence)||undefined};
   }));
   setTemplateDownloaded(true);setBulkNotice('Preview only. Review every row; no confirmations saved yet.');
  }catch(e:any){if(token===sequence.current)setBulkNotice(e.message);}finally{setBulkBusy(false);}
 }
 const bulkReady=bulkRows.length>0&&bulkRows.every(r=>!r.problem);
 async function confirmBulk(){
  if(!bulkReady||!canConfirm||busy||bulkBusy||submitLock.current)return;
  const invalid=bulkRows.find(r=>validate(rows.find(w=>w.delivery_way_id===r.way_id),r.outcome,r.reason,r.note,r.evidence));if(invalid){setBulkRows([]);setBulkNotice('Source comparison changed. Preview the file again.');return;}
  if(!window.confirm('Submit '+bulkRows.length+' verified CS outcomes for Finance review? No payment is posted.'))return;
  submitLock.current=true;setBulkBusy(true);setBulkNotice('');
  try{
   const {data,error}=await (supabase as any).rpc('be_cs_thirdparty_confirm_bulk_v2',{p_rows:bulkRows});
   if(error||data?.ok!==true)throw Error(error?.message||data?.error||'Confirmation rejected');
   setBulkNotice(data.confirmed+' CS confirmations saved. No financial transaction posted.');setBulkRows([]);setTemplateDownloaded(false);await refresh();
  }catch(e:any){setBulkNotice('No records saved: '+e.message);}finally{submitLock.current=false;setBulkBusy(false);}
 }
 function downloadReview(){
  const header=['Way ID',basis+' date','Latest schedule','Township','Route mode','Provider code','Merchant','Merchant code','Recipient','System status','CS status','System COD MMK','Inventory COD min MMK','Inventory COD max MMK','Inventory match status','Variance MMK','Variance status','Finance review','Inventory rows','Gate','Review reasons','CS reason code','CS notes','Schedule occurrences'];
  const quote=(value:unknown)=>{const raw=String(value??'');const safe=typeof value==='string'&&/^[\s]*[=+@-]/.test(raw)?"'"+raw:raw;return '"'+safe.replace(/"/g,'""')+'"';};
  const data=reportRows.map(r=>{
   const id=r.delivery_way_id,d=reconciliation[id],local=uploadedInventory[id],amount=inventoryAmount(id);
   const reasons=[hasConflict(r)?'COD_MISMATCH':'',hasDuplicate(id)?'DUPLICATE_INVENTORY':'',d?.route_review_required?'ROUTING_REVIEW':'',r.merchant_prefix_conflict?'MERCHANT_PREFIX_CONFLICT':'',!d?'RECONCILIATION_UNAVAILABLE':'',amount==null?'NO_REFERENCE_INVENTORY':''].filter(Boolean).join(';');
   const variance=amount==null||r.system_cod_amount==null?null:Number(r.system_cod_amount)-Number(amount);
   return [id,r.report_date||'',r.last_schedule_date||'Not yet scheduled',d?.township,d?.delivery_route_mode||'Unverified routing',r.provider_code,r.merchant_name,r.merchant_code,r.recipient_name,r.system_parcel_status||'Not in Parcel Master',r.cs_outcome,r.system_cod_amount,amount,local?.amount??d?.inventory_cod_max,amount==null?'Not matched':'Matched',variance,variance==null?'Pending':variance===0?'Matched':'Difference',r.finance_review_status||'Awaiting CS',local?.rows??d?.inventory_row_count,d?.handoff_station_name,reasons,r.reason_code,r.notes,r.schedule_occurrences].map(quote).join(',');
  });
  const csv='\uFEFF'+[header.map(quote).join(','),...data].join('\r\n');const blob=new Blob([csv],{type:'text/csv;charset=utf-8'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='thirdparty-reconciliation-review.csv';a.click();URL.revokeObjectURL(url);
 }
 const chosen=useMemo(()=>rows.find(r=>r.delivery_way_id===selected?.delivery_way_id)||selected,[rows,selected]);
 function choose(r:Row){setSelected(r);setOutcome(r.cs_outcome==='UNCONFIRMED'||(isTerminal(r)&&r.cs_outcome==='DELIVERED')?'':r.cs_outcome);setProvider(r.provider_code||'');setReason(r.reason_code||(r.cs_outcome==='HANDED_TO_PARTNER'?HANDOVER_REASON:''));setNote(r.notes||'');setEvidence('');setMessage('');setModalError('');}
 function pickOutcome(value:string){setOutcome(value);setModalError('');setReason(value==='HANDED_TO_PARTNER'?HANDOVER_REASON:value==='REFUSED'?'RECIPIENT_REFUSED':'');}
 function openCustody(){setSelected(null);window.requestAnimationFrame(()=>document.getElementById('physical-provider-custody')?.scrollIntoView({behavior:'smooth',block:'start'}));}
 const validationProblem=chosen?validate(chosen,outcome,reason,note,evidence):'';
 const terminalChosen=Boolean(chosen&&isTerminal(chosen));
 async function save(){if(!chosen||!canConfirm||busy||bulkBusy||submitLock.current)return;
  const problem=validate(chosen,outcome,reason,note,evidence);
  if(problem){setModalError(problem);return;}
  if(!window.confirm('Record verified CS outcome for '+chosen.delivery_way_id+'? No settlement or cash receipt will be posted.'))return;
  setModalError('');setBusy(true);submitLock.current=true;
  try{const {data,error}=await (supabase as any).rpc('be_cs_thirdparty_confirm_v1',{
   p_way_id:chosen.delivery_way_id,p_provider:chosen.provider_code,p_outcome:outcome,p_reason:reason,p_note:note,p_evidence:evidence,p_expected_revision:chosen.revision||0
  });if(error||!data?.ok)throw new Error(error?.message||data?.error||'Save failed');
  setMessage('Saved CS confirmation. Finance review: '+data.finance_review_status+'. No payment posted.');setSelected(null);await refresh();
 }catch(e:any){setModalError(e.message);}finally{submitLock.current=false;setBusy(false);}
 }
 const actionReady=Boolean(chosen&&!validationProblem);
 return <div style={{color:'#e2e8f0',padding:12,maxWidth:1500,margin:'auto'}}>
  <h1 style={{fontSize:23,fontWeight:700}}>Third-party Delivery Confirmation / ပြင်ပပို့ဆောင်မှု အတည်ပြုခြင်း</h1>
  <p style={{color:'#fbbf24'}}>The schedule is not proof of delivery. CS confirmations create dedicated merchant-account Finance reviews, never automatic cash receipts or settled payments.</p>
  <div id="physical-provider-custody"><ProviderCustodyForm onConfirmed={()=>void refresh()} /></div>

  <div style={{display:'flex',gap:9,flexWrap:'wrap',margin:'14px 0'}}>
   <input aria-label="Search Way ID or merchant" placeholder="Search Way ID or merchant" value={search} onChange={e=>setSearch(e.target.value)} style={{...input,maxWidth:310}}/>
   <select aria-label="Filter outcome" value={filter} onChange={e=>setFilter(e.target.value)} style={{...input,maxWidth:180}}>{['ALL','UNCONFIRMED',...OUTCOMES].map(x=><option key={x}>{x}</option>)}</select>
   <button type="button" disabled={busy||bulkBusy} onClick={()=>void refresh()} style={{padding:'9px 16px',background:'#f5b942',color:'#111',borderRadius:6}}>Search / Refresh</button>
   <label style={{display:'flex',alignItems:'center',gap:6,fontSize:13}}>Compare Excel <input aria-label="Import inventory Excel" type="file" accept=".xlsx,.xls,.csv" onChange={e=>void importInventory(e.target.files?.[0])}/></label>
   <label style={{display:'flex',alignItems:'center',gap:6}}><input type="checkbox" checked={reviewOnly} onChange={e=>setReviewOnly(e.target.checked)}/> Needs review only</label>
   <label>Date by <select style={input} value={basis} onChange={e=>setBasis(e.target.value)}><option value="registered">Registration</option><option value="scheduled">Latest schedule</option><option value="confirmed">CS confirmation</option><option value="settled">Provider settlement</option></select></label>
   <label>From <input type="date" value={from} onChange={e=>setFrom(e.target.value)} style={input}/></label>
   <label>To <input type="date" value={to} onChange={e=>setTo(e.target.value)} style={input}/></label>
   <label><input type="checkbox" disabled={!!(from||to)} checked={includeUndated&&!from&&!to} onChange={e=>setIncludeUndated(e.target.checked)}/> Include Ways missing this date</label>
   <button type="button" disabled={busy||!reportRows.length||Boolean(from&&to&&from>to)} onClick={downloadReview} style={{padding:'9px 13px',background:'#1f4b67',color:'#fff',border:'1px solid #88a4b9',borderRadius:6}}>Export review CSV ({reportRows.length})</button>
  </div>
  <p>{busy?'Loading all matching Ways and comparisons…':'Myanmar dates. Clear both dates to include Ways missing the selected date.'}</p>
  <button disabled={!page} onClick={()=>setPage(page-1)}>← Previous</button> · Page {page+1} · <button disabled={(page+1)*100>=reportRows.length} onClick={()=>setPage(page+1)}>Next →</button>
  {from&&to&&from>to&&<p role="alert">Start date must not be after end date.</p>}
  <p>Report rows: {reportRows.length} · Loaded rows: {rows.length} · Matching source rows: {total}</p>
  {uploadNotice&&<p role="status" style={{color:'#fcd58c'}}>{uploadNotice}</p>}
  {loadError&&<p role="alert" style={{color:'#fda4af'}}>Source report unavailable: {loadError}. Retry; no zero total is inferred.</p>}
  {reconcileError&&<p role="alert" style={{color:'#fbbf24'}}>{reconcileError}. COD and routing comparison is unavailable; do not finalize disputed Ways.</p>}
  <p style={{color:'#fcd58c'}}>Inventory comparison is read-only and uses existing warehouse reference rows. A blank inventory value is NOT proof that a package is missing; verify the dated Excel source. CS confirmation never posts settlement.</p>
  {message&&<p role="status" style={{padding:12,background:'#17324b',borderRadius:6}}>{message}</p>}
  {loaded&&!busy&&total===0&&<p role="status" style={{padding:12,border:'1px solid #486a88',borderRadius:7,margin:'8px 0',color:'#fbbf24'}}>No current provider Ways match these filters. Registration, schedule, CS confirmation and settlement dates are different; clear the dates or switch the date basis to include undated Ways. Historical archived records remain excluded.</p>}
  {canConfirm&&loaded&&<section className="my-3 rounded-lg border border-slate-600 bg-slate-900/30 p-3">
   <h2 className="font-semibold">Bulk CS outcomes / အစုလိုက် ပို့ဆောင်မှု အတည်ပြုချက်</h2>
   <p role="status" className="text-sm text-slate-300">{!templateDownloaded&&!bulkRows.length?"အဆင့် ၁ — Excel ရယူပါ / Download Excel":!bulkRows.length?"အဆင့် ၂ — အထောက်အထားဖြည့်ပြီး ဖိုင်တင်ပါ / Fill evidence and upload":bulkReady?"အဆင့် ၃ — စိစစ်ပြီး အတည်ပြုပါ / Review and confirm":"မှားယွင်းချက်များ ပြင်ဆင်ပြီး ပြန်တင်ပါ / Correct errors and upload again"}</p>
   <p className="text-xs text-slate-300">Load current Ways, fill actual evidence, preview and explicitly submit (maximum 100). For gate drop-off, use HANDED_TO_PARTNER — ဂိတ်ချ ပို့ပြီး; DELIVERED means recipient delivery only. No settlement posting.</p>
   <div className="my-2 flex flex-wrap gap-2">
    <button type="button" disabled={busy||bulkBusy} className={"rounded bg-cyan-700 px-3 py-2 text-white disabled:opacity-40"+(!templateDownloaded&&!bulkRows.length&&!busy&&!bulkBusy?pulse:"")} onClick={()=>{try{downloadConfirmationTemplate(csHeaders,'Britium_CS_Provider_Outcomes.xlsx',rows.filter(r=>!settled(r)).slice(0,100).map(r=>[r.delivery_way_id,'','','','']));setTemplateDownloaded(true);}catch(e:any){setBulkNotice(e.message);}}}>Download CS Excel template</button>
    <input ref={bulkInput} hidden type="file" accept=".xlsx,.xls,.csv" onChange={e=>{const f=e.target.files?.[0];e.target.value='';void prepareBulk(f);}}/>
    <button type="button" disabled={busy||bulkBusy||!rows.length} className={"rounded bg-cyan-700 px-3 py-2 text-white disabled:opacity-40"+(templateDownloaded&&!bulkRows.length&&!busy&&!bulkBusy&&rows.length?pulse:"")} onClick={()=>bulkInput.current?.click()}>Upload &amp; preview CS outcomes</button>
    {bulkRows.length>0&&<button type="button" disabled={busy||bulkBusy||!bulkReady} className={"rounded bg-amber-400 px-3 py-2 text-slate-950 disabled:opacity-40"+(bulkReady&&!busy&&!bulkBusy?pulse:"")} onClick={()=>void confirmBulk()}>Confirm {bulkRows.length} outcomes &amp; send to Finance</button>}
   </div>
   {bulkNotice&&<p role="status" className="text-sm text-amber-100">{bulkNotice}</p>}
   {bulkRows.length>0&&<div className="max-h-64 overflow-auto"><table className="w-full text-xs"><thead><tr><th>Way ID</th><th>Provider</th><th>Outcome / reason</th><th>Notes</th><th>Evidence</th><th>Status</th></tr></thead><tbody>{bulkRows.map(r=><tr key={r.way_id}><td>{r.way_id}</td><td>{r.provider}</td><td>{r.outcome} / {r.reason||"—"}</td><td>{r.note}</td><td>{r.evidence}</td><td>{r.problem||"Ready"}</td></tr>)}</tbody></table></div>}
  </section>}
  <div style={{overflowX:'auto'}}><table style={{width:'100%',borderCollapse:'collapse',minWidth:940}}>
   <thead><tr>{['Way ID',basis+' date','Latest schedule','Township / branch review','Merchant account','Recipient','System status','CS status','System COD','Inventory COD (reference)','Variance / flags','Finance review','Action'].map(x=><th key={x} style={{textAlign:'left',padding:10,background:'#193a55'}}>{x}</th>)}</tr></thead>
   <tbody>{reportRows.slice(page*100,page*100+100).map(r=><tr key={r.delivery_way_id} style={{borderBottom:'1px solid #36506a'}}>
    <td style={{padding:9,minWidth:140}}>{r.delivery_way_id}</td><td>{r.report_date||'—'}</td><td>{r.last_schedule_date||'Not yet scheduled'}</td><td style={{minWidth:155}}>{reconciliation[r.delivery_way_id]?.township||'—'}<div style={{fontSize:12,color:'#fcd58c'}}>{reconciliation[r.delivery_way_id]?.delivery_route_mode||'Unverified routing'} {reconciliation[r.delivery_way_id]?.route_review_required?'⚠ Review branch':''}</div></td>
    <td style={{color:r.merchant_prefix_conflict?'#ffb36b':undefined}}>{r.merchant_name||'Unresolved'} ({r.merchant_code||'—'}){r.merchant_prefix_conflict?' ⚠':''}</td>
    <td>{r.recipient_name||'—'}</td><td>{r.system_parcel_status||'Not in Parcel Master'}<div className="text-xs text-slate-300">{r.provider_code||'Provider unresolved'} · {r.warehouse_status||'Warehouse status unavailable'}</div><div className="text-xs text-slate-300">{r.custody_at?'Custody recorded':r.dispatch_scanned_at?'Dispatched; custody not recorded':'No dispatch evidence'}</div>{r.transfer_wayplan_id&&<div className="text-xs">{r.transfer_wayplan_id}</div>}</td><td>{outcomeLabel(r,r.cs_outcome)}</td><td>{money(r.system_cod_amount)}</td><td>{inventoryAmount(r.delivery_way_id)==null?'Not matched':money(inventoryAmount(r.delivery_way_id))}{reconciliation[r.delivery_way_id]?.inventory_cod_min!==reconciliation[r.delivery_way_id]?.inventory_cod_max&&<span style={{color:'#fbbf24'}}> (varies)</span>}</td><td style={{minWidth:145}}>{inventoryAmount(r.delivery_way_id)==null||r.system_cod_amount==null?'Pending':money(Number(r.system_cod_amount)-Number(inventoryAmount(r.delivery_way_id)))}{hasConflict(r)&&<div style={{color:'#fda4af'}}>⚠ COD mismatch</div>}{hasDuplicate(r.delivery_way_id)&&<div style={{color:'#fbbf24'}}>⚠ Inventory duplicates</div>}{reconciliation[r.delivery_way_id]?.route_review_required&&<div style={{color:'#fbbf24'}}>⚠ Wrong branch/provider?</div>}</td><td>{r.finance_review_status||'Awaiting CS'}<div className="text-xs text-slate-300">{r.actual_settlement_posted?'Posted settlement':r.provider_settlement_status||'Not confirmed'}</div></td>
    <td><button type="button" disabled={!canConfirm||busy||bulkBusy||settled(r)||!r.provider_code} onClick={()=>choose(r)} style={{padding:'7px 12px',background:'#f5b942',color:'#111',borderRadius:6}}>{isTerminal(r)?'Gate handover / RTO':'Confirm / RTO'}</button></td>
   </tr>)}</tbody>
  </table></div>
  {chosen&&<div style={{position:'fixed',inset:0,zIndex:1000,background:'rgba(0,10,20,0.85)',display:'flex',alignItems:'center',justifyContent:'center',padding:16}}><section role="dialog" aria-modal="true" aria-label={`Confirm third-party delivery for ${chosen.delivery_way_id}`} style={{width:'min(960px,100%)',maxHeight:'90vh',overflowY:'auto',padding:20,border:'1px solid #54718c',borderRadius:10,background:'#10283c',boxShadow:'0 20px 65px rgba(0,0,0,0.55)'}}>
   <div style={{display:'flex',justifyContent:'space-between',gap:12,alignItems:'start'}}><h2 style={{fontSize:19,fontWeight:600}}>Confirm {chosen.delivery_way_id} · {chosen.merchant_name||'Merchant unresolved'}</h2><button type="button" aria-label="Close confirmation dialog" onClick={()=>setSelected(null)} style={{fontSize:22,color:'#fff',padding:'3px 10px',border:'1px solid #64748b',borderRadius:6}}>×</button></div>
   <p>Previous CS outcome: {chosen.cs_outcome} · Revision {chosen.revision||0}. Merchant account: {chosen.merchant_code||'not resolved'}.</p>
   {terminalChosen&&<div role="note" style={{padding:12,border:'1px solid #38bdf8',borderRadius:8,color:'#e0f2fe',margin:'10px 0'}}>
    <strong>{gateOutcomeLabel}</strong>
    <p>ဂိတ်သို့ အမှန်တကယ် ပစ္စည်းလွှဲပြောင်းပြီးမှ ဂိတ်ချ ပို့ပြီး ရလဒ်ကို ရွေးပါ။ လက်ခံသူထံ ပို့ပြီး (DELIVERED) နှင့် မတူပါ။</p>
    <p>Record the actual gate receipt or signed manifest as HANDED_TO_PARTNER. Recipient delivery is not inferred and no cash or settlement is posted.</p>
   </div>}
   {!chosen.last_schedule_date&&<p role="note" style={{padding:10,border:'1px solid #f5b942',borderRadius:8,color:'#fcd58c'}}>No qualifying third-party schedule recorded. Registration alone is not evidence. For a current transfer, Warehouse must complete dispatch scanning and physical custody. For legacy Ways only, use independently verified actual provider evidence. / အမှန်တကယ် လက်ခံလွှဲပြောင်းမှု အထောက်အထားကိုသာ အသုံးပြုပါ။</p>}
   {!chosen.custody_at&&<div style={{padding:10,border:'1px solid #6988a0',borderRadius:8,margin:'10px 0'}}>
    <p>{chosen.dispatch_scanned_at?'Dispatch recorded; physical provider custody is still pending.':'No dispatch evidence recorded. Warehouse must verify the physical dispatch before current-transfer custody.'}</p>
    <button type="button" onClick={openCustody} style={{padding:'7px 12px',background:'#1f4b67',color:'#fff',border:'1px solid #88a4b9',borderRadius:6}}>Open Warehouse handover / လက်ခံလွှဲပြောင်းမှု</button>
   </div>}
   <p style={{color:'#e2e8f0'}}>Destination township: {reconciliation[chosen.delivery_way_id]?.township||'Not available'} · Inventory reference COD: {money(inventoryAmount(chosen.delivery_way_id))} · System COD: {money(chosen.system_cod_amount)}.</p>
   {(hasConflict(chosen)||reconciliation[chosen.delivery_way_id]?.route_review_required||hasDuplicate(chosen.delivery_way_id))&&<p role="alert" style={{color:'#fda4af'}}>⚠ Inventory or branch discrepancy: hold DELIVERED confirmation until reviewed with original Excel/partner proof.</p>}
   <CorporateThirdPartyContext wayId={chosen.delivery_way_id}/>
   <p style={{fontWeight:600,marginBottom:7}}>Step 1 — Select the verified outcome / အဆင့် ၁ — ရလဒ်မှန်ကို ရွေးပါ။</p>
   <div style={{display:'flex',gap:8,flexWrap:'wrap',marginBottom:16}}>{[{code:'HANDED_TO_PARTNER',title:terminalChosen?gateOutcomeLabel:'Handed to partner / လက်ခံလွှဲပြောင်းပြီး'},...(!terminalChosen?[{code:'DELIVERED',title:'Delivered to recipient / လက်ခံသူထံ ပို့ပြီး'}]:[]),{code:'RTO',title:'RTO / ပြန်ပို့'},{code:'REFUSED',title:'Rejected / လက်မခံ'},{code:'FAILED',title:'Failed / မအောင်မြင်'},{code:'POSTPONED',title:'Postponed / ရွှေ့ဆိုင်း'}].map(a=><button type="button" key={a.code} onClick={()=>pickOutcome(a.code)} style={{padding:'10px 13px',borderRadius:7,border:outcome===a.code?'2px solid #f5b942':'1px solid #6988a0',background:outcome===a.code?'#f5b942':'#1c3c54',color:outcome===a.code?'#142334':'#f8fafc',fontWeight:600}}>{a.title}</button>)}</div>
   <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(220px,1fr))',gap:12}}>
    <label>Third-party provider<input style={input} value={provider} readOnly required/></label>
    <label>Delivery outcome<select className={!outcome?pulse:""} style={input} value={outcome} onChange={e=>pickOutcome(e.target.value)}><option value="">Select verified outcome</option>{OUTCOMES.filter(v=>!terminalChosen||v!=='DELIVERED').map(v=><option key={v} value={v}>{outcomeLabel(chosen,v)}</option>)}</select></label>
    <label>Outcome reason / အကြောင်းပြချက်<select style={input} value={reason} onChange={e=>setReason(e.target.value)}><option value="">Select reason</option>{REASONS.filter(Boolean).map(v=><option key={v} value={v}>{reasonLabel(v)}</option>)}</select></label>
    <label>Step 2 — Evidence reference / အထောက်အထား (required)<input className={outcome&&!evidence.trim()?pulse:""} style={input} value={evidence} onChange={e=>setEvidence(e.target.value)} placeholder={outcome==='HANDED_TO_PARTNER'?(terminalChosen?'Actual signed gate receipt or manifest reference':'Actual partner receipt or manifest reference'):'Provider POD, call log or case reference'} required/></label>
   </div>
   <label style={{display:'block',marginTop:12}}>Verification notes<textarea style={{...input,minHeight:85}} value={note} onChange={e=>setNote(e.target.value)} placeholder="Who confirmed, when, and what the provider reported?"/></label>
   {validationProblem&&!modalError&&<p role="status" style={{color:'#fcd58c',marginTop:8}}>{validationProblem}</p>}
   {modalError&&<p role="alert" style={{padding:10,border:'1px solid #fb7185',background:'#4b1f32',borderRadius:6,color:'#fff'}}>{modalError}</p>}
   <p style={{color:'#ffca79'}}>This saves a CS history event and sends the outcome to a merchant-specific Finance review. It does NOT mark Parcel Master delivered, create a wayplan scan, collect COD or authorize settlement.</p>
   <div style={{display:'flex',gap:10}}><button disabled={busy||bulkBusy||!actionReady} className={actionReady&&!busy&&!bulkBusy?pulse:""} onClick={()=>void save()} style={{padding:'10px 18px',background:'#f5b942',color:'#111',borderRadius:6}}>{outcome==='HANDED_TO_PARTNER'?'Save verified handover & send to Finance':'Save confirmation & send to Finance'}</button><button onClick={()=>setSelected(null)} style={{padding:'10px 18px',border:'1px solid #64748b',borderRadius:6}}>Cancel</button></div>
  </section></div>}
 </div>;
}

