-- Allow physical custody after the final dispatch scan advances the released plan to DISPATCHED.
-- Require a prior Supervisor review and dispatch-ready timestamp plus actual DISPATCHED plan status.
-- Existing role, branch, scan, return, proof and Finance guards remain unchanged.

CREATE OR REPLACE FUNCTION public.be_provider_custody_lookup_v2(p_way_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare w text:=upper(btrim(coalesce(p_way_id,'')));r record;n integer;can boolean;
begin
 if auth.uid() is null or coalesce(auth.jwt()->>'is_anonymous','false')='true' or not exists(select 1 from public.be_user_account_registry a where a.auth_user_id=auth.uid() and coalesce(a.active,true) and coalesce(a.is_active,true) and lower(coalesce(a.status,'active')) in ('active','enabled'))
 or lower(replace(coalesce(public.be_current_role(),''),'-','_')) not in ('superadmin','super_admin','operation_manager','operations_manager','warehouse','warehouse_staff','warehouse_lead','warehouse_manager','operations','operations_admin','supervisor','admin') then raise insufficient_privilege;end if;
 if not private.be_partner_current_v4(w) then return jsonb_build_object('ok',false,'error','CURRENT_WAY_NOT_FOUND');end if;
 select count(distinct d.wayplan_id) into n from public.be_wayplan_dispatches d join public.be_wayplan_membership_v40 m on m.wayplan_id=d.wayplan_id where m.delivery_way_id=w and m.membership_status not in ('CANCELLED','COMPLETED','RTO') and d.metadata->>'plan_type'='THIRD_PARTY_PROVIDER_TRANSFER' and upper(coalesce(d.wayplan_status,'')) not in ('CANCELLED','CANCELED','COMPLETED','CLOSED');
 if n<>1 then return jsonb_build_object('ok',false,'error',case when n=0 then 'NO_ACTIVE_TRANSFER_WAYPLAN' else 'MULTIPLE_ACTIVE_TRANSFER_WAYPLANS' end);end if;
 select distinct d.wayplan_id,d.branch_code,upper(d.metadata->>'provider_code') provider_code,upper(d.metadata->>'handover_location_code') site_code into r
 from public.be_wayplan_dispatches d join public.be_wayplan_membership_v40 m on m.wayplan_id=d.wayplan_id where m.delivery_way_id=w and m.membership_status not in ('CANCELLED','COMPLETED','RTO') and d.metadata->>'plan_type'='THIRD_PARTY_PROVIDER_TRANSFER' and upper(coalesce(d.wayplan_status,'')) not in ('CANCELLED','CANCELED','COMPLETED','CLOSED');
 perform public.be_branch_scope_v1(r.branch_code);
 can:=coalesce((public.be_provider_transfer_capabilities_v1()->>'custody_enabled')::boolean,false)
 and exists(select 1 from public.be_wayplan_review_v43 v where v.wayplan_id=r.wayplan_id and (v.review_status='DISPATCH_READY' or (v.review_status='DISPATCHED' and v.reviewed_at is not null and v.dispatch_ready_at is not null and exists(select 1 from public.be_wayplan_dispatches wd where wd.wayplan_id=v.wayplan_id and upper(wd.wayplan_status)='DISPATCHED'))))
 and exists(select 1 from public.be_provider_handover_sites_v1 h where h.provider_code=r.provider_code and h.origin_branch_code=r.branch_code and upper(h.location_code)=r.site_code and h.active and h.verified_at is not null and h.verified_by is not null)
 and exists(select 1 from public.be_dispatch_scans_v39 s where s.delivery_way_id=w and s.wayplan_code=r.wayplan_id and s.scan_status='SCANNED' and not exists(select 1 from public.be_warehouse_return_scans_v39 b where b.delivery_way_id=w and b.scanned_at>=s.scanned_at))
 and not exists(select 1 from public.be_provider_transfer_custody_v1 h where h.delivery_way_id=w and (h.wayplan_id=r.wayplan_id or not exists(select 1 from public.be_warehouse_return_scans_v39 b where b.delivery_way_id=w and b.scanned_at>h.physically_handed_over_at)))
 and exists(select 1 from public.be_data_entry_parcel_details p where p.delivery_way_id=w and upper(coalesce(p.parcel_status,'')) not in ('DELIVERED','RTO','CANCELLED','CLOSED','SETTLED'))
 and not exists(select 1 from public.be_thirdparty_cs_current_v1 c where c.delivery_way_id=w and c.outcome in ('DELIVERED','RTO'));
 return jsonb_build_object('ok',true,'delivery_way_id',w,'wayplan_id',r.wayplan_id,'provider_code',r.provider_code,'site_code',r.site_code,'branch_code',r.branch_code,'ready',coalesce(can,false));
end $function$
;

CREATE OR REPLACE FUNCTION public.be_provider_transfer_confirm_handover_v1(p_way_id text, p_wayplan_id text, p_provider_code text, p_location_code text, p_manifest_ref text, p_receiver_name text, p_provider_receipt_ref text, p_proof_reference text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
declare
  v_way text:=upper(btrim(coalesce(p_way_id,'')));
  v_plan text:=btrim(coalesce(p_wayplan_id,''));
  v_provider text:=upper(btrim(coalesce(p_provider_code,'')));
  v_location text:=upper(btrim(coalesce(p_location_code,'')));
  v_actor uuid:=auth.uid();
  v_role text:=lower(replace(coalesce(public.be_current_role(),''),'-','_'));
  v_last_scan timestamptz;
  v_branch text;
begin
  if not exists(select 1 from public.be_provider_transfer_release_control_v1 where control_key='PROVIDER_TRANSFER_V1' and custody_enabled) then raise exception 'Provider custody confirmation not yet enabled'; end if;
  if v_actor is null or v_role not in
     ('superadmin','super_admin','operation_manager','operations_manager',
      'warehouse','warehouse_staff','warehouse_lead','warehouse_manager',
      'operations','operations_admin','supervisor','admin')
    then raise exception 'Authorized Warehouse or Operations staff required'; end if;
  -- The Warehouse legacy assertion excludes some Operations Manager roles;
  -- this RPC has its own explicit role+branch+auth gate and does not bypass
  -- Supervisor release or the actual dispatch scan.
  if coalesce(auth.jwt()->>'is_anonymous','false')='true' then
    raise exception 'Anonymous sessions cannot confirm provider custody';
  end if;
  if length(btrim(coalesce(p_manifest_ref,'')))<5
    or length(btrim(coalesce(p_receiver_name,'')))<3
    or length(btrim(coalesce(p_provider_receipt_ref,'')))<5
    or length(btrim(coalesce(p_proof_reference,'')))<5
    then raise exception 'Physical manifest, receiver, provider receipt and evidence are mandatory';
  end if;
  select branch_code into v_branch
  from public.be_wayplan_dispatches
  where wayplan_id=v_plan
    and metadata->>'plan_type'='THIRD_PARTY_PROVIDER_TRANSFER'
    and upper(metadata->>'provider_code')=v_provider
    and upper(metadata->>'handover_location_code')=v_location;
  if v_branch is null then raise exception 'Approved third-party transfer Wayplan not found'; end if;
  perform public.be_branch_scope_v1(v_branch);
  if not exists(
    select 1 from public.be_wayplan_review_v43 r
    where r.wayplan_id=v_plan and (r.review_status='DISPATCH_READY' or (r.review_status='DISPATCHED' and r.reviewed_at is not null and r.dispatch_ready_at is not null and exists(select 1 from public.be_wayplan_dispatches wd where wd.wayplan_id=r.wayplan_id and upper(wd.wayplan_status)='DISPATCHED')))
  ) then raise exception 'Verified Supervisor dispatch release required'; end if;
  if not exists (
    select 1 from public.be_wayplan_membership_v40 m
    where m.wayplan_id=v_plan and upper(m.delivery_way_id)=v_way
      and m.membership_status not in ('CANCELLED','COMPLETED','RTO')
  ) then raise exception 'Way is not active in this Wayplan'; end if;
  if not exists(
    select 1 from public.be_provider_handover_sites_v1 h
    where h.provider_code=v_provider and h.origin_branch_code=v_branch
      and upper(h.location_code)=v_location and h.active
      and h.verified_at is not null and h.verified_by is not null
  ) then raise exception 'Approved provider handover site is no longer active'; end if;
  select max(scanned_at) into v_last_scan
  from public.be_dispatch_scans_v39 ds
  where upper(ds.delivery_way_id)=v_way and ds.wayplan_code=v_plan
    and ds.scan_status='SCANNED';
  if v_last_scan is null then
    raise exception 'Physical Warehouse Dispatch Scan is required before partner handover';
  end if;
  if exists (
    select 1 from public.be_warehouse_return_scans_v39 rs
    where upper(rs.delivery_way_id)=v_way and rs.scanned_at>=v_last_scan
  ) then raise exception 'Parcel already physically returned after dispatch'; end if;
  if not exists (
    select 1 from public.be_data_entry_parcel_details d
    where upper(d.delivery_way_id)=v_way
      and upper(coalesce(d.parcel_status,'')) not in
        ('DELIVERED','RTO','CANCELLED','CLOSED','SETTLED')
  ) then raise exception 'Way no longer belongs to an active parcel'; end if;
  if exists (
    select 1 from public.be_thirdparty_cs_current_v1 cs
    where upper(cs.delivery_way_id)=v_way
      and upper(coalesce(cs.outcome,'')) in ('DELIVERED','RTO')
  ) then raise exception 'CS has already recorded a terminal third-party outcome'; end if;
  perform pg_advisory_xact_lock(hashtextextended('provider-custody:'||v_way,0));
  if exists (
    select 1 from public.be_provider_transfer_custody_v1 h
    where h.delivery_way_id=v_way and h.wayplan_id=v_plan
  ) then raise exception 'Custody already confirmed for this Wayplan and Way ID'; end if;
  if exists (
    select 1 from public.be_provider_transfer_custody_v1 old
    where old.delivery_way_id=v_way
      and not exists (
        select 1 from public.be_warehouse_return_scans_v39 rs
        where upper(rs.delivery_way_id)=v_way
          and rs.scanned_at>old.physically_handed_over_at
      )
  ) then raise exception 'Earlier provider custody requires a newer actual Warehouse Return Scan before replan'; end if;
  perform private.be_contract_cash_handover_guard_v1(v_way,v_provider,1+(select count(*)::integer from public.be_provider_transfer_custody_v1 h where h.delivery_way_id=v_way));
  insert into public.be_provider_transfer_custody_v1(
    delivery_way_id,wayplan_id,provider_code,handover_location_code,
    attempt_number,handover_manifest_ref,provider_receiver_name,provider_receipt_ref,
    proof_reference,dispatch_scanned_at,confirmed_by
  ) values (
    v_way,v_plan,v_provider,v_location,
    1+(select count(*) from public.be_provider_transfer_custody_v1 h where h.delivery_way_id=v_way),
    btrim(p_manifest_ref),btrim(p_receiver_name),
    btrim(p_provider_receipt_ref),btrim(p_proof_reference),v_last_scan,v_actor
  );
  insert into public.be_audit_events(
    actor_id,actor_email,actor_role,action,resource_type,resource_id,details
  ) values (
    v_actor,coalesce(auth.jwt()->>'email',''),public.be_current_user_role(),
    'PROVIDER_HANDOVER_CONFIRMED_V1','DELIVERY_WAY',v_way,
    jsonb_build_object('wayplan_id',v_plan,'provider_code',v_provider,
      'handover_location_code',v_location,'provider_receipt_ref',p_provider_receipt_ref,
      'manifest_ref',p_manifest_ref,'dispatch_scan_at',v_last_scan,
      'customer_delivery_confirmed',false,'settlement_posted',false)
  );
  return jsonb_build_object('ok',true,'delivery_way_id',v_way,
    'provider_code',v_provider,'wayplan_id',v_plan,
    'handover_recorded',true,'customer_delivery_confirmed',false,
    'settlement_posted',false,'build','PROVIDER_HANDOVER_CONFIRM_V1');
end;
$function$
;
