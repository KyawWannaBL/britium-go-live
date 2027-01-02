create or replace function public.be_exact_manifest_recovery_status_v1()
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
begin
 if auth.uid() is null or not public.is_superadmin() then raise exception 'SUPERADMIN_REQUIRED' using errcode='42501';end if;
 return (select jsonb_build_object('source_ways',count(*),'source_blocked',count(*) filter(where block_reason is not null),'eligible_for_validation',count(*) filter(where block_reason is null),'validated',count(*) filter(where validation_status in('VERIFIED_ROLLBACK','REGISTERED_AND_RECEIVED','ALREADY_RECEIVED')),'received',count(*) filter(where validation_status in('REGISTERED_AND_RECEIVED','ALREADY_RECEIVED')),'rows',coalesce(jsonb_agg(jsonb_build_object('way_id',way_id,'block_reason',block_reason,'validation_status',validation_status,'validation_reason',validation_reason) order by source_row),'[]'::jsonb)) from private.be_exact_manifest_recovery_v1);
end $fn$;
revoke all on function public.be_exact_manifest_recovery_status_v1() from public,anon;
grant execute on function public.be_exact_manifest_recovery_status_v1() to authenticated;