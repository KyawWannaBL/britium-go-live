-- The MD has explicitly confirmed personal inspection of the full exact manifest.
-- Record physical inbound only; this is NOT a barcode scan, canonical registration, dispatch or finance approval.
create table private.be_manifest_md_inspection_confirmation_20270102 (
 way_id text primary key references private.be_exact_way_recovery_manifest_20261231(way_id),
 physical_pieces integer not null check(physical_pieces=case when way_id='D1231-MHC-0053' then 2 else 1 end),
 physical_inbound_status text not null default 'INBOUND_RECEIVED' check(physical_inbound_status='INBOUND_RECEIVED'),
 attestation_basis text not null default 'MD_PERSONAL_INSPECTION_CONFIRMED_IN_CHAT' check(attestation_basis='MD_PERSONAL_INSPECTION_CONFIRMED_IN_CHAT'),
 evidence_note text not null default 'Managing Director self-reported personal audit and inspection of all warehouse parcels; no barcode scan or condition grade asserted.',
 recorded_by text not null default 'AUTHORIZED_DATABASE_RECOVERY',
 recorded_at timestamptz not null default now()
);
alter table private.be_manifest_md_inspection_confirmation_20270102 enable row level security;
revoke all on private.be_manifest_md_inspection_confirmation_20270102 from public,anon,authenticated,service_role;
do $confirm$
begin
 if (select count(*) from private.be_exact_way_recovery_manifest_20261231)<>218
 or (select sum(physical_pieces) from private.be_exact_way_recovery_manifest_20261231)<>219
 or (select md5(string_agg(way_id,',' order by way_id)) from private.be_exact_way_recovery_manifest_20261231)<>'0244e78103cfd4445a183fb3fded3197'
 or exists(select 1 from private.be_exact_way_recovery_manifest_20261231 where not owner_confirmed_physical_receipt or pickup_date<>date '2026-12-31' or source_file_sha256<>'f14f8b33950d001785fe75da20877823db8caadf58764167df361a3d19ed54b9' or way_id like '%-OTH-%')
 then raise exception 'Exact source manifest changed; no inspection record written';end if;
 insert into private.be_manifest_md_inspection_confirmation_20270102(way_id,physical_pieces)
 select m.way_id,m.physical_pieces
 from private.be_exact_way_recovery_manifest_20261231 m
 join private.be_warehouse_held_receipts_20261231 hr on hr.way_id=m.way_id and hr.physical_pieces=m.physical_pieces and hr.receipt_status='RECEIVED_ON_HOLD'
 where m.owner_confirmed_physical_receipt;
 if (select count(*) from private.be_manifest_md_inspection_confirmation_20270102)<>218
 or (select sum(physical_pieces) from private.be_manifest_md_inspection_confirmation_20270102)<>219
 then raise exception 'Inspection confirmation incomplete; transaction rolled back';end if;
end $confirm$;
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
      mi.physical_inbound_status, mi.attestation_basis as physical_inspection_basis, mi.recorded_at as physical_inspection_recorded_at,
      coalesce(mi.physical_inbound_status='INBOUND_RECEIVED',false) as md_inspection_confirmed,
      case when h.way_id is not null then rec.hold_reason end as reconciliation_hold_reason,
      case when h.way_id is not null then rec.required_evidence end as reconciliation_required_evidence,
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
    left join private.be_manifest_md_inspection_confirmation_20270102 mi on mi.way_id=s.way_id
    left join private.be_exact_manifest_hold_reconciliation_v1 rec on rec.way_id=h.way_id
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
    'physical_inbound_received',count(*) filter(where physical_inbound_status='INBOUND_RECEIVED'),
    'physical_inbound_received_pieces',coalesce(sum(pieces) filter(where physical_inbound_status='INBOUND_RECEIVED'),0),
    'md_inspection_confirmed',count(*) filter(where md_inspection_confirmed),
    'physical_awaiting_inbound',count(*) filter(where physical_inbound_status is distinct from 'INBOUND_RECEIVED'),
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