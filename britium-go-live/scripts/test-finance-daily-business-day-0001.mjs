import {PGlite} from '@electric-sql/pglite';
import fs from 'node:fs';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const dir=resolve(root,'supabase/migrations');
const migration=(suffix)=>{const files=fs.readdirSync(dir).filter(f=>f.endsWith(suffix));assert.equal(files.length,1);return fs.readFileSync(resolve(dir,files[0]),'utf8')};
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
const sql=migration('_finance_daily_assignment_controls_v1.sql');
for(const m of sql.matchAll(/create trigger \w+ before (?:insert or update|insert|update) on (\S+) for each row/g)){
const name=m[1];if(!['public.be_finance_cashier_way_receipts_v1','private.be_third_party_way_settlements','public.be_finance_settlement_payments_v3','public.be_journal_entries'].includes(name))await db.exec('create table '+name+'(id int)');
}
await db.exec(sql);
await db.exec(migration('_finance_daily_business_day_0001_v2.sql'));
const dates=await db.query("select private.be_finance_daily_business_date_v2(x)::text as day from (values ('2026-12-25 00:00:00+06:30'::timestamptz),('2026-12-25 00:00:59.999999+06:30'::timestamptz),('2026-12-25 00:01:00+06:30'::timestamptz),('2026-12-26 00:00:59+06:30'::timestamptz),('2026-12-26 00:01:00+06:30'::timestamptz),('2026-12-27 00:00:59+06:30'::timestamptz),('2026-12-27 00:01:00+06:30'::timestamptz)) t(x)");
assert.deepEqual(dates.rows.map(r=>r.day),['2026-12-24','2026-12-24','2026-12-25','2026-12-25','2026-12-26','2026-12-26','2026-12-27']);
const cron=(await db.query("select name,schedule from cron.jobs order by name")).rows; assert.deepEqual(cron,[{name:'britium-finance-daily-deadline-v1',schedule:'35 10 * * *'},{name:'britium-finance-daily-morning-v1',schedule:'31 17 * * *'}]);
assert.equal((await db.query("select private.be_finance_daily_window_start_v2('2026-12-26') = '2026-12-25 17:31:00+00'::timestamptz as ok")).rows[0].ok,true);

const date=(await db.query("select private.be_finance_daily_business_date_v2(now())::text as day")).rows[0].day;
await db.exec(`update public.be_finance_daily_control_config_v1 set gate_enabled=true,starts_on='${date}',work_iso_days=array[1,2,3,4,5,6,7]::smallint[]; delete from public.be_finance_daily_holidays_v1 where holiday_date='${date}';`);
const user=(id,role='finance')=>db.exec(`select set_config('test.role','${role}',false);select set_config('request.jwt.claim.sub','${id}',false)`);
const a='11111111-1111-1111-1111-111111111111',b='22222222-2222-2222-2222-222222222222';
await user(a,'guest');await assert.rejects(db.query('select public.be_finance_daily_status_v1(null)'));
await user(a);const status=async()=>(await db.query('select public.be_finance_daily_status_v1(null) as s')).rows[0].s;
assert.equal((await status()).blocked,true);assert.equal((await status()).overdue_remaining,7);
const payment=()=>db.exec("insert into public.be_finance_settlement_payments_v3 values (private.be_finance_daily_business_date_v2(now()),'CONFIRMED',100)");
await assert.rejects(payment(),/FINANCE_DAILY_TASKS_OVERDUE/);
await assert.rejects(db.exec("insert into public.be_finance_cashier_way_receipts_v1 values (current_date,200)"),/FINANCE_DAILY_TASKS_OVERDUE/);
const tasks=(await status()).tasks;
const save=(task,action,outcome,revision)=>db.query('select public.be_finance_daily_task_save_v1($1,$2,$3,$4,$5,$6,$7)',[date,task,action,outcome,'DOC-123','Evidence checked independently',revision]);
await save(tasks[0].task_code,'SUBMIT','EXCEPTION_OPEN',0);
await assert.rejects(save(tasks[0].task_code,'VERIFY','MATCHED',1),/INDEPENDENT/);
await user(b);await assert.rejects(save(tasks[0].task_code,'VERIFY','MATCHED',1),/Open exception/);
await save(tasks[0].task_code,'RETURN','MATCHED',1);await user(a);await save(tasks[0].task_code,'SUBMIT','MATCHED',2);await user(b);await save(tasks[0].task_code,'VERIFY','MATCHED',3);
for(const t of tasks.slice(1)){await user(a);await save(t.task_code,'SUBMIT','MATCHED',0);await assert.rejects(save(t.task_code,'SUBMIT','MATCHED',0),/Task changed/);await user(b);await save(t.task_code,'VERIFY','MATCHED',1);}
assert.equal((await status()).blocked,false);await payment();
const sources=(await db.query('select public.be_finance_daily_sources_v1($1) as s',[date])).rows[0].s;assert.ok(sources.source_date);assert.equal(sources.merchant.records,0);
assert.equal((await status()).business_day_start,'00:01');
await db.query("insert into private.be_third_party_way_settlements select ts,amount from (values ($1::timestamptz-interval '1 millisecond',100),($1::timestamptz,200),($2::timestamptz-interval '1 millisecond',300),($2::timestamptz,400)) v(ts,amount)",[sources.timestamp_window_start,sources.timestamp_window_end_exclusive]);
const included=(await db.query('select public.be_finance_daily_sources_v1($1) as s',[date])).rows[0].s;
assert.equal(included.provider.records,2);assert.equal(included.provider.amount_mmk,500);

await db.exec('delete from public.be_finance_daily_task_revisions_v1');
await user(a,'rider');await payment();await user(a,'finance');await assert.rejects(payment());
await db.query("select private.be_finance_daily_reminder_v1('MORNING')");await db.query("select private.be_finance_daily_reminder_v1('MORNING')");assert.equal((await db.query('select count(*)::int n from public.test_notifications')).rows[0].n,1);
await user(a,'superadmin');await db.query("select public.be_finance_daily_add_holiday_v1($1,'Test Gazette Holiday','GAZETTE-TEST')",[date]);await user(a);assert.equal((await status()).optional,true);assert.equal((await status()).blocked,false);await payment();
// Deterministic clock fixture: optional holiday/Sunday vs the Saturday workday.
await db.exec(`delete from public.be_finance_daily_holidays_v1 where holiday_date in ('2026-12-26','2026-12-27');
 update public.be_finance_daily_control_config_v1 set starts_on='2026-12-25',work_iso_days=array[1,2,3,4,5,6]::smallint[];
 create or replace function private.be_finance_daily_business_date_v2(p_at timestamptz) returns date language sql stable strict security invoker set search_path=pg_catalog as $$select current_setting('test.business_day')::date$$;`);
await db.exec("select set_config('test.business_day','2026-12-25',false)");
assert.equal((await status()).optional,true);assert.equal((await status()).blocked,false);
await db.exec("select set_config('test.business_day','2026-12-26',false)");
assert.equal((await status()).work_date,'2026-12-26');assert.equal((await status()).blocked,true);assert.equal((await status()).overdue_remaining,7);
await db.exec("select set_config('test.business_day','2026-12-27',false)");
const sunday=(await db.query("select public.be_finance_daily_status_v1('2026-12-27') s")).rows[0].s;
assert.equal(sunday.optional,true);assert.equal(sunday.overdue_remaining,7);assert.equal(sunday.blocked,true);
await db.exec("update public.be_finance_daily_control_config_v1 set starts_on='2026-12-27'");
assert.equal((await status()).optional,true);assert.equal((await status()).blocked,false);
await db.exec("select set_config('test.business_day','2026-12-28',false)");
assert.equal((await status()).blocked,true);assert.equal((await status()).overdue_remaining,7);
console.log('PASS: 00:01 cutover boundaries, no duplicate reminder jobs, exact provider timestamp inclusion; mandatory-day lock; cashier + payments blocked; independent verification; return and resubmit; stale revision; source-date basis; rider unaffected; one reminder; optional holiday unlocks current day; no real records used.');
}catch(e){console.error(e.message,e.code,e.query?.slice(-800));process.exitCode=1}finally{await db.close()}
