import type { RegistrationCollectionInputs } from "./registrationCollectionPricing";

const EXACT = "EXACT_COLLECTION_AMOUNT";

/** Blank is not zero. Explicit zero remains valid when nothing is due. */
export function validCollectionAmount(value: unknown): number | null {
  if (typeof value !== "number" && typeof value !== "string") return null;
  if (typeof value === "string" && !value.trim()) return null;
  const amount = Number(value);
  return Number.isSafeInteger(amount) && amount >= 0 ? amount : null;
}

/** Exact COD has one authoritative input; a legacy override must never replace it. */
export function collectionPricingForMethod(method: string, inputs?: RegistrationCollectionInputs) {
  if (method !== EXACT || !inputs) return inputs;
  const { collectionOverride: _ignored, ...remaining } = inputs;
  return remaining;
}

export function exactCollectionMismatch(method: string, entered: unknown, quoted: unknown): string | null {
  if (method !== EXACT) return null;
  const expected = validCollectionAmount(entered);
  if (expected === null) return "Enter the exact amount to collect (whole MMK; use 0 only if nothing is due).";
  const actual = validCollectionAmount(quoted);
  if (actual !== expected) return "Exact COD mismatch: entered " + expected + " MMK; backend returned " + (actual === null ? "no valid amount" : actual + " MMK") + ". Recalculate before saving.";
  return null;
}

export function expectedCollectionPreview(method: string, entered: unknown, quoted: unknown): number | null {
  return validCollectionAmount(method === EXACT ? entered : quoted);
}
