// AI navigation: a coarse 4 m grid over the whole valley (slopes, water, cliffs) and a fine 1 m grid
// around the current fight (walls, doors, windows, trees, rocks). A* with path smoothing on either.
import { heightAt, normalAt, WATER, PLAYX, PLAYZ } from './terrain.js';
import { boxes, cyls, near, segment } from './collide.js';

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
  COARSE = coarseFor(); FINE = null; WINS.length = 0; curW = null;
  const need = Math.max(COARSE.w * COARSE.h, 900 * 900);
  if (need > MAXN) { MAXN = need; g = new Float32Array(MAXN); from = new Int32Array(MAXN); seen = new Uint32Array(MAXN); shut = new Uint32Array(MAXN); heap = new Int32Array(MAXN); hf = new Float32Array(MAXN); ban = new Uint32Array(MAXN); }
  fillCoarse(COARSE, boxes);
}
// the campaign map (60 km) is too big for one grid: there the coarse grid covers a window round the fighting
// (about 2.8 km across, 6 m cells) and is made again when the fighting moves on
export function navWindow(cx, cz, half = 1400, cs = 6) {
  const n = Math.ceil(half * 2 / cs), x0 = Math.round(cx - half), z0 = Math.round(cz - half);
  COARSE = makeGrid(x0, z0, n, n, cs); COARSE.win = { cx, cz, half };
  fillCoarse(COARSE, boxes.filter(b => b.x1 > x0 && b.x0 < x0 + n * cs && b.z1 > z0 && b.z0 < z0 + n * cs));
}
export const navWindowAt = () => COARSE.win || null;
// online, the campaign's players can be kilometres apart: each group of them gets a window of its own (a coarse grid
// with its areas and a fine grid), and a soldier's routes use the window he's in. Alone there's just the one.
const WINS = []; let curW = null;
function stash() { if (curW) { curW.C = COARSE; curW.comp = comp; curW.up = up; curW.F = FINE; } }
function useWin(w) { if (w === curW) return; stash(); curW = w; COARSE = w.C; comp = w.comp; up = w.up; FINE = w.F; }
export function navUse(x, z) {
  if (WINS.length < 2) return;
  let best = WINS[0], bd = Infinity;
  for (const w of WINS) { const d = Math.max(Math.abs(x - w.C.win.cx), Math.abs(z - w.C.win.cz)); if (d < bd) { bd = d; best = w; } }
  useWin(best);
}
export const navWins = () => WINS.length;
// keep a window round every point (the players); a window nobody is near any more goes, up to 4 at once
export function navFollow(pts, fineSize = 600) {
  if (!curW) { WINS.length = 0; }
  for (const p of pts) {
    let w = WINS.find(w => Math.max(Math.abs(p.x - w.C.win.cx), Math.abs(p.z - w.C.win.cz)) < 700);
    if (!w) {
      if (WINS.length < 4) { stash(); curW = w = {}; FINE = null; navWindow(p.x, p.z); buildFine(p.x, p.z, fineSize); w.fineAt = { x: p.x, z: p.z }; stash(); WINS.push(w); continue; }
      w = WINS.reduce((b, v) => Math.hypot(p.x - v.C.win.cx, p.z - v.C.win.cz) < Math.hypot(p.x - b.C.win.cx, p.z - b.C.win.cz) ? v : b, WINS[0]);
      useWin(w); navWindow(p.x, p.z); stash();
    }
    if (!w.fineAt || Math.hypot(p.x - w.fineAt.x, p.z - w.fineAt.z) > 180) { useWin(w); buildFine(p.x, p.z, fineSize); w.fineAt = { x: p.x, z: p.z }; stash(); }
  }
  for (let i = WINS.length - 1; i >= 0 && WINS.length > 1; i--) {
    const w = WINS[i]; if (pts.some(p => Math.hypot(p.x - w.C.win.cx, p.z - w.C.win.cz) < 1300)) continue;
    WINS.splice(i, 1); if (curW === w) { curW = null; useWin(WINS[0]); }
  }
}
export function navReset() { WINS.length = 0; curW = null; }
function fillCoarse(G, boxes) {
  for (let j = 0; j < G.h; j++) for (let i = 0; i < G.w; i++) G.cost[i + j * G.w] = terrainCost(G.x0 + (i + 0.5) * G.cs, G.z0 + (j + 0.5) * G.cs);
  // big things (buildings, rocks, tanks) block coarse cells whose centre they cover
  for (const b of boxes) { const deck = b.y1 - b.y0 <= 0.5 && !b.noClimb; if (!deck && (b.y1 - b.y0 < 1.4 || b.x1 - b.x0 < 3 && b.z1 - b.z0 < 3)) continue; rasterBox(G, b, 0); }
  // long, tall walls (compounds, depots) block every coarse cell they pass through, so routes go round to the gates
  for (const b of boxes) {
    if (b.y1 - b.y0 < 1.8 || Math.max(b.x1 - b.x0, b.z1 - b.z0) < 8 || Math.min(b.x1 - b.x0, b.z1 - b.z0) > 1) continue;
    const i0 = Math.max(0, Math.floor((b.x0 - G.x0) / G.cs)), i1 = Math.min(G.w - 1, Math.floor((b.x1 - G.x0) / G.cs)), j0 = Math.max(0, Math.floor((b.z0 - G.z0) / G.cs)), j1 = Math.min(G.h - 1, Math.floor((b.z1 - G.z0) / G.cs));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const x = G.x0 + (i + 0.5) * G.cs, z = G.z0 + (j + 0.5) * G.cs; if (b.y1 - heightAt(x, z) > 1.5 && b.y0 < heightAt(x, z) + 1) G.cost[i + j * G.w] = 0; }
  }
  labelAreas();
}
// ---- which bits of the map join up: every open coarse cell gets the number of the area it belongs to, so a soldier can
// tell at once whether a place can be walked to at all, and find the nearest place that can
let comp = null, up = [];
const root = c => { while (up[c] !== c) { up[c] = up[up[c]]; c = up[c]; } return c; };
function labelAreas() {
  const G = COARSE, W = G.w, n = W * G.h, q = new Int32Array(n);
  comp = new Int32Array(n).fill(-1); up = [];
  for (let k0 = 0; k0 < n; k0++) {
    if (!G.cost[k0] || comp[k0] >= 0) continue;
    const id = up.length; up.push(id); comp[k0] = id; let qh = 0, qt = 0; q[qt++] = k0;
    while (qh < qt) {
      const k = q[qh++], i = k % W, j = (k / W) | 0;
      for (let d = 0; d < 8; d++) {
        const ni = i + DI[d], nj = j + DJ[d]; if (ni < 0 || nj < 0 || ni >= W || nj >= G.h) continue;
        const nk = ni + nj * W; if (!G.cost[nk] || comp[nk] >= 0) continue;
        if (d >= 4 && (!G.cost[i + DI[d] + j * W] || !G.cost[i + (j + DJ[d]) * W])) continue;
        comp[nk] = id; q[qt++] = nk;
      }
    }
  }
}
// a coarse cell that opened up (a wall blown through, rubble to climb): it joins whatever areas it touches
function joinCell(k) {
  const G = COARSE, W = G.w, i = k % W, j = (k / W) | 0;
  let r = comp[k] >= 0 ? root(comp[k]) : -1;
  for (let d = 0; d < 8; d++) {
    const ni = i + DI[d], nj = j + DJ[d]; if (ni < 0 || nj < 0 || ni >= W || nj >= G.h) continue;
    const nk = ni + nj * W; if (!G.cost[nk] || comp[nk] < 0) continue;
    const o = root(comp[nk]); if (r < 0) r = o; else if (o !== r) up[o] = r;
  }
  if (r < 0) { r = up.length; up.push(r); }
  comp[k] = r;
}
const areaOf = k => k >= 0 && comp && comp[k] >= 0 ? root(comp[k]) : -1;
// can (tx, tz) be walked to from (sx, sz) at all? (as far as the coarse grid knows; buildings opened since the map was made count)
export function sameArea(sx, sz, tx, tz) {
  const a = areaOf(nearestOpen(COARSE, cellOf(COARSE, sx, sz))), b = areaOf(nearestOpen(COARSE, cellOf(COARSE, tx, tz)));
  return a >= 0 && a === b;
}
// the nearest place to (tx, tz) that can be walked to from (sx, sz), looking up to maxR metres out; null if there's none
export function nearestReachable(sx, sz, tx, tz, maxR = 400) {
  const G = COARSE, W = G.w, a = areaOf(nearestOpen(G, cellOf(G, sx, sz))); if (a < 0) return null;
  const k0 = cellOf(G, tx, tz); if (k0 < 0) return null;
  if (G.cost[k0] && areaOf(k0) === a) return { x: tx, z: tz };
  const i0 = k0 % W, j0 = (k0 / W) | 0, R = Math.ceil(maxR / G.cs);
  for (let r = 1; r <= R; r++) {
    let best = -1, bd = 1e9;
    for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
      if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
      const i = i0 + di, j = j0 + dj; if (i < 0 || j < 0 || i >= W || j >= G.h) continue;
      const k = i + j * W; if (!G.cost[k] || areaOf(k) !== a) continue;
      const dd = di * di + dj * dj; if (dd < bd) { bd = dd; best = k; }
    }
    if (best >= 0) return { x: G.x0 + ((best % W) + 0.5) * G.cs, z: G.z0 + (((best / W) | 0) + 0.5) * G.cs };
  }
  return null;
}
// thin walls can fall between the centres of 1 m cells: every move between two cells that would pass through one is
// marked as closed in a mask on both cells (8 bits, one per direction), so routes go through doorways, not walls
const OPP = [1, 0, 3, 2, 7, 6, 5, 4];
function segHitsBox(ax, az, bx, bz, x0, z0, x1, z1) {
  let t0 = 0, t1 = 1; const dx = bx - ax, dz = bz - az;
  for (const [p, q] of [[-dx, ax - x0], [dx, x1 - ax], [-dz, az - z0], [dz, z1 - az]]) {
    if (p === 0) { if (q < 0) return false; continue; }
    const r = q / p; if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r; } else { if (r < t0) return false; if (r < t1) t1 = r; }
  }
  return true;
}
function wallEdges(G, b, R) {
  const m = 0.12, x0 = b.x0 - m, x1 = b.x1 + m, z0 = b.z0 - m, z1 = b.z1 + m, W = G.w;
  let i0 = Math.max(0, Math.floor(x0 - G.x0) - 1), i1 = Math.min(G.w - 1, Math.floor(x1 - G.x0) + 1), j0 = Math.max(0, Math.floor(z0 - G.z0) - 1), j1 = Math.min(G.h - 1, Math.floor(z1 - G.z0) + 1);
  if (R) { i0 = Math.max(i0, R[0] - 1); i1 = Math.min(i1, R[1] + 1); j0 = Math.max(j0, R[2] - 1); j1 = Math.min(j1, R[3] + 1); }
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const k = i + j * W, g = G.sh[k]; if (b.y0 > g + 1.75 || b.y1 - g < 0.5) continue;
    const ax = G.x0 + i + 0.5, az = G.z0 + j + 0.5;
    for (let d = 0; d < 8; d++) {
      const ni = i + DI[d], nj = j + DJ[d]; if (ni < 0 || nj < 0 || ni >= W || nj >= G.h) continue;
      if (segHitsBox(ax, az, ax + DI[d], az + DJ[d], x0, z0, x1, z1)) { G.wm[k] |= 1 << d; G.wm[ni + nj * W] |= 1 << OPP[d]; }
    }
  }
}
function rasterBox(G, b, ag, R) {
  if (G.wm && !b.noClimb && Math.min(b.x1 - b.x0, b.z1 - b.z0) < 1 && Math.max(b.x1 - b.x0, b.z1 - b.z0) > 0.3) {
    const top = b.y1 - heightAt((b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2);
    if (top > 1.3) wallEdges(G, b, R);
  }
  let i0 = Math.max(0, Math.floor((b.x0 - ag - G.x0) / G.cs)), i1 = Math.min(G.w - 1, Math.floor((b.x1 + ag - G.x0) / G.cs));
  let j0 = Math.max(0, Math.floor((b.z0 - ag - G.z0) / G.cs)), j1 = Math.min(G.h - 1, Math.floor((b.z1 + ag - G.z0) / G.cs));
  if (R) { i0 = Math.max(i0, R[0]); i1 = Math.min(i1, R[1]); j0 = Math.max(j0, R[2]); j1 = Math.min(j1, R[3]); }
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const x = G.x0 + (i + 0.5) * G.cs, z = G.z0 + (j + 0.5) * G.cs;
    const k = i + j * G.w, g = G.sh ? G.sh[k] : heightAt(x, z), top = b.y1 - g;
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
// 1 m grids know the height of what you stand on in each cell: the ground, or the floor of a building standing on
// a slab or plinth above it. Walls are judged against that floor, and a step up or down of more than half a metre
// between cells can't be walked (so the way into a raised building is through its door, not up its side)
const STEP = 0.5;
function isFloor(b) { return b.kind === 'box' && !b.noClimb && b.y1 - b.y0 > 0.5 && b.x1 - b.x0 >= 2.5 && b.z1 - b.z0 >= 2.5; }
function floorBox(G, b, R) {
  let i0 = Math.max(0, Math.floor((b.x0 - G.x0) / G.cs)), i1 = Math.min(G.w - 1, Math.floor((b.x1 - G.x0) / G.cs)), j0 = Math.max(0, Math.floor((b.z0 - G.z0) / G.cs)), j1 = Math.min(G.h - 1, Math.floor((b.z1 - G.z0) / G.cs));
  if (R) { i0 = Math.max(i0, R[0]); i1 = Math.min(i1, R[1]); j0 = Math.max(j0, R[2]); j1 = Math.min(j1, R[3]); }
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const x = G.x0 + (i + 0.5) * G.cs, z = G.z0 + (j + 0.5) * G.cs; if (x < b.x0 || x > b.x1 || z < b.z0 || z > b.z1) continue;
    const k = i + j * G.w, t = heightAt(x, z), top = b.y1 - t;
    if (top < -0.5 || top > 2.6 || b.y1 <= G.sh[k]) continue;
    G.sh[k] = b.y1; if (top > 0.05) G.cost[k] = 1; // standing on the slab: the slope of the ground under it doesn't matter
  }
}
// a building broke: work out the grid cells over that area again from what stands there now
export function patchNav(x0, z0, x1, z1) {
  if (WINS.length > 1) { const was = curW; stash(); for (const w of WINS) { useWin(w); patchOne(x0, z0, x1, z1); } useWin(was); return; }
  patchOne(x0, z0, x1, z1);
}
function patchOne(x0, z0, x1, z1) {
  for (const G of [COARSE, FINE]) {
    if (!G) continue;
    const R = [Math.max(0, Math.floor((x0 - G.x0) / G.cs)), Math.min(G.w - 1, Math.floor((x1 - G.x0) / G.cs)), Math.max(0, Math.floor((z0 - G.z0) / G.cs)), Math.min(G.h - 1, Math.floor((z1 - G.z0) / G.cs))];
    if (R[0] > R[1] || R[2] > R[3]) continue;
    for (let j = R[2]; j <= R[3]; j++) for (let i = R[0]; i <= R[1]; i++) { const x = G.x0 + (i + 0.5) * G.cs, z = G.z0 + (j + 0.5) * G.cs; G.cost[i + j * G.w] = terrainCost(x, z); if (G.sh) { G.th[i + j * G.w] = G.sh[i + j * G.w] = heightAt(x, z); G.wm[i + j * G.w] = 0; } }
    const p = G.cs + 1, list = near(x0 - p, z0 - p, x1 + p, z1 + p).slice();
    if (G.sh) for (const b of list) if (isFloor(b)) floorBox(G, b, R);
    for (const b of list) {
      if (b.kind === 'cyl') {
        if (G !== FINE) continue;
        const c = b, Rr = c.r + AG;
        for (let j = Math.max(R[2], Math.floor(c.z - Rr - G.z0)); j <= Math.min(R[3], Math.floor(c.z + Rr - G.z0)); j++) for (let i = Math.max(R[0], Math.floor(c.x - Rr - G.x0)); i <= Math.min(R[1], Math.floor(c.x + Rr - G.x0)); i++) {
          const x = G.x0 + i + 0.5, z = G.z0 + j + 0.5; if (Math.hypot(x - c.x, z - c.z) <= Rr && c.y1 - (G.sh ? G.sh[i + j * G.w] : heightAt(x, z)) > 0.5) G.cost[i + j * G.w] = 0; }
        continue;
      }
      if (G === FINE) { rasterBox(G, b, AG, R); continue; }
      const deck = b.y1 - b.y0 <= 0.5 && !b.noClimb;
      if (deck || !(b.y1 - b.y0 < 1.4 || b.x1 - b.x0 < 3 && b.z1 - b.z0 < 3)) rasterBox(G, b, 0, R);
    }
    if (G === COARSE && comp) for (let j = R[2]; j <= R[3]; j++) for (let i = R[0]; i <= R[1]; i++) { const k = i + j * G.w; if (G.cost[k]) joinCell(k); }
  }
}
// fine grid around (cx, cz); rebuilt when the fight moves
export function buildFine(cx, cz, size = 900) {
  const G = FINE && FINE.w === size ? FINE : makeGrid(0, 0, size, size, 1);
  if (!G.sh) { G.sh = new Float32Array(size * size); G.th = new Float32Array(size * size); G.wm = new Uint8Array(size * size); }
  G.wm.fill(0);
  G.x0 = Math.round(cx - size / 2); G.z0 = Math.round(cz - size / 2); G.cx = cx; G.cz = cz;
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) { G.cost[i + j * size] = terrainCost(G.x0 + i + 0.5, G.z0 + j + 0.5); G.th[i + j * size] = G.sh[i + j * size] = heightAt(G.x0 + i + 0.5, G.z0 + j + 0.5); }
  const inside = b => b.x1 > G.x0 && b.x0 < G.x0 + size && b.z1 > G.z0 && b.z0 < G.z0 + size;
  for (const b of boxes) if (inside(b) && isFloor(b)) floorBox(G, b);
  for (const b of boxes) if (inside(b)) rasterBox(G, b, AG);
  for (const c of cyls) {
    if (c.x < G.x0 - 5 || c.x > G.x0 + size + 5 || c.z < G.z0 - 5 || c.z > G.z0 + size + 5) continue;
    const R = c.r + AG, i0 = Math.max(0, Math.floor(c.x - R - G.x0)), i1 = Math.min(size - 1, Math.floor(c.x + R - G.x0)), j0 = Math.max(0, Math.floor(c.z - R - G.z0)), j1 = Math.min(size - 1, Math.floor(c.z + R - G.z0));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const x = G.x0 + i + 0.5, z = G.z0 + j + 0.5; if (Math.hypot(x - c.x, z - c.z) <= R && c.y1 - G.sh[i + j * size] > 0.5) G.cost[i + j * size] = 0; }
  }
  FINE = G;
}
const inGrid = (G, x, z) => G && x >= G.x0 + 2 && z >= G.z0 + 2 && x < G.x0 + G.w * G.cs - 2 && z < G.z0 + G.h * G.cs - 2;
export const inFine = (x, z) => inGrid(FINE, x, z);
const cellOf = (G, x, z) => { const i = Math.floor((x - G.x0) / G.cs), j = Math.floor((z - G.z0) / G.cs); return (i < 0 || j < 0 || i >= G.w || j >= G.h) ? -1 : i + j * G.w; };
export const vaultAt = (x, z) => { if (!inGrid(FINE, x, z)) return false; const k = cellOf(FINE, x, z); return k >= 0 && FINE.cost[k] === 6; };
// the open cell nearest a point; on the 1 m grids one that can be walked to in a straight line from the point if
// there is one (a soldier pressed against a wall belongs on his own side of it, not in the room behind)
function nearestOpen(G, k, px, pz) {
  if (k < 0) return -1; if (G.cost[k]) return k;
  const i0 = k % G.w, j0 = (k / G.w) | 0, look = G.cs === 1 && px !== undefined;
  let first = -1;
  for (let r = 1; r < 10; r++) for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
    if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
    const i = i0 + di, j = j0 + dj; if (i < 0 || j < 0 || i >= G.w || j >= G.h) continue;
    const c = i + j * G.w; if (!G.cost[c]) continue;
    if (!look) return c;
    if (first < 0) first = c;
    const y = (G.sh ? G.sh[c] : heightAt(px, pz)) + 0.8, cx = G.x0 + i + 0.5, cz = G.z0 + j + 0.5;
    if (!segment(px, y, pz, cx, y, cz)) return c;
    if (r > 3) return first;
  }
  return first;
}

let g = new Float32Array(MAXN), from = new Int32Array(MAXN), seen = new Uint32Array(MAXN), shut = new Uint32Array(MAXN);
let stamp = 1;
// places one soldier found it can't get through, left out of that soldier's next searches: { x, z, r } in metres
let ban = new Uint32Array(MAXN), banS = 1;
function stampBans(G, bans) {
  banS++;
  if (!bans) return;
  for (const b of bans) {
    if (b.fine && G.cs > 1) continue; // something small (a fence, a tree) only counts on the 1 m grids
    const r = Math.max(b.r, G.cs * 0.5), i0 = Math.max(0, Math.floor((b.x - r - G.x0) / G.cs)), i1 = Math.min(G.w - 1, Math.floor((b.x + r - G.x0) / G.cs)), j0 = Math.max(0, Math.floor((b.z - r - G.z0) / G.cs)), j1 = Math.min(G.h - 1, Math.floor((b.z + r - G.z0) / G.cs));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = G.x0 + (i + 0.5) * G.cs, z = G.z0 + (j + 0.5) * G.cs;
      if (Math.hypot(x - b.x, z - b.z) <= r || (b.x >= x - G.cs / 2 && b.x < x + G.cs / 2 && b.z >= z - G.cs / 2 && b.z < z + G.cs / 2)) ban[i + j * G.w] = banS;
    }
  }
}
let heap = new Int32Array(MAXN), hf = new Float32Array(MAXN); let hn = 0;
function push(k, f) { let i = hn++; heap[i] = k; hf[i] = f; while (i > 0) { const p = (i - 1) >> 1; if (hf[p] <= hf[i]) break; let t = heap[p]; heap[p] = heap[i]; heap[i] = t; t = hf[p]; hf[p] = hf[i]; hf[i] = t; i = p; } }
function pop() { const k = heap[0]; hn--; heap[0] = heap[hn]; hf[0] = hf[hn]; let i = 0;
  for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < hn && hf[l] < hf[m]) m = l; if (r < hn && hf[r] < hf[m]) m = r; if (m === i) break; let t = heap[m]; heap[m] = heap[i]; heap[i] = t; t = hf[m]; hf[m] = hf[i]; hf[i] = t; i = m; }
  return k; }
const DI = [1, -1, 0, 0, 1, 1, -1, -1], DJ = [0, 0, 1, -1, 1, -1, 1, -1], DIR = [7, 3, 5, 1, 8, 0, 6, 2, 4], DC = [1, 1, 1, 1, 1.414, 1.414, 1.414, 1.414];
export const navStats = { calls: 0, expanded: 0 };

function astar(G, sx, sz, tx, tz, maxExpand, bans) {
  const W = G.w, Hh = G.h, cost = G.cost, SH = G.sh, TH = G.th, WM = G.wm;
  const s = nearestOpen(G, cellOf(G, sx, sz), sx, sz), t = nearestOpen(G, cellOf(G, tx, tz), tx, tz);
  if (s < 0 || t < 0) return null;
  stamp++; hn = 0; navStats.calls++;
  stampBans(G, bans);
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
      const nk = ni + nj * W, c = cost[nk]; if (!c || shut[nk] === stamp || ban[nk] === banS || (WM && (WM[k] >> d) & 1)) continue;
      let extra = 0;
      if (SH && (SH[nk] - TH[nk] > 0.05 || SH[k] - TH[k] > 0.05)) { const rise = SH[nk] - SH[k]; if (rise > 1.1 || rise < -2.6 || (d >= 4 && Math.abs(rise) > STEP)) continue; if (rise > STEP) extra = 4; } // onto or off a floor: a step up of up to a metre is climbed
      if (d >= 4 && (!cost[i + DI[d] + j * W] || !cost[i + (j + DJ[d]) * W])) continue;
      const ng = g[k] + DC[d] * c + extra;
      if (seen[nk] !== stamp || ng < g[nk]) { seen[nk] = stamp; g[nk] = ng; from[nk] = k; push(nk, ng + hfun(nk) * 1.05); }
    }
  }
  navStats.expanded += n;
  const cells = []; for (let k = found ? t : best; k >= 0; k = from[k]) { cells.push(k); if (k === s) break; }
  cells.reverse();
  const out = smooth(G, cells);
  // found: it gets there; otherwise it's the nearest it could get, and 'shut' says whether every way was tried
  if (out) { out.found = found; out.shut = !found && hn === 0; const e = out[out.length - 1]; out.gap = Math.hypot(e.x - tx, e.z - tz); out.snapped = s !== cellOf(G, sx, sz); }
  return out;
}
function clear(G, a, b) {
  const W = G.w, cost = G.cost, SH = G.sh; let ph = SH ? SH[a] : 0, pl = SH ? SH[a] - G.th[a] > 0.05 : false;
  let x0 = a % W, y0 = (a / W) | 0; const x1 = b % W, y1 = (b / W) | 0;
  const dx = Math.abs(x1 - x0), dy = Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1; let err = dx - dy;
  for (;;) {
    const c = cost[x0 + y0 * W]; if ((c !== 1 && c !== 3) || ban[x0 + y0 * W] === banS) return false;
    if (SH) { const kk = x0 + y0 * W, h = SH[kk]; if (Math.abs(h - ph) > STEP && (h - G.th[kk] > 0.05 || pl)) return false; ph = h; pl = h - G.th[kk] > 0.05; }
    if (x0 === x1 && y0 === y1) return true;
    const e2 = 2 * err;
    if (e2 > -dy && e2 < dx) { if (!cost[x0 + sx + y0 * W] || !cost[x0 + (y0 + sy) * W]) return false; }
    const mx = e2 > -dy ? sx : 0, mz = e2 < dx ? sy : 0;
    if (G.wm && (G.wm[x0 + y0 * W] >> DIR[(mx + 1) + (mz + 1) * 3]) & 1) return false;
    if (e2 > -dy) { err -= dy; x0 += sx; } if (e2 < dx) { err += dx; y0 += sy; }
  }
}
function smooth(G, cells) {
  if (!cells.length) return null;
  const W = G.w, out = []; let a = 0;
  const SH = G.sh, climb = n => SH && n > 0 && SH[cells[n]] - SH[cells[n - 1]] > STEP && SH[cells[n]] - G.th[cells[n]] > 0.05;
  const pt = n => { const k = cells[n]; return { x: G.x0 + ((k % W) + 0.5) * G.cs, z: G.z0 + (((k / W) | 0) + 0.5) * G.cs, v: G.cost[k] === 6 || climb(n) }; };
  out.push(pt(0));
  while (a < cells.length - 1) {
    let b = Math.min(cells.length - 1, a + 60);
    while (b > a + 1 && !clear(G, cells[a], cells[b])) b--;
    for (let k = a + 1; k <= b; k++) if (G.cost[cells[k]] === 6 || climb(k)) { b = k; break; }
    out.push(pt(b)); a = b;
  }
  return out;
}
// fine grid when both ends are inside it, otherwise the coarse grid
export function findPath(sx, sz, tx, tz, bans) {
  if (inGrid(FINE, sx, sz) && inGrid(FINE, tx, tz)) { const p = astar(FINE, sx, sz, tx, tz, 120000, bans); if (p && (p.found || p.gap < 3)) { p.fine = true; return p; } }
  const p = astar(COARSE, sx, sz, tx, tz, 60000, bans); if (p) p.fine = false; return p;
}
// a 1 m grid made on the spot round a soldier who has walked into something the big grid doesn't show (a fence, a tree,
// a doorway, rubble), and a route through it to a point up to about 45 m away
const LOC = makeGrid(0, 0, 100, 100, 1); LOC.sh = new Float32Array(100 * 100); LOC.th = new Float32Array(100 * 100); LOC.wm = new Uint8Array(100 * 100);
export function localPath(sx, sz, tx, tz, bans, obst) {
  let dx = tx - sx, dz = tz - sz; const d = Math.hypot(dx, dz) || 1;
  if (d > 45) { tx = sx + dx / d * 45; tz = sz + dz / d * 45; dx = tx - sx; dz = tz - sz; }
  const G = LOC, m = 14, x0 = Math.floor(Math.min(sx, tx) - m), z0 = Math.floor(Math.min(sz, tz) - m);
  G.x0 = x0; G.z0 = z0; G.w = Math.min(100, Math.ceil(Math.abs(dx) + 2 * m)); G.h = Math.min(100, Math.ceil(Math.abs(dz) + 2 * m));
  const W = G.w, Hh = G.h;
  G.wm.fill(0);
  for (let j = 0; j < Hh; j++) for (let i = 0; i < W; i++) { G.cost[i + j * W] = terrainCost(x0 + i + 0.5, z0 + j + 0.5); G.th[i + j * W] = G.sh[i + j * W] = heightAt(x0 + i + 0.5, z0 + j + 0.5); }
  const list = near(x0, z0, x0 + W, z0 + Hh).slice();
  for (const o of list) if (isFloor(o)) floorBox(G, o);
  for (const o of list) {
    if (o.kind === 'box') { rasterBox(G, o, AG); continue; }
    const c = o, Rr = c.r + AG;
    for (let j = Math.max(0, Math.floor(c.z - Rr - z0)); j <= Math.min(Hh - 1, Math.floor(c.z + Rr - z0)); j++) for (let i = Math.max(0, Math.floor(c.x - Rr - x0)); i <= Math.min(W - 1, Math.floor(c.x + Rr - x0)); i++) {
      const x = x0 + i + 0.5, z = z0 + j + 0.5; if (Math.hypot(x - c.x, z - c.z) <= Rr && c.y1 - G.sh[i + j * W] > 0.5) G.cost[i + j * W] = 0; }
  }
  // things that aren't part of the map (vehicles), as circles
  if (obst) for (const c of obst) {
    const Rr = c.r + AG;
    for (let j = Math.max(0, Math.floor(c.z - Rr - z0)); j <= Math.min(Hh - 1, Math.floor(c.z + Rr - z0)); j++) for (let i = Math.max(0, Math.floor(c.x - Rr - x0)); i <= Math.min(W - 1, Math.floor(c.x + Rr - x0)); i++)
      if (Math.hypot(x0 + i + 0.5 - c.x, z0 + j + 0.5 - c.z) <= Rr) G.cost[i + j * W] = 0;
  }
  const p = astar(G, sx, sz, tx, tz, 12000, bans); if (p) { p.fine = true; p.local = true; }
  return p;
}
export function walkable(x, z) { const G = inGrid(FINE, x, z) ? FINE : COARSE; const k = cellOf(G, x, z); return k >= 0 && G.cost[k] > 0; }
