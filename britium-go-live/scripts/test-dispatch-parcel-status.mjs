import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

const migration = readFileSync(new URL("../supabase/migrations/20261130103500_dispatch_command_parcel_status.sql", import.meta.url), "utf8");
const db = new PGlite();
try {
  await db.exec(`
    create schema auth;
    create role anon;
    create role authenticated;
    create role service_role;
    create function public.be_branch_warehouse_scope_v1(boolean) returns text language sql as $$ select 'YGN'::text $$;
    create function public.be_branch_wayplan_allowed_v1(text) returns boolean language sql as $$ select $1 <> 'OTHER-BRANCH' $$;
    create function public.be_operational_way_id_v70(text) returns text language sql as $$ select $1 $$;
    create function public.be_delivery_schedule_allows_wayplan_v71(text) returns boolean language sql as $$ select $1 <> 'SCHEDULED' $$;
    create table public.be_wayplan_dispatches (
      wayplan_id text, wayplan_status text, total_stops integer,
      vehicle_code text, vehicle_name text, driver_code text, driver_name text,
      rider_code text,rider_name text,helper_code text,helper_name text,
      created_at timestamptz,updated_at timestamptz,dispatched_at timestamptz
    );
    create table public.be_wayplan_review_v43 (
      wayplan_id text,review_status text,submitted_at timestamptz,reviewed_at timestamptz,
      dispatch_ready_at timestamptz,dispatched_at timestamptz
    );
    create table public.be_wayplan_membership_v40 (
      wayplan_id text,delivery_way_id text,membership_status text,vehicle_code text
    );
    create table public.be_wayplan_dispatch_stops (
      wayplan_id text,delivery_way_id text,waybill_no text,recipient_name text,recipient_phone text,
      township text,delivery_township text,recipient_township text,address text,delivery_address text,
      cod_amount numeric,amount_to_collect numeric,parcel_weight_kg numeric,stop_sequence int,
      rider_status text,stop_status text,warehouse_status text,scan_count int,delivered_at timestamptz
    );
    create table public.be_data_entry_parcel_details (
      delivery_way_id text,recipient_name text,contact_no_1 text,contact_no_2 text,township text,
      recipient_address text,actual_collect numeric,cod_amount numeric,delivery_charges numeric,
      delivery_fee numeric,weight_kg numeric,warehouse_status text,pickup_id text,merchant_id text,
      parcel_status text
    );
    create table public.be_dispatch_scans_v39 (wayplan_code text,delivery_way_id text,scan_status text);
    create table public.be_wayplan_items (
      wayplan_id text,wayplan_code text,delivery_way_id text,tracking_no text,dropoff_at timestamptz
    );
    create table public.be_waybill_ledger (delivery_way_id text,delivered_at timestamptz);
    create table public.be_provider_transfer_custody_v1 (
      delivery_way_id text,wayplan_id text,physically_handed_over_at timestamptz
    );
    insert into public.be_wayplan_dispatches(wayplan_id,wayplan_status,total_stops)
    values ('MIXED','CREATED',8),('CLEAN','CREATED',2),('OTHER-BRANCH','CREATED',1);
    insert into public.be_wayplan_review_v43(wayplan_id,review_status)
    select wayplan_id,'DISPATCH_READY' from public.be_wayplan_dispatches;
    insert into public.be_wayplan_membership_v40(wayplan_id,delivery_way_id,membership_status)
    values ('MIXED','SCHEDULED','READY_FOR_DISPATCH'),('MIXED','HOLD','ON_HOLD'),
      ('MIXED','DROPPED','READY_FOR_DISPATCH'),('MIXED','DELIVERED','READY_FOR_DISPATCH'),
      ('MIXED','PROVIDER','READY_FOR_DISPATCH'),('MIXED','FAILED','COMPLETED'),
      ('MIXED','REMOVED','CANCELLED'),('MIXED','READY','READY_FOR_DISPATCH'),
      ('CLEAN','READY-CLEAN','READY_FOR_DISPATCH'),('CLEAN','REMOVED-CLEAN','CANCELLED'),
      ('OTHER-BRANCH','BRANCH-PARCEL','READY_FOR_DISPATCH');
    insert into public.be_wayplan_dispatch_stops(wayplan_id,delivery_way_id,stop_status,rider_status)
    select wayplan_id,delivery_way_id,
      case when delivery_way_id='FAILED' then 'FAILED_DELIVERY' else 'READY_FOR_DISPATCH' end,'PENDING'
    from public.be_wayplan_membership_v40;
    insert into public.be_dispatch_scans_v39
    select wayplan_id,delivery_way_id,'SCANNED' from public.be_wayplan_membership_v40;
    insert into public.be_wayplan_items values
      ('MIXED',null,'DROPPED',null,now()),('OLD',null,'READY',null,now());
    insert into public.be_waybill_ledger values ('DELIVERED',now());
    insert into public.be_provider_transfer_custody_v1 values ('PROVIDER','MIXED',now());
  `);
  await db.exec(migration);
  const { rows:[access] }=await db.query(`
    select has_function_privilege('anon','public.be_dispatch_command_snapshot_v63()','execute') as anonymous,
      has_function_privilege('authenticated','public.be_dispatch_command_snapshot_v63()','execute') as authenticated
  `);
  assert.deepEqual(access,{anonymous:false,authenticated:true});
  const { rows:[{snapshot}] }=await db.query("select public.be_dispatch_command_snapshot_v63() as snapshot");
  const jobs=new Map(snapshot.jobs.map(job=>[job.internal_delivery_way_id,job]));
  for (const [id,status,active] of [
    ["HOLD","ON_HOLD",true],["SCHEDULED","ON_HOLD",true],
    ["DROPPED","DROP_OFF",false],["DELIVERED","DELIVERED",false],
    ["PROVIDER","HANDED_OVER_TO_PROVIDER",false],["REMOVED","REMOVED_FROM_WAYPLAN",false],
    ["FAILED","ATTEMPTED_FAILED",true],["READY","DISPATCH_READY",true],
  ]) {
    assert.equal(jobs.get(id).dispatch_status,status,id);
    assert.equal(jobs.get(id).dispatch_queue_active,active,id);
  }
  assert.equal(jobs.has("BRANCH-PARCEL"),false);
  const mixed=snapshot.wayplans.find(plan=>plan.wayplan_id==="MIXED");
  assert.equal(mixed.held_count,2);
  assert.equal(mixed.reconciliation_count,3);
  assert.equal(mixed.ready_count,1);
  assert.equal(mixed.scanned_count,1);
  assert.equal(mixed.publish_ready,false);
  assert.match(mixed.next_step,/Reconcile the route/);
  assert.equal(snapshot.stats.on_hold,2);
  assert.equal(snapshot.stats.delivered,2);
  const clean=snapshot.wayplans.find(plan=>plan.wayplan_id==="CLEAN");
  assert.equal(clean.parcel_count,1);
  assert.equal(clean.scanned_count,1);
  assert.equal(clean.publish_ready,true);
  const {rows:[{stops}]}=await db.query("select count(*)::int as stops from public.be_wayplan_dispatch_stops where wayplan_id='MIXED'");
  assert.equal(stops,8,"Historical stops remain in the original route");
  console.log("PASS dispatch status: parcel holds, drop-offs, removals, custody, route counts and branch scope");
} finally {
  await db.close();
}
