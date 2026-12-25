-- Extend the Phase 3 transaction rather than create persistent training records.
-- Caller inserts the block before the 05 fixture ROLLBACK.
insert into public.be_wayplan_cod_settlements(wayplan_id,delivery_way_id,rider_code,cod_expected,cod_collected,delivered_at,metadata)
values('UAT-COD-PHASE3-PLAN','UAT-DASH-PHASE4-UNKNOWN','RID-UAT-UNKNOWN',12000,0,now(),'{}');
set local role authenticated;
do $test$
declare d date:=(now() at time zone 'Asia/Yangon')::date; r jsonb; rowj jsonb;
begin
 perform set_config('request.jwt.claim.sub','73000000-0000-4000-8000-000000000003',true);
 perform set_config('request.jwt.claims','{"sub":"73000000-0000-4000-8000-000000000003","role":"authenticated","email":"uat-cod-admin-fixture@example.invalid"}',true);
 r:=public.be_dashboard_settlement_reconciliation_v1();
 if not (r->>'ok')::boolean or (r->'cod'->>'settled')::int<1 or (r->'cod'->>'pending')::int<1 or (r->'cod'->>'total')::int<>(r->'cod'->>'settled')::int+(r->'cod'->>'pending')::int+(r->'cod'->>'other')::int then raise exception 'Dashboard status mismatch: %',r;end if;
 r:=public.be_role_dashboard_v1();
 if not (r->>'ok')::boolean or not (r->'finance'?'settlement_rows') then raise exception 'Dashboard finance missing: %',r;end if;
 r:=public.be_finance_collection_totals_v215(d,d,'PERSON');
 select v into rowj from jsonb_array_elements(r->'rows') v where v->>'collector_code'='RID-UAT-PHASE3';
 if rowj is null or (rowj->>'cash_collected')::numeric<>44000 or (rowj->>'confirmed_total')::numeric<>44000 or (rowj->>'unknown_count')::int<>0 then raise exception 'Verified receipt group missing: %',r;end if;
 select v into rowj from jsonb_array_elements(r->'rows') v where v->>'collector_code'='RID-UAT-UNKNOWN';
 if rowj is null or (rowj->>'unknown_count')::int<>1 or (rowj->>'confirmed_total')::numeric<>0 then raise exception 'Missing field proof converted to actual collection: %',r;end if;
 r:=public.be_finance_collection_totals_v215(d,d,'VAN');
 if not (r->>'ok')::boolean or jsonb_array_length(r->'rows')=0 then raise exception 'Van grouping failed: %',r;end if;
 if (public.be_finance_collection_totals_v215(d,d-1,'PERSON')->>'error') <> 'INVALID_DATE_RANGE' then raise exception 'Date validation failed';end if;
 perform set_config('request.jwt.claim.sub','73000000-0000-4000-8000-000000000004',true);
 perform set_config('request.jwt.claims','{"sub":"73000000-0000-4000-8000-000000000004","role":"authenticated","email":"uat-cod-outsider-fixture@example.invalid"}',true);
 begin perform public.be_dashboard_settlement_reconciliation_v1();raise exception 'Outsider dashboard read accepted';exception when insufficient_privilege then null;end;
 if public.be_finance_collection_totals_v215(d,d,'PERSON')->>'error'<>'FINANCE_REQUIRED' then raise exception 'Unauthorized collection read';end if;
end $test$;
reset role;
select 'PASS: dashboard finance source projections, reconciliation totals, verified cash, unknown receipt distinction, van grouping and role denial' result;
