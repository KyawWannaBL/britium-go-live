import assert from 'node:assert/strict';
let createAccountHandler;try{({createAccountHandler}=await import('../supabase/functions/be-admin-accounts/handler.mjs'));}catch(e){if(e.code!=='ERR_MODULE_NOT_FOUND')throw e;createAccountHandler=()=>async()=>new Response('{}',{status:501});}
function harness(role='superadmin', failure=''){
 const tables={be_master_riders:[{rider_code:'RID1',status:'ACTIVE',branch_code:'YGN'}],be_master_drivers:[{driver_code:'DRV1',status:'ACTIVE',branch_code:'YGN'}],be_master_helpers:[{helper_code:'HLP1',status:'ACTIVE',branch_code:'YGN'}],be_mobile_workforce_accounts:[],be_audit_events:[],profiles:[],be_role_authority_matrix:[{role_id:'merchant',is_active:true,can_access_portal:true},{role_id:'rider',is_active:true,can_access_portal:true},{role_id:'driver',is_active:true,can_access_portal:true},{role_id:'helper',is_active:true,can_access_portal:true}],be_branch_offices:[{branch_code:'YGN',status:'ACTIVE'}],be_user_account_registry:[],be_employee_master:[{employee_id:'EMP1',employee_code:'EMP1',branch_code:'YGN',status:'active',auth_user_id:null}],be_master_merchants:[{merchant_code:'ABC',merchant_name:'Example',status:'ACTIVE'}],be_merchant_accounts:[],be_master_data_rows:[{dataset_key:'employee_master',record_key:'EMP1',status:'active',payload:{employee_code:'EMP1'}}],be_employee_territory_assignments:[]};let mutations=0,creates=0,signouts=0;
 const admin={from(table){let filters=[],operation='select',payload;const q={select(){return q;},eq(k,v){filters.push(r=>r[k]===v);return q;},is(k,v){return q.eq(k,v);},ilike(k,v){filters.push(r=>String(r[k]||'').toLowerCase()===v.toLowerCase());return q;},in(k,values){filters.push(r=>values.includes(r[k]));return q;},or(expression){const clauses=expression.split(',').map(part=>part.split('.eq.'));filters.push(row=>clauses.some(([k,v])=>row[k]===v));return q;},order(){return q;},limit(){return q;},insert(v){operation='insert';payload=v;return q;},update(v){operation='update';payload=v;return q;},delete(){operation='delete';return q;},async maybeSingle(){const r=await q;return {...r,data:r.data?.[0]||null};},then(resolve,reject){try{const rows=tables[table]||[];const matched=rows.filter(r=>filters.every(f=>f(r)));if(operation!=='select')mutations++;if(failure===table&&operation!=='select')return Promise.resolve({error:{message:'Database unavailable'}}).then(resolve,reject);if(operation==='insert'){const input=Array.isArray(payload)?payload:[payload];rows.push(...input.map(x=>({...x})));return Promise.resolve({data:input,error:null}).then(resolve,reject);}if(operation==='update')matched.forEach(r=>Object.assign(r,payload));if(operation==='delete')tables[table]=rows.filter(r=>!matched.includes(r));return Promise.resolve({data:matched,error:null}).then(resolve,reject);}catch(e){return Promise.reject(e).then(resolve,reject);}}};return q;},auth:{admin:{createUser:async()=>{creates++;return {data:{user:{id:'NEW'}},error:null};},updateUserById:async()=>({data:{user:{id:'NEW'}},error:null}),deleteUser:async()=>({error:null}),signOut:async()=>{signouts++;return {error:null};}}}};
 const caller={auth:{getUser:async()=>({data:{user:{id:'CALLER',app_metadata:{role:'superadmin'}}},error:null})},rpc:async()=>({data:{authorized:true,auth_user_id:'CALLER',role},error:null})};
 const handler=createAccountHandler({createClient:(_u,key)=>key==='service'?admin:caller,env:{SUPABASE_URL:'https://example.test',SUPABASE_ANON_KEY:'anon',SUPABASE_SERVICE_ROLE_KEY:'service'}});
 return {tables,get mutations(){return mutations;},get creates(){return creates;},send:async body=>{const response=await handler(new Request('https://example.test',{method:'POST',headers:{authorization:'Bearer verified-token','content-type':'application/json'},body:JSON.stringify(body)}));return {status:response.status,body:await response.json()};}};
}
const create={action:'create_account',merchant_code:'ABC',email:'new@example.test',full_name:'Merchant',password:'User-supplied-password'};
let h=harness('finance');assert.equal((await h.send(create)).status,403,'finance must not gain auth-admin powers through a valid JWT or app_metadata');assert.equal(h.creates,0);
h=harness();assert.equal((await h.send({action:'validate_workforce_branch',branch_code:'YGN'})).status,200);assert.equal((await h.send({action:'validate_workforce_branch',branch_code:'UNKNOWN'})).status,400);assert.equal(h.mutations,0);
h=harness('finance');assert.equal((await h.send({action:'validate_workforce_branch',branch_code:'YGN'})).status,403);
h=harness();let r=await h.send({...create,role:'superadmin'});assert.equal(r.status,400,'merchant role escalation rejected');assert.equal(h.creates,0);
h=harness();r=await h.send(create);assert.equal(r.status,200);assert.equal(h.tables.be_user_account_registry[0].auth_user_id,'NEW');assert.equal(h.tables.be_user_account_registry[0].role_code,'merchant');assert.equal(h.tables.be_user_account_registry[0].user_role,'merchant');assert.equal(h.tables.be_merchant_accounts[0].merchant_code,'ABC');
r=await h.send({...create,email:'duplicate@example.test'});assert.equal(r.status,409,'duplicate linked login refused before creating auth user');assert.equal(h.creates,1);
r=await h.send({action:'update_account',user_id:'NEW',full_name:'Edited',phone:'123'});assert.equal(r.status,200);assert.equal(h.tables.be_user_account_registry[0].full_name,'Edited');
r=await h.send({action:'delete_account',user_id:'NEW'});assert.equal(r.status,200);assert.equal(h.tables.be_user_account_registry[0].active,false);assert.equal(h.tables.be_merchant_accounts[0].status,'INACTIVE');
h=harness();r=await h.send({...create,merchant_code:'MISSING'});assert.equal(r.status,404);assert.equal(h.creates,0);
h=harness('superadmin','be_user_account_registry');r=await h.send(create);assert.equal(r.status,500,'registry failure must never report successful provisioning');
h=harness();r=await h.send({action:'create_account',employee_code:'EMP1',role:'rider',branch_code:'YGN',email:'worker@example.test',password:'User-supplied-password',full_name:'Worker'});assert.equal(r.status,200);assert.equal(h.tables.be_user_account_registry[0].worker_code,'EMP1');assert.equal(h.tables.be_employee_territory_assignments[0].scope_type,'BRANCH');
h=harness();r=await h.send({...create,merchant_code:undefined,employee_code:'EMP1',role:'rider',branch_code:'FAKE'});assert.equal(r.status,400);assert.equal(h.creates,0);
h=harness();h.tables.be_role_authority_matrix[0].is_active=false;r=await h.send(create);assert.equal(r.status,400);assert.equal(h.creates,0);
h=harness();await h.send(create);assert.equal(h.tables.be_audit_events.length,1);assert.ok(!JSON.stringify(h.tables.be_audit_events).includes(create.password));
for(const [type,code] of [['rider','RID1'],['driver','DRV1'],['helper','HLP1']]){
 h=harness();h.tables.be_employee_master=[];r=await h.send({...create,merchant_code:undefined,workforce_type:type,workforce_code:code,role:type});assert.equal(r.status,200,'direct workforce master must provision without an invented HR record');assert.equal(h.tables.be_user_account_registry[0].worker_code,code);assert.equal(h.tables.be_user_account_registry[0].role_code,type);assert.equal(h.tables.be_employee_master.length,0);
 assert.equal(h.tables.be_mobile_workforce_accounts[0].auth_user_id,'NEW');
 assert.equal(h.tables.be_mobile_workforce_accounts[0].workforce_code,code);
 assert.equal(h.tables.be_mobile_workforce_accounts[0].role,type.toUpperCase());
 assert.equal(h.tables.be_mobile_workforce_accounts[0][type+'_code'],code);
 r=await h.send({action:'list_accounts',workforce_type:type,workforce_code:code});assert.equal(r.body.rows.length,1);
 r=await h.send({action:'block_user',user_id:'NEW'});assert.equal(r.status,200);r=await h.send({action:'unblock_user',user_id:'NEW'});assert.equal(r.status,200,'restore must use active direct workforce master');
 h.tables['be_master_'+type+'s'][0].status='INACTIVE';r=await h.send({action:'unblock_user',user_id:'NEW'});assert.equal(r.status,400);
 h=harness();r=await h.send({...create,merchant_code:undefined,workforce_type:type,workforce_code:code,role:'finance'});assert.equal(r.status,400,'direct workforce role must equal master type');assert.equal(h.creates,0);
}
// Reject an existing legacy field identity before creating a duplicate login.
h=harness();h.tables.be_mobile_workforce_accounts.push({worker_id:'legacy',workforce_code:'RID1',auth_user_id:'OLD'});
r=await h.send({...create,merchant_code:undefined,workforce_type:'rider',workforce_code:'RID1',role:'rider'});
assert.equal(r.status,409);assert.equal(h.creates,0);
h=harness('superadmin','be_mobile_workforce_accounts');
r=await h.send({...create,merchant_code:undefined,workforce_type:'driver',workforce_code:'DRV1',role:'driver'});
assert.equal(r.status,500);assert.equal(h.tables.be_user_account_registry.length,0);
assert.equal(h.tables.be_employee_territory_assignments.length,0);
// Editing login contact details must reach the exact linked Rider App identity.
h=harness();
h.tables.be_user_account_registry.push({auth_user_id:'RID-AUTH',full_name:'Previous Name',role_code:'rider',status:'active',active:true,worker_code:'RID1'});
h.tables.be_mobile_workforce_accounts.push({auth_user_id:'RID-AUTH',workforce_type:'RIDER',workforce_code:'RID1',rider_code:'RID1',display_name:'Previous Name',full_name:'Previous Name',name:'Previous Name',phone:'09999',status:'Active',is_active:true},{auth_user_id:'OTHER-AUTH',workforce_type:'rider',workforce_code:'RID2',display_name:'Other Rider',phone:'+959123456789',status:'Active',is_active:true});
h.tables.be_mobile_workforce_accounts.push({auth_user_id:'RID-AUTH',workforce_type:'helper',workforce_code:'HLP1',display_name:'Other role',phone:'09999'});
r=await h.send({action:'update_account',user_id:'RID-AUTH',full_name:'Updated Rider',phone:'+959123456789'});
assert.equal(r.status,200);
assert.equal(h.tables.be_mobile_workforce_accounts[0].display_name,'Updated Rider','Rider App profile must follow the edited login identity');
assert.equal(h.tables.be_mobile_workforce_accounts[0].full_name,'Updated Rider');assert.equal(h.tables.be_mobile_workforce_accounts[0].name,'Updated Rider');
for(const key of ['phone','phone_primary','phone_number','phone_e164'])assert.equal(h.tables.be_mobile_workforce_accounts[0][key],'+959123456789');
assert.equal(h.tables.be_mobile_workforce_accounts[0].workforce_code,'RID1');assert.equal(h.tables.be_mobile_workforce_accounts[0].rider_code,'RID1');assert.equal(h.tables.be_mobile_workforce_accounts[0].status,'Active');assert.equal(h.tables.be_mobile_workforce_accounts[0].is_active,true);
assert.equal(h.tables.be_mobile_workforce_accounts[1].display_name,'Other Rider','a shared phone must not relink another person');
assert.equal(h.tables.be_mobile_workforce_accounts[2].display_name,'Other role','an account alias in another workforce role stays unchanged');
r=await h.send({action:'update_account',user_id:'RID-AUTH',full_name:'Wrong',workforce_code:'RID2',workforce_type:'rider'});assert.equal(r.status,400,'contact editor still cannot transfer workforce codes');
h=harness('superadmin','be_mobile_workforce_accounts');h.tables.be_user_account_registry.push({auth_user_id:'RID-AUTH',role_code:'rider'});r=await h.send({action:'update_account',user_id:'RID-AUTH',full_name:'Edited',phone:'+959123456789'});assert.equal(r.status,500,'mobile profile sync failure must not report a successful save');
console.log('PASS authoritative server authorization, safe roles, linkage, CRUD and failure reporting');
