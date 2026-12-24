-- Draft companion to staging.sql and capture-integration.sql.
-- Only for schema-parity isolated UAT until UI and release tests are complete.
-- Never rename an existing canonical location or photo-capture reference.

create function private.be_wayid_grouping_attach_location_v1(
 p_pickup text,p_sequence integer,p_way text,p_payload jsonb
) returns boolean language plpgsql security invoker set search_path='' as $$
declare v_temp text:='TQR-'||upper(btrim(p_pickup))||'-'||p_sequence::text; v_added integer;
begin
 if not exists(select 1 from private.be_wayid_grouping_queue_v1 q
  where q.pickup_id=p_pickup and q.parcel_sequence=p_sequence
    and q.status='COMMITTING' and q.reserved_way_id=p_way) then
   raise exception 'No confirmed grouping reservation for provisional location';
 end if;
 -- Copy only a reviewed, address-matching location for this exact parcel.
 -- Preserve the original TQR row as evidence; never overwrite a canonical row.
 insert into public.be_delivery_location_registry(
 delivery_way_id,address_original,address_english,township,latitude,longitude,
 provider_label,match_level,confidence,coordinate_source,review_status,updated_by,
 created_at,updated_at,postal_code,postal_match_level)
 select p_way,l.address_original,l.address_english,l.township,l.latitude,l.longitude,
 l.provider_label,l.match_level,l.confidence,l.coordinate_source,l.review_status,l.updated_by,
 now(),now(),l.postal_code,l.postal_match_level
 from public.be_delivery_location_registry l
 where l.delivery_way_id=v_temp and l.review_status='ACCEPTED'
 and l.latitude between 9 and 29 and l.longitude between 92 and 102
 and lower(regexp_replace(btrim(l.address_original),'[[:space:][:punct:]]+','','g'))
  =lower(regexp_replace(btrim(coalesce(p_payload->>'delivery_address','')),'[[:space:][:punct:]]+','','g'))
 and public.be_data_entry_destination_key_v17(l.township)
  =public.be_data_entry_destination_key_v17(p_payload->>'township')
 on conflict(delivery_way_id) do nothing;
 get diagnostics v_added=row_count;
 return v_added=1;
end $$;
revoke all on function private.be_wayid_grouping_attach_location_v1(text,integer,text,jsonb) from public,anon,authenticated;

do $patch$
declare original text;
 needle text:=' v_result:=public.be_data_entry_financial_v2_save(';
 replacement text:=' perform private.be_wayid_grouping_attach_location_v1(q.pickup_id,q.parcel_sequence,q.reserved_way_id,q.payload);'||chr(10)||needle;
begin
 select pg_get_functiondef('public.be_wayid_grouping_commit_v1(uuid)'::regprocedure) into original;
 if (length(original)-length(replace(original,needle,'')))/length(needle)<>1 then
  raise exception 'Grouping commit RPC drifted; inspect before patch';
 end if;
 execute replace(original,needle,replacement);
end $patch$;

create function private.be_wayid_grouping_capture_display_reference_v1(p_pickup text,p_sequence integer,p_capture_reference text)
returns text language sql stable security invoker set search_path='' as $$
 select coalesce((select q.reserved_way_id from private.be_wayid_grouping_queue_v1 q
  where q.pickup_id=p_pickup and q.parcel_sequence=p_sequence and q.status='FINALIZED'),p_capture_reference);
$$;
revoke all on function private.be_wayid_grouping_capture_display_reference_v1(text,integer,text) from public,anon,authenticated;

-- Photo evidence rows remain untouched: the presentation response gives the final
-- canonical ID after the registration is confirmed, plus the original reference.
do $patch$
declare original text;
 needle text:='working_serial,capture_id,parcel_sequence,delivery_way_id,original_merchant,file_name,state,weight_kg,proof_url,photo_sha256,';
 replacement text:='working_serial,capture_id,parcel_sequence,private.be_wayid_grouping_capture_display_reference_v1(pickup_id,parcel_sequence,delivery_way_id) as delivery_way_id,delivery_way_id as capture_reference,original_merchant,file_name,state,weight_kg,proof_url,photo_sha256,';
begin
 select pg_get_functiondef('public.be_pickup_photo_queue_v1(text,text,jsonb)'::regprocedure) into original;
 if (length(original)-length(replace(original,needle,'')))/length(needle)<>1 then raise exception 'Photo list RPC drifted';end if;
 execute replace(original,needle,replacement);
end $patch$;

-- Read-only state for prospective UI routing, shared display, and safe retry.
-- No staged recipient payload is exposed by this endpoint.
create function public.be_wayid_grouping_pickup_state_v1(p_pickup_id text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare p_id text:=upper(btrim(p_pickup_id)); v_date date; managed boolean; rows jsonb;
begin
 perform private.be_wayid_grouping_access_v1(p_id,'update');
 select pickup_date into v_date from public.be_portal_pickup_requests where pickup_id=p_id;
 if not found then raise exception 'Pickup not found';end if;
 managed:=private.be_wayid_grouping_managed_v1(p_id);
 select coalesce(jsonb_agg(jsonb_build_object('id',q.id,'parcel_sequence',q.parcel_sequence,
  'revision',q.revision,'status',q.status,'merchant_code',q.merchant_code,
  'way_id',case when q.status='FINALIZED' then q.reserved_way_id end,
  'owned',q.staged_by=auth.uid()) order by q.parcel_sequence),'[]'::jsonb) into rows
 from private.be_wayid_grouping_queue_v1 q where q.pickup_id=p_id;
 return jsonb_build_object('ok',true,'managed',managed,'pickup_date',v_date,'rows',rows);
end $$;
revoke all on function public.be_wayid_grouping_pickup_state_v1(text) from public,anon,authenticated;
grant execute on function public.be_wayid_grouping_pickup_state_v1(text) to authenticated;
