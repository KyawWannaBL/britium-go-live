export type RegistrationAddressParts = { houseNumber?: string; streetName?: string; addressRemarks?: string };
export type RegistrationStreet = { region: string; township: string; ward: string; name: string };

export function myanmarAddressName(value?: string) {
  const label = value?.trim() ?? "";
  const parts = label.split(/\s*\/\s*/);
  if (parts.length < 2 || !parts.some(part => /[\u1000-\u109f]/.test(part))) return label;
  if (!parts.some(part => /[A-Za-z]/.test(part) && !/[\u1000-\u109f]/.test(part))) return label;
  return parts.filter(part => /[\u1000-\u109f]/.test(part)).join(" / ");
}

export function registrationAddress(
  parts: RegistrationAddressParts,
  location: { ward?: string; township?: string; region?: string; postal?: string },
  existing = "",
) {
  const { houseNumber, streetName, addressRemarks } = parts;
  const structured = Boolean(houseNumber?.trim() || streetName?.trim());
  const localExisting=existing.split(",").map(part=>{
    const localized=myanmarAddressName(part);
    return localized===part.trim()?part:part.replace(part.trim(),localized);
  }).join(",");
  if (!structured && !addressRemarks?.trim()) return localExisting;
  const address = structured
    ? [houseNumber, myanmarAddressName(streetName), myanmarAddressName(location.ward), myanmarAddressName(location.township), myanmarAddressName(location.region), location.postal]
      .map(value => value?.trim()).filter(Boolean).join(", ")
    : localExisting.replace(/(?:,\s*|\n)Remarks-\s*[^\n]*$/i, "").trim();
  if (!address) return "";
  return [address, addressRemarks?.trim() ? `Remarks- ${addressRemarks.trim()}` : ""].filter(Boolean).join(", ");
}

export function showRegistrationHighwayOptions(region: string) {
  return /mandalay|nay\s*pyi?\s*(?:taw|daw)|ay[ae]y(?:ar)?wadd?y|irrawaddy|မန္တလေး|နေပြည်တော်|ဧရာဝတီ/i.test(region);
}

export function registrationDateText(value: unknown): string {
  if (value instanceof Date) return Number.isFinite(value.valueOf()) ? value.toISOString().slice(0, 10) : "";
  return String(value ?? "").trim();
}

export function isRegistrationDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00Z");
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}
