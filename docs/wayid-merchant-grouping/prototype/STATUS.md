# Prospective Way ID staging: isolated PostgreSQL prototype

Status: draft, **not for production**. The new group reservation function is append-only. It never changes an existing Way ID or financial amount. It stages registrations under pickup/parcel sequence and employee identity; YES orders by first-seen actual merchant and NO retains stage order. It reserves the next available daily contiguous range in the same allocator lock namespace, using the existing global daily high-water mark. Standard save owns the financial calculation. A failed save retains the already reserved Way ID so retry cannot create a second ID.

## Fixture verification

A disposable empty Supabase development branch was used to compile the staging prototype and execute transaction-level fixtures. The test script asserts:
- 34 staged rows allocate no final identifiers and write no financial records;
- two encoder identities interleave 9, 8, and 17 rows;
- YES assigns 26 MMA then 8 KSC;
- NO retains chronological order, starting after an existing reserved suffix;
- all 34 mocked legacy save commits preserve the expected amounts;
- stale preview, protected prior IDs, previous receipt and financial values, unauthorized territory, failed save rollback, direct insert bypass and idempotent retry;
- all fixture data rolled back and feature config default false.

The fixture save routine is deliberately a mock, NOT the actual Britium save RPC. Do not represent these as integrated UAT or production readiness. The application baseline failed to migrate into the clean branch; the shared UAT branch lacks current production allocator and photo-capture logic. Both facts block production release.

## Integration remaining

1. Repair/reconstruct the real application schema on a fresh no-data UAT branch. Confirm exact schema/function signatures and current production migration parity.
2. Cutover prospective pickups only; before capture reserve a separate immutable TQR reference (pickup identity + parcel sequence) rather than an official D ID. Keep the existing photo capture UUID, proof path, hash, QR identity and custody evidence unchanged. Existing canonical capture reservations and published IDs remain excluded. Update all current Rider capture paths and location registry handling; test physical label and scanner compatibility.
3. Wire Save / Save All / restore / cross-staff daily grid to stage new managed pickups; expose stage ownership and status. Finalized and pre-cutover parcels retain existing save path. Stage input is preliminary, not a final financial save.
4. Integrate the supplied draft staging panel with the page; prompt YES/NO before physical receiving and generation. Server review uses a snapshot token. The panel commits one reservation at a time, permits safe resume, and must handle concurrent edits and partial failure. Add a controlled reserved-draft correction process, without changing the reserved identity or merchant.
5. Test full actual legacy canonical save and finance projection, photo capture, location migration, invoice/receipt and print scans with synthetic records in the parity branch. Ensure concurrent allocations serialize, all alternate direct registration/receiving paths respect cutover, no existing data is rekeyed, and no unintended finance controls change. Build and independently verify production-like UI.
6. Apply only additive migration after acceptance; deploy application with disabled cutover, verify both old and new paths, then activate future-pickup configuration under controlled release. Rollback must preserve all allocated IDs and existing registrations; never delete reservations.

The prototype SQL is deliberately under docs rather than the automatic migration directory, and the UI is unmounted. Do not merge as a complete fix.

## Additional production-catalog review — 25 December 2026

Read-only migration-history comparison: production 673 entries, shared UAT 88 entries, only 24 version IDs in common (649 production versions not recorded on UAT). This is version-history divergence, not proof that every missing migration's objects are absent. The 16-component readiness audit (`preflight.sql`) finds all 16 production dependencies and only 10 on shared UAT; it is missing the current merchant/global allocator, immutable lookup, proof reference, the photo queue RPC/table, and retired-registration history. Do not rebase the shared staff-training UAT to repair this. Use a new isolated no-data database based on a trusted current schema-only baseline, then compare RPC definitions, indexes, constraints, triggers and RLS before generating fixtures.

`capture-integration.sql` is a new **unexecuted, draft-only** companion to the prototype. The two guarded replacements each match exactly one location in the current production catalog. It preserves existing canonical IDs, makes prospectively enrolled captures use stable TQR references, prevents premature ID allocation through the existing private allocator, preserves enrolment after cutover is paused, and refuses inconsistent actual-merchant/capture states. Production pickup ID uniqueness and photo slot/hash/Way ID uniqueness were reviewed. It does not rewrite old records. No production or shared UAT DDL was applied. The source adaptation has not yet been compiled or exercised in the real schema, and rider display, provisional location linkage, Save/Save All wiring, and full scanner/finance UAT remain outstanding. Do not ship either SQL file as an automatic migration. Existing 10 pure planner unit tests continue to pass.
