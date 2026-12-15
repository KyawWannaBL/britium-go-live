CREATE TABLE private.be_daily_merchant_parcel_updates (
  merchant_code text NOT NULL,
  delivery_way_id text NOT NULL,
  activity_date date NOT NULL,
  outcome text NOT NULL CHECK (outcome IN ('DELIVERED','FAILED','HANDED_TO_PARTNER','RTO','POSTPONED','NO_ATTEMPT')),
  provider text,
  customer_exception text,
  merchant_message text NOT NULL CHECK (char_length(merchant_message) BETWEEN 1 AND 1000),
  revision integer NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid NOT NULL,
  merchant_decision text CHECK (merchant_decision IN ('CONFIRMED','DISPUTED')),
  merchant_response text,
  decided_at timestamptz,
  decided_by uuid,
  PRIMARY KEY (merchant_code, delivery_way_id, activity_date)
);
CREATE INDEX be_daily_merchant_parcel_updates_date_idx
  ON private.be_daily_merchant_parcel_updates (merchant_code, activity_date);
ALTER TABLE private.be_daily_merchant_parcel_updates ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.be_daily_merchant_parcel_updates FROM PUBLIC, anon, authenticated;

CREATE FUNCTION private.be_daily_merchant_parcel_activity(p_action text, p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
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
      ELSE
        UPDATE private.be_daily_merchant_parcel_updates
        SET outcome=v_outcome, provider=v_provider, customer_exception=v_exception, merchant_message=v_message,
            revision=revision+1, updated_at=now(), updated_by=auth.uid(),
            merchant_decision=NULL, merchant_response=NULL, decided_at=NULL, decided_by=NULL
        WHERE merchant_code=v_code AND delivery_way_id=v_way AND activity_date=v_day AND revision=v_revision;
      END IF;
      GET DIAGNOSTICS v_changed = ROW_COUNT;
      IF v_changed = 0 THEN
        RAISE EXCEPTION 'This update changed. Reload the parcel before saving.' USING ERRCODE = '40001';
      END IF;
    END IF;

    SELECT to_jsonb(u) - 'updated_by' - 'decided_by' INTO v_data
    FROM private.be_daily_merchant_parcel_updates u
    WHERE u.merchant_code=v_code AND u.delivery_way_id=v_way AND u.activity_date=v_day;
    RETURN jsonb_build_object('way_id',v_way,'merchant_code',v_code,'branch',coalesce(v_region,v_branch),'update',v_data);
  END IF;

  v_code := private.be_merchant_portal_identity_v2()->>'merchant_code';
  IF p_action = 'respond' THEN
    IF v_decision NOT IN ('CONFIRMED','DISPUTED') OR char_length(v_message) > 1000
       OR (v_decision = 'DISPUTED' AND v_message IS NULL) THEN
      RAISE EXCEPTION 'Enter a response for a disputed exception.' USING ERRCODE = '22023';
    END IF;
    UPDATE private.be_daily_merchant_parcel_updates
    SET merchant_decision=v_decision, merchant_response=v_message, decided_at=now(), decided_by=auth.uid()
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
    'items',coalesce((SELECT jsonb_agg(to_jsonb(i) ORDER BY i.happened_at DESC,i.delivery_way_id,i.source,i.outcome)
      FROM (SELECT * FROM combined ORDER BY happened_at DESC,delivery_way_id,source,outcome
        OFFSET ((v_page-1)*100) LIMIT 100) i),'[]'::jsonb),
    'total',(SELECT count(*) FROM combined),
    'pending',coalesce((SELECT jsonb_agg(to_jsonb(i) ORDER BY i.activity_date,i.delivery_way_id)
      FROM (SELECT delivery_way_id,activity_date,customer_exception,merchant_message,revision
        FROM private.be_daily_merchant_parcel_updates WHERE merchant_code=v_code
          AND customer_exception IS NOT NULL AND merchant_decision IS NULL
        ORDER BY activity_date,delivery_way_id LIMIT 100) i),'[]'::jsonb)
  ) INTO v_data;
  RETURN v_data;
END
$fn$;

CREATE FUNCTION public.be_daily_merchant_parcel_activity(p_action text, p_payload jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE sql SET search_path = ''
AS $fn$ SELECT private.be_daily_merchant_parcel_activity(p_action,p_payload) $fn$;
REVOKE ALL ON FUNCTION private.be_daily_merchant_parcel_activity(text,jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.be_daily_merchant_parcel_activity(text,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.be_daily_merchant_parcel_activity(text,jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.be_daily_merchant_parcel_activity(text,jsonb) TO authenticated;
