begin;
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
commit;
