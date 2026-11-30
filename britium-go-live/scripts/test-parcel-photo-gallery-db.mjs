import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

const db = new PGlite();
const migration = readFileSync(new URL("../supabase/migrations/20261201033000_parcel_photo_gallery.sql", import.meta.url), "utf8");
try {
  await db.exec(`
    create schema auth;
    create role anon;
    create role authenticated;
    create function auth.uid() returns uuid language sql stable as
      $$select nullif(current_setting('test.uid',true),'')::uuid$$;
    create function public.be_current_user_role() returns text language sql stable as
      $$select current_setting('test.role',true)$$;
    create function public.be_current_role() returns text language sql stable as $$select ''::text$$;
    create function public.be_employee_can_access_territory(uuid,text,text,text) returns boolean language sql stable as
      $$select coalesce($3=current_setting('test.township',true),false)$$;
    create function public.be_cs_resolve_parcel_branch(jsonb) returns text language sql stable as
      $$select $1->>'branch_code'$$;
    create table public.be_user_account_registry (
      auth_user_id uuid, active boolean, is_active boolean, status text, branch_code text, role_code text
    );
    create table public.be_portal_pickup_requests (
      pickup_id text, merchant_name text, merchant_code text, branch_code text, pickup_township text, updated_at timestamptz default now()
    );
    create table public.be_data_entry_parcel_details (
      id uuid primary key default gen_random_uuid(), pickup_id text, delivery_way_id text, parcel_sequence integer,
      merchant_id text, financial_quote jsonb, township text, branch_code text, proof_photo_path text,
      created_at timestamptz default now(), updated_at timestamptz default now(), saved_at timestamptz
    );
    create table public.be_pickup_parcel_verifications (
      id uuid primary key default gen_random_uuid(), pickup_id text, delivery_way_id text, parcel_sequence integer, merchant_code text,
      photo_taken_at timestamptz, verified_at timestamptz, created_at timestamptz,
      proof_photo_url text, proof_photo_path text
    );
    create table public.be_wayplan_dispatch_stops (
      id uuid primary key default gen_random_uuid(), pickup_id text, delivery_way_id text, branch_code text, township text,
      created_at timestamptz, updated_at timestamptz, rider_action_at timestamptz, delivered_at timestamptz, rider_proof_url text, proof_url text
    );
    create table public.be_delivery_proofs (
      id uuid primary key default gen_random_uuid(), pickup_id text, delivery_way_id text, created_at timestamptz, proof_photo_url text, proof_photo_data_url text
    );
    insert into public.be_user_account_registry values
      ('00000000-0000-0000-0000-000000000001',true,true,'active','YGN','warehouse'),
      ('00000000-0000-0000-0000-000000000001',true,true,'active','MDY','data_entry'),
      ('00000000-0000-0000-0000-000000000001',false,false,'disabled','NPT','warehouse');
    insert into public.be_portal_pickup_requests (pickup_id,merchant_name,merchant_code,branch_code,pickup_township)
    values ('YGN-BATCH','Consolidated','BBB','YGN','Hlaing'),('MDY-BATCH','Mandalay Shop','MDS','MDY','Aungmyethazan');
    insert into public.be_data_entry_parcel_details
      (pickup_id,delivery_way_id,parcel_sequence,financial_quote,township,branch_code)
      values ('YGN-BATCH','YGN-CANONICAL',1,'{"source_merchant_name":"Original Shop","source_merchant_code":"ORG"}','Hlaing','YGN');
    insert into public.be_pickup_parcel_verifications
      (pickup_id,delivery_way_id,parcel_sequence,photo_taken_at,proof_photo_url,proof_photo_path) values
      ('YGN-BATCH','YGN-TEMP',1,'2026-11-29 17:30Z','https://example.supabase.co/storage/v1/object/sign/rider-proofs/pickup.jpg?token=discard',null),
      ('YGN-BATCH','YGN-TEMP',2,'2026-11-30 17:30Z',null,'rider-proofs/unregistered.jpg'),
      ('MDY-BATCH','MDY-ONLY',1,'2026-11-30 00:00Z',null,'rider-proofs/mdy.jpg');
    insert into public.be_wayplan_dispatch_stops (pickup_id,delivery_way_id,delivered_at,rider_proof_url)
    values ('YGN-BATCH','YGN-CANONICAL','2026-11-30 12:00Z','rider-proofs/delivered.jpg');
    insert into public.be_delivery_proofs (pickup_id,delivery_way_id,created_at,proof_photo_url)
    values ('YGN-BATCH','YGN-CANONICAL','2026-11-30 12:00Z','rider-proofs/delivered.jpg');
  `);
  await db.exec(migration);

  async function selectPhotos(from = null, through = null, merchant = null, reference = null, kind = null, offset = 0) {
    return (await db.query("select * from public.be_parcel_photo_gallery_v1($1,$2,$3,$4,$5,$6)", [from, through, merchant, reference, kind, offset])).rows;
  }
  await assert.rejects(() => selectPhotos(), /PARCEL_PHOTO_ACCESS_REQUIRED/);
  await db.exec("set test.uid='00000000-0000-0000-0000-000000000001'; set test.role='merchant';");
  await assert.rejects(() => selectPhotos(), /PARCEL_PHOTO_ACCESS_REQUIRED/);
  await db.exec("set test.role='warehouse';");
  const visible = await selectPhotos();
  assert.equal(visible.length, 3);
  assert.ok(visible.every(row => row.pickup_id === "YGN-BATCH"));
  assert.equal(visible.filter(row => row.evidence_kind === "DELIVERY").length, 1);
  const dateAndMerchant = await selectPhotos("2026-11-30", "2026-11-30", "org", "ygn-canonical", "PICKUP");
  assert.equal(dateAndMerchant.length, 1);
  assert.equal(dateAndMerchant[0].merchant_name, "Original Shop");
  assert.match(dateAndMerchant[0].photo_ref, /pickup\.jpg$/);
  assert.equal((await selectPhotos("2026-11-30", "2026-11-30", null, null, "PICKUP")).length, 1);
  assert.equal((await selectPhotos(null, null, null, "MDY-ONLY")).length, 0);
  await db.exec("set test.township='Aungmyethazan';");
  assert.equal((await selectPhotos(null, null, null, "MDY-ONLY")).length, 1);
  await db.exec("set test.role='superadmin'; reset test.township;");
  assert.equal((await selectPhotos()).length, 4);
  await assert.rejects(() => selectPhotos("2026-12-01", "2026-11-30"), /INVALID_PARCEL_PHOTO_FILTERS/);

  await db.exec(`
    insert into public.be_pickup_parcel_verifications (pickup_id,parcel_sequence,photo_taken_at,proof_photo_path)
    select 'YGN-BATCH', n + 10, '2026-12-01 01:00Z', 'rider-proofs/batch-' || n || '.jpg'
    from generate_series(1,22) n;
    set role authenticated;
  `);
  assert.equal((await selectPhotos()).length, 21);
  assert.equal((await selectPhotos(null, null, null, null, null, 20)).length, 6);
  await db.exec("reset role; set role anon;");
  await assert.rejects(() => selectPhotos(), /permission denied/);

  await db.exec(`
    reset role;
    create schema private;
    create table private.be_merchant_photo_test_accounts (user_id uuid, merchant_code text);
    insert into private.be_merchant_photo_test_accounts values
      ('00000000-0000-0000-0000-000000000001','ORG'),
      ('00000000-0000-0000-0000-000000000002','MDS');
    create function private.be_merchant_portal_identity_v2() returns jsonb language plpgsql stable as $$
    declare code text;
    begin
      select a.merchant_code into code from private.be_merchant_photo_test_accounts a where a.user_id=auth.uid();
      if not found then raise exception 'An active merchant login is required.' using errcode='42501'; end if;
      return jsonb_build_object('merchant_code',code,'merchant_name',code);
    end $$;
    create table private.be_merchant_shipments_v2 (delivery_way_id text,pickup_id text,waybill_no text,merchant_code text);
    insert into private.be_merchant_shipments_v2 values
      ('YGN-CANONICAL','YGN-BATCH','BILL-1','ORG'),('MDY-ONLY','MDY-BATCH','BILL-2','MDS'),
      ('SHARED-WAY','MDY-BATCH','BILL-3','MDS'),('SHARED-WAY','YGN-BATCH','BILL-4','ORG');
    update public.be_data_entry_parcel_details set merchant_id='ORG' where delivery_way_id='YGN-CANONICAL';
    update public.be_pickup_parcel_verifications set merchant_code=case pickup_id when 'MDY-BATCH' then 'MDS' else 'BBB' end;
    insert into public.be_wayplan_dispatch_stops (pickup_id,delivery_way_id,delivered_at,rider_proof_url)
    values ('MDY-BATCH','SHARED-WAY','2026-11-30 13:00Z','rider-proofs/mdy-shared.jpg'),
      (null,'SHARED-WAY','2026-11-30 14:00Z','rider-proofs/ambiguous.jpg');
  `);
  await db.exec(readFileSync(new URL("../supabase/migrations/20261201040000_merchant_parcel_photos.sql", import.meta.url), "utf8"));
  const merchantPhotos = async (reference = null) => (await db.query(
    "select * from public.be_merchant_parcel_photos_v1(p_reference => $1)", [reference]
  )).rows;
  await db.exec("set role authenticated;");
  const own = await merchantPhotos("BILL-1");
  assert.deepEqual(own.map(row => row.evidence_kind), ["DELIVERY", "PICKUP"]);
  assert.ok(own.every(row => row.merchant_code === "ORG"));
  assert.equal((await merchantPhotos("MDY-ONLY")).length, 0);
  assert.equal((await merchantPhotos("SHARED-WAY")).length, 0);
  await db.exec("set test.uid='00000000-0000-0000-0000-000000000002';");
  assert.equal((await merchantPhotos("BILL-1")).length, 0);
  assert.equal((await merchantPhotos("MDY-ONLY")).length, 1);
  assert.equal((await merchantPhotos("SHARED-WAY"))[0].photo_ref, "rider-proofs/mdy-shared.jpg");
  await db.exec("set test.uid='00000000-0000-0000-0000-000000000003';");
  await assert.rejects(() => merchantPhotos(), /active merchant login/);
  await db.exec("reset role; set role anon;");
  await assert.rejects(() => merchantPhotos(), /permission denied/);
  console.log("PASS merchant gallery: verified accounts, consolidated pickup ownership, cross-merchant denial and ambiguous delivery rejection");
  await db.exec(`
    reset role;
    create table public.merchant_master (
      merchant_code text, merchant_id text, merchant_name text, business_name text, sender_name text,
      updated_at timestamptz, is_active boolean, active boolean, is_deleted boolean,
      status text, merchant_status text, account_status text
    );
    insert into public.merchant_master (merchant_code,merchant_name,is_active,updated_at) values
      ('ORG','Original Shop',true,'2026-11-30'),('org','Old name',true,'2026-11-01'),
      ('MDS','Mandalay Shop',true,'2026-11-30'),('HID','Inactive merchant',false,'2026-11-30');
    update public.be_portal_pickup_requests set merchant_name='ORG Reseller' where pickup_id='MDY-BATCH';
  `);
  await db.exec(readFileSync(new URL("../supabase/migrations/20261201043000_parcel_photo_merchant_master.sql", import.meta.url), "utf8"));
  const dropdown = async () => (await db.query("select * from public.be_parcel_photo_merchant_options_v1()")).rows;
  await db.exec("set test.role='superadmin'; set role authenticated;");
  assert.deepEqual(await dropdown(), [
    {merchant_code:"MDS",merchant_name:"Mandalay Shop"}, {merchant_code:"ORG",merchant_name:"Original Shop"},
  ]);
  const exact = await selectPhotos(null, null, "org");
  assert.equal(exact.length, 2);
  assert.ok(exact.every(photo => photo.merchant_code === "ORG" && photo.way_id === "YGN-CANONICAL"));
  assert.equal((await selectPhotos(null, null, "OR")).length, 0);
  await db.exec("set test.role='merchant';");
  await assert.rejects(dropdown, /PARCEL_PHOTO_ACCESS_REQUIRED/);
  await db.exec("reset role; set role anon;");
  await assert.rejects(dropdown, /permission denied/);
  console.log("PASS staff merchant dropdown: active master data, deduplicated labels, exact codes and role boundary");
  await db.exec(`
    reset role;
    create or replace function public.be_current_role() returns text language sql stable as
      $$select current_setting('test.role',true)$$;
    create table public.be_employee_territory_assignments (
      user_id uuid,active boolean,can_read boolean,scope_type text,branch_code text
    );
    create table public.be_branch_parcel_transfers_v1 (id uuid primary key,to_branch text);
    create table public.be_branch_parcel_transfer_items_v1 (
      transfer_id uuid,delivery_way_id text,received_at timestamptz
    );
    insert into public.be_user_account_registry values
      ('00000000-0000-0000-0000-000000000004',true,true,'active','MDY','branch_staff'),
      ('00000000-0000-0000-0000-000000000005',true,true,'active','YGN','finance'),
      ('00000000-0000-0000-0000-000000000006',true,true,'active','MDY','finance'),
      ('00000000-0000-0000-0000-000000000007',true,true,'active','MDY','branch_staff');
    insert into public.be_employee_territory_assignments values
      ('00000000-0000-0000-0000-000000000004',true,true,'BRANCH','MDY');
  `);
  const branchControls = readFileSync(new URL("../supabase/migrations/20261029125049_mandalay_branch_controls.sql", import.meta.url), "utf8");
  await db.exec(branchControls.slice(0, branchControls.indexOf("revoke all on function public.be_branch_control_scope_v1")));
  await db.exec(branchControls.slice(
    branchControls.indexOf("create or replace function public.be_branch_parcel_at_v1"),
    branchControls.indexOf("revoke all on function public.be_branch_parcel_at_v1"),
  ));
  await db.exec(readFileSync(new URL("../supabase/migrations/20261201053000_finance_branch_parcel_photos.sql", import.meta.url), "utf8"));
  const branchPhotos = async (branch, reference) => (await db.query(
    "select * from public.be_branch_parcel_photo_gallery_v1(p_branch=>$1,p_reference=>$2)", [branch,reference],
  )).rows;
  await db.exec("set test.uid='00000000-0000-0000-0000-000000000004'; set test.role='branch_staff'; set test.township='Hlaing'; set role authenticated;");
  assert.ok((await branchPhotos("MDY","MDY-BATCH")).length > 0);
  await assert.rejects(() => branchPhotos("YGN",null), /BRANCH_SCOPE_DENIED/);
  assert.equal((await selectPhotos(null,null,null,"YGN-CANONICAL")).length, 0);
  await db.exec(`
    reset role;
    insert into public.be_branch_parcel_transfers_v1 values ('10000000-0000-0000-0000-000000000001','MDY');
    insert into public.be_branch_parcel_transfer_items_v1 values ('10000000-0000-0000-0000-000000000001','YGN-CANONICAL',null);
    set role authenticated;
  `);
  assert.equal((await branchPhotos("MDY","YGN-CANONICAL")).length, 0);
  await db.exec("reset role; update public.be_branch_parcel_transfer_items_v1 set received_at=now(); set role authenticated;");
  assert.equal((await branchPhotos("MDY","YGN-CANONICAL")).length, 2);
  await db.exec("set test.uid='00000000-0000-0000-0000-000000000007';");
  await assert.rejects(() => branchPhotos("MDY",null), /BRANCH_SCOPE_DENIED/);
  await db.exec("set test.role='finance'; set test.uid='00000000-0000-0000-0000-000000000006';");
  assert.equal((await branchPhotos("MDY","YGN-CANONICAL")).length, 2);
  await assert.rejects(() => branchPhotos("YGN",null), /BRANCH_SCOPE_DENIED/);
  assert.equal((await selectPhotos(null,null,null,"unmatched")).length, 0);
  await db.exec("set test.uid='00000000-0000-0000-0000-000000000005';");
  assert.equal((await selectPhotos(null,null,null,"YGN-CANONICAL")).length, 2);
  assert.ok((await selectPhotos(null,null,null,"MDY-BATCH")).length > 0);
  assert.equal((await dropdown()).length, 2);
  await db.exec("set test.role='merchant';");
  await assert.rejects(() => branchPhotos("MDY",null), /PARCEL_PHOTO_ACCESS_REQUIRED/);
  await db.exec("reset role; set role anon;");
  await assert.rejects(() => branchPhotos("MDY",null), /permission denied/);
  console.log("PASS Finance and Branch Office gallery: HQ oversight, branch scope, transfer receipt and restricted access");
  console.log("PASS parcel photos: access control, territorial scope, Myanmar dates, merchant/Way filters, deduplication and bounded pages");
} finally {
  await db.close();
}
