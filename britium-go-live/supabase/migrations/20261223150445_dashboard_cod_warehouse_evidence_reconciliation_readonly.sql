-- Read-only reconciliation reporting. No parcel, scan, payment or settlement record mutations.
CREATE OR REPLACE FUNCTION public.be_role_dashboard_v1()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
declare
  v_role text:=lower(replace(coalesce(public.be_current_role(),''),'-','_'));
  v_branch text;
  v_today date:=(now() at time zone 'Asia/Yangon')::date;
  v_operations jsonb:='{}'::jsonb;
  v_finance jsonb:='{}'::jsonb;
  v_warehouse jsonb:='{}'::jsonb;
  v_warehouse_snapshot jsonb;
  v_hr_snapshot jsonb;
  v_hr jsonb:='{}'::jsonb;
  v_growth jsonb:='{}'::jsonb;
  v_branches jsonb:='{}'::jsonb;
  v_scope text;
  v_super boolean;
  v_ops boolean;
  v_fin boolean;
  v_hr_ok boolean;
  v_growth_ok boolean;
  v_branch_ok boolean;
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED' using errcode='28000'; end if;

  select coalesce(nullif(branch_code,''),'YGN') into v_branch
  from public.be_user_account_registry
  where auth_user_id=auth.uid()
  order by updated_at desc nulls last limit 1;
  v_branch:=coalesce(v_branch,'YGN');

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

    -- v129 only enriches merchant names; v164 only enriches per-way rows and
    -- passes through the v158 stage stats. Dashboard needs counts, not full row JSON.
    -- Preserve v92 base stats and v158 dispatch stage precedence.
    v_warehouse_snapshot := public.be_warehouse_scan_lifecycle_snapshot_v92();
  with src as (
    select e,ord,
      upper(coalesce(nullif(e->>'delivery_way_id',''),nullif(e->>'canonical_delivery_way_id',''),nullif(e->>'waybill_no',''))) as way_id
    from jsonb_array_elements(coalesce(v_warehouse_snapshot->'rows','[]'::jsonb)) with ordinality t(e,ord)
  ),
  enriched as (
    select s.e,s.ord,s.way_id,
      m.wayplan_id,
      upper(coalesce(m.membership_status,'')) as membership_status,
      m.vehicle_code,w.vehicle_name,
      upper(coalesce(w.wayplan_status,'')) as wayplan_status,
      upper(coalesce(r.review_status,'')) as review_status,
      r.dispatch_ready_at,
      coalesce((s.e->>'field_exception_pending')::boolean,false) as exception_pending,
      exists(select 1 from public.be_dispatch_scans_v39 ds where upper(ds.delivery_way_id)=s.way_id and ds.scan_status='SCANNED') as already_scanned
    from src s
    left join lateral (
      select mm.*
      from public.be_wayplan_membership_v40 mm
      join public.be_wayplan_dispatches ww on ww.wayplan_id=mm.wayplan_id
      where upper(mm.delivery_way_id)=s.way_id
        and upper(coalesce(ww.wayplan_status,'')) not in ('CANCELLED','COMPLETED')
        and upper(coalesce(mm.membership_status,'')) not in ('CANCELLED','COMPLETED','RTO')
      order by mm.updated_at desc nulls last
      limit 1
    ) m on true
    left join public.be_wayplan_dispatches w on w.wayplan_id=m.wayplan_id
    left join public.be_wayplan_review_v43 r on r.wayplan_id=m.wayplan_id
  ),
  staged as (
    select *,
      case
        when exception_pending then coalesce(nullif(e->>'dispatch_workflow_stage',''),'AWAITING_RETURN_SCAN')
        when already_scanned and (dispatch_ready_at is null or exists (
          select 1 from public.be_dispatch_scans_v39 ds
          where upper(ds.delivery_way_id)=way_id
            and ds.scan_status='SCANNED'
            and ds.scanned_at >= dispatch_ready_at
        )) then 'DISPATCH_SCANNED'
        when review_status='DISPATCH_READY' and membership_status='READY_FOR_DISPATCH' then 'DISPATCH_SCAN_REQUIRED'
        when wayplan_id is not null and review_status<>'DISPATCH_READY' then 'IN_WAYPLAN_AWAITING_SUPERVISOR'
        when wayplan_id is not null and review_status='DISPATCH_READY' and membership_status<>'READY_FOR_DISPATCH' then 'SUPERVISOR_APPROVED_AWAITING_RELEASE'
        else case
            when upper(coalesce(e->>'warehouse_status',e->>'warehouse_scan_status','')) in ('WAREHOUSE_READY','READY_FOR_DELIVERY','RETURN_SCANNED') then 'READY_FOR_WAYPLAN'
            when upper(coalesce(e->>'warehouse_status',e->>'warehouse_scan_status',''))='RECEIVED' then 'RECEIVED'
            else coalesce(nullif(e->>'dispatch_workflow_stage',''),'PENDING')
          end
      end as stage
    from enriched
  ), audit_flags as materialized (
    select s.*,
      nullif(upper(btrim(e->>'delivery_way_id')),'') as normalized_way,
      nullif(e->>'inbound_scan_at','') is not null as inbound_present,
      nullif(e->>'dispatch_scan_at','') is not null as legacy_dispatch_present,
      (upper(coalesce(e->>'delivery_status',''))='DELIVERED' or exists (
        select 1 from public.be_delivery_attempt_state_v39 a
        where upper(a.delivery_way_id)=s.way_id and upper(coalesce(a.last_status,''))='DELIVERED'
      )) as delivered,
      exists (select 1 from public.be_warehouse_return_scans_v39 r where upper(r.delivery_way_id)=s.way_id) as return_present
    from staged s
  ), provider_confirmed as materialized (
    select distinct upper(btrim(delivery_way_id)) as way_key
    from private.be_third_party_way_settlements
    where confirmed_at is not null and nullif(btrim(delivery_way_id),'') is not null
  ), audited as (
    select a.*,p.way_key is not null as provider_receipt_present
    from audit_flags a left join provider_confirmed p on p.way_key=a.normalized_way
  )
select jsonb_build_object(
      'rows',count(*),
      'inbound',coalesce((v_warehouse_snapshot->'stats'->>'received')::int,0),
      'dispatch',count(*) filter (where stage='DISPATCH_SCANNED'),
      'returns',coalesce((v_warehouse_snapshot->'stats'->>'returns')::int,0),
      'awaiting_return_scan',coalesce((v_warehouse_snapshot->'stats'->>'awaiting_return_scan')::int,0),
      'ready_for_wayplan',count(*) filter (where stage='READY_FOR_WAYPLAN'),
      'received_rows',count(*) filter (where inbound_present),
      'awaiting_initial_receipt',count(*) filter (where not inbound_present),
      'unique_way_ids',count(distinct normalized_way),
      'missing_way_id_rows',count(*) filter (where normalized_way is null),
      'duplicate_way_rows',count(normalized_way)-count(distinct normalized_way),
      'received_awaiting_return',count(*) filter (where inbound_present and exception_pending),
      'dispatch_without_inbound',count(*) filter (where already_scanned and not inbound_present),
      'returns_without_physical_dispatch',count(*) filter (where return_present and not already_scanned),
      'returns_without_any_dispatch_evidence',count(*) filter (where return_present and not already_scanned and not legacy_dispatch_present),
      'delivered_without_physical_dispatch',count(*) filter (where delivered and not already_scanned),
      'delivered_legacy_dispatch_evidence',count(*) filter (where delivered and not already_scanned and legacy_dispatch_present),
      'delivered_provider_receipt_evidence',count(*) filter (where delivered and not already_scanned and not legacy_dispatch_present and provider_receipt_present),
      'delivered_dispatch_evidence_review',count(*) filter (where delivered and not already_scanned and not legacy_dispatch_present and not provider_receipt_present),
      'dispatch_evidence_review_ways',coalesce(jsonb_agg(normalized_way order by normalized_way) filter (where delivered and not already_scanned and not legacy_dispatch_present and not provider_receipt_present and normalized_way is not null),'[]'::jsonb),
      'warehouse_source','be_warehouse_scan_lifecycle_snapshot_v92+v158_stage_summary',
      'build','DASHBOARD_WAREHOUSE_SUMMARY_V1'
    ) into v_warehouse from audited;
  end if;

  if v_fin then
    select jsonb_build_object(
      'settlement_rows',count(*),
      'pending_rows',count(*) filter(where upper(coalesce(settlement_state,''))<>'SETTLED'),
      'settled_rows',count(*) filter(where upper(coalesce(settlement_state,''))='SETTLED'),
      'cod_expected',coalesce(sum(customer_total_collection),0),
      'merchant_payable',coalesce(sum(greatest(coalesce(merchant_final_settlement_amount,0),0)),0),
      'merchant_receivable',coalesce(sum(coalesce(merchant_receivable,0)),0),
      'delivery_revenue',coalesce(sum(coalesce(net_system_delivery_charge,0)),0)
    ) into v_finance from public.be_v_finance_merchant_settlement_queue_v2;
  end if;

  if v_hr_ok then
    v_hr_snapshot := public.be_hr_dashboard();
    select jsonb_build_object(
      'total_employees',coalesce((v_hr_snapshot->'summary'->>'total_employees')::int,0),
      'active_employees',coalesce((v_hr_snapshot->'summary'->>'active_employees')::int,0),
      'departments',coalesce((v_hr_snapshot->'summary'->>'departments')::int,0),
      'branches',coalesce((v_hr_snapshot->'summary'->>'branches')::int,0),
      'riders',coalesce((v_hr_snapshot->'summary'->>'riders')::int,0),
      'drivers',coalesce((v_hr_snapshot->'summary'->>'drivers')::int,0),
      'helpers',coalesce((v_hr_snapshot->'summary'->>'helpers')::int,0)
    ) into v_hr;
    -- HR headcount is separate from Rider App credentialed workforce.
    -- Label these as app accounts in the client, not employees.
    select v_hr || jsonb_build_object(
      'riders',count(*) filter(where lower(coalesce(role,''))='rider'),
      'drivers',count(*) filter(where lower(coalesce(role,''))='driver'),
      'helpers',count(*) filter(where lower(coalesce(role,''))='helper'),
      'workforce_source','be_mobile_workforce_accounts.active'
    ) into v_hr
    from public.be_mobile_workforce_accounts
    where is_active=true;
  end if;

  if v_growth_ok then
    select jsonb_build_object(
      'merchants',(select count(*) from public.be_master_merchants where upper(coalesce(status,'ACTIVE'))='ACTIVE'),
      'leads',(select count(*) from public.be_marketing_leads),
      'active_prospects',(select count(*) from public.be_bd_accounts where lower(coalesce(status,'active'))='active' and lower(coalesce(stage,'prospect')) not in ('closed_won','closed_lost')),
      'pipeline_value',(select coalesce(sum(expected_monthly_revenue),0) from public.be_bd_accounts where lower(coalesce(status,'active'))='active'),
      'closed_won',(select count(*) from public.be_bd_accounts where lower(coalesce(stage,''))='closed_won')
    ) into v_growth;
  end if;

  if v_branch_ok then
    select jsonb_build_object(
      'total_branches',count(*),
      'active_branches',count(*) filter(where lower(coalesce(status,'active'))='active'),
      'pending_amendments',(select count(*) from public.be_branch_amendment_requests where upper(coalesce(approval_status,'PENDING'))='PENDING'),
      'staff',(select count(*) from public.be_branch_staff)
    ) into v_branches from public.be_branch_offices;
  end if;

  return jsonb_build_object(
    'ok',true,'role',v_role,'scope',v_scope,'branch_code',v_branch,'work_date',v_today,'as_of',now(),
    'operations',v_operations,'finance',v_finance,'warehouse',v_warehouse,'hr',v_hr,'growth',v_growth,'branches',v_branches,
    'permissions',jsonb_build_object('operations',v_ops,'finance',v_fin,'hr',v_hr_ok,'growth',v_growth_ok,'branches',v_branch_ok,'bird_eye',v_super)
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.be_dashboard_settlement_reconciliation_v1()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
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
  if v_role not in ('superadmin','super_admin','admin','management','director',
    'finance','finance_user','accountant') then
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
$function$;
