import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { legalMyanmar } from "./legal-mm";
import { uiMyanmar } from "./ui-mm";
export type Language = "en" | "my";
const sharedMyanmar: Record<string, string> = {
  "Home": "ပင်မစာမျက်နှာ",
  "About us": "ကျွန်ုပ်တို့အကြောင်း",
  "About Britium Express": "Britium Express အကြောင်း",
  "Contact & support": "ဆက်သွယ်ရန်နှင့် အကူအညီ",
  "Contact & Support": "ဆက်သွယ်ရန်နှင့် အကူအညီ",
  "Privacy Policy": "ကိုယ်ရေးအချက်အလက် ကာကွယ်ရေးမူဝါဒ",
  "Terms of Service": "ဝန်ဆောင်မှု စည်းကမ်းသတ်မှတ်ချက်များ",
  "Data Deletion": "ကိုယ်ရေးအချက်အလက် ဖျက်သိမ်းရန်",
  "Britium Express home": "Britium Express ပင်မစာမျက်နှာ",
  "Britium Express logo": "Britium Express အမှတ်တံဆိပ်",
  "Skip to content": "အဓိကအကြောင်းအရာသို့ သွားရန်",
  "Enterprise Portal": "လုပ်ငန်းသုံး ပေါ်တယ်",
  "Merchant Portal": "ကုန်သည် ပေါ်တယ်",
  "Britium Ventures Company Limited": "Britium Ventures Company Limited",
  "Main navigation": "အဓိက လမ်းညွှန်မီနူး",
  "Mobile navigation": "မိုဘိုင်း လမ်းညွှန်မီနူး",
  "Open menu": "မီနူးဖွင့်ရန်",
  "Close menu": "မီနူးပိတ်ရန်",
  "Let’s talk": "ဆက်သွယ်ဆွေးနွေးရန်",
  "Every parcel connects people.": "ပစ္စည်းတစ်ထုပ်စီသည် လူများကို ဆက်သွယ်ပေးသည်။",
  "Let’s make that connection count.": "ထိုဆက်သွယ်မှုကို အဓိပ္ပာယ်ရှိအောင် ဖော်ဆောင်ကြပါစို့။",
  "Explore": "လေ့လာရန်",
  "Policies & your data": "မူဝါဒများနှင့် သင့်အချက်အလက်",
  "© 2026 Britium Express. All rights reserved.": "© 2026 Britium Express. မူပိုင်ခွင့်အားလုံး ထိန်းသိမ်းထားသည်။",
  "DRAFT FOR REVIEW": "သုံးသပ်အတည်ပြုရန် မူကြမ်း",
  "Preview document. Not yet an effective policy.": "အကြိုပြသစာတမ်းဖြစ်ပြီး အတည်ပြုကျင့်သုံးသည့် မူဝါဒ မဟုတ်သေးပါ။",
  "A CONVERSATION IS A GOOD START": "ဆွေးနွေးခြင်းဖြင့် စတင်နိုင်ပါသည်",
  "Your next delivery starts here.": "သင်၏ နောက်ပို့ဆောင်မှုကို ဤနေရာမှ စတင်ပါ။",
  "Tell us what you need to send. We’ll help you find the next step.": "ပို့ဆောင်လိုသည့်ပစ္စည်းကို ပြောပြပါ။ ဆက်လက်ဆောင်ရွက်ရမည့် အဆင့်ကို ကျွန်ုပ်တို့အဖွဲ့က ကူညီညွှန်ပြပေးပါမည်။",
  "Talk to our team": "ကျွန်ုပ်တို့အဖွဲ့ထံ ဆက်သွယ်ရန်",
  "Discover how it works": "ဆောင်ရွက်ပုံကို လေ့လာရန်",
  "POLICIES & YOUR DATA": "မူဝါဒများနှင့် သင့်အချက်အလက်",
  "ON THIS PAGE": "ဤစာမျက်နှာပါ အကြောင်းအရာများ",
  "Document contents": "စာတမ်းအကြောင်းအရာများ",
  "Have a question?": "မေးမြန်းလိုပါသလား။",
  "DOCUMENT STATUS": "စာတမ်းအခြေအနေ",
  "RELATED INFORMATION": "ဆက်စပ်အချက်အလက်များ",
  "How to request data deletion": "ကိုယ်ရေးအချက်အလက် ဖျက်သိမ်းရန် တောင်းဆိုပုံ",
  "Page Not Found | Britium Express": "စာမျက်နှာမတွေ့ပါ | Britium Express",
  "Find your way back to the Britium Express public website.": "Britium Express အများပြည်သူဝက်ဘ်ဆိုက်သို့ ပြန်သွားနိုင်ပါသည်။",
  "Britium Express supplied artwork showing branded delivery vehicles at twilight": "ဆည်းဆာအချိန်တွင် အမှတ်တံဆိပ်ပါ ပို့ဆောင်ရေးယာဉ်များကို ဖော်ပြသည့် Britium Express မှ ပေးထားသော ပုံ",
  "Britium Express supplied artwork showing branded vans in front of a building": "အဆောက်အဦရှေ့ရှိ အမှတ်တံဆိပ်ပါ ယာဉ်များကို ဖော်ပြသည့် Britium Express မှ ပေးထားသော ပုံ",
  "Brand imagery supplied by Britium Express": "Britium Express မှ ပေးထားသော အမှတ်တံဆိပ်ပုံရိပ်",
  "Supplied brand artwork — shown for visual presentation, not as a verified address or fleet inventory.": "ပေးထားသော အမှတ်တံဆိပ်ပုံကို အလှဆင်ဖော်ပြရန် အသုံးပြုထားပြီး လိပ်စာ သို့မဟုတ် ယာဉ်စာရင်း အတည်ပြုချက်အဖြစ် မဖော်ပြထားပါ။",
  "More than a parcel.": "ပစ္စည်းတစ်ထုပ်ထက် ပိုမိုအဓိပ္ပာယ်ရှိပါသည်။",
  "A connection worth caring for.": "ဂရုစိုက်ထိန်းသိမ်းသင့်သည့် ဆက်သွယ်မှုတစ်ရပ်။",
};
export const myDictionary: Record<string, string> = { ...legalMyanmar, ...uiMyanmar, ...sharedMyanmar };
export function translate(text: string, language: Language): string {
  return language === "my" ? (myDictionary[text] ?? text) : text;
}
type LanguageContextValue = { language: Language; setLanguage: (language: Language) => void; t: (text: string) => string };
const LanguageContext = createContext<LanguageContextValue>({ language: "en", setLanguage: () => {}, t: text => text });
export function LanguageProvider({ children }: { children: ReactNode }) {
  const { search, hash } = useLocation();
  const navigate = useNavigate();
  const [language, setLanguage] = useState<Language>("en");
  useEffect(() => {
    setLanguage(new URLSearchParams(search).get("lang") === "my" ? "my" : "en");
  }, [search]);
  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);
  function updateLanguage(nextLanguage: Language) {
    const params = new URLSearchParams(search);
    if (nextLanguage === "my") params.set("lang", "my");
    else params.delete("lang");
    navigate({ search: params.toString(), hash }, { replace: true });
  }
  return <LanguageContext.Provider value={{ language, setLanguage: updateLanguage, t: text => translate(text, language) }}>{children}</LanguageContext.Provider>;
}
export function useLanguage() { return useContext(LanguageContext); }
export function LanguageToggle() {
  const { language, setLanguage } = useLanguage();
  return <div className="language-toggle" role="group" aria-label="Language / ဘာသာစကား">
    <button type="button" lang="en" aria-pressed={language === "en"} onClick={() => setLanguage("en")}>EN</button>
    <button type="button" lang="my" aria-pressed={language === "my"} onClick={() => setLanguage("my")}>မြန်မာ</button>
  </div>;
}
