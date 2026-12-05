import { supabase } from "@/integrations/supabase/client";

export type RegistrationWeightTariff = {
  township: string;
  zone: string;
  tier: string;
  base: number;
  included: number;
  extra: number;
};

export async function loadRegistrationWeightTariffs(): Promise<RegistrationWeightTariff[]> {
  const {data,error}=await (supabase as any).rpc("be_delivery_tariff_list_v2");
  if(error || !Array.isArray(data)) return [];
  return data
    .filter(row=>String(row.status??"").toLowerCase()==="active")
    .map(row=>({
      township:String(row.township??""),zone:String(row.zone_code??row.zone??""),tier:String(row.customer_tier??""),
      base:row.base_fee,included:row.included_kg,extra:row.extra_per_kg,
    }))
    .filter(row=>[row.base,row.included,row.extra].every(value=>value!=null&&String(value).trim()!==""&&Number.isFinite(Number(value))&&Number(value)>=0))
    .map(row=>({...row,base:Number(row.base),included:Number(row.included),extra:Number(row.extra)}));
}
