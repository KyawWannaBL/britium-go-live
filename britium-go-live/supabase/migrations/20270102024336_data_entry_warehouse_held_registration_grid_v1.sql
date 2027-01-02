-- Read-only Data Entry projection for warehouse-held registrations.
-- No operational or accounting record changes; held rows are NOT released.
create or replace function public.be_data_entry_warehouse_held_grid_v1(p_day date)
returns jsonb
language plpgsql stable security definer
set search_path to ''
as $function$
declare
  v_role text;
  v_rows jsonb;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode='42501';
  end if;
  v_role := lower(regexp_replace(btrim(coalesce(public.be_current_user_role(),public.be_current_role(),'')), '[ _-]+','_','g'));
  if v_role not in ('super_admin','superadmin','app_owner','sys','admin','operations_admin','operations','supervisor','data_entry','encoder','warehouse_staff','warehouse')
     or not public.be_employee_can_access_territory(null,'YGN',null,'read') then
    return '[]'::jsonb;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
      'delivery_way_id',h.way_id,
      'pickup_id',rec.candidate_pickup_id,
      'parcel_sequence',rec.candidate_parcel_sequence,
      'source_serial',h.serial_no,
      'merchant_id',m.source_merchant_code,
      'recipient_name',case when m.source_data->>'name_missing'='true' then null else m.source_data->>'name' end,
      'recipient_phone',case when m.source_data->>'phone_missing'='true' then null else m.source_data->>'phone' end,
      'township',nullif(r.payload->>'township',''),
      'recipient_address',m.source_data->>'address',
      'item_price',m.source_data->>'price',
      'delivery_charges',m.source_data->>'fee',
      'weight_kg',m.source_data->>'weight',
      'surcharge',m.source_data->>'surcharge',
      'cod_amount',m.source_data->>'cod',
      'saved_at',h.registered_at,
      'hold_reason',rec.hold_reason,
      'registration_state',h.registration_state,
      'receipt_status',hr.receipt_status,
      'dispatch_allowed',false,
      'settlement_allowed',false
    ) order by h.serial_no,h.way_id),'[]'::jsonb) into v_rows
  from private.be_warehouse_held_registrations_20261231 h
  join private.be_exact_way_recovery_manifest_20261231 m on m.way_id=h.way_id
  join private.be_exact_manifest_hold_reconciliation_v1 rec on rec.way_id=h.way_id
  join private.be_warehouse_held_receipts_20261231 hr on hr.way_id=h.way_id
  left join private.be_exact_manifest_recovery_v1 r on r.way_id=h.way_id
  where h.registration_state='WAREHOUSE_HELD_REGISTERED'
    and not h.dispatch_allowed and not h.settlement_allowed
    and (h.registered_at at time zone 'Asia/Yangon')::date=p_day
    and m.owner_confirmed_physical_receipt
    and m.source_data->>'way'=h.way_id
    and h.way_id ~ '^D1231-[A-Z0-9]+-[0-9]{4}$'
    and h.way_id not like '%-OTH-%'
    and not exists (select 1 from public.be_data_entry_parcel_details d where d.delivery_way_id=h.way_id)
    and not exists (select 1 from private.be_warehouse_held_canonical_release_v1 rel where rel.way_id=h.way_id and rel.release_state='RELEASED');
  return v_rows;
end
$function$;
revoke all on function public.be_data_entry_warehouse_held_grid_v1(date) from public, anon;
grant execute on function public.be_data_entry_warehouse_held_grid_v1(date) to authenticated;
comment on function public.be_data_entry_warehouse_held_grid_v1(date) is 'Read-only exact-ID HQ warehouse-held registrations for the Myanmar registration day; does not grant dispatch, settlement, or edit authority.';
