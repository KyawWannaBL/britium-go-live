export type ConsolidatedBulkPickupIdentity = {
  pickup_id?: unknown;
  merchant_id?: unknown;
  merchant_code?: unknown;
  merchant_name?: unknown;
};

function normalized(value: unknown): string {
  return String(value ?? "").trim().toUpperCase();
}

export function consolidatedBulkCode(pickup: ConsolidatedBulkPickupIdentity): "BBB" | "BLK" | "" {
  const merchantCode = normalized(pickup.merchant_code);
  if (merchantCode === "BBB" || merchantCode === "BLK") return merchantCode;

  const merchantId = normalized(pickup.merchant_id);
  if (merchantId === "BBB" || merchantId === "BLK") return merchantId;

  const pickupId = normalized(pickup.pickup_id);
  if (/(^|-)BBB(-|$)/.test(pickupId)) return "BBB";
  if (/(^|-)BLK(-|$)/.test(pickupId)) return "BLK";

  const merchantName = normalized(pickup.merchant_name);
  if (/\bBBB\b/.test(merchantName)) return "BBB";
  if (/\bBLK\b/.test(merchantName)) return "BLK";

  return "";
}

export function isConsolidatedBulkPickup(pickup: ConsolidatedBulkPickupIdentity): boolean {
  return consolidatedBulkCode(pickup) !== "";
}

export const OS_BULK_REASON_FIELD_STYLE = {
  backgroundColor: "#ffffff",
  color: "#061524",
  WebkitTextFillColor: "#061524",
  colorScheme: "light",
} as const;

export function originalMerchantReference(value: unknown): string {
  const reference = String(value ?? "").trim();
  return !reference || ["BBB", "BLK", "GEN", "-", "—"].includes(normalized(reference)) ? "" : reference;
}

export function consolidatedMerchantInput(
  pickup: ConsolidatedBulkPickupIdentity,
  row: { sourceMerchantCode?: string; sourceMerchantName?: string },
): string {
  if (isConsolidatedBulkPickup(pickup)) {
    return originalMerchantReference(row.sourceMerchantCode) || originalMerchantReference(row.sourceMerchantName);
  }
  return String(row.sourceMerchantName ?? "").trim();
}

type MerchantOption = { merchant_code: string; merchant_name: string };

export function consolidatedMerchantOptions(
  approved: MerchantOption[],
): MerchantOption[] {
  const options = new Map<string, MerchantOption>();
  const conflictingCodes = new Set<string>();
  for (const merchant of approved) {
    const code = normalized(originalMerchantReference(merchant.merchant_code));
    const name = normalized(merchant.merchant_name);
    if (name && normalized(merchant.merchant_code) && name !== normalized(merchant.merchant_code)) conflictingCodes.add(name);
    if (code && !options.has(code)) {
      options.set(code, { merchant_code: code, merchant_name: merchant.merchant_name?.trim() || code });
    }
  }
  return Array.from(options.values()).filter(merchant => !conflictingCodes.has(merchant.merchant_code))
    .sort((a, b) => a.merchant_name.localeCompare(b.merchant_name) || a.merchant_code.localeCompare(b.merchant_code));
}
