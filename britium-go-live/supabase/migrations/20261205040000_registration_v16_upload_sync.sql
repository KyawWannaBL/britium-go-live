-- Use the same effective tariff, volumetric factor and active merchant source for upload, quote and save.
create or replace function private.be_registration_volumetric_weight(p_details jsonb)
returns numeric language plpgsql immutable
set search_path = 'pg_catalog','pg_temp'
as $body$
declare
  v_length text := nullif(p_details->>'lengthCm','');
  v_width text := nullif(p_details->>'widthCm','');
  v_height text := nullif(p_details->>'heightCm','');
  v_count text := coalesce(nullif(p_details->>'packageCount',''),'1');
begin
  if v_length is null and v_width is null and v_height is null and v_count='1' then return null; end if;
  if v_length is null or v_width is null or v_height is null
     or v_length !~ '^[0-9]{1,5}([.][0-9]{1,8})?$'
     or v_width !~ '^[0-9]{1,5}([.][0-9]{1,8})?$'
     or v_height !~ '^[0-9]{1,5}([.][0-9]{1,8})?$'
     or v_count !~ '^[1-9][0-9]{0,5}$' then
    raise exception 'Enter positive length, width and height in centimetres and a whole package count.' using errcode='22023';
  end if;
  if least(v_length::numeric,v_width::numeric,v_height::numeric)<=0 then
    raise exception 'Parcel dimensions must be positive.' using errcode='22023';
  end if;
  return v_length::numeric*v_width::numeric*v_height::numeric*v_count::numeric/5000;
end
$body$;
revoke all on function private.be_registration_volumetric_weight(jsonb) from public,anon,authenticated;

create or replace function public.be_resolve_bulk_merchant_name(p_name text)
returns text language sql stable security definer
set search_path = 'pg_catalog','pg_temp'
as $body$
with active_merchants as (
  select upper(btrim(coalesce(nullif(m.merchant_code,''),m.merchant_id))) code,
    normalize(lower(regexp_replace(btrim(coalesce(nullif(m.merchant_name,''),nullif(m.business_name,''),m.sender_name,'')),'[[:space:]]+',' ','g'))) name
  from public.merchant_master m
  where coalesce(m.is_active,true) and coalesce(m.active,true) and not coalesce(m.is_deleted,false)
    and lower(btrim(coalesce(nullif(m.status,''),nullif(m.merchant_status,''),nullif(m.account_status,''),'active'))) in ('active','enabled')
), input as (
  select normalize(lower(regexp_replace(btrim(coalesce(p_name,'')),'[[:space:]]+',' ','g'))) name
), candidates as (
  select distinct a.code from active_merchants a join input i on lower(a.code)=i.name or a.name=i.name
  where i.name<>'' and a.code ~ '^[A-Z][A-Z0-9]{1,4}$' and a.code not in ('BBB','BLK','GEN')
)
select case when count(*)=1 then min(code) end from candidates
$body$;
revoke all on function public.be_resolve_bulk_merchant_name(text) from public,anon;
grant execute on function public.be_resolve_bulk_merchant_name(text) to authenticated;

create or replace function public.be_registration_published_tariffs_v1()
returns jsonb language plpgsql stable security definer
set search_path = 'pg_catalog','pg_temp'
as $body$
begin
  perform public.be_data_entry_require_access_v57('view',false);
  return (
    select coalesce(jsonb_agg(jsonb_build_object('township',t.township,'zone_code',t.tariff_zone_code,
      'customer_tier',t.customer_tier,'base_fee',t.base_tariff,'included_kg',t.included_kg,'extra_per_kg',t.extra_per_kg)
      order by t.township,t.customer_tier,t.id),'[]'::jsonb)
    from public.be_parcel_tariffs_v2 t
    where t.status='ACTIVE' and t.effective_from<=public.be_business_date()
      and (t.effective_to is null or t.effective_to>=public.be_business_date())
  );
end
$body$;
revoke all on function public.be_registration_published_tariffs_v1() from public,anon;
grant execute on function public.be_registration_published_tariffs_v1() to authenticated;

CREATE OR REPLACE FUNCTION public.be_data_entry_financial_v2_calculate(p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
declare
  v_payload jsonb := public.be_normalize_prepaid_input(p_payload);
  v_result jsonb; v_data jsonb; v_reconciled jsonb; v_royal jsonb;
  v_type text := upper(v_payload->>'amount_entry_type');
  v_provider text;
  v_actual numeric;
  v_volumetric numeric;
  v_auto_base boolean;
  v_base bigint;
  v_merchant text := upper(btrim(coalesce(p_payload->>'merchant_id','')));
begin


  if v_merchant in ('BBB','BLK') then
    v_merchant:=public.be_resolve_bulk_merchant_name(v_payload->>'source_merchant_name');
    if v_merchant is null then
      return jsonb_build_object('ok',false,'errors',jsonb_build_array(jsonb_build_object('code','CONSOLIDATED_SOURCE_MERCHANT_REQUIRED','field','source_merchant_name','message','Original merchant "'||coalesce(v_payload->>'source_merchant_name','')||'" needs a unique approved name/code mapping.')));
    end if;
    v_payload:=v_payload||jsonb_build_object('merchant_id',v_merchant,'container_merchant_code',v_merchant);
  end if;
  v_volumetric := private.be_registration_volumetric_weight(v_payload->'collection_pricing_input');
  if v_volumetric is not null then
    if coalesce(v_payload->>'weight_kg','') !~ '^[0-9]+([.][0-9]+)?$'
       or (v_payload->>'weight_kg')::numeric<=0 then
      raise exception 'Enter a positive actual weight for volumetric pricing.' using errcode='22023';
    end if;
    v_actual := (v_payload->>'weight_kg')::numeric;
    v_payload := v_payload || jsonb_build_object('weight_kg', greatest(v_actual,v_volumetric),'cbm_surcharge',0);
  end if;
  v_auto_base := coalesce(v_payload#>'{collection_pricing_input,usePublishedBase}'='true'::jsonb,false)
    and nullif(v_payload->>'delivery_charges','') is null
    and v_type in ('ITEM_PRICE_PLUS_DECLARED_DELIVERY','TOTAL_AMOUNT_INCLUDING_DELIVERY','DELIVERY_CHARGE_ONLY');
  if v_auto_base then
    -- Quote a provisional zero to resolve the same effective base, tier and provider as Save.
    v_result := public.be_data_entry_financial_v2_calculate_v21_legacy(v_payload||jsonb_build_object('delivery_charges',0));
    if not coalesce((v_result->>'ok')::boolean,false) then return v_result; end if;
    v_base := nullif(v_result#>>'{data,base_tariff}','')::bigint;
    if v_base is null or v_base<0 then
      raise exception 'No published base charge was returned for this parcel.' using errcode='22023';
    end if;
    v_payload := v_payload||jsonb_build_object('delivery_charges',v_base);
  end if;
  v_result := public.be_data_entry_financial_v2_calculate_v21_legacy(v_payload);
  if v_auto_base and coalesce((v_result->>'ok')::boolean,false) then
    v_result := jsonb_set(v_result,'{data}',(v_result->'data')||jsonb_build_object('registration_published_base_mmk',v_base));
  end if;
  if v_volumetric is not null and coalesce((v_result->>'ok')::boolean,false) then
    v_result := jsonb_set(v_result,'{data}',(v_result->'data')||jsonb_build_object(
      'weight_kg',v_actual,'registration_volumetric_weight_kg',v_volumetric,
      'registration_billable_weight_kg',ceil(greatest(v_actual,v_volumetric))));
  end if;
  if v_payload->>'container_merchant_code' in ('BBB','BLK') and coalesce((v_result->>'ok')::boolean,false) then
    v_result := jsonb_set(v_result,'{data}',coalesce(v_result->'data','{}'::jsonb)||jsonb_build_object(
      'source_merchant_name',v_payload->>'source_merchant_name','container_merchant_code',v_merchant));
  end if;

  if not coalesce((v_result->>'ok')::boolean,false)
     or v_type not in ('ITEM_PRICE_PLUS_DECLARED_DELIVERY','TOTAL_AMOUNT_INCLUDING_DELIVERY','DELIVERY_CHARGE_ONLY') then
    return v_result;
  end if;
  v_data := coalesce(v_result->'data','{}'::jsonb);
  v_provider := upper(btrim(coalesce(v_data->>'service_provider_code',p_payload->>'service_provider_code','')));
  if v_provider<>'ROYAL EXPRESS' or v_merchant='GSK' then return v_result; end if;

  v_royal := public.be_data_entry_royal_commission_v27(coalesce(nullif(v_data->>'township',''),p_payload->>'township'));
  if not coalesce((v_royal->>'matched')::boolean,false) then
    return v_result||jsonb_build_object(
      'build','DATA_ENTRY_ROYAL_PARTNER_COMMISSION_V27_20260905',
      'warnings',coalesce(v_result->'warnings','[]'::jsonb)||jsonb_build_array(jsonb_build_object(
        'code','ROYAL_COMMISSION_TARIFF_NOT_FOUND',
        'message','The Royal township has no active approved tariff; Britium commission remains zero for review.')),
      'data',v_data||v_royal);
  end if;

  v_reconciled := public.be_reconcile_declared_delivery_v21(
    v_payload->>'merchant_id',v_type,
    coalesce(nullif(btrim(v_payload->>'item_price'),'')::bigint,0),
    coalesce(nullif(btrim(v_payload->>'delivery_charges'),'')::bigint,0),
    coalesce(nullif(v_data->>'backend_calculated_delivery_surcharges','')::bigint,0),
    (v_royal->>'commission_mmk')::bigint,
    coalesce(nullif(btrim(v_payload->>'merchant_payable_charges'),'')::bigint,0),
    coalesce(nullif(btrim(v_payload->>'other_merchant_credits'),'')::bigint,0));

  return v_result||jsonb_build_object(
    'build','DATA_ENTRY_ROYAL_PARTNER_COMMISSION_V27_20260905',
    'data',v_data||v_reconciled||v_royal||jsonb_build_object(
      'royal_partner_tariff_mmk',(v_royal->>'normal_tariff_mmk')::bigint,
      'royal_partner_commission_rate_percent',15,
      'royal_partner_commission_mmk',(v_royal->>'commission_mmk')::bigint,
      'britium_entitlement_rule','ROYAL_PARTNER_NORMAL_TARIFF_15_PERCENT',
      'calculation_version','DECLARED_DELIVERY_RECONCILIATION_ROYAL_V27',
      'validation_message','Ready. Royal Express commission is 15% of the approved normal township tariff and is recorded as Britium entitlement for this way.'));
end
$function$;
