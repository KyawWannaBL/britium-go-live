-- Reconcile active dispatch display with the recorded status of each parcel.
CREATE OR REPLACE FUNCTION public.be_dispatch_command_snapshot_v63()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$ begin /* BRANCH_DISPATCH_SNAPSHOT_V1 */ perform public.be_branch_warehouse_scope_v1(false);return (
with active_wayplans as (
  select
    d.wayplan_id,d.wayplan_id as wayplan_code,d.wayplan_status,d.total_stops,
    d.vehicle_code,d.vehicle_name,d.driver_code,d.driver_name,
    nullif(d.rider_code,'') as rider_code,nullif(d.rider_name,'') as rider_name,
    nullif(d.helper_code,'') as helper_code,nullif(d.helper_name,'') as helper_name,
    d.created_at,d.updated_at,d.dispatched_at,
    coalesce(r.review_status,'DRAFT') as review_status,r.submitted_at,r.reviewed_at,
    r.dispatch_ready_at,r.dispatched_at as review_dispatched_at
  from public.be_wayplan_dispatches d
  left join public.be_wayplan_review_v43 r on r.wayplan_id=d.wayplan_id
  where (public.be_branch_warehouse_scope_v1(false) is null or public.be_branch_wayplan_allowed_v1(d.wayplan_id)) and upper(coalesce(d.wayplan_status,'')) not in ('CANCELLED','COMPLETED')
), stop_rows as (
  select
    s.wayplan_id as wayplan_code,
    coalesce(nullif(s.waybill_no,''),public.be_operational_way_id_v70(s.delivery_way_id),s.delivery_way_id) as tracking_no,
    coalesce(nullif(s.waybill_no,''),public.be_operational_way_id_v70(s.delivery_way_id),s.delivery_way_id) as delivery_way_id,
    s.delivery_way_id as internal_delivery_way_id,
    coalesce(nullif(s.waybill_no,''),public.be_operational_way_id_v70(s.delivery_way_id),s.delivery_way_id) as waybill_no,
    coalesce(w.vehicle_code,m.vehicle_code,'UNASSIGNED') as asset_code,
    coalesce(w.vehicle_name,w.vehicle_code,m.vehicle_code,'UNASSIGNED') as asset_name,
    coalesce(s.recipient_name,p.recipient_name) recipient_name,
    coalesce(s.recipient_phone,p.contact_no_1,p.contact_no_2) recipient_phone,
    coalesce(s.recipient_phone,p.contact_no_1,p.contact_no_2) phone_number,
    coalesce(s.township,s.delivery_township,s.recipient_township,p.township) delivery_township,
    coalesce(s.address,s.delivery_address,p.recipient_address) recipient_address,
    coalesce(s.cod_amount,s.amount_to_collect,p.actual_collect,p.cod_amount,0) cod_amount,
    coalesce(p.delivery_charges,p.delivery_fee,0) delivery_charges,
    coalesce(s.cod_amount,s.amount_to_collect,p.actual_collect,p.cod_amount,0)+coalesce(p.delivery_charges,p.delivery_fee,0) total_collected_amount,
    coalesce(s.parcel_weight_kg,p.weight_kg,0) weight_kg,
    s.stop_sequence parcel_sequence,s.stop_sequence route_sequence,
    coalesce(s.rider_status,'PENDING') rider_status,
    case when upper(coalesce(w.wayplan_status,''))='DISPATCHED' then 'OUT_FOR_DELIVERY'
         when w.review_status='DISPATCH_READY' then 'DISPATCH_READY'
         else w.review_status end route_dispatch_status,
    coalesce(s.warehouse_status,p.warehouse_status,'') warehouse_status,
    m.membership_status,coalesce(s.scan_count,0) scan_count,
    exists(select 1 from public.be_dispatch_scans_v39 ds
      where ds.wayplan_code=s.wayplan_id and ds.delivery_way_id=s.delivery_way_id and ds.scan_status='SCANNED') dispatch_scanned,
    w.review_status,w.driver_code,w.driver_name,w.rider_code,w.rider_name,w.helper_code,w.helper_name,
    p.pickup_id,p.merchant_id merchant_code,null::text merchant_name,
    outcome.status as parcel_outcome
  from public.be_wayplan_dispatch_stops s
  join active_wayplans w on w.wayplan_id=s.wayplan_id
  left join public.be_wayplan_membership_v40 m on m.wayplan_id=s.wayplan_id and m.delivery_way_id=s.delivery_way_id
  left join public.be_data_entry_parcel_details p on p.delivery_way_id=s.delivery_way_id
  cross join lateral (
    select array[
      upper(coalesce(s.stop_status,'')), upper(coalesce(s.rider_status,'')),
      upper(coalesce(s.warehouse_status,'')), upper(coalesce(p.parcel_status,''))
    ] as parcel_states
  ) evidence
  cross join lateral (
    select case
      when m.membership_status in ('CANCELLED','REMOVED')
        or upper(coalesce(s.stop_status,'')) in ('CANCELLED','REMOVED','REMOVED_FROM_WAYPLAN')
        then 'REMOVED_FROM_WAYPLAN'
      when 'DROP_OFF'=any(evidence.parcel_states) or exists (
        select 1 from public.be_wayplan_items i
        where (i.wayplan_id=s.wayplan_id or i.wayplan_code=s.wayplan_id)
          and (i.delivery_way_id=s.delivery_way_id or i.tracking_no=s.delivery_way_id)
          and i.dropoff_at is not null
      ) then 'DROP_OFF'
      when 'DELIVERED'=any(evidence.parcel_states) or s.delivered_at is not null or exists (
        select 1 from public.be_waybill_ledger l
        where l.delivery_way_id=s.delivery_way_id and l.delivered_at is not null
      ) then 'DELIVERED'
      when 'RTO'=any(evidence.parcel_states) or m.membership_status='RTO' then 'RTO'
      when evidence.parcel_states && array['CANCELLED','RETURNED_TO_SENDER','CLOSED','DUPLICATE_ARCHIVED']
        then 'CLOSED'
      when exists (
        select 1 from public.be_provider_transfer_custody_v1 c
        where c.delivery_way_id=s.delivery_way_id and c.wayplan_id=s.wayplan_id
          and c.physically_handed_over_at is not null
      ) then 'HANDED_OVER_TO_PROVIDER'
      when m.membership_status='ON_HOLD'
        or evidence.parcel_states && array['ON_HOLD','RETURN_TO_WAREHOUSE','AWAITING_RETURN_SCAN','RETURN_SCANNED','DELIVERY_RESCHEDULED']
        or not public.be_delivery_schedule_allows_wayplan_v71(s.delivery_way_id)
        then 'ON_HOLD'
      when evidence.parcel_states && array['ATTEMPTED_FAILED','FAILED_DELIVERY','DELIVERY_FAILED','FAILED']
        then 'ATTEMPTED_FAILED'
      when m.membership_status='COMPLETED' or 'COMPLETED'=any(evidence.parcel_states)
        then 'COMPLETED'
      when m.membership_status is null then 'ON_HOLD'
    end as status
  ) outcome
), jobs as (
  select r.*,
    coalesce(r.parcel_outcome,r.route_dispatch_status) as dispatch_status,
    coalesce(nullif(r.parcel_outcome,'ON_HOLD'),r.rider_status) as delivery_status,
    coalesce(r.parcel_outcome not in (
      'DROP_OFF','DELIVERED','RTO','REMOVED_FROM_WAYPLAN','CLOSED','HANDED_OVER_TO_PROVIDER','COMPLETED'
    ),true) as dispatch_queue_active
  from stop_rows r
), counts as (
  select
    j.wayplan_code,
    count(*) filter(where j.dispatch_queue_active)::integer as parcel_count,
    count(*) filter(where j.dispatch_queue_active and j.parcel_outcome is null and j.membership_status='PLANNED')::integer as planned_count,
    count(*) filter(where j.dispatch_queue_active and j.parcel_outcome is null and j.membership_status='READY_FOR_DISPATCH')::integer as ready_count,
    count(*) filter(where j.dispatch_queue_active and j.parcel_outcome is null and j.membership_status='DISPATCHED')::integer as dispatched_count,
    count(*) filter(where j.dispatch_queue_active and j.parcel_outcome is null and j.dispatch_scanned)::integer as scanned_count,
    count(*) filter(where j.parcel_outcome='ON_HOLD')::integer as held_count,
    count(*) filter(where not j.dispatch_queue_active and j.membership_status in ('PLANNED','READY_FOR_DISPATCH','DISPATCHED','ON_HOLD'))::integer as reconciliation_count
  from jobs j
  group by j.wayplan_code
), plan_counts as (
  select w.*,
    coalesce(c.parcel_count,0) as parcel_count,
    coalesce(c.planned_count,0) as planned_count,
    coalesce(c.ready_count,0) as ready_count,
    coalesce(c.dispatched_count,0) as dispatched_count,
    coalesce(c.scanned_count,0) as scanned_count,
    coalesce(c.held_count,0) as held_count,
    coalesce(c.reconciliation_count,0) as reconciliation_count
  from active_wayplans w
  left join counts c on c.wayplan_code=w.wayplan_id
), assets as (
  select distinct coalesce(vehicle_code,'UNASSIGNED') asset_code,
    coalesce(vehicle_name,vehicle_code,'UNASSIGNED') asset_name,
    'DELIVERY'::text operation_type,true active
  from plan_counts
), wp_json as (
  select coalesce(jsonb_agg(
    to_jsonb(p)||jsonb_build_object(
      'wayplan_no',p.wayplan_id,
      'scan_remaining',greatest(p.parcel_count-p.scanned_count,0),
      'publish_ready',p.review_status='DISPATCH_READY' and p.ready_count=p.parcel_count and p.scanned_count=p.parcel_count and p.parcel_count>0 and p.reconciliation_count=0,
      'next_step',case
        when p.review_status='DISPATCH_READY' and p.reconciliation_count>0 then format('%s closed parcel(s) still have an active assignment. Reconcile the route before publishing.',p.reconciliation_count)
        when p.review_status='DISPATCH_READY' and p.held_count>0 then format('%s parcel(s) on hold. Resolve the holds before publishing.',p.held_count)
        when p.review_status='DISPATCH_READY' and p.parcel_count=0 then 'No active parcels to publish'
        when p.review_status in ('DRAFT','PENDING_REVIEW') then 'Supervisor approval required'
        when p.review_status='APPROVED' then 'Release approved Wayplan to DISPATCH_READY'
        when p.review_status='DISPATCH_READY' and p.scanned_count<p.parcel_count then format('%s parcel(s) still require mandatory Dispatch scan',p.parcel_count-p.scanned_count)
        when p.review_status='DISPATCH_READY' and p.ready_count<>p.parcel_count then 'Review parcel assignments before publishing'
        when p.review_status='DISPATCH_READY' then 'Ready to publish'
        when p.review_status='DISPATCHED' then 'Published to field operation'
        else 'Review Wayplan status' end
    )
    order by case p.review_status when 'DISPATCH_READY' then 1 when 'APPROVED' then 2 when 'PENDING_REVIEW' then 3 when 'DRAFT' then 4 when 'DISPATCHED' then 5 else 6 end,p.updated_at desc
  ),'[]'::jsonb) value from plan_counts p
), job_json as (
  select coalesce(jsonb_agg(to_jsonb(j) order by j.wayplan_code,j.parcel_sequence,j.tracking_no),'[]'::jsonb) value from jobs j
), asset_json as (
  select coalesce(jsonb_agg(to_jsonb(a) order by a.asset_code),'[]'::jsonb) value from assets a
), stats as (
  select jsonb_build_object(
    'wayplans',(select count(*) from plan_counts),'jobs',(select count(*) from jobs),
    'pending',(select count(*) from jobs where dispatch_status in ('DRAFT','PENDING_REVIEW','APPROVED','DISPATCH_READY')),
    'on_hold',(select count(*) from jobs where dispatch_status='ON_HOLD'),
    'out_for_delivery',(select count(*) from jobs where upper(coalesce(dispatch_status,''))='OUT_FOR_DELIVERY'),
    'delivered',(select count(*) from jobs where upper(coalesce(delivery_status,'')) in ('DELIVERED','COMPLETED','DROP_OFF')),
    'failed',(select count(*) from jobs where upper(coalesce(delivery_status,'')) in ('ATTEMPTED_FAILED','DELIVERY_FAILED','FAILED')),
    'rto',(select count(*) from jobs where upper(coalesce(delivery_status,''))='RTO'),
    'cod',coalesce((select sum(cod_amount) from jobs),0)
  ) value
)
select jsonb_build_object(
  'ok',true,'build','DISPATCH_COMMAND_PARCEL_STATUS',
  'stats',(select value from stats),'wayplans',(select value from wp_json),
  'jobs',(select value from job_json),'assets',(select value from asset_json),
  'zones','[]'::jsonb,'source','CANONICAL_WAYPLAN_V40_V43',
  'operational_way_id','ORIGINAL_SOURCE_WAYBILL'
));end $function$;

revoke execute on function public.be_dispatch_command_snapshot_v63() from public,anon;
grant execute on function public.be_dispatch_command_snapshot_v63() to authenticated,service_role;
