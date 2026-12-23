import test from "node:test";import assert from "node:assert/strict";
import {startHandoff,readConsent,callbackUrl,consumeHandoff,sha256hex,PROD_ORIGIN,UAT_ORIGIN} from "../web/enterprise-handoff.mjs";
import {exchangePilot,parseExchange} from "../server/exchange-core.mjs";
const storage=()=>{const m=new Map();return{setItem:(k,v)=>m.set(k,v),getItem:k=>m.get(k)??null,removeItem:k=>m.delete(k)}};
const code="1".repeat(64);const sub="10000000-0000-0000-0000-000000000001",local="20000000-0000-0000-0000-000000000002";
const good={code,verifier:"2".repeat(64),state:"3".repeat(64)};
test("handoff is one-use, SHA256 bound, and only redirects to fixed hosts",async()=>{
 const store=storage(),dest=await startHandoff(store,UAT_ORIGIN,10);
 const u=new URL(dest);assert.equal(u.origin,PROD_ORIGIN);
 const params=readConsent(u.hash.split("?")[1],PROD_ORIGIN);
 const cb=new URL(callbackUrl(code,params.state,PROD_ORIGIN));
 assert.equal(cb.origin,UAT_ORIGIN);
 const item=consumeHandoff(cb.hash.split("?")[1],store,UAT_ORIGIN,11);
 assert.equal(await sha256hex(item.verifier),params.challenge);
 assert.equal(item.code,code);assert.throws(()=>consumeHandoff(cb.hash.split("?")[1],store,UAT_ORIGIN,12));
});
test("tampered state and expired attempts fail closed",async()=>{
 const store=storage(),dest=await startHandoff(store,UAT_ORIGIN,10);
 const {state}=readConsent(new URL(dest).hash.split("?")[1],PROD_ORIGIN);
 assert.throws(()=>consumeHandoff("enterprise_code="+code+"&enterprise_state="+"c".repeat(64),store,UAT_ORIGIN,11));
 assert.throws(()=>consumeHandoff("enterprise_code="+code+"&enterprise_state="+state,store,UAT_ORIGIN,12));
 const another=storage(),d=await startHandoff(another,UAT_ORIGIN,10),s=readConsent(new URL(d).hash.split("?")[1],PROD_ORIGIN).state;
 assert.throws(()=>consumeHandoff("enterprise_code="+code+"&enterprise_state="+s,another,UAT_ORIGIN,15*60*1000+10));
});
test("foreign origins and duplicate parameters are rejected",async()=>{
 await assert.rejects(startHandoff(storage(),PROD_ORIGIN));
 assert.throws(()=>readConsent("challenge="+code+"&state="+code, UAT_ORIGIN));
 assert.throws(()=>readConsent("challenge="+code+"&challenge="+code+"&state="+code,PROD_ORIGIN));
 assert.throws(()=>callbackUrl(code,code,UAT_ORIGIN));
});
test("exchange returns only the native UAT session and mapped ID",async()=>{
 const r=await exchangePilot({...good,role:"superadmin",email:"untrusted@example.invalid"},{redeem:async x=>{assert.deepEqual(x,parseExchange(good));return {audience:"britium-uat",subject:sub,purpose:"reviewer",access_token:"DO_NOT_RETURN"}},
  resolve:async (id,p)=>{assert.equal(id,sub);assert.equal(p,"reviewer");return {local_subject:local,email:"local@example.invalid",purpose:"reviewer"}},
  getLocal:async id=>({id,email:"local@example.invalid"}),
  link:async email=>({user:{id:local,email},properties:{hashed_token:"UAT_TOKEN",action_link:"DO_NOT_RETURN"}}),
  verifyLocal:async hash=>{assert.equal(hash,"UAT_TOKEN");return{user:{id:local},session:{access_token:"LOCAL_ACCESS",refresh_token:"LOCAL_REFRESH",provider_token:"DO_NOT_RETURN"}}}
 });
 assert.deepEqual(r,{access_token:"LOCAL_ACCESS",refresh_token:"LOCAL_REFRESH",local_subject:local});
});
const deps=()=>({redeem:async()=>({audience:"britium-uat",subject:sub,purpose:"reviewer"}),resolve:async()=>({local_subject:local,email:"local@example.invalid",purpose:"reviewer"}),getLocal:async id=>({id,email:"local@example.invalid"}),link:async()=>({user:{id:local},properties:{hashed_token:"UAT_TOKEN"}}),verifyLocal:async()=>({user:{id:local},session:{access_token:"LOCAL_ACCESS",refresh_token:"LOCAL_REFRESH"}})});
test("invalid or expired proof never reaches local Resolve",async()=>{
 const d=deps();d.redeem=async()=>{throw Error("used")};d.resolve=async()=>assert.fail("resolve called");
 await assert.rejects(exchangePilot(good,d),/used/);
});
test("wrong audience, non-approved purpose, no map, wrong role, and mismatched auth user are rejected",async()=>{
 let d=deps();d.redeem=async()=>({audience:"production",subject:sub,purpose:"reviewer"});await assert.rejects(exchangePilot(good,d));
 d=deps();d.redeem=async()=>({audience:"britium-uat",subject:sub,purpose:"any"});await assert.rejects(exchangePilot(good,d));
 d=deps();d.resolve=async()=>null;await assert.rejects(exchangePilot(good,d));
 d=deps();d.resolve=async()=>({local_subject:local,email:"local@example.invalid",purpose:"approver"});await assert.rejects(exchangePilot(good,d));
 d=deps();d.getLocal=async()=>({id:sub,email:"local@example.invalid"});await assert.rejects(exchangePilot(good,d));
 d=deps();d.link=async()=>({user:{id:sub},properties:{hashed_token:"NOT_ALLOWED"}});await assert.rejects(exchangePilot(good,d));
 d=deps();d.verifyLocal=async()=>({user:{id:sub},session:{access_token:"WRONG",refresh_token:"WRONG"}});await assert.rejects(exchangePilot(good,d));
});
test("malformed inputs never contact production",async()=>{
 let d=deps();d.redeem=async()=>assert.fail("redeem called");
 for(const body of [null,{...good,verifier:"bad"},{...good,state:"foo"},[good]])await assert.rejects(exchangePilot(body,d));
});
