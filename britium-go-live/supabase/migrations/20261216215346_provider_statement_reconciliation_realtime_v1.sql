
-- Provider statement staging: immutable source evidence, no automatic financial postings.
create table if not exists private.be_provider_statement_evidence_v1 (
  id bigint generated always as identity primary key,
  source_document text not null check(length(source_document) between 1 and 250),
  evidence jsonb not null check(jsonb_typeof(evidence)='object'),
  source_fingerprint text generated always as (md5(evidence::text)) stored,
  imported_at timestamptz not null default now(),
  imported_by uuid,
  import_context text not null default 'AUTHENTICATED_FINANCE_IMPORT',
  unique(source_document,source_fingerprint)
);
alter table private.be_provider_statement_evidence_v1 enable row level security;
revoke all on private.be_provider_statement_evidence_v1 from public,anon,authenticated;
create index if not exists be_provider_statement_way_idx_v1 on private.be_provider_statement_evidence_v1 ((evidence->>'production_way_id'));
-- Only a change counter is published, never parcel IDs, provider documents or financial amounts.
create table if not exists public.be_provider_reconciliation_signal_v1 (
  id int primary key check(id=1),
  revision bigint not null default 0,
  changed_at timestamptz not null default now()
);
insert into public.be_provider_reconciliation_signal_v1(id) values(1) on conflict do nothing;
alter table public.be_provider_reconciliation_signal_v1 enable row level security;
revoke all on public.be_provider_reconciliation_signal_v1 from public,anon,authenticated;
grant select on public.be_provider_reconciliation_signal_v1 to authenticated;
create policy be_provider_reconciliation_signal_staff_v1 on public.be_provider_reconciliation_signal_v1 for select to authenticated
using ((select auth.uid()) is not null and lower(replace(coalesce((select public.be_current_role()),''),'-','_')) in
('finance','finance_manager','finance_user','accountant','superadmin','super_admin','admin','customer_service','cs','support'));
create or replace function private.be_provider_reconciliation_signal_v1() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  update public.be_provider_reconciliation_signal_v1 set revision=revision+1,changed_at=clock_timestamp() where id=1;
  return null;
end $$;
revoke all on function private.be_provider_reconciliation_signal_v1() from public,anon,authenticated;
create trigger be_provider_report_signal_v1 after insert on private.be_provider_statement_evidence_v1
for each statement execute function private.be_provider_reconciliation_signal_v1();
create trigger be_provider_cs_signal_v1 after insert or update or delete on public.be_thirdparty_cs_current_v1
for each statement execute function private.be_provider_reconciliation_signal_v1();
create trigger be_provider_finance_signal_v1 after insert or update or delete on public.be_thirdparty_finance_review_v1
for each statement execute function private.be_provider_reconciliation_signal_v1();
create trigger be_provider_posted_signal_v1 after insert or update or delete on private.be_third_party_way_settlements
for each statement execute function private.be_provider_reconciliation_signal_v1();
do $$ begin
if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='be_provider_reconciliation_signal_v1') then
alter publication supabase_realtime add table public.be_provider_reconciliation_signal_v1;
end if; end $$;
create or replace function public.be_finance_import_provider_statement_v1(p_document text,p_rows jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_actor uuid:=private.be_require_third_party_finance(); v_count int;
begin
  if length(btrim(coalesce(p_document,''))) not between 1 and 250 or jsonb_typeof(p_rows) is distinct from 'array'
     or jsonb_array_length(p_rows) not between 1 and 500 then raise exception 'Provide a named report of 1–500 rows'; end if;
  if exists(select 1 from jsonb_array_elements(p_rows) r where jsonb_typeof(r)<>'object'
      or length(coalesce(r->>'provider','')) not between 1 and 100
      or length(coalesce(r->>'statement_way_id','')) not between 1 and 100
      or length(r::text)>4000) then raise exception 'Each row needs provider and statement Way ID; use the standard template'; end if;
  insert into private.be_provider_statement_evidence_v1(source_document,evidence,imported_by)
  select btrim(p_document),r - 'management_verified',v_actor from jsonb_array_elements(p_rows) r
  on conflict(source_document,source_fingerprint) do nothing;
  get diagnostics v_count=row_count;
  return jsonb_build_object('inserted',v_count,'submitted',jsonb_array_length(p_rows),'posted',0);
end $$;
revoke all on function public.be_finance_import_provider_statement_v1(text,jsonb) from public,anon,authenticated;
grant execute on function public.be_finance_import_provider_statement_v1(text,jsonb) to authenticated;
-- Live comparison against the existing authenticated Finance queue and immutable settlement ledger.
create or replace function public.be_finance_provider_statement_review_v1(p_document text default null,p_limit int default 500) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare v_result jsonb;
begin
perform private.be_require_third_party_finance();
with base as materialized (
 select e.id,e.source_document,e.evidence,e.imported_at,
   d.delivery_way_id, (d.created_at at time zone 'Asia/Yangon')::date as registered_date,
   q.ready_for_finance,q.expected_cod_mmk,q.provider_code as live_provider,q.outcome as live_outcome,
   s.received_cod_mmk as posted_receipt_mmk, s.britium_income_mmk as posted_income_mmk,
   case when d.delivery_way_id is null then 'UNMATCHED'
   when s.delivery_way_id is not null then
     case when s.received_cod_mmk::text = e.evidence->>'net_receipt_mmk' or
       (e.evidence->>'net_receipt_mmk' ~ '^[0-9]+(\.[0-9]+)?$' and s.received_cod_mmk=(e.evidence->>'net_receipt_mmk')::numeric)
       then 'POSTED_MATCH' else 'POSTED_VARIANCE' end
   when not (upper(btrim(e.evidence->>'statement_way_id'))=upper(d.delivery_way_id)
     or regexp_replace(upper(btrim(e.evidence->>'statement_way_id')),'-0+([0-9]+)$','-\1')=regexp_replace(upper(d.delivery_way_id),'-0+([0-9]+)$','-\1')
     or upper(btrim(e.evidence->>'statement_way_id'))=any(private.be_verified_manual_way_ids(d.delivery_way_id))) then 'IDENTITY_REVIEW'
   when upper(btrim(coalesce(q.provider_code,'')))<>upper(btrim(e.evidence->>'provider')) then 'PROVIDER_REVIEW'
   when (e.evidence->>'statement_cod_mmk') is null or (e.evidence->>'statement_cod_mmk') !~ '^[0-9]+(\.[0-9]+)?$' then 'AMOUNT_EVIDENCE_MISSING'
   when q.expected_cod_mmk is distinct from (e.evidence->>'statement_cod_mmk')::numeric then 'COD_VARIANCE'
   when coalesce(e.evidence->>'status','') not in ('COMPLETED','DELIVERED','DROP') or q.outcome is distinct from 'DELIVERED' then 'DELIVERY_REVIEW'
   when nullif(e.evidence->>'payment_date','') is null or nullif(e.evidence->>'provider_waybill','') is null then 'PAYMENT_EVIDENCE_MISSING'
   when not (coalesce(e.evidence->>'net_receipt_mmk','') ~ '^[0-9]+(\.[0-9]+)?$'
     and coalesce(e.evidence->>'provider_charge_mmk','') ~ '^[0-9]+(\.[0-9]+)?$'
     and coalesce(e.evidence->>'cod_fee_mmk','') ~ '^[0-9]+(\.[0-9]+)?$') then 'AMOUNT_EVIDENCE_MISSING'
   when (e.evidence->>'net_receipt_mmk')::numeric+(e.evidence->>'provider_charge_mmk')::numeric+(e.evidence->>'cod_fee_mmk')::numeric <> q.expected_cod_mmk then 'AMOUNT_VARIANCE'
   when q.ready_for_finance is distinct from true or q.previously_posted is distinct from false then 'FINANCE_REVIEW'
   when coalesce(e.evidence->>'source_review','') like '%Royal versions differ%' then 'SOURCE_CONFLICT'
   else 'READY_FOR_FINANCE_REVIEW' end as review_state
 from private.be_provider_statement_evidence_v1 e
 left join public.be_data_entry_parcel_details d on d.delivery_way_id=e.evidence->>'production_way_id'
 left join private.be_third_party_way_settlement_queue q on q.delivery_way_id=d.delivery_way_id
 left join private.be_third_party_way_settlements s on s.delivery_way_id=d.delivery_way_id
 where p_document is null or e.source_document=p_document
), summary as (select review_state,count(*) n from base group by review_state),
page as (select * from base order by (review_state='READY_FOR_FINANCE_REVIEW') desc, id desc limit least(greatest(coalesce(p_limit,500),1),500))
select jsonb_build_object('total',(select count(*) from base),'summary',(select coalesce(jsonb_object_agg(review_state,n),'{}'::jsonb) from summary),
 'rows',coalesce(jsonb_agg(to_jsonb(page)),'[]'::jsonb),'as_of',now()) into v_result from page;
return v_result;
end $$;
revoke all on function public.be_finance_provider_statement_review_v1(text,int) from public,anon,authenticated;
grant execute on function public.be_finance_provider_statement_review_v1(text,int) to authenticated;
