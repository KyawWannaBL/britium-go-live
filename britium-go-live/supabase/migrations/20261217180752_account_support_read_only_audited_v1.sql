-- Support access uses the administrator's own identity; no impersonation or transaction mutations.
create or replace function private.be_account_support_view_impl_v1(p_action text,p_kind text,p_target text,p_reason text)
returns jsonb language plpgsql security definer set search_path='' as $function$
declare
  v_actor uuid:=auth.uid(); v_actor_email text;
  v_identity jsonb; v_snapshot jsonb; v_finance jsonb; v_dashboard jsonb; v_pending jsonb;
  v_code text; v_uid text; v_email text; v_role text;
  v_worker public.be_mobile_workforce_accounts%rowtype;
  v_jobs jsonb:='[]'; v_supplement jsonb:='[]'; v_base jsonb; v_count integer; v_started timestamptz;
  v_result jsonb; v_reason text:=btrim(coalesce(p_reason,''));
begin
  if v_actor is null or not exists (
    select 1 from public.be_user_account_registry r join auth.users u on u.id=r.auth_user_id
      where r.auth_user_id=v_actor and lower(replace(r.role,'_',''))='superadmin'
      and r.active is true and r.is_active is true and lower(r.status) in ('active','enabled')
      and u.email_confirmed_at is not null and u.deleted_at is null and (u.banned_until is null or u.banned_until<now())
  ) then raise exception 'Active Super Admin access required' using errcode='42501'; end if;
  select email into v_actor_email from auth.users where id=v_actor;
  if p_action='list' then
    if p_kind='merchant' then
      return coalesce((select jsonb_agg(jsonb_build_object('target',m.merchant_code,'label',private.be_merchant_display_label(m.merchant_name,n.serial),'code',m.merchant_code) order by m.merchant_name)
        from public.be_master_merchants m join private.be_merchant_account_numbers n using(merchant_code)
        where lower(m.status)='active' and m.merchant_code not in ('BBB','BLK','GEN')),'[]'::jsonb);
    elsif p_kind='rider' then
      return coalesce((select jsonb_agg(jsonb_build_object('target',q.auth_user_id,'label',q.label,'code',q.code) order by q.label)
       from (select distinct on(w.auth_user_id) w.auth_user_id,coalesce(nullif(btrim(w.display_name),''),nullif(btrim(w.name),''),w.worker_code) label,
        upper(coalesce(nullif(btrim(w.worker_code),''),nullif(btrim(w.workforce_code),''),nullif(btrim(w.account_code),''),nullif(btrim(w.rider_code),''),nullif(btrim(w.driver_code),''),nullif(btrim(w.helper_code),''))) code
        from public.be_mobile_workforce_accounts w join auth.users u on u.id=w.auth_user_id
        where coalesce(w.active,true) and coalesce(w.is_active,true) and u.deleted_at is null
        order by w.auth_user_id,w.updated_at desc nulls last)q where q.code is not null),'[]'::jsonb);
    else raise exception 'Unknown support account type' using errcode='22023'; end if;
  end if;
  if p_action is distinct from 'inspect' or length(v_reason) not between 8 and 500 then
    raise exception 'A support reason of 8–500 characters is required' using errcode='22023';
  end if;
  if p_kind='merchant' then
    v_code:=upper(btrim(coalesce(p_target,'')));
    if v_code !~ '^[A-Z][A-Z0-9]{1,2}$' or v_code in ('BBB','BLK','GEN') then raise exception 'Choose an individual merchant' using errcode='22023'; end if;
    select jsonb_build_object('merchant_code',m.merchant_code,'merchant_name',m.merchant_name,'account_name',private.be_merchant_display_label(m.merchant_name,n.serial)) into v_identity
      from public.be_master_merchants m join private.be_merchant_account_numbers n using(merchant_code) where m.merchant_code=v_code and lower(m.status)='active';
    if v_identity is null then raise exception 'Merchant is unavailable' using errcode='22023'; end if;
    v_finance := private.be_merchant_payment_history_v200(v_code);
    v_snapshot := v_identity || jsonb_build_object(
      'pickups', coalesce((select jsonb_agg(to_jsonb(s) order by s.created_at desc) from (
        select p.pickup_id,p.pickup_date,p.pickup_time,p.parcel_count,p.pickup_address,
          coalesce(nullif(p.pickup_status,''),p.status) as status,p.created_at
        from public.be_portal_pickup_requests p where upper(p.merchant_code) = v_code
        order by p.created_at desc nulls last,p.pickup_id limit 100
      ) s),'[]'::jsonb),
      'shipments', coalesce((select jsonb_agg(to_jsonb(s) order by s.created_at desc) from (
        select w.delivery_way_id,w.waybill_no,w.pickup_id,w.recipient_name,w.township,w.cod_amount,w.status,
          w.dispatch_status,w.warehouse_status,w.rider_status,w.delivered_at,w.last_return_scanned_at,
          w.provider,w.provider_outcome,w.waybill_published,w.created_at,w.updated_at
        from private.be_merchant_shipments_v2 w where w.merchant_code = v_code
        order by w.created_at desc nulls last,w.delivery_way_id limit 150
      ) s),'[]'::jsonb),
      'tickets', coalesce((select jsonb_agg(to_jsonb(s) order by s.created_at desc) from (
        select ticket_id,subject,description,status,created_at
        from public.be_merchant_support_tickets where upper(merchant_code) = v_code
        order by created_at desc limit 100
      ) s),'[]'::jsonb),
      'wallet',v_finance->'wallet',
      'settlements',coalesce((select jsonb_agg(jsonb_build_object(
        'id',b->'id','batch_number',b->'batch_number','status',b->'status','batch_net_payable',b->'batch_net_payable',
        'paid_amount',b->'paid_amount','outstanding_amount',b->'outstanding_amount') order by ord)
        from jsonb_array_elements(v_finance->'batches') with ordinality b(b,ord)
        where upper(b->>'status') in ('APPROVED','PARTIALLY_PAID','PAID','PAYMENT_PENDING')),'[]'::jsonb),
      'payments',coalesce((select jsonb_agg(jsonb_build_object(
        'id',p->'id','confirmed_at',coalesce(p->'confirmed_at',p->'created_at'),
        'payment_reference',coalesce(p->'payment_group_reference',p->'payment_reference'),
        'payment_method',p->'payment_method','amount',p->'amount') order by ord)
        from jsonb_array_elements(v_finance->'payments') with ordinality p(p,ord)
        where upper(p->>'status')='CONFIRMED'),'[]'::jsonb));
    with parcels as (
      select distinct on (w.delivery_way_id) w.delivery_way_id, coalesce(w.last_return_scanned_at is not null
        or array[upper(w.provider_outcome),upper(w.rider_status),upper(w.status)]
          && array['RTO','RETURNED','RETURNED_TO_SENDER','RETURN_TO_SENDER'],false) as returned,
        w.delivered_at, upper(coalesce(nullif(w.provider_outcome,''),nullif(w.rider_status,''),w.status,'')) as status,
        upper(coalesce(w.dispatch_status,'')) as dispatch_status
      from private.be_merchant_shipments_v2 w where w.merchant_code=v_code
      order by w.delivery_way_id,w.updated_at desc nulls last,w.created_at desc nulls last
    )
    select jsonb_build_object('total',count(*),'delivered',count(*) filter(where not returned and (delivered_at is not null or status='DELIVERED')),
      'returned',count(*) filter(where returned),
      'in_transit',count(*) filter(where not returned and delivered_at is null and status<>'DELIVERED'
        and (status in ('OUT_FOR_DELIVERY','IN_TRANSIT','DISPATCHED','HANDED_OVER')
          or dispatch_status in ('OUT_FOR_DELIVERY','IN_TRANSIT','DISPATCHED','HANDED_OVER'))),
      'needs_review',count(*) filter(where not returned and delivered_at is null
        and status in ('REVIEW_REQUIRED','ON_HOLD','ATTEMPTED_FAILED','DELIVERY_FAILED','FAILED_DELIVERY','EXCEPTION')),
      'delivered_today',count(*) filter(where not returned
        and (delivered_at at time zone 'Asia/Yangon')::date=(now() at time zone 'Asia/Yangon')::date),
      'pending_settlement',(select count(*) from private.be_merchant_unsettled_v1 where merchant_code=v_code))
    into v_dashboard from parcels;

    select coalesce(jsonb_agg(to_jsonb(q) order by q.created_at desc),'[]'::jsonb) into v_pending from (
        select delivery_way_id,recipient_name,township,settlement_state,parcel_net,batch_number,created_at
        from private.be_merchant_unsettled_v1 where merchant_code=v_code order by created_at desc nulls last,delivery_way_id limit 25
    )q;
    v_result:=v_snapshot||jsonb_build_object('dashboard',v_dashboard,'pending',v_pending);
  elsif p_kind='rider' then
    if coalesce(p_target,'') !~ '^[0-9a-fA-F-]{36}$' then raise exception 'Choose a mapped field account' using errcode='22023'; end if;
    select w.* into v_worker from public.be_mobile_workforce_accounts w join auth.users u on u.id=w.auth_user_id
      where w.auth_user_id=p_target::uuid and coalesce(w.active,true) and coalesce(w.is_active,true) and u.deleted_at is null
      order by w.updated_at desc nulls last limit 1;
    if not found then raise exception 'Field account is unavailable' using errcode='22023'; end if;
    v_uid:=v_worker.auth_user_id::text;
    select lower(email) into v_email from auth.users where id=v_worker.auth_user_id;
  v_code := UPPER(COALESCE(
    NULLIF(BTRIM(v_worker.worker_code), ''),
    NULLIF(BTRIM(v_worker.workforce_code), ''),
    NULLIF(BTRIM(v_worker.account_code), ''),
    NULLIF(BTRIM(v_worker.rider_code), ''),
    NULLIF(BTRIM(v_worker.driver_code), ''),
    NULLIF(BTRIM(v_worker.helper_code), '')
  ));

  IF v_code IS NULL THEN
    RAISE EXCEPTION
      'Field-team account has no canonical workforce code'
      USING errcode = '22023';
  END IF;

  v_role := CASE
    WHEN v_code LIKE 'DRV%' THEN 'driver'
    WHEN v_code LIKE 'HLP%' THEN 'helper'
    WHEN v_code LIKE 'RID%' THEN 'rider'
    WHEN UPPER(COALESCE(v_worker.role, '')) LIKE '%DRIVER%'
      THEN 'driver'
    WHEN UPPER(COALESCE(v_worker.role, '')) LIKE '%HELPER%'
      THEN 'helper'
    ELSE 'rider'
  END;


    v_identity:=jsonb_build_object('worker_code',v_code,'role',v_role,'display_name',coalesce(nullif(btrim(v_worker.display_name),''),nullif(btrim(v_worker.name),''),v_code),'branch_code',v_worker.branch_code);
  select coalesce(jsonb_agg(q.job order by q.sort_at desc nulls last),'[]'::jsonb) into v_jobs
  from (
    select to_jsonb(p)||jsonb_build_object(
      'mobile_role',v_role,
      'mobile_status',public.be_field_team_mobile_pickup_status(p.pickup_status,p.workflow_stage,p.rider_app_stage,p.warehouse_status,case v_role when 'driver' then p.driver_status when 'helper' then p.helper_status else p.rider_status end),
      'job_kind','PICKUP','is_delivery_job',false
    ) as job,p.updated_at as sort_at
    from public.be_portal_pickup_requests p
    where case v_role
      when 'driver' then coalesce(p.assigned_driver_id::text,'')=v_uid or upper(coalesce(p.assigned_driver_code,''))=v_code or lower(coalesce(p.assigned_driver_email,''))=v_email
      when 'helper' then coalesce(p.assigned_helper_id::text,'')=v_uid or upper(coalesce(p.assigned_helper_code,''))=v_code or lower(coalesce(p.assigned_helper_email,''))=v_email
      else coalesce(p.assigned_rider_id::text,'')=v_uid or upper(coalesce(p.assigned_rider_code,''))=v_code or lower(coalesce(p.assigned_rider_email,''))=v_email end

    union all

    select jsonb_strip_nulls(jsonb_build_object(
      'id',s.id,'pickup_id',s.delivery_way_id,'canonical_pickup_id',s.delivery_way_id,
      'parent_pickup_id',coalesce(d.pickup_id,s.pickup_id,m.pickup_id),'pickup_way_id',s.delivery_way_id,
      'delivery_way_id',s.delivery_way_id,'wayplan_id',s.wayplan_id,'waybill_no',coalesce(s.waybill_no,wl.waybill_no),
      'invoice_no',coalesce(s.invoice_no,wl.invoice_no),'tracking_no',s.delivery_way_id,
      'recipient_name',coalesce(d.recipient_name,s.recipient_name,wl.recipient_name),
      'recipient_phone',coalesce(d.contact_no_1,s.recipient_phone,wl.recipient_phone),
      'township',coalesce(d.township,s.township,wl.township),
      'delivery_address',coalesce(d.recipient_address,s.address,wl.recipient_address),'address',coalesce(d.recipient_address,s.address,wl.recipient_address),
      'item_price',d.item_price,'delivery_charges',d.delivery_charges,'delivery_fee',coalesce(d.delivery_fee,s.delivery_fee,wl.delivery_fee),
      'rider_cod_amount',coalesce(d.actual_collect,d.cod_amount,s.cod_amount,wl.cod_amount,0),'cod_amount',coalesce(d.actual_collect,d.cod_amount,s.cod_amount,wl.cod_amount,0),'actual_collect',coalesce(d.actual_collect,d.cod_amount,s.cod_amount,wl.cod_amount,0),
      'expected_parcels',1,'delivery_line_count',1,'status',st.mobile_status,'pickup_status',st.mobile_status,'workflow_stage',st.mobile_status,
      'rider_app_stage',st.mobile_status,'rider_status',st.mobile_status,'delivery_status',st.mobile_status,'dispatch_status',st.mobile_status,'mobile_status',st.mobile_status,
      'warehouse_status','WAREHOUSE_ACCEPTED','wayplan_status',coalesce(w.wayplan_status,m.membership_status),
      'finance_status',coalesce(d.finance_status,s.finance_status,wl.finance_status),
      'rider_proof_url',coalesce(s.rider_proof_url,s.proof_url,wl.rider_proof_url),'proof_url',coalesce(s.rider_proof_url,s.proof_url,wl.rider_proof_url),
      'delivered_at',coalesce(s.delivered_at,wl.delivered_at),'failed_reason',coalesce(s.failed_reason,wl.failed_reason),
      'assigned_rider_code',coalesce(m.rider_code,w.rider_code,s.rider_code),'assigned_driver_code',coalesce(m.driver_code,w.driver_code),'assigned_helper_code',coalesce(m.helper_code,w.helper_code),
      'mobile_role',v_role,'job_kind','DELIVERY','is_delivery_job',true,'dispatch_scan_ready',ds.has_scan,
      'source','be_wayplan_dispatch_stops/RIDER_DELIVERY_MOBILE_V12_14','updated_at',s.updated_at
    )) as job,s.updated_at as sort_at
    from public.be_wayplan_dispatch_stops s
    join public.be_wayplan_dispatches w on w.wayplan_id=s.wayplan_id
    left join lateral(select mm.* from public.be_wayplan_membership_v40 mm where mm.wayplan_id=s.wayplan_id and mm.delivery_way_id=s.delivery_way_id order by mm.updated_at desc nulls last limit 1)m on true
    join lateral(select dd.* from public.be_data_entry_parcel_details dd where dd.delivery_way_id=s.delivery_way_id order by dd.updated_at desc nulls last,dd.saved_at desc nulls last limit 1)d on true
    left join lateral(select ll.* from public.be_waybill_ledger ll where ll.delivery_way_id=s.delivery_way_id or ll.tracking_no=s.delivery_way_id order by ll.updated_at desc nulls last limit 1)wl on true
    cross join lateral(select exists(select 1 from public.be_dispatch_scans_v39 x where x.delivery_way_id=s.delivery_way_id and x.scan_status='SCANNED' and (x.wayplan_code=s.wayplan_id or x.wayplan_code is null)) as has_scan)ds
    cross join lateral(select case
      when upper(coalesce(s.stop_status,s.rider_status,s.dispatch_status,'')) in ('DELIVERED','COMPLETED') then 'DELIVERED'
      when upper(coalesce(s.stop_status,s.rider_status,s.dispatch_status,'')) in ('FAILED_DELIVERY','DELIVERY_FAILED','ATTEMPTED_FAILED','RETURN_TO_WAREHOUSE','RTO') then 'DELIVERY_FAILED'
      when upper(coalesce(s.stop_status,s.rider_status,s.dispatch_status,''))='ARRIVED_AT_CUSTOMER' then 'ARRIVED_AT_CUSTOMER'
      when upper(coalesce(s.stop_status,s.rider_status,s.dispatch_status,'')) in ('OUT_FOR_DELIVERY','DELIVERY_STARTED') then 'OUT_FOR_DELIVERY'
      when upper(coalesce(s.stop_status,s.rider_status,s.dispatch_status,'')) in ('RIDER_ACCEPTED','DELIVERY_ACCEPTED','ACCEPTED_FOR_DELIVERY') then 'RIDER_ACCEPTED'
      when upper(coalesce(s.stop_status,s.rider_status,s.dispatch_status,'')) in ('DISPATCHED','READY_FOR_DELIVERY','ASSIGNED_FOR_DELIVERY','DELIVERY_ASSIGNED') then 'READY_FOR_DELIVERY'
      else upper(coalesce(nullif(s.stop_status,''),nullif(s.rider_status,''),nullif(s.dispatch_status,''),'READY_FOR_DELIVERY')) end as mobile_status)st
    where s.delivery_way_id~'^D[0-9]{4}-[A-Z0-9]+-[0-9]{3}$'
      and (upper(coalesce(w.wayplan_status,'')) in ('DISPATCHED','LOADED_TO_VEHICLE','HANDOVER_TO_RIDER','OUT_FOR_DELIVERY','COMPLETED') or upper(coalesce(m.membership_status,''))='DISPATCHED')
      and (ds.has_scan or st.mobile_status in ('DELIVERED','DELIVERY_FAILED'))
      and case v_role
        when 'rider' then upper(coalesce(m.rider_code,w.rider_code,s.rider_code,''))=v_code
        when 'driver' then upper(coalesce(m.driver_code,w.driver_code,''))=v_code
        when 'helper' then upper(coalesce(m.helper_code,w.helper_code,''))=v_code
        else false end
  )q;

    v_base:=jsonb_build_object('jobs',v_jobs);
  select coalesce(jsonb_agg(job order by sort_at desc nulls last),'[]'::jsonb)
  into v_supplement
  from (
    select
      jsonb_strip_nulls(
        jsonb_build_object(
          'id',s.id,
          'pickup_id',s.delivery_way_id,
          'pickup_way_id',s.delivery_way_id,
          'delivery_way_id',s.delivery_way_id,
          'canonical_internal_delivery_way_id',s.delivery_way_id,
          'operational_way_id',public.be_operational_way_id_v70(s.delivery_way_id),
          'display_way_id',public.be_operational_way_id_v70(s.delivery_way_id),
          'source_waybill_no',public.be_operational_way_id_v70(s.delivery_way_id),
          'wayplan_id',s.wayplan_id,
          'waybill_no',public.be_operational_way_id_v70(s.delivery_way_id),
          'tracking_no',s.delivery_way_id,
          'parent_pickup_id',coalesce(d.pickup_id,s.pickup_id,m.pickup_id),
          'recipient_name',coalesce(d.recipient_name,s.recipient_name),
          'recipient_phone',coalesce(d.contact_no_1,s.recipient_phone),
          'township',coalesce(d.township,s.township),
          'delivery_address',coalesce(d.recipient_address,s.address),
          'address',coalesce(d.recipient_address,s.address),
          'item_price',d.item_price,
          'delivery_fee',coalesce(d.delivery_fee,s.delivery_fee),
          'cod_amount',coalesce(d.actual_collect,d.cod_amount,s.cod_amount,0),
          'rider_cod_amount',coalesce(d.actual_collect,d.cod_amount,s.cod_amount,0),
          'actual_collect',coalesce(d.actual_collect,d.cod_amount,s.cod_amount,0),
          'expected_parcels',1,
          'delivery_line_count',1,
          'status',st.mobile_status,
          'workflow_stage',st.mobile_status,
          'rider_status',st.mobile_status,
          'delivery_status',st.mobile_status,
          'dispatch_status',st.mobile_status,
          'mobile_status',st.mobile_status,
          'wayplan_status',coalesce(w.wayplan_status,m.membership_status),
          'assigned_rider_code',coalesce(m.rider_code,w.rider_code,s.rider_code),
          'assigned_driver_code',coalesce(m.driver_code,w.driver_code),
          'assigned_helper_code',coalesce(m.helper_code,w.helper_code),
          'mobile_role',v_role,
          'job_kind','DELIVERY',
          'is_delivery_job',true,
          'dispatch_scan_ready',ds.has_scan,
          'source','be_wayplan_dispatch_stops/RIDER_DELIVERY_MOBILE_V77_OPERATIONAL_ID',
          'updated_at',s.updated_at
        )
      ) job,
      s.updated_at sort_at
    from public.be_wayplan_dispatch_stops s
    join public.be_wayplan_dispatches w on w.wayplan_id=s.wayplan_id
    left join lateral(
      select mm.*
      from public.be_wayplan_membership_v40 mm
      where mm.wayplan_id=s.wayplan_id and mm.delivery_way_id=s.delivery_way_id
      order by mm.updated_at desc nulls last
      limit 1
    ) m on true
    join lateral(
      select dd.*
      from public.be_data_entry_parcel_details dd
      where dd.delivery_way_id=s.delivery_way_id
      order by dd.updated_at desc nulls last,dd.saved_at desc nulls last
      limit 1
    ) d on true
    cross join lateral(
      select exists(
        select 1
        from public.be_dispatch_scans_v39 x
        where x.delivery_way_id=s.delivery_way_id
          and x.scan_status='SCANNED'
          and (x.wayplan_code=s.wayplan_id or x.wayplan_code is null)
      ) has_scan
    ) ds
    cross join lateral(
      select case
        when upper(coalesce(s.stop_status,s.rider_status,s.dispatch_status,'')) in ('DELIVERED','COMPLETED') then 'DELIVERED'
        when upper(coalesce(s.stop_status,s.rider_status,s.dispatch_status,'')) in ('FAILED_DELIVERY','DELIVERY_FAILED','ATTEMPTED_FAILED','RETURN_TO_WAREHOUSE','RTO') then 'DELIVERY_FAILED'
        when upper(coalesce(s.stop_status,s.rider_status,s.dispatch_status,''))='ARRIVED_AT_CUSTOMER' then 'ARRIVED_AT_CUSTOMER'
        when upper(coalesce(s.stop_status,s.rider_status,s.dispatch_status,'')) in ('OUT_FOR_DELIVERY','DELIVERY_STARTED') then 'OUT_FOR_DELIVERY'
        when upper(coalesce(s.stop_status,s.rider_status,s.dispatch_status,'')) in ('RIDER_ACCEPTED','DELIVERY_ACCEPTED','ACCEPTED_FOR_DELIVERY') then 'RIDER_ACCEPTED'
        when upper(coalesce(s.stop_status,s.rider_status,s.dispatch_status,'')) in ('DISPATCHED','READY_FOR_DELIVERY','ASSIGNED_FOR_DELIVERY','DELIVERY_ASSIGNED') then 'READY_FOR_DELIVERY'
        else upper(coalesce(nullif(s.stop_status,''),nullif(s.rider_status,''),nullif(s.dispatch_status,''),'READY_FOR_DELIVERY'))
      end mobile_status
    ) st
    where s.delivery_way_id !~ '^D[0-9]{4}-[A-Z0-9]+-[0-9]{3}$'
      and public.be_operational_way_id_v70(s.delivery_way_id) ~ '^D[0-9]{4}-[A-Z0-9]+-[0-9]{3}$'
      and (
        upper(coalesce(w.wayplan_status,'')) in ('DISPATCHED','LOADED_TO_VEHICLE','HANDOVER_TO_RIDER','OUT_FOR_DELIVERY','COMPLETED')
        or upper(coalesce(m.membership_status,''))='DISPATCHED'
      )
      and (ds.has_scan or st.mobile_status in ('DELIVERED','DELIVERY_FAILED'))
      and case v_role
        when 'rider' then upper(coalesce(m.rider_code,w.rider_code,s.rider_code,''))=v_code
        when 'driver' then upper(coalesce(m.driver_code,w.driver_code,''))=v_code
        when 'helper' then upper(coalesce(m.helper_code,w.helper_code,''))=v_code
        else false
      end
  ) q;

  select coalesce(jsonb_agg(job order by sort_at desc nulls last),'[]'::jsonb)
  into v_jobs
  from (
    select e job,nullif(e->>'updated_at','')::timestamptz sort_at
    from jsonb_array_elements(coalesce(v_base->'jobs','[]'::jsonb)) e
    union all
    select e job,nullif(e->>'updated_at','')::timestamptz sort_at
    from jsonb_array_elements(v_supplement) e
  ) z;

    v_started:=public.be_rider_app_test_started_at_v187();
    select coalesce(jsonb_agg(jsonb_build_object('id',e->>'id','job_kind',e->>'job_kind','pickup_id',e->>'pickup_id','delivery_way_id',e->>'delivery_way_id','display_way_id',e->>'display_way_id','status',e->>'mobile_status','merchant_name',e->>'merchant_name','recipient_name',e->>'recipient_name','township',e->>'township','cod_amount',e->'cod_amount','updated_at',e->>'updated_at') order by e->>'updated_at' desc),'[]'::jsonb)
      into v_jobs from jsonb_array_elements(v_jobs)e where coalesce(nullif(e->>'updated_at','')::timestamptz,'-infinity'::timestamptz)>=v_started;
    v_count:=jsonb_array_length(v_jobs);
    v_dashboard:=jsonb_build_object('jobs',v_count,'pickup_jobs',(select count(*) from jsonb_array_elements(v_jobs)e where coalesce(e->>'job_kind','PICKUP')='PICKUP'),'delivery_jobs',(select count(*) from jsonb_array_elements(v_jobs)e where e->>'job_kind'='DELIVERY'));
    v_result:=jsonb_build_object('identity',v_identity,'dashboard',v_dashboard,'jobs',(select coalesce(jsonb_agg(e),'[]'::jsonb) from (select e from jsonb_array_elements(v_jobs)e limit 150)q));
  else raise exception 'Unknown support account type' using errcode='22023'; end if;
  insert into public.be_audit_events(actor_id,actor_email,actor_role,action,resource_type,resource_id,details)
    values(v_actor,v_actor_email,'superadmin','ACCOUNT_SUPPORT_VIEW','ACCOUNT_SUPPORT',p_target,jsonb_build_object('account_type',p_kind,'account_code',v_code,'reason',v_reason,'mode','READ_ONLY'));
  return v_result||jsonb_build_object('support_mode','READ_ONLY','retrieved_at',now());
end;
$function$;
revoke all on function private.be_account_support_view_impl_v1(text,text,text,text) from public,anon,authenticated;
grant execute on function private.be_account_support_view_impl_v1(text,text,text,text) to authenticated;
create or replace function public.be_account_support_view_v1(p_action text,p_kind text,p_target text default '',p_reason text default '')
returns jsonb language sql security invoker set search_path='' as $function$
select private.be_account_support_view_impl_v1(p_action,p_kind,p_target,p_reason)
$function$;
revoke all on function public.be_account_support_view_v1(text,text,text,text) from public,anon,authenticated;
grant execute on function public.be_account_support_view_v1(text,text,text,text) to authenticated;
