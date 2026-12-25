create or replace function private.be_merchant_portal_reporting_impl(p_action text, p_payload jsonb)
returns jsonb language plpgsql stable security definer set search_path = ''
as $fn$
declare
  v_identity jsonb := private.be_merchant_portal_identity_v2();
  v_code text := v_identity->>'merchant_code';
  v_arg jsonb := coalesce(p_payload, '{}'::jsonb);
  v_result jsonb;
  v_from date;
  v_to date;
  v_page integer;
  v_batch_id uuid;
begin
  if p_action = 'shipments' then
    v_from := nullif(v_arg->>'from', '')::date;
    v_to := nullif(v_arg->>'to', '')::date;
    v_page := greatest(1, coalesce((v_arg->>'page')::integer, 1));
    if v_page > 100000 or (v_from is not null and v_to is not null and v_from > v_to) then
      raise exception 'Invalid shipment filter.' using errcode = '22023';
    end if;

    with owned as (
      select distinct on (w.delivery_way_id)
        w.delivery_way_id, w.waybill_no, w.recipient_name, w.recipient_phone, w.recipient_address,
        w.township, coalesce(d.cod_amount,w.cod_amount) as cod_amount, w.created_at, p.pickup_date,
        case
          when w.last_return_scanned_at is not null then 'RETURNED'
          when nullif(w.provider_outcome, '') is not null then w.provider_outcome
          when w.delivered_at is not null then 'DELIVERED'
          else coalesce(
            (select s.value from unnest(array[w.rider_status,w.dispatch_status,w.warehouse_status,w.status])
              with ordinality s(value,position) where s.value <> '' and s.value !~* '^(pending|not_assigned|waiting)'
              order by s.position limit 1),
            nullif(w.status,''), 'REGISTERED')
        end as status
      from private.be_merchant_shipments_v2 w
      left join public.be_data_entry_parcel_details d on d.delivery_way_id = w.delivery_way_id
        and upper(btrim(d.merchant_id)) = v_code
      left join public.be_portal_pickup_requests p on p.pickup_id = w.pickup_id
        and upper(btrim(p.merchant_code)) = v_code
      where w.merchant_code = v_code
      order by w.delivery_way_id, w.updated_at desc nulls last, w.created_at desc nulls last, w.waybill_no
    ), filtered as (
      select * from owned o
      where (v_from is null or coalesce(o.pickup_date, (o.created_at at time zone 'Asia/Yangon')::date) >= v_from)
        and (v_to is null or coalesce(o.pickup_date, (o.created_at at time zone 'Asia/Yangon')::date) <= v_to)
        and (nullif(v_arg->>'status', '') is null or o.status = v_arg->>'status')
        and (nullif(v_arg->>'township', '') is null or o.township = v_arg->>'township')
        and strpos(lower(concat_ws(' ', o.delivery_way_id, o.waybill_no, o.recipient_name, o.recipient_phone,
          o.township, o.recipient_address)), lower(left(btrim(coalesce(v_arg->>'search','')), 120))) > 0
    ), page_rows as (
      select * from filtered order by created_at desc nulls last, delivery_way_id
      limit 25 offset ((v_page - 1) * 25)
    ), rows_with_settlement as (
      select w.*, paid.batch_number, paid.settlement_status
      from page_rows w
      left join lateral (
        select b.batch_number, b.status as settlement_status
        from public.be_finance_settlement_batch_items_v3 i
        join public.be_finance_settlement_batches_v3 b on b.id = i.batch_id
        where i.delivery_way_id = w.delivery_way_id and i.active
          and upper(btrim(i.merchant_id)) = v_code and upper(btrim(b.merchant_id)) = v_code
          and upper(b.status) in ('APPROVED','PARTIALLY_PAID','PAID','PAYMENT_PENDING')
        order by b.created_at desc, b.id limit 1
      ) paid on true
    )
    select jsonb_build_object(
      'rows', coalesce((select jsonb_agg(to_jsonb(r) order by r.created_at desc nulls last, r.delivery_way_id) from rows_with_settlement r), '[]'::jsonb),
      'total', (select count(*) from filtered),
      'statuses', coalesce((select jsonb_agg(status order by status) from (select distinct status from owned) s), '[]'::jsonb),
      'townships', coalesce((select jsonb_agg(township order by township) from (select distinct township from owned where nullif(township, '') is not null) t), '[]'::jsonb)
    ) into v_result;
    return v_result;
  end if;

  if p_action = 'waybill' then
    select jsonb_build_object(
      'item_price', d.item_price, 'delivery_charges', d.delivery_charges,
      'declared_cod', coalesce(nullif(d.merchant_stated_total_amount::text,'')::numeric, case d.amount_entry_type
        when 'DELIVERY_CHARGE_ONLY' then d.delivery_charges
        when 'ITEM_PRICE_PLUS_DECLARED_DELIVERY' then d.item_price + d.delivery_charges end),
      'final_cod', d.cod_amount,
      'standard_delivery', coalesce(to_jsonb(d)->>'base_tariff',d.financial_quote->>'base_tariff'),
      'maximum_delivery', coalesce(d.financial_quote->>'max_delivery_fee',d.financial_quote->>'maximum_delivery_fee'),
      'surcharge', d.surcharge
    ) into v_result
    from public.be_data_entry_parcel_details d
    where upper(btrim(d.merchant_id)) = v_code
      and d.delivery_way_id = left(coalesce(v_arg->>'id',''),80)
    order by d.updated_at desc nulls last
    limit 1;
    return v_result;
  end if;

  if p_action = 'statements' then
    select coalesce(jsonb_agg(to_jsonb(b) order by b.created_at desc, b.id), '[]'::jsonb)
    into v_result
    from (
      select s.id, s.batch_number, s.created_at, s.status, s.batch_net_payable, s.paid_amount,
        s.outstanding_amount, (select count(*) from public.be_finance_settlement_batch_items_v3 i
          where i.batch_id = s.id and i.active and upper(btrim(i.merchant_id)) = v_code) as parcel_count
      from public.be_finance_settlement_batches_v3 s
      where upper(btrim(s.merchant_id)) = v_code
        and upper(s.status) in ('APPROVED','PARTIALLY_PAID','PAID','PAYMENT_PENDING')
    ) b;
    return v_result;
  end if;

  if p_action = 'statement' then
    v_batch_id := nullif(v_arg->>'id','')::uuid;
    select jsonb_build_object(
      'id', b.id, 'batch_number', b.batch_number, 'merchant_name', v_identity->>'merchant_name',
      'created_at', b.created_at, 'status', b.status, 'payment_method', coalesce(pay.methods, b.payment_method),
      'reference', pay.payment_refs,
      'parcel_settlement_total', b.parcel_settlement_total, 'batch_net_payable', b.batch_net_payable,
      'batch_credits', b.batch_credits, 'batch_deductions', b.batch_deductions,
      'advance_recovery', b.advance_recovery, 'withholding_tax', b.withholding_tax,
      'paid_amount', b.paid_amount, 'outstanding_amount', b.outstanding_amount,
      'items', coalesce((
        select jsonb_agg(jsonb_build_object(
          'waybill', i.delivery_way_id, 'delivered_date', i.delivered_date, 'recipient', i.recipient_name,
          'pickup_date', case when i.source_snapshot->>'pickup_date' ~ '^\d{4}-\d{2}-\d{2}'
            then left(i.source_snapshot->>'pickup_date',10) end,
          'base', i.merchant_final_settlement_amount - coalesce(i.other_merchant_credits,0) + coalesce(i.merchant_payable_charges,0),
          'credit', coalesce(i.other_merchant_credits,0), 'charge', coalesce(i.merchant_payable_charges,0),
          'net', i.merchant_final_settlement_amount
        ) order by i.delivered_date nulls last, i.delivery_way_id)
        from public.be_finance_settlement_batch_items_v3 i
        where i.batch_id = b.id and i.active and upper(btrim(i.merchant_id)) = v_code
      ), '[]'::jsonb)
    ) into v_result
    from public.be_finance_settlement_batches_v3 b
    left join lateral (
      select string_agg(distinct nullif(p.payment_method,''), ' / ') methods,
        string_agg(distinct coalesce(nullif(p.payment_group_reference,''), nullif(p.payment_reference,'')), ' / ') payment_refs
      from public.be_finance_settlement_payments_v3 p
      where p.batch_id = b.id and upper(p.status) = 'CONFIRMED'
    ) pay on true
    where b.id = v_batch_id and upper(btrim(b.merchant_id)) = v_code
      and upper(b.status) in ('APPROVED','PARTIALLY_PAID','PAID','PAYMENT_PENDING');
    if v_result is null then
      raise exception 'Settlement statement is unavailable.' using errcode = '42501';
    end if;
    return v_result;
  end if;

  raise exception 'Unknown merchant report.' using errcode = '22023';
end
$fn$;

revoke all on function private.be_merchant_portal_reporting_impl(text,jsonb) from public, anon, authenticated;
grant execute on function private.be_merchant_portal_reporting_impl(text,jsonb) to authenticated;

create or replace function public.be_merchant_portal_reporting(p_action text, p_payload jsonb default '{}'::jsonb)
returns jsonb language sql stable security invoker set search_path = ''
as $fn$
  select private.be_merchant_portal_reporting_impl(p_action,p_payload)
$fn$;
revoke all on function public.be_merchant_portal_reporting(text,jsonb) from public, anon;
grant execute on function public.be_merchant_portal_reporting(text,jsonb) to authenticated;
