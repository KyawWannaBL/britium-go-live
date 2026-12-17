-- Merchant-facing seven-day review only. Keep all financial records, payment history, wallet and original unsettled view unchanged.
create or replace view private.be_merchant_settlement_review_v1 with (security_invoker=true) as
with shipments as (
 select distinct on (merchant_code,delivery_way_id) merchant_code,delivery_way_id,delivered_at,last_return_scanned_at,provider_outcome,rider_status,status,provider_updated_at
 from private.be_merchant_shipments_v2
 order by merchant_code,delivery_way_id,updated_at desc nulls last,created_at desc nulls last
), detail as (
 select distinct on (upper(btrim(merchant_id)),delivery_way_id) upper(btrim(merchant_id)) merchant_code,delivery_way_id,parcel_status,updated_at
 from public.be_data_entry_parcel_details
 order by upper(btrim(merchant_id)),delivery_way_id,updated_at desc nulls last,created_at desc nulls last
), provider as (
 select upper(btrim(merchant_code)) merchant_code,delivery_way_id,max(created_at) filter(where upper(outcome)='DELIVERED') delivered_confirmation
 from public.be_thirdparty_cs_event_history_v1 group by 1,2
), evidence as (
 select q.*,w.delivered_at as actual_delivered_at,
  coalesce(w.last_return_scanned_at is not null or array[upper(w.provider_outcome),upper(w.rider_status),upper(w.status),upper(d.parcel_status)] && array['RTO','RETURNED','RETURNED_TO_SENDER','RETURN_TO_SENDER'],false) as returned,
  coalesce(w.delivered_at is not null or 'DELIVERED'=any(array[upper(w.provider_outcome),upper(w.rider_status),upper(w.status),upper(d.parcel_status)]),false) as delivered,
  least(case when upper(d.parcel_status)='DELIVERED' then d.updated_at end,case when upper(w.provider_outcome)='DELIVERED' then p.delivered_confirmation end,case when upper(w.provider_outcome)='DELIVERED' then w.provider_updated_at end) as dated_confirmation
 from private.be_merchant_unsettled_v1 q
 left join shipments w using(merchant_code,delivery_way_id)
 left join detail d using(merchant_code,delivery_way_id)
 left join provider p using(merchant_code,delivery_way_id)
), classified as (
 select e.*,coalesce(actual_delivered_at,dated_confirmation) as delivery_evidence_at,
  case when actual_delivered_at is not null then 'DELIVERED_AT' when dated_confirmation is not null then 'DELIVERED_STATUS_RECORDED_AT' else 'NO_DELIVERY_DATE' end as review_date_source
 from evidence e
)
select merchant_code,delivery_way_id,recipient_name,township,created_at,customer_total_collection,parcel_net,batch_number,settlement_state,delivery_evidence_at,review_date_source,
 case when returned or not delivered or delivery_evidence_at is null or delivery_evidence_at>now() then 'DELIVERY_STATUS_EXCEPTION'
      when delivery_evidence_at<now()-interval '7 days' then 'ASSUMED_SETTLED'
      else 'PENDING_REVIEW' end as merchant_review_state
from classified;
revoke all on private.be_merchant_settlement_review_v1 from public, anon, authenticated;
create or replace function private.be_merchant_review_summary_v1(p_merchant text)
returns jsonb language sql stable security invoker set search_path='' as $summary$
select jsonb_build_object(
 'pending_settlement',count(*) filter(where merchant_review_state='PENDING_REVIEW'),
 'assumed_settled',count(*) filter(where merchant_review_state='ASSUMED_SETTLED'),
 'delivery_status_exceptions',count(*) filter(where merchant_review_state='DELIVERY_STATUS_EXCEPTION'),
 'pending_review_net_mmk',coalesce(sum(parcel_net) filter(where merchant_review_state='PENDING_REVIEW'),0),
 'pending_review_unknown_net',count(*) filter(where merchant_review_state='PENDING_REVIEW' and parcel_net is null)
)
from private.be_merchant_settlement_review_v1 where merchant_code=p_merchant
$summary$;
revoke all on function private.be_merchant_review_summary_v1(text) from public, anon, authenticated;

do $patch0$
declare f text; before_text text:=$old$'pending_settlement',(select count(*) from private.be_merchant_unsettled_v1 where merchant_code=v_code))$old$; after_text text:=$new$'pending_settlement',0) || private.be_merchant_review_summary_v1(v_code)$new$;
begin
 select pg_get_functiondef('private.be_merchant_finance_workspace_impl(text,jsonb)'::regprocedure) into f;
 if strpos(f,after_text)>0 and strpos(f,before_text)=0 then return; end if;
 if f is null or length(f)-length(replace(f,before_text,''))<>length(before_text) then raise exception 'Merchant review contract 0 changed; inspect before applying';end if;
 execute replace(f,before_text,after_text);
end
$patch0$;

do $patch1$
declare f text; before_text text:=$old$select * from private.be_merchant_unsettled_v1 q
      where q.merchant_code=v_code$old$; after_text text:=$new$select q.*,case when q.merchant_review_state='PENDING_REVIEW' then q.settlement_state else q.merchant_review_state end as review_status
      from private.be_merchant_settlement_review_v1 q
      where q.merchant_code=v_code
        and q.merchant_review_state=case coalesce(nullif(v_args->>'filter',''),'all')
          when 'assumed' then 'ASSUMED_SETTLED' when 'exception' then 'DELIVERY_STATUS_EXCEPTION' else 'PENDING_REVIEW' end$new$;
begin
 select pg_get_functiondef('private.be_merchant_finance_workspace_impl(text,jsonb)'::regprocedure) into f;
 if strpos(f,after_text)>0 and strpos(f,before_text)=0 then return; end if;
 if f is null or length(f)-length(replace(f,before_text,''))<>length(before_text) then raise exception 'Merchant review contract 1 changed; inspect before applying';end if;
 execute replace(f,before_text,after_text);
end
$patch1$;

do $patch2$
declare f text; before_text text:=$old$when 'all' then true
          when 'ready'$old$; after_text text:=$new$when 'all' then true
          when 'assumed' then true
          when 'exception' then true
          when 'ready'$new$;
begin
 select pg_get_functiondef('private.be_merchant_finance_workspace_impl(text,jsonb)'::regprocedure) into f;
 if strpos(f,after_text)>0 and strpos(f,before_text)=0 then return; end if;
 if f is null or length(f)-length(replace(f,before_text,''))<>length(before_text) then raise exception 'Merchant review contract 2 changed; inspect before applying';end if;
 execute replace(f,before_text,after_text);
end
$patch2$;

do $patch3$
declare f text; before_text text:=$old$'pending_settlement',(select count(*) from private.be_merchant_unsettled_v1 where merchant_code=v_code))$old$; after_text text:=$new$'pending_settlement',0) || private.be_merchant_review_summary_v1(v_code)$new$;
begin
 select pg_get_functiondef('private.be_account_support_view_impl_v1(text,text,text,text)'::regprocedure) into f;
 if strpos(f,after_text)>0 and strpos(f,before_text)=0 then return; end if;
 if f is null or length(f)-length(replace(f,before_text,''))<>length(before_text) then raise exception 'Merchant review contract 3 changed; inspect before applying';end if;
 execute replace(f,before_text,after_text);
end
$patch3$;

do $patch4$
declare f text; before_text text:=$old$    select coalesce(jsonb_agg(to_jsonb(q) order by q.created_at desc),'[]'::jsonb) into v_pending from (
        select delivery_way_id,recipient_name,township,settlement_state,parcel_net,batch_number,created_at
        from private.be_merchant_unsettled_v1 where merchant_code=v_code order by created_at desc nulls last,delivery_way_id limit 25
    )q;
    v_result:=v_snapshot||jsonb_build_object('dashboard',v_dashboard,'pending',v_pending);$old$; after_text text:=$new$    with ranked as (
      select delivery_way_id,recipient_name,township,settlement_state,parcel_net,batch_number,created_at,delivery_evidence_at,review_date_source,merchant_review_state,
        row_number() over(partition by merchant_review_state order by created_at desc nulls last,delivery_way_id) rn
      from private.be_merchant_settlement_review_v1 where merchant_code=v_code
    ), grouped as (
      select merchant_review_state,jsonb_agg(to_jsonb(r)-'rn' order by rn) rows from ranked r where rn<=25 group by merchant_review_state
    )
    select coalesce(jsonb_object_agg(merchant_review_state,rows),'{}'::jsonb) into v_pending from grouped;
    v_result:=v_snapshot||jsonb_build_object('dashboard',v_dashboard,
      'pending',coalesce(v_pending->'PENDING_REVIEW','[]'::jsonb),
      'assumed',coalesce(v_pending->'ASSUMED_SETTLED','[]'::jsonb),
      'delivery_exceptions',coalesce(v_pending->'DELIVERY_STATUS_EXCEPTION','[]'::jsonb));$new$;
begin
 select pg_get_functiondef('private.be_account_support_view_impl_v1(text,text,text,text)'::regprocedure) into f;
 if strpos(f,after_text)>0 and strpos(f,before_text)=0 then return; end if;
 if f is null or length(f)-length(replace(f,before_text,''))<>length(before_text) then raise exception 'Merchant review contract 4 changed; inspect before applying';end if;
 execute replace(f,before_text,after_text);
end
$patch4$;

do $patch5$
declare f text; before_text text:=$old$select w.*, paid.batch_number, paid.settlement_status
      from page_rows w$old$; after_text text:=$new$select w.*, paid.batch_number, paid.settlement_status as finance_batch_status,
        case when rev.merchant_review_state='ASSUMED_SETTLED' then 'ASSUMED_SETTLED'
          when rev.merchant_review_state='DELIVERY_STATUS_EXCEPTION' then 'DELIVERY_STATUS_EXCEPTION'
          when rev.merchant_review_state='PENDING_REVIEW' then coalesce(paid.settlement_status,'PENDING_REVIEW')
          else paid.settlement_status end as settlement_status
      from page_rows w
      left join private.be_merchant_settlement_review_v1 rev on rev.merchant_code=v_code and rev.delivery_way_id=w.delivery_way_id$new$;
begin
 select pg_get_functiondef('private.be_merchant_portal_reporting_impl(text,jsonb)'::regprocedure) into f;
 if strpos(f,after_text)>0 and strpos(f,before_text)=0 then return; end if;
 if f is null or length(f)-length(replace(f,before_text,''))<>length(before_text) then raise exception 'Merchant review contract 5 changed; inspect before applying';end if;
 execute replace(f,before_text,after_text);
end
$patch5$;
