import {useEffect,useRef,useState} from "react";
import {useLocation,useNavigate} from "react-router-dom";
import {useAuth} from "@/contexts/AuthContext";
import {supabase} from "@/lib/supabase";
import {defaultPortalForRole,normalizeRole} from "@/lib/portalRegistry";
import {consumeHandoff,startHandoff,UAT_ORIGIN} from "@/lib/enterprise-handoff.mjs";
const endpoint="https://hgijdyfwmvskchsruknp.supabase.co/functions/v1/be-uat-enterprise-exchange";
const uatProject="https://hgijdyfwmvskchsruknp.supabase.co";
type Proof={code:string;verifier:string;state:string};
export default function EnterpriseUatReturn(){
 const loc=useLocation(),nav=useNavigate(),auth=useAuth();
 const started=useRef(false),inflight=useRef(false);
 const [challenge,setChallenge]=useState<{ticket:string;verifier:string;expiresAt:number}|null>(null);
 const [otp,setOtp]=useState(""),[error,setError]=useState(""),[busy,setBusy]=useState(true);
 const [seconds,setSeconds]=useState(0);
 useEffect(()=>{
  if(!challenge)return;
  const tick=()=>setSeconds(Math.max(0,Math.ceil((challenge.expiresAt-Date.now())/1000)));
  tick();const interval=window.setInterval(tick,1000);return()=>window.clearInterval(interval);
 },[challenge]);
 async function restart(){
  if(inflight.current)return;
  setChallenge(null);setOtp("");setError("");setBusy(true);
  try{window.location.assign(await startHandoff(sessionStorage,window.location.origin));}
  catch{setError("Unable to restart secure sign-in. Please return to the training centre.");setBusy(false);}
 }
 async function exchange(body:Proof|{ticket:string;verifier:string;otp:string}){
  if(inflight.current)return;inflight.current=true;setBusy(true);setError("");
  let installed=false;
  try{
   if(window.location.origin!==UAT_ORIGIN||String(import.meta.env.VITE_SUPABASE_URL??"").replace(/\/$/,"")!==uatProject)throw Error("Training sign-in works only in the authorized sandbox.");
   if((await supabase.auth.getSession()).data.session)throw Error("Sign out of the current sandbox account before switching.");
   const r=await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json",apikey:String(import.meta.env.VITE_SUPABASE_ANON_KEY||"")},body:JSON.stringify(body),redirect:"error",cache:"no-store"});
   const result=await r.json();
   if(!r.ok){
    if(result.code==="MFA_CODE_REJECTED")throw Error("The code was not accepted. Use the current code from your existing UAT authenticator and try again.");
    if(result.code==="MFA_RETRY_NATIVE_CHALLENGE")throw Error("The verification network changed. Please use a fresh authenticator code and try again.");
    setChallenge(null);
    throw Error(result.code==="MFA_TICKET_EXPIRED"?"Your secure sign-in expired. Use Restart secure sign-in below.":"Training sign-in could not be completed. Use Restart secure sign-in below.");
   }
   if(result.mfa_required===true&&typeof result.ticket==="string"&&typeof result.access_token==="undefined"){const expiresAt=Number(result.expires_at);
    if(!Number.isFinite(expiresAt)||expiresAt<=Date.now())throw Error("Training sign-in expired. Restart secure sign-in.");
    setSeconds(Math.max(0,Math.ceil((expiresAt-Date.now())/1000)));setChallenge({ticket:result.ticket,verifier:body.verifier,expiresAt});return;}
   if(typeof result.access_token!=="string"||typeof result.refresh_token!=="string"||typeof result.local_subject!=="string")throw Error("Invalid sandbox session.");
   setChallenge(null);
   const {data,error:e}=await supabase.auth.setSession({access_token:result.access_token,refresh_token:result.refresh_token});
   installed=true;
   if(e||data.user?.id!==result.local_subject)throw Error("Training identity mismatch.");
   const {data:profile,error:pError}=await (supabase as any).rpc("be_login_access_profile");
   if(pError||!profile?.authorized||profile.auth_user_id!==result.local_subject||profile.must_change_password)throw Error("Sandbox profile access denied.");
   const role=normalizeRole(profile.role);
   if(!["finance","finance-user","superadmin","super-admin"].includes(role))throw Error("Role not enabled for pilot.");
   const assurance=await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
   if(assurance.error||((["superadmin","super-admin"].includes(role)||assurance.data.nextLevel==="aal2")&&assurance.data.currentLevel!=="aal2"))throw Error("Sandbox MFA incomplete.");
   await auth.refreshProfile();
   nav(defaultPortalForRole(role)||"/dashboard",{replace:true});
  }catch(e){if(installed)await supabase.auth.signOut({scope:"local"});setError(e instanceof Error?e.message:"Training sign-in unavailable.");}
  finally{inflight.current=false;setBusy(false);setOtp("");}
 }
 useEffect(()=>{
  if(started.current)return;started.current=true;
  try{const proof=consumeHandoff(loc.search,sessionStorage,window.location.origin);if(!proof)throw Error("Missing training request.");nav("/uat-enterprise-return",{replace:true});void exchange(proof);}
  catch(e){setError(e instanceof Error?e.message:"Invalid request.");setBusy(false);}
 },[]);
 return <main className="min-h-screen flex items-center justify-center bg-slate-950 p-6 text-white">
 <section className="w-full max-w-lg rounded-xl border border-slate-700 bg-slate-900 p-8 space-y-5">
  <h1 className="text-2xl font-bold">Complete training sign-in</h1>
  {busy&&<p>Verifying your enterprise identity…</p>}
  {challenge&&!busy&&seconds>0&&<form className="space-y-4" onSubmit={e=>{e.preventDefault();if(otp.length===6&&seconds>0)void exchange({ticket:challenge.ticket,verifier:challenge.verifier,otp});}}>
   <p>Enter the current six-digit code from your existing UAT authenticator, not your enterprise authenticator. No sandbox password is required.</p>
   <p className="text-sm text-slate-300">Time remaining: {Math.floor(seconds/60)}:{String(seconds%60).padStart(2,"0")}</p>
   <label className="block">UAT authenticator code<input autoFocus autoComplete="one-time-code" inputMode="numeric" maxLength={6} value={otp} onChange={e=>setOtp(e.target.value.replace(/\D/g,""))} className="block rounded bg-white text-black p-2 w-full"/></label>
   <button type="submit" disabled={otp.length!==6||seconds<=0} className="rounded bg-cyan-600 p-3 disabled:opacity-60">Verify training MFA</button>
  </form>}
  {challenge&&!busy&&seconds<=0&&<p role="alert" className="text-amber-300">Your secure verification expired. Restart secure sign-in to continue.</p>}
  {error&&<p role="alert" className="text-amber-300">{error}</p>}
  <button type="button" disabled={busy} onClick={()=>void restart()} className="block text-cyan-300 underline disabled:opacity-60">Restart secure sign-in</button>
  <a className="block text-slate-300 underline" href="/#/">Return to training centre</a>
 </section></main>;
}
