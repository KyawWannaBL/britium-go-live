-- Reuse the Customer Service queue's role and territory checks before reading events.
create or replace function public.be_cs_parcel_activity_history_v1(p_way text, p_offset integer default 0)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_way text := nullif(btrim(p_way), '');
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_parcel jsonb;
  v_events jsonb;
  v_has_more boolean;
begin
  if v_way is null or length(v_way) > 128 then
    raise exception 'DELIVERY_WAY_ID_REQUIRED' using errcode = '22023';
  end if;

  v_parcel := public.be_cs_waybill_queue_v1(p_way => v_way)->'rows'->0;
  if v_parcel is null then
    raise exception 'PARCEL_NOT_FOUND' using errcode = 'P0002';
  end if;
  v_way := v_parcel->>'delivery_way_id';

  with detail as (
    select d.* from public.be_data_entry_parcel_details d
    where d.delivery_way_id = v_way
    order by d.updated_at desc nulls last, d.created_at desc nulls last
    limit 1
  ), pickup as (
    select p.* from public.be_portal_pickup_requests p
    where p.pickup_id = v_parcel->>'pickup_id'
    order by p.updated_at desc nulls last
    limit 1
  ), events as (
    select 'parcel:' || x.code as id, x.at, 'Parcel milestone' as source,
      x.label as status, null::text as note
    from detail d cross join lateral (values
      ('registered', coalesce(d.saved_at, d.created_at), 'Registered'),
      ('printed', d.printed_at, 'Waybill printed'),
      ('received', d.inbound_scanned_at, 'Warehouse receipt'),
      ('dispatched', d.dispatch_scanned_at, 'Dispatched'),
      ('returned', d.return_scanned_at, 'Warehouse return'),
      ('closed', d.closed_at, 'Parcel closed')
    ) x(code, at, label)
    union all
    select 'pickup:' || x.code, x.at, 'Pickup milestone', x.label, null
    from pickup p cross join lateral (values
      ('requested', p.created_at, 'Pickup requested'),
      ('assigned', p.assigned_at, 'Pickup assigned'),
      ('collected', p.pickup_collected_at, 'Pickup collected')
    ) x(code, at, label)
    union all
    select 'delivery:' || x.code, x.at, 'Parcel milestone', x.label, null
    from pickup p cross join lateral (values
      ('out', p.out_for_delivery_at, 'Out for delivery'),
      ('delivered', p.delivered_at, 'Delivered'),
      ('verified', p.delivery_verified_at, 'Delivery verified'),
      ('collected', p.cod_collected_at, 'COD collected'),
      ('settled', p.cod_settled_at, 'COD settled')
    ) x(code, at, label)
    where p.delivery_way_id = v_way
    union all
    select 'warehouse:' || w.id::text, w.created_at, 'Warehouse', w.scan_type,
      concat_ws(' · ', nullif(w.reason, ''), nullif(w.scan_note, ''))
    from public.be_warehouse_scan_events w where w.waybill_no = v_way
    union all
    select 'operations:' || o.event_id::text, o.created_at, 'Operations',
      concat_ws(' → ', nullif(o.from_status, ''), nullif(o.to_status, '')), o.event_note
    from public.be_operational_events o where o.waybill_no = v_way
    union all
    select 'waybill:' || s.id::text, s.created_at, coalesce(nullif(s.source_module, ''), 'Waybill'),
      coalesce(nullif(s.event_name, ''), s.event_code), s.note
    from public.be_waybill_status_events s where s.waybill_no = v_way
    union all
    select 'rider:' || r.id::text, r.created_at, 'Rider delivery',
      coalesce(nullif(r.event_type, ''), nullif(r.action_type, ''), r.status),
      concat_ws(' · ', coalesce(nullif(r.failure_reason_en, ''), nullif(r.failure_reason_mm, ''), nullif(r.failure_reason_code, '')),
        nullif(r.failure_other_reason, ''), nullif(r.remarks, ''))
    from public.be_rider_delivery_events r where r.way_id = v_way
    union all
    select 'voice:' || v.id::text, v.created_at, 'Customer Voice', v.issue_type, v.customer_voice_text
    from public.be_customer_voices v where v.delivery_way_id = v_way
    union all
    select 'action:' || a.id::text, a.created_at, 'Customer Voice action', a.action_type, a.action_note
    from public.be_customer_voice_actions a
    join public.be_customer_voices v on v.id = a.customer_voice_id
    where v.delivery_way_id = v_way
  ), page as (
    select *, row_number() over (order by at desc, id) as seq
    from (select * from events where at is not null order by at desc, id limit 101 offset v_offset) paged
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', id, 'at', at, 'source', source, 'status', status, 'note', nullif(note, '')
  ) order by seq) filter (where seq <= 100), '[]'::jsonb), count(*) > 100
  into v_events, v_has_more
  from page;

  return jsonb_build_object(
    'ok', true, 'delivery_way_id', v_way, 'events', v_events, 'has_more', v_has_more
  );
end;
$$;

revoke all on function public.be_cs_parcel_activity_history_v1(text, integer) from public, anon;
grant execute on function public.be_cs_parcel_activity_history_v1(text, integer) to authenticated;
