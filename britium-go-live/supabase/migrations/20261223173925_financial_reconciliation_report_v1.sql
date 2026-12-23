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
