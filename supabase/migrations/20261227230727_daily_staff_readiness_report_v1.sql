
create or replace function public.be_daily_staff_readiness_v1(p_day date default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
 fd date:=coalesce(p_day,private.be_finance_daily_business_date_v2(now()));
 wd date:=coalesce(p_day,(now() at time zone 'Asia/Yangon')::date);
 f_today date:=private.be_finance_daily_business_date_v2(now());
 w_today date:=(now() at time zone 'Asia/Yangon')::date;
 w_from timestamptz:=wd::timestamp at time zone 'Asia/Yangon';
 w_until timestamptz:=least(now(),(wd+1)::timestamp at time zone 'Asia/Yangon');
 f public.be_finance_daily_control_config_v1%rowtype;
 wh_start date; snapshot jsonb; report jsonb;
begin
 if auth.uid() is null or coalesce(auth.jwt()->>'is_anonymous','false')='true'
 or not exists(select 1 from private.be_wh_provider_daily_actor_v1() a where a.role_code in ('superadmin','super_admin')) then
 raise exception 'SUPER_ADMIN_READINESS_ACCESS_DENIED' using errcode='42501';end if;
 if fd>f_today or wd>w_today or least(fd,wd)<least(f_today,w_today)-89 then raise exception 'Choose a date within the last 90 Myanmar days' using errcode='22023';end if;
 select * into strict f from public.be_finance_daily_control_config_v1 where singleton;
 select starts_on into strict wh_start from private.be_wh_provider_daily_config_v1 where singleton;
 -- Today's eligibility only. Past eligibility cannot be reconstructed from current parcel states.
 if wd=w_today then snapshot:=public.be_daily_training_readiness_v1(7);end if;
 with
 registry as materialized (
 select distinct on (r.auth_user_id) r.auth_user_id uid,
 coalesce(nullif(btrim(r.display_name),''),nullif(btrim(r.full_name),''),nullif(btrim(r.worker_code),''),'အမည်မတွေ့ / Name unavailable') staff_name,
 coalesce(nullif(btrim(r.worker_code),''),'—') staff_code,lower(replace(btrim(r.role),'-','_')) role,
 coalesce(private.be_wh_provider_daily_origin_v1(r.branch_code),'—') branch,
 (coalesce(r.active,false) and coalesce(r.is_active,true) and lower(coalesce(r.status,'active'))='active') active
 from public.be_user_account_registry r where r.auth_user_id is not null order by r.auth_user_id,r.updated_at desc nulls last
 ),
 authority as materialized (
 select r.*, (case when r.role in ('superadmin','super_admin','app_owner','sys') then true when a.auth_user_id is not null then a.can_entry or a.can_admin else r.role in ('finance','finance_user','accountant','finance_admin','finance_manager','finm','bil','ar') end) can_entry,
 (case when r.role in ('superadmin','super_admin','app_owner','sys') then true when a.auth_user_id is not null then a.can_review else r.role in ('finance','finance_user','accountant','finance_admin','finance_manager','finm','bil','ar') end) can_review
 from registry r left join public.be_accounting_user_authority_v2 a on a.auth_user_id=r.uid and a.is_active
 ),
 latest as materialized (select distinct on(task_code) r.* from public.be_finance_daily_task_revisions_v1 r where r.work_date=fd order by task_code,revision desc),
 -- Latest revision stands for outstanding work; completed actions are distinct actor/task/action, not duplicate revisions.
 f_actions as (
 select 'FINANCE'::text department,r.actor_id uid,'DONE'::text kind,r.stage status,t.title_my title,t.instructions_my instruction,max(r.created_at) at_time,t.task_code ref
 from public.be_finance_daily_task_revisions_v1 r join public.be_finance_daily_task_catalog_v1 t using(task_code) where r.work_date=fd
 group by r.actor_id,r.stage,t.title_my,t.instructions_my,t.task_code
 ),
 f_follow as (
 select 'FINANCE'::text department,l.submitted_by uid,'OUTSTANDING'::text kind,
 case when l.stage='RETURNED' then 'RETURNED_TO_PREPARER' else 'OPEN_EXCEPTION' end status,t.title_my title,
 'မူရင်းအထောက်အထားကို ပြန်စစ်၍ လိုအပ်သည်များ ပြင်ဆင်ပြီး ပြန်တင်ပါ။ '||t.instructions_my instruction,l.created_at at_time,t.task_code ref
 from latest l join public.be_finance_daily_task_catalog_v1 t using(task_code) where l.stage='RETURNED' or (l.stage='SUBMITTED' and l.outcome='EXCEPTION_OPEN')
 ),
 batches as materialized (select h.*, (select count(*)::int from private.be_wh_provider_daily_rows_v1 x where x.batch_id=h.id) parcel_count
 from private.be_wh_provider_daily_batches_v1 h where (h.registered_at>=w_from and h.registered_at<w_until) or (h.evidence_uploaded_at>=w_from and h.evidence_uploaded_at<w_until) or (h.registered_at+interval '24 hours'<=w_until and (h.evidence_uploaded_at is null or h.evidence_uploaded_at>=w_until))),
 w_actions as (
 select 'WAREHOUSE'::text department,h.registered_by uid,'DONE'::text kind,'REGISTERED_BATCH'::text status,'ပါဆယ်စာရင်းတင်ပြီး · '||h.branch||' · '||h.parcel_count title,'၂၄ နာရီပြည့်လျှင် သက်ဆိုင်ရာအထောက်အထား တင်ပါ။' instruction,h.registered_at at_time,h.source_name ref
 from batches h where h.registered_at>=w_from and h.registered_at<w_until
 union all
 select 'WAREHOUSE',h.evidence_uploaded_by,'DONE','DOCUMENT_UPLOADED','အထောက်အထားတင်ပြီး · '||h.branch,'လက်ခံထားသော စာရွက်စာတမ်းများကို သိမ်းထားပါ။',h.evidence_uploaded_at,h.source_name
 from batches h where h.evidence_uploaded_at>=w_from and h.evidence_uploaded_at<w_until
 union all
 select 'WAREHOUSE',case when s.signoff_kind='NO_PARCELS' then coalesce(s.no_parcels_by,s.completed_by) else s.completed_by end,'DONE',s.signoff_kind,
 'နေ့စဉ်အတည်ပြုချက် · '||s.branch,'အမှန်တကယ် စာရင်းပြီးစီးခြင်း သို့မဟုတ် ပါဆယ်မရှိခြင်းကိုသာ အတည်ပြုပါ။',coalesce(s.no_parcels_at,s.completed_at),s.branch
 from private.be_wh_provider_daily_signoff_v1 s where s.work_date=wd
 ),
 w_follow as (
 select 'WAREHOUSE'::text department,h.registered_by uid,'OUTSTANDING'::text kind,'EVIDENCE_OVERDUE'::text status,
 '၂၄ နာရီပြည့် အထောက်အထားတင်ရန် · '||h.branch||' · '||h.parcel_count title,
 'စာရင်းတင်ထားသော Batch ၏ လက်ခံဖြတ်ပိုင်း / အထောက်အထားကို ခွင့်ပြုထားသူက တင်ပါ။' instruction,h.registered_at+interval '24 hours' at_time,h.source_name ref
 from batches h where h.registered_at+interval '24 hours'<=w_until and (h.evidence_uploaded_at is null or h.evidence_uploaded_at>=w_until)
 ),
 items as materialized (select * from f_actions union all select * from f_follow union all select * from w_actions union all select * from w_follow),
 roster_keys as (
 select 'FINANCE'::text department,a.uid from authority a where a.active and a.role not in ('superadmin','super_admin','app_owner','sys') and (a.can_entry or a.can_review or a.role in ('finance','finance_user','accountant','finance_admin','finance_manager','finm','bil','ar','branch_finance','branch_accountant'))
 union select 'WAREHOUSE',a.uid from authority a where a.active and a.role in ('warehouse','warehouse_staff','supervisor','warehouse_supervisor','warehouse_lead','branch_manager','branch_office_manager')
 union select department,uid from items where uid is not null
 ),
 people as materialized (
 select row_number() over(order by k.department,coalesce(a.staff_name,'~'),k.uid)::int staff_key,k.department,k.uid,
 coalesce(a.staff_name,'အမည်မတွေ့ / Name unavailable') staff_name,coalesce(a.staff_code,'—') staff_code,coalesce(a.role,'unknown') role,coalesce(a.branch,'—') branch,coalesce(a.active,false) active,
 case when k.department='FINANCE' then case when coalesce(a.can_entry,false) and coalesce(a.can_review,false) then 'ENTRY_REVIEW' when coalesce(a.can_entry,false) then 'ENTRY' when coalesce(a.can_review,false) then 'REVIEW' else 'NO_WRITE' end
 else case when a.role in ('superadmin','super_admin','supervisor','warehouse_supervisor','warehouse_lead','branch_manager','branch_office_manager') and (a.branch<>'—' or a.role in ('superadmin','super_admin')) then 'SUPERVISOR' else 'NO_WRITE' end end capability
 from roster_keys k left join authority a on a.uid=k.uid
 ),
 shared_finance as (
 select 'FINANCE'::text department,'—'::text branch,
 case when l.task_code is null then 'UNASSIGNED' when l.stage='SUBMITTED' then 'INDEPENDENT_REVIEW' else 'FOLLOW_UP' end status,
 t.title_my title,t.instructions_my||case when l.stage='SUBMITTED' then ' ပြုစုသူနှင့် မတူသော ခွင့်ပြုထားသူက သီးခြားစစ်ဆေးပါ။' else ' တာဝန်ရှိသူ သတ်မှတ်ပြီး ဆောင်ရွက်ပါ။' end instruction,null::int pending_count,t.task_code ref
 from public.be_finance_daily_task_catalog_v1 t left join latest l using(task_code)
 where fd>=f.starts_on and (l.task_code is null or (l.stage='SUBMITTED' and l.outcome<>'EXCEPTION_OPEN') or (l.stage in ('SUBMITTED','RETURNED') and l.submitted_by is null))
 ),
 shared_wh_today as (
 select 'WAREHOUSE'::text department,x->>'branch' branch,case when (x->>'pending')::int>0 then 'PARCELS_PENDING' else 'SIGNOFF_PENDING' end status,
 case when (x->>'pending')::int>0 then 'ပြင်ပပို့ဆောင်သူ ပါဆယ်စာရင်းတင်ရန်' else 'နေ့စဉ် အတည်ပြုချက် လိုအပ်သည်' end title,
 case when (x->>'pending')::int>0 then 'Excel မှတစ်ဆင့် ကျန်ပါဆယ်စာရင်းတင်ပြီး နေ့စဉ်အတည်ပြုပါ။' else 'ပါဆယ်မရှိလျှင် No parcel today ကို အတည်ပြုပါ၊ မဟုတ်ပါက စာရင်းပြီးစီးမှု အတည်ပြုပါ။' end instruction,(x->>'pending')::int pending_count,x->>'branch' ref
 from jsonb_array_elements(coalesce(snapshot->'warehouse_today','[]'::jsonb)) x where not (x->>'complete')::boolean
 ),
 shared_wh_history as (
 select 'WAREHOUSE'::text department,b.branch,'HISTORICAL_NO_SIGNOFF'::text status,'ထိုရက်၏ အတည်ပြုချက် မတွေ့ပါ' title,'ယခင်ရက် ပါဆယ်ကျန်စာရင်းကို ပြန်လည်တွက်ချက်မထားပါ၊ တာဝန်ပျက်ကွက်ခြင်းဟု မယူဆပါနှင့်။' instruction,null::int pending_count,b.branch ref
 from (values('YGN'),('MDY'),('NPT'),('ISN')) b(branch) where wd<>w_today and not exists(select 1 from private.be_wh_provider_daily_signoff_v1 s where s.branch=b.branch and s.work_date=wd)
 ),
 shared as (select * from shared_finance union all select * from shared_wh_today union all select * from shared_wh_history
 union all select i.department,'—',i.status,i.title,i.instruction,null::int,i.ref from items i where i.uid is null and i.kind='OUTSTANDING')
 select jsonb_build_object(
 'ok',true,'generated_at',now(),'finance_date',fd,'warehouse_date',wd,'finance_today',f_today,'warehouse_today',w_today,'warehouse_cutoff',w_until,'finance_optional',fd>=f.starts_on and (not(extract(isodow from fd)::smallint=any(f.work_iso_days)) or exists(select 1 from public.be_finance_daily_holidays_v1 h where h.holiday_date=fd)),'finance_available',fd>=f.starts_on,
 'finance_mode',case when not f.gate_enabled then 'TRAINING' when f_today<f.enforcement_starts_on then 'SCHEDULED' else 'ACTIVE' end,
 'warehouse_mode',case when wh_start is null then 'TRAINING' when w_today<wh_start then 'SCHEDULED' else 'ACTIVE' end,
 'staff',coalesce((select jsonb_agg(jsonb_build_object('staff_key',p.staff_key,'department',p.department,'staff_name',p.staff_name,'staff_code',p.staff_code,'role',p.role,'branch',p.branch,'active',p.active,'capability',p.capability,'done',(select count(*) from items i where i.department=p.department and i.uid=p.uid and i.kind='DONE'),'outstanding',(select count(*) from items i where i.department=p.department and i.uid=p.uid and i.kind='OUTSTANDING')) order by p.department,p.staff_name,p.staff_key) from people p),'[]'::jsonb),
 'items',coalesce((select jsonb_agg(jsonb_build_object('staff_key',p.staff_key,'department',i.department,'kind',i.kind,'status',i.status,'title',i.title,'instruction',i.instruction,'at_time',i.at_time,'reference',i.ref) order by i.department,p.staff_key,i.kind,i.at_time,i.ref) from items i left join people p on p.department=i.department and p.uid=i.uid where i.uid is not null or i.kind='DONE'),'[]'::jsonb),
 'shared',coalesce((select jsonb_agg(to_jsonb(s) order by s.department,s.branch,s.status,s.ref) from shared s),'[]'::jsonb)) into report;
 return report;
end $$;
revoke all on function public.be_daily_staff_readiness_v1(date) from public,anon,authenticated;
grant execute on function public.be_daily_staff_readiness_v1(date) to authenticated;
comment on function public.be_daily_staff_readiness_v1(date) is 'Super Admin only. Read-only staff actions and outstanding/shared follow-ups; no task assignment or enforcement changes.';
notify pgrst,'reload schema';