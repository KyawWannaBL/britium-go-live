alter table private.be_finance_rto_fee_batch_items
  add column if not exists waived_at timestamptz;

-- Count unique registered Ways across carriers using Myanmar calendar months.
-- Keep the existing eligible return types, fee basis and month-end workflow.
CREATE OR REPLACE FUNCTION private.be_finance_monthly_rto_calculate(p_merchant_id text, p_include_reserved boolean)
 RETURNS TABLE(delivery_way_id text, policy_month date, rto_at timestamp with time zone, monthly_ways bigint, waiver_limit bigint, rto_position bigint, one_way_fee numeric, return_fee numeric, fee_status text, batch_number text)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with merchant_ways as materialized (
    select distinct on (upper(trim(d.delivery_way_id)))
      upper(trim(d.delivery_way_id)) as way, d.id, d.pickup_id,
      d.saved_at, d.service_type,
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
  ), volume as (
    select m.month, count(*) as ways
    from merchant_ways w
    join months m on m.month = date_trunc('month', w.saved_at at time zone 'Asia/Yangon')::date
    group by m.month
  ), classified as (
    select r.way, r.month, r.rto_at, r.position, coalesce(v.ways, 0) as ways,
      coalesce(v.ways, 0) / 10 as allowance, q.net_system_delivery_charge::numeric as tariff,
      b.batch_number, applied.return_fee as applied_fee, applied.monthly_ways as applied_ways,
      applied.waiver_limit as applied_allowance, applied.rto_position as applied_position,
      case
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
      where p_include_reserved and i.waived_at is null and i.delivery_way_id = r.way and x.status not in ('CANCELLED','REJECTED')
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
$function$
;

revoke all on function private.be_finance_monthly_rto_calculate(text, boolean) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION private.be_finance_monthly_rto_rows(p_merchant_id text)
 RETURNS TABLE(delivery_way_id text, policy_month date, rto_at timestamp with time zone, monthly_ways bigint, waiver_limit bigint, rto_position bigint, one_way_fee numeric, return_fee numeric, fee_status text, batch_number text)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select * from private.be_finance_monthly_rto_calculate(p_merchant_id, true);
$function$;

-- Reconcile unpaid drafts against the new allowance before Finance reviews them.
set local lock_timeout = '5s';
lock table public.be_finance_settlement_batches_v3 in share row exclusive mode;

do $migration$
declare
  draft record;
  waived_ids text[];
  waived_items jsonb;
  waived_amount numeric;
  revised public.be_finance_settlement_batches_v3;
begin
  for draft in
    select b.*
    from public.be_finance_settlement_batches_v3 b
    where b.status = 'DRAFT' and b.payment_status = 'UNPAID'
      and b.rto_return_fee_deduction > 0
    order by b.id
  loop
    select array_agg(i.delivery_way_id order by i.delivery_way_id),
           jsonb_agg(to_jsonb(i) order by i.delivery_way_id),
           sum(i.return_fee)
    into waived_ids, waived_items, waived_amount
    from private.be_finance_rto_fee_batch_items i
    join private.be_finance_monthly_rto_calculate(draft.merchant_id, false) r
      on r.delivery_way_id = i.delivery_way_id and r.policy_month = i.policy_month
    where i.batch_id = draft.id and i.waived_at is null and r.fee_status = 'EXEMPT';

    if coalesce(waived_amount, 0) > 0 then
      if waived_amount > draft.rto_return_fee_deduction or waived_amount > draft.batch_deductions then
        raise exception 'RTO fee reservations exceed the recorded deduction for batch %', draft.batch_number;
      end if;

      update public.be_finance_settlement_batches_v3 b
      set rto_return_fee_deduction = b.rto_return_fee_deduction - waived_amount,
          batch_deductions = b.batch_deductions - waived_amount,
          batch_net_payable = b.batch_net_payable + waived_amount,
          outstanding_amount = b.outstanding_amount + waived_amount,
          updated_at = now()
      where b.id = draft.id
      returning b.* into revised;

      perform public.be_finance_audit_v3('RTO_ALLOWANCE_RECALCULATED', 'SETTLEMENT_BATCH', draft.id::text,
        jsonb_build_object('batch', to_jsonb(draft), 'released_fee_items', waived_items),
        to_jsonb(revised), 'Monthly RTO fee allowance increased to 10% of registered Ways');

      update private.be_finance_rto_fee_batch_items i
      set waived_at = now()
      where i.batch_id = draft.id and i.delivery_way_id = any(waived_ids);
    end if;
  end loop;
end
$migration$;
