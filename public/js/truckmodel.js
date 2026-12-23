// The M-series 6x6 cargo truck with an armoured cab, set up as an ammunition carrier, from four photos of a model (both
// sides, front and rear). Local axes as the 4x4: +X right, +Y up, -Z forward, ground at y = 0 under the wheels.
// 7.0 m long, 2.44 m wide, 2.9 m to the cab roof. Front axle 2.1 m ahead of the middle, a rear tandem behind.
// Everything that never moves is merged into one mesh per material; the load in the bed is ordered so that it can be
// shown shrinking (drawRange) as the truck hands its ammunition out.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export const WR = 0.56, TRACK = 1.0, AXLES = [-2.1, 1.2, 2.5];
// cab: bottom, the waist where the upper sides start to lean in, roof; half widths at the waist and the roof
const CB = 1.39, CW = 2.1, CR = 2.88, HW = 1.15, HR = 0.98, CF = -3.42, CK = -1.38;
const FLOOR = 1.45, BED = { x: 1.22, z0: -0.92, z1: 3.45, wall: 2.04, rack: 2.56 };
const HATCH = { z: -2.12, r: 0.44 };
export const TRUCK_SEATS = [
  { name: 'Driver', x: -0.52, y: 1.95, z: -1.95, drive: true, eye: [0, 0.6, -0.05] },
  { name: 'Roof gun', x: 0, y: 1.76, z: HATCH.z + 0.08, gun: true, stand: true, eye: [0, 1.64, 0] },
  { name: 'Passenger', x: 0.52, y: 1.95, z: -1.95, eye: [0, 0.6, -0.05] },
  { name: 'Load bed', x: -0.74, y: 1.97, z: -0.42, eye: [0, 0.6, -0.05] },
];
export const TRUCK_MG = [0, 3.12, HATCH.z];
// where your eyes are in each seat, for the inside view
export const TRUCK_EYES = TRUCK_SEATS.map(s => [s.x + s.eye[0], s.y + s.eye[1], s.z + s.eye[2]]);
// the solid parts: chassis and bed, the armoured cab, the load (the bed seat at its front corner stays open)
export const TRUCK_BOXES = [
  { x0: -1.24, x1: 1.24, y0: 0.6, y1: 2.05, z0: -0.92, z1: 3.5 },
  { x0: -1.15, x1: 1.15, y0: 0.75, y1: 2.9, z0: -3.55, z1: -1.38 },
  { x0: -0.95, x1: 0.95, y0: 0.6, y1: 1.4, z0: -1.38, z1: -0.92 },
  { x0: -1.15, x1: 1.15, y0: 2.05, y1: 2.9, z0: 0.05, z1: 3.4 },
];

// ---------- colours
const C = {
  tan: 0xb3a27c, tanD: 0x8f8162, dark: 0x2c2b27, black: 0x141414, rubber: 0x1c1c1b, steel: 0x5b5a55, rust: 0x6b5443, olive: 0x4c5636, oliveD: 0x3c4430,
  green: 0x56603f, khaki: 0x9a8a62, card: 0xb59d76, strap: 0x7a6c50, buckle: 0x8d8f8c, red: 0x9c1d12, amber: 0xd98a1a, lens: 0xf2eedf,
  inner: 0x5f6150, innerD: 0x3f413a, seat: 0x2d2e2a, dash: 0x26272a, yellow: 0xc9a21e, glass: 0x9ab0b8,
};

// ---------- painted textures (only in a browser: the headless checks build the shapes without them)
const hasDoc = typeof document !== 'undefined';
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const rnd = s => () => (s = (s * 16807) % 2147483647) / 2147483647;
function canvasTex(cv, repeat = false) { const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; }
// tan paint: mottled, chipped, streaked by rain; tiles every 1.6 m (vertex colours add dust low down)
function paintTex() {
  const S = 512, cv = canvas(S, S), c = cv.getContext('2d'), R = rnd(5);
  c.fillStyle = '#ece7dc'; c.fillRect(0, 0, S, S);
  const blob = (x, y, r, col, a) => { for (const dx of [-S, 0, S]) for (const dy of [-S, 0, S]) { const g = c.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, r); g.addColorStop(0, `rgba(${col},${a})`); g.addColorStop(1, `rgba(${col},0)`); c.fillStyle = g; c.fillRect(x + dx - r, y + dy - r, r * 2, r * 2); } };
  for (let i = 0; i < 260; i++) blob(R() * S, R() * S, 12 + R() * 70, R() < 0.55 ? '90,78,55' : '235,225,200', 0.06);
  // rain streaks
  for (let i = 0; i < 140; i++) { const x = R() * S, y = R() * S, l = 20 + R() * 90; c.strokeStyle = `rgba(80,68,48,${0.04 + R() * 0.06})`; c.lineWidth = 1 + R() * 2; c.beginPath(); c.moveTo(x, y); c.lineTo(x + (R() - 0.5) * 4, y + l); c.stroke(); }
  // chips and scratches showing dark primer
  for (let i = 0; i < 160; i++) { c.fillStyle = `rgba(60,55,45,${0.25 + R() * 0.4})`; const x = R() * S, y = R() * S; c.beginPath(); c.ellipse(x, y, 0.6 + R() * 2.2, 0.5 + R() * 1.4, R() * 3, 0, 7); c.fill(); }
  for (let i = 0; i < 40; i++) { const x = R() * S, y = R() * S; c.strokeStyle = `rgba(70,62,50,${0.2 + R() * 0.2})`; c.lineWidth = 0.7; c.beginPath(); c.moveTo(x, y); c.lineTo(x + (R() - 0.5) * 30, y + (R() - 0.5) * 12); c.stroke(); }
  // fine grain
  const d = c.getImageData(0, 0, S, S); for (let i = 0; i < d.data.length; i += 4) { const n = (R() - 0.5) * 14; d.data[i] += n; d.data[i + 1] += n; d.data[i + 2] += n; } c.putImageData(d, 0, 0);
  return canvasTex(cv, true);
}
// plank crates: the top half has a stencil, the bottom half is plain boards
function woodTex() {
  const W = 512, H = 512, cv = canvas(W, H), c = cv.getContext('2d'), R = rnd(9);
  for (const [y0, stencil] of [[0, true], [256, false]]) {
    for (let k = 0; k < 4; k++) {
      const y = y0 + k * 64, tone = 150 + R() * 40;
      c.fillStyle = `rgb(${tone},${tone * 0.68},${tone * 0.42})`; c.fillRect(0, y, W, 64);
      for (let i = 0; i < 40; i++) { c.strokeStyle = `rgba(70,40,20,${0.08 + R() * 0.12})`; c.lineWidth = 1 + R() * 1.5; c.beginPath(); const yy = y + 4 + R() * 56; c.moveTo(0, yy); c.bezierCurveTo(W * 0.3, yy + (R() - 0.5) * 8, W * 0.6, yy + (R() - 0.5) * 8, W, yy + (R() - 0.5) * 6); c.stroke(); }
      if (R() < 0.6) { c.fillStyle = 'rgba(60,35,18,.35)'; c.beginPath(); c.ellipse(R() * W, y + 32, 6, 4, 0, 0, 7); c.fill(); }
      c.fillStyle = 'rgba(30,18,10,.8)'; c.fillRect(0, y + 62, W, 3);
      c.fillStyle = 'rgba(40,40,40,.8)'; for (const x of [18, W - 18]) for (const dy of [18, 46]) { c.beginPath(); c.arc(x, y + dy, 2.5, 0, 7); c.fill(); }
    }
    // end battens
    c.fillStyle = 'rgba(90,55,28,.55)'; c.fillRect(0, y0, 34, 256); c.fillRect(W - 34, y0, 34, 256);
    if (stencil) {
      c.fillStyle = 'rgba(214,190,70,.85)'; c.textAlign = 'center'; c.font = '700 44px "Arial Narrow",Arial,sans-serif';
      c.fillText('CARTRIDGES 5.56MM', W / 2, y0 + 92); c.font = '700 34px "Arial Narrow",Arial,sans-serif'; c.fillText('1680 ROUNDS  BALL M855', W / 2, y0 + 140);
      c.fillRect(110, y0 + 160, W - 220, 8); c.font = '600 28px "Arial Narrow",Arial,sans-serif'; c.fillText('LOT CC-24-117   1.4S', W / 2, y0 + 200);
    }
  }
  return canvasTex(cv);
}
// olive canvas for the tarp
function tarpTex() {
  const S = 256, cv = canvas(S, S), c = cv.getContext('2d'), R = rnd(13);
  c.fillStyle = '#6f7353'; c.fillRect(0, 0, S, S);
  for (let y = 0; y < S; y += 2) { c.fillStyle = `rgba(40,44,30,${0.05 + R() * 0.06})`; c.fillRect(0, y, S, 1); }
  for (let x = 0; x < S; x += 2) { c.fillStyle = `rgba(200,200,170,${0.03 + R() * 0.04})`; c.fillRect(x, 0, 1, S); }
  for (let i = 0; i < 50; i++) { const x = R() * S, y = R() * S, r = 10 + R() * 40, g = c.createRadialGradient(x, y, 0, x, y, r), d = R() < 0.5 ? '40,40,28' : '170,165,130'; g.addColorStop(0, `rgba(${d},.12)`); g.addColorStop(1, `rgba(${d},0)`); c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2); }
  return canvasTex(cv, true);
}
// the driver's instruments: speedometer, rev counter, four small gauges and a row of warning lamps
function gaugeTex() {
  const cv = canvas(512, 192), c = cv.getContext('2d');
  c.fillStyle = '#1b1c1e'; c.fillRect(0, 0, 512, 192);
  const dial = (x, y, r, n, label) => {
    c.fillStyle = '#0c0c0d'; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); c.strokeStyle = '#6a6c70'; c.lineWidth = 3; c.stroke();
    c.strokeStyle = '#e8e4d8'; c.lineWidth = 2;
    for (let i = 0; i <= n; i++) { const a = Math.PI * 0.75 + i / n * Math.PI * 1.5; c.beginPath(); c.moveTo(x + Math.cos(a) * r * 0.78, y + Math.sin(a) * r * 0.78); c.lineTo(x + Math.cos(a) * r * 0.92, y + Math.sin(a) * r * 0.92); c.stroke(); }
    c.fillStyle = '#e8e4d8'; c.font = `600 ${Math.round(r * 0.22)}px Arial`; c.textAlign = 'center'; c.fillText(label, x, y + r * 0.55);
  };
  dial(96, 96, 82, 12, 'km/h'); dial(272, 96, 70, 8, 'x100 rpm');
  for (const [i, l] of ['FUEL', 'TEMP', 'OIL', 'AIR'].entries()) dial(392 + (i % 2) * 74, 52 + (i > 1 ? 88 : 0), 32, 4, l);
  for (const [i, col] of ['#3c7a2c', '#b8811c', '#9e2a1c', '#2c5a9e', '#b8811c'].entries()) { c.fillStyle = col; c.fillRect(184 + i * 34, 170, 24, 12); }
  return canvasTex(cv);
}
// decals: the orange hazard placard on the bed, and unit codes in two colours
function decalTex() {
  const cv = canvas(512, 256), c = cv.getContext('2d');
  c.clearRect(0, 0, 512, 256);
  c.save(); c.translate(128, 128); c.rotate(Math.PI / 4); c.fillStyle = '#d9761c'; c.fillRect(-82, -82, 164, 164); c.strokeStyle = '#1a1a1a'; c.lineWidth = 6; c.strokeRect(-74, -74, 148, 148); c.restore();
  c.fillStyle = '#1a1a1a'; c.textAlign = 'center'; c.font = '700 64px Arial'; c.fillText('1.4', 128, 130); c.font = '700 30px Arial'; c.fillText('S', 128, 176);
  c.fillStyle = '#2a2824'; c.font = '700 60px "Arial Narrow",Arial,sans-serif'; c.fillText('AMMO', 384, 80);
  c.font = '700 44px "Arial Narrow",Arial,sans-serif'; c.fillText('CS 4-14', 384, 150); c.fillText('IF 2-07', 384, 220);
  return canvasTex(cv);
}

// ---------- shared materials (one set for every truck)
let MATS = null;
export function truckMaterials() {
  if (MATS) return MATS;
  const tex = hasDoc ? { paint: paintTex(), wood: woodTex(), tarp: tarpTex(), gauge: gaugeTex(), decal: decalTex() } : {};
  if (tex.paint) tex.paint.repeat.set(1, 1);
  if (tex.tarp) tex.tarp.repeat.set(1, 1);
  MATS = {
    paint: new THREE.MeshStandardMaterial({ vertexColors: true, map: tex.paint || null, roughness: 0.82, metalness: 0.08 }),
    plain: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }),
    metal: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.55 }),
    rubber: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }),
    wood: new THREE.MeshStandardMaterial({ vertexColors: true, map: tex.wood || null, roughness: 0.9 }),
    tarp: new THREE.MeshStandardMaterial({ vertexColors: true, map: tex.tarp || null, roughness: 0.95 }),
    lamp: new THREE.MeshBasicMaterial({ vertexColors: true }),
    gauge: new THREE.MeshStandardMaterial({ color: 0xffffff, map: tex.gauge || null, roughness: 0.4, emissive: 0x222222, emissiveMap: tex.gauge || null }),
    decal: new THREE.MeshStandardMaterial({ map: tex.decal || null, transparent: true, alphaTest: 0.4, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -2, depthWrite: false, visible: !!tex.decal }),
    glass: new THREE.MeshStandardMaterial({ color: C.glass, transparent: true, opacity: 0.28, roughness: 0.08, metalness: 0.2, depthWrite: false, side: THREE.DoubleSide }),
  };
  MATS.wood.userData.tint = 0xa87a4c; MATS.tarp.userData.tint = 0x6f7353;
  return MATS;
}

// ---------- geometry helpers: every piece is moved into place and coloured, then merged by material
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(), _p = new THREE.Vector3();
const DUST = new THREE.Color(0x8c7d62);
class Parts {
  constructor() { this.g = {}; this.dirt = true; }
  // add a geometry: position, rotation (radians, XYZ), colour, material key; `dirty` lets dust settle on it low down
  add(key, geo, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, col = 0xffffff, o = {}) {
    let g = geo.index ? geo.toNonIndexed() : geo.clone();
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    _m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), _s.set(o.sx ?? 1, o.sy ?? 1, o.sz ?? 1));
    if (o.pre) g.applyMatrix4(o.pre);
    g.applyMatrix4(_m);
    if (o.post) g.applyMatrix4(o.post);
    const n = g.attributes.position.count, pos = g.attributes.position.array;
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    if (key === 'paint' || key === 'tarp') triUV(g, key === 'paint' ? 1 / 1.6 : 1 / 1.2);
    if (o.uv) o.uv(g);
    const base = new THREE.Color(col), cols = new Float32Array(n * 3), c = new THREE.Color();
    const dirt = o.dirt ?? (key !== 'lamp' && key !== 'gauge' && !o.inside);
    for (let i = 0; i < n; i++) {
      c.copy(base); const y = pos[i * 3 + 1];
      if (dirt) { const f = Math.max(0, Math.min(1, (1.7 - y) / 1.5)); c.lerp(DUST, f * 0.45); if (y < 0.7) c.multiplyScalar(0.8 + y * 0.28); }
      cols[i * 3] = c.r; cols[i * 3 + 1] = c.g; cols[i * 3 + 2] = c.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    (this.g[key] ||= []).push(g);
    return g;
  }
  mesh(key, mats) { const list = this.g[key]; if (!list?.length) return null; const m = new THREE.Mesh(mergeGeometries(list), mats[key]); m.castShadow = key !== 'glass' && key !== 'decal'; m.receiveShadow = true; return m; }
  group(mats) { const g = new THREE.Group(); for (const k of Object.keys(this.g)) { const m = this.mesh(k, mats); if (m) g.add(m); } return g; }
}
// UVs from whichever axis a face looks along, so the paint runs across panels without seams to speak of
function triUV(g, s) {
  const p = g.attributes.position.array, uv = g.attributes.uv.array, a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
  for (let t = 0; t < p.length / 9; t++) {
    a.fromArray(p, t * 9); b.fromArray(p, t * 9 + 3); c.fromArray(p, t * 9 + 6);
    n.subVectors(b, a).cross(c.clone().sub(a)); const ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z);
    for (let k = 0; k < 3; k++) { const i = t * 3 + k, x = p[i * 3], y = p[i * 3 + 1], z = p[i * 3 + 2]; if (ax >= ay && ax >= az) { uv[i * 2] = z * s; uv[i * 2 + 1] = y * s; } else if (ay >= az) { uv[i * 2] = x * s; uv[i * 2 + 1] = z * s; } else { uv[i * 2] = x * s; uv[i * 2 + 1] = y * s; } }
  }
}
const BOX = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const RBOX = (w, h, d, r = 0.03, seg = 2) => new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2.01, h / 2.01, d / 2.01));
const CYL = (r, h, s = 12, r2 = r) => new THREE.CylinderGeometry(r2, r, h, s);
// a round tube between two points
function tube(P, key, a, b, r, col, seg = 8) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A), L = d.length();
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()), e = new THREE.Euler().setFromQuaternion(q);
  const m = A.addScaledVector(d, 0.5);
  P.add(key, CYL(r, L, seg), m.x, m.y, m.z, e.x, e.y, e.z, col);
}
// a bent pipe through a list of points
function pipe(P, key, pts, r, col, seg = 8) { for (let i = 0; i < pts.length - 1; i++) tube(P, key, pts[i], pts[i + 1], r, col, seg); for (let i = 1; i < pts.length - 1; i++) P.add(key, new THREE.SphereGeometry(r, seg, 4), ...pts[i], 0, 0, 0, col); }
// a flat plate cut from a 2D outline (with holes), `t` thick. Built in its own XY plane, extruded along +Z.
function plate(pts, holes = [], t = 0.04) {
  const s = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
  for (const h of holes) s.holes.push(new THREE.Path(h.map(([x, y]) => new THREE.Vector2(x, y))));
  return new THREE.ExtrudeGeometry(s, { depth: t, bevelEnabled: false, curveSegments: 12 });
}
const circle = (cx, cy, r, n = 24) => Array.from({ length: n }, (_, i) => [cx + Math.cos(-i / n * 6.2832) * r, cy + Math.sin(-i / n * 6.2832) * r]);
// rivet heads along a line on a face looking along `nrm` ('x+', 'x-', 'y+', 'z-', 'z+')
const RIV = CYL(0.013, 0.012, 6, 0.009);
function rivets(P, a, b, n, nrm, col = C.tan) {
  const r = { 'x+': [0, 0, -Math.PI / 2], 'x-': [0, 0, Math.PI / 2], 'y+': [0, 0, 0], 'z-': [-Math.PI / 2, 0, 0], 'z+': [Math.PI / 2, 0, 0] }[nrm];
  for (let i = 0; i < n; i++) { const t = n === 1 ? 0.5 : i / (n - 1); P.add('paint', RIV, a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, ...r, col); }
}
// the outline of a rectangle with its corners cut
const chamfer = (x0, y0, x1, y1, k) => [[x0 + k, y0], [x1 - k, y0], [x1, y0 + k], [x1, y1 - k], [x1 - k, y1], [x0 + k, y1], [x0, y1 - k], [x0, y0 + k]];

// ---------- the armoured cab: outer skin in tan, a lining inside, both cut round the windows
function cab(P, tc) {
  const lean = Math.atan2(HW - HR, CR - CW), Lup = Math.hypot(HW - HR, CR - CW);
  // a wall plate twice: painted outside, lined inside
  const wall = (pts, holes, place) => { P.add('paint', plate(pts, holes, 0.028), 0, 0, 0, 0, 0, 0, C.tan, { post: place(0) }); P.add('plain', plate(pts, holes, 0.02), 0, 0, 0, 0, 0, 0, C.inner, { post: place(0.028), inside: true }); };
  const S = Math.sin(lean), Co = Math.cos(lean), V = THREE.Vector3;
  // a side plate's own (u, v) plane put on the cab side: u runs along z, v up the plate, its depth inward
  const sideM = (sx, upper, d = 0) => { const n = upper ? new V(-sx * Co, -S, 0) : new V(-sx, 0, 0); const m = new THREE.Matrix4().makeBasis(new V(0, 0, sx), upper ? new V(-sx * S, Co, 0) : new V(0, 1, 0), n); return m.setPosition(new V(sx * HW, upper ? CW : 0, 0).addScaledVector(n, d)); };
  const sidePt = (sx, upper, z, v, d = 0) => new V(sx * z, v, 0).applyMatrix4(sideM(sx, upper, d));
  const uv2 = (sx, pts) => pts.map(([z, v]) => [sx * z, v]);
  const lowPts = [[CK, CB], [-3.25, CB], [CF, 1.87], [CF, CW], [CK, CW]];
  const upPts = [[CK, 0], [CF, 0], [CF, Lup], [CK, Lup]];
  const win = chamfer(-2.78, 0.14, -2.28, 0.64, 0.09);
  const dz0 = -3.12, dz1 = -2.0;
  for (const sx of [-1, 1]) {
    const out = sx > 0 ? 'x+' : 'x-', rz = sx > 0 ? -Math.PI / 2 + lean : Math.PI / 2 - lean;
    wall(uv2(sx, lowPts), [], d => sideM(sx, false, d));
    wall(uv2(sx, upPts), [uv2(sx, win)], d => sideM(sx, true, d));
    // the door: a raised plate in two parts (below and above the waist) with its own window frame
    P.add('paint', plate(uv2(sx, chamfer(dz0, CB + 0.07, dz1, CW, 0.06)), [], 0.016), 0, 0, 0, 0, 0, 0, C.tan, { post: sideM(sx, false, -0.016) });
    P.add('paint', plate(uv2(sx, chamfer(dz0, -0.02, dz1, Lup - 0.08, 0.05)), [uv2(sx, win)], 0.016), 0, 0, 0, 0, 0, 0, C.tan, { post: sideM(sx, true, -0.016) });
    const fr = chamfer(-2.84, 0.08, -2.22, 0.7, 0.11);
    for (let i = 0; i < fr.length; i++) { const a = sidePt(sx, true, ...fr[i], -0.03), b = sidePt(sx, true, ...fr[(i + 1) % fr.length], -0.03); tube(P, 'paint', a.toArray(), b.toArray(), 0.02, C.tan, 4); }
    P.add('glass', plate(uv2(sx, win), [], 0.008), 0, 0, 0, 0, 0, 0, 0xffffff, { post: sideM(sx, true, 0.012), dirt: false });
    // hinges on the rear edge of the door, the handle, the lock
    for (const y of [1.6, 1.95]) { P.add('paint', BOX(0.03, 0.09, 0.2), sx * (HW + 0.03), y, dz1 - 0.02, 0, 0, 0, C.tan); P.add('metal', CYL(0.02, 0.12), sx * (HW + 0.05), y, dz1 + 0.09, 0, 0, 0, C.tanD); }
    { const h = sidePt(sx, true, dz1 - 0.02, 0.45, -0.03); P.add('paint', BOX(0.03, 0.09, 0.2), h.x, h.y, h.z, 0, 0, sx * lean, C.tan); }
    P.add('metal', BOX(0.04, 0.03, 0.22), sx * (HW + 0.05), 1.72, -2.95, 0, 0, 0, C.steel); for (const z of [-3.04, -2.86]) P.add('metal', BOX(0.05, 0.04, 0.03), sx * (HW + 0.03), 1.72, z, 0, 0, 0, C.steel);
    P.add('paint', BOX(0.03, 0.14, 0.09), sx * (HW + 0.03), 1.95, -3.03, 0, 0, 0, C.tanD);
    // a seam strip along the waist
    P.add('paint', BOX(0.02, 0.05, 2.0), sx * (HW + 0.01), CW - 0.025, (CK + CF) / 2, 0, 0, 0, C.tan);
    // rivets: round the door, along the seams, round the window
    rivets(P, [sx * (HW + 0.02), CB + 0.12, dz0 + 0.04], [sx * (HW + 0.02), CW - 0.1, dz0 + 0.04], 5, out);
    rivets(P, [sx * (HW + 0.02), CB + 0.1, dz0 + 0.1], [sx * (HW + 0.02), CB + 0.1, dz1 - 0.1], 6, out);
    rivets(P, [sx * (HW + 0.004), CB + 0.08, dz1 + 0.12], [sx * (HW + 0.004), CB + 0.08, CK - 0.08], 4, out);
    rivets(P, [sx * (HW + 0.004), CB + 0.2, -3.3], [sx * (HW + 0.004), CW - 0.1, -3.3], 4, out);
    rivets(P, [sx * (HW + 0.004), 1.55, -1.6], [sx * (HW + 0.004), CW - 0.12, -1.6], 3, out);
    for (const [z, v] of [[-2.9, 0.06], [-2.5, 0.06], [-2.15, 0.06], [-2.9, 0.74], [-2.5, 0.74], [-2.15, 0.74], [-2.98, 0.4], [-2.08, 0.4], [-1.6, 0.2], [-1.6, 0.6], [-3.3, 0.3]]) { const w = sidePt(sx, true, z, v, z < dz0 || z > dz1 ? -0.004 : -0.02); P.add('paint', RIV, w.x, w.y, w.z, 0, 0, rz, C.tan); }
    // the panel under the cab ahead of the wheel, with the cooling louvres
    P.add('paint', BOX(0.03, 0.4, 0.72), sx * (HW - 0.03), 1.19, -3.06, 0, 0, 0, C.tan);
    for (let k = 0; k < 6; k++) P.add('plain', BOX(0.02, 0.26, 0.035), sx * (HW - 0.01), 1.17, -3.3 + k * 0.08, 0, 0, 0, C.dark);
    // team colour plate and unit code on the door
    P.add('plain', BOX(0.01, 0.16, 0.26), sx * (HW + 0.026), 1.66, -2.45, 0, 0, 0, tc, { dirt: false });
    // the grab handle by the door and the cab step bracket
    pipe(P, 'metal', [[sx * (HW + 0.02), 1.5, -3.25], [sx * (HW + 0.07), 1.5, -3.25], [sx * (HW + 0.07), 2.0, -3.25], [sx * (HW + 0.02), 2.0, -3.25]], 0.016, C.tanD, 6);
    // mirrors on tube arms
    const mx = sx * 1.52;
    pipe(P, 'metal', [[sx * HW, 2.58, -3.3], [mx, 2.62, -3.32], [mx, 2.08, -3.32], [sx * HW, 2.06, -3.28]], 0.017, C.tanD, 6);
    P.add('paint', RBOX(0.07, 0.46, 0.2, 0.02), mx + sx * 0.02, 2.35, -3.24, 0, -sx * 0.15, 0, C.tan);
    P.add('metal', BOX(0.01, 0.4, 0.15), mx + sx * 0.02, 2.35, -3.13, 0, -sx * 0.15, 0, 0x8a959c);
    // front wheel fender: a flat top, a lip and the angled splash panel behind the wheel
    P.add('paint', BOX(0.5, 0.04, 1.3), sx * 1.0, 1.33, -2.15, 0, 0, 0, C.tan);
    P.add('paint', BOX(0.04, 0.2, 1.3), sx * 1.24, 1.24, -2.15, 0, 0, 0, C.tan);
    P.add('paint', BOX(0.46, 0.04, 0.55), sx * 1.0, 1.12, -1.32, -0.95, 0, 0, C.tan);
    // the step ahead of the front wheel
    P.add('metal', BOX(0.3, 0.025, 0.28), sx * 1.15, 0.62, -2.95, 0, 0, 0, C.steel); for (const z of [-3.07, -2.83]) tube(P, 'paint', [sx * 1.15, 0.62, z], [sx * 1.0, 1.3, z], 0.018, C.tan, 5);
  }
  // front: the lower plate leans back toward the bottom and carries the grille vents; above it the wall with two windscreens
  { const L = Math.hypot(1.87 - CB, CF - -3.25), a = Math.atan2(-3.25 - CF, 1.87 - CB);
    const pts = [[-HW, 0], [HW, 0], [HW, L], [-HW, L]];
    const place = d => new THREE.Matrix4().makeTranslation(0, CB, -3.25).multiply(new THREE.Matrix4().makeRotationX(-a)).multiply(new THREE.Matrix4().makeTranslation(0, 0, d));
    P.add('paint', plate(pts, [], 0.028), 0, 0, 0, 0, 0, 0, C.tan, { post: place(0) }); P.add('plain', plate(pts, [], 0.02), 0, 0, 0, 0, 0, 0, C.inner, { post: place(0.028), inside: true });
    // two banks of horizontal vents, left and right of a centre rib, and a unit code
    { const w = new THREE.Vector3(0, 0.22, -0.008).applyMatrix4(place(0)); P.add('paint', BOX(1.1, 0.36, 0.016), w.x, w.y, w.z, -a, 0, 0, C.tan); }
    for (const sx of [-1, 1]) for (let k = 0; k < 4; k++) { const w = new THREE.Vector3(sx * 0.33, 0.1 + k * 0.075, -0.02).applyMatrix4(place(0)); P.add('plain', BOX(0.42, 0.028, 0.02), w.x, w.y, w.z, -a, 0, 0, C.black); }
    rivets(P, [-HW + 0.06, CB + 0.08, -3.27], [HW - 0.06, CB + 0.08, -3.27], 9, 'z-'); }
  // the upper front wall (drawn from outside looking back, so it is flipped to face forward)
  const fpts = [[-HW, 1.87], [HW, 1.87], [HW, CW], [HR, CR], [-HR, CR], [-HW, CW]];
  const ws = sx => chamfer(sx < 0 ? -0.86 : 0.06, 2.2, sx < 0 ? -0.06 : 0.86, 2.71, 0.06);
  { const place = d => new THREE.Matrix4().makeTranslation(0, 0, CF + d).multiply(new THREE.Matrix4().makeScale(1, 1, 1));
    // extruded along +Z: from CF backward into the cab
    P.add('paint', plate(fpts, [ws(-1), ws(1)], 0.028), 0, 0, 0, 0, 0, 0, C.tan, { post: place(0) }); P.add('plain', plate(fpts, [ws(-1), ws(1)], 0.02), 0, 0, 0, 0, 0, 0, C.inner, { post: place(0.028), inside: true });
    for (const sx of [-1, 1]) {
      P.add('glass', plate(ws(sx), [], 0.01), 0, 0, CF + 0.012, 0, 0, 0, 0xffffff, { dirt: false });
      // the bolted frame round each screen
      const f = chamfer(sx < 0 ? -0.92 : 0.0, 2.14, sx < 0 ? 0.0 : 0.92, 2.77, 0.08), hole = ws(sx);
      P.add('paint', plate(f, [hole], 0.035), 0, 0, CF - 0.035, 0, 0, 0, C.tan);
      rivets(P, [sx < 0 ? -0.86 : 0.06, 2.17, CF - 0.04], [sx < 0 ? -0.06 : 0.86, 2.17, CF - 0.04], 6, 'z-');
      rivets(P, [sx < 0 ? -0.86 : 0.06, 2.745, CF - 0.04], [sx < 0 ? -0.06 : 0.86, 2.745, CF - 0.04], 6, 'z-');
      rivets(P, [sx * 0.89, 2.22, CF - 0.04], [sx * 0.89, 2.7, CF - 0.04], 4, 'z-');
      // wiper: pivot at the top, the arm lying across the screen
      P.add('plain', CYL(0.02, 0.04), sx * 0.46, 2.78, CF - 0.05, Math.PI / 2, 0, 0, C.black);
      tube(P, 'plain', [sx * 0.46, 2.78, CF - 0.06], [sx * 0.3, 2.3, CF - 0.06], 0.009, C.black, 4); tube(P, 'plain', [sx * 0.36, 2.48, CF - 0.07], [sx * 0.22, 2.28, CF - 0.07], 0.006, C.black, 4);
    }
    // armour plate below the screens, full of rivets
    P.add('paint', BOX(2.26, 0.24, 0.03), 0, 1.99, CF - 0.015, 0, 0, 0, C.tan);
    rivets(P, [-1.05, 1.93, CF - 0.035], [1.05, 1.93, CF - 0.035], 10, 'z-'); rivets(P, [-1.05, 2.06, CF - 0.035], [1.05, 2.06, CF - 0.035], 10, 'z-');
    // corner trims to close the joins
    for (const sx of [-1, 1]) { tube(P, 'paint', [sx * HW, 1.87, CF + 0.01], [sx * HW, CW, CF + 0.01], 0.022, C.tan, 6); tube(P, 'paint', [sx * HW, CW, CF + 0.01], [sx * HR, CR, CF + 0.01], 0.022, C.tan, 6); tube(P, 'paint', [sx * HW, CB, CK], [sx * HW, CW, CK], 0.022, C.tan, 6); tube(P, 'paint', [sx * HW, CW, CK], [sx * HR, CR, CK], 0.022, C.tan, 6); }
  }
  // rear wall with a small window
  { const pts = [[-HW, CB], [HW, CB], [HW, CW], [HR, CR], [-HR, CR], [-HW, CW]], hole = chamfer(-0.34, 2.32, 0.34, 2.62, 0.04);
    P.add('paint', plate(pts, [hole], 0.028), 0, 0, CK - 0.028, 0, 0, 0, C.tan); P.add('plain', plate(pts, [hole], 0.02), 0, 0, CK - 0.048, 0, 0, 0, C.inner, { inside: true });
    P.add('glass', plate(hole, [], 0.01), 0, 0, CK - 0.03, 0, 0, 0, 0xffffff, { dirt: false });
    rivets(P, [-1.0, 1.5, CK + 0.01], [1.0, 1.5, CK + 0.01], 8, 'z+'); }
  // roof with the hatch ring cut through it, chamfered at the front
  { const pts = [[-HR, CF + 0.06], [HR, CF + 0.06], [HR, CK], [-HR, CK]].map(([x, z]) => [x, -z]);
    const hole = circle(0, -HATCH.z, HATCH.r, 28);
    P.add('paint', plate(pts, [hole], 0.03), 0, CR, 0, -Math.PI / 2, 0, 0, C.tan, {}); P.add('plain', plate(pts, [hole], 0.02), 0, CR - 0.02, 0, -Math.PI / 2, 0, 0, C.inner, { inside: true });
    tube(P, 'paint', [-HR, CR - 0.005, CF + 0.03], [HR, CR - 0.005, CF + 0.03], 0.035, C.tan, 6);
    for (const sx of [-1, 1]) tube(P, 'paint', [sx * HR, CR + 0.005, CF + 0.05], [sx * HR, CR + 0.005, CK], 0.022, C.tan, 6);
    // the hatch ring, its lid thrown open to the rear, and a periscope block
    P.add('paint', new THREE.TorusGeometry(HATCH.r + 0.04, 0.045, 6, 28), 0, CR + 0.06, HATCH.z, Math.PI / 2, 0, 0, C.tan);
    { const hz = HATCH.z + HATCH.r + 0.04, hy = CR + 0.1, d = [0, 0.5, 0.866];
      P.add('paint', CYL(HATCH.r + 0.02, 0.05, 24), 0, hy + d[1] * HATCH.r, hz + d[2] * HATCH.r, -Math.PI / 6, 0, 0, C.tan);
      P.add('paint', BOX(0.14, 0.08, 0.12), 0, hy + d[1] * HATCH.r + 0.06, hz + d[2] * HATCH.r - 0.03, -Math.PI / 6, 0, 0, C.tan); }
    P.add('metal', CYL(0.03, 0.2), 0, CR + 0.1, HATCH.z + HATCH.r + 0.05, 0, 0, Math.PI / 2, C.steel);
    // roof marker lamps along the front edge, and the antenna bases at the back corners
    for (const x of [-0.82, -0.36, -0.12, 0.12, 0.36, 0.82]) { P.add('paint', BOX(0.11, 0.05, 0.06), x, CR + 0.01, CF + 0.1, 0, 0, 0, C.tan); P.add('lamp', BOX(0.08, 0.035, 0.02), x, CR + 0.015, CF + 0.065, 0, 0, 0, C.amber); }
    for (const sx of [-1, 1]) { P.add('metal', CYL(0.04, 0.08), sx * 0.85, CR + 0.04, CK + 0.12, 0, 0, 0, C.dark); P.add('plain', CYL(0.006, 2.0, 4), sx * 0.85, CR + 1.05, CK + 0.12, 0.06, 0, -sx * 0.05, C.black); }
    // rivets on the roof edge
    rivets(P, [-0.9, CR + 0.03, CF + 0.12], [0.9, CR + 0.03, CF + 0.12], 9, 'y+'); rivets(P, [-0.9, CR + 0.03, CK - 0.06], [0.9, CR + 0.03, CK - 0.06], 9, 'y+');
  }
  // floor (tread plate) with the engine hump between the seats, the gunner's step on top of it
  P.add('plain', BOX(2.24, 0.06, 2.0), 0, CB + 0.03, (CF + CK) / 2 + 0.02, 0, 0, 0, 0x3a3b36, { inside: true });
  P.add('plain', RBOX(0.62, 0.32, 1.15, 0.05), 0, FLOOR + 0.14, -2.0, 0, 0, 0, C.innerD, { inside: true });
  P.add('metal', BOX(0.5, 0.02, 0.5), 0, FLOOR + 0.31, HATCH.z + 0.05, 0, 0, 0, 0x4a4b47, { inside: true });
  for (let k = 0; k < 7; k++) P.add('metal', BOX(0.46, 0.006, 0.03), 0, FLOOR + 0.322, HATCH.z - 0.16 + k * 0.06, 0, 0, 0, 0x2e2f2c, { inside: true });
}

// ---------- inside the cab: dash, instruments, wheel, pedals, seats, radios
function interior(P) {
  const IN = { inside: true };
  // dashboard: a deep shelf under the screens with a hood over the driver's instruments
  P.add('plain', RBOX(2.2, 0.3, 0.42, 0.04), 0, 2.02, CF + 0.24, 0, 0, 0, C.dash, IN);
  P.add('plain', BOX(2.2, 0.04, 0.3), 0, 2.18, CF + 0.2, 0.12, 0, 0, 0x2f3033, IN);
  P.add('plain', RBOX(0.7, 0.2, 0.26, 0.04), -0.52, 2.2, CF + 0.42, 0, 0, 0, C.dash, IN);
  // switch panels and the gear selector pad in the middle
  P.add('plain', BOX(0.36, 0.2, 0.03), 0.02, 2.02, CF + 0.46, -0.3, 0, 0, 0x1e1f21, IN);
  for (let i = 0; i < 6; i++) P.add('lamp', BOX(0.035, 0.025, 0.01), -0.11 + (i % 3) * 0.13, 2.06 - Math.floor(i / 3) * 0.07, CF + 0.475, -0.3, 0, 0, [0x4a7a3a, 0xcfcfcf, 0xcfcfcf, 0xb8811c, 0xcfcfcf, 0x9e2a1c][i]);
  for (let i = 0; i < 8; i++) P.add('metal', CYL(0.009, 0.03, 6), 0.4 + (i % 4) * 0.08, 2.08 - Math.floor(i / 4) * 0.08, CF + 0.46, Math.PI / 2 - 0.3, 0, 0, 0x9a9c98, IN);
  // passenger side: map light, a grab handle on the dash and the heater vents
  for (const x of [0.7, 0.95]) P.add('plain', CYL(0.04, 0.02, 10), x, 2.12, CF + 0.42, Math.PI / 2 - 0.3, 0, 0, 0x111111, IN);
  pipe(P, 'metal', [[0.35, 2.18, CF + 0.42], [0.35, 2.25, CF + 0.5], [0.85, 2.25, CF + 0.5], [0.85, 2.18, CF + 0.42]], 0.014, 0x3a3b36, 6);
  // steering column (the wheel itself turns, so it is built per truck in controls())
  tube(P, 'plain', [-0.52, 2.02, CF + 0.4], [-0.52, 2.2, -2.62], 0.035, 0x1e1f21, 8);
  // pedals and the parking brake knob
  for (const [x, w] of [[-0.62, 0.08], [-0.44, 0.14]]) P.add('metal', BOX(w, 0.12, 0.02), x, FLOOR + 0.12, CF + 0.42, -0.5, 0, 0, 0x2a2a28, IN);
  P.add('plain', CYL(0.03, 0.05, 10), -0.2, 2.06, CF + 0.48, Math.PI / 2 - 0.3, 0, 0, 0xb8811c, IN);
  // the two seats on sprung pedestals, belts across them
  for (const sx of [-1, 1]) {
    const x = sx * 0.52, z = -1.95;
    P.add('metal', BOX(0.36, 0.3, 0.36), x, FLOOR + 0.17, z, 0, 0, 0, 0x2b2c28, IN);
    P.add('plain', RBOX(0.52, 0.13, 0.5, 0.05), x, 1.89, z, 0, 0, 0, C.seat, IN);
    P.add('plain', RBOX(0.52, 0.64, 0.13, 0.05), x, 2.24, z + 0.28, -0.1, 0, 0, C.seat, IN);
    P.add('plain', RBOX(0.3, 0.18, 0.1, 0.04), x, 2.66, z + 0.32, -0.1, 0, 0, C.seat, IN);
    P.add('plain', BOX(0.05, 0.62, 0.012), x + sx * 0.15, 2.22, z + 0.2, -0.1, 0, sx * 0.5, 0x3a3a30, IN);
    // door lining: a panel, the inside handle and the armoured window's frame
    P.add('plain', BOX(0.03, 0.5, 0.95), sx * (HW - 0.06), 1.78, -2.58, 0, 0, 0, C.innerD, IN);
    P.add('metal', BOX(0.04, 0.03, 0.16), sx * (HW - 0.09), 1.92, -2.95, 0, 0, 0, 0x8a8c88, IN);
    // sun visor and a grab handle up by the roof
    P.add('plain', BOX(0.5, 0.012, 0.2), x, CR - 0.06, CF + 0.2, 0.25, 0, 0, C.innerD, IN);
  }
  // radio stack on the hump, a rifle in its rack on the back wall, the fire extinguisher by the passenger door
  P.add('plain', BOX(0.4, 0.26, 0.28), 0, FLOOR + 0.44, -2.62, 0, 0, 0, 0x34372e, IN);
  for (let i = 0; i < 2; i++) { P.add('plain', BOX(0.36, 0.1, 0.01), 0, FLOOR + 0.38 + i * 0.12, -2.77, 0, 0, 0, 0x1a1b18, IN); for (let k = 0; k < 4; k++) P.add('metal', CYL(0.012, 0.02, 6), -0.12 + k * 0.08, FLOOR + 0.38 + i * 0.12, -2.785, Math.PI / 2, 0, 0, 0x8a8c88, IN); }
  P.add('plain', BOX(0.06, 0.9, 0.06), -0.08, 2.25, CK - 0.09, 0, 0, 0.1, 0x1c1c1b, IN); P.add('plain', BOX(0.05, 0.22, 0.1), -0.1, 2.0, CK - 0.11, 0, 0, 0.1, 0x1c1c1b, IN);
  for (const y of [1.95, 2.55]) P.add('metal', BOX(0.16, 0.04, 0.06), -0.1, y, CK - 0.07, 0, 0, 0, 0x3a3b36, IN);
  P.add('plain', CYL(0.055, 0.36, 12), 1.0, 1.65, -1.6, 0, 0, 0, C.red, IN); P.add('plain', CYL(0.02, 0.06, 8), 1.0, 1.86, -1.6, 0, 0, 0, C.black, IN);
  // ammo for the roof gun, ready under the hatch
  for (let i = 0; i < 2; i++) P.add('plain', RBOX(0.28, 0.18, 0.11, 0.01), -0.18 + i * 0.36, FLOOR + 0.41, -1.62, 0, 0, 0, C.olive, IN);
}

// the moving parts in the cab: instruments with needles, the steering wheel
function controls(anim) {
  // the instrument panel, as its own mesh so its painted face shows
  const inst = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.225), anim.mats.gauge); inst.position.set(-0.52, 2.21, CF + 0.556); inst.rotation.x = -0.22; anim.inside.add(inst);
  // speedometer and rev counter needles (vehicles.js turns them: 2.36 rad at rest, sweeping clockwise)
  const needle = (cx, cy, len) => { const g = new THREE.Group(); g.position.set(-0.3 + cx / 512 * 0.6, 0.1125 - cy / 192 * 0.225, 0.004); const m = new THREE.Mesh(new THREE.BoxGeometry(0.004, len, 0.002).translate(0, len / 2 - 0.004, 0), anim.plainMat(0xff6a1a)); m.material.emissive = new THREE.Color(0x802000); g.add(m); inst.add(g); return g; };
  anim.speedo = needle(96, 96, 0.085); anim.tach = needle(272, 96, 0.07);
  // the steering wheel (turned with the front wheels)
  const sw = new THREE.Group(); sw.position.set(-0.52, 2.22, -2.6); sw.rotation.x = -0.85; anim.inside.add(sw);
  const swm = new THREE.Group();
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.21, 0.022, 8, 28), anim.plainMat(0x161616)); swm.add(rim);
  for (const a of [Math.PI / 2, Math.PI * 7 / 6, Math.PI * 11 / 6]) { const s = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.03, 0.015), anim.plainMat(0x222222)); s.position.set(Math.cos(a) * 0.1, Math.sin(a) * 0.1, 0); s.rotation.z = a; swm.add(s); }
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.04, 12), anim.plainMat(0x222222)); hub.rotation.x = Math.PI / 2; swm.add(hub);
  sw.add(swm); anim.wheel = swm;
}

// ---------- chassis, axles, fuel tank, the things behind the cab
function chassis(P) {
  // two frame rails and cross members
  for (const sx of [-1, 1]) P.add('paint', BOX(0.1, 0.28, 6.7), sx * 0.48, 0.96, 0.05, 0, 0, 0, C.tanD);
  for (const z of [-3.1, -1.5, -0.2, 0.9, 1.85, 2.9, 3.3]) P.add('paint', BOX(0.92, 0.12, 0.1), 0, 0.98, z, 0, 0, 0, C.tanD);
  // axles with their differentials and hub reductions
  for (const [i, z] of AXLES.entries()) {
    P.add('paint', BOX(1.6, 0.16, 0.16), 0, WR, z, 0, 0, 0, C.tanD);
    P.add('paint', new THREE.SphereGeometry(0.24, 12, 8), 0, WR + 0.02, z, 0, 0, 0, C.tanD, { sx: 1, sy: 0.9, sz: 1.1 });
    if (i === 0) { tube(P, 'metal', [-0.7, WR + 0.1, z - 0.18], [0.7, WR + 0.1, z - 0.18], 0.025, C.steel, 6); }
    // springs
    for (const sx of [-1, 1]) for (let k = 0; k < 4; k++) P.add('metal', BOX(0.08, 0.025, 1.1 - k * 0.2), sx * 0.55, WR + 0.12 + k * 0.03, z, 0, 0, 0, 0x4a4943);
    for (const sx of [-1, 1]) { P.add('metal', CYL(0.05, 0.3, 8), sx * 0.66, WR + 0.25, z + 0.2, 0.25, 0, 0, 0x3a3a36); P.add('metal', CYL(0.035, 0.32, 8), sx * 0.66, WR + 0.32, z + 0.22, 0.25, 0, 0, 0x8d8f8c); }
  }
  // drive shafts from the transfer case to each axle
  P.add('paint', BOX(0.42, 0.3, 0.5), 0, 0.82, -0.6, 0, 0, 0, C.tanD);
  tube(P, 'metal', [0, 0.8, -0.85], [0, WR + 0.03, AXLES[0] + 0.2], 0.045, 0x3f3e3a); tube(P, 'metal', [0, 0.8, -0.35], [0, WR + 0.03, AXLES[1] - 0.2], 0.045, 0x3f3e3a); tube(P, 'metal', [0, WR + 0.05, AXLES[1] + 0.2], [0, WR + 0.03, AXLES[2] - 0.2], 0.045, 0x3f3e3a);
  // engine block under the cab, the gearbox behind it
  P.add('plain', RBOX(0.8, 0.6, 1.2, 0.06), 0, 1.05, -2.35, 0, 0, 0, 0x3b3a35); P.add('plain', BOX(0.5, 0.42, 0.7), 0, 0.95, -1.45, 0, 0, 0, 0x3b3a35);
  // right side: fuel tank on straps, filler cap
  { const x = 1.08; P.add('paint', RBOX(0.3, 0.46, 1.05, 0.06), x, 1.02, -0.38, 0, 0, 0, C.tan);
    for (const z of [-0.75, -0.0]) P.add('metal', BOX(0.32, 0.48, 0.03), x, 1.02, z, 0, 0, 0, C.tanD);
    P.add('paint', CYL(0.06, 0.06, 10), x, 1.27, -0.66, 0, 0, 0, C.tanD);
    P.add('paint', BOX(0.06, 0.4, 0.3), 0.92, 1.08, -1.12, 0, 0, 0, C.tan); P.add('plain', BOX(0.005, 0.07, 0.11), 0.95 + 0.0, 1.22, -1.12, 0, 0, 0, 0xd8b520, { dirt: false }); }
  // left side: battery box and three air tanks below it
  { P.add('paint', RBOX(0.32, 0.34, 0.8, 0.03), -1.06, 1.1, -0.38, 0, 0, 0, C.dark);
    for (const z of [-0.68, -0.08]) P.add('metal', BOX(0.03, 0.06, 0.08), -1.23, 1.12, z, 0, 0, 0, C.buckle);
    for (const z of [-0.64, -0.38, -0.12]) P.add('paint', CYL(0.11, 0.5, 12), -0.95, 0.8, z, 0, 0, Math.PI / 2, C.tan); }
  // behind the cab: the spare wheel standing up, the air cleaner can, snorkel and exhaust stack
  P.add('paint', BOX(2.0, 0.08, 0.36), 0, 1.4, -1.15, 0, 0, 0, C.tanD);
  { const x = -1.05, y = 1.85, z = -1.12; P.add('paint', CYL(0.2, 0.36, 18), x, y, z, 0, 0, Math.PI / 2, C.tan); P.add('paint', CYL(0.14, 0.05, 16), x - 0.19, y, z, 0, 0, Math.PI / 2, C.tanD); P.add('metal', CYL(0.205, 0.04, 18), x + 0.06, y, z, 0, 0, Math.PI / 2, C.tanD); P.add('paint', CYL(0.06, 0.08, 8), x - 0.24, y, z, 0, 0, Math.PI / 2, C.tanD); }
  { P.add('plain', BOX(0.15, 1.1, 0.15), -0.75, 2.12, -1.25, 0, 0, 0, C.dark); P.add('plain', RBOX(0.22, 0.14, 0.3, 0.03), -0.75, 2.7, -1.19, 0.35, 0, 0, C.black);
    for (let k = 0; k < 4; k++) P.add('plain', BOX(0.2, 0.012, 0.02), -0.75, 2.75, -1.11 - k * 0.05, 0.35, 0, 0, 0x2a2a2a); }
  pipe(P, 'metal', [[-0.42, 1.4, -1.22], [-0.42, 2.62, -1.22], [-0.42, 2.82, -1.16], [-0.42, 2.9, -1.0]], 0.07, C.rust, 10);
  P.add('paint', CYL(0.09, 0.6, 10), -0.42, 2.05, -1.22, 0, 0, 0, C.tanD);
}

// ---------- front and rear ends
function ends(P) {
  // front: radiator recess, winch, bumper with lamps and shackles, skid plate, brush guard
  P.add('plain', BOX(1.6, 0.38, 0.1), 0, 1.2, -3.3, 0, 0, 0, C.dark);
  for (let k = 0; k < 7; k++) P.add('plain', BOX(1.5, 0.02, 0.04), 0, 1.04 + k * 0.05, -3.36, 0, 0, 0, 0x1c1c1a);
  P.add('paint', RBOX(2.36, 0.27, 0.24, 0.03), 0, 0.88, -3.42, 0, 0, 0, C.tan);
  P.add('paint', BOX(0.9, 0.14, 0.3), 0, 0.88, -3.44, 0, 0, 0, C.tanD);
  P.add('metal', CYL(0.09, 0.42, 12), 0, 1.06, -3.4, 0, 0, Math.PI / 2, 0x3a3936); P.add('plain', CYL(0.06, 0.38, 10), 0, 1.06, -3.4, 0, 0, Math.PI / 2, C.red);
  for (const sx of [-1, 1]) {
    // headlight in a recessed pod, an amber turn lamp outboard, a side marker on the corner
    P.add('plain', CYL(0.12, 0.06, 16), sx * 0.76, 0.86, -3.53, Math.PI / 2, 0, 0, C.dark); P.add('lamp', CYL(0.09, 0.02, 16), sx * 0.76, 0.86, -3.565, Math.PI / 2, 0, 0, C.lens);
    P.add('plain', CYL(0.075, 0.05, 14), sx * 1.0, 0.86, -3.53, Math.PI / 2, 0, 0, C.dark); P.add('lamp', CYL(0.06, 0.02, 14), sx * 1.0, 0.86, -3.555, Math.PI / 2, 0, 0, C.amber);
    P.add('lamp', BOX(0.02, 0.05, 0.08), sx * 1.19, 0.92, -3.45, 0, 0, 0, C.amber);
    // shackles and tow eyes
    P.add('metal', new THREE.TorusGeometry(0.055, 0.016, 6, 12, Math.PI * 1.3), sx * 0.42, 0.79, -3.6, 0, Math.PI / 2, -Math.PI / 2 - 0.5, C.tanD);
    P.add('paint', BOX(0.08, 0.14, 0.12), sx * 0.42, 0.86, -3.56, 0, 0, 0, C.tanD);
    // the brush guard posts
    pipe(P, 'paint', [[sx * 0.36, 0.98, -3.5], [sx * 0.36, 1.78, -3.56]], 0.04, C.tan, 8);
  }
  pipe(P, 'paint', [[-1.06, 0.98, -3.48], [-1.08, 1.72, -3.56], [1.08, 1.72, -3.56], [1.06, 0.98, -3.48]], 0.032, C.tan, 8);
  for (const y of [1.36, 1.56]) tube(P, 'paint', [-1.07, y, -3.53], [1.07, y, -3.53], 0.026, C.tan, 6);
  P.add('paint', BOX(2.0, 0.04, 0.42), 0, 0.62, -3.32, 0.5, 0, 0, C.tanD);
  for (let k = 0; k < 6; k++) P.add('plain', BOX(0.5, 0.012, 0.02), (k % 2 ? 1 : -1) * 0.32, 0.6 + Math.floor(k / 2) * 0.035, -3.51, 0.5, 0, 0, C.dark);
  // unit code on the bumper (decal) and the team square
  // rear: the bumper beam below the bed, lights, pintle hook and shackles, mud flaps
  P.add('paint', BOX(2.36, 0.24, 0.16), 0, 1.0, 3.42, 0, 0, 0, C.tan);
  P.add('paint', BOX(1.0, 0.16, 0.12), 0, 0.84, 3.46, 0, 0, 0, C.tanD);
  for (const sx of [-1, 1]) {
    P.add('plain', BOX(0.3, 0.16, 0.06), sx * 0.95, 1.0, 3.5, 0, 0, 0, C.dark);
    P.add('lamp', CYL(0.05, 0.02, 12), sx * 0.88, 1.0, 3.535, Math.PI / 2, 0, 0, C.red); P.add('lamp', CYL(0.035, 0.02, 12), sx * 1.04, 1.0, 3.535, Math.PI / 2, 0, 0, C.red);
    P.add('metal', new THREE.TorusGeometry(0.06, 0.017, 6, 12, Math.PI * 1.3), sx * 0.38, 0.86, 3.58, 0, Math.PI / 2, -Math.PI / 2 - 0.5, C.tanD);
    P.add('plain', BOX(0.44, 0.7, 0.015), sx * 1.0, 0.6, 3.08, 0, 0, 0, 0x141414);
    P.add('paint', BOX(0.46, 0.04, 0.05), sx * 1.0, 0.96, 3.08, 0, 0, 0, C.tanD);
    P.add('lamp', BOX(0.02, 0.05, 0.06), sx * 1.21, 1.25, 3.3, 0, 0, 0, C.red);
  }
  P.add('metal', CYL(0.07, 0.12, 10), 0, 0.82, 3.56, Math.PI / 2, 0, 0, 0x55534d); P.add('metal', new THREE.TorusGeometry(0.06, 0.02, 6, 12, Math.PI), 0, 0.78, 3.64, 0, 0, Math.PI, 0x55534d);
  for (const x of [-0.12, 0, 0.12]) P.add('lamp', BOX(0.06, 0.03, 0.01), x, 0.95, 3.52, 0, 0, 0, C.red);
}

// ---------- the cargo bed: floor, ribbed sides, stake rack, headboard and tailgate
function bed(P) {
  const { x: X, z0, z1, wall, rack } = BED, L = z1 - z0, zc = (z0 + z1) / 2;
  P.add('paint', BOX(X * 2, 0.08, L), 0, FLOOR - 0.04, zc, 0, 0, 0, C.tan);
  for (const sx of [-1, 1]) P.add('paint', BOX(0.12, 0.14, L), sx * 0.6, FLOOR - 0.15, zc, 0, 0, 0, C.tanD);
  for (let z = z0 + 0.2; z < z1; z += 0.55) P.add('paint', BOX(X * 2 - 0.1, 0.1, 0.07), 0, FLOOR - 0.13, z, 0, 0, 0, C.tanD);
  // sides: two panels each, three horizontal ribs, latches and hinges along the bottom
  for (const sx of [-1, 1]) {
    P.add('paint', BOX(0.04, wall - FLOOR, L), sx * X, (FLOOR + wall) / 2, zc, 0, 0, 0, C.tan);
    P.add('plain', BOX(0.02, wall - FLOOR - 0.04, L - 0.05), sx * (X - 0.03), (FLOOR + wall) / 2, zc, 0, 0, 0, C.tanD, { inside: true });
    for (const y of [FLOOR + 0.12, FLOOR + 0.3, FLOOR + 0.46]) P.add('paint', BOX(0.03, 0.05, L - 0.04), sx * (X + 0.025), y, zc, 0, 0, 0, C.tan);
    P.add('paint', BOX(0.07, 0.05, L + 0.02), sx * (X + 0.01), wall, zc, 0, 0, 0, C.tan);
    P.add('paint', BOX(0.07, 0.08, L + 0.02), sx * (X + 0.01), FLOOR - 0.02, zc, 0, 0, 0, C.tan);
    for (const z of [z0 + 0.04, 1.3, z1 - 0.04]) P.add('paint', BOX(0.06, wall - FLOOR + 0.06, 0.08), sx * (X + 0.02), (FLOOR + wall) / 2, z, 0, 0, 0, C.tan);
    for (let z = z0 + 0.35; z < z1 - 0.2; z += 0.55) { P.add('metal', BOX(0.03, 0.05, 0.1), sx * (X + 0.05), FLOOR + 0.02, z, 0, 0, 0, C.tanD); P.add('paint', BOX(0.02, 0.06, 0.02), sx * (X + 0.045), FLOOR + 0.39, z, 0, 0, 0, C.tanD); }
    for (const z of [z0 + 0.5, 2.6]) P.add('paint', BOX(0.03, 0.06, 0.5), sx * (X + 0.04), FLOOR - 0.18, z, 0, 0, 0, C.tanD); // tool boxes' lids under the bed
    // stake rack: posts and a top rail
    for (const z of [z0 + 0.06, 0.2, 1.3, 2.38, z1 - 0.06]) P.add('paint', BOX(0.06, rack - wall, 0.07), sx * (X - 0.01), (wall + rack) / 2, z, 0, 0, 0, C.tan);
    P.add('paint', BOX(0.07, 0.07, L), sx * (X - 0.01), rack - 0.03, zc, 0, 0, 0, C.tan);
    P.add('paint', BOX(0.05, 0.05, L), sx * (X - 0.01), (wall + rack) / 2 + 0.04, zc, 0, 0, 0, C.tan);
  }
  // headboard against the cab, with its own rack, and the tailgate with ribs and chains
  P.add('paint', BOX(X * 2, wall - FLOOR, 0.04), 0, (FLOOR + wall) / 2, z0, 0, 0, 0, C.tan);
  for (const y of [rack - 0.03, (wall + rack) / 2 + 0.04, wall]) P.add('paint', BOX(X * 2, 0.06, 0.06), 0, y, z0, 0, 0, 0, C.tan);
  for (const x of [-0.6, 0, 0.6]) P.add('paint', BOX(0.06, rack - wall, 0.05), x, (wall + rack) / 2, z0, 0, 0, 0, C.tan);
  P.add('paint', BOX(X * 2, wall - FLOOR, 0.04), 0, (FLOOR + wall) / 2, z1, 0, 0, 0, C.tan);
  for (const y of [FLOOR + 0.12, FLOOR + 0.3, FLOOR + 0.46]) P.add('paint', BOX(X * 2 - 0.1, 0.05, 0.03), 0, y, z1 + 0.025, 0, 0, 0, C.tan);
  P.add('paint', BOX(X * 2 + 0.04, 0.05, 0.07), 0, wall, z1 + 0.01, 0, 0, 0, C.tan); P.add('paint', BOX(X * 2 + 0.04, 0.07, 0.07), 0, rack - 0.03, z1 - 0.03, 0, 0, 0, C.tan);
  for (const x of [-0.75, -0.25, 0.25, 0.75]) P.add('metal', BOX(0.1, 0.04, 0.04), x, FLOOR - 0.02, z1 + 0.04, 0, 0, 0, C.tanD);
  for (const sx of [-1, 1]) { P.add('metal', BOX(0.06, 0.06, 0.05), sx * 1.05, wall - 0.05, z1 + 0.04, 0, 0, 0, C.tanD); P.add('metal', BOX(0.02, 0.02, 0.02), sx * 1.05, wall - 0.1, z1 + 0.06, 0, 0, 0, C.steel); }
  // fold-down seat at the front corner of the bed for a rider
  P.add('plain', RBOX(0.58, 0.06, 0.42, 0.02), -0.74, 1.9, -0.42, 0, 0, 0, 0x2f322a); for (const x of [-0.98, -0.5]) P.add('metal', BOX(0.04, 0.44, 0.04), x, 1.67, -0.42, 0, 0, 0, C.tanD);
  P.add('plain', RBOX(0.58, 0.44, 0.06, 0.02), -0.74, 2.16, -0.15, -0.08, 0, 0, 0x2f322a);
}

// ---------- the load: ammunition crates, hard cases, cans and a tarp, in layers that go as the stock goes
const WOOD_UV = top => g => { const uv = g.attributes.uv.array; for (let i = 1; i < uv.length; i += 2) uv[i] = uv[i] * 0.5 + (top ? 0.5 : 0); };
function crate(P, x, y, z, w, h, d, stencil, ry = 0) {
  P.add('wood', BOX(w, h, d), x, y + h / 2, z, 0, ry, 0, 0xffffff, { uv: WOOD_UV(stencil), dirt: false });
  for (const sx of [-1, 1]) P.add('wood', BOX(w + 0.012, 0.05, 0.04), x, y + h / 2 + sx * h * 0.3, z + d / 2, 0, ry, 0, 0xc8b8a0, { uv: WOOD_UV(false), dirt: false });
  P.add('metal', BOX(w + 0.016, 0.012, 0.03), x, y + h * 0.7, z, 0, ry, 0, 0x4a4a46, { dirt: false });
}
function ammoCan(P, x, y, z, ry = 0, big = false) {
  const w = big ? 0.3 : 0.28, h = big ? 0.2 : 0.18, d = big ? 0.15 : 0.1;
  P.add('plain', RBOX(w, h, d, 0.008, 1), x, y + h / 2, z, 0, ry, 0, C.olive, { dirt: false });
  P.add('plain', BOX(w * 0.9, 0.012, d * 1.02), x, y + h - 0.01, z, 0, ry, 0, C.oliveD, { dirt: false });
  P.add('plain', BOX(w * 0.5, 0.02, d * 1.04), x, y + h * 0.45, z, 0, ry, 0, C.yellow, { dirt: false });
  P.add('metal', BOX(0.1, 0.012, 0.025), x, y + h + 0.005, z, 0, ry, 0, 0x2a2a28, { dirt: false });
}
function hardCase(P, x, y, z, w, h, d, col = C.green) {
  P.add('plain', RBOX(w, h, d, 0.04), x, y + h / 2, z, 0, 0, 0, col, { dirt: false });
  P.add('plain', BOX(w + 0.01, 0.03, d + 0.01), x, y + h * 0.62, z, 0, 0, 0, 0x3e4632, { dirt: false });
  for (const sx of [-0.25, 0.25]) for (const sd of [-1, 1]) P.add('plain', BOX(0.1, 0.07, 0.02), x + sx * w, y + h * 0.62, z + sd * (d / 2 + 0.01), 0, 0, 0, 0x1c1d1a, { dirt: false });
  P.add('plain', BOX(w * 0.6, 0.012, 0.012), x, y + h + 0.004, z, 0, 0, 0, 0x2a2e24, { dirt: false });
}
function jerry(P, x, y, z, col, ry = 0) {
  P.add('plain', RBOX(0.17, 0.46, 0.34, 0.03), x, y + 0.23, z, 0, ry, 0, col, { dirt: false });
  P.add('plain', BOX(0.18, 0.025, 0.2), x, y + 0.2, z, 0, ry, 0.0, col === C.khaki ? 0x8a7a55 : 0x3e4632, { dirt: false, sx: 1, sy: 1 });
  P.add('plain', BOX(0.06, 0.05, 0.16), x, y + 0.48, z, 0, ry, 0, 0x2a2a28, { dirt: false });
}
function wrapped(P, x, y, z, w, h, d) {
  P.add('plain', RBOX(w, h, d, 0.015), x, y + h / 2, z, 0, 0, 0, C.card, { dirt: false });
  for (const yy of [0.25, 0.75]) P.add('plain', BOX(w + 0.01, 0.015, d + 0.01), x, y + h * yy, z, 0, 0, 0, 0xcfc0a0, { dirt: false });
  P.add('plain', BOX(0.015, h + 0.01, d + 0.01), x + w * 0.2, y + h / 2, z, 0, 0, 0, 0xcfc0a0, { dirt: false });
}
// a lumpy load under canvas: a subdivided box pushed about a little
function tarpLoad(P, x0, x1, y0, y1, z0, z1) {
  const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0, 10, 3, 12), p = g.attributes.position, h = (y1 - y0) / 2, R = rnd(31);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const bump = Math.sin(x * 4.1 + z * 2.3) * 0.03 + Math.sin(z * 6.7) * 0.025 + Math.cos(x * 7.3 - z * 3.1) * 0.02;
    const top = (y + h) / (2 * h);
    p.setXYZ(i, x * (1 - top * 0.06) + (R() - 0.5) * 0.01, y + bump * top + (top > 0.9 ? -Math.abs(x) * 0.08 : 0), z * (1 - top * 0.03));
  }
  g.computeVertexNormals();
  P.add('tarp', g, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, 0, 0, 0, 0xffffff, { dirt: false });
}
// a ratchet strap over a stack, from the rail on one side to the other
function strap(P, z, top, w = 1.18) {
  const pts = [[-w - 0.03, BED.wall + 0.02], [-w + 0.03, top + 0.01], [w - 0.03, top + 0.01], [w + 0.03, BED.wall + 0.02]];
  for (let i = 0; i < 3; i++) { const a = pts[i], b = pts[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]); P.add('plain', BOX(L, 0.012, 0.05), (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, z, 0, 0, Math.atan2(b[1] - a[1], b[0] - a[0]), C.strap, { dirt: false }); }
  for (const sx of [-1, 1]) { P.add('metal', BOX(0.03, 0.1, 0.06), sx * (w + 0.02), BED.wall + (top - BED.wall) * 0.4, z, 0, 0, 0, C.buckle, { dirt: false }); P.add('metal', BOX(0.03, 0.04, 0.07), sx * (w + 0.04), BED.wall + 0.01, z, 0, 0, 0, 0x5a5a56, { dirt: false }); }
}
// the load in the order it stays: what is last in the list is handed out first
const LOAD = [
  P => { for (const x of [-0.08, 0.56]) crate(P, x, FLOOR, -0.42, 0.62, 0.72, 0.86, x > 0); },
  P => { hardCase(P, -0.55, FLOOR, 0.72, 1.12, 0.6, 0.86); hardCase(P, 0.6, FLOOR, 0.72, 1.06, 0.6, 0.86, 0x515b3c); },
  P => { for (let i = 0; i < 4; i++) ammoCan(P, -0.95 + i * 0.3, FLOOR, 1.5, 0, true); for (let i = 0; i < 4; i++) ammoCan(P, -0.95 + i * 0.3, FLOOR + 0.2, 1.52, 0.04); hardCase(P, 0.65, FLOOR, 1.58, 0.9, 0.42, 0.5, 0x56603f);
    jerry(P, -0.95, FLOOR, 2.05, C.khaki); jerry(P, -0.75, FLOOR, 2.05, 0x6c7350); jerry(P, -0.55, FLOOR, 2.05, C.khaki); for (let i = 0; i < 5; i++) ammoCan(P, -0.15 + (i % 3) * 0.3, FLOOR + (i > 2 ? 0.2 : 0), 2.05 + (i > 2 ? 0.1 : 0)); hardCase(P, 0.88, FLOOR, 2.3, 0.54, 0.5, 0.8, 0x4f5a3b); },
  P => { wrapped(P, -0.6, FLOOR, 3.0, 1.1, 0.72, 0.8); wrapped(P, 0.58, FLOOR, 3.0, 1.1, 0.72, 0.8); hardCase(P, -0.3, FLOOR, 2.4, 1.4, 0.5, 0.3, 0x5a6343); },
  P => { for (const x of [-0.08, 0.56]) crate(P, x, FLOOR + 0.72, -0.42, 0.62, 0.62, 0.86, x < 0); crate(P, 0.24, FLOOR + 1.34, -0.42, 0.9, 0.18, 0.8, false);
    hardCase(P, -0.28, FLOOR + 0.6, 0.72, 1.6, 0.58, 0.82, 0x4c5a3a); hardCase(P, 0.8, FLOOR + 0.6, 0.72, 0.55, 0.42, 0.8); hardCase(P, -0.3, FLOOR + 1.18, 0.72, 0.9, 0.22, 0.7, 0x3c4430);
    strap(P, -0.6, FLOOR + 1.52); strap(P, -0.22, FLOOR + 1.52); strap(P, 0.72, FLOOR + 1.4); },
  P => { tarpLoad(P, -1.14, 1.14, FLOOR + 0.6, FLOOR + 1.45, 1.3, 2.7); wrapped(P, -0.6, FLOOR + 0.72, 3.0, 1.1, 0.62, 0.8); wrapped(P, 0.58, FLOOR + 0.72, 3.0, 1.1, 0.62, 0.8);
    hardCase(P, -0.5, FLOOR + 0.5, 1.5, 0.9, 0.12, 0.4, 0x4c5636);
    for (const z of [1.55, 2.0, 2.45]) strap(P, z, FLOOR + 1.47); strap(P, 3.05, FLOOR + 1.36); },
];
export const LOAD_STEPS = LOAD.length;

// ---------- wheels: a carcass with bulging walls, chevron lugs, a tan rim with a hub reduction and studs
let WHEEL_GEO = null;
function wheelGeo() {
  if (WHEEL_GEO) return WHEEL_GEO;
  const T = new Parts(); T.dirt = false;
  const prof = [[0.28, -0.19], [0.36, -0.205], [0.46, -0.21], [0.52, -0.2], [0.548, -0.17], [WR - 0.02, -0.13], [WR - 0.02, 0.13], [0.548, 0.17], [0.52, 0.2], [0.46, 0.21], [0.36, 0.205], [0.28, 0.19]];
  const lathe = new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 36); // revolved round Y: turn it to X
  T.add('rubber', lathe, 0, 0, 0, 0, 0, -Math.PI / 2, C.rubber, { dirt: false });
  const N = 30;
  for (let i = 0; i < N; i++) for (const s of [-1, 1]) {
    const a = (i + (s > 0 ? 0.5 : 0)) / N * Math.PI * 2, r = WR - 0.015;
    T.add('rubber', BOX(0.15, 0.03, 0.075), s * 0.085, Math.cos(a) * r, Math.sin(a) * r, a, s * 0.35, 0, 0x202020, { dirt: false, post: null });
  }
  // rim: dish, centre hub, ring of studs, valve
  T.add('hub', CYL(0.3, 0.3, 24), 0, 0, 0, 0, 0, Math.PI / 2, C.tan);
  for (const s of [-1, 1]) {
    T.add('hub', CYL(0.27, 0.03, 24), s * 0.16, 0, 0, 0, 0, Math.PI / 2, C.tanD);
    T.add('hub', CYL(0.16, 0.08, 16), s * 0.2, 0, 0, 0, 0, Math.PI / 2, C.tan);
    T.add('hub', CYL(0.09, 0.06, 12), s * 0.26, 0, 0, 0, 0, Math.PI / 2, C.tanD);
    for (let k = 0; k < 10; k++) { const a = k / 10 * Math.PI * 2; T.add('hub', CYL(0.018, 0.04, 6), s * 0.24, Math.cos(a) * 0.125, Math.sin(a) * 0.125, 0, 0, Math.PI / 2, C.tanD); }
    for (let k = 0; k < 16; k++) { const a = k / 16 * Math.PI * 2; T.add('hub', CYL(0.012, 0.02, 5), s * 0.18, Math.cos(a) * 0.24, Math.sin(a) * 0.24, 0, 0, Math.PI / 2, C.tanD); }
  }
  WHEEL_GEO = { rubber: mergeGeometries(T.g.rubber), hub: mergeGeometries(T.g.hub) };
  return WHEEL_GEO;
}
function makeWheel(mats, sx) {
  const g = new THREE.Group(), spin = new THREE.Group(); g.add(spin);
  const G = wheelGeo();
  const r = new THREE.Mesh(G.rubber, mats.rubber), h = new THREE.Mesh(G.hub, mats.paint);
  for (const m of [r, h]) { m.castShadow = true; m.receiveShadow = true; spin.add(m); }
  if (sx < 0) spin.scale.x = -1;
  return { g, spin };
}

// ---------- the whole truck
// returns { body, glass, wheels, steer (the steering wheel), speedo, tach, inside, setLoad(f) }
// everything that doesn't move is built once per team colour; each truck gets meshes on the shared geometry (the load's
// geometry objects are per truck, sharing their buffers, so each can show its own drawRange)
const STATIC = new Map();
function staticParts(tc) {
  let S = STATIC.get(tc); if (S) return S;
  const P = new Parts();
  cab(P, tc); interior(P); chassis(P); ends(P); bed(P);
  S = { geos: {}, load: {} };
  for (const k of Object.keys(P.g)) S.geos[k] = mergeGeometries(P.g[k]);
  // decals: hazard placards on the bed and the unit code
  const D = new Parts();
  const quad = (u0, v0, u1, v1) => g => { const uv = g.attributes.uv.array; for (let i = 0; i < uv.length; i += 2) { uv[i] = u0 + uv[i] * (u1 - u0); uv[i + 1] = v0 + uv[i + 1] * (v1 - v0); } };
  for (const sx of [-1, 1]) D.add('decal', new THREE.PlaneGeometry(0.36, 0.36), sx * (BED.x + 0.055), 1.76, 2.4, 0, sx * Math.PI / 2, 0, 0xffffff, { uv: quad(0, 0, 0.5, 1), dirt: false });
  D.add('decal', new THREE.PlaneGeometry(0.36, 0.36), 0.6, 1.76, BED.z1 + 0.045, 0, 0, 0, 0xffffff, { uv: quad(0, 0, 0.5, 1), dirt: false });
  D.add('decal', new THREE.PlaneGeometry(0.42, 0.11), -0.6, 1.79, BED.z1 + 0.045, 0, 0, 0, 0xffffff, { uv: quad(0.56, 0.62, 0.94, 0.92), dirt: false });
  const code = tc === 0x3a6ea5 ? 0 : 1;
  D.add('decal', new THREE.PlaneGeometry(0.34, 0.09), -0.7, 0.9, -3.555, 0, Math.PI, 0, 0xffffff, { uv: quad(0.56, code ? 0.07 : 0.34, 0.94, code ? 0.3 : 0.58), dirt: false });
  S.geos.decal = mergeGeometries(D.g.decal);
  // the load, every material's geometry kept in section order so drawRange can trim it from the end
  const L = new Parts(), counts = [];
  for (const fn of LOAD) { fn(L); const c = {}; for (const k of Object.keys(L.g)) c[k] = L.g[k].reduce((n, g) => n + g.attributes.position.count, 0); counts.push(c); }
  for (const k of Object.keys(L.g)) S.load[k] = { geo: mergeGeometries(L.g[k]), cuts: counts.map(c => c[k] || 0) };
  STATIC.set(tc, S); return S;
}
const share = g => { const o = new THREE.BufferGeometry(); for (const [k, a] of Object.entries(g.attributes)) o.setAttribute(k, a); o.boundingSphere = g.boundingSphere; o.boundingBox = g.boundingBox; return o; };
// returns { body, glass, wheels, steer (the steering wheel), speedo, tach, inside, setLoad(f), loadMeshes }
export function buildTruck(teamColor = 0x3a6ea5) {
  const mats = truckMaterials(), S = staticParts(teamColor);
  const plainCache = new Map();
  const anim = { mats, inside: new THREE.Group(), plainMat: c => { let m = plainCache.get(c); if (!m) plainCache.set(c, m = new THREE.MeshStandardMaterial({ color: c, roughness: 0.6 })); return m; } };
  controls(anim);
  const body = new THREE.Group(); let glass = null;
  for (const [k, g] of Object.entries(S.geos)) { const m = new THREE.Mesh(g, mats[k]); m.castShadow = k !== 'glass' && k !== 'decal'; m.receiveShadow = true; if (k === 'glass') glass = m; else body.add(m); }
  // the spare wheel standing up behind the cab (axis along Z, its tread showing to the sides)
  const spare = makeWheel(mats, 1); spare.g.position.set(0.48, 1.98, -1.15); spare.g.rotation.y = Math.PI / 2; body.add(spare.g);
  const loadMeshes = [];
  for (const [k, L] of Object.entries(S.load)) { const m = new THREE.Mesh(share(L.geo), mats[k]); m.castShadow = true; m.receiveShadow = true; m.userData.cuts = L.cuts; body.add(m); loadMeshes.push(m); }
  body.add(anim.inside);
  // wheels: the front pair steer, the tandem doesn't
  const wheels = [];
  for (const [i, z] of AXLES.entries()) for (const sx of [-1, 1]) { const w = makeWheel(mats, sx); w.g.position.set(sx * TRACK, WR, z); wheels.push({ ...w, front: i === 0, sx, sz: z }); }
  let shown = LOAD.length;
  const setLoad = f => { const n = f <= 0 ? 0 : Math.max(1, Math.ceil(f * LOAD.length)); if (n === shown) return; shown = n; for (const m of loadMeshes) { const c = n ? m.userData.cuts[n - 1] : 0; m.geometry.setDrawRange(0, c); m.visible = c > 0; } };
  return { body, glass, wheels, steer: anim.wheel, speedo: anim.speedo, tach: anim.tach, inside: anim.inside, setLoad, loadMeshes };
}
// how much each piece weighs on the GPU (for the checks)
export function countTris(o) { let n = 0; o.traverse(m => { if (m.isMesh) { const g = m.geometry; n += (g.index ? g.index.count : g.attributes.position.count) / 3; } }); return n; }
