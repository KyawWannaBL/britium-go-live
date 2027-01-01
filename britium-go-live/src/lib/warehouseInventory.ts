// Inventory labels and grouping for the server's mutually exclusive evidence-based classes.
export const inventoryGroups = [
  ["PENDING_INBOUND","Awaiting inbound / pending"],["INBOUND","Inbound / in warehouse"],
  ["RETURN_REPLAN","Return / replan"],["IN_WAYPLAN","Wayplan / supervisor"],
  ["DISPATCH_REQUIRED","Dispatch scan required"],["DISPATCHED","Dispatched / field"],
  ["AWAITING_RETURN_SCAN","Awaiting physical return"],["SCHEDULED_HOLD","Scheduled hold"],
  ["RTO","RTO (system recorded)"],["MERCHANT_RETURN","Merchant return / RTO handover"],
  ["DELIVERED","Delivered (system recorded)"],["REPORTED_DELIVERED","Provider reported delivered"],
  ["REPORTED_RTO","Provider reported RTO"],["REPORTED_HANDOVER","Provider reported handover"],
  ["EXTERNAL_HANDOVER","Handed over externally"],["RECONCILIATION_REQUIRED","Inventory reconciliation required"],
  ["OTHER_BRANCH","Other branch custody"],["WAREHOUSE_EXCEPTION","Warehouse exception"],["CANCELLED","Cancelled"],["OTHER","Unclassified / review"],
] as const;
export const labelByCategory: Record<string,string> = {
  PENDING_INBOUND:"Pending inbound", INBOUND_READY:"Inbound ready", INBOUND_RECEIVED:"Inbound received",
  RETURN_REPLAN:"Return / replan", IN_WAYPLAN:"Wayplan / supervisor", DISPATCH_REQUIRED:"Dispatch scan required",
  DISPATCHED:"Dispatched / field", AWAITING_RETURN_SCAN:"Awaiting physical return", SCHEDULED_HOLD:"Scheduled hold",
  RTO:"RTO (system recorded)", MERCHANT_RETURNED:"Merchant return confirmed", MERCHANT_RETURN_IN_TRANSIT:"Merchant return in transit",
  DELIVERED:"Delivered (system recorded)", REPORTED_DELIVERED:"Provider reported delivered", REPORTED_RTO:"Provider reported RTO",
  REPORTED_HANDOVER:"Provider reported handover", EXTERNAL_HANDOVER:"Physical external handover",
  RECONCILIATION_REQUIRED:"Inventory reconciliation required", OTHER_BRANCH:"Other branch custody",
  WAREHOUSE_EXCEPTION:"Warehouse exception", CANCELLED:"Cancelled",
};
export const custodyLabels: Record<string,string> = {
  LAST_PHYSICAL_SCAN_WAREHOUSE:"Last physical scan at warehouse",
  REQUIRES_VERIFICATION:"Custody / outcome verification required",
  OUTSIDE_OR_DISPATCHED:"Outside warehouse / dispatched",
  NOT_RECEIVED:"No receipt recorded",
};
export function categoryOf(row:any):string { return String(row?.inventory_category||""); }
export function categoryLabel(row:any):string { return labelByCategory[categoryOf(row)]||"Classification unavailable"; }
export function inventoryGroup(row:any):string {
  const c=categoryOf(row);
  if(c==="INBOUND_READY"||c==="INBOUND_RECEIVED") return "INBOUND";
  if(c==="MERCHANT_RETURNED"||c==="MERCHANT_RETURN_IN_TRANSIT") return "MERCHANT_RETURN";
  return inventoryGroups.some(([k])=>k===c)?c:"OTHER";
}
export function inventoryPending(row:any):boolean {
  return row?.inventory_pending_for_wayplan===true &&
    ["INBOUND_READY","INBOUND_RECEIVED","RETURN_REPLAN"].includes(categoryOf(row));
}
export function inventoryBlocksDispatch(row:any):boolean {
  return ["DELIVERED","RTO","REPORTED_DELIVERED","REPORTED_RTO","REPORTED_HANDOVER","EXTERNAL_HANDOVER",
    "MERCHANT_RETURNED","MERCHANT_RETURN_IN_TRANSIT","CANCELLED","OTHER_BRANCH","RECONCILIATION_REQUIRED"].includes(categoryOf(row));
}
export function summarizeInventory(rows:any[]) {
  const groups:Record<string,number>={};
  for(const r of rows){const key=inventoryGroup(r);groups[key]=(groups[key]||0)+1;}
  return {total:rows.length,groups,
    warehouse:rows.filter(r=>r.inventory_custody==="LAST_PHYSICAL_SCAN_WAREHOUSE").length,
    verification:rows.filter(r=>r.inventory_custody==="REQUIRES_VERIFICATION").length,
    pending:rows.filter(inventoryPending).length};
}

// The legacy handoff shortcut must not override the canonical inventory gate.
export function inventoryReadyForHandoff(row:any):boolean {
  if(!inventoryPending(row) || row?.warehouse_scan_status!=="RECEIVED") return false;
  const stage=String(row.dispatch_workflow_stage||"").toUpperCase();
  if(["SCHEDULED_HOLD","AWAITING_RETURN_SCAN","RTO_AWAITING_RETURN_SCAN","RTO"].includes(stage)) return false;
  return !row.scheduled_return_pending && (stage==="RETURNED_WAITING_REPLAN" || !(row.return_scan_required || row.field_exception_pending));
}
export function inventoryProgress(row:any):string {
  const category=categoryOf(row);
  const legacy:Record<string,string>={
    PENDING_INBOUND:"PENDING",INBOUND_READY:"READY_FOR_WAYPLAN",INBOUND_RECEIVED:"READY_FOR_WAYPLAN",
    IN_WAYPLAN:"WAITING_SUPERVISOR",DISPATCH_REQUIRED:"DISPATCH_SCAN_REQUIRED",DISPATCHED:"DISPATCH_SCANNED",
    RETURN_REPLAN:"RETURNED_WAITING_REPLAN",
  };
  return legacy[category]||category||"OTHER";
}

// A legacy lifecycle response or partial result must never masquerade as live inventory.
export function assertLiveInventorySnapshot(data:any):void {
  if(data?.ok!==true || data.inventory_build!=="EVIDENCE_BASED_WAREHOUSE_INVENTORY_V1" ||
    !Array.isArray(data.rows) || !data.inventory_stats || !Number.isFinite(Date.parse(String(data.inventory_as_of||""))))
    throw new Error("Current inventory classification unavailable — reload the portal and refresh");
  const ids=new Set(data.rows.map((r:any)=>String(r.inventory_canonical_way_id||"").trim().toUpperCase()));
  if(ids.has("") || ids.size!==data.rows.length || Number(data.inventory_stats.total)!==data.rows.length ||
    Number(data.inventory_stats.pending_for_wayplan)!==data.rows.filter(inventoryPending).length)
    throw new Error("Inventory snapshot is incomplete — refresh before using the list");
}

// Share the already-validated page snapshot with the global alert. An event is
// scoped to the currently mounted page; no data survives a different login.
export const warehouseInventorySummaryEvent="be:warehouse-inventory-summary-v1";
export function publishInventorySummary(source:"warehouse"|"pending",data:any|null):void {
  if(typeof window==="undefined"||typeof CustomEvent==="undefined")return;
  window.dispatchEvent(new CustomEvent(warehouseInventorySummaryEvent,{detail:{source,stats:data?.inventory_stats||null,asOf:data?.inventory_as_of||null}}));
}
