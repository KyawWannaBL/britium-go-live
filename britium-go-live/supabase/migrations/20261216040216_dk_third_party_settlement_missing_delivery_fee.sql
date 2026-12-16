SET LOCAL lock_timeout = '5s';
-- Extend the existing Royal missing-declared-fee settlement projection to DK; preserve original registrations.
DO $guard$
BEGIN
 IF pg_get_viewdef('private.be_third_party_way_settlement_queue'::regclass,true) IS DISTINCT FROM $oldview$ WITH candidate_ways AS (
         SELECT be_thirdparty_finance_review_v1.delivery_way_id
           FROM be_thirdparty_finance_review_v1
        UNION
         SELECT be_data_entry_parcel_details.delivery_way_id
           FROM be_data_entry_parcel_details
          WHERE be_data_entry_parcel_details.delivery_route_mode = ANY (ARRAY['ROYAL_EXPRESS'::text, 'HIGHWAY_BUS_STATION'::text])
        UNION
         SELECT be_provider_transfer_custody_v1.delivery_way_id
           FROM be_provider_transfer_custody_v1
        UNION
         SELECT be_party_wallet_ledger.source_key
           FROM be_party_wallet_ledger
          WHERE be_party_wallet_ledger.source_type = 'SERVICE_PROVIDER_PAYABLE'::text
        ), partner_cost AS (
         SELECT be_party_wallet_ledger.source_key,
            max(be_party_wallet_ledger.metadata ->> 'service_provider_code'::text) AS provider_code,
            sum(be_party_wallet_ledger.amount) FILTER (WHERE be_party_wallet_ledger.status = 'PENDING'::text) AS pending_cost_mmk
           FROM be_party_wallet_ledger
          WHERE be_party_wallet_ledger.source_type = 'SERVICE_PROVIDER_PAYABLE'::text
          GROUP BY be_party_wallet_ledger.source_key
        )
 SELECT p.delivery_way_id,
    COALESCE(NULLIF(p.merchant_id, ''::text), f.merchant_code) AS merchant_code,
    COALESCE(c.provider_code, f.provider_code, custody.provider_code, w.provider_code,
        CASE p.delivery_route_mode
            WHEN 'ROYAL_EXPRESS'::text THEN 'ROYAL EXPRESS'::text
            WHEN 'HIGHWAY_BUS_STATION'::text THEN 'H.TERMINAL DROP-OFF'::text
            ELSE NULL::text
        END) AS provider_code,
    COALESCE(c.outcome, f.cs_outcome, 'UNCONFIRMED'::text) AS outcome,
    COALESCE(c.revision, 0) AS cs_revision,
    c.evidence_ref AS cs_evidence_ref,
    custody.handover_manifest_ref,
    w.provider_code AS cost_ledger_provider,
    w.pending_cost_mmk,
    p.cod_amount + COALESCE(royal_fee.amount, 0::numeric) AS expected_cod_mmk,
    COALESCE(f.actual_settlement_posted, false) AS previously_posted,
    (COALESCE(c.outcome, f.cs_outcome, 'UNCONFIRMED'::text) = ANY (ARRAY['DELIVERED'::text, 'UNCONFIRMED'::text, 'HANDED_TO_PARTNER'::text])) AND COALESCE(NULLIF(p.merchant_id, ''::text), f.merchant_code) IS NOT NULL AND p.cod_amount >= 0::numeric AND NOT COALESCE(f.actual_settlement_posted, false) AS ready_for_finance,
    p.cod_amount AS registered_cod_mmk,
    royal_fee.amount AS additional_customer_delivery_fee_mmk
   FROM candidate_ways k
     JOIN LATERAL ( SELECT d.delivery_way_id,
            d.merchant_id,
            d.cod_amount,
            d.delivery_route_mode,
            d.amount_entry_type,
            d.item_price,
            d.delivery_charges,
            d.financial_quote
           FROM be_data_entry_parcel_details d
          WHERE d.delivery_way_id = k.delivery_way_id
          ORDER BY d.updated_at DESC NULLS LAST, d.id DESC
         LIMIT 1) p ON true
     LEFT JOIN be_thirdparty_finance_review_v1 f ON f.delivery_way_id = p.delivery_way_id
     LEFT JOIN be_thirdparty_cs_current_v1 c ON c.delivery_way_id = p.delivery_way_id
     LEFT JOIN partner_cost w ON w.source_key = p.delivery_way_id
     LEFT JOIN LATERAL ( SELECT h.provider_code,
            h.handover_manifest_ref
           FROM be_provider_transfer_custody_v1 h
          WHERE h.delivery_way_id = p.delivery_way_id
          ORDER BY h.physically_handed_over_at DESC NULLS LAST, h.id DESC
         LIMIT 1) custody ON true
     LEFT JOIN LATERAL ( SELECT (p.financial_quote ->> 'royal_partner_tariff_mmk'::text)::numeric AS amount
          WHERE p.delivery_route_mode = 'ROYAL_EXPRESS'::text AND upper(btrim(COALESCE(c.provider_code, f.provider_code, custody.provider_code, w.provider_code, 'ROYAL EXPRESS'::text))) = 'ROYAL EXPRESS'::text AND COALESCE(NULLIF(p.amount_entry_type, ''::text), p.financial_quote ->> 'amount_entry_type'::text) = 'ITEM_PRICE_PLUS_DECLARED_DELIVERY'::text AND p.item_price > 0::numeric AND p.cod_amount = p.item_price AND COALESCE(p.delivery_charges, 0::bigint) = 0 AND COALESCE(NULLIF(p.financial_quote ->> 'delivery_charges'::text, ''::text), '0'::text) = '0'::text AND jsonb_typeof(p.financial_quote -> 'royal_partner_tariff_mmk'::text) = 'number'::text AND ((p.financial_quote ->> 'royal_partner_tariff_mmk'::text)::numeric) > 0::numeric) royal_fee ON true
  WHERE private.be_current_operational_way_v1(p.delivery_way_id) AND NOT (EXISTS ( SELECT 1
           FROM be_delivery_way_id_aliases_v33 a
          WHERE a.alias_way_id = p.delivery_way_id)) AND (COALESCE(upper(c.provider_code), upper(f.provider_code), upper(custody.provider_code), upper(w.provider_code), ''::text) <> ALL (ARRAY['BRITIUM'::text, 'BRITIUM EXPRESS'::text])) AND COALESCE(upper(c.provider_code), upper(f.provider_code), upper(custody.provider_code), upper(w.provider_code), ''::text) !~~ '%BRANCH%'::text;$oldview$ THEN RAISE EXCEPTION 'Queue definition changed; review patch'; END IF;
 IF pg_get_functiondef('public.be_finance_confirm_third_party_way_v1(text,integer,numeric,text,text,text,numeric,numeric,text,text,numeric,numeric,numeric)'::regprocedure) IS DISTINCT FROM $oldfn$CREATE OR REPLACE FUNCTION public.be_finance_confirm_third_party_way_v1(p_way_id text, p_cs_revision integer, p_expected_cod_mmk numeric, p_provider_code text, p_delivery_reference text, p_settlement_reference text, p_received_cod_mmk numeric, p_cod_deduction_mmk numeric, p_deduction_note text, p_income_basis text, p_commission_mmk numeric, p_delivery_charge_mmk numeric, p_provider_share_mmk numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor uuid := private.be_require_third_party_finance();
  v_way text := nullif(btrim(p_way_id),'');
  v_provider text := upper(btrim(p_provider_code));
  v_queue private.be_third_party_way_settlement_queue%rowtype;
  v_cs public.be_thirdparty_cs_current_v1%rowtype;
  v_saved private.be_third_party_way_settlements%rowtype;
begin
  if v_way is null then raise exception 'Delivery Way ID is required'; end if;
  -- The CS workflow takes this row lock before it changes the review row.
  select * into v_cs from public.be_thirdparty_cs_current_v1 where delivery_way_id = v_way for update;
  perform pg_advisory_xact_lock(hashtextextended('third-party-way-settlement:' || v_way,0));
  if exists(select 1 from private.be_third_party_way_settlements where delivery_way_id = v_way) then
    raise exception 'This Way is already confirmed. Refresh to see its settlement.';
  end if;

  select * into v_queue from private.be_third_party_way_settlement_queue where delivery_way_id = v_way;
  if not found or v_queue.ready_for_finance is distinct from true then
    raise exception 'This Way requires delivery, merchant or COD follow-up before settlement';
  end if;
  if p_cs_revision is distinct from v_queue.cs_revision or p_expected_cod_mmk is distinct from v_queue.expected_cod_mmk then
    raise exception 'Way evidence or expected COD changed. Refresh and review it again.';
  end if;
  if v_provider is null or not exists (
    select 1 from public.be_data_entry_service_providers
    where provider_code = v_provider and is_active and provider_type in ('OUTSOURCE','TERMINAL')
  ) then
    raise exception 'Select an active third-party provider or terminal';
  end if;
  if v_cs.outcome = 'DELIVERED' and upper(btrim(v_cs.provider_code)) is distinct from v_provider then
    raise exception 'The provider must match the CS delivery confirmation. Ask CS to correct any discrepancy.';
  end if;
  if length(coalesce(btrim(p_delivery_reference),'')) not between 3 and 500
      or length(coalesce(btrim(p_settlement_reference),'')) not between 3 and 500
      or length(coalesce(p_deduction_note,'')) > 1000 then
    raise exception 'Enter valid delivery and settlement references';
  end if;
  if p_received_cod_mmk is null or p_cod_deduction_mmk is null
      or p_received_cod_mmk + p_cod_deduction_mmk is distinct from v_queue.expected_cod_mmk then
    raise exception 'COD received plus documented deductions must equal expected COD';
  end if;
  if exists (select 1 from unnest(array[p_received_cod_mmk,p_cod_deduction_mmk,p_commission_mmk,
      p_delivery_charge_mmk,p_provider_share_mmk]) as m(amount)
      where amount is not null and (amount < 0 or amount >= 1000000000000 or amount <> round(amount,2))) then
    raise exception 'Enter nonnegative MMK amounts with at most two decimal places';
  end if;


  if p_income_basis='PROVIDER_COST' and (
      v_queue.expected_cod_mmk is distinct from 0::numeric
      or p_received_cod_mmk is distinct from 0::numeric
      or p_cod_deduction_mmk is distinct from 0::numeric
      or p_delivery_charge_mmk is distinct from 0::numeric
      or coalesce(p_provider_share_mmk,0)<=0
      or p_commission_mmk is not null
      or length(coalesce(btrim(p_deduction_note),''))<8
  ) then
    raise exception 'Provider-only charges require zero customer COD, a positive fee, and an explanation from the statement';
  end if;

  insert into private.be_third_party_way_settlements (
    delivery_way_id, provider_code, merchant_code, cs_revision, expected_cod_mmk, received_cod_mmk,
    cod_deduction_mmk, settlement_reference, delivery_reference, deduction_note,
    income_basis, commission_mmk, delivery_charge_mmk, provider_share_mmk, confirmed_by
  ) values (
    v_way, v_provider, v_queue.merchant_code, nullif(v_queue.cs_revision,0), v_queue.expected_cod_mmk,
    p_received_cod_mmk, p_cod_deduction_mmk, btrim(p_settlement_reference), btrim(p_delivery_reference),
    nullif(btrim(p_deduction_note),''), p_income_basis, p_commission_mmk, p_delivery_charge_mmk,
    p_provider_share_mmk, v_actor
  ) returning * into v_saved;

  update public.be_thirdparty_finance_review_v1
  set verified_cash_received_mmk = p_received_cod_mmk, actual_settlement_posted = true, updated_at = now()
  where delivery_way_id = v_way;
  return to_jsonb(v_saved);
end;
$function$
$oldfn$ THEN RAISE EXCEPTION 'Confirmation definition changed; review patch'; END IF;
 IF (SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid='private.be_third_party_way_settlements'::regclass AND conname='be_third_party_way_settlements_check2') IS DISTINCT FROM $oldc$CHECK ((((income_basis = 'COMMISSION'::text) AND (commission_mmk IS NOT NULL) AND (commission_mmk >= (0)::numeric) AND (delivery_charge_mmk IS NULL) AND (provider_share_mmk IS NULL)) OR ((income_basis = 'DELIVERY_SHARE'::text) AND (commission_mmk IS NULL) AND (delivery_charge_mmk IS NOT NULL) AND (provider_share_mmk IS NOT NULL) AND (provider_share_mmk >= (0)::numeric) AND (delivery_charge_mmk >= provider_share_mmk)) OR ((income_basis = 'PROVIDER_COST'::text) AND (commission_mmk IS NULL) AND (delivery_charge_mmk IS NOT NULL) AND (delivery_charge_mmk = (0)::numeric) AND (provider_share_mmk IS NOT NULL) AND (provider_share_mmk > (0)::numeric) AND (expected_cod_mmk = (0)::numeric) AND (received_cod_mmk = (0)::numeric) AND (cod_deduction_mmk = (0)::numeric) AND (length(COALESCE(btrim(deduction_note), ''::text)) >= 8))))$oldc$ THEN RAISE EXCEPTION 'Income constraint changed; review patch'; END IF;
END $guard$;
CREATE OR REPLACE VIEW private.be_third_party_way_settlement_queue AS
 WITH candidate_ways AS (
         SELECT be_thirdparty_finance_review_v1.delivery_way_id
           FROM be_thirdparty_finance_review_v1
        UNION
         SELECT be_data_entry_parcel_details.delivery_way_id
           FROM be_data_entry_parcel_details
          WHERE be_data_entry_parcel_details.delivery_route_mode = ANY (ARRAY['ROYAL_EXPRESS'::text, 'HIGHWAY_BUS_STATION'::text])
        UNION
         SELECT be_provider_transfer_custody_v1.delivery_way_id
           FROM be_provider_transfer_custody_v1
        UNION
         SELECT be_party_wallet_ledger.source_key
           FROM be_party_wallet_ledger
          WHERE be_party_wallet_ledger.source_type = 'SERVICE_PROVIDER_PAYABLE'::text
        ), partner_cost AS (
         SELECT be_party_wallet_ledger.source_key,
            max(be_party_wallet_ledger.metadata ->> 'service_provider_code'::text) AS provider_code,
            sum(be_party_wallet_ledger.amount) FILTER (WHERE be_party_wallet_ledger.status = 'PENDING'::text) AS pending_cost_mmk
           FROM be_party_wallet_ledger
          WHERE be_party_wallet_ledger.source_type = 'SERVICE_PROVIDER_PAYABLE'::text
          GROUP BY be_party_wallet_ledger.source_key
        )
 SELECT p.delivery_way_id,
    COALESCE(NULLIF(p.merchant_id, ''::text), f.merchant_code) AS merchant_code,
    COALESCE(c.provider_code, f.provider_code, custody.provider_code, w.provider_code,
        CASE p.delivery_route_mode
            WHEN 'ROYAL_EXPRESS'::text THEN 'ROYAL EXPRESS'::text
            WHEN 'HIGHWAY_BUS_STATION'::text THEN 'H.TERMINAL DROP-OFF'::text
            ELSE NULL::text
        END) AS provider_code,
    COALESCE(c.outcome, f.cs_outcome, 'UNCONFIRMED'::text) AS outcome,
    COALESCE(c.revision, 0) AS cs_revision,
    c.evidence_ref AS cs_evidence_ref,
    custody.handover_manifest_ref,
    w.provider_code AS cost_ledger_provider,
    w.pending_cost_mmk,
    p.cod_amount + COALESCE(royal_fee.amount, 0::numeric) AS expected_cod_mmk,
    COALESCE(f.actual_settlement_posted, false) AS previously_posted,
    (COALESCE(c.outcome, f.cs_outcome, 'UNCONFIRMED'::text) = ANY (ARRAY['DELIVERED'::text, 'UNCONFIRMED'::text, 'HANDED_TO_PARTNER'::text])) AND COALESCE(NULLIF(p.merchant_id, ''::text), f.merchant_code) IS NOT NULL AND p.cod_amount >= 0::numeric AND NOT COALESCE(f.actual_settlement_posted, false) AS ready_for_finance,
    p.cod_amount AS registered_cod_mmk,
    royal_fee.amount AS additional_customer_delivery_fee_mmk
   FROM candidate_ways k
     JOIN LATERAL ( SELECT d.delivery_way_id,
            d.merchant_id,
            d.cod_amount,
            d.delivery_route_mode,
            d.amount_entry_type,
            d.item_price,
            d.delivery_charges,
            d.financial_quote
           FROM be_data_entry_parcel_details d
          WHERE d.delivery_way_id = k.delivery_way_id
          ORDER BY d.updated_at DESC NULLS LAST, d.id DESC
         LIMIT 1) p ON true
     LEFT JOIN be_thirdparty_finance_review_v1 f ON f.delivery_way_id = p.delivery_way_id
     LEFT JOIN be_thirdparty_cs_current_v1 c ON c.delivery_way_id = p.delivery_way_id
     LEFT JOIN partner_cost w ON w.source_key = p.delivery_way_id
     LEFT JOIN LATERAL ( SELECT h.provider_code,
            h.handover_manifest_ref
           FROM be_provider_transfer_custody_v1 h
          WHERE h.delivery_way_id = p.delivery_way_id
          ORDER BY h.physically_handed_over_at DESC NULLS LAST, h.id DESC
         LIMIT 1) custody ON true
     LEFT JOIN LATERAL ( SELECT (p.financial_quote ->> 'royal_partner_tariff_mmk'::text)::numeric AS amount
          WHERE p.delivery_route_mode = 'ROYAL_EXPRESS'::text AND upper(btrim(COALESCE(c.provider_code, f.provider_code, custody.provider_code, w.provider_code, 'ROYAL EXPRESS'::text))) = 'ROYAL EXPRESS'::text AND COALESCE(NULLIF(p.amount_entry_type, ''::text), p.financial_quote ->> 'amount_entry_type'::text) = 'ITEM_PRICE_PLUS_DECLARED_DELIVERY'::text AND p.item_price > 0::numeric AND p.cod_amount = p.item_price AND COALESCE(p.delivery_charges, 0::bigint) = 0 AND COALESCE(NULLIF(p.financial_quote ->> 'delivery_charges'::text, ''::text), '0'::text) = '0'::text AND jsonb_typeof(p.financial_quote -> 'royal_partner_tariff_mmk'::text) = 'number'::text AND ((p.financial_quote ->> 'royal_partner_tariff_mmk'::text)::numeric) > 0::numeric 
          UNION ALL
          SELECT CASE WHEN jsonb_typeof(p.financial_quote -> 'net_system_delivery_charge') = 'number'
                      THEN (p.financial_quote ->> 'net_system_delivery_charge')::numeric END AS amount
          WHERE upper(btrim(COALESCE(c.provider_code, f.provider_code, custody.provider_code, w.provider_code, ''))) = 'DK DELIVERY'
            AND upper(btrim(p.financial_quote ->> 'service_provider_code')) = 'DK DELIVERY'
            AND COALESCE(NULLIF(p.amount_entry_type, ''), p.financial_quote ->> 'amount_entry_type') = 'ITEM_PRICE_PLUS_DECLARED_DELIVERY'
            AND p.item_price > 0 AND p.cod_amount = p.item_price
            AND COALESCE(p.delivery_charges, 0) = 0
            AND p.financial_quote ->> 'delivery_charges' = '0'
            AND CASE WHEN jsonb_typeof(p.financial_quote -> 'net_system_delivery_charge') = 'number'
                     THEN (p.financial_quote ->> 'net_system_delivery_charge')::numeric > 0 ELSE false END
          ) royal_fee ON true
  WHERE private.be_current_operational_way_v1(p.delivery_way_id) AND NOT (EXISTS ( SELECT 1
           FROM be_delivery_way_id_aliases_v33 a
          WHERE a.alias_way_id = p.delivery_way_id)) AND (COALESCE(upper(c.provider_code), upper(f.provider_code), upper(custody.provider_code), upper(w.provider_code), ''::text) <> ALL (ARRAY['BRITIUM'::text, 'BRITIUM EXPRESS'::text])) AND COALESCE(upper(c.provider_code), upper(f.provider_code), upper(custody.provider_code), upper(w.provider_code), ''::text) !~~ '%BRANCH%'::text;
CREATE OR REPLACE FUNCTION public.be_finance_confirm_third_party_way_v1(p_way_id text, p_cs_revision integer, p_expected_cod_mmk numeric, p_provider_code text, p_delivery_reference text, p_settlement_reference text, p_received_cod_mmk numeric, p_cod_deduction_mmk numeric, p_deduction_note text, p_income_basis text, p_commission_mmk numeric, p_delivery_charge_mmk numeric, p_provider_share_mmk numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor uuid := private.be_require_third_party_finance();
  v_way text := nullif(btrim(p_way_id),'');
  v_provider text := upper(btrim(p_provider_code));
  v_queue private.be_third_party_way_settlement_queue%rowtype;
  v_cs public.be_thirdparty_cs_current_v1%rowtype;
  v_saved private.be_third_party_way_settlements%rowtype;
begin
  if v_way is null then raise exception 'Delivery Way ID is required'; end if;
  -- The CS workflow takes this row lock before it changes the review row.
  select * into v_cs from public.be_thirdparty_cs_current_v1 where delivery_way_id = v_way for update;
  perform pg_advisory_xact_lock(hashtextextended('third-party-way-settlement:' || v_way,0));
  if exists(select 1 from private.be_third_party_way_settlements where delivery_way_id = v_way) then
    raise exception 'This Way is already confirmed. Refresh to see its settlement.';
  end if;

  select * into v_queue from private.be_third_party_way_settlement_queue where delivery_way_id = v_way;
  if not found or v_queue.ready_for_finance is distinct from true then
    raise exception 'This Way requires delivery, merchant or COD follow-up before settlement';
  end if;
  if p_cs_revision is distinct from v_queue.cs_revision or p_expected_cod_mmk is distinct from v_queue.expected_cod_mmk then
    raise exception 'Way evidence or expected COD changed. Refresh and review it again.';
  end if;
  if v_provider is null or not exists (
    select 1 from public.be_data_entry_service_providers
    where provider_code = v_provider and is_active and provider_type in ('OUTSOURCE','TERMINAL')
  ) then
    raise exception 'Select an active third-party provider or terminal';
  end if;
  if v_cs.outcome = 'DELIVERED' and upper(btrim(v_cs.provider_code)) is distinct from v_provider then
    raise exception 'The provider must match the CS delivery confirmation. Ask CS to correct any discrepancy.';
  end if;
  if length(coalesce(btrim(p_delivery_reference),'')) not between 3 and 500
      or length(coalesce(btrim(p_settlement_reference),'')) not between 3 and 500
      or length(coalesce(p_deduction_note,'')) > 1000 then
    raise exception 'Enter valid delivery and settlement references';
  end if;
  if p_received_cod_mmk is null or p_cod_deduction_mmk is null
      or p_received_cod_mmk + p_cod_deduction_mmk is distinct from v_queue.expected_cod_mmk then
    raise exception 'COD received plus documented deductions must equal expected COD';
  end if;
  if exists (select 1 from unnest(array[p_received_cod_mmk,p_cod_deduction_mmk,p_commission_mmk,
      p_delivery_charge_mmk,p_provider_share_mmk]) as m(amount)
      where amount is not null and (amount < 0 or amount >= 1000000000000 or amount <> round(amount,2))) then
    raise exception 'Enter nonnegative MMK amounts with at most two decimal places';
  end if;


  -- Preserve exact COD reconciliation; make income validation actionable.
  if p_cod_deduction_mmk > 0 and length(coalesce(btrim(p_deduction_note),'')) < 8 then
    raise exception 'Explain the documented COD deduction in at least 8 characters.';
  end if;
  if p_income_basis is null or p_income_basis not in ('COMMISSION','DELIVERY_SHARE','PROVIDER_COST') then
    raise exception 'Select a valid Britium income basis.';
  end if;
  if p_income_basis='COMMISSION' and (p_commission_mmk is null or p_delivery_charge_mmk is not null or p_provider_share_mmk is not null) then
    raise exception 'Enter the verified Britium commission only.';
  end if;
  if p_income_basis='DELIVERY_SHARE' then
    if p_commission_mmk is not null or p_delivery_charge_mmk is null or p_provider_share_mmk is null then
      raise exception 'Enter the verified delivery charge and provider share.';
    end if;
    if p_provider_share_mmk > p_delivery_charge_mmk then
      if v_provider <> 'DK DELIVERY' then
        raise exception 'Provider share exceeds the delivery charge. Verify the statement and select the appropriate income basis.';
      elsif upper(btrim(coalesce(v_queue.provider_code,''))) <> 'DK DELIVERY' or length(coalesce(btrim(p_deduction_note),'')) < 8 then
        raise exception 'A DK delivery loss requires a matching DK Way and an explanation from the provider statement (at least 8 characters).';
      end if;
    end if;
  end if;

  if p_income_basis='PROVIDER_COST' and (
      v_queue.expected_cod_mmk is distinct from 0::numeric
      or p_received_cod_mmk is distinct from 0::numeric
      or p_cod_deduction_mmk is distinct from 0::numeric
      or p_delivery_charge_mmk is distinct from 0::numeric
      or coalesce(p_provider_share_mmk,0)<=0
      or p_commission_mmk is not null
      or length(coalesce(btrim(p_deduction_note),''))<8
  ) then
    raise exception 'Provider-only charges require zero customer COD, a positive fee, and an explanation from the statement';
  end if;

  insert into private.be_third_party_way_settlements (
    delivery_way_id, provider_code, merchant_code, cs_revision, expected_cod_mmk, received_cod_mmk,
    cod_deduction_mmk, settlement_reference, delivery_reference, deduction_note,
    income_basis, commission_mmk, delivery_charge_mmk, provider_share_mmk, confirmed_by
  ) values (
    v_way, v_provider, v_queue.merchant_code, nullif(v_queue.cs_revision,0), v_queue.expected_cod_mmk,
    p_received_cod_mmk, p_cod_deduction_mmk, btrim(p_settlement_reference), btrim(p_delivery_reference),
    nullif(btrim(p_deduction_note),''), p_income_basis, p_commission_mmk, p_delivery_charge_mmk,
    p_provider_share_mmk, v_actor
  ) returning * into v_saved;

  update public.be_thirdparty_finance_review_v1
  set verified_cash_received_mmk = p_received_cod_mmk, actual_settlement_posted = true, updated_at = now()
  where delivery_way_id = v_way;
  return to_jsonb(v_saved);
end;
$function$
;
ALTER TABLE private.be_third_party_way_settlements DROP CONSTRAINT be_third_party_way_settlements_check2, ADD CONSTRAINT be_third_party_way_settlements_check2 CHECK ((((income_basis = 'COMMISSION'::text) AND (commission_mmk IS NOT NULL) AND (commission_mmk >= (0)::numeric) AND (delivery_charge_mmk IS NULL) AND (provider_share_mmk IS NULL)) OR ((income_basis = 'DELIVERY_SHARE'::text) AND (commission_mmk IS NULL) AND (delivery_charge_mmk IS NOT NULL) AND (provider_share_mmk IS NOT NULL) AND (provider_share_mmk >= (0)::numeric) AND (delivery_charge_mmk >= (0)::numeric) AND ((delivery_charge_mmk >= provider_share_mmk) OR (provider_code = 'DK DELIVERY'::text AND length(COALESCE(btrim(deduction_note), ''::text)) >= 8))) OR ((income_basis = 'PROVIDER_COST'::text) AND (commission_mmk IS NULL) AND (delivery_charge_mmk IS NOT NULL) AND (delivery_charge_mmk = (0)::numeric) AND (provider_share_mmk IS NOT NULL) AND (provider_share_mmk > (0)::numeric) AND (expected_cod_mmk = (0)::numeric) AND (received_cod_mmk = (0)::numeric) AND (cod_deduction_mmk = (0)::numeric) AND (length(COALESCE(btrim(deduction_note), ''::text)) >= 8))));
