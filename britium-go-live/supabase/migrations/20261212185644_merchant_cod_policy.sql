create table private.be_merchant_cod_policies (
  merchant_code text primary key references public.be_master_merchants(merchant_code),
  settlement_mode text not null check(settlement_mode in ('AFTER_DELIVERY','ADVANCE')),
  territory text references private.be_cod_advance_regions(region_code),
  office_scope text not null check(office_scope in ('ANY','HEAD_OFFICE','BRANCH')),
  branch_code text references public.be_branch_offices(branch_code),
  threshold_mmk numeric check(threshold_mmk > 0 and threshold_mmk=trunc(threshold_mmk)),
  check(settlement_mode='AFTER_DELIVERY' or territory is not null),
  check((office_scope='BRANCH')=(branch_code is not null))
);
alter table private.be_merchant_cod_policies enable row level security;
revoke all on private.be_merchant_cod_policies from public,anon,authenticated;

create function public.be_manage_merchant_cod_policy(p_merchant text,p_policy jsonb default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_access jsonb := private.be_merchant_manager_access();
  v_code text := upper(btrim(p_merchant));
  v_mode text := p_policy->>'settlement_mode';
  v_old jsonb;
  v_new jsonb;
begin
  if v_access->>'allowed' is distinct from 'true' then
    raise exception 'Merchant account management permission is required.' using errcode='42501';
  end if;
  if not exists(select 1 from public.be_master_merchants m join private.be_merchant_account_numbers n using(merchant_code) where m.merchant_code=v_code) then
    raise exception 'Select a registered merchant.';
  end if;
  if p_policy is not null then
    perform pg_advisory_xact_lock(hashtextextended('merchant-cod-policy:'||v_code,0));
    select to_jsonb(p) into v_old from private.be_merchant_cod_policies p where merchant_code=v_code;
    if v_mode='DEFAULT' then
      delete from private.be_merchant_cod_policies where merchant_code=v_code;
    elsif v_mode in ('ADVANCE','AFTER_DELIVERY') then
      insert into private.be_merchant_cod_policies as p (merchant_code,settlement_mode,territory,office_scope,branch_code,threshold_mmk)
      values(v_code,v_mode,
        case when v_mode='ADVANCE' then nullif(p_policy->>'territory','') end,
        case when v_mode='ADVANCE' then coalesce(p_policy->>'office_scope','ANY') else 'ANY' end,
        case when v_mode='ADVANCE' and p_policy->>'office_scope'='BRANCH' then nullif(p_policy->>'branch_code','') end,
        case when v_mode='ADVANCE' then nullif(p_policy->>'threshold_mmk','')::numeric end)
      on conflict(merchant_code) do update set settlement_mode=excluded.settlement_mode,territory=excluded.territory,
        office_scope=excluded.office_scope,branch_code=excluded.branch_code,threshold_mmk=excluded.threshold_mmk
      returning to_jsonb(p) into v_new;
    else raise exception 'Select a settlement policy.';
    end if;
    insert into public.be_audit_events(actor_id,actor_email,actor_role,action,resource_type,resource_id,details)
    values(auth.uid(),auth.jwt()->>'email',v_access->>'role','MERCHANT_COD_POLICY_CHANGED','MERCHANT_LOGIN',v_code,
      jsonb_build_object('before',v_old,'after',v_new));
  else
    select to_jsonb(p) into v_new from private.be_merchant_cod_policies p where merchant_code=v_code;
  end if;
  return jsonb_build_object('policy',v_new,'regions',coalesce((
    select jsonb_agg(region_code order by region_code) from private.be_cod_advance_regions
  ),'[]'),'branches',coalesce((
    select jsonb_agg(jsonb_build_object('code',branch_code,'name',branch_name) order by branch_name)
    from public.be_branch_offices where coalesce(active,true) and lower(status)='active' and not coalesce(is_head_office,false)
  ),'[]'));
end $$;
revoke all on function public.be_manage_merchant_cod_policy(text,jsonb) from public,anon;
grant execute on function public.be_manage_merchant_cod_policy(text,jsonb) to authenticated;

create or replace function private.be_merchant_cod_settlement_timing(p_merchant text,p_way text,p_cod numeric)
returns text language sql stable security definer set search_path='' as $$
  select case
    when coalesce(p_cod,0)<=0 then 'NO_CUSTOMER_COD'
    when p.settlement_mode='AFTER_DELIVERY'
      or exists(select 1 from private.be_cod_after_delivery_merchants m where m.merchant_code=p_merchant)
      then 'AFTER_DELIVERY'
    when exists (
      select 1 from private.be_cod_advance_regions a
      join public.be_data_entry_parcel_details d on d.delivery_region=a.region_code
        and d.financial_quote->>'service_provider_code'=a.direct_provider
      left join public.be_branch_offices b on upper(b.branch_code)=upper(d.registration_handoff->>'branch')
      where d.delivery_way_id=p_way and (
        (p.settlement_mode is null and a.enabled and p_cod<a.exclusive_cod_limit_mmk)
        or (p.settlement_mode='ADVANCE' and p.territory=a.region_code
            and (p.threshold_mmk is null or p_cod<p.threshold_mmk)
            and (p.office_scope='ANY' or (p.office_scope='HEAD_OFFICE' and b.is_head_office=true)
                 or (p.office_scope='BRANCH' and b.branch_code=p.branch_code)))
      )
    ) then 'ADVANCE_REVIEW'
    else 'AFTER_DELIVERY'
  end
  from (values (1)) as anchor(one)
  left join private.be_merchant_cod_policies p on p.merchant_code=p_merchant
$$;
