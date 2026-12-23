-- Historical finance reference register. No journal, parcel, settlement, payment or cash mutations.
create table if not exists public.be_historical_finance_reference_v1 (
  source_key text primary key,
  period date not null,
  company text not null check (company in ('EXPRESS','LOGISTICS','VENTURES','UNALLOCATED')),
  record_kind text not null check (record_kind in ('DISBURSEMENT','CASH_RECEIPT','MD_RECEIPT','PAYROLL_MD_FUNDING_SCHEDULE','PAYROLL_CONFLICT_OPTION','MISSING_PAYROLL_REGISTER','SALARY_GL_REFERENCE')),
  amount_mmk numeric(18,2),
  source_ref text not null,
  description text not null,
  review_status text not null,
  imported_at timestamptz not null default now(),
  check ((record_kind='MISSING_PAYROLL_REGISTER' and amount_mmk is null) or (record_kind<>'MISSING_PAYROLL_REGISTER' and amount_mmk is not null and amount_mmk>=0))
);
alter table public.be_historical_finance_reference_v1 enable row level security;
revoke all on public.be_historical_finance_reference_v1 from public, anon, authenticated;
grant select on public.be_historical_finance_reference_v1 to authenticated;
drop policy if exists historical_finance_authorized_read_v1 on public.be_historical_finance_reference_v1;
create policy historical_finance_authorized_read_v1 on public.be_historical_finance_reference_v1 for select to authenticated
using ((select auth.uid()) is not null and (select public.be_accounting_current_role_v1()) in ('finance','finance_user','accountant','superadmin','super_admin','director','management','app_owner'));
comment on table public.be_historical_finance_reference_v1 is 'Restricted historical evidence register only. Not a ledger, payable, payment or cash posting. Net payroll, receipts and historical GL reference populations overlap and must not be added. No API client write access.';
create index if not exists be_hist_fin_ref_period_idx_v1 on public.be_historical_finance_reference_v1 (period,company,record_kind,source_key);
