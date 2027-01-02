-- Royal Express: share current published carrier rates across merchant tiers.
-- Provider routing, merchant profiles, carrier commission, and saved parcel/finance data are unchanged.
-- Provider-aware Data Entry calculation and unambiguous legacy Finance lookup.


CREATE OR REPLACE FUNCTION private.be_royal_provider_quote_core_v1(p_township text, p_customer_tier text, p_amount_entry_type text, p_item_price bigint DEFAULT NULL::bigint, p_delivery_charges bigint DEFAULT NULL::bigint, p_merchant_stated_total_amount bigint DEFAULT NULL::bigint, p_additional_customer_charge bigint DEFAULT 0, p_cbm_surcharge bigint DEFAULT 0, p_other_surcharge bigint DEFAULT 0, p_merchant_payable_charges bigint DEFAULT 0, p_other_merchant_credits bigint DEFAULT 0, p_actual_weight_kg numeric DEFAULT 0, p_merchant_monthly_ways integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_tariff public.be_parcel_tariffs_v2%rowtype;
  v_tier text := upper(btrim(coalesce(p_customer_tier, '')));
  v_type text := upper(btrim(coalesce(p_amount_entry_type, '')));
  v_messages text[] := array[]::text[];
  v_chargeable numeric(10,3);
  v_extra numeric(10,3);
  v_weight_surcharge bigint;
  v_backend_delivery_surcharges bigint;
  v_customer_delivery_surcharges bigint;
  v_gross bigint;
  v_commitment_refund bigint;
  v_net bigint;
  v_effective bigint;
  v_cod bigint := 0;
  v_difference bigint;
  v_direction text;
  v_adjustment bigint;
  v_merchant_final bigint;
  v_status text;
  v_candidate_count integer := 0;
  v_catalog_count integer;
  v_catalog_key text;
  v_catalog_name text;
  v_catalog_rate bigint;
  v_finance_exact boolean := false;
begin
  if nullif(btrim(coalesce(p_township, '')), '') is null then
    v_messages := array_append(v_messages, 'Township is required.');
  end if;
  if v_tier not in ('STANDARD','ROYAL','COMMITMENT') then
    v_messages := array_append(v_messages, 'A valid backend-resolved customer tier is required.');
  end if;
  if v_type not in (
    'ITEM_PRICE_PLUS_DECLARED_DELIVERY',
    'TOTAL_AMOUNT_INCLUDING_DELIVERY',
    'DELIVERY_CHARGE_ONLY',
    'EXACT_COLLECTION_AMOUNT',
    'OPAQUE_COD_COLLECTION',
    'ITEM_PRICE_ONLY_DELIVERY_PAID_BY_MERCHANT'
  ) then
    v_messages := array_append(v_messages, 'Invalid amount entry type.');
  end if;

  if coalesce(p_additional_customer_charge,0) < 0
     or coalesce(p_cbm_surcharge,0) < 0
     or coalesce(p_other_surcharge,0) < 0
     or coalesce(p_merchant_payable_charges,0) < 0
     or coalesce(p_other_merchant_credits,0) < 0
     or coalesce(p_actual_weight_kg,0) < 0
     or coalesce(p_merchant_monthly_ways,0) < 0
     or (p_item_price is not null and p_item_price < 0)
     or (p_delivery_charges is not null and p_delivery_charges < 0)
     or (p_merchant_stated_total_amount is not null and p_merchant_stated_total_amount < 0) then
    v_messages := array_append(v_messages, 'Financial and weight inputs must be non-negative.');
  end if;

  -- Royal Express pricing is provider-specific, not the merchant's profile tier.
  -- Use the currently published catalog and the approved Royal STANDARD weight terms.
  -- Never substitute an unrelated branch/direct tier.
  select count(*), min(c.destination_key), min(c.destination_name), min(c.standard_rate_mmk)
    into v_catalog_count, v_catalog_key, v_catalog_name, v_catalog_rate
  from public.be_data_entry_tariff_catalog c
  where c.is_active and c.provider_code='ROYAL EXPRESS'
    and c.destination_name=btrim(p_township);
  if v_catalog_count=0 then
  select count(*), min(c.destination_key), min(c.destination_name), min(c.standard_rate_mmk)
    into v_catalog_count, v_catalog_key, v_catalog_name, v_catalog_rate
  from public.be_data_entry_tariff_catalog c
  where c.is_active and c.provider_code='ROYAL EXPRESS'
    and public.be_approved_tariff_lookup_key(c.destination_name)=public.be_approved_tariff_lookup_key(p_township);
  end if;
  if v_catalog_count <> 1 or coalesce(v_catalog_rate,0)<=0 then
    v_messages := array_append(v_messages, 'No unique active approved Royal Express tariff exists for the selected destination.');
  else
    select count(*) into v_candidate_count
    from public.be_parcel_tariffs_v2 t
    where t.status='ACTIVE' and t.customer_tier='STANDARD' and t.tariff_zone_code='ROYAL'
      and t.effective_from<=public.be_business_date()
      and (t.effective_to is null or t.effective_to>=public.be_business_date())
      and t.township=v_catalog_name;
    v_finance_exact := v_candidate_count>0;
    if not v_finance_exact then
    select count(*) into v_candidate_count
    from public.be_parcel_tariffs_v2 t
    where t.status='ACTIVE' and t.customer_tier='STANDARD' and t.tariff_zone_code='ROYAL'
      and t.effective_from<=public.be_business_date()
      and (t.effective_to is null or t.effective_to>=public.be_business_date())
      and public.be_approved_tariff_lookup_key(t.township)=public.be_approved_tariff_lookup_key(p_township);
    end if;
    if v_candidate_count=1 then
      if v_finance_exact then
      select * into strict v_tariff
      from public.be_parcel_tariffs_v2 t
      where t.status='ACTIVE' and t.customer_tier='STANDARD' and t.tariff_zone_code='ROYAL'
        and t.effective_from<=public.be_business_date()
        and (t.effective_to is null or t.effective_to>=public.be_business_date())
        and t.township=v_catalog_name;
      else
      select * into strict v_tariff
      from public.be_parcel_tariffs_v2 t
      where t.status='ACTIVE' and t.customer_tier='STANDARD' and t.tariff_zone_code='ROYAL'
        and t.effective_from<=public.be_business_date()
        and (t.effective_to is null or t.effective_to>=public.be_business_date())
        and public.be_approved_tariff_lookup_key(t.township)=public.be_approved_tariff_lookup_key(p_township);
      end if;
      if v_tariff.base_tariff is distinct from v_catalog_rate or v_tariff.included_kg is null or v_tariff.extra_per_kg is null then
        v_messages := array_append(v_messages,'Royal Express catalog and Finance tariff disagree; tariff administrator review is required.');
      end if;
    elsif v_candidate_count=0 and exists (
      select 1 from public.be_parcel_tariffs_v2 t
      where t.status='ACTIVE' and t.customer_tier='STANDARD' and t.tariff_zone_code<>'ROYAL'
        and t.effective_from<=public.be_business_date()
        and (t.effective_to is null or t.effective_to>=public.be_business_date())
        and public.be_approved_tariff_lookup_key(t.township)=public.be_approved_tariff_lookup_key(p_township)
    ) then
      -- Published Royal catalog overlaps a branch/direct Finance tariff.
      -- Apply existing Royal catalog-sync convention (3kg inclusive, 1700 MMK/kg),
      -- not the overlapping branch's rate or discount.
      v_tariff.township := v_catalog_name;
      v_tariff.tariff_zone := 'Royal Express';
      v_tariff.tariff_zone_code := 'ROYAL';
      v_tariff.base_tariff := v_catalog_rate;
      v_tariff.included_kg := 3;
      v_tariff.extra_per_kg := 1700;
    else
      v_messages := array_append(v_messages,'Royal Express Finance tariff missing or conflicting; tariff administrator review is required.');
    end if;
  end if;
  if cardinality(v_messages)>0 then
    v_tariff.base_tariff := 0;
    v_tariff.included_kg := 0;
    v_tariff.extra_per_kg := 0;
  end if;
  -- There is no published Royal Express commitment-tier discount.
  v_tariff.commitment_min_ways := 0;
  v_tariff.commitment_refund_per_way := 0;

  v_chargeable := ceil(greatest(0::numeric, coalesce(p_actual_weight_kg,0)));
  v_extra := greatest(0::numeric, v_chargeable - coalesce(v_tariff.included_kg,0));
  v_weight_surcharge := public.be_image_tariff_weight_surcharge_v1(v_tariff.tariff_zone_code,v_tariff.township,v_tier,v_chargeable,v_tariff.included_kg,v_tariff.extra_per_kg);
  v_backend_delivery_surcharges := greatest(0::bigint,
    v_weight_surcharge + coalesce(p_cbm_surcharge,0) + coalesce(p_other_surcharge,0));

  -- Receiver-paid collection types add backend-calculated weight/CBM/other
  -- delivery surcharges to the customer's collection. When the merchant pays
  -- delivery, the same surcharge remains Britium entitlement but is recovered
  -- from merchant settlement instead of the receiver.
  -- Merchant-declared delivery is the complete receiver-facing amount.
  -- Backend tariff shortfalls are recovered from merchant settlement.
  v_customer_delivery_surcharges := 0;

  v_gross := greatest(0::bigint, coalesce(v_tariff.base_tariff,0) + v_backend_delivery_surcharges);
  v_commitment_refund := case
    when v_tier = 'COMMITMENT'
      and coalesce(p_merchant_monthly_ways,0) >= coalesce(v_tariff.commitment_min_ways,0)
    then coalesce(v_tariff.commitment_refund_per_way,0)
    else 0
  end;
  v_net := greatest(0::bigint, v_gross - v_commitment_refund);

  case v_type
    when 'ITEM_PRICE_PLUS_DECLARED_DELIVERY' then
      if p_item_price is null then v_messages := array_append(v_messages, 'Item price is required.'); end if;
      if p_delivery_charges is null then v_messages := array_append(v_messages, 'Merchant-declared delivery charge is required.'); end if;
      v_effective := coalesce(p_delivery_charges,0) + v_customer_delivery_surcharges;
      v_cod := coalesce(p_item_price,0) + v_effective + coalesce(p_additional_customer_charge,0);

    when 'TOTAL_AMOUNT_INCLUDING_DELIVERY' then
      if p_item_price is null then v_messages := array_append(v_messages, 'Item price is required.'); end if;
      if p_delivery_charges is null then v_messages := array_append(v_messages, 'Merchant-declared delivery charge is required.'); end if;
      -- Approved business meaning: the operator enters item price and the
      -- merchant-declared delivery amount separately. Mandatory receiver-paid
      -- weight/CBM/other delivery surcharges are then added once.
      v_effective := coalesce(p_delivery_charges,0) + v_customer_delivery_surcharges;
      v_cod := coalesce(p_item_price,0) + v_effective + coalesce(p_additional_customer_charge,0);

    when 'DELIVERY_CHARGE_ONLY' then
      if p_delivery_charges is null then v_messages := array_append(v_messages, 'Merchant-declared delivery charge is required.'); end if;
      v_effective := coalesce(p_delivery_charges,0) + v_customer_delivery_surcharges;
      v_cod := v_effective + coalesce(p_additional_customer_charge,0);

    when 'EXACT_COLLECTION_AMOUNT' then
      if p_merchant_stated_total_amount is null then v_messages := array_append(v_messages, 'Merchant-stated exact collection amount is required.'); end if;
      -- The stated amount is collected exactly. Britium entitlement is not
      -- added to receiver COD; it is deducted from the gross collection when
      -- merchant settlement is calculated.
      v_cod := coalesce(p_merchant_stated_total_amount,0);
      v_effective := null;

    when 'OPAQUE_COD_COLLECTION' then
      if p_merchant_stated_total_amount is null then v_messages := array_append(v_messages, 'Opaque COD gross collection amount is required.'); end if;
      -- Opaque COD follows the same gross-minus-Britium settlement rule as
      -- exact collection: collect the stated gross and deduct the canonical
      -- Britium entitlement to determine the merchant payable amount.
      v_cod := coalesce(p_merchant_stated_total_amount,0);
      v_effective := null;

    when 'ITEM_PRICE_ONLY_DELIVERY_PAID_BY_MERCHANT' then
      if p_item_price is null then v_messages := array_append(v_messages, 'Item price is required.'); end if;
      v_effective := 0;
      v_cod := coalesce(p_item_price,0) + coalesce(p_additional_customer_charge,0);

    else
      null;
  end case;

  if cardinality(v_messages) > 0 then
    v_status := 'ERROR';
    v_direction := 'NO_ADJUSTMENT';
  elsif v_type in ('EXACT_COLLECTION_AMOUNT','OPAQUE_COD_COLLECTION') then
    v_difference := null;
    v_adjustment := -v_net;
    v_merchant_final := v_cod - v_net
      + coalesce(p_other_merchant_credits,0)
      - coalesce(p_merchant_payable_charges,0);
    v_direction := case
      when v_merchant_final > 0 then 'CREDIT_TO_MERCHANT'
      when v_merchant_final < 0 then 'DEDUCT_FROM_MERCHANT'
      else 'NO_ADJUSTMENT'
    end;
    v_status := 'OK';
    v_messages := array[case
      when v_type = 'EXACT_COLLECTION_AMOUNT'
        then 'Ready. Exact receiver collection is preserved and Britium entitlement is deducted from the gross amount for merchant settlement.'
      else 'Ready. Opaque COD gross collection is preserved and Britium entitlement is deducted from the gross amount for merchant settlement.'
    end];
  else
    v_difference := coalesce(v_effective,0) - v_net;
    v_adjustment := v_difference;
    v_direction := case
      when v_difference > 0 then 'CREDIT_TO_MERCHANT'
      when v_difference < 0 then 'DEDUCT_FROM_MERCHANT'
      else 'NO_ADJUSTMENT'
    end;
    v_merchant_final := case
      when v_type = 'DELIVERY_CHARGE_ONLY' then 0
      else coalesce(p_item_price,0)
    end + v_difference
      + coalesce(p_other_merchant_credits,0)
      - coalesce(p_merchant_payable_charges,0);
    v_status := 'OK';
    v_messages := array['Ready. Collection-type ownership rules were applied without hidden-field carryover or duplicate surcharge collection.'];
  end if;

  return jsonb_build_object(
    'tariff_zone', v_tariff.tariff_zone,
    'tariff_zone_code', v_tariff.tariff_zone_code,
    'base_tariff', v_tariff.base_tariff,
    'included_kg', v_tariff.included_kg,
    'extra_per_kg', v_tariff.extra_per_kg,
    'commitment_min_ways', v_tariff.commitment_min_ways,
    'commitment_refund_per_way', v_tariff.commitment_refund_per_way,
    'chargeable_weight_kg', v_chargeable,
    'extra_kg', v_extra,
    'weight_surcharge', v_weight_surcharge,
    'backend_calculated_delivery_surcharges', v_backend_delivery_surcharges,
    'customer_payable_delivery_surcharges', v_customer_delivery_surcharges,
    'gross_system_delivery_charge', v_gross,
    'commitment_refund', v_commitment_refund,
    'net_system_delivery_charge', v_net,
    'britium_delivery_entitlement', v_net,
    'effective_declared_delivery_charge', v_effective,
    'customer_payable_delivery_component', v_effective,
    'cod_amount', v_cod,
    'delivery_difference', v_difference,
    'merchant_settlement_adjustment', v_adjustment,
    'settlement_direction', v_direction,
    'merchant_final_settlement_amount', v_merchant_final,
    'validation_status', v_status,
    'validation_message', array_to_string(v_messages, ' '),
    'calculation_version', 'PARCEL_FINANCIAL_V2_DECLARED_DELIVERY_SETTLEMENT_V61_8_2',
    'tariff_rate_source', 'ROYAL_EXPRESS_PUBLISHED_CARRIER_RATE',
    'tariff_rate_tier', 'STANDARD',
    'royal_catalog_destination_key', v_catalog_key,
    'customer_tier', v_tier,
    'resolved_tariff_township', v_tariff.township,
    'resolved_township_key', public.be_approved_tariff_lookup_key(p_township),
    'calculated_at', now()
  );
end
$function$;

CREATE OR REPLACE FUNCTION private.be_royal_provider_quote_v61_9_0_v1(p_township text, p_customer_tier text, p_amount_entry_type text, p_item_price bigint DEFAULT NULL::bigint, p_delivery_charges bigint DEFAULT NULL::bigint, p_merchant_stated_total_amount bigint DEFAULT NULL::bigint, p_additional_customer_charge bigint DEFAULT 0, p_cbm_surcharge bigint DEFAULT 0, p_other_surcharge bigint DEFAULT 0, p_merchant_payable_charges bigint DEFAULT 0, p_other_merchant_credits bigint DEFAULT 0, p_actual_weight_kg numeric DEFAULT 0, p_merchant_monthly_ways integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_quote jsonb;
  v_type text := upper(btrim(coalesce(p_amount_entry_type,'')));
  v_base bigint := 0;
  v_backend_surcharges bigint := 0;
  v_net bigint := 0;
  v_effective bigint := 0;
  v_cod bigint := 0;
  v_difference bigint := 0;
  v_adjustment bigint := 0;
  v_merchant_final bigint := 0;
  v_direction text := 'NO_ADJUSTMENT';
begin
  v_quote := private.be_royal_provider_quote_core_v1(
    p_township,
    p_customer_tier,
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
    p_merchant_monthly_ways
  );

  if coalesce(v_quote->>'validation_status','ERROR') <> 'ERROR'
     and v_type in (
       'ITEM_PRICE_PLUS_DECLARED_DELIVERY',
       'TOTAL_AMOUNT_INCLUDING_DELIVERY',
       'DELIVERY_CHARGE_ONLY'
     ) then
    v_base := coalesce(nullif(v_quote->>'base_tariff','')::bigint,0);
    v_backend_surcharges := coalesce(nullif(v_quote->>'backend_calculated_delivery_surcharges','')::bigint,0);
    v_net := coalesce(nullif(v_quote->>'net_system_delivery_charge','')::bigint,0);

    v_effective := greatest(coalesce(p_delivery_charges,0), v_base) + v_backend_surcharges;

    v_cod := case
      when v_type = 'DELIVERY_CHARGE_ONLY'
        then v_effective + coalesce(p_additional_customer_charge,0)
      else coalesce(p_item_price,0) + v_effective + coalesce(p_additional_customer_charge,0)
    end;

    v_difference := v_effective - v_net;
    v_adjustment := v_difference;
    v_merchant_final := case
      when v_type = 'DELIVERY_CHARGE_ONLY' then 0
      else coalesce(p_item_price,0)
    end
      + v_difference
      + coalesce(p_other_merchant_credits,0)
      - coalesce(p_merchant_payable_charges,0);

    v_direction := case
      when v_difference > 0 then 'CREDIT_TO_MERCHANT'
      when v_difference < 0 then 'DEDUCT_FROM_MERCHANT'
      else 'NO_ADJUSTMENT'
    end;

    v_quote := v_quote || jsonb_build_object(
      'customer_payable_delivery_surcharges', v_backend_surcharges,
      'effective_declared_delivery_charge', v_effective,
      'customer_payable_delivery_component', v_effective,
      'cod_amount', v_cod,
      'delivery_difference', v_difference,
      'merchant_settlement_adjustment', v_adjustment,
      'settlement_direction', v_direction,
      'merchant_final_settlement_amount', v_merchant_final,
      'validation_message', 'Ready. Receiver collection includes the authoritative township tariff and delivery surcharges; Britium entitlement is separated from merchant settlement.',
      'calculation_version', 'PARCEL_FINANCIAL_V2_RECEIVER_PAID_SYSTEM_DELIVERY_V61_9_0',
      'calculated_at', now()
    );
  end if;

  return v_quote;
end
$function$;

CREATE OR REPLACE FUNCTION private.be_royal_provider_quote_v1(p_township text, p_customer_tier text, p_amount_entry_type text, p_item_price bigint DEFAULT NULL::bigint, p_delivery_charges bigint DEFAULT NULL::bigint, p_merchant_stated_total_amount bigint DEFAULT NULL::bigint, p_additional_customer_charge bigint DEFAULT 0, p_cbm_surcharge bigint DEFAULT 0, p_other_surcharge bigint DEFAULT 0, p_merchant_payable_charges bigint DEFAULT 0, p_other_merchant_credits bigint DEFAULT 0, p_actual_weight_kg numeric DEFAULT 0, p_merchant_monthly_ways integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_quote jsonb;
  v_type text := upper(btrim(coalesce(p_amount_entry_type,'')));
  v_backend_surcharges bigint := 0;
  v_net bigint := 0;
  v_effective bigint := 0;
  v_cod bigint := 0;
  v_difference bigint := 0;
  v_merchant_final bigint := 0;
  v_direction text := 'NO_ADJUSTMENT';
begin
  v_quote := private.be_royal_provider_quote_v61_9_0_v1(
    p_township,
    p_customer_tier,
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
    p_merchant_monthly_ways
  );

  if coalesce(v_quote->>'validation_status','ERROR') <> 'ERROR'
     and v_type in (
       'ITEM_PRICE_PLUS_DECLARED_DELIVERY',
       'TOTAL_AMOUNT_INCLUDING_DELIVERY',
       'DELIVERY_CHARGE_ONLY'
     ) then
    v_backend_surcharges := coalesce(nullif(v_quote->>'backend_calculated_delivery_surcharges','')::bigint,0);
    v_net := coalesce(nullif(v_quote->>'net_system_delivery_charge','')::bigint,0);
    v_effective := coalesce(p_delivery_charges,0) + v_backend_surcharges;

    v_cod := case
      when v_type = 'DELIVERY_CHARGE_ONLY'
        then v_effective + coalesce(p_additional_customer_charge,0)
      else coalesce(p_item_price,0) + v_effective + coalesce(p_additional_customer_charge,0)
    end;

    v_difference := v_effective - v_net;
    v_merchant_final := case
      when v_type = 'DELIVERY_CHARGE_ONLY' then 0
      else coalesce(p_item_price,0)
    end
      + v_difference
      + coalesce(p_other_merchant_credits,0)
      - coalesce(p_merchant_payable_charges,0);

    v_direction := case
      when v_difference > 0 then 'CREDIT_TO_MERCHANT'
      when v_difference < 0 then 'DEDUCT_FROM_MERCHANT'
      else 'NO_ADJUSTMENT'
    end;

    v_quote := v_quote || jsonb_build_object(
      'customer_payable_delivery_surcharges', v_backend_surcharges,
      'effective_declared_delivery_charge', v_effective,
      'customer_payable_delivery_component', v_effective,
      'cod_amount', v_cod,
      'delivery_difference', v_difference,
      'merchant_settlement_adjustment', v_difference,
      'settlement_direction', v_direction,
      'merchant_final_settlement_amount', v_merchant_final,
      'validation_message', 'Ready. Receiver delivery equals the merchant-declared delivery amount plus backend-calculated surcharges. Any tariff shortfall is deducted from merchant settlement.',
      'calculation_version', 'PARCEL_FINANCIAL_V2_RECEIVER_PAID_DECLARED_DELIVERY_V61_9_1',
      'calculated_at', now()
    );
  end if;

  return v_quote;
end
$function$;

CREATE OR REPLACE FUNCTION private.be_data_entry_provider_financial_quote_v1(p_provider text, p_township text, p_customer_tier text, p_amount_entry_type text, p_item_price bigint, p_delivery_charges bigint, p_merchant_stated_total_amount bigint, p_additional_customer_charge bigint, p_cbm_surcharge bigint, p_other_surcharge bigint, p_merchant_payable_charges bigint, p_other_merchant_credits bigint, p_actual_weight_kg numeric, p_merchant_monthly_ways integer)
returns jsonb language sql stable security invoker set search_path to 'public','pg_temp'
as $quote$ select case when upper(btrim(coalesce(p_provider,'')))='ROYAL EXPRESS' then private.be_royal_provider_quote_v1(p_township,p_customer_tier,p_amount_entry_type,p_item_price,p_delivery_charges,p_merchant_stated_total_amount,p_additional_customer_charge,p_cbm_surcharge,p_other_surcharge,p_merchant_payable_charges,p_other_merchant_credits,p_actual_weight_kg,p_merchant_monthly_ways) else public.be_calculate_parcel_financial_v2(p_township,p_customer_tier,p_amount_entry_type,p_item_price,p_delivery_charges,p_merchant_stated_total_amount,p_additional_customer_charge,p_cbm_surcharge,p_other_surcharge,p_merchant_payable_charges,p_other_merchant_credits,p_actual_weight_kg,p_merchant_monthly_ways) end; $quote$;

REVOKE ALL ON FUNCTION private.be_royal_provider_quote_core_v1(text,text,text,bigint,bigint,bigint,bigint,bigint,bigint,bigint,bigint,numeric,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.be_royal_provider_quote_core_v1(text,text,text,bigint,bigint,bigint,bigint,bigint,bigint,bigint,bigint,numeric,integer) TO service_role;
REVOKE ALL ON FUNCTION private.be_royal_provider_quote_v61_9_0_v1(text,text,text,bigint,bigint,bigint,bigint,bigint,bigint,bigint,bigint,numeric,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.be_royal_provider_quote_v61_9_0_v1(text,text,text,bigint,bigint,bigint,bigint,bigint,bigint,bigint,bigint,numeric,integer) TO service_role;
REVOKE ALL ON FUNCTION private.be_royal_provider_quote_v1(text,text,text,bigint,bigint,bigint,bigint,bigint,bigint,bigint,bigint,numeric,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.be_royal_provider_quote_v1(text,text,text,bigint,bigint,bigint,bigint,bigint,bigint,bigint,bigint,numeric,integer) TO service_role;
REVOKE ALL ON FUNCTION private.be_data_entry_provider_financial_quote_v1(text,text,text,text,bigint,bigint,bigint,bigint,bigint,bigint,bigint,bigint,numeric,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.be_data_entry_provider_financial_quote_v1(text,text,text,text,bigint,bigint,bigint,bigint,bigint,bigint,bigint,bigint,numeric,integer) TO service_role;

CREATE OR REPLACE FUNCTION public.be_calculate_parcel_financial_v2_v61_8_2_legacy(p_township text, p_customer_tier text, p_amount_entry_type text, p_item_price bigint DEFAULT NULL::bigint, p_delivery_charges bigint DEFAULT NULL::bigint, p_merchant_stated_total_amount bigint DEFAULT NULL::bigint, p_additional_customer_charge bigint DEFAULT 0, p_cbm_surcharge bigint DEFAULT 0, p_other_surcharge bigint DEFAULT 0, p_merchant_payable_charges bigint DEFAULT 0, p_other_merchant_credits bigint DEFAULT 0, p_actual_weight_kg numeric DEFAULT 0, p_merchant_monthly_ways integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_tariff public.be_parcel_tariffs_v2%rowtype;
  v_tier text := upper(btrim(coalesce(p_customer_tier, '')));
  v_type text := upper(btrim(coalesce(p_amount_entry_type, '')));
  v_messages text[] := array[]::text[];
  v_chargeable numeric(10,3);
  v_extra numeric(10,3);
  v_weight_surcharge bigint;
  v_backend_delivery_surcharges bigint;
  v_customer_delivery_surcharges bigint;
  v_gross bigint;
  v_commitment_refund bigint;
  v_net bigint;
  v_effective bigint;
  v_cod bigint := 0;
  v_difference bigint;
  v_direction text;
  v_adjustment bigint;
  v_merchant_final bigint;
  v_status text;
  v_candidate_count integer := 0;
  v_shape_count integer := 0;
  v_royal_shared boolean := false;
begin
  if nullif(btrim(coalesce(p_township, '')), '') is null then
    v_messages := array_append(v_messages, 'Township is required.');
  end if;
  if v_tier not in ('STANDARD','ROYAL','COMMITMENT') then
    v_messages := array_append(v_messages, 'A valid backend-resolved customer tier is required.');
  end if;
  if v_type not in (
    'ITEM_PRICE_PLUS_DECLARED_DELIVERY',
    'TOTAL_AMOUNT_INCLUDING_DELIVERY',
    'DELIVERY_CHARGE_ONLY',
    'EXACT_COLLECTION_AMOUNT',
    'OPAQUE_COD_COLLECTION',
    'ITEM_PRICE_ONLY_DELIVERY_PAID_BY_MERCHANT'
  ) then
    v_messages := array_append(v_messages, 'Invalid amount entry type.');
  end if;

  if coalesce(p_additional_customer_charge,0) < 0
     or coalesce(p_cbm_surcharge,0) < 0
     or coalesce(p_other_surcharge,0) < 0
     or coalesce(p_merchant_payable_charges,0) < 0
     or coalesce(p_other_merchant_credits,0) < 0
     or coalesce(p_actual_weight_kg,0) < 0
     or coalesce(p_merchant_monthly_ways,0) < 0
     or (p_item_price is not null and p_item_price < 0)
     or (p_delivery_charges is not null and p_delivery_charges < 0)
     or (p_merchant_stated_total_amount is not null and p_merchant_stated_total_amount < 0) then
    v_messages := array_append(v_messages, 'Financial and weight inputs must be non-negative.');
  end if;

  select
    count(*)::integer,
    count(distinct concat_ws(
      '|',
      t.base_tariff::text,
      t.included_kg::text,
      t.extra_per_kg::text,
      t.commitment_min_ways::text,
      t.commitment_refund_per_way::text,
      coalesce(t.tariff_zone,''),
      coalesce(t.tariff_zone_code,'')
    ))::integer
  into v_candidate_count, v_shape_count
  from public.be_parcel_tariffs_v2 t
  where public.be_approved_tariff_lookup_key(t.township) = public.be_approved_tariff_lookup_key(p_township)
    and t.customer_tier = v_tier
    and t.status = 'ACTIVE'
    and t.effective_from <= public.be_business_date()
    and (t.effective_to is null or t.effective_to >= public.be_business_date());

  -- Unambiguous provider-less Finance quotes may inherit the published Royal
  -- STANDARD rate only when the requested tier has no active tariff and no
  -- direct/branch tariff exists for that destination. Explicit routing uses
  -- the separate provider-aware quote, including overlapping destinations.
  if v_candidate_count=0 and v_tier in ('ROYAL','COMMITMENT') then
    select count(*) into v_candidate_count
    from public.be_parcel_tariffs_v2 t
    where t.status='ACTIVE' and t.customer_tier='STANDARD' and t.tariff_zone_code='ROYAL'
      and t.effective_from<=public.be_business_date()
      and (t.effective_to is null or t.effective_to>=public.be_business_date())
      and public.be_approved_tariff_lookup_key(t.township)=public.be_approved_tariff_lookup_key(p_township)
      and 1=(select count(*) from public.be_parcel_tariffs_v2 z where z.status='ACTIVE' and z.customer_tier='STANDARD' and z.tariff_zone_code='ROYAL' and z.effective_from<=public.be_business_date() and (z.effective_to is null or z.effective_to>=public.be_business_date()) and public.be_approved_tariff_lookup_key(z.township)=public.be_approved_tariff_lookup_key(p_township))
      and t.base_tariff = (
        select case when count(*)=1 then min(c.standard_rate_mmk) end
        from public.be_data_entry_tariff_catalog c
        where c.is_active and c.provider_code='ROYAL EXPRESS'
          and public.be_approved_tariff_lookup_key(c.destination_name)=public.be_approved_tariff_lookup_key(p_township)
      )
      and not exists (
        select 1 from public.be_parcel_tariffs_v2 x
        where x.status='ACTIVE' and x.tariff_zone_code is distinct from 'ROYAL'
          and x.effective_from<=public.be_business_date()
          and (x.effective_to is null or x.effective_to>=public.be_business_date())
          and public.be_approved_tariff_lookup_key(x.township)=public.be_approved_tariff_lookup_key(p_township)
      );
    if v_candidate_count=1 then
      select * into strict v_tariff from public.be_parcel_tariffs_v2 t
      where t.status='ACTIVE' and t.customer_tier='STANDARD' and t.tariff_zone_code='ROYAL'
        and t.effective_from<=public.be_business_date()
        and (t.effective_to is null or t.effective_to>=public.be_business_date())
        and public.be_approved_tariff_lookup_key(t.township)=public.be_approved_tariff_lookup_key(p_township);
      v_royal_shared := true;
      v_shape_count := 1;
      v_tariff.commitment_min_ways := 0;
      v_tariff.commitment_refund_per_way := 0;
    elsif v_candidate_count>1 then
      v_shape_count := v_candidate_count;
    end if;
  end if;

  if v_candidate_count = 0 then
    v_messages := array_append(v_messages, 'No active tariff exists for the selected township and customer tier.');
    v_tariff.base_tariff := 0;
    v_tariff.included_kg := 0;
    v_tariff.extra_per_kg := 0;
    v_tariff.commitment_min_ways := 0;
    v_tariff.commitment_refund_per_way := 0;
  elsif v_shape_count <> 1 then
    v_messages := array_append(v_messages, 'Conflicting active tariff configurations exist for the selected township and customer tier.');
    v_tariff.base_tariff := 0;
    v_tariff.included_kg := 0;
    v_tariff.extra_per_kg := 0;
    v_tariff.commitment_min_ways := 0;
    v_tariff.commitment_refund_per_way := 0;
  elsif not v_royal_shared then
    select * into v_tariff
    from public.be_parcel_tariffs_v2 t
    where public.be_approved_tariff_lookup_key(t.township) = public.be_approved_tariff_lookup_key(p_township)
      and t.customer_tier = v_tier
      and t.status = 'ACTIVE'
      and t.effective_from <= public.be_business_date()
      and (t.effective_to is null or t.effective_to >= public.be_business_date())
    order by t.effective_from desc, t.updated_at desc, t.id desc
    limit 1;
  end if;



  -- ROYAL_DAGON_PROVIDER_TARIFF_20261126
  -- Override the base tariff only for the four
  -- explicitly named Royal Express destinations.
  -- Preserve the existing financial validation
  -- and settlement calculation rules.

  IF cardinality(v_messages) = 0 THEN

      IF EXISTS (
          SELECT 1
          FROM public.be_data_entry_tariff_catalog c
          WHERE c.provider_code = 'ROYAL EXPRESS'
            AND c.is_active = true
            AND c.destination_key IN (
                'တောင်ဒဂုံ-royal',
                'အရှေ့ဒဂုံ-royal',
                'မြောက်ဒဂုံ-royal',
                'ဒဂုံဆိပ်ကမ်း-royal'
            )
            AND regexp_replace(
                btrim(c.destination_name),
                '[[:space:]]+', '', 'g'
            ) = regexp_replace(
                btrim(p_township),
                '[[:space:]]+', '', 'g'
            )
      ) THEN

          SELECT c.standard_rate_mmk::bigint
          INTO STRICT v_tariff.base_tariff
          FROM public.be_data_entry_tariff_catalog c
          WHERE c.provider_code = 'ROYAL EXPRESS'
            AND c.is_active = true
            AND c.destination_key IN (
                'တောင်ဒဂုံ-royal',
                'အရှေ့ဒဂုံ-royal',
                'မြောက်ဒဂုံ-royal',
                'ဒဂုံဆိပ်ကမ်း-royal'
            )
            AND regexp_replace(
                btrim(c.destination_name),
                '[[:space:]]+', '', 'g'
            ) = regexp_replace(
                btrim(p_township),
                '[[:space:]]+', '', 'g'
            );

      END IF;

  END IF;

  v_chargeable := ceil(greatest(0::numeric, coalesce(p_actual_weight_kg,0)));
  v_extra := greatest(0::numeric, v_chargeable - coalesce(v_tariff.included_kg,0));
  v_weight_surcharge := public.be_image_tariff_weight_surcharge_v1(v_tariff.tariff_zone_code,v_tariff.township,v_tier,v_chargeable,v_tariff.included_kg,v_tariff.extra_per_kg);
  v_backend_delivery_surcharges := greatest(0::bigint,
    v_weight_surcharge + coalesce(p_cbm_surcharge,0) + coalesce(p_other_surcharge,0));

  -- Receiver-paid collection types add backend-calculated weight/CBM/other
  -- delivery surcharges to the customer's collection. When the merchant pays
  -- delivery, the same surcharge remains Britium entitlement but is recovered
  -- from merchant settlement instead of the receiver.
  -- Merchant-declared delivery is the complete receiver-facing amount.
  -- Backend tariff shortfalls are recovered from merchant settlement.
  v_customer_delivery_surcharges := 0;

  v_gross := greatest(0::bigint, coalesce(v_tariff.base_tariff,0) + v_backend_delivery_surcharges);
  v_commitment_refund := case
    when v_tier = 'COMMITMENT'
      and coalesce(p_merchant_monthly_ways,0) >= coalesce(v_tariff.commitment_min_ways,0)
    then coalesce(v_tariff.commitment_refund_per_way,0)
    else 0
  end;
  v_net := greatest(0::bigint, v_gross - v_commitment_refund);

  case v_type
    when 'ITEM_PRICE_PLUS_DECLARED_DELIVERY' then
      if p_item_price is null then v_messages := array_append(v_messages, 'Item price is required.'); end if;
      if p_delivery_charges is null then v_messages := array_append(v_messages, 'Merchant-declared delivery charge is required.'); end if;
      v_effective := coalesce(p_delivery_charges,0) + v_customer_delivery_surcharges;
      v_cod := coalesce(p_item_price,0) + v_effective + coalesce(p_additional_customer_charge,0);

    when 'TOTAL_AMOUNT_INCLUDING_DELIVERY' then
      if p_item_price is null then v_messages := array_append(v_messages, 'Item price is required.'); end if;
      if p_delivery_charges is null then v_messages := array_append(v_messages, 'Merchant-declared delivery charge is required.'); end if;
      -- Approved business meaning: the operator enters item price and the
      -- merchant-declared delivery amount separately. Mandatory receiver-paid
      -- weight/CBM/other delivery surcharges are then added once.
      v_effective := coalesce(p_delivery_charges,0) + v_customer_delivery_surcharges;
      v_cod := coalesce(p_item_price,0) + v_effective + coalesce(p_additional_customer_charge,0);

    when 'DELIVERY_CHARGE_ONLY' then
      if p_delivery_charges is null then v_messages := array_append(v_messages, 'Merchant-declared delivery charge is required.'); end if;
      v_effective := coalesce(p_delivery_charges,0) + v_customer_delivery_surcharges;
      v_cod := v_effective + coalesce(p_additional_customer_charge,0);

    when 'EXACT_COLLECTION_AMOUNT' then
      if p_merchant_stated_total_amount is null then v_messages := array_append(v_messages, 'Merchant-stated exact collection amount is required.'); end if;
      -- The stated amount is collected exactly. Britium entitlement is not
      -- added to receiver COD; it is deducted from the gross collection when
      -- merchant settlement is calculated.
      v_cod := coalesce(p_merchant_stated_total_amount,0);
      v_effective := null;

    when 'OPAQUE_COD_COLLECTION' then
      if p_merchant_stated_total_amount is null then v_messages := array_append(v_messages, 'Opaque COD gross collection amount is required.'); end if;
      -- Opaque COD follows the same gross-minus-Britium settlement rule as
      -- exact collection: collect the stated gross and deduct the canonical
      -- Britium entitlement to determine the merchant payable amount.
      v_cod := coalesce(p_merchant_stated_total_amount,0);
      v_effective := null;

    when 'ITEM_PRICE_ONLY_DELIVERY_PAID_BY_MERCHANT' then
      if p_item_price is null then v_messages := array_append(v_messages, 'Item price is required.'); end if;
      v_effective := 0;
      v_cod := coalesce(p_item_price,0) + coalesce(p_additional_customer_charge,0);

    else
      null;
  end case;

  if cardinality(v_messages) > 0 then
    v_status := 'ERROR';
    v_direction := 'NO_ADJUSTMENT';
  elsif v_type in ('EXACT_COLLECTION_AMOUNT','OPAQUE_COD_COLLECTION') then
    v_difference := null;
    v_adjustment := -v_net;
    v_merchant_final := v_cod - v_net
      + coalesce(p_other_merchant_credits,0)
      - coalesce(p_merchant_payable_charges,0);
    v_direction := case
      when v_merchant_final > 0 then 'CREDIT_TO_MERCHANT'
      when v_merchant_final < 0 then 'DEDUCT_FROM_MERCHANT'
      else 'NO_ADJUSTMENT'
    end;
    v_status := 'OK';
    v_messages := array[case
      when v_type = 'EXACT_COLLECTION_AMOUNT'
        then 'Ready. Exact receiver collection is preserved and Britium entitlement is deducted from the gross amount for merchant settlement.'
      else 'Ready. Opaque COD gross collection is preserved and Britium entitlement is deducted from the gross amount for merchant settlement.'
    end];
  else
    v_difference := coalesce(v_effective,0) - v_net;
    v_adjustment := v_difference;
    v_direction := case
      when v_difference > 0 then 'CREDIT_TO_MERCHANT'
      when v_difference < 0 then 'DEDUCT_FROM_MERCHANT'
      else 'NO_ADJUSTMENT'
    end;
    v_merchant_final := case
      when v_type = 'DELIVERY_CHARGE_ONLY' then 0
      else coalesce(p_item_price,0)
    end + v_difference
      + coalesce(p_other_merchant_credits,0)
      - coalesce(p_merchant_payable_charges,0);
    v_status := 'OK';
    v_messages := array['Ready. Collection-type ownership rules were applied without hidden-field carryover or duplicate surcharge collection.'];
  end if;

  return jsonb_build_object(
    'tariff_zone', v_tariff.tariff_zone,
    'tariff_zone_code', v_tariff.tariff_zone_code,
    'base_tariff', v_tariff.base_tariff,
    'included_kg', v_tariff.included_kg,
    'extra_per_kg', v_tariff.extra_per_kg,
    'commitment_min_ways', v_tariff.commitment_min_ways,
    'commitment_refund_per_way', v_tariff.commitment_refund_per_way,
    'chargeable_weight_kg', v_chargeable,
    'extra_kg', v_extra,
    'weight_surcharge', v_weight_surcharge,
    'backend_calculated_delivery_surcharges', v_backend_delivery_surcharges,
    'customer_payable_delivery_surcharges', v_customer_delivery_surcharges,
    'gross_system_delivery_charge', v_gross,
    'commitment_refund', v_commitment_refund,
    'net_system_delivery_charge', v_net,
    'britium_delivery_entitlement', v_net,
    'effective_declared_delivery_charge', v_effective,
    'customer_payable_delivery_component', v_effective,
    'cod_amount', v_cod,
    'delivery_difference', v_difference,
    'merchant_settlement_adjustment', v_adjustment,
    'settlement_direction', v_direction,
    'merchant_final_settlement_amount', v_merchant_final,
    'validation_status', v_status,
    'validation_message', array_to_string(v_messages, ' '),
    'calculation_version', 'PARCEL_FINANCIAL_V2_DECLARED_DELIVERY_SETTLEMENT_V61_8_2',
    'resolved_tariff_township', v_tariff.township,
    'resolved_township_key', public.be_approved_tariff_lookup_key(p_township),
    'calculated_at', now()
  );
end
$function$;

CREATE OR REPLACE FUNCTION public.be_data_entry_financial_v2_calculate_v61_3_3_legacy(p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
declare
  v_access jsonb;
  v_payload jsonb := coalesce(p_payload, '{}'::jsonb);
  v_merchant_id text := upper(nullif(btrim(coalesce(p_payload ->> 'merchant_id','')),''));
  v_township text := nullif(btrim(coalesce(p_payload ->> 'township','')), '');
  v_amount_type text := upper(nullif(btrim(coalesce(p_payload ->> 'amount_entry_type','')),''));
  v_profile public.be_merchant_financial_profiles_v2%rowtype;
  v_profile_found boolean := false;
  v_any_profile_exists boolean := false;
  v_requested_tier text := upper(nullif(btrim(coalesce(p_payload ->> 'customer_tier','')),''));
  v_resolved_tier text;
  v_tier_source text;
  v_registration_status text;
  v_monthly integer := 0;
  v_quote jsonb;
  v_row jsonb;
  v_errors text[] := array[]::text[];
  v_item_price bigint;
  v_delivery_charges bigint;
  v_stated_total bigint;
  v_additional bigint := 0;
  v_cbm bigint := 0;
  v_other bigint := 0;
  v_merchant_charges bigint := 0;
  v_merchant_credits bigint := 0;
  v_weight numeric := 0;
  v_text text;
begin
  v_access := public.be_data_entry_require_access_v57('create', false);

  if v_merchant_id is null then
    return jsonb_build_object(
      'ok', false,
      'build', 'DATA_ENTRY_FINANCIAL_V2_ALL_MERCHANTS_V61_3_3_2026_08_02',
      'generated_at', now(),
      'errors', jsonb_build_array(jsonb_build_object(
        'code','MERCHANT_ID_REQUIRED','field','merchant_id','message','Merchant ID is required.'
      )),
      'access', v_access
    );
  end if;

  select * into v_profile
  from public.be_merchant_financial_profiles_v2 m
  where upper(btrim(m.merchant_id)) = v_merchant_id
    and m.is_active
    and m.effective_from <= public.be_business_date()
    and (m.effective_to is null or m.effective_to >= public.be_business_date())
  order by m.effective_from desc
  limit 1;

  v_profile_found := found;

  if v_profile_found then
    v_resolved_tier := upper(btrim(coalesce(v_profile.customer_tier,'')));
    if v_resolved_tier not in ('STANDARD','ROYAL','COMMITMENT') then
      return jsonb_build_object(
        'ok', false,
        'build', 'DATA_ENTRY_FINANCIAL_V2_ALL_MERCHANTS_V61_3_3_2026_08_02',
        'generated_at', now(),
        'errors', jsonb_build_array(jsonb_build_object(
          'code','INVALID_REGISTERED_MERCHANT_TIER',
          'field','customer_tier',
          'message','The active merchant profile does not contain STANDARD, ROYAL, or COMMITMENT.'
        )),
        'data', jsonb_build_object('merchant_id',v_merchant_id),
        'access', v_access
      );
    end if;
    v_tier_source := 'ACTIVE_APPROVED_MERCHANT_PROFILE';
    v_registration_status := 'REGISTERED_ACTIVE_PROFILE';
  else
    select exists(
      select 1
      from public.be_merchant_financial_profiles_v2 m
      where upper(btrim(m.merchant_id)) = v_merchant_id
    ) into v_any_profile_exists;

    if v_any_profile_exists then
      return jsonb_build_object(
        'ok', false,
        'build', 'DATA_ENTRY_FINANCIAL_V2_ALL_MERCHANTS_V61_3_3_2026_08_02',
        'generated_at', now(),
        'errors', jsonb_build_array(jsonb_build_object(
          'code','MERCHANT_PROFILE_INACTIVE_OR_BLOCKED',
          'field','merchant_id',
          'message','This merchant has a Financial V2 profile but it is inactive, expired, or blocked. It is not treated as unregistered.'
        )),
        'data', jsonb_build_object('merchant_id',v_merchant_id),
        'access', v_access
      );
    end if;

    if v_requested_tier not in ('STANDARD','ROYAL','COMMITMENT') then
      return jsonb_build_object(
        'ok', false,
        'build', 'DATA_ENTRY_FINANCIAL_V2_ALL_MERCHANTS_V61_3_3_2026_08_02',
        'generated_at', now(),
        'errors', jsonb_build_array(jsonb_build_object(
          'code','UNREGISTERED_MERCHANT_TIER_REQUIRED',
          'field','customer_tier',
          'message','For a truly unregistered merchant, select STANDARD, ROYAL, or COMMITMENT before calculation.'
        )),
        'data', jsonb_build_object('merchant_id',v_merchant_id),
        'access', v_access
      );
    end if;

    v_resolved_tier := v_requested_tier;
    v_tier_source := 'UNREGISTERED_MERCHANT_OPERATOR_SELECTION';
    v_registration_status := 'UNREGISTERED';
  end if;

  v_text := nullif(btrim(v_payload ->> 'item_price'),'');
  if v_text is not null and v_text !~ '^[0-9]+$' then
    v_errors := array_append(v_errors,'item_price must be a non-negative whole number.');
  else v_item_price := v_text::bigint; end if;

  v_text := nullif(btrim(v_payload ->> 'delivery_charges'),'');
  if v_text is not null and v_text !~ '^[0-9]+$' then
    v_errors := array_append(v_errors,'delivery_charges must be a non-negative whole number.');
  else v_delivery_charges := v_text::bigint; end if;

  v_text := nullif(btrim(v_payload ->> 'merchant_stated_total_amount'),'');
  if v_text is not null and v_text !~ '^[0-9]+$' then
    v_errors := array_append(v_errors,'merchant_stated_total_amount must be a non-negative whole number.');
  else v_stated_total := v_text::bigint; end if;

  v_text := nullif(btrim(v_payload ->> 'additional_customer_charge'),'');
  if v_text is not null and v_text !~ '^[0-9]+$' then v_errors := array_append(v_errors,'additional_customer_charge is invalid.');
  else v_additional := coalesce(v_text::bigint,0); end if;

  v_text := nullif(btrim(v_payload ->> 'cbm_surcharge'),'');
  if v_text is not null and v_text !~ '^[0-9]+$' then v_errors := array_append(v_errors,'cbm_surcharge is invalid.');
  else v_cbm := coalesce(v_text::bigint,0); end if;

  v_text := nullif(btrim(v_payload ->> 'other_surcharge'),'');
  if v_text is not null and v_text !~ '^[0-9]+$' then v_errors := array_append(v_errors,'other_surcharge is invalid.');
  else v_other := coalesce(v_text::bigint,0); end if;

  v_text := nullif(btrim(v_payload ->> 'merchant_payable_charges'),'');
  if v_text is not null and v_text !~ '^[0-9]+$' then v_errors := array_append(v_errors,'merchant_payable_charges is invalid.');
  else v_merchant_charges := coalesce(v_text::bigint,0); end if;

  v_text := nullif(btrim(v_payload ->> 'other_merchant_credits'),'');
  if v_text is not null and v_text !~ '^[0-9]+$' then v_errors := array_append(v_errors,'other_merchant_credits is invalid.');
  else v_merchant_credits := coalesce(v_text::bigint,0); end if;

  v_text := nullif(btrim(v_payload ->> 'weight_kg'),'');
  if v_text is not null and v_text !~ '^[0-9]+([.][0-9]+)?$' then v_errors := array_append(v_errors,'weight_kg must be a non-negative number.');
  else v_weight := coalesce(v_text::numeric,0); end if;

  select count(*)::integer into v_monthly
  from public.parcels p
  where upper(btrim(coalesce(p.merchant_id::text,''))) = v_merchant_id
    and date_trunc('month', coalesce(p.created_at,now()) at time zone 'Asia/Yangon')
        = date_trunc('month', public.be_business_date()::timestamp)
    and upper(coalesce(p.status,'')) not in ('CANCELLED','FAILED');

  v_quote := private.be_data_entry_provider_financial_quote_v1(
    v_payload->>'service_provider_code',
    v_township,
    v_resolved_tier,
    v_amount_type,
    v_item_price,
    v_delivery_charges,
    v_stated_total,
    v_additional,
    v_cbm,
    v_other,
    v_merchant_charges,
    v_merchant_credits,
    v_weight,
    v_monthly
  );

  if cardinality(v_errors) > 0 then
    v_quote := v_quote || jsonb_build_object(
      'validation_status','ERROR',
      'validation_message',
        array_to_string(v_errors,' ') || case
          when nullif(v_quote ->> 'validation_message','') is null then ''
          else ' ' || (v_quote ->> 'validation_message')
        end
    );
  end if;

  v_row := jsonb_build_object(
    'id', nullif(btrim(v_payload ->> 'id'), ''),
    'way_id', nullif(btrim(v_payload ->> 'way_id'), ''),
    'customer_id', nullif(btrim(v_payload ->> 'customer_id'), ''),
    'merchant_id', v_merchant_id,
    'status', lower(coalesce(nullif(btrim(v_payload ->> 'status'), ''), 'registered')),
    'recipient_name', nullif(btrim(v_payload ->> 'recipient_name'), ''),
    'recipient_phone', nullif(btrim(v_payload ->> 'recipient_phone'), ''),
    'township', v_township,
    'delivery_address', nullif(btrim(v_payload ->> 'delivery_address'), ''),
    'item_price', v_item_price,
    'delivery_charges', v_delivery_charges,
    'cod_amount', nullif(v_quote ->> 'cod_amount', '')::bigint,
    'weight_kg', v_weight,
    'created_at', nullif(btrim(v_payload ->> 'created_at'), ''),
    'updated_at', nullif(btrim(v_payload ->> 'updated_at'), ''),
    'environment', 'PRODUCTION',
    'customer_tier', v_resolved_tier,
    'monthly_ways', v_monthly,
    'amount_entry_type', v_amount_type,
    'merchant_stated_total_amount', v_stated_total,
    'additional_customer_charge', v_additional,
    'cbm_surcharge', v_cbm,
    'other_surcharge', v_other,
    'merchant_payable_charges', v_merchant_charges,
    'other_merchant_credits', v_merchant_credits,
    'remarks', nullif(btrim(v_payload ->> 'remarks'), ''),
    'entered_by', nullif(v_access ->> 'actor_user_id', ''),
    'authorized_by', null,
    'tariff_zone', v_quote ->> 'tariff_zone',
    'tariff_zone_code', v_quote ->> 'tariff_zone_code',
    'base_tariff', nullif(v_quote ->> 'base_tariff', '')::bigint,
    'included_kg', nullif(v_quote ->> 'included_kg', '')::numeric,
    'extra_per_kg', nullif(v_quote ->> 'extra_per_kg', '')::bigint,
    'commitment_min_ways', nullif(v_quote ->> 'commitment_min_ways', '')::integer,
    'commitment_refund_per_way', nullif(v_quote ->> 'commitment_refund_per_way', '')::bigint,
    'chargeable_weight_kg', nullif(v_quote ->> 'chargeable_weight_kg', '')::numeric,
    'extra_kg', nullif(v_quote ->> 'extra_kg', '')::numeric,
    'weight_surcharge', nullif(v_quote ->> 'weight_surcharge', '')::bigint,
    'gross_system_delivery_charge', nullif(v_quote ->> 'gross_system_delivery_charge', '')::bigint,
    'commitment_refund', nullif(v_quote ->> 'commitment_refund', '')::bigint,
    'net_system_delivery_charge', nullif(v_quote ->> 'net_system_delivery_charge', '')::bigint,
    'effective_declared_delivery_charge', nullif(v_quote ->> 'effective_declared_delivery_charge', '')::bigint,
    'delivery_difference', nullif(v_quote ->> 'delivery_difference', '')::bigint,
    'settlement_direction', v_quote ->> 'settlement_direction',
    'merchant_settlement_adjustment', nullif(v_quote ->> 'merchant_settlement_adjustment', '')::bigint,
    'merchant_final_settlement_amount', nullif(v_quote ->> 'merchant_final_settlement_amount', '')::bigint,
    'validation_status', v_quote ->> 'validation_status',
    'validation_message', v_quote ->> 'validation_message',
    'calculation_version', v_quote ->> 'calculation_version',
    'calculated_at', nullif(v_quote ->> 'calculated_at', '')::timestamptz
  );

  v_row := v_row || jsonb_strip_nulls(jsonb_build_object('tariff_rate_source',v_quote->>'tariff_rate_source','tariff_rate_tier',v_quote->>'tariff_rate_tier','royal_catalog_destination_key',v_quote->>'royal_catalog_destination_key'));
  return jsonb_build_object(
    'ok', coalesce(v_quote ->> 'validation_status','ERROR') <> 'ERROR',
    'build', 'DATA_ENTRY_FINANCIAL_V2_ALL_MERCHANTS_V61_3_3_2026_08_02',
    'generated_at', now(),
    'data', v_row,
    'warnings',
      (case when v_quote ->> 'validation_status' = 'REVIEW'
        then jsonb_build_array(jsonb_build_object(
          'code','FINANCIAL_REVIEW_REQUIRED','message',v_quote ->> 'validation_message'
        )) else '[]'::jsonb end)
      ||
      (case when not v_profile_found
        then jsonb_build_array(jsonb_build_object(
          'code','UNREGISTERED_MERCHANT_TIER_USED',
          'message','The merchant has no Financial V2 profile. The selected STANDARD, ROYAL, or COMMITMENT tier was used for this calculation.'
        )) else '[]'::jsonb end),
    'errors', case when v_quote ->> 'validation_status' = 'ERROR'
      then jsonb_build_array(jsonb_build_object(
        'code','FINANCIAL_VALIDATION_ERROR','message',v_quote ->> 'validation_message'
      )) else '[]'::jsonb end,
    'server_resolution', jsonb_build_object(
      'merchant_registration_status',v_registration_status,
      'customer_tier_source',v_tier_source,
      'resolved_customer_tier',v_resolved_tier,
      'backend_monthly_ways',v_monthly,
      'client_customer_tier_ignored',v_profile_found and (v_payload ? 'customer_tier'),
      'client_customer_tier_used',not v_profile_found,
      'inactive_or_blocked_profile_preserved',true,
      'calculation_source','be_calculate_parcel_financial_v2'
    ),
    'access', v_access
  );
end
$function$;

CREATE OR REPLACE FUNCTION public.be_data_entry_financial_v2_calculate_v13_2_legacy(p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
declare
  v_payload jsonb := coalesce(p_payload,'{}'::jsonb);
  v_result jsonb;
  v_data jsonb;
  v_quote jsonb;
  v_resolution jsonb;
  v_update_access jsonb;
  v_type text := upper(nullif(btrim(coalesce(p_payload->>'amount_entry_type','')),''));
  v_requested_tier text := upper(nullif(btrim(coalesce(p_payload->>'customer_tier','')),''));
  v_provider_code text := upper(nullif(btrim(coalesce(p_payload->>'service_provider_code','')),''));
  v_override_requested boolean := lower(coalesce(p_payload->>'customer_tier_override','false')) in ('true','1','yes','on');
  v_registered boolean := false;
  v_monthly integer := 0;
  v_additional bigint := 0;
  v_ok boolean := false;
begin
  v_result := public.be_data_entry_financial_v2_calculate_v61_3_3_legacy(v_payload);
  if not coalesce((v_result->>'ok')::boolean,false) then
    return v_result;
  end if;

  if v_type = 'OPAQUE_COD_COLLECTION' then
    return v_result || jsonb_build_object(
      'ok',false,
      'build','DATA_ENTRY_FINANCIAL_RECONCILIATION_V13_2_20260902',
      'errors',jsonb_build_array(jsonb_build_object(
        'code','OPAQUE_COD_RETIRED','field','amount_entry_type',
        'message','Unclassified COD collection is retired. Use Exact Collection Amount and enter the exact receiver total.'
      ))
    );
  end if;

  v_additional := coalesce(nullif(btrim(coalesce(p_payload->>'additional_customer_charge','')),'')::bigint,0);
  if v_additional <> 0 then
    return v_result || jsonb_build_object(
      'ok',false,
      'build','DATA_ENTRY_FINANCIAL_RECONCILIATION_V13_2_20260902',
      'errors',jsonb_build_array(jsonb_build_object(
        'code','ADDITIONAL_CUSTOMER_CHARGE_RETIRED','field','additional_customer_charge',
        'message','Additional customer charge is retired for new Data Entry calculations and must be zero.'
      ))
    );
  end if;

  if v_provider_code is not null and not exists (
    select 1 from public.be_data_entry_service_providers p
    where p.provider_code=v_provider_code and p.is_active
  ) then
    return v_result || jsonb_build_object(
      'ok',false,
      'build','DATA_ENTRY_FINANCIAL_RECONCILIATION_V13_2_20260902',
      'errors',jsonb_build_array(jsonb_build_object(
        'code','SERVICE_PROVIDER_INVALID','field','service_provider_code',
        'message','Select an active service provider.'
      ))
    );
  end if;

  v_resolution := coalesce(v_result->'server_resolution','{}'::jsonb);
  v_registered := coalesce(v_resolution->>'merchant_registration_status','')='REGISTERED_ACTIVE_PROFILE';
  v_monthly := coalesce(nullif(v_resolution->>'backend_monthly_ways','')::integer,0);

  if v_override_requested and v_registered then
    if v_requested_tier not in ('STANDARD','ROYAL','COMMITMENT') then
      return v_result || jsonb_build_object(
        'ok',false,
        'build','DATA_ENTRY_FINANCIAL_RECONCILIATION_V13_2_20260902',
        'errors',jsonb_build_array(jsonb_build_object(
          'code','INVALID_TIER_OVERRIDE','field','customer_tier',
          'message','Tier override must be STANDARD, ROYAL, or COMMITMENT.'
        ))
      );
    end if;

    v_update_access := public.be_data_entry_require_access_v57('update',false);
    v_quote := private.be_data_entry_provider_financial_quote_v1(
      v_provider_code,
      nullif(btrim(v_payload->>'township'),''),
      v_requested_tier,
      v_type,
      nullif(btrim(v_payload->>'item_price'),'')::bigint,
      nullif(btrim(v_payload->>'delivery_charges'),'')::bigint,
      nullif(btrim(v_payload->>'merchant_stated_total_amount'),'')::bigint,
      0,
      coalesce(nullif(btrim(v_payload->>'cbm_surcharge'),'')::bigint,0),
      coalesce(nullif(btrim(v_payload->>'other_surcharge'),'')::bigint,0),
      coalesce(nullif(btrim(v_payload->>'merchant_payable_charges'),'')::bigint,0),
      coalesce(nullif(btrim(v_payload->>'other_merchant_credits'),'')::bigint,0),
      coalesce(nullif(btrim(v_payload->>'weight_kg'),'')::numeric,0),
      v_monthly
    );

    v_data := coalesce(v_result->'data','{}'::jsonb)
      || v_quote
      || jsonb_build_object(
        'customer_tier',v_requested_tier,
        'additional_customer_charge',0,
        'service_provider_code',v_provider_code
      );
    v_ok := coalesce(v_quote->>'validation_status','ERROR') <> 'ERROR';
    v_resolution := v_resolution || jsonb_build_object(
      'customer_tier_source','AUTHORIZED_DATA_ENTRY_UPDATE_OVERRIDE',
      'resolved_customer_tier',v_requested_tier,
      'client_customer_tier_ignored',false,
      'client_customer_tier_used',true,
      'tier_override_applied',true,
      'tier_override_access',v_update_access
    );

    return v_result || jsonb_build_object(
      'ok',v_ok,
      'build','DATA_ENTRY_FINANCIAL_RECONCILIATION_V13_2_20260902',
      'data',v_data,
      'server_resolution',v_resolution,
      'warnings',coalesce(v_result->'warnings','[]'::jsonb) || jsonb_build_array(jsonb_build_object(
        'code','AUTHORIZED_TIER_OVERRIDE_APPLIED',
        'message','The merchant profile tier was overridden for this parcel by a user with Data Entry update access.'
      )),
      'errors',case when v_ok then '[]'::jsonb else jsonb_build_array(jsonb_build_object(
        'code','FINANCIAL_VALIDATION_ERROR','message',v_quote->>'validation_message'
      )) end
    );
  end if;

  v_data := coalesce(v_result->'data','{}'::jsonb) || jsonb_build_object(
    'additional_customer_charge',0,
    'service_provider_code',v_provider_code
  );
  return v_result || jsonb_build_object(
    'build','DATA_ENTRY_FINANCIAL_RECONCILIATION_V13_2_20260902',
    'data',v_data,
    'server_resolution',v_resolution || jsonb_build_object('tier_override_applied',false)
  );
end
$function$;

-- Verify current published rates before transaction commits. No parcel writes.
DO $verify$
declare v_total int; v_pass int;
begin
  with tests as materialized (
    select c.destination_key,c.standard_rate_mmk,t,
      private.be_royal_provider_quote_v1(c.destination_name,t,'ITEM_PRICE_PLUS_DECLARED_DELIVERY',
        10000,c.standard_rate_mmk::bigint,null,0,0,0,0,0,4,0) q
    from public.be_data_entry_tariff_catalog c cross join (values('STANDARD'),('ROYAL'),('COMMITMENT')) a(t)
    where c.is_active and c.provider_code='ROYAL EXPRESS'
  )
  select count(*),count(*) filter (where q->>'validation_status'='OK'
    and (q->>'base_tariff')::numeric=standard_rate_mmk and q->>'customer_tier'=t
    and q->>'royal_catalog_destination_key'=destination_key
    and (q->>'weight_surcharge')::numeric=(q->>'extra_per_kg')::numeric
    and (q->>'commitment_refund')::numeric=0)
    into v_total,v_pass from tests;
  if v_total<>v_pass then
    raise exception 'ROYAL_SHARED_TARIFF_REGRESSION: %/% passed',v_pass,v_total;
  end if;
end $verify$;
NOTIFY pgrst, 'reload schema';