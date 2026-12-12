-- Public signups must never derive a profile role from user-editable metadata.
create or replace function public.handle_new_user()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.profiles (id, email, full_name, role)
  values (new.id, new.email,
    coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1)),
    coalesce(nullif(new.raw_app_meta_data->>'role', ''), 'guest'))
  on conflict (id) do nothing;
  return new;
end;
$$;

create or replace view private.be_pending_merchant_signups
with (security_invoker = true) as
select u.id as auth_user_id, lower(u.email) as email,
  btrim(u.raw_user_meta_data #>> '{britium_merchant_application,business_name}') as business_name,
  u.email_confirmed_at as verified_at
from auth.users u
where u.email ~* '^[a-z0-9._+%-]+@gmail[.]com$'
  and u.confirmation_sent_at is not null
  and u.email_confirmed_at >= u.confirmation_sent_at
  and u.deleted_at is null
  and (u.banned_until is null or u.banned_until < now())
  and char_length(btrim(u.raw_user_meta_data #>> '{britium_merchant_application,business_name}')) between 2 and 120
  and not exists (
    select 1 from public.be_user_account_registry a where a.auth_user_id = u.id
  )
  and not exists (
    select 1 from public.be_merchant_accounts m where m.auth_user_id = u.id
  );
revoke all on private.be_pending_merchant_signups from public, anon, authenticated;

create or replace function private.be_merchant_signup_review_impl(p_user_id uuid, p_merchant_code text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_role text := public.be_current_role();
  v_request record;
  v_link jsonb;
begin
  if auth.uid() is null or coalesce(v_role, '') not in ('superadmin','super_admin','admin','app_owner','sys') then
    raise exception 'Administrator access is required.' using errcode = '42501';
  end if;

  if p_user_id is null then
    return coalesce((select jsonb_agg(to_jsonb(r) order by r.verified_at desc)
      from private.be_pending_merchant_signups r), '[]'::jsonb);
  end if;

  perform 1 from auth.users where id = p_user_id for update;
  select * into v_request from private.be_pending_merchant_signups where auth_user_id = p_user_id;
  if not found then
    raise exception 'This request is no longer pending or its Gmail address has not been verified.' using errcode = '22023';
  end if;

  insert into public.be_user_account_registry (
    user_id, auth_user_id, full_name, display_name,
    email, account_email, login_email, user_email,
    role, role_code, app_role, user_role, branch_code, branch,
    status, active, is_active,
    must_change_password, force_password_change, password_change_required, metadata
  ) values (
    p_user_id, p_user_id, v_request.business_name, v_request.business_name,
    v_request.email, v_request.email, v_request.email, v_request.email,
    'merchant', 'merchant', 'merchant', 'merchant', null, null,
    'active', true, true, false, false, false, jsonb_build_object('approved_merchant_signup', true)
  );

  v_link := private.be_merchant_account_link_impl(p_user_id, p_merchant_code);
  update public.profiles set role = 'merchant', full_name = v_request.business_name
    where id = p_user_id;

  insert into public.be_audit_events (actor_id, actor_email, actor_role, action, resource_type, resource_id, details)
  values (auth.uid(), auth.jwt()->>'email', v_role, 'MERCHANT_SIGNUP_APPROVED', 'LOGIN_ACCOUNT', p_user_id, v_link);
  return v_link;
end;
$$;

revoke all on function private.be_merchant_signup_review_impl(uuid, text) from public, anon;
grant execute on function private.be_merchant_signup_review_impl(uuid, text) to authenticated;

create or replace function public.be_merchant_signup_review(p_user_id uuid default null, p_merchant_code text default null)
returns jsonb language sql security invoker set search_path = ''
as $$
  select private.be_merchant_signup_review_impl(p_user_id, p_merchant_code);
$$;
revoke all on function public.be_merchant_signup_review(uuid, text) from public, anon;
grant execute on function public.be_merchant_signup_review(uuid, text) to authenticated;

-- An approved Google mailbox is the authorized login address for this signup.
create or replace function private.be_protect_approved_merchant_email()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if lower(new.email) is distinct from lower(old.email) and new.deleted_at is null and exists (
    select 1 from public.be_user_account_registry
    where auth_user_id = old.id and metadata @> '{"approved_merchant_signup":true}'::jsonb
  ) then
    raise exception 'Contact Britium to change an approved merchant email.' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function private.be_protect_approved_merchant_email() from public, anon, authenticated;
create trigger be_protect_approved_merchant_email
before update of email on auth.users
for each row execute function private.be_protect_approved_merchant_email();
