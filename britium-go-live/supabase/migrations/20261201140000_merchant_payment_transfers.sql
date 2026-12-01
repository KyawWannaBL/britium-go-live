-- Update only the paid batch and its merchant wallet during payout recording.
create or replace function private.be_sync_paid_merchant_batch_wallet_v1(p_batch_id uuid)
returns void language plpgsql security invoker set search_path = ''
as $function$
declare
  v_batch public.be_finance_settlement_batches_v3%rowtype;
  v_wallet uuid;
begin
  select * into strict v_batch from public.be_finance_settlement_batches_v3 where id=p_batch_id;

  insert into public.be_party_wallet_accounts(party_type,party_key,party_name,metadata,updated_at)
  values ('MERCHANT',v_batch.merchant_id,coalesce(nullif(v_batch.merchant_name,''),v_batch.merchant_id),'{}'::jsonb,now())
  on conflict (party_type,party_key) do nothing;
  select id into strict v_wallet from public.be_party_wallet_accounts
    where party_type='MERCHANT' and party_key=v_batch.merchant_id for update;

  update public.be_party_wallet_ledger l set status='VOID',amount=0,updated_at=now()
  where l.wallet_id=v_wallet and (
    (l.source_type='MERCHANT_SETTLEMENT' and upper(l.status) not in ('SETTLED','VOID') and l.source_key in (
      select i.parcel_id::text from public.be_finance_settlement_batch_items_v3 i where i.batch_id=p_batch_id and i.active
    ))
    or (l.source_type='MERCHANT_SETTLEMENT_LIVE' and upper(l.status) not in ('SETTLED','VOID') and l.source_key in (
      select i.delivery_way_id from public.be_finance_settlement_batch_items_v3 i where i.batch_id=p_batch_id and i.active
    ))
  );

  insert into public.be_party_wallet_ledger(
    wallet_id,source_type,source_key,transaction_date,direction,amount,status,description,metadata,updated_at)
  values (v_wallet,'MERCHANT_SETTLEMENT','BATCH:'||v_batch.id,v_batch.created_at::date,
    'BRITIUM_OWES_PARTY',greatest(v_batch.outstanding_amount,0),
    case when v_batch.status='PAID' then 'SETTLED' else 'PENDING' end,
    'Merchant settlement batch '||v_batch.batch_number,to_jsonb(v_batch),now())
  on conflict(wallet_id,source_type,source_key,direction) do update
    set amount=excluded.amount,status=excluded.status,metadata=excluded.metadata,updated_at=now();

  update public.be_party_wallet_accounts
  set britium_owes=balances.payable,owes_britium=balances.receivable,
      net_position=balances.payable-balances.receivable,updated_at=now()
  from (
    select coalesce(sum(l.amount) filter(where l.direction='BRITIUM_OWES_PARTY'),0) as payable,
      coalesce(sum(l.amount) filter(where l.direction='PARTY_OWES_BRITIUM'),0) as receivable
    from public.be_party_wallet_ledger l
    where l.wallet_id=v_wallet and upper(l.status)<>'SETTLED'
  ) balances
  where id=v_wallet;
end;
$function$;
revoke all on function private.be_sync_paid_merchant_batch_wallet_v1(uuid) from public,anon,authenticated;

do $patch$
declare
  v_definition text := pg_get_functiondef('public.be_finance_record_payment_v3(uuid,numeric,text,text,text,text,boolean)'::regprocedure);
  v_anchor constant text := 'perform public.be_refresh_party_wallets_v1();';
begin
  if position('private.be_sync_paid_merchant_batch_wallet_v1(p_batch_id)' in v_definition)>0 then return; end if;
  if position(v_anchor in v_definition)=0 then
    raise exception 'Review the current payment wallet sync before applying the scoped update';
  end if;
  execute replace(v_definition,v_anchor,'perform private.be_sync_paid_merchant_batch_wallet_v1(p_batch_id);');
end;
$patch$;

-- Each transfer retains its own immutable reference, amount allocations, method and receipt.
-- Use the existing idempotent payment RPC for every transfer within one transaction.
create or replace function public.be_finance_record_payment_transfers_v1(p_transfers jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $function$
declare
  v_transfer jsonb;
  v_result jsonb;
  v_results jsonb := '[]'::jsonb;
begin
  if coalesce(upper(public.be_finance_assert_internal_v3()),'') not in
    ('PAYMENT_OFFICER','FINANCE_ADMIN','FINANCE_MANAGER','ACCOUNTS','ADMIN','SUPERADMIN') then
    raise exception 'This role cannot record settlement payments' using errcode='42501';
  end if;
  if jsonb_typeof(p_transfers) is distinct from 'array' then raise exception 'Transfers are required'; end if;
  if jsonb_array_length(p_transfers) not between 1 and 10 then raise exception 'Record 1 to 10 transfers at a time'; end if;
  if exists (select 1 from jsonb_array_elements(p_transfers) t where nullif(btrim(t->>'reference'),'') is null)
    or (select count(distinct lower(btrim(t->>'reference'))) from jsonb_array_elements(p_transfers) t) <> jsonb_array_length(p_transfers)
  then raise exception 'Every transfer requires a distinct reference'; end if;
  if exists (select 1 from jsonb_array_elements(p_transfers) t where coalesce(btrim(t->>'evidence_url'),'') !~ '^https://[^[:space:]]+$')
  then raise exception 'Each transfer requires its own HTTPS receipt'; end if;
  -- Acquire transfer reference locks before any batch or wallet locks.
  perform pg_advisory_xact_lock(hashtextextended(ref,200))
  from (select distinct lower(btrim(t->>'reference')) as ref from jsonb_array_elements(p_transfers) t order by 1) refs;

  for v_transfer in select t from jsonb_array_elements(p_transfers) t order by lower(btrim(t->>'reference')) loop
    v_result:=public.be_finance_record_bulk_payment_v200(
      v_transfer->'allocations',v_transfer->>'reference',v_transfer->>'method',
      nullif(btrim(v_transfer->>'account'),''),btrim(v_transfer->>'evidence_url')
    );
    if v_result->>'ok' is distinct from 'true' then
      raise exception 'Could not record transfer %',v_transfer->>'reference';
    end if;
    v_results:=v_results||jsonb_build_array(v_result);
  end loop;
  return jsonb_build_object('ok',true,'transfers',v_results);
end;
$function$;
revoke all on function public.be_finance_record_payment_transfers_v1(jsonb) from public,anon;
grant execute on function public.be_finance_record_payment_transfers_v1(jsonb) to authenticated;
