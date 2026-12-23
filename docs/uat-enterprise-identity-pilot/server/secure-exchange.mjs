import { exchangePilot } from "./exchange-core.mjs";
import { sealTicket,openTicket } from "./mfa-ticket.mjs";
// Auth re-verifies the challenge using its own one-use MFA challenge and rate limits.
const finalSession=(session,subject)=>({
  access_token:session.access_token,refresh_token:session.refresh_token,local_subject:subject
});
const verifiedSession=(session,subject)=>session&&session.user?.id===subject&&typeof session.access_token==="string"&&typeof session.refresh_token==="string";
export async function startSecureExchange(body,deps,secret){
  let identity;
  const native=await exchangePilot(body,{...deps,resolve:async (subject,purpose)=>{
    identity={subject,purpose};
    return await deps.resolve(subject,purpose);
  }});
  const local=await deps.openLocal(native);
  const assurance=await local.assurance();
  if(!assurance||!["aal1","aal2"].includes(assurance.currentLevel))throw Error("invalid assurance");
  // The approver's established UAT factor is mandatory; never return AAL1.
  const requiresMfa=identity.purpose==="approver"||assurance.nextLevel==="aal2";
  if(requiresMfa&&assurance.currentLevel!=="aal2"){
    const factor=await local.verifiedTotpFactor();
    if(!factor)throw Error("training MFA not configured");
    const challenge=await local.challenge(factor);
    if(!challenge)throw Error("training MFA unavailable");
    return {mfa_required:true,ticket:await sealTicket({native,identity,factor,challenge},body.verifier,secret)};
  }
  if(!verifiedSession(await local.session(),native.local_subject))throw Error("invalid session");
  return finalSession(await local.session(),native.local_subject);
}
export async function finishSecureExchange(body,deps,secret){
  if(typeof body?.otp!=="string"||!/^\d{6}$/.test(body.otp))throw Error("invalid challenge");
  const p=await openTicket(body.ticket,body.verifier,secret);
  const mapping=await deps.resolve(p.identity.subject,p.identity.purpose);
  if(mapping?.local_subject!==p.native.local_subject||mapping?.purpose!==p.identity.purpose)throw Error("not enrolled");
  const local=await deps.openLocal(p.native);
  await local.verify(p.factor,p.challenge,body.otp);
  const assurance=await local.assurance();
  const session=await local.session();
  if(assurance?.currentLevel!=="aal2"||!verifiedSession(session,p.native.local_subject))throw Error("training MFA incomplete");
  return finalSession(session,p.native.local_subject);
}
