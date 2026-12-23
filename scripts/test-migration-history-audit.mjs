import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync, unlinkSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { calculateDrift, readInventory, verifyAudit } from './migration-history-audit-core.mjs';

const folder = mkdtempSync(join(tmpdir(), 'migration-audit-fixture-'));
try {
  const root = join(folder,'root'), nested = join(folder,'nested');
  mkdirSync(root); mkdirSync(nested);
  const applied = '20261223000000', legacy = '20261223000001', absent = '20261223000002';
  const file = applied + '_applied.sql', oldFile = legacy + '_legacy.sql';
  writeFileSync(join(root,file),'select 1;');
  writeFileSync(join(nested,file),'select 1;');
  writeFileSync(join(nested,oldFile),'select 2;');
  const manifest = {format:1, production:[applied,absent],root:readInventory(root),nested:readInventory(nested)};
  manifest.knownDrift = calculateDrift(manifest.production,manifest.root,manifest.nested);
  assert.equal(verifyAudit(manifest,readInventory(root),readInventory(nested)).clean,false);
  assert.throws(()=>verifyAudit(manifest,readInventory(root),readInventory(nested),true),/STRICT MIGRATION REPLAY PRECHECK BLOCKED/);
  writeFileSync(join(root,file),'select 99;');
  assert.throws(()=>verifyAudit(manifest,readInventory(root),readInventory(nested)),/differ from reviewed baseline/);
  writeFileSync(join(root,file),'select 1;');
  writeFileSync(join(root,applied + '_duplicate.sql'),'select 1;');
  assert.throws(()=>verifyAudit(manifest,readInventory(root),readInventory(nested)),/duplicate migration version/);
  unlinkSync(join(root,applied + '_duplicate.sql'));
  writeFileSync(join(root,absent + '_unexpected.sql'),'select 1;');
  assert.throws(()=>verifyAudit(manifest,readInventory(root),readInventory(nested)),/differ from reviewed baseline/);
  unlinkSync(join(root,absent + '_unexpected.sql'));
  unlinkSync(join(nested,oldFile));
  assert.throws(()=>verifyAudit(manifest,readInventory(root),readInventory(nested)),/differ from reviewed baseline/);
  const clean = {format:1, production:[applied],root:readInventory(root),nested:readInventory(nested)};
  clean.knownDrift = calculateDrift(clean.production,clean.root,clean.nested);
  assert.equal(verifyAudit(clean,readInventory(root),readInventory(nested),true).clean,true);
  console.log('PASS negative tests: changed content, duplicate, unexpected and missing files, strict replay block; clean strict case passed');
} finally { rmSync(folder,{recursive:true,force:true}); }
