import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const UAT_PROJECT_REF = "hgijdyfwmvskchsruknp";
const UAT_PROJECT_URL = `https://${UAT_PROJECT_REF}.supabase.co`;

function getUatConfig() {
  const url = String(import.meta.env.VITE_SUPABASE_URL || "").trim().replace(/\/+$/, "");
  const anon = String(import.meta.env.VITE_SUPABASE_ANON_KEY || "").trim();
  if (url !== UAT_PROJECT_URL) return null;

  // Publishable keys are opaque; the UAT backend still validates the key.
  // Legacy JWTs can additionally be checked for project and anonymous role.
  if (/^sb_publishable_[A-Za-z0-9_-]+$/.test(anon)) return { url, anon };
  try {
    const parts = anon.split(".");
    if (parts.length !== 3) return null;
    const claims = JSON.parse(atob(parts[1].replace(/-/g, "+").replace(/_/g, "/")));
    if (claims.ref === UAT_PROJECT_REF && claims.role === "anon") return { url, anon };
  } catch {
    // Fail closed on missing, malformed or privileged credentials.
  }
  return null;
}

let riderClient: SupabaseClient | null = null;

/**
 * Isolated Field / Mobile Sandbox Supabase client.
 *
 * The Enterprise portal and Mobile Sandbox must not share GoTrue storage.
 * Otherwise signing a Rider/Driver/Helper into the sandbox replaces the
 * Enterprise admin session and AuthLayout immediately redirects to login.
 */
export function getRiderSupabase(): SupabaseClient {
  if (riderClient) return riderClient;

  const config = getUatConfig();
  if (!config) throw new Error("UAT Rider backend configuration is invalid. Use only the approved isolated project and its publishable or anonymous key.");
  const { url, anon } = config;

  riderClient = createClient(url, anon, {
    global: { headers: { "x-britium-data-epoch": "2026-11-01" } },
    auth: {
      storageKey: "britium.field.sandbox.auth.v1",
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
    },
    realtime: {
      params: { eventsPerSecond: 10 },
    },
  });
  return riderClient;
}

export function riderSupabaseConfigured(): boolean {
  return getUatConfig() !== null;
}

export default getRiderSupabase;
