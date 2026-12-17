-- Align the existing read-only account support gate with the canonical registry role precedence.
-- Keep the active, verified identity checks, audit events, and existing function grants unchanged.
do $migration$
declare
  source_sql text;
  prior_gate constant text := $old$lower(replace(r.role,'_',''))='superadmin'$old$;
  canonical_gate constant text := $new$lower(regexp_replace(btrim(coalesce(nullif(r.role_code,''),nullif(r.app_role,''),nullif(r.user_role,''),nullif(r.role,''),'guest')),'[ _-]+','','g'))='superadmin'$new$;
begin
  select pg_get_functiondef('private.be_account_support_view_impl_v1(text,text,text,text)'::regprocedure) into source_sql;
  if position(canonical_gate in source_sql) > 0 and position(prior_gate in source_sql) = 0 then
    return;
  end if;
  if source_sql is null or (length(source_sql) - length(replace(source_sql,prior_gate,''))) <> length(prior_gate) then
    raise exception 'Account support role-gate source changed; review before applying';
  end if;
  execute replace(source_sql,prior_gate,canonical_gate);
end
$migration$;