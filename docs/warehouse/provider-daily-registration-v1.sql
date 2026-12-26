-- Warehouse provider daily registration. Training remains non-blocking.
create table private.be_wh_provider_daily_config_v1 (
 singleton boolean primary key default true check(singleton),
 starts_on date, activated_by uuid, activated_at timestamptz, activation_reason text,
 check ((starts_on is null and activated_at is null and activated_by is null) or
        (starts_on is not null and activated_at is not null and activated_by is not null))
);
insert into private.be_wh_provider_daily_config_v1(singleton) values(true);
create table private.be_wh_provider_daily_activation_audit_v1 (
 id bigint generated always as identity primary key, previous_start date, new_start date,
 actor uuid not null, reason text not null, recorded_at timestamptz not null default now()
);
alter table private.be_wh_provider_daily_activation_audit_v1 enable row level security;
revoke all on private.be_wh_provider_daily_activation_audit_v1 from public,anon,authenticated;
create table private.be_wh_provider_daily_batches_v1 (
 id uuid primary key default gen_random_uuid(), branch text not null,
 registered_by uuid not null, registered_at timestamptz not null default clock_timestamp(),
 source_name text not null, evidence_path text, evidence_uploaded_at timestamptz, evidence_uploaded_by uuid
);
create table private.be_wh_provider_daily_rows_v1 (
 parcel_detail_id uuid not null, delivery_way_id text not null, provider_code text not null,
 receipt_cycle timestamptz not null, batch_id uuid not null references private.be_wh_provider_daily_batches_v1(id),
 provider_reference text, note text, primary key(parcel_detail_id, provider_code, receipt_cycle)
);
create table private.be_wh_provider_daily_signoff_v1 (
 branch text not null, work_date date not null, completed_by uuid not null, completed_at timestamptz not null default now(),
 primary key(branch,work_date)
);
alter table private.be_wh_provider_daily_config_v1 enable row level security;
alter table private.be_wh_provider_daily_batches_v1 enable row level security;
alter table private.be_wh_provider_daily_rows_v1 enable row level security;
alter table private.be_wh_provider_daily_signoff_v1 enable row level security;
revoke all on private.be_wh_provider_daily_config_v1,private.be_wh_provider_daily_batches_v1,private.be_wh_provider_daily_rows_v1,private.be_wh_provider_daily_signoff_v1 from public,anon,authenticated;
create index on private.be_wh_provider_daily_batches_v1(branch,registered_at);
create index on private.be_wh_provider_daily_rows_v1(batch_id);

-- Only live registered accounts. No user-editable JWT claims for privilege checks.
create function private.be_wh_provider_daily_origin_v1(p_code text)
returns text language sql immutable set search_path=pg_catalog as $$
 select case
 when upper(btrim(p_code)) ~ '^(ISN|YGN-INS)(-|$)' then 'ISN'
 when upper(btrim(p_code)) ~ '^YGN(-|$)' then 'YGN'
 when upper(btrim(p_code)) ~ '^MDY(-|$)' then 'MDY'
 when upper(btrim(p_code)) ~ '^NPT(-|$)' then 'NPT'
 else null end
$$;
revoke all on function private.be_wh_provider_daily_origin_v1(text) from public,anon,authenticated;
create function private.be_wh_provider_daily_actor_v1()
returns table(role_code text,branch_code text) language sql stable security definer set search_path=pg_catalog,public as $$
 select lower(replace(btrim(r.role),'-','_')),private.be_wh_provider_daily_origin_v1(r.branch_code)
 from public.be_user_account_registry r
 where auth.uid() is not null and r.auth_user_id=auth.uid()
 and coalesce(r.active,false) and coalesce(r.is_active,true)
 and lower(coalesce(r.status,'active'))='active'
 order by r.updated_at desc nulls last limit 1
$$;
create function private.be_wh_provider_daily_branch_v1(p_branch text,p_write boolean)
returns text language plpgsql stable security definer set search_path=pg_catalog,public,private as $$
declare a record; b text:=upper(btrim(coalesce(p_branch,'')));
begin
 select * into a from private.be_wh_provider_daily_actor_v1();
 if not found then raise exception 'WAREHOUSE_DAILY_AUTH_REQUIRED' using errcode='42501'; end if;
 if b='' then
  b:=a.branch_code;
  if b is null and a.role_code in ('superadmin','super_admin') then b:='YGN'; end if;
 else b:=private.be_wh_provider_daily_origin_v1(b); end if;
 if b is null or b not in ('YGN','MDY','NPT','ISN') then raise exception 'CHOOSE_VALID_WAREHOUSE_BRANCH' using errcode='22023'; end if;
 if a.role_code in ('superadmin','super_admin') then return b; end if;
 if a.branch_code is distinct from b then raise exception 'WAREHOUSE_BRANCH_SCOPE_DENIED' using errcode='42501'; end if;
 if a.role_code in ('supervisor','warehouse_supervisor','warehouse_lead','branch_manager','branch_office_manager') then return b; end if;
 if not p_write and a.role_code in ('warehouse','warehouse_staff','operation_manager','operations_manager','operation_supervisor','dispatch','dispatcher','operations','admin') then return b; end if;
 raise exception 'WAREHOUSE_SUPERVISOR_REQUIRED' using errcode='42501';
end $$;

-- Authoritative receipt and booked/confirmed provider. No delivery, accounting, tariff or custody mutation.
-- A return starts a new registration cycle; completed/cancelled/in-flight/held parcels do not enter the queue.
create function private.be_wh_provider_daily_queue_v1(p_branch text)
returns table(parcel_detail_id uuid,way_id text,provider_code text,receipt_cycle timestamptz,registered boolean)
language sql stable security definer set search_path=pg_catalog,public,private as $$
 with candidates as (
 select distinct on (upper(btrim(d.delivery_way_id))) d.id,upper(btrim(d.delivery_way_id)) way,
 private.be_transfer_provider_for_parcel_v1(d.id,d.financial_quote,d.delivery_route_mode) provider,
 greatest(coalesce(r.scanned_at,r.warehouse_entered_at,r.created_at,'epoch'::timestamptz),coalesce(d.return_scanned_at,'epoch'::timestamptz)) cycle
 from public.be_warehouse_receipts_v36 r
 join public.be_data_entry_parcel_details d on d.pickup_id=r.pickup_id and d.parcel_sequence=r.parcel_sequence and d.delivery_way_id=r.delivery_way_id
 where private.be_wh_provider_daily_origin_v1(r.warehouse_code)=p_branch
 and r.warehouse_status in ('RECEIVED','WAREHOUSE_READY')
 and nullif(btrim(coalesce(r.discrepancy_code,'')),'') is null
 and nullif(btrim(d.delivery_way_id),'') is not null
 and upper(coalesce(d.parcel_status,'')) not in ('DELIVERED','RTO','CANCELLED','CANCELED','RETURN_TO_SENDER','COMPLETED','CLOSED','SETTLED','OUT_FOR_DELIVERY','RIDER_ACCEPTED','DELIVERY_ACCEPTED','ARRIVED_AT_CUSTOMER')
 and upper(coalesce(d.way_management_status,'')) not in ('DELIVERED','RTO','CANCELLED','CANCELED','RETURN_TO_SENDER','COMPLETED','CLOSED','SETTLED','OUT_FOR_DELIVERY','SCHEDULED_HOLD')
 and upper(coalesce(d.warehouse_status,'')) not in ('DELIVERED','RTO','CANCELLED','CANCELED','RETURN_TO_SENDER','COMPLETED','CLOSED','SETTLED')
 and (d.dispatch_scanned_at is null or d.return_scanned_at >= d.dispatch_scanned_at)
 and not exists(select 1 from public.be_provider_transfer_custody_v1 c
  where c.delivery_way_id=d.delivery_way_id and c.physically_handed_over_at is not null
  and (d.return_scanned_at is null or d.return_scanned_at <= c.physically_handed_over_at))
 and not exists(select 1 from public.be_wayplan_membership_v40 m join public.be_wayplan_dispatches w on w.wayplan_id=m.wayplan_id
  where m.delivery_way_id=d.delivery_way_id and m.membership_status in ('PLANNED','READY_FOR_DISPATCH','DISPATCHED','ON_HOLD')
  and upper(coalesce(w.wayplan_status,'')) not in ('CANCELLED','CANCELED','COMPLETED','CLOSED'))
 order by upper(btrim(d.delivery_way_id)),d.updated_at desc nulls last,d.id
 )
 select c.id,c.way,c.provider,c.cycle,exists(select 1 from private.be_wh_provider_daily_rows_v1 x where x.parcel_detail_id=c.id and x.provider_code=c.provider and x.receipt_cycle=c.cycle)
 from candidates c join public.be_data_entry_service_providers p on p.provider_code=c.provider
 where p.is_active and p.provider_type in ('OUTSOURCE','TERMINAL','BRANCH')
$$;

create function public.be_wh_provider_daily_status_v1(p_branch text default null)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public,private as $$
declare b text:=private.be_wh_provider_daily_branch_v1(p_branch,false); a record; cfg date; today date:=(now() at time zone 'Asia/Yangon')::date; q jsonb; missing integer; signed boolean; reminders jsonb;
begin
 select * into a from private.be_wh_provider_daily_actor_v1();
 select starts_on into cfg from private.be_wh_provider_daily_config_v1;
 select coalesce(jsonb_agg(jsonb_build_object('way_id',x.way_id,'provider_code',x.provider_code) order by x.way_id) filter(where not x.registered),'[]'::jsonb),count(*) filter(where not x.registered) into q,missing
 from private.be_wh_provider_daily_queue_v1(b) x;
 select exists(select 1 from private.be_wh_provider_daily_signoff_v1 s where s.branch=b and s.work_date=today) into signed;
 select coalesce(jsonb_agg(to_jsonb(z) order by z.registered_at),'[]'::jsonb) into reminders from (
  select h.id,h.registered_at,h.registered_at+interval '24 hours' due_at,h.source_name,
  (select count(*) from private.be_wh_provider_daily_rows_v1 x where x.batch_id=h.id) parcel_count
  from private.be_wh_provider_daily_batches_v1 h where h.branch=b and h.evidence_path is null
  and h.registered_at+interval '24 hours'<=now() order by h.registered_at limit 200
 ) z;
 return jsonb_build_object('ok',true,'branch',b,'today',today,'starts_on',cfg,'active',coalesce(today>=cfg,false),
 'can_activate',a.role_code in ('superadmin','super_admin'),
 'can_register',a.role_code in ('superadmin','super_admin','supervisor','warehouse_supervisor','warehouse_lead','branch_manager','branch_office_manager'),
 'pending_count',missing,'signed_off',signed,'wayplan_blocked',coalesce(today>=cfg,false) and (missing>0 or not signed),
 'pending',q,'evidence_due',reminders);
end $$;

create function public.be_wh_provider_daily_register_v1(p_branch text,p_rows jsonb,p_source_name text)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,private as $$
declare b text:=private.be_wh_provider_daily_branch_v1(p_branch,true); row_data jsonb; q record;
 bid uuid:=gen_random_uuid(); i integer:=0; n integer:=0; added integer:=0; w text; p text; seen text[]:='{}'; v_queue jsonb;
begin
 if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) not between 1 and 500 then raise exception 'UPLOAD_1_TO_500_ROWS' using errcode='22023'; end if;
 if length(coalesce(p_source_name,'')) not between 1 and 200 then raise exception 'INVALID_SOURCE_NAME' using errcode='22023'; end if;
 perform pg_advisory_xact_lock(hashtextextended('wh-provider-daily:'||b,0));
 -- Snapshot once; never query the full queue per row.
 select coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) into v_queue from private.be_wh_provider_daily_queue_v1(b) x;
 insert into private.be_wh_provider_daily_batches_v1(id,branch,registered_by,source_name) values(bid,b,auth.uid(),p_source_name);
 for row_data in select value from jsonb_array_elements(p_rows) loop
  i:=i+1; w:=upper(btrim(coalesce(row_data->>'way_id',''))); p:=upper(btrim(coalesce(row_data->>'provider_code','')));
  if length(w) not between 1 and 100 or length(p) not between 1 and 100 or w=any(seen)
    or length(coalesce(row_data->>'provider_reference',''))>200 or length(coalesce(row_data->>'note',''))>500
  then raise exception 'Row %: invalid/duplicate Way ID or fields',i+1 using errcode='22023'; end if;
  seen:=array_append(seen,w);
  select * into q from jsonb_to_recordset(v_queue) as x(parcel_detail_id uuid,way_id text,provider_code text,receipt_cycle timestamptz,registered boolean)
    where x.way_id=w and x.provider_code=p;
  if not found then raise exception 'Row %: Way ID/provider does not match the current received provider queue (%)',i+1,w using errcode='22023'; end if;
  -- Registration confirms only the existing effective provider; never overwrites different pricing/routing.
  insert into private.be_wh_provider_daily_rows_v1(parcel_detail_id,delivery_way_id,provider_code,receipt_cycle,batch_id,provider_reference,note)
   values(q.parcel_detail_id,w,p,q.receipt_cycle,bid,nullif(btrim(row_data->>'provider_reference'),''),nullif(btrim(row_data->>'note'),''))
   on conflict do nothing;
  get diagnostics n=row_count;
  if n=1 then
    insert into private.be_warehouse_provider_assignment_confirmation_v1(parcel_detail_id,delivery_way_id,provider_code,confirmation_basis,confirmed_at)
     values(q.parcel_detail_id,w,p,'WAREHOUSE_DAILY_BULK_REGISTERED',now()) on conflict(parcel_detail_id) do nothing;
  end if;
  added:=added+n;
 end loop;
 if added=0 then delete from private.be_wh_provider_daily_batches_v1 where id=bid; end if;
 return jsonb_build_object('ok',true,'registered',added,'already_registered',i-added,'batch_id',case when added>0 then bid end);
end $$;

create function public.be_wh_provider_daily_complete_v1(p_branch text)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,private as $$
declare b text:=private.be_wh_provider_daily_branch_v1(p_branch,true); today date:=(now() at time zone 'Asia/Yangon')::date;
begin
 perform pg_advisory_xact_lock(hashtextextended('wh-provider-daily:'||b,0));
 if exists(select 1 from private.be_wh_provider_daily_queue_v1(b) q where not q.registered) then
  raise exception 'WAREHOUSE_PROVIDER_ASSIGNMENTS_REMAIN' using errcode='23514';
 end if;
 insert into private.be_wh_provider_daily_signoff_v1(branch,work_date,completed_by) values(b,today,auth.uid()) on conflict(branch,work_date) do nothing;
 return jsonb_build_object('ok',true,'work_date',today);
end $$;

create function public.be_wh_provider_daily_activate_v1(p_start_date date,p_reason text)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,private as $$
declare r text; old_start date; today date:=(now() at time zone 'Asia/Yangon')::date;
begin
 select role_code into r from private.be_wh_provider_daily_actor_v1();
 if r is null or r not in ('superadmin','super_admin') then raise exception 'SUPER_ADMIN_REQUIRED' using errcode='42501'; end if;
 if (p_start_date is not null and p_start_date<today) or length(btrim(coalesce(p_reason,''))) not between 8 and 500 then raise exception 'TODAY_OR_FUTURE_START_AND_REASON_REQUIRED' using errcode='22023'; end if;
 select starts_on into old_start from private.be_wh_provider_daily_config_v1 where singleton for update;
 update private.be_wh_provider_daily_config_v1 set starts_on=p_start_date,
 activated_by=case when p_start_date is not null then auth.uid() end,
 activated_at=case when p_start_date is not null then now() end,activation_reason=btrim(p_reason) where singleton;
 insert into private.be_wh_provider_daily_activation_audit_v1(previous_start,new_start,actor,reason)
 values(old_start,p_start_date,auth.uid(),btrim(p_reason));
 return jsonb_build_object('ok',true,'starts_on',p_start_date);
end $$;

-- No gate on existing operations, only creation of new Wayplan headers.
create function private.be_wh_provider_daily_gate_v1()
returns trigger language plpgsql security definer set search_path=pg_catalog,public,private as $$
declare cfg date; b text; rec jsonb:=to_jsonb(new); a record; today date:=(now() at time zone 'Asia/Yangon')::date;
begin
 select starts_on into cfg from private.be_wh_provider_daily_config_v1;
 if cfg is null or today<cfg then return new; end if;
 -- After the insert, an existing-row upsert does not fire this trigger; actual new records do.
 b:=private.be_wh_provider_daily_origin_v1(coalesce(nullif(rec->>'branch_code',''),nullif(rec->'metadata'->>'origin_branch_code','')));
 if b is null and coalesce(nullif(rec->>'branch_code',''),nullif(rec->'metadata'->>'origin_branch_code','')) is null then select * into a from private.be_wh_provider_daily_actor_v1(); b:=a.branch_code; end if;
 if b is null or b not in ('YGN','MDY','NPT','ISN') then raise exception 'WAREHOUSE_PROVIDER_DAILY_BRANCH_REQUIRED' using errcode='23514'; end if;
 -- serialize registration/completion with creation and recheck current newly arrived parcels.
 perform pg_advisory_xact_lock(hashtextextended('wh-provider-daily:'||b,0));
 if not exists(select 1 from private.be_wh_provider_daily_signoff_v1 s where s.branch=b and s.work_date=today)
  or exists(select 1 from private.be_wh_provider_daily_queue_v1(b) q where not q.registered)
 then raise exception 'WAYPLAN_BLOCKED: Warehouse supervisor must complete daily provider assignment in Pending Parcels / နေ့စဉ် ပြင်ပဝန်ဆောင်မှု ပစ္စည်းတာဝန်ပေးခြင်း ပြီးစီးရန်လိုသည်' using errcode='23514'; end if;
 return new;
end $$;
do $$ declare t text; begin
 foreach t in array array['be_wayplan_dispatches','be_wayplans','be_delivery_wayplans','be_wayplan_routes','be_v32_wayplans','be_supervisor_wayplans','be_dedicated_wayplans','wayplans'] loop
  if exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname=t and c.relkind in ('r','p')) then
   execute format('create trigger wh_provider_daily_gate_v1 after insert on public.%I for each row execute function private.be_wh_provider_daily_gate_v1()',t);
  end if;
 end loop;
end $$;

-- Private evidence bucket: no prompt before 24 hours; scoped upload to a registered batch.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('be-wh-provider-daily-evidence-v1','be-wh-provider-daily-evidence-v1',false,10485760,array['application/pdf','image/jpeg','image/png','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']) on conflict(id) do nothing;
create function public.be_wh_provider_evidence_access_v1(p_name text,p_write boolean)
returns boolean language plpgsql stable security definer set search_path=pg_catalog,public,private as $$
declare h record; b text;
begin
 if auth.uid() is null or p_name !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(pdf|png|jpg|xlsx)$' then return false; end if;
 select * into h from private.be_wh_provider_daily_batches_v1 where id::text=split_part(p_name,'/',1);
 if not found then return false; end if;
 begin b:=private.be_wh_provider_daily_branch_v1(h.branch,p_write); exception when insufficient_privilege then return false; end;
 return b=h.branch and (not p_write or (h.evidence_path is null and h.registered_at+interval '24 hours'<=now()));
end $$;

create policy wh_provider_daily_insert_v1 on storage.objects for insert to authenticated
with check(bucket_id='be-wh-provider-daily-evidence-v1' and public.be_wh_provider_evidence_access_v1(name,true));
create policy wh_provider_daily_read_v1 on storage.objects for select to authenticated
using(bucket_id='be-wh-provider-daily-evidence-v1' and public.be_wh_provider_evidence_access_v1(name,false));
create policy wh_provider_daily_scope_insert_v1 on storage.objects as restrictive for insert to public
with check(bucket_id<>'be-wh-provider-daily-evidence-v1' or public.be_wh_provider_evidence_access_v1(name,true));
create policy wh_provider_daily_scope_read_v1 on storage.objects as restrictive for select to public
using(bucket_id<>'be-wh-provider-daily-evidence-v1' or public.be_wh_provider_evidence_access_v1(name,false));
create policy wh_provider_daily_no_update_v1 on storage.objects as restrictive for update to public
using(bucket_id<>'be-wh-provider-daily-evidence-v1') with check(bucket_id<>'be-wh-provider-daily-evidence-v1');
create policy wh_provider_daily_no_delete_v1 on storage.objects as restrictive for delete to public
using(bucket_id<>'be-wh-provider-daily-evidence-v1');

create function public.be_wh_provider_daily_attach_v1(p_batch_id uuid,p_path text)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,private as $$
declare h record;
begin
 select * into h from private.be_wh_provider_daily_batches_v1 where id=p_batch_id for update;
 if not found or split_part(p_path,'/',1) is distinct from p_batch_id::text
 or not public.be_wh_provider_evidence_access_v1(p_path,true) then raise exception 'EVIDENCE_UPLOAD_NOT_AVAILABLE' using errcode='42501'; end if;
 if not exists(select 1 from storage.objects o where o.bucket_id='be-wh-provider-daily-evidence-v1' and o.name=p_path and o.owner_id=auth.uid()::text) then
  raise exception 'UPLOADED_EVIDENCE_NOT_FOUND' using errcode='22023'; end if;
 update private.be_wh_provider_daily_batches_v1 set evidence_path=p_path,evidence_uploaded_at=now(),evidence_uploaded_by=auth.uid() where id=p_batch_id;
 return jsonb_build_object('ok',true);
end $$;

revoke all on function private.be_wh_provider_daily_actor_v1(),private.be_wh_provider_daily_branch_v1(text,boolean),private.be_wh_provider_daily_queue_v1(text),private.be_wh_provider_daily_gate_v1() from public,anon,authenticated;
revoke all on function public.be_wh_provider_daily_status_v1(text),public.be_wh_provider_daily_register_v1(text,jsonb,text),public.be_wh_provider_daily_complete_v1(text),public.be_wh_provider_daily_activate_v1(date,text),public.be_wh_provider_evidence_access_v1(text,boolean),public.be_wh_provider_daily_attach_v1(uuid,text) from public,anon,authenticated;
grant execute on function public.be_wh_provider_daily_status_v1(text),public.be_wh_provider_daily_register_v1(text,jsonb,text),public.be_wh_provider_daily_complete_v1(text),public.be_wh_provider_daily_activate_v1(date,text),public.be_wh_provider_evidence_access_v1(text,boolean),public.be_wh_provider_daily_attach_v1(uuid,text) to authenticated;
-- Restrictive storage policies call the predicate for the protected bucket only, including anonymous requests; it always rejects a missing uid.
grant execute on function public.be_wh_provider_evidence_access_v1(text,boolean) to anon;
