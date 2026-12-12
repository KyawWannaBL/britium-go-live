create or replace function private.be_data_entry_edit_locked(p_way_id text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.be_wayplan_membership_v40 m where m.delivery_way_id=p_way_id
  ) or exists (
    select 1 from public.be_wayplan_dispatch_stops s where s.delivery_way_id=p_way_id
  ) or exists (
    select 1 from public.parcels p where p.way_id=p_way_id and (
      p.wayplan_id is not null or p.financial_settled_at is not null or p.financial_settlement_batch_id is not null
      or (p.financial_locked_at is not null and coalesce(p.financial_lock_reason,'') not like 'WAYBILL_CREATED:%')
    )
  ) or exists (
    select 1 from public.be_waybill_ledger w where w.delivery_way_id=p_way_id and (
      nullif(btrim(w.wayplan_id),'') is not null or w.loaded_to_vehicle_at is not null
      or w.handed_over_to_rider_at is not null or w.delivered_at is not null
      or w.cod_settled_at is not null or coalesce(w.cod_collected,0)<>0
    )
  ) or exists (
    select 1 from public.be_data_entry_parcel_details d where d.delivery_way_id=p_way_id and (
      d.dispatch_scanned_at is not null or d.closed_at is not null
      or upper(coalesce(d.finance_status,'')) in ('PAID','SETTLED','CONFIRMED','APPROVED','CLOSED')
    )
  );
$$;
revoke all on function private.be_data_entry_edit_locked(text) from public, anon, authenticated;

do $patch$
declare
  v_def text;
  v_marker text;
begin
  v_def := pg_get_functiondef('public.be_data_entry_save_before_handoff(jsonb)'::regprocedure);
  v_marker := split_part(split_part(v_def,'    IF EXISTS(' || chr(10) || '      SELECT 1 FROM public.be_data_entry_parcel_details d',2),'END IF;',1);
  if strpos(v_marker,'WAYBILL_ALREADY_PUBLISHED')=0 then raise exception 'Registration save guard changed'; end if;
  execute replace(v_def,'    IF EXISTS(' || chr(10) || '      SELECT 1 FROM public.be_data_entry_parcel_details d'||v_marker||'END IF;',$guard$
    -- Route creation takes this same row lock before building the route snapshot.
    PERFORM 1 FROM public.be_data_entry_parcel_details
      WHERE pickup_id=v_pickup AND parcel_sequence=v_sequence FOR UPDATE;
    IF EXISTS (
      SELECT 1 FROM public.be_data_entry_parcel_details d
      WHERE d.pickup_id=v_pickup AND d.parcel_sequence=v_sequence
        AND private.be_data_entry_edit_locked(d.delivery_way_id)
    ) THEN
      RETURN jsonb_build_object('ok',false,'persisted',false,'errors',jsonb_build_array(
        jsonb_build_object('code','REGISTRATION_EDIT_LOCKED',
          'message','This parcel is on a Wayplan or has dispatch or settlement activity.')));
    END IF;
    IF nullif(v_payload->>'expected_registration_updated_at','') IS NULL AND EXISTS (
      SELECT 1 FROM public.be_data_entry_parcel_details d
      WHERE d.pickup_id=v_pickup AND d.parcel_sequence=v_sequence
        AND (coalesce(d.is_printed,false) OR d.printed_at IS NOT NULL
          OR upper(coalesce(d.print_status,'')) IN ('PRINTED','PUBLISHED','CREATED')
          OR EXISTS(SELECT 1 FROM public.be_waybill_ledger w WHERE w.delivery_way_id=d.delivery_way_id)
          OR EXISTS(SELECT 1 FROM public.parcels p WHERE p.way_id=d.delivery_way_id AND p.financial_locked_at IS NOT NULL))
    ) THEN
      RETURN jsonb_build_object('ok',false,'persisted',false,'errors',jsonb_build_array(
        jsonb_build_object('code','REGISTRATION_VERSION_REQUIRED','message','Reopen the registration before saving changes.')));
    END IF;
$guard$);

  v_def := pg_get_functiondef('public.be_data_entry_financial_v2_save_v13_2_unbounded(jsonb)'::regprocedure);
  v_marker := 'if v_parcel_found and v_parcel.financial_locked_at is not null then';
  if strpos(v_def,v_marker)=0 then raise exception 'Registration financial lock changed'; end if;
  execute replace(v_def,v_marker,$guard$
  if v_parcel_found and v_parcel.financial_locked_at is not null
     and not (
       coalesce(v_parcel.financial_lock_reason,'') like 'WAYBILL_CREATED:%'
       and nullif(p_payload->>'expected_registration_updated_at','') is not null
       and not private.be_data_entry_edit_locked(v_way_id)
     ) then$guard$);

  v_def := pg_get_functiondef('public.be_data_entry_registration_state_v1(text)'::regprocedure);
  v_marker := '''published'',coalesce(d.is_printed,false)';
  if strpos(v_def,v_marker)=0 then raise exception 'Registration state contract changed'; end if;
  execute replace(v_def,v_marker,'''edit_locked'',private.be_data_entry_edit_locked(d.delivery_way_id), '||v_marker);

  -- The ordinary single-route and emergency entry points can also run on their own.
  v_def := pg_get_functiondef('public.be_generate_wayplan(jsonb)'::regprocedure);
  v_marker := '  v_selected_count := jsonb_array_length(v_selected);';
  if strpos(v_def,v_marker)=0 then raise exception 'Wayplan generator changed'; end if;
  execute replace(v_def,v_marker,v_marker||$guard$
  perform 1 from public.be_data_entry_parcel_details d
  where d.delivery_way_id in (select jsonb_array_elements_text(v_selected))
     or d.delivery_way_id in (select w.delivery_way_id from public.be_waybill_ledger w
                              where w.waybill_no in (select jsonb_array_elements_text(v_selected)))
  order by d.delivery_way_id for update;
$guard$);

  v_def := pg_get_functiondef('public.be_generate_wayplan_emergency_crew_v1(jsonb)'::regprocedure);
  v_marker := '  v_selected_count:=jsonb_array_length(v_selected);';
  if strpos(v_def,v_marker)=0 then raise exception 'Emergency Wayplan generator changed'; end if;
  execute replace(v_def,v_marker,v_marker||$guard$
  perform 1 from public.be_data_entry_parcel_details d
  where d.delivery_way_id in (select jsonb_array_elements_text(v_selected))
     or d.delivery_way_id in (select w.delivery_way_id from public.be_waybill_ledger w
                              where w.waybill_no in (select jsonb_array_elements_text(v_selected)))
  order by d.delivery_way_id for update;
$guard$);

  v_def := pg_get_functiondef('public.be_data_entry_financial_v2_save(jsonb)'::regprocedure);
  v_marker := E'  return v_result;\nend;';
  if strpos(v_def,v_marker)=0 then raise exception 'Registration projection contract changed'; end if;
  v_def := replace(v_def,'  v_updated_at timestamptz;',$vars$
  v_updated_at timestamptz;
  v_prior_address text;
  v_prior_township text;
  v_prior_way_id text;
$vars$);
  v_def := replace(v_def,'    v_result := public.be_data_entry_save_before_handoff(p_payload);',$prior$
    if nullif(p_payload->>'expected_registration_updated_at','') is not null then
      select d.recipient_address,d.township,d.delivery_way_id into v_prior_address,v_prior_township,v_prior_way_id
      from public.be_data_entry_parcel_details d
      where d.pickup_id=upper(btrim(p_payload->>'pickup_id'))
        and d.parcel_sequence=(p_payload->>'parcel_sequence')::integer;
    end if;
    v_result := public.be_data_entry_save_before_handoff(p_payload);
$prior$);
  if strpos(v_def,'into v_prior_address,v_prior_township')=0 then raise exception 'Registration address contract changed'; end if;
  execute replace(v_def,v_marker,$sync$
  if not coalesce((v_result->>'idempotent_replay')::boolean,false)
     and nullif(p_payload->>'expected_registration_updated_at','') is not null then
    if (v_result->>'canonical_way_id') is distinct from v_prior_way_id then
      raise exception 'A correction must preserve the existing Way ID.' using errcode='23514';
    end if;
    update public.be_delivery_location_registry l
      set review_status='MANUAL_REVIEW', updated_at=now()
    from public.be_data_entry_parcel_details d
    where d.pickup_id=upper(btrim(p_payload->>'pickup_id'))
      and d.parcel_sequence=(p_payload->>'parcel_sequence')::integer
      and d.delivery_way_id=l.delivery_way_id and l.review_status='ACCEPTED'
      and (v_prior_address,v_prior_township) is distinct from (d.recipient_address,d.township)
      and (l.address_original,l.township) is distinct from (d.recipient_address,d.township);
    update public.be_waybill_ledger w
      set recipient_name=d.recipient_name, customer_name=d.recipient_name,
          recipient_phone=d.contact_no_1, contact_no_1=d.contact_no_1,
          recipient_address=d.recipient_address, delivery_address=d.recipient_address,
          township=d.township, item_price=d.item_price, delivery_fee=d.delivery_fee,
          cod_amount=d.cod_amount, weight_kg=d.weight_kg, parcel_weight_kg=d.weight_kg, total_weight_kg=d.weight_kg,
          updated_at=now()
    from public.be_data_entry_parcel_details d
    where d.pickup_id=upper(btrim(p_payload->>'pickup_id'))
      and d.parcel_sequence=(p_payload->>'parcel_sequence')::integer
      and w.delivery_way_id=d.delivery_way_id;
    update public.be_v32_parcels p
      set recipient_name=d.recipient_name, recipient_phone=d.contact_no_1, recipient_phone_2=d.contact_no_2,
          recipient_address=d.recipient_address, township=d.township, customer_tier=d.customer_tier,
          item_price=coalesce(d.item_price,0), delivery_fee=coalesce(d.delivery_fee,0),
          cod_amount=coalesce(d.cod_amount,0), actual_collect=coalesce(d.actual_collect,d.cod_amount,0),
          weight_kg=coalesce(d.weight_kg,0), surcharge=coalesce(d.surcharge,0),
          route_zone=nullif(btrim(d.township_key),''), updated_by=auth.jwt()->>'email', updated_at=now()
    from public.be_data_entry_parcel_details d
    where d.pickup_id=upper(btrim(p_payload->>'pickup_id'))
      and d.parcel_sequence=(p_payload->>'parcel_sequence')::integer
      and p.waybill_no=d.delivery_way_id;
  end if;
  return v_result;
end;
$sync$);
end;
$patch$;
