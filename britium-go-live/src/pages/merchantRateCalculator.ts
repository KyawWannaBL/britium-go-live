const townshipKey = (value: string) => value
  .normalize("NFKC")
  .replace(/\s+Township$/i, "")
  .replace(/[\s\p{P}]/gu, "")
  .toLowerCase();

export async function resolveMerchantQuoteTownship(value: string) {
  const township = value.trim();
  if (!/^[A-Za-z][A-Za-z\s().'-]*$/.test(township)) return township;

  const { POSTAL_CODE_REGIONS, POSTAL_CODE_TOWNSHIPS } = await import("@/lib/postalCodeData");
  const key = townshipKey(township);
  // Yangon doorstep routing expects the canonical Myanmar destination name.
  const match = POSTAL_CODE_TOWNSHIPS.find(([english, , region]) =>
    POSTAL_CODE_REGIONS[region]?.[0] === "Yangon Region" && townshipKey(english) === key);
  return match ? match[1].replace(/\s+မြို့နယ်$/, "") : township;
}

export function calculateParcelVolume(length: number, width: number, height: number, quantity: number) {
  if (![length, width, height].every(value => Number.isFinite(value) && value > 0) ||
    !Number.isSafeInteger(quantity) || quantity < 1) return null;

  const perParcel = length * width * height / 1_000_000;
  const total = perParcel * quantity;
  return total > 0 && Number.isFinite(total) ? { perParcel, total } : null;
}
