-- UAT ONLY, REVIEW CANDIDATE. No users, role grants or business records inserted.
create schema be_uat_identity_local;
revoke all on schema be_uat_identity_local from public,anon,authenticated;
grant usage on schema be_uat_identity_local to service_role;
create table be_uat_identity_local.pilot_links (
 production_subject uuid primary key,
 local_subject uuid not null unique references auth.users(id),
 purpose text not null check (purpose in ('reviewer','approver')),
 expected_local_role text not null check (expected_local_role in ('finance','finance-user','superadmin','super-admin')),
 expected_local_branch text not null,
 expected_territory_branch text,
 enabled boolean not null default false,
 expires_at timestamptz not null,
 check ((purpose='reviewer' and expected_local_role in ('finance','finance-user') and expected_territory_branch is not null)
   or (purpose='approver' and expected_local_role in ('superadmin','super-admin') and expected_territory_branch is null))
);
alter table be_uat_identity_local.pilot_links enable row level security;
revoke all on be_uat_identity_local.pilot_links from public,anon,authenticated,service_role;

-- Only the dedicated UAT server can resolve the pre-approved immutable subject mapping.
create function be_uat_identity_local.resolve(p_subject uuid,p_purpose text)
returns jsonb language sql stable security definer set search_path='' as $$
select jsonb_build_object('local_subject',u.id,'email',u.email,'purpose',l.purpose)
from be_uat_identity_local.pilot_links l
join auth.users u on u.id=l.local_subject
join public.be_user_account_registry r on r.auth_user_id=u.id
where l.production_subject=p_subject and l.purpose=p_purpose
  and l.enabled and l.expires_at>now()
  and u.email is not null and u.email_confirmed_at is not null
  and (u.banned_until is null or u.banned_until<=now())
  and coalesce(r.active,r.is_active,false)
  and lower(coalesce(r.status,'')) in ('active','enabled')
  and not (coalesce(r.must_change_password,false) or coalesce(r.force_password_change,false) or coalesce(r.password_change_required,false))
  and lower(regexp_replace(btrim(coalesce(nullif(r.role_code,''),nullif(r.app_role,''),nullif(r.user_role,''),r.role,'')),'[ _]+','-','g'))=l.expected_local_role
  and upper(coalesce(nullif(r.branch_code,''),r.branch,''))=upper(l.expected_local_branch)
  and (
    (l.purpose='reviewer' and exists(
       select 1 from public.be_accounting_user_authority_v2 a where a.auth_user_id=u.id
        and a.is_active and a.can_review and not a.can_admin
     ) and exists(select 1 from public.be_employee_territory_assignments t
       where t.user_id=u.id and t.active and t.can_read
         and upper(t.scope_type)='BRANCH' and upper(t.branch_code)=upper(l.expected_territory_branch))
     and not exists(select 1 from public.be_employee_territory_assignments t
       where t.user_id=u.id and t.active
         and (upper(coalesce(t.scope_type,''))<>'BRANCH'
           or upper(coalesce(t.branch_code,''))<>upper(l.expected_territory_branch)
           or coalesce(t.can_delete,false)))
    )
    or (l.purpose='approver' and l.expected_local_role in ('superadmin','super-admin'))
  )
$$;
revoke all on function be_uat_identity_local.resolve(uuid,text) from public,anon,authenticated;
grant execute on function be_uat_identity_local.resolve(uuid,text) to service_role;
create function public.be_uat_enterprise_resolve_v1(p_subject uuid,p_purpose text)
returns jsonb language sql stable security invoker set search_path='' as
$$ select be_uat_identity_local.resolve(p_subject,p_purpose) $$;
revoke all on function public.be_uat_enterprise_resolve_v1(uuid,text) from public,anon,authenticated;
grant execute on function public.be_uat_enterprise_resolve_v1(uuid,text) to service_role;
