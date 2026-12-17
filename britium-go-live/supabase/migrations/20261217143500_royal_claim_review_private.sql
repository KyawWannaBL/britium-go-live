-- Expected live definition guard: refuse to replace a concurrently changed core.
do $guard$ begin
  if md5(pg_get_functiondef('public.be_data_entry_financial_v2_calculate(jsonb)'::regprocedure)) <> '786359e2ed845a97a215b79f958ee98a' then
    raise exception 'Royal claim migration refused: core function changed since review';
  end if;
end $guard$;
-- Royal claim model: prospective review-only calculations. No operational or ledger DML.
create or replace function private.be_royal_claim_quote_v1(p_payload jsonb)
returns jsonb
language plpgsql stable security invoker
set search_path = pg_catalog, pg_temp
as $function$
declare
  p jsonb := coalesce(p_payload,'{}'::jsonb);
  destination text := btrim(coalesce(p->>'destination',''));
  dest_key text := public.be_data_entry_destination_key_v17(destination);
  merchant text := upper(btrim(coalesce(p->>'merchant_code','')));
  outcome text := upper(coalesce(nullif(btrim(p->>'outcome'),''),'PENDING'));
  mode text := upper(coalesce(nullif(btrim(p->>'payment_mode'),''),'AUTOMATIC'));
  item numeric; weight numeric; declared numeric; exact_share numeric; actual_rto numeric;
  retail numeric; partner numeric; normal numeric; per_kg numeric; src text; matches integer;
  extra_kg numeric; extra_fee numeric; cod_fee numeric; rto_rate numeric; total numeric;
  recipient numeric; merchant_claim numeric; royal_cost numeric; profit numeric; loss numeric;
  review text; additional numeric; waiver boolean;
begin
  -- Numeric inputs are bounded and parsed only after validation.
  if exists (select 1 from unnest(array['item_price','weight_kg','declared_delivery','exact_recipient_logistics','verified_carrier_rto_cost']) k
    where nullif(btrim(p->>k),'') is not null and (p->>k !~ '^[0-9]{1,12}([.][0-9]{1,3})?$')) then
    return jsonb_build_object('ok',false,'review_status','HOLD_INVALID_INPUT','message','Use nonnegative numeric values.');
  end if;
  item:=coalesce(nullif(btrim(p->>'item_price'),'')::numeric,0);
  weight:=greatest(3,coalesce(nullif(btrim(p->>'weight_kg'),'')::numeric,3));
  declared:=coalesce(nullif(btrim(p->>'declared_delivery'),'')::numeric,0);
  exact_share:=nullif(btrim(p->>'exact_recipient_logistics'),'')::numeric;
  actual_rto:=nullif(btrim(p->>'verified_carrier_rto_cost'),'')::numeric;
  if item<>trunc(item) or declared<>trunc(declared) or (exact_share is not null and exact_share<>trunc(exact_share)) or (actual_rto is not null and actual_rto<>trunc(actual_rto)) then
    return jsonb_build_object('ok',false,'review_status','HOLD_INVALID_INPUT','message','MMK amounts must be whole kyats.');
  end if;
  if outcome not in ('PENDING','COMPLETED','RTO','CANCELLED','RTO_NO_COVERAGE','RTO_CARRIER_EVIDENCE') then
    return jsonb_build_object('ok',false,'review_status','HOLD_UNRECOGNIZED_STATUS');
  end if;
  if item=0 then mode:='ALL_PAID'; elsif mode='AUTOMATIC' then mode:='ITEM_PRICE_PLUS_DELIVERY'; end if;
  if mode not in ('ALL_PAID','ITEM_PRICE_PLUS_DELIVERY','ITEM_PRICE_ONLY','DELIVERY_CHARGES_ONLY','EXACT_COLLECTION') then
    return jsonb_build_object('ok',false,'review_status','HOLD_INVALID_PAYMENT_MODE');
  end if;
  if coalesce(p->>'product_value_required','false')='true' then
    return jsonb_build_object('ok',false,'review_status','HOLD_PRODUCT_VALUE_REQUIRED','message','Enter the verified product value separately from an exact COD total.');
  end if;
  waiver:=dest_key in ('singu','စဉ့်ကူး','စဥ့်ကူး') and outcome in ('RTO','RTO_NO_COVERAGE','RTO_CARRIER_EVIDENCE');
  if outcome='RTO_NO_COVERAGE' and not coalesce(waiver,false) then
    return jsonb_build_object('ok',false,'review_status','HOLD_COVERAGE_EVIDENCE_REQUIRED');
  end if;
  -- Allow English aliases only when they uniquely identify an active, mapped, approved record.
  select count(*),min(c.standard_rate_mmk),min(coalesce(s.royal_partner_base_mmk,r.royal_partner_base_mmk)),
    min(coalesce(s.royal_normal_mmk,r.royal_normal_mmk)),
    min(coalesce(s.royal_quoted_extra_kg_mmk,r.royal_quoted_extra_kg_mmk)),
    min(coalesce(s.rate_key,r.rate_key))
  into matches,retail,partner,normal,per_kg,src
  from public.be_data_entry_tariff_catalog c
  join private.be_royal_rate_card_20261216 r on r.catalog_destination_key=c.destination_key
  left join private.be_royal_rate_card_20261216 s on s.rate_key=r.provider_source_rate_key
  where c.is_active and c.provider_code='ROYAL EXPRESS'
    and (public.be_data_entry_destination_key_v17(c.destination_name)=dest_key
       or public.be_data_entry_destination_key_v17(c.destination_key)=dest_key
       or public.be_data_entry_destination_key_v17(r.destination_name)=dest_key
       or r.rate_key=destination)
    and r.britium_retail_base_mmk=c.standard_rate_mmk
    and coalesce(s.royal_partner_base_mmk,r.royal_partner_base_mmk)>0
    and coalesce(s.royal_quoted_extra_kg_mmk,r.royal_quoted_extra_kg_mmk)>0;
  if matches<>1 then retail:=null; partner:=null; normal:=null; per_kg:=null; src:=null; end if;
  extra_kg:=greatest(0,ceil(weight-3));
  extra_fee:=extra_kg*per_kg;
  cod_fee:=case when outcome in ('RTO','RTO_NO_COVERAGE','RTO_CARRIER_EVIDENCE','CANCELLED') then 0 when item<=300000 then 195 else round(item*0.002) end;
  if coalesce(waiver,false) then
    total:=0; recipient:=0; merchant_claim:=0; royal_cost:=actual_rto; rto_rate:=0; additional:=0;
    review:='WAIVED_NO_ROYAL_COVERAGE';
  elsif outcome='CANCELLED' then
    review:='HOLD_CANCELLED_VERIFY_STATUS';
  elsif matches<>1 then
    review:='HOLD_RATE_NOT_UNIQUE_OR_UNVERIFIED';
  elsif outcome in ('RTO','RTO_CARRIER_EVIDENCE') then
    if merchant='' then review:='HOLD_MERCHANT_REQUIRED';
    else
      rto_rate:=case when merchant in ('KSC','KS COSMETIC','KS COSMETICS') then 0.30 else 1 end;
      total:=round((case when declared>0 then declared else retail+extra_fee end)*rto_rate);
      recipient:=0; merchant_claim:=total;
      royal_cost:=coalesce(actual_rto,round(partner*0.30));
      additional:=greatest(0,total-round(declared*rto_rate));
      review:=case when outcome='RTO_CARRIER_EVIDENCE' then 'HOLD_VERIFY_PHYSICAL_RETURN'
        when actual_rto is null then 'REVIEW_ESTIMATED_CARRIER_RTO_COST'
        when declared=0 then 'REVIEW_PROPOSED_RTO_BASIS' else 'REVIEW_PAYMENT_AND_PRIOR_POSTING' end;
    end if;
  else
    total:=greatest(declared,retail+extra_fee)+case when item>300000 then cod_fee else 0 end;
    royal_cost:=partner+extra_fee+cod_fee;
    additional:=greatest(0,total-declared);
    recipient:=case mode when 'ALL_PAID' then 0 when 'ITEM_PRICE_ONLY' then 0
      when 'ITEM_PRICE_PLUS_DELIVERY' then total when 'DELIVERY_CHARGES_ONLY' then total
      when 'EXACT_COLLECTION' then case when exact_share between 0 and total then exact_share end end;
    merchant_claim:=total-recipient;
    review:=case when recipient is null then 'HOLD_EXACT_RECIPIENT_LOGISTICS_REQUIRED'
      when outcome='PENDING' then 'PENDING_ESTIMATE_ONLY'
      when additional>0 then 'REVIEW_ADDITIONAL_TARIFF' else 'REVIEW_PAYMENT_AND_PRIOR_POSTING' end;
  end if;
  if recipient is not null and merchant_claim is not null and royal_cost is not null then
    profit:=greatest(0,total-royal_cost); loss:=greatest(0,royal_cost-total);
    if loss>0 and not coalesce(waiver,false) then review:='HOLD_UNRECOVERED_COST'; end if;
  end if;
  if coalesce(p->>'already_posted','false')='true' and not coalesce(waiver,false) then
    review:='POSTED_ALLOCATION_ONLY';
  elsif coalesce(p->>'duplicate_or_split','false')='true' and not coalesce(waiver,false) then
    review:='HOLD_DUPLICATE_OR_SPLIT';
  end if;
  return jsonb_build_object('ok',true,'version','ROYAL_CLAIM_V1_20261217','review_only',true,
    'destination',destination,'rate_source_key',src,'outcome',outcome,'payment_mode',mode,
    'item_price_mmk',item,'tariff_weight_kg',weight,'extra_kg',extra_kg,
    'royal_normal_tariff_mmk',normal,'royal_set_tariff_mmk',partner,'britium_set_tariff_mmk',retail,
    'commission_mmk',round(retail*0.15),'extra_per_kg_mmk',per_kg,'weight_surcharge_mmk',extra_fee,
    'cod_charge_mmk',cod_fee,'britium_absorbed_cod_mmk',case when item<=300000 then cod_fee else 0 end,
    'pass_through_cod_mmk',case when item>300000 then cod_fee else 0 end,
    'rto_rate',rto_rate,'total_logistics_charge_mmk',total,'claim_from_recipient_mmk',recipient,
    'claim_from_merchant_mmk',merchant_claim,'royal_revenue_mmk',royal_cost,
    'britium_profit_mmk',profit,'unrecovered_cost_mmk',loss,'net_contribution_mmk',profit-loss,
    'additional_vs_declared_mmk',additional,'review_status',review,
    'carrier_cost_verified',outcome in ('RTO','RTO_CARRIER_EVIDENCE','RTO_NO_COVERAGE') and actual_rto is not null,
    'posting_allowed',false);
end
$function$;
revoke all on function private.be_royal_claim_quote_v1(jsonb) from public,anon,authenticated,service_role;
comment on function private.be_royal_claim_quote_v1(jsonb) is 'Royal claim review model; no ledger, COD, merchant balance or parcel writes. Review actual receipts and prior postings before Finance approval.';
-- Regression tests are part of this atomic migration; any failed case rolls back DDL.
do $test$
declare q jsonb; base jsonb:='{"destination":"Monywa","merchant_code":"KSC","outcome":"COMPLETED","item_price":100000,"declared_delivery":5500,"weight_kg":3}'::jsonb;
begin
 q:=private.be_royal_claim_quote_v1(base);
 if (q->>'royal_set_tariff_mmk')::numeric is distinct from 4675 or (q->>'britium_set_tariff_mmk')::numeric is distinct from 5500 or (q->>'commission_mmk')::numeric is distinct from 825 or (q->>'britium_profit_mmk')::numeric is distinct from 630 then raise exception 'Monywa regression %',q; end if;
 q:=private.be_royal_claim_quote_v1(base||'{"item_price":0,"payment_mode":"ITEM_PRICE_PLUS_DELIVERY","weight_kg":null}');
 if q->>'payment_mode'<>'ALL_PAID' or (q->>'claim_from_recipient_mmk')::numeric is distinct from 0 or (q->>'claim_from_merchant_mmk')::numeric is distinct from 5500 or (q->>'tariff_weight_kg')::numeric is distinct from 3 then raise exception 'Prepaid regression %',q; end if;
 q:=private.be_royal_claim_quote_v1(base||'{"item_price":300000}');
 if (q->>'cod_charge_mmk')::numeric is distinct from 195 or (q->>'britium_absorbed_cod_mmk')::numeric is distinct from 195 then raise exception 'COD threshold %',q; end if;
 q:=private.be_royal_claim_quote_v1(base||'{"item_price":400000,"weight_kg":3.1}');
 if (q->>'cod_charge_mmk')::numeric is distinct from 800 or (q->>'pass_through_cod_mmk')::numeric is distinct from 800 or (q->>'britium_absorbed_cod_mmk')::numeric is distinct from 0 or (q->>'weight_surcharge_mmk')::numeric is distinct from 1700 or (q->>'total_logistics_charge_mmk')::numeric is distinct from 8000 then raise exception 'COD high and weight %',q; end if;
 q:=private.be_royal_claim_quote_v1(base||'{"destination":"Kengtung","weight_kg":4}');
 if (q->>'weight_surcharge_mmk')::numeric is distinct from 2550 then raise exception 'special rate %',q; end if;
 q:=private.be_royal_claim_quote_v1(base||'{"destination":"Mogok","weight_kg":4}');
 if (q->>'weight_surcharge_mmk')::numeric is distinct from 2125 then raise exception 'special rate %',q; end if;
 q:=private.be_royal_claim_quote_v1(base||'{"outcome":"RTO","verified_carrier_rto_cost":1700}');
 if (q->>'claim_from_merchant_mmk')::numeric is distinct from 1650 or (q->>'claim_from_recipient_mmk')::numeric is distinct from 0 or (q->>'unrecovered_cost_mmk')::numeric is distinct from 50 or (q->>'britium_profit_mmk')::numeric is distinct from 0 or (q->>'net_contribution_mmk')::numeric is distinct from -50 then raise exception 'KSC RTO %',q; end if;
 q:=private.be_royal_claim_quote_v1(base||'{"outcome":"RTO","merchant_code":"TTT"}');
 if (q->>'claim_from_merchant_mmk')::numeric is distinct from 5500 or (q->>'rto_rate')::numeric is distinct from 1 then raise exception 'other merchant RTO %',q; end if;
 q:=private.be_royal_claim_quote_v1(base||'{"destination":"Singu","outcome":"RTO","verified_carrier_rto_cost":300}');
 if (q->>'claim_from_merchant_mmk')::numeric is distinct from 0 or (q->>'claim_from_recipient_mmk')::numeric is distinct from 0 or (q->>'unrecovered_cost_mmk')::numeric is distinct from 300 or q->>'review_status'<>'WAIVED_NO_ROYAL_COVERAGE' then raise exception 'Singu waiver %',q; end if;
 q:=private.be_royal_claim_quote_v1(base||'{"payment_mode":"EXACT_COLLECTION","exact_recipient_logistics":2000}');
 if (q->>'claim_from_recipient_mmk')::numeric is distinct from 2000 or (q->>'claim_from_merchant_mmk')::numeric is distinct from 3500 then raise exception 'Exact split %',q; end if;
 q:=private.be_royal_claim_quote_v1(base||'{"payment_mode":"EXACT_COLLECTION"}');
 if q->>'review_status'<>'HOLD_EXACT_RECIPIENT_LOGISTICS_REQUIRED' or q->>'claim_from_recipient_mmk' is not null then raise exception 'missing split %',q; end if;
 q:=private.be_royal_claim_quote_v1(base||'{"already_posted":true}');
 if q->>'review_status'<>'POSTED_ALLOCATION_ONLY' or (q->>'posting_allowed')::boolean is distinct from false then raise exception 'prior posting %',q; end if;
 q:=private.be_royal_claim_quote_v1(base||'{"duplicate_or_split":true}');
 if q->>'review_status'<>'HOLD_DUPLICATE_OR_SPLIT' then raise exception 'split hold %',q; end if;
 q:=private.be_royal_claim_quote_v1(base||'{"destination":"not-a-real-approved-township"}');
 if q->>'review_status'<>'HOLD_RATE_NOT_UNIQUE_OR_UNVERIFIED' or q->>'claim_from_recipient_mmk' is not null then raise exception 'unknown rate %',q; end if;
 if has_function_privilege('anon','private.be_royal_claim_quote_v1(jsonb)','EXECUTE') or has_function_privilege('authenticated','private.be_royal_claim_quote_v1(jsonb)','EXECUTE') or has_function_privilege('service_role','private.be_royal_claim_quote_v1(jsonb)','EXECUTE') then raise exception 'RPC grant regression'; end if;
end
$test$;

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
$function$
;

do $acl$ begin
  if has_function_privilege('anon','public.be_data_entry_financial_v2_calculate(jsonb)','EXECUTE')
    or not has_function_privilege('authenticated','public.be_data_entry_financial_v2_calculate(jsonb)','EXECUTE')
    or not has_function_privilege('service_role','public.be_data_entry_financial_v2_calculate(jsonb)','EXECUTE')
  then raise exception 'Existing calculate grant regression'; end if;
end $acl$;
