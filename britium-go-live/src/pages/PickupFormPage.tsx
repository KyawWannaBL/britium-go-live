// LIVE: pickup submit uses be_submit_pickup_request canonical backend.
import { revisedFeePolicyApplies } from "@/lib/revisedFeePolicy";
import React, { useState, useEffect, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Package, Download, UploadCloud, Calendar, Filter, Printer } from "lucide-react";

// --- BILINGUAL TRANSLATION DICTIONARY ---
const TRANSLATIONS = {
  en: {
    title: "Pickup Request Form",
    dateFrom: "From Date",
    dateTo: "To Date",
    btnReport: "Download Report",
    btnPrint: "Print",
    btnSubmit: "Submit Request",
    sectionTitle: "Merchant & Item Information",
    lblMerchant: "Merchant",
    lblBusinessType: "Business Type",
    lblPayment: "Payment Terms",
    lblPaymentType: "Payment Type",
    lblDeclaredValue: "Declared Item Value (MMK)",
    codPolicyNote: "COD policy: Yangon parcels up to 200,000 MMK are standard COD. Above 200,000 MMK requires Finance approval and 2% COD service fee.",
    revisedCodPolicyNote: "Britium charges no separate COD service fee. Cash advance is available for eligible non-Royal parcels worth up to 200,000 MMK in Yangon, Mandalay and Naypyitaw.",
    lblContact: "Contact Person",
    lblPhone: "Phone",
    lblDate: "Date",
    lblAddress: "Address",
    lblTownship: "Township",
    lblParcels: "Expected Parcels",
    lblVehicle: "Required Vehicle",
    lblInstructions: "Remarks / Special Instructions",
    phMerchant: "Type merchant name or code...",
    merchantHint: "Start typing to search the merchant master. Select a suggestion to link the merchant.",
    merchantUnlinked: "No exact merchant-master match yet.",
    refreshMerchants: "Refresh merchants",
    loading: "Loading..."
  },
  my: {
    title: "Pickup တောင်းဆိုမှုဖောင်",
    dateFrom: "မှ",
    dateTo: "ထိ",
    btnReport: "အစီရင်ခံစာ ရယူမည်",
    btnPrint: "ပုံနှိပ်မည်",
    btnSubmit: "ဖိုင်တင်မည်",
    sectionTitle: "ကုန်သည်နှင့် ပစ္စည်းအချက်အလက်",
    lblMerchant: "ကုန်သည်",
    lblBusinessType: "လုပ်ငန်းအမျိုးအစား",
    lblPayment: "ငွေပေးချေမှုစည်းကမ်း",
    lblPaymentType: "ငွေပေးချေမှု အမျိုးအစား",
    lblDeclaredValue: "ကြေညာထားသော ပစ္စည်းတန်ဖိုး (ကျပ်)",
    codPolicyNote: "COD စည်းမျဉ်း - ရန်ကုန်အတွင်း ပစ္စည်းတန်ဖိုး ၂၀၀,၀၀၀ ကျပ်အထိ Standard COD ဖြစ်ပြီး၊ ၂၀၀,၀၀၀ ကျပ်ကျော်ပါက Finance အတည်ပြုချက်နှင့် ပစ္စည်းတန်ဖိုး၏ ၂% COD ဝန်ဆောင်ခ လိုအပ်ပါသည်။",
    revisedCodPolicyNote: "COD ဝန်ဆောင်ခ သီးခြားမကောက်ခံပါ။ ရန်ကုန်၊ မန္တလေးနှင့် နေပြည်တော်သို့ ပို့မည့် တန်ဖိုး ကျပ် ၂၀၀,၀၀၀ အထိ Royal Express မဟုတ်သော သတ်မှတ်ချက်ပြည့်မီသည့် ပါဆယ်များအတွက် ငွေကြိုရှင်းနိုင်ပါသည်။",
    lblContact: "ဆက်သွယ်ရန်",
    lblPhone: "ဖုန်းနံပါတ်",
    lblDate: "ရက်စွဲ",
    lblAddress: "လိပ်စာ",
    lblTownship: "မြို့နယ်",
    lblParcels: "အရေအတွက်",
    lblVehicle: "လိုအပ်သော ယာဉ်",
    lblInstructions: "မှတ်ချက် / အထူးညွှန်ကြားချက်",
    phMerchant: "Merchant အမည် သို့ Code ရိုက်ရှာပါ...",
    merchantHint: "Merchant Master ထဲမှ အမည်/Code ကို စာရိုက်ရှာပြီး suggestion ကို ရွေးပါ။",
    merchantUnlinked: "Merchant Master နှင့် တိတိကျကျ မချိတ်ရသေးပါ။",
    refreshMerchants: "Merchant စာရင်း ပြန်ယူမည်",
    loading: "ဒေတာရယူနေပါသည်..."
  }
};

const PICKUP_FORM_BLACK_TEXT_V1_20260817 = true;

const PICKUP_FORM_WHITE_FIELDS_V2_20260817 = true;

const PICKUP_FORM_WHITE_FIELDS_V3_20260817 = true;

const PICKUP_FORM_WHITE_FIELDS_V4_20260817 = true;

export default function PickupFormPage() {
  const language = "en";
const [activeLang, setActiveLang] = useState<"en" | "my">(
    (language === "my" || language === "mm") ? "my" : "en"
  );

  // AppShell Global Language Sync
const t = TRANSLATIONS[activeLang];

  // --- STATE ---
  const [merchants, setMerchants] = useState<any[]>([]);
  const [loadingOptions, setLoadingOptions] = useState(false);
  const [merchantOptionsError, setMerchantOptionsError] = useState("");
  const [autofilling, setAutofilling] = useState(false);
  const [merchantQuery, setMerchantQuery] = useState("");
  const [submittingPickup, setSubmittingPickup] = useState(false);
  const submittingPickupRef = useRef(false);
  const pickupAttemptRef = useRef<{ key: string; id: string; confirmed: boolean } | null>(null);

  const [formData, setFormData] = useState({
    dateFrom: "",
    dateTo: "",
    merchantCode: "",
    businessType: "",
    paymentTerms: "COD",
    paymentType: "COD",
    declaredItemValue: "",
    contactPerson: "",
    phone: "",
    pickupDate: new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Yangon", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date()),
    address: "",
    township: "",
    city: "",
    region: "",
    expectedParcels: "1",
    requiredVehicle: "Bike",
    instructions: ""
  });

  async function refreshMerchants() {
    setLoadingOptions(true);
    setMerchantOptionsError("");
    try {
      const {data,error}=await supabase.rpc("be_get_merchants_dropdown");
      if(error) throw error;
      if(!Array.isArray(data?.options)) throw new Error("Merchant list could not be loaded. Please refresh merchants.");
      setMerchants(data.options);
      setFormData(prev=>prev.merchantCode && !data.options.some((m:any)=>m.value===prev.merchantCode)
        ? {...prev,merchantCode:""} : prev);
    } catch(error:any) {
      setMerchantOptionsError(error?.message || "Merchant list could not be loaded. Please refresh merchants.");
    } finally {
      setLoadingOptions(false);
    }
  }
  useEffect(()=>{void refreshMerchants();},[]);

  const normalizedMerchantText = (value: unknown) =>
    String(value ?? "").normalize("NFC").replace(/[\u200B-\u200D\uFEFF]/g,"").trim().replace(/\s+/g," ").toLocaleLowerCase();

  const findMerchantByQuery = (raw: string) => {
    const q = normalizedMerchantText(raw);
    if (!q) return undefined;
    const matches=merchants.filter(m=>[
      m.value,m.merchant_code,m.label,m.merchant_name,m.business_name,m.sender_name,
      ...(Array.isArray(m.search_names)?m.search_names:[]),
      `${m.label} — ${m.value}`,`${m.label} - ${m.value}`
    ].some(name=>normalizedMerchantText(name)===q));
    return new Set(matches.map(m=>m.value)).size===1 ? matches[0] : undefined;
  };

  const applyMerchant = (selected: any) => {
    if (!selected) return;
    const code = String(selected.value || "").trim();
    setMerchantQuery(String(selected.label || selected.value || ""));
    setAutofilling(true);
    setFormData(prev => ({
      ...prev,
      merchantCode: code,
      businessType: selected.business_type || "",
      paymentTerms: selected.payment_terms || "COD",
      paymentType: "COD",
      contactPerson: selected.contact_person || "",
      phone: selected.phone || "",
      address: selected.address || "",
      township: selected.township || "",
      city: selected.city || "Yangon",
      region: selected.region_state || "Yangon Region"
    }));
    setTimeout(() => setAutofilling(false), 300);
  };

  const clearMerchantLink = () => {
    setFormData(prev => ({
      ...prev,
      merchantCode: "",
      businessType: "",
      paymentTerms: "COD",
      paymentType: "COD",
      declaredItemValue: "",
      contactPerson: "",
      phone: "",
      address: "",
      township: "",
      city: "",
      region: ""
    }));
  };

  const handleMerchantQueryChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    setMerchantQuery(raw);
    const exact = findMerchantByQuery(raw);
    if (exact) applyMerchant(exact);
    else if (formData.merchantCode) clearMerchantLink();
  };

  const resolveMerchantQuery = () => {
    const exact = findMerchantByQuery(merchantQuery);
    if (exact) applyMerchant(exact);
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    setFormData(prev => ({ ...prev, [e.target.name]: e.target.value }));
  };

  // Submit a pickup once; an intentional same-day addition gets a separate ID.
  async function submitPickupRequest() {
    if (submittingPickupRef.current) return;
    if (!formData.merchantCode) {
      alert(activeLang === "my"
        ? "Merchant Master ထဲမှ merchant ကို စာရိုက်ရှာပြီး suggestion တစ်ခု ရွေးပါ။"
        : "Type the merchant name or code and select a matching merchant from the merchant master.");
      return;
    }

    const payload = {
      merchant_code: formData.merchantCode,
      merchant_name: merchants.find(m => m.value === formData.merchantCode)?.merchant_name || merchants.find(m => m.value === formData.merchantCode)?.label,
      contact_person: formData.contactPerson,
      phone: formData.phone,
      pickup_date: formData.pickupDate,
      pickup_address: formData.address,
      pickup_township: formData.township,
      pickup_city: formData.city,
      parcel_count: Number(formData.expectedParcels),
      payment_terms: formData.paymentTerms,
      payment_type: formData.paymentType,
      payment_method: formData.paymentType,
      declared_item_value: Number(formData.declaredItemValue || 0),
      required_vehicle: formData.requiredVehicle,
      remark: formData.instructions
    };

    // Keep the same request token for retries of unchanged form details.
    // The backend returns the existing result if a response was lost.
    const key = JSON.stringify(payload);
    let attempt = pickupAttemptRef.current;
    if (!attempt || attempt.key !== key) {
      attempt = { key, id: crypto.randomUUID(), confirmed: false };
      pickupAttemptRef.current = attempt;
    }
    const submission = attempt;
    const submit = () => supabase.rpc("be_submit_pickup_request", {
      p_payload: {
        ...payload,
        pickup_submission_id: submission.id,
        allow_additional_pickup: submission.confirmed,
      }
    });

    submittingPickupRef.current = true;
    setSubmittingPickup(true);
    try {
      let { data, error } = await submit();
      if (!error && data?.code === "PICKUP_ALREADY_EXISTS" && data?.can_register_additional === true && !submission.confirmed) {
        const confirmed = window.confirm(activeLang === "my"
          ? "ဤကုန်သည်အတွက် ယနေ့ Pickup တစ်ခု ရှိပြီးသားဖြစ်ပါသည်။ ယခင်စာရင်းကို မပြောင်းဘဲ Pickup အသစ် ထပ်မံစာရင်းသွင်းမည်လား။"
          : "A pickup already exists for this merchant/date and ID. Register a separate additional pickup now? The previous pickup will remain unchanged.");
        if (!confirmed) {
          pickupAttemptRef.current = null;
          return;
        }
        submission.confirmed = true;
        ({ data, error } = await submit());
      }
      if (error) {
        alert(error.message);
        return;
      }
      if (data?.ok !== true) {
        alert(data?.message || data?.error || data?.code || "Pickup request could not be submitted. Please check the form and try again.");
        return;
      }
      pickupAttemptRef.current = null;
      const success = activeLang === "my" ? "Pickup တောင်းဆိုမှု အောင်မြင်ပါသည်" : "Pickup request submitted successfully";
      alert(data.pickup_id ? success + " · " + data.pickup_id : success);

      setMerchantQuery("");
      setFormData(prev => ({ ...prev, merchantCode: "", businessType: "", contactPerson: "", phone: "", address: "", township: "", instructions: "" }));
    } catch (error: unknown) {
      alert(error instanceof Error ? error.message : "Could not confirm the pickup submission. Retry the same form to check its result safely.");
    } finally {
      submittingPickupRef.current = false;
      setSubmittingPickup(false);
    }
  }

  // --- STYLING (Matches User Liveups perfectly) ---
  const inputClass = `
    w-full px-4 py-3 rounded-xl appearance-none outline-none transition-all duration-200
    bg-[#061524] text-[#eef8ff] border border-[#1a3a5c] font-medium text-[14px]
    hover:border-[#4ea8de] focus:border-[#f6b84b] focus:ring-1 focus:ring-[#f6b84b]
    disabled:opacity-70 disabled:cursor-not-allowed
    [&::-webkit-calendar-picker-indicator]:filter [&::-webkit-calendar-picker-indicator]:invert
  `;

  const labelClass = "flex items-center text-[13px] text-[#4d7a9b] mb-2";

  return (
    <div data-pickup-form="true" className="min-h-screen bg-[#061524] p-6 md:p-8 text-[#eef8ff] font-['Poppins',sans-serif]">
      <div className="max-w-[1200px] mx-auto space-y-6">

        {/* TOP ACTION BAR */}
        <div className="flex flex-col lg:flex-row justify-between items-start lg:items-end gap-4 bg-[#0b2236] border border-[#1a3a5c] p-6 rounded-2xl shadow-xl">
          <div className="flex gap-4 items-center w-full lg:w-auto">
            <div className="relative">
              <label className={labelClass}><Filter size={14} className="mr-1"/> {t.dateFrom}</label>
              <input type="date" name="dateFrom" value={formData.dateFrom} onChange={handleChange} className={`${inputClass} !py-2.5 w-44`} />
            </div>
            <div className="relative">
              <label className={labelClass}><Filter size={14} className="mr-1"/> {t.dateTo}</label>
              <input type="date" name="dateTo" value={formData.dateTo} onChange={handleChange} className={`${inputClass} !py-2.5 w-44`} />
            </div>
          </div>

          <div className="flex gap-3 w-full lg:w-auto overflow-x-auto pb-1 lg:pb-0">
            {/* FIX 4: Report and Print buttons wired */}
            <button onClick={() => window.open("/reports/pickup-request", "_blank")} className="flex items-center justify-center gap-2 bg-[#1a3a5c] hover:bg-[#254b73] text-[#c8dff0] px-5 py-3 rounded-xl text-sm font-medium transition-colors whitespace-nowrap border border-[#254b73]">
              <Download size={16}/> {t.btnReport}
            </button>
            <button onClick={() => window.print()} className="flex items-center justify-center gap-2 bg-transparent hover:bg-[#1a3a5c] text-[#c8dff0] px-5 py-3 rounded-xl text-sm font-medium transition-colors whitespace-nowrap border border-[#1a3a5c]">
              <Printer size={16}/> {t.btnPrint}
            </button>
            <button type="button" onClick={submitPickupRequest} disabled={submittingPickup} className="flex items-center justify-center gap-2 bg-[#f6b84b] hover:bg-[#e5a93a] text-[#061524] px-6 py-3 rounded-xl text-sm font-bold transition-colors whitespace-nowrap shadow-[0_0_15px_rgba(246,184,75,0.2)] disabled:opacity-50 disabled:cursor-not-allowed">
              <UploadCloud size={18}/> {submittingPickup ? t.loading : t.btnSubmit}
            </button>
          </div>
        </div>

        {/* MAIN FORM CARD */}
        <div className="bg-[#0b2236] border border-[#1a3a5c] rounded-[24px] p-6 md:p-8 shadow-xl relative overflow-hidden">
          {autofilling && <div className="absolute top-0 left-0 h-1 bg-[#f6b84b] w-full animate-pulse z-10" />}

          <div className="flex items-center gap-3 mb-8 border-b border-[#1a3a5c]/50 pb-5">
            <Package className="text-[#4ea8de] h-6 w-6"/>
            <h2 className="text-lg font-bold text-white">{t.sectionTitle}</h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-x-6 gap-y-8">

            {/* ROW 1 */}
            <div>
              <label className={labelClass}>{t.lblMerchant}</label>
              <input
                name="merchantSearch"
                list="pickup-merchant-master-options-v130"
                value={merchantQuery}
                onChange={handleMerchantQueryChange}
                onBlur={resolveMerchantQuery}
                placeholder={loadingOptions ? t.loading : t.phMerchant}
                autoComplete="off"
                disabled={loadingOptions}
                className={`${inputClass} ${formData.merchantCode ? 'border-[#f6b84b]' : ''}`}
              />
              <datalist id="pickup-merchant-master-options-v130">
                {merchants.map(m => (
                  <option key={m.value} value={m.label} />
                ))}
              </datalist>
              <button type="button" onClick={refreshMerchants} disabled={loadingOptions} className="mt-2 text-xs text-[#f6b84b] disabled:opacity-50">
                {t.refreshMerchants}
              </button>
              {merchantOptionsError && <div role="alert" className="mt-2 text-xs text-red-300">{merchantOptionsError}</div>}
              <div className={`mt-2 text-[11px] ${formData.merchantCode ? "text-emerald-300" : "text-slate-400"}`}>
                {formData.merchantCode
                  ? `${merchantQuery} · ${formData.merchantCode}`
                  : merchantQuery.trim() ? t.merchantUnlinked : t.merchantHint}
              </div>
            </div>

            <div>
              <label className={labelClass}>{t.lblBusinessType}</label>
              <input name="businessType" value={formData.businessType} onChange={handleChange} className={inputClass} readOnly />
            </div>

            <div>
              <label className={labelClass}>{t.lblPayment}</label>
              <select name="paymentTerms" value={formData.paymentTerms} onChange={handleChange} className={`${inputClass} cursor-pointer`}>
                <option value="COD" className="!bg-white !text-black" style={{ color: "#000000", backgroundColor: "#ffffff" }}>COD</option>
                <option value="Prepaid" className="!bg-white !text-black" style={{ color: "#000000", backgroundColor: "#ffffff" }}>Prepaid</option>
                <option value="Monthly" className="!bg-white !text-black" style={{ color: "#000000", backgroundColor: "#ffffff" }}>Monthly</option>
              </select>
            </div>

            <div>
              <label className={labelClass}>{t.lblPaymentType}</label>
              <select name="paymentType" value={formData.paymentType} onChange={handleChange} className={`${inputClass} cursor-pointer`}>
                <option value="COD">COD</option>
                <option value="CASH">Cash</option>
                <option value="PREPAID">Prepaid</option>
                <option value="KBZ_PAY">KBZ Pay</option>
                <option value="MMQR">MMQR</option>
                <option value="BANK_TRANSFER">Bank Transfer</option>
                <option value="OTHER">Other</option>
              </select>
            </div>

            <div>
              <label className={labelClass}>{t.lblDeclaredValue}</label>
              <input
                type="number"
                min="0"
                step="1"
                name="declaredItemValue"
                value={formData.declaredItemValue}
                onChange={handleChange}
                className={inputClass}
                placeholder="0"
              />
              {formData.paymentType === "COD" ? (
                <div className="mt-2 rounded-lg border border-[#f6b84b]/30 bg-[#f6b84b]/10 p-2 text-[11px] leading-relaxed text-[#ffd98a]">
                  {revisedFeePolicyApplies() ? t.revisedCodPolicyNote : t.codPolicyNote}
                  <div className="mt-1 text-[#8fb1c7]">
                    Final COD eligibility is confirmed during Data Entry using the parcel delivery region.
                  </div>
                </div>
              ) : null}
            </div>

            {/* ROW 2 */}
            <div>
              <label className={labelClass}>{t.lblContact}</label>
              <input name="contactPerson" value={formData.contactPerson} onChange={handleChange} className={inputClass} />
            </div>

            <div>
              <label className={labelClass}>{t.lblPhone}</label>
              <input name="phone" value={formData.phone} onChange={handleChange} className={inputClass} />
            </div>

            <div>
              <label className={labelClass}>{t.lblDate}</label>
              <input type="date" name="pickupDate" value={formData.pickupDate} onChange={handleChange} className={inputClass} />
            </div>

            {/* ROW 3 */}
            <div className="md:col-span-2">
              <label className={labelClass}>{t.lblAddress}</label>
              <textarea name="address" value={formData.address} onChange={handleChange} rows={3} className={`${inputClass} resize-none`} />
            </div>

            <div className="md:col-span-1">
              <label className={labelClass}>{t.lblTownship}</label>
              <input name="township" value={formData.township} onChange={handleChange} className={inputClass} />
              <div className="text-[13px] text-[#4ea8de] mt-2 font-medium">
                 / {formData.city || "Yangon"} / {formData.region || "Yangon Region"}
              </div>
            </div>

            {/* ROW 4 */}
            <div className="md:col-span-1">
              <label className={labelClass}>{t.lblParcels}</label>
              <input type="number" name="expectedParcels" value={formData.expectedParcels} onChange={handleChange} className={inputClass} />
            </div>

            <div className="md:col-span-1">
              <label className={labelClass}>{t.lblVehicle}</label>
              <select name="requiredVehicle" value={formData.requiredVehicle} onChange={handleChange} className={`${inputClass} cursor-pointer`}>
                <option value="Bike" className="!bg-white !text-black" style={{ color: "#000000", backgroundColor: "#ffffff" }}>Bike</option>
                <option value="Van" className="!bg-white !text-black" style={{ color: "#000000", backgroundColor: "#ffffff" }}>Delivery Van</option>
                <option value="Mini Truck" className="!bg-white !text-black" style={{ color: "#000000", backgroundColor: "#ffffff" }}>Mini Truck</option>
              </select>
            </div>

            <div className="md:col-span-1 hidden md:block"></div>

            {/* ROW 5 */}
            <div className="md:col-span-3">
              <label className={labelClass}>{t.lblInstructions}</label>
              <textarea name="instructions" value={formData.instructions} onChange={handleChange} rows={3} className={`${inputClass} resize-none`} />
            </div>

          </div>
        </div>

      </div>
    </div>
  );
}