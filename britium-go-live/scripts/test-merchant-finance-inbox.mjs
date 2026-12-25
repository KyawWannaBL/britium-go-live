import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";

const migration = await readFile(new URL("../supabase/migrations/20261130124903_merchant_finance_inbox.sql", import.meta.url),"utf8");
const multiParcelMigration = await readFile(new URL("../supabase/migrations/20261201050000_merchant_finance_multi_parcel_messages.sql", import.meta.url),"utf8");
const original = await readFile(new URL("../supabase/migrations/20261127224605_merchant_portal_britium_workflow.sql", import.meta.url),"utf8");
const identity = original.slice(original.indexOf("create or replace function private.be_merchant_portal_identity_v2"),
  original.indexOf("create or replace function private.be_merchant_portal_workflow_impl"));
const a="00000000-0000-0000-0000-000000000001", b="00000000-0000-0000-0000-000000000002", finance="00000000-0000-0000-0000-000000000003";
const inquiry="10000000-0000-0000-0000-000000000001";
const batchInquiry="10000000-0000-0000-0000-000000000002";

test("pending settlements, Finance inquiry round trip, and journey stay bound to the correct parcel and merchant",async()=>{
 const db=new PGlite();
 try {
  await db.exec(`
    create role anon;
    create role authenticated;
    create schema private;
    create schema auth;
    grant usage on schema private to authenticated;
    create function auth.uid() returns uuid language sql stable as
      'select nullif(current_setting(''request.jwt.claim.sub'',true),'''')::uuid';
    create function public.be_finance_actor_access_v3() returns table(access_role text)
      language sql stable as 'select case when auth.uid()=''${finance}'' then ''FINANCE'' else ''MERCHANT'' end';
    create table public.be_merchant_accounts(auth_user_id uuid,status text,merchant_code text,merchant_name text);
    create table public.be_user_account_registry(auth_user_id uuid,active bool,is_active bool,status text,role text);
    create table public.be_v_finance_merchant_settlement_queue_v2(parcel_id int,merchant_id text,delivery_way_id text,recipient_name text,township text,
      created_at timestamptz,customer_total_collection numeric,merchant_final_settlement_amount numeric,settlement_state text,
      status text,financial_settled_at timestamptz,calculated_at timestamptz,settlement_eligible boolean);
    create table public.be_finance_settlement_batch_items_v3(parcel_id int,active boolean,merchant_id text,batch_id int,merchant_final_settlement_amount numeric);
    create table public.be_finance_settlement_batches_v3(id int,merchant_id text,status text,payment_status text,batch_number text,created_at timestamptz);
    create table public.be_finance_settlement_parcel_control_v3(parcel_id int,financial_hold boolean);
    create table public.be_finance_settlement_disputes_v3(parcel_id int,status text);
    create table private.be_merchant_shipments_v2(delivery_way_id text,pickup_id text,merchant_code text,last_return_scanned_at timestamptz,
      provider_outcome text,rider_status text,status text,dispatch_status text,delivered_at timestamptz,updated_at timestamptz,created_at timestamptz);
    create table public.be_data_entry_parcel_details(delivery_way_id text,merchant_id text,saved_at timestamptz,created_at timestamptz,
      printed_at timestamptz,inbound_scanned_at timestamptz,dispatch_scanned_at timestamptz,return_scanned_at timestamptz,updated_at timestamptz);
    create table public.be_portal_pickup_requests(pickup_id text,merchant_code text,created_at timestamptz,assigned_at timestamptz,
      pickup_collected_at timestamptz,updated_at timestamptz);
    create table public.be_v_harmonized_parcel_monitor_v1(delivery_way_id text,physically_handed_over_at timestamptz,delivered_at timestamptz,last_return_scanned_at timestamptz);
    create table public.be_parcel_status_timeline(delivery_way_id text,status_code text,created_at timestamptz,status_label text);
    create table public.be_rider_delivery_events(way_id text,status text,event_type text,action_type text,created_at timestamptz,remarks text);
    insert into public.be_merchant_accounts values ('${a}','ACTIVE','ABC','Merchant A'),('${b}','ACTIVE','DEF','Merchant B');
    insert into public.be_user_account_registry values ('${a}',true,true,'active','merchant'),('${b}',true,true,'active','merchant');
    insert into public.be_v_finance_merchant_settlement_queue_v2 values
      (1,'ABC','WAY-1','Recipient 1','Yangon',now(),100,76,'WAITING_COD_REMITTANCE','DELIVERED',null,now(),false),
      (2,'ABC','WAY-2','Recipient 2','Yangon',now(),100,76,'READY_TO_SETTLE','DELIVERED',null,now(),true),
      (3,'ABC','WAY-3','Recipient 3','Yangon',now(),100,76,'READY_TO_SETTLE','DELIVERED',null,now(),true),
      (4,'ABC','WAY-4','Recipient 4','Yangon',now(),100,76,'WAITING_DELIVERY','IN_TRANSIT',null,now(),false),
      (5,'DEF','WAY-5','Other recipient','Yangon',now(),100,76,'READY_TO_SETTLE','DELIVERED',null,now(),true),
      (6,'ABC','WAY-6','Recipient 6','Yangon',now(),100,76,'READY_TO_SETTLE','DELIVERED',null,now(),true);
    insert into public.be_finance_settlement_batches_v3 values
      (2,'ABC','PARTIALLY_PAID','PARTIALLY_PAID','BATCH-2',now()),(3,'ABC','PAID','PAID','BATCH-3',now());
    insert into public.be_finance_settlement_batch_items_v3 values (2,true,'ABC',2,81),(3,true,'ABC',3,76);
    insert into public.be_finance_settlement_parcel_control_v3 values (6,true);
    insert into private.be_merchant_shipments_v2 values
      ('WAY-1','P-1','ABC',null,null,null,'DELIVERED','DISPATCHED',now(),now(),now()),
      ('WAY-4','P-1','ABC',null,null,null,'REGISTERED','DISPATCHED',null,now(),now()),
      ('WAY-5','P-2','DEF',null,null,null,'DELIVERED','DISPATCHED',now(),now(),now());
    insert into public.be_data_entry_parcel_details values ('WAY-1','ABC','2026-11-29 07:00Z',null,'2026-11-29 08:00Z','2026-11-29 09:00Z','2026-11-29 10:00Z',null,now());
    insert into public.be_portal_pickup_requests values ('P-1','ABC','2026-11-29 05:00Z',null,'2026-11-29 06:00Z',now());
    insert into public.be_v_harmonized_parcel_monitor_v1 values ('WAY-1','2026-11-29 11:00Z','2026-11-29 15:00Z',null);
    insert into public.be_parcel_status_timeline values ('WAY-1','PRIVATE_NOTE','2026-11-29 13:00Z','Never disclose'),
      ('WAY-1','DELIVERED','2026-11-29 15:00Z','Internal speaking notes');
    insert into public.be_rider_delivery_events values ('WAY-1',null,'ATTEMPTED_FAILED',null,'2026-11-29 14:00Z','Internal rider remarks');
  `);
  await db.exec(identity + migration + multiParcelMigration);
  const user=async id=>db.exec(`reset role; set request.jwt.claim.sub='${id}';set role authenticated`);
  const call=async(action,payload={})=>(await db.query("select public.be_merchant_finance_workspace($1,$2::jsonb) as r",[action,JSON.stringify(payload)])).rows[0].r;
  await db.exec("set role anon");
  await assert.rejects(call("pending"),/permission denied/);
  await user(a);
  const page=await call("pending");
  assert.deepEqual(page.rows.map(row=>[row.delivery_way_id,row.settlement_state,row.parcel_net]),[
    ["WAY-1","WAITING_COD_REMITTANCE",76],["WAY-2","PARTIALLY_PAID",81],["WAY-6","ON_HOLD",76]
  ]);
  assert.deepEqual((await call("pending",{search:"batch-2"})).rows.map(row=>row.delivery_way_id),["WAY-2"]);
  const summary=await call("dashboard");
  assert.deepEqual([summary.total,summary.delivered,summary.in_transit,summary.pending_settlement],[2,1,1,3]);
  const events=await call("journey",{way:"WAY-1"});
  assert.deepEqual(events.map(row=>row.status_code),["DELIVERED","DELIVERY_FAILED","PROVIDER_HANDOVER","DISPATCHED","WAREHOUSE_RECEIVED","WAYBILL_PRINTED","REGISTERED","PICKUP_COLLECTED","PICKUP_REQUESTED"]);
  assert.ok(events.every(row=>Object.keys(row).sort().join(",")==="at,status_code"));
  await assert.rejects(call("journey",{way:"WAY-5"}),/unavailable/);
  await assert.rejects(call("send",{id:inquiry,way:"WAY-5",message:"Wrong merchant message"}),/no longer listed/);
  await assert.rejects(call("send",{id:inquiry,way:"WAY-3",message:"Already settled"}),/no longer listed/);
  const payload={id:inquiry,way:"WAY-1",message:"Please review this parcel."};
  await call("send",payload); await call("send",payload);
  assert.equal((await call("messages")).rows.length,1);
  await assert.rejects(call("finance_reply",{id:inquiry,message:"Not Finance"}),/Finance access/);
  await user(b);
  assert.deepEqual((await call("messages")).rows,[]);
  await assert.rejects(call("finance_inbox"),/Finance access/);
  await user(finance);
  assert.equal((await call("finance_inbox")).rows[0].delivery_way_id,"WAY-1");
  await call("finance_reply",{id:inquiry,message:"Finance is reviewing the remittance."});
  assert.deepEqual((await call("finance_inbox")).rows,[]);
  assert.equal((await call("finance_inbox",{filter:"all"})).rows.length,1);
  await user(a);
  assert.equal((await call("messages")).rows[0].reply,"Finance is reviewing the remittance.");

  const batch={id:batchInquiry,ways:["WAY-2","WAY-1"],message:"Please review both parcels."};
  await assert.rejects(call("send_batch",{...batch,ways:["WAY-1","WAY-5"]}),/still pending/);
  await assert.rejects(call("send_batch",{...batch,ways:["WAY-1","WAY-3"]}),/still pending/);
  await assert.rejects(call("send_batch",{...batch,ways:["WAY-1","WAY-1"]}),/between 2 and 100/);
  await assert.rejects(call("send_batch",{...batch,ways:["WAY-1",true]}),/between 2 and 100/);
  assert.equal((await call("messages")).rows.length,1);
  assert.equal((await call("send_batch",batch)).id,batchInquiry);
  assert.equal((await call("send_batch",{...batch,ways:["WAY-1","WAY-2"]})).id,batchInquiry);
  assert.deepEqual((await call("messages",{search:"WAY-2"})).rows.map(row=>row.delivery_way_ids),[["WAY-1","WAY-2"]]);
  await user(b);
  assert.deepEqual((await call("messages")).rows,[]);
  await assert.rejects(call("send_batch",batch),/still pending/);
  await user(finance);
  const inbox=await call("finance_inbox",{search:"WAY-2"});
  assert.equal(inbox.rows.length,1);
  assert.equal(inbox.rows[0].id,batchInquiry);
  assert.deepEqual(inbox.rows[0].delivery_way_ids,["WAY-1","WAY-2"]);
  await call("finance_reply",{id:batchInquiry,message:"We reviewed both parcels."});
  await db.exec("reset role; update public.be_v_finance_merchant_settlement_queue_v2 set financial_settled_at=now() where delivery_way_id='WAY-2';");
  await user(a);
  assert.equal((await call("send_batch",batch)).id,batchInquiry);
  const messages=(await call("messages")).rows;
  assert.equal(messages.length,2);
  assert.equal(messages.find(row=>row.id===batchInquiry).reply,"We reviewed both parcels.");
 } finally {
  await db.close();
 }
});
