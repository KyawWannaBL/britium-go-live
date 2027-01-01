import assert from 'node:assert/strict';
import {inventoryGroups,categoryOf,inventoryGroup,inventoryPending,inventoryBlocksDispatch,summarizeInventory} from '../src/lib/warehouseInventory.ts';
const rows=[
{inventory_category:'INBOUND_READY',inventory_pending_for_wayplan:true,inventory_custody:'LAST_PHYSICAL_SCAN_WAREHOUSE'},
{inventory_category:'RETURN_REPLAN',inventory_pending_for_wayplan:true,inventory_custody:'LAST_PHYSICAL_SCAN_WAREHOUSE'},
{inventory_category:'REPORTED_DELIVERED',inventory_pending_for_wayplan:true,inventory_custody:'REQUIRES_VERIFICATION'},
{inventory_category:'REPORTED_RTO',inventory_pending_for_wayplan:false,inventory_custody:'REQUIRES_VERIFICATION'},
{inventory_category:'RECONCILIATION_REQUIRED',inventory_pending_for_wayplan:true,inventory_custody:'REQUIRES_VERIFICATION'},
{inventory_category:'DISPATCH_REQUIRED',inventory_pending_for_wayplan:false,inventory_custody:'LAST_PHYSICAL_SCAN_WAREHOUSE'},
{inventory_category:'RTO',inventory_pending_for_wayplan:false,inventory_custody:'LAST_PHYSICAL_SCAN_WAREHOUSE'}
];
assert.equal(inventoryGroup(rows[0]),'INBOUND');
assert.equal(inventoryPending(rows[2]),false);
assert.equal(inventoryPending(rows[4]),false);
assert.equal(inventoryBlocksDispatch(rows[2]),true);
assert.equal(inventoryBlocksDispatch(rows[5]),false);
const s=summarizeInventory(rows);
assert.equal(s.total,7);assert.equal(s.pending,2);assert.equal(s.warehouse,4);assert.equal(s.verification,3);
assert.equal(Object.values(s.groups).reduce((a,b)=>a+b,0),s.total);
console.log('PASS — mutually exclusive categorized totals, provider and stale exclusions, dispatch gate, custody count');
