-- Financial Closing & Profitability v1: evidence-only close workspace.
-- No existing financial, payment, parcel, or accounting records are modified.
-- Historical evidence is not a journal or a payment.
create table public.be_financial_close_evidence_v1 (
  month_start date primary key check (extract(day from month_start) = 1),
  source_as_of date not null check (source_as_of >= month_start),
  source_sha256 text not null check (source_sha256 ~ '^[0-9a-f]{64}$'),
  source_filename text not null,
  historical_ways integer check (historical_ways >= 0),
  fee_potential_mmk numeric(20,2) check (fee_potential_mmk >= 0),
  payroll_net_funding_basis_mmk numeric(20,2) check (payroll_net_funding_basis_mmk >= 0),
  payroll_including_ssb_estimate_mmk numeric(20,2) check (payroll_including_ssb_estimate_mmk >= 0),
  employer_ssb_estimate_mmk numeric(20,2) check (employer_ssb_estimate_mmk >= 0),
  payroll_rows_without_ssb integer check (payroll_rows_without_ssb >= 0),
  classified_nonpayroll_mmk numeric(20,2) not null check (classified_nonpayroll_mmk >= 0),
  additional_reviewed_cost_mmk numeric(20,2) not null check (additional_reviewed_cost_mmk >= 0),
  corroborated_ways integer check (corroborated_ways >= 0),
  corroborated_fee_mmk numeric(20,2) check (corroborated_fee_mmk >= 0),
  corroborated_provider_cost_mmk numeric(20,2) check (corroborated_provider_cost_mmk >= 0),
  review_detail jsonb not null default '{}'::jsonb check (jsonb_typeof(review_detail)='object'),
  close_blocker text not null,
  imported_at timestamptz not null default now()
);
comment on table public.be_financial_close_evidence_v1 is 'Express-only monthly source evidence; reference and review only. Never additive to posted GL; no expense, payment or parcel mutation.';
alter table public.be_financial_close_evidence_v1 enable row level security;
revoke all on public.be_financial_close_evidence_v1 from public, anon, authenticated;
grant select on public.be_financial_close_evidence_v1 to authenticated;
create policy be_financial_close_evidence_read_v1
  on public.be_financial_close_evidence_v1 for select to authenticated
  using ((select auth.uid()) is not null and
    ((select public.be_accounting_can_v1('finance_review')) or
     (select public.be_accounting_can_v1('ledger_admin'))));
-- Invoker respects existing accounting policies, exposing no new source access.
create view public.be_financial_closing_profitability_v1
with (security_invoker = true, security_barrier = true) as
with gl as (
  select date_trunc('month', j.accounting_date::timestamp)::date as month_start,
    count(distinct j.id)::integer as posted_journals,
    sum(case when a.account_type='REVENUE' then l.credit_amount-l.debit_amount else 0 end) as posted_revenue_mmk,
    sum(case when a.account_type='COGS' then l.debit_amount-l.credit_amount else 0 end) as posted_cogs_mmk,
    sum(case when a.account_type='EXPENSE' then l.debit_amount-l.credit_amount else 0 end) as posted_expense_mmk,
    sum(l.debit_amount-l.credit_amount) as journal_imbalance_mmk
  from public.be_journal_entries j
  join public.be_journal_lines l on l.journal_id=j.id
  left join public.be_chart_of_accounts a on a.id=l.account_id
  where j.status='POSTED' and j.currency_code='MMK'
    and (select auth.uid()) is not null
    and ((select public.be_accounting_can_v1('finance_review')) or (select public.be_accounting_can_v1('ledger_admin')))
  group by 1
)
select coalesce(e.month_start,g.month_start) as month_start,
  e.source_as_of,e.source_sha256,e.source_filename,e.historical_ways,e.fee_potential_mmk,
  e.payroll_net_funding_basis_mmk,e.payroll_including_ssb_estimate_mmk,e.employer_ssb_estimate_mmk,e.payroll_rows_without_ssb,
  e.classified_nonpayroll_mmk,e.additional_reviewed_cost_mmk,
  (e.payroll_including_ssb_estimate_mmk+e.classified_nonpayroll_mmk+e.additional_reviewed_cost_mmk) as identified_cost_mmk,
  (e.fee_potential_mmk-e.payroll_including_ssb_estimate_mmk-e.classified_nonpayroll_mmk-e.additional_reviewed_cost_mmk) as provisional_comparison_mmk,
  e.corroborated_ways,e.corroborated_fee_mmk,e.corroborated_provider_cost_mmk,
  e.corroborated_fee_mmk-e.corroborated_provider_cost_mmk as corroborated_net_mmk,
  e.review_detail,coalesce(e.close_blocker,'Historical source evidence not registered') as close_blocker,
  g.posted_journals,g.posted_revenue_mmk,g.posted_cogs_mmk,g.posted_expense_mmk,
  g.posted_revenue_mmk-g.posted_cogs_mmk-g.posted_expense_mmk as posted_result_mmk,
  g.journal_imbalance_mmk,
  'OPEN_EVIDENCE_REQUIRED'::text as close_status
from public.be_financial_close_evidence_v1 e full outer join gl g on g.month_start=e.month_start;
revoke all on public.be_financial_closing_profitability_v1 from public, anon, authenticated;
grant select on public.be_financial_closing_profitability_v1 to authenticated;
comment on view public.be_financial_closing_profitability_v1 is 'Read-only monthly close comparison. Pickup fee potential is NOT recognized income; GL totals are posted accounting-date aggregates, not a certified standalone P&L.';
