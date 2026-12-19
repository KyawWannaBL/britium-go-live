import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const src=readFileSync(process.env.UAT_RIDER_SOURCE || new URL('../src/lib/riderPortalSupabase.ts',import.meta.url),'utf8').replace(/^import .*;\n/m,'').replace(/: SupabaseClient \| null/g,'').replace(/: SupabaseClient/g,'').replace(/: boolean/g,'').replace(/export default getRiderSupabase;/,'').replace(/export function/g,'function').replace(/import\.meta\.env/g,'env');
const uat='https://hgijdyfwmvskchsruknp.supabase.co';
const prod='https://dltavabvjwocknkyvwgz.supabase.co';
const pub='sb_publishable_training_fixture';
const jwt=(ref,role)=>'e30.'+Buffer.from(JSON.stringify({ref,role})).toString('base64url')+'.test';
function check(url,key){
 let calls=0; const ctx={env:{VITE_SUPABASE_URL:url,VITE_SUPABASE_ANON_KEY:key},atob,createClient:(url,key)=>{calls++;return{url,key}}};
 const api=runInNewContext(src+'\n({configured:riderSupabaseConfigured,get:getRiderSupabase})',ctx);
 return {configured:api.configured(),get:api.get,calls:()=>calls};
}
for(const [name,url,key] of [['production',prod,pub],['unrelated project','https://another.supabase.co',pub],['empty key',uat,''],['secret key',uat,'sb_secret_fixture'],['wrong project legacy JWT',uat,jwt('dltavabvjwocknkyvwgz','anon')],['service role legacy JWT',uat,jwt('hgijdyfwmvskchsruknp','service_role')]]){
 test('UAT rider rejects '+name,()=>{const a=check(url,key);assert.equal(a.configured,false);assert.throws(()=>a.get());assert.equal(a.calls(),0)});
}
test('exact UAT with publishable key initializes once',()=>{const a=check(uat+'/',pub);assert.equal(a.configured,true);assert.equal(a.get().url,uat);assert.equal(a.get().key,pub);assert.equal(a.calls(),1)});
test('exact UAT with matching legacy anonymous key initializes',()=>{const a=check(uat,jwt('hgijdyfwmvskchsruknp','anon'));assert.equal(a.configured,true);assert.equal(a.get().url,uat);assert.equal(a.calls(),1)});
