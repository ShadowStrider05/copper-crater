// AI navigation: a coarse 4 m grid over the whole valley (slopes, water, cliffs) and a fine 1 m grid
// around the current fight (walls, doors, windows, trees, rocks). A* with path smoothing on either.
import { heightAt, normalAt, WATER, PLAYX, PLAYZ } from './terrain.js';
import { boxes, cyls, near } from './collide.js';

function makeGrid(x0, z0, w, h, cs) { return { x0, z0, w, h, cs, cost: new Uint8Array(w * h) }; }
// the 10 km map uses 6 m cells to keep the grid (and the search buffers) the same size, the 20 km map 12 m cells
const coarseFor = () => { if (PLAYX > 20000) return makeGrid(-200, -200, 100, 100, 4); /* the campaign map: routes are worked out in windows around the fighting (later) */ const CS = PLAYX > 6000 ? 12 : PLAYX > 4000 ? 6 : 4; return makeGrid(-PLAYX - 40, -PLAYZ - 40, Math.ceil((PLAYX + 40) * 2 / CS), Math.ceil((PLAYZ + 40) * 2 / CS), CS); };
export let COARSE = coarseFor();
export let FINE = null;
let MAXN = Math.max(COARSE.w * COARSE.h, 900 * 900);
const AG = 0.22;

function terrainCost(x, z) {
  const h = heightAt(x, z), n = normalAt(x, z);
  let c = 1;
  if (n.y < 0.62) c = 0; else if (n.y < 0.74) c = 4;
  if (h < WATER - 1.4) c = 0; else if (h < WATER) c = Math.max(c, 3);
  return c;
}
export function buildNav() {
  // a new map: a fresh grid of its size, and search buffers big enough for it
  COARSE = coarseFor(); FINE = null;
  const need = Math.max(COARSE.w * COARSE.h, 900 * 900);
  if (need > MAXN) { MAXN = need; g = new Float32Array(MAXN); from = new Int32Array(MAXN); seen = new Uint32Array(MAXN); shut = new Uint32Array(MAXN); heap = new Int32Array(MAXN); hf = new Float32Array(MAXN); }
  const G = COARSE;
  for (let j = 0; j < G.h; j++) for (let i = 0; i < G.w; i++) G.cost[i + j * G.w] = terrainCost(G.x0 + (i + 0.5) * G.cs, G.z0 + (j + 0.5) * G.cs);
  // big things (buildings, rocks, tanks) block coarse cells whose centre they cover
  for (const b of boxes) { const deck = b.y1 - b.y0 <= 0.5 && !b.noClimb; if (!deck && (b.y1 - b.y0 < 1.4 || b.x1 - b.x0 < 3 && b.z1 - b.z0 < 3)) continue; rasterBox(G, b, 0); }
  // long, tall walls (compounds, depots) block every coarse cell they pass through, so routes go round to the gates
  for (const b of boxes) {
    if (b.y1 - b.y0 < 1.8 || Math.max(b.x1 - b.x0, b.z1 - b.z0) < 8 || Math.min(b.x1 - b.x0, b.z1 - b.z0) > 1) continue;
    const i0 = Math.max(0, Math.floor((b.x0 - G.x0) / G.cs)), i1 = Math.min(G.w - 1, Math.floor((b.x1 - G.x0) / G.cs)), j0 = Math.max(0, Math.floor((b.z0 - G.z0) / G.cs)), j1 = Math.min(G.h - 1, Math.floor((b.z1 - G.z0) / G.cs));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const x = G.x0 + (i + 0.5) * G.cs, z = G.z0 + (j + 0.5) * G.cs; if (b.y1 - heightAt(x, z) > 1.5 && b.y0 < heightAt(x, z) + 1) G.cost[i + j * G.w] = 0; }
  }
}
function rasterBox(G, b, ag, R) {
  let i0 = Math.max(0, Math.floor((b.x0 - ag - G.x0) / G.cs)), i1 = Math.min(G.w - 1, Math.floor((b.x1 + ag - G.x0) / G.cs));
  let j0 = Math.max(0, Math.floor((b.z0 - ag - G.z0) / G.cs)), j1 = Math.min(G.h - 1, Math.floor((b.z1 + ag - G.z0) / G.cs));
  if (R) { i0 = Math.max(i0, R[0]); i1 = Math.min(i1, R[1]); j0 = Math.max(j0, R[2]); j1 = Math.min(j1, R[3]); }
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const x = G.x0 + (i + 0.5) * G.cs, z = G.z0 + (j + 0.5) * G.cs;
    const g = heightAt(x, z), top = b.y1 - g, k = i + j * G.w;
    if (b.y1 - b.y0 <= 0.5 && !b.noClimb && top > -0.5 && (top < 6 || b.deck)) { if (x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1) G.cost[k] = Math.max(1, G.cost[k] === 0 ? 1 : G.cost[k]); continue; } // decks and floors you walk on
    const low = G.cs === 1 && top <= 1.3 && !b.noClimb;
    // low things (fences, sills, sandbags) count if they touch the cell at all; walls only if they cover its centre
    const h = low ? 0.5 : 0;
    if (x + h < b.x0 - ag || x - h > b.x1 + ag || z + h < b.z0 - ag || z - h > b.z1 + ag) continue;
    if (b.y0 > g + 1.75 || top < 0.5) continue;
    if (G.cs === 1 && top <= 1.3 && !b.noClimb && b.y0 < g + 0.6) { if (G.cost[k]) G.cost[k] = Math.max(G.cost[k], 6); }
    else G.cost[k] = 0;
  }
}
// a building broke: work out the grid cells over that area again from what stands there now
export function patchNav(x0, z0, x1, z1) {
  for (const G of [COARSE, FINE]) {
    if (!G) continue;
    const R = [Math.max(0, Math.floor((x0 - G.x0) / G.cs)), Math.min(G.w - 1, Math.floor((x1 - G.x0) / G.cs)), Math.max(0, Math.floor((z0 - G.z0) / G.cs)), Math.min(G.h - 1, Math.floor((z1 - G.z0) / G.cs))];
    if (R[0] > R[1] || R[2] > R[3]) continue;
    for (let j = R[2]; j <= R[3]; j++) for (let i = R[0]; i <= R[1]; i++) G.cost[i + j * G.w] = terrainCost(G.x0 + (i + 0.5) * G.cs, G.z0 + (j + 0.5) * G.cs);
    const p = G.cs + 1, list = near(x0 - p, z0 - p, x1 + p, z1 + p).slice();
    for (const b of list) {
      if (b.kind === 'cyl') {
        if (G !== FINE) continue;
        const c = b, Rr = c.r + AG;
        for (let j = Math.max(R[2], Math.floor(c.z - Rr - G.z0)); j <= Math.min(R[3], Math.floor(c.z + Rr - G.z0)); j++) for (let i = Math.max(R[0], Math.floor(c.x - Rr - G.x0)); i <= Math.min(R[1], Math.floor(c.x + Rr - G.x0)); i++) {
          const x = G.x0 + i + 0.5, z = G.z0 + j + 0.5; if (Math.hypot(x - c.x, z - c.z) <= Rr && c.y1 - heightAt(x, z) > 0.5) G.cost[i + j * G.w] = 0; }
        continue;
      }
      if (G === FINE) { rasterBox(G, b, AG, R); continue; }
      const deck = b.y1 - b.y0 <= 0.5 && !b.noClimb;
      if (deck || !(b.y1 - b.y0 < 1.4 || b.x1 - b.x0 < 3 && b.z1 - b.z0 < 3)) rasterBox(G, b, 0, R);
    }
  }
}
// fine grid around (cx, cz); rebuilt when the fight moves
export function buildFine(cx, cz, size = 900) {
  const G = FINE && FINE.w === size ? FINE : makeGrid(0, 0, size, size, 1);
  G.x0 = Math.round(cx - size / 2); G.z0 = Math.round(cz - size / 2); G.cx = cx; G.cz = cz;
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) G.cost[i + j * size] = terrainCost(G.x0 + i + 0.5, G.z0 + j + 0.5);
  for (const b of boxes) if (b.x1 > G.x0 && b.x0 < G.x0 + size && b.z1 > G.z0 && b.z0 < G.z0 + size) rasterBox(G, b, AG);
  for (const c of cyls) {
    if (c.x < G.x0 - 5 || c.x > G.x0 + size + 5 || c.z < G.z0 - 5 || c.z > G.z0 + size + 5) continue;
    const R = c.r + AG, i0 = Math.max(0, Math.floor(c.x - R - G.x0)), i1 = Math.min(size - 1, Math.floor(c.x + R - G.x0)), j0 = Math.max(0, Math.floor(c.z - R - G.z0)), j1 = Math.min(size - 1, Math.floor(c.z + R - G.z0));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const x = G.x0 + i + 0.5, z = G.z0 + j + 0.5; if (Math.hypot(x - c.x, z - c.z) <= R && c.y1 - heightAt(x, z) > 0.5) G.cost[i + j * size] = 0; }
  }
  FINE = G;
}
const inGrid = (G, x, z) => G && x >= G.x0 + 2 && z >= G.z0 + 2 && x < G.x0 + G.w * G.cs - 2 && z < G.z0 + G.h * G.cs - 2;
export const inFine = (x, z) => inGrid(FINE, x, z);
const cellOf = (G, x, z) => { const i = Math.floor((x - G.x0) / G.cs), j = Math.floor((z - G.z0) / G.cs); return (i < 0 || j < 0 || i >= G.w || j >= G.h) ? -1 : i + j * G.w; };
export const vaultAt = (x, z) => { if (!inGrid(FINE, x, z)) return false; const k = cellOf(FINE, x, z); return k >= 0 && FINE.cost[k] === 6; };
function nearestOpen(G, k) {
  if (k < 0) return -1; if (G.cost[k]) return k;
  const i0 = k % G.w, j0 = (k / G.w) | 0;
  for (let r = 1; r < 10; r++) for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
    if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
    const i = i0 + di, j = j0 + dj; if (i < 0 || j < 0 || i >= G.w || j >= G.h) continue;
    if (G.cost[i + j * G.w]) return i + j * G.w;
  }
  return -1;
}

let g = new Float32Array(MAXN), from = new Int32Array(MAXN), seen = new Uint32Array(MAXN), shut = new Uint32Array(MAXN);
let stamp = 1;
let heap = new Int32Array(MAXN), hf = new Float32Array(MAXN); let hn = 0;
function push(k, f) { let i = hn++; heap[i] = k; hf[i] = f; while (i > 0) { const p = (i - 1) >> 1; if (hf[p] <= hf[i]) break; let t = heap[p]; heap[p] = heap[i]; heap[i] = t; t = hf[p]; hf[p] = hf[i]; hf[i] = t; i = p; } }
function pop() { const k = heap[0]; hn--; heap[0] = heap[hn]; hf[0] = hf[hn]; let i = 0;
  for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < hn && hf[l] < hf[m]) m = l; if (r < hn && hf[r] < hf[m]) m = r; if (m === i) break; let t = heap[m]; heap[m] = heap[i]; heap[i] = t; t = hf[m]; hf[m] = hf[i]; hf[i] = t; i = m; }
  return k; }
const DI = [1, -1, 0, 0, 1, 1, -1, -1], DJ = [0, 0, 1, -1, 1, -1, 1, -1], DC = [1, 1, 1, 1, 1.414, 1.414, 1.414, 1.414];
export const navStats = { calls: 0, expanded: 0 };

function astar(G, sx, sz, tx, tz, maxExpand) {
  const W = G.w, Hh = G.h, cost = G.cost;
  const s = nearestOpen(G, cellOf(G, sx, sz)), t = nearestOpen(G, cellOf(G, tx, tz));
  if (s < 0 || t < 0) return null;
  stamp++; hn = 0; navStats.calls++;
  const ti = t % W, tj = (t / W) | 0;
  const hfun = k => { const dx = Math.abs(k % W - ti), dz = Math.abs(((k / W) | 0) - tj); return (dx + dz) + (1.414 - 2) * Math.min(dx, dz); };
  g[s] = 0; seen[s] = stamp; from[s] = -1; push(s, hfun(s));
  let n = 0, best = s, bestH = hfun(s), found = false;
  while (hn > 0 && n < maxExpand) {
    const k = pop(); if (shut[k] === stamp) continue; shut[k] = stamp; n++;
    if (k === t) { found = true; break; }
    const hk = hfun(k); if (hk < bestH) { bestH = hk; best = k; }
    const i = k % W, j = (k / W) | 0;
    for (let d = 0; d < 8; d++) {
      const ni = i + DI[d], nj = j + DJ[d]; if (ni < 0 || nj < 0 || ni >= W || nj >= Hh) continue;
      const nk = ni + nj * W, c = cost[nk]; if (!c || shut[nk] === stamp) continue;
      if (d >= 4 && (!cost[i + DI[d] + j * W] || !cost[i + (j + DJ[d]) * W])) continue;
      const ng = g[k] + DC[d] * c;
      if (seen[nk] !== stamp || ng < g[nk]) { seen[nk] = stamp; g[nk] = ng; from[nk] = k; push(nk, ng + hfun(nk) * 1.05); }
    }
  }
  navStats.expanded += n;
  const cells = []; for (let k = found ? t : best; k >= 0; k = from[k]) { cells.push(k); if (k === s) break; }
  cells.reverse();
  return smooth(G, cells);
}
function clear(G, a, b) {
  const W = G.w, cost = G.cost;
  let x0 = a % W, y0 = (a / W) | 0; const x1 = b % W, y1 = (b / W) | 0;
  const dx = Math.abs(x1 - x0), dy = Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1; let err = dx - dy;
  for (;;) {
    const c = cost[x0 + y0 * W]; if (c !== 1 && c !== 3) return false;
    if (x0 === x1 && y0 === y1) return true;
    const e2 = 2 * err;
    if (e2 > -dy && e2 < dx) { if (!cost[x0 + sx + y0 * W] || !cost[x0 + (y0 + sy) * W]) return false; }
    if (e2 > -dy) { err -= dy; x0 += sx; } if (e2 < dx) { err += dx; y0 += sy; }
  }
}
function smooth(G, cells) {
  if (!cells.length) return null;
  const W = G.w, out = []; let a = 0;
  const pt = k => ({ x: G.x0 + ((k % W) + 0.5) * G.cs, z: G.z0 + (((k / W) | 0) + 0.5) * G.cs, v: G.cost[k] === 6 });
  out.push(pt(cells[0]));
  while (a < cells.length - 1) {
    let b = Math.min(cells.length - 1, a + 60);
    while (b > a + 1 && !clear(G, cells[a], cells[b])) b--;
    for (let k = a + 1; k <= b; k++) if (G.cost[cells[k]] === 6) { b = k; break; }
    out.push(pt(cells[b])); a = b;
  }
  return out;
}
// fine grid when both ends are inside it, otherwise the coarse grid
export function findPath(sx, sz, tx, tz) {
  if (inGrid(FINE, sx, sz) && inGrid(FINE, tx, tz)) { const p = astar(FINE, sx, sz, tx, tz, 120000); if (p) { p.fine = true; return p; } }
  const p = astar(COARSE, sx, sz, tx, tz, 60000); if (p) p.fine = false; return p;
}
export function walkable(x, z) { const G = inGrid(FINE, x, z) ? FINE : COARSE; const k = cellOf(G, x, z); return k >= 0 && G.cost[k] > 0; }
