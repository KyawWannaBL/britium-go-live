import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const archive = new URL('../supabase/migration_history_archive/', import.meta.url);

// Compare each migration directory independently with an observed production
// ledger. Known differences are recorded explicitly, with no migration replay.
export function verifyMigrationLedger(directory, scope) {
  const production = readFileSync(new URL('production_versions_20261210.txt', archive), 'utf8')
    .trim().split(/\r?\n/).sort();
  const known = JSON.parse(readFileSync(new URL('migration_version_differences_20261210.json', archive), 'utf8'))[scope];
  const versions = readdirSync(directory).filter(name => name.endsWith('.sql')).map(name => {
    assert.match(name, /^\d{14}_[\w.-]+\.sql$/, 'Invalid migration filename: ' + name);
    return name.slice(0, 14);
  }).sort();
  assert.ok(production.every(version => /^\d{14}$/.test(version)), 'Invalid production ledger version');
  assert.equal(new Set(production).size, production.length, 'Duplicate production ledger version');
  assert.equal(new Set(versions).size, versions.length, 'Duplicate repository migration version');
  const productionSet = new Set(production);
  const repositorySet = new Set(versions);
  const observed = {
    repositoryOnly: versions.filter(version => !productionSet.has(version)),
    productionOnly: production.filter(version => !repositorySet.has(version)),
  };
  assert.deepEqual(observed, known, scope + ' migration versions differ from the audited baseline');
  console.log('PASS ' + scope + ' migration audit: ' + observed.repositoryOnly.length +
    ' recorded repository-only and ' + observed.productionOnly.length +
    ' recorded production-only versions. No unclassified drift against the snapshot.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  verifyMigrationLedger(fileURLToPath(new URL('../supabase/migrations/', import.meta.url)), 'app');
}
