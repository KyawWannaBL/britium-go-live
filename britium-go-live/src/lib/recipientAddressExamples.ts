// Address corrections supplied by Operations. Match the full label and keep
// additions such as named landmarks scoped to that exact address.
export const approvedAddressExamples = [
  ["ဉယျာဉ်လမ်း၊ဖောင်ကြီး၊ လှည်းကူး", "ဥယျာဉ်လမ်း၊ ဖောင်ကြီး၊ လှည်းကူးမြို့နယ်၊ ရန်ကုန်တိုင်းဒေသကြီး", "လှည်းကူး|Hlegu"],
  ["No.20, 2nd floor , 65th, a9a bank, The coner Of U chit mg road and 165 road, Tamwe Tsp", "အမှတ် (၂၀)၊ (၂) လွှာ (ဒုတိယထပ်)၊ (AYA Bank အနီး)၊ ဦးချစ်မောင်လမ်း နှင့် (၁၆၅) လမ်းထောင့်၊ တာမွေမြို့နယ်", "တာမွေ|Tamwe"],
  ["မုဒုံမြို့၊ ဂိတ်ချ (မျိုးဆက်သစ်ကားဂိတ်)", "(မျိုးဆက်သစ် ကားဂိတ်သို့ ချပေးရန်)၊ မုဒုံမြို့နယ်၊ မွန်ပြည်နယ်", "မုဒုံ|Mudon"],
  ["ကမ်းနားအလယ်၊ ကံသာ (၁)လမ်းထိပ်၊ အင်းစိန်", "ကံသာ (၁) လမ်းထိပ်၊ ကမ်းနား (အလယ်) ရပ်ကွက်၊ အင်းစိန်မြို့နယ်", "အင်းစိန်|Insein"],
  ["အနောက်ပိုင်းတက္ကသိုလ်ထိန်နှစ်ပင်ရွာ၊ ထန်းတပင်", "အနောက်ပိုင်းတက္ကသိုလ်၊ ထိန်နှစ်ပင်ရွာ၊ ထန်းတပင်မြို့နယ်၊ ရန်ကုန်တိုင်းဒေသကြီး", "ထန်းတပင်|Htantabin|Htan Ta Pin"],
  ["No. (77b), ahthaka (25)st, in front of BEPS (15),south oakalapa", "အမှတ် (77B)၊ အဿက (၂၅) လမ်း၊ (အ.မ.က (၁၅) ကျောင်းရှေ့)၊ တောင်ဥက္ကလာပမြို့နယ်", "တောင်ဥက္ကလာပ|South Okkalapa|South Oakalapa"],
  ["KMD ပန်းဆိုးတန်းအလယ်ဘလောက်", "KMD၊ ပန်းဆိုးတန်းလမ်း (အလယ်ဘလောက်)၊ ကျောက်တံတားမြို့နယ်", "ကျောက်တံတား|Kyauktada"],
  ["No.(79), Phone gyi Street, Lanmadaw Tsp", "အမှတ် (၇၉)၊ ဘုန်းကြီးလမ်း၊ လမ်းမတော်မြို့နယ်", "လမ်းမတော်|Lanmadaw"],
  ["No.169, insein road, hlaing tsp", "အမှတ် (၁၆၉)၊ အင်းစိန်လမ်း၊ လှိုင်မြို့နယ်", "လှိုင်|Hlaing"],
  ["P&K Beauty & Cosmetic ၊ ရွှေကြာပင်၊ နေပြည်တော်", "P&K Beauty & Cosmetic၊ ရွှေကြာပင်ရပ်ကွက်၊ ဇမ္ဗူသီရိမြို့နယ်၊ နေပြည်တော်", "ဇမ္ဗူသီရိ|Zabuthiri|Zambuthiri|နေပြည်တော်|Naypyitaw"],
  ["FMI City Mark Season , လှိုင်သာယာ", "FMI City (City Mart / Seasons)၊ လှိုင်သာယာမြို့နယ်", "လှိုင်သာယာ|လှိုင်သာယာအရှေ့ပိုင်း|လှိုင်သာယာအနောက်ပိုင်း|Hlaing Tharyar|Hlaingthaya"],
  ["အမှတ် (၃၅)၊ (၁၆၅) လမ်း (လမ်းရှည်)၊ တာမွေမြို့နယ်", "ရွှေလက်ဆောင် mini bank၊ တိုက်အမှတ် (၃၅)၊ (၁၆၅) လမ်း (လမ်းရှည်)၊ တာမွေမြို့နယ်", "တာမွေ|Tamwe"],
  ["အမှတ် (၃၇)၊ ပုသိမ်ညွန့်ရပ်ကွက် (၅)လမ်း၊ မင်္ဂလာတောင်ညွန့်", "အမှတ် (၃၇)၊ ပုသိမ်ညွန့် (၅) လမ်း၊ ပုသိမ်ညွန့်ရပ်ကွက်၊ မင်္ဂလာတောင်ညွန့်မြို့နယ်", "မင်္ဂလာတောင်ညွန့်|Mingala Taungnyunt|Mingalar Taung Nyunt"],
  ["အမှတ် (၁၄၇၅)၊ ဓမ္မာရုံလမ်းသွယ် (၂)လမ်း၊ ရဲစုတောင်ရပ်ကွက်၊ ထောက်ကြန့်", "အမှတ် (၁၄၇၅)၊ ဓမ္မာရုံလမ်းသွယ် (၂) လမ်း၊ ရဲစု (တောင်) ရပ်ကွက်၊ ထောက်ကြန့်၊ မင်္ဂလာဒုံမြို့နယ်", "မင်္ဂလာဒုံ|Mingaladon|ထောက်ကြန့်|Htauk Kyant"],
  ["အမှတ် (၂၀/၂၁)၊ ပြည်ရိပ်မွန်၊ (၇)ရပ်ကွက်၊ ကမာရွတ်", "ပြည်ရိပ်မွန် အိမ်ရာ၊ အမှတ် (၂၀/၂၁)၊ (၇) ရပ်ကွက်၊ ကမာရွတ်မြို့နယ်", "ကမာရွတ်|Kamayut"],
  ["အမှတ် (၈၆)၊ (၁၀၄)လမ်း၊ အမှတ် (၁၀) ကျောင်းထောင့်၊ မန္တလေး", "(၈၆)လမ်း နှင့် (၁၀၄) လမ်းထောင့်၊ (အ.ထ.က (၁၀) ကျောင်းထောင့်)၊ ချမ်းမြသာစည်မြို့နယ်၊ မန္တလေး", "ချမ်းမြသာစည်|Chanmyathazi|မန္တလေး|Mandalay"],
  ["သိမ်ဖြူစာတိုက်မှတ်တိုင်နားက Charh ကျောင်းသိမ်ဖြူလမ်းမကြီး၊ မင်္ဂလာတောင်ညွန့်", "Church ကျောင်း၊ သိမ်ဖြူလမ်းမကြီး၊ (သိမ်ဖြူစာတိုက် မှတ်တိုင်အနီး)၊ မင်္ဂလာတောင်ညွန့်မြို့နယ်", "မင်္ဂလာတောင်ညွန့်|Mingala Taungnyunt|Mingalar Taung Nyunt"],
  ["သင်္ဘောကျင်း၊ ရွာမလမ်း၊ ယမုံနာ(၂)ရပ်ကွက်၊ သာကေတ", "ရွာမလမ်း၊ သင်္ဘောကျင်း၊ ယမုံနာ (၂) ရပ်ကွက်၊ သာကေတမြို့နယ်", "သာကေတ|Thaketa"],
  ["ပေါက်ကုန်းရပ်ကွက်၊ အပိုင်(၃)၊ ခိုင်ရွှေဝါလမ်း၊ မင်္ဂလာဒုံ", "ခိုင်ရွှေဝါလမ်း၊ ပေါက်ကုန်းရပ်ကွက် (အပိုင်း ၃)၊ မင်္ဂလာဒုံမြို့နယ်", "မင်္ဂလာဒုံ|Mingaladon"],
  ["ခြံအမှတ် (၃၄)၊ နီလာလမ်းသွယ် (၁)၊ ရတနာအိမ်ရာ၊ (တိုင်းရင်းသားကျေးရွာအနီး)၊ သာကေတမြို့နယ်", "ရတနာ အိမ်ရာ၊ ခြံအမှတ် (၃၄)၊ နီလာလမ်းသွယ် (၁)၊ (တိုင်းရင်းသားကျေးရွာအနီး)၊ သာကေတမြို့နယ်", "သာကေတ|Thaketa"],
] as const;

const key = (value: string) => value.normalize("NFC").toLowerCase()
  .replace(/[၀-၉]/g, digit => String(digit.charCodeAt(0) - 0x1040))
  .replace(/[\s.\u200B-\u200D\uFEFF]/g, "")
  .replace(/[,၊]/g, ",");

const townKey = (value: string) => key(value).replace(/(?:မြို့နယ်|township|tsp|မြို့)$/, "");
const corrections = new Map(approvedAddressExamples.flatMap(([original, refined, towns]) => {
  const entry = { refined, towns: towns.split("|").map(townKey) };
  return [[key(original), entry] as const, [key(refined), entry] as const];
}));

export function approvedRecipientAddress(label: string, township = "") {
  const match = corrections.get(key(label));
  const town = townKey(township);
  if (match && (!town || match.towns.includes(town))) return match.refined;
  return undefined;
}
