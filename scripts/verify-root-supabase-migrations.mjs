import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { readInventory, verifyAudit } from './migration-history-audit-core.mjs';

// This CI audit is an offline integrity check against reviewed evidence, not a remote migration repair.
const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const manifest = JSON.parse(readFileSync(resolve(repo, 'supabase/migration_history_archive/reviewed_inventory_20261223.json'), 'utf8'));
verifyAudit(
  manifest,
  readInventory(resolve(repo, 'supabase/migrations')),
  readInventory(resolve(repo, 'britium-go-live/supabase/migrations')),
  process.argv.includes('--strict-replay'),
);
