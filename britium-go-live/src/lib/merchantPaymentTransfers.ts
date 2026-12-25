export type MerchantTransfer = {
  id: string;
  method: string;
  reference: string;
  account: string;
  evidence: string;
  receiptName: string;
  allocations: Record<string, string>;
};

export const MERCHANT_PAYMENT_METHODS = ["CASH", "BANK_TRANSFER", "KBZ_PAY", "WAVE_PAY", "AYA_PAY", "CB_PAY", "CHEQUE", "OTHER"];
export const MAX_MERCHANT_TRANSFERS = 10;

export function newMerchantTransfer(id: string): MerchantTransfer {
  return { id, method: "BANK_TRANSFER", reference: "", account: "", evidence: "", receiptName: "", allocations: {} };
}

export function prepareMerchantTransfers(transfers: MerchantTransfer[], balances: ReadonlyMap<string, number>) {
  const references = new Set<string>();
  const amounts = new Map<string, number>();
  let valid = transfers.length >= 1 && transfers.length <= MAX_MERCHANT_TRANSFERS;
  let totalCents = 0;

  const payload = transfers.map(transfer => {
    const reference = transfer.reference.trim();
    const referenceKey = reference.toLowerCase();
    const evidence = transfer.evidence.trim();
    const account = transfer.account.trim();
    if (!reference || references.has(referenceKey) || !/^https:\/\/\S+$/.test(evidence) ||
        !MERCHANT_PAYMENT_METHODS.includes(transfer.method) ||
        (["BANK_TRANSFER", "CHEQUE"].includes(transfer.method) && !account)) valid = false;
    references.add(referenceKey);

    const allocations = Object.entries(transfer.allocations).flatMap(([batch_id, raw]) => {
      if (!raw.trim() || Number(raw) === 0) return [];
      const amount = Number(raw);
      const cents = Math.round(amount * 100);
      if (!Number.isSafeInteger(cents) || cents <= 0 || cents / 100 !== amount) {
        valid = false;
        return [];
      }
      totalCents += cents;
      amounts.set(batch_id, (amounts.get(batch_id) ?? 0) + cents);
      return [{ batch_id, amount }];
    });
    if (!allocations.length) valid = false;

    return { reference, method: transfer.method, account: account || null, evidence_url: evidence, allocations };
  });

  const overAllocated = [...amounts].some(([batch, cents]) => !balances.has(batch) || cents > Math.round(balances.get(batch)! * 100));
  return { payload, total: totalCents / 100, batchCount: amounts.size, overAllocated, valid: valid && !overAllocated };
}
