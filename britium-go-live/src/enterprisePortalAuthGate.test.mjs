import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const path = new URL('./enterprisePortalAuthGate.ts', import.meta.url);
const src = readFileSync(path,'utf8').replace(/^import .*;\n/m,'').replace(/export async function/,'async function').replace(/path: string/g,'path');
async function gate(hash,session=null){
  let checks=0; const window={location:{hash,pathname:'/'}}; const store=new Map();
  const storage={getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)};
  const context={window,document:{readyState:'loading',addEventListener(){}},localStorage:storage,sessionStorage:storage,console,supabase:{auth:{getSession:async()=>{checks++;return{data:{session}}}}}};
  await runInNewContext(src+'\ncheckEnterpriseAuthGate()',context);
  return {hash:window.location.hash,checks};
}
test('signed-out rider entry retains own authentication',async()=>assert.deepEqual(await gate('#/rider-app?mode=training'),{hash:'#/rider-app?mode=training',checks:0}));
test('signed-out finance still requires enterprise login',async()=>assert.deepEqual(await gate('#/finance'),{hash:'/login?next=%2Ffinance',checks:1}));
test('merchant route retains query',async()=>assert.deepEqual(await gate('#/merchant-accounts?merchant=TEST'),{hash:'#/merchant-accounts?merchant=TEST',checks:0}));
test('authenticated dashboard stays in place',async()=>assert.deepEqual(await gate('#/dashboard',{user:{id:'test'}}),{hash:'#/dashboard',checks:1}));
