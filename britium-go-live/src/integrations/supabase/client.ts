import { createClient } from "@supabase/supabase-js";
import { Capacitor } from "@capacitor/core";

// These are public browser connection values, not the Supabase service-role
// secret. Vercel Production normally overrides them through VITE_* variables;
// the defaults keep Git-triggered builds operational if that environment scope
// is accidentally omitted. Production traffic still uses the same-origin
// /supabase rewrite from vercel.json.
const DEFAULT_SUPABASE_URL = "https://dltavabvjwocknkyvwgz.supabase.co";
const DEFAULT_SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImRsdGF2YWJ2andvY2tua3l2d2d6Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzExMTMxOTQsImV4cCI6MjA4NjY4OTE5NH0.7-9BK6L9dpCYIB-pp1WOeQxCI1DVxnSykoTRXNUHYIo";

// Production continues using the existing same-origin proxy. UAT must instead
// use its OWN Vercel VITE_SUPABASE_URL and matching publishable/anon key.
// The former UAT build used a production /supabase rewrite regardless of its
// configured project, causing the visible "Invalid API key" error.
const isNativeApp = Capacitor.isNativePlatform();
const browserHost = typeof window !== "undefined" ? window.location.hostname.toLowerCase() : "";
const isUatBuild = !isNativeApp && (
  import.meta.env.VITE_UAT_MODE === "true" ||
  /^britium-uat(?:[-.]|$)/.test(browserHost)
);
const configuredUrl = String(import.meta.env.VITE_SUPABASE_URL || "").trim().replace(/\/+$/, "");
const configuredAnonKey = String(import.meta.env.VITE_SUPABASE_ANON_KEY || "").trim();
const isValidUatUrl = /^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(configuredUrl);
const isProductionProject = configuredUrl === DEFAULT_SUPABASE_URL;
const isUatConfigured = isValidUatUrl && !isProductionProject && Boolean(configuredAnonKey);
const directSupabaseUrl = isUatBuild
  ? (isUatConfigured ? configuredUrl : "")
  : (configuredUrl || DEFAULT_SUPABASE_URL);

// Native WebViews cannot use a relative proxy. Leave the existing native
// production gateway unchanged.
const nativeProxyUrl = String(
  import.meta.env.VITE_NATIVE_SUPABASE_PROXY_URL || "https://www.britiumexpress.com/supabase"
).trim().replace(/\/+$/, "");
const shouldUseWebProxy = import.meta.env.PROD && typeof window !== "undefined" && !isNativeApp && !isUatBuild;
const supabaseUrl = isNativeApp
  ? nativeProxyUrl
  : shouldUseWebProxy
    ? `${window.location.origin}/supabase`
    : directSupabaseUrl;
const supabaseAnonKey = isUatBuild
  ? (isUatConfigured ? configuredAnonKey : "")
  : (configuredAnonKey || DEFAULT_SUPABASE_ANON_KEY);

if (isUatBuild && !isUatConfigured) {
  console.error(
    "[Britium UAT] Isolated VITE_SUPABASE_URL and matching VITE_SUPABASE_ANON_KEY are required. Production Supabase fallback is disabled."
  );
}

if (isNativeApp) {
  console.info("[Britium Supabase] Native app using Britium HTTPS API gateway.");
}

const standaloneMerchant = typeof document !== "undefined" && document.documentElement.hasAttribute("data-britium-merchant-app");
const sessionSuffix = standaloneMerchant ? "-merchant-app" : "";
const authStorageKey = (() => {
  try {
    const projectRef = new URL(directSupabaseUrl).hostname.split(".")[0];
    if (projectRef) return `sb-${projectRef}-auth-token${sessionSuffix}`;
  } catch {
    // The missing configuration warning below handles invalid URLs.
  }

  return `sb-britium-auth-token${sessionSuffix}`;
})();

if (!supabaseUrl || !supabaseAnonKey) {
  console.error(
    "[Britium Supabase] Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY. Add them in Vercel Environment Variables."
  );
}

export const supabase = createClient(
  supabaseUrl || "https://placeholder.supabase.co",
  supabaseAnonKey || "missing-anon-key",
  {
    global: { headers: { "x-britium-data-epoch": "2026-11-01" } },
    auth: {
      storageKey: authStorageKey,
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  }
);

// For an authenticated screen that already has its current session, use
// that token directly without waiting on a second Supabase Auth session read.
export async function requestSessionRpc<T>(
  token: string,
  name: 'be_manage_merchant_logins' | 'be_manage_merchant_cod_policy',
  payload: object,
  signal?: AbortSignal
): Promise<T> {
  if (!token) throw new Error("Sign in again to manage merchant accounts.");
  if (!supabaseUrl || !supabaseAnonKey) throw new Error("The merchant account service is unavailable.");

  const controller = new AbortController();
  const cancel = () => controller.abort(signal?.reason);
  if (signal?.aborted) cancel();
  else signal?.addEventListener("abort", cancel, { once: true });
  const timeout = globalThis.setTimeout(() => controller.abort(new Error(
    "Merchant Accounts did not respond in time. Refresh the list before retrying a change."
  )), 12000);
  try {
    const response = await fetch(`${supabaseUrl}/rest/v1/rpc/${name}`, {
      method: "POST",
      headers: {
        apikey: supabaseAnonKey,
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        "x-britium-data-epoch": "2026-11-01",
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    const result = await response.json().catch(() => null);
    if (controller.signal.aborted) throw controller.signal.reason;
    if (!response.ok) {
      throw new Error(result?.message || `Merchant account service returned HTTP ${response.status}.`);
    }
    if (result == null) throw new Error("The merchant account service returned an empty response.");
    return result as T;
  } finally {
    globalThis.clearTimeout(timeout);
    signal?.removeEventListener("abort", cancel);
  }
}

export async function merchantGoogleAvailable(signal?: AbortSignal): Promise<boolean> {
  if (!supabaseUrl || !supabaseAnonKey) return false;
  const result = await fetch(`${supabaseUrl}/auth/v1/settings`, {
    headers: { apikey: supabaseAnonKey },
    signal,
  });
  if (!result.ok) return false;
  const settings = await result.json();
  return settings?.external?.google === true;
}

export async function createMerchantTemporaryLogin(
  token: string, merchantCode: string, email: string, password: string
): Promise<void> {
  if (!token || !supabaseUrl || !supabaseAnonKey) throw new Error("Sign in again to manage merchant accounts.");
  const result = await fetch(`${supabaseUrl}/functions/v1/be-merchant-password-activation`, {
    method: "POST",
    headers: { apikey: supabaseAnonKey, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ merchant_code: merchantCode, email, password }),
    signal: AbortSignal.timeout(20000),
  });
  const response = await result.json().catch(() => null);
  if (!result.ok) throw new Error(response?.message || "Activation could not be confirmed. Refresh the account list before retrying.");
}


const EnterpriseGoogleStorage = "britium-enterprise-google-pkce";
const EnterpriseGooglePending = EnterpriseGoogleStorage + "-pending";

function EnterpriseGoogleClient() {
  if (!supabaseUrl || !supabaseAnonKey) throw new Error("Authentication configuration is missing.");
  return createClient(supabaseUrl, supabaseAnonKey, {
    auth: { flowType: "pkce", storage: sessionStorage, storageKey: EnterpriseGoogleStorage,
      detectSessionInUrl: false, autoRefreshToken: false, persistSession: true },
  });
}

export async function startEnterpriseGoogleSignIn() {
  const callback = new URL("/enterprise-portal?oauth=google", window.location.origin);
  const { data, error } = await EnterpriseGoogleClient().auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: callback.href, skipBrowserRedirect: true, queryParams: { prompt: "select_account" } },
  });
  if (error) throw error;
  if (!data.url) throw new Error("Google sign-in could not be started.");
  sessionStorage.setItem(EnterpriseGooglePending, "1");
  window.location.assign(data.url);
}

export function hasEnterpriseGoogleReturn() {
  const query = new URLSearchParams(window.location.search);
  return sessionStorage.getItem(EnterpriseGooglePending) === "1" &&
    (query.has("code") || query.has("error") || query.has("error_code"));
}

export async function finishEnterpriseGoogleSignIn() {
  const callback = new URL(window.location.href);
  const code = callback.searchParams.get("code");
  const canceled = callback.searchParams.has("error") || callback.searchParams.has("error_code");
  for (const name of ["code", "error", "error_code", "error_description", "oauth"]) callback.searchParams.delete(name);
  window.history.replaceState(window.history.state, "", callback);
  sessionStorage.removeItem(EnterpriseGooglePending);
  try {
    if (canceled || !code) throw new Error("Google sign-in did not complete. Try again.");
    const { data, error } = await EnterpriseGoogleClient().auth.exchangeCodeForSession(code);
    if (error) throw error;
    if (!data.session) throw new Error("Google sign-in returned no session.");
    return data.session;
  } finally {
    sessionStorage.removeItem(EnterpriseGoogleStorage);
    sessionStorage.removeItem(EnterpriseGoogleStorage + "-code-verifier");
  }
}

export default supabase;

// Resolves Vite build error for connection status checks

// Resolves Vite build error for connection status checks
export const isSupabaseConfigured = isUatBuild ? isUatConfigured : Boolean(directSupabaseUrl && supabaseAnonKey);
