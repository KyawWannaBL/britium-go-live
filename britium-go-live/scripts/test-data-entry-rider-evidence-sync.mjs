import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import ts from 'typescript';
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import test from 'node:test';
import * as groupingClient from '../src/lib/wayIdGroupingClient.ts';
import * as exactCollection from '../src/lib/exactCollection.ts';
const legacyGroupingResponse={ok:true,managed:false,pickup_date:null,rows:[],protected_sequences:[]};

const page=fs.readFileSync(new URL('../src/pages/DataEntryFinancialV2Page.tsx',import.meta.url),'utf8');
const photoPage=fs.readFileSync(new URL('../src/pages/DataEntryPhotoCheckPage.tsx',import.meta.url),'utf8');
function parse(source){return ts.createSourceFile('page.tsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);}
function transpile(source){return ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.React,module:ts.ModuleKind.CommonJS}}).outputText;}
function findFunction(name,source=page){let found;function walk(n){if(ts.isFunctionDeclaration(n)&&n.name?.text===name)found=n;ts.forEachChild(n,walk);}walk(parse(source));assert.ok(found,`Actual production function ${name}`);return transpile(found.getText());}
function production(name,env,source=page){
 const dependencies={...groupingClient,...exactCollection,setGroupingPickupState(){},setWorkspaceLoadFailure(){},...env};
 if(name!=='retryDataEntryRead'&&!dependencies.retryDataEntryRead)dependencies.retryDataEntryRead=Function('transientDataEntryReadFailure','setTimeout',findFunction('retryDataEntryRead')+';return retryDataEntryRead;')(Function(findFunction('transientDataEntryReadFailure')+';return transientDataEntryReadFailure;')(),fn=>fn());
 if(name!=='groupingLocked'&&!dependencies.groupingLocked)dependencies.groupingLocked=Function(findFunction('groupingLocked')+';return groupingLocked;')();
 return Function(...Object.keys(dependencies),findFunction(name,source)+`;return ${name};`)(...Object.values(dependencies));
}
function effectContaining(fragment){let found;function walk(n){if(ts.isCallExpression(n)&&n.expression.getText()==='useEffect'&&n.getText().includes(fragment))found=n;ts.forEachChild(n,walk);}walk(parse(page));assert.ok(found);return transpile(found.getText());}
const bufferedModule={exports:{}};
Function('require','module','exports',ts.transpileModule(fs.readFileSync(new URL('../src/components/BufferedDataEntryInput.tsx',import.meta.url),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.CommonJS}}).outputText)(createRequire(import.meta.url),bufferedModule,bufferedModule.exports);
const BufferedInput=bufferedModule.exports.default;
const text=v=>String(v??'').trim(),positiveInt=v=>Math.max(0,parseInt(v)||0);
const fresh={id:'verification-uuid',pickup_id:'P',parcel_sequence:1,actual_weight_kg:5,parcel_weight_kg:5,proof_photo_url:'new-photo',proof_check_status:'PENDING_REVIEW',verification_status:'PENDING_REVIEW'};
const addressFormatter = {exports: await import('../src/lib/recipientAddress.ts')};
const consolidatedBulk = await import('../src/lib/consolidatedBulkV115.ts');
const recipientPhone = await import('../src/lib/dataEntryRecipientHistory.ts');
const addressEnv = {...addressFormatter.exports,...consolidatedBulk,...recipientPhone};
for(const name of ['addressLabelPatch','prepareDraftAddress','mergePickupEvidence']) addressEnv[name] = production(name,addressEnv);
function workspaceEnv(draft,authoritative=fresh,otherSources={},groupingData=legacyGroupingResponse){
 const env={...addressEnv,text,positiveInt,num:v=>Number(v)||0,AMOUNT_TYPES:['ITEM_PRICE_PLUS_DECLARED_DELIVERY'],defaultAmountEntryType:()=> 'ITEM_PRICE_PLUS_DECLARED_DELIVERY',requestedParcelCount:()=>1,authorizedParcelCount:()=>1,canonicalWayId:(p,n)=>`${p}-${n}`,displayPhotoUrl:async s=>s,money:String,tariffOptions:[],resolveDataEntryServiceProvider:()=>({providerCode:''}),routeForRow:()=>({}),routingPatch:()=>({}),validMyanmarCoordinate:()=>false,console:{info(){},warn(){}},supabase:{auth:{getUser:async()=>({data:{user:{id:'synthetic-encoder'}},error:null})},rpc:async name=>({data:name==='be_wayid_grouping_pickup_state_v1'?groupingData:name==='be_delivery_location_batch_v10'?[]:{registered:false},error:null}),from:name=>{const q={select(){return q},eq(){return q},order(){return q},in(){return q},then(resolve){return Promise.resolve({error:null,data:name==='be_pickup_parcel_verifications'?[authoritative]:name==='be_data_entry_pending_drafts'&&draft?[draft]:(otherSources[name]||[])}).then(resolve);}};return q;}}};
 for(const name of ['proofUrl','parcelRowFromProof']) env[name]=production(name,env);
 return env;
}
const pickup={pickup_id:'P',merchant_id:'M'};
test('pickup progress retains authoritative expected quantity while editor is unavailable',()=>{
 const progress=production('pickupWorkspaceSummary',{});
 const p={expected_parcels:9,verified_parcels:0,registered_parcels:0};
 assert.deepEqual(progress(p,[],false),{registered:0,total:9,remaining:9});
 assert.deepEqual(progress(p,[{saved:true}],false),{registered:0,total:9,remaining:9});
 assert.deepEqual(progress(p,Array.from({length:9},(_,i)=>({saved:i<2})),true),{registered:2,total:9,remaining:7});
});
test('failed authoritative registration evidence cannot be interpreted as an empty pickup',async()=>{
 const env=workspaceEnv();
 const from=env.supabase.from;
 env.supabase.from=name=>{
  if(name!=='be_data_entry_parcel_details')return from(name);
  const q={select(){return q;},eq(){return q;},order(){return q;},then(resolve){return Promise.resolve({data:null,error:{message:'backend timeout'}}).then(resolve);}};
  return q;
 };
 await assert.rejects(()=>production('fetchPickupWorkspace',env)(pickup),/Required pickup evidence unavailable/);
});
test('latest Rider evidence supersedes cached draft approval/photo and unedited weight',async()=>{
 const env=workspaceEnv({parcel_sequence:1,skipped:false,snapshot:{proof_url:'old-photo',proof_ref:'old-photo',weight_kg:1,photoReviewStatus:'APPROVED',photoReviewed:true,recipient_name:'Unsaved receiver',item_price:123}});
 const result=await production('fetchPickupWorkspace',env)(pickup);
 assert.equal(result.rows[0].proof_url,'new-photo');assert.equal(result.rows[0].photoReviewed,false);assert.equal(result.rows[0].photoReviewStatus,'PENDING_REVIEW');assert.equal(result.rows[0].weight_kg,5);
 assert.equal(result.rows[0].recipient_name,'Unsaved receiver');assert.equal(result.rows[0].item_price,123);
});
test('an explicit operator weight edit is preserved while refreshed Rider evidence replaces review fields',async()=>{
 const env=workspaceEnv({parcel_sequence:1,skipped:false,snapshot:{proof_url:'old-photo',weight_kg:3,evidenceWeightKg:1,photoReviewed:true,photoReviewStatus:'APPROVED',recipient_name:'Unsaved receiver'}});
 const result=await production('fetchPickupWorkspace',env)(pickup);
 assert.equal(result.rows[0].proof_url,'new-photo');assert.equal(result.rows[0].photoReviewed,false);assert.equal(result.rows[0].weight_kg,3);assert.equal(result.rows[0].evidenceWeightKg,5);
});

// Execute the real selected-workspace effect and startup handler in a small React host.
// Mock only data boundaries and presentation; React decides whether the effect reruns.
async function workspaceHost(){
 let refresh,emit,loads=0,active='P',rows=[],held,pageResets=0;
 const env=workspaceEnv();
 const channel={on(event,filter,callback){if(filter.table==='be_pickup_parcel_verifications')emit=callback;return channel;},subscribe(){return channel;}};
 const base={...env,normalizePickup:r=>r,envelope:data=>({ok:true,raw:data,data}),envelopeMessage:()=>'',BULK_UPLOAD_PICKUP_ID:'BULK',bulkImportDrafts:{},setMessage(){},setLoading(){},setTariffOptions(){},setProviderOptions(){},setMutationMode(){},setPickups(){},setPageIndex(){pageResets++;},refreshDailyGrid(){},setTierAccess(){},setRowsPickupId(){},setLoadingRows(){},loadStaffProgress(){},progressDate:'2026-10-20',window:{setTimeout:fn=>{fn();return 1;},clearTimeout(){}},console:{warn(){},error(){}}};
 const rpc=async name=>({error:null,data:name==='be_data_entry_pickup_list_web_v16'?[pickup]:name==='be_data_entry_registered_counts_v1'?[]:{}});
 base.supabase={...env.supabase,rpc,channel:()=>channel,removeChannel(){},from:()=>{const q={select(){return q},not(){return q},in(){return q},order(){return q},range(){return Promise.resolve({data:[],error:null});}};return q;}};
 function Host(){
  const workspaceLoadRevision=React.useRef(0);const gridTargetRef=React.useRef(null);const retainedRowsByPickup=React.useRef(new Map());const [loadingRows,setLoadingRows]=React.useState(false);const [,setWorkspaceLoadFailure]=React.useState(null);const [id,setId]=React.useState('P');const [token,setToken]=React.useState(0);const [state,setState]=React.useState([]);rows=state;active=id;
  const current={...base,workspaceLoadRevision,gridTargetRef,retainedRowsByPickup,setLoadingRows,setWorkspaceLoadFailure,selectedPickupId:id,selectedPickup:pickup,bulkUploadSelected:false,rows:state,rowsPickupId:'P',setRows:setState,setSelectedPickupId:setId,setEvidenceReloadToken:setToken,evidenceReloadToken:token,fetchPickupWorkspace:async()=>{loads++;if(held)return held.promise;return{tierAccess:{},rows:[{pickup_id:'P',parcel_sequence:1,recipient_name:'Existing',proof_url:`photo-${loads}`,weight_kg:loads}]};}};
  current.loadPickupRows=production('loadPickupRows',current);
  refresh=production('loadStartup',current);
  Function(...Object.keys(current),'useEffect',effectContaining('setPageIndex(0)'))(...Object.values(current),React.useEffect);
  Function(...Object.keys(current),'useEffect',effectContaining('const draft=bulkImportDrafts[selectedPickupId]'))(...Object.values(current),React.useEffect);
  Function(...Object.keys(current),'useEffect',effectContaining('data-entry-staff-progress-v98'))(...Object.values(current),React.useEffect);
  return loadingRows?React.createElement('span',null,'Loading'):React.createElement(BufferedInput,{value:state[0]?.recipient_name||'Existing',onCommit:value=>setState(current=>current.map(row=>({...row,recipient_name:value})))});
 }
 let view;await act(async()=>{view=TestRenderer.create(React.createElement(Host));});
 return{refresh:()=>act(async()=>{await refresh();}),emit:()=>act(async()=>{assert.ok(emit,'Rider verification changes must be subscribed');emit({new:{pickup_id:'P'}});}),type:value=>act(()=>view.root.findByType('input').props.onChange({target:{value}})),field:()=>view.root.findByType('input').props.value,holdNext:()=>{held=pending();},release:()=>act(async()=>{held.resolve({tierAccess:{},rows:[{pickup_id:'P',parcel_sequence:1,recipient_name:'Existing',proof_url:'latest',weight_kg:5}]});}),pageResets:()=>pageResets,loads:()=>loads,rows:()=>rows,active:()=>active,close:()=>act(()=>view.unmount())};
}
test('manual Refresh reloads evidence when the selected pickup remains unchanged',async()=>{const ui=await workspaceHost();assert.equal(ui.loads(),1);await ui.refresh();assert.equal(ui.active(),'P');assert.equal(ui.loads(),2);ui.close();});
test('Rider verification changes reload the selected workspace',async()=>{const ui=await workspaceHost();await ui.emit();assert.equal(ui.loads(),2);ui.close();});

test('photo queue includes modern Rider rows even when legacy review rows exist',async()=>{
 let rows;
 const sources={be_parcel_photo_reviews:[{id:'legacy',pickup_id:'OLD',parcel_sequence:1,current_photo_url:'old',review_status:'APPROVED'},{id:'stale',pickup_id:'P',parcel_sequence:1,current_photo_url:'stale',review_status:'APPROVED'}],be_pickup_parcel_verifications:[fresh]};
 const env={setLoading(){},setLoadFailed(){},setMessage(){},setRows:v=>{rows=v;},t:v=>v,parcelNo:production('parcelNo',{},photoPage),getPhoto:production('getPhoto',{},photoPage),supabase:{from:name=>{const q={select(){return q},order(){return q},limit:async()=>({data:sources[name]||[],error:null})};return q;}}};
 await production('load',env,photoPage)();
 const current=rows.find(r=>r.pickup_id==='P');assert.ok(current);assert.equal(current.current_photo_url||current.proof_photo_url,'new-photo');assert.equal(current.review_status||current.proof_check_status,'PENDING_REVIEW');assert.equal(rows.length,2);
});

function pending(){let resolve;const promise=new Promise(r=>resolve=r);return{resolve,promise};}
test('late workspace response cannot replace a newer selected pickup',async()=>{
 const a=pending(),b=pending();let rows=[],rowsPickupId;
 const env={workspaceLoadRevision:{current:0},setLoadingRows(){},setMessage(){},setTierAccess(){},setRows:update=>{rows=typeof update==='function'?update(rows):update;},setRowsPickupId:id=>rowsPickupId=id,fetchPickupWorkspace:p=>p.pickup_id==='A'?a.promise:b.promise,mergePickupEvidence:addressEnv.mergePickupEvidence};
 const load=production('loadPickupRows',env);const first=load({pickup_id:'A'}),second=load({pickup_id:'B'});
 b.resolve({tierAccess:{},rows:[{pickup_id:'B',parcel_sequence:1,proof_url:'B'}]});await second;
 a.resolve({tierAccess:{},rows:[{pickup_id:'A',parcel_sequence:1,proof_url:'A'}]});await first;
 assert.equal(rows[0].pickup_id,'B');assert.equal(rowsPickupId,'B');
});
test('failed refresh preserves the current unsaved workspace',async()=>{
 let rows=[{pickup_id:'P',parcel_sequence:1,recipient_name:'Unsaved receiver'}],failure,online=false;
 const load=production('loadPickupRows',{workspaceLoadRevision:{current:0},setLoadingRows(){},setMessage(){},setWorkspaceLoadFailure:value=>failure=value,setTierAccess(){},setRows:update=>{rows=typeof update==='function'?update(rows):update;},setRowsPickupId(){},fetchPickupWorkspace:async()=>{if(!online)throw new Error('offline');return {tierAccess:{},rows:[{pickup_id:'P',parcel_sequence:1,recipient_name:'Server receiver',saved:false}]};},mergePickupEvidence:addressEnv.mergePickupEvidence});
 await load(pickup);assert.equal(rows[0].recipient_name,'Unsaved receiver');assert.deepEqual(failure,{pickupId:'P',message:'offline'});
 online=true;await load(pickup);assert.equal(rows[0].recipient_name,'Unsaved receiver');assert.equal(failure,null);
});
test('in-memory refresh updates evidence while preserving unsaved recipient and explicit weight edits',async()=>{
 let rows=[{pickup_id:'P',parcel_sequence:1,recipient_name:'Unsaved receiver',weight_kg:3,evidenceWeightKg:1,proof_url:'old-photo',photoReviewed:true,saved:false}];
 const load=production('loadPickupRows',{workspaceLoadRevision:{current:0},setLoadingRows(){},setMessage(){},setTierAccess(){},setRows:update=>{rows=typeof update==='function'?update(rows):update;},setRowsPickupId(){},fetchPickupWorkspace:async()=>({tierAccess:{},rows:[{...fresh,weight_kg:5,evidenceWeightKg:5,proof_url:'new-photo',photoReviewed:false,saved:false}]}),mergePickupEvidence:addressEnv.mergePickupEvidence});
 await load(pickup);assert.equal(rows[0].recipient_name,'Unsaved receiver');assert.equal(rows[0].weight_kg,3);assert.equal(rows[0].proof_url,'new-photo');assert.equal(rows[0].photoReviewed,false);
});
test('photo decision application failure cannot announce success or fall back to unsynchronized table writes',async()=>{
 let messages=[],updates=0,reloads=0;
 const decide=production('decide',{parcelNo:production('parcelNo',{},photoPage),reason:'BLURRY_IMAGE',note:'Unreadable',localStorage:{getItem:()=> 'reviewer'},setLoading(){},setMessage:v=>messages.push(v),setRejecting(){},setNote(){},setReason(){},load:async()=>{reloads++;},supabase:{rpc:async()=>({data:{ok:false,error:'verification missing'},error:null}),from(){updates++;return{update(){return{eq:async()=>({error:null})}}};}}},photoPage);
 await decide({id:'row',pickup_id:'P',parcel_sequence:1},'REJECT');assert.equal(reloads,0);assert.equal(updates,0);assert.match(messages.at(-1),/Photo decision failed: verification missing/);
});
test('failed photo decision RPC cannot create a divergent legacy-only rejection',async()=>{
 let updates=0,message;
 const decide=production('decide',{parcelNo:production('parcelNo',{},photoPage),reason:'BLURRY_IMAGE',note:'',localStorage:{getItem:()=> 'reviewer'},setLoading(){},setMessage:v=>message=v,setRejecting(){},setNote(){},setReason(){},load:async()=>{},supabase:{rpc:async()=>({error:{message:'review service unavailable'}}),from(){updates++;return{update(){return{eq:async()=>({error:null})}}};}}},photoPage);
 await decide({id:'legacy',pickup_id:'P',parcel_sequence:1},'REJECT');assert.equal(updates,0);assert.match(message,/Photo decision failed: review service unavailable/);
});

test('empty authoritative photo and cleared review fields cannot revive stale legacy proof',async()=>{
 const env=workspaceEnv(null,{...fresh,proof_photo_url:null,proof_photo_path:null,review_note:null}, {be_v_data_entry_parcel_proofs:[{pickup_id:'P',parcel_sequence:1,proof_photo_url:'obsolete-photo',review_note:'obsolete rejection',review_status:'APPROVED'}]});
 const result=await production('fetchPickupWorkspace',env)(pickup);
 assert.equal(result.rows[0].proof_url,'');assert.equal(result.rows[0].photo_status,'PENDING_REVIEW');assert.equal(result.rows[0].photoRejectionNote,'');
});

test('typing into the actual buffered editor survives pending realtime evidence refresh without resetting page',async()=>{
 const ui=await workspaceHost();await ui.type('Uncommitted typing');ui.holdNext();await ui.emit();
 assert.equal(ui.field(),'Uncommitted typing');assert.equal(ui.pageResets(),1);
 await ui.release();assert.equal(ui.field(),'Uncommitted typing');ui.close();
});

const warehousePage=fs.readFileSync(new URL('../src/pages/WarehouseLifecyclePage.tsx',import.meta.url),'utf8');
async function warehouseHost(modern=true){
 let latest={...fresh,proof_check_status:'REUPLOAD_REQUIRED',review_note:'BLURRY_IMAGE: label unclear'},rpcCalls=0;
 const require=createRequire(import.meta.url),module={exports:{}};
 const supabase={rpc:async()=>{rpcCalls++;return{data:{ok:true}};},from:name=>{const q={select(){return q},in(){return q},order(){return q},limit:async()=>({data:name==='be_pickup_parcel_verifications'?(modern?[latest]:[]):[{id:'legacy-review-uuid',pickup_id:'P',parcel_sequence:1,current_photo_url:'stale',review_status:'REUPLOAD_REQUIRED'}],error:null})};return q;}};
 const compiled=ts.transpileModule(warehousePage,{compilerOptions:{target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.CommonJS}}).outputText;
 Function('require','module','exports',compiled)(id=>id==='@/integrations/supabase/client'?{supabase}:id==='./WarehouseWayplanCenterPage'?{default:()=>null}:require(id),module,module.exports);
 let view;await act(async()=>{view=TestRenderer.create(React.createElement(module.exports.default));});
 return{view,text:()=>JSON.stringify(view.toJSON()),rpcCalls:()=>rpcCalls,pending:()=>{latest={...latest,proof_check_status:'PENDING_REVIEW',verification_status:'PENDING_REVIEW',proof_photo_url:'replacement'};},refresh:()=>act(async()=>{await view.root.findAllByType('button').find(b=>b.children.includes('Refresh')).props.onClick();}),close:()=>act(()=>view.unmount())};
}
test('Warehouse displays modern rejection with Rider action and cannot send a verification UUID to legacy reupload RPC',async()=>{
 const ui=await warehouseHost();assert.match(ui.text(),/label unclear/);assert.match(ui.text(),/assigned Rider/i);
 assert.equal(ui.view.root.findAllByType('input').filter(n=>n.props.type==='file').length,0);assert.equal(ui.rpcCalls(),0);ui.close();
});
test('Rider replacement pending review removes Warehouse rework despite stale rejected legacy review',async()=>{
 const ui=await warehouseHost();ui.pending();await ui.refresh();assert.equal(ui.view.root.findAllByType('article').length,0);assert.match(ui.text(),/No rejected parcel-photo rework is waiting/);ui.close();
});
test('cached drafts cannot restore obsolete delivery identifiers over current Rider allocation',()=>{
 const merge=addressEnv.mergePickupEvidence;
 const row=merge({delivery_way_id:'old-synthetic',recipient_name:'Unsaved receiver'},{delivery_way_id:'D-CANONICAL',pickup_id:'P',parcel_sequence:1,weight_kg:5,evidenceWeightKg:5});
 assert.equal(row.delivery_way_id,'D-CANONICAL');assert.equal(row.recipient_name,'Unsaved receiver');
});

test('Warehouse legacy-only rejection retains its replacement file control',async()=>{
 const ui=await warehouseHost(false);assert.equal(ui.view.root.findAllByType('input').filter(n=>n.props.type==='file').length,1);assert.match(ui.text(),/Upload for Data Entry Review/);ui.close();
});
test('committed unsaved edits to a registered parcel survive fresh saved server row',async()=>{
 let rows=[{pickup_id:'P',parcel_sequence:1,delivery_way_id:'D-OLD',recipient_name:'Operator correction after blur',item_price:123,weight_kg:3,evidenceWeightKg:1,proof_url:'old-photo',photoReviewed:true,saved:false}];
 const load=production('loadPickupRows',{workspaceLoadRevision:{current:0},setLoadingRows(){},setMessage(){},setTierAccess(){},setRows:update=>{rows=typeof update==='function'?update(rows):update;},setRowsPickupId(){},fetchPickupWorkspace:async()=>({tierAccess:{},rows:[{...fresh,delivery_way_id:'D-CANONICAL',recipient_name:'Saved server recipient',item_price:99,weight_kg:5,evidenceWeightKg:5,proof_url:'new-photo',photoReviewed:false,saved:true}]}),mergePickupEvidence:addressEnv.mergePickupEvidence});
 await load(pickup,true);assert.equal(rows[0].recipient_name,'Operator correction after blur');assert.equal(rows[0].item_price,123);assert.equal(rows[0].weight_kg,3);assert.equal(rows[0].saved,false);assert.equal(rows[0].delivery_way_id,'D-CANONICAL');assert.equal(rows[0].proof_url,'new-photo');assert.equal(rows[0].photoReviewed,false);
});
test('photo review cannot approve a modern row without current photo evidence',async()=>{
 let calls=0,message;
 const decide=production('decide',{getPhoto:production('getPhoto',{},photoPage),parcelNo:production('parcelNo',{},photoPage),reason:'',note:'',localStorage:{getItem:()=> 'reviewer'},setLoading(){},setMessage:v=>message=v,setRejecting(){},setNote(){},setReason(){},load:async()=>{},supabase:{rpc:async()=>{calls++;return{data:{ok:true}};}}},photoPage);
 await decide({id:'verification-uuid',pickup_id:'P',parcel_sequence:1,review_source:'VERIFICATION'},'APPROVE');assert.equal(calls,0);assert.match(message,/photo.*required/i);
});

test('the final address editor keeps the merchant wording while saving only the corrected address and remarks', () => {
 const AddressFields = production('RecipientAddressFields', {
  React, approvedRecipientAddress: addressEnv.approvedRecipientAddress,
  BufferedDataEntryInput: BufferedInput, Field: ({ children }) => React.createElement('label', null, children),
 });
 const serialize = production('payload', { ...consolidatedBulk, ...recipientPhone, canonicalWayId: (id, sequence) => id + '-' + sequence, isExact: () => false });
 const original = 'Yangon, No. 145, 58th Street, behind the clinic';
 let current;
 function Host(){
  const [row, setRow] = React.useState({pickup_id:'P', parcel_sequence:1, remarks:'Call before arrival', township:'', delivery_address:''});
  current = row;
  return React.createElement(AddressFields, {
   row, inputClass:'', disabled:false,
   onLabel: value => setRow(existing => ({...existing, ...addressEnv.addressLabelPatch(value, existing)})),
   onFinal: value => setRow(existing => ({...existing, delivery_address:value.trim()})),
  });
 }
 let ui;
 act(() => { ui = TestRenderer.create(React.createElement(Host)); });
 const editField = (index, value) => {
  const field = ui.root.findAllByType('textarea')[index];
  act(() => field.props.onChange({target:{value}}));
  act(() => field.props.onBlur());
 };
 editField(0, original);
 assert.deepEqual(ui.root.findAllByType('textarea').map(field => field.props.value),
  [original, 'No. 145, 58th Street, Yangon']);
 editField(1, 'No. 146, 58th Street, Yangon');
 const saved = serialize({...current,recipient_phone:"09123456789 / +959876543210"},pickup);
 assert.equal(saved.recipient_phone,"09123456789");
 assert.equal(saved.recipient_phone_2,"+959876543210");
 assert.equal(saved.delivery_address,'No. 146, 58th Street, Yangon');
 assert.equal(saved.remarks,'Call before arrival\nbehind the clinic');
 assert.equal(Object.values(saved).includes(original),false);
 assert.equal(ui.root.findAllByType('textarea')[0].props.value,original);
 act(() => ui.unmount());
});

test('workspace restores operator address corrections and respects an already saved final address', async () => {
 const original = 'Yangon, No. 145, behind the clinic';
 const edited = 'No. 146, Yangon';
 const env = workspaceEnv({parcel_sequence:1, skipped:false, snapshot:{
  merchantLabelAddress:original, delivery_address:edited, addressLandmarks:['behind the clinic'], remarks:'behind the clinic',
 }});
 const draft = (await production('fetchPickupWorkspace',env)(pickup)).rows[0];
 assert.equal(draft.delivery_address,edited);
 assert.equal(draft.merchantLabelAddress,original);
 assert.equal(draft.remarks,'behind the clinic');
 const saved = env.parcelRowFromProof(pickup, {}, {saved_at:'2026-11-26', delivery_address:original, recipient_address:edited},1);
 assert.equal(saved.delivery_address,edited);
 assert.equal(saved.merchantLabelAddress,undefined);
});

test('printed recipient address matches the saved address and falls back for legacy rows without one', () => {
 const studio = fs.readFileSync(new URL('../src/pages/WaybillStudioPage.tsx',import.meta.url),'utf8');
 const renderLocation = production('recipientLocation',{normalized: row => row},studio);
 assert.equal(renderLocation({recipientAddress:'No. 146, 58th Street, Mandalay',township:'Pyigyitagon'},'WAYBILL'),
  'No. 146, 58th Street, Mandalay');
 assert.equal(renderLocation({recipientAddress:'',township:'Pyigyitagon'},'WAYBILL'),'Pyigyitagon');
});

test('registration grid opens the exact cross-pickup parcel and shares recipient edits with the single form', async()=>{
 const require=createRequire(import.meta.url), module={exports:{}};
 const savedAt=new Date().toISOString();
 const registration=(pickup_id,parcel_sequence,recipient_name)=>({
  pickup_id,parcel_sequence,recipient_name,saved_at:savedAt,delivery_way_id:`WAY-${pickup_id}-${parcel_sequence}`,
  merchant_id:pickup_id==='B'?'BBB':`MERCHANT-${pickup_id}`,contact_no_1:'09123456789',township:'Yangon',recipient_address:'Final address',
  weight_kg:2,item_price:1000,delivery_charges:4000,cod_amount:5000,
 });
 const registrations=[registration('A',1,'Recipient A'),registration('B',1,'Locked parcel'),registration('B',2,'Recipient B')];
 const pickups=[{pickup_id:'A',merchant_id:'MERCHANT-A',expected_parcels:1}];
 const channel={on(){return channel;},subscribe(){return channel;}};
 const supabase={
  rpc:async(name,args)=>{
   if(name==='be_wayid_grouping_pickup_state_v1')return {data:legacyGroupingResponse,error:null};
    if(name==='be_data_entry_pickup_list_web_v16')return {data:pickups,error:null};
   if(name==='be_get_merchants_dropdown')return {data:{source:'merchant_master',options:[{merchant_code:'GSK',merchant_name:'GSK Shop'}]},error:null};
   if(name==='be_data_entry_registration_state_v1')return {data:{rows:registrations.filter(row=>row.pickup_id===args.p_pickup_id)
    .map(row=>({parcel_sequence:row.parcel_sequence,published:row.delivery_way_id==='WAY-B-1'}))},error:null};
   if(name==='be_delivery_location_batch_v10')return {data:[],error:null};
   return {data:{ok:true},error:null};
  },
  from(name){
   let pickupId;
   function data(){
    if(name==='be_merchant_master')return [{merchant_code:'GSK',merchant_name:'GSK Shop'}];
    if(name==='be_data_entry_parcel_details')return registrations.filter(row=>!pickupId||row.pickup_id===pickupId);
    if(name==='be_pickup_parcel_verifications')return registrations.filter(row=>row.pickup_id===pickupId)
     .map(row=>({pickup_id:pickupId,parcel_sequence:row.parcel_sequence,recipient_name:'Earlier photo evidence',actual_weight_kg:1,verification_status:'APPROVED'}));
    return [];
   }
   const query={
    select(){return query;},eq(_,value){pickupId=value;return query;},in(){return query;},
    not(){return query;},order(){return query;},gte(){return query;},lt(){return query;},
    range(){return query;}, abortSignal(){return query;}, limit:async()=>({data:data().slice(0,1),error:null}),
    maybeSingle:async()=>({data:{pickup_id:pickupId,merchant_id:'BBB',expected_parcels:2},error:null}),
    then(resolve){return Promise.resolve({data:data(),error:null}).then(resolve);},
   };
   return query;
  },
  channel:()=>channel,removeChannel(){},
 };
 const route={providerCode:'',routeRegion:'UNRESOLVED',deliveryMode:'UNRESOLVED',mapRequired:false};
 const mocks={
  '@/integrations/supabase/client':{supabase},
  '@/lib/dataEntryRecipientHistory':recipientPhone,
  '@/lib/exactCollection':exactCollection,
  '@/components/BufferedDataEntryInput':{default:BufferedInput},
  '@/lib/registrationStreetMaster':{loadRegistrationStreetMaster:async()=>[]},
  '@/lib/registrationAddress':{showRegistrationHighwayOptions:()=>false},
  '@/lib/registrationHandoff':{HANDOFF_FIELDS:[
   {key:'provider',options:'providers',label:'Handoff Provider'},
   {key:'site',options:'sites',label:'Physical Receiving Site'},
   {key:'branch',options:'branches',label:'Origin Branch'},
  ],handoffOptionLabel:option=>option.label,loadRegistrationHandoffOptions:async()=>({
   providers:[{code:'ROYAL',label:'Royal Express'}],sites:[{code:'SITE',label:'Receiving Site'}],branches:[{code:'MDY',label:'Mandalay'}],
  })},
  '@/components/workflow/DataEntryOsBulkImport':{default:props=>props.open?React.createElement('dialog',{'aria-label':'Upload Excel',onClose:()=>props.setOpen(false)}):null,BULK_UPLOAD_PICKUP_ID:'BULK'},
  '@/lib/dataEntryLocationReadiness':{locationReadiness:()=>'notRequired'},
  '@/lib/defaultAmountEntryType':{defaultAmountEntryType:()=>'ITEM_PRICE_PLUS_DECLARED_DELIVERY'},
  '@/lib/dataEntryRegistrationIdentity':{registrationMerchantCode:value=>value},
   '@/lib/wayIdGroupingClient':groupingClient,
  '@/lib/dataEntryLocationChoices':{findLocationChoice:()=>undefined,regionChoices:[],townshipChoices:[],wardsForTownship:()=>[]},
  '@/lib/dataEntryRegistrationSpreadsheet':{REGISTRATION_SERVICES:['STANDARD'],REGISTRATION_TIERS:['STANDARD'],REGISTRATION_AMOUNT_TYPES:['ITEM_PRICE_PLUS_DECLARED_DELIVERY','DELIVERY_CHARGE_ONLY','EXACT_COLLECTION_AMOUNT']},
  '@/lib/revisedFeePolicy':{revisedFeePolicyApplies:()=>false},
  '@/lib/postalCodeResolver':{searchMasterLocations:()=>[],resolvePostalCode:()=>({quarter:'',postalCode:''})},
  '@/lib/dataEntryServiceProviderRouting':{resolveDataEntryServiceProvider:()=>route,DATA_ENTRY_HANDOFF_STATIONS:[],serviceProviderOfficeLabel:String},
  '@/lib/recipientAddress':addressFormatter.exports,
  '@/lib/consolidatedBulkV115':consolidatedBulk,
 };
 const compiled=ts.transpileModule(page,{compilerOptions:{target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.CommonJS}}).outputText;
 Function('require','module','exports','window',compiled)(
  id=>mocks[id]??(id.startsWith('@/')?{default:()=>null,CorporateDataEntryBinding:()=>null}:require(id)),
  module,module.exports,{setTimeout,clearTimeout},
 );
 let view;
 await act(async()=>{view=TestRenderer.create(React.createElement(module.exports.default));});
 try{
  const form=()=>view.root.findByProps({'data-compact-recycled-form-v83':'true'});
  const button=(label)=>view.root.findAllByType('button').find(node=>node.children.includes(label));
  const gridName=()=>view.root.findAllByType('label').find(node=>node.findAllByType('span').some(span=>span.children.includes('Grid recipient name'))).findByType('input');
  const formName=()=>form().findAllByType('label').find(node=>node.findAllByType('span').some(span=>span.children.some(child=>typeof child==='string'&&child.includes('Recipient Name')))).findByType('input');
  const open=label=>act(async()=>button(label).props.onClick({stopPropagation(){}}));
  const edit=async (input,value)=>{
   await act(async()=>input().props.onChange({target:{value}}));
   await act(async()=>input().props.onBlur());
  };

  assert.equal(formName().props.value,'Recipient A');
  await open('Upload Excel');
  const uploadDialog=view.root.findByProps({'aria-label':'Upload Excel'});
  await act(async()=>uploadDialog.props.onClose());
  const branch=()=>form().findByProps({'aria-label':'Origin Branch'});
  assert.equal(branch().props.value,'');
  assert.equal(branch().props.disabled,false);
  await act(async()=>branch().props.onChange({target:{value:'MDY'}}));
  assert.equal(branch().props.value,'MDY');
  await edit(formName,'Unsaved A');
  assert.equal(gridName().props.value,'Unsaved A');
  await open('WAY-B-2');
  assert.equal(button('WAY-B-2').props['aria-current'],'true');
  assert.equal(formName().props.value,'Recipient B');
  const originalMerchant=()=>form().findAllByType('select').find(node=>
   node.findAllByType('option').some(option=>option.props.value==='GSK'));
  assert.equal(originalMerchant().props.value,'');
  assert.equal(originalMerchant().props.disabled,false);
  await act(async()=>originalMerchant().props.onChange({target:{value:'GSK'}}));
  assert.equal(originalMerchant().props.value,'GSK');
  assert.ok(form().findAllByType('input').some(input=>input.props.type==='number'&&String(input.props.value)==='2'));
  await edit(gridName,'Edited in grid');
  assert.equal(formName().props.value,'Edited in grid');
  assert.equal(view.root.findAllByType('button').filter(node=>node.children.includes('WAY-B-2')).length,1);
  await edit(formName,'Edited in form');
  assert.equal(gridName().props.value,'Edited in form');

  await open('WAY-B-1');
  assert.equal(formName().props.value,'Locked parcel');
  assert.ok(form().findAllByType('fieldset').some(fieldset=>fieldset.props.disabled));
  assert.equal(view.root.findAllByType('span').some(node=>node.children.includes('Grid recipient name')),false);

  await open('WAY-A-1');
  assert.equal(formName().props.value,'Unsaved A');
  await open('WAY-B-2');
  assert.equal(formName().props.value,'Edited in form');
 }finally{await act(async()=>view.unmount());}
});


// Keep actual production handlers under test; mock only the data/RPC boundary.
test('managed workspace restores the owner snapshot and distinguishes staging from Finance',async()=>{
 const groupingData={ok:true,managed:true,pickup_date:'2026-12-25',protected_sequences:[],rows:[{
  id:'synthetic-stage',parcel_sequence:1,revision:2,status:'STAGED',merchant_code:'MMA',owned:true,way_id:null,
  editor_snapshot:{recipient_name:'Owner staged name',item_price:123,proof_url:'must not replace evidence'},
 }]};
 const env=workspaceEnv(null,fresh,{},groupingData);
 const {rows}=await production('fetchPickupWorkspace',env)(pickup);
 assert.equal(rows[0].recipient_name,'Owner staged name');assert.equal(rows[0].delivery_way_id,'TQR-P-1');
 assert.equal(rows[0].grouping.status,'STAGED');assert.equal(rows[0].saved,false);assert.equal(rows[0].registrationExists,false);
 assert.equal(rows[0].proof_url,'new-photo');
});
test('managed workspace cannot read another encoder snapshot and never reports a provisional row as registered',async()=>{
 const groupingData={ok:true,managed:true,pickup_date:'2026-12-25',protected_sequences:[],rows:[{
  id:'synthetic-stage',parcel_sequence:1,revision:1,status:'STAGED',merchant_code:'MMA',owned:false,way_id:null,
 }]};
 const env=workspaceEnv({parcel_sequence:1,skipped:false,snapshot:{recipient_name:'Stale local name'}},fresh,{},groupingData);
 const {rows}=await production('fetchPickupWorkspace',env)(pickup);
 assert.notEqual(rows[0].recipient_name,'Stale local name');assert.equal(rows[0].grouping.owned,false);assert.equal(rows[0].saved,false);
});
test('managed Save All uses staging and never invokes the old batch financial mutation',async()=>{
 const selectedPickup={pickup_id:'P',merchant_id:'MMA',city:'Yangon'};
 const state={ok:true,managed:true,pickup_date:'2026-12-25',protected_sequences:[],rows:[]};
 const staged=[];const rpcCalls=[];
 const env={selectedPickup,rows:[{pickup_id:'P',parcel_sequence:1,saved:false,checking:false,skipped:false,recipient_name:'Test'}],
  supabase:{rpc:async(name)=>{rpcCalls.push(name);assert.equal(name,'be_wayid_grouping_pickup_state_v1');return {data:state,error:null}}},
  rowSaveObstacle:()=>'',preserveBlockedDrafts:async()=>{},registrationSavePayload:async(row)=>({...row,merchant_id:'MMA'}),
  stageNewGroupingRow:async(row,s,p)=>{staged.push({row,s,p})},setBulkMessage(){},
 };
 const result=await production('persistAllRows',env)('test');
 assert.equal(result.groupingManaged,true);assert.equal(result.staged_count,1);assert.equal(result.saved_count,0);
 assert.equal(staged.length,1);assert.deepEqual(rpcCalls,['be_wayid_grouping_pickup_state_v1']);
});
test('generating a managed waybill stops before publication when confirmation is pending',async()=>{
 let published=0,message;
 const row={pickup_id:'P',parcel_sequence:1,saved:false};
 const env={selectedPickupId:'P',activeWorkspace:true,loadingRows:false,gridOpening:false,waybillBusy:false,bulkSaving:false,bulkCalculating:false,groupingBusy:false,
  setWaybillBusy(){},setWaybillMessage:x=>message=x,setWaybillMessageKind(){},rows:[row],
  supabase:{rpc:async(name)=>{assert.equal(name,'be_wayid_grouping_pickup_state_v1');return {data:{ok:true,managed:true,pickup_date:'2026-12-25',protected_sequences:[],rows:[]},error:null}}},
  synchronizePendingLocationsForWaybill:async(rows)=>rows,persistAllRows:async()=>({groupingManaged:true}),
  groupingPanelRef:{current:{review:async()=>false}},
  authoritativeReadySequences:async()=>{published++;return [1]},refreshDailyGrid:async()=>{},
 };
 await production('createAndGenerateWaybill',env)();
 assert.equal(published,0);assert.match(message,/confirmation required/);
});

test('registration reads retry transient failures once but never retry access-denied reads',async()=>{
 const retry=production('retryDataEntryRead',{transientDataEntryReadFailure:production('transientDataEntryReadFailure',{}),setTimeout:fn=>fn()});
 let calls=0;
 const recovered=await retry(async()=>++calls===1?{status:520,error:{message:'connection refused'}}:{data:[1],error:null});
 assert.equal(calls,2);assert.deepEqual(recovered.data,[1]);
 calls=0;const denied=await retry(async()=>{calls++;return {status:403,error:{code:'42501',message:'permission denied'}};});assert.equal(calls,1);assert.equal(denied.error.code,'42501');
 calls=0;await retry(async()=>{calls++;return {status:504,error:{message:'timeout'}};});assert.equal(calls,2);
});
