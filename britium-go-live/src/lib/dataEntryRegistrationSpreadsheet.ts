import { appendMasterDataSheet } from "./masterDataWorkbook";
import { registrationMerchantCode, registrationPickupId } from "./dataEntryRegistrationIdentity";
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
  ["serial", "စဉ်\n(Sr.)", ["sr", "serial number"]],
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
  ["deliveryAddress", "လက်ခံသူလိပ်စာ\n(Receiver Address)", ["receiver address", "recipient address", "delivery address", "လက်ခံသူလိပ်စာ"]],
  ["serviceProvider", "ဝန်ဆောင်မှုပေးသူ\n(Service Provider)", ["service provider", "service provider code", "service_provider_code"]],
  ["handoffStationCode", "အဝေးပြေးဂိတ် ကုဒ်\n(Highway Handoff Station Code)", ["highway handoff station code", "handoff_station_code"]],
  ["handoffStationName", "အဝေးပြေးဂိတ် အမည်\n(Highway Handoff Station Name)", ["highway handoff station name", "handoff_station_name"]],
  ["serviceType", "ဝန်ဆောင်မှုအမျိုးအစား\n(Service Type)", ["service type", "ဝန်ဆောင်မှုအမျိုးအစား"]],
  ["merchantTier", "ကုန်သည်အဆင့်\n(Merchant Tier)", ["merchant tier", "customer tier", "ကုန်သည်အဆင့်"]],
  ["paymentType", "ငွေကောက်ခံမှုပုံစံ\n(Payment Type)", ["payment type", "collection type", "ငွေကောက်ခံမှုပုံစံ", "ငွေကောက်ခံပုံ", "amount entry type"]],
  ["actualWeight", "အမှန်တကယ်အလေးချိန် (KG)\n(Actual Weight)", ["actual weight", "weight kg", "weight", "အမှန်တကယ်အလေးချိန်", "weight (kg)"]],
  ["itemPrice", "ကုန်ပစ္စည်းတန်ဖိုး\n(Item Price)", ["item price", "item value", "ကုန်ပစ္စည်းတန်ဖိုး"]],
  ["osSetPrice", "ကုန်သည်သတ်မှတ်ပို့ဆောင်ခ\n(OS Set Price)", ["os set price", "os delivery fee", "merchant delivery fee", "ကုန်သည်သတ်မှတ်ပို့ဆောင်ခ", "delivery charges"]],
  ["exactCollection", "အတိအကျ ကောက်ခံရမည့်ငွေ\n(Exact Collection Amount)", ["exact collection amount", "merchant_stated_total_amount"]],
  ["cbmSurcharge", "ထုထည် အပိုကြေး\n(CBM Surcharge)", ["cbm surcharge"]],
  ["otherSurcharge", "အခြား အပိုကြေး\n(Other Surcharge)", ["other surcharge"]],
  ["remarks", "မှတ်ချက်\n(Remarks)", ["remarks", "remark"]],
  ["wayId", "ပါဆယ်စာရင်းသွင်းစဉ် ID\n(Import Parcel Slot)", ["waybill id", "way id", "pickup way id", "delivery way id", "ပို့ဆောင်ရေး way id", "ပစ်ကပ် id"]],
] as const;

export type RegistrationColumn = typeof REGISTRATION_COLUMNS[number][0];
type Cell = string | number | null | undefined;
export type RegistrationCells = Partial<Record<RegistrationColumn, Cell>>;

export type RegistrationMerchant = {code:string;name:string};
export type RegistrationPickup = {id:string;date:string;code:string;name:string;floor:number;consolidated?:boolean};
export type RegistrationOptions = {
  pickups?: RegistrationPickup[];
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
    hidden:key==="wayId",
    wch: key === "deliveryAddress" || key === "remarks" ? 54 : 29,
  }));
  sheet["!autofilter"] = { ref: sheet["!ref"]! };
  xlsx.utils.book_append_sheet(workbook, sheet, REGISTRATION_SHEET);
  const instructions = xlsx.utils.aoa_to_sheet([
    ["Britium Express Data Entry Registration", "Version 6"],
    ["Upload", "Enter up to 500 parcels per file. Review each draft in Data Entry before saving."],
    ["Start here", options.sample?"Demonstration workbook with fictional merchants and pickups. For live work, download the template inside the signed-in portal.":"Select Pickup Date, then Merchant Name. Merchant ID and a unique eligible Pickup ID fill automatically."],
    ["Multiple pickups", "Use the Pickup ID list to choose the intended pickup when the date and merchant have multiple matches. Select the BBB pickup explicitly for mixed merchants."],
    ["Sr.", "Sr. numbers follow row order. The portal uses an internal parcel slot to match the pickup and parcel sequence."],
    ["Official Way ID", "Leave blank for a new parcel. The system issues DMMDD-MERCHANT-#### using the current allocator. Existing three-digit delivery IDs are supported."],
    ["Pickup ID", "Use the approved PMMDD-CODE-### Pickup ID from the portal. BBB is a pickup container. Always select the original merchant for the row."],
    ["Merchant ID", "Select the original merchant name. Merchant ID fills from the directory; the ID dropdown is available if a formula is cleared."],
    ["Customer phone", "Enter the phone as text. After upload, the portal looks up missing recipient and address details using your authorized records."],
    ["Original Parcel Reference", "Optional merchant-supplied parcel ID. Never reuse it for another parcel."],
    ["Address", "Choose Region, then Township, then Ward from the linked lists. The sheet fills the postal code when the selected ward has one approved code. If there are several, select the correct code from the Postal Code dropdown."],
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
    for (const [ward,matches] of codes) {
      for(const code of matches) postalLookup.push([`${townshipKeys[index]}|${ward}`,code]);
    }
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
    addList(`RegistrationMerchantDay${index+1}`,merchants.filter(merchant=>grouped.has(merchant.code)||consolidated.length).map(merchant=>merchant.label));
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
  locations["!cols"] = [59,4,108,18,4,27,65,14].map(wch=>({wch}));
  xlsx.utils.book_append_sheet(workbook, locations, "Locations");
  workbook.Workbook = { Names:names };

  const col = (key: RegistrationColumn) => xlsx.utils.encode_col(REGISTRATION_COLUMNS.findIndex(([field]) => field === key));
  const address = (key: RegistrationColumn, row: number) => `${col(key)}${row}`;
  const keyFields = (row:number) => `${address("city",row)}&"|"&${address("townshipProvider",row)}`;
  const postalKey=(row:number)=>`${keyFields(row)}&"|"&${address("ward",row)}`;
  const stationRange = `Locations!$F$1:$H$${DATA_ENTRY_HANDOFF_STATIONS.length}`;
  for (let row = 2; row <= MAX_REGISTRATION_UPLOAD_ROWS + 1; row += 1) {
    for (const key of ["pickupDate", "wayId", "pickupId", "officialWayId", "sourceWayId", "merchantName", "merchantId", "recipientPhone", "postalCode"] as const) {
      const cell = address(key,row);
      sheet[cell] = { t:"s", v:String(sheet[cell]?.v ?? ""), z:"@" };
    }
    if (!rows[row-2]) {
      const date=address("pickupDate",row);
      const merchant=address("merchantName",row);
      const code=address("merchantId",row);
      const pickup=address("pickupId",row);
      const recipient=address("recipientPhone",row);
      const reference="'Pickup & Merchants'!";
      sheet[address("serial",row)]={t:"s",v:"",f:`IF(AND(${date}="",${merchant}="",${recipient}=""),"",ROW()-1)`};
      sheet[code]={t:"s",v:"",f:`IF(${merchant}="","",IFERROR(VLOOKUP(${merchant},${reference}$A$2:$B$${Math.max(2,merchants.length+1)},2,FALSE),""))`};
      sheet[pickup]={t:"s",v:"",f:`IF(OR(${date}="",${code}=""),"",IFERROR(VLOOKUP(${date}&"|"&${code},${reference}$D$2:$E$${Math.max(2,uniquePickupRows.length+1)},2,FALSE),""))`};
      sheet[address("wayId",row)]={t:"s",v:"",f:`IF(${pickup}="","",IFERROR(${pickup}&"-"&TEXT(VLOOKUP(${pickup},${reference}$G$2:$H$${Math.max(2,pickups.length+1)},2,FALSE)+COUNTIF($${col("pickupId")}$2:${pickup},${pickup}),"000"),""))`};
      sheet[address("postalCode",row)] = {
        t:"s",v:"",f:`IF(COUNTIF(RegistrationPostalKeys,${postalKey(row)})=1,IFERROR(VLOOKUP(${postalKey(row)},Locations!$C$1:$D$${postalLookup.length},2,FALSE),""),"")`,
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
  sheet["!ref"] = `A1:${col("wayId")}${Math.max(rows.length, MAX_REGISTRATION_UPLOAD_ROWS) + 1}`;

  const locationLists: Array<[RegistrationColumn,string,boolean?]> = [
    ["pickupDate","RegistrationDates"],
    ["merchantName",`INDIRECT(IFERROR("RegistrationMerchantDay"&MATCH(${address("pickupDate",2)},RegistrationDates,0),"RegistrationBlank"))`],
    ["merchantId","RegistrationMerchantIds"],
    ["pickupId",`INDIRECT(IFERROR(VLOOKUP(${address("pickupDate",2)}&"|"&${address("merchantId",2)},RegistrationPickupLookup,2,FALSE),IFERROR("RegistrationBulkDay"&MATCH(${address("pickupDate",2)},RegistrationDates,0),"RegistrationBlank")))`],
    ["city","RegistrationRegions"],
    ["townshipProvider",`INDIRECT(IFERROR("RegistrationRegion"&MATCH(${address("city",2)},RegistrationRegions,0),"RegistrationBlank"))`],
    ["ward",`INDIRECT(IFERROR("RegistrationWard"&MATCH(${keyFields(2)},RegistrationTownshipKeys,0),"RegistrationBlank"))`],
    ["postalCode",`IFERROR(OFFSET(RegistrationPostalCodes,MATCH(${postalKey(2)},RegistrationPostalKeys,0)-1,0,COUNTIF(RegistrationPostalKeys,${postalKey(2)}),1),RegistrationBlank)`],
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
    const escapedFormula = formula.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");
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
  const workbookEntry=cfb.find(archive,"/xl/workbook.xml");
  const workbookXml=new TextDecoder().decode(workbookEntry.content);
  const calcSettings='<calcPr calcMode="auto" fullCalcOnLoad="1"/>';
  workbookEntry.content=new TextEncoder().encode(/<calcPr\b/.test(workbookXml)
    ?workbookXml.replace(/<calcPr\b[^>]*\/>/,calcSettings)
    :workbookXml.replace("</workbook>",calcSettings+"</workbook>"));
  workbookEntry.size=workbookEntry.content.length;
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
