import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { ProfilePanel, ProfilePortrait } from "./PersonnelProfileCard";

type RecordSummary = { employee_code: string; full_name: string; position?: string; department?: string; portrait?: string };
type Personnel = Record<string, string | null>;
const api = supabase as unknown as {
  rpc(name: "be_personnel_directory_v1"): PromiseLike<{ data: RecordSummary[] | null; error: unknown }>;
  rpc(name: "be_personnel_record_v1", args: { p_employee_code: string }): PromiseLike<{
    data: { employee_code: string; personnel: Personnel } | null; error: unknown;
  }>;
};

export default function PersonnelRoster() {
  const [records, setRecords] = useState<RecordSummary[]>();
  const [rosterError, setRosterError] = useState(false);
  const [query, setQuery] = useState("");
  const [selection, setSelection] = useState<RecordSummary>();
  const [detail, setDetail] = useState<{ code: string; record: Personnel | null }>();
  useEffect(() => {
    let current = true;
    void Promise.resolve(api.rpc("be_personnel_directory_v1")).then(({ data, error }) => {
      if (!current) return;
      if (error || !Array.isArray(data)) setRosterError(true);
      else setRecords(data);
    }, () => { if (current) setRosterError(true); });
    return () => { current = false; };
  }, []);
  const selectedCode = selection?.employee_code;
  useEffect(() => {
    if (!selectedCode) return;
    let current = true;
    void Promise.resolve(api.rpc("be_personnel_record_v1", { p_employee_code: selectedCode })).then(({ data, error }) => {
      if (current) setDetail({ code: selectedCode, record: !error && data?.employee_code === selectedCode ? data.personnel : null });
    }, () => { if (current) setDetail({ code: selectedCode, record: null }); });
    return () => { current = false; };
  }, [selectedCode]);

  if (!records?.length) return <section className="be-workflow-section">
    <h2 className="be-workflow-subtitle">Personnel profiles</h2>
    <p role={rosterError ? "alert" : "status"} className="mt-2 text-sm text-slate-300">
      {rosterError ? "Personnel profiles could not be loaded." : records ? "No personnel profiles are available." : "Loading personnel profiles…"}
    </p>
  </section>;
  const search = query.trim().toLocaleLowerCase();
  const matches = records.filter(person => [person.full_name, person.position, person.department, person.employee_code]
    .some(value => value?.toLocaleLowerCase().includes(search)));
  const row = detail?.code === selectedCode ? detail?.record : undefined;

  return <section className="rounded-3xl border border-slate-200 bg-slate-50 p-4 text-slate-900 sm:p-6">
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div><h2 className="text-2xl font-bold text-[#10243d]">Personnel profiles</h2>
        <p className="text-sm text-slate-600">{matches.length} of {records.length} staff and rider profiles</p></div>
      <label className="flex flex-wrap items-center gap-2 text-sm font-semibold">Search
        <input type="search" value={query} onChange={event => setQuery(event.target.value)}
          placeholder="Name, employee ID, role, team" className="rounded-lg border border-slate-300 bg-white px-3 py-2" />
      </label>
    </div>
    <div className="grid grid-cols-1 gap-3 min-[375px]:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      {matches.map(person => <button type="button" key={person.employee_code}
        onClick={() => { setDetail(undefined); setSelection(person); }}
        className="min-w-0 rounded-xl border border-slate-200 bg-white p-2 text-left hover:border-blue-600 focus-visible:ring-2 focus-visible:ring-blue-600">
        <ProfilePortrait name={person.full_name} portrait={person.portrait} className="h-40" />
        <div className="p-2">
          <p className="font-bold">{person.full_name}</p>
          <p className="text-sm text-slate-600">{person.position}</p>
          <p className="mt-2 break-words text-xs font-semibold text-[#183a61]">{person.employee_code} · {person.department}</p>
        </div>
      </button>)}
    </div>
    {selection && <dialog ref={dialog => { if (dialog && !dialog.open) dialog.showModal(); }}
      onClose={() => { setSelection(undefined); setDetail(undefined); }} aria-labelledby="personnel-profile-name"
      style={{ width: "min(960px, calc(100% - 24px))" }}
      className="m-auto max-h-[92dvh] overflow-auto rounded-2xl bg-slate-50 p-0 text-slate-900 backdrop:bg-slate-950/70">
      <div className="sticky top-0 z-10 flex items-center justify-between gap-3 bg-[#10243d] p-4 text-white">
        <div><p className="text-sm font-semibold text-amber-200">{selection.employee_code}</p>
          <h3 id="personnel-profile-name" className="text-lg font-bold">{selection.full_name}</h3></div>
        <form method="dialog"><button type="submit" className="rounded-lg bg-white px-3 py-2 text-sm font-semibold text-[#183a61]">Close</button></form>
      </div>
      <div className="grid items-start gap-4 p-4 sm:grid-cols-[minmax(150px,25%)_minmax(0,1fr)]">
        <ProfilePortrait name={selection.full_name} portrait={selection.portrait} className="h-72" />
        <div className="grid min-w-0 gap-3">
          <ProfilePanel title="Employment" fields={[
            ["Employee ID", selection.employee_code], ["Name", selection.full_name], ["Position", selection.position],
            ["Department", selection.department], ["Serial number", row?.["Sr."]], ["Join date", row?.["Join Date"]],
          ]} />
          {row ? <>
            <ProfilePanel title="Personal details" fields={[
              ["Date of birth", row.birthDate], ["Father’s name", row.fatherName], ["Marital status", row.maritalStatus],
              ["Education", row.Education], ["Height", row.Height], ["Weight", row.Weight], ["NRC", row.NRC], ["Home address", row.address],
            ]} />
            <ProfilePanel title="Contact and emergency" fields={[
              ["Contact number", row.Contact], ["Emergency contact person", row["Contact Person Name"]],
              ["Emergency contact number", row["Emergency Contact"]],
            ]} />
            <ProfilePanel title="Workbook portrait record" fields={[
              ["Portrait type", row["Portrait Type"]], ["File name", row["File Name"]],
              ["Canvas UUID", row["Canvas UUID"]], ["Source portrait title", row["Source Portrait Title"]],
            ]} />
          </> : <p role="status" className="text-sm text-slate-700">{row === null ? "Personnel details are unavailable." : "Loading personnel details…"}</p>}
        </div>
      </div>
    </dialog>}
  </section>;
}
