alter table private.be_merchant_email_approvals
  add column activation_method text not null default 'EMAIL_VERIFICATION'
  check (activation_method in ('EMAIL_VERIFICATION','GOOGLE','TEMPORARY_PASSWORD'));

do $patch$
declare
  original text := pg_get_functiondef('public.be_manage_merchant_logins(text,jsonb)'::regprocedure);
  updated text := original;
begin
  updated := replace(updated,'x.email,x.state','x.email,x.state,x.activation_method');
  updated := replace(updated,'select coalesce(a.email,l.email) email,','select coalesce(a.email,l.email) email, coalesce(a.activation_method,''EMAIL_VERIFICATION'') activation_method,');
  updated := replace(updated,'when v.auth_user_id is not null then ''VERIFIED''','when a.activation_method=''EMAIL_VERIFICATION'' and v.auth_user_id is not null then ''VERIFIED''');
  updated := replace(updated,'insert into private.be_merchant_email_approvals values(v_email,v_code,true);',$authorize$
    insert into private.be_merchant_email_approvals(email,merchant_code,enabled,activation_method)
    values(v_email,v_code,true,coalesce(p_payload->>'activation_method','EMAIL_VERIFICATION'));
$authorize$);
  updated := replace(updated,'insert into private.be_merchant_email_approvals values(v_email,v_code,false)','insert into private.be_merchant_email_approvals(email,merchant_code,enabled) values(v_email,v_code,false)');
  updated := replace(updated,'    select auth_user_id into v_user from private.be_pending_merchant_signups where email=v_email;',$legacy$
    if v_before->>'activation_method' is distinct from 'EMAIL_VERIFICATION' then
      raise exception 'Use the assigned activation method for this merchant email.';
    end if;
    select auth_user_id into v_user from private.be_pending_merchant_signups where email=v_email;
$legacy$);
  updated := replace(updated,'''auth_user_id'',v_user,''before'',v_before',
    '''auth_user_id'',v_user,''before'',v_before,''activation_method'',coalesce((select activation_method from private.be_merchant_email_approvals where email=v_email),''EMAIL_VERIFICATION'')');
  if updated=original or position('x.activation_method' in updated)=0 or position('Use the assigned activation method' in updated)=0 then
    raise exception 'Merchant account management contract changed';
  end if;
  execute updated;
end $patch$;

-- This runs in one database transaction with the authorization and audit writes.
create function private.be_finish_merchant_activation(
  p_user uuid,p_email text,p_method text,p_actor uuid,p_actor_role text,p_actor_email text,p_code text default null
) returns boolean language plpgsql security definer set search_path='' as $$
declare
  v_auth auth.users;
  v_master public.be_master_merchants;
  v_approval private.be_merchant_email_approvals;
  v_label text;
  v_temp boolean := p_method='TEMPORARY_PASSWORD';
begin
  perform pg_advisory_xact_lock(hashtextextended('merchant-approved-email:'||p_email,0));
  select * into v_approval from private.be_merchant_email_approvals
    where email=p_email and enabled and activation_method=p_method;
  if not found or (p_code is not null and v_approval.merchant_code<>p_code) then return false; end if;
  select * into v_master from public.be_master_merchants
    where merchant_code=v_approval.merchant_code and lower(status)='active';
  if not found then return false; end if;
  select * into v_auth from auth.users
    where id=p_user and lower(email)=p_email and email_confirmed_at is not null and deleted_at is null
      and (banned_until is null or banned_until<now()) for update;
  if not found then return false; end if;
  if exists(select 1 from public.be_merchant_accounts where auth_user_id=p_user and merchant_code=v_master.merchant_code and lower(email)=p_email and status='ACTIVE') then
    return true;
  end if;
  if exists(select 1 from public.be_user_account_registry where auth_user_id=p_user or lower(email)=p_email)
    or exists(select 1 from public.be_merchant_accounts where auth_user_id=p_user or lower(email)=p_email) then return false; end if;
  select private.be_merchant_display_label(v_master.merchant_name,n.serial) into v_label
    from private.be_merchant_account_numbers n where n.merchant_code=v_master.merchant_code;
  if v_label is null then return false; end if;

  insert into public.be_user_account_registry(user_id,auth_user_id,full_name,display_name,email,account_email,login_email,user_email,
    role,role_code,app_role,user_role,status,active,is_active,must_change_password,force_password_change,password_change_required,metadata)
  values(p_user,p_user,v_master.merchant_name,v_label,p_email,p_email,p_email,p_email,'merchant','merchant','merchant','merchant',
    'active',true,true,v_temp,v_temp,v_temp,jsonb_build_object('approved_merchant_signup',true,'activation_method',p_method));
  insert into public.be_merchant_accounts(auth_user_id,merchant_code,merchant_name,email,status)
    values(p_user,v_master.merchant_code,v_master.merchant_name,p_email,'ACTIVE');
  update public.profiles set role='merchant',full_name=v_master.merchant_name where id=p_user;
  insert into public.be_audit_events(actor_id,actor_email,actor_role,action,resource_type,resource_id,details)
    values(p_actor,p_actor_email,p_actor_role,'MERCHANT_LOGIN_ACTIVATED','MERCHANT_LOGIN',p_user::text,
      jsonb_build_object('email',p_email,'merchant_code',v_master.merchant_code,'activation_method',p_method));
  return true;
end $$;
revoke all on function private.be_finish_merchant_activation(uuid,text,text,uuid,text,text,text) from public,anon,authenticated;

create function public.be_activate_google_merchant()
returns boolean language plpgsql security definer set search_path='' as $$
declare
  v_id uuid := auth.uid();
  v_email text;
begin
  select lower(u.email) into v_email from auth.users u
    where u.id=v_id and exists (
      select 1 from auth.identities i where i.user_id=u.id and i.provider='google'
        and lower(i.identity_data->>'email')=lower(u.email)
        and i.identity_data->>'email_verified'='true'
    );
  if v_email is null then return false; end if;
  return private.be_finish_merchant_activation(v_id,v_email,'GOOGLE',v_id,'merchant',v_email);
end $$;
revoke all on function public.be_activate_google_merchant() from public,anon;
grant execute on function public.be_activate_google_merchant() to authenticated;


create function public.be_merchant_password_activation_ready(p_email text,p_code text)
returns boolean language sql stable security definer set search_path='' as $$
  select coalesce(private.be_merchant_manager_access()->>'allowed'='true',false)
    and exists(select 1 from private.be_merchant_email_approvals a
      join public.be_master_merchants m using(merchant_code)
      where a.email=lower(btrim(p_email)) and a.merchant_code=upper(btrim(p_code))
        and a.enabled and a.activation_method='TEMPORARY_PASSWORD' and lower(m.status)='active')
    and not exists(select 1 from public.be_user_account_registry where lower(email)=lower(btrim(p_email)))
$$;
revoke all on function public.be_merchant_password_activation_ready(text,text) from public,anon;
grant execute on function public.be_merchant_password_activation_ready(text,text) to authenticated;

create function public.be_finish_merchant_password_activation(p_user uuid,p_email text,p_code text)
returns boolean language plpgsql security definer set search_path='' as $$
declare
  v_access jsonb := private.be_merchant_manager_access();
begin
  if v_access->>'allowed' is distinct from 'true' or not exists(
      select 1 from auth.users u where u.id=p_user and u.raw_app_meta_data->>'merchant_password_provisioned_by'=auth.uid()::text
    ) then return false; end if;
  return private.be_finish_merchant_activation(p_user,lower(btrim(p_email)),'TEMPORARY_PASSWORD',
    auth.uid(),v_access->>'role',auth.jwt()->>'email',upper(btrim(p_code)));
end $$;
revoke all on function public.be_finish_merchant_password_activation(uuid,text,text) from public,anon;
grant execute on function public.be_finish_merchant_password_activation(uuid,text,text) to authenticated;

-- Only a real Supabase password change completes temporary-password enrollment.
create function private.be_finish_temporary_merchant_password_change()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if old.encrypted_password is distinct from new.encrypted_password and nullif(new.encrypted_password,'') is not null then
    update public.be_user_account_registry set must_change_password=false,force_password_change=false,password_change_required=false,updated_at=now()
      where auth_user_id=new.id and metadata->>'activation_method'='TEMPORARY_PASSWORD'
        and lower(replace(role,'-','_'))='merchant';
  end if;
  return new;
end $$;
revoke all on function private.be_finish_temporary_merchant_password_change() from public,anon,authenticated;
create trigger be_finish_temporary_merchant_password_change after update of encrypted_password on auth.users
for each row execute function private.be_finish_temporary_merchant_password_change();

do $guard$
declare
  original text := pg_get_functiondef('public.be_complete_password_change()'::regprocedure);
  marker text := 'begin';
begin
  if position(marker in original)=0 then raise exception 'Password change contract changed'; end if;
  execute overlay(original placing $body$
begin
  if exists(select 1 from public.be_user_account_registry where auth_user_id=auth.uid()
    and metadata->>'activation_method'='TEMPORARY_PASSWORD'
    and (must_change_password or force_password_change or password_change_required)) then
    raise exception 'Set a new password in Supabase Auth to complete activation.';
  end if;
$body$ from position(marker in original) for length(marker));
end $guard$;

do $portal$
declare
  original text := pg_get_functiondef('private.be_merchant_portal_identity_v2()'::regprocedure);
  marker text := 'begin';
begin
  if position(marker in original)=0 then raise exception 'Merchant identity contract changed'; end if;
  execute overlay(original placing $body$
begin
  if exists(select 1 from public.be_user_account_registry where auth_user_id=auth.uid()
    and metadata->>'activation_method'='TEMPORARY_PASSWORD'
    and (must_change_password or force_password_change or password_change_required)) then
    raise exception 'Change the temporary password before opening the merchant portal.' using errcode='42501';
  end if;
$body$ from position(marker in original) for length(marker));
end $portal$;

-- Preserve the existing email-verification workflow for legacy registrations.
do $legacy$
declare
  original text := pg_get_functiondef('private.be_merchant_signup_review_impl(uuid,text)'::regprocedure);
  marker text := '  insert into public.be_user_account_registry (';
begin
  if position(marker in original)=0 then raise exception 'Legacy merchant review contract changed'; end if;
  execute replace(original,marker,$body$
  if exists(select 1 from private.be_merchant_email_approvals a where a.email=lower(v_request.email)
      and a.activation_method<>'EMAIL_VERIFICATION') then
    raise exception 'Use the assigned activation method for this merchant email.';
  end if;
$body$||marker);
end $legacy$;
