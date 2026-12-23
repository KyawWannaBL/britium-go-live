-- UAT ONLY: intended project ref hgijdyfwmvskchsruknp; select the target explicitly.
-- This migration was adapted for older UAT schema; do not apply it to production.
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
    ((kind='reports' and source_sha256='75940fe26847a5bd5a0507a5cb385f33ca0f8159a0b98b4b18576416fe6d7ab2') or
     (kind='questions' and source_sha256='8915acee056473464c0bd0a54c1ebb0902bbb43ce6e0754edffb3e632c48eeee'))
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

-- Additive Finance daily control workflow. No UPDATE/DELETE/INSERT into existing financial records.
-- Daily evidence is separate from financial ledgers; no financial posting is implied by review.
create table public.be_finance_daily_control_config_v1 (
  singleton boolean primary key default true check(singleton),
  starts_on date not null,
  due_time time not null default '17:00',
  work_iso_days smallint[] not null default array[1,2,3,4,5,6]::smallint[],
  block_mode text not null default 'START_OF_DAY' check(block_mode in ('NEXT_WORKDAY','DUE_TIME','START_OF_DAY')),
  gate_enabled boolean not null default false,
  check(cardinality(work_iso_days) between 1 and 7 and work_iso_days <@ array[1,2,3,4,5,6,7]::smallint[])
);
-- Stage inactive; release activates only after the new daily portal is available. Begin prospectively.
insert into public.be_finance_daily_control_config_v1(starts_on) values (((now() at time zone 'Asia/Yangon')-interval '1 minute')::date);
-- Optional days published for 2026/2027 (Christmas 2026, 2027 published State Gazette list).
-- Eid al-Adha and Deepavali dates are to be proclaimed separately; management may add them.
create table public.be_finance_daily_holidays_v1 (
 holiday_date date primary key, label text not null, source_reference text not null, registered_by uuid, created_at timestamptz not null default now()
);
insert into public.be_finance_daily_holidays_v1(holiday_date,label,source_reference) values ('2026-12-25','Christmas Day','Myanmar MOIP announcement 22 Dec 2026');
insert into public.be_finance_daily_holidays_v1(holiday_date,label,source_reference) values
 ('2027-01-01','New Year','2027 State Gazette holiday list reported 31 Oct 2026'),
 ('2027-01-04','Independence Day','2027 State Gazette holiday list reported 31 Oct 2026'),
 ('2027-01-08','Kayin New Year','2027 State Gazette holiday list reported 31 Oct 2026'),
 ('2027-02-07','Chinese New Year','2027 State Gazette holiday list reported 31 Oct 2026'),
 ('2027-02-12','Union Day','2027 State Gazette holiday list reported 31 Oct 2026'),
 ('2027-03-01','Peasants Day','2027 State Gazette holiday list reported 31 Oct 2026'),
 ('2027-03-02','Peasants Day','2027 State Gazette holiday list reported 31 Oct 2026'),
 ('2027-03-22','Tabaung','2027 State Gazette holiday list reported 31 Oct 2026'),
 ('2027-03-27','Armed Forces Day','2027 State Gazette holiday list reported 31 Oct 2026'),
 ('2027-04-10','Thingyan/New Year','2027 State Gazette holiday list reported 31 Oct 2026'),
 ('2027-04-11','Thingyan/New Year','2027 State Gazette holiday list reported 31 Oct 2026'),
 ('2027-04-12','Thingyan/New Year','2027 State Gazette holiday list reported 31 Oct 2026'),
 ('2027-04-13','Thingyan/New Year','2027 State Gazette holiday list reported 31 Oct 2026'),
 ('2027-04-14','Thingyan/New Year','2027 State Gazette holiday list reported 31 Oct 2026'),
 ('2027-04-15','Thingyan/New Year','2027 State Gazette holiday list reported 31 Oct 2026'),
 ('2027-04-16','Thingyan/New Year','2027 State Gazette holiday list reported 31 Oct 2026'),
 ('2027-04-17','Thingyan/New Year','2027 State Gazette holiday list reported 31 Oct 2026'),
 ('2027-04-18','Thingyan/New Year','2027 State Gazette holiday list reported 31 Oct 2026'),
 ('2027-05-01','Labour Day','2027 State Gazette holiday list reported 31 Oct 2026'),
 ('2027-05-20','Kason','2027 State Gazette holiday list reported 31 Oct 2026'),
 ('2027-05-21','Kason','2027 State Gazette holiday list reported 31 Oct 2026'),
 ('2027-07-18','Waso','2027 State Gazette holiday list reported 31 Oct 2026'),
 ('2027-07-19','Martyrs Day','2027 State Gazette holiday list reported 31 Oct 2026'),
 ('2027-10-14','Thadingyut','2027 State Gazette holiday list reported 31 Oct 2026'),
 ('2027-10-15','Thadingyut','2027 State Gazette holiday list reported 31 Oct 2026'),
 ('2027-10-16','Thadingyut','2027 State Gazette holiday list reported 31 Oct 2026'),
 ('2027-11-13','Tazaungmone','2027 State Gazette holiday list reported 31 Oct 2026'),
 ('2027-11-22','National Victory Day','2027 State Gazette holiday list reported 31 Oct 2026'),
 ('2027-11-23','National Victory Day','2027 State Gazette holiday list reported 31 Oct 2026'),
 ('2027-12-25','Christmas Day','2027 State Gazette holiday list reported 31 Oct 2026'),
 ('2027-12-27','Kayin New Year','2027 State Gazette holiday list reported 31 Oct 2026'),
 ('2027-12-28','Kayin New Year','2027 State Gazette holiday list reported 31 Oct 2026');
create table public.be_finance_daily_task_catalog_v1 (
  task_code text primary key, position smallint not null unique,
  title_en text not null,title_my text not null, instructions_my text not null,
  source_label text not null
);
insert into public.be_finance_daily_task_catalog_v1 values
 ('cash_bank',1,'Cash & bank reconciliation','ငွေသားနှင့် ဘဏ်စာရင်းညှိနှိုင်းမှု','ငွေသားရေတွက်ချက်၊ ဘဏ်စာရင်းရှင်းတမ်းနှင့် GL စာရင်းကို တိုက်စစ်ပါ။ အထောက်အထားအမှတ်ရေးပါ။','Bank statement / cash count / GL'),
 ('cashier_cod',2,'COD and cashier intake','COD နှင့် ငွေလက်ခံစာရင်း','Way ID အလိုက် လက်ခံငွေ၊ COD နှင့် Wayplan ကို တိုက်စစ်ပြီး ကွာခြားချက်မှတ်ပါ။','Cashier Intake / COD Review'),
 ('provider',3,'Third-party provider receipts','ပြင်ပပို့ဆောင်သူ လက်ခံငွေ','Royal၊ DK၊ NPT နှင့် အခြားပို့ဆောင်သူစာရင်း၊ လက်ခံငွေအထောက်အထား စစ်ပါ။','Third-party Settlement'),
 ('merchant',4,'Merchant payments and outstanding','ကုန်သည်ပေးချေမှုနှင့် ပေးရန်ကျန်','ပေးချေမှုအမှန်၊ Way/Batch ခွဲဝေမှု၊ ကြိုထုတ်ငွေနှင့် ပေးရန်ကျန်စာရင်း စစ်ပါ။','Merchant Settlement / verified payment references'),
 ('journal',5,'Vouchers, expense and journal checks','Voucher၊ အသုံးစရိတ်နှင့် ဂျာနယ် စစ်ဆေးမှု','Voucher နှင့် GL ကို တိုက်စစ်ပြီး မှားယွင်းမှုရှိပါက အကြောင်းရင်းနှင့် အတည်ပြုလမ်းကြောင်းရေးပါ။','Posted GL / vouchers'),
 ('exceptions',6,'Financial exceptions and fee claims','ငွေကြေးကွာခြားချက်နှင့် ကြေးတောင်းခံမှု','မရှင်းလင်းသော COD၊ RTO/Prepaid ကြေး၊ အထောက်အထားမပြည့်စုံမှုကို စာရင်းသွင်းပါ။','Financial Closing / evidence register'),
 ('daily_report',7,'Daily reporting and handover','နေ့စဉ်အစီရင်ခံစာနှင့် လွှဲပြောင်းမှတ်တမ်း','နေ့စဉ်စာရင်းကို ပြုစု၍ အထောက်အထားစုစည်းပြီး တာဝန်ရှိသူထံ လွှဲပြောင်းပါ။','Finance Assignment Reports / report reference');
create table public.be_finance_daily_task_revisions_v1 (
  work_date date not null,task_code text not null references public.be_finance_daily_task_catalog_v1(task_code),
  revision integer not null check(revision>0),
  stage text not null check(stage in ('SUBMITTED','VERIFIED','RETURNED')),
  outcome text not null check(outcome in ('MATCHED','NO_ACTIVITY','EXCEPTION_OPEN','EXCEPTION_ESCALATED')),
  evidence_reference text not null check(length(btrim(evidence_reference)) between 3 and 500),
  remarks text not null check(length(remarks)<=2000),
  submitted_by uuid not null, actor_id uuid not null, created_at timestamptz not null default now(),
  primary key(work_date,task_code,revision)
);
create table public.be_finance_daily_reminder_log_v1 (
  work_date date not null, reminder_kind text not null check(reminder_kind in ('MORNING','DEADLINE')),
  created_at timestamptz not null default now(),primary key(work_date,reminder_kind)
);
alter table public.be_finance_daily_holidays_v1 enable row level security;
revoke all on public.be_finance_daily_holidays_v1 from public,anon,authenticated;
alter table public.be_finance_daily_control_config_v1 enable row level security;
alter table public.be_finance_daily_task_catalog_v1 enable row level security;
alter table public.be_finance_daily_task_revisions_v1 enable row level security;
alter table public.be_finance_daily_reminder_log_v1 enable row level security;
revoke all on public.be_finance_daily_control_config_v1,public.be_finance_daily_task_catalog_v1,public.be_finance_daily_task_revisions_v1,public.be_finance_daily_reminder_log_v1 from public,anon,authenticated;
-- Internal helpers are never exposed as anonymous RPCs.
create function private.be_finance_daily_staff_v1() returns boolean language sql stable security definer set search_path=pg_catalog,public as $$
 select auth.uid() is not null and public.be_accounting_current_role_v1() in ('finance','accountant','finance_user','finance_admin','finance_manager','finm','bil','ar','branch_finance','branch_accountant');
$$;
create function private.be_finance_daily_read_allowed_v1() returns boolean language sql stable security definer set search_path=pg_catalog,public as $$
 select auth.uid() is not null and (public.be_accounting_can_v1('finance_review') or public.be_accounting_can_v1('ledger_admin') or public.be_accounting_can_v1('finance_entry'));
$$;
create function private.be_finance_daily_latest_v1(p_day date) returns table(task_code text,revision integer,stage text,outcome text,evidence_reference text,remarks text,submitted_by uuid,actor_id uuid,created_at timestamptz) language sql stable security definer set search_path=pg_catalog,public as $$
 select distinct on(r.task_code) r.task_code,r.revision,r.stage,r.outcome,r.evidence_reference,r.remarks,r.submitted_by,r.actor_id,r.created_at
 from public.be_finance_daily_task_revisions_v1 r where r.work_date=p_day order by r.task_code,r.revision desc;
$$;
create function private.be_finance_daily_overdue_v1() returns table(work_date date,remaining integer) language sql stable security definer set search_path=pg_catalog,public as $$
 with cfg as (select c.*,(now() at time zone 'Asia/Yangon')::date as today,(now() at time zone 'Asia/Yangon')::time as local_time from public.be_finance_daily_control_config_v1 c where c.singleton),
 eligible as (select g::date as work_day from cfg cross join lateral generate_series(cfg.starts_on,cfg.today,interval '1 day') g
   where extract(isodow from g)::smallint=any(cfg.work_iso_days) and not exists(select 1 from public.be_finance_daily_holidays_v1 h where h.holiday_date=g::date)
     and (case cfg.block_mode when 'START_OF_DAY' then true when 'DUE_TIME' then g::date<cfg.today or cfg.local_time>=cfg.due_time else exists(select 1 from generate_series(g::date+1,cfg.today,interval '1 day') next_day where extract(isodow from next_day)::smallint=any(cfg.work_iso_days)) end)),
 latest as (select distinct on(r.work_date,r.task_code) r.work_date,r.task_code,r.stage,r.outcome from public.be_finance_daily_task_revisions_v1 r order by r.work_date,r.task_code,r.revision desc)
 select e.work_day, count(*) filter(where l.stage is distinct from 'VERIFIED' or l.outcome='EXCEPTION_OPEN')::int
 from eligible e cross join public.be_finance_daily_task_catalog_v1 t left join latest l on l.work_date=e.work_day and l.task_code=t.task_code
 group by e.work_day having count(*) filter(where l.stage is distinct from 'VERIFIED' or l.outcome='EXCEPTION_OPEN')>0;
$$;
create function public.be_finance_daily_status_v1(p_day date default null) returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare c public.be_finance_daily_control_config_v1%rowtype; today date:=(now() at time zone 'Asia/Yangon')::date; d date; oldest date; remaining int; tasks jsonb; workday boolean; optional boolean; holiday text;
begin
 if not private.be_finance_daily_read_allowed_v1() then raise exception 'FINANCE_DAILY_ACCESS_DENIED' using errcode='42501'; end if;
 select * into c from public.be_finance_daily_control_config_v1 where singleton;
 select min(o.work_date),coalesce(sum(o.remaining),0)::int into oldest,remaining from private.be_finance_daily_overdue_v1() o;
 d:=coalesce(p_day,oldest,today); if (d<c.starts_on and p_day is not null) or d>today then raise exception 'Select an active reporting date'; end if;
 select label into holiday from public.be_finance_daily_holidays_v1 where holiday_date=d;
 workday:=d>=c.starts_on; optional:=workday and (not(extract(isodow from d)::smallint=any(c.work_iso_days)) or holiday is not null);
 select jsonb_agg(jsonb_build_object('task_code',t.task_code,'title_en',t.title_en,'title_my',t.title_my,'instructions_my',t.instructions_my,'source_label',t.source_label,
   'revision',coalesce(l.revision,0),'stage',coalesce(l.stage,'PENDING'),'outcome',l.outcome,'evidence_reference',l.evidence_reference,'remarks',l.remarks,'submitted_by',l.submitted_by,'actor_id',l.actor_id,'created_at',l.created_at,
   'can_verify',coalesce(l.stage='SUBMITTED' and l.outcome<>'EXCEPTION_OPEN' and l.submitted_by<>auth.uid() and public.be_accounting_can_v1('finance_review'),false)) order by t.position) into tasks
 from public.be_finance_daily_task_catalog_v1 t left join private.be_finance_daily_latest_v1(d) l on l.task_code=t.task_code;
 return jsonb_build_object('ok',true,'today',today,'work_date',d,'starts_on',c.starts_on,'workday',workday,'optional',optional,'holiday',holiday,'can_manage_holidays',public.be_accounting_current_role_v1()='super_admin' or public.be_accounting_current_role_v1()='superadmin','due_time',c.due_time,'block_mode',c.block_mode,
 'oldest_overdue',oldest,'overdue_remaining',remaining,'blocked',c.gate_enabled and oldest is not null and private.be_finance_daily_staff_v1(),'tasks',coalesce(tasks,'[]'::jsonb),'can_submit',public.be_accounting_can_v1('finance_entry') or public.be_accounting_can_v1('ledger_admin'));
end; $$;
create function public.be_finance_daily_task_save_v1(p_day date,p_task text,p_action text,p_outcome text,p_reference text,p_remarks text,p_expected_revision integer) returns jsonb
language plpgsql security definer set search_path=pg_catalog,public as $$
declare c public.be_finance_daily_control_config_v1%rowtype; lastrow record; uid uuid:=auth.uid(); next_revision int; a text:=upper(btrim(coalesce(p_action,''))); outcome text:=upper(btrim(coalesce(p_outcome,''))); ref text:=btrim(coalesce(p_reference,'')); note text:=btrim(coalesce(p_remarks,''));
begin
 if not private.be_finance_daily_read_allowed_v1() then raise exception 'FINANCE_DAILY_ACCESS_DENIED' using errcode='42501'; end if;
 select * into c from public.be_finance_daily_control_config_v1 where singleton;
 if p_day is null or p_day<c.starts_on or p_day>(now() at time zone 'Asia/Yangon')::date then raise exception 'Not an active Finance workday'; end if;
 if not exists(select 1 from public.be_finance_daily_task_catalog_v1 where task_code=p_task) then raise exception 'Unknown Finance task'; end if;
 perform pg_advisory_xact_lock(hashtextextended('finance-daily:'||p_day::text||':'||p_task,0));
 select * into lastrow from private.be_finance_daily_latest_v1(p_day) where task_code=p_task;
 next_revision:=coalesce(lastrow.revision,0)+1;
 if p_expected_revision is distinct from next_revision-1 then raise exception 'Task changed; refresh and review latest revision' using errcode='40001'; end if;
 if lastrow.stage='VERIFIED' then raise exception 'Verified daily task is locked; retain the evidence and contact management for correction'; end if;
 if a='SUBMIT' then
  if not(public.be_accounting_can_v1('finance_entry') or public.be_accounting_can_v1('ledger_admin')) then raise exception 'FINANCE_ENTRY_REQUIRED' using errcode='42501'; end if;
  if outcome not in ('MATCHED','NO_ACTIVITY','EXCEPTION_OPEN','EXCEPTION_ESCALATED') or length(ref) not between 3 and 500 or length(note)>2000 or (outcome in ('NO_ACTIVITY','EXCEPTION_OPEN','EXCEPTION_ESCALATED') and length(note)<8) then raise exception 'Select a result, enter an evidence reference and explain zero activity or exceptions'; end if;
  insert into public.be_finance_daily_task_revisions_v1(work_date,task_code,revision,stage,outcome,evidence_reference,remarks,submitted_by,actor_id) values(p_day,p_task,next_revision,'SUBMITTED',outcome,ref,note,uid,uid);
 elsif a in ('VERIFY','RETURN') then
  if not public.be_accounting_can_v1('finance_review') or lastrow.stage is distinct from 'SUBMITTED' or lastrow.submitted_by=uid then raise exception 'INDEPENDENT_FINANCE_REVIEW_REQUIRED' using errcode='42501'; end if;
  if a='VERIFY' and lastrow.outcome='EXCEPTION_OPEN' then raise exception 'Open exception must be resolved or documented and escalated before verification'; end if;
  if length(note)<8 or length(note)>2000 then raise exception 'Enter a review remark (minimum eight characters)'; end if;
  insert into public.be_finance_daily_task_revisions_v1(work_date,task_code,revision,stage,outcome,evidence_reference,remarks,submitted_by,actor_id) values(p_day,p_task,next_revision,case when a='VERIFY' then 'VERIFIED' else 'RETURNED' end,lastrow.outcome,lastrow.evidence_reference,note,lastrow.submitted_by,uid);
 else raise exception 'Unknown review action'; end if;
 return public.be_finance_daily_status_v1(p_day);
end; $$;
-- One read-only daily snapshot. Counts/amounts do not certify bank evidence or book transactions.
create function public.be_finance_daily_sources_v1(p_day date) returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public,private as $$
declare outp jsonb; from_day date;
begin
 if not private.be_finance_daily_read_allowed_v1() then raise exception 'FINANCE_DAILY_ACCESS_DENIED' using errcode='42501'; end if;
 if p_day is null or p_day>(now() at time zone 'Asia/Yangon')::date then raise exception 'Invalid date'; end if;
 select max(g::date) into from_day from generate_series(p_day-60,p_day-1,interval '1 day') g cross join public.be_finance_daily_control_config_v1 c where c.singleton and extract(isodow from g)::smallint=any(c.work_iso_days) and not exists(select 1 from public.be_finance_daily_holidays_v1 h where h.holiday_date=g::date);
 from_day:=coalesce(from_day,p_day-1);
 select jsonb_build_object(
  'cashier_cod',jsonb_build_object('unavailable',true),
  'provider',jsonb_build_object('unavailable',true),
  'merchant',(select jsonb_build_object('records',count(*),'amount_mmk',sum(amount)) from public.be_finance_settlement_payments_v3 where payment_date between from_day and p_day-1 and status='CONFIRMED'),
  'journal',(select jsonb_build_object('records',count(*)) from public.be_journal_entries where accounting_date between from_day and p_day-1 and status='POSTED'),
  'basis','Read-only opening checklist: system records from previous Myanmar calendar date; not independent bank proof','source_date',p_day-1,'source_from',from_day) into outp;
 return outp;
end; $$;
-- Enforce only authenticated Finance staff. System/rider automation and Super Admin emergency authority remain independent.
create function private.be_finance_daily_guard_v1() returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare oldj jsonb:='{}';newj jsonb:=to_jsonb(new); hit boolean:=true; overdue date;
begin
 if not private.be_finance_daily_staff_v1() or not (select gate_enabled from public.be_finance_daily_control_config_v1 where singleton) then return new; end if;
 if tg_op='UPDATE' then oldj:=to_jsonb(old); end if;
 if tg_argv[0]='posted' then hit:=upper(coalesce(newj->>'status',''))='POSTED' and (tg_op='INSERT' or oldj->>'status' is distinct from newj->>'status');
 elsif tg_argv[0]='event' then hit:=upper(coalesce(newj->>'review_status','')) in ('APPROVED','POSTED') and (tg_op='INSERT' or oldj->>'review_status' is distinct from newj->>'review_status');
 elsif tg_argv[0]='cod' then hit:=upper(coalesce(newj->>'settlement_status','')) in ('SETTLED','FINANCE_SETTLED','CLEARED','CLOSED') and (tg_op='INSERT' or oldj->>'settlement_status' is distinct from newj->>'settlement_status' or oldj->>'settled_at' is distinct from newj->>'settled_at' or oldj->>'closed_at' is distinct from newj->>'closed_at' or oldj->>'settled_amount' is distinct from newj->>'settled_amount');
 elsif tg_argv[0]='field' then hit:=upper(coalesce(newj->>'status',''))='CLEARED' and oldj->>'status' is distinct from newj->>'status' or (oldj->'party_signatures'->'finance') is distinct from (newj->'party_signatures'->'finance');
 elsif tg_argv[0]='cod_review' then hit:=oldj->>'settlement_status' is distinct from newj->>'settlement_status' or oldj->>'cod_collected' is distinct from newj->>'cod_collected' or oldj->'metadata' is distinct from newj->'metadata'; end if;
 if hit then select min(work_date) into overdue from private.be_finance_daily_overdue_v1(); if overdue is not null then raise exception 'FINANCE_DAILY_TASKS_OVERDUE: Complete and independently verify the daily Finance checklist for % before this transaction.',overdue using errcode='P0001'; end if; end if;
 return new;
end; $$;
create trigger be_finance_daily_payment_guard before insert or update on public.be_finance_settlement_payments_v3 for each row execute function private.be_finance_daily_guard_v1('all');
create trigger be_finance_daily_batch_guard before insert or update on public.be_finance_settlement_batches_v3 for each row execute function private.be_finance_daily_guard_v1('all');
create trigger be_finance_daily_cod_guard before insert or update on public.be_finance_cod_settlements_v48 for each row execute function private.be_finance_daily_guard_v1('cod');
create trigger be_finance_daily_field_guard before update on public.be_field_finance_settlements_v1 for each row execute function private.be_finance_daily_guard_v1('field');
create trigger be_finance_daily_journal_guard before insert or update on public.be_journal_entries for each row execute function private.be_finance_daily_guard_v1('posted');
create trigger be_finance_daily_event_guard before insert or update on public.be_accounting_events for each row execute function private.be_finance_daily_guard_v1('event');
create trigger be_finance_daily_guard_v1 before insert or update on public.be_accounting_periods for each row execute function private.be_finance_daily_guard_v1('all');
create trigger be_finance_daily_guard_v1 before insert or update on public.be_finance_settlement_adjustments_v3 for each row execute function private.be_finance_daily_guard_v1('all');
create trigger be_finance_daily_guard_v1 before insert or update on public.be_finance_settlement_disputes_v3 for each row execute function private.be_finance_daily_guard_v1('all');
create trigger be_finance_daily_guard_v1 before insert or update on public.be_finance_predispatch_reviews_v1 for each row execute function private.be_finance_daily_guard_v1('all');
create trigger be_finance_daily_guard_v1 before insert or update on public.payment_approvals for each row execute function private.be_finance_daily_guard_v1('all');
create trigger be_finance_daily_guard_v1 before insert or update on public.journal_vouchers for each row execute function private.be_finance_daily_guard_v1('all');
create trigger be_finance_daily_guard_v1 before insert or update on public.cash_vouchers for each row execute function private.be_finance_daily_guard_v1('all');
create trigger be_finance_daily_guard_v1 before insert or update on private.be_merchant_settlement_receipts_v200 for each row execute function private.be_finance_daily_guard_v1('all');
-- Daily notifications are targeted to Finance only and deduplicated by date + reminder stage.
create function private.be_finance_daily_reminder_v1(p_kind text) returns void language plpgsql security definer set search_path=pg_catalog,public as $$
declare c public.be_finance_daily_control_config_v1%rowtype; d date:=(now() at time zone 'Asia/Yangon')::date; left_today int; overdue int; ok boolean;
begin
 select * into c from public.be_finance_daily_control_config_v1 where singleton;
 if not c.gate_enabled or p_kind not in ('MORNING','DEADLINE') or d<c.starts_on or not(extract(isodow from d)::smallint=any(c.work_iso_days)) or exists(select 1 from public.be_finance_daily_holidays_v1 where holiday_date=d) then return; end if;
 select count(*)::int into left_today from public.be_finance_daily_task_catalog_v1 t left join private.be_finance_daily_latest_v1(d) l on l.task_code=t.task_code where l.stage is distinct from 'VERIFIED' or l.outcome='EXCEPTION_OPEN';
 select coalesce(sum(remaining),0)::int into overdue from private.be_finance_daily_overdue_v1();
 if left_today=0 and overdue=0 then return; end if;
 insert into public.be_finance_daily_reminder_log_v1(work_date,reminder_kind) values(d,p_kind) on conflict do nothing; if not found then return; end if;
 -- No external notification service in UAT: authenticated screens show reminders.
 null;
end; $$;
revoke all on function private.be_finance_daily_staff_v1(),private.be_finance_daily_read_allowed_v1(),private.be_finance_daily_latest_v1(date),private.be_finance_daily_overdue_v1(),private.be_finance_daily_guard_v1(),private.be_finance_daily_reminder_v1(text) from public,anon,authenticated;
revoke all on function public.be_finance_daily_status_v1(date),public.be_finance_daily_task_save_v1(date,text,text,text,text,text,integer),public.be_finance_daily_sources_v1(date) from public,anon,authenticated;
grant execute on function public.be_finance_daily_status_v1(date),public.be_finance_daily_task_save_v1(date,text,text,text,text,text,integer),public.be_finance_daily_sources_v1(date) to authenticated;
create function public.be_finance_daily_add_holiday_v1(p_day date,p_label text,p_source text) returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if auth.uid() is null or public.be_accounting_current_role_v1() not in ('super_admin','superadmin') then raise exception 'SUPER_ADMIN_REQUIRED' using errcode='42501'; end if;
 if p_day is null or p_day<(now() at time zone 'Asia/Yangon')::date or length(btrim(coalesce(p_label,''))) not between 3 and 150 or length(btrim(coalesce(p_source,''))) not between 8 and 500 then raise exception 'Enter a current or future holiday and the official gazette reference'; end if;
 insert into public.be_finance_daily_holidays_v1(holiday_date,label,source_reference,registered_by) values(p_day,btrim(p_label),btrim(p_source),auth.uid());
 return jsonb_build_object('ok',true);
end; $$;
revoke all on function public.be_finance_daily_add_holiday_v1(date,text,text) from public,anon,authenticated;
grant execute on function public.be_finance_daily_add_holiday_v1(date,text,text) to authenticated;
-- UTC 17:30 and 10:35 equal midnight and 17:05 Myanmar (+06:30).

-- Finance daily control only. No transaction or historical record is rewritten.
-- The date labeled D begins D 00:01:00 and ends at the following 00:01:00 (exclusive),
-- so the entire 00:00 minute belongs to the prior Finance business day.
create function private.be_finance_daily_business_date_v2(p_at timestamptz)
returns date language sql immutable strict security invoker set search_path=pg_catalog as $$
 select ((p_at at time zone 'Asia/Yangon') - interval '1 minute')::date;
$$;
create function private.be_finance_daily_window_start_v2(p_day date)
returns timestamptz language sql immutable strict security invoker set search_path=pg_catalog as $$
 select (p_day::timestamp + interval '1 minute') at time zone 'Asia/Yangon';
$$;
revoke all on function private.be_finance_daily_business_date_v2(timestamptz),private.be_finance_daily_window_start_v2(date) from public,anon,authenticated;

create or replace function private.be_finance_daily_overdue_v1() returns table(work_date date,remaining integer) language sql stable security definer set search_path=pg_catalog,public as $$
 with cfg as (select c.*,private.be_finance_daily_business_date_v2(now()) as today,case when (now() at time zone 'Asia/Yangon')::time < time '00:01' then time '24:00' else (now() at time zone 'Asia/Yangon')::time end as local_time from public.be_finance_daily_control_config_v1 c where c.singleton),
 eligible as (select g::date as work_day from cfg cross join lateral generate_series(cfg.starts_on,cfg.today,interval '1 day') g
   where extract(isodow from g)::smallint=any(cfg.work_iso_days) and not exists(select 1 from public.be_finance_daily_holidays_v1 h where h.holiday_date=g::date)
     and (case cfg.block_mode when 'START_OF_DAY' then true when 'DUE_TIME' then g::date<cfg.today or cfg.local_time>=cfg.due_time else exists(select 1 from generate_series(g::date+1,cfg.today,interval '1 day') next_day where extract(isodow from next_day)::smallint=any(cfg.work_iso_days) and not exists(select 1 from public.be_finance_daily_holidays_v1 h where h.holiday_date=next_day::date)) end)),
 latest as (select distinct on(r.work_date,r.task_code) r.work_date,r.task_code,r.stage,r.outcome from public.be_finance_daily_task_revisions_v1 r order by r.work_date,r.task_code,r.revision desc)
 select e.work_day, count(*) filter(where l.stage is distinct from 'VERIFIED' or l.outcome='EXCEPTION_OPEN')::int
 from eligible e cross join public.be_finance_daily_task_catalog_v1 t left join latest l on l.work_date=e.work_day and l.task_code=t.task_code
 group by e.work_day having count(*) filter(where l.stage is distinct from 'VERIFIED' or l.outcome='EXCEPTION_OPEN')>0;
$$;

create or replace function public.be_finance_daily_status_v1(p_day date default null) returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare c public.be_finance_daily_control_config_v1%rowtype; today date:=private.be_finance_daily_business_date_v2(now()); d date; oldest date; remaining int; tasks jsonb; workday boolean; optional boolean; holiday text;
begin
 if not private.be_finance_daily_read_allowed_v1() then raise exception 'FINANCE_DAILY_ACCESS_DENIED' using errcode='42501'; end if;
 select * into c from public.be_finance_daily_control_config_v1 where singleton;
 select min(o.work_date),coalesce(sum(o.remaining),0)::int into oldest,remaining from private.be_finance_daily_overdue_v1() o;
 d:=coalesce(p_day,oldest,today); if (d<c.starts_on and p_day is not null) or d>today then raise exception 'Select an active reporting date'; end if;
 select label into holiday from public.be_finance_daily_holidays_v1 where holiday_date=d;
 workday:=d>=c.starts_on; optional:=workday and (not(extract(isodow from d)::smallint=any(c.work_iso_days)) or holiday is not null);
 select jsonb_agg(jsonb_build_object('task_code',t.task_code,'title_en',t.title_en,'title_my',t.title_my,'instructions_my',t.instructions_my,'source_label',t.source_label,
   'revision',coalesce(l.revision,0),'stage',coalesce(l.stage,'PENDING'),'outcome',l.outcome,'evidence_reference',l.evidence_reference,'remarks',l.remarks,'submitted_by',l.submitted_by,'actor_id',l.actor_id,'created_at',l.created_at,
   'can_verify',coalesce(l.stage='SUBMITTED' and l.outcome<>'EXCEPTION_OPEN' and l.submitted_by<>auth.uid() and public.be_accounting_can_v1('finance_review'),false)) order by t.position) into tasks
 from public.be_finance_daily_task_catalog_v1 t left join private.be_finance_daily_latest_v1(d) l on l.task_code=t.task_code;
 return jsonb_build_object('ok',true,'today',today,'business_day_start','00:01','business_day_end','00:00','business_timezone','Asia/Yangon','work_date',d,'starts_on',c.starts_on,'workday',workday,'optional',optional,'holiday',holiday,'can_manage_holidays',public.be_accounting_current_role_v1()='super_admin' or public.be_accounting_current_role_v1()='superadmin','due_time',c.due_time,'block_mode',c.block_mode,
 'oldest_overdue',oldest,'overdue_remaining',remaining,'blocked',c.gate_enabled and oldest is not null and private.be_finance_daily_staff_v1(),'tasks',coalesce(tasks,'[]'::jsonb),'can_submit',public.be_accounting_can_v1('finance_entry') or public.be_accounting_can_v1('ledger_admin'));
end; $$;

create or replace function public.be_finance_daily_task_save_v1(p_day date,p_task text,p_action text,p_outcome text,p_reference text,p_remarks text,p_expected_revision integer) returns jsonb
language plpgsql security definer set search_path=pg_catalog,public as $$
declare c public.be_finance_daily_control_config_v1%rowtype; lastrow record; uid uuid:=auth.uid(); next_revision int; a text:=upper(btrim(coalesce(p_action,''))); outcome text:=upper(btrim(coalesce(p_outcome,''))); ref text:=btrim(coalesce(p_reference,'')); note text:=btrim(coalesce(p_remarks,''));
begin
 if not private.be_finance_daily_read_allowed_v1() then raise exception 'FINANCE_DAILY_ACCESS_DENIED' using errcode='42501'; end if;
 select * into c from public.be_finance_daily_control_config_v1 where singleton;
 if p_day is null or p_day<c.starts_on or p_day>private.be_finance_daily_business_date_v2(now()) then raise exception 'Not an active Finance workday'; end if;
 if not exists(select 1 from public.be_finance_daily_task_catalog_v1 where task_code=p_task) then raise exception 'Unknown Finance task'; end if;
 perform pg_advisory_xact_lock(hashtextextended('finance-daily:'||p_day::text||':'||p_task,0));
 select * into lastrow from private.be_finance_daily_latest_v1(p_day) where task_code=p_task;
 next_revision:=coalesce(lastrow.revision,0)+1;
 if p_expected_revision is distinct from next_revision-1 then raise exception 'Task changed; refresh and review latest revision' using errcode='40001'; end if;
 if lastrow.stage='VERIFIED' then raise exception 'Verified daily task is locked; retain the evidence and contact management for correction'; end if;
 if a='SUBMIT' then
  if not(public.be_accounting_can_v1('finance_entry') or public.be_accounting_can_v1('ledger_admin')) then raise exception 'FINANCE_ENTRY_REQUIRED' using errcode='42501'; end if;
  if outcome not in ('MATCHED','NO_ACTIVITY','EXCEPTION_OPEN','EXCEPTION_ESCALATED') or length(ref) not between 3 and 500 or length(note)>2000 or (outcome in ('NO_ACTIVITY','EXCEPTION_OPEN','EXCEPTION_ESCALATED') and length(note)<8) then raise exception 'Select a result, enter an evidence reference and explain zero activity or exceptions'; end if;
  insert into public.be_finance_daily_task_revisions_v1(work_date,task_code,revision,stage,outcome,evidence_reference,remarks,submitted_by,actor_id) values(p_day,p_task,next_revision,'SUBMITTED',outcome,ref,note,uid,uid);
 elsif a in ('VERIFY','RETURN') then
  if not public.be_accounting_can_v1('finance_review') or lastrow.stage is distinct from 'SUBMITTED' or lastrow.submitted_by=uid then raise exception 'INDEPENDENT_FINANCE_REVIEW_REQUIRED' using errcode='42501'; end if;
  if a='VERIFY' and lastrow.outcome='EXCEPTION_OPEN' then raise exception 'Open exception must be resolved or documented and escalated before verification'; end if;
  if length(note)<8 or length(note)>2000 then raise exception 'Enter a review remark (minimum eight characters)'; end if;
  insert into public.be_finance_daily_task_revisions_v1(work_date,task_code,revision,stage,outcome,evidence_reference,remarks,submitted_by,actor_id) values(p_day,p_task,next_revision,case when a='VERIFY' then 'VERIFIED' else 'RETURNED' end,lastrow.outcome,lastrow.evidence_reference,note,lastrow.submitted_by,uid);
 else raise exception 'Unknown review action'; end if;
 return public.be_finance_daily_status_v1(p_day);
end; $$;

create or replace function public.be_finance_daily_sources_v1(p_day date) returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public,private as $$
declare outp jsonb; from_day date;
begin
 if not private.be_finance_daily_read_allowed_v1() then raise exception 'FINANCE_DAILY_ACCESS_DENIED' using errcode='42501'; end if;
 if p_day is null or p_day>private.be_finance_daily_business_date_v2(now()) then raise exception 'Invalid date'; end if;
 select max(g::date) into from_day from generate_series(p_day-60,p_day-1,interval '1 day') g cross join public.be_finance_daily_control_config_v1 c where c.singleton and extract(isodow from g)::smallint=any(c.work_iso_days) and not exists(select 1 from public.be_finance_daily_holidays_v1 h where h.holiday_date=g::date);
 from_day:=coalesce(from_day,p_day-1);
 select jsonb_build_object(
  'cashier_cod',jsonb_build_object('unavailable',true),
  'provider',jsonb_build_object('unavailable',true),
  'merchant',(select jsonb_build_object('records',count(*),'amount_mmk',sum(amount)) from public.be_finance_settlement_payments_v3 where payment_date between from_day and p_day-1 and status='CONFIRMED'),
  'journal',(select jsonb_build_object('records',count(*)) from public.be_journal_entries where accounting_date between from_day and p_day-1 and status='POSTED'),
  'basis','Read-only opening checklist: date-keyed records retain their recorded accounting dates; provider timestamps use the 00:01 Myanmar business boundary. Not independent bank proof.','source_date',p_day-1,'source_from',from_day,'timestamp_window_start',private.be_finance_daily_window_start_v2(from_day),'timestamp_window_end_exclusive',private.be_finance_daily_window_start_v2(p_day)) into outp;
 return outp;
end; $$;

create or replace function private.be_finance_daily_reminder_v1(p_kind text) returns void language plpgsql security definer set search_path=pg_catalog,public as $$
declare c public.be_finance_daily_control_config_v1%rowtype; d date:=private.be_finance_daily_business_date_v2(now()); left_today int; overdue int; ok boolean;
begin
 select * into c from public.be_finance_daily_control_config_v1 where singleton;
 if not c.gate_enabled or p_kind not in ('MORNING','DEADLINE') or d<c.starts_on or not(extract(isodow from d)::smallint=any(c.work_iso_days)) or exists(select 1 from public.be_finance_daily_holidays_v1 where holiday_date=d) then return; end if;
 select count(*)::int into left_today from public.be_finance_daily_task_catalog_v1 t left join private.be_finance_daily_latest_v1(d) l on l.task_code=t.task_code where l.stage is distinct from 'VERIFIED' or l.outcome='EXCEPTION_OPEN';
 select coalesce(sum(remaining),0)::int into overdue from private.be_finance_daily_overdue_v1();
 if left_today=0 and overdue=0 then return; end if;
 insert into public.be_finance_daily_reminder_log_v1(work_date,reminder_kind) values(d,p_kind) on conflict do nothing; if not found then return; end if;
 -- No external notification service in UAT: authenticated screens show reminders.
 null;
end; $$;

create or replace function public.be_finance_daily_add_holiday_v1(p_day date,p_label text,p_source text) returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if auth.uid() is null or public.be_accounting_current_role_v1() not in ('super_admin','superadmin') then raise exception 'SUPER_ADMIN_REQUIRED' using errcode='42501'; end if;
 if p_day is null or p_day<private.be_finance_daily_business_date_v2(now()) or length(btrim(coalesce(p_label,''))) not between 3 and 150 or length(btrim(coalesce(p_source,''))) not between 8 and 500 then raise exception 'Enter a current or future holiday and the official gazette reference'; end if;
 insert into public.be_finance_daily_holidays_v1(holiday_date,label,source_reference,registered_by) values(p_day,btrim(p_label),btrim(p_source),auth.uid());
 return jsonb_build_object('ok',true);
end; $$;

-- Replace the schedule of the existing named job, not a second reminder.
-- 17:31 UTC = 00:01 on the following Myanmar day. The 17:05 MMT reminder stays unchanged.
