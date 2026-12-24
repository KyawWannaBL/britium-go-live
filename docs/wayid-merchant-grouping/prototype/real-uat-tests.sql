-- Executed acceptance fixtures for the isolated schema-parity rebuild only.
-- Never run against production; the guard checks isolated rebuild migration markers and an empty database.
-- Run each BEGIN / ROLLBACK block separately. All identities, prices, photo metadata and locations are synthetic.
-- The storage metadata fixture does NOT upload or validate a physical image.

-- YES, NO, cross-staff and territory scope; provisional reference
BEGIN;
-- ISOLATED UAT BRANCH ONLY: rhpiqddupkyiyiapphai, non-default, with_data=false.
-- Production ref is dltavabvjwocknkyvwgz and is not the target.
-- Read-only checks verified UAT rebuild markers exist only on this branch, zero auth users, zero pickups and zero canonical Way IDs.
do $uat_only$
begin
 if not exists(select 1 from supabase_migrations.schema_migrations where name='uat_schema_only_application_tables')
 or not exists(select 1 from supabase_migrations.schema_migrations where name='uat_schema_only_defaults')
 or exists(select 1 from auth.users)
 or exists(select 1 from public.be_portal_pickup_requests)
 or exists(select 1 from public.be_delivery_way_id_registry)
 then raise exception 'NOT AN EMPTY ISOLATED UAT REBUILD. ABORT ALL DDL.'; end if;
end $uat_only$;
set local search_path=pg_catalog;

-- Synthetic Way ID acceptance setup. Execute only in verified isolated UAT transaction.
-- No production identifiers, users, or customer data are imported.
insert into auth.users(id,aud,role,email,created_at,updated_at,raw_app_meta_data,raw_user_meta_data)
values ('11111111-1111-4111-8111-111111111111','authenticated','authenticated','wayid-uat-one@example.invalid',now(),now(),'{"role":"data_entry"}','{"full_name":"Synthetic Encoder One"}'),
('22222222-2222-4222-8222-222222222222','authenticated','authenticated','wayid-uat-two@example.invalid',now(),now(),'{"role":"data_entry"}','{"full_name":"Synthetic Encoder Two"}'),
('33333333-3333-4333-8333-333333333333','authenticated','authenticated','wayid-uat-other@example.invalid',now(),now(),'{"role":"data_entry"}','{"full_name":"Synthetic Outside Territory"}');
insert into public.be_user_account_registry(user_id,auth_user_id,full_name,email,role,role_code,app_role,user_role,branch_code,status,created_at,updated_at)
values ('11111111-1111-4111-8111-111111111111','11111111-1111-4111-8111-111111111111','Synthetic Encoder One','wayid-uat-one@example.invalid','data_entry','data_entry','data_entry','data_entry','YGN','active',now(),now()),
('22222222-2222-4222-8222-222222222222','22222222-2222-4222-8222-222222222222','Synthetic Encoder Two','wayid-uat-two@example.invalid','data_entry','data_entry','data_entry','data_entry','YGN','active',now(),now()),
('33333333-3333-4333-8333-333333333333','33333333-3333-4333-8333-333333333333','Synthetic Outside Territory','wayid-uat-other@example.invalid','data_entry','data_entry','data_entry','data_entry','MDY','active',now(),now());
insert into public.be_role_authority_matrix(role_id,role_name,authority_level,user_type,default_landing_path,can_access_portal,can_access_mobile,rights,is_active,created_at,updated_at)
values ('data_entry','Synthetic Data Entry',20,'PORTAL','/',true,false,'{"modules":{"data_entry":{"view":true,"create":true,"update":true,"upload":true,"export":true},"waybill":{"view":true,"create":true}}}',true,now(),now());
insert into public.be_employee_territory_assignments(user_id,scope_type,branch_code,can_read,can_create,can_update,can_delete,active)
values ('11111111-1111-4111-8111-111111111111','BRANCH','YGN',true,true,true,false,true),
 ('22222222-2222-4222-8222-222222222222','BRANCH','YGN',true,true,true,false,true),
 ('33333333-3333-4333-8333-333333333333','BRANCH','MDY',true,true,true,false,true);
insert into public.be_data_entry_access_mode_v57(singleton,enforcement_mode) values(true,'MATRIX_SHADOW');
insert into public.be_data_entry_financial_v2_runtime_v58(singleton,mutation_mode,build,change_reason,updated_at) values(true,'ACTIVE','SYNTHETIC_UAT','Synthetic isolated regression only',now());
insert into public.be_merchant_master(merchant_code,merchant_name) values('MMA','Synthetic Merchant MMA'),('KSC','Synthetic Merchant KSC');
insert into public.be_merchant_financial_profiles_v2(merchant_id,customer_tier,is_active,effective_from,updated_at,merchant_name,counterparty_type)
values ('MMA','STANDARD',true,'2026-01-01',now(),'Synthetic Merchant MMA','MERCHANT'),('KSC','STANDARD',true,'2026-01-01',now(),'Synthetic Merchant KSC','MERCHANT');
insert into public.be_customer_tier_master_v13(customer_tier,tier_name,included_kg,commitment_min_ways,commitment_refund_per_way,active)
values ('STANDARD','Synthetic Standard',1,0,0,true);
insert into public.be_data_entry_service_providers(provider_code,display_name,provider_type,is_active,updated_at)
values('BRITIUM','Synthetic Britium','DIRECT',true,now());
insert into public.be_data_entry_tariff_catalog(destination_key,destination_name,standard_rate_mmk,provider_code,is_active,source_file,updated_at)
values (public.be_data_entry_destination_key_v17('Insein'),'Insein',4000,'BRITIUM',true,'SYNTHETIC_UAT',now());
insert into public.be_parcel_tariffs_v2(township,customer_tier,tariff_zone,tariff_zone_code,base_tariff,included_kg,extra_per_kg,status,effective_from)
values ('Insein','STANDARD','Yangon','YGN',4000,1,500,'ACTIVE','2026-01-01');
insert into public.be_delivery_tariff_master_v13(township,zone,zone_code,customer_tier,base_fee,included_kg,extra_per_kg,status)
values ('Insein','Yangon','YGN','STANDARD',4000,1,500,'active');
update private.be_wayid_grouping_config_v1 set enabled=true,cutover_at=now()-interval '1 day' where singleton;
insert into public.be_portal_pickup_requests(pickup_id,merchant_code,merchant_id,merchant_name,branch_code,pickup_township,delivery_township,pickup_city,pickup_date,expected_parcels,expected_parcel_count,parcel_count,verified_parcels,status,pickup_status,data_entry_status,created_at,updated_at)
values('P1225-MMA-009','MMA','MMA','Synthetic Merchant MMA','YGN','Insein','Insein','Yangon','2026-12-25',9,9,9,9,'PICKUP_VERIFIED','PICKUP_VERIFIED','PENDING_REVIEW','2026-12-25 01:00:00+06:30',now()),
('P1225-KSC-008','KSC','KSC','Synthetic Merchant KSC','YGN','Insein','Insein','Yangon','2026-12-25',8,8,8,8,'PICKUP_VERIFIED','PICKUP_VERIFIED','PENDING_REVIEW','2026-12-25 01:01:00+06:30',now()),
('P1225-MMA-017','MMA','MMA','Synthetic Merchant MMA','YGN','Insein','Insein','Yangon','2026-12-25',17,17,17,17,'PICKUP_VERIFIED','PICKUP_VERIFIED','PENDING_REVIEW','2026-12-25 01:02:00+06:30',now());

do $proof_test$ begin
 if private.be_wayid_grouping_capture_reference_v1('P1225-MMA-009',1,'MMA') is distinct from 'TQR-P1225-MMA-009-1' then raise exception 'Managed pickup did not get provisional TQR reference';end if;
 if exists(select 1 from public.be_delivery_way_id_registry) then raise exception 'Capture allocated official Way ID before grouping';end if;
end $proof_test$;do $stage_all$
declare p record; seq int; payload jsonb; result jsonb; prev jsonb; day date:='2026-12-25'; counter int:=0; first_uid text:='11111111-1111-4111-8111-111111111111'; second_uid text:='22222222-2222-4222-8222-222222222222'; outsider text:='33333333-3333-4333-8333-333333333333'; expected_way text;
begin
 for p in select pickup_id,merchant_code,expected_parcels from public.be_portal_pickup_requests order by case when expected_parcels=9 then 1 when expected_parcels=8 then 2 else 3 end loop
   perform set_config('request.jwt.claim.sub',case when p.expected_parcels=17 then second_uid else first_uid end,true);
   perform set_config('request.jwt.claim.role','authenticated',true);
   perform set_config('request.jwt.claims',jsonb_build_object('sub',auth.uid(),'role','authenticated')::text,true);
   if not coalesce((public.be_data_entry_actor_access_v57('create',false)->>'allowed')::boolean,false) then raise exception 'Synthetic encoder create not allowed';end if;
   for seq in 1..p.expected_parcels loop
     counter:=counter+1;
     payload:=jsonb_build_object('pickup_id',p.pickup_id,'parcel_sequence',seq,'merchant_id',p.merchant_code,'recipient_name','Synthetic Recipient '||counter,'recipient_phone','09999999999','delivery_address','Synthetic UAT Address '||counter,'township','Insein','customer_tier','STANDARD','amount_entry_type','ITEM_PRICE_PLUS_DECLARED_DELIVERY','item_price',10000+counter,'delivery_charges',4000,'weight_kg',1,'service_type','STANDARD','service_provider_code','BRITIUM','os_softcopy_import',true,'photo_bypass',true,'photo_evidence_mode','OS_SOFTCOPY','photo_bypass_reason','Synthetic UAT OS trace for acceptance only','source_file_name','synthetic_wayid_uat.xlsx','os_source_file_name','synthetic_wayid_uat.xlsx','source_row_number',counter,'source_row_count',34,'dry_run',false);
     result:=public.be_wayid_grouping_stage_v1(payload,null);
     if not coalesce((result->>'ok')::boolean,false) or result->>'status'<>'STAGED' then raise exception 'Stage result invalid';end if;
   end loop;
 end loop;
 if counter<>34 or (select count(*) from private.be_wayid_grouping_queue_v1 where status='STAGED')<>34 then raise exception 'Expected exactly 34 staged Ways';end if;
 if (select count(distinct staged_by) from private.be_wayid_grouping_queue_v1)<>2 then raise exception 'Expected two encoder identities';end if;
 if exists(select 1 from public.be_delivery_way_id_registry) or exists(select 1 from public.be_data_entry_parcel_details) or exists(select 1 from public.be_finance_calculation_projection_v4) then raise exception 'Staging created an official ID or financial record';end if;
 perform set_config('request.jwt.claim.sub',outsider,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',outsider,'role','authenticated')::text,true);
 prev:=public.be_wayid_grouping_preview_v1(day);
 if (prev->>'eligible_count')::int<>0 then raise exception 'Unauthorized territory could view staged Ways';end if;
 perform set_config('request.jwt.claim.sub',first_uid,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',first_uid,'role','authenticated')::text,true);
 prev:=public.be_wayid_grouping_preview_v1(day);
 if (prev->>'eligible_count')::int<>34 then raise exception 'Cross-staff preview did not include 34 ways';end if;
 result:=public.be_wayid_grouping_reserve_v1(day,true,prev->>'token');
 if (result->>'count')::int<>34 or (select count(*) from public.be_delivery_way_id_registry)<>34 then raise exception 'Expected 34 unique canonical IDs';end if;
 if exists(select 1 from public.be_data_entry_parcel_details) or exists(select 1 from public.be_finance_calculation_projection_v4) then raise exception 'Reservation modified financial or registration records';end if;
 for p in select q.*,row_number() over(order by case when true then case when merchant_code='MMA' then 1 else 2 end else 0 end,stage_order) as expected_serial from private.be_wayid_grouping_queue_v1 q loop
    expected_way:='D1225-'||p.merchant_code||'-'||lpad(p.expected_serial::text,4,'0');
    if p.reserved_way_id is distinct from expected_way then raise exception 'Way ID ordering differs from expected';end if;
 end loop;
 if private.be_wayid_grouping_capture_reference_v1('P1225-MMA-009',1,'MMA') is distinct from 'D1225-MMA-0001' then raise exception 'Reference changed after reservation';end if;
end $stage_all$;
ROLLBACK;
select (select count(*) from auth.users) auth_users,(select count(*) from public.be_data_entry_parcel_details) details,(select count(*) from public.be_delivery_way_id_registry) ids,(select count(*) from private.be_wayid_grouping_queue_v1) staged,(select count(*) from public.be_warehouse_receipts_v36) receipts;


-- NO registration chronology
BEGIN;
-- ISOLATED UAT BRANCH ONLY: rhpiqddupkyiyiapphai, non-default, with_data=false.
-- Production ref is dltavabvjwocknkyvwgz and is not the target.
-- Read-only checks verified UAT rebuild markers exist only on this branch, zero auth users, zero pickups and zero canonical Way IDs.
do $uat_only$
begin
 if not exists(select 1 from supabase_migrations.schema_migrations where name='uat_schema_only_application_tables')
 or not exists(select 1 from supabase_migrations.schema_migrations where name='uat_schema_only_defaults')
 or exists(select 1 from auth.users)
 or exists(select 1 from public.be_portal_pickup_requests)
 or exists(select 1 from public.be_delivery_way_id_registry)
 then raise exception 'NOT AN EMPTY ISOLATED UAT REBUILD. ABORT ALL DDL.'; end if;
end $uat_only$;
set local search_path=pg_catalog;

-- Synthetic Way ID acceptance setup. Execute only in verified isolated UAT transaction.
-- No production identifiers, users, or customer data are imported.
insert into auth.users(id,aud,role,email,created_at,updated_at,raw_app_meta_data,raw_user_meta_data)
values ('11111111-1111-4111-8111-111111111111','authenticated','authenticated','wayid-uat-one@example.invalid',now(),now(),'{"role":"data_entry"}','{"full_name":"Synthetic Encoder One"}'),
('22222222-2222-4222-8222-222222222222','authenticated','authenticated','wayid-uat-two@example.invalid',now(),now(),'{"role":"data_entry"}','{"full_name":"Synthetic Encoder Two"}'),
('33333333-3333-4333-8333-333333333333','authenticated','authenticated','wayid-uat-other@example.invalid',now(),now(),'{"role":"data_entry"}','{"full_name":"Synthetic Outside Territory"}');
insert into public.be_user_account_registry(user_id,auth_user_id,full_name,email,role,role_code,app_role,user_role,branch_code,status,created_at,updated_at)
values ('11111111-1111-4111-8111-111111111111','11111111-1111-4111-8111-111111111111','Synthetic Encoder One','wayid-uat-one@example.invalid','data_entry','data_entry','data_entry','data_entry','YGN','active',now(),now()),
('22222222-2222-4222-8222-222222222222','22222222-2222-4222-8222-222222222222','Synthetic Encoder Two','wayid-uat-two@example.invalid','data_entry','data_entry','data_entry','data_entry','YGN','active',now(),now()),
('33333333-3333-4333-8333-333333333333','33333333-3333-4333-8333-333333333333','Synthetic Outside Territory','wayid-uat-other@example.invalid','data_entry','data_entry','data_entry','data_entry','MDY','active',now(),now());
insert into public.be_role_authority_matrix(role_id,role_name,authority_level,user_type,default_landing_path,can_access_portal,can_access_mobile,rights,is_active,created_at,updated_at)
values ('data_entry','Synthetic Data Entry',20,'PORTAL','/',true,false,'{"modules":{"data_entry":{"view":true,"create":true,"update":true,"upload":true,"export":true},"waybill":{"view":true,"create":true}}}',true,now(),now());
insert into public.be_employee_territory_assignments(user_id,scope_type,branch_code,can_read,can_create,can_update,can_delete,active)
values ('11111111-1111-4111-8111-111111111111','BRANCH','YGN',true,true,true,false,true),
 ('22222222-2222-4222-8222-222222222222','BRANCH','YGN',true,true,true,false,true),
 ('33333333-3333-4333-8333-333333333333','BRANCH','MDY',true,true,true,false,true);
insert into public.be_data_entry_access_mode_v57(singleton,enforcement_mode) values(true,'MATRIX_SHADOW');
insert into public.be_data_entry_financial_v2_runtime_v58(singleton,mutation_mode,build,change_reason,updated_at) values(true,'ACTIVE','SYNTHETIC_UAT','Synthetic isolated regression only',now());
insert into public.be_merchant_master(merchant_code,merchant_name) values('MMA','Synthetic Merchant MMA'),('KSC','Synthetic Merchant KSC');
insert into public.be_merchant_financial_profiles_v2(merchant_id,customer_tier,is_active,effective_from,updated_at,merchant_name,counterparty_type)
values ('MMA','STANDARD',true,'2026-01-01',now(),'Synthetic Merchant MMA','MERCHANT'),('KSC','STANDARD',true,'2026-01-01',now(),'Synthetic Merchant KSC','MERCHANT');
insert into public.be_customer_tier_master_v13(customer_tier,tier_name,included_kg,commitment_min_ways,commitment_refund_per_way,active)
values ('STANDARD','Synthetic Standard',1,0,0,true);
insert into public.be_data_entry_service_providers(provider_code,display_name,provider_type,is_active,updated_at)
values('BRITIUM','Synthetic Britium','DIRECT',true,now());
insert into public.be_data_entry_tariff_catalog(destination_key,destination_name,standard_rate_mmk,provider_code,is_active,source_file,updated_at)
values (public.be_data_entry_destination_key_v17('Insein'),'Insein',4000,'BRITIUM',true,'SYNTHETIC_UAT',now());
insert into public.be_parcel_tariffs_v2(township,customer_tier,tariff_zone,tariff_zone_code,base_tariff,included_kg,extra_per_kg,status,effective_from)
values ('Insein','STANDARD','Yangon','YGN',4000,1,500,'ACTIVE','2026-01-01');
insert into public.be_delivery_tariff_master_v13(township,zone,zone_code,customer_tier,base_fee,included_kg,extra_per_kg,status)
values ('Insein','Yangon','YGN','STANDARD',4000,1,500,'active');
update private.be_wayid_grouping_config_v1 set enabled=true,cutover_at=now()-interval '1 day' where singleton;
insert into public.be_portal_pickup_requests(pickup_id,merchant_code,merchant_id,merchant_name,branch_code,pickup_township,delivery_township,pickup_city,pickup_date,expected_parcels,expected_parcel_count,parcel_count,verified_parcels,status,pickup_status,data_entry_status,created_at,updated_at)
values('P1225-MMA-009','MMA','MMA','Synthetic Merchant MMA','YGN','Insein','Insein','Yangon','2026-12-25',9,9,9,9,'PICKUP_VERIFIED','PICKUP_VERIFIED','PENDING_REVIEW','2026-12-25 01:00:00+06:30',now()),
('P1225-KSC-008','KSC','KSC','Synthetic Merchant KSC','YGN','Insein','Insein','Yangon','2026-12-25',8,8,8,8,'PICKUP_VERIFIED','PICKUP_VERIFIED','PENDING_REVIEW','2026-12-25 01:01:00+06:30',now()),
('P1225-MMA-017','MMA','MMA','Synthetic Merchant MMA','YGN','Insein','Insein','Yangon','2026-12-25',17,17,17,17,'PICKUP_VERIFIED','PICKUP_VERIFIED','PENDING_REVIEW','2026-12-25 01:02:00+06:30',now());

do $stage_all$
declare p record; seq int; payload jsonb; result jsonb; prev jsonb; day date:='2026-12-25'; counter int:=0; first_uid text:='11111111-1111-4111-8111-111111111111'; second_uid text:='22222222-2222-4222-8222-222222222222'; outsider text:='33333333-3333-4333-8333-333333333333'; expected_way text;
begin
 for p in select pickup_id,merchant_code,expected_parcels from public.be_portal_pickup_requests order by case when expected_parcels=9 then 1 when expected_parcels=8 then 2 else 3 end loop
   perform set_config('request.jwt.claim.sub',case when p.expected_parcels=17 then second_uid else first_uid end,true);
   perform set_config('request.jwt.claim.role','authenticated',true);
   perform set_config('request.jwt.claims',jsonb_build_object('sub',auth.uid(),'role','authenticated')::text,true);
   if not coalesce((public.be_data_entry_actor_access_v57('create',false)->>'allowed')::boolean,false) then raise exception 'Synthetic encoder create not allowed';end if;
   for seq in 1..p.expected_parcels loop
     counter:=counter+1;
     payload:=jsonb_build_object('pickup_id',p.pickup_id,'parcel_sequence',seq,'merchant_id',p.merchant_code,'recipient_name','Synthetic Recipient '||counter,'recipient_phone','09999999999','delivery_address','Synthetic UAT Address '||counter,'township','Insein','customer_tier','STANDARD','amount_entry_type','ITEM_PRICE_PLUS_DECLARED_DELIVERY','item_price',10000+counter,'delivery_charges',4000,'weight_kg',1,'service_type','STANDARD','service_provider_code','BRITIUM','os_softcopy_import',true,'photo_bypass',true,'photo_evidence_mode','OS_SOFTCOPY','photo_bypass_reason','Synthetic UAT OS trace for acceptance only','source_file_name','synthetic_wayid_uat.xlsx','os_source_file_name','synthetic_wayid_uat.xlsx','source_row_number',counter,'source_row_count',34,'dry_run',false);
     result:=public.be_wayid_grouping_stage_v1(payload,null);
     if not coalesce((result->>'ok')::boolean,false) or result->>'status'<>'STAGED' then raise exception 'Stage result invalid';end if;
   end loop;
 end loop;
 if counter<>34 or (select count(*) from private.be_wayid_grouping_queue_v1 where status='STAGED')<>34 then raise exception 'Expected exactly 34 staged Ways';end if;
 if (select count(distinct staged_by) from private.be_wayid_grouping_queue_v1)<>2 then raise exception 'Expected two encoder identities';end if;
 if exists(select 1 from public.be_delivery_way_id_registry) or exists(select 1 from public.be_data_entry_parcel_details) or exists(select 1 from public.be_finance_calculation_projection_v4) then raise exception 'Staging created an official ID or financial record';end if;
 perform set_config('request.jwt.claim.sub',outsider,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',outsider,'role','authenticated')::text,true);
 prev:=public.be_wayid_grouping_preview_v1(day);
 if (prev->>'eligible_count')::int<>0 then raise exception 'Unauthorized territory could view staged Ways';end if;
 perform set_config('request.jwt.claim.sub',first_uid,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',first_uid,'role','authenticated')::text,true);
 prev:=public.be_wayid_grouping_preview_v1(day);
 if (prev->>'eligible_count')::int<>34 then raise exception 'Cross-staff preview did not include 34 ways';end if;
 result:=public.be_wayid_grouping_reserve_v1(day,false,prev->>'token');
 if (result->>'count')::int<>34 or (select count(*) from public.be_delivery_way_id_registry)<>34 then raise exception 'Expected 34 unique canonical IDs';end if;
 if exists(select 1 from public.be_data_entry_parcel_details) or exists(select 1 from public.be_finance_calculation_projection_v4) then raise exception 'Reservation modified financial or registration records';end if;
 for p in select q.*,row_number() over(order by case when false then case when merchant_code='MMA' then 1 else 2 end else 0 end,stage_order) as expected_serial from private.be_wayid_grouping_queue_v1 q loop
    expected_way:='D1225-'||p.merchant_code||'-'||lpad(p.expected_serial::text,4,'0');
    if p.reserved_way_id is distinct from expected_way then raise exception 'Way ID ordering differs from expected';end if;
 end loop;
 if private.be_wayid_grouping_capture_reference_v1('P1225-MMA-009',1,'MMA') is distinct from 'D1225-MMA-0001' then raise exception 'Reference changed after reservation';end if;
end $stage_all$;
ROLLBACK;
select (select count(*) from auth.users) auth_users,(select count(*) from public.be_data_entry_parcel_details) details,(select count(*) from public.be_delivery_way_id_registry) ids,(select count(*) from private.be_wayid_grouping_queue_v1) staged,(select count(*) from public.be_warehouse_receipts_v36) receipts;


-- Actual save and idempotent commit
BEGIN;
-- ISOLATED UAT BRANCH ONLY: rhpiqddupkyiyiapphai, non-default, with_data=false.
-- Production ref is dltavabvjwocknkyvwgz and is not the target.
-- Read-only checks verified UAT rebuild markers exist only on this branch, zero auth users, zero pickups and zero canonical Way IDs.
do $uat_only$
begin
 if not exists(select 1 from supabase_migrations.schema_migrations where name='uat_schema_only_application_tables')
 or not exists(select 1 from supabase_migrations.schema_migrations where name='uat_schema_only_defaults')
 or exists(select 1 from auth.users)
 or exists(select 1 from public.be_portal_pickup_requests)
 or exists(select 1 from public.be_delivery_way_id_registry)
 then raise exception 'NOT AN EMPTY ISOLATED UAT REBUILD. ABORT ALL DDL.'; end if;
end $uat_only$;
set local search_path=pg_catalog;

-- Synthetic Way ID acceptance setup. Execute only in verified isolated UAT transaction.
-- No production identifiers, users, or customer data are imported.
insert into auth.users(id,aud,role,email,created_at,updated_at,raw_app_meta_data,raw_user_meta_data)
values ('11111111-1111-4111-8111-111111111111','authenticated','authenticated','wayid-uat-one@example.invalid',now(),now(),'{"role":"data_entry"}','{"full_name":"Synthetic Encoder One"}'),
('22222222-2222-4222-8222-222222222222','authenticated','authenticated','wayid-uat-two@example.invalid',now(),now(),'{"role":"data_entry"}','{"full_name":"Synthetic Encoder Two"}'),
('33333333-3333-4333-8333-333333333333','authenticated','authenticated','wayid-uat-other@example.invalid',now(),now(),'{"role":"data_entry"}','{"full_name":"Synthetic Outside Territory"}');
insert into public.be_user_account_registry(user_id,auth_user_id,full_name,email,role,role_code,app_role,user_role,branch_code,status,created_at,updated_at)
values ('11111111-1111-4111-8111-111111111111','11111111-1111-4111-8111-111111111111','Synthetic Encoder One','wayid-uat-one@example.invalid','data_entry','data_entry','data_entry','data_entry','YGN','active',now(),now()),
('22222222-2222-4222-8222-222222222222','22222222-2222-4222-8222-222222222222','Synthetic Encoder Two','wayid-uat-two@example.invalid','data_entry','data_entry','data_entry','data_entry','YGN','active',now(),now()),
('33333333-3333-4333-8333-333333333333','33333333-3333-4333-8333-333333333333','Synthetic Outside Territory','wayid-uat-other@example.invalid','data_entry','data_entry','data_entry','data_entry','MDY','active',now(),now());
insert into public.be_role_authority_matrix(role_id,role_name,authority_level,user_type,default_landing_path,can_access_portal,can_access_mobile,rights,is_active,created_at,updated_at)
values ('data_entry','Synthetic Data Entry',20,'PORTAL','/',true,false,'{"modules":{"data_entry":{"view":true,"create":true,"update":true,"upload":true,"export":true},"waybill":{"view":true,"create":true}}}',true,now(),now());
insert into public.be_employee_territory_assignments(user_id,scope_type,branch_code,can_read,can_create,can_update,can_delete,active)
values ('11111111-1111-4111-8111-111111111111','BRANCH','YGN',true,true,true,false,true),
 ('22222222-2222-4222-8222-222222222222','BRANCH','YGN',true,true,true,false,true),
 ('33333333-3333-4333-8333-333333333333','BRANCH','MDY',true,true,true,false,true);
insert into public.be_data_entry_access_mode_v57(singleton,enforcement_mode) values(true,'MATRIX_SHADOW');
insert into public.be_data_entry_financial_v2_runtime_v58(singleton,mutation_mode,build,change_reason,updated_at) values(true,'ACTIVE','SYNTHETIC_UAT','Synthetic isolated regression only',now());
insert into public.be_merchant_master(merchant_code,merchant_name) values('MMA','Synthetic Merchant MMA'),('KSC','Synthetic Merchant KSC');
insert into public.be_merchant_financial_profiles_v2(merchant_id,customer_tier,is_active,effective_from,updated_at,merchant_name,counterparty_type)
values ('MMA','STANDARD',true,'2026-01-01',now(),'Synthetic Merchant MMA','MERCHANT'),('KSC','STANDARD',true,'2026-01-01',now(),'Synthetic Merchant KSC','MERCHANT');
insert into public.be_customer_tier_master_v13(customer_tier,tier_name,included_kg,commitment_min_ways,commitment_refund_per_way,active)
values ('STANDARD','Synthetic Standard',1,0,0,true);
insert into public.be_data_entry_service_providers(provider_code,display_name,provider_type,is_active,updated_at)
values('BRITIUM','Synthetic Britium','DIRECT',true,now());
insert into public.be_data_entry_tariff_catalog(destination_key,destination_name,standard_rate_mmk,provider_code,is_active,source_file,updated_at)
values (public.be_data_entry_destination_key_v17('Insein'),'Insein',4000,'BRITIUM',true,'SYNTHETIC_UAT',now());
insert into public.be_parcel_tariffs_v2(township,customer_tier,tariff_zone,tariff_zone_code,base_tariff,included_kg,extra_per_kg,status,effective_from)
values ('Insein','STANDARD','Yangon','YGN',4000,1,500,'ACTIVE','2026-01-01');
insert into public.be_delivery_tariff_master_v13(township,zone,zone_code,customer_tier,base_fee,included_kg,extra_per_kg,status)
values ('Insein','Yangon','YGN','STANDARD',4000,1,500,'active');
update private.be_wayid_grouping_config_v1 set enabled=true,cutover_at=now()-interval '1 day' where singleton;
insert into public.be_portal_pickup_requests(pickup_id,merchant_code,merchant_id,merchant_name,branch_code,pickup_township,delivery_township,pickup_city,pickup_date,expected_parcels,expected_parcel_count,parcel_count,verified_parcels,status,pickup_status,data_entry_status,created_at,updated_at)
values('P1225-MMA-009','MMA','MMA','Synthetic Merchant MMA','YGN','Insein','Insein','Yangon','2026-12-25',9,9,9,9,'PICKUP_VERIFIED','PICKUP_VERIFIED','PENDING_REVIEW','2026-12-25 01:00:00+06:30',now()),
('P1225-KSC-008','KSC','KSC','Synthetic Merchant KSC','YGN','Insein','Insein','Yangon','2026-12-25',8,8,8,8,'PICKUP_VERIFIED','PICKUP_VERIFIED','PENDING_REVIEW','2026-12-25 01:01:00+06:30',now()),
('P1225-MMA-017','MMA','MMA','Synthetic Merchant MMA','YGN','Insein','Insein','Yangon','2026-12-25',17,17,17,17,'PICKUP_VERIFIED','PICKUP_VERIFIED','PENDING_REVIEW','2026-12-25 01:02:00+06:30',now());

do $stage_all$
declare p record; seq int; payload jsonb; result jsonb; prev jsonb; day date:='2026-12-25'; counter int:=0; first_uid text:='11111111-1111-4111-8111-111111111111'; second_uid text:='22222222-2222-4222-8222-222222222222'; outsider text:='33333333-3333-4333-8333-333333333333'; expected_way text;
begin
 for p in select pickup_id,merchant_code,expected_parcels from public.be_portal_pickup_requests order by case when expected_parcels=9 then 1 when expected_parcels=8 then 2 else 3 end loop
   perform set_config('request.jwt.claim.sub',case when p.expected_parcels=17 then second_uid else first_uid end,true);
   perform set_config('request.jwt.claim.role','authenticated',true);
   perform set_config('request.jwt.claims',jsonb_build_object('sub',auth.uid(),'role','authenticated')::text,true);
   if not coalesce((public.be_data_entry_actor_access_v57('create',false)->>'allowed')::boolean,false) then raise exception 'Synthetic encoder create not allowed';end if;
   for seq in 1..p.expected_parcels loop
     counter:=counter+1;
     payload:=jsonb_build_object('pickup_id',p.pickup_id,'parcel_sequence',seq,'merchant_id',p.merchant_code,'recipient_name','Synthetic Recipient '||counter,'recipient_phone','09999999999','delivery_address','Synthetic UAT Address '||counter,'township','Insein','customer_tier','STANDARD','amount_entry_type','ITEM_PRICE_PLUS_DECLARED_DELIVERY','item_price',10000+counter,'delivery_charges',4000,'weight_kg',1,'service_type','STANDARD','service_provider_code','BRITIUM','os_softcopy_import',true,'photo_bypass',true,'photo_evidence_mode','OS_SOFTCOPY','photo_bypass_reason','Synthetic UAT OS trace for acceptance only','source_file_name','synthetic_wayid_uat.xlsx','os_source_file_name','synthetic_wayid_uat.xlsx','source_row_number',counter,'source_row_count',34,'dry_run',false);
     result:=public.be_wayid_grouping_stage_v1(payload,null);
     if not coalesce((result->>'ok')::boolean,false) or result->>'status'<>'STAGED' then raise exception 'Stage result invalid';end if;
   end loop;
 end loop;
 if counter<>34 or (select count(*) from private.be_wayid_grouping_queue_v1 where status='STAGED')<>34 then raise exception 'Expected exactly 34 staged Ways';end if;
 if (select count(distinct staged_by) from private.be_wayid_grouping_queue_v1)<>2 then raise exception 'Expected two encoder identities';end if;
 if exists(select 1 from public.be_delivery_way_id_registry) or exists(select 1 from public.be_data_entry_parcel_details) or exists(select 1 from public.be_finance_calculation_projection_v4) then raise exception 'Staging created an official ID or financial record';end if;
 perform set_config('request.jwt.claim.sub',outsider,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',outsider,'role','authenticated')::text,true);
 prev:=public.be_wayid_grouping_preview_v1(day);
 if (prev->>'eligible_count')::int<>0 then raise exception 'Unauthorized territory could view staged Ways';end if;
 perform set_config('request.jwt.claim.sub',first_uid,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',first_uid,'role','authenticated')::text,true);
 prev:=public.be_wayid_grouping_preview_v1(day);
 if (prev->>'eligible_count')::int<>34 then raise exception 'Cross-staff preview did not include 34 ways';end if;
 result:=public.be_wayid_grouping_reserve_v1(day,true,prev->>'token');
 if (result->>'count')::int<>34 or (select count(*) from public.be_delivery_way_id_registry)<>34 then raise exception 'Expected 34 unique canonical IDs';end if;
 if exists(select 1 from public.be_data_entry_parcel_details) or exists(select 1 from public.be_finance_calculation_projection_v4) then raise exception 'Reservation modified financial or registration records';end if;
 for p in select q.*,row_number() over(order by case when true then case when merchant_code='MMA' then 1 else 2 end else 0 end,stage_order) as expected_serial from private.be_wayid_grouping_queue_v1 q loop
    expected_way:='D1225-'||p.merchant_code||'-'||lpad(p.expected_serial::text,4,'0');
    if p.reserved_way_id is distinct from expected_way then raise exception 'Way ID ordering differs from expected';end if;
 end loop;
 if private.be_wayid_grouping_capture_reference_v1('P1225-MMA-009',1,'MMA') is distinct from 'D1225-MMA-0001' then raise exception 'Reference changed after reservation';end if;
end $stage_all$;do $commit_test$
declare q private.be_wayid_grouping_queue_v1%rowtype; calc jsonb; result jsonb;
begin
 select * into q from private.be_wayid_grouping_queue_v1 where reserved_way_id='D1225-MMA-0001';
 calc:=public.be_data_entry_financial_v2_calculate(q.payload);
 if not coalesce((calc->>'ok')::boolean,false) then raise exception 'Actual calculation rejected synthetic fixture: %',coalesce(calc->'errors','[]'::jsonb);end if;
 result:=public.be_wayid_grouping_commit_v1(q.id);
 if not coalesce((result->>'persisted')::boolean,false) or result->>'way_id' is distinct from q.reserved_way_id then raise exception 'Actual financial save did not return expected ID';end if;
 if not exists(select 1 from public.be_data_entry_parcel_details d where d.delivery_way_id=q.reserved_way_id and d.pickup_id=q.pickup_id and d.parcel_sequence=q.parcel_sequence and d.item_price=10001) then raise exception 'Expected persisted canonical financial registration absent';end if;
 if (select status from private.be_wayid_grouping_queue_v1 where id=q.id)<>'FINALIZED' then raise exception 'Queue not finalized';end if;
 result:=public.be_wayid_grouping_commit_v1(q.id);
 if not coalesce((result->>'idempotent')::boolean,false) then raise exception 'Retry was not idempotent';end if;
 if (select count(*) from public.be_data_entry_parcel_details d where d.delivery_way_id=q.reserved_way_id)<>1 then raise exception 'Duplicate registration after retry';end if;
end $commit_test$;
ROLLBACK;
select (select count(*) from auth.users) auth_users,(select count(*) from public.be_data_entry_parcel_details) details,(select count(*) from public.be_delivery_way_id_registry) ids,(select count(*) from private.be_wayid_grouping_queue_v1) staged,(select count(*) from public.be_warehouse_receipts_v36) receipts;


-- 34 actual finance commits, scans and existing Way protection
BEGIN;
-- ISOLATED UAT BRANCH ONLY: rhpiqddupkyiyiapphai, non-default, with_data=false.
-- Production ref is dltavabvjwocknkyvwgz and is not the target.
-- Read-only checks verified UAT rebuild markers exist only on this branch, zero auth users, zero pickups and zero canonical Way IDs.
do $uat_only$
begin
 if not exists(select 1 from supabase_migrations.schema_migrations where name='uat_schema_only_application_tables')
 or not exists(select 1 from supabase_migrations.schema_migrations where name='uat_schema_only_defaults')
 or exists(select 1 from auth.users)
 or exists(select 1 from public.be_portal_pickup_requests)
 or exists(select 1 from public.be_delivery_way_id_registry)
 then raise exception 'NOT AN EMPTY ISOLATED UAT REBUILD. ABORT ALL DDL.'; end if;
end $uat_only$;
set local search_path=pg_catalog;

-- Synthetic Way ID acceptance setup. Execute only in verified isolated UAT transaction.
-- No production identifiers, users, or customer data are imported.
insert into auth.users(id,aud,role,email,created_at,updated_at,raw_app_meta_data,raw_user_meta_data)
values ('11111111-1111-4111-8111-111111111111','authenticated','authenticated','wayid-uat-one@example.invalid',now(),now(),'{"role":"data_entry"}','{"full_name":"Synthetic Encoder One"}'),
('22222222-2222-4222-8222-222222222222','authenticated','authenticated','wayid-uat-two@example.invalid',now(),now(),'{"role":"data_entry"}','{"full_name":"Synthetic Encoder Two"}'),
('33333333-3333-4333-8333-333333333333','authenticated','authenticated','wayid-uat-other@example.invalid',now(),now(),'{"role":"data_entry"}','{"full_name":"Synthetic Outside Territory"}');
insert into public.be_user_account_registry(user_id,auth_user_id,full_name,email,role,role_code,app_role,user_role,branch_code,status,created_at,updated_at)
values ('11111111-1111-4111-8111-111111111111','11111111-1111-4111-8111-111111111111','Synthetic Encoder One','wayid-uat-one@example.invalid','data_entry','data_entry','data_entry','data_entry','YGN','active',now(),now()),
('22222222-2222-4222-8222-222222222222','22222222-2222-4222-8222-222222222222','Synthetic Encoder Two','wayid-uat-two@example.invalid','data_entry','data_entry','data_entry','data_entry','YGN','active',now(),now()),
('33333333-3333-4333-8333-333333333333','33333333-3333-4333-8333-333333333333','Synthetic Outside Territory','wayid-uat-other@example.invalid','data_entry','data_entry','data_entry','data_entry','MDY','active',now(),now());
insert into public.be_role_authority_matrix(role_id,role_name,authority_level,user_type,default_landing_path,can_access_portal,can_access_mobile,rights,is_active,created_at,updated_at)
values ('data_entry','Synthetic Data Entry',20,'PORTAL','/',true,false,'{"modules":{"data_entry":{"view":true,"create":true,"update":true,"upload":true,"export":true},"waybill":{"view":true,"create":true}}}',true,now(),now());
insert into public.be_employee_territory_assignments(user_id,scope_type,branch_code,can_read,can_create,can_update,can_delete,active)
values ('11111111-1111-4111-8111-111111111111','BRANCH','YGN',true,true,true,false,true),
 ('22222222-2222-4222-8222-222222222222','BRANCH','YGN',true,true,true,false,true),
 ('33333333-3333-4333-8333-333333333333','BRANCH','MDY',true,true,true,false,true);
insert into public.be_data_entry_access_mode_v57(singleton,enforcement_mode) values(true,'MATRIX_SHADOW');
insert into public.be_data_entry_financial_v2_runtime_v58(singleton,mutation_mode,build,change_reason,updated_at) values(true,'ACTIVE','SYNTHETIC_UAT','Synthetic isolated regression only',now());
insert into public.be_merchant_master(merchant_code,merchant_name) values('MMA','Synthetic Merchant MMA'),('KSC','Synthetic Merchant KSC');
insert into public.be_merchant_financial_profiles_v2(merchant_id,customer_tier,is_active,effective_from,updated_at,merchant_name,counterparty_type)
values ('MMA','STANDARD',true,'2026-01-01',now(),'Synthetic Merchant MMA','MERCHANT'),('KSC','STANDARD',true,'2026-01-01',now(),'Synthetic Merchant KSC','MERCHANT');
insert into public.be_customer_tier_master_v13(customer_tier,tier_name,included_kg,commitment_min_ways,commitment_refund_per_way,active)
values ('STANDARD','Synthetic Standard',1,0,0,true);
insert into public.be_data_entry_service_providers(provider_code,display_name,provider_type,is_active,updated_at)
values('BRITIUM','Synthetic Britium','DIRECT',true,now());
insert into public.be_data_entry_tariff_catalog(destination_key,destination_name,standard_rate_mmk,provider_code,is_active,source_file,updated_at)
values (public.be_data_entry_destination_key_v17('Insein'),'Insein',4000,'BRITIUM',true,'SYNTHETIC_UAT',now());
insert into public.be_parcel_tariffs_v2(township,customer_tier,tariff_zone,tariff_zone_code,base_tariff,included_kg,extra_per_kg,status,effective_from)
values ('Insein','STANDARD','Yangon','YGN',4000,1,500,'ACTIVE','2026-01-01');
insert into public.be_delivery_tariff_master_v13(township,zone,zone_code,customer_tier,base_fee,included_kg,extra_per_kg,status)
values ('Insein','Yangon','YGN','STANDARD',4000,1,500,'active');
update private.be_wayid_grouping_config_v1 set enabled=true,cutover_at=now()-interval '1 day' where singleton;
insert into public.be_portal_pickup_requests(pickup_id,merchant_code,merchant_id,merchant_name,branch_code,pickup_township,delivery_township,pickup_city,pickup_date,expected_parcels,expected_parcel_count,parcel_count,verified_parcels,status,pickup_status,data_entry_status,created_at,updated_at)
values('P1225-MMA-009','MMA','MMA','Synthetic Merchant MMA','YGN','Insein','Insein','Yangon','2026-12-25',9,9,9,9,'PICKUP_VERIFIED','PICKUP_VERIFIED','PENDING_REVIEW','2026-12-25 01:00:00+06:30',now()),
('P1225-KSC-008','KSC','KSC','Synthetic Merchant KSC','YGN','Insein','Insein','Yangon','2026-12-25',8,8,8,8,'PICKUP_VERIFIED','PICKUP_VERIFIED','PENDING_REVIEW','2026-12-25 01:01:00+06:30',now()),
('P1225-MMA-017','MMA','MMA','Synthetic Merchant MMA','YGN','Insein','Insein','Yangon','2026-12-25',17,17,17,17,'PICKUP_VERIFIED','PICKUP_VERIFIED','PENDING_REVIEW','2026-12-25 01:02:00+06:30',now());

do $stage_all$
declare p record; seq int; payload jsonb; result jsonb; prev jsonb; day date:='2026-12-25'; counter int:=0; first_uid text:='11111111-1111-4111-8111-111111111111'; second_uid text:='22222222-2222-4222-8222-222222222222'; outsider text:='33333333-3333-4333-8333-333333333333'; expected_way text;
begin
 for p in select pickup_id,merchant_code,expected_parcels from public.be_portal_pickup_requests order by case when expected_parcels=9 then 1 when expected_parcels=8 then 2 else 3 end loop
   perform set_config('request.jwt.claim.sub',case when p.expected_parcels=17 then second_uid else first_uid end,true);
   perform set_config('request.jwt.claim.role','authenticated',true);
   perform set_config('request.jwt.claims',jsonb_build_object('sub',auth.uid(),'role','authenticated')::text,true);
   if not coalesce((public.be_data_entry_actor_access_v57('create',false)->>'allowed')::boolean,false) then raise exception 'Synthetic encoder create not allowed';end if;
   for seq in 1..p.expected_parcels loop
     counter:=counter+1;
     payload:=jsonb_build_object('pickup_id',p.pickup_id,'parcel_sequence',seq,'merchant_id',p.merchant_code,'recipient_name','Synthetic Recipient '||counter,'recipient_phone','09999999999','delivery_address','Synthetic UAT Address '||counter,'township','Insein','customer_tier','STANDARD','amount_entry_type','ITEM_PRICE_PLUS_DECLARED_DELIVERY','item_price',10000+counter,'delivery_charges',4000,'weight_kg',1,'service_type','STANDARD','service_provider_code','BRITIUM','os_softcopy_import',true,'photo_bypass',true,'photo_evidence_mode','OS_SOFTCOPY','photo_bypass_reason','Synthetic UAT OS trace for acceptance only','source_file_name','synthetic_wayid_uat.xlsx','os_source_file_name','synthetic_wayid_uat.xlsx','source_row_number',counter,'source_row_count',34,'dry_run',false);
     result:=public.be_wayid_grouping_stage_v1(payload,null);
     if not coalesce((result->>'ok')::boolean,false) or result->>'status'<>'STAGED' then raise exception 'Stage result invalid';end if;
   end loop;
 end loop;
 if counter<>34 or (select count(*) from private.be_wayid_grouping_queue_v1 where status='STAGED')<>34 then raise exception 'Expected exactly 34 staged Ways';end if;
 if (select count(distinct staged_by) from private.be_wayid_grouping_queue_v1)<>2 then raise exception 'Expected two encoder identities';end if;
 if exists(select 1 from public.be_delivery_way_id_registry) or exists(select 1 from public.be_data_entry_parcel_details) or exists(select 1 from public.be_finance_calculation_projection_v4) then raise exception 'Staging created an official ID or financial record';end if;
 perform set_config('request.jwt.claim.sub',outsider,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',outsider,'role','authenticated')::text,true);
 prev:=public.be_wayid_grouping_preview_v1(day);
 if (prev->>'eligible_count')::int<>0 then raise exception 'Unauthorized territory could view staged Ways';end if;
 perform set_config('request.jwt.claim.sub',first_uid,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',first_uid,'role','authenticated')::text,true);
 prev:=public.be_wayid_grouping_preview_v1(day);
 if (prev->>'eligible_count')::int<>34 then raise exception 'Cross-staff preview did not include 34 ways';end if;
 result:=public.be_wayid_grouping_reserve_v1(day,true,prev->>'token');
 if (result->>'count')::int<>34 or (select count(*) from public.be_delivery_way_id_registry)<>34 then raise exception 'Expected 34 unique canonical IDs';end if;
 if exists(select 1 from public.be_data_entry_parcel_details) or exists(select 1 from public.be_finance_calculation_projection_v4) then raise exception 'Reservation modified financial or registration records';end if;
 for p in select q.*,row_number() over(order by case when true then case when merchant_code='MMA' then 1 else 2 end else 0 end,stage_order) as expected_serial from private.be_wayid_grouping_queue_v1 q loop
    expected_way:='D1225-'||p.merchant_code||'-'||lpad(p.expected_serial::text,4,'0');
    if p.reserved_way_id is distinct from expected_way then raise exception 'Way ID ordering differs from expected';end if;
 end loop;
 if private.be_wayid_grouping_capture_reference_v1('P1225-MMA-009',1,'MMA') is distinct from 'D1225-MMA-0001' then raise exception 'Reference changed after reservation';end if;
end $stage_all$;do $all_commits$
declare q private.be_wayid_grouping_queue_v1%rowtype; calc jsonb; result jsonb; actual_count int; way_before text; finance_before text; receipt_before text; blocked boolean:=false;
begin
 select * into q from private.be_wayid_grouping_queue_v1 where reserved_way_id='D1225-MMA-0001';
 begin
  perform public.be_warehouse_receive_scan_v39(q.pickup_id,q.reserved_way_id,'RECEIVE','GOOD',null,null,1,'YGN-MAIN','INTAKE',null);
 exception when others then
  if sqlerrm not like 'Way ID % does not belong to pickup %' then raise;end if;blocked:=true;
 end;
 if not blocked then raise exception 'Receiving accepted a reservation before canonical registration';end if;
 for q in select * from private.be_wayid_grouping_queue_v1 order by reserved_way_id loop
  calc:=public.be_data_entry_financial_v2_calculate(q.payload);
  if not coalesce((calc->>'ok')::boolean,false) then raise exception 'Calculation failed for %: %',q.reserved_way_id,calc->'errors';end if;
  result:=public.be_wayid_grouping_commit_v1(q.id);
  if not coalesce((result->>'persisted')::boolean,false) or result->>'way_id' is distinct from q.reserved_way_id then raise exception 'Expected ID was not returned';end if;
  if not exists(select 1 from public.be_data_entry_parcel_details d where d.delivery_way_id=q.reserved_way_id and d.pickup_id=q.pickup_id and d.parcel_sequence=q.parcel_sequence and d.item_price=(q.payload->>'item_price')::numeric and d.cod_amount=(calc#>>'{data,cod_amount}')::numeric) then raise exception 'Persisted amount or ID differed from actual quote: %',q.reserved_way_id;end if;
 end loop;
 if (select count(*) from public.be_data_entry_parcel_details)<>34 or (select count(*) from private.be_wayid_grouping_queue_v1 where status='FINALIZED')<>34 then raise exception 'Expected 34 finalized canonical registrations';end if;
 if (select count(distinct way_id) from public.be_parcel_financial_audit_v2 where way_id like 'D1225-%')<>34 then raise exception 'Financial audit lineage incomplete';end if;
 if (select count(distinct delivery_way_id) from public.be_finance_calculation_projection_v4 where delivery_way_id like 'D1225-%')<>34 then raise exception 'Financial calculations projection incomplete';end if;
 for q in select * from private.be_wayid_grouping_queue_v1 order by reserved_way_id loop
  result:=public.be_warehouse_receive_scan_v39(q.pickup_id,q.reserved_way_id,'RECEIVE','GOOD',null,null,1,'YGN-MAIN','INTAKE',null);
  if not exists(select 1 from public.be_warehouse_receipts_v36 w where w.delivery_way_id=q.reserved_way_id and w.pickup_id=q.pickup_id and w.parcel_sequence=q.parcel_sequence and w.scanned_at is not null and w.warehouse_status='RECEIVED') then raise exception 'Warehouse receiving did not confirm %',q.reserved_way_id;end if;
 end loop;
 if (select count(*) from public.be_warehouse_receipts_v36 where scanned_at is not null)<>34 then raise exception 'Expected 34 received Ways';end if;
 select md5(string_agg(to_jsonb(d)::text,'' order by delivery_way_id)) into finance_before from public.be_data_entry_parcel_details d;
 select md5(string_agg(to_jsonb(d)::text,'' order by delivery_way_id)) into receipt_before from public.be_warehouse_receipts_v36 d;
 select md5(string_agg(to_jsonb(r)::text,'' order by delivery_way_id)) into way_before from public.be_delivery_way_id_registry r;
 select * into q from private.be_wayid_grouping_queue_v1 where reserved_way_id='D1225-MMA-0001';
 blocked:=false;
 begin
  perform public.be_wayid_grouping_stage_v1(q.payload,null);
 exception when others then
  if sqlerrm not like '%already allocated%' then raise;end if;blocked:=true;
 end;
 if not blocked then raise exception 'Regrouping permitted an already received Way';end if;
 if finance_before is distinct from (select md5(string_agg(to_jsonb(d)::text,'' order by delivery_way_id)) from public.be_data_entry_parcel_details d)
 or receipt_before is distinct from (select md5(string_agg(to_jsonb(d)::text,'' order by delivery_way_id)) from public.be_warehouse_receipts_v36 d)
 or way_before is distinct from (select md5(string_agg(to_jsonb(r)::text,'' order by delivery_way_id)) from public.be_delivery_way_id_registry r) then raise exception 'Protected data changed during rejected regrouping';end if;
end $all_commits$;
ROLLBACK;
select (select count(*) from auth.users) auth_users,(select count(*) from public.be_data_entry_parcel_details) details,(select count(*) from public.be_delivery_way_id_registry) ids,(select count(*) from private.be_wayid_grouping_queue_v1) staged,(select count(*) from public.be_warehouse_receipts_v36) receipts;


-- Actual photo queue RPC and accepted location linkage (metadata-only)
BEGIN;
-- ISOLATED UAT BRANCH ONLY: rhpiqddupkyiyiapphai, non-default, with_data=false.
-- Production ref is dltavabvjwocknkyvwgz and is not the target.
-- Read-only checks verified UAT rebuild markers exist only on this branch, zero auth users, zero pickups and zero canonical Way IDs.
do $uat_only$
begin
 if not exists(select 1 from supabase_migrations.schema_migrations where name='uat_schema_only_application_tables')
 or not exists(select 1 from supabase_migrations.schema_migrations where name='uat_schema_only_defaults')
 or exists(select 1 from auth.users)
 or exists(select 1 from public.be_portal_pickup_requests)
 or exists(select 1 from public.be_delivery_way_id_registry)
 then raise exception 'NOT AN EMPTY ISOLATED UAT REBUILD. ABORT ALL DDL.'; end if;
end $uat_only$;
set local search_path=pg_catalog;

-- Synthetic Way ID acceptance setup. Execute only in verified isolated UAT transaction.
-- No production identifiers, users, or customer data are imported.
insert into auth.users(id,aud,role,email,created_at,updated_at,raw_app_meta_data,raw_user_meta_data)
values ('11111111-1111-4111-8111-111111111111','authenticated','authenticated','wayid-uat-one@example.invalid',now(),now(),'{"role":"data_entry"}','{"full_name":"Synthetic Encoder One"}'),
('22222222-2222-4222-8222-222222222222','authenticated','authenticated','wayid-uat-two@example.invalid',now(),now(),'{"role":"data_entry"}','{"full_name":"Synthetic Encoder Two"}'),
('33333333-3333-4333-8333-333333333333','authenticated','authenticated','wayid-uat-other@example.invalid',now(),now(),'{"role":"data_entry"}','{"full_name":"Synthetic Outside Territory"}');
insert into public.be_user_account_registry(user_id,auth_user_id,full_name,email,role,role_code,app_role,user_role,branch_code,status,created_at,updated_at)
values ('11111111-1111-4111-8111-111111111111','11111111-1111-4111-8111-111111111111','Synthetic Encoder One','wayid-uat-one@example.invalid','data_entry','data_entry','data_entry','data_entry','YGN','active',now(),now()),
('22222222-2222-4222-8222-222222222222','22222222-2222-4222-8222-222222222222','Synthetic Encoder Two','wayid-uat-two@example.invalid','data_entry','data_entry','data_entry','data_entry','YGN','active',now(),now()),
('33333333-3333-4333-8333-333333333333','33333333-3333-4333-8333-333333333333','Synthetic Outside Territory','wayid-uat-other@example.invalid','data_entry','data_entry','data_entry','data_entry','MDY','active',now(),now());
insert into public.be_role_authority_matrix(role_id,role_name,authority_level,user_type,default_landing_path,can_access_portal,can_access_mobile,rights,is_active,created_at,updated_at)
values ('data_entry','Synthetic Data Entry',20,'PORTAL','/',true,false,'{"modules":{"data_entry":{"view":true,"create":true,"update":true,"upload":true,"export":true},"waybill":{"view":true,"create":true}}}',true,now(),now());
insert into public.be_employee_territory_assignments(user_id,scope_type,branch_code,can_read,can_create,can_update,can_delete,active)
values ('11111111-1111-4111-8111-111111111111','BRANCH','YGN',true,true,true,false,true),
 ('22222222-2222-4222-8222-222222222222','BRANCH','YGN',true,true,true,false,true),
 ('33333333-3333-4333-8333-333333333333','BRANCH','MDY',true,true,true,false,true);
insert into public.be_data_entry_access_mode_v57(singleton,enforcement_mode) values(true,'MATRIX_SHADOW');
insert into public.be_data_entry_financial_v2_runtime_v58(singleton,mutation_mode,build,change_reason,updated_at) values(true,'ACTIVE','SYNTHETIC_UAT','Synthetic isolated regression only',now());
insert into public.be_merchant_master(merchant_code,merchant_name) values('MMA','Synthetic Merchant MMA'),('KSC','Synthetic Merchant KSC');
insert into public.be_merchant_financial_profiles_v2(merchant_id,customer_tier,is_active,effective_from,updated_at,merchant_name,counterparty_type)
values ('MMA','STANDARD',true,'2026-01-01',now(),'Synthetic Merchant MMA','MERCHANT'),('KSC','STANDARD',true,'2026-01-01',now(),'Synthetic Merchant KSC','MERCHANT');
insert into public.be_customer_tier_master_v13(customer_tier,tier_name,included_kg,commitment_min_ways,commitment_refund_per_way,active)
values ('STANDARD','Synthetic Standard',1,0,0,true);
insert into public.be_data_entry_service_providers(provider_code,display_name,provider_type,is_active,updated_at)
values('BRITIUM','Synthetic Britium','DIRECT',true,now());
insert into public.be_data_entry_tariff_catalog(destination_key,destination_name,standard_rate_mmk,provider_code,is_active,source_file,updated_at)
values (public.be_data_entry_destination_key_v17('Insein'),'Insein',4000,'BRITIUM',true,'SYNTHETIC_UAT',now());
insert into public.be_parcel_tariffs_v2(township,customer_tier,tariff_zone,tariff_zone_code,base_tariff,included_kg,extra_per_kg,status,effective_from)
values ('Insein','STANDARD','Yangon','YGN',4000,1,500,'ACTIVE','2026-01-01');
insert into public.be_delivery_tariff_master_v13(township,zone,zone_code,customer_tier,base_fee,included_kg,extra_per_kg,status)
values ('Insein','Yangon','YGN','STANDARD',4000,1,500,'active');
update private.be_wayid_grouping_config_v1 set enabled=true,cutover_at=now()-interval '1 day' where singleton;
insert into public.be_portal_pickup_requests(pickup_id,merchant_code,merchant_id,merchant_name,branch_code,pickup_township,delivery_township,pickup_city,pickup_date,expected_parcels,expected_parcel_count,parcel_count,verified_parcels,status,pickup_status,data_entry_status,created_at,updated_at)
values('P1225-MMA-009','MMA','MMA','Synthetic Merchant MMA','YGN','Insein','Insein','Yangon','2026-12-25',9,9,9,9,'PICKUP_VERIFIED','PICKUP_VERIFIED','PENDING_REVIEW','2026-12-25 01:00:00+06:30',now()),
('P1225-KSC-008','KSC','KSC','Synthetic Merchant KSC','YGN','Insein','Insein','Yangon','2026-12-25',8,8,8,8,'PICKUP_VERIFIED','PICKUP_VERIFIED','PENDING_REVIEW','2026-12-25 01:01:00+06:30',now()),
('P1225-MMA-017','MMA','MMA','Synthetic Merchant MMA','YGN','Insein','Insein','Yangon','2026-12-25',17,17,17,17,'PICKUP_VERIFIED','PICKUP_VERIFIED','PENDING_REVIEW','2026-12-25 01:02:00+06:30',now());

insert into storage.buckets(id,name,public) values('rider-proofs','rider-proofs',true);
do $capture_test$
declare p text:='P1225-MMA-009'; uid uuid:='11111111-1111-4111-8111-111111111111'; r jsonb; r2 jsonb; capture uuid; path text; old_hash text:=repeat('a',64); payload jsonb; qid uuid; token text;
begin
 perform set_config('request.jwt.claim.sub',uid::text,true);
 perform set_config('request.jwt.claim.role','authenticated',true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',uid,'role','authenticated')::text,true);
 r:=public.be_pickup_photo_queue_v1(p,'RESERVE',jsonb_build_object('items',jsonb_build_array(jsonb_build_object('sha256',old_hash,'file_name','synthetic_qa.jpg'))));
 capture:=(r#>>'{reservations,0,capture_id}')::uuid; path:=r#>>'{reservations,0,object_path}';
 if capture is null or r#>>'{reservations,0,delivery_way_id}' is distinct from 'TQR-P1225-MMA-009-1' then raise exception 'Actual photo queue did not reserve a provisional reference';end if;
 if exists(select 1 from public.be_delivery_way_id_registry) then raise exception 'Capture prematurely allocated canonical Way';end if;
 r2:=public.be_pickup_photo_queue_v1(p,'RESERVE',jsonb_build_object('items',jsonb_build_array(jsonb_build_object('sha256',old_hash,'file_name','synthetic_qa.jpg'))));
 if (r2#>>'{reservations,0,capture_id}')::uuid is distinct from capture or not coalesce((r2#>>'{reservations,0,duplicate}')::boolean,false) then raise exception 'Duplicate photo reservation allocated a second capture';end if;
 -- Metadata-only fixture: no actual photo object upload or external network.
 insert into storage.objects(bucket_id,name,owner,metadata) values('rider-proofs',path,uid,'{"size":12345,"mimetype":"image/jpeg"}');
 r:=public.be_pickup_photo_queue_v1(p,'COMPLETE',jsonb_build_object('capture_id',capture,'weight_kg',1));
 if not exists(select 1 from public.be_pickup_parcel_verifications v where v.pickup_id=p and v.parcel_sequence=1 and v.delivery_way_id='TQR-P1225-MMA-009-1' and photo_sha256=old_hash and raw_payload->>'capture_id'=capture::text and proof_photo_url like 'https://rhpiqddupkyiyiapphai.supabase.co/%') then raise exception 'Provisional proof not recorded or pointed at wrong storage project';end if;
 r:=public.be_review_parcel_photo(jsonb_build_object('action','APPROVE','pickup_id',p,'parcel_sequence',1,'reviewed_by',uid::text));
 if not coalesce((r->>'ok')::boolean,false) then raise exception 'Actual photo review rejected the synthetic proof';end if;
 insert into public.be_delivery_location_registry(delivery_way_id,address_original,address_english,township,latitude,longitude,provider_label,match_level,confidence,coordinate_source,review_status,updated_by,created_at,updated_at,postal_code,postal_match_level)
 values('TQR-P1225-MMA-009-1','Synthetic Photo Address','Synthetic Photo Address','Insein',16.8,96.1,'Synthetic UAT','TOWNSHIP',0.9,'DATA_ENTRY_MANUAL_UAT','ACCEPTED',uid,now(),now(),'','UNRESOLVED');
 payload:=jsonb_build_object('pickup_id',p,'parcel_sequence',1,'merchant_id','MMA','recipient_name','Synthetic Photo Recipient','recipient_phone','09999999999','delivery_address','Synthetic Photo Address','township','Insein','customer_tier','STANDARD','amount_entry_type','ITEM_PRICE_PLUS_DECLARED_DELIVERY','item_price',10000,'delivery_charges',4000,'weight_kg',1,'service_type','STANDARD','service_provider_code','BRITIUM','source_way_id','TQR-P1225-MMA-009-1','photo_evidence_mode','PICKER_PHOTO');
 r:=public.be_wayid_grouping_stage_v1(payload,null); qid:=(r->>'id')::uuid;
 r:=public.be_wayid_grouping_pickup_state_v1(p);
 if not coalesce((r->>'managed')::boolean,false) or r#>>'{rows,0,status}' is distinct from 'STAGED' or r#>>'{rows,0,owned}' is distinct from 'true' then raise exception 'Pickup state did not expose staged owner status';end if;
 r:=public.be_wayid_grouping_preview_v1('2026-12-25'); token:=r->>'token';
 r:=public.be_wayid_grouping_reserve_v1('2026-12-25',true,token);
 r:=public.be_wayid_grouping_commit_v1(qid);
 if r->>'way_id' is distinct from 'D1225-MMA-0001' then raise exception 'Canonical finalization failed';end if;
 if not exists(select 1 from public.be_pickup_parcel_verifications v where v.pickup_id=p and v.parcel_sequence=1 and v.delivery_way_id='D1225-MMA-0001' and photo_sha256=old_hash and raw_payload->>'capture_id'=capture::text and raw_payload->>'source_way_id'='TQR-P1225-MMA-009-1') then raise exception 'Canonical proof link or original capture lineage lost';end if;
 if not exists(select 1 from private.be_pickup_photo_queue_v1 c where c.capture_id=capture and c.delivery_way_id='TQR-P1225-MMA-009-1' and object_path=path and photo_sha256=old_hash and state='UPLOADED') then raise exception 'Original capture evidence changed';end if;
 if not exists(select 1 from public.be_delivery_location_registry where delivery_way_id='D1225-MMA-0001' and address_original='Synthetic Photo Address' and latitude=16.8 and longitude=96.1 and review_status='ACCEPTED') or not exists(select 1 from public.be_delivery_location_registry where delivery_way_id='TQR-P1225-MMA-009-1') then raise exception 'Provisional location linkage failed or original location lost';end if;
 r:=public.be_pickup_photo_queue_v1(p,'LIST','{}');
 if r#>>'{rows,0,delivery_way_id}' is distinct from 'D1225-MMA-0001' or r#>>'{rows,0,capture_reference}' is distinct from 'TQR-P1225-MMA-009-1' then raise exception 'Photo display failed to return canonical and original references';end if;
 r:=public.be_wayid_grouping_pickup_state_v1(p);
 if r#>>'{rows,0,status}' is distinct from 'FINALIZED' or r#>>'{rows,0,way_id}' is distinct from 'D1225-MMA-0001' then raise exception 'Pickup state did not expose finalized Way';end if;
end $capture_test$;
ROLLBACK;
select (select count(*) from auth.users) auth_users,(select count(*) from public.be_data_entry_parcel_details) details,(select count(*) from public.be_delivery_way_id_registry) ids,(select count(*) from private.be_wayid_grouping_queue_v1) staged,(select count(*) from public.be_warehouse_receipts_v36) receipts;


-- Pre-cutover existing ID and finance/receipt fingerprints, sticky pause
BEGIN;
-- ISOLATED UAT BRANCH ONLY: rhpiqddupkyiyiapphai, non-default, with_data=false.
-- Production ref is dltavabvjwocknkyvwgz and is not the target.
-- Read-only checks verified UAT rebuild markers exist only on this branch, zero auth users, zero pickups and zero canonical Way IDs.
do $uat_only$
begin
 if not exists(select 1 from supabase_migrations.schema_migrations where name='uat_schema_only_application_tables')
 or not exists(select 1 from supabase_migrations.schema_migrations where name='uat_schema_only_defaults')
 or exists(select 1 from auth.users)
 or exists(select 1 from public.be_portal_pickup_requests)
 or exists(select 1 from public.be_delivery_way_id_registry)
 then raise exception 'NOT AN EMPTY ISOLATED UAT REBUILD. ABORT ALL DDL.'; end if;
end $uat_only$;
set local search_path=pg_catalog;

-- Synthetic Way ID acceptance setup. Execute only in verified isolated UAT transaction.
-- No production identifiers, users, or customer data are imported.
insert into auth.users(id,aud,role,email,created_at,updated_at,raw_app_meta_data,raw_user_meta_data)
values ('11111111-1111-4111-8111-111111111111','authenticated','authenticated','wayid-uat-one@example.invalid',now(),now(),'{"role":"data_entry"}','{"full_name":"Synthetic Encoder One"}'),
('22222222-2222-4222-8222-222222222222','authenticated','authenticated','wayid-uat-two@example.invalid',now(),now(),'{"role":"data_entry"}','{"full_name":"Synthetic Encoder Two"}'),
('33333333-3333-4333-8333-333333333333','authenticated','authenticated','wayid-uat-other@example.invalid',now(),now(),'{"role":"data_entry"}','{"full_name":"Synthetic Outside Territory"}');
insert into public.be_user_account_registry(user_id,auth_user_id,full_name,email,role,role_code,app_role,user_role,branch_code,status,created_at,updated_at)
values ('11111111-1111-4111-8111-111111111111','11111111-1111-4111-8111-111111111111','Synthetic Encoder One','wayid-uat-one@example.invalid','data_entry','data_entry','data_entry','data_entry','YGN','active',now(),now()),
('22222222-2222-4222-8222-222222222222','22222222-2222-4222-8222-222222222222','Synthetic Encoder Two','wayid-uat-two@example.invalid','data_entry','data_entry','data_entry','data_entry','YGN','active',now(),now()),
('33333333-3333-4333-8333-333333333333','33333333-3333-4333-8333-333333333333','Synthetic Outside Territory','wayid-uat-other@example.invalid','data_entry','data_entry','data_entry','data_entry','MDY','active',now(),now());
insert into public.be_role_authority_matrix(role_id,role_name,authority_level,user_type,default_landing_path,can_access_portal,can_access_mobile,rights,is_active,created_at,updated_at)
values ('data_entry','Synthetic Data Entry',20,'PORTAL','/',true,false,'{"modules":{"data_entry":{"view":true,"create":true,"update":true,"upload":true,"export":true},"waybill":{"view":true,"create":true}}}',true,now(),now());
insert into public.be_employee_territory_assignments(user_id,scope_type,branch_code,can_read,can_create,can_update,can_delete,active)
values ('11111111-1111-4111-8111-111111111111','BRANCH','YGN',true,true,true,false,true),
 ('22222222-2222-4222-8222-222222222222','BRANCH','YGN',true,true,true,false,true),
 ('33333333-3333-4333-8333-333333333333','BRANCH','MDY',true,true,true,false,true);
insert into public.be_data_entry_access_mode_v57(singleton,enforcement_mode) values(true,'MATRIX_SHADOW');
insert into public.be_data_entry_financial_v2_runtime_v58(singleton,mutation_mode,build,change_reason,updated_at) values(true,'ACTIVE','SYNTHETIC_UAT','Synthetic isolated regression only',now());
insert into public.be_merchant_master(merchant_code,merchant_name) values('MMA','Synthetic Merchant MMA'),('KSC','Synthetic Merchant KSC');
insert into public.be_merchant_financial_profiles_v2(merchant_id,customer_tier,is_active,effective_from,updated_at,merchant_name,counterparty_type)
values ('MMA','STANDARD',true,'2026-01-01',now(),'Synthetic Merchant MMA','MERCHANT'),('KSC','STANDARD',true,'2026-01-01',now(),'Synthetic Merchant KSC','MERCHANT');
insert into public.be_customer_tier_master_v13(customer_tier,tier_name,included_kg,commitment_min_ways,commitment_refund_per_way,active)
values ('STANDARD','Synthetic Standard',1,0,0,true);
insert into public.be_data_entry_service_providers(provider_code,display_name,provider_type,is_active,updated_at)
values('BRITIUM','Synthetic Britium','DIRECT',true,now());
insert into public.be_data_entry_tariff_catalog(destination_key,destination_name,standard_rate_mmk,provider_code,is_active,source_file,updated_at)
values (public.be_data_entry_destination_key_v17('Insein'),'Insein',4000,'BRITIUM',true,'SYNTHETIC_UAT',now());
insert into public.be_parcel_tariffs_v2(township,customer_tier,tariff_zone,tariff_zone_code,base_tariff,included_kg,extra_per_kg,status,effective_from)
values ('Insein','STANDARD','Yangon','YGN',4000,1,500,'ACTIVE','2026-01-01');
insert into public.be_delivery_tariff_master_v13(township,zone,zone_code,customer_tier,base_fee,included_kg,extra_per_kg,status)
values ('Insein','Yangon','YGN','STANDARD',4000,1,500,'active');
update private.be_wayid_grouping_config_v1 set enabled=true,cutover_at=now()-interval '1 day' where singleton;
insert into public.be_portal_pickup_requests(pickup_id,merchant_code,merchant_id,merchant_name,branch_code,pickup_township,delivery_township,pickup_city,pickup_date,expected_parcels,expected_parcel_count,parcel_count,verified_parcels,status,pickup_status,data_entry_status,created_at,updated_at)
values('P1225-MMA-009','MMA','MMA','Synthetic Merchant MMA','YGN','Insein','Insein','Yangon','2026-12-25',9,9,9,9,'PICKUP_VERIFIED','PICKUP_VERIFIED','PENDING_REVIEW','2026-12-25 01:00:00+06:30',now()),
('P1225-KSC-008','KSC','KSC','Synthetic Merchant KSC','YGN','Insein','Insein','Yangon','2026-12-25',8,8,8,8,'PICKUP_VERIFIED','PICKUP_VERIFIED','PENDING_REVIEW','2026-12-25 01:01:00+06:30',now()),
('P1225-MMA-017','MMA','MMA','Synthetic Merchant MMA','YGN','Insein','Insein','Yangon','2026-12-25',17,17,17,17,'PICKUP_VERIFIED','PICKUP_VERIFIED','PENDING_REVIEW','2026-12-25 01:02:00+06:30',now());

update private.be_wayid_grouping_config_v1 set cutover_at='2026-12-25 01:00:00+06:30' where singleton;
insert into public.be_merchant_master(merchant_code,merchant_name) values('OLD','Synthetic Legacy Merchant');
insert into public.be_merchant_financial_profiles_v2(merchant_id,customer_tier,is_active,effective_from,updated_at,merchant_name,counterparty_type) values('OLD','STANDARD',true,'2026-01-01',now(),'Synthetic Legacy Merchant','MERCHANT');
insert into public.be_portal_pickup_requests(pickup_id,merchant_code,merchant_id,merchant_name,branch_code,pickup_township,delivery_township,pickup_city,pickup_date,expected_parcels,expected_parcel_count,parcel_count,verified_parcels,status,pickup_status,data_entry_status,created_at,updated_at)
values('P1225-OLD-001','OLD','OLD','Synthetic Legacy Merchant','YGN','Insein','Insein','Yangon','2026-12-25',1,1,1,1,'PICKUP_VERIFIED','PICKUP_VERIFIED','PENDING_REVIEW','2026-12-25 00:30:00+06:30',now());
do $protected_test$
declare uid uuid:='11111111-1111-4111-8111-111111111111'; r jsonb; payload jsonb; old_id text:='D1225-OLD-0001'; old_finance text; old_receipt text; old_registry text; token text; qid uuid;
begin
 perform set_config('request.jwt.claim.sub',uid::text,true);
 perform set_config('request.jwt.claim.role','authenticated',true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',uid,'role','authenticated')::text,true);
 if private.be_wayid_grouping_managed_v1('P1225-OLD-001') then raise exception 'Pre-cutover pickup wrongly enrolled';end if;
 if private.be_wayid_grouping_capture_reference_v1('P1225-OLD-001',1,'OLD') is distinct from old_id then raise exception 'Legacy allocation altered';end if;
 payload:=jsonb_build_object('pickup_id','P1225-OLD-001','parcel_sequence',1,'merchant_id','OLD','recipient_name','Synthetic Legacy Recipient','recipient_phone','09999999999','delivery_address','Synthetic Legacy Address','township','Insein','customer_tier','STANDARD','amount_entry_type','ITEM_PRICE_PLUS_DECLARED_DELIVERY','item_price',22000,'delivery_charges',4000,'weight_kg',1,'service_type','STANDARD','service_provider_code','BRITIUM','os_softcopy_import',true,'photo_bypass',true,'photo_evidence_mode','OS_SOFTCOPY','photo_bypass_reason','Synthetic UAT protected record test','source_file_name','synthetic_legacy_uat.xlsx','os_source_file_name','synthetic_legacy_uat.xlsx','source_row_number',1,'source_row_count',1,'request_id','synthetic-protected-test','dry_run',false);
 r:=public.be_data_entry_financial_v2_save(payload);
 if not coalesce((r->>'persisted')::boolean,false) or r->>'canonical_way_id' is distinct from old_id then raise exception 'Legacy save not confirmed: %',r->'errors';end if;
 perform public.be_warehouse_receive_scan_v39('P1225-OLD-001',old_id,'RECEIVE','GOOD',null,null,1,'YGN-MAIN','INTAKE',null);
 select md5(to_jsonb(d)::text) into old_finance from public.be_data_entry_parcel_details d where d.delivery_way_id=old_id;
 select md5(to_jsonb(w)::text) into old_receipt from public.be_warehouse_receipts_v36 w where w.delivery_way_id=old_id;
 select md5(to_jsonb(rg)::text) into old_registry from public.be_delivery_way_id_registry rg where rg.delivery_way_id=old_id;
 if old_finance is null or old_receipt is null or old_registry is null then raise exception 'Legacy evidence unavailable';end if;
 if private.be_wayid_grouping_capture_reference_v1('P1225-MMA-009',1,'MMA') is distinct from 'TQR-P1225-MMA-009-1' then raise exception 'New prospective capture reference failed';end if;
 update private.be_wayid_grouping_config_v1 set enabled=false where singleton;
 if not private.be_wayid_grouping_managed_v1('P1225-MMA-009') then raise exception 'Cutover pause abandoned a previously enrolled pickup';end if;
 update private.be_wayid_grouping_config_v1 set enabled=true where singleton;
 payload:=payload||jsonb_build_object('pickup_id','P1225-MMA-009','merchant_id','MMA','recipient_name','Synthetic New Recipient','delivery_address','Synthetic New Address','item_price',10000,'source_file_name','synthetic_new_uat.xlsx','os_source_file_name','synthetic_new_uat.xlsx');
 payload:=payload-'request_id';
 r:=public.be_wayid_grouping_stage_v1(payload,null); qid:=(r->>'id')::uuid;
 r:=public.be_wayid_grouping_preview_v1('2026-12-25'); token:=r->>'token';
 if (r->>'eligible_count')::int<>1 then raise exception 'Legacy record joined the candidate set';end if;
 r:=public.be_wayid_grouping_reserve_v1('2026-12-25',true,token);
 if r#>>'{reserved,0,way_id}' is distinct from 'D1225-MMA-0002' then raise exception 'New grouping did not append after protected daily serial';end if;
 r:=public.be_wayid_grouping_commit_v1(qid);
 if not coalesce((r->>'persisted')::boolean,false) then raise exception 'New grouping save failed';end if;
 if old_finance is distinct from (select md5(to_jsonb(d)::text) from public.be_data_entry_parcel_details d where d.delivery_way_id=old_id)
 or old_receipt is distinct from (select md5(to_jsonb(w)::text) from public.be_warehouse_receipts_v36 w where w.delivery_way_id=old_id)
 or old_registry is distinct from (select md5(to_jsonb(rg)::text) from public.be_delivery_way_id_registry rg where rg.delivery_way_id=old_id) then raise exception 'Pre-cutover financial/receipt/ID record changed';end if;
end $protected_test$;
ROLLBACK;
select (select count(*) from auth.users) auth_users,(select count(*) from public.be_data_entry_parcel_details) details,(select count(*) from public.be_delivery_way_id_registry) ids,(select count(*) from private.be_wayid_grouping_queue_v1) staged,(select count(*) from public.be_warehouse_receipts_v36) receipts;
