// Dedicated UAT Edge Function; requires explicit configuration and pilot mapping.
// Authentication consists exclusively of the production-issued one-use proof,
// its SHA-256 verifier and nonce. No production token is accepted or returned.
import { createClient } from "npm:@supabase/supabase-js@2.112.3";
import { exchangePilot, UAT_ORIGIN } from "./exchange-core.mjs";
const PROD = "https://dltavabvjwocknkyvwgz.supabase.co";
const UAT = "https://hgijdyfwmvskchsruknp.supabase.co";
const headers = {
  "Access-Control-Allow-Origin": UAT_ORIGIN,
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "content-type, apikey",
  "Vary":"Origin", "Cache-Control":"no-store", "Content-Type":"application/json",
};
const respond = (body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers});
Deno.serve(async (req)=>{
  if (req.headers.get("Origin") !== UAT_ORIGIN) return respond({error:"Request denied"},403);
  if (req.method === "OPTIONS") return new Response(null,{status:204,headers});
  if (req.method !== "POST") return respond({error:"Request denied"},405);
  try {
    // Fail closed if installed anywhere other than the dedicated test project.
    if (Deno.env.get("SUPABASE_URL") !== UAT) throw Error("invalid environment");
    const prodKey = Deno.env.get("BRITIUM_PROD_PUBLISHABLE_KEY");
    const uatService = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const uatAnon = Deno.env.get("SUPABASE_ANON_KEY");
    if(!prodKey || !uatService || !uatAnon) throw Error("not configured");
    const raw=await req.text();
    if(raw.length>1024) throw Error("invalid proof");
    const local=createClient(UAT,uatService,{auth:{persistSession:false,autoRefreshToken:false}});
    const localAuth=createClient(UAT,uatAnon,{auth:{persistSession:false,autoRefreshToken:false}});
    const result=await exchangePilot(JSON.parse(raw),{
      redeem:async(input:Record<string,string>)=>{
        // No production user access token: only a public API key and the one-time proof.
        const response=await fetch(PROD+"/rest/v1/rpc/be_uat_enterprise_exchange_v1",{
          method:"POST",headers:{"apikey":prodKey,"Content-Type":"application/json"},
          body:JSON.stringify(input),redirect:"error",signal:AbortSignal.timeout(10000)
        });
        if(!response.ok) throw Error("invalid proof");
        return response.json();
      },
      resolve:async(subject:string,purpose:string)=>{
        const {data,error}=await local.rpc("be_uat_enterprise_resolve_v1",{p_subject:subject,p_purpose:purpose});
        if(error) throw Error("not enrolled"); return data;
      },
      getLocal:async(id:string)=>{
        const {data,error}=await local.auth.admin.getUserById(id);
        if(error) throw Error("not enrolled"); return data.user;
      },
      link:async(email:string)=>{
        // Native UAT single-use token only; does not send an email or set a password.
        const {data,error}=await local.auth.admin.generateLink({type:"magiclink",email});
        if(error) throw Error("not enrolled"); return data;
      },
      verifyLocal:async(token_hash:string)=>{
        const {data,error}=await localAuth.auth.verifyOtp({token_hash,type:"email"});
        if(error) throw Error("not enrolled"); return data;
      }
    });
    return respond(result);
  } catch {
    // Do not log request bodies, proofs, account identifiers or token values.
    return respond({error:"Training sign-in unavailable. Restart the enterprise verification or contact your administrator."},403);
  }
});
