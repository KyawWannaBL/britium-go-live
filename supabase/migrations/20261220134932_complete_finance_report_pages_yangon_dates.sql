
create function private.be_report_partner_page_v2(p_from date,p_to date,p_offset integer,p_search text,p_outcome text,p_undated boolean) returns jsonb language plpgsql security definer set search_path='' as $report$

declare v_role text;v_rows jsonb;v_total int;
begin
 if auth.uid() is null or not has_function_privilege('authenticated','public.be_cs_thirdparty_queue_v1(text,text,integer)','EXECUTE') then raise exception 'Authentication required'; end if;
 if p_from>p_to or p_offset<0 or p_offset is null then raise exception 'Invalid report range'; end if;
 if auth.uid() is null then return jsonb_build_object('ok',false,'error','AUTH_REQUIRED');end if;
 v_role:=lower(replace(coalesce(public.be_current_role(),''),'-','_'));
 if v_role not in ('customer_service','cs','support','superadmin','super_admin','admin','operation_manager','finance','finance_manager','accountant')
 then return jsonb_build_object('ok',false,'error','CS_OR_FINANCE_ROLE_REQUIRED');end if;
 if upper(coalesce(p_outcome,'ALL')) <> 'ALL' and upper(p_outcome) not in ('UNCONFIRMED','DELIVERED','RTO','FAILED','POSTPONED','NO_ATTEMPT','UNREACHABLE','REFUSED','ADDRESS_ISSUE','LOST','DAMAGED','HANDED_TO_PARTNER','OTHER')
 then return jsonb_build_object('ok',false,'error','INVALID_OUTCOME');end if;
 with source as (
 select eligible.delivery_way_id,
   max(eligible.scheduled_on) last_schedule_date,
   sum(eligible.schedule_occurrences)::bigint schedule_occurrences
 from (
  select sch.delivery_way_id,max(sch.scheduled_on) scheduled_on,count(*)::bigint schedule_occurrences
  from private.be_thirdparty_schedule_way_rows_v1 sch
  where sch.scheduled_on >= (public.be_golive_live_cutoff_v1() at time zone 'Asia/Yangon')::date
    and private.be_current_operational_way_v1(sch.delivery_way_id)
  group by sch.delivery_way_id
  union all
  select p.delivery_way_id,null::date as scheduled_on,0::bigint schedule_occurrences
  from public.be_data_entry_parcel_details p
  where p.delivery_route_mode='ROYAL_EXPRESS'
    and private.be_current_operational_way_v1(p.delivery_way_id)
  group by p.delivery_way_id
 ) eligible
 group by eligible.delivery_way_id
), info as (
 select s.delivery_way_id,s.last_schedule_date,s.schedule_occurrences,
  coalesce(nullif(p.merchant_id,''),mm.merchant_code) merchant_code,
  mm.merchant_name,p.recipient_name,timezone('Asia/Yangon',p.created_at)::date AS registered_date,
  p.parcel_status system_parcel_status,p.cod_amount system_cod_amount,
  coalesce(c.outcome,'UNCONFIRMED') cs_outcome,c.reason_code,c.provider_code,
  c.notes,c.evidence_ref,c.updated_at confirmation_at,coalesce(c.revision,0) revision,
  f.finance_review_status,f.verified_cash_received_mmk,f.actual_settlement_posted,
  case when ps.delivery_way_id is null then 'NOT_CONFIRMED' when ps.cs_revision=coalesce(c.revision,0) then 'CONFIRMED' else 'REVIEW_AFTER_CS_CHANGE' end provider_settlement_status,
  ps.confirmed_at provider_settlement_confirmed_at,
  (nullif(p.merchant_id,'') is not null and p.merchant_id <> split_part(s.delivery_way_id,'-',2)) merchant_prefix_conflict
 from source s
 left join public.be_data_entry_parcel_details p on p.delivery_way_id=s.delivery_way_id
 left join public.be_merchant_master mm on mm.merchant_code=coalesce(nullif(p.merchant_id,''),split_part(s.delivery_way_id,'-',2))
 left join public.be_thirdparty_cs_current_v1 c on c.delivery_way_id=s.delivery_way_id
 left join public.be_thirdparty_finance_review_v1 f on f.delivery_way_id=s.delivery_way_id
 left join private.be_third_party_way_settlements ps on ps.delivery_way_id=s.delivery_way_id
 )
, matches as materialized (
 select * from info  where (nullif(btrim(coalesce(p_search,'')),'') is null or delivery_way_id ilike '%'||p_search||'%' or merchant_name ilike '%'||p_search||'%' or upper(btrim(p_search)) = ANY(private.be_verified_manual_way_ids(delivery_way_id)))
 and (upper(coalesce(p_outcome,'ALL'))='ALL' or cs_outcome=upper(p_outcome))

 and (p_from is null or last_schedule_date>=p_from) and (p_to is null or last_schedule_date<=p_to) and (p_undated or last_schedule_date is not null)
 ), page as (
 select * from matches order by confirmation_at desc nulls last,last_schedule_date desc nulls last,registered_date desc nulls last,delivery_way_id limit 300 offset p_offset
 )
 select (select count(*) from matches),coalesce(jsonb_agg(to_jsonb(i)||jsonb_build_object('manual_way_ids',private.be_verified_manual_way_ids(i.delivery_way_id)) order by i.confirmation_at desc nulls last,i.last_schedule_date desc nulls last,i.registered_date desc nulls last,i.delivery_way_id),'[]') into v_total,v_rows from page i;
 return jsonb_build_object('ok',true,'total',v_total,'rows',v_rows);
end;
$report$;
create function public.be_report_partner_page_v2(p_from date,p_to date,p_offset integer,p_search text,p_outcome text,p_undated boolean) returns jsonb language sql security invoker set search_path='' as $api$
 select private.be_report_partner_page_v2(p_from,p_to,p_offset,p_search,p_outcome,p_undated)
$api$;
revoke all on function private.be_report_partner_page_v2(date,date,integer,text,text,boolean), public.be_report_partner_page_v2(date,date,integer,text,text,boolean) from public,anon;
grant execute on function private.be_report_partner_page_v2(date,date,integer,text,text,boolean), public.be_report_partner_page_v2(date,date,integer,text,text,boolean) to authenticated,service_role;

create function private.be_report_ground_page_v2(p_from date,p_to date,p_offset integer) returns jsonb language plpgsql security definer set search_path='' as $report$

declare v_rows jsonb;v_role text;
begin
 if auth.uid() is null or not has_function_privilege('authenticated','public.be_finance_ground_reconciliation_queue_v1(integer)','EXECUTE') then raise exception 'Authentication required'; end if;
 if p_from>p_to or p_offset<0 or p_offset is null then raise exception 'Invalid report range'; end if;
 if auth.uid() is null then return jsonb_build_object('ok',false,'error','AUTH_REQUIRED'); end if;
 v_role:=lower(coalesce(public.be_current_role(),''));
 if v_role not in ('finance','finance_manager','accountant','superadmin','super_admin') then
   return jsonb_build_object('ok',false,'error','FINANCE_REQUIRED');
 end if;
 with matches as materialized (
   select m.sheet_date,m.delivery_way_id,m.final_cod_mmk as reported_final_cod,
     m.cash_mmk as reported_cash,m.kpay_mmk as reported_kpay,
     m.source_sheet,m.source_row,
     case when m.final_cod_mmk is null then 'MISSING_COD'
       when coalesce(m.cash_mmk,0)+coalesce(m.kpay_mmk,0)<>m.final_cod_mmk then 'SPLIT_MISMATCH'
       when w.delivery_way_id is null then 'WAY_ID_NOT_MATCHED'
       when w.metadata->>'reconciliation_review_state'='REVIEW_HOLD' then 'REVIEW_HOLD'
       else 'PENDING_FINANCE_VERIFICATION' end as review_state,
     w.cod_collected as ledger_recorded_cod,w.settlement_status as ledger_settlement_status
   from private.be_oct2026_external_settlement_manifest m
   left join lateral (
      select delivery_way_id,cod_collected,settlement_status,metadata
      from public.be_wayplan_cod_settlements s
      where s.delivery_way_id=m.delivery_way_id order by s.created_at desc limit 1
   ) w on true
   where private.be_current_operational_way_v1(m.delivery_way_id)
 and (p_from is null or m.sheet_date>=p_from) and (p_to is null or m.sheet_date<=p_to)
 ), page as (select * from matches order by sheet_date,delivery_way_id,source_sheet,source_row limit 500 offset p_offset)
 select jsonb_build_object('ok',true,'total',(select count(*) from matches),'rows',coalesce(jsonb_agg(to_jsonb(x) order by sheet_date,delivery_way_id,source_sheet,source_row),'[]')) into v_rows from page x;
 return v_rows;
end;
$report$;
create function public.be_report_ground_page_v2(p_from date,p_to date,p_offset integer) returns jsonb language sql security invoker set search_path='' as $api$
 select private.be_report_ground_page_v2(p_from,p_to,p_offset)
$api$;
revoke all on function private.be_report_ground_page_v2(date,date,integer), public.be_report_ground_page_v2(date,date,integer) from public,anon;
grant execute on function private.be_report_ground_page_v2(date,date,integer), public.be_report_ground_page_v2(date,date,integer) to authenticated,service_role;

create function private.be_report_cod_page_v2(p_from date,p_to date,p_offset integer) returns jsonb language plpgsql security definer set search_path='' as $report$
declare v_rows jsonb; v_holds jsonb:='[]';
begin
 if auth.uid() is null or not has_function_privilege('authenticated','public.be_finance_wayplan_cod_center_v92(integer)','EXECUTE') then raise exception 'Authentication required'; end if;
 if p_from>p_to or p_offset<0 or p_offset is null then raise exception 'Invalid report range'; end if;
 with matches as materialized (
 select w.*,
  coalesce(nullif(w.metadata->>'driver_code',''),p.driver_code) driver_code,
  coalesce(nullif(w.metadata->>'driver_name',''),p.driver_name) driver_name,
  coalesce(nullif(w.metadata->>'helper_code',''),p.helper_code) helper_code,
  coalesce(nullif(w.metadata->>'helper_name',''),p.helper_name) helper_name
 from public.be_wayplan_cod_settlements w left join public.be_wayplan_dispatches p using(wayplan_id)

 where (p_from is null or (case when w.settlement_status='SETTLED' then w.settled_at else w.delivered_at end at time zone 'Asia/Yangon')::date>=p_from) and (p_to is null or (case when w.settlement_status='SETTLED' then w.settled_at else w.delivered_at end at time zone 'Asia/Yangon')::date<=p_to)
 ), page as (select * from matches order by delivered_at desc nulls last,created_at desc,id limit 500 offset p_offset)
 select jsonb_build_object('ok',true,'total',(select count(*) from matches),'rows',coalesce(jsonb_agg(to_jsonb(x) order by delivered_at desc nulls last,created_at desc,id),'[]')) into v_rows from page x;
 if p_offset=0 then
 select coalesce(jsonb_agg(to_jsonb(x) order by updated_at desc,delivery_way_id),'[]') into v_holds from (
 
    select
      f.delivery_way_id,f.pickup_id,f.expected_cod,f.reported_collected,
      f.rider_remittance,f.settled_amount,f.settlement_status,f.variance_type,
      f.variance_amount,f.hold_code,f.hold_note,f.held_by,f.held_at,
      f.rider_code,f.driver_code,f.created_at,f.updated_at,f.metadata
    from public.be_finance_cod_settlements_v48 f
    where upper(coalesce(f.settlement_status,''))='HOLD_EXCEPTION'

 and (p_from is null or (f.held_at at time zone 'Asia/Yangon')::date>=p_from) and (p_to is null or (f.held_at at time zone 'Asia/Yangon')::date<=p_to)
 ) x; end if;
 return v_rows||jsonb_build_object('exception_holds',v_holds);
end;
$report$;
create function public.be_report_cod_page_v2(p_from date,p_to date,p_offset integer) returns jsonb language sql security invoker set search_path='' as $api$
 select private.be_report_cod_page_v2(p_from,p_to,p_offset)
$api$;
revoke all on function private.be_report_cod_page_v2(date,date,integer), public.be_report_cod_page_v2(date,date,integer) from public,anon;
grant execute on function private.be_report_cod_page_v2(date,date,integer), public.be_report_cod_page_v2(date,date,integer) to authenticated,service_role;

create function private.be_report_merchant_page_v2(p_from date,p_to date,p_offset integer,p_merchant_id text,p_search text) returns jsonb language plpgsql security definer set search_path='' as $report$

declare
  v_total bigint;
  v_role text;
  v_actor_merchant text;
  v_merchant text;
  v_internal boolean;
  v_rows jsonb;
  v_batches jsonb;
  v_payments jsonb;
  v_exceptions jsonb;
  v_disputes jsonb;
  v_audit jsonb;
  v_kpis jsonb;
  v_search text := lower(btrim(coalesce(p_search, '')));
begin
 if auth.uid() is null or not has_function_privilege('authenticated','public.be_finance_settlement_snapshot_v3(text,text,integer)','EXECUTE') then raise exception 'Authentication required'; end if;
 if p_from>p_to or p_offset<0 or p_offset is null then raise exception 'Invalid report range'; end if;
  if auth.uid() is null then
    raise exception 'Authentication is required';
  end if;

  select a.access_role, a.merchant_id into v_role, v_actor_merchant
  from public.be_finance_actor_access_v3() a;

  v_internal := upper(coalesce(v_role, '')) in (
    'FINANCE_CREATOR','FINANCE_REVIEWER','FINANCE_APPROVER',
    'PAYMENT_OFFICER','FINANCE_ADMIN','FINANCE','FINANCE_MANAGER',
    'ACCOUNTS','ADMIN','SUPERADMIN'
  );

  if not v_internal then
    v_merchant := v_actor_merchant;
    if v_merchant is null then
      raise exception 'Merchant ownership is not configured for this user';
    end if;
  else
    v_merchant := nullif(btrim(p_merchant_id), '');
  end if;

  with matches as materialized (
 select q.*,(case when q.financial_settled_at is not null or b.paid_at is not null or q.settlement_state in ('SETTLED','PAID','FULLY_PAID') then coalesce(q.financial_settled_at,b.paid_at) else q.calculated_at end at time zone 'Asia/Yangon')::date report_date
 from public.be_v_finance_merchant_settlement_queue_v2 q
    left join public.be_finance_settlement_batch_items_v3 bi
      on bi.parcel_id = q.parcel_id and bi.active
    left join public.be_finance_settlement_batches_v3 b
      on b.id = bi.batch_id
    left join public.be_finance_settlement_parcel_control_v3 c
      on c.parcel_id = q.parcel_id
    where (v_merchant is null or q.merchant_id = v_merchant)
      and (
        v_search = '' or
        lower(coalesce(q.delivery_way_id, '')) like '%' || v_search || '%' or
        lower(coalesce(q.merchant_name, '')) like '%' || v_search || '%' or
        lower(coalesce(q.merchant_id, '')) like '%' || v_search || '%' or
        lower(coalesce(q.recipient_name, '')) like '%' || v_search || '%' or
        lower(coalesce(b.batch_number, '')) like '%' || v_search || '%'
      )

 and (p_from is null or (case when q.financial_settled_at is not null or b.paid_at is not null or q.settlement_state in ('SETTLED','PAID','FULLY_PAID') then coalesce(q.financial_settled_at,b.paid_at) else q.calculated_at end at time zone 'Asia/Yangon')::date>=p_from) and (p_to is null or (case when q.financial_settled_at is not null or b.paid_at is not null or q.settlement_state in ('SETTLED','PAID','FULLY_PAID') then coalesce(q.financial_settled_at,b.paid_at) else q.calculated_at end at time zone 'Asia/Yangon')::date<=p_to)
 ), page as (select * from matches order by report_date desc nulls last,parcel_id limit 750 offset p_offset),
queue as (
    select
      q.*,

      case

        when private.be_merchant_settlement_open_return(q.delivery_way_id)
          then to_jsonb(q)||jsonb_build_object('status','RETURN_SCANNED')
        when upper(btrim(coalesce(q.status, ''))) <> 'REGISTERED' then to_jsonb(q)
        else to_jsonb(q) || jsonb_build_object('status', coalesce(
          (select case
             when upper(btrim(coalesce(d.parcel_status, ''))) in ('RTO', 'RETURN_SCANNED', 'RETURNED_FOR_REATTEMPT') then d.parcel_status
             when upper(btrim(coalesce(d.parcel_status, ''))) in ('', 'REGISTERED')
                  and greatest(d.return_scanned_at, scan.scanned_at) is not null
                  and (d.dispatch_scanned_at is null
                    or greatest(d.return_scanned_at, scan.scanned_at) > d.dispatch_scanned_at)
               then 'RETURN_SCANNED'
             when upper(btrim(coalesce(d.parcel_status, ''))) in ('', 'REGISTERED')
                  and d.dispatch_scanned_at is not null then 'DISPATCH_SCANNED'
           end
           from (values (1)) as anchor(dummy)
           left join lateral (select p.parcel_status, p.return_scanned_at, p.dispatch_scanned_at
                 from public.be_data_entry_parcel_details p where p.delivery_way_id = q.delivery_way_id
                 order by p.updated_at desc nulls last, p.id desc limit 1) d on true
           left join lateral (
             select max(s.scanned_at) as scanned_at
             from public.be_warehouse_return_scans_v39 s
             where upper(s.delivery_way_id) = upper(q.delivery_way_id)
           ) scan on true),
          q.status
        ))
      end as source_json,

      bi.batch_id,
      b.batch_number,
      b.status as batch_status,
      b.payment_status,
      c.financial_hold as control_financial_hold,
      c.hold_reason,
      exists (
        select 1 from public.be_finance_settlement_disputes_v3 d
        where d.parcel_id = q.parcel_id
          and d.status not in ('RESOLVED','REJECTED','CLOSED')
      ) as under_dispute
    from page q
    left join public.be_finance_settlement_batch_items_v3 bi
      on bi.parcel_id = q.parcel_id and bi.active
    left join public.be_finance_settlement_batches_v3 b
      on b.id = bi.batch_id
    left join public.be_finance_settlement_parcel_control_v3 c
      on c.parcel_id = q.parcel_id
  ), normalized as (
    select
      q.*,
      case
        when q.batch_id is not null then false
        when coalesce(q.control_financial_hold, false) then false
        when q.under_dispute then false
        else coalesce(q.settlement_eligible, false) and not private.be_merchant_settlement_open_return(q.delivery_way_id)
      end as effective_eligible,
      case
        when q.batch_id is not null then 'ALREADY_BATCHED'
        when coalesce(q.control_financial_hold, false) then 'ON_HOLD'
        when q.under_dispute then 'UNDER_DISPUTE'
        else q.settlement_state
      end as effective_state
    from queue q
  )
  select coalesce(jsonb_agg(
    n.source_json || jsonb_build_object(
      'report_date',n.report_date,'batch_id', n.batch_id,
      'batch_number', n.batch_number,
      'batch_status', n.batch_status,
      'payment_status', n.payment_status,
      'financial_hold', coalesce(n.control_financial_hold, false),
      'financial_hold_reason', n.hold_reason,
      'under_dispute', n.under_dispute,
      'cod_received',coalesce((select c.settled_amount from public.be_finance_cod_settlements_v48 c where c.delivery_way_id=n.delivery_way_id limit 1),0),
      'cod_reported',coalesce((select c.reported_collected from public.be_finance_cod_settlements_v48 c where c.delivery_way_id=n.delivery_way_id limit 1),0),
      'settlement_eligible', n.effective_eligible,
      'verified_way_net',(select (v.calculation->>'net_balance')::numeric
        from private.be_way_cod_verified v
        join private.be_way_cod_reconciliation_drafts d
          on d.delivery_way_id=v.delivery_way_id and d.version=v.draft_version
        where v.delivery_way_id=n.delivery_way_id),

      'settlement_timing', private.be_merchant_cod_settlement_timing(n.merchant_id,n.delivery_way_id,n.customer_total_collection),

      'settlement_state', n.effective_state,
      'item_price', public.be_finance_json_number_v3(n.source_json, 'item_price','declared_item_price','confirmed_item_price'),
      'merchant_declared_delivery', public.be_finance_json_number_v3(n.source_json, 'effective_merchant_declared_delivery','merchant_declared_delivery','customer_delivery_charge'),
      'other_merchant_credits', public.be_finance_json_number_v3(n.source_json, 'other_merchant_credits','merchant_credits'),
      'merchant_payable_charges', public.be_finance_json_number_v3(n.source_json, 'merchant_payable_charges','other_merchant_charges')
    ) order by n.report_date desc nulls last,n.parcel_id
  ), '[]'::jsonb)
  ,(select count(*) from matches) into v_rows,v_total
  from normalized n;
  if p_offset=0 then
  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc), '[]'::jsonb)
  into v_batches
  from (
    select b.*,
      (select count(*) from public.be_finance_settlement_batch_items_v3 i where i.batch_id=b.id and i.active) as parcel_count
    from public.be_finance_settlement_batches_v3 b
    where (v_merchant is null or b.merchant_id = v_merchant)
    order by b.created_at desc
    
  ) x;

  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc), '[]'::jsonb)
  into v_payments
  from (
    select p.*, b.batch_number, b.merchant_id, b.merchant_name, b.batch_net_payable, b.outstanding_amount
    from public.be_finance_settlement_payments_v3 p
    join public.be_finance_settlement_batches_v3 b on b.id=p.batch_id
    where (v_merchant is null or b.merchant_id = v_merchant)
    and (p_from is null or p.payment_date>=p_from) and (p_to is null or p.payment_date<=p_to) order by p.created_at desc
    
  ) x;


  end if;
  return jsonb_build_object('ok',true,'scope',jsonb_build_object('role',v_role,'merchant_id',v_merchant,'internal',v_internal),
  'wallet',case when p_offset=0 then private.be_merchant_payment_history_v200(v_merchant)->'wallet' end,
  'rows',v_rows,'total',v_total,'batches',v_batches,'payments',v_payments);
end;
$report$;
create function public.be_report_merchant_page_v2(p_from date,p_to date,p_offset integer,p_merchant_id text,p_search text) returns jsonb language sql security invoker set search_path='' as $api$
 select private.be_report_merchant_page_v2(p_from,p_to,p_offset,p_merchant_id,p_search)
$api$;
revoke all on function private.be_report_merchant_page_v2(date,date,integer,text,text), public.be_report_merchant_page_v2(date,date,integer,text,text) from public,anon;
grant execute on function private.be_report_merchant_page_v2(date,date,integer,text,text), public.be_report_merchant_page_v2(date,date,integer,text,text) to authenticated,service_role;

CREATE OR REPLACE FUNCTION public.be_finance_third_party_settlements_v1(p_status text, p_search text, p_from date, p_to date, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_result jsonb;
begin
  perform private.be_require_third_party_finance();
  if p_status is null or p_status not in ('PENDING','CONFIRMED') or p_from > p_to then
    raise exception 'Select a valid status and date range';
  end if;
  if p_status = 'CONFIRMED' then
    with matches as materialized (
      select s.* from private.be_third_party_way_settlements s
      where (nullif(btrim(p_search),'') is null or
             strpos(lower(concat_ws(' ',s.delivery_way_id,s.provider_code,s.merchant_code,s.settlement_reference)), lower(btrim(p_search))) > 0 or upper(btrim(p_search)) = ANY(private.be_verified_manual_way_ids(s.delivery_way_id)))
        and (p_from is null or s.confirmed_at >= (p_from::timestamp at time zone 'Asia/Yangon'))
        and (p_to is null or s.confirmed_at < ((p_to + 1)::timestamp at time zone 'Asia/Yangon'))
    ), page as (
      select * from matches order by confirmed_at desc, delivery_way_id limit 50 offset greatest(0,p_offset)
    )
    select jsonb_build_object('total',(select count(*) from matches),
      'britium_income_mmk',(select coalesce(sum(britium_income_mmk),0) from matches),
      'rows',coalesce(jsonb_agg((to_jsonb(page) || jsonb_build_object('manual_way_ids',private.be_verified_manual_way_ids(page.delivery_way_id))) order by confirmed_at desc,delivery_way_id),'[]'::jsonb))
    into v_result from page;
  else
    with matches as materialized (
      select q.* from private.be_third_party_way_settlement_queue q
      where ((p_from is null and p_to is null) or exists (
        select 1 from public.be_thirdparty_cs_current_v1 c where c.delivery_way_id=q.delivery_way_id and (p_from is null or (c.updated_at at time zone 'Asia/Yangon')::date>=p_from) and (p_to is null or (c.updated_at at time zone 'Asia/Yangon')::date<=p_to)))
        and not exists (select 1 from private.be_third_party_way_settlements s where s.delivery_way_id = q.delivery_way_id)
        and (nullif(btrim(p_search),'') is null or
             
             strpos(lower(concat_ws(' ',q.delivery_way_id,q.provider_code,q.merchant_code)), lower(btrim(p_search))) > 0
             or regexp_replace(upper(q.delivery_way_id),'-0+([0-9]+)$','-\1') =
                regexp_replace(upper(btrim(p_search)),'-0+([0-9]+)$','-\1')
             or exists(select 1 from public.be_delivery_way_id_aliases_v33 a
                       where a.canonical_way_id=q.delivery_way_id and a.alias_way_id=upper(btrim(p_search))))

    ), page as (
      select * from matches
      order by (outcome = 'DELIVERED' and ready_for_finance) desc, delivery_way_id desc
      limit 50 offset greatest(0,p_offset)
    )
    select jsonb_build_object('total',(select count(*) from matches),
      'providers',(select coalesce(jsonb_agg(jsonb_build_object('provider_code',provider_code,'display_name',display_name)
                            order by display_name),'[]'::jsonb)
                   from public.be_data_entry_service_providers
                   where is_active and provider_type in ('OUTSOURCE','TERMINAL')),
      'rows',coalesce(jsonb_agg((to_jsonb(page) || jsonb_build_object('manual_way_ids',private.be_verified_manual_way_ids(page.delivery_way_id)))
        order by (outcome = 'DELIVERED' and ready_for_finance) desc, delivery_way_id desc),'[]'::jsonb))
    into v_result from page;
  end if;
  return v_result;
end;
$function$
;
notify pgrst,'reload schema';