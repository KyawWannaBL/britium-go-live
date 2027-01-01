WITH cases(id,stage,delivery,wh,branch_local,inbound_at,active_plan) AS (VALUES
('TEST-FRESH','READY_FOR_WAYPLAN','','RECEIVED',true,now()-interval '2 hours',null::text),
('TEST-STALE','READY_FOR_WAYPLAN','','RECEIVED',true,now()-interval '7 days',null),
('TEST-RETURN','RETURNED_WAITING_REPLAN','','RETURN_SCANNED',true,now()-interval '7 days',null),
('TEST-REPORTED','READY_FOR_WAYPLAN','','RECEIVED',true,now()-interval '7 days',null),
('TEST-ALIAS','READY_FOR_WAYPLAN','','RECEIVED',true,now()-interval '7 days',null),
('TEST-CONFLICT','RETURNED_WAITING_REPLAN','','RETURN_SCANNED',true,now()-interval '7 days',null),
('TEST-BRANCH','READY_FOR_WAYPLAN','','RECEIVED',false,now()-interval '1 hour',null),
('TEST-PENDING','NOT_RECEIVED','','SUBMITTED',true,null,null),
('TEST-DISPATCHED','DISPATCH_SCANNED','','RECEIVED',true,now()-interval '7 days',null),
('TEST-RTO','RTO','RTO','RETURN_TO_SENDER',true,now()-interval '7 days',null),
('TEST-HOLD','SCHEDULED_HOLD','','RETURN_SCANNED',true,now()-interval '7 days',null),
('TEST-SKIP','READY_FOR_WAYPLAN','','RECEIVED',true,now()-interval '1 hour',null),
('TEST-DELIVERY','DELIVERED','DELIVERED','RECEIVED',true,now()-interval '7 days',null),
('TEST-PLAN','DISPATCH_SCAN_REQUIRED','','RECEIVED',true,now()-interval '7 days','PLAN-1'),
('TEST-HANDOFF','READY_FOR_WAYPLAN','','RECEIVED',true,now()-interval '7 days',null),
('TEST-MERCHANT','RTO','RTO','RETURN_TO_SENDER',true,now()-interval '7 days',null)
), base AS (
 SELECT jsonb_build_object('rows',jsonb_agg(jsonb_build_object('delivery_way_id',id,'pickup_id','TEST-P','dispatch_workflow_stage',stage,'delivery_status',delivery,'warehouse_scan_status',wh,'branch_receipt_current',branch_local,'inbound_scan_at',inbound_at,'active_wayplan_id',active_plan))) snapshot FROM cases
), fixture_alias AS (
 SELECT 'TEST-ALIAS-OLD'::text alias_way_id,'TEST-ALIAS'::text canonical_way_id,'TEST-P'::text pickup_id
), fixture_cs AS (
 SELECT * FROM (VALUES ('TEST-REPORTED','DELIVERED','PROVIDER-A',now()-interval '1 day','REFERENCE',1),
 ('TEST-ALIAS-OLD','RTO','PROVIDER-A',now()-interval '1 day',null,1),
 ('TEST-CONFLICT','DELIVERED','PROVIDER-A',now()-interval '3 days','REFERENCE',1)) AS x(delivery_way_id,outcome,provider_code,updated_at,evidence_ref,revision)
), fixture_handoff AS (
 SELECT 'TEST-HANDOFF'::text delivery_way_id,now()-interval '1 day' physically_handed_over_at
), fixture_merchant AS (
 SELECT 'TEST-MERCHANT'::text delivery_way_id,now()-interval '1 day' dispatched_at,now()-interval '2 hours' received_at
), fixture_returns AS (
 SELECT * FROM (VALUES ('TEST-RETURN',now()-interval '4 hours'),('TEST-CONFLICT',now()-interval '1 hour'),('TEST-RTO',now()-interval '4 hours'),('TEST-HOLD',now()-interval '4 hours')) AS x(delivery_way_id,scanned_at)
), fixture_dispatch AS (
 SELECT 'TEST-DISPATCHED'::text delivery_way_id,now()-interval '1 hour' scanned_at,'SCANNED'::text scan_status
), fixture_receipt AS (
 SELECT id delivery_way_id,inbound_at scanned_at,CASE WHEN id='TEST-SKIP' THEN 'SCAN_SKIPPED' ELSE 'SCAN' END receipt_method,id='TEST-SKIP' receiving_scan_skipped FROM cases WHERE inbound_at IS NOT NULL
), src0 AS MATERIALIZED (
  SELECT x.e,x.ord,upper(btrim(coalesce(nullif(x.e->>'canonical_delivery_way_id',''),nullif(x.e->>'delivery_way_id',''),nullif(x.e->>'waybill_no','')))) AS raw_id
  FROM jsonb_array_elements(coalesce((SELECT snapshot FROM base)->'rows','[]'::jsonb)) WITH ORDINALITY x(e,ord)
), src1 AS MATERIALIZED (
  SELECT s.*,coalesce(a.canonical_way_id,s.raw_id) AS way_id
  FROM src0 s LEFT JOIN fixture_alias a
    ON a.alias_way_id=s.raw_id AND (a.pickup_id IS NULL OR a.pickup_id=s.e->>'pickup_id')
  WHERE nullif(s.raw_id,'') IS NOT NULL
), src AS MATERIALIZED (
  SELECT DISTINCT ON (way_id) e,ord,way_id FROM src1
  ORDER BY way_id,(raw_id=way_id) DESC,ord
), event_keys AS MATERIALIZED (
  SELECT way_id,way_id AS event_id FROM src
  UNION
  SELECT s.way_id,a.alias_way_id FROM src s
  JOIN fixture_alias a ON a.canonical_way_id=s.way_id
    AND (a.pickup_id IS NULL OR a.pickup_id=s.e->>'pickup_id')
), cs AS MATERIALIZED (
  SELECT DISTINCT ON (k.way_id) k.way_id,upper(c.outcome) AS outcome,c.provider_code,c.updated_at,
       nullif(btrim(c.evidence_ref),'') IS NOT NULL AS reference_present
  FROM event_keys k JOIN fixture_cs c ON c.delivery_way_id=k.event_id
  ORDER BY k.way_id,c.updated_at DESC NULLS LAST,c.revision DESC NULLS LAST,c.delivery_way_id
), handoff AS MATERIALIZED (
  SELECT k.way_id,max(t.physically_handed_over_at) AS handed_at
  FROM event_keys k JOIN fixture_handoff t ON t.delivery_way_id=k.event_id
  GROUP BY k.way_id
), merchant_return AS MATERIALIZED (
  SELECT k.way_id,max(t.dispatched_at) AS sent_at,max(t.received_at) AS received_at
  FROM event_keys k JOIN fixture_merchant t ON t.delivery_way_id=k.event_id
  GROUP BY k.way_id
), returns AS MATERIALIZED (
  SELECT k.way_id,max(t.scanned_at) AS return_at
  FROM event_keys k JOIN fixture_returns t ON t.delivery_way_id=k.event_id
  GROUP BY k.way_id
), dispatches AS MATERIALIZED (
  SELECT k.way_id,max(t.scanned_at) AS dispatch_at
  FROM event_keys k JOIN fixture_dispatch t ON t.delivery_way_id=k.event_id
  WHERE t.scan_status='SCANNED' GROUP BY k.way_id
), receipt_scans AS MATERIALIZED (
  SELECT k.way_id,max(t.scanned_at) FILTER(WHERE coalesce(t.receipt_method,'SCAN')='SCAN'
    AND NOT coalesce(t.receiving_scan_skipped,false)) AS receipt_scan_at
  FROM event_keys k JOIN fixture_receipt t ON t.delivery_way_id=k.event_id
  GROUP BY k.way_id
), evidence AS MATERIALIZED (
  SELECT s.*,upper(coalesce(s.e->>'dispatch_workflow_stage','')) AS stage,
    upper(coalesce(s.e->>'delivery_status','')) AS delivery,
    upper(coalesce(s.e->>'warehouse_scan_status',s.e->>'warehouse_status','')) AS wh,
    coalesce((s.e->>'branch_receipt_current')::boolean,true) AS branch_local,
    nullif(s.e->>'inbound_scan_at','')::timestamptz AS inbound_at,
    greatest(r.return_at,nullif(s.e->>'last_return_scan_at','')::timestamptz) AS return_at,
    greatest(d.dispatch_at,nullif(s.e->>'last_dispatch_scan_at','')::timestamptz,nullif(s.e->>'dispatch_scan_at','')::timestamptz) AS dispatch_at,
    rs.receipt_scan_at,
    rs.receipt_scan_at IS NOT NULL AS inbound_verified,
    cs.outcome,cs.provider_code,cs.updated_at AS cs_at,coalesce(cs.reference_present,false) AS reference_present,
    h.handed_at,m.sent_at,m.received_at AS merchant_received_at
  FROM src s LEFT JOIN cs USING(way_id) LEFT JOIN handoff h USING(way_id)
    LEFT JOIN merchant_return m USING(way_id)
    LEFT JOIN returns r USING(way_id) LEFT JOIN dispatches d USING(way_id)
    LEFT JOIN receipt_scans rs USING(way_id)
), current_evidence AS MATERIALIZED (
  SELECT *,greatest(receipt_scan_at,return_at) AS local_scan_at,
    greatest(dispatch_at,handed_at,sent_at,merchant_received_at) AS exit_scan_at,
    greatest(inbound_at,return_at,dispatch_at) AS last_warehouse_activity,
    nullif(btrim(e->>'active_wayplan_id'),'') IS NOT NULL AS active_plan
  FROM evidence
), classified AS MATERIALIZED (
  SELECT *,
    CASE
      WHEN merchant_received_at IS NOT NULL AND merchant_received_at>=coalesce(greatest(local_scan_at,dispatch_at,handed_at),'-infinity'::timestamptz)
        THEN 'MERCHANT_RETURNED'
      WHEN stage='DELIVERED' OR delivery='DELIVERED' THEN 'DELIVERED'
      WHEN stage='RTO' OR delivery='RTO' OR wh='RETURN_TO_SENDER' THEN 'RTO'
      WHEN delivery IN ('CANCELLED','CANCELED') OR stage IN ('CANCELLED','CANCELED') THEN 'CANCELLED'
      WHEN outcome IN ('DELIVERED','RTO','RETURNED','RETURN_TO_SENDER','HANDED_TO_PARTNER')
        AND cs_at IS NOT NULL AND cs_at<coalesce(last_warehouse_activity,'-infinity'::timestamptz)
        THEN 'RECONCILIATION_REQUIRED'
      WHEN outcome='DELIVERED' THEN 'REPORTED_DELIVERED'
      WHEN outcome IN ('RTO','RETURNED','RETURN_TO_SENDER') THEN 'REPORTED_RTO'
      WHEN sent_at IS NOT NULL AND sent_at>=coalesce(greatest(local_scan_at,dispatch_at,handed_at),'-infinity'::timestamptz)
        THEN 'MERCHANT_RETURN_IN_TRANSIT'
      WHEN handed_at IS NOT NULL AND handed_at>=coalesce(local_scan_at,'-infinity'::timestamptz)
        THEN 'EXTERNAL_HANDOVER'
      WHEN outcome='HANDED_TO_PARTNER' THEN 'REPORTED_HANDOVER'
      WHEN NOT branch_local THEN 'OTHER_BRANCH'
      WHEN stage IN ('AWAITING_RETURN_SCAN','RTO_AWAITING_RETURN_SCAN') OR coalesce((e->>'scheduled_return_pending')::boolean,false)
        THEN 'AWAITING_RETURN_SCAN'
      WHEN stage='SCHEDULED_HOLD' THEN 'SCHEDULED_HOLD'
      WHEN stage='DISPATCH_SCAN_REQUIRED' THEN 'DISPATCH_REQUIRED'
      WHEN stage IN ('IN_WAYPLAN_AWAITING_SUPERVISOR','SUPERVISOR_APPROVED_AWAITING_RELEASE') OR (active_plan AND stage NOT IN ('DISPATCH_SCANNED','DISPATCHED_TO_FIELD','OUT_FOR_DELIVERY'))
        THEN 'IN_WAYPLAN'
      WHEN return_at IS NOT NULL AND return_at>=coalesce(exit_scan_at,'-infinity'::timestamptz) THEN 'RETURN_REPLAN'
      WHEN stage IN ('DISPATCH_SCANNED','OUT_FOR_DELIVERY','DISPATCHED_TO_FIELD','RIDER_ACCEPTED','ARRIVED_AT_CUSTOMER')
        OR delivery IN ('OUT_FOR_DELIVERY','RIDER_ACCEPTED','DELIVERY_ACCEPTED','ACCEPTED_FOR_DELIVERY','ARRIVED_AT_CUSTOMER')
        OR (dispatch_at IS NOT NULL AND dispatch_at>=coalesce(local_scan_at,'-infinity'::timestamptz))
        THEN 'DISPATCHED'
      WHEN wh='WAREHOUSE_EXCEPTION' THEN 'WAREHOUSE_EXCEPTION'
      WHEN inbound_at IS NULL THEN 'PENDING_INBOUND'
      WHEN NOT inbound_verified OR receipt_scan_at<=now()-interval '48 hours' THEN 'RECONCILIATION_REQUIRED'
      WHEN stage='READY_FOR_WAYPLAN' OR wh IN ('WAREHOUSE_READY','READY_FOR_DELIVERY','READY_FOR_WAYPLAN') THEN 'INBOUND_READY'
      WHEN wh IN ('RECEIVED','WAREHOUSE_RECEIVED') OR stage='RECEIVED' THEN 'INBOUND_RECEIVED'
      ELSE 'RECONCILIATION_REQUIRED'
    END AS category
  FROM current_evidence
), labelled AS MATERIALIZED (
  SELECT *,CASE
    WHEN category IN ('DELIVERED','MERCHANT_RETURNED','EXTERNAL_HANDOVER','MERCHANT_RETURN_IN_TRANSIT','DISPATCHED','CANCELLED','OTHER_BRANCH') THEN 'OUTSIDE_OR_DISPATCHED'
    WHEN category IN ('REPORTED_DELIVERED','REPORTED_RTO','REPORTED_HANDOVER','RECONCILIATION_REQUIRED') THEN 'REQUIRES_VERIFICATION'
    WHEN category='PENDING_INBOUND' THEN 'NOT_RECEIVED'
    WHEN local_scan_at IS NOT NULL AND branch_local AND local_scan_at>=coalesce(exit_scan_at,'-infinity'::timestamptz)
      AND category<>'AWAITING_RETURN_SCAN' THEN 'LAST_PHYSICAL_SCAN_WAREHOUSE'
    ELSE 'REQUIRES_VERIFICATION'
    END AS custody
  FROM classified
), final_rows AS MATERIALIZED (
  SELECT e||jsonb_build_object(
    'inventory_category',category,'inventory_custody',custody,
    'inventory_canonical_way_id',way_id,
    'inventory_pending_for_wayplan',category IN ('INBOUND_READY','INBOUND_RECEIVED','RETURN_REPLAN') AND NOT active_plan,
    'inventory_age_hours',CASE WHEN local_scan_at IS NULL THEN NULL ELSE greatest(0,extract(epoch from (now()-local_scan_at))/3600) END,
    'inventory_last_local_scan_at',local_scan_at,'inventory_last_exit_scan_at',exit_scan_at,
    'inventory_provider_outcome',outcome,'inventory_provider_code',provider_code,'inventory_provider_outcome_at',cs_at,
    'inventory_provider_reference_present',reference_present,
    'inventory_reason',CASE
      WHEN category='RECONCILIATION_REQUIRED' AND outcome IS NOT NULL THEN 'PROVIDER_OUTCOME_CONFLICT_OR_UNVERIFIED'
      WHEN category='RECONCILIATION_REQUIRED' AND NOT inbound_verified THEN 'RECEIPT_NOT_PHYSICALLY_VERIFIED'
      WHEN category='RECONCILIATION_REQUIRED' AND receipt_scan_at<=now()-interval '48 hours' THEN 'STALE_INBOUND_NO_CURRENT_CUSTODY'
      WHEN category='RECONCILIATION_REQUIRED' THEN 'UNRESOLVED_CUSTODY'
      WHEN category IN ('REPORTED_DELIVERED','REPORTED_RTO','REPORTED_HANDOVER') THEN 'PROVIDER_REPORTED_NOT_PHYSICAL_SCAN'
      ELSE NULL END
  ) AS result,ord,category,custody,active_plan,local_scan_at
  FROM labelled
) SELECT result->>'inventory_canonical_way_id' AS id,category,custody,(result->>'inventory_pending_for_wayplan')::boolean pending FROM final_rows ORDER BY id