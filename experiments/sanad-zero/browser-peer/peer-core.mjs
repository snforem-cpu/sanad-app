const enc = new TextEncoder();
const dec = new TextDecoder();
const MAX_TEXT = 4000;
const MAX_BATCH = 100;
const MAX_SYNC_IDS = 5000;

function canonical(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  return "{" + Object.keys(value).sort().map(k => JSON.stringify(k) + ":" + canonical(value[k])).join(",") + "}";
}
function b64(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}
function unb64(value) {
  const binary = atob(value);
  return Uint8Array.from(binary, c => c.charCodeAt(0));
}
async function digest(bytes) {
  const result = await crypto.subtle.digest("SHA-256", bytes);
  return new Uint8Array(result);
}
export async function createIdentity() {
  const pair = await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"]);
  const publicBytes = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  const author = [...await digest(publicBytes)].map(x => x.toString(16).padStart(2, "0")).join("");
  return { author, publicKey: b64(publicBytes), privateKey: pair.privateKey };
}
export async function createPost(identity, seq, text) {
  const clean = String(text).trim();
  if (!clean || clean.length > MAX_TEXT) throw new Error("يجب أن يكون المنشور بين حرف واحد و4000 حرف.");
  if (!Number.isSafeInteger(seq) || seq < 1) throw new Error("رقم تسلسلي غير صالح.");
  const body = {
    id: identity.author + ":" + seq,
    type: "post",
    author: identity.author,
    publicKey: identity.publicKey,
    seq,
    createdAt: new Date().toISOString(),
    text: clean
  };
  const signature = await crypto.subtle.sign({ name: "Ed25519" }, identity.privateKey, enc.encode(canonical(body)));
  return { ...body, signature: b64(new Uint8Array(signature)) };
}
export async function verifyOperation(op) {
  try {
    if (!op || op.type !== "post" || typeof op.id !== "string" ||
        typeof op.author !== "string" || typeof op.publicKey !== "string" ||
        typeof op.signature !== "string" || typeof op.text !== "string" ||
        op.text.length < 1 || op.text.length > MAX_TEXT ||
        !Number.isSafeInteger(op.seq) || op.seq < 1 ||
        op.id !== op.author + ":" + op.seq ||
        typeof op.createdAt !== "string" || !Number.isFinite(Date.parse(op.createdAt))) return false;
    const publicBytes = unb64(op.publicKey);
    const author = [...await digest(publicBytes)].map(x => x.toString(16).padStart(2, "0")).join("");
    if (author !== op.author) return false;
    const key = await crypto.subtle.importKey("raw", publicBytes, { name: "Ed25519" }, false, ["verify"]);
    const { signature, ...body } = op;
    return await crypto.subtle.verify({ name: "Ed25519" }, key, unb64(signature), enc.encode(canonical(body)));
  } catch {
    return false;
  }
}
export function missingIds(localIds, remoteIds) {
  const local = new Set(localIds);
  return [...new Set(remoteIds)].filter(id => !local.has(id)).slice(0, MAX_SYNC_IDS);
}
export function chunk(items, size = MAX_BATCH) {
  if (!Number.isInteger(size) || size < 1 || size > MAX_BATCH) throw new Error("حجم دفعة غير صالح.");
  const result = [];
  for (let i = 0; i < items.length; i += size) result.push(items.slice(i, i + size));
  return result;
}
export const PEER_LIMITS = Object.freeze({ maxText: MAX_TEXT, maxBatch: MAX_BATCH, maxSyncIds: MAX_SYNC_IDS });
