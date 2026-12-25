import { useRef, useState, type ChangeEvent } from "react";
import {
  downloadTransferWayplanTemplate,
  readTransferWayplanFile,
  TRANSFER_WAYPLAN_PARCEL_LIMIT,
  validateTransferWayplanRows,
  type TransferWayplanBulkRows,
} from "@/lib/transferWayplanBulkImport";

type Props = {
  eligibleIds?: readonly string[];
  busy: boolean;
  buttonClass: string;
  onApply: (ids: string[]) => void;
};

export default function ProviderTransferBulkLoad({ eligibleIds, busy, buttonClass, onApply }: Props) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [reading, setReading] = useState(false);
  const [upload, setUpload] = useState<{ name: string; data: TransferWayplanBulkRows }>();
  const [error, setError] = useState("");
  const [downloadError, setDownloadError] = useState("");
  const preview = upload && validateTransferWayplanRows(upload.data, eligibleIds ?? []);

  async function loadFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;

    setReading(true);
    setUpload(undefined);
    setError("");
    try {
      setUpload({ name: file.name, data: await readTransferWayplanFile(file) });
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not read the parcel file.");
    } finally {
      setReading(false);
    }
  }

  async function download(format: "xlsx" | "csv") {
    setDownloadError("");
    try {
      await downloadTransferWayplanTemplate(format);
    } catch {
      setDownloadError("Could not download the template. Try again.");
    }
  }

  return <fieldset className="space-y-2 rounded border border-slate-600 p-3 sm:col-span-2">
    <legend className="px-1 font-semibold">Bulk load parcels</legend>
    <p className="text-sm text-slate-300">
      Choose a verified transfer group, then upload one Delivery Way ID per row, up to {TRANSFER_WAYPLAN_PARCEL_LIMIT}.
    </p>
    <div className="flex flex-wrap gap-2">
      <button type="button" className={buttonClass} disabled={!eligibleIds?.length || busy || reading}
        onClick={() => fileInput.current?.click()}>{reading ? "Reading file…" : "Upload Excel or CSV"}</button>
      <button type="button" className={buttonClass} onClick={() => void download("xlsx")}>Download Excel template</button>
      <button type="button" className={buttonClass} onClick={() => void download("csv")}>Download CSV template</button>
      <input ref={fileInput} type="file" accept=".xlsx,.xls,.csv" hidden onChange={loadFile} />
    </div>
    {error && <p role="alert" className="text-sm text-amber-200">{error}</p>}
    {downloadError && <p role="alert" className="text-sm text-amber-200">{downloadError}</p>}
    {upload && preview && <div className="space-y-2 text-sm">
      <p role="status" className="text-slate-200 break-all">{upload.name} · {preview.ids.length} matched parcel(s)</p>
      {preview.errors.length > 0 && <>
        <p role="alert" className="text-amber-200">Fix {preview.errors.length} row error(s) and upload again.</p>
        <ul className="max-h-40 list-disc overflow-auto pl-5 text-amber-200">
          {preview.errors.map(issue => <li key={issue} className="break-all">{issue}</li>)}
        </ul>
      </>}
      {preview.ids.length > 0 && <ul aria-label="Matched Delivery Way IDs"
        className="flex max-h-32 flex-wrap gap-x-4 gap-y-1 overflow-auto text-slate-200">
        {preview.ids.map(id => <li key={id} className="break-all">{id}</li>)}
      </ul>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={buttonClass} disabled={busy || !!preview.errors.length || !preview.ids.length}
          onClick={() => { onApply(preview.ids); setUpload(undefined); }}>
          Replace selection with {preview.ids.length} parcel(s)
        </button>
        <button type="button" className={buttonClass} onClick={() => setUpload(undefined)}>Clear preview</button>
      </div>
    </div>}
  </fieldset>;
}
