-- Documentary management audit queries only. No changes to ledgers, COD, payouts, ways or existing close tasks.
create table public.be_maq_queries_v1 (
 id text primary key check (id ~ '^Q(0[1-9]|1[0-7])$'),
 title_mm text not null, period_label text not null, priority text not null check(priority in ('HIGH','MEDIUM')),
 source_ref text not null, finding_mm text not null, question_mm text not null, required_evidence_mm text not null,
 responder_id uuid not null references auth.users(id), reviewer_id uuid not null references auth.users(id),
 responder_label text not null, reviewer_label text not null, due_date date not null,
 status text not null default 'OPEN' check(status in ('OPEN','IN_PROGRESS','SUBMITTED','NEEDS_CLARIFICATION','RESOLVED')),
 explanation text not null default '', evidence_ref text not null default '',
 outcome text check(outcome in ('EXPLAINED','CORRECTION_PROPOSED','UNRESOLVED')),
 proposed_amount_mmk numeric(20,2), correction_note text not null default '', review_note text not null default '',
 submitted_at timestamptz, approved_at timestamptz, updated_at timestamptz not null default now(),
 check(responder_id<>reviewer_id), check(proposed_amount_mmk is null or abs(proposed_amount_mmk)<=999999999999999999)
);
create table public.be_maq_evidence_v1 (
 id uuid primary key default gen_random_uuid(), query_id text not null references public.be_maq_queries_v1(id),
 object_path text not null unique, file_name text not null, uploaded_by uuid not null, created_at timestamptz not null default now()
);
create table public.be_maq_events_v1 (
 id bigint generated always as identity primary key, query_id text not null references public.be_maq_queries_v1(id),
 actor_id uuid, action text not null, old_status text not null, new_status text not null,
 details jsonb not null default '{}', created_at timestamptz not null default now()
);
create index be_maq_queries_responder_idx on public.be_maq_queries_v1(responder_id);
create index be_maq_queries_reviewer_idx on public.be_maq_queries_v1(reviewer_id);
create index be_maq_evidence_query_idx on public.be_maq_evidence_v1(query_id,created_at);
create index be_maq_events_query_idx on public.be_maq_events_v1(query_id,created_at);
create function private.be_maq_role_v1(p_uid uuid) returns text language sql stable security definer set search_path='' as $$
 select case when p_uid is null then '' else private.be_fc_active_role_v1(p_uid) end
$$;
create function private.be_maq_finance_v1(p_uid uuid) returns boolean language sql stable security definer set search_path='' as $$
 select private.be_maq_role_v1(p_uid) in ('finance','finance_user','finance_admin','finance_manager','accountant','branch_finance','branch_accountant','finm','bil','ar')
$$;
create function private.be_maq_management_v1(p_uid uuid) returns boolean language sql stable security definer set search_path='' as $$
 select private.be_maq_role_v1(p_uid) in ('superadmin','super_admin')
$$;
create function private.be_maq_label_v1(p_uid uuid) returns text language sql stable security definer set search_path='' as $$
 select coalesce((select coalesce(nullif(r.display_name,''),nullif(r.full_name,''),r.email) from public.be_user_account_registry r
 where r.auth_user_id=p_uid and coalesce(r.active,r.is_active,true) and lower(coalesce(r.status,'active')) in ('active','enabled')
 order by r.updated_at desc nulls last limit 1),p_uid::text)
$$;
create function private.be_maq_read_v1(p_id text) returns boolean language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and exists(select 1 from public.be_maq_queries_v1 q where q.id=p_id and
 (private.be_maq_management_v1(auth.uid()) or (q.responder_id=auth.uid() and private.be_maq_finance_v1(auth.uid()))))
$$;
create function private.be_maq_upload_v1(p_id text) returns boolean language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and private.be_maq_finance_v1(auth.uid()) and exists(
 select 1 from public.be_maq_queries_v1 q where q.id=p_id and q.responder_id=auth.uid() and q.status in ('OPEN','IN_PROGRESS','NEEDS_CLARIFICATION'))
$$;
revoke all on function private.be_maq_role_v1(uuid),private.be_maq_finance_v1(uuid),private.be_maq_management_v1(uuid),
 private.be_maq_label_v1(uuid),private.be_maq_read_v1(text),private.be_maq_upload_v1(text) from public,anon,authenticated;
grant execute on function private.be_maq_read_v1(text),private.be_maq_upload_v1(text) to authenticated;
alter table public.be_maq_queries_v1 enable row level security;
alter table public.be_maq_evidence_v1 enable row level security;
alter table public.be_maq_events_v1 enable row level security;
revoke all on public.be_maq_queries_v1,public.be_maq_evidence_v1,public.be_maq_events_v1 from public,anon,authenticated;
grant select on public.be_maq_queries_v1,public.be_maq_evidence_v1,public.be_maq_events_v1 to authenticated;
create policy maq_query_read on public.be_maq_queries_v1 for select to authenticated using(private.be_maq_read_v1(id));
create policy maq_evidence_read on public.be_maq_evidence_v1 for select to authenticated using(private.be_maq_read_v1(query_id));
create policy maq_event_read on public.be_maq_events_v1 for select to authenticated using(private.be_maq_read_v1(query_id));
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 values('be-management-audit-evidence-v1','be-management-audit-evidence-v1',false,20971520,
 array['application/pdf','image/jpeg','image/png','image/webp','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
 'application/vnd.openxmlformats-officedocument.wordprocessingml.document','text/csv','text/plain','application/vnd.ms-excel','application/octet-stream']);
create policy maq_storage_read on storage.objects for select to authenticated using(
 bucket_id='be-management-audit-evidence-v1' and private.be_maq_read_v1((storage.foldername(name))[1]));
create policy maq_storage_insert on storage.objects for insert to authenticated with check(
 bucket_id='be-management-audit-evidence-v1' and (storage.foldername(name))[2]=auth.uid()::text
 and array_length(storage.foldername(name),1)=2 and private.be_maq_upload_v1((storage.foldername(name))[1]));
-- Both new permissive policies are scoped to this newly created bucket.
-- Existing storage policies were inspected: every existing permissive policy is
-- already scoped to a named pre-existing bucket. No shared restrictive policies
-- or existing bucket policies are created/changed by this migration.
create function public.be_maq_context_v1() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not(private.be_maq_finance_v1(auth.uid()) or private.be_maq_management_v1(auth.uid())) then raise exception 'AUDIT_ACCESS_DENIED' using errcode='42501'; end if;
 return jsonb_build_object('uid',auth.uid(),'management',private.be_maq_management_v1(auth.uid()),'label',private.be_maq_label_v1(auth.uid()));
end $$;
create function public.be_maq_people_v1() returns table(uid uuid,label text,role text,email text) language plpgsql stable security definer set search_path='' as $$
begin
 if not private.be_maq_management_v1(auth.uid()) then raise exception 'AUDIT_ACCESS_DENIED' using errcode='42501'; end if;
 return query select distinct on(r.auth_user_id) r.auth_user_id,private.be_maq_label_v1(r.auth_user_id),
 private.be_maq_role_v1(r.auth_user_id),r.email from public.be_user_account_registry r
 where r.auth_user_id is not null and (private.be_maq_finance_v1(r.auth_user_id) or private.be_maq_management_v1(r.auth_user_id))
 order by r.auth_user_id,r.updated_at desc nulls last;
end $$;
create function public.be_maq_assign_v1(p_id text,p_responder uuid,p_reviewer uuid) returns void language plpgsql security definer set search_path='' as $$
declare q public.be_maq_queries_v1%rowtype;
begin
 if not private.be_maq_management_v1(auth.uid()) then raise exception 'AUDIT_ACCESS_DENIED' using errcode='42501'; end if;
 if p_responder is null or p_reviewer is null or p_responder=p_reviewer or not private.be_maq_finance_v1(p_responder) or not private.be_maq_management_v1(p_reviewer) then raise exception 'Active Finance responder and distinct management reviewer required'; end if;
 select * into q from public.be_maq_queries_v1 where id=p_id for update;
 if not found or q.status not in ('OPEN','IN_PROGRESS','NEEDS_CLARIFICATION') then raise exception 'Query unavailable for reassignment'; end if;
 update public.be_maq_queries_v1 set responder_id=p_responder,reviewer_id=p_reviewer,responder_label=private.be_maq_label_v1(p_responder),reviewer_label=private.be_maq_label_v1(p_reviewer),updated_at=now() where id=p_id;
 insert into public.be_maq_events_v1(query_id,actor_id,action,old_status,new_status,details)
 values(p_id,auth.uid(),'ASSIGN',q.status,q.status,jsonb_build_object('old_responder',q.responder_id,'old_reviewer',q.reviewer_id,'responder',p_responder,'reviewer',p_reviewer));
end $$;
create function public.be_maq_attach_v1(p_id text,p_path text,p_name text) returns void language plpgsql security definer set search_path='' as $$
declare q public.be_maq_queries_v1%rowtype;
begin
 select * into q from public.be_maq_queries_v1 where id=p_id for update;
 if not found or not private.be_maq_upload_v1(p_id) then raise exception 'UPLOAD_NOT_ALLOWED' using errcode='42501'; end if;
 if p_path is null or p_name is null or length(trim(p_name)) not between 1 and 255
 or split_part(p_path,'/',1)<>p_id or split_part(p_path,'/',2)<>auth.uid()::text or cardinality(string_to_array(p_path,'/'))<>3
 or not exists(select 1 from storage.objects o where o.bucket_id='be-management-audit-evidence-v1' and o.name=p_path) then raise exception 'Missing or invalid stored file'; end if;
 if exists(select 1 from public.be_maq_evidence_v1 where object_path=p_path and query_id=p_id and uploaded_by=auth.uid()) then return; end if;
 insert into public.be_maq_evidence_v1(query_id,object_path,file_name,uploaded_by) values(p_id,p_path,p_name,auth.uid());
 insert into public.be_maq_events_v1(query_id,actor_id,action,old_status,new_status,details) values(p_id,auth.uid(),'ATTACH',q.status,q.status,jsonb_build_object('file',p_name,'path',p_path));
end $$;
create function public.be_maq_transition_v1(p_id text,p_action text,p_explanation text default null,p_reference text default null,
 p_outcome text default null,p_amount numeric default null,p_correction_note text default null,p_review_note text default null)
 returns void language plpgsql security definer set search_path='' as $$
declare q public.be_maq_queries_v1%rowtype; next_status text; e text:=trim(coalesce(p_explanation,'')); ref text:=trim(coalesce(p_reference,'')); c text:=trim(coalesce(p_correction_note,'')); r text:=trim(coalesce(p_review_note,''));
begin
 if auth.uid() is null then raise exception 'AUDIT_ACCESS_DENIED' using errcode='42501'; end if;
 select * into q from public.be_maq_queries_v1 where id=p_id for update;
 if not found then raise exception 'Query not found'; end if;
 if length(e)>12000 or length(ref)>4000 or length(c)>4000 or length(r)>12000 or (p_amount is not null and (p_amount::text in ('NaN','Infinity','-Infinity') or abs(p_amount)>999999999999999999)) then raise exception 'Invalid or oversized response'; end if;
 if p_action in ('SAVE','SUBMIT') then
  if not private.be_maq_upload_v1(p_id) then raise exception 'Assigned finance responder only' using errcode='42501'; end if;
  if p_outcome is not null and p_outcome not in ('EXPLAINED','CORRECTION_PROPOSED','UNRESOLVED') then raise exception 'Invalid outcome'; end if;
  if p_action='SUBMIT' and (e='' or ref='' or p_outcome is null or not exists(select 1 from public.be_maq_evidence_v1 ev where ev.query_id=p_id)) then raise exception 'Explanation, outcome, source reference and supporting document required'; end if;
  if p_action='SUBMIT' and p_outcome='CORRECTION_PROPOSED' and c='' then raise exception 'Describe proposed correction; it will not be posted'; end if;
  if p_amount is not null and p_outcome is distinct from 'CORRECTION_PROPOSED' then raise exception 'Amount permitted only for a proposed correction'; end if;
  next_status:=case when p_action='SUBMIT' then 'SUBMITTED' else 'IN_PROGRESS' end;
  update public.be_maq_queries_v1 set status=next_status,explanation=e,evidence_ref=ref,outcome=p_outcome,proposed_amount_mmk=p_amount,correction_note=c,
   submitted_at=case when next_status='SUBMITTED' then now() else null end,updated_at=now() where id=p_id;
 elsif p_action in ('APPROVE','RETURN') then
  if q.reviewer_id is distinct from auth.uid() or q.responder_id=auth.uid() or not private.be_maq_management_v1(auth.uid()) or q.status<>'SUBMITTED' then raise exception 'Assigned independent management reviewer only' using errcode='42501'; end if;
  if r='' then raise exception 'Management review comment required'; end if;
  if p_action='APPROVE' and (q.outcome is null or q.outcome='UNRESOLVED' or q.explanation='' or q.evidence_ref='' or not exists(select 1 from public.be_maq_evidence_v1 ev where ev.query_id=p_id)) then raise exception 'Unresolved or unsupported explanation cannot be approved'; end if;
  next_status:=case when p_action='APPROVE' then 'RESOLVED' else 'NEEDS_CLARIFICATION' end;
  update public.be_maq_queries_v1 set status=next_status,review_note=r,approved_at=case when next_status='RESOLVED' then now() else null end,updated_at=now() where id=p_id;
 else raise exception 'Unknown action'; end if;
 insert into public.be_maq_events_v1(query_id,actor_id,action,old_status,new_status,details)
 values(p_id,auth.uid(),p_action,q.status,next_status,
 jsonb_build_object('previous_response',jsonb_build_object('explanation',q.explanation,'reference',q.evidence_ref,'outcome',q.outcome,'amount',q.proposed_amount_mmk,'correction',q.correction_note,'review',q.review_note),
 'response',case when p_action in ('SAVE','SUBMIT') then jsonb_build_object('explanation',e,'reference',ref,'outcome',p_outcome,'amount',p_amount,'correction',c) else jsonb_build_object('review',r) end));
end $$;
revoke all on function public.be_maq_context_v1(),public.be_maq_people_v1(),public.be_maq_assign_v1(text,uuid,uuid),public.be_maq_attach_v1(text,text,text),public.be_maq_transition_v1(text,text,text,text,text,numeric,text,text) from public,anon,authenticated;
grant execute on function public.be_maq_context_v1(),public.be_maq_people_v1(),public.be_maq_assign_v1(text,uuid,uuid),public.be_maq_attach_v1(text,text,text),public.be_maq_transition_v1(text,text,text,text,text,numeric,text,text) to authenticated;
