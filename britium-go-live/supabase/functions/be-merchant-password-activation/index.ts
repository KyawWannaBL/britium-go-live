import { createClient } from "npm:@supabase/supabase-js@2.112.3";

const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Cache-Control": "no-store",
};
const send = (message: string, status: number) => Response.json({ message }, { status, headers });

Deno.serve(async request => {
  if (request.method === "OPTIONS") return new Response(null, { headers });
  if (request.method !== "POST") return send("Method not allowed.", 405);
  const token = request.headers.get("Authorization")?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token) return send("Sign in to Merchant Accounts.", 401);

  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anon || !service) return send("Merchant activation is unavailable.", 503);

  try {
    const body = await request.json().catch(() => ({}));
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const code = typeof body.merchant_code === "string" ? body.merchant_code.trim().toUpperCase() : "";
    const password = typeof body.password === "string" ? body.password : "";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || !code ||
        password.length < 12 || new TextEncoder().encode(password).length > 72) {
      return send("Enter an approved email and a temporary password of 12 to 72 bytes.", 400);
    }

    const auth = { persistSession: false, autoRefreshToken: false };
    const caller = createClient(url, anon, { auth, global: { headers: { Authorization: `Bearer ${token}` } } });
    const { data: identity, error: identityError } = await caller.auth.getUser(token);
    if (identityError || !identity.user) return send("Your session is no longer valid.", 401);

    const args = { p_email: email, p_code: code };
    const ready = await caller.rpc("be_merchant_password_activation_ready", args);
    if (ready.error || ready.data !== true) return send("This email is not ready for temporary-password activation.", 403);

    const admin = createClient(url, service, { auth });
    const created = await admin.auth.admin.createUser({
      email, password, email_confirm: true,
      app_metadata: { merchant_password_provisioned_by: identity.user.id },
    });
    if (created.error || !created.data?.user) {
      return send("The login could not be created. Check for an existing account using this email.", 409);
    }

    const id = created.data.user.id;
    const linked = await caller.rpc("be_finish_merchant_password_activation", { ...args, p_user: id });
    if (linked.error) {
      // An interrupted response can follow a successful transaction. Never delete a potentially linked user.
      return send("Activation could not be confirmed. Refresh Merchant Accounts before retrying.", 503);
    }
    if (linked.data !== true) {
      const cleanup = await admin.auth.admin.deleteUser(id);
      return send(cleanup.error ? "An unlinked login needs administrator review." : "The approval changed. Check the merchant email and try again.", 409);
    }
    return send("The merchant login is active.", 200);
  } catch {
    return send("Activation could not be confirmed. Refresh Merchant Accounts before retrying.", 503);
  }
});
