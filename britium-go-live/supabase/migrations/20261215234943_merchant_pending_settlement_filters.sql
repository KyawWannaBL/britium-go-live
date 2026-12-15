CREATE OR REPLACE FUNCTION private.be_merchant_finance_workspace_impl(p_action text, p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_args jsonb := coalesce(p_payload,'{}'::jsonb);
  v_identity jsonb;
  v_code text;
  v_role text;
  v_way text := left(btrim(coalesce(v_args->>'way','')),128);
  v_search text := lower(left(btrim(coalesce(v_args->>'search','')),120));
  v_message text := btrim(coalesce(v_args->>'message',''));
  v_offset integer := greatest(0, least(100000,coalesce((v_args->>'offset')::integer,0)));
  v_id uuid;
  v_result jsonb;
  v_pickup text;
begin
  if p_action in ('finance_inbox','finance_reply') then
    select a.access_role into v_role from public.be_finance_actor_access_v3() a;
    if auth.uid() is null or upper(coalesce(v_role,'')) not in (
      'FINANCE_CREATOR','FINANCE_REVIEWER','FINANCE_APPROVER','PAYMENT_OFFICER','FINANCE_ADMIN',
      'FINANCE','FINANCE_MANAGER','ACCOUNTS','ADMIN','SUPERADMIN'
    ) then
      raise exception 'Finance access is required.' using errcode='42501';
    end if;
  else
    v_identity := private.be_merchant_portal_identity_v2();
    v_code := v_identity->>'merchant_code';
  end if;

  if p_action = 'pending' then
    with page as (
      select * from private.be_merchant_unsettled_v1 q
      where q.merchant_code=v_code
        and strpos(lower(concat_ws(' ',q.delivery_way_id,q.recipient_name,q.batch_number)),v_search)>0
        and case coalesce(nullif(v_args->>'filter',''),'all')
          when 'all' then true
          when 'ready' then q.settlement_state='READY_TO_SETTLE'
          when 'cod' then q.settlement_state='WAITING_COD_REMITTANCE'
          when 'review' then q.settlement_state in ('BATCH_UNDER_REVIEW','REVIEW_REQUIRED','ON_HOLD','UNDER_DISPUTE')
          when 'payment' then q.settlement_state in ('AWAITING_PAYMENT','PARTIALLY_PAID')
          else false
        end
        and (nullif(v_args->>'from_date','') is null
          or q.created_at >= (nullif(v_args->>'from_date','')::date::timestamp at time zone 'Asia/Yangon'))
        and (nullif(v_args->>'to_date','') is null
          or q.created_at < ((nullif(v_args->>'to_date','')::date + 1)::timestamp at time zone 'Asia/Yangon'))
      order by q.created_at desc nulls last,q.delivery_way_id limit 26 offset v_offset
    ), numbered as (
      select p.*,row_number() over(order by p.created_at desc nulls last,p.delivery_way_id) as seq from page p
    )
    select jsonb_build_object('rows',coalesce(jsonb_agg(to_jsonb(n)-'seq'-'merchant_code' order by n.seq)
      filter(where n.seq<=25),'[]'::jsonb),'has_more',count(*)>25) into v_result from numbered n;
    return v_result;
  end if;

  if p_action in ('messages','finance_inbox') then
    with page as (
      select i.id,i.merchant_code,i.merchant_name,i.delivery_way_id,i.message,i.created_at,i.reply,i.replied_at,i.delivery_way_ids
      from private.be_merchant_finance_inquiries i
      where (p_action='finance_inbox' or i.merchant_code=v_code)
        and (p_action<>'finance_inbox' or v_args->>'filter'='all' or i.replied_at is null)
        and strpos(lower(concat_ws(' ',i.delivery_way_id,array_to_string(i.delivery_way_ids,' '),i.merchant_code,i.merchant_name)),v_search)>0
      order by i.created_at desc,i.id limit 26 offset v_offset
    ), numbered as (
      select p.*,row_number() over(order by p.created_at desc,p.id) as seq from page p
    )
    select jsonb_build_object('rows',coalesce(jsonb_agg(to_jsonb(n)-'seq' order by n.seq)
      filter(where n.seq<=25),'[]'::jsonb),'has_more',count(*)>25) into v_result from numbered n;
    return v_result;
  end if;

  if p_action in ('send','finance_reply') then
    v_id := nullif(v_args->>'id','')::uuid;
    if v_id is null or length(v_message) not between 3 and 2000 then
      raise exception 'Enter a message between 3 and 2000 characters.' using errcode='22023';
    end if;
    if p_action='send' then
      if exists(select 1 from private.be_merchant_finance_inquiries i
        where i.id=v_id and i.merchant_code=v_code and i.delivery_way_id=v_way and i.message=v_message) then
        return jsonb_build_object('id',v_id);
      end if;
      if not exists(select 1 from private.be_merchant_unsettled_v1 q
        where q.merchant_code=v_code and q.delivery_way_id=v_way) then
        raise exception 'This parcel is no longer listed for your pending settlements.' using errcode='42501';
      end if;
      insert into private.be_merchant_finance_inquiries(id,merchant_code,merchant_name,delivery_way_id,message,created_by)
      values(v_id,v_code,v_identity->>'merchant_name',v_way,v_message,auth.uid()) on conflict(id) do nothing;
      if not exists(select 1 from private.be_merchant_finance_inquiries i
        where i.id=v_id and i.merchant_code=v_code and i.delivery_way_id=v_way and i.message=v_message) then
        raise exception 'Unable to record this message. Try again.' using errcode='22023';
      end if;
    else
      update private.be_merchant_finance_inquiries set reply=v_message,replied_by=auth.uid(),replied_at=now()
      where id=v_id and replied_at is null;
      if not found and not exists(select 1 from private.be_merchant_finance_inquiries
        where id=v_id and replied_by=auth.uid() and reply=v_message) then
        raise exception 'This message was already answered or is unavailable.' using errcode='22023';
      end if;
    end if;
    return jsonb_build_object('id',v_id);
  end if;

  if p_action='dashboard' then
    with parcels as (
      select distinct on (w.delivery_way_id) w.delivery_way_id, coalesce(w.last_return_scanned_at is not null
        or array[upper(w.provider_outcome),upper(w.rider_status),upper(w.status)]
          && array['RTO','RETURNED','RETURNED_TO_SENDER','RETURN_TO_SENDER'],false) as returned,
        w.delivered_at, upper(coalesce(nullif(w.provider_outcome,''),nullif(w.rider_status,''),w.status,'')) as status,
        upper(coalesce(w.dispatch_status,'')) as dispatch_status
      from private.be_merchant_shipments_v2 w where w.merchant_code=v_code
      order by w.delivery_way_id,w.updated_at desc nulls last,w.created_at desc nulls last
    )
    select jsonb_build_object('total',count(*),'delivered',count(*) filter(where not returned and (delivered_at is not null or status='DELIVERED')),
      'returned',count(*) filter(where returned),
      'in_transit',count(*) filter(where not returned and delivered_at is null and status<>'DELIVERED'
        and (status in ('OUT_FOR_DELIVERY','IN_TRANSIT','DISPATCHED','HANDED_OVER')
          or dispatch_status in ('OUT_FOR_DELIVERY','IN_TRANSIT','DISPATCHED','HANDED_OVER'))),
      'needs_review',count(*) filter(where not returned and delivered_at is null
        and status in ('REVIEW_REQUIRED','ON_HOLD','ATTEMPTED_FAILED','DELIVERY_FAILED','FAILED_DELIVERY','EXCEPTION')),
      'delivered_today',count(*) filter(where not returned
        and (delivered_at at time zone 'Asia/Yangon')::date=(now() at time zone 'Asia/Yangon')::date),
      'pending_settlement',(select count(*) from private.be_merchant_unsettled_v1 where merchant_code=v_code))
    into v_result from parcels;
    return v_result;
  end if;

  if p_action='journey' then
    select w.pickup_id into v_pickup from private.be_merchant_shipments_v2 w
      where w.merchant_code=v_code and w.delivery_way_id=v_way order by w.updated_at desc nulls last limit 1;
    if not found then raise exception 'Parcel is unavailable.' using errcode='42501'; end if;
    with detail as (
      select d.* from public.be_data_entry_parcel_details d where d.delivery_way_id=v_way and upper(btrim(d.merchant_id))=v_code
      order by d.updated_at desc nulls last limit 1
    ), pickup as (
      select p.* from public.be_portal_pickup_requests p where p.pickup_id=v_pickup and upper(btrim(p.merchant_code))=v_code
      order by p.updated_at desc nulls last limit 1
    ), events as (
      select e.* from detail d cross join lateral (values
        ('REGISTERED',coalesce(d.saved_at,d.created_at)),('WAYBILL_PRINTED',d.printed_at),('WAREHOUSE_RECEIVED',d.inbound_scanned_at),
        ('DISPATCHED',d.dispatch_scanned_at),('WAREHOUSE_RETURN',d.return_scanned_at)) e(status_code,at)
      union all
      select e.* from pickup p cross join lateral (values
        ('PICKUP_REQUESTED',p.created_at),('PICKUP_ASSIGNED',p.assigned_at),('PICKUP_COLLECTED',p.pickup_collected_at)) e(status_code,at)
      union all
      select e.* from public.be_v_harmonized_parcel_monitor_v1 m cross join lateral (values
        ('PROVIDER_HANDOVER',m.physically_handed_over_at),('DELIVERED',m.delivered_at),
        ('WAREHOUSE_RETURN',m.last_return_scanned_at)) e(status_code,at)
      where m.delivery_way_id=v_way
      union all
      select upper(t.status_code),t.created_at from public.be_parcel_status_timeline t
      where t.delivery_way_id=v_way and upper(t.status_code) in
        ('PICKUP_COLLECTED','WAREHOUSE_RECEIVED','DISPATCHED','OUT_FOR_DELIVERY','DELIVERY_FAILED','FAILED_DELIVERY',
         'ATTEMPTED_FAILED','RESCHEDULED','CUSTOMER_RESCHEDULED','DELIVERED','RTO','RETURNED_TO_SENDER','CANCELLED')
      union all
      select x.status_code,r.created_at from public.be_rider_delivery_events r
      cross join lateral (select case
        when 'DELIVERED'=any(array[upper(r.status),upper(r.event_type),upper(r.action_type)]) then 'DELIVERED'
        when array[upper(r.status),upper(r.event_type),upper(r.action_type)] &&
          array['DELIVERY_FAILED','FAILED_DELIVERY','ATTEMPTED_FAILED'] then 'DELIVERY_FAILED'
        when array[upper(r.status),upper(r.event_type),upper(r.action_type)] &&
          array['RESCHEDULED','CUSTOMER_RESCHEDULED'] then 'RESCHEDULED'
        when 'OUT_FOR_DELIVERY'=any(array[upper(r.status),upper(r.event_type),upper(r.action_type)]) then 'OUT_FOR_DELIVERY'
      end status_code) x
      where r.way_id=v_way and x.status_code is not null
    ), journey_page as (
      select distinct status_code,at from events where at is not null order by at desc,status_code limit 100
    )
    select coalesce(jsonb_agg(to_jsonb(e) order by e.at desc,e.status_code),'[]'::jsonb) into v_result from journey_page e;
    return v_result;
  end if;

  raise exception 'Unknown merchant finance action.' using errcode='22023';
end
$function$;
