-- REVIEW CANDIDATE ONLY. Authentication-only pilot; not a financial migration.
-- Default-deny: no enabled pilot participants are inserted by this file.
-- Keep this schema out of exposed Data API schemas.
create schema be_uat_identity_issuer;
revoke all on schema be_uat_identity_issuer from public, anon, authenticated;
grant usage on schema be_uat_identity_issuer to authenticated, anon;
create table be_uat_identity_issuer.pilot_subjects (
  subject uuid primary key references auth.users(id),
  expected_role text not null check (expected_role in ('finance','finance-user','superadmin','super-admin')),
  expected_branch text not null check (length(expected_branch) between 1 and 30),
  purpose text not null check (purpose in ('reviewer','approver')),
  enabled boolean not null default false,
  expires_at timestamptz not null,
  check ((purpose='reviewer' and expected_role in ('finance','finance-user'))
      or (purpose='approver' and expected_role in ('superadmin','super-admin')))
);
create table be_uat_identity_issuer.proofs (
  code_hash text primary key check (code_hash ~ '^[a-f0-9]{64}$'),
  subject uuid not null references be_uat_identity_issuer.pilot_subjects(subject),
  session_id uuid not null,
  challenge text not null check (challenge ~ '^[a-f0-9]{64}$'),
  state_hash text not null check (state_hash ~ '^[a-f0-9]{64}$'),
  issued_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz not null,
  redeemed_at timestamptz
);
create index proofs_subject_issued_idx on be_uat_identity_issuer.proofs(subject,issued_at desc);
alter table be_uat_identity_issuer.pilot_subjects enable row level security;
alter table be_uat_identity_issuer.proofs enable row level security;
revoke all on all tables in schema be_uat_identity_issuer from public, anon, authenticated, service_role;

create function be_uat_identity_issuer.sha256_hex(value text) returns text
language sql immutable strict set search_path='' as
$$ select encode(extensions.digest(convert_to(value,'UTF8'),'sha256'),'hex') $$;
revoke all on function be_uat_identity_issuer.sha256_hex(text) from public, anon, authenticated;

-- Recheck the current live identity and account status both on issue and exchange.
-- No data about parcels, merchants, balances, or journals is read or exposed.
create function be_uat_identity_issuer.is_eligible(candidate uuid, sid uuid)
returns boolean language sql stable security definer set search_path='' as $$
select exists(
 select 1
 from be_uat_identity_issuer.pilot_subjects p
 join auth.users u on u.id=p.subject
 join auth.sessions s on s.user_id=p.subject and s.id=sid
 join public.be_user_account_registry r on r.auth_user_id=p.subject
 where p.subject=candidate and p.enabled and p.expires_at>clock_timestamp()
   and (u.banned_until is null or u.banned_until<=clock_timestamp())
   and s.aal::text='aal2' and (s.not_after is null or s.not_after>clock_timestamp())
   and s.oauth_client_id is null
   and exists(select 1 from auth.mfa_factors f where f.user_id=p.subject and f.status::text='verified')
   and coalesce(r.active,r.is_active,false)
   and lower(coalesce(r.status,'')) in ('active','enabled')
   and not (coalesce(r.must_change_password,false) or coalesce(r.force_password_change,false)
        or coalesce(r.password_change_required,false))
   and lower(regexp_replace(btrim(coalesce(nullif(r.role_code,''),nullif(r.app_role,''),nullif(r.user_role,''),r.role,'')),'[ _]+','-','g'))=p.expected_role
   and upper(coalesce(nullif(r.branch_code,''),r.branch,''))=upper(p.expected_branch)
   and (
     (p.purpose='reviewer' and exists (
       select 1 from public.be_accounting_user_authority_v2 a
       where a.auth_user_id=p.subject and a.is_active and a.can_review and not a.can_admin
     ) and exists (
       select 1 from public.be_employee_territory_assignments t
       where t.user_id=p.subject and t.active and t.can_read
         and upper(coalesce(t.branch_code,''))=upper(p.expected_branch)
     ))
     or (p.purpose='approver' and p.expected_role in ('superadmin','super-admin'))
   )
) $$;
revoke all on function be_uat_identity_issuer.is_eligible(uuid,uuid) from public, anon, authenticated;

create function be_uat_identity_issuer.issue(challenge_hex text, state_nonce text)
returns text language plpgsql security definer set search_path='' as $$
declare actor uuid := auth.uid(); session_uuid uuid;
        p be_uat_identity_issuer.pilot_subjects%rowtype;
        code text;
begin
  if actor is null or coalesce(auth.jwt()->>'role','')<>'authenticated'
      or coalesce(auth.jwt()->>'aal','')<>'aal2'
      or coalesce(auth.jwt()->>'client_id','')<>''
      or coalesce(auth.jwt()->>'session_id','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or coalesce(challenge_hex,'') !~ '^[a-f0-9]{64}$'
      or coalesce(state_nonce,'') !~ '^[a-f0-9]{64}$'
  then raise exception 'UAT sign-in not authorized' using errcode='42501'; end if;
  session_uuid := (auth.jwt()->>'session_id')::uuid;
  select * into p from be_uat_identity_issuer.pilot_subjects where subject=actor for update;
  if not found or not be_uat_identity_issuer.is_eligible(actor,session_uuid) then
    raise exception 'UAT sign-in not authorized' using errcode='42501';
  end if;
  if (select count(*) from be_uat_identity_issuer.proofs x
      where x.subject=actor and x.issued_at>clock_timestamp()-interval '1 minute')>=3 then
    raise exception 'UAT sign-in temporarily limited' using errcode='42501';
  end if;
  -- Invalidate earlier unredeemed proofs for this pilot participant.
  update be_uat_identity_issuer.proofs set redeemed_at=clock_timestamp()
    where subject=actor and redeemed_at is null;
  code := encode(extensions.gen_random_bytes(32),'hex');
  insert into be_uat_identity_issuer.proofs(code_hash,subject,session_id,challenge,state_hash,expires_at)
    values(be_uat_identity_issuer.sha256_hex(code),actor,session_uuid,challenge_hex,
      be_uat_identity_issuer.sha256_hex(state_nonce),clock_timestamp()+interval '90 seconds');
  return code;
end $$;
revoke all on function be_uat_identity_issuer.issue(text,text) from public, anon, authenticated;
grant execute on function be_uat_identity_issuer.issue(text,text) to authenticated;

-- The anonymous caller must prove possession of the unguessable code AND verifier.
-- It returns an immutable user identifier and the allowed pilot purpose only.
-- A production access token, refresh token, email, and business record are NEVER returned.
create function be_uat_identity_issuer.exchange(one_time_code text, proof_verifier text, state_nonce text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare row_proof be_uat_identity_issuer.proofs%rowtype; purpose_value text;
begin
  if coalesce(one_time_code,'') !~ '^[a-f0-9]{64}$' or coalesce(proof_verifier,'') !~ '^[a-f0-9]{64}$'
      or coalesce(state_nonce,'') !~ '^[a-f0-9]{64}$' then
    raise exception 'UAT proof invalid or expired' using errcode='42501'; end if;
  select * into row_proof from be_uat_identity_issuer.proofs x
    where x.code_hash=be_uat_identity_issuer.sha256_hex(one_time_code)
      and x.challenge=be_uat_identity_issuer.sha256_hex(proof_verifier)
      and x.state_hash=be_uat_identity_issuer.sha256_hex(state_nonce)
      and x.redeemed_at is null and x.expires_at>clock_timestamp() for update;
  if not found then raise exception 'UAT proof invalid or expired' using errcode='42501'; end if;
  if not be_uat_identity_issuer.is_eligible(row_proof.subject,row_proof.session_id) then
    raise exception 'UAT proof invalid or expired' using errcode='42501';
  end if;
  select purpose into purpose_value from be_uat_identity_issuer.pilot_subjects where subject=row_proof.subject;
  update be_uat_identity_issuer.proofs set redeemed_at=clock_timestamp() where code_hash=row_proof.code_hash;
  return jsonb_build_object('subject',row_proof.subject,'purpose',purpose_value,'audience','britium-uat');
end $$;
revoke all on function be_uat_identity_issuer.exchange(text,text,text) from public, anon, authenticated;
grant execute on function be_uat_identity_issuer.exchange(text,text,text) to anon;
create function public.be_uat_enterprise_issue_v1(challenge_hex text,state_nonce text) returns text
language sql security invoker set search_path='' as
$$ select be_uat_identity_issuer.issue(challenge_hex,state_nonce) $$;
revoke all on function public.be_uat_enterprise_issue_v1(text,text) from public, anon, authenticated;
grant execute on function public.be_uat_enterprise_issue_v1(text,text) to authenticated;
create function public.be_uat_enterprise_exchange_v1(one_time_code text,proof_verifier text,state_nonce text) returns jsonb
language sql security invoker set search_path='' as
$$ select be_uat_identity_issuer.exchange(one_time_code,proof_verifier,state_nonce) $$;
revoke all on function public.be_uat_enterprise_exchange_v1(text,text,text) from public, anon, authenticated;
grant execute on function public.be_uat_enterprise_exchange_v1(text,text,text) to anon;
