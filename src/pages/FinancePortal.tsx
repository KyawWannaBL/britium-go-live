// @ts-nocheck
// ─────────────────────────────────────────────────────────────────────────────
// FinancePortal.tsx — Production Finance Portal
// API: /api/v1/finance-portal/*   Role: finance / accountant
// ─────────────────────────────────────────────────────────────────────────────
import React, { useEffect, useState } from "react";
import RoyalFinanceClaimReview from "@/components/finance/RoyalFinanceClaimReview";
import { supabase } from "@/lib/supabaseClient";
import {
  useFinanceOverview,
  useCodReconciliation,
  useSettlements,
  useApproveSettlement,
  useRiderWallets,
  useVouchers,
} from "../hooks/useApi";
import { useAuth } from "../contexts/AuthContext";

type Tab = "royal-claim-review" | "overview" | "field-delivery" | "weight-reviews" | "cod-exceptions" | "cod" | "settlements" | "wallets" | "payouts" | "vouchers";

export default function FinancePortal() {
  const { user, logout } = useAuth();
  const [tab, setTab] = useState<Tab>("overview");
  const [weightReviewRows,setWeightReviewRows]=useState<any[]>([]);
  const [weightReviewError,setWeightReviewError]=useState("");
  const [weightReviewLoading,setWeightReviewLoading]=useState(false);
  const [weightReviewReasons,setWeightReviewReasons]=useState<Record<string,string>>({});
  const [weightReviewDeciding,setWeightReviewDeciding]=useState("");
  const [weightReviewSuccess,setWeightReviewSuccess]=useState("");
  const [codExceptions,setCodExceptions]=useState<any[]>([]);
  const [codExceptionsError,setCodExceptionsError]=useState("");
  const [codExceptionsLoading,setCodExceptionsLoading]=useState(false);
  const [codReviewNotes,setCodReviewNotes]=useState<Record<string,string>>({});
  const [codEvidenceRefs,setCodEvidenceRefs]=useState<Record<string,string>>({});
  const [codReviewBusy,setCodReviewBusy]=useState("");
  const [codReviewSuccess,setCodReviewSuccess]=useState("");
  const [codTransfers,setCodTransfers]=useState<Record<string,{rows:any[];total:number;bank_verified_count:number}>>({});
  const [codTransfersBusy,setCodTransfersBusy]=useState("");
  const [codTransfersError,setCodTransfersError]=useState<Record<string,string>>({});
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [fieldDate, setFieldDate] = useState(() => new Date().toISOString().slice(0,10));
  const [fieldWorker, setFieldWorker] = useState("");
  const [fieldDaily, setFieldDaily] = useState<any>({ summary: {}, rows: [] });
  const [fieldLoading, setFieldLoading] = useState(false);
  const [fieldError, setFieldError] = useState("");
  const [partyWallets, setPartyWallets] = useState<any>({ summary: {}, rows: [] });
  const [partyWalletLoading, setPartyWalletLoading] = useState(false);
  const [partyWalletError, setPartyWalletError] = useState("");
  const [partyType, setPartyType] = useState("");
  const [partySearch, setPartySearch] = useState("");
  const [payoutQueue, setPayoutQueue] = useState<any>({ summary: {}, rows: [] });
  const [payoutLoading, setPayoutLoading] = useState(false);
  const [payoutError, setPayoutError] = useState("");
  const [payoutSuccess, setPayoutSuccess] = useState("");
  const [payoutPartyType, setPayoutPartyType] = useState("");
  const [selectedWalletId, setSelectedWalletId] = useState("");
  const [selectedLedgerIds, setSelectedLedgerIds] = useState<string[]>([]);
  const [paymentReference, setPaymentReference] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("BANK_TRANSFER");
  const [paymentRecipient, setPaymentRecipient] = useState("");
  const [paymentNote, setPaymentNote] = useState("");
  const [payoutConfirming, setPayoutConfirming] = useState(false);

  const overview = useFinanceOverview();
  const cod = useCodReconciliation(dateFrom && dateTo ? { date_from: dateFrom, date_to: dateTo } : undefined);
  const settlements = useSettlements();
  const approveSettlement = useApproveSettlement();
  const wallets = useRiderWallets();
  const vouchers = useVouchers();

  const tabs: { id: Tab; label: string }[] = [
    { id: "overview", label: "💰 Overview" },
    { id: "royal-claim-review", label: "Royal Claim Review" },
    { id: "field-delivery", label: "🚚 Field Delivery Daily" },
    { id: "weight-reviews", label: "⚖️ Parcel Weight Reviews" },
    { id: "cod-exceptions", label: "🧾 COD Exceptions" },
    { id: "cod", label: "🔄 COD Reconciliation" },
    { id: "settlements", label: "📦 Settlements" },
    { id: "wallets", label: "👛 Settlement Wallets" },
    { id: "payouts", label: "💸 Payout Queue" },
    { id: "vouchers", label: "🧾 Vouchers" },
  ];

  async function loadFieldDaily() {
    setFieldLoading(true);
    setFieldError("");
    const { data, error } = await (supabase as any).rpc("be_finance_field_delivery_daily_v172", {
      p_work_date: fieldDate || null,
      p_worker_code: fieldWorker.trim() || null,
    });
    if (error) setFieldError(error.message);
    else if (data?.ok === false) setFieldError(data?.error || "Unable to load field delivery daily reconciliation.");
    else setFieldDaily(data || { summary: {}, rows: [] });
    setFieldLoading(false);
  }

  async function loadPayoutQueue() {
    setPayoutLoading(true);
    setPayoutError("");
    const { data, error } = await (supabase as any).rpc("be_party_wallet_payout_queue_v193", {
      p_party_type: payoutPartyType || null,
      p_limit: 2000,
    });
    if (error) setPayoutError(error.message);
    else if (data?.ok === false) setPayoutError(data?.error || "Unable to load payout queue.");
    else setPayoutQueue(data || { summary: {}, rows: [] });
    setPayoutLoading(false);
  }

  async function confirmPayout() {
    setPayoutError("");
    setPayoutSuccess("");
    const rows = Array.isArray(payoutQueue?.rows) ? payoutQueue.rows : [];
    const selectedRows = rows.filter((r: any) => selectedLedgerIds.includes(String(r.ledger_id)));
    const amount = selectedRows.reduce((sum: number, r: any) => sum + Number(r.amount || 0), 0);

    if (!selectedWalletId || selectedLedgerIds.length === 0) {
      setPayoutError("Select at least one eligible payout row.");
      return;
    }
    if (!paymentReference.trim() || !paymentMethod.trim() || !paymentRecipient.trim()) {
      setPayoutError("Payment reference, method and recipient are required.");
      return;
    }

    setPayoutConfirming(true);
    const { data, error } = await (supabase as any).rpc("be_party_wallet_confirm_payout_v193", {
      p_wallet_id: selectedWalletId,
      p_ledger_ids: selectedLedgerIds,
      p_payment_reference: paymentReference.trim(),
      p_payment_method: paymentMethod.trim(),
      p_recipient: paymentRecipient.trim(),
      p_paid_amount: amount,
      p_note: paymentNote.trim() || null,
    });
    if (error) setPayoutError(error.message);
    else if (data?.ok === false) setPayoutError(data?.error || "Payout confirmation failed.");
    else {
      setPayoutSuccess(`Payment confirmed: ${data?.payment_reference || paymentReference} — ${fmt(data?.amount || amount)}`);
      setSelectedWalletId("");
      setSelectedLedgerIds([]);
      setPaymentReference("");
      setPaymentRecipient("");
      setPaymentNote("");
      await Promise.all([loadPayoutQueue(), loadPartyWallets()]);
    }
    setPayoutConfirming(false);
  }

  function togglePayoutRow(row: any) {
    const walletId = String(row.wallet_id || "");
    const ledgerId = String(row.ledger_id || "");
    if (!walletId || !ledgerId) return;
    if (selectedWalletId && selectedWalletId !== walletId) {
      setSelectedWalletId(walletId);
      setSelectedLedgerIds([ledgerId]);
      setPaymentRecipient(String(row.party_name || row.party_key || ""));
      setPayoutSuccess("");
      return;
    }
    const exists = selectedLedgerIds.includes(ledgerId);
    const next = exists ? selectedLedgerIds.filter((id) => id !== ledgerId) : [...selectedLedgerIds, ledgerId];
    setSelectedWalletId(next.length ? walletId : "");
    setSelectedLedgerIds(next);
    if (!paymentRecipient && !exists) setPaymentRecipient(String(row.party_name || row.party_key || ""));
    setPayoutSuccess("");
  }

  async function loadPartyWallets() {
    setPartyWalletLoading(true);
    setPartyWalletError("");
    // Read-only wallet loading: never rebuild the entire wallet ledger when opening this tab.
    // Reconciliation is run by the existing controlled finance/commission workflows.
    const { data, error } = await (supabase as any).rpc("be_finance_party_wallet_center_v1", {
      p_party_type: partyType || null,
      p_search: partySearch.trim() || null,
      p_limit: 2000,
    });
    if (error) setPartyWalletError(error.message);
    else if (data?.ok === false) setPartyWalletError(data?.code || "Unable to load settlement wallets.");
    else setPartyWallets(data || { summary: {}, rows: [] });
    setPartyWalletLoading(false);
  }

  async function decideWeightReview(id:string,decision:"APPROVED"|"REJECTED"){
    const reason=(weightReviewReasons[id]||"").trim();
    if(reason.length<5){setWeightReviewError("Enter a review reason of at least five characters.");return;}
    if(!window.confirm(`${decision==="APPROVED"?"Approve":"Reject"} this weight-review request? This will NOT change parcel COD or settlement balances.`))return;
    setWeightReviewDeciding(id);setWeightReviewError("");setWeightReviewSuccess("");
    try{
      const {data,error}=await (supabase as any).rpc("be_finance_decide_field_weight_review_v1",{p_request_id:id,p_decision:decision,p_reason:reason});
      if(error||data?.ok!==true)throw new Error(error?.message||data?.error||"Decision could not be saved.");
      setWeightReviewSuccess(`${decision} recorded with an audit trail. Financial amounts remain unchanged.`);
      await loadWeightReviews();
    }catch(e:any){setWeightReviewError(e?.message||"Unable to save weight review decision.");}
    finally{setWeightReviewDeciding("");}
  }
  async function loadCodTransferEvidence(id:string){
    setCodTransfersBusy(id);setCodTransfersError(old=>({...old,[id]:""}));
    try{
      const {data,error}=await (supabase as any).rpc("be_finance_cod_exception_transfers_v1",{p_exception_id:id});
      if(error||data?.ok!==true)throw new Error(error?.message||data?.error||"Unable to load transfer evidence.");
      setCodTransfers(old=>({...old,[id]:{rows:Array.isArray(data.rows)?data.rows:[],total:Number(data.total||0),bank_verified_count:Number(data.bank_verified_count||0)}}));
    }catch(e:any){setCodTransfersError(old=>({...old,[id]:e?.message||"Evidence unavailable."}));}
    finally{setCodTransfersBusy("");}
  }
  async function loadCodExceptions(){
    setCodExceptionsLoading(true);setCodExceptionsError("");
    try{
      const {data,error}=await (supabase as any).rpc("be_finance_cod_collection_exceptions_v1");
      if(error||data?.ok!==true)throw new Error(error?.message||data?.error||"Cannot load COD exceptions.");
      setCodExceptions(Array.isArray(data.rows)?data.rows:[]);
    }catch(e:any){setCodExceptionsError(e?.message||"COD exceptions unavailable.");}
    finally{setCodExceptionsLoading(false);}
  }
  async function reviewCodException(id:string,action:"IN_REVIEW"|"REJECTED"|"RESOLVED"){
    const note=(codReviewNotes[id]||"").trim();
    const evidence=(codEvidenceRefs[id]||"").trim();
    if(note.length<8){setCodExceptionsError("Provide a review note of at least eight characters.");return;}
    if(!window.confirm(`Record ${action.replace(/_/g," ")}? No cash or COD will be changed.`))return;
    setCodReviewBusy(id);setCodExceptionsError("");setCodReviewSuccess("");
    try{
      const {data,error}=await (supabase as any).rpc("be_finance_review_cod_exception_v1",{
        p_id:id,p_action:action,p_note:note,p_evidence_reference:evidence||null
      });
      if(error||data?.ok!==true)throw new Error(error?.message||data?.error||"COD review failed.");
      setCodReviewSuccess(`Case marked ${data.status}. No cash or COD changed.`);
      await loadCodExceptions();
    }catch(e:any){setCodExceptionsError(e?.message||"Unable to save COD exception review.");}
    finally{setCodReviewBusy("");}
  }
  async function loadWeightReviews(){
    setWeightReviewLoading(true);setWeightReviewError("");
    try{
      const {data,error}=await (supabase as any).rpc("be_finance_field_weight_review_queue_v1");
      if(error||data?.ok!==true)throw new Error(error?.message||data?.error||"Unable to load weight correction queue.");
      setWeightReviewRows(Array.isArray(data.rows)?data.rows:[]);
    }catch(e:any){setWeightReviewError(e?.message||"Weight review queue unavailable.");}finally{setWeightReviewLoading(false);}
  }
  useEffect(() => {
    if (tab === "weight-reviews") void loadWeightReviews();
    if (tab === "cod-exceptions") void loadCodExceptions();
    if (tab === "field-delivery") void loadFieldDaily();
    if (tab === "wallets") void loadPartyWallets();
    if (tab === "payouts") void loadPayoutQueue();
  }, [tab]);

  return (
    <div style={S.page}>
      <header style={S.header}>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <span style={S.headerTitle}>💰 Finance Portal</span>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <span style={S.userBadge}>{user?.full_name || user?.email}</span>
          <button onClick={logout} style={S.logoutBtn}>Sign Out</button>
        </div>
      </header>

      <nav style={S.tabBar}>
        {tabs.map((t) => (
          <button key={t.id} onClick={() => setTab(t.id)} style={tab === t.id ? S.tabActive : S.tab}>
            {t.label}
          </button>
        ))}
      </nav>

      <main style={S.main}>
        {tab === "royal-claim-review" && <RoyalFinanceClaimReview />}
        {/* OVERVIEW */}
        {tab === "overview" && (
          <OverviewSection data={overview.data as Record<string, unknown>} loading={overview.isLoading} error={overview.error?.message} />
        )}

        {tab === "weight-reviews" && <section style={{padding:20,background:"#fff",borderRadius:12}}>
          <h2 style={S.h2}>Parcel Weight / COD Correction Requests</h2>
          <p>Requests submitted by assigned Riders, Drivers and Helpers. Review the physical evidence, verify chargeable weight and correct the official COD using the existing authorized Finance workflow. This queue does not change amounts automatically.</p>
          <button type="button" onClick={()=>void loadWeightReviews()} disabled={weightReviewLoading} style={S.approveBtn}>{weightReviewLoading?"Loading…":"Refresh requests"}</button>
          {weightReviewError&&<p role="alert" style={{color:"#b91c1c"}}>{weightReviewError}</p>}
          {weightReviewSuccess&&<p role="status" style={{color:"#166534",fontWeight:700}}>{weightReviewSuccess}</p>}
          <div style={S.tableWrap}><table style={S.table}><thead><tr><th style={S.th}>Way ID / Wayplan</th><th style={S.th}>Requested kg</th><th style={S.th}>Registered kg</th><th style={S.th}>Current COD</th><th style={S.th}>Reason / Worker</th><th style={S.th}>Submitted</th><th style={S.th}>Finance Decision</th></tr></thead>
          <tbody>{weightReviewRows.map(row=><tr key={row.id}><td style={S.td}><b>{row.delivery_way_id}</b><div style={{fontSize:11}}>{row.wayplan_id}</div></td><td style={S.td}>{row.requested_weight_kg}</td><td style={S.td}>{row.current_data_entry_weight_kg??"Unknown"}</td><td style={S.td}>{Number(row.current_data_entry_cod||0).toLocaleString()} MMK</td><td style={S.td}>{row.reason}<div style={{fontSize:11}}>{row.requested_worker_code}</div></td><td style={S.td}>{new Date(row.created_at).toLocaleString()}</td><td style={S.td}>
          <textarea aria-label={`Review reason for ${row.delivery_way_id}`} placeholder="Mandatory review reason / supporting evidence" value={weightReviewReasons[row.id]||""} onChange={e=>setWeightReviewReasons(old=>({...old,[row.id]:e.target.value}))} style={{minWidth:190,padding:8,border:"1px solid #cbd5e1",borderRadius:8}} />
          <div style={{display:"flex",gap:6,marginTop:6}}>
            <button type="button" disabled={!!weightReviewDeciding||(weightReviewReasons[row.id]||"").trim().length<5} onClick={()=>void decideWeightReview(row.id,"APPROVED")} style={{...S.approveBtn,opacity:weightReviewDeciding?0.5:1}}>Approve</button>
            <button type="button" disabled={!!weightReviewDeciding||(weightReviewReasons[row.id]||"").trim().length<5} onClick={()=>void decideWeightReview(row.id,"REJECTED")} style={{...S.approveBtn,background:"#b91c1c",opacity:weightReviewDeciding?0.5:1}}>Reject</button>
          </div>
          </td></tr>)}
          {!weightReviewLoading&&weightReviewRows.length===0&&<tr><td style={S.empty} colSpan={7}>No pending weight correction requests.</td></tr>}</tbody></table></div>
        </section>}
        {tab === "cod-exceptions" && <section style={{padding:20,background:"#fff",borderRadius:12}}>
          <h2 style={S.h2}>COD Collection Exceptions — Finance Review</h2>
          <p>Reported cash is unverified until matched against payment evidence and the authoritative delivery record. Reviewing this case never changes COD, posted cash, or settlement.</p>
          <button type="button" disabled={codExceptionsLoading} onClick={()=>void loadCodExceptions()} style={S.approveBtn}>{codExceptionsLoading?"Loading…":"Refresh exceptions"}</button>
          {codExceptionsError&&<p role="alert" style={{color:"#b91c1c"}}>{codExceptionsError}</p>}
          {codReviewSuccess&&<p role="status" style={{color:"#166534",fontWeight:700}}>{codReviewSuccess}</p>}
          <div style={S.tableWrap}><table style={S.table}><thead><tr>
            <th style={S.th}>Way ID / Status</th><th style={S.th}>Expected COD</th>
            <th style={S.th}>Reported cash (unverified)</th><th style={S.th}>Saved cash</th><th style={S.th}>Weight / Surcharge</th><th style={S.th}>Review decision</th>
          </tr></thead><tbody>
          {codExceptions.map(row=><tr key={row.id}>
            <td style={S.td}><b>{row.delivery_way_id}</b><div>{row.status}</div><div style={{fontSize:11}}>{row.wayplan_id}</div></td>
            <td style={S.td}>{Number(row.registered_cod_snapshot||0).toLocaleString()} MMK</td>
            <td style={S.td}>{Number(row.reported_collected_amount||0).toLocaleString()} MMK</td>
            <td style={S.td}>{Number(row.saved_field_collection||0).toLocaleString()} MMK</td>
            <td style={S.td}>{row.registered_weight_kg||"—"} kg / {Number(row.existing_system_weight_surcharge||0).toLocaleString()} MMK</td>
            <td style={S.td}>
              <div style={{fontSize:12}}>{row.reason}</div>
              <div style={{padding:8,marginTop:8,border:"1px solid #cbd5e1",borderRadius:8}}>
                <button type="button" style={S.approveBtn} disabled={codTransfersBusy===row.id} onClick={()=>void loadCodTransferEvidence(row.id)}>
                  {codTransfersBusy===row.id?"Loading…":"View saved transfer evidence"}
                </button>
                {codTransfersError[row.id]&&<p role="alert" style={{color:"#b91c1c"}}>{codTransfersError[row.id]}</p>}
                {codTransfers[row.id]&&<div style={{marginTop:8,fontSize:12}}>
                  <div style={{fontWeight:700}}>Saved transfers: {codTransfers[row.id].rows.length} · Total {codTransfers[row.id].total.toLocaleString()} MMK</div>
                  <div>Bank-verified transactions: {codTransfers[row.id].bank_verified_count} of {codTransfers[row.id].rows.length}</div>
                  {codTransfers[row.id].rows.map((t:any,i:number)=><div key={t.reference||i} style={{padding:"5px 0",borderTop:"1px solid #e2e8f0"}}>
                    {t.provider} · {Number(t.amount||0).toLocaleString()} MMK · {t.reference}
                    <div>{t.verification_status==="BANK_VERIFIED"?"Bank verified":"Screenshot evidence — bank verification pending"}</div>
                  </div>)}
                  <small>Transfer evidence does not equal a posted or settled cash collection.</small>
                </div>}
              </div>
              <input aria-label={`Evidence reference for ${row.delivery_way_id}`} placeholder="Payment receipt/reference URL or ID" value={codEvidenceRefs[row.id]??row.evidence_reference??""} onChange={e=>setCodEvidenceRefs(old=>({...old,[row.id]:e.target.value}))} style={{width:"100%",padding:8,marginTop:6,border:"1px solid #cbd5e1",borderRadius:8}} />
              <textarea aria-label={`Finance review note for ${row.delivery_way_id}`} placeholder="Review reason (required)" value={codReviewNotes[row.id]||""} onChange={e=>setCodReviewNotes(old=>({...old,[row.id]:e.target.value}))} style={{width:"100%",padding:8,marginTop:6,border:"1px solid #cbd5e1",borderRadius:8}} />
              {row.status!=="REJECTED"&&row.status!=="RESOLVED"&&<div style={{display:"flex",gap:6,flexWrap:"wrap"}}>
                <button type="button" disabled={!!codReviewBusy||(codReviewNotes[row.id]||"").trim().length<8} onClick={()=>void reviewCodException(row.id,"IN_REVIEW")} style={S.approveBtn}>Start / Update Review</button>
                <button type="button" disabled={!!codReviewBusy||(codReviewNotes[row.id]||"").trim().length<8} onClick={()=>void reviewCodException(row.id,"REJECTED")} style={{...S.approveBtn,background:"#b91c1c"}}>Reject</button>
                {row.status==="IN_REVIEW"&&<button type="button" disabled={!!codReviewBusy||(codReviewNotes[row.id]||"").trim().length<8||!row.collection_reconciled||!row.delivery_confirmed||!row.delivery_proof_present||!(codEvidenceRefs[row.id]??row.evidence_reference??"").trim()} onClick={()=>void reviewCodException(row.id,"RESOLVED")} style={S.approveBtn}>Verify &amp; Close</button>}
              </div>}
              <div style={{marginTop:8,padding:8,background:"#fef3c7",borderRadius:8,fontSize:12,fontWeight:700}}>
                <div>Closure readiness:</div>
                <div>{row.collection_reconciled?"✓":"✗"} Recorded cash matched and timestamped</div>
                <div>{row.delivery_confirmed?"✓":"✗"} Driver delivery confirmed</div>
                <div>{row.delivery_proof_present?"✓":"✗"} Delivery proof saved</div>
                <div>{(codEvidenceRefs[row.id]??row.evidence_reference??"").trim()?"✓":"✗"} Payment reference supplied</div>
              </div>
              <small>Closure requires all four checks and an existing Finance review. It never creates a payment or changes COD.</small>
            </td>
          </tr>)}
          {!codExceptionsLoading&&codExceptions.length===0&&<tr><td colSpan={6} style={S.empty}>No COD exceptions recorded.</td></tr>}
          </tbody></table></div>
        </section>}
        {/* FIELD DELIVERY DAILY */}
        {tab === "field-delivery" && (
          <div>
            <h2 style={S.h2}>Field Delivery Daily Reconciliation</h2>
            <div style={S.filterBar}>
              <label style={S.filterLabel}>Work Date
                <input type="date" style={S.filterInput} value={fieldDate} onChange={(e) => setFieldDate(e.target.value)} />
              </label>
              <label style={S.filterLabel}>Rider / Driver Code
                <input type="text" style={S.filterInput} placeholder="All or RID007 / DRV001" value={fieldWorker} onChange={(e) => setFieldWorker(e.target.value)} />
              </label>
              <button onClick={() => void loadFieldDaily()} style={S.approveBtn} disabled={fieldLoading}>
                {fieldLoading ? "Loading..." : "Refresh"}
              </button>
            </div>
            {fieldError && <ErrBanner msg={fieldError} />}
            <FieldDeliveryDailySection data={fieldDaily} loading={fieldLoading} />
          </div>
        )}

        {/* COD RECONCILIATION */}
        {tab === "cod" && (
          <div>
            <h2 style={S.h2}>COD Reconciliation</h2>
            <div style={S.filterBar}>
              <label style={S.filterLabel}>Date From<input type="date" style={S.filterInput} value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} /></label>
              <label style={S.filterLabel}>Date To<input type="date" style={S.filterInput} value={dateTo} onChange={(e) => setDateTo(e.target.value)} /></label>
            </div>
            <DataTable
              loading={cod.isLoading}
              error={cod.error?.message}
              data={cod.data as unknown[]}
              cols={["AWB", "COD Amount", "Collected", "Difference", "Status", "Collected At"]}
              rowFn={(r: Record<string, unknown>) => [
                r.awb,
                fmt(r.cod_amount),
                fmt(r.collected_amount),
                fmt((Number(r.cod_amount ?? 0) - Number(r.collected_amount ?? 0))),
                badge(String(r.status ?? "")),
                fmtDate(r.collected_at as string),
              ]}
            />
          </div>
        )}

        {/* SETTLEMENTS */}
        {tab === "settlements" && (
          <div>
            <h2 style={S.h2}>Settlement Batches</h2>
            {approveSettlement.isError && <ErrBanner msg={approveSettlement.error?.message} />}
            {approveSettlement.isSuccess && <SuccBanner msg="Settlement approved ✓" />}
            <DataTable
              loading={settlements.isLoading}
              error={settlements.error?.message}
              data={settlements.data as unknown[]}
              cols={["Batch No.", "Merchant", "Gross", "Fee", "Net Payable", "Status", "Action"]}
              rowFn={(r: Record<string, unknown>) => [
                r.batch_no,
                r.merchant_id,
                fmt(r.gross_amount),
                fmt(r.fee_amount),
                fmt(r.net_amount),
                badge(String(r.transfer_status ?? "")),
                <button
                  key="approve"
                  style={r.transfer_status === "pending" ? S.approveBtn : S.approvedChip}
                  disabled={r.transfer_status !== "pending" || approveSettlement.isPending}
                  onClick={() => {
                    if (r.transfer_status === "pending") approveSettlement.mutate(String(r.id));
                  }}
                >
                  {r.transfer_status === "pending" ? "Approve" : "✓"}
                </button>,
              ]}
            />
          </div>
        )}

        {/* UNIFIED SETTLEMENT WALLETS */}
        {tab === "wallets" && (
          <div>
            <h2 style={S.h2}>Unified Settlement Wallets</h2>
            <div style={S.filterBar}>
              <label style={S.filterLabel}>Party Type
                <select style={S.filterInput} value={partyType} onChange={(e) => setPartyType(e.target.value)}>
                  <option value="">All</option>
                  {["RIDER","DRIVER","HELPER","MARKETING_EMPLOYEE","MERCHANT","DK","ROYAL","NPT","ALLIED_COMPANY","SERVICE_PROVIDER"].map((v) => <option key={v} value={v}>{v}</option>)}
                </select>
              </label>
              <label style={S.filterLabel}>Search
                <input style={S.filterInput} value={partySearch} onChange={(e) => setPartySearch(e.target.value)} placeholder="Name / code / email" />
              </label>
              <button onClick={() => void loadPartyWallets()} style={S.approveBtn} disabled={partyWalletLoading}>
                {partyWalletLoading ? "Loading..." : "Reload Wallets"}
              </button>
            </div>
            {partyWalletError && <ErrBanner msg={partyWalletError} />}
            <div style={{...S.statsGrid,marginBottom:18}}>
              <div style={S.statCard}><div style={{fontSize:20,fontWeight:900}}>{partyWallets?.summary?.wallet_count ?? 0}</div><div style={{fontSize:12,color:"#64748b"}}>Wallet Accounts</div></div>
              <div style={S.statCard}><div style={{fontSize:20,fontWeight:900}}>{fmt(partyWallets?.summary?.britium_owes ?? 0)}</div><div style={{fontSize:12,color:"#64748b"}}>Britium Owes</div></div>
              <div style={S.statCard}><div style={{fontSize:20,fontWeight:900}}>{fmt(partyWallets?.summary?.owes_britium ?? 0)}</div><div style={{fontSize:12,color:"#64748b"}}>Owes Britium</div></div>
              <div style={S.statCard}><div style={{fontSize:20,fontWeight:900}}>{fmt(partyWallets?.summary?.net_position ?? 0)}</div><div style={{fontSize:12,color:"#64748b"}}>Net Settlement Position</div></div>
            </div>
            <DataTable
              loading={partyWalletLoading}
              data={(partyWallets?.rows || []) as unknown[]}
              cols={["Type","Party","Key","Britium Owes","Owes Britium","Net Position","Status"]}
              rowFn={(r: Record<string, unknown>) => [
                r.party_type,
                r.party_name || "—",
                r.party_key,
                fmt(r.britium_owes),
                fmt(r.owes_britium),
                fmt(r.net_position),
                badge(String(r.status || "")),
              ]}
            />
            <div style={{marginTop:12,fontSize:12,color:"#64748b"}}>
              Commission policy: Delivery Rider 300 / Driver 150 / Helper 150 MMK per successful way. Pickup Rider 150 / Driver 75 / Helper 75 MMK per parcel with 7,500 MMK cap per pickup point/merchant/OS. Marketing-supported business: 100 MMK per successfully delivered parcel, accrued monthly while employee and business remain eligible.
            </div>
          </div>
        )}

        {/* PAYOUT QUEUE */}
        {tab === "payouts" && (
          <div>
            <h2 style={S.h2}>Payout Queue</h2>
            <div style={S.filterBar}>
              <label style={S.filterLabel}>Party Type
                <select style={S.filterInput} value={payoutPartyType} onChange={(e) => setPayoutPartyType(e.target.value)}>
                  <option value="">All</option>
                  {["MERCHANT","ROYAL","DK","NPT","ALLIED_COMPANY","SERVICE_PROVIDER","RIDER","DRIVER","HELPER","MARKETING_EMPLOYEE"].map((v) => <option key={v} value={v}>{v}</option>)}
                </select>
              </label>
              <button onClick={() => void loadPayoutQueue()} style={S.approveBtn} disabled={payoutLoading}>
                {payoutLoading ? "Refreshing..." : "Refresh Queue"}
              </button>
            </div>

            {payoutError && <ErrBanner msg={payoutError} />}
            {payoutSuccess && <SuccBanner msg={payoutSuccess} />}

            <div style={{...S.statsGrid,marginBottom:18}}>
              <div style={S.statCard}><div style={{fontSize:20,fontWeight:900}}>{payoutQueue?.summary?.row_count ?? 0}</div><div style={{fontSize:12,color:"#64748b"}}>Eligible Rows</div></div>
              <div style={S.statCard}><div style={{fontSize:20,fontWeight:900}}>{fmt(payoutQueue?.summary?.merchant_amount ?? 0)}</div><div style={{fontSize:12,color:"#64748b"}}>Merchant</div></div>
              <div style={S.statCard}><div style={{fontSize:20,fontWeight:900}}>{fmt(payoutQueue?.summary?.provider_amount ?? 0)}</div><div style={{fontSize:12,color:"#64748b"}}>Royal / DK / NPT / Allied</div></div>
              <div style={S.statCard}><div style={{fontSize:20,fontWeight:900}}>{fmt(payoutQueue?.summary?.workforce_amount ?? 0)}</div><div style={{fontSize:12,color:"#64748b"}}>Workforce</div></div>
              <div style={S.statCard}><div style={{fontSize:20,fontWeight:900}}>{fmt(payoutQueue?.summary?.total_amount ?? 0)}</div><div style={{fontSize:12,color:"#64748b"}}>Total Payable</div></div>
            </div>

            <DataTable
              loading={payoutLoading}
              data={(payoutQueue?.rows || []) as unknown[]}
              cols={["Select","Type","Party","Source","Date","Amount","Status"]}
              rowFn={(r: Record<string, unknown>) => [
                <input
                  key="select"
                  type="checkbox"
                  checked={selectedLedgerIds.includes(String(r.ledger_id || ""))}
                  onChange={() => togglePayoutRow(r)}
                />,
                r.party_type,
                r.party_name || r.party_key,
                `${r.source_type || "—"} / ${r.source_key || "—"}`,
                r.transaction_date || "—",
                fmt(r.amount),
                badge(String(r.status || "")),
              ]}
            />

            <div style={{...S.statCard,marginTop:18}}>
              <div style={{fontWeight:800,marginBottom:12}}>Confirm Payment</div>
              <div style={S.filterBar}>
                <label style={S.filterLabel}>Payment Reference
                  <input style={S.filterInput} value={paymentReference} onChange={(e) => setPaymentReference(e.target.value)} placeholder="Bank slip / transfer ref" />
                </label>
                <label style={S.filterLabel}>Payment Method
                  <select style={S.filterInput} value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)}>
                    <option value="BANK_TRANSFER">BANK TRANSFER</option>
                    <option value="MOBILE_BANKING">MOBILE BANKING</option>
                    <option value="CASH">CASH</option>
                    <option value="CHEQUE">CHEQUE</option>
                  </select>
                </label>
                <label style={S.filterLabel}>Recipient
                  <input style={S.filterInput} value={paymentRecipient} onChange={(e) => setPaymentRecipient(e.target.value)} placeholder="Recipient name / account" />
                </label>
                <label style={S.filterLabel}>Proof / Note
                  <input style={S.filterInput} value={paymentNote} onChange={(e) => setPaymentNote(e.target.value)} placeholder="Proof URL, slip note or remarks" />
                </label>
              </div>
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:12,flexWrap:"wrap"}}>
                <div style={{fontWeight:800}}>
                  Selected: {selectedLedgerIds.length} row(s) · {fmt((payoutQueue?.rows || []).filter((r:any)=>selectedLedgerIds.includes(String(r.ledger_id))).reduce((s:number,r:any)=>s+Number(r.amount||0),0))}
                </div>
                <button
                  onClick={() => void confirmPayout()}
                  style={S.approveBtn}
                  disabled={payoutConfirming || !payoutQueue?.summary?.can_confirm_payout || selectedLedgerIds.length === 0}
                >
                  {payoutConfirming ? "Confirming..." : "Confirm Payment"}
                </button>
              </div>
              {!payoutQueue?.summary?.can_confirm_payout && (
                <div style={{marginTop:10,fontSize:12,color:"#991b1b"}}>Journal-post authority is required to confirm payout.</div>
              )}
              <div style={{marginTop:10,fontSize:12,color:"#64748b"}}>
                A confirmation settles the selected wallet entries, marks linked commissions PAID, posts the accounting event, refreshes wallet balances, and resolves matching notifications.
              </div>
            </div>
          </div>
        )}

        {/* VOUCHERS */}
        {tab === "vouchers" && (
          <div>
            <h2 style={S.h2}>Vouchers</h2>
            <DataTable
              loading={vouchers.isLoading}
              error={vouchers.error?.message}
              data={vouchers.data as unknown[]}
              cols={["Voucher No.", "Type", "Amount", "Period", "Created"]}
              rowFn={(r: Record<string, unknown>) => [
                r.voucher_no, r.voucher_type, fmt(r.total_amount), r.period_id, fmtDate(r.created_at as string)
              ]}
            />
          </div>
        )}
      </main>
    </div>
  );
}

function FieldDeliveryDailySection({ data, loading }: { data: any; loading: boolean }) {
  if (loading) return <Loader />;
  const s = data?.summary || {};
  const rows = Array.isArray(data?.rows) ? data.rows : [];
  const cards: [string, string, string][] = [
    ["Total Ways", String(s.total_ways ?? 0), "#334155"],
    ["Successful", String(s.success_ways ?? 0), "#10b981"],
    ["Failed", String(s.failed_ways ?? 0), "#ef4444"],
    ["Active", String(s.active_ways ?? 0), "#3b82f6"],
    ["Wayplan Expected", fmt(s.wayplan_expected_total ?? 0), "#6366f1"],
    ["Successful Expected", fmt(s.success_expected_total ?? 0), "#0ea5e9"],
    ["Actual Collected", fmt(s.actual_collected_total ?? 0), "#059669"],
    ["Cash", fmt(s.cash_collected ?? 0), "#16a34a"],
    ["Mobile Banking", fmt(s.mobile_banking_collected ?? 0), "#7c3aed"],
    ["Variance", fmt(s.cash_reconciliation_variance ?? 0), s.cash_reconciliation_status === "MATCH" ? "#10b981" : "#ef4444"],
  ];
  return (
    <div>
      <div style={{...S.statsGrid, marginBottom: 18}}>
        {cards.map(([label,val,color]) => (
          <div key={label} style={{...S.statCard,borderTop:`4px solid ${color}`}}>
            <div style={{fontSize:20,fontWeight:900,color}}>{val}</div>
            <div style={{fontSize:12,color:"#64748b",marginTop:4}}>{label}</div>
          </div>
        ))}
      </div>
      <div style={{marginBottom:12,fontWeight:800,color:s.cash_reconciliation_status==="MATCH"?"#166534":"#991b1b"}}>
        Reconciliation: {s.cash_reconciliation_status || "—"}
      </div>
      <DataTable
        loading={false}
        data={rows}
        cols={["Way ID","Worker","Result","Reason","Expected","Actual","Payment","Settlement"]}
        rowFn={(r:any)=>[
          r.delivery_way_id,
          r.worker_code || "-",
          badge(String(r.result_class || "")),
          r.failed_reason || "-",
          fmt(r.expected_collect),
          fmt(r.actual_collected),
          r.payment_mode || "-",
          r.settlement_status || "-",
        ]}
      />
    </div>
  );
}

function OverviewSection({ data, loading, error }: { data: Record<string, unknown>; loading: boolean; error?: string }) {
  if (loading) return <Loader />;
  if (error) return <ErrBanner msg={error} />;
  if (!data) return null;
  const cards: [string, string, string][] = [
    ["Total COD Collected", String(data.total_cod_collected ?? "—"), "#10b981"],
    ["Pending Settlements", String(data.pending_settlements ?? "—"), "#f59e0b"],
    ["Settled This Month", String(data.settled_this_month ?? "—"), "#3b82f6"],
    ["Outstanding Balance", String(data.outstanding_balance ?? "—"), "#ef4444"],
  ];
  return (
    <div>
      <h2 style={S.h2}>Finance Overview</h2>
      <div style={S.statsGrid}>
        {cards.map(([label, val, color]) => (
          <div key={label} style={{ ...S.statCard, borderTop: `4px solid ${color}` }}>
            <div style={{ fontSize: 22, fontWeight: 900, color }}>{val}</div>
            <div style={{ fontSize: 12, color: "#64748b", marginTop: 4 }}>{label}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

function DataTable({ loading, error, data, cols, rowFn }: {
  loading: boolean; error?: string; data: unknown[];
  cols: string[]; rowFn: (r: Record<string, unknown>) => (string | number | React.ReactNode)[];
}) {
  if (loading) return <Loader />;
  if (error) return <ErrBanner msg={error} />;
  return (
    <div style={S.tableWrap}>
      <table style={S.table}>
        <thead><tr>{cols.map((c) => <th key={c} style={S.th}>{c}</th>)}</tr></thead>
        <tbody>
          {!(data ?? []).length
            ? <tr><td colSpan={cols.length} style={S.empty}>No records.</td></tr>
            : (data as Record<string, unknown>[]).map((r, i) => (
                <tr key={String(r.id ?? i)} style={i % 2 === 0 ? {} : { background: "#f8fafc" }}>
                  {rowFn(r).map((v, j) => <td key={j} style={S.td}>{typeof v === "string" || typeof v === "number" ? v : v}</td>)}
                </tr>
              ))}
        </tbody>
      </table>
    </div>
  );
}

function badge(status: string) {
  const color: Record<string, string> = {
    pending: "#f59e0b", transferred: "#10b981", failed: "#ef4444",
    delivered: "#10b981", matched: "#10b981", mismatch: "#ef4444",
  };
  return <span style={{ background: color[status] ?? "#94a3b8", color: "#fff", borderRadius: 12, padding: "2px 10px", fontSize: 11, fontWeight: 700 }}>{status}</span>;
}
function fmt(v: unknown) { return v !== null && v !== undefined ? `${Number(v).toLocaleString()} MMK` : "—"; }
function fmtDate(v?: string) { return v ? new Date(v).toLocaleString("en-GB", { dateStyle: "short", timeStyle: "short" }) : "—"; }
function Loader() { return <div style={{ color: "#94a3b8", padding: 16 }}>Loading…</div>; }
function ErrBanner({ msg }: { msg?: string }) {
  return <div style={{ background: "#fef2f2", border: "1px solid #fecaca", borderRadius: 8, padding: "10px 14px", fontSize: 13, color: "#991b1b", marginBottom: 12 }}>⚠️ {msg}</div>;
}
function SuccBanner({ msg }: { msg: string }) {
  return <div style={{ background: "#f0fdf4", border: "1px solid #bbf7d0", borderRadius: 8, padding: "10px 14px", fontSize: 13, color: "#166534", marginBottom: 12 }}>{msg}</div>;
}

const S: Record<string, React.CSSProperties> = {
  page: { minHeight: "100vh", background: "#f0f4f8", fontFamily: "'Segoe UI', sans-serif" },
  header: { background: "linear-gradient(90deg,#92400e,#d97706)", color: "#fff", padding: "14px 24px", display: "flex", alignItems: "center", justifyContent: "space-between" },
  headerTitle: { fontWeight: 800, fontSize: 17 },
  userBadge: { fontSize: 13, opacity: 0.85 },
  logoutBtn: { background: "rgba(255,255,255,.15)", border: "1px solid rgba(255,255,255,.3)", color: "#fff", borderRadius: 6, padding: "5px 12px", cursor: "pointer", fontSize: 12 },
  tabBar: { background: "#fff", borderBottom: "2px solid #e2e8f0", display: "flex", gap: 2, padding: "0 24px", overflowX: "auto" },
  tab: { background: "transparent", border: "none", padding: "12px 16px", cursor: "pointer", fontSize: 13, color: "#64748b", fontWeight: 500, whiteSpace: "nowrap" },
  tabActive: { background: "transparent", border: "none", borderBottom: "3px solid #d97706", padding: "12px 16px", cursor: "pointer", fontSize: 13, color: "#92400e", fontWeight: 700, whiteSpace: "nowrap" },
  main: { padding: "24px", maxWidth: 1200, margin: "0 auto" },
  h2: { fontSize: 18, fontWeight: 800, color: "#0f172a", marginBottom: 16 },
  filterBar: { display: "flex", gap: 16, marginBottom: 20, alignItems: "flex-end", flexWrap: "wrap" },
  filterLabel: { fontSize: 12, fontWeight: 600, color: "#374151", display: "flex", flexDirection: "column", gap: 4 },
  filterInput: { border: "1.5px solid #d1d5db", borderRadius: 7, padding: "7px 11px", fontSize: 13, outline: "none" },
  statsGrid: { display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(200px,1fr))", gap: 16 },
  statCard: { background: "#fff", borderRadius: 12, padding: 20, boxShadow: "0 1px 4px rgba(0,0,0,.08)" },
  tableWrap: { overflowX: "auto" },
  table: { width: "100%", borderCollapse: "collapse", background: "#fff", borderRadius: 10, overflow: "hidden", fontSize: 13 },
  th: { background: "#1e293b", color: "#fff", padding: "10px 14px", textAlign: "left", fontWeight: 700, fontSize: 12 },
  td: { padding: "9px 14px", borderBottom: "1px solid #f1f5f9", verticalAlign: "middle" },
  empty: { padding: 20, textAlign: "center", color: "#94a3b8" },
  approveBtn: { background: "#10b981", color: "#fff", border: "none", borderRadius: 6, padding: "4px 12px", cursor: "pointer", fontWeight: 700, fontSize: 12 },
  approvedChip: { background: "#d1fae5", color: "#065f46", border: "none", borderRadius: 6, padding: "4px 12px", fontSize: 12 },
};
