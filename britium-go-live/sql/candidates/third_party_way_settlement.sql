begin;

create table private.be_third_party_way_settlements (
  delivery_way_id text primary key,
  provider_code text not null,
  merchant_code text not null,
  cs_revision integer,
  expected_cod_mmk numeric(14,2) not null check (expected_cod_mmk >= 0),
  received_cod_mmk numeric(14,2) not null check (received_cod_mmk >= 0),
  cod_deduction_mmk numeric(14,2) not null check (cod_deduction_mmk >= 0),
  settlement_reference text not null,
  delivery_reference text not null,
  deduction_note text,
  income_basis text not null check (income_basis in ('COMMISSION','DELIVERY_SHARE')),
  commission_mmk numeric(14,2),
  delivery_charge_mmk numeric(14,2),
  provider_share_mmk numeric(14,2),
  britium_income_mmk numeric(14,2) generated always as
    (case when income_basis = 'COMMISSION' then commission_mmk
          else delivery_charge_mmk - provider_share_mmk end) stored,
  confirmed_by uuid not null,
  confirmed_at timestamptz not null default now(),
  check (received_cod_mmk + cod_deduction_mmk = expected_cod_mmk),
  check (cod_deduction_mmk = 0 or length(coalesce(deduction_note,'')) >= 8),
  check ((income_basis = 'COMMISSION' and commission_mmk is not null and commission_mmk >= 0
          and delivery_charge_mmk is null and provider_share_mmk is null)
      or (income_basis = 'DELIVERY_SHARE' and commission_mmk is null
          and delivery_charge_mmk is not null and provider_share_mmk is not null
          and provider_share_mmk >= 0 and delivery_charge_mmk >= provider_share_mmk))
);
alter table private.be_third_party_way_settlements enable row level security;
revoke all on private.be_third_party_way_settlements from public, anon, authenticated;
create index be_third_party_way_settlements_confirmed_idx
  on private.be_third_party_way_settlements (confirmed_at desc, delivery_way_id);

create function private.be_require_third_party_finance()
returns uuid language plpgsql stable security invoker set search_path = '' as $$
declare v_actor uuid := auth.uid();
begin
  if v_actor is null or lower(replace(coalesce(public.be_current_role(),''),'-','_'))
      not in ('finance','finance_manager','finance_user','accountant','superadmin','super_admin') then
    raise exception 'Finance or Super Admin access is required' using errcode = '42501';
  end if;
  return v_actor;
end;
$$;
revoke all on function private.be_require_third_party_finance() from public, anon, authenticated;

create view private.be_third_party_way_settlement_queue as
with candidate_ways as (
  select delivery_way_id from public.be_thirdparty_finance_review_v1
  union
  select delivery_way_id from public.be_data_entry_parcel_details
    where delivery_route_mode in ('ROYAL_EXPRESS','HIGHWAY_BUS_STATION')
  union
  select delivery_way_id from public.be_provider_transfer_custody_v1
  union
  select source_key from public.be_party_wallet_ledger where source_type = 'SERVICE_PROVIDER_PAYABLE'
), partner_cost as (
  select source_key, max(metadata->>'service_provider_code') as provider_code,
         sum(amount) filter (where status = 'PENDING') as pending_cost_mmk
  from public.be_party_wallet_ledger where source_type = 'SERVICE_PROVIDER_PAYABLE' group by source_key
)
select p.delivery_way_id, coalesce(nullif(p.merchant_id,''), f.merchant_code) as merchant_code,
       coalesce(c.provider_code, f.provider_code, custody.provider_code, w.provider_code,
         case p.delivery_route_mode when 'ROYAL_EXPRESS' then 'ROYAL EXPRESS'
              when 'HIGHWAY_BUS_STATION' then 'H.TERMINAL DROP-OFF' end) as provider_code,
       coalesce(c.outcome, f.cs_outcome, 'UNCONFIRMED') as outcome,
       coalesce(c.revision, 0) as cs_revision,
       c.evidence_ref as cs_evidence_ref,
       custody.handover_manifest_ref,
       w.provider_code as cost_ledger_provider,
       w.pending_cost_mmk,
       p.cod_amount as expected_cod_mmk,
       coalesce(f.actual_settlement_posted, false) as previously_posted,
       coalesce(c.outcome, f.cs_outcome, 'UNCONFIRMED') in ('DELIVERED','UNCONFIRMED','HANDED_TO_PARTNER')
         and coalesce(nullif(p.merchant_id,''), f.merchant_code) is not null
         and p.cod_amount >= 0 and not coalesce(f.actual_settlement_posted,false) as ready_for_finance
from candidate_ways k
join lateral (
  select d.delivery_way_id, d.merchant_id, d.cod_amount, d.delivery_route_mode
  from public.be_data_entry_parcel_details d where d.delivery_way_id = k.delivery_way_id
  order by d.updated_at desc nulls last, d.id desc limit 1
) p on true
left join public.be_thirdparty_finance_review_v1 f on f.delivery_way_id = p.delivery_way_id
left join public.be_thirdparty_cs_current_v1 c on c.delivery_way_id = p.delivery_way_id
left join partner_cost w on w.source_key = p.delivery_way_id
left join lateral (
  select h.provider_code, h.handover_manifest_ref from public.be_provider_transfer_custody_v1 h
  where h.delivery_way_id = p.delivery_way_id
  order by h.physically_handed_over_at desc nulls last, h.id desc limit 1
) custody on true
where private.be_current_operational_way_v1(p.delivery_way_id)
  and not exists (select 1 from public.be_delivery_way_id_aliases_v33 a
                  where a.alias_way_id = p.delivery_way_id)
  and coalesce(upper(c.provider_code), upper(f.provider_code), upper(custody.provider_code),
               upper(w.provider_code),'') not in ('BRITIUM','BRITIUM EXPRESS')
  and coalesce(upper(c.provider_code), upper(f.provider_code), upper(custody.provider_code),
               upper(w.provider_code),'') not like '%BRANCH%';
revoke all on private.be_third_party_way_settlement_queue from public, anon, authenticated;

create function public.be_finance_third_party_settlements_v1(
  p_status text, p_search text, p_from date, p_to date, p_offset integer default 0
)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_result jsonb;
begin
  perform private.be_require_third_party_finance();
  if p_status is null or p_status not in ('PENDING','CONFIRMED') or p_from > p_to then
    raise exception 'Select a valid status and date range';
  end if;
  if p_status = 'CONFIRMED' then
    with matches as materialized (
      select s.* from private.be_third_party_way_settlements s
      where (nullif(btrim(p_search),'') is null or
             strpos(lower(concat_ws(' ',s.delivery_way_id,s.provider_code,s.merchant_code,s.settlement_reference)), lower(btrim(p_search))) > 0)
        and (p_from is null or s.confirmed_at >= (p_from::timestamp at time zone 'Asia/Yangon'))
        and (p_to is null or s.confirmed_at < ((p_to + 1)::timestamp at time zone 'Asia/Yangon'))
    ), page as (
      select * from matches order by confirmed_at desc, delivery_way_id limit 50 offset greatest(0,p_offset)
    )
    select jsonb_build_object('total',(select count(*) from matches),
      'britium_income_mmk',(select coalesce(sum(britium_income_mmk),0) from matches),
      'rows',coalesce(jsonb_agg(to_jsonb(page) order by confirmed_at desc,delivery_way_id),'[]'::jsonb))
    into v_result from page;
  else
    with matches as materialized (
      select q.* from private.be_third_party_way_settlement_queue q
      where not exists (select 1 from private.be_third_party_way_settlements s where s.delivery_way_id = q.delivery_way_id)
        and (nullif(btrim(p_search),'') is null or
             strpos(lower(concat_ws(' ',q.delivery_way_id,q.provider_code,q.merchant_code)), lower(btrim(p_search))) > 0)
    ), page as (
      select * from matches
      order by (outcome = 'DELIVERED' and ready_for_finance) desc, delivery_way_id desc
      limit 50 offset greatest(0,p_offset)
    )
    select jsonb_build_object('total',(select count(*) from matches),
      'providers',(select coalesce(jsonb_agg(jsonb_build_object('provider_code',provider_code,'display_name',display_name)
                            order by display_name),'[]'::jsonb)
                   from public.be_data_entry_service_providers
                   where is_active and provider_type in ('OUTSOURCE','TERMINAL')),
      'rows',coalesce(jsonb_agg(to_jsonb(page)
        order by (outcome = 'DELIVERED' and ready_for_finance) desc, delivery_way_id desc),'[]'::jsonb))
    into v_result from page;
  end if;
  return v_result;
end;
$$;

create function public.be_finance_confirm_third_party_way_v1(
  p_way_id text, p_cs_revision integer, p_expected_cod_mmk numeric, p_provider_code text,
  p_delivery_reference text, p_settlement_reference text, p_received_cod_mmk numeric,
  p_cod_deduction_mmk numeric, p_deduction_note text, p_income_basis text,
  p_commission_mmk numeric, p_delivery_charge_mmk numeric, p_provider_share_mmk numeric
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := private.be_require_third_party_finance();
  v_way text := nullif(btrim(p_way_id),'');
  v_provider text := upper(btrim(p_provider_code));
  v_queue private.be_third_party_way_settlement_queue%rowtype;
  v_cs public.be_thirdparty_cs_current_v1%rowtype;
  v_saved private.be_third_party_way_settlements%rowtype;
begin
  if v_way is null then raise exception 'Delivery Way ID is required'; end if;
  -- The CS workflow takes this row lock before it changes the review row.
  select * into v_cs from public.be_thirdparty_cs_current_v1 where delivery_way_id = v_way for update;
  perform pg_advisory_xact_lock(hashtextextended('third-party-way-settlement:' || v_way,0));
  if exists(select 1 from private.be_third_party_way_settlements where delivery_way_id = v_way) then
    raise exception 'This Way is already confirmed. Refresh to see its settlement.';
  end if;

  select * into v_queue from private.be_third_party_way_settlement_queue where delivery_way_id = v_way;
  if not found or v_queue.ready_for_finance is distinct from true then
    raise exception 'This Way requires delivery, merchant or COD follow-up before settlement';
  end if;
  if p_cs_revision is distinct from v_queue.cs_revision or p_expected_cod_mmk is distinct from v_queue.expected_cod_mmk then
    raise exception 'Way evidence or expected COD changed. Refresh and review it again.';
  end if;
  if v_provider is null or not exists (
    select 1 from public.be_data_entry_service_providers
    where provider_code = v_provider and is_active and provider_type in ('OUTSOURCE','TERMINAL')
  ) then
    raise exception 'Select an active third-party provider or terminal';
  end if;
  if v_cs.outcome = 'DELIVERED' and upper(btrim(v_cs.provider_code)) is distinct from v_provider then
    raise exception 'The provider must match the CS delivery confirmation. Ask CS to correct any discrepancy.';
  end if;
  if length(coalesce(btrim(p_delivery_reference),'')) not between 3 and 500
      or length(coalesce(btrim(p_settlement_reference),'')) not between 3 and 500
      or length(coalesce(p_deduction_note,'')) > 1000 then
    raise exception 'Enter valid delivery and settlement references';
  end if;
  if p_received_cod_mmk is null or p_cod_deduction_mmk is null
      or p_received_cod_mmk + p_cod_deduction_mmk is distinct from v_queue.expected_cod_mmk then
    raise exception 'COD received plus documented deductions must equal expected COD';
  end if;
  if exists (select 1 from unnest(array[p_received_cod_mmk,p_cod_deduction_mmk,p_commission_mmk,
      p_delivery_charge_mmk,p_provider_share_mmk]) as m(amount)
      where amount is not null and (amount < 0 or amount >= 1000000000000 or amount <> round(amount,2))) then
    raise exception 'Enter nonnegative MMK amounts with at most two decimal places';
  end if;

  insert into private.be_third_party_way_settlements (
    delivery_way_id, provider_code, merchant_code, cs_revision, expected_cod_mmk, received_cod_mmk,
    cod_deduction_mmk, settlement_reference, delivery_reference, deduction_note,
    income_basis, commission_mmk, delivery_charge_mmk, provider_share_mmk, confirmed_by
  ) values (
    v_way, v_provider, v_queue.merchant_code, nullif(v_queue.cs_revision,0), v_queue.expected_cod_mmk,
    p_received_cod_mmk, p_cod_deduction_mmk, btrim(p_settlement_reference), btrim(p_delivery_reference),
    nullif(btrim(p_deduction_note),''), p_income_basis, p_commission_mmk, p_delivery_charge_mmk,
    p_provider_share_mmk, v_actor
  ) returning * into v_saved;

  update public.be_thirdparty_finance_review_v1
  set verified_cash_received_mmk = p_received_cod_mmk, actual_settlement_posted = true, updated_at = now()
  where delivery_way_id = v_way;
  return to_jsonb(v_saved);
end;
$$;

-- Keep subsequent operational edits from silently overwriting the evidence used by Finance.
create function private.be_guard_third_party_settled_cs()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_way text := case when tg_op = 'DELETE' then old.delivery_way_id else new.delivery_way_id end;
begin
  perform pg_advisory_xact_lock(hashtextextended('third-party-way-settlement:' || v_way,0));
  if exists (select 1 from private.be_third_party_way_settlements where delivery_way_id = v_way)
     or (tg_op = 'UPDATE' and exists (select 1 from private.be_third_party_way_settlements where delivery_way_id = old.delivery_way_id)) then
    raise exception 'A Finance settlement already references this Way. Escalate the correction to Finance.';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
revoke all on function private.be_guard_third_party_settled_cs() from public, anon, authenticated;
create trigger be_guard_third_party_settled_cs before insert or update or delete
on public.be_thirdparty_cs_current_v1 for each row execute function private.be_guard_third_party_settled_cs();

revoke all on function public.be_finance_third_party_settlements_v1(text,text,date,date,integer) from public, anon, authenticated;
grant execute on function public.be_finance_third_party_settlements_v1(text,text,date,date,integer) to authenticated;
revoke all on function public.be_finance_confirm_third_party_way_v1(text,integer,numeric,text,text,text,numeric,numeric,text,text,numeric,numeric,numeric) from public, anon, authenticated;
grant execute on function public.be_finance_confirm_third_party_way_v1(text,integer,numeric,text,text,text,numeric,numeric,text,text,numeric,numeric,numeric) to authenticated;

commit;
