do $migration$
declare
  v_definition text := pg_get_functiondef('public.be_data_entry_destination_key_v17(text)'::regprocedure);
  v_anchor text := $alias$when 'ဒဂုံမြို့သစ်ဆိပ်ကမ်း' then 'ဒဂုံဆိပ်ကမ်း'$alias$;
begin
  if strpos(v_definition, v_anchor) = 0 then
    raise exception 'Expected Dagon Seikkan destination alias';
  end if;
  -- The destination normalizer removes မြို့ before comparing aliases.
  execute replace(v_definition, v_anchor, v_anchor
    || E'\n    ' || $alias$when 'ဒဂုံသစ်ဆိပ်ကမ်း' then 'ဒဂုံဆိပ်ကမ်း'$alias$);
  if public.be_data_entry_delivery_route_v26(
    'ဒဂုံမြို့သစ် (ဆိပ်ကမ်း) မြို့နယ်', 1000, 'Verification street', null
  )->>'region_code' is distinct from 'YANGON' then
    raise exception 'Dagon Seikkan must resolve to Yangon';
  end if;
end
$migration$;
