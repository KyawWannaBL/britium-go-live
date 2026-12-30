// Commit only one reservation per RPC transaction. A known row validation
// exception rolls that transaction back; anything ambiguous fails closed.
export type ReservedWay = { id: string; merchant_code: string; way_id: string };
export type CommitError = { code?: string; message?: string };
export type CommitResponse = { error?: CommitError | null; data?: { ok?: boolean; persisted?: boolean; way_id?: string } | null };
export type RetainedWay = { way_id: string; code: string };
export type CommitSummary = { confirmed: number; retained: RetainedWay[]; stopped: { way_id: string; reason: string } | null };

const rowValidationCodes = new Set([
  "UNREGISTERED_MERCHANT_TIER_REQUIRED", "INVALID_TIER_OVERRIDE",
  "FINANCIAL_VALIDATION_ERROR", "FINANCIAL_REVIEW_REQUIRED",
  "AWT_FINANCE_REVIEW_REQUIRED", "AWT_TARIFF_RECONCILIATION_REQUIRED",
  "ROYAL_COMMISSION_TARIFF_NOT_FOUND", "DELIVERY_ROUTE_UNRESOLVED",
  "HIGHWAY_HANDOFF_STATION_REQUIRED", "INVALID_PHOTO_EVIDENCE_MODE",
  "OS_SOURCE_FILE_REQUIRED", "OS_SOURCE_ROW_OUT_OF_RANGE", "OS_SOURCE_ROW_REQUIRED",
  "PARCEL_PHOTO_APPROVAL_REQUIRED", "PHOTO_BYPASS_REASON_REQUIRED",
  "PHOTO_BYPASS_REQUIRES_OS_IMPORT", "RECIPIENT_FIELDS_REQUIRED",
  "CORE_LOCATION_ADDRESS_REQUIRED", "INVALID_SERVICE_TYPE",
  "CONSOLIDATED_SOURCE_MERCHANT_REQUIRED", "MERCHANT_ID_REQUIRED",
]);

export function validReservation(item: ReservedWay) {
  return Boolean(item && typeof item.id === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(item.id) &&
    /^D\d{4}-[A-Z0-9]+-\d{4}$/.test(item.way_id));
}
function retainedCode(error: CommitError | null | undefined) {
  // Only the known server exception, not arbitrary RPC text or SQLSTATE.
  // This exception is raised after canonical save failed and rolls back the
  // entire commit RPC, including COMMITTING and any writes from the save.
  if (error?.code !== "P0001") return null;
  const match = /^Canonical registration save not confirmed; reservation retained for retry \(([A-Z0-9_]{1,80})\)$/.exec(error.message || "");
  return match && rowValidationCodes.has(match[1]) ? match[1] : null;
}
export async function commitReservedWays(
  items: ReservedWay[],
  commit: (id: string) => Promise<CommitResponse>,
  onProgress: (confirmed: number, retained: number, processed: number) => void = () => {},
): Promise<CommitSummary> {
  if (items.some(item => !validReservation(item)) ||
      new Set(items.map(item => item.id.toLowerCase())).size !== items.length ||
      new Set(items.map(item => item.way_id)).size !== items.length) {
    throw new Error("Invalid or duplicate reservation; refresh before retrying.");
  }
  const result: CommitSummary = { confirmed: 0, retained: [], stopped: null };
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    let response: CommitResponse;
    try {
      response = await commit(item.id);
    } catch (error) {
      result.stopped = { way_id: item.way_id, reason: error instanceof Error ? error.message : "Connection interrupted" };
      break;
    }
    if (response.error || response.data?.ok !== true || response.data?.persisted !== true || response.data.way_id !== item.way_id) {
      const code = retainedCode(response.error);
      if (!code) {
        result.stopped = { way_id: item.way_id, reason: response.error?.message || "Save or Way ID was not confirmed" };
        break;
      }
      result.retained.push({ way_id: item.way_id, code });
    } else {
      result.confirmed++;
    }
    onProgress(result.confirmed, result.retained.length, i + 1);
  }
  return result;
}
