import React, { useEffect, useState } from "react";
import { supabase as enterpriseSupabase } from "../integrations/supabase/client";
import { Route } from "lucide-react";
import RiderFieldPortalApp from "./RiderFieldPortalApp";
import RiderOperationalRoutePage from "./RiderOperationalRoutePage";

function WorkforcePage() {
  const [operationalRoute, setOperationalRoute] = useState(false);

  if (operationalRoute) {
    return (
      <div style={{ minHeight: "100vh", background: "#061524" }}>
        <button
          type="button"
          onClick={() => setOperationalRoute(false)}
          style={{
            position: "fixed",
            right: 16,
            top: 16,
            zIndex: 120,
            border: "1px solid #f6b84b",
            borderRadius: 12,
            background: "#f6b84b",
            color: "#061524",
            padding: "10px 14px",
            fontWeight: 900,
            cursor: "pointer",
          }}
        >
          Back to Rider Wall
        </button>
        <RiderOperationalRoutePage />
      </div>
    );
  }

  return (
    <div style={{ minHeight: "100vh", position: "relative" }}>
      <RiderFieldPortalApp />
      <button
        type="button"
        onClick={() => setOperationalRoute(true)}
        aria-label="Open active Wayplan route"
        style={{
          position: "fixed",
          right: 18,
          bottom: 76,
          zIndex: 120,
          display: "inline-flex",
          alignItems: "center",
          gap: 8,
          border: "1px solid #f6b84b",
          borderRadius: 999,
          background: "#f6b84b",
          color: "#061524",
          padding: "12px 16px",
          fontWeight: 900,
          boxShadow: "0 12px 32px rgba(0,0,0,.35)",
          cursor: "pointer",
        }}
      >
        <Route size={18} /> Active Wayplan Route
      </button>
    </div>
  );
}

const STEPS = [
 ["Pickup", "Accept assignment", "Review the demonstration pickup batch and accept it."],
 ["Pickup", "Arrive at merchant", "Confirm arrival before collecting or recording evidence."],
 ["Capture", "Capture sample parcels", "Generate a training Way ID for each of the two sample parcels."],
 ["Capture", "Check duplicate upload", "Retry a sample photo. It must not generate another training Way ID."],
 ["Pickup", "Complete pickup", "Confirm two parcels for warehouse handover."],
 ["Warehouse", "Receive by Way ID", "Enter each sample Way ID to practice inbound matching."],
 ["Dispatch", "Dispatch route", "Assign received sample parcels to a training route."],
 ["Delivery", "Accept delivery", "Accept the assigned sample route."],
 ["Delivery", "Start delivery", "Start the route before reporting an outcome."],
 ["Delivery", "Arrive at recipient", "Confirm arrival before marking proof or a failed attempt."],
 ["Delivery", "Record outcome", "Choose a successful delivery or a failed attempt."],
 ["COD", "Confirm collection", "Verify sample collection: 20,000 item price + 3,000 delivery charge = 23,000 MMK."],
 ["Finance", "Review settlement", "Compare expected and collected sample COD. Review only; no financial posting."],
] as const;
const TRAINING_IDS = ["TRAINING-001", "TRAINING-002"];
const initial = () => ({stage:0, ids: [] as string[], received: [] as string[], failed:false, duplicates:0, collection:0, log: [] as string[], message:""});
type Training = ReturnType<typeof initial>;
function advance(s: Training, action: string, value = ""): Training {
  if (action === "reset") return initial();
  if (s.stage >= STEPS.length) return s;
  const progress = (extra: Partial<Training> = {}) => ({...s, ...extra, stage:s.stage+1, log:[...s.log, STEPS[s.stage][1]], message:""});
  if (action === "scan" && s.stage === 5) {
    const id=value.trim().toUpperCase();
    if (!s.ids.includes(id)) return {...s,message:"Unknown training Way ID. Check the sample register."};
    if (s.received.includes(id)) return {...s,message:"Already received. Duplicate scan ignored."};
    const received=[...s.received,id];
    return received.length === s.ids.length ? progress({received}) : {...s,received,message:"Received "+id};
  }
  if (s.stage === 10 && action === "fail" && !s.failed) return {...s,failed:true,message:"Failed sample attempt recorded. No COD collected.",log:[...s.log,"Sample delivery failed"]};
  if (s.stage === 10 && action === "retry" && s.failed) return {...s,failed:false,stage:9,message:"Sample delivery rescheduled.",log:[...s.log,"Sample delivery rescheduled"]};
  if (s.failed) return s;
  if (s.stage === 11 && action === "collect") {
    if (value.trim()==="" || Number(value)!==23000) return {...s,message:"Collection must equal 23,000 MMK for this training example."};
    return progress({collection:23000});
  }
  if (action!=="advance" || [5,11].includes(s.stage)) return s;
  if (s.stage===2) return progress({ids:[...TRAINING_IDS]});
  if (s.stage===3) return progress({duplicates:s.duplicates+1});
  if (s.stage===12 && s.collection!==23000) return s;
  return progress();
}

function AdminTraining() {
  const [s, setS] = useState(initial);
  const [advanced,setAdvanced]=useState(true);
  const [scan, setScan] = useState("");
  const [cash, setCash] = useState("");
  const done = s.stage >= STEPS.length;
  const step = STEPS[s.stage];
  const act = (action:string,value="") => setS(previous=>advance(previous,action,value));
  const button = (label:string, onClick:()=>void, secondary=false) => <button type="button" className={secondary?"be-sa-secondary":"be-sa-primary"} onClick={onClick}>{label}</button>;
  return <main className="be-sa-main">
    <style>{`
      .be-sa-main{min-height:100vh;background:#061524;color:#eef8ff;font:15px system-ui,sans-serif;padding:24px 16px}
      .be-sa-main *{box-sizing:border-box}.be-sa-inner{max-width:1120px;margin:auto}
      .be-sa-header{display:flex;justify-content:space-between;gap:20px;align-items:flex-start;flex-wrap:wrap}
      .be-sa-main h1{font-size:30px;margin:8px 0}.be-sa-main h2{font-size:23px;margin:8px 0}.be-sa-main h3{font-size:16px;margin:0 0 12px}
      .be-sa-main p{line-height:1.55;color:#acc8d9;margin:8px 0}
      .be-sa-check{color:#34d399;font-weight:800;font-size:13px;letter-spacing:.06em}
      .be-sa-notice{border-left:4px solid #f6b84b;background:#182a3b;border-radius:8px;padding:14px 16px;margin:18px 0;color:#f6b84b}
      .be-sa-grid{display:grid;grid-template-columns:minmax(260px,.85fr) minmax(0,1.3fr);gap:16px}
      .be-sa-panel{background:#0b2236;border:1px solid #254763;border-radius:16px;padding:18px;min-width:0}
      .be-sa-step{border-bottom:1px solid #254763;display:flex;gap:10px;align-items:center;min-height:40px;padding:8px 0;color:#a3bed0}
      .be-sa-step:last-child{border-bottom:0}.be-sa-active{color:#f6b84b;font-weight:700}.be-sa-done{color:#34d399}
      .be-sa-primary,.be-sa-secondary{display:inline-flex;align-items:center;justify-content:center;border-radius:10px;padding:12px 16px;font:700 14px system-ui;text-decoration:none;cursor:pointer;border:1px solid #f6b84b;background:#f6b84b;color:#061524;min-height:44px}
      .be-sa-secondary{border-color:#355771;background:#142f46;color:#eef8ff}
      .be-sa-controls{display:flex;flex-wrap:wrap;gap:10px;margin-top:16px}
      .be-sa-main input{border:1px solid #355771;border-radius:9px;background:#061524;color:#fff;font:15px system-ui;padding:12px;max-width:100%;width:100%;margin:8px 0}
      .be-sa-register{width:100%;border-collapse:collapse;table-layout:fixed}.be-sa-register th,.be-sa-register td{text-align:left;padding:10px 3px;overflow-wrap:anywhere;border-bottom:1px solid #254763}
      .be-sa-register th{color:#9cc2d9;font-weight:600}.be-sa-stack{display:grid;gap:16px;align-content:start}
      @media(max-width:760px){.be-sa-grid{grid-template-columns:1fr}.be-sa-main h1{font-size:25px}.be-sa-panel{padding:14px}}
    `}</style>
    <div className="be-sa-inner">
      <header className="be-sa-header"><div><span className="be-sa-check">VERIFIED SUPER ADMIN</span><h1>Mobile Sandbox: workflow training</h1><p>Practice parcel handovers and exception handling with sample records.</p></div><a className="be-sa-secondary" href="#/dashboard">Back to Enterprise</a></header>
      <div className="be-sa-notice"><strong>Training simulation only</strong><p>No production parcels, photos, assignments, or finance records are changed. Live workforce functions still require an active rider, driver or helper account. This simulation does not test live backend posting.</p></div>
      <div className="be-sa-controls" style={{marginBottom:12}}>
        {button("Provider & Finance • လက်တွေ့",()=>setAdvanced(true),!advanced)}
        {button("Pickup & delivery • 13 steps",()=>setAdvanced(false),advanced)}
        <a href="/operations-practice.html" target="_blank" rel="noopener noreferrer" className="be-sa-secondary">Full screen ↗</a>
      </div>
      <iframe hidden={!advanced} sandbox="allow-scripts" title="Provider and settlement practice" src="/operations-practice.html" style={{width:"100%",height:"min(78vh,890px)",border:0}} />
      <div className="be-sa-grid" style={advanced?{display:"none"}:undefined}>
        <section className="be-sa-panel"><h3>Training workflow</h3><p>{Math.min(s.stage,STEPS.length)} of {STEPS.length} steps completed</p><progress value={s.stage} max={STEPS.length} style={{width:"100%",accentColor:"#34d399"}}/>
          {STEPS.map((item,i)=><div key={i} className={"be-sa-step "+(i<s.stage?"be-sa-done":i===s.stage?"be-sa-active":"")}><span>{i<s.stage?"✓":i+1}</span><span>{item[0]} · {item[1]}</span></div>)}
        </section>
        <div className="be-sa-stack">
          <section className="be-sa-panel" aria-live="polite">
          {done?<><span className="be-sa-check">TRAINING COMPLETE</span><h2>Sample settlement reviewed</h2><p>Verified training collection: {s.collection.toLocaleString("en-US")} MMK. No live posting occurred.</p></>:<>
            <span className="be-sa-check">{step[0].toUpperCase()} / STEP {s.stage+1}</span><h2>{step[1]}</h2><p>{step[2]}</p>
            {s.stage===2&&<p>Sample A and Sample B use fictitious capture evidence. Do not enter customer information.</p>}
            {s.stage===5?<><label htmlFor="training-scan">Training Way ID</label><input id="training-scan" value={scan} placeholder="TRAINING-001" onChange={e=>setScan(e.target.value)} onKeyDown={e=>{if(e.key==="Enter"){act("scan",scan);setScan("");}}}/>{button("Receive sample",()=>{act("scan",scan);setScan("");})}</>:
            s.stage===11?<><label htmlFor="training-cash">Actual sample collection (MMK)</label><input id="training-cash" type="number" min="0" value={cash} onChange={e=>setCash(e.target.value)}/>{button("Verify collection",()=>act("collect",cash))}</>:
            <div className="be-sa-controls">{s.failed?button("Reschedule sample delivery",()=>act("retry")):<>{button(s.stage===3?"Retry sample photo":s.stage===10?"Mark delivered":s.stage===12?"Complete sample review":"Confirm "+step[1].toLowerCase(),()=>act("advance"))}{s.stage===10&&button("Record failed attempt",()=>act("fail"),true)}</>}</div>}
            {s.message&&<p role="status" style={{color:"#f6b84b"}}>{s.message}</p>}
          </>}
          </section>
          <section className="be-sa-panel"><h3>Sample parcel register</h3><table className="be-sa-register"><thead><tr><th>Training Way ID</th><th>Warehouse</th></tr></thead><tbody>{s.ids.map(id=><tr key={id}><td>{id}</td><td>{s.received.includes(id)?"Received":"Awaiting receipt"}</td></tr>)}</tbody></table>
            <p>Unique parcels: {s.ids.length} · Duplicate retries: {s.duplicates}</p>
          </section>
          <section className="be-sa-panel"><h3>Training event log</h3>{s.log.length?<ol>{s.log.map((entry,i)=><li key={i}>{entry}</li>)}</ol>:<p>No sample activity yet.</p>}{button("Reset demonstration",()=>{act("reset");setScan("");setCash("");},true)}</section>
        </div>
      </div>
      <section className="be-sa-panel" style={{marginTop:18}}>
        <h3>Enterprise • Live workspaces</h3><p>အစစ်အမှန် လုပ်ငန်းမှတ်တမ်းများ • Open only for authorized work. Practice data stays here.</p>
        <div className="be-sa-controls"><a className="be-sa-secondary" href="#/provider-custody">Provider handover</a>
        <a className="be-sa-secondary" href="#/cs-third-party">CS outcomes</a>
        <a className="be-sa-secondary" href="#/finance?tab=third-party">Finance settlement</a></div>
      </section>
    </div>
  </main>;
}
function EnterpriseAccess({children}:{children:React.ReactNode}) {
 const [access,setAccess]=useState<"checking"|"admin"|"field"|"error">("checking");
 const [revision,setRevision]=useState(0);
 useEffect(()=>{
  let observed:string|null=null;
  const {data:{subscription}}=enterpriseSupabase.auth.onAuthStateChange((event,session)=>{
    const next=session?.user?.id??null, changed=next!==observed;observed=next;
    if(event==="SIGNED_OUT"||event==="USER_UPDATED"||(event==="SIGNED_IN"&&changed)){setAccess("checking");setRevision(n=>n+1);}
  });
  return ()=>subscription.unsubscribe();
 },[]);
 useEffect(()=>{
  let cancelled=false;
  const finish=(result:"admin"|"field"|"error")=>{if(!cancelled)setAccess(result);};
  async function verify(){
   try{
    const {data,error}=await enterpriseSupabase.auth.getSession();
    if(error)return finish("error");
    if(!data.session)return finish("field");
    const verified=await enterpriseSupabase.auth.getUser();
    if(verified.error||!verified.data.user?.id)return finish("error");
    const role=await enterpriseSupabase.rpc("is_superadmin");
    if(role.error)return finish("error");
    finish(role.data===true?"admin":"field");
   }catch{return finish("error");}
  }
  void verify();return()=>{cancelled=true;};
 },[revision]);
 if(access==="admin")return <AdminTraining/>;
 if(access==="field")return <>{children}</>;
 return <main style={{minHeight:"100vh",background:"#061524",color:"#eef8ff",display:"grid",placeItems:"center",padding:20,fontFamily:"system-ui"}}><section style={{maxWidth:520,border:"1px solid #355771",padding:22,borderRadius:16,background:"#0b2236"}}><h2>{access==="checking"?"Checking Enterprise access…":"Could not verify Enterprise access"}</h2><p>{access==="checking"?"Checking the signed-in account and its server-assigned role.":"No field identity has been assumed. Return to Enterprise, sign in again, or retry."}</p>{access==="error"&&<><button onClick={()=>{setAccess("checking");setRevision(n=>n+1);}}>Retry access check</button> <a style={{color:"#f6b84b"}} href="#/dashboard">Back to Enterprise</a></>}</section></main>;
}

export default function RiderAppPage(){return <EnterpriseAccess><WorkforcePage/></EnterpriseAccess>;}
