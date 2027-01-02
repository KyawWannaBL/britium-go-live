create table private.be_exact_manifest_hold_reconciliation_v1 (
 way_id text primary key references private.be_exact_way_recovery_manifest_20261231(way_id),
 source_code text not null,live_code text,candidate_pickup_id text,candidate_parcel_sequence integer,
 physical_pieces integer not null check(physical_pieces=1),custody_confirmed boolean not null check(custody_confirmed),
 held_receipt_status text not null check(held_receipt_status='RECEIVED_ON_HOLD'),
 match_evidence text,hold_reason text not null,review_flags jsonb not null,
 required_evidence text not null,review_state text not null default 'EVIDENCE_REQUIRED' check(review_state='EVIDENCE_REQUIRED'),
 recorded_at timestamptz not null default now()
);
alter table private.be_exact_manifest_hold_reconciliation_v1 enable row level security;
revoke all on private.be_exact_manifest_hold_reconciliation_v1 from public,anon,authenticated,service_role;
do $reconcile$
begin
 insert into private.be_exact_manifest_hold_reconciliation_v1(way_id,source_code,live_code,candidate_pickup_id,candidate_parcel_sequence,physical_pieces,custody_confirmed,held_receipt_status,match_evidence,hold_reason,review_flags,required_evidence)
 select m.way_id,m.source_merchant_code,m.live_merchant_code,m.candidate_pickup_id,m.candidate_parcel_sequence,m.physical_pieces,m.owner_confirmed_physical_receipt,hr.receipt_status,m.match_evidence,coalesce(r.block_reason,r.validation_reason),m.review_flags,
 case
 when r.block_reason='MERCHANT_CODE_CONFLICT' then 'Verify exact Excel merchant ID and original 31 December pickup account evidence; do not change existing master or reassign COD' ||
  case when coalesce((m.review_flags->>'phone_conflict')::boolean,false) then '; confirm recipient phone' else '' end ||
  case when coalesce((m.review_flags->>'missing_final_cod')::boolean,false) then '; obtain final COD evidence' else '' end
 when r.block_reason='PICKUP_NOT_REGISTERED' then 'Verify original pickup record and dated manifest lineage; no invented pickup IDs or OTH substitution'
 when r.block_reason='MISSING_RECIPIENT_DETAILS' then 'Obtain missing recipient name and/or phone from original merchant documentation; confirm exact slot'
 when r.block_reason='UNMATCHED_TEMPORARY_DRAFT' then 'Verify recipient name and original delivery-fee difference against waybill evidence'
 when r.block_reason='SOURCE_ITEM_AMOUNT_DISAGREES_WITH_DRAFT' then 'Confirm source dash versus draft zero as prepaid treatment and exact delivery-only collection; revalidate amounts'
 when r.block_reason='SOURCE_COD_NOT_RECONCILED' then 'Reconcile documented item, delivery, surcharge and final collection; no inferred COD'
 when r.block_reason='FINANCIAL_EVIDENCE_INCOMPLETE' then 'Confirm documented fee, surcharge and collection treatment with original waybill; no inferred amounts'
 when r.validation_reason like '%AWT_FINANCE_REVIEW_REQUIRED%' then 'Obtain authorized AWT finance-review evidence; no finance approval in warehouse'
 when r.validation_reason like '%FINANCIAL_VALIDATION_ERROR%' then 'Resolve canonical quote validation against original tariff and collection evidence'
 else 'Investigate original validation reason before canonical release' end
 from private.be_exact_way_recovery_manifest_20261231 m
 join private.be_exact_manifest_recovery_v1 r using(way_id)
 join private.be_warehouse_held_receipts_20261231 hr using(way_id)
 join private.be_warehouse_held_registrations_20261231 h using(way_id)
 where not exists(select 1 from private.be_exact_manifest_approved_subset_v1 a where a.way_id=m.way_id)
 and h.dispatch_allowed=false and h.settlement_allowed=false;
 if (select count(*) from private.be_exact_manifest_hold_reconciliation_v1)<>41
 or (select sum(physical_pieces) from private.be_exact_manifest_hold_reconciliation_v1)<>41
 or exists(select 1 from private.be_exact_manifest_hold_reconciliation_v1 h join private.be_exact_manifest_approved_subset_v1 a using(way_id))
 then raise exception 'Reconciliation must cover exactly the 41 non-approved stocktake Ways';end if;
end $reconcile$;