-- Use the approved partner reference only when the parcel already has a delivered outcome.
-- A Customer Service outcome always takes precedence.
CREATE OR REPLACE VIEW private.be_merchant_shipments_v2 AS
 SELECT COALESCE(NULLIF(d.delivery_way_id, ''::text), w.delivery_way_id) AS delivery_way_id,
    w.waybill_no,
    COALESCE(d.pickup_id, w.pickup_id) AS pickup_id,
    upper(COALESCE(d.merchant_id, w.merchant_code)) AS merchant_code,
    COALESCE(d.recipient_name, w.recipient_name) AS recipient_name,
    COALESCE(d.contact_no_1, w.recipient_phone) AS recipient_phone,
    COALESCE(d.recipient_address, w.recipient_address, w.delivery_address) AS recipient_address,
    COALESCE(d.township, w.township) AS township,
    COALESCE(d.actual_collect, d.cod_amount, w.cod_amount) AS cod_amount,
    COALESCE(d.weight_kg, w.weight_kg) AS weight_kg,
    COALESCE(w.status, d.parcel_status, 'REGISTERED'::text) AS status,
    COALESCE(w.dispatch_status,
        CASE
            WHEN d.dispatch_scanned_at IS NOT NULL THEN 'DISPATCHED'::text
            ELSE NULL::text
        END) AS dispatch_status,
    COALESCE(w.warehouse_status, d.warehouse_status) AS warehouse_status,
    w.rider_status,
    w.delivered_at,
    d.return_scanned_at AS last_return_scanned_at,
    COALESCE(x.provider_code, f.provider_code) AS provider,
    COALESCE(x.outcome, CASE WHEN f.delivery_way_id IS NOT NULL THEN 'DELIVERED'::text END) AS provider_outcome,
    COALESCE(x.updated_at, f.confirmed_at) AS provider_updated_at,
    COALESCE(NULLIF(d.financial_quote ->> 'service_provider_code'::text, ''::text), NULLIF(d.financial_quote ->> 'provider_code'::text, ''::text)) AS planned_provider,
    COALESCE(d.is_printed, false) OR d.printed_at IS NOT NULL OR (upper(COALESCE(d.print_status, ''::text)) = ANY (ARRAY['PRINTED'::text, 'PUBLISHED'::text, 'CREATED'::text])) OR w.id IS NOT NULL AS waybill_published,
    COALESCE(d.created_at, w.created_at) AS created_at,
    GREATEST(d.updated_at, w.updated_at) AS updated_at
   FROM be_data_entry_parcel_details d
     FULL JOIN be_waybill_ledger w ON w.delivery_way_id = d.delivery_way_id AND upper(w.merchant_code) = upper(d.merchant_id)
     LEFT JOIN be_thirdparty_cs_current_v1 x ON x.delivery_way_id = COALESCE(NULLIF(d.delivery_way_id, ''::text), w.delivery_way_id) AND upper(x.merchant_code) = upper(COALESCE(d.merchant_id, w.merchant_code))
     LEFT JOIN private.be_third_party_way_settlements f
       ON x.delivery_way_id IS NULL
       AND f.delivery_way_id = COALESCE(NULLIF(d.delivery_way_id, ''), w.delivery_way_id)
       AND upper(btrim(f.merchant_code)) = upper(btrim(COALESCE(d.merchant_id, w.merchant_code)))
       AND upper(btrim(COALESCE(w.status, d.parcel_status, ''))) = 'DELIVERED'
  WHERE NULLIF(COALESCE(NULLIF(d.delivery_way_id, ''::text), w.delivery_way_id), ''::text) IS NOT NULL;
