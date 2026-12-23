import { supabase } from "@/integrations/supabase/client";

const PUBLIC_PATHS = new Set(["/login", "/signup", "/forgot-password"]);
const UAT_ORIGIN = "https://uat.britiumexpress.com";
const UAT_AUTH_RETURN = "/uat-enterprise-return";

function hashPath() {
  const raw = window.location.hash.replace(/^#/, "") || window.location.pathname || "/";
  const path = raw.split("?")[0] || "/";
  return path === "/" ? "/login" : path;
}

function isPublic(path: string) {
  // This isolated UAT callback establishes its own verified Supabase session.
  // An unauthenticated callback does not grant a role or access to business routes.
  return PUBLIC_PATHS.has(path) || path.startsWith("/reset-password") ||
    (path === UAT_AUTH_RETURN && window.location.origin === UAT_ORIGIN);
}

function hasLocalSession() {
  return localStorage.getItem("be_enterprise_session") === "1" || sessionStorage.getItem("be_enterprise_session") === "1";
}

function redirectToLogin(path: string) {
  if (isPublic(path) || hashPath() !== path) return;
  window.location.hash = `/login?next=${encodeURIComponent(path)}`;
}

export async function checkEnterpriseAuthGate() {
  const path = hashPath();
  // The standalone field login verifies its own isolated Supabase session.
  if (path === "/rider-app" || isPublic(path)) return;
  if (hasLocalSession()) return;

  try {
    const { data } = await supabase.auth.getSession();
    if (data?.session) {
      localStorage.setItem("be_enterprise_session", "1");
      return;
    }
  } catch (error) {
    console.warn("Auth session check failed", error);
  }

  redirectToLogin(path);
}

function start() {
  void checkEnterpriseAuthGate();
  window.addEventListener("hashchange", () => void checkEnterpriseAuthGate());
  window.addEventListener("storage", () => void checkEnterpriseAuthGate());
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", start);
} else {
  start();
}
