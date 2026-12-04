export type RecipientHistory = {
  recipient_name?: string;
  recipient_phone?: string;
  secondary_phone?: string;
  township?: string;
  city?: string;
  region_state?: string;
  recipient_address?: string;
  delivery_way_id?: string;
};

export function normalizeRegistrationPhone(value: string) {
  const digits = value.replace(/[၀-၉]/g, (digit) => String(digit.charCodeAt(0) - 0x1040)).replace(/\D/g, "");
  if (/^(?:0095|95)9\d{7,9}$/.test(digits)) return "0" + digits.replace(/^(?:0095|95)/, "");
  return /^9\d{7,9}$/.test(digits) ? "0" + digits : digits;
}

export async function lookupRegistrationRecipient(
  rpc: (name:string, args:{p_phone:string;p_limit:number}) => PromiseLike<{data:unknown;error:{message:string}|null}>,
  phone: string,
): Promise<RecipientHistory[]> {
  const normalized = normalizeRegistrationPhone(phone);
  if (normalized.length < 6 || normalized.length > 15) return [];
  const variants = /^09\d{7,9}$/.test(normalized)
    ? [normalized, "95" + normalized.slice(1), "0095" + normalized.slice(1), normalized.slice(1)]
    : [normalized];
  for (const candidate of variants) {
    const { data, error } = await rpc("be_data_entry_phone_history_v81", { p_phone:candidate, p_limit:3 });
    if (error) throw new Error(error.message);
    if (Array.isArray(data) && data.length) return data;
  }
  return [];
}
