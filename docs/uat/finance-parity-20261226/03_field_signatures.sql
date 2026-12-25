-- UAT field accounts can read only records prepared for their exact assigned code.
create function private.be_uat_field_settlement_rows_v1(p_work_date date) returns jsonb
language plpgsql stable security definer set search_path='' as $fn$
declare d date:=coalesce(p_work_date,(now() at time zone 'Asia/Yangon')::date); r text:=public.be_current_role(); i jsonb; code text;
begin
 if r not in ('rider','driver','helper') or not private.be_uat_cashier_access_v1(false,true) then raise insufficient_privilege; end if;
 i:=public.be_current_field_team_identity();
 code:=nullif(upper(btrim(i->>'worker_code')),'');
 if code is null or i->>'role'<>r then raise insufficient_privilege; end if;
 return jsonb_build_object('ok',true,'work_date',d,'actor_role',r,'build','UAT_FIELD_FINANCE_SETTLEMENT_V1','rows',coalesce(
 (select jsonb_agg(to_jsonb(t)||jsonb_build_object('signature_status',jsonb_build_object('finance',coalesce(t.party_signatures ? 'finance',false),'rider',case when nullif(t.rider_code,'') is null then true else t.party_signatures ? 'rider' end,'driver',case when nullif(t.driver_code,'') is null then true else t.party_signatures ? 'driver' end,'helper',case when nullif(t.helper_code,'') is null then true else t.party_signatures ? 'helper' end)) order by t.wayplan_id)
 from public.be_field_finance_settlements_v1 t where t.work_date=d and (case r when 'rider' then upper(t.rider_code) when 'driver' then upper(t.driver_code) else upper(t.helper_code) end)=code),'[]'::jsonb));
end $fn$;
revoke all on function private.be_uat_field_settlement_rows_v1(date) from public,anon,authenticated;

CREATE OR REPLACE FUNCTION public.be_finance_field_settlement_center_v1(p_work_date date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$ declare pr jsonb:=public.be_login_access_profile();lvl int:=0;begin
 if coalesce(pr->>'role','') in ('rider','driver','helper') then
   return private.be_uat_field_settlement_rows_v1(p_work_date);
 end if;
 if auth.uid() is null or pr->>'authorized' is distinct from 'true' or pr->>'must_change_password' is distinct from 'false' or coalesce(pr->>'role','') not in ('super-admin','finance') or (pr->>'role'<>'super-admin' and (pr->>'branch_code' is distinct from 'YGN' or not exists(select 1 from private.uat_ho_seats_v1 z where z.uid=auth.uid() and z.role_code=pr->>'role'))) then raise insufficient_privilege;end if;select coalesce(max(z.lvl),0) into lvl from private.uat_ho_seats_v1 z where z.uid=auth.uid();
 if pr->>'role' <> 'super-admin' and not exists (select 1 from private.uat_department_assignments_v1 d where d.uid=auth.uid() and d.home='YGN' and d.territory=d.home and d.role_code=pr->>'role' and not d.pending and d.department='finance') then raise insufficient_privilege;end if;return private.be_finance_field_settlement_center_v1($1);end $function$;
CREATE OR REPLACE FUNCTION public.be_finance_field_settlement_sign_v1(p_work_date date, p_wayplan_id text, p_signed_name text, p_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
declare
  v_role text := public.be_current_role();
  v_code text;
  v_field_identity jsonb;
  v_key text;
  v_row public.be_field_finance_settlements_v1%rowtype;
begin
  if auth.uid() is null then return jsonb_build_object('ok',false,'code','AUTH_REQUIRED'); end if;
  if v_role in ('rider', 'driver', 'helper', 'admin') then
    begin
      v_field_identity := public.be_current_field_team_identity();
    exception when insufficient_privilege or invalid_parameter_value then
      if v_role <> 'admin' then raise; end if;
    end;
    -- Some assigned helpers have a separate Enterprise admin role.
    if v_role = 'admin' and v_field_identity->>'role' = 'helper' then
      v_role := 'helper';
    end if;
  end if;
  if v_role not in ('finance','accountant','superadmin','super_admin','rider','driver','helper') then
    return jsonb_build_object('ok',false,'code','SIGNER_NOT_ASSIGNED_TO_SETTLEMENT');
  end if;
  v_code := upper(coalesce(v_field_identity->>'worker_code', ''));
  if nullif(btrim(coalesce(p_signed_name,'')),'') is null then
    return jsonb_build_object('ok',false,'code','SIGNED_NAME_REQUIRED');
  end if;

  -- The UAT center is refreshed by the authorized Finance screen, not by a signature.
  -- Each signer may change only their existing settlement record.
  if v_role in ('finance','accountant','superadmin','super_admin') then
    if not private.be_uat_cashier_access_v1(true,false) then return jsonb_build_object('ok',false,'code','FINANCE_ENTRY_REQUIRED'); end if;
  elsif not private.be_uat_cashier_access_v1(false,true) or v_code='' then
    return jsonb_build_object('ok',false,'code','SIGNER_NOT_ASSIGNED_TO_SETTLEMENT');
  end if;

  select * into v_row
  from public.be_field_finance_settlements_v1
  where work_date=p_work_date and wayplan_id=p_wayplan_id
  for update;

  if not found then return jsonb_build_object('ok',false,'code','SETTLEMENT_NOT_FOUND'); end if;

  if v_role in ('finance','accountant','superadmin','super_admin') then
    v_key := 'finance';
  elsif v_role='rider' and v_code=upper(coalesce(v_row.rider_code,'')) then
    v_key := 'rider';
  elsif v_role='driver' and v_code=upper(coalesce(v_row.driver_code,'')) then
    v_key := 'driver';
  elsif v_role='helper' and v_code=upper(coalesce(v_row.helper_code,'')) then
    v_key := 'helper';
  else
    return jsonb_build_object('ok',false,'code','SIGNER_NOT_ASSIGNED_TO_SETTLEMENT');
  end if;

  if v_row.status='CLEARED' then return jsonb_build_object('ok',true,'status','CLEARED','already_applied',true); end if;

  update public.be_field_finance_settlements_v1
  set party_signatures = coalesce(party_signatures,'{}'::jsonb) ||
      jsonb_build_object(v_key,jsonb_build_object(
        'signed_name',btrim(p_signed_name),
        'auth_user_id',auth.uid(),
        'role',v_role,
        'worker_code',nullif(v_code,''),
        'email',lower(coalesce(auth.jwt()->>'email','')),
        'signed_at',now(),
        'note',nullif(btrim(coalesce(p_note,'')),'')
      )),
      updated_at=now()
  where id=v_row.id;

  return jsonb_build_object('ok',true,'status','SIGNED','signer',v_key,'wayplan_id',p_wayplan_id);
end
$function$;
revoke all on function public.be_finance_field_settlement_sign_v1(date,text,text,text) from public,anon,authenticated;
grant execute on function public.be_finance_field_settlement_sign_v1(date,text,text,text) to authenticated;
