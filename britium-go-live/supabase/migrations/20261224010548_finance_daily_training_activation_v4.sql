-- Non-blocking Finance onboarding; the mandatory gate is activated only by an authorized Super Admin.
-- Training evidence, payment approvals, parcel records, merchant payments and ledgers are unchanged.
alter table public.be_finance_daily_control_config_v1 add column enforcement_starts_on date;
-- Preserve catalogue availability and every existing revision. No past training date becomes mandatory.
update public.be_finance_daily_control_config_v1 set gate_enabled=false, starts_on=least(starts_on,private.be_finance_daily_business_date_v2(now())), enforcement_starts_on=null where singleton;
alter table public.be_finance_daily_control_config_v1 add constraint be_finance_daily_activation_start_v4 check ((not gate_enabled and enforcement_starts_on is null) or (gate_enabled and enforcement_starts_on is not null and enforcement_starts_on>=starts_on));
create table private.be_finance_daily_activation_audit_v4 (
  id bigint generated always as identity primary key,
  effective_date date not null,
  activated_by uuid not null,
  reason text not null check (length(btrim(reason)) between 8 and 500),
  recorded_at timestamptz not null default now()
);
alter table private.be_finance_daily_activation_audit_v4 enable row level security;
revoke all on private.be_finance_daily_activation_audit_v4 from public,anon,authenticated;
create function private.be_finance_daily_can_activate_v4() returns boolean
language sql stable security definer set search_path=pg_catalog,public as $$
 select auth.uid() is not null and coalesce(public.be_accounting_current_role_v1(),'') in ('super_admin','superadmin')
 and exists(select 1 from public.be_user_account_registry r where r.auth_user_id=auth.uid() and coalesce(r.active,false)
 and lower(replace(coalesce(r.role::text,''),'-','_')) in ('super_admin','superadmin'));
$$;
revoke all on function private.be_finance_daily_can_activate_v4() from public,anon,authenticated;
create or replace function private.be_finance_daily_overdue_v1() returns table(work_date date,remaining integer) language sql stable security definer set search_path=pg_catalog,public as $$
 with cfg as (select c.*,private.be_finance_daily_business_date_v2(now()) as today,case when (now() at time zone 'Asia/Yangon')::time < time '00:01' then time '24:00' else (now() at time zone 'Asia/Yangon')::time end as local_time from public.be_finance_daily_control_config_v1 c where c.singleton and c.gate_enabled and c.enforcement_starts_on is not null),
 eligible as (select g::date as work_day from cfg cross join lateral generate_series(cfg.enforcement_starts_on,cfg.today,interval '1 day') g
   where extract(isodow from g)::smallint=any(cfg.work_iso_days) and not exists(select 1 from public.be_finance_daily_holidays_v1 h where h.holiday_date=g::date)
     and (case cfg.block_mode when 'START_OF_DAY' then true when 'DUE_TIME' then g::date<cfg.today or cfg.local_time>=cfg.due_time else exists(select 1 from generate_series(g::date+1,cfg.today,interval '1 day') next_day where extract(isodow from next_day)::smallint=any(cfg.work_iso_days) and not exists(select 1 from public.be_finance_daily_holidays_v1 h where h.holiday_date=next_day::date)) end)),
 latest as (select distinct on(r.work_date,r.task_code) r.work_date,r.task_code,r.stage,r.outcome from public.be_finance_daily_task_revisions_v1 r order by r.work_date,r.task_code,r.revision desc)
 select e.work_day, count(*) filter(where l.stage is distinct from 'VERIFIED' or l.outcome='EXCEPTION_OPEN')::int
 from eligible e cross join public.be_finance_daily_task_catalog_v1 t left join latest l on l.work_date=e.work_day and l.task_code=t.task_code
 group by e.work_day having count(*) filter(where l.stage is distinct from 'VERIFIED' or l.outcome='EXCEPTION_OPEN')>0;
$$;
create or replace function public.be_finance_daily_status_v1(p_day date default null) returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare c public.be_finance_daily_control_config_v1%rowtype; today date:=private.be_finance_daily_business_date_v2(now()); d date; oldest date; remaining int; tasks jsonb; workday boolean; optional boolean; holiday text; next_workday date;
begin
 if not private.be_finance_daily_read_allowed_v1() then raise exception 'FINANCE_DAILY_ACCESS_DENIED' using errcode='42501'; end if;
 select * into c from public.be_finance_daily_control_config_v1 where singleton;
 select min(g::date) into next_workday from generate_series(today+1,today+60,interval '1 day') g where extract(isodow from g)::smallint=any(c.work_iso_days) and not exists(select 1 from public.be_finance_daily_holidays_v1 h where h.holiday_date=g::date);
 select min(o.work_date),coalesce(sum(o.remaining),0)::int into oldest,remaining from private.be_finance_daily_overdue_v1() o;
 d:=coalesce(p_day,oldest,today); if (d<c.starts_on and p_day is not null) or d>today then raise exception 'Select an active reporting date'; end if;
 select label into holiday from public.be_finance_daily_holidays_v1 where holiday_date=d;
 workday:=d>=c.starts_on; optional:=workday and (not(extract(isodow from d)::smallint=any(c.work_iso_days)) or holiday is not null);
 select jsonb_agg(jsonb_build_object('task_code',t.task_code,'title_en',t.title_en,'title_my',t.title_my,'instructions_my',t.instructions_my,'source_label',t.source_label,
   'revision',coalesce(l.revision,0),'stage',coalesce(l.stage,'PENDING'),'outcome',l.outcome,'evidence_reference',l.evidence_reference,'remarks',l.remarks,'submitted_by',l.submitted_by,'actor_id',l.actor_id,'created_at',l.created_at,
   'can_verify',coalesce(l.stage='SUBMITTED' and l.outcome<>'EXCEPTION_OPEN' and l.submitted_by<>auth.uid() and public.be_accounting_can_v1('finance_review'),false)) order by t.position) into tasks
 from public.be_finance_daily_task_catalog_v1 t left join private.be_finance_daily_latest_v1(d) l on l.task_code=t.task_code;
 return jsonb_build_object('ok',true,'today',today,'business_day_start','00:01','business_day_end','00:00','business_timezone','Asia/Yangon','work_date',d,'starts_on',c.starts_on,'workday',workday,'optional',optional,'holiday',holiday,'can_manage_holidays',public.be_accounting_current_role_v1()='super_admin' or public.be_accounting_current_role_v1()='superadmin','due_time',c.due_time,'block_mode',c.block_mode,
 'gate_enabled',c.gate_enabled,'enforcement_starts_on',c.enforcement_starts_on,'enforcement_mode',case when not c.gate_enabled then 'TRAINING' when today<c.enforcement_starts_on then 'SCHEDULED' else 'ACTIVE' end,'next_enforcement_date',next_workday,'can_activate_enforcement',private.be_finance_daily_can_activate_v4(),'enforcement_required',c.gate_enabled and d>=c.enforcement_starts_on and not optional,'oldest_overdue',oldest,'overdue_remaining',remaining,'blocked',c.gate_enabled and oldest is not null and private.be_finance_daily_staff_v1(),'tasks',coalesce(tasks,'[]'::jsonb),'can_submit',public.be_accounting_can_v1('finance_entry') or public.be_accounting_can_v1('ledger_admin'));
end; $$;
create or replace function private.be_finance_daily_reminder_v1(p_kind text) returns void language plpgsql security definer set search_path=pg_catalog,public as $$
declare c public.be_finance_daily_control_config_v1%rowtype; d date:=private.be_finance_daily_business_date_v2(now()); left_today int; overdue int; ok boolean;
begin
 select * into c from public.be_finance_daily_control_config_v1 where singleton;
 if not c.gate_enabled or p_kind not in ('MORNING','DEADLINE') or c.enforcement_starts_on is null or d<c.enforcement_starts_on or not(extract(isodow from d)::smallint=any(c.work_iso_days)) or exists(select 1 from public.be_finance_daily_holidays_v1 where holiday_date=d) then return; end if;
 select count(*)::int into left_today from public.be_finance_daily_task_catalog_v1 t left join private.be_finance_daily_latest_v1(d) l on l.task_code=t.task_code where l.stage is distinct from 'VERIFIED' or l.outcome='EXCEPTION_OPEN';
 select coalesce(sum(remaining),0)::int into overdue from private.be_finance_daily_overdue_v1();
 if left_today=0 and overdue=0 then return; end if;
 insert into public.be_finance_daily_reminder_log_v1(work_date,reminder_kind) values(d,p_kind) on conflict do nothing; if not found then return; end if;
 ok:=public.be_emit_notification_v39('finance_daily_assignment:'||d::text||':'||p_kind,'FINANCE_DAILY_TASK','finance',null,'Finance daily tasks / နေ့စဉ် ဘဏ္ဍာရေးတာဝန်',format('Finance Daily Tasks: %s tasks remaining today, %s overdue tasks. Open Finance Assignment Reports. Business day starts 00:01 Myanmar time. Complete the opening checklist before any Finance action. Reminder deadline %s Myanmar time.',left_today,overdue,to_char(c.due_time,'HH24:MI')),jsonb_build_object('route','/finance?tab=assignment','work_date',d,'overdue',overdue,'remaining',left_today));
 if not ok then raise exception 'Finance daily notification could not be registered'; end if;
end; $$;
create function public.be_finance_daily_activate_enforcement_v4(p_start_date date,p_reason text)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare c public.be_finance_daily_control_config_v1%rowtype; d date:=private.be_finance_daily_business_date_v2(now()); v_reason text:=btrim(coalesce(p_reason,''));
begin
 if not private.be_finance_daily_can_activate_v4() then raise exception 'SUPER_ADMIN_REQUIRED' using errcode='42501'; end if;
 select * into c from public.be_finance_daily_control_config_v1 where singleton for update;
 if not found then raise exception 'Finance control configuration unavailable'; end if;
 if c.gate_enabled then raise exception 'Finance enforcement is already scheduled or active; no change was made'; end if;
 if p_start_date is null or p_start_date<greatest(d,c.starts_on) or p_start_date>d+365 then raise exception 'Select a current or future Myanmar business date within one year'; end if;
 if not(extract(isodow from p_start_date)::smallint=any(c.work_iso_days)) or exists(select 1 from public.be_finance_daily_holidays_v1 h where h.holiday_date=p_start_date) then raise exception 'Choose a mandatory business day (not Sunday or a registered holiday)'; end if;
 if length(v_reason) not between 8 and 500 then raise exception 'Enter an acknowledgement and staff training completion reference (8–500 characters)'; end if;
 update public.be_finance_daily_control_config_v1 set gate_enabled=true,enforcement_starts_on=p_start_date where singleton;
 insert into private.be_finance_daily_activation_audit_v4(effective_date,activated_by,reason) values(p_start_date,auth.uid(),v_reason);
 return jsonb_build_object('ok',true,'enforcement_starts_on',p_start_date);
end;
$$;
revoke all on function public.be_finance_daily_activate_enforcement_v4(date,text) from public,anon,authenticated;
grant execute on function public.be_finance_daily_activate_enforcement_v4(date,text) to authenticated;
