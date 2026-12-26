-- Record a verified zero-work day without fabricating parcel assignments.
alter table private.be_wh_provider_daily_signoff_v1
 add column if not exists signoff_kind text not null default 'ASSIGNMENTS_COMPLETE'
 check (signoff_kind in ('ASSIGNMENTS_COMPLETE','NO_PARCELS')),
 add column if not exists no_parcels_at timestamptz,
 add column if not exists no_parcels_by uuid;

create or replace function private.be_wh_provider_daily_registered_today_v2(p_branch text,p_day date)
returns integer language sql stable security definer
set search_path to 'pg_catalog','public','private' as $$
 select count(*)::integer from private.be_wh_provider_daily_rows_v1 r
 join private.be_wh_provider_daily_batches_v1 h on h.id=r.batch_id
 where h.branch=p_branch
 and h.registered_at>=p_day::timestamp at time zone 'Asia/Yangon'
 and h.registered_at<(p_day+1)::timestamp at time zone 'Asia/Yangon'
$$;
revoke all on function private.be_wh_provider_daily_registered_today_v2(text,date) from public,anon,authenticated;

create or replace function public.be_wh_provider_daily_no_parcels_v1(p_branch text,p_work_date date)
returns jsonb language plpgsql security definer
set search_path to 'pg_catalog','public','private' as $$
declare b text:=private.be_wh_provider_daily_branch_v1(p_branch,true); today date:=(now() at time zone 'Asia/Yangon')::date;
begin
 if p_work_date is distinct from today then raise exception 'WAREHOUSE_PROVIDER_DATE_CHANGED: refresh current day' using errcode='22023'; end if;
 perform pg_advisory_xact_lock(hashtextextended('wh-provider-daily:'||b,0));
 if exists(select 1 from private.be_wh_provider_daily_queue_v1(b))
  or private.be_wh_provider_daily_registered_today_v2(b,today)>0 then
  raise exception 'PROVIDER_PARCELS_EXIST: register and complete assignments instead' using errcode='23514';
 end if;
 insert into private.be_wh_provider_daily_signoff_v1(branch,work_date,completed_by,signoff_kind,no_parcels_at,no_parcels_by)
 values(b,today,auth.uid(),'NO_PARCELS',now(),auth.uid()) on conflict(branch,work_date) do nothing;
 return jsonb_build_object('ok',true,'work_date',today);
end $$;
revoke all on function public.be_wh_provider_daily_no_parcels_v1(text,date) from public,anon,authenticated;
grant execute on function public.be_wh_provider_daily_no_parcels_v1(text,date) to authenticated,service_role;
CREATE OR REPLACE FUNCTION public.be_wh_provider_daily_status_v1(p_branch text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private'
AS $function$
declare b text:=private.be_wh_provider_daily_branch_v1(p_branch,false); a record; cfg date; today date:=(now() at time zone 'Asia/Yangon')::date; q jsonb; missing integer; total integer; registered_today integer; kind text; signed boolean; reminders jsonb;
begin
 select * into a from private.be_wh_provider_daily_actor_v1();
 select starts_on into cfg from private.be_wh_provider_daily_config_v1;
 select coalesce(jsonb_agg(jsonb_build_object('way_id',x.way_id,'provider_code',x.provider_code) order by x.way_id) filter(where not x.registered),'[]'::jsonb),count(*) filter(where not x.registered),count(*) into q,missing,total
 from private.be_wh_provider_daily_queue_v1(b) x;
 select s.signoff_kind into kind from private.be_wh_provider_daily_signoff_v1 s where s.branch=b and s.work_date=today;
 registered_today:=private.be_wh_provider_daily_registered_today_v2(b,today);
 signed:=kind is not null and (kind<>'NO_PARCELS' or (total=0 and registered_today=0));
 select coalesce(jsonb_agg(to_jsonb(z) order by z.registered_at),'[]'::jsonb) into reminders from (
  select h.id,h.registered_at,h.registered_at+interval '24 hours' due_at,h.source_name,
  (select count(*) from private.be_wh_provider_daily_rows_v1 x where x.batch_id=h.id) parcel_count
  from private.be_wh_provider_daily_batches_v1 h where h.branch=b and h.evidence_path is null
  and h.registered_at+interval '24 hours'<=now() order by h.registered_at limit 200
 ) z;
 return jsonb_build_object('ok',true,'branch',b,'today',today,'starts_on',cfg,'active',coalesce(today>=cfg,false),
 'can_activate',a.role_code in ('superadmin','super_admin'),
 'can_register',a.role_code in ('superadmin','super_admin','supervisor','warehouse_supervisor','warehouse_lead','branch_manager','branch_office_manager'),
 'pending_count',missing,'eligible_count',total,'registered_today',registered_today,'signoff_kind',kind,'no_parcels_allowed',total=0 and registered_today=0 and not signed,'signed_off',signed,'wayplan_blocked',coalesce(today>=cfg,false) and (missing>0 or not signed),
 'pending',q,'evidence_due',reminders);
end $function$;
CREATE OR REPLACE FUNCTION public.be_wh_provider_daily_complete_v1(p_branch text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private'
AS $function$
declare b text:=private.be_wh_provider_daily_branch_v1(p_branch,true); today date:=(now() at time zone 'Asia/Yangon')::date; total integer; missing integer;
begin
 perform pg_advisory_xact_lock(hashtextextended('wh-provider-daily:'||b,0));
 select count(*),count(*) filter(where not q.registered) into total,missing from private.be_wh_provider_daily_queue_v1(b) q;
 if missing>0 then
  raise exception 'WAREHOUSE_PROVIDER_ASSIGNMENTS_REMAIN' using errcode='23514';
 end if;
 insert into private.be_wh_provider_daily_signoff_v1(branch,work_date,completed_by) values(b,today,auth.uid()) on conflict(branch,work_date) do update set signoff_kind='ASSIGNMENTS_COMPLETE',completed_by=excluded.completed_by,completed_at=excluded.completed_at
 where be_wh_provider_daily_signoff_v1.signoff_kind='NO_PARCELS'
 and (total>0 or private.be_wh_provider_daily_registered_today_v2(b,today)>0);
 return jsonb_build_object('ok',true,'work_date',today);
end $function$;
CREATE OR REPLACE FUNCTION private.be_wh_provider_daily_gate_v1()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private'
AS $function$
declare cfg date; b text; kind text; total integer; missing integer; rec jsonb:=to_jsonb(new); a record; today date:=(now() at time zone 'Asia/Yangon')::date;
begin
 select starts_on into cfg from private.be_wh_provider_daily_config_v1;
 if cfg is null or today<cfg then return new; end if;
 -- After the insert, an existing-row upsert does not fire this trigger; actual new records do.
 b:=private.be_wh_provider_daily_origin_v1(coalesce(nullif(rec->>'branch_code',''),nullif(rec->'metadata'->>'origin_branch_code','')));
 if b is null and coalesce(nullif(rec->>'branch_code',''),nullif(rec->'metadata'->>'origin_branch_code','')) is null then select * into a from private.be_wh_provider_daily_actor_v1(); b:=a.branch_code; end if;
 if b is null or b not in ('YGN','MDY','NPT','ISN') then raise exception 'WAREHOUSE_PROVIDER_DAILY_BRANCH_REQUIRED' using errcode='23514'; end if;
 -- serialize registration/completion with creation and recheck current newly arrived parcels.
 perform pg_advisory_xact_lock(hashtextextended('wh-provider-daily:'||b,0));
 select s.signoff_kind into kind from private.be_wh_provider_daily_signoff_v1 s where s.branch=b and s.work_date=today;
 select count(*),count(*) filter(where not q.registered) into total,missing from private.be_wh_provider_daily_queue_v1(b) q;
 if kind is null or missing>0
  or (kind='NO_PARCELS' and (total>0 or private.be_wh_provider_daily_registered_today_v2(b,today)>0))
 then raise exception 'WAYPLAN_BLOCKED: Warehouse supervisor must complete daily provider assignment in Pending Parcels / နေ့စဉ် ပြင်ပဝန်ဆောင်မှု ပစ္စည်းတာဝန်ပေးခြင်း ပြီးစီးရန်လိုသည်' using errcode='23514'; end if;
 return new;
end $function$;
-- Expose independent return eligibility consistently in production and UAT.
CREATE OR REPLACE FUNCTION public.be_finance_daily_status_v1(p_day date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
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
   'can_verify',coalesce(l.stage='SUBMITTED' and l.outcome<>'EXCEPTION_OPEN' and l.submitted_by<>auth.uid() and public.be_accounting_can_v1('finance_review'),false),
  'can_return',coalesce(l.stage='SUBMITTED' and l.submitted_by<>auth.uid() and public.be_accounting_can_v1('finance_review'),false)) order by t.position) into tasks
 from public.be_finance_daily_task_catalog_v1 t left join private.be_finance_daily_latest_v1(d) l on l.task_code=t.task_code;
 return jsonb_build_object('ok',true,'today',today,'business_day_start','00:01','business_day_end','00:00','business_timezone','Asia/Yangon','work_date',d,'starts_on',c.starts_on,'workday',workday,'optional',optional,'holiday',holiday,'can_manage_holidays',public.be_accounting_current_role_v1()='super_admin' or public.be_accounting_current_role_v1()='superadmin','due_time',c.due_time,'block_mode',c.block_mode,
 'gate_enabled',c.gate_enabled,'enforcement_starts_on',c.enforcement_starts_on,'enforcement_mode',case when not c.gate_enabled then 'TRAINING' when today<c.enforcement_starts_on then 'SCHEDULED' else 'ACTIVE' end,'next_enforcement_date',next_workday,'can_activate_enforcement',private.be_finance_daily_can_activate_v4(),'enforcement_required',c.gate_enabled and d>=c.enforcement_starts_on and not optional,'oldest_overdue',oldest,'overdue_remaining',remaining,'blocked',c.gate_enabled and oldest is not null and private.be_finance_daily_staff_v1(),'tasks',coalesce(tasks,'[]'::jsonb),'can_submit',public.be_accounting_can_v1('finance_entry') or public.be_accounting_can_v1('ledger_admin'));
end; $function$;
