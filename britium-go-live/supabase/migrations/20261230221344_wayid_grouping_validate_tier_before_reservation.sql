-- Permanent Way ID validation: no existing queue, parcel, rate or financial records updated.
-- Keep the existing authenticated scope, locks, immutable reservation slots and RPC privileges.
CREATE OR REPLACE FUNCTION private.be_wayid_grouping_valid_tier_v1(p_payload jsonb)
 RETURNS boolean
 LANGUAGE sql IMMUTABLE
 SET search_path TO ''
AS $function$
 SELECT coalesce(jsonb_typeof(p_payload->'customer_tier') = 'string',false)
   AND upper(btrim(coalesce(p_payload->>'customer_tier',''))) IN ('STANDARD','ROYAL','COMMITMENT');
$function$;
REVOKE ALL ON FUNCTION private.be_wayid_grouping_valid_tier_v1(jsonb) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.be_wayid_grouping_stage_v1(p_payload jsonb, p_expected_revision integer DEFAULT NULL::integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 p_id text:=upper(btrim(p_payload->>'pickup_id'));
 seq integer;
 v_date date;
 v_merchant text;
 v_stem text;
 v_count integer;
 q private.be_wayid_grouping_queue_v1%rowtype;
begin
 if jsonb_typeof(p_payload) is distinct from 'object' or octet_length(p_payload::text)>100000 or
    coalesce(p_payload->>'parcel_sequence','') !~ '^[1-9][0-9]{0,3}$' then raise exception 'Invalid registration payload';end if;
 seq:=(p_payload->>'parcel_sequence')::integer;
 perform private.be_wayid_grouping_access_v1(p_id,'create');
 if not private.be_wayid_grouping_managed_v1(p_id) then raise exception 'Grouping not enabled for this pickup';end if;
 select p.pickup_date,greatest(coalesce(p.expected_parcels,0),coalesce(p.expected_parcel_count,0),coalesce(p.verified_parcels,0),coalesce(p.parcel_count,0)) into v_date,v_count
 from public.be_portal_pickup_requests p where p.pickup_id=p_id;
 if v_date is null or seq>v_count then raise exception 'Pickup date/parcel count is invalid';end if;
 v_stem:=public.be_delivery_way_stem(p_id);
 if split_part(v_stem,'-',1) <> 'D'||to_char(v_date,'MMDD') then raise exception 'Pickup date does not match Way ID namespace';end if;
 v_merchant:=split_part(v_stem,'-',2);
 if v_merchant in ('BBB','BLK') then
    v_merchant:=public.be_resolve_bulk_merchant_name(p_payload->>'source_merchant_name');
 elsif upper(btrim(coalesce(p_payload->>'merchant_id',''))) is distinct from v_merchant then
    raise exception 'Merchant does not match pickup';
 end if;
 if v_merchant is null or v_merchant !~ '^[A-Z0-9]+$' or v_merchant in ('BBB','BLK') then raise exception 'Original merchant must resolve from master';end if;
 if coalesce(p_payload->>'source_way_id','') ~* '^D[0-9]{4}-' then raise exception 'Imported existing Way ID must use the protected legacy path';end if;
 if nullif(btrim(p_payload->>'recipient_name'),'') is null or nullif(btrim(p_payload->>'recipient_phone'),'') is null or nullif(btrim(p_payload->>'delivery_address'),'') is null or nullif(btrim(p_payload->>'township'),'') is null then raise exception 'Complete required registration fields';end if;
 if not private.be_wayid_grouping_valid_tier_v1(p_payload) then
  raise exception 'Invalid merchant tier for pickup % parcel %. Select STANDARD, ROYAL or COMMITMENT (not an amount).',p_id,seq using errcode='22023';
 end if;
 perform pg_advisory_xact_lock(hashtextextended('WAY-GROUP-STAGING:'||v_date::text,0));
 perform pg_advisory_xact_lock(hashtextextended('WAYBILL:'||p_id,0));
 if not private.be_wayid_grouping_unused_v1(p_id,seq) then raise exception 'Way already allocated or operationally linked; no regrouping permitted';end if;
 select * into q from private.be_wayid_grouping_queue_v1 where pickup_id=p_id and parcel_sequence=seq for update;
 if found then
  if q.status<>'STAGED' then raise exception 'Registration has already been reserved';end if;
  if q.staged_by<>auth.uid() or q.revision is distinct from p_expected_revision then raise exception 'Draft changed or is owned by another encoder; reload' using errcode='40001';end if;
  update private.be_wayid_grouping_queue_v1 set payload=p_payload,merchant_code=v_merchant,revision=revision+1
   where id=q.id returning * into q;
 else
  if p_expected_revision is not null then raise exception 'Draft no longer exists';end if;
  insert into private.be_wayid_grouping_queue_v1(pickup_id,parcel_sequence,pickup_date,merchant_code,staged_by,payload)
   values(p_id,seq,v_date,v_merchant,auth.uid(),p_payload) returning * into q;
 end if;
 return jsonb_build_object('ok',true,'id',q.id,'revision',q.revision,'status',q.status,'pickup_id',p_id,'parcel_sequence',seq,'merchant_code',v_merchant);
end $function$;
CREATE OR REPLACE FUNCTION public.be_wayid_grouping_stage_editor_v1(p_payload jsonb, p_expected_revision integer, p_editor_snapshot jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare q private.be_wayid_grouping_queue_v1%rowtype; result jsonb;
 p_id text:=upper(btrim(p_payload->>'pickup_id')); seq integer; v_merchant text; v_date date;
begin
 if jsonb_typeof(p_payload) is distinct from 'object' or octet_length(p_payload::text)>100000
 or jsonb_typeof(p_editor_snapshot) is distinct from 'object' or octet_length(p_editor_snapshot::text)>100000
 or coalesce(p_payload->>'parcel_sequence','') !~ '^[1-9][0-9]{0,3}$'
 then raise exception 'Invalid staged editor data';end if;
 seq:=(p_payload->>'parcel_sequence')::integer;
 perform private.be_wayid_grouping_access_v1(p_id,'create');
 if not private.be_wayid_grouping_managed_v1(p_id) then raise exception 'Grouping not enabled for this pickup';end if;
 select pickup_date into v_date from public.be_portal_pickup_requests where pickup_id=p_id;
 if not found or v_date is null then raise exception 'Pickup unavailable';end if;
 perform pg_advisory_xact_lock(hashtextextended('WAY-GROUP-STAGING:'||v_date::text,0));
 perform pg_advisory_xact_lock(hashtextextended('WAYBILL:'||p_id,0));
 select * into q from private.be_wayid_grouping_queue_v1
  where pickup_id=p_id and parcel_sequence=seq for update;
 if found and q.status='RESERVED' then
   perform private.be_wayid_grouping_access_v1(p_id,'update');
   if q.staged_by is distinct from auth.uid() or q.revision is distinct from p_expected_revision then
    raise exception 'Registration changed or owned by another encoder; reload' using errcode='40001';end if;
   -- Only correct details in an incomplete reservation. The slot, date, merchant,
   -- official ID and stage order are immutable.
   v_merchant:=split_part(public.be_delivery_way_stem(p_id),'-',2);
   if v_merchant in ('BBB','BLK') then
    v_merchant:=public.be_resolve_bulk_merchant_name(p_payload->>'source_merchant_name');
   elsif upper(btrim(coalesce(p_payload->>'merchant_id',''))) is distinct from v_merchant then
    raise exception 'Merchant does not match pickup';
   end if;
   if v_merchant is distinct from q.merchant_code or q.pickup_date is distinct from v_date
    or coalesce(p_payload->>'source_way_id','') ~* '^D[0-9]{4}-'
    or nullif(btrim(p_payload->>'recipient_name'),'') is null
    or nullif(btrim(p_payload->>'recipient_phone'),'') is null
    or nullif(btrim(p_payload->>'delivery_address'),'') is null
    or nullif(btrim(p_payload->>'township'),'') is null
   then raise exception 'Reserved slot or merchant cannot be changed; complete all required fields';end if;
   if not exists(select 1 from public.be_delivery_way_id_registry r where r.pickup_id=p_id and r.parcel_sequence=seq and r.delivery_way_id=q.reserved_way_id)
   or exists(select 1 from public.be_data_entry_parcel_details d where d.pickup_id=p_id and d.parcel_sequence=seq)
   or exists(select 1 from public.be_waybill_ledger w where w.pickup_id=p_id and w.parcel_sequence=seq)
   or exists(select 1 from public.be_warehouse_receipts_v36 w where w.pickup_id=p_id and w.parcel_sequence=seq)
   or exists(select 1 from public.be_delivery_way_id_aliases_v33 a where a.pickup_id=p_id and a.parcel_sequence=seq)
   or exists(select 1 from private.be_removed_data_entry_registrations a where a.pickup_id=p_id and a.parcel_sequence=seq)
   or exists(select 1 from public.parcels p where p.way_id=q.reserved_way_id or p.tracking_code=q.reserved_way_id)
   or exists(select 1 from public.shipments s where s.way_id=q.reserved_way_id or s.tracking_no=q.reserved_way_id)
   then raise exception 'Reserved Way has operational history; use the official correction process';end if;
   if not private.be_wayid_grouping_valid_tier_v1(p_payload) then
    raise exception 'Invalid merchant tier for pickup % parcel %. Select STANDARD, ROYAL or COMMITMENT (not an amount).',p_id,seq using errcode='22023';
   end if;
   update private.be_wayid_grouping_queue_v1 set payload=p_payload,revision=revision+1
    where id=q.id returning * into q;
   result:=jsonb_build_object('ok',true,'id',q.id,'revision',q.revision,'status',q.status,
    'pickup_id',p_id,'parcel_sequence',seq,'merchant_code',q.merchant_code);
 else
   result:=public.be_wayid_grouping_stage_v1(p_payload,p_expected_revision);
 end if;
 -- Never persist a freshly signed proof URL, server state, or client identity in
 -- the editor snapshot. The official proof row and grouping metadata own these.
 update private.be_wayid_grouping_queue_v1 set editor_snapshot=p_editor_snapshot
  -array['proof_url','proof_ref','delivery_way_id','pickup_id','parcel_sequence','grouping','groupingManaged','registrationExists','registrationVersion','waybillPublished','saved']
  where id=(result->>'id')::uuid and staged_by=auth.uid() and status in ('STAGED','RESERVED');
 if not found then raise exception 'Editor save was not confirmed';end if;
 return result;
end $function$;
CREATE OR REPLACE FUNCTION public.be_wayid_grouping_reserve_v1(p_date date, p_arrange boolean, p_expected_token text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_day text:='D'||to_char(p_date,'MMDD'); v_base integer; v_count integer; v_pickup text; v_row record; v_way text; v_result jsonb:='[]'::jsonb; v_preview jsonb; v_bad record;
begin
 if auth.uid() is null or p_date is null or p_arrange is null then raise exception 'Authenticated YES/NO choice and date required';end if;
 perform public.be_data_entry_require_access_v57('update',false);
 perform pg_advisory_xact_lock(hashtextextended('WAY-GROUP-STAGING:'||p_date::text,0));
 v_preview:=public.be_wayid_grouping_preview_v1(p_date);
 if v_preview->>'token' is distinct from p_expected_token then raise exception 'Registrations changed. Refresh and reconfirm.' using errcode='40001';end if;
 v_count:=(v_preview->>'eligible_count')::integer;
 if v_count=0 then return jsonb_build_object('ok',true,'reserved',v_result,'count',0);end if;
 if v_count>2000 then raise exception 'Too many eligible registrations for one safe reservation';end if;
 -- Maintain the established order: pickup lock(s) first, then global day allocator lock.
 for v_pickup in select distinct pickup_id from private.be_wayid_grouping_scope_v1(p_date,'STAGED') order by pickup_id loop
  perform private.be_wayid_grouping_access_v1(v_pickup,'update');
  perform pg_advisory_xact_lock(hashtextextended('WAYBILL:'||v_pickup,0));
 end loop;
 -- Recheck earlier drafts under the same date/pickup locks before allocating any ID.
 select q.pickup_id,q.parcel_sequence into v_bad
 from private.be_wayid_grouping_scope_v1(p_date,'STAGED') q
 where not private.be_wayid_grouping_valid_tier_v1(q.payload)
 order by q.stage_order limit 1;
 if found then
  raise exception 'Invalid merchant tier for pickup % parcel %. Correct the staged row before reserving Way IDs. Select STANDARD, ROYAL or COMMITMENT.',v_bad.pickup_id,v_bad.parcel_sequence using errcode='22023';
 end if;
 perform pg_advisory_xact_lock(hashtextextended('BE_DELIVERY_DAILY:'||v_day,0));
 if exists(select 1 from private.be_wayid_grouping_scope_v1(p_date,'STAGED') q where not private.be_wayid_grouping_unused_v1(q.pickup_id,q.parcel_sequence)) then raise exception 'A candidate acquired an existing Way or operational reference. Nothing was changed.';end if;
 v_base:=private.be_wayid_grouping_highwater_v1(v_day);
 if v_base+v_count>9999 then raise exception 'Daily Way ID capacity exceeded';end if;
 for v_row in
  select x.*,row_number() over(order by
      case when p_arrange then first_merchant_order else stage_order end,stage_order) as ordinal
  from (select q.*,min(stage_order) over(partition by merchant_code) first_merchant_order from private.be_wayid_grouping_scope_v1(p_date,'STAGED') q) x
  order by ordinal
 loop
  v_way:=v_day||'-'||v_row.merchant_code||'-'||lpad((v_base+v_row.ordinal)::text,4,'0');
  insert into public.be_delivery_way_id_registry(delivery_way_id,pickup_id,parcel_sequence) values(v_way,v_row.pickup_id,v_row.parcel_sequence);
  update private.be_wayid_grouping_queue_v1 set status='RESERVED',reserved_way_id=v_way,reserved_by=auth.uid(),reserved_at=now(),grouping_choice=case when p_arrange then 'YES' else 'NO' end
    where id=v_row.id and status='STAGED';
  if not found then raise exception 'Candidate changed; retry';end if;
  v_result:=v_result||jsonb_build_array(jsonb_build_object('id',v_row.id,'way_id',v_way,'merchant_code',v_row.merchant_code));
 end loop;
 if jsonb_array_length(v_result)<>v_count then raise exception 'Candidate count changed';end if;
 return jsonb_build_object('ok',true,'reserved',v_result,'count',v_count,'choice',case when p_arrange then 'YES' else 'NO' end);
end $function$;
DO $verify$
BEGIN
 IF not private.be_wayid_grouping_valid_tier_v1('{"customer_tier":"STANDARD"}'::jsonb)
 OR not private.be_wayid_grouping_valid_tier_v1('{"customer_tier":"ROYAL"}'::jsonb)
 OR not private.be_wayid_grouping_valid_tier_v1('{"customer_tier":"COMMITMENT"}'::jsonb)
 OR not private.be_wayid_grouping_valid_tier_v1('{"customer_tier":" standard "}'::jsonb)
 OR private.be_wayid_grouping_valid_tier_v1('{"customer_tier":"15,000"}'::jsonb)
 OR private.be_wayid_grouping_valid_tier_v1('{"customer_tier":15000}'::jsonb)
 OR private.be_wayid_grouping_valid_tier_v1('{"customer_tier":""}'::jsonb)
 OR private.be_wayid_grouping_valid_tier_v1('{"customer_tier":null}'::jsonb)
 OR private.be_wayid_grouping_valid_tier_v1('{}'::jsonb)
 OR private.be_wayid_grouping_valid_tier_v1(NULL)
 THEN RAISE EXCEPTION 'Way grouping tier validation regression'; END IF;
END $verify$;
