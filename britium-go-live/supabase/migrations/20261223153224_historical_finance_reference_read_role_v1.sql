-- Use the existing authenticated, registry-backed role resolver. Do not grant access to the internal accounting role resolver.
alter policy historical_finance_authorized_read_v1 on public.be_historical_finance_reference_v1
using ((select auth.uid()) is not null and (select public.be_current_role()) in ('finance','finance_user','accountant','superadmin','super_admin','director','management','app_owner'));
