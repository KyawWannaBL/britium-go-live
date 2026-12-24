# Way ID merchant grouping — draft safety design

**Status: not release-ready.** Non-mutating grouping planner and presentation-only
YES/NO dialog. No production table, allocator, receipt flow, issue path or financial
record is changed by this draft. Do not mount the dialog until the atomic
server-side finalizer is implemented and accepted in an isolated UAT environment.

## User-visible rule

Retain a daily global four-digit serial across original merchant codes, with the
option to group eligible Ways before finalization. Group order is determined by
first existing serial, and within one merchant preserve original save order.
NO is unchanged. Protect issued, printed, scanned, dispatched, settled, other
externally referenced and unauthorized records. A blocked gap cannot be silently
closed by using a protected or reserved serial.

Synthetic acceptance case: nine MMA rows, eight KSC rows, then another seventeen
MMA rows. Expect twenty-six MMA rows numbered 0001–0026 and eight KSC rows
numbered 0027–0034. All stable registration keys and merchant codes survive.

Run: `node --test tests/wayid-grouping/merchantGroupingPlan.test.mjs` from the enterprise app
working directory.

## Release blocker and remaining implementation

The current registration pipeline allocates canonical IDs at save time. They
are already referenced by address history, pickup verification, warehouse
receipt activity, finance projections and audit records. A previously scanned
Way must never be renamed just because its printable waybill has not been
generated. Even an unprinted ID can be referenced by immutable evidence. Do not
run bulk UPDATEs or disable guards. The current UAT branch also predates some
production allocation logic; schema parity must be established before validating
the entire transaction.

Pending decision: move optional grouping to a pre-receipt finalization stage
where the provisional registration identity is not a published Way ID, or retain
existing IDs and group only print order. If the former is chosen, introduce
durable stable registration identity, authenticate and scope the complete
candidate set server-side, reserve fixed and historical serials, serialize final
allocation by day, refuse changes after any operational/financial binding,
record versioned audit mapping, and validate the selected rows again before
generation. A preview or a pure helper is not a finalization API.

Required acceptance: two staff interleaved saves; simultaneous finalization;
no/yes/cancel; mixed merchant upload; existing scan/print and finance controls;
immutable issued IDs and all value/lineage invariants; rejected/duplicate/stale
requests and retries; actual UAT waybill and scan; audited rollback and production
readiness. No release until all pass.
