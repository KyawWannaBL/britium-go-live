// @ts-nocheck
import React, { useEffect, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { Link, useLocation } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { normalizeRole } from "@/lib/portalRegistry";
import { warehouseInventorySummaryEvent } from "@/lib/warehouseInventory";

const ALERT_ROLES = new Set([
  "branch-manager","warehouse","warehouse-staff","sorter","dispatch",
  "supervisor","operations","operations-admin","operation-manager","admin","superadmin","super-admin"
]);

export default function WarehousePendingGlobalAlert(){
  const { profile }=useAuth();
  const role=normalizeRole(profile?.role);
  const enabled=ALERT_ROLES.has(role);
  const [summary,setSummary]=useState<any>(null);
  const [current,setCurrent]=useState(false);
  const {pathname}=useLocation();
  const localSource=pathname==="/warehouse-pending"?"pending":(pathname==="/warehouse"||pathname==="/warehouse-operations")?"warehouse":null;

  useEffect(()=>{
    if(!enabled){setSummary(null);setCurrent(false);return;}
    let alive=true,busy=false;
    setCurrent(false);
    if(localSource){
      const onPageInventory=(event:any)=>{
        if(!alive||event.detail?.source!==localSource)return;
        if(!event.detail?.stats){setCurrent(false);return;}
        setSummary(event.detail.stats);setCurrent(true);
      };
      window.addEventListener?.(warehouseInventorySummaryEvent,onPageInventory);
      return ()=>{alive=false;window.removeEventListener?.(warehouseInventorySummaryEvent,onPageInventory);};
    }
    const load=async()=>{
      if(busy||(typeof document!=="undefined"&&document.visibilityState!=="visible"))return;
      busy=true;
      try {
        const {data,error}=await (supabase as any).rpc("be_warehouse_inventory_snapshot_v1",{p_summary_only:true});
        if(!alive)return;
        if(error||data?.ok!==true||data?.inventory_build!=="EVIDENCE_BASED_WAREHOUSE_INVENTORY_V1"||!data?.inventory_stats){setCurrent(false);return;}
        setSummary(data.inventory_stats);setCurrent(true);
      } catch {
        if(alive)setCurrent(false);
      } finally {busy=false;}
    };
    // Defer the costly global read so it doesn't compete with page startup.
    // Warehouse pages still publish their own current inventory immediately.
    // Poll less frequently off the warehouse routes and never while hidden.
    const initialTimer=window.setTimeout(()=>void load(),12000);
    const timer=window.setInterval(()=>void load(),120000);
    return ()=>{alive=false;window.clearTimeout(initialTimer);window.clearInterval(timer);};
  },[enabled,localSource]);

  const overdue=Number(summary?.overdue_pending||0);
  const reconcile=Number(summary?.reconciliation_required||0);
  if(!enabled||!summary||(!overdue&&!reconcile)) return null;

  return <Link
    to={reconcile?"/warehouse":"/warehouse-pending"}
    className="flex shrink-0 items-center justify-between gap-3 border-b border-red-500 bg-red-950 px-5 py-2.5 text-red-100 shadow-lg"
    title="Open Warehouse Inventory"
  >
    <span className="flex items-center gap-2 text-sm font-black">
      <AlertTriangle className="h-5 w-5 text-red-300"/>
      WAREHOUSE ALERT: {overdue} overdue pending · {reconcile} inventory reconciliation required
    </span>
    <span className="text-xs font-bold underline">{current?"Open Warehouse":"Last verified • open Warehouse"}</span>
  </Link>;
}
