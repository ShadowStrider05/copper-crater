// Streaming the 60 km campaign world (Harrow Reach) in tiles around the players. Pure JS (no three.js).
//
// The land is kept two ways: a 32 m grid of the whole map (terrain.js's H, made once, or read from the launcher's bake),
// and close-up tiles 256 m square with a height every 4 m, made around everyone who is playing and freed again behind
// them. heightAt() reads a tile where one is loaded and the 32 m grid everywhere else. Heights are worked out on
// background threads (streamwork.js) where the browser allows it, so walking, driving and flying never wait for them.
//
// What stands on a tile (buildings, bridges, trees, rocks, their collision and drawing) is added by layers that other
// files register (urban.js, reachdraw.js...): each layer's add(tile) runs once the tile's heights are in, and its
// drop(tile) when the tile is freed. A tile is kept while any focus (a player, the host's camera) is within reach.
import { STREAMH, gridHeight, H, NX, NZ, STEP, X0, Z0, STREAM } from './terrain.js';
import { worldHeight, initWorld } from './reach.js';
import { landBlock } from './landcolor.js';

export const TILE = 256, TS = 4, TN = TILE / TS + 1; // 65 x 65 heights a tile
export const tiles = new Map();
export const tkey = (i, j) => (i + 512) * 1024 + (j + 512);
export const SCFG = { keep: 2200, drop: 2700, budgetMs: 6 }; // load radius, free radius (metres), work per frame
const layers = [];
export const streamStats = { tiles: 0, ready: 0, pending: 0, made: 0, ms: 0 };

// ---------- heights
// a tile's heights and the colour of its land
function tileHeights(i, j) { return landBlock(i * TILE, j * TILE, TN, TS, worldHeight); }
function tileGet(x, z) {
  const i = Math.floor(x / TILE), j = Math.floor(z / TILE), t = tiles.get(tkey(i, j));
  if (!t || !t.h) return gridHeight(x, z);
  const fx = (x - i * TILE) / TS, fz = (z - j * TILE) / TS, a = Math.min(TN - 2, Math.floor(fx)), b = Math.min(TN - 2, Math.floor(fz)), u = fx - a, v = fz - b;
  const k = a + b * TN, h = t.h, h00 = h[k], h10 = h[k + 1], h01 = h[k + TN], h11 = h[k + TN + 1];
  if (u + v <= 1) return h00 + (h10 - h00) * u + (h01 - h00) * v;
  return h11 + (h01 - h11) * (1 - u) + (h10 - h11) * (1 - v);
}
STREAMH.get = tileGet;
// is the close-up land loaded here (for things that need the exact ground: placing buildings, spawning soldiers)
export const tileReady = (x, z) => { const t = tiles.get(tkey(Math.floor(x / TILE), Math.floor(z / TILE))); return !!(t && t.ready); };

// ---------- background threads
let pool = null, jobs = new Map(), jobN = 0;
function makePool() {
  if (pool !== null) return pool;
  pool = [];
  try {
    if (typeof Worker === 'undefined') return pool;
    const n = Math.max(1, Math.min(6, (globalThis.navigator?.hardwareConcurrency || 4) - 1));
    for (let k = 0; k < n; k++) {
      const w = new Worker(new URL('./streamwork.js', import.meta.url), { type: 'module' });
      w.busy = 0; w.onmessage = e => { const m = e.data, j = jobs.get(m.id); w.busy--; if (j) { jobs.delete(m.id); j(m); } };
      w.onerror = () => { w.dead = true; };
      pool.push(w);
    }
  } catch { pool = []; }
  return pool;
}
function job(msg, transfer) {
  const live = makePool().filter(w => !w.dead);
  if (!live.length) return null;
  const w = live.reduce((a, b) => a.busy <= b.busy ? a : b);
  return new Promise(res => { const id = ++jobN; jobs.set(id, res); w.busy++; w.postMessage({ ...msg, id }, transfer || []); });
}
// the 32 m grid of the whole map (terrain.js asks for it while the map is built); about 2.3 million heights,
// split between the threads, or made here a slice at a time
STREAMH.coarse = async (Hgrid, onRow, yieldFn) => {
  initWorld();
  const live = makePool().filter(w => !w.dead);
  if (live.length) {
    const rows = 48, parts = []; let done = 0;
    for (let j0 = 0; j0 < NZ; j0 += rows) {
      const j1 = Math.min(NZ, j0 + rows);
      parts.push(job({ k: 'rows', j0, j1, NX, X0, Z0, STEP }).then(m => { Hgrid.set(new Float32Array(m.h), j0 * NX); done += j1 - j0; onRow?.(done / NZ); }));
    }
    await Promise.all(parts);
  } else {
    let t = performance.now();
    for (let j = 0; j < NZ; j++) {
      const z = Z0 + j * STEP;
      for (let i = 0; i < NX; i++) Hgrid[i + j * NX] = worldHeight(X0 + i * STEP, z);
      if (performance.now() - t > 30) { onRow?.(j / NZ); await yieldFn(); t = performance.now(); }
    }
  }
};

// ---------- layers: what other files add to a tile
// { name, add(tile) -> void, drop(tile) -> void, order }: add runs in order once the tile's heights are in
export function addLayer(L) { layers.push(L); layers.sort((a, b) => (a.order || 0) - (b.order || 0)); }

// ---------- foci: the places the world is kept loaded around
let foci = [];
export function setFoci(list) { foci = list; }
const nearestFocus = (x, z) => { let d = 1e9; for (const f of foci) { const e = Math.hypot(f.x - x, f.z - z) - (f.extra || 0); if (e < d) d = e; } return d; };

function newTile(i, j) { const t = { i, j, x0: i * TILE, z0: j * TILE, cx: (i + 0.5) * TILE, cz: (j + 0.5) * TILE, h: null, ready: false, wait: false, done: 0, data: {} }; tiles.set(tkey(i, j), t); return t; }
function dropTile(t) {
  for (let k = layers.length - 1; k >= 0; k--) if (t.done > k) { try { layers[k].drop?.(t); } catch (e) { console.error('stream drop', layers[k].name, e); } }
  t.done = 0; t.ready = false; t.h = null; tiles.delete(tkey(t.i, t.j));
}
// called every frame: ask for the tiles that should be loaded, run layers on ready ones, free those far away
let scanT = 0;
export function updateStream(dt = 0.016) {
  if (!STREAM) return;
  const t0 = performance.now();
  scanT -= dt;
  if (scanT <= 0) {
    scanT = 0.25;
    // request: every tile whose centre is within reach of a focus
    for (const f of foci) {
      const R = SCFG.keep + (f.extra || 0), i0 = Math.floor((f.x - R) / TILE), i1 = Math.floor((f.x + R) / TILE), j0 = Math.floor((f.z - R) / TILE), j1 = Math.floor((f.z + R) / TILE);
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
        if (Math.hypot((i + 0.5) * TILE - f.x, (j + 0.5) * TILE - f.z) > R + TILE * 0.71 || tiles.has(tkey(i, j))) continue;
        if (Math.abs((i + 0.5) * TILE) > 30400 || Math.abs((j + 0.5) * TILE) > 30400) continue;
        newTile(i, j);
      }
    }
    // free: tiles out of reach of every focus
    for (const t of [...tiles.values()]) if (nearestFocus(t.cx, t.cz) > SCFG.drop) dropTile(t);
  }
  // heights: nearest first; on the threads, or a couple a frame here
  const todo = [...tiles.values()].filter(t => !t.h && !t.wait).sort((a, b) => nearestFocus(a.cx, a.cz) - nearestFocus(b.cx, b.cz));
  const live = makePool().filter(w => !w.dead);
  for (const t of todo) {
    if (live.length) {
      if (jobs.size >= live.length * 3) break;
      t.wait = true;
      job({ k: 'tile', i: t.i, j: t.j, TILE, TS, TN }).then(m => { t.wait = false; if (tiles.get(tkey(t.i, t.j)) === t) { t.c = new Uint8Array(m.c); t.h = new Float32Array(m.h); } });
    } else {
      if (performance.now() - t0 > SCFG.budgetMs) break;
      const b = tileHeights(t.i, t.j); t.c = b.c; t.h = b.h;
    }
  }
  // layers: nearest tiles first, within the frame's budget (a sudden jump does everything at once)
  const ready = [...tiles.values()].filter(t => t.h && t.done < layers.length).sort((a, b) => nearestFocus(a.cx, a.cz) - nearestFocus(b.cx, b.cz));
  for (const t of ready) {
    while (t.done < layers.length) {
      if (performance.now() - t0 > SCFG.budgetMs && nearestFocus(t.cx, t.cz) > 300) break;
      try { layers[t.done].add?.(t); } catch (e) { console.error('stream add', layers[t.done].name, e); }
      t.done++;
    }
    if (t.done >= layers.length) t.ready = true;
    if (performance.now() - t0 > SCFG.budgetMs && nearestFocus(t.cx, t.cz) > 300) break;
  }
  streamStats.tiles = tiles.size; streamStats.ready = ready.length; streamStats.pending = todo.length; streamStats.ms = performance.now() - t0;
}
// load everything around the foci now (the first frame, a respawn far away): waits for every tile in reach
export async function settleStream(onProgress, yieldFn, radius = SCFG.keep) {
  const keep = SCFG.keep; SCFG.keep = radius;
  for (let n = 0; n < 2000; n++) {
    scanT = 0; updateStream(0);
    const all = [...tiles.values()], left = all.filter(t => !t.ready).length;
    onProgress?.(1 - left / Math.max(1, all.length));
    if (!left) break;
    await yieldFn();
  }
  SCFG.keep = keep;
}
// a new map or leaving the campaign: free every tile
export function clearStream() { for (const t of [...tiles.values()]) dropTile(t); foci = []; }
export function streamTilesNear(x, z, r) { const out = []; for (const t of tiles.values()) if (Math.abs(t.cx - x) < r + TILE && Math.abs(t.cz - z) < r + TILE) out.push(t); return out; }
export { tileHeights };
void H; void NX;
