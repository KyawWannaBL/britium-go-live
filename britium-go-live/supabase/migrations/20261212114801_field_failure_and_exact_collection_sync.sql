CREATE OR REPLACE FUNCTION public.be_cs_waybill_queue_v1(p_limit integer DEFAULT 300, p_search text DEFAULT NULL::text, p_way text DEFAULT NULL::text, p_from date DEFAULT NULL::date, p_to date DEFAULT NULL::date, p_township text DEFAULT NULL::text, p_status text DEFAULT NULL::text, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
declare
  v_role text := lower(regexp_replace(btrim(coalesce(
    nullif(public.be_current_user_role(), ''), public.be_current_role(), ''
  )), '[ _-]+', '_', 'g'));
  v_result jsonb;
begin
  if replace(public.be_current_role(), '-', '_') in ('branch_manager','branch_office_manager') then
    raise exception 'USE_BRANCH_DEPARTMENT_WORKSPACE' using errcode = '42501';
  end if;
  if auth.uid() is null then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;

  if v_role not in (
    'customer_service','cs','support','super_admin','superadmin','app_owner','sys',
    'admin','operations_admin','operations','supervisor'
  ) then
    raise exception 'CUSTOMER_SERVICE_ACCESS_REQUIRED' using errcode = '42501';
  end if;

  with parcel_base as (
    select
      d.delivery_way_id,
      d.pickup_id,
      d.created_at,
      d.updated_at,
      to_jsonb(d) as parcel_json,
      pickup.pickup_date,
      coalesce(nullif(d.financial_quote->>'source_merchant_name', ''), nullif(pickup.merchant_name, ''), d.merchant_id::text) as merchant_name
    from public.be_data_entry_parcel_details d
    left join lateral (
      select p.pickup_date, p.merchant_name
      from public.be_portal_pickup_requests p
      where p.pickup_id = d.pickup_id
      order by p.updated_at desc nulls last
      limit 1
    ) pickup on true
    where nullif(btrim(coalesce(d.delivery_way_id, '')), '') is not null
      and (p_way is null or upper(btrim(d.delivery_way_id)) = upper(btrim(p_way)))
  ), accessible as (
    select p.*
    from parcel_base p
    where
      public.be_employee_can_access_territory(
        null,
        public.be_cs_resolve_parcel_branch(p.parcel_json),
        coalesce(
          nullif(p.parcel_json->>'township', ''),
          nullif(p.parcel_json->>'delivery_township', ''),
          nullif(p.parcel_json->>'recipient_township', '')
        ),
        'read'
      )
      or public.be_customer_service_can_manage_pickup_request(
        public.be_cs_resolve_parcel_branch(p.parcel_json),
        coalesce(
          nullif(p.parcel_json->>'township', ''),
          nullif(p.parcel_json->>'delivery_township', ''),
          nullif(p.parcel_json->>'recipient_township', '')
        ),
        'read'
      )
  ), searched as (
    select p.*
    from accessible p
    where (
      (nullif(btrim(p_way), '') is not null and upper(btrim(p_way)) = upper(btrim(p.delivery_way_id)))
      or (nullif(btrim(p_way), '') is null
        and (p_from is null or p.pickup_date >= p_from)
        and (p_to is null or p.pickup_date <= p_to)
        and (p_township is null or p_township = p.parcel_json->>'township')
        and (p_status is null or p_status = coalesce(nullif(p.parcel_json->>'parcel_status', ''),
          nullif(p.parcel_json->>'way_management_status', ''), 'UNKNOWN'))
        and (nullif(btrim(p_search), '') is null or strpos(lower(concat_ws(' ',
          p.delivery_way_id, p.pickup_id, p.parcel_json->>'waybill_no',
          p.parcel_json->>'recipient_name', p.parcel_json->>'recipient_phone', p.parcel_json->>'contact_no_1',
          p.parcel_json->>'recipient_address', p.parcel_json->>'township',
          p.parcel_json->>'assigned_rider_name', p.merchant_name
        )), lower(btrim(p_search))) > 0))
    )
  ), page as (
    select p.*
    from searched p
    order by p.updated_at desc nulls last, p.created_at desc nulls last, p.delivery_way_id
    limit case when nullif(btrim(p_way), '') is not null then 1 else greatest(least(coalesce(p_limit, 300), 300), 1) end
    offset greatest(coalesce(p_offset, 0), 0)
  ), enriched as (
    select
      p.delivery_way_id,
      p.pickup_id,
      p.updated_at,
      p.parcel_json,
      p.pickup_date,
      p.merchant_name,
      p.created_at,
      a.last_failure_reason as field_failure_code,
      coalesce(nullif(fe.exception_name_en,''), fr.reason_en, a.last_failure_reason) as field_failure_reason,
      fe.remarks as field_failure_note,
      a.last_failure_at as field_failure_at,
      ws.scan_type as latest_warehouse_event,
      ws.scan_note as latest_warehouse_note,
      ws.created_at as latest_warehouse_event_at,
      oe.to_status as latest_operation_event,
      oe.event_note as latest_operation_note,
      oe.created_at as latest_operation_event_at,
      se.event_code as latest_status_event_code,
      se.event_name as latest_status_event_name,
      se.source_module as latest_status_source,
      se.created_at as latest_status_event_at,
      cv.open_voice_count,
      cv.current_owner_department,
      cv.latest_customer_voice,
      cv.latest_internal_action,
      cv.escalation_flag,
      cv.sla_due_at,
      cv.latest_voice_priority,
      cv.latest_voice_status
    from page p
    left join public.be_delivery_attempt_state_v39 a on a.delivery_way_id=p.delivery_way_id
    left join public.be_delivery_failure_reasons fr on fr.reason_code=a.last_failure_reason
    left join lateral (
      select f.exception_name_en,f.remarks
      from public.be_parcel_exception_events f
      where f.delivery_way_id=p.delivery_way_id and f.process_type='DELIVERY'
        and f.exception_code=a.last_failure_reason
        and f.created_at between a.last_failure_at - interval '2 seconds' and a.last_failure_at + interval '2 seconds'
      order by f.created_at desc, f.id desc limit 1
    ) fe on true
    left join lateral (
      select w.scan_type, w.scan_note, w.created_at
      from public.be_warehouse_scan_events w
      where w.waybill_no = p.delivery_way_id
         or w.waybill_no = nullif(p.parcel_json->>'waybill_no', '')
      order by w.created_at desc nulls last
      limit 1
    ) ws on true
    left join lateral (
      select o.to_status, o.event_note, o.created_at
      from public.be_operational_events o
      where o.waybill_no = p.delivery_way_id
         or o.waybill_no = nullif(p.parcel_json->>'waybill_no', '')
      order by o.created_at desc nulls last
      limit 1
    ) oe on true
    left join lateral (
      select s.event_code, s.event_name, s.source_module, s.created_at
      from public.be_waybill_status_events s
      where s.waybill_no = p.delivery_way_id
         or s.waybill_no = nullif(p.parcel_json->>'waybill_no', '')
      order by s.created_at desc nulls last
      limit 1
    ) se on true
    left join lateral (
      select
        count(*) filter (where v.workflow_status not in ('CLOSED'))::integer as open_voice_count,
        (array_agg(v.current_department order by v.created_at desc))[1] as current_owner_department,
        (array_agg(v.customer_voice_text order by v.created_at desc))[1] as latest_customer_voice,
        (
          select a.action_note
          from public.be_customer_voice_actions a
          where a.customer_voice_id in (
            select vx.id from public.be_customer_voices vx where vx.delivery_way_id = p.delivery_way_id
          )
          order by a.created_at desc
          limit 1
        ) as latest_internal_action,
        exists (
          select 1
          from public.be_customer_voice_escalations e
          join public.be_customer_voices ve on ve.id = e.customer_voice_id
          where ve.delivery_way_id = p.delivery_way_id and e.status = 'PENDING'
        ) as escalation_flag,
        min(v.due_at) filter (where v.workflow_status not in ('CLOSED','RESOLVED')) as sla_due_at,
        (array_agg(v.priority order by v.created_at desc))[1] as latest_voice_priority,
        (array_agg(v.workflow_status order by v.created_at desc))[1] as latest_voice_status
      from public.be_customer_voices v
      where v.delivery_way_id = p.delivery_way_id
    ) cv on true
  ), rows_json as (
    select jsonb_build_object(
      'delivery_way_id', e.delivery_way_id,
      'waybill_no', coalesce(nullif(e.parcel_json->>'waybill_no',''), e.delivery_way_id),
      'pickup_id', e.pickup_id,
      'recipient_name', coalesce(e.parcel_json->>'recipient_name', e.parcel_json->>'customer_name'),
      'recipient_phone', coalesce(e.parcel_json->>'recipient_phone', e.parcel_json->>'contact_no_1', e.parcel_json->>'customer_phone'),
      'delivery_address', coalesce(nullif(e.parcel_json->>'recipient_address', ''), e.parcel_json->'financial_quote'->>'delivery_address'),
      'township', coalesce(e.parcel_json->>'township', e.parcel_json->>'delivery_township'),
      'ward', coalesce(e.parcel_json->>'ward', e.parcel_json->>'source_ward'),
      'postal_code', coalesce(e.parcel_json->>'postal_code', e.parcel_json->>'source_postal_code'),
      'branch_code', public.be_cs_resolve_parcel_branch(e.parcel_json),
      'merchant_name', e.merchant_name,
      'pickup_date', e.pickup_date,
      'destination', coalesce(nullif(e.parcel_json->>'handoff_station_name', ''),
        nullif(e.parcel_json->>'destination', ''), nullif(e.parcel_json->>'delivery_region', '')),
      'provider', e.parcel_json->'financial_quote'->>'service_provider_code',
      'item_price', e.parcel_json->>'item_price',
      'declared_delivery_fee', e.parcel_json->>'delivery_charges',
      'declared_cod', coalesce(e.parcel_json->>'merchant_stated_total_amount', case e.parcel_json->>'amount_entry_type'
        when 'DELIVERY_CHARGE_ONLY' then e.parcel_json->>'delivery_charges'
        when 'ITEM_PRICE_PLUS_DECLARED_DELIVERY' then (
          (e.parcel_json->>'item_price')::numeric + (e.parcel_json->>'delivery_charges')::numeric
        )::text
      end),
      'standard_delivery_fee', coalesce(e.parcel_json->>'base_tariff', e.parcel_json->'financial_quote'->>'base_tariff'),
      'maximum_delivery_fee', coalesce(e.parcel_json->'financial_quote'->>'max_delivery_fee',
        e.parcel_json->'financial_quote'->>'maximum_delivery_fee'),
      'weight_kg', e.parcel_json->>'weight_kg',
      'surcharge', e.parcel_json->>'surcharge',
      'remarks', coalesce(nullif(e.parcel_json->>'remark', ''), e.parcel_json->'financial_quote'->>'remarks'),
      'parcel_status', e.parcel_json->>'parcel_status',
      'warehouse_status', e.parcel_json->>'warehouse_status',
      'operation_status', coalesce(e.parcel_json->>'way_management_status', e.latest_operation_event),
      'finance_status', e.parcel_json->>'finance_status',
      'assigned_rider_code', coalesce(e.parcel_json->>'assigned_rider_code', e.parcel_json->>'rider_code'),
      'assigned_rider_name', coalesce(e.parcel_json->>'assigned_rider_name', e.parcel_json->>'rider_name'),
      'vehicle_plate', coalesce(e.parcel_json->>'vehicle_plate', e.parcel_json->>'assigned_vehicle_plate'),
      'wayplan_id', e.parcel_json->>'wayplan_id',
      'cod_amount', e.parcel_json->>'cod_amount',
      'latest_warehouse_event', e.latest_warehouse_event,
      'latest_warehouse_note', e.latest_warehouse_note,
      'latest_warehouse_event_at', e.latest_warehouse_event_at,
      'latest_operation_event', e.latest_operation_event,
      'latest_operation_note', e.latest_operation_note,
      'latest_operation_event_at', e.latest_operation_event_at,
      'latest_status_event_code', e.latest_status_event_code,
      'latest_status_event_name', e.latest_status_event_name,
      'latest_status_source', e.latest_status_source,
      'latest_status_event_at', e.latest_status_event_at,
      'open_voice_count', coalesce(e.open_voice_count, 0),
      'current_owner_department', e.current_owner_department,
      'latest_customer_voice', e.latest_customer_voice,
      'latest_internal_action', e.latest_internal_action,
      'escalation_flag', coalesce(e.escalation_flag, false),
      'sla_due_at', e.sla_due_at,
      'latest_voice_priority', e.latest_voice_priority,
      'latest_voice_status', e.latest_voice_status,
      'updated_at', e.updated_at
    ) || jsonb_build_object(
      'field_failure_code', e.field_failure_code,
      'field_failure_reason', e.field_failure_reason,
      'field_failure_note', e.field_failure_note,
      'field_failure_at', e.field_failure_at
    ) as row_json,
    e.updated_at, e.created_at, e.delivery_way_id,
    e.open_voice_count,
    e.escalation_flag,
    e.latest_voice_priority
    from enriched e
  )
  select jsonb_build_object(
    'ok', true,
    'summary', jsonb_build_object(
      'total_records', (select count(*) from searched),
      'open_voices', coalesce(sum(coalesce(open_voice_count, 0)), 0),
      'escalated', count(*) filter (where coalesce(escalation_flag, false)),
      'urgent', count(*) filter (where lower(coalesce(latest_voice_priority, '')) = 'urgent')
    ),
    'rows', coalesce(jsonb_agg(row_json order by updated_at desc nulls last, created_at desc nulls last, delivery_way_id), '[]'::jsonb),
    'townships', case when p_way is null then coalesce((select jsonb_agg(t order by t) from (
      select distinct nullif(parcel_json->>'township', '') as t from accessible
    ) towns where t is not null), '[]'::jsonb) else '[]'::jsonb end,
    'statuses', case when p_way is null then coalesce((select jsonb_agg(s order by s) from (
      select distinct coalesce(nullif(parcel_json->>'parcel_status', ''),
        nullif(parcel_json->>'way_management_status', ''), 'UNKNOWN') as s from accessible
    ) states), '[]'::jsonb) else '[]'::jsonb end
  )
  into v_result
  from rows_json;

  return coalesce(v_result, jsonb_build_object(
    'ok', true,
    'summary', jsonb_build_object('total_records', 0, 'open_voices', 0, 'escalated', 0, 'urgent', 0),
    'rows', '[]'::jsonb
  ));
end
$function$;

CREATE OR REPLACE FUNCTION public.be_warehouse_scan_lifecycle_snapshot_v211()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
DECLARE
  v_base jsonb:=public.be_warehouse_scan_lifecycle_snapshot_v164();
  v_rows jsonb;
  v_stats jsonb;
BEGIN
  WITH src AS MATERIALIZED (
    SELECT r.e,r.ord,
      upper(coalesce(nullif(r.e->>'canonical_delivery_way_id',''),
                     nullif(r.e->>'delivery_way_id',''))) AS way_id
    FROM jsonb_array_elements(coalesce(v_base->'rows','[]'::jsonb))
      WITH ORDINALITY r(e,ord)
  ),
  keys AS MATERIALIZED (SELECT DISTINCT way_id FROM src WHERE way_id IS NOT NULL),
  plans_ranked AS (
    SELECT m.delivery_way_id AS way_id,m.wayplan_id,m.membership_status,
       m.updated_at AS membership_updated_at,
       w.wayplan_status,coalesce(rv.review_status,'DRAFT') AS review_status,
       rv.dispatch_ready_at,
       row_number() OVER(PARTITION BY m.delivery_way_id ORDER BY
         CASE m.membership_status
           WHEN 'READY_FOR_DISPATCH' THEN 1
           WHEN 'PLANNED' THEN 2 ELSE 3 END,
         m.updated_at DESC NULLS LAST) AS rn
    FROM public.be_wayplan_membership_v40 m
    JOIN keys k ON k.way_id=m.delivery_way_id
    JOIN public.be_wayplan_dispatches w ON w.wayplan_id=m.wayplan_id
    LEFT JOIN public.be_wayplan_review_v43 rv ON rv.wayplan_id=m.wayplan_id
    WHERE m.membership_status IN ('PLANNED','READY_FOR_DISPATCH','DISPATCHED')
       AND upper(coalesce(w.wayplan_status,'')) NOT IN ('COMPLETED','CANCELLED')
  ),
  plans AS MATERIALIZED (SELECT * FROM plans_ranked WHERE rn=1),
  returns AS MATERIALIZED (
    SELECT h.delivery_way_id AS way_id,max(h.scanned_at) AS last_return,
           count(*)::int AS return_count
    FROM public.be_warehouse_return_scans_v39 h
    JOIN keys k ON k.way_id=h.delivery_way_id
    GROUP BY h.delivery_way_id
  ),
  reschedules AS MATERIALIZED (
    SELECT r.delivery_way_id AS way_id,r.requested_delivery_date,
           max(h.scanned_at) AS custody_return_at
    FROM public.be_delivery_reschedules_v71 r
    JOIN keys k ON k.way_id=r.delivery_way_id
    LEFT JOIN private.be_physical_warehouse_returns_v1 h
      ON h.delivery_way_id=r.delivery_way_id AND h.scanned_at>=r.requested_at
    WHERE r.status='ACTIVE'
    GROUP BY r.delivery_way_id,r.requested_delivery_date
  ),
  scans AS MATERIALIZED (
    SELECT d.delivery_way_id AS way_id,d.scan_status,d.scanned_at,
           d.wayplan_code
    FROM public.be_dispatch_scans_v39 d
    JOIN keys k ON k.way_id=d.delivery_way_id
  ),
  attempted AS MATERIALIZED (
    SELECT a.delivery_way_id AS way_id,a.last_status,a.consecutive_failures,a.last_failure_at,
           a.last_failure_reason,fr.reason_en
    
    FROM public.be_delivery_attempt_state_v39 a
    JOIN keys k ON k.way_id=a.delivery_way_id
    LEFT JOIN public.be_delivery_failure_reasons fr ON fr.reason_code=a.last_failure_reason
  ),
  source_history AS MATERIALIZED (
    SELECT s.delivery_way_id AS way_id,
       jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
          'wayplan_id',p.wayplan_id,
          'work_date',p.metadata->>'work_date',
          'plan_type',p.metadata->>'plan_type',
          'completion_basis',p.metadata->>'completion_basis',
          'reported_outcome',s.metadata->>'md_attested_outcome',
          'source_way_id',s.metadata->>'source_way_id',
          'source_file',p.metadata->>'source_file_name',
          'driver_name',p.driver_name,'helper_name',p.helper_name,
          'rider_name',p.rider_name,'vehicle_code',p.vehicle_code,
          'reason',s.metadata->'source_attempt_evidence'->>'reason',
          'verification',s.metadata->'source_attempt_evidence'->>'verification'
       )) ORDER BY p.metadata->>'work_date',p.wayplan_id) AS history
    FROM public.be_wayplan_dispatch_stops s
    JOIN keys k ON k.way_id=s.delivery_way_id
    JOIN public.be_wayplan_dispatches p ON p.wayplan_id=s.wayplan_id
    WHERE p.metadata->>'completion_basis'='MD_INSTRUCTED_ASSUMPTION'
      AND p.metadata->>'plan_type' IN ('OUTBOUND','THIRD_PARTY')
    GROUP BY s.delivery_way_id
  ),
  computed AS (
    SELECT s.e,s.ord,s.way_id, p.wayplan_id,p.membership_status,
       p.review_status,p.dispatch_ready_at,
       rs.requested_delivery_date,
       coalesce(rt.return_count,0) AS physical_returns,
       greatest(rt.last_return,rs.custody_return_at) AS last_return,
       rs.requested_delivery_date IS NOT NULL AND rs.custody_return_at IS NULL AS scheduled_return_pending,
       at.last_failure_reason,
       at.reason_en,
       at.last_failure_at,
       at.last_status in ('ATTEMPTED_FAILED','RTO') and at.last_failure_reason is not null
         and at.last_failure_at>coalesce(greatest(rt.last_return,rs.custody_return_at,ds.scanned_at),'-infinity'::timestamptz) as awaiting_field_return,
       CASE
         WHEN upper(coalesce(at.last_status,''))='RTO'
           OR upper(coalesce(s.e->>'delivery_status',''))='RTO'
           THEN 'RTO'
         WHEN upper(coalesce(at.last_status,''))='DELIVERED'
           OR upper(coalesce(s.e->>'delivery_status',''))='DELIVERED'
           THEN 'DELIVERED'
         WHEN rs.requested_delivery_date IS NOT NULL
           AND rs.requested_delivery_date>(now() at time zone 'Asia/Yangon')::date
           THEN 'SCHEDULED_HOLD'
         WHEN rs.requested_delivery_date IS NOT NULL AND rs.custody_return_at IS NULL
           THEN 'AWAITING_RETURN_SCAN'
         WHEN at.last_status='ATTEMPTED_FAILED' and at.last_failure_reason is not null
           and at.last_failure_at>coalesce(greatest(rt.last_return,rs.custody_return_at,ds.scanned_at),'-infinity'::timestamptz)
           THEN 'AWAITING_RETURN_SCAN'
         WHEN greatest(rt.last_return,rs.custody_return_at) IS NOT NULL
           AND (p.wayplan_id IS NULL
                OR coalesce(p.membership_updated_at,'epoch'::timestamptz)<=greatest(rt.last_return,rs.custody_return_at))
           THEN 'RETURNED_WAITING_REPLAN'
         WHEN ds.scan_status='SCANNED' AND p.wayplan_id IS NOT NULL
           AND ds.wayplan_code=p.wayplan_id
           THEN 'DISPATCH_SCANNED'
         WHEN p.wayplan_id IS NOT NULL
           AND p.membership_status='READY_FOR_DISPATCH'
           AND upper(p.review_status)='DISPATCH_READY'
           THEN 'DISPATCH_SCAN_REQUIRED'
         WHEN p.wayplan_id IS NOT NULL AND upper(p.review_status)='APPROVED'
           THEN 'SUPERVISOR_APPROVED_AWAITING_RELEASE'
         WHEN p.wayplan_id IS NOT NULL THEN 'IN_WAYPLAN_AWAITING_SUPERVISOR'
         WHEN coalesce((s.e->>'field_exception_pending')::boolean,false)
           THEN 'AWAITING_RETURN_SCAN'
         ELSE coalesce(nullif(s.e->>'dispatch_workflow_stage',''),'NOT_RECEIVED')
       END AS reconciled_stage,
       coalesce(h.history,'[]'::jsonb) AS history
    FROM src s
    LEFT JOIN plans p ON p.way_id=s.way_id
    LEFT JOIN returns rt ON rt.way_id=s.way_id
    LEFT JOIN reschedules rs ON rs.way_id=s.way_id
    LEFT JOIN scans ds ON ds.way_id=s.way_id
    LEFT JOIN attempted at ON at.way_id=s.way_id
    LEFT JOIN source_history h ON h.way_id=s.way_id
  ),
  current_custody AS MATERIALIZED (
    SELECT DISTINCT ON (ct.delivery_way_id)
      ct.delivery_way_id, nullif(btrim(ct.provider_code),'') AS provider_code
    FROM keys k
    JOIN public.be_provider_transfer_custody_v1 ct ON ct.delivery_way_id=k.way_id
    WHERE ct.physically_handed_over_at IS NOT NULL
      AND nullif(btrim(ct.provider_code),'') IS NOT NULL
    ORDER BY ct.delivery_way_id,ct.physically_handed_over_at DESC,ct.id DESC
  ),
  provider_routes AS MATERIALIZED (
    SELECT DISTINCT ON (d.delivery_way_id,d.pickup_id)
      d.delivery_way_id,d.pickup_id,d.delivery_route_mode,d.delivery_region,
      coalesce(ct.provider_code,nullif(btrim(cs.provider_code),'')) AS reported_provider,
      confirmation.provider_code AS confirmed_assignment
    FROM keys k
    JOIN public.be_data_entry_parcel_details d ON d.delivery_way_id=k.way_id
    LEFT JOIN current_custody ct ON ct.delivery_way_id=d.delivery_way_id
    LEFT JOIN public.be_thirdparty_cs_current_v1 cs ON cs.delivery_way_id=d.delivery_way_id
    LEFT JOIN private.be_warehouse_provider_assignment_confirmation_v1 confirmation
      ON confirmation.parcel_detail_id=d.id AND confirmation.delivery_way_id=d.delivery_way_id
    WHERE coalesce(d.parcel_status,'') <> 'duplicate_archived'
    ORDER BY d.delivery_way_id,d.pickup_id,d.updated_at DESC NULLS LAST,d.id
  ),
  provider_steps AS (
    SELECT c.*,
      CASE
        WHEN d.delivery_route_mode='ROYAL_EXPRESS' THEN 'Royal Express'
        WHEN d.delivery_route_mode='HIGHWAY_BUS_STATION' THEN 'ဂိတ်ချ · Highway station'
        WHEN d.delivery_region='NAYPYITAW' THEN 'Naypyitaw branch'
      END AS provider_route_label,
      CASE
        WHEN c.reconciled_stage IN ('RTO','DELIVERED','DISPATCH_SCANNED','DISPATCH_SCAN_REQUIRED','SCHEDULED_HOLD','AWAITING_RETURN_SCAN','RETURNED_WAITING_REPLAN')
          OR c.wayplan_id IS NOT NULL THEN NULL
        WHEN d.delivery_route_mode='ROYAL_EXPRESS' THEN
          CASE
            WHEN d.reported_provider IS NULL AND d.confirmed_assignment IS DISTINCT FROM 'ROYAL EXPRESS'
              THEN 'Verify the actual provider against the handoff manifest.'
            WHEN upper(d.reported_provider)<>coalesce(nullif(upper(btrim(d.confirmed_assignment)),''),'ROYAL EXPRESS') THEN
              format('Provider conflict: recorded provider is %s. Verify against the handoff receipt.',d.reported_provider)
          END
        WHEN d.delivery_route_mode='HIGHWAY_BUS_STATION' THEN
          CASE WHEN d.reported_provider IS NOT NULL AND upper(d.reported_provider) NOT IN ('H.TERMINAL DROP-OFF','ဂိတ်ချ')
            THEN format('Provider conflict: recorded provider is %s. Verify against the handoff receipt.',d.reported_provider) END
        WHEN d.delivery_region='NAYPYITAW' THEN
          CASE
            WHEN d.reported_provider IS NULL THEN 'Verify the branch as the actual provider against the transfer manifest.'
            WHEN upper(d.reported_provider) NOT IN ('NPT BRANCH','NAYPYITAW BRANCH') THEN
              format('Provider conflict: recorded provider is %s. Verify against the transfer manifest.',d.reported_provider)
          END
      END AS provider_next_step
    FROM computed c
    LEFT JOIN provider_routes d ON d.delivery_way_id=c.way_id AND d.pickup_id=c.e->>'pickup_id'
  ),
  final_rows AS MATERIALIZED (
    SELECT e || jsonb_build_object(
      'reported_source_history',history,
      'field_failure_code',last_failure_reason,
      'field_failure_reason',coalesce(reason_en,last_failure_reason),
      'field_failure_at',last_failure_at,
      'field_exception_pending',coalesce(awaiting_field_return,false) and reconciled_stage in ('AWAITING_RETURN_SCAN','RTO'),
      'pending_return_reason_code',case when scheduled_return_pending then 'CUSTOMER_REQUESTED_RESCHEDULE'
        when awaiting_field_return and reconciled_stage in ('AWAITING_RETURN_SCAN','RTO') then last_failure_reason end,
      'pending_return_reason_name',case when scheduled_return_pending then 'Customer requested a reschedule'
        when awaiting_field_return and reconciled_stage in ('AWAITING_RETURN_SCAN','RTO') then coalesce(reason_en,last_failure_reason) end,
      'dispatch_workflow_stage',reconciled_stage,
      'current_lifecycle_status',reconciled_stage,
      'active_wayplan_id',wayplan_id,
      'membership_status',membership_status,
      'supervisor_review_status',review_status,
      'supervisor_dispatch_ready_at',dispatch_ready_at,
      'rescheduled_delivery_date',requested_delivery_date,
      'scheduled_return_pending',scheduled_return_pending,
      'return_attempt_count',physical_returns,
      'physical_return_scan_count',physical_returns,
      'last_return_scan_at',last_return,
      'dispatch_scan_required',reconciled_stage='DISPATCH_SCAN_REQUIRED',
      'dispatch_scan_allowed',reconciled_stage='DISPATCH_SCAN_REQUIRED',
      'dispatch_status_source','WAREHOUSE_SET_BASED_RECONCILIATION_V212'
    ) || CASE WHEN provider_next_step IS NULL THEN '{}'::jsonb
      ELSE jsonb_build_object('provider_route_label',provider_route_label,
                              'provider_review_required',true,
                              'provider_next_step',provider_next_step,
                              'dispatch_scan_instruction',provider_route_label || ' — ' || provider_next_step)
    END AS e,ord,reconciled_stage AS stage
    FROM provider_steps
  )
  SELECT coalesce(jsonb_agg(e ORDER BY ord),'[]'::jsonb),
    jsonb_build_object(
      'rows',count(*),
      'ready_for_wayplan',count(*) FILTER(WHERE stage='READY_FOR_WAYPLAN'),
      'waiting_supervisor',count(*) FILTER(WHERE stage IN
        ('IN_WAYPLAN_AWAITING_SUPERVISOR','SUPERVISOR_APPROVED_AWAITING_RELEASE')),
      'dispatch_scan_required',count(*) FILTER(WHERE stage='DISPATCH_SCAN_REQUIRED'),
      'dispatch_scanned',count(*) FILTER(WHERE stage='DISPATCH_SCANNED'),
      'awaiting_return_scan',count(*) FILTER(WHERE stage='AWAITING_RETURN_SCAN'),
      'scheduled_hold',count(*) FILTER(WHERE stage='SCHEDULED_HOLD'),
      'returned_waiting_replan',count(*) FILTER(WHERE stage='RETURNED_WAITING_REPLAN'),
      'delivered',count(*) FILTER(WHERE stage='DELIVERED'),
      'rto',count(*) FILTER(WHERE stage='RTO')
    )
  INTO v_rows,v_stats
  FROM final_rows;
  RETURN v_base || jsonb_build_object(
    'rows',v_rows,
    'stats',coalesce(v_base->'stats','{}'::jsonb)||v_stats,
    'build','WAREHOUSE_SET_BASED_RECONCILIATION_V212',
    'dispatch_scan_reconciliation','SET_BASED_NO_PER_ROW_RPC_V212'
  );
END
$function$;

CREATE OR REPLACE FUNCTION public.be_field_team_delivery_action_v77(p_payload jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
declare
  v_identity jsonb:=public.be_current_field_team_identity();
  v_code text:=upper(coalesce(v_identity->>'worker_code',''));
  v_role text:=lower(coalesce(v_identity->>'role',''));
  v_action text:=lower(btrim(coalesce(p_payload->>'action',p_payload->>'source_action','')));
  v_way text:=coalesce(
    nullif(upper(btrim(p_payload->>'delivery_way_id')),''),
    nullif(upper(btrim(p_payload->>'tracking_no')),''),
    case when upper(coalesce(p_payload->>'pickup_id','')) ~ '^D[0-9]{4}-[A-Z0-9]+-[0-9]{3}$'
      then upper(btrim(p_payload->>'pickup_id')) end
  );
  v_wayplan text:=nullif(btrim(coalesce(p_payload->>'wayplan_id','')),'');
  v_lat numeric;
  v_lng numeric;
  v_result jsonb;
  v_operation text:=coalesce(
    nullif(btrim(p_payload->>'idempotency_key'),''),
    nullif(btrim(p_payload->>'operation_id'),''),
    gen_random_uuid()::text
  );
begin
  if auth.uid() is null then return jsonb_build_object('ok',false,'error','AUTHENTICATED_FIELD_SESSION_REQUIRED'); end if;
  if v_role not in ('rider','driver','helper') then return jsonb_build_object('ok',false,'error','FIELD_ROLE_NOT_RECOGNIZED'); end if;
  if v_way is null then raise exception 'DELIVERY_WAY_ID_REQUIRED' using errcode='22023'; end if;

  if v_action in ('deliver','delivered','verify_delivery','delivery_verified','exception','delivery_failed')
     and (
       exists(
         select 1
         from public.be_wayplan_dispatch_stops s
         where upper(s.delivery_way_id)=v_way
           and upper(coalesce(s.stop_status,s.rider_status,s.dispatch_status,'')) in ('DELIVERED','COMPLETED')
       )
       or exists(
         select 1
         from public.be_delivery_attempt_state_v39 a
         where upper(a.delivery_way_id)=v_way
           and upper(coalesce(a.last_status,''))='DELIVERED'
       )
     )
  then
    return jsonb_build_object(
      'ok',true,
      'delivery_way_id',v_way,
      'mobile_status','DELIVERED',
      'authoritative_success',true,
      'already_applied',true,
      'ignored_stale_action',v_action not in ('deliver','delivered','verify_delivery','delivery_verified'),
      'build','FIELD_DELIVERY_ACTION_V175B_IDEMPOTENT'
    );
  end if;

  if v_wayplan is null then
    select s.wayplan_id into v_wayplan
    from public.be_wayplan_dispatch_stops s
    where s.delivery_way_id=v_way
    order by s.updated_at desc nulls last limit 1;
  end if;

  if v_action in ('start_delivery','out_for_delivery') then
    -- V176: assigned Helper may start the van-delivery workflow.
    -- A prepared, current versioned route must not be rebuilt on every stop.
    -- The authoritative delivery action below still checks the signed-in
    -- worker's assignment, dispatch scan, and allowed status transition.
    if not exists (
      select 1
      from public.be_rider_route_runs_v46 rr
      join public.be_rider_route_stop_state_v46 rs
        on rs.wayplan_id=rr.wayplan_id and rs.delivery_way_id=v_way
      where rr.wayplan_id=v_wayplan
        and rr.route_version=(
          select max(rv.route_version)
          from public.be_wayplan_route_version_stops_v1 rv
          where rv.wayplan_id=v_wayplan
        )
    ) then
      perform public.be_rider_prepare_route_v77(v_wayplan,v_code);
    end if;

    v_result:=public.be_field_team_delivery_action(
      p_payload||jsonb_build_object('delivery_way_id',v_way,'wayplan_id',v_wayplan,'operation_id',v_operation)
    );
    -- Do not advance route progress if the authoritative stop update failed.
    if coalesce((v_result->>'ok')::boolean,false) is distinct from true then
      return coalesce(v_result,'{}'::jsonb) || jsonb_build_object(
        'ok',false,'error',coalesce(nullif(v_result->>'error',''),'START_DELIVERY_NOT_ACCEPTED'));
    end if;

    update public.be_rider_route_runs_v46
    set run_status=case when run_status in ('ASSIGNED','ACCEPTED') then 'IN_PROGRESS' else run_status end,
        accepted_by=coalesce(accepted_by,v_code),accepted_at=coalesce(accepted_at,now()),
        started_by=coalesce(started_by,v_code),started_at=coalesce(started_at,now()),updated_at=now()
    where wayplan_id=v_wayplan;

    return coalesce(v_result,'{}'::jsonb)||jsonb_build_object('route_prepared',true,'build','FIELD_DELIVERY_ACTION_V77_1');
  end if;

  if v_action in ('arrive_customer','arrived_at_customer','arrive_delivery','delivery_arrived') then
    -- V176: assigned Helper may record GPS-confirmed customer arrival.
    begin
      v_lat:=nullif(btrim(coalesce(p_payload->>'latitude',p_payload->>'lat','')),'')::numeric;
      v_lng:=nullif(btrim(coalesce(p_payload->>'longitude',p_payload->>'lng','')),'')::numeric;
    exception when others then
      raise exception 'VALID_GPS_REQUIRED_FOR_CUSTOMER_ARRIVAL' using errcode='22023';
    end;
    if v_lat is null or v_lng is null then raise exception 'GPS_REQUIRED_FOR_CUSTOMER_ARRIVAL' using errcode='22023'; end if;

    v_result:=public.be_rider_arrive_customer_v77(v_wayplan,v_way,v_code,v_lat,v_lng,'V77-ARRIVE-'||v_operation);

    update public.be_wayplan_dispatch_stops
    set stop_status='ARRIVED_AT_CUSTOMER',rider_status='ARRIVED_AT_CUSTOMER',
        dispatch_status='ARRIVED_AT_CUSTOMER',updated_at=now(),
        metadata=coalesce(metadata,'{}'::jsonb)||jsonb_build_object(
          'customer_arrived_at',now(),'arrival_latitude',v_lat,'arrival_longitude',v_lng,
          'arrival_distance_m',v_result->'distance_m','geo_verified',v_result->'geo_verified',
          'geofence_override_used',v_result->'override_used','worker_code',v_code,
          'worker_role',v_role,'build','V77_1')
    where wayplan_id=v_wayplan and delivery_way_id=v_way;

    update public.be_waybill_ledger
    set rider_status='ARRIVED_AT_CUSTOMER',updated_at=now(),
        metadata=coalesce(metadata,'{}'::jsonb)||jsonb_build_object(
          'customer_arrived_at',now(),'arrival_distance_m',v_result->'distance_m',
          'geo_verified',v_result->'geo_verified','geofence_override_used',v_result->'override_used','build','V77_1')
    where delivery_way_id=v_way or tracking_no=v_way;

    return coalesce(v_result,'{}'::jsonb)||jsonb_build_object(
      'action','arrive_customer','mobile_status','ARRIVED_AT_CUSTOMER','build','FIELD_DELIVERY_ARRIVAL_V77_1'
    );
  end if;

  if v_action in ('deliver','delivered','verify_delivery','delivery_verified') then
    if not exists(
      select 1 from public.be_rider_route_stop_state_v46 rs
      where rs.wayplan_id=v_wayplan and rs.delivery_way_id=v_way and rs.stop_status='ARRIVED'
        and (coalesce(rs.geo_verified,false) or exists(
          select 1 from public.be_rider_geofence_overrides_v50 o
          where o.wayplan_id=v_wayplan and o.delivery_way_id=v_way and o.used_at is not null
        ))
    ) then
      raise exception 'ARRIVAL_GEOFENCE_REQUIRED_BEFORE_DELIVERED' using errcode='22023';
    end if;

    if not exists(
      select 1 from public.be_wayplan_dispatch_stops s
      where s.wayplan_id=v_wayplan and s.delivery_way_id=v_way
        and upper(coalesce(s.stop_status,s.rider_status,s.dispatch_status,''))='ARRIVED_AT_CUSTOMER'
    ) then
      raise exception 'ARRIVED_AT_CUSTOMER_STATUS_REQUIRED_BEFORE_DELIVERED' using errcode='22023';
    end if;

    v_result:=public.be_field_team_delivery_action(
      p_payload||jsonb_build_object('delivery_way_id',v_way,'wayplan_id',v_wayplan,'operation_id',v_operation)
    );

    -- Do not advance route state when the authoritative delivery write was rejected.
    if coalesce((v_result->>'ok')::boolean,false) is distinct from true then
      return coalesce(v_result,'{}'::jsonb) || jsonb_build_object(
        'ok',false,'error',coalesce(nullif(v_result->>'error',''),'DELIVERY_MUTATION_NOT_ACCEPTED'));
    end if;

    update public.be_rider_route_stop_state_v46
    set stop_status='DELIVERED',updated_at=now()
    where wayplan_id=v_wayplan and delivery_way_id=v_way;

    update public.be_rider_route_runs_v46 rr
    set current_stop_sequence=(
          select min(rs.stop_sequence) from public.be_rider_route_stop_state_v46 rs
          where rs.wayplan_id=v_wayplan and rs.stop_status in ('PENDING','ARRIVED')
        ),
        run_status=case
          when not exists(
            select 1 from public.be_rider_route_stop_state_v46 rs
            where rs.wayplan_id=v_wayplan and rs.stop_status in ('PENDING','ARRIVED')
          ) then case when exists(
            select 1 from public.be_rider_route_stop_state_v46 rs
            where rs.wayplan_id=v_wayplan and rs.stop_status in ('FAILED','RTO')
          ) then 'COMPLETED_WITH_EXCEPTIONS' else 'COMPLETED' end
          else rr.run_status
        end,
        updated_at=now()
    where rr.wayplan_id=v_wayplan;

    return coalesce(v_result,'{}'::jsonb)||jsonb_build_object('build','FIELD_DELIVERY_ACTION_V77_1');
  end if;

  if v_action='exception' or v_action like '%delivery_exception%' or v_action like '%delivery_failed%' then
    -- Previously prepared route is retained; reporting a failure does not rerun route optimization.

    v_result:=public.be_field_team_delivery_action_v71(
      p_payload||jsonb_build_object('delivery_way_id',v_way,'wayplan_id',v_wayplan,'operation_id',v_operation)
    );

    if coalesce((v_result->>'ok')::boolean,false) is distinct from true then
      return coalesce(v_result,'{}'::jsonb)||jsonb_build_object('ok',false,'error',
        coalesce(nullif(v_result->>'error',''),'DELIVERY_FAILURE_NOT_RECORDED'));
    end if;

    -- The attempt recorder creates the canonical event. Store the submitted
    -- detail on that same event without creating another failure on retries.
    if not coalesce((v_result->>'duplicate_operation')::boolean,false)
       and nullif(btrim(coalesce(p_payload->>'remark',p_payload->>'remarks','')),'') is not null then
      update public.be_parcel_exception_events pe
      set remarks=left(btrim(coalesce(p_payload->>'remark',p_payload->>'remarks')),1000)
      from public.be_delivery_attempt_events_v39 a
      where a.operation_id=v_operation and a.delivery_way_id=v_way
        and pe.delivery_way_id=a.delivery_way_id and pe.process_type='DELIVERY'
        and pe.exception_code=a.reason and pe.created_at=a.created_at
        and nullif(btrim(pe.remarks),'') is null;
    end if;

    update public.be_rider_route_stop_state_v46
    set stop_status=case when upper(coalesce(v_result->>'mobile_status',v_result->>'status',''))='RTO' then 'RTO' else 'FAILED' end,
        updated_at=now()
    where wayplan_id=v_wayplan and delivery_way_id=v_way;

    update public.be_rider_route_runs_v46 rr
    set current_stop_sequence=(
          select min(rs.stop_sequence) from public.be_rider_route_stop_state_v46 rs
          where rs.wayplan_id=v_wayplan and rs.stop_status in ('PENDING','ARRIVED')
        ),
        run_status=case when not exists(
          select 1 from public.be_rider_route_stop_state_v46 rs
          where rs.wayplan_id=v_wayplan and rs.stop_status in ('PENDING','ARRIVED')
        ) then 'COMPLETED_WITH_EXCEPTIONS' else rr.run_status end,
        updated_at=now()
    where rr.wayplan_id=v_wayplan;

    return coalesce(v_result,'{}'::jsonb)||jsonb_build_object('build','FIELD_DELIVERY_EXCEPTION_V77_1');
  end if;

  return public.be_field_team_delivery_action(
    p_payload||jsonb_build_object('delivery_way_id',v_way,'wayplan_id',v_wayplan,'operation_id',v_operation)
  )||jsonb_build_object('build','FIELD_DELIVERY_ACTION_V77_1');
end;
$function$;

CREATE OR REPLACE FUNCTION public.be_field_team_delivery_action(p_payload jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_identity jsonb := public.be_current_field_team_identity();
  v_uid uuid := auth.uid();
  v_code text := upper(coalesce(v_identity->>'worker_code',''));
  v_email text := lower(coalesce(v_identity->>'email',''));
  v_role text := lower(coalesce(v_identity->>'role',''));
  v_action text := lower(btrim(coalesce(p_payload->>'action',p_payload->>'source_action','')));
  v_delivery_way_id text := coalesce(
    nullif(upper(btrim(p_payload->>'delivery_way_id')),''),
    case when upper(coalesce(p_payload->>'pickup_id','')) ~ '^D[0-9]{4}-[A-Z0-9]+-[0-9]{3}$' then upper(btrim(p_payload->>'pickup_id')) end,
    case when upper(coalesce(p_payload->>'pickup_way_id','')) ~ '^D[0-9]{4}-[A-Z0-9]+-[0-9]{3}$' then upper(btrim(p_payload->>'pickup_way_id')) end
  );
  v_wayplan_id text;
  v_parent_pickup_id text;
  v_stop_status text;
  v_wayplan_status text;
  v_rider_code text;
  v_driver_code text;
  v_helper_code text;
  v_required_cod numeric := 0;
  v_collected_cod numeric := 0;
  v_has_scan boolean := false;
  v_delivery_started_at timestamptz;
  v_recipient_name text := nullif(btrim(coalesce(p_payload->>'recipient_name','')),'');
  v_recipient_phone text := nullif(btrim(coalesce(p_payload->>'recipient_phone','')),'');
  v_proof_url text := nullif(btrim(coalesce(p_payload->>'proof_url','')),'');
  v_signature_url text := nullif(btrim(coalesce(p_payload->>'signature_url',p_payload->>'receiver_signature_url','')),'' );
  v_reason text := nullif(btrim(coalesce(p_payload->>'reason',p_payload->>'exception_reason',p_payload->>'remark',p_payload->>'remarks','')),'');
  v_operation_id text := coalesce(nullif(btrim(p_payload->>'operation_id'),''),gen_random_uuid()::text);
  v_failure jsonb := '{}'::jsonb;
  v_failure_status text;
  v_proof_check jsonb;
  v_allocations jsonb;
begin
  if v_uid is null then return jsonb_build_object('ok',false,'error','AUTHENTICATED_FIELD_SESSION_REQUIRED'); end if;
  if v_role not in ('rider','driver','helper') then return jsonb_build_object('ok',false,'error','FIELD_ROLE_NOT_RECOGNIZED'); end if;
  if v_delivery_way_id is null then raise exception 'DELIVERY_WAY_ID_REQUIRED: canonical D... DeliveryWayID required' using errcode='22023'; end if;

  select s.wayplan_id,
         coalesce(d.pickup_id,s.pickup_id,m.pickup_id,v_delivery_way_id),
         upper(coalesce(s.stop_status,s.rider_status,s.dispatch_status,'')),
         upper(coalesce(w.wayplan_status,'')),
         upper(coalesce(m.rider_code,w.rider_code,s.rider_code,'')),
         upper(coalesce(m.driver_code,w.driver_code,'')),
         upper(coalesce(m.helper_code,w.helper_code,'')),
         case when d.amount_entry_type='EXACT_COLLECTION_AMOUNT' and d.cod_amount is not null then d.cod_amount else coalesce(d.actual_collect,d.cod_amount,s.cod_amount,0) end,
         exists(select 1 from public.be_dispatch_scans_v39 ds where ds.delivery_way_id=s.delivery_way_id and ds.scan_status='SCANNED'),
         coalesce(
           nullif(s.metadata->>'delivery_started_at','')::timestamptz,
           case when upper(coalesce(s.stop_status,s.rider_status,s.dispatch_status,'')) in ('OUT_FOR_DELIVERY','ARRIVED_AT_CUSTOMER') then s.updated_at end
         )
    into v_wayplan_id,v_parent_pickup_id,v_stop_status,v_wayplan_status,v_rider_code,v_driver_code,v_helper_code,v_required_cod,v_has_scan,v_delivery_started_at
  from public.be_wayplan_dispatch_stops s
  join public.be_wayplan_dispatches w on w.wayplan_id=s.wayplan_id
  left join lateral (
    select mm.* from public.be_wayplan_membership_v40 mm
    where mm.wayplan_id=s.wayplan_id and mm.delivery_way_id=s.delivery_way_id
    order by mm.updated_at desc nulls last limit 1
  ) m on true
  join lateral (
    select dd.* from public.be_data_entry_parcel_details dd
    where dd.delivery_way_id=s.delivery_way_id
    order by dd.updated_at desc nulls last,dd.saved_at desc nulls last limit 1
  ) d on true
  where s.delivery_way_id=v_delivery_way_id
  order by s.updated_at desc nulls last
  limit 1
  for update of s;

  if not found then raise exception 'DELIVERY_NOT_FOUND_OR_NOT_REGISTERED: %',v_delivery_way_id using errcode='P0002'; end if;
  if not (case v_role when 'rider' then v_rider_code=v_code when 'driver' then v_driver_code=v_code when 'helper' then v_helper_code=v_code else false end) then
    raise exception 'DELIVERY_NOT_ASSIGNED_TO_SIGNED_IN_FIELD_WORKER: %',v_delivery_way_id using errcode='42501';
  end if;
  if v_wayplan_status in ('ON_HOLD','CANCELLED','DRAFT','REJECTED') then raise exception 'WAYPLAN_NOT_RELEASED_FOR_DELIVERY: % is %',v_wayplan_id,v_wayplan_status using errcode='22023'; end if;

  if v_action in ('start_delivery','out_for_delivery') then
    -- V176: assigned Helper may start the van-delivery workflow. Final delivery still requires Driver confirmation.
    if not v_has_scan then raise exception 'DISPATCH_SCAN_REQUIRED_BEFORE_DELIVERY: %',v_delivery_way_id using errcode='22023'; end if;
    if v_stop_status in ('DELIVERED','COMPLETED') then return jsonb_build_object('ok',true,'delivery_way_id',v_delivery_way_id,'action','start_delivery','mobile_status','DELIVERED','already_applied',true); end if;
    if v_stop_status in ('RTO','RETURN_TO_WAREHOUSE','CANCELLED') then raise exception 'DELIVERY_CANNOT_RESTART_FROM_STATUS: %',v_stop_status using errcode='22023'; end if;
    if v_stop_status='OUT_FOR_DELIVERY' then return jsonb_build_object('ok',true,'delivery_way_id',v_delivery_way_id,'action','start_delivery','mobile_status','OUT_FOR_DELIVERY','already_applied',true); end if;

    update public.be_wayplan_dispatch_stops
       set stop_status='OUT_FOR_DELIVERY',rider_status='OUT_FOR_DELIVERY',dispatch_status='OUT_FOR_DELIVERY',updated_at=now(),
           metadata=coalesce(metadata,'{}'::jsonb)||jsonb_build_object('rider_mobile_action','START_DELIVERY','worker_code',v_code,'worker_role',v_role,'delivery_started_at',now(),'action_at',now())
     where delivery_way_id=v_delivery_way_id and wayplan_id=v_wayplan_id;
    update public.be_data_entry_parcel_details set parcel_status='OUT_FOR_DELIVERY',updated_at=now() where delivery_way_id=v_delivery_way_id;
    update public.be_waybill_ledger
       set dispatch_status='OUT_FOR_DELIVERY',wayplan_status='OUT_FOR_DELIVERY',rider_status='OUT_FOR_DELIVERY',updated_at=now(),
           metadata=coalesce(metadata,'{}'::jsonb)||jsonb_build_object('rider_mobile_action','START_DELIVERY','worker_code',v_code,'delivery_started_at',now(),'action_at',now())
     where delivery_way_id=v_delivery_way_id or tracking_no=v_delivery_way_id;
    return jsonb_build_object('ok',true,'delivery_way_id',v_delivery_way_id,'pickup_id',v_parent_pickup_id,'wayplan_id',v_wayplan_id,'action','start_delivery','mobile_status','OUT_FOR_DELIVERY','required_cod',v_required_cod);
  end if;

  if v_action in ('deliver','delivered','verify_delivery','delivery_verified') then
    if v_role='helper' then return jsonb_build_object('ok',false,'error','PRIMARY_WORKER_REQUIRED','message','Only assigned rider or driver can finalize delivery.'); end if;
    if not v_has_scan then raise exception 'DISPATCH_SCAN_REQUIRED_BEFORE_DELIVERED: %',v_delivery_way_id using errcode='22023'; end if;
    if v_stop_status in ('DELIVERED','COMPLETED') then return jsonb_build_object('ok',true,'delivery_way_id',v_delivery_way_id,'action','deliver','mobile_status','DELIVERED','already_applied',true); end if;
    if v_stop_status not in ('OUT_FOR_DELIVERY','ARRIVED_AT_CUSTOMER') then raise exception 'START_DELIVERY_REQUIRED_BEFORE_DELIVERED: current status %',coalesce(v_stop_status,'NULL') using errcode='22023'; end if;
    if v_recipient_name is null then raise exception 'RECIPIENT_NAME_REQUIRED' using errcode='22023'; end if;
    if v_proof_url is null then raise exception 'DELIVERY_PROOF_PHOTO_REQUIRED' using errcode='22023'; end if;
    if v_signature_url is null then raise exception 'RECIPIENT_SIGNATURE_REQUIRED' using errcode='22023'; end if;
    begin v_collected_cod:=coalesce(nullif(btrim(p_payload->>'cod_collected_amount'),'')::numeric,0); exception when others then raise exception 'INVALID_COD_COLLECTED_AMOUNT' using errcode='22023'; end;
    if coalesce(v_required_cod,0)>0 and v_collected_cod<v_required_cod then raise exception 'COD_COLLECTION_REQUIRED: required %, collected %',v_required_cod,v_collected_cod using errcode='22023'; end if;

    v_allocations:=public.be_validate_collection_allocations_v215(p_payload->'payment_allocations',v_collected_cod);

    v_proof_check := public.be_validate_driver_helper_proof_v216(v_proof_url,v_delivery_way_id,v_parent_pickup_id,v_uid,v_delivery_started_at,v_signature_url);
    if not coalesce((v_proof_check->>'ok')::boolean,false) then raise exception '%',coalesce(v_proof_check->>'error','RIDER_DELIVERY_PROOF_INVALID') using errcode='42501'; end if;

    update public.be_wayplan_dispatch_stops
       set stop_status='DELIVERED',rider_status='DELIVERED',dispatch_status='DELIVERED',delivered_at=coalesce(delivered_at,now()),
           cod_collected=v_collected_cod,rider_proof_url=v_proof_url,proof_url=v_proof_url,receiver_name=v_recipient_name,receiver_phone=v_recipient_phone,receiver_signature_url=v_signature_url,failed_reason=null,updated_at=now(),
           metadata=coalesce(metadata,'{}'::jsonb)||jsonb_build_object('payment_allocations',v_allocations,'reported_collected_by_code',v_code,'reported_collected_by_name',v_identity->>'display_name','rider_mobile_action','DELIVERED','worker_code',v_code,'worker_role',v_role,'required_cod',v_required_cod,'cod_collected',v_collected_cod,'payment_mode',upper(coalesce(nullif(btrim(p_payload->>'payment_method'),''),nullif(btrim(p_payload->>'payment_mode'),''),'UNKNOWN')),'payment_reference',coalesce(nullif(btrim(p_payload->>'transaction_reference'),''),nullif(btrim(p_payload->>'payment_reference'),'')),'proof_url',v_proof_url,'signature_url',v_signature_url,'proof_validation',v_proof_check,'action_at',now())
     where delivery_way_id=v_delivery_way_id and wayplan_id=v_wayplan_id;
    update public.be_data_entry_parcel_details set parcel_status='DELIVERED',updated_at=now() where delivery_way_id=v_delivery_way_id;
    update public.be_waybill_ledger
       set dispatch_status='DELIVERED',wayplan_status='DELIVERED',rider_status='DELIVERED',delivered_at=coalesce(delivered_at,now()),cod_collected=v_collected_cod,rider_proof_url=v_proof_url,failed_reason=null,updated_at=now(),
           metadata=coalesce(metadata,'{}'::jsonb)||jsonb_build_object('rider_mobile_action','DELIVERED','worker_code',v_code,'required_cod',v_required_cod,'cod_collected',v_collected_cod,'proof_url',v_proof_url,'signature_url',v_signature_url,'proof_validation',v_proof_check,'action_at',now())
     where delivery_way_id=v_delivery_way_id or tracking_no=v_delivery_way_id;
    update public.be_wayplan_membership_v40
       set membership_status='COMPLETED',updated_at=now(),metadata=coalesce(metadata,'{}'::jsonb)||jsonb_build_object('rider_mobile_result','DELIVERED','result_at',now(),'worker_code',v_code)
     where wayplan_id=v_wayplan_id and delivery_way_id=v_delivery_way_id;
    perform public.be_record_delivery_success_v39(v_delivery_way_id,coalesce(nullif(v_email,''),v_code),v_operation_id);
    insert into public.audit_logs(action,table_name,actor_uid,actor_email,actor_role,entity_type,entity_id,after_data,metadata) values('FIELD_COLLECTION_REPORTED','be_wayplan_dispatch_stops',v_uid,v_email,v_role,'DELIVERY_COLLECTION',v_delivery_way_id,jsonb_build_object('payment_allocations',v_allocations,'collected',v_collected_cod),jsonb_build_object('wayplan_id',v_wayplan_id,'operation_id',v_operation_id));
    return jsonb_build_object('ok',true,'delivery_way_id',v_delivery_way_id,'pickup_id',v_parent_pickup_id,'wayplan_id',v_wayplan_id,'action','deliver','mobile_status','DELIVERED','required_cod',v_required_cod,'cod_collected',v_collected_cod,'proof_url',v_proof_url,'signature_url',v_signature_url,'proof_validation',v_proof_check);
  end if;

  if v_action='exception' or v_action like '%delivery_exception%' or v_action like '%delivery_failed%' then
    if v_reason is null then raise exception 'DELIVERY_EXCEPTION_REASON_REQUIRED' using errcode='22023'; end if;
    if v_stop_status in ('DELIVERED','COMPLETED') then raise exception 'DELIVERED_STOP_CANNOT_BE_FAILED' using errcode='22023'; end if;
    if v_proof_url is not null then
      v_proof_check := public.be_validate_rider_delivery_proof_v12_15(v_proof_url,v_delivery_way_id,v_parent_pickup_id,v_uid,v_delivery_started_at);
      if not coalesce((v_proof_check->>'ok')::boolean,false) then raise exception '%',coalesce(v_proof_check->>'error','RIDER_DELIVERY_PROOF_INVALID') using errcode='42501'; end if;
    end if;
    select public.be_record_delivery_failure_v39(v_delivery_way_id,v_reason,coalesce(nullif(v_email,''),v_code),v_operation_id) into v_failure;
    v_failure_status:=upper(coalesce(v_failure->>'status','ATTEMPTED_FAILED'));
    update public.be_wayplan_dispatch_stops
       set stop_status=case when v_failure_status='RTO' then 'RETURN_TO_WAREHOUSE' else 'FAILED_DELIVERY' end,
           rider_status=case when v_failure_status='RTO' then 'RTO' else 'DELIVERY_FAILED' end,dispatch_status=v_failure_status,failed_reason=v_reason,
           rider_proof_url=coalesce(v_proof_url,rider_proof_url),proof_url=coalesce(v_proof_url,proof_url),updated_at=now(),
           metadata=coalesce(metadata,'{}'::jsonb)||jsonb_build_object('rider_mobile_action','DELIVERY_EXCEPTION','worker_code',v_code,'worker_role',v_role,'failure_status',v_failure_status,'reason',v_reason,'proof_url',v_proof_url,'signature_url',v_signature_url,'proof_validation',v_proof_check,'action_at',now())
     where delivery_way_id=v_delivery_way_id and wayplan_id=v_wayplan_id;
    update public.be_data_entry_parcel_details set parcel_status=v_failure_status,updated_at=now() where delivery_way_id=v_delivery_way_id;
    update public.be_waybill_ledger
       set dispatch_status=v_failure_status,rider_status=v_failure_status,failed_reason=v_reason,rider_proof_url=coalesce(v_proof_url,rider_proof_url),updated_at=now(),
           metadata=coalesce(metadata,'{}'::jsonb)||jsonb_build_object('rider_mobile_action','DELIVERY_EXCEPTION','worker_code',v_code,'failure_status',v_failure_status,'reason',v_reason,'proof_url',v_proof_url,'signature_url',v_signature_url,'proof_validation',v_proof_check,'action_at',now())
     where delivery_way_id=v_delivery_way_id or tracking_no=v_delivery_way_id;
    if v_failure_status='RTO' then update public.be_wayplan_membership_v40 set membership_status='RTO',updated_at=now(),metadata=coalesce(metadata,'{}'::jsonb)||jsonb_build_object('rider_mobile_result','RTO','result_at',now(),'worker_code',v_code,'reason',v_reason) where wayplan_id=v_wayplan_id and delivery_way_id=v_delivery_way_id; end if;
    return v_failure||jsonb_build_object('ok',true,'delivery_way_id',v_delivery_way_id,'pickup_id',v_parent_pickup_id,'wayplan_id',v_wayplan_id,'action','exception','mobile_status',case when v_failure_status='RTO' then 'RTO' else 'DELIVERY_FAILED' end,'proof_url',v_proof_url,'signature_url',v_signature_url,'proof_validation',v_proof_check);
  end if;

  raise exception 'UNSUPPORTED_DELIVERY_ACTION: %',coalesce(nullif(v_action,''),'EMPTY') using errcode='22023';
end;
$function$;

CREATE OR REPLACE FUNCTION public.be_finance_predispatch_sync_from_parcel_v1()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
declare
  v_pickup public.be_portal_pickup_requests%rowtype;
  v_type text;
  v_cod numeric;
  v_policy jsonb;
  v_status text;
begin
  if new.delivery_way_id is null or btrim(new.delivery_way_id)='' then
    return new;
  end if;

  select * into v_pickup
  from public.be_portal_pickup_requests
  where pickup_id=new.pickup_id
  limit 1;

  v_type:=coalesce(
    nullif(btrim(v_pickup.payment_type),''),
    nullif(btrim(v_pickup.payment_method),''),
    nullif(btrim(v_pickup.payment_terms),''),
    'COD'
  );

  v_cod:=case when new.amount_entry_type='EXACT_COLLECTION_AMOUNT' and new.cod_amount is not null
    then new.cod_amount else greatest(coalesce(new.actual_collect,0),coalesce(new.cod_amount,0),0) end;
  v_policy:=public.be_finance_cod_policy_v2(v_type,v_cod,1);
  v_status:=coalesce(v_policy->>'finance_status','NOT_REQUIRED');

  insert into public.be_finance_predispatch_reviews_v1(
    delivery_way_id,pickup_id,parcel_sequence,merchant_code,merchant_name,payment_type,
    declared_item_value,delivery_region,cod_requested,cod_policy_status,cod_service_fee_rate,
    cod_service_fee_amount,finance_status,finance_required,source_snapshot,created_at,updated_at
  ) values (
    new.delivery_way_id,new.pickup_id,new.parcel_sequence,
    coalesce(new.merchant_id,v_pickup.merchant_code),v_pickup.merchant_name,v_type,
    v_cod,new.delivery_region,coalesce((v_policy->>'cod_requested')::boolean,false),
    coalesce(v_policy->>'cod_policy_status','NOT_EVALUATED'),
    coalesce((v_policy->>'fee_rate')::numeric,0),
    coalesce((v_policy->>'fee_amount')::numeric,0),
    v_status,coalesce((v_policy->>'finance_required')::boolean,false),
    jsonb_build_object(
      'policy_version',v_policy->>'policy_version',
      'financial_validation_status',new.financial_validation_status,
      'cod_amount',new.cod_amount,
      'actual_collect',new.actual_collect,
      'delivery_fee',new.delivery_fee,
      'item_price',new.item_price,
      'merchant_stated_total_amount',new.merchant_stated_total_amount,
      'township',new.township,
      'delivery_region',new.delivery_region,
      'financial_quote',coalesce(new.financial_quote,'{}'::jsonb)
    ),now(),now()
  )
  on conflict (delivery_way_id) do update
  set pickup_id=excluded.pickup_id,
      parcel_sequence=excluded.parcel_sequence,
      merchant_code=excluded.merchant_code,
      merchant_name=excluded.merchant_name,
      payment_type=excluded.payment_type,
      declared_item_value=excluded.declared_item_value,
      delivery_region=excluded.delivery_region,
      cod_requested=excluded.cod_requested,
      cod_policy_status=excluded.cod_policy_status,
      cod_service_fee_rate=excluded.cod_service_fee_rate,
      cod_service_fee_amount=excluded.cod_service_fee_amount,
      finance_required=excluded.finance_required,
      source_snapshot=excluded.source_snapshot,
      finance_status=case
        when public.be_finance_predispatch_reviews_v1.finance_status in ('APPROVED','REJECTED','HELD')
             and (public.be_finance_predispatch_reviews_v1.cod_policy_status=excluded.cod_policy_status or excluded.cod_policy_status='COD_SERVICE_FEE_ELIMINATED')
             and public.be_finance_predispatch_reviews_v1.declared_item_value=excluded.declared_item_value
          then public.be_finance_predispatch_reviews_v1.finance_status
        else excluded.finance_status
      end,
      reviewed_by=case
        when public.be_finance_predispatch_reviews_v1.cod_policy_status=excluded.cod_policy_status
             and public.be_finance_predispatch_reviews_v1.declared_item_value=excluded.declared_item_value
          then public.be_finance_predispatch_reviews_v1.reviewed_by else null end,
      reviewed_at=case
        when public.be_finance_predispatch_reviews_v1.cod_policy_status=excluded.cod_policy_status
             and public.be_finance_predispatch_reviews_v1.declared_item_value=excluded.declared_item_value
          then public.be_finance_predispatch_reviews_v1.reviewed_at else null end,
      review_note=case
        when public.be_finance_predispatch_reviews_v1.cod_policy_status=excluded.cod_policy_status
             and public.be_finance_predispatch_reviews_v1.declared_item_value=excluded.declared_item_value
          then public.be_finance_predispatch_reviews_v1.review_note else null end,
      updated_at=now();

  update public.be_portal_pickup_requests p
  set finance_pre_dispatch_status=case
      when exists(
        select 1 from public.be_finance_predispatch_reviews_v1 r
        where r.pickup_id=p.pickup_id
          and r.finance_status in ('PENDING_FINANCE','PENDING_VALUE','PENDING_DATA_ENTRY','HELD','REJECTED','NOT_ELIGIBLE')
      ) then 'REVIEW_REQUIRED'
      else 'CLEARED'
    end,
    cod_service_fee_amount=coalesce((
      select sum(r.cod_service_fee_amount)
      from public.be_finance_predispatch_reviews_v1 r
      where r.pickup_id=p.pickup_id
    ),0),
    cod_service_fee_rate=coalesce((
      select max(coalesce(r.cod_service_fee_rate,0))
      from public.be_finance_predispatch_reviews_v1 r
      where r.pickup_id=p.pickup_id
    ),0),
    cod_policy_status=coalesce((
      select case
        when bool_or(r.cod_policy_status='ADVANCE_SETTLEMENT_2_PERCENT_ABOVE_200000')
          then 'ADVANCE_SETTLEMENT_2_PERCENT_ABOVE_200000'
        when bool_or(r.cod_policy_status='COD_FEE_0_2_PERCENT_ABOVE_300000')
          then 'COD_FEE_0_2_PERCENT_ABOVE_300000'
        when bool_or(r.cod_policy_status='COD_FEE_FLAT_200_PER_PARCEL_100001_TO_300000')
          then 'COD_FEE_FLAT_200_PER_PARCEL_100001_TO_300000'
        when bool_or(r.cod_policy_status='COD_SERVICE_FEE_ELIMINATED') then 'COD_SERVICE_FEE_ELIMINATED'
        when bool_or(r.cod_requested)
          then 'COD_FEE_FREE_0_TO_100000'
        else 'NOT_APPLICABLE'
      end
      from public.be_finance_predispatch_reviews_v1 r
      where r.pickup_id=p.pickup_id
    ),p.cod_policy_status),
    updated_at=now()
  where p.pickup_id=new.pickup_id;

  return new;
end;
$function$;

-- Make the saved exact collection (including zero) authoritative for open stops.
-- Weight decisions already update the registered amount before updating the stop.
create or replace function private.be_apply_exact_stop_collection_v1()
returns trigger language plpgsql security definer
set search_path='pg_catalog','pg_temp'
as $body$
declare v_cod numeric;
begin
  if new.delivery_way_id is null or new.delivered_at is not null or coalesce(new.cod_collected,0)<>0
     or upper(coalesce(new.stop_status,'PENDING')) not in
        ('DRAFT','PENDING','PLANNED','READY','READY_FOR_DISPATCH','READY_FOR_DELIVERY','DISPATCHED',
         'LOADED_TO_VEHICLE','HANDOVER_TO_RIDER','HANDOVER_TO_DRIVER','RIDER_ACCEPTED',
         'DELIVERY_ACCEPTED','ACCEPTED_FOR_DELIVERY','OUT_FOR_DELIVERY','ARRIVED_AT_CUSTOMER') then
    return new;
  end if;
  select case when d.amount_entry_type='EXACT_COLLECTION_AMOUNT' then d.cod_amount end into v_cod
  from public.be_data_entry_parcel_details d
  where d.delivery_way_id=new.delivery_way_id and coalesce(d.parcel_status,'')<>'duplicate_archived'
  order by d.updated_at desc nulls last,d.id desc limit 1;
  if v_cod is not null and v_cod>=0 then
    new.cod_amount:=v_cod;
    new.amount_to_collect:=v_cod;
  end if;
  return new;
end
$body$;
revoke all on function private.be_apply_exact_stop_collection_v1() from public,anon,authenticated;
create or replace trigger be_apply_exact_stop_collection_v1
before insert or update of cod_amount,amount_to_collect on public.be_wayplan_dispatch_stops
for each row execute function private.be_apply_exact_stop_collection_v1();

-- Repair open current stops only. Collected and closed accounts remain ledger evidence.
with candidates as (
  select s.id,d.cod_amount from public.be_wayplan_dispatch_stops s
  join public.be_wayplan_dispatches w on w.wayplan_id=s.wayplan_id
  join lateral (
    select pd.cod_amount,pd.amount_entry_type,pd.parcel_status
    from public.be_data_entry_parcel_details pd
    where pd.delivery_way_id=s.delivery_way_id and coalesce(pd.parcel_status,'')<>'duplicate_archived'
    order by pd.updated_at desc nulls last,pd.id desc limit 1
  ) d on true
  where w.wayplan_status not in ('COMPLETED','CANCELLED','CANCELED','REJECTED')
    and d.amount_entry_type='EXACT_COLLECTION_AMOUNT' and d.cod_amount>=0
    and upper(coalesce(d.parcel_status,'')) not in ('DELIVERED','COMPLETED','RTO','CLOSED','CANCELLED','CANCELED')
    and (s.cod_amount is distinct from d.cod_amount or (s.amount_to_collect is not null and s.amount_to_collect is distinct from d.cod_amount))
    and s.delivered_at is null and coalesce(s.cod_collected,0)=0
    and upper(coalesce(s.stop_status,'PENDING')) in
       ('DRAFT','PENDING','PLANNED','READY','READY_FOR_DISPATCH','READY_FOR_DELIVERY','DISPATCHED',
        'LOADED_TO_VEHICLE','HANDOVER_TO_RIDER','HANDOVER_TO_DRIVER','RIDER_ACCEPTED',
        'DELIVERY_ACCEPTED','ACCEPTED_FOR_DELIVERY','OUT_FOR_DELIVERY','ARRIVED_AT_CUSTOMER')
    and private.be_current_operational_way_v1(s.delivery_way_id)
    and not exists (select 1 from public.be_finance_cod_settlements_v48 f where f.delivery_way_id=s.delivery_way_id
      and (f.delivered_at is not null or f.settled_at is not null or greatest(f.reported_collected,f.rider_remittance,f.settled_amount)>0))
)
update public.be_wayplan_dispatch_stops s set cod_amount=c.cod_amount,amount_to_collect=c.cod_amount
from candidates c where c.id=s.id and s.delivered_at is null and coalesce(s.cod_collected,0)=0
  and upper(coalesce(s.stop_status,'PENDING')) in
     ('DRAFT','PENDING','PLANNED','READY','READY_FOR_DISPATCH','READY_FOR_DELIVERY','DISPATCHED',
      'LOADED_TO_VEHICLE','HANDOVER_TO_RIDER','HANDOVER_TO_DRIVER','RIDER_ACCEPTED',
      'DELIVERY_ACCEPTED','ACCEPTED_FOR_DELIVERY','OUT_FOR_DELIVERY','ARRIVED_AT_CUSTOMER');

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
    case when p.amount_entry_type='EXACT_COLLECTION_AMOUNT' and p.cod_amount is not null
      then p.cod_amount else coalesce(s.cod_amount,s.amount_to_collect,p.actual_collect,p.cod_amount,0) end cod_amount,
    coalesce(p.delivery_charges,p.delivery_fee,0) delivery_charges,
    case when p.amount_entry_type='EXACT_COLLECTION_AMOUNT' and p.cod_amount is not null
      then p.cod_amount else coalesce(s.cod_amount,s.amount_to_collect,p.actual_collect,p.cod_amount,0)+coalesce(p.delivery_charges,p.delivery_fee,0) end total_collected_amount,
    s.failed_reason as field_failure_code,
    coalesce(fr.reason_en,s.failed_reason) as field_failure_reason,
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
    p.pickup_id,coalesce(c.corrected_code,p.merchant_id) merchant_code,c.corrected_name merchant_name,
    outcome.status as parcel_outcome
  from public.be_wayplan_dispatch_stops s
  join active_wayplans w on w.wayplan_id=s.wayplan_id
  left join public.be_wayplan_membership_v40 m on m.wayplan_id=s.wayplan_id and m.delivery_way_id=s.delivery_way_id
  left join public.be_data_entry_parcel_details p on p.delivery_way_id=s.delivery_way_id
  left join public.be_delivery_failure_reasons fr on fr.reason_code=s.failed_reason
  left join private.be_reviewed_parcel_merchant_identity_v1 c on c.delivery_way_id=s.delivery_way_id and c.review_status='CONFIRMED_IDENTITY'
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
