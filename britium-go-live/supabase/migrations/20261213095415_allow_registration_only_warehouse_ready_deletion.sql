-- WAREHOUSE_READY can be a registration projection before any physical handoff.
-- Keep the existing publication, identity, version, and downstream-history guards.
do $patch$
declare
  v_def text := pg_get_functiondef('public.be_data_entry_registration_delete_v1(jsonb)'::regprocedure);
  v_old text := $old$ or upper(coalesce(v_d.warehouse_status,'')) not in ('','PENDING','NOT_RECEIVED','WAITING','AWAITING_INBOUND','PENDING_INBOUND')$old$;
  v_new text := $new$
 -- REGISTRATION_ONLY_WAREHOUSE_READY
 or v_d.return_scanned_at is not null
 or private.be_data_entry_edit_locked(v_way)
 or (
   upper(coalesce(v_d.warehouse_status,'')) not in ('','PENDING','NOT_RECEIVED','WAITING','AWAITING_INBOUND','PENDING_INBOUND')
   and (
     upper(v_d.warehouse_status) = 'WAREHOUSE_READY'
     and upper(coalesce(v_d.parcel_status,'')) = 'REGISTERED'
     and upper(coalesce(v_d.finance_status,'')) = 'PENDING_INVOICE'
     and not exists (
       select 1 from public.be_warehouse_scan_events s where s.waybill_no in (v_way,v_p.tracking_code)
     )
     and not exists (
       select 1 from public.be_warehouse_scans s
       where s.waybill_no in (v_way,v_p.tracking_code) or s.tracking_number in (v_way,v_p.tracking_code)
     )
     and not exists (
       select 1 from public.be_v32_warehouse_scans s where s.waybill_no in (v_way,v_p.tracking_code)
     )
     and not exists (
       select 1 from public.warehouse_scans s where s.tracking_no in (v_way,v_p.tracking_code)
     )
     and not exists (
       select 1 from public.be_warehouse_inventory i where i.received_at is not null
         and (i.delivery_way_id in (v_way,v_p.tracking_code) or i.way_id in (v_way,v_p.tracking_code)
           or i.waybill_no in (v_way,v_p.tracking_code) or i.tracking_no in (v_way,v_p.tracking_code))
     )
   ) is not true
 )$new$;
begin
  if strpos(v_def,'REGISTRATION_ONLY_WAREHOUSE_READY') > 0 then return; end if;
  if strpos(v_def,v_old) = 0 or strpos(v_def,'SHIPMENT_HISTORY_DELETE_GUARD_V1') = 0 then
    raise exception 'Unexpected registration deletion guard';
  end if;
  execute replace(v_def,v_old,v_new);
end
$patch$;
