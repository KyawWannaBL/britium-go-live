CREATE OR REPLACE FUNCTION private.be_warehouse_held_write_guard_20261231()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare j jsonb:=to_jsonb(new); v_id text; v_pid text; v_seq text;
begin
 -- Exact ID and date serial protection; ordinary writes outside this single manifest are unchanged.
 foreach v_id in array array[j->>'delivery_way_id',j->>'deliver_way_id',j->>'way_id',j->>'waybill_no',j->>'tracking_no',j->>'reserved_way_id'] loop
  if upper(btrim(coalesce(v_id,''))) ~ '^D1231-[A-Z0-9]+-[0-9]{4}$' then
   if exists(select 1 from private.be_warehouse_held_registrations_20261231 h
     where (h.way_id=upper(btrim(v_id)) or (tg_argv[0]='IDENTITY' and h.serial_no=right(btrim(v_id),4)::int))
     and not exists(select 1 from private.be_warehouse_held_canonical_release_v1 rel
       where rel.way_id=h.way_id and h.way_id=upper(btrim(v_id))
       and (rel.release_state='RELEASED' or (rel.release_state='COMMITTING' and rel.actor_id=auth.uid() and rel.transaction_id=txid_current() and tg_argv[0] in ('IDENTITY','QUEUE')))))
   then raise exception 'WAREHOUSE_HELD_EXACT_ID (%/%): reviewed recovery required',tg_table_name,tg_argv[0] using errcode='55000'; end if;
  end if;
 end loop;
 if tg_argv[0] in ('IDENTITY','QUEUE') then
   v_pid:=coalesce(nullif(j->>'pickup_id',''),nullif(j->>'pickup_way_id',''));
   v_seq:=j->>'parcel_sequence';
   if v_pid is not null and coalesce(v_seq,'') ~ '^[0-9]+$' and exists(
    select 1 from private.be_exact_way_recovery_manifest_20261231 m
    join private.be_warehouse_held_registrations_20261231 h on h.way_id=m.way_id
    where m.candidate_pickup_id=v_pid and m.candidate_parcel_sequence::text=v_seq
    and not exists(select 1 from private.be_warehouse_held_canonical_release_v1 rel
      where rel.way_id=m.way_id and rel.pickup_id=v_pid and rel.parcel_sequence::text=v_seq
      and (rel.release_state='RELEASED' or (rel.release_state='COMMITTING' and rel.actor_id=auth.uid() and rel.transaction_id=txid_current()))))
   then raise exception 'WAREHOUSE_HELD_PICKUP_SLOT: release through reviewed recovery workflow before restaging or registering' using errcode='55000';end if;
 end if;
 return new;
end $function$
