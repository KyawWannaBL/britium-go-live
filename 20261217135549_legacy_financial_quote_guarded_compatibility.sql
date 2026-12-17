-- Legacy financial quote compatibility: retain exact quote arithmetic and flat JSON format.
-- Existing guarded calculator performs the read-only calculation. Retired helpers remain private.
CREATE OR REPLACE FUNCTION private.be_legacy_data_entry_financial_quote_impl_v1(p_merchant_id text, p_township text, p_customer_tier text, p_amount_entry_type text, p_item_price bigint DEFAULT NULL::bigint, p_delivery_charges bigint DEFAULT NULL::bigint, p_merchant_stated_total_amount bigint DEFAULT NULL::bigint, p_additional_customer_charge bigint DEFAULT 0, p_cbm_surcharge bigint DEFAULT 0, p_other_surcharge bigint DEFAULT 0, p_merchant_payable_charges bigint DEFAULT 0, p_other_merchant_credits bigint DEFAULT 0, p_actual_weight_kg numeric DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_tier text := upper(btrim(coalesce(p_customer_tier, 'STANDARD')));
  v_monthly integer := 0;
  v_profile public.be_merchant_financial_profiles_v2%rowtype;
  v_result jsonb;
begin
  if nullif(btrim(coalesce(p_merchant_id,'')), '') is not null then
    select * into v_profile
    from public.be_merchant_financial_profiles_v2 m
    where m.merchant_id = p_merchant_id
      and m.is_active
      and m.effective_from <= public.be_business_date()
      and (m.effective_to is null or m.effective_to >= public.be_business_date())
    order by m.effective_from desc
    limit 1;

    if found then
      v_tier := v_profile.customer_tier;
    end if;

    select count(*)::integer into v_monthly
    from public.parcels p
    where p.merchant_id::text = p_merchant_id
      and date_trunc('month', coalesce(p.created_at, now()) at time zone 'Asia/Yangon')
          = date_trunc('month', public.be_business_date()::timestamp)
      and upper(coalesce(p.status,'')) not in ('CANCELLED','FAILED');
  end if;

  v_result := public.be_calculate_parcel_financial_v2(
    p_township,
    v_tier,
    p_amount_entry_type,
    p_item_price,
    p_delivery_charges,
    p_merchant_stated_total_amount,
    p_additional_customer_charge,
    p_cbm_surcharge,
    p_other_surcharge,
    p_merchant_payable_charges,
    p_other_merchant_credits,
    p_actual_weight_kg,
    v_monthly
  );

  return v_result || jsonb_build_object(
    'resolved_customer_tier', v_tier,
    'backend_monthly_ways', v_monthly,
    'merchant_id', p_merchant_id
  );
end
$function$;
REVOKE ALL ON FUNCTION private.be_legacy_data_entry_financial_quote_impl_v1(text,text,text,text,bigint,bigint,bigint,bigint,bigint,bigint,bigint,bigint,numeric) FROM PUBLIC, anon, authenticated, service_role;
CREATE OR REPLACE FUNCTION public.be_data_entry_financial_v2_calculate(p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
declare
  v_requested_base boolean := coalesce(p_payload#>'{collection_pricing_input,usePublishedBase}'='true'::jsonb,false)
    and nullif(btrim(p_payload->>'delivery_charges'),'') is null
    and upper(btrim(coalesce(p_payload->>'amount_entry_type',''))) in
      ('ITEM_PRICE_PLUS_DECLARED_DELIVERY','TOTAL_AMOUNT_INCLUDING_DELIVERY','DELIVERY_CHARGE_ONLY');
  v_payload jsonb := public.be_normalize_prepaid_input(
    case when v_requested_base then p_payload||jsonb_build_object('delivery_charges',0) else p_payload end);
  v_result jsonb; v_data jsonb; v_reconciled jsonb; v_royal jsonb;
  v_type text := upper(v_payload->>'amount_entry_type');
  v_provider text;
  v_actual numeric;
  v_volumetric numeric;
  v_auto_base boolean;
  v_base bigint;
  v_merchant text := upper(btrim(coalesce(p_payload->>'merchant_id','')));
begin
  -- Legacy quote compatibility is an explicitly authorized read-only route.
  -- Never grant access to the retired calculators or expose their underlying tables.
  if p_payload ? 'legacy_quote_v2' then
    if jsonb_typeof(p_payload->'legacy_quote_v2') is distinct from 'object' then
      raise exception 'LEGACY_QUOTE_INVALID_PAYLOAD' using errcode='22023';
    end if;
    if not coalesce((public.be_data_entry_actor_access_v57('create',false)->>'allowed')::boolean,false) then
      if auth.uid() is null
         or not public.be_tariff_access_allowed(false)
         or public.be_current_role() not in ('finance','finance_manager','finance_user','accountant') then
        raise exception 'LEGACY_QUOTE_PERMISSION_DENIED' using errcode='42501';
      end if;
      perform public.be_finance_assert_internal_v3();
    end if;
    return jsonb_build_object('ok',true,'data',
      private.be_legacy_data_entry_financial_quote_impl_v1(
        (p_payload#>>'{legacy_quote_v2,merchant_id}')::text,
        (p_payload#>>'{legacy_quote_v2,township}')::text,
        (p_payload#>>'{legacy_quote_v2,customer_tier}')::text,
        (p_payload#>>'{legacy_quote_v2,amount_entry_type}')::text,
        (p_payload#>>'{legacy_quote_v2,item_price}')::bigint,
        (p_payload#>>'{legacy_quote_v2,delivery_charges}')::bigint,
        (p_payload#>>'{legacy_quote_v2,merchant_stated_total_amount}')::bigint,
        (p_payload#>>'{legacy_quote_v2,additional_customer_charge}')::bigint,
        (p_payload#>>'{legacy_quote_v2,cbm_surcharge}')::bigint,
        (p_payload#>>'{legacy_quote_v2,other_surcharge}')::bigint,
        (p_payload#>>'{legacy_quote_v2,merchant_payable_charges}')::bigint,
        (p_payload#>>'{legacy_quote_v2,other_merchant_credits}')::bigint,
        (p_payload#>>'{legacy_quote_v2,actual_weight_kg}')::numeric
      ));
  end if;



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
  v_auto_base := v_requested_base;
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

  if not coalesce((v_result->>'ok')::boolean,false) then return v_result; end if;
  v_data := coalesce(v_result->'data','{}'::jsonb);
  v_provider := upper(btrim(coalesce(v_data->>'service_provider_code',p_payload->>'service_provider_code','')));
  if v_provider<>'ROYAL EXPRESS' then return v_result; end if;
  -- Add the signed Royal claim quote to the existing result, without changing contractual COD or posting balances.
  begin
  v_data := v_data || jsonb_build_object('royal_claim_model',private.be_royal_claim_quote_v1(jsonb_build_object(
    'destination',coalesce(nullif(v_data->>'township',''),p_payload->>'township'),
    'merchant_code',v_merchant,
    'item_price',case when p_payload#>>'{collection_pricing_input,royalItemOnly}'='true' then p_payload->>'merchant_stated_total_amount' else coalesce(nullif(nullif(btrim(p_payload->>'item_price'),'-'),'—'),'0') end,
    'weight_kg',v_payload->>'weight_kg',
    'declared_delivery',case when v_auto_base then v_base::text else coalesce(nullif(nullif(btrim(p_payload->>'delivery_charges'),'-'),'—'),'0') end,
    'payment_mode',case when p_payload#>>'{collection_pricing_input,royalItemOnly}'='true' then 'ITEM_PRICE_ONLY' when v_type='EXACT_COLLECTION_AMOUNT' then 'EXACT_COLLECTION'
       when v_type='DELIVERY_CHARGE_ONLY' then 'DELIVERY_CHARGES_ONLY'
       when coalesce(v_payload->>'prepaid_delivery','false')='true' then 'ITEM_PRICE_ONLY'
       else 'AUTOMATIC' end,
    'product_value_required',coalesce(p_payload#>>'{collection_pricing_input,royalItemOnly}','false')<>'true' and v_type='EXACT_COLLECTION_AMOUNT' and coalesce(nullif(p_payload->>'item_price',''),'0')='0'
       and coalesce(nullif(p_payload->>'merchant_stated_total_amount',''),'0')<>'0',
    'outcome','PENDING'
  )));
  exception when others then
    v_data := v_data || jsonb_build_object('royal_claim_model',jsonb_build_object('ok',false,'review_only',true,'review_status','HOLD_CLAIM_CALCULATION_ERROR','posting_allowed',false));
  end;

  if v_type not in ('ITEM_PRICE_PLUS_DECLARED_DELIVERY','TOTAL_AMOUNT_INCLUDING_DELIVERY','DELIVERY_CHARGE_ONLY') or v_merchant='GSK' then
    return jsonb_set(v_result,'{data}',v_data||private.be_royal_quote_terms_20261216(
      coalesce(nullif(v_data->>'township',''),p_payload->>'township'),
      nullif(v_data->>'cod_amount','')::numeric,
      nullif(v_payload->>'item_price','')::numeric,
      nullif(v_payload->>'weight_kg','')::numeric));
  end if;

  v_royal := public.be_data_entry_royal_commission_v27(coalesce(nullif(v_data->>'township',''),p_payload->>'township'));
  if not coalesce((v_royal->>'matched')::boolean,false) then
    return v_result||jsonb_build_object(
      'build','DATA_ENTRY_ROYAL_PARTNER_COMMISSION_V27_20260905',
      'warnings',coalesce(v_result->'warnings','[]'::jsonb)||jsonb_build_array(jsonb_build_object(
        'code','ROYAL_COMMISSION_TARIFF_NOT_FOUND',
        'message','The Royal township has no active approved tariff; Britium commission remains zero for review.')),
      'data',v_data||v_royal||private.be_royal_quote_terms_20261216(coalesce(nullif(v_data->>'township',''),p_payload->>'township'),nullif(v_data->>'cod_amount','')::numeric,nullif(v_payload->>'item_price','')::numeric,nullif(v_payload->>'weight_kg','')::numeric));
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
    'data',v_data||v_reconciled||v_royal||private.be_royal_quote_terms_20261216(coalesce(nullif(v_data->>'township',''),p_payload->>'township'),nullif(coalesce(v_reconciled->>'cod_amount',v_data->>'cod_amount'),'')::numeric,nullif(v_payload->>'item_price','')::numeric,nullif(v_payload->>'weight_kg','')::numeric)||jsonb_build_object(
      'royal_partner_tariff_mmk',(v_royal->>'normal_tariff_mmk')::bigint,
      'royal_partner_commission_rate_percent',15,
      'royal_partner_commission_mmk',(v_royal->>'commission_mmk')::bigint,
      'britium_entitlement_rule','ROYAL_PARTNER_NORMAL_TARIFF_15_PERCENT',
      'calculation_version','DECLARED_DELIVERY_RECONCILIATION_ROYAL_V27',
      'validation_message','Ready. Royal Express commission is 15% of the approved normal township tariff and is recorded as Britium entitlement for this way.'));
end
$function$;
CREATE OR REPLACE FUNCTION public.be_data_entry_financial_quote_v2(p_merchant_id text, p_township text, p_customer_tier text, p_amount_entry_type text, p_item_price bigint DEFAULT NULL::bigint, p_delivery_charges bigint DEFAULT NULL::bigint, p_merchant_stated_total_amount bigint DEFAULT NULL::bigint, p_additional_customer_charge bigint DEFAULT 0, p_cbm_surcharge bigint DEFAULT 0, p_other_surcharge bigint DEFAULT 0, p_merchant_payable_charges bigint DEFAULT 0, p_other_merchant_credits bigint DEFAULT 0, p_actual_weight_kg numeric DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  return public.be_data_entry_financial_v2_calculate(
    jsonb_build_object('legacy_quote_v2', jsonb_build_object(
      'merchant_id', p_merchant_id,
      'township', p_township,
      'customer_tier', p_customer_tier,
      'amount_entry_type', p_amount_entry_type,
      'item_price', p_item_price,
      'delivery_charges', p_delivery_charges,
      'merchant_stated_total_amount', p_merchant_stated_total_amount,
      'additional_customer_charge', p_additional_customer_charge,
      'cbm_surcharge', p_cbm_surcharge,
      'other_surcharge', p_other_surcharge,
      'merchant_payable_charges', p_merchant_payable_charges,
      'other_merchant_credits', p_other_merchant_credits,
      'actual_weight_kg', p_actual_weight_kg
    ))) -> 'data';
end;
$function$;
-- The old write endpoint must retain independent Data Entry update authorization.
CREATE OR REPLACE FUNCTION public.be_data_entry_save_financial_row_v2(p_pickup_id text, p_parcel_sequence integer, p_delivery_way_id text, p_merchant_id text, p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_quote jsonb;
  v_updated integer;
  v_township text := nullif(btrim(p_payload->>'township'), '');
  v_tier text := upper(coalesce(nullif(btrim(p_payload->>'customer_tier'), ''), 'STANDARD'));
  v_type text := upper(coalesce(nullif(btrim(p_payload->>'amount_entry_type'), ''), 'ITEM_PRICE_PLUS_DECLARED_DELIVERY'));
  v_item_price bigint := nullif(p_payload->>'item_price','')::bigint;
  v_delivery_charges bigint := nullif(p_payload->>'delivery_charges','')::bigint;
  v_stated_total bigint := nullif(p_payload->>'merchant_stated_total_amount','')::bigint;
  v_additional bigint := coalesce(nullif(p_payload->>'additional_customer_charge','')::bigint,0);
  v_cbm bigint := coalesce(nullif(p_payload->>'cbm_surcharge','')::bigint,0);
  v_other bigint := coalesce(nullif(p_payload->>'other_surcharge','')::bigint,0);
  v_merchant_charges bigint := coalesce(nullif(p_payload->>'merchant_payable_charges','')::bigint,0);
  v_merchant_credits bigint := coalesce(nullif(p_payload->>'other_merchant_credits','')::bigint,0);
  v_weight numeric := coalesce(nullif(p_payload->>'weight_kg','')::numeric,0);
begin
  perform public.be_data_entry_require_access_v57('update',false);
  if auth.uid() is null then
    raise exception 'Authenticated Data Entry user is required';
  end if;

  if v_type = 'DELIVERY_CHARGE_ONLY' then
    v_item_price := 0;
    v_stated_total := null;
  elsif v_type = 'EXACT_COLLECTION_AMOUNT' then
    v_item_price := null;
    v_delivery_charges := null;
  elsif v_type = 'ITEM_PRICE_ONLY_DELIVERY_PAID_BY_MERCHANT' then
    v_delivery_charges := 0;
    v_stated_total := null;
  elsif v_type = 'TOTAL_AMOUNT_INCLUDING_DELIVERY' then
    v_delivery_charges := null;
  elsif v_type = 'ITEM_PRICE_PLUS_DECLARED_DELIVERY' then
    v_stated_total := null;
  end if;

  v_quote := public.be_data_entry_financial_quote_v2(
    p_merchant_id,
    v_township,
    v_tier,
    v_type,
    v_item_price,
    v_delivery_charges,
    v_stated_total,
    v_additional,
    v_cbm,
    v_other,
    v_merchant_charges,
    v_merchant_credits,
    v_weight
  );

  if v_quote->>'validation_status' = 'ERROR' then
    raise exception 'Financial validation failed: %', v_quote->>'validation_message';
  end if;

  update public.be_data_entry_parcel_details d set
    customer_tier = v_quote->>'resolved_customer_tier',
    amount_entry_type = v_type,
    item_price = v_item_price,
    weight_kg = v_weight,
    delivery_charges = v_delivery_charges,
    merchant_stated_total_amount = v_stated_total,
    additional_customer_charge = v_additional,
    cbm_surcharge = v_cbm,
    other_surcharge = v_other,
    merchant_payable_charges = v_merchant_charges,
    other_merchant_credits = v_merchant_credits,
    surcharge = (v_quote->>'weight_surcharge')::bigint,
    delivery_fee = (v_quote->>'net_system_delivery_charge')::bigint,
    cod_amount = (v_quote->>'cod_amount')::bigint,
    base_tariff = (v_quote->>'base_tariff')::bigint,
    included_kg = (v_quote->>'included_kg')::numeric,
    chargeable_weight_kg = (v_quote->>'chargeable_weight_kg')::numeric,
    extra_kg = (v_quote->>'extra_kg')::numeric,
    weight_surcharge = (v_quote->>'weight_surcharge')::bigint,
    gross_system_delivery_charge = (v_quote->>'gross_system_delivery_charge')::bigint,
    commitment_refund = (v_quote->>'commitment_refund')::bigint,
    net_system_delivery_charge = (v_quote->>'net_system_delivery_charge')::bigint,
    effective_declared_delivery_charge = nullif(v_quote->>'effective_declared_delivery_charge','')::bigint,
    delivery_difference = nullif(v_quote->>'delivery_difference','')::bigint,
    settlement_direction = v_quote->>'settlement_direction',
    merchant_settlement_adjustment = nullif(v_quote->>'merchant_settlement_adjustment','')::bigint,
    merchant_final_settlement_amount = nullif(v_quote->>'merchant_final_settlement_amount','')::bigint,
    financial_validation_status = v_quote->>'validation_status',
    financial_validation_message = v_quote->>'validation_message',
    financial_calculation_version = v_quote->>'calculation_version',
    financial_calculated_at = nullif(v_quote->>'calculated_at','')::timestamptz,
    financial_quote = v_quote,
    updated_at = now()
  where d.pickup_id = p_pickup_id
    and d.parcel_sequence = p_parcel_sequence
    and d.delivery_way_id = p_delivery_way_id;

  get diagnostics v_updated = row_count;
  if v_updated <> 1 then
    raise exception 'Base Data Entry row was not found. Save the recipient row before saving its financial calculation.';
  end if;

  return v_quote || jsonb_build_object(
    'saved',true,
    'delivery_way_id',p_delivery_way_id,
    'actual_collect_written',false
  );
end
$function$;
