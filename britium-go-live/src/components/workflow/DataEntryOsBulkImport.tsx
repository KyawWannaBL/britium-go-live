import { isRegistrationCollectionPreviewFormula } from "@/lib/dataEntryRegistrationSpreadsheet";
import { loadRegistrationWeightTariffs } from "@/lib/registrationWorkbookTariff";
import { supabase } from "@/integrations/supabase/client";
import { loadRegistrationStreetMaster } from "@/lib/registrationStreetMaster";
import { registrationAddress, registrationDateText, isRegistrationDate, type RegistrationAddressParts } from "@/lib/registrationAddress";
import type { DataEntryProviderTariffOption } from "@/lib/dataEntryServiceProviderRouting";
import { createPortal } from "react-dom";
import { loadRegistrationHandoffOptions, resolveRegistrationHandoff, type RegistrationHandoff } from "@/lib/registrationHandoff";
import { registrationCollectionPricing, type RegistrationCollectionInputs } from "@/lib/registrationCollectionPricing";
import { registrationMerchantCode, registrationMerchantNameKey, registrationOfficialWayId, registrationParcelSlot, registrationPickupId } from "@/lib/dataEntryRegistrationIdentity";
import { parseRegistrationPhones, primaryRegistrationPhone, type RecipientHistory } from "@/lib/dataEntryRecipientHistory";
import {
  downloadRegistrationBlob as downloadBlob,
  MAX_REGISTRATION_UPLOAD_ROWS,
  REGISTRATION_AMOUNT_TYPES,
  REGISTRATION_COLUMNS,
  REGISTRATION_AUDIT_HEADERS,
  LEGACY_REGISTRATION_COLUMNS,
  REGISTRATION_SERVICES,
  REGISTRATION_PROVIDERS,
  REGISTRATION_SHEET,
  REGISTRATION_TIERS,
  registrationCsv,
  registrationPickupDate,
  registrationMasterDataWorkbook,
  type RegistrationMerchant,
  registrationXlsx,
  unescapeRegistrationCsvCell,
  type RegistrationColumn as ColumnKey,
} from "@/lib/dataEntryRegistrationSpreadsheet";
import { defaultAmountEntryType } from "@/lib/defaultAmountEntryType";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Filter,
  Loader2,
  Upload,
  X,
} from "lucide-react";
import { POSTAL_CODE_REGIONS, POSTAL_CODE_ROWS, POSTAL_CODE_TOWNSHIPS } from "@/lib/postalCodeData";
import { resolvePostalCode } from "@/lib/postalCodeResolver";
import { DATA_ENTRY_HANDOFF_STATIONS, resolveDataEntryServiceProvider } from "@/lib/dataEntryServiceProviderRouting";
import { isConsolidatedBulkPickup, OS_BULK_REASON_FIELD_STYLE } from "@/lib/consolidatedBulkV115";

export type OsBulkPickup = {
  pickup_id: string;
  merchant_id: string;
  merchant_code?: string;
  merchant_name: string;
  pickup_date: string;
  created_at: string;
  expected_parcels: number;
  verified_parcels: number;
  registered_parcels: number;
};

export type OsImportRow = {
  wayId: string;
  officialWayId?: string;
  merchantName: string;
  merchantId?: string;
  pickupDate?: string;
  requestedPickupId?: string;
  targetSequence: number;
  sourceRowNumber: number;
  recipientName: string;
  recipientPhone: string;
  city: string;
  townshipProvider: string;
  ward: string;
  postalCode: string;
  actualWeight: number | "";
  deliveryAddress: string;
  serviceType: string;
  paymentType: string;
  itemPrice: number | "";
  osSetPrice: number | "";
  merchantTier: string;
  collectionPricing?: RegistrationCollectionInputs;
  addressParts?: RegistrationAddressParts;
  registrationHandoff?: RegistrationHandoff;
  serviceProvider: string;
  sourceWayId: string;
  exactCollection: number | "";
  cbmSurcharge: number | "";
  otherSurcharge: number | "";
  handoffStationCode: string;
  handoffStationName: string;
  remarks: string;
  requireWardPostal?: boolean;
  completionStatus: "COMPLETE" | "PARTIAL";
  issues: string[];
};

export type OsImportBatch = {
  targetPickupId: string;
  rows: OsImportRow[];
};

export type OsImportApplyPayload = {
  fileName: string;
  targetPickupId: string;
  mode: "SINGLE_PICKUP" | "BULK_UPLOAD";
  batches: OsImportBatch[];
  rows: OsImportRow[];
  sourceRowCount: number;
  explicitPickupSequences?: boolean;
  skipPhotoReview: boolean;
  photoBypassReason: string;
};

export const BULK_UPLOAD_PICKUP_ID = "__BULK_UPLOAD__";
export const MAX_BULK_UPLOAD_ROWS = MAX_REGISTRATION_UPLOAD_ROWS;
export const SAFE_TRANSACTION_ROWS = 200;

type Props = {
  pickups: OsBulkPickup[];
  selectedPickupId: string;
  sequenceFloorByPickup?: Record<string, number>;
  busy?: boolean;
  open: boolean;
  tariffs?: DataEntryProviderTariffOption[];
  setOpen: (open: boolean) => void;
  onPickupChange: (pickupId: string) => void;
  onApply: (payload: OsImportApplyPayload) => Promise<void>;
  pickupSlotStates?: ReadonlyMap<number,"EDITABLE"|"REGISTERED">;
  onDownloadPickupDrafts?: () => Promise<string>;
  onOpenSavedRegistration?: () => void;
  lookupRecipient?: (phone:string, signal?:AbortSignal) => Promise<RecipientHistory[]>;
  loadMerchants: () => Promise<RegistrationMerchant[]>;

};

const REGISTRATION_COLUMN_KEYS: ColumnKey[] = [
  "recipientName",
  "recipientPhone",
  "city",
  "townshipProvider",
  "actualWeight",
  "deliveryAddress",
  "serviceType",
  "paymentType",
  "itemPrice",
  "osSetPrice",
  "merchantTier",
];

const BULK_ROUTING_COLUMN_KEYS: ColumnKey[] = ["wayId", "merchantName"];

type InboundManifestColumn =
  | "wayId"
  | "merchantName"
  | "recipientName"
  | "recipientPhone"
  | "recipientTown"
  | "deliveryAddress"
  | "itemPrice"
  | "deliveryFee"
  | "weight"
  | "finalCod";

const INBOUND_MANIFEST_ALIASES: Record<InboundManifestColumn, string[]> = {
  wayId: ["way id", "delivery way id"],
  merchantName: ["merchant", "merchant name", "os name"],
  recipientName: ["recipient name", "receiver name"],
  recipientPhone: ["recipient phone", "receiver phone"],
  recipientTown: ["recipient town", "receiver town", "township", "town"],
  deliveryAddress: ["recipient address", "receiver address", "delivery address"],
  itemPrice: ["item price", "item value"],
  deliveryFee: ["deli fee os", "delivery fee os", "os set price"],
  weight: ["actual weight", "weight"],
  finalCod: ["final cod", "final collection amount"],
};

const CONVERTED_DATA_ENTRY_HEADERS = [
  "Way ID / Pickup ID",
  "Merchant Name",
  "Receiver Name",
  "Receiver Phone",
  "City (Dropdown)",
  "Township (Dropdown)",
  "Ward / Village Tract (Dropdown)",
  "Postal Code (Auto)",
  "Receiver Address",
  "Actual Weight (KG)",
  "Service Type",
  "Payment Type",
  "Item Price",
  "OS Set Price",
  "Merchant Tier",
  "မြို့နယ် / ဝန်ဆောင်မှုပေးသူ\n(Township / Service Provider)",
] as const;

const MYANMAR_DIGITS: Record<string, string> = {
  "၀": "0", "၁": "1", "၂": "2", "၃": "3", "၄": "4",
  "၅": "5", "၆": "6", "၇": "7", "၈": "8", "၉": "9",
};

function clean(value: unknown) {
  return String(value ?? "").replace(/^\uFEFF/, "").normalize("NFC").trim();
}

function normalized(value: unknown) {
  return clean(value)
    .toLowerCase()
    .replace(/[\n\r]+/g, " ")
    .replace(/[()（）]/g, " ")
    .replace(/[^a-z0-9\u1000-\u109f/]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const importColumns = [...REGISTRATION_COLUMNS, ...LEGACY_REGISTRATION_COLUMNS] as const;
const registrationHeaders = new Map<ColumnKey, string>(importColumns.map(([key, header]) => [key, header]));
const normalizedColumns = importColumns.map(([key, header, aliases]) => ({
  key, header: normalized(header), aliases: aliases.map(normalized),
}));

function identifyColumn(value: unknown): ColumnKey | null {
  const header = normalized(value);
  if (!header) return null;
  if (["way id / pickup id","ပို့ဆောင်ရေး way id / pickup id way id / pickup id"].includes(header)) return "wayId";
  if (["merchant name / merchant id","ကုန်သည်အမည် / ကုန်သည် id merchant name / merchant id"].includes(header)) return "merchantName";
  return normalizedColumns.find((column) => column.header === header || column.aliases.includes(header))?.key
    ?? normalizedColumns.find((column) => column.aliases.some((alias) => alias.includes(" ") && header.includes(alias)))?.key
    ?? null;
}

function identifyInboundManifestColumn(value: unknown): InboundManifestColumn | null {
  const header = normalized(value);
  if (!header) return null;
  for (const [key, aliases] of Object.entries(INBOUND_MANIFEST_ALIASES) as Array<[InboundManifestColumn, string[]]>) {
    if (aliases.some((alias) => header === normalized(alias) || header.includes(normalized(alias)))) return key;
  }
  return null;
}

function parseAmount(value: unknown): number | "" {
  const raw = clean(value)
    .replace(/[၀-၉]/g, (digit) => MYANMAR_DIGITS[digit] || digit)
    .replace(/[,\s]/g, "")
    .replace(/(?:mmk|ks|ကျပ်)$/i, "");
  if (!raw) return "";
  const amount = Number(raw);
  return Number.isFinite(amount) && amount >= 0 ? amount : "";
}

function parsePhone(value: unknown, rowNumber: number) {
  const phone = parseRegistrationPhones(clean(value));
  if (phone.error) throw new Error(`Row ${rowNumber}: ${phone.error}`);
  return phone.numbers.join(", ");
}

function normalizeTier(value: unknown) {
  const tier = normalized(value);
  if (!tier) return "STANDARD";
  if (tier.includes("royal") || tier.includes("ရွိုင်ရယ်")) return "ROYAL";
  if (tier.includes("commitment") || tier.includes("ကတိကဝတ်")) return "COMMITMENT";
  if (tier.includes("standard") || tier.includes("စံ")) return "STANDARD";
  return clean(value).toUpperCase();
}

function normalizeServiceType(value: unknown) {
  const service = normalized(value);
  if (!service || service.includes("standard") || service.includes("normal") || service.includes("ပုံမှန်")) return "STANDARD";
  if (service.includes("same day") || service.includes("နေ့ချင်း") || service.includes("တစ်နေ့တည်း")) return "SAME_DAY";
  if (service.includes("next day") || service.includes("နောက်နေ့")) return "NEXT_DAY";
  if (service.includes("express") || service.includes("အမြန်")) return "EXPRESS";
  if (service.includes("economy") || service.includes("သက်သာ")) return "ECONOMY";
  return clean(value).toUpperCase();
}

function normalizePaymentType(value: unknown, merchant?: unknown) {
  const payment = normalized(value);
  if (payment.includes("exact") || payment.includes("အတိအကျ") || payment.includes("cash on delivery") || /\bcod\b/.test(payment)) return "EXACT_COLLECTION_AMOUNT";
  if (payment.includes("delivery charge only") || payment.includes("delivery fee only") || payment.includes("delivery only") || payment.includes("ပို့ဆောင်ခသာ")) return "DELIVERY_CHARGE_ONLY";
  if (payment.includes("item") || payment.includes("ပစ္စည်း") || payment.includes("ကုန်ပစ္စည်း")) return "ITEM_PRICE_PLUS_DECLARED_DELIVERY";
  if (!payment) return defaultAmountEntryType(merchant);
  return clean(value).toUpperCase();
}

function routingKey(value: unknown) {
  return clean(value)
    .toLowerCase()
    .replace(/[^a-z0-9\u1000-\u109f]+/g, "");
}

function dropdownEnglish(value: unknown) {
  return clean(value).split(/\s+\/\s+/)[0]?.trim() || "";
}

function canonicalLocationPair(cityValue: unknown, townshipValue: unknown) {
  const city = dropdownEnglish(cityValue);
  const township = dropdownEnglish(townshipValue);
  const inferred = resolvePostalCode(`${clean(cityValue)} ${clean(townshipValue)}`, township);
  const inferredTownship = inferred.matchLevel !== "UNRESOLVED" ? inferred.township : "";
  const inferredRegion = inferred.matchLevel !== "UNRESOLVED" ? inferred.region : "";
  const cityIndex = POSTAL_CODE_REGIONS.findIndex(([en, mm]) => routingKey(en) === routingKey(city) || routingKey(mm) === routingKey(clean(cityValue)));
  const townshipMatches = POSTAL_CODE_TOWNSHIPS.filter(([en, mm]) =>
    en !== "-" && mm !== "-" && (
      routingKey(en) === routingKey(township)
      || routingKey(mm) === routingKey(clean(townshipValue))
      || routingKey(en) === routingKey(inferredTownship)
    )
  );
  const resolvedCityIndex = cityIndex >= 0
    ? cityIndex
    : POSTAL_CODE_REGIONS.findIndex(([en]) => routingKey(en) === routingKey(inferredRegion));
  const townshipMatch = townshipMatches.find(([, , regionIndex])=>regionIndex===resolvedCityIndex) || townshipMatches[0];
  return {
    city: resolvedCityIndex >= 0 ? POSTAL_CODE_REGIONS[resolvedCityIndex][0] : city,
    township: townshipMatch?.[0] || inferredTownship || township,
    pairMatches: resolvedCityIndex >= 0 && Boolean(townshipMatch) && townshipMatch?.[2] === resolvedCityIndex,
    recognizedCity: resolvedCityIndex >= 0,
    recognizedTownship: Boolean(townshipMatch),
  };
}

function wardSelection(value: unknown) {
  const raw = clean(value);
  const postalCode = raw.match(/\[([0-9]{5,8})\]\s*$/)?.[1] || "";
  const ward = raw.includes(" • ") ? raw.split(" • ").slice(1).join(" • ").replace(/\s*\[[0-9]{5,8}\]\s*$/, "").trim() : raw;
  return { ward, postalCode };
}

function canonicalWardPostal(cityValue: unknown, townshipValue: unknown, wardValue: unknown, postalValue: unknown) {
  const location = canonicalLocationPair(cityValue, townshipValue);
  const selected = wardSelection(wardValue);
  const postalCode = clean(postalValue) || selected.postalCode;
  const cityIndex = POSTAL_CODE_REGIONS.findIndex(([en]) => routingKey(en) === routingKey(location.city));
  const townshipIndexes = POSTAL_CODE_TOWNSHIPS
    .map(([en, , regionIndex], index) => ({ en, regionIndex, index }))
    .filter((item) => item.regionIndex === cityIndex && routingKey(item.en) === routingKey(location.township))
    .map((item) => item.index);
  const matches = POSTAL_CODE_ROWS.filter(([townshipIndex, wardEn, code, wardMm]) =>
    townshipIndexes.includes(townshipIndex)
    && (!postalCode || code === postalCode)
    && ([wardEn,wardMm,[wardEn,wardMm].filter(Boolean).join(" / ")].some(name=>routingKey(name)===routingKey(selected.ward)))
  );
  const match = new Set(matches.map(([, , code])=>code)).size===1?matches[0]:undefined;
  return {
    ward: match ? (/[\u1000-\u109f]/.test(selected.ward) ? match[3] : match[1]) : selected.ward,
    postalCode: match?.[2] || postalCode,
    recognized: Boolean(match) || (!postalCode && matches.length>0) || (!selected.ward && Boolean(postalCode) &&
      POSTAL_CODE_ROWS.some(([townshipIndex,,code])=>townshipIndexes.includes(townshipIndex)&&code===postalCode)),
    coreRegion: ["Yangon Region", "Mandalay Region", "Naypyitaw Union Territory"].includes(location.city),
  };
}

function bilingualRegion(region: string, regionMm: string) {
  return [region, regionMm].filter(Boolean).join(" / ");
}

function normalizedHlaingtharyaTownship(township: string, townshipMm: string) {
  const combined = `${township} ${townshipMm}`;
  if (/hlaing\s*thar(?:ya|yar)|hlaingtharya|လှိုင်သာယာ/i.test(combined)) {
    return { township: "Hlaingtharya Township", townshipMm: "လှိုင်သာယာ မြို့နယ်" };
  }
  return {
    township: !township ? "" : /\btownship\b/i.test(township) ? township : `${township} Township`.trim(),
    townshipMm: !townshipMm ? "" : townshipMm.includes("မြို့နယ်") ? townshipMm : `${townshipMm} မြို့နယ်`.trim(),
  };
}

function providerDisplayName(providerCode: string) {
  if (providerCode === "BRITIUM") return "Britium Express";
  if (providerCode === "MDY BRANCH") return "Mandalay Branch Office";
  if (providerCode === "DK DELIVERY") return "DK Delivery";
  if (providerCode === "NPT BRANCH") return "NPT Branch";
  if (providerCode === "ROYAL EXPRESS") return "Royal Express";
  if (providerCode === "H.TERMINAL DROP-OFF") return "Highway Terminal Drop-off";
  return "";
}

export function convertInboundManifestMatrix(matrix: unknown[][]) {
  let headerIndex = -1;
  let columns = new Map<InboundManifestColumn, number>();
  matrix.slice(0, 30).forEach((values, rowIndex) => {
    const candidate = new Map<InboundManifestColumn, number>();
    values.forEach((value, columnIndex) => {
      const key = identifyInboundManifestColumn(value);
      if (key && !candidate.has(key)) candidate.set(key, columnIndex);
    });
    if (candidate.size > columns.size) {
      headerIndex = rowIndex;
      columns = candidate;
    }
  });
  const required: InboundManifestColumn[] = ["wayId", "merchantName", "recipientName", "recipientPhone", "deliveryAddress"];
  const missing = required.filter((key) => !columns.has(key));
  if (headerIndex < 0 || missing.length) {
    throw new Error(`Inbound Manifest header was not recognized${missing.length ? `; missing ${missing.join(", ")}` : ""}.`);
  }

  const output: unknown[][] = [[...CONVERTED_DATA_ENTRY_HEADERS]];
  let exactPostalMatches = 0;
  let townshipOnlyMatches = 0;
  let unresolvedLocations = 0;
  matrix.slice(headerIndex + 1).forEach((values,offset) => {
    const value = (key: InboundManifestColumn) => columns.has(key) ? values[columns.get(key)!] : "";
    const wayId = clean(value("wayId"));
    if (!wayId || !values.some((cell) => clean(cell))) return;

    const address = clean(value("deliveryAddress"));
    const recipientTown = clean(value("recipientTown"));
    const postal = resolvePostalCode(address, recipientTown);
    if (postal.matchLevel === "EXACT_QUARTER") exactPostalMatches += 1;
    else if (postal.matchLevel === "TOWNSHIP_ONLY") townshipOnlyMatches += 1;
    else unresolvedLocations += 1;

    const townshipNames = normalizedHlaingtharyaTownship(postal.township, postal.townshipMm);
    const city = bilingualRegion(postal.region, postal.regionMm);
    const township = [townshipNames.township, townshipNames.townshipMm].filter(Boolean).join(" / ");
    const ward = postal.matchLevel === "EXACT_QUARTER"
      ? `${townshipNames.townshipMm || postal.townshipMm} • ${postal.quarterMm || postal.quarter} [${postal.postalCode}]`
      : "";
    // Final COD is authoritative when the column exists, including explicit zero.
    // Missing values stay missing; never charge the item price to a prepaid recipient.
    const exactCollection = columns.has("finalCod")
      ? parseAmount(value("finalCod"))
      : parseAmount(value("itemPrice"));
    const defaultType = defaultAmountEntryType(value("merchantName"));
    // Explicit prepaid zero overrides defaults to avoid collecting again.
    const paymentType = exactCollection === 0 && columns.has("finalCod")
      ? "EXACT_COLLECTION_AMOUNT" : defaultType;
    const routing = resolveDataEntryServiceProvider(
      postal.townshipMm || postal.township || recipientTown,
      address,
      [],
      { fallbackUnknownToRoyal: true, itemPrice: exactCollection },
    );

    output.push([
      wayId,
      clean(value("merchantName")),
      clean(value("recipientName")),
      parsePhone(value("recipientPhone"),headerIndex+offset+2),
      city,
      township,
      ward,
      postal.postalCode,
      address,
      parseAmount(value("weight")),
      "STANDARD",
      paymentType,
      paymentType === "EXACT_COLLECTION_AMOUNT" ? exactCollection : parseAmount(value("itemPrice")),
      paymentType === "EXACT_COLLECTION_AMOUNT" ? 0 : parseAmount(value("deliveryFee")),
      "STANDARD",
      providerDisplayName(routing.providerCode),
    ]);
  });

  if (output.length === 1) throw new Error("No parcel rows were found below the Inbound Manifest header.");
  if (output.length - 1 > MAX_BULK_UPLOAD_ROWS) throw new Error(`Convert no more than ${MAX_BULK_UPLOAD_ROWS} parcel rows at one time.`);
  return {
    matrix: output,
    rowCount: output.length - 1,
    exactPostalMatches,
    townshipOnlyMatches,
    unresolvedLocations,
  };
}

export function convertedInboundFilename(inputName: string) {
  const base = inputName.replace(/\.xlsx?$/i, "");
  const converted = base
    .replace(/[_ -]*(?:pening|pending)\s*&\s*rto$/i, "")
    .replace(/[_ -]*pendingrto$/i, "");
  return `${converted || base}_inboundlist_A.xlsx`;
}

function parcelReferenceDateToken(value: unknown) {
  return clean(value).toUpperCase().match(/^[DP](\d{4})(?:-|$)/)?.[1] || "";
}

function pickupDateToken(pickup: OsBulkPickup) {
  const isoDate = clean(pickup.pickup_date).match(/^\d{4}-(\d{2})-(\d{2})$/);
  if (isoDate) return `${isoDate[1]}${isoDate[2]}`;
  return clean(pickup.pickup_id).toUpperCase().match(/^P(\d{4})(?:-|$)/)?.[1] || "";
}

export function validateRegistrationIdentities(rows:OsImportRow[],merchants:RegistrationMerchant[]) {
  const directory=merchants.filter(item=>Boolean(registrationMerchantCode(item.code)));
  if(!directory.length) throw new Error("The approved merchant master is unavailable. Reopen the portal and try again.");
  const byCode=new Map<string,RegistrationMerchant[]>();
  const byName=new Map<string,RegistrationMerchant[]>();
  for(const entry of directory){
    const code=registrationMerchantCode(entry.code);
    const nameKey=registrationMerchantNameKey(entry.name);
    byCode.set(code,[...(byCode.get(code)||[]),entry]);
    byName.set(nameKey,[...(byName.get(nameKey)||[]),entry]);
  }
  return rows.map(row=>{
    const fail=(message:string):never=>{throw new Error(`Row ${row.sourceRowNumber}: ${message}`);};
    const reference=row.merchantName.trim();
    const suppliedCode=clean(row.merchantId);
    const code=registrationMerchantCode(suppliedCode||reference);
    const matches=suppliedCode
      ?byCode.get(code)||[]
      :[...(byCode.get(code)||[]),...(byName.get(registrationMerchantNameKey(reference))||[])];
    const unique=[...new Map(matches.map(entry=>[registrationMerchantCode(entry.code)+"|"+registrationMerchantNameKey(entry.name),entry])).values()];
    if(unique.length!==1) fail(unique.length?"Merchant name is ambiguous. Select the approved Merchant Code.":"Merchant is not in the approved master. Select the original merchant.");
    const merchant=unique[0];
    const masterCode=registrationMerchantCode(merchant.code);
    if(suppliedCode&&reference!==suppliedCode&&registrationMerchantNameKey(reference)!==registrationMerchantNameKey(merchant.name))
      fail("Merchant Name and Merchant Code do not match the approved master.");
    if(row.requestedPickupId&&!registrationPickupId(row.requestedPickupId))
      fail("Pickup ID must follow PMMDD-CODE-###. Select it from the portal list.");
    const official=clean(row.officialWayId);
    const original=clean(row.sourceWayId);
    const legacyWay=clean(row.wayId);
    if(legacyWay&&!registrationPickupId(legacyWay)&&!registrationParcelSlot(legacyWay)&&!registrationOfficialWayId(legacyWay))
      fail("Use an approved Pickup ID, a portal-issued parcel slot, or an official DMMDD-CODE-###/#### Way ID.");
    for(const reference of [official,original,registrationOfficialWayId(legacyWay)?legacyWay:""].filter(Boolean)){
      const way=registrationOfficialWayId(reference);
      if(!way) fail("Delivery Way ID must follow DMMDD-CODE-### or DMMDD-CODE-####.");
      if(way!.code!==masterCode) fail("Delivery Way ID must carry the original merchant's approved code.");
      const expectedDay=row.pickupDate?.match(/^\d{4}-(\d{2})-(\d{2})$/)?.slice(1).join("");
      if(expectedDay&&way!.day!==expectedDay) fail("Delivery Way ID date does not match the pickup date.");
    }
    return {...row,merchantId:masterCode,merchantName:merchant.name,sourceWayId:original||official};
  });
}

type OsImportRoutingPreview = OsImportRow & {
  matchedPickupId: string;
  routingIssue: string;
};

export function buildOsImportPlan(
  rows: OsImportRow[],
  pickups: OsBulkPickup[],
  sequenceFloorByPickup: Record<string, number> = {},
  targetPickupId = "",
  pickupSlotStates?: ReadonlyMap<number,"EDITABLE"|"REGISTERED">,
) {
  const orderedPickups = pickups.filter(pickup => !targetPickupId || pickup.pickup_id === targetPickupId).sort((a, b) => b.pickup_id.length - a.pickup_id.length);
  const solePickup = orderedPickups.length === 1 ? orderedPickups[0] : undefined;
  const solePickupFloor = solePickup ? Math.max(0, Number(sequenceFloorByPickup[solePickup.pickup_id] || 0)) : 0;
  const solePickupCapacity = solePickup
    ? Math.max(Number(solePickup.expected_parcels || 0), Number(solePickup.verified_parcels || 0)) - solePickupFloor
    : 0;
  const solePickupDate = solePickup ? pickupDateToken(solePickup) : "";
  const isConsolidatedDeliverySheet = Boolean(
    solePickup
    && rows.length
    && rows.length <= solePickupCapacity
    && solePickupDate
    && rows.every((row) => !row.requestedPickupId && !row.pickupDate && /^D/i.test(clean(row.wayId)) && parcelReferenceDateToken(row.wayId) === solePickupDate),
  );

  // Consolidated OS sheets contain delivery references (DMMDD-merchant-sequence), not pickup IDs.
  // When exactly one pickup is eligible for that date and has enough authorized capacity, keep
  // those references as source evidence and allocate safe pickup-local parcel sequences.
  const pickupIdsByReference = new Set(pickups.map(pickup => pickup.pickup_id.toUpperCase()));
  const seenReferences = new Map<string, number>();

  const provisional = rows.map((row) => {
    const suppliedPickupId = clean(row.requestedPickupId);
    const date=clean(row.pickupDate);
    const wantedMerchant=routingKey(row.merchantId||row.merchantName);
    let wayId = clean(row.wayId) || suppliedPickupId;
    const deliveryReference = registrationOfficialWayId(wayId);
    if (deliveryReference) wayId = suppliedPickupId;
    const candidates = !wayId && date && wantedMerchant
      ? pickups.filter(candidate => !isConsolidatedBulkPickup(candidate)
        && registrationPickupDate(candidate.pickup_date, candidate.created_at) === date
        && pickupMerchantKeys(candidate).includes(wantedMerchant))
      : [];
    if (!wayId && targetPickupId) wayId = targetPickupId;
    if (!wayId && isConsolidatedDeliverySheet) wayId = solePickup!.pickup_id;
    if (!wayId && date && wantedMerchant) {
      const context = `${row.merchantName || row.merchantId} on ${date}`;
      if (candidates.length !== 1) return { row, pickup: undefined, explicitSequence: 0,
        issue: candidates.length
          ? `More than one pickup matches ${context}. Choose a Pickup ID.`
          : `No eligible pickup matches ${context}. Check the pickup date, merchant, and pickup filters.` };
      wayId = candidates[0].pickup_id;
    }
    const upperWayId = wayId.toUpperCase();
    let pickup: OsBulkPickup | undefined;
    let explicitSequence = 0;
    let hasExplicitSequence = false;

    for (const candidate of orderedPickups) {
      const pickupId = clean(candidate.pickup_id);
      const upperPickupId = pickupId.toUpperCase();
      if (upperWayId === upperPickupId) {
        pickup = candidate;
        break;
      }
      if (upperWayId.startsWith(`${upperPickupId}-`)) {
        const suffix = wayId.slice(pickupId.length + 1).trim();
        if (/^\d+$/.test(suffix)) {
          pickup = candidate;
          explicitSequence = Number(suffix);
          hasExplicitSequence = true;
          break;
        }
      }
    }

    if (!wayId) return { row, pickup: undefined, explicitSequence: 0, issue: "Enter a Pickup ID or provide the pickup date and merchant." };
    if (!pickup) return { row, pickup: undefined, explicitSequence: 0, issue: targetPickupId ? `Pickup reference ${wayId} does not match selected pickup ${targetPickupId}.` : `No eligible pickup matches reference ${wayId}.` };
    if(suppliedPickupId&&suppliedPickupId.toUpperCase()!==pickup.pickup_id.toUpperCase())
      return {row,pickup,explicitSequence,issue:"Pickup ID and Waybill ID refer to different pickups"};
    if(date&&registrationPickupDate(pickup.pickup_date,pickup.created_at)!==date)
      return {row,pickup,explicitSequence,issue:"Pickup date does not match the selected Pickup ID"};
    const originalWay=registrationOfficialWayId(row.sourceWayId)||registrationOfficialWayId(row.officialWayId)||deliveryReference;
    if(originalWay&&pickupDateToken(pickup)&&originalWay.day!==pickupDateToken(pickup))
      return {row,pickup,explicitSequence,issue:"Delivery Way ID date does not match the selected pickup"};
    const sequenceFloor = pickup ? Math.max(0, Number(sequenceFloorByPickup[pickup.pickup_id] || 0)) : 0;
    if (hasExplicitSequence && (!Number.isSafeInteger(explicitSequence) ||
        explicitSequence > Math.max(authorizedCount(pickup), sequenceFloor + rows.length))) {
      return { row, pickup, explicitSequence, issue: "Parcel sequence is outside the authorized or next upload range" };
    }
    const slotState = pickup.pickup_id === targetPickupId ? pickupSlotStates?.get(explicitSequence) : undefined;
    if (hasExplicitSequence && slotState === "REGISTERED") return {
      row, pickup, explicitSequence,
      issue: `Parcel sequence ${String(explicitSequence).padStart(3,"0")} is already registered for ${pickup.pickup_id}.`,
    };
    if (hasExplicitSequence && explicitSequence <= sequenceFloor && slotState !== "EDITABLE") return {
      row,
      pickup,
      explicitSequence,
      issue: `Parcel sequence ${String(explicitSequence).padStart(3, "0")} already belongs to an earlier upload for ${pickup?.pickup_id}`,
    };

    if (!wantedMerchant) return { row, pickup, explicitSequence, issue: "Merchant Name / Merchant ID is missing" };
    if (!isConsolidatedBulkPickup(pickup) && !pickupMerchantKeys(pickup).includes(wantedMerchant)) {
      const suggestion = candidates.length === 1 ? `. Select ${candidates[0].pickup_id} for this merchant` : "";
      return {
        row,
        pickup,
        explicitSequence,
        issue: `Merchant ${row.merchantName || row.merchantId} does not belong to pickup ${pickup.pickup_id}${suggestion}.`,
      };
    }
    const references = new Set([row.sourceWayId, row.officialWayId, row.wayId]
      .map(value => clean(value).toUpperCase()).filter(value => value && !pickupIdsByReference.has(value)));
    for (const reference of references) {
      const previous = seenReferences.get(reference);
      if (previous !== undefined) return { row, pickup, explicitSequence,
        issue: `Duplicate parcel reference ${reference} (also on row ${previous})` };
    }
    for (const reference of references) seenReferences.set(reference, row.sourceRowNumber);
    return { row, pickup, explicitSequence, issue: "" };
  });

  const issues: string[] = [];
  const batches: OsImportBatch[] = [];
  const previewBySourceRow = new Map<number, OsImportRoutingPreview>();
  const pickupIds = [...new Set(provisional.filter((item) => item.pickup && !item.issue).map((item) => item.pickup!.pickup_id))];

  for (const pickupId of pickupIds) {
    const group = provisional.filter((item) => item.pickup?.pickup_id === pickupId && !item.issue);
    const used = new Set<number>();
    for (const item of group) {
      if (!item.explicitSequence) continue;
      if (used.has(item.explicitSequence)) {
        item.issue = `Duplicate parcel sequence ${String(item.explicitSequence).padStart(3, "0")} for ${pickupId}`;
      } else {
        used.add(item.explicitSequence);
      }
    }
    if (pickupId === targetPickupId && pickupSlotStates) {
      for (const [sequence,state] of pickupSlotStates) {
        if (state === "REGISTERED") used.add(sequence);
      }
    }
    let nextSequence = Math.max(0, Number(sequenceFloorByPickup[pickupId] || 0)) + 1;
    const batchRows: OsImportRow[] = [];
    for (const item of group) {
      if (item.issue) continue;
      while (used.has(nextSequence)) nextSequence += 1;
      const targetSequence = item.explicitSequence || nextSequence++;
      used.add(targetSequence);
      const routed = { ...item.row, targetSequence };
      batchRows.push(routed);
      previewBySourceRow.set(item.row.sourceRowNumber, { ...routed, matchedPickupId: pickupId, routingIssue: "" });
    }
    if (batchRows.length) batches.push({ targetPickupId: pickupId, rows: batchRows.sort((a, b) => a.targetSequence - b.targetSequence) });
  }

  for (const item of provisional) {
    if (!item.issue) continue;
    issues.push(`Row ${item.row.sourceRowNumber}: ${item.issue}`);
    previewBySourceRow.set(item.row.sourceRowNumber, {
      ...item.row,
      matchedPickupId: "",
      routingIssue: item.issue,
    });
  }

  const previewRows = rows.map((row) => previewBySourceRow.get(row.sourceRowNumber) || {
    ...row,
    matchedPickupId: "",
    routingIssue: "",
  });
  return { batches, issues, previewRows };
}

function classifyRow(row: Omit<OsImportRow, "completionStatus" | "issues">) {
  const issues: string[] = [];
  if (!row.recipientName) issues.push("Receiver name is missing");
  if (!row.recipientPhone) issues.push("Receiver phone is missing");
  if (!row.city) issues.push("City / region is missing");
  if (!row.townshipProvider) issues.push("Township / provider is missing");
  const location = canonicalLocationPair(row.city, row.townshipProvider);
  if (row.city && !location.recognizedCity) issues.push("City / region is not in the approved dropdown list");
  if (row.townshipProvider && !location.recognizedTownship) issues.push("Township is not in the approved dropdown list");
  if (location.recognizedCity && location.recognizedTownship && !location.pairMatches) issues.push("Township does not belong to the selected City / region");
  const wardPostal = canonicalWardPostal(row.city, row.townshipProvider, row.ward, row.postalCode);
  if (row.requireWardPostal && wardPostal.coreRegion && !row.ward) issues.push("Ward / Village Tract is required for Yangon, Mandalay, and Naypyitaw");
  if (row.requireWardPostal && wardPostal.coreRegion && !row.postalCode) issues.push("Postal Code is required for Yangon, Mandalay, and Naypyitaw");
  if ((row.ward || row.postalCode) && !wardPostal.recognized) issues.push("Ward and Postal Code do not match the selected City and Township");
  if (row.actualWeight === "" || row.actualWeight <= 0) issues.push("Actual weight must be greater than zero");
  if (!row.deliveryAddress) issues.push("Receiver address is missing");
  if (!REGISTRATION_SERVICES.some((value) => value === row.serviceType)) issues.push("Service type is not recognized");
  if (!REGISTRATION_AMOUNT_TYPES.some((value) => value === row.paymentType)) issues.push("Payment type is not recognized");
  if (!REGISTRATION_TIERS.some((value) => value === row.merchantTier)) issues.push("Merchant tier is not recognized");
  if (row.paymentType === "EXACT_COLLECTION_AMOUNT" && row.exactCollection === "" && row.itemPrice === "" && row.osSetPrice === "") issues.push("Exact collection amount is missing");
  if (row.handoffStationCode === "OTHER" && (row.handoffStationName.length < 3 || row.handoffStationName === DATA_ENTRY_HANDOFF_STATIONS.find(({code})=>code==="OTHER")?.name)) issues.push("Enter the actual highway station name");
  return { issues, completionStatus: issues.length ? "PARTIAL" as const : "COMPLETE" as const };
}

function findRegistrationHeader(matrix: unknown[][]) {
  let bestIndex = -1;
  let bestColumns = new Map<ColumnKey, number>();
  matrix.slice(0, 25).forEach((values, rowIndex) => {
    const columns = new Map<ColumnKey, number>();
    values.forEach((value, columnIndex) => {
      const key = identifyColumn(value);
      if (key && !columns.has(key)) columns.set(key, columnIndex);
    });
    if (columns.size > bestColumns.size) {
      bestIndex = rowIndex;
      bestColumns = columns;
    }
  });
  return { bestIndex, bestColumns };
}

export function selectRegistrationUploadSheet(workbook: import("xlsx").WorkBook, xlsx: typeof import("xlsx")) {
  if (workbook.Sheets[REGISTRATION_SHEET]) return REGISTRATION_SHEET;
  return workbook.SheetNames.find(name => {
    const sheet = workbook.Sheets[name];
    if (!sheet?.["!ref"]) return false;
    const range = xlsx.utils.decode_range(sheet["!ref"]);
    range.e.r = Math.min(range.e.r, range.s.r + 24);
    const preview = xlsx.utils.sheet_to_json<unknown[]>(sheet, { header:1, defval:"", raw:false, range });
    return findRegistrationHeader(preview).bestColumns.size >= 6;
  }) ?? workbook.SheetNames[0];
}

class EmptyRegistrationTemplateError extends Error {}

export function parseOsImportMatrix(matrix: unknown[][], csv = false, defaultPickupDate = "") {
  const { bestIndex, bestColumns } = findRegistrationHeader(matrix);
  if (bestIndex < 0 || bestColumns.size < 6) throw new Error("The Britium Data Entry header row was not found.");

  const templateHeaders = new Set(matrix[bestIndex].map(normalized));
  const ownHeader = bestColumns.has("standardDeliveryCharge") || templateHeaders.has(normalized(registrationHeaders.get("exactCollection")));
  const strictMaster = templateHeaders.has(normalized(registrationHeaders.get("wayId")))
    || templateHeaders.has(normalized("ပါဆယ်စာရင်းသွင်းစဉ် ID\n(Import Parcel Slot)"));
  const missingHeaders = REGISTRATION_COLUMN_KEYS
    .filter((key) => !bestColumns.has(key))
    .map((key) => registrationHeaders.get(key)!);
  const missingBulkRoutingHeaders = BULK_ROUTING_COLUMN_KEYS
    .filter(key=>!bestColumns.has(key) &&
      !(key==="wayId"&&(bestColumns.has("pickupId")||bestColumns.has("pickupDate")||bestColumns.has("officialWayId"))) &&
      !(key==="merchantName"&&bestColumns.has("merchantId")))
    .map((key) => registrationHeaders.get(key)!);
  const rows: OsImportRow[] = [];
  // A v16 workbook may carry its pickup, merchant and routing defaults through all 500 slots.
  // Only rows with parcel-level data are registrations. Keep partial drafts, including explicit zero amounts.
  const parcelFields = new Set<ColumnKey>([
    "officialWayId","sourceWayId","recipientName","recipientPhone","deliveryAddress","streetName",
    "houseNumber","addressRemarks","actualWeight","lengthCm","widthCm","heightCm","itemPrice",
    "exactCollection","collectionOverride","remarks",
  ]);
  const calculatedFields = new Set<ColumnKey>([
    "serial","pickupDate","pickupYear","pickupMonth","pickupDay","volumeCbm","volumetricWeight",
    "billableWeight","standardDeliveryCharge","weightSurcharge","cbmDelivery","idStatus","weightPreview","tariffStatus",
  ]);
  const pickupHints = ["Select Pickup ID","No authorized pickup"];
  const officialWayHint = "Assigned on save";
  const stationHint = "Select highway bus stop if needed";
  const usesRegistrationTemplate = ownHeader || strictMaster;
  const candidateColumns = [...bestColumns].filter(([key]) =>
    usesRegistrationTemplate ? parcelFields.has(key) : !calculatedFields.has(key));
  let targetSequence = 0;
  matrix.slice(bestIndex + 1).forEach((values, offset) => {
    if (!candidateColumns.some(([key,column]) => {
      const value = clean(values[column]);
      return value && !(key === "pickupId" && pickupHints.includes(value))
        && !(key === "officialWayId" && value === officialWayHint)
        && !(key === "handoffStationName" && value === stationHint);
    })) return;
    targetSequence += 1;
    const value = (key: ColumnKey) => {
      const index = bestColumns.get(key);
      return index === undefined ? "" : csv && ownHeader ? unescapeRegistrationCsvCell(values[index]) : values[index];
    };
    const amount = (key: ColumnKey) => {
      const parsed = parseAmount(value(key));
      if (clean(value(key)) && (parsed === "" || !Number.isSafeInteger(parsed))) {
        throw new Error(`Row ${bestIndex + offset + 2}: ${registrationHeaders.get(key)?.split("\n").pop()} must be a non-negative whole MMK amount.`);
      }
      return parsed;
    };
    const itemPrice = amount("itemPrice");
    const osSetPrice = amount("osSetPrice");
    const rawAddress = clean(value("deliveryAddress"));
    const addressParts = {
      houseNumber:clean(value("houseNumber")),streetName:clean(value("streetName")),addressRemarks:clean(value("addressRemarks")),
    };
    const rawWard = clean(value("ward"));
    const rawPostal = clean(value("postalCode"));
    // Recover the canonical City/Township from the address/ward/postal evidence
    // before classification. This removes the need for operators to repair a
    // missing or malformed Township / Provider cell row by row.
    const postalEvidence = resolvePostalCode(
      [rawAddress, rawWard, rawPostal, value("city")].filter(Boolean).join(", "),
      value("townshipProvider"),
    );
    const city = value("city") || postalEvidence.region;
    const providedLocation = canonicalLocationPair(city, value("townshipProvider"));
    const location = providedLocation.recognizedTownship
      ? providedLocation
      : canonicalLocationPair(city, postalEvidence.township || value("townshipProvider"));
    const wardPostal = canonicalWardPostal(location.city, location.township, rawWard || postalEvidence.quarter, rawPostal || (!rawWard ? postalEvidence.postalCode : ""));
    if(strictMaster){
      const providedCity=clean(value("city"));
      const providedTown=clean(value("townshipProvider"));
      const selected=canonicalLocationPair(providedCity,providedTown);
      if(providedCity&&!POSTAL_CODE_REGIONS.some(([en,mm])=>[en,mm,`${en} / ${mm}`].some(name=>routingKey(name)===routingKey(providedCity))))
        throw new Error(`Row ${bestIndex+offset+2}: Select a Region / State from the approved location master.`);
      if(providedTown&&(!selected.recognizedTownship||providedCity&&!selected.pairMatches))
        throw new Error(`Row ${bestIndex+offset+2}: Township does not match the approved region and township list.`);
      if((rawWard||rawPostal)&&!canonicalWardPostal(location.city,location.township,rawWard,rawPostal).recognized)
        throw new Error(`Row ${bestIndex+offset+2}: Ward and Postal Code must match the approved township and region.`);
    }
    const stationName = clean(value("handoffStationName"));
    const suppliedStationName = stationName === stationHint ? "" : stationName;
    const namedStation = DATA_ENTRY_HANDOFF_STATIONS.find(({ name }) => routingKey(name) === routingKey(suppliedStationName));
    const handoffStationCode = clean(value("handoffStationCode")).toUpperCase() || namedStation?.code || (suppliedStationName ? "OTHER" : "");
    const provider = clean(value("serviceProvider")).toUpperCase();
    if (provider && !REGISTRATION_PROVIDERS.includes(provider)) {
      throw new Error(`Row ${bestIndex + offset + 2}: Service provider is not recognized.`);
    }
    if (handoffStationCode && !DATA_ENTRY_HANDOFF_STATIONS.some(({ code }) => code === handoffStationCode)) {
      throw new Error(`Row ${bestIndex + offset + 2}: Highway station code is not recognized.`);
    }
    const merchantId=clean(value("merchantId"));
    const name=clean(value("merchantName"));
    const disambiguation=name.match(/^(.*) \[([^\]]+)\]$/);
    if(disambiguation&&merchantId&&routingKey(disambiguation[2])!==routingKey(merchantId)){
      throw new Error(`Row ${bestIndex + offset + 2}: Merchant Name and Merchant ID do not match.`);
    }
    const merchantName=disambiguation?.[1]||name||merchantId;
    const dateParts=["pickupYear","pickupMonth","pickupDay"].map(key=>clean(value(key as ColumnKey)));
    const hasDateParts=dateParts.some(Boolean);
    if(hasDateParts&&!dateParts.every(part=>/^\d+$/.test(part))){
      throw new Error(`Row ${bestIndex + offset + 2}: Select the pickup year, month and day.`);
    }
    const date=hasDateParts
      ? dateParts.map((part,index)=>part.padStart(index===0?4:2,"0")).join("-")
      : registrationDateText(value("pickupDate"))||defaultPickupDate;
    const readDimension=(key:ColumnKey)=>{
      const raw=value(key);
      const amount=parseAmount(raw);
      if(clean(raw)&&(amount===""||amount<=0)) throw new Error(`Row ${bestIndex+offset+2}: enter a positive dimension in cm.`);
      return amount;
    };
    const collectionPricing:RegistrationCollectionInputs={
      lengthCm:readDimension("lengthCm"),widthCm:readDimension("widthCm"),heightCm:readDimension("heightCm"),
      usePublishedBase: bestColumns.has("standardDeliveryCharge") && osSetPrice === "",
      packageCount:amount("packageCount"),cbmRateMmk:amount("cbmRateMmk"),collectionOverride:amount("collectionOverride"),
    };
    try{registrationCollectionPricing(collectionPricing);}
    catch(error){throw new Error(`Row ${bestIndex+offset+2}: ${(error as Error).message}`);}
    if(date&&!isRegistrationDate(date)){
      throw new Error(`Row ${bestIndex + offset + 2}: Choose the Pickup Date in YYYY-MM-DD format.`);
    }
    const base = {
      wayId: clean(value("wayId")) || (!strictMaster ? clean(value("officialWayId")) : ""),
      merchantName,
      merchantId:merchantId||disambiguation?.[2],
      collectionPricing,
      registrationHandoff: { provider: clean(value("handoffProvider")), site: clean(value("receivingSite")), branch: clean(value("originBranch")) },
      officialWayId:strictMaster&&clean(value("officialWayId"))!==officialWayHint?clean(value("officialWayId")):undefined,
      pickupDate:date,
      requestedPickupId:pickupHints.includes(clean(value("pickupId")))?undefined:clean(value("pickupId")),
      targetSequence,
      sourceRowNumber: bestIndex + offset + 2,
      requireWardPostal: bestColumns.has("ward") || bestColumns.has("postalCode"),
      recipientName: clean(value("recipientName")),
      recipientPhone: parsePhone(value("recipientPhone"),bestIndex+offset+2),
      city: location.city,
      townshipProvider: location.township,
      ward: wardPostal.ward,
      postalCode: wardPostal.postalCode,
      actualWeight: parseAmount(value("actualWeight")),
      addressParts,
      deliveryAddress: registrationAddress(addressParts,{
        ward:clean(value("ward"))||wardPostal.ward,township:clean(value("townshipProvider"))||location.township,
        region:clean(value("city"))||location.city,postal:wardPostal.postalCode||rawPostal,
      },rawAddress),
      serviceType: normalizeServiceType(value("serviceType")),
      paymentType: normalizePaymentType(value("paymentType"), merchantId||merchantName),
      itemPrice,
      osSetPrice,
      merchantTier: normalizeTier(value("merchantTier")),
      serviceProvider: provider,
      sourceWayId: clean(value("sourceWayId")),
      exactCollection: normalizePaymentType(value("paymentType"), merchantId||merchantName)==="EXACT_COLLECTION_AMOUNT"
        ? (collectionPricing.collectionOverride === "" ? amount("exactCollection") : collectionPricing.collectionOverride ?? "")
        : amount("exactCollection"),
      cbmSurcharge: amount("cbmSurcharge"),
      otherSurcharge: amount("otherSurcharge"),
      handoffStationCode,
      handoffStationName: suppliedStationName || (handoffStationCode==="OTHER"?"":DATA_ENTRY_HANDOFF_STATIONS.find(({code})=>code===handoffStationCode)?.name || ""),
      remarks: clean(value("remarks")),
    };
    const classification = classifyRow(base);
    rows.push({ ...base, ...classification });
  });
  if (!rows.length) {
    throw new EmptyRegistrationTemplateError("The template is empty. Enter at least one parcel on row 2 or below before uploading.");
  }
  if (rows.length > MAX_BULK_UPLOAD_ROWS) throw new Error(`Import no more than ${MAX_BULK_UPLOAD_ROWS} rows in one spreadsheet.`);
  return { rows, missingHeaders, missingBulkRoutingHeaders, headerRowNumber: bestIndex + 1 };
}


class SavedRegistrationReportError extends Error {}

// Accept warehouse inventory directly, while retaining the standard template parser.
export function parseUploadMatrix(matrix: unknown[][], csv = false, defaultPickupDate = "") {
  const { bestIndex, bestColumns } = findRegistrationHeader(matrix);
  const headers = matrix[bestIndex] ?? [];
  if (headers.some(value => normalized(value) === "registration saved time")) {
    const reportError = () => new SavedRegistrationReportError("This is a saved registration report. Open a saved parcel from the Registration Grid, or use the registration template for new parcels.");
    if (!bestColumns.has("standardDeliveryCharge")) throw reportError();
    const auditHeaders = new Set(REGISTRATION_AUDIT_HEADERS.map(normalized));
    const auditColumns = headers.flatMap((header,index) => auditHeaders.has(normalized(header)) ? [index] : []);
    const skippedSavedReportRows: number[] = [];
    const importMatrix = matrix.map((row,index) => {
      if (index <= bestIndex || !auditColumns.some(column => clean(row[column]))) return row;
      skippedSavedReportRows.push(index + 1);
      return [];
    });
    if (skippedSavedReportRows.length) {
      try {
        return { ...parseOsImportMatrix(importMatrix, csv, defaultPickupDate), convertedInventory: false, skippedSavedReportRows };
      } catch (error) {
        if (error instanceof EmptyRegistrationTemplateError) throw reportError();
        throw error;
      }
    }
  }
  if (matrix.slice(0, 25).some((row) => row.some(value => value === registrationHeaders.get("exactCollection") || identifyColumn(value) === "standardDeliveryCharge"))) {
    return { ...parseOsImportMatrix(matrix, csv, defaultPickupDate), convertedInventory: false };
  }
  const inventoryHeader = matrix.slice(0,30).findIndex((values) => {
    const keys = new Set(values.map(identifyInboundManifestColumn).filter(Boolean));
    return ["wayId","merchantName","recipientName","recipientPhone","recipientTown","deliveryAddress","finalCod"].every((key) => keys.has(key as InboundManifestColumn));
  });
  if (inventoryHeader < 0) return {...parseOsImportMatrix(matrix, csv, defaultPickupDate), convertedInventory:false};
  const wayColumn=matrix[inventoryHeader].findIndex((value)=>identifyInboundManifestColumn(value)==="wayId");
  const sourceRows=new Map<string,number>();
  matrix.slice(inventoryHeader+1).forEach((values,offset)=>{
    if(!values.some((value)=>clean(value))) return;
    const wayId=clean(values[wayColumn]).toUpperCase();
    const sourceRow=inventoryHeader+offset+2;
    if(!wayId) throw new Error(`Row ${sourceRow}: Way ID is required. No rows were imported.`);
    if(sourceRows.has(wayId)) throw new Error(`Duplicate Way ID ${wayId} at rows ${sourceRows.get(wayId)} and ${sourceRow}. No rows were imported.`);
    sourceRows.set(wayId,sourceRow);
  });
  const converted=convertInboundManifestMatrix(matrix);
  const parsed=parseOsImportMatrix(converted.matrix, false, defaultPickupDate);
  return {...parsed,convertedInventory:true,rows:parsed.rows.map((row)=>({...row,sourceRowNumber:sourceRows.get(clean(row.wayId).toUpperCase())!}))};
}

export async function enrichImportRecipients(
  rows: OsImportRow[],
  lookup: (phone: string, signal: AbortSignal) => Promise<RecipientHistory[]>,
  budgetMs = 8000,
) {
  const candidates = rows.flatMap((row, index) => {
    const phone = primaryRegistrationPhone(row.recipientPhone);
    return phone.length >= 6 && !(row.recipientName && row.deliveryAddress && row.townshipProvider)
      ? [{ row, index, phone }] : [];
  });
  if (!candidates.length) return { rows, matched: 0, failures: 0 };

  const completed = [...rows];
  const pending = new Map<string, Promise<RecipientHistory[]>>();
  const controller = new AbortController();
  let cursor = 0;
  let matched = 0;
  let failures = 0;
  let finished = 0;
  const worker = async () => {
    while (!controller.signal.aborted && cursor < candidates.length) {
      const { row, index, phone } = candidates[cursor++];
      try {
        if (!pending.has(phone)) pending.set(phone, lookup(phone, controller.signal));
        const [history] = await pending.get(phone)!;
        if (controller.signal.aborted) return;
        if (!history) continue;
        const deliveryAddress = row.deliveryAddress || clean(history.recipient_address);
        const postal = resolvePostalCode(deliveryAddress, row.townshipProvider || history.township);
        const city = row.city || postal.region || clean(history.region_state || history.city);
        const townshipProvider = row.townshipProvider || postal.township || clean(history.township);
        const ward = canonicalWardPostal(city,townshipProvider,row.ward || postal.quarter,row.postalCode || postal.postalCode);
        const base = { ...row, recipientName:row.recipientName || clean(history.recipient_name), deliveryAddress,
          city,townshipProvider,ward:ward.ward,postalCode:ward.postalCode };
        completed[index] = { ...base, ...classifyRow(base) };
        matched += 1;
      } catch {
        if (!controller.signal.aborted) failures += 1;
      } finally {
        if (!controller.signal.aborted) finished += 1;
      }
    }
  };

  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<void>(resolve => {
    timer = setTimeout(() => {
      controller.abort();
      resolve();
    }, budgetMs);
  });
  try {
    await Promise.race([Promise.all(Array.from({length:Math.min(4,candidates.length)},worker)), deadline]);
  } finally {
    clearTimeout(timer);
  }
  return { rows: completed, matched, failures: failures + candidates.length - finished };
}

function pickupMerchantKeys(pickup: OsBulkPickup) {
  return [pickup.merchant_code, pickup.merchant_id, pickup.merchant_name].map(routingKey).filter(Boolean);
}

function authorizedCount(pickup: OsBulkPickup) {
  return Math.max(Number(pickup.expected_parcels || 0), Number(pickup.verified_parcels || 0));
}

export async function downloadRegistrationXlsxTemplate({
  loadMerchants, pickups = [], sequenceFloorByPickup = {}, defaultPickupDate, tariffs,
}: {
  loadMerchants: () => Promise<RegistrationMerchant[]>;
  pickups?: OsBulkPickup[];
  sequenceFloorByPickup?: Record<string, number>;
  defaultPickupDate?: string;
  tariffs?: DataEntryProviderTariffOption[];
}) {
  const [directory,handoffOptions,streets,weightTariffs] = await Promise.all([
    loadMerchants(),loadRegistrationHandoffOptions().catch(() => undefined),loadRegistrationStreetMaster().catch(() => []), loadRegistrationWeightTariffs().catch(() => []),
  ]);
  const allocatedWays: Array<{pickupId:string;sequence:number;wayId:string}>=[];
  let allocationsAvailable=true;
  for(let offset=0;offset<pickups.length&&allocationsAvailable;offset+=40){
    const ids=pickups.slice(offset,offset+40).map(pickup=>pickup.pickup_id);
    for(let start=0;;start+=1000){
      const {data,error}=await (supabase as any).from("be_pickup_parcel_verifications")
        .select("pickup_id,parcel_sequence,delivery_way_id")
        .in("pickup_id",ids).not("delivery_way_id","is",null)
        .order("pickup_id").order("parcel_sequence").order("id").range(start,start+999);
      if(error){allocationsAvailable=false;break;}
      for(const row of data??[]) allocatedWays.push({pickupId:row.pickup_id,sequence:Number(row.parcel_sequence),wayId:row.delivery_way_id});
      if(!data||data.length<1000) break;
    }
  }
  const bytes = await registrationXlsx([], {
    allocatedWays,
    pickups:pickups.map(pickup=>({
      id:pickup.pickup_id,date:registrationPickupDate(pickup.pickup_date,pickup.created_at),
      code:pickup.merchant_code||pickup.merchant_id,name:pickup.merchant_name,floor:sequenceFloorByPickup[pickup.pickup_id]||pickup.registered_parcels||0,
      consolidated:isConsolidatedBulkPickup(pickup),
    })),
    merchants:directory,defaultPickupDate,handoffOptions,streets,tariffs,weightTariffs,
  });
  downloadBlob("Britium_Registration_Template_v16.xlsx", new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  return [
    !weightTariffs.length?"Operational weight tariffs were unavailable for the workbook preview. Use Calculate in the portal.":"",
    !allocationsAvailable?"Saved Waybill IDs could not be loaded. The portal will confirm IDs on upload.":"",
    !handoffOptions?"Optional handoff dropdowns are unavailable.":"",
    !streets.length?"Type the street name directly in the template. The street dropdown is optional.":"",
  ].filter(Boolean).join(" ");
}

export default function DataEntryOsBulkImport({ pickups, selectedPickupId, sequenceFloorByPickup = {}, busy = false, open, setOpen, tariffs, onPickupChange, onApply, pickupSlotStates, onDownloadPickupDrafts, onOpenSavedRegistration, lookupRecipient, loadMerchants }: Props) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const converterInputRef = useRef<HTMLInputElement | null>(null);
  const [filename, setFilename] = useState("");
  const [rows, setRows] = useState<OsImportRow[]>([]);
  const [missingHeaders, setMissingHeaders] = useState<string[]>([]);
  const [missingBulkRoutingHeaders, setMissingBulkRoutingHeaders] = useState<string[]>([]);
  const [fileBusy, setFileBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [savedReportRejected, setSavedReportRejected] = useState(false);
  const [skippedSavedReportRows, setSkippedSavedReportRows] = useState<number[]>([]);
  const [scope, setScope] = useState<"ALL_OS" | "DEDICATED_OS">("ALL_OS");
  const [merchantFilter, setMerchantFilter] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [defaultPickupDate, setDefaultPickupDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [pickupStatus, setPickupStatus] = useState<"ALL" | "COMPLETE" | "PARTIAL">("ALL");
  const [rowStatus, setRowStatus] = useState<"ALL" | "COMPLETE" | "PARTIAL">("ALL");
  const [targetPickupId, setTargetPickupId] = useState(selectedPickupId);
  const [stageMatchedOnly, setStageMatchedOnly] = useState(false);
  const [skipPhotoReview, setSkipPhotoReview] = useState(false);
  const [photoBypassReason, setPhotoBypassReason] = useState("");
  const bulkMode = selectedPickupId === BULK_UPLOAD_PICKUP_ID;

  useEffect(() => setTargetPickupId(bulkMode ? BULK_UPLOAD_PICKUP_ID : selectedPickupId), [bulkMode, selectedPickupId]);

  useEffect(() => {
    if (bulkMode) setScope("ALL_OS");
  }, [bulkMode]);

  useEffect(() => {
    if (!open || scope !== "DEDICATED_OS" || merchantFilter) return;
    if (bulkMode) return;
    const selected = pickups.find((pickup) => pickup.pickup_id === selectedPickupId);
    if (selected) setMerchantFilter(selected.merchant_code || selected.merchant_id || selected.merchant_name);
  }, [bulkMode, merchantFilter, open, pickups, scope, selectedPickupId]);

  const merchants = useMemo(() => {
    const map = new Map<string, string>();
    for (const pickup of pickups) {
      const id = pickup.merchant_code || pickup.merchant_id || pickup.merchant_name;
      if (id) map.set(id, pickup.merchant_name || id);
    }
    return [...map.entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  }, [pickups]);

  const eligiblePickups = useMemo(() => {
    return pickups.filter((pickup) => {
      if (!registrationPickupId(pickup.pickup_id)) return false;
      const merchantMatch = scope === "ALL_OS" || pickupMerchantKeys(pickup).includes(routingKey(merchantFilter));
      const pickupDate = registrationPickupDate(pickup.pickup_date, pickup.created_at);
      const dateMatch = (!fromDate && !toDate) || Boolean(pickupDate
        && (!fromDate || pickupDate >= fromDate) && (!toDate || pickupDate <= toDate));
      const complete = authorizedCount(pickup) > 0 && pickup.registered_parcels >= authorizedCount(pickup);
      const statusMatch = pickupStatus === "ALL" || (pickupStatus === "COMPLETE" ? complete : !complete);
      return merchantMatch && dateMatch && statusMatch;
    });
  }, [fromDate, merchantFilter, pickupStatus, pickups, scope, toDate]);

  const selectedRows = useMemo(
    () => rows.filter((row) => rowStatus === "ALL" || row.completionStatus === rowStatus),
    [rowStatus, rows],
  );
  const selectedTarget = bulkMode ? undefined : eligiblePickups.find(pickup => pickup.pickup_id === targetPickupId);
  const hasSelectedTarget = Boolean(selectedTarget);
  const selectedTargetComplete = selectedTarget && authorizedCount(selectedTarget) > 0
    && selectedTarget.registered_parcels >= authorizedCount(selectedTarget);
  const importPlan = useMemo(
    () => buildOsImportPlan(selectedRows, bulkMode || hasSelectedTarget ? eligiblePickups : [],
      sequenceFloorByPickup, bulkMode ? "" : targetPickupId, targetPickupId === selectedPickupId ? pickupSlotStates : undefined),
    [bulkMode, pickupSlotStates, eligiblePickups, hasSelectedTarget, selectedPickupId, selectedRows, sequenceFloorByPickup, targetPickupId],
  );
  useEffect(() => setStageMatchedOnly(false), [fromDate, merchantFilter, pickupStatus, rowStatus, scope, targetPickupId, toDate]);

  const previewRows = importPlan.previewRows;
  const routedRows = useMemo(() => importPlan.batches.flatMap(batch => batch.rows), [importPlan.batches]);
  const completeCount = rows.filter((row) => row.completionStatus === "COMPLETE").length;
  const partialCount = rows.length - completeCount;
  const targetReady = !busy && !missingHeaders.length && (!importPlan.issues.length || stageMatchedOnly)
    && Boolean(importPlan.batches.length)
    && (bulkMode ? !missingBulkRoutingHeaders.length : hasSelectedTarget && targetPickupId === selectedPickupId);

  async function parseFile(file?: File) {
    if (!file) return;
    setFileBusy(true);
    setMessage("");
    setFilename("");
    setRows([]);
    setRowStatus("ALL");
    setStageMatchedOnly(false);
    setSavedReportRejected(false);
    setSkippedSavedReportRows([]);
    setMissingHeaders([]);
    setMissingBulkRoutingHeaders([]);
    try {
      if (!/\.(xlsx|xls|csv)$/i.test(file.name)) throw new Error("Choose an XLSX, XLS, or CSV file.");
      if (file.size > 15 * 1024 * 1024) throw new Error("The spreadsheet is larger than 15 MB.");
      const XLSX = await import("xlsx");
      const csv = /\.csv$/i.test(file.name);
      const workbook = XLSX.read(await file.arrayBuffer(), { type: "array", cellDates: true, raw: csv, codepage: 65001 });
      const sheetName = selectRegistrationUploadSheet(workbook, XLSX);
      if (!sheetName) throw new Error("The workbook has no worksheet.");
      const sheet=workbook.Sheets[sheetName];
      const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: "", raw: false });
      const { bestIndex: headerIndex, bestColumns } = findRegistrationHeader(matrix);
      const dateIndex = bestColumns.get("pickupDate") ?? -1;
      if(!csv && dateIndex>=0){
        for(let index=headerIndex+1;index<matrix.length;index++){
          const cell=sheet[XLSX.utils.encode_cell({r:index,c:dateIndex})];
          if(cell?.v instanceof Date) matrix[index][dateIndex]=cell.v;
          else if(cell?.t==="n"&&typeof cell.v==="number"&&cell.v>=1&&cell.v<=2958465){
            const date=XLSX.SSF.parse_date_code(cell.v,{date1904:workbook.Workbook?.WBProps?.date1904});
            if(date) matrix[index][dateIndex]=`${String(date.y).padStart(4,"0")}-${String(date.m).padStart(2,"0")}-${String(date.d).padStart(2,"0")}`;
          }
        }
      }
      const finalIndex = bestColumns.get("collectionOverride") ?? -1;
      if(!csv&&finalIndex>=0){
        for(let index=headerIndex+1;index<matrix.length;index++){
          const formula=sheet[XLSX.utils.encode_cell({r:index,c:finalIndex})]?.f;
          if(isRegistrationCollectionPreviewFormula(formula)) matrix[index][finalIndex]="";
        }
      }
      const batchDate = registrationDateText(workbook.Sheets["Batch Setup"]?.B2?.v) || defaultPickupDate;
      const parsed = parseUploadMatrix(matrix, csv, batchDate);
      const hasHandoff=parsed.rows.some(row => Object.values(row.registrationHandoff ?? {}).some(Boolean));
      const [directory, handoffOptions] = await Promise.all([loadMerchants(), hasHandoff ? loadRegistrationHandoffOptions() : null]);
      const verifiedRows=validateRegistrationIdentities(parsed.rows,directory).map(row => {
        if (!handoffOptions || !row.registrationHandoff || !Object.values(row.registrationHandoff).some(Boolean)) {
          return {...row, registrationHandoff:undefined};
        }
        try { return {...row, registrationHandoff:resolveRegistrationHandoff(row.registrationHandoff,handoffOptions)}; }
        catch (error) { throw new Error(`Row ${row.sourceRowNumber}: ${(error as Error).message}`); }
      });
      setFilename(file.name);
      if (lookupRecipient) setMessage("Spreadsheet read. Checking customer history…");
      const filled = lookupRecipient ? await enrichImportRecipients(verifiedRows, lookupRecipient) : { rows:verifiedRows, matched:0, failures:0 };
      setRows(filled.rows);
      setSkippedSavedReportRows(parsed.skippedSavedReportRows ?? []);
      setMissingHeaders(parsed.missingHeaders);
      setMissingBulkRoutingHeaders(parsed.missingBulkRoutingHeaders);
      const incomplete = filled.rows.filter((row) => row.completionStatus === "PARTIAL").length;
      setMessage(`${parsed.convertedInventory ? "Inventory format recognized and converted automatically. " : ""}Loaded ${parsed.rows.length} row(s): ${parsed.rows.length - incomplete} complete, ${incomplete} partial. Customer history filled ${filled.matched} row(s).${filled.failures ? ` Lookup unavailable for ${filled.failures} row(s). Review those details manually.` : ""} Explicit zero Final COD is preserved.`);
    } catch (error: any) {
      setFilename("");
      setRows([]);
      setMissingHeaders([]);
      setMissingBulkRoutingHeaders([]);
      setSavedReportRejected(error instanceof SavedRegistrationReportError);
      setMessage(error?.message || "The spreadsheet could not be read.");
    } finally {
      setFileBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  async function convertInboundManifest(file?: File) {
    if (!file) return;
    setFileBusy(true);
    setMessage("");
    try {
      if (!/\.xlsx?$/i.test(file.name)) throw new Error("Choose the Inbound Manifest XLSX file.");
      if (file.size > 15 * 1024 * 1024) throw new Error("The spreadsheet is larger than 15 MB.");
      const XLSX = await import("xlsx");
      const workbook = XLSX.read(await file.arrayBuffer(), { type: "array", cellDates: true, raw: false });
      const sheetName = workbook.SheetNames[0];
      if (!sheetName) throw new Error("The workbook has no worksheet.");
      const sheet=workbook.Sheets[sheetName];
      const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: "", raw: false });
      const converted = convertInboundManifestMatrix(matrix);
      const worksheet = XLSX.utils.aoa_to_sheet(converted.matrix);
      worksheet["!cols"] = [18, 22, 22, 18, 32, 36, 48, 16, 72, 18, 17, 30, 16, 16, 16, 30].map((wch) => ({ wch }));
      worksheet["!autofilter"] = { ref: `A1:P${converted.rowCount + 1}` };
      const outputWorkbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(outputWorkbook, worksheet, "Data Entry");
      const bytes = XLSX.write(outputWorkbook, { type: "array", bookType: "xlsx", compression: true });
      downloadBlob(
        convertedInboundFilename(file.name),
        new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
      );
      setMessage(
        `Converted ${converted.rowCount} row(s): ${converted.exactPostalMatches} exact postal matches, ${converted.townshipOnlyMatches} township matches, ${converted.unresolvedLocations} unresolved. Attach the downloaded file here; core-area unresolved addresses will use the existing Google validation queue.`,
      );
    } catch (error: any) {
      setMessage(error?.message || "The Inbound Manifest could not be converted.");
    } finally {
      setFileBusy(false);
      if (converterInputRef.current) converterInputRef.current.value = "";
    }
  }

  function downloadCsvTemplate() {
    downloadBlob("Britium_Registration_Template_v16.csv", new Blob([registrationCsv([])], { type: "text/csv;charset=utf-8" }));
  }

  async function downloadRegistrationMasterData() {
    setFileBusy(true);
    setMessage("");
    try {
      const [xlsx, directory] = await Promise.all([import("xlsx"), loadMerchants()]);
      const workbook = registrationMasterDataWorkbook(xlsx, directory);
      xlsx.writeFile(workbook, "Britium_Registration_Master_Data.xlsx", { compression: true });
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Unable to download registration master data.");
    } finally {
      setFileBusy(false);
    }
  }

  async function downloadXlsxTemplate() {
    setFileBusy(true);
    setMessage("");
    try {
      const notes = await downloadRegistrationXlsxTemplate({
        loadMerchants, pickups: eligiblePickups, sequenceFloorByPickup, defaultPickupDate, tariffs,
      });
      setSavedReportRejected(false);
      setMessage(["Template download started. Fill it in, then use Choose Excel File to upload it.", notes].filter(Boolean).join(" "));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "The Excel template could not be created.");
    } finally {
      setFileBusy(false);
    }
  }

  async function recoverPickupDrafts() {
    if(!onDownloadPickupDrafts) return;
    setFileBusy(true);
    try {
      setMessage(await onDownloadPickupDrafts());
    } finally {
      setFileBusy(false);
    }
  }

  async function applyRows() {
    if (!targetReady) return;
    if (skipPhotoReview && photoBypassReason.trim().length < 10) {
      setMessage("Enter a clear reason of at least 10 characters for using OS softcopy instead of picker photos.");
      return;
    }
    const explicitPickupSequences = !bulkMode && routedRows.some(row =>
      row.requestedPickupId || row.pickupDate || row.officialWayId || row.sourceWayId || row.wayId);
    setFileBusy(true);
    setMessage("");
    try {
      await onApply({
        fileName: filename,
        targetPickupId,
        mode: bulkMode ? "BULK_UPLOAD" : "SINGLE_PICKUP",
        batches: importPlan.batches,
        rows: routedRows,
        sourceRowCount: rows.length,
        explicitPickupSequences,
        skipPhotoReview,
        photoBypassReason: photoBypassReason.trim(),
      });
      setOpen(false);
    } catch (error: any) {
      setMessage(error?.message || "OS spreadsheet rows could not be applied.");
    } finally {
      setFileBusy(false);
    }
  }

  return open ? createPortal(
        <div className="fixed inset-0 z-[10020] overflow-auto bg-black/80 p-3 md:p-6" role="dialog" aria-modal="true" aria-label="Upload Excel">
          <div className="mx-auto max-w-[1500px] overflow-hidden rounded-2xl border border-[#2b6388] bg-[#071b2b] text-[#eef8ff] shadow-2xl">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1d4b70] px-5 py-4">
              <div className="flex items-center gap-3">
                <span className="rounded-xl bg-cyan-400/15 p-2 text-cyan-300"><FileSpreadsheet size={22}/></span>
                <div><div className="text-sm font-black">Upload Excel for Bulk Registration</div><div className="text-[11px] text-[#8db5d1]">Stage spreadsheet rows in the existing textboxes, review every drop point, then use Calculate All and Save All.</div></div>
              </div>
              <button type="button" onClick={() => setOpen(false)} className="rounded-lg border border-rose-400/40 bg-rose-500/10 p-2 text-rose-200" aria-label="Close OS bulk import"><X size={18}/></button>
            </div>

            <div className="space-y-4 p-5">
              <section className="rounded-xl border border-[#1d4b70] bg-[#0b2236] p-4">
                <div className="mb-3 flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.16em] text-cyan-300"><Filter size={14}/>Data selection</div>
                <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-6">
                  <label><span className="mb-1 block text-[10px] font-black text-[#8db5d1]">OS scope</span><select className="w-full rounded-lg border border-[#2b6388] bg-white px-3 py-2 text-xs font-bold text-black" value={scope} onChange={(event) => setScope(event.target.value as typeof scope)}><option value="ALL_OS">All OS</option><option value="DEDICATED_OS">Dedicated OS</option></select></label>
                  <label><span className="mb-1 block text-[10px] font-black text-[#8db5d1]">Dedicated OS</span><select disabled={scope === "ALL_OS"} className="w-full rounded-lg border border-[#2b6388] bg-white px-3 py-2 text-xs font-bold text-black disabled:opacity-50" value={merchantFilter} onChange={(event) => setMerchantFilter(event.target.value)}><option value="">Select merchant / OS</option>{merchants.map((merchant) => <option key={merchant.id} value={merchant.id}>{merchant.id} · {merchant.name}</option>)}</select></label>
                  <label><span className="mb-1 block text-[10px] font-black text-[#8db5d1]">Pickup from</span><input type="date" className="w-full rounded-lg border border-[#2b6388] bg-white px-3 py-2 text-xs font-bold text-black" value={fromDate} onChange={(event) => setFromDate(event.target.value)}/></label>
                  <label><span className="mb-1 block text-[10px] font-black text-[#8db5d1]">Pickup to</span><input type="date" className="w-full rounded-lg border border-[#2b6388] bg-white px-3 py-2 text-xs font-bold text-black" value={toDate} onChange={(event) => setToDate(event.target.value)}/></label>
                  <label><span className="mb-1 block text-[10px] font-black text-[#8db5d1]">Pickup data</span><select className="w-full rounded-lg border border-[#2b6388] bg-white px-3 py-2 text-xs font-bold text-black" value={pickupStatus} onChange={(event) => setPickupStatus(event.target.value as typeof pickupStatus)}><option value="ALL">Completed + partial</option><option value="COMPLETE">Completed only</option><option value="PARTIAL">Partial only</option></select></label>
                  <label><span className="mb-1 block text-[10px] font-black text-[#8db5d1]">Target pickup</span><select className="w-full rounded-lg border border-[#2b6388] bg-white px-3 py-2 text-xs font-bold text-black" value={targetPickupId} onChange={(event) => { setTargetPickupId(event.target.value); onPickupChange(event.target.value); }}><option value="">Select pickup</option><option value={BULK_UPLOAD_PICKUP_ID}>Bulk upload · match Way ID + Merchant</option>{eligiblePickups.map((pickup) => <option key={pickup.pickup_id} value={pickup.pickup_id}>{pickup.pickup_id} · {pickup.merchant_code || pickup.merchant_id || pickup.merchant_name} · {pickup.registered_parcels}/{authorizedCount(pickup)}</option>)}</select></label>
                </div>
                <div className="mt-2 text-[10px] text-[#789db8]">{bulkMode ? "Bulk upload routes each row to an eligible pickup using Way ID / Pickup ID, then verifies Merchant Name / Merchant ID. Matched pickup batches remain separate for drop-point review, Calculate All, and Save All." : "All OS exposes every eligible pickup. A dedicated spreadsheet is applied to the selected pickup so its map pins can be reviewed before anything is saved."}</div>
              </section>

              <section className="rounded-xl border border-[#1d4b70] bg-[#0b2236] p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div><div className="text-xs font-black">Spreadsheet</div><div className="mt-1 text-[10px] text-[#8db5d1]">Upload up to {MAX_BULK_UPLOAD_ROWS} complete or partial rows. The system processes them in consecutive save batches; partial rows stay editable.</div></div>
                  <div className="flex flex-wrap gap-2">
                    <label className="cursor-pointer rounded-lg border border-emerald-400/50 bg-emerald-500/15 px-3 py-2 text-[10px] font-black text-emerald-200"><FileSpreadsheet size={13} className="mr-1 inline"/>CONVERT INBOUND MANIFEST<input ref={converterInputRef} type="file" accept=".xlsx,.xls" className="hidden" onChange={(event) => void convertInboundManifest(event.target.files?.[0])}/></label>
                    <label className="rounded-lg border border-[#2b6388] px-2 py-1 text-[10px] text-cyan-50">Batch pickup date
                      <input type="date" className="ml-2 rounded text-black bg-white" value={defaultPickupDate} onChange={event=>setDefaultPickupDate(event.target.value)}/>
                    </label>
                    <button type="button" onClick={() => void downloadXlsxTemplate()} disabled={fileBusy} className="rounded-lg border border-[#3aa7de]/40 bg-[#12314a] px-3 py-2 text-[10px] font-black text-[#8fd3ff]"><Download size={13} className="mr-1 inline"/>DOWNLOAD REGISTRATION TEMPLATE</button>
                    <button type="button" onClick={() => void downloadRegistrationMasterData()} disabled={fileBusy} className="rounded-lg border border-[#3aa7de]/40 bg-[#12314a] px-3 py-2 text-[10px] font-black text-[#8fd3ff] disabled:opacity-50"><Download size={13} className="mr-1 inline"/>DOWNLOAD MASTER DATA</button>
                    <button type="button" onClick={downloadCsvTemplate} className="rounded-lg border border-[#3aa7de]/40 bg-[#12314a] px-3 py-2 text-[10px] font-black text-[#8fd3ff]"><Download size={13} className="mr-1 inline"/>CSV TEMPLATE</button>
                    <button type="button" disabled={fileBusy} onClick={() => inputRef.current?.click()} className="rounded-lg bg-[#f6b84b] px-3 py-2 text-[10px] font-black text-[#071521] disabled:opacity-50"><Upload size={13} className="mr-1 inline"/>CHOOSE EXCEL FILE</button><input ref={inputRef} type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={(event) => void parseFile(event.target.files?.[0])}/>
                  </div>
                </div>

                {filename ? <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">{[
                  ["File", filename], ["Rows", rows.length], ["Complete", completeCount], ["Partial", partialCount], ["Selected", selectedRows.length],
                ].map(([label, value]) => <div key={String(label)} className="rounded-lg border border-[#1d4b70] bg-[#061524] p-3"><div className="text-[9px] font-black uppercase text-[#789db8]">{label}</div><div className="mt-1 truncate text-xs font-black">{value}</div></div>)}</div> : null}

                {rows.length ? <div className="mt-3 flex flex-wrap items-end justify-between gap-3"><label><span className="mb-1 block text-[10px] font-black text-[#8db5d1]">Spreadsheet row status</span><select className="rounded-lg border border-[#2b6388] bg-white px-3 py-2 text-xs font-bold text-black" value={rowStatus} onChange={(event) => setRowStatus(event.target.value as typeof rowStatus)}><option value="ALL">Completed + partial rows</option><option value="COMPLETE">Completed rows only</option><option value="PARTIAL">Partial rows only</option></select></label>{missingHeaders.length || (bulkMode && missingBulkRoutingHeaders.length) ? <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-[10px] text-rose-200"><AlertTriangle size={13} className="mr-1 inline"/>Missing columns: {[...missingHeaders, ...(bulkMode ? missingBulkRoutingHeaders : [])].join("; ")}</div> : <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-[10px] text-emerald-200"><CheckCircle2 size={13} className="mr-1 inline"/>Required template columns recognized</div>}</div> : null}

                {skippedSavedReportRows.length ? (
                  <p role="status" className="mt-3 rounded-lg border border-amber-400/35 px-3 py-2 text-xs text-amber-200">
                    Excluded {skippedSavedReportRows.length} saved report row(s). Only the remaining rows can be filled.
                    {" "}First excluded rows: {skippedSavedReportRows.slice(0,8).join(", ")}{skippedSavedReportRows.length>8?"…":""}.
                  </p>
                ) : null}
                {selectedRows.length && !bulkMode && !hasSelectedTarget ? <p className="mt-3 text-xs text-amber-200">Choose a target pickup or select Bulk upload to match each row automatically.</p> : null}
                {(bulkMode || hasSelectedTarget) && importPlan.issues.length ? (
                  <div role="alert" className="mt-3 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                    <AlertTriangle size={13} className="mr-1 inline"/><strong>{importPlan.issues.length} row(s) need a pickup or parcel reference correction</strong>
                    <ul className="mt-1 max-h-28 list-disc overflow-auto pl-5">{importPlan.issues.map(issue => <li key={issue}>{issue}</li>)}</ul>
                    {!bulkMode ? <p className="mt-1">For a file covering multiple pickups, select Bulk upload.</p> : null}
                    {routedRows.length > 0 ? (
                      <label className="mt-2 flex items-start gap-2">
                        <input type="checkbox" className="mt-0.5" checked={stageMatchedOnly} onChange={event => setStageMatchedOnly(event.target.checked)}/>
                        <span>Fill only the {routedRows.length} matched row(s). Correct and re-upload the {importPlan.issues.length} blocked row(s) separately.</span>
                      </label>
                    ) : null}
                  </div>
                ) : null}
                {selectedRows.some(row => row.issues.length > 0) ? (
                  <details className="mt-3 rounded-lg border border-amber-400/35 px-3 py-2 text-xs text-amber-200" open>
                    <summary className="cursor-pointer font-bold">Incomplete parcel details</summary>
                    <p className="mt-1">Matched rows can be staged as drafts. Complete the missing details before saving.</p>
                    <ul className="mt-1 max-h-28 list-disc overflow-auto pl-5">
                      {selectedRows.filter(row => row.issues.length > 0).map(row => (
                        <li key={row.sourceRowNumber}>Row {row.sourceRowNumber} · {row.issues.join(" · ")}</li>
                      ))}
                    </ul>
                  </details>
                ) : null}
                {previewRows.length > 40 ? <p className="mt-3 text-xs text-[#8db5d1]">Previewing the first 40 of {previewRows.length} selected rows.</p> : null}

                {rows.length ? <div className="mt-3 max-h-72 overflow-auto rounded-xl border border-[#1d4b70]"><table className="min-w-[1600px] text-left text-[10px]"><thead className="sticky top-0 bg-[#12314a]"><tr>{["Seq", "Row", "Pickup Date", "Waybill ID", "Merchant", "Matched pickup", "Receiver", "Phone", "City", "Township / Provider", "Weight", "Address", "Service", "Payment", "Item", "OS Price", "Tier", "Handoff Provider", "Receiving Site", "Origin Branch", "Status"].map((header) => <th key={header} className="px-3 py-2 font-black">{header}</th>)}</tr></thead><tbody>{previewRows.slice(0, 40).map((row) => <tr key={row.sourceRowNumber} className="border-t border-[#1d4b70]"><td className="px-3 py-2">{row.targetSequence}</td><td className="px-3 py-2">{row.sourceRowNumber}</td><td className="px-3 py-2">{row.pickupDate || "—"}</td><td className="max-w-44 truncate px-3 py-2">{row.officialWayId || registrationOfficialWayId(row.wayId)?.id || "—"}</td><td className="max-w-40 truncate px-3 py-2" title={row.merchantName}>{[row.merchantName,row.merchantId!==row.merchantName?row.merchantId:""].filter(Boolean).join(" · ") || "—"}</td><td className={`max-w-44 truncate px-3 py-2 font-black ${row.routingIssue ? "text-rose-300" : "text-cyan-200"}`} title={row.routingIssue}>{row.routingIssue || row.matchedPickupId || "—"}</td><td className="max-w-40 truncate px-3 py-2">{row.recipientName || "—"}</td><td className="px-3 py-2">{row.recipientPhone || "—"}</td><td className="max-w-40 truncate px-3 py-2">{row.city || "—"}</td><td className="max-w-52 truncate px-3 py-2">{row.townshipProvider || "—"}</td><td className="px-3 py-2">{row.actualWeight || "—"}</td><td className="max-w-64 truncate px-3 py-2">{row.deliveryAddress || "—"}</td><td className="px-3 py-2">{row.serviceType}</td><td className="px-3 py-2">{row.paymentType}</td><td className="px-3 py-2">{row.itemPrice === "" ? "—" : row.itemPrice}</td><td className="px-3 py-2">{row.osSetPrice === "" ? "—" : row.osSetPrice}</td><td className="px-3 py-2">{row.merchantTier}</td>{(["provider","site","branch"] as const).map(key=><td key={key} className="px-3 py-2">{row.registrationHandoff?.[key]||"—"}</td>)}<td className={`px-3 py-2 font-black ${row.completionStatus === "COMPLETE" && !row.routingIssue ? "text-emerald-300" : "text-amber-300"}`} title={[...row.issues, row.routingIssue].filter(Boolean).join("; ")}>{row.routingIssue ? "ROUTING ISSUE" : row.completionStatus}</td></tr>)}</tbody></table></div> : null}
              </section>

              <section className="rounded-xl border border-amber-400/35 bg-amber-400/5 p-4">
                <label className="flex cursor-pointer items-start gap-3"><input type="checkbox" className="mt-1 h-4 w-4" checked={skipPhotoReview} onChange={(event) => setSkipPhotoReview(event.target.checked)}/><span><b className="text-xs text-amber-200">Use the OS spreadsheet as evidence and skip mandatory photo approval</b><span className="mt-1 block text-[10px] leading-4 text-[#b8cbd8]">Existing pickup photos remain available. The system records the source file, spreadsheet row, operator, and reason for each saved parcel.</span></span></label>
                {skipPhotoReview ? <textarea data-os-bulk-reason="true" rows={2} style={OS_BULK_REASON_FIELD_STYLE} className="mt-3 w-full rounded-lg border border-amber-400/35 bg-white px-3 py-2 text-xs font-semibold text-black" value={photoBypassReason} onChange={(event) => setPhotoBypassReason(event.target.value)} placeholder="Reason, e.g. Complete order data received directly from the OS spreadsheet; picker photos are not required."/> : null}
              </section>

              {savedReportRejected ? (
                <div className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-400/35 p-3 text-xs text-amber-200">
                  {!bulkMode && onDownloadPickupDrafts ? (
                    <button type="button" disabled={fileBusy || busy} onClick={()=>void recoverPickupDrafts()} className="rounded-lg border border-cyan-300/40 px-3 py-2 font-bold disabled:opacity-50">
                      Download Pickup Drafts · XLSX
                    </button>
                  ) : <span>{!selectedTarget ? "Select the original pickup to check for editable drafts."
                    : busy ? "Wait for the selected pickup to finish loading."
                    : selectedTargetComplete ? `All ${authorizedCount(selectedTarget)} parcel(s) for ${selectedTarget.pickup_id} are already registered.`
                    : "This pickup has no editable drafts with parcel details."}</span>}
                  {!bulkMode && hasSelectedTarget && targetPickupId === selectedPickupId && onOpenSavedRegistration ? (
                    <button type="button" disabled={fileBusy || busy} onClick={onOpenSavedRegistration} className="rounded-lg border border-cyan-300/40 px-3 py-2 font-bold disabled:opacity-50">
                      Open Saved Registration
                    </button>
                  ) : null}
                  <button type="button" disabled={fileBusy} onClick={()=>void downloadXlsxTemplate()} className="rounded-lg border border-cyan-300/40 px-3 py-2 font-bold disabled:opacity-50">
                    Download Template for New Parcels
                  </button>
                </div>
              ) : null}
              {message ? <div role={savedReportRejected?"alert":"status"} className="rounded-lg border border-[#31506a] bg-[#061524] px-3 py-2 text-xs font-semibold text-[#bfe8ff]">{fileBusy ? <Loader2 size={14} className="mr-2 inline animate-spin"/> : null}{message}</div> : null}

              <div className="flex flex-wrap justify-end gap-2">
                <button type="button" onClick={() => setOpen(false)} className="rounded-lg border border-[#31506a] px-4 py-2.5 text-[11px] font-black">CANCEL</button>
                <button type="button" onClick={() => void applyRows()} disabled={fileBusy || busy || !targetReady} className="rounded-lg bg-cyan-400 px-5 py-2.5 text-[11px] font-black text-[#04111d] disabled:opacity-40">{fileBusy ? "PREPARING…" : bulkMode ? `FILL ${routedRows.length || ""} ROW(S) · ${importPlan.batches.length} PICKUP(S)` : `FILL ${routedRows.length || ""} ROW(S)`}</button>
              </div>
            </div>
          </div>
        </div>,
    document.body,
  ) : null;
}
