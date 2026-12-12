do $patch$
declare
  v_def text;
  v_marker text;
begin
  -- An entry-stage finance confirmation is different from payment/settlement.
  -- Actual Wayplan, dispatch, finance locks, payment and settlement remain blockers.
  v_def := pg_get_functiondef('private.be_data_entry_edit_locked(text)'::regprocedure);
  v_marker := 'in (''PAID'',''SETTLED'',''CONFIRMED'',''APPROVED'',''CLOSED'')';
  if strpos(v_def,v_marker)=0 then raise exception 'Unexpected Data Entry finance-stage edit guard'; end if;
  execute replace(v_def,v_marker,'in (''PAID'',''SETTLED'',''CLOSED'')');

  -- Compare the reviewed numbers against the exact quote used by the save,
  -- before any parcel, finance, or audit writes from that calculation.
  v_def := pg_get_functiondef('public.be_data_entry_financial_v2_save_v13_2_unbounded(jsonb)'::regprocedure);
  v_marker := '  v_data := v_calc -> ''data'';';
  if strpos(v_def,v_marker)=0 then raise exception 'Unexpected registration calculator contract'; end if;
  execute replace(v_def,v_marker,v_marker||$guard$
  if jsonb_typeof(p_payload->'expected_registration_quote') = 'object' and exists (
    select 1 from jsonb_each(p_payload->'expected_registration_quote') expected(field, value)
    where expected.field in (
      'cod_amount','delivery_charges','backend_calculated_delivery_surcharges',
      'weight_surcharge','net_system_delivery_charge','merchant_final_settlement_amount'
    ) and (
      case when jsonb_typeof(expected.value) = 'number' and (v_data->>expected.field) ~ '^-?[0-9]+([.][0-9]+)?$'
        then (expected.value #>> '{}')::numeric is distinct from (v_data->>expected.field)::numeric
        else true
      end
    )
  ) then
    return jsonb_build_object('ok',false,'persisted',false,'errors',jsonb_build_array(
      jsonb_build_object('code','REGISTRATION_QUOTE_CHANGED',
        'message','Calculated charges changed after the last review. Select Calculate, review the amounts, and save again.')));
  end if;
$guard$);
end;
$patch$;
