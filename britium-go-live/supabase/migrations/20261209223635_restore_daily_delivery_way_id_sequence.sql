CREATE OR REPLACE FUNCTION private.be_allocate_merchant_delivery_way_id(p_pickup_id text, p_parcel_sequence integer, p_original_merchant text)
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
declare
  v_pickup text := upper(nullif(btrim(p_pickup_id), ''));
  v_stem text;
  v_day text;
  v_existing text;
  v_pattern text;
  v_next integer;
  v_id text;
begin
  if v_pickup is null or coalesce(p_parcel_sequence, 0) < 1 then
    raise exception 'pickup_id and a positive parcel_sequence are required';
  end if;
  v_existing := private.be_existing_delivery_way_id(v_pickup, p_parcel_sequence);
  if v_existing is not null then return v_existing; end if;

  v_stem := public.be_delivery_way_stem(v_pickup);
  v_day := substring(v_stem from '^D[0-9]{4}');
  if p_original_merchant is not null and v_stem ~ '^D[0-9]{4}-(BBB|BLK)-$' then
    if p_original_merchant !~ '^[A-Z0-9]+$' then
      raise exception 'Original merchant code is invalid' using errcode = '22023';
    end if;
    v_stem := v_day || '-' || p_original_merchant || '-';
  end if;
  if v_stem !~ '^D[0-9]{4}-[A-Z0-9]+-$' then
    raise exception 'Invalid pickup date or merchant stem: %', v_stem;
  end if;

  -- Serialize allocations across merchants for the same pickup day.
  perform pg_advisory_xact_lock(hashtextextended('BE_DELIVERY_DAILY:' || v_day, 0));
  v_existing := private.be_existing_delivery_way_id(v_pickup, p_parcel_sequence);
  if v_existing is not null then return v_existing; end if;

  v_pattern := '^' || v_day || '-[A-Z0-9]+-([0-9]{3,4})$';
  select coalesce(max(substring(history.way_id from v_pattern)::integer), 0) + 1
  into v_next
  from (
    select upper(btrim(delivery_way_id)) as way_id from public.be_delivery_way_id_registry
    union all select upper(btrim(canonical_way_id)) from public.be_delivery_way_id_aliases_v33
    union all select upper(btrim(alias_way_id)) from public.be_delivery_way_id_aliases_v33
    union all select upper(btrim(delivery_way_id)) from public.be_pickup_parcel_verifications
    union all select upper(btrim(delivery_way_id)) from public.be_data_entry_register_rows
    union all select upper(btrim(delivery_way_id)) from public.be_data_entry_parcel_details
    union all select upper(btrim(delivery_way_id)) from public.be_portal_cargo_events
    union all select upper(btrim(deliver_way_id)) from public.be_portal_cargo_events
    union all select upper(btrim(delivery_way_id)) from public.be_waybill_ledger
    union all select upper(btrim(way_id)) from public.parcels
  ) history
  where history.way_id like v_day || '-%';

  if v_next > 9999 then
    raise exception 'DAILY_DELIVERY_ID_CAPACITY_REACHED: %', v_day using errcode = '54000';
  end if;
  v_id := v_stem || lpad(v_next::text, 4, '0');
  insert into public.be_delivery_way_id_registry (delivery_way_id, pickup_id, parcel_sequence)
  values (v_id, v_pickup, p_parcel_sequence);
  return v_id;
end;
$function$;
