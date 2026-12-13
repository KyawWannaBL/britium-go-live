import assert from 'node:assert/strict';
import fs from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
const db=new PGlite();
await db.exec(`create schema auth;create schema private;create role anon;create role authenticated;create role service_role;
create function auth.uid() returns uuid language sql as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
create function public.be_data_entry_require_access_v57(text,boolean) returns jsonb language plpgsql as $$begin if auth.uid() is null or current_setting('test.allow',true)<>'yes' then raise exception 'Access denied';end if;return jsonb_build_object('actor_user_id',auth.uid(),'actor_email','operator@test.invalid','actor_role','data_entry');end$$;
create table parcels(id uuid primary key,way_id text,tracking_code text,financial_locked_at timestamptz,assigned_rider_id text,wayplan_id text,financial_settled_at timestamptz,financial_settlement_batch_id uuid);
create table be_data_entry_parcel_details(id uuid primary key,pickup_id text,parcel_sequence int,delivery_way_id text,updated_at timestamptz,is_printed boolean,printed_at timestamptz,print_status text,warehouse_status text,way_management_status text,assigned_rider_id text,inbound_scanned_at timestamptz,dispatch_scanned_at timestamptz,actual_collect numeric,closed_at timestamptz,finance_status text);
create table be_waybill_ledger(delivery_way_id text);
create table be_data_entry_register_rows(row_id uuid primary key,delivery_way_id text);
create table be_portal_pickup_requests(pickup_id text,registered_parcel_count int,updated_at timestamptz);
create table be_data_entry_pending_drafts(pickup_id text,parcel_sequence int);
create table be_warehouse_inventory_rows(parcel_id uuid references parcels(id));create table manifest_items(parcel_id uuid references parcels(id));create table rider_earnings(parcel_id uuid references parcels(id));
create table be_journal_lines(source_reference text);
create table shipments(id uuid primary key default gen_random_uuid(),way_id text,status text);
create table rider_cod_collections(shipment_id uuid not null references shipments(id) on delete cascade);
create table shipment_delivery_proofs(shipment_id uuid not null references shipments(id) on delete cascade);
create table ticket_threads(shipment_id uuid references shipments(id) on delete set null);
create table rider_settlement_items(shipment_id uuid not null references shipments(id) on delete restrict);
create table cod_collections(shipment_id uuid references shipments(id));
create table delivery_exceptions(shipment_id uuid references shipments(id));
create table delivery_proofs(shipment_id uuid references shipments(id));
create table refunds(shipment_id uuid references shipments(id));
create table route_stops(shipment_id uuid references shipments(id));
create table support_tickets(shipment_id uuid references shipments(id));
create table warehouse_storage(shipment_id uuid references shipments(id));
create table be_audit_events(actor_id uuid,actor_email text,actor_role text,action text,resource_type text,resource_id text,details jsonb,upload_code text,event_type text,entity_type text,entity_id text,payload jsonb);
create table be_pickup_parcel_verifications(pickup_id text,parcel_sequence int,proof_photo_url text);
create function public.be_data_entry_registration_delete_v1(jsonb) returns jsonb language sql as $$select '{"ok":false,"code":"NOT_IMPLEMENTED"}'::jsonb$$;
select set_config('test.uid','11111111-1111-4111-8111-111111111111',false),set_config('test.allow','yes',false);`);
const path=fs.readdirSync('supabase/migrations').find(p=>p.endsWith('_prepublication_registration_management.sql'));
if(path)await db.exec(fs.readFileSync('supabase/migrations/'+path,'utf8').split('-- Save boundary patch')[0]);
const shipmentGuard=fs.readdirSync('supabase/migrations').find(p=>p.endsWith('_protect_registration_shipment_history.sql'));if(shipmentGuard&&!process.argv.includes("--without-shipment-guard"))await db.exec(fs.readFileSync('supabase/migrations/'+shipmentGuard,'utf8'));
async function seed(){await db.exec(`truncate be_journal_lines,rider_cod_collections,shipment_delivery_proofs,ticket_threads,rider_settlement_items,cod_collections,delivery_exceptions,delivery_proofs,refunds,route_stops,support_tickets,warehouse_storage,be_warehouse_inventory_rows,manifest_items,rider_earnings,be_data_entry_register_rows,be_data_entry_parcel_details,parcels,be_waybill_ledger,be_data_entry_pending_drafts,shipments,be_portal_pickup_requests,be_pickup_parcel_verifications;
insert into parcels(id,way_id,tracking_code,financial_locked_at) values('22222222-2222-4222-8222-222222222222','D1023-TST-001','D1023-TST-001',null);
insert into be_data_entry_parcel_details(id,pickup_id,parcel_sequence,delivery_way_id,updated_at,is_printed) values('33333333-3333-4333-8333-333333333333','P1023-TST-001',1,'D1023-TST-001','2026-10-23T00:00:00Z',false);
insert into be_data_entry_register_rows values('44444444-4444-4444-8444-444444444444','D1023-TST-001');insert into be_portal_pickup_requests values('P1023-TST-001',1,now());insert into shipments(way_id,status) values('D1023-TST-001','REGISTERED');insert into be_data_entry_pending_drafts values('P1023-TST-001',1);insert into be_pickup_parcel_verifications values('P1023-TST-001',1,'retained-photo');`);}
const payload={pickup_id:'P1023-TST-001',parcel_sequence:1,reason:'Duplicate input entered by mistake',expected_updated_at:'2026-10-23T00:00:00Z'};
const remove=async p=>(await db.query('select public.be_data_entry_registration_delete_v1($1::jsonb) as r',[JSON.stringify(p||payload)])).rows[0].r;
await seed();assert.equal((await remove()).ok,true,'unpublished registration must be removable');
assert.equal((await db.query('select count(*)::int n from parcels')).rows[0].n,0);
assert.equal((await db.query('select count(*)::int n from be_data_entry_register_rows')).rows[0].n,0);
assert.equal((await db.query('select count(*)::int n from shipments')).rows[0].n,0);
assert.equal((await db.query('select registered_parcel_count n from be_portal_pickup_requests')).rows[0].n,0);
assert.equal((await db.query('select proof_photo_url from be_pickup_parcel_verifications')).rows[0].proof_photo_url,'retained-photo');
assert.equal((await db.query('select count(*)::int n from private.be_removed_data_entry_registrations')).rows[0].n,1);
for(const sql of ["update parcels set financial_locked_at=now()","update be_data_entry_parcel_details set is_printed=true","insert into be_waybill_ledger values('D1023-TST-001')","insert into manifest_items values('22222222-2222-4222-8222-222222222222')","update be_data_entry_parcel_details set finance_status='PAID'","update shipments set status='DISPATCHED'","insert into be_journal_lines values('D1023-TST-001')"]){await seed();await db.exec(sql);assert.equal((await remove()).ok,false,sql);assert.equal((await db.query('select count(*)::int n from parcels')).rows[0].n,1);}
for(const table of ['rider_cod_collections','shipment_delivery_proofs','ticket_threads','rider_settlement_items','cod_collections','delivery_exceptions','delivery_proofs','refunds','route_stops','support_tickets','warehouse_storage']){
 await seed();await db.exec(`insert into ${table}(shipment_id) select id from shipments`);
 const archiveBefore=(await db.query('select count(*)::int n from private.be_removed_data_entry_registrations')).rows[0].n;
 const result=await remove();assert.equal(result.ok,false,`${table} activity must prevent removal, regardless of REGISTERED shipment status`);assert.equal(result.code,'DOWNSTREAM_ACTIVITY_EXISTS');
 assert.equal((await db.query(`select count(*)::int n from ${table} where shipment_id is not null`)).rows[0].n,1,`${table} history must remain linked`);
 assert.equal((await db.query('select count(*)::int n from shipments')).rows[0].n,1);
 assert.equal((await db.query('select count(*)::int n from private.be_removed_data_entry_registrations')).rows[0].n,archiveBefore,'blocked removal creates no misleading recovery record');
}
await seed();assert.equal((await remove({...payload,expected_updated_at:'2026-10-22T00:00:00Z'})).code,'REGISTRATION_CHANGED');
assert.equal((await remove({...payload,reason:''})).ok,false);
await db.exec("select set_config('test.allow','no',false)");await assert.rejects(remove,/Access denied/);
await db.exec("select set_config('test.allow','yes',false)");
await db.exec(`create function public.be_data_entry_financial_v2_save_legacy_v33(jsonb) returns jsonb language sql as $$select '{"ok":true,"persisted":true}'::jsonb$$;create function public.be_rewrite_delivery_way_aliases_jsonb(jsonb) returns jsonb language sql as $$select $1$$;`);
const wrapper=fs.readFileSync(new URL('./fixtures/prepublication-save-wrapper.sql',import.meta.url),'utf8');
const fullMigration=path?fs.readFileSync('supabase/migrations/'+path,'utf8'):'';
const patch=fullMigration.split('-- Save boundary patch')[1]||'';
await db.exec(wrapper);if(patch)await db.exec(patch);
await seed();await db.exec("update be_data_entry_parcel_details set is_printed=true");
const saved=(await db.query('select public.be_data_entry_financial_v2_save($1::jsonb) as r',[JSON.stringify({pickup_id:payload.pickup_id,parcel_sequence:1})])).rows[0].r;
assert.equal(saved.ok,false,'published registration edits must be blocked before reaching the old save chain');
console.log('PASS: unpublished removal, recovery snapshot, evidence retention, stage locks, stale edit, reason and permission guards');

await db.exec(`
  create table be_role_authority_matrix(role_id text, rights jsonb);
  insert into be_role_authority_matrix values
    ('data_entry','{"modules":{"data_entry":{"create":true,"update":true}}}'),
    ('merchant','{"modules":{"data_entry":{"view":true}}}');
  alter table be_portal_pickup_requests add column branch_code text default 'YGN';
  alter table be_portal_pickup_requests add column pickup_township text;
  alter table be_portal_pickup_requests add column delivery_township text;
  alter table be_data_entry_pending_drafts add column owner_id uuid default auth.uid();
  create function public.be_current_role() returns text language sql as $$select 'data_entry'::text$$;
  create function public.be_employee_can_access_territory(uuid,text,text,text) returns boolean language sql
    as $$select $2 = current_setting('test.branch',true) and $4 in ('create','update')$$;
  create function public.be_data_entry_manager_assert_pickup_v1(text,text) returns void language plpgsql as $$begin end$$;
  alter function public.be_data_entry_financial_v2_save(jsonb) rename to be_data_entry_save_before_handoff;
  create function public.be_data_entry_financial_v2_save(p_payload jsonb) returns jsonb language plpgsql as $$
  declare v_handoff jsonb := p_payload->'registration_handoff';
  begin
  if v_handoff is not null then
    raise exception 'Fixture does not use optional handoff';
  end if;
  return public.be_data_entry_save_before_handoff(p_payload);
  end $$;
  create function public.be_data_entry_financial_v2_add_registrations(p_payload jsonb) returns jsonb language plpgsql as $$
  declare v_pickup_id text := p_payload->>'pickup_id';
  begin
  PERFORM public.be_data_entry_manager_assert_pickup_v1(v_pickup_id,'update');
  return '{"ok":true,"persisted":true}'::jsonb;
  end $$;
  select set_config('test.branch','YGN',false);
`);
const management=fs.readdirSync('supabase/migrations').find(name=>name.endsWith('_data_entry_merchant_parcel_management.sql'));
await db.exec(fs.readFileSync('supabase/migrations/'+management,'utf8'));
const invoke=async (fn,input)=>(await db.query(`select public.${fn}($1::jsonb) as result`,[JSON.stringify(input)])).rows[0].result;
const edit=input=>invoke('be_data_entry_financial_v2_save',input);
const add=input=>invoke('be_data_entry_financial_v2_add_registrations',input);
const discard=(sequence)=>db.query('select public.be_data_entry_discard_draft($1,$2)',[payload.pickup_id,sequence]);
const stale={...payload,expected_registration_updated_at:'2026-10-22T00:00:00Z'};
await seed();
assert.equal((await db.query("select rights #>> '{modules,data_entry,delete}' as allowed from be_role_authority_matrix where role_id='data_entry'")).rows[0].allowed,'true');
assert.equal((await db.query("select rights #>> '{modules,data_entry,delete}' as allowed from be_role_authority_matrix where role_id='merchant'")).rows[0].allowed,null);
assert.equal((await edit(stale)).errors[0].code,'REGISTRATION_CHANGED');
assert.equal((await edit({...payload,expected_registration_updated_at:payload.expected_updated_at})).persisted,true);
assert.equal((await add(payload)).persisted,true);
await assert.rejects(()=>discard(1),/now registered/);
await db.query("insert into be_data_entry_pending_drafts (pickup_id,parcel_sequence,owner_id) values ($1,2,auth.uid()),($1,2,'22222222-2222-4222-8222-222222222222')",[payload.pickup_id]);
await discard(2);
assert.equal((await db.query('select count(*)::int n from be_data_entry_pending_drafts where parcel_sequence=2')).rows[0].n,1);
await db.exec("select set_config('test.branch','MDY',false)");
for(const action of [()=>edit(payload),()=>add(payload),()=>remove(payload),()=>discard(2)]){
  await assert.rejects(action,/outside your assigned Data Entry territory/);
}
await db.exec("select set_config('test.branch','YGN',false)");
assert.equal((await remove(payload)).deleted,true,'same-territory unpublished removal remains available');
assert.equal((await edit({...payload,expected_registration_updated_at:payload.expected_updated_at})).errors[0].code,'REGISTRATION_CHANGED');
console.log('PASS: Data Entry role, territory boundaries, own draft discard, and stale edits after deletion');
await db.exec(`
  alter table be_data_entry_parcel_details add column parcel_status text, add column return_scanned_at timestamptz;
  create table be_warehouse_scan_events(waybill_no text);
  create table be_warehouse_scans(waybill_no text, tracking_number text);
  create table be_v32_warehouse_scans(waybill_no text);
  create table warehouse_scans(tracking_no text);
  create table be_warehouse_inventory(delivery_way_id text, way_id text, waybill_no text, tracking_no text, received_at timestamptz);
  create table be_wayplan_membership_v40(delivery_way_id text);
  create function private.be_data_entry_edit_locked(text) returns boolean language sql as
    $$select exists(select 1 from public.be_wayplan_membership_v40 where delivery_way_id=$1)$$;
`);
const readyOnly=async()=>{
  await seed();
  await db.exec(`truncate be_warehouse_scan_events,be_warehouse_scans,be_v32_warehouse_scans,warehouse_scans,be_warehouse_inventory,be_wayplan_membership_v40;
    update be_data_entry_parcel_details set parcel_status='registered', warehouse_status='WAREHOUSE_READY', finance_status='PENDING_INVOICE';
    update parcels set tracking_code='OLD-TST-001';`);
};
await readyOnly();
assert.equal((await remove(payload)).code,'DOWNSTREAM_ACTIVITY_EXISTS','reproduce the WAREHOUSE_READY false block');
const readyFix=fs.readdirSync('supabase/migrations').find(name=>name.endsWith('_allow_registration_only_warehouse_ready_deletion.sql'));
await db.exec(fs.readFileSync('supabase/migrations/'+readyFix,'utf8'));
assert.equal((await remove(payload)).deleted,true,'an unpublished registration with no custody can be removed');
for(const sql of [
  "insert into be_warehouse_scan_events values('D1023-TST-001')",
  "insert into be_warehouse_scans values(null,'OLD-TST-001')",
  "insert into be_v32_warehouse_scans values('D1023-TST-001')",
  "insert into warehouse_scans values('OLD-TST-001')",
  "insert into be_warehouse_inventory (way_id,received_at) values('D1023-TST-001',now())",
  "insert into be_wayplan_membership_v40 values('D1023-TST-001')",
  "update be_data_entry_parcel_details set inbound_scanned_at=now()",
  "update be_data_entry_parcel_details set dispatch_scanned_at=now()",
  "update be_data_entry_parcel_details set return_scanned_at=now()",
  "update be_data_entry_parcel_details set finance_status='COD_SETTLED'",
  "update be_data_entry_parcel_details set actual_collect=4000",
  "update be_data_entry_parcel_details set parcel_status=null",
  "insert into rider_cod_collections(shipment_id) select id from shipments",
  "update be_data_entry_parcel_details set is_printed=true"
]){
  await readyOnly();
  await db.exec(sql);
  assert.equal((await remove(payload)).ok,false,sql);
  assert.equal((await db.query('select count(*)::int n from parcels')).rows[0].n,1);
}
console.log('PASS: registration-only WAREHOUSE_READY deletion and custody, Wayplan, Finance, and publication safeguards');
await db.close();
