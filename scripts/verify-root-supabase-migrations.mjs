import { fileURLToPath } from 'node:url';
import { verifyMigrationLedger } from '../britium-go-live/scripts/verify-supabase-migration-ledger.mjs';

verifyMigrationLedger(fileURLToPath(new URL('../supabase/migrations/', import.meta.url)), 'preview');
