-- UAT only: runs against a training-mode database, rolls back all test configuration writes.
begin;
create temporary table finance_training_guard_probe(id int);
create trigger probe_guard before insert on finance_training_guard_probe for each row execute function private.be_finance_daily_guard_v1('all');
do $test$
declare finance_uid uuid; admin_uid uuid; s jsonb; d date:=private.be_finance_daily_business_date_v2(now()); future_day date; v_denied boolean; n int; 
begin
select auth_user_id into finance_uid from public.be_user_account_registry where active and lower(replace(role::text,'-','_')) in ('finance','finance_user') and auth_user_id is not null limit 1;
select auth_user_id into admin_uid from public.be_user_account_registry where active and lower(replace(role::text,'-','_')) in ('super_admin','superadmin') and auth_user_id is not null limit 1;
if finance_uid is null or admin_uid is null then raise exception 'missing UAT role fixtures'; end if;
if has_function_privilege('anon','public.be_finance_daily_activate_enforcement_v4(date,text)','EXECUTE') or has_table_privilege('authenticated','public.be_finance_daily_control_config_v1','UPDATE') or has_table_privilege('authenticated','private.be_finance_daily_activation_audit_v4','INSERT') then raise exception 'access grants unsafe'; end if;
perform set_config('request.jwt.claim.role','authenticated',true);
perform set_config('request.jwt.claim.sub',finance_uid::text,true);
s:=public.be_finance_daily_status_v1(null);
if s->>'enforcement_mode'<>'TRAINING' or (s->>'blocked')::bool or (s->>'can_activate_enforcement')::bool or (s->>'overdue_remaining')::int<>0 or jsonb_array_length(s->'tasks')<>7 then raise exception 'training status invalid'; end if;
insert into finance_training_guard_probe values(1);
v_denied:=false;
begin perform public.be_finance_daily_activate_enforcement_v4(d,'UAT rollback probe'); exception when insufficient_privilege then v_denied:=true; end;
if not v_denied then raise exception 'finance user could activate'; end if;
perform set_config('request.jwt.claim.sub',admin_uid::text,true);
s:=public.be_finance_daily_status_v1(null);
if not (s->>'can_activate_enforcement')::bool then raise exception 'active admin cannot activate'; end if;
future_day:=(s->>'next_enforcement_date')::date;
v_denied:=false;
begin perform public.be_finance_daily_activate_enforcement_v4(d-1,'UAT rollback probe'); exception when raise_exception then v_denied:=true; end;
if not v_denied then raise exception 'past date accepted'; end if;
begin
 perform public.be_finance_daily_activate_enforcement_v4(future_day,'UAT rollback probe');
 perform set_config('request.jwt.claim.sub',finance_uid::text,true);
 s:=public.be_finance_daily_status_v1(null);
 if s->>'enforcement_mode'<>'SCHEDULED' or (s->>'blocked')::bool or exists(select 1 from private.be_finance_daily_overdue_v1()) then raise exception 'scheduled activation blocked early'; end if;
 insert into finance_training_guard_probe values(2);
 raise exception using errcode='ZX001',message='rollback schedule probe';
exception when sqlstate 'ZX001' then null;
end;
perform set_config('request.jwt.claim.sub',admin_uid::text,true);
if exists(select 1 from public.be_finance_daily_control_config_v1 c where c.singleton and extract(isodow from d)::smallint=any(c.work_iso_days)) and not exists(select 1 from public.be_finance_daily_holidays_v1 where holiday_date=d) then
 perform public.be_finance_daily_activate_enforcement_v4(d,'UAT rollback probe');
 perform set_config('request.jwt.claim.sub',finance_uid::text,true);
 s:=public.be_finance_daily_status_v1(null);
 if s->>'enforcement_mode'<>'ACTIVE' or not (s->>'blocked')::bool or (s->>'oldest_overdue')::date<>d then raise exception 'active gate not blocking'; end if;
 v_denied:=false;
 begin insert into finance_training_guard_probe values(3); exception when raise_exception then if sqlerrm like 'FINANCE_DAILY_TASKS_OVERDUE:%' then v_denied:=true; else raise; end if; end;
 if not v_denied then raise exception 'database trigger failed to block'; end if;
 perform set_config('request.jwt.claim.sub',admin_uid::text,true);
 v_denied:=false; begin perform public.be_finance_daily_activate_enforcement_v4(future_day,'UAT duplicate probe'); exception when raise_exception then v_denied:=true; end;
 if not v_denied or (select count(*) from private.be_finance_daily_activation_audit_v4)<>1 then raise exception 'duplicate activation allowed'; end if;
else raise exception 'today not a mandatory workday; test fixture must adjust date'; end if;
end $test$;
select 'PASS: training, scoped role, future schedule, active DB guard, no retroactive obligations, duplicate rejection; rollback' as result;

rollback;
