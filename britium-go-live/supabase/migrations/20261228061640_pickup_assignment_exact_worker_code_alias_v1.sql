-- Accept the exact registered worker_code alias in both pickup assignment resolvers.
-- Preserve canonical workforce-code precedence, active/role guards and existing privileges.
CREATE OR REPLACE FUNCTION public.be__resolve_assignment_worker(p_role text, p_auth_id text DEFAULT NULL::text, p_code text DEFAULT NULL::text, p_email text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_role text := upper(btrim(coalesce(p_role, '')));
  v_auth text := lower(btrim(coalesce(p_auth_id, '')));
  v_code text := lower(btrim(coalesce(p_code, '')));
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_worker jsonb;
begin
  if v_role not in ('RIDER', 'DRIVER', 'HELPER') then
    raise exception 'Unsupported workforce role: %', p_role;
  end if;

  select x.j
  into v_worker
  from public.be_mobile_workforce_accounts w
  cross join lateral (select to_jsonb(w) as j) x
  where
    lower(coalesce(x.j ->> 'status', x.j ->> 'record_status', 'active')) not in
      ('inactive', 'suspended', 'blacklisted', 'disabled')
    and lower(coalesce(x.j ->> 'is_active', 'true')) <> 'false'
    and (
      case v_role
        when 'RIDER' then
          upper(coalesce(x.j ->> 'role', x.j ->> 'workforce_type', x.j ->> 'employee_type', '')) in
            ('RIDER', 'FIELD_RIDER', 'PICKUP_RIDER', 'DELIVERY_RIDER')
          or upper(coalesce(x.j ->> 'workforce_code', x.j ->> 'worker_code', x.j ->> 'rider_code', '')) like 'RID%'
        when 'DRIVER' then
          upper(coalesce(x.j ->> 'role', x.j ->> 'workforce_type', x.j ->> 'employee_type', '')) in
            ('DRIVER', 'FLEET_DRIVER')
          or upper(coalesce(x.j ->> 'workforce_code', x.j ->> 'worker_code', x.j ->> 'driver_code', '')) like 'DRV%'
        when 'HELPER' then
          upper(coalesce(x.j ->> 'role', x.j ->> 'workforce_type', x.j ->> 'employee_type', '')) in
            ('HELPER', 'FLEET_HELPER', 'DRIVER_HELPER')
          or upper(coalesce(x.j ->> 'workforce_code', x.j ->> 'worker_code', x.j ->> 'helper_code', '')) like 'HLP%'
      end
    )
    and (
      (v_auth <> '' and lower(coalesce(x.j ->> 'auth_user_id', '')) = v_auth)
      or
      (v_code <> '' and lower(coalesce(
        x.j ->> 'workforce_code',
        x.j ->> 'worker_code',
        x.j ->> 'rider_code',
        x.j ->> 'driver_code',
        x.j ->> 'helper_code',
        x.j ->> 'employee_code',
        x.j ->> 'code',
        ''
      )) = v_code)
      or
      -- Roster/master code can differ from the canonical workforce code.
      (v_code <> '' and lower(btrim(coalesce(x.j ->> 'worker_code', ''))) = v_code)
      or
      (v_email <> '' and lower(coalesce(
        x.j ->> 'email',
        x.j ->> 'user_email',
        x.j ->> 'login_email',
        x.j ->> 'auth_email',
        ''
      )) = v_email)
    )
  order by
    case when v_auth <> '' and lower(coalesce(x.j ->> 'auth_user_id', '')) = v_auth then 0 else 1 end,
    case when v_code <> '' and lower(coalesce(x.j ->> 'workforce_code', x.j ->> 'worker_code', '')) = v_code then 0 else 1 end,
    coalesce(x.j ->> 'updated_at', x.j ->> 'created_at', '') desc
  limit 1;

  return v_worker;
end;
$function$;

CREATE OR REPLACE FUNCTION public.be_resolve_workforce_identifier(p_identifier text, p_role text)
 RETURNS TABLE(resolved_email text, resolved_code text, resolved_name text, resolved_role text)
 LANGUAGE sql
 STABLE
AS $function$
  select
    nullif(email, '') as resolved_email,
    nullif(workforce_code, '') as resolved_code,
    coalesce(nullif(full_name, ''), nullif(name, ''), nullif(email, ''), nullif(workforce_code, '')) as resolved_name,
    upper(coalesce(role, p_role)) as resolved_role
  from public.be_mobile_workforce_accounts
  where p_identifier is not null
    and coalesce(is_active, true) = true
    and upper(coalesce(role, p_role)) = upper(p_role)
    and (
      lower(coalesce(email, '')) = lower(p_identifier)
      or lower(coalesce(workforce_code, '')) = lower(p_identifier)
      or lower(btrim(coalesce(worker_code, ''))) = lower(btrim(p_identifier))
      or lower(coalesce(full_name, '')) = lower(p_identifier)
      or lower(coalesce(name, '')) = lower(p_identifier)
    )
  order by
    case when lower(coalesce(email, '')) = lower(p_identifier) then 0 else 1 end,
    case when lower(coalesce(workforce_code, '')) = lower(p_identifier) then 0 else 1 end
  limit 1;
$function$;
