-- Sole authority: Royal_Tariff.xlsx (227 unique region/destination rows, all three amounts verified).
-- Fingerprint is of the exact matched signed source rows, not the older retail copy.
do $source_check$
declare n integer; fingerprint text;
begin
 select count(*),md5(string_agg(concat_ws('|',rate_key,region_code,destination_name,royal_normal_mmk,royal_partner_base_mmk,royal_quoted_extra_kg_mmk),';' order by rate_key collate "C")) into n,fingerprint
 from private.be_royal_rate_card_20261216 where royal_normal_mmk is not null and royal_partner_base_mmk is not null and royal_quoted_extra_kg_mmk is not null;
 if n<>227 or fingerprint is distinct from '012546e4a02b75512e72a844340611d3' then raise exception 'Royal_Tariff.xlsx source fingerprint mismatch'; end if;
 update private.be_royal_rate_card_20261216 set britium_sheet_extra_kg_mmk=royal_quoted_extra_kg_mmk
 where royal_normal_mmk is not null and royal_partner_base_mmk is not null and royal_quoted_extra_kg_mmk is not null
   and britium_sheet_extra_kg_mmk is distinct from royal_quoted_extra_kg_mmk;
 get diagnostics n=row_count;
 if n<>25 then raise exception 'Unexpected weight copy changes; expected 25, found %',n; end if;
end $source_check$;

-- Synchronize exactly the 69 already-approved retail corrections with the signed carrier master.
-- No parcel, COD, ledger, settlement or user-role records are written.
do $sync$
declare n integer; fingerprint text;
begin
 with candidates as (select r.rate_key,r.catalog_destination_key,c.standard_rate_mmk::int as new_retail,r.britium_retail_base_mmk as old_retail,coalesce(s.royal_partner_base_mmk,r.royal_partner_base_mmk) as partner,coalesce(s.royal_quoted_extra_kg_mmk,r.royal_quoted_extra_kg_mmk) as extra from private.be_royal_rate_card_20261216 r join public.be_data_entry_tariff_catalog c on c.destination_key=r.catalog_destination_key left join private.be_royal_rate_card_20261216 s on s.rate_key=r.provider_source_rate_key where c.is_active and c.provider_code='ROYAL EXPRESS' and c.standard_rate_mmk=coalesce(s.royal_normal_mmk,r.royal_normal_mmk) and c.standard_rate_mmk<>r.britium_retail_base_mmk and coalesce(s.royal_partner_base_mmk,r.royal_partner_base_mmk)>0 and coalesce(s.royal_quoted_extra_kg_mmk,r.royal_quoted_extra_kg_mmk)>0)
 select count(*),md5(string_agg(concat_ws('|',rate_key,catalog_destination_key,old_retail,new_retail,partner,extra),';' order by rate_key collate "C")) into n,fingerprint from candidates;
 if n<>69 or fingerprint is distinct from '288d9228169c9f8125e8956b510540fe' then raise exception 'Approved Royal rate set changed; re-verify source before sync'; end if;
 with candidates as (select r.rate_key,r.catalog_destination_key,c.standard_rate_mmk::int as new_retail,r.britium_retail_base_mmk as old_retail,coalesce(s.royal_partner_base_mmk,r.royal_partner_base_mmk) as partner,coalesce(s.royal_quoted_extra_kg_mmk,r.royal_quoted_extra_kg_mmk) as extra from private.be_royal_rate_card_20261216 r join public.be_data_entry_tariff_catalog c on c.destination_key=r.catalog_destination_key left join private.be_royal_rate_card_20261216 s on s.rate_key=r.provider_source_rate_key where c.is_active and c.provider_code='ROYAL EXPRESS' and c.standard_rate_mmk=coalesce(s.royal_normal_mmk,r.royal_normal_mmk) and c.standard_rate_mmk<>r.britium_retail_base_mmk and coalesce(s.royal_partner_base_mmk,r.royal_partner_base_mmk)>0 and coalesce(s.royal_quoted_extra_kg_mmk,r.royal_quoted_extra_kg_mmk)>0), changed as (
 update private.be_royal_rate_card_20261216 r set britium_retail_base_mmk=c.new_retail from candidates c
 where r.rate_key=c.rate_key and r.catalog_destination_key=c.catalog_destination_key and r.britium_retail_base_mmk=c.old_retail
 returning r.rate_key) select count(*) into n from changed;
 if n<>69 then raise exception 'Expected exactly 69 confirmed rate corrections, found %',n; end if;
end $sync$;

create table private.be_royal_claim_review_events_v2(
  delivery_way_id text not null,
  revision integer not null check(revision>0),
  action text not null check(action in ('ADD','SAVE','DELETE')),
  actor_id uuid not null,
  recorded_at timestamptz not null default clock_timestamp(),
  reason text not null check(length(reason) between 8 and 1000),
  source_updated_at timestamptz,
  review_input jsonb not null check(jsonb_typeof(review_input)='object'),
  quote_snapshot jsonb not null check(jsonb_typeof(quote_snapshot)='object'),
  primary key(delivery_way_id,revision)
);
alter table private.be_royal_claim_review_events_v2 enable row level security;
revoke all on private.be_royal_claim_review_events_v2 from public,anon,authenticated,service_role;

-- The private worker is the only writer; public wrapper runs as caller. Explicit role and territory
-- checks precede any disclosure. This function has no ledger or parcel mutation path.
create function private.be_finance_royal_claim_review_v2(p_action text,p_way_id text,p_input jsonb,p_revision integer,p_reason text)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare
  actor uuid;
  wid text:=upper(btrim(coalesce(p_way_id,'')));
  act text:=upper(btrim(coalesce(p_action,'')));
  row_data public.be_data_entry_parcel_details%rowtype;
  prev private.be_royal_claim_review_events_v2%rowtype;
  n integer; provider text; state text; posted boolean;
  current_rev integer:=0; active_draft boolean:=false;
  original jsonb; data jsonb; quote jsonb; source jsonb; history jsonb;
  reason text:=btrim(coalesce(p_reason,''));
  input_item text; input_weight text;
begin
  actor:=private.be_require_third_party_finance();
  if actor is null then raise exception 'Finance access required' using errcode='42501'; end if;
  if act not in ('LOAD','QUOTE','ADD','SAVE','DELETE') or wid !~ '^[A-Z0-9-]{4,80}$' then
    raise exception 'Enter a valid System Way ID and action' using errcode='22023'; end if;
  if act in ('ADD','SAVE','DELETE') then perform pg_advisory_xact_lock(hashtextextended('royal-claim-review:'||wid,0)); end if;
  select count(*) into n from public.be_data_entry_parcel_details d
   where d.delivery_way_id=wid and public.be_employee_can_access_territory(null::uuid,
       (select p.branch_code from public.be_portal_pickup_requests p where p.pickup_id=d.pickup_id limit 1),d.township,'read');
  if n<>1 then raise exception 'No unique accessible System Way ID. Check the approved System WayID column; manual IDs are not interchangeable.' using errcode='22023'; end if;
  select d.* into strict row_data from public.be_data_entry_parcel_details d where d.delivery_way_id=wid
    and public.be_employee_can_access_territory(null::uuid,(select p.branch_code from public.be_portal_pickup_requests p where p.pickup_id=d.pickup_id limit 1),d.township,'read');
  select count(*),min(s.provider_code) into n,provider from private.be_third_party_way_settlements s where s.delivery_way_id=wid;
  if n>1 then raise exception 'Multiple posted settlements require Finance investigation'; end if;
  posted:=n=1 or upper(coalesce(row_data.finance_status,'')) in ('POSTED','SETTLED','PAID','CONFIRMED');
  if n=0 then
    select count(*),min(q.provider_code),min(q.outcome) into n,provider,state
      from private.be_third_party_way_settlement_queue q where q.delivery_way_id=wid;
    if n<>1 then raise exception 'No unique third-party Finance record. Confirm provider custody first.'; end if;
  end if;
  if upper(coalesce(provider,''))<>'ROYAL EXPRESS'
    or upper(coalesce(nullif(row_data.financial_quote->>'service_provider_code',''),'ROYAL EXPRESS'))<>'ROYAL EXPRESS' then
    raise exception 'Provider assignment is not verified as Royal Express'; end if;
  state:=case when upper(coalesce(state,row_data.parcel_status,'')) in ('DELIVERED','COMPLETED') then 'COMPLETED'
    when upper(coalesce(state,row_data.parcel_status,'')) in ('RETURNED','RTO','RETURN_TO_SENDER') then 'RTO'
    when upper(coalesce(state,row_data.parcel_status,'')) in ('CANCELED','CANCELLED') then 'CANCELLED' else 'PENDING' end;
  original:=jsonb_build_object('item_price',coalesce(row_data.item_price,0),'weight_kg',greatest(3,coalesce(row_data.weight_kg,3)),
    'payment_mode',case when row_data.amount_entry_type='EXACT_COLLECTION_AMOUNT' then 'EXACT_COLLECTION'
      when row_data.amount_entry_type='DELIVERY_CHARGE_ONLY' then 'DELIVERY_CHARGES_ONLY' else 'AUTOMATIC' end,
    'outcome',state,'exact_recipient_logistics',null,'verified_carrier_rto_cost',null,'duplicate_or_split',false);
  source:=jsonb_build_object('way_id',wid,'township',row_data.township,'merchant',row_data.merchant_id,
    'declared_delivery',coalesce(row_data.delivery_charges,row_data.delivery_fee,0),'actual_finance_status',row_data.finance_status,
    'system_outcome',state,'posted',posted,'updated_at',row_data.updated_at,'original',original);
  select * into prev from private.be_royal_claim_review_events_v2 where delivery_way_id=wid order by revision desc limit 1;
  if found then current_rev:=prev.revision;active_draft:=prev.action<>'DELETE';end if;
  if act='LOAD' then data:=case when active_draft then prev.review_input else original end;
  elsif act='DELETE' then data:=prev.review_input;
  else
    if jsonb_typeof(p_input) is distinct from 'object' then raise exception 'Review input required'; end if;
    if coalesce(p_input->>'payment_mode','') not in ('AUTOMATIC','ALL_PAID','ITEM_PRICE_PLUS_DELIVERY','ITEM_PRICE_ONLY','DELIVERY_CHARGES_ONLY','EXACT_COLLECTION')
      or coalesce(p_input->>'outcome','') not in ('PENDING','COMPLETED','RTO','RTO_CARRIER_EVIDENCE','CANCELLED') then
      raise exception 'Invalid review payment mode or outcome'; end if;
    if exists(select 1 from unnest(array['item_price','weight_kg','exact_recipient_logistics','verified_carrier_rto_cost']) k
         where nullif(btrim(p_input->>k),'') is not null and (p_input->>k !~ '^[0-9]{1,12}([.][0-9]{1,3})?$')) then
         raise exception 'Use valid nonnegative numerical values'; end if;
    input_item:=coalesce(nullif(p_input->>'item_price',''),'0'); input_weight:=coalesce(nullif(p_input->>'weight_kg',''),'3');
    data:=jsonb_build_object('item_price',input_item::numeric,'weight_kg',greatest(3,input_weight::numeric),
     'payment_mode',p_input->>'payment_mode','outcome',p_input->>'outcome',
     'exact_recipient_logistics',nullif(p_input->>'exact_recipient_logistics','')::numeric,
     'verified_carrier_rto_cost',nullif(p_input->>'verified_carrier_rto_cost','')::numeric,
     'duplicate_or_split',coalesce(p_input->>'duplicate_or_split','false')='true');
  end if;
  if data is null then raise exception 'No active review to remove'; end if;
  quote:=private.be_royal_claim_quote_v1(data||jsonb_build_object('destination',row_data.township,'merchant_code',row_data.merchant_id,
    'declared_delivery',coalesce(row_data.delivery_charges,row_data.delivery_fee,0),
    'already_posted',posted,
    'product_value_required',row_data.amount_entry_type='EXACT_COLLECTION_AMOUNT' and coalesce(row_data.cod_amount,0)>0
      and coalesce((data->>'item_price')::numeric,0)=0));
  if act in ('ADD','SAVE','DELETE') then
    if posted then raise exception 'Posted settlement: allocation is read-only. Use authorized Finance adjustment workflow.' using errcode='42501'; end if;
    if current_rev is distinct from p_revision then raise exception 'Another staff member changed this review. Reload before saving.' using errcode='40001'; end if;
    if (act='ADD' and active_draft) or (act in ('SAVE','DELETE') and not active_draft) then raise exception 'Review state changed. Reload first.'; end if;
    if length(reason) not between 8 and 1000 then raise exception 'Enter an evidence reference or reason (8–1000 characters).';end if;
    if act<>'DELETE' and not coalesce((quote->>'ok')::boolean,false) then raise exception 'Correct invalid review inputs before saving.'; end if;
    current_rev:=current_rev+1;
    insert into private.be_royal_claim_review_events_v2(delivery_way_id,revision,action,actor_id,reason,source_updated_at,review_input,quote_snapshot)
     values(wid,current_rev,act,actor,reason,row_data.updated_at,data,quote);
    active_draft:=act<>'DELETE';
    if act='DELETE' then data:=original;quote:=private.be_royal_claim_quote_v1(data||jsonb_build_object('destination',row_data.township,'merchant_code',row_data.merchant_id,'declared_delivery',coalesce(row_data.delivery_charges,row_data.delivery_fee,0),'already_posted',posted,'product_value_required',row_data.amount_entry_type='EXACT_COLLECTION_AMOUNT' and coalesce(row_data.cod_amount,0)>0 and coalesce(row_data.item_price,0)=0));end if;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('revision',h.revision,'action',h.action,'recorded_at',h.recorded_at,'reason',h.reason,'actor_id',h.actor_id) order by h.revision desc),'[]'::jsonb)
   into history from (select * from private.be_royal_claim_review_events_v2 where delivery_way_id=wid order by revision desc limit 20) h;
  return jsonb_build_object('source',source,'input',data,'quote',quote,'revision',current_rev,'has_saved_review',active_draft,
    'source_changed',active_draft and prev.source_updated_at is distinct from row_data.updated_at and act in ('LOAD','QUOTE'),
    'history',history,'posting_allowed',false);
end $fn$;
revoke all on function private.be_finance_royal_claim_review_v2(text,text,jsonb,integer,text) from public,anon,authenticated,service_role;
grant execute on function private.be_finance_royal_claim_review_v2(text,text,jsonb,integer,text) to authenticated;
create function public.be_finance_royal_claim_review_v2(p_action text,p_way_id text,p_input jsonb default '{}'::jsonb,p_revision integer default 0,p_reason text default '')
returns jsonb language sql security invoker set search_path='' as $wrapper$
  select private.be_finance_royal_claim_review_v2(p_action,p_way_id,p_input,p_revision,p_reason)
$wrapper$;
revoke all on function public.be_finance_royal_claim_review_v2(text,text,jsonb,integer,text) from public,anon,authenticated,service_role;
grant execute on function public.be_finance_royal_claim_review_v2(text,text,jsonb,integer,text) to authenticated;
do $checks$
begin
 if has_function_privilege('anon','public.be_finance_royal_claim_review_v2(text,text,jsonb,integer,text)','execute') or
   has_table_privilege('authenticated','private.be_royal_claim_review_events_v2','insert') then raise exception 'Review access regression';end if;
end $checks$;
