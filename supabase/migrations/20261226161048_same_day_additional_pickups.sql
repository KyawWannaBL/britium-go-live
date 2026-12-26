SET LOCAL lock_timeout='3s';
-- Allow intentional same-day additional pickups without overwriting earlier pickups.
-- Canonical IDs remain three-digit marker format. Actual requested quantity remains
-- in the count columns; the marker of an additional pickup is not its quantity.
-- Existing pickup IDs, rows, permission checks and financial locks are unchanged.
CREATE TABLE IF NOT EXISTS private.be_pickup_submit_requests_v1 (
  actor_id uuid NOT NULL,
  submission_id uuid NOT NULL,
  payload_hash text NOT NULL,
  pickup_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (actor_id,submission_id)
);
ALTER TABLE private.be_pickup_submit_requests_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.be_pickup_submit_requests_v1 FROM PUBLIC, anon, authenticated;

-- Existing helper definitions are carried forward so this migration can also
-- synchronize the isolated UAT schema where those legacy helpers are absent.
CREATE OR REPLACE FUNCTION public.be_clean_merchant_code3(p_merchant_code text)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
AS $function$
declare
  v text;
begin
  v := upper(regexp_replace(coalesce(p_merchant_code, 'GEN'), '[^A-Za-z0-9]', '', 'g'));
  v := left(v || 'GEN', 3);
  return v;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.be_pickup_total_parcels_from_payload(p_payload jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 IMMUTABLE
AS $function$
declare
  v_count integer := 1;
  v_candidate text;
  v_key text;
  v_keys text[] := array[
    'pickup_parcel_count',
    'parcel_count',
    'expected_parcels',
    'expected_parcel_count',
    'total_parcels',
    'number_of_parcels',
    'numberOfParcels',
    'totalPackages',
    'package_count',
    'packageCount',
    'qty',
    'quantity',
    'expected_count',
    'delivery_count',
    'waybill_count'
  ];
begin
  -- top-level, metadata, and payload scalar counts.
  foreach v_key in array v_keys loop
    v_candidate := p_payload->>v_key;
    if v_candidate is not null and trim(v_candidate) ~ '^[0-9]+$' then
      v_count := greatest(v_count, trim(v_candidate)::integer);
    end if;

    v_candidate := p_payload#>>array['metadata', v_key];
    if v_candidate is not null and trim(v_candidate) ~ '^[0-9]+$' then
      v_count := greatest(v_count, trim(v_candidate)::integer);
    end if;

    v_candidate := p_payload#>>array['payload', v_key];
    if v_candidate is not null and trim(v_candidate) ~ '^[0-9]+$' then
      v_count := greatest(v_count, trim(v_candidate)::integer);
    end if;
  end loop;

  -- array-based counts.
  if jsonb_typeof(p_payload->'parcels') = 'array' then
    v_count := greatest(v_count, jsonb_array_length(p_payload->'parcels'));
  end if;

  if jsonb_typeof(p_payload->'items') = 'array' then
    v_count := greatest(v_count, jsonb_array_length(p_payload->'items'));
  end if;

  if jsonb_typeof(p_payload->'packages') = 'array' then
    v_count := greatest(v_count, jsonb_array_length(p_payload->'packages'));
  end if;

  if jsonb_typeof(p_payload->'waybills') = 'array' then
    v_count := greatest(v_count, jsonb_array_length(p_payload->'waybills'));
  end if;

  if jsonb_typeof(p_payload->'deliveries') = 'array' then
    v_count := greatest(v_count, jsonb_array_length(p_payload->'deliveries'));
  end if;

  return greatest(least(coalesce(v_count, 1), 999), 1);
exception when others then
  return 1;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.be_make_pickup_way_id(p_merchant_code text, p_pickup_parcel_count integer, p_created_at timestamp with time zone DEFAULT now())
 RETURNS text
 LANGUAGE plpgsql
 STABLE
AS $function$
declare
  v_count integer;
  v_mmdd text;
begin
  v_count := greatest(least(coalesce(p_pickup_parcel_count, 1), 999), 1);

  v_mmdd := to_char(
    coalesce(p_created_at, now()) at time zone 'Asia/Yangon',
    'MMDD'
  );

  return
    'P'
    || v_mmdd
    || '-'
    || public.be_clean_merchant_code3(p_merchant_code)
    || '-'
    || lpad(v_count::text, 3, '0');
end;
$function$
;
CREATE OR REPLACE FUNCTION public.be_pickup_id_parcel_count_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_row jsonb;
  v_old jsonb;
  v_count integer;
  v_old_count integer;
  v_merchant text;
  v_created_at timestamptz;
  v_pickup_way_id text;
  v_existing_id text;
  v_should_recalculate boolean := false;
begin
  v_row := to_jsonb(new);
  v_old := coalesce(to_jsonb(old), '{}'::jsonb);

  v_count := public.be_pickup_total_parcels_from_payload(v_row);
  v_old_count := public.be_pickup_total_parcels_from_payload(v_old);

  v_existing_id := coalesce(
    nullif(v_row->>'pickup_way_id', ''),
    nullif(v_row->>'pickup_id', ''),
    nullif(v_row->>'request_code', '')
  );

  -- Preserve the server-allocated ID (and actual quantities) on this RPC path.
  if TG_TABLE_NAME = 'be_portal_pickup_requests' and (
    (TG_OP = 'INSERT' and v_row->>'source_channel'='pickup_request_form'
      and v_row#>>'{metadata,pickup_allocated_id_v1}' = v_row->>'pickup_id'
      and v_row->>'pickup_id' = v_row->>'pickup_way_id'
      and (v_row->>'pickup_id') ~ '^P[0-9]{4}-[A-Z][A-Z0-9]{1,4}-[0-9]{3}$')
    or (TG_OP = 'UPDATE' and v_old#>>'{metadata,pickup_allocated_id_v1}' = v_old->>'pickup_id'
      and v_row->>'pickup_id' = v_old->>'pickup_id')
  ) then
    new := jsonb_populate_record(new, jsonb_build_object(
      'pickup_id', v_row->>'pickup_id',
      'pickup_way_id', v_row->>'pickup_id',
      'request_code', v_row->>'pickup_id',
      'parcel_count', v_count,'expected_parcels',v_count,'expected_parcel_count',v_count
    ));
    return new;
  end if;

  /*
    Recalculate pickup ID only when:
    1. New insert
    2. ID is missing
    3. ID is still wrong -001 but actual parcel count > 1
    4. Parcel count changed and old/new ID is still the old wrong generated form

    Do NOT recalculate during normal assignment/status updates.
  */
  v_should_recalculate :=
       TG_OP = 'INSERT'
    or v_existing_id is null
    or (
      v_count > 1
      and coalesce(v_existing_id, '') ~ '-001$'
    )
    or (
      TG_OP = 'UPDATE'
      and v_count is distinct from v_old_count
      and coalesce(v_existing_id, '') ~ '-001$'
    );

  if not v_should_recalculate then
    return new;
  end if;

  v_merchant := public.be_clean_merchant_code3(
    coalesce(
      v_row->>'merchant_code',
      v_row#>>'{metadata,merchant_code}',
      v_row#>>'{payload,merchant_code}',
      v_row->>'merchantCode',
      v_row->>'merchant',
      v_row->>'merchant_id',
      v_row->>'merchant_name',
      v_row#>>'{metadata,merchant_name}',
      'GEN'
    )
  );

  v_created_at := coalesce(
    nullif(v_row->>'created_at','')::timestamptz,
    nullif(v_row->>'pickup_date','')::timestamptz,
    nullif(v_row#>>'{metadata,submitted_at}','')::timestamptz,
    now()
  );

  v_pickup_way_id := public.be_make_pickup_way_id(
    v_merchant,
    v_count,
    v_created_at
  );

  -- Avoid duplicate pickup_id collision.
  if TG_OP = 'UPDATE'
     and v_pickup_way_id <> coalesce(v_existing_id, '')
     and exists (
       select 1
       from public.be_portal_pickup_requests x
       where x.id <> new.id
         and (
              x.pickup_way_id = v_pickup_way_id
           or x.pickup_id = v_pickup_way_id
           or x.request_code = v_pickup_way_id
         )
     )
  then
    -- Preserve current ID, but still correct counts.
    new := jsonb_populate_record(
      new,
      jsonb_strip_nulls(
        jsonb_build_object(
          'parcel_count', v_count,
          'expected_parcels', v_count,
          'expected_parcel_count', v_count
        )
      )
    );

    return new;
  end if;

  new := jsonb_populate_record(
    new,
    jsonb_strip_nulls(
      jsonb_build_object(
        'pickup_way_id', v_pickup_way_id,
        'pickup_id', v_pickup_way_id,
        'request_code', v_pickup_way_id,
        'parcel_count', v_count,
        'expected_parcels', v_count,
        'expected_parcel_count', v_count
      )
    )
  );

  return new;
exception when others then
  return new;
end;
$function$
;
DO $attach$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='public.be_portal_pickup_requests'::regclass AND tgname='trg_be_pickup_id_parcel_count_guard') THEN CREATE TRIGGER trg_be_pickup_id_parcel_count_guard BEFORE INSERT OR UPDATE ON public.be_portal_pickup_requests FOR EACH ROW EXECUTE FUNCTION public.be_pickup_id_parcel_count_guard(); END IF; END $attach$;
CREATE OR REPLACE FUNCTION public.be_submit_pickup_request(p_payload jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
declare
  v_pickup_id text;
  v_base_id text;
  v_prefix text;
  v_preferred_id text;
  v_submission_id uuid;
  v_submission_text text := nullif(btrim(p_payload->>'pickup_submission_id'),'');
  v_submission_hash text;
  v_saved record;
  v_additional boolean := coalesce(p_payload->>'allow_additional_pickup','false')='true';
  v_conflict boolean;
  v_merchant_code text := upper(coalesce(
    nullif(p_payload->>'merchant_code', ''),
    nullif(p_payload->>'merchant', ''),
    'GEN'
  ));
  v_merchant_name text := coalesce(
    nullif(p_payload->>'merchant_name', ''),
    nullif(p_payload->>'merchant_label', ''),
    v_merchant_code
  );
  v_actor_email text := coalesce(
    nullif(p_payload->>'actor_email', ''),
    nullif(p_payload->>'created_by_email', ''),
    nullif(p_payload->>'email', '')
  );
  v_expected_parcels integer := greatest(coalesce(
    nullif(p_payload->>'expected_parcels', '')::integer,
    nullif(p_payload->>'parcel_count', '')::integer,
    1
  ), 1);
  v_pickup_date date := coalesce(
    nullif(p_payload->>'pickup_date', '')::date,
    nullif(p_payload->>'date', '')::date,
    (now() at time zone 'Asia/Yangon')::date
  );
  v_address text := coalesce(nullif(p_payload->>'pickup_address',''),nullif(p_payload->>'address', ''));
  v_township text := coalesce(nullif(p_payload->>'pickup_township',''),nullif(p_payload->>'township', ''));
  v_city text := coalesce(nullif(p_payload->>'pickup_city',''),nullif(p_payload->>'city', ''));
  v_payment_terms text := coalesce(nullif(p_payload->>'payment_terms',''),'COD');
  v_payment_type text := upper(replace(replace(btrim(coalesce(
    nullif(p_payload->>'payment_type',''),
    nullif(p_payload->>'payment_method',''),
    v_payment_terms
  )),' ','_'),'-','_'));
  v_row jsonb;
  v_branch text;v_registered_branch text;v_actor_role text;
begin
  if auth.uid() is null then
    raise exception 'Authentication is required.';
  end if;

  select upper(branch_code),lower(replace(role,'-','_'))
   into v_registered_branch,v_actor_role from public.be_user_account_registry
   where auth_user_id=auth.uid()and coalesce(active,true)and coalesce(is_active,true)
    and lower(coalesce(status,'active'))in('active','enabled')limit 1;
  if not found then raise exception 'ACCOUNT_INACTIVE'using errcode='42501';end if;
  v_branch:=coalesce(nullif(upper(btrim(p_payload->>'branch_code')),''),v_registered_branch,'YGN');
  if v_actor_role in('customer_service','cs','support')and not public.be_customer_service_can_manage_pickup_request(v_branch,v_township,'create')then
   raise exception 'CUSTOMER_SERVICE_PICKUP_BRANCH_ACCESS_REQUIRED'using errcode='42501';end if;
  if v_actor_role in('branch_manager','branch_office_manager','branch_office','branch_staff','branch_admin')then
   v_branch:=public.be_branch_scope_v1(v_branch);end if;
  if v_branch<>coalesce(v_registered_branch,v_branch)and v_actor_role not in('superadmin','super_admin','admin','app_owner','sys','operation_manager','operations_admin','supervisor')
   and v_actor_role not in('customer_service','cs','support')then raise exception 'PICKUP_BRANCH_ACCESS_REQUIRED'using errcode='42501';end if;

  if v_payment_type='KBZPAY' then v_payment_type:='KBZ_PAY'; end if;
  if v_payment_type='BANK' then v_payment_type:='BANK_TRANSFER'; end if;

  if v_payment_type not in ('COD','CASH','PREPAID','KBZ_PAY','MMQR','BANK_TRANSFER','OTHER') then
    return jsonb_build_object('ok',false,'code','INVALID_PAYMENT_TYPE','payment_type',v_payment_type);
  end if;

  v_merchant_code := upper(left(regexp_replace(v_merchant_code, '[^A-Za-z0-9]', '', 'g'), 3));

  -- Keep IDs aligned with the existing Myanmar registration-date rule.
  -- The scheduled pickup date remains the separately stored pickup_date.
  v_base_id := public.be_make_pickup_way_id(v_merchant_code,v_expected_parcels,now());
  v_prefix := left(v_base_id,length(v_base_id)-3);
  v_preferred_id := coalesce(nullif(p_payload->>'pickup_id',''),
    'P'||to_char(v_pickup_date,'MMDD')||'-'||v_merchant_code||'-'||lpad(v_expected_parcels::text,3,'0'));

  if v_submission_text is not null then
    if v_submission_text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      return jsonb_build_object('ok',false,'code','INVALID_PICKUP_SUBMISSION_ID');
    end if;
    v_submission_id := v_submission_text::uuid;
    v_submission_hash := md5((p_payload-'allow_additional_pickup')::text);
    perform pg_advisory_xact_lock(hashtextextended('pickup-submission:'||auth.uid()::text||':'||v_submission_id::text,0));
    select * into v_saved from private.be_pickup_submit_requests_v1
      where actor_id=auth.uid() and submission_id=v_submission_id;
    if found then
      if v_saved.payload_hash<>v_submission_hash then
        return jsonb_build_object('ok',false,'code','PICKUP_SUBMISSION_CONFLICT','message','This submission was already used with different details.');
      end if;
      select to_jsonb(p) into v_row from public.be_portal_pickup_requests p
        where p.pickup_id=v_saved.pickup_id and upper(coalesce(p.branch_code,'YGN'))=v_branch;
      if v_row is null then return jsonb_build_object('ok',false,'code','PICKUP_SUBMISSION_UNAVAILABLE');end if;
      return jsonb_build_object('ok',true,'status','PICKUP_SUBMITTED','pickup_id',v_row->>'pickup_id','pickup_way_id',v_row->>'pickup_way_id',
        'expected_parcels',v_expected_parcels,'payment_type',v_payment_type,'row',v_row,'idempotent_replay',true);
    end if;
  elsif v_additional then
    return jsonb_build_object('ok',false,'code','PICKUP_ADDITION_REQUEST_ID_REQUIRED','message','Refresh the Pickup Form to register another pickup safely.');
  end if;

  -- All staff and branches share the same canonical prefix; serialize
  -- allocations for that prefix and never update/merge an existing pickup.
  perform pg_advisory_xact_lock(hashtextextended('pickup-submit-prefix:'||v_prefix,0));
  if exists(select 1 from public.be_portal_pickup_requests p
    where p.pickup_id in (v_preferred_id,v_base_id) and upper(coalesce(p.branch_code,'YGN'))<>v_branch) then
    raise exception 'PICKUP_ID_BRANCH_CONFLICT: existing request belongs to another branch' using errcode='42501';
  end if;
  v_pickup_id := v_base_id;
  select exists(select 1 from public.be_portal_pickup_requests p
    where p.pickup_id=v_pickup_id or p.pickup_way_id=v_pickup_id or p.request_code=v_pickup_id)
    or exists(select 1 from private.be_oct2026_retired_keys r where r.key_family='pickup' and r.key_value=lower(v_pickup_id)) into v_conflict;
  if v_conflict then
    if not v_additional then
      return jsonb_build_object('ok',false,'code','PICKUP_ALREADY_EXISTS','can_register_additional',true,
        'message','A pickup already uses this ID. Confirm a separate additional pickup for the same merchant, without changing the previous pickup.');
    end if;
    with occupied as (
      select pickup_id as id from public.be_portal_pickup_requests where pickup_id like v_prefix||'%'
      union select pickup_way_id from public.be_portal_pickup_requests where pickup_way_id like v_prefix||'%'
      union select request_code from public.be_portal_pickup_requests where request_code like v_prefix||'%'
      union select upper(key_value) from private.be_oct2026_retired_keys where key_family='pickup' and key_value like lower(v_prefix)||'%'
    ), candidates as (
      select i,v_prefix||lpad(i::text,3,'0') as id from generate_series(1,999) i
    )
    select c.id into v_pickup_id from candidates c
      where not exists(select 1 from occupied o where o.id=c.id)
      order by case when c.i>right(v_base_id,3)::integer then 0 else 1 end,c.i limit 1;
    if v_pickup_id is null then
      return jsonb_build_object('ok',false,'code','PICKUP_ID_RANGE_EXHAUSTED','message','The canonical pickup ID range is full. Contact Operations; do not change the date.');
    end if;
  end if;

  insert into public.be_portal_pickup_requests (
    pickup_id,pickup_way_id,merchant_code,merchant_name,contact_person,phone,
    address,township,pickup_address,pickup_township,pickup_city,
    expected_parcels,parcel_count,expected_parcel_count,
    required_vehicle,vehicle_type,payment_terms,payment_method,payment_type,
    pickup_date,pickup_status,status,operation_status,supervisor_status,assignment_status,
    data_entry_status,warehouse_status,dispatch_status,wayplan_status,rider_status,
    finance_status,settlement_status,branch_code,source_portal,source_channel,requester_type,
    workflow_stage,created_by,metadata,created_at,updated_at
  )
  values (
    v_pickup_id,v_pickup_id,v_merchant_code,v_merchant_name,
    nullif(p_payload->>'contact_person', ''),nullif(p_payload->>'phone', ''),
    v_address,v_township,v_address,v_township,v_city,
    v_expected_parcels,v_expected_parcels,v_expected_parcels,
    nullif(p_payload->>'required_vehicle', ''),nullif(p_payload->>'required_vehicle', ''),
    v_payment_terms,v_payment_type,v_payment_type,
    v_pickup_date,'WAITING_ASSIGNMENT','WAITING_ASSIGNMENT','submitted','PENDING_ASSIGNMENT','PENDING',
    'WAITING_PICKUP','WAITING_DATA_ENTRY','WAITING_WAYPLAN','PENDING_WAYPLAN','NOT_ASSIGNED',
    'pending_finance','pending',v_branch,'enterprise','pickup_request_form','merchant','PICKUP_REQUESTED',
    auth.uid(),
    coalesce(p_payload, '{}'::jsonb) || jsonb_build_object(
      'source','pickup_request_form','actor_email',v_actor_email,'submitted_at',now(),
      'payment_type',v_payment_type,
      'generated_pickup_id_rule','P + MMDD + MERCHANT + AVAILABLE_MARKER',
      'pickup_allocated_id_v1',v_pickup_id,
      'additional_pickup_confirmed',v_additional
    ),
    now(),now()
  )
  on conflict (pickup_id) do nothing
  returning to_jsonb(be_portal_pickup_requests.*) into v_row;
  if v_row is null then
    return jsonb_build_object('ok',false,'code','PICKUP_ALREADY_EXISTS',
      'message','A pickup request already exists for this merchant, date and parcel count. Open the existing request to manage it.');
  end if;

  if v_row->>'pickup_id' is distinct from v_pickup_id or v_row->>'pickup_way_id' is distinct from v_pickup_id then
    raise exception 'PICKUP_ALLOCATION_MISMATCH';
  end if;
  if v_submission_id is not null then
    insert into private.be_pickup_submit_requests_v1(actor_id,submission_id,payload_hash,pickup_id)
    values(auth.uid(),v_submission_id,v_submission_hash,v_pickup_id);
  end if;
  return jsonb_build_object(
    'ok',true,'status','PICKUP_SUBMITTED','pickup_id',v_row->>'pickup_id','pickup_way_id',v_row->>'pickup_way_id',
    'expected_parcels',v_expected_parcels,'payment_type',v_payment_type,'row',v_row
  );
end;
$function$
;
REVOKE ALL ON FUNCTION public.be_submit_pickup_request(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.be_submit_pickup_request(jsonb) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.be_pickup_id_parcel_count_guard() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.be_pickup_id_parcel_count_guard() TO authenticated, service_role;
