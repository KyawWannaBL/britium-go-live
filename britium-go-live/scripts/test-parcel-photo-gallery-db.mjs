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

  console.log("PASS parcel photos: access control, territorial scope, Myanmar dates, merchant/Way filters, deduplication and bounded pages");
} finally {
  await db.close();
}
