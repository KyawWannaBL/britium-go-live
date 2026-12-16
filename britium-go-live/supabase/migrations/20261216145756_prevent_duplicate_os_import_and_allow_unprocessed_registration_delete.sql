-- Guard accidental re-import of a registered spreadsheet row and permit
-- deletion of a strictly unprocessed PENDING_PRINT registration.
-- Preserve signatures, privileges, existing downstream safeguards, and data.
DO $migration$
DECLARE
  v_save text := pg_get_functiondef('public.be_data_entry_save_before_handoff(jsonb)'::regprocedure);
  v_delete text := pg_get_functiondef('public.be_data_entry_registration_delete_v1(jsonb)'::regprocedure);
  v_anchor text := $anchor$    PERFORM pg_advisory_xact_lock(hashtextextended('WAYBILL:'||v_pickup,0));$anchor$;
  v_delete_anchor text := $anchor$upper(v_d.warehouse_status) = 'WAREHOUSE_READY'$anchor$;
BEGIN
  IF position('DUPLICATE_SOURCE_ROW' in v_save)>0
     OR position(v_anchor in v_save)=0
     OR position('  v_moved_location integer := 0;' in v_save)=0
     OR position(v_delete_anchor in v_delete)=0
  THEN RAISE EXCEPTION 'Registration function definitions changed; review this migration before applying'; END IF;
  v_save := replace(v_save, '  v_moved_location integer := 0;', E'  v_moved_location integer := 0;\n  v_duplicate_way text;');
  v_save := replace(v_save, v_anchor, v_anchor || $guard$
    -- A repeated spreadsheet row is not a new physical parcel. Check under
    -- the same per-pickup lock used by Way ID allocation; ordinary edits
    -- and distinct spreadsheet rows remain allowed.
    IF nullif(btrim(coalesce(v_payload->>'os_source_file_name',v_payload->>'source_file_name')),'') IS NOT NULL
       AND coalesce(v_payload->>'source_row_number','') ~ '^[1-9][0-9]*$'
       AND nullif(btrim(v_payload->>'recipient_name'),'') IS NOT NULL
       AND regexp_replace(coalesce(v_payload->>'recipient_phone',''),'[^0-9]','','g') <> ''
       AND NOT EXISTS (
         SELECT 1 FROM public.be_data_entry_parcel_details d
         WHERE d.pickup_id=v_pickup AND d.parcel_sequence=v_sequence
       )
    THEN
      SELECT d.delivery_way_id INTO v_duplicate_way
      FROM public.be_data_entry_parcel_details d
      WHERE d.pickup_id=v_pickup AND d.parcel_sequence<>v_sequence
        AND lower(btrim(d.source_file_name))=lower(btrim(coalesce(v_payload->>'os_source_file_name',v_payload->>'source_file_name')))
        AND d.source_row_number::text=v_payload->>'source_row_number'
        AND lower(regexp_replace(btrim(d.recipient_name),'[[:space:]]+',' ','g'))=
            lower(regexp_replace(btrim(v_payload->>'recipient_name'),'[[:space:]]+',' ','g'))
        AND regexp_replace(coalesce(d.contact_no_1,''),'[^0-9]','','g')=
            regexp_replace(coalesce(v_payload->>'recipient_phone',''),'[^0-9]','','g')
      ORDER BY d.parcel_sequence LIMIT 1;
      IF v_duplicate_way IS NOT NULL THEN
        RETURN jsonb_build_object('ok',false,'persisted',false,'errors',jsonb_build_array(
          jsonb_build_object('code','DUPLICATE_SOURCE_ROW','message',
            'This spreadsheet row is already registered as '||v_duplicate_way||'. Open the existing registration instead of creating another Way ID.',
            'existing_way_id',v_duplicate_way)));
      END IF;
    END IF;
$guard$);
  v_delete := replace(v_delete,v_delete_anchor,$new$upper(v_d.warehouse_status) IN ('WAREHOUSE_READY','PENDING_PRINT')$new$);
  EXECUTE v_save;
  EXECUTE v_delete;
END
$migration$;
