import { royalTariffDestinationKey } from "./royalTariffDestination.ts";
import { distinctDagonTownship } from "@/lib/distinctDagonTownship";
import { resolvePostalCode, type PostalMatch } from "@/lib/postalCodeResolver";
import { convertMyanmarTownshipToEnglish } from "@/lib/myanmarAddressConverter";

export type DataEntryProviderCode =
  | "BRITIUM"
  | "DK DELIVERY"
  | "MDY BRANCH"
  | "NPT BRANCH"
  | "SKY DELI"
  | "ROYAL EXPRESS"
  | "H.TERMINAL DROP-OFF"
  | "GRS"
  | "A WERE TAW DELIVERY SERVICE"
  | "";

export type DataEntryRouteRegion =
  | "YANGON"
  | "MANDALAY"
  | "NAYPYITAW"
  | "OUTSIDE_CORE"
  | "UNRESOLVED";

export type DataEntryDeliveryMode =
  | "DOORSTEP_MAP"
  | "ROYAL_EXPRESS"
  | "THIRD_PARTY_TRANSFER"
  | "HIGHWAY_BUS_STATION"
  | "UNRESOLVED";

export const DATA_ENTRY_HANDOFF_STATIONS = [
  { code: "AUNG_MINGALAR", name: "Aung Mingalar Highway Bus Station / အောင်မင်္ဂလာအဝေးပြေး" },
  { code: "DAGON_AYAR_THIRI", name: "Dagon Ayar / Dagon Thiri Highway Bus Station / ဒဂုံဧရာ-ဒဂုံသီရိအဝေးပြေး" },
  { code: "OTHER", name: "Other highway station / အခြားအဝေးပြေးဂိတ်" },
] as const;

export function dataEntryHandoffStationCharge(code: unknown): number | null {
  const stationCode = String(code ?? "").trim().toUpperCase();
  if (stationCode === "AUNG_MINGALAR") return 3000;
  if (stationCode === "DAGON_AYAR_THIRI" || stationCode === "OTHER") return 4000;
  return null;
}

export type DataEntryProviderTariffOption = {
  destination_key: string;
  destination_name: string;
  provider_code: string;
  [key: string]: unknown;
};

export type DataEntryProviderRouting = {
  township: string;
  providerCode: DataEntryProviderCode;
  routeRegion: DataEntryRouteRegion;
  deliveryMode: DataEntryDeliveryMode;
  mapRequired: boolean;
  stationRequired: boolean;
  reason:
    | "NAYPYITAW_EXCEPTION_OUTSIDE_CORE"
    | "MANDALAY_DK_SERVICE_AREA"
    | "MANDALAY_BRANCH_SERVICE_AREA"
    | "NAYPYITAW_BRANCH_SERVICE_AREA"
    | "NAYPYITAW_SKY_DELI_SERVICE_AREA"
    | "EXPLICIT_ROYAL_DAGON"
    | "AWT_APPROVED_SERVICE_AREA"
    | "EXACT_BRITIUM_ROUTE"
    | "OUTSIDE_CORE_ROYAL_DEFAULT"
    | "OUTSIDE_CORE_ROYAL_WITH_ITEM_PRICE"
    | "OUTSIDE_CORE_HIGHWAY_STATION"
    | "UNRESOLVED";
  option: DataEntryProviderTariffOption | null;
  postal: PostalMatch;
};

const PROVIDER_PRIORITY = ["BRITIUM", "SKY DELI", "NPT BRANCH", "MDY BRANCH", "DK DELIVERY", "ROYAL EXPRESS", "H.TERMINAL DROP-OFF", "GRS"];

// The partner coverage is deliberately limited to the three MD-approved routes.
function awtLocationKey(value: unknown): string {
  const key=String(value??"").normalize("NFC").toLowerCase()
    .replace(/\(\s*(?:royal(?:\s+express)?|အဝယ်တော်)\s*\)/gi,"")
    .replace(/(?:မြို့နယ်|မြို့|township|city)/gi,"")
    .replace(/[\s()（）.,၊။_-]+/g,"");
  if (["မှော်ဘီ","hmawbi"].includes(key)) return "hmawbi";
  if (["လှည်းကူး","hlegu","hlegoo"].includes(key)) return "hlegu";
  if (["ထောက်ကြန့်","ထောက်ကြံ့","htaukkyant","htaukkyan","htautkyant","taukkyan","taukkyant"].includes(key)) return "htauk-kyant";
  return "";
}

function compactLocationKey(value: unknown): string {
  return convertMyanmarTownshipToEnglish(stripServiceProviderDecoration(value))
    .normalize("NFC")
    .toLowerCase()
    .replace(/\b(?:township|town|city|region|union\s+territory)\b/g, " ")
    .replace(/(?:မြို့နယ်|မြို့|တိုင်းဒေသကြီး|ပြည်ထောင်စုနယ်မြေ)/g, " ")
    .replace(/[^a-z0-9\u1000-\u109f]+/g, "");
}

function keySet(values: readonly string[]): Set<string> {
  return new Set(values.map(compactLocationKey).filter(Boolean));
}

// Current provider master covers Tatkon, Lewe and Elar through SKY DELI.
const NAYPYITAW_SKY_OUTREACH = keySet([
  "Tatkon", "Tat Kon", "Tatkone", "တပ်ကုန်း",
  "Lewe", "Le Way", "လယ်ဝေး",
  "Elar", "Ayelar", "ဧလာ", "အေလာ", "ေအလာ",
]);

// Britium Mandalay Branch Office serves the seven city townships in the
// tariff master. Other townships in Mandalay Region continue to Royal.
const MANDALAY_BRANCH_SERVICE_AREA = keySet([
  "Mandalay", "မန္တလေး",
  "Aungmyaythazan", "Aung Myay Thar Zan", "အောင်မြေသာစံ",
  "Chanayethazan", "Chan Aye Thar Zan", "ချမ်းအေးသာစံ",
  "Mahaaungmyay", "Maha Aung Myay", "မဟာအောင်မြေ",
  "Chanmyathazi", "Chan Mya Thar Si", "ချမ်းမြသာစည်",
  "Pyigyitagon", "Pyi Gyi Tagon", "ပြည်ကြီးတံခွန်",
  "Amarapura", "အမရပူရ",
  "Patheingyi", "Pathein Gyi", "ပုသိမ်ကြီး",
]);

const NAYPYITAW_BRANCH_SERVICE_AREA = keySet([
  "Naypyitaw", "Nay Pyi Taw", "Naypyidaw", "နေပြည်တော်",
  "Za Bu Thi Ri", "Zabuthiri", "ဇမ္ဗူသီရိ",
  "Pyinmana", "ပျဉ်းမနား",
  "Zay Yar Thi Ri", "Zeyathiri", "ဇေယျာသီရိ",
  "Det Khi Na Thi Ri", "Dekkhinathiri", "ဒက္ခိဏသီရိ",
  "Poke Ba Thi Ri", "Pobbathiri", "ပုဗ္ဗသီရိ",
  "Oke Ta Ra Thi Ri", "Ottarathiri", "ဥတ္တရသီရိ",
]);

// These Yangon outreach townships must route to Britium even while the tariff
// catalog is still loading. Other configured Britium outreach tariffs continue
// to be recognized by the exact-tariff branch below.
const YANGON_BRITIUM_OUTREACH_SERVICE_AREA = keySet([
  "Hmawbi", "Hmaw Bi", "မှော်ဘီ",
  "Yangon", "Rangoon", "ရန်ကုန်",
  "Mingaladon", "မင်္ဂလာဒုံ",
  "Hlaing Tharyar", "Hlaing Thayar", "Hlaing Thaya", "Hlaingtharya (East)", "Hlaingtharya (West)",
  "လှိုင်သာယာ", "လှိုင်သာယာ (အရှေ့)", "လှိုင်သာယာ (အနောက်)",
  "Thanlyin", "Syriam", "သန်လျင်",
  "Thongwa", "Thone Gwa", "သုံးခွ",
]);

const SKY_TARIFF_ALIASES: Array<[string,Set<string>]> = [
  ["နေပြည်တော်",keySet(["Naypyitaw","Nay Pyi Taw","Naypyidaw","နေပြည်တော်"])],
  ["ဇမ္ဗူသီရိ",keySet(["Za Bu Thi Ri","Zabuthiri","ဇမ္ဗူသီရိ"])],
  ["ပျဉ်းမနား",keySet(["Pyinmana","ပျဉ်းမနား"])],
  ["ဇေယျာသီရိ",keySet(["Zay Yar Thi Ri","Zeyathiri","ဇေယျာသီရိ"])],
  ["ဒက္ခိဏသီရိ",keySet(["Det Khi Na Thi Ri","Dekkhinathiri","ဒက္ခိဏသီရိ"])],
  ["ပုဗ္ဗသီရိ",keySet(["Poke Ba Thi Ri","Pobbathiri","ပုဗ္ဗသီရိ"])],
  ["ဥတ္တရသီရိ",keySet(["Oke Ta Ra Thi Ri","Ottarathiri","ဥတ္တရသီရိ"])],
  ["တပ်ကုန်း-sky",keySet(["Tatkon","Tat Kon","Tatkone","တပ်ကုန်း"])],
  ["လယ်ဝေး-sky",keySet(["Lewe","Le Way","လယ်ဝေး"])],
  ["အေလာ",keySet(["Elar","Ayelar","ဧလာ","အေလာ","ေအလာ"])],
];

const YANGON_BRITIUM_CORE_SERVICE_AREA = keySet([
  // Approved direct-routing core townships from the active Britium tariff master.
  // Do not guess Royal during a catalog refresh. Explicit partner exceptions
  // (AWT and configured Dagon routes) are evaluated first.
  "Ahlone", "အလုံ", "Bahan", "ဗဟန်း", "Botataung", "ဗိုလ်တထောင်",
  "Dawbon", "ဒေါပုံ", "Hlaing", "လှိုင်", "Insein", "အင်းစိန်",
  "Kamayut", "ကမာရွတ်", "Kyauktada", "ကျောက်တံတား", "Kyeemyindaing", "ကြည့်မြင်တိုင်",
  "Lanmadaw", "လမ်းမတော်", "Latha", "လသာ", "Mayangone", "မရမ်းကုန်း",
  "Mingala Taungnyunt", "မင်္ဂလာတောင်ညွန့်", "North Okkalapa", "မြောက်ဥက္ကလာပ",
  "Pabedan", "ပန်းဘဲတန်း", "Pazundaung", "ပုဇွန်တောင်", "Sanchaung", "San Chaung", "စမ်းချောင်း",
  "Shwepyitha", "ရွှေပြည်သာ", "South Okkalapa", "တောင်ဥက္ကလာပ",
  "Tamwe", "တာမွေ", "Thaketa", "သာကေတ", "Thingangyun", "သင်္ဃန်းကျွန်း", "Yankin", "ရန်ကင်း",
]);

export function stripServiceProviderDecoration(value: unknown): string {
  return String(value ?? "")
    .replace(/[（(]\s*(?:royal(?:\s+express)?|dk(?:\s+delivery)?|grs|sky\s+deli|npt(?:\s+branch)?|h\.?\s*terminal(?:\s+drop-?off)?)\s*[)）]/gi, " ")
    .replace(/(?:^|[\s/|·,-])(?:royal(?:\s+express)?|dk(?:\s+delivery)?|grs|sky\s+deli|npt(?:\s+branch)?|h\.?\s*terminal(?:\s+drop-?off)?)(?=$|[\s/|·,-])/gi, " ")
    .replace(/နေပြည်တော်\s*ရုံးခွဲ|မန္တလေး\s*ရုံးခွဲ|ရွိုင်ရယ်(?:\s*အိတ်စပရက်)?|ဒီကေ(?:\s*ဒီလီဗာရီ)?|ဂျီအာရ်အက်စ်|အဝေးပြေး\s*ဂိတ်ချ/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function dataEntryProviderHint(value: unknown): DataEntryProviderCode {
  const source = String(value ?? "").normalize("NFC").toLowerCase();
  if (/h\.?\s*terminal|terminal\s+drop|highway\s+(?:bus\s+)?station|အဝေးပြေး\s*ဂိတ်ချ/.test(source)) return "H.TERMINAL DROP-OFF";
  if (/sky\s+deli/.test(source)) return "SKY DELI";
  if (/royal|ရွိုင်ရယ်/.test(source)) return "ROYAL EXPRESS";
  if (/mandalay\s+branch(?:\s+office)?|မန္တလေး\s*ရုံးခွဲ/i.test(source)) return "MDY BRANCH";
  if (/(?:^|[^a-z])dk(?:[^a-z]|$)|ဒီကေ/.test(source)) return "DK DELIVERY";
  if (/(?:^|[^a-z])npt(?:\s+branch)?(?:[^a-z]|$)|နေပြည်တော်\s*ရုံးခွဲ/.test(source)) return "NPT BRANCH";
  if (/(?:^|[^a-z])grs(?:[^a-z]|$)|ဂျီအာရ်အက်စ်/.test(source)) return "GRS";
  if (/britium/.test(source)) return "BRITIUM";
  return "";
}

function matchingTariffs(
  rawTownship: unknown,
  postal: PostalMatch,
  options: DataEntryProviderTariffOption[],
): DataEntryProviderTariffOption[] {
  const keys = new Set([
    compactLocationKey(rawTownship),
    compactLocationKey(postal.township),
    compactLocationKey(postal.townshipMm),
  ].filter(Boolean));

  const royalKey = royalTariffDestinationKey(rawTownship);
  return options.filter((option) =>
    keys.has(compactLocationKey(option.destination_name))
      || keys.has(compactLocationKey(option.destination_key))
      || (option.provider_code === "ROYAL EXPRESS" && Boolean(royalKey)
        && royalTariffDestinationKey(option.destination_name) === royalKey),
  );
}

function preferredTariff(
  matches: DataEntryProviderTariffOption[],
  providerCode: DataEntryProviderCode,
): DataEntryProviderTariffOption | null {
  if (providerCode) {
    return matches.find((option) => option.provider_code.toUpperCase() === providerCode) || null;
  }

  const priority = (providerCodeValue: string) => {
    const index = PROVIDER_PRIORITY.indexOf(providerCodeValue.toUpperCase());
    return index < 0 ? PROVIDER_PRIORITY.length : index;
  };
  return [...matches].sort((left, right) => priority(left.provider_code)-priority(right.provider_code))[0] || null;
}

function explicitAddressArea(address: unknown): string {
  const recipient=String(address ?? "").replace(/\[\s*sender\s*:[^\]]*\]/gi,"");
  const city=/(?:^|[\s,၊;။])(?:မန္တလေး(?:မြို့)?|Mandalay(?: City)?)(?=$|[\s,၊;။])/i.test(recipient);
  const ayeyarwady=/ဧရာဝတီတိုင်း(?:ဒေသကြီး)?|\b(?:Ayeyarwady|Ayeyarwaddy|Irrawaddy)\s+Region\b/i.test(recipient);
  if(city && !ayeyarwady) return "မန္တလေး";
  if(ayeyarwady && !city) return "ဧရာဝတီတိုင်း";
  return "";
}

function computeDataEntryServiceProvider(
  townshipValue: unknown,
  deliveryAddress: unknown,
  tariffOptions: DataEntryProviderTariffOption[],
  options: { fallbackUnknownToRoyal?: boolean; itemPrice?: unknown; ward?: unknown; postalCode?: unknown; region?: unknown; requestedProvider?: unknown } = {},
): DataEntryProviderRouting {
  const raw = String(townshipValue ?? "").trim();
  let cleanTownship = stripServiceProviderDecoration(raw);
  const dagonTownship = distinctDagonTownship(cleanTownship, deliveryAddress);
  if (dagonTownship) cleanTownship = dagonTownship;
  const postal = resolvePostalCode(deliveryAddress, cleanTownship, options);
  if (/^unknown$/i.test(raw)) return {township:"Unknown",providerCode:"",routeRegion:"UNRESOLVED",deliveryMode:"UNRESOLVED",mapRequired:false,stationRequired:false,reason:"UNRESOLVED",option:null,postal};
  if (/^(ဂိတ်ချ|H\.TERMINAL DROP-OFF|highway terminal drop-off)$/i.test(raw)) return {township:"ဂိတ်ချ",providerCode:"H.TERMINAL DROP-OFF",routeRegion:"OUTSIDE_CORE",deliveryMode:"HIGHWAY_BUS_STATION",mapRequired:false,stationRequired:true,reason:"OUTSIDE_CORE_HIGHWAY_STATION",option:null,postal};

  const awtKey=awtLocationKey(raw);
  if (awtKey && String(options.requestedProvider||"").toUpperCase()!=="H.TERMINAL DROP-OFF") {
    const option=tariffOptions.find(entry=>entry.provider_code.toUpperCase()==="A WERE TAW DELIVERY SERVICE" &&
      (awtLocationKey(entry.destination_name)===awtKey || awtLocationKey(entry.destination_key)===awtKey));
    if (option) return {township:option.destination_name,providerCode:"A WERE TAW DELIVERY SERVICE",routeRegion:"YANGON",deliveryMode:"THIRD_PARTY_TRANSFER",mapRequired:false,stationRequired:false,reason:"AWT_APPROVED_SERVICE_AREA",option,postal};
    // Do not infer a previous provider while the active rate catalog is still loading.
    return {township:raw,providerCode:"",routeRegion:"UNRESOLVED",deliveryMode:"UNRESOLVED",mapRequired:false,stationRequired:false,reason:"UNRESOLVED",option:null,postal};
  }

  if(!raw && postal.matchLevel==="UNRESOLVED") cleanTownship=explicitAddressArea(deliveryAddress);
  const isAyeyarwadyRegion=/^(ဧရာဝတီတိုင်း(?:ဒေသကြီး)?|(?:Ayeyarwady|Ayeyarwaddy|Irrawaddy) Region)$/i.test(cleanTownship);
  const inputKey=compactLocationKey(cleanTownship);
  const directMatches=tariffOptions.filter(option=>[compactLocationKey(option.destination_name),compactLocationKey(option.destination_key)].includes(inputKey)&&Boolean(inputKey));
  const explicitTownship=Boolean(dagonTownship)||directMatches.length>0||[NAYPYITAW_SKY_OUTREACH,MANDALAY_BRANCH_SERVICE_AREA,NAYPYITAW_BRANCH_SERVICE_AREA,YANGON_BRITIUM_OUTREACH_SERVICE_AREA,YANGON_BRITIUM_CORE_SERVICE_AREA].some(set=>set.has(inputKey));
  const candidateKeys = new Set((explicitTownship
    ? [inputKey]
    : [inputKey,compactLocationKey(postal.township),compactLocationKey(postal.townshipMm)]).filter(Boolean));
  const fullRoyalNames = ["ဒဂုံမြို့သစ်တောင်ပိုင်းမြို့နယ်","ဒဂုံမြို့သစ်အရှေ့ပိုင်းမြို့နယ်","ဒဂုံမြို့သစ်မြောက်ပိုင်းမြို့နယ်","ဒဂုံဆိပ်ကမ်းမြို့သစ်"];
  const fullLabelKey = (value: unknown) => String(value ?? "").normalize("NFC").replace(/\s+/g,"");
  const fullRoyal = fullRoyalNames.includes(fullLabelKey(raw)) ? tariffOptions.find(option => option.provider_code === "ROYAL EXPRESS" && fullLabelKey(option.destination_name) === fullLabelKey(raw)) : undefined;
  const exactMatches = explicitTownship?directMatches:matchingTariffs(cleanTownship, postal, tariffOptions);
  if (fullRoyal && !exactMatches.includes(fullRoyal)) exactMatches.push(fullRoyal);

  let providerCode: DataEntryProviderCode = "";
  let reason: DataEntryProviderRouting["reason"] = "UNRESOLVED";
  let routeRegion: DataEntryRouteRegion = "UNRESOLVED";
  let deliveryMode: DataEntryDeliveryMode = "UNRESOLVED";
  let mapRequired = false;
  let stationRequired = false;
  const recognizedDestination = isAyeyarwadyRegion || postal.matchLevel !== "UNRESOLVED"
    || exactMatches.length > 0;

  const requested = String(options.requestedProvider || dataEntryProviderHint(raw)).trim().toUpperCase();
  const explicitRoyalDagon = requested === "ROYAL EXPRESS" && Boolean(fullRoyal || (dagonTownship && dagonTownship !== "ဒဂုံ" && preferredTariff(exactMatches, "ROYAL EXPRESS")));
  if (explicitRoyalDagon) {
    providerCode = "ROYAL EXPRESS";
    reason = "EXPLICIT_ROYAL_DAGON";
    routeRegion = "YANGON";
    deliveryMode = "ROYAL_EXPRESS";
  } else if ([...candidateKeys].some((candidate) => NAYPYITAW_SKY_OUTREACH.has(candidate))) {
    providerCode = "SKY DELI";
    reason = "NAYPYITAW_SKY_DELI_SERVICE_AREA";
    routeRegion = "NAYPYITAW";
    deliveryMode = "DOORSTEP_MAP";
    mapRequired = true;
  } else if ([...candidateKeys].some((candidate) => MANDALAY_BRANCH_SERVICE_AREA.has(candidate))) {
    providerCode = "MDY BRANCH";
    reason = "MANDALAY_BRANCH_SERVICE_AREA";
    routeRegion = "MANDALAY";
    deliveryMode = "DOORSTEP_MAP";
    mapRequired = true;
  } else if ([...candidateKeys].some((candidate) => NAYPYITAW_BRANCH_SERVICE_AREA.has(candidate))) {
    providerCode = "SKY DELI";
    reason = "NAYPYITAW_SKY_DELI_SERVICE_AREA";
    routeRegion = "NAYPYITAW";
    deliveryMode = "DOORSTEP_MAP";
    mapRequired = true;
  } else if (dagonTownship || [...candidateKeys].some((candidate) => YANGON_BRITIUM_OUTREACH_SERVICE_AREA.has(candidate)) ||
    ([...candidateKeys].some(candidate=>YANGON_BRITIUM_CORE_SERVICE_AREA.has(candidate))
      && (exactMatches.length===0 || Boolean(preferredTariff(exactMatches,"BRITIUM"))))) {
    providerCode = "BRITIUM";
    reason = "EXACT_BRITIUM_ROUTE";
    routeRegion = "YANGON";
    deliveryMode = "DOORSTEP_MAP";
    mapRequired = true;
  } else {
    const hintedProvider = dataEntryProviderHint(raw);
    // Prefer an active Britium tariff over a stale provider label on a draft/import.
    const exact = preferredTariff(exactMatches, "BRITIUM") || preferredTariff(exactMatches, hintedProvider) || preferredTariff(exactMatches, "");
    const exactProvider = exact?.provider_code.toUpperCase() as DataEntryProviderCode | undefined;
    if (exactProvider === "BRITIUM") {
      providerCode = "BRITIUM";
      reason = "EXACT_BRITIUM_ROUTE";
      routeRegion = "YANGON";
      deliveryMode = "DOORSTEP_MAP";
      mapRequired = true;
    } else if (exactProvider === "MDY BRANCH" && /^MDY-[LMRZ]\d{2}-A\d+$/i.test(String(exact?.destination_key || ""))) {
      // A labelled rate is an explicit operator choice, not a geographic alias.
      providerCode = "MDY BRANCH";
      reason = "MANDALAY_BRANCH_SERVICE_AREA";
      routeRegion = "MANDALAY";
      deliveryMode = "DOORSTEP_MAP";
      mapRequired = true;
    } else if (recognizedDestination) {
      routeRegion = "OUTSIDE_CORE";
    }
  }

  if (routeRegion === "OUTSIDE_CORE") {
    const hintedProvider = dataEntryProviderHint(raw);
    const royalAvailable = hintedProvider === "ROYAL EXPRESS"
      || exactMatches.some((match) => match.provider_code.toUpperCase() === "ROYAL EXPRESS");
    const hasItemPrice = Number(options.itemPrice) > 0;
    const hasAddress = String(deliveryAddress ?? "").trim().length > 0;
    if (!hasItemPrice && !hasAddress && !royalAvailable) {
      providerCode = "H.TERMINAL DROP-OFF";
      deliveryMode = "HIGHWAY_BUS_STATION";
      reason = "OUTSIDE_CORE_HIGHWAY_STATION";
      stationRequired = true;
    } else {
      providerCode = "ROYAL EXPRESS";
      deliveryMode = "ROYAL_EXPRESS";
      reason = hasItemPrice ? "OUTSIDE_CORE_ROYAL_WITH_ITEM_PRICE" : "OUTSIDE_CORE_ROYAL_DEFAULT";
    }
  }

  const skyTariffKey = providerCode==="SKY DELI"
    ? SKY_TARIFF_ALIASES.find(([,aliases])=>[...candidateKeys].some(k=>aliases.has(k)))?.[0] : undefined;
  const option = explicitRoyalDagon && fullRoyal ? fullRoyal : preferredTariff(exactMatches, providerCode)
    || (skyTariffKey ? tariffOptions.find(t=>t.provider_code==="SKY DELI" && t.destination_key===skyTariffKey) || null : null);
  const prefersMyanmar = /[\u1000-\u109f]/.test(raw || String(deliveryAddress ?? ""));
  const township = explicitRoyalDagon && option ? option.destination_name : dagonTownship || option?.destination_name
    || (explicitTownship ? cleanTownship : (prefersMyanmar ? postal.townshipMm : postal.township))
    || cleanTownship;

  return {
    township,
    providerCode,
    routeRegion,
    deliveryMode,
    mapRequired,
    stationRequired,
    reason,
    option,
    postal,
  };
}

const routingCache = new WeakMap<DataEntryProviderTariffOption[], Map<string, DataEntryProviderRouting>>();
export function resolveDataEntryServiceProvider(
  township: unknown, address: unknown, tariffs: DataEntryProviderTariffOption[],
  options: { fallbackUnknownToRoyal?: boolean; itemPrice?: unknown; ward?: unknown; postalCode?: unknown; region?: unknown; requestedProvider?: unknown } = {},
): DataEntryProviderRouting {
  let cache = routingCache.get(tariffs);
  if (!cache) { cache = new Map(); routingCache.set(tariffs, cache); }
  const key = JSON.stringify([township, address, options.itemPrice, options.ward, options.postalCode, options.region, options.requestedProvider]);
  const existing = cache.get(key);
  if (existing) return existing;
  const result = computeDataEntryServiceProvider(township, address, tariffs, options);
  if (cache.size >= 1024) cache.delete(cache.keys().next().value!);
  cache.set(key, result);
  return result;
}

/** Distinguish the branch operating provider from independent outsourced DK Delivery. */
export function serviceProviderOfficeLabel(providerCode: unknown, fallback?: unknown): string {
  const code = String(providerCode ?? "").trim().toUpperCase().replace(/_/g, " ");
  if (code === "MDY BRANCH" || code === "BRITIUM MDY BRANCH" || code === "MANDALAY BRANCH") {
    return "Mandalay Branch Office";
  }
  return String(fallback ?? providerCode ?? "").trim();
}

export function providerRoutingMessage(route: DataEntryProviderRouting): string {
  switch (route.reason) {
    case "MANDALAY_BRANCH_SERVICE_AREA": return "Mandalay service area · Britium Mandalay Branch Office selected automatically.";
    case "NAYPYITAW_BRANCH_SERVICE_AREA": return "Naypyitaw service area · NPT Branch selected automatically.";
    case "NAYPYITAW_SKY_DELI_SERVICE_AREA": return "Naypyitaw service area · Sky Deli selected automatically from the active provider master.";
    case "NAYPYITAW_EXCEPTION_OUTSIDE_CORE": return "Tatkon / Lewe are outside the NPT Branch area; the item-price routing rule applies.";
    case "AWT_APPROVED_SERVICE_AREA": return "အဝယ်တော် · Approved Britium 40% / delivery partner 60% route.";
    case "EXPLICIT_ROYAL_DAGON": return "Royal Express explicitly selected for this Dagon township.";
    case "EXACT_BRITIUM_ROUTE": return "Britium service area · Britium Express selected automatically.";
    case "OUTSIDE_CORE_ROYAL_DEFAULT": return "Outside Yangon/Britium outreach, Mandalay, and eligible Naypyitaw · Royal Express selected automatically.";
    case "OUTSIDE_CORE_ROYAL_WITH_ITEM_PRICE": return "Outside the active core areas · item price present · Royal Express selected; Google Map is not required.";
    case "OUTSIDE_CORE_HIGHWAY_STATION": return "Outside Yangon, Mandalay, and Naypyitaw · no item price, no address, and no Royal route · choose a highway handoff station.";
    default: return "Enter a recognized township to select its service provider automatically.";
  }
}
