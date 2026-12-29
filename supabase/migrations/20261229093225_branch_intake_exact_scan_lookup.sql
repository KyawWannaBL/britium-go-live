-- Read-only, exact-reference lookup for branch shuttle scans. Never creates intake, dispatch or receipt records.
create or replace function public.be_branch_intake_scan_lookup_v1(p_branch text,p_reference text,p_event text)
returns jsonb language plpgsql stable security definer set search_path=''
as $function$
declare
 v_branch text;
 v_event text:=upper(btrim(coalesce(p_event,'')));
 v_ref text:=upper(btrim(coalesce(p_reference,'')));
 v_count integer;
 v_id uuid;
 v_item record;
 v_manifest record;
 v_expected text;
begin
 if auth.uid() is null or coalesce(auth.jwt()->>'is_anonymous','false')='true' then raise insufficient_privilege; end if;
 if v_event not in ('LOAD','HQ_RECEIVE') then raise exception 'INVALID_SCAN_STAGE'; end if;
 v_branch:=public.be_branch_intake_actor_v1(p_branch,v_event='HQ_RECEIVE');
 if length(v_ref) not between 3 and 220 then return jsonb_build_object('ok',false,'error','INVALID_INTAKE_IDENTIFIER'); end if;
 v_expected:=case when v_event='LOAD' then 'MANIFESTED' else 'LOADED' end;
 select count(*) into v_count
 from public.be_branch_intake_parcels_v1 i join public.be_branch_intake_manifests_v1 m on m.id=i.manifest_id and m.branch_code=i.branch_code
 where i.branch_code=v_branch and upper(btrim(i.parcel_reference))=v_ref and i.status=v_expected
 and ((v_event='LOAD' and m.status='PREPARED') or (v_event='HQ_RECEIVE' and m.status in ('IN_TRANSIT','PARTIALLY_RECEIVED') and i.loaded_at is not null and m.dispatched_at is not null));
 if v_count>1 then return jsonb_build_object('ok',false,'error','AMBIGUOUS_MANIFEST_REFERENCE'); end if;
 if v_count=0 then
   select i.status,i.manifest_id into v_item from public.be_branch_intake_parcels_v1 i where i.branch_code=v_branch and upper(btrim(i.parcel_reference))=v_ref order by case when i.status in ('RECEIVED','MANIFESTED','LOADED','EXCEPTION') then 0 else 1 end,i.received_at desc,i.id limit 1;
   if not found then return jsonb_build_object('ok',false,'error','BRANCH_INTAKE_NOT_FOUND'); end if;
   return jsonb_build_object('ok',false,'error',case when v_item.status='RECEIVED' then 'MANIFEST_NOT_PREPARED' when v_item.status='MANIFESTED' and v_event='HQ_RECEIVE' then 'PARCEL_NOT_LOADED' when v_item.status='LOADED' and v_event='HQ_RECEIVE' then 'MANIFEST_NOT_DISPATCHED' when v_item.status in ('HQ_RECEIVED','HQ_REGISTERED') then 'ALREADY_RECEIVED_AT_HQ' when v_item.status='LOADED' and v_event='LOAD' then 'ALREADY_LOADED' else 'INTAKE_NOT_READY_FOR_SCAN' end,'intake_status',v_item.status);
 end if;
 select i.id,i.branch_code,i.intake_type,i.parcel_reference,i.status,i.manifest_id,i.permanent_way_id,i.received_at
 into v_item from public.be_branch_intake_parcels_v1 i join public.be_branch_intake_manifests_v1 m on m.id=i.manifest_id and m.branch_code=i.branch_code
 where i.branch_code=v_branch and upper(btrim(i.parcel_reference))=v_ref and i.status=v_expected
 and ((v_event='LOAD' and m.status='PREPARED') or (v_event='HQ_RECEIVE' and m.status in ('IN_TRANSIT','PARTIALLY_RECEIVED') and i.loaded_at is not null and m.dispatched_at is not null));
 select m.id,m.branch_code,m.bag_code,m.seal_code,m.vehicle_ref,m.status,m.created_at into v_manifest from public.be_branch_intake_manifests_v1 m where m.id=v_item.manifest_id and m.branch_code=v_branch;
 return jsonb_build_object('ok',true,'branch_code',v_branch,'event',v_event,'manifest',to_jsonb(v_manifest),'intake',to_jsonb(v_item),'ready',true,
  'counts',(select jsonb_build_object('total',count(*),'loaded',count(*) filter (where i.status in ('LOADED','HQ_RECEIVED','HQ_REGISTERED')),'received',count(*) filter (where i.status in ('HQ_RECEIVED','HQ_REGISTERED'))) from public.be_branch_intake_parcels_v1 i where i.manifest_id=v_manifest.id and i.branch_code=v_branch));
end;
$function$;
revoke all on function public.be_branch_intake_scan_lookup_v1(text,text,text) from public,anon;
grant execute on function public.be_branch_intake_scan_lookup_v1(text,text,text) to authenticated,service_role;