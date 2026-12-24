// City traffic on the campaign map (Harrow Reach): cars, vans and buses that drive the streets of the towns near you,
// keep to the right, wait for whoever stands in the road, speed off when shooting starts, and can be shot up, blown up
// and left as burning wrecks. The cars parked along the kerbs (urban.js lays them out) are drawn and hit the same way.
// Drawn as a few instanced meshes; only the cars within a few hundred metres of you exist at all.
import * as THREE from 'three';
import { URBAN } from './urban.js';
import { heightAt } from './terrain.js';
import { VEH } from './hitreg.js';
import { addBox, removeBox } from './collide.js';
// the vehicles, soldiers, effects and sounds are fetched once the game is running (a static import would close a loop
// through world.js, which draws this map, before the scene exists)
let vehicles = [], actors = [], damage = null, NETF = { client: false }, explosionFx = null, burn = null, puff = null, sfx = null, ready = false;
async function loadDeps() {
  const [V, A, F, S] = await Promise.all([import('./vehicles.js'), import('./actors.js'), import('./fx.js'), import('./audio.js')]);
  vehicles = V.vehicles; actors = A.actors; damage = A.damage; NETF = A.NETF; explosionFx = F.explosionFx; burn = F.burn; puff = F.puff; sfx = S.sfx;
  hook(); ready = true;
}

const ACTIVE = 700, DRAW = 460, BOXR = 110;
// the three kinds: size, how many hits they take, how fast they go
const KINDS = {
  car: { L: 4.3, W: 1.8, H: 1.45, hp: 300, v: 12, n: 420 },
  van: { L: 5.2, W: 2.0, H: 2.2, hp: 380, v: 11, n: 140 },
  bus: { L: 11.5, W: 2.5, H: 3.1, hp: 750, v: 9, n: 40 },
};
const PAINT = [0xb8bcc2, 0x23262b, 0xe8e8e4, 0x8a1c1c, 0x1f3a66, 0x3c5a3c, 0x7a7c80, 0xc2a35a, 0x5a3a28, 0x2e5f78, 0xd6d0c0, 0x444a52];
const WRECK = new THREE.Color(0x1d1b19);

let G = null, mesh = null;
const cars = [], wrecks = []; // every car that exists: { kind, K, x, y, z, yaw, hp, alive, parked, place, mover?, box, col, seed }
const placeOf = new Map(); // place id -> { L, cars: [], graph, movers: [] }
let alarm = { x: 0, z: 0, t: -1e9 }, clock = 0, scanT = 0;

// ---------------------------------------------------------------- the models
function partBox(geos, cols, w, h, l, x, y, z, c) { const g = new THREE.BoxGeometry(w, h, l); g.translate(x, y, z); geos.push(g.toNonIndexed()); g.dispose(); cols.push(c); }
// a slanted block: its bottom from z0 to z1 (half width w0) at y0, its top from z2 to z3 (half width w1) at y1
function hull(geos, cols, w0, z0, z1, y0, w1, z2, z3, y1, c) {
  const B = [[-w0, y0, z0], [w0, y0, z0], [w0, y0, z1], [-w0, y0, z1]], T = [[-w1, y1, z2], [w1, y1, z2], [w1, y1, z3], [-w1, y1, z3]], pos = [];
  const quad = (a, b, c2, d) => pos.push(...a, ...b, ...c2, ...a, ...c2, ...d);
  quad(T[0], T[3], T[2], T[1]); quad(B[0], B[1], B[2], B[3]);
  quad(B[0], T[0], T[1], B[1]); quad(B[2], T[2], T[3], B[3]); quad(B[1], T[1], T[2], B[2]); quad(B[3], T[3], T[0], B[0]);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals(); geos.push(g); cols.push(c);
}
function wheel(geos, cols, r, w, x, y, z, c) { const g = new THREE.CylinderGeometry(r, r, w, 10); g.rotateZ(Math.PI / 2); g.translate(x, y, z); geos.push(g.toNonIndexed()); g.dispose(); cols.push(c); }
function merge(geos, cols) {
  let n = 0; for (const g of geos) n += g.attributes.position.count;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3); let o = 0;
  geos.forEach((g, gi) => {
    const k = g.attributes.position.count, c = new THREE.Color(cols[gi]);
    pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3);
    for (let i = 0; i < k; i++) col.set([c.r, c.g, c.b], (o + i) * 3);
    o += k; g.dispose();
  });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}
// paint (tinted per car) and the rest (glass, tyres, bumpers, lights), which keeps its own colours. Front is +z.
function model(kind) {
  const K = KINDS[kind], pg = [], pc = [], dg = [], dc = [], W = K.W, L = K.L, h = W / 2;
  const GLASS = 0x1a2128, TYRE = 0x141414, RIM = 0x8a8c90, TRIM = 0x262626, LAMP = 0xf0ecd8, TAIL = 0x9a1a14, PLATE = 0xe8e4d4;
  const wr = kind === 'bus' ? 0.5 : kind === 'van' ? 0.36 : 0.33;
  if (kind === 'car') {
    hull(pg, pc, h, -L / 2, L / 2, 0.3, h, -L / 2 + 0.05, L / 2 - 0.08, 0.62, 0xffffff);            // sills to waist, lower body
    hull(pg, pc, h, -L / 2 + 0.05, L / 2 - 0.08, 0.62, h - 0.06, -L / 2 + 0.15, L / 2 - 0.25, 0.9, 0xffffff); // bonnet and boot
    hull(dg, dc, h - 0.08, -L * 0.3, L * 0.2, 0.9, h - 0.2, -L * 0.22, L * 0.04, 1.36, GLASS);     // the glasshouse
    hull(pg, pc, h - 0.19, -L * 0.225, L * 0.045, 1.36, h - 0.22, -L * 0.2, L * 0.025, 1.43, 0xffffff); // roof
    partBox(pg, pc, 0.06, 0.46, 0.08, h - 0.13, 1.13, -L * 0.04, 0xffffff); partBox(pg, pc, 0.06, 0.46, 0.08, -h + 0.13, 1.13, -L * 0.04, 0xffffff); // door pillars
  } else if (kind === 'van') {
    hull(pg, pc, h, -L / 2, L * 0.28, 0.32, h - 0.04, -L / 2, L * 0.2, 2.15, 0xffffff);              // the box
    hull(pg, pc, h, L * 0.28, L / 2, 0.32, h - 0.05, L * 0.28, L / 2 - 0.15, 1.0, 0xffffff);         // the nose
    hull(dg, dc, h - 0.02, L * 0.205, L * 0.29, 1.05, h - 0.06, L * 0.2, L * 0.2, 1.85, GLASS);       // windscreen
    partBox(dg, dc, 0.04, 0.55, 0.8, h + 0.01, 1.55, L * 0.08, GLASS); partBox(dg, dc, 0.04, 0.55, 0.8, -h - 0.01, 1.55, L * 0.08, GLASS);
    partBox(dg, dc, W * 0.9, 0.04, 0.04, 0, 1.0, -L / 2 - 0.01, TRIM);                                // back door line
  } else {
    partBox(pg, pc, W, 2.45, L, 0, 1.6, 0, 0xffffff);
    partBox(dg, dc, W + 0.04, 0.95, L * 0.8, 0, 2.05, -L * 0.07, GLASS);                              // the window band
    partBox(dg, dc, W * 0.94, 1.4, 0.06, 0, 1.95, L / 2 + 0.02, GLASS);                               // windscreen
    partBox(dg, dc, 0.06, 1.9, 1.0, h + 0.02, 1.3, L * 0.36, GLASS);                                  // the door
    partBox(dg, dc, W + 0.02, 0.14, L + 0.02, 0, 2.87, 0, 0xd8d6cf);                                 // roof band
  }
  // bumpers, lamps, number plates, wheels and arches
  partBox(dg, dc, W * 1.01, 0.2, 0.14, 0, 0.42, L / 2 + 0.02, TRIM); partBox(dg, dc, W * 1.01, 0.2, 0.14, 0, 0.42, -L / 2 - 0.02, TRIM);
  partBox(dg, dc, 0.5, 0.12, 0.03, 0, 0.42, L / 2 + 0.1, PLATE); partBox(dg, dc, 0.5, 0.12, 0.03, 0, 0.42, -L / 2 - 0.1, PLATE);
  const ly = kind === 'bus' ? 0.75 : 0.72;
  for (const s of [-1, 1]) { partBox(dg, dc, 0.34, 0.13, 0.05, s * W * 0.34, ly, L / 2 + 0.01, LAMP); partBox(dg, dc, 0.3, 0.13, 0.05, s * W * 0.36, ly, -L / 2 - 0.01, TAIL); }
  const ax = [L * 0.32, -L * 0.3];
  for (const z of ax) for (const s of [-1, 1]) {
    wheel(dg, dc, wr, 0.22, s * (h - 0.12), wr, z, TYRE); wheel(dg, dc, wr * 0.55, 0.23, s * (h - 0.12), wr, z, RIM);
    partBox(dg, dc, 0.03, wr * 0.9, wr * 2.3, s * (h + 0.005), wr * 1.35, z, TRIM);
  }
  return { paint: merge(pg, pc), rest: merge(dg, dc) };
}
function makeMeshes(group) {
  mesh = {};
  for (const [kind, K] of Object.entries(KINDS)) {
    const m = model(kind);
    const paint = new THREE.InstancedMesh(m.paint, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.12 }), K.n);
    const rest = new THREE.InstancedMesh(m.rest, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.2 }), K.n);
    paint.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(K.n * 3), 3);
    for (const im of [paint, rest]) { im.count = 0; im.frustumCulled = false; im.castShadow = true; im.receiveShadow = true; group.add(im); }
    mesh[kind] = { paint, rest };
  }
}

// ---------------------------------------------------------------- streets as a graph: crossings and the street pieces between
const nk = (x, z) => Math.round(x) + ',' + Math.round(z);
function graphOf(L) {
  const nodes = new Map(), edges = [];
  const node = (x, z) => { const k = nk(x, z); let n = nodes.get(k); if (!n) nodes.set(k, n = { x, z, e: [] }); return n; };
  for (const s of L.segs) {
    const len = Math.hypot(s.bx - s.ax, s.bz - s.az); if (len < 12) continue;
    const e = { a: node(s.ax, s.az), b: node(s.bx, s.bz), len, hw: s.hw, av: s.av, ux: (s.bx - s.ax) / len, uz: (s.bz - s.az) / len, on: [[], []] };
    e.a.e.push(e); e.b.e.push(e); edges.push(e);
  }
  return { nodes, edges };
}

// ---------------------------------------------------------------- cars coming and going with the places around you
function rnd(seed) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
function newCar(kind, x, z, yaw, seed, place, parked) {
  const K = KINDS[kind], r = rnd(seed);
  const c = { civ: true, kind, K, x, z, y: heightAt(x, z), yaw, hp: K.hp, alive: true, parked, place, box: null, seed, col: new THREE.Color(kind === 'bus' ? [0xb8261c, 0x1f5a8a, 0xe0b020][seed % 3] : PAINT[(r() * PAINT.length) | 0]), smoke: 0 };
  if (URBAN.wrecks?.has(seed)) wreck(c, true);
  cars.push(c); return c;
}
function enter(L) {
  const P = { L, cars: [], movers: [], graph: graphOf(L), want: 0 };
  for (const pc of L.cars) P.cars.push(newCar(((pc.seed % 9) === 0) ? 'van' : 'car', pc.x, pc.z, pc.yaw, pc.seed, P, true));
  const city = L.p.kind === 'city';
  P.want = Math.min(city ? 46 : L.p.kind === 'town' ? 14 : 4, (P.graph.edges.length * (city ? 0.35 : 0.5)) | 0);
  placeOf.set(L.p.id, P);
}
function leave(id) {
  const P = placeOf.get(id); if (!P) return;
  for (const c of P.cars.concat(P.movers)) { if (c.box) { removeBox(c.box); c.box = null; } const i = cars.indexOf(c); if (i >= 0) cars.splice(i, 1); const w = wrecks.indexOf(c); if (w >= 0) wrecks.splice(w, 1); }
  placeOf.delete(id);
}
function spawnMover(P, px, pz) {
  const E = P.graph.edges; if (!E.length) return;
  for (let tries = 0; tries < 8; tries++) {
    const e = E[(Math.random() * E.length) | 0], dir = Math.random() < 0.5 ? 0 : 1, d = 8 + Math.random() * Math.max(1, e.len - 16);
    const p = posOn(e, dir, d, {});
    const dist = Math.hypot(p.x - px, p.z - pz); if (dist < 90 && tries < 7) continue; // not out of thin air in front of you
    if (e.on[dir].some(m => Math.abs(m.mover.d - d) < 12)) continue;
    const city = P.L.p.kind === 'city', kind = e.av && city && Math.random() < 0.12 ? 'bus' : Math.random() < 0.18 ? 'van' : 'car';
    const c = newCar(kind, p.x, p.z, p.yaw, (Math.random() * 1e9) | 0, P, false);
    c.mover = { e, dir, d, v: 4, vmax: KINDS[kind].v * (0.8 + Math.random() * 0.35), panic: 0, wait: 0 };
    e.on[dir].push(c); P.movers.push(c);
    return;
  }
}
// where a car is d metres along a street piece, keeping to the right of its way
function posOn(e, dir, d, out) {
  const ux = dir ? -e.ux : e.ux, uz = dir ? -e.uz : e.uz, s = dir ? e.b : e.a, lane = Math.max(1.6, e.hw * 0.38);
  out.x = s.x + ux * d - uz * lane; out.z = s.z + uz * d + ux * lane; out.yaw = Math.atan2(ux, uz); return out;
}

// ---------------------------------------------------------------- driving
const _p = {};
function drive(c, dt) {
  const m = c.mover, e = m.e, K = c.K;
  // what is in front: a car going the same way, or someone (or something) in the road
  let room = 1e9;
  for (const o of e.on[m.dir]) if (o !== c && o.mover.d > m.d) room = Math.min(room, o.mover.d - m.d - (o.K.L + K.L) / 2 - 2.5);
  const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw);
  const blocks = (x, z, r) => { const dx = x - c.x, dz = z - c.z, f = dx * fx + dz * fz, l = Math.abs(dx * fz - dz * fx); if (f > 0 && f < 16 + K.L / 2 && l < K.W / 2 + r + 0.3) room = Math.min(room, f - K.L / 2 - r - 2); };
  for (const a of actors) if (a.alive && !a.veh) blocks(a.p.x, a.p.z, 0.5);
  for (const v of vehicles) if (!v.crate) blocks(v.x, v.z, 1.6);
  for (const o of wrecks) if (Math.abs(o.x - c.x) < 20 && Math.abs(o.z - c.z) < 20) blocks(o.x, o.z, o.K.W / 2);
  const panic = m.panic > 0;
  let vt = m.vmax * (panic ? 1.6 : 1);
  if (e.len - m.d < 14 && !panic) vt = Math.min(vt, 6);
  vt = Math.min(vt, Math.max(0, room) * 0.9);
  const acc = vt > m.v ? (panic ? 5 : 2.5) : 7;
  m.v += Math.sign(vt - m.v) * Math.min(Math.abs(vt - m.v), acc * dt);
  if (panic) m.panic -= dt;
  m.d += m.v * dt;
  if (m.d >= e.len) {
    // the next street piece at the crossing: anything but back the way it came
    const n = m.dir ? e.a : e.b, opts = n.e.filter(x => x !== e);
    const nx = opts.length ? opts[(Math.random() * opts.length) | 0] : e;
    const i = e.on[m.dir].indexOf(c); if (i >= 0) e.on[m.dir].splice(i, 1);
    m.e = nx; m.dir = nx === e ? 1 - m.dir : (nx.a === n ? 0 : 1); m.d = Math.min(m.d - e.len, 4) + (nx === e ? 0 : 0.5); nx.on[m.dir].push(c);
  }
  posOn(m.e, m.dir, m.d, _p);
  // turn smoothly into the new heading
  let dy = _p.yaw - c.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
  c.yaw += dy * Math.min(1, dt * 5);
  const k = Math.min(1, dt * 8); c.x += (_p.x - c.x) * k; c.z += (_p.z - c.z) * k;
  c.y = heightAt(c.x, c.z);
  if (c.box && m.v > 0.3) { removeBox(c.box); c.box = null; }
}

// ---------------------------------------------------------------- damage
function hurt(c, dmg, by) {
  if (!c.alive || NETF.client || dmg <= 0) return;
  c.hp -= dmg; if (c.mover) c.mover.panic = 14;
  if (c.hp < c.K.hp * 0.35) c.smoke = 1;
  if (c.hp <= 0) wreck(c, false, by);
}
function wreck(c, quiet, by) {
  c.alive = false; c.hp = 0;
  if (c.mover) { const m = c.mover; m.v = 0; const i = m.e.on[m.dir].indexOf(c); if (i >= 0) m.e.on[m.dir].splice(i, 1); c.mover = null; const P = c.place, j = P ? P.movers.indexOf(c) : -1; if (j >= 0) { P.movers.splice(j, 1); P.cars.push(c); } }
  wrecks.push(c);
  (URBAN.wrecks ||= new Set()).add(c.seed);
  if (c.box) { removeBox(c.box); c.box = null; }
  if (quiet) return;
  const y = c.y + c.K.H * 0.6;
  explosionFx(c.x, y, c.z, c.kind === 'bus' ? 3 : 2); sfx('boom', { x: c.x, y, z: c.z, big: 2, kind: 'vehicle' });
  c.fire = burn(c.x, c.y + c.K.H * 0.7, c.z, c.kind === 'bus' ? 2.2 : 1.4, 45);
  // whoever stands next to it gets hurt (online only the host decides that)
  if (!NETF.client) for (const a of actors) {
    if (!a.alive || a.veh) continue; const d = Math.hypot(a.p.x - c.x, a.p.z - c.z); if (d > 6) continue;
    damage(a, { zone: 'chest', dmg: 110 * (1 - d / 6), explosive: true, attacker: by, weapon: 'Car explosion', dist: d, dir: { x: (a.p.x - c.x) / (d || 1), y: 0.3, z: (a.p.z - c.z) / (d || 1) }, x: a.p.x, y: a.p.y + 1, z: a.p.z });
  }
  // the cars beside it may go too
  for (const o of cars) if (o !== c && o.alive && Math.hypot(o.x - c.x, o.z - c.z) < 5) hurt(o, 140, by);
}

// bullets and blasts: the traffic joins the vehicles' hit tests (hitreg.js)
const near = [];
function rayCar(c, ax, ay, az, bx, by, bz) {
  const s = Math.sin(-c.yaw), co = Math.cos(-c.yaw), K = c.K;
  const lx = (x, z) => (x - c.x) * co + (z - c.z) * s, lz = (x, z) => -(x - c.x) * s + (z - c.z) * co;
  const o = [lx(ax, az), ay - c.y, lz(ax, az)], d = [lx(bx, bz) - o[0], by - c.y - o[1], lz(bx, bz) - o[2]];
  const lo = [-K.W / 2, 0.2, -K.L / 2], hi = [K.W / 2, K.H, K.L / 2];
  let t0 = 0, t1 = 1, axn = -1, sg = 1;
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]) < 1e-9) { if (o[i] < lo[i] || o[i] > hi[i]) return null; continue; }
    let ta = (lo[i] - o[i]) / d[i], tb = (hi[i] - o[i]) / d[i], g = -1;
    if (ta > tb) { const q = ta; ta = tb; tb = q; g = 1; }
    if (ta > t0) { t0 = ta; axn = i; sg = g; }
    t1 = Math.min(t1, tb); if (t0 > t1) return null;
  }
  const nl = [0, 0, 0]; if (axn >= 0) nl[axn] = sg; else nl[1] = 1;
  const c2 = Math.cos(c.yaw), s2 = Math.sin(c.yaw);
  return { t: t0, x: ax + (bx - ax) * t0, y: ay + (by - ay) * t0, z: az + (bz - az) * t0, nx: nl[0] * c2 + nl[2] * s2, ny: nl[1], nz: -nl[0] * s2 + nl[2] * c2, v: c, civ: true };
}
// (put in place when the traffic first starts, once every module has filled in its own)
let vRay = null, vHit = null, vBlast = null, hooked = false;
function hook() {
if (hooked) return; hooked = true; vRay = VEH.ray; vHit = VEH.hit; vBlast = VEH.blast;
VEH.ray = (ax, ay, az, bx, by, bz, ...rest) => {
  const v = vRay?.(ax, ay, az, bx, by, bz, ...rest);
  if (!near.length) return v;
  // gunfire close by: the drivers around hear it
  if (clock - alarm.t > 0.4) { alarm.x = bx; alarm.z = bz; alarm.t = clock; }
  const x0 = Math.min(ax, bx) - 7, x1 = Math.max(ax, bx) + 7, z0 = Math.min(az, bz) - 7, z1 = Math.max(az, bz) + 7;
  let best = v;
  for (const c of near) {
    if (c.x < x0 || c.x > x1 || c.z < z0 || c.z > z1) continue;
    const h = rayCar(c, ax, ay, az, bx, by, bz); if (h && (!best || h.t < best.t)) best = h;
  }
  return best;
};
VEH.hit = (v, cal, owner, ...rest) => { if (v?.civ) { hurt(v, cal.dmg * cal.pen * 0.25, owner); return; } vHit?.(v, cal, owner, ...rest); };
VEH.blast = (x, y, z, R, D, owner, kind, direct, wh) => {
  vBlast?.(x, y, z, R, D, owner, kind, direct, wh);
  alarm.x = x; alarm.z = z; alarm.t = clock;
  const scale = wh ? wh.vehMul * 1.5 : kind === 'rocket' ? 1.5 : kind === 'gl' ? 0.9 : 0.5, RR = wh ? Math.min(R, wh.lethal * 2 + 4) : R;
  for (const c of near) {
    if (!c.alive) continue; const d = Math.max(0, Math.hypot(c.x - x, c.y + 1 - y, c.z - z) - c.K.L * 0.3);
    let dmg = d < RR ? D * scale * Math.pow(1 - d / RR, 1.2) : 0; if (direct === c) dmg += 520;
    hurt(c, dmg, owner);
  }
};
}

// ---------------------------------------------------------------- each frame
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(1, 1, 1), _v = new THREE.Vector3(), _c = new THREE.Color();
export function initTraffic(group) { clearTraffic(); G = group; makeMeshes(group); if (!ready) loadDeps(); }
export function clearTraffic() {
  for (const id of [...placeOf.keys()]) leave(id);
  cars.length = 0; near.length = 0; wrecks.length = 0;
  if (mesh) for (const k of Object.values(mesh)) for (const im of [k.paint, k.rest]) { G?.remove(im); im.geometry.dispose(); im.material.dispose(); }
  mesh = null; G = null;
}
export const _cars = () => cars;
export const trafficStats = { cars: 0, moving: 0, drawn: 0 };
export function updateTraffic(dt, px, pz) {
  if (!mesh || !ready) return;
  clock += dt;
  // the towns within reach come and go
  if ((scanT -= dt) <= 0) {
    scanT = 1;
    for (const [id, L] of URBAN.places) { const d = Math.hypot(L.p.x - px, L.p.z - pz) - L.p.r; if (d < ACTIVE && !placeOf.has(id)) enter(L); }
    for (const [id, P] of placeOf) if (Math.hypot(P.L.p.x - px, P.L.p.z - pz) - P.L.p.r > ACTIVE + 300) leave(id);
    // keep the number of cars on the move topped up (the ones far behind you are dropped and others set off elsewhere)
    for (const P of placeOf.values()) {
      for (const c of [...P.movers]) if (Math.hypot(c.x - px, c.z - pz) > ACTIVE) { const m = c.mover, i = m.e.on[m.dir].indexOf(c); if (i >= 0) m.e.on[m.dir].splice(i, 1); P.movers.splice(P.movers.indexOf(c), 1); cars.splice(cars.indexOf(c), 1); if (c.box) { removeBox(c.box); c.box = null; } }
      if (!NETF.client) for (let k = P.movers.length; k < P.want; k++) spawnMover(P, px, pz);
    }
  }
  // gunfire or a blast nearby: everyone driving within earshot puts their foot down
  if (clock - alarm.t < 0.1) for (const P of placeOf.values()) for (const c of P.movers) if (Math.hypot(c.x - alarm.x, c.z - alarm.z) < 90) c.mover.panic = 12 + Math.random() * 6;
  near.length = 0; let moving = 0;
  for (const c of cars) {
    const d = Math.hypot(c.x - px, c.z - pz);
    if (c.mover && c.alive) { moving++; drive(c, dt); }
    if (d < DRAW) near.push(c);
    // something solid to bump into and hide behind when it's close and standing still
    const still = !c.mover || c.mover.v < 0.3;
    if (d < BOXR && still && !c.box) { const ax = Math.abs(Math.sin(c.yaw)) * c.K.L + Math.abs(Math.cos(c.yaw)) * c.K.W, az = Math.abs(Math.cos(c.yaw)) * c.K.L + Math.abs(Math.sin(c.yaw)) * c.K.W; c.box = addBox({ x0: c.x - ax * 0.45, x1: c.x + ax * 0.45, y0: c.y + 0.25, y1: c.y + c.K.H * (c.alive ? 0.95 : 0.7), z0: c.z - az * 0.45, z1: c.z + az * 0.45, mat: 'steel', col: 0x555555, car: true }); }
    else if (c.box && d > BOXR + 40) { removeBox(c.box); c.box = null; }
    if (c.smoke > 0 && c.alive && Math.random() < dt * 4) puff(c.x, c.y + c.K.H, c.z, 0x2a2826, 0.9, 3, 0, 1.2, 0);
  }
  // draw the nearest of each kind
  near.sort((a, b) => Math.hypot(a.x - px, a.z - pz) - Math.hypot(b.x - px, b.z - pz));
  const n = { car: 0, van: 0, bus: 0 };
  for (const c of near) {
    const M = mesh[c.kind], i = n[c.kind]; if (i >= c.K.n) continue; n[c.kind]++;
    _e.set(c.alive ? 0 : 0.04, c.yaw, c.alive ? 0 : -0.03); _q.setFromEuler(_e); _v.set(c.x, c.y + (c.alive ? 0 : -0.18), c.z);
    _m.compose(_v, _q, _s); M.paint.setMatrixAt(i, _m); M.rest.setMatrixAt(i, _m);
    M.paint.setColorAt(i, c.alive ? c.col : _c.copy(c.col).lerp(WRECK, 0.85));
  }
  for (const k in mesh) { const M = mesh[k]; M.paint.count = M.rest.count = n[k]; M.paint.instanceMatrix.needsUpdate = M.rest.instanceMatrix.needsUpdate = true; if (M.paint.instanceColor) M.paint.instanceColor.needsUpdate = true; }
  trafficStats.cars = cars.length; trafficStats.moving = moving; trafficStats.drawn = near.length;
}
