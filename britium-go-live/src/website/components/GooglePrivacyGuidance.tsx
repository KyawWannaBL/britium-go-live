import { useLanguage } from "../language";

const content = {
  privacy: [
    ["Google information and essential permissions", "Google အချက်အလက်နှင့် မရှိမဖြစ် ခွင့်ပြုချက်များ",
      "The Britium Express Merchant Portal offers Google sign-in. It uses Google’s basic identity information to verify your identity and match your sign-in to your Britium account. This includes your account identifier and email, and can include your name and profile picture. This sign-in flow does not request Gmail, Google Drive, Contacts or Calendar permissions.",
      "Britium Express ကုန်သည်ပေါ်တယ်တွင် Google ဖြင့် ဝင်ရောက်နိုင်ပါသည်။ အထောက်အထားစစ်ဆေးရန်နှင့် သင့်ဝင်ရောက်မှုကို Britium အကောင့်နှင့် ချိတ်ဆက်ရန် Google ၏ အခြေခံအထောက်အထား အချက်အလက်ကို အသုံးပြုပါသည်။ ၎င်းတွင် အကောင့်အမှတ်၊ အီးမေးလ်၊ အမည်နှင့် ပရိုဖိုင်ပုံတို့ ပါဝင်နိုင်ပါသည်။ ဤဝင်နည်းသည် Gmail၊ Google Drive၊ Contacts သို့မဟုတ် Calendar အသုံးပြုခွင့်များကို မတောင်းခံပါ။"],
    ["Storage, use limits and retention", "သိမ်းဆည်းမှု၊ အသုံးပြုမှု ကန့်သတ်ချက်နှင့် ထိန်းသိမ်းကာလ",
      "Supabase Authentication and the associated database maintain linked account records; your browser or device may store active sessions. Necessary data is accessible only to authorized personnel and authentication/infrastructure providers, including Supabase. Our policy prohibits selling Google user data, targeted advertising, unauthorized profiling, unrelated commercial use or unauthorized sharing. We retain linked account information for authentication and account security, subject to applicable legal and operational retention requirements. Contact privacy support to ask which information is held and how long it needs to be retained.",
      "Supabase Authentication နှင့် ဆက်စပ်ဒေတာဘေ့စ်တွင် ချိတ်ဆက်အကောင့်မှတ်တမ်းများကို ထိန်းသိမ်းပါသည်။ သင့်ဘရောက်ဇာ သို့မဟုတ် စက်တွင် လက်ရှိစက်ရှင်ကို သိမ်းဆည်းနိုင်ပါသည်။ လိုအပ်သောအချက်အလက်ကို ခွင့်ပြုထားသည့် ဝန်ထမ်းနှင့် Supabase အပါအဝင် အကောင့်အတည်ပြုရေး/အခြေခံစနစ် ဝန်ဆောင်မှုပေးသူများသာ အသုံးပြုနိုင်ပါသည်။ Google အသုံးပြုသူအချက်အလက်ကို ရောင်းချခြင်း၊ ပစ်မှတ်ထားကြော်ငြာခြင်း၊ ခွင့်မပြုသော ကိုယ်ရေးပုံစံခွဲခြမ်းခြင်း၊ မသက်ဆိုင်သော စီးပွားရေးအသုံးပြုခြင်းနှင့် ခွင့်မပြုဘဲ မျှဝေခြင်းကို ကျွန်ုပ်တို့၏မူဝါဒက တားမြစ်ပါသည်။ ချိတ်ဆက်အကောင့်အချက်အလက်ကို အကောင့်အတည်ပြုရေးနှင့် လုံခြုံရေးအတွက် သက်ဆိုင်ရာ ဥပဒေနှင့် လုပ်ငန်းလိုအပ်ချက်များအရ ထိန်းသိမ်းပါသည်။ သိမ်းဆည်းထားသော အချက်အလက်နှင့် ထိန်းသိမ်းရန် လိုအပ်သည့်ကာလကို ကိုယ်ရေးအချက်အလက် အကူအညီအဖွဲ့ထံ မေးမြန်းနိုင်ပါသည်။"],
  ],
  terms: [
    ["Google sign-in does not grant operational access", "Google ဝင်နည်းသည် လုပ်ငန်းသုံးခွင့်ကို မပေးပါ",
      "Google verifies identity; it does not assign a Britium role, approve a merchant or grant a territory. Access remains subject to registered account status, approved merchant identity and authorized operating scope. Email/password remains an alternative. Do not share sign-in codes or bypass account approval. For linking or disconnecting an account, verify ownership and keep a working alternative sign-in method.",
      "Google သည် အထောက်အထားကို စစ်ဆေးခြင်းသာဖြစ်ပြီး Britium အခန်းကဏ္ဍသတ်မှတ်ခြင်း၊ ကုန်သည်အတည်ပြုခြင်း သို့မဟုတ် နယ်မြေခွင့်ပေးခြင်း မပြုပါ။ မှတ်ပုံတင်အကောင့်အခြေအနေ၊ အတည်ပြုကုန်သည်အထောက်အထားနှင့် ခွင့်ပြုလုပ်ငန်းနယ်ပယ်အရသာ အသုံးပြုခွင့် ရရှိပါမည်။ အီးမေးလ်/စကားဝှက်ကို အခြားဝင်နည်းအဖြစ် ဆက်သုံးနိုင်ပါသည်။ ဝင်ရောက်ကုဒ်များကို မမျှဝေပါနှင့်၊ အကောင့်အတည်ပြုမှုကို မကျော်လွှားပါနှင့်။ အကောင့်ချိတ်ဆက်ရန် သို့မဟုတ် ဖြုတ်ရန် ပိုင်ဆိုင်မှုကို အတည်ပြုပြီး အသုံးပြုနိုင်သော အခြားဝင်နည်းတစ်ခုကို ထိန်းထားပါ။"],
  ],
  deletion: [
    ["Revoke Google access or request removal", "Google ခွင့်ပြုချက် ရုပ်သိမ်းရန် သို့မဟုတ် ဖယ်ရှားရန် တောင်းဆိုခြင်း",
      "To revoke Google authorization, open Google connections, select Britium Express and remove the connection. If Google is your only way to sign in, contact support before removing the connection so you can confirm an alternative. To request removal of the linked identity or previously stored information, contact Britium Express directly.",
      "Google ခွင့်ပြုချက်ရုပ်သိမ်းရန် Google ချိတ်ဆက်မှုများတွင် Britium Express ကိုရွေးပြီး ချိတ်ဆက်မှုကို ဖယ်ရှားပါ။ Google သည် သင့်တစ်ခုတည်းသော ဝင်နည်းဖြစ်ပါက အခြားဝင်နည်းကို အတည်ပြုနိုင်ရန် မဖြုတ်မီ အကူအညီအဖွဲ့ထံ ဆက်သွယ်ပါ။ ချိတ်ဆက်အထောက်အထား သို့မဟုတ် ယခင်သိမ်းထားသော အချက်အလက်ကို ဖယ်ရှားရန် Britium Express ထံ တိုက်ရိုက် ဆက်သွယ်တောင်းဆိုပါ။"],
    ["Permanent personal data deletion", "ကိုယ်ရေးအချက်အလက် အပြီးဖျက်သိမ်းခြင်း",
      "Email md@britiumventures.com from your registered email where possible, identify the app and account, and request permanent deletion of your personal data and linked Google information. Support verifies ownership before reviewing the request and should explain the outcome and any records retained for legal obligations, settlements, fraud prevention or disputes. The website does not submit a deletion request or perform an automatic deletion. Revoking Google alone is not a deletion request. Do not send passwords, codes or identity documents in your initial email.",
      "ဖြစ်နိုင်ပါက မှတ်ပုံတင်အီးမေးလ်မှ md@britiumventures.com သို့ စာပို့ပါ။ အသုံးပြုသည့်အက်ပ်နှင့် အကောင့်ကို ဖော်ပြပြီး ကိုယ်ရေးအချက်အလက်နှင့် ချိတ်ဆက် Google အချက်အလက်ကို အပြီးဖျက်ရန် တောင်းဆိုပါ။ အကူအညီအဖွဲ့က ပိုင်ဆိုင်မှုကို စစ်ဆေးပြီး တောင်းဆိုချက်ကို သုံးသပ်ပါမည်။ ဆောင်ရွက်ရလဒ်နှင့် ဥပဒေတာဝန်၊ ငွေစာရင်းရှင်းတမ်း၊ လိမ်လည်မှုကာကွယ်ရေး သို့မဟုတ် အငြင်းပွားမှုအတွက် ထိန်းသိမ်းရမည့် မှတ်တမ်းများကို ရှင်းပြပေးရန် တောင်းနိုင်ပါသည်။ ဝက်ဘ်ဆိုက်သည် ဖျက်သိမ်းတောင်းဆိုချက်ကို တင်ပို့ခြင်း သို့မဟုတ် အလိုအလျောက်ဖျက်ခြင်း မပြုပါ။ Google ခွင့်ပြုချက်ကို ရုပ်သိမ်းရုံသည် ဖျက်သိမ်းတောင်းဆိုခြင်း မဟုတ်ပါ။ ပထမအီးမေးလ်တွင် စကားဝှက်၊ ကုဒ် သို့မဟုတ် အထောက်အထားစာရွက်စာတမ်းများကို မပို့ပါနှင့်။"],
  ],
};

export default function GooglePrivacyGuidance({ kind }: { kind: keyof typeof content }) {
  const { language } = useLanguage();
  const my = language === "my";
  return <div className="google-privacy-guidance">{content[kind].map(([enTitle, myTitle, en, mm]) =>
    <section id={enTitle === content.privacy[0][0] ? "google" : undefined} key={enTitle} style={{ marginBlock: "1.5rem", lineHeight: my ? 1.9 : 1.75 }}>
      <h2>{my ? myTitle : enTitle}</h2><p>{my ? mm : en}</p>
    </section>)}<p><a href="https://myaccount.google.com/connections" target="_blank" rel="noopener noreferrer">{my ? "Google ချိတ်ဆက်မှုများ (တဘ်အသစ်ဖွင့်မည်)" : "Google connections (opens a new tab)"}</a>{" · "}<a href="https://developers.google.com/terms/api-services-user-data-policy" target="_blank" rel="noopener noreferrer">Google API Services User Data Policy</a></p></div>;
}
