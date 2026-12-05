import { supabase } from "@/integrations/supabase/client";
import type { RegistrationStreet } from "./registrationAddress";

export async function loadRegistrationStreetMaster(): Promise<RegistrationStreet[]> {
  const streets: RegistrationStreet[] = [];
  const pageSize = 1000;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await (supabase as any).from("be_master_data_rows")
      .select("payload").eq("dataset_key", "street_master").eq("status", "ACTIVE")
      .is("deleted_at", null).order("record_key").range(offset, offset + pageSize - 1);
    if (error) throw new Error("The street master could not be loaded.");
    for (const { payload } of data ?? []) {
      const street = {
        region: String(payload?.region ?? "").trim(), township: String(payload?.township ?? "").trim(),
        ward: String(payload?.ward ?? "").trim(), name: String(payload?.street_name ?? "").trim(),
      };
      if (Object.values(street).every(Boolean)) streets.push(street);
    }
    if (!data || data.length < pageSize) return streets;
  }
}
