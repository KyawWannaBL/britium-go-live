import { supabase } from "@/integrations/supabase/client";

export type RegistrationHandoff = { provider?: string; site?: string; branch?: string };
type Option = { code: string; label: string };
export type RegistrationHandoffOptions = {
  providers: Option[];
  sites: Option[];
  branches: Option[];
};

export const HANDOFF_FIELDS = [
  { key: "provider", options: "providers", label: "Handoff Provider" },
  { key: "site", options: "sites", label: "Physical Receiving Site" },
  { key: "branch", options: "branches", label: "Origin Branch" },
] as const;

export const handoffOptionLabel = ({code,label}:Option) => `${label} (${code})`;

export async function loadRegistrationHandoffOptions(): Promise<RegistrationHandoffOptions> {
  const { data, error } = await supabase.rpc("be_data_entry_handoff_options_v1" as never);
  if (error || !data) throw new Error(error?.message || "Handoff master lists are unavailable.");
  return data as RegistrationHandoffOptions;
}

export function resolveRegistrationHandoff(input: RegistrationHandoff, options: RegistrationHandoffOptions) {
  const resolved: RegistrationHandoff = {};
  for (const field of HANDOFF_FIELDS) {
    const value = input[field.key]?.trim();
    if (!value) continue;
    const match = options[field.options].find(option =>
      [option.code, handoffOptionLabel(option)].some(label => label.toUpperCase() === value.toUpperCase()));
    if (!match) throw new Error(`${field.label} must be selected from the active master list.`);
    resolved[field.key] = match.code;
  }
  return resolved;
}
