-- Keep the existing role and access fields while including a display-only position.
do $migration$
declare
  definition text;
  anchor text;
begin
  definition := replace(pg_get_functiondef('public.be_admin_hr_snapshot()'::regprocedure), chr(13), '');
  anchor := E' as display_name,\n\n    coalesce(';
  if strpos(definition, anchor) = 0 then raise exception 'Unexpected employee snapshot source'; end if;
  definition := replace(definition, anchor, E' as display_name,\n    coalesce(nullif(btrim(row_json->>''designation''), ''''), nullif(btrim(row_json->>''position''), ''''), nullif(btrim(row_json->>''job_title''), '''')) as designation,\n\n    coalesce(');
  anchor := E'    display_name,\n    department,';
  if strpos(definition, anchor) = 0 then raise exception 'Unexpected employee snapshot projection'; end if;
  execute replace(definition, anchor, E'    display_name,\n    designation,\n    department,');

  definition := replace(pg_get_functiondef('public.be_hr_dashboard()'::regprocedure), chr(13), '');
  anchor := E'    ) as display_name,\n    coalesce(nullif(trim(e ->> ''department'')';
  if strpos(definition, anchor) = 0 then raise exception 'Unexpected HR dashboard dynamic projection'; end if;
  definition := replace(definition, anchor, E'    ) as display_name,\n    nullif(btrim(e->>''designation''), '''') as designation,\n    coalesce(nullif(trim(e ->> ''department'')');
  anchor := E'    ) as display_name,\n    coalesce(nullif(trim(b.department)';
  if strpos(definition, anchor) = 0 then raise exception 'Unexpected HR dashboard direct projection'; end if;
  definition := replace(definition, anchor, E'    ) as display_name,\n    nullif(btrim(b.designation), '''') as designation,\n    coalesce(nullif(trim(b.department)');
  anchor := E'    display_name as name,\n    department,';
  if strpos(definition, anchor) = 0 then raise exception 'Unexpected HR dashboard final projection'; end if;
  execute replace(definition, anchor, E'    display_name as name,\n    designation,\n    department,');
  if (public.be_hr_dashboard()->>'ok')::boolean is distinct from true then
    raise exception 'HR dashboard verification failed';
  end if;
end
$migration$;
