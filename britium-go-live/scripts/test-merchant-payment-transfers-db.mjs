import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

const baseline = readFileSync("supabase/migrations/20261007090836_merchant_settlement_live_v200.sql", "utf8");
const migration = readFileSync("supabase/migrations/20261201140000_merchant_payment_transfers.sql", "utf8");
const db = new PGlite();
const first = "00000000-0000-4000-8000-000000000001";
const second = "00000000-0000-4000-8000-000000000002";
const parcel = "00000000-0000-4000-8000-000000000010";

try {
  await db.exec(`
    create role anon;
    create role authenticated;
    create schema private;
    create table public.be_finance_settlement_batches_v3 (
      id uuid primary key, batch_number text, merchant_id text, merchant_name text, created_at timestamptz default now(),
      status text default 'APPROVED', batch_net_payable numeric, paid_amount numeric default 0,
      outstanding_amount numeric, payment_status text, paid_by text, paid_at timestamptz,
      updated_at timestamptz, legacy_finalize_result jsonb
    );
    create table public.be_finance_settlement_payments_v3 (
      id uuid primary key, batch_id uuid, amount numeric, payment_method text, payment_reference text unique,
      payment_group_reference text, bank_account text, evidence_url text, status text,
      entered_by text, confirmed_by text, confirmed_at timestamptz
    );
    create table public.be_finance_settlement_batch_items_v3 (
      batch_id uuid, parcel_id uuid, delivery_way_id text, active boolean, merchant_final_settlement_amount numeric
    );
    create table public.be_data_entry_parcel_details (id uuid primary key);
    create table public.parcels (id uuid primary key);
    create table public.be_finance_cod_settlements_v48 (delivery_way_id text);
    create table public.be_v_finance_merchant_settlement_queue_v2 (
      parcel_id uuid, settlement_eligible boolean, merchant_final_settlement_amount numeric
    );
    create table public.be_finance_settlement_parcel_control_v3 (parcel_id uuid, financial_hold boolean);
    create table public.be_finance_settlement_disputes_v3 (parcel_id uuid, batch_id uuid, status text);
    create table public.be_party_wallet_accounts (
      id uuid primary key default gen_random_uuid(), party_type text, party_key text, party_name text,
      metadata jsonb, updated_at timestamptz, britium_owes numeric, owes_britium numeric, net_position numeric,
      unique(party_type,party_key)
    );
    create table public.be_party_wallet_ledger (
      wallet_id uuid, source_type text, source_key text, transaction_date date, direction text,
      amount numeric, status text, description text, metadata jsonb, updated_at timestamptz,
      unique(wallet_id,source_type,source_key,direction)
    );
    create function public.be_finance_assert_internal_v3() returns text language sql as
      $$select coalesce(nullif(current_setting('test.finance_role',true),''),'PAYMENT_OFFICER')$$;
    create function public.be_finance_actor_email_v3() returns text language sql as $$select 'test@example.test'::text$$;
    create function private.be_finalize_merchant_batch_v200(uuid) returns jsonb language sql as $$select '{"ok":true}'::jsonb$$;
    create function private.be_merchant_payment_accounting_v200(uuid) returns void language sql as $$select$$;
    create function public.be_finance_audit_v3(text,text,text,jsonb,jsonb,text) returns void language sql as $$select$$;
    create function public.be_refresh_party_wallets_v1() returns void language plpgsql as
      $$begin raise exception 'Full wallet refresh should be bypassed'; end$$;

    insert into public.be_finance_settlement_batches_v3(id,batch_number,merchant_id,batch_net_payable,outstanding_amount)
      values ('${first}','BATCH-1','MERCHANT-A',30000,30000), ('${second}','BATCH-2','MERCHANT-A',30000,30000);
    insert into public.be_finance_settlement_batch_items_v3
      values ('${first}','${parcel}','WAY-1',true,30000), ('${second}','${parcel}','WAY-2',true,30000);
    insert into public.be_v_finance_merchant_settlement_queue_v2 values ('${parcel}',true,30000);
    insert into public.be_party_wallet_accounts(party_type,party_key,party_name,britium_owes)
      values ('MERCHANT','MERCHANT-A','Merchant A',30000), ('MERCHANT','MERCHANT-B','Merchant B',77);
    insert into public.be_party_wallet_ledger(wallet_id,source_type,source_key,direction,amount,status)
      select id,'MERCHANT_SETTLEMENT','${parcel}','BRITIUM_OWES_PARTY',30000,'PENDING'
      from public.be_party_wallet_accounts where party_key='MERCHANT-A';
  `);

  for (const name of ["be_finance_record_payment_v3", "be_finance_record_bulk_payment_v200"]) {
    const start = baseline.toLowerCase().indexOf(`create or replace function public.${name}(`);
    assert.notEqual(start, -1, name);
    const definition = baseline.slice(start).match(/^[\s\S]*?\$(\w*)\$[\s\S]*?\$\1\$;/)?.[0];
    assert.ok(definition, name);
    await db.exec(definition);
  }
  await db.exec(migration);

  const transfer = (reference, amount, batchId = first, method = "KBZ_PAY") => ({
    reference, method, evidence_url: `https://example.test/${reference}.png`,
    allocations: [{ batch_id: batchId, amount }]
  });
  const record = async transfers => (await db.query(
    "select public.be_finance_record_payment_transfers_v1($1::jsonb) as result",
    [JSON.stringify(transfers)]
  )).rows[0].result;
  const split = [transfer("KBZ-1", 20000), transfer("KBZ-2", 10000)];
  assert.equal((await record(split)).ok, true);
  assert.equal((await record(split)).transfers[0].payments[0].duplicate_reference, true);
  const payments = (await db.query("select payment_group_reference, payment_method, amount, evidence_url from public.be_finance_settlement_payments_v3 order by payment_group_reference")).rows;
  assert.deepEqual(payments.map(row => [row.payment_group_reference, row.payment_method, Number(row.amount), row.evidence_url]), [
    ["KBZ-1", "KBZ_PAY", 20000, "https://example.test/KBZ-1.png"],
    ["KBZ-2", "KBZ_PAY", 10000, "https://example.test/KBZ-2.png"]
  ]);
  assert.deepEqual((await db.query("select status, outstanding_amount::int from public.be_finance_settlement_batches_v3 where id=$1", [first])).rows, [
    { status: "PAID", outstanding_amount: 0 }
  ]);
  assert.deepEqual((await db.query("select party_name,britium_owes::int from public.be_party_wallet_accounts order by party_key")).rows, [
    { party_name: "Merchant A", britium_owes: 0 },
    { party_name: "Merchant B", britium_owes: 77 }
  ]);

  await assert.rejects(record([transfer("OVER-1", 20000, second), transfer("OVER-2", 10001, second)]), /exceeds outstanding/);
  assert.equal((await db.query("select count(*)::int from public.be_finance_settlement_payments_v3")).rows[0].count, 2);
  await assert.rejects(record([transfer("SAME", 1), transfer("same", 1)]), /distinct reference/);
  await db.exec("set test.finance_role='FINANCE_CREATOR'");
  await assert.rejects(record([transfer("NO-PAY", 1)]), /cannot record/);

  console.log("Merchant payment transfers DB PASS: separate receipts, KBZ Pay, idempotency, scoped wallet, atomic rollback and finance role checks");
} finally {
  await db.close();
}
