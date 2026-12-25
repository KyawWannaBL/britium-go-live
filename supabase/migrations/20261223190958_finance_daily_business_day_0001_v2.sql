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
  'cashier_cod',(select jsonb_build_object('records',count(*),'amount_mmk',sum(cashier_actual_mmk)) from public.be_finance_cashier_way_receipts_v1 where work_date between from_day and p_day-1),
  'provider',(select jsonb_build_object('records',count(*),'amount_mmk',sum(received_cod_mmk)) from private.be_third_party_way_settlements where confirmed_at>=private.be_finance_daily_window_start_v2(from_day) and confirmed_at<private.be_finance_daily_window_start_v2(p_day)),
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
 ok:=public.be_emit_notification_v39('finance_daily_assignment:'||d::text||':'||p_kind,'FINANCE_DAILY_TASK','finance',null,'Finance daily tasks / နေ့စဉ် ဘဏ္ဍာရေးတာဝန်',format('Finance Daily Tasks: %s tasks remaining today, %s overdue tasks. Open Finance Assignment Reports. Business day starts 00:01 Myanmar time. Complete the opening checklist before any Finance action. Reminder deadline %s Myanmar time.',left_today,overdue,to_char(c.due_time,'HH24:MI')),jsonb_build_object('route','/finance?tab=assignment','work_date',d,'overdue',overdue,'remaining',left_today));
 if not ok then raise exception 'Finance daily notification could not be registered'; end if;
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
select cron.schedule('britium-finance-daily-morning-v1','31 17 * * *',$job$select private.be_finance_daily_reminder_v1('MORNING')$job$);
