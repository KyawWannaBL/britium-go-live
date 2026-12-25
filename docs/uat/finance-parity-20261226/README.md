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

### Authenticated Super Admin acceptance
On 2026-12-26, Super Admin passed actual MFA and opened all six quick-action destination screens. The isolated January 2027 earned-revenue evidence register holds one deliberately fictional PDF, reference `UAT-FINANCE-AUTH-UPLOAD-20261226`, to permit the later independent Finance reviewer test. Actual private Storage upload and download completed; the stored and downloaded PDF both matched the local SHA-256, 1,747 bytes. The authenticated period reconciliation Excel report downloaded and was opened as a valid 6-sheet XLSX. Daily date-range reports were empty for current dates (export correctly disabled for empty datasets). A subsequent filter to 2026-12-20 populated six existing synthetic UAT Ways with missing receipts; the 2-sheet XLSX was downloaded and opened, and the six-row PDF print preview rendered. The actual PDF download test represents document evidence, not a saved daily print PDF. Daily exports now explicitly label Wayplan/cashier work dates, not parcel registration dates. No live task was marked verified and no accounting entry was produced. The individual Finance pilot login, independent document sign-off, final field clearance, provider/merchant payout/commission chain, and full dashboard/collection-total function parity remain outstanding. Mandatory gate remains off. Production was not changed.


## Phase 4 — dashboard, collection reporting, documentary approval (2026-12-26)
These SQL definitions were recovered directly from the installed UAT migration history and are for isolated UAT only. Do not replay them against production or an already-migrated UAT database.
- `uat_finance_dashboard_collection_projection_v1` (06): restricted dashboard reconciliation and actual collection report by person / van, with unknown receipt count and null source amounts instead of fabricated balances.
- `uat_finance_overview_and_live_wayplan_source_projection_v1` (07): Finance Overview, paginated COD source, live Wayplan breakdown driven by cashier work-date receipts. COD principal is not earned revenue. Workforce wallet balances are unavailable until the wallet source is synchronized. The October historical production archive is deliberately not copied into training.
- `uat_documentary_pack_approval_alias_fix_v1` (09): fix ambiguous PL/pgSQL record/table alias in documentary submission and approval. Previous 08 rollback run after installation verified eight separate workstreams, document maker/checker, premature task verification denial, Super Admin self-document approval denial, trial-balance sequencing, independent pack submission/approval, and no actual ledger lock. Metadata simulation only; not actual staff acceptance.

06/07 rollback tests previously passed before and after installation, including an actual synthetic 44,000 MMK cashier receipt, missing-receipt distinction and role denials. 08 previously passed within an untouched September 2026 UAT documentary period with rollback. The earlier actual synthetic PDF upload/download remains pending independent evidence review. Existing task assignments and submitted evidence are preserved. The source tests are optional regression definitions, not an assignment to any real staff member; do not run staff acceptance or MFA setup on behalf of management.

### Settlement readiness
- Field: COD posting and role-scoped signatures work; final clearance still relies on commission and merchant downstream posting.
- Provider: canonical provider Way settlement, cash events, contract/custody checks are not yet synchronized; read-only reconciliation source is available.
- Merchant: batch and queue structures exist, but verified advance conversion, wallet ledger/accounts, and canonical payment finalization chain remain incomplete.
- Commission: rate master, event register, settlement view, workforce wallets and required source jobs are not present in isolated UAT. No earned amount may be inferred.

### Management-controlled activation
The existing Super Admin-only activation is available under Daily Finance Tasks & Reports. Training remains optional and unrestricted by the daily gate until Super Admin chooses a valid Myanmar business-day effective date, records the readiness acknowledgement, and confirms activation. No date is pre-approved or scheduled; do not enroll or assign anyone for MFA or staff acceptance. The Super Admin determines when employees are ready. Earlier training dates cannot create retrospective mandatory locks. This release is UAT-only; production deployment and final settlement certification are separate.
