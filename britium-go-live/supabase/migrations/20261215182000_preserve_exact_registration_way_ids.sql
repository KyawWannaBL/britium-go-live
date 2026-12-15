-- Resolve complete ID values so an alias cannot rewrite the prefix of another Way ID.
create or replace function public.be_rewrite_delivery_way_aliases_jsonb(p_value jsonb)
returns jsonb
language plpgsql
stable security definer
set search_path = 'pg_catalog', 'pg_temp'
as $function$
declare
  resolved_id text;
begin
  case jsonb_typeof(p_value)
    when 'object' then
      return coalesce((
        select jsonb_object_agg(entry.key, public.be_rewrite_delivery_way_aliases_jsonb(entry.value))
        from jsonb_each(p_value) as entry
      ), '{}'::jsonb);
    when 'array' then
      return coalesce((
        select jsonb_agg(public.be_rewrite_delivery_way_aliases_jsonb(entry.value) order by entry.position)
        from jsonb_array_elements(p_value) with ordinality as entry(value, position)
      ), '[]'::jsonb);
    when 'string' then
      select a.canonical_way_id into resolved_id
      from public.be_delivery_way_id_aliases_v33 a
      where a.alias_way_id = (p_value #>> '{}');
      return coalesce(to_jsonb(resolved_id), p_value);
    else
      return p_value;
  end case;
end;
$function$;
