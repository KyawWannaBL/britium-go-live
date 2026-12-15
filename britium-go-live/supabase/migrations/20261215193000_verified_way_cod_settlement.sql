create table private.be_way_pickup_advances (
  delivery_way_id text primary key,
  merchant_id text not null,
  amount numeric(14,2) not null check (amount > 0),
  payment_method text not null check (payment_method in ('CASH','BANK_TRANSFER','KBZ_PAY','WAVE_PAY','AYA_PAY','CB_PAY','CHEQUE')),
  payment_reference text not null check (length(btrim(payment_reference)) between 3 and 200),
  evidence_reference text not null check (length(btrim(evidence_reference)) between 3 and 500),
  recorded_by uuid not null,
  recorded_at timestamptz not null default now()
);
create unique index be_way_pickup_advance_payment_reference on private.be_way_pickup_advances(lower(btrim(payment_reference)));
create table private.be_way_cod_verified (
  delivery_way_id text primary key,
  merchant_id text not null,
  draft_version integer not null,
  calculation jsonb not null,
  verified_by uuid not null,
  verified_at timestamptz not null default now()
);
alter table private.be_way_pickup_advances enable row level security;
alter table private.be_way_cod_verified enable row level security;
revoke all on private.be_way_pickup_advances,private.be_way_cod_verified from public,anon,authenticated;

create function private.be_way_advance_journal(
  p_advance private.be_way_pickup_advances,p_batch uuid default null
) returns void language plpgsql security definer set search_path='' as $$
declare
  v_result jsonb;
  v_event uuid;
  v_debit uuid;
  v_credit uuid;
  v_funds text := case p_advance.payment_method when 'CASH' then '111001' else '112003' end;
  v_action text := case when p_batch is null then 'PICKUP_ADVANCE_PAID' else 'PICKUP_ADVANCE_RECOVERED' end;
begin
  select id into strict v_debit from public.be_chart_of_accounts
    where account_code=case when p_batch is null then '114004' else '212002' end and is_active and is_postable;
  select id into strict v_credit from public.be_chart_of_accounts
    where account_code=case when p_batch is null then v_funds else '114004' end and is_active and is_postable;
  v_result:=public.be_accounting_upsert_event_v1(
    'MERCHANT_SETTLEMENT','be_way_pickup_advances',p_advance.delivery_way_id,v_action,
    'MERCHANT_PICKUP_ADVANCE_V1',public.be_business_date(),v_action||' '||p_advance.delivery_way_id,
    'MMK',p_advance.amount,to_jsonb(p_advance)||jsonb_build_object('batch_id',p_batch,'source_reference',p_advance.payment_reference),
    md5(to_jsonb(p_advance)::text||coalesce(p_batch::text,'')),'REVIEW_PENDING',now(),
    jsonb_build_object('payment_reference',p_advance.payment_reference,'batch_id',p_batch));
  if v_result->>'ok' is distinct from 'true' then raise exception 'Could not create the advance accounting event.'; end if;
  if v_result->>'code'='UNCHANGED' then return; end if;
  if v_result->>'code'='SOURCE_CHANGED_AFTER_POSTING' then raise exception 'The advance accounting entry is already posted.'; end if;
  v_event:=(v_result->>'event_id')::uuid;
  insert into public.be_accounting_event_lines(event_id,account_id,sequence_no,debit_amount,credit_amount,merchant_id,description,metadata)
  values(v_event,v_debit,10,p_advance.amount,0,p_advance.merchant_id,v_action,jsonb_build_object('way_id',p_advance.delivery_way_id)),
        (v_event,v_credit,20,0,p_advance.amount,p_advance.merchant_id,v_action,jsonb_build_object('way_id',p_advance.delivery_way_id));
end $$;
revoke all on function private.be_way_advance_journal(private.be_way_pickup_advances,uuid) from public,anon,authenticated;

create function public.be_finance_confirm_way_cod(
  p_way_id text,p_action text,p_version integer,p_method text default null,p_evidence text default null
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_role text := public.be_finance_assert_internal_v3();
  v_way text := upper(btrim(p_way_id));
  v_reg public.be_data_entry_parcel_details%rowtype;
  v_draft private.be_way_cod_reconciliation_drafts%rowtype;
  v_advance private.be_way_pickup_advances%rowtype;
  v_live jsonb;
  v_amount numeric;
  v_ref text;
  v_parcel uuid;
  v_status text;
begin
  if p_action not in ('RECORD_ADVANCE','VERIFY') or p_action is null then raise exception 'Invalid reconciliation action.'; end if;
  if p_action='RECORD_ADVANCE' and v_role not in ('PAYMENT_OFFICER','FINANCE_ADMIN','FINANCE_MANAGER','ADMIN','SUPERADMIN') then
    raise exception 'This role cannot confirm pickup advances.' using errcode='42501';
  end if;
  if p_action='VERIFY' and v_role not in ('FINANCE_APPROVER','FINANCE_ADMIN','FINANCE_MANAGER','ADMIN','SUPERADMIN') then
    raise exception 'This role cannot verify COD adjustments.' using errcode='42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('way-cod-reconciliation:'||v_way,0));
  select * into strict v_reg from public.be_data_entry_parcel_details where delivery_way_id=v_way for update;
  select q.parcel_id,q.status into strict v_parcel,v_status from public.be_v_finance_merchant_settlement_queue_v2 q where q.delivery_way_id=v_way;
  perform 1 from public.parcels where id=v_parcel for update;
  if exists(select 1 from public.be_finance_settlement_batch_items_v3 where parcel_id=v_parcel and active)
    or exists(select 1 from public.parcels where id=v_parcel and financial_settled_at is not null) then
    raise exception 'This Way is already settled or in a settlement batch.';
  end if;
  select * into strict v_draft from private.be_way_cod_reconciliation_drafts where delivery_way_id=v_way;
  if v_draft.version is distinct from p_version then raise exception 'Reload the latest reconciliation draft.' using errcode='40001'; end if;
  select * into v_advance from private.be_way_pickup_advances where delivery_way_id=v_way;
  v_amount:=coalesce((v_draft.inputs->>'advance')::numeric,0);
  v_ref:=nullif(btrim(v_draft.inputs->>'advance_reference'),'');
  v_live:=public.be_finance_way_cod_reconciliation(v_way);
  if v_draft.merchant_id is distinct from v_live->>'merchant_id' then raise exception 'The merchant changed. Refresh the draft.'; end if;
  if p_action='RECORD_ADVANCE' then
    if v_advance.delivery_way_id is not null then raise exception 'An advance is already recorded for this Way.'; end if;
    if v_live->>'settlement_timing' is distinct from 'ADVANCE_REVIEW'
      or lower(coalesce(v_status,'')) in ('delivered','rto','cancelled','returned','return_scanned')
      or private.be_merchant_settlement_open_return(v_way) then
      raise exception 'This Way is outside the pickup advance policy or pickup stage.';
    end if;
    if not exists(select 1 from public.be_pickup_parcel_verifications x
         where x.pickup_id=v_reg.pickup_id and x.parcel_sequence=v_reg.parcel_sequence and x.verified_at is not null)
      and not exists(select 1 from public.be_portal_pickup_requests x
         where x.pickup_id=v_reg.pickup_id and x.pickup_collected_at is not null) then
      raise exception 'Confirmed pickup evidence is required before recording an advance.';
    end if;
    if v_amount<=0 or v_amount>coalesce(nullif(v_reg.item_price,0),v_reg.cod_amount,0) or v_ref is null then
      raise exception 'Enter the advance actually paid, up to the item value, and its payment reference.';
    end if;
    perform pg_advisory_xact_lock(hashtextextended('merchant-payment-reference:'||lower(v_ref),0));
    if exists(select 1 from public.be_finance_settlement_payments_v3 where lower(btrim(payment_reference))=lower(v_ref)) then
      raise exception 'This payment reference is already used for a merchant payout.';
    end if;
    insert into private.be_way_pickup_advances(delivery_way_id,merchant_id,amount,payment_method,payment_reference,evidence_reference,recorded_by)
    values(v_way,v_draft.merchant_id,v_amount,upper(btrim(p_method)),v_ref,nullif(btrim(p_evidence),''),auth.uid())
    returning * into v_advance;
    perform private.be_way_advance_journal(v_advance);
    perform public.be_finance_audit_v3('PICKUP_ADVANCE_RECORDED','WAY',v_way,null,to_jsonb(v_advance),v_ref);
    return jsonb_build_object('ok',true,'recorded_advance',v_advance.amount);
  end if;
  if v_draft.updated_by=auth.uid() or v_advance.recorded_by=auth.uid() then
    raise exception 'The draft maker or advance recorder cannot verify this reconciliation.';
  end if;
  if (v_advance.delivery_way_id is not null and
      (v_advance.amount is distinct from v_amount or v_advance.payment_reference is distinct from v_ref))
    or (v_amount>0 and v_advance.delivery_way_id is null) then
    raise exception 'Reconcile the advance against the confirmed pickup payment before verification.';
  end if;
  if v_draft.inputs->>'mode'='THIRD_PARTY' and (
      v_live->>'provider_confirmed' is distinct from 'true'
      or not exists(select 1 from public.be_thirdparty_cs_current_v1 c
                    where c.delivery_way_id=v_way and c.outcome='DELIVERED')) then
    raise exception 'Verify third-party delivery and the remittance in Finance first.';
  end if;
  if v_live#>>'{calculation,has_balance}' is distinct from 'true'
    or v_live->'calculation' is distinct from v_draft.calculation then
    raise exception 'The balance changed. Recalculate and save the draft before verifying.';
  end if;
  if (v_live#>>'{calculation,net_balance}')::numeric<0 then
    raise exception 'This Way has a merchant recovery balance. Resolve it before payout.';
  end if;
  insert into private.be_way_cod_verified as verified
    (delivery_way_id,merchant_id,draft_version,calculation,verified_by)
  values(v_way,v_draft.merchant_id,p_version,v_live->'calculation',auth.uid())
  on conflict(delivery_way_id) do update set merchant_id=excluded.merchant_id,
    draft_version=excluded.draft_version,calculation=excluded.calculation,verified_by=excluded.verified_by,verified_at=now();
  perform public.be_finance_audit_v3('COD_RECONCILIATION_VERIFIED','WAY',v_way,null,
    jsonb_build_object('draft_version',p_version,'calculation',v_live->'calculation'),'Verified for payout batch');
  return jsonb_build_object('ok',true,'verified_version',p_version);
exception when no_data_found then raise exception 'Load and save the reconciliation for this Way first.';
end $$;
revoke all on function public.be_finance_confirm_way_cod(text,text,integer,text,text) from public,anon;
grant execute on function public.be_finance_confirm_way_cod(text,text,integer,text,text) to authenticated;

create function private.be_way_cod_batch_values(p_parcels uuid[])
returns table(parcel_id uuid,way_id text,advance numeric,delta numeric,net numeric,draft_version integer)
language plpgsql security definer set search_path='' as $$
declare r record;
begin
  for r in select q.parcel_id,q.delivery_way_id,q.merchant_id,q.merchant_final_settlement_amount,
      d.version,v.draft_version,v.merchant_id as verified_merchant,v.calculation,a.amount
    from public.be_v_finance_merchant_settlement_queue_v2 q
    left join private.be_way_cod_reconciliation_drafts d on d.delivery_way_id=q.delivery_way_id
    left join private.be_way_cod_verified v on v.delivery_way_id=q.delivery_way_id
    left join private.be_way_pickup_advances a on a.delivery_way_id=q.delivery_way_id
    where q.parcel_id=any(p_parcels) and (d.version is not null or a.amount is not null)
  loop
    if r.draft_version is null or r.draft_version is distinct from r.version
      or r.verified_merchant is distinct from r.merchant_id
      or r.merchant_final_settlement_amount is distinct from (r.calculation->>'existing_merchant_payable')::numeric then
      raise exception 'Way % requires current COD reconciliation verification before payout.',r.delivery_way_id;
    end if;
    parcel_id:=r.parcel_id;
    way_id:=r.delivery_way_id;
    advance:=coalesce(r.amount,0);
    net:=(r.calculation->>'net_balance')::numeric;
    delta:=net+advance-r.merchant_final_settlement_amount;
    draft_version:=r.draft_version;
    return next;
  end loop;
end $$;
revoke all on function private.be_way_cod_batch_values(uuid[]) from public,anon,authenticated;

do $patch$
declare
  v_def text;
  v_marker text;
begin
  v_def:=pg_get_functiondef('public.be_finance_create_settlement_batch_v3(uuid[],date,date,date,numeric,numeric,numeric,numeric,text,text,text)'::regprocedure);
  v_marker:='  v_capacity numeric;';
  if strpos(v_def,v_marker)=0 then raise exception 'Batch declaration contract changed.'; end if;
  v_def:=replace(v_def,v_marker,v_marker||$d$
  v_verified_count integer;
  v_verified_credits numeric;
  v_verified_debits numeric;
  v_verified_advances numeric;
  v_balance_items jsonb;
$d$);
  v_marker:='    select coalesce(sum(q.merchant_final_settlement_amount), 0)';
  if strpos(v_def,v_marker)=0 then raise exception 'Batch lock/capacity contract changed.'; end if;
  v_def:=replace(v_def,v_marker,$b$
    select count(*),coalesce(sum(greatest(v.delta,0)),0),coalesce(sum(greatest(-v.delta,0)),0),
           coalesce(sum(v.advance),0),coalesce(jsonb_agg(to_jsonb(v)), '[]'::jsonb)
      into v_verified_count,v_verified_credits,v_verified_debits,v_verified_advances,v_balance_items
      from private.be_way_cod_batch_values(p_parcel_ids) v;
    if v_verified_count>0 then
      if coalesce(p_batch_credits,0)<>0 or coalesce(p_batch_deductions,0)<>0
        or coalesce(p_advance_recovery,0)<>0 or coalesce(p_withholding_tax,0)<>0 then
        raise exception 'Verified COD amounts are already applied. Remove manual adjustments or use a separate batch.';
      end if;
      p_batch_credits:=v_verified_credits;
      p_batch_deductions:=v_verified_debits;
      p_advance_recovery:=v_verified_advances;
    end if;

$b$||v_marker);
  v_marker:='  if coalesce(v_rto_total, 0) > 0 and v_result->>''ok'' = ''true'' then';
  if strpos(v_def,v_marker)=0 then raise exception 'Batch item snapshot contract changed.'; end if;
  v_def:=replace(v_def,v_marker,$s$
  if coalesce(v_verified_count,0)>0 and v_result->>'ok'='true' then
    v_batch_id:=(v_result->'batch'->>'id')::uuid;
    update public.be_finance_settlement_batch_items_v3 i
      set source_snapshot=i.source_snapshot||jsonb_build_object('verified_way_cod',v.value)
      from jsonb_array_elements(v_balance_items) v(value)
      where i.batch_id=v_batch_id and i.parcel_id=(v.value->>'parcel_id')::uuid;
    if (v_result#>>'{batch,batch_net_payable}')::numeric=0 and (
        v_verified_count<>(select count(*) from public.be_finance_settlement_batch_items_v3 i where i.batch_id=v_batch_id and i.active)
        or exists(select 1 from jsonb_array_elements(v_balance_items) v(value)
                  where (v.value->>'net')::numeric<>0 or (v.value->>'advance')::numeric<=0)) then
      raise exception 'Zero payout closure requires every selected Way to be fully advanced and verified.';
    end if;
  end if;

$s$||v_marker);
  execute v_def;

  v_def:=pg_get_functiondef('private.be_finalize_merchant_batch_v200(uuid)'::regprocedure);
  v_marker:='   insert into private.be_merchant_settlement_receipts_v200(';
  if strpos(v_def,v_marker)=0 then raise exception 'Batch finalization contract changed.'; end if;
  v_def:=replace(v_def,v_marker,$f$
   if i.source_snapshot ? 'verified_way_cod' then
     if private.be_merchant_settlement_open_return(i.delivery_way_id)
       or not exists(select 1 from private.be_way_cod_batch_values(array[i.parcel_id]) v
                     where to_jsonb(v)=i.source_snapshot->'verified_way_cod') then
       raise exception 'Verified COD changed or this Way has an open return.';
     end if;
     if (i.source_snapshot#>>'{verified_way_cod,advance}')::numeric>0 then
       perform private.be_way_advance_journal(a,p_batch)
         from private.be_way_pickup_advances a where a.delivery_way_id=i.delivery_way_id;
     end if;
   end if;
$f$||v_marker);
  v_marker:='i.merchant_final_settlement_amount,auth.uid(),i.live_snapshot)';
  if strpos(v_def,v_marker)=0 then raise exception 'Merchant receipt contract changed.'; end if;
  execute replace(v_def,v_marker,$r$coalesce((i.source_snapshot#>>'{verified_way_cod,net}')::numeric,i.merchant_final_settlement_amount),
      auth.uid(),i.live_snapshot||jsonb_strip_nulls(jsonb_build_object('verified_way_cod',i.source_snapshot->'verified_way_cod')))$r$);

  v_def:=pg_get_functiondef('public.be_finance_transition_batch_v3(uuid,text,text)'::regprocedure);
  v_marker:='  select * into v_after from public.be_finance_settlement_batches_v3 where id=p_batch_id;';
  if strpos(v_def,v_marker)=0 then raise exception 'Batch approval contract changed.'; end if;
  execute replace(v_def,v_marker,$a$
  if v_action='APPROVE' and v_before.batch_net_payable=0 and exists (
    select 1 from public.be_finance_settlement_batch_items_v3 i
    where i.batch_id=p_batch_id and i.active and i.source_snapshot ? 'verified_way_cod'
  ) then
    perform private.be_finalize_merchant_batch_v200(p_batch_id);
    update public.be_finance_settlement_batches_v3
      set status='PAID',payment_status='PAID',outstanding_amount=0,paid_at=now(),paid_by=v_actor,updated_at=now()
      where id=p_batch_id;
  end if;

$a$||v_marker);

  v_def:=pg_get_functiondef('public.be_finance_way_cod_reconciliation(text,jsonb,integer,boolean)'::regprocedure);
  v_marker:='(v_amounts->>''gross_cod'')::numeric,v_way_row.item_price,0';
  if strpos(v_def,v_marker)=0 then raise exception 'Royal reconciliation COD source changed.'; end if;
  v_def:=replace(v_def,v_marker,'(v_amounts->>''gross_cod'')::numeric,nullif(v_way_row.item_price,0),v_way_row.cod_amount,0');

  v_marker:='''can_save'',v_can_save and not v_locked,''locked'',v_locked,';
  if strpos(v_def,v_marker)=0 then raise exception 'Way reconciliation lookup contract changed.'; end if;
  execute replace(v_def,v_marker,v_marker||$w$
    'can_record_advance',not v_locked and v_role in ('PAYMENT_OFFICER','FINANCE_ADMIN','FINANCE_MANAGER','ADMIN','SUPERADMIN'),
    'can_verify',not v_locked and v_role in ('FINANCE_APPROVER','FINANCE_ADMIN','FINANCE_MANAGER','ADMIN','SUPERADMIN'),
    'recorded_advance',(select a.amount from private.be_way_pickup_advances a where a.delivery_way_id=v_way),
    'verified_version',(select v.draft_version from private.be_way_cod_verified v where v.delivery_way_id=v_way),
$w$);

  v_def:=pg_get_functiondef('public.be_finance_settlement_snapshot_v3(text,text,integer)'::regprocedure);
  v_marker:='''settlement_eligible'', n.effective_eligible,';
  if strpos(v_def,v_marker)=0 then raise exception 'Merchant settlement queue contract changed.'; end if;
  execute replace(v_def,v_marker,v_marker||$q$
      'verified_way_net',(select (v.calculation->>'net_balance')::numeric
        from private.be_way_cod_verified v
        join private.be_way_cod_reconciliation_drafts d
          on d.delivery_way_id=v.delivery_way_id and d.version=v.draft_version
        where v.delivery_way_id=n.delivery_way_id),
$q$);
end;
$patch$;

create function private.be_guard_advanced_registration()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if exists(select 1 from private.be_way_pickup_advances a where a.delivery_way_id=old.delivery_way_id) then
    raise exception 'A confirmed advance exists for this Way. Resolve the advance before changing its financial details.' using errcode='23514';
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end $$;
revoke all on function private.be_guard_advanced_registration() from public,anon,authenticated;
create trigger be_guard_advanced_registration_delete
before delete on public.be_data_entry_parcel_details
for each row execute function private.be_guard_advanced_registration();
create trigger be_guard_advanced_registration_update
before update of delivery_way_id,merchant_id,item_price,cod_amount on public.be_data_entry_parcel_details
for each row when ((old.delivery_way_id,old.merchant_id,old.item_price,old.cod_amount)
  is distinct from (new.delivery_way_id,new.merchant_id,new.item_price,new.cod_amount))
execute function private.be_guard_advanced_registration();

create function private.be_guard_payout_reference_against_advances()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('merchant-payment-reference:'||lower(btrim(new.payment_reference)),0));
  if exists(select 1 from private.be_way_pickup_advances a where lower(btrim(a.payment_reference))=lower(btrim(new.payment_reference))) then
    raise exception 'This payment reference is already used for a pickup advance.';
  end if;
  return new;
end $$;
revoke all on function private.be_guard_payout_reference_against_advances() from public,anon,authenticated;
create trigger be_guard_payout_reference_against_advances before insert or update of payment_reference
on public.be_finance_settlement_payments_v3 for each row execute function private.be_guard_payout_reference_against_advances();
