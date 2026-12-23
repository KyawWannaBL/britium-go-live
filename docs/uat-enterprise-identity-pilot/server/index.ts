// UAT ONLY: independently confirmed production proof + native local MFA where required.
import { createClient } from "npm:@supabase/supabase-js@2.112.3";
import { UAT_ORIGIN } from "./exchange-core.mjs";
import { startSecureExchange,finishSecureExchange } from "./secure-exchange.mjs";
const PROD="https://dltavabvjwocknkyvwgz.supabase.co";
const UAT="https://hgijdyfwmvskchsruknp.supabase.co";
const headers={"Access-Control-Allow-Origin":UAT_ORIGIN,"Access-Control-Allow-Methods":"POST, OPTIONS","Access-Control-Allow-Headers":"content-type, apikey","Vary":"Origin","Cache-Control":"no-store","Content-Type":"application/json"};
const respond=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers});
const config={auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}};
Deno.serve(async(req)=>{
 if(req.headers.get("Origin")!==UAT_ORIGIN)return respond({error:"Request denied"},403);
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
 if(req.method!=="POST")return respond({error:"Request denied"},405);
 try{
  if(Deno.env.get("SUPABASE_URL")!==UAT)throw Error("invalid environment");
  const prodKey=(Deno.env.get("BRITIUM_PROD_PUBLISHABLE_KEY") || "sb_publishable_CcgPNUZrnmSSZRx8EjgiEA_2Rud447o");
  const service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),anon=Deno.env.get("SUPABASE_ANON_KEY");
  if(!prodKey||!service||!anon)throw Error("not configured");
  const raw=await req.text();
  if(raw.length>20000)throw Error("invalid proof");
  const body=JSON.parse(raw);
  const admin=createClient(UAT,service,config);
  const localAuth=createClient(UAT,anon,config);
  const deps={
   redeem:async(input:Record<string,string>)=>{
    const r=await fetch(PROD+"/rest/v1/rpc/be_uat_enterprise_exchange_v1",{method:"POST",headers:{apikey:prodKey,"Content-Type":"application/json"},body:JSON.stringify(input),redirect:"error",signal:AbortSignal.timeout(10000)});
    if(!r.ok)throw Error("invalid proof");return r.json();
   },
   resolve:async(subject:string,purpose:string)=>{
    const {data,error}=await admin.rpc("be_uat_enterprise_resolve_v1",{p_subject:subject,p_purpose:purpose});
    if(error)throw Error("not enrolled");return data;
   },
   getLocal:async(id:string)=>{const {data,error}=await admin.auth.admin.getUserById(id);if(error)throw Error("not enrolled");return data.user;},
   link:async(email:string)=>{const {data,error}=await admin.auth.admin.generateLink({type:"magiclink",email});if(error)throw Error("not enrolled");return data;},
   verifyLocal:async(token_hash:string)=>{const {data,error}=await localAuth.auth.verifyOtp({token_hash,type:"email"});if(error)throw Error("not enrolled");return data;},
   openLocal:async(native:{access_token:string;refresh_token:string;local_subject:string})=>{
    const auth=createClient(UAT,anon,config).auth;
    const opened=await auth.setSession({access_token:native.access_token,refresh_token:native.refresh_token});
    if(opened.error||opened.data.user?.id!==native.local_subject)throw Error("invalid local session");
    const checked=await auth.getUser();if(checked.error||checked.data.user?.id!==native.local_subject)throw Error("invalid local session");
    return {
     assurance:async()=>{const {data,error}=await auth.mfa.getAuthenticatorAssuranceLevel();if(error)throw Error("MFA unavailable");return data;},
     verifiedTotpFactor:async()=>{const {data,error}=await auth.mfa.listFactors();if(error)throw Error("MFA unavailable");return data.totp.find(x=>x.status==="verified")?.id;},
     challengeAndVerify:async(factorId:string,code:string)=>{
      const {error}=await auth.mfa.challengeAndVerify({factorId,code});
      if(error){
       const code=error.code==="mfa_verification_failed"?"MFA_CODE_REJECTED":error.code==="mfa_ip_address_mismatch"||error.code==="mfa_challenge_expired"?"MFA_RETRY_NATIVE_CHALLENGE":"MFA_UNAVAILABLE";
       throw Object.assign(Error("MFA failed"),{code});
      }
     },
     session:async()=>{const {data,error}=await auth.getSession();if(error)throw Error("invalid local session");return data.session;}
    };
   }
  };
  const result=body?.ticket?await finishSecureExchange(body,deps,service):await startSecureExchange(body,deps,service);
  return respond(result);
 }catch(e){
  const code=(e as {code?:string})?.code;
  const allowed=["MFA_TICKET_EXPIRED","MFA_CODE_REJECTED","MFA_RETRY_NATIVE_CHALLENGE","MFA_UNAVAILABLE"];
  return respond({error:"Training sign-in unavailable. Restart sign-in or contact your administrator.",code:allowed.includes(code??"")?code:"SIGNIN_RESTART_REQUIRED"},403);
 }
});
