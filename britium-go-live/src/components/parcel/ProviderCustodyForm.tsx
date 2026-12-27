import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import {custodyHeaders,downloadConfirmationTemplate,readConfirmationFile} from "@/lib/providerConfirmationImport";

const input = { background: "#f8fafc", color: "#111827", padding: 9, borderRadius: 6, width: "100%", border: "1px solid #64748b" };
const btn="rounded-md bg-cyan-700 px-4 py-2 text-white disabled:opacity-40";
const pulse=" ring-2 ring-amber-300 ring-offset-2 ring-offset-slate-950 motion-safe:animate-pulse";
type Lookup={ok:boolean;delivery_way_id:string;wayplan_id:string;provider_code:string;site_code:string;branch_code:string;ready:boolean;error?:string};
type Evidence={way_id:string;manifest:string;receiver:string;receipt:string;proof:string};
type Preview=Evidence&Partial<Lookup>&{problem?:string};
const empty={way:'',plan:'',provider:'',site:'',manifest:'',receiver:'',receipt:'',proof:''};
const validEvidence=(row:Evidence)=>row.manifest.trim().length>=5&&row.receiver.trim().length>=3&&row.receipt.trim().length>=5&&row.proof.trim().length>=5&&[row.manifest,row.receipt,row.proof].every(v=>v.length<=500)&&row.receiver.length<=200;
async function source(way:string):Promise<Lookup>{
  const {data,error}=await (supabase as any).rpc('be_provider_custody_lookup_v2',{p_way_id:way.trim().toUpperCase()});
  if(error||data?.ok!==true)throw Error(error?.message||data?.error||"Transfer lookup unavailable");
  return data;
}
export default function ProviderCustodyForm({onConfirmed}:{onConfirmed?:()=>void}={}) {
 const [providerCustodyEnabled,setProviderCustodyEnabled]=useState(false);
 useEffect(()=>{
  let active=true;void (async()=>{
   try{const {data,error}=await (supabase as any).rpc('be_provider_transfer_capabilities_v1');if(active)setProviderCustodyEnabled(!error && data?.ok===true && data?.custody_enabled===true);}
   catch{if(active)setProviderCustodyEnabled(false);}
  })();return()=>{active=false;};
 },[]);
 const [custodyInput,setCustodyInput]=useState(empty),[lookup,setLookup]=useState<Lookup|null>(null),[looking,setLooking]=useState(false);
 const [custodyBusy,setCustodyBusy]=useState(false),[custodyResult,setCustodyResult]=useState(''),[lookupError,setLookupError]=useState('');
 const [preview,setPreview]=useState<Preview[]>([]),[bulkBusy,setBulkBusy]=useState(false),[bulkNotice,setBulkNotice]=useState('');
 const [templateDownloaded,setTemplateDownloaded]=useState(false);
 const seq=useRef(0),lock=useRef(false),bulkInput=useRef<HTMLInputElement>(null);
 const setCustodyField=(key:keyof typeof custodyInput,value:string)=>setCustodyInput(old=>({...old,[key]:value}));
 const way=custodyInput.way;
 useEffect(()=>{
  const n=++seq.current;setLookup(null);setLookupError('');setCustodyInput(old=>({...old,plan:'',provider:'',site:'',manifest:'',receiver:'',receipt:'',proof:''}));setLooking(false);
  if(!providerCustodyEnabled||way.trim().length<3)return;
  const timer=window.setTimeout(async()=>{
   setLooking(true);
   try{const result=await source(way);if(seq.current!==n)return;setLookup(result);setCustodyInput(old=>({...old,plan:result.wayplan_id,provider:result.provider_code,site:result.site_code}));}
   catch(e:any){if(seq.current===n)setLookupError(e.message);}
   finally{if(seq.current===n)setLooking(false);}
  },350);return()=>{clearTimeout(timer);seq.current++;};
 },[way,providerCustodyEnabled]);
 const row:Evidence={way_id:way.trim().toUpperCase(),manifest:custodyInput.manifest,receiver:custodyInput.receiver,receipt:custodyInput.receipt,proof:custodyInput.proof};
 const ready=Boolean(lookup?.ready&&lookup.delivery_way_id===row.way_id&&validEvidence(row));
 async function confirmProviderCustody(){
  if(!providerCustodyEnabled||!ready||lock.current||!lookup)return;
  if(!window.confirm('Confirm actual physical provider receipt for '+row.way_id+'? This records custody, NOT customer delivery.'))return;
  lock.current=true;setCustodyBusy(true);setCustodyResult('');
  try{
   const {data,error}=await (supabase as any).rpc('be_provider_custody_bulk_v2',{p_rows:[{...row,wayplan_id:lookup.wayplan_id,provider_code:lookup.provider_code,site_code:lookup.site_code}]});
   if(error||data?.ok!==true)throw Error(error?.message||data?.error||'Custody confirmation rejected');
   setCustodyResult('Provider custody recorded for '+row.way_id+'. Customer delivery and COD settlement remain separate.');
   setCustodyInput(empty);setLookup(null);onConfirmed?.();
  }catch(err:any){setCustodyResult('Custody was NOT recorded: '+(err?.message||'Unexpected error'));}
  finally{lock.current=false;setCustodyBusy(false);}
 }
 async function prepareBulk(file:File|undefined){
  if(!file||lock.current)return;lock.current=true;setBulkBusy(true);setPreview([]);setBulkNotice('');
  try{
   const values=await readConfirmationFile(file,custodyHeaders);
   const records:Preview[]=[];
   for(let i=0;i<values.length;i+=10){
    records.push(...await Promise.all(values.slice(i,i+10).map(async ([way_id,manifest,receiver,receipt,proof])=>{
     const item={way_id,manifest,receiver,receipt,proof};
     if(!validEvidence(item))return {...item,problem:'Missing/invalid physical evidence'};
     try{const l=await source(way_id);return {...item,...l,problem:l.ready?undefined:'Not ready: release, site, dispatch scan, prior custody or return'};}
     catch(e:any){return {...item,problem:e.message};}
    })));
   }
   setPreview(records);setTemplateDownloaded(true);setBulkNotice(records.length+' rows previewed. No custody recorded yet.');
  }catch(e:any){setBulkNotice(e.message);}
  finally{lock.current=false;setBulkBusy(false);}
 }
 const bulkReady=preview.length>0&&preview.every(r=>r.ready&&!r.problem);
 async function confirmBulk(){
  if(!bulkReady||lock.current||!providerCustodyEnabled)return;
  if(!window.confirm('Record actual custody for all '+preview.length+' reviewed Ways? No delivery or COD posting.'))return;
  lock.current=true;setBulkBusy(true);setBulkNotice('');
  try{const {data,error}=await (supabase as any).rpc('be_provider_custody_bulk_v2',{p_rows:preview});
   if(error||data?.ok!==true)throw Error(error?.message||data?.error||'Bulk rejected');
   setBulkNotice(data.confirmed+' handovers recorded. No settlement posted.');setPreview([]);setTemplateDownloaded(false);onConfirmed?.();
  }catch(e:any){setBulkNotice('No records saved: '+e.message);}
  finally{lock.current=false;setBulkBusy(false);}
 }
 const working=custodyBusy||bulkBusy;
 const step=looking?"Looking up actual transfer details / လွှဲပြောင်းစာရင်း ရှာဖွေနေသည်။":!lookup?"Step 1 — Enter a Way ID / အဆင့် ၁ — Way ID ထည့်ပါ။":!lookup.ready?"Transfer not ready. Verify supervisor release, approved site, dispatch scan and prior custody / လွှဲပြောင်းရန် လိုအပ်ချက်များ စစ်ပါ။":!ready?"Step 2 — Enter actual signed receipt and evidence / အဆင့် ၂ — လက်ခံပြေစာနှင့် အထောက်အထား ထည့်ပါ။":"Step 3 — Confirm actual handover / အဆင့် ၃ — လက်ခံလွှဲပြောင်းမှု အတည်ပြုပါ။";
 return <section aria-label="Physical provider custody verification" style={{border:'1px solid #486a88',borderRadius:8,padding:12,margin:'12px 0'}}>
   <h2 style={{fontSize:17,fontWeight:700}}>Provider physical handover / ပြင်ပပို့ဆောင်ရေး လက်ခံလွှဲပြောင်းမှု</h2>
   {!providerCustodyEnabled ? <p style={{color:'#fbbf24',marginTop:6}}>Physical custody is not enabled for this environment. CS delivery confirmation remains separate.</p> : <>
    <p style={{color:'#fcd58c',fontSize:13}}>Record only after Supervisor DISPATCH_READY, genuine Way ID dispatch scan and a signed provider receipt. This does NOT mark customer delivery or settle COD.</p>
    <p role="status" className="my-2 rounded border border-amber-500/60 bg-amber-950/30 p-2 text-amber-100">{step}</p>
    <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(190px,1fr))',gap:8,marginTop:9}}>
     {([['way','Delivery Way ID'],['plan','Transfer Wayplan ID'],['provider','Provider Code'],['site','Approved Site Code'],['manifest','Manifest Reference'],['receiver','Physical Receiver Name'],['receipt','Signed Provider Receipt Reference'],['proof','Evidence / Photo Reference']] as [keyof typeof custodyInput,string][]).map(([key,label])=>
       <label key={key} style={{fontSize:12}}>{label}
        <input value={custodyInput[key]} onChange={e=>setCustodyField(key,e.target.value)} aria-label={label} style={{...input,marginTop:4}} readOnly={['plan','provider','site'].includes(key)} disabled={working||(!lookup?.ready&&['manifest','receiver','receipt','proof'].includes(key))} className={key==='way'&&!lookup&&!looking&&!working?pulse:key==='manifest'&&lookup?.ready&&!ready&&!working?pulse:''}/>
       </label>)}
    </div>
    {lookupError&&<p role="alert" className="mt-2 text-amber-200">{lookupError}</p>}
    <button type="button" disabled={working||!ready} onClick={()=>void confirmProviderCustody()} className={btn+" mt-3"+(ready&&!working?pulse:"")}>Confirm physical provider custody</button>
    {custodyResult&&<p role="status" style={{color:'#fcd58c',marginTop:8}}>{custodyResult}</p>}
    <div className="mt-4 border-t border-slate-600 pt-3">
      <h3 className="font-semibold">Bulk handover / အစုလိုက် လက်ခံလွှဲပြောင်းမှု</h3>
      <p role="status" className="text-sm text-slate-300">{!templateDownloaded&&!preview.length?"အဆင့် ၁ — Excel ရယူပါ / Download Excel":!preview.length?"အဆင့် ၂ — အထောက်အထားဖြည့်ပြီး ဖိုင်တင်ပါ / Fill evidence and upload":bulkReady?"အဆင့် ၃ — စိစစ်ပြီး အတည်ပြုပါ / Review and confirm":"မှားယွင်းချက်များ ပြင်ဆင်ပြီး ပြန်တင်ပါ / Correct errors and upload again"} (maximum 100 Ways).</p>
      <div className="my-2 flex flex-wrap gap-2">
       <button type="button" className={btn+(!templateDownloaded&&!preview.length&&!working?pulse:"")} disabled={working} onClick={()=>{try{downloadConfirmationTemplate(custodyHeaders,'Britium_Provider_Handover.xlsx');setTemplateDownloaded(true);}catch(e:any){setBulkNotice(e.message);}}}>Download handover Excel</button>
       <input ref={bulkInput} hidden type="file" accept=".xlsx,.xls,.csv" onChange={e=>{const f=e.target.files?.[0];e.target.value='';void prepareBulk(f);}}/>
       <button type="button" className={btn+(templateDownloaded&&!preview.length&&!working?pulse:"")} disabled={working} onClick={()=>bulkInput.current?.click()}>Upload &amp; preview handovers</button>
       {preview.length>0&&<button type="button" className={btn+(bulkReady&&!working?pulse:"")} disabled={working||!bulkReady} onClick={()=>void confirmBulk()}>Confirm {preview.length} handovers</button>}
      </div>
      {bulkNotice&&<p role="status" className="text-sm text-amber-100">{bulkNotice}</p>}
      {preview.length>0&&<div className="max-h-64 overflow-auto"><table className="w-full text-xs"><thead><tr><th>Way ID</th><th>Transfer Wayplan</th><th>Provider</th><th>Approved site</th><th>Manifest / receipt</th><th>Receiver / evidence</th><th>Status</th></tr></thead><tbody>{preview.map(r=><tr key={r.way_id}><td>{r.way_id}</td><td>{r.wayplan_id||'—'}</td><td>{r.provider_code||'—'}</td><td>{r.site_code||'—'}</td><td>{r.manifest} / {r.receipt}</td><td>{r.receiver} / {r.proof}</td><td>{r.problem||'Ready'}</td></tr>)}</tbody></table></div>}
    </div>
   </>}
  </section>;
}
