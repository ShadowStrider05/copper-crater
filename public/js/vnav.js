// Routes for vehicles: a 4 m grid where each cell has room for a 4x4 (no trees, walls or fences in the way, not too
// steep, not deep water). Roads cost less, so drivers keep to them when they can. Cells are tested as they're needed
// and remembered for the rest of the match.
import { heightAt, roadDist, WATER, PLAYX, PLAYZ, roads } from './terrain.js';
import { isFree, groundAt } from './collide.js';
// the ground a 4x4 drives on: terrain, or a bridge deck / ramp above it
import { BRIDGES } from './layout.js';
const onBridge = (x, z) => BRIDGES.some(b => Math.abs(x - b.x) < b.w - 0.3 && Math.abs(z - b.z) < b.half + 30);
const gnd = (x, z) => groundAt(x, z, Math.max(heightAt(x, z), WATER) + 3, 0.6);

const G = 4;
let cache = new Map();
export function clearVnav() { cache = new Map(); RG = null; }
// a building broke: drivers look at the cells around it again
export function forgetVnav(x0, z0, x1, z1) { for (let i = Math.floor(x0 / G) - 1; i <= Math.ceil(x1 / G) + 1; i++) for (let j = Math.floor(z0 / G) - 1; j <= Math.ceil(z1 / G) + 1; j++) cache.delete(key(i, j)); }
const key = (i, j) => (i + 50000) * 100000 + (j + 50000);
const ci = k => Math.floor(k / 100000) - 50000, cj = k => (k % 100000) - 50000;
function open(i, j) {
  const k = key(i, j); let v = cache.get(k);
  if (v !== undefined) return v;
  const x = i * G, z = j * G, g = gnd(x, z);
  if (onBridge(x, z) || onBridge(x - G / 2, z) || onBridge(x + G / 2, z)) { cache.set(k, true); return true; } // decks and their ramps are clear
  v = Math.abs(x) < PLAYX - 15 && Math.abs(z) < PLAYZ - 15 && g > WATER - 0.6
    && Math.abs(gnd(x + 2.5, z) - gnd(x - 2.5, z)) < 1.9 && Math.abs(gnd(x, z + 2.5) - gnd(x, z - 2.5)) < 1.9
    && isFree(x, z, 1.5, g + 0.55, g + 1.9);
  cache.set(k, v); return v;
}
// clear all the way along a straight line?
function clearLine(ax, az, bx, bz) {
  const d = Math.hypot(bx - ax, bz - az), n = Math.ceil(d / 2);
  for (let s = 1; s < n; s++) { const t = s / n, x = ax + (bx - ax) * t, z = az + (bz - az) * t, g = gnd(x, z); if (g < WATER - 0.6 || !isFree(x, z, 1.4, g + 0.55, g + 1.9)) return false; }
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
export function vehiclePath(sx, sz, tx, tz, maxNodes = 6000, avoid = null) {
  const s = nearestOpen(sx, sz), t = nearestOpen(tx, tz); if (!s || !t) return null;
  const tk = key(t[0], t[1]);
  const gS = new Map(), from = new Map(), heap = [];
  const h = (i, j) => Math.hypot(i - t[0], j - t[1]) * 0.85; // a little greedy: fewer cells searched on long detours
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
      if (avoid && avoid.some(p => Math.hypot(ni * G - p.x, nj * G - p.z) < p.r)) continue;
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

// ---------- long trips: shortest way along the road network (a graph of road pieces split where they meet),
// with short searched legs from the vehicle onto the roads and from the roads to the destination
let RG = null;
function roadGraph() {
  if (RG && RG.n === roads.length) return RG;
  const segs = roads.map(r => ({ r, ts: [0, 1] }));
  const near = (r, x, z) => { const dx = r.bx - r.ax, dz = r.bz - r.az, L = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - r.ax) * dx + (z - r.az) * dz) / L)); return [Math.hypot(x - r.ax - dx * t, z - r.az - dz * t), t]; };
  for (let i = 0; i < segs.length; i++) {
    const a = segs[i].r, ax0 = Math.min(a.ax, a.bx) - 10, ax1 = Math.max(a.ax, a.bx) + 10, az0 = Math.min(a.az, a.bz) - 10, az1 = Math.max(a.az, a.bz) + 10;
    for (let j = 0; j < segs.length; j++) {
      if (i === j) continue; const b = segs[j].r;
      if (Math.max(b.ax, b.bx) < ax0 || Math.min(b.ax, b.bx) > ax1 || Math.max(b.az, b.bz) < az0 || Math.min(b.az, b.bz) > az1) continue;
      // another road's end touching this one, or the two crossing
      for (const [x, z] of [[b.ax, b.az], [b.bx, b.bz]]) { const [d, t] = near(a, x, z); if (d < 9) segs[i].ts.push(t); }
      const rx = a.bx - a.ax, rz = a.bz - a.az, sx = b.bx - b.ax, sz = b.bz - b.az, den = rx * sz - rz * sx;
      if (Math.abs(den) > 1e-6) { const t = ((b.ax - a.ax) * sz - (b.az - a.az) * sx) / den, u = ((b.ax - a.ax) * rz - (b.az - a.az) * rx) / den; if (t > 0 && t < 1 && u > 0 && u < 1) segs[i].ts.push(t); }
    }
  }
  const nodes = [], idx = new Map(), adj = [];
  const node = (x, z) => { const k = Math.round(x / 6) * 100000 + Math.round(z / 6); let n = idx.get(k); if (n === undefined) { n = nodes.length; nodes.push({ x, z }); adj.push([]); idx.set(k, n); } return n; };
  for (const { r, ts } of segs) {
    ts.sort((p, q) => p - q); let prev = null;
    for (const t of ts) { const n = node(r.ax + (r.bx - r.ax) * t, r.az + (r.bz - r.az) * t); if (prev !== null && prev !== n) { const d = Math.hypot(nodes[n].x - nodes[prev].x, nodes[n].z - nodes[prev].z); adj[n].push([prev, d]); adj[prev].push([n, d]); } prev = n; }
  }
  // ends that nearly touch (within 9 m) are the same junction
  for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) { const d = Math.hypot(nodes[i].x - nodes[j].x, nodes[i].z - nodes[j].z); if (d < 9) { adj[i].push([j, d]); adj[j].push([i, d]); } }
  return (RG = { n: roads.length, nodes, adj });
}
function nearestNodes(G, x, z, k) { return G.nodes.map((p, i) => [i, Math.hypot(p.x - x, p.z - z)]).sort((a, b) => a[1] - b[1]).slice(0, k); }
export function roadRoute(sx, sz, tx, tz, avoid = null) {
  const G = roadGraph(); if (!G.nodes.length) return null;
  const S = nearestNodes(G, sx, sz, 4), T = new Map(nearestNodes(G, tx, tz, 4));
  // Dijkstra; the start nodes begin with their off-road distance (counted double), the goal adds its own
  const dist = new Float64Array(G.nodes.length).fill(Infinity), from = new Int32Array(G.nodes.length).fill(-1), heap = [];
  const push = (d, n) => { heap.push([d, n]); let c = heap.length - 1; while (c > 0) { const p = (c - 1) >> 1; if (heap[p][0] <= heap[c][0]) break; [heap[p], heap[c]] = [heap[c], heap[p]]; c = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let c = 0; for (;;) { const l = 2 * c + 1, r = l + 1; let m = c; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === c) break; [heap[m], heap[c]] = [heap[c], heap[m]]; c = m; } } return top; };
  for (const [n, d] of S) { dist[n] = d * 2; push(d * 2, n); }
  let best = -1, bestD = Infinity;
  while (heap.length) {
    const [d, n] = pop(); if (d > dist[n]) continue; if (d >= bestD) break;
    if (T.has(n) && d + T.get(n) * 2 < bestD) { bestD = d + T.get(n) * 2; best = n; }
    for (const [m, w0] of G.adj[n]) { const w = avoid && avoid.some(p => Math.hypot(G.nodes[m].x - p.x, G.nodes[m].z - p.z) < 12) ? w0 + 2000 : w0; if (d + w < dist[m]) { dist[m] = d + w; from[m] = n; push(d + w, m); } }
  }
  if (best < 0) return null;
  const chain = []; for (let n = best; n >= 0; n = from[n]) chain.push(G.nodes[n]);
  chain.reverse();
  // the legs on and off the road, searched properly when they're short
  const on = Math.hypot(chain[0].x - sx, chain[0].z - sz) < 450 ? vehiclePath(sx, sz, chain[0].x, chain[0].z, 3500, avoid) : null;
  const off = Math.hypot(chain.at(-1).x - tx, chain.at(-1).z - tz) < 450 ? vehiclePath(chain.at(-1).x, chain.at(-1).z, tx, tz, 3500, avoid) : null;
  return [...(on || [{ x: sx, z: sz }]), ...chain.map(p => ({ x: p.x, z: p.z })), ...(off ? off.slice(1) : [{ x: tx, z: tz }])];
}
