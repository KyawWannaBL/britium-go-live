-- Use Finance and Branch Office server-side scopes for parcel evidence access.
create or replace function private.be_staff_parcel_photo_gallery(
  p_from date, p_through date, p_merchant text, p_reference text,
  p_kind text, p_offset integer, p_branch text
)
returns table (
  photo_id text, evidence_kind text, photo_at timestamptz, photo_ref text,
  way_id text, pickup_id text, parcel_sequence integer, merchant_name text, merchant_code text
)
language plpgsql
stable
security invoker
set search_path = pg_catalog
as $function$
declare
  v_base_role text := lower(regexp_replace(btrim(coalesce(public.be_current_role(), '')), '[ _-]+', '_', 'g'));
  v_role text := lower(regexp_replace(btrim(coalesce(
    nullif(public.be_current_user_role(), ''), public.be_current_role(), ''
  )), '[ _-]+', '_', 'g'));
  v_reference text := nullif(upper(btrim(p_reference)), '');
  v_merchant text := nullif(upper(btrim(p_merchant)), '');
  v_from timestamptz := p_from::timestamp at time zone 'Asia/Yangon';
  v_until timestamptz := (p_through + 1)::timestamp at time zone 'Asia/Yangon';
  v_admin boolean := v_role in ('superadmin','super_admin','app_owner','sys');
  v_branch_role boolean := v_base_role in ('branch_manager','branch_office_manager','branch_staff','branch_admin','branch_office')
    or v_role in ('branch_manager','branch_office_manager','branch_staff','branch_admin','branch_office');
  v_finance boolean := v_role in ('finance','finance_user','finance_manager','accountant');
  v_requested_branch text := nullif(upper(btrim(p_branch)), '');
  v_scope text := v_requested_branch;
  v_branches text[];
begin
  if auth.uid() is null or not (v_admin or v_branch_role or v_finance or v_role in (
    'admin','operations_admin','operations','operation_manager','operations_manager','ops_manager','supervisor',
    'customer_service','cs','support','data_entry','encoder','warehouse','warehouse_staff','warehouse_supervisor','warehouse_lead','sorter'
  )) then
    raise exception 'PARCEL_PHOTO_ACCESS_REQUIRED' using errcode = '42501';
  end if;

  if p_from > p_through or coalesce(p_offset,0) < 0
    or length(coalesce(p_reference,'')) > 100 or length(coalesce(p_merchant,'')) > 150
    or (p_kind is not null and p_kind not in ('PICKUP','DELIVERY')) then
    raise exception 'INVALID_PARCEL_PHOTO_FILTERS' using errcode = '22023';
  end if;

  if v_branch_role then
    v_scope := public.be_branch_scope_v1(null);
    if v_scope is null or (v_requested_branch is not null and v_requested_branch <> v_scope) then
      raise exception 'BRANCH_SCOPE_DENIED' using errcode = '42501';
    end if;
  elsif v_finance then
    v_scope := public.be_branch_control_scope_v1(v_scope);
  end if;

  select array_agg(distinct upper(btrim(a.branch_code))) into v_branches
  from public.be_user_account_registry a
  where a.auth_user_id = auth.uid() and a.active and a.is_active and lower(a.status) = 'active'
    and lower(regexp_replace(btrim(a.role_code), '[ _-]+', '_', 'g')) = case
      when v_role in ('cs','support') then 'customer_service'
      when v_role = 'encoder' then 'data_entry'
      when v_role in ('warehouse_staff','warehouse_supervisor','warehouse_lead','sorter') then 'warehouse'
      else v_role end
    and nullif(btrim(a.branch_code),'') is not null;

  return query
  with evidence as (
    select 'pickup:' || v.id::text as id, 'PICKUP'::text as kind,
      coalesce(v.photo_taken_at,v.verified_at,v.created_at) as captured,
      coalesce(nullif(btrim(v.proof_photo_url),''),nullif(btrim(v.proof_photo_path),'')) as ref,
      v.delivery_way_id as way, v.pickup_id as batch, v.parcel_sequence as seq, v.merchant_code as merchant,
      null::text as branch, null::text as township
    from public.be_pickup_parcel_verifications v
    where p_kind is null or p_kind = 'PICKUP'
    union all
    select 'registered:' || d.id::text, 'PICKUP', coalesce(d.saved_at,d.created_at),
      nullif(btrim(d.proof_photo_path),''), d.delivery_way_id,d.pickup_id,d.parcel_sequence,
      d.merchant_id::text, null::text, d.township
    from public.be_data_entry_parcel_details d
    where (p_kind is null or p_kind = 'PICKUP') and nullif(btrim(d.proof_photo_path),'') is not null
    union all
    select 'delivery:' || s.id::text, 'DELIVERY', coalesce(s.delivered_at,s.rider_action_at,s.updated_at,s.created_at),
      coalesce(nullif(btrim(s.rider_proof_url),''),nullif(btrim(s.proof_url),'')),
      s.delivery_way_id,s.pickup_id,null::integer,null::text,
      nullif(btrim(s.branch_code),''),s.township
    from public.be_wayplan_dispatch_stops s
    where p_kind is null or p_kind = 'DELIVERY'
    union all
    select 'delivery-proof:' || e.id::text, 'DELIVERY',e.created_at,
      coalesce(nullif(btrim(e.proof_photo_url),''),nullif(btrim(e.proof_photo_data_url),'')),
      e.delivery_way_id,e.pickup_id,null::integer,null::text,null::text,null::text
    from public.be_delivery_proofs e
    where p_kind is null or p_kind = 'DELIVERY'
  ), matched as (
    select e.id,e.kind,e.captured,
      case when e.ref ~ '^https?://' then regexp_replace(e.ref,'[?#].*$','') else e.ref end as ref,
      coalesce(nullif(d.delivery_way_id,''),nullif(e.way,'')) as way,
      coalesce(nullif(d.pickup_id,''),nullif(e.batch,'')) as batch,
      coalesce(d.parcel_sequence,e.seq) as seq,
      coalesce(nullif(d.financial_quote->>'source_merchant_name',''),nullif(p.merchant_name,''),
        nullif(e.merchant,''),d.merchant_id::text) as merchant_name,
      coalesce(nullif(btrim(d.financial_quote->>'source_merchant_code'),''),
        nullif(btrim(d.merchant_id::text),''),nullif(btrim(e.merchant),''),nullif(btrim(p.merchant_code),'')) as merchant_code,
      case when e.kind = 'PICKUP' then coalesce(nullif(btrim(p.branch_code),''),e.branch,b.branch)
        else coalesce(e.branch,b.branch,nullif(btrim(p.branch_code),'')) end as branch,
      case when e.kind = 'PICKUP' then coalesce(p.pickup_township,d.township,e.township)
        else coalesce(d.township,e.township,p.pickup_township) end as township
    from evidence e
    left join lateral (
      select d0.* from public.be_data_entry_parcel_details d0
      where (e.kind = 'PICKUP' and d0.pickup_id=e.batch and d0.parcel_sequence=e.seq)
        or (e.kind = 'DELIVERY' and d0.delivery_way_id=e.way)
      order by d0.updated_at desc nulls last, d0.id limit 1
    ) d on true
    left join lateral (
      select p0.merchant_name,p0.merchant_code,p0.branch_code,p0.pickup_township
      from public.be_portal_pickup_requests p0 where p0.pickup_id=coalesce(nullif(d.pickup_id,''),nullif(e.batch,''))
      order by p0.updated_at desc nulls last limit 1
    ) p on true
    cross join lateral (select case when d.id is not null then public.be_cs_resolve_parcel_branch(to_jsonb(d)) end as branch) b
    where e.ref is not null and e.captured is not null
      and (v_from is null or e.captured >= v_from)
      and (v_until is null or e.captured < v_until)
      and (v_reference is null or strpos(upper(coalesce(e.way,'')),v_reference)>0
        or strpos(upper(coalesce(e.batch,'')),v_reference)>0
        or strpos(upper(coalesce(d.delivery_way_id,'')),v_reference)>0
        or strpos(upper(coalesce(d.pickup_id,'')),v_reference)>0)
  ), visible as (
    select distinct on (m.kind, m.ref, coalesce(m.way,m.batch), m.seq) m.*
    from matched m
    where (v_merchant is null or upper(m.merchant_code) = v_merchant)
      and (v_scope is null or upper(btrim(m.branch)) = v_scope
        or (m.way is not null and public.be_branch_parcel_at_v1(m.way,v_scope)))
      and (v_admin or v_branch_role or v_finance or upper(btrim(m.branch)) = any(v_branches)
        or public.be_employee_can_access_territory(null::uuid,m.branch,m.township,'read'))
    order by m.kind,m.ref,coalesce(m.way,m.batch),m.seq,m.captured desc,m.id
  )
  select v.id,v.kind,v.captured,v.ref,v.way,v.batch,v.seq,v.merchant_name,v.merchant_code
  from visible v order by v.captured desc,v.id
  limit 21 offset coalesce(p_offset,0);
end;
$function$;

revoke all on function private.be_staff_parcel_photo_gallery(date,date,text,text,text,integer,text) from public, anon, authenticated;

create or replace function public.be_parcel_photo_gallery_v1(
  p_from date default null, p_through date default null, p_merchant text default null,
  p_reference text default null, p_kind text default null, p_offset integer default 0
)
returns table (
  photo_id text, evidence_kind text, photo_at timestamptz, photo_ref text,
  way_id text, pickup_id text, parcel_sequence integer, merchant_name text, merchant_code text
)
language sql stable security definer set search_path = pg_catalog
as $function$
  select * from private.be_staff_parcel_photo_gallery(p_from,p_through,p_merchant,p_reference,p_kind,p_offset,null);
$function$;

create or replace function public.be_branch_parcel_photo_gallery_v1(
  p_branch text, p_from date default null, p_through date default null, p_merchant text default null,
  p_reference text default null, p_kind text default null, p_offset integer default 0
)
returns table (
  photo_id text, evidence_kind text, photo_at timestamptz, photo_ref text,
  way_id text, pickup_id text, parcel_sequence integer, merchant_name text, merchant_code text
)
language sql stable security definer set search_path = pg_catalog
as $function$
  select * from private.be_staff_parcel_photo_gallery(p_from,p_through,p_merchant,p_reference,p_kind,p_offset,p_branch);
$function$;

revoke all on function public.be_branch_parcel_photo_gallery_v1(text,date,date,text,text,text,integer) from public, anon;
grant execute on function public.be_branch_parcel_photo_gallery_v1(text,date,date,text,text,text,integer) to authenticated;
revoke all on function public.be_parcel_photo_gallery_v1(date,date,text,text,text,integer) from public, anon;
grant execute on function public.be_parcel_photo_gallery_v1(date,date,text,text,text,integer) to authenticated;

-- Expose the dropdown labels and codes without sending merchant contact records.
create or replace function public.be_parcel_photo_merchant_options_v1()
returns table (merchant_code text, merchant_name text)
language plpgsql stable security definer set search_path = pg_catalog
as $function$
declare
  v_role text := lower(regexp_replace(btrim(coalesce(
    nullif(public.be_current_user_role(), ''), public.be_current_role(), ''
  )), '[ _-]+', '_', 'g'));
begin
  if auth.uid() is null or v_role not in (
    'superadmin','super_admin','app_owner','sys',
    'finance','finance_user','finance_manager','accountant',
    'admin','operations_admin','operations','operation_manager','operations_manager','ops_manager','supervisor',
    'customer_service','cs','support','data_entry','encoder','warehouse','warehouse_staff','warehouse_supervisor','warehouse_lead','sorter',
    'branch_manager','branch_office_manager','branch_staff','branch_admin','branch_office'
  ) then
    raise exception 'PARCEL_PHOTO_ACCESS_REQUIRED' using errcode = '42501';
  end if;

  return query
  with active_merchants as (
    select
      upper(coalesce(nullif(btrim(m.merchant_code),''),nullif(btrim(m.merchant_id),''))) as code,
      coalesce(nullif(btrim(m.merchant_name),''),nullif(btrim(m.business_name),''),
        nullif(btrim(m.sender_name),'')) as name,
      m.updated_at
    from public.merchant_master m
    where coalesce(m.is_active,true) and coalesce(m.active,true) and not coalesce(m.is_deleted,false)
      and lower(btrim(coalesce(nullif(btrim(m.status),''),nullif(btrim(m.merchant_status),''),
        nullif(btrim(m.account_status),''),'active'))) in ('active','enabled')
  ), latest as (
    select distinct on (a.code) a.code,coalesce(a.name,a.code) as name
    from active_merchants a where a.code is not null
    order by a.code,a.updated_at desc nulls last,a.name
  )
  select l.code,l.name from latest l order by lower(l.name),l.code;
end;
$function$;

revoke all on function public.be_parcel_photo_merchant_options_v1() from public, anon;
grant execute on function public.be_parcel_photo_merchant_options_v1() to authenticated;
