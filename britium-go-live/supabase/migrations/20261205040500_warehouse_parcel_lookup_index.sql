-- Support both sides of the Warehouse receipt lookup on parcels.
-- The existing unique Way ID index excludes blank values and cannot satisfy this lookup.
set local lock_timeout = '3s';
create index if not exists parcels_way_id_warehouse_lookup_idx on public.parcels (way_id);
