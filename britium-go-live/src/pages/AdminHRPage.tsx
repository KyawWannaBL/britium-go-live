// @ts-nocheck
import WorkspaceSections from "@/components/WorkspaceSections";
import { useEffect, useRef, useState } from "react";
import { Download, FileText, RefreshCw, UploadCloud, X } from "lucide-react";
import AccountAccessPanel from "@/components/accounts/AccountAccessPanel";
import EmployeeDirectory, { PORTRAIT_TYPE } from "@/components/hr/EmployeeDirectory";
import PersonnelRoster from "@/components/hr/PersonnelRoster";
import { useAuth } from "@/contexts/AuthContext";
import HrReportExportPanel from "@/components/hr/HrReportExportPanel";
import { supabase } from "@/integrations/supabase/client";

const DOC_TYPES=[
  [PORTRAIT_TYPE,"Employee Portrait"],
  ["EMPLOYMENT_CONTRACT","Employment Contract / အလုပ်ခန့်စာချုပ်"],
  ["NRC_ID","NRC / ID / မှတ်ပုံတင်"],
  ["NDA","NDA / လျှို့ဝှက်ချက်ထိန်းသိမ်းရေးစာချုပ်"],
  ["AGREEMENT","Agreement / သဘောတူစာချုပ်"],
  ["HR_POLICY","HR Rule / Policy / HR စည်းမျဉ်း"],
  ["WARNING","Warning / Disciplinary / သတိပေးစာ"],
  ["TRAINING","Training / Certificate / သင်တန်းမှတ်တမ်း"],
  ["PAYROLL","Payroll / Compensation Document"],
  ["LICENSE","License / Professional Credential"],
  ["OTHER","Other / အခြား"]
];

export default function AdminHRPage(){
  const { user } = useAuth();
  const [employees,setEmployees]=useState<any[]>([]);
  const [summary,setSummary]=useState<any>({});
  const [docs,setDocs]=useState<any[]>([]);
  const [loading,setLoading]=useState(false);
  const [message,setMessage]=useState("");
  const [portraitDocs,setPortraitDocs]=useState<any[]>([]);
  const [docSearch,setDocSearch]=useState("");
  const [file,setFile]=useState<File|null>(null);
  const [form,setForm]=useState({employee_code:"",document_type:"EMPLOYMENT_CONTRACT",title:"",effective_date:"",expiry_date:"",notes:""});
  const [employeeEdit,setEmployeeEdit]=useState<any>(null);
  const [employeeBusy,setEmployeeBusy]=useState(false);
  const employeeMutationBusy=useRef(false);

  async function load(preserveMessage=false){
    setLoading(true);if(!preserveMessage)setMessage("");
    const docQuery=docSearch.trim()||null;
    const [hr,dr,pr]=await Promise.all([
      (supabase as any).rpc("be_hr_dashboard"),
      (supabase as any).rpc("be_hr_document_snapshot_v1",{p_search:docQuery,p_limit:1000}),
      (supabase as any).rpc("be_hr_document_snapshot_v1",{p_search:PORTRAIT_TYPE,p_limit:1000})
    ]);
    if(hr.error||hr.data?.ok===false)setMessage(m=>(preserveMessage&&m?m+" Refresh failed: ":"")+(hr.error?.message||hr.data?.message||hr.data?.code||"Employee list unavailable."));
    else {setEmployees(Array.isArray(hr.data?.employees)?hr.data.employees:Array.isArray(hr.data?.rows)?hr.data.rows:[]);setSummary(hr.data?.summary||{});}
    if(dr.error||dr.data?.ok===false)setMessage((m:string)=>m||dr.error?.message||dr.data?.code||"HR documents unavailable.");
    else setDocs(Array.isArray(dr.data?.rows)?dr.data.rows:[]);
    if(!pr.error&&pr.data?.ok!==false){
      const rows=Array.isArray(pr.data?.rows)?pr.data.rows:[];
      setPortraitDocs(rows.filter(row=>row.document_type===PORTRAIT_TYPE));
    }
    setLoading(false);
  }
  useEffect(()=>{void load()},[]);

  async function upload(){
    if(!file||!form.title.trim())return setMessage("Document title and file are required.");
    if(form.document_type.trim().toUpperCase()===PORTRAIT_TYPE){
      if(!employees.some(employee=>(employee.employee_code||employee.employee_id)===form.employee_code))return setMessage("Select an employee for this portrait.");
      if(!["image/jpeg","image/png","image/webp"].includes(file.type))return setMessage("Choose a JPEG, PNG, or WebP portrait.");
    }
    setLoading(true);setMessage("");
    const safe=file.name.replace(/[^A-Za-z0-9._-]+/g,"_");
    const path=(form.employee_code||"CORPORATE")+"/"+new Date().toISOString().slice(0,10)+"/"+crypto.randomUUID()+"-"+safe;
    const up=await supabase.storage.from("hr-documents").upload(path,file,{upsert:false,contentType:file.type||undefined});
    if(up.error){setMessage(up.error.message);setLoading(false);return;}
    const {data,error}=await (supabase as any).rpc("be_hr_document_register_upsert_v1",{p_payload:{
      ...form,storage_path:path,file_name:file.name,mime_type:file.type||null,status:"ACTIVE"
    }});
    if(error||data?.ok===false){setMessage(error?.message||data?.code||"Document registration failed.");setLoading(false);return;}
    setMessage("HR document uploaded securely and registered in Supabase.");
    setFile(null);setForm({...form,title:"",notes:""});await load(true);
  }

  async function saveEmployee(){
    if(!employeeEdit||employeeMutationBusy.current)return;
    const code=String(employeeEdit.employee_code||employeeEdit.employee_id||"").trim();
    const name=String(employeeEdit.employee_name||employeeEdit.display_name||"").trim();
    if(!code||!name)return setMessage("Employee code and name are required.");
    const status=String(employeeEdit.status||"active").trim().toLowerCase();
    if(!["active","inactive","suspended"].includes(status))return setMessage("Status must be ACTIVE, INACTIVE or SUSPENDED.");
    const record={...employeeEdit,employee_id:employeeEdit.employee_id||code,employee_code:code,
      employee_name:name,designation:String(employeeEdit.designation||"").trim(),display_name:String(employeeEdit.display_name||name).trim(),
      full_name:String(employeeEdit.display_name||name).trim(),phone_e164:String(employeeEdit.phone_primary||"").trim(),
      email:String(employeeEdit.email||"").trim().toLowerCase(),status,is_active:status==="active",record_action:employeeEdit._existing?(employeeEdit.record_source==="employee_master_dynamic"?"UPSERT":"UPDATE"):"CREATE"};
    delete record._existing;
    employeeMutationBusy.current=true;setEmployeeBusy(true);setMessage("");
    try{
      const {data:{user},error:authError}=await supabase.auth.getUser();
      if(authError||!user)throw new Error(authError?.message||"Please sign in again.");
      const {data,error}=await (supabase as any).rpc("be_hr_employee_save_audited",{p_record:record,p_actor_email:user.email});
      if(error||!data||data.ok!==true)throw new Error(error?.message||data?.message||data?.code||"Employee save failed.");
      setMessage("Employee "+code+" saved with audit trail.");setEmployeeEdit(null);await load(true);
    }catch(error:any){setMessage(error?.message||"Employee save failed.");}
    finally{employeeMutationBusy.current=false;setEmployeeBusy(false);}
  }

  async function deleteEmployee(row:any){
    if(employeeMutationBusy.current)return;
    const id=String(row.employee_id||row.id||row.employee_code||"").trim();
    if(!id)return setMessage("Employee ID is missing.");
    if(!window.confirm("Deactivate employee "+id+"? History and documents are retained. Edit and set ACTIVE to restore."))return;
    employeeMutationBusy.current=true;setEmployeeBusy(true);setMessage("");
    try{
      const {data:{user},error:authError}=await supabase.auth.getUser();
      if(authError||!user)throw new Error(authError?.message||"Please sign in again.");
      const {data,error}=await (supabase as any).rpc("be_hr_employee_delete_audited",{p_employee_id:id,p_actor_email:user.email});
      if(error||!data||data.ok!==true)throw new Error(error?.message||data?.message||data?.code||"Employee deactivation failed.");
      if(!data.deleted_rows)throw new Error("Employee not found. Refresh and try again.");
      setMessage("Employee "+id+" deactivated with audit trail. History retained.");await load(true);
    }catch(error:any){setMessage(error?.message||"Employee deactivation failed.");}
    finally{employeeMutationBusy.current=false;setEmployeeBusy(false);}
  }

  async function downloadDoc(row:any){
    const {data,error}=await supabase.storage.from("hr-documents").createSignedUrl(row.storage_path,120);
    if(error||!data?.signedUrl)return setMessage(error?.message||"Could not create secure download link.");
    window.open(data.signedUrl,"_blank","noopener,noreferrer");
  }

  return <div className="be-operations-page space-y-4 text-[#eef8ff]">
    <header className="rounded-xl border border-[#1a3a5c] bg-[#0b2236] p-4">
      <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between"><div><h1 className="be-workflow-title">Admin / HR Control Center</h1><p className="mt-1 text-sm text-[#a8c3d6]">Employee records, personnel roster and HR documents.</p></div><button onClick={()=>void load()} className="flex h-11 items-center gap-2 rounded-xl border border-[#1a3a5c] bg-[#061524] px-4 font-black"><RefreshCw size={16} className={loading?"animate-spin":""}/>Refresh</button></div>
      {message&&<div role="status" className="mt-3 rounded-xl border border-[#1a3a5c] bg-[#061524] p-3 text-sm font-bold text-[#f6b84b]">{message}</div>}
    </header>
    <WorkspaceSections label="Admin and HR sections" sections={[
      ["hr-employee-directory", "Employee directory"],
      ...(user?.id ? [["hr-personnel-roster", "Personnel roster"]] : []),
      ["hr-document-register", "Document register"],
      ["hr-document-upload", "Upload document"],
      ["hr-reports", "Reports & exports"],
    ]} />

    <section className="be-dashboard-metrics" aria-label="HR snapshot">
      {[["Employees",summary.total_employees||employees.length],["Active",summary.active_employees||0],["Departments",summary.departments||0],["Branches",summary.branches||0],["Field Team",(summary.riders||0)+(summary.drivers||0)+(summary.helpers||0)],["HR Documents",docs.length]].map(([l,v])=><div key={l} className="rounded-2xl border border-[#1a3a5c] bg-[#0b2236] p-4"><div className="text-[10px] font-black uppercase text-[#8fb2c9]">{l}</div><div className="mt-2 text-xl font-black text-[#f6b84b]">{Number(v||0).toLocaleString()}</div></div>)}
    </section>

    <section id="hr-employee-directory" tabIndex={-1} className="be-operations-target">
    <EmployeeDirectory employees={employees} portraits={portraitDocs} loading={loading} busy={employeeBusy}
      onAdd={()=>setEmployeeEdit({employee_code:"",employee_name:"",display_name:"",department:"Operations",role_id:"",branch_code:"YGN",email:"",phone_primary:"",status:"active"})}
      onEdit={(employee,template)=>setEmployeeEdit({...employee,
        ...(template?{employee_name:template.name,display_name:template.name,
          designation:template.position||employee.designation,department:template.department||employee.department}:{}),
        _existing:true})} onDeactivate={employee=>void deleteEmployee(employee)} />
    </section>

    {user?.id && <section id="hr-personnel-roster" tabIndex={-1} className="be-operations-target"><PersonnelRoster key={user.id} /></section>}

    <section className="be-operations-grid grid items-start gap-4 xl:grid-cols-[minmax(0,.9fr)_minmax(0,1.1fr)]">
      <div id="hr-document-upload" tabIndex={-1} className="be-operations-target rounded-xl border border-[#1a3a5c] bg-[#0b2236] p-5">
        <div className="flex items-center gap-2"><UploadCloud size={18} className="text-[#38bdf8]"/><h2 className="font-black">Collect / Upload HR Document</h2></div>
        <p className="mt-1 text-xs text-[#8fb2c9]">Corporate policies may be stored without an employee code. Select an employee code for employee-specific records. Choose Employee Portrait to show an approved photo in the directory.</p>
        <div className="mt-4 grid gap-3 md:grid-cols-2">
          <label className="text-xs font-bold text-[#9cc2d9]"><span className="mb-1 block">Employee</span><input list="hr-employee-options" value={form.employee_code} onChange={e=>setForm({...form,employee_code:e.target.value})} placeholder="Type employee code/name or select..." className="h-11 w-full rounded-xl border border-[#1a3a5c] bg-[#061524] px-3"/><datalist id="hr-employee-options"><option value="">Corporate / All Staff</option>{employees.map((e:any)=><option key={e.employee_code||e.employee_id} value={e.employee_code||e.employee_id}>{e.display_name||e.employee_name||e.full_name}</option>)}</datalist></label>
          <label className="text-xs font-bold text-[#9cc2d9]"><span className="mb-1 block">Document Type</span><input list="hr-doc-types" value={form.document_type} onChange={e=>setForm({...form,document_type:e.target.value})} placeholder="Type manually or select..." className="h-11 w-full rounded-xl border border-[#1a3a5c] bg-[#061524] px-3"/><datalist id="hr-doc-types">{DOC_TYPES.map(([v,l])=><option key={v} value={v}>{l}</option>)}</datalist></label>
          <label className="md:col-span-2 text-xs font-bold text-[#9cc2d9]"><span className="mb-1 block">Title / Document Name</span><input value={form.title} onChange={e=>setForm({...form,title:e.target.value})} className="h-11 w-full rounded-xl border border-[#1a3a5c] bg-[#061524] px-3" placeholder="e.g. Employment Contract 2026 / HR Leave Policy"/></label>
          <label className="text-xs font-bold text-[#9cc2d9]"><span className="mb-1 block">Effective Date</span><input type="date" value={form.effective_date} onChange={e=>setForm({...form,effective_date:e.target.value})} className="h-11 w-full rounded-xl border border-[#1a3a5c] bg-[#061524] px-3"/></label>
          <label className="text-xs font-bold text-[#9cc2d9]"><span className="mb-1 block">Expiry Date</span><input type="date" value={form.expiry_date} onChange={e=>setForm({...form,expiry_date:e.target.value})} className="h-11 w-full rounded-xl border border-[#1a3a5c] bg-[#061524] px-3"/></label>
          <label className="md:col-span-2 text-xs font-bold text-[#9cc2d9]"><span className="mb-1 block">Notes</span><textarea value={form.notes} onChange={e=>setForm({...form,notes:e.target.value})} className="min-h-[90px] w-full rounded-xl border border-[#1a3a5c] bg-[#061524] p-3"/></label>
          <label className="md:col-span-2 text-xs font-bold text-[#9cc2d9]"><span className="mb-1 block">Evidence / Contract File</span><input type="file" accept={form.document_type===PORTRAIT_TYPE?"image/jpeg,image/png,image/webp":".pdf,.docx,image/*"} onChange={e=>setFile(e.target.files?.[0]||null)} className="w-full rounded-xl border border-[#1a3a5c] bg-[#061524] p-3"/></label>
        </div>
        <button onClick={()=>void upload()} disabled={loading||!file||!form.title.trim()} className="mt-4 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#f6b84b] font-black text-[#061524] disabled:opacity-50"><UploadCloud size={16}/>Upload + Register in HR Vault</button>
      </div>

      <div id="hr-document-register" tabIndex={-1} className="be-operations-target rounded-xl border border-[#1a3a5c] bg-[#0b2236] p-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between"><div className="flex items-center gap-2"><FileText size={18} className="text-[#38bdf8]"/><h2 className="font-black">HR Document Register</h2></div><form className="flex min-w-0 flex-wrap gap-2" onSubmit={event=>{event.preventDefault();void load();}}><input type="search" aria-label="Search HR documents" value={docSearch} onChange={e=>setDocSearch(e.target.value)} placeholder="Search documents..." className="h-10 min-w-0 flex-1 rounded-xl border border-[#1a3a5c] bg-[#061524] px-3"/><button type="submit" className="h-10 rounded-xl border border-[#1a3a5c] px-4 font-black">Search</button></form></div>
        <div className="mt-4 max-h-[630px] space-y-2 overflow-auto">{docs.map((d:any)=><div key={d.id} className="rounded-2xl border border-[#1a3a5c] bg-[#061524] p-4"><div className="flex items-start justify-between gap-3"><div><div className="text-xs font-black text-[#38bdf8]">{d.document_type}</div><div className="mt-1 font-black">{d.title}</div><div className="mt-1 text-xs text-[#8fb2c9]">{d.employee_code||"CORPORATE"} · {d.file_name}</div></div><button onClick={()=>void downloadDoc(d)} className="flex h-9 items-center gap-1 rounded-lg border border-[#1a3a5c] px-3 text-xs font-black"><Download size={14}/>Open</button></div><div className="mt-2 flex flex-wrap gap-3 text-[11px] text-[#6f91aa]"><span>Effective: {d.effective_date||"-"}</span><span>Expiry: {d.expiry_date||"-"}</span><span>Status: {d.status}</span></div></div>)}{!docs.length&&<div className="p-10 text-center text-[#6f91aa]">No HR documents registered yet.</div>}</div>
      </div>
    </section>

    <section id="hr-reports" tabIndex={-1} className="be-operations-target"><HrReportExportPanel employees={employees} documents={docs}/></section>

    {employeeEdit&&<div className="fixed inset-0 z-[220] flex items-center justify-center bg-black/70 p-4"><div role="dialog" aria-modal="true" aria-label={employeeEdit._existing ? "Edit employee" : "New employee"} className="max-h-[90vh] w-full max-w-3xl overflow-auto rounded-3xl border border-[#1a3a5c] bg-[#0b2236] p-5"><div className="flex items-center justify-between"><div><div className="text-[10px] font-black uppercase tracking-[.2em] text-[#f6b84b]">{employeeEdit._existing?"EDIT EMPLOYEE":"NEW EMPLOYEE"}</div><h3 className="mt-1 text-xl font-black">{employeeEdit.display_name||employeeEdit.employee_name||employeeEdit.full_name||employeeEdit.employee_code||employeeEdit.employee_id}</h3></div><button type="button" aria-label="Close employee editor" disabled={employeeBusy} onClick={()=>setEmployeeEdit(null)}><X size={20}/></button></div><p className="mt-2 text-xs text-[#8fb2c9]">Employee codes stay fixed to preserve history. Set status to ACTIVE to restore a deactivated employee.</p><div className="mt-5 grid gap-3 md:grid-cols-2">{[
      ["employee_code","Employee Code"],["employee_name","Employee Name"],["display_name","Display Name"],["department","Department"],["designation","Position"],["role_id","Role"],["branch_code","Branch"],["email","Email"],["phone_primary","Phone"],["status","Status"]
    ].map(([k,l])=><label key={k} className="text-xs font-bold text-[#9cc2d9]"><span className="mb-1 block">{l}</span><input disabled={employeeBusy||(k==="employee_code"&&!!employeeEdit._existing)} value={employeeEdit[k]??""} onChange={e=>setEmployeeEdit({...employeeEdit,[k]:e.target.value})} className="h-11 w-full rounded-xl border border-[#1a3a5c] bg-[#061524] px-3 text-white"/></label>)}</div>{employeeEdit._existing&&<div className="mt-5"><AccountAccessPanel key={employeeEdit.employee_id||employeeEdit.employee_code} employeeCode={employeeEdit.employee_id||employeeEdit.employee_code} name={employeeEdit.display_name||employeeEdit.employee_name} email={employeeEdit.email} phone={employeeEdit.phone_primary}/></div>}<div className="mt-5 flex justify-end gap-2"><button disabled={employeeBusy} onClick={()=>setEmployeeEdit(null)} className="h-11 rounded-xl border border-[#1a3a5c] px-5 font-black">Cancel</button><button onClick={()=>void saveEmployee()} disabled={employeeBusy} className="h-11 rounded-xl bg-[#f6b84b] px-6 font-black text-[#061524] disabled:opacity-50">{employeeBusy?"Saving...":"Save Employee"}</button></div></div></div>}
  </div>;
}
