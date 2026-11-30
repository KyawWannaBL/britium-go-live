import { useState } from "react";
import { Download } from "lucide-react";
import { loadParcelPhoto, saveParcelPhoto } from "@/lib/parcelPhotoDownload";

export default function ParcelPhotoDownloadButton({ reference, filename }: {
  reference: string;
  filename: string;
}) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function download() {
    setBusy(true);
    setFailed(false);
    try {
      saveParcelPhoto(await loadParcelPhoto(reference), filename);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" disabled={busy} onClick={() => void download()} className="inline-flex items-center gap-2 rounded-lg border border-sky-700 px-3 py-2 text-xs font-bold text-sky-100 disabled:opacity-50">
        <Download size={14}/> {busy ? "Downloading…" : "Download photo"}
      </button>
      {failed && <span role="alert" className="text-xs text-amber-200">Could not download this photo. Try again.</span>}
    </div>
  );
}
