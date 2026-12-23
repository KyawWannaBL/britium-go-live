import { createClient, type Session, type SupabaseClient } from "@supabase/supabase-js";
import { googleOAuthConfig } from "@/integrations/supabase/client";

export type GoogleWorkspace = "office" | "field" | "merchant";
const pendingKey = "britium.google.oauth.pending.v1";
const storageKey = "britium.google.oauth.pkce.v1";
const maxAgeMs = 15 * 60 * 1000;

function config() {
  const { url, anon, ready } = googleOAuthConfig;
  if (!ready || !/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url) || !anon) {
    throw new Error("Google sign-in is unavailable because this workspace is not configured.");
  }
  return { url, anon };
}

function makeClient() {
  const { url, anon } = config();
  return createClient(url, anon, {
    auth: {
      flowType: "pkce",
      storage: window.sessionStorage,
      storageKey,
      persistSession: true,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}

function clearTemporary() {
  window.sessionStorage.removeItem(pendingKey);
  window.sessionStorage.removeItem(storageKey);
  window.sessionStorage.removeItem(storageKey + "-code-verifier");
  window.sessionStorage.removeItem(storageKey + "-user");
}

function callbackParams() { return new URL(window.location.href).searchParams; }

export function googleReturnWorkspace(): GoogleWorkspace | null {
  try {
    const record = JSON.parse(window.sessionStorage.getItem(pendingKey) || "null");
    const params = callbackParams();
    if (!record || record.project !== googleOAuthConfig.url ||
        record.origin !== window.location.origin || Date.now() - record.started > maxAgeMs ||
        !["office", "field", "merchant"].includes(record.workspace) ||
        (!params.has("code") && !params.has("error") && !params.has("error_code"))) return null;
    return record.workspace;
  } catch { return null; }
}

export async function startGoogleSignIn(workspace: GoogleWorkspace, destination: SupabaseClient) {
  if (window.location.protocol !== "https:" && window.location.hostname !== "localhost") {
    throw new Error("Use the secure Britium web portal to sign in with Google.");
  }
  const previous = await destination.auth.getSession();
  if (previous.error) throw previous.error;
  if (previous.data.session) throw new Error("Sign out of the current workspace before switching accounts.");
  const { url, anon } = config();
  const response = await fetch(url + "/auth/v1/settings", { headers: { apikey: anon } });
  if (!response.ok) throw new Error("Unable to check Google sign-in. Please retry or use your password.");
  if (!(await response.json()).external?.google) {
    throw new Error("Google sign-in is not enabled for this environment. Please use your registered password or contact your administrator.");
  }
  clearTemporary();
  const client = makeClient();
  const result = await client.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo: window.location.origin + "/",
      skipBrowserRedirect: true,
      queryParams: { prompt: "select_account" },
    },
  });
  if (result.error || !result.data?.url) throw new Error("Unable to start Google sign-in. Please try again.");
  const authorize = new URL(result.data.url);
  if (authorize.origin !== url || authorize.pathname !== "/auth/v1/authorize") {
    clearTemporary();
    throw new Error("Unexpected Google sign-in gateway. Contact your administrator.");
  }
  window.sessionStorage.setItem(pendingKey, JSON.stringify({ workspace, project: url, origin: window.location.origin, started: Date.now() }));
  window.location.assign(authorize.toString());
}

export async function finishGoogleSignIn(workspace: GoogleWorkspace): Promise<Session> {
  if (googleReturnWorkspace() !== workspace) throw new Error("Google sign-in has expired. Start again.");
  const params = callbackParams();
  try {
    if (params.has("error") || params.has("error_code") || !params.get("code")) {
      throw new Error("Google sign-in was cancelled or could not be completed. Please try again or use your password.");
    }
    const result = await makeClient().auth.exchangeCodeForSession(params.get("code")!);
    if (result.error || !result.data.session?.user?.email) {
      throw new Error("Google sign-in could not be verified. Please try again or contact your administrator.");
    }
    return result.data.session;
  } finally {
    clearTemporary();
    const clean = new URL(window.location.href);
    for (const key of ["code", "error", "error_code", "error_description"]) clean.searchParams.delete(key);
    window.history.replaceState(window.history.state, "", clean.pathname + clean.search + clean.hash);
  }
}
