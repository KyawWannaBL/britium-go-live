-- Insert before 05 fixture ROLLBACK, after 06 test.
set local role authenticated;
do $test$
declare d date:=(now() at time zone 'Asia/Yangon')::date; r jsonb; x jsonb;
begin
 perform set_config('request.jwt.claim.sub','73000000-0000-4000-8000-000000000003',true);
 perform set_config('request.jwt.claims','{"sub":"73000000-0000-4000-8000-000000000003","role":"authenticated","email":"uat-cod-admin-fixture@example.invalid"}',true);
 r:=public.be_finance_portal_center();
 if not (r->>'ok')::boolean or (r->>'today_cashier_receipts')::numeric<44000 or r->>'today_revenue' is not null or r->'wallet_summary'->>'pending_amount' is not null then raise exception 'Overview source mismatch %',r;end if;
 r:=public.be_finance_live_wayplan_dashboard_v1(d,null,'RID-UAT-PHASE3',null);
 select j into x from jsonb_array_elements(r->'rows') j where j->>'wayplan_id'='UAT-COD-PHASE3-PLAN';
 if x is null or (x->>'actual_collected')::numeric<>44000 or (x->>'cash_collected')::numeric<>44000 or (x->>'unknown_receipt_count')::int<>0 then raise exception 'Live collection projection mismatch %',r;end if;
 r:=public.be_report_cod_page_v2(d,d,0);
 if not (r->>'ok')::boolean or not exists(select 1 from jsonb_array_elements(r->'rows') j where j->>'delivery_way_id'='UAT-COD-PHASE3-WAY' and j->>'settlement_status'='SETTLED') then raise exception 'Paginated COD source mismatch %',r;end if;
 perform set_config('request.jwt.claim.sub','73000000-0000-4000-8000-000000000004',true);
 perform set_config('request.jwt.claims','{"sub":"73000000-0000-4000-8000-000000000004","role":"authenticated"}',true);
 if public.be_finance_portal_center()->>'error'<>'FINANCE_REQUIRED' or public.be_finance_live_wayplan_dashboard_v1(d,null,null,null)->>'error'<>'FINANCE_REQUIRED' or public.be_report_cod_page_v2(d,d,0)->>'error'<>'FINANCE_REQUIRED' then raise exception 'Unauthorized overview source access';end if;
end $test$;
reset role;
select 'PASS: Finance Overview and live Wayplan actual receipt projections, COD pagination, missing wallet/revenue values and role denial' result;
