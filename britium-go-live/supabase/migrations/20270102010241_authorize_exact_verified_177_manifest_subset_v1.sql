create table if not exists private.be_exact_manifest_approved_subset_v1 (
 way_id text primary key references private.be_exact_manifest_recovery_v1(way_id),
 snapshot_hash text not null,
 approval_reference text not null check(approval_reference='MD_APPROVED_177_VERIFIED_WAYS_20270102'),
 approved_at timestamptz not null default now()
);
alter table private.be_exact_manifest_approved_subset_v1 enable row level security;
revoke all on private.be_exact_manifest_approved_subset_v1 from public,anon,authenticated;
-- Resolve only the verified set matching the recorded production snapshot. A fresh
-- environment without that exact source evidence leaves the approved set empty.
do $seed$
begin
 perform pg_advisory_xact_lock(hashtextextended('WAY-GROUP-STAGING:2026-12-31',0));
 if (select count(*) from private.be_exact_manifest_recovery_v1)=218
 and (select count(*) from private.be_exact_manifest_recovery_v1 where block_reason is null and validation_status='VERIFIED_ROLLBACK' and validated_at>=now()-interval '2 hours')=177
 and (select md5(string_agg(way_id,',' order by way_id)) from private.be_exact_manifest_recovery_v1 where block_reason is null and validation_status='VERIFIED_ROLLBACK')='b97029ba10a5b18703e394afa1d8f15a'
 and not exists(select 1 from public.be_data_entry_parcel_details where delivery_way_id like 'D1231-%') then
 insert into private.be_exact_manifest_approved_subset_v1(way_id,snapshot_hash,approval_reference)
 select a.way_id,md5(jsonb_build_object('way_id',a.way_id,'source_row',a.source_row,'source_code',a.source_code,'pickup_id',a.pickup_id,'parcel_sequence',a.parcel_sequence,'draft_id',a.draft_id,'draft_snapshot_hash',a.draft_snapshot_hash,'payload',a.payload)::text),'MD_APPROVED_177_VERIFIED_WAYS_20270102'
 from private.be_exact_manifest_recovery_v1 a where a.block_reason is null and a.validation_status='VERIFIED_ROLLBACK' on conflict(way_id) do nothing;
 end if;
end $seed$;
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
   if exists(select 1 from unnest(p_way_ids) requested(way_id) left join private.be_exact_manifest_approved_subset_v1 s on s.way_id=requested.way_id left join private.be_exact_manifest_recovery_v1 a on a.way_id=requested.way_id
    where s.way_id is null or a.way_id is null or a.block_reason is not null or s.snapshot_hash is distinct from md5(jsonb_build_object('way_id',a.way_id,'source_row',a.source_row,'source_code',a.source_code,'pickup_id',a.pickup_id,'parcel_sequence',a.parcel_sequence,'draft_id',a.draft_id,'draft_snapshot_hash',a.draft_snapshot_hash,'payload',a.payload)::text)
      or a.validation_status is null or a.validation_status not in ('VERIFIED_ROLLBACK','REGISTERED_AND_RECEIVED','ALREADY_RECEIVED')
      or (a.validation_status='VERIFIED_ROLLBACK' and (a.validated_at is null or a.validated_at<now()-interval '2 hours' or a.validated_by is distinct from v_actor))) then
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
    select * into q from private.be_wayid_grouping_queue_v1 where pickup_id=a.pickup_id and parcel_sequence=a.parcel_sequence for update;
    if found then
      if a.draft_id is distinct from q.id or q.status<>'STAGED' or md5(q.payload::text) is distinct from a.draft_snapshot_hash then raise exception 'DRAFT_CHANGED_OR_UNMATCHED';end if;
      insert into private.be_exact_manifest_draft_archive_v1(way_id,original_draft,archived_by) values(v_way,to_jsonb(q),v_actor);
      update private.be_wayid_grouping_queue_v1 set payload=a.payload,revision=revision+1 where id=q.id returning id into v_id;
    else
      if a.draft_id is not null then raise exception 'MATCHED_DRAFT_MISSING';end if;
      if a.draft_snapshot_hash is not null and not exists(select 1 from public.be_data_entry_pending_drafts d where d.pickup_id=a.pickup_id and d.parcel_sequence=a.parcel_sequence and md5(d.snapshot::text)=a.draft_snapshot_hash) then raise exception 'PENDING_DRAFT_CHANGED';end if;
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
create or replace function public.be_exact_manifest_recovery_status_v1()
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
begin
 if auth.uid() is null or not public.is_superadmin() then raise exception 'SUPERADMIN_REQUIRED' using errcode='42501';end if;
 return (select jsonb_build_object('source_ways',count(*),'source_blocked',count(*) filter(where a.block_reason is not null),'eligible_for_validation',count(*) filter(where a.block_reason is null),'validated',count(*) filter(where a.validation_status in('VERIFIED_ROLLBACK','REGISTERED_AND_RECEIVED','ALREADY_RECEIVED')),'received',count(*) filter(where a.validation_status in('REGISTERED_AND_RECEIVED','ALREADY_RECEIVED')),
 'approved_count',count(s.way_id),'approved_ready',count(*) filter(where s.way_id is not null and a.block_reason is null and a.validation_status='VERIFIED_ROLLBACK' and a.validated_at>=now()-interval '2 hours' and a.validated_by=auth.uid() and s.snapshot_hash=md5(jsonb_build_object('way_id',a.way_id,'source_row',a.source_row,'source_code',a.source_code,'pickup_id',a.pickup_id,'parcel_sequence',a.parcel_sequence,'draft_id',a.draft_id,'draft_snapshot_hash',a.draft_snapshot_hash,'payload',a.payload)::text)),
 'approved_received',count(*) filter(where s.way_id is not null and a.validation_status in('REGISTERED_AND_RECEIVED','ALREADY_RECEIVED')),
 'reconciliation_holds',count(*) filter(where s.way_id is null),
 'rows',coalesce(jsonb_agg(jsonb_build_object('way_id',a.way_id,'block_reason',a.block_reason,'validation_status',a.validation_status,'validation_reason',a.validation_reason,'approved_for_commit',s.way_id is not null,'ready_to_commit',s.way_id is not null and a.block_reason is null and a.validation_status='VERIFIED_ROLLBACK' and a.validated_at>=now()-interval '2 hours' and a.validated_by=auth.uid() and s.snapshot_hash=md5(jsonb_build_object('way_id',a.way_id,'source_row',a.source_row,'source_code',a.source_code,'pickup_id',a.pickup_id,'parcel_sequence',a.parcel_sequence,'draft_id',a.draft_id,'draft_snapshot_hash',a.draft_snapshot_hash,'payload',a.payload)::text)) order by a.source_row),'[]'::jsonb)) from private.be_exact_manifest_recovery_v1 a left join private.be_exact_manifest_approved_subset_v1 s on s.way_id=a.way_id);
end $fn$;
revoke all on function public.be_exact_manifest_register_receive_v1(text[],boolean) from public,anon;
grant execute on function public.be_exact_manifest_register_receive_v1(text[],boolean) to authenticated;
revoke all on function public.be_exact_manifest_recovery_status_v1() from public,anon;
grant execute on function public.be_exact_manifest_recovery_status_v1() to authenticated;
