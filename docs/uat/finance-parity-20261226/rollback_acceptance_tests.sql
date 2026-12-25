-- UAT only. Run sections as explicit transactions, never remove ROLLBACK.
begin;
-- All records created here must be rolled back. No real identity is impersonated.
insert into auth.users(id,email,role,aud) values
 ('70000000-0000-4000-8000-000000000001','uat-finance-fixture-001@example.invalid','authenticated','authenticated'),
 ('70000000-0000-4000-8000-000000000002','uat-unauthorized-fixture-002@example.invalid','authenticated','authenticated');
insert into public.be_user_account_registry(auth_user_id,email,role,role_code,active,is_active,status)
 values ('70000000-0000-4000-8000-000000000001','uat-finance-fixture-001@example.invalid','finance','finance',true,true,'active'),
 ('70000000-0000-4000-8000-000000000002','uat-unauthorized-fixture-002@example.invalid','data_entry','data_entry',true,true,'active');
update public.be_user_account_registry set branch_code='YGN',must_change_password=false,force_password_change=false,password_change_required=false where auth_user_id='70000000-0000-4000-8000-000000000001';
insert into private.uat_ho_seats_v1(uid,role_code,lvl) values ('70000000-0000-4000-8000-000000000001','finance',1);
insert into public.be_employee_territory_assignments(user_id,scope_type,branch_code,can_read,can_update) values ('70000000-0000-4000-8000-000000000001','BRANCH','YGN',true,true);
insert into public.be_data_entry_parcel_details(pickup_id,parcel_sequence,delivery_way_id,item_price,delivery_fee,cod_amount,actual_collect)
values('UAT-FIN-TEST-PICKUP',1,'UAT-FIN-TEST-WAY-001',40000,4000,44000,44000);
insert into public.be_finance_cod_settlements_v48(delivery_way_id,wayplan_id,expected_cod,settled_amount,settlement_status,settled_at,settlement_reference)
values('UAT-FIN-TEST-WAY-001','UAT-FIN-TEST-WAYPLAN',44000,44000,'SETTLED',now(),'UAT synthetic evidence');
set local role authenticated;
select set_config('request.jwt.claim.sub','70000000-0000-4000-8000-000000000001',true);
select set_config('request.jwt.claims','{"sub":"70000000-0000-4000-8000-000000000001","role":"authenticated","email":"uat-finance-fixture-001@example.invalid"}',true);
do $test$
declare d date:=(now() at time zone 'Asia/Yangon')::date; r jsonb; rowdata jsonb;
begin
 if public.be_current_role()<>'finance' then raise exception 'Finance fixture role mismatch'; end if;
 begin
   perform public.be_finance_cashier_record_way_v1(d,'UAT-FIN-TEST-WAY-001','RIDER','RID-UAT-FIN',43000,'CASH','UAT receipt no explanation',null);
   raise exception 'Missing exception note was accepted';
 exception when raise_exception then if sqlerrm='Missing exception note was accepted' then raise; end if; end;
 r:=public.be_finance_cashier_record_way_v1(d,'UAT-FIN-TEST-WAY-001','RIDER','RID-UAT-FIN',43000,'CASH','UAT synthetic receipt','Synthetic unmatched Wayplan test');
 if r->>'state'<>'CASHIER_RECORDED_NOT_FINAL_SETTLEMENT' then raise exception 'Cashier state incorrect'; end if;
 begin
   perform public.be_finance_cashier_record_way_v1(d,'UAT-FIN-TEST-WAY-001','RIDER','RID-UAT-FIN',43000,'CASH','UAT duplicate receipt','Synthetic unmatched Wayplan test');
   raise exception 'Duplicate receipt accepted';
 exception when unique_violation then null; end;
 r:=public.be_finance_cashier_daily_report_v1(d,d,'RID-UAT-FIN');
 select x into rowdata from jsonb_array_elements(r->'rows') x where x->>'delivery_way_id'='UAT-FIN-TEST-WAY-001';
 if rowdata is null or (rowdata->>'difference_mmk')::numeric<>-1000 or (rowdata->>'finance_settled_amount')::numeric<>44000 then raise exception 'Cashier report mismatch: %',rowdata; end if;
 r:=public.be_finance_daily_settled_events_v1(d,d);
 select x into rowdata from jsonb_array_elements(r->'rows') x where x->>'delivery_way_id'='UAT-FIN-TEST-WAY-001';
 if rowdata is null or (rowdata->>'cashier_vs_data_entry_mmk')::numeric<>-1000 then raise exception 'Settlement date report mismatch'; end if;
end $test$;
select set_config('request.jwt.claim.sub','70000000-0000-4000-8000-000000000002',true);
select set_config('request.jwt.claims','{"sub":"70000000-0000-4000-8000-000000000002","role":"authenticated","email":"uat-unauthorized-fixture-002@example.invalid"}',true);
do $test$ begin
 begin perform public.be_finance_cashier_daily_report_v1(current_date,current_date,null); raise exception 'Unauthorized read accepted'; exception when insufficient_privilege then null; end;
 begin perform public.be_finance_cashier_record_way_v1(current_date,'UAT-FIN-TEST-WAY-001','RIDER','RID-UAT-FIN',1,'CASH','UAT test evidence','Synthetic denied'); raise exception 'Unauthorized write accepted'; exception when insufficient_privilege then null; end;
 if exists(select 1 from public.be_finance_cashier_way_receipts_v1 where delivery_way_id='UAT-FIN-TEST-WAY-001') then raise exception 'RLS leakage'; end if;
end $test$;
reset role;
do $test$ begin
 if (select settled_amount from public.be_finance_cod_settlements_v48 where delivery_way_id='UAT-FIN-TEST-WAY-001')<>44000 then raise exception 'Cashier changed COD source'; end if;
 if has_function_privilege('anon','public.be_finance_cashier_record_way_v1(date,text,text,text,numeric,text,text,text)','execute') then raise exception 'Anonymous cashier write exposed'; end if;
end $test$;
rollback;
begin;
-- Synthetic identities only, must be enclosed in BEGIN/ROLLBACK.
insert into auth.users(id,email,role,aud) values
 ('70000000-0000-4000-8000-000000000011','uat-entry-fixture@example.invalid','authenticated','authenticated'),
 ('70000000-0000-4000-8000-000000000012','uat-review-fixture@example.invalid','authenticated','authenticated'),
 ('70000000-0000-4000-8000-000000000013','uat-admin-fixture@example.invalid','authenticated','authenticated'),
 ('70000000-0000-4000-8000-000000000014','uat-outsider-fixture@example.invalid','authenticated','authenticated');
insert into public.be_user_account_registry(auth_user_id,email,role,role_code,active,is_active,status,branch_code,must_change_password,force_password_change,password_change_required)
values
 ('70000000-0000-4000-8000-000000000011','uat-entry-fixture@example.invalid','finance','finance',true,true,'active','YGN',false,false,false),
 ('70000000-0000-4000-8000-000000000012','uat-review-fixture@example.invalid','finance','finance',true,true,'active','YGN',false,false,false),
 ('70000000-0000-4000-8000-000000000013','uat-admin-fixture@example.invalid','super-admin','super-admin',true,true,'active','YGN',false,false,false),
 ('70000000-0000-4000-8000-000000000014','uat-outsider-fixture@example.invalid','data-entry','data-entry',true,true,'active','YGN',false,false,false);
insert into private.uat_ho_seats_v1(uid,role_code,lvl) values
 ('70000000-0000-4000-8000-000000000011','finance',1),('70000000-0000-4000-8000-000000000012','finance',2);
insert into public.be_employee_territory_assignments(user_id,scope_type,branch_code,can_read,can_update)
values ('70000000-0000-4000-8000-000000000011','BRANCH','YGN',true,true),('70000000-0000-4000-8000-000000000012','BRANCH','YGN',true,true);
set local role authenticated;
do $test$
declare a uuid:='70000000-0000-4000-8000-000000000011'; b uuid:='70000000-0000-4000-8000-000000000012'; status jsonb; task jsonb; s jsonb; d date; k text; n int:=0;
begin
 perform set_config('request.jwt.claim.sub',a::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated','email','uat-entry-fixture@example.invalid')::text,true);
 status:=public.be_finance_daily_status_v1(null);
 d:=(status->>'today')::date;
 status:=public.be_finance_daily_status_v1(d);
 if status->>'enforcement_mode'<>'TRAINING' or (status->>'blocked')::boolean then raise exception 'Training gate not optional';end if;
 s:=public.be_finance_daily_sources_v1(d);
 if s->'cashier_cod'->>'unavailable'='true' or not(s->'cashier_cod' ? 'records') then raise exception 'Cashier source unavailable';end if;
 if jsonb_array_length(status->'tasks')<>7 then raise exception 'Daily checklist count invalid';end if;
 for task in select x from jsonb_array_elements(status->'tasks') x loop
  if (task->>'revision')::integer<>0 then raise exception 'Existing daily task revision; would not overwrite';end if;
  k:=task->>'task_code';
  perform public.be_finance_daily_task_save_v1(d,k,'SUBMIT','MATCHED','UAT synthetic evidence','Test entry only',0);
  begin perform public.be_finance_daily_task_save_v1(d,k,'VERIFY',null,null,'Synthetic self review',1);raise exception 'Self verification accepted';exception when insufficient_privilege then null;end;
  perform set_config('request.jwt.claim.sub',b::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',b,'role','authenticated','email','uat-review-fixture@example.invalid')::text,true);
  perform public.be_finance_daily_task_save_v1(d,k,'RETURN',null,null,'Synthetic return for correction',1);
  perform set_config('request.jwt.claim.sub',a::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated','email','uat-entry-fixture@example.invalid')::text,true);
  perform public.be_finance_daily_task_save_v1(d,k,'SUBMIT','MATCHED','UAT synthetic corrected evidence','Test correction',2);
  perform set_config('request.jwt.claim.sub',b::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',b,'role','authenticated','email','uat-review-fixture@example.invalid')::text,true);
  perform public.be_finance_daily_task_save_v1(d,k,'VERIFY',null,null,'Independent synthetic verification',3);
  perform set_config('request.jwt.claim.sub',a::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated','email','uat-entry-fixture@example.invalid')::text,true);
  n:=n+1;
 end loop;
 status:=public.be_finance_daily_status_v1(d);
 if n<>7 or (select count(*) from jsonb_array_elements(status->'tasks') x where x->>'stage'='VERIFIED')<>7 then raise exception 'Daily checklist incomplete';end if;
end $test$;
reset role;
set local role authenticated;
do $test$
declare a uuid:='70000000-0000-4000-8000-000000000011'; b uuid:='70000000-0000-4000-8000-000000000012'; outsider uuid:='70000000-0000-4000-8000-000000000014'; m date:='2026-11-01'; task jsonb; reg jsonb; response jsonb; tid uuid;
begin
 perform set_config('request.jwt.claim.sub',a::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated','email','uat-entry-fixture@example.invalid')::text,true);
 reg:=public.be_close_task_list_v1(m);
 if jsonb_array_length(reg->'tasks')<>8 or reg->>'can_entry' <> 'true' or reg->>'can_review' <> 'false' then raise exception 'Entry role permissions invalid: %',reg - 'tasks' - 'months' - 'documents'; end if;
 select x into task from jsonb_array_elements(reg->'tasks') x where x->'guidance'->>'stream'='earned_revenue';
 tid:=(task->>'id')::uuid;
 select jsonb_build_object('checks',jsonb_agg(false),'document_ids','[]'::jsonb,'reference','UAT synthetic ref','existing_ref','UAT GL reference','remarks','Synthetic monthly close exercise') into response from jsonb_array_elements(task->'guidance'->'checks');
 begin perform public.be_close_task_action_v1(m,tid,'SUBMIT',response,''); raise exception 'Incomplete submission allowed'; exception when raise_exception then if sqlerrm='Incomplete submission allowed' then raise; end if; end;
 perform public.be_close_task_action_v1(m,tid,'SAVE',response,'');
 reg:=public.be_close_task_list_v1(m);
 if not exists(select 1 from jsonb_array_elements(reg->'tasks') x where x->>'id'=tid::text and x->>'status'='DRAFT') then raise exception 'Draft not saved'; end if;
 perform set_config('request.jwt.claim.sub',b::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',b,'role','authenticated','email','uat-review-fixture@example.invalid')::text,true);
 reg:=public.be_close_task_list_v1(m);
 if reg->>'can_entry'<>'false' or reg->>'can_review'<>'true' then raise exception 'Review seat permissions invalid'; end if;
 begin perform public.be_close_task_action_v1(m,tid,'SAVE',response,''); raise exception 'Review seat edited entry draft'; exception when insufficient_privilege then null; end;
 begin perform public.be_close_task_action_v1(m,tid,'VERIFY',null,'Synthetic verification'); raise exception 'Unsubmitted task verified'; exception when insufficient_privilege then null; end;
 perform set_config('request.jwt.claim.sub',outsider::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',outsider,'role','authenticated')::text,true);
 begin perform public.be_close_task_list_v1(m); raise exception 'Outsider read allowed'; exception when insufficient_privilege then null; end;
end $test$;
reset role;
rollback;
begin;
-- Synthetic identities only, must be enclosed in BEGIN/ROLLBACK.
insert into auth.users(id,email,role,aud) values
 ('70000000-0000-4000-8000-000000000011','uat-entry-fixture@example.invalid','authenticated','authenticated'),
 ('70000000-0000-4000-8000-000000000012','uat-review-fixture@example.invalid','authenticated','authenticated'),
 ('70000000-0000-4000-8000-000000000013','uat-admin-fixture@example.invalid','authenticated','authenticated'),
 ('70000000-0000-4000-8000-000000000014','uat-outsider-fixture@example.invalid','authenticated','authenticated');
insert into public.be_user_account_registry(auth_user_id,email,role,role_code,active,is_active,status,branch_code,must_change_password,force_password_change,password_change_required)
values
 ('70000000-0000-4000-8000-000000000011','uat-entry-fixture@example.invalid','finance','finance',true,true,'active','YGN',false,false,false),
 ('70000000-0000-4000-8000-000000000012','uat-review-fixture@example.invalid','finance','finance',true,true,'active','YGN',false,false,false),
 ('70000000-0000-4000-8000-000000000013','uat-admin-fixture@example.invalid','super-admin','super-admin',true,true,'active','YGN',false,false,false),
 ('70000000-0000-4000-8000-000000000014','uat-outsider-fixture@example.invalid','data-entry','data-entry',true,true,'active','YGN',false,false,false);
insert into private.uat_ho_seats_v1(uid,role_code,lvl) values
 ('70000000-0000-4000-8000-000000000011','finance',1),('70000000-0000-4000-8000-000000000012','finance',2);
insert into public.be_employee_territory_assignments(user_id,scope_type,branch_code,can_read,can_update)
values ('70000000-0000-4000-8000-000000000011','BRANCH','YGN',true,true),('70000000-0000-4000-8000-000000000012','BRANCH','YGN',true,true);
set local role authenticated;
do $test$
declare a uuid:='70000000-0000-4000-8000-000000000011'; b uuid:='70000000-0000-4000-8000-000000000012'; sa uuid:='70000000-0000-4000-8000-000000000013'; outsider uuid:='70000000-0000-4000-8000-000000000014'; t record; k text; path text; n int:=0;
begin
 -- Only synthetic users. Verified under actual authenticated role/RLS.
 perform set_config('request.jwt.claim.sub',sa::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',sa,'role','authenticated','email','uat-admin-fixture@example.invalid')::text,true);
 if not (public.be_fc_context_v1()->>'admin')::boolean then raise exception 'Admin role mismatch'; end if;
 if (select count(*) from public.be_fc_tasks_v1 where status='PENDING' and assignee is null and reviewer is null)<>24 then raise exception 'Existing staff task state is not pristine; do not overwrite'; end if;
 begin perform public.be_fc_assign_v1('FC-12',a,a);raise exception 'Self assignment accepted';exception when raise_exception then if sqlerrm='Self assignment accepted' then raise;end if;end;
 for t in select id from public.be_fc_tasks_v1 order by id loop
  perform public.be_fc_assign_v1(t.id,a,case when t.id='FC-24' then sa else b end);
 end loop;
 perform set_config('request.jwt.claim.sub',outsider::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',outsider,'role','authenticated')::text,true);
 if exists(select 1 from public.be_fc_tasks_v1) then raise exception 'Unassigned outsider sees tasks';end if;
 begin perform public.be_fc_assign_v1('FC-12',outsider,b);raise exception 'Outsider assigned task'; exception when raise_exception then if sqlerrm='Outsider assigned task' then raise;end if;end;
 begin insert into storage.objects(bucket_id,name) values('be-finance-close-evidence-v1','FC-12/'||outsider::text||'/synthetic-denied.pdf');raise exception 'Unauthorized object metadata accepted';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',a::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated','email','uat-entry-fixture@example.invalid')::text,true);
 if (select count(*) from public.be_fc_tasks_v1)<>24 then raise exception 'Preparer assigned tasks invisible';end if;
 begin perform public.be_fc_transition_v1('FC-12','SUBMIT','Synthetic complete','UAT reference');raise exception 'No-evidence submission accepted';exception when raise_exception then if sqlerrm='No-evidence submission accepted' then raise;end if;end;
 for t in select id from public.be_fc_tasks_v1 order by id loop
  perform public.be_fc_transition_v1(t.id,'START','Synthetic task exercise','');
  path:=t.id||'/'||a::text||'/synthetic-uattest.pdf';
  -- Metadata only: no object bytes are created/persisted in Storage.
  insert into storage.objects(bucket_id,name,metadata) values('be-finance-close-evidence-v1',path,jsonb_build_object('mimetype','application/pdf','size',32));
  perform public.be_fc_attach_v1(t.id,path,'synthetic-uattest.pdf');
  perform public.be_fc_transition_v1(t.id,'SUBMIT','Synthetic task completed with evidence','UAT-REF-'||t.id);
 end loop;
 begin perform public.be_fc_transition_v1('FC-12','APPROVE','Attempted self approval','');raise exception 'Self approval accepted';exception when raise_exception then if sqlerrm='Self approval accepted' then raise;end if;end;
 perform set_config('request.jwt.claim.sub',sa::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',sa,'role','authenticated','email','uat-admin-fixture@example.invalid')::text,true);
 begin perform public.be_fc_transition_v1('FC-24','APPROVE','Premature final approval','');raise exception 'Final approval bypassed dependencies';exception when raise_exception then if sqlerrm='Final approval bypassed dependencies' then raise;end if;end;
 for i in 1..24 loop
  select q.id into k from public.be_fc_tasks_v1 q where q.status='SUBMITTED' and not exists(select 1 from unnest(q.dependencies) x(id) left join public.be_fc_tasks_v1 p on p.id=x.id where p.status is distinct from 'APPROVED') order by q.id limit 1;
  if k is null then raise exception 'Dependency graph could not advance after %',n;end if;
  if k<>'FC-24' then
   perform set_config('request.jwt.claim.sub',b::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',b,'role','authenticated','email','uat-review-fixture@example.invalid')::text,true);
  end if;
  perform public.be_fc_transition_v1(k,'APPROVE','Independent synthetic evidence reviewed','');
  n:=n+1;
  perform set_config('request.jwt.claim.sub',sa::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',sa,'role','authenticated','email','uat-admin-fixture@example.invalid')::text,true);
 end loop;
 if n<>24 or (select count(*) from public.be_fc_tasks_v1 where status='APPROVED')<>24 or (select count(*) from public.be_fc_evidence_v1 where uploaded_by=a)<>24 then raise exception 'Not every task accepted';end if;
end $test$;
reset role;
rollback;
begin;
-- Synthetic identities only, must be enclosed in BEGIN/ROLLBACK.
insert into auth.users(id,email,role,aud) values
 ('70000000-0000-4000-8000-000000000011','uat-entry-fixture@example.invalid','authenticated','authenticated'),
 ('70000000-0000-4000-8000-000000000012','uat-review-fixture@example.invalid','authenticated','authenticated'),
 ('70000000-0000-4000-8000-000000000013','uat-admin-fixture@example.invalid','authenticated','authenticated'),
 ('70000000-0000-4000-8000-000000000014','uat-outsider-fixture@example.invalid','authenticated','authenticated');
insert into public.be_user_account_registry(auth_user_id,email,role,role_code,active,is_active,status,branch_code,must_change_password,force_password_change,password_change_required)
values
 ('70000000-0000-4000-8000-000000000011','uat-entry-fixture@example.invalid','finance','finance',true,true,'active','YGN',false,false,false),
 ('70000000-0000-4000-8000-000000000012','uat-review-fixture@example.invalid','finance','finance',true,true,'active','YGN',false,false,false),
 ('70000000-0000-4000-8000-000000000013','uat-admin-fixture@example.invalid','super-admin','super-admin',true,true,'active','YGN',false,false,false),
 ('70000000-0000-4000-8000-000000000014','uat-outsider-fixture@example.invalid','data-entry','data-entry',true,true,'active','YGN',false,false,false);
insert into private.uat_ho_seats_v1(uid,role_code,lvl) values
 ('70000000-0000-4000-8000-000000000011','finance',1),('70000000-0000-4000-8000-000000000012','finance',2);
insert into public.be_employee_territory_assignments(user_id,scope_type,branch_code,can_read,can_update)
values ('70000000-0000-4000-8000-000000000011','BRANCH','YGN',true,true),('70000000-0000-4000-8000-000000000012','BRANCH','YGN',true,true);
insert into auth.users(id,email,role,aud) values
 ('70000000-0000-4000-8000-000000000015','uat-rider-fixture@example.invalid','authenticated','authenticated'),
 ('70000000-0000-4000-8000-000000000016','uat-rider2-fixture@example.invalid','authenticated','authenticated');
insert into public.be_user_account_registry(auth_user_id,email,role,role_code,active,is_active,status,branch_code,must_change_password,force_password_change,password_change_required)
values
 ('70000000-0000-4000-8000-000000000015','uat-rider-fixture@example.invalid','rider','rider',true,true,'active','ISN',false,false,false),
 ('70000000-0000-4000-8000-000000000016','uat-rider2-fixture@example.invalid','rider','rider',true,true,'active','ISN',false,false,false);
insert into public.be_employee_territory_assignments(user_id,scope_type,branch_code,can_read,can_update)
 values ('70000000-0000-4000-8000-000000000015','BRANCH','ISN',true,true),('70000000-0000-4000-8000-000000000016','BRANCH','ISN',true,true);
insert into public.be_mobile_workforce_accounts(worker_id,role_type,workforce_code,auth_user_id,role,active,is_active)
 values('UAT-FIN-RIDER-01','RIDER','RID-UAT-FIN-01','70000000-0000-4000-8000-000000000015','rider',true,true),
 ('UAT-FIN-RIDER-02','RIDER','RID-UAT-FIN-02','70000000-0000-4000-8000-000000000016','rider',true,true);
insert into public.be_field_finance_settlements_v1(work_date,wayplan_id,rider_code,party_signatures,status,expected_cod,actual_collected)
 values((now() at time zone 'Asia/Yangon')::date,'UAT-FIN-FIELD-SETTLE','RID-UAT-FIN-01','{}','READY_TO_SETTLE',44000,44000),
 ((now() at time zone 'Asia/Yangon')::date,'UAT-FIN-OTHER-SETTLE','RID-UAT-FIN-02','{}','READY_TO_SETTLE',2000,2000);
set local role authenticated;
do $test$
declare a uuid:='70000000-0000-4000-8000-000000000011'; rider uuid:='70000000-0000-4000-8000-000000000015'; reviewer uuid:='70000000-0000-4000-8000-000000000012'; d date:=(now() at time zone 'Asia/Yangon')::date;r jsonb;
begin
 perform set_config('request.jwt.claim.sub',a::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated','email','uat-entry-fixture@example.invalid')::text,true);
 r:=public.be_finance_field_settlement_sign_v1(d,'UAT-FIN-FIELD-SETTLE','Finance synthetic','Test only');
 if r->>'signer'<>'finance' then raise exception 'Finance sign failed: %',r;end if;
 perform set_config('request.jwt.claim.sub',reviewer::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',reviewer,'role','authenticated','email','uat-review-fixture@example.invalid')::text,true);
 r:=public.be_finance_field_settlement_sign_v1(d,'UAT-FIN-FIELD-SETTLE','Reviewer synthetic','Not assigned entry');
 if r->>'ok'<>'false' then raise exception 'Reviewer overrode entry signature';end if;
 perform set_config('request.jwt.claim.sub',rider::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',rider,'role','authenticated','email','uat-rider-fixture@example.invalid')::text,true);
 r:=public.be_finance_field_settlement_center_v1(d);
 if not exists(select 1 from jsonb_array_elements(r->'rows') x where x->>'wayplan_id'='UAT-FIN-FIELD-SETTLE') or exists(select 1 from jsonb_array_elements(r->'rows') x where x->>'wayplan_id'='UAT-FIN-OTHER-SETTLE') then raise exception 'Field scoped read failure';end if;
 r:=public.be_finance_field_settlement_sign_v1(d,'UAT-FIN-OTHER-SETTLE','Wrong rider','Test denied');
 if r->>'ok'<>'false' then raise exception 'Unassigned rider signature allowed';end if;
 r:=public.be_finance_field_settlement_sign_v1(d,'UAT-FIN-FIELD-SETTLE','Rider synthetic','Test only');
 if r->>'signer'<>'rider' then raise exception 'Rider sign failed: %',r;end if;
end $test$;
reset role;
do $test$ begin
 if not exists(select 1 from public.be_field_finance_settlements_v1 where wayplan_id='UAT-FIN-FIELD-SETTLE' and party_signatures ? 'finance' and party_signatures ? 'rider' and status='READY_TO_SETTLE') then raise exception 'Signature proof mismatch or accidental clear';end if;
end $test$;
rollback;
begin;
-- Synthetic identities only, must be enclosed in BEGIN/ROLLBACK.
insert into auth.users(id,email,role,aud) values
 ('70000000-0000-4000-8000-000000000011','uat-entry-fixture@example.invalid','authenticated','authenticated'),
 ('70000000-0000-4000-8000-000000000012','uat-review-fixture@example.invalid','authenticated','authenticated'),
 ('70000000-0000-4000-8000-000000000013','uat-admin-fixture@example.invalid','authenticated','authenticated'),
 ('70000000-0000-4000-8000-000000000014','uat-outsider-fixture@example.invalid','authenticated','authenticated');
insert into public.be_user_account_registry(auth_user_id,email,role,role_code,active,is_active,status,branch_code,must_change_password,force_password_change,password_change_required)
values
 ('70000000-0000-4000-8000-000000000011','uat-entry-fixture@example.invalid','finance','finance',true,true,'active','YGN',false,false,false),
 ('70000000-0000-4000-8000-000000000012','uat-review-fixture@example.invalid','finance','finance',true,true,'active','YGN',false,false,false),
 ('70000000-0000-4000-8000-000000000013','uat-admin-fixture@example.invalid','super-admin','super-admin',true,true,'active','YGN',false,false,false),
 ('70000000-0000-4000-8000-000000000014','uat-outsider-fixture@example.invalid','data-entry','data-entry',true,true,'active','YGN',false,false,false);
insert into private.uat_ho_seats_v1(uid,role_code,lvl) values
 ('70000000-0000-4000-8000-000000000011','finance',1),('70000000-0000-4000-8000-000000000012','finance',2);
insert into public.be_employee_territory_assignments(user_id,scope_type,branch_code,can_read,can_update)
values ('70000000-0000-4000-8000-000000000011','BRANCH','YGN',true,true),('70000000-0000-4000-8000-000000000012','BRANCH','YGN',true,true);
insert into public.be_finance_cod_settlements_v48(delivery_way_id,wayplan_id,expected_cod,reported_collected,rider_remittance,settled_amount,settlement_status,variance_type,variance_amount,proof_status)
values('UAT-COD-REVIEW-FIXTURE','UAT-FIN-REVIEW-PLAN',44000,43000,43000,0,'ON_HOLD','SHORTAGE',1000,'AVAILABLE');
insert into public.be_thirdparty_finance_review_v1(delivery_way_id,provider_code,cs_outcome,cs_revision,finance_review_status,expected_cod_mmk,verified_cash_received_mmk,actual_settlement_posted)
values('UAT-PROVIDER-REVIEW-FIXTURE','UAT-TEST-PROVIDER','DELIVERED',1,'DELIVERED_RECEIPT_AND_CHARGES_REVIEW',12000,11000,false);
set local role authenticated;
do $test$
declare a uuid:='70000000-0000-4000-8000-000000000011'; b uuid:='70000000-0000-4000-8000-000000000014'; r jsonb; rowdata jsonb;
begin
 perform set_config('request.jwt.claim.sub',a::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated','email','uat-entry-fixture@example.invalid')::text,true);
 r:=public.be_uat_finance_review_rows_v1('COD','UAT-COD-REVIEW-FIXTURE',0,100);rowdata:=r->'rows'->0;
 if (r->>'total')::int<>1 or (rowdata->>'expected_cod')::numeric<>44000 or (rowdata->>'reported_collected')::numeric<>43000 or (rowdata->>'variance_amount')::numeric<>1000 or rowdata->>'settlement_status'<>'ON_HOLD' then raise exception 'COD review data mismatch';end if;
 r:=public.be_uat_finance_review_rows_v1('PROVIDER','UAT-PROVIDER-REVIEW-FIXTURE',0,100);rowdata:=r->'rows'->0;
 if (r->>'total')::int<>1 or (rowdata->>'expected_cod_mmk')::numeric<>12000 or (rowdata->>'verified_cash_received_mmk')::numeric<>11000 or rowdata->>'actual_settlement_posted'<>'false' then raise exception 'Provider review data mismatch';end if;
 perform set_config('request.jwt.claim.sub',b::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',b,'role','authenticated')::text,true);
 begin perform public.be_uat_finance_review_rows_v1('COD','',0,100);raise exception 'Unauthorized COD access';exception when insufficient_privilege then null;end;
 begin perform public.be_uat_finance_review_rows_v1('PROVIDER','',0,100);raise exception 'Unauthorized provider access';exception when insufficient_privilege then null;end;
end $test$;
reset role;
rollback;
