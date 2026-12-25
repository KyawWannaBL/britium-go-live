import {useEffect,useRef,useState} from "react";
import {ClipboardCheck,FileCheck2,CalendarRange,BookOpen} from "lucide-react";
import FinanceCloseVerification from "./FinanceCloseVerification";
import MonthlyVerificationTasks from "./MonthlyVerificationTasks";
import FinancialCloseEvidencePanel from "./FinancialCloseEvidencePanel";

type Props={onOpenSource:(target:string)=>void;onOpenReports:()=>void;onDirtyChange?:(dirty:boolean)=>void;initialMonth?:string|null;dailyPending?:number};
const button="inline-flex items-center gap-2 rounded-lg border border-sky-500/50 px-3 py-2 text-sm font-semibold hover:bg-sky-500/20";
export default function FinanceUnfinishedVerification({onOpenSource,onOpenReports,onDirtyChange,initialMonth,dailyPending}:Props){
 const [mode,setMode]=useState<"historical"|"monthly">("historical");
 const [month,setMonth]=useState(initialMonth??null),[evidence,setEvidence]=useState<{month:string;stream:string}|null>(null);
 const dirty=useRef(false);const onDirty=useRef((next:boolean)=>{dirty.current=next;}).current;
 useEffect(()=>{onDirtyChange?.(false);return()=>onDirtyChange?.(false)},[onDirtyChange]);
 // Forward dirty-state synchronously without causing component ref churn.
 const track=useRef((next:boolean)=>{onDirty(next);}).current;
 useEffect(()=>{const handler=(e:BeforeUnloadEvent)=>{if(dirty.current){e.preventDefault();e.returnValue=""}};window.addEventListener("beforeunload",handler);return()=>window.removeEventListener("beforeunload",handler)},[]);
 // Use stable callback; parent checks the actual child's editor through this function.
 const relay=useRef<(next:boolean)=>void>(()=>{});relay.current=(next)=>{track(next);onDirtyChange?.(next)};
 const reportDirty=useRef((next:boolean)=>relay.current(next)).current;
 function choose(next:"historical"|"monthly"){if(next===mode)return;if(dirty.current&&!window.confirm("မသိမ်းရသေးသည့် အချက်များ ပယ်ဖျက်ပြီး အပိုင်းပြောင်းမည်လား။"))return;reportDirty(false);setEvidence(null);setMode(next)}
 function openEvidence(m:string,stream:string){setEvidence({month:m,stream});setTimeout(()=>document.getElementById("guided-evidence")?.scrollIntoView({behavior:"smooth",block:"start"}),120)}
 return <section aria-label="Unfinished Finance Verification" className="space-y-4" style={{fontFamily:"Pyidaungsu, 'Noto Sans Myanmar', sans-serif"}}>
  <div className="rounded-xl border border-teal-500/40 bg-[#0b2639] p-4">
   <h2 className="flex gap-2 items-center text-xl font-bold text-teal-200"><ClipboardCheck size={23}/> မပြီးစီးသေးသော ဘဏ္ဍာရေး တိုက်စစ်ခြင်း</h2>
   <p className="mt-2 text-sm text-slate-200">သက်ဆိုင်ရာ မူရင်းစာရင်း၊ တာဝန်ခံ၊ သတ်မှတ်ရက်၊ လိုအပ်သည့် အထောက်အထားနှင့် သီးခြားစိစစ်မှုတို့ကို တာဝန်တစ်ခုချင်း လိုက်နာပါ။ လက်ရှိလုပ်ငန်းစဉ်နှင့် စာရင်းများကိုသာ အသုံးပြု၍ ထပ်မံတာဝန်မဖန်တီးပါ။</p>
   <div className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-4"><button type="button" aria-pressed={mode==="historical"} onClick={()=>choose("historical")} className={button+(mode==="historical"?" bg-teal-700":"")}><ClipboardCheck size={18}/> FC-01–FC-24 စာရင်းပိတ်</button><button type="button" aria-pressed={mode==="monthly"} onClick={()=>choose("monthly")} className={button+(mode==="monthly"?" bg-teal-700":"")}><CalendarRange size={18}/> လစဉ် စစ်ဆေးရန်</button><button type="button" onClick={()=>onOpenSource("assignment")} className={button}><FileCheck2 size={18}/> နေ့စဉ် စစ်ဆေးရန်{typeof dailyPending==="number"?" · "+dailyPending+" ကျန်":""}</button><button type="button" onClick={onOpenReports} className={button}><BookOpen size={18}/> Excel / Q001–Q104 မူကြမ်း</button></div>
   <div className="mt-4 rounded-lg border border-amber-500/40 bg-amber-950/20 p-3 text-sm text-amber-100">စနစ်မှရရှိသော record သည် bank/cash အထောက်အထား အစားမထိုးနိုင်ပါ။ တာဝန်ပြီးစီးမှုသည် GL posting၊ ငွေပေးချေမှု သို့မဟုတ် လပိတ်မှုကို အလိုအလျောက် မပြုလုပ်ပါ။</div>
  </div>
  {mode==="historical"?<FinanceCloseVerification guided onDirtyChange={reportDirty} onOpenSource={onOpenSource}/>:<><MonthlyVerificationTasks guided onDirtyChange={reportDirty} initialMonth={month} onMonthChange={m=>{setMonth(m);setEvidence(null)}} onEvidence={openEvidence}/>{evidence&&<div id="guided-evidence" className="scroll-mt-44"><div className="mb-2 rounded border border-sky-500/40 p-2 text-xs">ဖိုင်တင်ပြီးမှ အပေါ်ရှိ လစဉ် တာဝန်တွင် မူကြမ်းသိမ်း၍ ပြန်လည်ရယူပါ။ ဖိုင်ကို ချိတ်ဆက်ပြီးမှ တင်ပြပါ။</div><FinancialCloseEvidencePanel key={evidence.month+":"+evidence.stream} screen="closing" initialMonth={evidence.month} initialStream={evidence.stream}/></div>}</>}
 </section>
}
