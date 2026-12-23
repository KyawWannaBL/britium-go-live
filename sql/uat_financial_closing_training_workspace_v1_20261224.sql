-- UAT ONLY: applied to isolated UAT project hgijdyfwmvskchsruknp as version 20261223192911.
-- Audit source: do not replay in either environment; synthetic training seed only.
-- Sandbox capability parity: authenticated callers can check only their own capability.
grant execute on function public.be_accounting_can_v1(text) to authenticated;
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

create table public.be_historical_master_source_batches_v1 (
 source_sha256 text primary key check (source_sha256 ~ '^[0-9a-f]{64}$'),
 source_filename text not null,
 expected_rows integer not null check(expected_rows>0),
 state text not null default 'STAGING' check(state in ('STAGING','PUBLISHED')),
 created_at timestamptz not null default now(),
 published_at timestamptz,
 check((state='PUBLISHED')=(published_at is not null))
);
create table public.be_historical_master_source_v1 (
 delivery_way_id text primary key,
 pickup_id text not null,
 pickup_date date not null,
 merchant_name text not null,
 merchant_code_source text not null,
 source_sha256 text not null references public.be_historical_master_source_batches_v1(source_sha256),
 source_sheet text not null,
 source_row integer not null check(source_row>6),
 date_provenance text not null check(date_provenance in ('Original source date','Inferred from matching Pickup and Way IDs','Source date conflicts with ID date')),
 source_issues text,
 source_values jsonb not null check(jsonb_typeof(source_values)='array' and jsonb_array_length(source_values)=18),
 payment_blocked boolean not null default true check(payment_blocked),
 unique(source_sha256,source_sheet,source_row)
);
create index be_historical_master_source_batch_idx on public.be_historical_master_source_v1(source_sha256);
create index be_historical_master_source_date_idx on public.be_historical_master_source_v1(pickup_date,delivery_way_id);
create index be_historical_master_source_merchant_idx on public.be_historical_master_source_v1(merchant_code_source,pickup_date,delivery_way_id);
alter table public.be_historical_master_source_batches_v1 enable row level security;
alter table public.be_historical_master_source_v1 enable row level security;
revoke all on public.be_historical_master_source_batches_v1,public.be_historical_master_source_v1 from public,anon,authenticated;
grant select on public.be_historical_master_source_batches_v1,public.be_historical_master_source_v1 to authenticated;
create policy historical_master_batches_admin_read on public.be_historical_master_source_batches_v1 for select to authenticated using (state='PUBLISHED' and (select auth.uid()) is not null and (select public.be_current_role()) in ('superadmin','super_admin'));
create policy historical_master_reference_admin_read on public.be_historical_master_source_v1 for select to authenticated using ((select auth.uid()) is not null and (select public.be_current_role()) in ('superadmin','super_admin') and exists(select 1 from public.be_historical_master_source_batches_v1 b where b.source_sha256=be_historical_master_source_v1.source_sha256 and b.state='PUBLISHED'));
comment on table public.be_historical_master_source_v1 is 'Read-only source reference, intentionally not linked to active operational parcels, rider jobs, finance obligations, payment or settlement tables. Source values are ordered as the original 18 workbook columns.';
-- Empty historical finance reference schema, no production data.
create table public.be_historical_finance_reference_v1 (
source_key text primary key, period date not null, company text not null check(company in ('EXPRESS','LOGISTICS','VENTURES','UNALLOCATED')),
record_kind text not null check(record_kind in ('DISBURSEMENT','CASH_RECEIPT','MD_RECEIPT','PAYROLL_MD_FUNDING_SCHEDULE','PAYROLL_CONFLICT_OPTION','MISSING_PAYROLL_REGISTER','SALARY_GL_REFERENCE')),
amount_mmk numeric, source_ref text not null, description text not null, review_status text not null, imported_at timestamptz not null default now(),
check((record_kind='MISSING_PAYROLL_REGISTER' and amount_mmk is null) or (record_kind<>'MISSING_PAYROLL_REGISTER' and amount_mmk is not null and amount_mmk>=0)));
alter table public.be_historical_finance_reference_v1 enable row level security;
revoke all on public.be_historical_finance_reference_v1 from public,anon,authenticated; 
grant select on public.be_historical_finance_reference_v1 to authenticated;
create policy historical_finance_ref_uat_read on public.be_historical_finance_reference_v1 for select to authenticated using ((select auth.uid()) is not null and ((select public.be_accounting_can_v1('finance_review')) or (select public.be_accounting_can_v1('ledger_admin'))));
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


-- Read-only financial reconciliation. No journal, parcel, settlement or payment writes.
-- Aggregate historical reference rows without granting Finance access to recipient data.
create or replace function public.be_financial_reconciliation_report_v1(p_from date, p_through date)
returns jsonb
language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare
  v_now date := (now() at time zone 'Asia/Yangon')::date;
  v_end date;
  v_result jsonb;
begin
  if auth.uid() is null or not (coalesce(public.be_accounting_can_v1('finance_review'),false)
    or coalesce(public.be_accounting_can_v1('ledger_admin'),false)) then
    raise exception 'Financial reconciliation access denied' using errcode='42501';
  end if;
  if p_from is null or p_through is null or extract(day from p_from)<>1
    or extract(day from p_through)<>1 or p_from>p_through
    or p_through>date_trunc('month',v_now)::date or p_through>p_from+interval '59 months' then
    raise exception 'Select a valid range of up to 60 whole calendar months' using errcode='22023';
  end if;
  v_end := least((p_through+interval '1 month')::date,v_now+1);
  with
  hist as (
    select upper(btrim(h.delivery_way_id)) as way,date_trunc('month',h.pickup_date)::date as month_start
    from public.be_historical_master_source_v1 h
    join public.be_historical_master_source_batches_v1 b on b.source_sha256=h.source_sha256 and b.state='PUBLISHED'
    where h.pickup_date>=p_from and h.pickup_date<v_end
  ),
  parcel as (
    select upper(btrim(delivery_way_id)) as way,count(*) as n
    from public.be_data_entry_parcel_details where nullif(btrim(delivery_way_id),'') is not null group by 1
  ),
  active_items as (
    select i.*,upper(btrim(i.delivery_way_id)) as normalized_way
    from public.be_finance_settlement_batch_items_v3 i
    where i.active and i.removed_at is null
  ),
  item_ways as (select normalized_way as way,count(*) as n from active_items where nullif(normalized_way,'') is not null group by 1),
  item_parcels as (select parcel_id,count(*) as n from active_items where parcel_id is not null group by 1),
  review as (
    select upper(btrim(normalized_way_id)) as way,count(*) as n,
      count(*) filter(where review_state='DO_NOT_REPAY') as do_not_repay,
      count(*) filter(where review_state='VERIFY_UNPAID') as verify_unpaid
    from public.be_historical_merchant_reconciliation_v1 where latest_way group by 1
  ),
  match_month as (
    select h.month_start,count(*) as historical_ways,
      count(*) filter(where p.n=1) as exact_parcel_matches,
      count(*) filter(where p.n>1) as ambiguous_parcel_matches,
      count(*) filter(where p.n is null) as reference_only,
      count(*) filter(where i.n=1) as active_settlement_links,
      count(*) filter(where i.n>1) as ambiguous_settlement_links,
      count(*) filter(where r.n>0) as historical_review_matches,
      count(*) filter(where r.do_not_repay>0) as review_do_not_repay,
      count(*) filter(where r.verify_unpaid>0) as review_verify_unpaid
    from hist h left join parcel p using(way) left join item_ways i using(way)
    left join review r using(way) group by 1
  ),
  items as (
    select i.batch_id,count(*) as item_count,
      sum(i.merchant_final_settlement_amount) as item_net,
      count(*) filter(where i.delivered_date is null) as missing_delivery_dates,
      count(*) filter(where i.merchant_final_settlement_amount is null) as missing_item_amounts,
      count(*) filter(where coalesce(w.n,0)<>1 or coalesce(p.n,0)<>1) as duplicate_or_unlinked_items,
      min(i.delivered_date) as first_delivery,max(i.delivered_date) as last_delivery
    from active_items i left join item_ways w on w.way=i.normalized_way
    left join item_parcels p on p.parcel_id=i.parcel_id group by 1
  ),
  payments as (
    select batch_id, sum(amount) filter(where status='CONFIRMED') as confirmed,
      count(*) filter(where status='CONFIRMED' and payment_date is null) as missing_dates,
      count(*) filter(where status not in ('CONFIRMED','REJECTED','CANCELLED','VOID')) as pending_records
    from public.be_finance_settlement_payments_v3 group by 1
  ),
  batch_detail as (
    select b.batch_number,b.merchant_name,b.period_from,b.period_to,b.status,b.payment_status,
      b.batch_net_payable,b.paid_amount,b.outstanding_amount,
      coalesce(p.confirmed,0) as confirmed_payment_mmk,
      coalesce(i.item_count,0) as item_count,
      coalesce(i.missing_delivery_dates,0) as missing_delivery_dates,
      coalesce(i.duplicate_or_unlinked_items,0) as duplicate_or_unlinked_items,
      case
        when b.status='PAID' and b.payment_status='PAID' and b.outstanding_amount=0
          and b.paid_amount=coalesce(p.confirmed,0) then 'SYSTEM_PAYMENT_CONFIRMED_DO_NOT_REPAY'
        when b.status not in ('APPROVED','PAID','PARTIALLY_PAID') then 'UNAPPROVED_OR_REVIEW_REQUIRED'
        when b.period_from is null or b.period_to is null or b.period_from<'2026-11-01' then 'HOLD_PERIOD_OR_PRE_NOV_REVIEW'
        when i.item_count is null or i.missing_delivery_dates>0 or i.first_delivery<b.period_from
          or i.last_delivery>b.period_to then 'HOLD_SERVICE_DATE_EVIDENCE'
        when i.duplicate_or_unlinked_items>0 or i.missing_item_amounts>0 or i.item_net is distinct from b.batch_net_payable
          then 'HOLD_ITEM_RECONCILIATION'
        when coalesce(p.missing_dates,0)>0 or coalesce(p.pending_records,0)>0
          or b.paid_amount is distinct from coalesce(p.confirmed,0)
          or b.outstanding_amount is distinct from b.batch_net_payable-coalesce(p.confirmed,0)
          or b.outstanding_amount<0 then 'HOLD_PAYMENT_RECONCILIATION'
        when b.outstanding_amount>0 and b.payment_status in ('UNPAID','PARTIALLY_PAID') then 'SYSTEM_SUPPORTED_OUTSTANDING_BANK_REVIEW'
        else 'HOLD_OTHER_REVIEW'
      end as evidence_status
    from public.be_finance_settlement_batches_v3 b left join items i on i.batch_id=b.id
    left join payments p on p.batch_id=b.id
    where (b.period_to>=p_from and b.period_to<v_end) or b.period_to is null
  ),
  confirmed_in_period as (
    select count(*) as payment_records,coalesce(sum(amount),0) as confirmed_payment_mmk
    from public.be_finance_settlement_payments_v3 where status='CONFIRMED' and payment_date>=p_from and payment_date<v_end
  ),
  gl as (
    select count(distinct j.id) as posted_journals,
      sum(case when a.report_group='RECEIVABLES' then l.debit_amount-l.credit_amount else 0 end) as gl_receivables_mmk,
      sum(case when a.report_group='ACCOUNTS_PAYABLE' then l.credit_amount-l.debit_amount else 0 end) as gl_accounts_payable_mmk,
      sum(case when a.report_group='MERCHANT_PAYABLE' then l.credit_amount-l.debit_amount else 0 end) as gl_merchant_payable_mmk,
      sum(case when a.report_group='COD_LIABILITIES' then l.credit_amount-l.debit_amount else 0 end) as gl_cod_liabilities_mmk,
      sum(case when a.report_group='CAPITAL' and j.accounting_date>=p_from then l.credit_amount-l.debit_amount else 0 end) as gl_capital_movement_mmk
    from public.be_journal_entries j join public.be_journal_lines l on l.journal_id=j.id
    left join public.be_chart_of_accounts a on a.id=l.account_id
    where j.status='POSTED' and j.currency_code='MMK' and j.accounting_date<v_end
  ),
  funding as (
    select count(*) filter(where review_status='FUNDING_RECEIPT_ALLOCATION_REQUIRED') as unallocated_receipt_rows,
      sum(amount_mmk) filter(where review_status='FUNDING_RECEIPT_ALLOCATION_REQUIRED') as unallocated_receipts_mmk,
      sum(amount_mmk) filter(where review_status='SALARY_FUNDING_OVERLAP_REVIEW') as held_overlap_mmk
    from public.be_historical_finance_reference_v1
    where record_kind='MD_RECEIPT' and period>=p_from and period<v_end
  ),
  monthly as (
    select c.month_start,c.source_as_of,c.fee_potential_mmk,c.payroll_including_ssb_estimate_mmk,
      c.employer_ssb_estimate_mmk,c.payroll_net_funding_basis_mmk,c.classified_nonpayroll_mmk,c.additional_reviewed_cost_mmk,
      c.identified_cost_mmk,c.provisional_comparison_mmk,c.corroborated_ways,c.corroborated_fee_mmk,c.corroborated_provider_cost_mmk,
      c.posted_revenue_mmk,c.posted_cogs_mmk,c.posted_expense_mmk,c.posted_result_mmk,c.posted_journals,c.close_blocker,
      c.review_detail->'expense_categories_v1' as expense_categories,
      c.review_detail->'management_settlement_assertion_v1' as management_assertion,
      m.historical_ways,m.exact_parcel_matches,m.ambiguous_parcel_matches,m.reference_only,m.active_settlement_links,
      m.ambiguous_settlement_links,m.historical_review_matches,m.review_do_not_repay,m.review_verify_unpaid
    from public.be_financial_closing_profitability_v1 c left join match_month m using(month_start)
    where c.month_start>=p_from and c.month_start<=p_through
  )
  select jsonb_build_object('from_month',p_from,'through_month',p_through,'cutoff_date',v_end-1,'snapshot_date',v_now,
    'months',coalesce((select jsonb_agg(to_jsonb(m) order by m.month_start) from monthly m),'[]'::jsonb),
    'batches',coalesce((select jsonb_agg(to_jsonb(b) order by b.period_to nulls last,b.batch_number) from batch_detail b),'[]'::jsonb),
    'confirmed_in_period',(select to_jsonb(p) from confirmed_in_period p),
    'posted_gl_position',(select to_jsonb(g) from gl g),
    'unallocated_funding',(select to_jsonb(f) from funding f))
  into v_result;
  return v_result;
end;
$$;
revoke all on function public.be_financial_reconciliation_report_v1(date,date) from public, anon, authenticated;
grant execute on function public.be_financial_reconciliation_report_v1(date,date) to authenticated;
comment on function public.be_financial_reconciliation_report_v1(date,date) is 'Finance-review/ledger-admin only read-only aggregate report; no customer PII; pickup fee potential and source costs not certified P&L; settlement batch state is current snapshot, posted GL is period cutoff.';


-- Additive documentary workflow only. No writes to parcels, settlements, payments,
-- existing accounting events, journal entries, or accounting periods.
create table public.be_close_review_period_v1 (
 month_start date primary key check(extract(day from month_start)=1),
 state text not null default 'OPEN' check(state in ('OPEN','SUBMITTED','APPROVED')),
 submitted_by uuid, submitted_at timestamptz, approved_by uuid, approved_at timestamptz,
 approval_snapshot jsonb, created_at timestamptz not null default now(),
 check(approved_by is null or approved_by is distinct from submitted_by)
);
create table public.be_close_review_case_v1 (
 id uuid primary key default gen_random_uuid(), month_start date not null references public.be_close_review_period_v1,
 source_key text not null unique check(length(source_key)<=300), category text not null,
 title text not null, amount_mmk numeric, source_detail jsonb not null default '{}',
 state text not null default 'OPEN' check(state in ('OPEN','EVIDENCE_READY','VERIFIED')),
 reviewer uuid, reviewed_at timestamptz, review_note text, created_at timestamptz not null default now()
);
create index be_close_review_case_month_idx on public.be_close_review_case_v1(month_start,state,category);
create table public.be_close_review_document_v1 (
 id uuid primary key default gen_random_uuid(), case_id uuid not null references public.be_close_review_case_v1,
 object_path text not null unique, uploaded_by uuid not null, note text not null,
 created_at timestamptz not null default now()
);
create index be_close_review_document_case_idx on public.be_close_review_document_v1(case_id);
create table public.be_close_review_audit_v1 (
 id bigint generated always as identity primary key, month_start date not null references public.be_close_review_period_v1,
 case_id uuid references public.be_close_review_case_v1, actor uuid not null, action text not null,
 note text not null, detail jsonb not null default '{}', created_at timestamptz not null default now()
);
create index be_close_review_audit_month_idx on public.be_close_review_audit_v1(month_start,id desc);
create table public.be_close_review_reference_v1 (
 source_key text primary key, month_start date not null references public.be_close_review_period_v1,
 kind text not null check(kind in ('WAY','BATCH','PAYMENT','ALLOCATION')),
 detail jsonb not null, created_at timestamptz not null default now()
);
create index be_close_review_reference_month_idx on public.be_close_review_reference_v1(month_start,kind);

-- No direct client writes. Read via existing application authority.
create function private.be_close_review_allowed_v1() returns boolean
language sql stable set search_path='' as $$
 select auth.uid() is not null and (coalesce(public.be_accounting_can_v1('finance_review'),false)
 or coalesce(public.be_accounting_can_v1('ledger_admin'),false))
$$;
revoke all on function private.be_close_review_allowed_v1() from public,anon;
grant execute on function private.be_close_review_allowed_v1() to authenticated;
do $$
declare t text;
begin
 foreach t in array array['be_close_review_period_v1','be_close_review_case_v1','be_close_review_document_v1','be_close_review_audit_v1','be_close_review_reference_v1'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from public,anon,authenticated',t);
 execute format('grant select on public.%I to authenticated',t);
 execute format('create policy close_review_read on public.%I for select to authenticated using ((select private.be_close_review_allowed_v1()))',t);
 end loop;
end $$;
-- Uploads use a dedicated private bucket. No update/delete policy, no public URLs.
insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('financial-close-evidence','financial-close-evidence',false,15728640,
 array['application/pdf','image/jpeg','image/png','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','text/csv','application/vnd.ms-excel']);
create policy close_review_evidence_insert on storage.objects for insert to authenticated with check (
 bucket_id='financial-close-evidence' and (select private.be_close_review_allowed_v1())
 and split_part(name,'/',2)=(select auth.uid())::text and position('..' in name)=0
 and exists(select 1 from public.be_close_review_case_v1 c join public.be_close_review_period_v1 p using(month_start)
 where c.id::text=split_part(name,'/',1) and c.state<>'VERIFIED' and p.state='OPEN')
);
create policy close_review_evidence_read on storage.objects for select to authenticated using(
 bucket_id='financial-close-evidence' and (select private.be_close_review_allowed_v1())
 and (split_part(name,'/',2)=(select auth.uid())::text or exists(
 select 1 from public.be_close_review_document_v1 d where d.object_path=name))
);

-- Register required recurring controls. Called only from privileged action or trusted seed.
create function private.be_close_review_seed_checklist_v1(p_month date) returns void
language sql set search_path='' as $$
 insert into public.be_close_review_case_v1(month_start,source_key,category,title,source_detail)
 select p_month,'CHECK:'||p_month::text||':'||x.category,x.category,x.title,jsonb_build_object('required',x.required,'basis','monthly control; no GL posting')
 from (values
 ('REVENUE','Earned delivery revenue and COD','Delivered Way/contract/invoice and revenue reconciliation; merchant COD principal excluded'),
 ('COGS','Direct delivery costs','Provider invoices, fleet costs and accrued costs; duplicate/GL match'),
 ('PAYROLL','Payroll and employer SSB','Payroll allocation, employer contribution and payment support'),
 ('ADMIN','Administrative expenses','Source vouchers, classification, duplicate and journal-reference checks'),
 ('SETTLEMENT','Merchant / bank reconciliation','Bank and wallet statements, merchant confirmations and outstanding schedule'),
 ('FUNDING','Funding, AR/AP and other balance-sheet controls','Bank/capital/loan receipts, receivable and payable aging, asset and tax accruals'),
 ('TRIAL_BALANCE','Complete entity trial balance and closing review','Express-only trial balance, ledger completeness and reconciled accounts; evidence of underlying corrections')
 ) x(category,title,required)
 on conflict(source_key) do nothing
$$;
revoke all on function private.be_close_review_seed_checklist_v1(date) from public,anon,authenticated;
-- Seed month controls only from the existing reference table. No business records in migration.
insert into public.be_close_review_period_v1(month_start) select month_start from public.be_financial_close_evidence_v1 on conflict do nothing;
select private.be_close_review_seed_checklist_v1(month_start) from public.be_close_review_period_v1;

-- All mutations are serialized by period row lock, require authenticated capability,
-- and touch only the four documentary workflow tables.
create function private.be_close_review_action_impl_v1(p_month date,p_action text,p_case uuid,p_note text,p_path text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare a uuid:=auth.uid(); p public.be_close_review_period_v1%rowtype; c public.be_close_review_case_v1%rowtype;
 action_name text:=upper(coalesce(p_action,'')); n text:=btrim(coalesce(p_note,''));
 pending integer; imbalance integer; cutoff date; snap jsonb;
begin
 if a is null or not private.be_close_review_allowed_v1() then raise exception 'Financial closing access denied' using errcode='42501'; end if;
 if p_month is null or extract(day from p_month)<>1 or p_month>date_trunc('month',now() at time zone 'Asia/Yangon')::date then
 raise exception 'Invalid closing month' using errcode='22023'; end if;
 if action_name not in ('INIT','ATTACH','VERIFY','RETURN_CASE','SUBMIT','APPROVE','REOPEN') or length(n)<8 or length(n)>2000 then
 raise exception 'Action and detailed remarks (8–2000 characters) required' using errcode='22023'; end if;
 if action_name='INIT' then
  insert into public.be_close_review_period_v1(month_start) values(p_month) on conflict do nothing;
  if found then
   perform private.be_close_review_seed_checklist_v1(p_month);
   insert into public.be_close_review_audit_v1(month_start,actor,action,note) values(p_month,a,action_name,n);
  end if;
  return jsonb_build_object('ok',true);
 end if;
 select * into p from public.be_close_review_period_v1 where month_start=p_month for update;
 if not found then raise exception 'Closing workspace not initialized'; end if;
 if action_name in ('ATTACH','VERIFY','RETURN_CASE') then
  if p.state<>'OPEN' then raise exception 'Reopen the evidence pack before making changes'; end if;
  select * into c from public.be_close_review_case_v1 where id=p_case and month_start=p_month for update;
  if not found then raise exception 'Unknown case in selected month'; end if;
  if action_name='ATTACH' then
   if c.state='VERIFIED' then raise exception 'Return case before attaching more evidence'; end if;
   if p_path is null or split_part(p_path,'/',1)<>c.id::text or split_part(p_path,'/',2)<>a::text or position('..' in p_path)>0
      or not exists(select 1 from storage.objects o where o.bucket_id='financial-close-evidence' and o.name=p_path)
   then raise exception 'Uploaded evidence does not exist for this case'; end if;
   insert into public.be_close_review_document_v1(case_id,object_path,uploaded_by,note) values(c.id,p_path,a,n) on conflict(object_path) do nothing;
   if not found then return jsonb_build_object('ok',true,'duplicate_ignored',true); end if;
   update public.be_close_review_case_v1 set state='EVIDENCE_READY',reviewer=null,reviewed_at=null,review_note=null where id=c.id;
  elsif action_name='VERIFY' then
   if c.state<>'EVIDENCE_READY' or not exists(select 1 from public.be_close_review_document_v1 d join storage.objects o on o.bucket_id='financial-close-evidence' and o.name=d.object_path where d.case_id=c.id)
   then raise exception 'Registered evidence is required'; end if;
   if exists(select 1 from public.be_close_review_document_v1 d where d.case_id=c.id and d.uploaded_by=a) then
     raise exception 'Independent reviewer required: uploader cannot verify this case' using errcode='42501';
   end if;
   update public.be_close_review_case_v1 set state='VERIFIED',reviewer=a,reviewed_at=now(),review_note=n where id=c.id;
  else
   if c.state='OPEN' then raise exception 'Case is already open'; end if;
   update public.be_close_review_case_v1 set state='OPEN',reviewer=null,reviewed_at=null,review_note=n where id=c.id;
  end if;
  insert into public.be_close_review_audit_v1(month_start,case_id,actor,action,note,detail)
   values(p_month,c.id,a,action_name,n,jsonb_build_object('prior_state',c.state,'object_path',case when action_name='ATTACH' then p_path else null end));
 elsif action_name='SUBMIT' then
  if p.state<>'OPEN' then raise exception 'Only open evidence packs can be submitted'; end if;
  if p_month>=date_trunc('month',now() at time zone 'Asia/Yangon')::date then raise exception 'Current month is not complete'; end if;
  if (select count(*) from public.be_close_review_case_v1 where month_start=p_month and source_key like 'CHECK:%')<>7
     or exists(select 1 from public.be_close_review_case_v1 where month_start=p_month and state<>'VERIFIED')
  then raise exception 'All evidence checks and imported exceptions must be independently verified'; end if;
  update public.be_close_review_period_v1 set state='SUBMITTED',submitted_by=a,submitted_at=now(),approved_by=null,approved_at=null,approval_snapshot=null where month_start=p_month;
  insert into public.be_close_review_audit_v1(month_start,actor,action,note) values(p_month,a,action_name,n);
 elsif action_name='APPROVE' then
  if not coalesce(public.be_accounting_can_v1('period_close'),false) then raise exception 'Ledger administrator approval required' using errcode='42501'; end if;
  if p.state<>'SUBMITTED' or p.submitted_by is null or p.submitted_by=a then raise exception 'Different authorized approver required' using errcode='42501'; end if;
  if p_month>=date_trunc('month',now() at time zone 'Asia/Yangon')::date or exists(select 1 from public.be_close_review_case_v1 where month_start=p_month and state<>'VERIFIED')
  then raise exception 'Evidence pack is incomplete'; end if;
  cutoff:=(p_month+interval '1 month')::date;
  select count(*) into pending from public.be_accounting_events where event_date>=p_month and event_date<cutoff and review_status in ('DRAFT','REVIEW_PENDING','APPROVED','NEEDS_REVIEW','HELD','SYNC_FAILED');
  select count(*) into imbalance from (select j.id from public.be_journal_entries j left join public.be_journal_lines l on l.journal_id=j.id where j.status='POSTED' and j.accounting_date>=p_month and j.accounting_date<cutoff group by j.id having coalesce(sum(l.debit_amount),0)<=0 or coalesce(sum(l.credit_amount),0)<=0 or sum(l.debit_amount)<>sum(l.credit_amount)) bad;
  if pending>0 or imbalance>0 then raise exception 'Ledger review incomplete: % unresolved event(s), % unbalanced journal(s)',pending,imbalance; end if;
  select jsonb_build_object('approved_at',now(),'reference_only',true,'source_sha256',(select source_sha256 from public.be_financial_close_evidence_v1 where month_start=p_month),
   'verified_cases',(select count(*) from public.be_close_review_case_v1 where month_start=p_month and state='VERIFIED'),
   'posted_journals',(select count(*) from public.be_journal_entries where status='POSTED' and accounting_date>=p_month and accounting_date<cutoff),
   'actual_ledger_locked',false) into snap;
  update public.be_close_review_period_v1 set state='APPROVED',approved_by=a,approved_at=now(),approval_snapshot=snap where month_start=p_month;
  insert into public.be_close_review_audit_v1(month_start,actor,action,note,detail) values(p_month,a,action_name,n,snap);
 elsif action_name='REOPEN' then
  if not coalesce(public.be_accounting_can_v1('period_close'),false) or p.state='OPEN' then raise exception 'Ledger administrator can return a submitted or approved pack' using errcode='42501'; end if;
  update public.be_close_review_period_v1 set state='OPEN',submitted_by=null,submitted_at=null,approved_by=null,approved_at=null,approval_snapshot=null where month_start=p_month;
  insert into public.be_close_review_audit_v1(month_start,actor,action,note,detail) values(p_month,a,action_name,n,jsonb_build_object('prior_state',p.state,'previous_snapshot',p.approval_snapshot));
 end if;
 return jsonb_build_object('ok',true);
end $$;
revoke all on function private.be_close_review_action_impl_v1(date,text,uuid,text,text) from public,anon;
grant execute on function private.be_close_review_action_impl_v1(date,text,uuid,text,text) to authenticated;
-- Exposed invoker wrapper; authorization and privilege elevation confined to private schema.
create function public.be_close_review_action_v1(p_month date,p_action text,p_case uuid default null,p_note text default '',p_path text default null)
returns jsonb language sql security invoker set search_path='' as $$
 select private.be_close_review_action_impl_v1(p_month,p_action,p_case,p_note,p_path)
$$;
revoke all on function public.be_close_review_action_v1(date,text,uuid,text,text) from public,anon;
grant execute on function public.be_close_review_action_v1(date,text,uuid,text,text) to authenticated;

-- Workspace returns complete month-scoped data (no REST pagination truncation).
create function public.be_close_review_workspace_v1(p_month date) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
begin
 if not private.be_close_review_allowed_v1() then raise exception 'Financial closing access denied' using errcode='42501'; end if;
 if p_month is null or extract(day from p_month)<>1 then raise exception 'Select a month'; end if;
 return jsonb_build_object(
  'month',p_month,'actor',auth.uid(),'can_approve',coalesce(public.be_accounting_can_v1('period_close'),false),
  'period',(select to_jsonb(p) from public.be_close_review_period_v1 p where p.month_start=p_month),
  'source',(select review_detail->'documentary_reconciliation_v2' from public.be_financial_close_evidence_v1 where month_start=p_month),
  'cases',coalesce((select jsonb_agg(to_jsonb(c) order by c.category,c.source_key) from public.be_close_review_case_v1 c where c.month_start=p_month),'[]'),
  'documents',coalesce((select jsonb_agg(to_jsonb(d) order by d.created_at) from public.be_close_review_document_v1 d join public.be_close_review_case_v1 c on c.id=d.case_id where c.month_start=p_month),'[]'),
  'references',coalesce((select jsonb_agg(to_jsonb(r) order by r.kind,r.source_key) from public.be_close_review_reference_v1 r where r.month_start=p_month),'[]'),
  'audit',coalesce((select jsonb_agg(to_jsonb(x) order by x.id desc) from (select * from public.be_close_review_audit_v1 where month_start=p_month order by id desc limit 200) x),'[]'));
end $$;
revoke all on function public.be_close_review_workspace_v1(date) from public,anon;
grant execute on function public.be_close_review_workspace_v1(date) to authenticated;


-- Isolated, append-only financial closing document verification.
-- Does not post, update or delete parcels, payments, expenses, GL or close periods.
create table public.be_close_documents_v1 (
  id uuid primary key default gen_random_uuid(),
  month_start date not null check (extract(day from month_start) = 1),
  workstream text not null check (workstream in ('earned_revenue','provider_cod','payroll_ssb','operating_expenses','funding_bank','assets_accruals','tax_other','trial_balance')),
  source_screen text not null check (source_screen in ('closing','income','cod','third-party','cashier','field','reports','controls','branches','accounting','merchant-settlement')),
  reference text not null check (length(btrim(reference)) between 1 and 500),
  original_filename text not null check (length(btrim(original_filename)) between 1 and 255),
  mime_type text not null check (mime_type in ('application/pdf','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','application/vnd.ms-excel','text/csv','image/png','image/jpeg','application/vnd.openxmlformats-officedocument.wordprocessingml.document')),
  byte_size bigint not null check (byte_size between 1 and 10485760),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  uploaded_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  object_path text generated always as (uploaded_by::text || '/' || id::text) stored,
  unique(month_start, workstream, sha256)
);
create index be_close_docs_uploader_v1 on public.be_close_documents_v1(uploaded_by);
alter table public.be_close_documents_v1 enable row level security;
revoke all on public.be_close_documents_v1 from public, anon, authenticated;
grant select on public.be_close_documents_v1 to authenticated;
grant insert (id,month_start,workstream,source_screen,reference,original_filename,mime_type,byte_size,sha256) on public.be_close_documents_v1 to authenticated;
create policy be_close_docs_read_v1 on public.be_close_documents_v1 for select to authenticated using (
  (select auth.uid()) is not null and
  ((select public.be_accounting_can_v1('finance_review')) or (select public.be_accounting_can_v1('ledger_admin')) or
   (uploaded_by = (select auth.uid()) and (select public.be_accounting_can_v1('finance_entry'))))
);
create policy be_close_docs_add_v1 on public.be_close_documents_v1 for insert to authenticated with check (
  uploaded_by = (select auth.uid()) and ((select public.be_accounting_can_v1('finance_entry')) or (select public.be_accounting_can_v1('ledger_admin')))
);
-- New bucket only. Never touch existing storage buckets or objects.
insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('financial-close-documents-v1','financial-close-documents-v1',false,10485760,
 array['application/pdf','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','application/vnd.ms-excel','text/csv','image/png','image/jpeg','application/vnd.openxmlformats-officedocument.wordprocessingml.document']);
-- Restrictive policies keep even any existing permissive bucket policies from leaking documents.
-- The storage API creates objects; never directly insert storage.objects.
create policy be_close_storage_read_v1 on storage.objects for select to authenticated using (
  bucket_id='financial-close-documents-v1' and exists (select 1 from public.be_close_documents_v1 d where d.object_path=storage.objects.name)
);
create policy be_close_storage_read_guard_v1 on storage.objects as restrictive for select to authenticated using (
  bucket_id <> 'financial-close-documents-v1' or (
    (select auth.uid()) is not null and exists (select 1 from public.be_close_documents_v1 d where d.object_path=storage.objects.name)
  )
);
create policy be_close_storage_insert_v1 on storage.objects for insert to authenticated with check (
  bucket_id='financial-close-documents-v1' and exists (
    select 1 from public.be_close_documents_v1 d where d.object_path=storage.objects.name and d.uploaded_by=(select auth.uid())
  ) and ((select public.be_accounting_can_v1('finance_entry')) or (select public.be_accounting_can_v1('ledger_admin')))
);
create policy be_close_storage_insert_guard_v1 on storage.objects as restrictive for insert to authenticated with check (
  bucket_id <> 'financial-close-documents-v1' or (
    (select auth.uid()) is not null and exists (select 1 from public.be_close_documents_v1 d where d.object_path=storage.objects.name and d.uploaded_by=(select auth.uid()))
    and ((select public.be_accounting_can_v1('finance_entry')) or (select public.be_accounting_can_v1('ledger_admin')))
  )
);
create policy be_close_storage_anon_read_guard_v1 on storage.objects as restrictive for select to anon using (bucket_id <> 'financial-close-documents-v1');
create policy be_close_storage_anon_insert_guard_v1 on storage.objects as restrictive for insert to anon with check (bucket_id <> 'financial-close-documents-v1');
create policy be_close_storage_no_replace_v1 on storage.objects as restrictive for update to public using (bucket_id <> 'financial-close-documents-v1') with check (bucket_id <> 'financial-close-documents-v1');
create policy be_close_storage_no_delete_v1 on storage.objects as restrictive for delete to public using (bucket_id <> 'financial-close-documents-v1');

create table public.be_close_document_reviews_v1 (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.be_close_documents_v1(id),
  decision text not null check (decision in ('IN_REVIEW','BLOCKED','VERIFIED','EXCLUDED','NOT_APPLICABLE')),
  verified_amount_mmk numeric(20,2),
  existing_record_ref text not null default '' check (length(existing_record_ref)<=500),
  remarks text not null check (length(btrim(remarks)) between 1 and 4000),
  reviewed_by uuid not null default auth.uid(),
  reviewed_at timestamptz not null default now(),
  check (decision not in ('VERIFIED','EXCLUDED','NOT_APPLICABLE') or length(btrim(existing_record_ref))>0)
);
create index be_close_doc_reviews_doc_v1 on public.be_close_document_reviews_v1(document_id,reviewed_at desc,id desc);
alter table public.be_close_document_reviews_v1 enable row level security;
revoke all on public.be_close_document_reviews_v1 from public, anon, authenticated;
grant select on public.be_close_document_reviews_v1 to authenticated;
grant insert (document_id,decision,verified_amount_mmk,existing_record_ref,remarks) on public.be_close_document_reviews_v1 to authenticated;
create policy be_close_reviews_read_v1 on public.be_close_document_reviews_v1 for select to authenticated using (
  exists(select 1 from public.be_close_documents_v1 d where d.id=document_id)
);
create policy be_close_reviews_add_v1 on public.be_close_document_reviews_v1 for insert to authenticated with check (
  reviewed_by=(select auth.uid()) and
  ((select public.be_accounting_can_v1('finance_review')) or (select public.be_accounting_can_v1('ledger_admin'))) and
  exists(select 1 from public.be_close_documents_v1 d where d.id=document_id
    and (decision not in ('VERIFIED','EXCLUDED','NOT_APPLICABLE') or d.uploaded_by<>(select auth.uid()))
    and exists(select 1 from storage.objects o where o.bucket_id='financial-close-documents-v1' and o.name=d.object_path))
);
create view public.be_close_document_status_v1 with (security_invoker=true,security_barrier=true) as
select d.*, exists(select 1 from storage.objects o where o.bucket_id='financial-close-documents-v1' and o.name=d.object_path) as uploaded,
  r.decision,r.verified_amount_mmk,r.existing_record_ref,r.remarks,r.reviewed_by,r.reviewed_at
from public.be_close_documents_v1 d
left join lateral (select decision,verified_amount_mmk,existing_record_ref,remarks,reviewed_by,reviewed_at
  from public.be_close_document_reviews_v1 r where r.document_id=d.id order by r.reviewed_at desc,r.id desc limit 1) r on true;
revoke all on public.be_close_document_status_v1 from public, anon, authenticated;
grant select on public.be_close_document_status_v1 to authenticated;
comment on table public.be_close_documents_v1 is 'Private supporting documents for Express period verification only; not a posting instruction.';
comment on table public.be_close_document_reviews_v1 is 'Append-only document review trail. Verified means document verified, not period closed or payment authorized.';


-- Bridge verified cross-screen Finance documents into individual closing cases.
-- References only; the file is not copied and no business or accounting transaction is changed.
alter table public.be_close_review_document_v1
 add column bucket_id text not null default 'financial-close-evidence' check(bucket_id in ('financial-close-evidence','financial-close-documents-v1')),
 add column storage_path text,
 add column external_document_id uuid references public.be_close_documents_v1(id),
 add column display_name text,
 add check((external_document_id is null and bucket_id='financial-close-evidence' and storage_path is null) or (external_document_id is not null and bucket_id='financial-close-documents-v1' and storage_path is not null));
create index be_close_review_external_document_idx on public.be_close_review_document_v1(external_document_id) where external_document_id is not null;
-- Defense in depth against future broad permissive storage policies.
create policy close_review_evidence_select_guard on storage.objects as restrictive for select to authenticated using(
 bucket_id<>'financial-close-evidence' or ((select private.be_close_review_allowed_v1()) and
 (split_part(name,'/',2)=(select auth.uid())::text or exists(select 1 from public.be_close_review_document_v1 d where d.object_path=name))));
create policy close_review_evidence_insert_guard on storage.objects as restrictive for insert to authenticated with check(
 bucket_id<>'financial-close-evidence' or ((select private.be_close_review_allowed_v1()) and split_part(name,'/',2)=(select auth.uid())::text and position('..' in name)=0
 and exists(select 1 from public.be_close_review_case_v1 c join public.be_close_review_period_v1 p using(month_start) where c.id::text=split_part(name,'/',1) and c.state<>'VERIFIED' and p.state='OPEN')));
create policy close_review_evidence_anon_guard on storage.objects as restrictive for select to anon using(bucket_id<>'financial-close-evidence');
create policy close_review_evidence_anon_insert_guard on storage.objects as restrictive for insert to anon with check(bucket_id<>'financial-close-evidence');
create policy close_review_evidence_no_replace on storage.objects as restrictive for update to public using(bucket_id<>'financial-close-evidence') with check(bucket_id<>'financial-close-evidence');
create policy close_review_evidence_no_delete on storage.objects as restrictive for delete to public using(bucket_id<>'financial-close-evidence');
create or replace function private.be_close_review_action_impl_v1(p_month date,p_action text,p_case uuid,p_note text,p_path text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare a uuid:=auth.uid(); p public.be_close_review_period_v1%rowtype; c public.be_close_review_case_v1%rowtype;
 action_name text:=upper(coalesce(p_action,'')); n text:=btrim(coalesce(p_note,''));
 pending integer; imbalance integer; cutoff date; snap jsonb; linked public.be_close_document_status_v1%rowtype;
begin
 if a is null or not private.be_close_review_allowed_v1() then raise exception 'Financial closing access denied' using errcode='42501'; end if;
 if p_month is null or extract(day from p_month)<>1 or p_month>date_trunc('month',now() at time zone 'Asia/Yangon')::date then
 raise exception 'Invalid closing month' using errcode='22023'; end if;
 if action_name not in ('INIT','ATTACH','LINK_DOCUMENT','VERIFY','RETURN_CASE','SUBMIT','APPROVE','REOPEN') or length(n)<8 or length(n)>2000 then
 raise exception 'Action and detailed remarks (8–2000 characters) required' using errcode='22023'; end if;
 if action_name='INIT' then
  insert into public.be_close_review_period_v1(month_start) values(p_month) on conflict do nothing;
  if found then
   perform private.be_close_review_seed_checklist_v1(p_month);
   insert into public.be_close_review_audit_v1(month_start,actor,action,note) values(p_month,a,action_name,n);
  end if;
  return jsonb_build_object('ok',true);
 end if;
 select * into p from public.be_close_review_period_v1 where month_start=p_month for update;
 if not found then raise exception 'Closing workspace not initialized'; end if;
 if action_name in ('ATTACH','LINK_DOCUMENT','VERIFY','RETURN_CASE') then
  if p.state<>'OPEN' then raise exception 'Reopen the evidence pack before making changes'; end if;
  select * into c from public.be_close_review_case_v1 where id=p_case and month_start=p_month for update;
  if not found then raise exception 'Unknown case in selected month'; end if;
  if action_name='ATTACH' then
   if c.state='VERIFIED' then raise exception 'Return case before attaching more evidence'; end if;
   if p_path is null or split_part(p_path,'/',1)<>c.id::text or split_part(p_path,'/',2)<>a::text or position('..' in p_path)>0
      or not exists(select 1 from storage.objects o where o.bucket_id='financial-close-evidence' and o.name=p_path)
   then raise exception 'Uploaded evidence does not exist for this case'; end if;
   insert into public.be_close_review_document_v1(case_id,object_path,uploaded_by,note) values(c.id,p_path,a,n) on conflict(object_path) do nothing;
   if not found then return jsonb_build_object('ok',true,'duplicate_ignored',true); end if;
   update public.be_close_review_case_v1 set state='EVIDENCE_READY',reviewer=null,reviewed_at=null,review_note=null where id=c.id;
  elsif action_name='LINK_DOCUMENT' then
   if c.state='VERIFIED' then raise exception 'Return case before linking more evidence'; end if;
   -- The source document is already stored and independently verified in another Finance screen.
   select * into linked from public.be_close_document_status_v1 d
    where d.id::text=p_path and d.month_start=p_month and d.uploaded and d.decision='VERIFIED'
      and d.reviewed_by is distinct from d.uploaded_by and length(btrim(coalesce(d.existing_record_ref,'')))>0;
   if not found then raise exception 'Select an uploaded, independently verified document for the same month'; end if;
   insert into public.be_close_review_document_v1(case_id,object_path,uploaded_by,note,bucket_id,storage_path,external_document_id,display_name)
    values(c.id,c.id::text||'/linked/'||linked.id::text,linked.uploaded_by,n,'financial-close-documents-v1',linked.object_path,linked.id,linked.original_filename)
    on conflict(object_path) do nothing;
   if not found then return jsonb_build_object('ok',true,'duplicate_ignored',true); end if;
   update public.be_close_review_case_v1 set state='EVIDENCE_READY',reviewer=null,reviewed_at=null,review_note=null where id=c.id;
  elsif action_name='VERIFY' then
   if c.state<>'EVIDENCE_READY' or not exists(select 1 from public.be_close_review_document_v1 d join storage.objects o on o.bucket_id=d.bucket_id and o.name=coalesce(d.storage_path,d.object_path) where d.case_id=c.id and (d.external_document_id is null or exists(select 1 from public.be_close_document_status_v1 x where x.id=d.external_document_id and x.uploaded and x.decision='VERIFIED')))
   then raise exception 'Registered evidence is required'; end if;
   if exists(select 1 from public.be_close_review_document_v1 d where d.case_id=c.id and d.uploaded_by=a) then
     raise exception 'Independent reviewer required: uploader cannot verify this case' using errcode='42501';
   end if;
   update public.be_close_review_case_v1 set state='VERIFIED',reviewer=a,reviewed_at=now(),review_note=n where id=c.id;
  else
   if c.state='OPEN' then raise exception 'Case is already open'; end if;
   update public.be_close_review_case_v1 set state='OPEN',reviewer=null,reviewed_at=null,review_note=n where id=c.id;
  end if;
  insert into public.be_close_review_audit_v1(month_start,case_id,actor,action,note,detail)
   values(p_month,c.id,a,action_name,n,jsonb_build_object('prior_state',c.state,'evidence_reference',case when action_name in ('ATTACH','LINK_DOCUMENT') then p_path else null end));
 elsif action_name='SUBMIT' then
  if p.state<>'OPEN' then raise exception 'Only open evidence packs can be submitted'; end if;
  if p_month>=date_trunc('month',now() at time zone 'Asia/Yangon')::date then raise exception 'Current month is not complete'; end if;
  if (select count(*) from public.be_close_review_case_v1 where month_start=p_month and source_key like 'CHECK:%')<>7
     or exists(select 1 from public.be_close_review_case_v1 where month_start=p_month and state<>'VERIFIED')
  then raise exception 'All evidence checks and imported exceptions must be independently verified'; end if;
  if exists(select 1 from public.be_close_review_document_v1 d join public.be_close_review_case_v1 c on c.id=d.case_id where c.month_start=p_month and d.external_document_id is not null and not exists(select 1 from public.be_close_document_status_v1 x where x.id=d.external_document_id and x.uploaded and x.decision='VERIFIED')) then raise exception 'A linked source document is no longer verified'; end if;
  update public.be_close_review_period_v1 set state='SUBMITTED',submitted_by=a,submitted_at=now(),approved_by=null,approved_at=null,approval_snapshot=null where month_start=p_month;
  insert into public.be_close_review_audit_v1(month_start,actor,action,note) values(p_month,a,action_name,n);
 elsif action_name='APPROVE' then
  if not coalesce(public.be_accounting_can_v1('period_close'),false) then raise exception 'Ledger administrator approval required' using errcode='42501'; end if;
  if p.state<>'SUBMITTED' or p.submitted_by is null or p.submitted_by=a then raise exception 'Different authorized approver required' using errcode='42501'; end if;
  if p_month>=date_trunc('month',now() at time zone 'Asia/Yangon')::date or exists(select 1 from public.be_close_review_case_v1 where month_start=p_month and state<>'VERIFIED')
  then raise exception 'Evidence pack is incomplete'; end if;
  if exists(select 1 from public.be_close_review_document_v1 d join public.be_close_review_case_v1 c on c.id=d.case_id where c.month_start=p_month and d.external_document_id is not null and not exists(select 1 from public.be_close_document_status_v1 x where x.id=d.external_document_id and x.uploaded and x.decision='VERIFIED')) then raise exception 'A linked source document is no longer verified'; end if;
  cutoff:=(p_month+interval '1 month')::date;
  select count(*) into pending from public.be_accounting_events where event_date>=p_month and event_date<cutoff and review_status in ('DRAFT','REVIEW_PENDING','APPROVED','NEEDS_REVIEW','HELD','SYNC_FAILED');
  select count(*) into imbalance from (select j.id from public.be_journal_entries j left join public.be_journal_lines l on l.journal_id=j.id where j.status='POSTED' and j.accounting_date>=p_month and j.accounting_date<cutoff group by j.id having coalesce(sum(l.debit_amount),0)<=0 or coalesce(sum(l.credit_amount),0)<=0 or sum(l.debit_amount)<>sum(l.credit_amount)) bad;
  if pending>0 or imbalance>0 then raise exception 'Ledger review incomplete: % unresolved event(s), % unbalanced journal(s)',pending,imbalance; end if;
  select jsonb_build_object('approved_at',now(),'reference_only',true,'source_sha256',(select source_sha256 from public.be_financial_close_evidence_v1 where month_start=p_month),
   'verified_cases',(select count(*) from public.be_close_review_case_v1 where month_start=p_month and state='VERIFIED'),
   'posted_journals',(select count(*) from public.be_journal_entries where status='POSTED' and accounting_date>=p_month and accounting_date<cutoff),
   'actual_ledger_locked',false) into snap;
  update public.be_close_review_period_v1 set state='APPROVED',approved_by=a,approved_at=now(),approval_snapshot=snap where month_start=p_month;
  insert into public.be_close_review_audit_v1(month_start,actor,action,note,detail) values(p_month,a,action_name,n,snap);
 elsif action_name='REOPEN' then
  if not coalesce(public.be_accounting_can_v1('period_close'),false) or p.state='OPEN' then raise exception 'Ledger administrator can return a submitted or approved pack' using errcode='42501'; end if;
  update public.be_close_review_period_v1 set state='OPEN',submitted_by=null,submitted_at=null,approved_by=null,approved_at=null,approval_snapshot=null where month_start=p_month;
  insert into public.be_close_review_audit_v1(month_start,actor,action,note,detail) values(p_month,a,action_name,n,jsonb_build_object('prior_state',p.state,'previous_snapshot',p.approval_snapshot));
 end if;
 return jsonb_build_object('ok',true);
end $$;
create or replace function public.be_close_review_workspace_v1(p_month date) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
begin
 if not private.be_close_review_allowed_v1() then raise exception 'Financial closing access denied' using errcode='42501'; end if;
 if p_month is null or extract(day from p_month)<>1 then raise exception 'Select a month'; end if;
 return jsonb_build_object(
  'month',p_month,'actor',auth.uid(),'can_approve',coalesce(public.be_accounting_can_v1('period_close'),false),
  'period',(select to_jsonb(p) from public.be_close_review_period_v1 p where p.month_start=p_month),
  'source',(select review_detail->'documentary_reconciliation_v2' from public.be_financial_close_evidence_v1 where month_start=p_month),
  'cases',coalesce((select jsonb_agg(to_jsonb(c) order by c.category,c.source_key) from public.be_close_review_case_v1 c where c.month_start=p_month),'[]'),
  'available_documents',coalesce((select jsonb_agg(jsonb_build_object('id',d.id,'workstream',d.workstream,'reference',d.reference,'original_filename',d.original_filename,'verified_amount_mmk',d.verified_amount_mmk,'existing_record_ref',d.existing_record_ref) order by d.created_at desc) from public.be_close_document_status_v1 d where d.month_start=p_month and d.uploaded and d.decision='VERIFIED'),'[]'),
  'documents',coalesce((select jsonb_agg(to_jsonb(d) order by d.created_at) from public.be_close_review_document_v1 d join public.be_close_review_case_v1 c on c.id=d.case_id where c.month_start=p_month),'[]'),
  'references',coalesce((select jsonb_agg(to_jsonb(r) order by r.kind,r.source_key) from public.be_close_review_reference_v1 r where r.month_start=p_month),'[]'),
  'audit',coalesce((select jsonb_agg(to_jsonb(x) order by x.id desc) from (select * from public.be_close_review_audit_v1 where month_start=p_month order by id desc limit 200) x),'[]'));
end $$;

-- Synthetic training reference values only. No operational ledger/parcel/payment inserts.
insert into public.be_financial_close_evidence_v1(month_start,source_as_of,source_sha256,source_filename,historical_ways,fee_potential_mmk,payroll_net_funding_basis_mmk,payroll_including_ssb_estimate_mmk,employer_ssb_estimate_mmk,classified_nonpayroll_mmk,additional_reviewed_cost_mmk,corroborated_ways,corroborated_fee_mmk,corroborated_provider_cost_mmk,review_detail,close_blocker)
select m,'2026-12-24'::date,repeat('0',64),'UAT_SYNTHETIC_TRAINING_ONLY',10,50000,10000,10500,500,15000,2500,4,20000,10000,
jsonb_build_object('training_only',true,'documentary_reconciliation_v2',jsonb_build_object('review_as_of','2026-12-24','training_only',true,'note','Synthetic sandbox figures, not Britium business records'),'expense_categories_v1',jsonb_build_object('training_admin_mmk',2500)),
'UAT training evidence required — fictional values only'
from (values ('2026-11-01'::date),('2026-12-01'::date)) v(m);
insert into public.be_close_review_period_v1(month_start) select month_start from public.be_financial_close_evidence_v1 on conflict do nothing;
select private.be_close_review_seed_checklist_v1(month_start) from public.be_close_review_period_v1;
insert into public.be_close_review_case_v1(month_start,source_key,category,title,amount_mmk,source_detail) values
('2026-11-01','UAT:EXPENSE:001','CASHBOOK','UAT TRAINING: expense voucher missing',2500,'{"training_only":true,"reference":"TRAINING-VOUCHER-001"}'),
('2026-11-01','UAT:SETTLEMENT:001','SETTLEMENT_BATCH','UAT TRAINING: merchant confirmation required',10000,'{"training_only":true,"reference":"TRAINING-SETTLEMENT-001"}')
on conflict(source_key) do nothing;
insert into public.be_close_review_reference_v1(source_key,month_start,kind,detail) values
('UAT:WAY:001','2026-11-01','WAY','{"training_only":true,"way":"TRAINING-WAY-001","merchant_name":"Fictional merchant","item_amount":10000}'),
('UAT:BATCH:001','2026-11-01','BATCH','{"training_only":true,"batch_number":"TRAINING-BATCH-001","amount":10000}')
on conflict(source_key) do nothing;
