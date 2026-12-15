create table private.be_way_cod_reconciliation_drafts (
  delivery_way_id text primary key,
  merchant_id text not null,
  inputs jsonb not null,
  calculation jsonb not null,
  version integer not null check (version > 0),
  updated_by uuid not null,
  updated_at timestamptz not null default now()
);
alter table private.be_way_cod_reconciliation_drafts enable row level security;
revoke all on private.be_way_cod_reconciliation_drafts from public, anon, authenticated;

-- A draft reconciles cash flows without posting a payment or closing a Way.
create function public.be_finance_way_cod_reconciliation(
  p_way_id text, p_inputs jsonb default null, p_expected_version integer default null, p_save boolean default false
)
returns jsonb
language plpgsql security definer set search_path = ''
as $function$
declare
  v_role text := upper(coalesce(public.be_finance_assert_internal_v3(), ''));
  v_way text := upper(btrim(p_way_id));
  v_way_row public.be_data_entry_parcel_details%rowtype;
  v_queue record;
  v_provider private.be_third_party_way_settlements%rowtype;
  v_previous private.be_way_cod_reconciliation_drafts%rowtype;
  v_inputs jsonb;
  v_amounts jsonb;
  v_calculation jsonb;
  v_mode text;
  v_gross numeric;
  v_remitted numeric;
  v_provider_deductions numeric;
  v_merchant_deductions numeric;
  v_advance numeric;
  v_delivery_fee numeric;
  v_fee_received numeric;
  v_britium_fee numeric;
  v_payable numeric;
  v_separate_fee numeric;
  v_timing text;
  v_version integer;
  v_locked boolean;
  v_can_save boolean := v_role in ('FINANCE_CREATOR','FINANCE_ADMIN','FINANCE','FINANCE_MANAGER','ACCOUNTS','ADMIN','SUPERADMIN');
begin
  if v_role = '' or auth.uid() is null then
    raise exception 'Finance access is required.' using errcode='42501';
  end if;
  -- A confirmed ID takes precedence over an alias with the same text.
  if not exists(select 1 from public.be_data_entry_parcel_details d where d.delivery_way_id=v_way) then
    v_way := coalesce((select a.canonical_way_id from public.be_delivery_way_id_aliases_v33 a where a.alias_way_id=v_way),v_way);
  end if;
  if p_save then
    if not v_can_save then raise exception 'This role cannot save reconciliations.' using errcode='42501'; end if;
    if p_inputs is null or p_expected_version is null then
      raise exception 'Refresh the draft before saving.';
    end if;
    perform pg_advisory_xact_lock(hashtextextended('way-cod-reconciliation:'||v_way,0));
    perform 1 from public.be_data_entry_parcel_details d where d.delivery_way_id=v_way order by d.id for update;
  end if;
  select d.* into strict v_way_row from public.be_data_entry_parcel_details d where d.delivery_way_id=v_way;
  select q.parcel_id,q.merchant_id,q.merchant_final_settlement_amount,q.customer_total_collection,q.status
    into strict v_queue from public.be_v_finance_merchant_settlement_queue_v2 q where q.delivery_way_id=v_way;
  if nullif(btrim(v_queue.merchant_id),'') is null then raise exception 'This Way needs a resolved merchant.'; end if;
  select s.* into v_provider from private.be_third_party_way_settlements s where s.delivery_way_id=v_way;
  select d.* into v_previous from private.be_way_cod_reconciliation_drafts d where d.delivery_way_id=v_way;
  v_version := coalesce(v_previous.version,0);
  v_locked := exists (select 1 from public.be_finance_settlement_batch_items_v3 i where i.parcel_id=v_queue.parcel_id and i.active)
              or exists (select 1 from public.parcels p where p.id=v_queue.parcel_id and p.financial_settled_at is not null);
  v_timing := private.be_merchant_cod_settlement_timing(v_queue.merchant_id,v_way,v_queue.customer_total_collection);
  v_inputs := coalesce(p_inputs,v_previous.inputs,jsonb_build_object(
    'mode',case when v_provider.delivery_way_id is not null
      or v_way_row.financial_quote->>'service_provider_code' = 'ROYAL EXPRESS' then 'THIRD_PARTY' else 'DIRECT' end,
    'delivery_fee_handling','SEPARATE'));
  if jsonb_typeof(v_inputs) <> 'object' then raise exception 'Invalid reconciliation details.'; end if;
  v_mode := coalesce(v_inputs->>'mode','');
  if v_mode not in ('DIRECT','THIRD_PARTY')
    or coalesce(v_inputs->>'delivery_fee_handling','') not in ('SEPARATE','NETTED') then
    raise exception 'Select the collection route and delivery fee handling.';
  end if;
  if v_mode='DIRECT' and v_provider.delivery_way_id is not null then
    raise exception 'This Way has confirmed third-party remittance. Use Third-party COD.';
  end if;
  v_amounts := jsonb_strip_nulls(jsonb_build_object(
    'advance',v_inputs->'advance','merchant_provider_deductions',v_inputs->'merchant_provider_deductions',
    'merchant_delivery_fee',v_inputs->'merchant_delivery_fee','merchant_delivery_received',v_inputs->'merchant_delivery_received',
    'britium_fee',v_inputs->'britium_fee','gross_cod',v_inputs->'gross_cod',
    'provider_remitted',v_inputs->'provider_remitted','provider_deductions',v_inputs->'provider_deductions'));
  if exists(select 1 from jsonb_each(v_amounts) a where jsonb_typeof(a.value)<>'number'
      or (a.value#>>'{}') !~ '^[0-9]{1,12}([.][0-9]{1,2})?$') then
    raise exception 'Enter nonnegative MMK amounts with at most two decimals.';
  end if;
  v_advance := coalesce((v_amounts->>'advance')::numeric,0);
  v_delivery_fee := coalesce((v_amounts->>'merchant_delivery_fee')::numeric,0);
  v_fee_received := coalesce((v_amounts->>'merchant_delivery_received')::numeric,0);
  v_britium_fee := coalesce((v_amounts->>'britium_fee')::numeric,0);
  v_merchant_deductions := coalesce((v_amounts->>'merchant_provider_deductions')::numeric,0);
  if v_mode='THIRD_PARTY' then
    v_gross := coalesce(v_provider.expected_cod_mmk,(v_amounts->>'gross_cod')::numeric,v_way_row.item_price,0);
    v_provider_deductions := coalesce(v_provider.cod_deduction_mmk,(v_amounts->>'provider_deductions')::numeric,0);
    v_remitted := coalesce(v_provider.received_cod_mmk,(v_amounts->>'provider_remitted')::numeric);
    if v_remitted is not null and v_remitted + v_provider_deductions <> v_gross then
      raise exception 'Provider remittance and total provider deductions must add up to customer COD.';
    end if;
    if v_merchant_deductions > v_provider_deductions then
      raise exception 'Merchant-borne provider deductions cannot exceed the provider statement deductions.';
    end if;
  else
    v_gross := coalesce(v_queue.customer_total_collection,0);
    v_provider_deductions := 0;
    v_merchant_deductions := 0;
    if v_britium_fee <> 0 then
      raise exception 'Direct COD uses the existing merchant payable, which already includes Britium charges.';
    end if;
  end if;
  if v_fee_received > v_delivery_fee then
    raise exception 'Merchant delivery fee received cannot exceed the fee due.';
  end if;
  if v_advance > v_gross then raise exception 'Advance cannot exceed the customer COD basis.'; end if;
  v_separate_fee := v_delivery_fee-v_fee_received;
  v_payable := case when v_mode='DIRECT' then v_queue.merchant_final_settlement_amount
    when v_remitted is not null then v_gross-v_merchant_deductions-v_britium_fee end
    - v_advance - case when v_inputs->>'delivery_fee_handling'='NETTED' then v_separate_fee else 0 end;
  v_calculation := jsonb_build_object('gross_cod',v_gross,'provider_remitted',v_remitted,
    'provider_deductions',v_provider_deductions,'britium_borne_provider_deductions',v_provider_deductions-v_merchant_deductions,
    'existing_merchant_payable',v_queue.merchant_final_settlement_amount,
    'merchant_delivery_outstanding',case when v_inputs->>'delivery_fee_handling'='SEPARATE' then v_separate_fee else 0 end,
    'merchant_payout',case when v_payable is not null then greatest(v_payable,0) end,
    'merchant_recovery',case when v_payable is not null then greatest(-v_payable,0) end,
    'has_balance',v_payable is not null,'net_balance',v_payable);
  if p_save then
    if v_locked then raise exception 'This Way is already settled or in an active batch.'; end if;
    if v_version is distinct from p_expected_version then raise exception 'The draft changed. Reload it and try again.' using errcode='40001'; end if;
    if v_mode='THIRD_PARTY' and v_provider_deductions>0 and not (v_amounts ? 'merchant_provider_deductions') then
      raise exception 'Confirm how much of the provider deductions the merchant bears. Enter zero if Britium bears all of it.';
    end if;
    if v_advance>0 and length(btrim(coalesce(v_inputs->>'advance_reference',''))) not between 3 and 200 then
      raise exception 'Add the pickup advance payment reference.';
    end if;
    if v_fee_received>0 and length(btrim(coalesce(v_inputs->>'fee_receipt_reference',''))) not between 3 and 200 then
      raise exception 'Add the merchant delivery fee receipt reference.';
    end if;
    if v_mode='THIRD_PARTY' and v_provider.delivery_way_id is null and v_remitted is not null
      and length(btrim(coalesce(v_inputs->>'statement_reference',''))) not between 3 and 200 then
      raise exception 'Add the provider remittance statement reference.';
    end if;
    if octet_length(v_inputs::text)>5000 then raise exception 'Reconciliation details are too long.'; end if;
    insert into private.be_way_cod_reconciliation_drafts as d
      (delivery_way_id,merchant_id,inputs,calculation,version,updated_by)
    values(v_way,v_queue.merchant_id,v_inputs,v_calculation,v_version+1,auth.uid())
    on conflict(delivery_way_id) do update set merchant_id=excluded.merchant_id,inputs=excluded.inputs,
      calculation=excluded.calculation,version=excluded.version,updated_by=excluded.updated_by,updated_at=now()
    returning version into v_version;
    perform public.be_finance_audit_v3('COD_RECONCILIATION_DRAFT_SAVED','WAY',v_way,
      case when v_previous.version is not null then to_jsonb(v_previous) end,
      jsonb_build_object('merchant_id',v_queue.merchant_id,'inputs',v_inputs,'calculation',v_calculation,'version',v_version),
      'Per-Way COD reconciliation draft');
  end if;
  return jsonb_build_object('way_id',v_way,'merchant_id',v_queue.merchant_id,
    'status',v_queue.status,'settlement_timing',v_timing,'version',v_version,
    'can_save',v_can_save and not v_locked,'locked',v_locked,
    'provider_confirmed',v_provider.delivery_way_id is not null,
    'confirmed_statement_reference',v_provider.settlement_reference,'inputs',v_inputs,'calculation',v_calculation);
exception when no_data_found then raise exception 'Way ID was not found in the merchant settlement queue.';
when too_many_rows then raise exception 'Way ID matches more than one record and needs reconciliation.';
end;
$function$;
revoke all on function public.be_finance_way_cod_reconciliation(text,jsonb,integer,boolean) from public,anon;
grant execute on function public.be_finance_way_cod_reconciliation(text,jsonb,integer,boolean) to authenticated;
