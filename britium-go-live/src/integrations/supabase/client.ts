import { createClient } from "@supabase/supabase-js";

// Isolated Mandalay/Insein UAT branch. Neither web nor native clients may
// use production credentials, a production proxy, or another project.
const UAT_PROJECT_REF = "hgijdyfwmvskchsruknp";
const UAT_PROJECT_URL = `https://${UAT_PROJECT_REF}.supabase.co`;
const directSupabaseUrl = String(import.meta.env.VITE_SUPABASE_URL || "").trim().replace(/\/+$/, "");
const supabaseAnonKey = String(import.meta.env.VITE_SUPABASE_ANON_KEY || "").trim();

function validBrowserKey() {
  // Publishable keys are opaque and are validated against the project by Supabase.
  if (/^sb_publishable_[A-Za-z0-9_-]+$/.test(supabaseAnonKey)) return true;
  try {
    const parts = supabaseAnonKey.split(".");
    if (parts.length !== 3) return false;
    const claims = JSON.parse(atob(parts[1].replace(/-/g, "+").replace(/_/g, "/")));
    return claims.ref === UAT_PROJECT_REF && claims.role === "anon";
  } catch {
    return false;
  }
}

if (directSupabaseUrl !== UAT_PROJECT_URL || !validBrowserKey()) {
  throw new Error("UAT backend configuration is invalid. Configure the dedicated UAT URL and its publishable or anonymous key.");
}

const standaloneMerchant = typeof document !== "undefined" && document.documentElement.hasAttribute("data-britium-merchant-app");
export const supabase = createClient(directSupabaseUrl, supabaseAnonKey, {
  global: { headers: { "x-britium-data-epoch": "2026-11-01" } },
  auth: {
    storageKey: `sb-${UAT_PROJECT_REF}-auth-token${standaloneMerchant ? "-merchant-app" : ""}`,
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});

export default supabase;
export const isSupabaseConfigured = true;

// Public browser OAuth connection; UAT remains bound to its isolated project.
export const googleOAuthConfig = { url: directSupabaseUrl, anon: supabaseAnonKey, ready: isSupabaseConfigured };
