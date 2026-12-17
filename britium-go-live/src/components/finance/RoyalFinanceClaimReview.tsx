import {useState} from "react";
import {supabase} from "@/integrations/supabase/client";
import RoyalClaimReviewPanel from "@/components/finance/RoyalClaimReviewPanel";
import {type RoyalClaimInput,type RoyalOutcome,type RoyalClaimMode} from "@/lib/royalClaimReview";

export default function RoyalFinanceClaimReview() {
  const [way,setWay]=useState("");
  const [loaded,setLoaded]=useState<{way:string; input:RoyalClaimInput}|null>(null);
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState("");
  async function load() {
    const id=way.trim().toUpperCase();
    setLoaded(null);setError("");
    if (!id) {setError("Enter the exact System Way ID.");return}
    setLoading(true);
    try {
      // Reuse the existing role-checked Finance queue to establish provider and prior posting.
      const client=supabase as any;
      const results=await Promise.all(["PENDING","CONFIRMED"].map(p_status=>client.rpc("be_finance_third_party_settlements_v1",{p_status,p_search:id,p_offset:0,p_from:null,p_to:null})));
      if(results.some(r=>r.error)) throw new Error("Cannot verify the current provider or prior posting. Refresh the Finance queue first.");
      const pending=(results[0].data?.rows??[]).filter((r:any)=>r.delivery_way_id===id);
      const confirmed=(results[1].data?.rows??[]).filter((r:any)=>r.delivery_way_id===id);
      if(pending.length>1||confirmed.length>1) throw new Error("Multiple settlement records matched. Verify before reviewing.");
      const wayRecord=confirmed[0]??pending[0];
      if(!wayRecord||String(wayRecord.provider_code||"").toUpperCase()!=="ROYAL EXPRESS")
        throw new Error("No exact Royal Express way in the current Finance settlement queue. Verify the provider and ID first.");
      // RLS and the current Finance session govern the lookup. Never load customer PII.
      const r=await (supabase as any).from("be_data_entry_parcel_details")
        .select("delivery_way_id,merchant_id,township,item_price,weight_kg,delivery_charges,delivery_fee,amount_entry_type,cod_amount,parcel_status,finance_status,financial_quote")
        .eq("delivery_way_id",id).limit(2);
      if(r.error) throw new Error(r.error.message);
      if(!r.data?.length) throw new Error("No accessible way found. Verify the exact System Way ID and your access.");
      if(r.data.length!==1) throw new Error("Multiple records found. Verify the split or duplicate before reviewing.");
      const row=r.data[0], q=row.financial_quote||{};
      if(q.service_provider_code&&String(q.service_provider_code).toUpperCase()!=="ROYAL EXPRESS")
        throw new Error("Saved quote and current provider disagree. Verify the provider assignment before claiming.");
      const parcelStatus=String(wayRecord.outcome||row.parcel_status||"").toUpperCase();
      const outcome:RoyalOutcome=/^(RTO|RETURNED|RETURN_TO_SENDER)$/.test(parcelStatus)?"RTO":
        /^(CANCELLED|CANCELED)$/.test(parcelStatus)?"Cancelled":
        /^(DELIVERED|COMPLETED)$/.test(parcelStatus)?"Completed":"Pending";
      const type=String(row.amount_entry_type||"");
      const mode:RoyalClaimMode=type==="EXACT_COLLECTION_AMOUNT"?"Exact Collection":type==="DELIVERY_CHARGE_ONLY"?"Delivery Charges Only":"Automatic";
      setLoaded({way:id,input:{township:row.township||"",merchant:row.merchant_id||"",itemPrice:row.item_price,
        weight:row.weight_kg,declaredFee:row.delivery_charges??row.delivery_fee,retail:q.britium_royal_retail_base_mmk,
        partner:q.royal_provider_base_cost_mmk,perKg:q.royal_provider_extra_per_kg_mmk,mode,outcome,
        productValueRequired:type==="EXACT_COLLECTION_AMOUNT"&&row.item_price==null&&Number(row.cod_amount)>0,
        posted:confirmed.length>0||Boolean(wayRecord.previously_posted)||/^(POSTED|SETTLED|PAID|CONFIRMED)$/.test(String(row.finance_status||"").toUpperCase())}});
    }catch(e){setError(e instanceof Error?e.message:"Way lookup failed.")}
    finally{setLoading(false)}
  }
  return <section style={{padding:18,background:"#fff",color:"#172b42",borderRadius:12}}>
    <h2 style={{fontSize:18,fontWeight:800}}>Royal claim reconciliation</h2>
    <p>Load an existing Royal way using its System Way ID. Verify the saved tariff against the approved contract and confirm returned parcels with carrier evidence. This screen is read-only and cannot confirm or post a settlement.</p>
    <form onSubmit={e=>{e.preventDefault();void load()}} style={{display:"flex",flexWrap:"wrap",gap:8,alignItems:"end"}}>
      <label>System Way ID<br/><input aria-label="System Way ID" value={way} onChange={e=>{setWay(e.target.value);setLoaded(null)}} disabled={loading} style={{border:"1px solid #94a3b8",padding:10,borderRadius:6}}/></label>
      <button type="submit" disabled={loading} style={{padding:"10px 16px",background:"#075985",color:"#fff",border:0,borderRadius:6}}>{loading?"Loading…":"Load way"}</button>
    </form>
    {error&&<p role="alert" style={{color:"#b91c1c"}}>{error}</p>}
    {loaded&&<><p><strong>{loaded.way}</strong> · {loaded.input.township} · {loaded.input.merchant}</p>
      <RoyalClaimReviewPanel key={loaded.way} initial={loaded.input} allowEvidenceInput/></>}
  </section>
}
