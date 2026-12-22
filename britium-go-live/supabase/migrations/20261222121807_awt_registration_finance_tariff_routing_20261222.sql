CREATE OR REPLACE FUNCTION public.be_data_entry_destination_key_v17(p_value text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  with normalized as (
    select regexp_replace(
      replace(replace(replace(replace(replace(replace(
        regexp_replace(lower(btrim(normalize(coalesce(p_value,''), NFC))),'(royal[[:space:]]*express|royal|dk[[:space:]]*delivery|npt[[:space:]]*branch|grs)','','g'),
        'မြို့နယ်',''),'မြို့',''),'တိုင်းဒေသကြီး',''),'ပြည်ထောင်စုနယ်မြေ',''),'township',''),'city',''),
      '[[:space:]()（）.,၊။/|·_-]+','','g') as destination_key
  )
  select case destination_key
    -- AWT_20261222: only three MD-approved destinations.
    when 'hmawbi' then 'မှော်ဘီ'
    when 'မှော်ဘီအဝယ်တော်' then 'မှော်ဘီ'
    when 'hlegu' then 'လှည်းကူး'
    when 'hlegoo' then 'လှည်းကူး'
    when 'လှည်းကူးအဝယ်တော်' then 'လှည်းကူး'
    when 'htaukkyan' then 'ထောက်ကြံ့'
    when 'htaukkyant' then 'ထောက်ကြံ့'
    when 'htautkyant' then 'ထောက်ကြံ့'
    when 'taukkyan' then 'ထောက်ကြံ့'
    when 'taukkyant' then 'ထောက်ကြံ့'
    when 'ထောက်ကြန့်' then 'ထောက်ကြံ့'
    when 'ထောက်ကြန့်အဝယ်တော်' then 'ထောက်ကြံ့'
    when 'ထောက်ကြံ့အဝယ်တော်' then 'ထောက်ကြံ့'
    when 'northdagon' then 'မြောက်ဒဂုံ'
    when 'dagonmyothitnorth' then 'မြောက်ဒဂုံ'
    when 'ဒဂုံမြို့သစ်မြောက်ပိုင်း' then 'မြောက်ဒဂုံ'
    when 'ဒဂုံသစ်မြောက်ပိုင်း' then 'မြောက်ဒဂုံ'
    when 'southdagon' then 'တောင်ဒဂုံ'
    when 'dagonmyothitsouth' then 'တောင်ဒဂုံ'
    when 'ဒဂုံမြို့သစ်တောင်ပိုင်း' then 'တောင်ဒဂုံ'
    when 'ဒဂုံသစ်တောင်ပိုင်း' then 'တောင်ဒဂုံ'
    when 'eastdagon' then 'အရှေ့ဒဂုံ'
    when 'dagonmyothiteast' then 'အရှေ့ဒဂုံ'
    when 'ဒဂုံမြို့သစ်အရှေ့ပိုင်း' then 'အရှေ့ဒဂုံ'
    when 'ဒဂုံသစ်အရှေ့ပိုင်း' then 'အရှေ့ဒဂုံ'
    when 'dagonseikkan' then 'ဒဂုံဆိပ်ကမ်း'
    when 'dagonmyothitseikkan' then 'ဒဂုံဆိပ်ကမ်း'
    when 'ဒဂုံမြို့သစ်ဆိပ်ကမ်း' then 'ဒဂုံဆိပ်ကမ်း'
    when 'ဒဂုံသစ်ဆိပ်ကမ်း' then 'ဒဂုံဆိပ်ကမ်း'
    when 'ဒဂုံဆိပ်ကမ်းသစ်' then 'ဒဂုံဆိပ်ကမ်း'
    when 'hlaingtharya' then 'လှိုင်သာယာ'
    when 'hlaingtharyar' then 'လှိုင်သာယာ'
    when 'hlaingthaya' then 'လှိုင်သာယာ'
    when 'hlaingthayar' then 'လှိုင်သာယာ'
    when 'hlaingtharyaeast' then 'လှိုင်သာယာ'
    when 'hlaingtharyawest' then 'လှိုင်သာယာ'
    when 'hlaingtharyareast' then 'လှိုင်သာယာ'
    when 'hlaingtharyarwest' then 'လှိုင်သာယာ'
    when 'hlaingthayaeast' then 'လှိုင်သာယာ'
    when 'hlaingthayawest' then 'လှိုင်သာယာ'
    when 'hlaingthayareast' then 'လှိုင်သာယာ'
    when 'hlaingthayarwest' then 'လှိုင်သာယာ'
    when 'kyimyindaing' then 'ကြည့်မြင်တိုင်'
    when 'kyeemyindaing' then 'ကြည့်မြင်တိုင်'
    when 'kyimyindine' then 'ကြည့်မြင်တိုင်'
    when 'kyeemyindine' then 'ကြည့်မြင်တိုင်'
    when 'mingalataungnyunt' then 'မင်္ဂလာတောင်ညွန့်'
    when 'mingalartaungnyunt' then 'မင်္ဂလာတောင်ညွန့်'
    when 'minglartaungnyunt' then 'မင်္ဂလာတောင်ညွန့်'
    when 'လှိုင်သာယာအရှေ့' then 'လှိုင်သာယာ'
    when 'လှိုင်သာယာအနောက်' then 'လှိုင်သာယာ'
    when 'alohn' then 'အလုံ'
    when 'tarmwe' then 'တာမွေ'
    when 'botataung' then 'ဗိုလ်တထောင်'
    when 'mayangon' then 'မရမ်းကုန်း'
    when 'shwepyitha' then 'ရွှေပြည်သာ'
    when 'insein' then 'အင်းစိန်'
    when 'mingaladon' then 'မင်္ဂလာဒုံ'
    when 'northokkalapa' then 'မြောက်ဥက္ကလာပ'
    when 'kamayut' then 'ကမာရွတ်'
    when 'hlaing' then 'လှိုင်'
    when 'mayangone' then 'မရမ်းကုန်း'
    when 'thingangyun' then 'သင်္ဃန်းကျွန်း'
    when 'yankin' then 'ရန်ကင်း'
    when 'southokkalapa' then 'တောင်ဥက္ကလာပ'
    when 'sanchaung' then 'စမ်းချောင်း'
    when 'ahlone' then 'အလုံ'
    when 'lanmadaw' then 'လမ်းမတော်'
    when 'pabedan' then 'ပန်းဘဲတန်း'
    when 'latha' then 'လသာ'
    when 'botahtaung' then 'ဗိုလ်တထောင်'
    when 'pazundaung' then 'ပုဇွန်တောင်'
    when 'kyauktada' then 'ကျောက်တံတား'
    when 'dagon' then 'ဒဂုံ'
    when 'bahan' then 'ဗဟန်း'
    when 'tamwe' then 'တာမွေ'
    when 'thaketa' then 'သာကေတ'
    when 'dawbon' then 'ဒေါပုံ'
    when 'shwepyithar' then 'ရွှေပြည်သာ'
    else destination_key
  end from normalized;
$function$;

CREATE OR REPLACE FUNCTION public.be_approved_tariff_lookup_key(p_value text)
 RETURNS text
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare k text; matched text;
begin
-- Preserve provider-qualified historical Royal tariff identities.
if coalesce(p_value,'') !~* 'royal' then
  case public.be_data_entry_destination_key_v17(p_value)
    when 'မှော်ဘီ' then return 'APPROVED:AWT:hmawbi';
    when 'လှည်းကူး' then return 'APPROVED:AWT:hlegu';
    when 'ထောက်ကြံ့' then return 'APPROVED:AWT:htauk-kyant';
    else null;
  end case;
end if;
if regexp_replace(lower(btrim(p_value)), '[[:space:]‌‍]+', '', 'g')
    in ('elar','ayelar','ဧလာ','အေလာ','ေအလာ','အေလာ(elar)','ေအလာ(elar)') then
  return 'APPROVED:အေလာ';
end if;
-- Prefer exact, township-qualified Royal service-point aliases over inferred
-- township names. Unqualified addresses keep their existing lookup rules.
select a.location_key into matched
from public.be_tariff_location_alias_v61_7_1 a
where a.normalized_alias=public.be_financial_v2_normalize_township_text_v61_7(p_value)
  and a.location_kind='SERVICE_POINT' and a.location_key like 'APPROVED:ROYAL_POINT:%';
if found then return matched; end if;
k:=regexp_replace(regexp_replace(regexp_replace(lower(btrim(p_value)), '[[:space:]]*(township|မြို့နယ်)$', '', 'i'),'\(royal\)','','g'),'[[:space:]]+','','g');
if k in ('စဉ့်ကူး','singu') then return 'APPROVED:စဉ့်ကူး'; end if;
if k in ('ထောက်ကြံ့','htaukkyant') then return 'APPROVED:ထောက်ကြံ့'; end if;
if k in ('monghsu','မိုင်းရှူး') then return 'MMR014017'; end if;
if k in ('pinlon','ပင်လုံ') then return 'APPROVED:ပင်လုံ'; end if;
if k in ('ဥက္ကံ','okkan','oakkan') then return 'APPROVED:ဥက္ကံ'; end if;
-- DAGON_SEIKKAN_FULL_ALIAS
if k = 'ဒဂုံဆိပ်ကမ်းမြို့သစ်' then return 'APPROVED:ဒဂုံဆိပ်ကမ်း'; end if;
matched:='{"ahlone":"အလုံ","bahan":"ဗဟန်း","botahtaung":"ဗိုလ်တထောင်","dagon":"ဒဂုံ","dagonmyothit(east)":"အရှေ့ဒဂုံ","dagonmyothit(north)":"မြောက်ဒဂုံ","dagonmyothit(south)":"တောင်ဒဂုံ","dagonseikkan":"ဒဂုံဆိပ်ကမ်း","dawbon":"ဒေါပုံ","eastdagon":"အရှေ့ဒဂုံ","hlaing":"လှိုင်","hlaingtharya(east)":"လှိုင်သာယာ","hlaingtharya(west)":"လှိုင်သာယာ","hlaingtharyaeast":"လှိုင်သာယာ","hlaingtharyar":"လှိုင်သာယာ","hlaingtharyar(east)":"လှိုင်သာယာ","hlaingtharyar(west)":"လှိုင်သာယာ","hlaingtharyareast":"လှိုင်သာယာ","hlaingtharyarwest":"လှိုင်သာယာ","hlaingtharyawest":"လှိုင်သာယာ","hlaingthaya":"လှိုင်သာယာ","hlaingthayareast":"လှိုင်သာယာ","hlaingthayarwest":"လှိုင်သာယာ","insein":"အင်းစိန်","kamayut":"ကမာရွတ်","kyauktada":"ကျောက်တံတား","kyeemyindaing":"ကြည့်မြင်တိုင်","kyimyindaing":"ကြည့်မြင်တိုင်","kyimyindine":"ကြည့်မြင်တိုင်","lanmadaw":"လမ်းမတော်","latha":"လသာ","mandalay":"မန္တလေး","mayangone":"မရမ်းကုန်း","mingaladon":"မင်္ဂလာဒုံ","mingalartaungnyunt":"မင်္ဂလာတောင်ညွန့်","mingalataungnyunt":"မင်္ဂလာတောင်ညွန့်","naypyitaw":"နေပြည်တော်","northdagon":"မြောက်ဒဂုံ","northokkalapa":"မြောက်ဥက္ကလာပ","pabedan":"ပန်းဘဲတန်း","pazundaung":"ပုဇွန်တောင်","sanchaung":"စမ်းချောင်း","shwepyithar":"ရွှေပြည်သာ","southdagon":"တောင်ဒဂုံ","southokkalapa":"တောင်ဥက္ကလာပ","tamwe":"တာမွေ","thaketa":"သာကေတ","thingangyun":"သင်္ဃန်းကျွန်း","yankin":"ရန်ကင်း","ကညွတ်ကွင်း":"ကညွတ်ကွင်း","ကန်ကြီးထောင့်":"ကန်ကြီးထောင့်","ကမာရွတ်":"ကမာရွတ်","ကမ္မ":"ကမ္မ","ကမ္မ(ပခုက္ကူ)":"ကမ္မ(ပခုက္ကူ)","ကလော":"ကလော","ကလေး":"ကလေး","ကဝ":"ကဝ","ကသာ":"ကသာ","ကူမဲ":"ကူမဲ","ကေတုမတီ":"ကေတုမတီ","ကောလင်း":"ကောလင်း","ကော့ကရိတ်":"ကော့ကရိတ်","ကော့မှူး":"ကော့မှူး","ကော့သောင်း":"ကော့သောင်း","ကျိုက္ခမီ":"ကျိုက္ခမီ","ကျိုက်ကော်":"ကျိုက်ကော်","ကျိုက်ထို":"ကျိုက်ထို","ကျိုက်မရော":"ကျိုက်မရော","ကျိုက်လတ်":"ကျိုက်လတ်","ကျိုင်းတုံ":"ကျိုင်းတုံ","ကျုံပျော်":"ကျုံပျော်","ကျုံမငေး":"ကျုံမငေး","ကျောက်ဆည်":"ကျောက်ဆည်","ကျောက်တန်း":"ကျောက်တန်း","ကျောက်တံခါး":"ကျောက်တံခါး","ကျောက်တံတား":"ကျောက်တံတား","ကျောက်ပန်းတောင်း":"ကျောက်ပန်းတောင်း","ကျောက်မဲ":"ကျောက်မဲ","ကျောင်းကုန်း":"ကျောင်းကုန်း","ကြည့်မြင်တိုင်":"ကြည့်မြင်တိုင်","ကြည့်မြင်တိုင်":"ကြည့်မြင်တိုင်","ကြို့ပင်ကောက်":"ကြို့ပင်ကောက်","ကြံခင်း":"ကြံခင်း","ကွင်းကောက်":"ကွင်းကောက်","ကွတ်ခိုင်":"ကွတ်ခိုင်","ကွမ်းခြံကုန်း":"ကွမ်းခြံကုန်း","ခရမ်း":"ခရမ်း","ချောက်":"ချောက်","ချောင်းဆုံ":"ချောင်းဆုံ","ချောင်းသာ":"ချောင်းသာ","ဂိတ်ချ":"ဂိတ်ချ","ငပုတော":"ငပုတော","ငဖဲ":"ငဖဲ","ငါးသိုင်းချောင်း":"ငါးသိုင်းချောင်း","ငွေဆောင်":"ငွေဆောင်","စကု":"စကု","စက္ကော့":"စက္ကော့","စစ်ကိုင်း":"စစ်ကိုင်း","စစ်ကွင်း":"စစ်ကွင်း","စဉ့်ကိုင်":"စဉ့်ကိုင်","စည်ပင်ကြီး":"စည်ပင်ကြီး","စမ်းချောင်း":"စမ်းချောင်း","စလင်း":"စလင်း","စလေ":"စလေ","စာမလောက်":"စာမလောက်","ဆင်ပေါင်ဝဲ":"ဆင်ပေါင်ဝဲ","ဆင်ဖြူကျွန်း":"ဆင်ဖြူကျွန်း","ဆိပ်ခွန်":"ဆိပ်ခွန်","ဆိပ်ဖြူ":"ဆိပ်ဖြူ","ဆွာ":"ဆွာ","ဇင်းကျိုက်":"ဇင်းကျိုက်","ဇလွန်":"ဇလွန်","ဇီကုန်း":"ဇီကုန်း","ညောင်ခြေထောက်":"ညောင်ခြေထောက်","ညောင်တုန်း":"ညောင်တုန်း","ညောင်ရွှေ":"ညောင်ရွှေ","ညောင်လေးပင်":"ညောင်လေးပင်","ညောင်ဦး":"ညောင်ဦး","တပ်ကုန်း":"တပ်ကုန်း","တမူး":"တမူး","တာချီလိတ်":"တာချီလိတ်","တာမွေ":"တာမွေ","တိုက်ကြီး":"တိုက်ကြီး","တောင်ကြီး":"တောင်ကြီး","တောင်ငူ":"တောင်ငူ","တောင်တွင်းကြီး":"တောင်တွင်းကြီး","တောင်ဒဂုံ":"တောင်ဒဂုံ","တောင်သာ":"တောင်သာ","တောင်ဥက္ကလာပ":"တောင်ဥက္ကလာပ","တံတားဦး":"တံတားဦး","တွံတေး":"တွံတေး","ထားဝယ်":"ထားဝယ်","ထီးချိုင့်":"ထီးချိုင့်","ထူးကြီး":"ထူးကြီး","ဒဂုံ":"ဒဂုံ","ဒဂုံဆိပ်ကမ်း":"ဒဂုံဆိပ်ကမ်း","ဒဂုံမြို့သစ်တောင်ပိုင်း":"တောင်ဒဂုံ","ဒဂုံမြို့သစ်မြောက်ပိုင်း":"မြောက်ဒဂုံ","ဒဂုံမြို့သစ်အရှေ့ပိုင်း":"အရှေ့ဒဂုံ","ဒဂုံဧရာအဝေးပြေး":"ဒဂုံဧရာအဝေးပြေး","ဒလ":"ဒလ","ဒါးက":"ဒါးက","ဒိုက်ဦး":"ဒိုက်ဦး","ဒေါပုံ":"ဒေါပုံ","ဒေးဒရဲ":"ဒေးဒရဲ","ဓနုဖြူ":"ဓနုဖြူ","နတ်တလင်း":"နတ်တလင်း","နတ်မောက်":"နတ်မောက်","နမ့်ခမ်း":"နမ့်ခမ်း","နမ်တူ":"နမ်တူ","နေပြည်တော်":"နေပြည်တော်","နေပြည်တော်ကောင်စီနယ်မြေ":"နေပြည်တော်","နောင်ချို":"နောင်ချို","နွားထိုးကြီး":"နွားထိုးကြီး","ပခုက္ကူ":"ပခုက္ကူ","ပင်လောင်း":"ပင်လောင်း","ပင်းတယ":"ပင်းတယ","ပန်းတနော်":"ပန်းတနော်","ပန်းတောင်း":"ပန်းတောင်း","ပန်းဘဲတန်း":"ပန်းဘဲတန်း","ပရမီကားဝင်း(ဗန္ဓုလ)":"ပရမီကားဝင်း(ဗန္ဓုလ)","ပိန်းဇလုပ်":"ပိန်းဇလုပ်","ပုဂံ":"ပုဂံ","ပုဇွန်တောင်":"ပုဇွန်တောင်","ပုလိပ်":"ပုလိပ်","ပုသိမ်":"ပုသိမ်","ပုသိမ်ကြီး":"ပုသိမ်ကြီး","ပေါက်ခေါင်း":"ပေါက်ခေါင်း","ပေါင်":"ပေါင်","ပေါင်းတည်":"ပေါင်းတည်","ပဲခူး":"ပဲခူး","ပျော်ဘွယ်":"ပျော်ဘွယ်","ပြင်ညောင်":"ပြင်ညောင်","ပြင်ရွာ":"ပြင်ရွာ","ပြင်ဦးလွင်":"ပြင်ဦးလွင်","ပြည်":"ပြည်","ပြွန်တန်ဆာ":"ပြွန်တန်ဆာ","ပွင့်ဖြူ":"ပွင့်ဖြူ","ဖျာပုံ":"ဖျာပုံ","ဖြူး":"ဖြူး","ဗဟန်း":"ဗဟန်း","ဗိုလ်တထောင်":"ဗိုလ်တထောင်","ဘားအံ":"ဘားအံ","ဘိုကလေး":"ဘိုကလေး","ဘီးလင်း":"ဘီးလင်း","ဘုရင့်နောင်ဂိတ်ချ":"ဘုရင့်နောင်ဂိတ်ချ","ဘုရားကြီး":"ဘုရားကြီး","မကွေး":"မကွေး","မင်းတုန်း":"မင်းတုန်း","မင်းဘူး":"မင်းဘူး","မင်းလှအထက်":"မင်းလှအထက်","မင်းလှအောက်":"မင်းလှအောက်","မင်္ဂလာတောင်ညွန့်":"မင်္ဂလာတောင်ညွန့်","မင်္ဂလာတောင်ညွန့်":"မင်္ဂလာတောင်ညွန့်","မင်္ဂလာဒုံ":"မင်္ဂလာဒုံ","မတ္တရာ":"မတ္တရာ","မန္တလေး":"မန္တလေး","မရမ်းကုန်း":"မရမ်းကုန်း","မလှိုင်":"မလှိုင်","မအူပင်":"မအူပင်","မိတ္ထီလာ":"မိတ္ထီလာ","မိုးကုတ်":"မိုးကုတ်","မိုးညို":"မိုးညို","မုဒုံ":"မုဒုံ","မုံရွာ":"မုံရွာ","မူဆယ်":"မူဆယ်","မော်လမြိုင်":"မော်လမြိုင်","မော်လမြိုင်ကျွန်း":"မော်လမြိုင်ကျွန်း","မြင်းခြံ":"မြင်းခြံ","မြင်းမူ":"မြင်းမူ","မြစ်ငယ်":"မြစ်ငယ်","မြစ်သား":"မြစ်သား","မြန်အောင်":"မြန်အောင်","မြဝတီ":"မြဝတီ","မြိတ်":"မြိတ်","မြိုင်ကလေး":"မြိုင်ကလေး","မြို့တွင်းဂိတ်ချ":"မြို့တွင်းဂိတ်ချ","မြို့လှ":"မြို့လှ","မြို့သစ်":"မြို့သစ်","မြောက်ဒဂုံ":"မြောက်ဒဂုံ","မြောက်ဥက္ကလာပ":"မြောက်ဥက္ကလာပ","မြောင်းမြ":"မြောင်းမြ","မှော်ဘီ":"မှော်ဘီ","ရန်ကင်း":"ရန်ကင်း","ရန်ကုန်ဘူတာကြီး":"ရန်ကုန်ဘူတာကြီး","ရပ်စောက်":"ရပ်စောက်","ရမည်းသင်း":"ရမည်းသင်း","ရေကြည်":"ရေကြည်","ရေစကြို":"ရေစကြို","ရေတာရှည်":"ရေတာရှည်","ရေနီ":"ရေနီ","ရေနံချောင်း":"ရေနံချောင်း","ရေး":"ရေး","ရွာငံ":"ရွာငံ","ရွှေကျင်":"ရွှေကျင်","ရွှေညောင်":"ရွှေညောင်","ရွှေတောင်":"ရွှေတောင်","ရွှေပြည်သာ":"ရွှေပြည်သာ","ရွှေဘို":"ရွှေဘို","ရွှေလောင်း":"ရွှေလောင်း","လက်ပံတန်း":"လက်ပံတန်း","လပွတ္တာ":"လပွတ္တာ","လမ်းမတော်":"လမ်းမတော်","လသာ":"လသာ","လားရှိုး":"လားရှိုး","လေးမျက်နှာ":"လေးမျက်နှာ","လွိုင်ကော်":"လွိုင်ကော်","လွိုင်လင်":"လွိုင်လင်","လှည်းကူး":"လှည်းကူး","လှိုင်":"လှိုင်","လှိုင်သာယာ":"လှိုင်သာယာ","လှိုင်သာယာ(အနောက်ပိုင်း)":"လှိုင်သာယာ","လှိုင်သာယာ(အရှေ့ပိုင်း)":"လှိုင်သာယာ","လှိုင်သာယာအနောက်ပိုင်း":"လှိုင်သာယာ","လှိုင်သာယာအရှေ့ပိုင်း":"လှိုင်သာယာ","လှိုင်းဘွဲ့":"လှိုင်းဘွဲ့","ဝမ်းတွင်း":"ဝမ်းတွင်း","ဝါးခယ်မ":"ဝါးခယ်မ","ဝေါ":"ဝေါ","သင်္ဃန်းကျွန်း":"သင်္ဃန်းကျွန်း","သင်္ဘောဆိပ်ချ":"သင်္ဘောဆိပ်ချ","သစ်ရာကောက်":"သစ်ရာကောက်","သထုံ":"သထုံ","သနပ်ပင်":"သနပ်ပင်","သရက်":"သရက်","သာကရ":"သာကရ","သာကေတ":"သာကေတ","သာစည်":"သာစည်","သာပေါင်း":"သာပေါင်း","သာယာဝတီ":"သာယာဝတီ","သာဝတ္ထိ":"သာဝတ္ထိ","သိမ်ဇရပ်":"သိမ်ဇရပ်","သီပေါ":"သီပေါ","သီရိမင်္ဂလာကားဝင်း":"သီရိမင်္ဂလာကားဝင်း","သုံးခွ":"သုံးခွ","သုံးဆယ်":"သုံးဆယ်","သဲကုန်း":"သဲကုန်း","သံဖြူဇရပ်":"သံဖြူဇရပ်","ဟင်္သာတ":"ဟင်္သာတ","ဟန်မြင့်မိုရ်":"ဟန်မြင့်မိုရ်","ဟိုပုံး":"ဟိုပုံး","ဟဲဟိုး":"ဟဲဟိုး","အင်းစိန်":"အင်းစိန်","အင်းတကော်":"အင်းတကော်","အင်းတော်":"အင်းတော်","အင်းမ":"အင်းမ","အင်္ဂပူ":"အင်္ဂပူ","အတ်ထုပ်":"အတ်ထုပ်","အထောင်":"အထောင်","အနီးစခန်း":"အနီးစခန်း","အဖျောက်":"အဖျောက်","အမရပူရ":"အမရပူရ","အရှေ့ဒဂုံ":"အရှေ့ဒဂုံ","အလုံ":"အလုံ","အိမ်မဲ":"အိမ်မဲ","အိုင်သဲကုန်း":"အိုင်သဲကုန်း","အုတ်တွင်း":"အုတ်တွင်း","အုတ်ဖို":"အုတ်ဖို","အုန်းချော":"အုန်းချော","အုပ်ရှစ်ပင်":"အုပ်ရှစ်ပင်","အောင်ပန်း":"အောင်ပန်း","အောင်မင်္ဂလာကားဝင်း":"အောင်မင်္ဂလာကားဝင်း","အောင်မင်္ဂလာဂိတ်ချ":"အောင်မင်္ဂလာဂိတ်ချ","အောင်လံ":"အောင်လံ","အေးသာယာ":"အေးသာယာ","ဧလာ":"ဧလာ"}'::jsonb->>k;
if matched is not null then return 'APPROVED:'||matched; end if;
return public.be_financial_v2_township_key_v61_4_1(p_value);
end $function$;

CREATE OR REPLACE FUNCTION public.be_data_entry_delivery_route_v26(p_township text, p_item_price numeric DEFAULT NULL::numeric, p_delivery_address text DEFAULT NULL::text, p_requested_provider text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_legacy jsonb := public.be_data_entry_service_provider_route_v17(p_township);
  v_key text := coalesce(v_legacy->>'destination_key','');
  v_legacy_reason text := coalesce(v_legacy->>'reason','UNRESOLVED');
  v_royal_available boolean := (
      upper(coalesce(v_legacy->>'provider_code',''))='ROYAL EXPRESS'
      and (
        nullif(btrim(coalesce(v_legacy->>'matched_destination','')),'') is not null
      )
    ) or upper(btrim(coalesce(p_requested_provider,'')))='ROYAL EXPRESS';
  v_provider text;
  v_region text := 'UNRESOLVED';
  v_mode text := 'UNRESOLVED';
  v_reason text := 'UNRESOLVED';
  v_map_required boolean := false;
  v_station_required boolean := false;
  v_explicit_station boolean := (
    -- EXPLICIT_HIGHWAY_SELECTION_20261022: mirror the Data Entry selector.
    lower(btrim(coalesce(p_township,''))) in ('ဂိတ်ချ','h.terminal drop-off','highway terminal drop-off')
    or upper(btrim(coalesce(p_requested_provider,'')))='H.TERMINAL DROP-OFF'
    or (coalesce(p_item_price,0) <= 0
      and lower(coalesce(p_delivery_address,'')) ~ '(ဂိတ်ချပေးရန်|အဝေးပြေးကားဝင်း|highway bus station|highway station)')
  );
begin
  -- Dagon's full names are geographic aliases, never an implicit Royal assignment.
  -- The provider-specific Royal tariff is selected only for an explicit request below.
  if v_explicit_station then
    return jsonb_build_object(
      'provider_code','H.TERMINAL DROP-OFF',
      'reason','EXPLICIT_HIGHWAY_STATION_V120',
      'region_code','OUTSIDE_CORE',
      'delivery_mode','HIGHWAY_BUS_STATION',
      'map_required',false,
      'station_required',true,
      'destination_key',v_key,
      'matched_destination',v_legacy->>'matched_destination',
      'royal_available',false,
      'build','EXPLICIT_HIGHWAY_STATION_V120_20260923'
    );
  end if;

  if v_legacy->>'provider_code'='A WERE TAW DELIVERY SERVICE'
     and v_key in ('မှော်ဘီ','လှည်းကူး','ထောက်ကြံ့') then
    return jsonb_build_object('provider_code','A WERE TAW DELIVERY SERVICE',
      'reason','AWT_APPROVED_SERVICE_AREA','region_code','YANGON',
      'delivery_mode','THIRD_PARTY_TRANSFER','map_required',false,'station_required',false,
      'destination_key',v_key,'matched_destination',v_legacy->>'matched_destination',
      'royal_available',false,'build','AWT_REGISTRATION_FINANCE_20261222');
  end if;
  if v_key='' then
    return jsonb_build_object(
      'provider_code',null,'reason',v_reason,'region_code',v_region,
      'delivery_mode',v_mode,'map_required',false,'station_required',false,
      'destination_key',v_key,'matched_destination',null,
      'build','YANGON_DYNAMIC_ZONING_V37_20260915'
    );
  end if;

  if (upper(btrim(coalesce(p_requested_provider,'')))='ROYAL EXPRESS'
      or (nullif(btrim(coalesce(p_requested_provider,'')),'') is null
          and coalesce(p_township,'') ~* '(^|[[:space:](-])royal([[:space:]_-]*express)?([[:space:])_-]|$)'))
    and v_key in ('တောင်ဒဂုံ','အရှေ့ဒဂုံ','မြောက်ဒဂုံ','ဒဂုံဆိပ်ကမ်း')
    and exists (select 1 from public.be_data_entry_tariff_catalog c where c.destination_key=v_key||'-royal' and c.provider_code='ROYAL EXPRESS' and c.is_active) then
    return jsonb_build_object('provider_code','ROYAL EXPRESS','reason','EXPLICIT_ROYAL_DAGON','region_code','YANGON','delivery_mode','ROYAL_EXPRESS','map_required',false,'station_required',false,'destination_key',v_key||'-royal','matched_destination',v_key,'royal_available',true,'build','DAGON_PROVIDER_TARIFF_20261126');
  end if;

  if v_key = any(array[
    'dala','ဒလ',
    'seikgyikanaungto','seikkyikanaungto','ဆိပ်ကြီးခနောင်တို'
  ]::text[]) then
    v_provider := 'ROYAL EXPRESS';
    v_region := 'OUTSIDE_CORE';
    v_mode := 'ROYAL_EXPRESS';
    v_reason := 'YANGON_OUT_OF_SCOPE_ROYAL_V37';
    v_map_required := false;
    v_station_required := false;
  elsif v_key = any(array[
    'yangon','rangoon','ရန်ကုန်',
    'thanlyin','syriam','သန်လျင်',
    'thongwa','thone gwa','thone-gwa','သုံးခွ'
  ]::text[]) then
    v_provider := 'BRITIUM'; v_region := 'YANGON';
    v_mode := 'DOORSTEP_MAP'; v_reason := 'EXACT_BRITIUM_ROUTE'; v_map_required := true;
  elsif v_legacy_reason='MANDALAY_BRANCH_SERVICE_AREA' then
    v_provider := 'MDY BRANCH'; v_region := 'MANDALAY';
    v_mode := 'DOORSTEP_MAP'; v_reason := v_legacy_reason; v_map_required := true;
  elsif v_legacy_reason='NAYPYITAW_SKY_DELI_SERVICE_AREA' then
    v_provider := 'SKY DELI'; v_region := 'NAYPYITAW';
    v_mode := 'DOORSTEP_MAP'; v_reason := v_legacy_reason; v_map_required := true;
  elsif v_legacy_reason='EXACT_BRITIUM_ROUTE' then
    v_provider := 'BRITIUM'; v_region := 'YANGON';
    v_mode := 'DOORSTEP_MAP'; v_reason := v_legacy_reason; v_map_required := true;
  else
    v_region := 'OUTSIDE_CORE';
    if coalesce(p_item_price,0)>0
       or btrim(coalesce(p_delivery_address,''))<>''
       or v_royal_available then
      v_provider := 'ROYAL EXPRESS'; v_mode := 'ROYAL_EXPRESS';
      v_reason := case when coalesce(p_item_price,0)>0
        then 'OUTSIDE_CORE_ROYAL_WITH_ITEM_PRICE' else 'OUTSIDE_CORE_ROYAL_DEFAULT' end;
    else
      v_provider := 'H.TERMINAL DROP-OFF'; v_mode := 'HIGHWAY_BUS_STATION';
      v_reason := 'OUTSIDE_CORE_HIGHWAY_STATION'; v_station_required := true;
    end if;
  end if;

  -- Do not assign Royal via the generic address/item-price fallback when the exact destination is excluded.
  -- Known branch/direct routes and explicit highway drop-offs retain the original behavior.
  if v_provider='ROYAL EXPRESS' and v_legacy_reason='ROYAL_OUTSIDE_CONFIRMED_COVERAGE' then
    v_provider:=null; v_mode:='UNRESOLVED'; v_reason:=v_legacy_reason;
    v_royal_available:=false; v_map_required:=false; v_station_required:=false;
  end if;
  return jsonb_build_object(
    'provider_code',v_provider,'reason',v_reason,'region_code',v_region,
    'delivery_mode',v_mode,'map_required',v_map_required,
    'station_required',v_station_required,'destination_key',v_key,
    'matched_destination',v_legacy->>'matched_destination',
    'royal_available', (v_royal_available or (v_key in ('တောင်ဒဂုံ','အရှေ့ဒဂုံ','မြောက်ဒဂုံ','ဒဂုံဆိပ်ကမ်း') and exists(select 1 from public.be_data_entry_tariff_catalog c where c.destination_key=v_key||'-royal' and c.provider_code='ROYAL EXPRESS' and c.is_active))),
    'build','YANGON_DYNAMIC_ZONING_V37_20260915'
  );
end
$function$;

CREATE OR REPLACE FUNCTION public.be_image_tariff_weight_surcharge_v1(p_zone text, p_township text, p_tier text, p_weight numeric, p_included numeric, p_fallback_per_kg bigint)
 RETURNS bigint
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$ with input as (select ceil(greatest(0::numeric,coalesce(p_weight,0))) w,greatest(0::numeric,coalesce(p_included,0)) included,upper(btrim(coalesce(p_zone,''))) zone) select case when upper(btrim(coalesce(p_tier,'')))='STANDARD' and (zone in('YGN','YANGON','MDY','MANDALAY','AWT') or (zone='BRANCH' and btrim(coalesce(p_township,'')) in('မန္တလေး','Mandalay'))) then (greatest(0::numeric,least(w,10)-3)*500+greatest(0::numeric,least(w,20)-10)*1000+greatest(0::numeric,w-20)*1500)::bigint when upper(btrim(coalesce(p_tier,'')))='STANDARD' and (zone='NPT' or (zone='BRANCH' and btrim(p_township)='နေပြည်တော်')) then (greatest(0::numeric,w-3)*1500)::bigint else ceil(greatest(0::numeric,w-included)*coalesce(p_fallback_per_kg,0))::bigint end from input; $function$;

CREATE OR REPLACE FUNCTION public.be_data_entry_financial_v2_calculate_v19_legacy(p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
declare
  v_payload jsonb := coalesce(p_payload,'{}'::jsonb);
  v_item_price numeric := case
    when btrim(coalesce(p_payload->>'item_price','')) ~ '^[0-9]+([.][0-9]+)?$'
      then (p_payload->>'item_price')::numeric
    else null
  end;
  v_route jsonb := public.be_data_entry_delivery_route_v26(p_payload->>'township',v_item_price,p_payload->>'delivery_address',p_payload->>'service_provider_code');
  v_station jsonb := public.be_data_entry_handoff_station_v19(
    p_payload->>'handoff_station_code',p_payload->>'handoff_station_name'
  );
  v_provider text := nullif(v_route->>'provider_code','');
  v_requested_provider text := upper(nullif(btrim(coalesce(p_payload->>'service_provider_code','')),''));
  v_result jsonb;
  v_data jsonb;
  v_resolution jsonb;
  v_warnings jsonb;
begin
  if v_provider is null then
    return jsonb_build_object(
      'ok',false,'build','DATA_ENTRY_DELIVERY_ROUTING_WAYPLAN_REGIONS_V19_20260903',
      'errors',jsonb_build_array(jsonb_build_object(
        'code','DELIVERY_ROUTE_UNRESOLVED','field','township',
        'message','Enter a recognized township before calculating.'
      )),'data','{}'::jsonb,'server_resolution',jsonb_build_object('delivery_route',v_route)
    );
  end if;
  if coalesce((v_route->>'station_required')::boolean,false)
     and not coalesce((v_station->>'valid')::boolean,false) then
    return jsonb_build_object(
      'ok',false,'build','DATA_ENTRY_DELIVERY_ROUTING_WAYPLAN_REGIONS_V19_20260903',
      'errors',jsonb_build_array(jsonb_build_object(
        'code','HIGHWAY_HANDOFF_STATION_REQUIRED','field','handoff_station_code',
        'message','Choose Aung Mingalar, Dagon Ayar/Thiri, or enter another highway station before calculating.'
      )),
      'data',jsonb_build_object(
        'service_provider_code',v_provider,'delivery_region',v_route->>'region_code',
        'delivery_route_mode',v_route->>'delivery_mode','location_required',false
      ),
      'server_resolution',jsonb_build_object('delivery_route',v_route,'handoff_station',v_station)
    );
  end if;

  v_payload := v_payload || jsonb_build_object(
    'service_provider_code',v_provider,
    'delivery_region',v_route->>'region_code',
    'delivery_route_mode',v_route->>'delivery_mode',
    'location_required',coalesce((v_route->>'map_required')::boolean,false),
    'handoff_station_code',case when coalesce((v_route->>'station_required')::boolean,false) then v_station->>'code' else null end,
    'handoff_station_name',case when coalesce((v_route->>'station_required')::boolean,false) then v_station->>'name' else null end
  );

  if v_provider='A WERE TAW DELIVERY SERVICE' then
    v_payload:=v_payload||jsonb_build_object('township',v_route->>'matched_destination');
  end if;
  if coalesce((v_route->>'station_required')::boolean,false) then v_payload := v_payload || jsonb_build_object('delivery_charges',public.be_manual_handoff_charge(v_payload,v_station->>'code')); end if; v_result := public.be_data_entry_financial_v2_calculate_v13_2_legacy(v_payload);
  v_data := coalesce(v_result->'data','{}'::jsonb)||jsonb_build_object(
    'service_provider_code',v_provider,
    'delivery_region',v_route->>'region_code',
    'delivery_route_mode',v_route->>'delivery_mode',
    'location_required',coalesce((v_route->>'map_required')::boolean,false),
    'handoff_station_code',case when coalesce((v_route->>'station_required')::boolean,false) then v_station->>'code' else null end,
    'handoff_station_name',case when coalesce((v_route->>'station_required')::boolean,false) then v_station->>'name' else null end
  );
  v_resolution := coalesce(v_result->'server_resolution','{}'::jsonb)||jsonb_build_object(
    'service_provider_code',v_provider,
    'delivery_region',v_route->>'region_code',
    'delivery_route_mode',v_route->>'delivery_mode',
    'map_required',coalesce((v_route->>'map_required')::boolean,false),
    'station_required',coalesce((v_route->>'station_required')::boolean,false),
    'delivery_route',v_route,
    'handoff_station',case when coalesce((v_route->>'station_required')::boolean,false) then v_station else null end,
    'client_service_provider_ignored',v_requested_provider is distinct from v_provider
  );
  v_warnings := coalesce(v_result->'warnings','[]'::jsonb);
  if v_requested_provider is not null and v_requested_provider is distinct from v_provider then
    v_warnings := v_warnings||jsonb_build_array(jsonb_build_object(
      'code','SERVICE_PROVIDER_AUTO_CORRECTED',
      'message','The service provider was corrected from the authoritative region and item-price routing rule.',
      'requested_provider',v_requested_provider,'resolved_provider',v_provider
    ));
  end if;

  return v_result||jsonb_build_object(
    'build','DATA_ENTRY_DELIVERY_ROUTING_WAYPLAN_REGIONS_V19_20260903',
    'data',v_data,'server_resolution',v_resolution,'warnings',v_warnings
  );
end
$function$;

CREATE OR REPLACE FUNCTION public.be_data_entry_financial_v2_calculate(p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
declare
  v_requested_base boolean := coalesce(p_payload#>'{collection_pricing_input,usePublishedBase}'='true'::jsonb,false)
    and nullif(btrim(p_payload->>'delivery_charges'),'') is null
    and upper(btrim(coalesce(p_payload->>'amount_entry_type',''))) in
      ('ITEM_PRICE_PLUS_DECLARED_DELIVERY','TOTAL_AMOUNT_INCLUDING_DELIVERY','DELIVERY_CHARGE_ONLY');
  v_payload jsonb := public.be_normalize_prepaid_input(
    case when v_requested_base then p_payload||jsonb_build_object('delivery_charges',0) else p_payload end);
  v_result jsonb; v_data jsonb; v_reconciled jsonb; v_royal jsonb;
  v_type text := upper(v_payload->>'amount_entry_type');
  v_provider text;
  v_actual numeric;
  v_volumetric numeric;
  v_auto_base boolean;
  v_base bigint;
  v_awt jsonb; v_awt_key text; v_awt_fee bigint; v_awt_item bigint; v_awt_cod bigint;
  v_merchant text := upper(btrim(coalesce(p_payload->>'merchant_id','')));
begin
  -- Legacy quote compatibility is an explicitly authorized read-only route.
  -- Never grant access to the retired calculators or expose their underlying tables.
  if p_payload ? 'legacy_quote_v2' then
    if jsonb_typeof(p_payload->'legacy_quote_v2') is distinct from 'object' then
      raise exception 'LEGACY_QUOTE_INVALID_PAYLOAD' using errcode='22023';
    end if;
    if not coalesce((public.be_data_entry_actor_access_v57('create',false)->>'allowed')::boolean,false) then
      if auth.uid() is null
         or not public.be_tariff_access_allowed(false)
         or public.be_current_role() not in ('finance','finance_manager','finance_user','accountant') then
        raise exception 'LEGACY_QUOTE_PERMISSION_DENIED' using errcode='42501';
      end if;
      perform public.be_finance_assert_internal_v3();
    end if;
    return jsonb_build_object('ok',true,'data',
      private.be_legacy_data_entry_financial_quote_impl_v1(
        (p_payload#>>'{legacy_quote_v2,merchant_id}')::text,
        (p_payload#>>'{legacy_quote_v2,township}')::text,
        (p_payload#>>'{legacy_quote_v2,customer_tier}')::text,
        (p_payload#>>'{legacy_quote_v2,amount_entry_type}')::text,
        (p_payload#>>'{legacy_quote_v2,item_price}')::bigint,
        (p_payload#>>'{legacy_quote_v2,delivery_charges}')::bigint,
        (p_payload#>>'{legacy_quote_v2,merchant_stated_total_amount}')::bigint,
        (p_payload#>>'{legacy_quote_v2,additional_customer_charge}')::bigint,
        (p_payload#>>'{legacy_quote_v2,cbm_surcharge}')::bigint,
        (p_payload#>>'{legacy_quote_v2,other_surcharge}')::bigint,
        (p_payload#>>'{legacy_quote_v2,merchant_payable_charges}')::bigint,
        (p_payload#>>'{legacy_quote_v2,other_merchant_credits}')::bigint,
        (p_payload#>>'{legacy_quote_v2,actual_weight_kg}')::numeric
      ));
  end if;



  if v_merchant in ('BBB','BLK') then
    v_merchant:=public.be_resolve_bulk_merchant_name(v_payload->>'source_merchant_name');
    if v_merchant is null then
      return jsonb_build_object('ok',false,'errors',jsonb_build_array(jsonb_build_object('code','CONSOLIDATED_SOURCE_MERCHANT_REQUIRED','field','source_merchant_name','message','Original merchant "'||coalesce(v_payload->>'source_merchant_name','')||'" needs a unique approved name/code mapping.')));
    end if;
    v_payload:=v_payload||jsonb_build_object('merchant_id',v_merchant,'container_merchant_code',v_merchant);
  end if;
  v_volumetric := private.be_registration_volumetric_weight(v_payload->'collection_pricing_input');
  if v_volumetric is not null then
    if coalesce(v_payload->>'weight_kg','') !~ '^[0-9]+([.][0-9]+)?$'
       or (v_payload->>'weight_kg')::numeric<=0 then
      raise exception 'Enter a positive actual weight for volumetric pricing.' using errcode='22023';
    end if;
    v_actual := (v_payload->>'weight_kg')::numeric;
    v_payload := v_payload || jsonb_build_object('weight_kg', greatest(v_actual,v_volumetric),'cbm_surcharge',0);
  end if;
  v_auto_base := v_requested_base;
  if v_auto_base then
    -- Quote a provisional zero to resolve the same effective base, tier and provider as Save.
    v_result := public.be_data_entry_financial_v2_calculate_v21_legacy(v_payload||jsonb_build_object('delivery_charges',0));
    if not coalesce((v_result->>'ok')::boolean,false) then return v_result; end if;
    v_base := nullif(v_result#>>'{data,base_tariff}','')::bigint;
    if v_base is null or v_base<0 then
      raise exception 'No published base charge was returned for this parcel.' using errcode='22023';
    end if;
    v_payload := v_payload||jsonb_build_object('delivery_charges',v_base);
  end if;
  v_result := public.be_data_entry_financial_v2_calculate_v21_legacy(v_payload);
  if v_auto_base and coalesce((v_result->>'ok')::boolean,false) then
    v_result := jsonb_set(v_result,'{data}',(v_result->'data')||jsonb_build_object('registration_published_base_mmk',v_base));
  end if;
  if v_volumetric is not null and coalesce((v_result->>'ok')::boolean,false) then
    v_result := jsonb_set(v_result,'{data}',(v_result->'data')||jsonb_build_object(
      'weight_kg',v_actual,'registration_volumetric_weight_kg',v_volumetric,
      'registration_billable_weight_kg',ceil(greatest(v_actual,v_volumetric))));
  end if;
  if v_payload->>'container_merchant_code' in ('BBB','BLK') and coalesce((v_result->>'ok')::boolean,false) then
    v_result := jsonb_set(v_result,'{data}',coalesce(v_result->'data','{}'::jsonb)||jsonb_build_object(
      'source_merchant_name',v_payload->>'source_merchant_name','container_merchant_code',v_merchant));
  end if;

  if not coalesce((v_result->>'ok')::boolean,false) then return v_result; end if;
  v_data := coalesce(v_result->'data','{}'::jsonb);
  v_provider := upper(btrim(coalesce(v_data->>'service_provider_code',p_payload->>'service_provider_code','')));
  if v_provider='A WERE TAW DELIVERY SERVICE' then
    -- Retain the full carrier fee for COD/merchant settlement; record separate 40/60 revenue shares.
    v_awt_key:=case public.be_data_entry_destination_key_v17(v_data->>'township') when 'မှော်ဘီ' then 'hmawbi' when 'လှည်းကူး' then 'hlegu' when 'ထောက်ကြံ့' then 'htauk-kyant' end;
    if v_awt_key is null or v_merchant='GSK' or coalesce(v_payload->>'prepaid_delivery','false')='true'
       or coalesce(v_payload#>>'{collection_pricing_input,royalItemOnly}','false')='true'
       or coalesce(nullif(v_payload#>>'{collection_pricing_input,collectionOverride}',''),'')<>''
       or coalesce(nullif(v_payload->>'additional_customer_charge','')::numeric,0)<>0
       or coalesce(nullif(v_payload->>'cbm_surcharge','')::numeric,0)<>0
       or coalesce(nullif(v_payload->>'other_surcharge','')::numeric,0)<>0
       or v_type not in ('ITEM_PRICE_PLUS_DECLARED_DELIVERY','TOTAL_AMOUNT_INCLUDING_DELIVERY','DELIVERY_CHARGE_ONLY','EXACT_COLLECTION_AMOUNT')
       or coalesce(nullif(v_payload->>'weight_kg','')::numeric,0)<=0 then
      return v_result||jsonb_build_object('ok',false,'errors',jsonb_build_array(jsonb_build_object('code','AWT_FINANCE_REVIEW_REQUIRED','message','A Were Taw requires a positive weight and supported standard collection terms. Send special or prepaid settlement terms to Finance for review.')));
    end if;
    v_awt:=private.be_delivery_partner_contract_preview_v1(v_provider,v_awt_key,(v_payload->>'weight_kg')::numeric,0);
    v_awt_fee:=(v_awt->>'delivery_fee_mmk')::bigint;
    v_awt_cod:=(v_data->>'cod_amount')::bigint;
    v_awt_item:=case when v_type='DELIVERY_CHARGE_ONLY' then 0 when v_type='EXACT_COLLECTION_AMOUNT' then v_awt_cod-v_awt_fee else coalesce(nullif(v_payload->>'item_price','')::bigint,0) end;
    if v_awt_item<0 or v_awt_cod is distinct from v_awt_item+v_awt_fee
      or (v_data->>'base_tariff')::bigint is distinct from (v_awt->>'base_fee_mmk')::bigint
      or (v_data->>'weight_surcharge')::bigint is distinct from (v_awt->>'weight_surcharge_mmk')::bigint
      or (v_data->>'net_system_delivery_charge')::bigint is distinct from v_awt_fee
      or (v_type='EXACT_COLLECTION_AMOUNT' and nullif(v_payload->>'item_price','') is not null and (v_payload->>'item_price')::bigint<>v_awt_item)
    then
      return v_result||jsonb_build_object('ok',false,'errors',jsonb_build_array(jsonb_build_object('code','AWT_TARIFF_RECONCILIATION_REQUIRED','message','Receiver collection must reconcile to the approved A Were Taw delivery fee and the item price. Recalculate using the published base tariff.')));
    end if;
    v_awt:=private.be_delivery_partner_contract_preview_v1(v_provider,v_awt_key,(v_payload->>'weight_kg')::numeric,v_awt_item);
    if not private.be_contract_cash_terms_valid_v1(v_awt) then raise exception 'AWT contract share validation failed'; end if;
    return jsonb_set(v_result,'{data}',v_data||jsonb_build_object(
      'awt_delivery_pricing',v_awt,'britium_delivery_entitlement',(v_awt->>'britium_share_mmk')::bigint,
      'partner_delivery_entitlement',(v_awt->>'partner_share_mmk')::bigint,
      'britium_share_mmk',(v_awt->>'britium_share_mmk')::bigint,
      'partner_share_mmk',(v_awt->>'partner_share_mmk')::bigint,
      'validation_message','Ready. A Were Taw approved fee: Britium 40%, A Were Taw 60%; partner contract cash activation remains controlled by Finance.'));
  end if;
  if v_provider<>'ROYAL EXPRESS' then return v_result; end if;
  -- Add the signed Royal claim quote to the existing result, without changing contractual COD or posting balances.
  begin
  v_data := v_data || jsonb_build_object('royal_claim_model',private.be_royal_claim_quote_v1(jsonb_build_object(
    'destination',coalesce(nullif(v_data->>'township',''),p_payload->>'township'),
    'merchant_code',v_merchant,
    'item_price',case when p_payload#>>'{collection_pricing_input,royalItemOnly}'='true' then p_payload->>'merchant_stated_total_amount' else coalesce(nullif(nullif(btrim(p_payload->>'item_price'),'-'),'—'),'0') end,
    'weight_kg',v_payload->>'weight_kg',
    'declared_delivery',case when v_auto_base then v_base::text else coalesce(nullif(nullif(btrim(p_payload->>'delivery_charges'),'-'),'—'),'0') end,
    'payment_mode',case when p_payload#>>'{collection_pricing_input,royalItemOnly}'='true' then 'ITEM_PRICE_ONLY' when v_type='EXACT_COLLECTION_AMOUNT' then 'EXACT_COLLECTION'
       when v_type='DELIVERY_CHARGE_ONLY' then 'DELIVERY_CHARGES_ONLY'
       when coalesce(v_payload->>'prepaid_delivery','false')='true' then 'ITEM_PRICE_ONLY'
       else 'AUTOMATIC' end,
    'product_value_required',coalesce(p_payload#>>'{collection_pricing_input,royalItemOnly}','false')<>'true' and v_type='EXACT_COLLECTION_AMOUNT' and coalesce(nullif(p_payload->>'item_price',''),'0')='0'
       and coalesce(nullif(p_payload->>'merchant_stated_total_amount',''),'0')<>'0',
    'outcome','PENDING'
  )));
  exception when others then
    v_data := v_data || jsonb_build_object('royal_claim_model',jsonb_build_object('ok',false,'review_only',true,'review_status','HOLD_CLAIM_CALCULATION_ERROR','posting_allowed',false));
  end;

  if v_type not in ('ITEM_PRICE_PLUS_DECLARED_DELIVERY','TOTAL_AMOUNT_INCLUDING_DELIVERY','DELIVERY_CHARGE_ONLY') or v_merchant='GSK' then
    return jsonb_set(v_result,'{data}',v_data||private.be_royal_quote_terms_20261216(
      coalesce(nullif(v_data->>'township',''),p_payload->>'township'),
      nullif(v_data->>'cod_amount','')::numeric,
      nullif(v_payload->>'item_price','')::numeric,
      nullif(v_payload->>'weight_kg','')::numeric));
  end if;

  v_royal := public.be_data_entry_royal_commission_v27(coalesce(nullif(v_data->>'township',''),p_payload->>'township'));
  if not coalesce((v_royal->>'matched')::boolean,false) then
    return v_result||jsonb_build_object(
      'build','DATA_ENTRY_ROYAL_PARTNER_COMMISSION_V27_20260905',
      'warnings',coalesce(v_result->'warnings','[]'::jsonb)||jsonb_build_array(jsonb_build_object(
        'code','ROYAL_COMMISSION_TARIFF_NOT_FOUND',
        'message','The Royal township has no active approved tariff; Britium commission remains zero for review.')),
      'data',v_data||v_royal||private.be_royal_quote_terms_20261216(coalesce(nullif(v_data->>'township',''),p_payload->>'township'),nullif(v_data->>'cod_amount','')::numeric,nullif(v_payload->>'item_price','')::numeric,nullif(v_payload->>'weight_kg','')::numeric));
  end if;

  v_reconciled := public.be_reconcile_declared_delivery_v21(
    v_payload->>'merchant_id',v_type,
    coalesce(nullif(btrim(v_payload->>'item_price'),'')::bigint,0),
    coalesce(nullif(btrim(v_payload->>'delivery_charges'),'')::bigint,0),
    coalesce(nullif(v_data->>'backend_calculated_delivery_surcharges','')::bigint,0),
    (v_royal->>'commission_mmk')::bigint,
    coalesce(nullif(btrim(v_payload->>'merchant_payable_charges'),'')::bigint,0),
    coalesce(nullif(btrim(v_payload->>'other_merchant_credits'),'')::bigint,0));

  return v_result||jsonb_build_object(
    'build','DATA_ENTRY_ROYAL_PARTNER_COMMISSION_V27_20260905',
    'data',v_data||v_reconciled||v_royal||private.be_royal_quote_terms_20261216(coalesce(nullif(v_data->>'township',''),p_payload->>'township'),nullif(coalesce(v_reconciled->>'cod_amount',v_data->>'cod_amount'),'')::numeric,nullif(v_payload->>'item_price','')::numeric,nullif(v_payload->>'weight_kg','')::numeric)||jsonb_build_object(
      'royal_partner_tariff_mmk',(v_royal->>'normal_tariff_mmk')::bigint,
      'royal_partner_commission_rate_percent',15,
      'royal_partner_commission_mmk',(v_royal->>'commission_mmk')::bigint,
      'britium_entitlement_rule','ROYAL_PARTNER_NORMAL_TARIFF_15_PERCENT',
      'calculation_version','DECLARED_DELIVERY_RECONCILIATION_ROYAL_V27',
      'validation_message','Ready. Royal Express commission is 15% of the approved normal township tariff and is recorded as Britium entitlement for this way.'));
end
$function$;
-- Add only the three approved STANDARD tariffs; historical Royal rows remain untouched.
insert into public.be_parcel_tariffs_v2(id,township,customer_tier,tariff_zone,tariff_zone_code,base_tariff,included_kg,extra_per_kg,commitment_min_ways,commitment_refund_per_way,status,effective_from,note)
select nextval('public.be_parcel_tariffs_v2_id_seq'),c.destination_name,'STANDARD','A WERE TAW DELIVERY SERVICE','AWT',c.standard_rate_mmk::bigint,3,500,0,0,'ACTIVE',public.be_business_date(),'MD confirmed 2026-12-21; A Were Taw 40/60; progressive 500/1000/1500 weight bands.'
from public.be_data_entry_tariff_catalog c
where c.provider_code='A WERE TAW DELIVERY SERVICE' and c.is_active
and c.destination_name in ('မှော်ဘီ (အဝယ်တော်)','လှည်းကူး (အဝယ်တော်)','ထောက်ကြန့် (အဝယ်တော်)')
and not exists(select 1 from public.be_parcel_tariffs_v2 t where public.be_approved_tariff_lookup_key(t.township)=public.be_approved_tariff_lookup_key(c.destination_name) and t.customer_tier='STANDARD' and t.status='ACTIVE' and t.effective_from<=public.be_business_date() and (t.effective_to is null or t.effective_to>=public.be_business_date()));
-- Use a distinct third-party transfer mode rather than mislabel A Were Taw as Royal.
alter table public.be_data_entry_parcel_details drop constraint be_data_entry_delivery_mode_v19_ck;
alter table public.be_data_entry_parcel_details add constraint be_data_entry_delivery_mode_v19_ck check(delivery_route_mode is null or delivery_route_mode in ('DOORSTEP_MAP','ROYAL_EXPRESS','HIGHWAY_BUS_STATION','THIRD_PARTY_TRANSFER'));
alter table public.be_data_entry_parcel_details drop constraint be_data_entry_handoff_station_v19_ck;
alter table public.be_data_entry_parcel_details add constraint be_data_entry_handoff_station_v19_ck check(delivery_route_mode is null or (delivery_route_mode='DOORSTEP_MAP' and location_required and handoff_station_code is null and handoff_station_name is null) or (delivery_route_mode in ('ROYAL_EXPRESS','THIRD_PARTY_TRANSFER') and not location_required and handoff_station_code is null and handoff_station_name is null) or (delivery_route_mode='HIGHWAY_BUS_STATION' and not location_required and handoff_station_code in ('AUNG_MINGALAR','DAGON_AYAR_THIRI','OTHER') and length(btrim(coalesce(handoff_station_name,'')))>=3));

CREATE OR REPLACE FUNCTION public.be_cs_thirdparty_queue_v1(p_search text DEFAULT NULL::text, p_outcome text DEFAULT 'ALL'::text, p_limit integer DEFAULT 200)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_role text;v_rows jsonb;v_total int;
begin
 if auth.uid() is null then return jsonb_build_object('ok',false,'error','AUTH_REQUIRED');end if;
 v_role:=lower(replace(coalesce(public.be_current_role(),''),'-','_'));
 if v_role not in ('customer_service','cs','support','superadmin','super_admin','admin','operation_manager','finance','finance_manager','accountant')
 then return jsonb_build_object('ok',false,'error','CS_OR_FINANCE_ROLE_REQUIRED');end if;
 if upper(coalesce(p_outcome,'ALL')) <> 'ALL' and upper(p_outcome) not in ('UNCONFIRMED','DELIVERED','RTO','FAILED','POSTPONED','NO_ATTEMPT','UNREACHABLE','REFUSED','ADDRESS_ISSUE','LOST','DAMAGED','HANDED_TO_PARTNER','OTHER')
 then return jsonb_build_object('ok',false,'error','INVALID_OUTCOME');end if;
 with source as (
 select eligible.delivery_way_id,
   max(eligible.scheduled_on) last_schedule_date,
   sum(eligible.schedule_occurrences)::bigint schedule_occurrences
 from (
  select sch.delivery_way_id,max(sch.scheduled_on) scheduled_on,count(*)::bigint schedule_occurrences
  from private.be_thirdparty_schedule_way_rows_v1 sch
  where sch.scheduled_on >= (public.be_golive_live_cutoff_v1() at time zone 'Asia/Yangon')::date
    and private.be_current_operational_way_v1(sch.delivery_way_id)
  group by sch.delivery_way_id
  union all
  select p.delivery_way_id,null::date as scheduled_on,0::bigint schedule_occurrences
  from public.be_data_entry_parcel_details p
  where (p.delivery_route_mode='ROYAL_EXPRESS' or (p.delivery_route_mode='THIRD_PARTY_TRANSFER' and p.financial_quote->>'service_provider_code'='A WERE TAW DELIVERY SERVICE'))
    and private.be_current_operational_way_v1(p.delivery_way_id)
  group by p.delivery_way_id
 ) eligible
 group by eligible.delivery_way_id
), info as (
 select s.delivery_way_id,s.last_schedule_date,s.schedule_occurrences,
  coalesce(nullif(p.merchant_id,''),mm.merchant_code) merchant_code,
  mm.merchant_name,
  p.recipient_name,
  p.parcel_status system_parcel_status,
  p.cod_amount system_cod_amount,
  coalesce(c.outcome,'UNCONFIRMED') cs_outcome,c.reason_code,c.provider_code,
  c.notes,c.evidence_ref,c.updated_at confirmation_at,coalesce(c.revision,0) revision,
  f.finance_review_status, f.verified_cash_received_mmk, f.actual_settlement_posted,
  (nullif(p.merchant_id,'') is not null and p.merchant_id <> split_part(s.delivery_way_id,'-',2)) merchant_prefix_conflict
 from source s
 left join public.be_data_entry_parcel_details p on p.delivery_way_id=s.delivery_way_id
 left join public.be_merchant_master mm on mm.merchant_code=coalesce(nullif(p.merchant_id,''),split_part(s.delivery_way_id,'-',2))
 left join public.be_thirdparty_cs_current_v1 c on c.delivery_way_id=s.delivery_way_id
 left join public.be_thirdparty_finance_review_v1 f on f.delivery_way_id=s.delivery_way_id
 )
 select count(*) into v_total from info
 where (nullif(btrim(coalesce(p_search,'')),'') is null or delivery_way_id ilike '%'||p_search||'%' or merchant_name ilike '%'||p_search||'%' or upper(btrim(p_search)) = ANY(private.be_verified_manual_way_ids(delivery_way_id)))
 and (upper(coalesce(p_outcome,'ALL'))='ALL' or cs_outcome=upper(p_outcome));
 with source as (
 select eligible.delivery_way_id,
   max(eligible.scheduled_on) last_schedule_date,
   sum(eligible.schedule_occurrences)::bigint schedule_occurrences
 from (
  select sch.delivery_way_id,max(sch.scheduled_on) scheduled_on,count(*)::bigint schedule_occurrences
  from private.be_thirdparty_schedule_way_rows_v1 sch
  where sch.scheduled_on >= (public.be_golive_live_cutoff_v1() at time zone 'Asia/Yangon')::date
    and private.be_current_operational_way_v1(sch.delivery_way_id)
  group by sch.delivery_way_id
  union all
  select p.delivery_way_id,null::date as scheduled_on,0::bigint schedule_occurrences
  from public.be_data_entry_parcel_details p
  where (p.delivery_route_mode='ROYAL_EXPRESS' or (p.delivery_route_mode='THIRD_PARTY_TRANSFER' and p.financial_quote->>'service_provider_code'='A WERE TAW DELIVERY SERVICE'))
    and private.be_current_operational_way_v1(p.delivery_way_id)
  group by p.delivery_way_id
 ) eligible
 group by eligible.delivery_way_id
), info as (
 select s.delivery_way_id,s.last_schedule_date,s.schedule_occurrences,
  coalesce(nullif(p.merchant_id,''),mm.merchant_code) merchant_code,
  mm.merchant_name,p.recipient_name,timezone('Asia/Yangon',p.created_at)::date AS registered_date,
  p.parcel_status system_parcel_status,p.cod_amount system_cod_amount,
  coalesce(c.outcome,'UNCONFIRMED') cs_outcome,c.reason_code,c.provider_code,
  c.notes,c.evidence_ref,c.updated_at confirmation_at,coalesce(c.revision,0) revision,
  f.finance_review_status,f.verified_cash_received_mmk,f.actual_settlement_posted,
  case when ps.delivery_way_id is null then 'NOT_CONFIRMED' when ps.cs_revision=coalesce(c.revision,0) then 'CONFIRMED' else 'REVIEW_AFTER_CS_CHANGE' end provider_settlement_status,
  ps.confirmed_at provider_settlement_confirmed_at,
  (nullif(p.merchant_id,'') is not null and p.merchant_id <> split_part(s.delivery_way_id,'-',2)) merchant_prefix_conflict
 from source s
 left join public.be_data_entry_parcel_details p on p.delivery_way_id=s.delivery_way_id
 left join public.be_merchant_master mm on mm.merchant_code=coalesce(nullif(p.merchant_id,''),split_part(s.delivery_way_id,'-',2))
 left join public.be_thirdparty_cs_current_v1 c on c.delivery_way_id=s.delivery_way_id
 left join public.be_thirdparty_finance_review_v1 f on f.delivery_way_id=s.delivery_way_id
 left join private.be_third_party_way_settlements ps on ps.delivery_way_id=s.delivery_way_id
 )
 select coalesce(jsonb_agg((to_jsonb(i) || jsonb_build_object('manual_way_ids',private.be_verified_manual_way_ids(i.delivery_way_id))) order by i.confirmation_at desc nulls last,i.last_schedule_date desc nulls last,i.registered_date desc nulls last,i.delivery_way_id),'[]'::jsonb) into v_rows
 from (select * from info
 where (nullif(btrim(coalesce(p_search,'')),'') is null or delivery_way_id ilike '%'||p_search||'%' or merchant_name ilike '%'||p_search||'%' or upper(btrim(p_search)) = ANY(private.be_verified_manual_way_ids(delivery_way_id)))
 and (upper(coalesce(p_outcome,'ALL'))='ALL' or cs_outcome=upper(p_outcome))
 order by confirmation_at desc nulls last,last_schedule_date desc nulls last,registered_date desc nulls last,delivery_way_id limit least(greatest(coalesce(p_limit,200),1),300)) i;
 return jsonb_build_object('ok',true,'total',v_total,'rows',v_rows,'source','current_royal_or_live_thirdparty_schedule_not_proof_of_delivery','finance_rule','confirmation creates per-merchant Finance review, not paid settlement');
end $function$;

CREATE OR REPLACE FUNCTION public.be_cs_thirdparty_confirm_v1(p_way_id text, p_provider text, p_outcome text, p_reason text, p_note text, p_evidence text DEFAULT NULL::text, p_expected_revision integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_role text;v_actor uuid;v_merchant text;v_outcome text;v_next int;v_state text;v_cod numeric;v_old int;
begin
 v_actor:=auth.uid();
 if v_actor is null then return jsonb_build_object('ok',false,'error','AUTH_REQUIRED');end if;
 v_role:=lower(replace(coalesce(public.be_current_role(),''),'-','_'));
 if v_role not in ('customer_service','cs','support','superadmin','super_admin','admin') then
 return jsonb_build_object('ok',false,'error','CS_ROLE_REQUIRED');end if;
 v_outcome:=upper(btrim(coalesce(p_outcome,'')));
 if v_outcome not in('DELIVERED','RTO','FAILED','POSTPONED','NO_ATTEMPT','UNREACHABLE','REFUSED','ADDRESS_ISSUE','LOST','DAMAGED','HANDED_TO_PARTNER','OTHER') then
 return jsonb_build_object('ok',false,'error','INVALID_OUTCOME');end if;
 if length(btrim(coalesce(p_note,'')))<8 or length(p_note)>2000 then return jsonb_build_object('ok',false,'error','NOTE_MIN_8_MAX_2000');end if;
 if length(btrim(coalesce(p_provider,'')))<2 or length(p_provider)>100 then return jsonb_build_object('ok',false,'error','PROVIDER_REQUIRED');end if;
 if v_outcome<>'DELIVERED' and length(btrim(coalesce(p_reason,'')))<2 then return jsonb_build_object('ok',false,'error','FAILURE_REASON_REQUIRED');end if;
 if p_evidence is not null and length(p_evidence)>500 then return jsonb_build_object('ok',false,'error','EVIDENCE_REFERENCE_TOO_LONG');end if;
 if not private.be_current_operational_way_v1(p_way_id)then return jsonb_build_object('ok',false,'error','ARCHIVED_OR_NONCURRENT_WAY');end if;
 if not (
 exists(select 1 from private.be_thirdparty_schedule_way_rows_v1 where delivery_way_id=p_way_id and scheduled_on>=(public.be_golive_live_cutoff_v1()at time zone 'Asia/Yangon')::date)
 or exists(select 1 from public.be_data_entry_parcel_details p
    where p.delivery_way_id=p_way_id and (p.delivery_route_mode='ROYAL_EXPRESS' or (p.delivery_route_mode='THIRD_PARTY_TRANSFER' and p.financial_quote->>'service_provider_code'='A WERE TAW DELIVERY SERVICE'))
    and private.be_current_operational_way_v1(p.delivery_way_id))
) then return jsonb_build_object('ok',false,'error','NOT_IN_CURRENT_THIRD_PARTY_SCOPE');end if;
 select merchant_id,cod_amount into v_merchant,v_cod from public.be_data_entry_parcel_details where delivery_way_id=p_way_id;
 if v_merchant is null then
  v_merchant:=nullif(split_part(p_way_id,'-',2),'');
  if not exists(select 1 from public.be_merchant_master where merchant_code=v_merchant) then v_merchant:=null;end if;
 end if;
 select revision into v_old from public.be_thirdparty_cs_current_v1 where delivery_way_id=p_way_id for update;
 if coalesce(v_old,0)<>coalesce(p_expected_revision,0) then return jsonb_build_object('ok',false,'error','STALE_REVISION_REFRESH_REQUIRED','current_revision',coalesce(v_old,0));end if;
 v_next:=coalesce(v_old,0)+1;
 insert into public.be_thirdparty_cs_current_v1(delivery_way_id,merchant_code,provider_code,outcome,reason_code,notes,evidence_ref,confirmed_by,revision,updated_at)
 values (p_way_id,v_merchant,btrim(p_provider),v_outcome,nullif(btrim(coalesce(p_reason,'')),''),btrim(p_note),nullif(btrim(coalesce(p_evidence,'')),''),v_actor,v_next,now())
 on conflict(delivery_way_id) do update set merchant_code=excluded.merchant_code,provider_code=excluded.provider_code,outcome=excluded.outcome,reason_code=excluded.reason_code,notes=excluded.notes,evidence_ref=excluded.evidence_ref,confirmed_by=excluded.confirmed_by,revision=excluded.revision,updated_at=now();
 insert into public.be_thirdparty_cs_event_history_v1(delivery_way_id,merchant_code,provider_code,outcome,reason_code,notes,evidence_ref,confirmed_by,revision)
 values(p_way_id,v_merchant,btrim(p_provider),v_outcome,nullif(btrim(coalesce(p_reason,'')),''),btrim(p_note),nullif(btrim(coalesce(p_evidence,'')),''),v_actor,v_next);
 v_state:=case when v_merchant is null then 'ACCOUNT_RESOLUTION_REQUIRED'
 when v_outcome='DELIVERED' then 'DELIVERED_RECEIPT_AND_CHARGES_REVIEW'
 when v_outcome='RTO' then 'RTO_FEES_AND_RETURN_REVIEW'
 when v_outcome='HANDED_TO_PARTNER' then 'PARTNER_HANDOVER_REVIEW'
 else 'DELIVERY_EXCEPTION_FOLLOWUP' end;
 insert into public.be_thirdparty_finance_review_v1(delivery_way_id,merchant_code,provider_code,cs_outcome,cs_revision,finance_review_status,expected_cod_mmk,cs_confirmed_at)
 values(p_way_id,v_merchant,btrim(p_provider),v_outcome,v_next,v_state,v_cod,now())
 on conflict(delivery_way_id) do update set merchant_code=excluded.merchant_code,provider_code=excluded.provider_code,cs_outcome=excluded.cs_outcome,cs_revision=excluded.cs_revision,finance_review_status=excluded.finance_review_status,expected_cod_mmk=excluded.expected_cod_mmk,cs_confirmed_at=excluded.cs_confirmed_at,updated_at=now();
 return jsonb_build_object('ok',true,'delivery_way_id',p_way_id,'outcome',v_outcome,'revision',v_next,'merchant_code',v_merchant,'finance_review_status',v_state,'actual_settlement_posted',false);
end $function$;

CREATE OR REPLACE FUNCTION private.be_report_partner_page_v3(p_from date, p_to date, p_offset integer, p_search text, p_outcome text, p_undated boolean, p_basis text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$

declare v_role text;v_rows jsonb;v_total int;
begin
 if auth.uid() is null or not has_function_privilege('authenticated','public.be_cs_thirdparty_queue_v1(text,text,integer)','EXECUTE') then raise exception 'Authentication required'; end if;
 if p_basis is null or p_basis not in ('registered','scheduled','confirmed','settled') or p_from>p_to or p_offset<0 or p_offset is null then raise exception 'Invalid report range'; end if;
 if auth.uid() is null then return jsonb_build_object('ok',false,'error','AUTH_REQUIRED');end if;
 v_role:=lower(replace(coalesce(public.be_current_role(),''),'-','_'));
 if v_role not in ('customer_service','cs','support','superadmin','super_admin','admin','operation_manager','finance','finance_manager','accountant')
 then return jsonb_build_object('ok',false,'error','CS_OR_FINANCE_ROLE_REQUIRED');end if;
 if upper(coalesce(p_outcome,'ALL')) <> 'ALL' and upper(p_outcome) not in ('UNCONFIRMED','DELIVERED','RTO','FAILED','POSTPONED','NO_ATTEMPT','UNREACHABLE','REFUSED','ADDRESS_ISSUE','LOST','DAMAGED','HANDED_TO_PARTNER','OTHER')
 then return jsonb_build_object('ok',false,'error','INVALID_OUTCOME');end if;
 with source as (
 select eligible.delivery_way_id,
   max(eligible.scheduled_on) last_schedule_date,
   sum(eligible.schedule_occurrences)::bigint schedule_occurrences
 from (
  select sch.delivery_way_id,max(sch.scheduled_on) scheduled_on,count(*)::bigint schedule_occurrences
  from private.be_thirdparty_schedule_way_rows_v1 sch
  where sch.scheduled_on >= (public.be_golive_live_cutoff_v1() at time zone 'Asia/Yangon')::date
    and private.be_current_operational_way_v1(sch.delivery_way_id)
  group by sch.delivery_way_id
  union all
  select p.delivery_way_id,null::date as scheduled_on,0::bigint schedule_occurrences
  from public.be_data_entry_parcel_details p
  where (p.delivery_route_mode='ROYAL_EXPRESS' or (p.delivery_route_mode='THIRD_PARTY_TRANSFER' and p.financial_quote->>'service_provider_code'='A WERE TAW DELIVERY SERVICE'))
    and private.be_current_operational_way_v1(p.delivery_way_id)
  group by p.delivery_way_id
 ) eligible
 group by eligible.delivery_way_id
), info as (
 select s.delivery_way_id,s.last_schedule_date,s.schedule_occurrences,
  coalesce(nullif(p.merchant_id,''),mm.merchant_code) merchant_code,
  mm.merchant_name,p.recipient_name,timezone('Asia/Yangon',p.created_at)::date AS registered_date,
  p.parcel_status system_parcel_status,p.cod_amount system_cod_amount,
  coalesce(c.outcome,'UNCONFIRMED') cs_outcome,c.reason_code,c.provider_code,
  c.notes,c.evidence_ref,c.updated_at confirmation_at,coalesce(c.revision,0) revision,
  f.finance_review_status,f.verified_cash_received_mmk,f.actual_settlement_posted,
  case when ps.delivery_way_id is null then 'NOT_CONFIRMED' when ps.cs_revision=coalesce(c.revision,0) then 'CONFIRMED' else 'REVIEW_AFTER_CS_CHANGE' end provider_settlement_status,
  ps.confirmed_at provider_settlement_confirmed_at,
  (nullif(p.merchant_id,'') is not null and p.merchant_id <> split_part(s.delivery_way_id,'-',2)) merchant_prefix_conflict
 from source s
 left join public.be_data_entry_parcel_details p on p.delivery_way_id=s.delivery_way_id
 left join public.be_merchant_master mm on mm.merchant_code=coalesce(nullif(p.merchant_id,''),split_part(s.delivery_way_id,'-',2))
 left join public.be_thirdparty_cs_current_v1 c on c.delivery_way_id=s.delivery_way_id
 left join public.be_thirdparty_finance_review_v1 f on f.delivery_way_id=s.delivery_way_id
 left join private.be_third_party_way_settlements ps on ps.delivery_way_id=s.delivery_way_id
 )
, matches as materialized (
 select * from (select info.*,case p_basis
 when 'registered' then registered_date
 when 'scheduled' then last_schedule_date
 when 'confirmed' then (confirmation_at at time zone 'Asia/Yangon')::date
 when 'settled' then (provider_settlement_confirmed_at at time zone 'Asia/Yangon')::date end report_date from info) dated where (nullif(btrim(coalesce(p_search,'')),'') is null or delivery_way_id ilike '%'||p_search||'%' or merchant_name ilike '%'||p_search||'%' or upper(btrim(p_search)) = ANY(private.be_verified_manual_way_ids(delivery_way_id)))
 and (upper(coalesce(p_outcome,'ALL'))='ALL' or cs_outcome=upper(p_outcome))

 and (p_from is null or report_date>=p_from) and (p_to is null or report_date<=p_to) and (p_undated or report_date is not null)
 ), page as (
 select * from matches order by report_date desc nulls last,confirmation_at desc nulls last,last_schedule_date desc nulls last,registered_date desc nulls last,delivery_way_id limit 300 offset p_offset
 )
 select (select count(*) from matches),coalesce(jsonb_agg(to_jsonb(i)||jsonb_build_object('manual_way_ids',private.be_verified_manual_way_ids(i.delivery_way_id)) order by i.report_date desc nulls last,i.confirmation_at desc nulls last,i.last_schedule_date desc nulls last,i.registered_date desc nulls last,i.delivery_way_id),'[]') into v_total,v_rows from page i;
 return jsonb_build_object('ok',true,'total',v_total,'rows',v_rows);
end;
$function$;

CREATE OR REPLACE FUNCTION public.be_warehouse_scan_lifecycle_snapshot_v211()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
DECLARE
  v_base jsonb:=public.be_warehouse_scan_lifecycle_snapshot_v164();
  v_rows jsonb;
  v_stats jsonb;
BEGIN
  WITH src AS MATERIALIZED (
    SELECT r.e,r.ord,
      upper(coalesce(nullif(r.e->>'canonical_delivery_way_id',''),
                     nullif(r.e->>'delivery_way_id',''))) AS way_id
    FROM jsonb_array_elements(coalesce(v_base->'rows','[]'::jsonb))
      WITH ORDINALITY r(e,ord)
  ),
  keys AS MATERIALIZED (SELECT DISTINCT way_id FROM src WHERE way_id IS NOT NULL),
  plans_ranked AS (
    SELECT m.delivery_way_id AS way_id,m.wayplan_id,m.membership_status,
       m.updated_at AS membership_updated_at,
       w.wayplan_status,coalesce(rv.review_status,'DRAFT') AS review_status,
       rv.dispatch_ready_at,
       row_number() OVER(PARTITION BY m.delivery_way_id ORDER BY
         CASE m.membership_status
           WHEN 'READY_FOR_DISPATCH' THEN 1
           WHEN 'PLANNED' THEN 2 ELSE 3 END,
         m.updated_at DESC NULLS LAST) AS rn
    FROM public.be_wayplan_membership_v40 m
    JOIN keys k ON k.way_id=m.delivery_way_id
    JOIN public.be_wayplan_dispatches w ON w.wayplan_id=m.wayplan_id
    LEFT JOIN public.be_wayplan_review_v43 rv ON rv.wayplan_id=m.wayplan_id
    WHERE m.membership_status IN ('PLANNED','READY_FOR_DISPATCH','DISPATCHED')
       AND upper(coalesce(w.wayplan_status,'')) NOT IN ('COMPLETED','CANCELLED')
  ),
  plans AS MATERIALIZED (SELECT * FROM plans_ranked WHERE rn=1),
  returns AS MATERIALIZED (
    SELECT h.delivery_way_id AS way_id,max(h.scanned_at) AS last_return,
           count(*)::int AS return_count
    FROM public.be_warehouse_return_scans_v39 h
    JOIN keys k ON k.way_id=h.delivery_way_id
    GROUP BY h.delivery_way_id
  ),
  reschedules AS MATERIALIZED (
    SELECT r.delivery_way_id AS way_id,r.requested_delivery_date,
           max(h.scanned_at) AS custody_return_at
    FROM public.be_delivery_reschedules_v71 r
    JOIN keys k ON k.way_id=r.delivery_way_id
    LEFT JOIN private.be_physical_warehouse_returns_v1 h
      ON h.delivery_way_id=r.delivery_way_id AND h.scanned_at>=r.requested_at
    WHERE r.status='ACTIVE'
    GROUP BY r.delivery_way_id,r.requested_delivery_date
  ),
  scans AS MATERIALIZED (
    SELECT d.delivery_way_id AS way_id,d.scan_status,d.scanned_at,
           d.wayplan_code
    FROM public.be_dispatch_scans_v39 d
    JOIN keys k ON k.way_id=d.delivery_way_id
  ),
  attempted AS MATERIALIZED (
    SELECT a.delivery_way_id AS way_id,a.last_status,a.consecutive_failures,a.last_failure_at,
           a.last_failure_reason,fr.reason_en
    
    FROM public.be_delivery_attempt_state_v39 a
    JOIN keys k ON k.way_id=a.delivery_way_id
    LEFT JOIN public.be_delivery_failure_reasons fr ON fr.reason_code=a.last_failure_reason
  ),
  source_history AS MATERIALIZED (
    SELECT s.delivery_way_id AS way_id,
       jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
          'wayplan_id',p.wayplan_id,
          'work_date',p.metadata->>'work_date',
          'plan_type',p.metadata->>'plan_type',
          'completion_basis',p.metadata->>'completion_basis',
          'reported_outcome',s.metadata->>'md_attested_outcome',
          'source_way_id',s.metadata->>'source_way_id',
          'source_file',p.metadata->>'source_file_name',
          'driver_name',p.driver_name,'helper_name',p.helper_name,
          'rider_name',p.rider_name,'vehicle_code',p.vehicle_code,
          'reason',s.metadata->'source_attempt_evidence'->>'reason',
          'verification',s.metadata->'source_attempt_evidence'->>'verification'
       )) ORDER BY p.metadata->>'work_date',p.wayplan_id) AS history
    FROM public.be_wayplan_dispatch_stops s
    JOIN keys k ON k.way_id=s.delivery_way_id
    JOIN public.be_wayplan_dispatches p ON p.wayplan_id=s.wayplan_id
    WHERE p.metadata->>'completion_basis'='MD_INSTRUCTED_ASSUMPTION'
      AND p.metadata->>'plan_type' IN ('OUTBOUND','THIRD_PARTY')
    GROUP BY s.delivery_way_id
  ),
  computed AS (
    SELECT s.e,s.ord,s.way_id, p.wayplan_id,p.membership_status,
       p.review_status,p.dispatch_ready_at,
       rs.requested_delivery_date,
       coalesce(rt.return_count,0) AS physical_returns,
       greatest(rt.last_return,rs.custody_return_at) AS last_return,
       rs.requested_delivery_date IS NOT NULL AND rs.custody_return_at IS NULL AS scheduled_return_pending,
       at.last_failure_reason,
       at.reason_en,
       at.last_failure_at,
       at.last_status in ('ATTEMPTED_FAILED','RTO') and at.last_failure_reason is not null
         and at.last_failure_at>coalesce(greatest(rt.last_return,rs.custody_return_at,ds.scanned_at),'-infinity'::timestamptz) as awaiting_field_return,
       CASE
         WHEN upper(coalesce(at.last_status,''))='RTO'
           OR upper(coalesce(s.e->>'delivery_status',''))='RTO'
           THEN 'RTO'
         WHEN upper(coalesce(at.last_status,''))='DELIVERED'
           OR upper(coalesce(s.e->>'delivery_status',''))='DELIVERED'
           THEN 'DELIVERED'
         WHEN rs.requested_delivery_date IS NOT NULL
           AND rs.requested_delivery_date>(now() at time zone 'Asia/Yangon')::date
           THEN 'SCHEDULED_HOLD'
         WHEN rs.requested_delivery_date IS NOT NULL AND rs.custody_return_at IS NULL
           THEN 'AWAITING_RETURN_SCAN'
         WHEN at.last_status='ATTEMPTED_FAILED' and at.last_failure_reason is not null
           and at.last_failure_at>coalesce(greatest(rt.last_return,rs.custody_return_at,ds.scanned_at),'-infinity'::timestamptz)
           THEN 'AWAITING_RETURN_SCAN'
         WHEN greatest(rt.last_return,rs.custody_return_at) IS NOT NULL
           AND (p.wayplan_id IS NULL
                OR coalesce(p.membership_updated_at,'epoch'::timestamptz)<=greatest(rt.last_return,rs.custody_return_at))
           THEN 'RETURNED_WAITING_REPLAN'
         WHEN ds.scan_status='SCANNED' AND p.wayplan_id IS NOT NULL
           AND ds.wayplan_code=p.wayplan_id
           THEN 'DISPATCH_SCANNED'
         WHEN p.wayplan_id IS NOT NULL
           AND p.membership_status='READY_FOR_DISPATCH'
           AND upper(p.review_status)='DISPATCH_READY'
           THEN 'DISPATCH_SCAN_REQUIRED'
         WHEN p.wayplan_id IS NOT NULL AND upper(p.review_status)='APPROVED'
           THEN 'SUPERVISOR_APPROVED_AWAITING_RELEASE'
         WHEN p.wayplan_id IS NOT NULL THEN 'IN_WAYPLAN_AWAITING_SUPERVISOR'
         WHEN coalesce((s.e->>'field_exception_pending')::boolean,false)
           THEN 'AWAITING_RETURN_SCAN'
         ELSE coalesce(nullif(s.e->>'dispatch_workflow_stage',''),'NOT_RECEIVED')
       END AS reconciled_stage,
       coalesce(h.history,'[]'::jsonb) AS history
    FROM src s
    LEFT JOIN plans p ON p.way_id=s.way_id
    LEFT JOIN returns rt ON rt.way_id=s.way_id
    LEFT JOIN reschedules rs ON rs.way_id=s.way_id
    LEFT JOIN scans ds ON ds.way_id=s.way_id
    LEFT JOIN attempted at ON at.way_id=s.way_id
    LEFT JOIN source_history h ON h.way_id=s.way_id
  ),
  current_custody AS MATERIALIZED (
    SELECT DISTINCT ON (ct.delivery_way_id)
      ct.delivery_way_id, nullif(btrim(ct.provider_code),'') AS provider_code
    FROM keys k
    JOIN public.be_provider_transfer_custody_v1 ct ON ct.delivery_way_id=k.way_id
    WHERE ct.physically_handed_over_at IS NOT NULL
      AND nullif(btrim(ct.provider_code),'') IS NOT NULL
    ORDER BY ct.delivery_way_id,ct.physically_handed_over_at DESC,ct.id DESC
  ),
  provider_routes AS MATERIALIZED (
    SELECT DISTINCT ON (d.delivery_way_id,d.pickup_id)
      d.delivery_way_id,d.pickup_id,d.delivery_route_mode,d.delivery_region,
      coalesce(ct.provider_code,nullif(btrim(cs.provider_code),'')) AS reported_provider,
      confirmation.provider_code AS confirmed_assignment
    FROM keys k
    JOIN public.be_data_entry_parcel_details d ON d.delivery_way_id=k.way_id
    LEFT JOIN current_custody ct ON ct.delivery_way_id=d.delivery_way_id
    LEFT JOIN public.be_thirdparty_cs_current_v1 cs ON cs.delivery_way_id=d.delivery_way_id
    LEFT JOIN private.be_warehouse_provider_assignment_confirmation_v1 confirmation
      ON confirmation.parcel_detail_id=d.id AND confirmation.delivery_way_id=d.delivery_way_id
    WHERE coalesce(d.parcel_status,'') <> 'duplicate_archived'
    ORDER BY d.delivery_way_id,d.pickup_id,d.updated_at DESC NULLS LAST,d.id
  ),
  provider_steps AS (
    SELECT c.*,
      CASE
        WHEN d.delivery_route_mode='ROYAL_EXPRESS' THEN 'Royal Express'
        WHEN d.delivery_route_mode='THIRD_PARTY_TRANSFER' THEN 'A Were Taw · Third-party transfer'
        WHEN d.delivery_route_mode='HIGHWAY_BUS_STATION' THEN 'ဂိတ်ချ · Highway station'
        WHEN d.delivery_region='NAYPYITAW' THEN 'Naypyitaw branch'
      END AS provider_route_label,
      CASE
        WHEN c.reconciled_stage IN ('RTO','DELIVERED','DISPATCH_SCANNED','DISPATCH_SCAN_REQUIRED','SCHEDULED_HOLD','AWAITING_RETURN_SCAN','RETURNED_WAITING_REPLAN')
          OR c.wayplan_id IS NOT NULL THEN NULL
        WHEN d.delivery_route_mode='ROYAL_EXPRESS' THEN
          CASE
            WHEN d.reported_provider IS NULL AND d.confirmed_assignment IS DISTINCT FROM 'ROYAL EXPRESS'
              THEN 'Verify the actual provider against the handoff manifest.'
            WHEN upper(d.reported_provider)<>coalesce(nullif(upper(btrim(d.confirmed_assignment)),''),'ROYAL EXPRESS') THEN
              format('Provider conflict: recorded provider is %s. Verify against the handoff receipt.',d.reported_provider)
          END
        WHEN d.delivery_route_mode='THIRD_PARTY_TRANSFER' THEN
          CASE WHEN d.reported_provider IS NULL AND d.confirmed_assignment IS DISTINCT FROM 'A WERE TAW DELIVERY SERVICE'
            THEN 'Verify A Were Taw against the handoff manifest.'
            WHEN d.reported_provider IS NOT NULL AND upper(d.reported_provider)<>coalesce(nullif(upper(btrim(d.confirmed_assignment)),''),'A WERE TAW DELIVERY SERVICE')
            THEN format('Provider conflict: recorded provider is %s. Verify against the handoff receipt.',d.reported_provider) END
        WHEN d.delivery_route_mode='HIGHWAY_BUS_STATION' THEN
          CASE WHEN d.reported_provider IS NOT NULL AND upper(d.reported_provider) NOT IN ('H.TERMINAL DROP-OFF','ဂိတ်ချ')
            THEN format('Provider conflict: recorded provider is %s. Verify against the handoff receipt.',d.reported_provider) END
        WHEN d.delivery_region='NAYPYITAW' THEN
          CASE
            WHEN d.reported_provider IS NULL THEN 'Verify the branch as the actual provider against the transfer manifest.'
            WHEN upper(d.reported_provider) NOT IN ('NPT BRANCH','NAYPYITAW BRANCH') THEN
              format('Provider conflict: recorded provider is %s. Verify against the transfer manifest.',d.reported_provider)
          END
      END AS provider_next_step
    FROM computed c
    LEFT JOIN provider_routes d ON d.delivery_way_id=c.way_id AND d.pickup_id=c.e->>'pickup_id'
  ),
  final_rows AS MATERIALIZED (
    SELECT e || jsonb_build_object(
      'reported_source_history',history,
      'field_failure_code',last_failure_reason,
      'field_failure_reason',coalesce(reason_en,last_failure_reason),
      'field_failure_at',last_failure_at,
      'field_exception_pending',coalesce(awaiting_field_return,false) and reconciled_stage in ('AWAITING_RETURN_SCAN','RTO'),
      'pending_return_reason_code',case when scheduled_return_pending then 'CUSTOMER_REQUESTED_RESCHEDULE'
        when awaiting_field_return and reconciled_stage in ('AWAITING_RETURN_SCAN','RTO') then last_failure_reason end,
      'pending_return_reason_name',case when scheduled_return_pending then 'Customer requested a reschedule'
        when awaiting_field_return and reconciled_stage in ('AWAITING_RETURN_SCAN','RTO') then coalesce(reason_en,last_failure_reason) end,
      'dispatch_workflow_stage',reconciled_stage,
      'current_lifecycle_status',reconciled_stage,
      'active_wayplan_id',wayplan_id,
      'membership_status',membership_status,
      'supervisor_review_status',review_status,
      'supervisor_dispatch_ready_at',dispatch_ready_at,
      'rescheduled_delivery_date',requested_delivery_date,
      'scheduled_return_pending',scheduled_return_pending,
      'return_attempt_count',physical_returns,
      'physical_return_scan_count',physical_returns,
      'last_return_scan_at',last_return,
      'dispatch_scan_required',reconciled_stage='DISPATCH_SCAN_REQUIRED',
      'dispatch_scan_allowed',reconciled_stage='DISPATCH_SCAN_REQUIRED',
      'dispatch_status_source','WAREHOUSE_SET_BASED_RECONCILIATION_V212'
    ) || CASE WHEN provider_next_step IS NULL THEN '{}'::jsonb
      ELSE jsonb_build_object('provider_route_label',provider_route_label,
                              'provider_review_required',true,
                              'provider_next_step',provider_next_step,
                              'dispatch_scan_instruction',provider_route_label || ' — ' || provider_next_step)
    END AS e,ord,reconciled_stage AS stage
    FROM provider_steps
  )
  SELECT coalesce(jsonb_agg(e ORDER BY ord),'[]'::jsonb),
    jsonb_build_object(
      'rows',count(*),
      'ready_for_wayplan',count(*) FILTER(WHERE stage='READY_FOR_WAYPLAN'),
      'waiting_supervisor',count(*) FILTER(WHERE stage IN
        ('IN_WAYPLAN_AWAITING_SUPERVISOR','SUPERVISOR_APPROVED_AWAITING_RELEASE')),
      'dispatch_scan_required',count(*) FILTER(WHERE stage='DISPATCH_SCAN_REQUIRED'),
      'dispatch_scanned',count(*) FILTER(WHERE stage='DISPATCH_SCANNED'),
      'awaiting_return_scan',count(*) FILTER(WHERE stage='AWAITING_RETURN_SCAN'),
      'scheduled_hold',count(*) FILTER(WHERE stage='SCHEDULED_HOLD'),
      'returned_waiting_replan',count(*) FILTER(WHERE stage='RETURNED_WAITING_REPLAN'),
      'delivered',count(*) FILTER(WHERE stage='DELIVERED'),
      'rto',count(*) FILTER(WHERE stage='RTO')
    )
  INTO v_rows,v_stats
  FROM final_rows;
  RETURN v_base || jsonb_build_object(
    'rows',v_rows,
    'stats',coalesce(v_base->'stats','{}'::jsonb)||v_stats,
    'build','WAREHOUSE_SET_BASED_RECONCILIATION_V212',
    'dispatch_scan_reconciliation','SET_BASED_NO_PER_ROW_RPC_V212'
  );
END
$function$;
CREATE OR REPLACE FUNCTION public.be_warehouse_provider_trace_v1(p_way_ids text[])
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_role text := lower(replace(coalesce(public.be_current_role(),''),'-','_'));
v_payload jsonb;
begin
 if auth.uid() is null then raise exception 'AUTH_REQUIRED' using errcode='28000'; end if;
 if v_role not in ('superadmin','admin','finance') then
  raise exception 'WAREHOUSE_PROVIDER_TRACE_ROLE_REQUIRED' using errcode='42501'; end if;
 if p_way_ids is null or cardinality(p_way_ids)>150 then
  raise exception 'INVALID_WAY_IDS' using errcode='22023'; end if;
 with requested as (
  select distinct upper(btrim(way)) way_id from unnest(p_way_ids) way
  where length(btrim(way)) between 5 and 80
 ),
 entry as (
  select distinct on(upper(btrim(d.delivery_way_id))) upper(btrim(d.delivery_way_id)) way_id,
    coalesce(d.delivery_route_mode,'') route_mode,
    coalesce(d.delivery_region,'') region,
    coalesce(d.handoff_station_code,'') station_code,
    coalesce(d.handoff_station_name,'') station_name,
    coalesce(d.warehouse_status,'') registration_warehouse_status
  from public.be_data_entry_parcel_details d join requested r on upper(btrim(d.delivery_way_id))=r.way_id
  order by upper(btrim(d.delivery_way_id)),d.updated_at desc nulls last
 ),
 overrides as (
  select distinct on (upper(btrim(o.delivery_way_id)))
    upper(btrim(o.delivery_way_id)) way_id,o.override_provider_code,
    o.automatic_provider_code,o.changed_at,o.revision
  from public.be_parcel_provider_overrides_v1 o join requested r on upper(btrim(o.delivery_way_id))=r.way_id
  order by upper(btrim(o.delivery_way_id)),o.revision desc,o.changed_at desc
 ),
 tp as (
  select distinct on (upper(btrim(t.delivery_way_id))) upper(btrim(t.delivery_way_id)) way_id,
    t.provider_code,t.finance_review_status,t.actual_settlement_posted,t.cs_outcome
  from public.be_thirdparty_finance_review_queue_v1 t join requested r on upper(btrim(t.delivery_way_id))=r.way_id
  order by upper(btrim(t.delivery_way_id)),t.updated_at desc nulls last
 ),
 custody as (
  select distinct on (upper(btrim(c.delivery_way_id))) upper(btrim(c.delivery_way_id)) way_id,
    c.provider_code,c.handover_manifest_ref,c.provider_receipt_ref,
    c.provider_receiver_name,c.physically_handed_over_at,c.proof_reference
  from public.be_provider_transfer_custody_v1 c join requested r on upper(btrim(c.delivery_way_id))=r.way_id
  order by upper(btrim(c.delivery_way_id)),c.physically_handed_over_at desc nulls last,c.created_at desc
 ),
 wayplan as (
  select distinct on (upper(btrim(s.delivery_way_id))) upper(btrim(s.delivery_way_id)) way_id,
    s.wayplan_id,s.branch_code,s.stop_status,s.rider_status,s.delivered_at,
    s.proof_url,s.rider_proof_url,s.dispatch_status,s.finance_status
  from public.be_wayplan_dispatch_stops s join requested r on upper(btrim(s.delivery_way_id))=r.way_id
  order by upper(btrim(s.delivery_way_id)),s.updated_at desc nulls last
 ),
 cod as (
  select distinct on (upper(btrim(c.delivery_way_id))) upper(btrim(c.delivery_way_id)) way_id,
    c.settlement_status,c.settlement_reference,c.cod_expected,c.cod_collected
  from public.be_wayplan_cod_settlements c join requested r on upper(btrim(c.delivery_way_id))=r.way_id
  order by upper(btrim(c.delivery_way_id)),c.updated_at desc nulls last
 ),
 merchant as (
  select distinct on (upper(btrim(m.delivery_way_id))) upper(btrim(m.delivery_way_id)) way_id,
   m.settlement_state
  from public.be_v_finance_merchant_settlement_queue_v2 m join requested r on upper(btrim(m.delivery_way_id))=r.way_id
  order by upper(btrim(m.delivery_way_id))
 ),
 tracking as (
  select r.way_id,e.route_mode,e.region,e.station_code,e.station_name,
   o.override_provider_code,t.provider_code tp_provider,c.provider_code custody_provider,
   p.wayplan_id,p.branch_code,p.stop_status,p.rider_status,p.dispatch_status,p.delivered_at,
   (nullif(p.proof_url,'') is not null or nullif(p.rider_proof_url,'') is not null) delivery_proof_recorded,
   c.handover_manifest_ref,c.provider_receiver_name,c.physically_handed_over_at,
   c.provider_receipt_ref,c.proof_reference,
   co.settlement_status cod_status,co.settlement_reference cod_reference,
   co.cod_expected,co.cod_collected,
   t.finance_review_status provider_finance_status,t.actual_settlement_posted,
   m.settlement_state merchant_settlement_status,
   case
     when nullif(btrim(coalesce(c.provider_code,'')),'') is not null then c.provider_code
     when nullif(btrim(coalesce(o.override_provider_code,'')),'') is not null then o.override_provider_code
     when nullif(btrim(coalesce(t.provider_code,'')),'') is not null then t.provider_code
     when upper(coalesce(e.route_mode,''))='HIGHWAY_BUS_STATION' then 'ဂိတ်ချ'
     when upper(coalesce(e.route_mode,''))='ROYAL_EXPRESS' then 'Royal Express'
     when upper(coalesce(e.route_mode,''))='THIRD_PARTY_TRANSFER' then 'A Were Taw Delivery Service'
     when p.wayplan_id is not null then 'Britium Express'
     else 'UNASSIGNED / VERIFY'
   end provider_label,
   case
     when c.physically_handed_over_at is not null and nullif(btrim(coalesce(c.provider_receipt_ref,'')),'') is not null then 'HANDOVER_RECEIPT_CONFIRMED'
     when c.provider_code is not null then 'HANDOVER_RECORD_UNVERIFIED'
     when o.override_provider_code is not null then 'PROVIDER_OVERRIDE_NO_CUSTODY_PROOF'
     when t.provider_code is not null then 'THIRD_PARTY_FINANCE_NO_CUSTODY_PROOF'
     when e.route_mode in ('ROYAL_EXPRESS','HIGHWAY_BUS_STATION','THIRD_PARTY_TRANSFER') then 'ROUTE_INDICATION_ONLY'
     when p.wayplan_id is not null then 'WAYPLAN_ASSIGNED_NOT_PROVIDER_CONFIRMED'
     else 'UNASSIGNED'
   end provider_evidence,
   case when c.physically_handed_over_at is not null and nullif(btrim(coalesce(c.provider_receipt_ref,'')),'') is not null
     then 'RECEIPT_CONFIRMED'
    when nullif(btrim(coalesce(c.handover_manifest_ref,'')),'') is not null then 'MANIFEST_ONLY'
    else 'NOT_RECORDED' end custody_stage
  from requested r
  left join entry e using(way_id)
  left join overrides o using(way_id)
  left join tp t using(way_id)
  left join custody c using(way_id)
  left join wayplan p using(way_id)
  left join cod co using(way_id)
  left join merchant m using(way_id)
 )
 select coalesce(jsonb_agg(to_jsonb(tracking) order by way_id),'[]'::jsonb)
 into v_payload from tracking;
 return jsonb_build_object('rows',v_payload,'as_of',now(),'read_only',true,
  'warning','Routing selection or wayplan does not establish physical provider receipt.');
end;$function$;


do $test$
declare r jsonb; q jsonb; n integer; x record; tier text;
begin
perform set_config('request.jwt.claim.role','service_role',true);
perform set_config('request.jwt.claims','{"role":"service_role"}',true);
for x in select * from (values ('မှော်ဘီ (အဝယ်တော်)',6000,2400,3600),('လှည်းကူး (အဝယ်တော်)',6000,2400,3600),('ထောက်ကြန့် (အဝယ်တော်)',5500,2200,3300),('ထောက်ကြန့်',5500,2200,3300),('Hmawbi',6000,2400,3600),('ထောက်ကြံ့ (Royal)',5500,2200,3300)) v(town,fee,be,partner)
loop
  r:=public.be_data_entry_delivery_route_v26(x.town,10000,'Test address','ROYAL EXPRESS');
  if r->>'provider_code' is distinct from 'A WERE TAW DELIVERY SERVICE' or r->>'delivery_mode' is distinct from 'THIRD_PARTY_TRANSFER' then raise exception 'route failed: %, %',x.town,r; end if;
  q:=public.be_data_entry_financial_v2_calculate(jsonb_build_object('merchant_id','AWT_TEST_ONLY_UNREGISTERED','township',x.town,'customer_tier','STANDARD','amount_entry_type','ITEM_PRICE_PLUS_DECLARED_DELIVERY','weight_kg',1,'item_price',10000,'delivery_charges',x.fee,'delivery_address','Test address','service_provider_code','ROYAL EXPRESS'));
  if q->>'ok' is distinct from 'true'
     or (q#>>'{data,base_tariff}')::int is distinct from x.fee
     or (q#>>'{data,cod_amount}')::int is distinct from 10000+x.fee
     or (q#>>'{data,britium_share_mmk}')::int is distinct from x.be
     or (q#>>'{data,partner_share_mmk}')::int is distinct from x.partner
     or (q#>>'{data,merchant_final_settlement_amount}')::int is distinct from 10000
  then raise exception 'quote failed: %, %',x.town,q; end if;
end loop;
q:=public.be_data_entry_financial_v2_calculate(jsonb_build_object('merchant_id','AWT_TEST_ONLY_UNREGISTERED','township','ထောက်ကြန့် (အဝယ်တော်)','customer_tier','STANDARD','amount_entry_type','ITEM_PRICE_PLUS_DECLARED_DELIVERY','weight_kg',11,'item_price',10000,'delivery_charges',5500,'delivery_address','Test address','service_provider_code','A WERE TAW DELIVERY SERVICE'));
if q->>'ok' is distinct from 'true' or (q#>>'{data,weight_surcharge}')::int is distinct from 4500 or (q#>>'{data,britium_share_mmk}')::int is distinct from 4000 or (q#>>'{data,partner_share_mmk}')::int is distinct from 6000 then raise exception 'weight quote failed: %',q; end if;
if public.be_data_entry_delivery_route_v26('အလုံ',10000,'Test address',null)->>'provider_code' is distinct from 'BRITIUM' then raise exception 'Britium regression'; end if;
if public.be_data_entry_delivery_route_v26('ထောက်ကြန့် (အဝယ်တော်)',0,'','H.TERMINAL DROP-OFF')->>'provider_code' is distinct from 'H.TERMINAL DROP-OFF' then raise exception 'Explicit highway regression'; end if;
raise notice 'AWT 6 base cases, 1 overweight, 2 regression checks passed';
end $test$;


do $test$
declare q jsonb; p jsonb;
begin
perform set_config('request.jwt.claim.role','service_role',true);perform set_config('request.jwt.claims','{"role":"service_role"}',true);
p:=jsonb_build_object('merchant_id','AWT_TEST_ONLY_UNREGISTERED','township','ထောက်ကြန့် (အဝယ်တော်)','customer_tier','STANDARD','weight_kg',1,'delivery_address','Test address','service_provider_code','A WERE TAW DELIVERY SERVICE');
q:=public.be_data_entry_financial_v2_calculate(p||jsonb_build_object('amount_entry_type','EXACT_COLLECTION_AMOUNT','merchant_stated_total_amount',15500));
if q->>'ok' is distinct from 'true' or (q#>>'{data,cod_amount}')::int is distinct from 15500 or (q#>>'{data,merchant_final_settlement_amount}')::int is distinct from 10000 then raise exception 'exact failed: %',q;end if;
q:=public.be_data_entry_financial_v2_calculate(p||jsonb_build_object('amount_entry_type','DELIVERY_CHARGE_ONLY','delivery_charges',5500));
if q->>'ok' is distinct from 'true' or (q#>>'{data,cod_amount}')::int is distinct from 5500 or (q#>>'{data,merchant_final_settlement_amount}')::int is distinct from 0 then raise exception 'delivery-only failed: %',q; end if;
q:=public.be_data_entry_financial_v2_calculate(p||jsonb_build_object('amount_entry_type','ITEM_PRICE_PLUS_DECLARED_DELIVERY','item_price',10000,'collection_pricing_input',jsonb_build_object('usePublishedBase',true)));
if q->>'ok' is distinct from 'true' or (q#>>'{data,cod_amount}')::int is distinct from 15500 then raise exception 'published base failed: %',q;end if;
q:=public.be_data_entry_financial_v2_calculate(p||jsonb_build_object('amount_entry_type','ITEM_PRICE_PLUS_DECLARED_DELIVERY','item_price',10000,'delivery_charges',4000));
if q->>'ok' is distinct from 'false' then raise exception 'unapproved rate accepted: %',q;end if;
end $test$;
