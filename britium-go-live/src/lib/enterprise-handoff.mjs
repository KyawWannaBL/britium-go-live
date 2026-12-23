export const PROD_ORIGIN="https://www.britiumexpress.com";
export const UAT_ORIGIN="https://uat.britiumexpress.com";
const hex64=/^[a-f0-9]{64}$/;
const key="britium.uat.enterprise.pending.v1";
const valid=(x)=>typeof x==="string"&&hex64.test(x);
const randomHex=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),n=>n.toString(16).padStart(2,"0")).join("");
export async function sha256hex(input){return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(input))),x=>x.toString(16).padStart(2,"0")).join("")}
export async function startHandoff(storage,origin,now=Date.now()){
  if(origin!==UAT_ORIGIN)throw Error("UAT sign-in disabled on this origin");
  const verifier=randomHex(),state=randomHex(),challenge=await sha256hex(verifier);
  storage.setItem(key,JSON.stringify({verifier,state,expiresAt:now+15*60*1000}));
  const params=new URLSearchParams({challenge,state});
  return PROD_ORIGIN+"/#/uat-access?"+params.toString();
}
export function readConsent(search,origin){
  if(origin!==PROD_ORIGIN)throw Error("Enterprise verification must use the production sign-in host");
  const p=new URLSearchParams(search); const challenge=p.get("challenge"),state=p.get("state");
  if(!valid(challenge)||!valid(state)||p.getAll("challenge").length!==1||p.getAll("state").length!==1)throw Error("Invalid request");
  return {challenge,state};
}
export function callbackUrl(code,state,origin){
  if(origin!==PROD_ORIGIN||!valid(code)||!valid(state))throw Error("Invalid response");
  return UAT_ORIGIN+"/#/uat-enterprise-return?"+new URLSearchParams({enterprise_code:code,enterprise_state:state});
}
export function consumeHandoff(search,storage,origin,now=Date.now()){
  if(origin!==UAT_ORIGIN)throw Error("UAT sign-in disabled on this origin");
  const p=new URLSearchParams(search),code=p.get("enterprise_code"),state=p.get("enterprise_state");
  if(!code&&!state)return null;
  if(!valid(code)||!valid(state)||p.getAll("enterprise_code").length!==1||p.getAll("enterprise_state").length!==1)throw Error("Invalid response");
  const raw=storage.getItem(key);
  storage.removeItem(key);  // fail closed on replay or wrong browser
  const item=JSON.parse(raw||"null");
  if(!item||item.state!==state||!valid(item.verifier)||!Number.isFinite(item.expiresAt)||item.expiresAt<=now)throw Error("Expired or mismatched sign-in request");
  return {code,verifier:item.verifier,state};
}
