-- Additive documentary workflow only. No writes to parcels, settlements, payments,
-- existing accounting events, journal entries, or accounting periods.
create table public.be_close_review_period_v1 (
 month_start date primary key check(extract(day from month_start)=1),
 state text not null default 'OPEN' check(state in ('OPEN','SUBMITTED','APPROVED')),
 submitted_by uuid, submitted_at timestamptz, approved_by uuid, approved_at timestamptz,
 approval_snapshot jsonb, created_at timestamptz not null default now(),
 check(approved_by is null or approved_by is distinct from submitted_by)
);
create table public.be_close_review_case_v1 (
 id uuid primary key default gen_random_uuid(), month_start date not null references public.be_close_review_period_v1,
 source_key text not null unique check(length(source_key)<=300), category text not null,
 title text not null, amount_mmk numeric, source_detail jsonb not null default '{}',
 state text not null default 'OPEN' check(state in ('OPEN','EVIDENCE_READY','VERIFIED')),
 reviewer uuid, reviewed_at timestamptz, review_note text, created_at timestamptz not null default now()
);
create index be_close_review_case_month_idx on public.be_close_review_case_v1(month_start,state,category);
create table public.be_close_review_document_v1 (
 id uuid primary key default gen_random_uuid(), case_id uuid not null references public.be_close_review_case_v1,
 object_path text not null unique, uploaded_by uuid not null, note text not null,
 created_at timestamptz not null default now()
);
create index be_close_review_document_case_idx on public.be_close_review_document_v1(case_id);
create table public.be_close_review_audit_v1 (
 id bigint generated always as identity primary key, month_start date not null references public.be_close_review_period_v1,
 case_id uuid references public.be_close_review_case_v1, actor uuid not null, action text not null,
 note text not null, detail jsonb not null default '{}', created_at timestamptz not null default now()
);
create index be_close_review_audit_month_idx on public.be_close_review_audit_v1(month_start,id desc);
create table public.be_close_review_reference_v1 (
 source_key text primary key, month_start date not null references public.be_close_review_period_v1,
 kind text not null check(kind in ('WAY','BATCH','PAYMENT','ALLOCATION')),
 detail jsonb not null, created_at timestamptz not null default now()
);
create index be_close_review_reference_month_idx on public.be_close_review_reference_v1(month_start,kind);

-- No direct client writes. Read via existing application authority.
create function private.be_close_review_allowed_v1() returns boolean
language sql stable set search_path='' as $$
 select auth.uid() is not null and (coalesce(public.be_accounting_can_v1('finance_review'),false)
 or coalesce(public.be_accounting_can_v1('ledger_admin'),false))
$$;
revoke all on function private.be_close_review_allowed_v1() from public,anon;
grant execute on function private.be_close_review_allowed_v1() to authenticated;
do $$
declare t text;
begin
 foreach t in array array['be_close_review_period_v1','be_close_review_case_v1','be_close_review_document_v1','be_close_review_audit_v1','be_close_review_reference_v1'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from public,anon,authenticated',t);
 execute format('grant select on public.%I to authenticated',t);
 execute format('create policy close_review_read on public.%I for select to authenticated using ((select private.be_close_review_allowed_v1()))',t);
 end loop;
end $$;
-- Uploads use a dedicated private bucket. No update/delete policy, no public URLs.
insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('financial-close-evidence','financial-close-evidence',false,15728640,
 array['application/pdf','image/jpeg','image/png','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','text/csv','application/vnd.ms-excel']);
create policy close_review_evidence_insert on storage.objects for insert to authenticated with check (
 bucket_id='financial-close-evidence' and (select private.be_close_review_allowed_v1())
 and split_part(name,'/',2)=(select auth.uid())::text and position('..' in name)=0
 and exists(select 1 from public.be_close_review_case_v1 c join public.be_close_review_period_v1 p using(month_start)
 where c.id::text=split_part(name,'/',1) and c.state<>'VERIFIED' and p.state='OPEN')
);
create policy close_review_evidence_read on storage.objects for select to authenticated using(
 bucket_id='financial-close-evidence' and (select private.be_close_review_allowed_v1())
 and (split_part(name,'/',2)=(select auth.uid())::text or exists(
 select 1 from public.be_close_review_document_v1 d where d.object_path=name))
);

-- Register required recurring controls. Called only from privileged action or trusted seed.
create function private.be_close_review_seed_checklist_v1(p_month date) returns void
language sql set search_path='' as $$
 insert into public.be_close_review_case_v1(month_start,source_key,category,title,source_detail)
 select p_month,'CHECK:'||p_month::text||':'||x.category,x.category,x.title,jsonb_build_object('required',x.required,'basis','monthly control; no GL posting')
 from (values
 ('REVENUE','Earned delivery revenue and COD','Delivered Way/contract/invoice and revenue reconciliation; merchant COD principal excluded'),
 ('COGS','Direct delivery costs','Provider invoices, fleet costs and accrued costs; duplicate/GL match'),
 ('PAYROLL','Payroll and employer SSB','Payroll allocation, employer contribution and payment support'),
 ('ADMIN','Administrative expenses','Source vouchers, classification, duplicate and journal-reference checks'),
 ('SETTLEMENT','Merchant / bank reconciliation','Bank and wallet statements, merchant confirmations and outstanding schedule'),
 ('FUNDING','Funding, AR/AP and other balance-sheet controls','Bank/capital/loan receipts, receivable and payable aging, asset and tax accruals'),
 ('TRIAL_BALANCE','Complete entity trial balance and closing review','Express-only trial balance, ledger completeness and reconciled accounts; evidence of underlying corrections')
 ) x(category,title,required)
 on conflict(source_key) do nothing
$$;
revoke all on function private.be_close_review_seed_checklist_v1(date) from public,anon,authenticated;
-- Seed month controls only from the existing reference table. No business records in migration.
insert into public.be_close_review_period_v1(month_start) select month_start from public.be_financial_close_evidence_v1 on conflict do nothing;
select private.be_close_review_seed_checklist_v1(month_start) from public.be_close_review_period_v1;

-- All mutations are serialized by period row lock, require authenticated capability,
-- and touch only the four documentary workflow tables.
create function private.be_close_review_action_impl_v1(p_month date,p_action text,p_case uuid,p_note text,p_path text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare a uuid:=auth.uid(); p public.be_close_review_period_v1%rowtype; c public.be_close_review_case_v1%rowtype;
 action_name text:=upper(coalesce(p_action,'')); n text:=btrim(coalesce(p_note,''));
 pending integer; imbalance integer; cutoff date; snap jsonb;
begin
 if a is null or not private.be_close_review_allowed_v1() then raise exception 'Financial closing access denied' using errcode='42501'; end if;
 if p_month is null or extract(day from p_month)<>1 or p_month>date_trunc('month',now() at time zone 'Asia/Yangon')::date then
 raise exception 'Invalid closing month' using errcode='22023'; end if;
 if action_name not in ('INIT','ATTACH','VERIFY','RETURN_CASE','SUBMIT','APPROVE','REOPEN') or length(n)<8 or length(n)>2000 then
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
 if action_name in ('ATTACH','VERIFY','RETURN_CASE') then
  if p.state<>'OPEN' then raise exception 'Reopen the evidence pack before making changes'; end if;
  select * into c from public.be_close_review_case_v1 where id=p_case and month_start=p_month for update;
  if not found then raise exception 'Unknown case in selected month'; end if;
  if action_name='ATTACH' then
   if c.state='VERIFIED' then raise exception 'Return case before attaching more evidence'; end if;
   if p_path is null or split_part(p_path,'/',1)<>c.id::text or split_part(p_path,'/',2)<>a::text or position('..' in p_path)>0
      or not exists(select 1 from storage.objects o where o.bucket_id='financial-close-evidence' and o.name=p_path)
   then raise exception 'Uploaded evidence does not exist for this case'; end if;
   insert into public.be_close_review_document_v1(case_id,object_path,uploaded_by,note) values(c.id,p_path,a,n) on conflict(object_path) do nothing;
   if not found then return jsonb_build_object('ok',true,'duplicate_ignored',true); end if;
   update public.be_close_review_case_v1 set state='EVIDENCE_READY',reviewer=null,reviewed_at=null,review_note=null where id=c.id;
  elsif action_name='VERIFY' then
   if c.state<>'EVIDENCE_READY' or not exists(select 1 from public.be_close_review_document_v1 d join storage.objects o on o.bucket_id='financial-close-evidence' and o.name=d.object_path where d.case_id=c.id)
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
   values(p_month,c.id,a,action_name,n,jsonb_build_object('prior_state',c.state,'object_path',case when action_name='ATTACH' then p_path else null end));
 elsif action_name='SUBMIT' then
  if p.state<>'OPEN' then raise exception 'Only open evidence packs can be submitted'; end if;
  if p_month>=date_trunc('month',now() at time zone 'Asia/Yangon')::date then raise exception 'Current month is not complete'; end if;
  if (select count(*) from public.be_close_review_case_v1 where month_start=p_month and source_key like 'CHECK:%')<>7
     or exists(select 1 from public.be_close_review_case_v1 where month_start=p_month and state<>'VERIFIED')
  then raise exception 'All evidence checks and imported exceptions must be independently verified'; end if;
  update public.be_close_review_period_v1 set state='SUBMITTED',submitted_by=a,submitted_at=now(),approved_by=null,approved_at=null,approval_snapshot=null where month_start=p_month;
  insert into public.be_close_review_audit_v1(month_start,actor,action,note) values(p_month,a,action_name,n);
 elsif action_name='APPROVE' then
  if not coalesce(public.be_accounting_can_v1('period_close'),false) then raise exception 'Ledger administrator approval required' using errcode='42501'; end if;
  if p.state<>'SUBMITTED' or p.submitted_by is null or p.submitted_by=a then raise exception 'Different authorized approver required' using errcode='42501'; end if;
  if p_month>=date_trunc('month',now() at time zone 'Asia/Yangon')::date or exists(select 1 from public.be_close_review_case_v1 where month_start=p_month and state<>'VERIFIED')
  then raise exception 'Evidence pack is incomplete'; end if;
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
revoke all on function private.be_close_review_action_impl_v1(date,text,uuid,text,text) from public,anon;
grant execute on function private.be_close_review_action_impl_v1(date,text,uuid,text,text) to authenticated;
-- Exposed invoker wrapper; authorization and privilege elevation confined to private schema.
create function public.be_close_review_action_v1(p_month date,p_action text,p_case uuid default null,p_note text default '',p_path text default null)
returns jsonb language sql security invoker set search_path='' as $$
 select private.be_close_review_action_impl_v1(p_month,p_action,p_case,p_note,p_path)
$$;
revoke all on function public.be_close_review_action_v1(date,text,uuid,text,text) from public,anon;
grant execute on function public.be_close_review_action_v1(date,text,uuid,text,text) to authenticated;

-- Workspace returns complete month-scoped data (no REST pagination truncation).
create function public.be_close_review_workspace_v1(p_month date) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
begin
 if not private.be_close_review_allowed_v1() then raise exception 'Financial closing access denied' using errcode='42501'; end if;
 if p_month is null or extract(day from p_month)<>1 then raise exception 'Select a month'; end if;
 return jsonb_build_object(
  'month',p_month,'actor',auth.uid(),'can_approve',coalesce(public.be_accounting_can_v1('period_close'),false),
  'period',(select to_jsonb(p) from public.be_close_review_period_v1 p where p.month_start=p_month),
  'source',(select review_detail->'documentary_reconciliation_v2' from public.be_financial_close_evidence_v1 where month_start=p_month),
  'cases',coalesce((select jsonb_agg(to_jsonb(c) order by c.category,c.source_key) from public.be_close_review_case_v1 c where c.month_start=p_month),'[]'),
  'documents',coalesce((select jsonb_agg(to_jsonb(d) order by d.created_at) from public.be_close_review_document_v1 d join public.be_close_review_case_v1 c on c.id=d.case_id where c.month_start=p_month),'[]'),
  'references',coalesce((select jsonb_agg(to_jsonb(r) order by r.kind,r.source_key) from public.be_close_review_reference_v1 r where r.month_start=p_month),'[]'),
  'audit',coalesce((select jsonb_agg(to_jsonb(x) order by x.id desc) from (select * from public.be_close_review_audit_v1 where month_start=p_month order by id desc limit 200) x),'[]'));
end $$;
revoke all on function public.be_close_review_workspace_v1(date) from public,anon;
grant execute on function public.be_close_review_workspace_v1(date) to authenticated;
