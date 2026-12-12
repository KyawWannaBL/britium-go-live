-- The compatibility event pre-populates remarks with the reason label.
-- Preserve the actual note submitted for that same recorded attempt.
do $migration$
declare
  v_def text:=pg_get_functiondef('public.be_field_team_delivery_action_v77(jsonb)'::regprocedure);
  v_old text:=$old$        and pe.exception_code=a.reason and pe.created_at=a.created_at
        and nullif(btrim(pe.remarks),'') is null;$old$;
  v_new text:=$new$        and pe.exception_code=a.reason and pe.created_at=a.created_at;$new$;
begin
  if strpos(v_def,v_old)=0 then
    if strpos(v_def,v_new)>0 then return; end if;
    raise exception 'Review the current field exception note writer before applying.';
  end if;
  execute replace(v_def,v_old,v_new);
end
$migration$;
