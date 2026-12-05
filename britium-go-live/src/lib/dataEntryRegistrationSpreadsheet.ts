import { REGISTRATION_VOLUMETRIC_DIVISOR } from "./registrationCollectionPricing";
import { appendMasterDataSheet } from "./masterDataWorkbook";
import type { RegistrationWeightTariff } from "./registrationWorkbookTariff";
import { registrationAddress, showRegistrationHighwayOptions, isRegistrationDate, type RegistrationStreet } from "./registrationAddress";
import { handoffOptionLabel, type RegistrationHandoffOptions } from "./registrationHandoff";
import { registrationMerchantCode, registrationOfficialWayId, registrationPickupId } from "./dataEntryRegistrationIdentity";
import { findLocationChoice, locationChoiceLabel, regionChoices, townshipChoices, wardsForTownship } from "./dataEntryLocationChoices";
import { DATA_ENTRY_HANDOFF_STATIONS, dataEntryHandoffStationCharge, resolveDataEntryServiceProvider, type DataEntryProviderTariffOption } from "./dataEntryServiceProviderRouting";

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
  ["serial", "စဉ်\n(Sr.)", ["sr", "serial number"]],
  ["pickupYear", "နှစ်\n(Pickup Year)", ["pickup year"]],
  ["pickupMonth", "လ\n(Pickup Month)", ["pickup month"]],
  ["pickupDay", "ရက်\n(Pickup Day)", ["pickup day"]],
  ["pickupDate", "ပစ္စည်းကောက်ယူသည့်ရက်\n(Pickup Date)", ["pickup date", "date"]],
  ["merchantName", "ကုန်သည်အမည်\n(Merchant Name)", ["merchant name", "os name", "ကုန်သည်အမည်", "merchant name merchant id", "legacy merchant id", "os id"]],
  ["merchantId", "ကုန်သည် ID\n(Merchant ID)", ["merchant id", "merchant code", "ကုန်သည် id"]],
  ["pickupId", "ပစ္စည်းကောက်ယူမှု ID\n(Pickup ID)", ["pickup id"]],
  ["officialWayId", "ပို့ဆောင်ရေးစာရွက် ID\n(Waybill ID)", ["official way id"]],
  ["sourceWayId", "မူရင်း Way ID\n(Original Parcel Reference)", ["original parcel reference", "source_way_id"]],
  ["recipientName", "လက်ခံသူအမည်\n(Receiver Name)", ["receiver name", "recipient name", "လက်ခံသူအမည်"]],
  ["recipientPhone", "လက်ခံသူဖုန်း\n(Receiver Phone)", ["receiver phone", "recipient phone", "လက်ခံသူဖုန်း", "contact 1"]],
  ["city", "မြို့ / တိုင်းဒေသကြီး / ပြည်နယ်\n(City / Region)", ["city dropdown", "city / region", "city region", "city", "region", "မြို့ တိုင်းဒေသကြီး ပြည်နယ်", "တိုင်းဒေသကြီး", "ပြည်နယ်"]],
  ["townshipProvider", "မြို့နယ် / ဝန်ဆောင်မှုပေးသူ\n(Township / Service Provider)", ["township / service provider", "township service provider", "delivery township", "township dropdown", "မြို့နယ် / ဝန်ဆောင်မှုပေးသူ", "မြို့နယ်", "township"]],
  ["ward", "ရပ်ကွက် / ကျေးရွာအုပ်စု\n(Ward / Village Tract)", ["ward village tract", "ward", "quarter", "village tract", "ရပ်ကွက် ကျေးရွာအုပ်စု", "ရပ်ကွက်", "ကျေးရွာအုပ်စု"]],
  ["postalCode", "စာတိုက်သင်္ကေတ\n(Postal Code)", ["postal code auto", "postal code", "postcode", "zip code", "စာတိုက်သင်္ကေတ"]],
  ["streetName", "လမ်းအမည်\n(Street Name)", ["street name"]],
  ["houseNumber", "အိမ်/တိုက်ခန်း အမှတ်\n(House / Apartment No.)", ["house apartment no", "house number"]],
  ["addressRemarks", "လိပ်စာအနီးရှိ အထင်ကရနေရာ\n(Address Remarks / Landmark)", ["address remarks landmark", "address remarks", "landmark"]],
  ["deliveryAddress", "လက်ခံသူလိပ်စာ\n(Receiver Address)", ["receiver address", "recipient address", "delivery address", "လက်ခံသူလိပ်စာ"]],
  ["serviceProvider", "ဝန်ဆောင်မှုပေးသူ\n(Service Provider)", ["service provider", "service provider code", "service_provider_code"]],
  ["handoffStationCode", "အဝေးပြေးဂိတ် ကုဒ်\n(Highway Handoff Station Code)", ["highway handoff station code", "handoff_station_code"]],
  ["handoffStationName", "အဝေးပြေးဂိတ် အမည်\n(Highway Handoff Station Name)", ["highway handoff station name", "handoff_station_name"]],
  ["serviceType", "ဝန်ဆောင်မှုအမျိုးအစား\n(Service Type)", ["service type", "ဝန်ဆောင်မှုအမျိုးအစား"]],
  ["merchantTier", "ကုန်သည်အဆင့်\n(Merchant Tier)", ["merchant tier", "customer tier", "ကုန်သည်အဆင့်"]],
  ["paymentType", "ငွေကောက်ခံမှုပုံစံ\n(Payment Type)", ["payment type", "collection type", "ငွေကောက်ခံမှုပုံစံ", "ငွေကောက်ခံပုံ", "amount entry type"]],
  ["actualWeight", "အမှန်တကယ်အလေးချိန် (KG)\n(Actual Weight)", ["actual weight", "weight kg", "weight", "အမှန်တကယ်အလေးချိန်", "weight (kg)"]],
  ["lengthCm", "အလျား (စင်တီမီတာ)\n(Length cm)", ["length cm"]],
  ["widthCm", "အနံ (စင်တီမီတာ)\n(Width cm)", ["width cm"]],
  ["heightCm", "အမြင့် (စင်တီမီတာ)\n(Height cm)", ["height cm"]],
  ["packageCount", "အထုပ်အရေအတွက်\n(Package Count)", ["package count"]],
  ["volumeCbm", "ထုထည်\n(Volume CBM)", ["volume cbm"]],
  ["volumetricWeight", "ထုထည်အလေးချိန်\n(Volumetric Weight kg)", ["volumetric weight kg"]],
  ["billableWeight", "ကျသင့်အလေးချိန်\n(Billable Weight kg)", ["billable weight kg"]],
  ["itemPrice", "ကုန်ပစ္စည်းတန်ဖိုး\n(Item Price)", ["item price", "item value", "ကုန်ပစ္စည်းတန်ဖိုး"]],
  ["osSetPrice", "ကုန်သည်သတ်မှတ်ပို့ဆောင်ခ\n(OS Set Price)", ["os set price", "os delivery fee", "merchant delivery fee", "ကုန်သည်သတ်မှတ်ပို့ဆောင်ခ", "delivery charges"]],
  ["standardDeliveryCharge", "Standard Delivery Charges\nအခြေခံသယ်ယူပို့ဆောင်ခ", ["standard delivery charges"]],
  ["cbmSurcharge", "ထုထည် အပိုကြေး\n(CBM Surcharge - leave blank)", ["cbm surcharge"]],
  ["weightSurcharge", "Weight Surcharge\nအပိုအလေးချိန်ကျသင့်ငွေ", ["weight surcharge"]],
  ["otherSurcharge", "အခြား အပိုကြေး\n(Other Surcharge)", ["other surcharge"]],
  ["collectionOverride", "အမှန်တစ်ကယ်ကျသင့်ငွေ\n(Final amount to collect)", ["final amount to collect", "manual amount to collect"]],
  ["remarks", "မှတ်ချက်\n(Remarks)", ["remarks", "remark"]],
  ["handoffProvider", "လွှဲပြောင်းဝန်ဆောင်မှုပေးသူ\n(Handoff Provider)", ["handoff provider"]],
  ["receivingSite", "လက်ခံမည့်နေရာ\n(Physical Receiving Site)", ["physical receiving site"]],
  ["originBranch", "မူလရုံးခွဲ\n(Origin Branch)", ["origin branch"]],
  ["idStatus", "အမှတ်ထုတ်ပေးမှု အခြေအနေ\n(ID Status)", ["id status"]],
  ["wayId", "ပါဆယ်စာရင်းသွင်းစဉ် ID\n(Manual ID)", ["manual id", "import parcel slot", "waybill id", "way id", "pickup way id", "delivery way id", "ပို့ဆောင်ရေး way id", "ပစ်ကပ် id"]],
] as const;

export const LEGACY_REGISTRATION_COLUMNS = [
  ["cbmRateMmk", "အတည်ပြု CBM နှုန်း\n(Approved MMK per CBM)", ["approved mmk per cbm"]],
  ["cbmDelivery", "CBM ပို့ဆောင်ခ\n(CBM Delivery Charge)", ["cbm delivery charge"]],
  ["exactCollection", "အတိအကျ ကောက်ခံရမည့်ငွေ\n(Exact Collection Amount)", ["exact collection amount", "merchant_stated_total_amount"]],
  ["weightPreview", "အလေးချိန်အလိုက် ခန့်မှန်းပို့ဆောင်ခ\n(Weight Delivery Preview)", ["weight delivery preview"]],
  ["tariffStatus", "နှုန်းထား အခြေအနေ\n(Tariff Status)", ["tariff status"]],
] as const;
export type RegistrationColumn = typeof REGISTRATION_COLUMNS[number][0] | typeof LEGACY_REGISTRATION_COLUMNS[number][0];
type Cell = string | number | null | undefined;
export type RegistrationCells = Partial<Record<RegistrationColumn, Cell>>;

export type RegistrationMerchant = {code:string;name:string};
export type RegistrationPickup = {id:string;date:string;code:string;name:string;floor:number;consolidated?:boolean};
export type RegistrationOptions = {
  pickups?: RegistrationPickup[];
  allocatedWays?: {pickupId:string;sequence:number;wayId:string}[];
  defaultPickupDate?: string;
  handoffOptions?: RegistrationHandoffOptions;
  streets?: RegistrationStreet[];
  tariffs?: DataEntryProviderTariffOption[];
  weightTariffs?: RegistrationWeightTariff[];
  previewTariffHolds?: {region:string;township:string;provider:string;tier:string}[];
  merchants?: RegistrationMerchant[];
  sample?: boolean;
};

export function registrationPickupDate(pickupDate="",createdAt="") {
  const stated=pickupDate.match(/^\d{4}-\d{2}-\d{2}/)?.[0];
  if(stated)return stated;
  const created=new Date(createdAt);
  if(Number.isNaN(created.getTime()))return "";
  return new Intl.DateTimeFormat("en-CA", {timeZone:"Asia/Yangon",year:"numeric",month:"2-digit",day:"2-digit"}).format(created);
}

export const REGISTRATION_PROVIDERS = ["BRITIUM", "DK DELIVERY", "MDY BRANCH", "NPT BRANCH", "ROYAL EXPRESS", "H.TERMINAL DROP-OFF", "GRS"];

export function registrationMasterDataWorkbook(xlsx: typeof import("xlsx"), merchants: RegistrationMerchant[]) {
  const workbook = xlsx.utils.book_new();
  const bilingualFields = (name: string) => [name + " (English)", name + " (Myanmar)"];
  const bilingualValues = (location: { english: string; myanmar: string }) => [location.english, location.myanmar];

  appendMasterDataSheet(xlsx, workbook, "Merchants", ["Merchant Code", "Merchant Name"],
    merchants.map(({ code, name }) => [code, name]));
  appendMasterDataSheet(xlsx, workbook, "Regions and States", bilingualFields("Region or State"),
    regionChoices.map(bilingualValues));
  appendMasterDataSheet(xlsx, workbook, "Townships", [...bilingualFields("Region or State"), ...bilingualFields("Township")],
    townshipChoices.map(town => [...bilingualValues(regionChoices[town.regionId]), ...bilingualValues(town)]));
  appendMasterDataSheet(xlsx, workbook, "Wards and Postal Codes",
    [...bilingualFields("Region or State"), ...bilingualFields("Township"), ...bilingualFields("Ward or Village Tract"), "Postal Code"],
    townshipChoices.flatMap(town => wardsForTownship(town.id).map(ward =>
      [...bilingualValues(regionChoices[town.regionId]), ...bilingualValues(town), ...bilingualValues(ward), ward.postalCode])));
  appendMasterDataSheet(xlsx, workbook, "Dropdown Options", ["Field", "Approved Value"], [
    ...REGISTRATION_PROVIDERS.map(value => ["Service Provider", value]),
    ...REGISTRATION_SERVICES.map(value => ["Service Type", value]),
    ...REGISTRATION_TIERS.map(value => ["Merchant Tier", value]),
    ...REGISTRATION_AMOUNT_TYPES.map(value => ["Payment Type", value]),
  ]);
  appendMasterDataSheet(xlsx, workbook, "Highway Handoff Stations", ["Station Code", "Station Name", "Standard Charge (MMK)"],
    DATA_ENTRY_HANDOFF_STATIONS.map(({ code, name }) => [code, name, dataEntryHandoffStationCharge(code)]));
  appendMasterDataSheet(xlsx, workbook, "Registration Columns", ["Field Key", "Template Column"],
    REGISTRATION_COLUMNS.map(([key, header]) => [key, header.replaceAll("\n", " ")]));
  appendMasterDataSheet(xlsx, workbook, "ID Rules", ["Field", "Format", "Rule"], [
    ["Pickup ID", "PMMDD-CODE-###", "Use the approved pickup listed in the Excel template. BBB identifies the consolidated pickup."],
    ["Waybill ID", "DMMDD-CODE-####", "The portal allocates new IDs using the original merchant code. Existing three-digit IDs are accepted."],
  ]);
  return workbook;
}

export function registrationMatrix(rows: RegistrationCells[]) {
  return [
    REGISTRATION_COLUMNS.map(([, header]) => header),
    ...rows.map((row) => REGISTRATION_COLUMNS.map(([key]) => {
      if (key !== "collectionOverride") return row[key] ?? "";
      if (row.collectionOverride != null && row.collectionOverride !== "") return row.collectionOverride;
      return row.paymentType === "EXACT_COLLECTION_AMOUNT" ? row.exactCollection ?? "" : "";
    })),
  ];
}

export const REGISTRATION_AUDIT_HEADERS = [
  "Registration Saved Time", "Saved Parcel Sequence", "Stored Way ID", "Recorded Merchant ID",
  "Saved Delivery Charges", "Effective Declared Delivery Charge", "Saved Exact Collection Amount",
  "Actual Collect", "Merchant Final Settlement", "Financial Validation", "Parcel Status", "Finance Status",
] as const;

export function alignedRegistrationSheet(
  xlsx: typeof import("xlsx"), matrix: Cell[][], auditRows: Cell[][] = [],
) {
  const [headers, ...rows] = matrix;
  const sheet = xlsx.utils.aoa_to_sheet([
    [...headers, ...REGISTRATION_AUDIT_HEADERS],
    ...rows.map((row, index) => [...row, ...(auditRows[index] ?? Array(REGISTRATION_AUDIT_HEADERS.length).fill(""))]),
  ]);
  sheet["!cols"] = [...headers, ...REGISTRATION_AUDIT_HEADERS].map((_, index) => ({
    width: index === 3 ? 15 : index === 19 ? 52 : index >= 46 && index <= 49 ? 32 : 25,
  }));
  formatRegistrationAmounts(sheet, rows.length + 1);
  return sheet;
}

function formatRegistrationAmounts(sheet: import("xlsx").WorkSheet, lastRow: number) {
  for (let row = 2; row <= lastRow; row++) {
    for (const col of ["AI", "AJ", "AK", "AL", "AM", "AN", "AO", "AZ", "BA", "BB", "BC", "BD"]) {
      const cell = sheet[col + row];
      if (cell && (cell.t === "n" || cell.f)) cell.z = "#,##0";
    }
    if (sheet["AV" + row]) sheet["AV" + row].z = "@";
  }
}

type RegistrationCfb = NonNullable<typeof import("xlsx")["CFB"]>;
type RegistrationArchive = ReturnType<RegistrationCfb["read"]>;

function styleAlignedRegistration(cfb: RegistrationCfb, archive: RegistrationArchive) {
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  const style = cfb.find(archive, "/xl/styles.xml");
  const sheet = cfb.find(archive, "/xl/worksheets/sheet1.xml");
  if (!style || !sheet) throw new Error("Registration workbook is missing its layout.");
  let styleXml = decoder.decode(style.content);
  styleXml = styleXml.replace(/(<fonts count="\d+">)<font>[\s\S]*?<\/font>/,
    '$1<font><sz val="11"/><name val="Carlito"/><family val="2"/></font>');
  function append(tag: string, element: (index: number) => string) {
    const pattern = new RegExp(`(<${tag} count=")(\\d+)(">)([\\s\\S]*?)(</${tag}>)`);
    const index = Number(styleXml.match(pattern)?.[2]);
    if (!Number.isInteger(index)) throw new Error("Invalid registration workbook styles.");
    styleXml = styleXml.replace(pattern, (_match, open, _count, end, items, close) =>
      open + (index + 1) + end + items + element(index) + close);
    return index;
  }
  const font = append("fonts", () => '<font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Aptos"/></font>');
  const fill = append("fills", () => '<fill><patternFill patternType="solid"><fgColor rgb="FF163650"/><bgColor indexed="64"/></patternFill></fill>');
  const headerStyle = append("cellXfs", () => `<xf numFmtId="0" fontId="${font}" fillId="${fill}" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>`);
  style.content = encoder.encode(styleXml);
  style.size = style.content.length;

  const view = '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView></sheetViews>';
  let sheetXml = decoder.decode(sheet.content);
  sheetXml = /<sheetViews>/.test(sheetXml)
    ? sheetXml.replace(/<sheetViews>[\s\S]*?<\/sheetViews>/, view)
    : sheetXml.replace(/(<dimension\b[^>]*\/>)/, "$1" + view);
  sheetXml = sheetXml.replace(/<row r="1"[^>]*>[\s\S]*?<\/row>/, row =>
    row.replace(/^<row[^>]*>/, '<row r="1" ht="40" customHeight="1">')
      .replace(/<c\b[^>]*>/g, cell => cell.replace(/ s="\d+"/, "").replace(/>$/, ` s="${headerStyle}">`)));
  sheet.content = encoder.encode(sheetXml);
  sheet.size = sheet.content.length;
}

export function writeAlignedRegistrationXlsx(xlsx: typeof import("xlsx"), workbook: import("xlsx").WorkBook) {
  const cfb = xlsx.CFB ?? (xlsx as typeof xlsx & { default: typeof xlsx }).default.CFB;
  const archive = cfb.read(new Uint8Array(xlsx.write(workbook, { type: "array", bookType: "xlsx" })), { type: "array" });
  styleAlignedRegistration(cfb, archive);
  return Uint8Array.from(cfb.write(archive, { fileType: "zip", type: "array", compression: true })).buffer;
}

const spreadsheetFormulaPrefix = /^[\t\r\n ]*[=+@-]|^[\t\r\n]/;

export function unescapeRegistrationCsvCell(value: unknown) {
  if (typeof value !== "string" || !value.startsWith("'")) return value;
  const unescaped = value.slice(1);
  return spreadsheetFormulaPrefix.test(unescaped) || unescaped.startsWith("'") ? unescaped : value;
}

export function spreadsheetCsv(matrix: Cell[][]) {
  return "\uFEFF" + matrix.map((row) => row.map((cell) => {
    let value = String(cell ?? "");
    if (typeof cell === "string" && (spreadsheetFormulaPrefix.test(value) || value.startsWith("'"))) value = "'" + value;
    return /[",\r\n]/.test(value) ? '"' + value.replaceAll('"', '""') + '"' : value;
  }).join(",")).join("\r\n");
}

export function registrationCsv(rows: RegistrationCells[]) {
  return spreadsheetCsv(registrationMatrix(rows));
}

export function isRegistrationCollectionPreviewFormula(formula?:string) {
  return Boolean(formula);
}

export async function registrationXlsx(rows: RegistrationCells[] = [], options: RegistrationOptions = {}) {
  const xlsx = await import("xlsx");
  const workbook = xlsx.utils.book_new();
  const handoffLists = [
    ["handoffProvider", "RegistrationHandoffProviders", options.handoffOptions?.providers],
    ["receivingSite", "RegistrationReceivingSites", options.handoffOptions?.sites],
    ["originBranch", "RegistrationOriginBranches", options.handoffOptions?.branches],
  ] as const;
  const sheet = alignedRegistrationSheet(xlsx, registrationMatrix(rows.map(row => {
    const display = {...row};
    if (row.deliveryAddress || row.houseNumber || row.streetName) display.deliveryAddress = registrationAddress({
      houseNumber:String(row.houseNumber??""),streetName:String(row.streetName??""),addressRemarks:String(row.addressRemarks??""),
    },{ward:String(row.ward??""),township:String(row.townshipProvider??""),region:String(row.city??""),postal:String(row.postalCode??"")},String(row.deliveryAddress??""));
    for (const [column,, choices] of handoffLists) {
      const match = choices?.find(choice => choice.code === row[column]);
      if (match) display[column] = handoffOptionLabel(match);
    }
    return display;
  })));
  xlsx.utils.book_append_sheet(workbook, sheet, REGISTRATION_SHEET);
  const instructions = xlsx.utils.aoa_to_sheet([
    ["Britium Express Data Entry Registration", "Version 16 - Volumetric Weight"],
    ["Upload", "Enter up to 500 parcels per file. Review each draft in Data Entry before saving."],
    ["Pickup date", "Use the portal calendar before downloading. In Excel, change the date in Batch Setup B2 or use a parcel row’s Year, Month and Day dropdowns. The Day list follows the selected month and year. Existing pickup eligibility is checked during upload."],
    ["Volumetric weight", "Enter actual weight and optional packed dimensions in centimetres. Billable weight is the higher of actual and volumetric weight, rounded up to a whole kg."],
    ["Volumetric divisor (cm³/kg)", REGISTRATION_VOLUMETRIC_DIVISOR],
    ["Final amount to collect", "This cell previews collection when the required inputs and tariff are available. Enter an agreed amount, including zero, to override it. Upload this workbook as XLSX so the portal can distinguish the preview formula from an agreed amount. Type the agreed total in this field when Payment Type is Exact Collection Amount. The portal confirms the payable amount on save."],
    ["Standard weight preview", "Round up to the next whole kg. Yangon and Mandalay include 3 kg. Add 500 MMK for kg 4–10, 1,000 MMK for kg 11–20, and 1,500 MMK from kg 21. Naypyitaw Branch adds 1,500 MMK per kg above 3 kg. Confirm the published quote in the portal."],
    ["Confirm the tariff", "If a base charge is missing, confirm the live tariff in the portal. Leave CBM Surcharge blank for dimensioned parcels."],
    ["Start here", options.sample?"Demonstration workbook with fictional merchants and pickups. For live work, download the template inside the signed-in portal.":"Select Pickup Date, then Merchant Name. Merchant ID and a unique authorized Pickup ID fill automatically. The workbook uses the pickups and allocations available at download."],
    ["Multiple pickups", "Use the Pickup ID list to choose the intended pickup when the date and merchant have multiple matches. Select the BBB pickup explicitly for mixed merchants."],
    ["Manual ID", "A unique pickup match fills the Manual ID from its next parcel slot. Use ID Status to see when a pickup must be selected or created in the portal."],
    ["Official Way ID", "An existing allocation fills Waybill ID. When a parcel has no allocation yet, the portal issues its official ID on save."],
    ["Pickup ID", "Use the approved PMMDD-CODE-### Pickup ID from the portal. BBB is a pickup container. Always select the original merchant for the row."],
    ["Merchant ID", "Select the original merchant name. Merchant ID fills from the directory; the ID dropdown is available if a formula is cleared."],
    ["Customer phone", "Enter one or two numbers in Receiver Phone as text. Separate two numbers with a comma or slash. The first number is used to look up missing recipient and address details."],
    ["Original Parcel Reference", "Optional merchant-supplied parcel ID. Never reuse it for another parcel."],
    ["Address", "Choose Region, then Township, then Ward from the linked lists. The sheet fills the postal code when the selected ward has one approved code. If there are several, select the correct code from the Postal Code dropdown."],
    ["Address details", "Enter the house or apartment number, select or type the street, and enter an optional nearby landmark. Receiver Address assembles the details and adds Remarks- when supplied."],
    ["Portal location search", "Type the start of a place name in Myanmar or English and select a result. The ward list follows the township."],
    ["Predefined fields", "Use the approved dropdowns for Service Type, Payment Type, Merchant Tier, Service Provider, and Highway Handoff Station."],
    ["Provider", "The workbook suggests a provider from the destination. The portal confirms the route and approved tariff on upload."],
    ["Optional handoff details", "Choose a Handoff Provider, Physical Receiving Site, or Origin Branch when known. Any of these fields may be left blank."],
    ["Collection", "Enter Item Price for item plus delivery. Enter the agreed total, including zero, for exact collection. Leave OS Set Price blank to use the applicable rate."],
    ["Highway station", "Mandalay, Naypyitaw and Ayeyarwady rows prompt for a stop. Select the confirmed station code to fill its name. For OTHER, enter the actual gate name."],
    ["Calculated values", "The portal calculates tariffs, COD, and settlement. Keep phone, IDs and postal codes as text if you use CSV."],
    ["Saved registration fields", "Leave the 12 audit columns after Manual ID blank. The portal fills these columns in the saved-registration report."],
  ]);
  instructions["!cols"] = [{ wch: 34 }, { wch: 118 }];
  xlsx.utils.book_append_sheet(workbook, instructions, "Instructions");

  const lists: (string|number)[][] = [];
  const names: Array<{Name:string;Ref:string}> = [];
  const postalLookup: string[][] = [];
  const addList = (name: string, values: readonly (string|number)[]) => {
    const offset = lists.length;
    lists.push(...(values.length ? values : [""]).map((value) => [value]));
    names.push({ Name:name, Ref:`Locations!$A$${offset+1}:$A$${lists.length}` });
    return name;
  };
  const regions = regionChoices.map(locationChoiceLabel);
  const streetLookup: string[][] = [];
  const townshipKeys = townshipChoices.map(town=>`${regions[town.regionId]}|${locationChoiceLabel(town)}`);
  regions.forEach((_, region) => addList(`RegistrationRegion${region + 1}`,
    townshipChoices.filter(town=>town.regionId===region).map(locationChoiceLabel)));
  townshipChoices.forEach((town,index) => {
    const codes = new Map<string, Set<string>>();
    for (const choice of wardsForTownship(town.id)) {
      const ward=locationChoiceLabel(choice);
      const matches=codes.get(ward) || new Set<string>();
      matches.add(choice.postalCode!);
      codes.set(ward,matches);
    }
    addList(`RegistrationWard${index + 1}`, [...codes.keys()]);
    for (const [ward,matches] of codes) {
      for(const code of matches) postalLookup.push([`${townshipKeys[index]}|${ward}`,code]);
    }
  });
  const streetGroups = new Map<string, Set<string>>();
  for (const street of options.streets ?? []) {
    const region = findLocationChoice(regionChoices,street.region);
    const town = region && findLocationChoice(townshipChoices.filter(choice=>choice.regionId===region.id),street.township);
    if (!region || !town) continue;
    const normalizedWard=street.ward.normalize("NFC").toLowerCase();
    const ward=wardsForTownship(town.id).find(choice=>[choice.english,choice.myanmar,locationChoiceLabel(choice)]
      .some(label=>label.normalize("NFC").toLowerCase()===normalizedWard));
    if (!ward) continue;
    const key=[locationChoiceLabel(region),locationChoiceLabel(town),locationChoiceLabel(ward)].join("|");
    const group=streetGroups.get(key)??new Set<string>();
    group.add(street.name);
    streetGroups.set(key,group);
  }
  for(const [key,streets] of streetGroups) streetLookup.push([key,addList(`RegistrationStreet${streetLookup.length+1}`,[...streets].sort())]);
  addList("RegistrationBlank", []);
  addList("RegistrationRegions", regions);
  addList("RegistrationTownshipKeys", townshipKeys);
  addList("RegistrationPaymentTypes", REGISTRATION_AMOUNT_TYPES);
  addList("RegistrationServices", REGISTRATION_SERVICES);
  addList("RegistrationTiers", REGISTRATION_TIERS);
  addList("RegistrationProviders", REGISTRATION_PROVIDERS);
  for (const [,name,choices] of handoffLists) addList(name, choices?.map(handoffOptionLabel) ?? []);
  addList("RegistrationStationCodes", DATA_ENTRY_HANDOFF_STATIONS.map(({code}) => code));
  addList("RegistrationStationNames", DATA_ENTRY_HANDOFF_STATIONS.map(({name}) => name));
  const pickups=(options.pickups || []).filter(pickup=>Boolean(registrationPickupId(pickup.id)));
  const merchantsByCode=new Map((options.merchants || []).map(item=>[item.code,item.name]));
  const directory=[...merchantsByCode].filter(([code])=>Boolean(registrationMerchantCode(code)));
  const nameCounts=new Map<string,number>();
  for(const [code,name] of directory){
    const label=name||code;
    const key=label.toUpperCase();
    nameCounts.set(key,(nameCounts.get(key)||0)+1);
  }
  const merchants=directory.map(([code,name])=>({
    code,label:(nameCounts.get((name||code).toUpperCase())||0)>1?`${name||code} [${code}]`:name||code,
  })).sort((a,b)=>a.label.localeCompare(b.label));
  const dates=[...new Set(pickups.map(pickup=>pickup.date).filter(Boolean))].sort().reverse();
  addList("RegistrationDates",dates);
  const years=new Set([...dates,options.defaultPickupDate??"",...rows.map(row=>String(row.pickupDate??""))]
    .filter(isRegistrationDate).map(date=>date.slice(0,4)));
  if(!years.size) years.add(new Intl.DateTimeFormat("en",{year:"numeric",timeZone:"Asia/Yangon"}).format(new Date()));
  addList("RegistrationPickupYears",[...years].sort().reverse().map(Number));
  addList("RegistrationPickupMonths",Array.from({length:12},(_,index)=>index+1));
  for (const days of [28,29,30,31]) addList(`RegistrationPickupDays${days}`,Array.from({length:days},(_,index)=>index+1));
  addList("RegistrationMerchants",merchants.map(merchant=>merchant.label));
  addList("RegistrationHighwayRegions",regions.filter(showRegistrationHighwayOptions));
  const setup=xlsx.utils.aoa_to_sheet([
    ["Batch Pickup Date",""],
    ["Default date",options.defaultPickupDate&&isRegistrationDate(options.defaultPickupDate)?options.defaultPickupDate:""],
    ["Change a specific row using its Pickup Date dropdown."],
  ]);
  setup["!cols"]=[{wch:55},{wch:24}];
  const defaultDate=String(setup.B2?.v??"");
  const dateSerial=(date:string) => Date.parse(date+"T00:00:00Z") / 86400000 + 25569;
  const dateFormat="yyyy-mm-dd";
  setup.B2=defaultDate?{t:"n",v:dateSerial(defaultDate),z:dateFormat}:{t:"s",v:"",z:dateFormat};
  xlsx.utils.book_append_sheet(workbook,setup,"Batch Setup");
  addList("RegistrationMerchantIds",merchants.map(merchant=>merchant.code));
  const uniquePickupRows:Array<[string,string]>=[];
  const eligiblePickupRanges:Array<[string,string]>=[];
  dates.forEach((date,index)=>{
    const day=pickups.filter(pickup=>pickup.date===date);
    const grouped=new Map<string,RegistrationPickup[]>();
    for(const pickup of day){
      if(pickup.consolidated) continue;
      const group=grouped.get(pickup.code)||[];
      group.push(pickup);
      grouped.set(pickup.code,group);
    }
    const consolidated=day.filter(pickup=>pickup.consolidated);
    addList(`RegistrationBulkDay${index+1}`,consolidated.map(pickup=>pickup.id));
    for(const [code,group] of grouped){
      const key=`${date}|${code}`;
      const range=addList(`RegistrationEligiblePickup${eligiblePickupRanges.length+1}`,[...group,...consolidated].map(pickup=>pickup.id));
      eligiblePickupRanges.push([key,range]);
      if(group.length===1) uniquePickupRows.push([key,group[0].id]);
    }
  });
  const sources=xlsx.utils.aoa_to_sheet([["Merchant name","Merchant ID"]]);
  xlsx.utils.sheet_add_aoa(sources,merchants.map(({label,code})=>[label,code]),{origin:"A2"});
  xlsx.utils.sheet_add_aoa(sources,[["Date | Merchant ID","Unique pickup"],...uniquePickupRows],{origin:"D1"});
  xlsx.utils.sheet_add_aoa(sources,[["Pickup ID","Last allocated sequence"],...pickups.map(({id,floor})=>[id,floor])],{origin:"G1"});
  xlsx.utils.sheet_add_aoa(sources,[["Date | Merchant ID","Eligible pickup list"],...eligiblePickupRanges],{origin:"J1"});
  const eligiblePickupIds=new Set(pickups.map(pickup=>pickup.id));
  const wayKeys=new Map<string,string>();
  const conflictingKeys=new Set<string>();
  for (const allocation of options.allocatedWays??[]) {
    const official=registrationOfficialWayId(allocation.wayId);
    if (!official || !eligiblePickupIds.has(allocation.pickupId) || !Number.isSafeInteger(allocation.sequence) || allocation.sequence<1) continue;
    const key=`${allocation.pickupId}-${String(allocation.sequence).padStart(3,"0")}|${official.code}`;
    if (wayKeys.has(key)&&wayKeys.get(key)!==allocation.wayId) conflictingKeys.add(key);
    wayKeys.set(key,allocation.wayId);
  }
  const allocatedRows=[...wayKeys].filter(([key])=>!conflictingKeys.has(key));
  xlsx.utils.sheet_add_aoa(sources,[["Manual ID | Merchant ID","Allocated Waybill ID"],...allocatedRows],{origin:"P1"});
  sources["!cols"]=[42,18,5,29,26,5,25,27,5,29,31].map(wch=>({wch}));
  xlsx.utils.book_append_sheet(workbook,sources,"Pickup & Merchants");
  names.push(
    {Name:"RegistrationPostalKeys",Ref:`Locations!$C$1:$C$${Math.max(1,postalLookup.length)}`},
    {Name:"RegistrationPostalCodes",Ref:"Locations!$D$1"},
  );
  names.push({Name:"RegistrationPickupLookup",Ref:`'Pickup & Merchants'!$J$2:$K$${Math.max(2,eligiblePickupRanges.length+1)}`});
  const locations = xlsx.utils.aoa_to_sheet(lists);
  xlsx.utils.sheet_add_aoa(locations, postalLookup, { origin:"C1" });
  xlsx.utils.sheet_add_aoa(locations, DATA_ENTRY_HANDOFF_STATIONS.map(({code,name}) =>
    [code,name,dataEntryHandoffStationCharge(code)]), { origin:"F1" });
  xlsx.utils.sheet_add_aoa(locations,streetLookup,{origin:"J1"});
  const tariffs=options.tariffs??[];
  const routeRows=townshipChoices.map((town,index)=>{
    const region=regions[town.regionId];
    const route=(address:string)=>resolveDataEntryServiceProvider(town.english,address,tariffs,{region:regionChoices[town.regionId].english}).providerCode;
    return [townshipKeys[index],route(region),route("")];
  });
  xlsx.utils.sheet_add_aoa(locations,routeRows,{origin:"M1"});
  const localizedNames=new Map<string,string>();
  for(const location of [...regionChoices,...townshipChoices,...townshipChoices.flatMap(town=>wardsForTownship(town.id))]){
    if(location.myanmar) localizedNames.set(locationChoiceLabel(location),location.myanmar);
  }
  xlsx.utils.sheet_add_aoa(locations,[...localizedNames],{origin:"Q1"});
  const weightRows: Array<[string,number,number,number,string]>=[];
  const tariffName=(value:string)=>value.normalize("NFC").toLowerCase().replace(/မြို့နယ်|township/g,"").replace(/[^\p{L}\p{M}\p{N}]+/gu,"");
  const supportedZones=new Map([["ygn","BRITIUM"],["yangon","BRITIUM"],["mandalay","MDY BRANCH"],["mdy","MDY BRANCH"],["naypyitaw","NPT BRANCH"],["npt","NPT BRANCH"]]);
  for(const [index,town] of townshipChoices.entries()){
    const candidates=(options.weightTariffs??[]).filter(item=>[tariffName(town.english),tariffName(town.myanmar)].includes(tariffName(item.township)));
    const grouped=new Map<string,RegistrationWeightTariff[]>();
    for(const item of candidates){
      const zone=tariffName(item.zone);
      const provider=supportedZones.get(zone);
      const selectedRegion=regionChoices[town.regionId].english;
      if(!provider || !selectedRegion.toLowerCase().startsWith(provider==="BRITIUM"?"yangon":provider==="MDY BRANCH"?"mandalay":"naypyitaw")) continue;
      const key=townshipKeys[index]+"|"+provider+"|"+item.tier.toUpperCase();
      grouped.set(key,[...(grouped.get(key)??[]),item]);
    }
    const holds=(options.previewTariffHolds??[]).filter(hold=>
      regionChoices[town.regionId].english===hold.region&&town.english===hold.township);
    for(const hold of holds){
      const key=townshipKeys[index]+"|"+hold.provider+"|"+hold.tier;
      weightRows.push([key,0,0,0,"CONFLICT"]);
      grouped.delete(key);
    }
    for(const [key,items] of grouped){
      if(items.length!==1){
        weightRows.push([key,0,0,0,"CONFLICT"]);
        continue;
      }
      const [item]=items;
      const regime=item.tier.toUpperCase()==="STANDARD"?(key.includes("|NPT BRANCH|")?"NAYPYITAW":"PROGRESSIVE"):"FLAT";
      weightRows.push([key,item.base,item.included,item.extra,regime]);
    }
  }
  xlsx.utils.sheet_add_aoa(locations,weightRows,{origin:"T1"});
  locations["!cols"] = [59,4,108,18,4,27,65,14].map(wch=>({wch}));
  xlsx.utils.book_append_sheet(workbook, locations, "Locations");
  workbook.Workbook = { Names:names };

  const col = (key: RegistrationColumn) => xlsx.utils.encode_col(REGISTRATION_COLUMNS.findIndex(([field]) => field === key));
  const address = (key: RegistrationColumn, row: number) => `${col(key)}${row}`;
  const keyFields = (row:number) => `${address("city",row)}&"|"&${address("townshipProvider",row)}`;
  const postalKey=(row:number)=>`${keyFields(row)}&"|"&${address("ward",row)}`;
  const eligiblePickupList=(row:number)=>`INDIRECT(IFERROR(VLOOKUP(TEXT(${address("pickupDate",row)},"yyyy-mm-dd")&"|"&${address("merchantId",row)},RegistrationPickupLookup,2,FALSE),IFERROR("RegistrationBulkDay"&MATCH(TEXT(${address("pickupDate",row)},"yyyy-mm-dd"),RegistrationDates,0),"RegistrationBlank")))`;
  const stationRange = `Locations!$F$1:$H$${DATA_ENTRY_HANDOFF_STATIONS.length}`;
  const numeric=(cell:string)=>`VALUE(MID(${[..."၀၁၂၃၄၅၆၇၈၉"].reduce((formula,digit,index)=>`SUBSTITUTE(${formula},"${digit}","${index}")`,`SUBSTITUTE("~"&${cell},",","")`)},2,255))`;
  const zero=(cell:string)=>`IF(${cell}="",0,${numeric(cell)})`;
  for (let row = 2; row <= MAX_REGISTRATION_UPLOAD_ROWS + 1; row += 1) {
    for (const key of ["houseNumber", "wayId", "pickupId", "officialWayId", "sourceWayId", "merchantName", "merchantId", "recipientPhone", "postalCode"] as const) {
      const cell = address(key,row);
      sheet[cell] = { t:"s", v:String(sheet[cell]?.v ?? ""), z:"@" };
    }
    const date=address("pickupDate",row);
    const rowDate=String(sheet[date]?.v??"");
    const dateParts=["pickupYear","pickupMonth","pickupDay"] as const;
    for (const [index,key] of dateParts.entries()){
      const cell=address(key,row);
      if (sheet[cell]?.v) continue;
      if (isRegistrationDate(rowDate)) {
        sheet[cell]={t:"n",v:Number(rowDate.split("-")[index])};
      } else {
        const fn=["YEAR","MONTH","DAY"][index];
        sheet[cell]={t:"n",v:defaultDate?Number(defaultDate.split("-")[index]):undefined,
          f:`IF('Batch Setup'!$B$2="","",${fn}('Batch Setup'!$B$2))`};
      }
    }
    const [year,month,day]=dateParts.map(key=>address(key,row));
    sheet[date]={t:"n",v:isRegistrationDate(rowDate)?dateSerial(rowDate):defaultDate?dateSerial(defaultDate):undefined,z:dateFormat,
      f:`IFERROR(IF(OR(${year}="",${month}="",${day}="",--${month}<1,--${month}>12,--${day}<1,--${day}>DAY(DATE(${year},${month}+1,0))),"",DATE(${year},${month},${day})),"")`};
    const dimensions=["lengthCm","widthCm","heightCm"].map(key=>address(key as RegistrationColumn,row));
    const quantity=address("packageCount",row);
    const volume=address("volumeCbm",row);
    const actual=address("actualWeight",row);
    const dimensional=address("volumetricWeight",row);
    const kg=address("billableWeight",row);
    const count=`IF(${quantity}="",1,${numeric(quantity)})`;
    const entered=`OR(COUNTA(${dimensions[0]}:${dimensions[2]})>0,${count}<>1)`;
    const dimensionsProduct=dimensions.map(numeric).join("*");
    sheet[volume]={t:"s",v:"",f:`IFERROR(IF(OR(MIN(${dimensions.map(numeric).join(",")})<=0,${count}<1,${count}<>INT(${count})),"",${dimensionsProduct}*${count}/1000000),"")`};
    sheet[dimensional]={t:"s",v:"",f:`IF(${volume}="","",${volume}*1000000/Instructions!$B$5)`};
    sheet[kg]={t:"s",v:"",f:`IFERROR(IF(OR(${actual}="",${numeric(actual)}<=0,AND(${entered},${dimensional}="")),"",ROUNDUP(MAX(${numeric(actual)},${dimensional}),0)),"")`};
    if (!rows[row-2]) {
      const merchant=address("merchantName",row);
      const code=address("merchantId",row);
      const pickup=address("pickupId",row);
      const recipient=address("recipientPhone",row);
      const reference="'Pickup & Merchants'!";
      sheet[address("serial",row)]={t:"s",v:"",f:`IF(AND(${merchant}="",${recipient}=""),"",ROW()-1)`};
      sheet[code]={t:"s",v:"",f:`IF(${merchant}="","",IFERROR(VLOOKUP(${merchant},${reference}$A$2:$B$${Math.max(2,merchants.length+1)},2,FALSE),""))`};
      const dateKey=`TEXT(${date},"yyyy-mm-dd")`;
      const pickupKey=`${dateKey}&"|"&${code}`;
      const pickupHint=`IF(COUNTIF(${eligiblePickupList(row)},"P*")>0,"Select Pickup ID","No authorized pickup")`;
      sheet[pickup]={t:"s",v:"",f:`IF(OR(${date}="",${code}=""),"",IFERROR(VLOOKUP(${pickupKey},${reference}$D$2:$E$${Math.max(2,uniquePickupRows.length+1)},2,FALSE),${pickupHint}))`};
      sheet[address("wayId",row)]={t:"s",v:"",f:`IF(${pickup}="","",IFERROR(${pickup}&"-"&TEXT(VLOOKUP(${pickup},${reference}$G$2:$H$${Math.max(2,pickups.length+1)},2,FALSE)+COUNTIF($${col("pickupId")}$2:${pickup},${pickup}),"000"),""))`};
      const manual=address("wayId",row);
      const waybill=address("officialWayId",row);
      sheet[waybill]={t:"s",v:"",f:`IF(${manual}="","",IFERROR(VLOOKUP(${manual}&"|"&${code},${reference}$P$2:$Q$${Math.max(2,allocatedRows.length+1)},2,FALSE),"Assigned on save"))`};
      sheet[address("idStatus",row)]={t:"s",v:"",f:`IF(OR(${date}="",${code}=""),"",IF(${manual}="",${pickup},IF(LEFT(${waybill},1)="D","Waybill allocated","Waybill assigned on save")))`};
      sheet[address("postalCode",row)] = {
        t:"s",v:"",f:`IF(COUNTIF(RegistrationPostalKeys,${postalKey(row)})=1,IFERROR(VLOOKUP(${postalKey(row)},Locations!$C$1:$D$${postalLookup.length},2,FALSE),""),"")`,
      };
      const house=address("houseNumber",row);
      const street=address("streetName",row);
      const detail=address("addressRemarks",row);
      const parts=["houseNumber","streetName","ward","townshipProvider","city","postalCode"].map(key=>address(key as RegistrationColumn,row));
      const joined=parts.map((cell,index)=>index===0?cell:`IF(${cell}="","",IF(OR(${parts.slice(0,index).map(previous=>`${previous}<>""`).join(",")}),", ","")&${index>=2&&index<=4?`IFERROR(VLOOKUP(${cell},Locations!$Q$1:$R$${Math.max(1,localizedNames.size)},2,FALSE),${cell})`:cell})`).join("&");
      const receiverAddress=address("deliveryAddress",row);
      sheet[receiverAddress]={t:"s",v:"",f:`IF(AND(${house}="",${street}=""),"",${joined}&IF(${detail}="","",", Remarks- "&${detail}))`};
      const stationCode = address("handoffStationCode",row);
      sheet[address("serviceProvider",row)]={t:"s",v:"",f:`IFERROR(VLOOKUP(${keyFields(row)},Locations!$M$1:$O$${routeRows.length},IF(OR(${receiverAddress}<>"",IFERROR(${zero(address("itemPrice",row))},0)>0),2,3),FALSE),"")`};
      sheet[address("handoffStationName",row)] = {
        t:"s",v:"",f:`IF(${stationCode}="",IF(COUNTIF(RegistrationHighwayRegions,${address("city",row)})>0,"Select highway bus stop if needed",""),IF(${stationCode}="OTHER","",IFERROR(VLOOKUP(${stationCode},${stationRange},2,FALSE),"")))`,
      };
      sheet[address("osSetPrice",row)] = {
        t:"s",v:"",f:`IF(${address("serviceProvider",row)}="H.TERMINAL DROP-OFF",IFERROR(VLOOKUP(${stationCode},${stationRange},3,FALSE),""),"")`,
      };
    }
    const provider=address("serviceProvider",row);
    const tier=address("merchantTier",row);
    const price=address("osSetPrice",row);
    const base=address("standardDeliveryCharge",row);
    const surcharge=address("weightSurcharge",row);
    const item=address("itemPrice",row);
    const pay=address("paymentType",row);
    const other=address("otherSurcharge",row);
    const lookup=(column:number)=>`VLOOKUP(${keyFields(row)}&"|"&${provider}&"|"&IF(${tier}="","STANDARD",${tier}),Locations!$T$1:$X$${Math.max(1,weightRows.length)},${column},FALSE)`;
    const progressive=`MAX(0,MIN(${kg},10)-3)*500+MAX(0,MIN(${kg},20)-10)*1000+MAX(0,${kg}-20)*1500`;
    sheet[base]={t:"s",v:"",f:`IFERROR(IF(OR(${provider}="",${lookup(5)}="CONFLICT"),"",${lookup(2)}),"")`};
    sheet[surcharge]={t:"s",v:"",f:`IFERROR(IF(OR(${kg}="",${base}=""),"",IF(${lookup(5)}="PROGRESSIVE",${progressive},IF(${lookup(5)}="NAYPYITAW",MAX(0,${kg}-3)*1500,ROUNDUP(MAX(0,${kg}-${lookup(3)})*${lookup(4)},0)))),"")`};
    if (sheet[address("collectionOverride",row)]?.v == null || sheet[address("collectionOverride",row)]?.v === "") {
      sheet[address("collectionOverride",row)]={t:"s",v:"",f:`IFERROR(IF(OR(${pay}="",${pay}="EXACT_COLLECTION_AMOUNT",${base}="",${surcharge}="",AND(${pay}<>"DELIVERY_CHARGE_ONLY",${item}="")),"",IF(${pay}="DELIVERY_CHARGE_ONLY",0,${numeric(item)})+IF(${price}="",${base},${numeric(price)})+${surcharge}+${zero(other)}),"")`};
    }
  }
  const lastRow = Math.max(rows.length, MAX_REGISTRATION_UPLOAD_ROWS) + 1;
  const lastColumn = xlsx.utils.encode_col(REGISTRATION_COLUMNS.length + REGISTRATION_AUDIT_HEADERS.length - 1);
  sheet["!ref"] = `A1:${lastColumn}${lastRow}`;
  formatRegistrationAmounts(sheet, lastRow);

  const locationLists: Array<[RegistrationColumn,string,boolean?]> = [
    ["pickupYear","RegistrationPickupYears"],
    ["pickupMonth","RegistrationPickupMonths"],
    ["pickupDay",`INDIRECT(IFERROR(IF(OR(B2="",C2="",--C2<1,--C2>12),"RegistrationBlank","RegistrationPickupDays"&DAY(DATE(B2,C2+1,0))),"RegistrationBlank"))`],
    ["merchantName","RegistrationMerchants"],
    ["merchantId","RegistrationMerchantIds"],
    ["pickupId",eligiblePickupList(2)],
    ["city","RegistrationRegions"],
    ["townshipProvider",`INDIRECT(IFERROR("RegistrationRegion"&MATCH(${address("city",2)},RegistrationRegions,0),"RegistrationBlank"))`],
    ["ward",`INDIRECT(IFERROR("RegistrationWard"&MATCH(${keyFields(2)},RegistrationTownshipKeys,0),"RegistrationBlank"))`],
    ["postalCode",`IFERROR(OFFSET(RegistrationPostalCodes,MATCH(${postalKey(2)},RegistrationPostalKeys,0)-1,0,COUNTIF(RegistrationPostalKeys,${postalKey(2)}),1),RegistrationBlank)`],
    ["streetName",`INDIRECT(IFERROR(VLOOKUP(${postalKey(2)},Locations!$J$1:$K$${Math.max(1,streetLookup.length)},2,FALSE),"RegistrationBlank"))`,true],
    ["paymentType","RegistrationPaymentTypes"],
    ["serviceType","RegistrationServices"],
    ["merchantTier","RegistrationTiers"],
    ["serviceProvider","RegistrationProviders"],
    ["handoffStationCode","RegistrationStationCodes"],
    ["handoffStationName","RegistrationStationNames",true],
    ...handoffLists.map(([key,name]): [RegistrationColumn,string] => [key,name]),
  ];
  // SheetJS CE writes named ranges but has no API for worksheet data validation.
  const cfb = xlsx.CFB ?? (xlsx as typeof xlsx & { default: typeof xlsx }).default.CFB;
  const archive = cfb.read(new Uint8Array(xlsx.write(workbook, { type: "array", bookType: "xlsx" })), { type: "array" });
  const sheetPath = "/xl/worksheets/sheet1.xml";
  const worksheet = cfb.find(archive, sheetPath);
  const xml = new TextDecoder().decode(worksheet.content);
  const rules = locationLists.map(([key, formula, allowCustom]) => {
    const column = col(key);
    const range = `${column}2:${column}${MAX_REGISTRATION_UPLOAD_ROWS + 1}`;
    const escapedFormula = formula.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");
    return `<dataValidation type="list" errorStyle="stop" allowBlank="1" showErrorMessage="${allowCustom ? 0 : 1}" sqref="${range}"><formula1>${escapedFormula}</formula1></dataValidation>`;
  });
  for (const key of ["actualWeight","lengthCm","widthCm","heightCm","packageCount","itemPrice","osSetPrice","cbmSurcharge","otherSurcharge","collectionOverride"] as const) {
    const column=col(key);
    const isWeight=["actualWeight","lengthCm","widthCm","heightCm"].includes(key);
    const positive=isWeight||key==="packageCount";
    const cell=column+"2";
    const number=`VALUE(${cell})`;
    const validation=`AND(${number}${positive?">":">="}0${isWeight?"":`,${number}=INT(${number})`})`.replaceAll(">","&gt;");
    rules.push(`<dataValidation type="custom" errorStyle="stop" allowBlank="1" showErrorMessage="1" sqref="${column}2:${column}${MAX_REGISTRATION_UPLOAD_ROWS+1}"><formula1>IFERROR(${validation},ISTEXT(${cell}))</formula1></dataValidation>`);
  }
  const dateValidation=(range:string) => `<dataValidation type="date" operator="between" errorStyle="stop" allowBlank="1" showErrorMessage="1" sqref="${range}"><formula1>DATE(1900,1,1)</formula1><formula2>DATE(9999,12,31)</formula2></dataValidation>`;
  const validation = `<dataValidations count="${rules.length}">${rules.join("")}</dataValidations>`;
  const validated = xml.replace(/<ignoredErrors>|<\/worksheet>/, (tag) => validation + tag);
  worksheet.content = new TextEncoder().encode(validated);
  worksheet.size = worksheet.content.length;
  const setupPath=`/xl/worksheets/sheet${workbook.SheetNames.indexOf("Batch Setup")+1}.xml`;
  const setupEntry=cfb.find(archive,setupPath);
  const setupXml=new TextDecoder().decode(setupEntry.content);
  const setupValidation=`<dataValidations count="1">${dateValidation("B2")}</dataValidations>`;
  setupEntry.content=new TextEncoder().encode(setupXml.replace(/<ignoredErrors>|<\/worksheet>/,tag=>setupValidation+tag));
  setupEntry.size=setupEntry.content.length;
  const workbookEntry=cfb.find(archive,"/xl/workbook.xml");
  const workbookXml=new TextDecoder().decode(workbookEntry.content);
  const calcSettings='<calcPr calcMode="autoNoTable" fullCalcOnLoad="1" iterate="1" iterateCount="100" iterateDelta="0.001"/>';
  workbookEntry.content=new TextEncoder().encode(/<calcPr\b/.test(workbookXml)
    ?workbookXml.replace(/<calcPr\b[^>]*\/>/,calcSettings)
    :workbookXml.replace("</workbook>",calcSettings+"</workbook>"));
  workbookEntry.size=workbookEntry.content.length;
  styleAlignedRegistration(cfb, archive);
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
