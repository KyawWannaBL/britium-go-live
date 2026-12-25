begin;

alter table public.be_data_entry_parcel_details
  add column registration_handoff jsonb not null default '{}'::jsonb,
  add column registration_address_parts jsonb not null default '{}'::jsonb;

create function public.be_data_entry_handoff_options_v1()
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, pg_temp
as $$
begin
  perform public.be_data_entry_require_access_v57('view', false);
  return jsonb_build_object(
    'providers', (select coalesce(jsonb_agg(jsonb_build_object('code',provider_code,'label',display_name) order by display_name),'[]')
      from public.be_data_entry_service_providers where is_active and provider_type in ('OUTSOURCE','BRANCH','TERMINAL')),
    'sites', (select coalesce(jsonb_agg(jsonb_build_object('code',location_code,'label',location_name) order by location_name),'[]')
      from public.be_wayplan_service_locations where active and latitude between 9 and 29 and longitude between 92 and 102),
    'branches', (select coalesce(jsonb_agg(jsonb_build_object('code',branch_code,'label',branch_name) order by branch_name),'[]')
      from public.be_branch_offices where active and lower(authority_status)='approved')
  );
end;
$$;

revoke all on function public.be_data_entry_handoff_options_v1() from public, anon;
grant execute on function public.be_data_entry_handoff_options_v1() to authenticated;

alter function public.be_data_entry_financial_v2_save(jsonb) rename to be_data_entry_save_before_handoff;
revoke all on function public.be_data_entry_save_before_handoff(jsonb) from public, anon, authenticated, service_role;

create function public.be_data_entry_financial_v2_save(p_payload jsonb)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  v_handoff jsonb := p_payload->'registration_handoff';
  v_address jsonb := p_payload->'registration_address_parts';
  v_phone_2 text := nullif(btrim(p_payload->>'recipient_phone_2'),'');
  v_options jsonb;
  v_field text;
  v_list text;
  v_value text;
  v_result jsonb;
  v_updated_at timestamptz;
begin
  if v_handoff is not null then
    v_options := public.be_data_entry_handoff_options_v1();
    if jsonb_typeof(v_handoff) is distinct from 'object'
       or (v_handoff - array['provider','site','branch']) <> '{}'::jsonb then
      raise exception 'Invalid registration handoff fields' using errcode='22023';
    end if;
    for v_field, v_list in select * from (values ('provider','providers'),('site','sites'),('branch','branches')) lists(field,list)
    loop
      if v_handoff ? v_field then
        v_value := v_handoff->>v_field;
        if v_value is null or not exists (
          select 1 from jsonb_array_elements(v_options->v_list) o where o->>'code'=v_value
        ) then
          raise exception 'Registration handoff % must use the active master list', v_field using errcode='22023';
        end if;
      end if;
    end loop;
  end if;

  if v_address is not null and (jsonb_typeof(v_address) is distinct from 'object'
     or (v_address - array['houseNumber','streetName','addressRemarks']) <> '{}'::jsonb) then
    raise exception 'Invalid registration address components' using errcode='22023';
  end if;

  if v_phone_2 is not null and v_phone_2 !~ '^[+]?[0-9]{6,15}$' then
    raise exception 'Invalid alternate receiver phone number' using errcode='22023';
  end if;
  v_result := public.be_data_entry_save_before_handoff(p_payload);
  if (v_handoff is not null or v_address is not null or p_payload ? 'recipient_phone_2') and (v_result->>'ok')::boolean and (v_result->>'persisted')::boolean
     and not coalesce((v_result->>'idempotent_replay')::boolean,false) then
    update public.be_data_entry_parcel_details
    set registration_handoff=coalesce(v_handoff,registration_handoff),
        registration_address_parts=coalesce(v_address,registration_address_parts),
        contact_no_2=case when p_payload ? 'recipient_phone_2' then v_phone_2 else contact_no_2 end
    where pickup_id=upper(btrim(p_payload->>'pickup_id'))
      and parcel_sequence=(p_payload->>'parcel_sequence')::integer
      and updated_at=(v_result->>'registration_updated_at')::timestamptz
    returning updated_at into v_updated_at;
    if not found then
      raise exception 'The parcel version could not be confirmed while saving its registration details' using errcode='40001';
    end if;
    v_result := v_result || jsonb_build_object('registration_updated_at',v_updated_at);
  end if;
  return v_result;
end;
$$;

revoke all on function public.be_data_entry_financial_v2_save(jsonb) from public, anon;
grant execute on function public.be_data_entry_financial_v2_save(jsonb) to authenticated, service_role;

commit;
