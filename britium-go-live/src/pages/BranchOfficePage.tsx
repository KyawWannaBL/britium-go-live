// @ts-nocheck
import WorkspaceSections from "@/components/WorkspaceSections";
import { useEffect, useMemo, useState } from "react";
import {Link} from 'react-router-dom';
import { Building2, RefreshCw, Search, FileEdit, Package, Users, WalletCards, Bike, Car, UserCheck, Banknote, FileText } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import BranchControlWorkbench from '@/components/BranchControlWorkbench';
import ParcelPhotoGallery, { ParcelPhotoTabs } from "@/components/parcel/ParcelPhotoGallery";
import BranchHQIntakeWorkbench from '@/components/BranchHQIntakeWorkbench';
import {normalizeRole} from '@/lib/portalRegistry';

const money=(v:any)=>Number(v||0).toLocaleString()+" MMK";

export default function BranchOfficePage(){
  const {profile}=useAuth();
  const enterprise=['superadmin','super-admin','app-owner','sys'].includes(normalizeRole(profile?.role));
  const hasBranchWorkspaces=enterprise||['branch-manager','branch-admin'].includes(normalizeRole(profile?.role));
  const hqIntake=enterprise||['operation-manager','operations-manager'].includes(normalizeRole(profile?.role));
  const fixedBranch=hqIntake?'':String(profile?.branch_code||"").trim().toUpperCase();
  const hasIntake=hqIntake||['branch-manager','branch-admin','branch-office','branch-staff'].includes(normalizeRole(profile?.role));
  const [branch,setBranch]=useState(fixedBranch);
  const [viewingPhotos,setViewingPhotos]=useState(false);
  const [data,setData]=useState<any>({summary:{},branches:[],staff:[],shipments:[],amendments:[]});
  const [loading,setLoading]=useState(false);
  const [message,setMessage]=useState("");
  const [search,setSearch]=useState("");
  const [request,setRequest]=useState({request_type:"DATA_CORRECTION",target_id:"",remarks:""});

  async function load(){
    setLoading(true);setMessage("");
    const {data,error}=await (supabase as any).rpc("be_branch_office_snapshot",{p_branch_code:(fixedBranch||branch)||null,p_limit:500});
    if(error||data?.ok===false){setMessage(error?.message||data?.code||"Branch Office backend unavailable.");setLoading(false);return;}
    setData(data||{});setLoading(false);
  }

  useEffect(()=>{void load()},[fixedBranch,branch]);

  async function submitAmendment(){
    if(!request.target_id.trim()||!request.remarks.trim())return setMessage("Target reference and remarks are required.");
    const {data,error}=await (supabase as any).rpc("be_branch_amendment_request",{p_payload:{
      branch_code:fixedBranch||branch||null,
      request_type:request.request_type,
      target_id:request.target_id.trim(),
      remarks:request.remarks.trim(),
      requested_by_role:profile?.role||"branch_office"
    }});
    if(error||data?.ok===false)return setMessage(error?.message||data?.error||"Amendment request failed.");
    setMessage("Amendment request submitted to Branch Admin / HQ approval workflow.");
    setRequest({request_type:"DATA_CORRECTION",target_id:"",remarks:""});await load();
  }

  const branches=Array.isArray(data?.branches)?data.branches:[];
  const staff=Array.isArray(data?.staff)?data.staff:[];
  const shipments=Array.isArray(data?.shipments)?data.shipments:[];
  const amendments=Array.isArray(data?.amendments)?data.amendments:[];
  const q=search.trim().toLowerCase();
  const filtered=useMemo(()=>!q?shipments:shipments.filter((r:any)=>JSON.stringify(r).toLowerCase().includes(q)),[shipments,q]);
  const s=data?.summary||{};

  return <div className="be-operations-page space-y-4 text-[#eef8ff]">
    <header className="rounded-xl border border-[#1a3a5c] bg-[#0b2236] p-4">
      <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
        <div><h1 className="be-workflow-title">Branch Operations Dashboard</h1><p className="mt-1 text-sm text-[#a8c3d6]">Shipments, intake and amendment requests · {fixedBranch || branch || "All branches"}</p></div>
        <div className="be-operations-actions">{!fixedBranch&&<select aria-label="Branch to view" value={branch} onChange={e=>setBranch(e.target.value)} className="h-11 rounded-xl border border-[#1a3a5c] bg-[#061524] px-3"><option value="">All Branches</option>{branches.map((b:any)=><option key={b.branch_code} value={b.branch_code}>{b.branch_code} · {b.branch_name||b.name||""}</option>)}</select>}<button onClick={()=>void load()} className="flex h-11 items-center gap-2 rounded-xl border border-[#1a3a5c] bg-[#061524] px-4 font-black"><RefreshCw size={16} className={loading?"animate-spin":""}/>Refresh</button></div>
      </div>
      {message&&<div role="status" className="mt-3 rounded-xl border border-[#1a3a5c] bg-[#061524] p-3 text-sm font-bold text-[#f6b84b]">{message}</div>}
    </header>

    <ParcelPhotoTabs label="Branch Operations" viewingPhotos={viewingPhotos} onChange={setViewingPhotos} />
    {viewingPhotos && <ParcelPhotoGallery key={fixedBranch||branch} branchCode={fixedBranch||branch||undefined} />}
    <div hidden={viewingPhotos} className={viewingPhotos?"hidden":"space-y-5"}>
    <WorkspaceSections label="Branch Office sections" sections={[
      ["branch-shipments", "Shipments"],
      ...(hasIntake ? [["branch-intake", "Branch intake"]] : []),
      ...(hasBranchWorkspaces ? [["branch-team-workspaces", "Team workspaces"], ["branch-controls", "Branch controls"]] : []),
      ["branch-amendment-request", "Request amendment"],
      ["branch-amendment-history", "Amendment history"],
    ]} />
    <section className="be-dashboard-metrics" aria-label="Branch snapshot">
      {[
        ["Branch",fixedBranch||branch||"ALL",Building2],
        ["Staff",s.staff||staff.length,Users],
        ["Shipments",s.shipments||shipments.length,Package],
        ["Pending",s.pending_shipments||0,Package],
        ["COD Exposure",money(s.cod_total),WalletCards]
      ].map(([l,v,I]:any)=><div key={l} className="rounded-2xl border border-[#1a3a5c] bg-[#0b2236] p-4"><div className="flex justify-between text-[10px] font-black uppercase text-[#8fb2c9]"><span>{l}</span><I size={16} className="text-[#38bdf8]"/></div><div className="mt-2 text-xl font-black">{v}</div></div>)}
    </section>
    {hasBranchWorkspaces&&
      <section id="branch-team-workspaces" tabIndex={-1} className="be-operations-target rounded-xl border border-[#1a3a5c] bg-[#0b2236] p-5">
        <h2 className="mb-3 text-lg font-bold text-[#f6b84b]">Branch team & account workspaces</h2>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-6">
          {[
            ...(enterprise?[{name:'HQ Data Entry V2',path:'/data-entry',icon:FileText}]:[]),
            {name:'Riders',path:'/branch-team/riders',icon:Bike},
            {name:'Drivers',path:'/branch-team/drivers',icon:Car},
            {name:'Helpers',path:'/branch-team/helpers',icon:Users},
            {name:'Accounts',path:'/branch-team/accounts',icon:UserCheck},
            {name:'Branch Finance',path:'/branch-team/finance',icon:Banknote}
          ].map(item=><Link key={item.path} to={item.path} className="flex items-center gap-2 rounded-xl border border-[#365674] bg-[#061524] p-4 text-sm font-bold hover:border-[#f6b84b]">
            <item.icon size={18} className="text-[#f6b84b]"/>{item.name}
          </Link>)}
        </div>
      </section>}
    {hasIntake&&<section id="branch-intake" tabIndex={-1} className="be-operations-target">
      <BranchHQIntakeWorkbench branch={fixedBranch||branch} isHeadOffice={hqIntake}/>
    </section>}
    {hasBranchWorkspaces&&<section id="branch-controls" tabIndex={-1} className="be-operations-target">
      <BranchControlWorkbench branch={fixedBranch||branch}/>
    </section>}


    <section className="be-operations-grid grid items-start gap-4 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,.75fr)]">
      <div id="branch-shipments" tabIndex={-1} className="be-operations-target rounded-xl border border-[#1a3a5c] bg-[#0b2236] p-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between"><div><h2 className="be-workflow-subtitle">Live Branch Shipments</h2><p className="text-xs text-slate-300">{filtered.length} of {shipments.length} shipments</p></div><div className="relative"><Search size={15} className="absolute left-3 top-3 text-[#6f91aa]"/><input type="search" aria-label="Search branch shipments" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search Way ID, recipient, township, status..." className="h-10 w-full min-w-0 rounded-xl border border-[#1a3a5c] bg-[#061524] pl-9 pr-3"/></div></div>
        <div className="be-operations-scroll mt-3" tabIndex={0} role="region" aria-label="Branch shipment results"><table className="w-full min-w-[860px] text-left text-xs"><thead className="sticky top-0 bg-[#061524] text-[#8fb2c9]"><tr><th className="p-3">Branch</th><th>Way ID</th><th>Recipient</th><th>Township</th><th>Status</th><th>COD</th></tr></thead><tbody>{filtered.map((r:any)=><tr key={r.id||r.delivery_way_id||r.waybill_no} className="border-t border-[#1a3a5c]/60"><td className="p-3">{r.branch_code||"-"}</td><td className="font-mono text-[#38bdf8]">{r.delivery_way_id||r.waybill_no||r.tracking_no||"-"}</td><td>{r.recipient_name||r.receiver_name||"-"}</td><td>{r.township||r.destination_township||"-"}</td><td>{r.shipment_status||r.status||"-"}</td><td>{money(r.cod_amount)}</td></tr>)}</tbody></table>{!filtered.length&&<div className="p-10 text-center text-[#6f91aa]">{q ? "No shipments match this search." : "No branch shipments found."}</div>}</div>
      </div>

      <div className="space-y-5">
        <div id="branch-amendment-request" tabIndex={-1} className="be-operations-target rounded-xl border border-[#1a3a5c] bg-[#0b2236] p-5"><h2 className="flex items-center gap-2 font-black"><FileEdit size={17} className="text-[#f6b84b]"/>Request Amendment</h2><div className="mt-4 space-y-3"><select aria-label="Amendment type" value={request.request_type} onChange={e=>setRequest({...request,request_type:e.target.value})} className="h-11 w-full rounded-xl border border-[#1a3a5c] bg-[#061524] px-3"><option value="DATA_CORRECTION">Data Correction</option><option value="FINANCE_CORRECTION">Finance Correction</option><option value="STATUS_CORRECTION">Status Correction</option><option value="OTHER">Other</option></select><input aria-label="Way ID or record reference" value={request.target_id} onChange={e=>setRequest({...request,target_id:e.target.value})} placeholder="Way ID / record reference" className="h-11 w-full rounded-xl border border-[#1a3a5c] bg-[#061524] px-3"/><textarea aria-label="Reason or requested change" value={request.remarks} onChange={e=>setRequest({...request,remarks:e.target.value})} placeholder="Reason / requested change" className="min-h-28 w-full rounded-xl border border-[#1a3a5c] bg-[#061524] p-3"/><button onClick={()=>void submitAmendment()} className="h-11 w-full rounded-xl bg-[#f6b84b] font-black text-[#061524]">Submit for Approval</button></div></div>
        <div id="branch-amendment-history" tabIndex={-1} className="be-operations-target rounded-xl border border-[#1a3a5c] bg-[#0b2236] p-5"><div className="flex items-center justify-between"><h2 className="font-black">My Branch Amendments</h2><span className="rounded-full bg-amber-500/10 px-3 py-1 text-xs font-black text-amber-300">{s.pending_amendments||0} pending</span></div><div className="mt-4 max-h-[320px] space-y-2 overflow-auto">{amendments.map((a:any)=><div key={a.id} className="rounded-xl bg-[#061524] p-3 text-xs"><div className="font-mono text-[#38bdf8]">{a.target_id||a.request_no||"-"}</div><div className="mt-1 text-[#8fb2c9]">{a.request_type||"AMENDMENT"} · {a.approval_status||a.status||"PENDING"}</div><div className="mt-1">{a.remarks||a.reason||"-"}</div></div>)}{!amendments.length&&<div className="p-5 text-center text-[#6f91aa]">No amendment requests.</div>}</div></div>
      </div>
    </section>
    </div>
  </div>;
}
