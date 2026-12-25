-- Isolated UAT only. Read-only, scoped to approved Finance seats.
create function public.be_report_cod_page_v2(p_from date default null,p_to date default null,p_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare rows jsonb; n int;
begin
 if not private.be_uat_cashier_access_v1(false,false) then return jsonb_build_object('ok',false,'error','FINANCE_REQUIRED');end if;
 if p_from>p_to or coalesce(p_offset,0)<0 then return jsonb_build_object('ok',false,'error','INVALID_RANGE');end if;
 select count(*) into n from public.be_wayplan_cod_settlements w where (p_from is null or (w.delivered_at at time zone 'Asia/Yangon')::date>=p_from) and (p_to is null or (w.delivered_at at time zone 'Asia/Yangon')::date<=p_to);
 select coalesce(jsonb_agg(to_jsonb(x) order by x.delivered_at desc nulls last,x.id),'[]') into rows
 from (select w.*,d.driver_code,d.driver_name,d.helper_code,d.helper_name
 from public.be_wayplan_cod_settlements w
 left join lateral (select max(p.driver_code) driver_code,max(p.driver_name) driver_name,max(p.helper_code) helper_code,max(p.helper_name) helper_name from public.be_wayplan_dispatches p where p.wayplan_id=w.wayplan_id having count(*)=1) d on true
 where (p_from is null or (w.delivered_at at time zone 'Asia/Yangon')::date>=p_from)
 and (p_to is null or (w.delivered_at at time zone 'Asia/Yangon')::date<=p_to)
 order by w.delivered_at desc nulls last,w.id offset coalesce(p_offset,0) limit 200) x;
 return jsonb_build_object('ok',true,'total',n,'rows',rows);
end $$;
revoke all on function public.be_report_cod_page_v2(date,date,integer) from public,anon,authenticated;
grant execute on function public.be_report_cod_page_v2(date,date,integer) to authenticated;

create function public.be_finance_portal_center()
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare v_rows jsonb; s jsonb; today date:=(now() at time zone 'Asia/Yangon')::date; receipt_total numeric;
begin
 if not private.be_uat_cashier_access_v1(false,false) then return jsonb_build_object('ok',false,'error','FINANCE_REQUIRED');end if;
 v_rows:=public.be_report_cod_page_v2(null,null,0);
 select jsonb_build_object('total_expected',coalesce(sum(cod_expected),0),
 'total_collected',coalesce(sum(cod_collected) filter(where settlement_status='SETTLED'),0),
 'settled',coalesce(sum(cod_collected) filter(where settlement_status='SETTLED'),0),
 'pending_settlement',null,'delivered_cod_count',count(*),
 'pending_count',count(*) filter(where settlement_status<>'SETTLED'))
 into s from public.be_wayplan_cod_settlements;
 select coalesce(sum(cashier_actual_mmk),0) into receipt_total from public.be_finance_cashier_way_receipts_v1 where work_date=today;
 return jsonb_build_object('ok',true,'source','UAT_CASHIER_AND_COD_REGISTER',
 'today_revenue',null,'today_cashier_receipts',receipt_total,'pending_cod_collection',null,
 'settlement_queue',s->'pending_count','finance_summary',s,'cod_rows',v_rows->'rows',
 'wallet_summary',jsonb_build_object('pending_amount',null,'available',false),
 'control_summary',null);
end $$;
revoke all on function public.be_finance_portal_center() from public,anon,authenticated;
grant execute on function public.be_finance_portal_center() to authenticated;

create function public.be_finance_live_wayplan_dashboard_v1(p_work_date date default null,p_vehicle text default null,p_worker text default null,p_status text default null)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare d date:=coalesce(p_work_date,(now() at time zone 'Asia/Yangon')::date); rows jsonb;
begin
 if not private.be_uat_cashier_access_v1(false,false) then return jsonb_build_object('ok',false,'error','FINANCE_REQUIRED');end if;
 select coalesce(jsonb_agg(to_jsonb(x) order by x.vehicle_plate,x.wayplan_id),'[]') into rows
 from (
 select w.wayplan_id,coalesce(nullif(w.vehicle_code,''),nullif(w.vehicle_name,''),'UNASSIGNED') vehicle_plate,
 w.vehicle_name,w.driver_code,w.driver_name,w.rider_code,w.rider_name,w.helper_code,w.helper_name,
 count(*)::int total_ways,
 case when count(s.cod_amount)=count(*) then sum(s.cod_amount) end opening_cod_amount,
 count(*) filter(where upper(coalesce(s.stop_status,s.rider_status,s.dispatch_status,'')) in ('DELIVERED','COMPLETED'))::int dropped_ways,
 count(*) filter(where upper(coalesce(s.stop_status,s.rider_status,s.dispatch_status,'')) in ('FAILED_DELIVERY','DELIVERY_FAILED','ATTEMPTED_FAILED','RETURN_TO_WAREHOUSE','RTO'))::int failed_ways,
 count(*) filter(where upper(coalesce(s.stop_status,s.rider_status,s.dispatch_status,'')) not in ('DELIVERED','COMPLETED','FAILED_DELIVERY','DELIVERY_FAILED','ATTEMPTED_FAILED','RETURN_TO_WAREHOUSE','RTO','CANCELLED'))::int remaining_ways,
 coalesce(sum(c.amount) filter(where c.method='CASH'),0) cash_collected,
 coalesce(sum(c.amount) filter(where c.method in ('QR','BANK_TRANSFER','MOBILE_WALLET','MOBILE_BANKING','KBZ_PAY','WAVE_PAY','AYA_PAY','CB_PAY')),0) mobile_banking_collected,
 coalesce(sum(c.amount),0) actual_collected,
 count(*) filter(where upper(coalesce(s.stop_status,s.rider_status,s.dispatch_status,'')) in ('DELIVERED','COMPLETED') and c.amount is null)::int unknown_receipt_count,
 upper(coalesce(w.wayplan_status,'UNKNOWN')) wayplan_status,max(s.updated_at) last_activity_at
 from public.be_wayplan_dispatches w join public.be_wayplan_dispatch_stops s using(wayplan_id)
 left join lateral (select sum(r.cashier_actual_mmk) amount,min(upper(r.payment_method)) method from public.be_finance_cashier_way_receipts_v1 r
 where r.wayplan_id=s.wayplan_id and r.delivery_way_id=s.delivery_way_id and r.work_date=d
 and (select count(*) from public.be_wayplan_dispatch_stops z where z.delivery_way_id=s.delivery_way_id and z.wayplan_id=s.wayplan_id)=1
 having count(*)=1) c on true
 where ((coalesce(w.dispatched_at,w.planned_at,w.created_at) at time zone 'Asia/Yangon')::date=d
 or exists(select 1 from public.be_wayplan_dispatch_stops z where z.wayplan_id=w.wayplan_id and (z.delivered_at at time zone 'Asia/Yangon')::date=d)
 or exists(select 1 from public.be_finance_cashier_way_receipts_v1 r where r.wayplan_id=w.wayplan_id and r.work_date=d))
 and (nullif(btrim(p_vehicle),'') is null or coalesce(w.vehicle_code,w.vehicle_name,'') ilike '%'||p_vehicle||'%')
 and (nullif(btrim(p_worker),'') is null or concat_ws(' ',w.driver_code,w.driver_name,w.rider_code,w.rider_name,w.helper_code,w.helper_name) ilike '%'||p_worker||'%')
 and (nullif(btrim(p_status),'') is null or upper(w.wayplan_status)=upper(p_status))
 group by w.wayplan_id,w.vehicle_code,w.vehicle_name,w.driver_code,w.driver_name,w.rider_code,w.rider_name,w.helper_code,w.helper_name,w.wayplan_status
 ) x;
 return jsonb_build_object('ok',true,'work_date',d,'rows',rows,'source','UAT_CASHIER_RECEIPTS_ONLY');
end $$;
revoke all on function public.be_finance_live_wayplan_dashboard_v1(date,text,text,text) from public,anon,authenticated;
grant execute on function public.be_finance_live_wayplan_dashboard_v1(date,text,text,text) to authenticated;
