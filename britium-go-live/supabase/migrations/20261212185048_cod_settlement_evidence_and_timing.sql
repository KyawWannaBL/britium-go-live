-- Separate provider-only costs from collections. Existing balances and references stay intact.
alter table private.be_third_party_way_settlements
  drop constraint be_third_party_way_settlements_income_basis_check,
  drop constraint be_third_party_way_settlements_check2,
  add constraint be_third_party_way_settlements_income_basis_check
    check (income_basis in ('COMMISSION','DELIVERY_SHARE','PROVIDER_COST')),
  add constraint be_third_party_way_settlements_check2 check (
    (income_basis='COMMISSION' and commission_mmk is not null and commission_mmk>=0
      and delivery_charge_mmk is null and provider_share_mmk is null)
    or (income_basis='DELIVERY_SHARE' and commission_mmk is null
      and delivery_charge_mmk is not null and provider_share_mmk is not null
      and provider_share_mmk>=0 and delivery_charge_mmk>=provider_share_mmk)
    or (income_basis='PROVIDER_COST' and commission_mmk is null
      and delivery_charge_mmk is not null and delivery_charge_mmk=0
      and provider_share_mmk is not null and provider_share_mmk>0
      and expected_cod_mmk=0 and received_cod_mmk=0 and cod_deduction_mmk=0
      and length(coalesce(btrim(deduction_note),''))>=8)
  );

-- Direct branch advance settings and merchant exclusions are independent of posting.
create table private.be_cod_advance_regions (
  region_code text primary key,
  direct_provider text not null,
  enabled boolean not null default false,
  exclusive_cod_limit_mmk numeric check (exclusive_cod_limit_mmk > 0),
  check (not enabled or exclusive_cod_limit_mmk is not null)
);
insert into private.be_cod_advance_regions values
  ('YANGON','BRITIUM',true,200000),
  ('MANDALAY','MDY BRANCH',false,null);

create table private.be_cod_after_delivery_merchants (
  merchant_code text primary key references public.be_master_merchants(merchant_code),
  reason text not null check (length(btrim(reason))>=3)
);
alter table private.be_cod_advance_regions enable row level security;
alter table private.be_cod_after_delivery_merchants enable row level security;
revoke all on private.be_cod_advance_regions,private.be_cod_after_delivery_merchants from public,anon,authenticated;

create function private.be_merchant_cod_settlement_timing(p_merchant text,p_way text,p_cod numeric)
returns text language sql stable security definer set search_path = ''
as $$
  select case
    when coalesce(p_cod,0)<=0 then 'NO_CUSTOMER_COD'
    when exists(select 1 from private.be_cod_after_delivery_merchants m where m.merchant_code=p_merchant)
      then 'AFTER_DELIVERY'
    when exists (
      select 1 from private.be_cod_advance_regions a
      join public.be_data_entry_parcel_details d on d.delivery_region=a.region_code
        and d.financial_quote->>'service_provider_code'=a.direct_provider
      where a.enabled and p_cod<a.exclusive_cod_limit_mmk and d.delivery_way_id=p_way
    ) then 'ADVANCE_REVIEW'
    else 'AFTER_DELIVERY'
  end
$$;
revoke all on function private.be_merchant_cod_settlement_timing(text,text,numeric) from public,anon,authenticated;

create function private.be_merchant_settlement_open_return(p_way text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select coalesce((
    select coalesce(last_return.scanned_at>greatest(
      d.dispatch_scanned_at,p.delivered_at,'-infinity'::timestamptz
    ),false)
    from (values (1)) anchor(dummy)
    left join lateral (
      select x.return_scanned_at,x.dispatch_scanned_at
      from public.be_data_entry_parcel_details x where x.delivery_way_id=p_way
      order by x.updated_at desc nulls last limit 1
    ) d on true
    left join lateral (
      select max(x.delivered_at) delivered_at from public.parcels x where x.way_id=p_way
    ) p on true
    cross join lateral (
      select greatest(d.return_scanned_at,(
        select max(s.scanned_at) from public.be_warehouse_return_scans_v39 s where s.delivery_way_id=p_way
      )) scanned_at
    ) last_return
  ),false)
$$;
revoke all on function private.be_merchant_settlement_open_return(text) from public,anon,authenticated;

do $patch$
declare v_def text; v_marker text;
begin
  v_def:=pg_get_functiondef('public.be_finance_confirm_third_party_way_v1(text,integer,numeric,text,text,text,numeric,numeric,text,text,numeric,numeric,numeric)'::regprocedure);
  v_marker:='  insert into private.be_third_party_way_settlements (';
  if strpos(v_def,v_marker)=0 then raise exception 'Third-party settlement contract changed'; end if;
  execute replace(v_def,v_marker,$fee$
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

$fee$||v_marker);

  v_def:=pg_get_functiondef('public.be_finance_third_party_settlements_v1(text,text,date,date,integer)'::regprocedure);
  v_marker:='strpos(lower(concat_ws('' '',q.delivery_way_id,q.provider_code,q.merchant_code)), lower(btrim(p_search))) > 0)';
  if strpos(v_def,v_marker)=0 then raise exception 'Third-party settlement search changed'; end if;
  execute replace(v_def,v_marker,$search$
             strpos(lower(concat_ws(' ',q.delivery_way_id,q.provider_code,q.merchant_code)), lower(btrim(p_search))) > 0
             or regexp_replace(upper(q.delivery_way_id),'-0+([0-9]+)$','-\1') =
                regexp_replace(upper(btrim(p_search)),'-0+([0-9]+)$','-\1')
             or exists(select 1 from public.be_delivery_way_id_aliases_v33 a
                       where a.canonical_way_id=q.delivery_way_id and a.alias_way_id=upper(btrim(p_search))))
$search$);

  v_def:=pg_get_functiondef('public.be_finance_settlement_snapshot_v3(text,text,integer)'::regprocedure);
  v_marker:='        when upper(btrim(coalesce(q.status, ''''))) <> ''REGISTERED'' then to_jsonb(q)';
  if strpos(v_def,v_marker)=0 then raise exception 'Merchant settlement status contract changed'; end if;
  v_def:=replace(v_def,v_marker,$returns$
        when private.be_merchant_settlement_open_return(q.delivery_way_id)
          then to_jsonb(q)||jsonb_build_object('status','RETURN_SCANNED')
$returns$||v_marker);
  v_marker:='        else coalesce(q.settlement_eligible, false)';
  if strpos(v_def,v_marker)=0 then raise exception 'Merchant settlement eligibility contract changed'; end if;
  v_def:=replace(v_def,v_marker,'        else coalesce(q.settlement_eligible, false) and not private.be_merchant_settlement_open_return(q.delivery_way_id)');
  v_marker:='      ''settlement_eligible'', n.effective_eligible,';
  if strpos(v_def,v_marker)=0 then raise exception 'Merchant settlement result contract changed'; end if;
  execute replace(v_def,v_marker,v_marker||$timing$
      'settlement_timing', private.be_merchant_cod_settlement_timing(n.merchant_id,n.delivery_way_id,n.customer_total_collection),
$timing$);

  v_def:=pg_get_functiondef('private.be_finance_create_settlement_batch_v3(uuid[],date,date,date,numeric,numeric,numeric,numeric,text,text,text)'::regprocedure);
  v_marker:='not coalesce(q.settlement_eligible,false)';
  if strpos(v_def,v_marker)=0 then raise exception 'Merchant settlement batch eligibility contract changed'; end if;
  execute replace(v_def,v_marker,'(not coalesce(q.settlement_eligible,false) or private.be_merchant_settlement_open_return(q.delivery_way_id))');
end;
$patch$;
