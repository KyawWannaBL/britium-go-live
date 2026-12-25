-- Execute only on disposable synthetic fixture branch. Assertions roll back.
begin;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',true);
insert into public.be_portal_pickup_requests(pickup_id,pickup_date,created_at,expected_parcels) values
('P1128-MMA-009','2026-11-28',now(),9),
('P1128-KSC-008','2026-11-28',now(),8),
('P1128-MMA-017','2026-11-28',now(),17),
('P1129-MMA-002','2026-11-29',now(),2),
('P1129-KSC-001','2026-11-29',now(),1),
('P1130-MMA-001','2026-11-30',now()-interval '2 days',1),
('P1201-MMA-002','2026-12-01',now(),2);
update private.be_wayid_grouping_config_v1 set enabled=true,cutover_at=now()-interval '1 hour';
-- Existing ID and amount remain unchanged even for the same namespace.
insert into public.be_delivery_way_id_registry values('D1129-OLD-0007','P1129-OLD-001',1);
insert into public.parcels values('D1129-OLD-0007','D1129-OLD-0007',876543);
insert into public.be_data_entry_parcel_details values('P1130-MMA-001',1,'D1130-MMA-0001');
insert into public.be_warehouse_receipts_v36 values('P1130-MMA-001',1,'D1130-MMA-0001');
do $$
declare i int; p text; merchant text; response jsonb; token text; q uuid; failed boolean; n int; saved_amount int; payload jsonb;
begin
 for i in 1..34 loop
   if i<=9 then p:='P1128-MMA-009';merchant:='MMA';n:=i;
   elsif i<=17 then p:='P1128-KSC-008';merchant:='KSC';n:=i-9;
   else p:='P1128-MMA-017';merchant:='MMA';n:=i-17;end if;
   if i=18 then perform set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000002',true);end if;
   response:=public.be_wayid_grouping_stage_v1(jsonb_build_object('pickup_id',p,'parcel_sequence',n,'merchant_id',merchant,'recipient_name','TEST','recipient_phone','090000000','delivery_address','TEST','township','INSEIN','item_price',i*100),null);
   if response->>'status'<>'STAGED' then raise exception 'Stage failed';end if;
 end loop;
 if exists(select 1 from public.be_delivery_way_id_registry where pickup_id like 'P1128%') or exists(select 1 from public.be_data_entry_parcel_details where pickup_id like 'P1128%') then raise exception 'Stage prematurely allocated';end if;
 response:=public.be_wayid_grouping_preview_v1('2026-11-28');
 if (response->>'eligible_count')::int<>34 then raise exception 'Cross-staff count incorrect';end if;
 token:=response->>'token';
 failed:=false;begin perform public.be_wayid_grouping_reserve_v1('2026-11-28',true,'stale');exception when sqlstate '40001' then failed:=true;end;
 if not failed then raise exception 'Stale preview not rejected';end if;
 response:=public.be_wayid_grouping_reserve_v1('2026-11-28',true,token);
 if (response->>'count')::int<>34 then raise exception 'Reservation count wrong';end if;
 if (select count(*) from public.be_delivery_way_id_registry where delivery_way_id between 'D1128-MMA-0001' and 'D1128-MMA-0026')<>26
 or (select count(*) from public.be_delivery_way_id_registry where delivery_way_id between 'D1128-KSC-0027' and 'D1128-KSC-0034')<>8 then raise exception 'Grouping incorrect';end if;
 if exists(select 1 from public.be_data_entry_parcel_details where pickup_id like 'P1128%') then raise exception 'Reservation prematurely published details';end if;
 for q in select id from private.be_wayid_grouping_queue_v1 where pickup_date='2026-11-28' loop
   response:=public.be_wayid_grouping_commit_v1(q);
   if not (response->>'persisted')::boolean then raise exception 'Commit failed';end if;
 end loop;
 if (select count(*) from public.be_data_entry_parcel_details where pickup_id like 'P1128%')<>34 then raise exception 'Finalized count wrong';end if;
 if (select sum(amount) from public.parcels where way_id like 'D1128%')<>59500 then raise exception 'Financial amount changed';end if;
 response:=public.be_wayid_grouping_commit_v1(q);
 if response->>'idempotent'<>'true' then raise exception 'Retry not idempotent';end if;
 for i in 1..3 loop
  p:=case when i=2 then 'P1129-KSC-001' else 'P1129-MMA-002' end;
  n:=case when i=3 then 2 else 1 end;
  merchant:=case when i=2 then 'KSC' else 'MMA' end;
  perform public.be_wayid_grouping_stage_v1(jsonb_build_object('pickup_id',p,'parcel_sequence',n,'merchant_id',merchant,'recipient_name','TEST','recipient_phone','09','delivery_address','TEST','township','INSEIN','item_price',101),null);
 end loop;
 token:=public.be_wayid_grouping_preview_v1('2026-11-29')->>'token';
 response:=public.be_wayid_grouping_reserve_v1('2026-11-29',false,token);
 if response#>>'{reserved,0,way_id}'<>'D1129-MMA-0008' or response#>>'{reserved,1,way_id}'<>'D1129-KSC-0009' or response#>>'{reserved,2,way_id}'<>'D1129-MMA-0010' then raise exception 'NO order or existing reserved serial failed';end if;
 if (select amount from public.parcels where way_id='D1129-OLD-0007')<>876543 then raise exception 'Existing finance changed';end if;
 if not exists(select 1 from public.be_warehouse_receipts_v36 where delivery_way_id='D1130-MMA-0001') then raise exception 'Existing scan changed';end if;
 -- Failed legacy confirmation leaves reservation intact; no financial write persists.
 response:=public.be_wayid_grouping_stage_v1(jsonb_build_object('pickup_id','P1201-MMA-002','parcel_sequence',1,'merchant_id','MMA','recipient_name','TEST','recipient_phone','09','delivery_address','TEST','township','INSEIN','item_price',100,'mock_fail',true),null);
 q:=(response->>'id')::uuid;
 token:=public.be_wayid_grouping_preview_v1('2026-12-01')->>'token';
 perform public.be_wayid_grouping_reserve_v1('2026-12-01',true,token);
 failed:=false; begin perform public.be_wayid_grouping_commit_v1(q); exception when others then failed:=true;end;
 if not failed or not exists(select 1 from private.be_wayid_grouping_queue_v1 where id=q and status='RESERVED') then raise exception 'Failed commit not protected';end if;
 -- A direct insertion is refused when new managed pickup has not been staged.
 failed:=false;begin insert into public.be_data_entry_parcel_details values('P1201-MMA-002',2,'D1201-MMA-0002');exception when sqlstate '55000' then failed:=true;end;
 if not failed then raise exception 'Managed legacy path bypassed';end if;
 -- Unauthorized employee cannot retrieve or create registration.
 perform set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000099',true);
 failed:=false;begin perform private.be_wayid_grouping_access_v1('P1201-MMA-002','create');exception when insufficient_privilege then failed:=true;end;
 if not failed then raise exception 'Scope check failed';end if;
 if (public.be_wayid_grouping_preview_v1('2026-11-29')->>'eligible_count')::int<>0 or jsonb_array_length(public.be_wayid_grouping_preview_v1('2026-11-29')->'reserved')<>0 then raise exception 'Unauthorized scope exposed rows';end if;
end $$;
select 'PASS: 34 grouped, 34 committed, YES/NO, cross-staff, stale token, immutable financial/receipt controls, failure atomicity, retry, access, bypass guard' as fixture_tests;
rollback;
