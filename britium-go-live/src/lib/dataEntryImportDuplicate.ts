type IncomingSourceRow = {
  sourceRowNumber: number;
  recipientName: string;
  recipientPhone: string;
};
type RegisteredSourceRow = {
  parcel_sequence: number;
  delivery_way_id: string;
  source_file_name: string | null;
  source_row_number: number | null;
  recipient_name: string | null;
  contact_no_1: string | null;
};

function sourceKey(file: string | null, row: number | null, name: string | null, phone: string | null): string | undefined {
  const normalizedFile = (file || "").trim().toLowerCase();
  const normalizedName = (name || "").trim().replace(/\s+/g, " ").toLowerCase();
  const normalizedPhone = (phone || "").replace(/[^0-9]/g, "");
  if (!normalizedFile || !Number.isSafeInteger(row) || Number(row) < 1 || !normalizedName || !normalizedPhone) return undefined;
  return JSON.stringify([normalizedFile, row, normalizedName, normalizedPhone]);
}

/** A physical parcel on another source row must never be suppressed merely for sharing a recipient. */
export function findRegisteredImportMatch(fileName: string, incomingRows: readonly IncomingSourceRow[], registeredRows: readonly RegisteredSourceRow[]) {
  const existingBySource = new Map<string, RegisteredSourceRow>();
  for (const existing of registeredRows) {
    const key = sourceKey(existing.source_file_name, existing.source_row_number, existing.recipient_name, existing.contact_no_1);
    if (key && !existingBySource.has(key)) existingBySource.set(key, existing);
  }
  for (const incoming of incomingRows) {
    const key = sourceKey(fileName, incoming.sourceRowNumber, incoming.recipientName, incoming.recipientPhone);
    const existing = key ? existingBySource.get(key) : undefined;
    if (existing) return {incoming, existing};
  }
  return undefined;
}
