// The Ranger 4x4, built off William's five-view sheet: an olive-drab four-door with the doors off, a black exterior
// roll cage with olive pads, tube doors, big flared fenders over 35-inch mud tyres, a stubby winch bumper, a seven-slot
// grille between round lamps, tools on the hood, a ring mount over the rear seats, and the spare on the tailgate.
// Local axes: +X right, +Y up, -Z forward, ground at y = 0. Wheels sit 1.5 m either side of the middle (a 3 m wheelbase).
// Everything that never moves is merged into a handful of meshes (one per material); the steering wheel and the two
// gauge needles move with the vehicle, the wheels and the roof gun are separate parts in vehicles.js.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { TEAMS } from './data.js';

export const WB = 1.5, TRACK = 0.84, WR = 0.45;
// the four places aboard: hips for the seats, feet for the gunner, who stands at the ring behind the gun
export const SEATS = [
  { name: 'Driver', x: -0.42, y: 1.02, z: 0.0, drive: true },
  { name: 'Gunner', x: 0, y: 0.74, z: 1.22, gun: true, stand: true },
  { name: 'Passenger', x: 0.42, y: 1.02, z: 0.0 },
  { name: 'Rear passenger', x: 0.42, y: 1.02, z: 0.9 },
];
// where your eyes are in each seat, for the inside view
export const EYES = [[-0.42, 1.76, 0.06], [0, 2.47, 1.38], [0.42, 1.76, 0.06], [0.42, 1.76, 0.96]];
export const GUN_AT = [0, 2.02, 0.9]; // the ring's centre: the gun's pintle turns about it
// the solid parts bullets and rockets stop on: the tub, the hood, the bumpers; the cabin above the belt line is open
export const BOXES = [
  { x0: -0.95, x1: 0.95, y0: 0.5, y1: 1.25, z0: -2.26, z1: 2.3 },
  { x0: -0.8, x1: 0.8, y0: 1.25, y1: 1.37, z0: -2.02, z1: -0.66 },
];

const C = {
  olive: 0x5c6544, oliveLt: 0x67704d, oliveDk: 0x495137, cage: 0x262823, black: 0x18191a, plastic: 0x2a2b29, tyre: 0x262624,
  rim: 0x2c2e2b, steel: 0x55574f, chrome: 0x8c8f8a, pad: 0x666a45, strap: 0x8a7a55, seat: 0x5a6145, seatDk: 0x464c36, wood: 0x9a7444,
  tan: 0xa48c62, red: 0x9a1a12, amber: 0xd08a28, lens: 0xdfe4e2, case: 0x56603d, radio: 0x434a33, spring: 0x2e3127, dust: 0x8b7d62,
};
const DUST = new THREE.Color(C.dust);

// ------------------------------------------------------------------ building blocks
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _c = new THREE.Color();
const V2 = (x, y) => new THREE.Vector2(x, y), V3 = a => new THREE.Vector3(a[0], a[1], a[2]);
function at(g, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) { _e.set(rx, ry, rz); _q.setFromEuler(_e); _m.compose(_p.set(x, y, z), _q, _s.set(sx, sy, sz)); return g.applyMatrix4(_m); }
function shapeOf(pts, holes = []) { const s = new THREE.Shape(pts.map(p => V2(p[0], p[1]))); for (const h of holes) s.holes.push(h instanceof THREE.Path ? h : new THREE.Path(h.map(p => V2(p[0], p[1])))); return s; }
// a shape pushed out to `depth`, centred on z = 0, edges rounded by `bev`
function extrude(shape, depth, bev = 0, curve = 6, bseg = 2) {
  const d = Math.max(0.001, depth - 2 * bev);
  const g = new THREE.ExtrudeGeometry(shape, { depth: d, bevelEnabled: bev > 0, bevelThickness: bev, bevelSize: bev, bevelSegments: bev < 0.02 ? 1 : bseg, curveSegments: curve });
  return g.translate(0, 0, -d / 2);
}
// a side view drawn as [z, y], pushed across x from x0 to x1
function side(pts, x0, x1, bev = 0, holes = []) { const f = p => [-p[0], p[1]]; return extrude(shapeOf(pts.map(f), holes.map(h => h.map(f))), Math.abs(x1 - x0), bev).rotateY(Math.PI / 2).translate((x0 + x1) / 2, 0, 0); }
// a front view drawn as [x, y], pushed along z from z0 to z1
function front(pts, z0, z1, bev = 0, holes = []) { return extrude(shapeOf(pts, holes), Math.abs(z1 - z0), bev).translate(0, 0, (z0 + z1) / 2); }
function rrect(w, h, r, cx = 0, cy = 0) {
  const s = new THREE.Shape(), x = cx - w / 2, y = cy - h / 2; r = Math.max(0.0005, Math.min(r, w / 2 - 1e-4, h / 2 - 1e-4));
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r); s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r); s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y); return s;
}
const rpath = (w, h, r, cx = 0, cy = 0) => { const s = rrect(w, h, r, cx, cy), p = new THREE.Path(); p.curves = s.curves; return p; };
const circ = (r, cx, cy) => { const p = new THREE.Path(); p.absarc(cx, cy, r, 0, Math.PI * 2, false); return p; };
// a box with rounded edges, w x h x d, centred
function rbox(w, h, d, r = 0.015) {
  r = Math.min(r, w * 0.45, h * 0.45, d * 0.45);
  if (r < 0.0105) return box(w, h, d);
  return extrude(rrect(w - 2 * r, h - 2 * r, Math.min(r, (w - 2 * r) * 0.45, (h - 2 * r) * 0.45)), d, r, 2);
}
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
// a round bar from a to b
function rod(a, b, r = 0.02, seg = 8, r2 = r) {
  const A = V3(a), B = V3(b), d = B.clone().sub(A), L = d.length();
  const g = new THREE.CylinderGeometry(r2, r, L, seg);
  _q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()); _m.compose(A.add(B).multiplyScalar(0.5), _q, _s.set(1, 1, 1)); return g.applyMatrix4(_m);
}
// a flat strap from a to b, `w` wide across x (or across `side` when given), `t` thick
function strapGeo(a, b, w = 0.04, t = 0.006) {
  const A = V3(a), B = V3(b), d = B.clone().sub(A), L = d.length(), g = box(w, L, t);
  _q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()); _m.compose(A.add(B).multiplyScalar(0.5), _q, _s.set(1, 1, 1)); return g.applyMatrix4(_m);
}
// a bent tube through the points, each corner rounded off over `bend` metres
function bent(pts, r = 0.035, bend = 0.12, seg = 8) {
  const P = pts.map(V3), path = new THREE.CurvePath();
  let cur = P[0];
  for (let i = 1; i < P.length - 1; i++) {
    const a = P[i - 1], p = P[i], b = P[i + 1], da = a.clone().sub(p), db = b.clone().sub(p);
    const k = Math.min(bend, da.length() / 2, db.length() / 2), s = p.clone().add(da.normalize().multiplyScalar(k)), e = p.clone().add(db.normalize().multiplyScalar(k));
    if (s.distanceTo(cur) > 1e-4) path.add(new THREE.LineCurve3(cur, s));
    path.add(new THREE.QuadraticBezierCurve3(s, p.clone(), e)); cur = e;
  }
  path.add(new THREE.LineCurve3(cur, P[P.length - 1]));
  return new THREE.TubeGeometry(path, Math.max(6, Math.round(path.getLength() / 0.07) + (P.length - 2) * 5), r, seg, false);
}
const lathe = (pts, n = 16) => new THREE.LatheGeometry(pts.map(p => V2(p[0], p[1])), n); // [radius, y] about the y axis
// a strip below/inside a polyline [z, y], `t` thick: fender flares, lips and rails
function band(pts, t) {
  const n = pts.length, inn = [];
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)], dz = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dz, dy) || 1;
    inn.push([pts[i][0] + dy / L * t, pts[i][1] - dz / L * t]);
  }
  return [...pts, ...inn.reverse()];
}
const quadPts = (a, b, c, n = 6) => Array.from({ length: n + 1 }, (_, i) => { const t = i / n, s = 1 - t; return [s * s * a[0] + 2 * s * t * b[0] + t * t * c[0], s * s * a[1] + 2 * s * t * b[1] + t * t * c[1]]; });
// points round a wheel arch [z, y] from angle a0 to a1, a little flattened on top like the real flares
const arch = (zc, yc, R, a0, a1, n = 16, flat = 0.75) => Array.from({ length: n + 1 }, (_, i) => { const a = a0 + (a1 - a0) * i / n, s = Math.sin(a); return [zc + R * Math.cos(a), yc + R * Math.sign(s) * Math.abs(s) ** flat]; });
const mirrorX = fn => { for (const s of [-1, 1]) fn(s); };

// ------------------------------------------------------------------ collecting parts by material
// Every part is stored in the vehicle's own space with its colour in the vertices; a coat of dust settles low down.
let BK = null;
function put(kind, g, color, dirt = 1) {
  if (!g) return;
  if (g.index) g = g.toNonIndexed();
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
  if (!g.attributes.normal) g.computeVertexNormals();
  const p = g.attributes.position, n = p.count, a = new Float32Array(n * 3), base = new THREE.Color(color);
  for (let i = 0; i < n; i++) {
    const y = p.getY(i), k = Math.max(0, Math.min(1, (0.95 - y) / 0.6)) ** 1.3 * 0.55 * dirt;
    _c.copy(base).lerp(DUST, k); a[i * 3] = _c.r; a[i * 3 + 1] = _c.g; a[i * 3 + 2] = _c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3)); (BK[kind] ||= []).push(g);
}
// box-mapped texture coordinates, so tiling paint, cloth and tread plate land the same size everywhere
function boxUV(g, s) {
  const p = g.attributes.position, n = p.count, uv = new Float32Array(n * 2), A = new THREE.Vector3(), B = new THREE.Vector3(), Cc = new THREE.Vector3();
  for (let i = 0; i < n; i += 3) {
    A.fromBufferAttribute(p, i); B.fromBufferAttribute(p, i + 1); Cc.fromBufferAttribute(p, i + 2);
    const nm = B.clone().sub(A).cross(Cc.clone().sub(A)), ax = Math.abs(nm.x), ay = Math.abs(nm.y), az = Math.abs(nm.z);
    for (let k = 0; k < 3; k++) {
      const x = p.getX(i + k), y = p.getY(i + k), z = p.getZ(i + k);
      const [u, v] = ax >= ay && ax >= az ? [z, y] : ay >= az ? [x, z] : [x, y];
      uv[(i + k) * 2] = u / s; uv[(i + k) * 2 + 1] = v / s;
    }
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); return g;
}
const UVS = { paint: 1.3, metal: 0.9, rubber: 0.6, fabric: 0.35, plate: 0.3, lamp: 1, red: 1, black: 1 };
function collect(fn) {
  BK = {}; fn(); const out = {};
  for (const [k, list] of Object.entries(BK)) { const g = mergeGeometries(list); boxUV(g, UVS[k] || 1); g.computeBoundingSphere(); g.userData.keep = true; out[k] = g; }
  BK = null; return out;
}

// ------------------------------------------------------------------ textures (browser only; the model builds without them)
const hasDoc = () => typeof document !== 'undefined' && !!document.createElement;
function canvas(w, h = w) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }
function seeded(s) { return () => (s = (s * 16807) % 2147483647) / 2147483647; }
function texOf(cv, srgb = true, rep = true) { const t = new THREE.CanvasTexture(cv); if (rep) t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; }
// worn paint: soft mottling, chips, scratches, rain streaks; near white, so the vertex colour gives the hue
function paintTex() {
  const R = seeded(7), [c, x] = canvas(512), [bc, b] = canvas(512);
  x.fillStyle = '#e6e6e2'; x.fillRect(0, 0, 512, 512); b.fillStyle = '#808080'; b.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 700; i++) { const px = R() * 512, py = R() * 512, r = 10 + R() * 60, g = x.createRadialGradient(px, py, 0, px, py, r), d = R() < 0.5 ? '40,42,30' : '255,255,240'; g.addColorStop(0, `rgba(${d},.06)`); g.addColorStop(1, `rgba(${d},0)`); x.fillStyle = g; x.fillRect(px - r, py - r, r * 2, r * 2); }
  for (let i = 0; i < 9000; i++) { const v = R() < 0.5 ? 0 : 255; x.fillStyle = `rgba(${v},${v},${v},${0.03 + R() * 0.04})`; x.fillRect(R() * 512, R() * 512, 1.5, 1.5); b.fillStyle = `rgba(${v},${v},${v},.25)`; b.fillRect(R() * 512, R() * 512, 1.5, 1.5); }
  for (let i = 0; i < 40; i++) { const px = R() * 512, w = 2 + R() * 6, g = x.createLinearGradient(0, 0, 0, 512); g.addColorStop(0, 'rgba(60,55,40,0)'); g.addColorStop(0.5, 'rgba(60,55,40,.07)'); g.addColorStop(1, 'rgba(60,55,40,0)'); x.fillStyle = g; x.fillRect(px, R() * 200, w, 160 + R() * 300); }
  for (let i = 0; i < 70; i++) { const px = R() * 512, py = R() * 512, a = R() * 6.28, l = 6 + R() * 26; x.strokeStyle = `rgba(230,225,205,${0.25 + R() * 0.3})`; x.lineWidth = 0.8; x.beginPath(); x.moveTo(px, py); x.lineTo(px + Math.cos(a) * l, py + Math.sin(a) * l); x.stroke(); b.strokeStyle = '#5a5a5a'; b.lineWidth = 1; b.beginPath(); b.moveTo(px, py); b.lineTo(px + Math.cos(a) * l, py + Math.sin(a) * l); b.stroke(); }
  for (let i = 0; i < 60; i++) { const px = R() * 512, py = R() * 512, r = 1 + R() * 3.5; x.fillStyle = 'rgba(70,66,52,.55)'; x.beginPath(); x.ellipse(px, py, r, r * (0.5 + R()), R() * 3, 0, 7); x.fill(); b.fillStyle = '#4a4a4a'; b.beginPath(); b.arc(px, py, r, 0, 7); b.fill(); }
  return { map: texOf(c), bump: texOf(bc, false) };
}
// rough grime for metal, plastic and rubber
function grimeTex() {
  const R = seeded(19), [c, x] = canvas(256);
  x.fillStyle = '#d6d6d2'; x.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 5000; i++) { const v = R() < 0.55 ? 0 : 255; x.fillStyle = `rgba(${v},${v},${v},${0.04 + R() * 0.06})`; x.fillRect(R() * 256, R() * 256, 2, 2); }
  for (let i = 0; i < 160; i++) { const px = R() * 256, py = R() * 256, r = 6 + R() * 22, g = x.createRadialGradient(px, py, 0, px, py, r); g.addColorStop(0, 'rgba(120,105,80,.12)'); g.addColorStop(1, 'rgba(120,105,80,0)'); x.fillStyle = g; x.fillRect(px - r, py - r, r * 2, r * 2); }
  return texOf(c);
}
// canvas seat cloth: a fine weave with a few darker worn patches
function clothTex() {
  const R = seeded(3), [c, x] = canvas(256);
  x.fillStyle = '#dcdcd4'; x.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 256; i += 4) { x.fillStyle = 'rgba(0,0,0,.08)'; x.fillRect(0, i, 256, 1.5); x.fillRect(i + 2, 0, 1.5, 256); }
  for (let i = 0; i < 30; i++) { const px = R() * 256, py = R() * 256, r = 12 + R() * 30, g = x.createRadialGradient(px, py, 0, px, py, r); g.addColorStop(0, 'rgba(40,40,30,.1)'); g.addColorStop(1, 'rgba(40,40,30,0)'); x.fillStyle = g; x.fillRect(px - r, py - r, r * 2, r * 2); }
  return texOf(c);
}
// diamond tread plate for the floor and the gunner's step
function plateTex() {
  const [c, x] = canvas(256), [bc, b] = canvas(256);
  x.fillStyle = '#b8b8b0'; x.fillRect(0, 0, 256, 256); b.fillStyle = '#707070'; b.fillRect(0, 0, 256, 256);
  for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) {
    const cx = i * 32 + (j % 2) * 16 + 8, cy = j * 32 + 8, a = (i + j) % 2 ? 0.6 : -0.6;
    for (const [t, col, bcol] of [[0, '#d8d8d0', '#e0e0e0'], [1.5, 'rgba(60,60,55,.5)', '#404040']]) { x.save(); x.translate(cx + t, cy + t); x.rotate(a); x.fillStyle = col; x.beginPath(); x.ellipse(0, 0, 11, 3, 0, 0, 7); x.fill(); x.restore(); if (!t) { b.save(); b.translate(cx, cy); b.rotate(a); b.fillStyle = bcol; b.beginPath(); b.ellipse(0, 0, 11, 3, 0, 0, 7); b.fill(); b.restore(); } }
  }
  return { map: texOf(c), bump: texOf(bc, false) };
}
// the instrument cluster: speedometer, rev counter and four small gauges
function gaugeTex() {
  const [c, x] = canvas(512, 224);
  x.fillStyle = '#111312'; x.fillRect(0, 0, 512, 224);
  const dial = (cx, cy, r, n, lab, max) => {
    x.fillStyle = '#060707'; x.beginPath(); x.arc(cx, cy, r, 0, 7); x.fill(); x.strokeStyle = '#6a6e68'; x.lineWidth = 4; x.stroke();
    x.textAlign = 'center'; x.textBaseline = 'middle';
    for (let i = 0; i <= n * 2; i++) {
      const a = Math.PI * 0.75 + (i / (n * 2)) * Math.PI * 1.5, big = i % 2 === 0, r0 = r - (big ? 16 : 9);
      x.strokeStyle = '#e8e6dc'; x.lineWidth = big ? 3 : 1.5; x.beginPath(); x.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0); x.lineTo(cx + Math.cos(a) * (r - 4), cy + Math.sin(a) * (r - 4)); x.stroke();
      if (big) { x.fillStyle = '#e8e6dc'; x.font = '600 15px Arial, sans-serif'; x.fillText(String(Math.round(max * i / (n * 2))), cx + Math.cos(a) * (r - 30), cy + Math.sin(a) * (r - 30)); }
    }
    x.fillStyle = '#9aa094'; x.font = '600 12px Arial, sans-serif'; x.fillText(lab, cx, cy + r * 0.45);
  };
  dial(150, 112, 96, 8, 'km/h', 160); dial(362, 112, 96, 6, 'x1000 rpm', 6);
  const small = (cx, cy, lab) => { x.fillStyle = '#060707'; x.beginPath(); x.arc(cx, cy, 24, 0, 7); x.fill(); x.strokeStyle = '#6a6e68'; x.lineWidth = 2; x.stroke(); x.strokeStyle = '#d8d6cc'; x.lineWidth = 2; x.beginPath(); x.moveTo(cx, cy); x.lineTo(cx - 12, cy - 12); x.stroke(); x.fillStyle = '#9aa094'; x.font = '600 10px Arial'; x.textAlign = 'center'; x.fillText(lab, cx, cy + 14); };
  small(30, 40, 'FUEL'); small(30, 184, 'TEMP'); small(482, 40, 'OIL'); small(482, 184, 'VOLT');
  for (const [px, col] of [[226, '#3a8a3a'], [256, '#c08a20'], [286, '#a02a20']]) { x.fillStyle = col; x.globalAlpha = 0.5; x.beginPath(); x.arc(px, 206, 5, 0, 7); x.fill(); x.globalAlpha = 1; }
  return texOf(c, true, false);
}
// markings: the side's emblem (in the team colour) and a white bumper stencil
function decalTex(team) {
  const T = TEAMS[team] || { color: 0xffffff }, [c, x] = canvas(512, 256), col = '#' + new THREE.Color(T.color).getHexString();
  x.clearRect(0, 0, 512, 256);
  x.lineWidth = 14; x.strokeStyle = col; x.beginPath(); x.arc(128, 128, 104, 0, 7); x.stroke();
  x.fillStyle = col; x.beginPath();
  if (team === 'A') for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 34 : 84; x.lineTo(128 + Math.cos(a) * r, 128 + Math.sin(a) * r); } else { x.moveTo(128, 46); x.lineTo(206, 128); x.lineTo(128, 210); x.lineTo(50, 128); }
  x.fill();
  x.fillStyle = '#e8e4d6'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = '700 64px "Barlow Condensed", "Arial Narrow", sans-serif';
  x.fillText(team === 'A' ? 'CS 4-12' : 'IF 7-31', 384, 96); x.font = '600 40px "Barlow Condensed", "Arial Narrow", sans-serif'; x.fillText('RANGER 4x4', 384, 168);
  return texOf(c, true, false);
}

let MT = null;
export function rangerMaterials() {
  if (MT) return MT;
  const doc = hasDoc(), P = doc ? paintTex() : {}, PL = doc ? plateTex() : {}, grime = doc ? grimeTex() : null, cloth = doc ? clothTex() : null;
  MT = {
    paint: new THREE.MeshStandardMaterial({ vertexColors: true, map: P.map || null, bumpMap: P.bump || null, bumpScale: 0.5, roughness: 0.78, metalness: 0.12 }),
    metal: new THREE.MeshStandardMaterial({ vertexColors: true, map: grime, roughness: 0.5, metalness: 0.55 }),
    rubber: new THREE.MeshStandardMaterial({ vertexColors: true, map: grime, roughness: 0.95, metalness: 0 }),
    fabric: new THREE.MeshStandardMaterial({ vertexColors: true, map: cloth, roughness: 1, metalness: 0 }),
    plate: new THREE.MeshStandardMaterial({ vertexColors: true, map: PL.map || null, bumpMap: PL.bump || null, bumpScale: 1, roughness: 0.45, metalness: 0.6 }),
    lamp: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.12, metalness: 0.3, emissive: 0x2a2620 }),
    gauge: new THREE.MeshStandardMaterial({ color: 0xffffff, map: doc ? gaugeTex() : null, roughness: 0.3, emissive: 0x101010, emissiveMap: null }),
    needle: new THREE.MeshStandardMaterial({ color: 0xff7a2a, emissive: 0x7a2a08, roughness: 0.4 }),
    glass: new THREE.MeshStandardMaterial({ color: 0x9ab0b8, transparent: true, opacity: 0.22, roughness: 0.05, metalness: 0.3, depthWrite: false, side: THREE.DoubleSide }),
    decal: {},
  };
  for (const t of Object.keys(TEAMS)) MT.decal[t] = new THREE.MeshStandardMaterial({ map: doc ? decalTex(t) : null, color: doc ? 0xffffff : TEAMS[t].color, transparent: true, roughness: 0.7, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  return MT;
}

// ------------------------------------------------------------------ the wheel: a 35-inch mud tyre on a dark beadlock rim
// built with the axle along X and the outer face toward +X (vehicles.js mirrors the left-hand ones)
function buildWheel() {
  return collect(() => {
    const W = 0.17; // half the tyre's width
    const tyre = lathe([[0.27, -W + 0.02], [0.31, -W - 0.005], [0.37, -W - 0.012], [0.415, -W + 0.005], [0.425, -W + 0.03], [0.428, W - 0.03], [0.415, W - 0.005], [0.37, W + 0.012], [0.31, W + 0.005], [0.27, W - 0.02]], 36).rotateZ(-Math.PI / 2);
    put('rubber', tyre, C.tyre, 0.2);
    // tread: big staggered lugs across the crown that wrap over the shoulders, smaller blocks between them
    const N = 30;
    for (let i = 0; i < N; i++) {
      const a = i / N * Math.PI * 2, s = i % 2 ? 1 : -1;
      put('rubber', at(box(0.15, 0.03, 0.075), s * 0.072, 0, 0, 0, s * 0.18, 0).applyMatrix4(new THREE.Matrix4().makeTranslation(0, 0.435, 0)).applyMatrix4(new THREE.Matrix4().makeRotationX(a)), C.tyre, 0.2);
      put('rubber', at(box(0.06, 0.026, 0.06), -s * 0.11, 0, 0).applyMatrix4(new THREE.Matrix4().makeTranslation(0, 0.433, 0)).applyMatrix4(new THREE.Matrix4().makeRotationX(a + Math.PI / N)), C.tyre, 0.2);
      // shoulder blocks running down the sidewall
      for (const sx of [-1, 1]) put('rubber', at(box(0.022, 0.06, 0.06), sx * (W + 0.008), 0, 0).applyMatrix4(new THREE.Matrix4().makeTranslation(0, 0.395, 0)).applyMatrix4(new THREE.Matrix4().makeRotationX(a + (sx === s ? 0 : Math.PI / N))), C.tyre, 0.2);
    }
    // the rim: barrel, a dished face with round windows, beadlock ring and bolts, hub and lug nuts
    put('metal', lathe([[0.265, -0.15], [0.272, -0.14], [0.272, 0.13], [0.265, 0.14]], 32).rotateZ(-Math.PI / 2), C.rim, 0.4);
    const face = new THREE.Shape(); face.absarc(0, 0, 0.262, 0, Math.PI * 2, false);
    face.holes.push(circ(0.06, 0, 0));
    for (let k = 0; k < 8; k++) { const a = k / 8 * Math.PI * 2; face.holes.push(circ(0.045, Math.cos(a) * 0.17, Math.sin(a) * 0.17)); }
    put('metal', extrude(face, 0.018, 0.004, 10).rotateY(Math.PI / 2).translate(0.09, 0, 0), C.rim, 0.4);
    put('metal', new THREE.TorusGeometry(0.255, 0.018, 8, 36).rotateY(Math.PI / 2).translate(0.13, 0, 0), C.rim, 0.4);
    for (let k = 0; k < 20; k++) { const a = k / 20 * Math.PI * 2; put('metal', new THREE.CylinderGeometry(0.008, 0.008, 0.02, 6).rotateZ(Math.PI / 2).translate(0.148, Math.cos(a) * 0.255, Math.sin(a) * 0.255), C.chrome, 0.2); }
    put('metal', new THREE.CylinderGeometry(0.075, 0.085, 0.08, 16).rotateZ(Math.PI / 2).translate(0.1, 0, 0), C.rim, 0.4);
    put('metal', new THREE.CylinderGeometry(0.045, 0.05, 0.04, 12).rotateZ(Math.PI / 2).translate(0.15, 0, 0), C.black, 0.2);
    for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2; put('metal', new THREE.CylinderGeometry(0.011, 0.011, 0.03, 6).rotateZ(Math.PI / 2).translate(0.145, Math.cos(a) * 0.065, Math.sin(a) * 0.065), C.chrome, 0.2); }
    put('metal', rod([0.1, 0.2, 0.05], [0.14, 0.215, 0.05], 0.006, 6), C.black, 0); // valve
    put('metal', new THREE.CircleGeometry(0.26, 24).rotateY(-Math.PI / 2).translate(-0.12, 0, 0), C.black, 0); // the hidden back
  });
}
let WHEEL = null;
export function makeRangerWheel() {
  const M = rangerMaterials(); WHEEL ||= buildWheel();
  const g = new THREE.Group(), spin = new THREE.Group(); g.add(spin);
  for (const k of ['rubber', 'metal']) { const m = new THREE.Mesh(WHEEL[k], M[k]); m.castShadow = true; m.receiveShadow = true; spin.add(m); }
  return { g, spin };
}

// ------------------------------------------------------------------ the body
const HOOD_F = 1.27, HOOD_R = 1.33; // hood top at the grille and at the cowl
const hoodY = z => HOOD_F + (HOOD_R - HOOD_F) * (z + 2.0) / 1.34;
const STEER = { at: [-0.42, 1.31, -0.31], tilt: -0.59 };
const GAUGE = { x: -0.42, y: 1.205, z: -0.452 };
function buildBody() {
  const parts = collect(() => {
    // ---- frame, axles, suspension and the underside
    mirrorX(s => {
      put('metal', at(rbox(0.1, 0.13, 4.05, 0.01), s * 0.48, 0.6, -0.05), C.black, 1);
      put('metal', at(rbox(0.12, 0.05, 1.0, 0.01), s * 0.48, 0.47, -1.5), C.spring, 1); // leaf-spring-style link pads
      for (const zc of [-1.5, 1.5]) {
        // coil springs from the axle up into the body, shock absorbers beside them, control arms to the frame
        const pts = []; for (let i = 0; i <= 64; i++) { const t = i / 64, a = t * Math.PI * 2 * 5; pts.push(new THREE.Vector3(s * 0.52 + Math.cos(a) * 0.07, 0.5 + t * 0.32, zc + Math.sin(a) * 0.07)); }
        put('metal', new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 70, 0.013, 4), C.spring, 1);
        put('metal', rod([s * 0.62, 0.42, zc + 0.12], [s * 0.6, 0.86, zc + 0.05], 0.025, 8), C.steel, 1);
        put('metal', rod([s * 0.62, 0.62, zc + 0.1], [s * 0.6, 0.86, zc + 0.05], 0.034, 8), C.black, 1);
        put('metal', rod([s * 0.46, 0.4, zc], [s * 0.48, 0.55, zc - Math.sign(zc) * 0.65], 0.025, 6), C.black, 1);
        put('metal', rod([s * 0.3, 0.42, zc], [s * 0.36, 0.56, zc - Math.sign(zc) * 0.6], 0.022, 6), C.black, 1);
      }
    });
    for (const zc of [-1.5, 1.5]) {
      put('metal', rod([-0.7, 0.45, zc], [0.7, 0.45, zc], 0.05, 10), C.black, 1);
      put('metal', at(new THREE.SphereGeometry(0.15, 12, 8), zc < 0 ? 0.12 : 0, 0.45, zc, 0, 0, 0, 0.9, 1, 1.2), C.black, 1);
      put('metal', at(new THREE.CylinderGeometry(0.11, 0.11, 0.04, 12), zc < 0 ? 0.12 : 0, 0.45, zc + Math.sign(zc) * 0.17, Math.PI / 2), C.steel, 1);
    }
    put('metal', rod([-0.72, 0.4, -1.72], [0.72, 0.4, -1.72], 0.02, 6), C.steel, 1); // tie rod
    put('metal', rod([0.12, 0.45, -1.38], [0.06, 0.55, -0.55], 0.035, 8), C.black, 1); // front prop shaft
    put('metal', rod([0, 0.55, -0.05], [0, 0.47, 1.36], 0.04, 8), C.black, 1);
    put('metal', at(rbox(0.32, 0.26, 0.7, 0.04), 0, 0.6, -0.4), C.black, 1); // gearbox and transfer case
    put('metal', at(rbox(0.62, 0.45, 0.85, 0.05), 0, 0.92, -1.55), C.black, 1); // engine, mostly hidden
    put('metal', at(rbox(0.72, 0.2, 0.52, 0.03), -0.18, 0.56, 0.75), C.black, 1); // fuel tank
    put('metal', at(rbox(0.9, 0.03, 1.05, 0.01), 0, 0.5, -1.55), C.oliveDk, 1); // skid plates
    put('metal', at(rbox(0.5, 0.03, 0.8, 0.01), 0, 0.46, -0.4), C.oliveDk, 1);
    for (const z of [-2.0, -0.95, 0.15, 1.05, 2.0]) put('metal', at(rbox(0.92, 0.08, 0.1, 0.01), 0, 0.6, z), C.black, 1);
    put('metal', bent([[0.18, 0.52, -1.0], [0.28, 0.5, -0.2], [0.34, 0.5, 0.35]], 0.03, 0.2, 6), C.steel, 1); // exhaust
    put('metal', at(new THREE.CylinderGeometry(0.085, 0.085, 0.55, 12).rotateX(Math.PI / 2), 0.36, 0.52, 0.65), C.steel, 1);
    put('metal', bent([[0.36, 0.52, 0.92], [0.62, 0.5, 1.05], [0.66, 0.5, 2.02], [0.66, 0.44, 2.14]], 0.028, 0.15, 6), C.steel, 1);
    // ---- inner wheel wells (dark liners, so you never see through to the engine or the seats)
    for (const zc of [-1.5, 1.5]) mirrorX(s => {
      const R = 0.62, x0 = zc < 0 ? 0.56 : 0.62;
      put('rubber', new THREE.CylinderGeometry(R, R, 0.9 - x0, 20, 1, true, 0, Math.PI).rotateZ(Math.PI / 2).translate(s * (x0 + 0.9) / 2, 0.45, zc), C.black, 0.5);
      put('rubber', new THREE.CircleGeometry(R, 20, 0, Math.PI).rotateY(-s * Math.PI / 2).translate(s * x0, 0.45, zc), C.black, 0.5);
    });
    // ---- the tub: two sides with both door openings cut out, the cowl sides ahead of the front doors
    const SIDE = [[-0.95, 0.62], [-0.95, 1.3], ...quadPts([-0.64, 1.3], [-0.62, 1.3], [-0.62, 1.24], 3), ...quadPts([-0.62, 0.84], [-0.62, 0.78], [-0.56, 0.78], 3),
      ...quadPts([0.24, 0.78], [0.3, 0.78], [0.3, 0.84], 3), ...quadPts([0.3, 1.2], [0.3, 1.25], [0.35, 1.25], 3), ...quadPts([0.39, 1.25], [0.44, 1.25], [0.44, 1.2], 3),
      ...quadPts([0.44, 0.84], [0.44, 0.78], [0.5, 0.78], 3), ...quadPts([0.78, 0.78], [0.97, 0.86], [0.99, 1.0], 4), ...quadPts([0.99, 1.2], [0.99, 1.25], [1.04, 1.25], 3),
      ...quadPts([2.05, 1.25], [2.1, 1.25], [2.1, 1.2], 3), [2.1, 0.62], ...arch(1.5, 0.45, 0.62, 0.28, Math.PI - 0.28, 18, 0.85), [-0.95, 0.62]];
    mirrorX(s => {
      put('paint', side(SIDE, s * 0.84, s * 0.885, 0.006), C.olive);
      // the rocker under the doors, a rolled lip along the belt line, a stiffened rear quarter top
      put('paint', at(rbox(0.06, 0.16, 1.45, 0.02), s * 0.875, 0.7, -0.17), C.olive);
      put('paint', at(rbox(0.1, 0.035, 1.05, 0.012), s * 0.84, 1.255, 1.57), C.olive);
      put('paint', at(rbox(0.1, 0.035, 0.32, 0.012), s * 0.84, 1.305, -0.8), C.olive);
      // fuel door on the left rear quarter, a side marker light up front, the hinge stubs the doors hung on
      if (s < 0) { put('paint', at(new THREE.CylinderGeometry(0.075, 0.075, 0.012, 18), -0.888, 1.08, 1.78, 0, 0, Math.PI / 2), C.oliveDk); put('metal', at(new THREE.CylinderGeometry(0.03, 0.03, 0.014, 10), -0.893, 1.08, 1.78, 0, 0, Math.PI / 2), C.black, 0.3); }
      for (const [z, y] of [[-0.62, 1.12], [-0.62, 0.92], [0.42, 1.12], [0.42, 0.92]]) put('metal', at(rbox(0.03, 0.07, 0.06, 0.008), s * 0.895, y, z), C.black, 0.6);
    });
    // floor, firewall, rear bulkhead, the transmission tunnel and the raised cargo deck over the rear axle
    put('plate', at(rbox(1.7, 0.04, 2.0, 0.01), 0, 0.72, 0.32), C.steel, 0.6);
    put('paint', at(rbox(1.72, 0.6, 0.04, 0.01), 0, 1.02, -0.66), C.oliveDk, 0.3);
    put('paint', new THREE.CylinderGeometry(0.14, 0.14, 1.3, 14, 1, false, Math.PI / 2, Math.PI).rotateX(Math.PI / 2).translate(0, 0.74, -0.02), C.oliveDk, 0.3);
    put('plate', at(rbox(1.68, 0.04, 0.82, 0.01), 0, 0.96, 1.66), C.steel, 0.3);
    put('paint', at(rbox(1.68, 0.24, 0.04, 0.01), 0, 0.84, 1.26), C.oliveDk, 0.3);
    put('plate', at(rbox(0.36, 0.03, 0.34, 0.01), 0, 0.75, 1.22), C.steel, 0.2); // the gunner's step
    // ---- the rear: a tailgate with the spare and its carrier, hinges on the right, lights in the corners
    put('paint', front([[-0.885, 0.62], [0.885, 0.62], [0.885, 1.21], [0.845, 1.25], [-0.845, 1.25], [-0.885, 1.21]], 2.07, 2.11, 0.005), C.olive);
    put('rubber', at(box(0.006, 0.55, 0.006), 0.6, 0.94, 2.115), C.black, 0); put('rubber', at(box(0.006, 0.55, 0.006), -0.7, 0.94, 2.115), C.black, 0);
    for (const y of [0.82, 1.12]) put('metal', at(rbox(0.16, 0.06, 0.02, 0.006), 0.6, y, 2.12), C.black, 0.4);
    put('metal', at(rbox(0.12, 0.035, 0.03, 0.008), -0.6, 1.0, 2.125), C.black, 0.4);
    mirrorX(s => { put('red', at(rbox(0.11, 0.24, 0.03, 0.01), s * 0.79, 1.05, 2.12), C.red, 0); put('metal', at(rbox(0.13, 0.26, 0.015, 0.006), s * 0.79, 1.05, 2.11), C.black, 0); });
    put('metal', at(rbox(0.36, 0.3, 0.06, 0.02), 0, 1.12, 2.14), C.black, 0.4);
    // ---- bumpers
    const BF = [[-2.0, 0.53], [-2.0, 0.81], [-2.17, 0.81], [-2.24, 0.77], [-2.24, 0.59], [-2.18, 0.53]];
    put('metal', side(BF, -0.76, 0.76, 0.008), C.oliveDk, 0.6);
    mirrorX(s => put('metal', side([[-2.0, 0.57], [-2.0, 0.79], [-2.12, 0.77], [-2.12, 0.61]], s * 0.76, s * 0.86, 0.006), C.oliveDk, 0.6));
    put('metal', bent([[-0.46, 0.8, -2.16], [-0.42, 0.98, -2.15], [0.42, 0.98, -2.15], [0.46, 0.8, -2.16]], 0.024, 0.08, 8), C.oliveDk, 0.6);
    for (const x of [-0.18, 0.18]) put('metal', rod([x, 0.81, -2.15], [x, 0.98, -2.15], 0.018, 6), C.oliveDk, 0.6);
    for (let k = 0; k < 6; k++) put('metal', at(new THREE.CylinderGeometry(0.012, 0.012, 0.01, 6).rotateX(Math.PI / 2), -0.65 + k * 0.26, 0.7, -2.243), C.steel, 0.3);
    // winch on the bumper: motor, drum, gearbox, the red control box, fairlead and hook
    put('metal', at(new THREE.CylinderGeometry(0.075, 0.075, 0.16, 14), -0.25, 0.89, -2.11, 0, 0, Math.PI / 2), C.black, 0.4);
    put('metal', at(new THREE.CylinderGeometry(0.06, 0.06, 0.3, 14), 0, 0.88, -2.11, 0, 0, Math.PI / 2), C.steel, 0.4);
    put('metal', at(new THREE.CylinderGeometry(0.068, 0.068, 0.26, 14), 0, 0.88, -2.11, 0, 0, Math.PI / 2), C.black, 0.4);
    put('metal', at(rbox(0.12, 0.14, 0.14, 0.015), 0.22, 0.88, -2.11), C.black, 0.4);
    put('red', at(rbox(0.12, 0.05, 0.03, 0.008), 0, 0.86, -2.19), C.red, 0.2);
    put('metal', at(rbox(0.24, 0.09, 0.035, 0.01), 0, 0.72, -2.258), C.steel, 0.3);
    put('metal', at(new THREE.TorusGeometry(0.03, 0.009, 6, 12), 0, 0.66, -2.29), C.steel, 0.3);
    mirrorX(s => { put('metal', at(new THREE.TorusGeometry(0.045, 0.012, 6, 14), s * 0.55, 0.58, -2.27, 0, Math.PI / 2, 0), C.steel, 0.3); put('metal', at(rbox(0.03, 0.08, 0.08, 0.006), s * 0.55, 0.63, -2.24), C.oliveDk, 0.5); });
    const BR = [[2.08, 0.55], [2.08, 0.78], [2.25, 0.78], [2.3, 0.74], [2.3, 0.6], [2.25, 0.55]];
    put('metal', side(BR, -0.88, 0.88, 0.008), C.oliveDk, 0.6);
    mirrorX(s => { put('metal', at(new THREE.TorusGeometry(0.045, 0.012, 6, 14), s * 0.55, 0.6, 2.32, 0, Math.PI / 2, 0), C.steel, 0.3); put('metal', at(rbox(0.03, 0.08, 0.08, 0.006), s * 0.55, 0.65, 2.29), C.oliveDk, 0.5); });
    put('metal', at(rbox(0.07, 0.07, 0.14, 0.008), 0, 0.6, 2.35), C.black, 0.6);
    // ---- the front clip: sides with the wheel arch, the hood with its bulge, vents, latches and the tools
    const CLIP = [[-2.0, 0.76], [-2.0, HOOD_F - 0.03], [-0.95, hoodY(-0.95) - 0.03], [-0.95, 0.76], ...arch(-1.5, 0.45, 0.6, 0.48, Math.PI - 0.48, 14, 0.85)];
    mirrorX(s => put('paint', side(CLIP, s * 0.74, s * 0.78, 0.005), C.olive));
    const hoodSec = [[-0.8, 0], [-0.8, 0.02], [-0.74, 0.05], [-0.5, 0.068], [0, 0.075], [0.5, 0.068], [0.74, 0.05], [0.8, 0.02], [0.8, 0]];
    const hood = front(hoodSec, -2.0, -0.66, 0.008); hood.rotateX(-Math.atan2(HOOD_R - HOOD_F, 1.34)); hood.translate(0, (HOOD_F + HOOD_R) / 2 - 0.035, 0);
    put('paint', hood, C.olive);
    put('paint', at(rbox(0.6, 0.04, 1.12, 0.02), 0, hoodY(-1.4) + 0.045, -1.4, -0.045), C.olive); // the bulge
    put('paint', at(rbox(1.58, 0.06, 0.07, 0.025), 0, HOOD_F - 0.015, -1.99), C.olive); // the hood's front edge
    put('rubber', at(box(0.004, 0.012, 1.32), -0.802, hoodY(-1.33) - 0.0, -1.33, -0.045), C.black, 0); put('rubber', at(box(0.004, 0.012, 1.32), 0.802, hoodY(-1.33), -1.33, -0.045), C.black, 0);
    mirrorX(s => {
      for (let k = 0; k < 7; k++) put('metal', at(rbox(0.13, 0.014, 0.022, 0.005), s * 0.2 + s * 0.12, hoodY(-1.68 + k * 0.055) + 0.08, -1.68 + k * 0.055, 0.5), C.oliveDk, 0.3);
      put('rubber', at(rbox(0.03, 0.1, 0.05, 0.008), s * 0.81, hoodY(-1.75) - 0.03, -1.75), C.black, 0.2); // rubber hood latches
      put('metal', at(rbox(0.035, 0.03, 0.06, 0.006), s * 0.8, hoodY(-1.75) + 0.02, -1.75), C.black, 0.2);
    });
    put('metal', at(rbox(0.34, 0.012, 0.14, 0.004), 0, hoodY(-0.74) + 0.075, -0.75), C.black, 0.2); // cowl vent
    for (let k = 0; k < 9; k++) put('metal', at(box(0.012, 0.014, 0.12), -0.14 + k * 0.035, hoodY(-0.74) + 0.085, -0.75), C.oliveDk, 0.2);
    // pioneer tools strapped on the hood: a shovel on the right, an axe on the left
    put('metal', at(rbox(0.16, 0.012, 0.2, 0.01), 0.45, hoodY(-1.7) + 0.09, -1.72, -0.045), C.black, 0.2);
    put('metal', at(box(0.16, 0.012, 0.08), 0.45, hoodY(-1.83) + 0.09, -1.85, -0.045, Math.PI / 4), C.black, 0.2);
    put('rubber', rod([0.45, hoodY(-1.6) + 0.1, -1.6], [0.45, hoodY(-0.95) + 0.1, -0.95], 0.017, 8), C.wood, 0);
    put('rubber', rod([-0.45, hoodY(-1.78) + 0.1, -1.78], [-0.45, hoodY(-0.95) + 0.1, -0.95], 0.02, 8), C.wood, 0);
    put('metal', at(rbox(0.2, 0.02, 0.05, 0.006), -0.45, hoodY(-1.78) + 0.1, -1.78), C.steel, 0.2);
    put('metal', at(rbox(0.04, 0.02, 0.07, 0.006), -0.55, hoodY(-1.78) + 0.1, -1.8), C.steel, 0.2);
    for (const x of [-0.45, 0.45]) for (const z of [-1.5, -1.12]) put('metal', at(rbox(0.07, 0.04, 0.03, 0.008), x, hoodY(z) + 0.09, z), C.black, 0.2);
    // ---- the grille: seven tall slots between the round headlamps, fog lamps below them
    const holes = []; for (let i = 0; i < 7; i++) holes.push(rpath(0.06, 0.28, 0.028, -0.33 + i * 0.11, 1.06));
    mirrorX(s => { holes.push(circ(0.1, s * 0.5, 1.1)); holes.push(circ(0.05, s * 0.5, 0.905)); });
    const gs = rrect(1.28, 0.46, 0.06, 0, 1.03); gs.holes.push(...holes);
    put('paint', extrude(gs, 0.045, 0.008, 12).translate(0, 0, -2.02), C.olive);
    put('metal', at(rbox(1.0, 0.36, 0.04, 0.01), 0, 1.04, -1.97), C.black, 0.2); // radiator behind the slots
    for (let i = 0; i < 18; i++) put('metal', at(box(0.95, 0.004, 0.02), 0, 0.88 + i * 0.019, -1.995), C.steel, 0.2);
    mirrorX(s => {
      put('metal', at(lathe([[0.02, -0.07], [0.09, -0.06], [0.1, 0]], 20).rotateX(-Math.PI / 2), s * 0.5, 1.1, -2.0), C.black, 0.2);
      put('metal', at(new THREE.TorusGeometry(0.1, 0.012, 8, 24), s * 0.5, 1.1, -2.045), C.black, 0.2);
      put('lamp', at(lathe([[0, 0.025], [0.05, 0.02], [0.088, 0.006], [0.09, 0]], 20).rotateX(-Math.PI / 2), s * 0.5, 1.1, -2.04), C.lens, 0);
      put('metal', at(new THREE.TorusGeometry(0.035, 0.006, 6, 16), s * 0.5, 1.1, -2.058), C.chrome, 0);
      put('metal', at(new THREE.TorusGeometry(0.05, 0.008, 6, 18), s * 0.5, 0.905, -2.045), C.black, 0.3);
      put('lamp', at(lathe([[0, 0.015], [0.03, 0.012], [0.046, 0]], 16).rotateX(-Math.PI / 2), s * 0.5, 0.905, -2.04), C.lens, 0);
    });
    // ---- the big flares: front and rear, a raised lip round the edge, turn lamps and side markers
    const FFL = [[-2.08, 0.74], ...arch(-1.5, 0.45, 0.66, Math.PI - 0.42, 0.42, 20, 0.7), [-0.93, 0.74]];
    const RFL = [[0.9, 0.7], ...arch(1.5, 0.45, 0.66, Math.PI - 0.32, 0.32, 20, 0.7), [2.1, 0.7]];
    mirrorX(s => {
      for (const P of [FFL, RFL]) {
        put('paint', side(band(P, 0.035), s * (P === FFL ? 0.74 : 0.86), s * 1.0, 0.006), C.olive);
        put('paint', side(band(P.map(([z, y]) => [z, y + 0.01]), 0.06), s * 0.985, s * 1.02, 0.006), C.oliveLt);
        put('rubber', side(band(P.map(([z, y]) => [z, y - 0.03]), 0.025), s * 0.88, s * 0.99, 0.004), C.black, 0.3); // the liner lip under it
      }
      put('lamp', at(rbox(0.06, 0.05, 0.03, 0.01), s * 0.93, 0.95, -2.075), C.amber, 0);
      put('lamp', at(rbox(0.012, 0.03, 0.08, 0.006), s * 1.022, 0.99, -1.98), C.amber, 0);
      put('red', at(rbox(0.012, 0.03, 0.08, 0.006), s * 1.022, 0.96, 2.0), C.red, 0);
      // rock sliders between the wheels, on three brackets
      put('metal', at(rbox(0.1, 0.08, 1.6, 0.015), s * 0.96, 0.6, -0.02), C.black, 0.8);
      for (const z of [-0.6, 0, 0.6]) put('metal', at(rbox(0.12, 0.05, 0.06, 0.008), s * 0.9, 0.6, z), C.black, 0.8);
    });
    // ---- cowl, windscreen frame and wipers, mirrors, a whip on the right cowl
    put('paint', at(rbox(1.62, 0.05, 0.12, 0.015), 0, HOOD_R + 0.04, -0.7), C.olive);
    const WS = { y: 1.645, z: -0.54, rx: 0.41 };
    const ws = rrect(1.64, 0.62, 0.04); ws.holes.push(rpath(1.5, 0.5, 0.03));
    put('paint', at(extrude(ws, 0.05, 0.008, 6), 0, WS.y, WS.z, WS.rx), C.olive);
    put('rubber', at(box(1.58, 0.02, 0.02), 0, WS.y - 0.31, WS.z - 0.01, WS.rx).translate(0, 0, 0), C.black, 0);
    for (const x of [-0.36, 0.22]) {
      const g = at(rbox(0.46, 0.014, 0.018, 0.005), 0.0, -0.22, -0.035).applyMatrix4(new THREE.Matrix4().makeRotationZ(0.05)).applyMatrix4(new THREE.Matrix4().makeTranslation(x, 0, 0));
      put('metal', at(g, 0, WS.y, WS.z, WS.rx), C.black, 0);
    }
    mirrorX(s => {
      put('metal', at(rbox(0.06, 0.08, 0.1, 0.01), s * 0.84, 1.36, -0.66), C.black, 0.2); // hinge blocks the windscreen and doors used
      put('metal', bent([[s * 0.86, 1.38, -0.64], [s * 0.96, 1.42, -0.62], [s * 0.98, 1.47, -0.6]], 0.014, 0.05, 6), C.black, 0);
      put('metal', at(rbox(0.04, 0.17, 0.17, 0.015), s * 1.0, 1.5, -0.6), C.black, 0);
      put('lamp', at(box(0.004, 0.14, 0.14), s * 1.0 + s * 0.021, 1.5, -0.6), C.steel, 0);
    });
    put('metal', at(new THREE.CylinderGeometry(0.018, 0.022, 0.05, 8), 0.88, 1.3, -0.82), C.black, 0.2);
    put('metal', rod([0.88, 1.32, -0.82], [0.9, 2.45, -0.86], 0.004, 4, 0.002), C.black, 0);
    // ---- the cage: black tube, with olive pads where heads go
    const X = 0.81, TOP = 1.97;
    const wsTop = [-0.42, 1.92];
    mirrorX(s => {
      put('metal', bent([[s * 0.79, wsTop[1], wsTop[0]], [s * X, TOP, -0.22], [s * X, TOP, 1.62], [s * X, 1.6, 2.0], [s * 0.8, 1.28, 2.04]], 0.036, 0.16, 8), C.cage, 0.2);
      put('metal', rod([s * 0.79, 1.37, -0.66], [s * 0.79, wsTop[1], wsTop[0]], 0.036, 8), C.cage, 0.2); // A-pillar tube over the frame
      for (const z of [0.37, 1.06]) put('metal', rod([s * X, z < 0.5 ? 0.8 : 1.25, z], [s * X, TOP, z], 0.036, 8), C.cage, 0.2);
      // tube doors: a rail at elbow height and a brace down to the sill
      put('metal', bent([[s * 0.92, 1.28, -0.6], [s * 0.92, 1.14, -0.5], [s * 0.92, 1.14, 0.3]], 0.026, 0.1, 6), C.cage, 0.3);
      put('metal', rod([s * 0.92, 0.84, -0.5], [s * 0.92, 1.14, 0.1], 0.024, 6), C.cage, 0.3);
      put('metal', bent([[s * 0.92, 1.14, 0.46], [s * 0.92, 1.14, 0.95], [s * 0.92, 1.24, 1.0]], 0.026, 0.08, 6), C.cage, 0.3);
      put('metal', rod([s * 0.92, 0.84, 0.48], [s * 0.92, 1.14, 0.82], 0.024, 6), C.cage, 0.3);
      for (const [z, y] of [[-0.6, 1.28], [-0.5, 0.84], [0.3, 1.14], [0.48, 0.84], [1.0, 1.24]]) put('metal', at(rbox(0.07, 0.05, 0.05, 0.01), s * 0.89, y, z), C.cage, 0.3);
      // pads on the side rails over each row, tied on with tan straps
      for (const [z0, z1] of [[-0.25, 0.25], [0.5, 0.95]]) {
        put('fabric', rod([s * X, TOP, z0], [s * X, TOP, z1], 0.058, 12), C.pad, 0);
        for (const z of [z0 + 0.05, (z0 + z1) / 2, z1 - 0.05]) put('fabric', at(new THREE.TorusGeometry(0.06, 0.008, 6, 14), s * X, TOP, z), C.strap, 0);
      }
    });
    for (const z of [0.37, 1.06, 1.62]) put('metal', rod([-X, TOP, z], [X, TOP, z], 0.034, 8), C.cage, 0.2);
    put('metal', rod([-0.79, wsTop[1], wsTop[0]], [0.79, wsTop[1], wsTop[0]], 0.034, 8), C.cage, 0.2);
    for (const x of [-0.3, 0.3]) put('metal', rod([x, TOP + 0.01, 0.37], [x, TOP + 0.01, 1.62], 0.026, 8), C.cage, 0.2);
    put('metal', rod([-X, 1.45, 0.37], [X, 1.45, 0.37], 0.03, 8), C.cage, 0.2); // harness bar behind the front seats
    put('fabric', rod([-0.55, TOP, 1.62], [0.55, TOP, 1.62], 0.052, 12), C.pad, 0);
    put('fabric', rod([-0.55, TOP, 0.37], [0.55, TOP, 0.37], 0.052, 12), C.pad, 0);
    // the gun ring over the rear seats, on blocks where it crosses the rails
    put('metal', at(new THREE.TorusGeometry(0.44, 0.03, 8, 48), GUN_AT[0], GUN_AT[1], GUN_AT[2], Math.PI / 2), C.cage, 0.2);
    for (const [x, z] of [[-0.3, 0.9 - 0.322], [0.3, 0.9 - 0.322], [-0.3, 0.9 + 0.322], [0.3, 0.9 + 0.322]]) put('metal', at(rbox(0.07, 0.05, 0.07, 0.01), x, TOP + 0.02, z), C.black, 0.2);
    // whips on the back corners of the cage, raked back
    mirrorX(s => {
      put('metal', at(new THREE.CylinderGeometry(0.03, 0.035, 0.1, 10), s * 0.81, 1.86, 1.82), C.black, 0.2);
      put('metal', rod([s * 0.81, 1.9, 1.82], [s * 0.82, 1.9 + 1.5, 1.82 + 1.0], 0.005, 4, 0.0025), C.black, 0);
    });
    // fire extinguisher on the right B post
    put('red', at(new THREE.CylinderGeometry(0.05, 0.05, 0.36, 12), 0.72, 1.12, 0.36), C.red, 0);
    put('metal', at(new THREE.CylinderGeometry(0.02, 0.03, 0.06, 8), 0.72, 1.33, 0.36), C.black, 0);
    put('metal', at(rbox(0.04, 0.3, 0.06, 0.008), 0.775, 1.1, 0.37), C.black, 0);
    // ---- the cabin: dash, cluster, radio, switches, grab handle, column, pedals, shifters, console
    put('rubber', at(rbox(1.62, 0.07, 0.3, 0.03), 0, 1.31, -0.56), C.plastic, 0);
    put('rubber', at(rbox(1.6, 0.32, 0.16, 0.02), 0, 1.13, -0.58), C.plastic, 0);
    put('paint', at(rbox(1.58, 0.1, 0.03, 0.01), 0, 1.22, -0.495), C.olive, 0); // painted dash strip, like the real thing
    put('rubber', new THREE.CylinderGeometry(0.2, 0.2, 0.14, 16, 1, true, -Math.PI / 2, Math.PI).rotateX(Math.PI / 2).translate(GAUGE.x, GAUGE.y + 0.05, GAUGE.z - 0.05), C.plastic, 0); // cluster hood
    put('rubber', at(rbox(0.4, 0.2, 0.04, 0.01), GAUGE.x, GAUGE.y, GAUGE.z - 0.025), C.black, 0);
    put('rubber', at(rbox(0.36, 0.26, 0.05, 0.015), 0, 1.13, -0.48), C.black, 0); // centre stack
    put('lamp', at(box(0.22, 0.12, 0.004), 0, 1.18, -0.453), 0x1a2228, 0);
    for (let k = 0; k < 6; k++) put('metal', at(new THREE.CylinderGeometry(0.006, 0.006, 0.03, 6).rotateX(Math.PI / 2), -0.1 + k * 0.04, 1.06, -0.45), C.chrome, 0);
    put('metal', at(rbox(0.36, 0.16, 0.24, 0.015), 0, 0.95, -0.47), C.radio, 0.1); // the radio set under the dash
    for (const [x, y, r] of [[-0.12, 0.97, 0.022], [-0.05, 0.97, 0.015], [0.03, 0.97, 0.015], [0.11, 0.97, 0.022], [-0.08, 0.91, 0.01], [0.08, 0.91, 0.01]]) put('metal', at(new THREE.CylinderGeometry(r, r, 0.025, 10).rotateX(Math.PI / 2), x, y, -0.34), C.black, 0);
    put('lamp', at(box(0.1, 0.03, 0.004), 0, 1.0, -0.348), 0x3a6a3a, 0);
    put('rubber', at(rbox(0.06, 0.16, 0.05, 0.02), 0.2, 0.92, -0.34, 0.2), C.black, 0); // handset
    { const pts = []; for (let i = 0; i <= 60; i++) { const t = i / 60, a = t * Math.PI * 2 * 9; pts.push(new THREE.Vector3(0.2 + Math.cos(a) * 0.012, 0.83 - Math.sin(t * Math.PI) * 0.06, -0.36 - t * 0.08 + Math.sin(a) * 0.012)); } put('rubber', new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 120, 0.004, 4), C.black, 0); }
    put('metal', bent([[0.26, 1.33, -0.43], [0.3, 1.39, -0.42], [0.58, 1.39, -0.42], [0.62, 1.33, -0.43]], 0.014, 0.04, 6), C.black, 0); // grab handle
    put('rubber', at(box(0.4, 0.005, 0.005), 0.42, 1.05, -0.5), C.black, 0); put('rubber', at(box(0.005, 0.16, 0.005), 0.22, 1.13, -0.5), C.black, 0); // glovebox lines
    put('rubber', rod([STEER.at[0], 1.08, -0.6], [STEER.at[0], STEER.at[1] - 0.06, STEER.at[2] - 0.09], 0.035, 10), C.plastic, 0);
    for (const [x, h] of [[-0.56, 0.06], [-0.44, 0.06], [-0.3, 0.1]]) { put('metal', rod([x, 1.02, -0.62], [x, 0.84, -0.52], 0.008, 5), C.steel, 0); put('rubber', at(rbox(0.07, h, 0.02, 0.006), x, 0.82, -0.5, -0.6), C.black, 0); }
    put('rubber', at(rbox(0.24, 0.24, 0.62, 0.03), 0, 0.88, 0.05), C.plastic, 0.1); // console between the seats
    put('fabric', at(rbox(0.24, 0.05, 0.3, 0.02), 0, 1.02, 0.2), C.seatDk, 0);
    for (const z of [-0.12, -0.02]) put('rubber', at(new THREE.CylinderGeometry(0.035, 0.035, 0.01, 12), 0, 1.0, z), C.black, 0);
    put('rubber', at(new THREE.ConeGeometry(0.06, 0.08, 10), 0, 1.04, -0.15), C.black, 0); // shifter boot
    put('metal', rod([0, 1.04, -0.15], [0, 1.16, -0.18], 0.01, 6), C.steel, 0); put('rubber', at(new THREE.SphereGeometry(0.03, 10, 8), 0, 1.18, -0.185), C.black, 0);
    put('metal', rod([0.07, 1.0, -0.08], [0.08, 1.1, -0.12], 0.008, 6), C.steel, 0); put('rubber', at(new THREE.SphereGeometry(0.02, 8, 6), 0.08, 1.11, -0.12), C.black, 0);
    put('metal', rod([0.1, 1.0, 0.25], [0.1, 1.06, 0.0], 0.012, 6), C.steel, 0); // handbrake
    // kick panels and the inner faces of the cowl
    mirrorX(s => put('paint', at(box(0.02, 0.36, 0.26), s * 0.82, 1.0, -0.52), C.oliveDk, 0));
    // ---- seats: two buckets up front, two in the back, olive cloth, black harnesses with red buckles
    const seat = (x, z, rear) => {
      put('metal', at(rbox(0.4, rear ? 0.2 : 0.16, 0.4, 0.01), x, rear ? 0.84 : 0.82, z), C.black, 0.4);
      put('fabric', at(rbox(0.5, 0.1, 0.5, 0.045), x, 0.96, z - 0.02, -0.04), C.seat, 0);
      mirrorX(t => put('fabric', at(rbox(0.07, 0.07, 0.44, 0.03), x + t * 0.22, 1.03, z - 0.02), C.seatDk, 0));
      put('fabric', at(rbox(0.5, 0.6, 0.11, 0.045), x, 1.33, z + 0.27, 0.16), C.seat, 0);
      mirrorX(t => put('fabric', at(rbox(0.07, 0.52, 0.14, 0.03), x + t * 0.23, 1.31, z + 0.24, 0.16), C.seatDk, 0));
      put('fabric', at(rbox(0.28, 0.16, 0.09, 0.04), x, 1.75, z + 0.38, 0.16), C.seat, 0);
      for (const t of [-0.08, 0.08]) put('metal', rod([x + t, 1.6, z + 0.35], [x + t, 1.68, z + 0.37], 0.008, 5), C.chrome, 0);
      // harness: shoulder straps over the back, lap belts, the buckle
      for (const t of [-0.1, 0.1]) { put('rubber', strapGeo([x + t, 1.645, z + 0.36], [x + t * 0.6, 1.3, z + 0.19], 0.045, 0.006), C.black, 0); put('rubber', strapGeo([x + t * 0.6, 1.3, z + 0.19], [x + t * 0.3, 1.04, z + 0.02], 0.045, 0.006), C.black, 0); }
      for (const t of [-1, 1]) put('rubber', strapGeo([x + t * 0.2, 1.02, z + 0.08], [x + t * 0.04, 1.02, z - 0.04], 0.04, 0.006), C.black, 0);
      put('red', at(rbox(0.07, 0.015, 0.07, 0.01), x, 1.025, z - 0.03), C.red, 0);
    };
    seat(-0.42, 0.0); seat(0.42, 0.0); seat(-0.42, 0.9, true); seat(0.42, 0.9, true);
    // ---- cargo on the deck: two olive cases on the left, a case and four jerry cans on the right, tie-down straps
    const amCase = (x, z, w, d, h) => {
      put('paint', at(rbox(w, h, d, 0.03), x, 0.98 + h / 2, z), C.case, 0.2);
      put('paint', at(rbox(w + 0.01, 0.03, d + 0.01, 0.01), x, 0.98 + h - 0.06, z), C.oliveDk, 0.2);
      for (const t of [-1, 1]) put('metal', at(rbox(0.06, 0.05, 0.015, 0.006), x + t * w * 0.3, 0.98 + h - 0.12, z - d / 2 - 0.006), C.black, 0);
      put('metal', at(rbox(0.12, 0.02, 0.03, 0.006), x, 0.98 + h + 0.01, z), C.black, 0);
      put('lamp', at(box(0.1, 0.06, 0.003), x, 0.98 + h * 0.5, z - d / 2 - 0.003), 0xc8c0a0, 0);
    };
    amCase(-0.48, 1.42, 0.42, 0.34, 0.48); amCase(-0.48, 1.84, 0.42, 0.4, 0.42); amCase(-0.02, 1.62, 0.36, 0.7, 0.3); amCase(0.42, 1.44, 0.4, 0.34, 0.46);
    const jerry = (x, z) => {
      const g = rbox(0.165, 0.46, 0.345, 0.025); put('paint', at(g, x, 0.98 + 0.23, z), C.tan, 0.3);
      for (const t of [-1, 1]) put('paint', at(box(0.17, 0.012, 0.42), x, 0.98 + 0.23, z, t * 0.82), C.tan, 0.3); // the stamped X
      for (const t of [-0.07, 0, 0.07]) put('paint', rod([x, 0.98 + 0.46, z + t], [x, 0.98 + 0.5, z + t], 0.012, 6), C.tan, 0.3);
      put('paint', rod([x, 0.98 + 0.505, z - 0.09], [x, 0.98 + 0.505, z + 0.09], 0.012, 6), C.tan, 0.3);
      put('metal', at(new THREE.CylinderGeometry(0.025, 0.025, 0.05, 8), x, 0.98 + 0.48, z - 0.13), C.black, 0);
    };
    jerry(0.34, 1.86); jerry(0.52, 1.86); jerry(0.7, 1.86); jerry(0.7, 1.44);
    for (const z of [1.35, 1.95]) put('fabric', strapGeo([-0.8, 1.5, z], [0.8, 1.5, z], 0.04, 0.006), C.strap, 0);
  });
  // the spare: a whole wheel on the tailgate carrier, facing back
  WHEEL ||= buildWheel();
  const spare = {}, m4 = new THREE.Matrix4().makeRotationY(-Math.PI / 2).premultiply(new THREE.Matrix4().makeTranslation(0, 1.14, 2.32));
  for (const k of ['rubber', 'metal']) spare[k] = WHEEL[k].clone().applyMatrix4(m4);
  for (const k of ['rubber', 'metal']) { parts[k] = mergeGeometries([parts[k], spare[k]]); parts[k].userData.keep = true; }
  // the windscreen glass, the gauge face and the markings
  const glass = at(new THREE.PlaneGeometry(1.5, 0.5), 0, 1.645, -0.535, 0.41); glass.userData.keep = true;
  const gauge = new THREE.PlaneGeometry(0.36, 0.158).translate(GAUGE.x, GAUGE.y, GAUGE.z); gauge.userData.keep = true;
  return { parts, glass, gauge };
}
// markings: emblems on the hood, both cowl sides and the tailgate; stencils on both bumpers
function buildDecals() {
  const quads = [];
  const q = (w, h, u0, u1, place) => { const g = new THREE.PlaneGeometry(w, h); const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + (u1 - u0) * uv.getX(i), uv.getY(i)); quads.push(place(g)); };
  q(0.3, 0.3, 0, 0.5, g => at(g, 0, hoodY(-1.15) + 0.083, -1.15, -Math.PI / 2 - 0.045));
  q(0.2, 0.2, 0, 0.5, g => at(g, 0.887, 1.1, -0.8, 0, Math.PI / 2));
  q(0.2, 0.2, 0, 0.5, g => at(g, -0.887, 1.1, -0.8, 0, -Math.PI / 2));
  q(0.22, 0.22, 0, 0.5, g => at(g, -0.56, 0.78, 2.113));
  q(0.3, 0.15, 0.5, 1, g => at(g, -0.42, 0.72, -2.242, 0, Math.PI));
  q(0.3, 0.15, 0.5, 1, g => at(g, 0.52, 0.68, 2.302));
  const g = mergeGeometries(quads); g.userData.keep = true; return g;
}

let BODY = null, DECALS = null;
// a whole Ranger for one side: { root group of static meshes, glass, steer (turns with the wheel), needles }
export function makeRanger(team) {
  const M = rangerMaterials();
  BODY ||= buildBody(); DECALS ||= buildDecals();
  const body = new THREE.Group();
  for (const [k, g] of Object.entries(BODY.parts)) {
    const m = new THREE.Mesh(g, M[k] || M.metal); m.castShadow = k !== 'lamp' && k !== 'red'; m.receiveShadow = true; body.add(m);
  }
  const gauge = new THREE.Mesh(BODY.gauge, M.gauge); body.add(gauge);
  const decals = new THREE.Mesh(DECALS, M.decal[team] || Object.values(M.decal)[0]); decals.renderOrder = 1; body.add(decals);
  // the steering wheel: three spokes, a hub with the horn pad; it turns about its column
  const steer = new THREE.Group(); steer.position.set(...STEER.at); steer.rotation.x = STEER.tilt; body.add(steer);
  const wheel = new THREE.Group(); steer.add(wheel);
  const wm = new THREE.Mesh(steerGeo(), M.rubber); wm.castShadow = true; wheel.add(wm);
  // needles turn about their dial centres on the cluster's face
  const needle = (x) => { const p = new THREE.Group(); p.position.set(GAUGE.x + x, GAUGE.y, GAUGE.z + 0.004); if (!NEEDLE) { NEEDLE = new THREE.PlaneGeometry(0.004, 0.05).translate(0, 0.022, 0); NEEDLE.userData.keep = true; } const n = new THREE.Mesh(NEEDLE, M.needle); p.add(n); body.add(p); return p; };
  const speedo = needle(-0.074), tach = needle(0.073);
  const glass = new THREE.Mesh(BODY.glass, M.glass); glass.renderOrder = 2;
  return { body, glass, steer: wheel, speedo, tach };
}
let NEEDLE = null, STEERG = null;
function steerGeo() {
  if (STEERG) return STEERG;
  STEERG = collect(() => {
    put('rubber', new THREE.TorusGeometry(0.18, 0.017, 8, 32), C.black, 0);
    for (const a of [Math.PI / 2 + Math.PI, Math.PI / 6 + 0.1, Math.PI - Math.PI / 6 - 0.1]) put('rubber', rod([0, 0, 0.02], [Math.cos(a) * 0.17, Math.sin(a) * 0.17, 0], 0.012, 6), C.plastic, 0);
    put('rubber', new THREE.CylinderGeometry(0.06, 0.07, 0.05, 14).rotateX(Math.PI / 2).translate(0, 0, 0.02), C.plastic, 0);
  }).rubber;
  return STEERG;
}
// ------------------------------------------------------------------ the roof gun's mount (turns with the gun) and its shield
export function buildMount(yawGroup, pitchGroup) {
  const M = rangerMaterials();
  const y = collect(() => {
    put('metal', bent([[0, 0.0, 0.42], [0, 0.04, 0.3], [0, 0.14, 0.05], [0, 0.14, 0]], 0.03, 0.08, 8), C.cage, 0.2); // traversing arm off the ring
    put('metal', at(rbox(0.16, 0.06, 0.12, 0.01), 0, 0.0, 0.42), C.black, 0.2);
    put('metal', new THREE.CylinderGeometry(0.03, 0.035, 0.3, 10).translate(0, 0.17, 0), C.black, 0.2); // pintle
  });
  for (const [k, g] of Object.entries(y)) { g.userData.keep = false; const m = new THREE.Mesh(g, M[k]); m.castShadow = true; yawGroup.add(m); }
  const p = collect(() => {
    const sh = new THREE.Shape([V2(-0.28, -0.16), V2(0.28, -0.16), V2(0.28, 0.14), V2(0.06, 0.18), V2(0.06, 0.06), V2(-0.06, 0.06), V2(-0.06, 0.18), V2(-0.28, 0.14)]);
    sh.holes.push(rpath(0.08, 0.05, 0.01, 0, -0.02)); // the slot the barrel looks through
    put('paint', extrude(sh, 0.018, 0.004, 4).translate(0, 0.02, -0.42), C.olive, 0);
    mirrorX(s => put('paint', at(box(0.1, 0.2, 0.014), s * 0.31, 0.0, -0.4, 0, -s * 0.5, 0), C.olive, 0));
    put('paint', at(rbox(0.1, 0.17, 0.28, 0.012), -0.13, -0.06, -0.05), C.case, 0.2); // ammo can on the cradle
    put('metal', at(rbox(0.12, 0.04, 0.3, 0.01), 0, -0.08, -0.08), C.black, 0.2); // cradle
  });
  for (const [k, g] of Object.entries(p)) { g.userData.keep = false; const m = new THREE.Mesh(g, M[k]); m.castShadow = true; pitchGroup.add(m); }
}
