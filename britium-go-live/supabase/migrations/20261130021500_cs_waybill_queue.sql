-- Customer Service waybill list and exact QR lookup share the same territory checks.
create or replace function public.be_cs_waybill_queue_v1(
  p_limit integer default 300,
  p_search text default null,
  p_way text default null,
  p_from date default null,
  p_to date default null,
  p_township text default null,
  p_status text default null,
  p_offset integer default 0
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  v_role text := lower(regexp_replace(btrim(coalesce(
    nullif(public.be_current_user_role(), ''), public.be_current_role(), ''
  )), '[ _-]+', '_', 'g'));
  v_result jsonb;
begin
  if replace(public.be_current_role(), '-', '_') in ('branch_manager','branch_office_manager') then
    raise exception 'USE_BRANCH_DEPARTMENT_WORKSPACE' using errcode = '42501';
  end if;
  if auth.uid() is null then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;

  if v_role not in (
    'customer_service','cs','support','super_admin','superadmin','app_owner','sys',
    'admin','operations_admin','operations','supervisor'
  ) then
    raise exception 'CUSTOMER_SERVICE_ACCESS_REQUIRED' using errcode = '42501';
  end if;

  with parcel_base as (
    select
      d.delivery_way_id,
      d.pickup_id,
      d.created_at,
      d.updated_at,
      to_jsonb(d) as parcel_json,
      pickup.pickup_date,
      coalesce(nullif(d.financial_quote->>'source_merchant_name', ''), nullif(pickup.merchant_name, ''), d.merchant_id::text) as merchant_name
    from public.be_data_entry_parcel_details d
    left join lateral (
      select p.pickup_date, p.merchant_name
      from public.be_portal_pickup_requests p
      where p.pickup_id = d.pickup_id
      order by p.updated_at desc nulls last
      limit 1
    ) pickup on true
    where nullif(btrim(coalesce(d.delivery_way_id, '')), '') is not null
      and (p_way is null or upper(btrim(d.delivery_way_id)) = upper(btrim(p_way)))
  ), accessible as (
    select p.*
    from parcel_base p
    where
      public.be_employee_can_access_territory(
        null,
        public.be_cs_resolve_parcel_branch(p.parcel_json),
        coalesce(
          nullif(p.parcel_json->>'township', ''),
          nullif(p.parcel_json->>'delivery_township', ''),
          nullif(p.parcel_json->>'recipient_township', '')
        ),
        'read'
      )
      or public.be_customer_service_can_manage_pickup_request(
        public.be_cs_resolve_parcel_branch(p.parcel_json),
        coalesce(
          nullif(p.parcel_json->>'township', ''),
          nullif(p.parcel_json->>'delivery_township', ''),
          nullif(p.parcel_json->>'recipient_township', '')
        ),
        'read'
      )
  ), searched as (
    select p.*
    from accessible p
    where (
      (nullif(btrim(p_way), '') is not null and upper(btrim(p_way)) = upper(btrim(p.delivery_way_id)))
      or (nullif(btrim(p_way), '') is null
        and (p_from is null or p.pickup_date >= p_from)
        and (p_to is null or p.pickup_date <= p_to)
        and (p_township is null or p_township = p.parcel_json->>'township')
        and (p_status is null or p_status = coalesce(nullif(p.parcel_json->>'parcel_status', ''),
          nullif(p.parcel_json->>'way_management_status', ''), 'UNKNOWN'))
        and (nullif(btrim(p_search), '') is null or strpos(lower(concat_ws(' ',
          p.delivery_way_id, p.pickup_id, p.parcel_json->>'waybill_no',
          p.parcel_json->>'recipient_name', p.parcel_json->>'recipient_phone', p.parcel_json->>'contact_no_1',
          p.parcel_json->>'recipient_address', p.parcel_json->>'township',
          p.parcel_json->>'assigned_rider_name', p.merchant_name
        )), lower(btrim(p_search))) > 0))
    )
  ), page as (
    select p.*
    from searched p
    order by p.updated_at desc nulls last, p.created_at desc nulls last, p.delivery_way_id
    limit case when nullif(btrim(p_way), '') is not null then 1 else greatest(least(coalesce(p_limit, 300), 300), 1) end
    offset greatest(coalesce(p_offset, 0), 0)
  ), enriched as (
    select
      p.delivery_way_id,
      p.pickup_id,
      p.updated_at,
      p.parcel_json,
      p.pickup_date,
      p.merchant_name,
      p.created_at,
      ws.scan_type as latest_warehouse_event,
      ws.scan_note as latest_warehouse_note,
      ws.created_at as latest_warehouse_event_at,
      oe.to_status as latest_operation_event,
      oe.event_note as latest_operation_note,
      oe.created_at as latest_operation_event_at,
      se.event_code as latest_status_event_code,
      se.event_name as latest_status_event_name,
      se.source_module as latest_status_source,
      se.created_at as latest_status_event_at,
      cv.open_voice_count,
      cv.current_owner_department,
      cv.latest_customer_voice,
      cv.latest_internal_action,
      cv.escalation_flag,
      cv.sla_due_at,
      cv.latest_voice_priority,
      cv.latest_voice_status
    from page p
    left join lateral (
      select w.scan_type, w.scan_note, w.created_at
      from public.be_warehouse_scan_events w
      where w.waybill_no = p.delivery_way_id
         or w.waybill_no = nullif(p.parcel_json->>'waybill_no', '')
      order by w.created_at desc nulls last
      limit 1
    ) ws on true
    left join lateral (
      select o.to_status, o.event_note, o.created_at
      from public.be_operational_events o
      where o.waybill_no = p.delivery_way_id
         or o.waybill_no = nullif(p.parcel_json->>'waybill_no', '')
      order by o.created_at desc nulls last
      limit 1
    ) oe on true
    left join lateral (
      select s.event_code, s.event_name, s.source_module, s.created_at
      from public.be_waybill_status_events s
      where s.waybill_no = p.delivery_way_id
         or s.waybill_no = nullif(p.parcel_json->>'waybill_no', '')
      order by s.created_at desc nulls last
      limit 1
    ) se on true
    left join lateral (
      select
        count(*) filter (where v.workflow_status not in ('CLOSED'))::integer as open_voice_count,
        (array_agg(v.current_department order by v.created_at desc))[1] as current_owner_department,
        (array_agg(v.customer_voice_text order by v.created_at desc))[1] as latest_customer_voice,
        (
          select a.action_note
          from public.be_customer_voice_actions a
          where a.customer_voice_id in (
            select vx.id from public.be_customer_voices vx where vx.delivery_way_id = p.delivery_way_id
          )
          order by a.created_at desc
          limit 1
        ) as latest_internal_action,
        exists (
          select 1
          from public.be_customer_voice_escalations e
          join public.be_customer_voices ve on ve.id = e.customer_voice_id
          where ve.delivery_way_id = p.delivery_way_id and e.status = 'PENDING'
        ) as escalation_flag,
        min(v.due_at) filter (where v.workflow_status not in ('CLOSED','RESOLVED')) as sla_due_at,
        (array_agg(v.priority order by v.created_at desc))[1] as latest_voice_priority,
        (array_agg(v.workflow_status order by v.created_at desc))[1] as latest_voice_status
      from public.be_customer_voices v
      where v.delivery_way_id = p.delivery_way_id
    ) cv on true
  ), rows_json as (
    select jsonb_build_object(
      'delivery_way_id', e.delivery_way_id,
      'waybill_no', coalesce(nullif(e.parcel_json->>'waybill_no',''), e.delivery_way_id),
      'pickup_id', e.pickup_id,
      'recipient_name', coalesce(e.parcel_json->>'recipient_name', e.parcel_json->>'customer_name'),
      'recipient_phone', coalesce(e.parcel_json->>'recipient_phone', e.parcel_json->>'contact_no_1', e.parcel_json->>'customer_phone'),
      'delivery_address', coalesce(nullif(e.parcel_json->>'recipient_address', ''), e.parcel_json->'financial_quote'->>'delivery_address'),
      'township', coalesce(e.parcel_json->>'township', e.parcel_json->>'delivery_township'),
      'ward', coalesce(e.parcel_json->>'ward', e.parcel_json->>'source_ward'),
      'postal_code', coalesce(e.parcel_json->>'postal_code', e.parcel_json->>'source_postal_code'),
      'branch_code', public.be_cs_resolve_parcel_branch(e.parcel_json),
      'merchant_name', e.merchant_name,
      'pickup_date', e.pickup_date,
      'destination', coalesce(nullif(e.parcel_json->>'handoff_station_name', ''),
        nullif(e.parcel_json->>'destination', ''), nullif(e.parcel_json->>'delivery_region', '')),
      'provider', e.parcel_json->'financial_quote'->>'service_provider_code',
      'item_price', e.parcel_json->>'item_price',
      'declared_delivery_fee', e.parcel_json->>'delivery_charges',
      'declared_cod', coalesce(e.parcel_json->>'merchant_stated_total_amount', case e.parcel_json->>'amount_entry_type'
        when 'DELIVERY_CHARGE_ONLY' then e.parcel_json->>'delivery_charges'
        when 'ITEM_PRICE_PLUS_DECLARED_DELIVERY' then (
          (e.parcel_json->>'item_price')::numeric + (e.parcel_json->>'delivery_charges')::numeric
        )::text
      end),
      'standard_delivery_fee', coalesce(e.parcel_json->>'base_tariff', e.parcel_json->'financial_quote'->>'base_tariff'),
      'maximum_delivery_fee', coalesce(e.parcel_json->'financial_quote'->>'max_delivery_fee',
        e.parcel_json->'financial_quote'->>'maximum_delivery_fee'),
      'weight_kg', e.parcel_json->>'weight_kg',
      'surcharge', e.parcel_json->>'surcharge',
      'remarks', coalesce(nullif(e.parcel_json->>'remark', ''), e.parcel_json->'financial_quote'->>'remarks'),
      'parcel_status', e.parcel_json->>'parcel_status',
      'warehouse_status', e.parcel_json->>'warehouse_status',
      'operation_status', coalesce(e.parcel_json->>'way_management_status', e.latest_operation_event),
      'finance_status', e.parcel_json->>'finance_status',
      'assigned_rider_code', coalesce(e.parcel_json->>'assigned_rider_code', e.parcel_json->>'rider_code'),
      'assigned_rider_name', coalesce(e.parcel_json->>'assigned_rider_name', e.parcel_json->>'rider_name'),
      'vehicle_plate', coalesce(e.parcel_json->>'vehicle_plate', e.parcel_json->>'assigned_vehicle_plate'),
      'wayplan_id', e.parcel_json->>'wayplan_id',
      'cod_amount', e.parcel_json->>'cod_amount',
      'latest_warehouse_event', e.latest_warehouse_event,
      'latest_warehouse_note', e.latest_warehouse_note,
      'latest_warehouse_event_at', e.latest_warehouse_event_at,
      'latest_operation_event', e.latest_operation_event,
      'latest_operation_note', e.latest_operation_note,
      'latest_operation_event_at', e.latest_operation_event_at,
      'latest_status_event_code', e.latest_status_event_code,
      'latest_status_event_name', e.latest_status_event_name,
      'latest_status_source', e.latest_status_source,
      'latest_status_event_at', e.latest_status_event_at,
      'open_voice_count', coalesce(e.open_voice_count, 0),
      'current_owner_department', e.current_owner_department,
      'latest_customer_voice', e.latest_customer_voice,
      'latest_internal_action', e.latest_internal_action,
      'escalation_flag', coalesce(e.escalation_flag, false),
      'sla_due_at', e.sla_due_at,
      'latest_voice_priority', e.latest_voice_priority,
      'latest_voice_status', e.latest_voice_status,
      'updated_at', e.updated_at
    ) as row_json,
    e.updated_at, e.created_at, e.delivery_way_id,
    e.open_voice_count,
    e.escalation_flag,
    e.latest_voice_priority
    from enriched e
  )
  select jsonb_build_object(
    'ok', true,
    'summary', jsonb_build_object(
      'total_records', (select count(*) from searched),
      'open_voices', coalesce(sum(coalesce(open_voice_count, 0)), 0),
      'escalated', count(*) filter (where coalesce(escalation_flag, false)),
      'urgent', count(*) filter (where lower(coalesce(latest_voice_priority, '')) = 'urgent')
    ),
    'rows', coalesce(jsonb_agg(row_json order by updated_at desc nulls last, created_at desc nulls last, delivery_way_id), '[]'::jsonb),
    'townships', case when p_way is null then coalesce((select jsonb_agg(t order by t) from (
      select distinct nullif(parcel_json->>'township', '') as t from accessible
    ) towns where t is not null), '[]'::jsonb) else '[]'::jsonb end,
    'statuses', case when p_way is null then coalesce((select jsonb_agg(s order by s) from (
      select distinct coalesce(nullif(parcel_json->>'parcel_status', ''),
        nullif(parcel_json->>'way_management_status', ''), 'UNKNOWN') as s from accessible
    ) states), '[]'::jsonb) else '[]'::jsonb end
  )
  into v_result
  from rows_json;

  return coalesce(v_result, jsonb_build_object(
    'ok', true,
    'summary', jsonb_build_object('total_records', 0, 'open_voices', 0, 'escalated', 0, 'urgent', 0),
    'rows', '[]'::jsonb
  ));
end
$$;

revoke all on function public.be_cs_waybill_queue_v1(integer,text,text,date,date,text,text,integer) from public, anon;
grant execute on function public.be_cs_waybill_queue_v1(integer,text,text,date,date,text,text,integer) to authenticated;
