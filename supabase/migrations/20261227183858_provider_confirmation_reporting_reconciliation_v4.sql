-- No rows are migrated or posted; UAT deliberately excludes production reference data.
create or replace function private.be_partner_current_v4(p_way text) returns boolean language sql stable security definer set search_path to '' as $$
 select private.be_current_operational_way_v1(p_way)
$$;
revoke all on function private.be_partner_current_v4(text) from public,anon,authenticated;
create or replace view private.be_partner_schedule_source_v4 as select delivery_way_id,scheduled_on from private.be_thirdparty_schedule_way_rows_v1 where scheduled_on >= (public.be_golive_live_cutoff_v1() at time zone 'Asia/Yangon')::date;
create or replace view private.be_partner_inventory_source_v4 as select way_id,cod_amount,township from public.be_warehouse_inventory_rows where way_id is not null;
create or replace view private.be_partner_settlement_source_v4 as select delivery_way_id,cs_revision,confirmed_at from private.be_third_party_way_settlements;
revoke all on private.be_partner_schedule_source_v4,private.be_partner_inventory_source_v4,private.be_partner_settlement_source_v4 from public,anon,authenticated;
-- Shared eligibility for current third-party/branch/terminal records. All readers use the same keys.
create or replace function private.be_partner_scope_v4(p_ids text[] default null)
returns table(way_id text, parcel_id uuid, provider_code text, provider_type text, master_rows integer, last_schedule_date date, schedule_occurrences bigint, custody_provider text, transfer_wayplan_id text, custody_at timestamptz)
language sql stable security definer set search_path to '' as $$
 with candidates as (
  select p.id,p.delivery_way_id,coalesce(private.be_transfer_provider_for_parcel_v1(p.id,p.financial_quote,p.delivery_route_mode),case when p.delivery_route_mode='ROYAL_EXPRESS' then 'ROYAL EXPRESS' end) effective_provider,
  count(*) over(partition by p.delivery_way_id)::int n,
  row_number() over(partition by p.delivery_way_id order by p.updated_at desc nulls last,p.id) rn
  from public.be_data_entry_parcel_details p
  where (p_ids is null or p.delivery_way_id=any(p_ids)) and private.be_partner_current_v4(p.delivery_way_id)
 ), current_parcels as (
  select c.*,s.last_schedule_date,s.schedule_occurrences,
   h.provider_code custody_provider,h.wayplan_id,h.physically_handed_over_at,
   coalesce(upper(h.provider_code),c.effective_provider,upper(cs.provider_code)) actual_provider
  from candidates c
  left join lateral (select max(s.scheduled_on) last_schedule_date,count(*) schedule_occurrences from private.be_partner_schedule_source_v4 s where s.delivery_way_id=c.delivery_way_id) s on true
  left join lateral (select h.provider_code,h.wayplan_id,h.physically_handed_over_at from public.be_provider_transfer_custody_v1 h
   where h.delivery_way_id=c.delivery_way_id and h.physically_handed_over_at is not null
   and not exists(select 1 from public.be_warehouse_return_scans_v39 r where r.delivery_way_id=h.delivery_way_id and r.scanned_at>h.physically_handed_over_at)
   order by h.physically_handed_over_at desc,h.id desc limit 1) h on true
  left join public.be_thirdparty_cs_current_v1 cs on cs.delivery_way_id=c.delivery_way_id
  where c.rn=1
 )
 select c.delivery_way_id,c.id,c.actual_provider,p.provider_type,c.n,c.last_schedule_date,c.schedule_occurrences,c.custody_provider,c.wayplan_id,c.physically_handed_over_at
 from current_parcels c
 left join public.be_data_entry_service_providers p on p.provider_code=c.actual_provider
 where p.provider_type in ('OUTSOURCE','BRANCH','TERMINAL') or c.schedule_occurrences>0 or c.custody_provider is not null
$$;
revoke all on function private.be_partner_scope_v4(text[]) from public,anon,authenticated;

create or replace function private.be_partner_reader_v4()
returns boolean language sql stable security definer set search_path to '' as $$
 select auth.uid() is not null and coalesce(auth.jwt()->>'is_anonymous','false')<>'true'
 and exists(select 1 from public.be_user_account_registry a where a.auth_user_id=auth.uid() and coalesce(a.active,true) and coalesce(a.is_active,true) and lower(coalesce(a.status,'active')) in ('active','enabled'))
 and lower(replace(coalesce(public.be_current_role(),''),'-','_')) in ('customer_service','cs','support','superadmin','super_admin','admin','operation_manager','finance','finance_manager','accountant')
$$;
revoke all on function private.be_partner_reader_v4() from public,anon,authenticated;
create or replace function private.be_partner_cs_writer_v4()
returns boolean language sql stable security definer set search_path to '' as $$
 select private.be_partner_reader_v4() and lower(replace(coalesce(public.be_current_role(),''),'-','_')) in ('customer_service','cs','support','superadmin','super_admin','admin')
$$;
revoke all on function private.be_partner_cs_writer_v4() from public,anon,authenticated;

create or replace function public.be_report_partner_page_v4(p_from date,p_to date,p_offset integer,p_search text,p_outcome text,p_undated boolean,p_basis text)
returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare v_total int;v_rows jsonb;
begin
 if not private.be_partner_reader_v4() then raise insufficient_privilege;end if;
 if p_basis is null or p_basis not in ('registered','scheduled','confirmed','settled') or p_from>p_to or p_offset<0 or p_offset is null then raise exception 'Invalid report range';end if;
 with info as (
 select s.way_id delivery_way_id,s.last_schedule_date,s.schedule_occurrences,
 coalesce(nullif(p.merchant_id,''),mm.merchant_code) merchant_code,mm.merchant_name,p.recipient_name,
 timezone('Asia/Yangon',p.created_at)::date registered_date,p.parcel_status system_parcel_status,p.warehouse_status,p.dispatch_scanned_at,
 p.cod_amount system_cod_amount,coalesce(c.outcome,'UNCONFIRMED') cs_outcome,c.reason_code,s.provider_code,s.provider_type,c.notes,c.evidence_ref,c.updated_at confirmation_at,coalesce(c.revision,0) revision,
 f.finance_review_status,f.verified_cash_received_mmk,coalesce(f.actual_settlement_posted,false) actual_settlement_posted,
 case when ps.delivery_way_id is null then 'NOT_CONFIRMED' when ps.cs_revision=coalesce(c.revision,0) then 'CONFIRMED' else 'REVIEW_AFTER_CS_CHANGE' end provider_settlement_status,
 ps.confirmed_at provider_settlement_confirmed_at,s.custody_at,s.transfer_wayplan_id,
 (nullif(p.merchant_id,'') is not null and p.merchant_id <> split_part(s.way_id,'-',2)) merchant_prefix_conflict,
 s.master_rows
 from private.be_partner_scope_v4(null) s join public.be_data_entry_parcel_details p on p.id=s.parcel_id
 left join public.be_merchant_master mm on mm.merchant_code=coalesce(nullif(p.merchant_id,''),split_part(s.way_id,'-',2))
 left join public.be_thirdparty_cs_current_v1 c on c.delivery_way_id=s.way_id
 left join public.be_thirdparty_finance_review_v1 f on f.delivery_way_id=s.way_id
 left join private.be_partner_settlement_source_v4 ps on ps.delivery_way_id=s.way_id
 ), matches as materialized (
 select * from (select i.*,case p_basis when 'registered' then registered_date when 'scheduled' then last_schedule_date when 'confirmed' then (confirmation_at at time zone 'Asia/Yangon')::date when 'settled' then (provider_settlement_confirmed_at at time zone 'Asia/Yangon')::date end report_date from info i) d
 where (nullif(btrim(coalesce(p_search,'')),'') is null or delivery_way_id ilike '%'||p_search||'%' or merchant_name ilike '%'||p_search||'%' or merchant_code ilike '%'||p_search||'%' or exists(select 1 from public.be_delivery_way_id_aliases_v33 a where a.canonical_way_id=d.delivery_way_id and a.source_kind in ('NOV2026_FINANCE_WORKBOOK_VERIFIED','MANUAL_WAY_ID_VERIFIED') and upper(a.alias_way_id)=upper(btrim(p_search))))
 and (upper(coalesce(p_outcome,'ALL'))='ALL' or cs_outcome=upper(p_outcome))
 and (p_from is null or report_date>=p_from) and (p_to is null or report_date<=p_to) and (p_undated or report_date is not null)
 ), page as (select * from matches order by report_date desc nulls last,delivery_way_id limit 300 offset p_offset)
 select (select count(*) from matches),coalesce(jsonb_agg(to_jsonb(i) order by i.report_date desc nulls last,i.delivery_way_id),'[]'::jsonb) into v_total,v_rows from page i;
 return jsonb_build_object('ok',true,'total',v_total,'rows',v_rows,'can_confirm',private.be_partner_cs_writer_v4());
end $$;
revoke all on function public.be_report_partner_page_v4(date,date,integer,text,text,boolean,text) from public,anon,authenticated;
grant execute on function public.be_report_partner_page_v4(date,date,integer,text,text,boolean,text) to authenticated,service_role;

-- Reference comparisons are keyed to the exact same eligible parcel set. Missing inventory is not a missing parcel.
create or replace function public.be_cs_thirdparty_reconcile_preview_v2(p_way_ids text[])
returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare v_rows jsonb;
begin
 if not private.be_partner_reader_v4() then raise insufficient_privilege;end if;
 if p_way_ids is null or cardinality(p_way_ids)>300 then raise exception 'TOO_MANY_WAYS';end if;
 with inv as (select w.way_id,count(*)::int inventory_row_count,min(w.cod_amount) inventory_cod_min,max(w.cod_amount) inventory_cod_max,max(nullif(w.township,'')) inventory_township from private.be_partner_inventory_source_v4 w where w.way_id=any(p_way_ids) group by w.way_id)
 select coalesce(jsonb_agg(jsonb_build_object(
  'delivery_way_id',s.way_id,'township',p.township,'city',p.city,'region_state',p.region_state,'delivery_route_mode',p.delivery_route_mode,'handoff_station_name',p.handoff_station_name,'handoff_station_code',p.handoff_station_code,
  'system_cod_amount',p.cod_amount,'delivery_charges',p.delivery_charges,'inventory_row_count',coalesce(i.inventory_row_count,0),'inventory_cod_min',i.inventory_cod_min,'inventory_cod_max',i.inventory_cod_max,'inventory_township',i.inventory_township,
  'parcel_master_row_count',s.master_rows,'inventory_amount_conflict',coalesce(i.inventory_row_count>0 and (i.inventory_cod_min is distinct from p.cod_amount or i.inventory_cod_max is distinct from p.cod_amount),false),
  'duplicate_inventory_way',coalesce(i.inventory_row_count>1,false),
  'route_review_required',coalesce(s.master_rows<>1 or s.provider_type is null or (s.custody_provider is not null and upper(s.custody_provider) is distinct from private.be_transfer_provider_for_parcel_v1(p.id,p.financial_quote,p.delivery_route_mode)) or (s.provider_code='ROYAL EXPRESS' and (p.township ~ '(လယ်ဝေး|တပ်ကုန်း|Lewe|Tatkon)' or p.region_state ilike '%Yangon%' or p.region_state ilike '%Mandalay%' or p.region_state ilike '%Naypyitaw%')),false),
  'inventory_source','Warehouse inventory reference, not custody evidence','provider_code',s.provider_code,'provider_type',s.provider_type,'custody_at',s.custody_at,'transfer_wayplan_id',s.transfer_wayplan_id
 ) order by s.way_id),'[]'::jsonb) into v_rows
 from private.be_partner_scope_v4(p_way_ids) s join public.be_data_entry_parcel_details p on p.id=s.parcel_id left join inv i on i.way_id=s.way_id;
 return jsonb_build_object('ok',true,'rows',v_rows,'read_only',true);
end $$;
revoke all on function public.be_cs_thirdparty_reconcile_preview_v2(text[]) from public,anon,authenticated;
grant execute on function public.be_cs_thirdparty_reconcile_preview_v2(text[]) to authenticated,service_role;

-- Read-only preflight; the authoritative handover RPC still independently rechecks all gates.
create or replace function public.be_provider_custody_lookup_v2(p_way_id text)
returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare w text:=upper(btrim(coalesce(p_way_id,'')));r record;n integer;can boolean;
begin
 if auth.uid() is null or coalesce(auth.jwt()->>'is_anonymous','false')='true' or not exists(select 1 from public.be_user_account_registry a where a.auth_user_id=auth.uid() and coalesce(a.active,true) and coalesce(a.is_active,true) and lower(coalesce(a.status,'active')) in ('active','enabled'))
 or lower(replace(coalesce(public.be_current_role(),''),'-','_')) not in ('superadmin','super_admin','operation_manager','operations_manager','warehouse','warehouse_staff','warehouse_lead','warehouse_manager','operations','operations_admin','supervisor','admin') then raise insufficient_privilege;end if;
 if not private.be_partner_current_v4(w) then return jsonb_build_object('ok',false,'error','CURRENT_WAY_NOT_FOUND');end if;
 select count(distinct d.wayplan_id) into n from public.be_wayplan_dispatches d join public.be_wayplan_membership_v40 m on m.wayplan_id=d.wayplan_id where m.delivery_way_id=w and m.membership_status not in ('CANCELLED','COMPLETED','RTO') and d.metadata->>'plan_type'='THIRD_PARTY_PROVIDER_TRANSFER' and upper(coalesce(d.wayplan_status,'')) not in ('CANCELLED','CANCELED','COMPLETED','CLOSED');
 if n<>1 then return jsonb_build_object('ok',false,'error',case when n=0 then 'NO_ACTIVE_TRANSFER_WAYPLAN' else 'MULTIPLE_ACTIVE_TRANSFER_WAYPLANS' end);end if;
 select distinct d.wayplan_id,d.branch_code,upper(d.metadata->>'provider_code') provider_code,upper(d.metadata->>'handover_location_code') site_code into r
 from public.be_wayplan_dispatches d join public.be_wayplan_membership_v40 m on m.wayplan_id=d.wayplan_id where m.delivery_way_id=w and m.membership_status not in ('CANCELLED','COMPLETED','RTO') and d.metadata->>'plan_type'='THIRD_PARTY_PROVIDER_TRANSFER' and upper(coalesce(d.wayplan_status,'')) not in ('CANCELLED','CANCELED','COMPLETED','CLOSED');
 perform public.be_branch_scope_v1(r.branch_code);
 can:=coalesce((public.be_provider_transfer_capabilities_v1()->>'custody_enabled')::boolean,false)
 and exists(select 1 from public.be_wayplan_review_v43 v where v.wayplan_id=r.wayplan_id and v.review_status='DISPATCH_READY')
 and exists(select 1 from public.be_provider_handover_sites_v1 h where h.provider_code=r.provider_code and h.origin_branch_code=r.branch_code and upper(h.location_code)=r.site_code and h.active and h.verified_at is not null and h.verified_by is not null)
 and exists(select 1 from public.be_dispatch_scans_v39 s where s.delivery_way_id=w and s.wayplan_code=r.wayplan_id and s.scan_status='SCANNED' and not exists(select 1 from public.be_warehouse_return_scans_v39 b where b.delivery_way_id=w and b.scanned_at>=s.scanned_at))
 and not exists(select 1 from public.be_provider_transfer_custody_v1 h where h.delivery_way_id=w and (h.wayplan_id=r.wayplan_id or not exists(select 1 from public.be_warehouse_return_scans_v39 b where b.delivery_way_id=w and b.scanned_at>h.physically_handed_over_at)))
 and exists(select 1 from public.be_data_entry_parcel_details p where p.delivery_way_id=w and upper(coalesce(p.parcel_status,'')) not in ('DELIVERED','RTO','CANCELLED','CLOSED','SETTLED'))
 and not exists(select 1 from public.be_thirdparty_cs_current_v1 c where c.delivery_way_id=w and c.outcome in ('DELIVERED','RTO'));
 return jsonb_build_object('ok',true,'delivery_way_id',w,'wayplan_id',r.wayplan_id,'provider_code',r.provider_code,'site_code',r.site_code,'branch_code',r.branch_code,'ready',coalesce(can,false));
end $$;
revoke all on function public.be_provider_custody_lookup_v2(text) from public,anon,authenticated;
grant execute on function public.be_provider_custody_lookup_v2(text) to authenticated,service_role;

-- Each submitted row goes through the existing authoritative custody transition. Any error rolls back the whole file.
create or replace function public.be_provider_custody_bulk_v2(p_rows jsonb)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare a jsonb;r jsonb;l jsonb;n int:=0;seen text[]:='{}';w text;
begin
 if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) not between 1 and 100 then raise exception 'UPLOAD_1_TO_100_ROWS';end if;
 for a in select value from jsonb_array_elements(p_rows) loop
  w:=upper(btrim(coalesce(a->>'way_id','')));
  if w='' or w=any(seen) then raise exception 'Duplicate or missing Way ID';end if;seen:=array_append(seen,w);
  l:=public.be_provider_custody_lookup_v2(w);
  if l->>'ok' is distinct from 'true' or l->>'ready' is distinct from 'true' or l->>'wayplan_id' is distinct from a->>'wayplan_id' or l->>'provider_code' is distinct from a->>'provider_code' or l->>'site_code' is distinct from a->>'site_code' then raise exception 'Way % is not ready or its source assignment changed',w;end if;
  r:=public.be_provider_transfer_confirm_handover_v1(w,l->>'wayplan_id',l->>'provider_code',l->>'site_code',a->>'manifest',a->>'receiver',a->>'receipt',a->>'proof');
  if r->>'ok' is distinct from 'true' then raise exception 'Handover rejected for %',w;end if;
  n:=n+1;
 end loop;
 return jsonb_build_object('ok',true,'confirmed',n,'settlement_posted',false);
end $$;
revoke all on function public.be_provider_custody_bulk_v2(jsonb) from public,anon,authenticated;
grant execute on function public.be_provider_custody_bulk_v2(jsonb) to authenticated,service_role;
CREATE OR REPLACE FUNCTION public.be_cs_thirdparty_confirm_v1(p_way_id text, p_provider text, p_outcome text, p_reason text, p_note text, p_evidence text DEFAULT NULL::text, p_expected_revision integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_role text;v_actor uuid;v_merchant text;v_outcome text;v_next int;v_state text;v_cod numeric;v_old int;v_provider text;v_provider_type text;v_scope record;v_compare jsonb;
begin
 v_actor:=auth.uid();
 if not private.be_partner_cs_writer_v4() then return jsonb_build_object('ok',false,'error','AUTH_REQUIRED');end if;
 v_role:=lower(replace(coalesce(public.be_current_role(),''),'-','_'));
 if v_role not in ('customer_service','cs','support','superadmin','super_admin','admin') then
 return jsonb_build_object('ok',false,'error','CS_ROLE_REQUIRED');end if;
 v_outcome:=upper(btrim(coalesce(p_outcome,'')));
 if v_outcome not in('DELIVERED','RTO','FAILED','POSTPONED','NO_ATTEMPT','UNREACHABLE','REFUSED','ADDRESS_ISSUE','LOST','DAMAGED','HANDED_TO_PARTNER','OTHER') then
 return jsonb_build_object('ok',false,'error','INVALID_OUTCOME');end if;
 if length(btrim(coalesce(p_note,'')))<8 or length(p_note)>2000 then return jsonb_build_object('ok',false,'error','NOTE_MIN_8_MAX_2000');end if;
 if length(btrim(coalesce(p_provider,'')))<2 or length(p_provider)>100 then return jsonb_build_object('ok',false,'error','PROVIDER_REQUIRED');end if;
 if v_outcome<>'DELIVERED' and length(btrim(coalesce(p_reason,'')))<2 then return jsonb_build_object('ok',false,'error','FAILURE_REASON_REQUIRED');end if;
 if p_evidence is not null and length(p_evidence)>500 then return jsonb_build_object('ok',false,'error','EVIDENCE_REFERENCE_TOO_LONG');end if;
 -- Resolve provider and current parcel from the same source as the queue; never infer delivery or receipt from assignment.
 p_way_id:=upper(btrim(coalesce(p_way_id,'')));
 v_provider:=upper(btrim(coalesce(p_provider,'')));
 if nullif(btrim(coalesce(p_evidence,'')),'') is null then return jsonb_build_object('ok',false,'error','EVIDENCE_REQUIRED');end if;
 perform pg_advisory_xact_lock(hashtextextended('thirdparty-cs:'||p_way_id,0));
 select * into v_scope from private.be_partner_scope_v4(array[p_way_id]);
 if not found or v_scope.master_rows<>1 then return jsonb_build_object('ok',false,'error','CURRENT_UNIQUE_PROVIDER_PARCEL_REQUIRED');end if;
 if v_scope.provider_code is distinct from v_provider or v_scope.provider_type not in ('OUTSOURCE','BRANCH','TERMINAL') or v_scope.provider_type is null then return jsonb_build_object('ok',false,'error','SOURCE_PROVIDER_MISMATCH');end if;
 v_provider_type:=v_scope.provider_type;
 select merchant_id,cod_amount into v_merchant,v_cod from public.be_data_entry_parcel_details where id=v_scope.parcel_id and upper(coalesce(parcel_status,'')) not in ('DUPLICATE_ARCHIVED','CANCELLED','CANCELED');
 if not found then return jsonb_build_object('ok',false,'error','CURRENT_PARCEL_REQUIRED');end if;
 if v_provider_type='TERMINAL' and v_outcome='DELIVERED' then return jsonb_build_object('ok',false,'error','TERMINAL_HANDOVER_IS_NOT_RECIPIENT_DELIVERY');end if;
 if exists(select 1 from public.be_thirdparty_finance_review_v1 f where f.delivery_way_id=p_way_id and f.actual_settlement_posted)
 or exists(select 1 from private.be_partner_settlement_source_v4 p where p.delivery_way_id=p_way_id) then return jsonb_build_object('ok',false,'error','ALREADY_SETTLED_REQUIRES_FINANCE_REVIEW');end if;
 if v_outcome='DELIVERED' then
  v_compare:=public.be_cs_thirdparty_reconcile_preview_v2(array[p_way_id])->'rows'->0;
  if v_compare is null or coalesce((v_compare->>'route_review_required')::boolean,true)
   or coalesce((v_compare->>'inventory_amount_conflict')::boolean,true)
   or coalesce((v_compare->>'duplicate_inventory_way')::boolean,true) then return jsonb_build_object('ok',false,'error','UNRESOLVED_COD_OR_ROUTING_REVIEW');end if;
 end if;
 -- Existing legacy provider deliveries may use independently verified partner proof. A transfer Wayplan must have actual custody.
 if v_scope.custody_at is null and exists(select 1 from public.be_wayplan_membership_v40 m join public.be_wayplan_dispatches d on d.wayplan_id=m.wayplan_id where m.delivery_way_id=p_way_id and d.metadata->>'plan_type'='THIRD_PARTY_PROVIDER_TRANSFER' and m.membership_status not in ('CANCELLED','COMPLETED','RTO'))
 then return jsonb_build_object('ok',false,'error','VERIFIED_PROVIDER_CUSTODY_REQUIRED');end if;
 p_provider:=v_provider;
 select revision into v_old from public.be_thirdparty_cs_current_v1 where delivery_way_id=p_way_id for update;
 if coalesce(v_old,0)<>coalesce(p_expected_revision,0) then return jsonb_build_object('ok',false,'error','STALE_REVISION_REFRESH_REQUIRED','current_revision',coalesce(v_old,0));end if;
 v_next:=coalesce(v_old,0)+1;
 insert into public.be_thirdparty_cs_current_v1(delivery_way_id,merchant_code,provider_code,outcome,reason_code,notes,evidence_ref,confirmed_by,revision,updated_at)
 values (p_way_id,v_merchant,btrim(p_provider),v_outcome,nullif(btrim(coalesce(p_reason,'')),''),btrim(p_note),nullif(btrim(coalesce(p_evidence,'')),''),v_actor,v_next,now())
 on conflict(delivery_way_id) do update set merchant_code=excluded.merchant_code,provider_code=excluded.provider_code,outcome=excluded.outcome,reason_code=excluded.reason_code,notes=excluded.notes,evidence_ref=excluded.evidence_ref,confirmed_by=excluded.confirmed_by,revision=excluded.revision,updated_at=now();
 insert into public.be_thirdparty_cs_event_history_v1(delivery_way_id,merchant_code,provider_code,outcome,reason_code,notes,evidence_ref,confirmed_by,revision)
 values(p_way_id,v_merchant,btrim(p_provider),v_outcome,nullif(btrim(coalesce(p_reason,'')),''),btrim(p_note),nullif(btrim(coalesce(p_evidence,'')),''),v_actor,v_next);
 v_state:=case when v_merchant is null then 'ACCOUNT_RESOLUTION_REQUIRED'
 when v_outcome='DELIVERED' then 'DELIVERED_RECEIPT_AND_CHARGES_REVIEW'
 when v_outcome='RTO' then 'RTO_FEES_AND_RETURN_REVIEW'
 when v_outcome='HANDED_TO_PARTNER' then 'PARTNER_HANDOVER_REVIEW'
 else 'DELIVERY_EXCEPTION_FOLLOWUP' end;
 insert into public.be_thirdparty_finance_review_v1(delivery_way_id,merchant_code,provider_code,cs_outcome,cs_revision,finance_review_status,expected_cod_mmk,cs_confirmed_at)
 values(p_way_id,v_merchant,btrim(p_provider),v_outcome,v_next,v_state,v_cod,now())
 on conflict(delivery_way_id) do update set merchant_code=excluded.merchant_code,provider_code=excluded.provider_code,cs_outcome=excluded.cs_outcome,cs_revision=excluded.cs_revision,finance_review_status=excluded.finance_review_status,expected_cod_mmk=excluded.expected_cod_mmk,cs_confirmed_at=excluded.cs_confirmed_at,updated_at=now();
 return jsonb_build_object('ok',true,'delivery_way_id',p_way_id,'outcome',v_outcome,'revision',v_next,'merchant_code',v_merchant,'finance_review_status',v_state,'actual_settlement_posted',false);
end $function$;

-- Atomic CS outcome upload (not a cash receipt, parcel master update, handover, or settlement).
create or replace function public.be_cs_thirdparty_confirm_bulk_v2(p_rows jsonb)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare a jsonb;r jsonb;n int:=0;w text;seen text[]:='{}';
begin
 if not private.be_partner_cs_writer_v4() then raise insufficient_privilege;end if;
 if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) not between 1 and 100 then raise exception 'UPLOAD_1_TO_100_ROWS';end if;
 for a in select value from jsonb_array_elements(p_rows) order by upper(value->>'way_id') loop
  w:=upper(btrim(coalesce(a->>'way_id','')));
  if w='' or w=any(seen) then raise exception 'Duplicate or missing Way ID';end if;seen:=array_append(seen,w);
  if a->>'revision' is null then raise exception 'Expected revision is required for %',w;end if;
  r:=public.be_cs_thirdparty_confirm_v1(w,a->>'provider',a->>'outcome',a->>'reason',a->>'note',a->>'evidence',(a->>'revision')::integer);
  if r->>'ok' is distinct from 'true' then raise exception 'Way % rejected (%); no records saved',w,coalesce(r->>'error','UNKNOWN');end if;
  n:=n+1;
 end loop;
 return jsonb_build_object('ok',true,'confirmed',n,'settlement_posted',false);
end $$;
revoke all on function public.be_cs_thirdparty_confirm_bulk_v2(jsonb) from public,anon,authenticated;
grant execute on function public.be_cs_thirdparty_confirm_bulk_v2(jsonb) to authenticated,service_role;
-- Chart-defined account families, including the existing legacy posting codes.
create or replace function private.be_accounting_cash_positions_v3(p_from date,p_to date)
returns jsonb language sql stable security definer set search_path to '' as $$
 with l as materialized (
 select a.account_code,a.account_name,a.account_type,j.accounting_date,l.debit_amount,l.credit_amount
 from public.be_journal_entries j join public.be_journal_lines l on l.journal_id=j.id join public.be_chart_of_accounts a on a.id=l.account_id
 where j.status='POSTED' and j.currency_code='MMK' and j.accounting_date<=p_to
 ), cash as (
 select account_code,account_name,sum(debit_amount) inflows,sum(credit_amount) outflows,sum(debit_amount-credit_amount) net_movement,count(*) posted_lines
 from l where accounting_date>=p_from and account_type='ASSET' and account_code in ('1000','1010','1100','1110','1120','1121','111001','111002','111003','111004','111005','112001','112002','112003','112004','112005','112006','112007')
 group by 1,2
 ), categories(key,metric,codes,typ) as (values
 ('accounts_receivable_closing','Accounts receivable',array['1220','113001','113002','113003','113004','113005'],'ASSET'),
 ('accounts_payable_closing','Accounts payable',array['2000','211001','211002','211003','211004','211005'],'LIABILITY'),
 ('rider_payable_closing','Rider payable',array['2200','213001'],'LIABILITY'),
 ('cod_pending_remittance_closing','COD pending remittance',array['2500','212003'],'LIABILITY'),
 ('merchant_cod_payable_closing','Merchant COD payable',array['2100','212001'],'LIABILITY'),
 ('merchant_settlement_payable_closing','Merchant settlement payable',array['212002'],'LIABILITY'),
 ('driver_helper_payable_closing','Driver & helper payable',array['213002','213003'],'LIABILITY')
 ), positions as (
 select c.key,c.metric,coalesce(sum(case when c.typ='ASSET' then l.debit_amount-l.credit_amount else l.credit_amount-l.debit_amount end),0) amount,count(l.account_code) posted_lines
 from categories c left join l on l.account_code=any(c.codes) and l.account_type=c.typ group by c.key,c.metric
 )
 select jsonb_build_object('cash_flow',(select jsonb_build_object('inflows',coalesce(sum(inflows),0),'outflows',coalesce(sum(outflows),0),'net_movement',coalesce(sum(net_movement),0),'posted_lines',coalesce(sum(posted_lines),0),'rows',coalesce(jsonb_agg(to_jsonb(c) order by account_code),'[]'::jsonb)) from cash c),
 'receivables_payables',(select jsonb_object_agg(key,amount)||jsonb_build_object('rows',jsonb_agg(jsonb_build_object('metric',metric,'amount',amount,'posted_lines',posted_lines) order by array_position(array['accounts_receivable_closing','accounts_payable_closing','rider_payable_closing','cod_pending_remittance_closing','merchant_cod_payable_closing','merchant_settlement_payable_closing','driver_helper_payable_closing'],key))) from positions),
 'posted_journals_in_period',(select count(*) from public.be_journal_entries j where j.status='POSTED' and j.currency_code='MMK' and j.accounting_date between p_from and p_to),
 'posted_journals_through',(select count(*) from public.be_journal_entries j where j.status='POSTED' and j.currency_code='MMK' and j.accounting_date<=p_to))
$$;
revoke all on function private.be_accounting_cash_positions_v3(date,date) from public,anon,authenticated;
CREATE OR REPLACE FUNCTION public.be_accounting_periodic_report_v2(p_from date, p_to date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
declare
  v_pl jsonb;
  v_bs jsonb;
  v_cash jsonb;
  v_channels jsonb;
  v_settlement jsonb;
  v_arap jsonb;
  v_controls jsonb;
  v_journals jsonb;
  v_positions_cash jsonb;
begin
  if not public.be_accounting_can_v1('financial_reports') then
    return jsonb_build_object('ok',false,'code','UNAUTHORIZED');
  end if;
  if p_from is null or p_to is null or p_from>p_to then
    return jsonb_build_object('ok',false,'code','INVALID_PERIOD');
  end if;

  v_pl := public.be_accounting_profit_loss_v1(p_from,p_to);
  v_bs := public.be_accounting_balance_sheet_v1(p_to);

  v_positions_cash:=private.be_accounting_cash_positions_v3(p_from,p_to);
  v_cash:=v_positions_cash->'cash_flow';

  select jsonb_build_object(
    'rows',coalesce(jsonb_agg(to_jsonb(q) order by q.payment_method,q.payment_mobile_number),'[]'::jsonb),
    'total_activity',coalesce(sum(q.total_activity),0)
  ) into v_channels
  from (
    select coalesce(payment_method,'UNSPECIFIED') payment_method,payment_mobile_number,
      count(*) submissions,
      sum(delivery_fees_collected+cod_handling_fees+surcharges+cod_cash_collected_in_hand
          +accounts_receivable_invoiced+accounts_payable_incurred
          +rider_commissions_accrued+fuel_and_tolls_spent+packaging_supplies_spent+petty_cash_expenses) total_activity
    from public.finance_daily_logs
    where entry_date between p_from and p_to and soft_deleted_at is null
    group by coalesce(payment_method,'UNSPECIFIED'),payment_mobile_number
  ) q;

  select jsonb_build_object(
    'ways',count(*),
    'expected_cod',coalesce(sum(expected_cod),0),
    'reported_collected',coalesce(sum(reported_collected),0),
    'rider_remittance',coalesce(sum(rider_remittance),0),
    'settled_amount',coalesce(sum(settled_amount),0),
    'delivery_fee',coalesce(sum(delivery_fee),0),
    'variance_amount',coalesce(sum(variance_amount),0),
    'open_or_held',count(*) filter(where coalesce(settlement_status,'') not in ('SETTLED','COMPLETED','PAID')),
    'rows',coalesce(jsonb_agg(jsonb_build_object(
      'delivery_way_id',delivery_way_id,'wayplan_id',wayplan_id,'rider_name',rider_name,
      'expected_cod',expected_cod,'reported_collected',reported_collected,'rider_remittance',rider_remittance,
      'settled_amount',settled_amount,'delivery_fee',delivery_fee,'payment_mode',payment_mode,
      'proof_status',proof_status,'settlement_status',settlement_status,'variance_type',variance_type,
      'variance_amount',variance_amount,'settlement_reference',settlement_reference,'settled_at',settled_at
    ) order by coalesce(settled_at,remitted_at,delivered_at,created_at) desc),'[]'::jsonb)
  ) into v_settlement
  from public.be_finance_cod_settlements_v48
  where coalesce(settled_at,remitted_at,delivered_at,created_at)::date between p_from and p_to;

  v_arap:=v_positions_cash->'receivables_payables';

  select jsonb_build_object(
    'review_pending',count(*) filter(where review_status='REVIEW_PENDING'),
    'held',count(*) filter(where review_status='HELD'),
    'needs_review',count(*) filter(where review_status='NEEDS_REVIEW'),
    'rejected',count(*) filter(where review_status='REJECTED'),
    'approved_not_posted',count(*) filter(where review_status='APPROVED' and posted_journal_id is null),
    'open_fraud_flags',(select count(*) from public.finance_fraud_flags where status='open'),
    'high_fraud_flags',(select count(*) from public.finance_fraud_flags where status='open' and lower(severity) in ('high','critical'))
  ) into v_controls
  from public.be_accounting_events
  where event_date between p_from and p_to;

  select jsonb_build_object(
    'posted_journals',count(*),
    'reversals',count(*) filter(where reversal_of_journal_id is not null),
    'replacements',count(*) filter(where replacement_for_journal_id is not null),
    'rows',coalesce(jsonb_agg(jsonb_build_object(
      'journal_number',journal_number,'accounting_date',accounting_date,'description',description,
      'source_event_id',source_event_id,'posted_by',posted_by,'posted_at',posted_at,
      'reversal_of_journal_id',reversal_of_journal_id,'replacement_for_journal_id',replacement_for_journal_id
    ) order by accounting_date desc,journal_number desc),'[]'::jsonb)
  ) into v_journals
  from public.be_journal_entries
  where status='POSTED' and accounting_date between p_from and p_to;

  return jsonb_build_object(
    'ok',true,'from',p_from,'to',p_to,'profit_and_loss',v_pl,'balance_sheet',v_bs,'cash_flow',v_cash,
    'payment_channels',v_channels,'cod_settlement',v_settlement,'receivables_payables',v_arap,
    'controls',v_controls,'journal_register',v_journals,'posted_journals_in_period',v_positions_cash->'posted_journals_in_period','posted_journals_through',v_positions_cash->'posted_journals_through',
    'report_catalog',jsonb_build_array(
      'Profit & Loss','Cash Flow / Cash Movement','Balance Sheet','COD Settlement Summary',
      'Payment Channel Reconciliation','Cash & Wallet Position','Receivables & Payables Position',
      'Journal Register','Audit & Fraud Exception Report'
    )
  );
end;
$function$;
