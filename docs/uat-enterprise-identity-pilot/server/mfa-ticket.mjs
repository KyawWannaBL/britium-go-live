// Seals the local AAL1 session in server-authenticated ciphertext until native MFA succeeds.
// No privileged token is exposed to the browser before verified MFA.
const utf8 = new TextEncoder();
const decoder = new TextDecoder();
export const TICKET_TTL_MS = 300000;
const hex = /^[0-9a-f]{64}$/;
const enc = v => btoa(String.fromCharCode(...v)).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
const dec = v => Uint8Array.from(atob(v.replace(/-/g,"+").replace(/_/g,"/")), c=>c.charCodeAt(0));
async function key(secret) {
  if(typeof secret !== "string" || secret.length < 32) throw Error("not configured");
  const raw = await crypto.subtle.importKey("raw", utf8.encode(secret), "HKDF",false,["deriveKey"]);
  return crypto.subtle.deriveKey({name:"HKDF",hash:"SHA-256",salt:utf8.encode("britium-uat-pilot-v1"),info:utf8.encode("native-mfa-ticket")},raw,{name:"AES-GCM",length:256},false,["encrypt","decrypt"]);
}
async function bind(verifier) {
  if(!hex.test(verifier??"")) throw Error("invalid proof");
  return new Uint8Array(await crypto.subtle.digest("SHA-256",utf8.encode(verifier)));
}
export async function sealTicket(data,verifier,secret,now=Date.now()) {
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const cipher=await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:await bind(verifier)},await key(secret),utf8.encode(JSON.stringify({...data,expiresAt:now+TICKET_TTL_MS})));
  return enc(iv)+"."+enc(new Uint8Array(cipher));
}
export async function openTicket(ticket,verifier,secret,now=Date.now()) {
  if(typeof ticket!=="string"||ticket.length>16000||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(ticket))throw Error("invalid challenge");
  const [iv,cipher]=ticket.split(".");
  if(dec(iv).length!==12)throw Error("invalid challenge");
  const json=JSON.parse(decoder.decode(await crypto.subtle.decrypt({name:"AES-GCM",iv:dec(iv),additionalData:await bind(verifier)},await key(secret),dec(cipher))));
  if(!Number.isSafeInteger(json.expiresAt)||json.expiresAt<=now||json.expiresAt>now+TICKET_TTL_MS)throw Object.assign(Error("expired challenge"),{code:"MFA_TICKET_EXPIRED"});
  return json;
}
