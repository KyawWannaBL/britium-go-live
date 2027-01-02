create table private.be_warehouse_held_registrations_20261231 (
 way_id text primary key references private.be_exact_way_recovery_manifest_20261231(way_id),
 pickup_date date not null check (pickup_date=date '2026-12-31'),
 serial_no integer generated always as (right(way_id,4)::integer) stored unique,
 registration_state text not null default 'WAREHOUSE_HELD_REGISTERED' check(registration_state='WAREHOUSE_HELD_REGISTERED'),
 dispatch_allowed boolean not null default false check(not dispatch_allowed),
 settlement_allowed boolean not null default false check(not settlement_allowed),
 registered_at timestamptz not null default now(),
 recorded_by text not null default 'AUTHORIZED_DATABASE_RECOVERY' check(recorded_by='AUTHORIZED_DATABASE_RECOVERY'),
 source_basis text not null default 'OWNER_APPROVED_EXACT_EXCEL_MANIFEST' check(source_basis='OWNER_APPROVED_EXACT_EXCEL_MANIFEST')
);
create table private.be_warehouse_held_receipts_20261231 (
 way_id text primary key references private.be_warehouse_held_registrations_20261231(way_id),
 physical_pieces integer not null check (physical_pieces=case when way_id='D1231-MHC-0053' then 2 else 1 end),
 intake_audit_id uuid not null unique references public.be_warehouse_operation_audit(id),
 stocktake_at timestamptz not null,
 receipt_status text not null default 'RECEIVED_ON_HOLD' check(receipt_status='RECEIVED_ON_HOLD'),
 receipt_method text not null default 'OWNER_CONFIRMED_MANIFEST' check(receipt_method='OWNER_CONFIRMED_MANIFEST'),
 recorded_at timestamptz not null default now(),
 recorded_by text not null default 'AUTHORIZED_DATABASE_RECOVERY' check(recorded_by='AUTHORIZED_DATABASE_RECOVERY')
);
create table private.be_warehouse_held_temp_archive_20261231 (
 original_queue_id uuid primary key,
 way_id text not null unique references private.be_warehouse_held_registrations_20261231(way_id),
 original_queue_row jsonb not null check(jsonb_typeof(original_queue_row)='object' and original_queue_row->>'status'='STAGED' and original_queue_row->>'id'=original_queue_id::text and original_queue_row->>'reserved_way_id' is null),
 archived_at timestamptz not null default now(),
 archive_reason text not null default 'SUPERSEDED_BY_OWNER_APPROVED_WAREHOUSE_HELD_REGISTRATION'
);
alter table private.be_warehouse_held_registrations_20261231 enable row level security;
alter table private.be_warehouse_held_receipts_20261231 enable row level security;
alter table private.be_warehouse_held_temp_archive_20261231 enable row level security;
revoke all on private.be_warehouse_held_registrations_20261231,private.be_warehouse_held_receipts_20261231,private.be_warehouse_held_temp_archive_20261231 from public,anon,authenticated,service_role;
comment on table private.be_warehouse_held_registrations_20261231 is 'Operational exact-ID registration on custody hold. Not canonical dispatch-ready registration; no financial posting.';
comment on table private.be_warehouse_held_receipts_20261231 is 'Owner-confirmed warehouse-held receipt from matched stocktake audit. Not barcode scan or fabricated location; not normal canonical receipt.';
comment on table private.be_warehouse_held_temp_archive_20261231 is 'Lossless backup of exactly the superseded temporary staging rows, private administrative audit only.';
create function private.be_warehouse_held_write_guard_20261231()
returns trigger language plpgsql security definer set search_path='' as $guard$
declare j jsonb:=to_jsonb(new); v_id text; v_pid text; v_seq text;
begin
 -- Exact ID and date serial protection; ordinary writes outside this single manifest are unchanged.
 foreach v_id in array array[j->>'delivery_way_id',j->>'deliver_way_id',j->>'way_id',j->>'waybill_no',j->>'tracking_no',j->>'reserved_way_id'] loop
  if upper(btrim(coalesce(v_id,''))) ~ '^D1231-[A-Z0-9]+-[0-9]{4}$' then
   if exists(select 1 from private.be_warehouse_held_registrations_20261231 h
     where h.way_id=upper(btrim(v_id)) or (tg_argv[0]='IDENTITY' and h.serial_no=right(btrim(v_id),4)::int))
   then raise exception 'WAREHOUSE_HELD_EXACT_ID: release through reviewed recovery workflow before normal registration, dispatch or finance' using errcode='55000'; end if;
  end if;
 end loop;
 if tg_argv[0] in ('IDENTITY','QUEUE') then
   v_pid:=coalesce(nullif(j->>'pickup_id',''),nullif(j->>'pickup_way_id',''));
   v_seq:=j->>'parcel_sequence';
   if v_pid is not null and coalesce(v_seq,'') ~ '^[0-9]+$' and exists(
    select 1 from private.be_exact_way_recovery_manifest_20261231 m
    join private.be_warehouse_held_registrations_20261231 h on h.way_id=m.way_id
    where m.candidate_pickup_id=v_pid and m.candidate_parcel_sequence::text=v_seq)
   then raise exception 'WAREHOUSE_HELD_PICKUP_SLOT: release through reviewed recovery workflow before restaging or registering' using errcode='55000';end if;
 end if;
 return new;
end $guard$;
revoke all on function private.be_warehouse_held_write_guard_20261231() from public,anon,authenticated,service_role;
create trigger aa_warehouse_held_exact_id_20261231 before insert or update on public.be_delivery_way_id_registry for each row execute function private.be_warehouse_held_write_guard_20261231('IDENTITY');
create trigger aa_warehouse_held_exact_id_20261231 before insert or update on public.be_data_entry_parcel_details for each row execute function private.be_warehouse_held_write_guard_20261231('IDENTITY');
create trigger aa_warehouse_held_exact_id_20261231 before insert or update on public.be_data_entry_register_rows for each row execute function private.be_warehouse_held_write_guard_20261231('IDENTITY');
create trigger aa_warehouse_held_exact_id_20261231 before insert or update on public.delivery_waybills for each row execute function private.be_warehouse_held_write_guard_20261231('IDENTITY');
create trigger aa_warehouse_held_exact_id_20261231 before insert or update on public.be_waybill_ledger for each row execute function private.be_warehouse_held_write_guard_20261231('IDENTITY');
create trigger aa_warehouse_held_exact_id_20261231 before insert or update on public.be_warehouse_receipts_v36 for each row execute function private.be_warehouse_held_write_guard_20261231('IDENTITY');
create trigger aa_warehouse_held_exact_id_20261231 before insert or update on private.be_wayid_grouping_queue_v1 for each row execute function private.be_warehouse_held_write_guard_20261231('QUEUE');
create trigger aa_warehouse_held_exact_id_20261231 before insert or update on public.be_wayplan_membership_v40 for each row execute function private.be_warehouse_held_write_guard_20261231('PROTECTED');
create trigger aa_warehouse_held_exact_id_20261231 before insert or update on public.be_finance_settlement_batch_items_v3 for each row execute function private.be_warehouse_held_write_guard_20261231('PROTECTED');
create trigger aa_warehouse_held_exact_id_20261231 before insert or update on public.be_finance_predispatch_reviews_v1 for each row execute function private.be_warehouse_held_write_guard_20261231('PROTECTED');
create trigger aa_warehouse_held_exact_id_20261231 before insert or update on public.be_finance_cod_settlements_v48 for each row execute function private.be_warehouse_held_write_guard_20261231('PROTECTED');
create trigger aa_warehouse_held_exact_id_20261231 before insert or update on public.be_cod_settlements for each row execute function private.be_warehouse_held_write_guard_20261231('PROTECTED');
create function private.be_activate_warehouse_held_20261231() returns jsonb
language plpgsql security invoker set search_path='' as $activate$
declare n integer; pieces integer; matched integer; removed integer;
begin
 if session_user<>'postgres' or current_setting('role',true)<>'none' then
   raise exception 'Restricted database recovery operator only' using errcode='42501';end if;
 perform pg_advisory_xact_lock(hashtextextended('WAY-GROUP-STAGING:2026-12-31',0));
 -- Short atomic write window: on contention abort without any data change.
 lock table public.be_delivery_way_id_registry in share row exclusive mode;
 lock table public.be_data_entry_parcel_details in share row exclusive mode;
 lock table public.be_data_entry_register_rows in share row exclusive mode;
 lock table public.delivery_waybills in share row exclusive mode;
 lock table public.be_waybill_ledger in share row exclusive mode;
 lock table public.be_warehouse_receipts_v36 in share row exclusive mode;
 lock table private.be_wayid_grouping_queue_v1 in share row exclusive mode;
 lock table public.be_wayplan_membership_v40 in share row exclusive mode;
 lock table public.be_finance_settlement_batch_items_v3 in share row exclusive mode;
 lock table public.be_finance_predispatch_reviews_v1 in share row exclusive mode;
 lock table public.be_finance_cod_settlements_v48 in share row exclusive mode;
 lock table public.be_cod_settlements in share row exclusive mode;
 if exists(select 1 from private.be_warehouse_held_registrations_20261231) or exists(select 1 from private.be_warehouse_held_receipts_20261231) or exists(select 1 from private.be_warehouse_held_temp_archive_20261231) then
   raise exception 'Recovery already initiated; verify existing activation instead';end if;
 select count(*),sum(physical_pieces) into n,pieces from private.be_exact_way_recovery_manifest_20261231
 where pickup_date=date '2026-12-31' and owner_confirmed_physical_receipt;
 if n<>218 or pieces<>219 or (select count(*) from private.be_exact_way_recovery_manifest_20261231)<>218 then raise exception 'Manifest total mismatch';end if;
 if (select count(*) from public.be_warehouse_operation_audit a where a.action_code='MD_MANIFEST_INTAKE_CONFIRMED_20270102' and a.action_status='CONFIRMED_MANIFEST_INTAKE' and a.metadata->>'reconciliation_batch'='D1231_218_EXACT_20270102_0614')<>218 then raise exception 'Warehouse stocktake count mismatch';end if;
 select count(*) into matched from private.be_exact_way_recovery_manifest_20261231 m
 join public.be_warehouse_operation_audit a on a.tracking_no=m.way_id
 where a.action_code='MD_MANIFEST_INTAKE_CONFIRMED_20270102' and a.action_status='CONFIRMED_MANIFEST_INTAKE'
 and a.metadata->>'reconciliation_batch'='D1231_218_EXACT_20270102_0614'
 and a.metadata->>'source_way_id'=m.way_id and a.metadata->>'source_merchant_code'=m.source_merchant_code
 and (a.metadata->>'physical_pieces')::int=m.physical_pieces and (a.metadata->>'source_row')::int=m.source_excel_row-6112
 and nullif(a.metadata->>'stocktake_at','') is not null;
 if matched<>218 then raise exception 'Stocktake and source do not agree';end if;
 if (select count(*) from private.be_exact_way_recovery_manifest_20261231 where live_draft_state='STAGED')<>52 then raise exception 'Replacement map mismatch';end if;
 if (select count(*) from private.be_wayid_grouping_queue_v1 where pickup_date=date '2026-12-31')<>52 then raise exception 'Active December 31 queue changed';end if;
 select count(*) into matched from private.be_exact_way_recovery_manifest_20261231 m
 join private.be_wayid_grouping_queue_v1 q on q.pickup_id=m.candidate_pickup_id and q.parcel_sequence=m.candidate_parcel_sequence
 and q.merchant_code=m.live_merchant_code and q.pickup_date=m.pickup_date and q.status='STAGED' and q.reserved_way_id is null
 and q.payload->>'delivery_way_id'=m.review_flags->>'temporary_reference'
 where m.live_draft_state='STAGED';
 if matched<>52 then raise exception 'Temporary replacements changed; stop';end if;
 if exists(select 1 from public.be_delivery_way_id_registry where delivery_way_id like 'D1231-%')
 or exists(select 1 from public.be_data_entry_parcel_details where delivery_way_id like 'D1231-%')
 or exists(select 1 from public.be_data_entry_register_rows where delivery_way_id like 'D1231-%')
 or exists(select 1 from public.delivery_waybills where delivery_way_id like 'D1231-%')
 or exists(select 1 from public.be_waybill_ledger where delivery_way_id like 'D1231-%')
 or exists(select 1 from public.be_warehouse_receipts_v36 where delivery_way_id like 'D1231-%')
 or exists(select 1 from public.be_wayplan_membership_v40 where delivery_way_id like 'D1231-%')
 or exists(select 1 from public.be_finance_settlement_batch_items_v3 where delivery_way_id like 'D1231-%')
 or exists(select 1 from public.be_finance_predispatch_reviews_v1 where delivery_way_id like 'D1231-%')
 or exists(select 1 from public.be_finance_cod_settlements_v48 where delivery_way_id like 'D1231-%')
 or exists(select 1 from public.be_cod_settlements where delivery_way_id like 'D1231-%') then raise exception 'A canonical/finance/dispatch record already exists; no mutation';end if;
 if exists(select 1 from public.be_delivery_way_id_registry r join private.be_exact_way_recovery_manifest_20261231 m on m.candidate_pickup_id=r.pickup_id and m.candidate_parcel_sequence=r.parcel_sequence)
 or exists(select 1 from public.be_data_entry_parcel_details d join private.be_exact_way_recovery_manifest_20261231 m on m.candidate_pickup_id=d.pickup_id and m.candidate_parcel_sequence=d.parcel_sequence)
 then raise exception 'Matched pickup slot already registered';end if;
 insert into private.be_warehouse_held_registrations_20261231(way_id,pickup_date)
 select way_id,pickup_date from private.be_exact_way_recovery_manifest_20261231;
 insert into private.be_warehouse_held_receipts_20261231(way_id,physical_pieces,intake_audit_id,stocktake_at)
 select m.way_id,m.physical_pieces,a.id,(a.metadata->>'stocktake_at')::timestamptz
 from private.be_exact_way_recovery_manifest_20261231 m join public.be_warehouse_operation_audit a on a.tracking_no=m.way_id
 where a.action_code='MD_MANIFEST_INTAKE_CONFIRMED_20270102' and a.action_status='CONFIRMED_MANIFEST_INTAKE'
 and a.metadata->>'reconciliation_batch'='D1231_218_EXACT_20270102_0614';
 if (select count(*) from private.be_warehouse_held_registrations_20261231)<>218 or (select count(*) from private.be_warehouse_held_receipts_20261231)<>218 or (select sum(physical_pieces) from private.be_warehouse_held_receipts_20261231)<>219 then raise exception 'Held registration or receiving failed';end if;
 insert into private.be_warehouse_held_temp_archive_20261231(original_queue_id,way_id,original_queue_row)
 select q.id,m.way_id,to_jsonb(q) from private.be_exact_way_recovery_manifest_20261231 m
 join private.be_wayid_grouping_queue_v1 q on q.pickup_id=m.candidate_pickup_id and q.parcel_sequence=m.candidate_parcel_sequence
 and q.merchant_code=m.live_merchant_code and q.pickup_date=m.pickup_date and q.status='STAGED' and q.reserved_way_id is null
 and q.payload->>'delivery_way_id'=m.review_flags->>'temporary_reference' where m.live_draft_state='STAGED';
 if (select count(*) from private.be_warehouse_held_temp_archive_20261231)<>52 then raise exception 'Lossless archive incomplete';end if;
 delete from private.be_wayid_grouping_queue_v1 q using private.be_warehouse_held_temp_archive_20261231 a
 where q.id=a.original_queue_id and q.status='STAGED' and q.reserved_way_id is null and to_jsonb(q)=a.original_queue_row;
 get diagnostics removed=row_count;
 if removed<>52 or exists(select 1 from private.be_wayid_grouping_queue_v1 where pickup_date=date '2026-12-31') then raise exception 'Temporary removal did not reconcile; rolled back';end if;
 return jsonb_build_object('warehouse_held_registered',218,'warehouse_held_received',218,'physical_pieces',219,'temporary_archived_and_removed',removed,'dispatch_allowed',0,'settlement_allowed',0,'canonical_registration_written',0,'financial_records_written',0,'receipt_method','OWNER_CONFIRMED_MANIFEST');
end $activate$;
revoke all on function private.be_activate_warehouse_held_20261231() from public,anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION public.be_warehouse_manifest_intake_v1()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_role text; v_result jsonb;
begin
  if auth.uid() is null and not (session_user='postgres' and current_setting('role',true)='none') then
    raise exception 'Authentication required' using errcode='42501';
  end if;
  -- Existing internal warehouse authorization is required; this HQ stocktake
  -- must not expose another branch's data.
  v_role:=public.be_warehouse_assert_internal();
  if v_role not in ('WAREHOUSE','WAREHOUSE_STAFF','SORTER','SUPERVISOR','OPERATIONS','OPERATIONS_ADMIN','ADMIN','SUPERADMIN') then
    raise exception 'HQ warehouse permission required' using errcode='42501';
  end if;
  with source as (
    select a.tracking_no as way_id,a.metadata->>'source_merchant_code' as merchant_code,
      a.metadata->>'source_merchant_name' as merchant_name,
      (a.metadata->>'physical_pieces')::int as pieces,
      (a.metadata->>'source_row')::int as source_row,
      a.metadata->>'hold_reason' as hold_reason,
      a.metadata->>'stocktake_at' as stocktake_at,
      a.created_at as intake_recorded_at
    from public.be_warehouse_operation_audit a
    where a.action_code='MD_MANIFEST_INTAKE_CONFIRMED_20270102'
      and a.action_status='CONFIRMED_MANIFEST_INTAKE'
      and a.metadata->>'reconciliation_batch'='D1231_218_EXACT_20270102_0614'
      and a.tracking_no ~ '^D1231-[A-Z0-9]+-[0-9]{4}$'
      and a.tracking_no not like '%-OTH-%'
      and a.metadata->>'source_way_id'=a.tracking_no
  ), rollup as (
    select s.*, d.registration_count, r.receipt_count, r.receipt_status,
      h.registration_state as warehouse_held_registration_status, hr.receipt_status as warehouse_held_receipt_status,
      hr.receipt_method as warehouse_held_receipt_method, hr.recorded_at as warehouse_held_received_at,
      coalesce(h.dispatch_allowed,false) as dispatch_allowed, coalesce(h.settlement_allowed,false) as settlement_allowed,
      case when h.way_id is not null and (d.registration_count<>0 or r.receipt_count<>0) then 'IDENTITY_REVIEW'
           when h.way_id is not null and hr.way_id is not null then 'WAREHOUSE_HELD_RECEIVED'
           when h.way_id is not null then 'WAREHOUSE_HELD_AWAITING_RECEIPT'
           when d.registration_count=0 then 'REGISTRATION_HOLD'
           when d.registration_count<>1 or r.receipt_count>1 then 'IDENTITY_REVIEW'
           when r.receipt_count=0 then 'AWAITING_FORMAL_INBOUND'
           else 'FORMAL_INBOUND_RECORDED' end as intake_state
    from source s
    left join private.be_warehouse_held_registrations_20261231 h on h.way_id=s.way_id
    left join private.be_warehouse_held_receipts_20261231 hr on hr.way_id=s.way_id
    cross join lateral (select count(*)::int as registration_count
      from public.be_data_entry_parcel_details d where d.delivery_way_id=s.way_id) d
    cross join lateral (select count(*)::int as receipt_count,max(r.warehouse_status::text) as receipt_status
      from public.be_warehouse_receipts_v36 r
      where r.delivery_way_id=s.way_id
        and r.warehouse_status in ('RECEIVED','WAREHOUSE_READY','WAREHOUSE_EXCEPTION')
        and (r.scanned_at is not null or r.warehouse_entered_at is not null)
        and exists(select 1 from public.be_data_entry_parcel_details dd
          where dd.delivery_way_id=s.way_id and dd.pickup_id=r.pickup_id and dd.parcel_sequence=r.parcel_sequence)) r
  )
  select jsonb_build_object('ok',true,'stocktake_at',min(stocktake_at),
    'source_ways',count(*),'physical_pieces',coalesce(sum(pieces),0),
    'warehouse_held_registered',count(*) filter(where warehouse_held_registration_status='WAREHOUSE_HELD_REGISTERED'),
    'warehouse_held_received',count(*) filter(where intake_state='WAREHOUSE_HELD_RECEIVED'),
    'warehouse_held_physical_pieces',coalesce(sum(pieces) filter(where intake_state='WAREHOUSE_HELD_RECEIVED'),0),
    'registered_including_held',count(*) filter(where registration_count=1 or warehouse_held_registration_status='WAREHOUSE_HELD_REGISTERED'),
    'received_including_held',count(*) filter(where intake_state in ('WAREHOUSE_HELD_RECEIVED','FORMAL_INBOUND_RECORDED')),
    'temporary_archived',(select count(*) from private.be_warehouse_held_temp_archive_20261231),
    'registered_ways',count(*) filter(where registration_count=1),
    'unregistered_ways',count(*) filter(where registration_count=0),
    'awaiting_formal_inbound',count(*) filter(where intake_state='AWAITING_FORMAL_INBOUND'),
    'formal_inbound_recorded',count(*) filter(where intake_state='FORMAL_INBOUND_RECORDED'),
    'identity_review',count(*) filter(where intake_state='IDENTITY_REVIEW'),
    'open_ways',count(*) filter(where intake_state<>'FORMAL_INBOUND_RECORDED'),
    'as_of',now(),'rows',coalesce(jsonb_agg(to_jsonb(rollup) order by source_row),'[]'::jsonb))
  into v_result from rollup;
  if (v_result->>'source_ways')::int <> 218 or (v_result->>'physical_pieces')::int <> 219
     or (select count(distinct a.tracking_no) from public.be_warehouse_operation_audit a
     where a.action_code='MD_MANIFEST_INTAKE_CONFIRMED_20270102' and a.metadata->>'reconciliation_batch'='D1231_218_EXACT_20270102_0614')<>218 then
    raise exception 'Manifest intake source incomplete; reconcile before using counts';
  end if;
  return v_result;
end
$function$

;
revoke all on function public.be_warehouse_manifest_intake_v1() from public,anon;
grant execute on function public.be_warehouse_manifest_intake_v1() to authenticated,service_role;
;
