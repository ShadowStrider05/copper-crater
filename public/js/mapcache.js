// Ready-made map data. In the WildHavenGames launcher, a map's slow parts (the land, and later the terrain and
// buildings) are kept on disk after they're first made, and the launcher makes them for every map right after each
// install or update, so a match never waits for them. In a plain browser there is no store: maps build as always.
// Saved data belongs to one build of the game, so a new build never reads data made by an older one.
const STORE = globalThis.WHG?.cache || null;
const BUILD = String(globalThis.CC_BUILD || 'dev');
export const CACHE_ON = !!STORE && /^\d+$/.test(BUILD);
const key = (kind, map) => `${kind}-${map}-${BUILD}.bin`;

// the bytes saved for this map, or null
export async function loadBytes(kind, map) {
  if (!CACHE_ON) return null;
  try { const b = await STORE.get(key(kind, map)); return b && b.byteLength ? new Uint8Array(b) : null; } catch { return null; }
}
// keep bytes for this map (the store copies them straight away)
export function saveBytes(kind, map, bytes) {
  if (!CACHE_ON || !bytes) return Promise.resolve(false);
  const raw = new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength); // bytes, whatever kind of array came in
  let p;
  try { p = Promise.resolve(STORE.put(key(kind, map), raw)).catch(() => false); } catch { p = Promise.resolve(false); }
  pending.add(p); p.finally(() => pending.delete(p));
  return p;
}
const pending = new Set();
// resolves once everything handed to saveBytes is stored
export const saved = () => Promise.all([...pending]);
// a Float32Array from saved bytes (copied, so it is always aligned)
export function floats(bytes) {
  if (!bytes || bytes.byteLength % 4) return null;
  const out = new Float32Array(bytes.byteLength / 4);
  new Uint8Array(out.buffer).set(bytes);
  return out;
}
