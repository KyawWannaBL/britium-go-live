do $test$
declare
 sa uuid; cs uuid; rider uuid; uid uuid; site text; provider text; branch text; merchant text; plan text:='UAT-PROVIDER-'||gen_random_uuid()::text;
 w1 text:='UAT-PRV-'||upper(gen_random_uuid()::text);w2 text:='UAT-PRV-'||upper(gen_random_uuid()::text);w3 text:='UAT-PRV-'||upper(gen_random_uuid()::text);oldw text:='UAT-PRV-'||upper(gen_random_uuid()::text);
 pickup text:='UAT-PROVIDER-'||gen_random_uuid()::text; r jsonb; l jsonb; rows jsonb; b jsonb; j uuid; d date:=(now()at time zone 'Asia/Yangon')::date; ar uuid; ap uuid; cash uuid; payload jsonb; badpayload jsonb;
begin
 select auth_user_id into sa from public.be_user_account_registry where role='super-admin' and active and auth_user_id is not null and coalesce(must_change_password,false)=false limit 1;
 select auth_user_id into cs from public.be_user_account_registry where role='customer-service' and active and auth_user_id is not null limit 1;
 select auth_user_id into rider from public.be_user_account_registry where role='rider' and active and auth_user_id is not null limit 1;
 select provider_code,origin_branch_code,location_code into provider,branch,site from public.be_provider_handover_sites_v1 where active and verified_at is not null and verified_by is not null limit 1;
 select merchant_code into merchant from public.be_merchant_master limit 1;
 if sa is null or cs is null or rider is null or site is null then raise exception 'UAT role/site fixture unavailable';end if;
 perform set_config('request.jwt.claim.sub',sa::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',sa,'role','authenticated')::text,true);
 -- Synthetic-only evidence fixtures; all changes rolled back by deliberate sentinel.
 insert into public.be_data_entry_parcel_details(pickup_id,parcel_sequence,delivery_way_id,parcel_status,warehouse_status,way_management_status,environment,merchant_id,township,region_state,cod_amount,delivery_route_mode,location_required,financial_quote)
 values(pickup,1,w1,'REGISTERED','WAREHOUSE_READY','READY_FOR_WAYPLAN','UAT',merchant,'UAT township','Other',12000,'ROYAL_EXPRESS',false,jsonb_build_object('service_provider_code',provider)),
 (pickup,2,w2,'REGISTERED','WAREHOUSE_READY','READY_FOR_WAYPLAN','UAT',merchant,'UAT township','Other',14000,'ROYAL_EXPRESS',false,jsonb_build_object('service_provider_code',provider)),
 (pickup,3,w3,'REGISTERED','WAREHOUSE_READY','READY_FOR_WAYPLAN','UAT',merchant,'UAT township','Other',9000,'THIRD_PARTY_TRANSFER',false,jsonb_build_object('service_provider_code','A WERE TAW DELIVERY SERVICE')),
 (pickup,4,oldw,'REGISTERED','WAREHOUSE_READY','READY_FOR_WAYPLAN',null,merchant,'UAT township','Other',1000,'ROYAL_EXPRESS',false,jsonb_build_object('service_provider_code',provider));
 r:=public.be_report_partner_page_v4(d,d,0,pickup,'ALL',false,'registered');
 -- The canonical report and preview must include the same provider scope, even unscheduled AWT.
 r:=public.be_report_partner_page_v4(d,d,0,'UAT-PRV-','ALL',false,'registered');
 if (r->>'total')::int<>3 then raise exception 'Canonical report expected 3 rows found %',r->>'total';end if;
 r:=public.be_cs_thirdparty_reconcile_preview_v2(array[w1,w2,w3,oldw]);
 if jsonb_array_length(r->'rows')<>3 then raise exception 'Scope/reconcile mismatch %',r;end if;
 if (select count(*) from jsonb_array_elements(r->'rows') x where x->>'delivery_way_id'=w3)<>1 then raise exception 'Unscheduled third party omitted';end if;
 -- Synthetic reference mismatch and duplicate in the same isolated transaction.
 execute format('create or replace view private.be_partner_inventory_source_v4 as select %L::text way_id,12000::numeric cod_amount,%L::text township union all select %L::text,13000::numeric,%L::text',w1,'UAT township',w1,'UAT township');
 r:=public.be_cs_thirdparty_reconcile_preview_v2(array[w1,w2,w3]);
 if not exists(select 1 from jsonb_array_elements(r->'rows') x where x->>'delivery_way_id'=w1 and x->>'inventory_amount_conflict'='true' and x->>'duplicate_inventory_way'='true') then raise exception 'Reference mismatch not flagged';end if;
 execute 'create or replace view private.be_partner_inventory_source_v4 as select null::text way_id,null::numeric cod_amount,null::text township where false';
 -- Source failure / missing custody must not confirm delivered.
 r:=public.be_cs_thirdparty_confirm_v1(w3,'A WERE TAW DELIVERY SERVICE','DELIVERED',null,'Synthetic verified notes','UAT proof',0);
 if r->>'ok'<>'false' then raise exception 'Unverified custody confirmed';end if;
 -- Actual transfer, release, dispatch on the approved UAT location.
 update public.be_provider_transfer_release_control_v1 set custody_enabled=true,approved_by=sa,approved_at=now(),last_approval_evidence='Synthetic rollback-only UAT confirmation test' where control_key='PROVIDER_TRANSFER_V1';
 insert into public.be_wayplan_dispatches(wayplan_id,branch_code,wayplan_status,metadata)
 values(plan,branch,'DISPATCHED',jsonb_build_object('plan_type','THIRD_PARTY_PROVIDER_TRANSFER','provider_code',provider,'handover_location_code',site));
 insert into public.be_wayplan_membership_v40(wayplan_id,delivery_way_id,pickup_id,membership_status) values(plan,w1,pickup,'DISPATCHED'),(plan,w2,pickup,'DISPATCHED');
 insert into public.be_wayplan_review_v43(wayplan_id,review_status) values(plan,'DISPATCH_READY');
 l:=public.be_provider_custody_lookup_v2(w1);
 if l->>'ok'<>'true' or l->>'ready'<>'false' or l->>'wayplan_id'<>plan or l->>'provider_code'<>provider or l->>'site_code'<>site then raise exception 'Lookup mismatch before scan %',l;end if;
 insert into public.be_dispatch_scans_v39(delivery_way_id,pickup_id,parcel_sequence,wayplan_code,scan_status,scanned_at) values(w1,pickup,1,plan,'SCANNED',now()),(w2,pickup,2,plan,'SCANNED',now());
 l:=public.be_provider_custody_lookup_v2(w1);if l->>'ready'<>'true' then raise exception 'Lookup not ready %',l;end if;
 payload:=jsonb_build_array(jsonb_build_object('way_id',w1,'wayplan_id',plan,'provider_code',provider,'site_code',site,'manifest','UAT manifest','receiver','UAT receiver','receipt','UAT signed receipt','proof','UAT proof ref'),jsonb_build_object('way_id',w2,'wayplan_id',plan,'provider_code',provider,'site_code',site,'manifest','UAT manifest','receiver','UAT receiver','receipt','UAT signed receipt','proof','UAT proof ref'));
 badpayload:=jsonb_set(payload,'{1,receipt}','""');
 begin perform public.be_provider_custody_bulk_v2(badpayload);raise exception 'Expected failure not received' using errcode='P0555';exception when others then if sqlstate='P0555' then raise;end if;end;
 if exists(select 1 from public.be_provider_transfer_custody_v1 where delivery_way_id in(w1,w2)) then raise exception 'Partial custody persisted';end if;
 r:=public.be_provider_custody_bulk_v2(payload);if r->>'confirmed'<>'2' or r->>'settlement_posted'<>'false' then raise exception 'Custody batch failed %',r;end if;
 if (select count(*) from public.be_provider_transfer_custody_v1 where delivery_way_id in(w1,w2))<>2 then raise exception 'Missing custody events';end if;
 -- CS must use independent evidence and exact provider and revision; rider denied.
 perform set_config('request.jwt.claim.sub',rider::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',rider,'role','authenticated')::text,true);
 begin perform public.be_report_partner_page_v4(d,d,0,'UAT-PRV-','ALL',false,'registered');raise exception 'Rider report access unexpectedly allowed' using errcode='P0555';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',cs::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',cs,'role','authenticated')::text,true);
 r:=public.be_cs_thirdparty_confirm_v1(w1,'BRITIUM','DELIVERED',null,'Synthetic independent verification','UAT evidence',0);
 if r->>'error'<>'SOURCE_PROVIDER_MISMATCH' then raise exception 'Wrong provider accepted %',r;end if;
 payload:=jsonb_build_array(jsonb_build_object('way_id',w1,'provider',provider,'outcome','DELIVERED','reason','','note','UAT independent verification','evidence','UAT signed POD','revision',0),jsonb_build_object('way_id',w2,'provider',provider,'outcome','RTO','reason','RTO_REQUESTED','note','UAT independent verification','evidence','UAT carrier return proof','revision',0));
 badpayload:=jsonb_set(payload,'{1,revision}','99');
 begin perform public.be_cs_thirdparty_confirm_bulk_v2(badpayload);raise exception 'Expected rejection not received' using errcode='P0555';exception when others then if sqlstate='P0555' then raise;end if;end;
 if exists(select 1 from public.be_thirdparty_cs_current_v1 where delivery_way_id in(w1,w2)) then raise exception 'Partial CS confirmation persisted';end if;
 r:=public.be_cs_thirdparty_confirm_bulk_v2(payload);if r->>'confirmed'<>'2' or r->>'settlement_posted'<>'false' then raise exception 'CS bulk failed %',r;end if;
 if (select count(*) from public.be_thirdparty_finance_review_v1 where delivery_way_id in(w1,w2) and not actual_settlement_posted)<>2 then raise exception 'Missing Finance review / settlement flag';end if;
 if exists(select 1 from public.be_data_entry_parcel_details where delivery_way_id in(w1,w2) and parcel_status<>'REGISTERED') then raise exception 'Unexpected parcel status mutation';end if;
 if exists(select 1 from public.be_journal_entries) then raise exception 'Custody or CS posted ledger';end if;
 -- Ledger source: balanced synthetic journal including existing receivable/payable plus cash accounts.
 perform set_config('request.jwt.claim.sub',sa::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',sa,'role','authenticated')::text,true);
 select id into ar from public.be_chart_of_accounts where account_code='113005';
 select id into ap from public.be_chart_of_accounts where account_code='211005';
 select id into cash from public.be_chart_of_accounts where account_code='111001';
 insert into public.be_journal_entries(journal_number,accounting_date,status,currency_code,description) values('UAT-PRV-'||gen_random_uuid()::text,d,'POSTED','MMK','Synthetic balanced lookup test') returning id into j;
 insert into public.be_journal_lines(journal_id,account_id,sequence_no,debit_amount,credit_amount) values(j,ar,1,12000,0),(j,cash,2,3000,0),(j,ap,3,0,15000);
 r:=public.be_accounting_periodic_report_v2(d,d);
 if r->>'ok'<>'true' or (r->'receivables_payables'->>'accounts_receivable_closing')::numeric<>12000 or (r->'receivables_payables'->>'accounts_payable_closing')::numeric<>15000 or (r->'cash_flow'->>'inflows')::numeric<>3000 or (r->'cash_flow'->>'posted_lines')::int<>1 then raise exception 'Account report values incorrect %',r;end if;
 r:=public.be_accounting_periodic_report_v2(d-1,d-1);
 if (r->'cash_flow'->>'posted_lines')::int<>0 or (r->'cash_flow'->>'net_movement')::numeric<>0 then raise exception 'Cash zero period wrong';end if;
 raise exception 'PASS_UAT_PARTNER_REPORTS: unified scope; source lookup; atomic custody, atomic CS with evidence/role/revision guards; Finance review not posting; posted ledger and zero activity; all rolled back';
end $test$;
