-- Read-only intake reconciliation for stocktake-confirmed exact source labels.
-- Does not create, modify, or release any canonical parcel, receipt, or finance record.
create or replace function public.be_warehouse_manifest_intake_v1()
returns jsonb
language plpgsql
stable security definer
set search_path = ''
as $$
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
      case when d.registration_count=0 then 'REGISTRATION_HOLD'
           when d.registration_count<>1 or r.receipt_count>1 then 'IDENTITY_REVIEW'
           when r.receipt_count=0 then 'AWAITING_FORMAL_INBOUND'
           else 'FORMAL_INBOUND_RECORDED' end as intake_state
    from source s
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
$$;
revoke all on function public.be_warehouse_manifest_intake_v1() from public,anon,authenticated;
grant execute on function public.be_warehouse_manifest_intake_v1() to authenticated;
comment on function public.be_warehouse_manifest_intake_v1() is 'Read-only management-confirmed Jan 2 stocktake intake, distinct from formal inbound and dispatch custody. Exact source IDs; no finance writes.';
