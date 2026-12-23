-- Bridge verified cross-screen Finance documents into individual closing cases.
-- References only; the file is not copied and no business or accounting transaction is changed.
alter table public.be_close_review_document_v1
 add column bucket_id text not null default 'financial-close-evidence' check(bucket_id in ('financial-close-evidence','financial-close-documents-v1')),
 add column storage_path text,
 add column external_document_id uuid references public.be_close_documents_v1(id),
 add column display_name text,
 add check((external_document_id is null and bucket_id='financial-close-evidence' and storage_path is null) or (external_document_id is not null and bucket_id='financial-close-documents-v1' and storage_path is not null));
create index be_close_review_external_document_idx on public.be_close_review_document_v1(external_document_id) where external_document_id is not null;
-- Defense in depth against future broad permissive storage policies.
create policy close_review_evidence_select_guard on storage.objects as restrictive for select to authenticated using(
 bucket_id<>'financial-close-evidence' or ((select private.be_close_review_allowed_v1()) and
 (split_part(name,'/',2)=(select auth.uid())::text or exists(select 1 from public.be_close_review_document_v1 d where d.object_path=name))));
create policy close_review_evidence_insert_guard on storage.objects as restrictive for insert to authenticated with check(
 bucket_id<>'financial-close-evidence' or ((select private.be_close_review_allowed_v1()) and split_part(name,'/',2)=(select auth.uid())::text and position('..' in name)=0
 and exists(select 1 from public.be_close_review_case_v1 c join public.be_close_review_period_v1 p using(month_start) where c.id::text=split_part(name,'/',1) and c.state<>'VERIFIED' and p.state='OPEN')));
create policy close_review_evidence_anon_guard on storage.objects as restrictive for select to anon using(bucket_id<>'financial-close-evidence');
create policy close_review_evidence_anon_insert_guard on storage.objects as restrictive for insert to anon with check(bucket_id<>'financial-close-evidence');
create policy close_review_evidence_no_replace on storage.objects as restrictive for update to public using(bucket_id<>'financial-close-evidence') with check(bucket_id<>'financial-close-evidence');
create policy close_review_evidence_no_delete on storage.objects as restrictive for delete to public using(bucket_id<>'financial-close-evidence');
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
  if (select count(*) from public.be_close_review_case_v1 where month_start=p_month and source_key like 'CHECK:%')<>7
     or exists(select 1 from public.be_close_review_case_v1 where month_start=p_month and state<>'VERIFIED')
  then raise exception 'All evidence checks and imported exceptions must be independently verified'; end if;
  if exists(select 1 from public.be_close_review_document_v1 d join public.be_close_review_case_v1 c on c.id=d.case_id where c.month_start=p_month and d.external_document_id is not null and not exists(select 1 from public.be_close_document_status_v1 x where x.id=d.external_document_id and x.uploaded and x.decision='VERIFIED')) then raise exception 'A linked source document is no longer verified'; end if;
  update public.be_close_review_period_v1 set state='SUBMITTED',submitted_by=a,submitted_at=now(),approved_by=null,approved_at=null,approval_snapshot=null where month_start=p_month;
  insert into public.be_close_review_audit_v1(month_start,actor,action,note) values(p_month,a,action_name,n);
 elsif action_name='APPROVE' then
  if not coalesce(public.be_accounting_can_v1('period_close'),false) then raise exception 'Ledger administrator approval required' using errcode='42501'; end if;
  if p.state<>'SUBMITTED' or p.submitted_by is null or p.submitted_by=a then raise exception 'Different authorized approver required' using errcode='42501'; end if;
  if p_month>=date_trunc('month',now() at time zone 'Asia/Yangon')::date or exists(select 1 from public.be_close_review_case_v1 where month_start=p_month and state<>'VERIFIED')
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
create or replace function public.be_close_review_workspace_v1(p_month date) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
begin
 if not private.be_close_review_allowed_v1() then raise exception 'Financial closing access denied' using errcode='42501'; end if;
 if p_month is null or extract(day from p_month)<>1 then raise exception 'Select a month'; end if;
 return jsonb_build_object(
  'month',p_month,'actor',auth.uid(),'can_approve',coalesce(public.be_accounting_can_v1('period_close'),false),
  'period',(select to_jsonb(p) from public.be_close_review_period_v1 p where p.month_start=p_month),
  'source',(select review_detail->'documentary_reconciliation_v2' from public.be_financial_close_evidence_v1 where month_start=p_month),
  'cases',coalesce((select jsonb_agg(to_jsonb(c) order by c.category,c.source_key) from public.be_close_review_case_v1 c where c.month_start=p_month),'[]'),
  'available_documents',coalesce((select jsonb_agg(jsonb_build_object('id',d.id,'workstream',d.workstream,'reference',d.reference,'original_filename',d.original_filename,'verified_amount_mmk',d.verified_amount_mmk,'existing_record_ref',d.existing_record_ref) order by d.created_at desc) from public.be_close_document_status_v1 d where d.month_start=p_month and d.uploaded and d.decision='VERIFIED'),'[]'),
  'documents',coalesce((select jsonb_agg(to_jsonb(d) order by d.created_at) from public.be_close_review_document_v1 d join public.be_close_review_case_v1 c on c.id=d.case_id where c.month_start=p_month),'[]'),
  'references',coalesce((select jsonb_agg(to_jsonb(r) order by r.kind,r.source_key) from public.be_close_review_reference_v1 r where r.month_start=p_month),'[]'),
  'audit',coalesce((select jsonb_agg(to_jsonb(x) order by x.id desc) from (select * from public.be_close_review_audit_v1 where month_start=p_month order by id desc limit 200) x),'[]'));
end $$;
