// Drawing for Calder Basin: the city's buildings, streets, pavements, quays and bridges, and the countryside roads.
// Buildings are drawn per cell: far away each is one block with its windows painted on (a shader works them out from
// the wall, so they line up with the real ones), close up every wall, floor and stair is drawn from its collision boxes.
import * as THREE from 'three';
import { detailize, KIND } from './detail.js';
import { BUILDINGS, CITY, CITYDRAW, cellOf, bays } from './basin.js';
import { TOWN_H, heightAt, roads, townEdge } from './terrain.js';

const NEAR = 210, SHELL_FAR = 6000, GROUND_FAR = 2400, ROAD_FAR = 700;
const SUP = 480; // shells and the ground are merged in 480 m cells
const supOf = (x, z) => Math.floor((x + 3360) / SUP) * 1000 + Math.floor((z + 3360) / SUP);

// ---------- materials: vertex colours, and painted windows where a face asks for them (aFac.y = bay width)
function facadeMat(opts) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0, ...opts });
  m.onBeforeCompile = sh => {
    sh.vertexShader = 'attribute vec4 aFac;\nattribute float aTop;\nvarying vec4 vFac;\nvarying float vTop;\nvarying vec3 vWP;\nvarying vec3 vWN;\n' +
      sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vFac = aFac; vTop = aTop; vWP = (modelMatrix * vec4(position, 1.0)).xyz; vWN = normal;');
    sh.fragmentShader = 'varying vec4 vFac;\nvarying float vTop;\nvarying vec3 vWP;\nvarying vec3 vWN;\nfloat wHash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }\n' +
      sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
  float glass = 0.0;
  if (vFac.y > 0.5 && abs(vWN.y) < 0.5 && vWP.y < vTop) {
    float along = abs(vWN.x) > 0.5 ? vWP.z : vWP.x;
    float u = (along - vFac.x) / vFac.y, fb = fract(u), bi = floor(u);
    float hh = vWP.y - vFac.w, fl = floor(hh / vFac.z), fv = hh - fl * vFac.z;
    float hw = min(0.8, vFac.y * 0.5 - 0.4) / vFac.y, fw = hw + 0.09 / vFac.y;
    float inW = step(abs(fb - 0.5), hw) * step(0.9, fv) * step(fv, 2.4);
    float inF = step(abs(fb - 0.5), fw) * step(0.83, fv) * step(fv, 2.47);
    float sill = step(abs(fb - 0.5), fw + 0.05 / vFac.y) * step(0.78, fv) * step(fv, 0.9);
    float h = wHash(vec2(bi, fl) + vFac.xw * 0.013);
    vec3 gl = mix(vec3(0.10, 0.13, 0.16), vec3(0.24, 0.27, 0.30), h);
    if (h > 0.82) gl = vec3(0.42, 0.38, 0.30); // curtains
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.80, 0.78, 0.72), max(inF - inW, sill));
    diffuseColor.rgb = mix(diffuseColor.rgb, gl, inW);
    glass = inW;
    // a darker band along the ground floor
    diffuseColor.rgb *= 1.0 - 0.18 * step(hh, 0.6);
  }`).replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor = mix(roughnessFactor, 0.18, glass);');
  };
  m.customProgramCacheKey = () => 'cc-facade';
  return detailize(m, KIND.wall, 'glass');
}
const bldMat = facadeMat({ flatShading: true });
const groundMat = detailize(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0, flatShading: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), KIND.road);
const solidMat = detailize(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0, flatShading: true }), KIND.mixed);

// ---------- a geometry builder: boxes and flat quads with a colour and window info per face
class Geo {
  constructor(fac) { this.p = []; this.n = []; this.c = []; this.i = []; this.fac = fac ? [] : null; this.top = fac ? [] : null; }
  quad(a, b, c, d, nx, ny, nz, col, f) {
    const o = this.p.length / 3;
    this.p.push(...a, ...b, ...c, ...d);
    for (let k = 0; k < 4; k++) { this.n.push(nx, ny, nz); this.c.push(col.r, col.g, col.b); if (this.fac) { this.fac.push(f ? f[0] : 0, f ? f[1] : 0, f ? f[2] : 3, f ? f[3] : 0); this.top.push(f ? f[4] : 0); } }
    this.i.push(o, o + 1, o + 2, o, o + 2, o + 3);
  }
  // faces: an optional function (side) => window info [start, bay, fh, fl, top] or null; skip: sides not to draw
  box(x0, x1, y0, y1, z0, z1, col, faces, skip) {
    const F = s => faces ? faces(s) : null;
    if (!skip?.includes('+x')) this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], 1, 0, 0, col, F('E'));
    if (!skip?.includes('-x')) this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], -1, 0, 0, col, F('W'));
    if (!skip?.includes('+y')) this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], 0, 1, 0, col, null);
    if (!skip?.includes('-y')) this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], 0, -1, 0, col, null);
    if (!skip?.includes('+z')) this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], 0, 0, 1, col, F('N'));
    if (!skip?.includes('-z')) this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], 0, 0, -1, col, F('S'));
  }
  // a flat rectangle lying on the ground at height y
  flat(x0, x1, z0, z1, y, col) { this.quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], 0, 1, 0, col, null); }
  get empty() { return !this.i.length; }
  mesh(mat) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    if (this.fac) { g.setAttribute('aFac', new THREE.Float32BufferAttribute(this.fac, 4)); g.setAttribute('aTop', new THREE.Float32BufferAttribute(this.top, 1)); }
    g.setIndex(this.p.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(this.i, 1) : new THREE.Uint16BufferAttribute(this.i, 1));
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, mat); m.matrixAutoUpdate = false; return m;
  }
}
const col = new THREE.Color(), tmp = new THREE.Color();
const C = hex => col.setHex(hex);
// a building's walls: windows painted on each outside face, laid out exactly as basin.js lays out the real ones
function winFor(rec) {
  const T = 0.3, bx = bays(rec.x1 - rec.x0).w, bz = bays(rec.z1 - rec.z0 - 2 * T).w;
  return s => (s === 'S' || s === 'N') ? [rec.x0, bx, rec.fh, rec.fl, rec.top] : [rec.z0 + T, bz, rec.fh, rec.fl, rec.top];
}
// tint each building a little so neighbours of the same colour differ
const shade = rec => { const k = 0.9 + ((rec.id * 2654435761) >>> 0) % 1000 / 5000; return tmp.setHex(rec.col).multiplyScalar(k).clone(); };
function shellOf(g, rec) {
  const wc = shade(rec), w = winFor(rec), top = rec.top + rec.para;
  g.box(rec.x0, rec.x1, rec.fl, top, rec.z0, rec.z1, wc, w, ['+y', '-y']);
  g.flat(rec.x0, rec.x1, rec.z0, rec.z1, top, C(rec.roof));
}
function detailOf(g, rec) {
  if (!rec.open) {
    // a closed building: its walls, painted windows outside, and the roof inside the parapet
    const wc = shade(rec), w = winFor(rec);
    for (const b of rec.boxes) { if (b.gone) continue; if (b.roof) g.flat(b.x0, b.x1, b.z0, b.z1, b.y1, C(rec.roof)); else g.box(b.x0, b.x1, b.y0, b.y1, b.z0, b.z1, wc, w, ['-y']); }
    return;
  }
  const wc = shade(rec);
  for (const b of rec.boxes) { if (b.gone) continue; g.box(b.x0, b.x1, b.y0, b.y1, b.z0, b.z1, b.roof ? C(rec.roof) : b.col === rec.col ? wc : C(b.col), null, b.slab ? null : ['-y']); }
}

// ---------- cells
const cells = new Map(), sups = new Map(); let WG = null;
const cellRec = k => { let c = cells.get(k); if (!c) { const x = Math.floor(k / 1000) * 160 - 3200 + 80, z = (k % 1000) * 160 - 3200 + 80; cells.set(k, c = { k, x, z, recs: [], near: null, dirty: false }); } return c; };
const supRec = k => { let s = sups.get(k); if (!s) { const x = Math.floor(k / 1000) * SUP - 3360 + SUP / 2, z = (k % 1000) * SUP - 3360 + SUP / 2; sups.set(k, s = { k, x, z, recs: [], shell: null, ground: null, roads: null, dirty: false }); } return s; };
function buildShell(s) {
  if (s.shell) { WG.remove(s.shell); s.shell.geometry.dispose(); s.shell = null; }
  const g = new Geo(true); for (const r of s.recs) if (!r.hidden) shellOf(g, r);
  if (!g.empty) { s.shell = g.mesh(bldMat); s.shell.receiveShadow = true; WG.add(s.shell); }
}
function buildNear(c) {
  if (c.near) { WG.remove(c.near); c.near.geometry.dispose(); c.near = null; }
  const g = new Geo(true); for (const r of c.recs) if (!r.hidden) detailOf(g, r);
  if (!g.empty) { c.near = g.mesh(bldMat); c.near.castShadow = true; c.near.receiveShadow = true; WG.add(c.near); }
}
// the street level: carriageways, squares and yards, kerbed pavements, quays, bridges, lamps, rail sidings, markings
const ASPH = 0x4e4e4c, AREA = { 2: 0x9a968c, 4: 0xb0a690, 5: 0x5a5a56 };
function buildGround() {
  const G = new Map(), geo = (x, z) => { const k = supOf(x, z); let g = G.get(k); if (!g) G.set(k, g = new Geo(false)); return g; };
  const y = TOWN_H + 0.02;
  for (const s of CITY.segs) {
    const w = s.alley ? 3 : s.hw, x0 = Math.min(s.ax, s.bx) - w, x1 = Math.max(s.ax, s.bx) + w, z0 = Math.min(s.az, s.bz) - w, z1 = Math.max(s.az, s.bz) + w;
    // in pieces no longer than 40 m, so each lands in the right cell
    const L = Math.max(x1 - x0, z1 - z0), n = Math.ceil(L / 40);
    for (let k = 0; k < n; k++) {
      const a0 = s.along === 'x' ? x0 + (x1 - x0) * k / n : x0, a1 = s.along === 'x' ? x0 + (x1 - x0) * (k + 1) / n : x1;
      const b0 = s.along === 'z' ? z0 + (z1 - z0) * k / n : z0, b1 = s.along === 'z' ? z0 + (z1 - z0) * (k + 1) / n : z1;
      geo((a0 + a1) / 2, (b0 + b1) / 2).flat(a0, a1, b0, b1, s.bridge ? TOWN_H + 0.04 : y, C(ASPH).clone().multiplyScalar(s.alley ? 1.15 : 1));
    }
  }
  for (const a of CITY.areas) geo((a.x0 + a.x1) / 2, (a.z0 + a.z1) / 2).flat(a.x0, a.x1, a.z0, a.z1, y + (a.low ? 0.01 : 0.015), C(AREA[a.code] || 0x9a968c));
  for (const b of [...CITY.walks, ...CITY.quays, ...CITY.misc]) if (!b.gone) geo((b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2).box(b.x0, b.x1, b.y0, b.y1, b.z0, b.z1, C(b.col), null, ['-y']);
  // markings: a dashed white centre line on avenues, crossings at each end
  const white = new THREE.Color(0xd8d6cc);
  for (const { s } of CITY.marks) {
    const L = s.along === 'x' ? s.bx - s.ax : s.bz - s.az;
    for (let d = 10; d < L - 10; d += 9) { const g = s.along === 'x' ? geo(s.ax + d, s.az) : geo(s.ax, s.az + d); if (s.along === 'x') g.flat(s.ax + d, s.ax + d + 4, s.az - 0.12, s.az + 0.12, y + 0.02, white); else g.flat(s.ax - 0.12, s.ax + 0.12, s.az + d, s.az + d + 4, y + 0.02, white); }
    for (const e of [0, 1]) for (let k = -s.hw + 1; k < s.hw - 1; k += 1.4) {
      if (s.along === 'x') { const x = e ? s.bx - s.hw - 5 : s.ax + s.hw + 2; geo(x, s.az).flat(x, x + 3, s.az + k, s.az + k + 0.7, y + 0.02, white); }
      else { const z = e ? s.bz - s.hw - 5 : s.az + s.hw + 2; geo(s.ax, z).flat(s.ax + k, s.ax + k + 0.7, z, z + 3, y + 0.02, white); }
    }
  }
  const pole = new THREE.Color(0x3c3e40), lampC = new THREE.Color(0xe8e2c8);
  for (const l of CITY.lamps) {
    const g = geo(l.x, l.z), y0 = TOWN_H + 0.15, dx = [0, 1, 0, -1][l.a] * -1.4, dz = [1, 0, -1, 0][l.a] * -1.4;
    g.box(l.x - 0.07, l.x + 0.07, y0, y0 + 6, l.z - 0.07, l.z + 0.07, pole, null, ['-y']);
    g.box(Math.min(l.x, l.x + dx) - 0.05, Math.max(l.x, l.x + dx) + 0.05, y0 + 5.85, y0 + 5.95, Math.min(l.z, l.z + dz) - 0.05, Math.max(l.z, l.z + dz) + 0.05, pole, null, ['-y']);
    g.box(l.x + dx - 0.25, l.x + dx + 0.25, y0 + 5.7, y0 + 5.85, l.z + dz - 0.25, l.z + dz + 0.25, lampC);
  }
  const ballast = new THREE.Color(0x6a645a), sleeper = new THREE.Color(0x4a3a2c), rail = new THREE.Color(0x5a5652);
  for (const t of CITY.rails) for (let x = t.x0; x < t.x1; x += 20) {
    const x1 = Math.min(t.x1, x + 20), g = geo(x + 10, t.z);
    g.flat(x, x1, t.z - 1.6, t.z + 1.6, y + 0.03, ballast);
    for (let s = x + 0.5; s < x1; s += 0.9) g.box(s, s + 0.25, y, y + 0.12, t.z - 1.25, t.z + 1.25, sleeper, null, ['-y']);
    for (const o of [-0.72, 0.72]) g.box(x, x1, y + 0.12, y + 0.26, t.z + o - 0.04, t.z + o + 0.04, rail, null, ['-y']);
  }
  for (const [k, g] of G) { const s = supRec(k); if (g.empty) continue; s.ground = g.mesh(groundMat); s.ground.receiveShadow = true; WG.add(s.ground); }
}
// countryside roads as ribbons on the ground (the terrain's 10 m grid is too coarse to paint a road on)
const DIRT = new THREE.Color(0x8c7c62), TAR = new THREE.Color(0x56544e), VERGE = new THREE.Color(0x7a6e56);
function buildRoads() {
  const G = new Map(), geo = (x, z) => { const k = supOf(x, z); let g = G.get(k); if (!g) G.set(k, g = new Geo(false)); return g; };
  for (const r of roads) {
    if (r.city || r.bridge) continue;
    const L = Math.hypot(r.bx - r.ax, r.bz - r.az); if (L < 1) continue;
    const dx = (r.bx - r.ax) / L, dz = (r.bz - r.az) / L, nx = -dz, nz = dx, n = Math.ceil(L / 5), w = r.w + 0.4, c = r.w >= 3 ? TAR : DIRT;
    for (let k = 0; k < n; k++) {
      const t0 = k * L / n, t1 = Math.min(L, (k + 1) * L / n + 0.4);
      const ax = r.ax + dx * t0, az = r.az + dz * t0, bx = r.ax + dx * t1, bz = r.az + dz * t1;
      if (townEdge((ax + bx) / 2, (az + bz) / 2) > 10) continue;
      const p = (x, z) => [x, heightAt(x, z) + 0.07, z];
      // verge then carriageway
      geo(ax, az).quad(p(ax + nx * (w + 0.8), az + nz * (w + 0.8)), p(bx + nx * (w + 0.8), bz + nz * (w + 0.8)), p(bx - nx * (w + 0.8), bz - nz * (w + 0.8)), p(ax - nx * (w + 0.8), az - nz * (w + 0.8)), 0, 1, 0, VERGE, null);
      const q = (x, z) => [x, heightAt(x, z) + 0.09, z];
      geo(ax, az).quad(q(ax + nx * w, az + nz * w), q(bx + nx * w, bz + nz * w), q(bx - nx * w, bz - nz * w), q(ax - nx * w, az - nz * w), 0, 1, 0, c, null);
    }
  }
  for (const [k, g] of G) { const s = supRec(k); if (g.empty) continue; s.roads = g.mesh(groundMat); s.roads.receiveShadow = true; WG.add(s.roads); }
}
export function buildCityDraw(group) {
  WG = group; cells.clear(); sups.clear();
  for (const r of BUILDINGS) { cellRec(r.cell).recs.push(r); supRec(supOf((r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2)).recs.push(r); r.sup = supOf((r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2); }
  for (const s of sups.values()) buildShell(s);
  buildGround(); buildRoads();
  lastX = lastZ = 1e9;
}
// a building knocked about (on) or put back for a new match (off): redraw its cell without it, or with it
CITYDRAW.hide = (rec, on) => { const c = cells.get(rec.cell); if (c) c.dirty = true; const s = sups.get(rec.sup); if (s) s.dirty = true; };
export function rebuildBuilding(rec) { CITYDRAW.hide(rec, rec.hidden); }
let lastX = 1e9, lastZ = 1e9;
export const cityStats = { near: 0, shells: 0 };
export function updateCity(px, pz, view = 1) {
  if (!WG) return;
  const jump = Math.hypot(px - lastX, pz - lastZ) > 250; lastX = px; lastZ = pz;
  let build = jump ? 1e9 : 1, nn = 0, ns = 0;
  const NR = NEAR * Math.max(0.7, view);
  // cells within reach drawn in full (nearest first), their buildings left out of the shells
  const list = [...cells.values()].map(c => [c, Math.max(0, Math.hypot(c.x - px, c.z - pz) - 113)]).sort((a, b) => a[1] - b[1]);
  const nearSet = new Set();
  for (const [c, d] of list) {
    if (d < NR && (!c.near || c.dirty) && build > 0) { build--; c.dirty = false; buildNear(c); }
    if (c.near && d > NR + 220) { WG.remove(c.near); c.near.geometry.dispose(); c.near = null; }
    const on = !!c.near && d < NR; if (c.near) c.near.visible = on;
    if (on) { nn++; for (const r of c.recs) nearSet.add(r); }
  }
  for (const s of sups.values()) {
    const d = Math.max(0, Math.hypot(s.x - px, s.z - pz) - SUP * 0.71);
    // the shell cell is rebuilt without the buildings that are drawn close up
    let want = 0; for (const r of s.recs) if (nearSet.has(r)) want += r.id;
    if (s.dirty || want !== (s.nearN || 0)) { s.dirty = false; s.nearN = want; if (s.shell) { WG.remove(s.shell); s.shell.geometry.dispose(); s.shell = null; } const g = new Geo(true); for (const r of s.recs) if (!r.hidden && !nearSet.has(r)) shellOf(g, r); if (!g.empty) { s.shell = g.mesh(bldMat); s.shell.receiveShadow = true; WG.add(s.shell); } }
    if (s.shell) { s.shell.visible = d < SHELL_FAR; ns += s.shell.visible ? 1 : 0; }
    if (s.ground) s.ground.visible = d < GROUND_FAR * view;
    if (s.roads) s.roads.visible = d < ROAD_FAR * view;
  }
  cityStats.near = nn; cityStats.shells = ns;
}
export function disposeCity() { cells.clear(); sups.clear(); WG = null; }
