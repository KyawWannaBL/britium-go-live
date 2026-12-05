-- Preserve blank workbook delivery charges before the prepaid normalizer can rewrite them.
do $migration$
declare
  v_definition text := pg_get_functiondef('public.be_data_entry_financial_v2_calculate(jsonb)'::regprocedure);
  v_old_declaration constant text := 'v_payload jsonb := public.be_normalize_prepaid_input(p_payload);';
  v_new_declaration constant text := $declarations$v_requested_base boolean := coalesce(p_payload#>'{collection_pricing_input,usePublishedBase}'='true'::jsonb,false)
    and nullif(btrim(p_payload->>'delivery_charges'),'') is null
    and upper(btrim(coalesce(p_payload->>'amount_entry_type',''))) in
      ('ITEM_PRICE_PLUS_DECLARED_DELIVERY','TOTAL_AMOUNT_INCLUDING_DELIVERY','DELIVERY_CHARGE_ONLY');
  v_payload jsonb := public.be_normalize_prepaid_input(
    case when v_requested_base then p_payload||jsonb_build_object('delivery_charges',0) else p_payload end);$declarations$;
  v_old_gate constant text := $gate$v_auto_base := coalesce(v_payload#>'{collection_pricing_input,usePublishedBase}'='true'::jsonb,false)
    and nullif(v_payload->>'delivery_charges','') is null
    and v_type in ('ITEM_PRICE_PLUS_DECLARED_DELIVERY','TOTAL_AMOUNT_INCLUDING_DELIVERY','DELIVERY_CHARGE_ONLY');$gate$;
begin
  if strpos(v_definition,v_new_declaration)>0 then return; end if;
  v_definition := replace(v_definition,
    'and nullif(p_payload->>''delivery_charges'','''') is null',
    'and nullif(v_payload->>''delivery_charges'','''') is null');
  if strpos(v_definition,v_old_declaration)=0 or strpos(v_definition,v_old_gate)=0 then
    raise exception 'Registration v16 calculator must be installed before applying this migration.';
  end if;
  execute replace(replace(v_definition,v_old_declaration,v_new_declaration),v_old_gate,'v_auto_base := v_requested_base;');
end
$migration$;
