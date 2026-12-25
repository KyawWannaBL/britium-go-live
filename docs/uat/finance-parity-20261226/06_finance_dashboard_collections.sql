-- Isolated UAT only: verified projection sources, read-only reporting. No production data imported.
CREATE OR REPLACE FUNCTION public.be_dashboard_settlement_reconciliation_v1()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
declare
  v_role text := lower(replace(coalesce(public.be_current_role(), ''), '-', '_'));
  v_cod jsonb;
  v_merchant jsonb;
  v_mismatch integer;
  v_cases jsonb;
begin
  if auth.uid() is null then
    raise exception 'AUTH_REQUIRED' using errcode = '28000';
  end if;
  if not private.be_uat_cashier_access_v1(false,false) then
    raise exception 'FINANCE_ROLE_REQUIRED' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'total', count(*),
    'settled', count(*) filter (where upper(coalesce(settlement_status,'')) = 'SETTLED'),
    'pending', count(*) filter (where upper(coalesce(settlement_status,'')) = 'PENDING_SETTLEMENT'),
    'other', count(*) filter (where upper(coalesce(settlement_status,'')) not in ('SETTLED','PENDING_SETTLEMENT'))
  ) into v_cod from public.be_wayplan_cod_settlements;

  -- Keep existing eligibility/status logic intact. Classify only distinct existing
  -- cross-ledger exceptions, without approving, mutating, or posting a payment.
  with merchant_queue as materialized (
    select upper(btrim(delivery_way_id)) as way_key,
      upper(coalesce(settlement_state,'')) as state,
      merchant_id, customer_total_collection, merchant_final_settlement_amount
    from public.be_v_finance_merchant_settlement_queue_v2
  ), settled_cod_ways as materialized (
    select upper(btrim(delivery_way_id)) as way_key, count(*) as wayplan_rows,
      min(cod_expected) as wayplan_expected, min(cod_collected) as wayplan_collected
    from public.be_wayplan_cod_settlements
    where nullif(btrim(delivery_way_id),'') is not null
      and upper(coalesce(settlement_status,''))='SETTLED'
    group by upper(btrim(delivery_way_id))
  ), merchant_summary as (
    select jsonb_build_object(
      'total', count(*),
      'waiting_delivery', count(*) filter (where state='WAITING_DELIVERY'),
      'waiting_cod_remittance', count(*) filter (where state='WAITING_COD_REMITTANCE'),
      'ready_to_settle', count(*) filter (where state='READY_TO_SETTLE'),
      'settled', count(*) filter (where state='SETTLED'),
      'other', count(*) filter (where state not in ('WAITING_DELIVERY','WAITING_COD_REMITTANCE','READY_TO_SETTLE','SETTLED'))
    ) as summary from merchant_queue
  ), mismatch_ways as materialized (
    select m.way_key, count(*) as merchant_rows,
      min(m.merchant_id) as merchant_id,min(m.customer_total_collection) as parcel_cod,
      min(m.merchant_final_settlement_amount) as projected_merchant_payable,
      c.wayplan_rows,c.wayplan_expected,c.wayplan_collected
    from merchant_queue m join settled_cod_ways c on c.way_key=m.way_key
    where m.state='WAITING_COD_REMITTANCE'
    group by m.way_key,c.wayplan_rows,c.wayplan_expected,c.wayplan_collected
  ), finance_cod as materialized (
    select upper(btrim(c.delivery_way_id)) as way_key,count(*) as ledger_rows,
      min(upper(coalesce(c.settlement_status,''))) as ledger_status,
      min(c.expected_cod) as ledger_expected,min(c.reported_collected) as ledger_reported,
      min(c.settled_amount) as ledger_settled,
      bool_and(c.settled_at is not null and nullif(btrim(c.settlement_reference),'') is not null) as settlement_reference_present
    from public.be_finance_cod_settlements_v48 c
    join mismatch_ways w on w.way_key=upper(btrim(c.delivery_way_id))
    group by upper(btrim(c.delivery_way_id))
  ), cases as (
    select m.way_key as delivery_way_id,
      case when m.merchant_rows=1 then m.merchant_id end as merchant_id,
      case when m.merchant_rows=1 then m.parcel_cod end as parcel_cod,
      case when m.merchant_rows=1 then m.projected_merchant_payable end as projected_merchant_payable,
      case when m.wayplan_rows=1 then m.wayplan_expected end as wayplan_expected,
      case when m.wayplan_rows=1 then m.wayplan_collected end as wayplan_collected,
      case when f.ledger_rows=1 then f.ledger_status end as ledger_status,
      case when f.ledger_rows=1 then f.ledger_expected end as ledger_expected,
      case when f.ledger_rows=1 then f.ledger_reported end as ledger_reported,
      case when f.ledger_rows=1 then f.ledger_settled end as ledger_settled,
      case when f.ledger_rows=1 and m.merchant_rows=1 then f.ledger_settled-m.parcel_cod end as recorded_variance,
      coalesce(f.settlement_reference_present,false) as settlement_reference_present,
      case
        when m.merchant_rows<>1 or m.wayplan_rows<>1 or coalesce(f.ledger_rows,0)>1 then 'AMBIGUOUS_MATCH'
        when f.ledger_rows is null then 'FINANCE_LEDGER_MISSING'
        when f.ledger_status not in ('SETTLED','PAID','COMPLETED','POSTED') then 'STATUS_CONFLICT'
        when f.ledger_expected is distinct from m.parcel_cod::numeric or f.ledger_reported is distinct from m.parcel_cod::numeric
          then case when f.ledger_settled>=m.parcel_cod then 'COD_AMOUNT_MISMATCH_RECORDED_EXCESS' else 'COD_AMOUNT_MISMATCH_RECORDED_SHORT' end
        when f.ledger_settled is null or f.ledger_settled<m.parcel_cod then 'SETTLEMENT_SHORT_OR_MISSING'
        else 'MATCH_REVIEW_REQUIRED'
      end as exception_category
    from mismatch_ways m left join finance_cod f using (way_key)
  ), case_summary as (
    select count(*) as mismatch_count, coalesce(jsonb_agg(to_jsonb(cases) order by delivery_way_id),'[]'::jsonb) as details from cases
  )
  select merchant_summary.summary,case_summary.mismatch_count,case_summary.details
  into v_merchant,v_mismatch,v_cases
  from merchant_summary cross join case_summary;

  return jsonb_build_object(
    'ok', true,
    'source_cod', 'be_wayplan_cod_settlements',
    'source_merchant', 'be_v_finance_merchant_settlement_queue_v2',
    'scope', 'enterprise_finance',
    'as_of', now(),
    'cod', v_cod,
    'merchant', v_merchant,
    'cod_settled_waiting_merchant_remittance', v_mismatch,
    'cross_ledger_cases',v_cases
  );
end;
$function$
;
revoke all on function public.be_dashboard_settlement_reconciliation_v1() from public,anon,authenticated;
grant execute on function public.be_dashboard_settlement_reconciliation_v1() to authenticated;

CREATE OR REPLACE FUNCTION public.be_finance_collection_totals_v215(p_from date DEFAULT NULL::date, p_to date DEFAULT NULL::date, p_group text DEFAULT 'PERSON'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog','pg_temp'
AS $function$
declare result jsonb;
begin
 if auth.uid() is null then return jsonb_build_object('ok',false,'error','AUTH_REQUIRED');end if;
 if not private.be_uat_cashier_access_v1(false,false) then return jsonb_build_object('ok',false,'error','FINANCE_REQUIRED');end if;
 if coalesce(p_group,'') not in('PERSON','VAN') then return jsonb_build_object('ok',false,'error','INVALID_GROUP');end if;
 if p_from>p_to then return jsonb_build_object('ok',false,'error','INVALID_DATE_RANGE');end if;
 with source as(
  select q.id,case when q.settlement_status='SETTLED' then q.cod_collected when s.n=1 then s.amount else null end cod_collected,q.settlement_status,
   (q.delivered_at at time zone 'Asia/Yangon')::date service_date,
   coalesce(nullif(q.metadata->>'reported_collected_by_code',''),nullif(q.rider_code,''),nullif(w.rider_code,''),nullif(q.metadata->>'driver_code',''),nullif(w.driver_code,''),'UNASSIGNED') collector_code,
   coalesce(nullif(q.metadata->>'reported_collected_by_name',''),nullif(q.rider_name,''),nullif(w.rider_name,''),nullif(q.metadata->>'driver_name',''),nullif(w.driver_name,''),'Unassigned') collector_name,
   coalesce(nullif(q.metadata->>'vehicle_code',''),nullif(w.vehicle_code,''),'UNASSIGNED') vehicle_code,
   coalesce(nullif(q.metadata->>'vehicle_name',''),nullif(w.vehicle_name,''),'Unassigned') vehicle_name,
   public.be_collection_payment_totals_v215(q.metadata,case when q.settlement_status='SETTLED' then q.cod_collected when s.n=1 then s.amount else null end) totals
  from public.be_wayplan_cod_settlements q left join public.be_wayplan_dispatches w using(wayplan_id)
  left join lateral(select count(*) n,min(z.cod_collected) amount from public.be_wayplan_dispatch_stops z where z.delivery_way_id=q.delivery_way_id and z.wayplan_id=q.wayplan_id and upper(coalesce(z.stop_status,z.rider_status,z.dispatch_status,'')) in ('DELIVERED','COMPLETED')) s on true
 ), scoped as(
  select *,case when p_group='VAN' then vehicle_code else collector_code end group_code,
   case when p_group='VAN' then vehicle_name else collector_name end group_name
  from source where (p_from is null or service_date>=p_from) and (p_to is null or service_date<=p_to)
 ), amounts as(
  select service_date,group_code,max(group_name) group_name,count(*) waybill_count,
   sum((totals->>'total_collected')::numeric) total_collected,
   sum((totals->>'cash_collected')::numeric) cash_collected,
   sum((totals->>'digital_collected')::numeric) digital_collected,
   sum((totals->>'unclassified_collected')::numeric) unclassified_collected,
   sum((totals->>'unknown_count')::int) unknown_count,
   coalesce(sum(cod_collected)filter(where settlement_status='SETTLED'),0) confirmed_total,
   coalesce(sum(cod_collected)filter(where settlement_status<>'SETTLED'),0) pending_total
  from scoped group by service_date,group_code
 ), methods as(
  select service_date,group_code,jsonb_object_agg(method,value) by_method from(
   select service_date,group_code,m.key method,sum(m.value::numeric) value
   from scoped cross join lateral jsonb_each_text(totals->'by_method')m group by service_date,group_code,m.key
  ) x group by service_date,group_code
 )
 select coalesce(jsonb_agg(to_jsonb(a)||jsonb_build_object(
  'collector_code',case when p_group='PERSON' then a.group_code else null end,
  'collector_name',case when p_group='PERSON' then a.group_name else null end,
  'vehicle_code',case when p_group='VAN' then a.group_code else null end,
  'vehicle_name',case when p_group='VAN' then a.group_name else null end,
  'by_method',coalesce(m.by_method,'{}'::jsonb))order by a.service_date,a.group_code),'[]'::jsonb)
 into result from amounts a left join methods m on m.service_date is not distinct from a.service_date and m.group_code=a.group_code;
 return jsonb_build_object('ok',true,'rows',result,'group',p_group,'build','UAT_SPLIT_COLLECTION_V215');
end;
$function$
;
revoke all on function public.be_finance_collection_totals_v215(date,date,text) from public,anon,authenticated;
grant execute on function public.be_finance_collection_totals_v215(date,date,text) to authenticated;

CREATE OR REPLACE FUNCTION public.be_role_dashboard_v1()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
  v_role text;
  v_branch text;
  v_today date := (now() AT TIME ZONE 'Asia/Yangon')::date;
  v_operations jsonb := '{}'::jsonb;
  v_warehouse jsonb := '{}'::jsonb;
  v_hr jsonb := '{}'::jsonb;
  v_branches jsonb := '{}'::jsonb;
  v_unavailable jsonb := '{}'::jsonb;
  v_finance jsonb := '{}'::jsonb;
  v_scope text;
  v_super boolean;
  v_ops boolean;
  v_fin boolean;
  v_hr_ok boolean;
  v_growth_ok boolean;
  v_branch_ok boolean;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '28000';
  END IF;

  v_role := lower(replace(coalesce(public.be_current_role(), ''), '-', '_'));
  SELECT coalesce(nullif(r.branch_code, ''), 'YGN') INTO v_branch
  FROM public.be_user_account_registry r
  WHERE r.auth_user_id = auth.uid()
  ORDER BY r.updated_at DESC NULLS LAST LIMIT 1;
  v_branch := coalesce(v_branch, 'YGN');

  v_super:=v_role in ('superadmin','super_admin','admin','management','director');
  v_ops:=v_super or v_role in ('operation_manager','operations','operations_admin','supervisor','warehouse','warehouse_staff','sorter','dispatch','wayplan_manager','customer_service','cs','support','data_entry','encoder','branch_office','branch_manager','branch_staff','branch_admin');
  v_fin:=v_super or v_role in ('finance','finance_user','accountant');
  v_hr_ok:=v_super or v_role='hr_admin';
  v_growth_ok:=v_super or v_role in ('marketing','business_development','biz_dev');
  v_branch_ok:=v_super or v_role in ('branch_office','branch_manager','branch_staff','branch_admin');
  v_scope:=case when v_super or v_role in ('operation_manager','operations_admin') then 'ENTERPRISE' else 'ROLE' end;

  if v_ops then
    select jsonb_build_object(
      'pickups_today',count(*) filter(where (created_at at time zone 'Asia/Yangon')::date=v_today),
      'pickup_requests_today',count(*) filter(where (created_at at time zone 'Asia/Yangon')::date=v_today),
      'pending_pickups',count(*) filter(where upper(coalesce(nullif(pickup_status,''),status,'')) in ('WAITING_ASSIGNMENT','SUBMITTED','PENDING_ASSIGNMENT','PENDING')),
      'pickups_in_progress',count(*) filter(where upper(coalesce(nullif(pickup_status,''),status,'')) in ('ASSIGNED','RIDER_ASSIGNED','FIELD_TEAM_AT_PICKUP','PICKUP_VERIFICATION_IN_PROGRESS','PICKUP_IN_PROGRESS','PICKUP_STARTED','PICKUP_COLLECTING','RIDER_ACCEPTED')),
      'pickups_completed',count(*) filter(where upper(coalesce(nullif(pickup_status,''),status,'')) in ('PICKUP_COLLECTED','COLLECTED','PICKED_UP','DELIVERED_TO_WAREHOUSE','RECEIVED_AT_WAREHOUSE','PICKUP_COMPLETED','COMPLETED')),
      'active_shipments',count(*) filter(where upper(coalesce(status,pickup_status,'')) in ('PICKED_UP','IN_WAREHOUSE','SORTING','BAGGED','DISPATCHED','OUT_FOR_DELIVERY')),
      'delivered_today',count(*) filter(where upper(coalesce(status,pickup_status,''))='DELIVERED' and (updated_at at time zone 'Asia/Yangon')::date=v_today),
      'failed_today',count(*) filter(where upper(coalesce(status,pickup_status,'')) in ('FAILED_ATTEMPT','DELIVERY_FAILED','FAILED_DELIVERY') and (updated_at at time zone 'Asia/Yangon')::date=v_today),
      'exceptions_open',count(*) filter(where upper(coalesce(status,pickup_status,'')) in ('EXCEPTION','ON_HOLD','WAREHOUSE_HOLD')),
      'branch',case when v_scope='ENTERPRISE' then 'ALL' else v_branch end
    ) into v_operations
    from public.be_portal_pickup_requests p
    where v_scope='ENTERPRISE' or coalesce(p.branch_code,'YGN')=v_branch;

    -- Parcel registrations are a separate metric from pickup request headers.
    -- Use Yangon business date and keep branch-scoped dashboard access.
    select v_operations || jsonb_build_object(
      'parcels_registered_today',count(*),
      'pickup_batches_registered_today',count(distinct d.pickup_id)
    ) into v_operations
    from public.be_data_entry_parcel_details d
    where (d.created_at at time zone 'Asia/Yangon')::date=v_today
      and (
        v_scope='ENTERPRISE'
        or exists (
          select 1 from public.be_portal_pickup_requests p
          where p.pickup_id=d.pickup_id and coalesce(p.branch_code,'YGN')=v_branch
        )
      );

    -- Delivery lifecycle KPIs must use authoritative dispatch stops, not pickup request headers.
    with latest_stops as (
      select distinct on (upper(s.delivery_way_id))
        upper(coalesce(s.stop_status,s.rider_status,s.dispatch_status,'')) lifecycle,
        s.delivered_at, s.updated_at
      from public.be_wayplan_dispatch_stops s
      where nullif(btrim(s.delivery_way_id),'') is not null
        and (v_scope='ENTERPRISE' or coalesce(s.branch_code,'YGN')=v_branch)
      order by upper(s.delivery_way_id), s.updated_at desc nulls last
    )
    select v_operations || jsonb_build_object(
      'active_shipments',count(*) filter (where lifecycle in (
        'READY_FOR_DISPATCH','DISPATCHED','RIDER_ACCEPTED','DELIVERY_ACCEPTED',
        'ACCEPTED_FOR_DELIVERY','OUT_FOR_DELIVERY','DELIVERY_STARTED','ARRIVED_AT_CUSTOMER'
      )),
      'delivered_today',count(*) filter (where lifecycle in (
        'DELIVERED','DELIVERY_COMPLETED','POD_VERIFIED','COMPLETED'
      ) and (coalesce(delivered_at,updated_at) at time zone 'Asia/Yangon')::date=v_today),
      'failed_today',count(*) filter (where lifecycle in (
        'DELIVERY_FAILED','FAILED_DELIVERY','FAILED_ATTEMPT'
      ) and (updated_at at time zone 'Asia/Yangon')::date=v_today)
    ) into v_operations from latest_stops;

  END IF;

  -- The UAT snapshot has its own management check and returns aggregate
  -- lifecycle counts. It does not publish cumulative receipt/return totals.
  IF v_role IN ('superadmin', 'super_admin', 'operation_manager') THEN
    SELECT jsonb_build_object(
      'rows', w->'stats'->'rows',
      'dispatch', w->'stats'->'dispatch_scanned',
      'awaiting_return_scan', w->'stats'->'awaiting_return_scan',
      'ready_for_wayplan', w->'stats'->'ready_for_wayplan',
      'warehouse_source', 'be_warehouse_scan_lifecycle_snapshot_v211.stats',
      'build', w->>'build'
    ) INTO v_warehouse
    FROM (SELECT public.be_warehouse_scan_lifecycle_snapshot_v211() AS w) snapshot;
  END IF;

  IF v_fin AND private.be_uat_cashier_access_v1(false,false) THEN
    SELECT jsonb_build_object(
      'settlement_rows',count(*),
      'pending_rows',count(*) FILTER(WHERE upper(coalesce(settlement_state,''))<>'SETTLED'),
      'settled_rows',count(*) FILTER(WHERE upper(coalesce(settlement_state,''))='SETTLED'),
      'cod_expected',CASE WHEN count(*)=count(customer_total_collection) THEN coalesce(sum(customer_total_collection),0) END,
      'merchant_payable',CASE WHEN count(*)=count(merchant_final_settlement_amount) THEN coalesce(sum(greatest(merchant_final_settlement_amount,0)),0) END,
      'merchant_receivable',CASE WHEN count(*)=count(merchant_receivable) THEN coalesce(sum(merchant_receivable),0) END,
      'delivery_revenue',CASE WHEN count(*)=count(net_system_delivery_charge) THEN coalesce(sum(net_system_delivery_charge),0) END
    ) INTO v_finance FROM public.be_v_finance_merchant_settlement_queue_v2;
  ELSIF v_fin THEN
    v_unavailable := v_unavailable || '{"finance":"Finance scope not authorized"}'::jsonb;
  END IF;

  IF v_hr_ok THEN
    SELECT jsonb_build_object(
      'riders', count(*) FILTER (WHERE lower(role) = 'rider'),
      'drivers', count(*) FILTER (WHERE lower(role) = 'driver'),
      'helpers', count(*) FILTER (WHERE lower(role) = 'helper'),
      'workforce_source', 'be_mobile_workforce_accounts.is_active'
    ) INTO v_hr
    FROM public.be_mobile_workforce_accounts
    WHERE is_active;
    v_unavailable := v_unavailable || '{"hr_headcount":"HR dashboard is unavailable in UAT"}'::jsonb;
  END IF;

  IF v_growth_ok THEN
    v_unavailable := v_unavailable || '{"growth":"Marketing and business development sources are unavailable in UAT"}'::jsonb;
  END IF;

  IF v_branch_ok THEN
    SELECT jsonb_build_object(
      'total_branches', count(*),
      'active_branches', count(*) FILTER (WHERE lower(coalesce(status, 'active')) = 'active')
    ) INTO v_branches
    FROM public.be_branch_offices;
  END IF;

  RETURN jsonb_build_object(
    'ok', true, 'role', v_role, 'scope', v_scope, 'branch_code', v_branch,
    'work_date', v_today, 'as_of', now(),
    'operations', v_operations, 'warehouse', v_warehouse, 'hr', v_hr,
    'finance', v_finance, 'growth', '{}'::jsonb, 'branches', v_branches,
    'unavailable_sections', v_unavailable,
    'permissions', jsonb_build_object(
      'operations', v_ops, 'finance', v_fin, 'hr', v_hr_ok,
      'growth', v_growth_ok, 'branches', v_branch_ok, 'bird_eye', v_super
    )
  );
END;
$function$
;
revoke all on function public.be_role_dashboard_v1() from public,anon,authenticated;
grant execute on function public.be_role_dashboard_v1() to authenticated;
