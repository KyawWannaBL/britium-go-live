export type EmployeeTemplateProfile = { code: string; name: string; position: string; department: string };

const maxTemplateBytes = 256 * 1024;

export function parseEmployeeDirectoryTemplate(html: string): Map<string, EmployeeTemplateProfile> {
  const payload = html.match(/\bvar\s+employees\s*=\s*(\[[\s\S]*?\])\s*;/u)?.[1];
  if (!payload) throw new Error("No employee roster was found in this template.");
  const rows: unknown = JSON.parse(payload);
  if (!Array.isArray(rows) || !rows.length || rows.length > 1000) {
    throw new Error("The template roster must contain between 1 and 1,000 profiles.");
  }

  const profiles = new Map<string, EmployeeTemplateProfile>();
  for (const row of rows) {
    if (!Array.isArray(row) || row.length !== 4 || !row.every(value => typeof value === "string" && value.length <= 160)) {
      throw new Error("Each employee row must contain a code, name, position and department.");
    }
    const [code, name, position, department] = row.map((value: string) => value.trim());
    const key = code.toUpperCase();
    if (!/^[A-Z0-9][A-Z0-9_-]{0,39}$/.test(key) || !name || profiles.has(key)) {
      throw new Error("The template contains an invalid or duplicate employee code.");
    }
    profiles.set(key, { code, name, position, department });
  }
  return profiles;
}

export async function readEmployeeDirectoryTemplate(file: File) {
  if (file.size > maxTemplateBytes) throw new Error("Choose an employee design ZIP smaller than 256 KB.");
  const bytes = await file.arrayBuffer();
  const view = new DataView(bytes);
  // Only the single-file ZIP layout used by the employee template is accepted.
  if (view.byteLength < 30 || view.getUint32(0, true) !== 0x04034b50 || (view.getUint16(6, true) & 9) !== 0) {
    throw new Error("Choose the original employee directory template ZIP.");
  }
  const offset = 30 + view.getUint16(26, true) + view.getUint16(28, true);
  const method = view.getUint16(8, true);
  const packedSize = view.getUint32(18, true);
  const size = view.getUint32(22, true);
  if (!size || size > maxTemplateBytes || offset + packedSize > view.byteLength || ![0, 8].includes(method)) {
    throw new Error("The template ZIP has an unsupported file entry.");
  }
  const filename = new TextDecoder().decode(bytes.slice(30, 30 + view.getUint16(26, true)));
  if (!/^[^/\\]+\.html?$/iu.test(filename)) throw new Error("The template ZIP must contain an HTML file.");
  const content = new Blob([bytes.slice(offset, offset + packedSize)]);
  const stream = method === 8 ? content.stream().pipeThrough(new DecompressionStream("deflate-raw")) : content.stream();
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let html = "";
  let decodedSize = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    decodedSize += value.byteLength;
    if (decodedSize > size) {
      await reader.cancel();
      throw new Error("The employee template exceeds its declared size.");
    }
    html += decoder.decode(value, { stream: true });
  }
  if (decodedSize !== size) throw new Error("The employee template ZIP is incomplete.");
  return parseEmployeeDirectoryTemplate(html + decoder.decode());
}
