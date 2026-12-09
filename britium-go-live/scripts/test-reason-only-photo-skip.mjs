import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { PGlite } from '@electric-sql/pglite';

const phoneSource = fs.readFileSync(new URL('../src/lib/dataEntryRecipientHistory.ts', import.meta.url), 'utf8');
const phoneModule = {};
const phoneCode = ts.transpileModule(phoneSource, {compilerOptions: {module: ts.ModuleKind.CommonJS}}).outputText;
Function('exports', phoneCode)(phoneModule);
const {parseRegistrationPhones, joinRegistrationPhones} = phoneModule;

const root=path.resolve(path.dirname(new URL(import.meta.url).pathname),'..');
const page=fs.readFileSync(path.join(root,'src/pages/DataEntryFinancialV2Page.tsx'),'utf8');
const ast=ts.createSourceFile('page.tsx',page,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
function extract(name){
  let found;
  function walk(node){if(ts.isFunctionDeclaration(node)&&node.name?.text===name)found=node;ts.forEachChild(node,walk);}
  walk(ast);assert.ok(found,`Production function ${name} exists`);
  return ts.transpileModule(found.getText(ast),{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
}
function production(name,env){return Function(...Object.keys(env),extract(name)+`;return ${name};`)(...Object.values(env));}
const text=v=>String(v??'').trim();
const row={pickup_id:'P1020-TEST-001',parcel_sequence:1,photoTemporaryWaiver:true,photoTemporaryWaiverReason:'None',photoReviewed:true,proof_ref:'',proof_url:'',calculation:{},recipient_name:'A',recipient_phone:'09123456789',delivery_address:'Address',photoBypassReason:''};
let calls=[],patches=[];
const env={parseRegistrationPhones,isConsolidatedBulkPickup:()=>false,rowWithAutomaticCharge:row=>row,refreshDailyGrid:async()=>{},photoRequired:true,rows:[row],selectedPickup:{pickup_id:row.pickup_id},tariffOptions:[],receiverQuoteMismatch:()=>null,updateRow:(i,p)=>patches.push(p),routeForRow:()=>({providerCode:'BRITIUM'}),handoffStationReady:()=>true,supabase:{rpc:async(name,args)=>{calls.push({name,args});return {data:{ok:true,persisted:true}};}},payload:r=>({pickup_id:r.pickup_id,parcel_sequence:r.parcel_sequence}),requestId:()=> 'test',envelope:v=>({ok:v.ok,data:{}}),envelopeMessage:()=>'',text,setPickups:()=>{}};
assert.equal(await production('saveRow',env)(0),true,'An audited skip must save without a stored photo reference');
assert.equal(calls[0]?.name,'be_data_entry_financial_v2_save','Skipped-photo save reaches server validation');
calls=[];patches=[];
assert.equal(await production('saveRow',{...env,rows:[{...row,photoTemporaryWaiver:false,photoReviewed:false}]})(0),false,'Missing photo without an audited reason is blocked');
assert.equal(calls.length,0);
calls=[];patches=[];
const toggle=production('togglePhotoWaiver',{rows:[row],updateRow:(i,p)=>patches.push(p),supabase:env.supabase,canonicalWayId:()=> 'D1020-TEST-001'});
await toggle(0,true);
assert.equal(calls.length,1,'A non-empty reason is sufficient, without an arbitrary minimum length');
assert.equal(calls[0].args.p_payload.reason,'None');
assert.equal(patches.at(-1).photoReviewStatus,'PHOTO_SKIPPED');
assert.doesNotMatch(patches.at(-1).message,/restore|temporary/i);
assert.match(patches.at(-1).message,/No photo upload is required later/);
calls=[];patches=[];
await production('togglePhotoWaiver',{rows:[{...row,photoTemporaryWaiverReason:'  '}],updateRow:(i,p)=>patches.push(p),supabase:env.supabase})(0,true);
assert.equal(calls.length,0,'Whitespace-only reasons never reach the server');
const proofEnv={text,joinRegistrationPhones,isConsolidatedBulkPickup:()=>false,originalMerchantReference:text,prepareDraftAddress:row=>row,num:v=>Number(v||0),positiveInt:v=>Math.max(0,parseInt(v)||0),AMOUNT_TYPES:['EXACT_COLLECTION_AMOUNT'],defaultAmountEntryType:()=> 'EXACT_COLLECTION_AMOUNT',canonicalWayId:()=> 'D1020-TEST-001',requestedParcelCount:()=>1};
const proofRow=production('parcelRowFromProof',proofEnv)({pickup_id:row.pickup_id},{},{raw_payload:{photo_skipped:true,photo_skip_reason:'None'},proof_check_status:'APPROVED'},1);
assert.equal(proofRow.photoTemporaryWaiver,true,'Permanent reason-only skip survives reopening from database');
assert.equal(proofRow.photoTemporaryWaiverReason,'None');
assert.equal(proofRow.photoReviewStatus,'PHOTO_SKIPPED');
assert.doesNotMatch(page,/Temporarily Skip Photo Verification|Temporary photo-verification waiver active|restore normal verification when order pickers are available/i);
assert.match(page,/No photo upload is required later/);
console.log('PASS: reason-only photo skip save, required reason, and reload regression checks');

const db = new PGlite();
try {
  await db.exec(`
    create schema private;
    create table be_delivery_way_id_registry (
      delivery_way_id text primary key, pickup_id text, parcel_sequence integer,
      unique (pickup_id, parcel_sequence)
    );
    create table be_delivery_way_id_aliases_v33 (canonical_way_id text, alias_way_id text);
    create table be_pickup_parcel_verifications (delivery_way_id text);
    create table be_data_entry_register_rows (delivery_way_id text);
    create table be_data_entry_parcel_details (delivery_way_id text);
    create table be_portal_cargo_events (delivery_way_id text, deliver_way_id text);
    create table be_waybill_ledger (delivery_way_id text);
    create table parcels (way_id text);
    create function public.be_delivery_way_stem(pickup text) returns text language sql as $$
      select 'D' || substr(split_part(pickup, '-', 1), 2) || '-' || split_part(pickup, '-', 2) || '-'
    $$;
    create function private.be_existing_delivery_way_id(pickup text, slot integer)
      returns text language sql as $$
      select delivery_way_id from public.be_delivery_way_id_registry
      where pickup_id = pickup and parcel_sequence = slot
    $$;
    insert into be_delivery_way_id_registry values ('D1210-SMW-0005', 'P1210-SMW-001', 1);
  `);
  const migration = new URL('../supabase/migrations/20261209223635_restore_daily_delivery_way_id_sequence.sql', import.meta.url);
  await db.exec(fs.readFileSync(migration, 'utf8'));
  const rpc = async (name, {p_payload: parcel}) => {
    assert.equal(name, 'be_data_entry_financial_v2_save');
    assert.equal(parcel.dry_run, false);
    const result = await db.query(
      'select private.be_allocate_merchant_delivery_way_id($1, $2, null) as canonical_way_id',
      [parcel.pickup_id, parcel.parcel_sequence]
    );
    return {data: {ok: true, persisted: true, canonical_way_id: result.rows[0].canonical_way_id}};
  };
  for (const [pickup_id, parcel_sequence, expected] of [
    ['P1210-SMW-001', 2, 'D1210-SMW-0006'],
    ['P1210-KSC-001', 1, 'D1210-KSC-0007'],
    ['P1210-SMW-001', 3, 'D1210-SMW-0008'],
    ['P1210-KSC-001', 1, 'D1210-KSC-0007'],
    ['P1211-KSC-001', 1, 'D1211-KSC-0001'],
  ]) {
    const updates = [];
    const save = production('saveRow', {
      ...env, rows: [{...row, pickup_id, parcel_sequence}], selectedPickup: {pickup_id},
      supabase: {rpc}, updateRow: (_, patch) => updates.push(patch),
    });
    assert.equal(await save(0), true, updates.at(-1)?.message);
    assert.equal(updates.at(-1).delivery_way_id, expected);
  }
  const {rows: [existing]} = await db.query(
    "select delivery_way_id from be_delivery_way_id_registry where pickup_id = 'P1210-SMW-001' and parcel_sequence = 1"
  );
  assert.equal(existing.delivery_way_id, 'D1210-SMW-0005');
  console.log('PASS: staff Save and SQL allocator continue across merchants, reuse retries and preserve existing Way IDs');
} finally {
  await db.close();
}
