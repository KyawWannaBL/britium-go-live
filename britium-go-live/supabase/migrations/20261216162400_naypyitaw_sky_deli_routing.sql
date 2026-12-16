-- Route Naypyitaw deliveries to SKY Deli while retaining the Royal and Mandalay tariff schedules.
update public.be_data_entry_tariff_catalog
set provider_code='SKY DELI', original_label='SKY Deli · '||destination_name,
    source_file='naypyitaw_sky_deli_20261216', updated_at=now()
where provider_code='NPT BRANCH' and is_active;

insert into public.be_data_entry_tariff_catalog
(destination_key,destination_name,original_label,standard_rate_mmk,special_rate_mmk,rack_code,provider_code,is_active,source_file,updated_at)
values
 ('အေလာ','အေလာ','SKY Deli · အေလာ (Elar)',6000,null,'4D','SKY DELI',true,'naypyitaw_sky_deli_20261216',now()),
 ('တပ်ကုန်း-sky','တပ်ကုန်း','SKY Deli · တပ်ကုန်း',6000,null,'4D','SKY DELI',true,'naypyitaw_sky_deli_20261216',now()),
 ('လယ်ဝေး-sky','လယ်ဝေး','SKY Deli · လယ်ဝေး',6000,null,'4D','SKY DELI',true,'naypyitaw_sky_deli_20261216',now())
on conflict(destination_key) do nothing;

-- Elar uses the existing Naypyitaw Britium retail tariff; partner charges come from SKY statements.
insert into public.be_parcel_tariffs_v2
(id,township,customer_tier,tariff_zone,tariff_zone_code,base_tariff,included_kg,extra_per_kg,
 commitment_min_ways,commitment_refund_per_way,effective_from,status,note)
select nextval('public.be_parcel_tariffs_v2_id_seq'),'အေလာ',t.customer_tier,t.tariff_zone,t.tariff_zone_code,
       t.base_tariff,t.included_kg,t.extra_per_kg,t.commitment_min_ways,t.commitment_refund_per_way,
       date '2026-12-16','ACTIVE','Elar follows the existing Naypyitaw Britium retail tariff'
from public.be_parcel_tariffs_v2 t
where t.status='ACTIVE' and t.effective_to is null
  and ((t.township='နေပြည်တော်' and t.customer_tier='STANDARD')
       or (t.township='Naypyitaw' and t.customer_tier in ('ROYAL','COMMITMENT')))
  and not exists (select 1 from public.be_parcel_tariffs_v2 e
                  where e.township='အေလာ' and e.customer_tier=t.customer_tier
                    and e.status='ACTIVE' and e.effective_to is null);

CREATE OR REPLACE FUNCTION public.be_data_entry_service_provider_route_v17(p_township text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_key text := public.be_data_entry_destination_key_v17(p_township);
  v_provider_code text;
  v_reason text := 'UNRESOLVED';
  v_destination_name text;
begin

  -- MDY_EXPLICIT_AREA_RATE_V1
  select t.destination_name into v_destination_name
  from public.be_data_entry_tariff_catalog t
  join public.be_data_entry_service_providers p on p.provider_code=t.provider_code and p.is_active
  where t.is_active and t.provider_code='MDY BRANCH'
    and t.source_file='MDY_APPROVED_MANUAL_AREAS_6487f3c1'
    and (public.be_data_entry_destination_key_v17(t.destination_key)=v_key or public.be_data_entry_destination_key_v17(t.destination_name)=v_key)
  limit 1;
  if found then
    return jsonb_build_object('provider_code','MDY BRANCH','reason','MANDALAY_BRANCH_SERVICE_AREA','destination_key',v_key,'matched_destination',v_destination_name,'selection_mode','EXPLICIT_AREA_RATE');
  end if;
  if v_key='' then
    return jsonb_build_object(
      'provider_code',null,
      'reason',v_reason,
      'destination_key',v_key,
      'matched_destination',null
    );
  end if;

  if v_key = any(array[
    'elar','ayelar','ဧလာ','အေလာ','ေအလာ','အေလာelar','ေအလာelar','‌အေလာelar',
    'tatkon','tatkone','တပ်ကုန်း','lewe','leway','လယ်ဝေး',
    'naypyitaw','naypyidaw','နေပြည်တော်',
    'zabuthiri','ဇမ္ဗူသီရိ','pyinmana','ပျဉ်းမနား',
    'zayyarthiri','zeyathiri','ဇေယျာသီရိ',
    'detkhinathiri','dekkhinathiri','ဒက္ခိဏသီရိ',
    'pokebathiri','pobbathiri','ပုဗ္ဗသီရိ',
    'oketarathiri','ottarathiri','ဥတ္တရသီရိ'
  ]) then
    case
      when v_key = any(array['elar','ayelar','ဧလာ','အေလာ','ေအလာ','အေလာelar','ေအလာelar','‌အေလာelar']) then v_key := 'အေလာ';
      when v_key = any(array['tatkon','tatkone','တပ်ကုန်း']) then v_key := 'တပ်ကုန်း-sky';
      when v_key = any(array['lewe','leway','လယ်ဝေး']) then v_key := 'လယ်ဝေး-sky';
      when v_key = any(array['naypyitaw','naypyidaw']) then v_key := 'နေပြည်တော်';
      when v_key = 'zabuthiri' then v_key := 'ဇမ္ဗူသီရိ';
      when v_key = 'pyinmana' then v_key := 'ပျဉ်းမနား';
      when v_key = any(array['zayyarthiri','zeyathiri']) then v_key := 'ဇေယျာသီရိ';
      when v_key = any(array['detkhinathiri','dekkhinathiri']) then v_key := 'ဒက္ခိဏသီရိ';
      when v_key = any(array['pokebathiri','pobbathiri']) then v_key := 'ပုဗ္ဗသီရိ';
      when v_key = any(array['oketarathiri','ottarathiri']) then v_key := 'ဥတ္တရသီရိ';
      else null;
    end case;
    select destination_name into v_destination_name
    from public.be_data_entry_tariff_catalog
    where destination_key=v_key and provider_code='SKY DELI' and is_active;
    return jsonb_build_object('provider_code','SKY DELI','reason','NAYPYITAW_SKY_DELI_SERVICE_AREA',
      'destination_key',v_key,'matched_destination',v_destination_name);
  end if;

  if v_key = any(array[
    'mandalay','မန္တလေး',
    'aungmyaythazan','aungmyaytharzan','အောင်မြေသာစံ',
    'chanayethazan','chanayetharzan','ချမ်းအေးသာစံ',
    'mahaaungmyay','မဟာအောင်မြေ',
    'chanmyathazi','chanmyatharsi','ချမ်းမြသာစည်',
    'pyigyitagon','ပြည်ကြီးတံခွန်',
    'amarapura','အမရပူရ',
    'patheingyi','ပုသိမ်ကြီး'
  ]::text[]) then
    v_provider_code := 'MDY BRANCH';
    v_reason := 'MANDALAY_BRANCH_SERVICE_AREA';
  else
    select t.provider_code,t.destination_name
    into v_provider_code,v_destination_name
    from public.be_data_entry_tariff_catalog t
    join public.be_data_entry_service_providers p
      on p.provider_code=t.provider_code and p.is_active
    where t.is_active
      and (
        public.be_data_entry_destination_key_v17(t.destination_key)=v_key
        or public.be_data_entry_destination_key_v17(t.destination_name)=v_key
      )
    order by case t.provider_code
      when 'BRITIUM' then 0
      when 'NPT BRANCH' then 1
      when 'MDY BRANCH' then 2
      when 'DK DELIVERY' then 3
      when 'ROYAL EXPRESS' then 3
      when 'GRS' then 4
      else 5
    end,t.updated_at desc
    limit 1;

    if v_provider_code='BRITIUM' then
      v_reason := 'EXACT_BRITIUM_ROUTE';
    elsif v_provider_code is not null then
      v_reason := 'EXACT_CONFIGURED_ROUTE';
    else
      v_provider_code := 'ROYAL EXPRESS';
      v_reason := 'OUTSIDE_BRITIUM_SERVICE_AREA';
    end if;
  end if;

  if v_destination_name is null then
    select t.destination_name
    into v_destination_name
    from public.be_data_entry_tariff_catalog t
    where t.is_active and t.provider_code=v_provider_code
      and (
        public.be_data_entry_destination_key_v17(t.destination_key)=v_key
        or public.be_data_entry_destination_key_v17(t.destination_name)=v_key
      )
    order by t.updated_at desc
    limit 1;
  end if;

  return jsonb_build_object(
    'provider_code',v_provider_code,
    'reason',v_reason,
    'destination_key',v_key,
    'matched_destination',v_destination_name
  );
end
$function$
;
CREATE OR REPLACE FUNCTION public.be_data_entry_delivery_route_v26(p_township text, p_item_price numeric DEFAULT NULL::numeric, p_delivery_address text DEFAULT NULL::text, p_requested_provider text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_legacy jsonb := public.be_data_entry_service_provider_route_v17(p_township);
  v_key text := coalesce(v_legacy->>'destination_key','');
  v_legacy_reason text := coalesce(v_legacy->>'reason','UNRESOLVED');
  v_royal_available boolean := (
      upper(coalesce(v_legacy->>'provider_code',''))='ROYAL EXPRESS'
      and (
        nullif(btrim(coalesce(v_legacy->>'matched_destination','')),'') is not null
      )
    ) or upper(btrim(coalesce(p_requested_provider,'')))='ROYAL EXPRESS';
  v_provider text;
  v_region text := 'UNRESOLVED';
  v_mode text := 'UNRESOLVED';
  v_reason text := 'UNRESOLVED';
  v_map_required boolean := false;
  v_station_required boolean := false;
  v_explicit_station boolean := (
    -- EXPLICIT_HIGHWAY_SELECTION_20261022: mirror the Data Entry selector.
    lower(btrim(coalesce(p_township,''))) in ('ဂိတ်ချ','h.terminal drop-off','highway terminal drop-off')
    or upper(btrim(coalesce(p_requested_provider,'')))='H.TERMINAL DROP-OFF'
    or (coalesce(p_item_price,0) <= 0
      and lower(coalesce(p_delivery_address,'')) ~ '(ဂိတ်ချပေးရန်|အဝေးပြေးကားဝင်း|highway bus station|highway station)')
  );
begin
  if not v_explicit_station then
    select c.destination_key into v_key from public.be_data_entry_tariff_catalog c
    where c.provider_code='ROYAL EXPRESS' and c.is_active
      and c.destination_key in ('တောင်ဒဂုံ-royal','အရှေ့ဒဂုံ-royal','မြောက်ဒဂုံ-royal','ဒဂုံဆိပ်ကမ်း-royal')
      and regexp_replace(btrim(c.destination_name),'[[:space:]]+','','g')=regexp_replace(btrim(p_township),'[[:space:]]+','','g');
    if found then
      return jsonb_build_object('provider_code','ROYAL EXPRESS','reason','ROYAL_DAGON_FULL_LABEL','region_code','YANGON','delivery_mode','ROYAL_EXPRESS','map_required',false,'station_required',false,'destination_key',v_key,'matched_destination',p_township,'royal_available',true,'build','DAGON_FULL_LABEL_20261126');
    end if;
    v_key:=coalesce(v_legacy->>'destination_key','');
  end if;
  if v_explicit_station then
    return jsonb_build_object(
      'provider_code','H.TERMINAL DROP-OFF',
      'reason','EXPLICIT_HIGHWAY_STATION_V120',
      'region_code','OUTSIDE_CORE',
      'delivery_mode','HIGHWAY_BUS_STATION',
      'map_required',false,
      'station_required',true,
      'destination_key',v_key,
      'matched_destination',v_legacy->>'matched_destination',
      'royal_available',false,
      'build','EXPLICIT_HIGHWAY_STATION_V120_20260923'
    );
  end if;

  if v_key='' then
    return jsonb_build_object(
      'provider_code',null,'reason',v_reason,'region_code',v_region,
      'delivery_mode',v_mode,'map_required',false,'station_required',false,
      'destination_key',v_key,'matched_destination',null,
      'build','YANGON_DYNAMIC_ZONING_V37_20260915'
    );
  end if;

  if upper(btrim(coalesce(p_requested_provider,'')))='ROYAL EXPRESS'
    and v_key in ('တောင်ဒဂုံ','အရှေ့ဒဂုံ','မြောက်ဒဂုံ','ဒဂုံဆိပ်ကမ်း')
    and exists (select 1 from public.be_data_entry_tariff_catalog c where c.destination_key=v_key||'-royal' and c.provider_code='ROYAL EXPRESS' and c.is_active) then
    return jsonb_build_object('provider_code','ROYAL EXPRESS','reason','EXPLICIT_ROYAL_DAGON','region_code','YANGON','delivery_mode','ROYAL_EXPRESS','map_required',false,'station_required',false,'destination_key',v_key||'-royal','matched_destination',v_key,'royal_available',true,'build','DAGON_PROVIDER_TARIFF_20261126');
  end if;

  if v_key = any(array[
    'dala','ဒလ',
    'seikgyikanaungto','seikkyikanaungto','ဆိပ်ကြီးခနောင်တို'
  ]::text[]) then
    v_provider := 'ROYAL EXPRESS';
    v_region := 'OUTSIDE_CORE';
    v_mode := 'ROYAL_EXPRESS';
    v_reason := 'YANGON_OUT_OF_SCOPE_ROYAL_V37';
    v_map_required := false;
    v_station_required := false;
  elsif v_key = any(array[
    'yangon','rangoon','ရန်ကုန်',
    'thanlyin','syriam','သန်လျင်',
    'thongwa','thone gwa','thone-gwa','သုံးခွ'
  ]::text[]) then
    v_provider := 'BRITIUM'; v_region := 'YANGON';
    v_mode := 'DOORSTEP_MAP'; v_reason := 'EXACT_BRITIUM_ROUTE'; v_map_required := true;
  elsif v_legacy_reason='MANDALAY_BRANCH_SERVICE_AREA' then
    v_provider := 'MDY BRANCH'; v_region := 'MANDALAY';
    v_mode := 'DOORSTEP_MAP'; v_reason := v_legacy_reason; v_map_required := true;
  elsif v_legacy_reason='NAYPYITAW_SKY_DELI_SERVICE_AREA' then
    v_provider := 'SKY DELI'; v_region := 'NAYPYITAW';
    v_mode := 'DOORSTEP_MAP'; v_reason := v_legacy_reason; v_map_required := true;
  elsif v_legacy_reason='EXACT_BRITIUM_ROUTE' then
    v_provider := 'BRITIUM'; v_region := 'YANGON';
    v_mode := 'DOORSTEP_MAP'; v_reason := v_legacy_reason; v_map_required := true;
  else
    v_region := 'OUTSIDE_CORE';
    if coalesce(p_item_price,0)>0
       or btrim(coalesce(p_delivery_address,''))<>''
       or v_royal_available then
      v_provider := 'ROYAL EXPRESS'; v_mode := 'ROYAL_EXPRESS';
      v_reason := case when coalesce(p_item_price,0)>0
        then 'OUTSIDE_CORE_ROYAL_WITH_ITEM_PRICE' else 'OUTSIDE_CORE_ROYAL_DEFAULT' end;
    else
      v_provider := 'H.TERMINAL DROP-OFF'; v_mode := 'HIGHWAY_BUS_STATION';
      v_reason := 'OUTSIDE_CORE_HIGHWAY_STATION'; v_station_required := true;
    end if;
  end if;

  return jsonb_build_object(
    'provider_code',v_provider,'reason',v_reason,'region_code',v_region,
    'delivery_mode',v_mode,'map_required',v_map_required,
    'station_required',v_station_required,'destination_key',v_key,
    'matched_destination',v_legacy->>'matched_destination',
    'royal_available',v_royal_available,
    'build','YANGON_DYNAMIC_ZONING_V37_20260915'
  );
end
$function$
;
do $lookup$
declare
  original text := pg_get_functiondef('public.be_approved_tariff_lookup_key(text)'::regprocedure);
  updated text;
  marker constant text := '-- Prefer exact, township-qualified Royal service-point aliases';
begin
  if strpos(original,'APPROVED:အေလာ')=0 then
    if strpos(original,marker)=0 then
      raise exception 'Unrecognized tariff lookup function';
    end if;
    updated := replace(original,marker,$rule$if regexp_replace(lower(btrim(p_value)), '[[:space:]‌‍]+', '', 'g')
    in ('elar','ayelar','ဧလာ','အေလာ','ေအလာ','အေလာ(elar)','ေအလာ(elar)') then
  return 'APPROVED:အေလာ';
end if;
-- Prefer exact, township-qualified Royal service-point aliases$rule$);
    execute updated;
  end if;
end
$lookup$;

do $verify$
declare
  destination text;
  route jsonb;
  quote jsonb;
begin
  foreach destination in array array['Elar','Aye Lar','အေလာ','လယ်ဝေး','Lewe','Tatkone','တပ်ကုန်း','Naypyitaw','Zabuthiri','Pyinmana','Dekkhinathiri','Pobbathiri','Ottarathiri','Zeyathiri'] loop
    route := public.be_data_entry_delivery_route_v26(destination,100000,'',null);
    if route->>'provider_code' is distinct from 'SKY DELI'
       or route->>'region_code' is distinct from 'NAYPYITAW'
       or route->>'matched_destination' is null then
      raise exception 'SKY Deli route check failed for %: %',destination,route;
    end if;
  end loop;
  quote := public.be_data_entry_financial_quote_v2('KSC','Elar','STANDARD','ITEM_PRICE_PLUS_DECLARED_DELIVERY',100000,6000,null,0,0,0,0,0,1);
  if quote->>'validation_status' is distinct from 'OK' or quote->>'base_tariff' is distinct from '6000' then
    raise exception 'Elar tariff check failed: %',quote;
  end if;
  if (public.be_data_entry_delivery_route_v26('Mandalay',100000,'',null)->>'provider_code') is distinct from 'MDY BRANCH'
    or (public.be_data_entry_delivery_route_v26('Pyinywa',100000,'',null)->>'provider_code') is distinct from 'ROYAL EXPRESS' then
    raise exception 'Existing Mandalay or Royal route check failed';
  end if;
end
$verify$;
