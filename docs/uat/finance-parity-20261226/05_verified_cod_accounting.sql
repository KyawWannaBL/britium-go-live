-- UAT ONLY. Production's equivalent COD review and verified accounting adapter are intentionally
-- adapted to the isolated sandbox's current dispatch-stop source and Finance-seat permissions.
-- Empty new route register; never backfill production transactions or post automatic journals.
create table public.be_wayplan_cod_settlements (
 id uuid primary key default gen_random_uuid(), wayplan_id text not null, delivery_way_id text not null unique,
 waybill_no text,pickup_id text,rider_code text,rider_name text,recipient_name text,recipient_phone text,
 cod_expected numeric(18,2),cod_collected numeric(18,2),delivery_fee numeric(18,2),
 settlement_status text not null default 'PENDING_SETTLEMENT' check(settlement_status in ('PENDING_SETTLEMENT','REJECTED','SETTLED')),
 delivered_at timestamptz,settled_at timestamptz,settlement_reference text,metadata jsonb not null default '{}',
 created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
 check(cod_expected>=0 and (cod_collected is null or cod_collected>=0))
);
alter table public.be_wayplan_cod_settlements enable row level security;
revoke all on public.be_wayplan_cod_settlements from public,anon,authenticated;
-- No direct access to the new register. Projection via explicitly guarded RPC only.
insert into public.be_chart_of_accounts(account_code,account_name,account_type,normal_balance,report_group,is_postable,is_active,metadata)
 values('111004','Rider Cash / COD Holding','ASSET','DEBIT','COD_CLEARING',true,true,'{"uat_source":"production_chart_structure_only"}')
 on conflict(account_code) do nothing;
create function private.be_uat_cod_review_access_v1() returns boolean language sql stable security definer set search_path='' as $$
 select private.be_uat_cashier_access_v1(false,false) and public.be_accounting_can_v1('finance_review')
 and (public.be_login_access_profile()->>'role'='super-admin' or exists(select 1 from private.uat_department_assignments_v1 d where d.uid=auth.uid() and d.home='YGN' and d.territory=d.home and d.role_code='finance' and not d.pending and d.department='finance' and d.responsibility in ('review','approval')))
$$;
revoke all on function private.be_uat_cod_review_access_v1() from public,anon,authenticated;
create or replace function public.be_finance_cod_sync_v48(p_wayplan_id text default null) returns jsonb
 language plpgsql security definer set search_path=pg_catalog,public as $$
declare n integer; q integer; v_plan text:=nullif(btrim(p_wayplan_id),'');
begin
 if not private.be_uat_cashier_access_v1(false,false) or not (private.be_uat_cashier_access_v1(true,false) or private.be_uat_cod_review_access_v1()) then raise exception 'Authorized HQ Finance seat required' using errcode='42501'; end if;
 if v_plan is null then raise exception 'Explicit Wayplan ID required; no global sync'; end if;
 if not exists(select 1 from public.be_wayplan_dispatches w where w.wayplan_id=v_plan) then raise exception 'Unknown Wayplan';end if;
 with src as (
 select s.delivery_way_id,s.wayplan_id,s.pickup_id,s.waybill_no,w.rider_code,w.rider_name,w.driver_code,w.driver_name,
   d.cod_amount expected_cod, s.cod_collected, d.delivery_fee,d.item_price,s.delivered_at,
   coalesce(nullif(s.rider_proof_url,''),nullif(s.proof_url,''),nullif(s.receiver_signature_url,'')) proof
 from public.be_wayplan_dispatch_stops s join public.be_wayplan_dispatches w on w.wayplan_id=s.wayplan_id
 join public.be_data_entry_parcel_details d on d.delivery_way_id=s.delivery_way_id
 where s.wayplan_id=v_plan and upper(coalesce(s.stop_status,s.rider_status,s.dispatch_status,'')) in ('DELIVERED','COMPLETED')
 and upper(d.parcel_status) in ('DELIVERED','COMPLETED') and d.financial_validation_status='OK' and d.cod_amount>=0
 and (select count(*) from public.be_data_entry_parcel_details x where x.delivery_way_id=s.delivery_way_id)=1
 and (select count(*) from public.be_wayplan_dispatch_stops x where x.delivery_way_id=s.delivery_way_id and x.wayplan_id=v_plan)=1
 and not exists(select 1 from public.be_finance_cod_settlements_v48 f where f.delivery_way_id=s.delivery_way_id and f.wayplan_id<>v_plan)
 )
 insert into public.be_finance_cod_settlements_v48(delivery_way_id,wayplan_id,pickup_id,batch_waybill_no,rider_code,rider_name,driver_code,driver_name,expected_cod,reported_collected,rider_remittance,delivery_fee,item_value,proof_status,proof_reference,settlement_status,variance_type,variance_amount,delivered_at,metadata)
 select delivery_way_id,wayplan_id,pickup_id,waybill_no,rider_code,rider_name,driver_code,driver_name,expected_cod,coalesce(cod_collected,0),0,coalesce(delivery_fee,0),coalesce(item_price,0),case when proof is null then 'MISSING' else 'AVAILABLE' end,proof,case when expected_cod=0 then 'NOT_REQUIRED' when proof is null then 'PENDING_PROOF' else 'PENDING_REMITTANCE' end,case when proof is null then 'MISSING_PROOF' when expected_cod>0 then 'MISSING_REMITTANCE' else 'NONE' end,-expected_cod,delivered_at,jsonb_build_object('source','UAT_DISPATCH_STOP','source_business_date',(delivered_at at time zone 'Asia/Yangon')::date)
 from src on conflict(delivery_way_id) do update set
 reported_collected=excluded.reported_collected,proof_reference=coalesce(excluded.proof_reference,be_finance_cod_settlements_v48.proof_reference),
 proof_status=case when be_finance_cod_settlements_v48.proof_status in('VERIFIED','WAIVED') then be_finance_cod_settlements_v48.proof_status else excluded.proof_status end,updated_at=clock_timestamp()
 where be_finance_cod_settlements_v48.settlement_status in ('PENDING_PROOF','PENDING_REMITTANCE','READY_TO_SETTLE','NOT_REQUIRED') and be_finance_cod_settlements_v48.wayplan_id=v_plan;
 get diagnostics n=row_count;
 insert into public.be_wayplan_cod_settlements(wayplan_id,delivery_way_id,waybill_no,pickup_id,rider_code,rider_name,cod_expected,cod_collected,delivery_fee,delivered_at,metadata,settlement_status,settled_at,settlement_reference)
 select f.wayplan_id,f.delivery_way_id,f.batch_waybill_no,f.pickup_id,f.rider_code,f.rider_name,f.expected_cod,f.reported_collected,f.delivery_fee,f.delivered_at,
 jsonb_build_object('source','UAT_V48','driver_code',f.driver_code,'driver_name',f.driver_name,'source_status',f.settlement_status,'source_business_date',(f.delivered_at at time zone 'Asia/Yangon')::date),
 case when f.settlement_status='SETTLED' then 'SETTLED' else 'PENDING_SETTLEMENT' end,f.settled_at,f.settlement_reference
 from public.be_finance_cod_settlements_v48 f where f.wayplan_id=v_plan and f.settlement_status<>'VOID'
 on conflict(delivery_way_id) do update set cod_expected=excluded.cod_expected,cod_collected=excluded.cod_collected,delivery_fee=excluded.delivery_fee,metadata=excluded.metadata,updated_at=clock_timestamp()
 where be_wayplan_cod_settlements.settlement_status='PENDING_SETTLEMENT' and not (be_wayplan_cod_settlements.metadata?'finance_review_status') and be_wayplan_cod_settlements.wayplan_id=v_plan
 and (be_wayplan_cod_settlements.cod_expected,be_wayplan_cod_settlements.cod_collected,be_wayplan_cod_settlements.metadata) is distinct from (excluded.cod_expected,excluded.cod_collected,excluded.metadata);
 get diagnostics q=row_count;
 return jsonb_build_object('ok',true,'wayplan_id',v_plan,'synced_rows',n,'review_rows',q,'scope','UAT_ONLY');
end $$;
revoke all on function public.be_finance_cod_sync_v48(text) from public,anon,authenticated;
grant execute on function public.be_finance_cod_sync_v48(text) to authenticated;

CREATE OR REPLACE FUNCTION private.be_accounting_sync_verified_cod_way_v2(p_way text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
 w text:=upper(btrim(coalesce(p_way,'')));
 f public.be_finance_cod_settlements_v48%rowtype;
 amount numeric; dcount int; rcount int; ccount int; cash_total numeric; method text;
 rider_acct uuid; liability_acct uuid; cash_acct uuid;
 kind text; v_event_id uuid; prior public.be_accounting_events%rowtype; link_count int;
 src jsonb; fp text; outcome jsonb; outcomes jsonb:='{}'::jsonb;
 event_dt date; debit_acct uuid; credit_acct uuid; v_status text; v_desc text; v_reason text;
begin
 if w='' then return jsonb_build_object('ok',false,'code','WAY_REQUIRED'); end if;
 select * into f from public.be_finance_cod_settlements_v48 where delivery_way_id=w for share;
 if not found or upper(coalesce(f.settlement_status,''))<>'SETTLED' then
  return jsonb_build_object('ok',false,'code','NOT_SETTLED','way',w);
 end if;
 amount:=f.settled_amount;
 if amount is null or amount<0 or f.expected_cod is distinct from amount or f.reported_collected is distinct from amount or f.rider_remittance is distinct from amount or nullif(btrim(f.settlement_reference),'') is null then
  return jsonb_build_object('ok',false,'code','FINANCE_EVIDENCE_MISMATCH','way',w);
 end if;
 select count(*) into dcount from public.be_data_entry_parcel_details d where d.delivery_way_id=w and d.cod_amount=amount and upper(d.parcel_status) in ('DELIVERED','COMPLETED') and upper(d.financial_validation_status)='OK';
 select count(*) into rcount from public.be_wayplan_cod_settlements r where r.delivery_way_id=w and r.cod_expected=amount and r.cod_collected=amount and upper(r.settlement_status)='SETTLED';
 select count(*),sum(c.cashier_actual_mmk),min(upper(c.payment_method)) into ccount,cash_total,method from public.be_finance_cashier_way_receipts_v1 c where c.delivery_way_id=w;
 if dcount<>1 or rcount<>1 or ccount<>1 or cash_total is distinct from amount then
  return jsonb_build_object('ok',false,'code','SOURCE_RECONCILIATION_REQUIRED','way',w,'data_entry',dcount,'route',rcount,'cashier',ccount);
 end if;
 if amount=0 then return jsonb_build_object('ok',true,'code','NO_POSITIVE_COD','way',w); end if;
 select id into strict rider_acct from public.be_chart_of_accounts where account_code='111004' and is_active and is_postable;
 select id into strict liability_acct from public.be_chart_of_accounts where account_code='212003' and is_active and is_postable;
 select id into strict cash_acct from public.be_chart_of_accounts where account_code='111001' and is_active and is_postable;
 if rider_acct=liability_acct or rider_acct=cash_acct then raise exception 'Invalid COD account configuration'; end if;
 src:=jsonb_build_object('source_reference',w,'delivery_way_id',w,'wayplan_id',f.wayplan_id,'rider_code',f.rider_code,
  'expected_cod',f.expected_cod,'reported_collected',f.reported_collected,'rider_remittance',f.rider_remittance,
  'settled_amount',amount,'settlement_status',f.settlement_status,'delivered_at',f.delivered_at,'settled_at',f.settled_at,
  'remitted_at',f.remitted_at,'settlement_reference',f.settlement_reference,'remittance_reference',f.remittance_reference,
  'cashier_amount',cash_total,'cashier_payment_method',method,'payment_mode',f.payment_mode);
 foreach kind in array array['COD_COLLECTED','RIDER_COD_REMITTED'] loop
  prior:=null;
  select e.* into prior from public.be_accounting_events e
   where e.source_system='COD' and e.source_table='be_finance_cod_settlements_v48' and e.source_record_id=w and e.event_type=kind and e.accounting_version='COD_V93' for update;
  if prior.id is not null then
   select count(*) into link_count from public.be_accounting_source_links l where l.event_id=prior.id and l.journal_id is null;
   if prior.posted_journal_id is not null or prior.review_status not in ('REVIEW_PENDING','NEEDS_REVIEW','DRAFT','SYNC_FAILED') or link_count<>1 or exists(select 1 from public.be_journal_entries j where j.source_event_id=prior.id) then
    outcomes:=outcomes||jsonb_build_object(kind,jsonb_build_object('code','PROTECTED_EXISTING_EVENT','event_id',prior.id)); continue;
   end if;
  end if;
  if kind='COD_COLLECTED' then
   event_dt:=(coalesce(f.delivered_at,f.created_at) at time zone 'Asia/Yangon')::date;
   debit_acct:=rider_acct; credit_acct:=liability_acct; v_status:='REVIEW_PENDING'; v_reason:='Verified COD collection; credit Unsettled COD, no revenue recognition';
   v_desc:='COD collected by field team - '||w;
  else
   event_dt:=(coalesce(f.settled_at,f.remitted_at) at time zone 'Asia/Yangon')::date;
   credit_acct:=rider_acct;
   debit_acct:=case when method='CASH' then cash_acct else null end;
   v_status:=case when debit_acct is not null then 'REVIEW_PENDING' else 'NEEDS_REVIEW' end;
   v_reason:=case when debit_acct is not null then 'Verified cashier cash receipt; clear rider COD holding' else 'Digital or noncash receipt: confirm destination wallet/bank before generating journal lines' end;
   v_desc:='COD remitted to Finance - '||w;
  end if;
  fp:=md5(jsonb_build_object('policy','VERIFIED_COD_WAY_V2','source',src,'kind',kind,'debit',debit_acct,'credit',credit_acct,'date',event_dt)::text);
  outcome:=public.be_accounting_upsert_event_v1('COD','be_finance_cod_settlements_v48',w,kind,'COD_V93',event_dt,v_desc,'MMK',amount,src,fp,v_status,f.updated_at,
   coalesce(prior.metadata,'{}'::jsonb)||jsonb_build_object('adapter','be_accounting_sync_verified_cod_way_v2','evidence_verified',true,'revenue_recognition',false,
   'reason',v_reason,'previous_draft_amount',prior.total_amount,'settlement_reference',f.settlement_reference,'cashier_method',method));
  if not coalesce((outcome->>'ok')::boolean,false) then raise exception 'COD accounting upsert failed: %',outcome; end if;
  v_event_id:=(outcome->>'event_id')::uuid;
  if outcome->>'code' in ('CREATED','UPDATED_PENDING_EVENT') then
   delete from public.be_accounting_event_lines l where l.event_id=v_event_id;
   if debit_acct is not null then
    insert into public.be_accounting_event_lines(event_id,account_id,sequence_no,debit_amount,credit_amount,rider_or_employee_id,description,metadata)
    values(v_event_id,debit_acct,10,amount,0,nullif(f.rider_code,''),v_desc,jsonb_build_object('source_reference',w,'policy','VERIFIED_COD_WAY_V2')),
          (v_event_id,credit_acct,20,0,amount,nullif(f.rider_code,''),case when kind='COD_COLLECTED' then 'Unsettled COD liability - '||w else 'Clear rider COD holding - '||w end,jsonb_build_object('source_reference',w,'policy','VERIFIED_COD_WAY_V2'));
   end if;
  end if;
  outcomes:=outcomes||jsonb_build_object(kind,outcome||jsonb_build_object('review_status',v_status,'amount',amount,'reason',v_reason));
 end loop;
 return jsonb_build_object('ok',true,'code','DRAFT_SYNC_COMPLETE','way',w,'amount',amount,'cashier_method',method,'events',outcomes);
end;
$function$
;
CREATE OR REPLACE FUNCTION public.be_finance_cod_review_action_v213(p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
declare
 v_lines jsonb;
 v_role text:=public.be_current_role();
 v_actor text:=coalesce(nullif(lower(auth.jwt()->>'email'),''),auth.uid()::text);
 v_id uuid;v_operation uuid;v_action text:=upper(coalesce(p_payload->>'action',''));
 v_reason text:=nullif(btrim(p_payload->>'reason'),'');
 v_ref text:=nullif(btrim(p_payload->>'reference'),'');
 v_method text:=upper(coalesce(p_payload->>'payment_method',''));
 v_amount numeric;v_original numeric;v_adjustment numeric;v_version timestamptz;
 v_row public.be_wayplan_cod_settlements%rowtype;v_before jsonb;v_audit record;v_sync jsonb;
begin
 if auth.uid() is null then return jsonb_build_object('ok',false,'error','AUTH_REQUIRED');end if;
 if not private.be_uat_cod_review_access_v1() then return jsonb_build_object('ok',false,'error','FINANCE_REQUIRED');end if;
 if v_action not in('CONFIRM','REJECT','ADJUST') then return jsonb_build_object('ok',false,'error','INVALID_ACTION');end if;
 begin
  v_id:=(p_payload->>'row_id')::uuid;v_operation:=(p_payload->>'operation_id')::uuid;
  v_version:=(p_payload->>'expected_updated_at')::timestamptz;
 exception when invalid_text_representation or invalid_datetime_format or datetime_field_overflow then
  return jsonb_build_object('ok',false,'error','INVALID_REQUEST');
 end;
 if v_id is null or v_operation is null or v_version is null then return jsonb_build_object('ok',false,'error','INVALID_REQUEST');end if;
 select * into v_row from public.be_wayplan_cod_settlements where id=v_id for update;
 if not found then return jsonb_build_object('ok',false,'error','ROW_NOT_FOUND');end if;
 select metadata into v_audit from public.audit_logs
 where action='FINANCE_COD_REVIEW_'||v_action and entity_id=v_id::text
 and metadata->>'operation_id'=v_operation::text order by id desc limit 1;
 if found then
  if v_audit.metadata->'request_payload' is distinct from p_payload then return jsonb_build_object('ok',false,'error','OPERATION_REUSED');end if;
  return jsonb_build_object('ok',true,'idempotent',true,'row',to_jsonb(v_row));
 end if;
 if exists(select 1 from public.audit_logs where entity_id=v_id::text and action like 'FINANCE_COD_REVIEW_%' and metadata->>'operation_id'=v_operation::text) then return jsonb_build_object('ok',false,'error','OPERATION_REUSED');end if;
 if upper(coalesce(v_row.settlement_status,''))='SETTLED' or v_row.settled_at is not null then return jsonb_build_object('ok',false,'error','SETTLEMENT_LOCKED');end if;
 perform 1 from public.be_finance_cod_settlements_v48 where wayplan_id=v_row.wayplan_id and delivery_way_id=v_row.delivery_way_id for update;
 if exists(select 1 from public.be_finance_cod_settlements_v48 where wayplan_id=v_row.wayplan_id and delivery_way_id=v_row.delivery_way_id and settlement_status='SETTLED') then return jsonb_build_object('ok',false,'error','DOWNSTREAM_SETTLEMENT_LOCKED');end if;
 if v_row.updated_at is distinct from v_version then return jsonb_build_object('ok',false,'error','STALE_REVIEW','message','This row changed. Refresh and review its latest values.');end if;
 if v_action in('REJECT','ADJUST') and v_reason is null then return jsonb_build_object('ok',false,'error','REASON_REQUIRED');end if;
 v_before:=to_jsonb(v_row);
 if v_action='ADJUST' then
  if coalesce(p_payload->>'adjustment_mmk','') !~ '^-?[0-9]+([.][0-9]{1,2})?$' then return jsonb_build_object('ok',false,'error','INVALID_AMOUNT');end if;
  v_amount:=(p_payload->>'adjustment_mmk')::numeric;
  if v_amount=0 then return jsonb_build_object('ok',false,'error','ZERO_ADJUSTMENT');end if;
  if coalesce(v_row.cod_expected,0)+v_amount<0 then return jsonb_build_object('ok',false,'error','NEGATIVE_EXPECTED_AMOUNT');end if;
  v_original:=coalesce((v_row.metadata->>'original_expected_collection')::numeric,v_row.cod_expected,0);
  v_adjustment:=coalesce((v_row.metadata->>'collection_adjustment_mmk')::numeric,0)+v_amount;
  update public.be_wayplan_cod_settlements set cod_expected=coalesce(cod_expected,0)+v_amount,settlement_status='PENDING_SETTLEMENT',
   metadata=coalesce(metadata,'{}'::jsonb)||jsonb_build_object('finance_review_status','ADJUSTED','original_expected_collection',v_original,'collection_adjustment_mmk',v_adjustment,'adjustment_reason',v_reason,'adjusted_by',v_actor,'adjusted_at',clock_timestamp(),'review_reopened_after_correction',v_row.settlement_status='REJECTED'),updated_at=clock_timestamp()
  where id=v_id returning * into v_row;
 elsif v_action='REJECT' then
  update public.be_wayplan_cod_settlements set settlement_status='REJECTED',metadata=coalesce(metadata,'{}'::jsonb)||jsonb_build_object('finance_review_status','REJECTED','rejection_reason',v_reason,'rejected_by',v_actor,'rejected_at',clock_timestamp()),updated_at=clock_timestamp() where id=v_id returning * into v_row;
 else
  if v_row.settlement_status='REJECTED' then return jsonb_build_object('ok',false,'error','REVIEW_REJECTED','message','Correct and adjust the rejected row before confirmation.');end if;
  if coalesce(p_payload->>'actual_collected','')='' then return jsonb_build_object('ok',false,'error','COLLECTION_REQUIRED');end if;
  if p_payload->>'actual_collected' !~ '^[0-9]+([.][0-9]{1,2})?$' then return jsonb_build_object('ok',false,'error','INVALID_AMOUNT');end if;
  v_amount:=(p_payload->>'actual_collected')::numeric;
  if v_ref is null then return jsonb_build_object('ok',false,'error','REFERENCE_REQUIRED');end if;
  if v_method not in('CASH','KBZ_PAY','WAVE_PAY','AYA_PAY','CB_PAY','BANK_TRANSFER','MOBILE_WALLET','QR','MIXED') then return jsonb_build_object('ok',false,'error','PAYMENT_METHOD_REQUIRED');end if;
  if v_amount is distinct from v_row.cod_expected then return jsonb_build_object('ok',false,'error','AMOUNT_MISMATCH','message','Received amount differs from expected collection. Record an explained adjustment before confirming.');end if;
  v_lines:=public.be_validate_collection_allocations_v215(coalesce(p_payload->'payment_allocations',case when v_amount=0 then '[]'::jsonb else jsonb_build_array(jsonb_build_object('method',v_method,'amount',v_amount,'reference',v_ref)) end),v_amount);
  if v_lines is null then return jsonb_build_object('ok',false,'error','PAYMENT_LINES_REQUIRED');end if;
  v_method:=case when jsonb_array_length(v_lines)>1 then 'MIXED' else coalesce(v_lines->0->>'method','CASH') end;
  if exists(select 1 from public.be_finance_cod_settlements_v48 where wayplan_id=v_row.wayplan_id and delivery_way_id=v_row.delivery_way_id and settlement_status='HOLD_EXCEPTION') then return jsonb_build_object('ok',false,'error','FIELD_EXCEPTION_HOLD');end if;
  if exists(select 1 from public.be_finance_cod_settlements_v48 where wayplan_id=v_row.wayplan_id and delivery_way_id=v_row.delivery_way_id and settlement_status='SETTLED') then return jsonb_build_object('ok',false,'error','DOWNSTREAM_SETTLEMENT_LOCKED');end if;
  -- The same source Way, actual receipt, proof and financial validation must be reconciled.
  if not exists(select 1 from public.be_finance_cod_settlements_v48 f where f.delivery_way_id=v_row.delivery_way_id and f.wayplan_id=v_row.wayplan_id and f.proof_status in ('VERIFIED','AVAILABLE','WAIVED') and (f.proof_status='WAIVED' or nullif(btrim(f.proof_reference),'') is not null) and f.settlement_status not in ('VOID','SETTLED') and f.hold_code is null) then return jsonb_build_object('ok',false,'error','DELIVERY_PROOF_OR_EXCEPTION_REVIEW_REQUIRED');end if;
  if (select count(*) from public.be_data_entry_parcel_details d where d.delivery_way_id=v_row.delivery_way_id and d.cod_amount=v_amount and upper(d.parcel_status) in ('DELIVERED','COMPLETED') and upper(d.financial_validation_status)='OK')<>1
  or (select count(*) from public.be_data_entry_parcel_details d where d.delivery_way_id=v_row.delivery_way_id)<>1 then return jsonb_build_object('ok',false,'error','ORIGINAL_VALIDATED_WAY_RECONCILIATION_REQUIRED');end if;
  if not exists(select 1 from public.be_finance_cashier_way_receipts_v1 c where c.delivery_way_id=v_row.delivery_way_id and c.wayplan_id=v_row.wayplan_id and c.cashier_actual_mmk=v_amount and c.evidence_reference=v_ref and c.created_by<>auth.uid() and (case when v_method='CASH' then c.payment_method='CASH' when v_method='MIXED' then c.payment_method='MIXED' else c.payment_method='DIGITAL' end)) then return jsonb_build_object('ok',false,'error','MATCHING_CASHIER_RECEIPT_REQUIRED','message','Register and reconcile the actual cashier receipt, reference and payment method for this Wayplan before confirming.');end if;
  if not exists(select 1 from public.be_wayplan_dispatch_stops s where s.delivery_way_id=v_row.delivery_way_id and s.wayplan_id=v_row.wayplan_id and upper(coalesce(s.stop_status,s.rider_status,s.dispatch_status,'')) in ('DELIVERED','COMPLETED') and s.cod_collected=v_amount and s.cod_amount=v_amount and s.delivered_at is not null) then return jsonb_build_object('ok',false,'error','FIELD_SOURCE_RECONCILIATION_REQUIRED');end if;
  update public.be_wayplan_cod_settlements set cod_collected=v_amount,settlement_status='SETTLED',settlement_reference=v_ref,settled_at=clock_timestamp(),
   metadata=coalesce(metadata,'{}'::jsonb)||jsonb_build_object('payment_allocations',v_lines,'finance_review_status','CONFIRMED','collection_evidence_status','FINANCE_RECORDED','payment_method',v_method,'payment_mode',v_method,'collection_reference',v_ref,'settled_by',v_actor,'finance_confirmed_by_uid',auth.uid(),'finance_confirmed_at',clock_timestamp()),updated_at=clock_timestamp()
  where id=v_id returning * into v_row;
  update public.be_finance_cod_settlements_v48 set expected_cod=v_row.cod_expected,reported_collected=v_amount,rider_remittance=v_amount,settled_amount=v_amount,settlement_status='SETTLED',variance_amount=0,variance_type='NONE',payment_mode=v_method,settlement_reference=v_ref,settled_by=v_actor,settled_at=v_row.settled_at,
   metadata=coalesce(metadata,'{}'::jsonb)||jsonb_build_object('payment_allocations',v_lines,'finance_review_source','COD_REVIEW_V213','payment_method',v_method,'settled_by',v_actor,'adjustment_mmk',v_row.metadata->'collection_adjustment_mmk'),updated_at=clock_timestamp()
  where wayplan_id=v_row.wayplan_id and delivery_way_id=v_row.delivery_way_id;
  v_sync:=private.be_accounting_sync_verified_cod_way_v2(v_row.delivery_way_id);
  if not coalesce((v_sync->>'ok')::boolean,false) then raise exception 'Verified COD accounting synchronization failed: %',v_sync;end if;
 end if;
 insert into public.audit_logs(action,table_name,actor_uid,actor_email,actor_role,entity_type,entity_id,before_data,after_data,metadata)
 values('FINANCE_COD_REVIEW_'||v_action,'be_wayplan_cod_settlements',auth.uid(),v_actor,v_role,'COD_SETTLEMENT',v_id::text,v_before,to_jsonb(v_row),jsonb_build_object('operation_id',v_operation,'request_payload',p_payload,'reason',v_reason,'source_business_date',v_row.metadata->>'source_business_date'));
 return jsonb_build_object('ok',true,'action',v_action,'row',to_jsonb(v_row),'accounting_sync',v_sync);
end;
$function$
;

revoke all on function private.be_accounting_sync_verified_cod_way_v2(text) from public,anon,authenticated;
revoke all on function public.be_finance_cod_review_action_v213(jsonb) from public,anon,authenticated;
grant execute on function public.be_finance_cod_review_action_v213(jsonb) to authenticated;
-- Never turn an expected collection into actual settlement through a batch helper.
create or replace function public.be_finance_settle_wayplan_cod(p_payload jsonb default '{}') returns jsonb
 language plpgsql security definer set search_path=pg_catalog,public as $$
declare v_plan text:=nullif(btrim(p_payload->>'wayplan_id'),'');v_way text:=nullif(upper(btrim(p_payload->>'delivery_way_id')),'');
begin
 if not private.be_uat_cod_review_access_v1() then return jsonb_build_object('ok',false,'error','FINANCE_REQUIRED');end if;
 if v_plan is null and v_way is null then return jsonb_build_object('ok',false,'error','EXPLICIT_SCOPE_REQUIRED');end if;
 if not exists(select 1 from public.be_wayplan_cod_settlements w where (v_plan is null or w.wayplan_id=v_plan) and (v_way is null or upper(w.delivery_way_id)=v_way)) then return jsonb_build_object('ok',false,'error','COD_WAY_NOT_FOUND');end if;
 if exists(select 1 from public.be_wayplan_cod_settlements w where (v_plan is null or w.wayplan_id=v_plan) and (v_way is null or upper(w.delivery_way_id)=v_way) and w.settlement_status<>'SETTLED') then return jsonb_build_object('ok',false,'error','EXPLICIT_REVIEW_REQUIRED');end if;
 return jsonb_build_object('ok',true,'status','ALREADY_SETTLED','settled_count',0);
end $$;
revoke all on function public.be_finance_settle_wayplan_cod(jsonb) from public,anon,authenticated;
grant execute on function public.be_finance_settle_wayplan_cod(jsonb) to authenticated;
create function public.be_uat_cod_posting_rows_v1(p_search text default '',p_offset integer default 0,p_limit integer default 100) returns jsonb
 language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare r jsonb; n integer; needle text:=upper(btrim(coalesce(p_search,'')));
begin
 if not private.be_uat_cashier_access_v1(false,false) then raise exception 'HQ Finance or Super Admin required' using errcode='42501';end if;
 if p_offset<0 or p_limit not between 1 and 100 then raise exception 'Invalid page';end if;
 select count(*) into n from public.be_wayplan_cod_settlements w where needle='' or strpos(upper(w.delivery_way_id||' '||w.wayplan_id),needle)>0;
 select coalesce(jsonb_agg(to_jsonb(w) order by w.delivery_way_id),'[]') into r from (
 select w.id,w.wayplan_id,w.delivery_way_id,w.cod_expected,w.cod_collected,w.settlement_status,w.settlement_reference,w.settled_at,w.updated_at,w.metadata,w.delivered_at,
 c.cashier_actual_mmk,c.evidence_reference,c.payment_method as cashier_payment_method,
 f.proof_status,f.settlement_status as field_source_status,
 (select coalesce(jsonb_agg(jsonb_build_object('event_type',e.event_type,'review_status',e.review_status,'amount',e.total_amount)),'[]') from public.be_accounting_events e where e.source_system='COD' and e.source_record_id=w.delivery_way_id) as accounting_events
 from public.be_wayplan_cod_settlements w join public.be_finance_cod_settlements_v48 f on f.delivery_way_id=w.delivery_way_id and f.wayplan_id=w.wayplan_id
 left join public.be_finance_cashier_way_receipts_v1 c on c.delivery_way_id=w.delivery_way_id and c.wayplan_id=w.wayplan_id
 where needle='' or strpos(upper(w.delivery_way_id||' '||w.wayplan_id),needle)>0 order by w.delivery_way_id offset p_offset limit p_limit
 ) w;
 return jsonb_build_object('ok',true,'rows',r,'total',n,'can_review',private.be_uat_cod_review_access_v1(),'can_sync',private.be_uat_cashier_access_v1(true,false) or private.be_uat_cod_review_access_v1());
end $$;
revoke all on function public.be_uat_cod_posting_rows_v1(text,integer,integer) from public,anon,authenticated;
grant execute on function public.be_uat_cod_posting_rows_v1(text,integer,integer) to authenticated;

