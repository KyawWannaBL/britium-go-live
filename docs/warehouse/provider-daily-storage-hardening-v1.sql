-- Public storage access remains unchanged for all existing buckets.
-- The new private bucket explicitly denies anonymous access without exposing its authorization predicate.
drop policy wh_provider_daily_scope_insert_v1 on storage.objects;
drop policy wh_provider_daily_scope_read_v1 on storage.objects;
create policy wh_provider_daily_scope_insert_v1 on storage.objects as restrictive for insert to authenticated
with check(bucket_id<>'be-wh-provider-daily-evidence-v1' or public.be_wh_provider_evidence_access_v1(name,true));
create policy wh_provider_daily_scope_read_v1 on storage.objects as restrictive for select to authenticated
using(bucket_id<>'be-wh-provider-daily-evidence-v1' or public.be_wh_provider_evidence_access_v1(name,false));
create policy wh_provider_daily_no_anon_insert_v1 on storage.objects as restrictive for insert to anon
with check(bucket_id<>'be-wh-provider-daily-evidence-v1');
create policy wh_provider_daily_no_anon_read_v1 on storage.objects as restrictive for select to anon
using(bucket_id<>'be-wh-provider-daily-evidence-v1');
revoke execute on function public.be_wh_provider_evidence_access_v1(text,boolean) from anon;
