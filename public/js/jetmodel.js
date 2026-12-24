// The F-35A model, measured off a five-view drawing. Local axes: +X right, +Y up, -Z forward; wheels touch 1.9 m below the
// origin. In the tables below `x` is metres back from the nose tip (z = x - 8), so they can be checked against the drawing.
// The hull is a set of smooth strips that meet at hard edges: upper skin, sides and belly, with the chine line between them.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { bakeTree } from './bake.js';
import { TEAMS } from './data.js';

const GEAR_H = 1.9, Z = x => x - 8;
export const STATIONS = [-4.6, -3.75, -2.7, 2.7, 3.75, 4.6], stZ = x => 1.4 + Math.abs(x) * 0.12;
const MATS = new Map();
const mat = c => { let m = MATS.get(c); if (!m) MATS.set(c, m = new THREE.MeshStandardMaterial({ color: c })); return m; }; // only carries a colour into bakeTree
const add = (g, geo, c, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => { const o = new THREE.Mesh(geo, mat(c)); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); g.add(o); return o; };
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const tube = (r, l, s = 12, r2 = r) => new THREE.CylinderGeometry(r2, r, l, s).rotateX(-Math.PI / 2); // r at the back, r2 at the front
const COL = { dark: 0x3a3f45, black: 0x0c0d0f, metal: 0x9a9c98, white: 0xc9ccca, tire: 0x1a1a19, olive: 0x59603a, band: 0xc8a43a, missile: 0x9aa1a7, grey: 0x666c73 };

// ---------- the painted skin: one picture holding the top, belly, side and fin views, 100 pixels to the metre
const PX = 100, W = 2048, H = 2048, TOP_C = 512, BOT = 1036, SIDE = 1556, SIDE_TOP = 1.72, FIN = 1864, FINPX = 84;
function paint() {
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const c = cv.getContext('2d');
  const bv = document.createElement('canvas'); bv.width = W; bv.height = H; const b = bv.getContext('2d');
  let s = 11; const R = () => (s = (s * 16807) % 2147483647) / 2147483647;
  c.fillStyle = '#676d75'; c.fillRect(0, 0, W, H); b.fillStyle = '#808080'; b.fillRect(0, 0, W, H);
  c.fillStyle = '#5f656c'; c.fillRect(0, BOT - 6, W, SIDE - BOT); // slightly darker below
  for (let i = 0; i < 900; i++) { const x = R() * W, y = R() * H, r = 15 + R() * 70, g = c.createRadialGradient(x, y, 0, x, y, r), d = R() < 0.5 ? '20,24,30' : '190,196,204'; g.addColorStop(0, `rgba(${d},.045)`); g.addColorStop(1, `rgba(${d},0)`); c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2); }
  // one stroke in colour (a light tape line beside a dark seam) and pressed into the bump map
  const line = (pts, o = {}) => {
    const run = (x, dx, st, w) => { x.strokeStyle = st; x.lineWidth = w; x.lineJoin = 'miter'; x.beginPath(); pts.forEach((p, i) => i ? x.lineTo(p[0] + dx, p[1] + dx) : x.moveTo(p[0] + dx, p[1] + dx)); if (o.close) x.closePath(); x.stroke(); };
    if (o.tape) run(c, 0, `rgba(176,174,160,${o.tape})`, o.tw || 5);
    run(c, 0, `rgba(30,34,40,${o.a ?? 0.5})`, o.w || 1.6); run(b, 0, '#4a4a4a', 2);
  };
  // a line with saw-tooth ends, like the edges of the real access panels
  const zig = (x0, y0, x1, y1, n, amp) => { const p = [], L = Math.hypot(x1 - x0, y1 - y0), nx = -(y1 - y0) / L, ny = (x1 - x0) / L; for (let i = 0; i <= n * 2; i++) { const k = i / (n * 2), a = i % 2 ? amp : 0; p.push([x0 + (x1 - x0) * k + nx * a, y0 + (y1 - y0) * k + ny * a]); } return p; };
  const T = (x, y) => [(x + 0.2) * PX, TOP_C + y * PX], Bt = (x, y) => [(x + 0.2) * PX, BOT + y * PX], S = (x, y) => [(x + 0.2) * PX, SIDE + (SIDE_TOP - y) * PX];
  for (const m of [-1, 1]) {
    const P = (...a) => a.map(([x, y]) => T(x, y * m));
    // wing: leading-edge flap, flaperon, tip and skin panels
    line(P([8.42, 2.35], [10.33, 4.95]), { tape: 0.35 }); line(P([11.32, 2.0], [10.86, 4.55], [11.6, 4.55]), { tape: 0.35, w: 2.4, a: 0.7 }); line(P([11.32, 2.0], [12.3, 2.0]), { w: 2.4, a: 0.7 });
    line(P([10.3, 4.7], [11.6, 4.7]), { tape: 0.3 }); line(P([8.9, 2.95], [11.2, 2.95])); line(P([9.7, 4.0], [11.0, 4.0])); line(P([9.2, 2.2], [9.2, 2.95], [9.9, 4.0])); line(P([10.4, 2.2], [10.4, 4.7]));
    for (const [x, y] of [[9.6, 2.5], [10.8, 3.4], [10.1, 3.5]]) { c.strokeStyle = 'rgba(30,34,40,.45)'; c.lineWidth = 1.4; c.beginPath(); c.arc(...T(x, y * m), 9, 0, 7); c.stroke(); }
    // tailplane edges and hinge
    line(P([13.35, 2.45], [14.0, 3.1], [15.05, 3.1], [15.45, 1.25]), { tape: 0.3 }); line(P([13.2, 1.5], [14.9, 1.5]));
    // shoulders: the intake edge band, doors, and gridded engine panels with saw-tooth ends
    line(P([4.55, 1.42], [4.85, 1.52], [7.0, 1.6]), { tape: 0.4 }); line(P([4.95, 1.05], [5.35, 1.35], [7.4, 1.4], [7.7, 1.2], [7.7, 0.85], [5.2, 0.8]), { close: 1, tape: 0.25 });
    c.fillStyle = 'rgba(70,58,48,.75)'; c.fillRect(...T(6.5, m > 0 ? 1.1 : -1.28), 48, 18);
    for (let i = 0; i < 4; i++) { const x = 9.05 + i * 0.62; line(P([x, 0.32], [x + 0.5, 0.32], [x + 0.5, 0.92], [x, 0.92]), { close: 1, tape: 0.5, tw: 6 }); line(P([x, 1.02], [x + 0.5, 1.02], [x + 0.5, 1.4], [x, 1.4]), { close: 1, tape: 0.4 }); }
    for (const x of [8.85, 11.6, 12.3]) line(zig(...T(x, 0), ...T(x, 1.45 * m), 7, 9), { tape: 0.45 });
    line(P([6.2, 0.42], [8.7, 0.42]), { tape: 0.35 }); line(P([6.2, 0.42], [6.35, 0.7], [7.9, 0.72], [8.1, 0.42]), { tape: 0.35 });
    line(P([12.5, 0.5], [13.6, 0.5])); line(P([12.9, 0], [12.9, 0.9])); line(P([13.4, 0], [13.4, 0.8]));
    line(P([4.75, 0], [5.0, 0.3], [5.35, 0.3], [5.6, 0]), { tape: 0.35 });
    line(P([1.28, 0], [1.34, 0.12], [1.28, 0.24], [1.34, 0.36], [1.28, 0.55]), { tape: 0.3 });
  }
  // refuelling marks on the spine
  { const q = [T(6.35, -0.36), T(6.35, 0.36), T(7.05, 0.2), T(7.05, -0.2)]; c.fillStyle = 'rgba(214,218,222,.85)'; c.beginPath(); q.forEach((p, i) => i ? c.lineTo(...p) : c.moveTo(...p)); c.fill();
    c.fillStyle = '#2c3036'; for (const y of [-0.16, 0, 0.16]) c.fillRect(T(6.45, y)[0], T(6.45, y)[1] - 4, 48, 8);
    c.fillStyle = 'rgba(214,218,222,.8)'; c.beginPath(); c.moveTo(...T(7.9, -0.17)); c.lineTo(...T(8.05, -0.05)); c.lineTo(...T(8.2, -0.17)); c.lineTo(...T(8.2, 0.17)); c.lineTo(...T(8.05, 0.05)); c.lineTo(...T(7.9, 0.17)); c.fill(); }
  // belly (one half, mirrored): bay doors, gear doors, wing panels
  { const P = (...a) => a.map(([x, y]) => Bt(x, y));
    line(P([6.15, 0.16], [11.3, 0.16], [11.5, 0.5], [11.3, 0.9], [6.15, 0.98]), { close: 1, tape: 0.35, w: 2.4, a: 0.75 }); line(P([6.15, 0.55], [11.4, 0.55]), { w: 2.4, a: 0.75 });
    line(P([2.7, 0.24], [4.4, 0.28]), { w: 2.2, a: 0.7 }); line(P([2.7, 0], [2.7, 0.24])); line(P([4.4, 0], [4.4, 0.28])); line(P([9.4, 1.25], [11.0, 1.3], [11.0, 2.3], [9.4, 2.1]), { close: 1, w: 2.2, a: 0.7 });
    line(P([8.42, 2.35], [10.33, 4.95]), { tape: 0.3 }); line(P([11.32, 2.0], [10.86, 4.55], [11.6, 4.55]), { w: 2.4, a: 0.7 }); line(P([9.2, 3.2], [11.1, 3.2])); line(zig(...Bt(12.2, 0), ...Bt(12.2, 1), 5, 8), { tape: 0.35 }); line(P([12.9, 0], [12.9, 0.9])); }
  // sides (mirrored left and right): radome joint, cockpit panels, intake chevron, weapon door
  { const P = (...a) => a.map(([x, y]) => S(x, y));
    line(P([1.28, 0.9], [1.28, 0.2], [1.2, -0.3]), { tape: 0.3 }); line(P([1.9, 0.75], [2.1, 0.45], [4.3, 0.55])); line(P([3.2, 0.3], [3.45, 0.05], [3.75, 0.3], [3.45, 0.55]), { close: 1, tape: 0.35 }); line(P([2.2, 0.25], [2.2, -0.3])); line(P([4.15, 0.4], [4.05, -0.3]));
    c.strokeStyle = 'rgba(178,190,200,.8)'; c.lineWidth = 9; c.lineJoin = 'miter'; c.beginPath(); c.moveTo(...S(4.95, 0.2)); c.lineTo(...S(5.4, -0.12)); c.lineTo(...S(4.98, -0.42)); c.stroke();
    line(P([6.1, 0.2], [6.4, 0.32], [7.4, 0.22], [7.7, -0.1], [7.4, -0.42], [6.2, -0.4]), { close: 1, tape: 0.35 }); line(P([5.85, 0.4], [5.85, -0.6])); line(P([8.1, 0.3], [8.1, -0.7])); for (let i = 0; i < 6; i++) { c.fillStyle = 'rgba(205,210,214,.7)'; c.fillRect(...S(5.95 + (i % 3) * 0.13, 0.02 - (i > 2 ? 0.14 : 0)), 4, 4); }
    line(zig(...S(12.1, 0.4), ...S(12.1, -0.6), 5, 8), { tape: 0.35 }); line(P([12.8, 0.4], [12.8, -0.6])); }
  // fins, two copies of the outline: rudder, tip and base panels
  for (const o of [0, 700]) { const P = (...a) => a.map(([x, h]) => [o + (x - 11.3) * PX, FIN + (2.15 - h) * FINPX]);
    line(P([13.45, 0], [14.55, 1.75], [15.05, 1.75]), { tape: 0.3, w: 2.4, a: 0.7 }); line(P([13.4, 1.75], [15.0, 1.75])); line(P([11.9, 0.22], [13.6, 0.22])); line(P([12.7, 0.55], [14.0, 2.05]), { tape: 0.35 }); }
  const tex = x => { const t = new THREE.CanvasTexture(x); t.anisotropy = 8; return t; }, map = tex(cv); map.colorSpace = THREE.SRGBColorSpace;
  return { map, bump: tex(bv) };
}
// markings that differ by side: an emblem and a tail code
export function markTex(team, code = team === 'A' ? '03-35' : '07-41') {
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 256; const c = cv.getContext('2d'); c.fillStyle = c.strokeStyle = '#c3cbd2'; c.textAlign = 'center';
  c.lineWidth = 7; c.beginPath(); c.arc(64, 64, 38, 0, 7); c.stroke(); c.fillRect(2, 52, 20, 24); c.fillRect(106, 52, 20, 24);
  c.beginPath(); if (team === 'A') for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 13 : 32; c.lineTo(64 + Math.cos(a) * r, 64 + Math.sin(a) * r); } else { c.moveTo(64, 34); c.lineTo(92, 64); c.lineTo(64, 94); c.lineTo(36, 64); } c.fill();
  c.font = '700 74px "Barlow Condensed",Arial Narrow,sans-serif'; c.fillText(team === 'A' ? 'CS' : 'IF', 192, 74); c.font = '600 44px "Barlow Condensed",Arial Narrow,sans-serif'; c.fillText(code, 192, 118);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
let MT = null;
function materials() {
  if (MT) return MT;
  const e = document.createElement('canvas'); e.width = 256; e.height = 128; const x = e.getContext('2d'), g = x.createLinearGradient(0, 0, 0, 128);
  g.addColorStop(0, '#7f9dba'); g.addColorStop(0.42, '#dbe4ea'); g.addColorStop(0.5, '#fff6e6'); g.addColorStop(0.54, '#8b8468'); g.addColorStop(1, '#4b4a38'); x.fillStyle = g; x.fillRect(0, 0, 256, 128);
  const env = new THREE.CanvasTexture(e); env.colorSpace = THREE.SRGBColorSpace; env.mapping = THREE.EquirectangularReflectionMapping;
  const p = paint();
  MT = {
    skin: new THREE.MeshStandardMaterial({ map: p.map, bumpMap: p.bump, bumpScale: 1, roughness: 0.6, metalness: 0.25, envMap: env, envMapIntensity: 0.45 }),
    solid: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.35, envMap: env, envMapIntensity: 0.55, side: THREE.DoubleSide }),
    glass: new THREE.MeshStandardMaterial({ color: 0x8a6a3c, roughness: 0.04, metalness: 0.55, envMap: env, envMapIntensity: 1.1, transparent: true, opacity: 0.42, depthWrite: false }),
    mark: {}, env,
  };
  for (const t of Object.keys(TEAMS)) MT.mark[t] = new THREE.MeshStandardMaterial({ map: markTex(t), transparent: true, opacity: 0.8, roughness: 0.6, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 });
  return MT;
}

// ---------- surfaces
// smooth, overshoot-free interpolation of a table of numbers; column 0 is the position
function table(rows) {
  const n = rows.length, k = rows[0].length, tan = rows.map((_, i) => rows[0].map((_, c) => {
    const d = j => (rows[j + 1][c] - rows[j][c]) / (rows[j + 1][0] - rows[j][0]);
    if (i === 0) return d(0); if (i === n - 1) return d(n - 2); const a = d(i - 1), b = d(i); return a * b <= 0 ? 0 : 2 * a * b / (a + b); }));
  return x => { let i = 0; while (i < n - 2 && x > rows[i + 1][0]) i++; const A = rows[i], B = rows[i + 1], h = B[0] - A[0], t = Math.max(0, Math.min(1, (x - A[0]) / h)), t2 = t * t, t3 = t2 * t, o = [];
    for (let c = 0; c < k; c++) o.push((2 * t3 - 3 * t2 + 1) * A[c] + (t3 - 2 * t2 + t) * h * tan[i][c] + (3 * t2 - 2 * t3) * B[c] + (t3 - t2) * h * tan[i + 1][c]); return o; };
}
const steps = (a, b, d) => { const n = Math.max(1, Math.round((b - a) / d)); return Array.from({ length: n + 1 }, (_, i) => a + (b - a) * i / n); };
// a sheet through rows of points, turned so it faces `out`; `flat` keeps the facets
function sheet(rows, out, flat = false) {
  const w = rows[0].length, pos = rows.flat(2), idx = [];
  for (let r = 0; r < rows.length - 1; r++) for (let i = 0; i < w - 1; i++) { const a = r * w + i, b = a + 1, c = a + w, d = c + 1; idx.push(a, b, c, b, d, c); }
  let g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  let s = 0; const n = g.attributes.normal; for (let i = 0; i < n.count; i++) s += n.getX(i) * out[0] + n.getY(i) * out[1] + n.getZ(i) * out[2];
  if (s < 0) { for (let i = 0; i < idx.length; i += 3) [idx[i], idx[i + 1]] = [idx[i + 1], idx[i]]; g.setIndex(idx); g.computeVertexNormals(); }
  if (flat) { g = g.toNonIndexed(); g.computeVertexNormals(); }
  return g;
}
// paint coordinates by looking straight down, up, or from the side (`o`: where on the sheet a fin is, or, for a side, how
// far back the markings go, so none show inside the intakes)
function uv(g, view, o = 0) {
  const p = g.attributes.position, a = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const X = p.getX(i), Y = p.getY(i), x0 = p.getZ(i) + 8, x = view === 'side' && o ? Math.min(x0, o) : x0; let u = (x + 0.2) * PX, v = view === 'top' ? TOP_C + X * PX : view === 'bot' ? BOT + Math.abs(X) * PX : SIDE + (SIDE_TOP - Y) * PX;
    if (view === 'fin') { u = o + (x - 11.3) * PX; v = FIN + (2.15 - X) * FINPX; } // fins are painted while still lying flat
    a[i * 2] = u / W; a[i * 2 + 1] = 1 - v / H;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(a, 2)); return g.index ? g.toNonIndexed() : g;
}
const cubic = (a, b, c, d, n) => Array.from({ length: n + 1 }, (_, i) => { const t = i / n, s = 1 - t; return [0, 1].map(k => s * s * s * a[k] + 3 * s * s * t * b[k] + 3 * s * t * t * c[k] + t * t * t * d[k]); });
const quad = (a, b, c, n) => Array.from({ length: n + 1 }, (_, i) => { const t = i / n, s = 1 - t; return [0, 1].map(k => s * s * a[k] + 2 * s * t * b[k] + t * t * c[k]); });
const mirror = half => [...half.slice(1).reverse().map(([x, ...r]) => [-x, ...r]), ...half]; // centre-first half -> full width

// a wing-like surface from sections { s: distance out, h: height, le, te: edges, t: thickness }, sharp at both edges
function foil(secs, view, sgn = 1, o = 0) {
  const N = 8, face = k => secs.map(q => Array.from({ length: N + 1 }, (_, i) => { const c = (i / N) ** 1.35; return [q.s * sgn, q.h + k * q.t / 2 * Math.sin(Math.PI * c ** 0.72), Z(q.le + (q.te - q.le) * c)]; }));
  const top = face(1), bot = face(-1), L = secs.length - 1;
  return [uv(sheet(top, [0, 1, 0]), view === 'fin' ? 'fin' : 'top', o), uv(sheet(bot, [0, -1, 0]), view === 'fin' ? 'fin' : 'bot', o), uv(sheet([top[L], bot[L]], [sgn, 0, 0]), view === 'fin' ? 'fin' : 'top', o)];
}

//               x    top  | upper curve controls | chine      | side control | lower edge
const FRONT = [[0.0, 0.32, 0.01, 0.02, 0.31, 0.02, 0.30, 0.02, 0.29, 0.01, 0.28], [0.25, 0.44, 0.08, 0.15, 0.41, 0.17, 0.30, 0.15, 0.19, 0.06, 0.16], [0.6, 0.60, 0.17, 0.29, 0.52, 0.32, 0.30, 0.29, 0.09, 0.12, 0.02],
  [1.2, 0.80, 0.28, 0.46, 0.68, 0.50, 0.31, 0.48, -0.03, 0.20, -0.17], [1.8, 0.93, 0.42, 0.54, 0.77, 0.58, 0.33, 0.57, -0.10, 0.26, -0.27], [3.0, 0.97, 0.62, 0.64, 0.77, 0.71, 0.36, 0.68, -0.12, 0.36, -0.38],
  [4.6, 1.00, 0.68, 0.72, 0.82, 0.97, 0.38, 0.86, -0.02, 0.60, -0.45], [6.3, 0.95, 0.60, 0.70, 0.70, 0.80, 0.30, 0.75, -0.05, 0.60, -0.45]];
//               x    top  | upper curve      | shoulder   | chine      | lower edge   | belly
const MAIN = [[4.6, 1.56, 0.62, 0.50, 0.75, 0.97, 0.39, 1.50, 0.42, 1.18, -0.50, -0.44], [5.2, 1.56, 0.62, 0.55, 0.85, 1.05, 0.56, 1.62, 0.41, 1.26, -0.58, -0.55], [6.0, 1.53, 0.62, 0.65, 0.85, 1.15, 0.62, 1.68, 0.39, 1.32, -0.66, -0.66],
  [7.0, 1.46, 0.65, 0.75, 0.80, 1.25, 0.62, 1.74, 0.36, 1.36, -0.70, -0.72], [8.5, 1.36, 0.70, 0.85, 0.75, 1.30, 0.60, 1.78, 0.33, 1.38, -0.72, -0.75], [10.3, 1.27, 0.75, 0.85, 0.70, 1.30, 0.58, 1.78, 0.32, 1.30, -0.70, -0.74],
  [11.7, 1.20, 0.72, 0.85, 0.68, 1.25, 0.56, 1.74, 0.32, 1.10, -0.60, -0.66], [12.6, 1.08, 0.66, 0.80, 0.62, 1.05, 0.50, 1.45, 0.32, 0.85, -0.46, -0.54], [13.3, 0.95, 0.52, 0.72, 0.60, 0.80, 0.42, 1.00, 0.30, 0.66, -0.38, -0.47], [13.75, 0.87, 0.40, 0.67, 0.56, 0.68, 0.30, 0.71, 0.24, 0.50, -0.30, -0.44]];
//                 x    half width, top, foot
const CANOPY = [[1.70, 0.04, 0.93, 0.88], [1.95, 0.25, 1.09, 0.87], [2.3, 0.41, 1.29, 0.85], [2.8, 0.51, 1.51, 0.83], [3.3, 0.55, 1.64, 0.82], [3.9, 0.565, 1.65, 0.82], [4.62, 0.57, 1.57, 0.82]];
const WING = [[1.45, 0.34, 6.55, 12.4, 0.30], [1.74, 0.335, 7.0, 12.3, 0.29], [2.25, 0.325, 7.97, 12.19, 0.24], [3.6, 0.295, 8.96, 11.88, 0.16], [5.0, 0.265, 9.98, 11.57, 0.08]].map(([s, h, le, te, t]) => ({ s, h, le, te, t }));
const TAIL = [[0.95, 0.3, 12.35, 15.68, 0.16], [2.15, 0.29, 12.85, 15.45, 0.12], [3.24, 0.28, 13.8, 15.2, 0.05]].map(([s, h, le, te, t]) => ({ s, h, le, te, t }));
const FINS = [[0, 0, 11.5, 14.05, 0.2], [1.1, 0, 12.72, 14.6, 0.13], [2.12, 0, 13.85, 15.1, 0.05]].map(([s, h, le, te, t]) => ({ s, h, le, te, t }));
const CANT = 0.38; // the fins lean out

function buildHull() {
  const skin = [], g = new THREE.Group(), m4 = new THREE.Matrix4();
  // nose and cockpit section, carried on inside as the inner wall of the intakes
  const F = table(FRONT), up = [], sd = [[], []], bl = [];
  for (const x of [0, 0.1, 0.25, 0.42, ...steps(0.6, 3.9, 0.3), ...steps(4.05, 6.3, 0.15)]) {
    const [, yt, ax, bx, by, wc, yc, cx, cy, ex, ey] = F(x), z = Z(x), P = ([X, Y]) => [X, Y, z];
    up.push(mirror(cubic([0, yt], [ax, yt], [bx, by], [wc, yc], 9)).map(P));
    const bulge = 0.2 * Math.exp(-(((x - 5.0) / 0.62) ** 2)); // swells ahead of the intakes, turning slow air away
    const side = quad([wc, yc], [cx, cy], [ex, ey], 8).map(([X, Y], i) => { const k = bulge * Math.sin(Math.PI * i / 8) ** 1.3; return [X + k * 0.9, Y - k * 0.4]; }); sd[0].push(side.map(P)); sd[1].push(side.map(([X, Y]) => [-X, Y, z]));
    bl.push(mirror(quad([0, ey - 0.03], [ex * 0.5, ey - 0.03], [ex, ey], 3)).map(P));
  }
  skin.push(uv(sheet(up, [0, 1, 0]), 'top'), uv(sheet(sd[0], [1, 0, 0]), 'side', 4.5), uv(sheet(sd[1], [-1, 0, 0]), 'side', 4.5), uv(sheet(bl, [0, -1, 0]), 'bot'));
  // main body: starts at the intake lips, which are swept: forward at the outer corner, back at the notch and the bottom
  const M = table(MAIN), mu = [], ms = [[], []], mb = [], lip = [], k = x => Math.max(0, 1 - (x - 4.6) / 1.4) ** 2;
  let face = null;
  for (const x of [4.6, 4.68, 4.8, 5.0, ...steps(5.2, 13.75, 0.32)]) {
    const [, yt, ax, bx, by, qx, qy, cx, cy, ex, ey, yb] = M(x), K = k(x), at = (X, Y, sh) => [X, Y, Z(x + sh * K)];
    const inner = cubic([0, yt], [ax, yt], [bx, by], [qx, qy], 9), out = quad([qx, qy], [(qx + cx) / 2, (qy + cy) / 2 + 0.05], [cx, cy], 4);
    const half = [...inner.map(([X, Y], i) => at(X, Y, 0.12 * (i / 9) ** 2)), ...out.slice(1).map(([X, Y], i) => at(X, Y, 0.12 - 0.39 * (i + 1) / 4))];
    mu.push(mirror(half));
    const side = quad([cx, cy], [cx + (ex - cx) * 0.42, (cy + ey) / 2], [ex, ey], 4).map(([X, Y], i) => at(X, Y, -0.27 + 0.52 * i / 4)); ms[0].push(side); ms[1].push(side.map(([X, Y, z]) => [-X, Y, z]));
    const belly = quad([0, yb], [ex * 0.6, yb - 0.02], [ex, ey], 5).map(([X, Y], i) => at(X, Y, 0.25)); mb.push(mirror(belly));
    if (!face) { face = inner; lip.push(...half.slice(9), ...side.slice(1), ...belly.slice(2, 5).reverse()); }
  }
  skin.push(uv(sheet(mu, [0, 1, 0]), 'top'), uv(sheet(ms[0], [1, 0, 0]), 'side'), uv(sheet(ms[1], [-1, 0, 0]), 'side'), uv(sheet(mb, [0, -1, 0]), 'bot'));
  // the bulkhead behind the seat
  { const s = new THREE.Shape(mirror(face).map(([X, Y]) => new THREE.Vector2(X * 0.985, Y - 0.012))); add(g, new THREE.ShapeGeometry(s), 0x24272b, 0, 0, Z(4.6)); }
  // intake ducts: a pale lip rolling into a dark throat
  for (const s of [-1, 1]) {
    const cx = lip.reduce((a, p) => a + p[0], 0) / lip.length, cy = lip.reduce((a, p) => a + p[1], 0) / lip.length;
    const ring = (q, dz) => lip.map(([X, Y, z]) => [s * (cx + (X - cx) * q), cy + (Y - cy) * q, z + dz]);
    skin.push(uv(sheet([ring(1, 0), ring(0.95, -0.012), ring(0.915, 0.03)], [0, 0, -1]), 'side'));
    add(g, sheet([ring(0.915, 0.03), ring(0.9, 0.3)], [0, 0, -1]), 0x33383e); add(g, sheet([ring(0.9, 0.3), ring(0.8, 1.1)], [0, 0, -1]), 0x15171a);
    add(g, sheet([ring(0.8, 1.05), ring(0.01, 1.1)], [0, 0, -1]), 0x050506);
  }
  // weapon bays: the stepped boxes under the belly
  const BAY = table([[5.68, 0.62, 0.30, -0.60], [6.05, 0.98, 0.14, -0.93], [7.2, 1.08, 0.12, -1.02], [10.0, 1.05, 0.12, -1.0], [11.4, 0.86, 0.14, -0.80], [12.2, 0.66, 0.2, -0.56]]);
  for (const s of [-1, 1]) { const r = [5.68, 6.05, ...steps(6.4, 12.2, 0.6)].map(x => { const [, o, i, b] = BAY(x), z = Z(x); return [[i, -0.4], [i + 0.03, b + 0.05], [i + 0.09, b], [o - 0.2, b], [o - 0.06, b + 0.1], [o + 0.06, -0.4]].map(([X, Y]) => [s * X, Y, z]); }); skin.push(uv(sheet(r, [0, -1, 0], true), 'bot')); }
  // wings, tailplanes on their booms, and fins
  for (const s of [-1, 1]) {
    skin.push(...foil(WING, 'top', s), ...foil(TAIL, 'top', s));
    const BOOM = table([[11.4, 1.6, 0.9, 0.42, -0.2], [12.6, 1.52, 0.72, 0.46, -0.16], [13.8, 1.32, 0.7, 0.42, 0.06], [14.9, 1.08, 0.86, 0.33, 0.26]]);
    const br = steps(11.4, 14.9, 0.35).map(x => { const [, o, i, t, b] = BOOM(x), z = Z(x); return [[i, b], [i, t - 0.03], [i + 0.06, t], [o - 0.12, t], [o, t - 0.1], [o - 0.1, b]].map(([X, Y]) => [s * X, Y, z]); });
    skin.push(uv(sheet(br, [0, 1, 0], true), 'top'), uv(sheet(br.map(r => [r[5], r[0]]), [0, -1, 0], true), 'bot'));
    for (const f of foil(FINS, 'fin', 1, s < 0 ? 0 : 700)) skin.push(f.applyMatrix4(m4.makeRotationZ(Math.PI / 2 - s * CANT)).translate(s * 1.3, 0.42, 0));
    // fairing at the foot of each fin
    skin.push(uv(new THREE.SphereGeometry(1, 14, 10).scale(0.13, 0.09, 1.4).translate(s * 1.31, 0.44, Z(12.75)), 'top'));
  }
  // gun fairing on the left shoulder, a door blister on the right
  skin.push(uv(new THREE.SphereGeometry(1, 18, 12).scale(0.2, 0.15, 1.25).translate(-1.2, 0.62, Z(6.35)), 'top'), uv(new THREE.SphereGeometry(1, 14, 10).scale(0.13, 0.08, 0.6).translate(1.22, 0.62, Z(6.2)), 'top'));
  add(g, tube(0.05, 0.04), COL.black, -1.2, 0.655, Z(5.27)); add(g, box(0.09, 0.03, 0.3), 0x1c1e21, -1.2, 0.72, Z(5.55));
  // sensor window under the nose, probes, aerials, formation-light strips
  { const e = add(g, new THREE.OctahedronGeometry(0.2, 0), 0x6a4a1e, 0, -0.15, Z(1.32)); e.scale.set(0.95, 0.55, 1.35); }
  for (const s of [-1, 1]) add(g, tube(0.012, 0.28, 6), COL.metal, s * 0.36, 0.02, Z(1.05), 0, s * 0.3);
  add(g, box(0.02, 0.12, 0.22), COL.dark, 0, -0.5, Z(5.25)); add(g, tube(0.055, 0.03, 14), 0x23262a, 0, 1.545, Z(5.85), Math.PI / 2);
  // pylons: swept blades under the wings, a sway-brace shoe at the bottom
  for (const x of STATIONS) {
    const s = new THREE.Shape([[-0.75, 0.3], [0.8, 0.3], [0.62, -0.13], [-0.35, -0.13]].map(p => new THREE.Vector2(...p)));
    add(g, new THREE.ExtrudeGeometry(s, { depth: 0.05, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.03, bevelSegments: 1 }).translate(0, 0, -0.025).rotateY(-Math.PI / 2), COL.grey, x, 0, stZ(x)); add(g, box(0.13, 0.05, 0.8), COL.dark, x, -0.14, stZ(x) + 0.08);
  }
  // engine nozzle: fifteen overlapping petals with toothed ends, liner, flameholder
  const NC = 0.2, NP = 15;
  for (let i = 0; i < NP; i++) {
    const a0 = i / NP * Math.PI * 2, a1 = (i + 0.94) / NP * Math.PI * 2, am = (a0 + a1) / 2, r = (rad, a, x) => [Math.cos(a) * rad, NC + Math.sin(a) * rad, Z(x)];
    const row = (rad, x, tip = 0) => [r(rad, a0, x), r(rad + 0.012, am, x + tip), r(rad, a1, x)];
    const o = [Math.cos(am), Math.sin(am), 0]; add(g, sheet([row(0.665, 13.5), row(0.655, 13.72)], o, true), 0x4a4d50); add(g, sheet([row(0.66, 13.72), row(0.61, 14.0), row(0.51, 14.2, 0.09)], o, true), i % 2 ? 0x5a5249 : 0x4c4640);
    add(g, sheet([row(0.5, 14.2, 0.09), row(0.56, 13.95), row(0.5, 13.4)], o.map(v => -v), true), i % 2 ? 0x2b2826 : 0x211f1e);
  }
  add(g, new THREE.CircleGeometry(0.56, 24), 0x0a0a0b, 0, NC, Z(13.3)); for (const r of [0.2, 0.36]) add(g, new THREE.TorusGeometry(r, 0.02, 6, 24), 0x3a2f28, 0, NC, Z(13.36)); add(g, new THREE.ConeGeometry(0.13, 0.3, 14).rotateX(Math.PI / 2), 0x3a3531, 0, NC, Z(13.45));
  // cockpit: tub, coaming with the wide display, ejection seat, canopy frames
  add(g, box(0.62, 0.17, 0.3), 0x17191b, 0, 1.06, Z(2.55), 0.35); add(g, box(0.5, 0.14, 0.02), 0x1f4a44, 0, 1.07, Z(2.73), 0.35);
  add(g, box(0.4, 0.62, 0.12), 0x24261f, 0, 1.22, Z(3.95), 0.25); add(g, box(0.27, 0.17, 0.14), 0x2f322a, 0, 1.46, Z(4.04), 0.25); add(g, box(0.42, 0.09, 0.5), 0x24261f, 0, 1.01, Z(3.65));
  const CN = table(CANOPY), arch = (x, q = 1, n = 16) => { const [, w, t, f] = CN(x); return Array.from({ length: n + 1 }, (_, i) => { const a = Math.PI * i / n, c = Math.cos(a), s = Math.sin(a); return [Math.sign(c) * Math.abs(c) ** 0.86 * w * q, f + (t - f) * s ** 0.92 * (0.5 + q / 2) + (q - 1) * 0.2, Z(x)]; }); };
  for (const [x0, x1] of [[2.78, 2.85], [4.5, 4.66]]) add(g, sheet([arch(x0, 1.012), arch(x1, 1.012)], [0, 1, 0]), COL.dark);
  for (const s of [-1, 1]) add(g, sheet(steps(1.7, 4.62, 0.2).map(x => { const [, w] = CN(x); const y = 0.945 + (x - 1.7) * 0.004; return [[s * (w + 0.035), y - 0.075, Z(x)], [s * (w + 0.012), y, Z(x)], [s * Math.max(0, w - 0.03), y + 0.012, Z(x)]]; }), [s, 1, 0]), COL.grey);
  add(g, sheet(steps(1.95, 4.6, 0.2).map(x => { const w = CN(x)[1] - 0.035; return [-1, -0.92, 0.92, 1].map(q => [q * w, Math.abs(q) < 1 ? 0.985 : 0.95, Z(x)]); }), [0, 1, 0]), 0x1d2023); // floor and side consoles, cut to the canopy's outline
  for (const s of [-1, 1]) add(g, box(0.13, 0.1, 1.2), 0x26292c, s * 0.38, 1.0, Z(3.4));
  const glass = sheet([1.7, 1.8, ...steps(1.95, 4.6, 0.2)].map(x => arch(x)), [0, 1, 0]);
  return { skin: mergeGeometries(skin.map(q => { for (const n of Object.keys(q.attributes)) if (!['position', 'normal', 'uv'].includes(n)) q.deleteAttribute(n); return q; })), solid: g, glass };
}
// each side's emblem, tail code and coloured tips
function buildMarks(team, g) {
  const c = TEAMS[team].color, dec = [], m4 = new THREE.Matrix4();
  const decal = (w, h, u0, v0, u1, v1) => { const p = new THREE.PlaneGeometry(w, h), t = p.attributes.uv; for (let i = 0; i < 4; i++) t.setXY(i, t.getX(i) ? u1 : u0, 1 - (t.getY(i) ? v0 : v1)); return p.toNonIndexed(); };
  for (const s of [-1, 1]) {
    const cant = q => q.applyMatrix4(m4.makeRotationZ(-s * CANT)).translate(s * 1.3, 0.42, 0);
    dec.push(cant(decal(0.95, 0.95 * 0.95, 0.51, 0.02, 0.99, 0.49).rotateY(s * Math.PI / 2).translate(s * 0.1, 1.0, Z(13.45))));
    add(g, cant(new THREE.ExtrudeGeometry(new THREE.Shape([[13.42, 1.86], [13.86, 2.13], [15.11, 2.13], [15.0, 1.86]].map(([x, y]) => new THREE.Vector2(Z(x) + (y < 2 ? 0.16 : 0), y))), { depth: 0.09, bevelEnabled: false }).translate(0, 0, -0.045).rotateY(-Math.PI / 2)), c);
    add(g, box(0.03, 0.05, 0.2), s < 0 ? 0xff2a1c : 0x1cff5a, s * 5.0, 0.265, Z(10.25)); // red left, green right
    dec.push(decal(0.9, 0.9, 0, 0, 0.5, 0.5).rotateY(s * Math.PI / 2).applyMatrix4(m4.makeRotationZ(s * 0.03)).scale(1, 0.62, 0.62).translate(s * 0.735, 0.13, Z(2.45)));
  }
  dec.push(decal(1.1, 1.1, 0, 0, 0.5, 0.5).rotateX(-Math.PI / 2).translate(-3.75, 0.385, Z(10.35)));
  return mergeGeometries(dec);
}
function buildCrew() {
  const g = new THREE.Group(), z = 3.62;
  add(g, box(0.42, 0.34, 0.24), 0x4b5138, 0, 1.13, Z(z + 0.08), 0.15); add(g, box(0.3, 0.26, 0.08), 0x34382a, 0, 1.13, Z(z - 0.07), 0.15);
  add(g, new THREE.SphereGeometry(0.145, 18, 14), 0x8d9399, 0, 1.435, Z(z)).scale.set(0.95, 1, 1.12); add(g, new THREE.SphereGeometry(0.135, 16, 10), 0x15181c, 0, 1.44, Z(z - 0.055)).scale.set(0.95, 0.72, 1); add(g, box(0.1, 0.1, 0.1), 0x22241f, 0, 1.34, Z(z - 0.13));
  for (const s of [-1, 1]) { add(g, box(0.1, 0.1, 0.42), 0x4b5138, s * 0.25, 1.1, Z(z - 0.14), 0.25, s * 0.12); add(g, box(0.08, 0.07, 0.1), 0x2a2c26, s * 0.23, 1.03, Z(z - 0.38)); }
  return g;
}
function buildGear() {
  const g = new THREE.Group(), rod = (a, b, r, c = COL.white) => { const A = new THREE.Vector3(...a), d = new THREE.Vector3(...b).sub(A), o = add(g, new THREE.CylinderGeometry(r, r, d.length(), 10), c); o.position.copy(A).addScaledVector(d, 0.5); o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()); return o; };
  const wheel = (x, z, r, w, out) => {
    const y = -GEAR_H + r, p = [[r * 0.55, -w / 2], [r * 0.9, -w / 2], [r * 0.985, -w * 0.36], [r, -w * 0.18], [r, w * 0.18], [r * 0.985, w * 0.36], [r * 0.9, w / 2], [r * 0.55, w / 2]].map(q => new THREE.Vector2(...q));
    add(g, new THREE.LatheGeometry(p, 28).rotateZ(Math.PI / 2), COL.tire, x, y, z);
    for (const q of [-0.12, 0.12]) add(g, new THREE.TorusGeometry(r * 1.0, 0.006, 4, 28).rotateY(Math.PI / 2), 0x0c0c0c, x + q * w, y, z);
    for (const s of [-1, 1]) { add(g, new THREE.CylinderGeometry(r * 0.56, r * 0.56, 0.02, 20).rotateZ(Math.PI / 2), COL.metal, x + s * w * 0.4, y, z); add(g, new THREE.CylinderGeometry(r * 0.2, r * 0.24, 0.06, 12).rotateZ(-s * Math.PI / 2), 0x6f726f, x + s * w * 0.45, y, z); for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; add(g, new THREE.CylinderGeometry(r * 0.075, r * 0.075, 0.012, 8).rotateZ(Math.PI / 2), 0x2a2c2c, x + s * (w * 0.4 + 0.012), y + Math.cos(a) * r * 0.39, z + Math.sin(a) * r * 0.39); } }
  };
  // a curved door hanging beside its bay
  const door = (x, y, z, h, l, lean, s) => { const r = [0, 0.33, 0.66, 1].map(t => [[x + s * (lean * t - 0.09 * Math.sin(t * Math.PI)), y - h * t, z - l / 2 + t * 0.1], [x + s * (lean * t - 0.09 * Math.sin(t * Math.PI)), y - h * t, z + l / 2 - t * 0.1]]); add(g, sheet(r, [s, 0, 0]), COL.grey); add(g, sheet(r.map(q => q.map(([X, Y, Zz]) => [X - s * 0.025, Y, Zz])), [-s, 0, 0]), COL.white); };
  const nz = Z(3.94), ny = -GEAR_H + 0.3; wheel(0, nz, 0.3, 0.2);
  rod([0, -0.35, nz - 0.05], [0, -1.12, nz], 0.065); rod([0, -1.1, nz], [0, -1.3, nz], 0.04, COL.metal); rod([0.15, -1.27, nz], [-0.15, -1.27, nz], 0.035); for (const s of [-1, 1]) rod([s * 0.14, -1.27, nz], [s * 0.14, ny, nz], 0.028);
  rod([0, -0.98, nz - 0.03], [0, -0.42, nz - 0.75], 0.035); rod([0, -0.75, nz + 0.07], [0, -0.95, nz + 0.22], 0.02); rod([0, -0.95, nz + 0.22], [0, -1.22, nz + 0.06], 0.02); add(g, box(0.16, 0.1, 0.06), 0xe8eadf, 0, -0.85, nz - 0.1);
  for (const s of [-1, 1]) door(s * 0.3, -0.37, Z(3.6), 0.42, 1.5, 0.12, s);
  for (const s of [-1, 1]) {
    const z = Z(10.06), y = -GEAR_H + 0.43; wheel(s * 1.95, z, 0.43, 0.3);
    rod([s * 1.45, 0.05, z - 0.12], [s * 1.68, -1.05, z], 0.085); rod([s * 1.68, -1.05, z], [s * 1.71, y - 0.02, z], 0.06, COL.metal); rod([s * 1.68, y, z], [s * 1.95, y, z], 0.06, COL.metal);
    rod([s * 1.62, -0.7, z], [s * 1.2, -0.4, z - 0.1], 0.04); rod([s * 1.6, -0.62, z], [s * 1.45, -0.05, z - 0.95], 0.045); rod([s * 1.66, -0.85, z + 0.09], [s * 1.68, -1.05, z + 0.26], 0.022); rod([s * 1.68, -1.05, z + 0.26], [s * 1.7, -1.33, z + 0.08], 0.022); rod([s * 1.55, -0.3, z + 0.06], [s * 1.7, -1.3, z + 0.08], 0.012, COL.black);
    door(s * 1.98, 0.16, z - 0.1, 0.5, 1.1, 0.06, s); door(s * 1.12, -0.6, z - 0.1, 0.6, 1.5, 0.16, s);
  }
  return g;
}

// ---------- weapons
const lathe = (pts, s = 14) => new THREE.LatheGeometry(pts.map(([r, z]) => new THREE.Vector2(r, z)), s).rotateX(Math.PI / 2); // [radius, z]
function blades(g, c, n, turn, r0, r1, a0, a1, b0, b1, t = 0.014) { // root from a0 to a1, tip from b0 to b1 along z
  for (let i = 0; i < n; i++) add(g, new THREE.ExtrudeGeometry(new THREE.Shape([[a0, r0], [a1, r0], [b1, r1], [b0, r1]].map(p => new THREE.Vector2(...p))), { depth: t, bevelEnabled: false }).translate(0, 0, -t / 2).rotateY(-Math.PI / 2), c, 0, 0, 0, 0, 0, turn + i * Math.PI * 2 / n);
}
function aim() {
  const g = new THREE.Group();
  add(g, lathe([[0.002, -1.83], [0.035, -1.7], [0.065, -1.52], [0.084, -1.3], [0.089, -1.15]]), 0xc9ccc8); add(g, lathe([[0.089, -1.15], [0.089, 1.78], [0.078, 1.83], [0.06, 1.83], [0.05, 1.7]]), COL.missile);
  for (const [z, c] of [[-0.75, COL.band], [0.35, 0x7a4a2a]]) add(g, tube(0.0905, 0.05, 14), c, 0, 0, z); for (const z of [-1.15, -0.25, 0.9, 1.45]) add(g, tube(0.0903, 0.012, 14), 0x4c5257, 0, 0, z);
  blades(g, 0x868d93, 4, Math.PI / 4, 0.085, 0.265, -0.42, 0.12, 0.05, 0.12); blades(g, 0x868d93, 4, Math.PI / 4, 0.085, 0.31, 1.32, 1.72, 1.52, 1.72); return g;
}
function gbu() {
  const g = new THREE.Group();
  add(g, lathe([[0.03, -1.32], [0.075, -1.2], [0.115, -0.95], [0.134, -0.65], [0.1365, -0.35], [0.1365, 0.35], [0.12, 0.7], [0.1, 0.9]], 18), COL.olive); add(g, lathe([[0.1, 0.88], [0.115, 0.95], [0.115, 1.5], [0.08, 1.55], [0.002, 1.55]], 16), 0x5b6065);
  add(g, tube(0.1385, 0.06, 18), COL.band, 0, 0, -0.56); add(g, lathe([[0.002, -1.86], [0.03, -1.85], [0.036, -1.78], [0.036, -1.7], [0.062, -1.66], [0.066, -1.3]], 14), 0x4d5338); add(g, new THREE.TorusGeometry(0.052, 0.012, 6, 16), 0x3a3f2c, 0, 0, -1.78); add(g, tube(0.02, 0.01, 10), 0x7a4a20, 0, 0, -1.865);
  for (const z of [-0.25, 0.1]) add(g, box(0.03, 0.05, 0.05), COL.dark, 0, 0.15, z);
  blades(g, 0x6b7043, 4, Math.PI / 4, 0.05, 0.21, -1.52, -1.32, -1.42, -1.32); blades(g, 0x6d7378, 4, Math.PI / 4, 0.1, 0.36, 0.95, 1.5, 1.25, 1.5, 0.018); return g;
}
// the shape tools, shared with the A-10 (a10model.js)
export const KIT = { table, sheet, steps, add, box, tube, lathe, blades, mirror, cubic, quad, mat, COL, materials, GEAR_H };
const STORE = {};
export function storeMesh(k) { STORE[k] ||= bakeTree(k === 'aim' ? aim() : gbu(), materials().solid); return STORE[k].clone(); }

// ---------- put together; the shapes are shared by every jet
let HULL = null, GEAR = null, CREW = null; const SIDE_PARTS = {};
// a few points where the hull's surfaces meet come out with no direction to face; the lighting then breaks on that
// pixel, and the glow round bright things spreads it into a black blot (looking towards the sun)
function fixNormals(g) { const n = g?.attributes?.normal; if (!n) return; for (let i = 0; i < n.count; i++) if (!(Math.hypot(n.getX(i), n.getY(i), n.getZ(i)) > 1e-6)) n.setXYZ(i, 0, 1, 0); }
export function makeJet(team) {
  const M = materials(), root = new THREE.Group(); root.rotation.order = 'YXZ';
  if (!HULL) { HULL = buildHull(); GEAR = bakeTree(buildGear(), M.solid); CREW = bakeTree(buildCrew(), M.solid); for (const g of [HULL.skin, HULL.glass]) fixNormals(g); }
  const part = SIDE_PARTS[team] ||= (() => { const g = HULL.solid.clone(); const marks = buildMarks(team, g); const solid = bakeTree(g, M.solid); solid.traverse(o => fixNormals(o.geometry)); fixNormals(marks); return { solid, marks }; })();
  const body = new THREE.Group(), sk = new THREE.Mesh(HULL.skin, M.skin); sk.castShadow = sk.receiveShadow = true;
  const solid = part.solid.clone(); solid.traverse(o => { if (o.isMesh) o.receiveShadow = true; });
  const glass = new THREE.Mesh(HULL.glass, M.glass); glass.renderOrder = 2; body.add(sk, solid, new THREE.Mesh(part.marks, M.mark[team]), glass);
  const gearMesh = GEAR.clone(), crew = CREW.clone(); crew.visible = false; body.add(crew);
  const stores = STATIONS.map(x => { const s = new THREE.Group(); s.position.set(x, -0.26, stZ(x)); return s; });
  // afterburner: a long flame with a brighter core
  const fm = new THREE.MeshBasicMaterial({ color: 0xff9a50, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, vertexColors: true }), cone = new THREE.ConeGeometry(0.46, 3.4, 18, 8, true).translate(0, 1.7, 0);
  { const p = cone.attributes.position, a = new Float32Array(p.count * 3); for (let i = 0; i < p.count; i++) { const k = (1 - p.getY(i) / 3.4) ** 1.6; a.set([k, k * k * 0.9, k * k * k * 0.9], i * 3); } cone.setAttribute('color', new THREE.BufferAttribute(a, 3)); } // fades out along its length
  const flame = new THREE.Mesh(cone, fm), core = new THREE.Mesh(cone, fm); core.scale.set(0.55, 0.6, 0.55); flame.add(core); flame.rotation.x = Math.PI / 2; flame.position.set(0, 0.2, Z(14.0));
  root.add(body, gearMesh, ...stores, flame);
  return { root, body, gearMesh, stores, flame, crew };
}
