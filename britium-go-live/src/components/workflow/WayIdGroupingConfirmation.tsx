import { useEffect, useRef } from "react";

type Props = {
  open: boolean;
  busy?: boolean;
  eligibleCount: number;
  protectedCount?: number;
  groups?: { merchant_code:string; count:number }[];
  onChoose: (choice: "ARRANGE" | "KEEP") => void;
  onCancel: () => void;
};

/**
 * Presentation component for the final, authoritative server-side preflight.
 * Callers must not show success until the server confirms an atomic commit.
 * Only shown after the server has calculated the authorized date-wide group.
 */
export default function WayIdGroupingConfirmation({
  open, busy = false, eligibleCount, protectedCount, groups, onChoose, onCancel,
}: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="wayid-group-title"
      aria-describedby="wayid-group-description"
      onCancel={(event) => { event.preventDefault(); if (!busy) onCancel(); }}
      className="w-[min(95vw,560px)] rounded-xl border border-slate-600 bg-slate-900 p-5 text-slate-100 backdrop:bg-black/60"
    >
      <h2 id="wayid-group-title" className="text-xl font-bold">Arrange Way IDs by Merchant?</h2>
      <p id="wayid-group-description" className="mt-2 text-sm text-slate-200">
        Waybill မထုတ်မီ သက်ဆိုင်ရာ Merchant အလိုက် Way ID နံပါတ်များကို အစဉ်လိုက် ပြန်လည်စီစဉ်လိုပါသလား။
      </p>
      <p className="mt-3 text-sm">Pending registrations: {eligibleCount}{protectedCount === undefined ? '' : ' · Protected (unchanged): ' + protectedCount}</p>
      {groups?.length?<ul className="mt-2 max-h-28 overflow-y-auto rounded border border-slate-600 p-2 text-sm">{groups.map(g=><li key={g.merchant_code}>{g.merchant_code}: {g.count}</li>)}</ul>:null}
      <p className="mt-2 text-sm text-amber-200">Already issued, scanned, or financially linked Ways remain unchanged. If the server cannot safely regroup, generation must stop rather than silently use a different sequence.</p>
      <div className="mt-5 flex flex-wrap justify-end gap-2">
        <button type="button" disabled={busy} onClick={onCancel} className="rounded-md px-3 py-2 text-sm underline">Cancel</button>
        <button type="button" disabled={busy || eligibleCount < 1} onClick={() => onChoose("KEEP")} className="rounded-md border border-slate-400 px-3 py-2 font-semibold">NO — Keep Registration Order</button>
        <button type="button" disabled={busy || eligibleCount < 1} onClick={() => onChoose("ARRANGE")} className="rounded-md bg-emerald-700 px-3 py-2 font-semibold text-white">YES — Arrange</button>
      </div>
    </dialog>
  );
}
