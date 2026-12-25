// src/api.ts

import { googleOAuthConfig } from "@/integrations/supabase/client";

const SUPABASE_URL = googleOAuthConfig.url;
const SUPABASE_ANON_KEY = googleOAuthConfig.anon;

const API_BASE_URL = `${SUPABASE_URL}/rest/v1/rpc`;

export interface RpcResponse<T = any> {
  success: boolean;
  data?: T;
  error?: string;
}

export async function invokeBackend<T>(
  rpcName: string, 
  payload: Record<string, any> = {}
): Promise<RpcResponse<T>> {
  try {
    const response = await fetch(`${API_BASE_URL}/${rpcName}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Accept": "application/json",
        "apikey": SUPABASE_ANON_KEY,
        "Authorization": `Bearer ${SUPABASE_ANON_KEY}` // Replace with auth.uid() token when ready for live auth
      },
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error(`[RPC Error] ${rpcName} HTTP ${response.status}:`, errorText);
      return { success: false, error: `HTTP ${response.status}` };
    }

    const data = await response.json();
    return { success: true, data };

  } catch (error) {
    console.error(`[RPC Network Error] ${rpcName}:`, error);
    return { success: false, error: error instanceof Error ? error.message : "Network error" };
  }
}