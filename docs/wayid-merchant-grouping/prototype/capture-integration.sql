-- Draft companion to staging.sql. Apply only to an isolated, schema-parity UAT
-- database. Do not ship as an automatic migration. The feature remains off.
-- The patch intentionally fails if the deployed function bodies have changed.
begin;

-- Sticky enrolment: turning off the setting stops NEW enrolments, not the
-- processing of pickups which already entered the provisional workflow.
create table private.be_wayid_grouping_enrolment_v1 (
 pickup_id text primary key references public.be_portal_pickup_requests(pickup_id),
 enrolled_at timestamptz not null default now()
);
alter table private.be_wayid_grouping_enrolment_v1 enable row level security;
revoke all on private.be_wayid_grouping_enrolment_v1 from public,anon,authenticated;

create or replace function private.be_wayid_grouping_managed_v1(p_pickup_id text) returns boolean
language sql stable security invoker set search_path='' as $$
 select exists(select 1 from private.be_wayid_grouping_enrolment_v1 e where e.pickup_id=p_pickup_id)
 or exists(select 1 from private.be_wayid_grouping_queue_v1 q where q.pickup_id=p_pickup_id)
 or exists(select 1 from private.be_wayid_grouping_config_v1 c
 join public.be_portal_pickup_requests p on p.pickup_id=p_pickup_id
 where c.singleton and c.enabled and p.created_at>=c.cutover_at);
$$;

-- Called by the existing capture RPC ONLY after its original authentication,
-- pickup lock, slot, duplicate-photo, hash and merchant validation.
create function private.be_wayid_grouping_capture_reference_v1(p_pickup text,p_sequence integer,p_merchant text)
returns text language plpgsql security invoker set search_path='' as $$
declare v_existing text; v_ref text;
begin
 if p_sequence is null or p_sequence<1 then raise exception 'Positive parcel sequence required';end if;
 if not private.be_wayid_grouping_managed_v1(p_pickup) then
    return private.be_allocate_merchant_delivery_way_id(p_pickup,p_sequence,p_merchant);
 end if;
 -- Preserve already reserved/issued identities even if the cutover date was
 -- configured incorrectly. Never convert an existing canonical Way to TQR.
 v_existing:=private.be_existing_delivery_way_id(p_pickup,p_sequence);
 if v_existing is not null then return v_existing;end if;
 if not private.be_wayid_grouping_unused_v1(p_pickup,p_sequence) then
   raise exception 'Existing operational or financial reference. Use official amendment process.' using errcode='55000';
 end if;
 insert into private.be_wayid_grouping_enrolment_v1(pickup_id) values(p_pickup)
 on conflict(pickup_id) do nothing;
 v_ref:=private.be_pickup_proof_reference(p_pickup,p_sequence);
 if v_ref is distinct from 'TQR-'||upper(btrim(p_pickup))||'-'||p_sequence::text then
   raise exception 'Unexpected provisional reference; no allocation made';
 end if;
 return v_ref;
end $$;
revoke all on function private.be_wayid_grouping_capture_reference_v1(text,integer,text) from public,anon,authenticated;

-- Restrict stage registration to the original actual merchant captured in the
-- photo queue. TQR itself does not encode the merchant.
create function private.be_wayid_grouping_capture_merchant_guard_v1() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if exists(select 1 from private.be_pickup_photo_queue_v1 c
   where c.pickup_id=new.pickup_id and c.parcel_sequence=new.parcel_sequence
    and c.state<>'VOIDED' and c.original_merchant is distinct from new.merchant_code)
 then raise exception 'Actual registration merchant differs from original parcel capture' using errcode='23514';end if;
 if exists(select 1 from private.be_pickup_photo_queue_v1 c
   where c.pickup_id=new.pickup_id and c.parcel_sequence=new.parcel_sequence
    and c.state in ('RESERVED','REMOVAL_REQUESTED'))
 then raise exception 'Complete pending capture or removal approval first' using errcode='55000';end if;
 return new;
end $$;
revoke all on function private.be_wayid_grouping_capture_merchant_guard_v1() from public,anon,authenticated;
create trigger be_wayid_grouping_capture_merchant_guard_v1
before insert or update of merchant_code,payload on private.be_wayid_grouping_queue_v1
for each row execute function private.be_wayid_grouping_capture_merchant_guard_v1();

-- Existing RPC behaviour/privileges retained. Exact-body anchors verified
-- against the current production catalog; stop on zero or multiple matches.
do $patch$
declare
 original text;
 needle text:= $old$      way := private.be_allocate_merchant_delivery_way_id(p,seq,merchant);
      if split_part(way,'-',2) is distinct from merchant or way !~ '^D[0-9]{4}-[A-Z0-9]+-[0-9]{3,4}$' then
        raise exception 'Existing Way ID conflicts with the merchant. Use the official amendment process.';
      end if;$old$;
 replacement text:= $new$      way := private.be_wayid_grouping_capture_reference_v1(p,seq,merchant);
      if way is not distinct from 'TQR-'||p||'-'||seq::text then
        if not private.be_wayid_grouping_managed_v1(p) then
          raise exception 'Unexpected provisional reference on legacy pickup.';
        end if;
      elsif split_part(way,'-',2) is distinct from merchant or way !~ '^D[0-9]{4}-[A-Z0-9]+-[0-9]{3,4}$' then
        raise exception 'Existing Way ID conflicts with the merchant. Use the official amendment process.';
      end if;$new$;
begin
 select pg_get_functiondef('public.be_pickup_photo_queue_v1(text,text,jsonb)'::regprocedure) into original;
 if (length(original)-length(replace(original,needle,'')))/length(needle)<>1 then
   raise exception 'Photo capture RPC drifted; inspect source before applying patch';
 end if;
 execute replace(original,needle,replacement);
end $patch$;

-- Prevent any other legacy allocator caller from issuing a premature final ID
-- to an enrolled pickup. Existing canonical lookups still run first, including
-- the existing lock and retry logic; grouped reserve inserts the final row
-- directly under the same daily allocator lock.
do $patch$
declare
 original text;
 needle text:= $old$  v_pattern := '^' || v_day || '-[A-Z0-9]+-([0-9]{3,4})$';$old$;
 replacement text:= $new$  if private.be_wayid_grouping_managed_v1(v_pickup) then
    raise exception 'Confirm the Way ID grouping before allocating a new final Way ID' using errcode='55000';
  end if;
  v_pattern := '^' || v_day || '-[A-Z0-9]+-([0-9]{3,4})$';$new$;
begin
 select pg_get_functiondef('private.be_allocate_merchant_delivery_way_id(text,integer,text)'::regprocedure) into original;
 if (length(original)-length(replace(original,needle,'')))/length(needle)<>1 then
   raise exception 'Way ID allocator drifted; inspect source before applying patch';
 end if;
 execute replace(original,needle,replacement);
end $patch$;

-- No existing data is rewritten by this draft. Queue capture_id, object_path,
-- photo_sha256 and raw proof evidence stay unchanged. Show a canonical Way ID
-- from the registry at presentation time after finalization, never mutate the
-- original queue reference. Actual client/scanner/financial tests are required.
commit;
