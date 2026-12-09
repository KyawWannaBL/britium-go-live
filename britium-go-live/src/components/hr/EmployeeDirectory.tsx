import { useEffect, useMemo, useState } from "react";
import { FileUp, Pencil, Plus, Search, UserMinus } from "lucide-react";
import WorkAvatar from "./WorkAvatar";
import { readEmployeeDirectoryTemplate, type EmployeeTemplateProfile } from "@/lib/employeeDirectoryTemplate";
import { supabase } from "@/integrations/supabase/client";

export const PORTRAIT_TYPE = "EMPLOYEE_PORTRAIT";

type Employee = {
  id?: string; employee_id?: string; employee_code?: string; employee_name?: string; display_name?: string;
  full_name?: string; department?: string; position?: string; job_title?: string; designation?: string;
  role_label?: string; role_id?: string; branch_code?: string; status?: string;
};

type PortraitDocument = {
  employee_code?: string; document_type?: string; storage_path?: string; mime_type?: string;
  status?: string; created_at?: string; updated_at?: string;
};

type Props = {
  employees: Employee[]; portraits: PortraitDocument[]; loading: boolean; busy: boolean;
  onAdd: () => void; onEdit: (employee: Employee, template?: EmployeeTemplateProfile) => void; onDeactivate: (employee: Employee) => void;
};

const codeOf = (employee: Employee) => employee.employee_code || employee.employee_id || "";
const nameOf = (employee: Employee) => employee.display_name || employee.employee_name || employee.full_name || "Unnamed employee";
const titleOf = (employee: Employee) => employee.position || employee.job_title || employee.designation || employee.role_label || employee.role_id || "—";
const identityOf = (employee: Employee) => codeOf(employee) || employee.id || nameOf(employee);
const button = "inline-flex min-h-10 items-center gap-2 rounded-xl border px-3 py-2 text-sm font-semibold disabled:opacity-50";

export default function EmployeeDirectory({ employees, portraits, loading, busy, onAdd, onEdit, onDeactivate }: Props) {
  const [search, setSearch] = useState("");
  const [department, setDepartment] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [template, setTemplate] = useState<Map<string, EmployeeTemplateProfile>>();
  const [templateError, setTemplateError] = useState("");
  const [readingTemplate, setReadingTemplate] = useState(false);
  const [portrait, setPortrait] = useState<{path: string; url: string}>();
  const departments = useMemo(() => [...new Set(employees.map(employee => employee.department?.trim()).filter(Boolean))].sort(), [employees]);
  const selectedDepartment = departments.includes(department) ? department : "";
  const query = search.trim().toLocaleLowerCase();
  const matching = employees.filter(employee => {
    return (!selectedDepartment || employee.department?.trim() === selectedDepartment)
      && [nameOf(employee), titleOf(employee), employee.department, codeOf(employee), employee.branch_code, employee.status]
        .some(value => value?.toLocaleLowerCase().includes(query));
  });
  const selected = matching.find(employee => identityOf(employee) === selectedId) || matching[0];
  const portraitPaths = useMemo(() => {
    const newest = [...portraits].sort((a, b) =>
      (b.updated_at || b.created_at || "").localeCompare(a.updated_at || a.created_at || ""));
    const paths = new Map<string, string>();
    for (const record of newest) {
      const code = record.employee_code;
      const path = record.storage_path;
      if (record.document_type === PORTRAIT_TYPE && record.status?.toUpperCase() === "ACTIVE"
          && record.mime_type?.startsWith("image/") && code && path?.startsWith(code + "/") && !paths.has(code)) {
        paths.set(code, path);
      }
    }
    return paths;
  }, [portraits]);
  const path = selected && portraitPaths.get(codeOf(selected));
  const match = selected && template?.get(codeOf(selected).trim().toUpperCase());
  const templateMatches = new Set(employees.map(employee => codeOf(employee).trim().toUpperCase())
    .filter(code => template?.has(code))).size;

  async function loadTemplate(file?: File) {
    if (!file) return;
    setReadingTemplate(true);
    setTemplateError("");
    setTemplate(undefined);
    try {
      setTemplate(await readEmployeeDirectoryTemplate(file));
    } catch (error) {
      setTemplateError(error instanceof Error ? error.message : "Could not read the employee template.");
    } finally {
      setReadingTemplate(false);
    }
  }

  useEffect(() => {
    if (!path) return;
    let current = true;
    void supabase.storage.from("hr-documents").createSignedUrl(path, 120)
      .then(({ data }) => { if (current && data?.signedUrl) setPortrait({ path, url: data.signedUrl }); });
    return () => { current = false; };
  }, [path]);

  const withPortrait = employees.filter(employee => portraitPaths.has(codeOf(employee))).length;
  const stats = [
    ["Directory profiles", employees.length], ["Departments", departments.length],
    ["Portraits on file", withPortrait], ["Initials fallbacks", employees.length - withPortrait],
  ] as const;

  return (
    <section aria-labelledby="employee-directory-title" className="rounded-3xl border border-[#dce6f1] bg-[#f5f7fa] p-4 text-[#152238] sm:p-6">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div><h2 id="employee-directory-title" className="text-2xl font-bold tracking-tight text-[#0a1628] sm:text-3xl">Employee Directory</h2>
          <p className="mt-1 text-sm text-[#526279]">Find employees by name, position or department.</p></div>
        <div className="flex flex-wrap gap-2">
          <label className={`${button} cursor-pointer border-[#cbd7e4] bg-white text-[#234d72] focus-within:ring-2 focus-within:ring-[#31547b]`}>
            <FileUp size={16} aria-hidden="true" />{readingTemplate ? "Reading template…" : "Compare template ZIP"}
            <input type="file" accept=".zip,application/zip" disabled={readingTemplate || busy} className="sr-only"
              onChange={event => {
                const file = event.target.files?.[0];
                event.target.value = "";
                return loadTemplate(file);
              }} />
          </label>
          <button type="button" disabled={busy} onClick={onAdd} className={`${button} border-[#0a1628] bg-[#0a1628] text-white`}><Plus size={16} aria-hidden="true" />Add Employee</button>
        </div>
      </div>
      {(template || templateError) && <div role="status" className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#dce6f1] bg-white p-3 text-sm">
        <span>{templateError || `${templateMatches} of ${template?.size} template profiles match employee IDs. Select a matched employee to review the work details.`}</span>
        <button type="button" onClick={() => { setTemplate(undefined); setTemplateError(""); }} className="font-semibold text-[#31547b] underline">Clear template</button>
      </div>}
      <dl className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {stats.map(([label, value]) => <div key={label} className="rounded-xl border border-[#dce6f1] bg-white p-3">
          <dt className="text-xs font-semibold text-[#526279]">{label}</dt><dd className="mt-1 text-2xl font-bold">{value.toLocaleString()}</dd>
        </div>)}
      </dl>
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.65fr)_minmax(260px,1fr)]">
        <div className="overflow-hidden rounded-2xl border border-[#dce6f1] bg-white">
          <div className="flex flex-wrap items-center justify-between gap-3 p-4">
            <h3 className="font-semibold">Team directory <span className="text-xs font-normal text-[#526279]" aria-live="polite">{matching.length} shown</span></h3>
            <label className="relative min-w-0 flex-1 sm:max-w-64">
              <span className="sr-only">Search employees</span><Search size={16} className="pointer-events-none absolute left-3 top-3 text-[#526279]" aria-hidden="true" />
              <input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Search employees" className="h-10 w-full rounded-xl border border-[#cbd7e4] bg-[#f5f7fa] pl-9 pr-3 text-sm" />
            </label>
          </div>
          <div className="flex flex-wrap gap-2 border-y border-[#e4eaf2] px-4 py-3" aria-label="Departments">
            {["", ...departments].map(value => <button type="button" key={value} aria-pressed={selectedDepartment === value}
              onClick={() => setDepartment(value || "")} className={`rounded-full border px-3 py-1 text-xs font-semibold ${selectedDepartment === value ? "border-[#0a1628] bg-[#0a1628] text-white" : "border-[#d1ddeb] text-[#31547b] hover:bg-[#eef4fb]"}`}>
              {value || "All departments"}
            </button>)}
          </div>
          <div className="max-h-[32rem] overflow-auto">
            <table className="w-full min-w-[400px] text-left text-sm">
              <thead className="sticky top-0 bg-white text-xs text-[#526279]"><tr><th scope="col" className="px-4 py-3">Employee</th><th scope="col" className="px-3 py-3">Position</th><th scope="col" className="px-3 py-3">Department</th></tr></thead>
              <tbody>{matching.map(employee => <tr key={identityOf(employee)} className={`border-t border-[#e4eaf2] ${selected === employee ? "bg-[#eef4fb]" : "hover:bg-[#f5f7fa]"}`}>
                <td className="px-4 py-2"><button type="button" aria-pressed={selected === employee} onClick={() => setSelectedId(identityOf(employee))} className="flex min-h-11 items-center gap-2 text-left font-semibold text-[#0a1628]">
                  <WorkAvatar name={nameOf(employee)} /><span>{nameOf(employee)}<small className="block font-normal text-[#526279]">{codeOf(employee)}</small></span>
                </button></td>
                <td className="px-3 py-2">{titleOf(employee)}</td><td className="px-3 py-2">{employee.department || "—"}</td>
              </tr>)}</tbody>
            </table>
            {!matching.length && <p className="p-5 text-sm text-[#526279]">{loading ? "Loading employees…" : "No employees match these filters."}</p>}
          </div>
        </div>
        {selected && <aside aria-label="Selected employee profile" className="overflow-hidden rounded-2xl border border-[#dce6f1] bg-white">
          <header className="bg-gradient-to-br from-[#0a1628] to-[#183a61] p-5 text-white">
            <WorkAvatar name={nameOf(selected)} src={portrait?.path === path ? portrait?.url : undefined} className="mb-4 h-24 w-20 text-xl" />
            <h3 className="text-lg font-bold">{nameOf(selected)}</h3><p className="text-sm text-[#dae7fb]">{titleOf(selected)}</p>
          </header>
          <dl className="grid grid-cols-2 gap-3 p-4">
            {([["Employee ID", codeOf(selected)], ["Department", selected.department], ["Branch", selected.branch_code], ["Status", selected.status]] as const)
              .map(([label, value]) => <div key={label} className="min-w-0 rounded-xl bg-[#eef4fb] p-3"><dt className="text-xs text-[#526279]">{label}</dt><dd className="break-words text-sm font-semibold">{value || "—"}</dd></div>)}
          </dl>
          {match && <div className="mx-4 mb-4 rounded-xl border border-[#dce6f1] bg-[#f5f7fa] p-3">
            <h4 className="text-sm font-semibold">Template work details</h4>
            <p className="mt-1 break-words text-sm">{[match.name, match.position, match.department].filter(Boolean).join(" · ")}</p>
            <button type="button" disabled={busy} onClick={() => onEdit(selected, match)} className="mt-2 text-sm font-semibold text-[#31547b] underline disabled:opacity-50">Copy to employee editor</button>
          </div>}
          <div className="flex flex-wrap gap-2 px-4 pb-4">
            <button type="button" disabled={busy} onClick={() => onEdit(selected)} className={`${button} border-[#cbd7e4] text-[#234d72]`}><Pencil size={15} aria-hidden="true" />Edit</button>
            <button type="button" disabled={busy || selected.status?.toLowerCase() === "inactive"} onClick={() => onDeactivate(selected)} className={`${button} border-[#e8c4cc] text-[#9a2742]`}><UserMinus size={15} aria-hidden="true" />Deactivate</button>
          </div>
        </aside>}
      </div>
    </section>
  );
}
