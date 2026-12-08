-- Keep the existing Way ID format and identities. New serials continue from
-- the highest issued number for the pickup day and original merchant.
create or replace function private.be_existing_delivery_way_id(p_pickup_id text, p_parcel_sequence integer)
returns text
language sql stable
set search_path = pg_catalog, pg_temp
as $$
  select coalesce(
    (select a.canonical_way_id from public.be_delivery_way_id_aliases_v33 a
      where upper(a.pickup_id) = upper(btrim(p_pickup_id)) and a.parcel_sequence = p_parcel_sequence
      order by a.updated_at desc nulls last, a.alias_way_id limit 1),
    (select r.delivery_way_id from public.be_delivery_way_id_registry r
      where r.pickup_id = upper(btrim(p_pickup_id)) and r.parcel_sequence = p_parcel_sequence),
    (select nullif(upper(btrim(v.delivery_way_id)), '') from public.be_pickup_parcel_verifications v
      where upper(v.pickup_id) = upper(btrim(p_pickup_id)) and v.parcel_sequence = p_parcel_sequence
        and nullif(btrim(v.delivery_way_id), '') is not null
        and upper(v.delivery_way_id) not like 'TQR-%'
      order by v.updated_at desc nulls last, v.created_at desc nulls last, v.id limit 1),
    (select nullif(upper(btrim(d.delivery_way_id)), '') from public.be_data_entry_parcel_details d
      where d.pickup_id = upper(btrim(p_pickup_id)) and d.parcel_sequence = p_parcel_sequence)
  );
$$;
revoke all on function private.be_existing_delivery_way_id(text, integer) from public, anon, authenticated;

create or replace function private.be_pickup_proof_reference(p_pickup_id text, p_parcel_sequence integer)
returns text
language sql stable
set search_path = pg_catalog, pg_temp
as $$
  select coalesce(
    private.be_existing_delivery_way_id(p_pickup_id, p_parcel_sequence),
    'TQR-' || upper(btrim(p_pickup_id)) || '-' || p_parcel_sequence::text
  );
$$;
revoke all on function private.be_pickup_proof_reference(text, integer) from public, anon, authenticated;

create or replace function private.be_allocate_merchant_delivery_way_id(
  p_pickup_id text, p_parcel_sequence integer, p_original_merchant text
)
returns text
language plpgsql
set search_path = pg_catalog, pg_temp
as $$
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

  -- One lock per pickup day keeps mixed-merchant batches from taking locks
  -- in conflicting merchant order. The counter itself is scoped to the stem.
  perform pg_advisory_xact_lock(hashtextextended('BE_DELIVERY_DAILY:' || v_day, 0));
  v_existing := private.be_existing_delivery_way_id(v_pickup, p_parcel_sequence);
  if v_existing is not null then return v_existing; end if;

  v_pattern := '^' || v_stem || '([0-9]{3,4})$';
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
  where history.way_id like v_stem || '%';

  if v_next > 9999 then
    raise exception 'DAILY_DELIVERY_ID_CAPACITY_REACHED: %', v_stem using errcode = '54000';
  end if;
  v_id := v_stem || lpad(v_next::text, 4, '0');
  insert into public.be_delivery_way_id_registry (delivery_way_id, pickup_id, parcel_sequence)
  values (v_id, v_pickup, p_parcel_sequence);
  return v_id;
end;
$$;
revoke all on function private.be_allocate_merchant_delivery_way_id(text, integer, text) from public, anon, authenticated;

create or replace function public.be_allocate_delivery_way_id_legacy_v33(p_pickup_id text, p_parcel_sequence integer)
returns text
language sql security definer
set search_path = pg_catalog, pg_temp
as $$
  select private.be_allocate_merchant_delivery_way_id(p_pickup_id, p_parcel_sequence, null);
$$;

-- The application uses the guarded registration and rider mutation RPCs.
revoke execute on function public.be_allocate_delivery_way_id_legacy_v33(text, integer) from public, anon, authenticated;
revoke execute on function public.be_allocate_delivery_way_id(text, integer) from public, anon, authenticated;

do $migration$
declare
  v_definition text;
  v_before text;
  v_after text;
begin
  -- A consolidated import without a pre-issued Way ID uses its validated
  -- original merchant. The next save layer sees the same registry entry.
  v_definition := pg_get_functiondef('public.be_data_entry_financial_v2_save_legacy_v33(jsonb)'::regprocedure);
  v_before := 'v_delivery_way_id := public.be_allocate_delivery_way_id(v_pickup_id,v_sequence);';
  v_after := 'v_delivery_way_id := private.be_allocate_merchant_delivery_way_id(v_pickup_id,v_sequence,upper(nullif(btrim(v_payload->>''merchant_id''),'''')));';
  if strpos(v_definition, v_before) = 0 then raise exception 'Unexpected registration allocator'; end if;
  execute replace(v_definition, v_before, v_after);

  -- Rider evidence uses a temporary pickup reference until registration.
  -- Share the registration pickup lock so a retry cannot restore a temporary
  -- reference after the official ID is committed.
  v_definition := pg_get_functiondef('public.be_rider_upsert_parcel_proof(text,integer,numeric,text,text,text,text,text,text,text)'::regprocedure);
  v_before := $old$  v_delivery_way_id := coalesce(
    nullif(btrim(p_delivery_way_id), ''),
    public.be_allocate_delivery_way_id(btrim(p_pickup_id), p_parcel_sequence)
  );$old$;
  v_after := $new$  perform pg_advisory_xact_lock(hashtextextended('WAYBILL:' || upper(btrim(p_pickup_id)), 0));
  v_delivery_way_id := private.be_pickup_proof_reference(p_pickup_id, p_parcel_sequence);$new$;
  if strpos(v_definition, v_before) = 0 then raise exception 'Unexpected rider proof mutation'; end if;
  execute replace(v_definition, v_before, v_after);

  v_definition := pg_get_functiondef('public.be_pickup_parcel_capture_save(jsonb)'::regprocedure);
  v_before := '  -- Existing verification IDs are authoritative, including pre-registry saves.';
  if strpos(v_definition, v_before) = 0 then raise exception 'Unexpected pickup capture mutation'; end if;
  v_definition := replace(v_definition, v_before,
    '  perform pg_advisory_xact_lock(hashtextextended(''WAYBILL:'' || upper(v_pickup), 0));');
  v_before := 'v_delivery:=public.be_allocate_delivery_way_id(v_pickup,v_seq);';
  if strpos(v_definition, v_before) = 0 then raise exception 'Unexpected pickup capture allocator'; end if;
  execute replace(v_definition, v_before, 'v_delivery:=private.be_pickup_proof_reference(v_pickup,v_seq);');

  v_definition := replace(pg_get_functiondef('public.be_rider_record_rejected_bulk_photo(jsonb)'::regprocedure), chr(13), '');
  v_before := $old$  v_delivery_way_id := public.be_allocate_delivery_way_id(
    v_pickup_id,
    v_sequence
  );$old$;
  v_after := $new$  perform pg_advisory_xact_lock(hashtextextended('WAYBILL:' || upper(v_pickup_id), 0));
  v_delivery_way_id := private.be_pickup_proof_reference(v_pickup_id, v_sequence);$new$;
  if strpos(v_definition, v_before) = 0 then raise exception 'Unexpected rejected photo mutation'; end if;
  execute replace(v_definition, v_before, v_after);

  -- Returning a validation error or a dry-run result must roll back any
  -- allocation, alias, or location write performed by the save pipeline.
  v_definition := pg_get_functiondef('public.be_data_entry_financial_v2_save(jsonb)'::regprocedure);
  v_before := 'v_result := public.be_data_entry_save_before_handoff(p_payload);';
  v_after := $body$
  begin
    v_result := public.be_data_entry_save_before_handoff(p_payload);
    if not coalesce((v_result->>'ok')::boolean, false)
       or not coalesce((v_result->>'persisted')::boolean, false) then
      raise sqlstate 'PBE01';
    end if;
  exception when sqlstate 'PBE01' then
    return v_result;
  end;
$body$;
  if strpos(v_definition, v_before) = 0 then raise exception 'Unexpected registration write wrapper'; end if;
  v_definition := replace(v_definition, v_before, v_after);
  v_before := '  return v_result;';
  v_after := $body$
  if not coalesce((v_result->>'idempotent_replay')::boolean, false) then
    -- Only newly created temporary references are replaced. Historical
    -- delivery IDs, tracking labels and settlement records stay intact.
    update public.be_pickup_parcel_verifications v
    set delivery_way_id = v_result->>'canonical_way_id',
        tracking_no = case when v.tracking_no = v.delivery_way_id then v_result->>'canonical_way_id' else v.tracking_no end
    where v.pickup_id = upper(btrim(p_payload->>'pickup_id'))
      and v.parcel_sequence = (p_payload->>'parcel_sequence')::integer
      and v.delivery_way_id = 'TQR-' || upper(btrim(p_payload->>'pickup_id')) || '-' || v.parcel_sequence::text;

    update public.be_portal_cargo_events e
    set delivery_way_id = v_result->>'canonical_way_id'
    where e.pickup_id = upper(btrim(p_payload->>'pickup_id'))
      and e.source_table = 'be_pickup_parcel_verifications'
      and e.delivery_way_id = 'TQR-' || upper(btrim(p_payload->>'pickup_id')) || '-' || (p_payload->>'parcel_sequence')::integer::text;
  end if;
  return v_result;$body$;
  -- Match the final return only. The subtransaction returns errors as-is.
  if strpos(v_definition, E'\n  return v_result;\nend;') = 0 then raise exception 'Unexpected registration return'; end if;
  execute replace(v_definition, E'\n  return v_result;\nend;', v_after || E'\nend;');

  -- Queue reads and photo checks return an existing ID when available.
  -- Unsaved rows already have a stable pickup ID and parcel sequence.
  v_definition := pg_get_functiondef('public.be_rider_parcel_verification_queue(text)'::regprocedure);
  v_before := 'public.be_allocate_delivery_way_id(';
  if strpos(v_definition, v_before) = 0 then raise exception 'Unexpected rider verification queue'; end if;
  execute replace(v_definition, v_before, 'private.be_existing_delivery_way_id(');

  v_definition := pg_get_functiondef('public.be_rider_preflight_bulk_photo(jsonb)'::regprocedure);
  if strpos(v_definition, v_before) = 0 then raise exception 'Unexpected rider photo preflight'; end if;
  execute replace(v_definition, v_before, 'private.be_existing_delivery_way_id(');
end
$migration$;

revoke execute on function public.be_data_entry_financial_v2_save_legacy_v33(jsonb) from public, anon, authenticated;

-- Match the bilingual registration master to the existing Yangon tariff keys.
CREATE OR REPLACE FUNCTION public.be_data_entry_destination_key_v17(p_value text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  with normalized as (
    select regexp_replace(
      replace(replace(replace(replace(replace(replace(
        regexp_replace(lower(btrim(normalize(coalesce(p_value,''), NFC))),'(royal[[:space:]]*express|royal|dk[[:space:]]*delivery|npt[[:space:]]*branch|grs)','','g'),
        'မြို့နယ်',''),'မြို့',''),'တိုင်းဒေသကြီး',''),'ပြည်ထောင်စုနယ်မြေ',''),'township',''),'city',''),
      '[[:space:]()（）.,၊။/|·_-]+','','g') as destination_key
  )
  select case destination_key
    when 'northdagon' then 'မြောက်ဒဂုံ'
    when 'dagonmyothitnorth' then 'မြောက်ဒဂုံ'
    when 'ဒဂုံမြို့သစ်မြောက်ပိုင်း' then 'မြောက်ဒဂုံ'
    when 'ဒဂုံသစ်မြောက်ပိုင်း' then 'မြောက်ဒဂုံ'
    when 'southdagon' then 'တောင်ဒဂုံ'
    when 'dagonmyothitsouth' then 'တောင်ဒဂုံ'
    when 'ဒဂုံမြို့သစ်တောင်ပိုင်း' then 'တောင်ဒဂုံ'
    when 'ဒဂုံသစ်တောင်ပိုင်း' then 'တောင်ဒဂုံ'
    when 'eastdagon' then 'အရှေ့ဒဂုံ'
    when 'dagonmyothiteast' then 'အရှေ့ဒဂုံ'
    when 'ဒဂုံမြို့သစ်အရှေ့ပိုင်း' then 'အရှေ့ဒဂုံ'
    when 'ဒဂုံသစ်အရှေ့ပိုင်း' then 'အရှေ့ဒဂုံ'
    when 'dagonseikkan' then 'ဒဂုံဆိပ်ကမ်း'
    when 'dagonmyothitseikkan' then 'ဒဂုံဆိပ်ကမ်း'
    when 'ဒဂုံမြို့သစ်ဆိပ်ကမ်း' then 'ဒဂုံဆိပ်ကမ်း'
    when 'hlaingtharya' then 'လှိုင်သာယာ'
    when 'hlaingtharyar' then 'လှိုင်သာယာ'
    when 'hlaingthaya' then 'လှိုင်သာယာ'
    when 'hlaingthayar' then 'လှိုင်သာယာ'
    when 'hlaingtharyaeast' then 'လှိုင်သာယာ'
    when 'hlaingtharyawest' then 'လှိုင်သာယာ'
    when 'hlaingtharyareast' then 'လှိုင်သာယာ'
    when 'hlaingtharyarwest' then 'လှိုင်သာယာ'
    when 'hlaingthayaeast' then 'လှိုင်သာယာ'
    when 'hlaingthayawest' then 'လှိုင်သာယာ'
    when 'hlaingthayareast' then 'လှိုင်သာယာ'
    when 'hlaingthayarwest' then 'လှိုင်သာယာ'
    when 'kyimyindaing' then 'ကြည့်မြင်တိုင်'
    when 'kyeemyindaing' then 'ကြည့်မြင်တိုင်'
    when 'kyimyindine' then 'ကြည့်မြင်တိုင်'
    when 'kyeemyindine' then 'ကြည့်မြင်တိုင်'
    when 'mingalataungnyunt' then 'မင်္ဂလာတောင်ညွန့်'
    when 'mingalartaungnyunt' then 'မင်္ဂလာတောင်ညွန့်'
    when 'minglartaungnyunt' then 'မင်္ဂလာတောင်ညွန့်'
    when 'လှိုင်သာယာအရှေ့' then 'လှိုင်သာယာ'
    when 'လှိုင်သာယာအနောက်' then 'လှိုင်သာယာ'
    when 'alohn' then 'အလုံ'
    when 'tarmwe' then 'တာမွေ'
    when 'botataung' then 'ဗိုလ်တထောင်'
    when 'mayangon' then 'မရမ်းကုန်း'
    when 'shwepyitha' then 'ရွှေပြည်သာ'
    when 'insein' then 'အင်းစိန်'
    when 'mingaladon' then 'မင်္ဂလာဒုံ'
    when 'northokkalapa' then 'မြောက်ဥက္ကလာပ'
    when 'kamayut' then 'ကမာရွတ်'
    when 'hlaing' then 'လှိုင်'
    when 'mayangone' then 'မရမ်းကုန်း'
    when 'thingangyun' then 'သင်္ဃန်းကျွန်း'
    when 'yankin' then 'ရန်ကင်း'
    when 'southokkalapa' then 'တောင်ဥက္ကလာပ'
    when 'sanchaung' then 'စမ်းချောင်း'
    when 'ahlone' then 'အလုံ'
    when 'lanmadaw' then 'လမ်းမတော်'
    when 'pabedan' then 'ပန်းဘဲတန်း'
    when 'latha' then 'လသာ'
    when 'botahtaung' then 'ဗိုလ်တထောင်'
    when 'pazundaung' then 'ပုဇွန်တောင်'
    when 'kyauktada' then 'ကျောက်တံတား'
    when 'dagon' then 'ဒဂုံ'
    when 'bahan' then 'ဗဟန်း'
    when 'tamwe' then 'တာမွေ'
    when 'thaketa' then 'သာကေတ'
    when 'dawbon' then 'ဒေါပုံ'
    when 'shwepyithar' then 'ရွှေပြည်သာ'
    else destination_key
  end from normalized;
$function$;
