-- Regional controls are a prerequisite for any merchant pickup advance.
insert into private.be_cod_advance_regions
  (region_code, direct_provider, enabled, exclusive_cod_limit_mmk)
values
  ('YANGON', 'BRITIUM', true, 200000),
  ('MANDALAY', 'MDY BRANCH', false, 200000),
  ('NAYPYITAW', 'NPT BRANCH', false, 200000)
on conflict (region_code) do update
set direct_provider = excluded.direct_provider,
    exclusive_cod_limit_mmk = excluded.exclusive_cod_limit_mmk;

comment on column private.be_cod_advance_regions.exclusive_cod_limit_mmk is
  'Exclusive registered item-price ceiling in MMK for direct pickup advance eligibility.';

create or replace function private.be_merchant_cod_settlement_timing(
  p_merchant text, p_way text, p_cod numeric
)
returns text
language sql stable security definer set search_path = ''
as $$
  select case
    when coalesce(p_cod, 0) <= 0 then 'NO_CUSTOMER_COD'
    when p.settlement_mode = 'AFTER_DELIVERY'
      or exists (
        select 1 from private.be_cod_after_delivery_merchants m
        where m.merchant_code = p_merchant
      ) then 'AFTER_DELIVERY'
    when exists (
      select 1
      from public.be_data_entry_parcel_details d
      join private.be_cod_advance_regions a
        on a.region_code = d.delivery_region
        and a.direct_provider = d.financial_quote->>'service_provider_code'
      left join public.be_branch_offices b
        on upper(b.branch_code) = upper(d.registration_handoff->>'branch')
      where d.delivery_way_id = p_way
        and a.enabled
        and d.item_price > 0
        and d.item_price < a.exclusive_cod_limit_mmk
        and not exists (
          select 1 from private.be_third_party_way_settlements s
          where s.delivery_way_id = d.delivery_way_id
        )
        and not exists (
          select 1 from private.be_way_cod_reconciliation_drafts r
          where r.delivery_way_id = d.delivery_way_id and r.inputs->>'mode' = 'THIRD_PARTY'
        )
        and (
          p.settlement_mode is null
          or (p.settlement_mode = 'ADVANCE'
            and p.territory = a.region_code
            and (p.threshold_mmk is null or d.item_price < p.threshold_mmk)
            and (p.office_scope = 'ANY'
              or (p.office_scope = 'HEAD_OFFICE' and b.is_head_office)
              or (p.office_scope = 'BRANCH' and b.branch_code = p.branch_code)))
        )
    ) then 'ADVANCE_REVIEW'
    else 'AFTER_DELIVERY'
  end
  from (values (1)) as anchor(one)
  left join private.be_merchant_cod_policies p on p.merchant_code = p_merchant;
$$;

create or replace function public.be_finance_pickup_advance_regions(
  p_region text default null, p_enabled boolean default null
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_role text;
  v_previous boolean;
begin
  if auth.uid() is null then
    raise exception 'A Finance session is required.' using errcode = '42501';
  end if;
  v_role := public.be_finance_assert_internal_v3();
  if v_role is null or v_role not in ('FINANCE_ADMIN', 'FINANCE_MANAGER', 'ADMIN', 'SUPERADMIN') then
    raise exception 'Finance management permission is required.' using errcode = '42501';
  end if;

  if p_region is not null or p_enabled is not null then
    if p_region is null or p_region not in ('MANDALAY', 'NAYPYITAW') or p_enabled is null then
      raise exception 'Select Mandalay or Naypyitaw and an advance switch value.';
    end if;
    select enabled into strict v_previous
    from private.be_cod_advance_regions where region_code = p_region for update;

    if v_previous is distinct from p_enabled then
      update private.be_cod_advance_regions set enabled = p_enabled where region_code = p_region;
      perform public.be_finance_audit_v3(
        'PICKUP_ADVANCE_REGION_CHANGED', 'COD_ADVANCE_REGION', p_region,
        jsonb_build_object('enabled', v_previous), jsonb_build_object('enabled', p_enabled),
        'Regional direct pickup advance setting'
      );
    end if;
  end if;

  return (
    select jsonb_agg(jsonb_build_object(
      'region_code', region_code, 'enabled', enabled, 'item_price_limit', exclusive_cod_limit_mmk
    ) order by case region_code when 'YANGON' then 1 when 'MANDALAY' then 2 else 3 end)
    from private.be_cod_advance_regions
    where region_code in ('YANGON', 'MANDALAY', 'NAYPYITAW')
  );
end;
$$;

revoke all on function public.be_finance_pickup_advance_regions(text, boolean) from public, anon;
grant execute on function public.be_finance_pickup_advance_regions(text, boolean) to authenticated;
