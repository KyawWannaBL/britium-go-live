CREATE OR REPLACE FUNCTION public.be_wayplan_assignment_options_v44()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
declare
  v_base jsonb;
  v_drivers jsonb:='[]'::jsonb;
  v_riders jsonb:='[]'::jsonb;
  v_helpers jsonb:='[]'::jsonb;
begin
  if auth.uid() is null then raise exception using errcode='42501',message='Authentication is required.'; end if;
  v_base:=public.be_wayplan_assignment_options_v44_legacy_20260826();

  with live as (with masters as (
 select 'RIDER'::text role_code,upper(trim(rider_code)) workforce_code,coalesce(nullif(rider_name,''),name,rider_code) display_name,coalesce(phone_primary,phone) phone,branch_code,employment_type,status from public.be_master_riders
 union all select 'DRIVER',upper(trim(driver_code)),coalesce(nullif(driver_name,''),name,driver_code),coalesce(phone_primary,phone),branch_code,null,status from public.be_master_drivers
 union all select 'HELPER',upper(trim(helper_code)),coalesce(nullif(helper_name,''),name,helper_code),coalesce(phone_primary,phone),branch_code,employment_type,status from public.be_master_helpers
), mobile as (
 select upper(coalesce(nullif(role,''),role_type)) role_code, upper(coalesce(nullif(worker_code,''),nullif(workforce_code,''),nullif(account_code,''),case upper(coalesce(nullif(role,''),role_type)) when 'RIDER' then rider_code when 'DRIVER' then driver_code when 'HELPER' then helper_code end,worker_id)) workforce_code,
 auth_user_id,(coalesce(active,true) and coalesce(is_active,true) and upper(coalesce(status,''))='ACTIVE') enabled from public.be_mobile_workforce_accounts
), registry as (
 select upper(replace(coalesce(nullif(role_code,''),nullif(app_role,''),nullif(user_role,''),role),'-','_')) role_code,upper(trim(worker_code)) workforce_code,coalesce(auth_user_id,user_id) auth_user_id,
 (coalesce(active,true) and coalesce(is_active,true) and upper(status)='ACTIVE') enabled from public.be_user_account_registry
), links as (
 select m.role_code,m.workforce_code,m.auth_user_id, m.enabled and coalesce(r.enabled,false) and u.id is not null and (u.banned_until is null or u.banned_until<=now()) usable,true mobile
 from mobile m left join registry r on r.auth_user_id=m.auth_user_id left join auth.users u on u.id=m.auth_user_id where m.auth_user_id is not null
 union all
 select r.role_code,r.workforce_code,r.auth_user_id,r.enabled and u.id is not null and (u.banned_until is null or u.banned_until<=now()) and not exists(select 1 from mobile mm where mm.role_code=r.role_code and mm.workforce_code=r.workforce_code and mm.auth_user_id=r.auth_user_id and not mm.enabled),false
 from registry r left join auth.users u on u.id=r.auth_user_id where nullif(r.workforce_code,'') is not null
), states as (select role_code,workforce_code,count(*) linked,bool_or(usable) usable,bool_or(usable and mobile) mobile_ready from links group by 1,2)
select m.role_code,m.workforce_code,m.display_name,m.phone,upper(coalesce(nullif(m.branch_code,''),a.branch_code,'YGN')) branch_code,coalesce(m.employment_type,a.employment_type) employment_type,true active,coalesce(s.mobile_ready,false) mobile_auth_ready
from masters m left join public.be_wayplan_roster_allowlist_v68 a on a.role_code=m.role_code and upper(a.workforce_code)=m.workforce_code
left join states s on s.role_code=m.role_code and s.workforce_code=m.workforce_code
where upper(coalesce(m.status,''))='ACTIVE' and nullif(m.workforce_code,'') is not null and coalesce(a.active,true)
and (s.linked is null or coalesce(s.usable,false))
and not exists(select 1 from public.be_master_data_rows g where g.dataset_key=lower(m.role_code)||'_master' and upper(g.record_key)=m.workforce_code and (g.deleted_at is not null or upper(coalesce(g.status,'ACTIVE')) in ('DELETED','INACTIVE','SUSPENDED','RETIRED') or upper(coalesce(g.payload->>'status','ACTIVE')) in ('DELETED','INACTIVE','SUSPENDED','RETIRED')))), scoped as (
    select a.role_code,a.display_name,jsonb_build_object('record_key',a.workforce_code,'id',a.workforce_code,'name',a.display_name,'phone',coalesce(a.phone,''),'zone','','branch_code',a.branch_code,'status','active','master_role',a.role_code,'label',(case a.role_code when 'DRIVER' then '🚚 ' when 'RIDER' then '🚴 ' else '📦 ' end)||a.display_name,'mobile_auth_ready',a.mobile_auth_ready)
     || case when a.role_code='HELPER' then jsonb_build_object('acting_as_helper',false,'manageable_as_helper',true) else '{}'::jsonb end item
    from live a where public.be_branch_scope_v1(null) is null or upper(a.branch_code)=public.be_branch_scope_v1(null)
  )
  select coalesce(jsonb_agg(item order by display_name) filter(where role_code='DRIVER'),'[]'::jsonb),
    coalesce(jsonb_agg(item order by display_name) filter(where role_code='RIDER'),'[]'::jsonb),
    coalesce(jsonb_agg(item order by display_name) filter(where role_code='HELPER'),'[]'::jsonb)
  into v_drivers,v_riders,v_helpers from scoped;

  return coalesce(v_base,'{}'::jsonb)||jsonb_build_object(
    'ok',true,'build','WAYPLAN_ASSIGNMENT_ROSTER_LIVE_V2',
    'drivers',v_drivers,'riders',v_riders,'helpers',v_helpers,'helper_master',v_helpers,
    'helper_optional',true,'roster_source','LIVE_WORKFORCE_MASTER_AND_ACCOUNT_STATUS',
    'counts',jsonb_build_object(
      'active_drivers',jsonb_array_length(v_drivers),
      'active_riders',jsonb_array_length(v_riders),
      'active_helpers',jsonb_array_length(v_helpers)
    )
  );
end;
$function$
;

