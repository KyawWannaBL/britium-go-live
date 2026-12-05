create or replace function public.be_royal_tariff_destination_key_v1(p_name text)
returns text
language sql immutable
set search_path = pg_catalog
as $$
  select case cleaned
    when 'မော်ကျွန်း' then 'မော်လမြိုင်ကျွန်း'
    when 'mawgyun' then 'မော်လမြိုင်ကျွန်း'
    when 'mawlamyinegyun' then 'မော်လမြိုင်ကျွန်း'
    when 'athoke' then 'အသုတ်'
    when 'ahthoke' then 'အသုတ်'
    else cleaned end
  from (select regexp_replace(
    regexp_replace(lower(normalize(btrim(coalesce(p_name,'')))), '[[:space:]()（）.,၊။/|·_​﻿-]+', '', 'g'),
    '(royalexpress|royal|မြို့နယ်|မြို့)+$', ''
  ) as cleaned) k;
$$;

create or replace function public.be_royal_tariff_save_v1(
  p_action text, p_key text, p_name text, p_rate numeric
)
returns jsonb
language plpgsql security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_name text := btrim(regexp_replace(
    regexp_replace(normalize(coalesce(p_name,'')), '[[:space:]​﻿]+', ' ', 'g'),
    '[[:space:]]*([（(][[:space:]]*royal([[:space:]]+express)?[[:space:]]*[)）]|[-[:space:]]+royal([[:space:]]+express)?)[[:space:]]*$', '', 'i'));
  v_normalized text;
  v_key text;
  v_existing text;
  v_saved_name text;
  v_location_count integer;
begin
  if not public.be_tariff_manage_allowed_v1() then
    raise exception 'Tariff editing permission is required.' using errcode='42501';
  end if;
  if p_action is null or p_action not in ('ADD','SAVE','REMOVE') then
    raise exception 'Choose a valid tariff action.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('britium:royal-tariff-catalog', 0));
  if p_action <> 'ADD' then
    select destination_key,destination_name into v_key,v_saved_name
    from public.be_data_entry_tariff_catalog
    where destination_key=p_key and provider_code='ROYAL EXPRESS' for update;
    if not found then raise exception 'Royal Express tariff no longer exists. Refresh the list.'; end if;
  end if;
  if p_action = 'REMOVE' then
    if public.be_current_role() not in ('superadmin','super_admin') then
      raise exception 'Only Super Admin can deactivate a Royal Express tariff.' using errcode='42501';
    end if;
    return public.be_tariff_catalog_manage_v1('ROYAL EXPRESS','REMOVE',v_key,null,null);
  end if;

  v_normalized := public.be_royal_tariff_destination_key_v1(v_name);
  if length(v_normalized)<2 or length(v_name)>160 then
    raise exception 'Enter a destination name of 2–160 characters.';
  end if;
  if p_rate is null or p_rate::text in ('NaN','Infinity','-Infinity')
     or p_rate <= 0 or p_rate <> trunc(p_rate) or p_rate>9007199254740991 then
    raise exception 'Enter the confirmed Royal Express rate as a positive whole number in MMK.';
  end if;

  if p_action='SAVE' and public.be_royal_tariff_destination_key_v1(v_saved_name)<>v_normalized then
    raise exception 'Existing destination names are linked to Finance. Change the rate here or request a destination correction.';
  end if;

  select c.destination_name into v_existing
  from public.be_data_entry_tariff_catalog c
  where c.provider_code='ROYAL EXPRESS' and c.destination_key is distinct from v_key
    and public.be_royal_tariff_destination_key_v1(c.destination_name)=v_normalized
    and (p_action='ADD' or public.be_royal_tariff_destination_key_v1(v_saved_name)<>v_normalized)
  order by c.is_active desc, c.destination_key limit 1;
  if found then raise exception 'A Royal Express tariff already exists for %. Open that row to edit or reactivate it.',v_existing; end if;

  if p_action='ADD' then
    v_key := v_normalized || ' (royal)';
    if v_normalized='အသုတ်' then v_name:='အသုတ်'; end if;
    v_saved_name := v_name || ' (Royal)';
    if public.be_approved_tariff_lookup_key(v_saved_name) is null then
      -- Match a registered township or town. Several wards may share the
      -- same parent township and region, so count places rather than rows.
      select count(*) into v_location_count from (
        select distinct public.be_royal_tariff_destination_key_v1(township),
               lower(btrim(state_region))
        from public.master_locations
        where active is true
          and (public.be_royal_tariff_destination_key_v1(township)=v_normalized
            or public.be_royal_tariff_destination_key_v1(city)=v_normalized)
      ) locations;
      if v_location_count<>1 then
        raise exception 'The destination is missing or ambiguous in the location master. Use the registered town or township name, or ask an administrator to verify the location.';
      end if;
      insert into public.be_tariff_location_alias_v61_7_1(
        normalized_alias,alias_value,location_key,location_kind,canonical_label
      )
      select distinct on (normalized) normalized,label,'APPROVED:'||v_normalized,'TOWNSHIP',v_name
      from (
        select public.be_financial_v2_normalize_township_text_v61_7(label) normalized,label
        from unnest(array[v_name,v_saved_name]) as aliases(label)
      ) a
      order by normalized,label
      on conflict (normalized_alias) do nothing;
      if public.be_approved_tariff_lookup_key(v_saved_name) is distinct from 'APPROVED:'||v_normalized then
        raise exception 'The destination alias conflicts with an existing Finance location.' using errcode='23505';
      end if;
    end if;
  end if;
  return public.be_tariff_catalog_manage_v1('ROYAL EXPRESS',p_action,v_key,v_saved_name,p_rate);
end;
$$;

revoke all on function public.be_royal_tariff_save_v1(text,text,text,numeric) from public,anon;
grant execute on function public.be_royal_tariff_save_v1(text,text,text,numeric) to authenticated;

-- The owner confirmed Kamamaung's Royal Express rate at 5,500 MMK.
-- Keep a dedicated destination identity for the town, distinct from its parent township.
do $kamamaung$
declare
  v_key constant text := 'ကမမောင်း (royal)';
  v_name constant text := 'ကမမောင်းမြို့ (Royal)';
  v_lookup constant text := 'APPROVED:ကမမောင်း';
  v_labels constant text[] := array['ကမမောင်း','ကမမောင်းမြို့','ကမမောင်း မြို့',
    'ကမမောင်း (Royal)','ကမမောင်းမြို့ (Royal)','ကမမောင်း မြို့ (Royal)'];
  v_label text;
  v_saved public.be_data_entry_tariff_catalog%rowtype;
  v_quote jsonb;
begin
  perform pg_advisory_xact_lock(hashtextextended('britium:royal-tariff-catalog', 0));

  insert into public.be_tariff_location_alias_v61_7_1(
    normalized_alias,alias_value,location_key,location_kind,canonical_label
  )
  select distinct on (normalized) normalized,label,v_lookup,'SERVICE_POINT','ကမမောင်းမြို့'
  from (select public.be_financial_v2_normalize_township_text_v61_7(label) normalized,label
        from unnest(v_labels) as aliases(label)) a
  order by normalized,label
  on conflict (normalized_alias) do nothing;

  foreach v_label in array v_labels loop
    if public.be_approved_tariff_lookup_key(v_label) is distinct from v_lookup then
      raise exception 'Kamamaung Finance identity conflicts with an existing location: %',v_label;
    end if;
  end loop;

  if exists (
    select 1 from public.be_data_entry_tariff_catalog
    where provider_code='ROYAL EXPRESS' and destination_key<>v_key
      and public.be_royal_tariff_destination_key_v1(destination_name)='ကမမောင်း'
  ) then
    raise exception 'An existing Kamamaung Royal tariff must be reviewed before creating another row.';
  end if;

  insert into public.be_data_entry_tariff_catalog(
    destination_key,destination_name,original_label,standard_rate_mmk,
    provider_code,rack_code,is_active,source_file
  ) values (v_key,v_name,'ကမမောင်းမြို့',5500,'ROYAL EXPRESS','R',true,'ROYAL_KAMAMAUNG_OWNER_APPROVAL')
  on conflict (destination_key) do nothing
  returning * into v_saved;

  if found then
    insert into public.be_audit_log(action,table_name,record_id,old_values,new_values,performed_by,performed_at)
    values ('ADD','be_data_entry_tariff_catalog',v_key,null,to_jsonb(v_saved),null,now());
  elsif not exists (
    select 1 from public.be_data_entry_tariff_catalog
    where destination_key=v_key and destination_name=v_name and provider_code='ROYAL EXPRESS'
      and is_active and standard_rate_mmk=5500
  ) then
    raise exception 'The existing Kamamaung tariff differs from the approved migration.';
  end if;

  if public.be_data_entry_delivery_route_v19(v_name,null)->>'provider_code' is distinct from 'ROYAL EXPRESS' then
    raise exception 'Kamamaung does not resolve to Royal Express in the live routing rules.';
  end if;

  v_quote := public.be_calculate_parcel_financial_v2(v_name,'STANDARD','EXACT_COLLECTION_AMOUNT',
    p_merchant_stated_total_amount=>10000,p_actual_weight_kg=>3);
  if v_quote->>'validation_status' is distinct from 'OK'
     or (v_quote->>'base_tariff')::numeric is distinct from 5500 then
    raise exception 'Kamamaung Finance quote did not return the approved 5,500 MMK base: %',v_quote->>'validation_message';
  end if;
end;
$kamamaung$;
