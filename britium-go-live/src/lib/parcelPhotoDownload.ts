import { supabase } from "@/integrations/supabase/client";

const parcelBuckets = new Set(["rider-proofs", "pickup-parcel-proofs", "ops-photos", "pickup-proofs", "britium-proof-media"]);
const imageExtensions: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/heic": "heic",
  "image/heif": "heif",
  "image/avif": "avif",
  "image/bmp": "bmp",
  "image/tiff": "tif",
};
const pathExtensions = new Set([...Object.values(imageExtensions), "jpeg", "tiff"]);

export function photoStorageObject(reference: string) {
  const raw = reference.trim();
  if (!raw || /^(?:data:|blob:)/i.test(raw)) return null;
  const objectUrl = raw.match(/^(?:https?:\/\/[^/?#]+)?\/(?:supabase\/)?storage\/v1\/object\/(?:public|sign|authenticated)\/([^/]+)\/([^?#]+)(?:[?#].*)?$/i);
  if (!objectUrl && /^(?:[a-z]+:|\/\/)/i.test(raw)) return null;
  const parts = (objectUrl ? objectUrl[2] : raw.replace(/^\/+/, "")).split("/").map(part => decodeURIComponent(part));
  const bucket = objectUrl ? objectUrl[1] : parcelBuckets.has(parts[0]) ? parts.shift()! : "pickup-parcel-proofs";
  if (!parcelBuckets.has(bucket) || parts.some(part => !part || part === "." || part === ".." || /[/\\\u0000-\u001f]/.test(part))) return null;
  return { bucket, path: parts.join("/") };
}

export async function loadParcelPhoto(reference: string) {
  const object = photoStorageObject(reference);
  let blob: Blob;
  if (object) {
    const { data, error } = await supabase.storage.from(object.bucket).download(object.path);
    if (error || !data) throw new Error("This photo could not be opened from storage.");
    blob = data;
  } else if (/^data:image\/(?:jpeg|png|webp|gif|heic|heif|avif|bmp|tiff);base64,/i.test(reference)) {
    blob = await (await fetch(reference)).blob();
  } else {
    throw new Error("This photo has no supported storage reference.");
  }

  const mime = blob.type.toLowerCase();
  const pathExtension = object?.path.split(".").pop()?.toLowerCase() ?? "";
  const extension = imageExtensions[mime] ??
    ((!mime || mime === "application/octet-stream") && pathExtensions.has(pathExtension) ? pathExtension : "");
  if (!extension || !blob.size) throw new Error("This file is unavailable as a parcel photo.");
  return { blob, extension };
}

export function saveParcelPhoto(photo: Awaited<ReturnType<typeof loadParcelPhoto>>, filename: string) {
  const url = URL.createObjectURL(photo.blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename.replace(/[^a-z0-9_-]+/gi, "-").slice(0, 140) + "." + photo.extension;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
