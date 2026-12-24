// Routes for vehicles: a 4 m grid where each cell has room for a 4x4 (no trees, walls or fences in the way, not too
// steep, not deep water). Roads cost less, so drivers keep to them when they can. Cells are tested as they're needed
// and remembered for the rest of the match.
import { heightAt, roadDist, WATER, PLAYX, PLAYZ, roads } from './terrain.js';
import { isFree, near } from './collide.js';
// the ground a 4x4 drives on: terrain, or a bridge deck / ramp above it
import { BRIDGES } from './layout.js';
const onBridge = (x, z) => BRIDGES.some(b => Math.abs(x - b.x) < b.w - 0.3 && Math.abs(z - b.z) < b.half + 30);
// what a wheel would rest on: the ground, or a deck, slab or quay up to 3 m above it. Not the top of a wall or a roof:
// a low building isn't somewhere to drive over
const gnd = (x, z) => {
  const h = heightAt(x, z), lim = Math.max(h, WATER) + 3.45; let g = h;
  for (const o of near(x - 0.6, z - 0.6, x + 0.6, z + 0.6)) {
    if (o.kind !== 'box' || o.y1 > lim || o.y1 <= g || o.noClimb || x + 0.6 <= o.x0 || x - 0.6 >= o.x1 || z + 0.6 <= o.z0 || z - 0.6 >= o.z1) continue;
    if (o.deck || (o.x1 - o.x0 >= 2 && o.z1 - o.z0 >= 2 && o.y1 - o.y0 < 2.6)) g = o.y1;
  }
  return g;
};

const G = 4, CELL = G;
let cache = new Map();
// a new match or map: forget the cells; the road network is worked out once per map (it takes a moment on the 20 km map)
export function clearVnav() { cache = new Map(); roadGraph(); }
// a building broke: drivers look at the cells around it again
export function forgetVnav(x0, z0, x1, z1) { if (RG) { RG.ok.clear(); RG.via.clear(); } for (let i = Math.floor(x0 / G) - 1; i <= Math.ceil(x1 / G) + 1; i++) for (let j = Math.floor(z0 / G) - 1; j <= Math.ceil(z1 / G) + 1; j++) cache.delete(key(i, j)); }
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
function clearLine(ax, az, bx, bz, r = 1.4) {
  const d = Math.hypot(bx - ax, bz - az), n = Math.ceil(d / 2);
  for (let s = 1; s < n; s++) { const t = s / n, x = ax + (bx - ax) * t, z = az + (bz - az) * t, g = gnd(x, z); if (g < WATER - 0.6 || !isFree(x, z, r, g + 0.55, g + 1.9)) return false; }
  return true;
}
const ROOM = 2.1; // stretches of road are checked with a little more room than a vehicle needs: corners of buildings beside them catch the wheels
// nearest open cell to a point (start and goal often sit beside a tree or a wall)
function nearestOpen(x, z, room = 0) {
  const i0 = Math.round(x / G), j0 = Math.round(z / G);
  for (let r = 0; r < 6; r++) for (let di = -r; di <= r; di++) for (let dj = -r; dj <= r; dj++) {
    if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
    const i = i0 + di, j = j0 + dj;
    if (open(i, j) && (!room || isFree(i * G, j * G, room, gnd(i * G, j * G) + 0.55, gnd(i * G, j * G) + 1.9))) return [i, j];
  }
  return room ? nearestOpen(x, z) : null;
}
const N8 = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [-1, -1, 1.414]];
export function vehiclePath(sx, sz, tx, tz, maxNodes = 6000, avoid = null, partial = false) {
  const s = nearestOpen(sx, sz), t = nearestOpen(tx, tz); if (!s || !t) return null;
  const tk = key(t[0], t[1]);
  const gS = new Map(), from = new Map(), heap = [];
  const h = (i, j) => Math.hypot(i - t[0], j - t[1]) * 0.85; // a little greedy: fewer cells searched on long detours
  const push = (f, k, i, j) => { heap.push([f, k, i, j]); let c = heap.length - 1; while (c > 0) { const p = (c - 1) >> 1; if (heap[p][0] <= heap[c][0]) break; [heap[p], heap[c]] = [heap[c], heap[p]]; c = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let c = 0; for (;;) { const l = 2 * c + 1, r = l + 1; let m = c; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === c) break; [heap[m], heap[c]] = [heap[c], heap[m]]; c = m; } } return top; };
  const sk = key(s[0], s[1]); gS.set(sk, 0); push(h(s[0], s[1]), sk, s[0], s[1]);
  let n = 0, best = sk, bestH = h(s[0], s[1]); const h0 = bestH;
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
  // couldn't get near it: nothing, or (when asked) the way to the nearest it could get, if that's a good deal nearer
  if (bestH > 6 && !(partial && h0 - bestH > 12)) return null;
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
  if (bestH > 6) out.partial = true;
  return out;
}

// ---------- long trips: shortest way along the road network (a graph of road pieces split where they meet),
// with short searched legs from the vehicle onto the roads and from the roads to the destination
let RG = null;
function roadGraph() {
  if (RG && RG.n === roads.length && RG.first === roads[0] && RG.last === roads.at(-1)) return RG;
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
  return (RG = { n: roads.length, first: roads[0], last: roads.at(-1), nodes, adj, ok: new Map(), via: new Map() });
}
function nearestNodes(G, x, z, k) { return G.nodes.map((p, i) => [i, Math.hypot(p.x - x, p.z - z)]).sort((a, b) => a[1] - b[1]).slice(0, k); }
// the stretch of road nearest a point: its two end nodes, how far along it the point is, and how far off it
function nearestEdge(G, x, z) {
  let best = null;
  for (let a = 0; a < G.nodes.length; a++) for (const [b, len] of G.adj[a]) {
    if (b < a || len < 1) continue;
    const A = G.nodes[a], B = G.nodes[b], dx = B.x - A.x, dz = B.z - A.z, t = Math.max(0, Math.min(1, ((x - A.x) * dx + (z - A.z) * dz) / (len * len)));
    const px = A.x + dx * t, pz = A.z + dz * t, d = Math.hypot(x - px, z - pz);
    if (!best || d < best.d) best = { a, b, t, len, d, x: px, z: pz };
  }
  return best;
}
let viaLeft = 0;
export function roadRoute(sx, sz, tx, tz, avoid = null, tries = 0) {
  const G = roadGraph(); if (!G.nodes.length) return null;
  if (!tries) viaLeft = 2;
  // where the trip can join the road network and leave it: the nearest junctions (the distance off the road counted
  // double), and, for a vehicle already on or by a road, either end of the stretch it's on (counted along the road, so a
  // vehicle halfway along a long road carries on to its far end rather than turning back to the nearer one)
  const S = nearestNodes(G, sx, sz, 4).map(([n, d]) => [n, d * 2, null]), T = new Map(nearestNodes(G, tx, tz, 4).map(([n, d]) => [n, [d * 2, null]]));
  const es = nearestEdge(G, sx, sz), et = nearestEdge(G, tx, tz);
  if (es && es.d < 8 && es.len >= 80) { const j = { x: es.x, z: es.z }; S.push([es.a, es.t * es.len + es.d * 2, j], [es.b, (1 - es.t) * es.len + es.d * 2, j]); }
  if (et && et.d < 20) { const j = { x: et.x, z: et.z }; for (const [n, c] of [[et.a, et.t * et.len + et.d * 2], [et.b, (1 - et.t) * et.len + et.d * 2]]) if (!T.has(n) || T.get(n)[0] > c) T.set(n, [c, j]); }
  // Dijkstra from the start nodes, each with what it costs to get onto it
  const dist = new Float64Array(G.nodes.length).fill(Infinity), from = new Int32Array(G.nodes.length).fill(-1), heap = [], join = new Map();
  const push = (d, n) => { heap.push([d, n]); let c = heap.length - 1; while (c > 0) { const p = (c - 1) >> 1; if (heap[p][0] <= heap[c][0]) break; [heap[p], heap[c]] = [heap[c], heap[p]]; c = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let c = 0; for (;;) { const l = 2 * c + 1, r = l + 1; let m = c; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === c) break; [heap[m], heap[c]] = [heap[c], heap[m]]; c = m; } } return top; };
  for (const [n, d, j] of S) if (d < dist[n]) { dist[n] = d; join.set(n, j); push(d, n); }
  let best = -1, bestD = Infinity;
  while (heap.length) {
    const [d, n] = pop(); if (d > dist[n]) continue; if (d >= bestD) break;
    if (T.has(n) && d + T.get(n)[0] < bestD) { bestD = d + T.get(n)[0]; best = n; }
    for (const [m, w0] of G.adj[n]) { const w = avoid && avoid.some(p => Math.hypot(G.nodes[m].x - p.x, G.nodes[m].z - p.z) < 12) ? w0 + 2000 : w0; if (d + w < dist[m]) { dist[m] = d + w; from[m] = n; push(d + w, m); } }
  }
  if (best < 0) return null;
  const ids = []; for (let n = best; n >= 0; n = from[n]) ids.push(n);
  ids.reverse(); const first = ids[0];
  // every stretch of road on the way is checked once for room to drive (a house or a wall can stand on a road): one
  // that's blocked gets a searched way round it, or if there is none it's left out and the trip planned again
  const chain = [G.nodes[ids[0]]];
  for (let k = 1; k < ids.length; k++) {
    const a = ids[k - 1], b = ids[k], key = Math.min(a, b) * 1e6 + Math.max(a, b);
    let ok = G.ok.get(key);
    if (ok === undefined) { ok = clearLine(G.nodes[a].x, G.nodes[a].z, G.nodes[b].x, G.nodes[b].z, ROOM); G.ok.set(key, ok); }
    if (!ok) {
      let via = G.via.get(key);
      if (via === undefined && viaLeft <= 0) { chain.push(G.nodes[b]); continue; } // enough searching for one trip: this stretch is looked at next time
      if (via === undefined) { viaLeft--; const P = vehiclePath(G.nodes[a].x, G.nodes[a].z, G.nodes[b].x, G.nodes[b].z, 3000); via = P && !P.partial ? { from: a, pts: P } : null; G.via.set(key, via); }
      if (!via) { if ((tries || 0) >= 4) return null; G.adj[a] = G.adj[a].filter(e => e[0] !== b); G.adj[b] = G.adj[b].filter(e => e[0] !== a); return roadRoute(sx, sz, tx, tz, avoid, (tries || 0) + 1); }
      const seg = via.from === a ? via.pts : [...via.pts].reverse();
      chain.push(...seg.slice(1, -1));
    }
    chain.push(G.nodes[b]);
  }
  // joined partway along a stretch of road, or leaving partway along one: those points are on the route too
  const sj = from[first] < 0 ? join.get(first) : null, tj = T.get(best)[1];
  // the part-stretches from where it joins the road to the first junction, and from the last junction to where it
  // leaves: checked the same way
  const leg = (a, b) => { if (clearLine(a.x, a.z, b.x, b.z, ROOM)) return []; const P = vehiclePath(a.x, a.z, b.x, b.z, 3000); return P && !P.partial ? P.slice(1, -1) : null; };
  if (sj) { const w = leg(sj, chain[0]); if (!w) return null; chain.unshift(sj, ...w); }
  if (tj) { const w = leg(chain.at(-1), tj); if (!w) return null; chain.push(...w, tj); }
  // the legs on and off the road, searched properly when they're short
  // a leg that can't be found isn't driven blind in a straight line: with no way onto the road there's no road route, and
  // with no way off it at the far end the route stops where the road gets nearest (the crew walk the rest)
  const d0 = Math.hypot(chain[0].x - sx, chain[0].z - sz), d1 = Math.hypot(chain.at(-1).x - tx, chain.at(-1).z - tz);
  const on = d0 < 20 && clearLine(sx, sz, chain[0].x, chain[0].z) ? [{ x: sx, z: sz }] : d0 < 600 ? vehiclePath(sx, sz, chain[0].x, chain[0].z, 6000, avoid) : null;
  if (!on || on.partial) return null;
  const off = d1 < 20 && clearLine(chain.at(-1).x, chain.at(-1).z, tx, tz) ? [chain.at(-1), { x: tx, z: tz }] : d1 < 600 ? vehiclePath(chain.at(-1).x, chain.at(-1).z, tx, tz, 6000, avoid, true) : null;
  // a junction right against a building or a wall: aim for the nearest spot beside it with room for the vehicle
  const room = p => { const i = Math.round(p.x / CELL), j = Math.round(p.z / CELL); if (open(i, j) && isFree(p.x, p.z, ROOM + 0.4, gnd(p.x, p.z) + 0.55, gnd(p.x, p.z) + 1.9)) return { x: p.x, z: p.z }; const c = nearestOpen(p.x, p.z, ROOM + 0.4); return c ? { x: c[0] * CELL, z: c[1] * CELL } : { x: p.x, z: p.z }; };
  const out = [...on, ...chain.map(room), ...(off ? off.slice(1) : [])];
  if (!off || off.partial) out.partial = true;
  return out;
}
