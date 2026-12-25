import { resolvePostalCode, type PostalMatch } from "@/lib/postalCodeResolver";
import { convertMyanmarTownshipToEnglish } from "@/lib/myanmarAddressConverter";

export type DataEntryProviderCode =
  | "BRITIUM"
  | "DK DELIVERY"
  | "NPT BRANCH"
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
    | "NAYPYITAW_BRANCH_SERVICE_AREA"
    | "AWT_APPROVED_SERVICE_AREA"
    | "EXACT_BRITIUM_ROUTE"
    | "OUTSIDE_CORE_ROYAL_DEFAULT"
    | "OUTSIDE_CORE_ROYAL_WITH_ITEM_PRICE"
    | "OUTSIDE_CORE_HIGHWAY_STATION"
    | "UNRESOLVED";
  option: DataEntryProviderTariffOption | null;
  postal: PostalMatch;
};

const PROVIDER_PRIORITY = ["BRITIUM", "NPT BRANCH", "DK DELIVERY", "ROYAL EXPRESS", "H.TERMINAL DROP-OFF", "GRS"];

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

const NAYPYITAW_ROYAL_EXCEPTIONS = keySet([
  "Tatkon", "Tat Kon", "တပ်ကုန်း",
  "Lewe", "Le Way", "လယ်ဝေး",
]);

// DK's approved Mandalay service area is the seven city townships in the
// tariff master. Other townships in Mandalay Region continue to Royal.
const MANDALAY_DK_SERVICE_AREA = keySet([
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
  "Thanlyin", "Syriam", "သန်လျင်",
  "Thongwa", "Thone Gwa", "သုံးခွ",
]);

// Do not make provider selection depend on the asynchronous tariff download.
// These Yangon urban townships are Britium-operated and must be routable as
// soon as an address/postal match identifies them. Hlaingtharya East/West are
// normalized by the postal resolver to the same Britium scope.
const YANGON_BRITIUM_CORE_SERVICE_AREA = keySet([
  "Ahlone", "အလုံ", "Bahan", "ဗဟန်း", "Botahtaung", "ဗိုလ်တထောင်",
  "Dagon", "ဒဂုံ", "Dagon Seikkan", "Dagon Myothit (Seikkan)", "ဒဂုံဆိပ်ကမ်း",
  "Dala", "ဒလ", "Dawbon", "ဒေါပုံ", "East Dagon", "Dagon Myothit (East)", "အရှေ့ဒဂုံ",
  "Hlaing", "လှိုင်", "Hlaingtharya", "Hlaing Tharyar", "Hlaingtharya (East)", "Hlaingtharya (West)", "လှိုင်သာယာ",
  "Insein", "အင်းစိန်", "Kamayut", "ကမာရွတ်", "Kyauktada", "ကျောက်တံတား",
  "Kyimyindaing", "Kyeemyindaing", "ကြည့်မြင်တိုင်", "Lanmadaw", "လမ်းမတော်",
  "Latha", "လသာ", "Mayangone", "Mayangon", "မရမ်းကုန်း", "Mingaladon", "မင်္ဂလာဒုံ",
  "Mingalartaungnyunt", "Mingala Taungnyunt", "မင်္ဂလာတောင်ညွန့်",
  "North Dagon", "Dagon Myothit (North)", "မြောက်ဒဂုံ", "North Okkalapa", "မြောက်ဥက္ကလာပ",
  "Pabedan", "ပန်းဘဲတန်း", "Pazundaung", "ပုဇွန်တောင်", "Sanchaung", "စမ်းချောင်း",
  "Seikkan", "ဆိပ်ကမ်း", "Shwepyitha", "Shwepyithar", "ရွှေပြည်သာ",
  "South Dagon", "Dagon Myothit (South)", "တောင်ဒဂုံ", "South Okkalapa", "တောင်ဥက္ကလာပ",
  "Tamwe", "တာမွေ", "Thaketa", "သာကေတ", "Thingangyun", "သင်္ဃန်းကျွန်း",
  "Yankin", "ရန်ကင်း",
]);

export function stripServiceProviderDecoration(value: unknown): string {
  return String(value ?? "")
    .replace(/[（(]\s*(?:royal(?:\s+express)?|dk(?:\s+delivery)?|grs|npt(?:\s+branch)?|h\.?\s*terminal(?:\s+drop-?off)?)\s*[)）]/gi, " ")
    .replace(/(?:^|[\s/|·,-])(?:royal(?:\s+express)?|dk(?:\s+delivery)?|grs|npt(?:\s+branch)?|h\.?\s*terminal(?:\s+drop-?off)?)(?=$|[\s/|·,-])/gi, " ")
    .replace(/နေပြည်တော်\s*ရုံးခွဲ|မန္တလေး\s*ရုံးခွဲ|ရွိုင်ရယ်(?:\s*အိတ်စပရက်)?|ဒီကေ(?:\s*ဒီလီဗာရီ)?|ဂျီအာရ်အက်စ်|အဝေးပြေး\s*ဂိတ်ချ/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function dataEntryProviderHint(value: unknown): DataEntryProviderCode {
  const source = String(value ?? "").normalize("NFC").toLowerCase();
  if (/h\.?\s*terminal|terminal\s+drop|highway\s+(?:bus\s+)?station|အဝေးပြေး\s*ဂိတ်ချ/.test(source)) return "H.TERMINAL DROP-OFF";
  if (/royal|ရွိုင်ရယ်/.test(source)) return "ROYAL EXPRESS";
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

  return options.filter((option) =>
    keys.has(compactLocationKey(option.destination_name))
      || keys.has(compactLocationKey(option.destination_key)),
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

export function resolveDataEntryServiceProvider(
  townshipValue: unknown,
  deliveryAddress: unknown,
  tariffOptions: DataEntryProviderTariffOption[],
  options: { fallbackUnknownToRoyal?: boolean; itemPrice?: unknown } = {},
): DataEntryProviderRouting {
  const raw = String(townshipValue ?? "").trim();
  const cleanTownship = stripServiceProviderDecoration(raw);
  const postal = resolvePostalCode(deliveryAddress, cleanTownship);
  const awtKey=awtLocationKey(raw);
  if (awtKey) {
    const option=tariffOptions.find(entry=>entry.provider_code.toUpperCase()==="A WERE TAW DELIVERY SERVICE" &&
      (awtLocationKey(entry.destination_name)===awtKey || awtLocationKey(entry.destination_key)===awtKey));
    if (option) return {township:option.destination_name,providerCode:"A WERE TAW DELIVERY SERVICE",routeRegion:"YANGON",deliveryMode:"THIRD_PARTY_TRANSFER",mapRequired:false,stationRequired:false,reason:"AWT_APPROVED_SERVICE_AREA",option,postal};
    // Do not infer a previous provider while the active rate catalog is still loading.
    return {township:raw,providerCode:"",routeRegion:"UNRESOLVED",deliveryMode:"UNRESOLVED",mapRequired:false,stationRequired:false,reason:"UNRESOLVED",option:null,postal};
  }

  const candidateKeys = new Set([
    compactLocationKey(cleanTownship),
    compactLocationKey(postal.township),
    compactLocationKey(postal.townshipMm),
  ].filter(Boolean));
  const exactMatches = matchingTariffs(cleanTownship, postal, tariffOptions);

  let providerCode: DataEntryProviderCode = "";
  let reason: DataEntryProviderRouting["reason"] = "UNRESOLVED";
  let routeRegion: DataEntryRouteRegion = "UNRESOLVED";
  let deliveryMode: DataEntryDeliveryMode = "UNRESOLVED";
  let mapRequired = false;
  let stationRequired = false;
  const recognizedDestination = postal.matchLevel !== "UNRESOLVED"
    || exactMatches.length > 0
    || Boolean(options.fallbackUnknownToRoyal && cleanTownship);

  if ([...candidateKeys].some((candidate) => NAYPYITAW_ROYAL_EXCEPTIONS.has(candidate))) {
    routeRegion = "OUTSIDE_CORE";
    reason = "NAYPYITAW_EXCEPTION_OUTSIDE_CORE";
  } else if ([...candidateKeys].some((candidate) => MANDALAY_DK_SERVICE_AREA.has(candidate))) {
    providerCode = "DK DELIVERY";
    reason = "MANDALAY_DK_SERVICE_AREA";
    routeRegion = "MANDALAY";
    deliveryMode = "DOORSTEP_MAP";
    mapRequired = true;
  } else if ([...candidateKeys].some((candidate) => NAYPYITAW_BRANCH_SERVICE_AREA.has(candidate))) {
    providerCode = "NPT BRANCH";
    reason = "NAYPYITAW_BRANCH_SERVICE_AREA";
    routeRegion = "NAYPYITAW";
    deliveryMode = "DOORSTEP_MAP";
    mapRequired = true;
  } else if ([...candidateKeys].some((candidate) =>
    YANGON_BRITIUM_CORE_SERVICE_AREA.has(candidate)
    || YANGON_BRITIUM_OUTREACH_SERVICE_AREA.has(candidate)
  )) {
    providerCode = "BRITIUM";
    reason = "EXACT_BRITIUM_ROUTE";
    routeRegion = "YANGON";
    deliveryMode = "DOORSTEP_MAP";
    mapRequired = true;
  } else {
    const hintedProvider = dataEntryProviderHint(raw);
    const exact = preferredTariff(exactMatches, hintedProvider);
    const exactProvider = exact?.provider_code.toUpperCase() as DataEntryProviderCode | undefined;
    if (exactProvider === "BRITIUM") {
      providerCode = "BRITIUM";
      reason = "EXACT_BRITIUM_ROUTE";
      routeRegion = "YANGON";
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

  const option = preferredTariff(exactMatches, providerCode);
  const prefersMyanmar = /[\u1000-\u109f]/.test(raw);
  const township = option?.destination_name
    || (prefersMyanmar ? postal.townshipMm : postal.township)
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

export function providerRoutingMessage(route: DataEntryProviderRouting): string {
  switch (route.reason) {
    case "MANDALAY_DK_SERVICE_AREA": return "Mandalay service area · DK Delivery selected automatically.";
    case "NAYPYITAW_BRANCH_SERVICE_AREA": return "Naypyitaw service area · NPT Branch selected automatically.";
    case "NAYPYITAW_EXCEPTION_OUTSIDE_CORE": return "Tatkon / Lewe are outside the NPT Branch area; the item-price routing rule applies.";
    case "AWT_APPROVED_SERVICE_AREA": return "အဝယ်တော် · Approved Britium 40% / delivery partner 60% route.";
    case "EXACT_BRITIUM_ROUTE": return "Britium service area · Britium Express selected automatically.";
    case "OUTSIDE_CORE_ROYAL_DEFAULT": return "Outside Yangon/Britium outreach, Mandalay, and eligible Naypyitaw · Royal Express selected automatically.";
    case "OUTSIDE_CORE_ROYAL_WITH_ITEM_PRICE": return "Outside the active core areas · item price present · Royal Express selected; Google Map is not required.";
    case "OUTSIDE_CORE_HIGHWAY_STATION": return "Outside Yangon, Mandalay, and Naypyitaw · no item price, no address, and no Royal route · choose a highway handoff station.";
    default: return "Enter a recognized township to select its service provider automatically.";
  }
}
