-- Transaction rolled back by deliberately raised success sentinel.
do $test$
declare
 sa uuid; sup uuid; wh uuid; r jsonb; batch uuid; d date:=(now() at time zone 'Asia/Yangon')::date;
 code text:='DK DELIVERY'; w1 text:='UAT-WHPROV-'||gen_random_uuid()::text; w2 text:='UAT-WHPROV-'||gen_random_uuid()::text;
 pickup text:='UAT-WHPROV-'||gen_random_uuid()::text; path text; obj_owner text;
begin
 select auth_user_id into sa from public.be_user_account_registry where lower(replace(role,'-','_')) in ('superadmin','super_admin') and active and auth_user_id is not null limit 1;
 select auth_user_id into sup from public.be_user_account_registry where lower(role)='supervisor' and branch_code='YGN' and active and auth_user_id is not null limit 1;
 select auth_user_id into wh from public.be_user_account_registry where lower(replace(role,'-','_'))='warehouse_staff' and branch_code='YGN' and active and auth_user_id is not null limit 1;
 if sa is null or sup is null or wh is null then raise exception 'Missing UAT role fixture';end if;
 -- Synthetic records only, in a transaction that cannot commit.
 insert into public.be_data_entry_parcel_details(pickup_id,parcel_sequence,delivery_way_id,parcel_status,warehouse_status,way_management_status,financial_quote)
 values(pickup,1,w1,'REGISTERED','WAREHOUSE_READY','READY_FOR_WAYPLAN',jsonb_build_object('service_provider_code',code)),
 (pickup,2,w2,'REGISTERED','WAREHOUSE_READY','READY_FOR_WAYPLAN',jsonb_build_object('service_provider_code',code));
 insert into public.be_warehouse_receipts_v36(pickup_id,parcel_sequence,delivery_way_id,warehouse_status,warehouse_code,scanned_at)
 values(pickup,1,w1,'WAREHOUSE_READY','YGN-MAIN',now()),(pickup,2,w2,'WAREHOUSE_READY','YGN-MAIN',now());
 create temp table wh_provider_gate_probe(branch_code text);
 create trigger wh_test_gate after insert on wh_provider_gate_probe for each row execute function private.be_wh_provider_daily_gate_v1();
 -- Existing workflow in training is not interrupted.
 insert into wh_provider_gate_probe values('YGN');
 -- Warehouse staff is read-only, cannot import or sign off.
 perform set_config('request.jwt.claim.sub',wh::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',wh,'role','authenticated')::text,true);
 r:=public.be_wh_provider_daily_status_v1('YGN');
 if (r->>'can_register')::boolean then raise exception 'Warehouse staff unexpectedly can register';end if;
 begin perform public.be_wh_provider_daily_complete_v1('YGN');raise exception 'Expected supervisor denial';exception when insufficient_privilege then null;end;
 -- Supervisor cannot activate or cross branch.
 perform set_config('request.jwt.claim.sub',sup::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',sup,'role','authenticated')::text,true);
 r:=public.be_wh_provider_daily_status_v1('YGN');
 if (r->>'pending_count')::int<>2 or not (r->>'can_register')::boolean or (r->>'active')::boolean then raise exception 'Unexpected training queue: %',r;end if;
 begin perform public.be_wh_provider_daily_activate_v1(d,'Unauthorized test');raise exception 'Expected activation denial';exception when insufficient_privilege then null;end;
 begin perform public.be_wh_provider_daily_status_v1('MDY');raise exception 'Expected cross-branch denial';exception when insufficient_privilege then null;end;
 begin perform public.be_wh_provider_daily_complete_v1('YGN');raise exception 'Expected incomplete denial';exception when check_violation then null;end;
 -- Invalid second row rolls back the whole import. Correct file registers without any document.
 begin
 perform public.be_wh_provider_daily_register_v1('YGN',jsonb_build_array(jsonb_build_object('way_id',w1,'provider_code',code),jsonb_build_object('way_id',w2,'provider_code','INVALID')),'synthetic-invalid.xlsx');
 raise exception 'Expected invalid row rejection';
 exception when invalid_parameter_value then null;end;
 if exists(select 1 from private.be_wh_provider_daily_batches_v1) then raise exception 'Partial import committed';end if;
 r:=public.be_wh_provider_daily_register_v1('YGN',jsonb_build_array(jsonb_build_object('way_id',w1,'provider_code',code),jsonb_build_object('way_id',w2,'provider_code',code)),'synthetic-valid.xlsx');
 if (r->>'registered')::int<>2 then raise exception 'Wrong registered count %',r;end if;
 batch:=(r->>'batch_id')::uuid;
 path:=batch::text||'/'||gen_random_uuid()::text||'.pdf';
 r:=public.be_wh_provider_daily_register_v1('YGN',jsonb_build_array(jsonb_build_object('way_id',w1,'provider_code',code),jsonb_build_object('way_id',w2,'provider_code',code)),'synthetic-valid-retry.xlsx');
 if (r->>'registered')::int<>0 or (r->>'already_registered')::int<>2 then raise exception 'Retry not idempotent %',r;end if;
 r:=public.be_wh_provider_daily_status_v1('YGN');
 if (r->>'pending_count')::int<>0 or jsonb_array_length(r->'evidence_due')<>0 or public.be_wh_provider_evidence_access_v1(path,true) then raise exception 'Premature reminder or upload: %',r;end if;
 -- Super Admin alone can schedule. Then gate must reject until supervisor completes.
 perform set_config('request.jwt.claim.sub',sa::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',sa,'role','authenticated')::text,true);
 r:=public.be_wh_provider_daily_activate_v1(d,'Synthetic readiness test');
 if (r->>'starts_on')::date<>d then raise exception 'Activation failed';end if;
 begin insert into wh_provider_gate_probe values('YGN');raise exception 'Expected gate rejection';exception when check_violation then null;end;
 perform set_config('request.jwt.claim.sub',sup::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',sup,'role','authenticated')::text,true);
 perform public.be_wh_provider_daily_complete_v1('YGN');
 insert into wh_provider_gate_probe values('YGN');
 -- Evidence due only at 24h; no new daily block for independent evidence.
 update private.be_wh_provider_daily_batches_v1 set registered_at=now()-interval '23 hours 59 minutes' where id=batch;
 r:=public.be_wh_provider_daily_status_v1('YGN');
 if jsonb_array_length(r->'evidence_due')<>0 then raise exception 'Reminder before 24 hours';end if;
 update private.be_wh_provider_daily_batches_v1 set registered_at=now()-interval '24 hours' where id=batch;
 r:=public.be_wh_provider_daily_status_v1('YGN');
 if jsonb_array_length(r->'evidence_due')<>1 or not public.be_wh_provider_evidence_access_v1(path,true) then raise exception 'Reminder absent at 24 hours';end if;
 insert into wh_provider_gate_probe values('YGN');
 -- Missing storage object cannot be linked as evidence.
 begin perform public.be_wh_provider_daily_attach_v1(batch,path);raise exception 'Expected missing evidence object denial';exception when invalid_parameter_value then null;end;
 -- Scope check for the isolated Insein branch and never anonymous.
 if private.be_wh_provider_daily_origin_v1('YGN-INS-MAIN')<>'ISN' then raise exception 'Insein scope bug';end if;
 if has_function_privilege('anon','public.be_wh_provider_daily_register_v1(text,jsonb,text)','EXECUTE') then raise exception 'Anonymous registration exposed';end if;
 perform set_config('request.jwt.claim.sub',sa::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',sa,'role','authenticated')::text,true);
 perform public.be_wh_provider_daily_activate_v1(null,'Synthetic pause test');
 if (select starts_on from private.be_wh_provider_daily_config_v1) is not null then raise exception 'Pause failed';end if;
 raise exception 'UAT_PROVIDER_DAILY_PASS_ROLLED_BACK: training, roles, branch, atomic bulk, duplicate retry, gate, 24h, evidence guard, pause';
end $test$;
