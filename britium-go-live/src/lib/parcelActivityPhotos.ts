import { supabase } from "@/integrations/supabase/client";
import { loadParcelPhoto } from "@/lib/parcelPhotoDownload";
import { parcelThumbnailBounds } from "@/lib/parcelActivityWorkbook";

async function thumbnail(blob: Blob) {
  const bitmap = await createImageBitmap(blob);
  try {
    const scale = Math.min(1, parcelThumbnailBounds.width / bitmap.width, parcelThumbnailBounds.height / bitmap.height);
    const canvas = document.createElement("canvas");
    const width = canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    const height = canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) throw new Error("Cannot render parcel photo.");
    context.fillStyle = "#fff";
    context.fillRect(0, 0, width, height);
    context.drawImage(bitmap, 0, 0, width, height);
    const jpeg = await new Promise<Blob>((resolve, reject) => canvas.toBlob(result =>
      result ? resolve(result) : reject(new Error("Cannot encode parcel photo.")), "image/jpeg", 0.82));
    return { bytes: new Uint8Array(await jpeg.arrayBuffer()), width, height };
  } finally {
    bitmap.close();
  }
}

export async function findComplaintPhoto(wayId: string, activityDate: string) {
  let unavailable = false;
  // Load existing merchant-scoped evidence, accepting only an exact Way match.
  for (const kind of ["DELIVERY", "PICKUP"] as const) {
    for (let offset = 0; ; offset += 20) {
      const { data, error } = await supabase.rpc("be_merchant_parcel_photos_v1", {
        p_from: null, p_through: activityDate, p_reference: wayId, p_kind: kind, p_offset: offset,
      });
      if (error) {
        unavailable = true;
        break;
      }
      for (const evidence of (data ?? []).slice(0, 20)) {
        if (evidence.way_id?.trim().toUpperCase() !== wayId.trim().toUpperCase()) continue;
        try {
          const { blob } = await loadParcelPhoto(evidence.photo_ref);
          return { kind, photo: await thumbnail(blob), unavailable: false };
        } catch {
          unavailable = true;
        }
      }
      if (!data || data.length <= 20) break;
    }
  }
  return { kind: null, photo: undefined, unavailable };
}
