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

export function parseRegistrationPhones(value = "") {
  const numbers: string[] = [];
  const seen = new Set<string>();
  for (const entry of value.split(/[,;|/\r\n၊။]+/).map(part=>part.trim()).filter(Boolean)) {
    const normalized = normalizeRegistrationPhone(entry);
    if (!/^\+?[၀-၉0-9 ().-]+$/.test(entry) || normalized.length<6 || normalized.length>15) {
      return {numbers,error:"Enter each receiver phone as a complete number. Separate two numbers with a comma or slash."};
    }
    if (seen.has(normalized)) continue;
    seen.add(normalized);
    const dialable = entry.replace(/[၀-၉]/g,digit=>String(digit.charCodeAt(0)-0x1040)).replace(/[^+0-9]/g,"");
    numbers.push(/^9[0-9]{7,9}$/.test(dialable)?"0"+dialable:dialable);
  }
  return {numbers,error:numbers.length>2?"Enter up to two receiver contact numbers.":""};
}

export function primaryRegistrationPhone(value = "") {
  return normalizeRegistrationPhone(value.split(/[,;|/\r\n၊။]/,1)[0] ?? "");
}

export function joinRegistrationPhones(...values: Array<string|null|undefined>) {
  return [...new Set(values.map(value=>value?.trim()).filter(Boolean))].join(", ");
}

export async function lookupRegistrationRecipient(
  rpc: (name:string, args:{p_phone:string;p_limit:number}) => PromiseLike<{data:unknown;error:{message:string}|null}>,
  phone: string,
): Promise<RecipientHistory[]> {
  const normalized = primaryRegistrationPhone(phone);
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
