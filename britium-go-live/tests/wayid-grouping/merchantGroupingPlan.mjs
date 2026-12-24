/**
 * Pure, non-mutating planner for a single global daily Way ID namespace.
 * NOT an identity mutation API: caller must obtain authoritative server eligibility,
 * validate the complete daily namespace, and apply an independently tested atomic
 * identity migration before finalizing. Never call this to rewrite live data.
 */
const WAY_ID = /^D(\d{4})-([A-Z0-9]+)-(\d{4})$/;
const datePrefix = date => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('A canonical YYYY-MM-DD pickup date is required');
  const parsed = new Date(`${date}T00:00:00Z`);
  if (!Number.isFinite(parsed.valueOf()) || parsed.toISOString().slice(0, 10) !== date) throw new Error('Invalid pickup date');
  return date.slice(5).replace('-', '');
};
const serial = id => Number(WAY_ID.exec(id)?.[3]);
export function planMerchantGrouping({ pickupDate, registrations, reservedIds = [], arrange = true }) {
  const day = datePrefix(pickupDate);
  if (!Array.isArray(registrations) || !Array.isArray(reservedIds)) throw new Error('Registrations and reserved IDs must be arrays');
  const ids = new Set(), keys = new Set(), dailySerials = new Set();
  const validateId = id => {
    const match = WAY_ID.exec(id);
    if (!match || match[1] !== day || Number(match[3]) === 0) throw new Error(`Invalid Way ID for date: ${id}`);
    if (ids.has(id) || dailySerials.has(Number(match[3]))) throw new Error(`Duplicate daily Way ID or serial: ${id}`);
    ids.add(id); dailySerials.add(Number(match[3]));
    return match;
  };
  for (const id of reservedIds) validateId(id);
  const rows = registrations.map(r => {
    if (typeof r.key !== 'string' || !r.key || keys.has(r.key)) throw new Error('Stable registration keys must be unique');
    keys.add(r.key);
    if (r.pickupDate !== pickupDate) throw new Error('Cannot combine different pickup dates');
    const match = validateId(r.wayId);
    if (!r.merchantCode || r.merchantCode !== match[2] || ['BBB','BLK'].includes(r.merchantCode)) throw new Error('Actual original merchant code is required');
    // Unknown eligibility is protected by default. This is not a substitute for
    // actual server checks of all dependencies and current authenticated scope.
    const movable = r.saved === true && r.issued === false && r.scanned === false && r.dispatched === false && r.settled === false && r.externallyLinked === false && r.authorized === true;
    return { key: r.key, oldWayId: r.wayId, newWayId: r.wayId, merchantCode: r.merchantCode, movable };
  }).sort((a,b) => serial(a.oldWayId)-serial(b.oldWayId));
  if (!arrange) return { status: 'UNCHANGED', rows, changedCount: 0, protectedCount: rows.filter(r=>!r.movable).length };
  const eligible = rows.filter(r=>r.movable);
  const slots = eligible.map(r=>serial(r.oldWayId));
  const byMerchant = new Map();
  for (const r of eligible) {
    if (!byMerchant.has(r.merchantCode)) byMerchant.set(r.merchantCode, []);
    byMerchant.get(r.merchantCode).push(r);
  }
  let cursor = 0;
  for (const group of byMerchant.values()) {
    const groupSlots = slots.slice(cursor, cursor+group.length);
    // A protected or reserved serial in the middle of a group means the
    // exact contiguous grouping cannot safely be achieved with current slots.
    if (groupSlots.some((s,i)=>i>0 && s!==groupSlots[i-1]+1)) {
      return { status: 'BLOCKED_RESERVED_GAP', rows, changedCount: 0, protectedCount: rows.length-eligible.length };
    }
    cursor+=group.length;
  }
  cursor=0;
  for (const group of byMerchant.values()) for (const r of group) {
    r.newWayId = `D${day}-${r.merchantCode}-${String(slots[cursor++]).padStart(4,'0')}`;
  }
  const changedCount=rows.filter(r=>r.oldWayId!==r.newWayId).length;
  if(new Set(rows.map(r=>r.newWayId)).size!==rows.length) throw new Error('Planner produced duplicate Way IDs');
  return { status: changedCount ? 'PLAN_ONLY' : 'ALREADY_GROUPED', rows, changedCount, protectedCount: rows.length-eligible.length };
}
