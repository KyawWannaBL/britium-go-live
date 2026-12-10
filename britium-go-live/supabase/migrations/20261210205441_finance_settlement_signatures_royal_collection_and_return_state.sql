-- Finance signers do not require a mobile workforce account.
CREATE OR REPLACE FUNCTION public.be_finance_field_settlement_sign_v1(p_work_date date, p_wayplan_id text, p_signed_name text, p_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
declare
  v_role text := public.be_current_role();
  v_code text;
  v_key text;
  v_row public.be_field_finance_settlements_v1%rowtype;
begin
  if auth.uid() is null then return jsonb_build_object('ok',false,'code','AUTH_REQUIRED'); end if;
  if v_role in ('rider', 'driver', 'helper') then
    v_code := upper(coalesce(public.be_current_field_team_identity()->>'worker_code', ''));
  end if;
  if nullif(btrim(coalesce(p_signed_name,'')),'') is null then
    return jsonb_build_object('ok',false,'code','SIGNED_NAME_REQUIRED');
  end if;

  perform public.be_finance_field_settlement_center_v1(p_work_date);

  select * into v_row
  from public.be_field_finance_settlements_v1
  where work_date=p_work_date and wayplan_id=p_wayplan_id
  for update;

  if not found then return jsonb_build_object('ok',false,'code','SETTLEMENT_NOT_FOUND'); end if;
  if v_row.status='CLEARED' then return jsonb_build_object('ok',true,'status','CLEARED','already_applied',true); end if;

  if v_role in ('finance','accountant','superadmin','super_admin') then
    v_key := 'finance';
  elsif v_role='rider' and v_code=upper(coalesce(v_row.rider_code,'')) then
    v_key := 'rider';
  elsif v_role='driver' and v_code=upper(coalesce(v_row.driver_code,'')) then
    v_key := 'driver';
  elsif v_role='helper' and v_code=upper(coalesce(v_row.helper_code,'')) then
    v_key := 'helper';
  else
    return jsonb_build_object('ok',false,'code','SIGNER_NOT_ASSIGNED_TO_SETTLEMENT');
  end if;

  update public.be_field_finance_settlements_v1
  set party_signatures = coalesce(party_signatures,'{}'::jsonb) ||
      jsonb_build_object(v_key,jsonb_build_object(
        'signed_name',btrim(p_signed_name),
        'auth_user_id',auth.uid(),
        'role',v_role,
        'worker_code',nullif(v_code,''),
        'email',lower(coalesce(auth.jwt()->>'email','')),
        'signed_at',now(),
        'note',nullif(btrim(coalesce(p_note,'')),'')
      )),
      updated_at=now()
  where id=v_row.id;

  return jsonb_build_object('ok',true,'status','SIGNED','signer',v_key,'wayplan_id',p_wayplan_id);
end
$function$;

-- Add the recorded Royal customer delivery tariff only when registration used
-- item price plus delivery and stored the item price alone as COD.
create or replace view private.be_third_party_way_settlement_queue as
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
    p.cod_amount + coalesce(royal_fee.amount, 0) AS expected_cod_mmk,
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
     LEFT JOIN LATERAL (
       SELECT (p.financial_quote ->> 'royal_partner_tariff_mmk')::numeric AS amount
       WHERE p.delivery_route_mode = 'ROYAL_EXPRESS'
         AND upper(btrim(coalesce(c.provider_code, f.provider_code, custody.provider_code, w.provider_code, 'ROYAL EXPRESS'))) = 'ROYAL EXPRESS'
         AND coalesce(nullif(p.amount_entry_type, ''), p.financial_quote ->> 'amount_entry_type') = 'ITEM_PRICE_PLUS_DECLARED_DELIVERY'
         AND p.item_price > 0
         AND p.cod_amount = p.item_price
         AND coalesce(p.delivery_charges, 0) = 0
         AND coalesce(nullif(p.financial_quote ->> 'delivery_charges', ''), '0') = '0'
         AND jsonb_typeof(p.financial_quote -> 'royal_partner_tariff_mmk') = 'number'
         AND (p.financial_quote ->> 'royal_partner_tariff_mmk')::numeric > 0
     ) royal_fee ON true
  WHERE private.be_current_operational_way_v1(p.delivery_way_id) AND NOT (EXISTS ( SELECT 1
           FROM public.be_delivery_way_id_aliases_v33 a
          WHERE a.alias_way_id = p.delivery_way_id)) AND (COALESCE(upper(c.provider_code), upper(f.provider_code), upper(custody.provider_code), upper(w.provider_code), ''::text) <> ALL (ARRAY['BRITIUM'::text, 'BRITIUM EXPRESS'::text])) AND COALESCE(upper(c.provider_code), upper(f.provider_code), upper(custody.provider_code), upper(w.provider_code), ''::text) !~~ '%BRANCH%'::text;

-- Reconcile the display status when registration is stale and there is warehouse evidence.
-- Keep payout eligibility and the parcel's operational record under their existing authorities.
do $migration$
declare
  v_definition text := pg_get_functiondef('public.be_finance_settlement_snapshot_v3(text,text,integer)'::regprocedure);
  v_before text := '      to_jsonb(q) as source_json,';
  v_after text := $body$
      case
        when upper(btrim(coalesce(q.status, ''))) <> 'REGISTERED' then to_jsonb(q)
        else to_jsonb(q) || jsonb_build_object('status', coalesce(
          (select case
             when upper(btrim(coalesce(d.parcel_status, ''))) in ('RTO', 'RETURN_SCANNED', 'RETURNED_FOR_REATTEMPT') then d.parcel_status
             when upper(btrim(coalesce(d.parcel_status, ''))) in ('', 'REGISTERED')
                  and greatest(d.return_scanned_at, scan.scanned_at) is not null
                  and (d.dispatch_scanned_at is null
                    or greatest(d.return_scanned_at, scan.scanned_at) > d.dispatch_scanned_at)
               then 'RETURN_SCANNED'
             when upper(btrim(coalesce(d.parcel_status, ''))) in ('', 'REGISTERED')
                  and d.dispatch_scanned_at is not null then 'DISPATCH_SCANNED'
           end
           from (values (1)) as anchor(dummy)
           left join lateral (select p.parcel_status, p.return_scanned_at, p.dispatch_scanned_at
                 from public.be_data_entry_parcel_details p where p.delivery_way_id = q.delivery_way_id
                 order by p.updated_at desc nulls last, p.id desc limit 1) d on true
           left join lateral (
             select max(s.scanned_at) as scanned_at
             from public.be_warehouse_return_scans_v39 s
             where upper(s.delivery_way_id) = upper(q.delivery_way_id)
           ) scan on true),
          q.status
        ))
      end as source_json,
$body$;
begin
  if strpos(v_definition, v_after) > 0 then return; end if;
  if length(v_definition) - length(replace(v_definition, v_before, '')) <> length(v_before) then
    raise exception 'Merchant settlement snapshot changed. Review the source before patching.';
  end if;
  execute replace(v_definition, v_before, v_after);
end
$migration$;
