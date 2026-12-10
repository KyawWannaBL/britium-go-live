import type { ReactNode } from "react";

export function ProfilePanel({ title, fields }: {
  title: string;
  fields: readonly (readonly [string, ReactNode])[];
}) {
  return <section className="rounded-2xl border border-slate-200 bg-white p-4 text-slate-900 sm:p-5">
    <h3 className="mb-3 font-bold text-[#183a61]">{title}</h3>
    <dl className="grid gap-x-4 gap-y-3 sm:grid-cols-2">
      {fields.map(([label, value]) => <div key={label} className="min-w-0 border-t border-slate-100 pt-2">
        <dt className="text-sm text-slate-600">{label}</dt>
        <dd dir="auto" className="mt-1 break-words font-semibold">{value || "Not recorded"}</dd>
      </div>)}
    </dl>
  </section>;
}

export function ProfilePortrait({ name, portrait, className = "" }: {
  name: string;
  portrait?: string | null;
  className?: string;
}) {
  const initials = name.trim().split(/\s+/u).slice(0, 2).map(part => Array.from(part)[0]).join("").toUpperCase();
  const valid = typeof portrait === "string" && /^data:image\/webp;base64,[A-Za-z0-9+/]+={0,2}$/.test(portrait);
  return <div className={`relative grid shrink-0 place-items-center overflow-hidden rounded-xl bg-slate-100 text-2xl font-bold text-[#183a61] ${className}`}>
    {valid ? <img src={portrait} alt={`Portrait of ${name}`} loading="lazy" decoding="async" className="absolute inset-0 h-full w-full object-contain" /> : <span aria-hidden="true">{initials}</span>}
  </div>;
}
