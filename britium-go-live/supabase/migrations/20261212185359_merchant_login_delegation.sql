create sequence private.be_merchant_account_serial_seq minvalue 1 maxvalue 99999;
create table private.be_merchant_account_numbers (
  merchant_code text primary key,
  serial integer not null unique default nextval('private.be_merchant_account_serial_seq')
    check (serial between 1 and 99999)
);
create table private.be_merchant_email_approvals (
  email text primary key check (email = lower(btrim(email))),
  merchant_code text not null,
  enabled boolean not null default true
);
create table private.be_merchant_account_permissions (
  subject_type text not null check (subject_type in ('role','person')),
  subject text not null,
  allowed boolean not null,
  primary key (subject_type, subject)
);
alter table private.be_merchant_account_numbers enable row level security;
alter table private.be_merchant_email_approvals enable row level security;
alter table private.be_merchant_account_permissions enable row level security;

-- Existing masters get fixed numbers in recorded registration order.
insert into private.be_merchant_account_numbers(merchant_code,serial)
select merchant_code,row_number() over(order by created_at nulls last,merchant_code)
from public.be_master_merchants
where merchant_code ~ '^[A-Z][A-Z0-9]{1,2}$' and merchant_code not in ('BBB','BLK','GEN');
select setval('private.be_merchant_account_serial_seq',
  coalesce((select max(serial) from private.be_merchant_account_numbers),1),
  exists(select 1 from private.be_merchant_account_numbers));

create function private.be_number_new_merchant_account()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.merchant_code ~ '^[A-Z][A-Z0-9]{1,2}$' and new.merchant_code not in ('BBB','BLK','GEN') then
    insert into private.be_merchant_account_numbers(merchant_code) values(new.merchant_code)
    on conflict(merchant_code) do nothing;
  end if;
  return new;
end $$;
revoke all on function private.be_number_new_merchant_account() from public,anon,authenticated;
create trigger be_number_new_merchant_account after insert on public.be_master_merchants
for each row execute function private.be_number_new_merchant_account();

create function private.be_merchant_display_label(p_name text,p_serial integer)
returns text language sql immutable set search_path='' as $$
  select regexp_replace(btrim(p_name),'[[:space:]]+','_','g')||'_'||lpad(p_serial::text,5,'0')
$$;
revoke all on function private.be_merchant_display_label(text,integer) from public,anon,authenticated;

create function private.be_merchant_manager_role(p_role text)
returns text language sql immutable set search_path='' as $$
  select case lower(replace(btrim(p_role),'_','-'))
    when 'super-admin' then 'superadmin'
    when 'operation-manager' then 'operations-manager'
    when 'ops-manager' then 'operations-manager'
    when 'cs' then 'customer-service'
    when 'support' then 'customer-service'
    else lower(replace(btrim(p_role),'_','-'))
  end
$$;
revoke all on function private.be_merchant_manager_role(text) from public,anon,authenticated;

create function private.be_merchant_manager_access()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  v_profile jsonb := public.be_login_access_profile()::jsonb;
  v_role text := private.be_merchant_manager_role(v_profile->>'role');
  v_allowed boolean;
  v_super boolean := v_role in ('superadmin','app-owner','sys');
begin
  if auth.uid() is null or v_role is null or v_role in ('merchant','vip-customer','customer','guest') or v_profile->>'auth_user_id' is distinct from auth.uid()::text
    or v_profile->>'authorized' is distinct from 'true' then
    return jsonb_build_object('allowed',false,'superadmin',false);
  end if;
  if v_super is true then
    return jsonb_build_object('allowed',true,'superadmin',true,'role',v_role);
  end if;
  select allowed into v_allowed from private.be_merchant_account_permissions
    where subject_type='person' and subject=auth.uid()::text;
  if not found then
    select allowed into v_allowed from private.be_merchant_account_permissions where subject_type='role' and subject=v_role;
  end if;
  return jsonb_build_object('allowed',coalesce(v_allowed,v_role in ('admin','operations-manager','marketing','customer-service'),false),
    'superadmin',false,'role',v_role);
end $$;
revoke all on function private.be_merchant_manager_access() from public,anon,authenticated;

-- Merchants may verify a company mailbox as well as Gmail.
do $pending$
declare
  v_definition text := pg_get_viewdef('private.be_pending_merchant_signups'::regclass,true);
  v_definition_relaxed text := replace(v_definition,'^[a-z0-9._+%-]+@gmail[.]com$','^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$');
begin
  if v_definition_relaxed=v_definition then raise exception 'Merchant signup mailbox contract changed.'; end if;
  execute 'create or replace view private.be_pending_merchant_signups with (security_invoker=true) as '||v_definition_relaxed;
end $pending$;

create function public.be_manage_merchant_logins(p_action text,p_payload jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_access jsonb := private.be_merchant_manager_access();
  v_super boolean := coalesce((v_access->>'superadmin')::boolean,false);
  v_email text := lower(btrim(p_payload->>'email'));
  v_code text := upper(btrim(p_payload->>'merchant_code'));
  v_name text;
  v_label text;
  v_subject text;
  v_scope text := p_payload->>'scope';
  v_allowed boolean;
  v_user uuid;
  v_existing text;
  v_before jsonb;
  v_detail jsonb;
  v_result jsonb;
begin
  if p_action='access' then return v_access; end if;
  if not coalesce((v_access->>'allowed')::boolean,false) then
    raise exception 'Merchant account management permission is required.' using errcode='42501';
  end if;
  if p_action in ('audit','permission','permissions','staff') and not v_super then
    raise exception 'Superadmin permission is required.' using errcode='42501';
  end if;
  if p_action='staff' then
    return coalesce((select jsonb_agg(to_jsonb(t)) from (
      select auth_user_id,full_name,email,role from public.be_user_account_registry
      where auth_user_id is not null and coalesce(active,true) and coalesce(is_active,true)
        and lower(coalesce(status,'active')) in ('active','enabled')
        and lower(replace(role,'-','_')) not in ('merchant','vip_customer')
        and concat_ws(' ',email,full_name) ilike '%'||coalesce(p_payload->>'search','')||'%'
      order by full_name,email limit 60
    ) t),'[]');
  end if;
  if p_action='permissions' then
    return coalesce((select jsonb_agg(to_jsonb(p) order by subject_type,subject) from private.be_merchant_account_permissions p),'[]');
  end if;
  if p_action='audit' then
    return coalesce((select jsonb_agg(to_jsonb(t) order by created_at desc) from (
      select actor_id,actor_email,actor_role,action,resource_id,details,created_at from public.be_audit_events
      where resource_type in ('MERCHANT_LOGIN','MERCHANT_LOGIN_PERMISSION') or action='MERCHANT_SIGNUP_APPROVED'
      order by created_at desc,id desc limit 150
    )t),'[]');
  end if;
  if p_action='list' then
    return coalesce((select jsonb_agg(to_jsonb(t) order by serial,email) from (
      select m.merchant_code,m.merchant_name,n.serial,private.be_merchant_display_label(m.merchant_name,n.serial) display_label,
        x.email,x.state
      from public.be_master_merchants m join private.be_merchant_account_numbers n using(merchant_code)
      left join lateral (
        select coalesce(a.email,l.email) email,
          case when a.enabled=false or upper(l.status)='INACTIVE' then 'REMOVED'
               when upper(l.status)='ACTIVE' then 'ACTIVE'
               when v.auth_user_id is not null then 'VERIFIED'
               else 'AUTHORIZED' end state
        from (select * from private.be_merchant_email_approvals where merchant_code=m.merchant_code) a
        full join (select * from public.be_merchant_accounts where merchant_code=m.merchant_code) l
          on a.email=lower(l.email)
        left join private.be_pending_merchant_signups v on v.email=a.email
      ) x on true
      where lower(m.status)='active' or x.email is not null
      order by n.serial,x.email limit 5000
    )t),'[]');
  end if;
  if p_action='permission' then
    if v_scope='person' then
      v_subject := (p_payload->>'subject')::uuid::text;
      if not exists(select 1 from public.be_user_account_registry where auth_user_id=v_subject::uuid
        and private.be_merchant_manager_role(role) not in ('superadmin','app-owner','sys','merchant','vip-customer','customer','guest')) then
        raise exception 'Select an existing Britium staff account.';
      end if;
    elsif v_scope='role' then
      v_subject:=private.be_merchant_manager_role(p_payload->>'subject');
      if v_subject is null or v_subject !~ '^[a-z][a-z0-9-]{1,60}$'
        or v_subject in ('superadmin','app-owner','sys','merchant','vip-customer','customer','guest') then
        raise exception 'Select a supported Britium staff role.';
      end if;
    else raise exception 'Select role or person.';
    end if;
    perform pg_advisory_xact_lock(hashtextextended('merchant-permission:'||v_scope||':'||v_subject,0));
    select to_jsonb(p) into v_before from private.be_merchant_account_permissions p where subject_type=v_scope and subject=v_subject;
    if p_payload->>'setting'='DEFAULT' then
      delete from private.be_merchant_account_permissions where subject_type=v_scope and subject=v_subject;
    elsif p_payload->>'setting' in ('ALLOW','REVOKE') then
      v_allowed := p_payload->>'setting'='ALLOW';
      insert into private.be_merchant_account_permissions values(v_scope,v_subject,v_allowed)
      on conflict(subject_type,subject) do update set allowed=excluded.allowed;
    else raise exception 'Select Allow, Revoke or Default.';
    end if;
    insert into public.be_audit_events(actor_id,actor_email,actor_role,action,resource_type,resource_id,details)
    values(auth.uid(),auth.jwt()->>'email',v_access->>'role','MERCHANT_PERMISSION_CHANGED','MERCHANT_LOGIN_PERMISSION',v_subject,
      jsonb_build_object('scope',v_scope,'setting',p_payload->>'setting','before',v_before));
    return jsonb_build_object('ok',true);
  end if;
  if p_action not in ('authorize','remove','approve','restore') then raise exception 'Unknown merchant account action.'; end if;
  if v_email is null or length(v_email)>254 or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then
    raise exception 'Enter a valid merchant email.';
  end if;
  select m.merchant_name,private.be_merchant_display_label(m.merchant_name,n.serial) into v_name,v_label
    from public.be_master_merchants m join private.be_merchant_account_numbers n using(merchant_code)
    where m.merchant_code=v_code and (lower(m.status)='active' or p_action='remove');
  if v_name is null then raise exception 'Select a registered merchant.'; end if;
  perform pg_advisory_xact_lock(hashtextextended('merchant-approved-email:'||v_email,0));
  select a.merchant_code,to_jsonb(a) into v_existing,v_before from private.be_merchant_email_approvals a where email=v_email;
  if v_existing is not null and v_existing<>v_code or exists(
    select 1 from public.be_merchant_accounts where lower(email)=v_email and merchant_code<>v_code
  ) then raise exception 'This email is already assigned to another merchant.'; end if;
  select auth_user_id into v_user from public.be_merchant_accounts where merchant_code=v_code and lower(email)=v_email;
  if p_action='remove' then
    if v_user is null and v_existing is null then raise exception 'This email has not been assigned to this merchant.'; end if;
    insert into private.be_merchant_email_approvals values(v_email,v_code,false)
    on conflict(email) do update set enabled=false;
    if v_user is not null then
      update public.be_merchant_accounts set status='INACTIVE',updated_at=now() where auth_user_id=v_user;
      update public.be_user_account_registry set status='inactive',active=false,is_active=false,updated_at=now()
        where auth_user_id=v_user and lower(replace(role,'-','_')) in ('merchant','vip_customer');
    end if;
  elsif p_action='restore' then
    if v_before is null or v_before->>'enabled'<>'false' then raise exception 'This email has not been removed.'; end if;
    update private.be_merchant_email_approvals set enabled=true where email=v_email;
    if v_user is not null then
      if not exists(select 1 from auth.users where id=v_user and lower(email)=v_email and email_confirmed_at is not null and deleted_at is null and (banned_until is null or banned_until<now())) then
        raise exception 'The original verified login cannot be restored.';
      end if;
      update public.be_user_account_registry set status='active',active=true,is_active=true,updated_at=now()
        where auth_user_id=v_user and lower(replace(role,'-','_')) in ('merchant','vip_customer');
      if not found then raise exception 'The selected account is no longer a merchant login.'; end if;
      update public.be_merchant_accounts set status='ACTIVE',updated_at=now() where auth_user_id=v_user;
    end if;
  elsif p_action='authorize' then
    if v_existing is not null or v_user is not null then raise exception 'This merchant email already exists.'; end if;
    if exists(select 1 from public.be_user_account_registry where lower(email)=v_email) then
      raise exception 'This email already belongs to a Britium login.';
    end if;
    insert into private.be_merchant_email_approvals values(v_email,v_code,true);
  else
    if v_user is not null or not coalesce((v_before->>'enabled')::boolean,false) then
      raise exception 'Authorize this email before approving its verified signup.';
    end if;
    select auth_user_id into v_user from private.be_pending_merchant_signups where email=v_email;
    if v_user is null then raise exception 'The merchant must verify its email address first.'; end if;
    perform 1 from auth.users where id=v_user for update;
    if not exists(select 1 from private.be_pending_merchant_signups where auth_user_id=v_user and email=v_email) then
      raise exception 'The verified signup changed. Refresh and try again.';
    end if;
    insert into public.be_user_account_registry(user_id,auth_user_id,full_name,display_name,email,account_email,login_email,user_email,
      role,role_code,app_role,user_role,status,active,is_active,must_change_password,force_password_change,password_change_required,metadata)
    values(v_user,v_user,v_name,v_label,v_email,v_email,v_email,v_email,'merchant','merchant','merchant','merchant',
      'active',true,true,false,false,false,'{"approved_merchant_signup":true}');
    insert into public.be_merchant_accounts(auth_user_id,merchant_code,merchant_name,email,status)
      values(v_user,v_code,v_name,v_email,'ACTIVE');
    update public.profiles set role='merchant',full_name=v_name where id=v_user;
  end if;
  v_detail := jsonb_build_object('email',v_email,'merchant_code',v_code,'display_label',v_label,'auth_user_id',v_user,'before',v_before);
  insert into public.be_audit_events(actor_id,actor_email,actor_role,action,resource_type,resource_id,details)
    values(auth.uid(),auth.jwt()->>'email',v_access->>'role','MERCHANT_LOGIN_'||upper(p_action),'MERCHANT_LOGIN',coalesce(v_user::text,v_email),v_detail);
  return v_detail;
end $$;
revoke all on function public.be_manage_merchant_logins(text,jsonb) from public,anon;
grant execute on function public.be_manage_merchant_logins(text,jsonb) to authenticated;

-- Use the merchant master for the viewer label. A renamed merchant retains its number.
do $patch$
declare
  v_definition text := pg_get_functiondef('private.be_merchant_portal_identity_v2()'::regprocedure);
  v_marker text := 'return jsonb_build_object(''merchant_code'',v_code,''merchant_name'',coalesce(nullif(v_identity->>''merchant_name'',''''),v_code));';
begin
  if strpos(v_definition,v_marker)=0 then raise exception 'Merchant identity contract changed.'; end if;
  execute replace(v_definition,v_marker,$body$
    select jsonb_build_object('merchant_code',v_code,'merchant_name',m.merchant_name,
      'account_name',private.be_merchant_display_label(m.merchant_name,n.serial))
      into v_identity from public.be_master_merchants m join private.be_merchant_account_numbers n using(merchant_code)
      where m.merchant_code=v_code and lower(m.status)='active';
    if v_identity is null then raise exception 'The linked merchant is inactive.' using errcode='42501'; end if;
    return v_identity;
  $body$);
end $patch$;
