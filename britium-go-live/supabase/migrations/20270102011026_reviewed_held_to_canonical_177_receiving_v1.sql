create table if not exists private.be_warehouse_held_canonical_release_v1 (
 way_id text primary key references private.be_exact_manifest_approved_subset_v1(way_id),
 pickup_id text not null, parcel_sequence integer not null check(parcel_sequence>0),
 actor_id uuid not null, transaction_id bigint not null,
 release_state text not null check(release_state in ('COMMITTING','RELEASED')),
 started_at timestamptz not null default now(),released_at timestamptz,
 unique(pickup_id,parcel_sequence),
 check((release_state='COMMITTING' and released_at is null) or (release_state='RELEASED' and released_at is not null))
);
alter table private.be_warehouse_held_canonical_release_v1 enable row level security;
revoke all on private.be_warehouse_held_canonical_release_v1 from public,anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION private.be_warehouse_held_write_guard_20261231()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare j jsonb:=to_jsonb(new); v_id text; v_pid text; v_seq text;
begin
 -- Exact ID and date serial protection; ordinary writes outside this single manifest are unchanged.
 foreach v_id in array array[j->>'delivery_way_id',j->>'deliver_way_id',j->>'way_id',j->>'waybill_no',j->>'tracking_no',j->>'reserved_way_id'] loop
  if upper(btrim(coalesce(v_id,''))) ~ '^D1231-[A-Z0-9]+-[0-9]{4}$' then
   if exists(select 1 from private.be_warehouse_held_registrations_20261231 h
     where (h.way_id=upper(btrim(v_id)) or (tg_argv[0]='IDENTITY' and h.serial_no=right(btrim(v_id),4)::int))
     and not exists(select 1 from private.be_warehouse_held_canonical_release_v1 rel
       where rel.way_id=h.way_id and h.way_id=upper(btrim(v_id))
       and (rel.release_state='RELEASED' or (rel.release_state='COMMITTING' and rel.actor_id=auth.uid() and rel.transaction_id=txid_current() and tg_argv[0] in ('IDENTITY','QUEUE')))))
   then raise exception 'WAREHOUSE_HELD_EXACT_ID: release through reviewed recovery workflow before normal registration, dispatch or finance' using errcode='55000'; end if;
  end if;
 end loop;
 if tg_argv[0] in ('IDENTITY','QUEUE') then
   v_pid:=coalesce(nullif(j->>'pickup_id',''),nullif(j->>'pickup_way_id',''));
   v_seq:=j->>'parcel_sequence';
   if v_pid is not null and coalesce(v_seq,'') ~ '^[0-9]+$' and exists(
    select 1 from private.be_exact_way_recovery_manifest_20261231 m
    join private.be_warehouse_held_registrations_20261231 h on h.way_id=m.way_id
    where m.candidate_pickup_id=v_pid and m.candidate_parcel_sequence::text=v_seq
    and not exists(select 1 from private.be_warehouse_held_canonical_release_v1 rel
      where rel.way_id=m.way_id and rel.pickup_id=v_pid and rel.parcel_sequence::text=v_seq
      and (rel.release_state='RELEASED' or (rel.release_state='COMMITTING' and rel.actor_id=auth.uid() and rel.transaction_id=txid_current()))))
   then raise exception 'WAREHOUSE_HELD_PICKUP_SLOT: release through reviewed recovery workflow before restaging or registering' using errcode='55000';end if;
 end if;
 return new;
end $function$
;
CREATE OR REPLACE FUNCTION public.be_exact_manifest_register_receive_v1(p_way_ids text[], p_dry_run boolean DEFAULT true)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
 SET statement_timeout TO '45s'
AS $function$
declare
 a private.be_exact_manifest_recovery_v1%rowtype;
 q private.be_wayid_grouping_queue_v1%rowtype;
 s jsonb; v_result jsonb; v_receipt jsonb; v_status text; v_err text;
 v_out jsonb:='[]'::jsonb; v_actor uuid:=auth.uid(); v_id uuid; v_way text;
 v_count integer; v_source_date date:=date '2026-12-31';
begin
 if v_actor is null or not public.is_superadmin() then raise exception 'SUPERADMIN_REQUIRED' using errcode='42501'; end if;
 if p_dry_run is null or cardinality(p_way_ids) not between 1 and 10 or array_position(p_way_ids,null) is not null
 or (select count(distinct x) from unnest(p_way_ids) x) <> cardinality(p_way_ids) then raise exception 'INVALID_BATCH'; end if;
 if (select count(*) from private.be_exact_manifest_recovery_v1)<>218
 or (select count(distinct tracking_no) from public.be_warehouse_operation_audit where action_code='MD_MANIFEST_INTAKE_CONFIRMED_20270102' and metadata->>'reconciliation_batch'='D1231_218_EXACT_20270102_0614')<>218 then raise exception 'MANIFEST_INCOMPLETE';end if;
 perform pg_advisory_xact_lock(hashtextextended('WAY-GROUP-STAGING:'||v_source_date::text,0));
 if not p_dry_run then
   if (select count(*) from private.be_exact_manifest_approved_subset_v1)<>177
   or (select md5(string_agg(way_id,',' order by way_id)) from private.be_exact_manifest_approved_subset_v1)<>'b97029ba10a5b18703e394afa1d8f15a' then raise exception 'APPROVED_SUBSET_NOT_COMPLETE'; end if;
   if exists(select 1 from unnest(p_way_ids) requested(way_id) left join private.be_exact_manifest_approved_subset_v1 s on s.way_id=requested.way_id left join private.be_exact_manifest_recovery_v1 manifest_row on manifest_row.way_id=requested.way_id
    where s.way_id is null or manifest_row.way_id is null or manifest_row.block_reason is not null or s.snapshot_hash is distinct from md5(jsonb_build_object('way_id',manifest_row.way_id,'source_row',manifest_row.source_row,'source_code',manifest_row.source_code,'pickup_id',manifest_row.pickup_id,'parcel_sequence',manifest_row.parcel_sequence,'draft_id',manifest_row.draft_id,'draft_snapshot_hash',manifest_row.draft_snapshot_hash,'payload',manifest_row.payload)::text)
      or manifest_row.validation_status is null or manifest_row.validation_status not in ('VERIFIED_ROLLBACK','REGISTERED_AND_RECEIVED','ALREADY_RECEIVED')
      or (manifest_row.validation_status='VERIFIED_ROLLBACK' and (manifest_row.validated_at is null or manifest_row.validated_at<now()-interval '2 hours' or manifest_row.validated_by is distinct from v_actor))) then
       raise exception 'WAY_NOT_IN_APPROVED_VERIFIED_177_OR_VALIDATION_CHANGED';
   end if;
 end if;
 for v_way in select unnest(p_way_ids) order by 1 loop
  v_status:=null; v_err:=null;
  begin
   select * into strict a from private.be_exact_manifest_recovery_v1 where way_id=v_way;
   if a.block_reason is not null then raise exception '%',a.block_reason; end if;
   if not exists(select 1 from public.be_warehouse_operation_audit where action_code='MD_MANIFEST_INTAKE_CONFIRMED_20270102' and tracking_no=v_way and metadata->>'reconciliation_batch'='D1231_218_EXACT_20270102_0614' and metadata->>'source_way_id'=v_way and metadata->>'source_merchant_code'=a.source_code and (metadata->>'source_row')::integer=a.source_row) then raise exception 'CUSTODY_EVIDENCE_MISSING'; end if;
   perform private.be_wayid_grouping_access_v1(a.pickup_id,'create');
   perform private.be_wayid_grouping_access_v1(a.pickup_id,'update');
   perform pg_advisory_xact_lock(hashtextextended('WAYBILL:'||a.pickup_id,0));
   perform pg_advisory_xact_lock(hashtextextended('BE_DELIVERY_DAILY:D1231',0));
   if not exists(select 1 from public.be_portal_pickup_requests p where p.pickup_id=a.pickup_id and p.pickup_date=v_source_date and upper(p.merchant_code)=a.source_code and a.parcel_sequence<=greatest(coalesce(p.expected_parcels,0),coalesce(p.expected_parcel_count,0),coalesce(p.verified_parcels,0),coalesce(p.parcel_count,0))) then raise exception 'PICKUP_LINEAGE_MISMATCH'; end if;
   if a.payload->>'merchant_id' is distinct from a.source_code or a.payload->>'source_way_id' is distinct from v_way then raise exception 'SOURCE_ID_MISMATCH'; end if;
   if not exists(select 1 from public.merchant_master m where m.merchant_code=a.source_code and m.is_active=true) then raise exception 'MERCHANT_INACTIVE_OR_UNVERIFIED'; end if;
   if exists(select 1 from public.be_data_entry_parcel_details d join public.be_warehouse_receipts_v36 r on r.delivery_way_id=d.delivery_way_id and r.pickup_id=d.pickup_id and r.parcel_sequence=d.parcel_sequence where d.delivery_way_id=v_way and d.pickup_id=a.pickup_id and d.parcel_sequence=a.parcel_sequence and r.warehouse_status='RECEIVED' and r.scanned_at is not null)
   and exists(select 1 from private.be_wayid_grouping_queue_v1 where pickup_id=a.pickup_id and parcel_sequence=a.parcel_sequence and reserved_way_id=v_way and status='FINALIZED') then
     v_status:='ALREADY_RECEIVED'; 
   else
    if not private.be_wayid_grouping_unused_v1(a.pickup_id,a.parcel_sequence) then raise exception 'SLOT_ALREADY_USED'; end if;
    -- Reject collisions even where another merchant already used the same daily serial.
    if exists(with h(w) as (
      select delivery_way_id from public.be_delivery_way_id_registry union all select canonical_way_id from public.be_delivery_way_id_aliases_v33 union all select alias_way_id from public.be_delivery_way_id_aliases_v33 union all select delivery_way_id from public.be_pickup_parcel_verifications union all select delivery_way_id from public.be_data_entry_register_rows union all select delivery_way_id from public.be_data_entry_parcel_details union all select delivery_way_id from public.be_portal_cargo_events union all select deliver_way_id from public.be_portal_cargo_events union all select delivery_way_id from public.be_waybill_ledger union all select way_id from public.parcels union all select tracking_code from public.parcels union all select way_id from public.shipments union all select tracking_no from public.shipments union all select delivery_way_id from private.be_removed_data_entry_registrations union all select delivery_way_id from public.be_warehouse_receipts_v36
      ) select 1 from h where upper(btrim(w)) ~ '^D1231-[A-Z0-9]+-[0-9]{3,4}$' and split_part(upper(btrim(w)),'-',3)::int=split_part(v_way,'-',3)::int) then raise exception 'EXACT_ID_OR_DAILY_SERIAL_COLLISION'; end if;
    -- Transition existing, management-confirmed held custody inside the same
    -- transaction as canonical registration and receipt. No receipt or archive is deleted.
    if exists(select 1 from private.be_warehouse_held_registrations_20261231 h where h.way_id=v_way) then
      if not exists(select 1 from private.be_exact_manifest_approved_subset_v1 approval
        join private.be_warehouse_held_receipts_20261231 hr on hr.way_id=approval.way_id
        join private.be_exact_way_recovery_manifest_20261231 source_manifest on source_manifest.way_id=approval.way_id
        where approval.way_id=v_way and hr.receipt_status='RECEIVED_ON_HOLD' and hr.receipt_method='OWNER_CONFIRMED_MANIFEST'
        and source_manifest.owner_confirmed_physical_receipt and hr.physical_pieces=source_manifest.physical_pieces
        and source_manifest.candidate_pickup_id=a.pickup_id and source_manifest.candidate_parcel_sequence=a.parcel_sequence
        and approval.snapshot_hash=md5(jsonb_build_object('way_id',a.way_id,'source_row',a.source_row,'source_code',a.source_code,'pickup_id',a.pickup_id,'parcel_sequence',a.parcel_sequence,'draft_id',a.draft_id,'draft_snapshot_hash',a.draft_snapshot_hash,'payload',a.payload)::text)) then raise exception 'HELD_RELEASE_EVIDENCE_OR_APPROVAL_MISMATCH';end if;
      insert into private.be_warehouse_held_canonical_release_v1(way_id,pickup_id,parcel_sequence,actor_id,transaction_id,release_state)
      values(v_way,a.pickup_id,a.parcel_sequence,v_actor,txid_current(),'COMMITTING');
    end if;
    select * into q from private.be_wayid_grouping_queue_v1 where pickup_id=a.pickup_id and parcel_sequence=a.parcel_sequence for update;
    if found then
      if a.draft_id is distinct from q.id or q.status<>'STAGED' or md5(q.payload::text) is distinct from a.draft_snapshot_hash then raise exception 'DRAFT_CHANGED_OR_UNMATCHED';end if;
      insert into private.be_exact_manifest_draft_archive_v1(way_id,original_draft,archived_by) values(v_way,to_jsonb(q),v_actor);
      update private.be_wayid_grouping_queue_v1 set payload=a.payload,revision=revision+1 where id=q.id returning id into v_id;
    else
      if a.draft_id is not null then
        if not exists(select 1 from private.be_warehouse_held_temp_archive_20261231 arc
         where arc.original_queue_id=a.draft_id and arc.way_id=v_way and arc.original_queue_row->>'status'='STAGED'
         and arc.original_queue_row->>'pickup_id'=a.pickup_id and (arc.original_queue_row->>'parcel_sequence')::int=a.parcel_sequence
         and md5((arc.original_queue_row->'payload')::text)=a.draft_snapshot_hash) then raise exception 'MATCHED_DRAFT_ARCHIVE_MISSING_OR_CHANGED';end if;
        insert into private.be_exact_manifest_draft_archive_v1(way_id,original_draft,archived_by)
        select v_way,arc.original_queue_row,v_actor from private.be_warehouse_held_temp_archive_20261231 arc where arc.original_queue_id=a.draft_id and arc.way_id=v_way;
      end if;
      if a.draft_id is null and a.draft_snapshot_hash is not null and not exists(select 1 from public.be_data_entry_pending_drafts d where d.pickup_id=a.pickup_id and d.parcel_sequence=a.parcel_sequence and md5(d.snapshot::text)=a.draft_snapshot_hash) then raise exception 'PENDING_DRAFT_CHANGED';end if;
      insert into private.be_wayid_grouping_queue_v1(pickup_id,parcel_sequence,pickup_date,merchant_code,staged_by,payload)
       values(a.pickup_id,a.parcel_sequence,v_source_date,a.source_code,v_actor,a.payload) returning id into v_id;
    end if;
    insert into public.be_delivery_way_id_registry(delivery_way_id,pickup_id,parcel_sequence) values(v_way,a.pickup_id,a.parcel_sequence);
    update private.be_wayid_grouping_queue_v1 set status='RESERVED',reserved_way_id=v_way,reserved_by=v_actor,reserved_at=now(),grouping_choice='NO' where id=v_id;
    v_result:=public.be_wayid_grouping_commit_v1(v_id);
    if v_result->>'way_id' is distinct from v_way or not coalesce((v_result->>'persisted')::boolean,false) then raise exception 'CANONICAL_REGISTRATION_NOT_CONFIRMED';end if;
    if not exists(select 1 from public.be_data_entry_parcel_details d where d.delivery_way_id=v_way and d.pickup_id=a.pickup_id and d.parcel_sequence=a.parcel_sequence and d.merchant_id=a.source_code and d.cod_amount=(a.payload#>>'{expected_registration_quote,cod_amount}')::numeric) then raise exception 'CANONICAL_FINANCIAL_OR_ID_MISMATCH'; end if;
    v_receipt:=public.be_warehouse_receive_scan_v39(a.pickup_id,v_way,'RECEIVE','UNINSPECTED',null,'Management-confirmed inventory: 2027-01-02 04:30 Myanmar time; exact manifest ID entered administratively; physical barcode and condition not independently inspected.',null,'YGN-MAIN','INTAKE',null);
    if not coalesce((v_receipt->>'ok')::boolean,false) or v_receipt->>'status'<>'RECEIVED' then raise exception 'FORMAL_RECEIPT_NOT_CONFIRMED';end if;
    if not exists(select 1 from public.be_warehouse_receipts_v36 where delivery_way_id=v_way and pickup_id=a.pickup_id and parcel_sequence=a.parcel_sequence and warehouse_status='RECEIVED' and scanned_at is not null and parcel_condition='UNINSPECTED') then raise exception 'FORMAL_RECEIPT_VALIDATION_FAILED';end if;
    update private.be_warehouse_held_canonical_release_v1 set release_state='RELEASED',released_at=now() where way_id=v_way and actor_id=v_actor and transaction_id=txid_current() and release_state='COMMITTING';
    if p_dry_run then raise exception 'VERIFIED_ROLLBACK' using errcode='PZ001'; end if;
    v_status:='REGISTERED_AND_RECEIVED';
   end if;
  exception when sqlstate 'PZ001' then v_status:='VERIFIED_ROLLBACK';
  when others then v_status:='BLOCKED'; v_err:=left(sqlerrm,250);
  end;
  update private.be_exact_manifest_recovery_v1 set validation_status=v_status,validation_reason=v_err,validated_at=now(),validated_by=v_actor where way_id=v_way;
  v_out:=v_out||jsonb_build_array(jsonb_build_object('way_id',v_way,'status',v_status,'reason',v_err));
 end loop;
 return jsonb_build_object('dry_run',p_dry_run,'rows',v_out);
end
$function$
;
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
    left join private.be_warehouse_held_registrations_20261231 h on h.way_id=s.way_id and not exists(select 1 from private.be_warehouse_held_canonical_release_v1 rel where rel.way_id=h.way_id and rel.release_state='RELEASED')
    left join private.be_warehouse_held_receipts_20261231 hr on hr.way_id=h.way_id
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
