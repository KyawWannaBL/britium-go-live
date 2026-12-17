-- Dagon is Britium's normal last-mile territory. Royal is a parcel-level exception.
-- No historical provider assignment, rate, parcel, or finance data is mutated.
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
    when 'ဒဂုံသစ်ဆိပ်ကမ်း' then 'ဒဂုံဆိပ်ကမ်း'
    when 'ဒဂုံဆိပ်ကမ်းသစ်' then 'ဒဂုံဆိပ်ကမ်း'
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
  -- Dagon's full names are geographic aliases, never an implicit Royal assignment.
  -- The provider-specific Royal tariff is selected only for an explicit request below.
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

  if (upper(btrim(coalesce(p_requested_provider,'')))='ROYAL EXPRESS'
      or (nullif(btrim(coalesce(p_requested_provider,'')),'') is null
          and coalesce(p_township,'') ~* '(^|[[:space:](-])royal([[:space:]_-]*express)?([[:space:])_-]|$)'))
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

  -- Do not assign Royal via the generic address/item-price fallback when the exact destination is excluded.
  -- Known branch/direct routes and explicit highway drop-offs retain the original behavior.
  if v_provider='ROYAL EXPRESS' and v_legacy_reason='ROYAL_OUTSIDE_CONFIRMED_COVERAGE' then
    v_provider:=null; v_mode:='UNRESOLVED'; v_reason:=v_legacy_reason;
    v_royal_available:=false; v_map_required:=false; v_station_required:=false;
  end if;
  return jsonb_build_object(
    'provider_code',v_provider,'reason',v_reason,'region_code',v_region,
    'delivery_mode',v_mode,'map_required',v_map_required,
    'station_required',v_station_required,'destination_key',v_key,
    'matched_destination',v_legacy->>'matched_destination',
    'royal_available', (v_royal_available or (v_key in ('တောင်ဒဂုံ','အရှေ့ဒဂုံ','မြောက်ဒဂုံ','ဒဂုံဆိပ်ကမ်း') and exists(select 1 from public.be_data_entry_tariff_catalog c where c.destination_key=v_key||'-royal' and c.provider_code='ROYAL EXPRESS' and c.is_active))),
    'build','YANGON_DYNAMIC_ZONING_V37_20260915'
  );
end
$function$;
