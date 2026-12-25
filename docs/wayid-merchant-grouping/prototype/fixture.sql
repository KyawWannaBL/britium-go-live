-- Synthetic-only schema for an empty, disposable testing branch. No production data.
create schema if not exists private;
create table public.be_portal_pickup_requests(pickup_id text primary key,pickup_date date,created_at timestamptz default now(),branch_code text default 'YGN',pickup_township text default 'INSEIN',delivery_township text,expected_parcels integer default 0,expected_parcel_count integer default 0,verified_parcels integer default 0,parcel_count integer default 0);
create table public.be_delivery_way_id_registry(delivery_way_id text primary key,pickup_id text,parcel_sequence integer,unique(pickup_id,parcel_sequence));
create table public.be_data_entry_parcel_details(pickup_id text,parcel_sequence int,delivery_way_id text unique,primary key(pickup_id,parcel_sequence));
create table public.be_delivery_way_id_aliases_v33(pickup_id text,parcel_sequence int,canonical_way_id text,alias_way_id text);
create table public.be_pickup_parcel_verifications(pickup_id text,parcel_sequence int,delivery_way_id text);
create table public.be_waybill_ledger(pickup_id text,parcel_sequence int,delivery_way_id text);
create table public.be_warehouse_receipts_v36(pickup_id text,parcel_sequence int,delivery_way_id text);
create table private.be_removed_data_entry_registrations(pickup_id text,parcel_sequence int,delivery_way_id text);
create table public.be_data_entry_register_rows(delivery_way_id text);
create table public.be_portal_cargo_events(delivery_way_id text,deliver_way_id text);
create table public.parcels(way_id text,tracking_code text,amount int);
create table public.shipments(way_id text,tracking_no text);
create function public.be_employee_can_access_territory(uuid,text,text,text) returns boolean language sql stable as $$select auth.uid() is not null and $2='YGN' and auth.uid()::text in ('10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002')$$;
create function public.be_data_entry_require_access_v57(text,boolean) returns jsonb language plpgsql as $$begin if auth.uid() is null then raise exception 'AUTH_REQUIRED';end if;return '{"allowed":true}'::jsonb;end$$;
create function public.be_data_entry_manager_assert_pickup_v1(text,text) returns void language sql as $$select null::void$$;
create function public.be_delivery_way_stem(text) returns text language sql immutable as $$select 'D'||substring(split_part($1,'-',1) from 2)||'-'||split_part($1,'-',2)||'-'$$;
create function public.be_resolve_bulk_merchant_name(text) returns text language sql immutable as $$select case when $1 in ('MMA','KSC') then $1 else null end$$;
create function public.be_data_entry_financial_v2_save(jsonb) returns jsonb language plpgsql as $$
declare wid text;begin
if $1->>'mock_fail'='true' then return '{"ok":false,"persisted":false}'::jsonb;end if;
select delivery_way_id into wid from public.be_delivery_way_id_registry where pickup_id=$1->>'pickup_id' and parcel_sequence=($1->>'parcel_sequence')::int;
insert into public.be_data_entry_parcel_details values($1->>'pickup_id',($1->>'parcel_sequence')::int,wid);
insert into public.parcels values(wid,wid,($1->>'item_price')::int);
return jsonb_build_object('ok',true,'persisted',true,'canonical_way_id',wid);
end$$;
