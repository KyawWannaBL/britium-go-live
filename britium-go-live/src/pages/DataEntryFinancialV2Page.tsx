import { loadRegistrationStreetMaster } from "@/lib/registrationStreetMaster";
import { registrationAddress, showRegistrationHighwayOptions, type RegistrationAddressParts, type RegistrationStreet } from "@/lib/registrationAddress";
import { HANDOFF_FIELDS, handoffOptionLabel, loadRegistrationHandoffOptions, type RegistrationHandoff, type RegistrationHandoffOptions } from "@/lib/registrationHandoff";
import { collectionPricingForMethod, exactCollectionMismatch, expectedCollectionPreview, validCollectionAmount } from "@/lib/exactCollection";
import { additionalCbmCharge, hasRegistrationCollectionInputs, readRegistrationPricingAudit, registrationCollectionPricing, writeRegistrationPricingAudit, type RegistrationCollectionInputs } from "@/lib/registrationCollectionPricing";
import { registrationMerchantCode, registrationOfficialWayId } from "@/lib/dataEntryRegistrationIdentity";
import WayIdStagingPanel, {type WayIdStagingPanelHandle} from "@/components/workflow/WayIdStagingPanel";
import {readGroupingPickupState, groupingDisposition, groupingProvisionalReference, stageGroupingEditor, type GroupingStage, type GroupingPickupState} from "@/lib/wayIdGroupingClient";
import RegistrationLocationCombobox from "@/components/workflow/RegistrationLocationCombobox";
import { findLocationChoice, regionChoices, townshipChoices, wardsForTownship } from "@/lib/dataEntryLocationChoices";
import { lookupRegistrationRecipient, joinRegistrationPhones, parseRegistrationPhones, primaryRegistrationPhone } from "@/lib/dataEntryRecipientHistory";
import {
  downloadRegistrationBlob,
  MAX_REGISTRATION_UPLOAD_ROWS,
  REGISTRATION_AMOUNT_TYPES as AMOUNT_TYPES,
  REGISTRATION_SERVICES,
  REGISTRATION_TIERS,
  registrationCsv,
  registrationPickupDate,
  type RegistrationMerchant,
  registrationXlsx,
  spreadsheetCsv,
  type RegistrationCells,
} from "@/lib/dataEntryRegistrationSpreadsheet";
import ParcelPhotoGallery from "@/components/parcel/ParcelPhotoGallery";
import ParcelPhotoDownloadButton from "@/components/parcel/ParcelPhotoDownloadButton";
import { royalTariffDestinationKey } from "@/lib/royalTariffDestination";
import { persistDataEntryDrafts } from "@/lib/persistDataEntryDrafts";
import PickupPhotoPolicyControl from "@/components/PickupPhotoPolicyControl";
import { CorporateDataEntryBinding } from "@/components/tariff/CorporateTariffPanel";
import { scopeReadySequences } from "@/lib/waybillPublicationScope";
import DeliveryAddressHistory from "@/components/DeliveryAddressHistory";
import { revisedFeePolicyApplies } from "@/lib/revisedFeePolicy";
import BufferedDataEntryInput from "@/components/BufferedDataEntryInput";
import { approvedRecipientAddress, formatRecipientAddress, mergeAddressLandmarks } from "@/lib/recipientAddress";
import { locationReadiness } from "@/lib/dataEntryLocationReadiness";
import { calculateWithTimeoutRetry } from "@/lib/dataEntryCalculationRetry";
import { consecutivePendingBatches } from "@/lib/dataEntryPendingBatches";
import { resolvePostalCode, searchMasterLocations, type MasterLocationOption } from "@/lib/postalCodeResolver";
import { defaultAmountEntryType } from "@/lib/defaultAmountEntryType";
import { parseLocationReviewWorkbook } from "@/lib/locationReviewWorkbook";
import { memo, useCallback, useLayoutEffect, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Calculator, Download, FileSpreadsheet, Image as ImageIcon, Loader2, Maximize2, Plus, RefreshCw, Save, Upload, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import DataEntryLocationEditor, { type DataEntryLocationResolution } from "@/components/workflow/DataEntryLocationEditor";
import { resolveDeliveryLocation, saveDeliveryLocation, validMyanmarCoordinate, type DeliveryLocation } from "@/lib/deliveryLocationService";
import DataEntryOsBulkImport, { BULK_UPLOAD_PICKUP_ID, SAFE_TRANSACTION_ROWS, type OsBulkPickup, type OsBulkTemplateDownloadHandle, type OsImportApplyPayload, type OsImportRow } from "@/components/workflow/DataEntryOsBulkImport";
import { consolidatedMerchantInput, consolidatedMerchantOptions, isConsolidatedBulkPickup, originalMerchantReference } from "@/lib/consolidatedBulkV115";
import {
  DATA_ENTRY_HANDOFF_STATIONS,
  dataEntryHandoffStationCharge,
  providerRoutingMessage,
  serviceProviderOfficeLabel,
  resolveDataEntryServiceProvider,
  type DataEntryDeliveryMode,
  type DataEntryProviderRouting,
  type DataEntryRouteRegion,
} from "@/lib/dataEntryServiceProviderRouting";
export const BRITIUM_LOCATION_WORKFLOW_V10 = "DATA_ENTRY_BILINGUAL_LOCATION_V10";

export const DATA_ENTRY_PHOTO_LIGHTBOX_BUILD = "BRITIUM_DATA_ENTRY_PHOTO_LIGHTBOX_PROXY_V1_3_20260823";
export const DATA_ENTRY_FINANCIAL_V2_BUILD = "DATA_ENTRY_FINANCIAL_V2_RESTORED_20260816";
export const DATA_ENTRY_WHITE_CONTROLS_BUILD = "BRITIUM_DATA_ENTRY_WHITE_CONTROLS_V1_20260826";
export const DATA_ENTRY_PHOTO_REVIEW_BUILD = "BRITIUM_DATA_ENTRY_PHOTO_REVIEW_V2_20260825";
export const DATA_ENTRY_PHOTO_URL_REFRESH_BUILD = "BRITIUM_DATA_ENTRY_PHOTO_URL_REFRESH_V1_20260825";
export const DATA_ENTRY_FINANCE_GOVERNANCE_BUILD = "DATA_ENTRY_FINANCE_GOVERNANCE_V4_20260817";
export const PAYMENT_SETTLEMENT_RULE = "DECLARED_DELIVERY_PLUS_BACKEND_SURCHARGES_V61_9_1";
export const DATA_ENTRY_TARIFF_AUTOCOMPLETE_BUILD = "BRITIUM_DATA_ENTRY_TARIFF_AUTOCOMPLETE_V1_20260826";
export const DATA_ENTRY_REGISTRATION_EXPORT_BUILD = "BRITIUM_DATA_ENTRY_REGISTRATION_EXPORT_TIMELINE_V12_9";
export const DATA_ENTRY_FINANCE_RECONCILIATION_BUILD = "DATA_ENTRY_FINANCE_RECONCILIATION_V13_2_20260902";
export const DATA_ENTRY_BULK_ACTIONS_BUILD = "DATA_ENTRY_EXTRA_REGISTRATION_BULK_ACTIONS_V14_20260902";
export const DATA_ENTRY_OS_SOFTCOPY_IMPORT_BUILD = "DATA_ENTRY_OS_MULTI_PICKUP_IMPORT_V16_20260903";
export const DATA_ENTRY_PROVIDER_ROUTING_BUILD = "DATA_ENTRY_DELIVERY_ROUTING_WAYPLAN_REGIONS_V19_20260903";
export const DATA_ENTRY_PHONE_HISTORY_PROGRESS_BUILD = "DATA_ENTRY_PHONE_HISTORY_PROGRESS_V81_20260920";
export const DATA_ENTRY_SPLIT_WORKSPACE_BUILD = "DATA_ENTRY_SPLIT_RECYCLED_EDITOR_GRID_V82_20260920";
export const DATA_ENTRY_COMPACT_RECYCLED_FORM_BUILD = "DATA_ENTRY_COMPACT_RECYCLED_FORM_V83_20260920";
export const DATA_ENTRY_FULL_REGISTRATION_LAYOUT_BUILD = "DATA_ENTRY_FULL_REGISTRATION_LAYOUT_V85_20260920";
export const DATA_ENTRY_OPERATOR_WORKFLOW_BUILD = "DATA_ENTRY_OPERATOR_WORKFLOW_V86_20260920";
export const DATA_ENTRY_PHOTO_INLINE_ENTRY_BUILD = "DATA_ENTRY_PHOTO_INLINE_ENTRY_V88_20260920";
export const DATA_ENTRY_PERFORMANCE_V40 = "DATA_ENTRY_PERFORMANCE_V40";
export const DATA_ENTRY_INPUT_LATENCY_V42 = "DATA_ENTRY_INPUT_LATENCY_V42";
export const DATA_ENTRY_INTERACTIVE_LATENCY_V49 = "DATA_ENTRY_INTERACTIVE_LATENCY_V49";
const LOCATION_VALIDATION_BATCH_SIZE = 4;
const TOWNSHIP_SEARCH_DEBOUNCE_MS = 180;

// Only wrap explicitly read-only requests. Never replay a registration, reservation,
// financial posting, or scan after an uncertain network response.
function transientDataEntryReadFailure(response:any):boolean {
  const error=response?.error;
  if(!error)return false;
  const status=Number(response.status||0);
  const code=String(error.code||"");
  const message=String(error.message||"");
  return [502,503,504,520,522,523,524].includes(status)
    ||code==="57014"||/^08[0-9A-Z]{3}$/.test(code)
    ||/failed to fetch|networkerror|network request failed|connection refused|statement timeout/i.test(message);
}
async function retryDataEntryRead<T extends {data?:any;error?:any;status?:number}>(request:()=>PromiseLike<T>):Promise<T>{
  const result=await request();
  if(!transientDataEntryReadFailure(result))return result;
  await new Promise(resolve=>setTimeout(resolve,1000+Math.floor(Math.random()*500)));
  return await request();
}

function yieldToBrowser(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof window !== "undefined" && typeof window.requestAnimationFrame === "function") {
      window.requestAnimationFrame(() => resolve());
    } else {
      setTimeout(resolve, 0);
    }
  });
}

const COLLECTION_METHOD_MY: Record<AmountType,string> = {
  ITEM_PRICE_PLUS_DECLARED_DELIVERY:"ပစ္စည်းတန်ဖိုး + သတ်မှတ်ထားသော ပို့ဆောင်ခ",
  DELIVERY_CHARGE_ONLY:"ပို့ဆောင်ခသာ",
  EXACT_COLLECTION_AMOUNT:"အတိအကျ ကောက်ခံရမည့်ငွေပမာဏ",
};

type AmountType = typeof AMOUNT_TYPES[number];

type TariffOption = {
  destination_key: string;
  destination_name: string;
  standard_rate_mmk: number;
  special_rate_mmk: number | null;
  rack_code: string | null;
  provider_code: string;
  provider_name: string;
};

type ProviderOption = {
  provider_code: string;
  display_name: string;
  provider_type: string;
  active_tariff_count: number;
};

type MerchantTierAccess = {
  merchant_id: string;
  registered: boolean;
  profile_tier: string;
  resolved_customer_tier: string;
  can_select_tier: boolean;
  can_override_profile_tier: boolean;
  tier_rules: Record<string, any>;
};

function tariffRate(option: TariffOption, tier: string): number {
  const specialTier = ["ROYAL", "COMMITMENT"].includes(String(tier || "").toUpperCase());
  return specialTier && option.special_rate_mmk != null
    ? Number(option.special_rate_mmk)
    : Number(option.standard_rate_mmk);
}

type Pickup = {
  payment_type?: string;
  pickup_id: string;
  merchant_id: string;
  merchant_code?: string;
  merchant_name: string;
  township: string;
  city: string;
  expected_parcels: number;
  verified_parcels: number;
  registered_parcels: number;
  pickup_date: string;
  created_at: string;
  pickup_status: string;
  workflow_stage: string;
};

type RegistrationGridTarget = { pickup_id:string; parcel_sequence:number; delivery_way_id:string };

type ParcelRow = {
  groupingManaged?: boolean;
  grouping?: GroupingStage;
  groupingDirty?: boolean;
  registrationExists?: boolean;
  registrationVersion?: string;
  waybillPublished?: boolean;
  sourceMerchantName?: string;
  sourceMerchantCode?: string;
  sourceWayId?: string;
  warehouseHeld?: boolean;
  warehouseHoldReason?: string;
  warehouseLatestReview?: string;
  warehouseReviewSubmittedAt?: string;
  warehouseSourceSerial?: number;
  warehouseSourceSurcharge?: number | "";
  pickup_id: string;
  parcel_sequence: number;
  delivery_way_id: string;
  proof_url: string;
  proof_ref: string;
  photo_status: string;
  recipient_name: string;
  recipient_phone: string;
  township: string;
  delivery_address: string;
  merchantLabelAddress?: string;
  addressLandmarks?: string[];
  addressNeedsReview?: boolean;
  weight_kg: number | "";
  evidenceWeightKg?: number | "";
  customer_tier: string;
  tier_override: boolean;
  service_provider_code: string;
  service_type: string;
  amount_entry_type: AmountType;
  item_price: number | "";
  delivery_charges: number | "";
  merchant_stated_total_amount: number | "";
  cbm_surcharge: number | "";
  collectionPricing?: RegistrationCollectionInputs;
  registrationHandoff?: RegistrationHandoff;
  addressParts?: RegistrationAddressParts;
  other_surcharge: number | "";
  merchant_payable_charges: number | "";
  other_merchant_credits: number | "";
  remarks: string;
  calculating: boolean;
  checking: boolean;
  calculation: Record<string, any>;
  message: string;
  photoReviewed: boolean;
  photoUnavailableAcknowledged: boolean;
  photoReviewStatus: string;
  photoRejectionReason: string;
  photoRejectionNote: string;
  photoReviewBusy: boolean;
  photoTemporaryWaiver: boolean;
  photoTemporaryWaiverReason: string;
  isAdditionalRegistration: boolean;
  importedFromOs: boolean;
  sourceFileName: string;
  sourceRowNumber: number | null;
  sourceRowCount: number | null;
  masterRegionId?: number | null;
  masterTownshipId?: number | null;
  sourceWard: string;
  sourcePostalCode: string;
  photoEvidenceMode: "PICKER_PHOTO" | "OS_SOFTCOPY";
  photoBypassReason: string;
  deliveryRegion: DataEntryRouteRegion;
  deliveryMode: DataEntryDeliveryMode;
  handoffStationCode: string;
  handoffStationName: string;
  locationStatus: DataEntryLocationResolution;
  locationCandidate?: DeliveryLocation | null;
  saved: boolean;
  skipped?: boolean;
  calculationFailed?: boolean;
  historyAutoFilled?: Partial<Pick<ParcelRow,"recipient_name"|"delivery_address"|"township"|"sourceWard"|"sourcePostalCode">>;
  historyLookupStatus?: "IDLE" | "CHECKING" | "MATCHED" | "NO_MATCH" | "ERROR";
  historyMatchCount?: number;
  historyMatchWayId?: string;
  historyMatchedAt?: string;
};

function groupingLocked(row:ParcelRow) {
  return Boolean(row.warehouseHeld || (row.grouping && (!row.grouping.owned || row.grouping.status==="FINALIZED")));
}
function groupingStatusLabel(row:ParcelRow) {
  if(row.warehouseHeld)return "WAREHOUSE-HELD · REVIEW REQUIRED";
  if(row.saved)return "REGISTERED";
  if(row.grouping?.status==="FINALIZED")return "FINALIZED — REFRESH";
  if(row.grouping?.status==="RESERVED")return row.groupingDirty?"RESERVED — UNSAVED CORRECTION":"RESERVED — AWAITING CONFIRMATION";
  if(row.grouping?.status==="STAGED")return row.groupingDirty?"STAGED — UNSAVED CHANGES":row.grouping.owned?"STAGED":"STAGED BY OTHER STAFF";
  return row.skipped?"PENDING":"DRAFT";
}
type ImportedLocationUpdate = {
  pickupId: string;
  parcelSequence: number;
  patch: Partial<ParcelRow>;
  expectedStatuses?: DataEntryLocationResolution[];
  address?: Pick<ParcelRow, "delivery_address" | "township">;
};

type BulkImportDraft = {
  pickupId: string;
  fileName: string;
  rows: ParcelRow[];
  tierAccess: MerchantTierAccess;
  saved: boolean;
};

const inputClass =
  "w-full rounded-lg border border-[#1a3a5c] bg-white px-3 py-2 text-[12px] font-semibold text-black placeholder:text-slate-500 outline-none focus:border-[#f6b84b]";
const labelClass = "mb-1 block text-[10px] font-black uppercase tracking-[0.12em] text-[#7aa7c6]";
const serverClass = "rounded-lg border border-[#1a3a5c] bg-[#0b2236] px-3 py-2 text-[12px] text-[#8fd3ff]";

function text(value: unknown): string { return value == null ? "" : String(value); }
function num(value: unknown): number { const n = Number(value); return Number.isFinite(n) ? n : 0; }
function positiveInt(value: unknown): number { const n = Math.trunc(num(value)); return n > 0 ? n : 0; }
function requestedParcelCount(pickup: Pickup): number {
  return Math.max(positiveInt(pickup.expected_parcels),0);
}
function authorizedParcelCount(pickup: Pickup, observed = 0): number {
  return Math.max(requestedParcelCount(pickup),positiveInt(pickup.verified_parcels),positiveInt(pickup.registered_parcels),positiveInt(observed));
}
function pickupWorkspaceSummary(pickup: Pickup | null, rows: ParcelRow[], ready: boolean) {
  const count=(value: unknown)=>Math.max(0,Math.trunc(Number(value)||0));
  const registered=ready?rows.filter(row=>row.saved).length:count(pickup?.registered_parcels);
  const total=ready?rows.length:Math.max(count(pickup?.expected_parcels),count(pickup?.verified_parcels),registered);
  return {registered,total,remaining:Math.max(0,total-registered)};
}
function yangonDateKey(value: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Yangon", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(value);
  const part=(type:string)=>parts.find((item)=>item.type===type)?.value||"";
  return `${part("year")}-${part("month")}-${part("day")}`;
}
function pickupDateKey(pickup: Pickup): string {
  const explicit=text(pickup.pickup_date).trim();
  if(/^\d{4}-\d{2}-\d{2}/.test(explicit)) return explicit.slice(0,10);
  const created=text(pickup.created_at).trim();
  if(!created) return "";
  const date=new Date(created);
  return Number.isNaN(date.getTime())?"":yangonDateKey(date);
}
function money(value: unknown): string {
  if (value === "" || value == null) return "—";
  const n = Number(value);
  return Number.isFinite(n) ? n.toLocaleString("en-US") + " Ks" : text(value);
}
function requestId(prefix: string): string {
  const id = typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : String(Date.now()) + "-" + Math.random().toString(16).slice(2);
  return prefix + ":" + id;
}
function canonicalWayId(pickupId: string, sequence: number): string {
  return `${pickupId}-${String(sequence).padStart(3,"0")}`;
}
function routeForRow(row: ParcelRow, options: TariffOption[]): DataEntryProviderRouting {
  return resolveDataEntryServiceProvider(row.township,row.delivery_address,options,{
    fallbackUnknownToRoyal:true,
    itemPrice:row.item_price, requestedProvider:row.service_provider_code,ward:row.sourceWard,postalCode:row.sourcePostalCode,
    region:row.masterRegionId==null?undefined:regionChoices[row.masterRegionId]?.english,
  });
}
function automaticDeliveryCharge(row: ParcelRow, options: TariffOption[]): number | null {
  if (row.waybillPublished) return null;
  const route = routeForRow(row, options);
  if (route.stationRequired) {
    return row.delivery_charges === "" ? dataEntryHandoffStationCharge(row.handoffStationCode) : null;
  }
  if (isExact(row.amount_entry_type) || !route.option) return null;
  const rate = tariffRate(route.option as TariffOption, row.customer_tier);
  if (!Number.isFinite(rate) || rate < 0) return null;
  if (route.reason === "EXPLICIT_ROYAL_DAGON" && Number(row.delivery_charges) !== rate) return rate;
  return row.delivery_charges === "" ? rate : null;
}
function rowWithAutomaticCharge(row:ParcelRow,options:TariffOption[]):ParcelRow {
  const charge=automaticDeliveryCharge(row,options);
  return charge===null?row:{...row,delivery_charges:charge};
}
function readyForAutomaticQuote(row:ParcelRow,pickup:Pickup,options:TariffOption[]) {
  if(row.saved||row.skipped||row.waybillPublished||!row.recipient_name.trim()||!row.delivery_address.trim()||
    !row.recipient_phone.trim()||!(Number(row.weight_kg)>0)||!routeReady(row,options)) return false;
  if(isConsolidatedBulkPickup(pickup)&&!consolidatedMerchantInput(pickup,row)) return false;
  if(isExact(row.amount_entry_type)) return validCollectionAmount(row.merchant_stated_total_amount)!==null;
  if(row.collectionPricing?.collectionOverride!==undefined&&row.collectionPricing.collectionOverride!=="") return true;
  return row.delivery_charges!==""&&(row.amount_entry_type==="DELIVERY_CHARGE_ONLY"||row.item_price!=="");
}
function codFeePreview(codValue: unknown, paymentType: unknown = "COD") {
  const cod = Math.max(0, num(codValue));
  const normalizedPayment = text(paymentType).trim().toUpperCase().replace(/[ -]/g, "_");
  // T&C: 2% applies only to Advance Settlement over MMK 200,000.
  if ((normalizedPayment === "CASH_ADVANCE_ON" || normalizedPayment === "CASH_ADVANCE") && cod > 200000) {
    return { amount: Math.round(cod * 0.02), rate: 0.02, status: "ADVANCE_SETTLEMENT_2_PERCENT_ABOVE_200000" };
  }
  if (cod <= 100000) return { amount: 0, rate: 0, status: "COD_FEE_FREE_0_TO_100000" };
  if (cod <= 300000) return { amount: 200, rate: 0, status: "COD_FEE_FLAT_200_PER_PARCEL_100001_TO_300000" };
  return { amount: Math.round(cod * 0.002), rate: 0.002, status: "COD_FEE_0_2_PERCENT_ABOVE_300000" };
}
function routingPatch(route: DataEntryProviderRouting,row: ParcelRow): Partial<ParcelRow> {
  return {
    township:route.township||row.township,
    service_provider_code:route.providerCode,
    deliveryRegion:route.routeRegion,
    deliveryMode:route.deliveryMode,
    locationStatus:route.routeRegion==="UNRESOLVED"
      ?"PENDING"
      :route.mapRequired
      ?row.locationStatus==="NOT_REQUIRED"?"PENDING":row.locationStatus
      :"NOT_REQUIRED",
    ...(route.stationRequired
      ?{}
      :{handoffStationCode:"",handoffStationName:""}),
  };
}
function handoffStationReady(row: ParcelRow,route: DataEntryProviderRouting): boolean {
  if(!route.stationRequired) return true;
  if(!DATA_ENTRY_HANDOFF_STATIONS.some((station)=>station.code===row.handoffStationCode)) return false;
  const charge=row.delivery_charges===""?dataEntryHandoffStationCharge(row.handoffStationCode):row.delivery_charges;
  return row.handoffStationName.trim().length>=3 && charge!==null && Number.isSafeInteger(Number(charge)) && Number(charge)>=0;
}
function routeReady(row: ParcelRow, options: TariffOption[]): boolean {
  const route=routeForRow(row,options);
  return Boolean(route.providerCode)
    && handoffStationReady(row,route);
}
function normalizePickup(row: any): Pickup | null {
  const pickupId = text(row?.pickup_id || row?.pickup_way_id).trim();
  if (!pickupId) return null;
  return {
    pickup_id: pickupId,
    payment_type: text(row?.payment_type || row?.payment_method || row?.payment_terms || "COD"),
    merchant_id: text(row?.merchant_id || row?.merchant_code).trim().toUpperCase(),
    merchant_code: text(row?.merchant_code).trim().toUpperCase() || undefined,
    merchant_name: text(row?.merchant_name).trim(),
    township: text(row?.township).trim(),
    city: text(row?.city).trim(),
    expected_parcels: positiveInt(row?.expected_parcels || row?.parcel_count),
    verified_parcels: positiveInt(row?.verified_parcels || row?.photo_parcels),
    registered_parcels: positiveInt(row?.registered_parcels || row?.registered_parcel_count),
    pickup_date: text(row?.pickup_date).trim(),
    created_at: text(row?.created_at).trim(),
    pickup_status: text(row?.pickup_status).trim(),
    workflow_stage: text(row?.workflow_stage).trim(),
  };
}
function proofUrl(row: any): string {
  return text(row?.current_photo_url || row?.proof_photo_url || row?.proof_photo_path || row?.photo_url || row?.cargo_photo_url || row?.parcel_photo_url || row?.proof_url || row?.payload?.proof_photo_data_url).trim();
}
function approvedPhoto(row: any): boolean {
  const status=text(row?.review_status || row?.photo_status || row?.status || row?.payload?.photo_check_status).toUpperCase();
  return ["APPROVED","APPROVED_AFTER_REUPLOAD","PHOTO_APPROVED","VERIFIED"].includes(status);
}
async function displayPhotoUrl(rawValue: string): Promise<string> {
  const raw=text(rawValue).trim();
  if (!raw) return "";
  if (/^(data:|blob:)/i.test(raw)) return raw;

  const fallbackBuckets=["pickup-parcel-proofs","rider-proofs","ops-photos"];
  let explicitBucket="";
  let objectPath="";

  try {
    const parsed=new URL(raw, typeof window!=="undefined"?window.location.origin:"https://localhost");
    const storageMatch=parsed.pathname.match(/\/(?:supabase\/)?storage\/v1\/object\/(?:public|sign|authenticated)\/([^/]+)\/(.+)$/i);
    if (storageMatch) {
      explicitBucket=decodeURIComponent(storageMatch[1]);
      objectPath=storageMatch[2].split("?")[0].split("#")[0].split("/").map((part)=>decodeURIComponent(part)).join("/");
    } else if (/^https?:/i.test(raw)) {
      return raw;
    }
  } catch {
    objectPath=raw.replace(/^\/+/, "");
  }

  const clean=(objectPath||raw).replace(/^\/+/, "");
  const buckets=explicitBucket?[explicitBucket]:fallbackBuckets;
  for (const bucket of buckets) {
    const normalized=clean.startsWith(bucket+"/")?clean.slice(bucket.length+1):clean;
    if (!normalized) continue;
    const signed=await (supabase as any).storage.from(bucket).createSignedUrl(normalized, 60*60);
    if (!signed.error && signed.data?.signedUrl) return signed.data.signedUrl;
  }
  return "";
}
function dataEntryProofDisplayUrl(value: unknown): string {
  const raw = text(value).trim();
  if (!raw || typeof window === "undefined") return raw;
  try {
    const parsed = new URL(raw, window.location.origin);
    if (parsed.hostname.endsWith(".supabase.co") && /\/storage\/v1\//.test(parsed.pathname)) return window.location.origin + "/supabase" + parsed.pathname + parsed.search;
    return parsed.href;
  } catch { return raw; }
}

function isExact(type: AmountType) {
  return type === "EXACT_COLLECTION_AMOUNT";
}
function envelope(data: any) {
  const object=data&&typeof data==="object"?data:{};
  const nested="data" in object;
  return {
    ok:object.ok!==false,
    data:nested?(object.data||{}):object,
    errors:Array.isArray(object.errors)?object.errors:[],
    warnings:Array.isArray(object.warnings)?object.warnings:[],
    raw:data,
  };
}
function receiverQuoteMismatch(row: ParcelRow, quote: Record<string, any>): string | null {
  if (isExact(row.amount_entry_type)) return exactCollectionMismatch(row.amount_entry_type,row.merchant_stated_total_amount,quote.cod_amount);
  const receiverPaid = ['ITEM_PRICE_PLUS_DECLARED_DELIVERY', 'TOTAL_AMOUNT_INCLUDING_DELIVERY', 'DELIVERY_CHARGE_ONLY'].includes(row.amount_entry_type);
  if (!receiverPaid || quote.validation_status === 'ERROR') return null;
  const surcharges = Number(quote.backend_calculated_delivery_surcharges);
  const cod = Number(quote.cod_amount);
  const declared = Number(row.delivery_charges);
  const item = row.amount_entry_type === 'DELIVERY_CHARGE_ONLY' ? 0 : Number(row.item_price);
  // Incomplete RPC responses are handled by the server's own validation. Only compare numbers when every required component is present.
  if (![surcharges, cod, declared, item].every(Number.isFinite)) return null;
  const expected = item + declared + surcharges;
  if (Math.abs(cod - expected) > 0.01) {
    return `Receiver total mismatch: backend returned ${cod} MMK, but item + delivery + surcharges = ${expected} MMK. Recalculate; do not save or settle this parcel.`;
  }
  return null;
}
function envelopeMessage(v: any): string {
  const e = Array.isArray(v.errors) ? v.errors.map((x: any) => x?.message).filter(Boolean) : [];
  const w = Array.isArray(v.warnings) ? v.warnings.map((x: any) => x?.message).filter(Boolean) : [];
  return e.join(" ") || w.join(" ") || text(v.data?.validation_message);
}
function payload(row: ParcelRow, pickup: Pickup) {
  const collectionPricing=collectionPricingForMethod(row.amount_entry_type,row.collectionPricing);
  const {numbers: [primary, secondary]} = parseRegistrationPhones(row.recipient_phone);
  const p: Record<string, unknown> = {
    pickup_id: row.pickup_id,
    parcel_sequence: row.parcel_sequence,
    delivery_way_id: row.delivery_way_id || canonicalWayId(row.pickup_id,row.parcel_sequence),
    merchant_id: pickup.merchant_id || null,
    source_merchant_name: consolidatedMerchantInput(pickup,row) || null,
    source_way_id: row.sourceWayId || null,
    recipient_name: row.recipient_name || null,
    recipient_phone: primary || null,
    recipient_phone_2: secondary || null,
    township: row.township || null,
    delivery_address: row.delivery_address || null,
    weight_kg: row.weight_kg === "" ? null : Number(row.weight_kg),
    customer_tier: row.customer_tier || "STANDARD",
    customer_tier_override: row.tier_override,
    service_provider_code: row.service_provider_code || null,
    delivery_region: row.deliveryRegion === "UNRESOLVED" ? null : row.deliveryRegion,
    delivery_route_mode: row.deliveryMode === "UNRESOLVED" ? null : row.deliveryMode,
    location_required: row.deliveryMode === "DOORSTEP_MAP",
    handoff_station_code: row.handoffStationCode || null,
    handoff_station_name: row.handoffStationName || null,
    ...(row.deliveryMode==="HIGHWAY_BUS_STATION"?{handoff_delivery_charge:row.delivery_charges===""?null:Number(row.delivery_charges)}:{}),
    service_type: row.service_type || "STANDARD",
    amount_entry_type: row.amount_entry_type,
    item_price: row.item_price === "" ? null : Number(row.item_price),
    delivery_charges: row.delivery_charges === "" ? null : Number(row.delivery_charges),
    merchant_stated_total_amount: row.merchant_stated_total_amount === "" ? null : Number(row.merchant_stated_total_amount),
    additional_customer_charge: 0,
    cbm_surcharge: row.cbm_surcharge === "" ? 0 : Number(row.cbm_surcharge),
    other_surcharge: row.other_surcharge === "" ? 0 : Number(row.other_surcharge),
    merchant_payable_charges: row.merchant_payable_charges === "" ? 0 : Number(row.merchant_payable_charges),
    other_merchant_credits: row.other_merchant_credits === "" ? 0 : Number(row.other_merchant_credits),
    remarks: row.remarks || null,
    ...(row.addressParts ? {registration_address_parts:row.addressParts} : {}),
    ...(row.registrationHandoff ? {registration_handoff:row.registrationHandoff} : {}),
    ...(collectionPricing&&hasRegistrationCollectionInputs(collectionPricing)?{collection_pricing_input:collectionPricing}:{}),
    os_softcopy_import: row.importedFromOs,
    os_source_file_name: row.sourceFileName || null,
    source_row_number: row.sourceRowNumber,
    source_row_count: row.sourceRowCount,
    photo_evidence_mode: row.photoEvidenceMode,
    photo_bypass: row.photoUnavailableAcknowledged,
    photo_bypass_reason: row.photoBypassReason || null,
  };
  if (isExact(row.amount_entry_type)) { p.item_price = null; p.delivery_charges = null; }
  else if (row.amount_entry_type === "DELIVERY_CHARGE_ONLY") { p.item_price = null; p.merchant_stated_total_amount = null; }
  else p.merchant_stated_total_amount = null;
  return p;
}

function addressLabelPatch(label: string, row: Pick<ParcelRow, "township" | "remarks" | "addressLandmarks">) {
  const formatted = formatRecipientAddress(label, row.township);
  return {
    merchantLabelAddress: label,
    delivery_address: formatted.address,
    remarks: mergeAddressLandmarks(row.remarks, row.addressLandmarks ?? [], formatted.landmarks),
    addressLandmarks: formatted.landmarks,
    addressNeedsReview: formatted.needsReview,
  };
}

function prepareDraftAddress(row: ParcelRow): ParcelRow {
  if (row.saved || row.waybillPublished || row.merchantLabelAddress !== undefined || !row.delivery_address) return row;
  const address = addressLabelPatch(row.delivery_address, row);
  return {
    ...row,
    ...address,
    ...(address.delivery_address !== row.delivery_address ? { locationCandidate: null, locationStatus: "PENDING" } : {}),
  };
}

function parcelRowFromProof(
  pickup: Pickup,
  tierAccess: MerchantTierAccess,
  proof: any,
  sequence: number
): ParcelRow {
  const rawAmountType=text(proof.amount_entry_type).toUpperCase();
  const legacyOpaque=rawAmountType==="OPAQUE_COD_COLLECTION";
  const editableAmountType=(legacyOpaque
    ? "EXACT_COLLECTION_AMOUNT"
    : AMOUNT_TYPES.includes(rawAmountType as AmountType)
      ? rawAmountType
      : defaultAmountEntryType(proof.financial_quote?.source_merchant_name || proof.merchant_id || pickup.merchant_id)) as AmountType;
  const savedTier=text(proof.customer_tier).toUpperCase();
  const customerTier=savedTier||tierAccess.resolved_customer_tier||"STANDARD";
  const legacyAdditional=num(proof.additional_customer_charge);
  const proofReviewStatus=text(proof.proof_check_status||proof.verification_status||"PENDING_REVIEW").toUpperCase();
  const storedPhotoMode=text(proof.photo_evidence_mode||proof.financial_quote?.photo_evidence_mode).toUpperCase();
  const importedFromOs=Boolean(
    proof.source_file_name||proof.os_imported_at||proof.financial_quote?.os_softcopy_import
  );
  const temporaryPhotoWaiver=Boolean(proof.raw_payload?.photo_skipped || proof.raw_payload?.temporary_photo_waiver);
  const temporaryPhotoWaiverReason=text(proof.raw_payload?.photo_skip_reason || proof.raw_payload?.temporary_photo_waiver_reason);
  const photoEvidenceMode:ParcelRow["photoEvidenceMode"]=storedPhotoMode==="OS_SOFTCOPY"?"OS_SOFTCOPY":"PICKER_PHOTO";
  const originalName=originalMerchantReference(proof.financial_quote?.source_merchant_name)
    || originalMerchantReference(proof.raw_payload?.source_merchant_name);
  const storedRemarks=text(proof.remarks||proof.remark);
  const pricingAudit=storedRemarks.includes("[[BRITIUM_COLLECTION_V1:")?readRegistrationPricingAudit(storedRemarks):null;
  const originalPricing=pricingAudit?.original;
  return prepareDraftAddress({
    pickup_id:pickup.pickup_id,
    parcel_sequence:sequence,
    delivery_way_id:text(proof.delivery_way_id)||canonicalWayId(pickup.pickup_id,sequence),
    sourceMerchantName:isConsolidatedBulkPickup(pickup)
      ? originalName || originalMerchantReference(proof.merchant_id)
      : text(proof.financial_quote?.source_merchant_name || proof.merchant_id),
    sourceMerchantCode:originalMerchantReference(proof.financial_quote?.source_merchant_code
      || proof.raw_payload?.source_merchant_code || (proof.saved_at ? proof.merchant_id : "")),
    sourceWayId:text(proof.financial_quote?.source_way_id || proof.raw_payload?.source_way_id),
    proof_url:text(proof.__proof_url),
    proof_ref:text(proof.__proof_ref),
    photo_status:text(proof.review_status||proof.photo_status||proof.status||"PENDING_REVIEW").toUpperCase(),
    recipient_name:text(proof.recipient_name),
    recipient_phone:joinRegistrationPhones(text(proof.recipient_phone||proof.contact_no_1),text(proof.contact_no_2||proof.recipient_phone_2)),
    township:text(proof.township||pickup.township),
    delivery_address:text(proof.saved_at
      ? proof.recipient_address ?? proof.delivery_address
      : proof.delivery_address || proof.recipient_address),
    weight_kg:proof.actual_weight_kg??proof.parcel_weight_kg??proof.weight_kg??"",
    evidenceWeightKg:proof.actual_weight_kg??proof.parcel_weight_kg??proof.weight_kg??"",
    customer_tier:customerTier,
    tier_override:Boolean(tierAccess.registered && tierAccess.profile_tier && customerTier!==tierAccess.profile_tier && tierAccess.can_override_profile_tier),
    service_provider_code:text(proof.service_provider_code||proof.financial_quote?.service_provider_code).toUpperCase(),
    service_type:text(proof.service_type||proof.financial_quote?.service_type||"STANDARD").toUpperCase(),
    amount_entry_type:originalPricing?.amountType??editableAmountType,
    item_price:originalPricing?.item??proof.item_price??"",
    delivery_charges:originalPricing?.delivery??proof.financial_quote?.handoff_delivery_charge??proof.delivery_charges??proof.delivery_fee??"",
    merchant_stated_total_amount:originalPricing?.exact??proof.merchant_stated_total_amount??"",
    cbm_surcharge:originalPricing?.legacyCbm??proof.cbm_surcharge??0,
    collectionPricing:originalPricing?.inputs,
    addressParts:proof.registration_address_parts && Object.keys(proof.registration_address_parts).length ? proof.registration_address_parts : undefined,
    registrationHandoff:proof.registration_handoff && Object.keys(proof.registration_handoff).length ? proof.registration_handoff : undefined,
    other_surcharge:proof.other_surcharge??0,
    merchant_payable_charges:proof.merchant_payable_charges??0,
    other_merchant_credits:proof.other_merchant_credits??0,
    remarks:pricingAudit?.remarks??storedRemarks,
    calculating:false,
    checking:false,
    calculation:{...(proof.financial_quote&&typeof proof.financial_quote==="object"?proof.financial_quote:{}),
      ...(originalPricing?.details?{registration_collection:originalPricing.details}:{})},
    message:[
      legacyOpaque?"Legacy unclassified COD was converted to Exact Collection Amount; the total amount is unchanged.":"",
      legacyAdditional>0?`Legacy additional customer charge ${money(legacyAdditional)} is retired and will be reset to 0 on the next save.`:"",
    ].filter(Boolean).join(" "),
    photoReviewed:temporaryPhotoWaiver||["APPROVED","APPROVED_AFTER_REUPLOAD","PHOTO_APPROVED","VERIFIED","RIDER_VERIFIED"].includes(proofReviewStatus),
    photoUnavailableAcknowledged:photoEvidenceMode==="OS_SOFTCOPY",
    photoReviewStatus:temporaryPhotoWaiver?"PHOTO_SKIPPED":proofReviewStatus,
    photoRejectionReason:text(proof.rejection_reason),
    photoRejectionNote:text(proof.review_note),
    photoReviewBusy:false,
    photoTemporaryWaiver:temporaryPhotoWaiver,
    photoTemporaryWaiverReason:temporaryPhotoWaiverReason||"",
    isAdditionalRegistration:sequence>requestedParcelCount(pickup),
    importedFromOs,
    sourceFileName:text(proof.source_file_name||proof.financial_quote?.os_source_file_name),
    sourceRowNumber:positiveInt(proof.source_row_number||proof.financial_quote?.source_row_number)||null,
    sourceRowCount:positiveInt(proof.source_row_count||proof.financial_quote?.source_row_count)||null,
    sourceWard:text(proof.financial_quote?.source_ward),
    sourcePostalCode:text(proof.financial_quote?.source_postal_code),
    photoEvidenceMode,
    photoBypassReason:text(proof.photo_bypass_reason||proof.financial_quote?.photo_bypass_reason),
    deliveryRegion:text(proof.delivery_region||proof.financial_quote?.delivery_region||"UNRESOLVED").toUpperCase() as DataEntryRouteRegion,
    deliveryMode:text(proof.delivery_route_mode||proof.financial_quote?.delivery_route_mode||"UNRESOLVED").toUpperCase() as DataEntryDeliveryMode,
    handoffStationCode:text(proof.handoff_station_code||proof.financial_quote?.handoff_station_code).toUpperCase(),
    handoffStationName:text(proof.handoff_station_name||proof.financial_quote?.handoff_station_name),
    locationStatus:proof.location_required===false||proof.financial_quote?.location_required===false?"NOT_REQUIRED":"PENDING",
    saved:Boolean(proof.saved_at),
    registrationExists:Boolean(proof.saved_at),
    registrationVersion:text(proof.__registrationUpdatedAt||proof.updated_at),
    waybillPublished:Boolean(proof.is_printed||proof.printed_at||["PRINTED","PUBLISHED","CREATED"].includes(text(proof.print_status).toUpperCase())),
  });
}

// Cached operational edits may survive refresh; photo decisions always come from the current evidence.
function mergePickupEvidence(previous:Partial<ParcelRow>, fresh:ParcelRow):ParcelRow {
  const editedWeight=previous.evidenceWeightKg!==undefined && previous.weight_kg!==undefined
    && String(previous.weight_kg)!==String(previous.evidenceWeightKg);
  const weight=editedWeight?previous.weight_kg!:fresh.weight_kg;
  return prepareDraftAddress({
    ...fresh,...previous,
    ...(previous.delivery_address !== undefined ? {
      merchantLabelAddress: previous.merchantLabelAddress,
      addressLandmarks: previous.addressLandmarks,
      addressNeedsReview: previous.addressNeedsReview,
    } : {}),
    pickup_id:fresh.pickup_id,parcel_sequence:fresh.parcel_sequence,delivery_way_id:fresh.delivery_way_id,
    registrationExists:fresh.registrationExists,registrationVersion:fresh.registrationVersion,waybillPublished:fresh.waybillPublished,
    groupingManaged:fresh.groupingManaged,grouping:fresh.grouping,warehouseHeld:fresh.warehouseHeld,warehouseHoldReason:fresh.warehouseHoldReason,warehouseLatestReview:fresh.warehouseLatestReview,warehouseReviewSubmittedAt:fresh.warehouseReviewSubmittedAt,
    proof_url:fresh.proof_url,proof_ref:fresh.proof_ref,photo_status:fresh.photo_status,
    photoReviewed:fresh.photoReviewed,photoReviewStatus:fresh.photoReviewStatus,
    photoRejectionReason:fresh.photoRejectionReason,photoRejectionNote:fresh.photoRejectionNote,
    photoTemporaryWaiver:fresh.photoTemporaryWaiver,photoTemporaryWaiverReason:fresh.photoTemporaryWaiverReason,
    photoUnavailableAcknowledged:fresh.photoUnavailableAcknowledged,
    weight_kg:weight,evidenceWeightKg:fresh.evidenceWeightKg,
    ...(String(weight)!==String(previous.weight_kg)?{calculation:{}}:{}),
  });
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label><span className={labelClass}>{label}</span>{children}</label>;
}
function MoneyBox({ label, value, highlight = false }: { label: string; value: unknown; highlight?: boolean }) {
  return (
    <div className={`rounded-xl border p-3 ${highlight ? "border-[#f6b84b]/50 bg-[#f6b84b]/10" : "border-[#1a3a5c] bg-[#061524]"}`}>
      <div className="text-[9px] font-black uppercase tracking-[0.12em] text-[#6f9ab8]">{label}</div>
      <div className={`mt-1 text-[14px] font-black ${highlight ? "text-[#f6b84b]" : "text-[#eef8ff]"}`}>{money(value)}</div>
    </div>
  );
}

function RegistrationLocationFields({row,index,updateRow,tariffOptions}:{
  row:ParcelRow;index:number;updateRow:(index:number,patch:Partial<ParcelRow>)=>void;tariffOptions:TariffOption[];
}){
  const postal=routeForRow(row,tariffOptions).postal;
  const region=row.masterRegionId==null
    ?findLocationChoice(regionChoices,postal?.region||postal?.regionMm||"")
    :regionChoices[row.masterRegionId];
  const towns=region?townshipChoices.filter(option=>option.regionId===region.id):townshipChoices;
  const town=row.township==="Unknown"?undefined:row.masterTownshipId==null
    ?findLocationChoice(towns,postal?.townshipMm||row.township)||findLocationChoice(towns,postal?.township||"")
    :towns.find(option=>option.id===row.masterTownshipId);
  const selectedRegion=region||(town?regionChoices[town.regionId]:undefined);
  const wards=wardsForTownship(town?.id);
  const ward=findLocationChoice(wards,row.sourceWard||postal?.quarterMm||postal?.quarter||"",row.sourcePostalCode||postal?.postalCode)
    ||findLocationChoice(wards,row.sourceWard||"");
  const disabled=row.waybillPublished||row.skipped||row.checking;
  const key=row.pickup_id+":"+row.parcel_sequence;
  return <div className="mb-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
    <RegistrationLocationCombobox key={key+":region"} label="တိုင်း/ပြည်နယ် / Region" placeholder="ရန်ကုန် / Yangon" inputClass={inputClass}
      value={selectedRegion} options={regionChoices} disabled={disabled} onSelect={choice=>{
        if(choice.id===selectedRegion?.id)return;
        updateRow(index,{
          masterRegionId:choice.id,masterTownshipId:null,township:"Unknown",sourceWard:"",sourcePostalCode:"",
          service_provider_code:"",deliveryRegion:"UNRESOLVED",deliveryMode:"UNRESOLVED",
          handoffStationCode:"",handoffStationName:"",message:"Select a township in the selected region.",
        });
      }}/>
    <RegistrationLocationCombobox key={key+":township"} label="မြို့နယ် / Township" placeholder="မြို့နယ်အမည် ရိုက်ပါ / Search township" inputClass={inputClass}
      value={town} options={towns} disabled={disabled} onSelect={choice=>{
        const nextTown=towns.find(option=>option.id===choice.id);
        if(!nextTown||nextTown.id===town?.id)return;
        const township=nextTown.myanmar||nextTown.english;
        const next={...row,township,masterRegionId:nextTown.regionId,masterTownshipId:nextTown.id,sourceWard:"",sourcePostalCode:"",service_provider_code:""};
        const route=routeForRow(next,tariffOptions);
        updateRow(index,{...routingPatch(route,next),township,masterRegionId:nextTown.regionId,masterTownshipId:nextTown.id,
          sourceWard:"",sourcePostalCode:"",message:providerRoutingMessage(route)});
      }}/>
    <RegistrationLocationCombobox key={key+":ward:"+(town?.id??"")} label="ရပ်ကွက် / ကျေးရွာအုပ်စု" placeholder={town?"ရပ်ကွက်အမည် ရိုက်ပါ / Search ward":"မြို့နယ်ကို အရင်ရွေးပါ / Select township first"}
      inputClass={inputClass} value={ward} options={wards} disabled={disabled||!town} onSelect={choice=>{
        if(!town)return;
        const township=town.myanmar||town.english;
        const next={...row,township,masterRegionId:town.regionId,masterTownshipId:town.id,sourceWard:choice.myanmar||choice.english,sourcePostalCode:choice.postalCode||""};
        const route=routeForRow(next,tariffOptions);
        updateRow(index,{...routingPatch(route,next),township,masterRegionId:town.regionId,masterTownshipId:town.id,
          sourceWard:next.sourceWard,sourcePostalCode:next.sourcePostalCode,message:providerRoutingMessage(route)});
      }}/>
  </div>;
}

function TownshipTariffField({ row, index, updateRow, tariffOptions, providerOptions }: any) {
  const [open, setOpen] = useState(false);
  const [draftTownship, setDraftTownship] = useState(row.township);
  useEffect(() => { setDraftTownship(row.township); }, [row.township]);
  const [providerFilter, setProviderFilter] = useState(() => row.service_provider_code || "ALL");
  const route = routeForRow(row,tariffOptions);
  useEffect(()=>{if(!open)setProviderFilter(row.service_provider_code||"ALL");},[row.service_provider_code,open]);
  const query = text(draftTownship).trim().toLowerCase();
  const [debouncedTownshipQuery,setDebouncedTownshipQuery]=useState(query);
  useEffect(()=>{
    const timer=window.setTimeout(()=>setDebouncedTownshipQuery(query),TOWNSHIP_SEARCH_DEBOUNCE_MS);
    return ()=>window.clearTimeout(timer);
  },[query]);
  const masterMatches = useMemo(() => open ? searchMasterLocations(debouncedTownshipQuery) : [], [open, debouncedTownshipQuery]);
  const chooseMaster = (location: MasterLocationOption) => {
    const township = location.townshipMm || location.township;
    const nextRoute = resolveDataEntryServiceProvider(township, row.delivery_address, tariffOptions, { itemPrice: row.item_price });
    updateRow(index, {
      ...routingPatch(nextRoute, {...row, township}),
      sourceWard: location.quarterMm || location.quarter,
      sourcePostalCode: location.postalCode,
      message: `Master location: ${location.regionMm || location.region}. ${providerRoutingMessage(nextRoute)}${nextRoute.option ? "" : " Delivery rate remains subject to the approved tariff."}`,
    });
    setOpen(false);
  };
  const matches = useMemo(()=>(tariffOptions as TariffOption[])
    .filter((option) => providerFilter === "ALL" || option.provider_code === providerFilter)
    .filter((option) => !debouncedTownshipQuery || option.destination_name.toLowerCase().includes(debouncedTownshipQuery) || option.provider_name.toLowerCase().includes(debouncedTownshipQuery)
      || (option.provider_code === "ROYAL EXPRESS" && Boolean(royalTariffDestinationKey(debouncedTownshipQuery))
        && royalTariffDestinationKey(option.destination_name).includes(royalTariffDestinationKey(debouncedTownshipQuery))))
    .slice(0, 18),[providerFilter,debouncedTownshipQuery,tariffOptions]);
  const selected = useMemo(()=>(tariffOptions as TariffOption[]).find((option) =>
    option.destination_name === row.township && (!row.service_provider_code || option.provider_code === row.service_provider_code)
  ),[row.service_provider_code,row.township,tariffOptions]);
  const choose = (option: TariffOption) => {
    const nextRoute=resolveDataEntryServiceProvider(option.destination_name,row.delivery_address,tariffOptions,{
      fallbackUnknownToRoyal:true,
      itemPrice:row.item_price, requestedProvider:option.provider_code,
    });
    const dagonRate = (["တောင်ဒဂုံ","အရှေ့ဒဂုံ","မြောက်ဒဂုံ","ဒဂုံဆိပ်ကမ်း"].includes(nextRoute.township) || nextRoute.reason === "EXPLICIT_ROYAL_DAGON") && nextRoute.option && ["BRITIUM","ROYAL EXPRESS"].includes(nextRoute.providerCode) ? tariffRate(nextRoute.option as TariffOption,row.customer_tier) : null;
    updateRow(index, {
      ...routingPatch(nextRoute,{...row,township:option.destination_name}),
      ...(dagonRate != null && !row.waybillPublished && row.amount_entry_type !== "EXACT_COLLECTION_AMOUNT" ? {delivery_charges:dagonRate,calculation:{}} : {}),
      message: `${providerRoutingMessage(nextRoute)} Approved tariff ${serviceProviderOfficeLabel(option.provider_code, option.provider_name)} · Rack ${option.rack_code || "—"} was applied.`,
    });
    setOpen(false);
  };
  return (
    <div>
      <RegistrationLocationFields row={row} index={index} updateRow={updateRow} tariffOptions={tariffOptions}/>
      <div className="relative">
        <div className="mb-2 flex flex-wrap gap-1.5">
          <button type="button" aria-pressed={row.township==="Unknown"} className={`rounded-full border px-3 py-1 text-xs ${row.township==="Unknown" ? "border-amber-300 bg-amber-400/20 text-amber-100" : "border-[#2a5272] text-[#8db4ce]"}`} onClick={()=>{
            updateRow(index,{township:"Unknown",service_provider_code:"",deliveryRegion:"UNRESOLVED",deliveryMode:"UNRESOLVED",locationStatus:"NOT_REQUIRED",handoffStationCode:"",handoffStationName:"",calculation:{},message:"Pending clarification with customer or merchant. Select a confirmed destination before final calculation and waybill generation."});setOpen(false);
          }}>Unknown / စုံစမ်းရန်</button>
          <button type="button" className="rounded-full border border-cyan-300 px-3 py-1 text-xs text-cyan-100" onClick={()=>{
            updateRow(index,{township:"ဂိတ်ချ",service_provider_code:"H.TERMINAL DROP-OFF",deliveryRegion:"OUTSIDE_CORE",deliveryMode:"HIGHWAY_BUS_STATION",locationStatus:"NOT_REQUIRED",handoffStationCode:"OTHER",handoffStationName:"",delivery_charges:"",calculation:{},message:"Select the highway station to apply its delivery charge."});setOpen(false);
          }}>Highway terminal drop-off / အဝေးပြေးဂိတ်ချ</button>
          <button type="button" onClick={() => { setProviderFilter("ALL"); setOpen(true); }} className={`rounded-full border px-2.5 py-1 text-[9px] font-black ${providerFilter === "ALL" ? "border-cyan-300 bg-cyan-400/20 text-cyan-100" : "border-[#2a5272] text-[#8db4ce]"}`}>ALL</button>
          {(providerOptions as ProviderOption[]).filter((provider) => ["BRITIUM","ROYAL EXPRESS","MDY BRANCH","DK DELIVERY","NPT BRANCH","SKY DELI","A WERE TAW DELIVERY SERVICE","H.TERMINAL DROP-OFF","GRS"].includes(provider.provider_code)).map((provider) => (
            <button key={provider.provider_code} type="button" onClick={() => { setProviderFilter(provider.provider_code); setOpen(true); }} className={`rounded-full border px-2.5 py-1 text-[9px] font-black ${providerFilter === provider.provider_code ? "border-cyan-300 bg-cyan-400/20 text-cyan-100" : "border-[#2a5272] text-[#8db4ce]"}`}>
              {serviceProviderOfficeLabel(provider.provider_code, provider.display_name)} · {provider.active_tariff_count}
            </button>
          ))}
        </div>
        <input
          className={inputClass}
          value={draftTownship}
          autoComplete="off"
          aria-label="ဝန်ဆောင်မှုနှုန်းထား / Search approved tariff areas"
          placeholder="ဝန်ဆောင်မှုနှုန်းထား / Search approved tariff areas…"
          onFocus={() => setOpen(true)}
          onChange={(event) => { setDraftTownship(event.target.value); setOpen(true); }}
          onBlur={() => { setDraftTownship(row.township); setOpen(false); }}
          onKeyDown={(event) => {
            if (event.key === "Escape") { setDraftTownship(row.township); setOpen(false); }
            if (event.key === "Enter" && open) {
              event.preventDefault();
              // Never choose the first of several same-name geographic results.
              if (masterMatches.length === 1) chooseMaster(masterMatches[0]);
              else if (!masterMatches.length && matches.length === 1) choose(matches[0]);
            }
          }}
        />
        {open && (matches.length || masterMatches.length) ? (
          <div className="absolute z-50 mt-1 max-h-72 w-full min-w-[360px] overflow-auto rounded-xl border border-[#3aa7de]/50 bg-[#071b2b] p-1 shadow-2xl">
            {masterMatches.length > 0 && <div className="px-3 py-2 text-[10px] text-cyan-200">National location master · Select the matching township and region</div>}
            {masterMatches.map(location => (
              <button key={`master:${location.id}`} type="button" onMouseDown={event => event.preventDefault()} onClick={() => chooseMaster(location)} className="block w-full rounded-lg px-3 py-2 text-left hover:bg-[#12314a]">
                <b className="block text-[12px] text-white">{location.quarterMm || location.townshipMm} · {location.quarter || location.township}</b>
                <span className="text-[10px] text-[#8db4ce]">{location.townshipMm} / {location.township} · {location.regionMm} / {location.region} {location.postalCode}</span>
              </button>
            ))}
            {matches.length > 0 && <div className="px-3 py-2 text-[10px] text-amber-200">Approved service and tariff entries</div>}
            {matches.map((option) => (
              <button key={option.destination_key} type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => choose(option)} className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left hover:bg-[#12314a]">
                <span><b className="block text-[12px] text-white">{option.destination_name}</b><span className="text-[10px] text-[#8db4ce]">{serviceProviderOfficeLabel(option.provider_code, option.provider_name)} · Rack {option.rack_code || "—"}</span></span>
                <span className="whitespace-nowrap text-right text-[10px] text-[#f6b84b]">Standard {money(option.standard_rate_mmk)}<br/>Special {option.special_rate_mmk == null ? "—" : money(option.special_rate_mmk)}</span>
              </button>
            ))}
          </div>
        ) : open && providerFilter !== "ALL" ? (
          <div className="absolute z-50 mt-1 w-full min-w-[360px] rounded-xl border border-amber-400/40 bg-[#071b2b] p-3 text-[11px] text-amber-200 shadow-2xl">
            No active tariff is configured for this provider and destination. Add its approved rate card before saving a provider-specific route.
          </div>
        ) : null}
        {selected ? <div className="mt-1 text-[9px] font-semibold text-[#68e8bd]">{providerRoutingMessage(route)} Tariff: {serviceProviderOfficeLabel(selected.provider_code, selected.provider_name)} · Rack {selected.rack_code || "—"} · {money(tariffRate(selected, row.customer_tier))}</div> : route.providerCode ? <div className="mt-1 text-[9px] font-semibold text-[#68e8bd]">{providerRoutingMessage(route)}</div> : <div className="mt-1 text-[9px] text-[#f6b84b]">Enter a recognized township. Yangon, Mandalay, and eligible Naypyitaw routes use Maps; outside-core routes use the item-price rule.</div>}
        {selected && /^MDY-[LMRZ]\d{2}-A\d+/.test(selected.destination_key) && <div className="mt-2 text-[11px] text-amber-200">Mandalay area rate selected explicitly. Confirm the recipient's delivery area against the approved rate card. This selection does not infer a street boundary.</div>}
        <div className="mt-2 grid grid-cols-2 gap-2 text-[9px]">
          <div className="rounded-lg border border-cyan-300/20 bg-[#061524] px-2 py-1.5 text-cyan-100">Service Office: <b>{route.providerCode ? serviceProviderOfficeLabel(route.providerCode) : "UNRESOLVED"}</b></div>
          <div className="rounded-lg border border-cyan-300/20 bg-[#061524] px-2 py-1.5 text-cyan-100">Region: <b>{route.routeRegion.replaceAll("_"," ")}</b></div>
        </div>
      </div>
    </div>
  );
}

function keepAddressActionTarget(event: React.PointerEvent<HTMLDivElement>) {
  if (!event.isPrimary || event.button !== 0) return;
  const input = document.activeElement;
  if (!(input instanceof HTMLTextAreaElement) || !input.hasAttribute("data-recipient-address-input")) return;
  const button = event.target instanceof Element ? event.target.closest<HTMLButtonElement>("button[data-address-action]") : null;
  // Address blur can resize the form between pointer down and up. Keep the pressed action as the target.
  if (button && !button.disabled) button.setPointerCapture(event.pointerId);
}

function RecipientAddressFields({ row, inputClass, disabled, onLabel, onFinal }: {
  row: ParcelRow;
  inputClass: string;
  disabled: boolean;
  onLabel: (value: string) => void;
  onFinal: (value: string) => void;
}) {
  const approved = approvedRecipientAddress(row.delivery_address, row.township);
  return (
    <div className="space-y-2">
      <Field label="ပါဆယ်ပေါ်ရှိ လိပ်စာ / Address on parcel label">
        <BufferedDataEntryInput multiline rows={2} className={inputClass} data-recipient-address-input
          value={row.merchantLabelAddress ?? row.delivery_address} disabled={disabled} onCommit={onLabel} />
      </Field>
      <div className="rounded-lg border-2 border-amber-400 bg-amber-100 p-2.5 text-slate-950">
        <label>
          <span className="mb-1 block text-xs font-bold">စီစဉ်ထားသော လိပ်စာ / Final recipient address</span>
          <BufferedDataEntryInput multiline rows={2} className={inputClass} data-recipient-address-input
            value={row.delivery_address} disabled={disabled} onCommit={onFinal} />
        </label>
        {approved && approved !== row.delivery_address && <div className="mt-2 text-xs">
          <p className="mb-1 font-semibold">Refined address: {approved}</p>
          {!disabled && <button type="button" className="rounded border border-amber-700 px-2 py-1 font-bold" onClick={() => onFinal(approved)}>Use refined address</button>}
        </div>}
        <p className="mt-1 text-xs">
          {row.addressNeedsReview
            ? "Review the order and move any remaining directions into Remarks before saving."
            : "Review or edit before saving. This address is used on the waybill."}
        </p>
      </div>
    </div>
  );
}

const ORIGINAL_MERCHANT_REQUIRED = "Select the original merchant above Calculate and Save.";

async function loadRegistrationMerchants(signal?:AbortSignal):Promise<RegistrationMerchant[]>{
  const request=(supabase as any).rpc("be_get_merchants_dropdown");
  const response=await (signal&&typeof request.abortSignal==="function"?request.abortSignal(signal):request);
  if(response.error||response.data?.source!=="merchant_master"||!Array.isArray(response.data?.options)){
    throw new Error("The approved merchant master is unavailable. Try again before downloading or importing.");
  }
  return response.data.options.map((row:{merchant_code:string;merchant_name:string})=>({
    code:registrationMerchantCode(text(row.merchant_code)),name:text(row.merchant_name).trim(),
  })).filter((row:RegistrationMerchant)=>row.code&&row.name);
}

function OriginalMerchantField({ row, onSelect, disabled }: {
  row: ParcelRow;
  onSelect: (code: string, name: string) => void;
  disabled: boolean;
}) {
  const [options,setOptions]=useState<Array<{merchant_code:string;merchant_name:string}>|null>(null);
  const [error,setError]=useState(false);
  const [retry,setRetry]=useState(0);
  useEffect(()=>{
    const controller=new AbortController();
    async function load(){
      try {
        const directory=await loadRegistrationMerchants(controller.signal);
        if(!controller.signal.aborted) setOptions(consolidatedMerchantOptions(directory.map(({code,name})=>({
          merchant_code:code,merchant_name:name,
        }))));
      } catch {
        if(!controller.signal.aborted) setError(true);
      }
    }
    void load();
    return ()=>controller.abort();
  },[retry]);

  const savedCode=text(row.sourceMerchantCode).trim().toUpperCase();
  const importedName=text(row.sourceMerchantName).trim();
  const matchingCodes=options?.filter(m=>m.merchant_code.toUpperCase()===importedName.toUpperCase());
  const value=savedCode || (matchingCodes?.length===1 ? matchingCodes[0].merchant_code : "");
  return <div className="mb-2 rounded-lg border border-amber-400/40 bg-[#091a2b] px-3 py-2 text-slate-100">
    <Field label="မူရင်းကုန်သည် / Original merchant">
      <select value={value} className={inputClass} disabled={disabled || !options?.length}
        onChange={event=>{
          const merchant=options?.find(option=>option.merchant_code===event.target.value);
          onSelect(merchant?.merchant_code || "",merchant?.merchant_name || "");
        }}>
        <option value="">{importedName ? "Confirm or replace the recorded merchant" : "Select from Merchant Master"}</option>
        {value && !options?.some(option=>option.merchant_code===value) && <option value={value}>{value} · {importedName || "Recorded merchant"}</option>}
        {options?.map(option=><option value={option.merchant_code} key={option.merchant_code}>{option.merchant_code} · {option.merchant_name}</option>)}
      </select>
    </Field>
    {importedName && !value && <p className="mt-1 text-xs">Recorded source: {importedName}</p>}
    {!options && !error && <p role="status" className="mt-1 text-xs">Loading Merchant Master…</p>}
    {options?.length===0 && <p role="status" className="mt-1 text-xs">No merchants in the directory have a unique code.</p>}
    {error && <p role="alert" className="mt-1 text-xs">Merchant directory could not be loaded.{" "}
      <button type="button" className="underline" onClick={()=>{setOptions(null);setError(false);setRetry(v=>v+1);}}>Retry</button>
    </p>}
  </div>;
}

const ParcelEditor = memo(function ParcelEditor({ row, index, consolidatedPickup, updateRow, calculate, save, saveAndNext, saveDraft, validateInput, skip, busy, reviewPhoto, togglePhotoWaiver, lookupPhoneHistory, deleteRegistration, tariffOptions, providerOptions, handoffOptions, handoffError, streets, tierAccess, locationReloadToken, photoRequired = true, fullMode = false, selectedPaymentType = "COD", onMapFocusChange }: any) {
  const [deleteOpen,setDeleteOpen]=useState(false);
  const [deleteReason,setDeleteReason]=useState("");
  useEffect(()=>{setDeleteOpen(false);setDeleteReason("")},[row.pickup_id,row.parcel_sequence]);
  const c = row.calculation || {};
  const expectedCod=expectedCollectionPreview(row.amount_entry_type,row.merchant_stated_total_amount,c.cod_amount);
  const exactVerified=isExact(row.amount_entry_type)&&!row.calculationFailed&&c.validation_status!=="ERROR"&&exactCollectionMismatch(row.amount_entry_type,row.merchant_stated_total_amount,c.cod_amount)===null;
  const exactStatus=isExact(row.amount_entry_type)?(expectedCod===null?"ကောက်ခံငွေ ဖြည့်ပါ / Enter collection amount":exactVerified?"စစ်ဆေးပြီး / Calculated":"တွက်ချက်စစ်ဆေးရန် / Calculate to verify"):"";
  const deliverySurplus = Math.max(0,Number(c.delivery_difference||0));
  const approvedSurplusForBritium = Math.min(deliverySurplus,Math.max(0,Number(row.merchant_payable_charges||0)));
  const totalBritiumEntitlement = Number(c.britium_share_mmk ?? c.net_system_delivery_charge ?? 0)+approvedSurplusForBritium;
  const revisedFees = revisedFeePolicyApplies();
  const feeElection = /\[COD_FEE_ELECTION:(COLLECT|WAIVE)\]/.exec(text(row.remarks))?.[1] || "UNSELECTED";
  const feeReason = /\[COD_FEE_REASON:([^\]\r\n]*)\]/.exec(text(row.remarks))?.[1] || "";
  const applyRecipientAddress = (patch: Partial<ParcelRow>) => {
    const candidate = { ...row, ...patch };
    const route = routeForRow(candidate, tariffOptions);
    updateRow(index, { ...patch, ...routingPatch(route, candidate), message: providerRoutingMessage(route) });
  };
  const addressRegion=regionChoices[row.masterRegionId]?.english || resolvePostalCode(row.delivery_address,row.township).region;
  const structuredAddress=(parts:RegistrationAddressParts)=>registrationAddress(parts,{
    ward:findLocationChoice(wardsForTownship(row.masterTownshipId??undefined),row.sourceWard,row.sourcePostalCode||undefined)?.myanmar||row.sourceWard,
    township:townshipChoices.find(town=>town.id===row.masterTownshipId)?.myanmar||row.township,
    region:regionChoices[row.masterRegionId]?.myanmar||addressRegion,postal:row.sourcePostalCode,
  },row.delivery_address);
  const addressFields = (
    <RecipientAddressFields row={row} inputClass={inputClass}
      disabled={row.waybillPublished || busy || row.checking || row.calculating}
      onLabel={value => applyRecipientAddress(addressLabelPatch(value, row))}
      onFinal={value => applyRecipientAddress({
        merchantLabelAddress: row.merchantLabelAddress ?? row.delivery_address,
        delivery_address: value.trim(),
        addressNeedsReview: false,
      })}
    />
  );
  const writeFeeChoice = (choice:string, reason:string) => {
    const clean=text(row.remarks).replace(/\s*\[COD_FEE_ELECTION:(?:COLLECT|WAIVE)\]/g,"").replace(/\s*\[COD_FEE_REASON:[^\]\r\n]*\]/g,"").trim();
    const entries=choice==="UNSELECTED"?"":` [COD_FEE_ELECTION:${choice}]${choice==="WAIVE"&&reason.trim()?` [COD_FEE_REASON:${reason.trim().replace(/[\]\r\n]/g," ")}]`:""}`;
    updateRow(index,{remarks:(clean+entries).trim(),message:"COD fee instruction recorded in remarks. Finance must approve and post any fee separately."});
  };
  const pickupPaymentType = selectedPaymentType || "COD";
  const feePreview = codFeePreview(c.cod_amount, pickupPaymentType);
  const codFeeAmount = revisedFees && !row.saved && !row.waybillPublished ? 0 : c.cod_service_fee_amount ?? (revisedFees ? null : feePreview.amount);
  const codFeeStatus = revisedFees && !row.saved && !row.waybillPublished ? "No separate COD service fee" : text(c.cod_fee_policy_status) || (revisedFees ? "" : feePreview.status);
  const type = row.amount_entry_type as AmountType;
  const route = useMemo(()=>routeForRow(row,tariffOptions),[row.township,row.delivery_address,row.item_price,row.service_provider_code,row.sourceWard,row.sourcePostalCode,tariffOptions]);
  const stationReady = handoffStationReady(row,route);
  const tierRule = tierAccess?.tier_rules?.[row.customer_tier] || {};
  const [photoPreviewOpen, setPhotoPreviewOpen] = useState(false);
  const [photoZoom, setPhotoZoom] = useState(1);
  const [photoRotation, setPhotoRotation] = useState(0);
  const displayProofUrl = dataEntryProofDisplayUrl(row.proof_url);
  const photoReady = Boolean(!photoRequired || row.photoReviewed || row.isAdditionalRegistration || row.photoUnavailableAcknowledged || row.photoTemporaryWaiver);
  const locationReady = Boolean(!route.mapRequired || row.locationStatus==="SYNCED");
  const merchantMissing = consolidatedPickup && !originalMerchantReference(row.sourceMerchantCode) && !originalMerchantReference(row.sourceMerchantName);
  const saveBlocked = groupingLocked(row)||row.waybillPublished || busy || row.checking || row.skipped || row.calculating || row.calculationFailed || row.calculation?.validation_status === "ERROR" || merchantMissing || !photoReady || !routeReady(row,tariffOptions);
  const statusText = row.calculating?"CALCULATING":groupingStatusLabel(row);
  const statusClass = row.saved
    ? "border-emerald-400/40 bg-emerald-400/10 text-emerald-200"
    : row.skipped
      ? "border-amber-300/40 bg-amber-400/10 text-amber-200"
      : "border-slate-400/30 bg-slate-400/10 text-slate-200";

  return (
    <section
      id={`data-entry-parcel-${row.parcel_sequence}`}
      data-compact-recycled-form-v83="true"
      data-full-registration-editor={fullMode?"true":"false"}
      className={`overflow-hidden rounded-2xl border ${fullMode?"border-[#8d7b55] bg-[#c9c1ad] text-black":"border-[#1a3a5c] bg-[#0b2236]"}`}
    >
      <div className={`border-b px-4 py-3 ${fullMode?"border-[#9c8d6c] bg-[#bfb6a2]":"border-[#1a3a5c] bg-[#102741]"}`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className={`text-[9px] font-black uppercase tracking-[0.18em] ${fullMode?"text-[#5d4b24]":"text-[#f6b84b]"}`}>{fullMode?"PARCEL - "+row.parcel_sequence+" - "+(row.delivery_way_id || canonicalWayId(row.pickup_id,row.parcel_sequence)):"Single Recycled Data Entry Form"}</div>
            {!fullMode?<><div className="mt-1 truncate text-[15px] font-black text-white">{row.delivery_way_id || canonicalWayId(row.pickup_id,row.parcel_sequence)}</div><div className="mt-1 text-[10px] text-[#8db4ce]">Parcel {row.parcel_sequence} · {row.sourceMerchantName||"Current pickup merchant"}</div></>:<div className="mt-1 text-[10px] font-bold text-[#54492f]">{row.sourceMerchantName||"Current pickup merchant"}</div>}
          </div>
          <div className="flex flex-wrap gap-1.5">
            <span className={`rounded-full border px-2 py-1 text-[9px] font-black ${statusClass}`}>{statusText}</span>
            <span className={`rounded-full border px-2 py-1 text-[9px] font-black ${photoReady?"border-emerald-400/40 bg-emerald-400/10 text-emerald-200":"border-amber-300/40 bg-amber-400/10 text-amber-200"}`}>PHOTO {!photoRequired?"OPTIONAL":photoReady?"READY":"CHECK"}</span>
            <span className={`rounded-full border px-2 py-1 text-[9px] font-black ${locationReady?"border-emerald-400/40 bg-emerald-400/10 text-emerald-200":"border-amber-300/40 bg-amber-400/10 text-amber-200"}`}>LOCATION {locationReady?"READY":row.locationStatus.replaceAll("_"," ")}</span>
          </div>
        </div>
      </div>

      <fieldset disabled={groupingLocked(row)||row.waybillPublished || busy || row.skipped || row.checking} className="min-w-0">
        <div className={fullMode?"space-y-4 p-4":"flex flex-col gap-3 p-3"}>
          <details open={fullMode || !photoReady} className={`order-1 rounded-xl border ${fullMode?"border-[#8d7b55] bg-[#bfb6a2]":"border-[#31506a] bg-[#071b2b]"}`}>
            <summary className="cursor-pointer list-none px-3 py-3 text-[10px] font-black uppercase tracking-[0.14em] text-cyan-200">
              Photo Verification & Evidence · {!photoRequired?"TEMPORARILY OPTIONAL":photoReady?"READY":"ACTION REQUIRED"}
            </summary>
            <div className="border-t border-[#31506a] p-3">
              {row.photoUnavailableAcknowledged ? (
                <div className="rounded-xl border border-amber-300/35 bg-amber-400/10 p-3 text-[11px] text-amber-100">
                  <FileSpreadsheet size={14} className="mr-2 inline"/><b>OS softcopy evidence authorized.</b> Source: {row.sourceFileName||"—"}, row {row.sourceRowNumber||"—"}. Reason: {row.photoBypassReason||"—"}
                </div>
              ) : row.photoTemporaryWaiver ? (
                <div data-temporary-photo-waiver-v54="true" className="rounded-xl border border-amber-300/40 bg-amber-400/10 p-3 text-[11px] text-amber-100">
                  <div className="font-black">Photo skipped — reason recorded</div>
                  <div className="mt-1"><b>Reason:</b> {row.photoTemporaryWaiverReason||"Recorded photo exception"}</div>
                  <div className="mt-1">No photo upload is required later.</div>
                  <button type="button" disabled={busy||row.photoReviewBusy||row.saved} onClick={()=>togglePhotoWaiver(index,false)} className="mt-3 rounded-lg border border-amber-300/50 px-3 py-2 text-[10px] font-black text-amber-100 disabled:opacity-50">Remove photo skip</button>
                </div>
              ) : row.proof_url ? (
                <>
                  <button type="button" onClick={() => { setPhotoZoom(1); setPhotoRotation(0); setPhotoPreviewOpen(true); }} className="flex w-full items-center gap-3 rounded-xl border border-[#1a3a5c] bg-[#061524] p-3 text-left hover:border-[#f6b84b]" aria-label="Enlarge parcel proof on this screen">
                    <img src={displayProofUrl} alt="Proof" className="h-16 w-24 rounded-lg object-cover" />
                    <div><div className="text-[11px] font-black text-[#68e8bd]"><ImageIcon size={14} className="mr-2 inline" />FIELD PROOF RECEIVED</div><div className="mt-1 text-[10px] text-[#8db4ce]">Click to enlarge</div></div>
                  </button>
                  {photoPreviewOpen ? (
                    <div className="fixed inset-0 z-[250] flex items-center justify-center bg-black/85 p-3 md:p-6" role="dialog" aria-modal="true" aria-label="Parcel proof preview" onClick={() => { setPhotoPreviewOpen(false); setPhotoRotation(0); }}>
                      <div className="flex max-h-[96vh] w-full max-w-[1500px] flex-col overflow-hidden rounded-2xl border border-[#2a5272] bg-[#071b2c] shadow-2xl" onClick={(event) => event.stopPropagation()}>
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1a3a5c] px-4 py-3">
                          <div><div className="text-[11px] font-black uppercase tracking-widest text-[#f6b84b]">Parcel {row.parcel_sequence} photo verification</div><div className="mt-1 text-[10px] text-[#8db4ce]">{row.delivery_way_id || row.pickup_id}</div></div>
                          <div className="flex items-center gap-2">
                            <button type="button" onClick={() => setPhotoZoom((v) => Math.max(0.5, v - 0.25))} className="rounded-lg border border-[#2a5272] px-3 py-2 text-sm font-black text-white">−</button>
                            <span className="min-w-14 text-center text-xs font-bold text-[#9cc2d9]">{Math.round(photoZoom * 100)}%</span>
                            <button type="button" onClick={() => setPhotoZoom((v) => Math.min(3, v + 0.25))} className="rounded-lg border border-[#2a5272] px-3 py-2 text-sm font-black text-white">+</button>
                            <button type="button" aria-label="Rotate Left" onClick={() => setPhotoRotation((v) => v - 90)} className="rounded-lg border border-[#2a5272] px-3 py-2 text-[11px] font-black text-white">↺ 90°</button>
                            <button type="button" aria-label="Rotate Right" onClick={() => setPhotoRotation((v) => v + 90)} className="rounded-lg border border-[#2a5272] px-3 py-2 text-[11px] font-black text-white">90° ↻</button>
                            <button type="button" onClick={() => { setPhotoZoom(1); setPhotoRotation(0); }} className="rounded-lg border border-[#2a5272] px-3 py-2 text-[11px] font-bold text-white">Reset</button>
                            <ParcelPhotoDownloadButton key={row.proof_url} reference={row.proof_url} filename={`${row.delivery_way_id || row.pickup_id}-${row.parcel_sequence}-pickup`} />
                            <button type="button" onClick={() => { setPhotoPreviewOpen(false); setPhotoRotation(0); }} className="rounded-lg bg-[#f6b84b] px-3 py-2 text-[11px] font-black text-[#061524]">Close</button>
                          </div>
                        </div>
                        <div data-photo-inline-entry-v88="true" className="grid min-h-0 flex-1 grid-cols-1 overflow-hidden lg:grid-cols-[minmax(0,1.45fr)_minmax(360px,0.75fr)]">
                          <div className="min-h-0 overflow-auto bg-[#020912] p-3 text-center">
                            <img src={displayProofUrl} alt={"Parcel " + row.parcel_sequence + " full proof"} className="mx-auto max-w-none rounded-lg object-contain transition-transform" style={{ width: String(photoZoom * 100) + "%", maxHeight: photoZoom <= 1 ? "78vh" : "none", transform: `rotate(${photoRotation}deg)` }} />
                          </div>
                          <div className="min-h-0 overflow-y-auto border-l border-[#1a3a5c] bg-[#0b2236] p-4 text-left">
                            <div className="mb-3">
                              <div className="text-[11px] font-black uppercase tracking-[0.16em] text-[#f6b84b]">Enter Data While Checking Photo</div>
                              <div className="mt-1 text-[10px] text-[#8db4ce]">Read the enlarged proof and enter the parcel information without closing this screen.</div>
                            </div>
                            <div className="grid grid-cols-1 gap-3">
                              <Field label="ဖုန်းနံပါတ် / Phone Number">
                                <BufferedDataEntryInput className={inputClass} value={row.recipient_phone} placeholder="Primary phone, alternate phone (optional)" commitDelayMs={350} onCommit={(value)=>{updateRow(index,{recipient_phone:value,historyLookupStatus:"CHECKING",historyMatchCount:0,historyMatchWayId:""});void lookupPhoneHistory(index,value);}}/>
                              </Field>
                              <div className="flex flex-wrap items-center gap-2">
                                <button type="button" disabled={busy||text(row.recipient_phone).replace(/\D/g,"").length<6||row.historyLookupStatus==="CHECKING"} onClick={()=>void lookupPhoneHistory(index,row.recipient_phone)} className="rounded-lg border border-cyan-300/40 bg-cyan-400/10 px-3 py-2 text-[10px] font-black text-cyan-100 disabled:opacity-40">{row.historyLookupStatus==="CHECKING"?"CHECKING HISTORY…":"CHECK MOBILE HISTORY"}</button>
                                <span className="text-[9px] font-bold text-[#8db4ce]">{row.historyLookupStatus==="MATCHED"?`MATCHED · ${row.historyMatchCount||1}`:row.historyLookupStatus==="NO_MATCH"?"NO HISTORY MATCH":row.historyLookupStatus==="ERROR"?"HISTORY ERROR":"AUTO CHECK READY"}</span>
                              </div>
                              <Field label="လက်ခံသူအမည် / Recipient Name">
                                <BufferedDataEntryInput className={inputClass} value={row.recipient_name} onCommit={(value)=>updateRow(index,{recipient_name:value})}/>
                              </Field>
                              <TownshipTariffField row={row} index={index} updateRow={updateRow} tariffOptions={tariffOptions} providerOptions={providerOptions}/>
                              {addressFields}
                              <div className="grid grid-cols-2 gap-3">
                                <Field label="Weight (kg)"><BufferedDataEntryInput type="number" step="0.01" className={inputClass} value={row.weight_kg} onCommit={(value)=>updateRow(index,{weight_kg:value===""?"":Number(value)})}/></Field>
                                {!isExact(type)&&type!=="DELIVERY_CHARGE_ONLY"?<Field label="Item Price"><BufferedDataEntryInput type="number" className={inputClass} value={row.item_price} onCommit={(value)=>updateRow(index,{item_price:value===""?"":Number(value)})}/></Field>:<div/>}
                              </div>
                              {!isExact(type)?<Field label="Deli Fee (OS)"><BufferedDataEntryInput type="number" className={inputClass} value={row.delivery_charges} placeholder={String(automaticDeliveryCharge(row,tariffOptions)??"Approved tariff")} onCommit={(value)=>updateRow(index,{delivery_charges:value===""?"":Number(value)})}/></Field>:null}
                              {isExact(type)?<Field label="Final COD to Collect"><BufferedDataEntryInput type="number" className={inputClass} value={row.merchant_stated_total_amount} onCommit={(value)=>updateRow(index,{merchant_stated_total_amount:value===""?"":Number(value)})}/></Field>:null}
                              <Field label="Remarks"><BufferedDataEntryInput multiline rows={2} className={inputClass} value={row.remarks} onCommit={(value)=>updateRow(index,{remarks:value})}/></Field>
                              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                                <button type="button" data-address-action onClick={()=>validateInput(index)} disabled={busy||row.checking||row.calculating} className="rounded-lg border border-[#2a5272] px-3 py-2 text-[10px] font-black text-white disabled:opacity-40">CHECK INPUT</button>
                                <button type="button" data-address-action onClick={()=>void saveDraft(index)} disabled={busy||row.checking||row.calculating||row.saved||!!row.grouping} className="rounded-lg border border-[#2a5272] px-3 py-2 text-[10px] font-black text-white disabled:opacity-40">SAVE DRAFT</button>
                                <button type="button" onClick={()=>{setPhotoPreviewOpen(false);setPhotoRotation(0);}} className="rounded-lg bg-[#f6b84b] px-3 py-2 text-[10px] font-black text-[#061524]">DONE / CLOSE</button>
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  ) : null}
                </>
              ) : row.isAdditionalRegistration ? (
                <div className="rounded-xl border border-cyan-300/35 bg-cyan-400/10 p-3 text-[11px] text-cyan-100">
                  <Plus size={14} className="mr-2 inline"/>Authorized merchant addition; pickup-level evidence applies.
                </div>
              ) : (
                <div className="rounded-xl border border-[#ff4f86]/40 bg-[#ff4f86]/10 p-3 text-[11px] text-[#ff9abd]">
                  <ImageIcon size={14} className="mr-2 inline" />{row.proof_ref?"Stored proof exists but could not be securely displayed.":"No Rider / Driver parcel photo exists."}
                </div>
              )}

              {!row.isAdditionalRegistration && !row.photoUnavailableAcknowledged && !row.photoTemporaryWaiver?<div data-photo-review="true" className="mt-3 rounded-xl border border-[#f6b84b]/30 bg-[#061524] p-3">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="text-[10px] font-black uppercase tracking-[0.14em] text-[#f6b84b]">Photo Review</div>
                  <span className={`rounded-full border px-2 py-1 text-[9px] font-black ${row.photoReviewStatus === "APPROVED"?"border-emerald-500/40 bg-emerald-500/10 text-emerald-300":row.photoReviewStatus === "REUPLOAD_REQUIRED"?"border-rose-500/40 bg-rose-500/10 text-rose-300":"border-amber-500/40 bg-amber-500/10 text-amber-300"}`}>{row.photoReviewStatus || "PENDING REVIEW"}</span>
                </div>
                <div className="grid grid-cols-1 gap-2">
                  <button type="button" disabled={row.photoReviewBusy || !row.proof_url} title={!row.proof_url?"No Rider / Driver parcel photo exists to approve. Enter a reason to skip the photo requirement.":undefined} onClick={() => reviewPhoto(index, "APPROVE")} className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-2 text-left text-[11px] font-black text-emerald-300 disabled:opacity-50">Approve Photo{!row.proof_url?" · NO PHOTO":""}</button>
                  <select className="w-full rounded-lg border border-rose-500/30 bg-[#0b2236] px-3 py-2 text-[11px] text-white" value={row.photoRejectionReason} onChange={(e) => updateRow(index, { photoRejectionReason: e.target.value })}>
                    <option value="">Reject reason…</option>
                    <option value="IMAGE_UNAVAILABLE">Image unavailable</option>
                    <option value="WRONG_PARCEL">Wrong parcel</option>
                    <option value="UNCLEAR_OR_BLURRY">Unclear or blurry</option>
                    <option value="UNRELATED_IMAGE">Unrelated image</option>
                    <option value="PARCEL_NOT_VISIBLE">Parcel not visible</option>
                    <option value="DUPLICATE_IMAGE">Duplicate image</option>
                    <option value="OTHER">Other</option>
                  </select>
                  {row.photoRejectionReason ? <BufferedDataEntryInput multiline rows={2} value={row.photoRejectionNote} onCommit={(value) => updateRow(index, { photoRejectionNote: value })} className="w-full rounded-lg border border-rose-500/30 bg-[#0b2236] px-3 py-2 text-[11px] text-white placeholder:text-slate-500" placeholder="Optional detail for the rider…" /> : null}
                  <button type="button" disabled={row.photoReviewBusy || !row.photoRejectionReason} onClick={() => reviewPhoto(index, "REJECT")} className="rounded-lg border border-rose-500/50 bg-rose-600 px-3 py-2 text-[11px] font-black text-white disabled:opacity-50">Reject & Request Re-upload</button>
                </div>
                <div data-photo-waiver-control-v54="true" className="mt-3 rounded-lg border border-amber-300/30 bg-amber-400/10 p-3">
                  <input className="w-full rounded-lg border border-amber-300/30 bg-[#0b2236] px-3 py-2 text-[11px] text-white" value={row.photoTemporaryWaiverReason||""} onChange={(e)=>updateRow(index,{photoTemporaryWaiverReason:e.target.value})} placeholder="Reason for skipping the photo"/>
                  <button type="button" disabled={row.photoReviewBusy||busy||!String(row.photoTemporaryWaiverReason||"").trim()} onClick={()=>togglePhotoWaiver(index,true)} className="mt-2 rounded-lg border border-amber-300/50 bg-amber-400/15 px-3 py-2 text-[10px] font-black text-amber-100 disabled:opacity-50">Skip Photo — Reason Only</button>
                </div>
              </div>:null}
            </div>
          </details>


          <div className="rounded-xl border border-[#31506a] bg-[#071b2b] p-3">
            <div className="mb-3 text-[10px] font-black uppercase tracking-[0.16em] text-cyan-200">Receiver & Delivery Details</div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <Field label="ဖုန်းနံပါတ် / Phone Number (Historical Autofill)">
                  <BufferedDataEntryInput
                    className={inputClass}
                    value={row.recipient_phone}
                    commitDelayMs={350}
                    placeholder="Primary phone, alternate phone (optional)"
                    onCommit={(value) => {
                      updateRow(index,{recipient_phone:value,historyLookupStatus:"CHECKING",historyMatchCount:0,historyMatchWayId:""});
                      void lookupPhoneHistory(index,value);
                    }}
                  />
                </Field>
                <div className="mt-1 text-[10px] text-[#8db4ce]">Use a comma or slash to separate two numbers. The first number is used for customer lookup.</div>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={busy || text(row.recipient_phone).replace(/\D/g,"").length<6 || row.historyLookupStatus==="CHECKING"}
                    onClick={()=>void lookupPhoneHistory(index,row.recipient_phone)}
                    className={`rounded-lg border px-3 py-2 text-[10px] font-black disabled:opacity-40 ${fullMode?"border-[#7f6f4d] bg-[#efe9db] text-[#2b2416]":"border-cyan-300/40 bg-cyan-400/10 text-cyan-100"}`}
                  >
                    {row.historyLookupStatus==="CHECKING"?"CHECKING HISTORY…":"CHECK MOBILE HISTORY"}
                  </button>
                  <span className={`rounded-full border px-2 py-1 text-[9px] font-black ${
                    row.historyLookupStatus==="MATCHED"?"border-emerald-400/50 bg-emerald-400/10 text-emerald-700":
                    row.historyLookupStatus==="NO_MATCH"?"border-slate-400/40 bg-slate-400/10 text-slate-600":
                    row.historyLookupStatus==="ERROR"?"border-rose-400/50 bg-rose-400/10 text-rose-700":
                    "border-cyan-300/30 bg-cyan-400/5 text-cyan-700"
                  }`}>
                    {row.historyLookupStatus==="MATCHED"?`HISTORY MATCHED · ${row.historyMatchCount||1}`:
                     row.historyLookupStatus==="NO_MATCH"?"NO HISTORY MATCH":
                     row.historyLookupStatus==="ERROR"?"HISTORY CHECK ERROR":
                     row.historyLookupStatus==="CHECKING"?"CHECKING…":"AUTO CHECK READY"}
                  </span>
                  {row.historyMatchWayId?<span className="text-[9px] font-semibold text-[#5d7080]">Latest: {row.historyMatchWayId}</span>:null}
                </div>
                <div className={`mt-1 text-[9px] ${fullMode?"text-[#5b513a]":"text-[#6f9ab8]"}`}>When the same mobile number exists in historical records, missing recipient name, address and township are filled automatically. Manually entered values are never overwritten.</div>
              </div>

              <Field label="လက်ခံသူအမည် / Recipient Name">
                <BufferedDataEntryInput className={inputClass} value={row.recipient_name} onCommit={(value) => updateRow(index,{recipient_name:value})}/>
              </Field>

              <TownshipTariffField row={row} index={index} updateRow={updateRow} tariffOptions={tariffOptions} providerOptions={providerOptions} />

              <Field label="စာတိုက်သင်္ကေတ / Postal Code">
                <input className={inputClass} value={row.sourcePostalCode||route.postal?.postalCode||""} readOnly/>
              </Field>
              <div className="sm:col-span-2 grid gap-2 sm:grid-cols-3">
                {([
                  ["streetName","လမ်းအမည် / Street Name"],
                  ["houseNumber","အိမ်/တိုက်ခန်း အမှတ် / House / Apartment No."],
                  ["addressRemarks","လိပ်စာအနီးရှိ အထင်ကရနေရာ / Address Remarks"],
                ] as const).map(([key,label])=><Field key={key} label={label}>
                  <BufferedDataEntryInput className={inputClass} list={key==="streetName"?"registration-streets":undefined}
                    value={row.addressParts?.[key]??""} onCommit={value=>{
                      const parts={...row.addressParts,[key]:value};
                      applyRecipientAddress({addressParts:parts,delivery_address:structuredAddress(parts),addressNeedsReview:false});
                    }}/>
                </Field>)}
                <datalist id="registration-streets">
                  {(streets as RegistrationStreet[]|undefined)?.filter(street=>
                    [addressRegion,regionChoices[row.masterRegionId]?.myanmar].includes(street.region)
                    && [row.township,townshipChoices.find(town=>town.id===row.masterTownshipId)?.english,townshipChoices.find(town=>town.id===row.masterTownshipId)?.myanmar].includes(street.township)
                    && row.sourceWard===street.ward
                  ).map(street=><option key={street.name} value={street.name}/>)}
                </datalist>
              </div>
              {showRegistrationHighwayOptions(addressRegion)&&!route.stationRequired?
                <div className="sm:col-span-2 text-xs text-cyan-100">For a highway handoff, choose the receiving site in Optional handoff details.</div>:null}
              <div className="sm:col-span-2">{addressFields}</div>

              <Field label="အလေးချိန် / Weight (kg)">
                <BufferedDataEntryInput type="number" step="0.01" className={inputClass} value={row.weight_kg} onCommit={(value)=>updateRow(index,{weight_kg:value===""?"":Number(value)})}/>
              </Field>

              <fieldset className="sm:col-span-2 rounded-lg border border-[#31506a] p-3">
                <legend className="px-1 text-xs font-bold">Optional handoff details</legend>
                <div className="grid gap-3 sm:grid-cols-3">
                  {HANDOFF_FIELDS.map(({key, options, label}) => {
                    const value=row.registrationHandoff?.[key] ?? "";
                    const choices=(handoffOptions as RegistrationHandoffOptions | undefined)?.[options] ?? [];
                    return <Field key={key} label={label}>
                      <select aria-label={label} className={inputClass} value={value} disabled={!handoffOptions||row.waybillPublished||busy}
                        onChange={event=>{
                          const next={...row.registrationHandoff};
                          if(event.target.value) next[key]=event.target.value;
                          else delete next[key];
                          updateRow(index,{registrationHandoff:next});
                        }}>
                        <option value="">Leave blank</option>
                        {value&&!choices.some(item=>item.code===value)?<option value={value}>{value}</option>:null}
                        {choices.map(item=><option key={item.code} value={item.code}>{handoffOptionLabel(item)}</option>)}
                      </select>
                    </Field>;
                  })}
                </div>
                {handoffError?<p role="status" className="mt-2 text-[10px] text-amber-300">{handoffError}</p>:null}
              </fieldset>

              <Field label="ဝန်ဆောင်မှု / Service Type">
                <select className={`${inputClass} !bg-white !text-black`} value={row.service_type} onChange={(e)=>updateRow(index,{service_type:e.target.value})}>
                  {REGISTRATION_SERVICES.map(service=><option key={service} value={service}>{service.replaceAll("_"," ")}</option>)}
                </select>
              </Field>

              <Field label="ကုန်သည်အဆင့် / Merchant Tier">
                <select disabled={!tierAccess?.can_select_tier} className={`${inputClass} !bg-white !text-black disabled:cursor-not-allowed disabled:opacity-60`} value={row.customer_tier} onChange={(e)=>{
                  const customer_tier=e.target.value;
                  const tier_override=Boolean(tierAccess?.registered && tierAccess?.profile_tier && customer_tier!==tierAccess.profile_tier);
                  updateRow(index,{customer_tier,tier_override});
                }}>
                  {REGISTRATION_TIERS.map(tier=><option key={tier} value={tier}>{tier}</option>)}
                </select>
                <span className="mt-1 block text-[9px] leading-4 text-[#8db4ce]">
                  {row.customer_tier === "STANDARD" ? `Standard · ${tierRule.included_kg ?? 3} kg included` : row.customer_tier === "ROYAL" ? `Royal · ${tierRule.included_kg ?? 5} kg included` : `Commitment · ${tierRule.included_kg ?? 5} kg included`}
                </span>
              </Field>

              <Field label="ငွေကောက်ခံပုံ / Collection Method">
                <select className={`${inputClass} !bg-white !text-black`} value={row.amount_entry_type} onChange={(e)=> {
                  const next=e.target.value as AmountType;
                  const patch:any={amount_entry_type:next};
                  if(isExact(next)){patch.item_price="";patch.delivery_charges="";patch.collectionPricing=collectionPricingForMethod(next,row.collectionPricing);}
                  else if(next==="DELIVERY_CHARGE_ONLY"){patch.item_price="";patch.merchant_stated_total_amount="";}
                  else patch.merchant_stated_total_amount="";
                  const nextRow={...row,...patch};
                  const nextRoute=routeForRow(nextRow,tariffOptions);
                  updateRow(index,{...patch,...routingPatch(nextRoute,nextRow),message:providerRoutingMessage(nextRoute)});
                }}>
                  {AMOUNT_TYPES.map(v=><option key={v} value={v}>{COLLECTION_METHOD_MY[v]}</option>)}
                </select>
              </Field>
            </div>
          </div>

          <div className="rounded-xl border border-[#f6b84b]/30 bg-[#1d2b37] p-3">
            <div className="mb-3 text-[10px] font-black uppercase tracking-[0.16em] text-[#f6b84b]">Charges & COD Inputs</div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {!isExact(type) && type!=="DELIVERY_CHARGE_ONLY" ? <Field label="ပစ္စည်းတန်ဖိုး / Item Price">
                <BufferedDataEntryInput type="number" className={inputClass} value={row.item_price} onCommit={(value)=>{
                  const item_price=value===""?"":Number(value);
                  const nextRow={...row,item_price};
                  const nextRoute=routeForRow(nextRow,tariffOptions);
                  updateRow(index,{item_price,...routingPatch(nextRoute,nextRow),message:providerRoutingMessage(nextRoute)});
                }}/>
              </Field>:null}

              {!isExact(type) ? <Field label="ကုန်သည်သတ်မှတ် ပို့ဆောင်ခ / Deli Fee (OS)">
                <BufferedDataEntryInput type="number" className={inputClass} value={row.delivery_charges} placeholder={String(automaticDeliveryCharge(row,tariffOptions)??"Approved tariff")} onCommit={(value)=>updateRow(index,{delivery_charges:value===""?"":Number(value)})}/>
              </Field>:null}

              {isExact(type) ? <div className="sm:col-span-2"><Field label="အတိအကျ / Final COD to Collect">
                <BufferedDataEntryInput type="number" min="0" step="1" className={inputClass} value={row.merchant_stated_total_amount} commitDelayMs={200} onCommit={(value)=>updateRow(index,{merchant_stated_total_amount:value===""?"":Number(value)})}/>
              </Field><div aria-live="polite" className="mt-2 rounded-lg border border-[#f6b84b]/50 bg-[#071b2b] px-3 py-2 text-amber-100"><div className="flex justify-between gap-3 font-bold"><span>လက်ခံသူထံမှ ကောက်ခံရမည့်ငွေ / Receiver total to collect</span><span>{money(expectedCod)}</span></div><p className="mt-1 text-[10px]">{exactStatus} · 0 = Nothing due</p></div></div>:null}

              <div className="sm:col-span-2 grid gap-2 rounded-lg border border-cyan-400/30 p-3 sm:grid-cols-3">
                {([
                  ["lengthCm","Length (cm)"],["widthCm","Width (cm)"],["heightCm","Height (cm)"],
                  ["packageCount","Package count"],["cbmRateMmk","Approved MMK per CBM"],
                  ["collectionOverride","အမှန်တစ်ကယ်ကျသင့်ငွေ (Final amount to collect)"],
                ] as const).filter(([key])=>key!=="collectionOverride"||!isExact(type)).map(([key,label])=><Field key={key} label={label}>
                  <BufferedDataEntryInput className={inputClass} type="number" min={key==="collectionOverride"?"0":"0.01"}
                    step={["lengthCm","widthCm","heightCm"].includes(key)?"0.01":"1"}
                    value={row.collectionPricing?.[key]??""} disabled={row.waybillPublished||busy}
                    onCommit={value=>updateRow(index,{collectionPricing:{...row.collectionPricing,[key]:value===""?"":Number(value)}})}/>
                </Field>)}
                <div className="sm:col-span-3 text-[10px] text-cyan-100">
                  {c.registration_collection?.volume!=null?`Volume ${Number(c.registration_collection.volume).toLocaleString(undefined,{maximumFractionDigits:6})} m³ · `:""}
                  {c.registration_collection?.weightDelivery!=null?`Weight delivery ${money(c.registration_collection.weightDelivery)} · `:""}
                  {c.registration_collection?.cbmDelivery!=null?`CBM delivery ${money(c.registration_collection.cbmDelivery)} · `:""}
                  {isExact(type)?"Exact COD uses the amount entered above. Dimensions do not change that amount.":c.registration_collection?.manual!=null?`Agreed collection ${money(c.registration_collection.manual)}`:"Leave the final amount field blank to use the calculated total."}
                </div>
              </div>

              <Field label="CBM Surcharge">
                <BufferedDataEntryInput type="number" className={inputClass} value={row.cbm_surcharge} onCommit={(value)=>updateRow(index,{cbm_surcharge:value===""?"":Number(value)})}/>
              </Field>

              <Field label="Other Surcharge">
                <BufferedDataEntryInput type="number" className={inputClass} value={row.other_surcharge} onCommit={(value)=>updateRow(index,{other_surcharge:value===""?"":Number(value)})}/>
              </Field>

              <div className="sm:col-span-2">
                <Field label="Remarks">
                  <BufferedDataEntryInput multiline rows={2} className={inputClass} value={row.remarks} onCommit={(value)=>updateRow(index,{remarks:value})}/>
                </Field>
              </div>
            </div>
          </div>

          {route.stationRequired?<div data-highway-station-selection-v19="true" className="rounded-xl border border-amber-300/40 bg-amber-400/10 p-3">
            <div className="mb-2 text-[10px] font-black uppercase tracking-[0.16em] text-amber-200">Highway Bus-Station Handoff</div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Highway Handoff Station Code">
                <select className={inputClass} value={row.handoffStationCode} disabled={row.waybillPublished||busy} onChange={event=>{
                  const station=DATA_ENTRY_HANDOFF_STATIONS.find(({code})=>code===event.target.value);
                  updateRow(index,{handoffStationCode:station?.code||"",handoffStationName:station?.code==="OTHER"?"":station?.name||"",
                    delivery_charges:"",calculation:{}});
                }}>
                  <option value="">Select highway station</option>
                  {DATA_ENTRY_HANDOFF_STATIONS.map(({code,name})=><option key={code} value={code}>{name}</option>)}
                </select>
              </Field>
              <Field label="Highway Handoff Station Name">
                {row.handoffStationCode==="OTHER"
                  ? <BufferedDataEntryInput className={inputClass} value={row.handoffStationName} disabled={row.waybillPublished||busy} onCommit={value=>updateRow(index,{handoffStationName:value})} placeholder="Type the actual gate name"/>
                  : <input className={inputClass} value={row.handoffStationName} readOnly/>}
              </Field>
              <Field label="Highway Delivery Charge (MMK)">
                <input className={inputClass} value={row.delivery_charges===""?(dataEntryHandoffStationCharge(row.handoffStationCode)??""):row.delivery_charges} readOnly/>
              </Field>
            </div>
            {!stationReady?<div className="mt-2 text-[10px] font-bold text-rose-300">Select a station and confirm the actual gate name before Calculate/Save.</div>:null}
          </div>:null}

          {deliverySurplus>0 && !isExact(type) ? <div className="rounded-xl border border-amber-300/40 bg-[#132b39] p-3 text-xs text-white" data-surplus-beneficiary-choice="true">
            <label className="block font-bold text-amber-200" htmlFor={`surplus-beneficiary-${index}`}>Delivery-price surplus beneficiary · {money(deliverySurplus)}</label>
            <select id={`surplus-beneficiary-${index}`} className={`${inputClass} mt-2 !bg-white !text-black`} value={approvedSurplusForBritium===deliverySurplus?"BRITIUM":approvedSurplusForBritium===0?"MERCHANT":"CUSTOM"} disabled={row.waybillPublished||busy} onChange={e=>{
              const beneficiary=e.target.value;
              if(beneficiary==="CUSTOM")return;
              updateRow(index,{merchant_payable_charges:beneficiary==="BRITIUM"?deliverySurplus:0,calculation:{},message:`Surplus allocated to ${beneficiary}. Recalculate and review before saving.`});
            }}>
              <option value="MERCHANT">Merchant — credit extra charge to merchant</option>
              <option value="BRITIUM">Britium — retain extra charge for special handling</option>
              {approvedSurplusForBritium>0&&approvedSurplusForBritium<deliverySurplus?<option value="CUSTOM">Mixed allocation — review in Finance</option>:null}
            </select>
            <p className="mt-2 text-[10px] text-cyan-100">Britium entitlement shown here includes the allocated surplus. Save/recalculate after selection; this does not change receiver COD.</p>
          </div> : null}

          {revisedFees ? <div className="grid gap-2 sm:grid-cols-2">
            <details className="rounded-lg border border-emerald-500/40 bg-emerald-950/50 p-2 text-xs text-emerald-100">
              <summary className="cursor-pointer font-bold">COD service fee · Removed</summary>
              <p className="pt-2">No separate COD service fee applies to cash advance or pay on delivery from 27 Nov 2026.</p>
            </details>
            <details className="rounded-lg border border-emerald-500/40 bg-emerald-950/50 p-2 text-xs text-emerald-100">
              <summary className="cursor-pointer font-bold">Customer KBZ Pay charge · Waived</summary>
              <p className="pt-2">The customer KBZ Pay charge is temporarily waived. Finance can record merchant payouts made by KBZ Pay in Merchant Settlement.</p>
            </details>
          </div> : !isExact(type) ? <div className="rounded-xl border border-cyan-300/35 bg-[#102a3c] p-3 text-xs" data-cod-fee-election="true">
            <label className="mb-2 block font-bold text-cyan-100">COD collection service fee · operator instruction</label>
            <select aria-label="Collect COD service fee" className={`${inputClass} !bg-white !text-black`} value={feeElection} disabled={row.waybillPublished||busy} onChange={e=>writeFeeChoice(e.target.value,feeReason)}>
              <option value="UNSELECTED">Select fee instruction</option>
              <option value="COLLECT">Yes — request COD service fee</option>
              <option value="WAIVE">No — request COD fee waiver</option>
            </select>
            {feeElection==="WAIVE" ? <div className="mt-2"><Field label="Waiver reason (required for Finance approval)"><BufferedDataEntryInput className={inputClass} value={feeReason} onCommit={value=>writeFeeChoice("WAIVE",value)}/></Field>{!feeReason.trim()?<p className="mt-1 text-amber-200">Reason required; Finance should not approve this waiver yet.</p>:null}</div>:null}
            <p className="mt-2 text-cyan-100">Indicative fee: {money(codFeePreview(c.cod_amount,pickupPaymentType).amount)}. This instruction does not change receiver COD automatically; Finance must confirm the fee payer and post it through an approved settlement process.</p>
          </div> : null}

          {fullMode ? <details data-financial-details-v85="true" className="rounded-xl border border-[#8d7b55] bg-[#bfb6a2]">
            <summary className="cursor-pointer list-none px-3 py-3 text-[10px] font-black uppercase tracking-[0.14em] text-[#2b2416]">Financial Calculation Details · click only when needed</summary>
            <div className="border-t border-[#8d7b55] p-3 text-[11px]">
              <div className="space-y-1">
                <div className="flex justify-between gap-4 text-[13px]"><span className="font-black">Receiver Total to Collect</span><b>{money(expectedCod)}</b></div>
                <div className="flex justify-between gap-4"><span>Item Price</span><b>{money(row.item_price)}</b></div>
                <div className="flex justify-between gap-4"><span>Customer Delivery Charge</span><b>{money(c.effective_declared_delivery_charge ?? row.delivery_charges)}</b></div>
                <div className="flex justify-between gap-4"><span>Base Delivery Tariff</span><b>{money(c.base_tariff)}</b></div>
                <div className="flex justify-between gap-4"><span>COD Service Fee</span><b>{money(codFeeAmount)}</b></div>
                <div className="flex justify-between gap-4"><span>COD Fee Policy</span><b>{codFeeStatus || "—"}</b></div>
                <div className="flex justify-between gap-4"><span>Britium Entitlement</span><b>{money(totalBritiumEntitlement)}</b></div>
                <div className="flex justify-between gap-4"><span>Delivery Difference</span><b>{money(c.delivery_difference)}</b></div>
                <div className="mt-2 flex justify-between gap-4 border-t border-[#8d7b55] pt-2 text-[13px]"><span className="font-black">Merchant Settlement (not customer total)</span><b>{money(c.merchant_final_settlement_amount)}</b></div>
              </div>
            </div>
          </details> : <div className="rounded-xl border border-[#f6b84b]/35 bg-[#071b2b] p-3">
            <div className="mb-2 text-[10px] font-black uppercase tracking-[0.16em] text-[#f6b84b]">Current Calculation Summary</div>
            <div className="space-y-1 text-[11px]">
              <div className="flex justify-between gap-4 text-[13px]"><span className="font-black text-[#f6b84b]">Receiver Total to Collect</span><b className="text-[#f6b84b]">{money(expectedCod)}</b></div>
              <div className="flex justify-between gap-4"><span className="text-[#8db4ce]">Item Price</span><b>{money(row.item_price)}</b></div>
              <div className="flex justify-between gap-4"><span className="text-[#8db4ce]">Customer Delivery Charge</span><b>{money(c.effective_declared_delivery_charge ?? row.delivery_charges)}</b></div>
              <div className="flex justify-between gap-4"><span className="text-[#8db4ce]">Base Delivery Tariff</span><b>{money(c.base_tariff)}</b></div>
              <div className="flex justify-between gap-4"><span className="text-[#8db4ce]">COD Service Fee</span><b>{money(codFeeAmount)}</b></div>
              <div className="flex justify-between gap-4"><span className="text-[#8db4ce]">COD Fee Policy</span><b>{codFeeStatus || "—"}</b></div>
              <div className="flex justify-between gap-4"><span className="text-[#8db4ce]">Britium Entitlement</span><b>{money(totalBritiumEntitlement)}</b></div>
              <div className="mt-2 flex justify-between gap-4 border-t border-[#31506a] pt-2"><span className="font-black text-[#8db4ce]">Merchant Settlement (internal)</span><b>{money(c.merchant_final_settlement_amount)}</b></div>
            </div>
          </div>}

          <details open={fullMode || (route.mapRequired && row.locationStatus!=="SYNCED")} className={`order-2 rounded-xl border ${fullMode?"border-[#8d7b55] bg-[#bfb6a2]":"border-[#31506a] bg-[#071b2b]"}`}>
            <summary className="cursor-pointer list-none px-3 py-3 text-[10px] font-black uppercase tracking-[0.14em] text-cyan-200">
              Location & Address History · {locationReady?"READY":"ACTION REQUIRED"}
            </summary>
            <div className="space-y-3 border-t border-[#31506a] p-3">
              <DeliveryAddressHistory wayId={row.delivery_way_id || canonicalWayId(row.pickup_id,row.parcel_sequence)}/>
              <DataEntryLocationEditor
                pickupId={row.pickup_id}
                parcelSequence={row.parcel_sequence}
                deliveryWayId={row.delivery_way_id}
                address={row.delivery_address}
                township={row.township}
                ward={row.sourceWard}
                postalCode={row.sourcePostalCode}
                externalCandidate={row.locationCandidate}
                autoResolveDelayMs={row.importedFromOs?Math.min(900+index*120,5000):900}
                deferInteractiveMap={row.importedFromOs}
                deferAutomaticResolution={row.importedFromOs}
                externalResolutionStatus={row.locationStatus}
                enabled={route.mapRequired}
                disabledReason={route.stationRequired
                  ?"Google Map is disabled for outside-core highway-terminal handoffs."
                  :"Google Map is disabled for outside-core Royal Express routes."}
                reloadToken={locationReloadToken}
                onResolutionChange={(locationStatus)=>updateRow(index,{locationStatus})}
                onCandidateChange={(locationCandidate)=>updateRow(index,{locationCandidate})}
                onMapFocusChange={onMapFocusChange}
              />
            </div>
          </details>

          {!fullMode?<details className="order-3 rounded-xl border border-[#31506a] bg-[#071b2b]">
            <summary className="cursor-pointer list-none px-3 py-3 text-[10px] font-black uppercase tracking-[0.14em] text-cyan-200">
              Backend Settlement Details · {text(c.validation_status)||"NOT CALCULATED"}
            </summary>
            <div className="border-t border-[#31506a] p-3">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <MoneyBox label="Receiver Total to Collect" value={expectedCod} highlight />
                <MoneyBox label="Customer Delivery Charge" value={c.effective_declared_delivery_charge ?? c.delivery_charges ?? row.delivery_charges} />
                <MoneyBox label="COD Service Fee" value={codFeeAmount} />
                <MoneyBox label="COD Fee Policy" value={codFeeStatus || "—"} />
                <MoneyBox label="Backend Surcharges" value={c.backend_calculated_delivery_surcharges} />
                <MoneyBox label="Base Tariff" value={c.base_tariff} />
                <MoneyBox label="Weight Surcharge" value={c.weight_surcharge} />
                <MoneyBox label="Britium Entitlement (allocated)" value={totalBritiumEntitlement} highlight />
                {c.partner_share_mmk!=null&&<MoneyBox label="A Were Taw entitlement (60%)" value={c.partner_share_mmk} />}
                <MoneyBox label="Delivery Difference" value={c.delivery_difference} />
                <MoneyBox label="Merchant Settlement" value={c.merchant_final_settlement_amount} highlight />
              </div>
              <div className="mt-3 grid grid-cols-1 gap-2">
                <div className={serverClass}>Settlement direction: <b>{text(c.settlement_direction)||"—"}</b></div>
                <div className={serverClass}>Merchant adjustment: <b>{money(c.merchant_settlement_adjustment)}</b></div>
                <div className={serverClass}>Validation: <b>{text(c.validation_status)||"NOT CALCULATED"}</b></div>
              </div>
            </div>
          </details>:null}
        </div>
      </fieldset>

      {(row.calculationFailed || row.calculation?.validation_status==="ERROR") && /No active tariff exists/i.test(text(row.calculation?.validation_message)||row.message||"") ? (
        <div role="alert" className="mx-4 mb-3 rounded-lg border border-amber-400/50 bg-amber-950/40 p-3 text-[11px] font-semibold text-amber-100">
          <b>Missing active Finance tariff — Save is blocked.</b>
          <div className="mt-1">Township: {text(row.township)||"Not selected"} · Customer tier: {text(row.customer_tier)||"Backend-resolved merchant tier"}.</div>
          <div className="mt-1">The displayed customer delivery charge cannot be reconciled to an active Finance tariff. Ask the tariff administrator to verify the selected provider’s catalog and Finance tariff master. Use Pending / Skip to preserve entry without an incorrect settlement.</div>
        </div>
      ):null}
      {row.message ? <div className="mx-4 mb-3 rounded-lg border border-[#3aa7de]/30 bg-[#061524] p-3 text-[11px] text-[#9fd7f6]">{row.message}</div>:null}

      <div className={`sticky bottom-0 z-10 border-t p-3 backdrop-blur ${fullMode?"border-[#9c8d6c] bg-[#bfb6a2]/95":"border-[#31506a] bg-[#0b2236]/95"}`}>
        {consolidatedPickup && <OriginalMerchantField row={row} disabled={groupingLocked(row)||row.grouping?.status==="RESERVED"||row.waybillPublished || busy || row.skipped || row.checking || row.calculating}
          onSelect={(sourceMerchantCode,sourceMerchantName)=>updateRow(index,{sourceMerchantCode,sourceMerchantName})}/>}
        {fullMode?<div data-operator-workflow-v86="true" className="mb-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
          <button type="button" data-address-action onClick={()=>validateInput(index)} disabled={busy || row.checking || row.calculating} className="rounded-lg border border-[#6b5d3d] bg-[#efe9db] px-3 py-2 text-[10px] font-black text-[#2b2416] disabled:opacity-50">CHECK INPUT</button>
          <button type="button" data-address-action onClick={()=>void saveDraft(index)} disabled={busy || row.checking || row.calculating || row.saved || !!row.grouping} className="rounded-lg border border-[#6b5d3d] bg-[#efe9db] px-3 py-2 text-[10px] font-black text-[#2b2416] disabled:opacity-50">SAVE DRAFT</button>
          <button type="button" onClick={()=>void lookupPhoneHistory(index,row.recipient_phone)} disabled={busy || text(row.recipient_phone).replace(/\D/g,"").length<6 || row.historyLookupStatus==="CHECKING"} className="rounded-lg border border-[#6b5d3d] bg-[#efe9db] px-3 py-2 text-[10px] font-black text-[#2b2416] disabled:opacity-50">CHECK MOBILE HISTORY</button>
        </div>:null}
        <div className={`grid grid-cols-1 gap-2 ${fullMode?"sm:grid-cols-4":"sm:grid-cols-[auto_1fr_1.2fr]"}`}>
          <button type="button" onClick={() => skip(index)} disabled={busy || row.checking || row.calculating || row.saved || !!row.grouping} className={`rounded-lg border px-3 py-2.5 text-[10px] font-black disabled:opacity-50 ${fullMode?"border-amber-600/50 bg-amber-100 text-amber-900":"border-amber-300/40 text-amber-200"}`}>{row.skipped ? "RESUME" : "PENDING / SKIP"}</button>
          <button type="button" data-address-action onClick={() => calculate(index)} disabled={groupingLocked(row)||busy || row.calculating || row.skipped} className={`inline-flex items-center justify-center gap-2 rounded-lg border px-3 py-2.5 text-[11px] font-black disabled:opacity-50 ${fullMode?"border-sky-500 bg-sky-100 text-sky-900":"border-[#3aa7de]/50 bg-[#12314a] text-[#8fd3ff]"}`}>
            {row.calculating ? <Loader2 size={14} className="animate-spin" /> : <Calculator size={14}/>} CALCULATE
          </button>
          <button type="button" data-address-action onClick={() => save(index)} disabled={saveBlocked} className={`inline-flex items-center justify-center gap-2 rounded-lg px-3 py-2.5 text-[11px] font-black disabled:opacity-40 ${fullMode?"bg-emerald-600 text-white":"bg-[#21c7e8] text-[#04111d]"}`}>
            {row.checking ? <Loader2 size={14} className="animate-spin" /> : <Save size={14}/>} {row.saved?"REGISTERED":row.groupingManaged?(row.grouping?.status==="RESERVED"?"SAVE CORRECTION":"SAVE TO GROUP"):row.registrationExists?"SAVE CHANGES":"SAVE"}
          </button>
          {fullMode?<button type="button" data-address-action onClick={()=>void saveAndNext(index)} disabled={saveBlocked || row.saved} className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#163c7a] px-3 py-2.5 text-[11px] font-black text-white disabled:opacity-40">
            {row.checking ? <Loader2 size={14} className="animate-spin" /> : <Save size={14}/>} SAVE & NEXT
          </button>:null}
        </div>
        {groupingLocked(row)?<p className="mt-3 text-xs font-bold text-amber-300">This Way is locked by the grouping workflow. Use the official correction process for finalized Ways.</p>:row.waybillPublished?<p className="mt-3 text-xs font-bold text-amber-300">Waybill published — registration editing and deletion are locked.</p>:row.registrationExists&&deleteRegistration?<div className="mt-3 border-t border-rose-300/30 pt-3">
          {!deleteOpen?<button type="button" disabled={busy||row.checking} onClick={()=>setDeleteOpen(true)} className="min-h-11 rounded-lg border border-rose-400 bg-rose-950 px-3 text-xs font-bold text-rose-100 disabled:opacity-40">Delete unpublished registration</button>:<div className="space-y-2 rounded-xl bg-[#061524] p-3">
            <p className="text-xs text-white">Remove this registration before waybill publication. Pickup photos and an audit recovery record are retained.</p>
            <label className="block text-xs text-white">Deletion reason<input value={deleteReason} onChange={event=>setDeleteReason(event.target.value)} placeholder="Why is this registration being deleted?" className="mt-1 min-h-11 w-full rounded-lg border border-rose-400 bg-white px-3 text-black"/></label>
            <div className="flex flex-wrap gap-2"><button type="button" disabled={busy||row.checking||deleteReason.trim().length<3} onClick={()=>void deleteRegistration(index,deleteReason)} className="min-h-11 rounded-lg bg-rose-600 px-4 text-xs font-bold text-white disabled:opacity-40">Confirm deletion</button><button type="button" disabled={row.checking} onClick={()=>setDeleteOpen(false)} className="min-h-11 rounded-lg border border-[#31506a] px-4 text-xs text-white">Cancel deletion</button></div>
          </div>}
        </div>:null}
        {!photoReady || !locationReady ? <div className={`mt-2 text-[9px] ${fullMode?"text-amber-900":"text-amber-200"}`}>
          {!photoReady?"Photo verification is still required. ":""}{!locationReady?"Location review is still required before Wayplan / dispatch; Data Entry save and waybill creation can proceed.":""}
        </div>:null}
      </div>
    </section>
  );
});
function BritiumQuickTools({ hidden = false }: { hidden?: boolean }) {
  const [isProcessing, setIsProcessing] = useState(false);
  const [statusText, setStatusText] = useState('');
  const [customPickupId, setCustomPickupId] = useState('');
  const [quickToolsOpen,setQuickToolsOpen]=useState(false);
  
  const geocodeInputRef = useRef<HTMLInputElement>(null);
  const convertInputRef = useRef<HTMLInputElement>(null);

  const handleAutoGeocode = async (event: any) => {
    const file = event.target.files?.[0];
    if (!file) return;

    setIsProcessing(true);
    setStatusText('Offline Geocoding... (Instant)');

    try {
      const XLSX: any = await import("xlsx");
      const data = await file.arrayBuffer();
      const workbook = XLSX.read(data, { type: 'array' });
      const sheetName = workbook.SheetNames[0];
      const worksheet = workbook.Sheets[sheetName];
      const rows = XLSX.utils.sheet_to_json<any>(worksheet);

      // Embedded offline coordinate mapping (No API limits)
      const coordsMap: Record<string, [number, number]> = {
        'ရွှေပြည်သာ': [16.98, 96.09], 'သင်္ဃန်းကျွန်း': [16.82, 96.20], 'မရမ်းကုန်း': [16.86, 96.14],
        'လှိုင်သာယာ': [16.87, 96.06], 'Hlaingtharya (West) Township': [16.87, 96.06],
        'Hlaingtharya(East) Township': [16.87, 96.06], 'ဒဂုံ': [16.79, 96.15], 'လှိုင်': [16.84, 96.12],
        'သာကေတ': [16.80, 96.21], 'တောင်ဥက္ကလာပ': [16.84, 96.19], 'အင်းစိန်': [16.89, 96.10],
        'မင်္ဂလာဒုံ': [17.02, 96.13], 'ရန်ကင်း': [16.83, 96.16], 'အလုံ': [16.78, 96.12],
        'တာမွေ': [16.80, 96.17], 'မြောက်ဥက္ကလာပ': [16.90, 96.16], 'ကျောက်တံတား': [16.77, 96.16],
        'ဗိုလ်တထောင်': [16.77, 96.17], 'လသာ': [16.78, 96.15], 'ဒေါပုံ': [16.78, 96.19],
        'လမ်းမတော်': [16.78, 96.14], 'ပန်းဘဲတန်း': [16.77, 96.15], 'ကမာရွတ်': [16.82, 96.13],
        'ဗဟန်း': [16.81, 96.15], 'စမ်းချောင်း': [16.80, 96.13], 'အောင်မြေသာစံ': [22.0, 96.1],
        'ချမ်းမြသာစည်': [21.94, 96.1], 'ပြည်ကြီးတံခွန်': [21.91, 96.1], 'မဟာအောင်မြေ': [21.96, 96.1],
        'ပုဗ္ဗသီရိ': [19.8, 96.15], 'ဇမ္ဗူသီရိ': [19.74, 96.1], 'ပျဉ်းမနား': [19.74, 96.2]
      };

      let updatedCount = 0;
      for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        if (row['Action'] === 'APPLY_CORRECTION' && (!row['Corrected Latitude'] || !row['Corrected Longitude'])) {
          const t = row['Township'] ? String(row['Township']).trim() : '';
          
          if (coordsMap[t]) {
            row['Corrected Latitude'] = coordsMap[t][0];
            row['Corrected Longitude'] = coordsMap[t][1];
          } else {
            // Fallback to central Yangon if township is unrecognized
            row['Corrected Latitude'] = 16.8;
            row['Corrected Longitude'] = 96.15;
          }
          updatedCount++;
        }
      }

      setStatusText(`Writing file... (${updatedCount} fixed)`);
      const newWorksheet = XLSX.utils.json_to_sheet(rows);
      workbook.Sheets[sheetName] = newWorksheet;
      const excelBuffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
      downloadFile(excelBuffer, `Fixed_${file.name}`);
      setStatusText('Success! Instant fix complete.');
    } catch (error) {
      console.error(error);
      setStatusText('Error processing file.');
    } finally {
      setTimeout(() => { setIsProcessing(false); setStatusText(''); }, 3000);
      if (geocodeInputRef.current) geocodeInputRef.current.value = '';
    }
  };

  const handleTemplateConvert = async (event: any) => {
    const file = event.target.files?.[0];
    if (!file) return;

    const rawId = document.getElementById("customPickupIdInput") ? (document.getElementById("customPickupIdInput") as HTMLInputElement).value : customPickupId;
    if (!rawId.trim()) {
      setStatusText('⚠️ Enter the Target Pickup ID first!');
      setTimeout(() => setStatusText(''), 3000);
      return;
    }

    setIsProcessing(true);
    setStatusText('Applying Option 1: Consolidated Mode...');

    try {
      const XLSX: any = await import("xlsx");
      const data = await file.arrayBuffer();
      const workbook = XLSX.read(data, { type: 'array' });
      const rows = XLSX.utils.sheet_to_json<any>(workbook.Sheets[workbook.SheetNames[0]], { defval: "" });

      const pickupId = rawId.trim();

      const fuzzyGet = (row: any, keywords: string[]) => {
        const keys = Object.keys(row);
        for (const kw of keywords) {
          const matchedKey = keys.find(k => k.toLowerCase().includes(kw.toLowerCase()));
          if (matchedKey && row[matchedKey] !== undefined && row[matchedKey] !== "") {
            return String(row[matchedKey]).trim();
          }
        }
        return "";
      };

      const knownTownships = ["ရွှေပြည်သာ", "သင်္ဃန်းကျွန်း", "မရမ်းကုန်း", "လှိုင်သာယာ", "အင်းစိန်", "မင်္ဂလာဒုံ", "မြောက်ဥက္ကလာပ", "တောင်ဥက္ကလာပ", "သာကေတ", "ဒေါပုံ", "ပုဇွန်တောင်", "ဗိုလ်တထောင်", "ကျောက်တံတား", "ပန်းဘဲတန်း", "လသာ", "လမ်းမတော်", "အလုံ", "ကြည့်မြင်တိုင်", "စမ်းချောင်း", "ဗဟန်း", "ဒဂုံ", "ကမာရွတ်", "လှိုင်", "တောင်ဒဂုံ", "မြောက်ဒဂုံ", "အရှေ့ဒဂုံ", "ဒဂုံဆိပ်ကမ်း", "မင်္ဂလာတောင်ညွန့်", "တာမွေ", "ရန်ကင်း", "ပုဗ္ဗသီရိ", "ဇမ္ဗူသီရိ", "အောင်မြေသာစံ", "ချမ်းမြသာစည်"];

      const waybillRows = rows.map((row: any, index: number) => {
        const seq = row["Seq"] || row["No"] || row["Row"] || index + 1;
        const finalWayId = (pickupId.toUpperCase() !== 'AUTO') 
          ? `${pickupId}-${String(seq).padStart(3, '0')}` 
          : fuzzyGet(row, ["way id", "tracking", "pickup id"]);

        let rawTownship = fuzzyGet(row, ["township", "မြို့နယ်", "provider"]);
        const rawAddress = fuzzyGet(row, ["address", "လိပ်စာ", "delivery"]);

        if (!rawTownship || rawTownship === "-" || rawTownship.trim() === "") {
          for (const t of knownTownships) {
            if (rawAddress.includes(t)) {
              rawTownship = t;
              break;
            }
          }
          if (!rawTownship || rawTownship === "-") {
            const match = rawAddress.match(/([^\s၊,]+)(?=\s*မြို့နယ်)/);
            if (match) rawTownship = match[1].trim();
          }
        }

        // OPTION 1 LOGIC: Embed original merchant securely into the Address field for the physical label
        const realMerchant = fuzzyGet(row, ["merchant", "sender", "ကုန်သည်"]);
        const safeAddress = (realMerchant && realMerchant !== "-") 
          ? `[Sender: ${realMerchant}] ${rawAddress}` 
          : rawAddress;

        return {
          "Way ID / Pickup ID": finalWayId,
          "Merchant Name": realMerchant,
          "Receiver Name": fuzzyGet(row, ["receiver", "customer", "အမည်", "name"]),
          "Receiver Phone": fuzzyGet(row, ["phone", "contact", "ဖုန်း"]),
          "City (Dropdown)": fuzzyGet(row, ["city", "region", "တိုင်း", "ပြည်နယ်"]) || "",
          "Township (Dropdown)": rawTownship,
          "Ward / Village Tract (Dropdown)": fuzzyGet(row, ["ward", "ရပ်ကွက်"]),
          "Postal Code (Auto)": fuzzyGet(row, ["postal", "zip", "စာတိုက်"]),
          "Receiver Address": safeAddress, 
          "Actual Weight (KG)": fuzzyGet(row, ["weight", "kg", "အလေးချိန်"]) || "1",
          "Service Type": fuzzyGet(row, ["service", "ဝန်ဆောင်မှု"]) || "STANDARD",
          "Payment Type": fuzzyGet(row, ["payment", "ငွေပေးချေမှု"]) || "ITEM_PRICE_PLUS_DECLARED_DELIVERY",
          "Item Price": fuzzyGet(row, ["item", "cod", "တန်ဖိုး", "price"]),
          "OS Set Price": fuzzyGet(row, ["os set", "delivery charge", "deli", "ပို့ဆောင်ခ"]),
          "Merchant Tier": fuzzyGet(row, ["tier", "အဆင့်"]) || "STANDARD",
          "မြို့နယ် / ဝန်ဆောင်မှုပေးသူ\n(Township / Service Provider)": rawTownship
        };
      });

      const newWorkbook = XLSX.utils.book_new();
      const newWorksheet = XLSX.utils.json_to_sheet(waybillRows);
      XLSX.utils.book_append_sheet(newWorkbook, newWorksheet, "Converted Data");
      
      const excelBuffer = XLSX.write(newWorkbook, { bookType: 'xlsx', type: 'array' });
      downloadFile(excelBuffer, `OS_Template_Option1_${file.name}`);
      setStatusText('Option 1 File Ready!');
    } catch (error) {
      console.error(error);
      setStatusText('Error converting template.');
    } finally {
      setTimeout(() => { setIsProcessing(false); setStatusText(''); }, 3000);
    }
  };

  const downloadFile = (buffer: any, filename: string) => {
    const data = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const url = window.URL.createObjectURL(data);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    window.URL.revokeObjectURL(url);
  };

  if (hidden) return null;

  return (
    <>
      <button
        type="button"
        data-quick-tools-toggle="true"
        aria-expanded={quickToolsOpen}
        onClick={()=>setQuickToolsOpen((open)=>!open)}
        className="fixed bottom-6 right-6 z-[9998] rounded-full border border-[#2b6388] bg-[#0c1e2c] px-4 py-2.5 text-[11px] font-black text-[#f6b84b] shadow-xl hover:bg-[#12314a]"
      >
        {quickToolsOpen ? "CLOSE DATA TOOLS" : "DATA TOOLS"}
      </button>
      {quickToolsOpen?(
      <div className="fixed bottom-20 right-6 z-[9999] flex w-72 flex-col gap-2 rounded-xl border border-[#2b6388] bg-[#0c1e2c] p-4 shadow-2xl">
        <div className="mb-1 flex items-center justify-between gap-3">
          <div className="text-[11px] font-black uppercase tracking-widest text-[#f6b84b]">
            Data Processing Tools
          </div>
          <button
            type="button"
            aria-label="Close Data Processing Tools"
            onClick={()=>setQuickToolsOpen(false)}
            className="rounded-md border border-[#2b6388] px-2 py-1 text-xs font-black text-white hover:bg-[#12314a]"
          >
            ×
          </button>
        </div>
      
      <div className="flex flex-col gap-1 mb-2">
        <label className="text-[10px] font-bold text-[#8db4ce]">Remarkable Name (Bulk Container ID)</label>
        <input 
          type="text" 
          defaultValue={customPickupId} id="customPickupIdInput" 
          onChange={e => setCustomPickupId(e.target.value)} 
          placeholder="e.g. INBOUND-0609"
          className="w-full rounded border border-[#1a3a5c] bg-[#061524] px-2 py-1.5 text-xs font-bold text-white outline-none focus:border-[#f6b84b]"
        />
      </div>
      
      <input type="file" accept=".xlsx, .xls" ref={convertInputRef} onChange={handleTemplateConvert} className="hidden" />
      <button 
        onClick={() => convertInputRef.current?.click()}
        disabled={isProcessing}
        className="rounded bg-[#1a3a53] px-4 py-2 text-xs font-bold text-white hover:bg-[#2b6388] disabled:opacity-50"
      >
        📄 Convert Manifest to Waybill
      </button>

      <input type="file" accept=".xlsx, .xls" ref={geocodeInputRef} onChange={handleAutoGeocode} className="hidden" />
      <button 
        onClick={() => geocodeInputRef.current?.click()}
        disabled={isProcessing}
        className="rounded bg-[#1a3a53] px-4 py-2 text-xs font-bold text-white hover:bg-[#2b6388] disabled:opacity-50"
      >
        🎯 Auto-Geocode Review File
      </button>

      {statusText && (
        <div className="mt-2 text-center text-[10px] font-bold text-[#f6b84b] animate-pulse">
          {statusText}
        </div>
      )}
      </div>
      ):null}
    </>
  );
}

export default function DataEntryFinancialV2Page() {
  const [mutationMode,setMutationMode]=useState("MUTATION_SHADOW");
  const [pickups,setPickups]=useState<Pickup[]>([]);
  const [selectedPickupId,setSelectedPickupId]=useState("");
  const [dataEntryTab,setDataEntryTab]=useState<"ENTRY"|"STAFF_PROGRESS"|"RECONCILIATION"|"DATA_TOOLS"|"PHOTOS">("ENTRY");
  const [toolDrawer,setToolDrawer]=useState<"BATCH"|"CONTRACT"|"EXPORT"|null>(null);
  const [rows,setRows]=useState<ParcelRow[]>([]);
  const [photoRequired,setPhotoRequired]=useState(true);
  const [rowsPickupId,setRowsPickupId]=useState("");
  const [bulkImportDrafts,setBulkImportDrafts]=useState<Record<string,BulkImportDraft>>({});
  const [bulkImportOrder,setBulkImportOrder]=useState<string[]>([]);
  const [loading,setLoading]=useState(true);
  const [loadingRows,setLoadingRows]=useState(false);
  const [workspaceLoadFailure,setWorkspaceLoadFailure]=useState<{pickupId:string;message:string}|null>(null);
  const [message,setMessage]=useState("");
  const [fullRegistration,setFullRegistration]=useState(false);
  const [excelUploadOpen,setExcelUploadOpen]=useState(false);
  const templateDownloadRef=useRef<OsBulkTemplateDownloadHandle>(null);
  const [handoffOptions,setHandoffOptions]=useState<RegistrationHandoffOptions>();
  const [handoffError,setHandoffError]=useState("");
  const [streets,setStreets]=useState<RegistrationStreet[]>([]);
  useEffect(()=>{
    let active=true;
    void loadRegistrationStreetMaster().then(options=>{if(active)setStreets(options);}).catch(()=>{});
    void loadRegistrationHandoffOptions().then(options=>{
      if(active){setHandoffOptions(options);setHandoffError("");}
    }).catch(()=>{
      if(active)setHandoffError("Handoff lists are unavailable. Refresh the page to try again.");
    });
    return ()=>{active=false;};
  },[]);

  function openExcelUpload(){
    setDataEntryTab("ENTRY");
    setToolDrawer(null);
    setExcelUploadOpen(true);
  }
  function downloadBulkExcelTemplate(){
    openExcelUpload();
    void templateDownloadRef.current?.downloadTemplate();
  }
  const [waybillBusy,setWaybillBusy]=useState(false);
  const [groupingBusy,setGroupingBusy]=useState(false);
  const [groupingPickupState,setGroupingPickupState]=useState<GroupingPickupState|null>(null);
  const groupingPanelRef=useRef<WayIdStagingPanelHandle>(null);
  const [waybillMessage,setWaybillMessage]=useState("");
  const [waybillMessageKind,setWaybillMessageKind]=useState<"SUCCESS"|"ERROR">("SUCCESS");
  const [locationReloadToken,setLocationReloadToken]=useState(0);
  const [tariffOptions,setTariffOptions]=useState<TariffOption[]>([]);
  const [providerOptions,setProviderOptions]=useState<ProviderOption[]>([]);
  const [tierAccess,setTierAccess]=useState<MerchantTierAccess>({
    merchant_id:"",registered:false,profile_tier:"",resolved_customer_tier:"STANDARD",
    can_select_tier:true,can_override_profile_tier:false,tier_rules:{}
  });
  const [downloadFrom,setDownloadFrom]=useState("");
  const [downloadTo,setDownloadTo]=useState("");
  const [downloadScope,setDownloadScope]=useState<"ALL"|"CURRENT_PICKUP">("ALL");
  const [downloadBusy,setDownloadBusy]=useState(false);
  const [downloadMessage,setDownloadMessage]=useState("");
  const [bulkCalculating,setBulkCalculating]=useState(false);
  const [bulkSaving,setBulkSaving]=useState(false);
  const [bulkMessage,setBulkMessage]=useState("");
  const [additionalCount,setAdditionalCount]=useState(1);
  const [additionalReason,setAdditionalReason]=useState("");
  const [addingRegistration,setAddingRegistration]=useState(false);
  const [locationReviewBusy,setLocationReviewBusy]=useState(false);
  const [progressDate,setProgressDate]=useState(()=>yangonDateKey());
  const [staffProgress,setStaffProgress]=useState<any>({summary:{},pickups:[],merchants:[],staff:[]});
  const [staffProgressLoading,setStaffProgressLoading]=useState(false);
  const [staffProgressMessage,setStaffProgressMessage]=useState("");
  const [gridSearch,setGridSearch]=useState("");
  const [gridOpening,setGridOpening]=useState(false);
  const gridTargetRef=useRef<RegistrationGridTarget|null>(null);
  const retainedRowsByPickup=useRef(new Map<string,ParcelRow[]>());
  const [mapFocusMode,setMapFocusMode]=useState(false);
  const [gridFilter,setGridFilter]=useState<"ALL"|"REGISTERED"|"PENDING">("ALL");
  // Recycled editor model: render one editable parcel form at a time.
  // All other parcels stay as lightweight state/table rows instead of mounting hundreds of text inputs.
  const PAGE_SIZE=1;
  const [pageIndex,setPageIndex]=useState(0);
  const pageStart=Math.min(pageIndex,Math.max(0,Math.ceil(rows.length/PAGE_SIZE)-1))*PAGE_SIZE;
  const locationReviewInputRef=useRef<HTMLInputElement|null>(null);
  const manualLocationCorrectionsRef=useRef(new Map<string,DeliveryLocation>());

  const selectedPickup=useMemo(()=>pickups.find(p=>p.pickup_id===selectedPickupId)||null,[pickups,selectedPickupId]);
  const groupingActive=groupingPickupState?.pickup_id===selectedPickupId&&groupingPickupState.managed;
  const groupingDirty=rows.some(row=>row.pickup_id===selectedPickupId&&row.groupingDirty);
  function groupingRefresh(){
    setEvidenceReloadToken(token=>token+1);
    void refreshDailyGrid();
    void loadStaffProgress(progressDate);
  }
  const dailyPickupProgress=useMemo(()=>pickups
    .filter((pickup)=>pickupDateKey(pickup)===progressDate)
    .map((pickup)=>{
      const requested=requestedParcelCount(pickup);
      const authorized=authorizedParcelCount(pickup);
      const registered=positiveInt(pickup.registered_parcels);
      return {...pickup,requested,authorized,registered,remaining:Math.max(authorized-registered,0)};
    })
    .sort((a,b)=>b.remaining-a.remaining||a.pickup_id.localeCompare(b.pickup_id)),[pickups,progressDate]);
  const dailyProgressSummary=useMemo(()=>dailyPickupProgress.reduce((summary,pickup)=>({
    pickups:summary.pickups+1,
    authorized:summary.authorized+pickup.authorized,
    registered:summary.registered+pickup.registered,
    remaining:summary.remaining+pickup.remaining,
  }),{pickups:0,authorized:0,registered:0,remaining:0}),[dailyPickupProgress]);
  const bulkUploadSelected=selectedPickupId===BULK_UPLOAD_PICKUP_ID;
  const sequenceFloorByPickup=useMemo(()=>Object.fromEntries(pickups.map((pickup)=>{
    const draft=bulkImportDrafts[pickup.pickup_id];
    const draftMaximum=draft?.rows.reduce((maximum,row)=>Math.max(maximum,row.parcel_sequence),0)||0;
    return [pickup.pickup_id,Math.max(pickup.registered_parcels,draftMaximum)];
  })),[bulkImportDrafts,pickups]);
  const importedLocationSummary=useMemo(()=>{
    const summary={total:0,synced:0,notRequired:0,resolving:0,review:0,interrupted:0,skipped:0};
    for(const row of rows){
      summary.total+=1;
      summary[locationReadiness(row,routeForRow(row,tariffOptions))]+=1;
    }
    return summary;
  },[rows,tariffOptions]);
  const consolidatedLocationReviewRows=useMemo(()=>{
    const combined=[...Object.values(bulkImportDrafts).flatMap((draft)=>draft.rows),...rows];
    const unique=new Map<string,ParcelRow>();
    for(const row of combined) unique.set(`${row.pickup_id}:${row.parcel_sequence}`,row);
    return [...unique.values()].filter((row)=>
      !row.skipped&&!groupingLocked(row)&&row.locationStatus!=="SYNCED"&&routeForRow(row,tariffOptions).mapRequired
    );
  },[bulkImportDrafts,rows,tariffOptions]);
  const pendingClarificationRows=useMemo(()=>rows.filter((row)=>{
    if(row.saved||row.skipped||row.grouping) return false;
    if(!text(row.recipient_name)||!text(row.recipient_phone)||!text(row.delivery_address)) return true;
    return !routeForRow(row,tariffOptions).providerCode;
  }),[rows,tariffOptions]);
  const pendingPhotoWaiverRows=useMemo(()=>rows.filter((row)=>
    !row.saved && !row.grouping &&
    !row.skipped &&
    !row.isAdditionalRegistration &&
    !row.photoUnavailableAcknowledged &&
    !row.photoReviewed &&
    !row.photoTemporaryWaiver && photoRequired
  ),[rows,photoRequired]);
  const [heldReviewNotes,setHeldReviewNotes]=useState<Record<string,string>>({});
  const [heldReviewBusy,setHeldReviewBusy]=useState(false);
  const [heldReviewMessage,setHeldReviewMessage]=useState("");
  const [dailyGridDate,setDailyGridDate]=useState(()=>new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Yangon",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date()));
  const [dailyRegistered,setDailyRegistered]=useState<any[]>([]);
  const [dailyWarehouseHeld,setDailyWarehouseHeld]=useState<any[]>([]);
  const [dailyGridBusy,setDailyGridBusy]=useState(false);
  const [dailyGridError,setDailyGridError]=useState("");
  const dailyGridRevision=useRef(0);
  const refreshDailyGrid=useCallback(async()=>{
    if(!dailyGridDate)return;
    const revision=++dailyGridRevision.current;
    setDailyGridBusy(true);setDailyGridError("");
    setDailyWarehouseHeld([]);
    try{
      const start=new Date(dailyGridDate+"T00:00:00+06:30").toISOString();
      const end=new Date(new Date(start).getTime()+86400000).toISOString();
      const gathered:any[]=[];
      for(let offset=0;offset<10000;offset+=500){
        const result=await (supabase as any).from("be_data_entry_parcel_details")
          .select("pickup_id,parcel_sequence,delivery_way_id,merchant_id,recipient_name,contact_no_1,contact_no_2,township,recipient_address,item_price,delivery_charges,delivery_fee,weight_kg,surcharge,weight_surcharge,cod_amount,saved_at")
          .gte("saved_at",start).lt("saved_at",end).order("saved_at",{ascending:false}).range(offset,offset+499);
        if(result.error)throw result.error;
        const batch=Array.isArray(result.data)?result.data:[];
        gathered.push(...batch);
        if(batch.length<500)break;
      }
      if(revision!==dailyGridRevision.current)return;
      setDailyRegistered(gathered);
      const heldResult=await (supabase as any).rpc("be_data_entry_warehouse_held_grid_v1",{p_day:dailyGridDate});
      if(revision!==dailyGridRevision.current)return;
      if(heldResult.error){
        setDailyGridError("Warehouse-held registrations could not be loaded. Refresh to verify the complete total.");
        return;
      }
      const held=Array.isArray(heldResult.data)?heldResult.data:[];
      setDailyWarehouseHeld(held);
      if(!gathered.length&&!held.length)setDailyGridError("No saved registrations exist for this Myanmar date. Choose the actual registration date to view all merchants.");
    }catch(error:any){
      if(revision===dailyGridRevision.current){
        setDailyGridError(error?.message||"Daily registration records could not be loaded.");
        setDailyRegistered([]);
        setDailyWarehouseHeld([]);
      }
    }finally{if(revision===dailyGridRevision.current)setDailyGridBusy(false);}
  },[dailyGridDate]);
  // The selected pickup can have historical registrations on a different day.
  // Default the global grid to the most recent actual registration day, not the browser clock.
  useEffect(()=>{
    let alive=true;
    (async()=>{
      const result=await (supabase as any).from("be_data_entry_parcel_details")
        .select("saved_at").not("saved_at","is",null).order("saved_at",{ascending:false}).limit(1);
      const latest=result.data?.[0]?.saved_at;
      if(!alive||result.error||!latest)return;
      const localDay=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Yangon",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(latest));
      setDailyGridDate(localDay);
    })();
    return()=>{alive=false;};
  },[]);
  useEffect(()=>{void refreshDailyGrid();},[refreshDailyGrid]);
  // Reviewed stocktake recovery: only the server-approved exact IDs are exposed to Super Admin.
  type ManifestSupplementRow={way_id:string;status:string;reason?:string|null};
  const [supplementRows,setSupplementRows]=useState<ManifestSupplementRow[]|null>(null);
  const [supplementBusy,setSupplementBusy]=useState(false);
  const [supplementMessage,setSupplementMessage]=useState("");
  const loadSupplement=useCallback(async()=>{
    const r=await (supabase as any).rpc("be_exact_manifest_supplement_status_v1");
    if(!r.error&&Array.isArray(r.data?.rows))setSupplementRows(r.data.rows);
    else setSupplementRows(null);
  },[]);
  useEffect(()=>{void loadSupplement();},[loadSupplement]);
  async function runManifestSupplement(dryRun:boolean){
    if(supplementBusy||!supplementRows)return;
    const ids=supplementRows.filter(r=>dryRun?!["REGISTERED_AND_RECEIVED","ALREADY_RECEIVED"].includes(r.status):r.status==="VERIFIED_ROLLBACK").map(r=>r.way_id);
    if(!ids.length)return;
    setSupplementBusy(true);setSupplementMessage("");
    try{
      for(let i=0;i<ids.length;i+=3){
        setSupplementMessage((dryRun?"Validating with rollback: ":"Registering and receiving: ")+Math.min(i+3,ids.length)+"/"+ids.length);
        const r=await (supabase as any).rpc("be_exact_manifest_supplement_register_receive_v1",{p_way_ids:ids.slice(i,i+3),p_dry_run:dryRun});
        if(r.error||!Array.isArray(r.data?.rows))throw r.error||new Error("Recovery response not confirmed.");
        const changed:ManifestSupplementRow[]=r.data.rows;
        setSupplementRows(old=>old?.map(row=>changed.find(c=>c.way_id===row.way_id)||row)||null);
      }
      setSupplementMessage(dryRun?"Rollback validation completed. Only verified rows may be committed.":"Commit attempts completed. Check each result and refresh the grid.");
    }catch(e:any){setSupplementMessage(e?.message||"Recovery stopped; reload status before retry.");}
    finally{await loadSupplement();void refreshDailyGrid();setEvidenceReloadToken(token=>token+1);setSupplementBusy(false);}
  }

  const uniqueDailyHeld=useMemo(()=>{
    const canonicalIds=new Set(dailyRegistered.map(item=>text(item.delivery_way_id)));
    const unique=new Map<string,any>();
    for(const item of dailyWarehouseHeld){
      const id=text(item.delivery_way_id);
      if(id&&!canonicalIds.has(id)&&item.registration_state==="WAREHOUSE_HELD_REGISTERED")unique.set(id,item);
    }
    return [...unique.values()];
  },[dailyRegistered,dailyWarehouseHeld]);
  const registrationGridRows=useMemo(()=>{
    const query=gridSearch.trim().toLowerCase();
    const heldIds=new Set(uniqueDailyHeld.map(item=>text(item.delivery_way_id)));
    const heldSlots=new Set(uniqueDailyHeld.filter(item=>item.pickup_id&&Number(item.parcel_sequence)>0).map(item=>item.pickup_id+":"+item.parcel_sequence));
    const canonicalSlots=new Map<string,string>(dailyRegistered.map(item=>[item.pickup_id+":"+item.parcel_sequence,text(item.delivery_way_id)]));
    const selected=(rowsPickupId===selectedPickupId&&workspaceLoadFailure?.pickupId!==selectedPickupId?rows.map((row,index)=>({row,index})):[])
      .filter(({row})=>!heldIds.has(text(row.delivery_way_id))&&
        (row.saved||row.registrationExists||(!heldSlots.has(row.pickup_id+":"+row.parcel_sequence)&&(!canonicalSlots.has(row.pickup_id+":"+row.parcel_sequence)||canonicalSlots.get(row.pickup_id+":"+row.parcel_sequence)===text(row.delivery_way_id)))));
    const selectedKeys=new Set(selected.map(({row})=>row.pickup_id+":"+row.parcel_sequence));
    const allRegistered=dailyRegistered.filter(item=>!selectedKeys.has(item.pickup_id+":"+item.parcel_sequence)).map(item=>({index:-1,row:{
      pickup_id:item.pickup_id,parcel_sequence:Number(item.parcel_sequence)||0,delivery_way_id:item.delivery_way_id,
      sourceMerchantName:item.merchant_id||((item.delivery_way_id||"").split("-")[1])||"—",recipient_name:item.recipient_name||"",recipient_phone:joinRegistrationPhones(item.contact_no_1,item.contact_no_2),
      township:item.township||"",delivery_address:item.recipient_address||"",item_price:item.item_price??0,
      delivery_charges:item.delivery_charges??item.delivery_fee??0,weight_kg:item.weight_kg??"",
      cbm_surcharge:0,other_surcharge:0,calculation:{weight_surcharge:item.weight_surcharge??item.surcharge??0,cod_amount:item.cod_amount},
      saved:true,skipped:false,amount_entry_type:"ITEM_PRICE_PLUS_DECLARED_DELIVERY"
    } as ParcelRow}));
    const sourceAmount=(value:unknown):number|""=>{
      const raw=text(value).trim().replace(/,/g,"");
      return raw&&/^-?\d+(?:\.\d+)?$/.test(raw)&&Number.isFinite(Number(raw))?Number(raw):"";
    };
    const heldRows=uniqueDailyHeld.map(item=>({index:-1,row:{
      warehouseHeld:true,warehouseHoldReason:text(item.hold_reason),warehouseSourceSerial:Number(item.source_serial)||0,
      warehouseSourceSurcharge:sourceAmount(item.surcharge),
      pickup_id:text(item.pickup_id),parcel_sequence:Number(item.parcel_sequence)||0,delivery_way_id:text(item.delivery_way_id),
      sourceMerchantName:text(item.merchant_id),recipient_name:text(item.recipient_name),recipient_phone:text(item.recipient_phone),
      township:text(item.township),delivery_address:text(item.recipient_address),item_price:sourceAmount(item.item_price),
      delivery_charges:sourceAmount(item.delivery_charges),weight_kg:sourceAmount(item.weight_kg),
      cbm_surcharge:0,other_surcharge:0,calculation:{cod_amount:sourceAmount(item.cod_amount)},
      saved:false,skipped:false,amount_entry_type:"ITEM_PRICE_PLUS_DECLARED_DELIVERY"
    } as ParcelRow}));
    return [...selected,...allRegistered,...heldRows]
      .filter(({row})=>gridFilter==="REGISTERED"?(row.saved||row.warehouseHeld):gridFilter==="PENDING"?(!row.saved&&!row.warehouseHeld):true)
      .filter(({row})=>{
        if(!query) return true;
        return [
          row.delivery_way_id||canonicalWayId(row.pickup_id,row.parcel_sequence),
          row.sourceMerchantName,
          row.pickup_id===selectedPickupId?selectedPickup?.merchant_id:undefined,
          row.pickup_id===selectedPickupId?selectedPickup?.merchant_name:undefined,
          row.recipient_name,
          row.recipient_phone,
          row.township,
          row.delivery_address,
          row.service_provider_code,
          row.warehouseHeld?"registered warehouse held inbound received reconciliation":row.saved?"registered":"pending",
          row.warehouseHoldReason,
        ].some((value)=>text(value).toLowerCase().includes(query));
      })
      .sort((a,b)=>{
        const rank=(row:ParcelRow)=>row.saved?0:row.warehouseHeld?1:2;
        const diff=rank(a.row)-rank(b.row);
        return diff||(a.row.warehouseSourceSerial??a.row.parcel_sequence)-(b.row.warehouseSourceSerial??b.row.parcel_sequence);
      });
  },[rows,rowsPickupId,selectedPickupId,workspaceLoadFailure,dailyRegistered,uniqueDailyHeld,gridSearch,gridFilter,selectedPickup?.merchant_id,selectedPickup?.merchant_name]);
  const canonicalRegisteredCount=new Set(dailyRegistered.map(item=>text(item.delivery_way_id)).filter(Boolean)).size;
  const registeredRowCount=canonicalRegisteredCount+uniqueDailyHeld.length;
  const pickupWorkspaceError=workspaceLoadFailure?.pickupId===selectedPickupId?workspaceLoadFailure.message:"";
  const activeWorkspace=!!selectedPickupId&&rowsPickupId===selectedPickupId&&!pickupWorkspaceError;
  const pickupProgress=pickupWorkspaceSummary(selectedPickup,rows,activeWorkspace&&!loadingRows);
  const pickupProgressLabel=selectedPickup?`${pickupProgress.registered}/${pickupProgress.total}`: "—";
  const pickupProgressStatus=loadingRows?" · Loading":pickupWorkspaceError?" · Retry required":selectedPickup&&!activeWorkspace?" · Awaiting workspace":"";
  function retryPickupWorkspace(){
    if(!selectedPickup||loadingRows||bulkSaving||bulkCalculating||waybillBusy||groupingBusy||gridOpening)return;
    setLoadingRows(true);
    setEvidenceReloadToken(token=>token+1);
  }
  const gridSwitchBusy=gridOpening||loadingRows||bulkSaving||bulkCalculating||waybillBusy||groupingBusy||locationReviewBusy||addingRegistration
    ||rows.some(row=>row.checking||row.calculating||row.photoReviewBusy||row.historyLookupStatus==="CHECKING");

  async function submitHeldSlotReview(row:ParcelRow){
    if(heldReviewBusy||!row.warehouseHeld)return;
    const note=(heldReviewNotes[row.delivery_way_id]||"").trim();
    if(note.length<10||note.length>2000){setHeldReviewMessage("Enter verified supporting evidence (10–2000 characters).");return;}
    setHeldReviewBusy(true);setHeldReviewMessage("");
    try {
      const result=await (supabase as any).rpc("be_data_entry_submit_held_slot_review_v1",{p_pickup_id:row.pickup_id,p_way_id:row.delivery_way_id,p_note:note});
      if(result.error||!result.data?.ok)throw result.error||new Error("Review submission not confirmed.");
      setHeldReviewMessage("Submitted for authorized recovery review. This does not release the Way or change Finance.");
      setHeldReviewNotes(old=>({...old,[row.delivery_way_id]:""}));
      setEvidenceReloadToken(token=>token+1);
    } catch(error:any){setHeldReviewMessage(error?.message||"Unable to submit review.");}
    finally{setHeldReviewBusy(false);}
  }

  async function openRegistrationRow(row:RegistrationGridTarget,index:number){
    if(gridSwitchBusy) return;
    if(index>=0){setPageIndex(index);return;}
    if(!row.pickup_id||row.parcel_sequence<1)return;
    if(row.pickup_id===selectedPickupId){
      const heldIndex=rows.findIndex(r=>r.warehouseHeld&&r.parcel_sequence===row.parcel_sequence&&r.delivery_way_id===row.delivery_way_id);
      if(heldIndex>=0){setPageIndex(heldIndex);return;}
      setMessage("This parcel is missing from the loaded pickup. Refresh its registration before editing.");
      return;
    }
    setGridOpening(true);
    setMessage("");
    try{
      if(!pickups.some(pickup=>pickup.pickup_id===row.pickup_id)){
        const result=await (supabase as any).from("be_portal_pickup_requests")
          .select("pickup_id,merchant_id,merchant_code,merchant_name,pickup_township,pickup_city,expected_parcels,parcel_count,pickup_date,created_at,pickup_status,workflow_stage,payment_method")
          .eq("pickup_id",row.pickup_id).maybeSingle();
        if(result.error)throw result.error;
        const pickup=normalizePickup(result.data&&{...result.data,township:result.data.pickup_township,city:result.data.pickup_city});
        if(!pickup)throw new Error("The pickup is unavailable in your Data Entry scope.");
        setPickups(current=>current.some(item=>item.pickup_id===pickup.pickup_id)?current:[...current,pickup]);
      }
      gridTargetRef.current=row;
      setSelectedPickupId(row.pickup_id);
    }catch(error:any){
      setMessage(error?.message||"Unable to open this registration in the form.");
    }finally{
      setGridOpening(false);
    }
  }

  const updateRow=useCallback((index:number,patch:Partial<ParcelRow>)=>{
    setRows(current=>{
      const row=current[index];
      if(!row || groupingLocked(row)) return current;
      if(patch.recipient_phone!==undefined&&row.historyAutoFilled&&
        primaryRegistrationPhone(patch.recipient_phone)!==primaryRegistrationPhone(row.recipient_phone)){
        const reset:Partial<ParcelRow>={historyAutoFilled:undefined};
        for(const key of ["recipient_name","delivery_address","township","sourceWard","sourcePostalCode"] as const){
          if(row.historyAutoFilled[key]!==undefined&&row[key]===row.historyAutoFilled[key]) reset[key]="";
        }
        if(reset.delivery_address==="") Object.assign(reset,{merchantLabelAddress:"",addressLandmarks:[],addressNeedsReview:false});
        patch={...reset,...patch};
      }
      if(patch.township!==undefined&&patch.township!==row.township&&patch.masterTownshipId===undefined){
        patch={...patch,masterRegionId:null,masterTownshipId:null,sourceWard:patch.sourceWard??"",sourcePostalCode:patch.sourcePostalCode??""};
      }
      if(patch.delivery_address!==undefined&&patch.delivery_address!==row.delivery_address&&patch.sourcePostalCode===undefined){
        const postal=resolvePostalCode(patch.delivery_address,patch.township??row.township);
        if(postal.postalCode||row.masterTownshipId==null) patch={...patch,sourceWard:postal.quarter,sourcePostalCode:postal.postalCode};
      }
      if(row.addressParts&&(row.addressParts.houseNumber||row.addressParts.streetName)&&patch.delivery_address===undefined&&
        (["township","sourceWard","sourcePostalCode","masterRegionId"] as const).some(key=>patch[key]!==undefined&&patch[key]!==row[key])){
        const candidate={...row,...patch};
        const newWard=candidate.sourceWard!==row.sourceWard||candidate.township!==row.township||candidate.masterRegionId!==row.masterRegionId;
        const parts=newWard?{...row.addressParts,streetName:""}:row.addressParts;
        const address=registrationAddress(parts,{
          ward:findLocationChoice(wardsForTownship(candidate.masterTownshipId??undefined),candidate.sourceWard,candidate.sourcePostalCode||undefined)?.myanmar||candidate.sourceWard,
          township:townshipChoices.find(town=>town.id===candidate.masterTownshipId)?.myanmar||candidate.township,
          region:regionChoices[candidate.masterRegionId??-1]?.myanmar,
          postal:candidate.sourcePostalCode,
        });
        const updated={...candidate,delivery_address:address,addressParts:parts};
        patch={...patch,delivery_address:address,addressParts:parts,...routingPatch(routeForRow(updated,tariffOptions),updated)};
      }
      const editableKeys: (keyof ParcelRow)[] = ['sourceMerchantCode','sourceMerchantName','recipient_name','recipient_phone','township','delivery_address','weight_kg','customer_tier','service_type','amount_entry_type','item_price','delivery_charges','merchant_stated_total_amount','cbm_surcharge','collectionPricing','registrationHandoff','other_surcharge','remarks','handoffStationName','handoffStationCode','sourceWard','sourcePostalCode','addressParts','service_provider_code','masterRegionId','masterTownshipId'];
      const entryChanged = editableKeys.some(key => patch[key] !== undefined && patch[key] !== row[key]);
      const destinationChanged=(patch.masterRegionId!==undefined&&patch.masterRegionId!==row.masterRegionId)
        ||(patch.masterTownshipId!==undefined&&patch.masterTownshipId!==row.masterTownshipId)
        ||(patch.township!==undefined&&patch.township!==row.township)
        ||(patch.delivery_address!==undefined&&patch.delivery_address!==row.delivery_address)
        ||(patch.sourceWard!==undefined&&patch.sourceWard!==row.sourceWard)
        ||(patch.sourcePostalCode!==undefined&&patch.sourcePostalCode!==row.sourcePostalCode)
        ||(patch.service_provider_code!==undefined&&patch.service_provider_code!==row.service_provider_code);
      const next={...patch,message:patch.message??"",...(entryChanged?{saved:false,calculation:{},calculationFailed:false,...(row.grouping?{groupingDirty:true}:{})}:{}),...(destinationChanged?{
        saved:false,calculation:{},calculationFailed:false,locationCandidate:null,
        locationStatus:((patch.deliveryMode||row.deliveryMode)==="DOORSTEP_MAP"?"PENDING":"NOT_REQUIRED") as DataEntryLocationResolution
      }:{})};
      if(Object.entries(next).every(([key,value])=>Object.is((row as any)[key],value))) return current;
      const updated=current.slice();
      updated[index]={...row,...next};
      return updated;
    });
  },[tariffOptions]);
  const lookupRecipient=useCallback((phone:string)=>{
    return lookupRegistrationRecipient((name,args)=>(supabase as any).rpc(name,args),phone);
  },[]);
  const phoneLookups=useRef(new Map<string,symbol>());
  const lookupPhoneHistory=useCallback(async(index:number,phoneValue:string)=>{
    const origin=rows[index];
    if(!origin||origin.waybillPublished) return;
    const key=origin.pickup_id+":"+origin.parcel_sequence;
    const revision=Symbol();
    phoneLookups.current.set(key,revision);
    const phone=primaryRegistrationPhone(phoneValue);
    const patch=(resolve:(row:ParcelRow)=>Partial<ParcelRow>)=>setRows(current=>{
      const row=current[index];
      if(!row||row.pickup_id!==origin.pickup_id||row.parcel_sequence!==origin.parcel_sequence||
        row.waybillPublished||primaryRegistrationPhone(row.recipient_phone)!==phone||
        phoneLookups.current.get(key)!==revision) return current;
      const updated=current.slice();
      updated[index]={...row,...resolve(row)};
      return updated;
    });
    if(phone.length<6){
      patch(()=>({historyLookupStatus:"IDLE",historyMatchCount:0,historyMatchWayId:""}));
      return;
    }
    patch(()=>({historyLookupStatus:"CHECKING",historyMatchCount:0,historyMatchWayId:""}));
    try{
      const matches=await lookupRecipient(phone);
      const [match]=matches;
      if(!match){
        patch(()=>({historyLookupStatus:"NO_MATCH",historyMatchCount:0,historyMatchWayId:"",
          message:"No saved customer matches this phone. Enter the recipient details."}));
        return;
      }
      patch(row=>{
        const recipient_name=row.recipient_name||text(match.recipient_name);
        const historyAddress=!row.delivery_address&&!row.merchantLabelAddress?text(match.recipient_address):"";
        const useHistoryTownship=!row.township||(historyAddress&&!row.sourcePostalCode&&row.township===selectedPickup?.township);
        const township=useHistoryTownship?text(match.township)||row.township:row.township;
        const candidate={...row,recipient_name,township,
          ...(historyAddress?addressLabelPatch(historyAddress,{...row,township}):{})};
        const postal=resolvePostalCode(candidate.delivery_address,township);
        const sourceWard=row.sourceWard||postal.quarter;
        const sourcePostalCode=row.sourcePostalCode||postal.postalCode;
        const changed=recipient_name!==row.recipient_name||Boolean(historyAddress)||township!==row.township||
          sourceWard!==row.sourceWard||sourcePostalCode!==row.sourcePostalCode;
        const route=routeForRow(candidate,tariffOptions);
        const historyAutoFilled={
          ...(recipient_name!==row.recipient_name?{recipient_name}:{}),
          ...(historyAddress?{delivery_address:candidate.delivery_address}:{}),
          ...(township!==row.township?{township}:{}),
          ...(sourceWard!==row.sourceWard?{sourceWard}:{}),
          ...(sourcePostalCode!==row.sourcePostalCode?{sourcePostalCode}:{}),
        };
        return {...candidate,sourceWard,sourcePostalCode,historyAutoFilled:{...row.historyAutoFilled,...historyAutoFilled},
          ...(township!==row.township?{masterRegionId:null,masterTownshipId:null}:{}),
          ...(changed?{...routingPatch(route,candidate),saved:false,calculation:{},calculationFailed:false,
            ...(historyAddress||township!==row.township?{locationCandidate:null,locationStatus:route.mapRequired?"PENDING":"NOT_REQUIRED"}:{})}:{}),
          historyLookupStatus:"MATCHED",historyMatchCount:matches.length,historyMatchWayId:text(match.delivery_way_id),
          historyMatchedAt:new Date().toISOString(),
          message:changed?"Customer details filled from the latest matching registration. Confirm the delivery address.":
            "Customer matched. The current recipient and address fields were kept.",
        };
      });
    }catch{
      patch(()=>({historyLookupStatus:"ERROR",historyMatchCount:0,historyMatchWayId:"",
        message:"Customer lookup is temporarily unavailable. Enter the details or retry."}));
    }
  },[lookupRecipient,rows,selectedPickup?.township,tariffOptions]);

  const rowActionsRef=useRef({calculateRow,saveRow,saveAndNextRow,saveDraftRow,validateInputRow,reviewPhoto,togglePhotoWaiver,toggleSkip,deleteRegistration});
  useLayoutEffect(()=>{rowActionsRef.current={calculateRow,saveRow,saveAndNextRow,saveDraftRow,validateInputRow,reviewPhoto,togglePhotoWaiver,toggleSkip,deleteRegistration};});
  const deleteEditorRegistration=useCallback((...args:any[])=>rowActionsRef.current.deleteRegistration(...args),[]);
  const calculateEditorRow=useCallback((...args:any[])=>rowActionsRef.current.calculateRow(...args),[]);
  const skipEditorRow=useCallback((index:number)=>rowActionsRef.current.toggleSkip(index),[]);
  const saveEditorRow=useCallback((...args:any[])=>rowActionsRef.current.saveRow(...args),[]);
  const saveAndNextEditorRow=useCallback((...args:any[])=>rowActionsRef.current.saveAndNextRow(...args),[]);
  const saveDraftEditorRow=useCallback((...args:any[])=>rowActionsRef.current.saveDraftRow(...args),[]);
  const validateEditorRow=useCallback((...args:any[])=>rowActionsRef.current.validateInputRow(...args),[]);
  const reviewEditorPhoto=useCallback((...args:any[])=>rowActionsRef.current.reviewPhoto(...args),[]);
  const toggleEditorPhotoWaiver=useCallback((...args:any[])=>rowActionsRef.current.togglePhotoWaiver(...args),[]);

  async function loadStaffProgress(dateValue:string=progressDate){
    setStaffProgressLoading(true);
    try{
      const response=await (supabase as any).rpc("be_data_entry_staff_progress_v98",{
        p_work_date:dateValue||null,
        p_selected_pickup_id:selectedPickupId||null,
      });
      if(response.error) throw response.error;
      if(response.data?.ok===false) throw new Error(response.data?.error||"Unable to load Data Entry staff progress.");
      setStaffProgress({
        summary:response.data?.summary||{},
        pickups:Array.isArray(response.data?.pickups)?response.data.pickups:[],
        merchants:Array.isArray(response.data?.merchants)?response.data.merchants:[],
        staff:Array.isArray(response.data?.staff)?response.data.staff:[],
      });
      setStaffProgressMessage("");
    }catch(error:any){
      console.error("Data Entry staff progress load failed",error);
      setStaffProgressMessage(error?.message||"Unable to load Data Entry staff progress.");
    }finally{
      setStaffProgressLoading(false);
    }
  }

  const [evidenceReloadToken,setEvidenceReloadToken]=useState(0);
  const workspaceLoadRevision=useRef(0);

  async function loadStartup(){
    const background=rowsPickupId===selectedPickupId && rows.length>0;
    if(!background)setLoading(true); setMessage("");
    try{
      const schemaResponse=await retryDataEntryRead(()=>(supabase as any).rpc("be_data_entry_financial_v2_schema"));
      if(schemaResponse.error) throw schemaResponse.error;
      const s=envelope(schemaResponse.data);
      if(!s.ok) throw new Error(envelopeMessage(s)||"Financial V2 schema unavailable.");
      let resolvedMutationMode=text(s.raw?.mutation_mode||s.data?.mutation_mode);
      const runtimeResponse=await retryDataEntryRead(()=>(supabase as any).rpc("be_data_entry_financial_v2_runtime_state"));
      if(!runtimeResponse.error){
        const runtime=envelope(runtimeResponse.data);
        if(runtime.ok) resolvedMutationMode=text(runtime.raw?.mutation_mode||runtime.data?.mutation_mode)||resolvedMutationMode;
      }else{
        console.warn("Financial V2 runtime state RPC unavailable; using the schema response fallback.",runtimeResponse.error.message);
      }
      setMutationMode(resolvedMutationMode||"MUTATION_SHADOW");
      const tariffResponse=await retryDataEntryRead(()=>(supabase as any).rpc("be_data_entry_tariff_options"));
      if(tariffResponse.error) throw tariffResponse.error;
      setTariffOptions(Array.isArray(tariffResponse.data)?tariffResponse.data:[]);
      const providerResponse=await retryDataEntryRead(()=>(supabase as any).rpc("be_data_entry_service_provider_options_v13"));
      if(providerResponse.error) throw providerResponse.error;
      setProviderOptions(Array.isArray(providerResponse.data)?providerResponse.data:[]);

      let p=await retryDataEntryRead(()=>(supabase as any).rpc("be_data_entry_pickup_list_web_v16",{p_limit:500}));
      if(p.error&&["PGRST202","42883"].includes(p.error.code)) p=await retryDataEntryRead(()=>(supabase as any).rpc("be_data_entry_pickup_list_web_v16"));
      if(p.error) throw p.error;
      const source=Array.isArray(p.data)?p.data:(Array.isArray(p.data?.data)?p.data.data:[]);
      const normalized=source.map(normalizePickup).filter(Boolean) as Pickup[];
      const registeredByPickup=new Map<string,number>();
      // One RLS-preserving aggregate instead of serial paginated detail reads.
      // Older isolated environments retain the existing read-only fallback.
      if(normalized.length){
        const countResponse=await retryDataEntryRead(()=>(supabase as any).rpc("be_data_entry_registered_counts_v1",{
          p_pickup_ids:normalized.map(pickup=>pickup.pickup_id),
        }));
        if(!countResponse.error&&Array.isArray(countResponse.data)){
          for(const registration of countResponse.data){
            const pickupId=text(registration.pickup_id);
            const count=positiveInt(registration.registered_count);
            if(pickupId&&count) registeredByPickup.set(pickupId,count);
          }
        }else if(["PGRST202","42883"].includes(countResponse.error?.code)){
          const fallbackByPickup=new Map<string,Set<number>>();
          for(let offset=0;offset<normalized.length;offset+=50){
            const pickupIds=normalized.slice(offset,offset+50).map((pickup)=>pickup.pickup_id);
            let page=0;
            while(pickupIds.length){
              const registrationResponse=await (supabase as any)
                .from("be_data_entry_parcel_details")
                .select("pickup_id,parcel_sequence")
                .not("saved_at","is",null)
                .in("pickup_id",pickupIds)
                .order("pickup_id",{ascending:true})
                .order("parcel_sequence",{ascending:true})
                .range(page*1000,page*1000+999);
              if(registrationResponse.error){
                console.warn("Registered Data Entry counts could not be refreshed.",registrationResponse.error.message);
                break;
              }
              const registrations=Array.isArray(registrationResponse.data)?registrationResponse.data:[];
              registrations.forEach((registration:any)=>{
                const pickupId=text(registration.pickup_id);
                const sequence=positiveInt(registration.parcel_sequence);
                if(!pickupId||!sequence) return;
                const values=fallbackByPickup.get(pickupId)||new Set<number>();
                values.add(sequence);
                fallbackByPickup.set(pickupId,values);
              });
              if(registrations.length<1000) break;
              page+=1;
            }
          }

          for(const [pickupId,sequences] of fallbackByPickup)registeredByPickup.set(pickupId,sequences.size);
        }else{
          console.warn("Registered Data Entry counts could not be refreshed.",countResponse.error?.message);
          setMessage("Registration totals could not be refreshed. Showing pickup-list totals; refresh to verify.");
        }
      }
      const withRegisteredCounts=normalized.map((pickup)=>({
        ...pickup,
        registered_parcels:registeredByPickup.get(pickup.pickup_id)??pickup.registered_parcels,
      }));
      setPickups(withRegisteredCounts);
      setEvidenceReloadToken(token=>token+1);
      setSelectedPickupId(current=>current===BULK_UPLOAD_PICKUP_ID||withRegisteredCounts.some(x=>x.pickup_id===current)?current:(withRegisteredCounts[0]?.pickup_id||""));
    }catch(error:any){setMessage(error?.message||"Unable to load Financial V2.");}
    finally{if(!background)setLoading(false);}
  }

  async function fetchPickupWorkspace(pickup:Pickup):Promise<{tierAccess:MerchantTierAccess;rows:ParcelRow[];groupingState:GroupingPickupState}>{
    const proofSources = [
      "be_data_entry_parcel_details",
      "be_v_data_entry_parcel_proofs",
      "be_v_data_entry_parcel_rows",
      "be_pickup_parcel_verifications",
    ];
    const [tierResponse,proofResponses,registrationResponse,manifestResponse,groupingState]=await Promise.all([
      retryDataEntryRead(()=>(supabase as any).rpc("be_data_entry_merchant_tier_access_v13",{p_merchant_id:pickup.merchant_id})),
      Promise.all(proofSources.map(async (source)=>({
        source,
        response:await retryDataEntryRead(()=>(supabase as any)
          .from(source)
          .select("*")
          .eq("pickup_id",pickup.pickup_id)
          .order("parcel_sequence",{ascending:true})),
      }))),
      retryDataEntryRead(()=>(supabase as any).rpc("be_data_entry_registration_state_v1",{p_pickup_id:pickup.pickup_id})),
      retryDataEntryRead(()=>supabase.rpc("be_merchant_portal_manifest",{p_pickup_id:pickup.pickup_id})),
      readGroupingPickupState(supabase as any,pickup.pickup_id),
    ]);
    if(registrationResponse.error||registrationResponse.data?.ok===false)throw new Error(registrationResponse.error?.message||registrationResponse.data?.message||"Unable to verify registration publication status. Refresh the pickup.");
    const registrationStates=Array.isArray(registrationResponse.data?.rows)?registrationResponse.data.rows:[];
    const merchantManifest=Array.isArray(manifestResponse.data)?manifestResponse.data:[];
    if(manifestResponse.error&&manifestResponse.error.code!=="PGRST202"){
      console.warn("Merchant shipment details could not be loaded.",manifestResponse.error.message);
    }
    if(tierResponse.error) throw tierResponse.error;
    if(tierResponse.data?.ok===false) throw new Error(tierResponse.data?.message||"Merchant tier access could not be resolved.");
    const nextTierAccess:MerchantTierAccess={
      merchant_id:text(tierResponse.data?.merchant_id||pickup.merchant_id),
      registered:Boolean(tierResponse.data?.registered),
      profile_tier:text(tierResponse.data?.profile_tier).toUpperCase(),
      resolved_customer_tier:text(tierResponse.data?.resolved_customer_tier||"STANDARD").toUpperCase(),
      can_select_tier:Boolean(tierResponse.data?.can_select_tier),
      can_override_profile_tier:Boolean(tierResponse.data?.can_override_profile_tier),
      tier_rules:tierResponse.data?.tier_rules||{},
    };
    // Missing authoritative data must not be treated as an empty or unregistered slot.
    const failedEvidence=proofResponses.find(({source,response})=>
      (source==="be_data_entry_parcel_details"||source==="be_pickup_parcel_verifications")&&response.error);
    if(failedEvidence)throw new Error("Required pickup evidence unavailable ("+failedEvidence.source+"). "+failedEvidence.response.error.message);
    const proofs:any[]=[];
    let lastProofError="";
    for(const {source,response} of proofResponses){
      if(response.error){lastProofError=`${source}: ${response.error.message}`;continue;}
      if(Array.isArray(response.data)&&response.data.length){
        proofs.push(...response.data.map((proof:any)=>({...proof,...(source==="be_data_entry_parcel_details"?{__registrationUpdatedAt:proof.updated_at}:{}),__authoritative:source==="be_pickup_parcel_verifications"})));
        console.info(`Data Entry evidence: ${response.data.length} row(s) loaded from ${source}`);
      }
    }
    if(!proofs.length&&lastProofError) console.warn("No Data Entry proof rows loaded.",lastProofError);
    const resolvedProofs=await Promise.all(proofs.map(async (proof:any)=>({
      ...proof,
      __proof_ref:proofUrl(proof),
      __proof_url:await displayPhotoUrl(proofUrl(proof)),
    })));
    const observedCount=resolvedProofs.reduce((maximum:number,item:any)=>Math.max(maximum,positiveInt(item.parcel_sequence)),0);
    const count = authorizedParcelCount(pickup,observedCount);
    const details=proofResponses.find(result=>result.source==="be_data_entry_parcel_details")?.response.data||[];
    const evidenceBySequence=new Map<number,any>(resolvedProofs.filter(item=>item.__authoritative)
      .map(item=>[positiveInt(item.parcel_sequence),item]));
    const savedBySequence=new Map<number,any>(details.filter((item:any)=>item.saved_at)
      .map((item:any)=>[positiveInt(item.parcel_sequence),item]));
    const nextRows=Array.from({length:count},(_,offset)=>{
      const sequence=offset+1;
      const proof=resolvedProofs
        .filter((item:any)=>positiveInt(item.parcel_sequence)===sequence)
        .reduce((merged:any,item:any)=>{
          for(const [key,value] of Object.entries(item)){
            if(value!==null&&value!==undefined&&value!=="") merged[key]=value;
          }
          if(item.__authoritative){
            merged.__proof_ref=item.__proof_ref;
            merged.__proof_url=item.__proof_url;
            merged.review_status=item.proof_check_status||item.verification_status||"PENDING_REVIEW";
            merged.review_note=item.review_note||"";
            merged.rejection_reason=["REUPLOAD_REQUIRED","PHOTO_REJECTED","REJECTED"].includes(merged.review_status)?text(item.review_note).split(":")[0]:"";
            merged.raw_payload=item.raw_payload||{};
          }
          return merged;
        },{});
      const registration=registrationStates.find((entry:any)=>positiveInt(entry.parcel_sequence)===sequence);
      const saved=savedBySequence.get(sequence);
      const merchantShipment=merchantManifest[offset];
      // Saved registrations and verified rider details take precedence over merchant declarations.
      const useMerchantShipment=merchantShipment&&!registration&&!saved;
      if(saved){
        // Saved registration fields are shared by the daily grid and editor. Proof supplies the photo and review.
        Object.assign(proof,{
          delivery_way_id:saved.delivery_way_id,merchant_id:saved.merchant_id,
          recipient_name:saved.recipient_name,recipient_phone:saved.contact_no_1,contact_no_1:saved.contact_no_1,contact_no_2:saved.contact_no_2,recipient_phone_2:saved.contact_no_2,
          township:saved.township,recipient_address:saved.recipient_address,delivery_address:saved.recipient_address,
          actual_weight_kg:saved.weight_kg,parcel_weight_kg:saved.weight_kg,weight_kg:saved.weight_kg,
          item_price:saved.item_price,delivery_charges:saved.delivery_charges,delivery_fee:saved.delivery_fee,
          customer_tier:saved.customer_tier,service_type:saved.service_type,amount_entry_type:saved.amount_entry_type,
          merchant_stated_total_amount:saved.merchant_stated_total_amount,financial_quote:saved.financial_quote,
          registration_address_parts:saved.registration_address_parts,cbm_surcharge:saved.cbm_surcharge,registration_handoff:saved.registration_handoff,other_surcharge:saved.other_surcharge,remark:saved.remark,remarks:saved.remarks,
          saved_at:saved.saved_at,
        });
      }else if(useMerchantShipment){
        proof.recipient_name ||= merchantShipment.recipient_name;
        proof.recipient_phone ||= merchantShipment.recipient_phone;
        proof.township ||= merchantShipment.township;
        proof.delivery_address ||= proof.recipient_address||merchantShipment.delivery_address;
        if(proof.merchant_stated_total_amount==null&&proof.item_price==null&&proof.delivery_charges==null){
          proof.amount_entry_type="EXACT_COLLECTION_AMOUNT";
          proof.merchant_stated_total_amount=merchantShipment.cod_amount;
        }
      }
      const row=parcelRowFromProof(pickup,nextTierAccess,proof,sequence);
      if(saved){
        const evidence=evidenceBySequence.get(sequence);
        row.evidenceWeightKg=evidence?.actual_weight_kg??evidence?.parcel_weight_kg??evidence?.weight_kg??row.weight_kg;
        row.calculation={...row.calculation,cod_amount:saved.cod_amount??row.calculation?.cod_amount,
          weight_surcharge:saved.weight_surcharge??row.calculation?.weight_surcharge??Math.max(0,num(saved.surcharge)-num(row.cbm_surcharge)-num(row.other_surcharge))};
      }else if(useMerchantShipment){
        if(row.weight_kg==="")row.weight_kg=merchantShipment.weight_kg;
        row.message=[row.message,"Review merchant-submitted shipment details before saving."].filter(Boolean).join(" ");
      }
      row.registrationExists=Boolean(registration||row.registrationExists);
      row.registrationVersion=text(registration?.updated_at||row.registrationVersion);
      row.waybillPublished=Boolean(registration?.published||row.waybillPublished);
      const route=resolveDataEntryServiceProvider(row.township,row.delivery_address,tariffOptions,{fallbackUnknownToRoyal:true,itemPrice:row.item_price,requestedProvider:row.service_provider_code});
      const option=route.option as TariffOption|null;
      if(!route.providerCode) return row;
      return {
        ...row,
        ...routingPatch(route,row),
      };
    });
    let heldQuery=(supabase as any).from("be_data_entry_pending_drafts").select("parcel_sequence,snapshot,skipped").eq("pickup_id",pickup.pickup_id);
    if(groupingState.managed){
      const {data,error}=await supabase.auth.getUser();
      if(error||!data.user)throw new Error("Sign in to restore your own registration drafts.");
      heldQuery=heldQuery.eq("owner_id",data.user.id);
    }
    const held=await heldQuery;
    if(held.error) throw held.error;
    const heldBySequence=new Map<number,any>((held.data||[]).map((d:any)=>[d.parcel_sequence,d]));
    const restoredDraftRows=nextRows.map(row=>{
      const draft=heldBySequence.get(row.parcel_sequence);
      const persisted=(proofResponses.find(r=>r.source==="be_data_entry_parcel_details")?.response.data||[]).some((d:any)=>Number(d.parcel_sequence)===row.parcel_sequence);
      if(!draft || persisted) return row;
      const restored={...mergePickupEvidence(draft.snapshot,row),pickup_id:pickup.pickup_id,parcel_sequence:row.parcel_sequence,
        saved:false,skipped:draft.skipped,checking:false,calculating:false,calculation:{},
        message:draft.skipped?"Pending clarification saved. Resume when details are available.":"Draft restored. Review and save."};
      return {...restored,...routingPatch(routeForRow(restored,tariffOptions),restored)};
    });
    const restoredRows=restoredDraftRows.map(row=>{
      const heldSlot=groupingState.warehouse_held_rows?.find(h=>h.parcel_sequence===row.parcel_sequence);
      if(heldSlot)return {...row,delivery_way_id:heldSlot.way_id,warehouseHeld:true,warehouseHoldReason:heldSlot.hold_reason,warehouseLatestReview:heldSlot.latest_review||"",warehouseReviewSubmittedAt:heldSlot.review_submitted_at||"",warehouseSourceSerial:Number(heldSlot.way_id.split("-").pop()),sourceMerchantName:heldSlot.way_id.split("-")[1],saved:false,registrationExists:false,groupingDirty:false,checking:false,calculating:false,message:"Already received in warehouse. Reviewed exact-ID recovery required."};
      const g=groupingState.rows.find(entry=>entry.parcel_sequence===row.parcel_sequence);
      const path=groupingDisposition(groupingState,row.parcel_sequence);
      if(path==="LEGACY"||path==="PROTECTED")return row;
      if(g?.status==="FINALIZED"){
        // Final ID and Finance are only valid after the actual standard save.
        if(!row.saved||row.delivery_way_id!==g.way_id)throw new Error("Finalized Way ID and financial registration do not match. Refresh the pickup.");
        return {...row,groupingManaged:true,grouping:g,groupingDirty:false};
      }
      const baseline=g?(nextRows.find(candidate=>candidate.parcel_sequence===row.parcel_sequence)||row):row;
      const provisional={...baseline,delivery_way_id:groupingProvisionalReference(row.pickup_id,row.parcel_sequence),saved:false,registrationExists:false,waybillPublished:false,
        groupingManaged:true,grouping:g,groupingDirty:false};
      if(!g)return provisional;
      // Use only the owner's atomic snapshot, not another encoder's pending draft.
      const restored=g.owned&&g.editor_snapshot?mergePickupEvidence(g.editor_snapshot as Partial<ParcelRow>,provisional):provisional;
      return {...restored,groupingManaged:true,grouping:g,groupingDirty:false,saved:false,skipped:false,checking:false,calculating:false,photoReviewBusy:false,
        message:g.owned?(g.status==="RESERVED"?"Reserved ID retained. Correct details if necessary, Save, then Resume reserved Ways.":"Staged for date-wide merchant grouping. Not yet financially registered."):"Staged by another staff member. View only until finalization."};
    });
    // Recover approved adjustments from authoritative parcel records, not older pickup photo evidence.
    const registeredIds=restoredRows.filter(row=>row.saved&&row.delivery_way_id).map(row=>row.delivery_way_id);
    if(registeredIds.length){
      const saved=await (supabase as any).from("parcels")
        .select("way_id,merchant_payable_charges,financial_settled_at").in("way_id",registeredIds);
      if(saved.error)throw new Error("Saved settlement adjustment cannot be verified: "+saved.error.message);
      const byWay=new Map<string,any>((saved.data||[]).map((parcel:any)=>[text(parcel.way_id),parcel]));
      for(const row of restoredRows){
        const parcel=byWay.get(row.delivery_way_id);
        if(!parcel||parcel.financial_settled_at)continue;
        const charge=Number(parcel.merchant_payable_charges||0);
        if(charge>0&&Number(row.merchant_payable_charges||0)!==charge){
          row.merchant_payable_charges=charge;
          row.calculation={};
          row.message="Saved Finance merchant charge loaded; recalculate before settlement.";
        }
      }
    }
    const locations=new Map<string,any>();
    for(let offset=0;offset<restoredRows.length;offset+=100){
      const result=await (supabase as any).rpc("be_delivery_location_batch_v10",{p_delivery_way_ids:restoredRows.slice(offset,offset+100).map(row=>row.delivery_way_id)});
      if(result.error) throw result.error;
      for(const location of result.data||[]) if(location.review_status==="ACCEPTED") locations.set(location.delivery_way_id,location);
    }
    return {tierAccess:nextTierAccess,groupingState,rows:restoredRows.map(row=>{
      const location=locations.get(row.delivery_way_id);
      if(!location || !validMyanmarCoordinate(Number(location.longitude),Number(location.latitude))) return row;
      // Keep parcel text and finance intact; recover the accepted pin only for the same address/township.
      if(location.address_original!==row.delivery_address || location.township!==row.township) return row;
      return {...row,locationStatus:row.deliveryMode==="DOORSTEP_MAP"?"SYNCED" as const:"NOT_REQUIRED" as const,locationCandidate:{deliveryWayId:row.delivery_way_id,label:location.address_original,originalAddress:location.address_original,englishAddress:location.address_english||location.address_original,township:location.township,latitude:Number(location.latitude),longitude:Number(location.longitude),matchLevel:location.match_level,confidence:Number(location.confidence),coordinateSource:location.coordinate_source,reviewStatus:location.review_status}};
    })};
  }

  async function loadPickupRows(pickup:Pickup,background=false,target?:RegistrationGridTarget,retained:ParcelRow[]=[],onLoaded?:()=>void){
    const revision=++workspaceLoadRevision.current;
    if(!background)setLoadingRows(true); setMessage("");
    try{
      const workspace=await fetchPickupWorkspace(pickup);
      if(revision!==workspaceLoadRevision.current) return;
      const index=target?workspace.rows.findIndex(row=>row.parcel_sequence===target.parcel_sequence&&row.delivery_way_id===target.delivery_way_id):-1;
      if(target&&index<0)throw new Error("This parcel is no longer in the loaded pickup. Refresh the Registration Grid and try again.");
      setTierAccess(workspace.tierAccess);
      setGroupingPickupState(workspace.groupingState);
      setRows(current=>{
        const previousBySequence=new Map([...retained,...current.filter(row=>row.pickup_id===pickup.pickup_id)]
          .map(row=>[row.parcel_sequence,row]));
        return workspace.rows.map(fresh=>{
          const previous=previousBySequence.get(fresh.parcel_sequence);
          if(fresh.warehouseHeld||previous?.warehouseHeld)return fresh;
          if(fresh.groupingManaged){
            if(fresh.saved||groupingLocked(fresh)||previous?.grouping?.id!==fresh.grouping?.id||
               previous?.grouping?.revision!==fresh.grouping?.revision||previous?.grouping?.status!==fresh.grouping?.status)return fresh;
          }
          return previous&&!previous.saved&&!fresh.waybillPublished?mergePickupEvidence(previous,fresh):fresh;
        });
      });
      setRowsPickupId(pickup.pickup_id);
      setWorkspaceLoadFailure(null);
      if(index>=0)setPageIndex(index);
      onLoaded?.();
    }catch(error:any){
      if(revision===workspaceLoadRevision.current){
        setWorkspaceLoadFailure({pickupId:pickup.pickup_id,message:error?.message||"Unable to load pickup evidence."});
      }
    }
    finally{if(revision===workspaceLoadRevision.current)setLoadingRows(false);}
  }

  const registrationMutations=useRef(new Set<string>());
  async function deleteRegistration(index:number,reason:string){
    const row=rows[index];const explanation=text(reason).trim();
    if(!row||(row.grouping&&(!row.grouping.owned||row.grouping.status==="FINALIZED"))||!row.registrationExists||row.waybillPublished||row.checking||explanation.length<3)return;
    const key=row.pickup_id+":"+row.parcel_sequence;
    if(registrationMutations.current.has(key))return;
    registrationMutations.current.add(key);updateRow(index,{checking:true,message:""});
    const matches=(candidate:ParcelRow)=>candidate.pickup_id===row.pickup_id&&candidate.parcel_sequence===row.parcel_sequence;
    try{
      const {data,error}=await (supabase as any).rpc("be_data_entry_registration_delete_v1",{p_payload:{pickup_id:row.pickup_id,parcel_sequence:row.parcel_sequence,reason:explanation,expected_updated_at:row.registrationVersion||null}});
      if(error||!data?.ok||data?.deleted!==true)throw error||new Error(data?.message||data?.code||"Deletion was not confirmed. Refresh the registration.");
      workspaceLoadRevision.current++;setLoadingRows(false);
      const clear=(candidate:ParcelRow)=>matches(candidate)?{...candidate,saved:false,registrationExists:false,registrationVersion:"",checking:false,calculation:{},recipient_name:"",recipient_phone:"",delivery_address:"",merchantLabelAddress:undefined,addressLandmarks:undefined,addressNeedsReview:false,item_price:"",delivery_charges:"",merchant_stated_total_amount:"",collectionPricing:undefined,registrationHandoff:undefined,addressParts:undefined,message:"Unpublished registration deleted. Pickup evidence retained. Enter corrected details before saving again."} as ParcelRow:candidate;
      setRows(current=>current.map(clear));
      setBulkImportDrafts(current=>Object.fromEntries(Object.entries(current).map(([id,draft]:[string,any])=>[id,{...draft,rows:draft.rows.map(clear)}])));
      setPickups(current=>current.map(pickup=>pickup.pickup_id===row.pickup_id?{...pickup,registered_parcels:Math.max(0,pickup.registered_parcels-1)}:pickup));
      void refreshDailyGrid();
    }catch(error:any){setRows(current=>current.map(candidate=>matches(candidate)?{...candidate,checking:false,message:error?.message||"Unable to delete registration."}:candidate));}
    finally{registrationMutations.current.delete(key);}
  }

  async function toggleSkip(index:number){
    const row=rows[index];
    if(!row || row.warehouseHeld || row.saved || row.grouping || row.checking || bulkSaving || bulkCalculating || groupingBusy) return;
    const skipped=!row.skipped;
    updateRow(index,{checking:true});
    try{
      const {data,error}=await supabase.auth.getUser();
      if(error || !data.user) throw error||new Error("Sign in to save a pending clarification.");
      const snapshot={...row,skipped,saved:false,checking:false,calculating:false,calculation:{}};
      const result=await (supabase as any).from("be_data_entry_pending_drafts").upsert({
        owner_id:data.user.id,pickup_id:row.pickup_id,parcel_sequence:row.parcel_sequence,
        snapshot,skipped,updated_at:new Date().toISOString()
      },{onConflict:"owner_id,pickup_id,parcel_sequence"});
      if(result.error) throw result.error;
      setRows(current=>current.map(r=>r.pickup_id===row.pickup_id&&r.parcel_sequence===row.parcel_sequence
        ?{...r,skipped,checking:false,message:skipped?"Pending clarification saved. Calculate All and Save All exclude this row. Resume before final waybill generation.":"Resumed. Review the details, calculate and save."}:r));
    }catch(error:any){
      setRows(current=>current.map(r=>r.pickup_id===row.pickup_id&&r.parcel_sequence===row.parcel_sequence
        ?{...r,checking:false,message:error?.message||"Could not save Skip state. This row has not been skipped."}:r));
    }
  }

  async function skipPendingClarificationAll(){
    if(!activeWorkspace||loadingRows||gridOpening||!pendingClarificationRows.length||bulkSaving||bulkCalculating||locationReviewBusy||waybillBusy||groupingBusy) return;
    setBulkSaving(true);
    setBulkMessage("");
    try{
      const {data,error}=await supabase.auth.getUser();
      if(error||!data.user) throw error||new Error("Sign in to preserve pending clarifications.");
      const now=new Date().toISOString();
      const eligibleKeys=new Set(pendingClarificationRows.map((row)=>`${row.pickup_id}:${row.parcel_sequence}`));
      const drafts=pendingClarificationRows.map((row)=>({
        owner_id:data.user!.id,
        pickup_id:row.pickup_id,
        parcel_sequence:row.parcel_sequence,
        skipped:true,
        updated_at:now,
        snapshot:{...row,skipped:true,saved:false,checking:false,calculating:false,calculation:{},message:"Pending clarification saved in bulk. Resume when customer or merchant details are available."},
      }));
      const result=await (supabase as any).from("be_data_entry_pending_drafts").upsert(drafts,{onConflict:"owner_id,pickup_id,parcel_sequence"});
      if(result.error) throw result.error;
      const applySkipped=(row:ParcelRow)=>eligibleKeys.has(`${row.pickup_id}:${row.parcel_sequence}`)
        ?{...row,skipped:true,saved:false,checking:false,calculating:false,calculation:{},message:"Pending clarification saved in bulk. Resume when details are available."}
        :row;
      setRows((current)=>current.map(applySkipped));
      setBulkImportDrafts((current)=>Object.fromEntries(Object.entries(current).map(([pickupId,draft])=>[pickupId,{...draft,rows:draft.rows.map(applySkipped)}])));
      setBulkMessage("Skipped and preserved "+drafts.length+" pending clarification row(s). Calculate All and Save All will continue with the remaining ready parcels.");
    }catch(error:any){
      setBulkMessage(error?.message||"Unable to preserve pending clarification rows.");
    }finally{
      setBulkSaving(false);
    }
  }

  async function skipPhotoReviewAll(){
    if(!activeWorkspace||loadingRows||gridOpening||!pendingPhotoWaiverRows.length||bulkSaving||bulkCalculating||waybillBusy) return;
    const enteredReason=window.prompt(`Reason for skipping photo verification for ${pendingPhotoWaiverRows.length} parcel(s). No photo upload is required later.`);
    if(enteredReason===null) return;
    const reason=enteredReason.trim();
    if(!reason){setBulkMessage("Enter a reason before skipping photo verification.");return;}
    setBulkSaving(true);
    setBulkMessage("");
    try{
      const succeeded=new Set<string>();
      for(const row of pendingPhotoWaiverRows){
        const response=await (supabase as any).rpc("be_data_entry_photo_waiver_v54",{p_payload:{
          action:"WAIVE",
          pickup_id:row.pickup_id,
          parcel_sequence:row.parcel_sequence,
          delivery_way_id:row.delivery_way_id||canonicalWayId(row.pickup_id,row.parcel_sequence),
          reason,
        }});
        if(response.error) throw response.error;
        if(response.data?.ok===false) throw new Error(response.data?.error||response.data?.message||`Photo skip failed for parcel ${row.parcel_sequence}.`);
        succeeded.add(`${row.pickup_id}:${row.parcel_sequence}`);
      }
      const applyWaiver=(row:ParcelRow)=>succeeded.has(`${row.pickup_id}:${row.parcel_sequence}`)
        ?{...row,photoTemporaryWaiver:true,photoTemporaryWaiverReason:reason,photoReviewStatus:"PHOTO_SKIPPED",photoReviewed:true,photoUnavailableAcknowledged:false,message:"Photo skip recorded. Calculate and Save can proceed. No photo upload is required later."}
        :row;
      setRows((current)=>current.map(applyWaiver));
      setBulkImportDrafts((current)=>Object.fromEntries(Object.entries(current).map(([pickupId,draft])=>[pickupId,{...draft,rows:draft.rows.map(applyWaiver)}])));
      setWaybillMessage("");
      setBulkMessage(`Photo skip recorded for ${succeeded.size} parcel(s). Run Calculate All, then Save All, then Generate Completed Waybills.`);
    }catch(error:any){
      setBulkMessage(error?.message||"Unable to record photo skips.");
    }finally{
      setBulkSaving(false);
    }
  }

  async function resolveRegistrationQuote(row:ParcelRow,pickup:Pickup){
    const original=payload(row,pickup);
    const quote=async(input:Record<string,unknown>)=>{
      const response=await calculateWithTimeoutRetry<any>(()=>(supabase as any).rpc("be_data_entry_financial_v2_calculate",{p_payload:input}));
      if(response.error) throw response.error;
      return envelope(response.data);
    };
    const pricing=collectionPricingForMethod(row.amount_entry_type,row.collectionPricing);
    if(isExact(row.amount_entry_type)&&validCollectionAmount(row.merchant_stated_total_amount)===null) throw new Error("Enter the exact amount to collect (whole MMK; use 0 only if nothing is due).");
    if(!pricing||!hasRegistrationCollectionInputs(pricing)){
      const result=await quote(original);
      return {input:original,result,validationRow:row,details:null};
    }
    const inputData=registrationCollectionPricing(pricing);
    const {manual,cbmDelivery,volume}=inputData;
    if(volume!==null&&cbmDelivery===null&&manual===null&&!isExact(row.amount_entry_type)){
      throw new Error("Supply the approved MMK per CBM to compare with the weight tariff, or enter the approved final amount to collect.");
    }
    const compareCbm=cbmDelivery!==null&&!isExact(row.amount_entry_type);
    const weightRow=compareCbm?{...row,cbm_surcharge:0}:row;
    const weightInput=weightRow===row?original:payload(weightRow,pickup);
    const weightQuote=await quote(weightInput);
    const quotedDelivery=weightQuote.data?.effective_declared_delivery_charge??weightQuote.data?.customer_payable_delivery_component;
    const weightDelivery=weightQuote.ok&&!isExact(row.amount_entry_type)&&quotedDelivery!=null&&quotedDelivery!==""
      ?Number(quotedDelivery)
        - Number(weightRow.cbm_surcharge||0)-Number(row.other_surcharge||0)
      :null;
    const details={volume,cbmDelivery,manual,weightDelivery:Number.isFinite(weightDelivery)?weightDelivery:null};
    let validationRow=weightRow;
    let expectedCollection=manual;
    if(manual!==null){
      validationRow={...row,amount_entry_type:"EXACT_COLLECTION_AMOUNT",merchant_stated_total_amount:manual};
    }else if(compareCbm&&weightQuote.ok){
      const delta=additionalCbmCharge(cbmDelivery,weightDelivery??NaN);
      if(delta>0){
        validationRow={...weightRow,cbm_surcharge:delta};
        const baseCollection=weightQuote.data.cod_amount;
        if(baseCollection==null||baseCollection===""||!Number.isSafeInteger(Number(baseCollection))){
          throw new Error("The actual-weight quote is missing a valid receiver total.");
        }
        expectedCollection=Number(baseCollection)+delta;
      }
    }
    const adjusted=validationRow===weightRow?weightInput:payload(validationRow,pickup);
    const result=validationRow===weightRow?weightQuote:await quote(adjusted);
    const returnedCollection=result.data?.cod_amount;
    if(result.ok&&expectedCollection!==null&&(returnedCollection==null||returnedCollection===""||Number(returnedCollection)!==expectedCollection)){
      throw new Error("The backend total differs from the requested collection amount.");
    }
    return {input:adjusted,result,validationRow,details};
  }

  async function registrationSavePayload(row:ParcelRow,pickup:Pickup) {
    const pricingRow=rowWithAutomaticCharge(row,tariffOptions);
    const pricing=collectionPricingForMethod(row.amount_entry_type,row.collectionPricing);
    if(isExact(row.amount_entry_type)) {
      if(validCollectionAmount(row.merchant_stated_total_amount)===null) throw new Error("Enter the exact amount to collect (whole MMK; use 0 only if nothing is due).");
      if(row.calculation?.cod_amount!=null) {
        const mismatch=exactCollectionMismatch(row.amount_entry_type,row.merchant_stated_total_amount,row.calculation.cod_amount);
        if(mismatch) throw new Error(mismatch);
      }
    }
    if(!pricing||!hasRegistrationCollectionInputs(pricing)) return payload(pricingRow,pickup);
    const {input,result,validationRow,details}=await resolveRegistrationQuote(pricingRow,pickup);
    if(!result.ok) throw new Error(envelopeMessage(result)||"The collection calculation failed.");
    const mismatch=receiverQuoteMismatch(validationRow,result.data);
    if(mismatch) throw new Error(mismatch);
    return {...input,remarks:writeRegistrationPricingAudit(row.remarks,{
      inputs:pricing,amountType:row.amount_entry_type,item:row.item_price,delivery:row.delivery_charges,
      exact:row.merchant_stated_total_amount,legacyCbm:row.cbm_surcharge,details,
    })};
  }

  async function requestRegistrationQuote(pricingRow:ParcelRow,pickup:Pickup):Promise<Partial<ParcelRow>>{
    try{
      if(isConsolidatedBulkPickup(pickup)&&!consolidatedMerchantInput(pickup,pricingRow)){
        throw new Error(ORIGINAL_MERCHANT_REQUIRED);
      }
      const {result,validationRow,details}=await resolveRegistrationQuote(pricingRow,pickup);
      const mismatch=result.ok?receiverQuoteMismatch(validationRow,result.data||{}):null;
      const resolution=result.raw?.server_resolution||{};
      const resolvedTier=text(resolution.resolved_customer_tier||result.data?.customer_tier).toUpperCase();
      const resolvedProvider=text(result.data?.service_provider_code||resolution.service_provider_code).toUpperCase();
      const resolvedRegion=text(result.data?.delivery_region||resolution.delivery_region).toUpperCase() as DataEntryRouteRegion;
      const resolvedMode=text(result.data?.delivery_route_mode||resolution.delivery_route_mode).toUpperCase() as DataEntryDeliveryMode;
      return {
        ...(result.ok&&resolvedTier?{customer_tier:resolvedTier}:{}),
        ...(result.ok&&resolvedProvider?{service_provider_code:resolvedProvider}:{}),
        ...(result.ok&&resolvedRegion?{deliveryRegion:resolvedRegion}:{}),
        ...(result.ok&&resolvedMode?{deliveryMode:resolvedMode}:{}),
        calculation:{...result.data,server_resolution:resolution,...(details?{registration_collection:details}:{})},
        calculationFailed:!result.ok||Boolean(mismatch),
        message:mismatch||(result.ok?"Tariff, collection and settlement calculated.":envelopeMessage(result)||"Calculation failed."),
      };
    }catch(error:any){
      return {calculation:{},calculationFailed:true,message:error?.message||"Backend calculation failed."};
    }
  }

  async function calculateRow(index:number):Promise<boolean>{
    if(!selectedPickup) return false;
    const row=rows[index]; if(!row || row.skipped) return false;
    if (isConsolidatedBulkPickup(selectedPickup) && !consolidatedMerchantInput(selectedPickup,row)) {
      updateRow(index,{message:ORIGINAL_MERCHANT_REQUIRED});
      return false;
    }
    const pickup=selectedPickup;
    const pricingRow=rowWithAutomaticCharge(row,tariffOptions);
    const inputs=JSON.stringify(payload(pricingRow,pickup));
    updateRow(index,{calculating:true,calculation:{}});
    const result=await requestRegistrationQuote(pricingRow,pickup);
    setRows(current=>current.map(candidate=>{
      if(candidate.pickup_id!==row.pickup_id||candidate.parcel_sequence!==row.parcel_sequence||candidate.saved) return candidate;
      if(JSON.stringify(payload(rowWithAutomaticCharge(candidate,tariffOptions),pickup))!==inputs) return {...candidate,calculating:false};
      return {...candidate,...result,calculating:false};
    }));
    return !result.calculationFailed;
  }

  async function calculateImportedQuotes(drafts:Record<string,BulkImportDraft>,targets:Pickup[]){
    const jobs=targets.flatMap(pickup=>drafts[pickup.pickup_id].rows.flatMap(row=>{
      const pricing=rowWithAutomaticCharge(row,tariffOptions);
      return row.importedFromOs&&readyForAutomaticQuote(pricing,pickup,tariffOptions)?[{row,pricing,pickup}]:[];
    }));
    for(let start=0;start<jobs.length;start+=3){
      const updates=await Promise.all(jobs.slice(start,start+3).map(async({row,pricing,pickup})=>({
        row,pickup,inputs:JSON.stringify(payload(pricing,pickup)),result:await requestRegistrationQuote(pricing,pickup),
      })));
      const apply=(row:ParcelRow)=>{
        const update=updates.find(entry=>entry.row.pickup_id===row.pickup_id&&entry.row.parcel_sequence===row.parcel_sequence);
        if(!update||row.saved||row.skipped||row.calculating||row.sourceFileName!==update.row.sourceFileName||
          row.sourceRowNumber!==update.row.sourceRowNumber||
          JSON.stringify(payload(rowWithAutomaticCharge(row,tariffOptions),update.pickup))!==update.inputs) return row;
        return {...row,...update.result};
      };
      setRows(current=>current.map(apply));
      setBulkImportDrafts(current=>Object.fromEntries(Object.entries(current).map(([id,draft])=>[id,{...draft,rows:draft.rows.map(apply)}])));
    }
  }

  async function togglePhotoWaiver(index:number, enabled:boolean){
    const row=rows[index]; if(!row||groupingLocked(row)||groupingBusy) return;
    const reason=String(row.photoTemporaryWaiverReason||"").trim();
    if(enabled && !reason){
      updateRow(index,{message:"Enter a reason before skipping photo verification."});
      return;
    }
    updateRow(index,{photoReviewBusy:true,message:""});
    try{
      const response=await (supabase as any).rpc("be_data_entry_photo_waiver_v54",{p_payload:{
        action:enabled?"WAIVE":"CLEAR",
        pickup_id:row.pickup_id,
        parcel_sequence:row.parcel_sequence,
        delivery_way_id:row.delivery_way_id||canonicalWayId(row.pickup_id,row.parcel_sequence),
        reason:enabled?reason:null,
      }});
      if(response.error) throw response.error;
      if(response.data?.ok===false) throw new Error(response.data?.error||response.data?.message||"Photo skip failed.");
      updateRow(index,{
        photoReviewBusy:false,
        photoTemporaryWaiver:enabled,
        photoTemporaryWaiverReason:enabled?reason:"",
        photoReviewStatus:enabled?"PHOTO_SKIPPED":"PENDING_REVIEW",
        photoReviewed:enabled,
        photoUnavailableAcknowledged:false,
        message:enabled
          ?"Photo skip recorded. Save can proceed. No photo upload is required later."
          :"Photo skip removed by the operator. Normal photo approval is required before Save."
      });
    }catch(error:any){
      updateRow(index,{photoReviewBusy:false,message:error?.message||"Photo skip failed."});
    }
  }

  async function reviewPhoto(index:number, action:"APPROVE"|"REJECT"){
    const row=rows[index]; if(!row||groupingLocked(row)||groupingBusy) return;
    if(action==="REJECT" && !row.photoRejectionReason){
      updateRow(index,{message:"Select a rejection reason first."}); return;
    }
    updateRow(index,{photoReviewBusy:true,message:""});
    try{
      const {data:userData}=await supabase.auth.getUser();
      const response=await (supabase as any).rpc("be_review_parcel_photo",{p_payload:{
        action,
        pickup_id:row.pickup_id,
        parcel_sequence:row.parcel_sequence,
        rejection_reason:action==="REJECT"?row.photoRejectionReason:null,
        rejection_note:action==="REJECT"?(row.photoRejectionNote||null):null,
        reviewed_by:userData?.user?.id||null,
        reviewed_by_email:userData?.user?.email||null
      }});
      if(response.error) throw response.error;
      if(response.data?.ok===false) throw new Error(response.data?.error||"Photo review failed.");
      const status=text(response.data?.review_status||(action==="APPROVE"?"APPROVED":"REUPLOAD_REQUIRED")).toUpperCase();
      updateRow(index,{
        photoReviewBusy:false,
        photoReviewStatus:status,
        photoReviewed:status==="APPROVED",
        photoUnavailableAcknowledged:false,
        photoTemporaryWaiver:false,
        message:status==="APPROVED"
          ?"Photo approved. Validate Save is now available."
          :"Rejected. Re-upload request sent to the assigned rider."
      });
    }catch(error:any){
      updateRow(index,{photoReviewBusy:false,message:error?.message||"Photo review failed."});
    }
  }

  function validateInputRow(index:number){
    const row=rows[index];
    if(!row) return;
    const obstacle=rowSaveObstacle(row);
    updateRow(index,{
      message:obstacle
        ? "Input check: "+obstacle+". Correct this item before final save."
        : "Input check passed. Required recipient, route, photo and location information is ready."
    });
  }

  async function saveDraftRow(index:number){
    const row=rows[index];
    if(!row || row.warehouseHeld || row.saved || row.grouping || row.checking || groupingBusy) return false;
    updateRow(index,{checking:true,message:"Saving draft…"});
    try{
      const {data,error}=await supabase.auth.getUser();
      if(error||!data.user) throw error||new Error("Sign in to save a draft.");
      const snapshot={...row,saved:false,checking:false,calculating:false};
      const result=await (supabase as any).from("be_data_entry_pending_drafts").upsert({
        owner_id:data.user.id,
        pickup_id:row.pickup_id,
        parcel_sequence:row.parcel_sequence,
        snapshot,
        skipped:Boolean(row.skipped),
        updated_at:new Date().toISOString(),
      },{onConflict:"owner_id,pickup_id,parcel_sequence"});
      if(result.error) throw result.error;
      updateRow(index,{checking:false,message:"Draft saved. You can leave this parcel and continue later without losing the current entry."});
      void loadStaffProgress(progressDate);
      return true;
    }catch(error:any){
      updateRow(index,{checking:false,message:error?.message||"Draft save failed."});
      return false;
    }
  }

  async function saveRow(index:number):Promise<boolean>{
    if(groupingBusy||bulkSaving||waybillBusy||!activeWorkspace)return false;
    const prior = rows[index];
    if(prior&&groupingLocked(prior))return false;
    const quoteError = prior && !prior.calculation?.registration_collection && Object.keys(prior.calculation || {}).length
      ? receiverQuoteMismatch(rowWithAutomaticCharge(prior,tariffOptions), prior.calculation)
      : null;
    if (quoteError) {
      updateRow(index,{calculation:{},calculationFailed:true,message:quoteError});
      return false;
    }

    if(!selectedPickup) return false;
    const row=rows[index]; if(!row || row.skipped || row.checking || row.pickup_id!==selectedPickup.pickup_id) return false;
    const phone=parseRegistrationPhones(row.recipient_phone);
    if(phone.error||!phone.numbers.length){
      updateRow(index,{message:phone.error||"Receiver phone needs clarification."});
      return false;
    }
    if (isConsolidatedBulkPickup(selectedPickup) && !consolidatedMerchantInput(selectedPickup,row)) {
      updateRow(index,{message:ORIGINAL_MERCHANT_REQUIRED});
      return false;
    }
    if (!row.delivery_address.trim()) {
      updateRow(index,{message:"Enter the final recipient address before saving."});
      return false;
    }

    if (!row.isAdditionalRegistration && !row.photoUnavailableAcknowledged && !row.photoTemporaryWaiver && !row.proof_ref) {
      updateRow(index,{message:"No stored parcel photo exists. Enter a reason and select Skip Photo, or upload a photo before saving."});
      return false;
    }
    if (photoRequired && !row.isAdditionalRegistration && !row.photoUnavailableAcknowledged && !row.photoTemporaryWaiver && !row.photoReviewed) {
      updateRow(index, {
        message:
          "Approve the parcel photo or record a reason to skip it before Save.",
      });
      return false;
    }
    if(row.photoTemporaryWaiver && !row.photoTemporaryWaiverReason.trim()){
      updateRow(index,{message:"A reason is required for the photo skip."});
      return false;
    }
    if(row.photoUnavailableAcknowledged && (!row.importedFromOs || !row.sourceFileName || row.photoBypassReason.trim().length<10)){
      updateRow(index,{message:"OS softcopy photo bypass requires an imported source file and a clear reason of at least 10 characters."});
      return false;
    }
    const route=routeForRow(row,tariffOptions);
    if(!route.providerCode){
      updateRow(index,{message:"Enter a recognized township before saving so the delivery route can be assigned."});
      return false;
    }
    if(!handoffStationReady(row,route)){
      updateRow(index,{message:"Choose the physical highway bus station before saving this no-item-price outside-core parcel."});
      return false;
    }
    updateRow(index,{checking:true,message:""});
    try{
      const savePayload=await registrationSavePayload(row,selectedPickup);
      const groupingState=await readGroupingPickupState(supabase as any,row.pickup_id);
      const path=groupingDisposition(groupingState,row.parcel_sequence);
      const finalPayload={...savePayload,request_id:requestId("FINANCIAL_V2_SAVE"),dry_run:false,source_file_name:row.sourceFileName||"PORTAL_FINANCIAL_V2_LIVE",reason:row.photoUnavailableAcknowledged?row.photoBypassReason:row.isAdditionalRegistration?"AUTHORIZED_MERCHANT_ADDITION_SAVE":"PORTAL_FINANCIAL_V2_SAVE",destination:selectedPickup.city||null};
      if(path==="STAGE"){
        await stageNewGroupingRow(row,groupingState,finalPayload);
        return true;
      }
      if(groupingState.warehouse_held_rows?.some(h=>h.parcel_sequence===row.parcel_sequence))throw new Error("Warehouse-held Way: refresh the pickup and select the exact ID to submit supporting evidence for review.");
      if(path!=="LEGACY"&&!(path==="PROTECTED"&&row.registrationExists))throw new Error("This Way has an existing ID or is managed by another staff member. Refresh; do not create a replacement.");
      const r=await (supabase as any).rpc("be_data_entry_financial_v2_save",{p_payload:finalPayload});
      if(r.error) throw r.error;
      const e=envelope(r.data);
      if(!e.ok || r.data?.persisted===false) throw new Error(envelopeMessage(e)||"Live save was not confirmed.");
      updateRow(index,{
        checking:false,
        saved:true,registrationExists:true,registrationVersion:text(r.data?.registration_updated_at||row.registrationVersion),
        delivery_way_id:text(r.data?.canonical_way_id||e.data?.canonical_way_id||row.delivery_way_id||`${selectedPickup.pickup_id}-${String(row.parcel_sequence).padStart(3,"0")}`),
        calculation:{...row.calculation,...e.data},
        message:"Saved successfully with backend calculation and audit lineage."
      });
      setPickups((current)=>current.map((pickup)=>pickup.pickup_id===row.pickup_id?{...pickup,registered_parcels:Math.max(pickup.registered_parcels,row.parcel_sequence)}:pickup));
      void refreshDailyGrid();
      return true;
    }catch(error:any){
      updateRow(index,{checking:false,message:error?.message||"Save failed."});
      return false;
    }
  }

  async function saveAndNextRow(index:number){
    const saved=await saveRow(index);
    if(!saved) return false;
    const nextIndex=Math.min(index+1,Math.max(0,rows.length-1));
    setPageIndex(nextIndex);
    if(nextIndex===index&&!rows[index]?.groupingManaged) updateRow(index,{message:"Saved successfully. This is the last parcel in the current pickup."});
    return true;
  }

  async function calculateAll(){
    if(!activeWorkspace||loadingRows||gridOpening||groupingBusy)return;
    if(!rows.length || bulkCalculating) return;
    setBulkCalculating(true);
    setBulkMessage("");
    try{
      let calculated=0;
      let completed=0;
      let cursor=0;
      const total=rows.length;
      const sourceRows=rows.map(row=>{
        const autoDelivery=automaticDeliveryCharge(row,tariffOptions);
        return autoDelivery==null?row:{...row,delivery_charges:autoDelivery};
      });
      const sourcePickup=selectedPickup!;
      const sourcePayloads=sourceRows.map(row=>JSON.stringify(payload(row,sourcePickup)));
      const failures:string[]=[];
      const results=new Map<number,{ok:boolean;patch:Partial<ParcelRow>}>();
      const worker=async()=>{
        while(cursor<total){
          const index=cursor++;
          const row=sourceRows[index];
          if(row.skipped||row.warehouseHeld) continue;
          const patch=await requestRegistrationQuote(row,sourcePickup);
          const ok=!patch.calculationFailed;
          results.set(index,{ok,patch:{...patch,calculating:false}});
          if(ok) calculated+=1;
          else failures.push(`Parcel ${row.parcel_sequence}: ${patch.message||"Backend calculation failed."}`);
          completed+=1;
          if(completed===total||completed%2===0) setBulkMessage(`Calculating parcels: ${completed}/${total} completed · ${calculated} successful.`);
        }
      };
      await Promise.all(Array.from({length:Math.min(2,total)},()=>worker()));
      setRows(current=>current.map((row,index)=>{
        const result=results.get(index);
        if(!result || row.skipped) return row;
        if(row.pickup_id!==sourceRows[index]?.pickup_id || row.parcel_sequence!==sourceRows[index]?.parcel_sequence) return row;
        if(JSON.stringify(payload(rowWithAutomaticCharge(row,tariffOptions),sourcePickup))!==sourcePayloads[index]) return {...row,calculating:false,calculationFailed:true,calculation:{},message:"This parcel was edited during bulk calculation. Calculate it again to use the updated values."};
        return {...row,...result.patch};
      }));
      setBulkMessage(`Attempted ${completed} row(s): ${calculated} successful; ${failures.length} failed; ${sourceRows.filter(r=>r.skipped).length} skipped pending clarification. ${failures.slice(0,8).join(" | ")}${failures.length>8?" · Additional errors are shown on their parcel rows.":""}`);
    }finally{
      setBulkCalculating(false);
    }
  }

  function rowSaveObstacle(row:ParcelRow):string {
    if(row.warehouseHeld)return "Warehouse-held: reviewed exact-ID recovery required";
    if(row.skipped) return "Pending clarification";
    if(selectedPickup && isConsolidatedBulkPickup(selectedPickup) && !consolidatedMerchantInput(selectedPickup,row)) return ORIGINAL_MERCHANT_REQUIRED;
    if(!text(row.recipient_name)) return "Recipient name needs clarification";
    const phone=parseRegistrationPhones(row.recipient_phone);
    if(phone.error||!phone.numbers.length) return phone.error||"Recipient phone needs clarification";
    if(!text(row.delivery_address)) return "Delivery address needs clarification";
    if(row.calculationFailed || row.calculation?.validation_status==="ERROR") return row.message||"Financial calculation needs correction. Recalculate this parcel.";
    if(isExact(row.amount_entry_type)) {
      if(validCollectionAmount(row.merchant_stated_total_amount)===null) return "Enter a valid exact collection amount (whole MMK).";
      if(row.calculation?.cod_amount!=null) {
        const mismatch=exactCollectionMismatch(row.amount_entry_type,row.merchant_stated_total_amount,row.calculation.cod_amount);
        if(mismatch) return mismatch;
      }
    }
    if(photoRequired&&!row.isAdditionalRegistration&&!row.photoReviewed&&!row.photoUnavailableAcknowledged&&!row.photoTemporaryWaiver) return "Photo approval required";
    if(row.photoTemporaryWaiver&&!row.photoTemporaryWaiverReason.trim()) return "Photo skip reason is required";
    if(row.photoUnavailableAcknowledged&&(!row.importedFromOs||!row.sourceFileName||row.photoBypassReason.trim().length<10)) return "OS evidence source or reason is incomplete";
    const route=routeForRow(row,tariffOptions);
    if(!route.providerCode) return "Destination needs clarification";
    if(!handoffStationReady(row,route)) return "Highway terminal name and charge required";
    return "";
  }

  function downloadUnresolvedRows(){
    const unresolved=rows.filter(row=>!row.saved&&Boolean(rowSaveObstacle(row)));
    const content={pickup_id:selectedPickupId,exported_at:new Date().toISOString(),rows:unresolved.map(row=>({
      parcel_sequence:row.parcel_sequence,delivery_way_id:row.delivery_way_id,
      source_file:row.sourceFileName,source_row:row.sourceRowNumber,
      merchant:row.sourceMerchantName,township:row.township,provider:row.service_provider_code,
      customer_tier:row.customer_tier,recipient_name:row.recipient_name,recipient_phone:row.recipient_phone,
      address:row.delivery_address,item_price:row.item_price,delivery_charges:row.delivery_charges,
      amount_entry_type:row.amount_entry_type,exact_collection:row.merchant_stated_total_amount,
      highway_station:row.handoffStationName,location_status:row.locationStatus,
      skipped:Boolean(row.skipped),error:row.message||rowSaveObstacle(row)
    }))};
    const url=URL.createObjectURL(new Blob([JSON.stringify(content,null,2)],{type:"application/json"}));
    const link=document.createElement("a");link.href=url;link.download="Britium_Unresolved_Rows_"+selectedPickupId+".json";
    document.body.appendChild(link);link.click();link.remove();window.setTimeout(()=>URL.revokeObjectURL(url),1000);
  }

  async function preserveBlockedDrafts(blocked:ParcelRow[]){
    if(!blocked.length) return;
    const {data,error}=await supabase.auth.getUser();
    if(error||!data.user) throw error||new Error("Sign in to preserve pending parcels.");
    for(let offset=0;offset<blocked.length;offset+=SAFE_TRANSACTION_ROWS){
      const group=blocked.slice(offset,offset+SAFE_TRANSACTION_ROWS);
      const result=await (supabase as any).from("be_data_entry_pending_drafts").upsert(group.map(row=>({
        owner_id:data.user!.id,pickup_id:row.pickup_id,parcel_sequence:row.parcel_sequence,
        skipped:Boolean(row.skipped),updated_at:new Date().toISOString(),
        snapshot:{...row,skipped:Boolean(row.skipped),saved:false,checking:false,calculating:false,calculation:{},message:rowSaveObstacle(row)}
      })),{onConflict:"owner_id,pickup_id,parcel_sequence"});
      if(result.error) throw new Error("Pending parcels could not be preserved: "+result.error.message);
      const keys=new Set(group.map(row=>row.pickup_id+":"+row.parcel_sequence));
      setRows(current=>current.map(row=>keys.has(row.pickup_id+":"+row.parcel_sequence)?{...row,message:"Pending draft saved: "+rowSaveObstacle(row)+". Correct the issue and retry Calculate All / Save All."}:row));
    }
  }

  async function stageNewGroupingRow(row:ParcelRow,state:GroupingPickupState,savePayload:Record<string,unknown>){
    if(row.pickup_id!==state.pickup_id)throw new Error("Pickup changed; refresh before staging.");
    const staged=await stageGroupingEditor(supabase as any,state,row.parcel_sequence,row.grouping,savePayload,{
      ...row,checking:false,calculating:false,photoReviewBusy:false,groupingDirty:false,
    });
    const patch:Partial<ParcelRow>={
      groupingManaged:true,grouping:staged,groupingDirty:false,saved:false,registrationExists:false,checking:false,
      delivery_way_id:groupingProvisionalReference(row.pickup_id,row.parcel_sequence),
      message:staged.status==="RESERVED"?"Correction saved. Reserved Way ID retained; select Resume reserved Ways.":"Staged successfully. Finalize Way IDs before warehouse receiving or waybill generation.",
    };
    setRows(current=>current.map(candidate=>candidate.pickup_id===row.pickup_id&&candidate.parcel_sequence===row.parcel_sequence?{...candidate,...patch}:candidate));
    setBulkImportDrafts(current=>{
      const draft=current[row.pickup_id];
      return draft?{...current,[row.pickup_id]:{...draft,saved:false,rows:draft.rows.map(candidate=>candidate.parcel_sequence===row.parcel_sequence?{...candidate,...patch}:candidate)}}:current;
    });
  }

  async function persistAllRows(reason:string,sourceRows:ParcelRow[]=rows){
    if(!selectedPickup||!sourceRows.length) throw new Error("Select a pickup first.");
    if(sourceRows.some(row=>row.checking||row.pickup_id!==selectedPickup.pickup_id)) throw new Error("Wait for the current save or Skip action to finish.");
    const state=await readGroupingPickupState(supabase as any,selectedPickup.pickup_id);
    const heldSequences=new Set((state.warehouse_held_rows||[]).map(h=>h.parcel_sequence));
    const warehouseHeldCount=sourceRows.filter(row=>heldSequences.has(row.parcel_sequence)).length;
    sourceRows=sourceRows.filter(row=>!heldSequences.has(row.parcel_sequence));
    if(warehouseHeldCount&&!sourceRows.length)throw new Error("All selected slots are already warehouse-held. Select an exact Way ID and submit supporting evidence for review instead of re-registering.");
    if(state.managed){
      if(sourceRows.some(row=>row.groupingDirty&&groupingDisposition(state,row.parcel_sequence)!=="STAGE"))
        throw new Error("A staged correction changed in another session. Refresh before proceeding.");
      const candidates=sourceRows.filter(row=>!row.saved&&groupingDisposition(state,row.parcel_sequence)==="STAGE");
      const blocked=candidates.filter(row=>!row.skipped&&Boolean(rowSaveObstacle(row)));
      if(blocked.some(row=>row.grouping&&row.groupingDirty))throw new Error("Correct and save all amended staged registrations before finalization.");
      await preserveBlockedDrafts(blocked.filter(row=>!row.grouping));
      const eligible=candidates.filter(row=>!row.skipped&&!rowSaveObstacle(row)&&(!row.grouping||row.groupingDirty));
      let stagedCount=0;
      for(const row of eligible){
        const savePayload=await registrationSavePayload(row,selectedPickup);
        await stageNewGroupingRow(row,state,{...savePayload,destination:selectedPickup.city||null,
          source_file_name:row.sourceFileName||"PORTAL_FINANCIAL_V2_LIVE",
          reason:row.photoUnavailableAcknowledged?row.photoBypassReason:row.isAdditionalRegistration?"AUTHORIZED_MERCHANT_ADDITION_SAVE":reason,dry_run:false});
        stagedCount++;
        setBulkMessage(`Staging ${stagedCount}/${eligible.length} registrations. No financial rows have been created yet.`);
      }
      return {ok:true,persisted:true,saved_count:0,staged_count:stagedCount,groupingManaged:true,rows:[],batch_count:0,held_count:warehouseHeldCount+blocked.length+candidates.filter(row=>row.skipped).length};
    }
    const blocked=sourceRows.filter(row=>!row.saved&&!row.skipped&&Boolean(rowSaveObstacle(row)));
    await preserveBlockedDrafts(blocked);
    const heldCount=warehouseHeldCount+sourceRows.filter(row=>row.skipped).length+blocked.length;
    const pendingRows=sourceRows.filter((row)=>!row.saved&&!rowSaveObstacle(row));
    if(!pendingRows.length) return {ok:true,persisted:true,saved_count:0,staged_count:0,groupingManaged:false,rows:[],batch_count:0,held_count:heldCount};
    const batches=consecutivePendingBatches(pendingRows,Math.min(5,SAFE_TRANSACTION_ROWS));
    let batchCount=batches.length;
    let savedCount=0;
    const allSavedResults:any[]=[];
    for(let batchIndex=0;batchIndex<batches.length;batchIndex++){
      const batchRows=batches[batchIndex];
      const batchNumber=batchIndex+1;
      setBulkMessage(`Saving batch ${batchNumber}/${batchCount}: ${savedCount}/${pendingRows.length} row(s) committed.`);
      const response=await (supabase as any).rpc("be_data_entry_financial_v2_save_batch_v22",{p_payload:{
        request_id:requestId(`FINANCIAL_V2_SAVE_ALL_BATCH_${batchNumber}`),
        pickup_id:selectedPickup.pickup_id,
        reason:`${reason} · consecutive batch ${batchNumber}/${batchCount}`,
        rows:await Promise.all(batchRows.map(async row=>({
          ...await registrationSavePayload(row,selectedPickup),
          destination:selectedPickup.city||null,
        }))),
      }});
      // A PostgreSQL statement cancellation rolls back this transaction. Split only
      // this confirmed database timeout; never replay an uncertain network result.
      if((response.error?.code==="57014"||/canceling statement due to statement timeout/i.test(response.error?.message||""))&&batchRows.length>1){
        const middle=Math.ceil(batchRows.length/2);
        batches.splice(batchIndex,1,batchRows.slice(0,middle),batchRows.slice(middle));
        batchCount=batches.length;
        batchIndex-=1;
        setBulkMessage(`Database canceled a slow batch; retrying it as smaller transactions. ${savedCount} row(s) remain committed.`);
        continue;
      }
      if(response.error) throw new Error(`Batch ${batchNumber}/${batchCount} failed after ${savedCount} row(s) were committed: ${response.error.message}. Retry Save All to continue with unsaved rows only.`);
      const result=response.data||{};
      if(!result.ok || result.persisted===false){
        const e=envelope(result);
        throw new Error(`Batch ${batchNumber}/${batchCount} failed after ${savedCount} row(s) were committed: ${envelopeMessage(e)||result?.errors?.[0]?.message||"save was not confirmed"}. Retry Save All to continue with unsaved rows only.`);
      }
      const savedResults=Array.isArray(result.rows)?result.rows:[];
      const savedBySequence=new Map(savedResults.map((item:any,index:number)=>[batchRows[index]?.parcel_sequence,item]));
      const savedSequences=new Set(batchRows.map((row)=>row.parcel_sequence));
      savedCount+=batchRows.length;
      allSavedResults.push(...savedResults);
      setRows((current)=>current.map((row)=>{
        if(row.pickup_id!==selectedPickup.pickup_id || !savedSequences.has(row.parcel_sequence)) return row;
        const savedResult=savedBySequence.get(row.parcel_sequence) as any;
        return {
          ...row,
          saved:true,registrationExists:true,registrationVersion:text(savedResult?.registration_updated_at||row.registrationVersion),
          delivery_way_id:text(savedResult?.canonical_way_id||row.delivery_way_id||`${row.pickup_id}-${String(row.parcel_sequence).padStart(3,"0")}`),
          calculation:{...row.calculation,...(savedResult?.data||{})},
          message:`Saved in consecutive batch ${batchNumber}/${batchCount}.`,
        };
      }));
      setBulkImportDrafts((current)=>{
        const draft=current[selectedPickup.pickup_id];
        if(!draft) return current;
        return {...current,[selectedPickup.pickup_id]:{
          ...draft,
          rows:draft.rows.map((row)=>savedSequences.has(row.parcel_sequence)?{...row,saved:true,registrationExists:true,registrationVersion:text((savedBySequence.get(row.parcel_sequence) as any)?.registration_updated_at||row.registrationVersion),message:`Saved in consecutive batch ${batchNumber}/${batchCount}.`}:row),
        }};
      });
    }
    const newlySaved=new Set(pendingRows.map(row=>row.parcel_sequence));
    const savedVisibleCount=sourceRows.filter(row=>row.saved||newlySaved.has(row.parcel_sequence)).length;
    setPickups((current)=>current.map((pickup)=>pickup.pickup_id===selectedPickup.pickup_id?{...pickup,registered_parcels:Math.max(pickup.registered_parcels,savedVisibleCount)}:pickup));
    return {ok:true,persisted:true,saved_count:savedCount,staged_count:0,groupingManaged:false,rows:allSavedResults,batch_count:batchCount,held_count:heldCount};
  }

  async function saveAll(){
    if(!activeWorkspace||loadingRows||gridOpening||bulkSaving||groupingBusy||waybillBusy)return;
    setMessage("");
    setBulkSaving(true);
    setBulkMessage("");
    try{
      const result=await persistAllRows("PORTAL_FINANCIAL_V2_SAVE_ALL");
      if(selectedPickup){
        setBulkImportDrafts((current)=>{
          const draft=current[selectedPickup.pickup_id];
          return draft?{...current,[selectedPickup.pickup_id]:{...draft,saved:!result.groupingManaged&&result.held_count===0}}:current;
        });
      }
      setBulkMessage(result.groupingManaged
        ? `Staged ${result.staged_count} ready row(s); ${result.held_count} pending clarification. Use Review and finalize before warehouse receiving or Generate Waybills. Staging is not financial registration.`
        : result.saved_count
        ? `Saved ${Number(result.saved_count)} row(s) in ${Number(result.batch_count)} consecutive audited batch(es). ${result.held_count} preserved pending clarification. Use Resume on those parcels when ready.`
        : `No additional ready rows to save. ${result.held_count} pending draft(s) remain; use Resume to resolve them.`
      );
    }catch(error:any){
      setBulkMessage(error?.message||"Save All failed. Successfully committed batches remain saved; retry to continue with unsaved rows only.");
    }finally{
      setBulkSaving(false);
      void refreshDailyGrid();
    }
  }

  async function authorizeImportedRows(pickup:Pickup,count:number,fileName:string,observedCount=0):Promise<number>{
    let remaining=count;
    let authorized=authorizedParcelCount(pickup,observedCount);
    while(remaining>0){
      const chunk=Math.min(50,remaining);
      const response=await (supabase as any).rpc("be_data_entry_financial_v2_add_registrations",{p_payload:{
        request_id:requestId("DATA_ENTRY_OS_IMPORT_ADD_REGISTRATIONS"),
        pickup_id:pickup.pickup_id,
        count:chunk,
        reason:`OS softcopy ${fileName}: merchant supplied ${count} additional item(s) beyond the authorized pickup quantity.`,
      }});
      if(response.error) throw response.error;
      const result=response.data||{};
      if(!result.ok||result.persisted===false) throw new Error(result?.errors?.[0]?.message||"OS import could not authorize its additional registration rows.");
      authorized=positiveInt(result.authorized_parcels)||authorized+chunk;
      remaining-=chunk;
    }
    setPickups((current)=>current.map((item)=>item.pickup_id===pickup.pickup_id?{...item,verified_parcels:authorized}:item));
    return authorized;
  }

  function fillImportedPickupRows(
    pickup:Pickup,
    existingRows:ParcelRow[],
    pickupTierAccess:MerchantTierAccess,
    sourceRows:OsImportRow[],
    importPayload:OsImportApplyPayload,
    authorized:number,
  ){
    const maxSequence=Math.max(...sourceRows.map((row)=>positiveInt(row.targetSequence)));
    const sourceBySequence=new Map(sourceRows.map((row)=>[row.targetSequence,row]));
    const existingBySequence=new Map(existingRows.map((row)=>[row.parcel_sequence,row]));
    const targetCount=Math.max(authorized,existingRows.length,maxSequence);
    const sequences=importPayload.mode==="BULK_UPLOAD"
      ? [...sourceBySequence.keys()]
      : Array.from({length:targetCount},(_,offset)=>offset+1);
    const filled:ParcelRow[]=sequences.map((sequence):ParcelRow=>{
      const existing=existingBySequence.get(sequence)||parcelRowFromProof(pickup,pickupTierAccess,{},sequence);
      const sourceRow=sourceBySequence.get(sequence);
      if(!sourceRow || existing.saved) return existing;
      const requestedTier=text(sourceRow.merchantTier||"STANDARD").toUpperCase();
      const customerTier=pickupTierAccess.can_select_tier
        ? requestedTier
        : pickupTierAccess.resolved_customer_tier||"STANDARD";
      const amountType=(AMOUNT_TYPES.includes(sourceRow.paymentType as AmountType)
        ?sourceRow.paymentType
        :defaultAmountEntryType(sourceRow.merchantName || pickup.merchant_id)) as AmountType;
      const routedItemPrice=amountType==="ITEM_PRICE_PLUS_DECLARED_DELIVERY"?sourceRow.itemPrice:"";
      const importRemark = `OS softcopy ${importPayload.fileName}, source row ${sourceRow.sourceRowNumber}, Way ID ${sourceRow.wayId||pickup.pickup_id}, merchant ${sourceRow.merchantName||pickup.merchant_id||pickup.merchant_name}.`;
      const address = addressLabelPatch(sourceRow.deliveryAddress, {
        ...existing,
        township: sourceRow.townshipProvider,
        remarks: [sourceRow.remarks || existing.remarks, importRemark].filter(Boolean).join("\n"),
      });
      if(sourceRow.addressParts&&Object.values(sourceRow.addressParts).some(Boolean)){
        address.delivery_address=sourceRow.deliveryAddress;
        address.addressNeedsReview=false;
      }
      const destination=resolveDataEntryServiceProvider(sourceRow.townshipProvider,address.delivery_address,tariffOptions,{
        itemPrice:routedItemPrice,ward:sourceRow.ward,postalCode:sourceRow.postalCode,region:sourceRow.city,requestedProvider:sourceRow.serviceProvider,
        fallbackUnknownToRoyal:true,
      });
      const station=DATA_ENTRY_HANDOFF_STATIONS.find(({code})=>code===sourceRow.handoffStationCode);
      const declaredDelivery:number|""=sourceRow.osSetPrice;
      const exactValues=[sourceRow.itemPrice,sourceRow.osSetPrice]
        .filter((value):value is number=>value!==""&&Number.isFinite(Number(value)));
      const exactTotal:number|""=sourceRow.exactCollection!==""?sourceRow.exactCollection:exactValues.length?exactValues.reduce((sum,value)=>sum+Number(value),0):"";
      const postalNote=destination.postal.matchLevel==="UNRESOLVED"
        ?"Township/postal match needs review."
        :`Township normalized from postal data (${destination.postal.matchLevel.replace(/_/g," ")}).`;
      return {
        ...existing,
        pickup_id:pickup.pickup_id,
        parcel_sequence:sequence,
        delivery_way_id:canonicalWayId(pickup.pickup_id,sequence),
        sourceMerchantName:sourceRow.merchantName,
        sourceMerchantCode:sourceRow.merchantId,
        sourceWayId:sourceRow.sourceWayId || registrationOfficialWayId(sourceRow.wayId)?.id || existing.sourceWayId,
        recipient_name:sourceRow.recipientName,
        recipient_phone:sourceRow.recipientPhone,
        township:destination.township,
        ...address,
        weight_kg:sourceRow.actualWeight,
        customer_tier:customerTier,
        tier_override:Boolean(pickupTierAccess.registered&&pickupTierAccess.profile_tier&&customerTier!==pickupTierAccess.profile_tier&&pickupTierAccess.can_override_profile_tier),
        service_provider_code:destination.providerCode,
        deliveryRegion:destination.routeRegion,
        deliveryMode:destination.deliveryMode,
        handoffStationCode:destination.stationRequired?(station?.code||existing.handoffStationCode):"",
        handoffStationName:destination.stationRequired?(sourceRow.handoffStationName||(station?.code==="OTHER"?"":station?.name)||existing.handoffStationName):"",
        service_type:sourceRow.serviceType||"STANDARD",
        amount_entry_type:amountType,
        item_price:amountType==="ITEM_PRICE_PLUS_DECLARED_DELIVERY"?sourceRow.itemPrice:"",
        delivery_charges:destination.stationRequired&&station?.code!=="OTHER"? "":amountType==="EXACT_COLLECTION_AMOUNT"?"":declaredDelivery,
        merchant_stated_total_amount:amountType==="EXACT_COLLECTION_AMOUNT"?exactTotal:"",
        cbm_surcharge:sourceRow.cbmSurcharge===""?existing.cbm_surcharge:sourceRow.cbmSurcharge,
        collectionPricing:sourceRow.collectionPricing,
        addressParts:sourceRow.addressParts&&Object.values(sourceRow.addressParts).some(Boolean)?sourceRow.addressParts:undefined,
        registrationHandoff:sourceRow.registrationHandoff??existing.registrationHandoff,
        other_surcharge:sourceRow.otherSurcharge===""?existing.other_surcharge:sourceRow.otherSurcharge,
        calculation:{},
        calculating:false,
        checking:false,
        calculationFailed:undefined,
        message:`Imported from spreadsheet row ${sourceRow.sourceRowNumber}. ${postalNote} ${destination.mapRequired?"Queued for controlled background location validation.":destination.stationRequired?"Choose the highway handoff station.":"Google Map is not required for this route."} Then Calculate All and Save All.`,
        photoReviewed:importPayload.skipPhotoReview?false:existing.photoReviewed,
        photoUnavailableAcknowledged:importPayload.skipPhotoReview,
        photoReviewStatus:importPayload.skipPhotoReview?"OS_SOFTCOPY_AUTHORIZED":existing.photoReviewStatus,
        photoTemporaryWaiver:false,
        photoTemporaryWaiverReason:"",
        isAdditionalRegistration:sequence>requestedParcelCount(pickup),
        importedFromOs:true,
        sourceFileName:importPayload.fileName,
        sourceRowNumber:sourceRow.sourceRowNumber,
        sourceRowCount:importPayload.sourceRowCount,
        sourceWard:sourceRow.ward,
        sourcePostalCode:sourceRow.postalCode,
        photoEvidenceMode:importPayload.skipPhotoReview?"OS_SOFTCOPY":"PICKER_PHOTO",
        photoBypassReason:importPayload.skipPhotoReview?importPayload.photoBypassReason:"",
        locationStatus:(destination.mapRequired?"PENDING":"NOT_REQUIRED") as DataEntryLocationResolution,
        saved:false,
      };
    });
    return filled.sort((a,b)=>a.parcel_sequence-b.parcel_sequence);
  }

  function patchImportedLocation(
    pickupId:string,
    parcelSequence:number,
    patch:Partial<ParcelRow>,
    expectedStatuses?:DataEntryLocationResolution[],
  ){
    patchImportedLocationsBatch([{pickupId,parcelSequence,patch,expectedStatuses}]);
  }

  function patchImportedLocationsBatch(
    updates:ImportedLocationUpdate[],
  ){
    if(!updates.length) return;
    const byKey=new Map(updates.map((update)=>[update.pickupId+":"+update.parcelSequence,update]));
    const applyPatch=(row:ParcelRow)=>{
      const update=byKey.get(row.pickup_id+":"+row.parcel_sequence);
      if(!update) return row;
      if(update.address && (row.delivery_address !== update.address.delivery_address || row.township !== update.address.township)) return row;
      if(update.expectedStatuses&&!update.expectedStatuses.includes(row.locationStatus)) return row;
      return {...row,...update.patch};
    };
    setBulkImportDrafts((current)=>Object.fromEntries(Object.entries(current).map(([pickupId,draft])=>[pickupId,{...draft,rows:draft.rows.map(applyPatch)}])));
    setRows((current)=>current.map(applyPatch));
  }

  async function validateImportedLocationResult(row:ParcelRow):Promise<ImportedLocationUpdate>{
    const base = {
      pickupId: row.pickup_id,
      parcelSequence: row.parcel_sequence,
      expectedStatuses: ["PENDING", "SEARCHING"] as DataEntryLocationResolution[],
      address: { delivery_address: row.delivery_address, township: row.township },
    };
    try{
      const found=await Promise.race([
        resolveDeliveryLocation({deliveryWayId:row.delivery_way_id,address:row.delivery_address,township:row.township,ward:row.sourceWard,postalCode:row.sourcePostalCode,merchantId:row.pickup_id,client:supabase}),
        new Promise<never>((_,reject)=>window.setTimeout(()=>reject(new Error("Location validation timed out after 20 seconds. Retry this row; only genuinely ambiguous addresses should use Review Excel.")),20000)),
      ]);
      if(!found||!validMyanmarCoordinate(found.longitude,found.latitude)){
        return {...base,patch:{locationStatus:"REVIEW_REQUIRED",locationCandidate:found||null,message:"No reliable Google location was found. This row was added to the consolidated review workbook."}};
      }
      const reviewRequired=found.reviewStatus==="MANUAL_REVIEW"||found.matchLevel==="WARD_APPROXIMATE";
      if(reviewRequired){
        return {...base,patch:{locationStatus:"REVIEW_REQUIRED",locationCandidate:found,message:"The Google result is approximate or needs township/postal confirmation. This row was added to the consolidated review workbook."}};
      }
      const accepted={...found,originalAddress:row.delivery_address};
      if(manualLocationCorrectionsRef.current.has(row.delivery_way_id)){
        return {...base,patch:{locationStatus:"REVIEW_REQUIRED",locationCandidate:accepted,message:"A manual location correction is already pending for this parcel."}};
      }
      await saveDeliveryLocation(supabase,accepted);
      const manualOverride=manualLocationCorrectionsRef.current.get(row.delivery_way_id);
      if(manualOverride){
        await saveDeliveryLocation(supabase,manualOverride);
        return {...base,patch:{locationStatus:"SYNCED",locationCandidate:manualOverride,message:"Manual location correction synchronized with Wayplan."}};
      }
      return {...base,patch:{locationStatus:"SYNCED",locationCandidate:accepted,message:"Google location validated automatically and synchronized with Wayplan."}};
    }catch(error:any){
      return {...base,patch:{locationStatus:"REVIEW_REQUIRED",message:error?.message||"Location validation failed. This row was added to the consolidated review workbook."}};
    }
  }

  async function validateImportedLocations(drafts:Record<string,BulkImportDraft>){
    const jobs=Object.values(drafts).flatMap((draft)=>draft.rows).filter((row)=>
      !row.skipped&&routeForRow(row,tariffOptions).mapRequired&&row.locationStatus==="PENDING"
    );
    for(let offset=0;offset<jobs.length;offset+=LOCATION_VALIDATION_BATCH_SIZE){
      const batch=jobs.slice(offset,offset+LOCATION_VALIDATION_BATCH_SIZE);
      patchImportedLocationsBatch(batch.map((row)=>({
        pickupId:row.pickup_id,parcelSequence:row.parcel_sequence,
        address:{delivery_address:row.delivery_address,township:row.township},
        patch:{locationStatus:"SEARCHING",message:"Validating this address in the controlled background queue…"},
        expectedStatuses:["PENDING"],
      })));
      const results=await Promise.all(batch.map((row)=>validateImportedLocationResult({...row,locationStatus:"SEARCHING"})));
      patchImportedLocationsBatch(results);
      setBulkMessage("Location validation: "+Math.min(offset+batch.length,jobs.length)+"/"+jobs.length+" core-region row(s) checked.");
      await yieldToBrowser();
    }
    setBulkMessage("Background location validation completed for "+jobs.length+" core-region row(s). Only unresolved or ambiguous results are included in Download Review Excel.");
  }

  async function retryImportedLocationSync(){
    if(locationReviewBusy) return;
    const retryable=rows.filter((row)=>["resolving","interrupted"].includes(locationReadiness(row,routeForRow(row,tariffOptions))));
    if(!retryable.length){
      setBulkMessage("No interrupted location validations remain. Use Review Excel only for genuinely ambiguous addresses.");
      return;
    }
    setLocationReviewBusy(true);
    setBulkMessage(`Retrying ${retryable.length} interrupted location validation(s)…`);
    for(const row of retryable){
      patchImportedLocation(row.pickup_id,row.parcel_sequence,{locationStatus:"PENDING",message:"Queued for location validation retry."});
    }
    try{
      await validateImportedLocations({retry:{pickupId:"retry",fileName:"",rows:retryable.map((row)=>({...row,locationStatus:"PENDING" as const})),tierAccess,saved:false}});
    }finally{
      setLocationReviewBusy(false);
    }
  }

  async function applyOsImport(importPayload:OsImportApplyPayload){
    if(groupingBusy||waybillBusy||bulkSaving)throw new Error("Wait until current finalization or saving is complete.");
    const batches=importPayload.batches.length
      ?importPayload.batches
      :[{targetPickupId:importPayload.targetPickupId,rows:importPayload.rows}];
    if(!batches.length||!importPayload.rows.length) throw new Error("No spreadsheet rows were selected for import.");
    if(importPayload.mode==="SINGLE_PICKUP"&&(!selectedPickup||importPayload.targetPickupId!==selectedPickup.pickup_id)){
      throw new Error("The target pickup changed while the spreadsheet was loading. Select it again and retry.");
    }

    const planned=[];
    for(const batch of batches){
      const pickup=pickups.find((candidate)=>candidate.pickup_id===batch.targetPickupId);
      if (!pickup) throw new Error(`Pickup ${batch.targetPickupId} was not found. Select an existing pickup; mixed merchants require a BBB consolidated container.`);
      const merchantKey=(value:unknown)=>text(value).trim().toLowerCase().replace(/[^a-z0-9\u1000-\u109f]+/g,"");
      if (!isConsolidatedBulkPickup(pickup) && batch.rows.some(row=>(row.merchantId||row.merchantName)&&![merchantKey(pickup.merchant_code),merchantKey(pickup.merchant_id),merchantKey(pickup.merchant_name)].includes(merchantKey(row.merchantId||row.merchantName)))) {
        throw new Error("Mixed merchants require a Consolidated Bulk (BBB) pickup. Legacy BLK pickups remain compatible; original merchant names must be retained.");
      }
      const pendingDraft=bulkImportDrafts[pickup.pickup_id];
      if(importPayload.mode==="BULK_UPLOAD"&&pendingDraft&&!pendingDraft.saved){
        throw new Error(`Pickup ${pickup.pickup_id} still has an unsaved upload batch. Calculate and Save All before uploading its next batch.`);
      }
      const workspace=importPayload.mode==="SINGLE_PICKUP"&&rowsPickupId===pickup.pickup_id
        ?{tierAccess,rows}
        :await fetchPickupWorkspace(pickup);
      const registeredSequences=new Set(workspace.rows.filter(row=>row.saved||row.registrationExists||row.waybillPublished||row.grouping).map(row=>row.parcel_sequence));
      let nextAvailableSequence=1;
      const incomingRows=importPayload.mode==="SINGLE_PICKUP"&&!importPayload.explicitPickupSequences
        ? batch.rows.map(row=>{
          while(registeredSequences.has(nextAvailableSequence)) nextAvailableSequence+=1;
          return {...row,targetSequence:nextAvailableSequence++};
        })
        : batch.rows;
      const registeredRow=incomingRows.find(row=>registeredSequences.has(row.targetSequence));
      if(registeredRow) throw new Error(`Row ${registeredRow.sourceRowNumber} matches a registered parcel. Open that parcel in the registration grid to edit it.`);
      const pickupRows=new Map(workspace.rows.map(row=>[row.parcel_sequence,row]));
      const unconfirmedWay=incomingRows.find(row=>row.officialWayId&&
        registrationOfficialWayId(pickupRows.get(row.targetSequence)?.delivery_way_id||"")?.id!==row.officialWayId);
      if(unconfirmedWay) throw new Error(`Row ${unconfirmedWay.sourceRowNumber}: Waybill ID is not assigned to this parcel. Leave it blank for new parcels or re-export the correct draft.`);
      planned.push({pickup,workspace,incomingRows});
    }
    const nextDrafts:Record<string,BulkImportDraft>={};
    for(const {pickup,workspace,incomingRows} of planned){
      const maxSequence=Math.max(...incomingRows.map((row)=>positiveInt(row.targetSequence)));
      let authorized=authorizedParcelCount(pickup,workspace.rows.length);
      if(maxSequence>authorized){
        authorized=await authorizeImportedRows(pickup,maxSequence-authorized,importPayload.fileName,workspace.rows.length);
      }
      const nextPickup={...pickup,verified_parcels:Math.max(pickup.verified_parcels,authorized)};
      nextDrafts[pickup.pickup_id]={
        pickupId:pickup.pickup_id,
        fileName:importPayload.fileName,
        rows:fillImportedPickupRows(nextPickup,workspace.rows,workspace.tierAccess,incomingRows,importPayload,authorized),
        tierAccess:workspace.tierAccess,
        saved:false,
      };
    }

    await persistDataEntryDrafts(supabase, Object.values(nextDrafts).flatMap(draft => draft.rows));

    const pickupOrder=batches.map((batch)=>batch.targetPickupId);
    const firstPickupId=pickupOrder[0];
    if(importPayload.mode==="BULK_UPLOAD"){
      setBulkImportDrafts((current)=>({...current,...nextDrafts}));
      setBulkImportOrder((current)=>[...current.filter((pickupId)=>!pickupOrder.includes(pickupId)),...pickupOrder]);
    }else{
      setBulkImportDrafts((current)=>current[firstPickupId]?{...current,[firstPickupId]:nextDrafts[firstPickupId]}:current);
    }
    const firstDraft=nextDrafts[firstPickupId];
    setSelectedPickupId(firstPickupId);
    setTierAccess(firstDraft.tierAccess);
    setRows(firstDraft.rows);
    setRowsPickupId(firstPickupId);
    setPickups((current)=>current.map((pickup)=>{
      const draft=nextDrafts[pickup.pickup_id];
      return draft?{...pickup,verified_parcels:Math.max(pickup.verified_parcels,draft.rows.length)}:pickup;
    }));
    setBulkMessage(importPayload.mode==="BULK_UPLOAD"
      ?`Bulk upload staged ${importPayload.rows.length} row(s) across ${pickupOrder.length} pickup(s). Review core-region Google pins and choose highway stations where requested; outside-core Royal routes skip Maps. ${importPayload.skipPhotoReview?"The audited OS-softcopy evidence option is active":"Picker-photo approval is still required"}.`
      :`Filled ${importPayload.rows.length} row(s) from ${importPayload.fileName}. Review Yangon/Mandalay/Naypyitaw Google pins and choose any required highway handoff stations; other outside-core routes skip Maps. ${importPayload.skipPhotoReview?"The audited OS-softcopy evidence option is active":"Picker-photo approval is still required"}. Then use Calculate All and Save All.`
    );
    void validateImportedLocations(nextDrafts);
    void calculateImportedQuotes(nextDrafts,planned.map(({pickup})=>pickup));
  }

  async function addRegistrations(){
    if(!selectedPickup || addingRegistration) return;
    const count=Math.trunc(Number(additionalCount));
    const reason=additionalReason.trim();
    if(!Number.isInteger(count) || count<1 || count>50){
      setBulkMessage("Enter an additional registration count from 1 to 50.");
      return;
    }
    if(!reason){
      setBulkMessage("Enter the merchant's reason for changing the pickup quantity.");
      return;
    }
    setAddingRegistration(true);
    setBulkMessage("");
    try{
      const response=await (supabase as any).rpc("be_data_entry_financial_v2_add_registrations",{p_payload:{
        request_id:requestId("DATA_ENTRY_ADD_REGISTRATIONS"),
        pickup_id:selectedPickup.pickup_id,
        count,
        reason,
      }});
      if(response.error) throw response.error;
      const result=response.data||{};
      if(!result.ok || result.persisted===false) throw new Error(result?.errors?.[0]?.message||"Additional registration authorization failed.");
      const sequences=(Array.isArray(result.sequences)?result.sequences:[]).map(positiveInt).filter(Boolean);
      const newAuthorized=positiveInt(result.authorized_parcels);
      setPickups((current)=>current.map((pickup)=>pickup.pickup_id===selectedPickup.pickup_id?{...pickup,verified_parcels:newAuthorized}:pickup));
      setRows((current)=>{
        const existing=new Set(current.map((row)=>row.parcel_sequence));
        const additions=sequences.filter((sequence:number)=>!existing.has(sequence)).map((sequence:number)=>parcelRowFromProof(
          {...selectedPickup,verified_parcels:newAuthorized},tierAccess,{},sequence
        ));
        return [...current,...additions].sort((a,b)=>a.parcel_sequence-b.parcel_sequence);
      });
      setAdditionalReason("");
      setAdditionalCount(1);
      setBulkMessage(`Authorized ${sequences.length} merchant-added registration(s): parcel ${sequences.join(", ")}.`);
    }catch(error:any){
      setBulkMessage(error?.message||"Unable to add the merchant-requested registrations.");
    }finally{
      setAddingRegistration(false);
    }
  }

  async function authoritativeReadySequences(pickupId:string):Promise<number[]>{
    const response=await (supabase as any).rpc("be_data_entry_financial_v2_ready_sequences_v137",{
      p_pickup_id:pickupId,
    });
    if(response.error) throw new Error("Completed parcel readiness could not be refreshed: "+response.error.message);

    const result=response.data||{};
    if(result.ok===false){
      throw new Error(result.message||result.code||"Backend waybill readiness could not be confirmed.");
    }

    return (Array.isArray(result.ready_sequences)?result.ready_sequences:[])
      .map((value:any)=>positiveInt(value))
      .filter(Boolean);
  }

  function currentReadinessSummary(sourceRows:ParcelRow[]=rows):string{
    const counts=new Map<string,number>();
    sourceRows.forEach((row)=>{
      if(row.saved) return;
      const reason=rowSaveObstacle(row)||"Awaiting backend save";
      counts.set(reason,(counts.get(reason)||0)+1);
    });
    return [...counts.entries()]
      .sort((a,b)=>b[1]-a[1])
      .slice(0,5)
      .map(([reason,count])=>`${reason}: ${count}`)
      .join(" · ");
  }

  async function synchronizePendingLocationsForWaybill(sourceRows:ParcelRow[]):Promise<ParcelRow[]>{
    const nextRows=[...sourceRows];
    const jobs=sourceRows
      .map((row,index)=>({row,index,route:routeForRow(row,tariffOptions)}))
      .filter(({row,route})=>!row.saved&&!row.skipped&&!groupingLocked(row)&&route.mapRequired&&row.locationStatus!=="SYNCED");

    if(!jobs.length) return nextRows;

    setBulkMessage(`Synchronizing ${jobs.length} map-required location(s) before waybill generation…`);

    for(let offset=0;offset<jobs.length;offset+=LOCATION_VALIDATION_BATCH_SIZE){
      const batch=jobs.slice(offset,offset+LOCATION_VALIDATION_BATCH_SIZE);
      const results=await Promise.all(batch.map(async ({row,index})=>{
        try{
          let found=row.locationCandidate;
          if(!found||!validMyanmarCoordinate(found.longitude,found.latitude)){
            found=await resolveDeliveryLocation({
              deliveryWayId:row.delivery_way_id,
              address:row.delivery_address,
              township:row.township,
              ward:row.sourceWard,
              postalCode:row.sourcePostalCode,
              merchantId:row.pickup_id,
              client:supabase,
            });
          }

          if(!found||!validMyanmarCoordinate(found.longitude,found.latitude)){
            return {index,row:{...row,locationStatus:"REVIEW_REQUIRED" as const,locationCandidate:found||null,message:"No reliable Google location was found. Open this parcel to set the pin or use the consolidated review workflow."}};
          }

          if(found.reviewStatus==="MANUAL_REVIEW"||found.matchLevel==="WARD_APPROXIMATE"){
            return {index,row:{...row,locationStatus:"REVIEW_REQUIRED" as const,locationCandidate:found,message:"Google found a possible location, but it still needs review before waybill generation."}};
          }

          const accepted={...found,originalAddress:row.delivery_address,reviewStatus:"ACCEPTED" as const};
          await saveDeliveryLocation(supabase,accepted);
          return {index,row:{...row,locationStatus:"SYNCED" as const,locationCandidate:accepted,message:"Location synchronized automatically before waybill generation."}};
        }catch(error:any){
          return {index,row:{...row,locationStatus:"REVIEW_REQUIRED" as const,message:error?.message||"Location synchronization failed. Open this parcel and review its Google pin."}};
        }
      }));

      for(const result of results) nextRows[result.index]=result.row;
      setBulkMessage(`Location preflight: ${Math.min(offset+batch.length,jobs.length)}/${jobs.length} checked.`);
      await yieldToBrowser();
    }

    setRows(nextRows);
    setBulkImportDrafts((current)=>{
      if(!selectedPickupId||!current[selectedPickupId]) return current;
      return {...current,[selectedPickupId]:{...current[selectedPickupId],rows:nextRows}};
    });
    return nextRows;
  }

  async function createAndGenerateWaybill(onlySequence?:number){
    if(!selectedPickupId || !activeWorkspace || loadingRows || gridOpening || waybillBusy || bulkSaving || bulkCalculating || groupingBusy) return;

    setWaybillBusy(true);
    setWaybillMessage("");
    setWaybillMessageKind("SUCCESS");

    try{
      const groupingState=await readGroupingPickupState(supabase as any,selectedPickupId);
      // Existing preflight remains unchanged for legacy. Do not mutate another encoder's staged row.
      const workingRows=await synchronizePendingLocationsForWaybill(rows.map(row=>groupingDisposition(groupingState,row.parcel_sequence)==="STAGE"
        ? {...row,delivery_way_id:groupingProvisionalReference(row.pickup_id,row.parcel_sequence)}
        : row));
      const saveResult=await persistAllRows("SAVE_ALL_BEFORE_GENERATE_WAYBILL",groupingState.managed?workingRows:onlySequence===undefined?workingRows:workingRows.filter(row=>row.parcel_sequence===onlySequence));
      if(saveResult.groupingManaged){
        // A single-parcel print still requires date-wide grouping of all newly staged ways.
        if(!groupingPanelRef.current)throw new Error("Grouping review is not ready. Refresh the pickup.");
        if(!await groupingPanelRef.current.review()){
          setWaybillMessageKind("ERROR");
          setWaybillMessage("Way ID confirmation required before publication. Review the grouping panel; when finalized, generate the completed waybills.");
          return;
        }
      }
      const readySequences=scopeReadySequences(await authoritativeReadySequences(selectedPickupId),onlySequence);
      if(!readySequences.length){
        const blockers=currentReadinessSummary(workingRows);
        const held=Number(saveResult?.held_count||0);
        throw new Error(
          "No backend-validated completed parcels are ready yet."+
          (held?` ${held} parcel(s) remain pending.`:"")+
          (blockers?` Resolve: ${blockers}.`:" Refresh the pickup and retry after Save All.")
        );
      }

      const requestId =
        "WAYBILL:" +
        selectedPickupId +
        ":" +
        (
          typeof crypto !== "undefined" &&
          typeof crypto.randomUUID === "function"
            ? crypto.randomUUID()
            : Date.now()
        );

      const { data, error } = await (supabase as any).rpc(
        "be_data_entry_financial_v2_create_ready_waybill",
        {
          p_payload: {
            request_id: requestId,
            pickup_id: selectedPickupId,
            parcel_sequences: readySequences,
            dry_run: false,
          },
        }
      );

      if(error) throw error;

      if(!data?.ok){
        const rpcMessage =
          data?.errors
            ?.map((item:any)=>item?.message)
            .filter(Boolean)
            .join(" ") ||
          data?.message ||
          data?.code ||
          "Waybill creation failed.";

        throw new Error(rpcMessage);
      }

      const expected = readySequences.length;
      const printable = Number(data?.printable_count || 0);
      if (printable < expected) {
        throw new Error(
          `Waybill creation was not completed: ${printable} of ${expected} parcel(s) reached Waybill Studio.`
        );
      }

      const waybillContext = {
        pickupId: selectedPickupId, pickup_id: selectedPickupId,
        waybillNo: data?.waybill_no || null, waybill_no: data?.waybill_no || null,
        parcelCount: printable, parcel_count: printable, createdAt: new Date().toISOString(),
      };
      try {
        const encoded = JSON.stringify(waybillContext);
        window.sessionStorage.setItem("britium:last-created-waybill", encoded);
        window.localStorage.setItem("britium:last-created-waybill", encoded);
        window.dispatchEvent(new CustomEvent("britium:waybill-created", { detail: waybillContext }));
      } catch {}
      setWaybillMessage(
        `Waybill created, live-synced and verified in Waybill Studio: ${printable} parcel(s) · ` +
        (data?.waybill_no || selectedPickupId) +
        ` · ${rows.length-readySequences.length} incomplete parcel(s) remain pending and can be generated later.`
      );
      setWaybillMessageKind("SUCCESS");
      window.setTimeout(()=>{
        window.location.hash=`#/waybill-studio?pickup_id=${encodeURIComponent(selectedPickupId)}&paper=4x6&printer=NIPPON_POS`;
      },350);
    }catch(error:any){
      setWaybillMessageKind("ERROR");
      setWaybillMessage(
        error?.message || "Waybill creation failed."
      );
    }finally{
      setWaybillBusy(false);
      void refreshDailyGrid();
    }
  }


  function toDateTimeLocalValue(date:Date):string{
    const shifted=new Date(date.getTime()+390*60_000); // Myanmar (UTC+06:30), not browser timezone.
    return shifted.toISOString().slice(0,16);
  }

  function applyDownloadRange(range:"ALL"|"TODAY"|"LAST_24_HOURS"|"THIS_WEEK"|"THIS_MONTH"){
    if(range==="ALL"){
      setDownloadFrom("");
      setDownloadTo("");
      return;
    }
    const now=new Date();
    const local=new Date(now.getTime()+390*60_000);
    const midnight=Date.UTC(local.getUTCFullYear(),local.getUTCMonth(),local.getUTCDate())-390*60_000;
    let from=new Date(midnight);
    if(range==="LAST_24_HOURS"){
      from=new Date(now.getTime()-24*60*60*1000);
    }else if(range==="THIS_MONTH"){
      from=new Date(Date.UTC(local.getUTCFullYear(),local.getUTCMonth(),1)-390*60_000);
    }else if(range==="THIS_WEEK"){
      const day=(local.getUTCDay()+6)%7;
      from=new Date(midnight-day*86400000);
    }
    setDownloadFrom(toDateTimeLocalValue(from));
    setDownloadTo(toDateTimeLocalValue(now));
  }

  function exportDateTime(value:unknown):string{
    const raw=text(value).trim();
    if(!raw) return "";
    const date=new Date(raw);
    if(Number.isNaN(date.getTime())) return raw;
    return date.toLocaleString("en-GB",{
      year:"numeric",month:"2-digit",day:"2-digit",
      hour:"2-digit",minute:"2-digit",second:"2-digit",hour12:false,timeZone:"Asia/Yangon"
    });
  }

  function exportCell(value:unknown):string|number|boolean{
    if(value==null) return "";
    if(typeof value==="string" || typeof value==="number" || typeof value==="boolean") return value;
    try{return JSON.stringify(value);}catch{return String(value);}
  }

  async function downloadRegistrationDrafts(format:"xlsx"|"csv"){
    if(!selectedPickup||rowsPickupId!==selectedPickup.pickup_id) return;
    const drafts=rows.filter(row=>!row.saved&&!row.registrationExists&&!row.waybillPublished&&(row.importedFromOs||row.recipient_name||row.recipient_phone||row.delivery_address));
    if(!drafts.length){
      setDownloadMessage("No unregistered drafts with parcel details are available for this pickup.");
      return;
    }
    setDownloadBusy(true);
    setDownloadMessage("");
    try{
      const isConsolidated=isConsolidatedBulkPickup(selectedPickup);
      const pickupDate=registrationPickupDate(selectedPickup.pickup_date,selectedPickup.created_at);
      const directory=format==="xlsx"?await loadRegistrationMerchants():[];
      for(let offset=0;offset<drafts.length;offset+=MAX_REGISTRATION_UPLOAD_ROWS){
        const exportRows:RegistrationCells[]=drafts.slice(offset,offset+MAX_REGISTRATION_UPLOAD_ROWS).map(row=>{
          const postal=resolvePostalCode([row.delivery_address,row.sourceWard,row.sourcePostalCode].filter(Boolean).join(", "),row.township);
          return {
            serial:row.parcel_sequence,
            pickupDate,
            pickupId:row.pickup_id,
            wayId:canonicalWayId(row.pickup_id,row.parcel_sequence),
            sourceWayId:registrationOfficialWayId(row.sourceWayId||"")?.id,
            merchantName:isConsolidated
              ?directory.find(item=>item.code===row.sourceMerchantCode)?.name||consolidatedMerchantInput(selectedPickup,row)
              :directory.find(item=>item.code===(selectedPickup.merchant_code||selectedPickup.merchant_id))?.name||selectedPickup.merchant_code||selectedPickup.merchant_id,
            merchantId:isConsolidated?row.sourceMerchantCode:selectedPickup.merchant_code||selectedPickup.merchant_id,
            officialWayId:(!isConsolidated||registrationOfficialWayId(row.delivery_way_id)?.code===row.sourceMerchantCode)
              ?registrationOfficialWayId(row.delivery_way_id)?.id:undefined,
            recipientName:row.recipient_name,
            recipientPhone:row.recipient_phone,
            city:postal.region,
            townshipProvider:row.township,
            ward:row.sourceWard||postal.quarter,
            postalCode:row.sourcePostalCode||postal.postalCode,
            actualWeight:row.weight_kg,
            deliveryAddress:row.addressParts?row.delivery_address:row.merchantLabelAddress||row.delivery_address,
            ...row.addressParts,
            serviceType:row.service_type,
            paymentType:row.amount_entry_type,
            itemPrice:row.item_price,
            osSetPrice:row.delivery_charges,
            exactCollection:row.merchant_stated_total_amount,
            merchantTier:row.customer_tier,
            cbmSurcharge:row.cbm_surcharge,
            ...row.collectionPricing,
            handoffProvider:row.registrationHandoff?.provider,
            receivingSite:row.registrationHandoff?.site,
            originBranch:row.registrationHandoff?.branch,
            otherSurcharge:row.other_surcharge,
            serviceProvider:row.service_provider_code,
            handoffStationCode:row.handoffStationCode,
            handoffStationName:row.handoffStationName,
            remarks:row.remarks,
          };
        });
        const safePickup=selectedPickup.pickup_id.replace(/[^a-zA-Z0-9_-]/g,"-");
        const part=drafts.length>MAX_REGISTRATION_UPLOAD_ROWS?`_${1+offset/MAX_REGISTRATION_UPLOAD_ROWS}`:"";
        const filename=`Britium_Registration_Drafts_${safePickup}${part}.${format}`;
        if(format==="csv"){
          downloadRegistrationBlob(filename,new Blob([registrationCsv(exportRows)],{type:"text/csv;charset=utf-8"}));
        }else{
          const bytes=await registrationXlsx(exportRows,{
            merchants:directory,handoffOptions,streets,tariffs:tariffOptions,
            pickups:[{
              id:selectedPickup.pickup_id,date:pickupDate,code:selectedPickup.merchant_code||selectedPickup.merchant_id,name:selectedPickup.merchant_name,
              floor:sequenceFloorByPickup[selectedPickup.pickup_id]||selectedPickup.registered_parcels,consolidated:isConsolidated,
            }],
          });
          downloadRegistrationBlob(filename,new Blob([bytes],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}));
        }
      }
      setDownloadMessage(`Downloaded ${drafts.length} unregistered draft(s) for ${selectedPickup.pickup_id}.`);
    }catch(error){
      setDownloadMessage(error instanceof Error?error.message:"Unable to download registration drafts.");
    }finally{
      setDownloadBusy(false);
    }
  }

  async function downloadDataEntryRegistration(format:"xlsx"|"csv"="xlsx"){
    setDownloadBusy(true);
    setDownloadMessage("");
    try{
      const fromDate=downloadFrom?new Date(downloadFrom+":00+06:30"):null;
      // The through minute is inclusive.
      const toDate=downloadTo?new Date(downloadTo+":59.999+06:30"):null;
      if(fromDate && Number.isNaN(fromDate.getTime())) throw new Error("Invalid From date/time.");
      if(toDate && Number.isNaN(toDate.getTime())) throw new Error("Invalid To date/time.");
      if(fromDate && toDate && fromDate.getTime()>toDate.getTime()) throw new Error("From date/time must be earlier than To date/time.");
      if(downloadScope==="CURRENT_PICKUP" && !selectedPickup) throw new Error("Select a pickup before using Current pickup only.");

      const pageSize=250;
      let offset=0;
      const records:any[]=[];
      while(true){
        let query:any=(supabase as any)
          .from("be_data_entry_parcel_details")
          .select("*")
          .order("saved_at",{ascending:true})
          .order("pickup_id",{ascending:true})
          .order("parcel_sequence",{ascending:true})
          .order("delivery_way_id",{ascending:true})
          .range(offset,offset+pageSize-1);
        if(fromDate) query=query.gte("saved_at",fromDate.toISOString());
        if(toDate) query=query.lte("saved_at",toDate.toISOString());
        if(downloadScope==="CURRENT_PICKUP") query=query.eq("pickup_id",selectedPickupId);
        const response=await query;
        if(response.error) throw response.error;
        const batch=Array.isArray(response.data)?response.data:[];
        records.push(...batch);
        if(batch.length<pageSize) break;
        offset+=pageSize;
      }

      if(!records.length){
        setDownloadMessage("No Data Entry registration records matched the selected timeline.");
        return;
      }

      const exportRows=records.map((row:any)=>({
        "Registration Saved Time":exportDateTime(row.saved_at),
        "Saved By":text(row.saved_by_email),
        "Pickup ID":text(row.pickup_id),
        "Parcel Sequence":row.parcel_sequence??"",
        "Delivery Way ID":text(row.delivery_way_id),
        "Way ID":text(row.way_id),
        "Merchant ID":text(row.merchant_id),
        "Customer ID":text(row.customer_id),
        "Recipient Name":text(row.recipient_name),
        "Contact 1":text(row.contact_no_1),
        "Contact 2":text(row.contact_no_2),
        "Township":text(row.township),
        "Township Key":text(row.township_key),
        "City":text(row.city),
        "State / Region":text(row.region_state),
        "Recipient Address":text(row.recipient_address),
        "Customer Tier":text(row.customer_tier),
        "Service Provider":text(row.financial_quote?.service_provider_code||row.service_provider_code),
        "Handoff Provider":text(row.registration_handoff?.provider),
        "Physical Receiving Site":text(row.registration_handoff?.site),
        "Origin Branch":text(row.registration_handoff?.branch),
        "Delivery Region":text(row.delivery_region||row.financial_quote?.delivery_region),
        "Delivery Route Mode":text(row.delivery_route_mode||row.financial_quote?.delivery_route_mode),
        "Google Location Required":row.location_required??row.financial_quote?.location_required??"",
        "Highway Handoff Station Code":text(row.handoff_station_code||row.financial_quote?.handoff_station_code),
        "Highway Handoff Station Name":text(row.handoff_station_name||row.financial_quote?.handoff_station_name),
        "Service Type":text(row.service_type||row.financial_quote?.service_type),
        "Weight (kg)":row.weight_kg??"",
        "Chargeable Weight (kg)":row.chargeable_weight_kg??"",
        "Included Weight (kg)":row.included_kg??"",
        "Extra Weight (kg)":row.extra_kg??"",
        "Amount Entry Type":text(row.amount_entry_type),
        "Item Price":row.item_price??"",
        "Delivery Charges":row.delivery_charges??row.delivery_fee??"",
        "COD Amount":row.cod_amount??"",
        "Actual Collect":row.actual_collect??"",
        "CBM Surcharge":row.cbm_surcharge??"",
        "Other Surcharge":row.other_surcharge??"",
        "Merchant Payable Charges":row.merchant_payable_charges??"",
        "Other Merchant Credits":row.other_merchant_credits??"",
        "Base Tariff":row.base_tariff??"",
        "Weight Surcharge":row.weight_surcharge??"",
        "Gross System Delivery Charge":row.gross_system_delivery_charge??"",
        "Commitment Refund":row.commitment_refund??"",
        "Net System Delivery Charge":row.net_system_delivery_charge??"",
        "Effective Declared Delivery Charge":row.effective_declared_delivery_charge??"",
        "Delivery Difference":row.delivery_difference??"",
        "Settlement Direction":text(row.settlement_direction),
        "Merchant Settlement Adjustment":row.merchant_settlement_adjustment??"",
        "Merchant Final Settlement":row.merchant_final_settlement_amount??"",
        "Financial Validation":text(row.financial_validation_status),
        "Financial Validation Message":text(row.financial_validation_message),
        "Financial Calculation Version":text(row.financial_calculation_version),
        "Financial Calculated At":exportDateTime(row.financial_calculated_at),
        "Parcel Status":text(row.parcel_status),
        "Print Status":text(row.print_status),
        "Warehouse Status":text(row.warehouse_status),
        "Way Management Status":text(row.way_management_status),
        "Finance Status":text(row.finance_status),
        "Assigned Rider":text(row.assigned_rider_name),
        "Supervisor Status":text(row.supervisor_status),
        "Remark":text(row.remark),
        "Proof Photo":text(row.proof_photo_path),
        "OS Softcopy Source File":text(row.source_file_name),
        "OS Softcopy Source Row":row.source_row_number??"",
        "Source Row Count":row.source_row_count??"",
        "Photo Evidence Mode":text(row.photo_evidence_mode),
        "Photo Bypass Reason":text(row.photo_bypass_reason),
        "OS Imported At":exportDateTime(row.os_imported_at),
        "OS Imported By":text(row.os_imported_by),
        "Financial Quote JSON":exportCell(row.financial_quote),
        "Created At":exportDateTime(row.created_at),
        "Updated At":exportDateTime(row.updated_at),
      }));

      const stamp=new Date().toISOString().replace(/[:T]/g,"-").slice(0,16);
      const scopePart=downloadScope==="CURRENT_PICKUP"?("_"+selectedPickupId.replace(/[^a-zA-Z0-9_-]/g,"-")):"";
      const filename="Britium_Data_Entry_Registration"+scopePart+"_"+stamp;
      if(format==="csv"){
        const csv=spreadsheetCsv([Object.keys(exportRows[0]),...exportRows.map(row=>Object.values(row).map(value=>typeof value==="boolean"?String(value):value))]);
        downloadRegistrationBlob(filename+".csv",new Blob([csv],{type:"text/csv;charset=utf-8"}));
        setDownloadMessage("Downloaded "+records.length.toLocaleString("en-US")+" Data Entry registration record(s).");
        return;
      }

      const XLSX:any=await import("xlsx");
      const workbook=XLSX.utils.book_new();
      const worksheet=XLSX.utils.json_to_sheet(exportRows);
      const keys=Object.keys(exportRows[0]||{});
      worksheet["!cols"]=keys.map((key)=>{
        let width=Math.max(12,key.length+2);
        for(const item of exportRows.slice(0,250)) width=Math.max(width,String(item[key]??"").length+2);
        return {wch:Math.min(width,42)};
      });
      XLSX.utils.book_append_sheet(workbook,worksheet,"Data Entry Registration");

      const allFieldRows=records.map((row:any)=>Object.fromEntries(
        Object.entries(row).map(([key,value])=>[key,exportCell(value)])
      ));
      const allFieldsSheet=XLSX.utils.json_to_sheet(allFieldRows);
      const allFieldKeys=Object.keys(allFieldRows[0]||{});
      allFieldsSheet["!cols"]=allFieldKeys.map((key)=>({wch:Math.min(Math.max(14,key.length+2),42)}));
      XLSX.utils.book_append_sheet(workbook,allFieldsSheet,"All Registered Fields");

      const summaryRows=[
        {Field:"Report",Value:"Data Entry Registration Timeline Export"},
        {Field:"Generated At",Value:exportDateTime(new Date().toISOString())},
        {Field:"From",Value:downloadFrom||"All available history"},
        {Field:"To",Value:downloadTo||"Latest available"},
        {Field:"Scope",Value:downloadScope==="CURRENT_PICKUP"?("Current pickup: "+selectedPickupId):"All accessible Data Entry registrations"},
        {Field:"Timeline Field",Value:"saved_at (Data Entry registration saved time)"},
        {Field:"Workbook Detail",Value:"Friendly operational sheet plus every accessible stored field"},
        {Field:"Record Count",Value:records.length},
      ];
      const summarySheet=XLSX.utils.json_to_sheet(summaryRows);
      summarySheet["!cols"]=[{wch:22},{wch:48}];
      XLSX.utils.book_append_sheet(workbook,summarySheet,"Export Summary");

      const bytes=XLSX.write(workbook,{bookType:"xlsx",type:"array",compression:true});
      downloadRegistrationBlob(filename+".xlsx",new Blob([bytes],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}));
      setDownloadMessage("Downloaded "+records.length.toLocaleString("en-US")+" Data Entry registration record(s).");
    }catch(error:any){
      setDownloadMessage(error?.message||"Unable to download Data Entry registration information.");
    }finally{
      setDownloadBusy(false);
    }
  }

  async function downloadConsolidatedLocationReview(){
    if(!consolidatedLocationReviewRows.length){
      setBulkMessage("There are no location-review rows to download.");
      return;
    }
    setLocationReviewBusy(true);
    setBulkMessage("");
    try{
      const XLSX:any=await import("xlsx");
      const exportRows=consolidatedLocationReviewRows.map((row)=>({
        "Delivery Way ID":row.delivery_way_id,
        "Pickup ID":row.pickup_id,
        "Parcel Sequence":row.parcel_sequence,
        "Recipient Name":row.recipient_name,
        "Township":row.township,
        "Delivery Address":row.delivery_address,
        "Suggested Latitude":row.locationCandidate?.latitude??"",
        "Suggested Longitude":row.locationCandidate?.longitude??"",
        "Corrected Latitude":"",
        "Corrected Longitude":"",
        "Action":row.locationCandidate?"APPLY_CORRECTION":"DEFER_REVIEW",
        "Reason":row.locationCandidate?.reviewReason||row.message||(
          row.locationCandidate
            ? "AUTOMATIC_LOCATION_REQUIRES_REVIEW"
            : "NO_RELIABLE_COORDINATE_FOUND"
        ),
      }));
      const worksheet=XLSX.utils.json_to_sheet(exportRows);
      worksheet["!cols"]=[18,18,14,22,24,48,18,18,18,18,20,46].map((wch)=>({wch}));
      worksheet["!autofilter"]={ref:`A1:L${exportRows.length+1}`};
      const instructions=XLSX.utils.aoa_to_sheet([
        ["Britium Location Review Round-trip"],
        ["1", "For each APPLY_CORRECTION row, enter Corrected Latitude and Corrected Longitude."],
        ["2", "To accept a high-confidence suggested pin without visual review, use SKIP_REVIEW."],
        ["3", "If no reliable coordinate exists yet, use DEFER_REVIEW. No latitude/longitude is required; Data Entry save and waybill can continue while map review remains pending."],
        ["4", "Do not change Delivery Way ID, Pickup ID, or Parcel Sequence."],
        ["5", "Upload the completed workbook from the same Data Entry screen. Legacy SKIP_REVIEW rows with blank suggested coordinates are treated as DEFER_REVIEW."],
        ["6", "Applied coordinate changes are audited; deferred rows remain visibly pending for later location correction."],
      ]);
      instructions["!cols"]=[8,100].map((wch)=>({wch}));
      const workbook=XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook,worksheet,"Location Review");
      XLSX.utils.book_append_sheet(workbook,instructions,"Instructions");
      const stamp=new Date().toISOString().replace(/[:T]/g,"-").slice(0,16);
      XLSX.writeFile(workbook,`Britium_Consolidated_Location_Review_${stamp}.xlsx`,{compression:true});
      setBulkMessage(`Downloaded ${exportRows.length} location-review row(s) in one Excel workbook.`);
    }catch(error:any){
      setBulkMessage(error?.message||"Unable to download the consolidated location-review workbook.");
    }finally{
      setLocationReviewBusy(false);
    }
  }

  async function applyLocationReviewResults(results:any[]){
    const resultById=new Map(results.map((result)=>[text(result.delivery_way_id),result]));
    const applyToRows=(sourceRows:ParcelRow[])=>sourceRows.map((row)=>{
      const result=resultById.get(row.delivery_way_id);
      if(!result) return row;
      const latitude=Number(result.latitude);
      const longitude=Number(result.longitude);
      const locationCandidate:DeliveryLocation={
        ...(row.locationCandidate||{
          deliveryWayId:row.delivery_way_id,label:row.delivery_address,originalAddress:row.delivery_address,
          englishAddress:row.delivery_address,township:row.township,matchLevel:"MANUAL",confidence:1,
        }),
        deliveryWayId:row.delivery_way_id,latitude,longitude,matchLevel:"MANUAL",confidence:1,
        originalAddress:text(result.delivery_address)||row.delivery_address,
        township:text(result.township)||row.township,
        coordinateSource:text(result.coordinate_source)||"DATA_ENTRY_MANUAL_BULK_CORRECTION",reviewStatus:"ACCEPTED",
      };
      manualLocationCorrectionsRef.current.set(row.delivery_way_id,locationCandidate);
      const corrected={...row,township:text(result.township)||row.township,delivery_address:text(result.delivery_address)||row.delivery_address};
      return {...corrected,...routingPatch(routeForRow(corrected,tariffOptions),corrected),saved:false,calculation:{},calculationFailed:false,locationStatus:"SYNCED" as const,locationCandidate,message:"Location accepted from the consolidated review workbook and synchronized with Wayplan."};
    });
    await persistDataEntryDrafts(supabase, applyToRows(rows).filter(row=>resultById.has(row.delivery_way_id)));
    setRows((current)=>applyToRows(current));
    setBulkImportDrafts((current)=>Object.fromEntries(Object.entries(current).map(([pickupId,draft])=>[
      pickupId,{...draft,rows:applyToRows(draft.rows)},
    ])));
  }

  async function skipAllLocationReviews(){
    const skippable=consolidatedLocationReviewRows.filter((row)=>
      row.locationCandidate&&validMyanmarCoordinate(row.locationCandidate.longitude,row.locationCandidate.latitude)
    );
    if(!skippable.length){
      setBulkMessage("No review row currently has a valid suggested pin to accept. Retry location sync or use the correction workbook.");
      return;
    }
    if(!window.confirm(`Accept ${skippable.length} currently suggested pin(s) without further visual review? Every decision will be recorded in the audit trail.`)) return;
    setLocationReviewBusy(true);
    setBulkMessage("");
    try{
      const allResults:any[]=[];
      for(let offset=0;offset<skippable.length;offset+=200){
        const batch=skippable.slice(offset,offset+200).map((row)=>({
          delivery_way_id:row.delivery_way_id,pickup_id:row.pickup_id,parcel_sequence:row.parcel_sequence,
          township:row.township,delivery_address:row.delivery_address,
          latitude:row.locationCandidate!.latitude,longitude:row.locationCandidate!.longitude,
          action:"SKIP_REVIEW",reason:"Operator bulk-accepted the suggested pin without further visual map review.",
        }));
        const response=await (supabase as any).rpc("be_delivery_location_review_batch_v23",{p_payload:{
          request_id:requestId("LOCATION_REVIEW_SKIP_ALL"),rows:batch,
        }});
        if(response.error) throw response.error;
        if(!response.data?.ok) throw new Error(response.data?.errors?.[0]?.message||"Bulk location-review skip failed.");
        allResults.push(...(Array.isArray(response.data.rows)?response.data.rows:[]));
      }
      await applyLocationReviewResults(allResults);
      setLocationReloadToken((token)=>token+1);
      const remaining=consolidatedLocationReviewRows.length-allResults.length;
      setBulkMessage(`Accepted and audited ${allResults.length} suggested pin(s) without further review.${remaining>0?` ${remaining} row(s) still need corrected coordinates.`:" All location-review rows are now ready for way generation."}`);
    }catch(error:any){
      setBulkMessage(error?.message||"Unable to skip the location reviews.");
    }finally{
      setLocationReviewBusy(false);
    }
  }

  async function uploadConsolidatedLocationReview(file?:File){
    if(!file||locationReviewBusy) return;
    let appliedCount=0;
    setLocationReviewBusy(true);
    setBulkMessage("");
    try{
      if(!/\.xlsx$/i.test(file.name)) throw new Error("Choose the completed Britium location-review XLSX workbook.");
      const XLSX:any=await import("xlsx");
      const workbook=XLSX.read(await file.arrayBuffer(),{type:"array",cellDates:true,raw:false});
      const sheet=workbook.Sheets["Location Review"]||workbook.Sheets[workbook.SheetNames[0]];
      const imported=XLSX.utils.sheet_to_json<Record<string,unknown>>(sheet,{defval:"",raw:false});
      if(!imported.length) throw new Error("The Location Review sheet contains no rows.");
      const knownRows=new Map([...Object.values(bulkImportDrafts).flatMap((draft)=>draft.rows),...rows].map((row)=>[row.delivery_way_id,row]));
      const payloadRows=parseLocationReviewWorkbook(imported,pickups,knownRows,file.name);
      const deferredRows=payloadRows.filter((row)=>row.action==="DEFER_REVIEW");
      const actionableRows=payloadRows.filter((row)=>row.action!=="DEFER_REVIEW");
      const deferredIds=new Set(deferredRows.map((row)=>row.delivery_way_id));
      const deferPatch=(row:ParcelRow)=>deferredIds.has(row.delivery_way_id)
        ?{...row,locationStatus:"REVIEW_REQUIRED" as const,message:"Location review temporarily deferred. Data Entry save and waybill creation may continue; correct the map pin before Wayplan / dispatch."}
        :row;
      if(deferredRows.length){
        const currentDeferred=[...knownRows.values()]
          .filter((row:any)=>deferredIds.has(row.delivery_way_id))
          .map((row:any)=>deferPatch(row as ParcelRow));
        if(currentDeferred.length) await persistDataEntryDrafts(supabase,currentDeferred);
        setRows((current)=>current.map(deferPatch));
        setBulkImportDrafts((current)=>Object.fromEntries(Object.entries(current).map(([pickupId,draft])=>[
          pickupId,{...draft,rows:draft.rows.map(deferPatch)},
        ])));
        setBulkMessage(`Deferred ${deferredRows.length} location review row(s). No fake coordinates were stored.`);
      }
      const allResults:any[]=[];
      for(let offset=0;offset<actionableRows.length;offset+=200){
        const batch=actionableRows.slice(offset,offset+200);
        const response=await (supabase as any).rpc("be_delivery_location_review_batch_v23",{p_payload:{
          request_id:requestId("LOCATION_REVIEW_XLSX"),source_file_name:file.name,rows:batch,
        }});
        if(response.error) throw response.error;
        if(!response.data?.ok) throw new Error(response.data?.errors?.[0]?.message||`Location review batch ${Math.floor(offset/200)+1} failed.`);
        const completed=Array.isArray(response.data.rows)?response.data.rows:[];
        allResults.push(...completed);
        appliedCount+=completed.length;
        await applyLocationReviewResults(completed);
        setLocationReloadToken((token)=>token+1);
        setBulkMessage(`Applied ${appliedCount}/${actionableRows.length} coordinate correction(s); ${deferredRows.length} review row(s) deferred.`);
      }
      setLocationReloadToken((token)=>token+1);
      setBulkMessage(`Location workbook accepted: ${allResults.length} coordinate correction(s) applied and audited; ${deferredRows.length} row(s) deferred without inventing coordinates. Deferred rows remain pending for later map correction but do not block Data Entry save / waybill creation.`);
    }catch(error:any){
      setBulkMessage(`${appliedCount} correction(s) saved before interruption. ${error?.message||"Unable to apply the location-review workbook."} You can upload the corrected workbook again without repeating the original location review.`);
    }finally{
      setLocationReviewBusy(false);
      if(locationReviewInputRef.current) locationReviewInputRef.current.value="";
    }
  }

  const autoQuoteAttempts=useRef(new Map<string,string>());
  const currentQuoteRow=rows[pageStart];
  const currentQuotePricing=selectedPickup&&currentQuoteRow
    ?rowWithAutomaticCharge(currentQuoteRow,tariffOptions):null;
  const currentQuoteInputs=selectedPickup&&currentQuotePricing&&activeWorkspace&&!loadingRows&&!bulkSaving&&!bulkCalculating&&
    !waybillBusy&&(!currentQuotePricing.importedFromOs||currentQuotePricing.calculationFailed===false)&&
    !currentQuotePricing.checking&&!currentQuotePricing.calculating&&Object.keys(currentQuotePricing.calculation||{}).length===0&&
    readyForAutomaticQuote(currentQuotePricing,selectedPickup,tariffOptions)
    ?JSON.stringify(payload(currentQuotePricing,selectedPickup)):"";
  useEffect(()=>{
    if(!currentQuoteInputs||!currentQuoteRow) return;
    const key=currentQuoteRow.pickup_id+":"+currentQuoteRow.parcel_sequence;
    if(autoQuoteAttempts.current.get(key)===currentQuoteInputs) return;
    const timer=window.setTimeout(()=>{
      autoQuoteAttempts.current.set(key,currentQuoteInputs);
      void rowActionsRef.current.calculateRow(pageStart);
    },450);
    return ()=>window.clearTimeout(timer);
  },[currentQuoteInputs,pageStart]);

  useEffect(()=>{void loadStartup();},[]);
  useEffect(()=>{void loadStaffProgress(progressDate);},[progressDate,selectedPickupId]);
  useEffect(()=>{
    let refreshTimer:number|undefined;
    let evidenceTimer:number|undefined;
    let registrationTimer:number|undefined;
    const scheduleRegistrationRefresh=(event:any)=>{
      scheduleProgressRefresh();
      const changed=event.new?.pickup_id||event.old?.pickup_id;
      if(changed&&changed===selectedPickupId){
        if(evidenceTimer)window.clearTimeout(evidenceTimer);
        evidenceTimer=window.setTimeout(()=>setEvidenceReloadToken(token=>token+1),350);
      }
      if(registrationTimer)window.clearTimeout(registrationTimer);
      registrationTimer=window.setTimeout(()=>{void refreshDailyGrid();},350);
    };
    const scheduleProgressRefresh=()=>{
      if(refreshTimer) window.clearTimeout(refreshTimer);
      refreshTimer=window.setTimeout(()=>{void loadStaffProgress(progressDate);},350);
    };
    const channel=(supabase as any)
      .channel("data-entry-staff-progress-v98")
      .on("postgres_changes",{event:"*",schema:"public",table:"be_pickup_parcel_verifications",filter:`pickup_id=eq.${selectedPickupId}`},()=>{
        if(evidenceTimer) window.clearTimeout(evidenceTimer);
        evidenceTimer=window.setTimeout(()=>setEvidenceReloadToken(token=>token+1),350);
      })
      .on("postgres_changes",{event:"*",schema:"public",table:"be_data_entry_parcel_details"},scheduleRegistrationRefresh)
      .on("postgres_changes",{event:"*",schema:"public",table:"be_data_entry_pending_drafts"},scheduleProgressRefresh)
      .on("postgres_changes",{event:"*",schema:"public",table:"be_portal_pickup_requests"},scheduleProgressRefresh)
      .subscribe();
    return ()=>{
      if(refreshTimer) window.clearTimeout(refreshTimer);
      if(evidenceTimer) window.clearTimeout(evidenceTimer);
      if(registrationTimer) window.clearTimeout(registrationTimer);
      (supabase as any).removeChannel(channel);
    };
  },[progressDate,selectedPickupId,refreshDailyGrid]);
  useEffect(()=>{setPageIndex(0);},[selectedPickupId]);
  useEffect(()=>{
    if(rowsPickupId&&rowsPickupId!==selectedPickupId){
      const unsaved=rows.filter(parcel=>parcel.pickup_id===rowsPickupId&&!parcel.saved);
      if(unsaved.length)retainedRowsByPickup.current.set(rowsPickupId,unsaved);
      else retainedRowsByPickup.current.delete(rowsPickupId);
    }
    if(bulkUploadSelected){workspaceLoadRevision.current++;setRows([]);setRowsPickupId("");setGroupingPickupState(null);setLoadingRows(false);setWorkspaceLoadFailure(null);return;}
    const draft=bulkImportDrafts[selectedPickupId];
    if(draft&&rowsPickupId!==selectedPickupId){
      setTierAccess(draft.tierAccess);
      setRows(draft.rows);
      setRowsPickupId(draft.pickupId);
      setLoadingRows(false);
    }
    const target=gridTargetRef.current?.pickup_id===selectedPickupId?gridTargetRef.current??undefined:undefined;
    if(!target)gridTargetRef.current=null;
    if(selectedPickup){
      const retained=retainedRowsByPickup.current.get(selectedPickupId);
      void loadPickupRows(selectedPickup,rowsPickupId===selectedPickupId,target,retained,()=>{
        if(gridTargetRef.current===target)gridTargetRef.current=null;
        retainedRowsByPickup.current.delete(selectedPickupId);
      });
    }
    else {workspaceLoadRevision.current++;setRows([]);setRowsPickupId("");setGroupingPickupState(null);setLoadingRows(false);setWorkspaceLoadFailure(null);}
    return ()=>{workspaceLoadRevision.current++;};
  },[selectedPickupId,evidenceReloadToken]);
  useEffect(()=>{
    if(!rowsPickupId||rowsPickupId!==selectedPickupId) return;
    setBulkImportDrafts((current)=>{
      const draft=current[rowsPickupId];
      if(!draft||draft.rows===rows) return current;
      return {...current,[rowsPickupId]:{...draft,rows}};
    });
  },[rows,rowsPickupId,selectedPickupId]);

  if(loading) return <div className="flex min-h-[70vh] items-center justify-center bg-[#061524] text-[#eef8ff]"><Loader2 className="mr-3 animate-spin text-[#f6b84b]"/>Loading Financial V2…</div>;

  const photoApprovalBlocked=waybillMessageKind==="ERROR"
    && /Photo approval required/i.test(waybillMessage)
    && pendingPhotoWaiverRows.length>0;

  const registrationExportPanel=(
          <div data-data-entry-registration-export-v12-9="true" className="mt-4 rounded-xl border border-[#3aa7de]/30 bg-[#071b2b] p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="text-[10px] font-black uppercase tracking-[0.16em] text-[#64c8ff]">Data Entry Registration Download</div>
                <div className="mt-1 text-[12px] font-bold text-[#eef8ff]">Download registration records by timeline</div>
                <div className="mt-1 text-[10px] text-[#7aa7c6]">Timeline uses Data Entry Saved Time. Export follows the signed-in account's existing Data Entry permissions.</div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={()=>applyDownloadRange("TODAY")} className="rounded-lg border border-[#1a3a5c] bg-[#12314a] px-3 py-2 text-[10px] font-black text-[#8fd3ff]">TODAY</button>
                <button type="button" onClick={()=>applyDownloadRange("LAST_24_HOURS")} className="rounded-lg border border-[#1a3a5c] bg-[#12314a] px-3 py-2 text-[10px] font-black text-[#8fd3ff]">LAST 24 HOURS</button>
                <button type="button" onClick={()=>applyDownloadRange("THIS_WEEK")} className="rounded-lg border border-[#1a3a5c] bg-[#12314a] px-3 py-2 text-[10px] font-black text-[#8fd3ff]">THIS WEEK</button>
                <button type="button" onClick={()=>applyDownloadRange("THIS_MONTH")} className="rounded-lg border border-[#1a3a5c] bg-[#12314a] px-3 py-2 text-[10px] font-black text-[#8fd3ff]">THIS MONTH</button>
                <button type="button" onClick={()=>applyDownloadRange("ALL")} className="rounded-lg border border-[#1a3a5c] bg-[#12314a] px-3 py-2 text-[10px] font-black text-[#8fd3ff]">ALL TIME</button>
              </div>
            </div>

            <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-[1fr_1fr_1fr_auto]">
              <Field label="From date & time (Myanmar)">
                <input type="datetime-local" className={inputClass} value={downloadFrom} onChange={(e)=>setDownloadFrom(e.target.value)}/>
              </Field>
              <Field label="Through date & time (Myanmar)">
                <input type="datetime-local" className={inputClass} value={downloadTo} onChange={(e)=>setDownloadTo(e.target.value)}/>
              </Field>
              <Field label="Registration scope">
                <select className={inputClass} value={downloadScope} onChange={(e)=>setDownloadScope(e.target.value as "ALL"|"CURRENT_PICKUP")}>
                  <option value="ALL">All accessible registration records</option>
                  <option value="CURRENT_PICKUP">Current pickup only</option>
                </select>
              </Field>
              <div className="flex items-end">
                <button type="button" onClick={()=>void downloadDataEntryRegistration()} disabled={downloadBusy} className="w-full rounded-lg bg-[#21c7e8] px-4 py-2.5 text-[11px] font-black text-[#04111d] disabled:opacity-50 xl:w-auto">
                  {downloadBusy?"PREPARING...":"DOWNLOAD REGISTRATION EXCEL"}
                </button>
              </div>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" onClick={()=>void downloadDataEntryRegistration("csv")} disabled={downloadBusy} className="rounded-lg border border-[#1a3a5c] bg-[#12314a] px-3 py-2 text-[10px] font-black text-[#8fd3ff] disabled:opacity-50">DOWNLOAD REGISTRATION CSV</button>
              <button type="button" onClick={()=>void downloadRegistrationDrafts("xlsx")} disabled={downloadBusy||!selectedPickup||!activeWorkspace||loadingRows||bulkSaving} className="rounded-lg border border-[#1a3a5c] bg-[#12314a] px-3 py-2 text-[10px] font-black text-[#8fd3ff] disabled:opacity-50">DOWNLOAD PICKUP DRAFTS · XLSX</button>
              <button type="button" onClick={()=>void downloadRegistrationDrafts("csv")} disabled={downloadBusy||!selectedPickup||!activeWorkspace||loadingRows||bulkSaving} className="rounded-lg border border-[#1a3a5c] bg-[#12314a] px-3 py-2 text-[10px] font-black text-[#8fd3ff] disabled:opacity-50">DOWNLOAD PICKUP DRAFTS · CSV</button>
            </div>
            {downloadMessage?<div className="mt-3 rounded-lg border border-[#1a3a5c] bg-[#0b2236] px-3 py-2 text-[11px] text-[#8fd3ff]">{downloadMessage}</div>:null}
          </div>
  );

  const workspace=(
    <div data-data-entry-split-workspace-v82="true" data-data-entry-reference-layout="true" className="min-w-0">
      <div className={`grid min-w-0 gap-2 ${mapFocusMode ? "grid-cols-1" : fullRegistration?"lg:grid-cols-[minmax(450px,42%)_minmax(0,58%)]":"lg:h-[calc(100vh-220px)] lg:min-h-[610px] lg:grid-cols-[minmax(430px,43%)_minmax(0,57%)]"}`}>
        {loadingRows || gridOpening ? <div role="status" className="rounded-2xl border border-[#1a3a5c] bg-[#0b2236] p-10 text-center"><Loader2 className="mr-3 inline animate-spin text-[#f6b84b]"/>Loading pickup proof rows…</div> :
        pickupWorkspaceError ? <section role="alert" className="rounded-xl border border-amber-400/50 bg-[#0b2236] p-5 text-sm text-amber-100">
          <h3 className="text-base font-black">Pickup workspace could not be loaded</h3>
          <p className="mt-2">{selectedPickupId} · {pickupProgressLabel} registered (last known pickup count). Existing registrations and drafts are protected.</p>
          <p className="mt-2 break-words text-xs text-slate-300">{pickupWorkspaceError.slice(0,350)}</p>
          <button type="button" onClick={retryPickupWorkspace} disabled={gridSwitchBusy} className="mt-4 rounded-lg bg-[#21c7e8] px-4 py-2 font-black text-[#04111d] disabled:opacity-50"><RefreshCw size={14} className="mr-2 inline"/>Retry pickup workspace</button>
        </section> :
        activeWorkspace && rows.length ? <aside className={mapFocusMode ? "min-w-0" : "min-w-0 lg:min-h-0 lg:overflow-y-auto lg:pr-1"}>
          <div className="mb-3 rounded-2xl border border-[#f6b84b]/35 bg-[#0b2236] p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="text-[10px] font-black uppercase tracking-[0.18em] text-[#f6b84b]">Process Waybill · Recycled Data Entry</div>
                <div className="mt-1 text-[11px] text-[#8db4ce]">Use Save to persist changes made in the form or in the selected grid row.</div>
              </div>
              <div className="rounded-lg border border-cyan-300/30 bg-[#061524] px-3 py-2 text-[10px] font-black text-cyan-100">
                {pageStart+1} / {rows.length}
              </div>
            </div>
            <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-[1fr_auto_auto]">
              <select
                aria-label="Select parcel to edit"
                className={inputClass}
                value={pageStart}
                onChange={(event)=>setPageIndex(Number(event.target.value)||0)}
              >
                {rows.map((row,index)=><option key={row.pickup_id+":"+row.parcel_sequence} value={index}>
                  {row.delivery_way_id||canonicalWayId(row.pickup_id,row.parcel_sequence)} · {groupingStatusLabel(row)}
                </option>)}
              </select>
              <button type="button" disabled={pageStart===0} onClick={()=>setPageIndex(Math.max(0,pageStart-1))} className="rounded-lg border border-[#31506a] bg-[#12314a] px-3 py-2 text-[10px] font-black text-[#bfe8ff] disabled:opacity-40">PREVIOUS</button>
              <button type="button" disabled={pageStart+1>=rows.length} onClick={()=>setPageIndex(pageStart+1)} className="rounded-lg bg-[#21c7e8] px-3 py-2 text-[10px] font-black text-[#04111d] disabled:opacity-40">NEXT</button>
            </div>
          </div>

          {rows.filter(r=>r.warehouseHeld).length>0?<div className="mb-3 rounded-xl border border-amber-400/50 bg-amber-950/40 p-3 text-xs text-amber-100"><strong>{rows.filter(r=>r.warehouseHeld).length} warehouse-held Way(s)</strong> · Already received. Normal Save All excludes these exact slots. Select a held Way to submit verified evidence; other parcels can be registered normally.</div>:null}
          {rows.slice(pageStart,pageStart+1).map((row)=>row.warehouseHeld?<section key={row.delivery_way_id} aria-label="Warehouse-held recovery review" className="space-y-3 rounded-xl border border-amber-400/60 bg-[#0b2236] p-4">
              <h3 className="text-base font-black text-amber-300">Warehouse-held recovery · {row.delivery_way_id}</h3>
              <p className="text-xs text-slate-300">Physically received. This exact ID is reserved; do not register a replacement. Dispatch and settlement remain blocked until authorized review.</p>
              <p className="text-xs text-amber-100">Hold reason: {row.warehouseHoldReason}</p>
              <p className="text-xs text-slate-300">ဂိုဒေါင်တွင် လက်ခံပြီးသော Way ဖြစ်ပါသည်။ Way ID အသစ် ထပ်မထုတ်ပါနှင့်။ မှန်ကန်သော အထောက်အထားများဖြင့် စစ်ဆေးပေးရန် တင်ပြပါ။</p>
              {row.warehouseLatestReview?<div className="rounded border border-cyan-400/30 p-2 text-xs text-cyan-100">Latest submitted evidence (not approved): {row.warehouseLatestReview}</div>:null}
              <label className="block text-xs font-bold">Verified supporting evidence or correction reference<textarea className={inputClass+" mt-1 min-h-24"} maxLength={2000} value={heldReviewNotes[row.delivery_way_id]||""} onChange={e=>setHeldReviewNotes(old=>({...old,[row.delivery_way_id]:e.target.value}))} placeholder="Enter the verified source/pickup/recipient or COD evidence and document reference. Do not estimate missing amounts."/></label>
              <button type="button" className="rounded bg-amber-400 px-3 py-2 text-xs font-black text-black disabled:opacity-50" disabled={heldReviewBusy||(heldReviewNotes[row.delivery_way_id]||"").trim().length<10} onClick={()=>void submitHeldSlotReview(row)}>{heldReviewBusy?"Submitting…":"Submit for recovery review"}</button>
              {heldReviewMessage?<p role="status" className="text-xs text-cyan-100">{heldReviewMessage}</p>:null}
              <button type="button" disabled={!rows.some(r=>!r.warehouseHeld&&!r.saved)} onClick={()=>{const idx=rows.findIndex(r=>!r.warehouseHeld&&!r.saved);if(idx>=0)setPageIndex(idx);}} className="ml-2 rounded border border-cyan-400/40 px-3 py-2 text-xs text-cyan-100 disabled:opacity-40">Open next ordinary pending parcel</button>
            </section>:<ParcelEditor
            photoRequired={photoRequired}
            key={row.pickup_id+":"+row.parcel_sequence}
            row={row}
            consolidatedPickup={!!selectedPickup && isConsolidatedBulkPickup(selectedPickup)}
            selectedPaymentType={selectedPickup?.payment_type || "COD"}
            index={pageStart}
            updateRow={updateRow}
            calculate={calculateEditorRow}
            save={saveEditorRow}
            saveAndNext={saveAndNextEditorRow}
            saveDraft={saveDraftEditorRow}
            validateInput={validateEditorRow}
            skip={skipEditorRow}
            busy={bulkSaving||locationReviewBusy||waybillBusy||groupingBusy||groupingLocked(row)}
            reviewPhoto={reviewEditorPhoto}
            togglePhotoWaiver={toggleEditorPhotoWaiver}
            deleteRegistration={deleteEditorRegistration}
            lookupPhoneHistory={lookupPhoneHistory}
            tariffOptions={tariffOptions}
            providerOptions={providerOptions}
            handoffOptions={handoffOptions}
            handoffError={handoffError}
            streets={streets}
            tierAccess={tierAccess}
            locationReloadToken={locationReloadToken}
            fullMode={fullRegistration}
            onMapFocusChange={setMapFocusMode}
          />)}
        </aside> : <div className="rounded-2xl border border-dashed border-[#31506a] bg-[#0b2236] p-10 text-center text-sm text-[#8db4ce]">Select a registration, choose a pickup, or upload a batch to start Data Entry.</div>}

{mapFocusMode ? (
        <div className="hidden" aria-hidden="true" />
      ) : (
        <section className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-xl border border-[#1a3a5c] bg-[#0b2236]">
          <div className="border-b border-[#1a3a5c] bg-[#102741] p-3">
            {supplementRows&&supplementRows.length>0?<details className="mb-3 rounded-lg border border-amber-500/40 bg-[#071c2c] p-3" open>
              <summary className="cursor-pointer font-black text-xs text-amber-300">Management-approved exact-ID recovery · 31 Dec stocktake</summary>
              <p className="mt-2 text-xs text-slate-300">{supplementRows.filter(r=>["REGISTERED_AND_RECEIVED","ALREADY_RECEIVED"].includes(r.status)).length}/{supplementRows.length} formally received · {supplementRows.filter(r=>r.status==="VERIFIED_ROLLBACK").length} verified for commit. Existing parcel and finance records remain protected.</p>
              <div className="my-2 flex flex-wrap gap-2"><button type="button" className="rounded border border-cyan-500 px-3 py-2 text-xs font-bold text-cyan-100 disabled:opacity-40" disabled={supplementBusy||supplementRows.every(r=>["REGISTERED_AND_RECEIVED","ALREADY_RECEIVED"].includes(r.status))} onClick={()=>void runManifestSupplement(true)}>Validate exact IDs (rollback)</button>
                <button type="button" className="rounded bg-emerald-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-40" disabled={supplementBusy||!supplementRows.some(r=>r.status==="VERIFIED_ROLLBACK")} onClick={()=>void runManifestSupplement(false)}>Register &amp; receive verified Ways</button></div>
              {supplementMessage?<p role="status" className="text-xs text-cyan-200">{supplementMessage}</p>:null}
              <div className="max-h-48 overflow-auto text-xs">{supplementRows.map(r=><div key={r.way_id} className="border-t border-slate-700 py-1"><span className="font-bold text-amber-100">{r.way_id}</span> · {r.status}{r.reason?" — "+r.reason:""}</div>)}</div>
            </details>:null}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-[10px] font-black uppercase tracking-[0.18em] text-[#f6b84b]">{fullRegistration?"REGISTERED DATA / စာရင်းသွင်းပြီး":"Registration Grid"}</div>
                <div className="mt-1 text-[11px] text-[#8db4ce]">Day {dailyGridDate} · All merchants registered: {registeredRowCount} {uniqueDailyHeld.length>0?<>· {canonicalRegisteredCount} finalized · {uniqueDailyHeld.length} warehouse-held (dispatch/settlement blocked) </>:null}· Selected pickup: {pickupProgressLabel}{pickupProgressStatus}</div>
              </div>
              <div className="text-[9px] italic text-[#7aa7c6]">Open a finalized Way ID to edit it, or a held Way ID with a matching pickup to submit verified recovery evidence.</div>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-white"><label htmlFor="all-merchant-grid-date">Registration day (Myanmar)</label><input id="all-merchant-grid-date" type="date" className="rounded border border-[#31506a] bg-white px-2 py-1 text-black" value={dailyGridDate} onChange={e=>setDailyGridDate(e.target.value)}/><button type="button" onClick={()=>{void refreshDailyGrid();setEvidenceReloadToken(token=>token+1);}} className="rounded border border-cyan-400/40 px-3 py-1 text-cyan-100">Refresh all merchants</button>{dailyGridBusy?<span>Loading…</span>:null}{dailyGridError?<span className="text-rose-300">{dailyGridError}</span>:null}</div>
            {!fullRegistration?<div className="mt-3 flex flex-wrap items-center gap-2">
              <input className={`${inputClass} min-w-[220px] flex-1`} value={gridSearch} onChange={(event)=>setGridSearch(event.target.value)} placeholder="Search Way ID, recipient, phone, township, address…"/>
              {(["ALL","REGISTERED","PENDING"] as const).map((filter)=><button key={filter} type="button" onClick={()=>setGridFilter(filter)} className={`rounded-lg border px-3 py-2 text-[10px] font-black ${gridFilter===filter?"border-[#f6b84b] bg-[#f6b84b]/15 text-[#ffd36f]":"border-[#31506a] bg-[#071b2b] text-[#9cc2d9]"}`}>{filter}{filter==="REGISTERED"?` (${registeredRowCount})`:filter==="PENDING"?(activeWorkspace&&!loadingRows?` (${rows.filter(row=>!row.saved&&!row.warehouseHeld).length})`:" (loading unavailable)"):""}</button>)}
            </div>:null}
          </div>

          <div className="min-h-[350px] flex-1 overflow-auto bg-[#f7f8fa] lg:min-h-0">
            <table data-registration-grid-v137="true" className="w-full min-w-[1450px] border-collapse text-[11px] text-slate-800">
              <thead className="sticky top-0 z-20 bg-[#fbbf24] text-left text-[#06101e]">
                <tr>
                  <th className="px-3 py-3">SR.</th>
                  <th className="px-3 py-3">WAY ID</th>
                  <th className="px-3 py-3">MERCHANT</th>
                  <th className="px-3 py-3">RECIPIENT</th>
                  <th className="px-3 py-3">PHONE</th>
                  <th className="px-3 py-3">TOWNSHIP</th>
                  <th className="px-3 py-3">ADDRESS</th>
                  <th className="px-3 py-3 text-right">ITEM PRICE</th>
                  <th className="px-3 py-3 text-right">DELI (OS)</th>
                  <th className="px-3 py-3 text-right">WEIGHT</th>
                  {!fullRegistration?<><th className="px-3 py-3 text-right">SURCHARGE</th><th className="px-3 py-3 text-right">FINAL COD</th><th className="px-3 py-3">STATUS</th><th className="px-3 py-3">ACTION</th></>:null}
                </tr>
              </thead>
              <tbody>
                {registrationGridRows.map(({row,index})=>{
                  const selected=index>=0&&index===pageStart;
                  const editable=selected&&!row.warehouseHeld&&!row.waybillPublished&&!row.skipped&&!groupingLocked(row);
                  const wayId=row.delivery_way_id||canonicalWayId(row.pickup_id,row.parcel_sequence);
                  const surcharge=num(row.cbm_surcharge)+num(row.other_surcharge)+num(row.calculation?.weight_surcharge);
                  const finalCod=expectedCollectionPreview(row.amount_entry_type,row.merchant_stated_total_amount,row.calculation?.cod_amount);
                  const status=row.warehouseHeld?"WAREHOUSE-HELD · RECEIVED":groupingStatusLabel(row);
                  return <tr
                    key={row.warehouseHeld?"held:"+wayId:row.pickup_id+":"+row.parcel_sequence}
                    onClick={row.warehouseHeld&&!row.pickup_id?undefined:()=>void openRegistrationRow(row,index)}
                    className={`border-b border-slate-200 ${row.warehouseHeld?"bg-amber-50":selected?"bg-sky-100":row.saved?"bg-emerald-50":"bg-white hover:bg-slate-50"}`}
                  >
                    <td className="px-3 py-2 font-black text-slate-500">{row.warehouseHeld?row.warehouseSourceSerial:row.parcel_sequence}</td>
                    <td className="whitespace-nowrap px-3 py-2 font-black text-sky-800">
                      {row.warehouseHeld?<>{row.pickup_id?<button type="button" className="hover:underline" disabled={gridSwitchBusy} onClick={event=>{event.stopPropagation();void openRegistrationRow(row,index);}}>{wayId}</button>:<span>{wayId}</span>}<span className="ml-2 rounded border border-amber-400 bg-amber-100 px-1.5 py-0.5 text-[9px] font-black text-amber-900" title={row.warehouseHoldReason}>HELD · RECEIVED</span></>:<button type="button" aria-current={selected?"true":undefined} disabled={gridSwitchBusy}
                        onClick={event=>{event.stopPropagation();void openRegistrationRow(row,index);}} className="hover:underline disabled:opacity-60">{wayId}</button>}
                    </td>
                    <td className="max-w-[160px] truncate px-3 py-2">{row.sourceMerchantName||(index>=0?(selectedPickup?.merchant_id||selectedPickup?.merchant_name):"")||"—"}</td>
                    <td className="max-w-[160px] truncate px-3 py-2 font-semibold">{editable?
                      <label onClick={event=>event.stopPropagation()}><span className="sr-only">Grid recipient name</span>
                        <BufferedDataEntryInput className="w-full rounded border border-sky-300 bg-white px-2 py-1" value={row.recipient_name}
                          disabled={gridSwitchBusy} onCommit={value=>updateRow(index,{recipient_name:value})}/>
                      </label>:row.recipient_name||"—"}</td>
                    <td className="whitespace-nowrap px-3 py-2">{editable?
                      <label onClick={event=>event.stopPropagation()}><span className="sr-only">Grid recipient phone</span>
                        <BufferedDataEntryInput className="w-full rounded border border-sky-300 bg-white px-2 py-1" value={row.recipient_phone}
                          disabled={gridSwitchBusy} onCommit={value=>{
                            updateRow(index,{recipient_phone:value,historyLookupStatus:"CHECKING",historyMatchCount:0,historyMatchWayId:""});
                            void lookupPhoneHistory(index,value);
                          }}/>
                      </label>:row.recipient_phone||"—"}</td>
                    <td className="max-w-[150px] truncate px-3 py-2">{row.township||"—"}</td>
                    <td className="max-w-[280px] truncate px-3 py-2" title={row.delivery_address}>{row.delivery_address||"—"}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-right">{money(row.item_price)}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-right">{money(row.delivery_charges)}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-right">{row.weight_kg===""?"—":Number(row.weight_kg).toLocaleString("en-US")}</td>
                    {!fullRegistration?<><td className="whitespace-nowrap px-3 py-2 text-right">{row.warehouseHeld?money(row.warehouseSourceSurcharge):surcharge?money(surcharge):"—"}</td><td className="whitespace-nowrap px-3 py-2 text-right font-black text-slate-900">{row.warehouseHeld?money(row.calculation?.cod_amount):money(finalCod)}</td><td className="px-3 py-2"><span className={`rounded-full border px-2 py-1 text-[9px] font-black ${row.warehouseHeld?"border-amber-300 bg-amber-100 text-amber-800":row.saved?"border-emerald-300 bg-emerald-100 text-emerald-800":row.skipped?"border-amber-300 bg-amber-100 text-amber-800":"border-slate-300 bg-slate-100 text-slate-700"}`}>{status}</span></td><td className="px-3 py-2">{row.warehouseHeld?<span className="text-[10px] font-semibold text-amber-900" title={row.warehouseHoldReason}>{row.warehouseHoldReason||"Reconciliation required"}</span>:<button type="button" onClick={event=>{event.stopPropagation();void openRegistrationRow(row,index);}} disabled={gridSwitchBusy} className="rounded-lg border border-sky-300 bg-sky-50 px-3 py-1.5 font-black text-sky-800">{selected?(row.waybillPublished?"VIEWING":"EDITING"):"OPEN IN FORM"}</button>}</td></>:null}
                  </tr>;
                })}
                {!registrationGridRows.length?<tr><td colSpan={fullRegistration?10:14} className="px-4 py-10 text-center text-sm font-semibold text-slate-500">No registration rows match the current search/filter.</td></tr>:null}
              </tbody>
            </table>
          </div>
        </section>
      )}
      </div>
    </div>
  );

  return (
    <div data-financial-v2-preserved-workflows="true" onPointerDownCapture={keepAddressActionTarget} className="min-h-[calc(100vh-100px)] bg-[#06101e] px-2 py-2 text-[#eef8ff]">
      <div className="mx-auto max-w-none space-y-2">
        <header data-financial-v2-command-bar="true" className="sticky top-0 z-30 flex min-h-16 flex-wrap items-center justify-between gap-2 rounded-xl border border-[#1a3a5c] bg-[#0a192f] px-3 py-2 shadow-xl">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#fbbf24] text-xs font-black text-[#06101e]">BE</span>
            <div className="mr-2 min-w-0"><div className="text-[10px] font-black tracking-wide text-[#fbbf24]">FINANCIAL V2 <span className="ml-1 rounded bg-emerald-500/20 px-1 text-emerald-300">{mutationMode==="ACTIVE"?"ACTIVE":"SHADOW"}</span></div><div className="max-w-44 truncate text-[10px] font-bold">Pickup စာရင်းသွင်းခြင်းနှင့် ငွေရှင်းတမ်း</div></div>
            <nav role="tablist" aria-label="Data Entry workspace tabs" className="flex max-w-full gap-1 overflow-x-auto rounded-lg border border-slate-700 bg-[#06101e] p-1">
              {([{key:"ENTRY",label:"Parcel Registration"},{key:"STAFF_PROGRESS",label:"Staff Progress"},{key:"RECONCILIATION",label:"Reconciliation"},{key:"DATA_TOOLS",label:"Data Tools"},{key:"PHOTOS",label:"Parcel Photos"}] as const).map(t=><button key={t.key} type="button" role="tab" aria-selected={dataEntryTab===t.key} className={`shrink-0 rounded-md px-2.5 py-2 text-[11px] font-extrabold ${dataEntryTab===t.key?"bg-[#fbbf24] text-[#06101e]":"text-slate-300 hover:bg-[#112240]"}`} onClick={()=>{setDataEntryTab(t.key);setToolDrawer(null);if(t.key==="STAFF_PROGRESS")void loadStaffProgress(progressDate);}}>{t.label}</button>)}
            </nav>
          </div>
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <button type="button" onClick={openExcelUpload} className="inline-flex items-center gap-2 rounded-lg bg-[#fbbf24] px-4 py-2.5 text-[11px] font-black text-[#06101e]"><Upload size={14}/>Upload Excel</button>
            <button type="button" data-bulk-template-shortcut="true" onClick={downloadBulkExcelTemplate} className="inline-flex items-center gap-2 rounded-lg border border-cyan-300/60 bg-cyan-400 px-3 py-2.5 text-[11px] font-black text-[#04111d] hover:bg-cyan-300"><Download size={14}/>Download Bulk Excel Template</button>
            <span className="hidden max-w-52 truncate rounded-lg bg-[#06101e] px-2 py-2 text-[10px] font-bold text-amber-300 lg:block">{selectedPickupId||"No pickup selected"} · {pickupProgressLabel}{pickupProgressStatus}</span>
            <button type="button" className="rounded-lg border border-slate-600 bg-[#112240] px-2.5 py-2 text-[11px] font-bold text-amber-300" onClick={()=>setToolDrawer("CONTRACT")}>Contract &amp; Qty</button>
            <button type="button" className="rounded-lg border border-slate-600 bg-[#112240] px-2.5 py-2 text-[11px] font-bold text-sky-300" onClick={()=>setToolDrawer("BATCH")}>Batch &amp; Excel</button>
            <button type="button" data-registration-export-shortcut="true" className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-400 px-3 py-2 text-[11px] font-black text-[#04111d] hover:bg-cyan-300" onClick={()=>setToolDrawer("EXPORT")}><Download size={14}/>Download Registration Excel</button>
            <button type="button" data-address-action className="rounded-lg border border-emerald-500/50 bg-emerald-500/10 px-2.5 py-2 text-[11px] font-black text-emerald-300 disabled:opacity-40" disabled={!activeWorkspace||!rows.length||loadingRows||gridOpening||bulkCalculating||bulkSaving||waybillBusy} onClick={()=>void calculateAll()}><Calculator size={13} className="mr-1 inline"/>Calc All</button>
            <button type="button" data-address-action className="rounded-lg bg-emerald-500 px-3 py-2 text-[11px] font-black text-[#06101e] disabled:opacity-40" disabled={!activeWorkspace||!rows.length||loadingRows||gridOpening||bulkSaving||bulkCalculating||waybillBusy} onClick={()=>void saveAll()}><Save size={13} className="mr-1 inline"/>Save All</button>
          </div>
        </header>

        <PickupPhotoPolicyControl onRuleChange={setPhotoRequired}/>

        {message?<div className="rounded-xl border border-[#ff6b6b]/35 bg-[#3a1e28] p-3 text-[12px] text-[#ff9aa2]"><AlertTriangle size={15} className="mr-2 inline"/>{message}</div>:null}

        {waybillMessage?
          <div role={waybillMessageKind==="ERROR"?"alert":"status"} className={`rounded-xl border p-3 text-[12px] font-semibold ${waybillMessageKind==="ERROR"?"border-rose-300/60 bg-rose-950/70 text-rose-100":"border-emerald-300/60 bg-emerald-950/60 text-emerald-100"}`}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                {waybillMessageKind==="ERROR"?<AlertTriangle size={15} className="mr-2 inline"/>:null}{waybillMessage}
              </div>
              {photoApprovalBlocked?
                <button
                  type="button"
                  onClick={()=>void skipPhotoReviewAll()}
                  disabled={!activeWorkspace||loadingRows||gridOpening||!pendingPhotoWaiverRows.length||bulkCalculating||bulkSaving||waybillBusy}
                  className="rounded-lg border border-orange-200/70 bg-orange-400 px-3 py-2 text-[10px] font-black text-[#2b1600] disabled:opacity-50"
                >
                  SKIP PHOTO REVIEW WITH REASON FOR ALL ({pendingPhotoWaiverRows.length})
                </button>
              :null}
            </div>
          </div>
        :null}

        
        {dataEntryTab==="PHOTOS" && <div role="tabpanel" aria-label="Parcel Photos"><ParcelPhotoGallery /></div>}
        {dataEntryTab==="RECONCILIATION"?<section role="tabpanel" aria-label="Pickup Reconciliation" className="mx-auto max-w-6xl space-y-4 rounded-xl border border-[#1a3a5c] bg-[#0a192f] p-4">
          <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-lg font-black">Pickup Reconciliation &amp; Cash Settlement</h2><p className="text-xs text-slate-400">Operational readiness based on current loaded pickup. Financial confirmation remains backend-authoritative.</p></div><button className="rounded-lg bg-[#fbbf24] px-3 py-2 text-xs font-black text-[#06101e]" onClick={()=>setDataEntryTab("ENTRY")}>Back to Parcel Registration</button></div>
          <div className="grid gap-3 sm:grid-cols-3"><div className={serverClass}>Registered parcels <b className="block text-2xl text-emerald-300">{pickupProgressLabel}{pickupProgressStatus}</b></div><div className={serverClass}>Unresolved / pending <b className="block text-2xl text-amber-300">{activeWorkspace&&!loadingRows?rows.filter(r=>!r.saved).length:"—"}</b></div><div className={serverClass}>Location review <b className="block text-2xl text-sky-300">{consolidatedLocationReviewRows.length}</b></div></div>
          <div className="flex flex-wrap gap-2"><button className="rounded-lg border border-sky-500 px-4 py-2 text-xs" onClick={()=>setToolDrawer("BATCH")}>Open location &amp; reconciliation tools</button><button className="rounded-lg border border-slate-600 px-4 py-2 text-xs" onClick={()=>void loadStaffProgress(progressDate)}>Refresh staff audit</button></div>
        </section>:null}
        {dataEntryTab==="DATA_TOOLS"?<section role="tabpanel" aria-label="Data tools and audit" className="mx-auto max-w-6xl space-y-4 rounded-xl border border-[#1a3a5c] bg-[#0a192f] p-4">
          <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-lg font-black">System Data Tools &amp; Audit Logs</h2><p className="text-xs text-slate-400">Existing controlled Excel exports, location review, waybill creation, and registration authorization.</p></div><button className="rounded-lg bg-[#fbbf24] px-3 py-2 text-xs font-black text-[#06101e]" onClick={()=>setDataEntryTab("ENTRY")}>Back to Parcel Registration</button></div>
          <div className="grid gap-3 sm:grid-cols-2"><button className="rounded-xl border border-sky-500/50 bg-[#112240] p-5 text-left text-sm font-black" onClick={()=>setToolDrawer("BATCH")}>Batch &amp; Excel <span className="mt-2 block text-xs font-normal text-slate-300">Location review · Waybill generation · Registration export</span></button><button className="rounded-xl border border-amber-500/50 bg-[#112240] p-5 text-left text-sm font-black" onClick={()=>setToolDrawer("CONTRACT")}>Contract &amp; Quantity <span className="mt-2 block text-xs font-normal text-slate-300">Approved corporate tariffs · Merchant quantity changes</span></button>
          <button type="button" data-registration-export-tools="true" className="rounded-xl border border-cyan-300/50 bg-cyan-400/10 p-5 text-left text-sm font-black text-cyan-200" onClick={()=>setToolDrawer("EXPORT")}>Download Data Entry Registration Excel <span className="mt-2 block text-xs font-normal text-slate-300">Date and time range · Today / Week / Month · All accessible or current pickup</span></button></div>
        </section>:null}
        {dataEntryTab==="STAFF_PROGRESS"?<div role="tabpanel" aria-label="Data Entry Staff Progress">
          <div data-data-entry-staff-progress-v96="true" className="mt-4 rounded-xl border border-cyan-300/30 bg-[#071b2b] p-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <div className="text-[10px] font-black uppercase tracking-[0.16em] text-cyan-200">Data Entry Staff Progress / စာရင်းသွင်းသူများ၏ လုပ်ဆောင်ပြီးမှု</div>
                <div className="mt-1 text-[11px] text-[#8db4ce]">See which merchant/pickup is already being handled, who saved the rows, what is still in draft, and what remains. The selected pickup is always included even if its original pickup date is earlier.</div>
              </div>
              <div className="flex flex-wrap items-end gap-2">
                <Field label="Work activity date">
                  <input type="date" className={inputClass} value={progressDate} onChange={(event)=>setProgressDate(event.target.value)}/>
                </Field>
                <button type="button" onClick={()=>void loadStaffProgress(progressDate)} disabled={staffProgressLoading} className="inline-flex items-center gap-2 rounded-lg border border-cyan-300/40 bg-cyan-400/10 px-3 py-2 text-[10px] font-black text-cyan-100 disabled:opacity-40">
                  {staffProgressLoading?<Loader2 size={13} className="animate-spin"/>:<RefreshCw size={13}/>} REFRESH TEAM PROGRESS
                </button>
              </div>
            </div>
            {staffProgressMessage?<div className="mt-3 rounded-lg border border-rose-300/35 bg-rose-500/10 px-3 py-2 text-[10px] font-semibold text-rose-100">{staffProgressMessage}</div>:null}
            <div className="mt-3 grid grid-cols-2 gap-2 md:grid-cols-8">
              <div className={serverClass}>Pickups: <b>{Number(staffProgress.summary?.pickups||0)}</b></div>
              <div className={serverClass}>Merchants: <b>{Number(staffProgress.summary?.merchants||0)}</b></div>
              <div className={serverClass}>Expected: <b>{Number(staffProgress.summary?.expected||0)}</b></div>
              <div className={serverClass}>Drafts: <b className="text-amber-100">{Number(staffProgress.summary?.drafts||0)}</b></div>
              <div className={serverClass}>Registered: <b className="text-emerald-200">{Number(staffProgress.summary?.registered||0)}</b></div>
              <div className={serverClass}>Remaining: <b className={Number(staffProgress.summary?.remaining||0)?"text-amber-200":"text-emerald-200"}>{Number(staffProgress.summary?.remaining||0)}</b></div>
              <div className={serverClass}>In progress: <b>{Number(staffProgress.summary?.in_progress_pickups||0)}</b></div>
              <div className={serverClass}>Completed: <b className="text-emerald-200">{Number(staffProgress.summary?.completed_pickups||0)}</b></div>
            </div>
            <div className="mt-4">
              <div className="mb-2 text-[10px] font-black uppercase tracking-[0.15em] text-[#8fd3ff]">Data Entry staff / စာရင်းသွင်းဝန်ထမ်းများ</div>
              <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
                {(staffProgress.staff||[]).map((staff:any)=>(
                  <div key={staff.email} className={`rounded-lg border p-3 ${staff.is_current_user?"border-cyan-300/60 bg-cyan-400/10":"border-[#31506a] bg-[#0b2236]"}`}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0"><div className="truncate text-[11px] font-black text-white">{staff.name||staff.email}</div><div className="truncate text-[9px] text-[#8db4ce]">{staff.email}</div></div>
                      {staff.is_current_user?<span className="rounded-full bg-cyan-300 px-2 py-1 text-[8px] font-black text-[#04111d]">YOU</span>:null}
                    </div>
                    <div className="mt-3 grid grid-cols-2 gap-1 text-[9px]">
                      <div className="rounded bg-emerald-500/10 px-2 py-1.5 text-emerald-100">Saved <b>{Number(staff.saved_rows||0)}</b></div>
                      <div className="rounded bg-amber-400/10 px-2 py-1.5 text-amber-100">Draft <b>{Number(staff.draft_rows||0)}</b></div>
                      <div className="rounded bg-[#12314a] px-2 py-1.5 text-[#bfe8ff]">Pickups <b>{Number(staff.pickups_saved||0)}</b></div>
                      <div className="rounded bg-[#12314a] px-2 py-1.5 text-[#bfe8ff]">Touched <b>{Number(staff.pickups_touched||0)}</b></div>
                    </div>
                    <div className="mt-2 text-[8px] text-[#6f9ab8]">Last: {staff.last_activity?new Date(staff.last_activity).toLocaleString():"No activity yet"}</div>
                  </div>
                ))}
                {!(staffProgress.staff||[]).length?<div className="col-span-full rounded-lg border border-dashed border-[#31506a] px-3 py-5 text-center text-[10px] text-[#8db4ce]">No active Data Entry staff activity for this date yet.</div>:null}
              </div>
            </div>
            <div className="mt-4 max-h-80 overflow-auto rounded-lg border border-[#1a3a5c]">
              <table className="w-full min-w-[1180px] text-[10px]">
                <thead className="sticky top-0 z-10 bg-[#12314a] text-left text-[#8fd3ff]"><tr><th className="px-3 py-2">Pickup</th><th className="px-3 py-2">Merchant</th><th className="px-3 py-2">Expected</th><th className="px-3 py-2">Registered</th><th className="px-3 py-2">Draft</th><th className="px-3 py-2">Remaining</th><th className="px-3 py-2">Status</th><th className="px-3 py-2 min-w-[280px]">Worked by / စာရင်းသွင်းသူ</th><th className="px-3 py-2">Action</th></tr></thead>
                <tbody>
                  {(staffProgress.pickups||[]).map((pickup:any)=>{
                    const contributors=Array.isArray(pickup.contributors)?pickup.contributors:[];
                    const status=String(pickup.status||"NOT_STARTED");
                    return <tr key={pickup.pickup_id} className={`border-t border-[#16344f] ${status==="COMPLETED"?"bg-emerald-400/5":status==="IN_PROGRESS"||status==="DRAFTING"?"bg-cyan-400/5":"bg-amber-400/5"}`}>
                      <td className="px-3 py-2 font-black text-sky-200">{pickup.pickup_id}</td>
                      <td className="px-3 py-2"><div className="font-black text-white">{pickup.merchant_code||"—"}</div><div className="max-w-[220px] truncate text-[9px] text-[#8db4ce]">{pickup.merchant_name||"—"}</div></td>
                      <td className="px-3 py-2">{Number(pickup.expected||0)}</td>
                      <td className="px-3 py-2 font-black text-emerald-200">{Number(pickup.registered||0)}</td>
                      <td className="px-3 py-2 font-black text-amber-100">{Number(pickup.drafts||0)}</td>
                      <td className={`px-3 py-2 font-black ${Number(pickup.remaining||0)?"text-amber-200":"text-emerald-200"}`}>{Number(pickup.remaining||0)}</td>
                      <td className="px-3 py-2"><span className={`rounded-full border px-2 py-1 text-[8px] font-black ${status==="COMPLETED"?"border-emerald-400/40 bg-emerald-400/10 text-emerald-100":status==="IN_PROGRESS"||status==="DRAFTING"?"border-cyan-300/40 bg-cyan-400/10 text-cyan-100":"border-amber-300/40 bg-amber-400/10 text-amber-100"}`}>{status.replaceAll("_"," ")}</span></td>
                      <td className="px-3 py-2">{contributors.length?<div className="flex flex-wrap gap-1">{contributors.map((person:any)=><span key={person.email} title={person.email} className="rounded-full border border-[#31506a] bg-[#102741] px-2 py-1 text-[8px] font-bold text-[#c8e8fa]">{person.name||person.email} · S{Number(person.saved_rows||0)} / D{Number(person.draft_rows||0)}</span>)}</div>:<span className="text-[#6f9ab8]">Not started</span>}</td>
                      <td className="px-3 py-2"><button type="button" onClick={()=>setSelectedPickupId(pickup.pickup_id)} className="rounded-lg border border-cyan-300/40 bg-cyan-400/10 px-3 py-1.5 font-black text-cyan-100">{Number(pickup.remaining||0)?"OPEN / CONTINUE":"OPEN"}</button></td>
                    </tr>;
                  })}
                  {!(staffProgress.pickups||[]).length?<tr><td colSpan={9} className="px-3 py-6 text-center text-[#8db4ce]">No pickup requests are available for this date.</td></tr>:null}
                </tbody>
              </table>
            </div>
          </div>
        </div>:null}
        <div role="tabpanel" aria-label="Parcel Registration" className={dataEntryTab==="ENTRY"?"space-y-4":"hidden"}>
        <section className="rounded-2xl border border-[#1a3a5c] bg-[#0b2236] p-4">
          <div className="flex flex-wrap items-end gap-3">
            <div className="min-w-[320px] flex-1">
              <div className={labelClass}>စစ်ဆေးပြီး Pickup ကို ရွေးချယ်ရန်</div>
              <select data-pickup-review-select="true" className={inputClass} disabled={gridSwitchBusy} value={selectedPickupId} onChange={(e)=>setSelectedPickupId(e.target.value)}>
                <option value={BULK_UPLOAD_PICKUP_ID}>Bulk upload · Way ID + Merchant Name</option>
                {pickups.map(p=>{
                  const authorized=authorizedParcelCount(p);
                  const registered=positiveInt(p.registered_parcels);
                  const remaining=Math.max(authorized-registered,0);
                  return <option key={p.pickup_id} value={p.pickup_id}>{p.pickup_id} · {p.merchant_id||p.merchant_name||"Merchant"} · {registered}/{authorized} registered · {remaining} remaining</option>;
                })}
              </select>
            </div>
            <button type="button" onClick={()=>pickupWorkspaceError?retryPickupWorkspace():void loadStartup()} disabled={gridSwitchBusy} className="inline-flex items-center gap-2 rounded-lg border border-[#3aa7de]/40 bg-[#12314a] px-4 py-2.5 text-[11px] font-black text-[#8fd3ff] disabled:opacity-50"><RefreshCw size={14}/>ပြန်ဖတ်ရန်</button>
            <button type="button" data-address-action onClick={()=>void calculateAll()} disabled={!activeWorkspace||loadingRows||gridOpening||!rows.length || bulkCalculating || bulkSaving || waybillBusy} className="inline-flex items-center gap-2 rounded-lg border border-[#34d399]/40 bg-[#0d3b32] px-4 py-2.5 text-[11px] font-black text-[#68e8bd] disabled:opacity-50">{bulkCalculating?<Loader2 size={14} className="animate-spin"/>:<Calculator size={14}/>}CALCULATE ALL</button>
            <button type="button" onClick={downloadUnresolvedRows} disabled={!activeWorkspace||loadingRows||gridOpening||!rows.length||bulkCalculating||bulkSaving} className="rounded-lg border border-amber-300/40 px-3 py-2 text-[11px] font-black text-amber-100 disabled:opacity-50">DOWNLOAD UNRESOLVED ROWS</button>
            <button type="button" onClick={()=>void skipPendingClarificationAll()} disabled={!activeWorkspace||loadingRows||gridOpening||!pendingClarificationRows.length||bulkCalculating||bulkSaving||locationReviewBusy||waybillBusy} className="rounded-lg border border-amber-300/50 bg-amber-400/10 px-3 py-2 text-[11px] font-black text-amber-100 disabled:opacity-40">SKIP PENDING CLARIFICATION FOR ALL ({pendingClarificationRows.length})</button>
            <button type="button" onClick={()=>void skipPhotoReviewAll()} disabled={!activeWorkspace||loadingRows||gridOpening||!pendingPhotoWaiverRows.length||bulkCalculating||bulkSaving||waybillBusy} className="rounded-lg border border-orange-300/50 bg-orange-400/10 px-3 py-2 text-[11px] font-black text-orange-100 disabled:opacity-40">SKIP PHOTO REVIEW WITH REASON FOR ALL ({pendingPhotoWaiverRows.length})</button>
            <button type="button" data-address-action onClick={()=>void saveAll()} disabled={!activeWorkspace||loadingRows||gridOpening||!rows.length || bulkSaving || bulkCalculating || waybillBusy} className="inline-flex items-center gap-2 rounded-lg border border-emerald-300/50 bg-emerald-600 px-4 py-2.5 text-[11px] font-black text-white disabled:opacity-50">{bulkSaving?<Loader2 size={14} className="animate-spin"/>:<Save size={14}/>}SAVE ALL</button>
            <button
              type="button" data-address-action
              onClick={()=>void createAndGenerateWaybill()}
              disabled={!activeWorkspace||loadingRows||gridOpening||!rows.length || waybillBusy || bulkSaving || bulkCalculating}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-[11px] font-black text-white disabled:opacity-50"
            >
              {waybillBusy
                ? <Loader2 size={14} className="animate-spin"/>
                : <Save size={14}/>
              }
              GENERATE COMPLETED WAYBILLS
            </button>
            <button type="button" data-address-action onClick={()=>{const row=rows[pageStart];if(row) void createAndGenerateWaybill(row.parcel_sequence);}} disabled={!activeWorkspace||!rows[pageStart]||loadingRows||gridOpening||waybillBusy||bulkSaving||bulkCalculating} className="rounded-lg border border-emerald-300/50 bg-emerald-700 px-4 py-2.5 text-[11px] font-black text-white disabled:opacity-50">GENERATE CURRENT PARCEL WAYBILL</button>
            <button type="button" onClick={()=>setFullRegistration(true)} disabled={!activeWorkspace||loadingRows||!rows.length} className="inline-flex items-center gap-2 rounded-lg bg-[#f6b84b] px-4 py-2.5 text-[11px] font-black text-[#061524] disabled:opacity-50"><Maximize2 size={14}/>စာရင်းသွင်းမျက်နှာပြင် အပြည့်</button>

          </div>
        </section>
        {groupingActive&&groupingPickupState?.pickup_date?
          <WayIdStagingPanel key={groupingPickupState.pickup_date} ref={groupingPanelRef}
            pickupDate={groupingPickupState.pickup_date}
            disabled={!activeWorkspace||groupingDirty||bulkSaving||bulkCalculating||waybillBusy||gridOpening||loadingRows||rows.some(row=>row.checking)}
            onBusyChange={setGroupingBusy} onFinalized={groupingRefresh}/>:null}
        {groupingDirty?<p role="status" className="text-amber-200">Save your staged corrections before finalizing the group.</p>:null}
        {!fullRegistration?workspace:null}
        </div>
      </div>

      {toolDrawer?<div data-financial-v2-tool-drawer="true" className="fixed inset-0 z-[80] flex justify-end bg-black/70" onMouseDown={e=>{if(e.target===e.currentTarget)setToolDrawer(null);}}>
        <aside role="dialog" aria-modal="true" aria-label={toolDrawer==="CONTRACT"?"Contracts and quantity":toolDrawer==="EXPORT"?"Download Data Entry registration data":"Batch and Excel operations"} className="flex h-full w-full max-w-[590px] flex-col border-l border-slate-600 bg-[#0a192f] shadow-2xl">
          <div className="flex shrink-0 items-center justify-between border-b border-slate-700 bg-[#06101e] px-4 py-4"><div><p className="text-[10px] font-black uppercase tracking-widest text-amber-400">{toolDrawer==="CONTRACT"?"Contract & Pickup Exceptions":toolDrawer==="EXPORT"?"Data Entry Registration Reports":"Batch Operations & Exports"}</p><h2 className="text-base font-black">{toolDrawer==="CONTRACT"?"Corporate Rates & Quantity Adjustment":toolDrawer==="EXPORT"?"Download Registration Records by Date & Time":"Bulk Location Sync, Waybills & Excel"}</h2></div><button type="button" aria-label="Close tools" className="rounded-lg border border-slate-700 px-3 py-2" onClick={()=>setToolDrawer(null)}><X size={16}/></button></div>
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
            {toolDrawer==="CONTRACT"?<div className="space-y-3">{selectedPickup?.merchant_id?<CorporateDataEntryBinding key={selectedPickup.pickup_id} merchantCode={selectedPickup.merchant_id}/>:null}          {selectedPickup?<div data-extra-registration-v14="true" className="mt-4 rounded-xl border border-cyan-300/30 bg-cyan-400/5 p-4">
            <div className="flex flex-wrap items-end gap-3">
              <div className="min-w-[260px] flex-1">
                <div className="text-[10px] font-black uppercase tracking-[0.16em] text-cyan-200">Merchant changed the pickup quantity</div>
                <div className="mt-1 text-[10px] text-[#8db4ce]">Authorize extra registration rows before saving them. The original requested count is preserved; the verified count and audit trail are updated atomically.</div>
              </div>
              <Field label="Additional items">
                <input type="number" min={1} max={50} className={`${inputClass} w-28`} value={additionalCount} onChange={(e)=>setAdditionalCount(Math.max(1,Math.min(50,Math.trunc(Number(e.target.value)||1))))}/>
              </Field>
              <div className="min-w-[300px] flex-[2]">
                <Field label="Merchant addition reason">
                  <input className={inputClass} value={additionalReason} onChange={(e)=>setAdditionalReason(e.target.value)} placeholder="e.g. Merchant handed over 2 additional parcels"/>
                </Field>
              </div>
              <button type="button" onClick={()=>void addRegistrations()} disabled={addingRegistration} className="inline-flex items-center gap-2 rounded-lg bg-cyan-400 px-4 py-2.5 text-[11px] font-black text-[#04111d] disabled:opacity-50">
                {addingRegistration?<Loader2 size={14} className="animate-spin"/>:<Plus size={14}/>}ADD REGISTRATION
              </button>
            </div>
          </div>:null}

</div>:null}
            {toolDrawer==="EXPORT"?registrationExportPanel:null}
            {toolDrawer==="BATCH"?<div className="space-y-3">          {bulkUploadSelected?<div className="mt-4 rounded-xl border border-cyan-300/35 bg-cyan-400/5 p-4 text-[11px] leading-5 text-cyan-100"><b>Bulk upload mode:</b> attach the registration template. Way ID / Pickup ID assigns each row to its pickup and Merchant Name / Merchant ID is checked before any registrations are authorized. After staging, review the separate pickup batches below.</div>:null}
          {bulkImportOrder.length?<div data-os-bulk-pickup-queue-v16="true" className="mt-4 rounded-xl border border-[#3aa7de]/30 bg-[#071b2b] p-4">
            <div className="text-[10px] font-black uppercase tracking-[0.16em] text-[#64c8ff]">Bulk upload pickup queue</div>
            <div className="mt-1 text-[10px] text-[#8db4ce]">Open each matched pickup, verify its drop points, then run Calculate All and Save All. Saved batches are marked below.</div>
            <div className="mt-3 flex flex-wrap gap-2">{bulkImportOrder.map((pickupId)=>{
              const draft=bulkImportDrafts[pickupId];
              return <button key={pickupId} type="button" onClick={()=>setSelectedPickupId(pickupId)} className={`rounded-lg border px-3 py-2 text-[10px] font-black ${selectedPickupId===pickupId?"border-cyan-300 bg-cyan-400 text-[#04111d]":draft?.saved?"border-emerald-400/50 bg-emerald-500/10 text-emerald-200":"border-[#31506a] bg-[#12314a] text-[#bfe8ff]"}`}>{pickupId} · {draft?.rows.length||0} row(s) · {draft?.saved?"SAVED":"REVIEW"}</button>;
            })}</div>
          </div>:null}
          {selectedPickup?<div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-5">
            <div className={serverClass}>Pickup: <b>{selectedPickup.pickup_id}</b></div>
            <div className={serverClass}>Merchant: <b>{selectedPickup.merchant_id||selectedPickup.merchant_name||"—"}</b></div>
            <div className={serverClass}>Requested: <b>{requestedParcelCount(selectedPickup)}</b> · Authorized: <b>{authorizedParcelCount(selectedPickup,rows.length)}</b></div>
            <div className={serverClass}>Status: <b>{selectedPickup.pickup_status||"—"}</b></div>
            <div className={serverClass}>Stage: <b>{selectedPickup.workflow_stage||"—"}</b></div>
          </div>:null}

          <div data-location-review-recovery="true" className="mt-4 rounded-xl border border-amber-300/40 bg-amber-400/10 p-4">
            <div className="mb-3 text-[11px] leading-5 text-amber-100">Resume location review after a crash or sign-in: upload your corrected review workbook directly. Select the original pickup date range above. Completed corrections stay saved; you do not need to repeat the original location review.</div>
                <label className={`inline-flex items-center gap-2 rounded-lg bg-amber-400 px-4 py-2.5 text-[10px] font-black text-[#04111d] ${locationReviewBusy?"pointer-events-none opacity-40":"cursor-pointer"}`}><Upload size={14}/>RE-UPLOAD CORRECTED EXCEL<input ref={locationReviewInputRef} type="file" accept=".xlsx" className="hidden" onChange={(event)=>void uploadConsolidatedLocationReview(event.target.files?.[0])}/></label>
          </div>

          {importedLocationSummary.total?<div data-bulk-location-readiness-v19="true" className={`mt-4 rounded-xl border p-4 ${importedLocationSummary.synced+importedLocationSummary.notRequired===importedLocationSummary.total?"border-emerald-400/40 bg-emerald-500/10":"border-amber-300/40 bg-amber-400/10"}`}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-[10px] font-black uppercase tracking-[0.16em] text-cyan-200">Bulk location readiness</div>
                <div className="mt-1 text-[13px] font-black text-white">{importedLocationSummary.synced} synchronized · {importedLocationSummary.notRequired} map not required · {importedLocationSummary.skipped} pending drafts · {importedLocationSummary.total} total</div>
                <div className="mt-1 text-[10px] leading-5 text-[#b8d8ea]">
                  {importedLocationSummary.synced+importedLocationSummary.notRequired===importedLocationSummary.total
                    ?"All rows are location-ready. Core-region pins are synchronized; outside-core routes correctly bypass the current Google/Wayplan coordinate flow."
                    :`${importedLocationSummary.resolving} core-region rows are validating · ${importedLocationSummary.interrupted} interrupted and retryable · ${importedLocationSummary.review} genuinely need review. Google Maps are loaded only when one parcel is opened manually.`}
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={()=>void retryImportedLocationSync()} disabled={!(importedLocationSummary.resolving+importedLocationSummary.interrupted)||locationReviewBusy} className="inline-flex items-center gap-2 rounded-lg border border-cyan-300/50 bg-cyan-400/10 px-4 py-2.5 text-[10px] font-black text-cyan-100 disabled:opacity-40"><RefreshCw size={14}/>RETRY LOCATION SYNC ({importedLocationSummary.resolving+importedLocationSummary.interrupted})</button>
                <button type="button" onClick={()=>void skipAllLocationReviews()} disabled={!consolidatedLocationReviewRows.some((row)=>row.locationCandidate&&validMyanmarCoordinate(row.locationCandidate.longitude,row.locationCandidate.latitude))||locationReviewBusy} className="inline-flex items-center gap-2 rounded-lg border border-rose-300/50 bg-rose-400/10 px-4 py-2.5 text-[10px] font-black text-rose-100 disabled:opacity-40">SKIP ALL REVIEWS</button>
                <button type="button" onClick={()=>void downloadConsolidatedLocationReview()} disabled={!consolidatedLocationReviewRows.length||locationReviewBusy} className="inline-flex items-center gap-2 rounded-lg border border-amber-300/50 bg-amber-400/10 px-4 py-2.5 text-[10px] font-black text-amber-100 disabled:opacity-40"><Download size={14}/>DOWNLOAD REVIEW EXCEL ({consolidatedLocationReviewRows.length})</button>
              </div>
            </div>
            <div className="mt-3 rounded-lg border border-amber-300/25 bg-[#061524] px-3 py-2 text-[10px] leading-5 text-amber-100">Download combines every current pickup row requiring location review into one workbook. Correct latitude/longitude and re-upload it here. Files above 200 rows are applied automatically in consecutive audited batches.</div>
          </div>:null}

          {rows.some(row=>row.skipped)?<div className="mt-4 rounded-xl border border-amber-300/40 p-4 text-amber-100">
            <b>{rows.filter(row=>row.skipped).length} pending drafts preserved</b>
            <p className="mt-1 text-xs">Other ready parcels can be saved. Open a parcel, select Resume, and resolve its missing details.</p>
            <div className="mt-2 flex flex-wrap gap-2">{rows.map((row,index)=>({row,index})).filter(({row})=>row.skipped).slice(0,20).map(({row,index})=><button key={row.parcel_sequence} type="button" className="rounded-lg border border-amber-300/40 px-3 py-2 text-xs" onClick={()=>{setPageIndex(index);window.setTimeout(()=>document.getElementById(`data-entry-parcel-${row.parcel_sequence}`)?.scrollIntoView({behavior:"smooth",block:"start"}),0);}}>Open parcel {row.parcel_sequence}</button>)}</div>
          </div>:null}
          {bulkMessage?<div className="mt-4 rounded-lg border border-[#3aa7de]/35 bg-[#12314a] px-3 py-2 text-[11px] font-semibold text-[#bfe8ff]">{bulkMessage}</div>:null}

{registrationExportPanel}
</div>:null}
          </div>
        </aside>
      </div>:null}

      {fullRegistration?<div data-full-review-sheet="true" className="fixed inset-0 z-[9999] overflow-auto bg-[#04111d]">
        <div className="sticky top-0 z-10 border-b border-[#1a3a5c] bg-[#071b2b]/95 px-5 py-4 backdrop-blur">
          <div className="mx-auto flex max-w-[1900px] items-center justify-between gap-3">
            <div><div className="text-[17px] font-black uppercase tracking-[0.12em] text-[#f6d74b]">FULL REGISTRATION</div><div className="mt-1 text-[13px] font-black">{selectedPickupId} · {rows.length} PARCELS</div><div className="mt-1 text-[12px] font-bold text-white">စာရင်းသွင်းမျက်နှာပြင်အပြည့်</div></div>
            <div className="flex flex-wrap gap-5">
              <button type="button" onClick={openExcelUpload} className="inline-flex items-center gap-2 rounded-lg bg-[#fbbf24] px-4 py-2.5 text-[11px] font-black text-[#06101e]"><Upload size={14}/>Upload Excel</button>
            <button type="button" data-bulk-template-shortcut="true" onClick={downloadBulkExcelTemplate} className="inline-flex items-center gap-2 rounded-lg border border-cyan-300/60 bg-cyan-400 px-3 py-2.5 text-[11px] font-black text-[#04111d] hover:bg-cyan-300"><Download size={14}/>Download Bulk Excel Template</button>
              <button type="button" data-address-action onClick={()=>void calculateAll()} disabled={bulkCalculating || bulkSaving} className="inline-flex items-center gap-2 rounded-full border border-cyan-200 bg-cyan-400 px-5 py-2.5 text-[11px] font-black text-[#04111d] shadow disabled:opacity-50">{bulkCalculating?<Loader2 size={14} className="animate-spin"/>:<Calculator size={14}/>}CALCULATE ALL</button>
              <button type="button" data-address-action onClick={()=>void saveAll()} disabled={bulkSaving || bulkCalculating} className="inline-flex items-center gap-2 rounded-full border border-pink-200 bg-pink-400 px-6 py-2.5 text-[11px] font-black text-[#24101a] shadow disabled:opacity-50">{bulkSaving?<Loader2 size={14} className="animate-spin"/>:<Save size={14}/>}SAVE ALL</button>
              <button type="button" onClick={()=>setFullRegistration(false)} className="inline-flex items-center gap-2 rounded-full border border-orange-200 bg-red-500 px-6 py-2.5 text-[11px] font-black text-white shadow"><X size={14}/>CLOSE</button>
            </div>
          </div>
        </div>
        <div data-full-registration-layout-v85="true" className="mx-auto max-w-none p-4">{workspace}</div>
      </div>:null}

      <DataEntryOsBulkImport
        pickups={pickups as OsBulkPickup[]}
        selectedPickupId={selectedPickupId}
        sequenceFloorByPickup={sequenceFloorByPickup}
        tariffs={tariffOptions}
        open={excelUploadOpen}
        templateDownloadRef={templateDownloadRef}
        setOpen={setExcelUploadOpen}
        busy={loadingRows||bulkCalculating||bulkSaving||waybillBusy||addingRegistration}
        onPickupChange={setSelectedPickupId}
        onApply={applyOsImport}
        lookupRecipient={lookupRecipient}
        loadMerchants={loadRegistrationMerchants}
      />
      <BritiumQuickTools hidden={mapFocusMode} />
    </div>
  );
}
