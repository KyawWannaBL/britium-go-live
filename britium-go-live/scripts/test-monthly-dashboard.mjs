import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const db = new PGlite();
try {
  await db.exec(`
    create schema auth;
    create role anon;
    create role authenticated;
    create role service_role;
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('test.uid',true),'')::uuid $$;
    create function public.be_current_role() returns text language sql stable as
      $$ select current_setting('test.role',true) $$;
    create function public.be_hr_dashboard() returns jsonb language sql stable as
      $$ select '{"summary":{"total_employees":20}}'::jsonb $$;
    create table be_user_account_registry(auth_user_id uuid,branch_code text,updated_at timestamptz);
    create table be_portal_pickup_requests(pickup_id text,branch_code text,pickup_status text,status text,created_at timestamptz);
    create table be_data_entry_parcel_details(pickup_id text,saved_at timestamptz);
    create table be_wayplan_dispatch_stops(delivery_way_id text,branch_code text,stop_status text,rider_status text,
      dispatch_status text,created_at timestamptz,delivered_at timestamptz,updated_at timestamptz,wayplan_id text);
    create table be_warehouse_receipts_v36(pickup_id text,parcel_sequence int,warehouse_entered_at timestamptz,
      scanned_at timestamptz,receiving_scan_skipped_at timestamptz);
    create table be_wayplan_dispatches(wayplan_id text,branch_code text);
    create table be_dispatch_scans_v39(delivery_way_id text,wayplan_code text,scanned_at timestamptz,scan_status text default 'SCANNED');
    create table be_warehouse_return_scans_v39(delivery_way_id text,pickup_id text,scanned_at timestamptz);
    create table be_wayplan_cod_settlements(delivery_way_id text,settlement_status text,created_at timestamptz,settled_at timestamptz);
    create table be_v_finance_merchant_settlement_queue_v2(delivery_way_id text,settlement_state text,created_at timestamptz,
      customer_total_collection numeric,merchant_final_settlement_amount numeric,merchant_receivable numeric,net_system_delivery_charge numeric,
      financial_settled_at timestamptz);
    create table be_mobile_workforce_accounts(role text,is_active bool);
    create table be_master_merchants(created_at timestamptz);
    create table be_marketing_leads(created_at timestamptz);
    create table be_bd_accounts(stage text,status text,expected_monthly_revenue numeric,created_at timestamptz);
    create table be_branch_offices(status text);
    create table be_branch_amendment_requests(approval_status text);
    create table be_branch_staff(id int);

    insert into be_user_account_registry values ('00000000-0000-0000-0000-000000000001','YGN',now());
    insert into be_portal_pickup_requests values
      ('OLD','YGN','PENDING',null,'2025-01-31 17:29:59+00'),
      ('YGN','YGN','COMPLETED',null,'2025-01-31 17:30:00+00'),
      ('MDY','MDY','PENDING',null,'2025-02-06 10:00:00+00'),
      ('END','YGN','PENDING',null,'2025-02-28 17:30:00+00');
    insert into be_data_entry_parcel_details values
      ('YGN','2025-02-01'),('YGN','2025-02-02'),('YGN',null),('MDY','2025-02-06'),('END','2025-02-28 17:30:00+00');
    insert into be_wayplan_dispatch_stops values
      ('WAY-1','YGN','FAILED_ATTEMPT',null,null,'2025-02-02',null,'2025-02-02','W1'),
      ('WAY-1','YGN','DELIVERED',null,null,'2025-02-03','2025-02-10','2025-02-10','W2'),
      ('WAY-2','MDY','DELIVERED',null,null,'2025-02-03','2025-02-11','2025-02-11','W3');
    insert into be_warehouse_receipts_v36 values
      ('YGN',1,'2025-02-02',null,null),('YGN',2,null,null,'2025-02-03'),('MDY',1,'2025-02-03',null,null);
    insert into be_wayplan_dispatches values ('W2','YGN'),('W3','MDY');
    insert into be_dispatch_scans_v39 values
      ('WAY-1','W2','2025-02-02','SCANNED'),('WAY-1','W2','2025-02-03','SCANNED'),
      ('WAY-2','W3','2025-02-03','SCANNED'),('REVERSED','W2','2025-02-03','REVERSED');
    insert into be_warehouse_return_scans_v39 values ('WAY-1','YGN','2025-02-02'),('WAY-2','MDY','2025-02-03');
    insert into be_wayplan_cod_settlements values
      ('WAY-1','SETTLED','2025-02-04','2025-02-05'),
      ('WAY-2','PENDING_SETTLEMENT','2025-02-05',null),('WAY-3','SETTLED','2025-01-05','2025-02-04');
    insert into be_v_finance_merchant_settlement_queue_v2 values
      ('way-1','WAITING_COD_REMITTANCE','2025-02-02',10000,6000,0,4000,null),
      ('WAY-2','SETTLED','2025-02-02',8000,4000,0,4000,'2025-03-01'),
      ('WAY-3','SETTLED','2025-01-02',5000,1000,0,4000,'2025-02-06');
    insert into be_master_merchants values ('2025-02-02');
    insert into be_marketing_leads values ('2025-02-02'),('2025-01-02');
    insert into be_bd_accounts values ('closed_won','active',500,'2025-02-02'),('closed_lost','inactive',400,'2025-02-02');
  `);
  const migration = process.argv[2] ?? "supabase/migrations/20261205131722_monthly_role_dashboard.sql";
  await db.exec(await readFile(migration, "utf8"));
  const call = async (month) => (await db.query(
    "select public.be_role_dashboard_monthly_v1($1::date) report", [month]
  )).rows[0].report;
  await assert.rejects(call("2025-02-01"), { code: "28000" });
  await db.exec("set test.uid='00000000-0000-0000-0000-000000000001'; set test.role='superadmin'");
  await assert.rejects(call("2025-02-02"), { code: "22023" });
  const feb = await call("2025-02-01");
  const jan = await call("2025-01-01");
  assert.equal(feb.operations.pickup_requests, 2);
  assert.equal(jan.operations.pickup_requests, 1);
  assert.equal(feb.operations.parcels_registered, 3);
  assert.equal(feb.operations.pickup_batches_registered, 2);
  assert.equal(feb.operations.delivered, 2);
  assert.equal(feb.operations.failed, 0);
  assert.deepEqual(feb.warehouse, { inbound: 3, dispatch: 2, returns: 2 });
  assert.deepEqual(feb.finance.cod, { total: 2, settled: 1, pending: 1, other: 0 });
  assert.equal(feb.finance.merchant.settled, 1);
  assert.equal(feb.finance.cod_settled_in_month, 2);
  assert.equal(feb.finance.merchant_settled_in_month, 1);
  assert.equal(feb.finance.cod_settled_waiting_merchant_remittance, 1);
  assert.equal(feb.finance.cod_expected, 18000);
  assert.equal(jan.finance.cod_expected, 5000);
  assert.equal(feb.growth.leads, 1);
  assert.equal(feb.hr.total_employees, 20);
  await db.exec("set test.role='warehouse'");
  const branch = await call("2025-02-01");
  assert.equal(branch.operations.pickup_requests, 1);
  assert.equal(branch.operations.delivered, 1);
  assert.deepEqual(branch.warehouse, { inbound: 2, dispatch: 1, returns: 1 });
  assert.deepEqual(branch.finance, {});
  await db.exec("set test.role='finance'");
  assert.deepEqual((await call("2025-02-01")).operations, {});
  const permissions = await db.query(
    "select has_function_privilege('anon','public.be_role_dashboard_monthly_v1(date)','execute') as anonymous"
  );
  assert.equal(permissions.rows[0].anonymous, false);
  console.log("Monthly dashboard PASS: Myanmar month boundaries, distinct parcel counts, reconciliation and role scope.");
} finally {
  await db.close();
}
