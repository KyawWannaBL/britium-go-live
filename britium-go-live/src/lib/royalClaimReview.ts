// Royal claim review model, 2026-12-17. It never posts or changes collection amounts.
export const ROYAL_CLAIM_MODES = ["Automatic","All Paid","Item Price + Delivery Charges","Item Price Only","Delivery Charges Only","Exact Collection"] as const;
export type RoyalClaimMode = typeof ROYAL_CLAIM_MODES[number];
export type RoyalOutcome = "Pending" | "Completed" | "RTO" | "RTO - carrier evidence" | "Cancelled";
export type RoyalClaimInput = {
  township: string; merchant: string; itemPrice: unknown; weight: unknown; declaredFee: unknown;
  retail: unknown; partner: unknown; perKg: unknown; outcome: RoyalOutcome;
  mode: RoyalClaimMode; exactShare?: unknown; verifiedCarrierRto?: unknown;
  posted?: boolean; split?: boolean; productValueRequired?: boolean;
};
export function numeric(value: unknown): number | null {
  if (value === null || value === undefined || value === "" || typeof value === "boolean") return null;
  const n = typeof value === "number" ? value : typeof value === "string" && /^\d+(\.\d+)?$/.test(value.trim()) ? Number(value) : NaN;
  return Number.isFinite(n) && n >= 0 && n <= 1e12 ? n : null;
}
const supplied = (x: unknown) => x !== null && x !== undefined && String(x).trim() !== "";
const kyat = (x: unknown) => { const n = numeric(x); return n !== null && Number.isInteger(n) ? n : null; };
const townshipKey = (s: string) => s.normalize("NFC").toLowerCase().replace(/\(royal\)/gi,"").trim().replace(/\s+/g,"");
export function isSingu(s: string) { return ["singu","စဉ့်ကူး","စဥ့်ကူး"].includes(townshipKey(s)); }
export function royalClaimReview(input: RoyalClaimInput) {
  const item = supplied(input.itemPrice) ? kyat(input.itemPrice) : 0;
  const actualWeight = supplied(input.weight) ? numeric(input.weight) : 3;
  const weight = actualWeight === null ? null : Math.max(3, actualWeight);
  const declared = supplied(input.declaredFee) ? kyat(input.declaredFee) : 0;
  const retail = kyat(input.retail), partner = kyat(input.partner), perKg = kyat(input.perKg);
  const rto = input.outcome === "RTO" || input.outcome === "RTO - carrier evidence";
  const waived = rto && isSingu(input.township);
  const mode = item === 0 ? "All Paid" : input.mode === "Automatic" ? "Item Price + Delivery Charges" : input.mode;
  const extraKg = weight === null ? null : Math.max(0, Math.ceil(weight - 3));
  const extra = extraKg === null || perKg === null || perKg <= 0 ? null : extraKg * perKg;
  const commission = retail === null ? null : Math.round(retail * .15);
  const cod = rto || input.outcome === "Cancelled" ? 0 : item === null ? null : item <= 300000 ? 195 : Math.round(item * .002);
  let total: number | null = null, recipient: number | null = null, merchantClaim: number | null = null, carrier: number | null = null;
  let rtoRate: number | null = null, status = "Review payment and prior posting";
  const actualRto = kyat(input.verifiedCarrierRto);
  if (waived) {
    total = recipient = merchantClaim = 0; carrier = actualRto; rtoRate = 0;
    status = "Waived — no Royal coverage; verify any carrier deduction";
  } else if (input.outcome === "Cancelled") status = "HOLD — verify cancellation";
  else if (input.productValueRequired || item === null || weight === null || declared === null) status = "HOLD — verify item price, weight and declared delivery fee";
  else if (isSingu(input.township)) status = "HOLD — Royal does not serve Singu";
  else if (retail === null || retail <= 0 || partner === null || partner <= 0 || extra === null || !input.township.trim()) status = "HOLD — verified tariff or destination required";
  else if (rto) {
    const merchant = input.merchant.trim().toUpperCase();
    if (!merchant) status = "HOLD — merchant required for RTO";
    else {
      rtoRate = ["KSC","KS COSMETIC","KS COSMETICS"].includes(merchant) ? .3 : 1;
      total = Math.round((declared > 0 ? declared : retail + extra) * rtoRate);
      recipient = 0; merchantClaim = total; carrier = actualRto ?? Math.round(partner * .3);
      status = input.outcome === "RTO - carrier evidence" ? "HOLD — confirm physical return" :
        actualRto === null ? "REVIEW — estimated carrier RTO cost" : declared === 0 ? "REVIEW — proposed RTO basis" : status;
    }
  } else if (cod !== null) {
    total = Math.max(declared, retail + extra) + (item > 300000 ? cod : 0);
    carrier = partner + extra + cod;
    const split = kyat(input.exactShare);
    recipient = mode === "All Paid" || mode === "Item Price Only" ? 0 :
      mode === "Item Price + Delivery Charges" || mode === "Delivery Charges Only" ? total :
      mode === "Exact Collection" && split !== null && split <= total ? split : null;
    merchantClaim = recipient === null ? null : total - recipient;
    status = recipient === null ? "HOLD — verified recipient logistics component required" :
      input.outcome === "Pending" ? "Pending — estimate only" :
      total > declared ? "REVIEW — additional charge versus declared amount" : status;
  }
  const contribution = total !== null && carrier !== null && recipient !== null && merchantClaim !== null ? total - carrier : null;
  const profit = contribution === null ? null : Math.max(0,contribution);
  const unrecovered = contribution === null ? null : Math.max(0,-contribution);
  if (!waived && unrecovered !== null && unrecovered > 0) status = "HOLD — unrecovered cost";
  if (!waived && input.split) status = "HOLD — duplicate or split parcel";
  if (!waived && input.posted) status = "POSTED — allocation only; do not post again";
  return {mode, item, weight, retail, partner, commission, extraKg, extra, cod, rtoRate,
    absorbedCod: item !== null && item <= 300000 ? cod : 0,
    passThroughCod: item !== null && item > 300000 ? cod : 0,
    total, recipient, merchantClaim, carrier, profit, unrecovered, contribution, status, postingAllowed:false as const};
}

// Export only modeled amounts. Preserve all source financial columns separately.
export function royalClaimExportColumns(row: Record<string,any>): Record<string,string|number> {
  const c=row.financial_quote??{};
  const royal=String(c.service_provider_code??"").toUpperCase()==="ROYAL EXPRESS";
  const type=String(row.amount_entry_type??"");
  const status=String(row.parcel_status??"").toUpperCase();
  const q=royal?royalClaimReview({
    township:String(row.township??""),merchant:String(row.merchant_id??""),itemPrice:row.item_price,
    weight:c.registration_billable_weight_kg??row.weight_kg,declaredFee:row.delivery_charges??row.delivery_fee,
    retail:c.royal_claim_model?c.royal_claim_model.britium_set_tariff_mmk:c.royal_provider_tariff_status==="APPENDIX_RATE_VERIFIED"?c.britium_royal_retail_base_mmk:null,
    partner:c.royal_claim_model?c.royal_claim_model.royal_set_tariff_mmk:c.royal_provider_tariff_status==="APPENDIX_RATE_VERIFIED"?c.royal_provider_base_cost_mmk:null,
    perKg:c.royal_claim_model?c.royal_claim_model.extra_per_kg_mmk:c.royal_provider_tariff_status==="APPENDIX_RATE_VERIFIED"?c.royal_provider_extra_per_kg_mmk:null,
    mode:type==="EXACT_COLLECTION_AMOUNT"?"Exact Collection":type==="DELIVERY_CHARGE_ONLY"?"Delivery Charges Only":"Automatic",
    outcome:/^(RTO|RETURNED|RETURN_TO_SENDER)$/.test(status)?"RTO":/^(CANCELLED|CANCELED)$/.test(status)?"Cancelled":/^(COMPLETED|DELIVERED)$/.test(status)?"Completed":"Pending",
    posted:/^(POSTED|SETTLED|PAID|CONFIRMED)$/.test(String(row.finance_status??"").toUpperCase()),
    productValueRequired:type==="EXACT_COLLECTION_AMOUNT"&&row.item_price==null&&Number(row.cod_amount)>0
  }):null;
  const val=(n:number|null|undefined)=>q?n??"REVIEW":"";
  return {"Royal Payment Mode (model)":q?.mode??"","Royal Set Tariff (carrier)":val(q?.partner),
    "Britium Set Tariff (retail)":val(q?.retail),"Royal Commission (15%)":val(q?.commission),
    "Royal COD Charges (model)":val(q?.cod),"Royal Weight Surcharge (model)":val(q?.extra),
    "Royal RTO Rate (model)":q&&q.rtoRate!==null?q.rtoRate:"","Royal Logistics Charge (model)":val(q?.total),
    "Claim from Recipient (model)":val(q?.recipient),"Claim from Merchant (model)":val(q?.merchantClaim),
    "Royal Revenue / Carrier Cost (model)":val(q?.carrier),"Britium Profit (model)":val(q?.profit),
    "Unrecovered Cost (model)":val(q?.unrecovered),"Signed Net Contribution (model)":val(q?.contribution),
    "Royal Claim Review Status":q?.status??""};
}
