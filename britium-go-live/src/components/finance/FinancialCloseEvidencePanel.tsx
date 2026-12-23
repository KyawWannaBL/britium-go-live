import {useCallback,useEffect,useRef,useState} from "react";
import {Link} from "react-router-dom";
import {BookOpen,Download,RefreshCw,UploadCloud} from "lucide-react";
import {supabase} from "@/integrations/supabase/client";

const BUCKET="financial-close-documents-v1";
const STATUS="be_close_document_status_v1";
const streams = [
 {id:"earned_revenue",title:"Earned delivery revenue | ပို့ဆောင်မှုရရှိဝင်ငွေ",color:"#34d399",screen:"income",docs:"Delivered Way list / POD၊ မူရင်း Way ID၊ Fee contract/Tariff၊ Merchant invoice၊ Returns/RTO၊ GL revenue report။",steps:"ဝန်ဆောင်မှုပြီးသည့်ရက်နှင့် လကို စစ်ပါ။ ပို့ခအတည်ပြုငွေကို COD ပစ္စည်းတန်ဖိုးမှ ခွဲပါ။ Invoice နှင့် Way တူနေပါက တစ်ကြိမ်သာတွက်ပါ။ မပို့ရသေးသော Way များကို earned revenue မယူပါနှင့်။"},
 {id:"provider_cod",title:"Provider costs & COD | ပြင်ပပို့ဆောင်သူနှင့် COD",color:"#60a5fa",screen:"third-party",docs:"Royal/DK/NPT/အခြား provider invoice နှင့် settlement statement၊ Merchant COD statement၊ Way IDs၊ bank transfer/receipt၊ outstanding schedule။",steps:"အမှန်တကယ်ကုန်ကျစရိတ်၊ COD principal၊ ဖြတ်တောက်ငွေနှင့် လက်ကျန်ငွေကို သီးခြားစစ်ပါ။ နဂို Payment ID နှင့် ရက်စွဲကို ရှာပါ။ မပြီးသေးသော ငွေပေးချေမှုကို ပေးပြီးဟု မယူဆပါနှင့်။ ထပ်မပေးချေရ။"},
 {id:"payroll_ssb",title:"Payroll & employer SSB | လစာနှင့် အလုပ်ရှင် SSB",color:"#a78bfa",screen:"accounting",docs:"Finance အတည်ပြု gross/net payroll register၊ employee deductions၊ employer SSB schedule/receipt၊ bank/cash payment proof၊ Express allocation၊ HR approval။",steps:"Express ၏ Gross salary + Employer SSB တစ်ကြိမ်သာတွက်ပါ။ Employee SSB ဖြတ်ငွေ၊ net payment နှင့် MD funding ကို စရိတ်ထပ်မထည့်ပါနှင့်။ Logistics နှင့် Express ခွဲဝေမှုကို သက်သေဖြင့် စစ်ပါ။"},
 {id:"operating_expenses",title:"Operating expenses & journals | လုပ်ငန်းစရိတ်",color:"#fbbf24",screen:"accounting",docs:"Expense vouchers၊ supplier invoice/receipt၊ cashbook/bank reference၊ posted GL/journal IDs၊ company/branch allocation၊ approval။",steps:"မူရင်း voucher နှင့် ရှိပြီးသား journal/expense ID ကို တိုက်ပါ။ စရိတ်၊ advance/prepayment၊ capex နှင့် COD principal သီးခြားခွဲပါ။ Express အတွက် သက်ဆိုင်ရာလ စရိတ်သာ အတည်ပြုပါ။ ထပ်နေသောစရိတ် မသွင်းရ။"},
 {id:"funding_bank",title:"MD / parent funding & bank | ရင်းနှီးငွေနှင့် ဘဏ်",color:"#c084fc",screen:"cashier",docs:"MD/Parent funding confirmation၊ bank statement/transfer reference၊ cashbook၊ cash count၊ bank reconciliation၊ equity/intercompany schedule နှင့် approval။",steps:"Funding လက်ခံရငွေကို အရင်းအနှီး/ကုမ္ပဏီအချင်းချင်းစာရင်းအဖြစ် သက်သေအရ ခွဲပါ။ P&L ဝင်ငွေ မဟုတ်ပါ။ ရှိပြီးသား cash receipt/GL ကို တိုက်၍ ဘဏ်ကွာဟချက် ရှင်းပါ။"},
 {id:"assets_accruals",title:"Fixed assets & accruals | ပိုင်ဆိုင်ပစ္စည်း/ပေးရန်ကျန်",color:"#f97316",screen:"accounting",docs:"Asset register၊ acquisition invoice၊ in-use date၊ depreciation schedule၊ supplier statement၊ unpaid invoices၊ advances/prepayments။",steps:"Capex ကို Opex မတွက်ရ။ သက်ဆိုင်ရာလ depreciation၊ ကြိုပေးငွေနှင့် မပေးရသေးသော ပေးရန်စာရင်းကို စစ်ပါ။ ယခုလ/နောက်လ cutoff မှန်ကန်ရမည်။"},
 {id:"tax_other",title:"Tax & other income/expense | အခွန်/အခြားဝင်ငွေစရိတ်",color:"#f87171",screen:"accounting",docs:"Tax computation/filing/payment evidence၊ other income/expense schedule၊ GL account references၊ approval၊ supporting invoice။",steps:"သက်ဆိုင်ရာလနှင့် ကုမ္ပဏီအလိုက် စစ်ပါ။ မသိသေးသောပမာဏကို blank ထားပါ။ အမှန်တကယ် သုညဖြစ်ကြောင်း သက်သေရှိမှ 0 ထည့်ပါ။"},
 {id:"trial_balance",title:"Trial balance & sign-off | အစမ်းစာရင်းနှင့် အတည်ပြုချက်",color:"#2dd4bf",screen:"reports",docs:"Express-only GL/Trial Balance၊ monthly reconciliations၊ intercompany confirmation၊ final close checklist၊ independent review နှင့် Management approval။",steps:"၈ ကဏ္ဍလုံးရှိ ကွာဟချက်များရှင်းပြီးမှ လစဉ် P&L အတည်ပြုပါ။ စာရွက်စာတမ်းတစ်ခုစစ်ပြီးခြင်းသည် လစဉ်စာရင်းပိတ်ခွင့် မဟုတ်ပါ။ Ventures consolidation မစမီ Express အပြီးသတ်စာရင်းနှင့် သီးခြားကုမ္ပဏီစာရင်းများ တိုက်ပါ။"}
] as const;
type Stream=typeof streams[number]["id"];
const screenDefaults:Record<string,Stream>={income:"earned_revenue",cod:"provider_cod","third-party":"provider_cod",field:"provider_cod",cashier:"funding_bank",branches:"operating_expenses",controls:"operating_expenses",accounting:"operating_expenses","merchant-settlement":"provider_cod",reports:"trial_balance",closing:"earned_revenue"};
const mimeByExt:Record<string,string>={pdf:"application/pdf",xlsx:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",xls:"application/vnd.ms-excel",csv:"text/csv",png:"image/png",jpg:"image/jpeg",jpeg:"image/jpeg",docx:"application/vnd.openxmlformats-officedocument.wordprocessingml.document"};
const decisions={IN_REVIEW:"စစ်ဆေးဆဲ / In review",BLOCKED:"အထောက်အထားမပြည့်စုံ / Blocked",VERIFIED:"သက်သေစစ်ပြီး / Verified",EXCLUDED:"ဖယ်ထုတ်ရန် / Excluded",NOT_APPLICABLE:"မသက်ဆိုင် / N/A"} as const;
type Decision=keyof typeof decisions;
type Doc={id:string;reference:string;original_filename:string;mime_type:string;byte_size:number;sha256:string;uploaded:boolean;uploaded_by:string;created_at:string;object_path:string;source_screen:string;decision:Decision|null;verified_amount_mmk:number|null;existing_record_ref:string|null;remarks:string|null;reviewed_by:string|null;reviewed_at:string|null};
type Review={id:string;decision:Decision;remarks:string;existing_record_ref:string;verified_amount_mmk:number|null;reviewed_by:string;reviewed_at:string};
const fmt=(x:string)=>new Date(x).toLocaleString("en-GB",{timeZone:"Asia/Yangon"});
const currentMonth=()=>new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Yangon",year:"numeric",month:"2-digit"}).formatToParts(new Date()).filter(p=>p.type==="year"||p.type==="month").reduce((acc,p)=>({...acc,[p.type]:p.value}),{} as Record<string,string>);
const todayMonth=()=>{const p=currentMonth();return p.year+"-"+p.month;};
async function hashFile(file:Blob){return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",await file.arrayBuffer()))).map(v=>v.toString(16).padStart(2,"0")).join("");}
const field="w-full rounded-md border border-slate-500/60 bg-white px-3 py-2 text-sm text-slate-900";
const button="rounded-md border border-slate-500/50 px-3 py-2 text-sm font-medium hover:bg-slate-500/15 disabled:opacity-50";
const db=supabase as any; // Additive schema, not part of generated database types yet.
export default function FinancialCloseEvidencePanel({screen="closing",initialMonth,initialStream,onOpenClosing}:{screen?:string;initialMonth?:string|null;initialStream?:string|null;onOpenClosing?:(month:string,stream:string)=>void}){
 const [month,setMonth]=useState(initialMonth&&/^\d{4}-\d{2}$/.test(initialMonth)?initialMonth:todayMonth);
 const [stream,setStream]=useState<Stream>(streams.some(s=>s.id===initialStream)?initialStream as Stream:screenDefaults[screen]||"earned_revenue");
 const [access,setAccess]=useState<{uid:string;entry:boolean;review:boolean}|null>(null);
 const [rows,setRows]=useState<Doc[]>([]);const [busy,setBusy]=useState(false);const [loading,setLoading]=useState(false);
 const [error,setError]=useState("");const [message,setMessage]=useState("");const [reference,setReference]=useState("");
 const [file,setFile]=useState<File|null>(null);const fileInput=useRef<HTMLInputElement>(null);const [selected,setSelected]=useState<Doc|null>(null);
 const [decision,setDecision]=useState<Decision>("IN_REVIEW");const [amount,setAmount]=useState("");const [existingRef,setExistingRef]=useState("");const [remarks,setRemarks]=useState("");
 const [history,setHistory]=useState<Review[]>([]);const [historyError,setHistoryError]=useState("");
 const [refresh,setRefresh]=useState(0);
 const guide=streams.find(s=>s.id===stream)!;const activeKey=month+"-01";
 const sourcePath=guide.screen==="accounting"?"/finance/accounting?":"/finance?tab="+guide.screen+"&";
 useEffect(()=>{let alive=true;(async()=>{
   const [{data:user,error:ue},entry,review,admin]=await Promise.all([supabase.auth.getUser(),db.rpc("be_accounting_can_v1",{p_capability:"finance_entry"}),db.rpc("be_accounting_can_v1",{p_capability:"finance_review"}),db.rpc("be_accounting_can_v1",{p_capability:"ledger_admin"})]);
   if(!alive)return;if(ue||entry.error||review.error||admin.error||!user?.user){setError("Finance authority unavailable. Please sign in again.");return;}
   setAccess({uid:user.user.id,entry:entry.data===true||admin.data===true,review:review.data===true||admin.data===true});
 })().catch(()=>{if(alive)setError("Finance authority unavailable.");});return()=>{alive=false;};},[]);
 useEffect(()=>{setSelected(null);setHistory([]);setRows([]);setMessage("");setReference("");setFile(null);if(fileInput.current)fileInput.current.value="";},[month,stream]);
 useEffect(()=>{if(!access||!month||(!access.entry&&!access.review))return;let alive=true;setLoading(true);setError("");
   (async()=>{const {data,error:e}=await db.from(STATUS).select("*").eq("month_start",activeKey).eq("workstream",stream).order("created_at",{ascending:false}).limit(500);
   if(!alive)return;if(e){setRows([]);setError("Evidence register unavailable. Existing financial records are unchanged.");}else setRows(data||[]);})().catch(()=>{if(alive){setRows([]);setError("Evidence register could not be loaded.");}}).finally(()=>{if(alive)setLoading(false);});
   return()=>{alive=false;};},[activeKey,stream,access,refresh,month]);
 useEffect(()=>{let alive=true;setHistory([]);setHistoryError("");if(!selected)return;
  (async()=>{const {data,error:e}=await db.from("be_close_document_reviews_v1").select("id,decision,remarks,existing_record_ref,verified_amount_mmk,reviewed_by,reviewed_at").eq("document_id",selected.id).order("reviewed_at",{ascending:false}).limit(100);if(alive){if(e)setHistoryError("Review history unavailable.");else setHistory(data||[]);}})().catch(()=>{if(alive)setHistoryError("Review history unavailable.");});return()=>{alive=false;};},[selected,refresh]);
 const upload=async()=>{
  if(!access?.entry||!file||!reference.trim()||!month||busy)return;
  const mime=mimeByExt[file.name.split(".").pop()?.toLowerCase()||""];
  if(!mime||file.size<1||file.size>10485760||file.name.length>255){setError("PDF, Excel, CSV, Word or PNG/JPG only; 1 byte–10 MB.");return;}
  setBusy(true);setError("");setMessage("");
  try{
    const hash=await hashFile(file);const check=()=>db.from(STATUS).select("*").eq("month_start",activeKey).eq("workstream",stream).eq("sha256",hash).maybeSingle();
    let {data:match,error:e}=await check();if(e)throw e;
    if(match?.uploaded){setMessage("ဤဖိုင်ကို လနှင့် ကဏ္ဍတူတွင် မှတ်တမ်းတင်ပြီးပါပြီ။ Already uploaded; no duplicate created.");return;}
    let path:string;
    if(match){if(match.uploaded_by!==access.uid)throw new Error("Reserved by another user");path=match.object_path;if(match.reference!==reference.trim()){setError("Retry with the original evidence reference: "+match.reference);return;}}
    else{const id=crypto.randomUUID();const {error:insertError}=await db.from("be_close_documents_v1").insert({id,month_start:activeKey,workstream:stream,source_screen:screen,reference:reference.trim(),original_filename:file.name,mime_type:mime,byte_size:file.size,sha256:hash});if(insertError){if(insertError.code==="23505"){setMessage("A matching evidence filing already exists. Refresh and check with Finance.");return;}throw insertError;}path=access.uid+"/"+id;}
    const {error:uploadError}=await supabase.storage.from(BUCKET).upload(path,file,{contentType:mime,upsert:false});if(uploadError)throw uploadError;
    setMessage("အထောက်အထားဖိုင် သိမ်းဆည်းပြီးပါပြီ။ No financial posting created.");setFile(null);setReference("");if(fileInput.current)fileInput.current.value="";
  }catch{setError("Upload incomplete or restricted. No financial posting was made. Refresh and retry the same file/reference; no overwrite is permitted.");}
  finally{setBusy(false);setRefresh(n=>n+1);}
 };
 const download=useCallback(async(row:Doc)=>{
  setError("");setBusy(true);
  try{const {data,error:e}=await supabase.storage.from(BUCKET).download(row.object_path);if(e||!data)throw e||new Error("Missing document");if(await hashFile(data)!==row.sha256){setError("File integrity mismatch. Do not rely on this evidence.");return;}const url=URL.createObjectURL(data);const a=document.createElement("a");a.href=url;a.download=row.original_filename;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
  catch{setError("Unable to download authorized evidence.");}finally{setBusy(false);}
 },[]);
 const review=async()=>{if(!selected||!access?.review||!remarks.trim()||busy)return;
   const final=["VERIFIED","EXCLUDED","NOT_APPLICABLE"].includes(decision);if(final&&(!existingRef.trim()||selected.uploaded_by===access.uid)){setError("Final evidence review requires an independent reviewer and existing record reference (or documented reason none exists).");return;}
   if(amount.trim()&&!/^-?\d{1,18}(\.\d{1,2})?$/.test(amount.trim())){setError("Enter valid MMK (up to 2 decimals) or leave blank if unknown.");return;}
   setBusy(true);setError("");setMessage("");
   try{const {error:e}=await db.from("be_close_document_reviews_v1").insert({document_id:selected.id,decision,verified_amount_mmk:amount.trim()||null,existing_record_ref:existingRef.trim(),remarks:remarks.trim()});if(e)throw e;
   setMessage("စစ်ဆေးမှတ်ချက် သိမ်းပြီးပါပြီ။ Evidence review only; no payment, expense, journal or period close posted.");setSelected(null);setRemarks("");setExistingRef("");setAmount("");}
   catch{setError("Review was not saved. Confirm authorization and independent reviewer.");}
   finally{setBusy(false);setRefresh(n=>n+1);}
 };
 const pick=(row:Doc)=>{setSelected(row);setDecision("IN_REVIEW");setAmount("");setExistingRef("");setRemarks("");};
 if(access&&!access.entry&&!access.review)return null;
 const content=<div className="space-y-4">
   <p className="text-sm leading-relaxed">လအလိုက် သက်ဆိုင်ရာကဏ္ဍကို ရွေး၊ အောက်ပါစာရွက်စာတမ်းနှင့် မူလစာရင်းကို တိုက်စစ်ပြီး Reference၊ Amount (MMK)၊ Remarks ဖြည့်ပါ။ Unknown = blank; အမှန်တကယ်သုညသာ 0။ PDF/Excel/CSV/Word/PNG/JPG (10 MB အထိ) ကို private storage သို့သာ သိမ်းပါ။</p>
   <div className="grid gap-3 md:grid-cols-2"><label className="text-sm">စာရင်းလ / Month<input type="month" className={field} value={month} onChange={e=>setMonth(e.target.value)} disabled={busy}/></label><label className="text-sm">စစ်ဆေးကဏ္ဍ / Workstream<select className={field} value={stream} onChange={e=>setStream(e.target.value as Stream)} disabled={busy}>{streams.map(s=><option key={s.id} value={s.id}>{s.title}</option>)}</select></label></div>
   <div className="rounded-lg border border-slate-500/30 p-4 space-y-2" style={{borderLeft:"5px solid "+guide.color}}><h3 className="font-semibold">{guide.title}</h3><p className="text-sm leading-relaxed"><strong>လိုအပ်သည့်စာရွက်စာတမ်း — </strong>{guide.docs}</p><p className="text-sm leading-relaxed"><strong>တိုက်စစ်နည်း — </strong>{guide.steps}</p><p className="text-sm">Reference တွင် File / Sheet / Row / Page၊ Way ID၊ Invoice / Voucher / Bank Transaction / GL ID တို့ ထည့်ပါ။ Remarks တွင် မူလနှင့် အတည်ပြုပမာဏ၊ ကွာဟချက်၊ အကြောင်းရင်း၊ Company/Month နှင့် ဆက်လုပ်ရန် အသေးစိတ်ရေးပါ။</p></div>
   {screen==="closing"&&<Link className={button+" inline-block"} to={sourcePath+"closeMonth="+month+"&closeWorkstream="+stream}>Open related Finance screen →</Link>}
   {onOpenClosing&&screen!=="closing"&&<button type="button" className={button} onClick={()=>onOpenClosing(month,stream)}>Open same month & workstream in Financial Closing →</button>}
   <p className="text-xs text-amber-500">စာရွက်စာတမ်းတစ်ခု Verified ဖြစ်ခြင်းသည် လစဉ် P&L အတည်ပြုခြင်း မဟုတ်ပါ။ Existing parcel/payment/expense/journal records မပြောင်းလဲပါ။</p>
   {error&&<p role="alert" className="rounded border border-red-500/40 p-2 text-red-500 text-sm">{error}</p>}
   {message&&<p role="status" className="rounded border border-emerald-500/40 p-2 text-emerald-500 text-sm">{message}</p>}
   {!access&&<p className="text-sm">Checking Finance access…</p>}
   {access?.entry&&<div className="rounded-lg border border-slate-500/40 p-3 space-y-3"><h3 className="font-semibold">အထောက်အထားတင်ရန် / Upload evidence</h3><label className="block text-sm">Supporting document reference<input className={field} value={reference} maxLength={500} onChange={e=>setReference(e.target.value)} placeholder="File / sheet / voucher / bank ref / Way ID" disabled={busy}/></label><input ref={fileInput} type="file" aria-label="Supporting document" accept=".pdf,.xlsx,.xls,.csv,.docx,.png,.jpg,.jpeg" className="block w-full text-sm" onChange={e=>setFile(e.target.files?.[0]||null)} disabled={busy}/><button type="button" className={button} disabled={!access.entry||!file||!reference.trim()||!month||busy||loading} onClick={upload}><UploadCloud className="inline mr-2 h-4 w-4"/>Upload privately</button></div>}
   {access&&<div className="space-y-2"><div className="flex flex-wrap items-center gap-2"><h3 className="font-semibold">Evidence register ({rows.length}{rows.length===500?"+":""})</h3><span className="text-sm">{rows.filter(r=>r.uploaded&&r.decision==="VERIFIED").length} document(s) verified · not a close sign-off</span><button type="button" className={button} disabled={busy||loading} onClick={()=>setRefresh(n=>n+1)}><RefreshCw className="inline mr-1 h-4 w-4"/>Refresh</button></div>{loading?<p>Loading…</p>:rows.length===0?<p className="text-sm">ယခုလနှင့်ကဏ္ဍအတွက် အထောက်အထား မတွေ့သေးပါ။</p>:<div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr className="border-b border-slate-500/40"><th className="p-2">File / Reference</th><th className="p-2">Source / Date (MMT)</th><th className="p-2">Document status</th><th className="p-2">Actions</th></tr></thead><tbody>{rows.map(r=><tr key={r.id} className="border-b border-slate-500/20"><td className="p-2 break-words max-w-xs"><strong>{r.original_filename}</strong><div>{r.reference}</div></td><td className="p-2">{r.source_screen}<div>{fmt(r.created_at)}</div></td><td className="p-2">{!r.uploaded?"Upload incomplete":r.decision?decisions[r.decision]:"Pending review"}{r.reviewed_at&&<div>{fmt(r.reviewed_at)}</div>}</td><td className="p-2 flex flex-wrap gap-2"><button type="button" className={button} onClick={()=>download(r)} disabled={!r.uploaded||busy}><Download className="inline h-4 w-4 mr-1"/>Download</button><button type="button" className={button} onClick={()=>pick(r)} disabled={!r.uploaded||busy}>{access.review?"Review / history":"History"}</button></td></tr>)}</tbody></table></div>}</div>}
   {selected&&<div className="rounded-lg border border-slate-500/40 p-4 space-y-3"><div className="flex justify-between items-center gap-3"><h3 className="font-semibold break-all">{selected.original_filename} — Review</h3><button type="button" className={button} disabled={busy} onClick={()=>setSelected(null)}>Close</button></div><p className="text-xs">Document ID: {selected.id} · Uploaded by: {selected.uploaded_by}</p>
    {access?.review&&<div className="grid gap-3 md:grid-cols-2"><label className="text-sm">စစ်ဆေးဆုံးဖြတ်ချက်<select className={field} value={decision} onChange={e=>setDecision(e.target.value as Decision)} disabled={busy}>{Object.entries(decisions).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label><label className="text-sm">Verified amount (MMK; optional)<input className={field} inputMode="decimal" value={amount} onChange={e=>setAmount(e.target.value)} disabled={busy}/></label><label className="text-sm md:col-span-2">Existing journal/payment/expense ref or reason none exists<input className={field} value={existingRef} onChange={e=>setExistingRef(e.target.value)} maxLength={500} disabled={busy}/></label><label className="text-sm md:col-span-2">အသေးစိတ်မှတ်ချက် / Reviewer remarks<textarea className={field} rows={4} maxLength={4000} value={remarks} onChange={e=>setRemarks(e.target.value)} disabled={busy}/></label><button type="button" className={button} disabled={busy||!remarks.trim()} onClick={review}>Save evidence review only</button><p className="text-xs">Final review: uploader နှင့် စစ်ဆေးအတည်ပြုသူ မတူရပါ။ Reviewer ID / date ကို system က မှတ်တမ်းတင်ပါသည်။</p></div>}
    <h4 className="font-semibold text-sm">Review history / စစ်ဆေးမှတ်တမ်း</h4>{historyError&&<p role="alert">{historyError}</p>}{!history.length?<p className="text-sm">No recorded reviews.</p>:history.map(h=><div key={h.id} className="border-t border-slate-500/30 pt-2 text-sm"><strong>{decisions[h.decision]}</strong> · {fmt(h.reviewed_at)}<div className="text-xs break-all">Reviewer: {h.reviewed_by}</div><div>Amount: {h.verified_amount_mmk??"—"} MMK · Ref: {h.existing_record_ref||"—"}</div><p className="whitespace-pre-wrap break-words">{h.remarks}</p></div>)}</div>}
 </div>;
 return <section className="mb-4 rounded-xl border border-slate-500/40 bg-slate-500/[.06] p-4">{screen==="closing"?<><h2 className="flex items-center gap-2 mb-4 text-lg font-semibold"><BookOpen className="h-5 w-5"/>လစဉ်စာရင်းအထောက်အထား စစ်ဆေးခြင်း / Financial Close Evidence</h2>{content}</>:<details><summary className="cursor-pointer font-semibold">လစဉ်စာရင်းအထောက်အထား / Financial Close Evidence</summary><div className="mt-4">{content}</div></details>}</section>;
}
