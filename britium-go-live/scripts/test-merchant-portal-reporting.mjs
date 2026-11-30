import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";

const reporting = await readFile(new URL("../supabase/migrations/20261130122830_merchant_portal_reporting.sql", import.meta.url), "utf8");
const workflow = await readFile(new URL("../supabase/migrations/20261127224605_merchant_portal_britium_workflow.sql", import.meta.url), "utf8");
const identity = workflow.slice(workflow.indexOf("create or replace function private.be_merchant_portal_identity_v2"),
  workflow.indexOf("create or replace function private.be_merchant_portal_workflow_impl"));
const own = "00000000-0000-0000-0000-000000000001";
const other = "00000000-0000-0000-0000-000000000002";
const draft = "00000000-0000-0000-0000-000000000003";
const uid = "10000000-0000-0000-0000-000000000001";
const staff = "10000000-0000-0000-0000-000000000002";

test("merchant reports scope every record, page waybills, and preserve recorded settlement totals", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create schema private;
      create schema auth;
      create role anon;
      create role authenticated;
      grant usage on schema private to authenticated;
      create function auth.uid() returns uuid language sql stable as
        'select nullif(current_setting(''request.jwt.claim.sub'',true),'''')::uuid';
      create table public.be_merchant_accounts(auth_user_id uuid, status text, merchant_code text, merchant_name text);
      create table public.be_user_account_registry(auth_user_id uuid, active bool, is_active bool, status text, role text);
      create table private.be_merchant_shipments_v2(
        delivery_way_id text, waybill_no text, pickup_id text, recipient_name text, recipient_phone text, recipient_address text,
        township text, cod_amount numeric, created_at timestamptz, updated_at timestamptz, last_return_scanned_at timestamptz,
        delivered_at timestamptz, provider_outcome text, rider_status text, dispatch_status text,
        warehouse_status text, status text, merchant_code text);
      create table public.be_portal_pickup_requests(pickup_id text, merchant_code text, pickup_date date);
      create table public.be_data_entry_parcel_details(
        delivery_way_id text, merchant_id text, cod_amount numeric, item_price numeric, delivery_charges numeric,
        merchant_stated_total_amount numeric, amount_entry_type text, financial_quote jsonb, surcharge numeric, updated_at timestamptz);
      create table public.be_finance_settlement_batches_v3(
        id uuid, batch_number text, merchant_id text, created_at timestamptz, status text, batch_net_payable numeric,
        paid_amount numeric, outstanding_amount numeric, payment_method text, parcel_settlement_total numeric,
        batch_credits numeric, batch_deductions numeric, advance_recovery numeric, withholding_tax numeric);
      create table public.be_finance_settlement_batch_items_v3(
        batch_id uuid, active bool, merchant_id text, delivery_way_id text, delivered_date date, recipient_name text,
        merchant_final_settlement_amount numeric, other_merchant_credits numeric, merchant_payable_charges numeric, source_snapshot jsonb);
      create table public.be_finance_settlement_payments_v3(
        batch_id uuid, status text, payment_method text, payment_group_reference text, payment_reference text);
      insert into public.be_merchant_accounts values ('${uid}','ACTIVE','ABC','Test merchant');
      insert into public.be_user_account_registry values ('${uid}',true,true,'active','merchant'),('${staff}',true,true,'active','superadmin');
      insert into public.be_portal_pickup_requests values ('PICKUP-1','ABC','2026-11-30');
      insert into private.be_merchant_shipments_v2
        (delivery_way_id,waybill_no,pickup_id,recipient_name,recipient_phone,recipient_address,township,cod_amount,created_at,status,merchant_code)
      select 'WAY-'||lpad(n::text,2,'0'),'BILL-'||n,'PICKUP-1','Recipient '||n,'09'||n,'Address','Yangon',10,'2026-11-30T00:00Z','REGISTERED','ABC'
        from generate_series(1,27) n;
      insert into private.be_merchant_shipments_v2 (delivery_way_id,created_at,status,merchant_code)
        values ('WAY-OTHER','2026-11-30T00:00Z','REGISTERED','DEF'),
               ('WAY-PREV','2026-11-29T16:00Z','REGISTERED','ABC');
      insert into public.be_data_entry_parcel_details values ('WAY-01','ABC',115,95,20,null,
        'ITEM_PRICE_PLUS_DECLARED_DELIVERY','{"base_tariff":18,"maximum_delivery_fee":23}',2,now());
      insert into public.be_finance_settlement_batches_v3 values
        ('${own}','FS-ABC','ABC',now(),'PAID',106,106,0,'KBZPay',105,1,0,0,0),
        ('${other}','FS-DEF','DEF',now(),'PAID',900,900,0,'Bank',900,0,0,0,0),
        ('${draft}','FS-DRAFT','ABC',now(),'DRAFT',20,0,20,'Cash',20,0,0,0,0);
      insert into public.be_finance_settlement_batch_items_v3 values
        ('${own}',true,'ABC','WAY-01','2026-11-30','Recipient 1',105,7,2,'{"pickup_date":"2026-11-28"}'),
        ('${own}',true,'DEF','WAY-OTHER','2026-11-30','Other recipient',900,0,0,null),
        ('${own}',false,'ABC','WAY-OLD','2026-11-30','Removed recipient',50,0,0,null);
      insert into public.be_finance_settlement_payments_v3 values
        ('${own}','CONFIRMED','KBZPay','TEST-REF',null),('${own}','PENDING','Bank',null,'PENDING-REF');
    `);
    await db.exec(identity + reporting);
    await db.exec("set role anon");
    await assert.rejects(db.query("select public.be_merchant_portal_reporting('statements')"), /permission denied/);
    await db.exec(`reset role; set request.jwt.claim.sub = '${staff}'; set role authenticated`);
    await assert.rejects(db.query("select public.be_merchant_portal_reporting('statements')"), /active merchant login/);
    await db.exec(`set request.jwt.claim.sub = '${uid}'`);
    const call = async (action, payload = {}) =>
      (await db.query("select public.be_merchant_portal_reporting($1, $2::jsonb) as result", [action, JSON.stringify(payload)])).rows[0].result;
    const page = await call("shipments", {from:"2026-11-30", to:"2026-11-30"});
    assert.equal(page.total, 27);
    assert.equal(page.rows.length, 25);
    assert.equal(page.rows[0].cod_amount, 115);
    assert.equal(page.rows[0].settlement_status, "PAID");
    assert.equal((await call("shipments", {page:2,from:"2026-11-30",to:"2026-11-30"})).rows.length, 2);
    assert.deepEqual((await call("shipments", {search:"BILL-27", township:"Yangon"})).rows.map(r => r.delivery_way_id), ["WAY-27"]);
    assert.equal((await call("shipments", {search:"WAY-OTHER"})).total, 0);
    assert.equal((await call("waybill", {id:"WAY-01"})).declared_cod, 115);
    assert.equal(await call("waybill", {id:"WAY-OTHER"}), null);
    assert.deepEqual((await call("statements")).map(b => [b.id,b.parcel_count,b.batch_net_payable]), [[own,1,106]]);
    const statement = await call("statement", {id:own});
    assert.equal(statement.reference, "TEST-REF");
    assert.deepEqual(statement.items, [{waybill:"WAY-01", pickup_date:"2026-11-28", delivered_date:"2026-11-30", recipient:"Recipient 1", base:100, credit:7, charge:2, net:105}]);
    assert.equal(statement.batch_net_payable, 106);
    await assert.rejects(call("statement", {id:other}), /statement is unavailable/);
    await assert.rejects(call("statement", {id:draft}), /statement is unavailable/);
  } finally {
    await db.close();
  }
});
