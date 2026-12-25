-- UAT entry/review seats are distinct; do not broaden production roles.
create function private.be_uat_close_task_review_v1() returns boolean language sql stable security definer set search_path='' as $guard$
 select private.be_uat_cashier_access_v1(false,false) and (
 public.be_login_access_profile()->>'role'='super-admin' or exists(
 select 1 from private.uat_department_assignments_v1 d where d.uid=auth.uid() and d.home='YGN' and d.territory=d.home and d.role_code='finance' and not d.pending and d.responsibility in ('review','approval') and d.can_update));
$guard$;
revoke all on function private.be_uat_close_task_review_v1() from public,anon,authenticated;
-- Financial closing checklist: task metadata and approval evidence only.
-- No parcel, merchant/payment, expense, journal, ledger or accounting-period mutations.
-- Preserve all source exception cases and prior evidence; fail closed if a legacy recurring
-- case gained a document/review during preparation.
do $guard$
begin
 if exists(select 1 from public.be_close_review_case_v1 c join public.be_close_review_period_v1 p using(month_start)
  where c.source_key like 'CHECK:%' and p.month_start between date '2024-07-01' and date '2026-12-01'
  and (p.state<>'OPEN' or c.state<>'OPEN' or c.reviewed_at is not null or c.review_note is not null
    or exists(select 1 from public.be_close_review_document_v1 d where d.case_id=c.id)))
 then raise exception 'Existing recurring evidence was changed; preserve and review before checklist upgrade'; end if;
end $guard$;
alter table public.be_close_review_case_v1
 add column task_response jsonb,
 add column task_status text not null default 'PENDING' check(task_status in ('PENDING','DRAFT','SUBMITTED','RETURNED','VERIFIED')),
 add column task_prepared_by uuid,
 add column task_prepared_at timestamptz,
 add column task_submitted_by uuid,
 add column task_submitted_at timestamptz;
-- Define exactly eight recurring workstreams. Existing CHECK case IDs are retained.
create or replace function private.be_close_review_seed_checklist_v1(p_month date) returns void
language sql set search_path='' as $fn$
 insert into public.be_close_review_case_v1(month_start,source_key,category,title,source_detail)
 select p_month,'CHECK:'||p_month::text||':'||(j->>'category'),j->>'category',j->>'title',
 j || jsonb_build_object('basis','Documentary controls only; not an accounting entry')
 from jsonb_array_elements($defs$[{"category": "REVENUE", "stream": "earned_revenue", "color": "#34d399", "title": "Earned Revenue | ပို့ဆောင်မှုမှ ရရှိဝင်ငွေ", "owner": "Finance / Operations / CS", "docs": "Delivered Way list, POD, tariff/contract, invoice, return/RTO list, GL revenue, merchant confirmation", "checks": ["Way ID တစ်ခုချင်းနှင့် ပို့ဆောင်ပြီးရက်၊ Merchant၊ Invoice ကို တိုက်စစ်ပါ။", "ပို့ဆောင်ပြီးမှ ရရှိဝင်ငွေကို သက်ဆိုင်ရာလအလိုက် ခွဲပါ။", "COD ပစ္စည်းတန်ဖိုး၊ Pickup fee နှင့် ပို့ဆောင်ခဝင်ငွေကို သီးခြားခွဲပါ။", "Return/RTO၊ ပယ်ဖျက်မှု၊ အထူးနှုန်းနှင့် လျှော့ငွေတို့ကို စစ်ပါ။", "ဝင်ငွေ GL/Invoice နှင့် တိုက်၍ duplicate မရှိကြောင်း စစ်ပါ။", "မချိတ်နိုင်သော Way/Invoice များကို Exception Ref နှင့် အကြောင်းရင်းဖြည့်ပါ။"]}, {"category": "COGS", "stream": "provider_cod", "color": "#60a5fa", "title": "Direct Provider Costs & COD | ပို့ဆောင်စရိတ်နှင့် COD", "owner": "Finance / Settlement / Operations", "docs": "Provider actual delivery list, invoice, COD settlement, merchant payment proof, bank receipt, Way IDs, warehouse/POD and RTO evidence", "checks": ["Royal Express၊ DK၊ NPT နှင့် အခြား Provider Way IDs/Delivery List ကိုတိုက်ပါ။", "Actual direct cost နှင့် COD ငွေရင်း၊ service fee၊ deduction ကိုခွဲပါ။", "Merchant/Provider ပေးပြီးငွေကို မူရင်း Bank/Payment ID နှင့်တိုက်ပါ။", "ရရန်/ပေးရန်ကျန်ငွေနှင့် ပေးချေမှုရက်စွဲကိုစစ်ပါ။", "မရှင်းရသေးသော COD-settled Way နှင့် Warehouse ခြားနားမှုများကို ဆက်စစ်ပါ။", "Duplicate payment မရှိကြောင်းနှင့် မူလစရိတ်/Journal reference ကို အတည်ပြုပါ။"]}, {"category": "PAYROLL", "stream": "payroll_ssb", "color": "#a78bfa", "title": "Payroll & Employer SSB | လစာနှင့် အလုပ်ရှင် SSB", "owner": "Finance / HR / Admin", "docs": "HR approved employee register, attendance, gross/net payroll, deductions, employer/employee SSB schedules, payment voucher/bank, GL, company allocation", "checks": ["သက်ဆိုင်ရာလ HR လစာစာရင်းနှင့် ဝန်ထမ်းအမှတ်/တက်ရောက်မှု စစ်ပါ။", "Express၊ Logistics၊ Ventures အလိုက်လစာ ခွဲဝေ၍ shared allocation သက်သေပါစေ။", "Gross salary၊ Allowance၊ Deduction၊ Net salary သီးခြားစစ်ပါ။", "Employer SSB နှင့် Employee SSB၊ Schedule နှင့် ပေးသွင်းပြေစာကို တိုက်ပါ။", "Net salary payment ကို Bank/GL နှင့်တိုက်၍ လစာစရိတ် ထပ်မတွက်ပါနှင့်။", "2024 employee register မပြည့်စုံမှုနှင့် December closing ကို အထောက်အထားဖြည့်ပါ။"]}, {"category": "ADMIN", "stream": "operating_expenses", "color": "#fbbf24", "title": "Operating Expenses & Journals | လုပ်ငန်းစရိတ်နှင့် စာရင်းသွင်းမှု", "owner": "Finance / Accounting / Admin", "docs": "Cashbook, receipt/invoice, approved expense voucher, bank statement, posted journal, allocation, exception report", "checks": ["Invoice၊ Receipt၊ Voucher၊ ရက်စွဲနှင့် ငွေပမာဏကို စစ်ပါ။", "ကုမ္ပဏီနှင့် စရိတ်ကဏ္ဍ၊ service period ကို မှန်ကန်စွာ ခွဲပါ။", "Voucher နှင့် ရှိပြီးသား Expense/GL/Journal ID တူညီမှု စစ်ပါ။", "Advance၊ Prepayment၊ Asset၊ Transfer၊ COD principal ကို Opex မယူပါနှင့်။", "Debit/Credit account နှင့် Journal classification စစ်ပါ။", "မပြည့်စုံ/ကွာဟသော စရိတ်များကို Held/Correction Request အဖြစ် မှတ်တမ်းတင်ပါ။"]}, {"category": "SETTLEMENT", "stream": "funding_bank", "color": "#c084fc", "title": "MD / Parent Funding & Bank | ထောက်ပံ့ငွေ၊ ဘဏ်နှင့် လက်ငင်းငွေ", "owner": "Finance / Cashier / MD", "docs": "Bank statements, cashbook, cash counts, funding transfer slips, owner contribution approval, intercompany balance, receipt and GL", "checks": ["Bank/cash opening နှင့် closing balance၊ statement နှင့် Cashbook ကိုတိုက်ပါ။", "MD/Parent မှ လစဉ်အမှန်ထောက်ပံ့ငွေ၊ ပေးသူ၊ ရက်စွဲနှင့် reference အတည်ပြုပါ။", "လစာထောက်ပံ့မှုကို Payroll payment နှင့်ချိတ်စစ်ပါ။", "ရင်းနှီးငွေ/Intercompany ကို လုပ်ငန်းဝင်ငွေမှ ခွဲ၍ P&L ထဲ မပေါင်းပါနှင့်။", "Ventures နှင့် Express နှစ်ဖက်စာရင်းကို တိုက်ပြီး ကွာဟချက်ကို ရှင်းပါ။", "ထပ်တူ receipt/transfer မရှိကြောင်း စစ်၍ Bank reconciliation တင်ပါ။"]}, {"category": "FUNDING", "stream": "assets_accruals", "color": "#f97316", "title": "Fixed Assets & Accruals | ပိုင်ဆိုင်မှု၊ ကြိုပေးနှင့် ပေးရန်ကျန်", "owner": "Finance / Accounting / Admin", "docs": "Asset register, purchase invoice, depreciation schedule, in-use date, supplier statement, unpaid invoices, AR/AP aging, prepayments/advances", "checks": ["ဇူလိုင် 2024 opening balances/စတင်ပိုင်ဆိုင်မှုများကို အထောက်အထားဖြင့်စစ်ပါ။", "Fixed assets ဝယ်ယူမှု၊ ပိုင်ဆိုင်မှုအမှတ်၊ in-use date နှင့် cost ကိုစစ်ပါ။", "Depreciation လစဉ်တွက်ချက်မှုနှင့် GL reference ကိုတိုက်ပါ။", "ပေးရန်/ရရန်ကျန်စာရင်းများနှင့် supplier/customer confirmation စစ်ပါ။", "Prepayment/Advance နှင့် accrual ကို သက်ဆိုင်ရာလအလိုက် ခွဲပါ။", "Asset အရင်းငွေကို operating expense အဖြစ် ထပ်မတွက်ပါနှင့်။"]}, {"category": "TAX_OTHER", "stream": "tax_other", "color": "#f87171", "title": "Tax & Other Income / Expense | အခွန်နှင့် အခြားဝင်ငွေစရိတ်", "owner": "Finance / Accounting", "docs": "Tax computation/filings, tax receipts, tax payable/reconciliation, other income and expense schedule, invoices and GL", "checks": ["သက်ဆိုင်ရာလ/ကုမ္ပဏီ အခွန်တွက်ချက်မှုနှင့် filing records စစ်ပါ။", "ပေးပြီးအခွန်၊ ပေးရန်ကျန်၊ tax expense ကို သီးခြားခွဲပါ။", "အခြားဝင်ငွေ/စရိတ် source document နဲ့ GL ကိုတိုက်ပါ။", "Capital funding၊ intercompany transfer ကို အခြားဝင်ငွေ မယူပါနှင့်။", "မသက်ဆိုင်/သုည ကိစ္စများတွင် သက်သေ/အကြောင်းပြချက် ထည့်ပါ။", "စာရင်းချိန်ညှိရန် ကွာဟချက်နှင့် အတည်ပြုချက်ကို မှတ်တမ်းတင်ပါ။"]}, {"category": "TRIAL_BALANCE", "stream": "trial_balance", "color": "#2dd4bf", "title": "Trial Balance & Sign-off | အစမ်းစာရင်းနှင့် အပြီးသတ်တင်ပြမှု", "owner": "Finance Lead / Independent Reviewer / MD", "docs": "Express-only GL/TB, monthly reconciliation, exception closure, P&L, balance sheet, bank reconciliation, intercompany confirmation, reviewer sign-off", "checks": ["Express-only opening balances နှင့် Trial Balance, GL ကိုတိုက်ပါ။", "ဝင်ငွေ၊ direct cost၊ payroll/Employer SSB၊ Opex၊ depreciation၊ tax ကို မထပ်စေရန် တိုက်ပါ။", "လစဉ် P&L တွက်ချက်မှုနှင့် သုံးသပ်ချက်၊ သက်ဆိုင်ရာလ/ကုမ္ပဏီမှန်ကြောင်း စစ်ပါ။", "အားလုံးသော Exception/Correction Request အခြေအနေနှင့် အထောက်အထားကို စစ်ပါ။", "Funding နှင့် intercompany ကို P&L မထည့်ဘဲ balance sheet နှင့်တိုက်ပါ။", "Finance Lead/သီးခြားစစ်ဆေးသူ အတည်ပြုချက်နှင့် လကုန်အထောက်အထား ပြည့်စုံမှ တင်ပါ။"]}]$defs$::jsonb) j
 on conflict(source_key) do update set title=excluded.title,source_detail=excluded.source_detail
 where be_close_review_case_v1.state='OPEN' and be_close_review_case_v1.task_status='PENDING'
   and be_close_review_case_v1.review_note is null
   and not exists(select 1 from public.be_close_review_document_v1 d where d.case_id=be_close_review_case_v1.id);
$fn$;
revoke all on function private.be_close_review_seed_checklist_v1(date) from public,anon,authenticated;
insert into public.be_close_review_period_v1(month_start)
 select d::date from generate_series(date '2024-07-01',date '2026-12-01',interval '1 month') d
 on conflict do nothing;
select private.be_close_review_seed_checklist_v1(month_start)
 from public.be_close_review_period_v1 where month_start between date '2024-07-01' and date '2026-12-01';
-- Task-specific read returns recurring cases only. Finance-entry staff do not gain access to
-- the existing reviewer-only exception register or other staff's unsubmitted uploads.
create function private.be_close_task_list_impl_v1(p_month date) returns jsonb
language plpgsql stable security definer set search_path='' as $fn$
declare a uuid:=auth.uid(); e boolean:=(coalesce(public.be_accounting_can_v1('finance_entry'),false) and private.be_uat_cashier_access_v1(true,false));
 r boolean:=((coalesce(public.be_accounting_can_v1('finance_review'),false) or coalesce(public.be_accounting_can_v1('ledger_admin'),false)) and private.be_uat_close_task_review_v1());
 ad boolean:=(coalesce(public.be_accounting_can_v1('ledger_admin'),false) and public.be_login_access_profile()->>'role'='super-admin');
begin
 if a is null or not private.be_uat_cashier_access_v1(false,false) or not(e or r or coalesce(public.be_accounting_can_v1('financial_reports'),false)) then raise exception 'Financial task access denied' using errcode='42501'; end if;
 if p_month is null or p_month<date '2024-07-01' or p_month>date_trunc('month',now() at time zone 'Asia/Yangon')::date or extract(day from p_month)<>1 then raise exception 'Invalid task month'; end if;
 return jsonb_build_object('actor',a,'can_entry',e or ad,'can_review',r,'can_admin',ad,'month',p_month,
 'period_state',coalesce((select state from public.be_close_review_period_v1 where month_start=p_month),'NOT_STARTED'),
 'months',coalesce((select jsonb_agg(to_jsonb(x) order by month_start) from (
 select p.month_start,p.state,count(c.id) total,count(c.id) filter(where c.task_status='VERIFIED' and c.state='VERIFIED') verified
 from public.be_close_review_period_v1 p left join public.be_close_review_case_v1 c on c.month_start=p.month_start and c.source_key like 'CHECK:%'
 where p.month_start between date '2024-07-01' and date_trunc('month',now() at time zone 'Asia/Yangon')::date group by p.month_start,p.state) x),'[]'),
 'tasks',coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'title',c.title,'guidance',c.source_detail,'status',c.task_status,'response',c.task_response,'prepared_by',c.task_prepared_by,'prepared_at',c.task_prepared_at,'submitted_by',c.task_submitted_by,'submitted_at',c.task_submitted_at,'reviewer',c.reviewer,'reviewed_at',c.reviewed_at,'review_note',c.review_note) order by c.category)
 from public.be_close_review_case_v1 c where c.month_start=p_month and c.source_key like 'CHECK:%'),'[]'),
 'documents',coalesce((select jsonb_agg(jsonb_build_object('id',d.id,'workstream',d.workstream,'filename',d.original_filename,'reference',d.reference,'decision',d.decision,'uploader',d.uploaded_by,'uploaded',d.uploaded) order by d.created_at desc)
 from public.be_close_document_status_v1 d where d.month_start=p_month and d.uploaded and (r or d.uploaded_by=a)),'[]'));
end $fn$;
revoke all on function private.be_close_task_list_impl_v1(date) from public,anon;
grant execute on function private.be_close_task_list_impl_v1(date) to authenticated;
create function public.be_close_task_list_v1(p_month date) returns jsonb language sql stable security invoker set search_path='' as $fn$ select private.be_close_task_list_impl_v1(p_month) $fn$;
revoke all on function public.be_close_task_list_v1(date) from public,anon;
grant execute on function public.be_close_task_list_v1(date) to authenticated;

-- All mutation is scoped to a recurring documentary case under the same period lock as the
-- existing closing workflow. Changes are recorded in its audit trail, never in the ledger.
create function private.be_close_task_action_impl_v1(p_month date,p_case uuid,p_action text,p_response jsonb,p_note text) returns jsonb
language plpgsql security definer set search_path='' as $fn$
declare a uuid:=auth.uid(); ad boolean:=(coalesce(public.be_accounting_can_v1('ledger_admin'),false) and public.be_login_access_profile()->>'role'='super-admin'); e boolean:=(coalesce(public.be_accounting_can_v1('finance_entry'),false) and private.be_uat_cashier_access_v1(true,false)) or ad;
 r boolean:=((coalesce(public.be_accounting_can_v1('finance_review'),false) or coalesce(public.be_accounting_can_v1('ledger_admin'),false)) and private.be_uat_close_task_review_v1());
 c public.be_close_review_case_v1%rowtype; period public.be_close_review_period_v1%rowtype;
 n text:=btrim(coalesce(p_note,'')); act text:=upper(coalesce(p_action,'')); resp jsonb; dcount integer; good integer; expected integer;
begin
 if a is null or not private.be_uat_cashier_access_v1(false,false) or not(e or r) then raise exception 'Financial task access denied' using errcode='42501'; end if;
 select * into period from public.be_close_review_period_v1 where month_start=p_month for update;
 if not found or period.state<>'OPEN' then raise exception 'Select an open evidence period'; end if;
 select * into c from public.be_close_review_case_v1 where id=p_case and month_start=p_month and source_key like 'CHECK:%' for update;
 if not found then raise exception 'Unknown recurring task'; end if;
 if act in ('SAVE','SUBMIT') then
  if not e or (c.task_prepared_by is not null and c.task_prepared_by<>a and not ad) or c.task_status not in ('PENDING','DRAFT','RETURNED') then raise exception 'Task cannot be edited in current state' using errcode='42501'; end if;
  resp:=p_response;
  if resp is null or jsonb_typeof(resp)<>'object' or octet_length(resp::text)>25000
   or jsonb_typeof(resp->'checks') is distinct from 'array'
   or jsonb_typeof(resp->'document_ids') is distinct from 'array' then raise exception 'Invalid task response'; end if;
  expected:=jsonb_array_length(c.source_detail->'checks');
  if jsonb_array_length(resp->'checks')<>expected or exists(select 1 from jsonb_array_elements(resp->'checks') x where jsonb_typeof(x)<>'boolean')
   or jsonb_array_length(resp->'document_ids')>30 then raise exception 'Invalid checklist response'; end if;
  if coalesce(resp->>'source_amount','') !~ '^(-?[0-9]{1,18}(\.[0-9]{1,2})?)?$' or coalesce(resp->>'verified_amount','') !~ '^(-?[0-9]{1,18}(\.[0-9]{1,2})?)?$' then raise exception 'Invalid MMK amount'; end if;
  if length(coalesce(resp->>'reference',''))>500 or length(coalesce(resp->>'existing_ref',''))>500 or length(coalesce(resp->>'remarks',''))>4000 then raise exception 'Task reference or remarks too long'; end if;
  -- Store only the defined fields; selected uploaded evidence must be visible to the submitter.
  resp:=jsonb_build_object('checks',resp->'checks','document_ids',resp->'document_ids','source_amount',coalesce(resp->>'source_amount',''),'verified_amount',coalesce(resp->>'verified_amount',''),'reference',coalesce(resp->>'reference',''),'existing_ref',coalesce(resp->>'existing_ref',''),'remarks',coalesce(resp->>'remarks',''));
  dcount:=jsonb_array_length(resp->'document_ids');
  select count(*) into good from public.be_close_document_status_v1 x
   where x.id::text in(select jsonb_array_elements_text(resp->'document_ids')) and x.month_start=p_month and x.workstream=c.source_detail->>'stream' and x.uploaded and (r or x.uploaded_by=a);
  if good<>dcount then raise exception 'Select unique uploaded documents from this month and workstream'; end if;
  if act='SUBMIT' then
   if exists(select 1 from jsonb_array_elements(resp->'checks') x where x<>'true'::jsonb)
    or dcount<1 or length(btrim(resp->>'reference'))<3 or length(btrim(resp->>'existing_ref'))<3 or length(btrim(resp->>'remarks'))<8
   then raise exception 'Complete all checks, link evidence, references and detailed remarks before submission'; end if;
  end if;
  update public.be_close_review_case_v1 set task_response=resp,task_status=case when act='SUBMIT' then 'SUBMITTED' else 'DRAFT' end,
  task_prepared_by=a,task_prepared_at=now(),
  task_submitted_by=case when act='SUBMIT' then a else null end,task_submitted_at=case when act='SUBMIT' then now() else null end,
  state=case when act='SUBMIT' then 'EVIDENCE_READY' else 'OPEN' end,reviewer=null,reviewed_at=null
  where id=c.id;
 elsif act in ('VERIFY','RETURN') then
  if not r or (act='VERIFY' and c.task_status<>'SUBMITTED') or (act='RETURN' and c.task_status not in ('SUBMITTED','VERIFIED')) or c.task_submitted_by=a or length(n)<8 or length(n)>2000 then
   raise exception 'Independent reviewer and detailed decision remarks required' using errcode='42501'; end if;
  if act='VERIFY' then
   if c.category='TRIAL_BALANCE' and exists(select 1 from public.be_close_review_case_v1 x where x.month_start=p_month and x.id<>c.id and x.state<>'VERIFIED') then raise exception 'Complete the other workstreams and exceptions before trial balance sign-off'; end if;
   resp:=c.task_response; dcount:=jsonb_array_length(resp->'document_ids');
   select count(*) into good from public.be_close_document_status_v1 x
    where x.id::text in(select jsonb_array_elements_text(resp->'document_ids')) and x.month_start=p_month and x.workstream=c.source_detail->>'stream'
    and x.uploaded and x.decision='VERIFIED' and x.reviewed_by is distinct from x.uploaded_by and x.uploaded_by<>a
    and length(btrim(coalesce(x.existing_record_ref,'')))>0;
   if good<>dcount or dcount<1 then raise exception 'All selected documents must be independently verified and not uploaded by this reviewer'; end if;
   insert into public.be_close_review_document_v1(case_id,object_path,uploaded_by,note,bucket_id,storage_path,external_document_id,display_name)
    select c.id,c.id::text||'/linked/'||x.id::text,x.uploaded_by,n,'financial-close-documents-v1',x.object_path,x.id,x.original_filename
    from public.be_close_document_status_v1 x where x.id::text in(select jsonb_array_elements_text(resp->'document_ids'))
    on conflict(object_path) do nothing;
   update public.be_close_review_case_v1 set task_status='VERIFIED',state='VERIFIED',reviewer=a,reviewed_at=now(),review_note=n where id=c.id;
  else
   update public.be_close_review_case_v1 set task_status='RETURNED',state='OPEN',reviewer=null,reviewed_at=null,review_note=n where id=c.id;
  end if;
 else raise exception 'Unknown task action'; end if;
 insert into public.be_close_review_audit_v1(month_start,case_id,actor,action,note,detail)
 values(p_month,c.id,a,'TASK_'||act,case when act in ('SAVE','SUBMIT') then left(coalesce(resp->>'remarks',''),2000) else n end,jsonb_build_object('prior_status',c.task_status,'response',case when act in ('SAVE','SUBMIT') then resp else null end));
 return jsonb_build_object('ok',true);
end $fn$;
revoke all on function private.be_close_task_action_impl_v1(date,uuid,text,jsonb,text) from public,anon;
grant execute on function private.be_close_task_action_impl_v1(date,uuid,text,jsonb,text) to authenticated;
create function public.be_close_task_action_v1(p_month date,p_case uuid,p_action text,p_response jsonb default null,p_note text default '') returns jsonb
language sql security invoker set search_path='' as $fn$ select private.be_close_task_action_impl_v1(p_month,p_case,p_action,p_response,p_note) $fn$;
revoke all on function public.be_close_task_action_v1(date,uuid,text,jsonb,text) from public,anon;
grant execute on function public.be_close_task_action_v1(date,uuid,text,jsonb,text) to authenticated;

create or replace function private.be_close_review_action_impl_v1(p_month date,p_action text,p_case uuid,p_note text,p_path text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare a uuid:=auth.uid(); p public.be_close_review_period_v1%rowtype; c public.be_close_review_case_v1%rowtype;
 action_name text:=upper(coalesce(p_action,'')); n text:=btrim(coalesce(p_note,''));
 pending integer; imbalance integer; cutoff date; snap jsonb; linked public.be_close_document_status_v1%rowtype;
begin
 if a is null or not private.be_close_review_allowed_v1() then raise exception 'Financial closing access denied' using errcode='42501'; end if;
 if p_month is null or extract(day from p_month)<>1 or p_month>date_trunc('month',now() at time zone 'Asia/Yangon')::date then
 raise exception 'Invalid closing month' using errcode='22023'; end if;
 if action_name not in ('INIT','ATTACH','LINK_DOCUMENT','VERIFY','RETURN_CASE','SUBMIT','APPROVE','REOPEN') or length(n)<8 or length(n)>2000 then
 raise exception 'Action and detailed remarks (8–2000 characters) required' using errcode='22023'; end if;
 if action_name='INIT' then
  insert into public.be_close_review_period_v1(month_start) values(p_month) on conflict do nothing;
  if found then
   perform private.be_close_review_seed_checklist_v1(p_month);
   insert into public.be_close_review_audit_v1(month_start,actor,action,note) values(p_month,a,action_name,n);
  end if;
  return jsonb_build_object('ok',true);
 end if;
 select * into p from public.be_close_review_period_v1 where month_start=p_month for update;
 if not found then raise exception 'Closing workspace not initialized'; end if;
 if action_name in ('ATTACH','LINK_DOCUMENT','VERIFY','RETURN_CASE') then
  if p.state<>'OPEN' then raise exception 'Reopen the evidence pack before making changes'; end if;
  select * into c from public.be_close_review_case_v1 where id=p_case and month_start=p_month for update;
  if not found then raise exception 'Unknown case in selected month'; end if;
  if c.source_key like 'CHECK:%' then raise exception 'Use the Monthly Verification Tasks register for recurring tasks'; end if;
  if action_name='ATTACH' then
   if c.state='VERIFIED' then raise exception 'Return case before attaching more evidence'; end if;
   if p_path is null or split_part(p_path,'/',1)<>c.id::text or split_part(p_path,'/',2)<>a::text or position('..' in p_path)>0
      or not exists(select 1 from storage.objects o where o.bucket_id='financial-close-evidence' and o.name=p_path)
   then raise exception 'Uploaded evidence does not exist for this case'; end if;
   insert into public.be_close_review_document_v1(case_id,object_path,uploaded_by,note) values(c.id,p_path,a,n) on conflict(object_path) do nothing;
   if not found then return jsonb_build_object('ok',true,'duplicate_ignored',true); end if;
   update public.be_close_review_case_v1 set state='EVIDENCE_READY',reviewer=null,reviewed_at=null,review_note=null where id=c.id;
  elsif action_name='LINK_DOCUMENT' then
   if c.state='VERIFIED' then raise exception 'Return case before linking more evidence'; end if;
   -- The source document is already stored and independently verified in another Finance screen.
   select * into linked from public.be_close_document_status_v1 d
    where d.id::text=p_path and d.month_start=p_month and d.uploaded and d.decision='VERIFIED'
      and d.reviewed_by is distinct from d.uploaded_by and length(btrim(coalesce(d.existing_record_ref,'')))>0;
   if not found then raise exception 'Select an uploaded, independently verified document for the same month'; end if;
   insert into public.be_close_review_document_v1(case_id,object_path,uploaded_by,note,bucket_id,storage_path,external_document_id,display_name)
    values(c.id,c.id::text||'/linked/'||linked.id::text,linked.uploaded_by,n,'financial-close-documents-v1',linked.object_path,linked.id,linked.original_filename)
    on conflict(object_path) do nothing;
   if not found then return jsonb_build_object('ok',true,'duplicate_ignored',true); end if;
   update public.be_close_review_case_v1 set state='EVIDENCE_READY',reviewer=null,reviewed_at=null,review_note=null where id=c.id;
  elsif action_name='VERIFY' then
   if c.state<>'EVIDENCE_READY' or not exists(select 1 from public.be_close_review_document_v1 d join storage.objects o on o.bucket_id=d.bucket_id and o.name=coalesce(d.storage_path,d.object_path) where d.case_id=c.id and (d.external_document_id is null or exists(select 1 from public.be_close_document_status_v1 x where x.id=d.external_document_id and x.uploaded and x.decision='VERIFIED')))
   then raise exception 'Registered evidence is required'; end if;
   if exists(select 1 from public.be_close_review_document_v1 d where d.case_id=c.id and d.uploaded_by=a) then
     raise exception 'Independent reviewer required: uploader cannot verify this case' using errcode='42501';
   end if;
   update public.be_close_review_case_v1 set state='VERIFIED',reviewer=a,reviewed_at=now(),review_note=n where id=c.id;
  else
   if c.state='OPEN' then raise exception 'Case is already open'; end if;
   update public.be_close_review_case_v1 set state='OPEN',reviewer=null,reviewed_at=null,review_note=n where id=c.id;
  end if;
  insert into public.be_close_review_audit_v1(month_start,case_id,actor,action,note,detail)
   values(p_month,c.id,a,action_name,n,jsonb_build_object('prior_state',c.state,'evidence_reference',case when action_name in ('ATTACH','LINK_DOCUMENT') then p_path else null end));
 elsif action_name='SUBMIT' then
  if p.state<>'OPEN' then raise exception 'Only open evidence packs can be submitted'; end if;
  if p_month>=date_trunc('month',now() at time zone 'Asia/Yangon')::date then raise exception 'Current month is not complete'; end if;
  if (select count(*) from public.be_close_review_case_v1 where month_start=p_month and source_key like 'CHECK:%' and task_status='VERIFIED' and state='VERIFIED')<>8
     or exists(select 1 from public.be_close_review_case_v1 where month_start=p_month and state<>'VERIFIED')
  then raise exception 'All evidence checks and imported exceptions must be independently verified'; end if;
  if exists(select 1 from public.be_close_review_document_v1 d join public.be_close_review_case_v1 c on c.id=d.case_id where c.month_start=p_month and d.external_document_id is not null and not exists(select 1 from public.be_close_document_status_v1 x where x.id=d.external_document_id and x.uploaded and x.decision='VERIFIED')) then raise exception 'A linked source document is no longer verified'; end if;
  update public.be_close_review_period_v1 set state='SUBMITTED',submitted_by=a,submitted_at=now(),approved_by=null,approved_at=null,approval_snapshot=null where month_start=p_month;
  insert into public.be_close_review_audit_v1(month_start,actor,action,note) values(p_month,a,action_name,n);
 elsif action_name='APPROVE' then
  if not coalesce(public.be_accounting_can_v1('period_close'),false) then raise exception 'Ledger administrator approval required' using errcode='42501'; end if;
  if p.state<>'SUBMITTED' or p.submitted_by is null or p.submitted_by=a then raise exception 'Different authorized approver required' using errcode='42501'; end if;
  if p_month>=date_trunc('month',now() at time zone 'Asia/Yangon')::date or (select count(*) from public.be_close_review_case_v1 where month_start=p_month and source_key like 'CHECK:%' and task_status='VERIFIED' and state='VERIFIED')<>8 or exists(select 1 from public.be_close_review_case_v1 where month_start=p_month and state<>'VERIFIED')
  then raise exception 'Evidence pack is incomplete'; end if;
  if exists(select 1 from public.be_close_review_document_v1 d join public.be_close_review_case_v1 c on c.id=d.case_id where c.month_start=p_month and d.external_document_id is not null and not exists(select 1 from public.be_close_document_status_v1 x where x.id=d.external_document_id and x.uploaded and x.decision='VERIFIED')) then raise exception 'A linked source document is no longer verified'; end if;
  cutoff:=(p_month+interval '1 month')::date;
  select count(*) into pending from public.be_accounting_events where event_date>=p_month and event_date<cutoff and review_status in ('DRAFT','REVIEW_PENDING','APPROVED','NEEDS_REVIEW','HELD','SYNC_FAILED');
  select count(*) into imbalance from (select j.id from public.be_journal_entries j left join public.be_journal_lines l on l.journal_id=j.id where j.status='POSTED' and j.accounting_date>=p_month and j.accounting_date<cutoff group by j.id having coalesce(sum(l.debit_amount),0)<=0 or coalesce(sum(l.credit_amount),0)<=0 or sum(l.debit_amount)<>sum(l.credit_amount)) bad;
  if pending>0 or imbalance>0 then raise exception 'Ledger review incomplete: % unresolved event(s), % unbalanced journal(s)',pending,imbalance; end if;
  select jsonb_build_object('approved_at',now(),'reference_only',true,'source_sha256',(select source_sha256 from public.be_financial_close_evidence_v1 where month_start=p_month),
   'verified_cases',(select count(*) from public.be_close_review_case_v1 where month_start=p_month and state='VERIFIED'),
   'posted_journals',(select count(*) from public.be_journal_entries where status='POSTED' and accounting_date>=p_month and accounting_date<cutoff),
   'actual_ledger_locked',false) into snap;
  update public.be_close_review_period_v1 set state='APPROVED',approved_by=a,approved_at=now(),approval_snapshot=snap where month_start=p_month;
  insert into public.be_close_review_audit_v1(month_start,actor,action,note,detail) values(p_month,a,action_name,n,snap);
 elsif action_name='REOPEN' then
  if not coalesce(public.be_accounting_can_v1('period_close'),false) or p.state='OPEN' then raise exception 'Ledger administrator can return a submitted or approved pack' using errcode='42501'; end if;
  update public.be_close_review_period_v1 set state='OPEN',submitted_by=null,submitted_at=null,approved_by=null,approved_at=null,approval_snapshot=null where month_start=p_month;
  insert into public.be_close_review_audit_v1(month_start,actor,action,note,detail) values(p_month,a,action_name,n,jsonb_build_object('prior_state',p.state,'previous_snapshot',p.approval_snapshot));
 end if;
 return jsonb_build_object('ok',true);
end $$;

do $verify$
begin
 if (select count(*) from public.be_close_review_period_v1 where month_start between date '2024-07-01' and date '2026-12-01')<>30
 or (select count(*) from public.be_close_review_case_v1 where month_start between date '2024-07-01' and date '2026-12-01' and source_key like 'CHECK:%')<>240
 then raise exception 'Incorrect historical checklist coverage'; end if;
end $verify$;
