-- Recover unused daily serials only from safely deleted registrations.
-- The old full Way ID and original archive are retained for audit; the new
-- reservation must have a distinct merchant stem and no previous history.
ALTER TABLE private.be_removed_data_entry_registrations
  ADD COLUMN IF NOT EXISTS serial_reassigned_at timestamptz,
  ADD COLUMN IF NOT EXISTS serial_reassigned_way_id text,
  ADD COLUMN IF NOT EXISTS serial_reassigned_pickup_id text,
  ADD COLUMN IF NOT EXISTS serial_reassigned_parcel_sequence integer;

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
  v_old text;
  v_candidate record;
begin
  if v_pickup is null or coalesce(p_parcel_sequence, 0) < 1 then
    raise exception 'pickup_id and a positive parcel_sequence are required';
  end if;
  -- Preserve valid historical lookup behavior while serializing reuse of
  -- canonical reservations (including a retry in the deleted pickup slot).
  v_existing := private.be_existing_delivery_way_id(v_pickup, p_parcel_sequence);
  if v_existing is not null then
    v_day := substring(v_existing from '^D[0-9]{4}');
    if v_day is null then return v_existing; end if;
    perform pg_advisory_xact_lock(hashtextextended('BE_DELIVERY_DAILY:' || v_day,0));
    v_existing := private.be_existing_delivery_way_id(v_pickup,p_parcel_sequence);
    if v_existing is not null then return v_existing; end if;
  end if;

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

  -- Reclaim only a voided, unpublished serial from the same actual pickup date.
  -- Retain the old full Way ID in the removal archive; never reuse that
  -- identity under the same merchant or attach its old audit records.
  for v_candidate in
    select a.id as archive_id,r.delivery_way_id,r.pickup_id,r.parcel_sequence,
           substring(r.delivery_way_id from v_pattern)::integer as serial
    from private.be_removed_data_entry_registrations a
    join public.be_delivery_way_id_registry r
      on r.delivery_way_id=a.delivery_way_id and r.pickup_id=a.pickup_id
      and r.parcel_sequence=a.parcel_sequence
    join public.be_portal_pickup_requests old_pickup on old_pickup.pickup_id=r.pickup_id
    join public.be_portal_pickup_requests new_pickup on new_pickup.pickup_id=v_pickup
    where a.serial_reassigned_at is null and r.created_at<=a.removed_at
      and old_pickup.pickup_date=new_pickup.pickup_date
      and r.delivery_way_id ~ v_pattern
      and substring(r.delivery_way_id from v_pattern)::integer between 1 and 9999
      and r.delivery_way_id <> v_stem||lpad(substring(r.delivery_way_id from v_pattern)::integer::text,4,'0')
    order by serial,a.removed_at desc
  loop
    v_old:=v_candidate.delivery_way_id;
    v_id:=v_stem||lpad(v_candidate.serial::text,4,'0');
    -- A subsequently recreated, printed, scanned, reviewed or evidence-linked
    -- Way is not releasable, even when an older removal archive exists.
    if exists(select 1 from public.be_delivery_way_id_aliases_v33 a where a.canonical_way_id=v_old or a.alias_way_id=v_old or (a.pickup_id=v_candidate.pickup_id and a.parcel_sequence=v_candidate.parcel_sequence))
       or exists(select 1 from public.be_pickup_parcel_verifications a where a.delivery_way_id=v_old or (a.pickup_id=v_candidate.pickup_id and a.parcel_sequence=v_candidate.parcel_sequence))
       or exists(select 1 from public.be_data_entry_parcel_details a where a.delivery_way_id=v_old or (a.pickup_id=v_candidate.pickup_id and a.parcel_sequence=v_candidate.parcel_sequence))
       or exists(select 1 from public.be_data_entry_register_rows a where a.delivery_way_id=v_old)
       or exists(select 1 from public.be_data_entry_pending_drafts a where a.pickup_id=v_candidate.pickup_id and a.parcel_sequence=v_candidate.parcel_sequence)
       or exists(select 1 from public.be_portal_cargo_events a where a.delivery_way_id=v_old or a.deliver_way_id=v_old or a.waybill_no=v_old or a.tracking_no=v_old or a.tracking_number=v_old)
       or exists(select 1 from public.be_delivery_location_registry a where a.delivery_way_id=v_old)
       or exists(select 1 from public.be_waybill_ledger a where a.delivery_way_id=v_old or a.waybill_no=v_old or a.tracking_no=v_old)
       or exists(select 1 from public.parcels a where a.way_id=v_old or a.tracking_code=v_old)
       or exists(select 1 from public.shipments a where a.way_id=v_old or a.tracking_no=v_old or a.waybill_id::text=v_old)
       or exists(select 1 from public.be_v32_parcels a where a.waybill_no=v_old)
       or exists(select 1 from public.be_data_entry_waybills a where a.waybill_no=v_old)
       or exists(select 1 from public.be_waybill_print_audit a where a.waybill_no=v_old)
       or exists(select 1 from public.be_waybill_print_audit_v23 a where a.waybill_no=v_old)
       or exists(select 1 from public.be_waybill_print_audit_v25 a where a.waybill_no=v_old)
       or exists(select 1 from public.be_waybill_print_audit_v38 a where a.waybill_no=v_old)
       or exists(select 1 from public.be_waybill_print_events a where a.waybill_no=v_old)
       or exists(select 1 from public.be_print_audit_logs a where a.waybill_no=v_old)
       or exists(select 1 from public.be_warehouse_scan_events a where a.waybill_no=v_old)
       or exists(select 1 from public.be_warehouse_scans a where a.waybill_no=v_old or a.tracking_number=v_old)
       or exists(select 1 from public.be_v32_warehouse_scans a where a.waybill_no=v_old)
       or exists(select 1 from public.warehouse_scans a where a.tracking_no=v_old)
       or exists(select 1 from public.be_warehouse_inventory a where a.delivery_way_id=v_old or a.way_id=v_old or a.waybill_no=v_old or a.tracking_no=v_old)
       or exists(select 1 from public.be_warehouse_inventory_rows a where a.way_id=v_old)
       or exists(select 1 from public.be_delivery_attempt_events_v39 a where a.delivery_way_id=v_old)
       or exists(select 1 from public.be_delivery_attempt_state_v39 a where a.delivery_way_id=v_old)
       or exists(select 1 from public.be_wayplan_membership_v40 a where a.delivery_way_id=v_old)
       or exists(select 1 from public.be_wayplan_dispatch_stops a where a.delivery_way_id=v_old or a.waybill_no=v_old)
       or exists(select 1 from public.be_journal_lines a where a.source_reference=v_old)
       or exists(select 1 from public.be_finance_settlement_batch_items_v3 a where a.delivery_way_id=v_old)
       or exists(select 1 from public.be_finance_settlement_disputes_v3 a where a.delivery_way_id=v_old)
       or exists(select 1 from public.be_finance_settlement_parcel_control_v3 a where a.delivery_way_id=v_old)
       or exists(select 1 from public.be_finance_calculation_projection_v4 a where a.delivery_way_id=v_old)
       or exists(select 1 from public.be_finance_cod_settlements_v48 a where a.delivery_way_id=v_old)
       or exists(select 1 from public.be_cod_settlements a where a.delivery_way_id=v_old or a.waybill_no=v_old)
       or exists(select 1 from private.be_way_pickup_advances a where a.delivery_way_id=v_old)
       or exists(select 1 from private.be_way_cod_verified a where a.delivery_way_id=v_old)
       or exists(select 1 from private.be_ground_settlement_confirmations_v1 a where a.delivery_way_id=v_old)
       or exists(select 1 from private.be_third_party_way_settlements a where a.delivery_way_id=v_old)
       or exists(select 1 from public.be_finance_predispatch_reviews_v1 a where a.delivery_way_id=v_old and (a.finance_required is distinct from false or upper(coalesce(a.finance_status,''))<>'AUTO_APPROVED' or a.reviewed_at is not null or a.reviewed_by is not null))
    then continue; end if;

    -- Check both the daily suffix namespace and the target full identity.
    -- Keep historical deleted full IDs permanently unavailable for recycling.
    if exists(
      select 1 from (
        select delivery_way_id as way_id from public.be_delivery_way_id_registry
        union all select canonical_way_id from public.be_delivery_way_id_aliases_v33
        union all select alias_way_id from public.be_delivery_way_id_aliases_v33
        union all select delivery_way_id from public.be_pickup_parcel_verifications
        union all select delivery_way_id from public.be_data_entry_register_rows
        union all select delivery_way_id from public.be_data_entry_parcel_details
        union all select delivery_way_id from public.be_portal_cargo_events
        union all select deliver_way_id from public.be_portal_cargo_events
        union all select delivery_way_id from public.be_waybill_ledger
        union all select way_id from public.parcels
        union all select way_id from public.shipments
      ) h where upper(btrim(h.way_id))<>v_old
        and substring(upper(btrim(h.way_id)) from v_pattern)::integer=v_candidate.serial
    ) or exists(select 1 from private.be_removed_data_entry_registrations a where a.delivery_way_id=v_id)
      or exists(select 1 from public.be_delivery_address_history a where a.delivery_way_id=v_id)
      or exists(select 1 from public.be_parcel_financial_audit_v2 a where a.way_id=v_id)
      or exists(select 1 from public.be_finance_predispatch_reviews_v1 a where a.delivery_way_id=v_id)
    then continue; end if;

    -- The daily advisory lock covers both old and new allocations, including
    -- repeat requests. Change only the unused reservation; no parcel records.
    update public.be_delivery_way_id_registry
      set delivery_way_id=v_id,pickup_id=v_pickup,parcel_sequence=p_parcel_sequence,created_at=now()
      where delivery_way_id=v_old and pickup_id=v_candidate.pickup_id
        and parcel_sequence=v_candidate.parcel_sequence;
    if not found then continue; end if;
    update private.be_removed_data_entry_registrations
      set serial_reassigned_at=now(),serial_reassigned_way_id=v_id,
          serial_reassigned_pickup_id=v_pickup,serial_reassigned_parcel_sequence=p_parcel_sequence
      where id=v_candidate.archive_id and serial_reassigned_at is null;
    if not found then raise exception 'Serial recovery archive changed; retry registration' using errcode='40001';end if;
    return v_id;
  end loop;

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

DO $migration$
DECLARE
  v_def text := pg_get_functiondef('public.be_data_entry_save_before_handoff(jsonb)'::regprocedure);
  v_anchor text := $anchor$  IF v_pickup ~ '-(BBB|BLK)-' AND v_source ~ '^D[0-9]{4}-[A-Z0-9]+-[0-9]+$' AND v_temp IS NOT NULL AND v_source<>v_temp THEN$anchor$;
BEGIN
  IF position('RETIRED_DELIVERY_WAY_ID' in v_def)>0 OR position(v_anchor in v_def)=0 THEN
    RAISE EXCEPTION 'Registration save function changed; review migration';
  END IF;
  EXECUTE replace(v_def,v_anchor,$guard$  IF v_source IS NOT NULL AND EXISTS (
    SELECT 1 FROM private.be_removed_data_entry_registrations a
    WHERE a.delivery_way_id=v_source AND a.serial_reassigned_at IS NOT NULL
  ) THEN
    RETURN jsonb_build_object('ok',false,'persisted',false,'errors',jsonb_build_array(
      jsonb_build_object('code','RETIRED_DELIVERY_WAY_ID','message','This Way ID was removed and its unused serial was reassigned. Use a new registration instead.')));
  END IF;

$guard$||v_anchor);
END
$migration$;
