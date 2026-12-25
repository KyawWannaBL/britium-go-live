-- Production-compatible Finance update. Preserve existing production history, wallets and settlement sources.
-- Function-only changes; no ledger, receipt, task, user or enforcement configuration writes.
CREATE OR REPLACE FUNCTION private.be_close_review_action_impl_v1(p_month date, p_action text, p_case uuid, p_note text, p_path text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  if exists(select 1 from public.be_close_review_document_v1 d join public.be_close_review_case_v1 linked_case on linked_case.id=d.case_id where linked_case.month_start=p_month and d.external_document_id is not null and not exists(select 1 from public.be_close_document_status_v1 x where x.id=d.external_document_id and x.uploaded and x.decision='VERIFIED')) then raise exception 'A linked source document is no longer verified'; end if;
  update public.be_close_review_period_v1 set state='SUBMITTED',submitted_by=a,submitted_at=now(),approved_by=null,approved_at=null,approval_snapshot=null where month_start=p_month;
  insert into public.be_close_review_audit_v1(month_start,actor,action,note) values(p_month,a,action_name,n);
 elsif action_name='APPROVE' then
  if not coalesce(public.be_accounting_can_v1('period_close'),false) then raise exception 'Ledger administrator approval required' using errcode='42501'; end if;
  if p.state<>'SUBMITTED' or p.submitted_by is null or p.submitted_by=a then raise exception 'Different authorized approver required' using errcode='42501'; end if;
  if p_month>=date_trunc('month',now() at time zone 'Asia/Yangon')::date or (select count(*) from public.be_close_review_case_v1 where month_start=p_month and source_key like 'CHECK:%' and task_status='VERIFIED' and state='VERIFIED')<>8 or exists(select 1 from public.be_close_review_case_v1 where month_start=p_month and state<>'VERIFIED')
  then raise exception 'Evidence pack is incomplete'; end if;
  if exists(select 1 from public.be_close_review_document_v1 d join public.be_close_review_case_v1 linked_case on linked_case.id=d.case_id where linked_case.month_start=p_month and d.external_document_id is not null and not exists(select 1 from public.be_close_document_status_v1 x where x.id=d.external_document_id and x.uploaded and x.decision='VERIFIED')) then raise exception 'A linked source document is no longer verified'; end if;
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
end $function$;

CREATE OR REPLACE FUNCTION public.be_finance_portal_center()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_finance jsonb;
  v_control jsonb;
  v_wallet jsonb;
  v_today_receipts numeric;
begin
  -- Add only for authorized Finance reporting users. Preserve all legacy response keys.
  if auth.uid() is not null and (public.be_accounting_can_v1('finance_entry') or public.be_accounting_can_v1('finance_review') or public.be_accounting_can_v1('financial_reports')) then
    select coalesce(sum(r.cashier_actual_mmk),0) into v_today_receipts
    from public.be_finance_cashier_way_receipts_v1 r
    where r.work_date=private.be_finance_daily_business_date_v2(now());
  end if;
  v_finance := public.be_finance_wayplan_cod_center(300);
  v_control := public.be_enterprise_control_tower(300);
  -- Read-only wallet summary. Never run workforce-wallet synchronization while loading Finance.
  select jsonb_build_object('summary',jsonb_build_object(
    'total_records',count(*),
    'pending_amount',coalesce(sum(w.amount) filter (where w.wallet_status='PENDING'),0),
    'paid_amount',coalesce(sum(w.amount) filter (where w.wallet_status='PAID'),0),
    'rider_amount',coalesce(sum(w.amount) filter (where w.worker_role='RIDER'),0),
    'driver_amount',coalesce(sum(w.amount) filter (where w.worker_role='DRIVER'),0),
    'helper_amount',coalesce(sum(w.amount) filter (where w.worker_role='HELPER'),0)
  )) into v_wallet
  from public.be_workforce_wallets w
  where w.delivery_way_id is not null and w.worker_code is not null
    and w.worker_code <> 'UNKNOWN' and w.amount > 0
    and exists (
      select 1 from public.delivery_waybills dw
      join public.be_bulk_upload_batches b
        on b.batch_id::text = dw.raw_row->>'source_bulk_batch_id'
      where b.module_code='DATA_ENTRY' and b.status='ACTIVE'
        and coalesce(dw.delivery_way_id,dw.deliver_way_id)=w.delivery_way_id
    );

  return jsonb_build_object(
    'ok', true,
    'source', 'be_finance_portal_center',
    'today_revenue', coalesce((v_finance->'summary'->>'total_collected')::numeric, 0),
    'today_cashier_receipts', v_today_receipts,
    'pending_cod_collection', coalesce((v_finance->'summary'->>'pending_settlement')::numeric, 0),
    'settlement_queue', coalesce((v_finance->>'count')::integer, 0),
    'finance_holds', coalesce((v_control->'summary'->>'failed_or_returned')::integer, 0),
    'finance_summary', v_finance->'summary',
    'control_summary', v_control->'summary',
    'wallet_summary', v_wallet->'summary',
    'cod_rows', v_finance->'rows'
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.be_finance_live_wayplan_dashboard_v1(p_work_date date DEFAULT NULL::date, p_vehicle text DEFAULT NULL::text, p_worker text DEFAULT NULL::text, p_status text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
declare
  v_date date:=coalesce(p_work_date,private.be_finance_daily_business_date_v2(now()));
begin
  if auth.uid() is null or not (
    public.be_accounting_can_v1('finance_entry')
    or public.be_accounting_can_v1('finance_review')
    or public.be_accounting_can_v1('financial_reports')
  ) then
    return jsonb_build_object('ok',false,'code','UNAUTHORIZED');
  end if;

  return jsonb_build_object(
    'ok',true,
    'work_date',v_date,
    'cashier_receipt_basis','CASHIER_WORK_DATE_V1',
    'rows',coalesce((
      with receipt_by_plan as (
        select r.wayplan_id,
          coalesce(sum(r.cashier_actual_mmk),0) total_receipts,
          coalesce(sum(r.cashier_actual_mmk) filter(where upper(r.payment_method)='CASH'),0) cash_receipts,
          coalesce(sum(r.cashier_actual_mmk) filter(where upper(r.payment_method) in ('DIGITAL','QR','BANK_TRANSFER','MOBILE_WALLET','MOBILE_BANKING','KBZ_PAY','WAVE_PAY','AYA_PAY','CB_PAY')),0) digital_receipts,
          coalesce(sum(r.cashier_actual_mmk) filter(where upper(r.payment_method) not in ('CASH','DIGITAL','QR','BANK_TRANSFER','MOBILE_WALLET','MOBILE_BANKING','KBZ_PAY','WAVE_PAY','AYA_PAY','CB_PAY')),0) other_receipts
        from public.be_finance_cashier_way_receipts_v1 r
        where r.work_date=v_date and r.wayplan_id is not null
        group by r.wayplan_id
      )
      select jsonb_agg(to_jsonb(x) order by x.vehicle_plate,x.wayplan_id)
      from (
        select
          w.wayplan_id,
          coalesce(nullif(w.vehicle_code,''),nullif(w.vehicle_name,''),'UNASSIGNED') vehicle_plate,
          w.vehicle_name,
          w.driver_code,
          w.driver_name,
          w.rider_code,
          w.rider_name,
          w.helper_code,
          w.helper_name,
          count(s.delivery_way_id)::int total_ways,
          coalesce(sum(s.cod_amount),0)::numeric opening_cod_amount,
          count(*) filter(where upper(coalesce(s.stop_status,s.rider_status,s.dispatch_status,'')) in ('DELIVERED','COMPLETED'))::int dropped_ways,
          count(*) filter(where upper(coalesce(s.stop_status,s.rider_status,s.dispatch_status,'')) in ('FAILED_DELIVERY','DELIVERY_FAILED','ATTEMPTED_FAILED','RETURN_TO_WAREHOUSE','RTO'))::int failed_ways,
          count(*) filter(where upper(coalesce(s.stop_status,s.rider_status,s.dispatch_status,'')) not in ('DELIVERED','COMPLETED','FAILED_DELIVERY','DELIVERY_FAILED','ATTEMPTED_FAILED','RETURN_TO_WAREHOUSE','RTO','CANCELLED'))::int remaining_ways,
          coalesce(sum(s.cod_collected) filter(where upper(coalesce(s.metadata->>'payment_mode',''))='CASH'),0)::numeric cash_collected,
          coalesce(sum(s.cod_collected) filter(where upper(coalesce(s.metadata->>'payment_mode','')) in ('QR','BANK_TRANSFER','MOBILE_WALLET','MOBILE_BANKING')),0)::numeric mobile_banking_collected,
          coalesce(sum(s.cod_collected),0)::numeric actual_collected,
          greatest(coalesce(sum(s.cod_amount),0)-coalesce(sum(s.cod_collected),0),0)::numeric cod_left,
          coalesce(max(rp.total_receipts),0) cashier_total_receipts,
          coalesce(max(rp.cash_receipts),0) cashier_cash_receipts,
          coalesce(max(rp.digital_receipts),0) cashier_digital_receipts,
          coalesce(max(rp.other_receipts),0) cashier_other_receipts,
          count(distinct s.delivery_way_id) filter(where upper(coalesce(s.stop_status,s.rider_status,s.dispatch_status,'')) in ('DELIVERED','COMPLETED')
            and (s.delivered_at at time zone 'Asia/Yangon')::date=v_date and cr.delivery_way_id is null)::int unknown_receipt_count,
          count(*) filter(where s.cod_amount is null)::int opening_cod_unknown_count,
          upper(coalesce(w.wayplan_status,'UNKNOWN')) wayplan_status,
          max(s.updated_at) last_activity_at
        from public.be_wayplan_dispatches w
        join public.be_wayplan_dispatch_stops s on s.wayplan_id=w.wayplan_id
        left join receipt_by_plan rp on rp.wayplan_id=w.wayplan_id
        left join public.be_finance_cashier_way_receipts_v1 cr on cr.wayplan_id=s.wayplan_id and cr.delivery_way_id=s.delivery_way_id and cr.work_date=v_date
        where ((coalesce(w.dispatched_at,w.planned_at,w.created_at) at time zone 'Asia/Yangon')::date=v_date or exists (select 1 from public.be_wayplan_dispatch_stops today_stop where today_stop.wayplan_id=w.wayplan_id and (today_stop.delivered_at at time zone 'Asia/Yangon')::date=v_date and upper(coalesce(today_stop.stop_status,today_stop.rider_status,today_stop.dispatch_status,'')) in ('DELIVERED','COMPLETED')) or rp.wayplan_id is not null)
          and (nullif(btrim(coalesce(p_vehicle,'')),'') is null
            or coalesce(w.vehicle_code,w.vehicle_name,'') ilike '%'||p_vehicle||'%')
          and (nullif(btrim(coalesce(p_worker,'')),'') is null
            or coalesce(w.driver_code,'') ilike '%'||p_worker||'%'
            or coalesce(w.driver_name,'') ilike '%'||p_worker||'%'
            or coalesce(w.rider_code,'') ilike '%'||p_worker||'%'
            or coalesce(w.rider_name,'') ilike '%'||p_worker||'%'
            or coalesce(w.helper_code,'') ilike '%'||p_worker||'%'
            or coalesce(w.helper_name,'') ilike '%'||p_worker||'%')
          and (nullif(btrim(coalesce(p_status,'')),'') is null or upper(coalesce(w.wayplan_status,''))=upper(p_status))
        group by w.wayplan_id,w.vehicle_code,w.vehicle_name,w.driver_code,w.driver_name,w.rider_code,w.rider_name,w.helper_code,w.helper_name,w.wayplan_status
      ) x
    ),'[]'::jsonb)
  );
end
$function$;
