import assert from "node:assert/strict";
import fs from "node:fs";
import { PGlite } from "@electric-sql/pglite";
const db = new PGlite();
await db.exec(`
create role anon; create role authenticated;
create schema auth;
create function auth.uid() returns uuid language sql as $$select nullif(current_setting('test.actor', true),'')::uuid$$;
create function public.be_current_role() returns text language sql as $$select current_setting('test.role',true)$$;
create function public.be_current_user_role() returns text language sql as $$select public.be_current_role()$$;
create function public.be_cs_resolve_parcel_branch(p jsonb) returns text language sql as $$select p->>'branch_code'$$;
create function public.be_employee_can_access_territory(text,text,text,text) returns boolean language sql as $$select $2='YGN'$$;
create function public.be_customer_service_can_manage_pickup_request(text,text,text) returns boolean language sql as $$select false$$;
create table public.be_data_entry_parcel_details (
  delivery_way_id text, pickup_id text, created_at timestamptz, updated_at timestamptz,
  merchant_id text, financial_quote jsonb, branch_code text, township text, parcel_status text,
  recipient_address text, amount_entry_type text, item_price numeric, delivery_charges numeric,
  cod_amount numeric, base_tariff numeric, weight_kg numeric, remark text
);
create table public.be_portal_pickup_requests (pickup_id text, pickup_date date, merchant_name text, updated_at timestamptz);
create table public.be_warehouse_scan_events (pickup_id text,waybill_no text,scan_type text,scan_note text,created_at timestamptz);
create table public.be_operational_events (pickup_id text,waybill_no text,to_status text,event_note text,created_at timestamptz);
create table public.be_waybill_status_events (pickup_id text,waybill_no text,event_code text,event_name text,source_module text,created_at timestamptz);
create table public.be_customer_voices(id uuid,delivery_way_id text,workflow_status text,current_department text,customer_voice_text text,created_at timestamptz,due_at timestamptz,priority text);
create table public.be_customer_voice_actions(customer_voice_id uuid,action_note text,created_at timestamptz);
create table public.be_customer_voice_escalations(customer_voice_id uuid,status text);
insert into public.be_portal_pickup_requests values
 ('P1','2026-11-28','Main merchant',now()),('P2','2026-10-01','Private merchant',now());
insert into public.be_data_entry_parcel_details values
 ('WAY-001','P1',now(),'2026-11-28','M1','{"source_merchant_name":"Actual merchant","maximum_delivery_fee":4500}','YGN','Tamwe','DELIVERED','Full address','ITEM_PRICE_PLUS_DECLARED_DELIVERY',2000,4000,6500,3900,1,'Handle with care'),
 ('WAY-002','P1',now(),'2026-11-29','M1','{}','YGN','Tamwe','ASSIGNED','Street','DELIVERY_CHARGE_ONLY',null,4000,4000,null,null,null),
 ('WAY-003','P2',now(),'2026-10-01','M2','{}','MDY','Mandalay','DELIVERED','Private address',null,null,null,null,null,null,null);
insert into public.be_operational_events values ('P1','WAY-002','OUT_FOR_DELIVERY','Sibling event',now());
`);
await db.exec(fs.readFileSync(new URL("../supabase/migrations/20261130021500_cs_waybill_queue.sql", import.meta.url), "utf8"));
const q = async (args=[]) => (await db.query(`select public.be_cs_waybill_queue_v1(${args.map(([arg], i) => arg+" => $"+(i+1)).join(", ")}) as result`,args.map(([,v])=>v))).rows[0].result;
await db.exec("set role anon");
await assert.rejects(q(), /permission denied/);
await db.exec("set role authenticated; set test.actor='f1383606-a42d-4c28-8c30-2ae61c88315b'; set test.role='merchant'");
await assert.rejects(q(), /CUSTOMER_SERVICE_ACCESS_REQUIRED/);
await db.exec("set test.role='branch_manager'");
await assert.rejects(q(), /USE_BRANCH_DEPARTMENT_WORKSPACE/);
await db.exec("set test.role='customer_service'");
const full = await q([["p_limit",1]]);
assert.equal(full.summary.total_records,2);
assert.equal(full.rows[0].delivery_way_id,"WAY-002");
assert.deepEqual(full.townships,["Tamwe"]);
assert.equal((await q([["p_limit",1],["p_offset",1]])).rows[0].delivery_way_id,"WAY-001");
assert.equal((await q([["p_from","2026-10-01"],["p_to","2026-10-31"]])).rows.length,0);
const [match] = (await q([["p_from","2026-11-28"],["p_township","Tamwe"],["p_status","DELIVERED"],["p_search","ACTUAL MERCHANT"]])).rows;
assert.equal(match.pickup_date,"2026-11-28");
assert.equal(match.declared_cod,"6000");
assert.equal(match.cod_amount,"6500");
assert.equal(match.latest_operation_event,null);
assert.equal(match.remarks,"Handle with care");
assert.equal((await q([["p_way","WAY-003"]])).rows.length,0);
assert.equal((await q([["p_way","way-01"]])).rows.length,0);
assert.equal((await q([["p_way","way-001"]])).rows[0].parcel_status,"DELIVERED");
await db.exec(`
reset role;
alter table public.be_data_entry_parcel_details add saved_at timestamptz, add printed_at timestamptz,
  add inbound_scanned_at timestamptz, add dispatch_scanned_at timestamptz, add return_scanned_at timestamptz, add closed_at timestamptz;
alter table public.be_portal_pickup_requests add created_at timestamptz, add assigned_at timestamptz, add pickup_collected_at timestamptz,
  add out_for_delivery_at timestamptz, add delivered_at timestamptz, add delivery_verified_at timestamptz,
  add cod_collected_at timestamptz, add cod_settled_at timestamptz, add delivery_way_id text;
alter table public.be_warehouse_scan_events add id uuid default gen_random_uuid(), add reason text;
alter table public.be_operational_events add event_id uuid default gen_random_uuid(), add from_status text;
alter table public.be_waybill_status_events add id uuid default gen_random_uuid(), add note text;
alter table public.be_customer_voices add issue_type text;
alter table public.be_customer_voice_actions add id uuid default gen_random_uuid(), add action_type text;
create table public.be_rider_delivery_events (id uuid default gen_random_uuid(), way_id text, created_at timestamptz, event_type text,
  action_type text, status text, failure_reason_en text, failure_reason_mm text, failure_reason_code text, failure_other_reason text, remarks text);
update public.be_portal_pickup_requests set delivery_way_id='WAY-002', created_at='2026-11-25', delivered_at='2026-11-29'
where pickup_id='P1';
insert into public.be_rider_delivery_events (way_id, created_at, event_type, failure_reason_en)
values ('WAY-001','2026-11-29 10:00Z','DELIVERY_FAILED','Recipient unavailable');
insert into public.be_waybill_status_events (pickup_id, waybill_no, event_code, created_at)
select 'P1','WAY-001','SCAN_'||n,timestamptz '2026-11-26 10:00Z'+n*interval '1 minute' from generate_series(1,105) n;
`);
await db.exec(fs.readFileSync(new URL("../supabase/migrations/20261130034500_cs_parcel_activity_history.sql", import.meta.url), "utf8"));
const history = async (id, offset = 0) => (await db.query(
  "select public.be_cs_parcel_activity_history_v1($1,$2) as result", [id,offset],
)).rows[0].result;
await db.exec("set role anon");
await assert.rejects(history("WAY-001"), /permission denied/);
await db.exec("set role authenticated; set test.role='merchant'");
await assert.rejects(history("WAY-001"), /CUSTOMER_SERVICE_ACCESS_REQUIRED/);
await db.exec("set test.role='customer_service'");
await assert.rejects(history("WAY-003"), /PARCEL_NOT_FOUND/);
const firstPage = await history("way-001");
assert.equal(firstPage.delivery_way_id,"WAY-001");
assert.equal(firstPage.events.length,100);
assert.equal(firstPage.has_more,true);
assert(firstPage.events.some(event => event.source === "Rider delivery" && event.note === "Recipient unavailable"));
const secondPage = await history("WAY-001",100);
assert.equal(secondPage.has_more,false);
const events = [...firstPage.events,...secondPage.events];
assert.equal(new Set(events.map(event=>event.id)).size,events.length);
assert(events.some(event => event.status === "Pickup requested" && event.source === "Pickup milestone"));
assert(!events.some(event => event.status === "Delivered" || event.note === "Sibling event"));
assert(events.every((event,i) => i === 0 || Date.parse(events[i-1].at) >= Date.parse(event.at)));
await db.close();
console.log("PASS: scoped SQL roles, territory, exact QR, pagination, search, dates, pricing, detailed history and sibling parcel isolation");
