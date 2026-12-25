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
-- Isolated, untouched UAT documentary period; all temporary changes roll back. RLS metadata simulation only; no real Storage bytes.
do $$ begin
 if not exists(select 1 from public.be_close_review_period_v1 where month_start='2026-09-01' and state='OPEN')
 or (select count(*) from public.be_close_review_case_v1 where month_start='2026-09-01')<>8
 or (select count(*) from public.be_close_review_case_v1 where month_start='2026-09-01' and source_key like 'CHECK:%' and state='OPEN' and task_status='PENDING' and task_prepared_by is null and task_submitted_by is null)<>8
 or exists(select 1 from public.be_close_documents_v1 where month_start='2026-09-01')
 or exists(select 1 from public.be_close_review_document_v1 d join public.be_close_review_case_v1 c on c.id=d.case_id where c.month_start='2026-09-01')
 or exists(select 1 from public.be_accounting_events where event_date between '2026-09-01' and '2026-09-30')
 then raise exception 'Fixture period is no longer pristine; do not run';end if;
end $$;
set local role authenticated;
do $test$
declare e uuid:='73000000-0000-4000-8000-000000000001';r uuid:='73000000-0000-4000-8000-000000000002';a uuid:='73000000-0000-4000-8000-000000000003';o uuid:='73000000-0000-4000-8000-000000000004';
 m date:='2026-09-01';reg jsonb;t jsonb;tid uuid;doc uuid;resp jsonb;stream text;extra uuid:=gen_random_uuid();n int:=0;
begin
 -- A synthetic administrator uploads a metadata-only PDF and cannot self-verify even with both privileges.
 perform set_config('request.jwt.claim.sub',a::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated','email','uat-cod-admin-fixture@example.invalid')::text,true);
 insert into public.be_close_documents_v1(id,month_start,workstream,source_screen,reference,original_filename,mime_type,byte_size,sha256)
 values(extra,m,'earned_revenue','closing','UAT-DOC-SELF-REVIEW-DENIAL','synthetic-admin.pdf','application/pdf',32,repeat('a',64));
 insert into storage.objects(bucket_id,name,metadata) values('financial-close-documents-v1',a::text||'/'||extra::text,jsonb_build_object('mimetype','application/pdf','size',32));
 begin insert into public.be_close_document_reviews_v1(document_id,decision,existing_record_ref,remarks)
 values(extra,'VERIFIED','UAT-X','Synthetic self approval denied');raise exception 'Self document approval allowed';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',e::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',e,'role','authenticated','email','uat-cod-entry-fixture@example.invalid')::text,true);
 reg:=public.be_close_task_list_v1(m);
 if jsonb_array_length(reg->'tasks')<>8 then raise exception 'Expected 8 workstreams';end if;
 for t in select j from jsonb_array_elements(reg->'tasks') j order by case when j->'guidance'->>'stream'='trial_balance' then 1 else 0 end loop
  stream:=t->'guidance'->>'stream';tid:=(t->>'id')::uuid;doc:=gen_random_uuid();
  insert into public.be_close_documents_v1(id,month_start,workstream,source_screen,reference,original_filename,mime_type,byte_size,sha256)
  values(doc,m,stream,'closing','UAT-SYNTHETIC-'||stream,'synthetic.pdf','application/pdf',32,repeat('b',64));
  -- Metadata only, inside this rollback transaction. No actual blob.
  insert into storage.objects(bucket_id,name,metadata) values('financial-close-documents-v1',e::text||'/'||doc::text,jsonb_build_object('mimetype','application/pdf','size',32));
  select jsonb_build_object('checks',jsonb_agg(true),'document_ids',jsonb_build_array(doc),'reference','UAT-EVIDENCE','existing_ref','UAT-GL-REFERENCE','remarks','Synthetic document and checklist test only') into resp from jsonb_array_elements(t->'guidance'->'checks');
  perform public.be_close_task_action_v1(m,tid,'SUBMIT',resp,'');
  perform set_config('request.jwt.claim.sub',r::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',r,'role','authenticated','email','uat-cod-review-fixture@example.invalid')::text,true);
  begin perform public.be_close_task_action_v1(m,tid,'VERIFY',null,'Synthetic independent review');raise exception 'Unverified document accepted';exception when raise_exception then if sqlerrm='Unverified document accepted' then raise;end if;end;
  insert into public.be_close_document_reviews_v1(document_id,decision,existing_record_ref,remarks)
  values(doc,'VERIFIED','UAT-GL-REFERENCE','Independent synthetic evidence review');
  if not exists(select 1 from public.be_close_document_status_v1 x where x.id=doc and x.uploaded and x.decision='VERIFIED' and x.reviewed_by=r and x.uploaded_by=e) then raise exception 'Document review status mismatch';end if;
  perform public.be_close_task_action_v1(m,tid,'VERIFY',null,'Synthetic independent review');
  n:=n+1;
  perform set_config('request.jwt.claim.sub',e::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',e,'role','authenticated','email','uat-cod-entry-fixture@example.invalid')::text,true);
 end loop;
 if n<>8 then raise exception 'Not all workstreams verified';end if;
 perform set_config('request.jwt.claim.sub',r::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',r,'role','authenticated','email','uat-cod-review-fixture@example.invalid')::text,true);
 reg:=public.be_close_task_list_v1(m);
 if (select count(*) from jsonb_array_elements(reg->'tasks') j where j->>'status'='VERIFIED')<>8 then raise exception 'Verification count mismatch';end if;
 perform public.be_close_review_action_v1(m,'SUBMIT',null,'Synthetic completed evidence pack',null);
 perform set_config('request.jwt.claim.sub',a::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated','email','uat-cod-admin-fixture@example.invalid')::text,true);
 perform public.be_close_review_action_v1(m,'APPROVE',null,'Synthetic independent documentary pack approval',null);
 perform set_config('request.jwt.claim.sub',o::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',o,'role','authenticated','email','uat-cod-outsider-fixture@example.invalid')::text,true);
 if exists(select 1 from public.be_close_document_status_v1 where month_start=m) then raise exception 'Outsider can view document';end if;
end $test$;
reset role;
do $$ begin
 if not exists(select 1 from public.be_close_review_period_v1 where month_start='2026-09-01' and state='APPROVED' and approval_snapshot->>'actual_ledger_locked'='false') then raise exception 'Documentary approval missing or actual period locked';end if;
end $$;
select 'PASS: independent PDF metadata approval, self-review denial, all eight monthly workstreams, trial balance order, independent pack approval, and no ledger lock' result;
rollback;
