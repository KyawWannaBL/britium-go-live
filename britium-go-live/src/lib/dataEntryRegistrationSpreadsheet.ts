import { POSTAL_CODE_REGIONS, POSTAL_CODE_TOWNSHIPS } from "./postalCodeData";
import { DATA_ENTRY_HANDOFF_STATIONS } from "./dataEntryServiceProviderRouting";

export const REGISTRATION_SHEET = "Registration Upload";
export const MAX_REGISTRATION_UPLOAD_ROWS = 500;
export const REGISTRATION_AMOUNT_TYPES = [
  "ITEM_PRICE_PLUS_DECLARED_DELIVERY",
  "DELIVERY_CHARGE_ONLY",
  "EXACT_COLLECTION_AMOUNT",
] as const;
export const REGISTRATION_SERVICES = ["STANDARD", "EXPRESS", "SAME_DAY", "NEXT_DAY", "ECONOMY"] as const;
export const REGISTRATION_TIERS = ["STANDARD", "ROYAL", "COMMITMENT"] as const;

export const REGISTRATION_COLUMNS = [
  ["wayId", "ပို့ဆောင်ရေး Way ID / Pickup ID\n(Way ID / Pickup ID)", ["way id", "pickup id", "pickup way id", "delivery way id", "ပို့ဆောင်ရေး way id", "ပစ်ကပ် id"]],
  ["merchantName", "ကုန်သည်အမည် / ကုန်သည် ID\n(Merchant Name / Merchant ID)", ["merchant name", "merchant id", "os name", "os id", "ကုန်သည်အမည်", "ကုန်သည် id"]],
  ["recipientName", "လက်ခံသူအမည်\n(Receiver Name)", ["receiver name", "recipient name", "လက်ခံသူအမည်"]],
  ["recipientPhone", "လက်ခံသူဖုန်း\n(Receiver Phone)", ["receiver phone", "recipient phone", "လက်ခံသူဖုန်း", "contact 1"]],
  ["city", "မြို့ / တိုင်းဒေသကြီး / ပြည်နယ်\n(City / Region)", ["city dropdown", "city / region", "city region", "city", "region", "မြို့ တိုင်းဒေသကြီး ပြည်နယ်", "တိုင်းဒေသကြီး", "ပြည်နယ်"]],
  ["townshipProvider", "မြို့နယ် / ဝန်ဆောင်မှုပေးသူ\n(Township / Service Provider)", ["township / service provider", "township service provider", "delivery township", "မြို့နယ် / ဝန်ဆောင်မှုပေးသူ", "မြို့နယ်", "township"]],
  ["ward", "ရပ်ကွက် / ကျေးရွာအုပ်စု\n(Ward / Village Tract)", ["ward village tract", "ward", "quarter", "village tract", "ရပ်ကွက် ကျေးရွာအုပ်စု", "ရပ်ကွက်", "ကျေးရွာအုပ်စု"]],
  ["postalCode", "စာတိုက်သင်္ကေတ\n(Postal Code)", ["postal code auto", "postal code", "postcode", "zip code", "စာတိုက်သင်္ကေတ"]],
  ["actualWeight", "အမှန်တကယ်အလေးချိန် (KG)\n(Actual Weight)", ["actual weight", "weight kg", "weight", "အမှန်တကယ်အလေးချိန်", "weight (kg)"]],
  ["deliveryAddress", "လက်ခံသူလိပ်စာ\n(Receiver Address)", ["receiver address", "recipient address", "delivery address", "လက်ခံသူလိပ်စာ"]],
  ["serviceType", "ဝန်ဆောင်မှုအမျိုးအစား\n(Service Type)", ["service type", "ဝန်ဆောင်မှုအမျိုးအစား"]],
  ["paymentType", "ငွေကောက်ခံမှုပုံစံ\n(Payment Type)", ["payment type", "collection type", "ငွေကောက်ခံမှုပုံစံ", "ငွေကောက်ခံပုံ", "amount entry type"]],
  ["itemPrice", "ကုန်ပစ္စည်းတန်ဖိုး\n(Item Price)", ["item price", "item value", "ကုန်ပစ္စည်းတန်ဖိုး"]],
  ["osSetPrice", "ကုန်သည်သတ်မှတ်ပို့ဆောင်ခ\n(OS Set Price)", ["os set price", "os delivery fee", "merchant delivery fee", "ကုန်သည်သတ်မှတ်ပို့ဆောင်ခ", "delivery charges"]],
  ["merchantTier", "ကုန်သည်အဆင့်\n(Merchant Tier)", ["merchant tier", "customer tier", "ကုန်သည်အဆင့်"]],
  ["sourceWayId", "မူရင်း Way ID\n(Original Parcel Reference)", ["original parcel reference", "source_way_id"]],
  ["exactCollection", "အတိအကျ ကောက်ခံရမည့်ငွေ\n(Exact Collection Amount)", ["exact collection amount", "merchant_stated_total_amount"]],
  ["cbmSurcharge", "ထုထည် အပိုကြေး\n(CBM Surcharge)", ["cbm surcharge"]],
  ["otherSurcharge", "အခြား အပိုကြေး\n(Other Surcharge)", ["other surcharge"]],
  ["handoffStationCode", "အဝေးပြေးဂိတ် ကုဒ်\n(Highway Handoff Station Code)", ["highway handoff station code", "handoff_station_code"]],
  ["handoffStationName", "အဝေးပြေးဂိတ် အမည်\n(Highway Handoff Station Name)", ["highway handoff station name", "handoff_station_name"]],
  ["remarks", "မှတ်ချက်\n(Remarks)", ["remarks", "remark"]],
] as const;

export type RegistrationColumn = typeof REGISTRATION_COLUMNS[number][0];
type Cell = string | number | null | undefined;
export type RegistrationCells = Partial<Record<RegistrationColumn, Cell>>;

export function registrationMatrix(rows: RegistrationCells[]) {
  return [
    REGISTRATION_COLUMNS.map(([, header]) => header),
    ...rows.map((row) => REGISTRATION_COLUMNS.map(([key]) => row[key] ?? "")),
  ];
}

const spreadsheetFormulaPrefix = /^[\t\r\n ]*[=+@-]|^[\t\r\n]/;

export function unescapeRegistrationCsvCell(value: unknown) {
  if (typeof value !== "string" || !value.startsWith("'")) return value;
  const unescaped = value.slice(1);
  return spreadsheetFormulaPrefix.test(unescaped) || unescaped.startsWith("'") ? unescaped : value;
}

export function spreadsheetCsv(matrix: Cell[][]) {
  return "\uFEFF" + matrix.map((row) => row.map((cell) => {
    let value = String(cell);
    if (typeof cell === "string" && (spreadsheetFormulaPrefix.test(value) || value.startsWith("'"))) value = "'" + value;
    return /[",\r\n]/.test(value) ? '"' + value.replaceAll('"', '""') + '"' : value;
  }).join(",")).join("\r\n");
}

export function registrationCsv(rows: RegistrationCells[]) {
  return spreadsheetCsv(registrationMatrix(rows));
}

async function registrationWorkbook(rows: RegistrationCells[] = []) {
  const xlsx = await import("xlsx");
  const workbook = xlsx.utils.book_new();
  const sheet = xlsx.utils.aoa_to_sheet(registrationMatrix(rows));
  sheet["!cols"] = REGISTRATION_COLUMNS.map(([key]) => ({
    wch: key === "deliveryAddress" || key === "remarks" ? 54 : 29,
  }));
  sheet["!autofilter"] = { ref: sheet["!ref"]! };
  xlsx.utils.book_append_sheet(workbook, sheet, REGISTRATION_SHEET);
  const instructions = xlsx.utils.aoa_to_sheet([
    ["Britium Express Data Entry Registration", "Version 2"],
    ["Upload", "Enter up to 500 parcels per file. Review each draft in Data Entry before calculating and saving."],
    ["Way ID / Pickup ID", "Enter an eligible Pickup ID, or its canonical Pickup ID plus parcel sequence. Keep the ID when re-uploading a draft."],
    ["Merchant", "Use the original merchant name or code on each row, including for a BBB consolidated pickup."],
    ["Original Parcel Reference", "Optional merchant-supplied parcel ID. Never reuse it for another parcel."],
    ["Phone, postal code and IDs", "Keep these as text to preserve leading zeros and the + sign. Import CSV using text columns in Excel."],
    ["City and township", "Use the approved place names in Locations. Choose the township that belongs to the selected city or region."],
    ["Exact Collection Amount", "For EXACT_COLLECTION_AMOUNT, enter the total, including zero if the customer owes nothing."],
    ["Other payment types", "Use Item Price and OS Set Price according to the selected payment type. Amounts are in whole MMK."],
    ["Highway station", "Enter the station code and actual station name for highway handoff, plus the declared charge."],
    ["Calculated values", "Data Entry calculates routing, tariffs, COD, and settlement. Photo approvals and saved status come from the system."],
  ]);
  instructions["!cols"] = [{ wch: 34 }, { wch: 115 }];
  xlsx.utils.book_append_sheet(workbook, instructions, "Instructions");
  const townships = POSTAL_CODE_TOWNSHIPS.filter(([name]) => name !== "-");
  const choices = [
    ["City / Region", "Township", "Payment Type", "Service Type", "Merchant Tier", "Highway Station Code"],
    ...Array.from({ length: townships.length }, (_, index) => {
      const township = townships[index];
      const region = POSTAL_CODE_REGIONS[index];
      return [
        region ? region.join(" / ") : "",
        township ? township.slice(0, 2).join(" / ") : "",
        REGISTRATION_AMOUNT_TYPES[index] ?? "",
        REGISTRATION_SERVICES[index] ?? "",
        REGISTRATION_TIERS[index] ?? "",
        DATA_ENTRY_HANDOFF_STATIONS[index]?.code ?? "",
      ];
    }),
  ];
  const locations = xlsx.utils.aoa_to_sheet(choices);
  locations["!cols"] = [52, 62, 43, 22, 21, 28].map((wch) => ({ wch }));
  xlsx.utils.book_append_sheet(workbook, locations, "Locations");
  return { xlsx, workbook };
}

export async function registrationXlsx(rows: RegistrationCells[] = []) {
  const { xlsx, workbook } = await registrationWorkbook(rows);
  const locationLists = [
    ["city", "RegistrationRegions", "A", POSTAL_CODE_REGIONS.length],
    ["townshipProvider", "RegistrationTownships", "B", POSTAL_CODE_TOWNSHIPS.filter(([name]) => name !== "-").length],
    ["paymentType", "RegistrationPaymentTypes", "C", REGISTRATION_AMOUNT_TYPES.length],
    ["serviceType", "RegistrationServices", "D", REGISTRATION_SERVICES.length],
    ["merchantTier", "RegistrationTiers", "E", REGISTRATION_TIERS.length],
    ["handoffStationCode", "RegistrationStations", "F", DATA_ENTRY_HANDOFF_STATIONS.length],
  ] as const;
  workbook.Workbook = {
    Names: locationLists.map(([, Name, column, count]) => ({
      Name, Ref: `Locations!$${column}$2:$${column}$${count + 1}`,
    })),
  };

  const sheet = workbook.Sheets[REGISTRATION_SHEET];
  for (const key of ["wayId", "sourceWayId", "merchantName", "recipientPhone", "postalCode"]) {
    const column = REGISTRATION_COLUMNS.findIndex(([name]) => name === key);
    for (let row = 1; row <= MAX_REGISTRATION_UPLOAD_ROWS; row += 1) {
      const address = xlsx.utils.encode_cell({ r: row, c: column });
      sheet[address] = { t: "s", v: String(sheet[address]?.v ?? ""), z: "@" };
    }
  }
  const lastColumn = xlsx.utils.encode_col(REGISTRATION_COLUMNS.length - 1);
  sheet["!ref"] = `A1:${lastColumn}${Math.max(rows.length, MAX_REGISTRATION_UPLOAD_ROWS) + 1}`;

  // SheetJS CE writes named ranges but has no API for worksheet data validation.
  const cfb = xlsx.CFB ?? (xlsx as typeof xlsx & { default: typeof xlsx }).default.CFB;
  const archive = cfb.read(new Uint8Array(xlsx.write(workbook, { type: "array", bookType: "xlsx" })), { type: "array" });
  const sheetPath = "/xl/worksheets/sheet1.xml";
  const worksheet = cfb.find(archive, sheetPath);
  const xml = new TextDecoder().decode(worksheet.content);
  const rules = locationLists.map(([key, name]) => {
    const column = xlsx.utils.encode_col(REGISTRATION_COLUMNS.findIndex(([field]) => field === key));
    const range = `${column}2:${column}${MAX_REGISTRATION_UPLOAD_ROWS + 1}`;
    return `<dataValidation type="list" errorStyle="stop" allowBlank="1" showErrorMessage="1" sqref="${range}"><formula1>${name}</formula1></dataValidation>`;
  });
  const validation = `<dataValidations count="${rules.length}">${rules.join("")}</dataValidations>`;
  const validated = xml.replace(/<ignoredErrors>|<\/worksheet>/, (tag) => validation + tag);
  worksheet.content = new TextEncoder().encode(validated);
  worksheet.size = worksheet.content.length;
  return Uint8Array.from(cfb.write(archive, { fileType: "zip", type: "array", compression: true })).buffer;
}

export function downloadRegistrationBlob(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
