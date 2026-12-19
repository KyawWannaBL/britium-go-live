// UAT branch only. Enable email after SMTP and the exact recovery URL have been verified.
const origin = "https://britium-go-live-git-uat-mandala-bd230c-britium-ventures-website.vercel.app";
const project = "https://hgijdyfwmvskchsruknp.supabase.co";
export default {
  async fetch(req) {
    const reply = (status, error) => Response.json(error ? {ok:false,error} : {ok:true}, {status,headers:{"Cache-Control":"no-store"}});
    if (req.method !== "POST") return reply(405,"method_not_allowed");
    if (req.headers.get("origin") !== origin) return reply(403,"invalid_origin");
    const body = await req.json().catch(() => null);
    const email = String(body?.email || "").trim().toLowerCase();
    if (!/^[a-z0-9_]+_uat@britiumventures\.com$/.test(email)) return reply(400,"invalid_email");
    const key = String(process.env.VITE_SUPABASE_ANON_KEY || "").trim();
    if (process.env.UAT_EMAIL_RECOVERY_READY !== "true" ||
        process.env.VITE_SUPABASE_URL?.replace(/\/+$/, "") !== project ||
        !key) return reply(503,"uat_admin_recovery");
    try {
      const url = new URL(project + "/auth/v1/recover");
      url.searchParams.set("redirect_to",origin + "/auth-recovery.html");
      const response = await fetch(url,{method:"POST",headers:{apikey:key,"Content-Type":"application/json"},body:JSON.stringify({email}),redirect:"error"});
      if (response.status === 429) return reply(429,"rate_limited");
      return response.ok ? reply(200) : reply(503,"uat_admin_recovery");
    } catch { return reply(503,"uat_admin_recovery"); }
  }
};
