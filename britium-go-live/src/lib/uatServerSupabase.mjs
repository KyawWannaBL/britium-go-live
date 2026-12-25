// Preview-only backend isolation. Never inherit a production or service-role configuration.
export const UAT_REF = "hgijdyfwmvskchsruknp";
export function uatServerSupabase(env = process.env) {
  const url = String(env.VITE_SUPABASE_URL || "").trim().replace(/\/+$/, "");
  const key = String(env.VITE_SUPABASE_ANON_KEY || "").trim();
  let valid = /^sb_publishable_[A-Za-z0-9_-]+$/.test(key);
  if (!valid) {
    try {
      const parts = key.split(".");
      const claims = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
      valid = parts.length === 3 && claims.ref === UAT_REF && claims.role === "anon";
    } catch {}
  }
  return url === `https://${UAT_REF}.supabase.co` && valid
    ? { url, key } : { url: "", key: "" };
}
