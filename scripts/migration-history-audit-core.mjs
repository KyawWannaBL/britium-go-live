import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const versionPattern = /^\d{14}$/;
const filenamePattern = /^(\d{14})_[\w.-]+\.sql$/;
const blobPattern = /^[0-9a-f]{40}$/;
const sorted = values => [...values].sort();
const extra = (a,b) => sorted([...a].filter(v => !b.has(v)));

export function readInventory(directory) {
  return readdirSync(directory).filter(name => name.endsWith('.sql')).sort().map(filename => {
    const bytes = readFileSync(join(directory, filename));
    const blob = createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex');
    return { filename, blob };
  });
}

function versions(inventory, label) {
  const result = new Map();
  for (const {filename, blob} of inventory) {
    const match = filename.match(filenamePattern);
    assert.ok(match, label + ': invalid migration filename ' + filename);
    assert.match(blob, blobPattern, label + ': invalid Git blob digest');
    assert.ok(!result.has(match[1]), label + ': duplicate migration version ' + match[1]);
    result.set(match[1], blob);
  }
  return result;
}

export function verifyInventory(actual, expected, label) {
  versions(actual, label);
  versions(expected, label + ' audited inventory');
  assert.deepEqual(actual, expected, label + ': migration filenames/content differ from reviewed baseline; re-audit against live production before approving changes');
}

export function calculateDrift(production, root, nested) {
  assert.ok(production.every(v => versionPattern.test(v)), 'Invalid applied version');
  assert.equal(new Set(production).size, production.length, 'Duplicate applied version');
  const applied = new Set(production);
  const r = versions(root, 'root');
  const n = versions(nested, 'nested');
  return {
    rootMissingApplied: extra(applied, r), rootUnapplied: extra(r.keys(), applied),
    nestedMissingApplied: extra(applied, n), nestedUnapplied: extra(n.keys(), applied),
    crossDirectoryContentConflicts: sorted([...r.keys()].filter(v => n.has(v) && r.get(v) !== n.get(v))),
  };
}

export function verifyAudit(document, root, nested, strict = false) {
  assert.equal(document.format, 1, 'Unsupported audit manifest format');
  verifyInventory(root, document.root, 'root');
  verifyInventory(nested, document.nested, 'nested');
  const drift = calculateDrift(document.production, root, nested);
  assert.deepEqual(drift, document.knownDrift, 'Known discrepancy evidence must match exact audited inventories');
  const counts = Object.fromEntries(Object.entries(drift).map(([k,v]) => [k,v.length]));
  const clean = Object.values(counts).every(c => c === 0);
  console.log('Reviewed production ledger snapshot: ' + document.production.length + ' applied versions; root ' + root.length + ', nested ' + nested.length + '.');
  console.log('Verified recorded discrepancy counts:', counts);
  if (!clean) console.warn('WARNING: recorded legacy migration drift remains. This inventory check does not certify migration replay or full production alignment.');
  if (strict) assert.ok(clean, 'STRICT MIGRATION REPLAY PRECHECK BLOCKED: recorded version/content discrepancies remain');
  console.log('PASS: exact migration filename/content inventories match the verified historical baseline; no unexpected drift. No remote writes or migration replay.');
  return {clean, counts};
}
