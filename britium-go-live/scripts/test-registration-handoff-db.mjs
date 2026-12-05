import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const db = new PGlite();
try {
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create table public.be_data_entry_parcel_details (
      pickup_id text, parcel_sequence integer, updated_at timestamptz, contact_no_2 text,
      primary key (pickup_id, parcel_sequence)
    );
    create table public.be_data_entry_service_providers (provider_code text, display_name text, provider_type text, is_active boolean);
    insert into public.be_data_entry_service_providers values ('ROYAL','Royal Express','OUTSOURCE',true), ('OLD','Old','OUTSOURCE',false);
    create table public.be_wayplan_service_locations (location_code text, location_name text, latitude numeric, longitude numeric, active boolean);
    insert into public.be_wayplan_service_locations values ('SITE','Receiving Site',16,96,true), ('UNVERIFIED','Unverified',null,96,true);
    create table public.be_branch_offices (branch_code text, branch_name text, active boolean, authority_status text);
    insert into public.be_branch_offices values ('MDY','Mandalay',true,'approved');
    create function public.be_data_entry_require_access_v57(text,boolean) returns void language plpgsql as $$
    begin
      if current_setting('test.staff_allowed',true) is distinct from 'yes' then
        raise exception 'Data Entry access required' using errcode='42501';
      end if;
    end;
    $$;
    create function public.be_data_entry_financial_v2_save(p_payload jsonb) returns jsonb language plpgsql as $$
    declare ts timestamptz := clock_timestamp();
    begin
      if p_payload->>'fail'='yes' then return '{"ok":false,"persisted":false}'; end if;
      if p_payload->>'replay'='yes' then return '{"ok":true,"persisted":true,"idempotent_replay":true}'; end if;
      insert into public.be_data_entry_parcel_details values (p_payload->>'pickup_id',(p_payload->>'parcel_sequence')::integer,ts)
      on conflict (pickup_id,parcel_sequence) do update set updated_at=excluded.updated_at;
      return jsonb_build_object('ok',true,'persisted',true,'registration_updated_at',case when p_payload->>'stale'='yes' then ts - interval '1 second' else ts end);
    end;
    $$;
  `);
  await db.exec(await readFile(new URL("../supabase/migrations/20261205011705_data_entry_optional_handoff.sql",import.meta.url),"utf8"));
  const run = async (sql, params=[]) => (await db.query(sql,params)).rows[0].value;
  const save = extra => run("select public.be_data_entry_financial_v2_save($1) as value",[{pickup_id:"P1205-GSK-001",parcel_sequence:1,...extra}]);
  const stored = () => run("select registration_handoff as value from public.be_data_entry_parcel_details");
  await db.exec("set role anon");
  await assert.rejects(run("select public.be_data_entry_handoff_options_v1() as value"),/permission denied/);
  await db.exec("set role authenticated");
  await assert.rejects(run("select public.be_data_entry_handoff_options_v1() as value"),/Data Entry access required/);
  await db.exec("set test.staff_allowed='yes'");
  assert.deepEqual(await run("select public.be_data_entry_handoff_options_v1() as value"),{
    providers:[{code:"ROYAL",label:"Royal Express"}], sites:[{code:"SITE",label:"Receiving Site"}], branches:[{code:"MDY",label:"Mandalay"}],
  });
  await assert.rejects(run("select public.be_data_entry_save_before_handoff('{}') as value"),/permission denied/);
  await assert.rejects(save({registration_handoff:{site:"UNVERIFIED"}}),/active master list/);
  assert.equal((await save({})).persisted,true);
  await db.exec("reset role");
  assert.deepEqual(await stored(),{});
  assert.equal((await save({registration_handoff:{provider:"ROYAL",site:"SITE"}})).persisted,true);
  assert.deepEqual(await stored(),{provider:"ROYAL",site:"SITE"});
  await save({registration_handoff:{branch:"MDY"},fail:"yes"});
  await save({registration_handoff:{branch:"MDY"},replay:"yes"});
  await assert.rejects(save({registration_handoff:{branch:"MDY"},stale:"yes"}),/version could not be confirmed/);
  await save({});
  assert.deepEqual(await stored(),{provider:"ROYAL",site:"SITE"});
  await save({registration_handoff:{},registration_address_parts:{houseNumber:"001",streetName:"Test Street"}});
  assert.deepEqual(await run("select registration_address_parts as value from public.be_data_entry_parcel_details"),{houseNumber:"001",streetName:"Test Street"});
  assert.deepEqual(await stored(),{});
  await save({recipient_phone_2:"+959765432109"});
  const secondary = () => run("select contact_no_2 as value from public.be_data_entry_parcel_details");
  assert.equal(await secondary(),"+959765432109");
  await save({});
  assert.equal(await secondary(),"+959765432109");
  await assert.rejects(save({recipient_phone_2:"09 765432109 / 09765432108"}),/Invalid alternate/);
  await save({recipient_phone_2:null});
  assert.equal(await secondary(),null);
  console.log("PASS handoff and alternate contact persistence, validation, clear and replay");
} finally {
  await db.close();
}
