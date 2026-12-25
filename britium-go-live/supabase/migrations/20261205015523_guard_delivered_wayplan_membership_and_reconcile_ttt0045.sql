CREATE OR REPLACE FUNCTION public.be_unique_active_wayplan_membership_guard_v218()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
 IF upper(coalesce(new.membership_status,'')) IN
    ('PLANNED','READY_FOR_DISPATCH','DISPATCHED') THEN
   PERFORM pg_advisory_xact_lock(hashtext(upper(btrim(new.delivery_way_id)))::bigint);
   IF EXISTS (
     SELECT 1 FROM public.be_delivery_attempt_state_v39 d
     WHERE d.delivery_way_id = upper(btrim(new.delivery_way_id))
       AND upper(coalesce(d.last_status,'')) = 'DELIVERED'
   ) THEN
     RAISE EXCEPTION 'WAY_ALREADY_DELIVERED: %',new.delivery_way_id USING errcode='23514';
   END IF;
   IF EXISTS (
     SELECT 1 FROM public.be_wayplan_membership_v40 m
     WHERE upper(m.delivery_way_id)=upper(new.delivery_way_id)
       AND m.id IS DISTINCT FROM new.id
       AND m.wayplan_id IS DISTINCT FROM new.wayplan_id
       AND upper(m.membership_status) IN ('PLANNED','READY_FOR_DISPATCH','DISPATCHED')
   ) THEN
     RAISE EXCEPTION 'ACTIVE_WAY_ALREADY_ASSIGNED_TO_ANOTHER_WAYPLAN: %',new.delivery_way_id
       USING errcode='23505';
   END IF;
 END IF;
 RETURN new;
END;
$function$;

DO $repair$
DECLARE
  v_plan CONSTANT text := 'WP-20261202-69d254bc-92aa-4a66-af34-986b0e568200-1';
  v_way CONSTANT text := 'D1116-TTT-0045';
  v_prior CONSTANT text := 'WP-20261128-83649d9a-0fde-4586-ba2c-a5917127ec79-1';
  v_row public.be_wayplan_dispatches%rowtype;
  v_route public.be_wayplan_route_versions_v1%rowtype;
  v_count int;
BEGIN
  SELECT * INTO STRICT v_row FROM public.be_wayplan_dispatches WHERE wayplan_id=v_plan FOR UPDATE;
  PERFORM pg_advisory_xact_lock(hashtext(v_way)::bigint);
  IF v_row.wayplan_status<>'CREATED' OR v_row.dispatched_at IS NOT NULL
     OR v_row.total_parcels<>12 OR v_row.total_stops<>12 OR v_row.total_cod<>1859700
     OR NOT EXISTS (SELECT 1 FROM public.be_delivery_attempt_state_v39
                   WHERE delivery_way_id=v_way AND last_status='DELIVERED' AND last_success_at IS NOT NULL)
     OR NOT EXISTS (SELECT 1 FROM public.be_wayplan_membership_v40
                   WHERE delivery_way_id=v_way AND wayplan_id=v_prior AND membership_status='COMPLETED'
                   AND metadata->>'rider_mobile_result'='DELIVERED')
     OR (SELECT count(*) FROM public.be_dispatch_scans_v39 WHERE wayplan_code=v_plan AND scan_status='SCANNED')<>11
     OR EXISTS (SELECT 1 FROM public.be_dispatch_scans_v39 WHERE wayplan_code=v_plan AND delivery_way_id=v_way)
  THEN RAISE EXCEPTION 'Wayplan, scan, or delivery evidence changed. Review before correction.'; END IF;

  SELECT * INTO STRICT v_route FROM public.be_wayplan_route_versions_v1
    WHERE wayplan_id=v_plan AND route_version=1;
  IF (SELECT count(*) FROM jsonb_array_elements(v_route.ordered_stops) AS j WHERE j->>'delivery_way_id'=v_way)<>1
     OR jsonb_array_length(v_route.ordered_stops)<>12 OR v_row.metadata->>'active_route_version'<>'1'
     OR EXISTS(SELECT 1 FROM public.be_wayplan_route_versions_v1 WHERE wayplan_id=v_plan AND route_version>1)
  THEN RAISE EXCEPTION 'Route has changed. Review the current route before correction.'; END IF;

  UPDATE public.be_wayplan_dispatch_stops SET stop_status='CANCELLED',updated_at=now(),
    metadata=coalesce(metadata,'{}'::jsonb)||jsonb_build_object('correction','ALREADY_DELIVERED_ON_PRIOR_PLAN','prior_wayplan_id',v_prior)
    WHERE wayplan_id=v_plan AND delivery_way_id=v_way AND stop_status='READY_FOR_DISPATCH'
      AND delivered_at IS NULL AND loaded_to_vehicle_at IS NULL AND cod_amount=25000;
  GET DIAGNOSTICS v_count=ROW_COUNT;
  IF v_count<>1 THEN RAISE EXCEPTION 'Expected one pending duplicate stop.'; END IF;

  UPDATE public.be_wayplan_membership_v40 SET membership_status='CANCELLED',updated_at=now(),
    metadata=coalesce(metadata,'{}'::jsonb)||jsonb_build_object('correction','ALREADY_DELIVERED_ON_PRIOR_PLAN','prior_wayplan_id',v_prior)
    WHERE wayplan_id=v_plan AND delivery_way_id=v_way AND membership_status='READY_FOR_DISPATCH';
  GET DIAGNOSTICS v_count=ROW_COUNT;
  IF v_count<>1 OR (SELECT count(*) FROM public.be_wayplan_membership_v40
    WHERE wayplan_id=v_plan AND membership_status='READY_FOR_DISPATCH')<>11
  THEN RAISE EXCEPTION 'Unexpected active wayplan membership.'; END IF;

  INSERT INTO public.be_wayplan_route_versions_v1(
    wayplan_id,route_version,version_type,route_source,route_mode,origin,ordered_stops,
    distance_m,duration_s,request_count,fallback,reason,metadata
  ) SELECT v_plan,2,'OPERATOR_RECALCULATION',v_route.route_source,v_route.route_mode,v_route.origin,
    jsonb_agg(j ORDER BY seq),0,0,0,v_route.fallback,'Remove parcel delivered on prior wayplan',
    coalesce(v_route.metadata,'{}'::jsonb)||jsonb_build_object('supersedes_route_version',1,'removed_way_id',v_way)
  FROM jsonb_array_elements(v_route.ordered_stops) WITH ORDINALITY AS x(j,seq)
  WHERE j->>'delivery_way_id' IS DISTINCT FROM v_way;

  UPDATE public.be_wayplan_dispatches SET total_parcels=11,total_stops=11,total_cod=1834700,updated_at=now(),
    metadata=metadata||jsonb_build_object(
      'active_route_version',2, 'delivery_way_ids', (metadata->'delivery_way_ids')-v_way,
      'route',metadata->'route'||jsonb_build_object('distance_m',0,'duration_s',0,'warning','Route membership corrected. Distance and duration require recalculation.')
    ) WHERE wayplan_id=v_plan;

  INSERT INTO public.be_audit_events(action,resource_type,resource_id,details)
  VALUES('REMOVE_ALREADY_DELIVERED_DUPLICATE_STOP','wayplan',v_plan,
         jsonb_build_object('delivery_way_id',v_way,'prior_wayplan_id',v_prior,'old_stop_count',12,'new_stop_count',11,'active_route_version',2));
END
$repair$;
