-- Isolated Finance reporting drafts. No changes to parcel, payment, settlement or journal tables.
-- Original attachment bytes are registered through the authorized UI, never committed to Git.
create table public.be_finance_assignment_templates_v1 (
  kind text primary key check (kind in ('reports','questions')),
  source_name text not null check (length(source_name) between 1 and 255),
  source_b64 text not null check (length(source_b64) between 1 and 4194304),
  source_sha256 text not null check (source_sha256 ~ '^[0-9a-f]{64}$'),
  uploaded_by uuid not null default auth.uid(),
  uploaded_at timestamptz not null default now(),
  constraint official_assignment_template_fingerprint check (
    ((kind='reports' and source_sha256='aea2e854ebcb37a4e80881f89c7ddfafc196f15080cbb2130fee1862382043c7') or
     (kind='questions' and source_sha256='d375428769c15a6dc4853ed38ba6a03f3bd47225838834d566531461a9be8377'))
    and encode(sha256(decode(source_b64,'base64')),'hex')=source_sha256
  )
);
create table public.be_finance_assignment_drafts_v1 (
  kind text not null references public.be_finance_assignment_templates_v1(kind),
  revision integer not null check (revision between 1 and 1000000),
  patch jsonb not null check (jsonb_typeof(patch)='object' and octet_length(patch::text)<=3145728),
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  primary key(kind,revision)
);
comment on table public.be_finance_assignment_templates_v1 is 'Private immutable original Finance assignment workbook, reference only; November 2026 / December 19 snapshot. No payment authority.';
comment on table public.be_finance_assignment_drafts_v1 is 'Append-only Finance workbook input revisions with authenticated author and server timestamp. Draft evidence, never accounting entries or approvals.';
alter table public.be_finance_assignment_templates_v1 enable row level security;
alter table public.be_finance_assignment_drafts_v1 enable row level security;
revoke all on public.be_finance_assignment_templates_v1,public.be_finance_assignment_drafts_v1 from public,anon,authenticated;
grant select on public.be_finance_assignment_templates_v1,public.be_finance_assignment_drafts_v1 to authenticated;
grant insert(kind,source_name,source_b64,source_sha256) on public.be_finance_assignment_templates_v1 to authenticated;
grant insert(kind,revision,patch) on public.be_finance_assignment_drafts_v1 to authenticated;
create policy finance_assignment_template_read on public.be_finance_assignment_templates_v1 for select to authenticated using (
  (select auth.uid()) is not null and ((select public.be_accounting_can_v1('finance_review')) or (select public.be_accounting_can_v1('ledger_admin')))
);
create policy finance_assignment_template_insert on public.be_finance_assignment_templates_v1 for insert to authenticated with check (
  uploaded_by=(select auth.uid()) and ((select public.be_accounting_can_v1('finance_review')) or (select public.be_accounting_can_v1('ledger_admin')))
  and ((select public.be_accounting_can_v1('finance_entry')) or (select public.be_accounting_can_v1('ledger_admin')))
);
create policy finance_assignment_draft_read on public.be_finance_assignment_drafts_v1 for select to authenticated using (
  (select auth.uid()) is not null and ((select public.be_accounting_can_v1('finance_review')) or (select public.be_accounting_can_v1('ledger_admin')))
);
create policy finance_assignment_draft_insert on public.be_finance_assignment_drafts_v1 for insert to authenticated with check (
  created_by=(select auth.uid()) and ((select public.be_accounting_can_v1('finance_review')) or (select public.be_accounting_can_v1('ledger_admin')))
  and ((select public.be_accounting_can_v1('finance_entry')) or (select public.be_accounting_can_v1('ledger_admin')))
);

-- Reject arbitrary worksheet/cell mutations at the database boundary as well.
create function public.be_finance_assignment_patch_valid_v1(p_kind text,p_patch jsonb) returns boolean
language sql immutable security invoker set search_path=pg_catalog,public as $$
  select case when jsonb_typeof(p_patch) is distinct from 'object' then false else not exists (
    select 1 from jsonb_each(p_patch) sheet
    where jsonb_typeof(sheet.value) is distinct from 'object' or not exists (
      select 1 from (values
        ('reports','Submission tracker',8,17,'G H I J K L M N'),
        ('reports','Daily cash and bank',8,154,'D E F G H I J K L M N P Q R S T X Y Z'),
        ('reports','October cash close',8,22,'B C D E F G H K L'),
        ('reports','October merchant close',8,83,'C D E F G H I'),
        ('reports','External payments',8,257,'B C D E F G H I'),
        ('reports','Payment allocations',8,607,'B C D E F G H I'),
        ('reports','Provider receipts',8,1507,'C D E F G H I J K L M O P R S T'),
        ('reports','Journal corrections',8,141,'K L M N O P Q R S T'),
        ('reports','Merchant outstanding',8,159,'E F G H I M N P Q R'),
        ('reports','Prepaid fee claims',8,307,'B C D E F G H I J K M N P Q'),
        ('reports','Cash flow shortage',8,56,'Q R T V W'),
        ('reports','Evidence index',8,307,'B C D E F G H I J K L M'),
        ('questions','မေးခွန်းနှင့်အဖြေ',7,110,'E F G H I J K M N O P'),
        ('questions','အထောက်အထား',7,266,'C D E F G H I J K L M'),
        ('questions','ငွေစာရင်းတိုက်ဆိုင်မှု',20,38,'C D E')
      ) rule(kind,sheet_name,first_row,last_row,columns)
      where rule.kind=p_kind and rule.sheet_name=sheet.key
        and not exists (select 1 from jsonb_each(case when jsonb_typeof(sheet.value)='object' then sheet.value else '{}'::jsonb end) cell
          where not case when cell.key ~ '^[A-Z]{1,2}[1-9][0-9]{0,3}$' then
            regexp_replace(cell.key,'[0-9]+$','')=any(string_to_array(rule.columns,' '))
            and regexp_replace(cell.key,'^[A-Z]+','')::integer between rule.first_row and rule.last_row
            and case jsonb_typeof(cell.value) when 'string' then length(cell.value #>> '{}')<=4000
              when 'number' then abs((cell.value #>> '{}')::numeric)<1e14
              when 'boolean' then true when 'null' then true else false end
          else false end)
    )
  ) end;
$$;
revoke all on function public.be_finance_assignment_patch_valid_v1(text,jsonb) from public,anon,authenticated;
grant execute on function public.be_finance_assignment_patch_valid_v1(text,jsonb) to authenticated;
alter table public.be_finance_assignment_drafts_v1 add constraint finance_assignment_patch_cells
  check(public.be_finance_assignment_patch_valid_v1(kind,patch));

-- Use an invoker trigger rather than querying the same table inside an RLS policy.
-- Concurrent submissions of the same next revision are rejected by the primary key.
create function public.be_finance_assignment_require_next_revision_v1() returns trigger
language plpgsql security invoker set search_path=pg_catalog,public as $$
declare expected integer;
begin
  select coalesce(max(d.revision),0)+1 into expected from public.be_finance_assignment_drafts_v1 d where d.kind=new.kind;
  if new.revision<>expected then raise exception 'Draft changed; reload the latest saved revision' using errcode='40001'; end if;
  return new;
end;
$$;
revoke all on function public.be_finance_assignment_require_next_revision_v1() from public,anon,authenticated;
create trigger finance_assignment_next_revision before insert on public.be_finance_assignment_drafts_v1
  for each row execute function public.be_finance_assignment_require_next_revision_v1();
