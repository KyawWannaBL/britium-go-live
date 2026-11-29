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
await db.close();
console.log("PASS: scoped SQL roles, territory, exact QR, pagination, search, dates, pricing and sibling parcel isolation");
