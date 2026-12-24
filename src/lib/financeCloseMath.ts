// Pure preview calculations. No ledger or network effects.
export type CashFlows = { opening:number; injection:number; fee:number; principal:number; otherIn:number; nonPayroll:number; payroll:number; merchantPaid:number; capital:number; transfers:number; otherOut:number; counted:number; merchantHeld:number; otherHeld:number };
export function calculateClose(a:CashFlows) {
  if (Object.values(a).some(v => !Number.isFinite(v) || v < 0)) return null;
  const expected = a.opening+a.injection+a.fee+a.principal+a.otherIn-a.nonPayroll-a.payroll-a.merchantPaid-a.capital-a.transfers-a.otherOut;
  const variance = expected-a.counted;
  const free = a.counted-a.merchantHeld-a.otherHeld;
  return {expected,variance,free,balanced:Math.abs(variance)<=0.5 && free>=0 && expected>=0};
}
export function calculateFunding(free:number,held:number,ops:number,due:number,matched:number,reserve:number) {
  if ([free,held,ops,due,matched,reserve].some(v=>!Number.isFinite(v)||v<0) || matched>due || matched>held) return null;
  return Math.max(0,ops+reserve+Math.max(0,due-matched)-free);
}
export function calculateCustody(opening:number,collection:number,fee:number,payout:number,adjustment:number,held:number) {
  if ([opening,collection,fee,payout,held].some(v=>!Number.isFinite(v)||v<0) || !Number.isFinite(adjustment)) return null;
  const expected=opening+collection-fee-payout+adjustment;
  return {expected,variance:expected-held};
}
