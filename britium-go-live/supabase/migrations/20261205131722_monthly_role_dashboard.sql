create or replace function public.be_role_dashboard_monthly_v1(p_month date)
returns jsonb
language plpgsql stable security definer
set search_path = pg_catalog, pg_temp
as $function$
declare
  v_role text := lower(replace(coalesce(public.be_current_role(), ''), '-', '_'));
  v_branch text;
  v_now_month date := date_trunc('month', now() at time zone 'Asia/Yangon')::date;
  v_start timestamptz;
  v_end timestamptz;
  v_super boolean := v_role in ('superadmin','super_admin','admin','management','director');
  v_enterprise boolean := v_super or v_role in ('operation_manager','operations_admin');
  v_ops boolean := v_super or v_role in ('operation_manager','operations','operations_admin','supervisor',
    'warehouse','warehouse_staff','sorter','dispatch','wayplan_manager','customer_service','cs','support',
    'data_entry','encoder','branch_office','branch_manager','branch_staff','branch_admin');
  v_fin boolean := v_super or v_role in ('finance','finance_user','accountant');
  v_hr_access boolean := v_super or v_role = 'hr_admin';
  v_growth_access boolean := v_super or v_role in ('marketing','business_development','biz_dev');
  v_branch_access boolean := v_super or v_role in ('branch_office','branch_manager','branch_staff','branch_admin');
  v_operations jsonb := '{}'::jsonb;
  v_finance jsonb := '{}'::jsonb;
  v_warehouse jsonb := '{}'::jsonb;
  v_hr jsonb := '{}'::jsonb;
  v_growth jsonb := '{}'::jsonb;
  v_branches jsonb := '{}'::jsonb;
  v_snapshot jsonb;
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED' using errcode = '28000'; end if;
  if p_month is null or extract(day from p_month) <> 1 or p_month > v_now_month then
    raise exception 'Select the first day of an available calendar month.' using errcode = '22023';
  end if;
  v_start := p_month::timestamp at time zone 'Asia/Yangon';
  v_end := (p_month + interval '1 month') at time zone 'Asia/Yangon';

  select coalesce(nullif(branch_code,''),'YGN') into v_branch
  from public.be_user_account_registry
  where auth_user_id = auth.uid()
  order by updated_at desc nulls last limit 1;
  v_branch := coalesce(v_branch,'YGN');

  if v_ops then
    with pickups as (
      select upper(coalesce(nullif(p.pickup_status,''),p.status,'')) as lifecycle
      from public.be_portal_pickup_requests p
      where p.created_at >= v_start and p.created_at < v_end
        and (v_enterprise or coalesce(p.branch_code,'YGN') = v_branch)
    )
    select jsonb_build_object(
      'pickup_requests', count(*),
      'pending_pickups', count(*) filter (where lifecycle in ('WAITING_ASSIGNMENT','SUBMITTED','PENDING_ASSIGNMENT','PENDING')),
      'pickups_in_progress', count(*) filter (where lifecycle in ('ASSIGNED','RIDER_ASSIGNED','FIELD_TEAM_AT_PICKUP',
        'PICKUP_VERIFICATION_IN_PROGRESS','PICKUP_IN_PROGRESS','PICKUP_STARTED','PICKUP_COLLECTING','RIDER_ACCEPTED')),
      'pickups_completed', count(*) filter (where lifecycle in ('PICKUP_COLLECTED','COLLECTED','PICKED_UP',
        'DELIVERED_TO_WAREHOUSE','RECEIVED_AT_WAREHOUSE','PICKUP_COMPLETED','COMPLETED')),
      'exceptions_open', count(*) filter (where lifecycle in ('EXCEPTION','ON_HOLD','WAREHOUSE_HOLD'))
    ) into v_operations from pickups;

    select v_operations || jsonb_build_object(
      'parcels_registered', count(*),
      'pickup_batches_registered', count(distinct d.pickup_id)
    ) into v_operations
    from public.be_data_entry_parcel_details d
    where d.saved_at >= v_start and d.saved_at < v_end
      and (v_enterprise or exists (
        select 1 from public.be_portal_pickup_requests p
        where p.pickup_id = d.pickup_id and coalesce(p.branch_code,'YGN') = v_branch
      ));

    with latest_stops as (
      select distinct on (upper(btrim(s.delivery_way_id)))
        upper(coalesce(nullif(s.stop_status,''),nullif(s.rider_status,''),s.dispatch_status,'')) as lifecycle,
        s.created_at, s.delivered_at, s.updated_at
      from public.be_wayplan_dispatch_stops s
      where nullif(btrim(s.delivery_way_id),'') is not null
        and (v_enterprise or coalesce(s.branch_code,'YGN') = v_branch)
      order by upper(btrim(s.delivery_way_id)), s.updated_at desc nulls last,
        s.created_at desc nulls last, s.wayplan_id
    )
    select v_operations || jsonb_build_object(
      'active_shipments', count(*) filter (where created_at >= v_start and created_at < v_end and lifecycle in (
        'READY_FOR_DISPATCH','DISPATCHED','RIDER_ACCEPTED','DELIVERY_ACCEPTED','ACCEPTED_FOR_DELIVERY',
        'OUT_FOR_DELIVERY','DELIVERY_STARTED','ARRIVED_AT_CUSTOMER')),
      'delivered', count(*) filter (where lifecycle in ('DELIVERED','DELIVERY_COMPLETED','POD_VERIFIED','COMPLETED')
        and coalesce(delivered_at,updated_at) >= v_start and coalesce(delivered_at,updated_at) < v_end),
      'failed', count(*) filter (where lifecycle in ('DELIVERY_FAILED','FAILED_DELIVERY','FAILED_ATTEMPT')
        and updated_at >= v_start and updated_at < v_end)
    ) into v_operations from latest_stops;

    select jsonb_build_object(
      'inbound', (
        select count(distinct (r.pickup_id,r.parcel_sequence))
        from public.be_warehouse_receipts_v36 r
        where coalesce(r.warehouse_entered_at,r.scanned_at,r.receiving_scan_skipped_at) >= v_start
          and coalesce(r.warehouse_entered_at,r.scanned_at,r.receiving_scan_skipped_at) < v_end
          and (v_enterprise or exists (select 1 from public.be_portal_pickup_requests p
            where p.pickup_id=r.pickup_id and coalesce(p.branch_code,'YGN')=v_branch))
      ),
      'dispatch', (
        select count(distinct upper(btrim(s.delivery_way_id)))
        from public.be_dispatch_scans_v39 s
        where s.scanned_at >= v_start and s.scanned_at < v_end
          and s.scan_status = 'SCANNED'
          and (v_enterprise or exists (select 1 from public.be_wayplan_dispatches w
            where w.wayplan_id=s.wayplan_code and coalesce(w.branch_code,'YGN')=v_branch))
      ),
      'returns', (
        select count(distinct upper(btrim(r.delivery_way_id)))
        from public.be_warehouse_return_scans_v39 r
        where r.scanned_at >= v_start and r.scanned_at < v_end
          and (v_enterprise or exists (select 1 from public.be_portal_pickup_requests p
            where p.pickup_id=r.pickup_id and coalesce(p.branch_code,'YGN')=v_branch))
      )
    ) into v_warehouse;
  end if;

  if v_fin then
    with cod_rows as materialized (
      select delivery_way_id, upper(coalesce(settlement_status,'')) as state, created_at, settled_at
      from public.be_wayplan_cod_settlements
      where (created_at >= v_start and created_at < v_end)
        or (settled_at >= v_start and settled_at < v_end)
    ), merchant_rows as materialized (
      select delivery_way_id, upper(coalesce(settlement_state,'')) as state, created_at, financial_settled_at,
        customer_total_collection, merchant_final_settlement_amount, merchant_receivable, net_system_delivery_charge
      from public.be_v_finance_merchant_settlement_queue_v2
      where (created_at >= v_start and created_at < v_end)
        or (financial_settled_at >= v_start and financial_settled_at < v_end)
        or upper(coalesce(settlement_state,'')) = 'WAITING_COD_REMITTANCE'
    ), cod as (
      select jsonb_build_object(
        'total', count(*),
        'settled', count(*) filter (where state='SETTLED'),
        'pending', count(*) filter (where state='PENDING_SETTLEMENT'),
        'other', count(*) filter (where state not in ('SETTLED','PENDING_SETTLEMENT'))
      ) data from cod_rows where created_at >= v_start and created_at < v_end
    ), merchant as (
      select jsonb_build_object(
        'total', count(*),
        'waiting_delivery', count(*) filter (where state='WAITING_DELIVERY'),
        'waiting_cod_remittance', count(*) filter (where state='WAITING_COD_REMITTANCE'),
        'ready_to_settle', count(*) filter (where state='READY_TO_SETTLE'),
        'settled', count(*) filter (where state='SETTLED'),
        'other', count(*) filter (where state not in ('WAITING_DELIVERY','WAITING_COD_REMITTANCE','READY_TO_SETTLE','SETTLED'))
      ) states, jsonb_build_object(
        'cod_expected', coalesce(sum(customer_total_collection),0),
        'merchant_payable', coalesce(sum(greatest(coalesce(merchant_final_settlement_amount,0),0)),0),
        'merchant_receivable', coalesce(sum(coalesce(merchant_receivable,0)),0),
        'delivery_revenue', coalesce(sum(coalesce(net_system_delivery_charge,0)),0)
      ) projections
      from merchant_rows where created_at >= v_start and created_at < v_end
    )
    select merchant.projections || jsonb_build_object(
      'cod', cod.data, 'merchant', merchant.states,
      'cod_settled_in_month', (select count(*) from cod_rows
        where state='SETTLED' and settled_at >= v_start and settled_at < v_end),
      'merchant_settled_in_month', (select count(*) from merchant_rows
        where state='SETTLED' and financial_settled_at >= v_start and financial_settled_at < v_end),
      'cod_settled_waiting_merchant_remittance', (
        select count(distinct upper(btrim(c.delivery_way_id)))
        from cod_rows c join merchant_rows m on upper(btrim(c.delivery_way_id))=upper(btrim(m.delivery_way_id))
        where c.created_at >= v_start and c.created_at < v_end
          and nullif(btrim(c.delivery_way_id),'') is not null and c.state='SETTLED' and m.state='WAITING_COD_REMITTANCE'
      )
    ) into v_finance from cod cross join merchant;
  end if;

  if v_hr_access then
    begin
      v_snapshot := public.be_hr_dashboard();
    exception when insufficient_privilege then
      v_snapshot := null;
    end;
    select jsonb_build_object(
      'total_employees',(v_snapshot->'summary'->>'total_employees')::int,
      'active_employees',(v_snapshot->'summary'->>'active_employees')::int,
      'departments',(v_snapshot->'summary'->>'departments')::int,
      'branches',(v_snapshot->'summary'->>'branches')::int,
      'riders',count(*) filter (where lower(coalesce(role,''))='rider'),
      'drivers',count(*) filter (where lower(coalesce(role,''))='driver'),
      'helpers',count(*) filter (where lower(coalesce(role,''))='helper')
    ) into v_hr from public.be_mobile_workforce_accounts where is_active=true;
  end if;

  if v_growth_access then
    select jsonb_build_object(
      'merchants',(select count(*) from public.be_master_merchants where created_at >= v_start and created_at < v_end),
      'leads',(select count(*) from public.be_marketing_leads where created_at >= v_start and created_at < v_end),
      'active_prospects',count(*) filter (where lower(coalesce(status,'active'))='active'
        and lower(coalesce(stage,'prospect')) not in ('closed_won','closed_lost')),
      'pipeline_value',coalesce(sum(expected_monthly_revenue) filter (where lower(coalesce(status,'active'))='active'),0),
      'closed_won',count(*) filter (where lower(coalesce(stage,''))='closed_won')
    ) into v_growth from public.be_bd_accounts where created_at >= v_start and created_at < v_end;
  end if;

  if v_branch_access then
    select jsonb_build_object(
      'total_branches',count(*),
      'active_branches',count(*) filter (where lower(coalesce(status,'active'))='active'),
      'pending_amendments',(select count(*) from public.be_branch_amendment_requests where upper(coalesce(approval_status,'PENDING'))='PENDING'),
      'staff',(select count(*) from public.be_branch_staff)
    ) into v_branches from public.be_branch_offices;
  end if;

  return jsonb_build_object(
    'ok',true, 'role',v_role, 'scope',case when v_enterprise then 'ENTERPRISE' else 'ROLE' end,
    'branch_code',case when v_enterprise then 'ALL' else v_branch end,
    'month',p_month, 'as_of',now(),
    'operations',v_operations, 'finance',v_finance, 'warehouse',v_warehouse, 'hr',v_hr, 'growth',v_growth, 'branches',v_branches,
    'permissions',jsonb_build_object('operations',v_ops,'finance',v_fin,'hr',v_hr_access,'growth',v_growth_access,
      'branches',v_branch_access,'bird_eye',v_super)
  );
end
$function$;

revoke all on function public.be_role_dashboard_monthly_v1(date) from public, anon;
grant execute on function public.be_role_dashboard_monthly_v1(date) to authenticated, service_role;
notify pgrst, 'reload schema';
