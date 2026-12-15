comment on column private.be_cod_advance_regions.exclusive_cod_limit_mmk is
  'Item-price limit in MMK. Yangon includes the limit. Other configured regions use an exclusive limit.';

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
        and (d.item_price < a.exclusive_cod_limit_mmk
          or (a.region_code = 'YANGON' and d.item_price = a.exclusive_cod_limit_mmk))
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

create or replace function public.be_cod_settlement_status_by_way(p_way_id text)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_way text := upper(btrim(p_way_id));
  v_registry_role text;
  v_finance_role text;
  v_company_scope boolean;
  v_branch text;
  v_parcel public.be_data_entry_parcel_details%rowtype;
  v_queue public.be_v_finance_merchant_settlement_queue_v2%rowtype;
  v_batch public.be_finance_settlement_batches_v3%rowtype;
  v_timing text;
  v_pickup_confirmed boolean;
  v_status text;
begin
  if auth.uid() is null then
    raise exception 'Authentication is required.' using errcode = '42501';
  end if;

  select lower(regexp_replace(r.role, '[^a-zA-Z0-9]+', '_', 'g'))
  into v_registry_role
  from public.be_user_account_registry r
  where r.auth_user_id = auth.uid() and coalesce(r.active, true) and coalesce(r.is_active, true)
    and lower(coalesce(r.status, 'active')) in ('active', 'enabled')
  order by r.updated_at desc nulls last
  limit 1;

  select f.access_role into v_finance_role from public.be_finance_actor_access_v3() f;
  v_company_scope := coalesce(v_registry_role in ('admin', 'superadmin', 'super_admin', 'app_owner'), false)
    or coalesce(v_finance_role in (
      'FINANCE_CREATOR','FINANCE_REVIEWER','FINANCE_APPROVER','PAYMENT_OFFICER',
      'FINANCE_ADMIN','FINANCE','FINANCE_MANAGER','ACCOUNTS'
    ), false);

  if not v_company_scope and not coalesce(v_registry_role in (
    'supervisor','dispatch','operation','operations','operation_manager','operations_manager',
    'warehouse','branch_manager','branch_office_manager','branch_office','branch_staff','branch_admin'
  ), false) then
    raise exception 'COD status access requires Finance or operational staff permission.' using errcode = '42501';
  end if;

  if v_way is null or v_way !~ '^D[0-9]{4}-[A-Z0-9]+-[0-9]+$' or length(v_way) > 64 then
    raise exception 'Enter a complete System Way ID.';
  end if;

  select d.* into v_parcel from public.be_data_entry_parcel_details d
  where d.delivery_way_id = v_way
  order by d.saved_at desc nulls last, d.id
  limit 1;
  if not found then return null; end if;

  if not v_company_scope then
    v_branch := nullif(upper(btrim(v_parcel.registration_handoff->>'branch')), '');
    if v_branch is null then
      select case when count(distinct upper(nullif(btrim(p.branch_code), ''))) = 1
        then min(upper(nullif(btrim(p.branch_code), ''))) end
      into v_branch from public.be_portal_pickup_requests p where p.pickup_id = v_parcel.pickup_id;
    end if;
    if v_branch is null or not exists (
      select 1 from public.be_employee_territory_assignments a
      where a.user_id = auth.uid() and a.active and a.can_read
        and a.scope_type = 'BRANCH' and upper(a.branch_code) = v_branch
    ) then return null; end if;
  end if;

  select q.* into v_queue from public.be_v_finance_merchant_settlement_queue_v2 q
  where q.delivery_way_id = v_way order by (q.parcel_id = v_parcel.id) desc, q.created_at desc nulls last limit 1;

  select b.* into v_batch
  from public.be_finance_settlement_batch_items_v3 i
  join public.be_finance_settlement_batches_v3 b on b.id = i.batch_id
  where i.delivery_way_id = v_way and i.active and b.status not in ('CANCELLED','REJECTED')
  order by b.created_at desc limit 1;

  v_timing := private.be_merchant_cod_settlement_timing(
    coalesce(v_queue.merchant_id, v_parcel.merchant_id), v_way,
    coalesce(v_queue.customer_total_collection, v_parcel.cod_amount)
  );
  v_pickup_confirmed := exists (
    select 1 from public.be_pickup_parcel_verifications x
    where x.pickup_id = v_parcel.pickup_id and x.parcel_sequence = v_parcel.parcel_sequence and x.verified_at is not null
  ) or exists (
    select 1 from public.be_portal_pickup_requests x
    where x.pickup_id = v_parcel.pickup_id and x.pickup_collected_at is not null
  );
  v_status := case
    when v_batch.status = 'PARTIALLY_PAID' then 'PARTIALLY_PAID'
    when v_batch.status = 'PAID' and coalesce(v_batch.batch_net_payable,0) = 0 then 'CLOSED_WITHOUT_PAYMENT'
    when v_batch.status = 'PAID' or v_queue.financial_settled_at is not null then 'SETTLED'
    when private.be_merchant_settlement_open_return(v_way)
      or exists (select 1 from public.be_finance_settlement_parcel_control_v3 c
        where c.parcel_id = v_queue.parcel_id and c.financial_hold)
      or exists (select 1 from public.be_finance_settlement_disputes_v3 d
        where d.parcel_id = v_queue.parcel_id and d.status not in ('RESOLVED','REJECTED','CLOSED'))
      or upper(coalesce(v_queue.status,v_parcel.parcel_status,'')) in ('CANCELLED','CANCELED','RTO','RETURN_SCANNED')
      then 'ON_HOLD'
    when v_batch.status = 'APPROVED' then 'APPROVED_UNPAID'
    when v_batch.id is not null then 'PENDING_FINANCE_APPROVAL'
    when v_timing = 'NO_CUSTOMER_COD' then 'NO_CUSTOMER_COD'
    when v_queue.settlement_eligible then 'READY_FOR_FINANCE_DRAFT'
    when upper(coalesce(v_queue.status,v_parcel.parcel_status,'')) = 'DELIVERED' then 'FINANCE_RECONCILIATION_PENDING'
    when exists (select 1 from private.be_way_pickup_advances a where a.delivery_way_id = v_way)
      then 'ADVANCE_RECORDED'
    when v_timing = 'ADVANCE_REVIEW' and v_pickup_confirmed then 'PICKUP_ADVANCE_ELIGIBLE'
    when v_timing = 'ADVANCE_REVIEW' then 'AWAITING_PICKUP_CONFIRMATION'
    else 'AWAITING_DELIVERY'
  end;

  return jsonb_build_object(
    'way_id', v_way,
    'region', v_parcel.delivery_region,
    'registered_provider', v_parcel.financial_quote->>'service_provider_code',
    'item_price_mmk', v_parcel.item_price,
    'pickup_confirmed',v_pickup_confirmed,
    'delivery_status',coalesce(v_queue.status,v_parcel.parcel_status),
    'settlement_timing',v_timing,
    'settlement_status',v_status,
    'batch_reference',case when v_company_scope then v_batch.batch_number end
  );
end;
$$;

revoke all on function public.be_cod_settlement_status_by_way(text) from public, anon;
grant execute on function public.be_cod_settlement_status_by_way(text) to authenticated;
