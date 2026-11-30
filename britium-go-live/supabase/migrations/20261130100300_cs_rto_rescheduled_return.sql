-- Recorded cancellation stays on hold pending a real Warehouse return scan.

create or replace function public.be_delivery_schedule_allows_wayplan_v71(p_delivery_way_id text)
returns boolean language sql stable security definer set search_path = public, pg_temp
as $function$
  select not exists (
    select 1 from public.be_delivery_reschedules_v71 r
    where r.status = 'ACTIVE'
      and (r.delivery_way_id = upper(btrim(p_delivery_way_id))
        or upper(r.original_way_id) = upper(btrim(p_delivery_way_id)))
      and (
        r.metadata ? 'cs_rto_pending'
        or r.requested_delivery_date > (now() at time zone 'Asia/Yangon')::date
        or not exists (
          select 1 from private.be_physical_warehouse_returns_v1 h
          where h.delivery_way_id = r.delivery_way_id
            and h.scanned_at >= r.requested_at
        )
      )
  )
  and not exists (
    select 1 from public.be_delivery_attempt_state_v39 a
    where upper(a.delivery_way_id) = upper(btrim(p_delivery_way_id))
      and (
        upper(coalesce(a.last_status,'')) = 'RTO'
        or (
          upper(coalesce(a.last_status,'')) = 'ATTEMPTED_FAILED'
          and coalesce(a.consecutive_failures,0) >
            (select count(*) from public.be_warehouse_return_scans_v39 h
             where h.delivery_way_id = a.delivery_way_id)
        )
      )
  );
$function$;

CREATE OR REPLACE FUNCTION public.be_warehouse_return_scan_v71(p_tracking_no text, p_reason_code text, p_delivery_date date DEFAULT NULL::date, p_actor_email text DEFAULT NULL::text, p_remark text DEFAULT NULL::text, p_warehouse_code text DEFAULT 'YGN-MAIN'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
declare
  v_input text:=nullif(upper(btrim(coalesce(p_tracking_no,''))),'');
  v_internal text;
  v_reason text:=upper(nullif(btrim(coalesce(p_reason_code,'')),''));
  v_saved_reason text;
  v_effective_date date;
  v_existing_date date;
  v_parcel public.be_data_entry_parcel_details%rowtype;
  v_appointment public.be_delivery_reschedules_v71%rowtype;
  v_scan_at timestamptz;
  v_latest_dispatch_at timestamptz;
  v_actor text;
  v_result jsonb;
  v_schedule jsonb:='{}'::jsonb;
begin
  if auth.uid() is null and coalesce(auth.role(),'') <> 'service_role' then
    raise exception 'Authentication is required.' using errcode = '42501';
  end if;
  perform public.be_warehouse_assert_internal();
 -- BRANCH_WAREHOUSE_ENTRY_V1
 if replace(public.be_current_role(),'-','_') in('branch_manager','branch_office_manager') then
perform public.be_branch_warehouse_require_way_v1(p_tracking_no,'RETURN');p_warehouse_code:=public.be_branch_warehouse_scope_v1(true)||'-MAIN';p_actor_email:=public.be_warehouse_actor_email();
 end if;

  if v_input is null then raise exception 'Delivery Way ID is required'; end if;
  v_internal:=public.be_resolve_internal_way_id_v70(v_input,null);
  if v_internal is null then raise exception 'Way ID % was not found',v_input; end if;

  -- Serialize against CS appointment changes for the same parcel.
  select * into v_parcel from public.be_data_entry_parcel_details
  where delivery_way_id=v_internal order by updated_at desc nulls last limit 1 for update;

  select * into v_appointment from public.be_delivery_reschedules_v71
  where delivery_way_id=v_internal and status='ACTIVE' for update;

  -- A reschedule from the field can have no failed attempt at all. Require
  -- that route's actual dispatch and stop evidence before accepting custody.
  if v_appointment.reason_code='CUSTOMER_REQUESTED_RESCHEDULE'
     and v_parcel.saved_at is not null
     and upper(coalesce(v_parcel.parcel_status,'')) not in
         ('DELIVERED','COMPLETED','RTO','RETURNED','RETURNED_TO_SENDER','CLOSED','CANCELLED','CANCELED','SETTLED','DUPLICATE_ARCHIVED')
     and not exists (
       select 1 from public.be_delivery_attempt_state_v39 a
       where a.delivery_way_id=v_internal
         and (upper(a.last_status) in ('DELIVERED','RTO','RETURN_TO_SENDER')
           or (upper(a.last_status)='ATTEMPTED_FAILED' and a.consecutive_failures >
             (select count(*) from public.be_warehouse_return_scans_v39 h
              where h.delivery_way_id=v_internal)))
     )
     and not exists (
       select 1 from public.be_wayplan_dispatch_stops s
       where s.delivery_way_id=v_internal
         and (s.delivered_at is not null or upper(s.stop_status) in ('DELIVERED','RTO')
              or upper(s.rider_status) in ('DELIVERED','RTO'))
     )
  then
    select max(stamp) into v_latest_dispatch_at from (
      select scanned_at as stamp from public.be_dispatch_scans_v39
        where delivery_way_id=v_internal and scan_status='SCANNED'
      union all
      select greatest(loaded_to_vehicle_at,handed_over_to_rider_at)
        from public.be_wayplan_dispatch_stops where delivery_way_id=v_internal
      union all
      select physically_handed_over_at from public.be_provider_transfer_custody_v1
        where delivery_way_id=v_internal
    ) evidence;

    select max(h.scanned_at) into v_scan_at
    from private.be_physical_warehouse_returns_v1 h
    where h.delivery_way_id=v_internal and h.scanned_at >= v_appointment.requested_at
      and h.scanned_at > coalesce(v_latest_dispatch_at,'-infinity'::timestamptz);

    if v_scan_at is not null then
      return jsonb_build_object('ok',true,'duplicate_return_scan',true,
        'scheduled_return',true,'requested_delivery_date',v_appointment.requested_delivery_date,
        'return_scan_at',v_scan_at);
    end if;

    if (exists (
      select 1 from public.be_wayplan_membership_v40 m
      join public.be_wayplan_dispatch_stops s using (wayplan_id,delivery_way_id)
      join public.be_dispatch_scans_v39 ds
        on ds.delivery_way_id=m.delivery_way_id and ds.wayplan_code=m.wayplan_id
      where m.delivery_way_id=v_internal and m.membership_status='ON_HOLD'
        and s.rider_status='DELIVERY_RESCHEDULED' and s.stop_status='RETURN_TO_WAREHOUSE'
        and ds.scan_status='SCANNED' and ds.scanned_at <= v_appointment.requested_at
    ) and not exists (
      select 1 from public.be_wayplan_membership_v40 m
      where m.delivery_way_id=v_internal and m.membership_status in ('PLANNED','READY_FOR_DISPATCH','DISPATCHED')
    )) or (
      -- A subsequent loading scan may leave a second membership READY_FOR_DISPATCH.
      -- Require an explicit CS cancellation and the actual latest loading evidence.
      v_appointment.metadata ? 'cs_rto_pending'
      and exists (
        select 1 from public.be_wayplan_membership_v40 old
        join public.be_wayplan_dispatch_stops s using (wayplan_id,delivery_way_id)
        where old.delivery_way_id=v_internal and old.membership_status='ON_HOLD'
          and s.stop_status='RETURN_TO_WAREHOUSE' and s.rider_status='DELIVERY_RESCHEDULED'
      )
      and exists (
        select 1 from public.be_wayplan_membership_v40 m
        join public.be_wayplan_dispatch_stops s using (wayplan_id,delivery_way_id)
        join public.be_dispatch_scans_v39 ds
          on ds.delivery_way_id=m.delivery_way_id and ds.wayplan_code=m.wayplan_id
        where m.delivery_way_id=v_internal and m.membership_status='READY_FOR_DISPATCH'
          and s.stop_status='READY_FOR_DISPATCH' and s.rider_status='PENDING'
          and s.loaded_to_vehicle_at is not null and s.handed_over_to_rider_at is null
          and ds.scan_status='SCANNED' and ds.scanned_at=v_latest_dispatch_at
      )
      and (select count(*) from public.be_wayplan_membership_v40 m
        where m.delivery_way_id=v_internal and m.membership_status in ('PLANNED','READY_FOR_DISPATCH','DISPATCHED'))=1
      and not exists (select 1 from public.be_provider_transfer_custody_v1
        where delivery_way_id=v_internal and physically_handed_over_at is not null)
      and not exists (select 1 from public.be_wayplan_dispatch_stops
        where delivery_way_id=v_internal and coalesce(cod_collected,0)>0)
    ) then
      v_scan_at := clock_timestamp();
      v_actor := public.be_warehouse_actor_email();
      p_warehouse_code := coalesce(nullif(btrim(p_warehouse_code),''),'YGN-MAIN');

      with receipt as (
        update public.be_warehouse_receipts_v36
        set receipt_method='RETURN_SCAN', warehouse_code=p_warehouse_code,
            warehouse_entered_at=v_scan_at, updated_at=v_scan_at
        where pickup_id=v_parcel.pickup_id and parcel_sequence=v_parcel.parcel_sequence
          and delivery_way_id=v_internal and warehouse_status in ('RECEIVED','WAREHOUSE_READY')
          and (not coalesce(v_appointment.metadata ? 'cs_rto_pending',false)
            or upper(btrim(warehouse_code))=upper(btrim(p_warehouse_code)))
        returning pickup_id,parcel_sequence,warehouse_status,staging_zone
      )
      insert into public.be_warehouse_receipt_events_v36
        (pickup_id,parcel_sequence,delivery_way_id,action,previous_status,new_status,
         exception_code,remark,warehouse_code,staging_zone,actor_email,created_at)
      select pickup_id,parcel_sequence,v_internal,'RESCHEDULE_RETURN_SCAN',warehouse_status,warehouse_status,
             v_appointment.reason_code,nullif(btrim(p_remark),''),p_warehouse_code,staging_zone,v_actor,v_scan_at
      from receipt;
      if not found then
        raise exception 'Open the verified Warehouse receipt before returning Way %.',v_input;
      end if;

      return jsonb_build_object('ok',true,'scheduled_return',true,
        'requested_delivery_date',v_appointment.requested_delivery_date,'return_scan_at',v_scan_at);
    end if;
  end if;
  select upper(nullif(btrim(s.last_failure_reason),'')) into v_saved_reason
  from public.be_delivery_attempt_state_v39 s
  where upper(s.delivery_way_id)=v_internal limit 1;
  -- Field-submitted reason is authoritative; Warehouse need not enter it again.
  v_reason:=coalesce(v_saved_reason,v_reason);
  v_effective_date:=p_delivery_date;
  if v_reason='CUSTOMER_REQUESTED_RESCHEDULE' then
    select requested_delivery_date into v_existing_date
    from public.be_delivery_reschedules_v71
    where delivery_way_id=v_internal and status='ACTIVE' limit 1;
    v_effective_date:=coalesce(v_existing_date,p_delivery_date);
  end if;
  if v_reason='CUSTOMER_REQUESTED_RESCHEDULE' and v_effective_date is null then
    raise exception 'Dedicated delivery date is required for customer reschedule';
  end if;

  v_result:=public.be_warehouse_return_scan(
    v_internal,v_reason,p_actor_email,p_remark,p_warehouse_code
  );

  if v_reason='CUSTOMER_REQUESTED_RESCHEDULE' and v_result->>'ok'='true' and v_existing_date is null then
    v_schedule:=public.be_set_delivery_reschedule_v71(
      v_internal,v_effective_date,v_reason,p_actor_email,p_remark
    );
  elsif v_existing_date is not null then
    v_schedule:=jsonb_build_object('requested_delivery_date',v_existing_date);
  end if;

  return coalesce(v_result,'{}'::jsonb)||jsonb_build_object(
    'input_way_id',v_input,
    'operational_way_id',public.be_operational_way_id_v70(v_internal),
    'internal_delivery_way_id',v_internal,
    'reschedule',v_schedule,
    'build','WAREHOUSE_RETURN_RESCHEDULE_V71'
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.be_wayplan_visible_queue_v124(p_region_code text DEFAULT 'YANGON'::text, p_limit integer DEFAULT 10000)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
declare
  v_region text := upper(coalesce(nullif(btrim(p_region_code),''),'YANGON'));
  v_rows jsonb := '[]'::jsonb;
  v_total integer := 0;
  v_route_ready integer := 0;
  v_location_pending integer := 0;
begin
  perform public.be_branch_require_region_v1(p_region_code);
  if auth.uid() is null then raise exception 'Authentication is required.'; end if;
  if v_region not in ('YANGON','MANDALAY','NAYPYITAW') then raise exception 'Unsupported Wayplan region.'; end if;

  with base as (
    select
      d.delivery_way_id,
      coalesce(nullif(d.financial_quote->>'source_waybill_no',''),d.delivery_way_id) as waybill_no,
      d.pickup_id,
      coalesce(nullif(d.financial_quote->>'source_merchant_name',''),nullif(d.merchant_id,''),'') as merchant_name,
      nullif(d.merchant_id,'') as merchant_code,
      coalesce(d.recipient_name,'') as recipient_name,
      coalesce(d.contact_no_1,'') as recipient_phone,
      coalesce(d.township,'') as township,
      coalesce(d.recipient_address,'') as address,
      coalesce(d.cod_amount,0) as cod_amount,
      coalesce(d.delivery_fee,0) as delivery_fee,
      coalesce(d.weight_kg,0) as parcel_weight_kg,
      'READY_FOR_DISPATCH'::text as dispatch_status,
      r.warehouse_status,
      coalesce(nullif(d.way_management_status,''),'READY_FOR_WAYPLAN') as wayplan_status,
      coalesce(d.updated_at,d.saved_at,d.created_at,now()) as created_at,
      d.delivery_region,
      d.delivery_route_mode,
      d.location_required,
      coalesce(d.financial_quote->>'service_provider_code','BRITIUM') as service_provider_code,
      loc.latitude,
      loc.longitude,
      loc.review_status as location_review_status,
      loc.match_level as location_match_level,
      loc.coordinate_source as location_coordinate_source,
      coalesce((
        d.delivery_route_mode='DOORSTEP_MAP'
        and coalesce(d.location_required,false)
        and loc.review_status='ACCEPTED'
        and loc.latitude between 9 and 29
        and loc.longitude between 92 and 102
        and (
          upper(coalesce(loc.coordinate_source,'')) ~ '^(GOOGLE_|DATA_ENTRY_MANUAL_|MANAGEMENT_POSTAL_VALIDATED_)'
          or upper(coalesce(loc.coordinate_source,'')) in ('MANUAL_PIN','PASTED_TOWNSHIP_VALIDATED_COORDINATE')
          or (
            upper(coalesce(loc.coordinate_source,'')) ~ '^MAPBOX_(?:POSTAL_VALIDATED|TOWNSHIP_EXACT_VALIDATED)_(?:ADDRESS_EXACT|POI_EXACT)$'
            and loc.match_level in ('ADDRESS_EXACT','POI_EXACT')
          )
          or (
            upper(coalesce(loc.coordinate_source,'')) = 'POSTAL_WARD_DEFAULT_V136'
            and loc.match_level = 'POSTAL_DEFAULT'
          )
          or (
            upper(coalesce(loc.coordinate_source,'')) = 'TOWNSHIP_DEFAULT_V136'
            and loc.match_level = 'TOWNSHIP_DEFAULT'
          )
        )
        and loc.coordinate_source<>'QUARANTINED_BULK_COORDINATE_V30'
        and not (round(loc.latitude::numeric,5)=16.80000 and round(loc.longitude::numeric,5)=96.15000)
        and (
          upper(loc.coordinate_source) = 'MANUAL_PIN'
          or loc.match_level in ('ADDRESS_EXACT','POI_EXACT','POSTAL_DEFAULT','TOWNSHIP_DEFAULT')
          or (
            loc.match_level='MANUAL'
            and loc.coordinate_source in (
              'DATA_ENTRY_MANUAL_PIN_V30','DATA_ENTRY_MANUAL_COORDINATE',
              'PASTED_TOWNSHIP_VALIDATED_COORDINATE','MANAGEMENT_POSTAL_VALIDATED_ADDRESS'
            )
          )
        )
      ),false) as route_ready,
      public.be_delivery_schedule_allows_wayplan_v71(d.delivery_way_id) as wayplan_eligible
    from public.be_data_entry_parcel_details d
    join public.be_warehouse_receipts_v36 r
      on r.pickup_id=d.pickup_id and r.parcel_sequence=d.parcel_sequence
    left join public.be_delivery_location_registry loc
      on loc.delivery_way_id=d.delivery_way_id
    where (replace(public.be_current_role(),'-','_') not in ('branch_manager','branch_office_manager') or public.be_branch_parcel_at_v1(d.delivery_way_id,public.be_branch_scope_v1(null))) and d.delivery_region=v_region
      and upper(coalesce(r.warehouse_status,''))='WAREHOUSE_READY'
      and upper(coalesce(d.financial_validation_status,'')) in ('VALID','OK')
      and upper(coalesce(d.parcel_status,'')) not in ('DELIVERED','RTO','CANCELLED','CLOSED','SETTLED','DUPLICATE_ARCHIVED')
      and (not exists (
        select 1 from public.be_wayplan_membership_v40 m
        where m.delivery_way_id=d.delivery_way_id
          and m.membership_status in ('PLANNED','READY_FOR_DISPATCH','DISPATCHED')
      ) or not public.be_delivery_schedule_allows_wayplan_v71(d.delivery_way_id))
  ),
  limited as (
    select * from base
    order by created_at desc, delivery_way_id
    limit greatest(coalesce(p_limit,10000),1)
  )
  select
    coalesce(jsonb_agg(jsonb_build_object(
      'delivery_way_id',delivery_way_id,
      'waybill_no',waybill_no,
      'pickup_id',pickup_id,
      'pickup_way_id',pickup_id,
      'merchant_name',merchant_name,
      'merchant_code',merchant_code,
      'recipient_name',recipient_name,
      'recipient_phone',recipient_phone,
      'township',township,
      'address',address,
      'cod_amount',cod_amount,
      'delivery_fee',delivery_fee,
      'parcel_weight_kg',parcel_weight_kg,
      'dispatch_status',dispatch_status,
      'warehouse_status',warehouse_status,
      'wayplan_status',wayplan_status,
      'created_at',created_at,
      'delivery_region',delivery_region,
      'delivery_route_mode',delivery_route_mode,
      'location_required',location_required,
      'service_provider_code',service_provider_code,
      'latitude',case when route_ready then latitude end,
      'longitude',case when route_ready then longitude end,
      'wayplan_eligible',wayplan_eligible,
      'route_ready',route_ready,
      'route_block_reason',case
        when route_ready then null
        when delivery_route_mode is distinct from 'DOORSTEP_MAP' or not coalesce(location_required,false)
          then 'ROAD_PIN_NOT_REQUIRED'
        else 'LOCATION_PENDING'
      end,
      'location_review_status',location_review_status,
      'location_match_level',location_match_level,
      'location_coordinate_source',location_coordinate_source
    ) order by created_at desc, delivery_way_id),'[]'::jsonb),
    count(*)::integer,
    count(*) filter (where route_ready)::integer,
    count(*) filter (where not route_ready and delivery_route_mode='DOORSTEP_MAP' and location_required)::integer
  into v_rows,v_total,v_route_ready,v_location_pending
  from limited;

  return jsonb_build_object(
    'ok',true,
    'region_code',v_region,
    'queue',v_rows,
    'count',v_total,
    'route_ready_count',v_route_ready,
    'location_pending_count',v_location_pending,
    'build','WAYPLAN_VISIBLE_QUEUE_V136_GENERIC_DEFAULTS_20260924'
  );
end
$function$;

create or replace function public.be_cs_confirm_rto_v1(
  p_way_id text, p_confirmed_with text, p_confirmation_note text
)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public, pg_temp
as $function$
declare
  v_role text := lower(regexp_replace(btrim(coalesce(public.be_current_user_role(),public.be_current_role(),'')), '[ _-]+','_','g'));
  v_way text := upper(btrim(coalesce(p_way_id,'')));
  v_with text := upper(btrim(coalesce(p_confirmed_with,'')));
  v_note text := btrim(coalesce(p_confirmation_note,''));
  v_parcel public.be_data_entry_parcel_details%rowtype;
  v_attempt public.be_delivery_attempt_state_v39%rowtype;
  v_receipt public.be_warehouse_receipts_v36%rowtype;
  v_branch text;
  v_dispatch_at timestamptz;
  v_custody_at timestamptz;
  v_warehouse text;
begin
  if auth.uid() is null or v_role not in ('customer_service','cs','support','super_admin','superadmin',
    'operation_manager','operations_manager','admin','app_owner') then
    raise exception 'Customer Service RTO permission is required.' using errcode='42501';
  end if;
  if v_with not in ('CUSTOMER','MERCHANT') or length(v_note) not between 12 and 1000 then
    raise exception 'Choose Customer or Merchant and record the confirmation (12 to 1,000 characters).';
  end if;

  select * into v_parcel from public.be_data_entry_parcel_details
  where delivery_way_id=v_way and saved_at is not null and coalesce(parcel_status,'')<>'duplicate_archived'
  for update;
  if not found then raise exception 'Open the registered parcel by its canonical Way ID.'; end if;
  v_branch := public.be_cs_resolve_parcel_branch(to_jsonb(v_parcel));
  if v_role not in ('super_admin','superadmin','operation_manager','operations_manager','admin','app_owner')
     and not (coalesce(public.be_employee_can_access_territory(null,v_branch,v_parcel.township,'update'),false)
           or coalesce(public.be_customer_service_can_manage_pickup_request(v_branch,v_parcel.township,'update'),false)) then
    raise exception 'Your account cannot confirm an RTO for this parcel territory.' using errcode='42501';
  end if;
  if exists (select 1 from private.be_cs_confirmed_rto_v1 where delivery_way_id=v_way) then
    return jsonb_build_object('ok',true,'already_confirmed',true);
  end if;

  select * into v_attempt from public.be_delivery_attempt_state_v39 where delivery_way_id=v_way for update;
  if upper(coalesce(v_attempt.last_status,'')) in ('DELIVERED','RTO','RETURN_TO_SENDER')
     or upper(coalesce(v_parcel.parcel_status,'')) in
        ('DELIVERED','COMPLETED','RTO','RETURNED','RETURN_TO_SENDER','RETURNED_TO_SENDER','CLOSED','CANCELLED','CANCELED','SETTLED')
     or exists (select 1 from public.be_wayplan_dispatch_stops s where s.delivery_way_id=v_way and
        (s.delivered_at is not null or upper(s.stop_status) in ('DELIVERED','RTO','RETURN_TO_SENDER')
         or upper(s.rider_status) in ('DELIVERED','RTO','RETURN_TO_SENDER') or coalesce(s.cod_collected,0)>0))
     or exists (select 1 from public.be_waybill_ledger l where l.delivery_way_id=v_way and
        (l.delivered_at is not null or l.cod_settled_at is not null or coalesce(l.cod_collected,0)>0
         or upper(l.dispatch_status) in ('DELIVERED','COMPLETED','RTO','CANCELLED','RETURNED_TO_SENDER')))
     or exists (select 1 from public.be_finance_cod_settlements_v48 f where f.delivery_way_id=v_way and
        (f.settled_at is not null or f.remitted_at is not null or coalesce(f.reported_collected,0)>0
         or coalesce(f.rider_remittance,0)>0 or coalesce(f.settled_amount,0)>0)) then
    raise exception 'This parcel is closed or has recorded COD activity. Review its current status with Operations or Finance.';
  end if;

  if exists (select 1 from public.be_branch_parcel_transfer_items_v1 where delivery_way_id=v_way and received_at is null)
     or exists (select 1 from public.be_merchant_return_handover_v1 where delivery_way_id=v_way) then
    raise exception 'Review the open parcel transfer or merchant handover with Warehouse before confirming RTO.';
  end if;

  select * into v_receipt from public.be_warehouse_receipts_v36
    where pickup_id=v_parcel.pickup_id and parcel_sequence=v_parcel.parcel_sequence
      and delivery_way_id=v_way for update;
  select max(stamp) into v_dispatch_at from (
    select scanned_at as stamp from public.be_dispatch_scans_v39
      where delivery_way_id=v_way and scan_status='SCANNED'
    union all
    select physically_handed_over_at from public.be_provider_transfer_custody_v1 where delivery_way_id=v_way
    union all
    select greatest(s.loaded_to_vehicle_at,s.handed_over_to_rider_at)
      from public.be_wayplan_dispatch_stops s where s.delivery_way_id=v_way
  ) x;

  select h.scanned_at,h.warehouse_code into v_custody_at,v_warehouse from (
    select s.scanned_at,s.warehouse_code from public.be_warehouse_return_scans_v39 s where s.delivery_way_id=v_way
    union all
    select e.created_at,e.warehouse_code from public.be_warehouse_receipt_events_v36 e
      where e.delivery_way_id=v_way and e.action='RESCHEDULE_RETURN_SCAN'
  ) h where nullif(btrim(h.warehouse_code),'') is not null
    and h.scanned_at>coalesce(v_dispatch_at,'-infinity'::timestamptz)
    and h.scanned_at>=coalesce(v_attempt.last_failure_at,'-infinity'::timestamptz)
  order by h.scanned_at desc limit 1;

  if v_custody_at is null and v_dispatch_at is null
     and upper(coalesce(v_parcel.parcel_status,'')) not in ('OUT_FOR_DELIVERY','DISPATCHED','ATTEMPTED_FAILED','FAILED_DELIVERY')
     and not exists (select 1 from public.be_wayplan_membership_v40 where delivery_way_id=v_way and membership_status='DISPATCHED')
     and v_receipt.warehouse_status in ('RECEIVED','WAREHOUSE_READY')
     and not coalesce(v_receipt.receiving_scan_skipped,false) then
    v_custody_at := v_receipt.scanned_at;
    v_warehouse := v_receipt.warehouse_code;
  end if;
  if v_custody_at is null or nullif(btrim(v_warehouse),'') is null then
    if v_dispatch_at is not null and v_receipt.warehouse_status in ('RECEIVED','WAREHOUSE_READY') then
      update public.be_delivery_reschedules_v71
      set metadata=coalesce(metadata,'{}'::jsonb)||jsonb_build_object(
        'cs_rto_pending',jsonb_build_object('confirmed_with',v_with,'note',v_note,'actor_id',auth.uid(),'at',now())
      ),updated_at=now()
      where delivery_way_id=v_way and status='ACTIVE' and reason_code='CUSTOMER_REQUESTED_RESCHEDULE';
      if found then
        return jsonb_build_object('ok',true,'status','AWAITING_WAREHOUSE_RETURN','warehouse_code',v_receipt.warehouse_code);
      end if;
    end if;
    raise exception 'Warehouse must record physical custody first. For a dispatched parcel, complete its Warehouse Return Scan.';
  end if;

  insert into private.be_cs_confirmed_rto_v1(delivery_way_id,confirmed_by,confirmed_with,confirmation_note,warehouse_code,warehouse_received_at)
    values(v_way,auth.uid(),v_with,v_note,upper(btrim(v_warehouse)),v_custody_at);
  insert into public.be_delivery_attempt_state_v39(delivery_way_id,pickup_id,consecutive_failures,last_status,rto_at,updated_at)
    values(v_way,v_parcel.pickup_id,0,'RTO',now(),now())
    on conflict(delivery_way_id) do update set last_status='RTO',rto_at=now(),updated_at=now();
  update public.be_data_entry_parcel_details set parcel_status='RTO',updated_at=now()
    where id=v_parcel.id;
  update public.be_delivery_reschedules_v71 set status='CANCELLED',updated_at=now()
    where delivery_way_id=v_way and status='ACTIVE';
  update public.be_wayplan_membership_v40 set membership_status='RTO',updated_at=now()
    where delivery_way_id=v_way and membership_status in ('PLANNED','READY_FOR_DISPATCH','DISPATCHED');
  update public.be_waybill_ledger set dispatch_status='RTO',rider_status='RTO',updated_at=now()
    where delivery_way_id=v_way;
  insert into public.be_audit_log(action,table_name,record_id,old_values,new_values,performed_by,performed_at)
    values('UPDATE','be_data_entry_parcel_details',v_way,
      jsonb_build_object('parcel_status',v_parcel.parcel_status),
      jsonb_build_object('parcel_status','RTO','confirmed_with',v_with,'confirmation',v_note,
                         'warehouse_code',v_warehouse,'warehouse_received_at',v_custody_at),
      auth.uid(),now());
  return jsonb_build_object('ok',true,'status','RTO');
end;
$function$;
