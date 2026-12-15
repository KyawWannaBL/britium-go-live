CREATE OR REPLACE FUNCTION private.be_verified_manual_way_ids(p_system_way_id text)
RETURNS text[]
LANGUAGE sql
STABLE
SET search_path TO ''
AS $$
  SELECT coalesce(array_agg(a.alias_way_id ORDER BY a.alias_way_id), ARRAY[]::text[])
  FROM public.be_delivery_way_id_aliases_v33 a
  WHERE a.canonical_way_id = p_system_way_id
    AND a.source_kind IN ('NOV2026_FINANCE_WORKBOOK_VERIFIED', 'MANUAL_WAY_ID_VERIFIED');
$$;

REVOKE ALL ON FUNCTION private.be_verified_manual_way_ids(text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.be_finance_third_party_settlements_v1(p_status text, p_search text, p_from date, p_to date, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_result jsonb;
begin
  perform private.be_require_third_party_finance();
  if p_status is null or p_status not in ('PENDING','CONFIRMED') or p_from > p_to then
    raise exception 'Select a valid status and date range';
  end if;
  if p_status = 'CONFIRMED' then
    with matches as materialized (
      select s.* from private.be_third_party_way_settlements s
      where (nullif(btrim(p_search),'') is null or
             strpos(lower(concat_ws(' ',s.delivery_way_id,s.provider_code,s.merchant_code,s.settlement_reference)), lower(btrim(p_search))) > 0 or upper(btrim(p_search)) = ANY(private.be_verified_manual_way_ids(s.delivery_way_id)))
        and (p_from is null or s.confirmed_at >= (p_from::timestamp at time zone 'Asia/Yangon'))
        and (p_to is null or s.confirmed_at < ((p_to + 1)::timestamp at time zone 'Asia/Yangon'))
    ), page as (
      select * from matches order by confirmed_at desc, delivery_way_id limit 50 offset greatest(0,p_offset)
    )
    select jsonb_build_object('total',(select count(*) from matches),
      'britium_income_mmk',(select coalesce(sum(britium_income_mmk),0) from matches),
      'rows',coalesce(jsonb_agg((to_jsonb(page) || jsonb_build_object('manual_way_ids',private.be_verified_manual_way_ids(page.delivery_way_id))) order by confirmed_at desc,delivery_way_id),'[]'::jsonb))
    into v_result from page;
  else
    with matches as materialized (
      select q.* from private.be_third_party_way_settlement_queue q
      where not exists (select 1 from private.be_third_party_way_settlements s where s.delivery_way_id = q.delivery_way_id)
        and (nullif(btrim(p_search),'') is null or
             
             strpos(lower(concat_ws(' ',q.delivery_way_id,q.provider_code,q.merchant_code)), lower(btrim(p_search))) > 0
             or regexp_replace(upper(q.delivery_way_id),'-0+([0-9]+)$','-\1') =
                regexp_replace(upper(btrim(p_search)),'-0+([0-9]+)$','-\1')
             or exists(select 1 from public.be_delivery_way_id_aliases_v33 a
                       where a.canonical_way_id=q.delivery_way_id and a.alias_way_id=upper(btrim(p_search))))

    ), page as (
      select * from matches
      order by (outcome = 'DELIVERED' and ready_for_finance) desc, delivery_way_id desc
      limit 50 offset greatest(0,p_offset)
    )
    select jsonb_build_object('total',(select count(*) from matches),
      'providers',(select coalesce(jsonb_agg(jsonb_build_object('provider_code',provider_code,'display_name',display_name)
                            order by display_name),'[]'::jsonb)
                   from public.be_data_entry_service_providers
                   where is_active and provider_type in ('OUTSOURCE','TERMINAL')),
      'rows',coalesce(jsonb_agg((to_jsonb(page) || jsonb_build_object('manual_way_ids',private.be_verified_manual_way_ids(page.delivery_way_id)))
        order by (outcome = 'DELIVERED' and ready_for_finance) desc, delivery_way_id desc),'[]'::jsonb))
    into v_result from page;
  end if;
  return v_result;
end;
$function$;

CREATE OR REPLACE FUNCTION private.be_daily_merchant_parcel_activity(p_action text, p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_today date := timezone('Asia/Yangon', now())::date;
  v_day date := coalesce(nullif(p_payload->>'date', '')::date, v_today);
  v_way text := upper(btrim(coalesce(p_payload->>'way_id', '')));
  v_code text;
  v_branch text;
  v_region text;
  v_township text;
  v_created timestamptz;
  v_role text;
  v_data jsonb;
  v_outcome text := upper(coalesce(p_payload->>'outcome', ''));
  v_exception text := nullif(upper(btrim(p_payload->>'exception')), '');
  v_message text := nullif(btrim(p_payload->>'message'), '');
  v_provider text := nullif(btrim(p_payload->>'provider'), '');
  v_decision text := upper(coalesce(p_payload->>'decision', ''));
  v_revision integer := coalesce((p_payload->>'revision')::integer, 0);
  v_page integer := coalesce((p_payload->>'page')::integer, 1);
  v_changed integer;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in to continue.' USING ERRCODE = '42501';
  END IF;
  IF v_day > v_today OR v_page NOT BETWEEN 1 AND 10000 THEN
    RAISE EXCEPTION 'Invalid report date or page.' USING ERRCODE = '22023';
  END IF;

  IF p_action IN ('cs_lookup', 'cs_save') THEN
    v_role := lower(regexp_replace(btrim(coalesce(public.be_current_user_role(), public.be_current_role(), '')), '[ _-]+', '_', 'g'));
    IF v_role NOT IN ('customer_service','cs','support','super_admin','superadmin','admin','app_owner') THEN
      RAISE EXCEPTION 'Customer Service access is required.' USING ERRCODE = '42501';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.be_delivery_way_id_registry WHERE delivery_way_id = v_way) THEN
      v_way := coalesce((
        SELECT a.canonical_way_id
        FROM public.be_delivery_way_id_aliases_v33 a
        WHERE a.alias_way_id = v_way
          AND a.source_kind IN ('NOV2026_FINANCE_WORKBOOK_VERIFIED', 'MANUAL_WAY_ID_VERIFIED')
      ), v_way);
    END IF;
    SELECT upper(btrim(d.merchant_id)), p.branch_code, d.delivery_region,
           coalesce(p.delivery_township, p.pickup_township, d.township), d.created_at
    INTO v_code, v_branch, v_region, v_township, v_created
    FROM public.be_data_entry_parcel_details d
    LEFT JOIN LATERAL (
      SELECT b.branch_code, b.delivery_township, b.pickup_township
      FROM public.be_portal_pickup_requests b
      WHERE d.pickup_id IN (b.pickup_id, b.pickup_way_id, b.canonical_pickup_id)
        AND upper(btrim(b.merchant_code)) = upper(btrim(d.merchant_id))
      ORDER BY (b.pickup_id = d.pickup_id) DESC, b.pickup_id
      LIMIT 1
    ) p ON true
    WHERE d.delivery_way_id = v_way
      AND private.be_current_operational_way_v1(d.delivery_way_id)
      AND nullif(btrim(d.merchant_id), '') IS NOT NULL
      AND NOT EXISTS (
        SELECT 1 FROM public.be_data_entry_parcel_details other
        WHERE other.delivery_way_id = d.delivery_way_id
          AND upper(btrim(other.merchant_id)) IS DISTINCT FROM upper(btrim(d.merchant_id))
      )
    ORDER BY d.updated_at DESC NULLS LAST
    LIMIT 1;
    IF v_code IS NULL OR NOT coalesce(
      public.be_customer_service_can_manage_pickup_request(v_branch, v_township, 'read')
      OR public.be_employee_can_access_territory(NULL, v_branch, v_township, 'read'),
      false
    ) THEN
      RAISE EXCEPTION 'Way ID is unavailable in your Customer Service territory.' USING ERRCODE = '42501';
    END IF;

    IF p_action = 'cs_save' THEN
      IF v_day < timezone('Asia/Yangon', v_created)::date OR v_outcome NOT IN
        ('DELIVERED','FAILED','HANDED_TO_PARTNER','RTO','POSTPONED','NO_ATTEMPT')
        OR v_message IS NULL OR char_length(v_message) > 1000 OR char_length(v_provider) > 100
        OR (v_exception IS NOT NULL AND (v_outcome IN ('DELIVERED','HANDED_TO_PARTNER')
          OR v_exception NOT IN ('PHONE_OFF','NOT_ANSWERING','RECIPIENT_ABSENT','RECIPIENT_REFUSED','ADDRESS_INCORRECT','CUSTOMER_REQUESTED_POSTPONEMENT','OTHER_CUSTOMER_EXCEPTION'))) THEN
        RAISE EXCEPTION 'Check the date, outcome, provider and customer exception.' USING ERRCODE = '22023';
      END IF;
      IF v_revision = 0 THEN
        INSERT INTO private.be_daily_merchant_parcel_updates
          (merchant_code, delivery_way_id, activity_date, outcome, provider, customer_exception, merchant_message, updated_by)
        VALUES (v_code, v_way, v_day, v_outcome, v_provider, v_exception, v_message, auth.uid())
        ON CONFLICT DO NOTHING;
        GET DIAGNOSTICS v_changed = ROW_COUNT;
      ELSE
        UPDATE private.be_daily_merchant_parcel_updates
        SET outcome=v_outcome, provider=v_provider, customer_exception=v_exception, merchant_message=v_message,
            revision=revision+1, updated_at=now(), updated_by=auth.uid(),
            merchant_decision=NULL, merchant_response=NULL, decided_at=NULL, decided_by=NULL
        WHERE merchant_code=v_code AND delivery_way_id=v_way AND activity_date=v_day AND revision=v_revision
          AND (outcome, provider, customer_exception, merchant_message)
            IS DISTINCT FROM (v_outcome, v_provider, v_exception, v_message);
        GET DIAGNOSTICS v_changed = ROW_COUNT;
        IF v_changed = 0 AND EXISTS (
          SELECT 1 FROM private.be_daily_merchant_parcel_updates
          WHERE merchant_code=v_code AND delivery_way_id=v_way AND activity_date=v_day AND revision=v_revision
            AND (outcome, provider, customer_exception, merchant_message)
              IS NOT DISTINCT FROM (v_outcome, v_provider, v_exception, v_message)
        ) THEN v_changed := 1; END IF;
      END IF;
      IF v_changed = 0 THEN
        RAISE EXCEPTION 'This update changed. Reload the parcel before saving.' USING ERRCODE = '40001';
      END IF;
    END IF;

    SELECT to_jsonb(u) - 'updated_by' - 'decided_by' INTO v_data
    FROM private.be_daily_merchant_parcel_updates u
    WHERE u.merchant_code=v_code AND u.delivery_way_id=v_way AND u.activity_date=v_day;
    RETURN jsonb_build_object('way_id',v_way,'manual_way_ids',private.be_verified_manual_way_ids(v_way),'merchant_code',v_code,'branch',coalesce(v_region,v_branch),'update',v_data);
  END IF;

  v_code := private.be_merchant_portal_identity_v2()->>'merchant_code';
  IF p_action = 'respond' THEN
    IF v_decision NOT IN ('CONFIRMED','DISPUTED') OR char_length(v_message) > 1000
       OR (v_decision = 'DISPUTED' AND v_message IS NULL) THEN
      RAISE EXCEPTION 'Enter a response for a disputed exception.' USING ERRCODE = '22023';
    END IF;
    UPDATE private.be_daily_merchant_parcel_updates
    SET merchant_decision=v_decision, merchant_response=v_message, decided_at=now(), decided_by=auth.uid(), revision=revision+1
    WHERE merchant_code=v_code AND delivery_way_id=v_way AND activity_date=v_day
      AND revision=v_revision AND customer_exception IS NOT NULL AND merchant_decision IS NULL;
    GET DIAGNOSTICS v_changed = ROW_COUNT;
    IF v_changed = 0 THEN
      RAISE EXCEPTION 'This exception is unavailable or already answered. Refresh the report.' USING ERRCODE = '40001';
    END IF;
    RETURN jsonb_build_object('ok',true);
  END IF;

  IF p_action <> 'report' THEN
    RAISE EXCEPTION 'Unknown daily activity action.' USING ERRCODE = '22023';
  END IF;

  WITH owned AS MATERIALIZED (
    SELECT DISTINCT ON (m.delivery_way_id) m.delivery_way_id, m.planned_provider, m.delivered_at,
           m.last_return_scanned_at, m.provider, m.provider_outcome, m.provider_updated_at
    FROM private.be_merchant_shipments_v2 m
    WHERE upper(btrim(m.merchant_code))=v_code
      AND NOT EXISTS (
        SELECT 1 FROM private.be_merchant_shipments_v2 other
        WHERE other.delivery_way_id=m.delivery_way_id
          AND nullif(upper(btrim(other.merchant_code)),'') IS DISTINCT FROM v_code
      )
    ORDER BY m.delivery_way_id,m.updated_at DESC NULLS LAST
  ), raw_events AS (
    SELECT o.delivery_way_id, 'DELIVERED' AS outcome, o.planned_provider AS provider, o.delivered_at AS happened_at, 'System' AS source
    FROM owned o WHERE o.provider_outcome IS NULL AND timezone('Asia/Yangon',o.delivered_at)::date=v_day
    UNION ALL
    SELECT o.delivery_way_id, 'DISPATCHED', o.planned_provider, d.dispatch_scanned_at, 'System'
    FROM owned o JOIN public.be_data_entry_parcel_details d USING(delivery_way_id)
    WHERE upper(btrim(d.merchant_id))=v_code AND timezone('Asia/Yangon',d.dispatch_scanned_at)::date=v_day
    UNION ALL
    SELECT o.delivery_way_id, 'DELIVERED', o.planned_provider, j.delivered_at, 'System'
    FROM owned o JOIN public.be_v_rider_delivery_wayplan_jobs j USING(delivery_way_id)
    WHERE timezone('Asia/Yangon',j.delivered_at)::date=v_day
    UNION ALL
    SELECT o.delivery_way_id, a.result_status, o.planned_provider, a.created_at, 'System'
    FROM owned o JOIN public.be_delivery_attempt_events_v39 a USING(delivery_way_id)
    WHERE timezone('Asia/Yangon',a.created_at)::date=v_day AND a.result_status IN ('DELIVERED','ATTEMPTED_FAILED','RTO')
    UNION ALL
    SELECT o.delivery_way_id, 'RETURN_RECEIVED', o.planned_provider, o.last_return_scanned_at, 'System'
    FROM owned o WHERE timezone('Asia/Yangon',o.last_return_scanned_at)::date=v_day
    UNION ALL
    SELECT o.delivery_way_id, 'HANDED_TO_PARTNER', t.provider_code, t.physically_handed_over_at, 'System'
    FROM owned o JOIN public.be_provider_transfer_custody_v1 t USING(delivery_way_id)
    WHERE timezone('Asia/Yangon',t.physically_handed_over_at)::date=v_day
    UNION ALL
    SELECT o.delivery_way_id, h.outcome, h.provider_code, h.created_at, 'Partner confirmation'
    FROM owned o JOIN public.be_thirdparty_cs_event_history_v1 h USING(delivery_way_id)
    WHERE upper(btrim(h.merchant_code))=v_code AND timezone('Asia/Yangon',h.created_at)::date=v_day
    UNION ALL
    SELECT o.delivery_way_id, o.provider_outcome, o.provider, o.provider_updated_at, 'Partner confirmation'
    FROM owned o
    WHERE timezone('Asia/Yangon',o.provider_updated_at)::date=v_day
      AND NOT EXISTS (SELECT 1 FROM public.be_thirdparty_cs_event_history_v1 h
        WHERE h.delivery_way_id=o.delivery_way_id AND upper(btrim(h.merchant_code))=v_code)
    UNION ALL
    SELECT o.delivery_way_id, coalesce(nullif(e.mapped_status,''),'DELIVERY_EXCEPTION'),
           o.planned_provider, e.created_at, 'System'
    FROM owned o JOIN public.be_parcel_exception_events e USING(delivery_way_id)
    WHERE upper(btrim(e.merchant_code))=v_code AND timezone('Asia/Yangon',e.created_at)::date=v_day
  ), events AS (
    SELECT DISTINCT ON (delivery_way_id, outcome, source) *
    FROM raw_events ORDER BY delivery_way_id,outcome,source,happened_at DESC
  ), manual AS (
    SELECT delivery_way_id, outcome, provider, updated_at AS happened_at, 'Customer Service' AS source,
           activity_date, merchant_message, customer_exception, merchant_decision, merchant_response, revision
    FROM private.be_daily_merchant_parcel_updates
    WHERE merchant_code=v_code AND activity_date=v_day
  ), combined AS (
    SELECT delivery_way_id,outcome,provider,happened_at,source,v_day AS activity_date,
           NULL::text AS merchant_message,NULL::text AS customer_exception,NULL::text AS merchant_decision,
           NULL::text AS merchant_response,0 AS revision
    FROM events
    UNION ALL SELECT * FROM manual
  )
  SELECT jsonb_build_object(
    'items',coalesce((SELECT jsonb_agg((to_jsonb(i) || jsonb_build_object('manual_way_ids',private.be_verified_manual_way_ids(i.delivery_way_id))) ORDER BY i.happened_at DESC,i.delivery_way_id,i.source,i.outcome)
      FROM (SELECT * FROM combined ORDER BY happened_at DESC,delivery_way_id,source,outcome
        OFFSET ((v_page-1)*100) LIMIT 100) i),'[]'::jsonb),
    'total',(SELECT count(*) FROM combined),
    'pending',coalesce((SELECT jsonb_agg((to_jsonb(i) || jsonb_build_object('manual_way_ids',private.be_verified_manual_way_ids(i.delivery_way_id))) ORDER BY i.activity_date,i.delivery_way_id)
      FROM (SELECT delivery_way_id,activity_date,customer_exception,merchant_message,revision
        FROM private.be_daily_merchant_parcel_updates WHERE merchant_code=v_code
          AND customer_exception IS NOT NULL AND merchant_decision IS NULL
        ORDER BY activity_date,delivery_way_id LIMIT 100) i),'[]'::jsonb)
  ) INTO v_data;
  RETURN v_data;
END
$function$;

CREATE OR REPLACE FUNCTION public.be_cs_thirdparty_queue_v1(p_search text DEFAULT NULL::text, p_outcome text DEFAULT 'ALL'::text, p_limit integer DEFAULT 200)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_role text;v_rows jsonb;v_total int;
begin
 if auth.uid() is null then return jsonb_build_object('ok',false,'error','AUTH_REQUIRED');end if;
 v_role:=lower(replace(coalesce(public.be_current_role(),''),'-','_'));
 if v_role not in ('customer_service','cs','support','superadmin','super_admin','admin','operation_manager','finance','finance_manager','accountant')
 then return jsonb_build_object('ok',false,'error','CS_OR_FINANCE_ROLE_REQUIRED');end if;
 if upper(coalesce(p_outcome,'ALL')) <> 'ALL' and upper(p_outcome) not in ('UNCONFIRMED','DELIVERED','RTO','FAILED','POSTPONED','NO_ATTEMPT','UNREACHABLE','REFUSED','ADDRESS_ISSUE','LOST','DAMAGED','HANDED_TO_PARTNER','OTHER')
 then return jsonb_build_object('ok',false,'error','INVALID_OUTCOME');end if;
 with source as (
 select eligible.delivery_way_id,
   max(eligible.scheduled_on) last_schedule_date,
   sum(eligible.schedule_occurrences)::bigint schedule_occurrences
 from (
  select sch.delivery_way_id,max(sch.scheduled_on) scheduled_on,count(*)::bigint schedule_occurrences
  from private.be_thirdparty_schedule_way_rows_v1 sch
  where sch.scheduled_on >= (public.be_golive_live_cutoff_v1() at time zone 'Asia/Yangon')::date
    and private.be_current_operational_way_v1(sch.delivery_way_id)
  group by sch.delivery_way_id
  union all
  select p.delivery_way_id,null::date as scheduled_on,0::bigint schedule_occurrences
  from public.be_data_entry_parcel_details p
  where p.delivery_route_mode='ROYAL_EXPRESS'
    and private.be_current_operational_way_v1(p.delivery_way_id)
  group by p.delivery_way_id
 ) eligible
 group by eligible.delivery_way_id
), info as (
 select s.delivery_way_id,s.last_schedule_date,s.schedule_occurrences,
  coalesce(nullif(p.merchant_id,''),mm.merchant_code) merchant_code,
  mm.merchant_name,
  p.recipient_name,
  p.parcel_status system_parcel_status,
  p.cod_amount system_cod_amount,
  coalesce(c.outcome,'UNCONFIRMED') cs_outcome,c.reason_code,c.provider_code,
  c.notes,c.evidence_ref,c.updated_at confirmation_at,coalesce(c.revision,0) revision,
  f.finance_review_status, f.verified_cash_received_mmk, f.actual_settlement_posted,
  (nullif(p.merchant_id,'') is not null and p.merchant_id <> split_part(s.delivery_way_id,'-',2)) merchant_prefix_conflict
 from source s
 left join public.be_data_entry_parcel_details p on p.delivery_way_id=s.delivery_way_id
 left join public.be_merchant_master mm on mm.merchant_code=coalesce(nullif(p.merchant_id,''),split_part(s.delivery_way_id,'-',2))
 left join public.be_thirdparty_cs_current_v1 c on c.delivery_way_id=s.delivery_way_id
 left join public.be_thirdparty_finance_review_v1 f on f.delivery_way_id=s.delivery_way_id
 )
 select count(*) into v_total from info
 where (nullif(btrim(coalesce(p_search,'')),'') is null or delivery_way_id ilike '%'||p_search||'%' or merchant_name ilike '%'||p_search||'%' or upper(btrim(p_search)) = ANY(private.be_verified_manual_way_ids(delivery_way_id)))
 and (upper(coalesce(p_outcome,'ALL'))='ALL' or cs_outcome=upper(p_outcome));
 with source as (
 select eligible.delivery_way_id,
   max(eligible.scheduled_on) last_schedule_date,
   sum(eligible.schedule_occurrences)::bigint schedule_occurrences
 from (
  select sch.delivery_way_id,max(sch.scheduled_on) scheduled_on,count(*)::bigint schedule_occurrences
  from private.be_thirdparty_schedule_way_rows_v1 sch
  where sch.scheduled_on >= (public.be_golive_live_cutoff_v1() at time zone 'Asia/Yangon')::date
    and private.be_current_operational_way_v1(sch.delivery_way_id)
  group by sch.delivery_way_id
  union all
  select p.delivery_way_id,null::date as scheduled_on,0::bigint schedule_occurrences
  from public.be_data_entry_parcel_details p
  where p.delivery_route_mode='ROYAL_EXPRESS'
    and private.be_current_operational_way_v1(p.delivery_way_id)
  group by p.delivery_way_id
 ) eligible
 group by eligible.delivery_way_id
), info as (
 select s.delivery_way_id,s.last_schedule_date,s.schedule_occurrences,
  coalesce(nullif(p.merchant_id,''),mm.merchant_code) merchant_code,
  mm.merchant_name,p.recipient_name,timezone('Asia/Yangon',p.created_at)::date AS registered_date,
  p.parcel_status system_parcel_status,p.cod_amount system_cod_amount,
  coalesce(c.outcome,'UNCONFIRMED') cs_outcome,c.reason_code,c.provider_code,
  c.notes,c.evidence_ref,c.updated_at confirmation_at,coalesce(c.revision,0) revision,
  f.finance_review_status,f.verified_cash_received_mmk,f.actual_settlement_posted,
  (nullif(p.merchant_id,'') is not null and p.merchant_id <> split_part(s.delivery_way_id,'-',2)) merchant_prefix_conflict
 from source s
 left join public.be_data_entry_parcel_details p on p.delivery_way_id=s.delivery_way_id
 left join public.be_merchant_master mm on mm.merchant_code=coalesce(nullif(p.merchant_id,''),split_part(s.delivery_way_id,'-',2))
 left join public.be_thirdparty_cs_current_v1 c on c.delivery_way_id=s.delivery_way_id
 left join public.be_thirdparty_finance_review_v1 f on f.delivery_way_id=s.delivery_way_id
 )
 select coalesce(jsonb_agg((to_jsonb(i) || jsonb_build_object('manual_way_ids',private.be_verified_manual_way_ids(i.delivery_way_id))) order by i.confirmation_at desc nulls last,i.last_schedule_date desc nulls last,i.registered_date desc nulls last,i.delivery_way_id),'[]'::jsonb) into v_rows
 from (select * from info
 where (nullif(btrim(coalesce(p_search,'')),'') is null or delivery_way_id ilike '%'||p_search||'%' or merchant_name ilike '%'||p_search||'%' or upper(btrim(p_search)) = ANY(private.be_verified_manual_way_ids(delivery_way_id)))
 and (upper(coalesce(p_outcome,'ALL'))='ALL' or cs_outcome=upper(p_outcome))
 order by confirmation_at desc nulls last,last_schedule_date desc nulls last,registered_date desc nulls last,delivery_way_id limit least(greatest(coalesce(p_limit,200),1),300)) i;
 return jsonb_build_object('ok',true,'total',v_total,'rows',v_rows,'source','current_royal_or_live_thirdparty_schedule_not_proof_of_delivery','finance_rule','confirmation creates per-merchant Finance review, not paid settlement');
end $function$;