import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Ellipsis, Info, KeyRound, Pencil, RefreshCw, Search, UserPlus } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';

type Props = {workforceType?:'rider'|'driver'|'helper';workforceCode?:string;branchCode?:string;merchantCode?:string;employeeCode?:string;name?:string;email?:string;phone?:string;defaultOpen?:boolean;heading?:string;workspaceNavigation?:ReactNode};
type Account = {user_id?:string;auth_user_id:string|null;full_name:string;email:string;phone_number?:string;role_code?:string;role?:string;status:string;active?:boolean;is_active?:boolean;worker_code?:string};
const administrators=new Set(['admin','superadmin','super-admin','app-owner','sys']);
const roles=['rider','driver','helper','customer-service','data-entry','warehouse','dispatch','supervisor','finance','marketing','business-development','branch-manager'];
const inputClass='w-full rounded-lg border border-[#1a3a5c] bg-[#061524] p-2 text-sm';
const buttonClass='rounded-lg border border-[#1a3a5c] px-3 py-2 text-xs font-bold disabled:opacity-50';

type MerchantOption = {
 merchant_code: string;
 merchant_name: string;
 phone_primary?: string | null;
 phone_secondary?: string | null;
 email?: string | null;
 status?: string | null;
};

function generateTemporaryPassword() {
 const bytes = crypto.getRandomValues(new Uint8Array(12));
 return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('') + 'Aa@';
}

const statusLabels = { all: 'All accounts', active: 'Active', blocked: 'Blocked', unassigned: 'Unassigned' } as const;
type AccountFilter = keyof typeof statusLabels;
const statusColors = { active: 'text-emerald-300', blocked: 'text-amber-300', unassigned: 'text-[#9bb3c7]' };
const pageSize = 8;

function accountStatus(account: Account): Exclude<AccountFilter, 'all'> {
 const status = account.status?.toLowerCase();
 if (!account.auth_user_id || status === 'unassigned') return 'unassigned';
 return account.active !== false && account.is_active !== false && ['active', 'enabled'].includes(status) ? 'active' : 'blocked';
}


export default function AccountAccessPanel({merchantCode,employeeCode,workforceType,workforceCode,branchCode='',name='',email='',phone='',defaultOpen=false,heading='Account Management',workspaceNavigation}:Props){
 const {role}=useAuth();const allowed=administrators.has(String(role||'').toLowerCase().replace(/[ _]+/g,'-'));
 const [open,setOpen]=useState(defaultOpen),[rows,setRows]=useState<Account[]>([]),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[editing,setEditing]=useState<Account|null>(null),[creating,setCreating]=useState(false);
 const [form,setForm]=useState({full_name:name,email,phone,password:'',role:merchantCode?'merchant':workforceType||'rider',branch_code:branchCode,link_type:merchantCode?'merchant':'employee',link_code:merchantCode||employeeCode||''});
 const [search,setSearch]=useState('');
 const [filter,setFilter]=useState<AccountFilter>('all');
 const [page,setPage]=useState(0);
 const [selectedAccountId,setSelectedAccountId]=useState<string>();
 const workspace=defaultOpen&&!merchantCode&&!employeeCode&&!workforceCode;
 const [merchants,setMerchants]=useState<MerchantOption[]>([]);
 const [merchantLoad,setMerchantLoad]=useState<'loading'|'ready'|'error'>('loading');
 const [merchantRetry,setMerchantRetry]=useState(0);
 const [showPassword,setShowPassword]=useState(false);
 const [newWorkforce,setNewWorkforce]=useState(false);
 const workforceLink=['rider','driver','helper'].includes(form.link_type) && !merchantCode && !employeeCode && !workforceCode;
 const selectingMerchant=allowed&&open&&creating&&!merchantCode&&!employeeCode&&!workforceCode&&form.link_type==='merchant';
 const creatingMerchant=creating&&(Boolean(merchantCode)||selectingMerchant);
 const pending=useRef(false),generation=useRef(0);
 const formHeading=useRef<HTMLHeadingElement>(null);
 const scope=workforceCode&&workforceType?{workforce_type:workforceType,workforce_code:workforceCode}:merchantCode?{merchant_code:merchantCode}:employeeCode?{employee_code:employeeCode}:{};
 async function request(body:Record<string,unknown>){
  const {data,error}=await supabase.functions.invoke('be-admin-accounts',{body});
  if(error){let detail='';try{const context=(error as any).context;if(context?.json)detail=(await context.json()).error||'';}catch{}throw new Error(detail||error.message||'Account service unavailable.');}
  if(!data?.success)throw new Error(data?.error||'Account action failed.');return data;
 }
 async function load(){
  if(pending.current)return;setBusy(true);setMessage('');const current=++generation.current;
  try{const data=await request({action:'list_accounts',...scope});if(current===generation.current)setRows(data.rows||[]);}
  catch(error:any){if(current===generation.current)setMessage(error?.message||'Unable to load login access.');}
  finally{if(current===generation.current)setBusy(false);}
 }
 useEffect(()=>{if(open&&allowed)void load();return()=>{generation.current++;};},[open,allowed,merchantCode,employeeCode,workforceType,workforceCode]);
 useEffect(()=>{if(creating||editing)formHeading.current?.focus();},[creating,editing]);
 useEffect(()=>{
  if(!selectingMerchant)return;
  let current=true;
  setMerchantLoad('loading');
  async function loadMerchants(){
   try{
    const {data,error}=await supabase.rpc('be_get_merchant_options',{p_include_inactive:false});
    const result=data as {ok?:boolean;merchants?:MerchantOption[]}|null;
    if(error||!result?.ok||!Array.isArray(result.merchants))throw new Error('Merchant master unavailable.');
    if(!current)return;
    setMerchants(result.merchants.filter(merchant=>
     merchant&&merchant.status?.trim().toUpperCase()==='ACTIVE'&&
     /^[A-Z][A-Z0-9]{1,2}$/.test(merchant.merchant_code)&&
     !['BBB','BLK','GEN'].includes(merchant.merchant_code)
    ).sort((a,b)=>a.merchant_name.localeCompare(b.merchant_name)||a.merchant_code.localeCompare(b.merchant_code)));
    setMerchantLoad('ready');
   }catch{
    if(current)setMerchantLoad('error');
   }
  }
  void loadMerchants();
  return()=>{current=false;};
 },[selectingMerchant,merchantRetry]);

 function selectMerchant(code:string){
  const merchant=merchants.find(option=>option.merchant_code===code);
  const password=merchant?generateTemporaryPassword():'';
  setShowPassword(false);
  setForm(current=>({...current,link_code:merchant?.merchant_code||'',full_name:merchant?.merchant_name||'',
   phone:merchant?.phone_primary||merchant?.phone_secondary||'',email:merchant?.email||'',password}));
 }

 async function mutate(body:Record<string,unknown>){
  if(pending.current)return;pending.current=true;setBusy(true);setMessage('');
  try{const data=await request(body);setMessage(data.message||'Login access updated.');setEditing(null);setCreating(false);setForm(f=>({...f,password:''}));setShowPassword(false);const refreshed=await request({action:'list_accounts',...scope});setRows(refreshed.rows||[]);}
  catch(error:any){setMessage(error?.message||'Login action failed. Please retry.');}
  finally{pending.current=false;setBusy(false);}
 }
 async function createLogin(){
  if(pending.current)return;
  const code=workforceLink?form.link_code.trim().toUpperCase():form.link_code.trim();
  const branch=form.branch_code.trim().toUpperCase();
  if(workforceLink&&newWorkforce){
   pending.current=true;setBusy(true);setMessage('');
   try{
    const {data:office,error:officeError}=await supabase.from('be_branch_offices').select('branch_code,status').eq('branch_code',branch).maybeSingle();
    if(officeError||!office||String(office.status).toUpperCase()!=='ACTIVE')throw new Error('Select a valid active branch code before creating the workforce master.');
    const {data,error}=await supabase.rpc('be_supervisor_workforce_master_upsert_v1',{p_payload:{workforce_type:form.link_type.toUpperCase(),workforce_code:code,workforce_name:form.full_name.trim(),status:'ACTIVE',phone:form.phone,branch_code:branch,record_action:'CREATE'}});
    const result=data as {ok?:boolean;code?:string}|null;
    if(error||!result?.ok)throw new Error(error?.message||result?.code||'Workforce master creation failed.');
    setNewWorkforce(false);
    setForm(current=>({...current,link_code:code,branch_code:branch}));
   }catch(error:any){setMessage(error?.message||'Workforce master could not be created.');return;}
   finally{pending.current=false;setBusy(false);}
  }
  const linked=workforceCode&&workforceType?{workforce_type:workforceType,workforce_code:workforceCode}:merchantCode?{merchant_code:merchantCode}:employeeCode?{employee_code:employeeCode}:form.link_type==='merchant'?{merchant_code:code}:workforceLink?{workforce_type:form.link_type,workforce_code:code}:{employee_code:code};
  await mutate({action:'create_account',...linked,full_name:form.full_name.trim(),email:form.email.trim(),phone:form.phone,password:form.password,role:('merchant_code'in linked)?'merchant':workforceType||(workforceLink?form.link_type:form.role),branch_code:branch});
 }
 if(!allowed)return defaultOpen?<p className="rounded-xl border border-[#1a3a5c] p-4 text-sm text-[#9cc2d9]">Login access is managed by an authorized administrator. Merchant and employee master records are managed from their respective screens.</p>:null;
 const counts={all:rows.length,active:0,blocked:0,unassigned:0};
 for(const account of rows) counts[accountStatus(account)]++;
 const query=search.trim().toLowerCase();
 const matchingRows=workspace?rows.filter(account=>
  (filter==='all'||filter===accountStatus(account))&&
  [account.full_name,account.email,account.role_code,account.role,account.worker_code,account.auth_user_id,account.user_id]
   .some(value=>String(value??'').toLowerCase().replace(/[_-]/g,' ').includes(query.replace(/[_-]/g,' ')))
 ):rows;
 const lastPage=Math.max(0,Math.ceil(matchingRows.length/pageSize)-1);
 const shownPage=Math.min(page,lastPage);
 const shownRows=workspace?matchingRows.slice(shownPage*pageSize,(shownPage+1)*pageSize):matchingRows;
 const accountKey=(account: Account)=>account.auth_user_id||account.user_id||account.email;
 const selectedAccount=shownRows.find(account=>accountKey(account)===selectedAccountId)||shownRows[0];

 function openAccount(account: Account){
  setEditing(account);
  setCreating(false);
  setShowPassword(false);
  setForm(current=>({...current,full_name:account.full_name||'',phone:account.phone_number||'',password:''}));
 }

 return <>
  {workspace&&<header className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#244568] bg-gradient-to-br from-[#0a1628] to-[#183a61] p-4">
   <div>
    <h1 className="be-workflow-title">{heading}</h1>
    <p className="mt-2 text-sm text-[#a2bacd]">Manage linked sign-in accounts, passwords and login access.</p>
   </div>
   <dl className="grid w-full grid-cols-3 divide-x divide-[#21485f] sm:w-auto rounded-xl border border-[#21485f] bg-[#0a2132]">
    {([['Total accounts',counts.all],['Active',counts.active],['Needs review',counts.unassigned]] as const).map(([label,count])=>
     <div key={label} className="min-w-0 px-2 py-2 sm:px-4"><dt className="text-xs font-medium text-[#9bb3c7]">{label}</dt><dd className="text-xl font-bold text-white">{count}</dd></div>
    )}
   </dl>
  </header>}
  {workspace && workspaceNavigation}
  <section id={workspace ? "linked-sign-in-accounts" : undefined} tabIndex={workspace ? -1 : undefined} className={workspace?'be-operations-target rounded-xl border border-[#1d405b] bg-[#0a2132] text-[#eef8ff]':'mt-3 rounded-xl border border-[#1a3a5c] bg-[#0b2236] p-3 text-[#eef8ff]'}>
   {!workspace&&<button type="button" className={buttonClass} onClick={()=>setOpen(value=>!value)} aria-expanded={open}>{open?'Hide login access':'Login access'}</button>}
   {open&&<div className={workspace?'px-4 pb-4 sm:px-5':'mt-3 space-y-3'}>
    <div className="flex flex-wrap items-end justify-between gap-3 py-4">
     {workspace&&<div><h2 className="text-base font-bold text-white">Linked sign-in accounts</h2><p className="mt-1 text-xs text-[#9bb3c7]">Find an account and manage its access.</p></div>}
     <div className="flex min-w-0 flex-1 basis-full flex-wrap items-center justify-start gap-2 lg:basis-auto lg:justify-end">
      {workspace&&<label className="relative min-w-0 flex-1 basis-full sm:basis-auto sm:max-w-lg">
       <Search size={16} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#80a8c3]"/>
       <input aria-label="Search accounts" placeholder="Search by name, email, role, or ID" className="w-full rounded-lg border border-[#28506b] bg-[#091d2d] py-2.5 pl-9 pr-3 text-sm placeholder:text-[#8ba7bd]" value={search} onChange={event=>{setSearch(event.target.value);setPage(0);}}/>
      </label>}
      <button type="button" disabled={busy} className={buttonClass+' inline-flex items-center gap-2 bg-[#0d2b41]'} onClick={()=>void load()}><RefreshCw size={15} aria-hidden="true"/>Refresh logins</button>
      <button type="button" disabled={pending.current||Boolean(!workspace&&(merchantCode||employeeCode||workforceCode)&&rows.length)} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-[#f2bf59] px-4 py-2 text-sm font-bold text-[#071725] hover:bg-[#ffd383] disabled:opacity-50" onClick={()=>{setCreating(true);setEditing(null);setMessage('');setShowPassword(false);setNewWorkforce(false);
       const password=merchantCode?generateTemporaryPassword():'';
       setForm(current=>({...current,link_type:merchantCode?'merchant':'employee',link_code:merchantCode||employeeCode||'',full_name:name,email,phone,password}));}}><UserPlus size={17} aria-hidden="true"/>{workspace?'Create account':'Create login'}</button>
     </div>
    </div>
    {workspace&&<div className="flex flex-wrap items-center justify-between gap-2 border-y border-[#19394f] py-3">
     <div className="flex flex-wrap gap-2" aria-label="Login status filters">
      {(Object.keys(statusLabels) as AccountFilter[]).map(value=><button key={value} type="button" aria-pressed={filter===value} className={buttonClass+' rounded-full '+(filter===value?'border-[#997b46] bg-[#443721] text-[#f7d282]':'border-[#26516b] text-[#a7c1d3]')} onClick={()=>{setFilter(value);setPage(0);}}>{statusLabels[value]} · {counts[value]}</button>)}
     </div>
     <span className="text-xs text-[#9bb3c7]">{matchingRows.length} {matchingRows.length===1?'account':'accounts'}</span>
    </div>}
    <p className="my-3 flex items-start gap-2 text-xs text-[#bbd5e6]"><Info size={15} className="shrink-0 text-sky-300" aria-hidden="true"/>Removing login access keeps the linked employee, merchant and operational history.</p>
    {message&&<p role="status" className="my-3 rounded-lg border border-[#f6b84b]/40 p-3 text-sm text-[#f6b84b]">{message}</p>}
    {busy&&<p className="my-3 text-xs" aria-live="polite">Updating login access…</p>}
    {!busy&&!shownRows.length&&<p className="my-4 text-sm text-[#a2bacd]">{rows.length?'No accounts match your filters.':'No linked login accounts found.'}</p>}
   {(creating||editing)&&<div className="my-4 space-y-4 rounded-xl border border-[#4ea8de]/50 bg-[#0d283d] p-4 sm:p-5">
    <h3 ref={formHeading} tabIndex={-1} className="font-bold">{creating?'Create linked login':'Edit login access'}</h3>
    {creating&&<p className="text-sm text-[#a2bacd]">Link a saved employee, merchant, rider, driver or helper, or create a new workforce master and its login.</p>}
    <div className="grid gap-3 md:grid-cols-2">
     {creating&&!merchantCode&&!employeeCode&&!workforceCode&&<>
      <label className="text-xs">Link type
       <select aria-label="Login link type" className={inputClass} disabled={busy} value={form.link_type} onChange={event=>{
        setShowPassword(false);setNewWorkforce(false);
        setForm(current=>({...current,link_type:event.target.value,link_code:'',full_name:'',phone:'',email:'',password:''}));
       }}><option value="employee">Employee</option><option value="merchant">Merchant</option><option value="rider">Rider</option><option value="driver">Driver</option><option value="helper">Helper</option></select>
      </label>
      {workforceLink&&<label className="text-xs">Workforce registration
       <select aria-label="Workforce registration method" className={inputClass} disabled={busy} value={newWorkforce?'new':'existing'} onChange={e=>setNewWorkforce(e.target.value==='new')}>
        <option value="existing">Link existing workforce master</option><option value="new">Create new workforce master and login</option>
       </select>
       <span className="mt-1 block text-[#9cc2d9]">If a new master saves but login creation fails, retry with “Link existing workforce master” using the same code.</span>
      </label>}
      {selectingMerchant?<div>
       <label className="block text-xs">Merchant
        <select aria-label="Merchant master" className={inputClass} disabled={busy||merchantLoad!=='ready'} value={form.link_code} onChange={event=>selectMerchant(event.target.value)}>
         <option value="">{merchantLoad==='loading'?'Loading merchants…':merchants.length?'Select a merchant':'No active merchants available'}</option>
         {merchants.map(merchant=><option key={merchant.merchant_code} value={merchant.merchant_code}>{merchant.merchant_name} ({merchant.merchant_code})</option>)}
        </select>
       </label>
       {merchantLoad==='error'&&<p role="alert" className="mt-1 text-xs text-amber-300">Merchant master could not be loaded. <button type="button" className="underline" onClick={()=>setMerchantRetry(value=>value+1)}>Retry</button></p>}
      </div>:<label className="text-xs">{workforceLink&&newWorkforce?'New workforce code':'Saved master code'}<input aria-label="Saved master code" className={inputClass} disabled={busy} maxLength={workforceLink?20:undefined} value={form.link_code} onChange={e=>setForm({...form,link_code:workforceLink?e.target.value.toUpperCase():e.target.value})}/>{workforceLink&&<span className="text-[#9cc2d9]">3–20 letters, numbers, underscore or hyphen.</span>}</label>}
     </>}
     <label className="text-xs">Name<input aria-label="Login name" className={inputClass} disabled={busy} value={form.full_name} onChange={e=>setForm({...form,full_name:e.target.value})}/></label>
     <label className="text-xs">Phone<input aria-label="Login phone" className={inputClass} disabled={busy} value={form.phone} onChange={e=>setForm({...form,phone:e.target.value})}/></label>
     {creating&&<label className="text-xs">Email<input aria-label="Login email" type="email" className={inputClass} disabled={busy} value={form.email} onChange={e=>setForm({...form,email:e.target.value})}/></label>}
     {(employeeCode||(!merchantCode&&form.link_type==='employee'&&!workforceCode))&&creating&&<><label className="text-xs">Role<select aria-label="Login role" className={inputClass} disabled={busy} value={form.role} onChange={e=>setForm({...form,role:e.target.value})}>{roles.map(v=><option key={v}>{v}</option>)}</select></label><label className="text-xs">Branch code<input aria-label="Login branch" className={inputClass} disabled={busy} value={form.branch_code} onChange={e=>setForm({...form,branch_code:e.target.value})}/></label></>}
     <div>
      <label className="block text-xs">{creating?'Temporary password':'New temporary password (for reset)'}
       <input aria-label="Temporary password" type={showPassword?'text':'password'} autoComplete="new-password" className={inputClass} disabled={busy} value={form.password} onChange={e=>setForm({...form,password:e.target.value})}/>
      </label>
      <p className="text-xs text-[#9cc2d9]">{creatingMerchant?'Share the temporary password securely. The merchant must change it at first sign-in.':'At least 12 characters. Share securely with the account holder.'}</p>
      {creatingMerchant&&form.password&&<button type="button" className="mt-1 text-xs underline" onClick={()=>setShowPassword(value=>!value)}>{showPassword?'Hide temporary password':'Show temporary password'}</button>}
     </div>
     {creating&&(workforceCode||workforceLink)&&<label className="text-xs">Branch code<input aria-label="Login branch" className={inputClass} disabled={busy} value={form.branch_code} onChange={e=>setForm({...form,branch_code:e.target.value})}/><span className="text-[#9cc2d9]">Login role: {workforceType||form.link_type}</span></label>}
    </div>
    <div className="flex flex-wrap gap-2">{creating?<button type="button" className={buttonClass+' bg-[#f2bf59] text-[#071725]'} disabled={busy||!form.full_name.trim()||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())||form.password.length<12||(!merchantCode&&!employeeCode&&!workforceCode&&!form.link_code.trim())||(workforceLink&&(!/^[A-Z0-9_-]{3,20}$/.test(form.link_code.trim())||!form.branch_code.trim()))} onClick={()=>void createLogin()}>{workforceLink&&newWorkforce?'Create workforce master and login':'Create linked login'}</button>:<><button type="button" className={buttonClass} disabled={busy||!form.full_name.trim()} onClick={()=>void mutate({action:'update_account',user_id:editing!.auth_user_id,full_name:form.full_name.trim(),phone:form.phone})}>Save login</button><button type="button" className={buttonClass} disabled={busy||form.password.length<12} onClick={()=>void mutate({action:'reset_password',user_id:editing!.auth_user_id,password:form.password})}>Set temporary password</button></>}
     <button type="button" className={buttonClass} disabled={busy} onClick={()=>{setCreating(false);setEditing(null);setForm(f=>({...f,password:''}));}}>Cancel</button></div>
   </div>}
    <div className={workspace?"grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_260px]":undefined}>
    <div>
    <ul className="divide-y divide-[#18384d]">
     {shownRows.map(account=>{
      const status=accountStatus(account);
      const initials=(account.full_name||account.email||'?').split(/\s+/).slice(0,2).map(word=>word[0]).join('').toUpperCase();
      return <li key={accountKey(account)} className="grid items-center gap-x-4 gap-y-3 px-1 py-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_auto] lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_auto]">
       <div className="flex min-w-0 items-center gap-3">
        <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-xl border border-[#2a5c77] bg-[#13384e] text-xs font-bold text-[#c4e8fe]">{initials}</span>
        <div className="min-w-0">{workspace
         ? <button type="button" aria-pressed={selectedAccount===account} onClick={()=>setSelectedAccountId(accountKey(account))} className="break-words text-left text-sm font-semibold text-white hover:underline">{account.full_name||'Unnamed account'}</button>
         : <div className="break-words text-sm font-semibold">{account.full_name||'Unnamed account'}</div>}<div className="break-all text-xs text-[#9bb3c7]">{account.email}</div></div>
       </div>
       <div><div className="text-xs text-[#9bb3c7]">Role &amp; ID</div><div className="break-words text-sm">{account.role_code||account.role||'Unassigned'}{account.worker_code&&` · ${account.worker_code}`}</div></div>
       <div><div className="text-xs text-[#9bb3c7]">Login status</div><span className={statusColors[status]+' inline-flex items-center gap-1.5 text-sm font-medium'}><span aria-hidden="true" className="size-1.5 rounded-full bg-current"/>{statusLabels[status]}</span></div>
       {account.auth_user_id&&<div className="flex items-center gap-2">
        <button type="button" title="Edit login" className={buttonClass+' bg-[#0d2b41]'} disabled={busy} onClick={()=>openAccount(account)}><Pencil size={15} aria-hidden="true"/><span className="sr-only">Edit login</span></button>
        <button type="button" title="Reset password" className={buttonClass+' bg-[#0d2b41]'} disabled={busy} onClick={()=>openAccount(account)}><KeyRound size={15} aria-hidden="true"/><span className="sr-only">Reset password</span></button>
        <details className="relative">
         <summary title="More account actions" className={buttonClass+' cursor-pointer list-none bg-[#0d2b41] [&::-webkit-details-marker]:hidden'}><Ellipsis size={15} aria-hidden="true"/><span className="sr-only">More account actions</span></summary>
         <div className="absolute left-0 z-10 mt-1 w-36 lg:left-auto lg:right-0 rounded-lg border border-[#28506b] bg-[#0d2b41] p-1 shadow-lg">
          <button type="button" className="block w-full rounded px-2 py-2 text-left text-xs hover:bg-[#19394f] disabled:opacity-50" disabled={busy} onClick={()=>{if(window.confirm(`${status==='active'?'Block':'Restore'} login access for ${account.email}?`))void mutate({action:status==='active'?'block_user':'unblock_user',user_id:account.auth_user_id});}}>{status==='active'?'Block login':'Restore login'}</button>
          <button type="button" className="block w-full rounded px-2 py-2 text-left text-xs text-rose-300 hover:bg-[#19394f] disabled:opacity-50" disabled={busy} onClick={()=>{if(window.confirm(`Remove login access for ${account.email}? Their operational history is retained.`))void mutate({action:'delete_account',user_id:account.auth_user_id});}}>Delete login</button>
         </div>
        </details>
       </div>}
      </li>;
     })}
    </ul>
    {workspace&&lastPage>0&&<nav aria-label="Account pages" className="mt-2 flex flex-wrap items-center justify-end gap-3 border-t border-[#19394f] pt-3 text-sm">
     <button type="button" className={buttonClass} disabled={shownPage===0} onClick={()=>setPage(shownPage-1)}>Previous</button>
     <span className="text-xs text-[#a2bacd]">Page {shownPage+1} of {lastPage+1}</span>
     <button type="button" className={buttonClass} disabled={shownPage===lastPage} onClick={()=>setPage(shownPage+1)}>Next</button>
    </nav>}
    </div>
    {workspace&&selectedAccount&&<aside aria-label="Selected account profile" className="overflow-hidden rounded-2xl border border-[#dce6f1] bg-white text-[#152238]">
     <div className="bg-gradient-to-br from-[#0a1628] to-[#183a61] p-4 text-white">
      <h3 className="break-words font-bold">{selectedAccount.full_name||'Unnamed account'}</h3>
      <p className="mt-1 text-xs text-[#dae7fb]">Account profile</p>
     </div>
     <dl className="grid gap-3 p-4 text-sm">
      {([['Role',selectedAccount.role_code||selectedAccount.role],['Login status',statusLabels[accountStatus(selectedAccount)]],['Workforce ID',selectedAccount.worker_code]] as const)
       .filter(([,value])=>Boolean(value)).map(([label,value])=><div key={label} className="rounded-lg bg-[#eef4fb] p-2.5"><dt className="text-xs text-[#526279]">{label}</dt><dd className="break-words font-semibold">{value}</dd></div>)}
     </dl>
    </aside>}
    </div>
   </div>}
  </section>
 </>;
}
