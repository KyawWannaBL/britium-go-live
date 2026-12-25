import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

const migration = readFileSync(
  new URL("../supabase/migrations/20261201021500_complete_delivered_reschedules.sql", import.meta.url),
  "utf8",
);
const db = new PGlite();
try {
  await db.exec(`
    create schema private;
    create role anon;
    create role authenticated;
    create table public.be_delivery_reschedules_v71 (
      delivery_way_id text primary key, status text not null default 'ACTIVE',
      reason_code text not null default 'CUSTOMER_REQUESTED_RESCHEDULE',
      updated_at timestamptz not null default '2026-11-30 05:00Z',
      metadata jsonb not null default '{"appointment_note":"keep"}'
    );
    create table public.be_delivery_attempt_state_v39 (
      delivery_way_id text primary key, last_status text
    );
    create table public.be_data_entry_parcel_details (
      delivery_way_id text primary key, parcel_status text
    );
    create table public.be_wayplan_dispatch_stops (
      delivery_way_id text, wayplan_id text, rider_status text, delivered_at timestamptz
    );
    insert into public.be_delivery_reschedules_v71 (delivery_way_id)
    values ('BACKFILL'), ('LIVE'), ('NEW-STOP'), ('OLD-STOP'), ('RTO-HOLD'), ('CANCELLED'),
           ('FAILED'), ('UNVERIFIED'), ('NEWER-DATE'), ('MISSING-TIME');
    update public.be_delivery_reschedules_v71 set metadata = '{"cs_rto_pending":{}}'
    where delivery_way_id = 'RTO-HOLD';
    update public.be_delivery_reschedules_v71 set status = 'CANCELLED'
    where delivery_way_id = 'CANCELLED';
    insert into public.be_delivery_attempt_state_v39 values ('BACKFILL', 'DELIVERED'),
      ('OLD-STOP', 'DELIVERED'), ('UNVERIFIED', 'DELIVERED'), ('RTO-HOLD', 'DELIVERED');
    insert into public.be_data_entry_parcel_details values ('BACKFILL', 'DELIVERED'),
      ('OLD-STOP', 'DELIVERED'), ('UNVERIFIED', 'OUT_FOR_DELIVERY'), ('RTO-HOLD', 'DELIVERED');
    insert into public.be_wayplan_dispatch_stops values
      ('BACKFILL', 'WP-old', 'DELIVERED', '2026-11-30 06:00Z'),
      ('BACKFILL', 'WP-verified', 'DELIVERED', '2026-11-30 07:00Z'),
      ('OLD-STOP', 'WP-past', 'DELIVERED', '2026-11-30 04:00Z'),
      ('UNVERIFIED', 'WP-stale', 'DELIVERED', '2026-11-30 06:00Z'),
      ('LIVE', 'WP-live', 'OUT_FOR_DELIVERY', null),
      ('RTO-HOLD', 'WP-hold', 'DELIVERED', '2026-11-30 06:00Z'),
      ('NEWER-DATE', 'WP-done', 'DELIVERED', '2026-11-30 06:00Z');
  `);
  await db.exec(migration);
  const statusFor = async way => (await db.query(
    "select status, metadata, updated_at::text from public.be_delivery_reschedules_v71 where delivery_way_id = $1",
    [way],
  )).rows[0];

  const backfill = await statusFor("BACKFILL");
  assert.equal(backfill.status, "COMPLETED");
  assert.equal(backfill.metadata.appointment_note, "keep");
  assert.equal(backfill.metadata.delivery_completion.wayplan_id, "WP-verified");
  assert.equal(backfill.metadata.delivery_completion.source, "VERIFIED_DELIVERY_BACKFILL");

  await db.exec(`
    update public.be_wayplan_dispatch_stops
    set rider_status = 'DELIVERED', delivered_at = '2026-11-30 09:00Z'
    where delivery_way_id = 'LIVE';
    insert into public.be_wayplan_dispatch_stops values
      ('new-stop', 'WP-new', 'DELIVERED', '2026-11-30 09:00Z'),
      ('RTO-HOLD', 'WP-1', 'DELIVERED', '2026-11-30 09:00Z'),
      ('CANCELLED', 'WP-1', 'DELIVERED', '2026-11-30 09:00Z'),
      ('FAILED', 'WP-1', 'FAILED_DELIVERY', '2026-11-30 09:00Z'),
      ('MISSING-TIME', 'WP-1', 'DELIVERED', null);
    update public.be_wayplan_dispatch_stops set rider_status = rider_status where delivery_way_id = 'NEWER-DATE';
  `);
  const live = await statusFor("LIVE");
  assert.equal(live.status, "COMPLETED");
  assert.equal(live.metadata.delivery_completion.source, "WAYPLAN_STOP_DELIVERY");
  assert.equal((await statusFor("NEW-STOP")).status, "COMPLETED");
  assert.equal((await statusFor("CANCELLED")).status, "CANCELLED");
  for (const way of ["OLD-STOP", "RTO-HOLD", "FAILED", "UNVERIFIED", "NEWER-DATE", "MISSING-TIME"]) {
    assert.equal((await statusFor(way)).status, "ACTIVE", way);
  }

  await db.exec(migration);
  assert.deepEqual(await statusFor("BACKFILL"), backfill);
  assert.deepEqual(await statusFor("LIVE"), live);
  console.log("Delivered appointments close once, with guarded historical reconciliation.");
} finally {
  await db.close();
}
