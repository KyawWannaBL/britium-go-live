create table private.be_merchant_operation_replies (
  id uuid primary key default gen_random_uuid(),
  merchant_code text not null,
  delivery_way_id text not null,
  activity_date date not null,
  message text not null check(char_length(message) between 1 and 1000),
  sent_at timestamptz not null default now(),
  sent_by uuid not null
);
create index be_merchant_operation_replies_way_date
on private.be_merchant_operation_replies(merchant_code,delivery_way_id,activity_date,sent_at desc);
alter table private.be_merchant_operation_replies enable row level security;
revoke all on private.be_merchant_operation_replies from public,anon,authenticated;

create function private.be_notify_assigned_way_team(p_way text,p_key text,p_title text,p_message text)
returns boolean language plpgsql security definer set search_path='' as $$
declare v_job record;
begin
  select j.pickup_id,j.delivery_way_id,
         coalesce(nullif(btrim(j.rider_code),''),nullif(btrim(j.driver_code),'')) as field_code
    into v_job
    from public.be_v_rider_delivery_wayplan_jobs j
    where j.delivery_way_id=p_way and j.delivered_at is null
      and upper(coalesce(j.wayplan_status,'')) not in ('CANCELLED','CANCELED','COMPLETED','CLOSED','REJECTED')
      and upper(coalesce(j.stop_status,'')) not in ('DELIVERED','CANCELLED','CANCELED','RTO','RETURNED')
    order by j.wayplan_created_at desc nulls last,j.id desc limit 1;
  if v_job.field_code is null then return false; end if;
  insert into public.be_app_notifications
    (target_user_code,target_workforce_code,pickup_id,waybill_no,title,message,body,is_read,notification_type,event_key,source_table,source_key)
  values(v_job.field_code,v_job.field_code,v_job.pickup_id,p_way,p_title,p_message,p_message,false,
         'WAY_OPERATION_UPDATE',p_key,'merchant_operations',p_way)
  on conflict do nothing;
  return true;
end $$;
revoke all on function private.be_notify_assigned_way_team(text,text,text,text) from public,anon,authenticated;

create function private.be_merchant_operations_items(p_merchant text)
returns table(delivery_way_id text,activity_date date,happened_at timestamptz,source text,outcome text,
  customer_exception text,merchant_message text,merchant_decision text,revision integer,can_call boolean)
language sql stable security definer set search_path='' as $$
with owned as materialized (
  select distinct on (m.delivery_way_id) m.delivery_way_id,m.delivered_at,m.last_return_scanned_at,m.recipient_phone,m.status
  from private.be_merchant_shipments_v2 m
  where upper(btrim(m.merchant_code))=p_merchant
    and not exists(select 1 from private.be_merchant_shipments_v2 x where x.delivery_way_id=m.delivery_way_id
                   and upper(btrim(x.merchant_code)) is distinct from p_merchant)
  order by m.delivery_way_id,m.updated_at desc nulls last
), alerts as (
  select u.delivery_way_id,u.activity_date,u.updated_at as happened_at,'Customer Service'::text as source,
    u.outcome,u.customer_exception,u.merchant_message,u.merchant_decision,u.revision
  from private.be_daily_merchant_parcel_updates u join owned o using(delivery_way_id)
  where u.merchant_code=p_merchant and (u.activity_date>=timezone('Asia/Yangon',now())::date-14
    or (u.customer_exception is not null and u.merchant_decision is null))
  union all
  select e.delivery_way_id,timezone('Asia/Yangon',e.created_at)::date,e.created_at,'Delivery exception',
    coalesce(nullif(e.mapped_status,''),'DELIVERY_EXCEPTION'),e.exception_code,null,null,0
  from public.be_parcel_exception_events e join owned o using(delivery_way_id)
  where upper(btrim(e.merchant_code))=p_merchant and e.resolved_at is null
    and e.created_at>=now()-interval '14 days'
  union all
  select a.delivery_way_id,timezone('Asia/Yangon',a.created_at)::date,a.created_at,'Rider delivery attempt',
    a.result_status,null,null,null,0
  from public.be_delivery_attempt_events_v39 a join owned o using(delivery_way_id)
  where a.result_status='ATTEMPTED_FAILED' and a.created_at>=now()-interval '14 days'
), primary_alert as (
  select distinct on (a.delivery_way_id,a.activity_date) a.* from alerts a
  order by a.delivery_way_id,a.activity_date,
    case a.source when 'Customer Service' then 0 when 'Delivery exception' then 1 else 2 end,a.happened_at desc
)
select a.*, a.outcome not in ('DELIVERED','RTO','RETURNED','RETURN_RECEIVED','HANDED_TO_PARTNER')
  and o.delivered_at is null and o.last_return_scanned_at is null
  and upper(coalesce(o.status,'')) not in ('DELIVERED','RTO','RETURNED','CANCELLED','CANCELED')
  and nullif(btrim(o.recipient_phone),'') is not null
from primary_alert a join owned o using(delivery_way_id);
$$;
revoke all on function private.be_merchant_operations_items(text) from public,anon,authenticated;

create function public.be_merchant_operation_notifications(p_action text,p_payload jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_code text;
  v_way text := upper(btrim(p_payload->>'way_id'));
  v_date date := nullif(p_payload->>'date','')::date;
  v_message text := nullif(btrim(p_payload->>'message'),'');
  v_phone text;
  v_reply uuid;
  v_alert record;
begin
  if auth.uid() is null then raise exception 'Sign in to continue.' using errcode='42501'; end if;
  v_code:=nullif(private.be_merchant_portal_identity_v2()->>'merchant_code','');
  if v_code is null then raise exception 'Merchant access is required.' using errcode='42501'; end if;
  if p_action='list' then
    return (select jsonb_build_object('items',coalesce(jsonb_agg(to_jsonb(n) order by n.happened_at desc,n.delivery_way_id),'[]'))
      from (select a.*,r.message as latest_reply from private.be_merchant_operations_items(v_code) a
        left join lateral (select r.message from private.be_merchant_operation_replies r
          where r.merchant_code=v_code and r.delivery_way_id=a.delivery_way_id and r.activity_date=a.activity_date
          order by r.sent_at desc,r.id desc limit 1) r on true
        order by a.happened_at desc,a.delivery_way_id limit 100) n);
  end if;
  select a.* into v_alert from private.be_merchant_operations_items(v_code) a where a.delivery_way_id=v_way and a.activity_date=v_date;
  if not found then raise exception 'This update is unavailable.' using errcode='42501'; end if;
  if p_action='phone' and v_alert.can_call then
    select regexp_replace(split_part(m.recipient_phone,'/',1),'[[:space:]().-]','','g') into v_phone
    from private.be_merchant_shipments_v2 m
    where m.delivery_way_id=v_way and upper(btrim(m.merchant_code))=v_code
    order by m.updated_at desc nulls last limit 1;
    if v_phone ~ '^\+?[0-9]{6,16}$' then return jsonb_build_object('phone',v_phone); end if;
    raise exception 'No callable recipient number is available.';
  end if;
  if p_action='reply' and char_length(v_message) between 1 and 1000 then
    -- A per-Way lock makes accidental retries idempotent for the same message.
    perform pg_advisory_xact_lock(hashtextextended('merchant-operations-reply:'||v_code||':'||v_way||':'||v_date,0));
    if exists(select 1 from private.be_merchant_operation_replies
              where merchant_code=v_code and delivery_way_id=v_way and activity_date=v_date
                and sent_by=auth.uid() and message=v_message and sent_at>=now()-interval '1 minute') then
      return jsonb_build_object('ok',true);
    end if;
    insert into private.be_merchant_operation_replies(merchant_code,delivery_way_id,activity_date,message,sent_by)
      values(v_code,v_way,v_date,v_message,auth.uid()) returning id into v_reply;
    perform private.be_notify_assigned_way_team(v_way,'MERCHANT_OPERATION_REPLY:'||v_reply,
      'Merchant replied · '||v_way,v_message);
    return jsonb_build_object('ok',true);
  end if;
  raise exception 'This action is unavailable or the reply is empty.';
end $$;
revoke all on function public.be_merchant_operation_notifications(text,jsonb) from public,anon;
grant execute on function public.be_merchant_operation_notifications(text,jsonb) to authenticated;

do $patch$
declare v_def text; v_marker text;
begin
  v_def:=pg_get_functiondef('private.be_daily_merchant_parcel_activity(text,jsonb)'::regprocedure);
  v_marker:='  v_changed integer;';
  if strpos(v_def,v_marker)=0 then raise exception 'Customer Service activity declaration changed.'; end if;
  v_def:=replace(v_def,v_marker,v_marker||E'\n  v_forwarded boolean;');
  v_marker:='  IF p_action IN (''cs_lookup'', ''cs_save'') THEN';
  if strpos(v_def,v_marker)=0 then raise exception 'Customer Service access contract changed.'; end if;
  v_def:=replace(v_def,v_marker,$inbox$
  if p_action='cs_replies' then
    v_role:=lower(regexp_replace(btrim(coalesce(public.be_current_user_role(),public.be_current_role(),'')), '[ _-]+', '_', 'g'));
    if v_role not in ('customer_service','cs','support','super_admin','superadmin','admin','app_owner') then
      raise exception 'Customer Service access is required.' using errcode='42501';
    end if;
    return (select jsonb_build_object('items',coalesce(jsonb_agg(to_jsonb(i) order by i.sent_at desc),'[]'))
      from (select r.id,r.delivery_way_id,r.activity_date,r.merchant_code,r.message,r.sent_at
        from private.be_merchant_operation_replies r
        join lateral (
          select d.pickup_id,d.township from public.be_data_entry_parcel_details d
          where d.delivery_way_id=r.delivery_way_id and upper(btrim(d.merchant_id))=r.merchant_code
            and not exists(select 1 from public.be_data_entry_parcel_details x where x.delivery_way_id=d.delivery_way_id
                      and upper(btrim(x.merchant_id)) is distinct from r.merchant_code)
          order by d.updated_at desc nulls last limit 1
        ) d on true
        left join lateral (
          select p.branch_code,coalesce(p.delivery_township,p.pickup_township,d.township) as township
          from public.be_portal_pickup_requests p
          where d.pickup_id in (p.pickup_id,p.pickup_way_id,p.canonical_pickup_id)
            and upper(btrim(p.merchant_code))=r.merchant_code
          order by (p.pickup_id=d.pickup_id) desc,p.pickup_id limit 1
        ) p on true
        where r.sent_at>=now()-interval '14 days' and private.be_current_operational_way_v1(r.delivery_way_id)
          and (public.be_customer_service_can_manage_pickup_request(p.branch_code,coalesce(p.township,d.township),'read')
            or public.be_employee_can_access_territory(null,p.branch_code,coalesce(p.township,d.township),'read'))
        order by r.sent_at desc,r.id desc limit 50) i);
  end if;

$inbox$||v_marker);
  v_marker:='    IF p_action = ''cs_save'' THEN';
  if strpos(v_def,v_marker)=0 then raise exception 'Customer Service save contract changed.'; end if;
  v_def:=replace(v_def,v_marker,v_marker||$access$
      if not coalesce(public.be_customer_service_can_manage_pickup_request(v_branch,v_township,'update')
        or public.be_employee_can_access_territory(null,v_branch,v_township,'update'),false) then
        raise exception 'Customer Service update permission is required.' using errcode='42501';
      end if;
$access$);

  v_marker:='    SELECT to_jsonb(u) - ''updated_by'' - ''decided_by'' INTO v_data';
  if strpos(v_def,v_marker)=0 then raise exception 'Customer Service activity lookup changed.'; end if;
  v_def:=replace(v_def,v_marker,$sync$
    if p_action='cs_save' and coalesce(p_payload->>'notify_rider','false')='true' then
      v_forwarded:=private.be_notify_assigned_way_team(v_way,
        'CS_WAY_UPDATE:'||v_code||':'||v_way||':'||v_day||':'||(select u.revision from private.be_daily_merchant_parcel_updates u
          where u.merchant_code=v_code and u.delivery_way_id=v_way and u.activity_date=v_day),
        'Customer Service · '||v_way,v_message);
    end if;

$sync$||v_marker);
  v_marker:='''branch'',coalesce(v_region,v_branch),''update'',v_data)';
  if strpos(v_def,v_marker)=0 then raise exception 'Customer Service activity response changed.'; end if;
  v_def:=replace(v_def,v_marker,$lookup$
'branch',coalesce(v_region,v_branch),'update',v_data,'rider_alerted',v_forwarded,
      'rider_attempts',coalesce((select jsonb_agg(to_jsonb(a) order by a.created_at desc) from (
        select a.created_at,a.result_status,a.reason from public.be_delivery_attempt_events_v39 a
        where a.delivery_way_id=v_way order by a.created_at desc limit 5) a),'[]'::jsonb),
      'operation_replies',coalesce((select jsonb_agg(to_jsonb(r) order by r.sent_at desc) from (
        select r.sent_at,r.message from private.be_merchant_operation_replies r
        where r.merchant_code=v_code and r.delivery_way_id=v_way order by r.sent_at desc limit 10) r),'[]'::jsonb))
$lookup$);
  execute v_def;
end
$patch$;
