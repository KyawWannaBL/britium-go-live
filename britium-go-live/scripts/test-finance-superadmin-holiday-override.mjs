import {PGlite} from '@electric-sql/pglite';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const db=new PGlite();
try{
await db.exec(`create role anon;create role authenticated;create schema auth;create schema private;create schema cron;
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create function public.be_accounting_current_role_v1() returns text language sql stable as $$select current_setting('test.role',true)$$;
create function public.be_accounting_can_v1(text) returns boolean language sql stable as $$select current_setting('test.role',true) in ('finance','superadmin')$$;
create table cron.jobs(name text primary key,schedule text,command text);create function cron.schedule(text,text,text) returns bigint language sql as $$insert into cron.jobs values($1,$2,$3) on conflict(name) do update set schedule=excluded.schedule,command=excluded.command;select 1::bigint$$;
create table public.test_notifications(event_key text primary key);
create function public.be_emit_notification_v39(text,text,text,text,text,text,jsonb) returns boolean language sql as $$insert into public.test_notifications values($1) on conflict do nothing;select true$$;
create table public.be_finance_cashier_way_receipts_v1(work_date date,cashier_actual_mmk numeric);
create table private.be_third_party_way_settlements(confirmed_at timestamptz,received_cod_mmk numeric);
create table public.be_finance_settlement_payments_v3(payment_date date,status text,amount numeric);
create table public.be_journal_entries(accounting_date date,status text);
`);
const sql=fs.readFileSync('supabase/migrations/20261223185508_finance_daily_assignment_controls_v1.sql','utf8');
for(const m of sql.matchAll(/create trigger \w+ before (?:insert or update|insert|update) on (\S+) for each row/g)){
const name=m[1];if(!['public.be_finance_cashier_way_receipts_v1','private.be_third_party_way_settlements','public.be_finance_settlement_payments_v3','public.be_journal_entries'].includes(name))await db.exec('create table '+name+'(id int)');
}
await db.exec(sql);
await db.exec(fs.readFileSync('supabase/migrations/20261223190958_finance_daily_business_day_0001_v2.sql','utf8'));

await db.exec(fs.readFileSync('supabase/migrations/20261223200417_finance_superadmin_holiday_override_v3.sql','utf8'));
await db.exec(`update public.be_finance_daily_control_config_v1 set gate_enabled=true,starts_on='2030-04-01',work_iso_days=array[1,2,3,4,5,6]::smallint[];
create or replace function private.be_finance_daily_business_date_v2(p_at timestamptz) returns date language sql stable strict security invoker set search_path=pg_catalog as $$select current_setting('test.business_day')::date$$;
select set_config('test.business_day','2030-04-01',false);`);
const uid='11111111-1111-1111-1111-111111111111';
const actor=(r,id=uid)=>db.query("select set_config('test.role',$1,false),set_config('request.jwt.claim.sub',$2,false)",[r,id]);
const status=async(day=null)=>(await db.query('select public.be_finance_daily_status_v1($1) as s',[day])).rows[0].s;
const register=(day,kind='COMPANY_APPROVED',name='Company closure',reason='Approved by management')=>db.query('select public.be_finance_daily_register_holiday_v3($1,$2,$3,$4) as r',[day,kind,name,reason]);
const calendar=()=>db.query("select public.be_finance_daily_holiday_calendar_v3('2030-04-01','2030-04-30') s");
const payment=()=>db.exec("insert into public.be_finance_settlement_payments_v3 values (private.be_finance_daily_business_date_v2(now()),'CONFIRMED',100)");
await actor('finance');assert.equal((await status()).blocked,true);await assert.rejects(payment(),/FINANCE_DAILY_TASKS_OVERDUE/);
for(const role of ['finance','rider','operation_manager','', 'service_role']){await actor(role);await assert.rejects(register('2030-04-01'),/SUPER_ADMIN_REQUIRED/);await assert.rejects(calendar(),/SUPER_ADMIN_REQUIRED/);}
await actor('superadmin','');await assert.rejects(register('2030-04-01'),/SUPER_ADMIN_REQUIRED/);
await actor('superadmin');await assert.rejects(register('2030-03-31'),/today or a future/);
await assert.rejects(register('2030-04-01','INVALID'),/Select the holiday type/);
await assert.rejects(register('2030-04-01','COMPANY_APPROVED','x','short'),/Select the holiday type/);
await register('2030-04-02');
await actor('finance');assert.equal((await status()).blocked,true);assert.equal((await status()).overdue_remaining,7);await assert.rejects(payment(),/FINANCE_DAILY_TASKS_OVERDUE/);
await actor('super_admin');await register('2030-04-01');
await actor('finance');assert.equal((await status()).optional,true);assert.equal((await status()).blocked,false);assert.equal((await status()).tasks.filter(t=>t.stage==='VERIFIED').length,0);
await db.query("select private.be_finance_daily_reminder_v1('MORNING')");assert.equal((await db.query("select count(*)::int n from public.test_notifications")).rows[0].n,0);
await payment();
await actor('superadmin');const list=(await calendar()).rows[0].s.holidays;assert.equal(list.length,2);assert.equal(list[0].holiday_kind,'COMPANY_APPROVED');assert.equal(list[0].registered_by,uid);assert.equal(list[0].source_reference,'Approved by management');assert.ok(list[0].created_at);
await assert.rejects(register('2030-04-01','GAZETTED','Other title','Gazette new issue'),/already registered/);
assert.equal((await calendar()).rows[0].s.holidays[0].label,'Company closure');
await db.exec("select set_config('test.business_day','2030-04-04',false)");
await actor('finance');assert.equal((await status()).overdue_remaining,14);await assert.rejects(payment());
await actor('super_admin');await register('2030-04-04');
await actor('finance');const holiday=await status('2030-04-04');assert.equal(holiday.optional,true);assert.equal(holiday.blocked,true);assert.equal(holiday.oldest_overdue,'2030-04-03');assert.equal(holiday.overdue_remaining,7);await assert.rejects(payment(),/FINANCE_DAILY_TASKS_OVERDUE/);
await actor('super_admin');await db.query("select public.be_finance_daily_add_holiday_v1('2030-04-05','Gazetted holiday','Gazette reference')");
assert.equal((await calendar()).rows[0].s.holidays.find(h=>h.holiday_date==='2030-04-05').holiday_kind,'GAZETTED');
await db.exec("set role authenticated");await assert.rejects(db.query("insert into public.be_finance_daily_holidays_v1(holiday_date,label,source_reference) values ('2030-04-06','Test','Test reference')"),/permission denied/);await db.exec("reset role");
await db.exec("set role anon");await assert.rejects(register('2030-04-06'),/permission denied/);await db.exec("reset role");
assert.equal((await db.query('select count(*)::int n from public.be_finance_daily_task_revisions_v1')).rows[0].n,0);
assert.equal((await db.query('select count(*)::int n from public.be_finance_settlement_payments_v3')).rows[0].n,1);
console.log('PASS: Super Admin only (both roles), signed out/unauthorized RPC and direct writes denied, current/future company or gazetted dates, duplicate/past/invalid rejected, date-only unlock, older mandatory backlog preserved, no verified records manufactured, audit metadata, no holiday reminders, compatibility wrapper.');
}catch(e){console.error(e.message,e.code,e.query?.slice(-800));process.exitCode=1}finally{await db.close()}
