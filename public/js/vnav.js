// Routes for vehicles: a 4 m grid where each cell has room for a 4x4 (no trees, walls or fences in the way, not too
// steep, not deep water). Roads cost less, so drivers keep to them when they can. Cells are tested as they're needed
// and remembered for the rest of the match.
import { heightAt, roadDist, WATER, PLAYX, PLAYZ } from './terrain.js';
import { isFree } from './collide.js';

const G = 4;
let cache = new Map();
export function clearVnav() { cache = new Map(); }
const key = (i, j) => (i + 50000) * 100000 + (j + 50000);
const ci = k => Math.floor(k / 100000) - 50000, cj = k => (k % 100000) - 50000;
function open(i, j) {
  const k = key(i, j); let v = cache.get(k);
  if (v !== undefined) return v;
  const x = i * G, z = j * G, g = heightAt(x, z);
  v = Math.abs(x) < PLAYX - 15 && Math.abs(z) < PLAYZ - 15 && g > WATER - 0.6
    && Math.abs(heightAt(x + 2.5, z) - heightAt(x - 2.5, z)) < 1.9 && Math.abs(heightAt(x, z + 2.5) - heightAt(x, z - 2.5)) < 1.9
    && isFree(x, z, 1.5, g + 0.55, g + 1.9);
  cache.set(k, v); return v;
}
// clear all the way along a straight line?
function clearLine(ax, az, bx, bz) {
  const d = Math.hypot(bx - ax, bz - az), n = Math.ceil(d / 2);
  for (let s = 1; s < n; s++) { const t = s / n, x = ax + (bx - ax) * t, z = az + (bz - az) * t, g = heightAt(x, z); if (g < WATER - 0.6 || !isFree(x, z, 1.4, g + 0.55, g + 1.9)) return false; }
  return true;
}
// nearest open cell to a point (start and goal often sit beside a tree or a wall)
function nearestOpen(x, z) {
  const i0 = Math.round(x / G), j0 = Math.round(z / G);
  for (let r = 0; r < 6; r++) for (let di = -r; di <= r; di++) for (let dj = -r; dj <= r; dj++) {
    if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
    if (open(i0 + di, j0 + dj)) return [i0 + di, j0 + dj];
  }
  return null;
}
const N8 = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [-1, -1, 1.414]];
export function vehiclePath(sx, sz, tx, tz, maxNodes = 3500) {
  const s = nearestOpen(sx, sz), t = nearestOpen(tx, tz); if (!s || !t) return null;
  const tk = key(t[0], t[1]);
  const gS = new Map(), from = new Map(), heap = [];
  const h = (i, j) => Math.hypot(i - t[0], j - t[1]) * 0.6;
  const push = (f, k, i, j) => { heap.push([f, k, i, j]); let c = heap.length - 1; while (c > 0) { const p = (c - 1) >> 1; if (heap[p][0] <= heap[c][0]) break; [heap[p], heap[c]] = [heap[c], heap[p]]; c = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let c = 0; for (;;) { const l = 2 * c + 1, r = l + 1; let m = c; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === c) break; [heap[m], heap[c]] = [heap[c], heap[m]]; c = m; } } return top; };
  const sk = key(s[0], s[1]); gS.set(sk, 0); push(h(s[0], s[1]), sk, s[0], s[1]);
  let n = 0, best = sk, bestH = h(s[0], s[1]);
  while (heap.length && n++ < maxNodes) {
    const [, k, i, j] = pop();
    if (k === tk) { best = k; bestH = 0; break; }
    const g0 = gS.get(k);
    for (const [di, dj, c] of N8) {
      const ni = i + di, nj = j + dj; if (!open(ni, nj)) continue;
      if (di && dj && (!open(i + di, j) || !open(i, j + dj))) continue;
      const nk = key(ni, nj), road = roadDist(ni * G, nj * G) < 4 ? 0.35 : 1; // roads are much quicker: keep to them
      const ng = g0 + c * road;
      if (ng < (gS.get(nk) ?? 1e18)) { gS.set(nk, ng); from.set(nk, k); const hh = h(ni, nj); push(ng + hh, nk, ni, nj); if (hh < bestH) { bestH = hh; best = nk; } }
    }
  }
  if (bestH > 6) return null; // couldn't get near it
  const cells = []; for (let k = best; k !== undefined; k = from.get(k)) cells.push(k);
  cells.reverse();
  const pts = cells.map(k => ({ x: ci(k) * G, z: cj(k) * G }));
  // straighten: skip points while the straight line stays clear
  const out = [pts[0]];
  for (let a = 0; a < pts.length - 1;) {
    let b = Math.min(pts.length - 1, a + 12);
    while (b > a + 1 && !clearLine(pts[a].x, pts[a].z, pts[b].x, pts[b].z)) b--;
    out.push(pts[b]); a = b;
  }
  return out;
}
