CREATE OR REPLACE FUNCTION public.be_supervisor_workforce_options()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with roster as materialized (select public.be_wayplan_assignment_options_v44() options)
  select jsonb_build_object(
    'ok', true,

    'riders', coalesce((select jsonb_agg(jsonb_build_object('value',j->>'id','label',j->>'name','code',j->>'id','name',j->>'name','phone',j->>'phone','mobile_auth_ready',j->'mobile_auth_ready') order by j->>'name') from roster cross join lateral jsonb_array_elements(roster.options->'riders') j), '[]'::jsonb),

    'drivers', coalesce((select jsonb_agg(jsonb_build_object('value',j->>'id','label',j->>'name','code',j->>'id','name',j->>'name','phone',j->>'phone','mobile_auth_ready',j->'mobile_auth_ready') order by j->>'name') from roster cross join lateral jsonb_array_elements(roster.options->'drivers') j), '[]'::jsonb),

    'helpers', coalesce((select jsonb_agg(jsonb_build_object('value',j->>'id','label',j->>'name','code',j->>'id','name',j->>'name','phone',j->>'phone','mobile_auth_ready',j->'mobile_auth_ready') order by j->>'name') from roster cross join lateral jsonb_array_elements(roster.options->'helpers') j), '[]'::jsonb),

    'vehicles', coalesce((
      select jsonb_agg(jsonb_build_object(
        'value', record_key,
        'label', concat_ws(
          ' · ',
          nullif(payload ->> 'vehicle_no', ''),
          nullif(payload ->> 'vehicle_type', ''),
          nullif(payload ->> 'capacity_kg', '') || ' kg'
        ),
        'code', record_key,
        'name', coalesce(payload ->> 'vehicle_no', payload ->> 'vehicle_name', payload ->> 'fleet_id', record_key),
        'vehicle_type', payload ->> 'vehicle_type',
        'capacity_kg', payload ->> 'capacity_kg'
      ) order by record_key)
      from public.be_master_data_rows
      where dataset_key = 'fleet_master'
        and deleted_at is null
        and record_key like 'FLT%'
        and coalesce(payload ->> 'vehicle_no', '') <> ''
    ), '[]'::jsonb)
  );
$function$
;