-- Additive capture queue. Existing IDs, financial records and print locks stay untouched.
-- All mutations enter through one authenticated RPC. No direct client table access.
create table private.be_pickup_photo_queue_v1 (
  capture_id uuid primary key default gen_random_uuid(),
  pickup_id text not null,
  parcel_sequence integer not null check (parcel_sequence > 0),
  delivery_way_id text not null,
  original_merchant text not null,
  uploader_id uuid not null,
  photo_sha256 text not null check (photo_sha256 ~ '^[0-9a-f]{64}$'),
  file_name text not null,
  object_path text not null unique,
  state text not null default 'RESERVED' check (state in ('RESERVED','UPLOADED','REMOVAL_REQUESTED','VOIDED')),
  weight_kg numeric check (weight_kg > 0),
  proof_url text,
  created_at timestamptz not null default now(),
  uploaded_at timestamptz,
  removal_reason text,
  retained_capture_id uuid references private.be_pickup_photo_queue_v1(capture_id),
  removal_requested_at timestamptz,
  removal_requested_by uuid,
  removal_reviewed_at timestamptz,
  removal_reviewed_by uuid,
  removal_evidence jsonb,
  check (state <> 'UPLOADED' or (weight_kg is not null and proof_url is not null))
);
create unique index be_photo_queue_active_slot_v1 on private.be_pickup_photo_queue_v1(pickup_id,parcel_sequence) where state <> 'VOIDED';
create unique index be_photo_queue_active_hash_v1 on private.be_pickup_photo_queue_v1(pickup_id,photo_sha256) where state <> 'VOIDED';
create unique index be_photo_queue_active_way_v1 on private.be_pickup_photo_queue_v1(delivery_way_id) where state <> 'VOIDED';
alter table private.be_pickup_photo_queue_v1 enable row level security;
revoke all on private.be_pickup_photo_queue_v1 from public, anon, authenticated;

create function private.be_pickup_photo_queue_access_v1(p_pickup text,p_action text)
returns text language plpgsql security definer set search_path = '' as $$
declare a jsonb; branch text; actor text;
begin
  if auth.uid() is null then raise exception 'Sign in to continue.' using errcode='42501'; end if;
  select nullif(upper(btrim(p.branch_code)),'') into branch from public.be_portal_pickup_requests p where p.pickup_id=p_pickup;
  if not found then raise exception 'Pickup is not available.' using errcode='42501'; end if;
  -- A field user must be assigned to THIS pickup; never trust a role sent by the client.
  begin
    perform public.be_rider_assert_assigned_pickup(p_pickup);
    return 'FIELD';
  exception when others then
    -- Data Entry authorization is evaluated independently, not granted by this exception.
    null;
  end;
  a := public.be_data_entry_require_access_v57(p_action,false);
  actor := lower(coalesce(a->>'actor_role',''));
  if actor not in ('super_admin','superadmin') and
      (branch is null or nullif(upper(btrim(a->>'branch_code')),'') is distinct from branch) then
    raise exception 'Pickup is outside your assigned branch.' using errcode='42501';
  end if;
  return 'DATA_ENTRY';
end $$;
revoke all on function private.be_pickup_photo_queue_access_v1(text,text) from public,anon,authenticated;

-- Fail closed on every already-registered, printed, operational or financial identity.
-- A replacement may only use its original physical pickup slot, never another Way ID.
create function private.be_pickup_photo_queue_assert_editable_v1(p_pickup text,p_seq integer,p_way text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if exists(select 1 from public.be_portal_pickup_requests p where p.pickup_id=p_pickup and (p.pickup_collected_at is not null or upper(coalesce(p.warehouse_status,'')) in ('RECEIVED','ACCEPTED','WAREHOUSE_ACCEPTED')))
    or exists(select 1 from public.be_data_entry_parcel_details d where d.delivery_way_id=p_way or (d.pickup_id=p_pickup and d.parcel_sequence=p_seq))
    or exists(select 1 from public.be_data_entry_register_rows d where d.delivery_way_id=p_way)
    or exists(select 1 from public.be_data_entry_pending_drafts d where d.pickup_id=p_pickup and d.parcel_sequence=p_seq)
    or exists(select 1 from public.be_waybill_ledger d where d.delivery_way_id=p_way or d.waybill_no=p_way)
    or exists(select 1 from public.be_waybill_print_locks_v25 d where d.waybill_no=p_way)
    or exists(select 1 from public.be_waybill_print_locks_v23 d where d.waybill_no=p_way)
    or exists(select 1 from public.be_waybill_print_audit_v38 d where d.waybill_no=p_way)
    or exists(select 1 from public.be_portal_cargo_events d where d.delivery_way_id=p_way or d.deliver_way_id=p_way or d.waybill_no=p_way)
    or exists(select 1 from public.be_warehouse_scan_events d where d.waybill_no=p_way)
    or exists(select 1 from public.be_wayplan_membership_v40 d where d.delivery_way_id=p_way)
    or exists(select 1 from public.be_finance_settlement_batch_items_v3 d where d.delivery_way_id=p_way)
    or exists(select 1 from private.be_third_party_way_settlements d where d.delivery_way_id=p_way)
    or exists(select 1 from public.be_pickup_parcel_verifications d where d.pickup_id=p_pickup and d.parcel_sequence=p_seq and
      (d.qr_printed_at is not null or d.reviewed_at is not null or upper(coalesce(d.proof_check_status,'')) in ('APPROVED','VERIFIED'))) then
    raise exception 'This Way has registration, review, printing or downstream activity. Use the official amendment process.' using errcode='55000';
  end if;
end $$;
revoke all on function private.be_pickup_photo_queue_assert_editable_v1(text,integer,text) from public,anon,authenticated;

create function public.be_pickup_photo_queue_v1(p_pickup_id text,p_action text default 'LIST',p_payload jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  p text := upper(btrim(p_pickup_id)); op text := upper(btrim(p_action)); uid uuid := auth.uid();
  mode text; item jsonb; q private.be_pickup_photo_queue_v1%rowtype; keep private.be_pickup_photo_queue_v1%rowtype;
  n integer; seq integer; stem text; merchant text; h text; way text; cid uuid; wt numeric; url text;
  reservations jsonb := '[]'::jsonb; result jsonb; evidence jsonb; fin jsonb; role_name text;
begin
  if op not in ('LIST','RESERVE','COMPLETE','REQUEST_REMOVAL','CONFIRM_REMOVAL','REJECT_REMOVAL','FINALIZE') then raise exception 'Unknown photo operation.'; end if;
  mode := private.be_pickup_photo_queue_access_v1(p,case when op='LIST' then 'view' when op in ('CONFIRM_REMOVAL','REJECT_REMOVAL') then 'delete' else 'upload' end);
  if op <> 'LIST' then
    perform pg_advisory_xact_lock(hashtextextended('WAYBILL:'||p,0));
  end if;
  n := public.be_rider_authoritative_expected_count_v59(p);
  if op='RESERVE' then
    if jsonb_typeof(p_payload->'items') is distinct from 'array' or jsonb_array_length(p_payload->'items') not between 1 and 100 then
      raise exception 'Select 1–100 parcel photos per batch.';
    end if;
    stem := public.be_delivery_way_stem(p);
    for item in select value from jsonb_array_elements(p_payload->'items') loop
      h := lower(btrim(item->>'sha256'));
      if h is null or h !~ '^[0-9a-f]{64}$' then raise exception 'Invalid photo fingerprint.'; end if;
      select * into q from private.be_pickup_photo_queue_v1 where pickup_id=p and photo_sha256=h and state <> 'VOIDED';
      if found then
        reservations := reservations || jsonb_build_array(jsonb_build_object('sha256',h,'capture_id',q.capture_id,'delivery_way_id',q.delivery_way_id,'parcel_sequence',q.parcel_sequence,'state',q.state,'object_path',case when q.uploader_id=uid then q.object_path end,'duplicate',true,'owned',q.uploader_id=uid));
        continue;
      end if;
      if exists(select 1 from private.be_pickup_photo_queue_v1 x where x.pickup_id=p and x.photo_sha256=h and x.state='VOIDED') then
        raise exception 'This photo was officially voided as a duplicate. Select the genuine replacement instead.';
      end if;
      -- Legacy proof hash recognition prevents allocating another ID for an already-accepted photo.
      if exists(select 1 from public.be_pickup_parcel_verifications v where v.pickup_id=p and lower(v.photo_sha256)=h and not coalesce(v.is_skipped,false)) then
        raise exception 'This photo already exists in the pickup evidence. Check the existing parcel before retrying.';
      end if;
      select s into seq from generate_series(1,n) s
      where not exists(select 1 from private.be_pickup_photo_queue_v1 x where x.pickup_id=p and x.parcel_sequence=s and x.state <> 'VOIDED')
        and not exists(select 1 from public.be_pickup_parcel_verifications x where x.pickup_id=p and x.parcel_sequence=s and nullif(btrim(coalesce(x.proof_photo_url,x.proof_photo_path,x.proof_photo_data,'')),'') is not null)
        and not exists(select 1 from public.be_data_entry_parcel_details x where x.pickup_id=p and x.parcel_sequence=s)
        and not exists(select 1 from public.be_data_entry_pending_drafts x where x.pickup_id=p and x.parcel_sequence=s)
      order by s limit 1;
      if seq is null then raise exception 'No authorized empty parcel slots. Request a count correction if required.'; end if;
      merchant := split_part(stem,'-',2);
      if merchant in ('BBB','BLK') then
        merchant := upper(btrim(item->>'merchant_code'));
        if merchant is null or merchant in ('BBB','BLK') or merchant !~ '^[A-Z0-9]+$' or not exists(select 1 from public.be_merchant_master m where upper(m.merchant_code)=merchant) then
          raise exception 'Select the actual registered merchant for each consolidated parcel.';
        end if;
      end if;
      way := private.be_allocate_merchant_delivery_way_id(p,seq,merchant);
      if split_part(way,'-',2) is distinct from merchant or way !~ '^D[0-9]{4}-[A-Z0-9]+-[0-9]{3,4}$' then
        raise exception 'Existing Way ID conflicts with the merchant. Use the official amendment process.';
      end if;
      perform private.be_pickup_photo_queue_assert_editable_v1(p,seq,way);
      cid := gen_random_uuid();
      insert into private.be_pickup_photo_queue_v1(capture_id,pickup_id,parcel_sequence,delivery_way_id,original_merchant,uploader_id,photo_sha256,file_name,object_path)
      values(cid,p,seq,way,merchant,uid,h,left(coalesce(item->>'file_name','photo'),240),uid::text||'/pickup-capture-v1/'||cid::text||'.jpg')
      returning * into q;
      reservations := reservations || jsonb_build_array(jsonb_build_object('sha256',h,'capture_id',q.capture_id,'delivery_way_id',q.delivery_way_id,'parcel_sequence',q.parcel_sequence,'state',q.state,'object_path',q.object_path,'duplicate',false,'owned',true));
    end loop;
  elsif op='FINALIZE' then
    if mode<>'FIELD' then raise exception 'Only the assigned field team can submit collection verification.' using errcode='42501'; end if;
    role_name := lower(public.be_field_team_assert_assigned_pickup(p)->>'role');
    if role_name not in ('rider','driver') then raise exception 'Photo evidence saved. The assigned rider or driver must finalize the pickup.' using errcode='42501'; end if;
    if exists(select 1 from private.be_pickup_photo_queue_v1 x where x.pickup_id=p and x.state in ('RESERVED','REMOVAL_REQUESTED')) then raise exception 'Complete the remaining uploads and removal requests first.'; end if;
    if (select count(distinct v.parcel_sequence) from public.be_pickup_parcel_verifications v where v.pickup_id=p and v.parcel_sequence between 1 and n
      and coalesce(v.actual_weight_kg,0)>0 and not coalesce(v.is_skipped,false)
      and nullif(btrim(coalesce(v.proof_photo_url,v.proof_photo_path,'')),'') is not null
      and upper(coalesce(v.proof_check_status,'')) not in ('REJECTED','REUPLOAD_REQUIRED','SKIPPED_PARTIAL')) <> n then
      raise exception 'Complete every authorized physical parcel before final verification.';
    end if;
    fin := public.be_field_team_submit_partial_pickup_verification(jsonb_build_object('pickup_id',p));
    if not coalesce((fin->>'pickup_verified')::boolean,false) then raise exception 'Pickup remains incomplete. Review missing parcel evidence.'; end if;
  elsif op <> 'LIST' then
    select * into q from private.be_pickup_photo_queue_v1 where capture_id=(p_payload->>'capture_id')::uuid and pickup_id=p for update;
    if not found then raise exception 'Photo reservation not found.'; end if;
    if op='COMPLETE' then
      if q.uploader_id<>uid then raise exception 'Only the original uploader can complete this reservation.' using errcode='42501'; end if;
      if q.state='UPLOADED' then null; -- response lost after successful commit; idempotent retry
      else
        if q.state<>'RESERVED' then raise exception 'This capture is no longer uploadable.'; end if;
        perform private.be_pickup_photo_queue_assert_editable_v1(p,q.parcel_sequence,q.delivery_way_id);
        wt := (p_payload->>'weight_kg')::numeric;
        if wt is null or wt<=0 or wt>1000 then raise exception 'Enter the measured weight in kg.'; end if;
        if not exists(select 1 from storage.objects o where o.bucket_id='rider-proofs' and o.name=q.object_path and o.owner=uid and coalesce((o.metadata->>'size')::bigint,0) between 1 and 950000) then
          raise exception 'Compressed photo not found. Resume the upload.';
        end if;
        if exists(select 1 from public.be_pickup_parcel_verifications v where v.pickup_id=p and v.parcel_sequence=q.parcel_sequence and nullif(btrim(coalesce(v.proof_photo_url,v.proof_photo_path,v.proof_photo_data,'')),'') is not null) then
          raise exception 'A separate photo already exists for this slot. Do not overwrite it.';
        end if;
        -- Use the canonical registry reference, not a client-generated Way ID.
        url := 'https://dltavabvjwocknkyvwgz.supabase.co/storage/v1/object/public/rider-proofs/'||q.object_path;
        perform public.be_rider_upsert_parcel_proof(p,q.parcel_sequence,wt,url,q.delivery_way_id,null,null,null,q.file_name,null);
        update public.be_pickup_parcel_verifications v set delivery_way_id=q.delivery_way_id,merchant_code=q.original_merchant,
          photo_sha256=q.photo_sha256,is_skipped=false,raw_payload=coalesce(v.raw_payload,'{}'::jsonb)||jsonb_build_object('capture_id',q.capture_id,'original_merchant_code',q.original_merchant,'source_merchant_code',q.original_merchant,'source_way_id',q.delivery_way_id,'source_merchant_name',coalesce((select m.merchant_name from public.be_merchant_master m where upper(m.merchant_code)=q.original_merchant limit 1),q.original_merchant))
          where v.pickup_id=p and v.parcel_sequence=q.parcel_sequence;
        update private.be_pickup_photo_queue_v1 set state='UPLOADED',proof_url=url,weight_kg=wt,uploaded_at=now() where capture_id=q.capture_id;
      end if;
    elsif op='REQUEST_REMOVAL' then
      if q.uploader_id<>uid then raise exception 'The uploader must submit the official request.' using errcode='42501'; end if;
      if q.state not in ('UPLOADED','RESERVED') then raise exception 'This capture cannot be requested again.'; end if;
      if exists(select 1 from private.be_pickup_photo_queue_v1 x where x.pickup_id=p and x.uploader_id=uid and x.state='RESERVED' and x.capture_id<>q.capture_id) then raise exception 'Finish the remaining uploads first.'; end if;
      if length(btrim(coalesce(p_payload->>'reason','')))<5 then raise exception 'Document the duplicate-removal reason.'; end if;
      select * into keep from private.be_pickup_photo_queue_v1 where capture_id=(p_payload->>'retained_capture_id')::uuid and pickup_id=p and state='UPLOADED' and capture_id<>q.capture_id;
      if not found then raise exception 'Select the genuine saved photo that should be retained.'; end if;
      perform private.be_pickup_photo_queue_assert_editable_v1(p,q.parcel_sequence,q.delivery_way_id);
      update private.be_pickup_photo_queue_v1 set state='REMOVAL_REQUESTED',removal_reason=btrim(p_payload->>'reason'),retained_capture_id=keep.capture_id,removal_requested_at=now(),removal_requested_by=uid where capture_id=q.capture_id;
    else
      if q.state<>'REMOVAL_REQUESTED' then raise exception 'An official pending removal request is required.'; end if;
      if mode<>'DATA_ENTRY' and q.uploader_id<>uid then raise exception 'Only the uploader or authorized Data Entry can review.' using errcode='42501'; end if;
      if op='CONFIRM_REMOVAL' then
        perform private.be_pickup_photo_queue_assert_editable_v1(p,q.parcel_sequence,q.delivery_way_id);
        if not exists(select 1 from private.be_pickup_photo_queue_v1 x where x.capture_id=q.retained_capture_id and x.pickup_id=p and x.state='UPLOADED') then raise exception 'The retained photo must still be active.'; end if;
        if exists(select 1 from private.be_pickup_photo_queue_v1 x where x.retained_capture_id=q.capture_id and x.state='REMOVAL_REQUESTED') then raise exception 'Resolve other requests depending on this photo first.'; end if;
        select to_jsonb(v) into evidence from public.be_pickup_parcel_verifications v where v.pickup_id=p and v.parcel_sequence=q.parcel_sequence and v.delivery_way_id=q.delivery_way_id and v.raw_payload->>'capture_id'=q.capture_id::text;
        -- Invalidate only the exact unregistered capture; keep row, identity and prior evidence in the audit.
        update public.be_pickup_parcel_verifications v set proof_photo_url=null,proof_photo_path=null,proof_photo_data=null,photo_sha256=null,
          is_skipped=true,verification_status='REUPLOAD_REQUIRED',proof_check_status='REUPLOAD_REQUIRED',review_note='Duplicate photo voided; replacement required',updated_at=now()
          where v.pickup_id=p and v.parcel_sequence=q.parcel_sequence and v.delivery_way_id=q.delivery_way_id and v.raw_payload->>'capture_id'=q.capture_id::text;
        if q.uploaded_at is not null and evidence is null then raise exception 'Evidence changed; refresh and use amendment process.'; end if;
        update private.be_pickup_photo_queue_v1 set state='VOIDED',removal_reviewed_at=now(),removal_reviewed_by=uid,removal_evidence=evidence where capture_id=q.capture_id;
      else
        update private.be_pickup_photo_queue_v1 set state=case when uploaded_at is null then 'RESERVED' else 'UPLOADED' end,removal_reviewed_at=now(),removal_reviewed_by=uid where capture_id=q.capture_id;
      end if;
    end if;
  end if;
  select coalesce(jsonb_agg(to_jsonb(x) order by x.working_serial),'[]'::jsonb) into result from (
    select row_number() over(order by parcel_sequence) working_serial,capture_id,parcel_sequence,delivery_way_id,original_merchant,file_name,state,weight_kg,proof_url,photo_sha256,
      uploader_id=uid owned,removal_reason,retained_capture_id,removal_requested_at,removal_reviewed_at
    from private.be_pickup_photo_queue_v1 where pickup_id=p and state<>'VOIDED'
  ) x;
  return jsonb_build_object('ok',true,'pickup_id',p,'expected_count',n,'access',mode,'rows',result,'reservations',reservations,'finalization',fin);
end $$;
revoke all on function public.be_pickup_photo_queue_v1(text,text,jsonb) from public,anon;
grant execute on function public.be_pickup_photo_queue_v1(text,text,jsonb) to authenticated;

-- Do not let the old registration UI publish a still-reserved or voided Way.
-- The same pickup lock serializes this check with reserve, complete and removal.
create function private.be_guard_pickup_capture_registration_v1()
returns trigger language plpgsql security definer set search_path = '' as $$
declare state_now text;
begin
  if new.pickup_id is null or new.parcel_sequence is null then return new; end if;
  perform pg_advisory_xact_lock(hashtextextended('WAYBILL:'||upper(btrim(new.pickup_id)),0));
  select state into state_now from private.be_pickup_photo_queue_v1
  where pickup_id=upper(btrim(new.pickup_id)) and parcel_sequence=new.parcel_sequence
  order by (state<>'VOIDED') desc,created_at desc limit 1;
  if found and state_now<>'UPLOADED' then
    raise exception 'Pickup capture is not ready for registration; finish upload or duplicate review.' using errcode='55000';
  end if;
  return new;
end $$;
revoke all on function private.be_guard_pickup_capture_registration_v1() from public,anon,authenticated;
create trigger be_guard_pickup_capture_registration_v1
before insert or update of delivery_way_id,pickup_id,parcel_sequence,saved_at on public.be_data_entry_parcel_details
for each row execute function private.be_guard_pickup_capture_registration_v1();
