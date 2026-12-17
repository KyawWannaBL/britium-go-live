import { supabase } from "@/integrations/supabase/client";

export async function merchantFinanceRequest<T>(action: string, payload: object, signal?: AbortSignal): Promise<T> {
  let query = supabase.rpc("be_merchant_finance_workspace", {p_action:action,p_payload:payload});
  if (signal) query = query.abortSignal(signal);
  const {data,error} = await query;
  if (error) throw new Error(error.message);
  return data as T;
}

export type MerchantDashboard = { total:number; delivered:number; returned:number; in_transit:number; needs_review:number; delivered_today:number; pending_settlement:number; assumed_settled?:number; delivery_status_exceptions?:number; pending_review_net_mmk?:number; pending_review_unknown_net?:number };
export type ParcelMilestone = { status_code:string; at:string };

export function loadMerchantDashboard(signal: AbortSignal) {
  return merchantFinanceRequest<MerchantDashboard>("dashboard", {}, signal);
}

export function loadMerchantJourney(way: string) {
  return merchantFinanceRequest<ParcelMilestone[]>("journey", {way});
}
