import { supabase } from "@/integrations/supabase/client";

export async function merchantReport<T>(action: string, payload: object, signal?: AbortSignal): Promise<T> {
  let query = supabase.rpc("be_merchant_portal_reporting", { p_action: action, p_payload: payload });
  if (signal) query = query.abortSignal(signal);
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return data as T;
}
