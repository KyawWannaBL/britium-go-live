-- Isolated close verification register; never posts to accounting, parcel or settlement tables.
create table public.be_fc_tasks_v1 (
 id text primary key check(id ~ '^FC-[0-9]{2}$'),
 task text not null, sheet text not null, action text not null, proof text not null,
 owner_label text not null, due date not null, review_label text not null, accept text not null,
 dependency_label text not null, dependencies text[] not null default '{}', priority text not null,
 assignee uuid, reviewer uuid, status text not null default 'PENDING' check(status in ('PENDING','IN_PROGRESS','BLOCKED','SUBMITTED','RETURNED','APPROVED')),
 notes text not null default '', reference text not null default '', review_notes text not null default '',
 submitted_at timestamptz, approved_at timestamptz, updated_at timestamptz not null default now(),
 check(assignee is null or reviewer is null or assignee <> reviewer)
);
create table public.be_fc_evidence_v1 (
 id uuid primary key default gen_random_uuid(), task_id text not null references public.be_fc_tasks_v1(id),
 object_path text not null unique, file_name text not null, uploaded_by uuid not null, created_at timestamptz not null default now()
);
create table public.be_fc_audit_v1 (
 id bigint generated always as identity primary key, task_id text not null references public.be_fc_tasks_v1(id),
 actor uuid not null, action text not null, old_status text not null, new_status text not null,
 details jsonb not null default '{}'::jsonb, created_at timestamptz not null default now()
);
create function private.be_fc_active_role_v1(p_user uuid) returns text language sql stable security definer set search_path='' as $$
 select coalesce((select lower(replace(coalesce(nullif(role_code,''),nullif(app_role,''),nullif(user_role,''),role),'-','_'))
 from public.be_user_account_registry where auth_user_id=p_user and coalesce(active,is_active,true)
 and lower(coalesce(status,'active')) in ('active','enabled') order by updated_at desc nulls last limit 1),'');
$$;
create function private.be_fc_admin_v1() returns boolean language sql stable security definer set search_path='' as $$
 select private.be_fc_active_role_v1(auth.uid()) in ('super_admin','superadmin');
$$;
create function private.be_fc_access_v1(p_task text) returns boolean language sql stable security definer set search_path='' as $$
 select private.be_fc_active_role_v1(auth.uid()) <> '' and exists(
 select 1 from public.be_fc_tasks_v1 t where t.id=p_task and (private.be_fc_admin_v1() or auth.uid() in(t.assignee,t.reviewer)));
$$;
create function private.be_fc_upload_v1(p_task text) returns boolean language sql stable security definer set search_path='' as $$
 select private.be_fc_active_role_v1(auth.uid()) <> '' and exists(select 1 from public.be_fc_tasks_v1 t
 where t.id=p_task and t.assignee=auth.uid() and t.status in ('PENDING','IN_PROGRESS','RETURNED','BLOCKED'));
$$;
revoke all on function private.be_fc_active_role_v1(uuid),private.be_fc_admin_v1(),private.be_fc_access_v1(text),private.be_fc_upload_v1(text) from public,anon,authenticated;
grant execute on function private.be_fc_access_v1(text),private.be_fc_upload_v1(text) to authenticated;
alter table public.be_fc_tasks_v1 enable row level security;
alter table public.be_fc_evidence_v1 enable row level security;
alter table public.be_fc_audit_v1 enable row level security;
revoke all on public.be_fc_tasks_v1, public.be_fc_evidence_v1, public.be_fc_audit_v1 from public,anon,authenticated;
grant select on public.be_fc_tasks_v1, public.be_fc_evidence_v1, public.be_fc_audit_v1 to authenticated;
create policy fc_task_read on public.be_fc_tasks_v1 for select to authenticated using(private.be_fc_access_v1(id));
create policy fc_evidence_read on public.be_fc_evidence_v1 for select to authenticated using(private.be_fc_access_v1(task_id));
create policy fc_audit_read on public.be_fc_audit_v1 for select to authenticated using(private.be_fc_access_v1(task_id));
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 values('be-finance-close-evidence-v1','be-finance-close-evidence-v1',false,20971520,
 array['application/pdf','image/jpeg','image/png','image/webp','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','application/vnd.openxmlformats-officedocument.wordprocessingml.document','text/csv','text/plain','application/vnd.ms-excel','application/octet-stream']);
create policy fc_storage_read on storage.objects for select to authenticated using(
 bucket_id='be-finance-close-evidence-v1' and private.be_fc_access_v1((storage.foldername(name))[1]));
create policy fc_storage_insert on storage.objects for insert to authenticated with check(
 bucket_id='be-finance-close-evidence-v1' and (storage.foldername(name))[2]=auth.uid()::text
 and array_length(storage.foldername(name),1)=2 and private.be_fc_upload_v1((storage.foldername(name))[1]));
-- Restrictive policies prevent legacy broad storage policies allowing access to this bucket.
create policy fc_storage_read_guard on storage.objects as restrictive for select to authenticated using(
 bucket_id<>'be-finance-close-evidence-v1' or (auth.uid() is not null and private.be_fc_access_v1((storage.foldername(name))[1])));
create policy fc_storage_insert_guard on storage.objects as restrictive for insert to authenticated with check(
 bucket_id<>'be-finance-close-evidence-v1' or (auth.uid() is not null and (storage.foldername(name))[2]=auth.uid()::text
 and array_length(storage.foldername(name),1)=2 and private.be_fc_upload_v1((storage.foldername(name))[1])));
create policy fc_storage_anon_read_guard on storage.objects as restrictive for select to anon using(bucket_id<>'be-finance-close-evidence-v1');
create policy fc_storage_anon_insert_guard on storage.objects as restrictive for insert to anon with check(bucket_id<>'be-finance-close-evidence-v1');
create policy fc_storage_update_guard on storage.objects as restrictive for update to public using(bucket_id<>'be-finance-close-evidence-v1') with check(bucket_id<>'be-finance-close-evidence-v1');
create policy fc_storage_delete_guard on storage.objects as restrictive for delete to public using(bucket_id<>'be-finance-close-evidence-v1');
create function public.be_fc_context_v1() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if private.be_fc_active_role_v1(auth.uid())='' then raise exception 'Unauthorized'; end if;
 return jsonb_build_object('uid',auth.uid(),'admin',private.be_fc_admin_v1());
end $$;
create function public.be_fc_people_v1() returns table(uid uuid,label text,role text) language plpgsql stable security definer set search_path='' as $$
begin
 if not private.be_fc_admin_v1() then raise exception 'Unauthorized'; end if;
 return query select distinct on(r.auth_user_id) r.auth_user_id,
 coalesce(nullif(r.display_name,''),nullif(r.full_name,''),r.email,r.auth_user_id::text),
 private.be_fc_active_role_v1(r.auth_user_id) from public.be_user_account_registry r
 where r.auth_user_id is not null and private.be_fc_active_role_v1(r.auth_user_id)<>''
 order by r.auth_user_id,r.updated_at desc nulls last;
end $$;
create function public.be_fc_assign_v1(p_id text,p_assignee uuid,p_reviewer uuid) returns void language plpgsql security definer set search_path='' as $$
declare t public.be_fc_tasks_v1%rowtype;
begin
 if not private.be_fc_admin_v1() then raise exception 'Unauthorized'; end if;
 if p_assignee is null or p_reviewer is null or p_assignee=p_reviewer or private.be_fc_active_role_v1(p_assignee)='' then raise exception 'Two distinct active users required'; end if;
 if private.be_fc_active_role_v1(p_reviewer) not in ('superadmin','super_admin','finance','finance_user','finance_admin','finance_manager','accountant','branch_finance','branch_accountant','finm','bil','ar') then raise exception 'Reviewer must be authorized finance or Super Admin'; end if;
 if p_id='FC-24' and private.be_fc_active_role_v1(p_reviewer) not in ('superadmin','super_admin') then raise exception 'Designated MD final reviewer must be Super Admin'; end if;
 select * into t from public.be_fc_tasks_v1 where id=p_id for update;
 if not found or t.status not in ('PENDING','RETURNED','BLOCKED','IN_PROGRESS') then raise exception 'Task unavailable for reassignment'; end if;
 update public.be_fc_tasks_v1 set assignee=p_assignee,reviewer=p_reviewer,updated_at=now() where id=p_id;
 insert into public.be_fc_audit_v1(task_id,actor,action,old_status,new_status,details)
 values(p_id,auth.uid(),'ASSIGN',t.status,t.status,jsonb_build_object('old_assignee',t.assignee,'old_reviewer',t.reviewer,'assignee',p_assignee,'reviewer',p_reviewer));
end $$;
create function public.be_fc_attach_v1(p_id text,p_path text,p_name text) returns void language plpgsql security definer set search_path='' as $$
declare t public.be_fc_tasks_v1%rowtype;
begin
 select * into t from public.be_fc_tasks_v1 where id=p_id for update;
 if not found or not private.be_fc_upload_v1(p_id) then raise exception 'Upload not allowed'; end if;
 if split_part(p_path,'/',1)<>p_id or split_part(p_path,'/',2)<>auth.uid()::text or length(p_name)>255
 or not exists(select 1 from storage.objects o where o.bucket_id='be-finance-close-evidence-v1' and o.name=p_path) then raise exception 'Missing or invalid stored file'; end if;
 insert into public.be_fc_evidence_v1(task_id,object_path,file_name,uploaded_by) values(p_id,p_path,p_name,auth.uid());
 insert into public.be_fc_audit_v1(task_id,actor,action,old_status,new_status,details) values(p_id,auth.uid(),'ATTACH',t.status,t.status,jsonb_build_object('path',p_path));
end $$;
create function public.be_fc_transition_v1(p_id text,p_action text,p_notes text,p_reference text) returns void language plpgsql security definer set search_path='' as $$
declare t public.be_fc_tasks_v1%rowtype; result text; n text:=trim(coalesce(p_notes,'')); ref text:=trim(coalesce(p_reference,''));
begin
 if private.be_fc_active_role_v1(auth.uid())='' then raise exception 'Unauthorized'; end if;
 select * into t from public.be_fc_tasks_v1 where id=p_id for update;
 if not found then raise exception 'Task not found'; end if;
 if length(n)>12000 or length(ref)>4000 then raise exception 'Input too long'; end if;
 if p_action in ('START','SAVE','BLOCK','SUBMIT') then
   if t.assignee is distinct from auth.uid() or t.reviewer is null or t.status not in ('PENDING','IN_PROGRESS','RETURNED','BLOCKED') then raise exception 'Assigned preparer only'; end if;
   if p_action in ('BLOCK','SUBMIT') and n='' then raise exception 'Notes required'; end if;
   if p_action='SUBMIT' and (ref='' or not exists(select 1 from public.be_fc_evidence_v1 e where e.task_id=p_id)) then raise exception 'Supporting file and evidence reference required'; end if;
   result:=case p_action when 'BLOCK' then 'BLOCKED' when 'SUBMIT' then 'SUBMITTED' else 'IN_PROGRESS' end;
   update public.be_fc_tasks_v1 set status=result,notes=n,reference=ref,submitted_at=case when result='SUBMITTED' then now() else null end,updated_at=now() where id=p_id;
 elsif p_action in ('APPROVE','RETURN') then
   if t.reviewer is distinct from auth.uid() or t.assignee=auth.uid() or t.status<>'SUBMITTED' then raise exception 'Independent assigned reviewer only'; end if;
   if private.be_fc_active_role_v1(auth.uid()) not in ('superadmin','super_admin','finance','finance_user','finance_admin','finance_manager','accountant','branch_finance','branch_accountant','finm','bil','ar') then raise exception 'Reviewer role no longer authorized'; end if;
   if p_id='FC-24' and not private.be_fc_admin_v1() then raise exception 'Designated MD reviewer required'; end if;
   if n='' then raise exception 'Review findings required'; end if;
   if p_action='APPROVE' and exists(select 1 from unnest(t.dependencies) d(id) left join public.be_fc_tasks_v1 q on q.id=d.id where q.status is distinct from 'APPROVED') then raise exception 'Prerequisite tasks are not all approved'; end if;
   if p_action='APPROVE' and p_id='FC-24' and (select count(*) from public.be_fc_tasks_v1 where id<>'FC-24' and status='APPROVED')<>23 then raise exception 'All 23 previous tasks must be approved'; end if;
   result:=case p_action when 'APPROVE' then 'APPROVED' else 'RETURNED' end;
   update public.be_fc_tasks_v1 set status=result,review_notes=n,approved_at=case when result='APPROVED' then now() else null end,updated_at=now() where id=p_id;
 else raise exception 'Unknown action'; end if;
 insert into public.be_fc_audit_v1(task_id,actor,action,old_status,new_status,details) values(p_id,auth.uid(),p_action,t.status,result,jsonb_build_object('notes',n,'reference',ref));
end $$;
revoke all on function public.be_fc_context_v1(),public.be_fc_people_v1(),public.be_fc_assign_v1(text,uuid,uuid),public.be_fc_attach_v1(text,text,text),public.be_fc_transition_v1(text,text,text,text) from public,anon,authenticated;
grant execute on function public.be_fc_context_v1(),public.be_fc_people_v1(),public.be_fc_assign_v1(text,uuid,uuid),public.be_fc_attach_v1(text,text,text),public.be_fc_transition_v1(text,text,text,text) to authenticated;
