import {useEffect,useState} from "react";
import {useLocation,useNavigate} from "react-router-dom";
import {useAuth} from "@/contexts/AuthContext";
import {supabase} from "@/integrations/supabase/client";
import {readConsent,callbackUrl,PROD_ORIGIN} from "./enterprise-handoff.mjs";

export default function EnterpriseUatConsent(){
 const auth=useAuth(),loc=useLocation(),nav=useNavigate();
 const [busy,setBusy]=useState(false),[error,setError]=useState("");
 let request: {challenge:string;state:string}|null=null;
 try{request=readConsent(loc.search,window.location.origin);}catch{/* fail closed */}
 const from="/uat-access"+loc.search;
 useEffect(()=>{
   if(request&&!auth.loading&&!auth.session)nav("/login",{replace:true,state:{from}});
 },[auth.loading,auth.session,from,nav,Boolean(request)]);
 async function authorize(){
   if(!request||window.location.origin!==PROD_ORIGIN||busy)return;
   setBusy(true);setError("");
   try{
     const {data:aal,error:aalError}=await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
     if(aalError||aal.currentLevel!=="aal2")throw Error("Complete enterprise MFA before authorizing the training session.");
     if(!auth.profile?.authorized||auth.profile.must_change_password)throw Error("This account cannot authorize a training session.");
     const {data:code,error:issueError}=await supabase.rpc("be_uat_enterprise_issue_v1",{challenge_hex:request.challenge,state_nonce:request.state});
     if(issueError||typeof code!=="string")throw Error("This account is not enabled for the training pilot, or the session has expired.");
     window.location.replace(callbackUrl(code,request.state,window.location.origin));
   }catch(e){setError(e instanceof Error?e.message:"Training sign-in unavailable.");setBusy(false);}
 }
 async function reauthenticate(){
   await supabase.auth.signOut({scope:"local"});
   nav("/login",{replace:true,state:{from}});
 }
 return <main className="min-h-screen flex items-center justify-center bg-slate-950 p-6 text-white">
  <section className="w-full max-w-lg rounded-xl border border-slate-700 bg-slate-900 p-8 space-y-5">
   <h1 className="text-2xl font-bold">Authorize staff training sign-in</h1>
   <p>Securely confirm your existing Britium Express identity. The sandbox receives a separate training session only; it cannot operate on production parcels or payments.</p>
   {!request?<p role="alert">Invalid request. Restart from the authorized sandbox.</p>:<>
    <p className="text-sm text-slate-300">Enterprise MFA is required. No password, enterprise access token or production business data is transferred.</p>
    {!auth.loading&&auth.session&&<button disabled={busy} className="rounded bg-cyan-600 px-4 py-3" onClick={()=>void authorize()}>{busy?"Verifying…":"Continue to training"}</button>}
    {error&&<><p role="alert">{error}</p><button disabled={busy} className="rounded border px-4 py-2" onClick={()=>void reauthenticate()}>Sign in again and complete MFA</button></>}
   </>}
   <a className="block text-cyan-300 underline" href="https://uat.britiumexpress.com/">Cancel and return to training</a>
  </section>
 </main>
}
