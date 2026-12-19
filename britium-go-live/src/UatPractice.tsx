import {useState} from 'react'
import {supabase} from '@/lib/supabaseClient'

export default function UatPractice({role}:{role:string}) {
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