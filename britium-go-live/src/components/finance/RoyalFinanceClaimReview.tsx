import {useEffect,useRef,useState} from "react";
import {supabase} from "@/integrations/supabase/client";

type Values={item_price:number|string,weight_kg:number|string,payment_mode:string,outcome:string,exact_recipient_logistics:number|string|null,verified_carrier_rto_cost:number|string|null,duplicate_or_split:boolean};
type Result={source:{way_id:string,township:string,merchant:string,declared_delivery:number,actual_finance_status:string,system_outcome:string,posted:boolean,updated_at:string,original:Values},input:Values,quote:Record<string,unknown>,revision:number,has_saved_review:boolean,source_changed:boolean,posting_allowed:false,history:{revision:number,action:string,recorded_at:string,reason:string,actor_id:string}[]};
type Change="ADD"|"SAVE"|"DELETE";
const modes=[["AUTOMATIC","Automatic"],["ALL_PAID","All Paid"],["ITEM_PRICE_PLUS_DELIVERY","Item Price + Delivery Charges"],["ITEM_PRICE_ONLY","Item Price Only"],["DELIVERY_CHARGES_ONLY","Delivery Charges Only"],["EXACT_COLLECTION","Exact Collection"]];
const outcomes=[["PENDING","Pending"],["COMPLETED","Completed"],["RTO","RTO"],["RTO_CARRIER_EVIDENCE","RTO – carrier evidence"],["CANCELLED","Cancelled"]];
const cards=[["royal_set_tariff_mmk","Royal set tariff (carrier cost)"],["britium_set_tariff_mmk","Britium set tariff (retail)"],["commission_mmk","Royal commission"],["extra_per_kg_mmk","Approved extra kg rate"],["weight_surcharge_mmk","Weight surcharge"],["cod_charge_mmk","COD charge"],["britium_absorbed_cod_mmk","COD absorbed by Britium"],["pass_through_cod_mmk","COD passed through"],["total_logistics_charge_mmk","Gross logistics charge"],["claim_from_recipient_mmk","Claim from Recipient"],["claim_from_merchant_mmk","Claim from Merchant"],["royal_revenue_mmk","Royal revenue / carrier cost"],["britium_profit_mmk","Britium profit"],["unrecovered_cost_mmk","Unrecovered cost"],["net_contribution_mmk","Signed contribution"]];
const field={display:"block",width:"100%",padding:"10px 12px",border:"1px solid #a7bac9",borderRadius:7,background:"#fff",color:"#172b42",fontSize:14,fontWeight:600} as const;
const label={fontSize:12,fontWeight:600,color:"#334e68"} as const;
const button=(primary=false)=>({background:primary?"#075985":"#fff",border:primary?"1px solid #075985":"1px solid #94a3b8",borderRadius:7,color:primary?"#fff":"#173b53",padding:"10px 14px",fontWeight:700,fontSize:13});
const format=(v:unknown)=>v==null?"Review required":Number(v).toLocaleString("en-US")+" MMK";
const time=(v:string)=>v?new Date(v).toLocaleString("en-GB",{timeZone:"Asia/Yangon"}):"—";
async function request(action:string,id:string,input?:Values,revision=0,reason=""):Promise<Result>{
  const {data,error}=await (supabase as any).rpc("be_finance_royal_claim_review_v2",{p_action:action,p_way_id:id,p_input:input??{},p_revision:revision,p_reason:reason});
  if(error)throw new Error(error.code==="40001"?"This review changed. Reload before saving.":error.message||"Royal review request failed.");
  if(!data?.source||!data?.quote||data.posting_allowed!==false)throw new Error("Review response could not be verified.");
  return data as Result;
}

export default function RoyalFinanceClaimReview(){
  const [way,setWay]=useState("");
  const [result,setResult]=useState<Result|null>(null);
  const [draft,setDraft]=useState<Values|null>(null);
  const [preview,setPreview]=useState<Result|null>(null);
  const [edit,setEdit]=useState<Change|null>(null);
  const [reason,setReason]=useState("");
  const [busy,setBusy]=useState(false);
  const [calculating,setCalculating]=useState(false);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const sequence=useRef(0);
  async function load(){
    const id=way.trim().toUpperCase();if(!id){setError("Enter the exact System Way ID.");return;}
    sequence.current++;setBusy(true);setError("");setNotice("");setResult(null);setEdit(null);setDraft(null);setPreview(null);
    try{const r=await request("LOAD",id);setWay(r.source.way_id);setResult(r);}
    catch(e){setError(e instanceof Error?e.message:"Lookup failed.");}finally{setBusy(false);setCalculating(false);}
  }
  function begin(action:Change){
    if(!result||result.source.posted||busy)return;
    setEdit(action);setDraft({...result.input});setPreview(result);setReason("");setNotice("");setError("");
  }
  function cancel(){sequence.current++;setEdit(null);setDraft(null);setPreview(null);setError("");setReason("");setCalculating(false);}
  function change<K extends keyof Values>(key:K,value:Values[K]){setDraft(d=>d?{...d,[key]:value}:d);}
  useEffect(()=>{
    if(!draft||!edit||edit==="DELETE"||!result)return;
    const seq=++sequence.current;setCalculating(true);setError("");setPreview(null);
    const t=setTimeout(()=>{void request("QUOTE",result.source.way_id,draft,result.revision).then(r=>{
      if(seq!==sequence.current)return;setPreview(r);setCalculating(false);
    }).catch(e=>{if(seq!==sequence.current)return;setError(e instanceof Error?e.message:"Calculation failed.");setCalculating(false);});},300);
    return ()=>{clearTimeout(t);if(sequence.current===seq)sequence.current++;};
  },[draft,edit,result]);
  async function save(){
    if(!result||!draft||!edit||busy||result.source.posted||reason.trim().length<8)return;
    if(edit!=="DELETE"&&(calculating||!preview||preview.quote.ok!==true))return;
    sequence.current++;setBusy(true);setError("");
    try{
      const r=await request(edit,result.source.way_id,draft,result.revision,reason);
      setResult(r);setNotice(edit==="DELETE"?"Draft removed. Audit history retained.":"Review saved successfully. No parcel or settlement was changed.");
      setDraft(null);setEdit(null);setPreview(null);setReason("");setCalculating(false);
    }catch(e){setError(e instanceof Error?e.message:"Save failed.");}finally{setBusy(false);}
  }
  const v=draft??result?.input;
  const q=edit&&edit!=="DELETE"?preview?.quote:result?.quote;
  const canEdit=Boolean(edit&&edit!=="DELETE"&&!busy);
  const numeric=(key:keyof Values,title:string,step=1)=>v&&<label style={label}>{title}<input style={field} type="number" min={0} step={step} readOnly={!canEdit} value={String(v[key]??"")} onChange={e=>change(key,e.target.value)}/></label>;
  const effective=String(q?.payment_mode??"");
  return <section style={{padding:20,background:"#fff",color:"#172b42",borderRadius:12}}>
    <h2 style={{fontSize:19,fontWeight:800,margin:"0 0 6px"}}>Royal claim reconciliation</h2>
    <p style={{fontSize:13,color:"#475569"}}>Enter a System Way ID to load the parcel and calculate from the approved Royal master automatically. Changes below are review drafts only; actual COD, delivery records and settlements are protected.</p>
    <form onSubmit={e=>{e.preventDefault();void load();}} style={{display:"flex",flexWrap:"wrap",gap:8,alignItems:"end",margin:"14px 0"}}>
      <label style={{...label,minWidth:240}}>System Way ID<input aria-label="System Way ID" style={field} value={way} onChange={e=>{setWay(e.target.value);setResult(null);setError("");setNotice("");}} disabled={busy||Boolean(edit)} placeholder="e.g. D1211-KSC-0094"/></label>
      <button type="submit" style={button(true)} disabled={busy||Boolean(edit)}>{busy&&!result?"Loading…":"Load way"}</button>
      {result&&<button type="button" style={button()} disabled={busy||Boolean(edit)} onClick={()=>void load()}>Refresh master & parcel</button>}
      <a href="#/tariff" style={{color:"#0369a1",fontSize:13,padding:10}}>Manage tariff master</a>
    </form>
    {error&&<p role="alert" style={{color:"#b91c1c",background:"#fef2f2",padding:10,borderRadius:7}}>{error}</p>}
    {notice&&<p role="status" style={{color:"#166534",background:"#f0fdf4",padding:10,borderRadius:7}}>{notice}</p>}
    {result&&v&&<>
      <div style={{display:"flex",alignItems:"center",gap:8,flexWrap:"wrap",border:"1px solid #cbd5e1",borderRadius:9,padding:12}}>
        <strong>{result.source.way_id}</strong><span>· {result.source.township} · {result.source.merchant}</span>
        <span style={{marginLeft:"auto",fontSize:12,color:result.source.posted?"#b91c1c":"#075985",fontWeight:700}}>{result.source.posted?"POSTED – read-only":result.has_saved_review?"Saved review · revision "+result.revision:"No saved review"}</span>
        <span style={{width:"100%",fontSize:12,color:"#475569"}}>System status: {result.source.system_outcome} · Finance: {result.source.actual_finance_status} · Original delivery charge: {format(result.source.declared_delivery)}</span>
      </div>
      {result.source_changed&&<p role="status" style={{color:"#92400e",background:"#fffbeb",padding:10}}>The source parcel changed after the saved review. Compare updated registered values before editing.</p>}
      <div style={{display:"flex",flexWrap:"wrap",gap:8,margin:"12px 0",alignItems:"center"}}>
        {!edit&&!result.source.posted&&<button style={button(true)} onClick={()=>begin(result.has_saved_review?"SAVE":"ADD")}>{result.has_saved_review?"Edit review":"Add review"}</button>}
        {!edit&&result.has_saved_review&&!result.source.posted&&<button style={{...button(),color:"#b91c1c"}} onClick={()=>begin("DELETE")}>Delete review draft</button>}
        {edit&&edit!=="DELETE"&&<button style={button()} onClick={()=>setDraft({...result.source.original})} disabled={busy}>Reset to registered values</button>}
        {edit&&<button style={button()} disabled={busy} onClick={cancel}>Cancel</button>}
        <a href="#/finance?tab=controls" style={{color:"#0369a1",fontSize:13,marginLeft:"auto"}}>Parcel amendment / Finance controls</a>
      </div>
      <div style={{padding:14,borderRadius:10,background:"#f0f9ff",border:"1px solid #bae6fd"}}>
        <h3 style={{fontSize:16,fontWeight:800,margin:"0 0 6px"}}>Review inputs</h3>
        <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(180px,1fr))",gap:12}}>
          <label style={label}>Payment mode<select style={field} value={v.payment_mode} disabled={!canEdit} onChange={e=>change("payment_mode",e.target.value)}>{modes.map(([k,t])=><option key={k} value={k}>{t}</option>)}</select></label>
          <label style={label}>Review outcome<select style={field} value={v.outcome} disabled={!canEdit} onChange={e=>change("outcome",e.target.value)}>{outcomes.map(([k,t])=><option key={k} value={k}>{t}</option>)}</select></label>
          {numeric("item_price","Item price (MMK)")}{numeric("weight_kg","Weight for tariff (kg)",0.001)}
          {v.payment_mode==="EXACT_COLLECTION"&&numeric("exact_recipient_logistics","Verified recipient logistics only (MMK)")}
          {v.outcome.startsWith("RTO")&&numeric("verified_carrier_rto_cost","Verified Royal RTO deduction (MMK)")}
        </div>
        <label style={{...label,display:"block",marginTop:10}}><input type="checkbox" checked={v.duplicate_or_split} disabled={!canEdit} onChange={e=>change("duplicate_or_split",e.target.checked)}/> Duplicate or split parcel – hold for review</label>
        <div style={{display:"flex",flexWrap:"wrap",alignItems:"center",gap:10,margin:"14px 0 8px"}}>
          <h3 style={{fontSize:16,fontWeight:800}}>Live master calculation</h3>
          <span role="status" style={{fontSize:12,color:q?.rate_source_key?"#166534":"#92400e",fontWeight:700}}>{calculating?"Calculating…":q?.rate_source_key?"Royal_Tariff.xlsx · verified · "+String(q.rate_source_key):"No unique approved carrier rate — Finance review required"}</span>
          {effective&&<span style={{fontSize:12,color:"#334e68"}}>Effective payment: {modes.find(m=>m[0]===effective)?.[1]??effective}</span>}
        </div>
        <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(165px,1fr))",gap:8}}>
          {cards.map(([key,title])=><div key={key} style={{background:"#fff",border:"1px solid #cbd5e1",borderRadius:8,padding:10}}><div style={{fontSize:12,color:"#475569"}}>{title}</div><strong style={{fontSize:16,color:key==="unrecovered_cost_mmk"&&Number(q?.[key])>0?"#b91c1c":"#0f3855"}}>{calculating?"…":format(q?.[key])}</strong></div>)}
        </div>
        {q&&<p role="status" style={{fontSize:13,fontWeight:700,marginTop:12}}>{result.source.posted?"POSTED — allocation only, do not post again":String(q.review_status??"Review required").replaceAll("_"," ")}</p>}
        <p style={{fontSize:12,color:"#475569"}}>All figures are calculated by the backend using approved rates. No tariff boxes need to be typed. Claims exclude merchandise and are not outstanding receivables. A genuine loss remains visible as unrecovered cost.</p>
      </div>
      {edit&&<div style={{background:edit==="DELETE"?"#fef2f2":"#f8fafc",border:"1px solid #cbd5e1",borderRadius:9,padding:14,marginTop:12}}>
        <h3 style={{fontWeight:800,fontSize:15}}>{edit==="DELETE"?"Delete saved draft (audit retained)":"Save review draft"}</h3>
        <p style={{fontSize:12,color:"#475569"}}>{edit==="DELETE"?"Only the review draft is retired. The parcel, Way ID and all financial records remain intact.":"The review is separate from the original parcel and settlement. For corrections to actual parcel data, use the amendment workflow."}</p>
        <label style={label}>Reason / approval evidence reference<textarea style={{...field,resize:"vertical"}} rows={2} maxLength={1000} value={reason} onChange={e=>setReason(e.target.value)} disabled={busy} placeholder="Enter the reason and supporting document reference (minimum 8 characters)"/></label>
        <button type="button" disabled={busy||reason.trim().length<8||(edit!=="DELETE"&&(calculating||!preview||preview.quote.ok!==true))} onClick={()=>void save()} style={{...button(true),background:edit==="DELETE"?"#b91c1c":"#075985",marginTop:10}}>{busy?"Saving…":edit==="DELETE"?"Confirm delete draft":"Save review"}</button>
      </div>}
      {result.history.length>0&&<details style={{marginTop:14}}><summary style={{fontWeight:700,cursor:"pointer"}}>Review audit history ({result.history.length} recent events)</summary><div style={{overflowX:"auto"}}><table style={{width:"100%",fontSize:12,borderCollapse:"collapse",textAlign:"left"}}><thead><tr>{["Revision","Action","Myanmar time","Reason / evidence","Actor ID"].map(x=><th style={{padding:8,borderBottom:"1px solid #cbd5e1"}} key={x}>{x}</th>)}</tr></thead><tbody>{result.history.map(h=><tr key={h.revision}>{[h.revision,h.action,time(h.recorded_at),h.reason,h.actor_id].map((x,i)=><td key={i} style={{padding:8,borderBottom:"1px solid #e2e8f0"}}>{x}</td>)}</tr>)}</tbody></table></div></details>}
    </>}
  </section>
}
