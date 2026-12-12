-- Data Entry can remove its merchant registrations through the existing audited
-- prepublication workflow. The territory permission remains limited to parcel edits.
update public.be_role_authority_matrix
set rights = jsonb_set(rights, '{modules,data_entry,delete}', 'true'::jsonb)
where lower(replace(role_id, '-', '_')) = 'data_entry'
  and rights #> '{modules,data_entry}' is not null;

create or replace function private.be_check_data_entry_pickup_write(p_pickup_id text, p_action text)
returns void language plpgsql stable security definer set search_path = ''
as $$
begin
  if public.be_current_role() in ('data_entry', 'encoder') and not exists (
    select 1 from public.be_portal_pickup_requests p
    where p.pickup_id = p_pickup_id
      and public.be_employee_can_access_territory(
        null::uuid, p.branch_code, coalesce(p.pickup_township, p.delivery_township), p_action
      )
  ) then
    raise exception 'This pickup is outside your assigned Data Entry territory.' using errcode = '42501';
  end if;
end;
$$;
revoke all on function private.be_check_data_entry_pickup_write(text, text) from public, anon, authenticated;

-- Preserve the live save/add/delete chains, including all operational history guards.
do $patch$
declare
  v_def text;
  v_marker text;
  v_guard text;
begin
  v_def := pg_get_functiondef('public.be_data_entry_financial_v2_save(jsonb)'::regprocedure);
  v_marker := '  if v_handoff is not null then';
  v_guard := $guard$
  perform private.be_check_data_entry_pickup_write(
    upper(btrim(p_payload->>'pickup_id')), 'update'
  );
  if nullif(p_payload->>'expected_registration_updated_at','') is not null then
    perform public.be_data_entry_require_access_v57('update', false);
    perform pg_advisory_xact_lock(hashtextextended('WAYBILL:' || upper(btrim(p_payload->>'pickup_id')), 0));
    if not exists (
      select 1 from public.be_data_entry_parcel_details
      where pickup_id = upper(btrim(p_payload->>'pickup_id'))
        and parcel_sequence = (p_payload->>'parcel_sequence')::integer
        and updated_at = (p_payload->>'expected_registration_updated_at')::timestamptz
    ) then
      return jsonb_build_object('ok', false, 'persisted', false, 'errors', jsonb_build_array(
        jsonb_build_object('code','REGISTRATION_CHANGED',
          'message','This registration changed. Refresh and review it before saving.')
      ));
    end if;
  end if;
$guard$;
  if strpos(v_def, v_marker) = 0 then
    raise exception 'Registration save contract changed';
  end if;
  if strpos(v_def, 'expected_registration_updated_at') = 0 then
    execute replace(v_def, v_marker, v_guard || v_marker);
  end if;

  v_def := pg_get_functiondef('public.be_data_entry_financial_v2_add_registrations(jsonb)'::regprocedure);
  v_marker := '  PERFORM public.be_data_entry_manager_assert_pickup_v1(v_pickup_id,''update'');';
  if strpos(v_def, v_marker) = 0 then
    raise exception 'Registration addition contract changed';
  end if;
  if strpos(v_def, 'private.be_check_data_entry_pickup_write') = 0 then
    execute replace(v_def, v_marker, v_marker || E'\n  perform private.be_check_data_entry_pickup_write(v_pickup_id, ''create'');');
  end if;

  v_def := pg_get_functiondef('public.be_data_entry_registration_delete_v1(jsonb)'::regprocedure);
  v_marker := ' perform pg_advisory_xact_lock(hashtextextended(''WAYBILL:''||v_pickup,0));';
  if strpos(v_def, v_marker) = 0 then
    raise exception 'Registration deletion contract changed';
  end if;
  if strpos(v_def, 'private.be_check_data_entry_pickup_write') = 0 then
    execute replace(v_def, v_marker, E' perform private.be_check_data_entry_pickup_write(v_pickup, ''update'');\n' || v_marker);
  end if;
end;
$patch$;

create or replace function private.be_data_entry_discard_draft(p_pickup_id text, p_sequence integer)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  perform public.be_data_entry_require_access_v57('create', false);
  perform public.be_data_entry_manager_assert_pickup_v1(p_pickup_id, 'update');
  perform private.be_check_data_entry_pickup_write(p_pickup_id, 'update');
  perform pg_advisory_xact_lock(hashtextextended('WAYBILL:' || p_pickup_id, 0));
  if exists (select 1 from public.be_data_entry_parcel_details
     where pickup_id = p_pickup_id and parcel_sequence = p_sequence) then
    raise exception 'This parcel is now registered. Reopen its registration before making changes.' using errcode = '40001';
  end if;
  delete from public.be_data_entry_pending_drafts
  where owner_id = auth.uid() and pickup_id = p_pickup_id and parcel_sequence = p_sequence;
end;
$$;
revoke all on function private.be_data_entry_discard_draft(text,integer) from public, anon;
grant execute on function private.be_data_entry_discard_draft(text,integer) to authenticated;

create or replace function public.be_data_entry_discard_draft(p_pickup_id text, p_sequence integer)
returns void language sql security invoker set search_path = ''
as $$
  select private.be_data_entry_discard_draft(upper(btrim(p_pickup_id)), p_sequence);
$$;
revoke all on function public.be_data_entry_discard_draft(text,integer) from public, anon;
grant execute on function public.be_data_entry_discard_draft(text,integer) to authenticated;
