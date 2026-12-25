import {specs,type Kind,type Patch} from "./financeAssignmentModel";
import {rawValue} from "./financeAssignmentWorkbook";
import * as XLSX from "xlsx";
export type Guide={steps:string[];evidence:string;source:string;check:string};
const g=(source:string,evidence:string,check:string,...steps:string[]):Guide=>({source,evidence,check,steps});
export const worksheetGuides:Record<string,Guide>={
 "Submission tracker":g("သက်ဆိုင်ရာ အစီရင်ခံစာနှင့် အထောက်အထားစာရင်း","သိမ်းပြီးမူကြမ်း၊ စိစစ်သူ လက်မှတ်နှင့် MD ဆုံးဖြတ်ချက်","ပြုစုသူနှင့် စိစစ်သူ သီးခြားဖြစ်ရမည်။ စာရင်းတွင် နာမည်ရိုက်ရုံဖြင့် System approval မဟုတ်ပါ။","အစီရင်ခံစာတစ်ခုချင်း၏ ကာလနှင့် လိုအပ်ချက်ကို စစ်ပါ။","ပြုစုသူ၊ ပြီးစီးရက်နှင့် Evidence pack အမှတ်ဖြည့်ပါ။","စိစစ်သူ၏ တွေ့ရှိချက်၊ အကြံပြုချက်၊ MD ၏ တကယ့်ဆုံးဖြတ်ချက်ကိုသာ ရက်စွဲနှင့် မှတ်ပါ။"),
 "November COD bridge":g("Reports & Audit / COD Review","Way register၊ လက်ခံပြေစာ၊ provider statement","စာရင်းသွင်းလနှင့် ငွေရှင်းလကို မပေါင်းပါနှင့်။","မူရင်း snapshot ကို ဖတ်ရှုပါ။","Way ID တစ်ခုချင်း ချိတ်၍ ထပ်နေမှုနှင့် လကူးစာရင်းကို ခွဲပါ။","ကွာဟချက်ရှိလျှင် သက်ဆိုင်ရာ input sheet တွင် အထောက်အထားဖြည့်ပါ။"),
 "Daily cash and bank":g("Cashier Intake / Reports & Audit / Accounting","နေ့စဉ် Cashbook၊ bank/wallet statement၊ signed cash count၊ GL","အဖွင့် + ဝင်ငွေ − ထွက်ငွေ = အပိတ်၊ statement နှင့် GL ကွာဟချက် သီးခြား။","ရက်စွဲနှင့် account ID တစ်ခုချင်း ခွဲပါ။","အမှန်တကယ်ငွေဝင်၊ ငွေထွက်နှင့် internal transfer အဝင်/အထွက်ကို သီးခြားဖြည့်ပါ။","ရေတွက်လက်ကျန်၊ statement၊ outstanding deposits/payments နှင့် Evidence ID စစ်ပြီး ပြုစု/စိစစ်သူဖြည့်ပါ။"),
 "October cash close":g("Reports & Audit / Accounting","31 October bank statement၊ wallet statement၊ physical count","ယခင်လပိတ်လက်ကျန် = နောက်လဖွင့်လက်ကျန်; ရရန်ငွေသည် ငွေသားမဟုတ်။","အကောင့်အလိုက် အောက်တိုဘာပိတ်စာရင်း ထုတ်ပါ။","GL နှင့် statement အမှန်စစ်၍ ကွာဟချက်ကို မှတ်ပါ။","နိုဝင်ဘာဖွင့်လက်ကျန်နှင့် တိုက်ပါ။"),
 "October merchant close":g("Merchant Settlement / Reports & Audit","ကုန်သည် statement၊ payout bank proof၊ allocation၊ advance register","ပေးရန်နှင့် ကြိုတင်ငွေ ခွဲထားပါ။","ကုန်သည်/merchant code တူညီမှု စစ်ပါ။","ပိတ်ရက်အထိ actual collections၊ payouts နှင့် advance ကို အထောက်အထားဖြင့်ဖြည့်ပါ။","နိုဝင်ဘာ opening နှင့် tie လုပ်ပါ။"),
 "External payments":g("Merchant Settlement / Accounting","ငွေလွှဲ ID၊ bank debit၊ merchant signed receipt၊ approval","ငွေလွှဲတစ်ခုကို တစ်ကြိမ်သာ မှတ်ပါ။","စနစ်ပြင်ပငွေပေးချေမှုတစ်ခုစီ၏ date၊ လက်ခံသူ၊ merchant နှင့် amount ထည့်ပါ။","Bank reference နှင့် voucher ချိတ်ပါ။","Payment allocations sheet နှင့် တိုက်၍ မခွဲဝေရသေးသည့် ငွေကို ဖော်ပြပါ။"),
 "Payment allocations":g("Merchant Settlement / COD Review","Payment reference၊ Way ID၊ settlement batch၊ receipt","ခွဲဝေငွေပေါင်း = အမှန်ပေးချေငွေ; partial payment များ မထပ်တွက်ရ။","External payment အမှတ်နှင့် မူရင်း Way/Batch ကို ရှာပါ။","Way တစ်ခုချင်း ခွဲဝေငွေနှင့် actual payment date ထည့်ပါ။","မကိုက်ညီမှုနှင့် မခွဲဝေရသေးသည့် လက်ကျန်ကို သီးခြားပြပါ။"),
 "Provider receipts":g("Third-party Settlement / Reports & Audit","Provider statement၊ POD၊ bank receipt၊ settlement ref","Delivered, RTO, Cancelled, Pending ခွဲပါ။ Net COD ≠ earned delivery fee။","Provider Waybill ID ကို မူရင်း Way ID နှင့် unique match လုပ်ပါ။","ပို့ဆောင်အခြေအနေ၊ provider receipt date၊ gross COD၊ deduction၊ actual received သီးခြားဖြည့်ပါ။","Provider bank proof နှင့် delivery proof နှစ်ခုလုံး စစ်၍ ကွာဟချက်ကို မှတ်ပါ။"),
 "Journal corrections":g("Accounting / Financial Closing & Profitability","မူရင်း GL/JV၊ voucher၊ proposed correction၊ independent approval","Debit = Credit; မူရင်း voucher ဖျက်ခြင်း၊ အလိုအလျောက် post လုပ်ခြင်း မပြုရ။","မူရင်း journal ID နှင့် အမှားအမျိုးအစား စစ်ပါ။","အကြောင်းရင်း၊ proposed reversal/reclass၊ amount နှင့် period ထည့်ပါ။","သီးခြားစိစစ်ပြီး ခွင့်ပြုထားသော posting reference ကိုသာ မှတ်ပါ။"),
 "Merchant outstanding":g("Merchant Settlement / COD Review","merchant statement၊ opening payable၊ actual payouts၊ fee agreement","Opening + accrued − paid ± approved adjustments = Closing; custody နှင့် payable မရောရ။","ကုန်သည်တစ်ဦးချင်း opening၊ earned fee/merchant payable ကို ခွဲပါ။","Actual bank payout နှင့် Way allocation ချိတ်ပါ။","Outstanding aging၊ ကွာဟချက်နှင့် reviewer မှတ်ပါ။"),
 "Prepaid fee claims":g("Delivery Income & GP / COD Review","Way၊ POD/RTO၊ merchant agreement၊ tariff၊ fee receipt","All paid / RTO / hold ခွဲပြီး သက်ဆိုင်ရာခသာတွက်ပါ။","မူရင်း Way နှင့် merchant agreement အရ ကောက်ခံခွင့် စစ်ပါ။","တောင်းခံနိုင်သည့် fee၊ ပေးပြီး/နှုတ်ပယ်ပြီးပမာဏနှင့် actual receipt ဖြည့်ပါ။","အတည်မပြုထားသော fee ကို ဝင်ငွေအဖြစ် မသတ်မှတ်ပါနှင့်။"),
 "Cash flow shortage":g("Cashier Intake / Financial Closing & Profitability","ပိတ်လက်ကျန်၊ verified due amounts၊ bank/cash allocation","COD custody ကို free operating cash အဖြစ် မတွက်ရ။","Day-by-day cash bridge စစ်ပါ။","အမှန်လက်ကျန်၊ အတည်ပြုထားသော ပေးရန်နှင့် သတ်မှတ်ရက် ထည့်ပါ။","ကွာဟချက်ကို source evidence ဖြင့်ရှင်း၍ မရှင်းနိုင်သေးလျှင် pending ထားပါ။"),
 "November registered Ways":g("Data Entry / Reports & Audit","မူရင်း Way register ၊ POD / RTO","စာရင်းသွင်း COD သည် လက်ခံငွေမဟုတ်။","မူရင်း Way ကို ရှာပါ။","စာရင်းသွင်းရက်နှင့် delivery status စစ်ပါ။","ကွာဟချက်ကို သက်ဆိုင်ရာ input sheet တွင်သာ မှတ်ပါ။"),
 "Direct November receipts":g("Cashier Intake / Reports & Audit","Cash receipt၊ field custody၊ bank statement","System SETTLED သည် physical receipt သက်သေမဟုတ်။","Way နှင့် receipt ID စစ်ပါ။","ငွေရှင်းရက်နှင့် bank/cash proof ချိတ်ပါ။","ထပ်ငွေ/ပျောက်ဆုံး receipt ကို input sheet တွင် ဖော်ပြပါ။"),
 "Royal November statement":g("Third-party Settlement","Royal statement၊ Way mapping၊ remittance bank statement","Royal Way ID မခိုင်လုံပါက hold; duplicate direct receipt မပေါင်းပါနှင့်။","Statement reference ရှာပါ။","မူရင်း Way နှင့် provider ID, date ကိုက်ညီမှုစစ်ပါ။","Provider receipts တွင် အမှန်လက်ခံငွေနှင့် evidence ဖြည့်ပါ။"),
 "Evidence index":g("Financial Close Evidence / Unfinished Verification","မူရင်းဖိုင်၊ voucher / page reference၊ signed review","Evidence ID ကို တစ်ကြိမ်သာ ဖန်တီးပါ။ တစ်ဖိုင်ကို reference ပြန်သုံးခြင်းသည် ငွေထပ်တွက်ခြင်းမဟုတ်။","ဖိုင်တစ်ခုချင်း Evidence ID နှင့် သက်ဆိုင်ရာ report/Way/Q ID ချိတ်ပါ။","ဖိုင်အမည်၊ date၊ actual MMK နှင့် reference မှတ်ပါ။","Private evidence upload တွင်တင်ပြီး သီးခြားစိစစ်မှုမှတ်ပါ။"),
 "START.HERE":g("Unfinished Verification / Daily Finance Tasks & Reports","မူရင်း workbook နှင့် evidence","မူရင်း source cells မပြင်ပါနှင့်။","ကာလ၊ report နှင့် တာဝန်ခံ သတ်မှတ်ပါ။","အဝါ input ဖြည့်ပြီး လိုအပ်သော အထောက်အထားတင်ပါ။","Control totals စစ်ပြီး မူကြမ်းကို save/export လုပ်ပါ။"),
 "အကျဉ်းချုပ်":g("Unfinished Verification / 104-question response","မေးခွန်းနှင့်အဖြေ၊ အထောက်အထားစာရင်း","အကျဉ်းချုပ်သည် draft data အပေါ် မူတည်ပြီး system approval မဟုတ်။","Q001–Q104 တစ်ခုချင်း အဖြေဖြည့်ပါ။","Evidence refs စစ်ပါ။","မပြီးသေး/ပြန်ပြင်ရန်ကို သီးခြားဖော်ပြပါ။"),
 "မေးခွန်းနှင့်အဖြေ":g("Unfinished Verification / သက်ဆိုင်ရာ Finance workflow","Q ID နှင့် evidence ID၊ Way / Batch / Voucher / Bank ref","အဖြေရှိရုံဖြင့် စိစစ်ပြီးမဟုတ်။ မသက်ဆိုင်ပါက အကြောင်းရင်းနှင့် သီးခြားအတည်ပြုချက် လိုသည်။","Q ID မပြောင်းပါနှင့်။ မေးခွန်းတစ်ခုချင်း အဖြေ E၊ MMK F (သက်ဆိုင်ပါက)၊ reference G ဖြည့်ပါ။","အကြောင်းရင်း/ဖြေရှင်းချက် H၊ တာဝန်ခံ I၊ due J နှင့် submission K ဖြည့်ပါ။ Evidence sheet တွင် Q ID တူ အထောက်အထားတင်ပါ။","စိစစ်သူ M–P တွင် တကယ့်တွေ့ရှိချက်သာ မှတ်ပါ။ N/A အတွက်လည်း အကြောင်းပြချက် လိုသည်။"),
 "အထောက်အထား":g("Financial Close Evidence / Unfinished Verification","မူရင်းဖိုင်/path၊ voucher/page၊ Q ID","Q ID မှန်ပြီး ဖိုင်နှင့် အညွှန်း နှစ်ခုလုံးရှိရမည်။","Q ID (C) ကို dropdown/မူရင်းမေးခွန်းနှင့် ကိုက်ညီစစ်ပါ။","D အမျိုးအစား၊ E ဖိုင်/path၊ F အညွှန်း၊ G ရက်စွဲ၊ H ပမာဏနှင့် လိုအပ်သည့် Way/merchant ဖြည့်ပါ။","စိစစ်သူသာ L/M အတည်ပြုချက်ကို မှတ်ပါ။"),
 "ငွေစာရင်းတိုက်ဆိုင်မှု":g("Cashier Intake / Reports & Audit / Financial Closing","Cashbook၊ bank/wallet statement၊ signed count၊ GL","အတည်မပြုထားသော ကွာဟချက်ကို ငွေပျောက်ဆုံးမှုဟု မသတ်မှတ်ရ။","မူရင်းတွက်ချက်မှုကို ပြန်စစ်ပါ။","အမှန်လက်ခံ/ပေးချေမှုကို MMK ဖြင့် စာရွက်စာတမ်းမှ ဖြည့်ပါ။","အထောက်အထားအညွှန်းနှင့် သီးခြားစိစစ်မှုဖြည့်ပါ။")
};
export const commonGuide=["Company/entity နှင့် ကာလကို အရင်စစ်ပါ။ Snapshot နှင့် live report ကွာနိုင်သည်။","အဝါ input သာ ဖြည့်ပါ။ မသိသေးလျှင် Blank; အတည်ပြုထားသော သုညသာ 0။ ပမာဏ MMK၊ ရက်စွဲ YYYY-MM-DD။","Way/Invoice/Voucher/Batch ID တစ်ခုချင်း စစ်ပါ။ အထောက်အထားအားလုံး private workflow မှတင်၍ reference ချိတ်ပါ။","Formula နှင့် မူရင်း source မပြင်ပါနှင့်။ Excel တွင် ပြန်တွက်၍ control totals စစ်ပါ။","ကွာဟချက်၊ တာဝန်ခံ၊ ပြီးစီးရက်၊ သီးခြားစိစစ်သူ မှတ်ပြီး မပြည့်စုံလျှင် Pending/Hold။ မူကြမ်းကို အတည်ပြုစာရင်းဟု မသတ်မှတ်ပါနှင့်။"];
export const notBlank=(v:unknown)=>v!==null&&v!==undefined&&String(v).trim()!=="";
export function questionReview(wb:XLSX.WorkBook,patch:Patch){
 const sheet="မေးခွန်းနှင့်အဖြေ",evidence="အထောက်အထား",ws=wb.Sheets[sheet],es=wb.Sheets[evidence];
 if(!ws||!es)return [];
 const val=(c:string,r:number)=>rawValue(ws,patch,sheet,c+r);
 const linked=new Map<string,number>();
 for(let r=7;r<=266;r++){const q=String(rawValue(es,patch,evidence,"C"+r)??"");if(/^Q\d{3}$/.test(q)&&notBlank(rawValue(es,patch,evidence,"E"+r))&&notBlank(rawValue(es,patch,evidence,"F"+r)))linked.set(q,(linked.get(q)||0)+1);}
 return Array.from({length:104},(_,i)=>{const r=i+7,id=String(val("B",r)??""),na=val("K",r)==="မသက်ဆိုင်";const missing:string[]=[];
  if(!notBlank(val("E",r)))missing.push("E — အဖြေ");if(!notBlank(val("G",r)))missing.push("G — အညွှန်း");if(!notBlank(val("I",r)))missing.push("I — တာဝန်ခံ");if(!notBlank(val("J",r)))missing.push("J — ပြီးစီးရက်");if(na&&!notBlank(val("H",r)))missing.push("H — မသက်ဆိုင်ရသည့် အကြောင်းပြချက်");if(!linked.get(id))missing.push("Q ID ဖြင့် ချိတ်ထားသော ဖိုင်နှင့် အညွှန်း");
  const submitted=val("K",r)==="တင်ပြပြီး"||na;if(!submitted)missing.push("K — တင်ပြမှုအခြေအနေ");
  const reviewReady=submitted&&val("M",r)==="အတည်ပြုပြီး"&&["N","O","P"].every(c=>notBlank(val(c,r)));
  return {row:r,id,category:String(val("C",r)??""),question:String(val("D",r)??""),missing,linked:linked.get(id)||0,reviewReady,draftState:missing.length?"ဖြည့်ရန်ကျန်":reviewReady?"စိစစ်ချက် ရေးသွင်းထား":"သီးခြားစိစစ်ရန်"};
 });
}
export function reportReview(wb:XLSX.WorkBook,patch:Patch){
 const s="Submission tracker",ws=wb.Sheets[s];if(!ws)return [];
 return Array.from({length:10},(_,i)=>{const row=i+8,val=(c:string)=>rawValue(ws,patch,s,c+row),missing:string[]=[];
 for(const [c,label] of [["G","ပြုစုသူ"],["H","ပြီးစီးရက်"],["I","Evidence pack"],["J","စိစစ်သူ"],["K","စိစစ်ရက်"],["L","အကြံပြုချက်"],["M","MD ဆုံးဖြတ်ချက်"],["N","MD ရက်စွဲ"]])if(!notBlank(val(c)))missing.push(c+" — "+label);
 return {row,id:String(val("B")??""),sheet:String(val("C")??""),report:String(val("D")??""),missing,decision:String(val("M")??""),draftState:missing.length?"ဖြည့်ရန်ကျန်":val("M")==="Approved"?"အတည်ပြုချက် ရေးသွင်းထား":"Hold / ပြန်စစ်ရန်"};
 });
}
function addSheet(wb:XLSX.WorkBook,name:string,rows:(string|number|null)[][],widths:number[]){
 const sheet=XLSX.utils.aoa_to_sheet(rows);sheet["!cols"]=widths.map(wch=>({wch}));XLSX.utils.book_append_sheet(wb,sheet,name);
}
export function appendGuidedInstructions(wb:XLSX.WorkBook,kind:Kind,patch:Patch){
 const guideRows:(string|number|null)[][]=[["ဘဏ္ဍာရေး လုပ်ငန်းလမ်းညွှန် — မူကြမ်းသာ"],["အဆင့်","လုပ်ဆောင်ရန်"],...commonGuide.map((s,i)=>[i+1,s]),[],["Worksheet","အဆင့် (၁)","အဆင့် (၂)","အဆင့် (၃)","စနစ်အညွှန်း","လိုအပ်သောအထောက်အထား","စစ်ဆေးရန် သတ်မှတ်ချက်","ပြင်ဆင်နိုင်သည့် ကော်လံ (မူရင်းစည်းမျဉ်း)"]];
 for(const spec of specs[kind]){const d=worksheetGuides[spec.name];if(d)guideRows.push([spec.name,...d.steps,d.source,d.evidence,d.check,spec.input||"Read only"]);}
 addSheet(wb,"MM Finance Guide",guideRows,[32,75,75,75,48,65,75,40]);
 // This is an input indicator only. No draft cell is treated as verified accounting evidence.
 if(kind==="questions"){
  const q=questionReview(wb,patch);
  addSheet(wb,"Q Input follow-up",[["Export ပြုလုပ်ချိန်၏ မူကြမ်းအချက်အလက် — System approval မဟုတ်; အသစ်ပြန်ထုတ်၍ Refresh လုပ်ပါ"],["Q ID","Excel row","အပိုင်း","မေးခွန်း","ဖြည့်ရန်ကျန်","ချိတ်ဆက်ဖိုင်အညွှန်းအရေအတွက်","မူကြမ်းစိစစ်ချက်"],...q.map(x=>[x.id,x.row,x.category,x.question,x.missing.join(" | "),x.linked,x.draftState])],[14,12,12,100,90,25,42]);
 }else{
  const r=reportReview(wb,patch);addSheet(wb,"Report input follow-up",[["မူကြမ်း အချက်အလက် စစ်ရန် — System approval မဟုတ်"],["Report ID","Excel row","Worksheet","အစီရင်ခံစာ","ဖြည့်ရန်ကျန်","MD decision (draft)","အခြေအနေ"],...r.map(x=>[x.id,x.row,x.sheet,x.report,x.missing.join(" | "),x.decision,x.draftState])],[15,12,32,70,90,24,40]);
 }
}
