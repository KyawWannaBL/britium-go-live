// No production credentials or service keys cross into the browser.
// This module is deliberately independent of the runtime and unit-testable.
const hex64 = /^[a-f0-9]{64}$/;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const UAT_ORIGIN = "https://uat.britiumexpress.com";
export function parseExchange(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) throw Error("invalid proof");
  for (const key of ["code", "verifier", "state"]) {
    if (typeof body[key] !== "string" || !hex64.test(body[key])) throw Error("invalid proof");
  }
  return {one_time_code:body.code, proof_verifier:body.verifier, state_nonce:body.state};
}
export async function exchangePilot(body, deps) {
  const input = parseExchange(body);
  const proof = await deps.redeem(input);
  if (!proof || proof.audience !== "britium-uat" || !uuid.test(proof.subject ?? "") ||
      !["reviewer","approver"].includes(proof.purpose)) throw Error("invalid proof");
  const mapped = await deps.resolve(proof.subject, proof.purpose);
  if (!mapped || !uuid.test(mapped.local_subject ?? "") || mapped.purpose !== proof.purpose ||
      typeof mapped.email !== "string" || !mapped.email) throw Error("not enrolled");
  // Check the immutable local ID and email immediately before generating the local one-use link.
  const user = await deps.getLocal(mapped.local_subject);
  if (!user || user.id !== mapped.local_subject || user.email !== mapped.email) throw Error("not enrolled");
  const link = await deps.link(mapped.email);
  if (link?.user?.id !== mapped.local_subject || !link.properties?.hashed_token) throw Error("not enrolled");
  // Consume the UAT link immediately on the server; no magic-link token is exposed.
  const verified = await deps.verifyLocal(link.properties.hashed_token);
  if (verified?.user?.id !== mapped.local_subject ||
      typeof verified.session?.access_token !== "string" || typeof verified.session?.refresh_token !== "string") throw Error("not enrolled");
  return {access_token:verified.session.access_token,refresh_token:verified.session.refresh_token,local_subject:mapped.local_subject};
}
