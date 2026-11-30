-- Record customer or merchant approval to resume delivery after a scheduled Warehouse return.
create or replace function public.be_cs_confirm_redelivery_v1(
  p_way_id text, p_confirmed_with text, p_confirmation_note text, p_delivery_date date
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
  v_appointment public.be_delivery_reschedules_v71%rowtype;
  v_branch text;
begin
  if auth.uid() is null or v_role not in ('customer_service','cs','support','super_admin','superadmin',
    'operation_manager','operations_manager','admin','app_owner') then
    raise exception 'Customer Service delivery confirmation permission is required.' using errcode='42501';
  end if;
  if v_with not in ('CUSTOMER','MERCHANT') or length(v_note) not between 12 and 1000 then
    raise exception 'Choose Customer or Merchant and record the redelivery confirmation (12 to 1,000 characters).';
  end if;

  select * into v_parcel from public.be_data_entry_parcel_details
  where delivery_way_id=v_way and saved_at is not null and coalesce(parcel_status,'')<>'duplicate_archived'
  for update;
  if not found then raise exception 'Open the registered parcel by its canonical Way ID.'; end if;
  v_branch := public.be_cs_resolve_parcel_branch(to_jsonb(v_parcel));
  if v_role not in ('super_admin','superadmin','operation_manager','operations_manager','admin','app_owner')
     and not (coalesce(public.be_employee_can_access_territory(null,v_branch,v_parcel.township,'update'),false)
           or coalesce(public.be_customer_service_can_manage_pickup_request(v_branch,v_parcel.township,'update'),false)) then
    raise exception 'Your account cannot confirm redelivery for this parcel territory.' using errcode='42501';
  end if;
  select * into v_appointment from public.be_delivery_reschedules_v71
  where delivery_way_id=v_way and status='ACTIVE'
    and reason_code='CUSTOMER_REQUESTED_RESCHEDULE' for update;
  if not found then raise exception 'This parcel has no active customer delivery appointment.'; end if;
  if p_delivery_date is null or p_delivery_date<(now() at time zone 'Asia/Yangon')::date then
    raise exception 'Choose today or a future delivery date in Myanmar.';
  end if;
  if exists (select 1 from private.be_cs_confirmed_rto_v1 where delivery_way_id=v_way)
     or exists (select 1 from public.be_provider_transfer_custody_v1
       where delivery_way_id=v_way and physically_handed_over_at is not null) then
    raise exception 'Review the finalized RTO or provider custody with Operations.';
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

  update public.be_delivery_reschedules_v71
  set requested_delivery_date=p_delivery_date,updated_at=now(),
      metadata=(coalesce(metadata,'{}'::jsonb)-'cs_rto_pending')||jsonb_build_object(
        'cs_redelivery_confirmed',jsonb_build_object(
          'confirmed_with',v_with,'note',v_note,'actor_id',auth.uid(),'at',now()
        )
      )
  where delivery_way_id=v_way;

  insert into public.be_audit_log(action,table_name,record_id,old_values,new_values,performed_by,performed_at)
  values ('CS_CONFIRM_REDELIVERY','be_delivery_reschedules_v71',v_way,to_jsonb(v_appointment),
    jsonb_build_object('requested_delivery_date',p_delivery_date,'confirmed_with',v_with,'note',v_note),
    auth.uid(),now());

  return jsonb_build_object('ok',true,'requested_delivery_date',p_delivery_date);
end;
$function$;

revoke all on function public.be_cs_confirm_redelivery_v1(text,text,text,date) from public,anon;
grant execute on function public.be_cs_confirm_redelivery_v1(text,text,text,date) to authenticated;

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
  v_stale_wayplan text;
  v_requires_same_warehouse boolean;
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

    select m.wayplan_id into v_stale_wayplan from public.be_wayplan_membership_v40 m
        join public.be_wayplan_dispatch_stops s using (wayplan_id,delivery_way_id)
        join public.be_dispatch_scans_v39 ds
          on ds.delivery_way_id=m.delivery_way_id and ds.wayplan_code=m.wayplan_id
        where m.delivery_way_id=v_internal and m.membership_status='READY_FOR_DISPATCH'
          and s.stop_status='READY_FOR_DISPATCH' and s.rider_status='PENDING'
          and s.loaded_to_vehicle_at is not null and s.handed_over_to_rider_at is null
          and ds.scan_status='SCANNED' and ds.scanned_at=v_latest_dispatch_at
        and (v_appointment.metadata ? 'cs_rto_pending' or v_appointment.metadata ? 'cs_redelivery_confirmed')
      and exists (
        select 1 from public.be_wayplan_membership_v40 old
        join public.be_wayplan_dispatch_stops s using (wayplan_id,delivery_way_id)
        where old.delivery_way_id=v_internal and old.membership_status='ON_HOLD'
          and s.stop_status='RETURN_TO_WAREHOUSE' and s.rider_status='DELIVERY_RESCHEDULED'
      )
      and (select count(*) from public.be_wayplan_membership_v40 m
        where m.delivery_way_id=v_internal and m.membership_status in ('PLANNED','READY_FOR_DISPATCH','DISPATCHED'))=1
      and not exists (select 1 from public.be_provider_transfer_custody_v1
        where delivery_way_id=v_internal and physically_handed_over_at is not null)
      and not exists (select 1 from public.be_wayplan_dispatch_stops
        where delivery_way_id=v_internal and coalesce(cod_collected,0)>0)
      and not exists (select 1 from public.be_waybill_ledger l
        where l.delivery_way_id=v_internal and
          (l.delivered_at is not null or l.cod_settled_at is not null or coalesce(l.cod_collected,0)>0))
      and not exists (select 1 from public.be_finance_cod_settlements_v48 f
        where f.delivery_way_id=v_internal and (f.settled_at is not null or f.remitted_at is not null
          or greatest(f.reported_collected,f.rider_remittance,f.settled_amount)>0));

    v_requires_same_warehouse := v_stale_wayplan is not null
      or coalesce(v_appointment.metadata ? 'cs_rto_pending',false)
      or v_repeated_failure_at is not null;
    p_warehouse_code := coalesce(nullif(btrim(p_warehouse_code),''),'YGN-MAIN');

    if v_scan_at is not null and not (v_stale_wayplan is not null
       and v_appointment.metadata ? 'cs_redelivery_confirmed'
       and not (v_appointment.metadata ? 'cs_rto_pending')) then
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
    )) or v_stale_wayplan is not null then
      if v_scan_at is null then
        v_scan_at := clock_timestamp();
        v_actor := public.be_warehouse_actor_email();

        with receipt as (
          update public.be_warehouse_receipts_v36
          set receipt_method='RETURN_SCAN', warehouse_code=p_warehouse_code,
              warehouse_entered_at=v_scan_at, updated_at=v_scan_at
          where pickup_id=v_parcel.pickup_id and parcel_sequence=v_parcel.parcel_sequence
            and delivery_way_id=v_internal and warehouse_status in ('RECEIVED','WAREHOUSE_READY')
            and (not v_requires_same_warehouse or upper(btrim(warehouse_code))=upper(p_warehouse_code))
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
      elsif not exists (
        select 1 from public.be_warehouse_receipt_events_v36
        where delivery_way_id=v_internal and action='RESCHEDULE_RETURN_SCAN'
          and created_at=v_scan_at and upper(btrim(warehouse_code))=upper(p_warehouse_code)
      ) then
        raise exception 'Use the warehouse that recorded the physical Return Scan.';
      end if;

      if v_stale_wayplan is not null and v_appointment.metadata ? 'cs_redelivery_confirmed'
         and not (v_appointment.metadata ? 'cs_rto_pending') then
        update public.be_wayplan_membership_v40
        set membership_status='ON_HOLD',updated_at=now()
        where delivery_way_id=v_internal and wayplan_id=v_stale_wayplan
          and membership_status='READY_FOR_DISPATCH';
        if not found then raise exception 'Dispatch assignment changed. Refresh and review the parcel.'; end if;

        update public.be_wayplan_dispatch_stops
        set stop_status='RETURN_TO_WAREHOUSE',rider_status='DELIVERY_RESCHEDULED',
            warehouse_status='RETURN_SCANNED',updated_at=now()
        where delivery_way_id=v_internal and wayplan_id=v_stale_wayplan
          and stop_status='READY_FOR_DISPATCH' and rider_status='PENDING'
          and handed_over_to_rider_at is null and coalesce(cod_collected,0)=0;
        if not found then raise exception 'Dispatch stop changed. Refresh and review the parcel.'; end if;

        update public.be_dispatch_scans_v39
        set scan_status='REVERSED',updated_at=now()
        where delivery_way_id=v_internal and wayplan_code=v_stale_wayplan
          and scan_status='SCANNED' and scanned_at=v_latest_dispatch_at;
        if not found then raise exception 'Dispatch scan changed. Refresh and review the parcel.'; end if;

        update public.be_data_entry_parcel_details
        set parcel_status='registered',warehouse_status='WAREHOUSE_READY',
            way_management_status='READY_FOR_WAYPLAN',updated_at=now()
        where id=v_parcel.id;

        update public.be_waybill_ledger
        set dispatch_status='READY_FOR_DISPATCH',wayplan_status='READY_FOR_WAYPLAN',
            rider_status='DELIVERY_RESCHEDULED',warehouse_status='WAREHOUSE_READY',wayplan_id=null,updated_at=now()
        where delivery_way_id=v_internal and wayplan_id=v_stale_wayplan
          and delivered_at is null and cod_settled_at is null and coalesce(cod_collected,0)=0;

        insert into public.be_audit_log(action,table_name,record_id,old_values,new_values,performed_by,performed_at)
        values ('WAREHOUSE_RECONCILE_REDELIVERY','be_wayplan_membership_v40',v_internal,
          jsonb_build_object('wayplan_id',v_stale_wayplan,'membership_status','READY_FOR_DISPATCH'),
          jsonb_build_object('membership_status','ON_HOLD','return_scan_at',v_scan_at),auth.uid(),now());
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
        or (r.metadata ? 'cs_redelivery_confirmed' and exists (
          select 1 from public.be_wayplan_membership_v40 m
          join public.be_wayplan_dispatch_stops s using(wayplan_id,delivery_way_id)
          where m.delivery_way_id=r.delivery_way_id and m.membership_status='READY_FOR_DISPATCH'
            and s.stop_status='READY_FOR_DISPATCH' and s.rider_status='PENDING'
            and s.loaded_to_vehicle_at <= (r.metadata->'cs_redelivery_confirmed'->>'at')::timestamptz
        ))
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
