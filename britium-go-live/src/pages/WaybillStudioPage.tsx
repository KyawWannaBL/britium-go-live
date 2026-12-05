import {useAuth} from '@/contexts/AuthContext';
import {normalizeRole} from '@/lib/portalRegistry';
import { localBarcodeUrl, localQrUrl, prepareWaybillCodes } from "@/lib/waybillLocalCodes";
import { renderAuthorizedPrint } from "@/lib/authorizedPrintPreview";
import { supabase } from "@/integrations/supabase/client";
import React, { useEffect, useMemo, useState, useRef } from "react";
export const WAYBILL_TOWNSHIP_ONLY_BUILD = "BRITIUM_WAYBILL_TOWNSHIP_ONLY_V3_20260826";
export const WAYBILL_DESTINATION_RAIL_BUILD = "BRITIUM_WAYBILL_DESTINATION_RAIL_V1_20260826";
import { authorizePrintV33, waybillStudioSnapshotPickupV121, waybillStudioSnapshotV125 } from "@/lib/britiumCompleteWireupApiV33";

export const WAYBILL_DATA_ENTRY_LIVE_BUILD = "BRITIUM_WAYBILL_DATA_ENTRY_LIVE_V12_5_20260901";
export const WAYBILL_TOWNSHIP_PRINT_BUILD = "BRITIUM_WAYBILL_TOWNSHIP_MM_V12_5_20260901";
const WAYBILL_CONTEXT_STORAGE_KEY = "britium:last-created-waybill";

const TOWNSHIP_MM_ALIASES: Record<string, string> = {
  ahlone: "အလုံ", alone: "အလုံ", bahan: "ဗဟန်း", botahtaung: "ဗိုလ်တထောင်", botataung: "ဗိုလ်တထောင်",
  dagon: "ဒဂုံ", "north dagon": "ဒဂုံမြို့သစ်မြောက်ပိုင်း", "dagon myothit north": "ဒဂုံမြို့သစ်မြောက်ပိုင်း",
  "south dagon": "ဒဂုံမြို့သစ်တောင်ပိုင်း", "dagon myothit south": "ဒဂုံမြို့သစ်တောင်ပိုင်း",
  "east dagon": "ဒဂုံမြို့သစ်အရှေ့ပိုင်း", "dagon myothit east": "ဒဂုံမြို့သစ်အရှေ့ပိုင်း",
  "dagon seikkan": "ဒဂုံမြို့သစ်ဆိပ်ကမ်း", "dagon myothit seikkan": "ဒဂုံမြို့သစ်ဆိပ်ကမ်း",
  dala: "ဒလ", dawbon: "ဒေါပုံ", "daw bon": "ဒေါပုံ", "da bon": "ဒေါပုံ", dawbone: "ဒေါပုံ",
  hlaing: "လှိုင်", "hlaing thar yar": "လှိုင်သာယာ", hlaingthaya: "လှိုင်သာယာ", hlaingtharya: "လှိုင်သာယာ",
  insein: "အင်းစိန်", kamayut: "ကမာရွတ်", kamaryut: "ကမာရွတ်", kyauktada: "ကျောက်တံတား",
  kyimyindaing: "ကြည့်မြင်တိုင်", kyeemyindaing: "ကြည့်မြင်တိုင်", lanmadaw: "လမ်းမတော်", latha: "လသာ",
  mayangon: "မရမ်းကုန်း", mayangone: "မရမ်းကုန်း", mingaladon: "မင်္ဂလာဒုံ",
  "mingala taung nyunt": "မင်္ဂလာတောင်ညွန့်", mingalartaungnyunt: "မင်္ဂလာတောင်ညွန့်",
  "north okkalapa": "မြောက်ဥက္ကလာပ", "south okkalapa": "တောင်ဥက္ကလာပ", pabedan: "ပန်းဘဲတန်း",
  pazundaung: "ပုဇွန်တောင်", sanchaung: "စမ်းချောင်း", seikkan: "ဆိပ်ကမ်း", "shwe pyi thar": "ရွှေပြည်သာ", shwepyitha: "ရွှေပြည်သာ",
  tamwe: "တာမွေ", thaketa: "သာကေတ", thingangyun: "သင်္ဃန်းကျွန်း", yankin: "ရန်ကင်း",
};

const NON_TOWNSHIP_VALUES = new Set([
  "yangon", "yangon city", "yangon region", "ရန်ကုန်", "ရန်ကုန်တိုင်း", "ရန်ကုန်တိုင်းဒေသကြီး",
  "mandalay", "mandalay region", "မန္တလေး", "မန္တလေးတိုင်းဒေသကြီး",
  "naypyidaw", "nay pyi taw", "နေပြည်တော်", "myanmar", "မြန်မာ",
]);

function normalizedLocationKey(value: unknown) {
  return String(value ?? "").normalize("NFKC").trim().toLowerCase()
    .replace(/township/gi, "").replace(/မြို့နယ်/g, "")
    .replace(/[()'’.,/\\\-–—·၊_]+/g, " ").replace(/\s+/g, " ").trim();
}

function townshipPrintLabel(value: unknown) {
  const raw = String(value ?? "").trim();
  if (!raw) return "";
  const key = normalizedLocationKey(raw);
  if (!key || NON_TOWNSHIP_VALUES.has(key) || /^mmr\d+$/i.test(key)) return "";
  if (/(?:\b(?:state|division|region)\b|တိုင်း(?:ဒေသကြီး)?|ပြည်နယ်)/i.test(raw)) return "";
  return TOWNSHIP_MM_ALIASES[key] || raw.replace(/\s+Township$/i, "").trim();
}

function readWaybillPickupContext() {
  try {
    const hashQuery = window.location.hash.includes("?") ? window.location.hash.split("?").slice(1).join("?") : "";
    const params = new URLSearchParams(hashQuery || window.location.search.slice(1));
    const fromUrl = params.get("pickup_id") || "";
    if (fromUrl) return fromUrl;
  } catch {}
  for (const storage of [window.sessionStorage, window.localStorage]) {
    try {
      const raw = storage.getItem(WAYBILL_CONTEXT_STORAGE_KEY);
      if (!raw) continue;
      const saved = JSON.parse(raw);
      const pickupId = String(saved?.pickupId || saved?.pickup_id || "").trim();
      if (pickupId) return pickupId;
    } catch {}
  }
  return "";
}

type DocType = "WAYBILL" | "INVOICE" | "DOCUMENT";
type Paper = "4x6" | "A5" | "A4";
type Label = "4x6" | "4x3" | "4x2" | "2x3" | "2x1.5";
type PrinterProfile = "NIPPON_RP400H_100X150" | "NIPPON_POS_4X6" | "BROWSER_DEFAULT";

type PrintRow = Record<string, any> & {
  waybill_no?: string;
  invoice_no?: string;
  document_no?: string;
  merchant_name?: string;
  recipient_name?: string;
  recipient_phone?: string;
  township?: string;
  recipient_address?: string;
  delivery_fee?: number;
  cod_amount?: number;
  actual_collect?: number;
};

type Layout = {
  columns: number;
  rows: number;
  perSheet: number;
  labelWidth: string;
  labelHeight: string;
  description: string;
};

const PAPER_LABELS: Record<Paper, string> = {
  "4x6": "4in × 6in thermal sheet",
  A5: "A5 paper",
  A4: "A4 paper",
};

const LABEL_LABELS: Record<Label, string> = {
  "4x6": "4in × 6in — full waybill",
  "4x3": "3in × 4in / 4in × 3in — 2-up reference",
  "4x2": "2in × 4in / 4in × 2in — 3-up reference",
  "2x3": "2in × 3in compact — 4-up reference 3",
  "2x1.5": "2in × 1.5in micro — true 8-up thermal size",
};

function layoutFor(paper: Paper, label: Label): Layout {
  const layouts: Record<Paper, Record<Label, Layout>> = {
    "4x6": {
      "4x6": { columns: 1, rows: 1, perSheet: 1, labelWidth: "4in", labelHeight: "6in", description: "One full-size waybill per thermal sheet." },
      "4x3": { columns: 1, rows: 2, perSheet: 2, labelWidth: "4in", labelHeight: "3in", description: "Two stacked labels, matching reference layout 1." },
      "4x2": { columns: 1, rows: 3, perSheet: 3, labelWidth: "4in", labelHeight: "2in", description: "Three stacked labels, matching reference layout 2." },
      "2x3": { columns: 2, rows: 2, perSheet: 4, labelWidth: "2in", labelHeight: "3in", description: "Four compact labels, matching reference layout 3." },
      "2x1.5": { columns: 2, rows: 4, perSheet: 8, labelWidth: "2in", labelHeight: "1.5in", description: "Eight true 2 × 1.5 micro labels on one thermal sheet." },
    },
    A5: {
      "4x6": { columns: 1, rows: 1, perSheet: 1, labelWidth: "4in", labelHeight: "6in", description: "One centered full-size waybill on A5." },
      "4x3": { columns: 1, rows: 2, perSheet: 2, labelWidth: "4in", labelHeight: "3in", description: "Two centered 4 × 3 labels on A5." },
      "4x2": { columns: 1, rows: 4, perSheet: 4, labelWidth: "4in", labelHeight: "2in", description: "Four centered 4 × 2 labels on A5." },
      "2x3": { columns: 2, rows: 2, perSheet: 4, labelWidth: "2in", labelHeight: "3in", description: "Four compact reference labels centered on A5." },
      "2x1.5": { columns: 2, rows: 5, perSheet: 10, labelWidth: "2in", labelHeight: "1.5in", description: "Ten true 2 × 1.5 micro labels centered on A5." },
    },
    A4: {
      "4x6": { columns: 2, rows: 1, perSheet: 2, labelWidth: "4in", labelHeight: "6in", description: "Two full-size waybills centered on A4." },
      "4x3": { columns: 2, rows: 3, perSheet: 6, labelWidth: "4in", labelHeight: "3in", description: "Six 4 × 3 labels arranged 2 × 3 on A4." },
      "4x2": { columns: 2, rows: 5, perSheet: 10, labelWidth: "4in", labelHeight: "2in", description: "Ten 4 × 2 labels arranged 2 × 5 on A4." },
      "2x3": { columns: 4, rows: 3, perSheet: 12, labelWidth: "2in", labelHeight: "3in", description: "Twelve compact reference labels arranged 4 × 3 on A4." },
      "2x1.5": { columns: 4, rows: 7, perSheet: 28, labelWidth: "2in", labelHeight: "1.5in", description: "Twenty-eight true 2 × 1.5 micro labels arranged 4 × 7 on A4." },
    },
  };

  return layouts[paper][label];
}

function Button(props: React.ButtonHTMLAttributes<HTMLButtonElement> & { tone?: "gold" | "blue" | "green" | "dark" }) {
  const tone = props.tone || "gold";
  const cls =
    tone === "blue"
      ? "bg-sky-500 text-white hover:bg-sky-400"
      : tone === "green"
        ? "bg-emerald-400 text-slate-950 hover:bg-emerald-300"
        : tone === "dark"
          ? "border border-sky-900 bg-slate-950 text-white hover:border-sky-600"
          : "bg-amber-400 text-slate-950 hover:bg-amber-300";

  return (
    <button
      {...props}
      className={`inline-flex min-h-11 items-center justify-center rounded-xl px-4 py-2 text-sm font-black transition disabled:cursor-not-allowed disabled:opacity-50 ${cls} ${props.className || ""}`}
    />
  );
}

function first(row: PrintRow, ...keys: string[]) {
  for (const key of keys) {
    const value = row?.[key];
    if (value !== undefined && value !== null && String(value).trim() !== "") return value;
  }
  return "";
}

function text(row: PrintRow, ...keys: string[]) {
  return String(first(row, ...keys) || "").trim();
}

function amount(row: PrintRow, ...keys: string[]) {
  for (const key of keys) {
    const raw = row?.[key];
    if(raw===null || raw===undefined || String(raw).trim()==="") continue;
    const value = Number(raw);
    if (Number.isFinite(value)) return value;
  }
  return 0;
}

function money(value: unknown) {
  return Number(value || 0).toLocaleString("en-US");
}

function docNo(row: PrintRow, type: DocType) {
  if (type === "INVOICE") return text(row, "invoice_no", "invoiceNo", "waybill_no", "delivery_way_id") || "INV-UAT";
  if (type === "DOCUMENT") return text(row, "document_no", "documentNo", "waybill_no", "delivery_way_id") || "DOC-UAT";
  return text(row, "waybill_no", "waybillNo", "delivery_way_id", "tracking_no") || "WB-UAT";
}

function esc(value: unknown) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function qrUrl(value: string) { return localQrUrl(value); }

function barcodeUrl(value: string) { return localBarcodeUrl(value); }

function waybillTownshipOnly(row: PrintRow): string {
  const candidates = [
    row?.township_mm, row?.recipient_township_mm, row?.recipient_township,
    row?.delivery_township, row?.receiver_township, row?.township_name,
    row?.destination_township, row?.township, row?.township_key,
  ];
  for (const value of candidates) {
    const township = townshipPrintLabel(value);
    if (township) return township;
  }
  return "";
}

function recipientLocation(row: PrintRow, type: DocType) {
  const d = normalized(row, type);
  return d.recipientAddress.trim() || d.township.trim();
}

function normalized(row: PrintRow, type: DocType) {
  const itemPrice = amount(row, "item_price", "itemPrice", "declared_value", "product_value");
  const deliveryFee = amount(row, "delivery_fee", "deliveryFee", "printed_waybill_delivery_charge", "deli_fee");
  const surcharge = amount(row, "surcharge", "overweight_charge", "extra_charge");
  const prepaid = amount(row, "prepaid", "prepaid_amount", "prepaid_to_os");
  const explicitCod = amount(row, "cod_amount", "total_cod", "waybill_total_cod", "actual_collect");
  const hasExplicitCod=["cod_amount","total_cod","waybill_total_cod","actual_collect"].some(key=>row[key]!==null && row[key]!==undefined && String(row[key]).trim()!=="" && Number.isFinite(Number(row[key])));
  const cod = hasExplicitCod ? Number(first(row,"cod_amount","total_cod","waybill_total_cod","actual_collect")) : Math.max(0, itemPrice + deliveryFee + surcharge - prepaid);

  return {
    scanNo: type==="WAYBILL" ? text(row,"source_waybill_no") || docNo(row,type) : docNo(row,type),
    no: type==="WAYBILL" ? text(row,"source_waybill_no") || docNo(row,type) : docNo(row,type),
    merchant: text(row, "merchant_name", "merchantName", "merchant_code") || "Britium Merchant",
    merchantPhone: text(row, "merchant_phone", "merchantPhone", "sender_phone", "customer_phone"),
    merchantAddress: text(row, "merchant_address", "sender_address", "pickup_address"),
    recipient: text(row, "recipient_name", "receiver_name", "recipientName") || "Recipient",
    recipientPhone: [...new Set([
      text(row, "recipient_phone", "receiver_phone", "contact_no_1", "phone"),
      text(row, "recipient_phone_2", "contact_no_2"),
    ].filter(Boolean))].join(" / "),
    recipientAddress: text(row, "recipient_address", "receiver_address", "delivery_address", "address"),
    township: waybillTownshipOnly(row),
    remarks: text(row, "remarks", "remark", "notes", "special_instructions"),
    region: text(row, "destination_township", "recipient_township", "township", "receiver_township", "destination_city", "city", "region", "sidebar"),
    service: text(row, "service_type", "delivery_type", "service_tier") || "Normal",
    cbm: text(row, "cbm", "volume_cbm") || "1",
    weight: text(row, "weight_kg", "weight", "actual_weight") || "-",
    createdAt: text(row, "created_at", "saved_at", "printed_at") || new Date().toLocaleString(),
    itemPrice,
    deliveryFee,
    surcharge,
    prepaid,
    cod,
  };
}

function brandMark() {
  return `<span class="be-logo">B</span>`;
}

function render4x3(row: PrintRow, type: DocType) {
  const d = normalized(row, type);
  return `<article class="be-label be-4x3">
    <header class="w43-head">
      <div class="w43-brand">${brandMark()}<div><strong>BRITIUM EXPRESS</strong><small>Hotline: 09-897447744</small></div></div>
      <div class="w43-code"><img class="barcode" src="${barcodeUrl(d.scanNo)}" alt="Barcode"><b>${esc(d.no)}</b>${d.no!==d.scanNo ? '<small style="display:block;font-size:6pt">Scan ref: '+esc(d.scanNo)+'</small>' : ""}</div>
      <img class="qr" src="${qrUrl(d.scanNo)}" alt="QR code">
    </header>
    <div class="w43-body">
      <section class="w43-person">
        <p><b>Merchant:</b> ${esc(d.merchant)}</p>
        <p class="phone">${esc(d.merchantPhone)}</p>
        <p class="recipient"><b>Recipient:</b> <strong>${esc(d.recipient)}</strong></p>
        <p class="phone">${esc(d.recipientPhone)}</p>
        <p class="address">${esc(recipientLocation(row, type))}</p>
        ${d.remarks ? `<p class="address-remarks">Remarks: ${esc(d.remarks)}</p>` : ""}
      </section>
      <section class="w43-money">
        <div class="money-row"><span>Item Price:</span><b>${money(d.itemPrice)}</b></div>
        <div class="money-row"><span>Deli Fee:</span><b>${money(d.deliveryFee)}</b></div>
        <div class="money-row"><span>Prepaid:</span><b>${money(d.prepaid)}</b></div>
        <div class="cod-box"><small>COD</small><strong>${money(d.cod)}</strong></div>
      </section>
    </div>
  </article>`;
}

function render4x2(row: PrintRow, type: DocType) {
  const d = normalized(row, type);
  return `<article class="be-label be-4x2">
    <aside class="w42-side w42-destination">${esc(d.township || "မြို့နယ်မသတ်မှတ်ရသေး")}</aside>
    <div class="w42-main">
      <header class="w42-head">
        <div class="w42-brand"><b>4D</b>${brandMark()}<div><strong>BRITIUM EXPRESS DELIVERY SERVICE</strong><small>09 - 897447744</small><small>OS : ${esc(d.merchant)}</small></div></div>
        <div class="w42-code"><img class="barcode" src="${barcodeUrl(d.scanNo)}" alt="Barcode"><b>${esc(d.no)}</b>${d.no!==d.scanNo ? '<small style="display:block;font-size:6pt">Scan ref: '+esc(d.scanNo)+'</small>' : ""}</div>
        <img class="qr" src="${qrUrl(d.scanNo)}" alt="QR code">
      </header>
      <div class="w42-body">
        <div class="vertical-label">Recipient :</div>
        <section class="w42-person">
          <strong>${esc(d.recipient)}</strong><b>${esc(d.recipientPhone)}</b>
          <p>${esc(recipientLocation(row, type))}</p>
          ${d.remarks ? `<p class="address-remarks">Remarks: ${esc(d.remarks)}</p>` : ""}
        </section>
        <section class="w42-money">
          <div class="money-row"><span>Item Price :</span><b>${money(d.itemPrice)}</b></div>
          <div class="money-row"><span>Deli Fee :</span><b>${money(d.deliveryFee)}</b></div>
          <div class="money-row"><span>Surcharge :</span><b>${money(d.surcharge)}</b></div>
          <small>CBM/wt. (Kg) : ${esc(d.cbm)} / ${esc(d.weight)}</small>
          <div class="cod-box"><strong>${money(d.cod)}</strong></div>
        </section>
      </div>
    </div>
  </article>`;
}

function renderCompact(row: PrintRow, type: DocType) {
  const d = normalized(row, type);
  return `<article class="be-label be-compact">
    <header class="compact-head"><div class="compact-brand">${brandMark()}<div><strong>BRITIUM EXPRESS</strong><span>DELIVERY SERVICE</span><small>09-897447744</small></div></div><img class="qr" src="${qrUrl(d.scanNo)}" alt="QR code"></header>
    <section class="compact-info"><p>Merchant : ${esc(d.merchant)}</p><p>Recipient : ${esc(d.recipient)}</p><p>Remarks : ${esc(d.remarks)}</p></section>
    <section class="compact-bottom"><div><p>Item Price : ${money(d.itemPrice)}</p><p>Deli Fee : ${money(d.deliveryFee)}</p></div><div class="cod-box"><small>COD</small><strong>${money(d.cod)}</strong></div></section>
    <footer class="compact-footer"><img class="barcode" src="${barcodeUrl(d.scanNo)}" alt="Barcode"><small>${esc(d.createdAt)}</small></footer>
  </article>`;
}

function renderMicro(row: PrintRow, type: DocType) {
  const d = normalized(row, type);
  return `<article class="be-label be-micro">
    <header class="micro-head"><div>${brandMark()}<b>BRITIUM EXPRESS</b></div><img class="qr" src="${qrUrl(d.scanNo)}" alt="QR code"></header>
    <div class="micro-person"><p><b>M:</b> ${esc(d.merchant)}</p><p><b>R:</b> ${esc(d.recipient)}</p><p>${esc(d.recipientPhone)}</p></div>
    <div class="micro-money"><span>Fee ${money(d.deliveryFee)}</span><strong>COD ${money(d.cod)}</strong></div>
    <footer class="micro-code"><img class="barcode" src="${barcodeUrl(d.scanNo)}" alt="Barcode"><b>${esc(d.no)}</b>${d.no!==d.scanNo ? '<small style="display:block;font-size:6pt">Scan ref: '+esc(d.scanNo)+'</small>' : ""}</footer>
  </article>`;
}

// BRITIUM_WAYBILL_4X6_LAYOUT_V6
function render4x6(row: PrintRow, type: DocType) {
  const d = normalized(row, type);
  const locationLine = recipientLocation(row, type);

  return `<article class="be-label be-4x6">
    <header class="full-head">
      <div class="full-brand">
        ${brandMark()}
        <div class="full-brand-copy">
          <strong>BRITIUM EXPRESS</strong>
          <span>${type === "WAYBILL" ? "DELIVERY SERVICE" : esc(type)}</span>
          <small>Hotline: 09-897447744</small>
        </div>
      </div>
      <div class="full-code">
        <time>${esc(d.createdAt)}</time>
        <img class="qr" src="${qrUrl(d.scanNo)}" alt="QR code">
        <strong>${esc(d.no)}</strong>
      </div>
    </header>

    <section class="full-merchant">
      <span class="section-label">Merchant</span>
      <div class="section-copy">
        <strong>${esc(d.merchant)}</strong>
        <b>${esc(d.merchantPhone || "-")}</b>
        <p>${esc(d.merchantAddress || "-")}</p>
      </div>
    </section>

    <section class="full-recipient">
      <span class="section-label">Recipient</span>
      <div class="section-copy">
        <strong>${esc(d.recipient)}</strong>
        <b>${esc(d.recipientPhone || "-")}</b>
        <p>${esc(locationLine || "-")}</p>
      </div>
    </section>

    <section class="full-finance">
      <div class="finance-column">
        <p><span>CBM</span><b>${esc(d.cbm)}</b></p>
        <p><span>Weight (kg)</span><b>${esc(d.weight)}</b></p>
        <p><span>Service</span><b>${esc(d.service)}</b></p>
      </div>
      <div class="finance-column">
        <p><span>Item Price</span><b>${money(d.itemPrice)}</b></p>
        <p><span>Delivery Fee</span><b>${money(d.deliveryFee)}</b></p>
        <p><span>Prepaid</span><b>${money(d.prepaid)}</b></p>
      </div>
      <div class="cod-box">
        <small>COD</small>
        <strong>${money(d.cod)}</strong>
      </div>
    </section>

    <section class="full-remarks">
      <b>Remarks</b>
      <span>${esc(d.remarks || "-")}</span>
    </section>
  </article>`;
}

function renderStaticLabel(row: PrintRow, type: DocType, label: Label) {
  if (label === "4x3") return render4x3(row, type);
  if (label === "4x2") return render4x2(row, type);
  if (label === "2x3") return renderCompact(row, type);
  if (label === "2x1.5") return renderMicro(row, type);
  return render4x6(row, type);
}

function paperSize(paper: Paper) {
  if (paper === "A4") return { width: "210mm", height: "297mm", page: "A4 portrait" };
  if (paper === "A5") return { width: "148mm", height: "210mm", page: "A5 portrait" };
  return { width: "4in", height: "6in", page: "4in 6in" };
}

function sharedLabelCss() {
  return `
    * { box-sizing: border-box; }
    .be-label { width: 100%; height: 100%; overflow: hidden; border: .35mm solid #111; color: #050505; background: #fff; font-family: "Noto Sans Myanmar", "Pyidaungsu", "Myanmar Text", Arial, sans-serif; }
    .be-logo { display: inline-grid; flex: 0 0 auto; place-items: center; border-radius: 50%; background: #2a3f52; color: white; font-weight: 900; }
    .qr { display: block; object-fit: contain; }
    .barcode { display: block; width: 100%; object-fit: fill; }
    .money-row { display: flex; justify-content: space-between; gap: 5px; }
    .cod-box { border: .35mm solid #222; border-radius: 2mm; background: #d8d8d8; -webkit-print-color-adjust: exact; print-color-adjust: exact; }

    .be-4x3 { display: flex; flex-direction: column; padding: 2.2mm; font-size: 10pt; }
    .w43-head { height: 20%; display: grid; grid-template-columns: minmax(0,1fr) 34mm 14mm; gap: 2mm; align-items: center; border-bottom: .3mm solid #111; padding-bottom: 1.5mm; }
    .w43-brand { display: flex; align-items: center; gap: 2.5mm; min-width: 0; }
    .w43-brand .be-logo { width: 10mm; height: 10mm; font-size: 16pt; }
    .w43-brand strong { display: block; font-size: 13pt; line-height: 1; white-space: nowrap; }
    .w43-brand small { display: block; margin-top: 1mm; font-size: 8.5pt; }
    .w43-code { text-align: center; min-width: 0; }
    .w43-code .barcode { height: 8mm; }
    .w43-code b { display: block; margin-top: .5mm; font-size: 8.5pt; white-space: nowrap; }
    .w43-head .qr { width: 13mm; height: 13mm; }
    .w43-body { flex: 1; min-height: 0; display: grid; grid-template-columns: 61% 39%; padding-top: 2mm; }
    .w43-person { padding-right: 2.5mm; border-right: .3mm solid #111; overflow: hidden; }
    .w43-person p { margin: 0 0 1.4mm; line-height: 1.18; }
    .w43-person .recipient strong { font-size: 13.5pt; }
    .w43-person .phone { font-size: 9pt; }
    .w43-person .address { font-size: 9pt; line-height: 1.3; }
    .w43-money { display: flex; min-height: 0; flex-direction: column; padding-left: 2.5mm; gap: 1mm; }
    .w43-money .cod-box { margin-top: auto; min-height: 25mm; padding: 2mm; display: flex; flex-direction: column; justify-content: space-between; }
    .w43-money .cod-box strong { align-self: flex-end; font-size: 21pt; line-height: 1; }

    .be-4x2 { display: grid; grid-template-columns: 9mm minmax(0,1fr); font-size: 8.5pt; }
    .w42-side { display: flex; align-items: center; justify-content: center; border-right: .3mm solid #111; font-weight: 900; writing-mode: vertical-rl; transform: rotate(180deg); overflow: hidden; }
    .w42-destination { font-family: "Noto Sans Myanmar", "Pyidaungsu", Arial, sans-serif; font-size: 9pt; font-weight: 900; line-height: 1.05; letter-spacing: .1mm; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .w42-main { min-width: 0; display: flex; flex-direction: column; padding: 1.3mm 1.7mm; }
    .w42-head { height: 25%; display: grid; grid-template-columns: minmax(0,1fr) 30mm 12mm; gap: 1.5mm; align-items: start; border-bottom: .3mm solid #111; padding-bottom: 1mm; }
    .w42-brand { display: flex; gap: 1.2mm; min-width: 0; align-items: flex-start; }
    .w42-brand > b { font-size: 11pt; }
    .w42-brand .be-logo { width: 6mm; height: 6mm; font-size: 8pt; }
    .w42-brand strong { display: block; font-size: 8.5pt; line-height: 1.05; white-space: nowrap; }
    .w42-brand small { display: block; font-size: 6.8pt; line-height: 1.15; }
    .w42-code { text-align: center; }
    .w42-code .barcode { height: 6mm; }
    .w42-code b { display: block; font-size: 6.5pt; white-space: nowrap; }
    .w42-head .qr { width: 11mm; height: 11mm; }
    .w42-body { flex: 1; min-height: 0; display: grid; grid-template-columns: 5mm minmax(0,1.55fr) minmax(0,1fr); }
    .vertical-label { display: flex; align-items: flex-end; justify-content: center; padding-bottom: 1mm; font-size: 6.5pt; writing-mode: vertical-rl; transform: rotate(180deg); }
    .w42-person { padding: 1.2mm 2mm; border-right: .3mm solid #111; overflow: hidden; }
    .w42-person strong, .w42-person b { display: block; }
    .w42-person strong { font-size: 11pt; line-height: 1.05; }
    .w42-person p { margin: 1mm 0 0; font-size: 7.5pt; line-height: 1.25; }
    .w42-money { display: flex; flex-direction: column; gap: .5mm; padding: 1.2mm 0 0 2mm; min-width: 0; }
    .w42-money small { font-size: 6.5pt; }
    .w42-money .cod-box { margin-top: auto; padding: 1.2mm; text-align: right; }
    .w42-money .cod-box strong { font-size: 17pt; line-height: 1; }

    .be-compact { display: flex; flex-direction: column; padding: 1.4mm; font-size: 7.6pt; }
    .compact-head { height: 18%; display: flex; align-items: center; justify-content: space-between; border-bottom: .25mm solid #111; padding-bottom: .8mm; }
    .compact-brand { display: flex; align-items: center; gap: 1.2mm; }
    .compact-brand .be-logo { width: 6mm; height: 6mm; font-size: 8pt; }
    .compact-brand strong, .compact-brand span, .compact-brand small { display: block; line-height: 1.05; }
    .compact-brand strong { font-size: 7.5pt; }
    .compact-brand span, .compact-brand small { font-size: 6.2pt; }
    .compact-head .qr { width: 12mm; height: 12mm; }
    .compact-info { flex: 1; padding-top: 1.5mm; overflow: hidden; }
    .compact-info p { margin: 0 0 2mm; line-height: 1.2; }
    .compact-bottom { display: grid; grid-template-columns: minmax(0,1fr) 30mm; gap: 2mm; align-items: end; }
    .compact-bottom p { margin: 0 0 .8mm; }
    .compact-bottom .cod-box { min-height: 15mm; padding: 1mm; display: flex; flex-direction: column; justify-content: space-between; }
    .compact-bottom .cod-box strong { align-self: flex-end; font-size: 13pt; }
    .compact-footer { height: 13mm; border-top: .25mm solid #111; margin-top: 1.2mm; padding-top: 1mm; text-align: center; }
    .compact-footer .barcode { width: 28mm; height: 7mm; margin: 0 auto; }
    .compact-footer small { display: block; font-size: 5.5pt; }

    .be-micro { display: flex; flex-direction: column; padding: .8mm; font-size: 5.7pt; }
    .micro-head { height: 29%; display: flex; align-items: center; justify-content: space-between; border-bottom: .2mm solid #111; }
    .micro-head > div { display: flex; align-items: center; gap: .8mm; min-width: 0; }
    .micro-head .be-logo { width: 4.5mm; height: 4.5mm; font-size: 6pt; }
    .micro-head b { font-size: 5.9pt; white-space: nowrap; }
    .micro-head .qr { width: 9mm; height: 9mm; }
    .micro-person { flex: 1; min-height: 0; padding-top: .6mm; overflow: hidden; }
    .micro-person p { margin: 0 0 .35mm; line-height: 1.05; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .micro-money { display: flex; justify-content: space-between; gap: 1mm; border-top: .2mm solid #111; padding-top: .45mm; }
    .micro-money strong { font-size: 6.4pt; }
    .micro-code { height: 7mm; text-align: center; }
    .micro-code .barcode { width: 23mm; height: 4mm; margin: .4mm auto 0; }
    .micro-code b { display: block; font-size: 4.7pt; line-height: 1; }

    .be-4x6 { display: flex; flex-direction: column; padding: 3.2mm; font-size: 12pt; }
    .full-head { height: 25%; display: flex; align-items: flex-start; justify-content: space-between; border-bottom: .3mm solid #111; padding-bottom: 3mm; }
    .full-brand { display: flex; align-items: center; gap: 4mm; padding-top: 8mm; }
    .full-brand .be-logo { width: 14mm; height: 14mm; font-size: 22pt; }
    .full-brand strong, .full-brand span, .full-brand b { display: block; }
    .full-brand strong { font-size: 22pt; line-height: 1; }
    .full-brand span { margin-top: 1.5mm; font-size: 16pt; }
    .full-brand b { margin-top: 1.5mm; font-size: 12pt; }
    .full-code { width: 32mm; text-align: center; }
    .full-code time { display: block; white-space: nowrap; font-size: 10pt; transform: translateX(-8mm); }
    .full-code .qr { width: 27mm; height: 27mm; margin: 2mm auto; }
    .full-code strong { display: block; font-size: 10pt; white-space: nowrap; }
    .full-merchant, .full-recipient { display: grid; grid-template-columns: 31mm minmax(0,1fr); border-bottom: .3mm solid #111; padding: 6mm 1mm; }
    .full-merchant { min-height: 29mm; }
    .full-recipient { min-height: 55mm; }
    .full-merchant p, .full-recipient p { margin: 2mm 0 0; line-height: 1.35; }
    .full-recipient strong, .full-recipient b { display: block; }
    .full-recipient strong { font-size: 21pt; }
    .full-recipient b { margin-top: 4mm; font-size: 15pt; }
    .full-finance { min-height: 48mm; display: grid; grid-template-columns: 25% 37% 38%; border-bottom: .3mm solid #111; padding: 4mm 0; }
    .full-finance > div { padding-right: 4mm; }
    .full-finance > div + div { border-left: .3mm solid #111; padding-left: 4mm; }
    .full-finance p { margin: 0 0 4mm; }
    .full-finance p b { display: block; margin-top: 1mm; font-size: 13pt; }
    .full-finance .cod-box { align-self: center; min-height: 35mm; margin-left: 4mm; padding: 3mm; display: flex; flex-direction: column; justify-content: space-between; }
    .full-finance .cod-box strong { align-self: flex-end; font-size: 24pt; }
    .full-remarks { flex: 1; padding-top: 4mm; }
    .full-remarks span { margin-left: 3mm; }
    .address-remarks, .full-remarks span { white-space: pre-line; overflow-wrap: anywhere; }
  
    /* BRITIUM_WAYBILL_4X6_LAYOUT_V6: exact 4in x 6in thermal layout */
    .be-4x6 {
      width: 101.6mm;
      height: 152.4mm;
      display: grid;
      grid-template-rows: 29mm 24mm 39mm 32mm minmax(0, 1fr);
      padding: 3.2mm;
      font-size: 8.4pt;
      line-height: 1.2;
      overflow: hidden;
    }
    .be-4x6 p, .be-4x6 time { margin: 0; }
    .be-4x6 .full-head {
      min-width: 0;
      display: grid;
      grid-template-columns: minmax(0, 1fr) 29mm;
      gap: 2.4mm;
      align-items: center;
      border-bottom: .35mm solid #111;
      padding-bottom: 2mm;
      overflow: hidden;
    }
    .be-4x6 .full-brand { min-width: 0; display: flex; align-items: center; gap: 2.3mm; }
    .be-4x6 .full-brand .be-logo { width: 12mm; height: 12mm; font-size: 15pt; }
    .be-4x6 .full-brand-copy { min-width: 0; }
    .be-4x6 .full-brand-copy strong,
    .be-4x6 .full-brand-copy span,
    .be-4x6 .full-brand-copy small { display: block; max-width: 100%; overflow: hidden; }
    .be-4x6 .full-brand-copy strong { font-size: 14pt; line-height: 1.02; letter-spacing: .2mm; }
    .be-4x6 .full-brand-copy span { margin-top: 1mm; font-size: 9.5pt; font-weight: 800; }
    .be-4x6 .full-brand-copy small { margin-top: .8mm; font-size: 7.2pt; white-space: nowrap; }
    .be-4x6 .full-code { min-width: 0; display: grid; justify-items: center; align-content: center; }
    .be-4x6 .full-code time { width: 100%; overflow: hidden; text-align: center; font-size: 6.2pt; white-space: nowrap; }
    .be-4x6 .full-code .qr { width: 18mm; height: 18mm; margin: .5mm 0; }
    .be-4x6 .full-code strong { width: 100%; overflow: hidden; text-align: center; font-size: 7.2pt; white-space: nowrap; }
    .be-4x6 .full-merchant,
    .be-4x6 .full-recipient {
      min-width: 0;
      display: grid;
      grid-template-columns: 20mm minmax(0, 1fr);
      gap: 2mm;
      padding: 2.4mm 0;
      border-bottom: .35mm solid #111;
      overflow: hidden;
    }
    .be-4x6 .section-label { padding-top: .4mm; font-size: 8pt; font-weight: 900; }
    .be-4x6 .section-copy { min-width: 0; overflow: hidden; }
    .be-4x6 .section-copy strong { display: block; font-size: 12.5pt; line-height: 1.18; overflow-wrap: anywhere; }
    .be-4x6 .section-copy b { display: block; margin-top: 1.2mm; font-size: 9.5pt; }
    .be-4x6 .section-copy p {
      margin-top: 1.2mm;
      font-size: 8pt;
      line-height: 1.32;
      overflow-wrap: anywhere;
      word-break: break-word;
      display: -webkit-box;
      -webkit-box-orient: vertical;
      -webkit-line-clamp: 3;
      overflow: hidden;
    }
    .be-4x6 .full-finance {
      min-width: 0;
      display: grid;
      grid-template-columns: minmax(0, .86fr) minmax(0, 1.08fr) 30mm;
      align-items: stretch;
      border-bottom: .35mm solid #111;
      overflow: hidden;
    }
    .be-4x6 .finance-column { min-width: 0; padding: 2.3mm 2mm 1.8mm 0; }
    .be-4x6 .finance-column + .finance-column { padding-left: 2mm; border-left: .3mm solid #111; }
    .be-4x6 .finance-column p { margin-bottom: 1.5mm; }
    .be-4x6 .finance-column span,
    .be-4x6 .finance-column b { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .be-4x6 .finance-column span { font-size: 6.8pt; font-weight: 700; }
    .be-4x6 .finance-column b { margin-top: .5mm; font-size: 9pt; }
    .be-4x6 .full-finance .cod-box {
      min-width: 0;
      margin: 2.2mm 0 2.2mm 2mm;
      padding: 2mm;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      overflow: hidden;
    }
    .be-4x6 .full-finance .cod-box small { font-size: 7pt; font-weight: 900; }
    .be-4x6 .full-finance .cod-box strong { align-self: flex-end; max-width: 100%; font-size: 14pt; line-height: 1; overflow: hidden; text-overflow: ellipsis; }
    .be-4x6 .full-remarks {
      min-width: 0;
      display: grid;
      grid-template-columns: 18mm minmax(0, 1fr);
      gap: 2mm;
      padding-top: 2mm;
      overflow: hidden;
      font-size: 7.2pt;
      line-height: 1.25;
    }
    .be-4x6 .full-remarks span { overflow-wrap: anywhere; word-break: break-word; overflow: hidden; }
`;
}

export default function BritiumUnifiedPrintStudioV33() {
  const {profile}=useAuth();
  const branchMode=normalizeRole(profile?.role)==='branch-manager';
  const branchCode=String(profile?.branch_code||'').toUpperCase();
  async function branchSnapshot(pickup: string|null=null) {
    const {data,error}=await (supabase as any).rpc('be_branch_waybill_snapshot_v1',{p_branch:branchCode||null,p_pickup:pickup,p_limit:500});
    if(error)throw error;if(!data?.ok)throw Error('Branch print queue unavailable.');return data;
  }
  const [pdfBusy,setPdfBusy]=useState(false);
  const pdfOperation=useRef(false);
  const [reprintReason,setReprintReason]=useState("");
  const [printAudit,setPrintAudit]=useState<any>({requests:[],logs:[],can_approve:false,can_reprint:false,native_superadmin_required:true});
  async function refreshPrintAudit() {
    if(branchMode){setPrintAudit(await branchSnapshot());return;}
    const {data,error}=await (supabase as any).rpc("be_waybill_reprint_status_v2");
    if(error) throw error;
    setPrintAudit(data);
  }
  async function requestReprint() {
    if(pdfOperation.current || !selectedRows.length || !reprintReason.trim()) return;
    pdfOperation.current=true;setPdfBusy(true);
    try {
      const ids=[...new Set(selectedRows.map(row=>docNo(row,"WAYBILL")))];
      const {data,error}=await (supabase as any).rpc("be_waybill_print_release_v2",{
        p_way_ids:ids,p_request_only:true,p_reason:reprintReason.trim()
      });
      if(error) throw error;
      setMessage(`${ids.length} selected waybill(s): reprint requests submitted. Review Reprint permission & history below. Superadmin can approve selected pending requests together.`);
      await refreshPrintAudit();
    } catch(error:any){setMessage(error.message||"Reprint request failed.");}
    finally {pdfOperation.current=false;setPdfBusy(false);}
  }
  async function approveSelectedReprints() {
    if (pdfOperation.current || !printAudit.can_approve || !selectedRows.length) return;
    pdfOperation.current=true; setPdfBusy(true);
    let approved=0; let failed=0;
    try {
      const ids=[...new Set(selectedRows.map(row=>docNo(row,"WAYBILL")))];
      const {data,error}=await (supabase as any).rpc("be_waybill_reprint_status_v2",{p_way_ids:ids});
      if(error) throw error;
      setPrintAudit(data);
      if(!data?.can_approve) throw new Error("Superadmin permission is required.");
      const pending=(data.requests||[]).filter((r:any)=>ids.includes(r.document_no) && r.approval_status==="PENDING" && !r.consumed_at);
      if(!pending.length){setMessage("No pending reprint requests for the selected waybills. Refresh history to check approvals.");return;}
      const requesters=[...new Set(pending.map((r:any)=>r.requested_by))].join(", ");
      if(!window.confirm("Approve "+pending.length+" pending reprint request(s) for the selected waybill numbers? Requester(s): "+requesters+". Each recorded reason is listed in Reprint permission & history. Each approval permits one release. This does not print yet.")) return;
      for(let i=0;i<pending.length;i+=4){
        const results=await Promise.allSettled(pending.slice(i,i+4).map(async(r:any)=>{
          const {error}=await (supabase as any).rpc("be_waybill_reprint_decide_v2",{p_request_id:r.id,p_decision:"APPROVED",p_note:"Superadmin confirmed selected reprints in Waybill Studio"});
          if(error) throw error;
        }));
        approved+=results.filter(r=>r.status==="fulfilled").length;
        failed+=results.filter(r=>r.status==="rejected").length;
        setMessage("Approving selected reprints: "+Math.min(i+4,pending.length)+"/"+pending.length+" processed; "+approved+" approved; "+failed+" failed.");
      }
      await refreshPrintAudit();
      setMessage(approved+" reprint(s) approved; "+failed+" failed. Keep the 3-up layout and click Print / Save PDF. Only approved releases will print.");
    } catch(error:any){setMessage(error.message||"Approval confirmation unavailable. Refresh history before retrying.");}
    finally{pdfOperation.current=false;setPdfBusy(false);}
  }

  async function decideReprint(request:any,decision:"APPROVED"|"REJECTED") {
    if(pdfOperation.current) return;
    if(!window.confirm(decision+" one reprint for "+request.document_no+" requested by "+request.requested_by+"? Reason: "+request.request_reason)) return;
    pdfOperation.current=true;setPdfBusy(true);
    try {
      const {error}=await (supabase as any).rpc("be_waybill_reprint_decide_v2",{
        p_request_id:request.id,p_decision:decision,p_note:"Decision confirmed in Waybill Studio"
      });
      if(error) throw error;
      await refreshPrintAudit();
      setMessage(request.document_no+": "+decision+". Approval permits one release for the requester.");
    } catch(error:any){setMessage(error.message||"Decision failed.");}
    finally {pdfOperation.current=false;setPdfBusy(false);}
  }
  const [docType, setDocType] = useState<DocType>("WAYBILL");
  const [paper, setPaper] = useState<Paper>("4x6");
  const [label, setLabel] = useState<Label>("4x6");
  const [printerProfile, setPrinterProfile] = useState<PrinterProfile>("NIPPON_RP400H_100X150");
  const [rows, setRows] = useState<PrintRow[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [message, setMessage] = useState("Waybill Print Studio is ready.");
  const [loading, setLoading] = useState(false);
  const [activePickupId, setActivePickupId] = useState(() => readWaybillPickupContext());

  // Physical 100 × 150 mm RP-400H stock is slightly smaller than true 4 × 6 inch stock.
  // Keep both formats available and never distort labels with browser print scaling.
  const isRp400h = printerProfile === "NIPPON_RP400H_100X150";
  const layout = useMemo<Layout>(() => isRp400h
    ? { columns: 1, rows: 1, perSheet: 1, labelWidth: "100mm", labelHeight: "150mm",
        description: "RP-400H: exact 100 × 150 mm portrait; one waybill per physical label." }
    : layoutFor(paper, label), [paper, label, isRp400h]);
  const page = isRp400h
    ? { width: "100mm", height: "150mm", page: "100mm 150mm" }
    : paperSize(paper);

  async function loadRows(preferredPickupId = "") {
    setLoading(true);
    try {
      const contextPickupId = branchMode ? preferredPickupId : preferredPickupId || readWaybillPickupContext() || activePickupId;
      const data = branchMode ? (await branchSnapshot(contextPickupId||null)).rows : contextPickupId
        ? await waybillStudioSnapshotPickupV121(contextPickupId, 5000)
        : await waybillStudioSnapshotV125(500);
      const allRows = Array.isArray(data) ? data : [];
      const scopedRows = contextPickupId ? allRows.filter((row: PrintRow) => text(row, "pickup_id") === contextPickupId) : [];
      const next = contextPickupId ? scopedRows : allRows;
      const resolvedPickupId = contextPickupId || text(next[0] || {}, "pickup_id");
      setActivePickupId(resolvedPickupId || "");
      setRows(next);
      setSelected(next.map((row: PrintRow) => docNo(row, docType)));
      setMessage(`${next.length} live Data Entry-authoritative print row(s) loaded${resolvedPickupId ? ` for pickup ${resolvedPickupId}` : ""}. ${WAYBILL_DATA_ENTRY_LIVE_BUILD} · ${WAYBILL_TOWNSHIP_PRINT_BUILD}`);
    } catch (error) {
      setRows([]); setSelected([]);
      setMessage(error instanceof Error ? `Live waybill data unavailable: ${error.message}` : "Live waybill data unavailable.");
    } finally { setLoading(false); }
  }

  useEffect(() => {
    void loadRows();
    void refreshPrintAudit().catch(()=>{});
    const onWaybillCreated = (event: Event) => {
      const detail = (event as CustomEvent)?.detail || {};
      const pickupId = String(detail?.pickupId || detail?.pickup_id || "").trim();
      if (pickupId) setActivePickupId(pickupId);
      void loadRows(pickupId);
    };
    window.addEventListener("britium:waybill-created", onWaybillCreated as EventListener);
    return () => window.removeEventListener("britium:waybill-created", onWaybillCreated as EventListener);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function guardedPrint(targetRows: PrintRow[]) {
    if(docType==="WAYBILL") return savePdf(targetRows);
    if(branchMode) throw new Error('Branch printing is limited to waybills.');
    if (!targetRows.length) {
      alert("Select at least one print row.");
      return;
    }

    const allowed: PrintRow[] = [];
    const blocked: string[] = [];
    const needReason: PrintRow[] = [];

    for (const row of targetRows) {
      const documentNo = docNo(row, docType);
      const result = await authorizePrintV33({ documentType: docType, documentNo, paperSize: paper, labelSize: label });
      if (result?.allowed) allowed.push(row);
      else if (result?.reason_required) needReason.push(row);
      else blocked.push(`${documentNo}: ${result?.message || "blocked"}`);
    }

    if (needReason.length) {
      const reason = window.prompt(`${needReason.length} ${docType}(s) were printed before. Enter a reprint reason for Super Admin approval:`, "");
      if (reason?.trim()) {
        for (const row of needReason) {
          const documentNo = docNo(row, docType);
          const result = await authorizePrintV33({ documentType: docType, documentNo, reason: reason.trim(), paperSize: paper, labelSize: label });
          blocked.push(`${documentNo}: ${result?.message || "reprint approval requested"}`);
        }
      } else {
        needReason.forEach((row) => blocked.push(`${docNo(row, docType)}: reprint cancelled`));
      }
    }

    if (allowed.length) await printRows(allowed);
    if (blocked.length) alert(["Print control:", "", ...blocked].join("\n"));
  }

  async function savePdf(targetRows: PrintRow[]) {
    if(pdfOperation.current || !targetRows.length || docType!=="WAYBILL") return;
    const win=window.open("", "_blank", "width=1100,height=820");
    if(!win){setMessage("Allow pop-ups for this site, then try Print / Save PDF again.");return;}
    win.stop();
    win.document.body.textContent = "Authorizing selected waybills…";
    pdfOperation.current=true;setPdfBusy(true);
    try {
      const uniqueRows=[...new Map(targetRows.map(row=>[docNo(row,"WAYBILL"),row])).values()];
      win.document.body.textContent = "Preparing barcodes and QR codes locally…";
      await prepareWaybillCodes(uniqueRows.map(row=>normalized(row,"WAYBILL").scanNo));
      if(win.closed) throw new Error("Print window closed before authorization. No new release was requested.");
      const {data,error}=await (supabase as any).rpc("be_waybill_print_release_v2",{
        p_way_ids:uniqueRows.map(row=>docNo(row,"WAYBILL")),p_paper_size:paper,p_label_size:label
      });
      if(error) throw error;
      const releases=Array.isArray(data?.releases)?data.releases:[];
      const blockedRows=Array.isArray(data?.blocked)?data.blocked:[];
      if(releases.length===0){
        const reasons=blockedRows.map((entry:any)=>[entry?.waybill_no,entry?.message].filter(Boolean).join(": ")).filter(Boolean);
        throw new Error(reasons.length
          ? "No waybill was released. "+reasons.slice(0,5).join(" | ")+(reasons.length>5?" | See reprint history for remaining blocked waybills.":"")
          : "No waybill was released. Confirm the waybill was generated with validated saved financial details, then refresh live rows.");
      }
      const releasedRows=uniqueRows.filter(row=>releases.some((r:any)=>r.waybill_no===docNo(row,"WAYBILL")));
      if(releasedRows.length!==releases.length) throw new Error("Print release response mismatch. Check print history before retrying.");
      if(releasedRows.length) {
        if(win.closed) throw new Error("Print window closed after authorization. Request a reprint with the reason before retrying.");
        await printRows(releasedRows,win);
      } else win.close();
      setMessage(releasedRows.length+" waybill(s) released; "+(data.blocked?.length||0)+" blocked pending approval. Use Print / Save PDF in the preview window. A cancelled/failed print still requires a reason and new approval to retry.");
      await refreshPrintAudit().catch(() => { /* The authorized preview remains usable if history refresh fails. */ });
    } catch(error:any) {
      const message = error?.message || "Print confirmation unavailable. Check print history before retrying.";
      if (!win.closed) win.document.body.textContent = message;
      setMessage(message);
    }
    finally {pdfOperation.current=false;setPdfBusy(false);}
  }

  async function printRows(targetRows: PrintRow[], preparedWindow?: Window) {
    const html = buildPrintHtml(targetRows);
    const win = preparedWindow || window.open("", "_blank", "width=1100,height=820");
    if (!win) {
      throw new Error("The browser blocked the print window. Allow pop-ups for Britium Express.");
    }
    if (!preparedWindow) win.stop();
    await renderAuthorizedPrint(win, html, targetRows.length);
  }

  function printNipponTestLabel() {
    // Browser-only test: never calls the audited waybill-release endpoint,
    // never prints a real Way ID, and cannot be mistaken for a shipment.
    const win=window.open("", "_blank", "width=600,height=760");
    if(!win){
      setMessage("The browser blocked the printer test. Allow pop-ups for Britium Express and try again.");
      return;
    }
    const testMedia = isRp400h ? "100mm 150mm" : page.page;
    const testSize = isRp400h ? "100 × 150 mm" : page.width + " × " + page.height;
    const html=`<!doctype html><html><head><title>BRITIUM TEST LABEL — NOT A WAYBILL</title>
      <style>@page{size:${testMedia};margin:0}html,body{margin:0;padding:0;background:#fff}
      .test{width:${page.width};height:${page.height};box-sizing:border-box;border:1mm dashed #000;
        font:15px Arial,sans-serif;display:flex;flex-direction:column;align-items:center;
        justify-content:center;text-align:center;padding:6mm;gap:8mm}
      .test strong{font-size:24px}.test p{margin:0}
      @media screen{.test{margin:16px auto}button{margin:12px;padding:12px}}
      @media print{button{display:none}}</style></head><body>
      <div class="test"><strong>NIPPON RP-400H</strong><strong>PRINT TEST ONLY</strong>
      <p>${testSize} — portrait</p><p>NO WAYBILL / NO PARCEL / NO COD</p>
      <p>Select installed RP-400H printer, matching label stock, 100% scale and no margins.</p></div>
      <button onclick="window.print()">PRINT TEST LABEL</button>
      </body></html>`;
    win.document.open();win.document.write(html);win.document.close();win.focus();
    setMessage("RP-400H calibration label opened. It creates no waybill and consumes no print release. Select your installed RP-400H and the physical label size in the print dialog.");
  }

  function buildPrintHtml(targetRows: PrintRow[]) {
    const chunks: PrintRow[][] = [];
    for (let index = 0; index < targetRows.length; index += layout.perSheet) {
      chunks.push(targetRows.slice(index, index + layout.perSheet));
    }

    const sheets = chunks
      .map(
        (chunk) =>
          `<section class="sheet paper-${paper}" style="--cols:${layout.columns};--rows:${layout.rows};--label-w:${layout.labelWidth};--label-h:${layout.labelHeight};">${chunk
            .map((row) => `<div class="slot">${renderStaticLabel(row, docType, label)}</div>`)
            .join("")}</section>`,
      )
      .join("");

    return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Britium ${docType} Print</title><style>
      @page { size: ${page.page}; margin: 0; }
      html, body { margin: 0; padding: 0; background: white; }
      .sheet { width: ${page.width}; height: ${page.height}; page-break-after: always; overflow: hidden; display: grid; grid-template-columns: repeat(var(--cols), var(--label-w)); grid-auto-rows: var(--label-h); justify-content: center; align-content: center; background: white; }
      .sheet:last-child { page-break-after: auto; }
      .slot { width: var(--label-w); height: var(--label-h); overflow: hidden; }
      ${sharedLabelCss()}
    </style></head><body>${sheets}</body></html>`;
  }

  const visibleRows = rows;
  const selectedRows = visibleRows.filter((row) => selected.includes(docNo(row, docType)));
  const previewRows = visibleRows.slice(0, layout.perSheet);
  const previewScale = paper === "A4" ? 0.68 : paper === "A5" ? 0.8 : 1;
  const previewHeight = paper === "A4" ? 1123 * previewScale : paper === "A5" ? 794 * previewScale : 576;

  return (
    <main className="min-h-screen overflow-x-hidden bg-[#061525] p-3 text-slate-100 md:p-5">
      <style>{sharedLabelCss()+'@media print { main { display:none !important; } }'}</style>
      <div className="mx-auto max-w-[1600px] space-y-4">
        <section className="rounded-3xl border border-sky-900 bg-[#0b2940] p-4 shadow-2xl md:p-5">
          <div className="inline-flex rounded-xl border-b-4 border-amber-700 bg-amber-400 px-4 py-2 text-xs font-black uppercase tracking-[0.24em] text-slate-950">
            Waybill Print Studio
          </div>
          <h1 className="mt-3 text-2xl font-black md:text-3xl">Exact multi-size Waybill printing</h1>
          {branchMode&&<p className="mt-2 text-amber-200">{branchCode} branch: saved, financially valid waybills in branch custody only. First release is audited; a cancelled or failed print requires native Superadmin reprint approval. Showing up to 500 rows.</p>}
          <p className="mt-1 max-w-4xl text-sm leading-6 text-sky-200">
            Select the document paper and label layout. The 4 × 6 thermal combinations follow the four supplied reference designs, while A5 and A4 arrange the same labels at their physical print dimensions. The Nippon POS profile sets the layout only; the actual installed printer must be selected in your browser print dialog.
          </p>

          <div className="mt-4 grid gap-3 xl:grid-cols-[180px_240px_270px_300px_1fr]">
            <label className="text-xs font-black uppercase tracking-wider text-sky-200">
              Document type
              <select
                value={docType}
                disabled={branchMode}
                onChange={(event) => {
                  setDocType(event.target.value as DocType);
                  setSelected([]);
                }}
                className="mt-1 h-11 w-full rounded-xl border border-sky-800 bg-slate-950 px-3 text-sm font-bold text-white outline-none focus:border-amber-400"
              >
                <option value="WAYBILL">WAYBILL</option>
                <option value="INVOICE">INVOICE</option>
                <option value="DOCUMENT">DOCUMENT</option>
              </select>
            </label>

            <label className="text-xs font-black uppercase tracking-wider text-sky-200">
              Paper size
              <select
                value={paper}
                disabled={isRp400h}
                onChange={(event) => setPaper(event.target.value as Paper)}
                className="mt-1 h-11 w-full rounded-xl border border-sky-800 bg-slate-950 px-3 text-sm font-bold text-white outline-none focus:border-amber-400"
              >
                {(Object.keys(PAPER_LABELS) as Paper[]).map((key) => (
                  <option key={key} value={key}>{isRp400h && key==="4x6" ? "RP-400H — 100 × 150 mm" : PAPER_LABELS[key]}</option>
                ))}
              </select>
            </label>

            <label className="text-xs font-black uppercase tracking-wider text-sky-200">
              Printer profile
              <select
                value={printerProfile}
                onChange={(event) => {
                  const profile=event.target.value as PrinterProfile;
                  setPrinterProfile(profile);
                  if(profile==="NIPPON_POS_4X6" || profile==="NIPPON_RP400H_100X150"){setPaper("4x6");setLabel("4x6");}
                }}
                className="mt-1 h-11 w-full rounded-xl border border-sky-800 bg-slate-950 px-3 text-sm font-bold text-white outline-none focus:border-amber-400"
              >
                <option value="NIPPON_RP400H_100X150">NIPPON RP-400H — 100 × 150 mm</option>
                <option value="NIPPON_POS_4X6">NIPPON POS — true 4 × 6 in (101.6 × 152.4 mm)</option>
                <option value="BROWSER_DEFAULT">Other installed printer</option>
              </select>
            </label>

            <label className="text-xs font-black uppercase tracking-wider text-sky-200">
              Waybill layout
              <select
                value={label}
                disabled={isRp400h}
                onChange={(event) => setLabel(event.target.value as Label)}
                className="mt-1 h-11 w-full rounded-xl border border-sky-800 bg-slate-950 px-3 text-sm font-bold text-white outline-none focus:border-amber-400"
              >
                {(Object.keys(LABEL_LABELS) as Label[]).map((key) => (
                  <option key={key} value={key}>{isRp400h && key==="4x6" ? "RP-400H — one 100 × 150 mm waybill" : LABEL_LABELS[key]}</option>
                ))}
              </select>
            </label>

            <div className="flex flex-wrap items-end gap-2">
              <Button tone="blue" disabled={loading} onClick={() => void loadRows()}>{loading ? "Loading…" : "Refresh live rows"}</Button>
              <Button tone="green" disabled={!visibleRows.length} onClick={() => setSelected(visibleRows.map((row) => docNo(row, docType)))}>Select all</Button>
              <Button tone="dark" onClick={() => setSelected([])}>Clear</Button>
              <Button tone="blue" disabled={pdfBusy} onClick={printNipponTestLabel}>Test RP-400H (no waybill)</Button>
              {printAudit.can_approve && <Button tone="green" disabled={pdfBusy || docType!=="WAYBILL" || !selectedRows.length} onClick={()=>void approveSelectedReprints()}>Approve selected reprints</Button>}
              <Button tone="gold" disabled={pdfBusy || docType!=="WAYBILL" || !selectedRows.length} onClick={() => void savePdf(selectedRows)}>{pdfBusy?"Preparing PDF…":"Print / Save PDF"}</Button>
              <Button tone="gold" disabled={pdfBusy || !selectedRows.length} onClick={() => void guardedPrint(selectedRows)}>Print selected</Button>
              <Button tone="gold" disabled={pdfBusy || !visibleRows.length} onClick={() => void guardedPrint(visibleRows)}>Print all</Button>
            </div>
          </div>

          {isRp400h ? <p className="mt-3 rounded-xl border border-emerald-700/50 bg-emerald-400/10 px-3 py-2 text-sm font-bold text-emerald-200">NIPPON RP-400H: exact 100 × 150 mm media, portrait, 1 label/sheet, 100% scale, margins None, headers/footers Off. Install the RP400H driver and select the physical printer in the Windows print dialog. This website cannot automatically select a USB printer. If your actual sticker roll is 101.6 × 152.4 mm, choose the true 4 × 6 in profile instead. <a className="underline" href="https://www.rongtatech.com/driver-download/2/" target="_blank" rel="noopener noreferrer">RP400H-compatible Windows driver</a>.</p> : null}
          {printerProfile==="NIPPON_POS_4X6" ? <p className="mt-3 rounded-xl border border-emerald-700/50 bg-emerald-400/10 px-3 py-2 text-sm font-bold text-emerald-200">NIPPON POS setup: use true 4 × 6 in (101.6 × 152.4 mm) stock, portrait, 100% scale, margins None, headers/footers Off. Select the installed printer in the browser dialog. For 100 × 150 mm labels choose the RP-400H profile.</p> : null}

          <div className="mt-4 grid gap-2 text-sm md:grid-cols-4">
            <div className="rounded-xl border border-sky-900 bg-slate-950/60 p-3"><b className="text-amber-300">Paper:</b> {isRp400h ? "100 × 150 mm RP-400H" : PAPER_LABELS[paper]}</div>
            <div className="rounded-xl border border-sky-900 bg-slate-950/60 p-3"><b className="text-amber-300">Per sheet:</b> {layout.perSheet} ({layout.columns} × {layout.rows})</div>
            <div className="rounded-xl border border-sky-900 bg-slate-950/60 p-3"><b className="text-amber-300">Selected:</b> {selected.length}</div>
            <div className="rounded-xl border border-sky-900 bg-slate-950/60 p-3"><b className="text-amber-300">Pickup:</b> {activePickupId || "All live rows"}</div>
          </div>
          <p className="mt-3 rounded-xl border border-amber-700/50 bg-amber-400/10 px-3 py-2 text-sm font-bold text-amber-200">{message.length > 800 ? message.slice(0,800)+"… See the approval table below." : message} {layout.description}</p>
        </section>

        {docType==="WAYBILL" && printAudit.can_reprint && <section className="rounded-3xl border border-sky-900 bg-[#0b2940] p-4">
          <h2 className="text-lg font-bold text-amber-300">Superadmin reprint control &amp; history</h2>
          <p>Reprint is restricted to a native Superadmin account. Delegated operational Superadmin authority does not grant reprint permission.</p>
          <label className="block mt-3">Reason for reprinting selected waybill numbers
            <textarea value={reprintReason} onChange={e=>setReprintReason(e.target.value)} maxLength={2000} className="block w-full rounded bg-slate-950 p-3" placeholder="For example: printer jam damaged the label" />
          </label>
          <div className="flex gap-2 mt-2">
            <Button disabled={pdfBusy || !selectedRows.length || !reprintReason.trim()} onClick={()=>void requestReprint()}>Create Superadmin reprint release ({selectedRows.length})</Button>
            <Button disabled={pdfBusy} onClick={()=>void refreshPrintAudit().catch(e=>setMessage(e.message))}>Refresh reprint history</Button>
          </div>
          <div className="max-h-80 overflow-auto mt-3">
            <table className="w-full text-sm"><thead><tr><th>Waybill</th><th>Requester / time</th><th>Reason</th><th>Decision / approver</th><th>Use</th></tr></thead>
            <tbody>{printAudit.requests.map((r:any)=><tr key={r.id} className="border-t border-sky-900">
              <td className="p-2">{r.document_no}</td><td>{r.requested_by}<br/>{r.created_at}</td><td>{r.request_reason}</td>
              <td>{r.approval_status}<br/>{r.approved_by} {r.approved_at}
                {printAudit.can_approve && r.approval_status==="PENDING" && <div>
                  <Button disabled={pdfBusy} onClick={()=>void decideReprint(r,"APPROVED")}>Approve one reprint</Button>
                  <Button disabled={pdfBusy} onClick={()=>void decideReprint(r,"REJECTED")}>Reject</Button>
                </div>}
              </td><td>{r.consumed_at?("Used by "+r.consumed_by+" at "+r.consumed_at):"Not used"}</td>
            </tr>)}</tbody></table>
          </div>
          <details className="mt-3"><summary>Print release history (latest 500)</summary>
            <div className="max-h-64 overflow-auto"><table className="w-full text-sm"><thead><tr><th>Waybill</th><th>Release #</th><th>Released by / time</th><th>Approved by</th><th>Reason</th></tr></thead>
            <tbody>{printAudit.logs.map((l:any)=><tr key={l.id}><td>{l.document_no}</td><td>{l.print_count}</td><td>{l.printed_by} / {l.created_at}</td><td>{l.approved_by||"First release"}</td><td>{l.reason}</td></tr>)}</tbody></table></div>
          </details>
        </section>}

        {docType==="WAYBILL" && !printAudit.can_reprint && <section className="rounded-3xl border border-sky-900 bg-[#0b2940] p-4">
          <h2 className="text-lg font-bold text-sky-200">Reprint access</h2>
          <p className="mt-1 text-sm text-slate-300">First print remains available under your normal print permission. Reprinting an already released waybill is restricted to native Superadmin accounts only.</p>
        </section>}
        <section className="grid min-h-0 gap-4 xl:grid-cols-[330px_minmax(0,1fr)]">
          <aside className="min-h-0 rounded-3xl border border-sky-900 bg-[#0b2940] p-4">
            <h2 className="mb-3 rounded-xl border-b-4 border-amber-700 bg-amber-400 px-3 py-2 font-black text-slate-950">Print rows</h2>
            <div className="max-h-[72vh] space-y-2 overflow-auto pr-1">
              {visibleRows.map((row, index) => {
                const no = docNo(row, docType);
                return (
                  <label key={`${no}-${index}`} className="flex cursor-pointer items-center gap-3 rounded-2xl border border-sky-900 bg-slate-950 p-3 hover:border-amber-400">
                    <input
                      type="checkbox"
                      checked={selected.includes(no)}
                      onChange={(event) =>
                        setSelected((current) =>
                          event.target.checked ? [...new Set([...current, no])] : current.filter((value) => value !== no),
                        )
                      }
                    />
                    <span className="min-w-0">
                      <b className="block truncate text-amber-300">{no}</b>
                      <small className="block truncate text-sky-100">{text(row, "recipient_name", "receiver_name") || "-"} · {waybillTownshipOnly(row) || "မြို့နယ်မသတ်မှတ်ရသေး"}</small>
                    </span>
                  </label>
                );
              })}
              {!visibleRows.length ? (
                <div className="rounded-2xl border border-dashed border-sky-800 bg-slate-950/60 p-5 text-center text-sm text-sky-200">
                  No live waybill rows are available. Click Refresh live rows after completing Data Entry registration.
                </div>
              ) : null}
            </div>
          </aside>

          <section className="min-w-0 rounded-3xl border border-sky-900 bg-[#0b2940] p-3 md:p-4">
            <h2 className="mb-3 rounded-xl border-b-4 border-amber-700 bg-amber-400 px-3 py-2 font-black text-slate-950">Live print preview</h2>
            <div className="overflow-auto rounded-2xl bg-slate-950 p-3 md:p-6">
              <div className="mx-auto flex justify-center" style={{ minHeight: previewHeight }}>
                {previewRows.length ? <div
                  className="sheet bg-white text-black shadow-2xl"
                  style={
                    {
                      width: page.width,
                      height: page.height,
                      display: "grid",
                      gridTemplateColumns: `repeat(${layout.columns}, ${layout.labelWidth})`,
                      gridAutoRows: layout.labelHeight,
                      justifyContent: "center",
                      alignContent: "center",
                      overflow: "hidden",
                      transform: `scale(${previewScale})`,
                      transformOrigin: "top center",
                    } as React.CSSProperties
                  }
                >
                  {previewRows.map((row, index) => (
                    <div
                      key={`${docNo(row, docType)}-${index}`}
                      style={{ width: layout.labelWidth, height: layout.labelHeight, overflow: "hidden" }}
                      dangerouslySetInnerHTML={{ __html: renderStaticLabel(row, docType, label) }}
                    />
                  ))}
                </div> : (
                  <div className="flex min-h-[260px] w-full items-center justify-center rounded-xl border border-dashed border-sky-800 bg-slate-900/70 px-6 text-center text-sm text-sky-200">
                    Live preview will appear after an authenticated waybill row is loaded.
                  </div>
                )}
              </div>
            </div>
          </section>
        </section>
      </div>
    </main>
  );
}
