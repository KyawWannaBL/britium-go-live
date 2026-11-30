import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { codPaymentTypeLabel } from "@/lib/paymentAllocations";

type Receipt = {
  id: string;
  delivery_way_id: string;
  worker_role: string;
  worker_code: string;
  cashier_actual_mmk: number;
  payment_method: string;
};

const pageSize = 25;

export default function UnmatchedCashierReceipts({ workDate }: { workDate: string }) {
  const [page, setPage] = useState(0);
  const [request, setRequest] = useState(0);
  const [result, setResult] = useState<{
    page: number;
    request: number;
    rows: Receipt[];
    count: number;
    failed: boolean;
  } | null>(null);

  useEffect(() => {
    if (!workDate) return;
    let active = true;

    async function loadReceipts() {
      try {
        const { data, count, error } = await supabase
          .from("be_finance_cashier_way_receipts_v1")
          .select("id,delivery_way_id,worker_role,worker_code,cashier_actual_mmk,payment_method", { count: "exact" })
          .eq("work_date", workDate)
          .is("wayplan_id", null)
          .order("delivery_way_id")
          .range(page * pageSize, (page + 1) * pageSize - 1);
        if (error) throw error;
        if (active) setResult({ page, request, rows: data ?? [], count: count ?? 0, failed: false });
      } catch {
        if (active) setResult({ page, request, rows: [], count: 0, failed: true });
      }
    }

    void loadReceipts();
    return () => { active = false; };
  }, [page, request, workDate]);

  const current = result?.page === page && result.request === request ? result : null;
  const failed = current?.failed;
  const count = current?.count ?? 0;

  return (
    <section className="mt-4 rounded-xl border border-sky-900 p-4" aria-label="Cashier receipts outside Wayplan">
      <h3 className="font-bold">Cashier receipts outside Wayplan</h3>
      <p className="text-sm text-sky-200">These receipts are shown separately from route totals and settlement clearance.</p>
      {!workDate && <p className="mt-2 text-sm">Select a settlement date.</p>}
      {workDate && !current && <p role="status" className="mt-2 text-sm">Loading cashier receipts…</p>}
      {failed && (
        <div role="alert" className="mt-2 text-sm">
          Cashier receipts could not be loaded.{" "}
          <button type="button" className="underline" onClick={() => setRequest(request + 1)}>Retry</button>
        </div>
      )}
      {current && !failed && count === 0 && <p className="mt-2 text-sm">No cashier receipts outside Wayplan for this date.</p>}
      {current && count > 0 && (
        <>
          <p className="mt-2 text-sm">{count} recorded {count === 1 ? "receipt" : "receipts"}</p>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr>
                  <th scope="col" className="p-2">Way ID</th>
                  <th scope="col" className="p-2">Received from</th>
                  <th scope="col" className="p-2">Payment</th>
                  <th scope="col" className="p-2 text-right">Received (MMK)</th>
                </tr>
              </thead>
              <tbody>
                {current.rows.map(receipt => (
                  <tr key={receipt.id} className="border-t border-sky-900">
                    <td className="p-2">{receipt.delivery_way_id}</td>
                    <td className="p-2">{receipt.worker_role} · {receipt.worker_code}</td>
                    <td className="p-2">{codPaymentTypeLabel(receipt.payment_method)}</td>
                    <td className="p-2 text-right tabular-nums">
                      {Number(receipt.cashier_actual_mmk).toLocaleString("en-US", { maximumFractionDigits: 2 })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {count > pageSize && (
            <div className="mt-2 flex items-center gap-3 text-sm">
              <button type="button" className="underline disabled:opacity-50" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</button>
              <span>Page {page + 1} of {Math.ceil(count / pageSize)}</span>
              <button type="button" className="underline disabled:opacity-50" disabled={(page + 1) * pageSize >= count} onClick={() => setPage(page + 1)}>Next</button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
