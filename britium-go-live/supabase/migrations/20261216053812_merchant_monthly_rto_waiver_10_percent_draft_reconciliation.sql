-- Approved monthly RTO waiver: 10% of eligible entrusted ways.
-- Retain provider-specific scope and all historical Way IDs. Unpaid DRAFT
-- reservations alone may be corrected; finalized batches and payments are untouched.
-- An audit record stores the complete before/after financial values for each batch.
begin;
set local lock_timeout = '5s';
lock table public.be_finance_settlement_batches_v3, private.be_finance_rto_fee_batch_items in share row exclusive mode;

CREATE OR REPLACE FUNCTION private.be_finance_monthly_rto_rows(p_merchant_id text)
 RETURNS TABLE(delivery_way_id text, policy_month date, rto_at timestamp with time zone, monthly_ways bigint, waiver_limit bigint, rto_position bigint, one_way_fee numeric, return_fee numeric, fee_status text, batch_number text)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with merchant_ways as materialized (
    select distinct on (upper(trim(d.delivery_way_id)))
      upper(trim(d.delivery_way_id)) as way, d.id, d.pickup_id,
      d.inbound_scanned_at, d.dispatch_scanned_at, d.service_type,
      d.township,d.delivery_route_mode,d.handoff_station_code
    from public.be_data_entry_parcel_details d
    where upper(trim(d.merchant_id)) = upper(trim(p_merchant_id))
      and nullif(trim(d.delivery_way_id), '') is not null
      and d.saved_at is not null
      and upper(coalesce(d.parcel_status, '')) not in ('CANCELLED','CANCELED','DUPLICATE_ARCHIVED','VOID')
    order by upper(trim(d.delivery_way_id)), d.saved_at desc, d.id
  ), returned as (
    select w.*, a.rto_at,
      private.be_rto_provider_scope(w.way,w.township,w.delivery_route_mode,w.handoff_station_code) as ownership,
      date_trunc('month', a.rto_at at time zone 'Asia/Yangon')::date as month
    from merchant_ways w
    join public.be_delivery_attempt_state_v39 a on upper(a.delivery_way_id) = w.way
    where upper(a.last_status) = 'RTO'
      and a.rto_at >= (timestamp '2026-11-27 00:00:00' at time zone 'Asia/Yangon')
      and upper(coalesce(w.service_type, '')) not like '%EXCHANGE%'
      and upper(coalesce(w.service_type, '')) not like '%SWAP%'
  ), ranked as (
    select distinct on (r.way) r.*
    from returned r order by r.way, r.rto_at
  ), numbered as (
    select r.*, case when r.ownership='BRITIUM_MANAGED' then
      count(*) filter (where r.ownership='BRITIUM_MANAGED') over (
        partition by r.month order by r.rto_at,r.way
      ) end as position
    from ranked r
  ), months as (
    select distinct month from numbered where ownership='BRITIUM_MANAGED'
  ), entrustment as (
    select w.way,w.township,w.delivery_route_mode,w.handoff_station_code,
      date_trunc('month', least(p.pickup_verified_at, w.inbound_scanned_at,
        w.dispatch_scanned_at, receipt.received_at, r.rto_at) at time zone 'Asia/Yangon')::date as month
    from merchant_ways w
    left join public.be_portal_pickup_requests p on p.pickup_id = w.pickup_id
    left join ranked r on r.way = w.way
    left join lateral (
      select min(least(v.warehouse_entered_at, v.scanned_at, v.receiving_scan_skipped_at)) as received_at
      from public.be_warehouse_receipts_v36 v where upper(v.delivery_way_id) = w.way
    ) receipt on true
    where exists (select 1 from months)
  ), volume as (
    select e.month, count(distinct e.way) as ways
    from entrustment e join months m on m.month = e.month
    where private.be_rto_provider_scope(e.way,e.township,e.delivery_route_mode,e.handoff_station_code)='BRITIUM_MANAGED'
    group by e.month
  ), classified as (
    select r.way, r.month, r.rto_at, r.position, coalesce(v.ways, 0) as ways,
      coalesce(v.ways, 0) / 10 as allowance, q.net_system_delivery_charge::numeric as tariff,
      b.batch_number, applied.return_fee as applied_fee, applied.monthly_ways as applied_ways,
      applied.waiver_limit as applied_allowance, applied.rto_position as applied_position,
      case
        when applied.batch_id is not null and applied.return_fee = 0 then 'EXEMPT'
        when applied.batch_id is not null then 'BATCHED'
        when r.ownership='THIRD_PARTY' then 'THIRD_PARTY'
        when r.ownership<>'BRITIUM_MANAGED' then 'PROVIDER_REVIEW'
        when r.month >= date_trunc('month', now() at time zone 'Asia/Yangon')::date then 'MONTH_OPEN'
        when r.position <= coalesce(v.ways, 0) / 10 then 'EXEMPT'
        when exists (select 1 from public.be_finance_settlement_parcel_control_v3 c
          where c.parcel_id = r.id and c.financial_hold)
          or exists (select 1 from public.be_finance_settlement_disputes_v3 d
            where d.parcel_id = r.id and d.status not in ('RESOLVED','REJECTED','CLOSED'))
          then 'ON_HOLD'
        when q.validation_status is distinct from 'OK' or coalesce(q.net_system_delivery_charge, 0) <= 0
          then 'TARIFF_REVIEW'
        else 'PENDING_DEDUCTION'
      end as state
    from numbered r
    left join volume v on v.month = r.month
    left join public.be_v_finance_merchant_settlement_queue_v2 q on q.parcel_id = r.id
    left join lateral (
      select i.*
      from private.be_finance_rto_fee_batch_items i
      join public.be_finance_settlement_batches_v3 x on x.id = i.batch_id
      where i.delivery_way_id = r.way and x.status not in ('CANCELLED','REJECTED')
      order by x.created_at desc limit 1
    ) applied on true
    left join public.be_finance_settlement_batches_v3 b on b.id = applied.batch_id
  )
  select c.way, c.month, c.rto_at, coalesce(c.applied_ways,c.ways), coalesce(c.applied_allowance,c.allowance),
    coalesce(c.applied_position,c.position), c.tariff,
    case when c.state = 'BATCHED' then c.applied_fee
         when c.state = 'PENDING_DEDUCTION' then c.tariff
         when c.state = 'EXEMPT' then 0::numeric end,
    c.state, c.batch_number
  from classified c;
$function$;

alter table private.be_finance_rto_fee_batch_items
  drop constraint be_finance_rto_fee_batch_items_return_fee_check;
alter table private.be_finance_rto_fee_batch_items
  add constraint be_finance_rto_fee_batch_items_return_fee_check check (
    return_fee > 0 or (return_fee = 0 and rto_position <= waiver_limit and waiver_limit = monthly_ways / 10)
  );

do $repair$
declare
  b public.be_finance_settlement_batches_v3%rowtype;
  v_before jsonb;
  v_after jsonb;
  v_old_total numeric;
  v_excess numeric;
  v_updated public.be_finance_settlement_batches_v3%rowtype;
begin
  for b in
    select s.* from public.be_finance_settlement_batches_v3 s
    where s.status='DRAFT' and s.payment_status='UNPAID' and s.paid_amount=0
      and exists(select 1 from private.be_finance_rto_fee_batch_items i
        where i.batch_id=s.id and i.waiver_limit=i.monthly_ways/20 and i.waiver_limit<>i.monthly_ways/10)
      and not exists(select 1 from public.be_finance_settlement_payments_v3 p where p.batch_id=s.id)
    order by s.id for update
  loop
    select coalesce(jsonb_agg(to_jsonb(i) order by i.delivery_way_id),'[]'::jsonb),
           coalesce(sum(i.return_fee),0),
           coalesce(sum(i.return_fee) filter(where i.rto_position<=i.monthly_ways/10),0)
      into v_before,v_old_total,v_excess
      from private.be_finance_rto_fee_batch_items i where i.batch_id=b.id;
    if exists(select 1 from private.be_finance_rto_fee_batch_items i where i.batch_id=b.id
        and (i.waiver_limit<>i.monthly_ways/20 or i.rto_position<=i.waiver_limit or i.return_fee<=0))
       or b.rto_return_fee_deduction<>v_old_total or b.batch_deductions<v_excess
       or b.batch_net_payable<>b.parcel_settlement_total+b.batch_credits-b.batch_deductions-b.advance_recovery-b.withholding_tax
       or b.outstanding_amount<>b.batch_net_payable-b.paid_amount then
      raise exception 'RTO draft precondition changed. Stop and reconcile before correcting.';
    end if;
    update private.be_finance_rto_fee_batch_items i
      set waiver_limit=i.monthly_ways/10,
          return_fee=case when i.rto_position<=i.monthly_ways/10 then 0 else i.return_fee end
      where i.batch_id=b.id;
    update public.be_finance_settlement_batches_v3 s
      set rto_return_fee_deduction=s.rto_return_fee_deduction-v_excess,
          batch_deductions=s.batch_deductions-v_excess,
          batch_net_payable=s.batch_net_payable+v_excess,
          outstanding_amount=s.outstanding_amount+v_excess, updated_at=now()
      where s.id=b.id and s.status='DRAFT' and s.payment_status='UNPAID' and s.paid_amount=0
      returning s.* into strict v_updated;
    select coalesce(jsonb_agg(to_jsonb(i) order by i.delivery_way_id),'[]'::jsonb)
      into v_after from private.be_finance_rto_fee_batch_items i where i.batch_id=b.id;
    if v_updated.rto_return_fee_deduction<>(select coalesce(sum(i.return_fee),0) from private.be_finance_rto_fee_batch_items i where i.batch_id=b.id)
      or v_updated.batch_net_payable<>v_updated.parcel_settlement_total+v_updated.batch_credits-v_updated.batch_deductions-v_updated.advance_recovery-v_updated.withholding_tax
      or v_updated.outstanding_amount<>v_updated.batch_net_payable-v_updated.paid_amount
      or jsonb_array_length(v_before)<>jsonb_array_length(v_after) then
      raise exception 'RTO draft verification failed; roll back.';
    end if;
    insert into public.be_finance_settlement_audit_v3
      (action,entity_type,entity_id,previous_value,new_value,actor_role,reason)
      values ('RTO_WAIVER_CORRECTION','SETTLEMENT_BATCH',b.id::text,
        jsonb_build_object('batch',to_jsonb(b),'rto_items',v_before),
        jsonb_build_object('batch',to_jsonb(v_updated),'rto_items',v_after,'correction_mmk',v_excess),
        'SYSTEM_MIGRATION','Approved 10% monthly RTO waiver; correct prior 5% draft reservations without posting or paying.');
  end loop;
end
$repair$;
commit;
