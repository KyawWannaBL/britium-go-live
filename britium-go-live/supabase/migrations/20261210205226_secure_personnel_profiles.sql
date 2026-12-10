create schema if not exists britium_personnel;
revoke all on schema britium_personnel from public, anon, authenticated;

create table britium_personnel.profiles (
  employee_code text primary key,
  full_name text not null,
  position text,
  department text,
  personnel jsonb not null default '{}'::jsonb,
  portrait text,
  auth_user_id uuid unique references auth.users(id) on delete set null,
  check (employee_code = upper(btrim(employee_code))),
  check (portrait is null or (portrait like 'data:image/webp;base64,%' and length(portrait) <= 120000))
);
alter table britium_personnel.profiles enable row level security;
revoke all on table britium_personnel.profiles from public, anon, authenticated;

create function britium_personnel.can_read_hr()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.be_user_account_registry r
    where r.auth_user_id = auth.uid()
      and coalesce(r.active, true) and coalesce(r.is_active, true)
      and lower(coalesce(r.status, 'active')) in ('active', 'enabled')
      and replace(lower(coalesce(nullif(r.role_code,''), nullif(r.app_role,''), nullif(r.user_role,''), r.role)), '-', '_')
        in ('superadmin', 'super_admin', 'hr_admin')
  )
$$;
revoke all on function britium_personnel.can_read_hr() from public, anon, authenticated;

create function public.be_personnel_directory_v1()
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not britium_personnel.can_read_hr() then
    raise exception 'PERSONNEL_DIRECTORY_NOT_AUTHORIZED' using errcode = '42501';
  end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'employee_code', p.employee_code, 'full_name', p.full_name,
      'position', p.position, 'department', p.department,
      'portrait', p.portrait
    ) order by p.full_name, p.employee_code), '[]'::jsonb)
    from britium_personnel.profiles p
  );
end;
$$;
revoke all on function public.be_personnel_directory_v1() from public, anon, authenticated;
grant execute on function public.be_personnel_directory_v1() to authenticated;

create function public.be_personnel_record_v1(p_employee_code text)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not britium_personnel.can_read_hr() then
    raise exception 'PERSONNEL_RECORD_NOT_AUTHORIZED' using errcode = '42501';
  end if;
  return (
    select jsonb_build_object('employee_code', p.employee_code, 'personnel', p.personnel)
    from britium_personnel.profiles p
    where p.employee_code = upper(btrim(p_employee_code))
  );
end;
$$;
revoke all on function public.be_personnel_record_v1(text) from public, anon, authenticated;
grant execute on function public.be_personnel_record_v1(text) to authenticated;

create function public.be_my_personnel_portrait_v1()
returns jsonb
language sql stable security definer
set search_path = ''
as $$
  select jsonb_build_object('portrait', p.portrait, 'employee_code', p.employee_code)
  from britium_personnel.profiles p
  where p.auth_user_id = auth.uid()
    and exists (
      select 1
      from public.be_user_account_registry r
      where r.auth_user_id = auth.uid()
        and coalesce(r.active, true) and coalesce(r.is_active, true)
        and lower(coalesce(r.status, 'active')) not in ('inactive','suspended','deleted','terminated','disabled')
        and lower(coalesce(r.role_code, r.role, '')) not in ('','merchant','customer','guest')
    )
$$;
revoke all on function public.be_my_personnel_portrait_v1() from public, anon, authenticated;
grant execute on function public.be_my_personnel_portrait_v1() to authenticated;
