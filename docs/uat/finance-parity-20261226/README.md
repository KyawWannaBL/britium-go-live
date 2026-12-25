# Finance UAT parity phase 2
Target: isolated Supabase project hgijdyfwmvskchsruknp only. Do not run these migrations on production, or replay the production migration history. Applied in order on 2026-12-26:
1. `uat_cashier_intake_daily_settlement_source_sync_v1`
2. `uat_monthly_close_documentary_task_centre_sync_v1`
3. `uat_field_settlement_assigned_signatures_sync_v1`
4. `uat_cod_provider_source_evidence_review_v1`

The SQL is provided for release reproducibility, not automatic replay. Each migration was dry-run in a rollback transaction in UAT before installation; relevant checks were repeated against installed objects. Keep the pre-existing UAT role and territory boundaries. Training mode remains optional.

Rollback exercises use reserved example.invalid identities and UAT-prefixed records only; never run in production. Storage metadata verification is not a byte-upload integration test. Do not persist fixtures. Actual individual staff sign-in/MFA and real synthetic file upload/download remain separate acceptance steps.

Unresolved: final COD adjustments and posting, field clearance, provider confirmation/posting, and downstream merchant/commission/ledger integration. The UAT UI exposes available COD/provider source registers as read-only and retains missing amounts as missing, not zero. Final field clearance remains disabled until the dependency chain is verified. Full database parity is not claimed.

## Phase 3 — verified COD and downstream accounting (2026-12-26)
Migration `uat_verified_cod_and_independent_accounting_posting_v1` applied only to isolated UAT. See `05_verified_cod_accounting.sql` and `05_rollback_cod_posting_tests.sql`. The rollback exercise passed before installation and against the installed functions: actual cashier receipt (44,000 MMK), required independent reviewer, mismatch and outsider rejection, two balanced 44,000 MMK accounting journals with separate posting approval, and idempotent replay. No synthetic COD or accounting-event records remain. The UAT UI now reads the verified source and posting status, with explicit Wayplan sync and review actions rather than an implied payment. Digital receipts remain in review until destination-account evidence is present. Field clearance, provider/merchant payout and commission posting remain pending their dependency synchronization. Actual authenticated staff acceptance and byte upload/download are not yet certified. Mandatory daily enforcement remains off.
