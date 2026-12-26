-- Run only in the isolated UAT database (or explicit rollback-only smoke check); no committed records.
BEGIN;
DO $test$
DECLARE a uuid; payload jsonb; r1 jsonb; r2 jsonb; r3 jsonb; t1 uuid:=gen_random_uuid(); t2 uuid:=gen_random_uuid(); v_code text:='QZX'; n integer; old_row jsonb;
BEGIN
 SELECT auth_user_id INTO a FROM public.be_user_account_registry WHERE replace(lower(role),'-','_') in ('super_admin','superadmin','admin','app_owner') AND active AND is_active AND auth_user_id IS NOT NULL LIMIT 1;
 IF a IS NULL THEN RAISE EXCEPTION 'UAT fixture actor missing'; END IF;
 PERFORM set_config('request.jwt.claim.sub',a::text,true);
 IF EXISTS(SELECT 1 FROM public.be_portal_pickup_requests WHERE merchant_code=v_code) THEN RAISE EXCEPTION 'Fixture merchant already used'; END IF;
 payload:=jsonb_build_object('merchant_code',v_code,'merchant_name','Synthetic same-day UAT pickup','pickup_date',(now() at time zone 'Asia/Yangon')::date,'parcel_count',2,'branch_code','YGN','pickup_address','Synthetic fixture only','pickup_township','Insein','pickup_city','Yangon','payment_type','COD','pickup_submission_id',t1);
 r1:=public.be_submit_pickup_request(payload);
 IF r1->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'First synthetic pickup rejected: %',r1->>'code'; END IF;
 SELECT to_jsonb(p) INTO old_row FROM public.be_portal_pickup_requests p WHERE p.pickup_id=r1->>'pickup_id';
 payload:=payload||jsonb_build_object('pickup_submission_id',t2);
 r2:=public.be_submit_pickup_request(payload);
 IF r2->>'code' IS DISTINCT FROM 'PICKUP_ALREADY_EXISTS' OR r2->>'can_register_additional' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Duplicate must offer confirmation'; END IF;
 r2:=public.be_submit_pickup_request(payload||jsonb_build_object('allow_additional_pickup',true));
 IF r2->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Same-day additional pickup should succeed: %',r2->>'code'; END IF;
 IF r1->>'pickup_id'=r2->>'pickup_id' OR r2->>'expected_parcels'<>'2' THEN RAISE EXCEPTION 'Separate ID / actual count not preserved'; END IF;
 SELECT count(*) INTO n FROM public.be_portal_pickup_requests WHERE merchant_code=v_code;
 IF n<>2 THEN RAISE EXCEPTION 'Expected two distinct rows, got %',n; END IF;
 IF (SELECT to_jsonb(p) FROM public.be_portal_pickup_requests p WHERE p.pickup_id=r1->>'pickup_id') IS DISTINCT FROM old_row THEN RAISE EXCEPTION 'Existing pickup overwritten'; END IF;
 r3:=public.be_submit_pickup_request(payload||jsonb_build_object('allow_additional_pickup',true));
 IF r3->>'pickup_id' IS DISTINCT FROM r2->>'pickup_id' OR r3->>'idempotent_replay' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Retry must return same pickup'; END IF;
 IF (SELECT count(*) FROM public.be_portal_pickup_requests WHERE merchant_code=v_code)<>2 THEN RAISE EXCEPTION 'Retry created duplicate'; END IF;
 IF EXISTS(SELECT 1 FROM public.be_portal_pickup_requests WHERE merchant_code=v_code AND (pickup_id<>pickup_way_id OR pickup_id<>request_code OR expected_parcels<>2 OR parcel_count<>2 OR expected_parcel_count<>2)) THEN RAISE EXCEPTION 'ID or parcel count mismatch'; END IF;
 r3:=public.be_submit_pickup_request(payload||jsonb_build_object('parcel_count',3,'allow_additional_pickup',true));
 IF r3->>'code' IS DISTINCT FROM 'PICKUP_SUBMISSION_CONFLICT' THEN RAISE EXCEPTION 'Token reused with changed payload'; END IF;
 UPDATE public.be_portal_pickup_requests SET metadata='{}'::jsonb WHERE pickup_id=r2->>'pickup_id';
 r3:=public.be_submit_pickup_request(payload||jsonb_build_object('allow_additional_pickup',true));
 IF r3->>'pickup_id' IS DISTINCT FROM r2->>'pickup_id' OR r3->>'idempotent_replay' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Retry after downstream metadata edit failed'; END IF;
END $test$;
ROLLBACK;
