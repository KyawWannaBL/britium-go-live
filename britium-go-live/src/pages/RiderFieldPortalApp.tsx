import { finishGoogleSignIn, googleReturnWorkspace, startGoogleSignIn } from "@/lib/googleOAuth";
import GoogleSignInButton from "@/components/GoogleSignInButton";
// @ts-nocheck
// BRITIUM_PRIMARY_FIELD_VERIFICATION_GUARD_V10_1
import PaymentAllocationEditor from '@/components/finance/PaymentAllocationEditor';
import DailyCashierSettlementPanel from '@/components/finance/DailyCashierSettlementPanel';
import {validatePaymentAllocations,allocationPayload} from '@/lib/paymentAllocations';
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Bell,
  Briefcase,
  Camera,
  CheckCircle2,
  ChevronRight,
  Clock3,
  DollarSign,
  Eye,
  EyeOff,
  Fingerprint,
  Globe2,
  Headphones,
  Home,
  LifeBuoy,
  Lock,
  LogOut,
  Mail,
  MapPin,
  Package,
  PackageCheck,
  Phone,
  RefreshCw,
  Route,
  ShieldCheck,
  Smartphone,
  Truck,
  UploadCloud,
  User,
  UserPlus,
  Wallet,
  X,
} from "lucide-react";
import { getRiderSupabase, riderSupabaseConfigured } from "../lib/riderPortalSupabase";

import { supabase as enterpriseSupabase } from "../integrations/supabase/client";
const supabase = getRiderSupabase();
import AssignmentNotificationSound from "../components/AssignmentNotificationSound";
import { compressRiderPhoto, confirmRiderStorageUpload, MAX_RIDER_PROOF_BYTES } from "../lib/riderPhotoUpload";

type View =
  | "wall"
  | "jobs"
  | "pickup"
  | "delivery"
  | "route"
  | "cod"
  | "notifications"
  | "profile"
  | "support";

type LoginMode = "login" | "signup" | "forgot";
type ModalMode = null | "pickup" | "delivery" | "exception";

type RiderSession = {
  login: string;
  normalizedLogin: string;
  worker_code?: string;
  display_name?: string;
  email?: string;
  phone?: string;
  branch_code?: string;
  assigned_zone?: string;
  role?: string;
  signedInAt: string;
};

type RiderJob = Record<string, any>;
type NotificationRow = Record<string, any>;

type RiderExceptionRule = {
  processType: "PICKUP" | "DELIVERY";
  code: string;
  nameEn: string;
  nameMm: string;
  mappedStatus: string;
  nextAction: string;
  requirePhoto: boolean;
  requireRemark: boolean;
};

const PICKUP_EXCEPTION_RULES: RiderExceptionRule[] = [
  {
    processType: "PICKUP",
    code: "CUSTOMER_NOT_AVAILABLE",
    nameEn: "Sender / customer not available",
    nameMm: "ပေးပို့သူ / Customer မရှိပါ",
    mappedStatus: "PICKUP_FAILED",
    nextAction: "RESCHEDULE_PICKUP",
    requirePhoto: false,
    requireRemark: true,
  },
  {
    processType: "PICKUP",
    code: "MERCHANT_CLOSED",
    nameEn: "Merchant location closed",
    nameMm: "ဆိုင် / ရုံး ပိတ်ထားသည်",
    mappedStatus: "PICKUP_FAILED",
    nextAction: "RESCHEDULE_PICKUP",
    requirePhoto: true,
    requireRemark: true,
  },
  {
    processType: "PICKUP",
    code: "PARCEL_NOT_READY",
    nameEn: "Parcel not ready",
    nameMm: "ပစ္စည်း မပြင်ဆင်ရသေးပါ",
    mappedStatus: "PICKUP_FAILED",
    nextAction: "RESCHEDULE_PICKUP",
    requirePhoto: false,
    requireRemark: true,
  },
  {
    processType: "PICKUP",
    code: "WRONG_PICKUP_ADDRESS",
    nameEn: "Wrong pickup address",
    nameMm: "Pickup လိပ်စာ မှားယွင်းသည်",
    mappedStatus: "ADDRESS_CORRECTION_REQUIRED",
    nextAction: "CS_ADDRESS_REVIEW",
    requirePhoto: true,
    requireRemark: true,
  },
  {
    processType: "PICKUP",
    code: "PAYMENT_ISSUE",
    nameEn: "Payment or account issue",
    nameMm: "ငွေပေးချေမှု / Account ပြဿနာ",
    mappedStatus: "PICKUP_ON_HOLD",
    nextAction: "FINANCE_REVIEW",
    requirePhoto: false,
    requireRemark: true,
  },
  {
    processType: "PICKUP",
    code: "OVERSIZED_PARCEL",
    nameEn: "Oversized or overweight parcel",
    nameMm: "အရွယ်အစား / အလေးချိန် ကျော်လွန်သည်",
    mappedStatus: "SPECIAL_HANDLING_REQUIRED",
    nextAction: "REASSIGN_VEHICLE",
    requirePhoto: true,
    requireRemark: true,
  },
  {
    processType: "PICKUP",
    code: "RESTRICTED_ITEM",
    nameEn: "Restricted or prohibited item",
    nameMm: "တားမြစ် / ကန့်သတ်ပစ္စည်း",
    mappedStatus: "PICKUP_REJECTED",
    nextAction: "COMPLIANCE_REVIEW",
    requirePhoto: true,
    requireRemark: true,
  },
  {
    processType: "PICKUP",
    code: "DUPLICATE_REQUEST",
    nameEn: "Duplicate pickup request",
    nameMm: "ထပ်နေသော Pickup Request",
    mappedStatus: "PICKUP_CANCELLED",
    nextAction: "CANCEL_DUPLICATE",
    requirePhoto: false,
    requireRemark: true,
  },
  {
    processType: "PICKUP",
    code: "OTHER_EXCEPTION",
    nameEn: "Other pickup exception",
    nameMm: "အခြား Pickup ပြဿနာ",
    mappedStatus: "EXCEPTION",
    nextAction: "MANUAL_REVIEW",
    requirePhoto: false,
    requireRemark: true,
  },
];

const DELIVERY_EXCEPTION_RULES: RiderExceptionRule[] = [
  {
    processType: "DELIVERY",
    code: "CUSTOMER_NOT_AVAILABLE",
    nameEn: "Receiver not available",
    nameMm: "လက်ခံသူ မရှိ / မရရှိနိုင်ပါ",
    mappedStatus: "DELIVERY_ATTEMPTED",
    nextAction: "RESCHEDULE_DELIVERY",
    requirePhoto: false,
    requireRemark: true,
  },
  {
    processType: "DELIVERY",
    code: "CUSTOMER_REFUSED",
    nameEn: "Receiver refused parcel",
    nameMm: "လက်ခံသူမှ ပစ္စည်းကို လက်မခံပါ",
    mappedStatus: "CUSTOMER_REFUSED",
    nextAction: "CS_REVIEW_OR_RTO",
    requirePhoto: true,
    requireRemark: true,
  },
  {
    processType: "DELIVERY",
    code: "WRONG_ADDRESS",
    nameEn: "Wrong or incomplete address",
    nameMm: "လိပ်စာ မှားယွင်း / မပြည့်စုံပါ",
    mappedStatus: "ADDRESS_ISSUE",
    nextAction: "CS_ADDRESS_REVIEW",
    requirePhoto: true,
    requireRemark: true,
  },
  {
    processType: "DELIVERY",
    code: "PHONE_OFF",
    nameEn: "Phone switched off",
    nameMm: "ဖုန်းစက်ပိတ်ထားသည်။",
    mappedStatus: "DELIVERY_ATTEMPTED",
    nextAction: "RETRY_OR_CS_FOLLOWUP",
    requirePhoto: false,
    requireRemark: true,
  },
  {
    processType: "DELIVERY",
    code: "PHONE_OUT_OF_COVERAGE",
    nameEn: "Phone is outside coverage area",
    nameMm: "ဖုန်းဆက်သွယ်မှုဧရိယာပြင်ပသို့ရောက်ရှိနေသည်။",
    mappedStatus: "DELIVERY_ATTEMPTED",
    nextAction: "RETRY_OR_CS_FOLLOWUP",
    requirePhoto: false,
    requireRemark: true,
  },
  {
    processType: "DELIVERY",
    code: "NO_ANSWER",
    nameEn: "Customer did not answer phone",
    nameMm: "ဖုန်းမကိုင်ပါ။",
    mappedStatus: "DELIVERY_ATTEMPTED",
    nextAction: "RETRY_OR_CS_FOLLOWUP",
    requirePhoto: false,
    requireRemark: true,
  },
  {
    processType: "DELIVERY",
    code: "PHONE_UNREACHABLE",
    nameEn: "Other phone unreachable issue",
    nameMm: "ဖုန်းဆက်သွယ်၍ မရပါ",
    mappedStatus: "DELIVERY_ATTEMPTED",
    nextAction: "RETRY_OR_CS_FOLLOWUP",
    requirePhoto: false,
    requireRemark: true,
  },
  {
    processType: "DELIVERY",
    code: "COD_NOT_READY",
    nameEn: "COD payment not ready",
    nameMm: "COD ငွေ မပြင်ဆင်ရသေးပါ",
    mappedStatus: "DELIVERY_RESCHEDULED",
    nextAction: "RESCHEDULE_DELIVERY",
    requirePhoto: false,
    requireRemark: true,
  },
  {
    processType: "DELIVERY",
    code: "CUSTOMER_REQUESTED_RESCHEDULE",
    nameEn: "Delivery date postponed / changed by customer",
    nameMm: "ပို့ဆောင်ရက်အား Customer မှ သတ်မှတ်ရက်သို့ ရွှေ့ဆိုင်း/ပြောင်းလဲထားသည်။",
    mappedStatus: "DELIVERY_RESCHEDULED",
    nextAction: "SET_NEXT_ATTEMPT_DATE",
    requirePhoto: false,
    requireRemark: true,
  },
  {
    processType: "DELIVERY",
    code: "NO_ACCESS_TO_BUILDING",
    nameEn: "No access to building or compound",
    nameMm: "အဆောက်အဦး / ဝင်းအတွင်း ဝင်ခွင့်မရပါ",
    mappedStatus: "DELIVERY_ATTEMPTED",
    nextAction: "CUSTOMER_ACCESS_REQUIRED",
    requirePhoto: true,
    requireRemark: true,
  },
  {
    processType: "DELIVERY",
    code: "PARCEL_DAMAGED",
    nameEn: "Parcel damaged",
    nameMm: "ပစ္စည်း ပျက်စီးနေသည်",
    mappedStatus: "DAMAGED",
    nextAction: "DAMAGE_REVIEW",
    requirePhoto: true,
    requireRemark: true,
  },
  {
    processType: "DELIVERY",
    code: "WEATHER_TRAFFIC_ISSUE",
    nameEn: "Weather, flood, road or traffic issue",
    nameMm: "ရာသီဥတု / ရေကြီး / လမ်းကြောင်း ပြဿနာ",
    mappedStatus: "DELIVERY_DELAYED",
    nextAction: "AUTO_RESCHEDULE",
    requirePhoto: false,
    requireRemark: true,
  },
  {
    processType: "DELIVERY",
    code: "RIDER_ISSUE",
    nameEn: "Rider, vehicle or operational issue",
    nameMm: "Rider / ယာဉ် / လုပ်ငန်းဆိုင်ရာ ပြဿနာ",
    mappedStatus: "REASSIGNMENT_REQUIRED",
    nextAction: "REASSIGN_RIDER",
    requirePhoto: false,
    requireRemark: true,
  },
  {
    processType: "DELIVERY",
    code: "OTHER_EXCEPTION",
    nameEn: "Other delivery exception",
    nameMm: "အခြား Delivery ပြဿနာ",
    mappedStatus: "EXCEPTION",
    nextAction: "MANUAL_REVIEW",
    requirePhoto: false,
    requireRemark: true,
  },
  {
    processType: "DELIVERY",
    code: "OTHER_REASON",
    nameEn: "Other reason — specify details",
    nameMm: "အခြားအကြောင်းရင်း (အသေးစိတ်ရေးရန်)",
    mappedStatus: "DELIVERY_ATTEMPTED",
    nextAction: "CUSTOMER_SERVICE_REVIEW",
    requirePhoto: false,
    requireRemark: true,
  },
];

function exceptionRulesForJob(job: RiderJob) {
  return isDeliveryJob(job) || isOutForDelivery(job)
    ? DELIVERY_EXCEPTION_RULES
    : PICKUP_EXCEPTION_RULES;
}

function riderExceptionRule(job: RiderJob, code: string) {
  const rules = exceptionRulesForJob(job);
  return rules.find((rule) => rule.code === code) || rules[rules.length - 1];
}


const C = {
  bg: "#061524",
  bg2: "#071b2c",
  panel: "#0b2236",
  panel2: "#102b45",
  panel3: "#0a1d30",
  border: "#1a3a5c",
  text: "#eef8ff",
  sub: "#9cc2d9",
  dim: "#6f91aa",
  gold: "#f6b84b",
  blue: "#4ea8de",
  green: "#34d399",
  red: "#f87171",
  purple: "#c084fc",
  cyan: "#22d3ee",
};

const SESSION_KEY = "britium_rider_portal_session_v4";
const LEGACY_SESSION_KEYS = [
  "britium_rider_uat_session",
  "britium_rider_session",
  "britium_rider_login",
  "be_rider_code",
  "britium_rider_email",
];
const PASSWORDS = new Set(["1234", "12345678", "password", "britium123"]);

function text(value: unknown, fallback = "") {
  const out = String(value ?? "").trim();
  return out || fallback;
}

function upper(value: unknown) {
  return text(value).toUpperCase();
}

function money(value: unknown) {
  return `${Number(value || 0).toLocaleString()} Ks`;
}

function compactDate(value?: string) {
  if (!value) return "-";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleString();
}

function currentGps(): Promise<{ latitude: number; longitude: number; accuracy: number }> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error("GPS is not available on this device/browser."));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) =>
        resolve({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracy: position.coords.accuracy,
        }),
      (error) => {
        const message =
          error.code === error.PERMISSION_DENIED
            ? "Location permission is required for Rider delivery actions."
            : error.code === error.TIMEOUT
              ? "GPS timed out. Move to an open area and try again."
              : "Current GPS location could not be obtained.";
        reject(new Error(message));
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 10000 },
    );
  });
}

function normalizeRiderLogin(value: string) {
  const raw = text(value);
  if (!raw) return "";

  const uat = raw.match(/^UAT[-_ ]?(RIDER|DRIVER|HELPER)[-_ ]?(\d{1,3})$/i);
  if (uat) {
    const prefix = uat[1].toUpperCase() === "DRIVER" ? "DRV" : uat[1].toUpperCase() === "HELPER" ? "HLP" : "RID";
    return `${prefix}${String(Number(uat[2])).padStart(3, "0")}`;
  }

  const code = raw.match(/^(RID|DRV|HLP)\s*-?\s*(\d{1,3})$/i);
  if (code) return `${code[1].toUpperCase()}${String(Number(code[2])).padStart(3, "0")}`;

  const named = raw.match(/^(rider|driver|helper)_ygn_0*(\d+)$/i);
  if (named) {
    const prefix = named[1].toLowerCase() === "driver" ? "DRV" : named[1].toLowerCase() === "helper" ? "HLP" : "RID";
    return `${prefix}${String(Number(named[2])).padStart(3, "0")}`;
  }

  return raw.includes("@") ? raw.toLowerCase() : raw.toUpperCase();
}

function inferWorkforceRole(value?: unknown, identity?: any) {
  const explicit = text(identity?.role || identity?.worker_role || identity?.workforce_role).toLowerCase();
  if (["rider", "driver", "helper"].includes(explicit)) return explicit;
  const raw = text(value).toLowerCase();
  if (raw.startsWith("drv") || raw.startsWith("driver_")) return "driver";
  if (raw.startsWith("hlp") || raw.startsWith("helper_")) return "helper";
  return "rider";
}

function defaultRiderEmail(code?: string) {
  const m = text(code).match(/^(RID|DRV|HLP)(\d{3})$/i);
  if (!m) return "";
  const role = m[1].toUpperCase() === "DRV" ? "driver" : m[1].toUpperCase() === "HLP" ? "helper" : "rider";
  return `${role}_ygn_${m[2]}@britiumventures.com`;
}

function roleStatus(job: RiderJob, role?: string) {
  const resolved = inferWorkforceRole(role || job.mobile_role || job.worker_role || job.role);
  return text(job[`${resolved}_status`] || job.team_member_status || job.pickup_status || job.workflow_stage || job.status, "WAITING_ACCEPTANCE");
}

function pickupId(job: RiderJob) {
  return text(
    job.pickup_id || job.canonical_pickup_id || job.pickup_way_id || job.waybill_no || job.raw_pickup_id,
    "UNKNOWN-PICKUP"
  );
}

function statusLabel(job: RiderJob) {
  return roleStatus(job).replaceAll("_", " ");
}

function jobStatusSet(job: RiderJob) {
  return new Set(
    [
      job.pickup_status,
      job.rider_status,
      job.rider_app_stage,
      job.workflow_stage,
      job.status,
      job.assignment_status,
      job.warehouse_status,
      job.delivery_status,
      job.dispatch_status,
      job.operation_status,
    ]
      .map(upper)
      .filter(Boolean)
  );
}

function hasJobStatus(job: RiderJob, ...statuses: string[]) {
  const values = jobStatusSet(job);
  return statuses.some((status) => values.has(upper(status)));
}

function isDeliveredToWarehouse(job: RiderJob) {
  return hasJobStatus(
    job,
    "DELIVERED_TO_WAREHOUSE",
    "WAITING_WAREHOUSE_ACCEPTANCE"
  );
}

function isWarehouseAccepted(job: RiderJob) {
  return hasJobStatus(
    job,
    "WAREHOUSE_ACCEPTED",
    "RECEIVED_AT_ORIGIN",
    "WAREHOUSE_ACCEPTED_WITH_CONDITION"
  );
}

function isDelivered(job: RiderJob) {
  return (
    !isDeliveredToWarehouse(job) &&
    hasJobStatus(job, "DELIVERED", "DELIVERY_COMPLETED", "POD_VERIFIED")
  );
}

function isException(job: RiderJob) {
  const values = Array.from(jobStatusSet(job));
  return values.some(
    (status) =>
      status.includes("EXCEPTION") ||
      status.includes("FAILED") ||
      status.includes("REJECTED") ||
      status === "WAREHOUSE_HOLD" ||
      status === "PICKUP_ON_HOLD" ||
      status === "ADDRESS_CORRECTION_REQUIRED" ||
      status === "SPECIAL_HANDLING_REQUIRED" ||
      status === "ADDRESS_ISSUE" ||
      status === "DAMAGED" ||
      status === "CUSTOMER_REFUSED" ||
      status === "REASSIGNMENT_REQUIRED"
  );
}

function isCollected(job: RiderJob) {
  return hasJobStatus(job, "PICKUP_COLLECTED");
}

function isOutForDelivery(job: RiderJob) {
  return hasJobStatus(job, "OUT_FOR_DELIVERY", "DELIVERY_STARTED");
}

function isDeliveryAccepted(job: RiderJob) {
  return hasJobStatus(job, "RIDER_ACCEPTED", "DELIVERY_ACCEPTED", "ACCEPTED_FOR_DELIVERY");
}

function isArrivedAtCustomer(job: RiderJob) {
  return (
    hasJobStatus(job, "ARRIVED_AT_CUSTOMER") ||
    upper((job as any).delivery_arrival_status) === "ARRIVED_AT_CUSTOMER" ||
    upper((job as any).route_stop_status) === "ARRIVED"
  );
}

type PickupActionStage =
  | "assigned"
  | "accepted"
  | "arrived"
  | "verified"
  | "collected"
  | "handover"
  | "warehouse_accepted"
  | "exception";

function pickupActionStage(job: RiderJob): PickupActionStage {
  if (isException(job)) return "exception";
  if (isWarehouseAccepted(job)) return "warehouse_accepted";
  if (isDeliveredToWarehouse(job)) return "handover";
  if (hasJobStatus(job, "PICKUP_COLLECTED")) return "collected";
  if (hasJobStatus(job, "PICKUP_VERIFIED")) return "verified";
  if (hasJobStatus(job, "RIDER_ARRIVED", "ARRIVED_PICKUP", "ARRIVED_AT_PICKUP")) return "arrived";
  if (hasJobStatus(job, "ACCEPTED_BY_RIDER", "ACCEPTED_PICKUP", "ACCEPTED")) return "accepted";
  return "assigned";
}

function isPickupJob(job: RiderJob) {
  return (
    !isExplicitDeliveryJob(job) &&
    !isWarehouseAccepted(job) &&
    !isDeliveredToWarehouse(job) &&
    !isDelivered(job) &&
    !isException(job) &&
    !isOutForDelivery(job)
  );
}


type ParcelVerificationRow = {
  id: string;
  index: number;
  parcelId: string;
  deliveryWayId?: string;
  trackingNo?: string;
  waybillNo?: string;
  weightKg: string;
  photoName: string;
  photoUrl: string;
  signatureUrl?: string;
  remarks: string;
  verified: boolean;
  uploadStatus?: string;
  uploadError?: string;
  reviewStatus?: string;
  rejectionReason?: string;
  reuploadRequired?: boolean;
  reviewedAt?: string;
  photoFile?: File;
  previewUrl?: string;
  photoApproved?: boolean;
  photoPreparing?: boolean;
  photoOperationId?: string;
  storagePath?: string;
};

function safeNumber(value: unknown, fallback = 0) {
  const n = Number(value || 0);
  return Number.isFinite(n) ? n : fallback;
}

function parcelCountFromPickupId(value: unknown) {
  const id = text(value);
  const m = id.match(/-(\d{3})$/);
  return m ? Math.max(1, Math.min(200, Number(m[1]))) : 1;
}

function operationalPrefixFromPickupId(value: unknown) {
  const id = text(value);
  const m = id.match(/^P(\d{4}-[A-Z0-9]{3})-\d{3}$/i);
  return m ? m[1].toUpperCase() : id.replace(/^P/i, "").replace(/-\d{3}$/, "").toUpperCase();
}

function buildParcelRows(job: RiderJob): ParcelVerificationRow[] {
  const base = pickupId(job);
  const count = Math.max(
    1,
    Math.min(
      200,
      Math.round(
        safeNumber(
          job.expected_parcels ||
            job.expected_parcel_count ||
            job.parcel_count ||
            job.delivery_line_count ||
            parcelCountFromPickupId(base),
          parcelCountFromPickupId(base)
        )
      )
    )
  );
  const prefix = operationalPrefixFromPickupId(base);

  return Array.from({ length: count }, (_, i) => {
    const suffix = String(i + 1).padStart(3, "0");
    const deliveryWayId = `D${prefix}-${suffix}`;
    const trackingNo = `TRK${prefix}-${suffix}`;
    const waybillNo = `WB${prefix}-${suffix}`;

    return {
      id: deliveryWayId,
      index: i + 1,
      parcelId: deliveryWayId,
      deliveryWayId,
      trackingNo,
      waybillNo,
      weightKg: "0.0",
      photoName: "",
      photoUrl: "",
      signatureUrl: "",
      remarks: "",
      verified: false,
    };
  });
}

function batchDate(job: RiderJob) {
  return text(job.pickup_date || job.assigned_at || job.created_at, "-");
}

function verifiedCount(rows: ParcelVerificationRow[]) {
  return rows.filter((row) => row.verified || upper(row.reviewStatus) === "APPROVED" || upper(row.reviewStatus) === "APPROVED_AFTER_REUPLOAD").length;
}

function validateParcelPhoto(file: File) {
  if (!file.type.startsWith("image/")) return { ok: false, reason: "Only image files are allowed." };
  if (file.size > 15 * 1024 * 1024) return { ok: false, reason: "Photo exceeds the 15 MB upload limit." };
  return { ok: true, reason: "" };
}

function parcelReviewLabel(row: ParcelVerificationRow) {
  const value = upper(row.reviewStatus || (row.verified ? "APPROVED" : "PENDING_REVIEW"));
  if (value === "PHOTO_REJECTED" || value === "REUPLOAD_REQUIRED") return "REUPLOAD REQUIRED";
  if (value === "APPROVED_AFTER_REUPLOAD") return "APPROVED";
  return value.replaceAll("_", " ");
}

function isExplicitDeliveryJob(job: RiderJob) {
  return upper(job.job_kind) === "DELIVERY" || job.is_delivery_job === true || Boolean(job.wayplan_id && (job.delivery_way_id || job.tracking_no));
}

function isDeliveryJob(job: RiderJob) {
  return (
    (isExplicitDeliveryJob(job) || hasJobStatus(
      job,
      "DISPATCHED",
      "READY_FOR_DELIVERY",
      "ASSIGNED_FOR_DELIVERY",
      "DELIVERY_ASSIGNED",
      "RIDER_ACCEPTED",
      "DELIVERY_ACCEPTED",
      "ACCEPTED_FOR_DELIVERY",
      "OUT_FOR_DELIVERY",
      "DELIVERY_STARTED",
      "ARRIVED_AT_CUSTOMER"
    )) &&
    !isDelivered(job) &&
    !isException(job)
  );
}

function isCodJob(job: RiderJob) {
  const cod = Number(job.rider_cod_amount || job.cod_amount || job.item_price || 0);
  return cod > 0 || upper(job.payment_terms || job.payment_type).includes("COD");
}

function readJson(key: string) {
  try {
    const raw = localStorage.getItem(key) || sessionStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function readSavedSession(): RiderSession | null {
  const direct = readJson(SESSION_KEY);
  if (direct?.normalizedLogin || direct?.login) return direct as RiderSession;

  const legacy = readJson("britium_rider_uat_session") || readJson("britium_rider_session");
  if (legacy?.riderCode || legacy?.worker_code || legacy?.email) {
    const normalizedLogin = normalizeRiderLogin(legacy.riderCode || legacy.worker_code || legacy.email);
    return {
      login: legacy.email || legacy.riderCode || legacy.worker_code,
      normalizedLogin,
      worker_code: legacy.riderCode || legacy.worker_code || normalizedLogin,
      display_name: legacy.name || legacy.display_name || "Rider",
      email: legacy.email || defaultRiderEmail(normalizedLogin),
      phone: legacy.phone,
      branch_code: legacy.branchCode || legacy.branch_code || "YGN",
      assigned_zone: legacy.assignedZone || legacy.assigned_zone,
      role: inferWorkforceRole(normalizedLogin, legacy),
      signedInAt: new Date().toISOString(),
    };
  }

  const storedLogin =
    localStorage.getItem("britium_rider_login") ||
    localStorage.getItem("be_rider_code") ||
    localStorage.getItem("britium_rider_email") ||
    "";
  if (storedLogin) {
    const normalizedLogin = normalizeRiderLogin(storedLogin);
    return {
      login: storedLogin,
      normalizedLogin,
      worker_code: /^(RID|DRV|HLP)/i.test(normalizedLogin) ? normalizedLogin.toUpperCase() : undefined,
      email: storedLogin.includes("@") ? storedLogin : defaultRiderEmail(normalizedLogin),
      role: inferWorkforceRole(normalizedLogin),
      signedInAt: new Date().toISOString(),
    };
  }

  return null;
}

function saveSession(session: RiderSession) {
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    localStorage.setItem("britium_rider_login", session.normalizedLogin || session.login);
    if (session.worker_code) localStorage.setItem("be_rider_code", session.worker_code);
    if (session.email) localStorage.setItem("britium_rider_email", session.email);
  } catch {
    // storage may be blocked
  }
}

function clearAllSessions() {
  try {
    localStorage.removeItem(SESSION_KEY);
    for (const key of LEGACY_SESSION_KEYS) localStorage.removeItem(key);
    sessionStorage.removeItem(SESSION_KEY);
    sessionStorage.removeItem("britium_rider_session");
  } catch {
    // ignore
  }
}

function makeSession(login: string, identity?: any): RiderSession {
  const normalizedLogin = normalizeRiderLogin(login);
  const workerCode = text(identity?.worker_code || identity?.account_code || (/^(RID|DRV|HLP)/i.test(normalizedLogin) ? normalizedLogin.toUpperCase() : ""));
  return {
    login,
    normalizedLogin,
    worker_code: workerCode,
    display_name: text(identity?.display_name || identity?.name || identity?.rider_name || identity?.driver_name || identity?.helper_name, "Field Worker"),
    email: text(identity?.email || (login.includes("@") ? login : defaultRiderEmail(workerCode || normalizedLogin))),
    phone: text(identity?.phone || identity?.phone_primary),
    branch_code: text(identity?.branch_code, "YGN"),
    assigned_zone: text(identity?.assigned_zone),
    role: inferWorkforceRole(workerCode || normalizedLogin, identity),
    signedInAt: new Date().toISOString(),
  };
}

function buttonStyle(kind: "gold" | "blue" | "green" | "red" | "plain" | "ghost" = "plain") {
  const variants: Record<string, { bg: string; fg: string; border: string }> = {
    gold: { bg: C.gold, fg: C.bg, border: C.gold },
    blue: { bg: C.blue, fg: C.bg, border: C.blue },
    green: { bg: C.green, fg: C.bg, border: C.green },
    red: { bg: "rgba(248,113,113,0.14)", fg: C.red, border: "rgba(248,113,113,0.55)" },
    plain: { bg: C.panel2, fg: C.text, border: C.border },
    ghost: { bg: "transparent", fg: C.sub, border: C.border },
  };
  const v = variants[kind];
  return {
    minHeight: 44,
    borderRadius: 14,
    border: `1px solid ${v.border}`,
    background: v.bg,
    color: v.fg,
    fontWeight: 700,
    padding: "10px 14px",
    cursor: "pointer",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  } as React.CSSProperties;
}

function inputStyle() {
  return {
    width: "100%",
    minHeight: 46,
    boxSizing: "border-box",
    borderRadius: 14,
    border: `1px solid ${C.border}`,
    background: C.bg,
    color: C.text,
    outline: "none",
    padding: "10px 12px",
    fontSize: 14,
  } as React.CSSProperties;
}

function Card({ children, style }: { children: React.ReactNode; style?: React.CSSProperties }) {
  return (
    <section
      style={{
        border: `1px solid ${C.border}`,
        background: C.panel,
        borderRadius: 22,
        padding: 18,
        boxShadow: "0 16px 44px rgba(0,0,0,0.18)",
        ...style,
      }}
    >
      {children}
    </section>
  );
}

function Badge({ children, color = C.sub }: { children: React.ReactNode; color?: string }) {
  return (
    <span
      style={{
        border: `1px solid ${color}55`,
        background: `${color}18`,
        color,
        borderRadius: 999,
        padding: "5px 9px",
        fontSize: 12,
        fontWeight: 700,
        whiteSpace: "nowrap",
      }}
    >
      {children}
    </span>
  );
}

function ViewTitle({ icon: Icon, title, subtitle }: { icon: any; title: string; subtitle: string }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 14 }}>
      <div
        style={{
          width: 46,
          height: 46,
          borderRadius: 16,
          background: "rgba(246,184,75,0.16)",
          border: `1px solid rgba(246,184,75,0.36)`,
          color: C.gold,
          display: "grid",
          placeItems: "center",
        }}
      >
        <Icon size={22} />
      </div>
      <div>
        <h2 style={{ margin: 0, fontSize: 19 }}>{title}</h2>
        <p style={{ margin: "5px 0 0", color: C.sub, fontSize: 13 }}>{subtitle}</p>
      </div>
    </div>
  );
}

function viewFromHash(): View {
  const hash = (window.location.hash || "#/wall").replace(/^#/, "").toLowerCase();
  if (hash.includes("notification")) return "notifications";
  if (hash.includes("profile") || hash.includes("account")) return "profile";
  if (hash.includes("pickup")) return "pickup";
  if (hash.includes("delivery")) return "delivery";
  if (hash.includes("route") || hash.includes("map")) return "route";
  if (hash.includes("cod") || hash.includes("wallet") || hash.includes("settlement")) return "cod";
  if (hash.includes("support")) return "support";
  if (hash.includes("job")) return "jobs";
  return "wall";
}

function navHash(view: View) {
  if (view === "wall") return "#/wall";
  return `#/${view}`;
}

function visibleIdentity(session: RiderSession | null, identity: any) {
  return {
    name: text(identity?.display_name || session?.display_name, "Field Worker"),
    code: text(identity?.worker_code || session?.worker_code || session?.normalizedLogin, "WORKER---"),
    email: text(identity?.email || session?.email, "Not linked"),
    phone: text(identity?.phone || session?.phone, "-") || "-",
    branch: text(identity?.branch_code || session?.branch_code, "YGN"),
    zone: text(identity?.assigned_zone || session?.assigned_zone, "Not assigned"),
  };
}

async function enrichDeliveryArrivalState(supabase: any, jobs: RiderJob[]) {
  try {
    const { data, error } = await supabase.rpc("be_field_team_delivery_arrival_snapshot_v77");
    if (error || !data?.ok || !Array.isArray(data?.rows)) return jobs;
    const byWay = new Map<string, any>(
      data.rows.map((row: any) => [upper(row.delivery_way_id), row]),
    );
    return jobs.map((job: RiderJob) => {
      const way = upper((job as any).delivery_way_id || (job as any).tracking_no);
      const arrival = way ? byWay.get(way) : null;
      if (!arrival) return job;
      const arrivalStatus = upper(arrival.delivery_arrival_status);
      return {
        ...job,
        ...arrival,
        delivery_arrival_status: arrivalStatus,
        status: arrivalStatus || (job as any).status,
        pickup_status: arrivalStatus || (job as any).pickup_status,
        workflow_stage: arrivalStatus || (job as any).workflow_stage,
        rider_app_stage: arrivalStatus || (job as any).rider_app_stage,
        rider_status: arrivalStatus || (job as any).rider_status,
        delivery_status: arrivalStatus || (job as any).delivery_status,
        dispatch_status: arrivalStatus || (job as any).dispatch_status,
        mobile_status: arrivalStatus || (job as any).mobile_status,
      } as RiderJob;
    });
  } catch (error) {
    console.warn("Delivery arrival enrichment unavailable", error);
    return jobs;
  }
}

async function fetchRiderPayload(login: string) {
  const supabase = getRiderSupabase();

  if (!supabase) {
    throw new Error(
      "Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY, rebuild, and redeploy."
    );
  }

  const normalizedLogin = normalizeRiderLogin(login);
  const role = inferWorkforceRole(normalizedLogin);
  const normalizedEmail = normalizedLogin.includes("@")
    ? normalizedLogin
    : defaultRiderEmail(normalizedLogin);

  // Preferred V77 role-aware snapshot. It supplements consolidated-bulk
  // internal IDs while displaying the original operational D... Way IDs.
  try {
    let snapshotResult = await (supabase as any).rpc("be_field_team_mobile_snapshot_v77", {
      p_payload: {
        worker_code: normalizedLogin,
        login: normalizedLogin,
        email: normalizedEmail,
        role,
      },
    });
    let deliveryV77Available = !snapshotResult.error;

    if (snapshotResult.error) {
      snapshotResult = await supabase.rpc("be_field_team_mobile_snapshot", {
        p_payload: {
          worker_code: normalizedLogin,
          login: normalizedLogin,
          email: normalizedEmail,
          role,
        },
      });
      deliveryV77Available = false;
    }

    const { data, error } = snapshotResult;

    if (!error && data?.ok !== false) {
      const baseJobs = Array.isArray(data?.jobs)
        ? data.jobs.map((row: any) => ({
            ...row,
            mobile_role: role,
            delivery_v77_available: deliveryV77Available,
          }))
        : [];
      const jobs = await enrichDeliveryArrivalState(supabase, baseJobs);
      const notifications = Array.isArray(data?.notifications) ? data.notifications : [];
      return {
        identity: {
          ...(data?.identity || {}),
          worker_code: data?.identity?.worker_code || normalizedLogin,
          display_name: data?.identity?.display_name || normalizedLogin,
          email: data?.identity?.email || normalizedEmail,
          branch_code: data?.identity?.branch_code || "YGN",
          role,
        },
        jobs,
        notifications,
        source: `${data?.source || "rpc:be_field_team_mobile_snapshot"} / ${normalizedLogin}`,
      };
    }
  } catch (err) {
    console.warn("be_field_team_mobile_snapshot fallback triggered", err);
  }

  // Keep the existing Rider-specific RPC as a compatibility fallback.
  if (role === "rider") {
    try {
      const { data, error } = await supabase.rpc("be_rider_pickup_queue", {
        p_payload: {
          rider_code: normalizedLogin,
          rider_id: normalizedLogin,
          login: normalizedLogin,
        },
      });

      if (error) console.warn("be_rider_pickup_queue failed", error);

      const rows = data
        ? Array.isArray(data.pickups)
          ? data.pickups
          : Array.isArray(data.jobs)
            ? data.jobs
            : Array.isArray(data.data)
              ? data.data
              : []
        : [];

      if (rows.length > 0) {
        const notificationQueries: any[] = [
          supabase
            .from("be_app_notifications")
            .select("*")
            .eq("target_user_code", normalizedLogin)
            .order("created_at", { ascending: false })
            .limit(100),
          supabase
            .from("be_app_notifications")
            .select("*")
            .eq("target_role", role)
            .order("created_at", { ascending: false })
            .limit(100),
        ];

        if (normalizedEmail) {
          notificationQueries.push(
            supabase
              .from("be_app_notifications")
              .select("*")
              .eq("target_email", normalizedEmail)
              .order("created_at", { ascending: false })
              .limit(100)
          );
        }

        const nSettled = await Promise.allSettled(notificationQueries);
        const notificationsById = new Map<string, NotificationRow>();
        nSettled.forEach((res) => {
          if (res.status === "fulfilled" && !res.value.error) {
            for (const row of res.value.data || []) {
              const key = text(row.id || `${row.pickup_id || ""}-${row.created_at || ""}-${row.title || ""}`);
              notificationsById.set(key, row);
            }
          }
        });

        return {
          identity: {
            worker_code: normalizedLogin,
            display_name: rows.find((row: any) => row.rider_name)?.rider_name || normalizedLogin,
            email: normalizedEmail,
            branch_code: "YGN",
            role,
          },
          jobs: rows.map((row: any) => ({ ...row, mobile_role: role })),
          notifications: Array.from(notificationsById.values()),
          source: `rpc:be_rider_pickup_queue / ${normalizedLogin}`,
        };
      }
    } catch (err) {
      console.warn("be_rider_pickup_queue fallback triggered", err);
    }

    const { data, error } = await supabase.rpc("be_get_rider_sync_payload", {
      p_login: normalizedLogin,
    });

    if (!error && data) {
      return {
        identity: { ...(data.identity || {}), role },
        jobs: Array.isArray(data.jobs) ? data.jobs.map((row: any) => ({ ...row, mobile_role: role })) : [],
        notifications: Array.isArray(data.notifications) ? data.notifications : [],
        source: `${data.source || "rpc:be_get_rider_sync_payload"} / ${normalizedLogin}`,
      };
    }
  }

  // Direct-table fallback for every role.
  const codeField = role === "driver" ? "assigned_driver_code" : role === "helper" ? "assigned_helper_code" : "assigned_rider_code";
  const emailField = role === "driver" ? "assigned_driver_email" : role === "helper" ? "assigned_helper_email" : "assigned_rider_email";
  const jobQueries: any[] = [
    supabase.from("be_portal_pickup_requests").select("*").eq(codeField, normalizedLogin).limit(200),
  ];
  if (normalizedEmail) {
    jobQueries.push(supabase.from("be_portal_pickup_requests").select("*").eq(emailField, normalizedEmail).limit(200));
  }

  const settled = await Promise.allSettled(jobQueries);
  const byId = new Map<string, RiderJob>();
  settled.forEach((res) => {
    if (res.status === "fulfilled" && !res.value.error) {
      for (const row of res.value.data || []) byId.set(pickupId(row), { ...row, mobile_role: role });
    }
  });

  return {
    identity: {
      worker_code: normalizedLogin,
      display_name: normalizedLogin,
      email: normalizedEmail,
      branch_code: "YGN",
      role,
    },
    jobs: Array.from(byId.values()),
    notifications: [],
    source: `fallback:be_portal_pickup_requests / ${role} / ${normalizedLogin}`,
  };
}

function LoginPortal({ onSignedIn }: { onSignedIn: (session: RiderSession, payload?: any) => void }) {
  const [mode, setMode] = useState<LoginMode>("login");
  const [login, setLogin] = useState("RID001");
  const [password, setPassword] = useState("12345678");
  const [showPassword, setShowPassword] = useState(false);
  const [requestName, setRequestName] = useState("");
  const [requestPhone, setRequestPhone] = useState("");
  const [requestReason, setRequestReason] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");


  async function runWayplanDeliveryAction(job: any, action: string, extra: any = {}) {
    const { data, error } = await supabase.rpc("be_rider_wayplan_action", {
      p_payload: {
        wayplan_id: job.wayplan_id,
        delivery_way_id: job.delivery_way_id || job.tracking_no,
        action,
        ...extra,
      },
    });

    if (error) throw error;
    if (data?.ok === false) throw new Error(data?.error || "Wayplan delivery action failed.");
    return data;
  }


  async function beginGoogle() {
    setError(""); setSuccess(""); setLoading(true);
    try { await startGoogleSignIn("field", supabase); }
    catch (failure: any) { setError(failure?.message || "Google sign-in could not be started."); }
    finally { setLoading(false); }
  }

  const googleReturnHandled = useRef(false);
  useEffect(() => {
    if (googleReturnWorkspace() !== "field" || googleReturnHandled.current) return;
    googleReturnHandled.current = true;
    void (async () => {
      let signed = false;
      setError(""); setSuccess(""); setLoading(true);
      try {
        const google = await finishGoogleSignIn("field");
        if ((await supabase.auth.getSession()).data.session) throw new Error("Sign out of the current field account before switching.");
        const result = await supabase.auth.setSession({ access_token: google.access_token, refresh_token: google.refresh_token });
        if (result.error || !result.data.user?.email) throw result.error || new Error("Invalid Google session.");
        signed = true;
        const user = result.data.user;
        const authEmail = user.email.trim().toLowerCase();
        
        const assurance = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
        if (assurance.error || !assurance.data || (assurance.data.nextLevel === "aal2" && assurance.data.currentLevel !== "aal2")) {
          throw new Error("Additional verification is required. Complete your existing MFA sign-in first.");
        }
        const { data: resolved, error: denied } = await supabase.rpc("be_field_team_resolve_login", { p_login: authEmail });
        if (denied || !resolved?.ok || String(resolved.auth_user_id) !== user.id ||
            String(resolved.email).toLowerCase() !== authEmail || !resolved.worker_code ||
            !["rider","driver","helper"].includes(String(resolved.role).toLowerCase())) {
          throw new Error("Google account does not match an active field assignment.");
        }
        const {data: profile, error: profileError} = await supabase.rpc("be_login_access_profile");
        if (profileError || !profile?.authorized || profile.auth_user_id !== user.id || profile.must_change_password !== false) {
          throw new Error("Account access or required password change must be verified first.");
        }
        clearAllSessions();
        const workerCode = String(resolved.worker_code);
        let payload: any = { identity: resolved, jobs: [], notifications: [], source: "auth:google" };
        try {
          const loaded = await fetchRiderPayload(workerCode);
          payload = { ...loaded, identity: { ...(loaded?.identity || {}), ...resolved, worker_code: workerCode, email: authEmail } };
        } catch { /* authenticated field account can retry sync */ }
        const check = await supabase.auth.getSession();
        if (check.error || check.data.session?.user.id !== user.id) throw new Error("Field session changed. Sign in again.");
        const fieldSession = makeSession(workerCode, { ...payload.identity, ...resolved, worker_code: workerCode, email: authEmail });
        saveSession(fieldSession);
        onSignedIn(fieldSession, payload);
      } catch (failure: any) {
        if (signed) { try { await supabase.auth.signOut({ scope: "local" }); } catch {} clearAllSessions(); }
        setError(failure?.message || "Google sign-in could not be verified. Use your password.");
      } finally { setLoading(false); }
    })();
  }, []);

  async function signIn(e?: React.FormEvent) {
    e?.preventDefault();
    setError("");
    setSuccess("");

    const requestedLogin = login.trim();
    if (!requestedLogin) {
      setError("Enter your Rider / Driver / Helper code or registered email.");
      return;
    }
    if (!password.trim()) {
      setError("Enter your password.");
      return;
    }

    setLoading(true);
    try {
      if (!riderSupabaseConfigured()) {
        throw new Error("Supabase is not configured. This field app requires authenticated Supabase login.");
      }

      clearAllSessions();
      try { await supabase.auth.signOut({ scope: "local" }); } catch {}

      const normalizedRequested = normalizeRiderLogin(requestedLogin);
      const { data: resolved, error: resolveError } = await supabase.rpc("be_field_team_resolve_login", {
        p_login: normalizedRequested || requestedLogin,
      });

      if (resolveError) throw new Error("Could not resolve this workforce login: " + resolveError.message);
      if (!resolved?.ok || !resolved?.email || !resolved?.auth_user_id) {
        throw new Error(
          resolved?.error === "workforce_login_not_mapped"
            ? "This Rider / Driver / Helper account is not mapped to Supabase Auth. Contact an administrator."
            : "This workforce login is not available for authenticated field-app access."
        );
      }

      const authEmail = String(resolved.email).trim().toLowerCase();
      const workerCode = String(resolved.worker_code || normalizedRequested || requestedLogin).trim().toUpperCase();

      const auth = await supabase.auth.signInWithPassword({ email: authEmail, password });
      if (auth.error) throw new Error("Invalid workforce code/email or password.");
      if (!auth.data?.session?.access_token || !auth.data?.session?.refresh_token || !auth.data?.user?.id) {
        throw new Error("Supabase authentication did not return a valid session. Please sign in again.");
      }
      if (String(auth.data.user.id) !== String(resolved.auth_user_id)) {
        await supabase.auth.signOut({ scope: "local" });
        throw new Error("Authenticated user does not match the workforce account mapping.");
      }

      const riderClient = getRiderSupabase();
      if (riderClient && riderClient !== supabase) {
        const mirrored = await riderClient.auth.setSession({
          access_token: auth.data.session.access_token,
          refresh_token: auth.data.session.refresh_token,
        });
        if (mirrored.error) {
          await supabase.auth.signOut({ scope: "local" });
          throw new Error("Could not initialize the field-app Auth session: " + mirrored.error.message);
        }
      }

      let payload = { identity: resolved, jobs: [], notifications: [], source: "auth:be_field_team_resolve_login" };
      try {
        const loaded = await fetchRiderPayload(workerCode);
        payload = {
          ...loaded,
          identity: { ...(loaded?.identity || {}), ...resolved, worker_code: workerCode, email: authEmail },
        };
      } catch (payloadError) {
        console.warn("Initial authenticated payload sync failed; session remains valid", payloadError);
      }

      const { data: sessionCheck, error: sessionError } = await supabase.auth.getSession();
      if (sessionError || !sessionCheck?.session?.access_token) {
        clearAllSessions();
        throw new Error("Authenticated session was lost before app startup. Please sign in again.");
      }

      const session = makeSession(workerCode, {
        ...(payload.identity || {}),
        ...resolved,
        worker_code: workerCode,
        email: authEmail,
      });
      saveSession(session);
      onSignedIn(session, payload);
    } catch (err) {
      clearAllSessions();
      setError(err?.message || "Could not sign in.");
    } finally {
      setLoading(false);
    }
  }

  async function requestAccess(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setSuccess("");
    if (!login.includes("@") || !requestName.trim()) {
      setError("Enter your full name and company email.");
      return;
    }
    setLoading(true);
    try {
      const supabase = getRiderSupabase();
      if (supabase) {
        const { error } = await supabase.from("be_app_notifications").insert({
          notification_type: "RIDER_ACCESS_REQUEST",
          title: "Rider app access request",
          body: `${requestName} requested Rider App access`,
          target_role: "super_admin",
          target_branch: "YGN",
          target_email: login.trim().toLowerCase(),
          is_read: false,
          metadata: {
            name: requestName,
            email: login.trim().toLowerCase(),
            phone: requestPhone,
            reason: requestReason,
            source: "rider_app_signup",
          },
        });
        if (error) throw error;
      }
      setSuccess("Access request submitted. Admin can provision your Supabase Auth and workforce account.");
      setMode("login");
    } catch (err: any) {
      setError(err?.message || "Could not submit access request.");
    } finally {
      setLoading(false);
    }
  }

  async function forgotPassword(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setSuccess("");
    if (!login.includes("@")) {
      setError("Enter your registered email address first.");
      return;
    }
    setLoading(true);
    try {
      const normalizedEmail = login.trim().toLowerCase();
      const response = await fetch("/api/password-recovery", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: normalizedEmail, mode: "rider" }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        const code = String(result?.error || "");
        throw new Error(code === "rate_limited" ? "Please wait and try again." : code === "invalid_email" ? "Please enter a valid email address." : "Could not send reset email.");
      }
      setSuccess("Password reset email sent. Check your inbox.");
      setMode("login");
    } catch (err: any) {
      setError(err?.message || "Could not send reset email.");
    } finally {
      setLoading(false);
    }
  }

  async function quickUnlock() {
    setError("");
    const saved = readSavedSession();
    if (!saved) {
      setError("No remembered field-team session. Sign in once first.");
      return;
    }
    if (!("PublicKeyCredential" in window)) {
      setError("This browser does not expose passkey / biometric unlock. Use workforce code/email and password.");
      return;
    }

    const { data, error: authError } = await supabase.auth.getSession();
    if (authError || !data?.session?.access_token) {
      clearAllSessions();
      setError("Your secure session has expired. Sign in again with your workforce code/email and password.");
      return;
    }

    saveSession(saved);
    onSignedIn(saved);
  }

  const configured = riderSupabaseConfigured();

  return (
    <main
      style={{
        minHeight: "100vh",
        background:
          "radial-gradient(circle at 18% 20%, rgba(78,168,222,0.18), transparent 34%), radial-gradient(circle at 80% 0%, rgba(246,184,75,0.14), transparent 30%), #061524",
        color: C.text,
        display: "grid",
        placeItems: "center",
        padding: 18,
        fontFamily: "Poppins, Inter, system-ui, sans-serif",
      }}
    >
      <style>{globalStyle}</style>
      <section
        style={{
          width: "min(1120px, 100%)",
          display: "grid",
          gridTemplateColumns: "minmax(0, 1.15fr) minmax(320px, 0.85fr)",
          gap: 18,
          alignItems: "stretch",
        }}
        className="be-login-grid"
      >
        <Card
          style={{
            padding: 26,
            minHeight: 540,
            background:
              "linear-gradient(145deg, rgba(11,34,54,0.96), rgba(16,43,69,0.72)), repeating-linear-gradient(90deg, rgba(78,168,222,0.08) 0 1px, transparent 1px 70px)",
            position: "relative",
            overflow: "hidden",
          }}
        >
          <div style={{ position: "absolute", inset: "auto -80px -80px auto", width: 240, height: 240, borderRadius: 999, background: "rgba(78,168,222,0.10)" }} />
          <div style={{ color: C.gold, letterSpacing: "0.35em", fontSize: 13, fontWeight: 800 }}>BRITIUM EXPRESS RIDER</div>
          <h1 style={{ margin: "26px 0 12px", fontSize: 44, lineHeight: 1.03, maxWidth: 650 }}>
            Field Command Wall for pickup, delivery, COD, and exceptions.
          </h1>
          <p style={{ color: C.sub, fontSize: 16, lineHeight: 1.65, maxWidth: 720 }}>
            Sign in once, then your wall page, profile, notifications, route, pickup, delivery, COD, and logout controls stay available from every screen.
          </p>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 12, marginTop: 30 }} className="be-three-grid">
            <Card style={{ background: "rgba(6,21,36,0.55)", boxShadow: "none" }}>
              <ShieldCheck color={C.green} />
              <h3>Backend only</h3>
              <p>Jobs come from Supabase assignment payloads, not mock rows.</p>
            </Card>
            <Card style={{ background: "rgba(6,21,36,0.55)", boxShadow: "none" }}>
              <Bell color={C.gold} />
              <h3>Notifications</h3>
              <p>Assignment and status alerts are visible and markable as read.</p>
            </Card>
            <Card style={{ background: "rgba(6,21,36,0.55)", boxShadow: "none" }}>
              <PackageCheck color={C.blue} />
              <h3>Action buttons</h3>
              <p>Accept, arrive, verify, collect, deliver, exception, and COD actions.</p>
            </Card>
          </div>
          <div style={{ marginTop: 28, display: "flex", gap: 10, flexWrap: "wrap" }}>
            <Badge color={configured ? C.green : C.red}>{configured ? "Supabase configured" : "Supabase env missing"}</Badge>
            <Badge color={C.cyan}>No role selection</Badge>
            <Badge color={C.gold}>Wall page included</Badge>
          </div>
        </Card>

        <Card style={{ padding: 24 }}>
          <div style={{ display: "flex", gap: 8, marginBottom: 18 }}>
            <button onClick={() => setMode("login")} style={buttonStyle(mode === "login" ? "gold" : "ghost")}>Login</button>
            <button onClick={() => setMode("signup")} style={buttonStyle(mode === "signup" ? "gold" : "ghost")}><UserPlus size={16} /> Sign up</button>
            <button onClick={() => setMode("forgot")} style={buttonStyle(mode === "forgot" ? "gold" : "ghost")}>Forgot</button>
          </div>

          {error && <div style={{ border: `1px solid ${C.red}`, background: "rgba(248,113,113,0.12)", color: C.red, borderRadius: 14, padding: 12, marginBottom: 14 }}>{error}</div>}
          {success && <div style={{ border: `1px solid ${C.green}`, background: "rgba(52,211,153,0.12)", color: C.green, borderRadius: 14, padding: 12, marginBottom: 14 }}>{success}</div>}

          {mode === "login" && (
            <form onSubmit={signIn} style={{ display: "grid", gap: 14 }}>
              <div>
                <label>Rider / Driver / Helper code or email</label>
                <div style={{ position: "relative" }}>
                  <User size={18} style={{ position: "absolute", left: 13, top: 14, color: C.sub }} />
                  <input value={login} onChange={(e) => setLogin(e.target.value)} placeholder="RID001 / DRV001 / HLP001 or company email" style={{ ...inputStyle(), paddingLeft: 42 }} />
                </div>
              </div>
              <div>
                <label>Password</label>
                <div style={{ position: "relative" }}>
                  <Lock size={18} style={{ position: "absolute", left: 13, top: 14, color: C.sub }} />
                  <input value={password} onChange={(e) => setPassword(e.target.value)} type={showPassword ? "text" : "password"} placeholder="Password" style={{ ...inputStyle(), paddingLeft: 42, paddingRight: 42 }} />
                  <button type="button" onClick={() => setShowPassword(!showPassword)} style={{ position: "absolute", right: 10, top: 8, ...buttonStyle("ghost"), minHeight: 30, padding: 6 }}>
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>
              <button type="submit" disabled={loading} style={buttonStyle("gold")}>{loading ? <RefreshCw size={17} className="be-spin" /> : <ShieldCheck size={17} />} Sign in</button>
              <GoogleSignInButton disabled={loading} onClick={() => void beginGoogle()}>Sign in with Google / Google ဖြင့် ဝင်ရောက်ရန်</GoogleSignInButton>
              <button type="button" onClick={quickUnlock} style={buttonStyle("plain")}><Fingerprint size={17} /> Biometric / passkey quick unlock</button>
            </form>
          )}

          {mode === "signup" && (
            <form onSubmit={requestAccess} style={{ display: "grid", gap: 14 }}>
              <div><label>Full name</label><input value={requestName} onChange={(e) => setRequestName(e.target.value)} style={inputStyle()} placeholder="Rider full name" /></div>
              <div><label>Company email</label><input value={login} onChange={(e) => setLogin(e.target.value)} style={inputStyle()} placeholder="rider_ygn_0001@britiumventures.com" /></div>
              <div><label>Phone</label><input value={requestPhone} onChange={(e) => setRequestPhone(e.target.value)} style={inputStyle()} placeholder="09..." /></div>
              <div><label>Request note</label><textarea value={requestReason} onChange={(e) => setRequestReason(e.target.value)} style={{ ...inputStyle(), minHeight: 84 }} placeholder="Need access to Rider App" /></div>
              <button disabled={loading} style={buttonStyle("gold")}><UserPlus size={17} /> Submit access request</button>
            </form>
          )}

          {mode === "forgot" && (
            <form onSubmit={forgotPassword} style={{ display: "grid", gap: 14 }}>
              <p style={{ color: C.sub, lineHeight: 1.55 }}>Enter your registered Supabase Auth email. You will receive a password reset link.</p>
              <div><label>Email</label><input value={login} onChange={(e) => setLogin(e.target.value)} style={inputStyle()} placeholder="rider_ygn_0001@britiumventures.com" /></div>
              <button disabled={loading} style={buttonStyle("gold")}><Mail size={17} /> Send reset email</button>
            </form>
          )}
        </Card>
      </section>
    </main>
  );
}

type JobScreen = "jobs" | "pickup" | "delivery" | "cod";

function DeliveryJourney({ job }: { job: RiderJob }) {
  const s=upper(job.mobile_status || job.stop_status || job.rider_status || job.dispatch_status || "");
  const delivered=isDelivered(job);
  const arrived=isArrivedAtCustomer(job);
  const out=isOutForDelivery(job) || arrived || delivered;
  const accepted=isDeliveryAccepted(job) || out || delivered;
  const steps=[
    {label:"Assignment Received",done:true},
    {label:"Parcel Accepted",done:accepted},
    {label:"Delivery Started",done:out},
    {label:"Arrived at Customer",done:arrived || delivered},
    {label:"Recipient Verification",done:delivered},
    {label:"COD / Payment Confirmation",done:delivered},
    {label:"Proof Photo + Recipient Signature",done:delivered},
    {label:"Delivery Completed",done:delivered},
  ];
  return <div style={{display:"grid",gridTemplateColumns:"repeat(4,minmax(0,1fr))",gap:8,marginTop:10}} className="be-four-grid">
    {steps.map((step,index)=><div key={step.label} style={{border:`1px solid ${step.done?C.green:C.border}`,background:step.done?"rgba(52,211,153,.08)":C.panel3,borderRadius:12,padding:9}}>
      <div style={{fontSize:10,color:step.done?C.green:C.dim,fontWeight:900}}>STEP {index+1}</div>
      <div style={{fontSize:11,color:step.done?C.text:C.sub,fontWeight:700,marginTop:3}}>{step.label}</div>
    </div>)}
  </div>;
}

function DeliveryHistory({job}:{job:RiderJob}) {
  const items=[
    ["Assignment received", (job as any).assigned_at || (job as any).wayplan_created_at || (job as any).created_at],
    ["Dispatched from warehouse", (job as any).dispatched_at || (job as any).dispatch_scan_at],
    ["Accepted by rider", (job as any).handed_over_to_rider_at],
    ["Last delivery activity", (job as any).updated_at],
    ["Delivered", (job as any).delivered_at],
  ].filter((item)=>Boolean(item[1]));
  return <div style={{border:`1px solid ${C.border}`,background:C.panel3,borderRadius:14,padding:12}}>
    <div style={{fontSize:12,fontWeight:900,color:C.sub,textTransform:"uppercase",letterSpacing:1}}>Delivery History</div>
    <div style={{display:"grid",gap:8,marginTop:10}}>
      {items.length ? items.map(([label,ts])=><div key={String(label)} style={{display:"flex",justifyContent:"space-between",gap:12,fontSize:12}}>
        <span style={{color:C.text,fontWeight:700}}>{String(label)}</span>
        <span style={{color:C.dim}}>{compactDate(ts)}</span>
      </div>) : <span style={{color:C.dim,fontSize:12}}>No history timestamp available yet.</span>}
    </div>
  </div>;
}

function DeliveryControlPanel({
  job,
  onAction,
  onModal,
}: {
  job: RiderJob;
  onAction: (job: RiderJob, action: string, remark?: string) => void;
  onModal: (job: RiderJob, mode: ModalMode) => void;
}) {
  const state=upper((job as any).mobile_status || (job as any).stop_status || (job as any).rider_status || (job as any).dispatch_status || "");
  const isAccepted=["RIDER_ACCEPTED","DELIVERY_ACCEPTED","ACCEPTED_FOR_DELIVERY"].includes(state);
  const isOut=["OUT_FOR_DELIVERY","DELIVERY_STARTED"].includes(state);
  const isArrived=state==="ARRIVED_AT_CUSTOMER";
  const isDone=["DELIVERED","COMPLETED"].includes(state);

  if(isDone) return <div style={{border:`1px solid ${C.green}`,background:"rgba(52,211,153,.10)",color:C.green,borderRadius:14,padding:12,fontWeight:800}}>Delivery completed.</div>;

  return <div data-delivery-control-v161="true" style={{border:`2px solid ${C.blue}`,background:"rgba(78,168,222,.08)",borderRadius:16,padding:14,display:"grid",gap:10}}>
    <div style={{display:"flex",justifyContent:"space-between",gap:10,flexWrap:"wrap",alignItems:"center"}}>
      <div>
        <div style={{fontSize:12,color:C.sub,fontWeight:800,textTransform:"uppercase"}}>Delivery Control</div>
        <div style={{fontSize:18,fontWeight:900,color:C.text,marginTop:2}}>{state || "READY_FOR_DELIVERY"}</div>
      </div>
      <Badge color={C.blue}>Backend-driven next action</Badge>
    </div>
    {isAccepted && <button type="button" data-delivery-primary-action="START" onClick={()=>onAction(job,"OUT_FOR_DELIVERY","Rider started customer delivery")} style={{...buttonStyle("blue"),minHeight:52,fontSize:15}}>Start Delivery</button>}
    {isOut && <button type="button" data-delivery-primary-action="ARRIVE" onClick={()=>onAction(job,"ARRIVED_AT_CUSTOMER","Rider GPS-confirmed arrival at customer")} style={{...buttonStyle("gold"),minHeight:52,fontSize:15}}><MapPin size={18}/> Arrived at Customer</button>}
    {isArrived && <button type="button" data-delivery-primary-action="VERIFY" onClick={()=>onModal(job,"delivery")} style={{...buttonStyle("green"),minHeight:52,fontSize:15}}>Verify Recipient, Payment & Proof</button>}
    {!isAccepted && !isOut && !isArrived && <button type="button" data-delivery-primary-action="ACCEPT" onClick={()=>onAction(job,"ACCEPTED","Rider accepted delivery parcel")} style={{...buttonStyle("plain"),minHeight:52,fontSize:15}}><CheckCircle2 size={18}/> Accept Delivery</button>}
    <button type="button" onClick={()=>onModal(job,"exception")} style={{...buttonStyle("red"),minHeight:46}}><AlertTriangle size={16}/> Delivery Exception / Reschedule</button>
  </div>;
}

function JobCard({
  job,
  onAction,
  onModal,
  onVerifyRelease,
  busy,
  screen,
  workerRole,
  deliveryActionKey,
}: {
  job: RiderJob;
  onAction: (job: RiderJob, action: string, remark?: string) => void;
  onModal: (job: RiderJob, mode: ModalMode) => void;
  onVerifyRelease: (job: RiderJob) => void;
  busy: boolean;
  screen: JobScreen;
  workerRole: string;
  deliveryActionKey?: string;
}) {
  const id = pickupId(job);
  const displayId = text(
    (job as any).display_way_id ||
      (job as any).operational_way_id ||
      (job as any).source_waybill_no ||
      (job as any).waybill_no ||
      id,
  );
  const status = statusLabel(job);
  const cod = Number(job.rider_cod_amount || job.cod_amount || job.item_price || 0);
  const delivered = isDelivered(job);
  const exception = isException(job);
  const stage = pickupActionStage(job);
  const helperMode = inferWorkforceRole(workerRole) === "helper";
  const primaryFieldMode = !helperMode && ["rider", "driver"].includes(inferWorkforceRole(workerRole));
  const helperEvidenceReady =
    Boolean((job as any).assigned_helper_code || (job as any).assigned_helper_email) &&
    ["APPROVED", "PARTIAL_REVIEW", "PENDING_REVIEW"].includes(upper((job as any).photo_review_status));
  const deliveryV77Available = Boolean((job as any).delivery_v77_available);

  const deliveryMode =
    screen === "delivery" ||
    (screen === "jobs" &&
      hasJobStatus(
        job,
        "DISPATCHED",
        "READY_FOR_DELIVERY",
        "ASSIGNED_FOR_DELIVERY",
        "DELIVERY_ASSIGNED",
        "RIDER_ACCEPTED",
        "DELIVERY_ACCEPTED",
        "ACCEPTED_FOR_DELIVERY",
        "OUT_FOR_DELIVERY",
        "DELIVERY_STARTED",
        "ARRIVED_AT_CUSTOMER"
      ));

  const deliveryActionBusy = Boolean(deliveryActionKey && deliveryActionKey.startsWith(id + ":"));

  const pickupMode =
    screen === "pickup" ||
    (screen === "jobs" && !deliveryMode);

  const canReportPickupException =
    pickupMode &&
    !exception &&
    !delivered &&
    !isDeliveredToWarehouse(job) &&
    !isWarehouseAccepted(job);

  return (
    <Card style={{ display: "grid", gap: 12 }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
        <div>
          <div style={{ fontSize: 18, fontWeight: 800 }}>{displayId}</div>
          {displayId !== id ? <div style={{ color: C.dim, marginTop: 2, fontSize: 11 }}>Internal: {id}</div> : null}
          <div style={{ color: C.sub, marginTop: 4 }}>
            {text(job.merchant_name || job.customer_name || job.sender_name, "Merchant / customer")}
          </div>
        </div>
        <Badge color={exception ? C.red : delivered || isWarehouseAccepted(job) ? C.green : C.gold}>
          {status}
        </Badge>
      </div>

      <div
        style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 10 }}
        className="be-three-grid"
      >
        <div><small>Township</small><strong>{text(job.township || job.pickup_township, "-")}</strong></div>
        <div><small>Parcels</small><strong>{text(job.expected_parcels || job.delivery_line_count || 1)}</strong></div>
        <div><small>COD</small><strong>{money(cod)}</strong></div>
      </div>

      <div style={{ color: C.sub, display: "flex", gap: 8, alignItems: "flex-start" }}>
        <MapPin size={17} style={{ marginTop: 2, flex: "0 0 auto" }} />
        <span>{text(job.pickup_address || job.delivery_address || job.address, "No address in backend record")}</span>
      </div>

      {pickupMode && stage === "collected" && (
        <div
          style={{
            border: `1px solid ${C.green}`,
            background: "rgba(52,211,153,0.10)",
            color: C.green,
            borderRadius: 14,
            padding: 12,
          }}
        >
          <strong style={{ color: C.green }}>WAYBILL READY</strong>
          <div style={{ marginTop: 4 }}>
            Pickup is verified and collected. Data Entry waybill generation is unlocked.
          </div>
        </div>
      )}

      {pickupMode && isDeliveredToWarehouse(job) && (
        <div
          style={{
            border: `1px solid ${C.gold}`,
            background: "rgba(246,184,75,0.10)",
            color: C.gold,
            borderRadius: 14,
            padding: 12,
          }}
        >
          Delivered to Warehouse. Waiting for warehouse staff acceptance.
        </div>
      )}

      {pickupMode && isWarehouseAccepted(job) && (
        <div
          style={{
            border: `1px solid ${C.green}`,
            background: "rgba(52,211,153,0.10)",
            color: C.green,
            borderRadius: 14,
            padding: 12,
          }}
        >
          Accepted by Warehouse.
          {job.warehouse_remark || job.exception_reason
            ? ` Remark: ${job.warehouse_remark || job.exception_reason}`
            : ""}
        </div>
      )}

      {deliveryMode && !delivered && !exception && !helperMode && (
        <div style={{ border:`1px solid ${C.blue}`,background:"rgba(78,168,222,.08)",color:C.text,borderRadius:14,padding:12 }}>
          <strong style={{ color:C.blue }}>Delivery verification process</strong>
          <div style={{ marginTop:6, color:C.sub, fontSize:12, lineHeight:1.6 }}>
            {isArrivedAtCustomer(job)
              ? "Arrival confirmed. Verify recipient, collect required COD, attach approved proof photo, then submit Delivered."
              : isOutForDelivery(job)
                ? "Delivery started. Go to the customer and press Arrived at Customer with GPS before final verification."
                : isDeliveryAccepted(job)
                  ? "Parcel accepted. Press Start Delivery to begin the route."
                  : "Assignment is ready. Accept the parcel to continue."}
          </div>
        </div>
      )}

      {deliveryMode && <DeliveryJourney job={job} />}
      {deliveryMode && <DeliveryHistory job={job} />}
      {deliveryMode && !delivered && !exception && !helperMode && (
        <DeliveryControlPanel job={job} onAction={onAction} onModal={onModal} />
      )}
      {deliveryMode && (
        <div style={{display:"flex",gap:8,flexWrap:"wrap",alignItems:"center"}}>
          <Badge color={C.blue}>Current state: {upper((job as any).mobile_status || (job as any).stop_status || (job as any).rider_status || "READY_FOR_DELIVERY")}</Badge>
          <span style={{fontSize:11,color:C.sub}}>Next action buttons remain clickable; backend validation controls the workflow.</span>
        </div>
      )}
      {deliveryMode && deliveryActionBusy && (
        <div style={{border:`1px solid ${C.gold}`,background:"rgba(246,184,75,.08)",color:C.gold,borderRadius:12,padding:10,fontSize:12,fontWeight:800}}>
          Saving this delivery action… repeated clicks are ignored until the save finishes.
        </div>
      )}

      {helperMode && <div style={{ border:`1px solid ${C.blue}`,background:"rgba(78,168,222,.10)",color:C.blue,borderRadius:12,padding:10,fontWeight:800 }}>Helper assist mode: accept assignment, upload pickup evidence, and report exceptions. Final verification requires the assigned rider or driver.</div>}
      {pickupMode && primaryFieldMode && helperEvidenceReady && stage !== "collected" && stage !== "handover" && stage !== "warehouse_accepted" && (
        <div style={{ border:`1px solid ${C.blue}`,background:"rgba(78,168,222,.08)",color:C.blue,borderRadius:12,padding:10 }}>
          <strong style={{ color: C.blue }}>Helper evidence is ready for primary-worker finalization.</strong>
          <div style={{ marginTop: 4, fontSize: 12 }}>
            Review the existing parcel photos/weights, then Verify Pickup or use VERIFY & RELEASE TO DATA ENTRY after arriving at pickup.
          </div>
        </div>
      )}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        {pickupMode && stage === "assigned" && (
          <button
            type="button"
            disabled={busy}
            style={buttonStyle("plain")}
            onClick={() => onAction(job, "ACCEPTED", "Rider accepted assignment")}
          >
            <CheckCircle2 size={16} /> Accept
          </button>
        )}

        {pickupMode && stage === "accepted" && !helperMode && (
          <button
            type="button"
            disabled={busy}
            style={buttonStyle("blue")}
            onClick={() => onAction(job, "ARRIVED_AT_PICKUP", "Rider arrived at pickup location")}
          >
            Arrived at Pickup
          </button>
        )}

        {pickupMode && (stage === "arrived" || (helperMode && stage === "accepted")) && (
          <button
            type="button"
            disabled={busy}
            style={buttonStyle("gold")}
            onClick={() => onModal(job, "pickup")}
          >
            {helperMode ? "Upload Pickup Evidence" : "Verify Pickup"}
          </button>
        )}

        {pickupMode && stage === "arrived" && primaryFieldMode && (
          <button
            type="button"
            disabled={busy}
            style={buttonStyle("green")}
            onClick={() => onVerifyRelease(job)}
          >
            VERIFY & RELEASE TO DATA ENTRY
          </button>
        )}

        {pickupMode && stage === "verified" && !helperMode && (
          <button
            type="button"
            disabled={busy}
            style={buttonStyle("green")}
            onClick={() => onAction(job, "PICKUP_COLLECTED", "Pickup collected after parcel verification")}
          >
            RELEASE TO DATA ENTRY
          </button>
        )}

        {pickupMode && stage === "collected" && !helperMode && (
          <button
            type="button"
            disabled={busy}
            style={buttonStyle("green")}
            onClick={() =>
              onAction(
                job,
                "DELIVERED_TO_WAREHOUSE",
                "Rider handed the collected parcel to the origin warehouse"
              )
            }
          >
            <PackageCheck size={16} /> Delivered to Warehouse
          </button>
        )}

        {canReportPickupException && (
          <button
            type="button"
            disabled={busy}
            style={buttonStyle("red")}
            onClick={() => onModal(job, "exception")}
          >
            <AlertTriangle size={16} /> Pickup Exception
          </button>
        )}

        {deliveryMode && !delivered && !exception && !isDeliveryAccepted(job) && !isOutForDelivery(job) && !isArrivedAtCustomer(job) && !helperMode && (
          <button
            type="button"
            aria-busy={deliveryActionBusy}
            style={{...buttonStyle("plain"), opacity: deliveryActionBusy ? 0.72 : 1}}
            onClick={() => onAction(job, "ACCEPTED", "Rider accepted delivery parcel")}
          >
            <CheckCircle2 size={16} /> Accept Delivery
          </button>
        )}

        {deliveryMode && !delivered && !exception && isDeliveryAccepted(job) && !isOutForDelivery(job) && !isArrivedAtCustomer(job) && !helperMode && (
          <button
            type="button"
            aria-busy={deliveryActionBusy}
            style={{...buttonStyle("blue"), opacity: deliveryActionBusy ? 0.72 : 1}}
            onClick={() => onAction(job, "OUT_FOR_DELIVERY", "Rider started customer delivery")}
          >
            Start Delivery
          </button>
        )}

        {deliveryMode && deliveryV77Available && !delivered && !exception && isOutForDelivery(job) && !isArrivedAtCustomer(job) && !helperMode && (
          <button
            type="button"
            aria-busy={deliveryActionBusy}
            style={{...buttonStyle("gold"), opacity: deliveryActionBusy ? 0.72 : 1}}
            onClick={() => onAction(job, "ARRIVED_AT_CUSTOMER", "Rider GPS-confirmed arrival at customer")}
          >
            <MapPin size={16} /> Arrived at Customer
          </button>
        )}

        {deliveryMode && !deliveryV77Available && !delivered && !exception && isOutForDelivery(job) && !helperMode && (
          <button
            type="button"
            aria-busy={deliveryActionBusy}
            style={{...buttonStyle("green"), opacity: deliveryActionBusy ? 0.72 : 1}}
            onClick={() => onModal(job, "delivery")}
          >
            Verify Delivery / Delivered
          </button>
        )}

        {deliveryMode && deliveryV77Available && !delivered && !exception && isArrivedAtCustomer(job) && !helperMode && (
          <button
            type="button"
            aria-busy={deliveryActionBusy}
            style={{...buttonStyle("green"), opacity: deliveryActionBusy ? 0.72 : 1}}
            onClick={() => onModal(job, "delivery")}
          >
            Verify Delivery / Delivered
          </button>
        )}

        {deliveryMode && !delivered && !exception && (
          <button
            type="button"
            aria-busy={deliveryActionBusy}
            style={{...buttonStyle("red"), opacity: deliveryActionBusy ? 0.72 : 1}}
            onClick={() => onModal(job, "exception")}
          >
            <AlertTriangle size={16} /> Delivery Exception
          </button>
        )}
      </div>
    </Card>
  );
}

function EmptyState({ title, body }: { title: string; body: string }) {
  return (
    <Card style={{ textAlign: "center", padding: 28 }}>
      <Package size={40} color={C.dim} />
      <h3 style={{ margin: "12px 0 8px" }}>{title}</h3>
      <p style={{ margin: 0, color: C.sub, lineHeight: 1.6 }}>{body}</p>
    </Card>
  );
}

function FieldPortal() {
  const [session, setSession] = useState<RiderSession | null>(() => googleReturnWorkspace() === "field" ? null : readSavedSession());
  const [view, setView] = useState<View>("wall");
  const [identity, setIdentity] = useState<any>(null);
  const [jobs, setJobs] = useState<RiderJob[]>([]);
  const [availablePickups, setAvailablePickups] = useState<RiderJob[]>([]);
  const [claimingPickupId, setClaimingPickupId] = useState("");
  const [notifications, setNotifications] = useState<NotificationRow[]>([]);
  const [source, setSource] = useState("not synced");
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [finishingAssignment, setFinishingAssignment] = useState(false);
  const [deliveryActionKey, setDeliveryActionKey] = useState("");
  const deliveryActionInFlight = useRef(new Set<string>());
  const [uploadingAll, setUploadingAll] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [selectedJob, setSelectedJob] = useState<RiderJob | null>(null);
  const [modal, setModal] = useState<ModalMode>(null);
  const [parcelCount, setParcelCount] = useState("1");
  const [recipientName, setRecipientName] = useState("");
  const [recipientPhone, setRecipientPhone] = useState("");
  const [codCollected, setCodCollected] = useState("0");
  const [paymentAllocations,setPaymentAllocations] = useState([]);
  const [proofUrl, setProofUrl] = useState("");
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [proofPreviewUrl, setProofPreviewUrl] = useState("");
  const [proofApproved, setProofApproved] = useState(false);
  const [proofPreparing, setProofPreparing] = useState(false);
  const [proofOperationId, setProofOperationId] = useState("");
  const [signatureFile, setSignatureFile] = useState<File | null>(null);
  const [signaturePreviewUrl, setSignaturePreviewUrl] = useState("");
  const [signatureApproved, setSignatureApproved] = useState(false);
  const [deliveryConfirmOpen,setDeliveryConfirmOpen]=useState(false);
  const [deliveryConfirmChoice,setDeliveryConfirmChoice]=useState<""|"yes"|"no">("");
  const selectedJobRef = useRef<RiderJob | null>(null);
  const modalRef = useRef<ModalMode>(null);
  const parcelPhotoOperations = useRef(new Map<string, { id: string; jobId: string; modal: ModalMode; controller: AbortController; previewUrl?: string }>());
  const workflowPhotoOperation = useRef<{ id: string; jobId: string; modal: ModalMode; controller: AbortController; previewUrl?: string } | null>(null);
  const pendingUploads = useRef(new Map<string, Promise<any>>());
  const modalSubmissionId = useRef("");
  const submissionInFlight = useRef(false);

  selectedJobRef.current = selectedJob;
  modalRef.current = modal;

  function cancelPhotoOperations() {
    parcelPhotoOperations.current.forEach((operation) => {
      operation.controller.abort();
      if (operation.previewUrl) URL.revokeObjectURL(operation.previewUrl);
    });
    parcelPhotoOperations.current.clear();
    workflowPhotoOperation.current?.controller.abort();
    if (workflowPhotoOperation.current?.previewUrl) URL.revokeObjectURL(workflowPhotoOperation.current.previewUrl);
    workflowPhotoOperation.current = null;
  }

  useEffect(() => () => cancelPhotoOperations(), []);

  useEffect(() => {
    let active = true;
    if (session || googleReturnWorkspace() === "field") return () => { active = false; };

    void (async () => {
      try {
        const { data: authData, error: authError } = await enterpriseSupabase.auth.getSession();
        if (authError || !authData?.session?.user) return;

        const { data: fieldIdentity, error: identityError } = await (enterpriseSupabase as any).rpc("be_current_field_team_identity");
        if (identityError || !fieldIdentity?.worker_code || !active) return;

        const mirrored = await supabase.auth.setSession({
          access_token: authData.session.access_token,
          refresh_token: authData.session.refresh_token,
        });
        if (mirrored.error) throw mirrored.error;

        const enterpriseSession = makeSession(String(fieldIdentity.worker_code), fieldIdentity);
        saveSession(enterpriseSession);
        if (active) {
          setIdentity(fieldIdentity);
          setSession(enterpriseSession);
          setSource("enterprise authenticated session → isolated mobile session");
          setMessage("Enterprise field-team login securely connected to Mobile Sandbox.");
        }
      } catch (bridgeError) {
        console.warn("Enterprise-to-Mobile Sandbox session bridge unavailable", bridgeError);
      }
    })();

    return () => { active = false; };
  }, [session]);

  function closeModal() {
    cancelPhotoOperations();
    setProofFile(null);
    setProofUrl("");
    setProofPreviewUrl("");
    setProofApproved(false);
    setProofPreparing(false);
    setProofOperationId("");
    if (signaturePreviewUrl.startsWith("blob:")) URL.revokeObjectURL(signaturePreviewUrl);
    setSignatureFile(null);
    setSignaturePreviewUrl("");
    setSignatureApproved(false);
    setDeliveryConfirmOpen(false);
    setDeliveryConfirmChoice("");
    setRescheduleDate("");
    setModal(null);
    modalSubmissionId.current = "";
  }

  async function storageObjectExists(storagePath: string) {
    const folder = storagePath.slice(0, storagePath.lastIndexOf("/"));
    const filename = storagePath.slice(storagePath.lastIndexOf("/") + 1);
    const result = await supabase.storage.from("rider-proofs").list(folder, { search: filename, limit: 1 });
    if (result.error) throw result.error;
    return result.data?.some((item: any) => item.name === filename) === true;
  }

  async function confirmStorageUpload(storagePath: string, file: File) {
    await confirmRiderStorageUpload({
      path: storagePath,
      pending: pendingUploads.current,
      objectExists: () => storageObjectExists(storagePath),
      upload: () => supabase.storage.from("rider-proofs").upload(storagePath, file, { cacheControl: "3600", upsert: false }),
    });
  }
  const [remark, setRemark] = useState("");
  const [exceptionReason, setExceptionReason] = useState("CUSTOMER_NOT_AVAILABLE");
  const [serverDeliveryExceptionRules, setServerDeliveryExceptionRules] = useState<RiderExceptionRule[]>([]);
  const deliveryExceptionRules = serverDeliveryExceptionRules.length ? serverDeliveryExceptionRules : DELIVERY_EXCEPTION_RULES;
  const fieldRulesForJob = (job: RiderJob): RiderExceptionRule[] =>
    isDeliveryJob(job) || isOutForDelivery(job) ? deliveryExceptionRules : PICKUP_EXCEPTION_RULES;
  const fieldRuleForJob = (job: RiderJob, code: string): RiderExceptionRule => {
    const list = fieldRulesForJob(job);
    return list.find((rule) => rule.code === code) || list[list.length - 1];
  };
  useEffect(() => {
    if (!session) return;
    const client = getRiderSupabase();
    if (!client) return;
    let active = true;
    void client.rpc("be_field_delivery_failure_reasons_v214").then(async ({ data, error }: any) => {
      if (error) {
        const fallback = await client.rpc("be_field_delivery_failure_reasons_v92");
        data = fallback.data;
        error = fallback.error;
      }
      if (!active || error || !Array.isArray(data?.reasons) || !data.reasons.length) return;
      const rules = data.reasons.map((r: any): RiderExceptionRule => ({
        processType: "DELIVERY",
        code: String(r.code || "").toUpperCase(),
        nameEn: String(r.name_en || r.code || ""),
        nameMm: String(r.name_mm || r.name_en || r.code || ""),
        mappedStatus: String(r.mapped_status || "DELIVERY_ATTEMPTED"),
        nextAction: String(r.next_action || "CUSTOMER_SERVICE_REVIEW"),
        failureCategory: String(r.failure_category || "INVALID_REASON"),
        // Database rules use YES/NO/COND strings. Treat conditional proof
        // conservatively as required until the condition can be evaluated.
        requirePhoto: ["YES", "TRUE", "COND", "CONDITIONAL"].includes(String(r.require_photo || "").toUpperCase()),
        requireRemark: r.require_remark == null
          ? (DELIVERY_EXCEPTION_RULES.find((local) => local.code === String(r.code || "").toUpperCase())?.requireRemark ?? true)
          : ["YES", "TRUE", "REQUIRED"].includes(String(r.require_remark).toUpperCase()),
      })).filter((r: RiderExceptionRule) => !!r.code);
      if (rules.length) setServerDeliveryExceptionRules(rules);
    }).catch(() => { /* Keep local safe fallback during connectivity loss. */ });
    return () => { active = false; };
  }, [session?.login]);

  const [rescheduleDate,setRescheduleDate]=useState("");
  const [pickupSearch, setPickupSearch] = useState("");
  const [parcelRows, setParcelRows] = useState<ParcelVerificationRow[]>([]);

  async function loadParcelVerificationQueue(pickupIdValue: string, job?: RiderJob) {
    try {
      const { data, error } = await supabase.rpc(
        "be_rider_parcel_verification_queue",
        {
          p_pickup_id: pickupIdValue,
        }
      );

      if (error) throw error;

      const rows = Array.isArray(data?.rows) ? data.rows : [];

      if (!rows.length) {
        setParcelRows(buildParcelRows(job || { pickup_id: pickupIdValue }));
        return;
      }

      setParcelRows(
        rows.map((row: any, index: number) => ({
          id:
            row.delivery_way_id ||
            row.tracking_no ||
            `${pickupIdValue}-${index + 1}`,

          index:
            row.parcel_sequence ||
            index + 1,

          parcelId:
            row.delivery_way_id ||
            row.tracking_no ||
            `${pickupIdValue}-${index + 1}`,

          deliveryWayId:
            row.delivery_way_id,

          trackingNo:
            row.tracking_no,

          waybillNo:
            row.waybill_no,

          weightKg:
            String(row.weight_kg || row.actual_weight_kg || 0),

          photoName: "",

          photoUrl:
            row.proof_url || "",

          signatureUrl:
            row.signature_url || "",

          remarks:
            row.remarks || "",

          verified:
            Boolean(row.verified) || upper(row.status) === "VERIFIED",

          uploadStatus:
            Boolean(row.verified) || upper(row.status) === "VERIFIED" ? "uploaded" : "idle",

          reviewStatus:
            row.review_status || row.photo_status || (Boolean(row.verified) || upper(row.status) === "VERIFIED" ? "APPROVED" : "PENDING_REVIEW"),

          rejectionReason:
            row.rejection_reason || row.photo_rejection_reason || "",

          reuploadRequired:
            ["PHOTO_REJECTED", "REUPLOAD_REQUIRED"].includes(upper(row.review_status || row.photo_status)),

          reviewedAt:
            row.reviewed_at || row.photo_checked_at || "",

          uploadError: "",
        }))
      );

    } catch (err) {
      console.error("Parcel verification queue error", err);
      setError("Parcel verification queue unavailable. Using Pickup ID suffix fallback rows.");
      setParcelRows(buildParcelRows(job || { pickup_id: pickupIdValue }));
    }
  }

  useEffect(() => {
    if (session) void load(session);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.normalizedLogin]);

  useEffect(() => {
    if (!session) return;
    const timer = window.setInterval(() => void load(session, true), 30000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.normalizedLogin]);

  function navigate(next: View) {
    setView(next);
  }

  async function load(nextSession = session, silent = false) {
    if (!nextSession) return;
    if (!silent) {
      setLoading(true);
      setError("");
      setMessage("");
    }
    try {
      const payload = await fetchRiderPayload(nextSession.normalizedLogin || nextSession.login);
      // Use the authenticated Enterprise registry for display only.
      // Worker codes and permissions continue to come from the assignment backend.
      let profileIdentity = payload.identity || null;
      const profileClient = getRiderSupabase();
      if (profileClient) {
        try {
          const { data: authData } = await profileClient.auth.getUser();
          if (authData?.user?.id) {
            const { data: unified, error: unifiedError } = await (profileClient as any)
              .rpc("be_my_unified_workforce_profile_v1");
            if (!unifiedError && unified?.ok && unified.auth_user_id === authData.user.id) {
              profileIdentity = {
                ...(payload.identity || {}),
                display_name: unified.full_name || payload.identity?.display_name,
                email: unified.email || payload.identity?.email,
                phone: unified.phone || payload.identity?.phone,
                branch_code: unified.branch_code || payload.identity?.branch_code,
                enterprise_employee_code: unified.employee_code || '',
                enterprise_role_label: unified.enterprise_role || '',
              };
            }
          }
        } catch (profileError) {
          console.warn("Enterprise profile unavailable; using authenticated mobile profile", profileError);
        }
      }
      setIdentity(profileIdentity);
      setJobs(payload.jobs || []);
      setNotifications(payload.notifications || []);
      setSource(payload.source || "backend");

      const client = getRiderSupabase();
      const activeRole = inferWorkforceRole(
        payload.identity?.role ||
        nextSession.role ||
        nextSession.worker_code ||
        nextSession.normalizedLogin ||
        nextSession.login
      );
      if (client && activeRole === "rider") {
        const { data: availableData, error: availableError } = await client.rpc(
          "be_rider_available_pickups_v139",
          { p_limit: 50 }
        );
        if (availableError) {
          console.warn("Available pickup queue unavailable", availableError);
          setAvailablePickups([]);
        } else {
          setAvailablePickups(
            Array.isArray((availableData as any)?.pickups)
              ? (availableData as any).pickups
              : []
          );
        }
      } else {
        setAvailablePickups([]);
      }
      if (payload.identity) {
        const refreshed = makeSession(nextSession.login || nextSession.normalizedLogin, profileIdentity);
        setSession(refreshed);
        saveSession(refreshed);
      }
      try {
        localStorage.setItem("britium_rider_last_jobs:2026-11-01", JSON.stringify(payload.jobs || []));
      } catch {
        // ignore
      }
    } catch (err: any) {
      setError(err?.message || "Could not synchronize Rider App.");
    } finally {
      if (!silent) setLoading(false);
    }
  }

  async function finishAssignment() {
    if (!session || finishingAssignment || busy) return;

    const confirmed = window.confirm(
      "All assigned tasks are complete. Finish this assignment and become available for the next assignment?"
    );
    if (!confirmed) return;

    setFinishingAssignment(true);
    setError("");
    setMessage("");

    try {
      const client = getRiderSupabase();
      if (!client) throw new Error("Supabase/session is missing.");

      const { data, error: finishError } = await client.rpc(
        "be_field_finish_assignments_v196"
      );
      if (finishError) throw finishError;

      const result = (data || {}) as any;
      const blocked = Array.isArray(result.blocked_wayplans)
        ? result.blocked_wayplans
        : [];

      if (result.ok === false || blocked.length > 0) {
        const details = blocked
          .map((row: any) => {
            const wayplan = text(row?.wayplan_id, "Wayplan");
            const openStops = Number(row?.open_stops || 0);
            return `${wayplan}: ${openStops} active stop${openStops === 1 ? "" : "s"}`;
          })
          .join(" · ");

        setError(
          details
            ? `Assignment cannot be completed. ${details}`
            : "Assignment cannot be completed because unfinished stops remain."
        );
        await load(session, true);
        return;
      }

      const availability = text(result.availability, "AVAILABLE");
      setMessage(
        `Assignment completed. You are now ${availability} for another assignment.`
      );
      await load(session, true);
    } catch (err: any) {
      setError(
        workforceErrorMessage(err) ||
        err?.message ||
        "Could not complete the assignment."
      );
    } finally {
      setFinishingAssignment(false);
    }
  }

  async function onSignedIn(nextSession: RiderSession, payload?: any) {
    saveSession(nextSession);
    setSession(nextSession);
    setIdentity(payload?.identity || null);
    setJobs(payload?.jobs || []);
    setNotifications(payload?.notifications || []);
    setSource(payload?.source || "login");
    setView("wall");
  }

  async function logout() {
    clearAllSessions();
    setSession(null);
    setIdentity(null);
    setJobs([]);
    setNotifications([]);
    setSource("mobile sandbox session cleared");
    setView("wall");

    // When embedded inside the authenticated Enterprise Portal, keep the
    // Enterprise Supabase session alive. The outer portal owns sign-out.
    try {
      await supabase.auth.signOut({ scope: "local" });
    } catch {
      // ignore isolated Mobile Sandbox sign-out failures
    }
  }

  async function claimPickup(job: RiderJob) {
    const client = getRiderSupabase();
    if (!client || !session) {
      setError("Supabase/session is missing.");
      return;
    }

    const id = pickupId(job);
    setClaimingPickupId(id);
    setBusy(true);
    setError("");
    setMessage("");

    try {
      const { data, error } = await client.rpc("be_rider_claim_pickup_v139", {
        p_pickup_id: id,
      });
      if (error) throw error;
      if ((data as any)?.ok === false) {
        throw new Error((data as any)?.error || (data as any)?.message || `Could not claim ${id}.`);
      }
      setMessage(
        `${id} claimed. Continue with Arrived at Pickup → Verify Pickup → RELEASE TO DATA ENTRY.`
      );
      await load(session, true);
    } catch (err: any) {
      setError(err?.message || `Could not claim ${id}.`);
    } finally {
      setClaimingPickupId("");
      setBusy(false);
    }
  }

  async function runAction(job: RiderJob, action: string, actionRemark = "") {
    const supabase = getRiderSupabase();

    if (!supabase || !session) {
      setError("Supabase/session is missing.");
      return;
    }

    const workerCode = session.worker_code || session.normalizedLogin || session.login;
    const workerCodeUpper = text(workerCode).toUpperCase();
    const role = workerCodeUpper.startsWith("DRV")
      ? "driver"
      : workerCodeUpper.startsWith("HLP")
        ? "helper"
        : workerCodeUpper.startsWith("RID")
          ? "rider"
          : inferWorkforceRole(session.role || identity?.role || job.mobile_role || session.normalizedLogin);
    const isAssignmentResponse = action === "ACCEPTED" || action === "REJECTED";
    const normalizedAction =
      (
        {
          ACCEPTED: "accept",
          ARRIVED_AT_PICKUP: "arrive",
          PICKUP_VERIFIED: "verify_pickup",
          PICKUP_COLLECTED: "collect",
          DELIVERED_TO_WAREHOUSE: "delivered_to_warehouse",
          OUT_FOR_DELIVERY: "start_delivery",
          ARRIVED_AT_CUSTOMER: "arrive_customer",
          DELIVERED: "deliver",
        } as Record<string, string>
      )[action] ||
      (action.includes("EXCEPTION") ? "exception" : action.toLowerCase());

    const deliveryWayIdPre = text((job as any).delivery_way_id || (job as any).tracking_no || pickupId(job));
    const isDeliveryAction = isDeliveryJob(job) || /^D\d{4}-[A-Z0-9]+-\d{3}$/i.test(deliveryWayIdPre);
    const actionKey = `${pickupId(job)}:${action}`;

    if (isDeliveryAction) {
      if (deliveryActionInFlight.current.has(actionKey)) return;
      deliveryActionInFlight.current.add(actionKey);
      setDeliveryActionKey(actionKey);
    } else {
      setBusy(true);
    }
    setError("");
    setMessage("");

    try {
      const gpsRequired = action === "ARRIVED_AT_CUSTOMER";
      const deliveryWayId = text((job as any).delivery_way_id || (job as any).tracking_no || pickupId(job));
      const wayplanId = text((job as any).wayplan_id);
      const gps = gpsRequired ? await currentGps() : null;

      if (isAssignmentResponse) {
        const { data: responseData, error: responseError } = await supabase.rpc("be_field_team_assignment_action", {
          p_payload: {
            pickup_id: pickupId(job),
            pickup_way_id: pickupId(job),
            worker_code: workerCode,
            login: workerCode,
            role,
            action: normalizedAction,
            remark: actionRemark,
          },
        });
        if (responseError) throw responseError;
        if ((responseData as any)?.ok === false) {
          throw new Error((responseData as any)?.error || `Could not record ${role} response.`);
        }

        const deliveryAssignment = isDeliveryJob(job) || /^D\d{4}-[A-Z0-9]+-\d{3}$/i.test(text((job as any).delivery_way_id || (job as any).tracking_no || pickupId(job)));

        // Driver and Helper only confirm/reject the assignment here. Rider continues into the matching workflow.
        if (role !== "rider" || normalizedAction === "reject") {
          setMessage(`${pickupId(job)}: ${role.toUpperCase()} ${(responseData as any)?.status || normalizedAction}. Supervisor status updated.`);
          await load(session, true);
          return;
        }

        if (deliveryAssignment && normalizedAction === "accept") {
          setMessage(`${deliveryWayId || pickupId(job)} accepted. Next step: Start Delivery.`);
          navigate("delivery");
          await load(session, true);
          return;
        }
      }

      const { data, error: rpcError } = await supabase.rpc("be_rider_pickup_action", {
        p_payload: {
          pickup_id: pickupId(job),
          pickup_way_id: pickupId(job),
          delivery_way_id: deliveryWayId || null,
          tracking_no: deliveryWayId || null,
          wayplan_id: wayplanId || null,
          latitude: gps?.latitude ?? null,
          longitude: gps?.longitude ?? null,
          gps_accuracy_m: gps?.accuracy ?? null,
          rider_code: workerCode,
          rider_id: workerCode,
          rider_name: session.display_name || identity?.display_name || identity?.rider_name || "Rider",
          action: normalizedAction,
          source_action: action,
          remark: actionRemark,
          remarks: actionRemark,
        },
      });

      if (rpcError) throw rpcError;
      if ((data as any)?.ok === false) {
        throw new Error((data as any)?.error || `Could not update ${pickupId(job)}.`);
      }

      const deliveryAction = isDeliveryJob(job) || /^D\d{4}-[A-Z0-9]+-\d{3}$/i.test(deliveryWayId);
      if (deliveryAction && normalizedAction === "accept") {
        setMessage(`${deliveryWayId || pickupId(job)} accepted. Next step: Start Delivery.`);
        navigate("delivery");
      } else if (deliveryAction && normalizedAction === "start_delivery") {
        setMessage(`${deliveryWayId || pickupId(job)} is OUT FOR DELIVERY. Next step: Arrived at Customer (GPS required).`);
        navigate("delivery");
      } else if (deliveryAction && normalizedAction === "arrive_customer") {
        setMessage(`${deliveryWayId || pickupId(job)} arrival confirmed. Complete recipient/COD/proof verification now.`);
        navigate("delivery");
      } else {
        setMessage(`${pickupId(job)} updated: ${(data as any)?.action || normalizedAction}. Supervisor status updated.`);
      }
      await load(session, true);
    } catch (err: any) {
      setError(err?.message || `Could not update ${pickupId(job)}.`);
    } finally {
      if (isDeliveryAction) {
        deliveryActionInFlight.current.delete(actionKey);
        setDeliveryActionKey((current) => current === actionKey ? "" : current);
      } else {
        setBusy(false);
      }
    }
  }

  async function verifyAndReleaseToDataEntry(job: RiderJob) {
    const client = getRiderSupabase();
    if (!client || !session) {
      setError("Supabase/session is missing.");
      return;
    }

    const id = pickupId(job);
    setBusy(true);
    setError("");
    setMessage("");

    try {
      const { data, error } = await client.rpc("be_field_team_verify_and_release_v140", {
        p_payload: {
          pickup_id: id,
          pickup_way_id: id,
          remark: "Primary field worker verified and released pickup to Data Entry",
          remarks: "Primary field worker verified and released pickup to Data Entry",
        },
      });

      if (error) throw error;

      if ((data as any)?.ok === false) {
        const message =
          (data as any)?.message ||
          (data as any)?.error ||
          `Could not verify and release ${id}.`;
        setError(message);

        if ((data as any)?.error === "PICKUP_VERIFICATION_INCOMPLETE") {
          setMessage(
            `${id}: helper evidence or parcel verification is incomplete. Review the parcel rows, complete missing weight/photo evidence, then submit again.`
          );
          await openModal(job, "pickup");
        }
        return;
      }

      setMessage(
        `${id}: WAYBILL READY — pickup verified and collected, released to Data Entry.`
      );
      await load(session, true);
    } catch (err: any) {
      setError(err?.message || `Could not verify and release ${id}.`);
    } finally {
      setBusy(false);
    }
  }

  async function openModal(job: RiderJob, mode: ModalMode) {
    cancelPhotoOperations();
    modalSubmissionId.current = crypto.randomUUID();
    setSelectedJob(job);
    setModal(mode);
    const nextCount = String(job.expected_parcels || job.delivery_line_count || 1);
    setParcelCount(nextCount);
    setRecipientName(text(job.recipient_name || job.customer_name));
    setRecipientPhone(text(job.recipient_phone || job.customer_phone));
    setCodCollected("");
    setPaymentAllocations([]);
    setProofUrl("");
    setProofFile(null);
    setProofPreviewUrl("");
    setProofApproved(false);
    setProofPreparing(false);
    setProofOperationId("");
    setRemark("");
    setExceptionReason("CUSTOMER_NOT_AVAILABLE");
    setDeliveryConfirmOpen(false);
    setDeliveryConfirmChoice("");
    setRescheduleDate("");
    setPickupSearch("");

    if (mode === "pickup") {
      setParcelRows([]);
      await loadParcelVerificationQueue(
        pickupId(job),
        job
      );
    } else {
      setParcelRows([]);
    }
  }

  function updateParcelRow(rowId: string, patch: Partial<ParcelVerificationRow>) {
    setParcelRows((prev) => prev.map((row) => (row.id === rowId ? { ...row, ...patch } : row)));
  }

  async function verifyParcelRow(
    rowId: string,
    options: { silent?: boolean; reloadAfter?: boolean; manageBusy?: boolean } = {}
  ): Promise<boolean> {
    if (!selectedJob) return false;

    const row = parcelRows.find((r) => r.id === rowId);
    if (!row) return false;

    const silent = Boolean(options.silent);
    const reloadAfter = options.reloadAfter !== false;
    const manageBusy = options.manageBusy !== false;

    const weight = Number(row.weightKg || 0);
    if (!Number.isFinite(weight) || weight <= 0) {
      if (!silent) alert("Actual weight is required before verification.");
      setError("Actual weight is required before verification.");
      return false;
    }

    if ((!row.photoFile || !row.photoApproved) && !row.photoUrl) {
      if (!silent) alert("Select a photo, inspect its preview, then approve it before upload.");
      setError("Photo preview approval is required before upload.");
      return false;
    }

    const currentPickupId = pickupId(selectedJob);
    const itemNo =
      Number((row as any).index || (row as any).item_no || (row as any).parcel_sequence) ||
      Number(String(row.parcelId || row.id).match(/-(\d+)$/)?.[1] || 1);
    const operationId = row.photoOperationId || null;

    try {
      if (manageBusy) setBusy(true);
      setError("");
      setMessage(`Uploading parcel ${itemNo} photo...`);
      updateParcelRow(rowId, { uploadStatus: "uploading", uploadError: "" } as any);

      let publicUrl = row.photoUrl || "";

      if (row.photoFile) {
        if (!operationId) throw new Error("Approve the current photo before upload.");
        const storagePath = row.storagePath || `pickup-proofs/${currentPickupId}/${itemNo}-${operationId}.jpg`;
        await confirmStorageUpload(storagePath, row.photoFile);

        const activeOperation = parcelPhotoOperations.current.get(rowId);
        if (!selectedJobRef.current || pickupId(selectedJobRef.current) !== currentPickupId || modalRef.current !== "pickup" || activeOperation?.id !== operationId) return false;

        const { data: publicData } = supabase.storage
          .from("rider-proofs")
          .getPublicUrl(storagePath);

        publicUrl = publicData.publicUrl;
      }

      const { error: saveError } = await supabase.rpc("be_rider_save_parcel_proof", {
        p_payload: {
          pickup_id: currentPickupId,
          item_no: itemNo,
          actual_weight_kg: weight,
          photo_url: publicUrl,
          proof_url: publicUrl,
          proof_photo_path: publicUrl,
          remark: row.remarks || null,
          idempotency_key: operationId,
        },
      });

      if (saveError) throw saveError;

      const { error: reviewQueueError } = await supabase.rpc("be_submit_parcel_photo_for_review", {
        p_payload: {
          pickup_id: currentPickupId,
          parcel_sequence: itemNo,
          delivery_way_id: row.deliveryWayId || row.parcelId,
          tracking_no: row.trackingNo || null,
          photo_url: publicUrl,
          actual_weight_kg: weight,
          uploaded_by: session?.normalizedLogin || session?.worker_code || session?.login || "RIDER",
          uploaded_role: "RIDER",
          remarks: row.remarks || null,
          idempotency_key: operationId,
        },
      });

      if (reviewQueueError) {
        // Storage and proof persistence may have succeeded, but the required
        // Data Entry review step did not. Keep the photo and permit safe retry.
        updateParcelRow(rowId, { photoUrl: publicUrl, previewUrl: publicUrl, uploadStatus: "failed", uploadError: "Photo saved but review submission failed: " + reviewQueueError.message } as any);
        throw new Error("Photo saved, but Data Entry review submission failed. Retry Save Parcel to finish review submission.");
      }

      updateParcelRow(rowId, {
        verified: false,
        photoUrl: publicUrl,
        previewUrl: publicUrl,
        uploadStatus: "uploaded",
        reviewStatus: "PENDING_REVIEW",
        rejectionReason: "",
        reuploadRequired: false,
        uploadError: "",
        photoFile: undefined,
        photoApproved: false,
      } as any);

      setMessage(`Parcel ${itemNo} photo uploaded and sent to Data Entry for review.`);
      if (!silent) alert(`Parcel ${itemNo} photo uploaded. Data Entry review is pending.`);
      if (reloadAfter) await load(session, true);
      return true;
    } catch (err: any) {
      updateParcelRow(rowId, {
        verified: false,
        uploadStatus: "failed",
        uploadError: err?.message || "Upload failed",
      } as any);
      setError(err?.message || "Photo upload failed.");
      if (!silent) alert(err?.message || "Photo upload failed.");
      return false;
    } finally {
      if (manageBusy) setBusy(false);
    }
  }

  async function uploadAllParcelPhotos() {
    if (!selectedJob || uploadingAll) return;

    const rowsToUpload = parcelRows.filter((row) => {
      const reviewStatus = upper(row.reviewStatus);
      const alreadySubmitted =
        row.uploadStatus === "uploaded" ||
        ["PENDING_REVIEW", "APPROVED", "APPROVED_AFTER_REUPLOAD"].includes(reviewStatus);
      return row.reuploadRequired || !alreadySubmitted;
    });

    if (!rowsToUpload.length) {
      setError("");
      setMessage("All parcel photos have already been uploaded for review.");
      return;
    }

    const incompleteRows = rowsToUpload.filter((row) => {
      const weight = Number(row.weightKg || 0);
      return !Number.isFinite(weight) || weight <= 0 || ((!row.photoFile || !row.photoApproved) && !row.photoUrl);
    });

    if (incompleteRows.length) {
      const parcelNumbers = incompleteRows
        .map((row) => row.index || row.id)
        .join(", ");
      const validationMessage =
        `Complete the photo and actual weight for parcel(s) ${parcelNumbers} before using Upload all.`;
      setError(validationMessage);
      setMessage(validationMessage);
      alert(validationMessage);
      return;
    }

    setUploadingAll(true);
    setBusy(true);
    setError("");

    let uploadedCount = 0;
    const failedRows: Array<string | number> = [];

    try {
      for (let index = 0; index < rowsToUpload.length; index += 1) {
        const row = rowsToUpload[index];
        setMessage(
          `Uploading ${index + 1}/${rowsToUpload.length}: parcel ${row.index || row.id}...`
        );
        const uploaded = await verifyParcelRow(row.id, {
          silent: true,
          reloadAfter: false,
          manageBusy: false,
        });
        if (uploaded) uploadedCount += 1;
        else failedRows.push(row.index || row.id);
      }

      await load(session, true);

      if (failedRows.length) {
        const summary =
          `Uploaded ${uploadedCount}/${rowsToUpload.length} parcel photo(s). Failed: ${failedRows.join(", ")}.`;
        setError(summary);
        setMessage(summary);
        alert(summary);
      } else {
        const summary =
          `All ${uploadedCount} parcel photo(s) were uploaded and sent to Data Entry for review.`;
        setMessage(summary);
        alert(summary);
      }
    } catch (batchError: any) {
      const summary = `Bulk upload interrupted after ${uploadedCount}/${rowsToUpload.length} parcel(s): ${batchError?.message || "Connection failed"}. Reopen this pickup and retry unsent photos.`;
      setError(summary);
      setMessage(summary);
    } finally {
      setUploadingAll(false);
      setBusy(false);
    }
  }

  async function handleParcelPhoto(rowId: string, e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.currentTarget.value = "";
    if (!file || !selectedJob) return;

    const oldRow = parcelRows.find((row) => row.id === rowId);
    if (oldRow?.previewUrl?.startsWith("blob:")) URL.revokeObjectURL(oldRow.previewUrl);
    updateParcelRow(rowId, {
      photoName: "",
      photoFile: undefined,
      previewUrl: "",
      photoUrl: "",
      photoApproved: false,
      photoPreparing: true,
      photoOperationId: "",
      storagePath: "",
      uploadStatus: "preparing",
      uploadError: "",
      reviewStatus: "PENDING_SELECTION",
      verified: false,
    });

    parcelPhotoOperations.current.get(rowId)?.controller.abort();
    parcelPhotoOperations.current.delete(rowId);
    const quality = validateParcelPhoto(file);
    if (!quality.ok) {
      setError(quality.reason);
      alert(quality.reason);
      updateParcelRow(rowId, { photoPreparing: false, uploadStatus: "failed", uploadError: quality.reason });
      return;
    }

    const jobId = pickupId(selectedJob);
    const operation = { id: crypto.randomUUID(), jobId, modal: "pickup" as ModalMode, controller: new AbortController() };
    parcelPhotoOperations.current.set(rowId, operation);
    updateParcelRow(rowId, { photoOperationId: operation.id });
    try {
      const compressed = await compressRiderPhoto(file, operation.controller.signal);
      const current = parcelPhotoOperations.current.get(rowId);
      if (current?.id !== operation.id || current.jobId !== pickupId(selectedJobRef.current || {}) || modalRef.current !== "pickup") return;
      const previewUrl = URL.createObjectURL(compressed);
      if (parcelPhotoOperations.current.get(rowId)?.id !== operation.id) {
        URL.revokeObjectURL(previewUrl);
        return;
      }
      operation.previewUrl = previewUrl;
      updateParcelRow(rowId, {
        photoName: compressed.name,
        photoFile: compressed,
        previewUrl,
        photoUrl: "",
        photoApproved: false,
        photoPreparing: false,
        uploadStatus: "awaiting_approval",
        uploadError: "",
        reviewStatus: "PENDING_APPROVAL",
        rejectionReason: "",
        reuploadRequired: false,
        verified: false,
        photoOperationId: operation.id,
        storagePath: `pickup-proofs/${jobId.replace(/[^a-zA-Z0-9_-]/g, "_")}/${rowId.replace(/[^a-zA-Z0-9_-]/g, "_")}-${operation.id}.jpg`,
      });
      setMessage(`Compressed preview ready for parcel ${rowId}. Approve it before upload.`);
    } catch (compressionError: any) {
      if (parcelPhotoOperations.current.get(rowId)?.id !== operation.id || compressionError?.name === "AbortError") return;
      updateParcelRow(rowId, { photoPreparing: false, uploadStatus: "failed", uploadError: compressionError?.message || "Compression failed" });
      setError(compressionError?.message || "Photo compression failed.");
    }
  }

  function approveParcelPhoto(rowId: string) {
    const operation = parcelPhotoOperations.current.get(rowId);
    if (!operation || operation.jobId !== pickupId(selectedJobRef.current || {}) || modalRef.current !== "pickup") return;
    updateParcelRow(rowId, { photoApproved: true, uploadStatus: "idle", reviewStatus: "PENDING_UPLOAD", photoOperationId: operation.id });
    setMessage(`Photo approved for parcel ${rowId}. It is ready to upload.`);
  }

  async function handleProof(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.currentTarget.value = "";
    if (!file || !selectedJob) return;
    if (proofPreviewUrl.startsWith("blob:")) URL.revokeObjectURL(proofPreviewUrl);
    setProofFile(null);
    setProofUrl("");
    setProofPreviewUrl("");
    setProofApproved(false);
    setProofPreparing(true);
    setProofOperationId("");
    setError("");
    workflowPhotoOperation.current?.controller.abort();
    const jobId = pickupId(selectedJob);
    const operation = { id: crypto.randomUUID(), jobId, modal, controller: new AbortController() };
    workflowPhotoOperation.current = operation;
    try {
      const compressed = await compressRiderPhoto(file, operation.controller.signal);
      if (workflowPhotoOperation.current?.id !== operation.id || pickupId(selectedJobRef.current || {}) !== jobId || modalRef.current !== operation.modal) return;
      const previewUrl = URL.createObjectURL(compressed);
      if (workflowPhotoOperation.current?.id !== operation.id) {
        URL.revokeObjectURL(previewUrl);
        return;
      }
      operation.previewUrl = previewUrl;
      setProofFile(compressed);
      setProofPreviewUrl(previewUrl);
      setProofOperationId(operation.id);
      setMessage(`Compressed proof preview ready for ${pickupId(selectedJob)}. Approve it before submitting.`);
    } catch (compressionError: any) {
      if (workflowPhotoOperation.current?.id !== operation.id || compressionError?.name === "AbortError") return;
      setProofFile(null);
      setError(compressionError?.message || "Photo compression failed.");
    } finally {
      if (workflowPhotoOperation.current?.id === operation.id) setProofPreparing(false);
    }
  }

  function approveWorkflowProof() {
    const operation = workflowPhotoOperation.current;
    if (!operation || operation.id !== proofOperationId || operation.jobId !== pickupId(selectedJobRef.current || {}) || operation.modal !== modalRef.current) return;
    setProofApproved(true);
    setMessage("Photo approved — ready to upload and submit.");
  }


  async function uploadWorkflowProof(
    pickupIdValue: string,
    workflowMode: string,
    file: File,
    operationId: string,
  ) {
    const safePickupId = pickupIdValue.replace(/[^a-zA-Z0-9_-]/g, "_");
    const safeMode = workflowMode.replace(/[^a-zA-Z0-9_-]/g, "_");
    const storagePath = `workflow-proofs/${safePickupId}/${safeMode}-${operationId}.jpg`;
    await confirmStorageUpload(storagePath, file);

    const { data } = supabase.storage
      .from("rider-proofs")
      .getPublicUrl(storagePath);

    return data.publicUrl;
  }

  function handleSignatureEvidence(e: React.ChangeEvent<HTMLInputElement>) {
    const file=e.target.files?.[0];
    e.currentTarget.value="";
    if(!file) return;
    if(signaturePreviewUrl.startsWith("blob:")) URL.revokeObjectURL(signaturePreviewUrl);
    setSignatureFile(file);
    setSignaturePreviewUrl(URL.createObjectURL(file));
    setSignatureApproved(false);
    setMessage("Recipient signature preview ready. Approve it before completing delivery.");
  }

  function approveSignatureEvidence() {
    if(!signatureFile) return;
    setSignatureApproved(true);
    setMessage("Recipient signature approved.");
  }

  async function uploadSignatureEvidence(deliveryWayId:string,file:File) {
    const safeId=deliveryWayId.replace(/[^a-zA-Z0-9_-]/g,"_");
    const ext=(file.name.split(".").pop() || "jpg").replace(/[^a-zA-Z0-9]/g,"").toLowerCase() || "jpg";
    const path=`workflow-proofs/${safeId}/recipient-signature-${crypto.randomUUID()}.${ext}`;
    await confirmStorageUpload(path,file);
    return supabase.storage.from("rider-proofs").getPublicUrl(path).data.publicUrl;
  }

  async function submitModal() {
    if (!selectedJob || !session || submissionInFlight.current) return;

    const supabase = getRiderSupabase();

    if (!supabase) {
      setError("Supabase is not configured.");
      return;
    }

    const id = pickupId(selectedJob);
    const submittedPhotoOperationId = proofOperationId;
    const codRequired = Number(selectedJob.rider_cod_amount || selectedJob.cod_amount || selectedJob.item_price || 0);
    let action = "";
    let payload: Record<string, any> = {};
    let proof = proofUrl || null;
    let note = remark;

    if (modal === "pickup") {
      const rows = parcelRows.length ? parcelRows : buildParcelRows(selectedJob);
      const submittedRows = rows.filter((row) => Number(row.weightKg || 0) > 0 && Boolean(row.photoUrl) && !row.reuploadRequired);

      if (!submittedRows.length) {
        setError("Upload at least one clear parcel photo and enter its actual weight before saving pickup verification.");
        return;
      }

      action = "verify_pickup";
      payload = {
        parcel_count: rows.length,
        submitted_count: submittedRows.length,
        verified_count: verifiedCount(rows),
        rejected_count: rows.filter((row) => row.reuploadRequired).length,
        pending_count: rows.length - verifiedCount(rows) - rows.filter((row) => row.reuploadRequired).length,
        partial_verification: verifiedCount(rows) < rows.length,
        parcels: rows.map((row) => ({
          parcel_id: row.parcelId,
          delivery_way_id: row.deliveryWayId,
          tracking_no: row.trackingNo,
          waybill_no: row.waybillNo,
          parcel_sequence: row.index,
          actual_weight_kg: Number(row.weightKg || 0),
          proof_url: row.photoUrl || null,
          proof_file_name: row.photoName || null,
          remarks: row.remarks || null,
          review_status: row.reviewStatus || "PENDING_REVIEW",
          rejection_reason: row.rejectionReason || null,
          verified: row.verified || ["APPROVED", "APPROVED_AFTER_REUPLOAD"].includes(upper(row.reviewStatus)),
        })),
      };
      proof = submittedRows.find((row) => row.photoUrl)?.photoUrl || proof;
      note = note || `Pickup photo submission: ${submittedRows.length}/${rows.length} uploaded, ${verifiedCount(rows)} approved`;
    }

    if (modal === "delivery") {
      const collected = Number(codCollected);
      if (!codCollected.trim() || !Number.isFinite(collected) || collected < 0) {
        setError("Enter a valid non-negative COD / payment collection amount.");
        return;
      }
      if (!recipientName.trim()) {
        setError("Recipient name is required before marking delivered.");
        return;
      }

      if (codRequired > 0 && Number(codCollected || 0) < codRequired) {
        setError(`COD must be collected before delivery. Required ${money(codRequired)}.`);
        return;
      }

      if (!proof && (!proofFile || !proofApproved)) {
        setError("Select, preview, and approve the delivery proof photo before submitting.");
        return;
      }

      if (!signatureFile || !signatureApproved) {
        setError("Capture and approve the recipient signature evidence before completing delivery.");
        return;
      }

      const allocationError=validatePaymentAllocations(paymentAllocations,codCollected);
      if(allocationError){setError(allocationError);return;}
      action = "deliver";
      payload = {
        recipient_name: recipientName,
        recipient_phone: recipientPhone,
        cod_collected_amount: Number(codCollected),
        payment_allocations: allocationPayload(paymentAllocations),
        proof_url: proof,
        signature_url: null,
      };
      note = note || "Delivery verified by rider";
    }

    if (modal === "exception") {
      const rule = fieldRuleForJob(selectedJob, exceptionReason);

      if (!rule) {
        setError("Select a valid exception reason.");
        return;
      }

      if (rule.requireRemark && !remark.trim()) {
        setError("Exception remark is required. State the actual issue in English or Myanmar.");
        return;
      }

      if (rule.code === "CUSTOMER_REQUESTED_RESCHEDULE" && !rescheduleDate) {
        setError("Choose the customer-dedicated delivery date.");
        return;
      }

      if (rule.requirePhoto && !proofUrl && (!proofFile || !proofApproved)) {
        setError("Select, preview, and approve the exception proof photo before submitting.");
        return;
      }

      if (rule.code === "CUSTOMER_REQUESTED_RESCHEDULE") {
        const myanmarToday = new Intl.DateTimeFormat("en-CA", { timeZone:"Asia/Yangon", year:"numeric", month:"2-digit", day:"2-digit" }).format(new Date());
        if (rescheduleDate < myanmarToday) { setError("Reschedule date cannot be in the past (Myanmar time)."); return; }
      }
      action = "exception";
      payload = {
        process_type: rule.processType,
        workflow_area: rule.processType.toLowerCase(),
        delivery_way_id: text(selectedJob.delivery_way_id || selectedJob.tracking_no || selectedJob.waybill_no),
        tracking_no: text(selectedJob.tracking_no || selectedJob.delivery_way_id || selectedJob.waybill_no),
        exception_code: rule.code,
        exception_reason: rule.code,
        exception_name_en: rule.nameEn,
        exception_name_mm: rule.nameMm,
        mapped_status: rule.mappedStatus,
        next_action: rule.nextAction,
        requested_delivery_date: rule.code === "CUSTOMER_REQUESTED_RESCHEDULE" ? rescheduleDate : null,
        next_attempt_date: rule.code === "CUSTOMER_REQUESTED_RESCHEDULE" ? rescheduleDate : null,
        reason: remark.trim(),
        proof_url: proof,
      };
      note = remark.trim();
    }

    submissionInFlight.current = true;
    setBusy(true);
    setError("");

    try {
      if (proofFile && proofApproved) {
        if (!submittedPhotoOperationId) throw new Error("The approved photo operation is no longer active.");
        proof = await uploadWorkflowProof(id, modal || "workflow", proofFile, submittedPhotoOperationId);
        const activeOperation = workflowPhotoOperation.current;
        if (!activeOperation || activeOperation.id !== submittedPhotoOperationId || activeOperation.jobId !== pickupId(selectedJobRef.current || {}) || activeOperation.modal !== modalRef.current) return;
        payload.proof_url = proof;
      }

      if (modal === "delivery" && signatureFile && signatureApproved) {
        payload.signature_url = await uploadSignatureEvidence(
          text((selectedJob as any).delivery_way_id || (selectedJob as any).tracking_no || id),
          signatureFile
        );
      }

      const actionPayload = {
        pickup_id: id,
        pickup_way_id: id,
        rider_code: session.normalizedLogin || session.worker_code || session.login,
        rider_id: session.normalizedLogin || session.worker_code || session.login,
        rider_name: session.display_name || identity?.display_name || identity?.rider_name || "Rider",
        action,
        remark: note,
        remarks: note,
        proof_url: proof,
        idempotency_key: submittedPhotoOperationId || modalSubmissionId.current,
        photo_operation_id: submittedPhotoOperationId || null,
        ...payload,
      };

      let data: any = null;
      let rpcError: any = null;

      if (modal === "pickup") {
        const partialResult = await supabase.rpc("be_rider_submit_partial_pickup_verification", { p_payload: actionPayload });
        data = partialResult.data;
        rpcError = partialResult.error;
      }

      if (modal !== "pickup" || rpcError) {
        if (rpcError) console.warn("Partial pickup RPC unavailable; falling back to be_rider_pickup_action", rpcError);
        const fallbackResult = await supabase.rpc("be_rider_pickup_action", { p_payload: actionPayload });
        data = fallbackResult.data;
        rpcError = fallbackResult.error;
      }

      if (rpcError) throw rpcError;

      if ((data as any)?.ok === false) {
        throw new Error((data as any)?.error || `Could not update ${id}.`);
      }

      if (modal === "pickup" && payload?.parcels?.length) {
        try {
          await supabase.rpc("be_rider_save_pickup_parcel_verifications", {
            p_pickup_id: id,
            p_rider_login: session.normalizedLogin || session.login,
            p_parcels: payload.parcels,
          });
        } catch (saveErr) {
          console.warn("Optional parcel verification save skipped", saveErr);
        }
      }

      setMessage(`${id} updated: ${(data as any)?.action || action}`);
      closeModal();
      setSelectedJob(null);
      setProofFile(null);
      setProofUrl("");
      await load(session, true);
    } catch (err: any) {
      setError(err?.message || `Could not update ${id}.`);
    } finally {
      submissionInFlight.current = false;
      setBusy(false);
    }
  }

  async function markRead(row: NotificationRow) {
    if (!row?.id || !session) return;
    const supabase = getRiderSupabase();
    if (!supabase) return;
    try {
      await supabase.rpc("be_mark_app_notification_read", { p_notification_id: row.id, p_login: session.normalizedLogin || session.login });
      await load(session, true);
    } catch (err) {
      console.warn(err);
    }
  }

  if (!session) return <LoginPortal onSignedIn={onSignedIn} />;

  const me = visibleIdentity(session, identity);
  const pickupJobs = jobs.filter(isPickupJob);
  const deliveryJobs = jobs.filter(isDeliveryJob);
  const deliveredJobs = jobs.filter(isDelivered);
  const exceptionJobs = jobs.filter(isException);
  const codJobs = jobs.filter(isCodJob);
  const unread = notifications.filter((n) => !n.is_read);
  const totalCod = codJobs.reduce((sum, job) => sum + Number(job.rider_cod_amount || job.cod_amount || job.item_price || 0), 0);

  const statCards = [
    { label: "Assigned", value: jobs.length, color: C.blue },
    { label: "Pickup", value: pickupJobs.length, color: C.gold },
    { label: "Delivery", value: deliveryJobs.length, color: C.green },
    { label: "Delivered", value: deliveredJobs.length, color: C.green },
    { label: "Exceptions", value: exceptionJobs.length, color: C.red },
    { label: "Unread", value: unread.length, color: C.purple },
  ];

  const nav = [
    { id: "wall", label: "Wall", icon: Home },
    { id: "jobs", label: "Jobs", icon: Briefcase },
    { id: "pickup", label: "Pickup", icon: Package },
    { id: "delivery", label: "Delivery", icon: Truck },
    { id: "route", label: "Route", icon: Route },
    { id: "cod", label: "COD", icon: Wallet },
    { id: "notifications", label: `Alerts ${unread.length ? `(${unread.length})` : ""}`, icon: Bell },
    { id: "profile", label: "Profile", icon: User },
  ] as { id: View; label: string; icon: any }[];

  const renderJobs = (
    rows: RiderJob[],
    emptyTitle: string,
    emptyBody: string,
    screen: JobScreen
  ) => (
    <div style={{ display: "grid", gap: 12 }}>
      {rows.length ? (
        rows.map((job) => (
          <JobCard
            key={pickupId(job)}
            job={job}
            onAction={runAction}
            onModal={openModal}
            onVerifyRelease={verifyAndReleaseToDataEntry}
            busy={busy}
            screen={screen}
            workerRole={session?.role || identity?.role || "rider"}
            deliveryActionKey={deliveryActionKey}
          />
        ))
      ) : (
        <EmptyState title={emptyTitle} body={emptyBody} />
      )}
    </div>
  );

  return (
    <main style={{ minHeight: "100vh", background: C.bg, color: C.text, fontFamily: "Poppins, Inter, system-ui, sans-serif" }}>
      <style>{globalStyle}</style>
      <header
        style={{
          position: "sticky",
          top: 0,
          zIndex: 20,
          borderBottom: `1px solid ${C.border}`,
          background: "rgba(6,21,36,0.92)",
          backdropFilter: "blur(16px)",
        }}
      >
        <div style={{ maxWidth: 1180, margin: "0 auto", padding: "12px 16px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
          <button onClick={() => navigate("wall")} style={{ background: "transparent", border: 0, color: C.text, display: "flex", alignItems: "center", gap: 10, cursor: "pointer" }}>
            <div style={{ width: 38, height: 38, borderRadius: 14, background: C.gold, color: C.bg, display: "grid", placeItems: "center", fontWeight: 900 }}>B</div>
            <div style={{ textAlign: "left" }}>
              <div style={{ fontSize: 14, fontWeight: 900 }}>BRITIUM RIDER</div>
              <div style={{ color: C.sub, fontSize: 12 }}>{me.code} / {me.branch}</div>
            </div>
          </button>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", justifyContent: "flex-end" }}>
                      <AssignmentNotificationSound
            workerCode={session.worker_code || session.normalizedLogin}
            email={session.email}
            role={session.role}
            onNewNotification={() => void load(session, true)}
          />
            <button onClick={() => void load(session)} style={buttonStyle("plain")} disabled={loading || busy || finishingAssignment}><RefreshCw size={16} className={loading ? "be-spin" : ""} /> Sync</button>
            <button
              type="button"
              onClick={() => void finishAssignment()}
              disabled={busy || loading || finishingAssignment}
              style={{
                ...buttonStyle("green"),
                opacity: busy || loading || finishingAssignment ? 0.58 : 1,
                fontWeight: 900,
              }}
              title="Complete current assignment and become available for the next assignment"
            >
              <ShieldCheck size={16} />
              {finishingAssignment
                ? "FINISHING..."
                : "COMPLETE ASSIGNMENT & BECOME AVAILABLE"}
            </button>
            <button onClick={() => navigate("profile")} style={buttonStyle(view === "profile" ? "gold" : "plain")}><User size={16} /> Profile</button>
            <button onClick={logout} style={buttonStyle("red")}><LogOut size={16} /> Logout</button>
          </div>
        </div>
      </header>

      <div style={{ maxWidth: 1180, margin: "0 auto", padding: 16, display: "grid", gap: 14 }}>
        <Card style={{ background: "linear-gradient(135deg, rgba(11,34,54,1), rgba(16,43,69,0.72))" }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 18, flexWrap: "wrap", alignItems: "center" }}>
            <div>
              <div style={{ color: C.gold, letterSpacing: "0.28em", fontSize: 12, fontWeight: 800 }}>FIELD COMMAND WALL</div>
              <h1 style={{ margin: "8px 0 6px", fontSize: 28 }}>Welcome, {me.name}</h1>
              <p style={{ margin: 0, color: C.sub }}>Backend assignments, notifications, pickup, delivery, COD, route, and exception workflow.</p>
              <div style={{marginTop:6,fontSize:10,color:C.dim}}>Rider UI build: V161</div>
            </div>
            <div style={{ display: "grid", gap: 7, minWidth: 260 }}>
              <div style={{ color: C.sub, fontSize: 12 }}>Source</div>
              <Badge color={error ? C.red : C.green}>{error ? "sync error" : source}</Badge>
              <div style={{ color: C.sub, fontSize: 12 }}>Login: {session.normalizedLogin}</div>
            </div>
          </div>
        </Card>

        {error && <div style={{ border: `1px solid ${C.red}`, background: "rgba(248,113,113,0.12)", color: C.red, borderRadius: 16, padding: 12 }}>{error}</div>}
        {message && <div style={{ border: `1px solid ${C.green}`, background: "rgba(52,211,153,0.12)", color: C.green, borderRadius: 16, padding: 12 }}>{message}</div>}

        <nav style={{ display: "flex", gap: 8, overflowX: "auto", paddingBottom: 4 }} className="be-scroll-x">
          {nav.map((item) => {
            const Icon = item.icon;
            const active = view === item.id;
            return (
              <button key={item.id} onClick={() => navigate(item.id)} style={buttonStyle(active ? "gold" : "ghost")}>
                <Icon size={16} /> {item.label}
              </button>
            );
          })}
        </nav>

        {view === "wall" && (
          <div style={{ display: "grid", gap: 14 }}>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(6, minmax(0, 1fr))", gap: 10 }} className="be-six-grid">
              {statCards.map((s) => (
                <Card key={s.label} style={{ padding: 14 }}>
                  <div style={{ color: C.sub, fontSize: 12 }}>{s.label}</div>
                  <div style={{ color: s.color, fontSize: 25, fontWeight: 900 }}>{s.value}</div>
                </Card>
              ))}
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1.1fr 0.9fr", gap: 14 }} className="be-two-grid">
              <Card>
                <ViewTitle icon={Home} title="Wall page" subtitle="Your command center; each button opens a different functional screen." />
                <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 10 }} className="be-two-grid">
                  {nav.filter((n) => n.id !== "wall").map((n) => {
                    const Icon = n.icon;
                    return (
                      <button key={n.id} onClick={() => navigate(n.id)} style={{ ...buttonStyle("plain"), justifyContent: "space-between" }}>
                        <span style={{ display: "flex", gap: 8, alignItems: "center" }}><Icon size={17} /> {n.label}</span>
                        <ChevronRight size={16} />
                      </button>
                    );
                  })}
                </div>
              </Card>
              <Card>
                <ViewTitle icon={User} title="Profile snapshot" subtitle="Logged-in workforce identity." />
                <div style={{ display: "grid", gap: 9 }}>
                  <div><small>Name</small><strong>{me.name}</strong></div>
                  <div><small>Code</small><strong>{me.code}</strong></div>
                  <div><small>Email</small><strong>{me.email}</strong></div>
                  <div><small>Zone</small><strong>{me.zone}</strong></div>
                  <button onClick={() => navigate("profile")} style={buttonStyle("gold")}>Open full profile</button>
                </div>
              </Card>
            </div>
            <Card>
              <ViewTitle icon={Bell} title="Latest notifications" subtitle="Assignment and workflow alerts from Enterprise Portal." />
              {notifications.length ? notifications.slice(0, 4).map((n) => (
                <div key={n.id || `${n.notification_type}-${n.created_at}`} style={{ borderTop: `1px solid ${C.border}`, padding: "10px 0", display: "flex", justifyContent: "space-between", gap: 12 }}>
                  <div><strong>{text(n.title || n.notification_type, "Notification")}</strong><div style={{ color: C.sub }}>{text(n.body || n.pickup_id)} / {compactDate(n.created_at)}</div></div>
                  {!n.is_read && <Badge color={C.purple}>Unread</Badge>}
                </div>
              )) : <p style={{ color: C.sub }}>No notifications yet.</p>}
            </Card>
          </div>
        )}

        {view === "jobs" && <><ViewTitle icon={Briefcase} title="Assigned jobs" subtitle="All backend assignments for this Rider account." />{renderJobs(jobs, "No assigned jobs", "Supervisor assignment has not reached this rider account yet, or this rider code is not assigned to any real pickup.", "jobs")}</>}
        {view === "pickup" && (
          <div style={{ display: "grid", gap: 12 }}>
            <ViewTitle
              icon={Package}
              title="Pickup workflow"
              subtitle="Claim/Accept → Arrive → Verify Pickup → RELEASE TO DATA ENTRY → Waybill Ready → Delivered to Warehouse."
            />
            {inferWorkforceRole(session?.role || identity?.role || session?.worker_code || session?.normalizedLogin) === "rider" && (
              <Card>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
                  <div>
                    <div style={{ color: C.gold, fontWeight: 900, fontSize: 13, letterSpacing: "0.08em" }}>
                      AVAILABLE PICKUP REQUESTS
                    </div>
                    <div style={{ color: C.sub, fontSize: 12, marginTop: 4 }}>
                      Unassigned pickups for your branch. Claim one before starting field verification.
                    </div>
                  </div>
                  <Badge color={C.blue}>{availablePickups.length}</Badge>
                </div>
                <div style={{ display: "grid", gap: 8, marginTop: 12 }}>
                  {availablePickups.length ? availablePickups.map((job) => (
                    <div
                      key={pickupId(job)}
                      style={{
                        display: "grid",
                        gridTemplateColumns: "minmax(180px, 1fr) minmax(180px, 1.5fr) auto",
                        gap: 10,
                        alignItems: "center",
                        border: `1px solid ${C.border}`,
                        borderRadius: 12,
                        padding: 10,
                      }}
                      className="be-three-grid"
                    >
                      <div>
                        <strong>{pickupId(job)}</strong>
                        <div style={{ color: C.sub, fontSize: 12 }}>
                          {text(job.merchant_name || job.merchant_id, "Merchant")}
                        </div>
                      </div>
                      <div style={{ color: C.sub, fontSize: 12 }}>
                        {text(job.pickup_address || job.township, "No pickup address")}
                      </div>
                      <button
                        type="button"
                        disabled={busy || claimingPickupId === pickupId(job)}
                        onClick={() => void claimPickup(job)}
                        style={buttonStyle("gold")}
                      >
                        {claimingPickupId === pickupId(job) ? "CLAIMING..." : "CLAIM PICKUP"}
                      </button>
                    </div>
                  )) : (
                    <div style={{ color: C.sub, fontSize: 12 }}>
                      No unassigned pickup requests are currently available for your branch.
                    </div>
                  )}
                </div>
              </Card>
            )}
            {renderJobs(pickupJobs, "No pickup jobs", "There are no active pickup tasks for this rider.", "pickup")}
          </div>
        )}
        {view === "delivery" && <><ViewTitle icon={Truck} title="Delivery workflow" subtitle="Start Delivery → Arrived at Customer (GPS/geofence) → Verify Delivery with POD/COD, or submit an exception." />{renderJobs(deliveryJobs, "No delivery jobs", "Warehouse-released delivery assignments will appear here.", "delivery")}</>}

        {view === "route" && (
          <div style={{ display: "grid", gap: 12 }}>
            <ViewTitle icon={Route} title="Route manifest" subtitle="Stops generated from assigned pickup and delivery records." />
            {jobs.length ? jobs.map((job, idx) => {
              const address = text(job.delivery_address || job.pickup_address || job.address);
              const maps = address ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}` : "https://www.google.com/maps";
              return (
                <Card key={pickupId(job)} style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
                  <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
                    <div style={{ width: 38, height: 38, borderRadius: 999, background: C.panel2, display: "grid", placeItems: "center", color: C.gold }}>{idx + 1}</div>
                    <div><strong>{pickupId(job)}</strong><div style={{ color: C.sub }}>{address || "No address"}</div></div>
                  </div>
                  <a href={maps} target="_blank" rel="noreferrer" style={{ ...buttonStyle("blue"), textDecoration: "none" }}><MapPin size={16} /> Open map</a>
                </Card>
              );
            }) : <EmptyState title="No route stops" body="Route stays empty until real backend assignments exist." />}
          </div>
        )}

        {view === "cod" && (
          <div style={{ display: "grid", gap: 12 }}>
            <ViewTitle icon={Wallet} title="COD wallet" subtitle="COD collection and settlement visibility." />
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 10 }} className="be-three-grid">
              <Card><small>COD jobs</small><div style={{ color: C.gold, fontSize: 26, fontWeight: 900 }}>{codJobs.length}</div></Card>
              <Card><small>Total COD</small><div style={{ color: C.green, fontSize: 26, fontWeight: 900 }}>{money(totalCod)}</div></Card>
              <Card><small>Settlement</small><div style={{ color: C.blue, fontSize: 26, fontWeight: 900 }}>Backend</div></Card>
            </div>
            {renderJobs(codJobs, "No COD jobs", "COD records appear only when assigned pickups include COD/payment amount.", "cod")}
            <DailyCashierSettlementPanel mode="field" client={supabase}/>
          </div>
        )}

        {view === "notifications" && (
          <div style={{ display: "grid", gap: 12 }}>
            <ViewTitle icon={Bell} title="Notifications" subtitle="Unread and read Enterprise Portal notifications." />
            {notifications.length ? notifications.map((n) => (
              <Card key={n.id || `${n.notification_type}-${n.created_at}`} style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
                <div>
                  <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}><strong>{text(n.title || n.notification_type, "Notification")}</strong>{!n.is_read && <Badge color={C.purple}>Unread</Badge>}</div>
                  <div style={{ color: C.sub, marginTop: 5 }}>{text(n.body || n.pickup_id)} / {compactDate(n.created_at)}</div>
                </div>
                {!n.is_read && <button onClick={() => markRead(n)} style={buttonStyle("gold")}>Mark read</button>}
              </Card>
            )) : <EmptyState title="No notifications" body="Assignment alerts and status notifications will appear here." />}
          </div>
        )}

        {view === "profile" && (
          <div style={{ display: "grid", gridTemplateColumns: "0.9fr 1.1fr", gap: 14 }} className="be-two-grid">
            <Card>
              <ViewTitle icon={User} title="Rider profile" subtitle="Profile, session, language, and logout." />
              <div style={{ display: "grid", gap: 10 }}>
                <div><small>Name</small><strong>{me.name}</strong></div>
                <div><small>Worker code</small><strong>{me.code}</strong></div>
                <div><small>Email</small><strong>{me.email}</strong></div>
                <div><small>Phone</small><strong>{me.phone}</strong></div>
                <div><small>Branch</small><strong>{me.branch}</strong></div>
                <div><small>Assigned zone</small><strong>{me.zone}</strong></div>
                {(identity as any)?.enterprise_employee_code && <div><small>Enterprise employee code</small><strong>{(identity as any).enterprise_employee_code}</strong></div>}
                {(identity as any)?.enterprise_role_label && <div><small>Enterprise role label</small><strong>{(identity as any).enterprise_role_label}</strong></div>}
                <p style={{ color: C.sub, fontSize: 12 }}>Enterprise profile values are for display. Operational worker role and assignments remain controlled by dispatch.</p>
                <button onClick={() => void load(session)} style={buttonStyle("blue")}><RefreshCw size={16} /> Refresh profile</button>
                <button onClick={logout} style={buttonStyle("red")}><LogOut size={16} /> Logout</button>
              </div>
            </Card>
            <Card>
              <ViewTitle icon={ShieldCheck} title="Session and compliance" subtitle="Backend-only assignment and cargo event workflow." />
              <div style={{ display: "grid", gap: 10 }}>
                <div><small>Signed in</small><strong>{compactDate(session.signedInAt)}</strong></div>
                <div><small>Source</small><strong>{source}</strong></div>
                <div><small>Supabase</small><strong>{riderSupabaseConfigured() ? "Configured" : "Missing"}</strong></div>
                <p style={{ color: C.sub, lineHeight: 1.6 }}>This screen confirms the user session and provides the missing logout/profile controls. All job actions call backend RPCs and create cargo events when the SQL wiring is installed.</p>
                <button onClick={() => { clearAllSessions(); window.location.reload(); }} style={buttonStyle("plain")}>Clear local session and return to login</button>
              </div>
            </Card>
          </div>
        )}

        {view === "support" && (
          <Card>
            <ViewTitle icon={LifeBuoy} title="Support" subtitle="HQ support and account assistance." />
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              <a href="tel:+959897447744" style={{ ...buttonStyle("blue"), textDecoration: "none" }}><Phone size={16} /> Call hotline</a>
              <a href="mailto:support@britiumventures.com" style={{ ...buttonStyle("plain"), textDecoration: "none" }}><Mail size={16} /> Email support</a>
            </div>
          </Card>
        )}
      </div>

      <div
        style={{
          position: "fixed",
          left: 0,
          right: 0,
          bottom: 0,
          background: "rgba(6,21,36,0.94)",
          borderTop: `1px solid ${C.border}`,
          display: "none",
          zIndex: 30,
        }}
        className="be-bottom-nav"
      >
        {nav.slice(0, 5).map((n) => {
          const Icon = n.icon;
          const active = view === n.id;
          return <button key={n.id} onClick={() => navigate(n.id)} style={{ flex: 1, minHeight: 58, background: "transparent", border: 0, color: active ? C.gold : C.sub, fontWeight: 700 }}><Icon size={18} /><div style={{ fontSize: 11 }}>{n.label.replace(/\s\(.*\)/, "")}</div></button>;
        })}
      </div>

      {deliveryConfirmOpen && selectedJob && (
        <div style={{position:"fixed",inset:0,zIndex:80,background:"rgba(0,0,0,.72)",display:"grid",placeItems:"center",padding:16}}>
          <Card style={{width:"min(460px,100%)",display:"grid",gap:14}}>
            <div>
              <strong style={{fontSize:18}}>Confirm delivery completion?</strong>
              <div style={{color:C.sub,marginTop:6}}>This will permanently mark {text((selectedJob as any).delivery_way_id || (selectedJob as any).waybill_no || pickupId(selectedJob))} as Delivered.</div>
            </div>
            <div style={{color:C.gold,fontSize:13}}>Are recipient, COD/payment, proof photo and signature all confirmed?</div>
            <div style={{display:"flex",gap:10,justifyContent:"flex-end"}}>
              <button type="button" onClick={()=>{setDeliveryConfirmChoice("no");setDeliveryConfirmOpen(false);setTimeout(()=>setDeliveryConfirmChoice(""),0);}} style={buttonStyle("plain")}>No</button>
              <button type="button" disabled={busy} onClick={async()=>{if(submissionInFlight.current)return;setDeliveryConfirmChoice("yes");setDeliveryConfirmOpen(false);await submitModal();}} style={{...buttonStyle("gold"),background:deliveryConfirmChoice==="yes"?C.purple:C.gold}}>Yes</button>
            </div>
          </Card>
        </div>
      )}

      {modal && selectedJob && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.58)", display: "grid", placeItems: "center", zIndex: 50, padding: 16 }}>
          <Card style={{ width: modal === "pickup" ? "min(1180px, 100%)" : "min(560px, 100%)", maxHeight: "90vh", overflowY: "auto" }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center", marginBottom: 12 }}>
              <div><strong>{modal === "pickup" ? "Verify pickup" : modal === "delivery" ? "Delivery Verification & Proof" : "Submit exception"}</strong><div style={{ color: C.sub }}>{pickupId(selectedJob)}</div></div>
              <button onClick={closeModal} style={buttonStyle("ghost")}><X size={16} /></button>
            </div>

            {modal === "pickup" && (
              <div style={{ display: "grid", gap: 14 }}>
                <div style={{ border: `1px solid ${C.border}`, borderRadius: 18, overflow: "hidden", background: "linear-gradient(180deg, rgba(16,43,69,0.96), rgba(11,34,54,0.96))" }}>
                  <div style={{ display: "grid", gridTemplateColumns: "280px 1fr", gap: 0 }} className="be-pickup-verification-grid">
                    <aside style={{ borderRight: `1px solid ${C.border}`, padding: 14, background: "rgba(6,21,36,0.28)" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 10 }}>
                        <strong style={{ fontSize: 13, letterSpacing: 1.6, textTransform: "uppercase" }}>Assigned Pickups</strong>
                        <Badge color={C.red}>{jobs.filter(isPickupJob).length}</Badge>
                      </div>
                      <input value={pickupSearch} onChange={(e) => setPickupSearch(e.target.value)} placeholder="Pickup / merchant" style={{ ...inputStyle(), height: 42, marginBottom: 12 }} />
                      <div style={{ display: "grid", gap: 10, maxHeight: 420, overflowY: "auto", paddingRight: 4 }}>
                        {jobs.filter(isPickupJob).filter((job) => {
                          const q = pickupSearch.trim().toLowerCase();
                          if (!q) return true;
                          return `${pickupId(job)} ${job.merchant_name || ""} ${job.customer_name || ""}`.toLowerCase().includes(q);
                        }).map((job) => {
                          const active = pickupId(job) === pickupId(selectedJob);
                          return (
                            <button key={pickupId(job)} type="button" onClick={() => openModal(job, "pickup")} style={{ textAlign: "left", border: `1px solid ${active ? C.red : C.border}`, background: active ? "rgba(248,113,113,0.10)" : "rgba(6,21,36,0.46)", color: C.text, borderRadius: 14, padding: 12, display: "grid", gap: 6, cursor: "pointer" }}>
                              <div style={{ color: active ? C.red : C.gold, fontWeight: 800, fontFamily: "monospace" }}>{pickupId(job)}</div>
                              <div style={{ fontWeight: 700 }}>{text(job.merchant_name || job.customer_name, "Merchant")}</div>
                              <div style={{ color: C.sub, fontSize: 12, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{text(job.pickup_address || job.address, "No address")}</div>
                              <div style={{ display: "flex", justifyContent: "space-between", color: C.sub, fontSize: 12 }}><span>{compactDate(job.assigned_at || job.created_at)}</span><span>{text(job.expected_parcels || job.delivery_line_count || 1)} parcels</span></div>
                            </button>
                          );
                        })}
                      </div>
                    </aside>
                    <section style={{ padding: 16, display: "grid", gap: 14 }}>
                      <div style={{ display: "flex", justifyContent: "space-between", gap: 14, flexWrap: "wrap" }}>
                        <div>
                          <div style={{ color: C.red, fontWeight: 900, fontSize: 18, fontFamily: "monospace" }}>{pickupId(selectedJob)}</div>
                          <div style={{ fontWeight: 800, marginTop: 4 }}>{text(selectedJob.merchant_name || selectedJob.customer_name, "Merchant")}</div>
                          <div style={{ color: C.sub, marginTop: 8, maxWidth: 620 }}>{text(selectedJob.pickup_address || selectedJob.address, "No pickup address")}</div>
                        </div>
                        <div style={{ minWidth: 260, border: `1px solid rgba(248,113,113,0.52)`, background: "rgba(248,113,113,0.08)", borderRadius: 16, padding: 14 }}>
                          <div style={{ color: C.red, fontWeight: 900, textTransform: "uppercase", fontSize: 12, marginBottom: 8 }}>Batch Info</div>
                          <div style={{ display: "grid", gap: 5, fontSize: 13 }}>
                            <div style={{ display: "flex", justifyContent: "space-between" }}><span style={{ color: C.sub }}>Parcels</span><strong style={{ color: C.red }}>{parcelRows.length || parcelCount}</strong></div>
                            <div style={{ display: "flex", justifyContent: "space-between" }}><span style={{ color: C.sub }}>Pickup</span><strong>{batchDate(selectedJob)}</strong></div>
                            <div style={{ display: "flex", justifyContent: "space-between" }}><span style={{ color: C.sub }}>Rider</span><strong>{text(me.name || session.name, "Rider")}</strong></div>
                          </div>
                        </div>
                      </div>
                      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
                        <Badge color={C.blue}>{verifiedCount(parcelRows)} / {parcelRows.length} verified</Badge>
                        <Badge color={C.gold}>Photo required for verification</Badge>
                        <Badge color={C.green}>Weight required</Badge>
                        <button
                          type="button"
                          onClick={uploadAllParcelPhotos}
                          disabled={busy || uploadingAll || parcelRows.length === 0}
                          style={{
                            ...buttonStyle("gold"),
                            marginLeft: "auto",
                            minWidth: 150,
                            opacity: busy || uploadingAll || parcelRows.length === 0 ? 0.58 : 1,
                          }}
                        >
                          {uploadingAll ? "SAVING ALL..." : "SAVE ALL PARCELS"}
                        </button>
                      </div>
                      <div style={{ display: "grid", gap: 12, maxHeight: "54vh", overflowY: "auto", paddingRight: 4 }}>
                        {parcelRows.map((row) => (
                          <div key={row.id} style={{ border: `1px solid ${row.verified ? "rgba(52,211,153,0.55)" : C.border}`, background: row.verified ? "rgba(52,211,153,0.06)" : "rgba(11,34,54,0.78)", borderRadius: 16, padding: 14, display: "grid", gap: 10 }}>
                            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                              <div><div style={{ color: C.sub, fontSize: 11, textTransform: "uppercase", fontWeight: 900 }}>Parcel {row.index}/{parcelRows.length}</div><div style={{ fontFamily: "monospace", fontWeight: 900 }}>
                                {row.deliveryWayId || row.parcelId}</div><div style={{ color: C.sub, fontSize: 12 }}>
                                {row.trackingNo || ""}
                              </div><div style={{ color: C.gold, fontSize: 12 }}>
                                {row.waybillNo || ""}</div></div>
                              <Badge color={row.reuploadRequired ? C.red : row.verified || ["APPROVED", "APPROVED_AFTER_REUPLOAD"].includes(upper(row.reviewStatus)) ? C.green : C.gold}>{parcelReviewLabel(row)}</Badge>
                            </div>
                            <div style={{ display: "grid", gridTemplateColumns: "minmax(220px, 1fr) minmax(300px, 360px) 130px", gap: 10, alignItems: "end" }} className="be-parcel-row-grid">
                              <div><label>Actual weight (kg)</label><input data-weight={`${pickupId(selectedJob)}-${row.index}`} value={row.weightKg} inputMode="decimal" onChange={(e) => updateParcelRow(row.id, { weightKg: e.target.value, verified: false })} style={{ ...inputStyle(), textAlign: "center", fontFamily: "monospace" }} /></div>
                              <div>
                                <label>Cargo photo</label>
                                {(row.previewUrl || row.photoUrl) && (
                                  <a href={row.previewUrl || row.photoUrl} target="_blank" rel="noreferrer" style={{ display: "block", marginBottom: 8 }}>
                                    <img src={row.previewUrl || row.photoUrl} alt={`${row.parcelId} proof preview`} style={{ width: "100%", height: 180, objectFit: "contain", background: C.bg, borderRadius: 12, border: `1px solid ${row.photoApproved || row.photoUrl ? C.green : C.gold}` }} />
                                  </a>
                                )}
                                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, minWidth: 280 }}>
                                  <label style={{ ...buttonStyle("plain"), width: "100%", minHeight: 40, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", margin: 0, fontSize: 12, paddingLeft: 8, paddingRight: 8 }}>
                                    <Camera size={15} /> Capture
                                    <input type="file" accept="image/*" capture="environment" disabled={busy || row.photoPreparing} onChange={(e) => void handleParcelPhoto(row.id, e)} style={{ display: "none" }} />
                                  </label>
                                  <label style={{ ...buttonStyle("plain"), width: "100%", minHeight: 40, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", margin: 0, fontSize: 12, paddingLeft: 8, paddingRight: 8 }}>
                                    Attach
                                    <input type="file" accept="image/*" disabled={busy || row.photoPreparing} onChange={(e) => void handleParcelPhoto(row.id, e)} style={{ display: "none" }} />
                                  </label>
                                </div>
                                {row.photoPreparing && <div style={{ color: C.blue, fontSize: 11, marginTop: 6 }}>Compressing in a background worker…</div>}
                                {row.previewUrl && row.photoFile && !row.photoApproved && !row.photoPreparing && (
                                  <div style={{ border: `1px solid ${C.gold}`, borderRadius: 10, padding: 8, marginTop: 8 }}>
                                    <div style={{ color: C.gold, fontSize: 11, marginBottom: 7 }}>Preview only — not uploaded · {Math.ceil(row.photoFile.size / 1024)} KB (&lt; {Math.floor(MAX_RIDER_PROOF_BYTES / 1000)} KB)</div>
                                    <button type="button" onClick={() => approveParcelPhoto(row.id)} disabled={busy} style={{ ...buttonStyle("gold"), width: "100%" }}>APPROVE PHOTO</button>
                                  </div>
                                )}
                                {row.photoApproved && row.photoFile && <div style={{ color: C.green, fontSize: 11, marginTop: 6 }}>Photo approved — ready to upload</div>}
                                {row.uploadStatus === "uploading" && <div style={{ color: C.gold, fontSize: 11, marginTop: 6 }}>Uploading...</div>}
                                {row.uploadStatus === "uploaded" && <div style={{ color: C.green, fontSize: 11, marginTop: 6 }}>Upload success</div>}
                                {row.uploadStatus === "failed" && <div style={{ color: C.red, fontSize: 11, marginTop: 6 }}>{row.uploadError || "Upload failed"}</div>}
                                {row.reuploadRequired && <div style={{ color: C.red, fontSize: 12, marginTop: 6, fontWeight: 700 }}>Rejected: {row.rejectionReason || "Photo is unclear or required information is missing."}</div>}
                              </div>
                              <button
                                type="button"
                                disabled={
                                  busy ||
                                  uploadingAll ||
                                  row.photoPreparing ||
                                  (!row.photoUrl && !row.photoApproved) ||
                                  (!row.reuploadRequired && (row.uploadStatus === "uploaded" || ["PENDING_REVIEW", "APPROVED", "APPROVED_AFTER_REUPLOAD"].includes(upper(row.reviewStatus))))
                                }
                                onClick={() => verifyParcelRow(row.id)}
                                style={{
                                  ...buttonStyle(row.reuploadRequired ? "red" : row.uploadStatus === "uploaded" || ["PENDING_REVIEW", "APPROVED", "APPROVED_AFTER_REUPLOAD"].includes(upper(row.reviewStatus)) ? "green" : "gold"),
                                  opacity:
                                    busy ||
                                    uploadingAll ||
                                    row.photoPreparing ||
                                    (!row.photoUrl && !row.photoApproved)
                                      ? 0.58
                                      : 1,
                                  minHeight: 48,
                                  fontWeight: 900,
                                }}
                              >
                                {row.uploadStatus === "uploading"
                                  ? "SAVING..."
                                  : row.reuploadRequired
                                    ? "RE-SAVE PARCEL"
                                    : row.uploadStatus === "uploaded" || ["PENDING_REVIEW", "APPROVED", "APPROVED_AFTER_REUPLOAD"].includes(upper(row.reviewStatus))
                                      ? "SAVED ✓"
                                      : "SAVE PARCEL"}
                              </button>
                            </div>
                            <div><label>Remarks</label><input value={row.remarks} onChange={(e) => updateParcelRow(row.id, { remarks: e.target.value })} placeholder="Fragile / special handling note..." style={inputStyle()} /></div>
                          </div>
                        ))}
                      </div>
                    </section>
                  </div>
                </div>
              </div>
            )}

            {modal === "delivery" && (
              <div style={{display:"grid",gridTemplateColumns:"minmax(0,1fr) 280px",gap:14}} className="be-delivery-final-grid">
                <div style={{ display: "grid", gap: 12 }}>
                  <div><label>Recipient name</label><input value={recipientName} onChange={(e) => setRecipientName(e.target.value)} style={inputStyle()} /></div>
                  <div><label>Recipient phone</label><input value={recipientPhone} onChange={(e) => setRecipientPhone(e.target.value)} style={inputStyle()} /></div>
                  <div><label>COD / Payment collected amount</label><input type="number" min="0" step="0.01" value={codCollected} onChange={(e) => { const nextAmount = e.target.value; setCodCollected(nextAmount); setPaymentAllocations((previous) => { if (previous.length === 0) return nextAmount.trim() && Number(nextAmount) > 0 ? [{ method: "CASH", amount: nextAmount, reference: "" }] : []; if (previous.length === 1 && previous[0].method === "CASH" && !previous[0].reference) return nextAmount.trim() && Number(nextAmount) > 0 ? [{ ...previous[0], amount: nextAmount }] : []; return previous; }); }} style={inputStyle()} /></div>
                  <PaymentAllocationEditor value={paymentAllocations} onChange={setPaymentAllocations} disabled={busy}/>
                  <div><label>Required delivery proof photo</label><input type="file" accept="image/*" capture="environment" disabled={busy || proofPreparing} onChange={(event) => void handleProof(event)} style={inputStyle()} /></div>
                  {proofPreparing && <div style={{ color: C.blue }}>Compressing in a background worker…</div>}
                  {proofPreviewUrl && <img src={proofPreviewUrl} alt="Delivery proof preview" style={{ width: "100%", maxHeight: 260, objectFit: "contain", borderRadius: 12, border: `1px solid ${proofApproved ? C.green : C.gold}` }} />}
                  {proofFile && !proofApproved && <button type="button" onClick={approveWorkflowProof} style={buttonStyle("gold")}>APPROVE PHOTO</button>}
                  {proofApproved && <Badge color={C.green}>Delivery photo approved</Badge>}
                  <div><label>Required recipient signature evidence</label><input type="file" accept="image/*" capture="environment" disabled={busy} onChange={handleSignatureEvidence} style={inputStyle()} /></div>
                  {signaturePreviewUrl && <img src={signaturePreviewUrl} alt="Recipient signature preview" style={{ width:"100%", maxHeight:180, objectFit:"contain", borderRadius:12, border:`1px solid ${signatureApproved?C.green:C.gold}` }} />}
                  {signatureFile && !signatureApproved && <button type="button" onClick={approveSignatureEvidence} style={buttonStyle("gold")}>APPROVE SIGNATURE</button>}
                  {signatureApproved && <Badge color={C.green}>Recipient signature approved</Badge>}
                </div>

                <aside style={{display:"grid",gap:10,alignContent:"start"}}>
                  <DeliveryHistory job={selectedJob} />
                  <div style={{fontSize:11,color:C.sub,lineHeight:1.5}}>
                    “ပို့ဆောင်ပြီး / Delivered” is always clickable. If verification is incomplete, the system will show what is missing instead of disabling the button.
                  </div>
                  <button
                    type="button"
                    onClick={()=>{
                      const requiredCod=Number(selectedJob.rider_cod_amount || selectedJob.cod_amount || selectedJob.item_price || 0);
                      const missing:string[]=[];
                      if(!recipientName.trim()) missing.push("Recipient name");
                      if(requiredCod>0 && Number(codCollected||0)<requiredCod) missing.push(`COD / Payment ${money(requiredCod)}`);
                      if(!(proofUrl || (proofFile && proofApproved))) missing.push("approved delivery proof photo");
                      if(!(signatureFile && signatureApproved)) missing.push("approved recipient signature");
                      if(missing.length){
                        setError(`Complete before Delivered: ${missing.join(", ")}.`);
                        setMessage("Delivered button is active. Complete the listed verification items, then click it again.");
                        return;
                      }
                      setError("");
                      setDeliveryConfirmChoice("");
                      setDeliveryConfirmOpen(true);
                    }}
                    aria-busy={busy}
                    style={{
                      ...buttonStyle("green"),
                      background:deliveryConfirmChoice==="yes"?C.purple:C.green,
                      minHeight:54,
                      fontSize:15,
                      fontWeight:900,
                      cursor:"pointer",
                      opacity:busy?.78:1
                    }}
                  >
                    ပို့ဆောင်ပြီး / Delivered
                  </button>

                  <div>
                    <label>Failed reason</label>
                    <select value={exceptionReason} onChange={(e)=>setExceptionReason(e.target.value)} disabled={busy || deliveryConfirmChoice==="yes" || isDelivered(selectedJob)} style={inputStyle()}>
                      {deliveryExceptionRules.map((rule)=><option key={rule.code} value={rule.code}>{rule.nameEn} / {rule.nameMm}</option>)}
                    </select>
                  </div>

                  <button type="button" disabled={busy || deliveryConfirmChoice==="yes" || isDelivered(selectedJob)} onClick={()=>{setModal("exception");}} style={{...buttonStyle("red"),opacity:(busy || deliveryConfirmChoice==="yes" || isDelivered(selectedJob))?.55:1}}>
                    ပို့ဆောင်မှုမအောင်မြင် / Delivery Failed
                  </button>
                  <button type="button" disabled={busy || deliveryConfirmChoice==="yes" || isDelivered(selectedJob)} onClick={()=>{setExceptionReason("CUSTOMER_REFUSED");setModal("exception");setRemark("Return parcel to Warehouse after failed delivery attempt");}} style={{...buttonStyle("plain"),opacity:(busy || deliveryConfirmChoice==="yes" || isDelivered(selectedJob))?.55:1}}>
                    Warehouse သို့ပြန်ပို့ရန်
                  </button>
                </aside>
              </div>
            )}

            {modal === "exception" && (
              <div style={{ display: "grid", gap: 12 }}>
                <div>
                  <label>Exception reason</label>
                  <select
                      value={exceptionReason}
                      onChange={(e) => setExceptionReason(e.target.value)}
                      style={inputStyle()}
                    >
                      {fieldRulesForJob(selectedJob).map((rule) => (
                        <option key={`${rule.processType}-${rule.code}`} value={rule.code}>
                          {rule.code === "OTHER_REASON" ? "Other Reason / အခြားအကြောင်းရင်း (အသေးစိတ်ရေးရန်)" : `${rule.nameEn} / ${rule.nameMm}`}
                        </option>
                      ))}
                    </select>
                    {exceptionReason === "CUSTOMER_REQUESTED_RESCHEDULE" && (
                      <div style={{ marginTop: 10 }}>
                        <label>Customer dedicated delivery date *</label>
                        <input
                          type="date"
                          value={rescheduleDate}
                          min={new Date().toLocaleDateString("en-CA",{timeZone:"Asia/Yangon"})}
                          onChange={(e)=>setRescheduleDate(e.target.value)}
                          style={inputStyle()}
                        />
                        <div style={{ color: C.sub, fontSize: 12, marginTop: 5 }}>
                          The parcel will be excluded from automatic Wayplans before this date and becomes eligible on this Yangon date.
                        </div>
                      </div>
                    )}
                    <div
                      style={{
                        marginTop: 10,
                        border: `1px solid ${C.border}`,
                        background: C.panel3,
                        borderRadius: 14,
                        padding: 12,
                      }}
                    >
                      <strong>{fieldRuleForJob(selectedJob, exceptionReason).nameEn}</strong>
                      <div style={{ color: C.gold, marginTop: 4 }}>
                        {fieldRuleForJob(selectedJob, exceptionReason).nameMm}
                      </div>
                      <div style={{ color: C.sub, fontSize: 12, marginTop: 6 }}>
                        Status: {fieldRuleForJob(selectedJob, exceptionReason).mappedStatus}
                        {" · "}
                        Next: {fieldRuleForJob(selectedJob, exceptionReason).nextAction}
                      </div>
                    </div>
                </div>
                <div>
                  <label>
                    {fieldRuleForJob(selectedJob, exceptionReason).requirePhoto
                      ? "Required exception proof photo"
                      : "Exception proof photo (optional)"}
                  </label>
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    disabled={busy || proofPreparing}
                    onChange={(event) => void handleProof(event)}
                    style={inputStyle()}
                  />
                </div>
                {proofPreparing && <div style={{ color: C.blue }}>Compressing in a background worker…</div>}
                {proofPreviewUrl && <img src={proofPreviewUrl} alt="Exception proof preview" style={{ width: "100%", maxHeight: 260, objectFit: "contain", borderRadius: 12, border: `1px solid ${proofApproved ? C.green : C.gold}` }} />}
                {proofFile && !proofApproved && <button type="button" onClick={approveWorkflowProof} style={buttonStyle("gold")}>APPROVE PHOTO</button>}
                {proofApproved && <Badge color={C.green}>Approved — ready to upload and submit</Badge>}
              </div>
            )}

            <div style={{ marginTop: 12 }}>
              <label>
                {modal === "exception"
                  ? "Exception remark / unlisted issue details (required)"
                  : "Remark"}
              </label>
              <textarea
                value={remark}
                onChange={(e) => setRemark(e.target.value)}
                placeholder={
                  modal === "exception"
                    ? "State the actual issue in English or Myanmar..."
                    : "Optional operational remark..."
                }
                style={{ ...inputStyle(), minHeight: 82 }}
              />
            </div>
            <div
              style={{
                display: "flex",
                justifyContent: "flex-end",
                gap: 8,
                marginTop: 14,
                position: modal === "pickup" ? "sticky" : "static",
                bottom: modal === "pickup" ? 0 : "auto",
                zIndex: modal === "pickup" ? 5 : "auto",
                padding: modal === "pickup" ? "12px 0 4px" : 0,
                background: modal === "pickup" ? "linear-gradient(180deg, rgba(6,21,36,0.18), rgba(6,21,36,0.98) 30%)" : "transparent",
                borderTop: modal === "pickup" ? `1px solid ${C.border}` : "none",
              }}
            >
              <button type="button" disabled={busy} onClick={closeModal} style={buttonStyle("ghost")}>Cancel</button>
              {modal === "pickup" && (
                <button
                  type="button"
                  onClick={uploadAllParcelPhotos}
                  disabled={busy || uploadingAll || parcelRows.length === 0}
                  style={{ ...buttonStyle("plain"), minWidth: 170, opacity: busy || uploadingAll || parcelRows.length === 0 ? 0.58 : 1 }}
                >
                  {uploadingAll ? "SAVING ALL..." : "SAVE ALL PARCELS"}
                </button>
              )}
              {modal !== "delivery" && <button
                type="button"
                onClick={submitModal}
                disabled={
                  busy ||
                  uploadingAll ||
                  (modal !== "pickup" && (proofPreparing || Boolean(proofFile && !proofApproved)))
                }
                style={{
                  ...buttonStyle(modal === "exception" ? "red" : modal === "pickup" ? "green" : "gold"),
                  opacity:
                    busy ||
                    uploadingAll ||
                    (modal !== "pickup" && (proofPreparing || Boolean(proofFile && !proofApproved)))
                      ? 0.58
                      : 1,
                  minWidth: modal === "pickup" ? 230 : undefined,
                  minHeight: modal === "pickup" ? 48 : undefined,
                  fontWeight: 900,
                }}
              >
                <UploadCloud size={16} />
                {busy
                  ? "Submitting..."
                  : modal === "pickup"
                    ? "SUBMIT PICKUP VERIFICATION"
                    : modal === "delivery"
                      ? "VERIFY & MARK DELIVERED"
                      : "Submit"}
              </button>}
            </div>
          </Card>
        </div>
      )}
    </main>
  );
}

const globalStyle = `
  @import url("https://fonts.googleapis.com/css2?family=Poppins:wght@400;500;600;700&family=Noto+Sans+Myanmar:wght@400;500;600;700&display=swap");
  * { box-sizing: border-box; }
  html, body, #root { min-height: 100%; margin: 0; background: #061524; }
  body { font-family: Poppins, "Noto Sans Myanmar", Inter, system-ui, sans-serif; }
  label { display: block; color: #9cc2d9; font-size: 13px; margin: 0 0 6px; font-weight: 600; }
  small { display: block; color: #6f91aa; font-size: 12px; margin-bottom: 3px; }
  strong { display: block; color: #eef8ff; font-size: 14px; line-height: 1.45; }
  h3 { margin: 12px 0 7px; font-size: 16px; }
  p { line-height: 1.55; }
  .be-spin { animation: be-spin 1s linear infinite; }
  @keyframes be-spin { to { transform: rotate(360deg); } }
  .be-scroll-x::-webkit-scrollbar { height: 6px; }
  .be-scroll-x::-webkit-scrollbar-thumb { background: #1a3a5c; border-radius: 999px; }
  @media (max-width: 920px) { .be-login-grid, .be-two-grid { grid-template-columns: 1fr !important; } .be-six-grid { grid-template-columns: repeat(3, minmax(0, 1fr)) !important; } }
  @media (max-width: 680px) { .be-three-grid, .be-four-grid, .be-six-grid { grid-template-columns: 1fr !important; } .be-bottom-nav { display: flex !important; } main { padding-bottom: 64px; } h1 { font-size: 24px !important; } }

  @media (max-width: 900px) {
    .be-pickup-verification-grid, .be-delivery-final-grid { grid-template-columns: 1fr !important; }
    .be-pickup-verification-grid aside { border-right: 0 !important; border-bottom: 1px solid #1a3a5c !important; }
    .be-parcel-row-grid { grid-template-columns: 1fr !important; }
  }
`;

export default function RiderFieldPortalApp() {
  return <FieldPortal />;
}
