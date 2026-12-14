const destinationAliases: Record<string, string> = {
  "မော်ကျွန်း": "မော်လမြိုင်ကျွန်း",
  mawgyun: "မော်လမြိုင်ကျွန်း",
  mawlamyinegyun: "မော်လမြိုင်ကျွန်း",
  ahthoke: "အသုတ်",
  athoke: "အသုတ်",
  // Explicit destination aliases; never substitute another township\x27s price.
  "ဥသျှစ်ပင်": "အုပ်ရှစ်ပင်",
  "ဥသစ်ပင်": "အုပ်ရှစ်ပင်",
  "အုပ်သျှစ်ပင်": "အုပ်ရှစ်ပင်",
  "အုတ်ရှစ်ပင်": "အုပ်ရှစ်ပင်",
  okshitpin: "အုပ်ရှစ်ပင်",
  okeshitpin: "အုပ်ရှစ်ပင်",
  oakshitpin: "အုပ်ရှစ်ပင်",
  "နမ့်ဆန်": "နမ့်ဆန်",
  "နမ့်စန်": "နမ့်ဆန်",
  "နမ့်စန်": "နမ့်ဆန်",
  namhsan: "နမ့်ဆန်",
  namsan: "နမ့်ဆန်",
};

export function royalTariffDestinationKey(value: unknown): string {
  const key = String(value ?? "").trim().normalize("NFC").toLowerCase()
    .replace(/[()（）.,၊။/|·_\s\u200b\ufeff-]/gu, "")
    .replace(/(?:royalexpress|royal|မြို့နယ်|မြို့)+$/u, "");
  return destinationAliases[key] ?? key;
}
