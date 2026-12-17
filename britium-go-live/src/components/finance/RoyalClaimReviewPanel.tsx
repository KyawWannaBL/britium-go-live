import {useState} from "react";
import {ROYAL_CLAIM_MODES, royalClaimReview, type RoyalClaimInput, type RoyalClaimMode, type RoyalOutcome} from "@/lib/royalClaimReview";

const style = {border:"1px solid #94a3b8",background:"#fff",borderRadius:8,padding:"10px 12px",color:"#172b42",fontSize:13,width:"100%"} as const;
const fmt = (n:number|null) => n===null ? "Review required" : n.toLocaleString("en-US");
const inputValue = (v:unknown) => v==null ? "" : String(v);
const outcomes:RoyalOutcome[]=["Pending","Completed","RTO","RTO - carrier evidence","Cancelled"];

export default function RoyalClaimReviewPanel({initial,allowEvidenceInput=false}:{initial:RoyalClaimInput;allowEvidenceInput?:boolean}) {
  const [mode,setMode]=useState<RoyalClaimMode>(initial.mode);
  const [outcome,setOutcome]=useState<RoyalOutcome>(initial.outcome);
  const [item,setItem]=useState(inputValue(initial.itemPrice));
  const [exact,setExact]=useState(inputValue(initial.exactShare));
  const [carrierRto,setCarrierRto]=useState(inputValue(initial.verifiedCarrierRto));
  const [retail,setRetail]=useState(inputValue(initial.retail));
  const [partner,setPartner]=useState(inputValue(initial.partner));
  const [perKg,setPerKg]=useState(inputValue(initial.perKg));
  const [evidence,setEvidence]=useState(false);
  const [posted,setPosted]=useState(Boolean(initial.posted));
  const [split,setSplit]=useState(Boolean(initial.split));
  const verifiedRates=allowEvidenceInput&&evidence;
  const q=royalClaimReview({...initial,mode,outcome,itemPrice:allowEvidenceInput?item:initial.itemPrice,
    productValueRequired:initial.productValueRequired&&(!allowEvidenceInput||item.trim()===""),
    exactShare:exact,verifiedCarrierRto:carrierRto,posted,split,
    retail:allowEvidenceInput?(verifiedRates?retail:null):initial.retail,
    partner:allowEvidenceInput?(verifiedRates?partner:null):initial.partner,
    perKg:allowEvidenceInput?(verifiedRates?perKg:null):initial.perKg});
  const values:[string,number|null][]=[
    ["Royal set tariff (carrier cost)",q.partner],["Britium set tariff (retail)",q.retail],["Royal commission reference (15%)",q.commission],
    ["Weight surcharge",q.extra],["COD charges",q.cod],["COD absorbed by Britium",q.absorbedCod],["COD passed through",q.passThroughCod],
    ["Gross logistics charge",q.total],["Claim from Recipient",q.recipient],["Claim from Merchant",q.merchantClaim],
    ["Royal revenue / carrier cost",q.carrier],["Britium profit (positive)",q.profit],["Unrecovered cost",q.unrecovered],["Signed net contribution",q.contribution]];
  return <section aria-label="Royal claim review" style={{background:"#f0f9ff",border:"1px solid #7dd3fc",borderRadius:12,padding:16,color:"#172b42",marginTop:12}}>
    <h3 style={{fontSize:16,fontWeight:800,margin:"0 0 4px"}}>Royal claim review / Royal ပို့ဆောင်ခ စိစစ်ရန်</h3>
    <p style={{fontSize:12,margin:"4px 0 12px"}}>Estimate only · No COD, settlement, balance or posting is changed. Confirm tariff evidence and payments with Finance before claiming money.</p>
    <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(165px,1fr))",gap:10}}>
      <label>Payment mode<select style={style} value={mode} onChange={e=>setMode(e.target.value as RoyalClaimMode)}>{ROYAL_CLAIM_MODES.map(m=><option key={m}>{m}</option>)}</select></label>
      {allowEvidenceInput&&<label>Parcel outcome<select style={style} value={outcome} onChange={e=>setOutcome(e.target.value as RoyalOutcome)}>{outcomes.map(m=><option key={m}>{m}</option>)}</select></label>}
      {allowEvidenceInput&&<label>Verified item price (MMK)<input style={style} type="number" min={0} step={1} value={item} onChange={e=>setItem(e.target.value)}/></label>}
      {q.mode==="Exact Collection"&&<label>Verified recipient logistics only (MMK)<input style={style} type="number" min={0} step={1} value={exact} onChange={e=>setExact(e.target.value)}/></label>}
      {allowEvidenceInput&&outcome.startsWith("RTO")&&<label>Verified Royal RTO deduction (optional)<input style={style} type="number" min={0} step={1} value={carrierRto} onChange={e=>setCarrierRto(e.target.value)}/></label>}
      <div>Effective mode<br/><b>{q.mode}</b><br/>Tariff weight: {q.weight==null?"Review":q.weight+" kg"}{q.rtoRate!==null?" · RTO "+Math.round(q.rtoRate*100)+"%":""}</div>
    </div>
    {allowEvidenceInput&&<div style={{marginTop:12}}>
      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(165px,1fr))",gap:8}}>
      <label>Approved Britium retail<input style={style} type="number" min={0} step={1} value={retail} onChange={e=>{setRetail(e.target.value);setEvidence(false)}}/></label>
      <label>Approved Royal discounted cost<input style={style} type="number" min={0} step={1} value={partner} onChange={e=>{setPartner(e.target.value);setEvidence(false)}}/></label>
      <label>Approved extra kg rate<input style={style} type="number" min={0} step={1} value={perKg} onChange={e=>{setPerKg(e.target.value);setEvidence(false)}}/></label>
      </div>
      <label style={{display:"block",marginTop:8}}><input type="checkbox" checked={evidence} onChange={e=>setEvidence(e.target.checked)}/> I verified all three rates against the approved Royal tariff applicable to this way.</label>
      <label style={{display:"block"}}><input type="checkbox" checked={posted} onChange={e=>setPosted(e.target.checked)} disabled={initial.posted}/> Already posted — allocation only</label>
      <label style={{display:"block"}}><input type="checkbox" checked={split} onChange={e=>setSplit(e.target.checked)}/> Duplicate or split parcel — hold</label>
    </div>}
    <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(155px,1fr))",gap:8,marginTop:14}}>
      {values.map(([label,n])=><div key={label} style={{background:"#fff",border:"1px solid #cbd5e1",borderRadius:8,padding:9}}><div style={{fontSize:11,color:"#475569"}}>{label}</div><strong style={{fontSize:15,color:label==="Unrecovered cost"&&n!==null&&n>0?"#b91c1c":"#0f3855"}}>{fmt(n)}{n===null?"":" MMK"}</strong></div>)}
    </div>
    <p role="status" style={{fontWeight:700,fontSize:12,margin:"10px 0 0"}}>{q.status}</p>
    <p style={{fontSize:11,margin:"4px 0 0"}}>Claims exclude merchandise value. The model does not establish an outstanding receivable. True losses remain visible as unrecovered cost and signed contribution.</p>
  </section>;
}
