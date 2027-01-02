-- Only this authorized inventory-reader RPC may run longer than the default 8-second role budget.
-- No role-wide, write, dispatch, parcel, or finance changes.
alter function public.be_warehouse_inventory_snapshot_v1(boolean) set statement_timeout to '30s';
notify pgrst, 'reload schema';
notify pgrst, 'reload config';