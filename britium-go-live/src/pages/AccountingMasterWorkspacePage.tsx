// @ts-nocheck
import { useEffect, useMemo, useRef, useState } from "react";
import { Archive, BookOpen, FileUp, Landmark, Plus, RefreshCw, Save, Search, Send, Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";

const input="h-11 w-full rounded-xl border border-[#1a3a5c] bg-[#061524] px-3 text-sm text-white outline-none focus:border-[#f6b84b]";
const money=(v:any)=>Number(v||0).toLocaleString()+" MMK";
function accountClassification(account:any){
  const type=String(account?.account_type||"").toUpperCase();
  return ({REVENUE:"Income / Revenue",EXPENSE:"Expense",COGS:"Cost of Goods Sold",ASSET:"Asset",LIABILITY:"Liability",EQUITY:"Equity"} as Record<string,string>)[type]||"Unclassified — check Chart of Accounts";
}

function SearchMaster({kind,value,onSelect,placeholder}:{kind:string;value:any;onSelect:(r:any)=>void;placeholder:string}){
  const [q,setQ]=useState("");
  const [open,setOpen]=useState(false);
  const [rows,setRows]=useState<any[]>([]);
  async function load(search=q){
    const {data,error}=await (supabase as any).rpc("be_accounting_master_search_v1",{p_kind:kind,p_search:search.trim()||null,p_limit:150});
    if(!error&&data?.ok!==false)setRows(Array.isArray(data?.rows)?data.rows:[]);
  }
  useEffect(()=>{void load("")},[kind]);
  const label=value?(value.account_code?value.account_code+" — "+value.name_en+" / "+value.name_mm:value.journal_type?value.journal_type+" — "+value.name_en+" / "+value.name_mm:value.dimension_code+" — "+value.name_en+" / "+value.name_mm):"";
  return <div className="relative">
    <input value={open?q:label} onFocus={()=>{setOpen(true);setQ("");void load("")}} onChange={e=>{setOpen(true);setQ(e.target.value);void load(e.target.value)}} placeholder={placeholder} className={input}/>
    {open&&<div className="absolute z-30 mt-1 max-h-64 w-full overflow-auto rounded-xl border border-[#1a3a5c] bg-[#071b2c] shadow-2xl">
      {rows.map((r:any)=><button key={r.account_code||r.journal_type||r.dimension_code} type="button" onClick={()=>{onSelect(r);setOpen(false);setQ("")}} className="block w-full border-b border-[#1a3a5c]/50 p-3 text-left hover:bg-[#0b2236]">
        <div className="font-mono text-xs font-black text-[#f6b84b]">{r.account_code||r.journal_type||r.dimension_code}</div>
        <div className="text-sm font-bold text-white">{r.name_en}</div><div className="text-xs text-[#8fb2c9]">{r.name_mm}</div>{kind==="ACCOUNT"&&<div className="text-xs font-semibold text-amber-200">Account type: {accountClassification(r)}</div>}
      </button>)}
      {!rows.length&&<div className="p-4 text-sm text-[#6f91aa]">No matches.</div>}
    </div>}
  </div>
}

// Historical source records only. This component has no posting or editing capability.

type HistoricalRow = {
  source_key: string; period: string; company: string; record_kind: string;
  amount_mmk: number | string | null; source_ref: string; description: string; review_status: string;
};
const kinds: Record<string,string> = {
  DISBURSEMENT:"Cashbook disbursement", CASH_RECEIPT:"Other cashbook receipt", MD_RECEIPT:"MD cashbook receipt",
  PAYROLL_MD_FUNDING_SCHEDULE:"MD-confirmed payroll funding schedule", PAYROLL_CONFLICT_OPTION:"Conflicting payroll version",
  MISSING_PAYROLL_REGISTER:"Missing payroll register", SALARY_GL_REFERENCE:"Salary GL reference (not additive)"
};
const companies: Record<string,string> = {EXPRESS:"Britium Express",LOGISTICS:"Britium Logistics",VENTURES:"Britium Ventures",UNALLOCATED:"Unallocated / mixed"};
const fmt=(amount:number|string|null)=>amount==null?"Not supplied":Number(amount).toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:2});
const PAGE_SIZE=50;
const control="min-h-10 rounded-lg border border-[#1a3a5c] bg-[#061524] px-3 text-sm text-white";
function HistoricalFinanceRegister(){
  const [rows,setRows]=useState<HistoricalRow[]>([]);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState("");
  const [company,setCompany]=useState("");
  const [kind,setKind]=useState("");
  const [month,setMonth]=useState("");
  const [page,setPage]=useState(0);
  const [refresh,setRefresh]=useState(0);
  useEffect(()=>{
    let active=true;
    async function load(){
      setLoading(true);setError("");setRows([]);
      try {
        const result:HistoricalRow[]=[];
        const batchSize=250;
        for(let from=0;;from+=batchSize){
          const {data,error}=await (supabase as any).from("be_historical_finance_reference_v1")
            .select("source_key,period,company,record_kind,amount_mmk,source_ref,description,review_status")
            .order("source_key",{ascending:true}).range(from,from+batchSize-1);
          if(error)throw error;
          if(!Array.isArray(data))throw new Error("Historical register returned an invalid response.");
          result.push(...data);
          if(data.length<batchSize)break;
        }
        if(active)setRows(result);
      }catch(e:any){if(active)setError(e?.message||"Unable to load historical source records.");}
      finally{if(active)setLoading(false);}
    }
    void load();
    return()=>{active=false};
  },[refresh]);
  const filtered=useMemo(()=>rows.filter(r=>(!company||r.company===company)&&(!kind||r.record_kind===kind)&&(!month||r.period.slice(0,7)===month)).sort((a,b)=>a.period.localeCompare(b.period)||a.source_key.localeCompare(b.source_key)),[rows,company,kind,month]);
  const sum=(k:string,c?:string)=>rows.filter(r=>r.record_kind===k&&(!c||r.company===c)).reduce((total,r)=>total+Number(r.amount_mmk||0),0);
  const pages=Math.max(1,Math.ceil(filtered.length/PAGE_SIZE));
  const current=Math.min(page,pages-1);
  const cards=[["Express cashbook disbursements",sum("DISBURSEMENT","EXPRESS")],["Logistics cashbook disbursements",sum("DISBURSEMENT","LOGISTICS")],["MD-confirmed payroll funding schedule",sum("PAYROLL_MD_FUNDING_SCHEDULE")],["MD cashbook receipts (overlap / allocation review)",sum("MD_RECEIPT")]] as const;
  return <section className="space-y-4 rounded-3xl border border-[#1a3a5c] bg-[#0b2236] p-4 sm:p-5">
    <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-black">Historical expenses &amp; MD funding</h2><button className={control} disabled={loading} onClick={()=>setRefresh(x=>x+1)}>Refresh</button></div>
    <p className="rounded-xl border border-amber-400/40 p-3 text-sm text-amber-200">Historical source evidence only — not posted to the ledger. Permanent owner/director equity is the confirmed MD funding classification. Britium Ventures support must be separately reconciled as parent-company investment or intercompany financing according to its actual terms; neither financing source is Express operating revenue. The company, cash route and duplicates require verification. Cashbook disbursements, MD receipts, payroll register and historical GL overlap and are NOT additive. No payment is created here. This is not a standalone or consolidated P&L.</p>
    {loading?<p role="status">Loading historical finance records…</p>:error?<p role="alert" className="text-rose-300">{error}</p>:rows.length===0?<p role="status">No historical records are available to this account.</p>:<>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{cards.map(([label,amount])=><div key={label} className="rounded-xl border border-[#1a3a5c] bg-[#061524] p-3"><p className="text-xs text-[#9cc2d9]">{label}</p><p className="mt-2 break-words text-lg font-bold tabular-nums">{fmt(amount)} MMK</p></div>)}</div>
      <div className="grid gap-3 sm:grid-cols-3">
      <label className="grid gap-1 text-xs">Company<select className={control} value={company} onChange={e=>{setCompany(e.target.value);setPage(0)}}><option value="">All companies</option>{Object.entries(companies).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
      <label className="grid gap-1 text-xs">Source category<select className={control} value={kind} onChange={e=>{setKind(e.target.value);setPage(0)}}><option value="">All categories</option>{Object.entries(kinds).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
      <label className="grid gap-1 text-xs">Month<input type="month" className={control} value={month} onChange={e=>{setMonth(e.target.value);setPage(0)}}/></label></div>
      <p role="status" className="text-sm text-[#9cc2d9]">{filtered.length} matching source records of {rows.length} imported. Amounts in MMK.</p>
      <div className="overflow-x-auto"><table className="w-full min-w-[850px] text-left text-sm"><thead className="text-xs text-[#9cc2d9]"><tr><th className="p-2">Date</th><th className="p-2">Company</th><th className="p-2">Source category</th><th className="p-2">Description / reference</th><th className="p-2 text-right">Amount (MMK)</th><th className="p-2">Review status</th></tr></thead><tbody>
      {filtered.slice(current*PAGE_SIZE,(current+1)*PAGE_SIZE).map(r=><tr key={r.source_key} className="border-t border-[#1a3a5c]"><td className="p-2 align-top whitespace-nowrap">{r.period}</td><td className="p-2 align-top">{companies[r.company]||r.company}</td><td className="p-2 align-top">{kinds[r.record_kind]||r.record_kind}</td><td className="p-2 align-top"><p>{r.description}</p><p className="text-xs text-[#9cc2d9]">{r.source_ref}</p></td><td className="p-2 align-top whitespace-nowrap text-right tabular-nums">{fmt(r.amount_mmk)}</td><td className="p-2 align-top text-xs text-amber-200">{r.review_status.replaceAll("_"," ")}</td></tr>)}
      </tbody></table>{!filtered.length&&<p className="p-3">No matching source records.</p>}</div>
      <div className="flex flex-wrap items-center justify-end gap-3"><button className={control} disabled={current===0} onClick={()=>setPage(current-1)}>Previous</button><span className="text-sm">Page {current+1} of {pages}</span><button className={control} disabled={current+1>=pages} onClick={()=>setPage(current+1)}>Next</button></div>
    </>}
  </section>;
}

export default function AccountingMasterWorkspacePage(){
  const {profile,user}=useAuth();
  const [postingRole,setPostingRole]=useState("");
  // Match the exact authoritative role evaluated by be_accounting_manual_journal_post_v1.
  // AuthContext profile.role can differ from the account registry/delegated role.
  useEffect(()=>{
    let active=true;
    setPostingRole("");
    if(!user?.id)return;
    void (async()=>{
      const {data,error}=await (supabase as any).rpc("be_current_role");
      if(active&&!error)setPostingRole(String(data||"").toLowerCase().replaceAll("-","_"));
    })();
    return ()=>{active=false};
  },[user?.id]);
  const role=postingRole;
  const canPost=["accountant","superadmin","super_admin","admin"].includes(role);
  const [tab,setTab]=useState("journal");
  const [message,setMessage]=useState("");
  const [busy,setBusy]=useState(false);
  const [history,setHistory]=useState<any[]>([]);
  const [historyError,setHistoryError]=useState("");
  const [selectedJournalId,setSelectedJournalId]=useState<string|null>(null);
  const journalReferenceRef=useRef<HTMLButtonElement|null>(null);
  const journalDetailRef=useRef<HTMLElement|null>(null);
  const [postingConfirmation,setPostingConfirmation]=useState(false);
  const [postingError,setPostingError]=useState("");
  useEffect(()=>{
    setPostingConfirmation(false);setPostingError("");
    if(selectedJournalId){journalDetailRef.current?.scrollIntoView?.({block:"start",behavior:"smooth"});journalDetailRef.current?.focus?.({preventScroll:true});}
  },[selectedJournalId]);
  function openJournal(id:string,event?:any){journalReferenceRef.current=event?.currentTarget||null;setSelectedJournalId(id)}
  const selectedJournal=history.find(r=>r.id===selectedJournalId);
  const savedLines=Array.isArray(selectedJournal?.lines)?selectedJournal.lines:[];
  const [pl,setPl]=useState<any>(null);
  const [plFrom,setPlFrom]=useState(new Date().toISOString().slice(0,7)+"-01");
  const [plTo,setPlTo]=useState(new Date().toISOString().slice(0,10));
  const [plBranch,setPlBranch]=useState("");
  const [plError,setPlError]=useState("");
  async function loadProfitLoss(){
    const {data,error}=await (supabase as any).rpc("be_accounting_profit_loss_summary_v1",{p_from:plFrom||null,p_to:plTo||null,p_branch:plBranch||null});
    if(error||data?.ok===false){setPl(null);setPlError(error?.message||"Unable to load report.");}
    else {setPl(data);setPlError("");}
  }
  useEffect(()=>{if(tab==="profitloss")void loadProfitLoss()},[tab]);

  const [journalType,setJournalType]=useState<any>(null);
  const [branch,setBranch]=useState<any>({dimension_code:"YGN",name_en:"Yangon",name_mm:"ရန်ကုန်"});
  const [department,setDepartment]=useState<any>(null);
  const [costCenter,setCostCenter]=useState<any>(null);
  const [reference,setReference]=useState("");
  const [journal,setJournal]=useState({date:new Date().toISOString().slice(0,10),merchant_code:"",way_id:"",waybill_no:"",rider_employee_code:"",description:"",source_module:"MANUAL_ACCOUNTING"});
  const [lines,setLines]=useState<any[]>([
    {account:null,debit:"",credit:"",description:""},
    {account:null,debit:"",credit:"",description:""}
  ]);
  const [evidenceFile,setEvidenceFile]=useState<File|null>(null);
  const [evidenceId,setEvidenceId]=useState("");
  const [draftId,setDraftId]=useState("");

  const [asset,setAsset]=useState({asset_code:"",asset_name:"",category:"VEHICLE",acquisition_date:new Date().toISOString().slice(0,10),acquisition_cost:"",residual_value:"0",useful_life_months:"60",department_code:"",branch_code:"YGN",supplier_reference:""});
  const [openItem,setOpenItem]=useState({item_type:"AR",counterparty_type:"MERCHANT",counterparty_code:"",counterparty_name:"",document_reference:"",journal_reference:"",account_code:"113001",offset_account_code:"411001",amount:"",outstanding_amount:"",due_date:"",branch_code:"YGN",department_code:"FIN",cost_center_code:"CC-YGN-FIN01",source_module:"ACCOUNTING",way_id:"",merchant_code:"",status:"OPEN"});
  const [openAccount,setOpenAccount]=useState<any>(null);
  const [openOffset,setOpenOffset]=useState<any>(null);

  const debit=useMemo(()=>lines.reduce((s,l)=>s+Number(l.debit||0),0),[lines]);
  const credit=useMemo(()=>lines.reduce((s,l)=>s+Number(l.credit||0),0),[lines]);
  const balanced=debit>0&&Math.abs(debit-credit)<0.01&&lines.every(l=>l.account&&(Number(l.debit||0)>0)!==(Number(l.credit||0)>0));

  async function loadHistory(){
    try {
      const {data,error}=await (supabase as any).rpc("be_accounting_manual_journal_snapshot_v1",{p_limit:100});
      if(error||data?.ok===false)throw new Error(error?.message||data?.error||data?.message||"Unable to load journals.");
      if(!Array.isArray(data?.rows))throw new Error("Unable to load journals. Please refresh.");
      setHistory(data.rows);setHistoryError("");
    } catch(error:any){setHistoryError(error?.message||"Unable to load journals.");}
  }
  useEffect(()=>{void loadHistory()},[]);

  async function generateRef(){
    if(!journalType)return setMessage("Select Journal Type first.");
    const {data,error}=await (supabase as any).rpc("be_accounting_next_reference_v1",{p_journal_type:journalType.journal_type,p_branch:branch?.dimension_code||"YGN",p_date:journal.date});
    if(error||data?.ok===false)return setMessage(error?.message||data?.code||"Reference generation failed.");
    setReference(data.reference);setMessage("System-generated journal reference created.");
  }

  async function uploadEvidence(sourceReference=reference, sourceModule=journal.source_module){
    if(!evidenceFile)return "";
    const safe=evidenceFile.name.replace(/[^A-Za-z0-9._-]+/g,"_");
    const path=(reference||"UNREFERENCED")+"/"+crypto.randomUUID()+"-"+safe;
    const up=await supabase.storage.from("accounting-evidence").upload(path,evidenceFile,{upsert:false,contentType:evidenceFile.type||undefined});
    if(up.error)throw up.error;
    const reg=await (supabase as any).rpc("be_accounting_evidence_register_v1",{p_payload:{source_module:sourceModule,source_reference:sourceReference,journal_reference:reference||null,file_name:evidenceFile.name,mime_type:evidenceFile.type||null,storage_path:path,description:journal.description}});
    if(reg.error||reg.data?.ok===false)throw reg.error||new Error(reg.data?.code||"Evidence registration failed.");
    setEvidenceId(reg.data.id);return reg.data.id;
  }

  async function saveDraft(){
    if(!reference)return setMessage("Generate the system Journal Reference first.");
    if(!balanced)return setMessage("Journal must contain at least two valid lines and Total Debit must equal Total Credit.");
    setBusy(true);setMessage("");
    try{
      const eid=evidenceId||await uploadEvidence(reference);
      const {data,error}=await (supabase as any).rpc("be_accounting_manual_journal_save_v1",{p_payload:{
        id:draftId||null,journal_reference:reference,journal_type:journalType.journal_type,transaction_date:journal.date,
        branch_code:branch?.dimension_code||"YGN",department_code:department?.dimension_code||null,cost_center_code:costCenter?.dimension_code||null,
        merchant_code:journal.merchant_code||null,way_id:journal.way_id||null,waybill_no:journal.waybill_no||null,rider_employee_code:journal.rider_employee_code||null,
        source_module:journal.source_module,description:journal.description,evidence_id:eid||null,
        lines:lines.map(l=>({account_code:l.account.account_code,debit:Number(l.debit||0),credit:Number(l.credit||0),description:l.description||journal.description}))
      }});
      if(error||data?.ok===false)throw error||new Error(data?.code||"Draft save failed.");
      setDraftId(data.id);setMessage("Balanced journal saved as DRAFT. Maker-checker control applies before posting.");await loadHistory();
    }catch(e:any){setMessage(e?.message||"Draft save failed.");}
    finally{setBusy(false)}
  }

  async function postDraft(){
    if(!draftId)return setMessage("Save the journal as Draft first.");
    setBusy(true);
    const {data,error}=await (supabase as any).rpc("be_accounting_manual_journal_post_v1",{p_draft_id:draftId});
    if(error||data?.ok===false){setMessage(error?.message||data?.code||"Posting failed.");setBusy(false);return;}
    setMessage("Journal POSTED to General Ledger: "+data.journal_reference);setBusy(false);await loadHistory();
  }

  const selectedIsMaker=!!user?.id&&selectedJournal?.created_by===user.id;
  // Always expose draft review to signed-in users. The posting RPC is the
  // authoritative enforcer of role and maker-checker restrictions; a failed
  // optional role lookup must never make the review action disappear.
  const canApproveSelected=!!user?.id&&selectedJournal?.status==="DRAFT";
  async function postSelectedJournal(){
    if(!canApproveSelected||busy||historyError||!postingConfirmation)return;
    const id=selectedJournal.id;
    setBusy(true);setPostingError("");setPostingConfirmation(false);
    try{
      const {data,error}=await (supabase as any).rpc("be_accounting_manual_journal_post_v1",{p_draft_id:id});
      if(error||data?.ok===false)throw error||new Error(data?.code||"Posting failed.");
      if(data?.status!=="POSTED")throw new Error("Journal was not posted. Refresh the register before retrying.");
      setHistory(rows=>rows.map(row=>row.id===id?{...row,status:"POSTED"}:row));
      setMessage("Journal POSTED to General Ledger: "+(data.journal_reference||selectedJournal.journal_reference));
      await loadHistory();
    }catch(error:any){setPostingError(error?.message||"Posting failed. Refresh to verify the journal status before retrying.");}
    finally{setBusy(false)}
  }

  async function saveAsset(){
    setBusy(true);
    let payload:any={...asset};
    try{
      if(evidenceFile){
        const eid=await uploadEvidence(asset.asset_code||"ASSET","FIXED_ASSET");
        payload={...asset,metadata:{evidence_id:eid}};
      }
    }catch(e:any){setMessage(e?.message||"Asset evidence upload failed.");setBusy(false);return;}
    const {data,error}=await (supabase as any).rpc("be_accounting_register_asset_v1",{p_payload:payload});
    if(error||data?.ok===false)setMessage(error?.message||data?.code||"Asset save failed.");
    else setMessage("Asset "+data.asset_code+" registered in the fixed-asset backend.");
    setBusy(false);
  }

  async function saveOpenItem(){
    setBusy(true);
    let eid=evidenceId||"";
    try{
      if(evidenceFile&&!eid) eid=await uploadEvidence(openItem.document_reference||openItem.counterparty_name,openItem.item_type==="AR"?"ACCOUNTS_RECEIVABLE":"ACCOUNTS_PAYABLE");
    }catch(e:any){setMessage(e?.message||"AR/AP evidence upload failed.");setBusy(false);return;}
    const payload={...openItem,account_code:openAccount?.account_code||openItem.account_code,offset_account_code:openOffset?.account_code||openItem.offset_account_code,outstanding_amount:openItem.outstanding_amount||openItem.amount,evidence_id:eid||null};
    const {data,error}=await (supabase as any).rpc("be_accounting_open_item_upsert_v1",{p_payload:payload});
    if(error||data?.ok===false)setMessage(error?.message||data?.code||"AR/AP save failed.");
    else setMessage((payload.item_type==="AR"?"Accounts Receivable":"Accounts Payable")+" item saved to Supabase.");
    setBusy(false);
  }

  const updateLine=(i:number,patch:any)=>setLines(x=>x.map((l,n)=>n===i?{...l,...patch}:l));

  return <div className="space-y-5 p-2 text-[#eef8ff]">
    <section className="rounded-3xl border border-[#1a3a5c] bg-[#0b2236] p-6">
      <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between"><div><div className="text-[11px] font-black uppercase tracking-[.23em] text-[#f6b84b]">ACCOUNTING MASTER & TRANSACTION WORKBENCH</div><h1 className="mt-2 text-3xl font-black">Bilingual Accounting Codes / စာရင်းအကောင့်ကုဒ်များ</h1><p className="mt-2 text-sm text-[#8fb2c9]">Search by account code, English keyword or Myanmar keyword. Journal References are server-generated; users do not type formats manually.</p></div><button onClick={()=>void loadHistory()} className="flex h-11 items-center gap-2 rounded-xl border border-[#1a3a5c] bg-[#061524] px-4 font-black"><RefreshCw size={16}/>Refresh</button></div>
      {message&&<div className="mt-4 rounded-xl border border-[#1a3a5c] bg-[#061524] p-3 text-sm font-bold text-[#f6b84b]">{message}</div>}
    </section>

    <div className="flex flex-wrap gap-2 border-b border-[#1a3a5c] pb-3">
      {[["journal","Journal Entry / စာရင်းသွင်း"],["assets","Company Assets / ပိုင်ဆိုင်မှု"],["openitems","AR / AP"],["history","Journal Register"],["profitloss","Income / Expense / Profit"],["historicalfinance","Historical Expenses & MD Funding"]].map(([id,label])=><button key={id} onClick={()=>setTab(id)} className={"rounded-xl px-4 py-2.5 text-sm font-black "+(tab===id?"bg-[#f6b84b] text-[#061524]":"border border-[#1a3a5c] bg-[#0b2236]")}>{label}</button>)}
    </div>

    {tab==="journal"&&<div className="grid gap-5 xl:grid-cols-[1.15fr_.85fr]">
      <section className="rounded-3xl border border-[#1a3a5c] bg-[#0b2236] p-5">
        <h2 className="flex items-center gap-2 font-black"><BookOpen size={18} className="text-[#38bdf8]"/>Accounting Entry / စာရင်းသွင်းခြင်း</h2>
        <div className="mt-4 grid gap-3 md:grid-cols-3">
          <label className="text-xs font-bold text-[#9cc2d9]"><span className="mb-1 block">Transaction Date / ရက်စွဲ</span><input type="date" value={journal.date} onChange={e=>{setJournal({...journal,date:e.target.value});setReference("")}} className={input}/></label>
          <label className="text-xs font-bold text-[#9cc2d9]"><span className="mb-1 block">Journal Type / စာရင်းအမျိုးအစား</span><SearchMaster kind="JOURNAL" value={journalType} onSelect={r=>{setJournalType(r);setReference("")}} placeholder="Type COD, cash, ငွေသား, JV..."/></label>
          <label className="text-xs font-bold text-[#9cc2d9]"><span className="mb-1 block">Branch / ရုံးခွဲ</span><SearchMaster kind="BRANCH" value={branch} onSelect={r=>{setBranch(r);setReference("")}} placeholder="YGN / Yangon / ရန်ကုန်"/></label>
          <label className="text-xs font-bold text-[#9cc2d9]"><span className="mb-1 block">Department / ဌာန</span><SearchMaster kind="DEPARTMENT" value={department} onSelect={setDepartment} placeholder="Finance / စာရင်း / OPS..."/></label>
          <label className="text-xs font-bold text-[#9cc2d9]"><span className="mb-1 block">Cost Center / ကုန်ကျစရိတ်ဌာန</span><SearchMaster kind="COST_CENTER" value={costCenter} onSelect={setCostCenter} placeholder="Type cost center..."/></label>
          <div className="text-xs font-bold text-[#9cc2d9]"><span className="mb-1 block">Journal Reference / စာရင်းရည်ညွှန်း</span><div className="flex gap-2"><input readOnly value={reference} placeholder="System generated" className={input}/><button type="button" onClick={()=>void generateRef()} className="rounded-xl bg-[#38bdf8] px-3 font-black text-[#061524]">Generate</button></div></div>
          {[["merchant_code","Merchant / Merchant"],["way_id","Way ID"],["waybill_no","Waybill"],["rider_employee_code","Rider / Employee"],["source_module","Source Module"]].map(([k,l])=><label key={k} className="text-xs font-bold text-[#9cc2d9]"><span className="mb-1 block">{l}</span><input value={journal[k]} onChange={e=>setJournal({...journal,[k]:e.target.value})} className={input}/></label>)}
          <label className="md:col-span-3 text-xs font-bold text-[#9cc2d9]"><span className="mb-1 block">Description / အကြောင်းအရာ</span><input value={journal.description} onChange={e=>setJournal({...journal,description:e.target.value})} className={input}/></label>
        </div>

        <div className="mt-5 space-y-3"><div className="flex items-center justify-between"><h3 className="font-black">Journal Lines / စာရင်းလိုင်းများ</h3><button onClick={()=>setLines([...lines,{account:null,debit:"",credit:"",description:""}])} className="flex h-9 items-center gap-1 rounded-lg border border-[#1a3a5c] px-3 text-xs font-black"><Plus size={14}/>Add Line</button></div>
          {lines.map((l,i)=><div key={i} className="grid gap-2 rounded-2xl border border-[#1a3a5c] bg-[#061524] p-3 md:grid-cols-[2fr_1fr_1fr_2fr_auto]">
            <div><SearchMaster kind="ACCOUNT" value={l.account} onSelect={r=>updateLine(i,{account:r})} placeholder="Type 111, cash, ငွေသား, merchant, rider..."/><div className="mt-1 text-xs font-semibold text-amber-200">Account Type: {accountClassification(l.account)}</div></div>
            <input type="number" min="0" placeholder="Debit" value={l.debit} onChange={e=>updateLine(i,{debit:e.target.value,credit:e.target.value?"" : l.credit})} className={input}/>
            <input type="number" min="0" placeholder="Credit" value={l.credit} onChange={e=>updateLine(i,{credit:e.target.value,debit:e.target.value?"" : l.debit})} className={input}/>
            <input placeholder="Line description" value={l.description} onChange={e=>updateLine(i,{description:e.target.value})} className={input}/>
            <button onClick={()=>setLines(lines.filter((_,n)=>n!==i))} disabled={lines.length<=2} className="h-11 rounded-xl border border-rose-500/30 px-3 text-rose-300 disabled:opacity-30"><Trash2 size={15}/></button>
          </div>)}
        </div>

        <div className="mt-4 grid gap-3 md:grid-cols-3"><div className="rounded-xl bg-[#061524] p-3"><div className="text-xs text-[#8fb2c9]">Total Debit</div><div className="font-black text-emerald-300">{money(debit)}</div></div><div className="rounded-xl bg-[#061524] p-3"><div className="text-xs text-[#8fb2c9]">Total Credit</div><div className="font-black text-emerald-300">{money(credit)}</div></div><div className="rounded-xl bg-[#061524] p-3"><div className="text-xs text-[#8fb2c9]">Balance Status</div><div className={"font-black "+(balanced?"text-emerald-300":"text-rose-300")}>{balanced?"BALANCED":"NOT BALANCED"}</div></div></div>
        <label className="mt-4 block text-xs font-bold text-[#9cc2d9]"><span className="mb-1 block">Attachment / Evidence / ပူးတွဲစာရွက်စာတမ်း</span><input type="file" accept="image/*,.pdf" onChange={e=>setEvidenceFile(e.target.files?.[0]||null)} className="w-full rounded-xl border border-[#1a3a5c] bg-[#061524] p-3"/></label>
        <div className="mt-4 flex flex-wrap gap-2"><button onClick={()=>void saveDraft()} disabled={busy||!balanced||!reference} className="flex h-11 items-center gap-2 rounded-xl bg-[#f6b84b] px-5 font-black text-[#061524] disabled:opacity-40"><Save size={16}/>Save Draft</button>{canPost&&<button onClick={()=>void postDraft()} disabled={busy||!draftId} className="flex h-11 items-center gap-2 rounded-xl bg-emerald-500 px-5 font-black text-[#061524] disabled:opacity-40"><Send size={16}/>Approve & Post</button>}</div>
      </section>
      <section className="rounded-3xl border border-[#1a3a5c] bg-[#0b2236] p-5"><h2 className="font-black">Input Principle</h2><div className="mt-4 space-y-2 text-sm text-[#9cc2d9]"><div className="rounded-xl bg-[#061524] p-3">Type <b>cash</b>, <b>ငွေသား</b>, or <b>111</b> to find cash accounts.</div><div className="rounded-xl bg-[#061524] p-3">Type <b>merchant</b> to find Merchant AR, Advances and Payables.</div><div className="rounded-xl bg-[#061524] p-3">Journal number is read-only and generated as <b>TYPE-YYYYMMDD-BRANCH-SEQUENCE</b>.</div><div className="rounded-xl bg-[#061524] p-3">Attachments are stored in the private Accounting Evidence vault.</div><div className="rounded-xl bg-[#061524] p-3">Non-Superadmin makers cannot post their own draft; maker-checker is enforced in Supabase.</div></div></section>
    </div>}

    {tab==="assets"&&<section className="rounded-3xl border border-[#1a3a5c] bg-[#0b2236] p-5"><h2 className="flex items-center gap-2 font-black"><Landmark size={18} className="text-[#38bdf8]"/>Company Asset Register / ကုမ္ပဏီပိုင်ဆိုင်မှု</h2><div className="mt-4 grid gap-3 md:grid-cols-3">{[["asset_code","Asset Code"],["asset_name","Asset Name"],["category","Category"],["acquisition_date","Acquisition Date"],["acquisition_cost","Acquisition Cost"],["residual_value","Residual Value"],["useful_life_months","Useful Life (Months)"],["department_code","Department"],["branch_code","Branch"],["supplier_reference","Supplier / Invoice Reference"]].map(([k,l])=><label key={k} className="text-xs font-bold text-[#9cc2d9]"><span className="mb-1 block">{l}</span><input type={k==="acquisition_date"?"date":k.includes("cost")||k.includes("value")||k.includes("months")?"number":"text"} value={asset[k]} onChange={e=>setAsset({...asset,[k]:e.target.value})} className={input}/></label>)}</div><label className="mt-4 block text-xs font-bold text-[#9cc2d9]"><span className="mb-1 block">Asset Purchase / Ownership Evidence</span><input type="file" accept="image/*,.pdf" onChange={e=>setEvidenceFile(e.target.files?.[0]||null)} className="w-full rounded-xl border border-[#1a3a5c] bg-[#061524] p-3"/></label><button onClick={()=>void saveAsset()} disabled={busy||!asset.asset_code||!asset.asset_name||!asset.acquisition_cost} className="mt-4 flex h-11 items-center gap-2 rounded-xl bg-[#f6b84b] px-5 font-black text-[#061524] disabled:opacity-40"><Archive size={16}/>Save Asset + Evidence to Supabase</button></section>}

    {tab==="openitems"&&<section className="rounded-3xl border border-[#1a3a5c] bg-[#0b2236] p-5"><h2 className="font-black">Accounts Receivable / Payable</h2><div className="mt-4 grid gap-3 md:grid-cols-3">
      <label className="text-xs font-bold text-[#9cc2d9]"><span className="mb-1 block">Type</span><select value={openItem.item_type} onChange={e=>{const type=e.target.value;setOpenItem({...openItem,item_type:type,account_code:type==="AR"?"113001":"211001"});setOpenAccount(null)}} className={input}><option value="AR">Accounts Receivable / ရရန်</option><option value="AP">Accounts Payable / ပေးရန်</option></select></label>
      {[["counterparty_type","Counterparty Type"],["counterparty_code","Counterparty Code"],["counterparty_name","Counterparty Name"],["document_reference","Invoice / Document Reference"],["journal_reference","Journal Reference"],["amount","Amount"],["due_date","Due Date"],["branch_code","Branch"],["department_code","Department"],["cost_center_code","Cost Center"],["way_id","Way ID"],["merchant_code","Merchant Code"]].map(([k,l])=><label key={k} className="text-xs font-bold text-[#9cc2d9]"><span className="mb-1 block">{l}</span><input type={k==="amount"?"number":k==="due_date"?"date":"text"} value={openItem[k]} onChange={e=>setOpenItem({...openItem,[k]:e.target.value})} className={input}/></label>)}
      <label className="text-xs font-bold text-[#9cc2d9]"><span className="mb-1 block">AR / AP Account</span><SearchMaster kind="ACCOUNT" value={openAccount} onSelect={r=>{setOpenAccount(r);setOpenItem({...openItem,account_code:r.account_code})}} placeholder="Type merchant, payable, receivable..."/></label>
      <label className="text-xs font-bold text-[#9cc2d9]"><span className="mb-1 block">Offset Account</span><SearchMaster kind="ACCOUNT" value={openOffset} onSelect={r=>{setOpenOffset(r);setOpenItem({...openItem,offset_account_code:r.account_code})}} placeholder="Type revenue / expense account..."/></label>
    </div><label className="mt-4 block text-xs font-bold text-[#9cc2d9]"><span className="mb-1 block">Invoice / Bill / Supporting Evidence</span><input type="file" accept="image/*,.pdf" onChange={e=>setEvidenceFile(e.target.files?.[0]||null)} className="w-full rounded-xl border border-[#1a3a5c] bg-[#061524] p-3"/></label><button onClick={()=>void saveOpenItem()} disabled={busy||!openItem.counterparty_name||!openItem.amount} className="mt-4 flex h-11 items-center gap-2 rounded-xl bg-[#38bdf8] px-5 font-black text-[#061524] disabled:opacity-40"><Save size={16}/>Save {openItem.item_type} + Evidence</button></section>}

    {tab==="profitloss"&&<section className="rounded-3xl border border-[#1a3a5c] bg-[#0b2236] p-5">
  <h2 className="text-lg font-black">Income, Expenses &amp; Net Profit</h2>
  <p className="mt-1 text-xs text-[#9cc2d9]">MMK. Posted journal lines only. Drafts excluded.</p>
  <div className="mt-4 flex flex-wrap items-end gap-3">
    <label className="text-xs">From<input type="date" value={plFrom} onChange={e=>setPlFrom(e.target.value)} className={input}/></label>
    <label className="text-xs">To<input type="date" value={plTo} onChange={e=>setPlTo(e.target.value)} className={input}/></label>
    <label className="text-xs">Branch<input value={plBranch} onChange={e=>setPlBranch(e.target.value.toUpperCase())} placeholder="All branches" className={input}/></label>
    <button onClick={()=>void loadProfitLoss()} className="rounded-xl bg-[#38bdf8] px-5 py-3 font-bold text-[#061524]">Refresh Report</button>
  </div>
  {plError&&<p className="mt-4 text-rose-300">{plError}</p>}
  {pl&&<><div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
    {([["Revenue",pl.revenue],["Direct Costs / COGS",pl.cogs],["Operating Expenses",pl.expenses],["Gross Profit",pl.gross_profit],["Net Profit",pl.net_profit]] as any[]).map(([label,amount])=><div key={label} className="rounded-xl bg-[#061524] p-4"><p className="text-xs text-[#9cc2d9]">{label}</p><p className="mt-2 text-lg font-black text-white">{money(amount)}</p></div>)}
  </div><p className="mt-3 text-xs text-[#9cc2d9]">{pl.classified_line_count===0?"No posted income or expense journals in this period. Draft entries are not counted.":String(pl.classified_line_count)+" classified journal lines included."}</p></>}
</section>}
    {tab==="historicalfinance"&&<HistoricalFinanceRegister/>}
    {tab==="history"&&<section className="rounded-3xl border border-[#1a3a5c] bg-[#0b2236] p-5">
      <h2 className="font-black">Manual Journal Register</h2>
      <p className="mt-1 text-xs text-[#9cc2d9]">Select a journal reference to view its saved debit and credit lines. Drafts are not posted to the General Ledger or included in profit reports. Approvers: open a DRAFT, review its lines, then choose Approve &amp; Post journal.</p>
      {historyError&&<p role="alert" className="mt-4 text-rose-300">Journal refresh failed: {historyError}{history.length>0&&" Showing previously loaded records."}</p>}
      <div className="mt-4 hidden max-h-[700px] overflow-auto lg:block"><table className="w-full min-w-[1100px] text-left text-xs"><thead className="sticky top-0 bg-[#061524] text-[#8fb2c9]"><tr><th className="p-3">Date</th><th>Journal Ref</th><th>Type</th><th>Description</th><th>Branch</th><th>Status</th><th>Created</th><th>Posted</th></tr></thead><tbody>{history.map((r:any)=><tr key={r.id} className="border-t border-[#1a3a5c]/60"><td className="p-3">{r.transaction_date}</td><td><button type="button" onClick={event=>openJournal(r.id,event)} aria-expanded={selectedJournalId===r.id} aria-controls="journal-register-detail" className="py-3 text-left font-mono font-black text-[#38bdf8] underline underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#f6b84b]">{r.journal_reference}</button></td><td>{r.journal_type}</td><td>{r.description||"-"}</td><td>{r.branch_code}</td><td>{r.status}</td><td>{r.created_at?new Date(r.created_at).toLocaleString():"-"}</td><td>{r.posted_at?new Date(r.posted_at).toLocaleString():"-"}</td></tr>)}</tbody></table>{!history.length&&!historyError&&<div className="p-10 text-center text-[#6f91aa]">No manual journal records.</div>}</div>
      <div className="mt-4 space-y-3 lg:hidden" aria-label="Journal register cards">
        {history.map((r:any)=><article key={r.id} className="min-w-0 rounded-xl border border-[#1a3a5c] bg-[#061524] p-3">
          <button type="button" onClick={event=>openJournal(r.id,event)} aria-expanded={selectedJournalId===r.id} aria-controls="journal-register-detail" className="min-h-11 w-full break-all text-left font-mono font-black text-[#38bdf8] underline underline-offset-4">{r.journal_reference}</button>
          <p className="mt-1 break-words text-sm">{r.description||"No description"}</p><p className="mt-2 text-xs text-[#9cc2d9]">{r.transaction_date} · {r.branch_code} · {r.status}</p>
          <button type="button" onClick={event=>openJournal(r.id,event)} className="mt-3 min-h-11 rounded-lg border border-[#38bdf8]/40 px-3 text-sm font-bold text-[#38bdf8]">Review journal</button>
        </article>)}
        {!history.length&&!historyError&&<p className="py-5 text-sm text-[#9cc2d9]">No manual journal records.</p>}
      </div>
      {selectedJournal&&<section id="journal-register-detail" ref={journalDetailRef} tabIndex={-1} aria-label="Saved journal details" className="mt-5 scroll-mt-4 rounded-2xl border border-[#1a3a5c] bg-[#061524] p-4">
        <div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="font-mono font-black text-[#38bdf8]">{selectedJournal.journal_reference}</h3><p className="mt-2 text-sm">{selectedJournal.description||"No description"}</p><p className="mt-2 text-xs text-[#9cc2d9]">{selectedJournal.transaction_date} · {selectedJournal.branch_code} · {selectedJournal.status}</p></div><button type="button" disabled={busy} onClick={()=>{journalReferenceRef.current?.focus();setSelectedJournalId(null)}} className="rounded-lg border border-[#1a3a5c] px-3 py-2 text-xs">Close details</button></div>
        {selectedJournal.status==="DRAFT"&&<p className="mt-3 text-sm text-[#f6b84b]">Draft — not posted to the General Ledger. Maker-checker approval is required before posting.</p>}
        <div className="mt-4 overflow-auto"><table className="w-full min-w-[650px] text-left text-sm"><thead className="text-xs text-[#9cc2d9]"><tr><th className="p-3">Account Code</th><th className="p-3">Line Description</th><th className="p-3 text-right">Debit</th><th className="p-3 text-right">Credit</th></tr></thead><tbody>{savedLines.map((line:any,index:number)=><tr key={index} className="border-t border-[#1a3a5c]"><td className="p-3 font-mono">{line.account_code||"-"}</td><td className="p-3">{line.description||"-"}</td><td className="p-3 text-right">{money(line.debit)}</td><td className="p-3 text-right">{money(line.credit)}</td></tr>)}</tbody><tfoot className="border-t border-[#1a3a5c] font-black"><tr><th colSpan={2} className="p-3">Total</th><td className="p-3 text-right">{money(savedLines.reduce((sum:number,line:any)=>sum+Number(line.debit||0),0))}</td><td className="p-3 text-right">{money(savedLines.reduce((sum:number,line:any)=>sum+Number(line.credit||0),0))}</td></tr></tfoot></table></div>
        {postingError&&<p role="alert" className="mt-4 break-words text-sm text-rose-300">{postingError}</p>}
        {selectedJournal.status==="POSTED"&&<p role="status" className="mt-4 text-sm text-emerald-300">Posted to the General Ledger. No further approval is needed.</p>}
        {selectedJournal.status==="DRAFT"&&<div className="mt-4 space-y-3 border-t border-[#1a3a5c] pt-4">
          {!canPost&&<p className="text-sm text-[#9cc2d9]">Posting requires an authorized Accountant, Admin or Superadmin account. The server will verify your permissions.</p>}
          {canPost&&selectedIsMaker&&!["superadmin","super_admin"].includes(role)&&<p className="text-sm text-[#f6b84b]">You created this draft. A different authorized approver must post it.</p>}
          {canApproveSelected&&!postingConfirmation&&<button type="button" disabled={busy||!!historyError||!savedLines.length} onClick={()=>setPostingConfirmation(true)} className="min-h-11 w-full rounded-xl bg-emerald-500 px-5 py-3 font-black text-[#061524] disabled:opacity-40 sm:w-auto">Approve &amp; Post journal</button>}
          {canApproveSelected&&postingConfirmation&&<div role="group" aria-label="Confirm journal posting" className="rounded-xl border border-amber-400/40 p-3">
            <p className="break-words text-sm">Post {selectedJournal.journal_reference} to the General Ledger? Confirm that you have reviewed the debit and credit lines above.</p>
            <div className="mt-3 flex flex-wrap gap-3"><button type="button" disabled={busy||!!historyError} onClick={()=>void postSelectedJournal()} className="min-h-11 rounded-xl bg-emerald-500 px-4 font-black text-[#061524] disabled:opacity-40">Confirm posting</button><button type="button" disabled={busy} onClick={()=>setPostingConfirmation(false)} className="min-h-11 rounded-xl border border-[#1a3a5c] px-4">Cancel</button></div>
          </div>}
          {busy&&<p role="status" className="text-sm text-[#9cc2d9]">Posting journal…</p>}
        </div>}
        {!savedLines.length&&<p className="mt-3 text-sm text-[#9cc2d9]">No saved lines returned for this journal.</p>}
      </section>}
    </section>}
  </div>;
}
