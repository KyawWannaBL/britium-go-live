import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import React from "react";
import Renderer, { act } from "react-test-renderer";
import ts from "typescript";

const require = createRequire(import.meta.url);
const calls = [];
const files = [];
const downloads = [];
const photos = Array.from({ length: 21 }, (_, i) => ({
  photo_id: "pickup:" + (i + 1), evidence_kind: "PICKUP", photo_at: "2026-11-30T00:00:00Z",
  photo_ref: "rider-proofs/parcel-" + (i + 1) + ".jpg", way_id: "WAY-" + (i + 1), merchant_name: "Test Shop",
}));
const supabase = {
  rpc(name, args) {
    calls.push({ name, ...args });
    if (name === "be_parcel_photo_merchant_options_v1") return { async abortSignal() {
      return { data: [{ merchant_code: "KSC", merchant_name: "KS Cosmetics" }], error: null };
    } };
    return Promise.resolve({ data: photos.slice(args.p_offset), error: null });
  },
  storage: {
    from(bucket) {
      return { async download(path) {
        files.push([bucket, path]);
        return { data: new Blob(["mock"], { type: "image/jpeg" }), error: null };
      } };
    },
  },
};
function load(path, dependencies) {
  const module = { exports: {} };
  const code = ts.transpileModule(readFileSync(path, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const document = {
    body: { append() {} },
    createElement() { return { click() { downloads.push(this.download); }, remove() {} }; },
  };
  runInNewContext(code, {
    module, exports: module.exports, URL, Blob, fetch, document, AbortController,
    window: { setTimeout: () => 1, clearTimeout() {} },
    require: id => dependencies[id] ?? require(id),
  });
  return module.exports;
}

const photo = load("src/lib/parcelPhotoDownload.ts", { "@/integrations/supabase/client": { supabase } });
const signed = photo.photoStorageObject("https://test.supabase.co/storage/v1/object/sign/rider-proofs/run/photo%20one.jpg?token=ignore");
assert.equal(signed.bucket, "rider-proofs");
assert.equal(signed.path, "run/photo one.jpg");
assert.equal(photo.photoStorageObject("https://elsewhere.example/parcel.jpg"), null);
assert.equal(photo.photoStorageObject("/storage/v1/object/public/hr-documents/record.jpg"), null);
assert.equal(photo.photoStorageObject("rider-proofs/%2e%2e/file.jpg"), null);
const Gallery = load("src/components/parcel/ParcelPhotoGallery.tsx", {
  "@/integrations/supabase/client": { supabase },
  "@/lib/parcelPhotoDownload": photo,
}).default;
let view;
await act(async () => { view = Renderer.create(React.createElement(Gallery, { initialReference: "WAY" })); });
assert.equal(calls.find(call => call.name === "be_parcel_photo_gallery_v1").p_reference, "WAY");
assert.equal(calls.find(call => call.name === "be_parcel_photo_gallery_v1").p_from, null);
assert.equal(files[0][1], "parcel-1.jpg");
assert.match(JSON.stringify(view.toJSON()), /Photo viewer.*Download photo/);
const download = view.root.findAllByType("button").find(button => button.props.children.includes("Download photo"));
await act(async () => download.props.onClick());
assert.equal(downloads[0], "WAY-1-pickup-1.jpg");
await act(async () => view.root.findAllByType("li").at(-1).findByType("button").props.onClick());
const next = view.root.findAllByType("button").find(button => button.props.children.includes("Next"));
await act(async () => next.props.onClick());
assert.equal(calls.at(-1).p_offset, 20);
assert.equal(files.at(-1)[1], "parcel-21.jpg");
const merchantSelect = view.root.findAllByType("select").find(select => select.findAllByType("option").some(option => option.props.value === "KSC"));
assert.match(merchantSelect.findAllByType("option").find(option => option.props.value === "KSC").props.children.join(""), /KSC.*KS Cosmetics/);
await act(async () => merchantSelect.props.onChange({ target: { value: "KSC" } }));
await act(async () => view.root.findByType("form").props.onSubmit({ preventDefault() {} }));
assert.equal(calls.at(-1).p_merchant, "KSC");
assert.equal(calls.at(-1).p_offset, 0);
await act(async () => view.unmount());
assert.ok(calls.some(call => call.name === "be_parcel_photo_merchant_options_v1"));
const callsBeforeMerchantGallery = calls.length;
await act(async () => { view = Renderer.create(React.createElement(Gallery, { initialReference: "WAY", scope: "merchant" })); });
assert.deepEqual(calls.slice(callsBeforeMerchantGallery).map(call => call.name), ["be_merchant_parcel_photos_v1"]);
assert.equal(calls.at(-1).name, "be_merchant_parcel_photos_v1");
assert.equal("p_merchant" in calls.at(-1), false);
assert.doesNotMatch(JSON.stringify(view.toJSON()), /Merchant name or code/);
await act(async () => view.unmount());
await act(async () => { view = Renderer.create(React.createElement(Gallery, { branchCode: "MDY" })); });
assert.equal(calls.at(-1).name, "be_branch_parcel_photo_gallery_v1");
assert.equal(calls.at(-1).p_branch, "MDY");
await act(async () => view.unmount());
console.log("PASS parcel gallery: prefilled reference, storage paths, download filename, slideshow navigation across pages");
