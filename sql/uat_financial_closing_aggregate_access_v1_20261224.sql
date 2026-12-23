-- UAT ONLY: additive sandbox-only aggregate view change, no raw journal table grants.
-- Already applied to sandbox, do not replay.
create or replace view public.be_financial_closing_profitability_v1
with (security_invoker = false, security_barrier = true) as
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
from public.be_financial_close_evidence_v1 e full outer join gl g on g.month_start=e.month_start
where (select auth.uid()) is not null and ((select public.be_accounting_can_v1('finance_review')) or (select public.be_accounting_can_v1('ledger_admin')));
