// Harrow Reach (the campaign's 60 km map): the land, roads, bridges, woods and towns as tiles stream in and out.
//
// The land is drawn at three levels: 2 km patches of the 64 m grid far away, 512 m patches of the 32 m grid within
// about 2 km, and the streamed 256 m tiles (a height every 4 m) within about 600 m. Each level has skirts so no gaps
// show where they meet. What stands on a tile is added by stream layers here: the solid buildings and street
// furniture of the towns (urban.js), bridges where a road crosses a river, the woods, bushes and rocks, and the
// drawing of the streets and the country roads.
import * as THREE from 'three';
import { detailize, KIND } from './detail.js';
import { H, NX, NZ, STEP, X0, Z0, heightAt, normalAt, roads, fbm, rng, WATER, riverDist, roadDist, paved, CHANNELS, townEdge, inSea } from './terrain.js';
import { addLayer, tiles, TILE, TS, TN, tkey } from './stream.js';
import { terrainMat, GEO, vegMat } from './world.js';
import { landColor as landCol, forest, lin } from './landcolor.js';
import { tileBuildings, solidify, unsolidify, tileStreet, dropStreet, placesNear, layoutPlace, URBAN } from './urban.js';
import { urbanAttach, updateUrban, streetMesh, disposeUrban } from './urbandraw.js';
import { realVegInit, addVegCell, dropVegCell, updateRealVeg, BAKED } from './realveg.js';
import { addBox, removeBox, addCyl, removeCyl } from './collide.js';
import { WORLD, initWorld, placeAt, riverDistW, townEdgeW } from './reach.js';
import { buildSite, dropSite, paveSites } from './sites.js';
import { initTraffic, updateTraffic, clearTraffic } from './traffic.js';

let WG = null;
// pavement over the land's colour (the ground under streets, squares and buildings is grey)
const ASPH = [0.29, 0.29, 0.28].map(lin), GRAV = [0.64, 0.61, 0.53].map(lin); // (linear, like the land colours)
const paveCol = (x, z, o) => { const pv = paved(x, z); if (!pv) return false; const c = pv === 1 || pv === 5 ? ASPH : GRAV; o[0] = c[0]; o[1] = c[1]; o[2] = c[2]; return true; };

// ---------------------------------------------------------------- the land
// a patch of land (n x n quads, step apart) with skirts; sample(x, z) its height, colour(a, b, x, z, h, o) its colour
const _o = [0, 0, 0];
function patchGeo(x0, z0, n, step, sample, skirt, colour) {
  const pos = [], col = [], nor = [], idx = [];
  // normals from the heights on either side (not from the triangles: those along an edge would lean into the skirt and
  // draw a dark line along every patch's border)
  const v = (x, z, drop, a, b) => { const h = sample(x, z); pos.push(x, h - drop, z); colour(a, b, x, z, h, _o); col.push(_o[0], _o[1], _o[2]);
    const hx = (sample(x + step, z) - sample(x - step, z)) / (2 * step), hz = (sample(x, z + step) - sample(x, z - step)) / (2 * step), l = Math.hypot(hx, 1, hz); nor.push(-hx / l, 1 / l, -hz / l); return pos.length / 3 - 1; };
  for (let b = 0; b <= n; b++) for (let a = 0; a <= n; a++) v(x0 + a * step, z0 + b * step, 0, a, b);
  for (let b = 0; b < n; b++) for (let a = 0; a < n; a++) { const p = a + b * (n + 1), q = p + 1, r = p + n + 1, s = r + 1; idx.push(p, r, q, q, r, s); }
  const edge = list => { for (let k = 0; k < list.length - 1; k++) { const [a1, b1] = list[k], [a2, b2] = list[k + 1], t1 = a1 + b1 * (n + 1), t2 = a2 + b2 * (n + 1);
    const d1 = v(x0 + a1 * step, z0 + b1 * step, skirt, a1, b1), d2 = v(x0 + a2 * step, z0 + b2 * step, skirt, a2, b2); idx.push(t1, t2, d1, t2, d2, d1, t1, d1, t2, t2, d1, d2); } };
  const L = []; for (let a = 0; a <= n; a++) L.push([a, 0]); edge(L); L.length = 0; for (let a = 0; a <= n; a++) L.push([a, n]); edge(L); L.length = 0;
  for (let b = 0; b <= n; b++) L.push([0, b]); edge(L); L.length = 0; for (let b = 0; b <= n; b++) L.push([n, b]); edge(L);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx); g.computeBoundingSphere();
  const m = new THREE.Mesh(g, terrainMat); m.receiveShadow = true; m.matrixAutoUpdate = false; return m;
}
const gridAt = (x, z) => { const i = Math.round((x - X0) / STEP), j = Math.round((z - Z0) / STEP); return H[Math.min(NX - 1, Math.max(0, i)) + Math.min(NZ - 1, Math.max(0, j)) * NX]; };
// far patches: the colour from the grid's own slope
const gridCol = (a, b, x, z, h, o) => { const e = STEP, hx = (gridAt(x + e, z) - gridAt(x - e, z)) / (2 * e), hz = (gridAt(x, z + e) - gridAt(x, z - e)) / (2 * e); landCol(x, z, h, 1 / Math.sqrt(1 + hx * hx + hz * hz), o); if (h > 0.5) paveCol(x, z, o); };
const BIGP = 2048, MIDP = 512, bigs = new Map(), mids = new Map();
const pk = (x, z, s) => (Math.floor(x / s) + 64) * 256 + (Math.floor(z / s) + 64);
function bigPatch(i, j) { const k = (i + 64) * 256 + (j + 64); let p = bigs.get(k); if (!p) bigs.set(k, p = { i, j, x: (i + 0.5) * BIGP, z: (j + 0.5) * BIGP, m: null }); return p; }
function midPatch(i, j) { const k = (i + 64) * 256 + (j + 64); let p = mids.get(k); if (!p) mids.set(k, p = { i, j, x: (i + 0.5) * MIDP, z: (j + 0.5) * MIDP, m: null }); return p; }
const tileMesh = new Map(); // tile key -> mesh of the close-up land
function nearTileMesh(t) {
  const sample = (x, z) => { const a = Math.round((x - t.x0) / TS), b = Math.round((z - t.z0) / TS); return t.h[Math.min(TN - 1, Math.max(0, a)) + Math.min(TN - 1, Math.max(0, b)) * TN]; };
  const colour = (a, b, x, z, h, o) => { const k = (a + b * TN) * 3; o[0] = t.c[k] / 255; o[1] = t.c[k + 1] / 255; o[2] = t.c[k + 2] / 255; if (h > 0.5) paveCol(x, z, o); };
  return patchGeo(t.x0, t.z0, TN - 1, TS, sample, 3, colour);
}
export const landStats = { big: 0, mid: 0, near: 0, farTrees: 0 };
const VIEW = { far: 10800, mid: 1900, near: 560 }; // (far: past the fog, so high up no water shows beyond the land)
let buildBudget = 0;
function updateLand(px, pz) {
  buildBudget = 2; const now = performance.now();
  let nb = 0, nm = 0, nn = 0;
  const bd = (x, z, s) => Math.max(0, Math.hypot(x - px, z - pz) - s * 0.71);
  const ri = Math.ceil(VIEW.far / BIGP) + 1, ci = Math.floor(px / BIGP), cj = Math.floor(pz / BIGP);
  for (let i = ci - ri; i <= ci + ri; i++) for (let j = cj - ri; j <= cj + ri; j++) {
    if (Math.abs((i + 0.5) * BIGP) > 30400 || Math.abs((j + 0.5) * BIGP) > 30400) continue;
    const p = bigPatch(i, j), d = bd(p.x, p.z, BIGP);
    if (d > VIEW.far) { if (p.m) p.m.visible = false; continue; }
    const split = d < VIEW.mid;
    if (!split) {
      if (!p.m) { p.m = patchGeo(i * BIGP, j * BIGP, BIGP / 64, 64, gridAt, 12, gridCol); WG.add(p.m); }
      if (p.m) { p.m.visible = true; nb++; }
      continue;
    }
    if (p.m) p.m.visible = false;
    // within reach: its sixteen middle patches, each split into its four tiles close up
    for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) {
      const mi = i * 4 + a, mj = j * 4 + b, q = midPatch(mi, mj), dm = bd(q.x, q.z, MIDP); q.used = now;
      const near = dm < VIEW.near && [0, 1].every(u => [0, 1].every(v => { const t = tiles.get(tkey(mi * 2 + u, mj * 2 + v)); return t && t.h; }));
      if (near) {
        for (let u = 0; u < 2; u++) for (let v = 0; v < 2; v++) { const tk = tkey(mi * 2 + u, mj * 2 + v), t = tiles.get(tk); if (!tileMesh.has(tk) && buildBudget-- > 0) { const m = nearTileMesh(t); m.visible = false; WG.add(m); tileMesh.set(tk, m); t.data.land = m; } }
        const all = [0, 1].every(u => [0, 1].every(v => tileMesh.has(tkey(mi * 2 + u, mj * 2 + v))));
        for (let u = 0; u < 2; u++) for (let v = 0; v < 2; v++) { const m = tileMesh.get(tkey(mi * 2 + u, mj * 2 + v)); if (m) m.visible = all; }
        if (all) { if (q.m) q.m.visible = false; nn += 4; continue; }
      }
      for (let u = 0; u < 2; u++) for (let v = 0; v < 2; v++) { const m = tileMesh.get(tkey(mi * 2 + u, mj * 2 + v)); if (m) m.visible = false; }
      if (!q.m) { q.m = patchGeo(mi * MIDP, mj * MIDP, MIDP / STEP, STEP, gridAt, 6, gridCol); WG.add(q.m); }
      if (q.m) { q.m.visible = true; nm++; }
    }
  }
  // free middle patches whose big patch hasn't been split up for a while (a big patch near you is drawn as its sixteen
  // middle ones, even those well out: freeing them by their own distance left holes the water showed through)
  for (const [k, q] of mids) if (q.m && now - (q.used || 0) > 4000) { WG.remove(q.m); q.m.geometry.dispose(); q.m = null; mids.delete(k); }
  for (const [k, m] of tileMesh) { const t = tiles.get(k); if (!t || bd(t.cx, t.cz, TILE) > VIEW.near + 500) { WG.remove(m); m.geometry.dispose(); tileMesh.delete(k); if (t) t.data.land = null; } }
  landStats.big = nb; landStats.mid = nm; landStats.near = nn;
  return buildBudget < 0;
}

// ---------------------------------------------------------------- bridges where roads cross rivers
let BRIDGES = null;
function findBridges() {
  BRIDGES = [];
  for (const rd of WORLD.roads) for (let k = 0; k < rd.pts.length - 1; k++) {
    const a = rd.pts[k], b = rd.pts[k + 1];
    for (const ch of CHANNELS) {
      if (Math.max(a.x, b.x) > ch.x1 - 40) continue;
      const s0 = Math.sign(a.z - ch.z(a.x)), s1 = Math.sign(b.z - ch.z(b.x)); if (s0 === s1) continue;
      let lo = 0, hi = 1; for (let n = 0; n < 24; n++) { const m = (lo + hi) / 2, x = a.x + (b.x - a.x) * m, z = a.z + (b.z - a.z) * m; if (Math.sign(z - ch.z(x)) === s0) lo = m; else hi = m; }
      const x = a.x + (b.x - a.x) * lo, zr = ch.z(x);
      if (inSea(x, zr) || BRIDGES.some(o => Math.hypot(o.x - x, o.z - zr) < 60)) continue;
      BRIDGES.push({ x: Math.round(x), z: zr, w: rd.w, half: Math.round(20 * ch.w), road: rd, ch });
    }
  }
}
// a bridge runs north-south across the river (rivers here flow west), a deck at road level with ramps down each bank
function buildBridge(br, made) {
  const { x, z: zr, half } = br, w = Math.max(3, br.w), CONC = 0x8e8a82;
  const gnd = z => Math.max(heightAt(x - w, z), heightAt(x + w, z), heightAt(x, z));
  const deckH = Math.max(3.2, gnd(zr - half), gnd(zr + half)) + 0.1;
  const B = (a, b, c, d, e, f, col, o) => { const bx = addBox({ x0: a, x1: b, y0: c, y1: d, z0: e, z1: f, mat: 'concrete', col, ...o }); made.boxes.push(bx); return bx; };
  for (let dz = -half; dz < half; dz += 2) B(x - w, x + w, deckH - 0.4, deckH, zr + dz, zr + dz + 2, CONC, { deck: true });
  for (const s of [-1, 1]) for (let k = 0; k < 60; k++) { const z = zr + s * (half + k + 0.5), g = gnd(z), top = deckH - (k + 1) * 0.12; if (top <= g + 0.04) break; B(x - w, x + w, Math.min(g - 0.4, top - 0.3), top, z - 0.5, z + 0.5, CONC); }
  for (const s of [-1, 1]) B(x + s * w - 0.25, x + s * w + 0.25, deckH, deckH + 1.05, zr - half, zr + half, 0x9a968c, { noClimb: true });
  for (const dz of [-half * 0.5, 0, half * 0.5]) B(x - w + 0.4, x + w - 0.4, -7, deckH - 0.4, zr + dz - 0.8, zr + dz + 0.8, CONC, { noClimb: true });
  made.roads.push(roads.push({ ax: x, az: zr - half - 60, bx: x, bz: zr + half + 60, w, bridge: true }) - 1);
}

// ---------------------------------------------------------------- roads drawn as ribbons on the land
const TAR = new THREE.Color(0x55534e), DIRT = new THREE.Color(0x8a7a60), VERGE = new THREE.Color(0x7a6e56), LINE = new THREE.Color(0xd8d4c4);
const roadMat = detailize(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0, flatShading: true, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }), KIND.road);
function roadMesh(t) {
  const x0 = t.x0, x1 = x0 + TILE, z0 = t.z0, z1 = z0 + TILE, P = [], N = [], C = [], idx = [];
  const quad = (a, b, c, d, col) => { const o = P.length / 3; P.push(...a, ...b, ...c, ...d); for (let k = 0; k < 4; k++) { N.push(0, 1, 0); C.push(col.r, col.g, col.b); } idx.push(o, o + 1, o + 2, o, o + 2, o + 3); };
  for (const r of roads) {
    if (r.city || r.bridge) continue;
    if (Math.max(r.ax, r.bx) < x0 - 10 || Math.min(r.ax, r.bx) > x1 + 10 || Math.max(r.az, r.bz) < z0 - 10 || Math.min(r.az, r.bz) > z1 + 10) continue;
    const L = Math.hypot(r.bx - r.ax, r.bz - r.az); if (L < 1) continue;
    const dx = (r.bx - r.ax) / L, dz = (r.bz - r.az) / L, nx = -dz, nz = dx, n = Math.ceil(L / 4), w = r.w + 0.3, c = r.w >= 3.4 ? TAR : DIRT;
    for (let k = 0; k < n; k++) {
      const t0 = k * L / n, t1 = Math.min(L, (k + 1) * L / n + 0.3), ax = r.ax + dx * t0, az = r.az + dz * t0, bx = r.ax + dx * t1, bz = r.az + dz * t1, mx = (ax + bx) / 2, mz = (az + bz) / 2;
      if (mx < x0 || mx >= x1 || mz < z0 || mz >= z1) continue;
      if (paved(mx, mz) === 1 && r.join !== true) continue;
      const p = (x, z, up) => [x, heightAt(x, z) + up, z];
      quad(p(ax - nx * (w + 0.9), az - nz * (w + 0.9), 0.06), p(ax + nx * (w + 0.9), az + nz * (w + 0.9), 0.06), p(bx + nx * (w + 0.9), bz + nz * (w + 0.9), 0.06), p(bx - nx * (w + 0.9), bz - nz * (w + 0.9), 0.06), VERGE);
      quad(p(ax - nx * w, az - nz * w, 0.09), p(ax + nx * w, az + nz * w, 0.09), p(bx + nx * w, bz + nz * w, 0.09), p(bx - nx * w, bz - nz * w, 0.09), c);
      if (r.w >= 4.4 && k % 3 === 0) quad(p(ax - nx * 0.1, az - nz * 0.1, 0.11), p(ax + nx * 0.1, az + nz * 0.1, 0.11), p(bx + nx * 0.1, bz + nz * 0.1, 0.11), p(bx - nx * 0.1, bz - nz * 0.1, 0.11), LINE);
    }
  }
  if (!P.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  g.setIndex(idx); g.computeBoundingSphere();
  const m = new THREE.Mesh(g, roadMat); m.receiveShadow = true; m.matrixAutoUpdate = false; return m;
}

// ---------------------------------------------------------------- woods, bushes and rocks of a tile
function treeOK(x, z, h) { return h > WATER + 1.2 && riverDist(x, z) > 16 && roadDist(x, z) > 2.5 && normalAt(x, z).y > 0.74 && !paved(x, z) && townEdge(x, z) < -30; }
function growTile(t) {
  const r = rng(t.i * 7919 + t.j * 104729 + 99), trees = [], bushes = [], rocks = [], cyls = [];
  for (let k = 0; k < 1400; k++) {
    const x = t.x0 + r() * TILE, z = t.z0 + r() * TILE, f = forest(x, z);
    const dens = f > 0.27 ? 0.95 : f > 0.2 ? 0.42 : f > 0.12 ? 0.05 : 0.004;
    if (r() > dens) continue;
    const h = heightAt(x, z); if (!treeOK(x, z, h)) continue;
    const pine = fbm(x * 0.006, z * 0.006, 2) + (h > 70 ? 0.35 : 0) > -0.05, s = 0.7 + r() * 0.8, q = r();
    const kind = pine ? (q < 0.7 ? 'spruce' : 'pine') : (q < 0.22 ? 'birch' : q < 0.25 ? 'dead' : 'broad');
    const tr = { x, y: h, z, s, rot: r() * 6.28, pine, kind, tint: r() }; trees.push(tr);
    cyls.push(addCyl({ x, z, r: 0.26 * s + 0.06, y0: h - 1, y1: h + (pine ? 3.2 : 3.6) * s, mat: 'wood', tree: true }));
  }
  for (let k = 0; k < 900; k++) {
    const x = t.x0 + r() * TILE, z = t.z0 + r() * TILE, f = forest(x, z), rd = riverDist(x, z);
    const dens = f > 0.05 && f < 0.24 ? 0.75 : f >= 0.24 ? 0.25 : rd < 45 ? 0.35 : 0.03;
    if (r() > dens) continue;
    const h = heightAt(x, z); if (h < WATER + 0.4 || roadDist(x, z) < 1.2 || normalAt(x, z).y < 0.8 || paved(x, z) || townEdge(x, z) > -30) continue;
    bushes.push({ x, y: h, z, s: 0.6 + r() * 1.0, rot: r() * 6.28, tint: r(), bush: true });
  }
  for (let k = 0; k < 320; k++) {
    const x = t.x0 + r() * TILE, z = t.z0 + r() * TILE, h = heightAt(x, z), n = normalAt(x, z);
    if (r() > (n.y < 0.85 ? 0.5 : 0.02) || h < WATER + 0.3 || roadDist(x, z) < 2 || paved(x, z) || townEdge(x, z) > -30) continue;
    const s = 0.5 + Math.pow(r(), 2.5) * 3.4; rocks.push({ x, y: h, z, s, rot: r() * 6.28 });
    if (s > 0.8) cyls.push(addCyl({ x, z, r: s * 0.85, y0: h - 1, y1: h + s * 0.75, mat: 'rock', walk: s > 1.4 }));
  }
  // the trees planted along the streets and in the parks and gardens
  for (const p of placesNear(t.x0, t.x0 + TILE, t.z0, t.z0 + TILE)) for (const tr of layoutPlace(p).trees) if (tr.x >= t.x0 && tr.x < t.x0 + TILE && tr.z >= t.z0 && tr.z < t.z0 + TILE) trees.push({ x: tr.x, y: p.h, z: tr.z, s: tr.s, rot: (tr.x * 7.1 + tr.z) % 6.28, pine: tr.kind === 'pine', kind: tr.kind, tint: (tr.x * 3.7) % 1 });
  t.data.veg = { cell: addVegCell(t.cx, t.cz, trees, bushes), cyls, rocks: rocks.length ? rockMesh(rocks, trees.filter(q => q.kind === 'dead')) : null };
  if (t.data.veg.rocks) WG.add(t.data.veg.rocks);
}
let ROCK = null, DEAD = null;
function rockMesh(rocks, dead) {
  ROCK ||= GEO.rock(); DEAD ||= GEO.dead();
  const g = new THREE.Group(), o = new THREE.Object3D(), c = new THREE.Color(1, 1, 1);
  const m = new THREE.InstancedMesh(ROCK, vegMat, rocks.length);
  rocks.forEach((t, i) => { o.position.set(t.x, t.y - t.s * 0.25, t.z); o.rotation.set(t.rot * 0.3, t.rot, 0); o.scale.setScalar(t.s); o.updateMatrix(); m.setMatrixAt(i, o.matrix); m.setColorAt(i, c); });
  m.castShadow = true; m.receiveShadow = true; m.computeBoundingSphere(); g.add(m);
  if (dead.length) { const d = new THREE.InstancedMesh(DEAD, vegMat, dead.length); dead.forEach((t, i) => { o.position.set(t.x, t.y - 0.2, t.z); o.rotation.set(0, t.rot, 0); o.scale.setScalar(t.s); o.updateMatrix(); d.setMatrixAt(i, o.matrix); d.setColorAt(i, c); }); d.castShadow = true; d.computeBoundingSphere(); g.add(d); }
  return g;
}
function dropGrow(t) {
  const v = t.data.veg; if (!v) return;
  dropVegCell(v.cell); for (const c of v.cyls) removeCyl(c);
  if (v.rocks) { WG.remove(v.rocks); v.rocks.traverse(o => { if (o.isInstancedMesh) o.dispose(); }); }
  t.data.veg = null;
}

// ---------------------------------------------------------------- the layers
let registered = false;
function registerLayers() {
  if (registered) return; registered = true;
  // 1: the towns: buildings solid, kerbs, lamps and street trees
  addLayer({ name: 'urban', order: 10,
    add: t => { const recs = tileBuildings(t, TILE); for (const rec of recs) solidify(rec); t.data.bld = recs; t.data.street = tileStreet(t, TILE); },
    drop: t => { for (const rec of t.data.bld || []) unsolidify(rec); if (t.data.street) dropStreet(t.data.street); t.data.bld = null; t.data.street = null; } });
  // 2: bridges
  addLayer({ name: 'bridges', order: 15,
    add: t => { if (!BRIDGES) findBridges(); const made = { boxes: [], roads: [] }; for (const br of BRIDGES) if (br.x >= t.x0 && br.x < t.x0 + TILE && br.z >= t.z0 && br.z < t.z0 + TILE) buildBridge(br, made); t.data.bridge = made; },
    drop: t => { const m = t.data.bridge; if (!m) return; for (const b of m.boxes) removeBox(b); t.data.bridge = null; } });
  // 2b: headquarters, airfields, depots, outposts
  addLayer({ name: 'sites', order: 16,
    add: t => { t.data.sites = []; for (const st of WORLD.sites) if (st.x >= t.x0 && st.x < t.x0 + TILE && st.z >= t.z0 && st.z < t.z0 + TILE) { const m = buildSite(st); if (m.mesh) WG.add(m.mesh); t.data.sites.push(m); } },
    drop: t => { for (const m of t.data.sites || []) dropSite(m); t.data.sites = null; } });
  // 3: woods, bushes, rocks
  addLayer({ name: 'veg', order: 20, add: growTile, drop: dropGrow });
  // 4: drawing the streets and the country roads
  addLayer({ name: 'draw', order: 30,
    add: t => { const s = streetMesh(t, TILE, placesNear); const rm = roadMesh(t); t.data.draw = [s.ground, s.solid, rm].filter(Boolean); for (const m of t.data.draw) { m.receiveShadow = true; WG.add(m); } if (s.solid) s.solid.castShadow = true; },
    drop: t => { for (const m of t.data.draw || []) { WG.remove(m); m.geometry.dispose(); } t.data.draw = null; } });
}
// ---------------------------------------------------------------- the far woods
// Past the streamed tiles (about 2 km) the woods go on as flat pictures turned to face you: the same baked pictures of
// the same trees the nearer cards use, planted by the same rules, a little thinner and a little wider to make up for
// it. They start just where the tiles' own trees stop, so a wood doesn't appear out of bare hillside as you fly at it.
const FARF = new Map(), FF_STEP = 13;
let FFMAT = null;
function ffMats() {
  if (FFMAT || !BAKED.on) return FFMAT;
  FFMAT = { near: { value: 1800 } };
  // one picture standing (turned to face you) and one lying across the crown (the view from above), as on the cards
  const geo = new THREE.BufferGeometry(), P = [-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0, -0.5, 0.42, 0.5, 0.5, 0.42, 0.5, 0.5, 0.42, -0.5, -0.5, 0.42, -0.5];
  geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(24).fill(0).map((_, k) => k % 3 === 1 ? 1 : 0), 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 0.5, 0, 0.5, 1, 0, 1, 0.5, 0.5, 1, 0.5, 1, 1, 0.5, 1], 2)); geo.setAttribute('ffFlat', new THREE.Float32BufferAttribute([0, 0, 0, 0, 1, 1, 1, 1], 1));
  geo.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
  FFMAT.geo = geo; FFMAT.mat = {};
  for (const sp of ['oak', 'pine', 'spruce']) {
    const m = new THREE.MeshStandardMaterial({ map: BAKED[sp], alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.92, color: new THREE.Color(1.15, 1.15, 1.15) });
    m.onBeforeCompile = sh => {
      sh.uniforms.ffNear = FFMAT.near;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vFFW; attribute float ffFlat;')
        .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3( 0.0, 1.0, 0.0 );')
        .replace('#include <project_vertex>', `vec3 ffC = ( modelMatrix * vec4( instanceMatrix[3].xyz, 1.0 ) ).xyz;
  vec3 ffR = normalize( vec3( viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0] ) );
  float ffSx = length( instanceMatrix[0].xyz ), ffSy = length( instanceMatrix[1].xyz );
  vec3 ffW = ffC + ( ffFlat > 0.5 ? vec3( position.x * ffSx, position.y * ffSy, position.z * ffSx ) : ffR * position.x * ffSx + vec3( 0.0, position.y * ffSy, 0.0 ) );
  vFFW = ffW; vec4 mvPosition = viewMatrix * vec4( ffW, 1.0 ); gl_Position = projectionMatrix * mvPosition;`);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vFFW; uniform float ffNear;')
        .replace('void main() {', 'void main() {\n if ( distance( vFFW.xz, cameraPosition.xz ) < ffNear ) discard;');
    };
    m.customProgramCacheKey = () => 'farwood'; FFMAT.mat[sp] = m;
  }
  return FFMAT;
}
const bil = (x, z) => { const fx = (x - X0) / STEP, fz = (z - Z0) / STEP, i = Math.max(0, Math.min(NX - 2, Math.floor(fx))), j = Math.max(0, Math.min(NZ - 2, Math.floor(fz))), u = fx - i, v = fz - j, k = i + j * NX;
  return (H[k] * (1 - u) + H[k + 1] * u) * (1 - v) + (H[k + NX] * (1 - u) + H[k + NX + 1] * u) * v; };
function farWood(i, j) {
  const F = ffMats(); if (!F) return null;
  const r = rng(i * 7349 + j * 91573 + 5), lists = { oak: [], pine: [], spruce: [] }, x0 = i * BIGP, z0 = j * BIGP, n = BIGP / FF_STEP;
  for (let b = 0; b < n; b++) for (let a = 0; a < n; a++) {
    const x = x0 + (a + r()) * FF_STEP, z = z0 + (b + r()) * FF_STEP, f = forest(x, z), q = r(), s0 = r(), tint = r();
    const dens = f > 0.27 ? 0.95 : f > 0.2 ? 0.42 : f > 0.12 ? 0.05 : 0;
    if (q > dens) continue;
    const h = bil(x, z); if (h < WATER + 1.2) continue;
    const hx = (bil(x + 32, z) - bil(x - 32, z)) / 64, hz = (bil(x, z + 32) - bil(x, z - 32)) / 64; if (1 / Math.sqrt(1 + hx * hx + hz * hz) < 0.74) continue;
    if (riverDistW(x, z) < 16 || townEdgeW(x, z) > -30) continue;
    const pine = fbm(x * 0.006, z * 0.006, 2) + (h > 70 ? 0.35 : 0) > -0.05, k = (q * 7.31) % 1;
    const sp = pine ? (k < 0.7 ? 'spruce' : 'pine') : 'oak';
    lists[sp].push([x, h, z, 0.7 + s0 * 0.8, tint]);
  }
  const g = new THREE.Group(), o = new THREE.Object3D(), c = new THREE.Color();
  for (const sp of ['oak', 'pine', 'spruce']) {
    const L = lists[sp]; if (!L.length) continue;
    const [w, ht] = BAKED.size[sp], sc = sp === 'pine' ? 0.72 : sp === 'spruce' ? 0.88 : 0.75;
    const m = new THREE.InstancedMesh(F.geo, F.mat[sp], L.length);
    L.forEach(([x, y, z, s, t], k) => { o.position.set(x, y - 0.2, z); o.scale.set(w * s * sc * 0.82, ht * s * sc, 1); o.updateMatrix(); m.setMatrixAt(k, o.matrix);
      c.setRGB(0.86 + t * 0.24, 0.88 + t * 0.2, 0.84 + t * 0.16); m.setColorAt(k, c); });
    landStats.farTrees += L.length;
    m.computeBoundingSphere(); m.boundingSphere = new THREE.Sphere(new THREE.Vector3(x0 + BIGP / 2, 60, z0 + BIGP / 2), BIGP * 0.8); m.frustumCulled = true; m.matrixAutoUpdate = false; g.add(m);
  }
  return g;
}
const FF_FAR = 7000;
function updateFarWood(px, pz, view) {
  if (!ffMats()) return;
  FFMAT.near.value = 1700 * view - 120; // where the tiles' own trees stop (realveg.js FAR)
  let built = 0; const ri = Math.ceil(FF_FAR / BIGP) + 1, ci = Math.floor(px / BIGP), cj = Math.floor(pz / BIGP);
  for (let i = ci - ri; i <= ci + ri; i++) for (let j = cj - ri; j <= cj + ri; j++) {
    if (Math.abs((i + 0.5) * BIGP) > 30400 || Math.abs((j + 0.5) * BIGP) > 30400) continue;
    const k = (i + 64) * 256 + (j + 64), d = Math.max(0, Math.hypot((i + 0.5) * BIGP - px, (j + 0.5) * BIGP - pz) - BIGP * 0.71);
    let e = FARF.get(k);
    if (d < FF_FAR * view) { if (!e && built < 1) { built++; e = { g: farWood(i, j) }; FARF.set(k, e); if (e.g) WG.add(e.g); } if (e?.g) e.g.visible = true; }
    else if (e) { if (d > FF_FAR * view + 1500) { if (e.g) { WG.remove(e.g); e.g.traverse(m => { if (m.isInstancedMesh) { landStats.farTrees -= m.count; m.dispose(); } }); } FARF.delete(k); } else if (e.g) e.g.visible = false; }
  }
  return built > 0;
}

// ---------------------------------------------------------------- building, updating, freeing
let water = null;
export function buildReach(group) {
  WG = group; initWorld(); registerLayers(); urbanAttach(group); realVegInit(group); initTraffic(group); paveSites(WORLD);
  const wg = new THREE.PlaneGeometry(61000, 61000, 1, 1); wg.rotateX(-Math.PI / 2);
  water = new THREE.Mesh(wg, waterMat());
  water.position.y = WATER - 0.05; water.receiveShadow = true; group.add(water);
  bigs.clear(); mids.clear(); tileMesh.clear();
}
// The sea is one big sheet at sea level under the whole map. From far off (or from high up) the screen can't tell apart
// depths a few metres apart, so low land near the water used to flicker with stripes of sea showing through it. The
// sheet now leaves out, past the close-up land, wherever the far land stands clear of the water: a small map of the
// land's height (the same 32 m grid the far land is drawn from) tells it where.
function waterMat() {
  const d = new Uint8Array(NX * NZ);
  for (let k = 0; k < d.length; k++) d[k] = Math.max(0, Math.min(255, Math.round((H[k] - WATER) * 16 + 128)));
  const tex = new THREE.DataTexture(d, NX, NZ, THREE.LuminanceFormat, THREE.UnsignedByteType);
  tex.unpackAlignment = 1; tex.magFilter = tex.minFilter = THREE.LinearFilter; tex.generateMipmaps = false; tex.needsUpdate = true;
  const m = new THREE.MeshStandardMaterial({ color: 0x3f6a6e, roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.84 });
  m.onBeforeCompile = s => {
    s.uniforms.tLandH = { value: tex }; s.uniforms.landOrg = { value: new THREE.Vector4(X0, Z0, STEP * NX, STEP * NZ) };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWWP;').replace('#include <fog_vertex>', '#include <fog_vertex>\n vWWP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWWP; uniform sampler2D tLandH; uniform vec4 landOrg;')
      .replace('void main() {', 'void main() {\n if (distance(vWWP.xz, cameraPosition.xz) > 520.0) { vec2 uv = (vWWP.xz - landOrg.xy) / landOrg.zw + 0.5 / vec2(' + NX + '.0, ' + NZ + '.0); if (texture2D(tLandH, uv).r * 255.0 > 128.0 + 0.5 * 16.0) discard; }');
  };
  m.customProgramCacheKey = () => 'reachsea';
  return m;
}
// lay out the settlements within sight (one a call, nearest first) so their skylines show from afar
let layT = 0;
function layoutNear(px, pz, dt) {
  layT -= dt; if (layT > 0) return; layT = 0.5;
  const todo = WORLD.places.filter(p => !URBAN.places.has(p.id) && Math.hypot(p.x - px, p.z - pz) < 7000 + p.r).sort((a, b) => Math.hypot(a.x - px, a.z - pz) - Math.hypot(b.x - px, b.z - pz));
  if (todo[0]) layoutPlace(todo[0]);
}
const THROTTLE = { t: 9, x: 1e9, z: 1e9, v: 1, busy: true };
export function updateReach(px, pz, view = 1, dt = 0.016) {
  if (!WG) return 0;
  layoutNear(px, pz, dt);
  // the land and building scans walk every cell, so run them when the eye has moved, every 0.2 s, or while work is pending
  const T = THROTTLE; T.t += dt;
  if (T.busy || T.t > 0.2 || Math.hypot(px - T.x, pz - T.z) > 6 || view !== T.v) {
    T.t = 0; T.x = px; T.z = pz; T.v = view;
    T.busy = updateLand(px, pz) | updateUrban(px, pz, view) | updateFarWood(px, pz, view);
  }
  updateTraffic(dt, px, pz);
  return updateRealVeg(px, pz, view, performance.now() / 1000);
}
export function disposeReach() { clearTraffic(); disposeUrban(); bigs.clear(); mids.clear(); tileMesh.clear(); FARF.clear(); WG = null; water = null; BRIDGES = null; }
export { forest, placeAt };
// (a self-check: which level of the land is drawn at a point, or null where nothing is)
export function _landAt(x, z) {
  const b = bigs.get(pk(x, z, BIGP)); if (b?.m?.visible) return 'big';
  const q = mids.get(pk(x, z, MIDP)); if (q?.m?.visible) return 'mid';
  for (const [k, m] of tileMesh) { if (!m.visible) continue; const t = tiles.get(k); if (t && x >= t.x0 && x < t.x0 + TILE && z >= t.z0 && z < t.z0 + TILE) return 'near'; }
  return null;
}
export function _landDebug(x, z) {
  const b = bigs.get(pk(x, z, BIGP)), q = mids.get(pk(x, z, MIDP));
  return { big: b ? { i: b.i, j: b.j, has: !!b.m, vis: b.m?.visible } : null, mid: q ? { i: q.i, j: q.j, has: !!q.m, vis: q.m?.visible } : null, last: THROTTLE };
}
