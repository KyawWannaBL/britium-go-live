// @ts-nocheck
import React, { useEffect, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { normalizeRole } from "@/lib/portalRegistry";

const ALERT_ROLES = new Set([
  "branch-manager","warehouse","warehouse-staff","sorter","dispatch",
  "supervisor","operations","operations-admin","operation-manager","admin","superadmin","super-admin"
]);

export default function WarehousePendingGlobalAlert(){
  const { profile }=useAuth();
  const role=normalizeRole(profile?.role);
  const enabled=ALERT_ROLES.has(role);
  const [summary,setSummary]=useState<any>(null);

  useEffect(()=>{
    if(!enabled){setSummary(null);return;}
    let alive=true;
    const load=async()=>{
      try {
        const {data,error}=await (supabase as any).rpc("be_warehouse_inventory_snapshot_v1",{p_summary_only:true});
        if(!alive||error||data?.ok!==true||!data?.inventory_stats) return;
        setSummary(data.inventory_stats);
      } catch {
        // Keep the last known overdue alert visible during a connection failure.
      }
    };
    void load();
    const timer=window.setInterval(()=>void load(),60000);
    return ()=>{alive=false;window.clearInterval(timer);};
  },[enabled]);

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
    <span className="text-xs font-bold underline">Open Warehouse</span>
  </Link>;
}
