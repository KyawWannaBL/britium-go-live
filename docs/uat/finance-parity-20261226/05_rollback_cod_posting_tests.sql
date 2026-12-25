begin;
-- Test fixture transaction; BEGIN/ROLLBACK added by caller.
insert into auth.users(id,email,role,aud) values
 ('73000000-0000-4000-8000-000000000001','uat-cod-entry-fixture@example.invalid','authenticated','authenticated'),
 ('73000000-0000-4000-8000-000000000002','uat-cod-review-fixture@example.invalid','authenticated','authenticated'),
 ('73000000-0000-4000-8000-000000000003','uat-cod-admin-fixture@example.invalid','authenticated','authenticated'),
 ('73000000-0000-4000-8000-000000000004','uat-cod-outsider-fixture@example.invalid','authenticated','authenticated');
insert into public.be_user_account_registry(auth_user_id,email,role,role_code,active,is_active,status,branch_code,must_change_password,force_password_change,password_change_required) values
 ('73000000-0000-4000-8000-000000000001','uat-cod-entry-fixture@example.invalid','finance','finance',true,true,'active','YGN',false,false,false),
 ('73000000-0000-4000-8000-000000000002','uat-cod-review-fixture@example.invalid','finance','finance',true,true,'active','YGN',false,false,false),
 ('73000000-0000-4000-8000-000000000003','uat-cod-admin-fixture@example.invalid','super-admin','super-admin',true,true,'active','YGN',false,false,false),
 ('73000000-0000-4000-8000-000000000004','uat-cod-outsider-fixture@example.invalid','data-entry','data-entry',true,true,'active','YGN',false,false,false);
insert into private.uat_ho_seats_v1(uid,role_code,lvl) values
 ('73000000-0000-4000-8000-000000000001','finance',1),('73000000-0000-4000-8000-000000000002','finance',2);
insert into public.be_employee_territory_assignments(user_id,scope_type,branch_code,can_read,can_update) values
 ('73000000-0000-4000-8000-000000000001','BRANCH','YGN',true,true),('73000000-0000-4000-8000-000000000002','BRANCH','YGN',true,true);
insert into public.be_data_entry_parcel_details(pickup_id,parcel_sequence,delivery_way_id,item_price,delivery_fee,cod_amount,actual_collect,parcel_status,financial_validation_status)
values('UAT-COD-PHASE3-PICKUP',1,'UAT-COD-PHASE3-WAY',40000,4000,44000,44000,'DELIVERED','OK');
insert into public.be_wayplan_dispatches(wayplan_id,branch_code,rider_code,wayplan_status,total_stops,total_parcels,total_cod,dispatched_at)
values('UAT-COD-PHASE3-PLAN','YGN','RID-UAT-PHASE3','COMPLETED',1,1,44000,now());
insert into public.be_wayplan_dispatch_stops(wayplan_id,stop_sequence,delivery_way_id,pickup_id,cod_amount,cod_collected,stop_status,delivered_at,rider_proof_url)
values('UAT-COD-PHASE3-PLAN',1,'UAT-COD-PHASE3-WAY','UAT-COD-PHASE3-PICKUP',44000,44000,'DELIVERED',now(),'uat synthetic proof reference');
insert into public.be_accounting_periods(period_code,period_start,period_end,status)
select 'UAT-COD-PHASE3-PERIOD',d,d,'OPEN' from (select (now() at time zone 'Asia/Yangon')::date d) x
where not exists(select 1 from public.be_accounting_periods p where x.d between p.period_start and p.period_end);
set local role authenticated;
do $test$
declare e uuid:='73000000-0000-4000-8000-000000000001';r uuid:='73000000-0000-4000-8000-000000000002';a uuid:='73000000-0000-4000-8000-000000000003';o uuid:='73000000-0000-4000-8000-000000000004'; rowdata jsonb; result jsonb; request jsonb; d date:=(now() at time zone 'Asia/Yangon')::date;
begin
 perform set_config('request.jwt.claim.sub',e::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',e,'role','authenticated','email','uat-cod-entry-fixture@example.invalid')::text,true);
 result:=public.be_finance_cod_sync_v48('UAT-COD-PHASE3-PLAN');
 if not (result->>'ok')::boolean or (result->>'synced_rows')::int<>1 then raise exception 'Source sync failed: %',result;end if;
 result:=public.be_uat_cod_posting_rows_v1('UAT-COD-PHASE3-WAY',0,100);rowdata:=result->'rows'->0;
 if result->>'can_review'<>'false' or rowdata->>'cod_expected'<>'44000.00' then raise exception 'Entry read/permission mismatch: %',result;end if;
 request:=jsonb_build_object('action','CONFIRM','row_id',rowdata->>'id','operation_id',gen_random_uuid(),'expected_updated_at',rowdata->>'updated_at','actual_collected',44000,'payment_method','CASH','reference','UAT-PHASE3-RECEIPT');
 result:=public.be_finance_cod_review_action_v213(request);
 if result->>'error'<>'FINANCE_REQUIRED' then raise exception 'Entry could confirm: %',result;end if;
 perform set_config('request.jwt.claim.sub',r::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',r,'role','authenticated','email','uat-cod-review-fixture@example.invalid')::text,true);
 result:=public.be_finance_cod_review_action_v213(request);
 if result->>'error'<>'MATCHING_CASHIER_RECEIPT_REQUIRED' then raise exception 'Missing cashier evidence accepted or wrong denial: %',result;end if;
 result:=public.be_finance_settle_wayplan_cod(jsonb_build_object('wayplan_id','UAT-COD-PHASE3-PLAN'));
 if result->>'error'<>'EXPLICIT_REVIEW_REQUIRED' then raise exception 'Legacy batch bypass: %',result;end if;
 perform set_config('request.jwt.claim.sub',e::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',e,'role','authenticated','email','uat-cod-entry-fixture@example.invalid')::text,true);
 result:=public.be_finance_cashier_record_way_v1(d,'UAT-COD-PHASE3-WAY','RIDER','RID-UAT-PHASE3',44000,'CASH','UAT-PHASE3-RECEIPT',null);
 if not (result->>'ok')::boolean or result->>'worker_match'<>'true' then raise exception 'Real cashier source failed: %',result;end if;
 perform set_config('request.jwt.claim.sub',r::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',r,'role','authenticated','email','uat-cod-review-fixture@example.invalid')::text,true);
 result:=public.be_finance_cod_review_action_v213(request||jsonb_build_object('actual_collected',43000));
 if result->>'error'<>'AMOUNT_MISMATCH' then raise exception 'Wrong amount accepted: %',result;end if;
 result:=public.be_finance_cod_review_action_v213(request);
 if not coalesce((result->>'ok')::boolean,false) or result->'accounting_sync'->>'code'<>'DRAFT_SYNC_COMPLETE' then raise exception 'COD confirmation/accounting sync failed: %',result;end if;
 result:=public.be_finance_cod_review_action_v213(request);
 if result->>'idempotent'<>'true' then raise exception 'Replay not idempotent: %',result;end if;
 result:=public.be_uat_cod_posting_rows_v1('UAT-COD-PHASE3-WAY',0,100);rowdata:=result->'rows'->0;
 if rowdata->>'settlement_status'<>'SETTLED' or jsonb_array_length(rowdata->'accounting_events')<>2 then raise exception 'Settlement projection failed: %',result;end if;
 perform set_config('request.jwt.claim.sub',o::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',o,'role','authenticated','email','uat-cod-outsider-fixture@example.invalid')::text,true);
 begin perform public.be_uat_cod_posting_rows_v1('',0,100);raise exception 'Outsider read accepted';exception when insufficient_privilege then null;end;
 result:=public.be_finance_cod_review_action_v213(request);
 if result->>'error'<>'FINANCE_REQUIRED' then raise exception 'Outsider mutation accepted';end if;
end $test$;
reset role;
do $test$ begin
 if (select count(*) from public.be_accounting_events where source_record_id='UAT-COD-PHASE3-WAY' and review_status='REVIEW_PENDING' and total_amount=44000)<>2 then raise exception 'Missing accounting drafts';end if;
 if (select count(*) from public.be_accounting_event_lines l join public.be_accounting_events e on l.event_id=e.id where e.source_record_id='UAT-COD-PHASE3-WAY')<>4 then raise exception 'Wrong line count';end if;
 if exists(select 1 from public.be_accounting_event_lines l join public.be_accounting_events e on e.id=l.event_id where e.source_record_id='UAT-COD-PHASE3-WAY' group by event_id having sum(debit_amount)<>44000 or sum(credit_amount)<>44000) then raise exception 'Unbalanced draft';end if;
 if exists(select 1 from public.be_journal_entries j join public.be_accounting_events e on e.id=j.source_event_id where e.source_record_id='UAT-COD-PHASE3-WAY') then raise exception 'Journal posted before approval';end if;
end $test$;
-- Actual independent approval and ledger posting through the installed UAT authorization wrappers.
do $test$ declare evt record; res jsonb;
begin
 perform set_config('request.jwt.claim.sub','73000000-0000-4000-8000-000000000003',true);
 perform set_config('request.jwt.claims','{"sub":"73000000-0000-4000-8000-000000000003","role":"authenticated","email":"uat-cod-admin-fixture@example.invalid"}',true);
 for evt in select id from public.be_accounting_events where source_record_id='UAT-COD-PHASE3-WAY' loop
  res:=public.be_accounting_post_approved_event_v2(evt.id,'Synthetic prior approval denial');
  if res->>'code'<>'REVIEW_APPROVAL_REQUIRED' then raise exception 'Journal posted without approval: %',res;end if;
  res:=public.be_accounting_review_event_v1(evt.id,'APPROVE','Independent synthetic COD approval');
  if res->>'code'<>'APPROVED' then raise exception 'Approval failed: %',res;end if;
  res:=public.be_accounting_post_approved_event_v2(evt.id,'Synthetic posted journal');
  if not coalesce((res->>'ok')::boolean,false) then raise exception 'Journal post failed: %',res;end if;
  res:=public.be_accounting_post_approved_event_v2(evt.id,'Synthetic journal replay');
  if res->>'code'<>'ALREADY_POSTED' then raise exception 'Journal replay failed: %',res;end if;
 end loop;
 if (select count(*) from public.be_journal_entries j join public.be_accounting_events e on j.source_event_id=e.id where e.source_record_id='UAT-COD-PHASE3-WAY' and j.status='POSTED')<>2 then raise exception 'Journal count invalid';end if;
 if (select count(*) from public.be_journal_lines l join public.be_journal_entries j on l.journal_id=j.id join public.be_accounting_events e on j.source_event_id=e.id where e.source_record_id='UAT-COD-PHASE3-WAY')<>4 then raise exception 'Journal line count invalid';end if;
end $test$;
select 'PASS: actual COD source, cashier, restricted confirmation, duplicate replay, two independent balanced journals, posting approval, and no outsider access' as result;

rollback;
