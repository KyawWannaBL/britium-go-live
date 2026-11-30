-- Record custody when a later failed route reuses an earlier return attempt number.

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
  v_repeated_failure_at timestamptz;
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

    -- A new failed delivery can reuse an attempt number after a reschedule.
    -- Match the newer failure to the latest completed route and reversed scan.
    select a.last_failure_at into v_repeated_failure_at
    from public.be_delivery_attempt_state_v39 a
    join public.be_delivery_attempt_events_v39 e on e.delivery_way_id=a.delivery_way_id
      and e.attempt_number=a.consecutive_failures and e.result_status='ATTEMPTED_FAILED'
      and e.created_at=a.last_failure_at
    join public.be_dispatch_scans_v39 ds on ds.delivery_way_id=a.delivery_way_id
      and ds.scan_status='REVERSED' and ds.scanned_at=v_latest_dispatch_at
    join public.be_wayplan_membership_v40 m on m.delivery_way_id=a.delivery_way_id
      and m.wayplan_id=ds.wayplan_code and m.membership_status='COMPLETED'
    join public.be_wayplan_dispatch_stops s on s.wayplan_id=m.wayplan_id
      and s.delivery_way_id=m.delivery_way_id
    where a.delivery_way_id=v_internal and a.last_status='ATTEMPTED_FAILED'
      and a.last_failure_at>greatest(v_appointment.requested_at,ds.scanned_at)
      and s.stop_status='FAILED_DELIVERY' and s.rider_status='DELIVERY_FAILED'
      and s.loaded_to_vehicle_at=ds.scanned_at
      and s.rider_action_at between ds.scanned_at and a.last_failure_at
      and exists (
        select 1 from public.be_warehouse_return_scans_v39 h
        where h.delivery_way_id=v_internal and h.attempt_number=a.consecutive_failures
          and h.scanned_at<ds.scanned_at
      )
      and not exists (
        select 1 from public.be_wayplan_membership_v40 active
        where active.delivery_way_id=v_internal
          and active.membership_status in ('PLANNED','READY_FOR_DISPATCH','DISPATCHED')
      )
      and not exists (
        select 1 from public.be_provider_transfer_custody_v1
        where delivery_way_id=v_internal and physically_handed_over_at is not null
      )
      and not exists (
        select 1 from public.be_wayplan_dispatch_stops
        where delivery_way_id=v_internal and coalesce(cod_collected,0)>0
      );

    if v_repeated_failure_at is not null then
      p_warehouse_code := coalesce(nullif(btrim(p_warehouse_code),''),'YGN-MAIN');
      if not exists (
        select 1 from public.be_warehouse_receipts_v36 r
        where r.delivery_way_id=v_internal and r.pickup_id=v_parcel.pickup_id
          and r.parcel_sequence=v_parcel.parcel_sequence
          and r.warehouse_status in ('RECEIVED','WAREHOUSE_READY')
          and upper(btrim(r.warehouse_code))=upper(p_warehouse_code)
      ) then
        raise exception 'Open the verified Warehouse receipt before returning Way %.',v_input;
      end if;
    end if;

    select max(h.scanned_at) into v_scan_at
    from private.be_physical_warehouse_returns_v1 h
    where h.delivery_way_id=v_internal and h.scanned_at >= v_appointment.requested_at
      and h.scanned_at > coalesce(greatest(v_latest_dispatch_at,v_repeated_failure_at),'-infinity'::timestamptz);

    if v_scan_at is not null then
      return jsonb_build_object('ok',true,'duplicate_return_scan',true,
        'scheduled_return',true,'requested_delivery_date',v_appointment.requested_delivery_date,
        'return_scan_at',v_scan_at);
    end if;

    if v_repeated_failure_at is not null or (exists (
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
          and (v_repeated_failure_at is null and not coalesce(v_appointment.metadata ? 'cs_rto_pending',false)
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
