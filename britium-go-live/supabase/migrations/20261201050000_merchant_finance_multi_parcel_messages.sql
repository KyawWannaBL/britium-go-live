alter table private.be_merchant_finance_inquiries
  add column delivery_way_ids text[] not null default '{}',
  add constraint be_merchant_finance_inquiry_way_ids_check
    check (cardinality(delivery_way_ids) = 0 or
      (cardinality(delivery_way_ids) between 2 and 100 and delivery_way_ids[1] = delivery_way_id));

create function private.be_merchant_finance_send_batch_v1(p_payload jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $fn$
declare
  v_identity jsonb := private.be_merchant_portal_identity_v2();
  v_code text := v_identity->>'merchant_code';
  v_user uuid := auth.uid();
  v_id uuid := nullif(p_payload->>'id','')::uuid;
  v_message text := btrim(coalesce(p_payload->>'message',''));
  v_ways text[];
begin
  if v_id is null or length(v_message) not between 3 and 2000 then
    raise exception 'Enter a message between 3 and 2000 characters.' using errcode='22023';
  end if;

  if jsonb_typeof(p_payload->'ways') is distinct from 'array' then
    raise exception 'Select between 2 and 100 parcels.' using errcode='22023';
  end if;
  if jsonb_array_length(p_payload->'ways') not between 2 and 100
    or exists (select 1 from jsonb_array_elements(p_payload->'ways') w(value)
      where jsonb_typeof(w.value) <> 'string' or length(btrim(w.value #>> '{}')) not between 1 and 128) then
    raise exception 'Select between 2 and 100 parcels.' using errcode='22023';
  end if;

  select array_agg(distinct btrim(w.way) order by btrim(w.way)) into v_ways
  from jsonb_array_elements_text(p_payload->'ways') w(way);
  if cardinality(v_ways) < 2 then
    raise exception 'Select between 2 and 100 parcels.' using errcode='22023';
  end if;

  -- A retry reuses the exact message and parcel set even after settlement.
  if exists (select 1 from private.be_merchant_finance_inquiries i
    where i.id=v_id and i.merchant_code=v_code and i.created_by=v_user
      and i.delivery_way_ids=v_ways and i.message=v_message) then
    return jsonb_build_object('id',v_id);
  end if;

  insert into private.be_merchant_finance_inquiries
    (id,merchant_code,merchant_name,delivery_way_id,delivery_way_ids,message,created_by)
  select v_id,v_code,v_identity->>'merchant_name',v_ways[1],v_ways,v_message,v_user
  where not exists (
    select 1 from unnest(v_ways) w(way)
    where not exists (select 1 from private.be_merchant_unsettled_v1 q
      where q.merchant_code=v_code and q.delivery_way_id=w.way)
  )
  on conflict(id) do nothing;

  if found or exists (select 1 from private.be_merchant_finance_inquiries i
    where i.id=v_id and i.merchant_code=v_code and i.created_by=v_user
      and i.delivery_way_ids=v_ways and i.message=v_message) then
    return jsonb_build_object('id',v_id);
  end if;
  raise exception 'The message was not sent. Confirm all selected parcels are still pending and try again.' using errcode='22023';
end
$fn$;

revoke all on function private.be_merchant_finance_send_batch_v1(jsonb) from public, anon, authenticated;
grant execute on function private.be_merchant_finance_send_batch_v1(jsonb) to authenticated;

-- Retain the original single-parcel action and existing reply permissions.
create or replace function public.be_merchant_finance_workspace(p_action text, p_payload jsonb default '{}'::jsonb)
returns jsonb language sql security invoker set search_path = ''
as $fn$
  select case when p_action='send_batch'
    then private.be_merchant_finance_send_batch_v1(p_payload)
    else private.be_merchant_finance_workspace_impl(p_action,p_payload)
  end
$fn$;

do $migration$
declare
  definition text := pg_get_functiondef('private.be_merchant_finance_workspace_impl(text,jsonb)'::regprocedure);
  old_projection constant text := 'i.id,i.merchant_code,i.merchant_name,i.delivery_way_id,i.message,i.created_at,i.reply,i.replied_at';
  old_search constant text := $src$concat_ws(' ',i.delivery_way_id,i.merchant_code,i.merchant_name)$src$;
begin
  if strpos(definition,old_projection)=0 or strpos(definition,old_search)=0 then
    raise exception 'Merchant inbox query changed. Review the multi-parcel migration.';
  end if;
  definition := replace(definition,old_projection,old_projection||',i.delivery_way_ids');
  definition := replace(definition,old_search,
    $src$concat_ws(' ',i.delivery_way_id,array_to_string(i.delivery_way_ids,' '),i.merchant_code,i.merchant_name)$src$);
  execute definition;
end
$migration$;
