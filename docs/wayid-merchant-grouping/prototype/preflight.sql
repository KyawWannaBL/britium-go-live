-- Read-only preflight. Run against production and the designated UAT database;
-- no personal data, identifiers, or financial rows are queried.
with required(kind,signature,reference) as (values
 ('function','private.be_allocate_merchant_delivery_way_id(text,integer,text)','Daily allocator and locking'),
 ('function','private.be_existing_delivery_way_id(text,integer)','Immutable canonical lookup'),
 ('function','private.be_pickup_proof_reference(text,integer)','Provisional proof reference'),
 ('function','public.be_pickup_photo_queue_v1(text,text,jsonb)','Photo reservation path'),
 ('function','public.be_data_entry_financial_v2_save(jsonb)','Financial validation and save'),
 ('function','public.be_data_entry_financial_v2_save_legacy_v33(jsonb)','Canonical registration'),
 ('function','public.be_data_entry_manager_assert_pickup_v1(text,text)','Pickup write authorization'),
 ('function','public.be_data_entry_require_access_v57(text,boolean)','Data entry authorization'),
 ('function','public.be_warehouse_receive_scan_v36(text,text,text,text,text,text,numeric,text,text,text)','Warehouse scanner'),
 ('relation','private.be_pickup_photo_queue_v1','Capture records'),
 ('relation','private.be_removed_data_entry_registrations','Retired identifier history'),
 ('relation','public.be_delivery_way_id_registry','Canonical ID registry'),
 ('relation','public.be_data_entry_parcel_details','Registration records'),
 ('relation','public.be_delivery_location_registry','Location links'),
 ('relation','public.be_warehouse_receipts_v36','Receipt protection'),
 ('relation','public.be_finance_calculation_projection_v4','Finance projection')
)
select kind,signature,reference,
 case when kind='function' then to_regprocedure(signature) is not null
 else to_regclass(signature) is not null end as present
from required order by kind,signature;
