-- Aggregate registration counts in a single RLS-preserving read.
-- No parcel or finance records are written; no permissions beyond existing SELECT are granted.
create or replace function public.be_data_entry_registered_counts_v1(p_pickup_ids text[])
returns table(pickup_id text, registered_count bigint)
language plpgsql
stable
security invoker
set search_path = ''
as $function$
begin
  if coalesce(cardinality(p_pickup_ids),0)>500 then
    raise exception 'At most 500 pickup IDs are supported per request' using errcode='22023';
  end if;
  return query
  select d.pickup_id,count(distinct d.parcel_sequence)
  from public.be_data_entry_parcel_details d
  where d.pickup_id=any(p_pickup_ids)
    and d.saved_at is not null
    and d.parcel_sequence>0
  group by d.pickup_id;
end;
$function$;
revoke all on function public.be_data_entry_registered_counts_v1(text[]) from public, anon;
grant execute on function public.be_data_entry_registered_counts_v1(text[]) to authenticated;
notify pgrst, 'reload schema';
