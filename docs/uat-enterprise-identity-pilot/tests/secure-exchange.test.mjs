import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
globalThis.crypto??=webcrypto;
import {startSecureExchange,finishSecureExchange} from '../server/secure-exchange.mjs';
import {sealTicket,openTicket,TICKET_TTL_MS} from '../server/mfa-ticket.mjs';
const subject='11111111-1111-1111-1111-111111111111', uid='22222222-2222-2222-2222-222222222222';
const proof={code:'a'.repeat(64),state:'b'.repeat(64),verifier:'c'.repeat(64)};
const secret='dummy-only-test-key-not-a-real-service-key'.repeat(2);
function fixture(purpose='approver',hasFactor=true){
 let verification=false,used=false,enabled=true,challenges=0,opened=0;
 const user={id:uid,email:'test@example.invalid'};
 const session=()=>({user,access_token:verification?'verified-uat-token':'initial-uat-token',refresh_token:verification?'verified-refresh':'initial-refresh'});
 return {disable:()=>enabled=false,challenges:()=>challenges,deps:{
  redeem:async()=>({subject,purpose,audience:'britium-uat'}),
  resolve:async()=>enabled?{local_subject:uid,purpose,email:user.email}:null,
  getLocal:async()=>user,link:async()=>({user,properties:{hashed_token:'local'}}),verifyLocal:async()=>({user,session:session()}),
  openLocal:async()=>{const invocation=++opened;return {assurance:async()=>({currentLevel:verification?'aal2':'aal1',nextLevel:hasFactor?'aal2':'aal1'}),
    verifiedTotpFactor:async()=>hasFactor?'verified-factor':null,
    challengeAndVerify:async(f,code)=>{assert.equal(f,'verified-factor');assert(invocation>1);challenges++;if(used||code!=='123456')throw Error('invalid MFA');used=true;verification=true;},session:async()=>session()};}
 }};
}
test('administrator receives encrypted challenge only, then native AAL2 session',async()=>{
 const {deps,challenges}=fixture();const result=await startSecureExchange(proof,deps,secret);
 assert.equal(result.mfa_required,true);assert.equal(result.access_token,undefined);assert(!result.ticket.includes('initial-uat-token'));assert.equal(challenges(),0);assert(result.expires_at>Date.now());
 await assert.rejects(()=>finishSecureExchange({...proof,ticket:result.ticket,otp:'000000'},deps,secret));
 assert.equal(challenges(),1);
 const verified=await finishSecureExchange({...proof,ticket:result.ticket,otp:'123456'},deps,secret);
 assert.equal(verified.access_token,'verified-uat-token');assert.equal(challenges(),2);
 await assert.rejects(()=>finishSecureExchange({...proof,ticket:result.ticket,otp:'123456'},deps,secret));
});
test('approver cannot get an AAL1 session or bypass missing local MFA',async()=>{
 await assert.rejects(()=>startSecureExchange(proof,fixture('approver',false).deps,secret));
});
test('reviewer gets normal local session only when local policy permits',async()=>{
 const result=await startSecureExchange(proof,fixture('reviewer',false).deps,secret);
 assert.equal(result.local_subject,uid);
 assert.equal((await startSecureExchange(proof,fixture('reviewer',true).deps,secret)).mfa_required,true);
});
test('encrypted MFA ticket is bound to verifier, expires, and is tamper resistant',async()=>{
 const t=await sealTicket({example:true},proof.verifier,secret,100);
 await assert.rejects(()=>openTicket(t,'d'.repeat(64),secret,110));
 await assert.rejects(()=>openTicket(t,proof.verifier,secret,100+TICKET_TTL_MS+1));
 await assert.rejects(()=>openTicket(t.replace(/.$/,c=>c==='x'?'y':'x'),proof.verifier,secret,110));
 assert.equal((await openTicket(t,proof.verifier,secret,110)).example,true);
});
test('disabled mapping cannot finish MFA',async()=>{
 const f=fixture(); const r=await startSecureExchange(proof,f.deps,secret);f.disable();
 await assert.rejects(()=>finishSecureExchange({...proof,ticket:r.ticket,otp:'123456'},f.deps,secret));
});
