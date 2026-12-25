-- Close the customer appointment when a route stop records an actual delivery.
create or replace function private.be_complete_reschedule_on_delivery()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog
as $function$
begin
  if tg_op = 'UPDATE'
    and old.rider_status is not distinct from new.rider_status
    and old.delivered_at is not distinct from new.delivered_at then
    return null;
  end if;

  update public.be_delivery_reschedules_v71 r
  set status = 'COMPLETED',
      updated_at = now(),
      metadata = r.metadata || jsonb_build_object(
        'delivery_completion', jsonb_build_object(
          'delivered_at', new.delivered_at,
          'wayplan_id', new.wayplan_id,
          'source', 'WAYPLAN_STOP_DELIVERY'
        )
      )
  where r.delivery_way_id = upper(btrim(new.delivery_way_id))
    and r.status = 'ACTIVE'
    and r.reason_code = 'CUSTOMER_REQUESTED_RESCHEDULE'
    and not (r.metadata ? 'cs_rto_pending')
    and new.delivered_at >= r.updated_at;
  return null;
end;
$function$;

revoke all on function private.be_complete_reschedule_on_delivery() from public, anon, authenticated;

drop trigger if exists be_complete_reschedule_on_delivery on public.be_wayplan_dispatch_stops;
create trigger be_complete_reschedule_on_delivery
after insert or update of rider_status, delivered_at on public.be_wayplan_dispatch_stops
for each row
when (new.rider_status = 'DELIVERED' and new.delivered_at is not null)
execute function private.be_complete_reschedule_on_delivery();

-- Repair existing appointments only where the attempt outcome and delivery timestamp agree.
with verified as (
  select distinct on (r.delivery_way_id)
    r.delivery_way_id, r.updated_at as appointment_updated_at, s.delivered_at, s.wayplan_id
  from public.be_delivery_reschedules_v71 r
  join public.be_delivery_attempt_state_v39 a
    on a.delivery_way_id = r.delivery_way_id and a.last_status = 'DELIVERED'
  join public.be_wayplan_dispatch_stops s
    on upper(s.delivery_way_id) = r.delivery_way_id
    and s.rider_status = 'DELIVERED'
    and s.delivered_at >= r.updated_at
  where r.status = 'ACTIVE'
    and r.reason_code = 'CUSTOMER_REQUESTED_RESCHEDULE'
    and not (r.metadata ? 'cs_rto_pending')
    and exists (
      select 1 from public.be_data_entry_parcel_details p
      where p.delivery_way_id = r.delivery_way_id and p.parcel_status = 'DELIVERED'
    )
  order by r.delivery_way_id, s.delivered_at desc, s.wayplan_id
)
update public.be_delivery_reschedules_v71 r
set status = 'COMPLETED',
    updated_at = now(),
    metadata = r.metadata || jsonb_build_object(
      'delivery_completion', jsonb_build_object(
        'delivered_at', v.delivered_at,
        'wayplan_id', v.wayplan_id,
        'source', 'VERIFIED_DELIVERY_BACKFILL'
      )
    )
from verified v
where r.delivery_way_id = v.delivery_way_id
  and r.updated_at = v.appointment_updated_at
  and r.status = 'ACTIVE'
  and r.reason_code = 'CUSTOMER_REQUESTED_RESCHEDULE'
  and not (r.metadata ? 'cs_rto_pending');
