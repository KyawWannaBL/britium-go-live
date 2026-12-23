const assert=require('node:assert/strict');
const fs=require('node:fs');const ts=require('typescript');
const ui=fs.readFileSync('src/pages/DashboardPage.tsx','utf8');
const sql=fs.readFileSync('supabase/migrations/20261122035000_dashboard_dual_settlement_reconciliation.sql','utf8');
const out=ts.transpileModule(ui,{fileName:'DashboardPage.tsx',reportDiagnostics:true,compilerOptions:{jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2020}});
assert.equal((out.diagnostics||[]).filter(x=>x.category===ts.DiagnosticCategory.Error).length,0,'Dashboard TSX must parse');
for(const key of ['data-dual-finance-settlement','COD Collection Records','COD Collections Settled','COD Collections Pending','Merchant Queue Records','Waiting Delivery','Waiting COD Remittance','Ready to Settle Merchant','Merchant Settled','Cross-ledger exception','Expected Customer Collections','Projected Merchant Payable','be_dashboard_settlement_reconciliation_v1']){
 assert.ok(ui.includes(key),'Missing dashboard label or handler: '+key);
}
assert.ok(sql.includes('auth.uid() is null')&&sql.includes('FINANCE_ROLE_REQUIRED'),'Restrict finance RPC by authentication and role');
assert.ok(sql.includes('revoke all on function')&&sql.includes('grant execute on function'),'Restrict RPC grants');
assert.ok(sql.includes('count(distinct upper(btrim(c.delivery_way_id)))'),'Count cross-ledger mismatches by distinct Way ID');
assert.ok(!/\b(update|delete from|insert into|truncate)\b/i.test(sql),'Finance dashboard RPC must be read-only');
console.log('Dual source finance dashboard regression PASS');

const evidenceMigration=fs.readFileSync('supabase/migrations/20261223150445_dashboard_cod_warehouse_evidence_reconciliation_readonly.sql','utf8');
for(const marker of ['Awaiting Initial Receipt','Distinct Way IDs','w.received_rows','w.awaiting_initial_receipt','w.duplicate_way_rows','w.missing_way_id_rows','Download COD exception CSV','Download dispatch evidence CSV','settlement_reference_present','not a physical stock count']){
 assert.ok(ui.includes(marker),'Missing reconciliation evidence control: '+marker);
}
assert.ok(!ui.includes('Number(w.inbound)+Number(w.awaiting_return_scan)'),'Overlapping cumulative receipt/return milestones cannot be summed');
for(const marker of ['cross_ledger_cases','COD_AMOUNT_MISMATCH_RECORDED_EXCESS','COD_AMOUNT_MISMATCH_RECORDED_SHORT','STATUS_CONFLICT','SETTLEMENT_SHORT_OR_MISSING','received_rows','awaiting_initial_receipt','duplicate_way_rows','delivered_dispatch_evidence_review','FINANCE_ROLE_REQUIRED','AUTH_REQUIRED']){
 assert.ok(evidenceMigration.includes(marker),'Missing read-only reconciliation source: '+marker);
}
assert.ok(!/\b(update|delete\s+from|insert\s+into|truncate|drop\s+table)\b/i.test(evidenceMigration),'Evidence reporting must not write parcel, scan or payment records');
console.log('Dashboard COD exception/warehouse evidence regression PASS');
