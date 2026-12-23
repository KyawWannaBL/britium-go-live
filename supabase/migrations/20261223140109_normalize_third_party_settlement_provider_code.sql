-- Normalize effective partner code for settlement dropdown/validation.
-- Replace a private read-only view; no parcel, ledger or settlement records are written.
CREATE OR REPLACE VIEW private.be_third_party_way_settlement_queue AS
 WITH candidate_ways AS (
         SELECT be_thirdparty_finance_review_v1.delivery_way_id
           FROM public.be_thirdparty_finance_review_v1
        UNION
         SELECT be_data_entry_parcel_details.delivery_way_id
           FROM public.be_data_entry_parcel_details
          WHERE be_data_entry_parcel_details.delivery_route_mode = ANY (ARRAY['ROYAL_EXPRESS'::text, 'HIGHWAY_BUS_STATION'::text])
        UNION
         SELECT be_provider_transfer_custody_v1.delivery_way_id
           FROM public.be_provider_transfer_custody_v1
        UNION
         SELECT be_party_wallet_ledger.source_key
           FROM public.be_party_wallet_ledger
          WHERE be_party_wallet_ledger.source_type = 'SERVICE_PROVIDER_PAYABLE'::text
        ), partner_cost AS (
         SELECT be_party_wallet_ledger.source_key,
            max(be_party_wallet_ledger.metadata ->> 'service_provider_code'::text) AS provider_code,
            sum(be_party_wallet_ledger.amount) FILTER (WHERE be_party_wallet_ledger.status = 'PENDING'::text) AS pending_cost_mmk
           FROM public.be_party_wallet_ledger
          WHERE be_party_wallet_ledger.source_type = 'SERVICE_PROVIDER_PAYABLE'::text
          GROUP BY be_party_wallet_ledger.source_key
        )
 SELECT p.delivery_way_id,
    COALESCE(NULLIF(p.merchant_id, ''::text), f.merchant_code) AS merchant_code,
    upper(btrim(COALESCE(c.provider_code, f.provider_code, custody.provider_code, w.provider_code,
        CASE p.delivery_route_mode
            WHEN 'ROYAL_EXPRESS'::text THEN 'ROYAL EXPRESS'::text
            WHEN 'HIGHWAY_BUS_STATION'::text THEN 'H.TERMINAL DROP-OFF'::text
            ELSE NULL::text
        END))) AS provider_code,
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
           FROM public.be_data_entry_parcel_details d
          WHERE d.delivery_way_id = k.delivery_way_id
          ORDER BY d.updated_at DESC NULLS LAST, d.id DESC
         LIMIT 1) p ON true
     LEFT JOIN public.be_thirdparty_finance_review_v1 f ON f.delivery_way_id = p.delivery_way_id
     LEFT JOIN public.be_thirdparty_cs_current_v1 c ON c.delivery_way_id = p.delivery_way_id
     LEFT JOIN partner_cost w ON w.source_key = p.delivery_way_id
     LEFT JOIN LATERAL ( SELECT h.provider_code,
            h.handover_manifest_ref
           FROM public.be_provider_transfer_custody_v1 h
          WHERE h.delivery_way_id = p.delivery_way_id
          ORDER BY h.physically_handed_over_at DESC NULLS LAST, h.id DESC
         LIMIT 1) custody ON true
     LEFT JOIN LATERAL ( SELECT (p.financial_quote ->> 'royal_partner_tariff_mmk'::text)::numeric AS amount
          WHERE p.delivery_route_mode = 'ROYAL_EXPRESS'::text AND upper(btrim(COALESCE(c.provider_code, f.provider_code, custody.provider_code, w.provider_code, 'ROYAL EXPRESS'::text))) = 'ROYAL EXPRESS'::text AND COALESCE(NULLIF(p.amount_entry_type, ''::text), p.financial_quote ->> 'amount_entry_type'::text) = 'ITEM_PRICE_PLUS_DECLARED_DELIVERY'::text AND p.item_price > 0::numeric AND p.cod_amount = p.item_price AND COALESCE(p.delivery_charges, 0::bigint) = 0 AND COALESCE(NULLIF(p.financial_quote ->> 'delivery_charges'::text, ''::text), '0'::text) = '0'::text AND jsonb_typeof(p.financial_quote -> 'royal_partner_tariff_mmk'::text) = 'number'::text AND ((p.financial_quote ->> 'royal_partner_tariff_mmk'::text)::numeric) > 0::numeric
        UNION ALL
         SELECT
                CASE
                    WHEN jsonb_typeof(p.financial_quote -> 'net_system_delivery_charge'::text) = 'number'::text THEN (p.financial_quote ->> 'net_system_delivery_charge'::text)::numeric
                    ELSE NULL::numeric
                END AS amount
          WHERE upper(btrim(COALESCE(c.provider_code, f.provider_code, custody.provider_code, w.provider_code, ''::text))) = 'DK DELIVERY'::text AND upper(btrim(p.financial_quote ->> 'service_provider_code'::text)) = 'DK DELIVERY'::text AND COALESCE(NULLIF(p.amount_entry_type, ''::text), p.financial_quote ->> 'amount_entry_type'::text) = 'ITEM_PRICE_PLUS_DECLARED_DELIVERY'::text AND p.item_price > 0::numeric AND p.cod_amount = p.item_price AND COALESCE(p.delivery_charges, 0::bigint) = 0 AND (p.financial_quote ->> 'delivery_charges'::text) = '0'::text AND
                CASE
                    WHEN jsonb_typeof(p.financial_quote -> 'net_system_delivery_charge'::text) = 'number'::text THEN ((p.financial_quote ->> 'net_system_delivery_charge'::text)::numeric) > 0::numeric
                    ELSE false
                END) royal_fee ON true
  WHERE private.be_current_operational_way_v1(p.delivery_way_id) AND NOT (EXISTS ( SELECT 1
           FROM public.be_delivery_way_id_aliases_v33 a
          WHERE a.alias_way_id = p.delivery_way_id)) AND (COALESCE(upper(c.provider_code), upper(f.provider_code), upper(custody.provider_code), upper(w.provider_code), ''::text) <> ALL (ARRAY['BRITIUM'::text, 'BRITIUM EXPRESS'::text])) AND COALESCE(upper(c.provider_code), upper(f.provider_code), upper(custody.provider_code), upper(w.provider_code), ''::text) !~~ '%BRANCH%'::text;
