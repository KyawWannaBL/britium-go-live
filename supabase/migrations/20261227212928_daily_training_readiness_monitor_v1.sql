
create or replace function public.be_daily_training_readiness_v1(p_days integer default 14)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
 f public.be_finance_daily_control_config_v1%rowtype;
 wh_start date;
 fd date:=private.be_finance_daily_business_date_v2(now());
 wd date:=(now() at time zone 'Asia/Yangon')::date;
 span integer:=coalesce(p_days,14);
 finance_days jsonb;
 warehouse_days jsonb;
 warehouse_today jsonb;
 finance_tasks jsonb;
begin
 if auth.uid() is null or coalesce(auth.jwt()->>'is_anonymous','false')='true'
    or not exists(select 1 from private.be_wh_provider_daily_actor_v1() a where a.role_code in ('superadmin','super_admin')) then
   raise exception 'SUPER_ADMIN_READINESS_ACCESS_DENIED' using errcode='42501';
 end if;
 if span not in (7,14,30) then raise exception 'Choose 7, 14 or 30 days' using errcode='22023'; end if;
 select * into strict f from public.be_finance_daily_control_config_v1 where singleton;
 select starts_on into strict wh_start from private.be_wh_provider_daily_config_v1 where singleton;
 with dates as (select fd-i as day from generate_series(0,span-1) i where fd-i>=f.starts_on),
 latest as (select distinct on (work_date,task_code) work_date,task_code,stage,outcome from public.be_finance_daily_task_revisions_v1 where work_date between fd-span+1 and fd order by work_date,task_code,revision desc),
 daily as (select d.day, (not(extract(isodow from d.day)::smallint=any(f.work_iso_days)) or h.holiday_date is not null) optional, h.label holiday,
 count(t.task_code)::int total, count(*) filter(where l.stage='VERIFIED')::int verified,
 count(*) filter(where l.stage='SUBMITTED')::int submitted, count(*) filter(where l.stage='RETURNED')::int returned,
 count(*) filter(where t.task_code is not null and coalesce(l.stage,'PENDING')='PENDING')::int pending,
 count(*) filter(where l.outcome='EXCEPTION_OPEN')::int open_exceptions
 from dates d left join public.be_finance_daily_holidays_v1 h on h.holiday_date=d.day
 left join public.be_finance_daily_task_catalog_v1 t on true
 left join latest l on l.work_date=d.day and l.task_code=t.task_code group by d.day,h.holiday_date,h.label)
 select coalesce(jsonb_agg(to_jsonb(d) order by d.day desc),'[]'::jsonb) into finance_days from daily d;
 select coalesce(jsonb_agg(jsonb_build_object('code',t.task_code,'title',t.title_my,'title_en',t.title_en,'stage',coalesce(l.stage,'PENDING'),'outcome',l.outcome,'updated_at',l.created_at,
 'preparer',case when l.task_code is not null then coalesce(pre.name,'—') end,
 'last_actor',case when l.task_code is not null then coalesce(act.name,'—') end) order by t.position),'[]'::jsonb)
 into finance_tasks from public.be_finance_daily_task_catalog_v1 t
 left join lateral (select r.* from public.be_finance_daily_task_revisions_v1 r where r.work_date=fd and r.task_code=t.task_code order by r.revision desc limit 1) l on true
 left join lateral (select coalesce(nullif(btrim(r.display_name),''),nullif(btrim(r.full_name),''),nullif(btrim(r.worker_code),'')) name from public.be_user_account_registry r where r.auth_user_id=l.submitted_by order by r.updated_at desc nulls last limit 1) pre on true
 left join lateral (select coalesce(nullif(btrim(r.display_name),''),nullif(btrim(r.full_name),''),nullif(btrim(r.worker_code),'')) name from public.be_user_account_registry r where r.auth_user_id=l.actor_id order by r.updated_at desc nulls last limit 1) act on true
 where fd>=f.starts_on;
 with branches(branch) as (values ('YGN'::text),('MDY'),('NPT'),('ISN')),
 q as materialized (select b.branch,count(x.parcel_detail_id)::int eligible,count(x.parcel_detail_id) filter(where not x.registered)::int pending from branches b left join lateral private.be_wh_provider_daily_queue_v1(b.branch) x on true group by b.branch),
 w as (select q.*,private.be_wh_provider_daily_registered_today_v2(q.branch,wd) registered_today,s.signoff_kind,s.completed_at,s.no_parcels_at,
 coalesce(a.name,'—') signed_by,
 (select count(*)::int from private.be_wh_provider_daily_batches_v1 h where h.branch=q.branch and h.evidence_path is null and h.registered_at+interval '24 hours'<=now()) evidence_overdue,
 (select count(*)::int from private.be_wh_provider_daily_batches_v1 h where h.branch=q.branch and h.evidence_path is null and h.registered_at+interval '24 hours'>now()) evidence_not_due
 from q left join private.be_wh_provider_daily_signoff_v1 s on s.branch=q.branch and s.work_date=wd
 left join lateral (select coalesce(nullif(btrim(r.display_name),''),nullif(btrim(r.full_name),''),nullif(btrim(r.worker_code),'')) name from public.be_user_account_registry r where r.auth_user_id=coalesce(s.no_parcels_by,s.completed_by) order by r.updated_at desc nulls last limit 1) a on true)
 select coalesce(jsonb_agg(to_jsonb(w)||jsonb_build_object('complete',coalesce(w.signoff_kind is not null and w.pending=0 and (w.signoff_kind<>'NO_PARCELS' or (w.eligible=0 and w.registered_today=0)),false)) order by w.branch),'[]'::jsonb) into warehouse_today from w;
 with branches(branch) as (values ('YGN'::text),('MDY'),('NPT'),('ISN')),
 dates as (select wd-i as day from generate_series(0,span-1) i),
 history as (select d.day,b.branch,s.signoff_kind,coalesce(s.no_parcels_at,s.completed_at) signed_at,
 coalesce(a.name,'—') signed_by, private.be_wh_provider_daily_registered_today_v2(b.branch,d.day) registered,
 (select count(*)::int from private.be_wh_provider_daily_batches_v1 h where h.branch=b.branch and h.registered_at>=d.day::timestamp at time zone 'Asia/Yangon' and h.registered_at<(d.day+1)::timestamp at time zone 'Asia/Yangon' and h.evidence_path is null and h.registered_at+interval '24 hours'<=now()) evidence_overdue
 from dates d cross join branches b left join private.be_wh_provider_daily_signoff_v1 s on s.branch=b.branch and s.work_date=d.day
 left join lateral (select coalesce(nullif(btrim(r.display_name),''),nullif(btrim(r.full_name),''),nullif(btrim(r.worker_code),'')) name from public.be_user_account_registry r where r.auth_user_id=coalesce(s.no_parcels_by,s.completed_by) order by r.updated_at desc nulls last limit 1) a on true)
 select coalesce(jsonb_agg(to_jsonb(h) order by h.day desc,h.branch),'[]'::jsonb) into warehouse_days from history h;
 return jsonb_build_object('ok',true,'generated_at',now(),'finance_today',fd,'warehouse_date',wd,'finance_mode',case when not f.gate_enabled then 'TRAINING' when fd<f.enforcement_starts_on then 'SCHEDULED' else 'ACTIVE' end,'warehouse_mode',case when wh_start is null then 'TRAINING' when wd<wh_start then 'SCHEDULED' else 'ACTIVE' end,'finance_start',f.enforcement_starts_on,'warehouse_start',wh_start,'finance_days',finance_days,'finance_tasks',finance_tasks,'warehouse_today',warehouse_today,'warehouse_days',warehouse_days);
end $$;
revoke all on function public.be_daily_training_readiness_v1(integer) from public,anon,authenticated;
grant execute on function public.be_daily_training_readiness_v1(integer) to authenticated;
comment on function public.be_daily_training_readiness_v1(integer) is 'Super Admin only, read-only training observations; no enforcement or financial/parcel mutations.';
notify pgrst,'reload schema';
