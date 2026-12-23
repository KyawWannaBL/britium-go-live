// Used inside the existing UAT Login component, before its normal profile and MFA gates.
import {supabase} from "@/integrations/supabase/client";
import {consumeHandoff,UAT_ORIGIN} from "./enterprise-handoff.mjs";
const UAT_ENDPOINT="https://hgijdyfwmvskchsruknp.supabase.co/functions/v1/be-uat-enterprise-exchange";
export async function finishEnterpriseUatSignIn(search:string){
 if(window.location.origin!==UAT_ORIGIN)throw Error("Training sign-in only works on the authorized sandbox.");
 const proof=consumeHandoff(search,sessionStorage,window.location.origin);
 if(!proof)throw Error("Missing training sign-in request.");
 const {data:existing}=await supabase.auth.getSession();
 if(existing.session)throw Error("Sign out of the current sandbox session before switching accounts.");
 const response=await fetch(UAT_ENDPOINT,{method:"POST",headers:{"Content-Type":"application/json",apikey:String(import.meta.env.VITE_SUPABASE_ANON_KEY||"")},body:JSON.stringify(proof),redirect:"error",cache:"no-store"});
 if(!response.ok)throw Error("Enterprise identity is not enabled for this training pilot.");
 const result=await response.json();
 if(typeof result.access_token!=="string"||typeof result.refresh_token!=="string"||typeof result.local_subject!=="string")throw Error("Invalid sandbox session.");
 const {data,error}=await supabase.auth.setSession({access_token:result.access_token,refresh_token:result.refresh_token});
 if(error||!data.user||data.user.id!==result.local_subject){
   await supabase.auth.signOut({scope:"local"});throw Error("Training identity mismatch.");
 }
 return data.user;
}
