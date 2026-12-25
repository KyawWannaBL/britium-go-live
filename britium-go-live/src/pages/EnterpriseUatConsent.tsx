import {useEffect,useRef,useState} from "react";
import {useLocation,useNavigate} from "react-router-dom";
import {useAuth} from "@/contexts/AuthContext";
import {supabase} from "@/lib/supabase";
import {readConsent,callbackUrl,PROD_ORIGIN} from "@/lib/enterprise-handoff.mjs";

export default function EnterpriseUatConsent(){
 const auth=useAuth(),loc=useLocation(),nav=useNavigate();
 const [busy,setBusy]=useState(false),[error,setError]=useState("");
 const [factor,setFactor]=useState<{id:string;challenge:string;qr?:string;secret?:string}|null>(null);
 const [otp,setOtp]=useState("");
 const inflight=useRef(false);
 let request:{challenge:string;state:string}|null=null;
 try{request=readConsent(loc.search,window.location.origin);}catch{/* fail closed */}
 const from="/uat-access"+loc.search;
 useEffect(()=>{setFactor(null);setOtp("");},[auth.session?.user.id]);
 async function authorize(){
   if(!request||window.location.origin!==PROD_ORIGIN||inflight.current)return;
   inflight.current=true;setBusy(true);setError("");
   try{
     if(!auth.profile?.authorized||auth.profile.must_change_password)throw Error("This account cannot authorize a training session.");
     const {data:aal,error:aalError}=await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
     if(aalError)throw Error("Enterprise MFA unavailable.");
     if(aal.currentLevel!=="aal2"){
       if(factor){const {error:e}=await supabase.auth.mfa.verify({factorId:factor.id,challengeId:factor.challenge,code:otp.trim()});if(e)throw Error("Authenticator verification failed. Restart the challenge.");setFactor(null);setOtp("");}
       else{
         const {data:fl,error:e}=await supabase.auth.mfa.listFactors();if(e)throw Error("MFA unavailable.");
         const existing=fl.totp.find(f=>f.status==="verified");
         let id=existing?.id, qr:string|undefined,secret:string|undefined;
         if(!id){
           const enrolled=await supabase.auth.mfa.enroll({factorType:"totp",friendlyName:"Britium Enterprise MFA"});
           if(enrolled.error||!enrolled.data)throw Error("MFA enrollment unavailable.");
           id=enrolled.data.id;qr=enrolled.data.totp.qr_code;secret=enrolled.data.totp.secret;
         }
         const c=await supabase.auth.mfa.challenge({factorId:id});if(c.error||!c.data)throw Error("Authenticator challenge unavailable.");
         setFactor({id,challenge:c.data.id,qr,secret});return;
       }
     }
     const verified=await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
     if(verified.error||verified.data.currentLevel!=="aal2")throw Error("MFA verification incomplete.");
     const {data:code,error:issueError}=await (supabase as any).rpc("be_uat_enterprise_issue_v1",{challenge_hex:request.challenge,state_nonce:request.state});
     if(issueError||typeof code!=="string")throw Error("Training sign-in is not enabled for this account.");
     window.location.replace(callbackUrl(code,request.state,window.location.origin));
   }catch(e){setError(e instanceof Error?e.message:"Training sign-in unavailable.");}
   finally{inflight.current=false;setBusy(false);}
 }
 return <main className="min-h-screen flex items-center justify-center bg-slate-950 p-6 text-white">
  <section className="w-full max-w-lg rounded-xl border border-slate-700 bg-slate-900 p-8 space-y-5">
   <h1 className="text-2xl font-bold">Authorize staff training sign-in</h1>
   <p>Confirm your existing Britium Express identity. UAT receives its own isolated session only. No production account token or business data is transferred.</p>
   {!request?<p role="alert">Invalid request. Restart from the authorized sandbox.</p>:<>
    {auth.loading?<p>Checking your session…</p>:!auth.session?<button onClick={()=>nav("/login",{state:{from}})} className="rounded bg-cyan-600 px-4 py-3">Sign in to enterprise first</button>:<>
      <p className="text-sm text-slate-300">Enterprise MFA is required. You will be guided to enroll or verify your authenticator.</p>
      <p className="text-sm">Current account: {auth.session.user.email}</p>
      {factor&&<div className="space-y-3">
        {factor.qr&&<img alt="Scan into your authenticator app" src={factor.qr.startsWith("data:image/")?factor.qr:"data:image/svg+xml,"+encodeURIComponent(factor.qr)} className="w-48 bg-white p-2"/>}
        {factor.secret&&<p className="select-all break-all text-sm">Manual setup key: {factor.secret}</p>}
        <label className="block">Authenticator code<input autoComplete="one-time-code" inputMode="numeric" maxLength={6} value={otp} onChange={e=>setOtp(e.target.value.replace(/\D/g,""))} className="block rounded bg-white text-black p-2 w-full"/></label>
      </div>}
      <button disabled={busy||(!!factor&&otp.length!==6)} className="rounded bg-cyan-600 px-4 py-3 disabled:opacity-60" onClick={()=>void authorize()}>{busy?"Verifying…":factor?"Verify and continue":"Verify enterprise identity"}</button>
      {factor&&<button disabled={busy} className="underline block text-sm" onClick={()=>{setFactor(null);setOtp("");}}>Restart challenge</button>}
    </>}
    {error&&<p role="alert" className="text-amber-300">{error}</p>}
   </>}
   <a className="block text-cyan-300 underline" href="https://uat.britiumexpress.com/">Cancel and return to training</a>
  </section>
 </main>
}
