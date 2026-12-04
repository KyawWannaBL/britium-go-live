import { locationChoiceLabel, regionChoices, townshipChoices, wardsForTownship } from "./dataEntryLocationChoices";
import { DATA_ENTRY_HANDOFF_STATIONS, dataEntryHandoffStationCharge } from "./dataEntryServiceProviderRouting";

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
  ["townshipProvider", "မြို့နယ် / ဝန်ဆောင်မှုပေးသူ\n(Township / Service Provider)", ["township / service provider", "township service provider", "delivery township", "township dropdown", "မြို့နယ် / ဝန်ဆောင်မှုပေးသူ", "မြို့နယ်", "township"]],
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
  ["serviceProvider", "ဝန်ဆောင်မှုပေးသူ\n(Service Provider)", ["service provider", "service provider code", "service_provider_code"]],
  ["remarks", "မှတ်ချက်\n(Remarks)", ["remarks", "remark"]],
] as const;

export type RegistrationColumn = typeof REGISTRATION_COLUMNS[number][0];
type Cell = string | number | null | undefined;
export type RegistrationCells = Partial<Record<RegistrationColumn, Cell>>;

export type RegistrationOptions = {
  pickupIds?: string[];
  merchantCodes?: string[];
};

export const REGISTRATION_PROVIDERS = ["BRITIUM", "DK DELIVERY", "MDY BRANCH", "NPT BRANCH", "ROYAL EXPRESS", "H.TERMINAL DROP-OFF", "GRS"];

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
    let value = String(cell ?? "");
    if (typeof cell === "string" && (spreadsheetFormulaPrefix.test(value) || value.startsWith("'"))) value = "'" + value;
    return /[",\r\n]/.test(value) ? '"' + value.replaceAll('"', '""') + '"' : value;
  }).join(",")).join("\r\n");
}

export function registrationCsv(rows: RegistrationCells[]) {
  return spreadsheetCsv(registrationMatrix(rows));
}

export async function registrationXlsx(rows: RegistrationCells[] = [], options: RegistrationOptions = {}) {
  const xlsx = await import("xlsx");
  const workbook = xlsx.utils.book_new();
  const sheet = xlsx.utils.aoa_to_sheet(registrationMatrix(rows));
  sheet["!cols"] = REGISTRATION_COLUMNS.map(([key]) => ({
    wch: key === "deliveryAddress" || key === "remarks" ? 54 : 29,
  }));
  sheet["!autofilter"] = { ref: sheet["!ref"]! };
  xlsx.utils.book_append_sheet(workbook, sheet, REGISTRATION_SHEET);
  const instructions = xlsx.utils.aoa_to_sheet([
    ["Britium Express Data Entry Registration", "Version 4"],
    ["Upload", "Enter up to 500 parcels per file. Review each draft in Data Entry before saving."],
    ["Way ID / Pickup ID", "Choose an eligible Pickup ID or enter its canonical Pickup ID plus parcel sequence. Keep the ID when re-uploading a draft."],
    ["Merchant", "Choose or enter the original merchant name or code on each row, including for a BBB consolidated pickup."],
    ["Customer phone", "Enter the phone as text. After upload, the portal looks up missing recipient and address details using your authorized records."],
    ["Original Parcel Reference", "Optional merchant-supplied parcel ID. Never reuse it for another parcel."],
    ["Address", "Choose Region, then Township, then Ward from the linked lists. The sheet fills the postal code for a recognized ward."],
    ["Portal location search", "Type the start of a place name in Myanmar or English and select a result. The ward list follows the township."],
    ["Predefined fields", "Use the approved dropdowns for Service Type, Payment Type, Merchant Tier, Service Provider, and Highway Handoff Station."],
    ["Provider", "Leave blank to follow routing rules, or select an eligible provider. The portal validates the choice and calculates the approved tariff."],
    ["Collection", "Enter Item Price for item plus delivery. Enter the agreed total, including zero, for exact collection. Leave OS Set Price blank to use the applicable rate."],
    ["Highway station", "Select the code to fill the standard station name and fee. For OTHER, select or enter the actual gate name. Confirm exceptions in the portal."],
    ["Calculated values", "The portal calculates tariffs, COD, and settlement. Keep phone, IDs and postal codes as text if you use CSV."],
  ]);
  instructions["!cols"] = [{ wch: 34 }, { wch: 118 }];
  xlsx.utils.book_append_sheet(workbook, instructions, "Instructions");

  const lists: string[][] = [];
  const names: Array<{Name:string;Ref:string}> = [];
  const postalLookup: string[][] = [];
  const addList = (name: string, values: readonly string[]) => {
    const offset = lists.length;
    lists.push(...(values.length ? values : [""]).map((value) => [value]));
    names.push({ Name:name, Ref:`Locations!$A$${offset+1}:$A$${lists.length}` });
    return name;
  };
  const regions = regionChoices.map(locationChoiceLabel);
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
    for (const [ward,matches] of codes) if (matches.size === 1) postalLookup.push([`${townshipKeys[index]}|${ward}`, [...matches][0]]);
  });
  addList("RegistrationBlank", []);
  addList("RegistrationRegions", regions);
  addList("RegistrationTownshipKeys", townshipKeys);
  addList("RegistrationPaymentTypes", REGISTRATION_AMOUNT_TYPES);
  addList("RegistrationServices", REGISTRATION_SERVICES);
  addList("RegistrationTiers", REGISTRATION_TIERS);
  addList("RegistrationProviders", REGISTRATION_PROVIDERS);
  addList("RegistrationStationCodes", DATA_ENTRY_HANDOFF_STATIONS.map(({code}) => code));
  addList("RegistrationStationNames", DATA_ENTRY_HANDOFF_STATIONS.map(({name}) => name));
  addList("RegistrationPickups", [...new Set(options.pickupIds || [])]);
  addList("RegistrationMerchants", [...new Set(options.merchantCodes || [])]);
  const locations = xlsx.utils.aoa_to_sheet(lists);
  xlsx.utils.sheet_add_aoa(locations, postalLookup, { origin:"C1" });
  xlsx.utils.sheet_add_aoa(locations, DATA_ENTRY_HANDOFF_STATIONS.map(({code,name}) =>
    [code,name,dataEntryHandoffStationCharge(code)]), { origin:"F1" });
  locations["!cols"] = [59,4,108,18,4,27,65,14].map(wch=>({wch}));
  xlsx.utils.book_append_sheet(workbook, locations, "Locations");
  workbook.Workbook = { Names:names };

  const col = (key: RegistrationColumn) => xlsx.utils.encode_col(REGISTRATION_COLUMNS.findIndex(([field]) => field === key));
  const address = (key: RegistrationColumn, row: number) => `${col(key)}${row}`;
  const keyFields = (row:number) => `${address("city",row)}&"|"&${address("townshipProvider",row)}`;
  const stationRange = `Locations!$F$1:$H$${DATA_ENTRY_HANDOFF_STATIONS.length}`;
  for (let row = 2; row <= MAX_REGISTRATION_UPLOAD_ROWS + 1; row += 1) {
    for (const key of ["wayId", "sourceWayId", "merchantName", "recipientPhone", "postalCode"] as const) {
      const cell = address(key,row);
      sheet[cell] = { t:"s", v:String(sheet[cell]?.v ?? ""), z:"@" };
    }
    if (!rows[row-2]) {
      sheet[address("postalCode",row)] = {
        t:"s",v:"",f:`IFERROR(VLOOKUP(${keyFields(row)}&"|"&${address("ward",row)},Locations!$C$1:$D$${postalLookup.length},2,FALSE),"")`,
      };
      const stationCode = address("handoffStationCode",row);
      sheet[address("handoffStationName",row)] = {
        t:"s",v:"",f:`IF(${stationCode}="OTHER","",IFERROR(VLOOKUP(${stationCode},${stationRange},2,FALSE),""))`,
      };
      sheet[address("osSetPrice",row)] = {
        t:"s",v:"",f:`IFERROR(VLOOKUP(${stationCode},${stationRange},3,FALSE),"")`,
      };
    }
  }
  sheet["!ref"] = `A1:${col("remarks")}${Math.max(rows.length, MAX_REGISTRATION_UPLOAD_ROWS) + 1}`;

  const locationLists: Array<[RegistrationColumn,string,boolean?]> = [
    ["wayId","RegistrationPickups",true],
    ["merchantName","RegistrationMerchants",true],
    ["city","RegistrationRegions"],
    ["townshipProvider",`INDIRECT(IFERROR("RegistrationRegion"&MATCH(${address("city",2)},RegistrationRegions,0),"RegistrationBlank"))`],
    ["ward",`INDIRECT(IFERROR("RegistrationWard"&MATCH(${keyFields(2)},RegistrationTownshipKeys,0),"RegistrationBlank"))`],
    ["paymentType","RegistrationPaymentTypes"],
    ["serviceType","RegistrationServices"],
    ["merchantTier","RegistrationTiers"],
    ["serviceProvider","RegistrationProviders"],
    ["handoffStationCode","RegistrationStationCodes"],
    ["handoffStationName","RegistrationStationNames",true],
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
    const escapedFormula = formula.replaceAll("&","&amp;");
    return `<dataValidation type="list" errorStyle="stop" allowBlank="1" showErrorMessage="${allowCustom ? 0 : 1}" sqref="${range}"><formula1>${escapedFormula}</formula1></dataValidation>`;
  });
  for (const key of ["actualWeight","itemPrice","osSetPrice","exactCollection","cbmSurcharge","otherSurcharge"] as const) {
    const column=col(key);
    const isWeight=key==="actualWeight";
    rules.push(`<dataValidation type="${isWeight?"decimal":"whole"}" operator="${isWeight?"greaterThan":"greaterThanOrEqual"}" errorStyle="stop" allowBlank="1" showErrorMessage="1" sqref="${column}2:${column}${MAX_REGISTRATION_UPLOAD_ROWS+1}"><formula1>0</formula1></dataValidation>`);
  }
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
