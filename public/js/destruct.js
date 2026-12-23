// Drawing broken buildings (see structs.js for the rules): once a building is hit, its boxes leave the merged map
// batches and it is drawn on its own from the pieces still standing, with scorched, darkened pieces near the
// damage, its trim and roof only where something still holds them, and rubble on the floor. Flying chunks and
// dust for every break, a rumble for a building coming down.
import * as THREE from 'three';
import { SH, BLD } from './structs.js';
import { scene, hideProps, batchMatte, batchSteel, roofGeo, gableGeo } from './world.js';
import { mergeGeometries } from './bake.js';
import { heightAt } from './terrain.js';
import { puff } from './fx.js';
import { sfx } from './audio.js';
import { forgetVnav } from './vnav.js';

const DG = new THREE.Group(); DG.name = 'broken buildings'; scene.add(DG);
const drawn = new Set(), pending = new Set(); // buildings to redraw next frame (several blasts in a frame cost one rebuild)

// ---------- the broken building's own mesh
const _c = new THREE.Color();
function pushBox(P, N, C, x0, x1, y0, y1, z0, z1, r, g, b) {
  // six faces, two triangles each, outward normals
  const f = (ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz, nx, ny, nz) => {
    P.push(ax, ay, az, bx, by, bz, cx, cy, cz, ax, ay, az, cx, cy, cz, dx, dy, dz);
    for (let k = 0; k < 6; k++) { N.push(nx, ny, nz); C.push(r, g, b); }
  };
  f(x1, y0, z0, x1, y1, z0, x1, y1, z1, x1, y0, z1, 1, 0, 0);
  f(x0, y0, z1, x0, y1, z1, x0, y1, z0, x0, y0, z0, -1, 0, 0);
  f(x0, y1, z0, x0, y1, z1, x1, y1, z1, x1, y1, z0, 0, 1, 0);
  f(x0, y0, z1, x0, y0, z0, x1, y0, z0, x1, y0, z1, 0, -1, 0);
  f(x1, y0, z1, x1, y1, z1, x0, y1, z1, x0, y0, z1, 0, 0, 1);
  f(x0, y0, z0, x0, y1, z0, x1, y1, z0, x1, y0, z0, 0, 0, -1);
}
const touches = (a, b, e = 0.12) => a.x0 - e < b.x1 && a.x1 + e > b.x0 && a.y0 - e < b.y1 && a.y1 + e > b.y0 && a.z0 - e < b.z1 && a.z1 + e > b.z0;
const hash = (i, j, k) => { let h = (i * 374761393 + j * 668265263 + k * 2147483647) | 0; h = (h ^ (h >>> 13)) * 1274126177 | 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
function geoFrom(P, N, C) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  return g;
}
function tinted(geo, color) {
  geo.deleteAttribute('uv'); const c = new THREE.Color(color), n = geo.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(a, 3)); return geo;
}
function draw(b) {
  if (!b.vis) { b.vis = { meshes: [] }; if (b.props.length) hideProps(b.props, true); drawn.add(b); }
  for (const m of b.vis.meshes) { DG.remove(m); m.geometry.dispose(); }
  b.vis.meshes.length = 0;
  if (!b.cells) return;
  const out = { matte: [[], [], []], steel: [[], [], []] }, extra = [];
  const roofP = b.props.find(p => p.roof), slabPart = new Set(b.props.filter(p => p.hide).map(p => p.b));
  const slab = b.cells.filter(c => slabPart.has(c.part)), roofOk = roofP && slab.length && slab.filter(c => c.alive).length >= slab.length * 0.85;
  const live = b.cells.filter(c => c.alive);
  for (const c of live) {
    if (slabPart.has(c.part) && roofOk) continue;
    // a broken ceiling shows its concrete; damaged pieces darken and blacken towards the break
    const k = (slabPart.has(c.part) ? 0.8 : 1) * (1 - 0.5 * Math.max(0, 1 - c.hp / c.hp0));
    _c.set(c.col); const o = out[c.mat === 'steel' ? 'steel' : 'matte'], r = _c.r * k, g = _c.g * k, bl = _c.b * k * 0.95;
    // a piece on the edge of a hole is drawn ragged: a corner knocked off, the rest chipped back a little
    if (c.hp < c.hp0 * 0.6 && c.nb.some(n => !n.alive)) {
      const w = c.x1 - c.x0, h = c.y1 - c.y0, d = c.z1 - c.z0, flatX = w < d, miss = Math.floor(hash(c.i, b.id, 3) * 4);
      for (let q = 0; q < 4; q++) {
        if (q === miss) continue;
        const a0 = q & 1 ? 0.5 : 0, a1 = q & 1 ? 1 : 0.5, b0 = q & 2 ? 0.5 : 0, b1 = q & 2 ? 1 : 0.5, ch = 0.06 * hash(c.i, q, 5);
        if (flatX) pushBox(o[0], o[1], o[2], c.x0 + ch * w, c.x1 - ch * w, c.y0 + h * b0, c.y0 + h * b1 - (q & 2 ? h * ch * 2 : 0), c.z0 + d * a0, c.z0 + d * a1, r, g, bl);
        else pushBox(o[0], o[1], o[2], c.x0 + w * a0, c.x0 + w * a1, c.y0 + h * b0, c.y0 + h * b1 - (q & 2 ? h * ch * 2 : 0), c.z0 + ch * d, c.z1 - ch * d, r, g, bl);
      }
      continue;
    }
    pushBox(o[0], o[1], o[2], c.x0, c.x1, c.y0, c.y1, c.z0, c.z1, r, g, bl);
  }
  // trim, frames, plinths, chimneys: kept where they still touch something standing
  const bases = b.parts.filter(p => p.base);
  for (const p of b.props) {
    if (p.roof || p.hide || !p.b) continue;
    const isPart = p.b.kind === 'box';
    if (isPart && !p.b.base) continue; // drawn as pieces above
    if (!isPart && !live.some(c => touches(p.b, c)) && !bases.some(q => touches(p.b, q))) continue;
    _c.set(p.color); const o = out[p.mat === 'steel' ? 'steel' : 'matte'];
    pushBox(o[0], o[1], o[2], p.b.x0, p.b.x1, p.b.y0, p.b.y1, p.b.z0, p.b.z1, _c.r, _c.g, _c.b);
  }
  if (roofOk) { extra.push(tinted(roofGeo(roofP.roof), roofP.color), tinted(gableGeo(roofP.roof), roofP.roof.wall)); }
  // rubble: a few broken lumps on each tile, in the colours of what fell there, under a coat of dust
  for (const t of b.rub?.values() || []) {
    if (!(t.top >= 0.15)) continue;
    const x0 = t.i * 1.5, z0 = t.j * 1.5, n = 2 + Math.floor(hash(t.i, t.j, 1) * 3);
    _c.set(t.col).lerp(new THREE.Color(0x8a8478), 0.35);
    const o = out.matte;
    pushBox(o[0], o[1], o[2], x0 + 0.05, x0 + 1.45, t.y - 0.2, t.y + t.top * 0.7, z0 + 0.05, z0 + 1.45, _c.r * 0.8, _c.g * 0.8, _c.b * 0.8);
    for (let k = 0; k < n; k++) {
      const s = 0.25 + hash(t.i, t.j, k + 7) * 0.5, x = x0 + 0.2 + hash(t.i, t.j, k + 2) * 1.1, z = z0 + 0.2 + hash(t.i, t.j, k + 3) * 1.1, top = t.y + t.top * (0.75 + hash(t.i, t.j, k + 5) * 0.35);
      const sh = 0.85 + hash(t.i, t.j, k + 9) * 0.3;
      pushBox(o[0], o[1], o[2], x - s, x + s, top - s * 0.9, top, z - s * 0.7, z + s * 0.7, _c.r * sh, _c.g * sh, _c.b * sh);
    }
  }
  for (const [kind, [P, N, C]] of Object.entries(out)) {
    const geos = P.length ? [geoFrom(P, N, C)] : [];
    if (kind === 'matte') geos.push(...extra);
    if (!geos.length) continue;
    const g = geos.length > 1 ? mergeGeometries(geos) : geos[0];
    if (geos.length > 1) for (const x of geos) x.dispose();
    const m = new THREE.Mesh(g, kind === 'steel' ? batchSteel : batchMatte);
    m.castShadow = true; m.receiveShadow = true; m.matrixAutoUpdate = false; m.updateMatrix();
    DG.add(m); b.vis.meshes.push(m);
  }
}

// ---------- flying chunks
const MAXD = 700;
const chunkMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, flatShading: true });
const chunks = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), chunkMat, MAXD);
chunks.instanceMatrix.setUsage(THREE.DynamicDrawUsage); chunks.count = 0; chunks.castShadow = true; chunks.frustumCulled = false;
chunks.setColorAt(0, new THREE.Color(1, 1, 1)); scene.add(chunks);
const D = []; let di = 0;
for (let i = 0; i < MAXD; i++) D.push({ on: false, p: new THREE.Vector3(), v: new THREE.Vector3(), s: new THREE.Vector3(), q: new THREE.Quaternion(), w: new THREE.Vector3(), t: 0, life: 0, rest: false, b: null });
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _sv = new THREE.Vector3();
function chunk(b, x, y, z, sx, sy, sz, vx, vy, vz, color) {
  const idx = di, d = D[idx]; di = (di + 1) % MAXD;
  d.on = true; flying = true; d.rest = false; d.p.set(x, y, z); d.v.set(vx, vy, vz); d.s.set(sx, sy, sz); d.t = 0; d.life = 7 + Math.random() * 7; d.b = b;
  d.q.setFromEuler(_e.set(Math.random() * 6.28, Math.random() * 6.28, Math.random() * 6.28)); d.w.set((Math.random() - 0.5) * 12, (Math.random() - 0.5) * 12, (Math.random() - 0.5) * 12);
  chunks.setColorAt(idx, _c.set(color).multiplyScalar(0.75 + Math.random() * 0.3));
  chunks.instanceColor.needsUpdate = true;
}
// where a chunk lands: the rubble or floor of its building, or the ground
function floorAt(b, x, z) {
  const g = heightAt(x, z); if (!b?.rub) return Math.max(g, b?.fl ?? -1e9);
  const t = b.rub.get(Math.floor(x / 1.5) * 100003 + Math.floor(z / 1.5));
  return Math.max(g, b.fl ?? -1e9) + (t?.top || 0);
}
let flying = false;
export function updateDestruct(dt) {
  for (const b of pending) draw(b); pending.clear();
  if (!flying) return;
  let n = 0;
  for (let i = 0; i < MAXD; i++) {
    const d = D[i]; if (!d.on) { if (i < chunks.count) { _m.makeScale(0, 0, 0); chunks.setMatrixAt(i, _m); } continue; }
    d.t += dt; n = i + 1;
    if (d.t > d.life + 1.5) { d.on = false; _m.makeScale(0, 0, 0); chunks.setMatrixAt(i, _m); continue; }
    if (!d.rest) {
      d.v.y -= 9.81 * dt; d.p.addScaledVector(d.v, dt);
      _q.setFromEuler(_e.set(d.w.x * dt, d.w.y * dt, d.w.z * dt)); d.q.multiply(_q);
      const f = floorAt(d.b, d.p.x, d.p.z) + d.s.y * 0.4;
      if (d.p.y < f) { d.p.y = f; if (Math.abs(d.v.y) < 1.5) { d.rest = true; d.v.set(0, 0, 0); } else { d.v.y *= -0.3; d.v.x *= 0.5; d.v.z *= 0.5; d.w.multiplyScalar(0.5); } }
    }
    const shrink = d.t > d.life ? Math.max(0, 1 - (d.t - d.life) / 1.5) : 1;
    _m.compose(d.p, d.q, _sv.copy(d.s).multiplyScalar(shrink)); chunks.setMatrixAt(i, _m);
  }
  chunks.count = n; chunks.instanceMatrix.needsUpdate = true; flying = n > 0;
}

// ---------- what happens on screen when something breaks
SH.onChange = r => {
  const b = r.b;
  if (!b.cells) return;
  pending.add(b);
  const k = r.killed, f = r.fell; if (!k.length && !f.length) return;
  forgetVnav(b.x0 - 3, b.z0 - 3, b.x1 + 3, b.z1 + 3);
  let budget = 60;
  for (const c of k) {
    const cx = (c.x0 + c.x1) / 2, cy = (c.y0 + c.y1) / 2, cz = (c.z0 + c.z1) / 2, w = c.x1 - c.x0, h = c.y1 - c.y0, dz = c.z1 - c.z0;
    const ox = cx - r.x, oy = cy - r.y, oz = cz - r.z, ol = Math.hypot(ox, oy, oz) || 1;
    for (let j = 0; j < 3 && budget > 0; j++, budget--) {
      const sp = 2 + Math.random() * 6;
      chunk(b, cx + (Math.random() - .5) * w, cy + (Math.random() - .5) * h, cz + (Math.random() - .5) * dz, Math.max(0.12, w * (0.15 + Math.random() * 0.3)), Math.max(0.1, h * (0.15 + Math.random() * 0.25)), Math.max(0.1, dz * (0.2 + Math.random() * 0.4)),
        ox / ol * sp + (Math.random() - .5) * 3, oy / ol * sp + 2 + Math.random() * 4, oz / ol * sp + (Math.random() - .5) * 3, c.col);
    }
    if (Math.random() < 0.6) puff(cx, cy, cz, 0x9a9384, 1.4 + Math.random() * 1.6, 3 + Math.random() * 3, ox / ol * 1.5, 0.4, oz / ol * 1.5, false, 2.4);
  }
  budget = Math.max(budget, 40);
  for (const c of f) {
    if (budget-- <= 0) break;
    const cx = (c.x0 + c.x1) / 2, cy = (c.y0 + c.y1) / 2, cz = (c.z0 + c.z1) / 2;
    chunk(b, cx, cy, cz, (c.x1 - c.x0) * 0.8, (c.y1 - c.y0) * 0.8, (c.z1 - c.z0) * 0.8, (Math.random() - .5) * 1.5, -Math.random(), (Math.random() - .5) * 1.5, c.col);
  }
  const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2, gy = b.fl ?? heightAt(cx, cz);
  if (f.length > 8 || r.collapsed) {
    // a building coming down: a rolling cloud of dust over its footprint
    const W = b.x1 - b.x0, Dz = b.z1 - b.z0, n = Math.min(40, 10 + f.length / 3);
    for (let j = 0; j < n; j++) { const a = Math.random() * 6.28; puff(cx + (Math.random() - .5) * W, gy + 0.5 + Math.random() * 3, cz + (Math.random() - .5) * Dz, j % 3 ? 0xa59d8c : 0x8c8576, 3 + Math.random() * 4, 6 + Math.random() * 6, Math.cos(a) * 2.5, 0.5 + Math.random(), Math.sin(a) * 2.5, false, 2.2); }
    sfx('collapse', { x: cx, y: gy + 2, z: cz, big: Math.min(3, 0.8 + f.length / 40) });
  } else if (k.length >= 2) sfx('collapse', { x: r.x, y: r.y, z: r.z, big: 0.35 });
};
SH.onReset = b => { if (!b.vis) return; for (const m of b.vis.meshes) { DG.remove(m); m.geometry.dispose(); } if (b.props.length) hideProps(b.props, false); b.vis = null; drawn.delete(b); pending.delete(b); };
SH.onClear = () => { for (const b of drawn) { for (const m of b.vis?.meshes || []) { DG.remove(m); m.geometry.dispose(); } b.vis = null; } drawn.clear(); pending.clear(); for (const d of D) d.on = false; chunks.count = 0; };
export const destructStats = () => ({ drawn: drawn.size, chunks: D.filter(d => d.on).length, buildings: BLD.length });
