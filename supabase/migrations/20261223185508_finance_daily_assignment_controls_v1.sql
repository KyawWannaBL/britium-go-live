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
insert into public.be_finance_daily_control_config_v1(starts_on) values ((now() at time zone 'Asia/Yangon')::date+1);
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
  'cashier_cod',(select jsonb_build_object('records',count(*),'amount_mmk',sum(cashier_actual_mmk)) from public.be_finance_cashier_way_receipts_v1 where work_date between from_day and p_day-1),
  'provider',(select jsonb_build_object('records',count(*),'amount_mmk',sum(received_cod_mmk)) from private.be_third_party_way_settlements where confirmed_at>=from_day::timestamp at time zone 'Asia/Yangon' and confirmed_at<p_day::timestamp at time zone 'Asia/Yangon'),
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
create trigger be_finance_daily_cashier_guard before insert or update on public.be_finance_cashier_way_receipts_v1 for each row execute function private.be_finance_daily_guard_v1('all');
create trigger be_finance_daily_payment_guard before insert or update on public.be_finance_settlement_payments_v3 for each row execute function private.be_finance_daily_guard_v1('all');
create trigger be_finance_daily_batch_guard before insert or update on public.be_finance_settlement_batches_v3 for each row execute function private.be_finance_daily_guard_v1('all');
create trigger be_finance_daily_payout_guard before insert or update on public.be_party_wallet_payouts_v193 for each row execute function private.be_finance_daily_guard_v1('all');
create trigger be_finance_daily_third_party_guard before insert or update on private.be_third_party_way_settlements for each row execute function private.be_finance_daily_guard_v1('all');
create trigger be_finance_daily_cod_guard before insert or update on public.be_finance_cod_settlements_v48 for each row execute function private.be_finance_daily_guard_v1('cod');
create trigger be_finance_daily_legacy_cod_guard before insert or update on public.be_cod_settlements for each row execute function private.be_finance_daily_guard_v1('cod');
create trigger be_finance_daily_legacy_financial_guard before insert or update on public.be_financial_settlements for each row execute function private.be_finance_daily_guard_v1('cod');
create trigger be_finance_daily_wayplan_review_guard before update on public.be_wayplan_cod_settlements for each row execute function private.be_finance_daily_guard_v1('cod_review');
create trigger be_finance_daily_field_guard before update on public.be_field_finance_settlements_v1 for each row execute function private.be_finance_daily_guard_v1('field');
create trigger be_finance_daily_journal_guard before insert or update on public.be_journal_entries for each row execute function private.be_finance_daily_guard_v1('posted');
create trigger be_finance_daily_legacy_journal_guard before insert on public.be_finance_journal_entries for each row execute function private.be_finance_daily_guard_v1('all');
create trigger be_finance_daily_event_guard before insert or update on public.be_accounting_events for each row execute function private.be_finance_daily_guard_v1('event');
create trigger be_finance_daily_weight_guard before insert on public.be_weight_finance_decisions_v2 for each row execute function private.be_finance_daily_guard_v1('all');
create trigger be_finance_daily_corporate_guard before insert on public.be_corporate_service_finance_review_events_v1 for each row execute function private.be_finance_daily_guard_v1('all');
create trigger be_finance_daily_guard_v1 before insert or update on public.be_accounting_manual_journal_drafts_v1 for each row execute function private.be_finance_daily_guard_v1('all');
create trigger be_finance_daily_guard_v1 before insert or update on public.be_accounting_periods for each row execute function private.be_finance_daily_guard_v1('all');
create trigger be_finance_daily_guard_v1 before insert or update on public.be_finance_settlement_adjustments_v3 for each row execute function private.be_finance_daily_guard_v1('all');
create trigger be_finance_daily_guard_v1 before insert or update on public.be_finance_settlement_disputes_v3 for each row execute function private.be_finance_daily_guard_v1('all');
create trigger be_finance_daily_guard_v1 before insert or update on public.be_branch_finance_transactions for each row execute function private.be_finance_daily_guard_v1('all');
create trigger be_finance_daily_guard_v1 before insert or update on public.be_finance_predispatch_reviews_v1 for each row execute function private.be_finance_daily_guard_v1('all');
create trigger be_finance_daily_guard_v1 before insert or update on public.be_finance_post_payment_adjustment_disbursements_v1 for each row execute function private.be_finance_daily_guard_v1('all');
create trigger be_finance_daily_guard_v1 before insert or update on public.payment_approvals for each row execute function private.be_finance_daily_guard_v1('all');
create trigger be_finance_daily_guard_v1 before insert or update on public.journal_vouchers for each row execute function private.be_finance_daily_guard_v1('all');
create trigger be_finance_daily_guard_v1 before insert or update on public.cash_vouchers for each row execute function private.be_finance_daily_guard_v1('all');
create trigger be_finance_daily_guard_v1 before insert or update on public.be_finance_cash_handovers for each row execute function private.be_finance_daily_guard_v1('all');
create trigger be_finance_daily_guard_v1 before insert or update on public.be_finance_merchant_remittances for each row execute function private.be_finance_daily_guard_v1('all');
create trigger be_finance_daily_guard_v1 before insert or update on private.be_merchant_settlement_receipts_v200 for each row execute function private.be_finance_daily_guard_v1('all');
create trigger be_finance_daily_guard_v1 before insert or update on public.be_workforce_commission_finance_reviews_v210 for each row execute function private.be_finance_daily_guard_v1('all');
create trigger be_finance_daily_guard_v1 before insert or update on private.be_ground_settlement_confirmations_v1 for each row execute function private.be_finance_daily_guard_v1('all');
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
 ok:=public.be_emit_notification_v39('finance_daily_assignment:'||d::text||':'||p_kind,'FINANCE_DAILY_TASK','finance',null,'Finance daily tasks / နေ့စဉ် ဘဏ္ဍာရေးတာဝန်',format('Finance Daily Tasks: %s tasks remaining today, %s overdue tasks. Open Finance Assignment Reports. Complete the opening checklist before any Finance action. Reminder deadline %s Myanmar time.',left_today,overdue,to_char(c.due_time,'HH24:MI')),jsonb_build_object('route','/finance?tab=assignment','work_date',d,'overdue',overdue,'remaining',left_today));
 if not ok then raise exception 'Finance daily notification could not be registered'; end if;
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
select cron.schedule('britium-finance-daily-morning-v1','30 17 * * *',$job$select private.be_finance_daily_reminder_v1('MORNING')$job$);
select cron.schedule('britium-finance-daily-deadline-v1','35 10 * * *',$job$select private.be_finance_daily_reminder_v1('DEADLINE')$job$);
