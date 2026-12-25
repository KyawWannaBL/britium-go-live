create table public.be_historical_merchant_reconciliation_v1 (
 source_sha256 text not null check (source_sha256 ~ '^[0-9a-f]{64}$'),
 source_detail_row integer not null check(source_detail_row > 0),
 source_filename text not null,
 merchant_code text not null check (merchant_code ~ '^[A-Z0-9]+$'),
 merchant_name text not null,
 source_way_id text not null,
 normalized_way_id text not null check (normalized_way_id = regexp_replace(upper(btrim(source_way_id)), '-0+([0-9]+)$', '-\1')),
 latest_way boolean not null,
 reported_status text not null check (reported_status in ('REPORTED_PAID','REPORTED_UNPAID')),
 candidate_principal_mmk numeric(18,2) check(candidate_principal_mmk >= 0),
 source_possible_payment_mmk numeric(18,2) check(source_possible_payment_mmk >= 0),
 source_ledger_payment_date date,
 batch_drop_off date,
 handover_date date,
 manifest_outcome text,
 source_match_status text,
 source_evidence jsonb not null default '{}'::jsonb,
 imported_at timestamptz not null default now(),
 review_state text generated always as (case when not latest_way then 'EXCLUDED_REPEAT' when reported_status='REPORTED_PAID' then 'DO_NOT_REPAY' when coalesce(candidate_principal_mmk,0)>0 then 'VERIFY_UNPAID' else 'HOLD_OUTCOME_AMOUNT' end) stored,
 payment_blocked boolean generated always as (true) stored,
 primary key(source_sha256,source_detail_row)
);
create unique index be_historical_merchant_reconciliation_latest_v1 on public.be_historical_merchant_reconciliation_v1(merchant_code,normalized_way_id) where latest_way;
alter table public.be_historical_merchant_reconciliation_v1 enable row level security;
revoke all on public.be_historical_merchant_reconciliation_v1 from public,anon,authenticated,service_role;
grant select on public.be_historical_merchant_reconciliation_v1 to authenticated;
create policy historical_merchant_finance_read_v1 on public.be_historical_merchant_reconciliation_v1 for select to authenticated using (
 (select auth.uid()) is not null and (select public.be_current_role()) in ('finance','finance_admin','finance_user','finance_staff','finance_manager','finance_creator','finance_reviewer','finance_approver','payment_officer','accountant','accounts','superadmin','super_admin')
);
comment on table public.be_historical_merchant_reconciliation_v1 is 'Historical reconciliation staging only. Source claims and estimates are not confirmed receipts, payable ledger entries, operational parcels or payment authorization. No application write or payment permission. Earlier repeats excluded from counted Ways.';
comment on column public.be_historical_merchant_reconciliation_v1.payment_blocked is 'Always true; no live settlement or payment posting from this register.';
