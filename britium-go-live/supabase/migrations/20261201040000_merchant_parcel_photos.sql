-- Read photo evidence through the same verified merchant identity as shipment reporting.
create or replace function public.be_merchant_parcel_photos_v1(
  p_from date default null, p_through date default null, p_reference text default null,
  p_kind text default null, p_offset integer default 0
)
returns table (
  photo_id text, evidence_kind text, photo_at timestamptz, photo_ref text,
  way_id text, pickup_id text, parcel_sequence integer, merchant_name text, merchant_code text
)
language plpgsql stable security definer set search_path = ''
as $function$
declare
  v_identity jsonb := private.be_merchant_portal_identity_v2();
  v_code text := v_identity->>'merchant_code';
  v_reference text := nullif(upper(btrim(p_reference)), '');
  v_from timestamptz := p_from::timestamp at time zone 'Asia/Yangon';
  v_until timestamptz := (p_through + 1)::timestamp at time zone 'Asia/Yangon';
begin
  if p_from > p_through or coalesce(p_offset,0) < 0 or length(coalesce(p_reference,'')) > 100
    or (p_kind is not null and p_kind not in ('PICKUP','DELIVERY')) then
    raise exception 'Invalid photo filters.' using errcode = '22023';
  end if;

  return query
  with owned as materialized (
    select distinct w.delivery_way_id,w.pickup_id,w.waybill_no
    from private.be_merchant_shipments_v2 w
    where w.merchant_code = v_code
      and (v_reference is null or strpos(upper(w.delivery_way_id),v_reference)>0
        or strpos(upper(coalesce(w.pickup_id,'')),v_reference)>0
        or strpos(upper(coalesce(w.waybill_no,'')),v_reference)>0)
  ), pickup_matches as (
    select 'pickup:' || v.id::text as id,
      coalesce(v.photo_taken_at,v.verified_at,v.created_at) as at,
      coalesce(nullif(btrim(v.proof_photo_url),''),nullif(btrim(v.proof_photo_path),'')) as ref,
      coalesce(d.delivery_way_id,nullif(v.delivery_way_id,'')) as way, v.pickup_id as batch,
      v.parcel_sequence as seq
    from public.be_pickup_parcel_verifications v
    left join public.be_data_entry_parcel_details d
      on d.pickup_id=v.pickup_id and d.parcel_sequence=v.parcel_sequence
    where (p_kind is null or p_kind='PICKUP') and (
      (upper(btrim(d.merchant_id))=v_code
        and coalesce(nullif(upper(btrim(v.merchant_code)),''),v_code) in (v_code,'BBB','BLK','GEN')
        and not exists (
          select 1 from public.be_data_entry_parcel_details other
          where other.pickup_id=v.pickup_id and other.parcel_sequence=v.parcel_sequence
            and upper(btrim(other.merchant_id)) is distinct from v_code
        )
        and exists (
        select 1 from owned o where o.delivery_way_id=d.delivery_way_id and o.pickup_id=d.pickup_id
      ))
      or (d.id is null and upper(btrim(v.merchant_code))=v_code and exists (
        select 1 from public.be_portal_pickup_requests p
        where p.pickup_id=v.pickup_id and upper(btrim(p.merchant_code))=v_code
      ) and (v_reference is null or strpos(upper(v.pickup_id),v_reference)>0
        or strpos(upper(coalesce(v.delivery_way_id,'')),v_reference)>0))
    )
    union all
    select 'registered:' || d.id::text,coalesce(d.saved_at,d.created_at),nullif(btrim(d.proof_photo_path),''),
      d.delivery_way_id,d.pickup_id,d.parcel_sequence
    from public.be_data_entry_parcel_details d
    where (p_kind is null or p_kind='PICKUP') and upper(btrim(d.merchant_id))=v_code
      and nullif(btrim(d.proof_photo_path),'') is not null
      and exists (select 1 from owned o where o.delivery_way_id=d.delivery_way_id and o.pickup_id=d.pickup_id)
  ), delivery_evidence as (
    select 'delivery:' || s.id::text as id,coalesce(s.delivered_at,s.rider_action_at,s.updated_at,s.created_at) as at,
      coalesce(nullif(btrim(s.rider_proof_url),''),nullif(btrim(s.proof_url),'')) as ref,
      s.delivery_way_id as way,nullif(s.pickup_id,'') as batch
    from public.be_wayplan_dispatch_stops s where p_kind is null or p_kind='DELIVERY'
    union all
    select 'delivery-proof:' || e.id::text,e.created_at,
      coalesce(nullif(btrim(e.proof_photo_url),''),nullif(btrim(e.proof_photo_data_url),'')),
      e.delivery_way_id,nullif(e.pickup_id,'')
    from public.be_delivery_proofs e where p_kind is null or p_kind='DELIVERY'
  ), evidence as (
    select m.id,'PICKUP'::text as kind,m.at,m.ref,m.way,m.batch,m.seq
    from pickup_matches m
    union all
    select e.id,'DELIVERY',e.at,e.ref,e.way,coalesce(e.batch,o.pickup_id),null::integer
    from delivery_evidence e
    join owned o on o.delivery_way_id=e.way and (e.batch is null or o.pickup_id=e.batch)
    where e.ref is not null
      and not exists (
        select 1 from private.be_merchant_shipments_v2 other
        where other.delivery_way_id=e.way and (e.batch is null or other.pickup_id=e.batch)
          and other.merchant_code is distinct from v_code
      )
  ), visible as (
    select e.id,e.kind,e.at,e.way,e.batch,e.seq,
      case when e.ref ~ '^https?://' then regexp_replace(e.ref,'[?#].*$','') else e.ref end as ref
    from evidence e
    where e.ref is not null and e.at is not null
      and (v_from is null or e.at>=v_from)
      and (v_until is null or e.at<v_until)
  ), deduped as (
    select distinct on (v.kind,v.ref,coalesce(v.way,v.batch),v.seq) v.*
    from visible v order by v.kind,v.ref,coalesce(v.way,v.batch),v.seq,v.at desc,v.id
  )
  select v.id,v.kind,v.at,v.ref,v.way,v.batch,v.seq,v_identity->>'merchant_name',v_code
  from deduped v order by v.at desc,v.id
  limit 21 offset coalesce(p_offset,0);
end;
$function$;

revoke all on function public.be_merchant_parcel_photos_v1(date,date,text,text,integer) from public, anon;
grant execute on function public.be_merchant_parcel_photos_v1(date,date,text,text,integer) to authenticated;
