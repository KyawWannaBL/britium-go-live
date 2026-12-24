-- Prospective Way ID staging prototype. DO NOT apply to production.
-- Requires capture-path and UI integration, full schema-parity UAT and an approved
-- cutover. Config is deliberately disabled; no existing application rows are migrated.
create schema if not exists private;
create table private.be_wayid_grouping_config_v1 (
 singleton boolean primary key default true check(singleton),
 enabled boolean not null default false,
 cutover_at timestamptz,
 check(not enabled or cutover_at is not null)
);
insert into private.be_wayid_grouping_config_v1(singleton) values(true);
create table private.be_wayid_grouping_queue_v1 (
 id uuid primary key default gen_random_uuid(),
 pickup_id text not null,
 parcel_sequence integer not null check(parcel_sequence>0),
 pickup_date date not null,
 merchant_code text not null check(merchant_code ~ '^[A-Z0-9]+$' and merchant_code not in ('BBB','BLK')),
 stage_order bigint generated always as identity unique,
 staged_by uuid not null,
 staged_at timestamptz not null default now(),
 revision integer not null default 1 check(revision>0),
 payload jsonb not null check(jsonb_typeof(payload)='object'),
 status text not null default 'STAGED' check(status in ('STAGED','RESERVED','COMMITTING','FINALIZED')),
 reserved_way_id text unique,
 reserved_by uuid,
 reserved_at timestamptz,
 grouping_choice text check(grouping_choice in ('YES','NO')),
 committed_by uuid,
 committed_at timestamptz,
 unique(pickup_id,parcel_sequence),
 check((status='STAGED')=(reserved_way_id is null)),
 check(reserved_way_id is null or reserved_way_id ~ '^D[0-9]{4}-[A-Z0-9]+-[0-9]{4}$'),
 check((status='FINALIZED')=(committed_at is not null))
);
create index be_wayid_grouping_queue_date_status_v1 on private.be_wayid_grouping_queue_v1(pickup_date,status,stage_order);
alter table private.be_wayid_grouping_config_v1 enable row level security;
alter table private.be_wayid_grouping_queue_v1 enable row level security;
revoke all on private.be_wayid_grouping_config_v1,private.be_wayid_grouping_queue_v1 from public,anon,authenticated;

-- Explicit permission and territory checks. Uses production's existing approved roles.
create function private.be_wayid_grouping_access_v1(p_pickup_id text,p_action text) returns void
language plpgsql stable security invoker set search_path='' as $$
begin
 if auth.uid() is null then raise exception 'Authentication required' using errcode='42501';end if;
 perform public.be_data_entry_require_access_v57(p_action,false);
 perform public.be_data_entry_manager_assert_pickup_v1(p_pickup_id,p_action);
 if not exists(select 1 from public.be_portal_pickup_requests p where p.pickup_id=p_pickup_id
   and public.be_employee_can_access_territory(null::uuid,p.branch_code,coalesce(p.pickup_township,p.delivery_township),p_action))
 then raise exception 'Pickup is outside your authorized territory' using errcode='42501';end if;
end $$;

create function private.be_wayid_grouping_managed_v1(p_pickup_id text) returns boolean
language sql stable security invoker set search_path='' as $$
 select exists(select 1 from private.be_wayid_grouping_config_v1 c
 join public.be_portal_pickup_requests p on p.pickup_id=p_pickup_id
 where c.singleton and c.enabled and p.created_at>=c.cutover_at);
$$;

-- Never adopt an old or previously allocated Way. TQR pickup proof alone is not an issued Way.
create function private.be_wayid_grouping_unused_v1(p_pickup_id text,p_parcel_sequence integer) returns boolean
language sql stable security invoker set search_path='' as $$
 select not exists(select 1 from public.be_delivery_way_id_registry r where r.pickup_id=p_pickup_id and r.parcel_sequence=p_parcel_sequence)
 and not exists(select 1 from public.be_data_entry_parcel_details d where d.pickup_id=p_pickup_id and d.parcel_sequence=p_parcel_sequence)
 and not exists(select 1 from public.be_delivery_way_id_aliases_v33 a where a.pickup_id=p_pickup_id and a.parcel_sequence=p_parcel_sequence)
 and not exists(select 1 from public.be_pickup_parcel_verifications v where v.pickup_id=p_pickup_id and v.parcel_sequence=p_parcel_sequence
   and nullif(btrim(coalesce(v.delivery_way_id,'')),'') is not null and upper(v.delivery_way_id) not like 'TQR-%')
 and not exists(select 1 from public.be_waybill_ledger w where w.pickup_id=p_pickup_id and w.parcel_sequence=p_parcel_sequence)
 and not exists(select 1 from public.be_warehouse_receipts_v36 w where w.pickup_id=p_pickup_id and w.parcel_sequence=p_parcel_sequence)
 and not exists(select 1 from private.be_removed_data_entry_registrations a where a.pickup_id=p_pickup_id and a.parcel_sequence=p_parcel_sequence);
$$;

-- Global allocator high water mark. All old reservations, current and retired
-- IDs stay taken. Append only; never reclaim or update an existing reservation.
create function private.be_wayid_grouping_highwater_v1(p_day text) returns integer
language sql stable security invoker set search_path='' as $$
 with history(way_id) as (
 select delivery_way_id from public.be_delivery_way_id_registry
 union all select canonical_way_id from public.be_delivery_way_id_aliases_v33
 union all select alias_way_id from public.be_delivery_way_id_aliases_v33
 union all select delivery_way_id from public.be_pickup_parcel_verifications
 union all select delivery_way_id from public.be_data_entry_register_rows
 union all select delivery_way_id from public.be_data_entry_parcel_details
 union all select delivery_way_id from public.be_portal_cargo_events
 union all select deliver_way_id from public.be_portal_cargo_events
 union all select delivery_way_id from public.be_waybill_ledger
 union all select way_id from public.parcels
 union all select tracking_code from public.parcels
 union all select way_id from public.shipments
 union all select tracking_no from public.shipments
 union all select delivery_way_id from private.be_removed_data_entry_registrations
 ) select coalesce(max(substring(upper(btrim(way_id)) from ('^'||p_day||'-[A-Z0-9]+-([0-9]{3,4})$'))::integer),0)
 from history where upper(btrim(way_id)) like p_day||'-%';
$$;

-- Authoritative candidate set excludes out-of-scope pickups without disclosing their data.
create function private.be_wayid_grouping_scope_v1(p_date date,p_status text)
returns setof private.be_wayid_grouping_queue_v1
language sql stable security invoker set search_path='' as $$
 select q.* from private.be_wayid_grouping_queue_v1 q
 join public.be_portal_pickup_requests p on p.pickup_id=q.pickup_id
 where q.pickup_date=p_date and q.status=p_status
 and private.be_wayid_grouping_managed_v1(q.pickup_id)
 and public.be_employee_can_access_territory(null::uuid,p.branch_code,coalesce(p.pickup_township,p.delivery_township),'update')
 order by q.stage_order;
$$;

-- Stage a registration without allocating a final Way ID or touching financial rows.
create function public.be_wayid_grouping_stage_v1(p_payload jsonb,p_expected_revision integer default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 p_id text:=upper(btrim(p_payload->>'pickup_id'));
 seq integer;
 v_date date;
 v_merchant text;
 v_stem text;
 v_count integer;
 q private.be_wayid_grouping_queue_v1%rowtype;
begin
 if jsonb_typeof(p_payload) is distinct from 'object' or octet_length(p_payload::text)>100000 or
    coalesce(p_payload->>'parcel_sequence','') !~ '^[1-9][0-9]{0,3}$' then raise exception 'Invalid registration payload';end if;
 seq:=(p_payload->>'parcel_sequence')::integer;
 perform private.be_wayid_grouping_access_v1(p_id,'create');
 if not private.be_wayid_grouping_managed_v1(p_id) then raise exception 'Grouping not enabled for this pickup';end if;
 select p.pickup_date,greatest(coalesce(p.expected_parcels,0),coalesce(p.expected_parcel_count,0),coalesce(p.verified_parcels,0),coalesce(p.parcel_count,0)) into v_date,v_count
 from public.be_portal_pickup_requests p where p.pickup_id=p_id;
 if v_date is null or seq>v_count then raise exception 'Pickup date/parcel count is invalid';end if;
 v_stem:=public.be_delivery_way_stem(p_id);
 if split_part(v_stem,'-',1) <> 'D'||to_char(v_date,'MMDD') then raise exception 'Pickup date does not match Way ID namespace';end if;
 v_merchant:=split_part(v_stem,'-',2);
 if v_merchant in ('BBB','BLK') then
    v_merchant:=public.be_resolve_bulk_merchant_name(p_payload->>'source_merchant_name');
 elsif upper(btrim(coalesce(p_payload->>'merchant_id',''))) is distinct from v_merchant then
    raise exception 'Merchant does not match pickup';
 end if;
 if v_merchant is null or v_merchant !~ '^[A-Z0-9]+$' or v_merchant in ('BBB','BLK') then raise exception 'Original merchant must resolve from master';end if;
 if coalesce(p_payload->>'source_way_id','') ~* '^D[0-9]{4}-' then raise exception 'Imported existing Way ID must use the protected legacy path';end if;
 if nullif(btrim(p_payload->>'recipient_name'),'') is null or nullif(btrim(p_payload->>'recipient_phone'),'') is null or nullif(btrim(p_payload->>'delivery_address'),'') is null or nullif(btrim(p_payload->>'township'),'') is null then raise exception 'Complete required registration fields';end if;
 perform pg_advisory_xact_lock(hashtextextended('WAY-GROUP-STAGING:'||v_date::text,0));
 perform pg_advisory_xact_lock(hashtextextended('WAYBILL:'||p_id,0));
 if not private.be_wayid_grouping_unused_v1(p_id,seq) then raise exception 'Way already allocated or operationally linked; no regrouping permitted';end if;
 select * into q from private.be_wayid_grouping_queue_v1 where pickup_id=p_id and parcel_sequence=seq for update;
 if found then
  if q.status<>'STAGED' then raise exception 'Registration has already been reserved';end if;
  if q.staged_by<>auth.uid() or q.revision is distinct from p_expected_revision then raise exception 'Draft changed or is owned by another encoder; reload' using errcode='40001';end if;
  update private.be_wayid_grouping_queue_v1 set payload=p_payload,merchant_code=v_merchant,revision=revision+1
   where id=q.id returning * into q;
 else
  if p_expected_revision is not null then raise exception 'Draft no longer exists';end if;
  insert into private.be_wayid_grouping_queue_v1(pickup_id,parcel_sequence,pickup_date,merchant_code,staged_by,payload)
   values(p_id,seq,v_date,v_merchant,auth.uid(),p_payload) returning * into q;
 end if;
 return jsonb_build_object('ok',true,'id',q.id,'revision',q.revision,'status',q.status,'pickup_id',p_id,'parcel_sequence',seq,'merchant_code',v_merchant);
end $$;

create function public.be_wayid_grouping_preview_v1(p_date date) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_token text; v_count integer; v_groups jsonb; v_reserved jsonb;
begin
 if auth.uid() is null then raise exception 'Authentication required' using errcode='42501';end if;
 perform public.be_data_entry_require_access_v57('update',false);
 select md5(coalesce(string_agg(id::text||':'||revision::text,',' order by stage_order),'')),count(*)::int into v_token,v_count
  from private.be_wayid_grouping_scope_v1(p_date,'STAGED');
 select coalesce(jsonb_agg(jsonb_build_object('merchant_code',merchant_code,'count',n) order by first_order),'[]'::jsonb) into v_groups
 from (select merchant_code,count(*) n,min(stage_order) first_order from private.be_wayid_grouping_scope_v1(p_date,'STAGED') group by merchant_code) g;
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'merchant_code',merchant_code,'way_id',reserved_way_id) order by stage_order),'[]'::jsonb) into v_reserved
 from private.be_wayid_grouping_scope_v1(p_date,'RESERVED');
 return jsonb_build_object('ok',true,'date',p_date,'token',v_token,'eligible_count',v_count,'groups',v_groups,'reserved',v_reserved);
end $$;

-- YES: first-seen merchant blocks, then original stage order within each block.
-- NO: original stage order. No existing full Way ID or daily serial is ever changed.
create function public.be_wayid_grouping_reserve_v1(p_date date,p_arrange boolean,p_expected_token text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_day text:='D'||to_char(p_date,'MMDD'); v_base integer; v_count integer; v_pickup text; v_row record; v_way text; v_result jsonb:='[]'::jsonb; v_preview jsonb;
begin
 if auth.uid() is null or p_date is null or p_arrange is null then raise exception 'Authenticated YES/NO choice and date required';end if;
 perform public.be_data_entry_require_access_v57('update',false);
 perform pg_advisory_xact_lock(hashtextextended('WAY-GROUP-STAGING:'||p_date::text,0));
 v_preview:=public.be_wayid_grouping_preview_v1(p_date);
 if v_preview->>'token' is distinct from p_expected_token then raise exception 'Registrations changed. Refresh and reconfirm.' using errcode='40001';end if;
 v_count:=(v_preview->>'eligible_count')::integer;
 if v_count=0 then return jsonb_build_object('ok',true,'reserved',v_result,'count',0);end if;
 if v_count>2000 then raise exception 'Too many eligible registrations for one safe reservation';end if;
 -- Maintain the established order: pickup lock(s) first, then global day allocator lock.
 for v_pickup in select distinct pickup_id from private.be_wayid_grouping_scope_v1(p_date,'STAGED') order by pickup_id loop
  perform private.be_wayid_grouping_access_v1(v_pickup,'update');
  perform pg_advisory_xact_lock(hashtextextended('WAYBILL:'||v_pickup,0));
 end loop;
 perform pg_advisory_xact_lock(hashtextextended('BE_DELIVERY_DAILY:'||v_day,0));
 if exists(select 1 from private.be_wayid_grouping_scope_v1(p_date,'STAGED') q where not private.be_wayid_grouping_unused_v1(q.pickup_id,q.parcel_sequence)) then raise exception 'A candidate acquired an existing Way or operational reference. Nothing was changed.';end if;
 v_base:=private.be_wayid_grouping_highwater_v1(v_day);
 if v_base+v_count>9999 then raise exception 'Daily Way ID capacity exceeded';end if;
 for v_row in
  select x.*,row_number() over(order by
      case when p_arrange then first_merchant_order else stage_order end,stage_order) as ordinal
  from (select q.*,min(stage_order) over(partition by merchant_code) first_merchant_order from private.be_wayid_grouping_scope_v1(p_date,'STAGED') q) x
  order by ordinal
 loop
  v_way:=v_day||'-'||v_row.merchant_code||'-'||lpad((v_base+v_row.ordinal)::text,4,'0');
  insert into public.be_delivery_way_id_registry(delivery_way_id,pickup_id,parcel_sequence) values(v_way,v_row.pickup_id,v_row.parcel_sequence);
  update private.be_wayid_grouping_queue_v1 set status='RESERVED',reserved_way_id=v_way,reserved_by=auth.uid(),reserved_at=now(),grouping_choice=case when p_arrange then 'YES' else 'NO' end
    where id=v_row.id and status='STAGED';
  if not found then raise exception 'Candidate changed; retry';end if;
  v_result:=v_result||jsonb_build_array(jsonb_build_object('id',v_row.id,'way_id',v_way,'merchant_code',v_row.merchant_code));
 end loop;
 if jsonb_array_length(v_result)<>v_count then raise exception 'Candidate count changed';end if;
 return jsonb_build_object('ok',true,'reserved',v_result,'count',v_count,'choice',case when p_arrange then 'YES' else 'NO' end);
end $$;

-- Existing save pipeline owns all actual financial calculations and evidence.
-- A failure rolls back the commit, but the already reserved Way remains stable.
create function public.be_wayid_grouping_commit_v1(p_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare q private.be_wayid_grouping_queue_v1%rowtype; v_result jsonb;
begin
 select * into q from private.be_wayid_grouping_queue_v1 where id=p_id;
 if not found then raise exception 'Registration not found';end if;
 perform private.be_wayid_grouping_access_v1(q.pickup_id,'update');
 perform private.be_wayid_grouping_access_v1(q.pickup_id,'create');
 perform pg_advisory_xact_lock(hashtextextended('WAY-GROUP-STAGING:'||q.pickup_date::text,0));
 perform pg_advisory_xact_lock(hashtextextended('WAYBILL:'||q.pickup_id,0));
 select * into q from private.be_wayid_grouping_queue_v1 where id=p_id for update;
 if q.status='FINALIZED' then return jsonb_build_object('ok',true,'persisted',true,'way_id',q.reserved_way_id,'idempotent',true);end if;
 if q.status<>'RESERVED' or not private.be_wayid_grouping_managed_v1(q.pickup_id) then raise exception 'Registration must first be reserved';end if;
 if exists(select 1 from public.be_data_entry_parcel_details d where d.pickup_id=q.pickup_id and d.parcel_sequence=q.parcel_sequence) then raise exception 'Unexpected existing registration. Resolve manually.';end if;
 if not exists(select 1 from public.be_delivery_way_id_registry r where r.pickup_id=q.pickup_id and r.parcel_sequence=q.parcel_sequence and r.delivery_way_id=q.reserved_way_id) then raise exception 'Way reservation was changed. Resolve manually.';end if;
 update private.be_wayid_grouping_queue_v1 set status='COMMITTING',committed_by=auth.uid() where id=p_id;
 v_result:=public.be_data_entry_financial_v2_save((q.payload-'expected_registration_updated_at'-'source_way_id'-'way_id')||jsonb_build_object('pickup_id',q.pickup_id,'parcel_sequence',q.parcel_sequence,'delivery_way_id',q.reserved_way_id,'request_id','WAY-GROUP:'||q.id::text,'dry_run',false));
 if not coalesce((v_result->>'ok')::boolean,false) or not coalesce((v_result->>'persisted')::boolean,false) or v_result->>'canonical_way_id' is distinct from q.reserved_way_id then
  raise exception 'Canonical registration save not confirmed; reservation retained for retry';
 end if;
 update private.be_wayid_grouping_queue_v1 set status='FINALIZED',committed_at=now() where id=p_id;
 return jsonb_build_object('ok',true,'persisted',true,'way_id',q.reserved_way_id,'id',q.id);
end $$;

-- New managed pickups may only create canonical details from the confirmed queue.
-- Existing pickups/updates remain on their unchanged path; never disable legacy guards.
create function private.be_wayid_grouping_guard_v1() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if private.be_wayid_grouping_managed_v1(new.pickup_id) and not exists(
  select 1 from private.be_wayid_grouping_queue_v1 q
  where q.pickup_id=new.pickup_id and q.parcel_sequence=new.parcel_sequence and q.status='COMMITTING'
  and q.reserved_way_id=new.delivery_way_id and q.committed_by=auth.uid()
 ) then raise exception 'Finalize grouped Way ID before creating new registration' using errcode='55000';end if;
 return new;
end $$;
create trigger be_wayid_grouping_guard_v1 before insert on public.be_data_entry_parcel_details
for each row execute function private.be_wayid_grouping_guard_v1();

revoke all on function private.be_wayid_grouping_access_v1(text,text), private.be_wayid_grouping_managed_v1(text),private.be_wayid_grouping_unused_v1(text,integer),private.be_wayid_grouping_highwater_v1(text),private.be_wayid_grouping_scope_v1(date,text),private.be_wayid_grouping_guard_v1() from public,anon,authenticated;
revoke all on function public.be_wayid_grouping_stage_v1(jsonb,integer), public.be_wayid_grouping_preview_v1(date), public.be_wayid_grouping_reserve_v1(date,boolean,text),public.be_wayid_grouping_commit_v1(uuid) from public,anon,authenticated;
grant execute on function public.be_wayid_grouping_stage_v1(jsonb,integer), public.be_wayid_grouping_preview_v1(date),public.be_wayid_grouping_reserve_v1(date,boolean,text),public.be_wayid_grouping_commit_v1(uuid) to authenticated;
