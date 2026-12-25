CREATE OR REPLACE FUNCTION private.be_report_partner_page_v3(p_from date, p_to date, p_offset integer, p_search text, p_outcome text, p_undated boolean,p_basis text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$

declare v_role text;v_rows jsonb;v_total int;
begin
 if auth.uid() is null or not has_function_privilege('authenticated','public.be_cs_thirdparty_queue_v1(text,text,integer)','EXECUTE') then raise exception 'Authentication required'; end if;
 if p_basis is null or p_basis not in ('registered','scheduled','confirmed','settled') or p_from>p_to or p_offset<0 or p_offset is null then raise exception 'Invalid report range'; end if;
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
 select * from (select info.*,case p_basis
 when 'registered' then registered_date
 when 'scheduled' then last_schedule_date
 when 'confirmed' then (confirmation_at at time zone 'Asia/Yangon')::date
 when 'settled' then (provider_settlement_confirmed_at at time zone 'Asia/Yangon')::date end report_date from info) dated where (nullif(btrim(coalesce(p_search,'')),'') is null or delivery_way_id ilike '%'||p_search||'%' or merchant_name ilike '%'||p_search||'%' or upper(btrim(p_search)) = ANY(private.be_verified_manual_way_ids(delivery_way_id)))
 and (upper(coalesce(p_outcome,'ALL'))='ALL' or cs_outcome=upper(p_outcome))

 and (p_from is null or report_date>=p_from) and (p_to is null or report_date<=p_to) and (p_undated or report_date is not null)
 ), page as (
 select * from matches order by report_date desc nulls last,confirmation_at desc nulls last,last_schedule_date desc nulls last,registered_date desc nulls last,delivery_way_id limit 300 offset p_offset
 )
 select (select count(*) from matches),coalesce(jsonb_agg(to_jsonb(i)||jsonb_build_object('manual_way_ids',private.be_verified_manual_way_ids(i.delivery_way_id)) order by i.report_date desc nulls last,i.confirmation_at desc nulls last,i.last_schedule_date desc nulls last,i.registered_date desc nulls last,i.delivery_way_id),'[]') into v_total,v_rows from page i;
 return jsonb_build_object('ok',true,'total',v_total,'rows',v_rows);
end;
$function$
;
create function public.be_report_partner_page_v3(p_from date,p_to date,p_offset integer,p_search text,p_outcome text,p_undated boolean,p_basis text)
 returns jsonb language sql security invoker set search_path='' as $api$
 select private.be_report_partner_page_v3(p_from,p_to,p_offset,p_search,p_outcome,p_undated,p_basis)
$api$;
revoke all on function private.be_report_partner_page_v3(date,date,integer,text,text,boolean,text),public.be_report_partner_page_v3(date,date,integer,text,text,boolean,text) from public,anon;
grant execute on function private.be_report_partner_page_v3(date,date,integer,text,text,boolean,text),public.be_report_partner_page_v3(date,date,integer,text,text,boolean,text) to authenticated,service_role;
notify pgrst,'reload schema';