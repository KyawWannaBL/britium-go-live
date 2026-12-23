import {useEffect,useRef,useState} from "react";
import {useLocation,useNavigate} from "react-router-dom";
import {useAuth} from "@/contexts/AuthContext";
import {supabase} from "@/lib/supabase";
import {defaultPortalForRole,normalizeRole} from "@/lib/portalRegistry";
import {consumeHandoff,UAT_ORIGIN} from "@/lib/enterprise-handoff.mjs";
const endpoint="https://hgijdyfwmvskchsruknp.supabase.co/functions/v1/be-uat-enterprise-exchange";
const uatProject="https://hgijdyfwmvskchsruknp.supabase.co";
type Proof={code:string;verifier:string;state:string};
export default function EnterpriseUatReturn(){
 const loc=useLocation(),nav=useNavigate(),auth=useAuth();
 const started=useRef(false),inflight=useRef(false);
 const [challenge,setChallenge]=useState<{ticket:string;verifier:string}|null>(null);
 const [otp,setOtp]=useState(""),[error,setError]=useState(""),[busy,setBusy]=useState(true);
 async function exchange(body:Proof|{ticket:string;verifier:string;otp:string}){
  if(inflight.current)return;inflight.current=true;setBusy(true);setError("");
  let installed=false;
  try{
   if(window.location.origin!==UAT_ORIGIN||String(import.meta.env.VITE_SUPABASE_URL??"").replace(/\/$/,"")!==uatProject)throw Error("Training sign-in works only in the authorized sandbox.");
   if((await supabase.auth.getSession()).data.session)throw Error("Sign out of the current sandbox account before switching.");
   const r=await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json",apikey:String(import.meta.env.VITE_SUPABASE_ANON_KEY||"")},body:JSON.stringify(body),redirect:"error",cache:"no-store"});
   if(!r.ok)throw Error("Training verification was not accepted. Restart or contact your administrator.");
   const result=await r.json();
   if(result.mfa_required===true&&typeof result.ticket==="string"&&typeof result.access_token==="undefined"){setChallenge({ticket:result.ticket,verifier:body.verifier});return;}
   if(typeof result.access_token!=="string"||typeof result.refresh_token!=="string"||typeof result.local_subject!=="string")throw Error("Invalid sandbox session.");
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
  {challenge&&!busy&&<>
   <p>For this privileged training account, enter your existing UAT authenticator code. No sandbox password is required.</p>
   <label className="block">Authenticator code<input autoComplete="one-time-code" inputMode="numeric" maxLength={6} value={otp} onChange={e=>setOtp(e.target.value.replace(/\D/g,""))} className="block rounded bg-white text-black p-2 w-full"/></label>
   <button disabled={otp.length!==6} className="rounded bg-cyan-600 p-3 disabled:opacity-60" onClick={()=>void exchange({...challenge,otp})}>Verify training MFA</button>
  </>}
  {error&&<p role="alert" className="text-amber-300">{error}</p>}
  <a className="block text-cyan-300 underline" href="/#/">Restart from training centre</a>
 </section></main>;
}
