import {useState} from 'react'
import {supabase} from '@/lib/supabaseClient'

import {useEffect,useRef} from 'react'
import {getRiderSupabase} from './lib/riderPortalSupabase'

export default function UatPractice({role}:{role:string}){
 if(import.meta.env.VITE_SUPABASE_URL?.replace(/\/$/,'')!=='https://hgijdyfwmvskchsruknp.supabase.co')return null
 return <><TeamShift mobile={role==='mobile-training'}/>{role!=='mobile-training'&&<LegacyPractice role={role}/>}</>
}
type Job={needsPeer?:boolean;way:string;desk:string;pos:number;title:string;guide:string;source:string;editable:boolean;fields:string[][]}
type Score={person:string;desk:string;tasks:number;first_pass:number;completed:number;errors:number}
type EventRow={event_id:string;stamp:string;actor:string;way:string;desk:string;feedback:string;ok:boolean}
type Board={manager:boolean;role:string;round:number;branch:string;jobs:Job[];history:EventRow[];scores:Score[];message:string}
const views=['Work queue','Handover log','Competency']
function report(b:Board,view:number,rows:Job[]){
 const title=['Queue','Handovers','Competency'][view]
 const data=view===0?[['Way ID','Desk','Next action','Reference','Access'],...rows.map(j=>[j.way,j.desk,j.title||'Closed',j.source||'',j.needsPeer?'Peer required':j.editable?'Assigned':'Read only'])]:
 view===1?[['Myanmar time','Staff ID','Way','Desk','Outcome','Correction'],...b.history.map(e=>[new Date(e.stamp).toLocaleString('en-GB',{timeZone:'Asia/Yangon'}),e.actor,e.way,e.desk,e.ok?'Accepted':'Retry',e.feedback])]:
 [['Staff','Skill','Attempted','Completed','Corrections','First pass %','Completion %'],...b.scores.map(s=>[s.person,s.desk,s.tasks,s.completed,s.errors,Math.round(s.first_pass*100/s.tasks),Math.round(s.completed*100/s.tasks)])]
 return {title,data}
}
async function downloadReport(b:Board,view:number,rows:Job[],mobile:boolean){
 const XLSX=await import('xlsx')
 let history=b.history.slice()
 if(view===1){
  while(history.length && history.length%101===0){
   const before=history[history.length-1].event_id
   if(!before)throw Error('Refresh before exporting')
   const {data,error}=await (mobile?getRiderSupabase():supabase).rpc('be_uat_shift21',{p:{branch:b.branch,action:'older',before}})
   if(error)throw error
   if(data.branch!==b.branch||data.manager!==b.manager)throw Error('Access changed')
   if(!data.history.length)break
   if(data.history[0].event_id===before)throw Error('Refresh before exporting')
   history.push(...data.history)
  }
 }
 const {title,data}=report({...b,history},view,rows)
 const book=XLSX.utils.book_new()
 const sheet=XLSX.utils.aoa_to_sheet([['BRITIUM UAT',b.branch,title,view===0?'Shift '+b.round:'All shifts'],...data])
 sheet['!cols']=data[0].map((_,i)=>({wch:Math.min(70,Math.max(16,...data.slice(0,500).map(row=>String(row[i]).length+3)))}))
 XLSX.utils.book_append_sheet(book,sheet,title)
 XLSX.writeFile(book,'UAT-'+b.branch+'-'+title+'.xlsx')
}
function printReport(b:Board,view:number,rows:Job[]){
 const {title,data}=report(b,view,rows)
 const win=window.open('','_blank')
 if(!win)throw Error('Allow popups for printing')
 const d=win.document
 d.title='UAT '+b.branch+' '+title
 const css=d.createElement('style')
 css.textContent='@page{size:A4 landscape;margin:12mm}body{font:12px/1.6 Arial,"Myanmar Text",sans-serif;color:#15304b}table{border-collapse:collapse;width:100%}td,th{border:1px solid #bbcbd9;padding:6px;text-align:left;overflow-wrap:anywhere}tr{break-inside:avoid}'
 d.head.append(css)
 const h=d.createElement('h2')
 h.textContent='Britium Express · UAT only / '+b.branch+' / '+title+' / '+(view===0?'Filtered shift '+b.round:view===1?'Latest 101 actions · Myanmar time':'All shifts')
 d.body.append(h)
 const table=d.createElement('table')
 d.body.append(table)
 const head=table.createTHead(),body=table.createTBody()
 data.forEach((row,i)=>{const tr=(i?body:head).insertRow();row.forEach(v=>{const cell=d.createElement(i?'td':'th');cell.textContent=String(v);tr.append(cell)})})
 win.focus();win.print()
}
function TeamShift({mobile}:{mobile:boolean}){
 const [exporting,setExporting]=useState(false)
 const dlg=useRef<HTMLDialogElement>(null)
 const [open,show]=useState(false),[board,set]=useState<Board>(),[view,tab]=useState(0)
 const [filter,choose]=useState('Mine'),[search,find]=useState(''),[way,pick]=useState('')
 const [busy,lock]=useState(false),[error,warn]=useState(''),[msg,note]=useState('')
 const serial=useRef(0),sending=useRef(false)
 async function load(payload:Record<string,unknown>={},branch=board?.branch){
  if(sending.current)return
  const token=++serial.current
  const write=Boolean(payload.action)
  if(write){sending.current=true;lock(true)}
  try{
   const client=mobile?getRiderSupabase():supabase
   const {data,error}=await client.rpc('be_uat_shift21',{p:{branch,...payload}})
   if(token!==serial.current)return
   if(error)throw error
   set(data as Board);warn('')
   if(!write&&['superadmin','super-admin'].includes(data.role)&&!board)choose('All');if(write){note(data.message||'New shift opened');if(data.message?.startsWith('Saved')||payload.action==='next')pick('')}
  }catch(e:any){if(token===serial.current){warn(e.message||'Refresh your UAT session');if(!write||/sign-in|permission/i.test(e.message||''))set(undefined)}}
  finally{if(write){sending.current=false;lock(false)}}
 }
 useEffect(()=>{
  if(!open)return
  const timer=setInterval(()=>{if(!document.hidden)void load()},10000)
  return ()=>clearInterval(timer)
 },[open,board?.branch])
 const jobs=board?.jobs||[],mine=jobs.filter(j=>j.editable),done=jobs.filter(j=>j.desk==='Complete').length
 const rows=jobs.filter(j=>(filter==='All'||(filter==='Mine'?j.editable:j.desk===filter))&&[j.way,j.desk,j.title,j.source].join(' ').toLowerCase().includes(search.trim().toLowerCase()))
 const current=rows.find(j=>j.way===way)||rows[0]
 const canSwitch=['superadmin','super-admin'].includes(board?.role||'')
 return <>
 <button type="button" style={mobile?{position:'fixed',bottom:136,right:14,zIndex:125,borderRadius:10,background:'#123450',color:'white',padding:10}:{background:'#123450',padding:'12px 18px',color:'white',borderRadius:10,marginBottom:8}} onClick={()=>{dlg.current?.showModal();show(true);void load()}}>UAT · Team shift / ဌာနအလိုက် လေ့ကျင့်ရန်</button>
 <dialog ref={dlg} className="beShift21" onClose={()=>{serial.current++;show(false);set(undefined);note('');warn('');pick('');find('');choose('Mine');tab(0)}}>
 <style>{`
 .beShift21{margin:auto;padding:0;width:min(1240px,97vw);max-width:98vw;height:92dvh;max-height:96dvh;background:#eff4f8;color:#17324a;border:0;border-radius:14px;font:14px/1.65 Arial,"Myanmar Text",sans-serif;overflow:auto}
 .beShift21::backdrop{background:#05182cd9}
 .beShift21 .bar{display:flex;flex-wrap:wrap;align-items:center;gap:9px;padding:14px 18px}
 .beShift21 .topbar{background:#0c2945;color:white;justify-content:space-between}
 .beShift21 :is(input,button,select){font:inherit;color:#123450;background:white;border:1px solid #b8ccdb;padding:9px 13px;border-radius:7px;max-width:100%}
 .beShift21 button{cursor:pointer;font-weight:600}.beShift21 button:disabled{opacity:.5}
 .beShift21 button[aria-pressed=true],.beShift21 form button{background:#006c66;color:white}
 .beShift21 .grid21{display:grid;grid-template-columns:minmax(0,1.3fr) minmax(0,1fr);gap:15px;padding:0 18px 18px}
 .beShift21 .card{background:white;border:1px solid #d7e3ec;border-radius:10px;overflow:auto;padding:16px}
 .beShift21 table{width:100%;border-collapse:collapse;font-size:13px;color:#15304b}
 .beShift21 :is(td,th){text-align:left;padding:10px;border-bottom:1px solid #dbe5ed;white-space:nowrap}
 .beShift21 th{background:#e8eff5;color:#15304b}
 .beShift21 tr.active{background:#e2f4ef}
 .beShift21 label{display:block;font-weight:bold;margin:14px 0}
 .beShift21 form :is(input,select,button){display:block;width:100%}
 .beShift21 h2{font-size:21px;font-weight:bold;margin:8px 0}
 .beShift21 .evidence{background:#fff5d9;border-left:4px solid #e9a426;padding:14px;margin:14px 0}
 @media(max-width:800px){.beShift21 .grid21{display:flex;flex-direction:column}.beShift21 .queue{max-height:230px}.beShift21 .bar{padding:9px}}
 `}</style>
 <div className="bar topbar"><div><b style={{color:'#ffcc72'}}>BRITIUM EXPRESS　/　STAFF TEST ONLY</b><h2>{board?.branch} · Team shift {board?.round}　{board?.role}</h2>နမူနာစာရင်းသာ သုံးပါ။ ငွေလွှဲခြင်း မရှိပါ။</div>
 <button onClick={()=>dlg.current?.close()}>Close ×</button></div>
 <div className="bar">{views.map((v,i)=><button key={v} aria-pressed={view===i} onClick={()=>tab(i)}>{v}</button>)}
 {canSwitch&&<select aria-label="Training branch" disabled={busy} value={board?.branch} onChange={e=>{set(undefined);note('');choose('All');void load({},e.target.value)}}>{['YGN','ISN','MDY'].map(b=><option key={b}>{b}</option>)}</select>}
 <button disabled={busy} onClick={()=>void load()}>Refresh</button>
 {board&&<>
 <button disabled={busy||exporting} onClick={async()=>{setExporting(true);try{await downloadReport(board,view,rows,mobile)}catch(e:any){warn(e.message)}finally{setExporting(false)}}}>{exporting?'Preparing…':view===1?'Excel · All actions':'Excel'}</button>
 <button disabled={busy} onClick={()=>{try{printReport(board,view,rows)}catch(e:any){warn(e.message)}}}>Print / Save PDF</button>
 {canSwitch&&done<jobs.length&&<button disabled={busy} onClick={()=>{if(window.confirm('Archive unfinished '+board.branch+' shift '+board.round+' and start fresh? Scores and history are retained.')){pick('');find('');choose('All');void load({action:'restart',round:board.round})}}}>Archive & restart</button>}</>}
 {board?.manager&&done===jobs.length&&<button disabled={busy} onClick={()=>void load({action:'next',round:board.round})}>Open next shift</button>}</div>
 {error&&<div className="bar" role="alert">{error}</div>}
 {!board&&!error&&<p className="bar">Loading branch work…</p>}
 {board&&view===0&&<>
 <div className="bar"><b>{mine.length} assigned to my role　·　{done}/{jobs.length} closed</b>
 <select aria-label="Department queue" value={filter} onChange={e=>{choose(e.target.value);pick('')}}>{Array.from(new Set(['Mine','All',filter,...jobs.map(j=>j.desk)])).map(x=><option key={x}>{x}</option>)}</select>
 <input type="search" placeholder="Way ID, desk, reference" value={search} onChange={e=>find(e.target.value)}/>Sync every 10s</div>
 <div className="grid21"><div className="card queue"><table><thead><tr><th>Way ID</th><th>Desk</th><th>Next action</th></tr></thead><tbody>
 {rows.map(j=><tr key={j.way} className={j===current?'active':''}><td><button onClick={()=>{pick(j.way);note('')}}>{j.way}</button></td><td>{j.desk}</td><td>{j.title||'Closed'}</td></tr>)}</tbody></table>
 {!rows.length&&<p>No matching work. Select All to follow other departments.</p>}</div>
 <div className="card"><strong role="status">{msg}</strong>
 {current&&<><div>{current.way}　/　{current.desk}</div><h2>{current.title||'Completed'}</h2>
 {current.source&&<div className="evidence">{current.source}</div>}<p>{current.guide}</p>
 {current.editable?<form key={current.way+':'+current.pos} autoComplete="off" onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);void load({action:'submit',way:current.way,pos:current.pos,values:[f.get('0'),f.get('1')]})}}>
 {current.fields.map(([label,opts],i)=><label key={i}>{label}{opts?<select required name={String(i)} defaultValue=""><option value="">ရွေးပါ</option>{opts.split(',').map(o=><option key={o}>{o}</option>)}</select>:<input required maxLength={60} name={String(i)}/>}</label>)}
 <button disabled={busy}>{busy?'Saving…':current.title+' →'}</button></form>:<p>{current.needsPeer?'Another reviewer must approve your draft. မိမိပြုစုထားသော စာရင်းကို အခြားသူတစ်ဦးက စစ်ဆေးရပါမည်။':'Read only · '+current.desk}</p>}</>}</div></div></>}
 {board&&view===1&&<div className="card">Latest 101 actions · Myanmar time · {board.manager?'Branch':'My actions'}<table><thead><tr>{['Time','Staff ID','Way','Desk','Outcome','Correction'].map(x=><th key={x}>{x}</th>)}</tr></thead><tbody>{board.history.map((e,i)=><tr key={i}><td>{new Date(e.stamp).toLocaleString('en-GB',{timeZone:'Asia/Yangon'})}</td><td>{e.actor}</td><td>{e.way}</td><td>{e.desk}</td><td>{e.ok?'Accepted':'Retry'}</td><td>{e.feedback}</td></tr>)}</tbody></table></div>}
 {board&&view===2&&<div className="card"><h2>{board.manager?'Branch':'My'} competency · All shifts</h2>
 <p>ပထမအကြိမ် မှန်ကန်မှုနှင့် ပြင်ဆင်ရသည့် အကြိမ်များကို သီးခြားဖော်ပြထားသည်။</p>
 <p>Excel ဖြင့် စာရင်းထုတ်ရန် သို့မဟုတ် Print ကိုနှိပ်ပြီး PDF အဖြစ် သိမ်းရန်။</p>
 First-pass rate = tasks correct on first submission ÷ tasks attempted. Incomplete attempts remain visible.
 <table><thead><tr>{['Staff','Skill','Attempted','Completed','Corrections','First pass','Completion','Coaching'].map(x=><th key={x}>{x}</th>)}</tr></thead><tbody>{board.scores.map((s,i)=><tr key={i}><td>{s.person}</td><td>{s.desk}</td><td>{s.tasks}</td><td>{s.completed}</td><td>{s.errors}</td><td>{Math.round(s.first_pass*100/s.tasks)}%</td><td>{Math.round(s.completed*100/s.tasks)}%</td><td>{s.completed<s.tasks?'Finish open work':s.errors?'Repeat with a supervisor':'No corrections'}</td></tr>)}</tbody></table>
 {!board.scores.length&&<p>No submissions yet.</p>}</div>}
 </dialog></>
}

function LegacyPractice({role}:{role:string}) {
  const [rows,setRows]=useState<any[]>([])
  const [busy,setBusy]=useState(false)
  const [message,setMessage]=useState('')
  const [way,setWay]=useState('')
  if (import.meta.env.VITE_SUPABASE_URL?.replace(/\/$/,'') !== 'https://hgijdyfwmvskchsruknp.supabase.co' || !['branch-manager','warehouse-staff','finance-user'].includes(role)) return null
  async function run(action:string,row?:any) {
    if(busy)return
    setBusy(true)
    setMessage('')
    try {
      const {data,error}=await supabase.rpc('be_uat_lab1220',{p_payload:{action,pickup_id:row?.job || way.trim().toUpperCase(),time:row?.time}})
      if(error)throw error
      if(action==='inbox'||action==='cash'){
        setRows(data.rows)
        setMessage(data.rows.length ? '' : 'Queue empty.')
      }else{
        setRows(old=>old.filter(item=>item.job!==row?.job))
        setMessage(data.action)
        setWay('')
      }
    }catch(e:any){setMessage(e.message||'Refresh and check the exercise ID.')}
    finally{setBusy(false)}
  }
  return <details style={{background:'#082638',color:'#fff',padding:14,borderRadius:12,margin:'12px 0'}}>
    <summary style={{cursor:'pointer'}}>Staff practice · {role==='branch-manager'?'Pickup photo review':role==='finance-user'?'Cash review':'Dispatch plan 03'}</summary>
    <p>LAB1220 · Synthetic records only. Never use customer images or real money.</p>
    {role==='warehouse-staff'?<><input aria-label="Way ID" placeholder="Scan training Way ID" style={{background:'white',color:'black'}} value={way} onChange={e=>setWay(e.target.value)}/>
      <button disabled={busy||!way.trim()} onClick={()=>run('dispatch')}>Dispatch practice parcel</button></>:
      <button disabled={busy} onClick={()=>run(role==='finance-user'?'cash':'inbox')}>Load my branch queue</button>}
    <p role="status">{message}</p>
    {rows.map(row=><article key={row.job} style={{padding:10,borderTop:'1px solid #486779'}}>
      <strong>{row.job}</strong>
      {row.image?<><p>{row.weight} kg</p><img alt="Practice parcel" style={{display:'block',maxWidth:'100%',maxHeight:320}} src={row.image}/>
        <button disabled={busy} onClick={()=>run('approve',row)}>Approve</button> · <button disabled={busy} onClick={()=>run('reject',row)}>Request new photo</button></>:
        <p>{row.title} · {row.amount} MMK · {row.status} · {row.evidence}</p>}
    </article>)}
  </details>
}