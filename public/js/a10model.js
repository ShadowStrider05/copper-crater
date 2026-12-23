// The A-10C Thunderbolt II ("Warthog"), from three photos of a 1:32 model (side, front and rear). Same local axes as the
// F-35A: +X right, +Y up, -Z forward, wheels 1.9 m below the origin. In the tables `x` is metres back from the gun's
// muzzle (z = x - 8). 16.3 m long, 17.5 m span, 4.5 m to the top of the fins. The skin is built as smooth rings and
// sections, cut into top, side and belly pieces so each can be painted from its own view.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { bakeTree } from './bake.js';
import { TEAMS } from './data.js';
import { KIT, storeMesh, markTex } from './jetmodel.js';

const { table, sheet, steps, add, box, tube, lathe, blades, materials } = KIT;
const Z = x => x - 8;
const C = { grey: 0x7d848b, dark: 0x3b4045, black: 0x0c0d0f, metal: 0x9a9c98, white: 0xc9ccca, tire: 0x1a1a19, olive: 0x4c5034, band: 0xc8a43a, tub: 0x2b2f33, wheel: 0xb9bcb8 };

// ---------- the shapes, measured off the photos
//            x    half width  widest at  top    belly
const BODY = [[0.30, 0.20, 0.08, 0.30, -0.06], [0.40, 0.37, 0.08, 0.46, -0.20], [0.55, 0.49, 0.08, 0.58, -0.29], [0.8, 0.59, 0.08, 0.70, -0.37], [1.2, 0.66, 0.09, 0.82, -0.43], [1.8, 0.71, 0.12, 0.93, -0.48],
  [2.5, 0.75, 0.18, 0.98, -0.51], [3.5, 0.78, 0.20, 1.00, -0.52], [4.7, 0.80, 0.20, 1.02, -0.54], [5.5, 0.80, 0.18, 1.00, -0.55], [6.5, 0.78, 0.15, 0.95, -0.55], [8.0, 0.75, 0.12, 0.88, -0.52],
  [9.5, 0.70, 0.12, 0.82, -0.48], [11.0, 0.62, 0.14, 0.74, -0.40], [12.5, 0.52, 0.17, 0.64, -0.28], [13.8, 0.40, 0.22, 0.56, -0.14], [15.0, 0.28, 0.27, 0.49, 0.03], [15.9, 0.15, 0.31, 0.43, 0.17], [16.15, 0.05, 0.31, 0.37, 0.25]];
const BOD = table(BODY);
// a superellipse ring: flat-sided like the real fuselage, rounder on top, flatter underneath
const NT = 2.6, NB = 3.4, ringAt = (x, n = 40) => { const [, w, yw, t, b] = BOD(x); return Array.from({ length: n }, (_, i) => { const a = i / n * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), e = s >= 0 ? NT : NB; return [w * Math.sign(c) * Math.abs(c) ** (2 / NT), yw + (s >= 0 ? t - yw : yw - b) * Math.sign(s) * Math.abs(s) ** (2 / e), Z(x)]; }); };
export const bellyAt = (x, X) => { const [, w, yw, , b] = BOD(x), k = Math.min(0.999, Math.abs(X) / w); return yw - (yw - b) * (1 - k ** NB) ** (1 / NB); };
//              x    half width, top, foot
const CANOPY = [[1.95, 0.50, 0.99, 0.95], [2.3, 0.58, 1.36, 0.96], [2.6, 0.62, 1.56, 0.97], [3.0, 0.64, 1.68, 0.98], [3.5, 0.64, 1.72, 1.0], [4.0, 0.62, 1.63, 1.0], [4.4, 0.56, 1.41, 1.01], [4.75, 0.47, 1.10, 1.02]];
//            span  height  leading  trailing  thickness/chord
const WING = [[0.55, -0.15, 6.25, 9.40, 0.16], [1.6, -0.15, 6.28, 9.38, 0.16], [2.75, -0.15, 6.32, 9.35, 0.155], [3.2, -0.11, 6.36, 9.30, 0.15], [5.0, 0.05, 6.52, 9.12, 0.14],
  [7.0, 0.22, 6.70, 8.92, 0.13], [8.35, 0.34, 6.82, 8.78, 0.12], [8.62, 0.32, 6.92, 8.70, 0.11], [8.77, 0.22, 7.08, 8.58, 0.09]].map(([s, h, le, te, t]) => ({ s, h, le, te, t }));
const TAILP = [[0.2, 0.30, 14.12, 16.05, 0.1], [1.5, 0.30, 14.2, 15.92, 0.1], [2.9, 0.30, 14.3, 15.78, 0.09], [3.05, 0.30, 14.32, 15.74, 0.08]].map(([s, h, le, te, t]) => ({ s, h, le, te, t }));
const FIN = [[-0.55, 0, 15.2, 15.88, 0.07], [-0.46, 0, 14.88, 16.14, 0.07], [-0.2, 0, 14.73, 16.25, 0.07], [0.3, 0, 14.68, 16.28, 0.07], [1.5, 0, 14.72, 16.25, 0.07], [2.3, 0, 14.82, 16.22, 0.07],
  [2.5, 0, 14.98, 16.2, 0.065], [2.57, 0, 15.3, 16.15, 0.05]].map(([s, h, le, te, t]) => ({ s, h, le, te, t }));
const FIN_X = 2.95, NAC = { x: 1.38, y: 1.32 }, POD_X = 2.75;
const wingAt = table(WING.map(q => [q.s, q.h, q.le, q.te, q.t]));
// where the weapons hang: 11 stations left to right, the middle one never used (as on the real aircraft)
export const STATIONS = [-6.05, -4.95, -3.85, -1.75, -0.62, 0, 0.62, 1.75, 3.85, 4.95, 6.05];
const stZ = X => Math.abs(X) < 1 ? Z(7.6) : Z(7.45);
export const stY = X => { if (Math.abs(X) < 1) return bellyAt(7.6, X) - 0.22; const [, h, le, te, t] = wingAt(Math.abs(X)); return h - t * (te - le) * 0.5 * 0.9 - 0.26; };

// ---------- the painted skin: body (top, belly and side views, fins, nacelles), and the wings and tail from above and below
const PX = 100, BW = 2048, BH = 1280, TOP_C = 120, BOT = 250, SIDE = 380, SIDE_TOP = 1.9, FINV = 660, NACV = 1000;
const WPX = 90, WW = 2048, WH = 832, WBOT = 1030;
const nrm = (u, v, W, H) => [u / W, 1 - v / H];
const UV = {
  top: (x, y, z) => nrm((z + 8.2) * PX, TOP_C + x * PX, BW, BH),
  bot: (x, y, z) => nrm((z + 8.2) * PX, BOT + Math.abs(x) * PX, BW, BH),
  side: (x, y, z) => nrm((z + 8.2) * PX, SIDE + (SIDE_TOP - y) * PX, BW, BH),
  wtop: (x, y, z) => nrm((z + 8 - 5.6) * WPX, 10 + Math.abs(x) * WPX, WW, WH),
  wbot: (x, y, z) => nrm(WBOT + (z + 8 - 5.6) * WPX, 10 + Math.abs(x) * WPX, WW, WH),
  fin: o => (x, y, z) => nrm(o + (z + 8 - 14.3) * PX, FINV + (2.7 - y) * PX, BW, BH),
};
function paintBody() {
  const cv = document.createElement('canvas'); cv.width = BW; cv.height = BH; const c = cv.getContext('2d');
  const bv = document.createElement('canvas'); bv.width = BW; bv.height = BH; const b = bv.getContext('2d');
  let sd = 7; const R = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
  c.fillStyle = '#8a9198'; c.fillRect(0, 0, BW, BH); b.fillStyle = '#808080'; b.fillRect(0, 0, BW, BH);
  // Compass Ghost: a darker grey over the top and the upper sides, soft-edged, and weathering everywhere
  c.fillStyle = '#7a8188'; c.fillRect(0, 0, BW, 240); c.fillRect(0, SIDE, BW, (SIDE_TOP - 0.55) * PX);
  for (let i = 0; i < 1100; i++) { const x = R() * BW, y = R() * BH, r = 10 + R() * 60, g = c.createRadialGradient(x, y, 0, x, y, r), d = R() < 0.55 ? '30,34,40' : '200,205,210'; g.addColorStop(0, `rgba(${d},.05)`); g.addColorStop(1, `rgba(${d},0)`); c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2); }
  const line = (pts, o = {}) => { for (const [x, st, w] of [[c, `rgba(34,38,44,${o.a ?? 0.5})`, o.w || 1.5], [b, '#4a4a4a', 2]]) { x.strokeStyle = st; x.lineWidth = w; x.beginPath(); pts.forEach((p, i) => i ? x.lineTo(...p) : x.moveTo(...p)); if (o.close) x.closePath(); x.stroke(); } };
  const rivets = (pts, n) => { c.fillStyle = 'rgba(40,44,50,.45)'; for (let k = 0; k < pts.length - 1; k++) for (let i = 0; i < n; i++) { const t = i / n, x = pts[k][0] + (pts[k + 1][0] - pts[k][0]) * t, y = pts[k][1] + (pts[k + 1][1] - pts[k][1]) * t; c.fillRect(x - 0.8, y - 0.8, 1.6, 1.6); } };
  const U = x => (x + 0.2) * PX, T = (x, y) => [U(x), TOP_C + y * PX], Bt = (x, y) => [U(x), BOT + y * PX], S = (x, y) => [U(x), SIDE + (SIDE_TOP - y) * PX];
  // sides: frames, longerons, access doors, rivet rows
  for (const x of [1.25, 1.9, 4.85, 5.6, 6.45, 7.4, 8.3, 9.3, 10.2, 11.2, 12.2, 13.2, 14.1, 15.0]) { line([S(x, 0.95), S(x, -0.55)], { a: 0.45 }); rivets([S(x + 0.04, 0.9), S(x + 0.04, -0.5)], 22); }
  for (const y of [0.62, 0.28, -0.18]) { line([S(1.3, y), S(15.4, y * 0.6 + 0.1)], { a: 0.35 }); rivets([S(1.3, y - 0.04), S(15.4, y * 0.6 + 0.06)], 260); }
  for (const [x0, y0, x1, y1] of [[2.2, 0.15, 2.75, -0.3], [3.3, 0.55, 3.75, 0.1], [5.7, 0.6, 6.3, 0.15], [6.6, 0.0, 7.2, -0.35], [7.6, 0.55, 8.5, 0.15], [9.4, 0.5, 10.0, 0.2], [10.4, 0.1, 11.0, -0.25], [12.4, 0.4, 13.0, 0.05], [13.4, 0.3, 13.9, 0.05]]) line([S(x0, y0), S(x1, y0), S(x1, y1), S(x0, y1)], { close: 1, a: 0.55 });
  // small stencils and vents
  c.fillStyle = 'rgba(30,32,36,.55)'; for (const [x, y] of [[2.4, 0.4], [3.1, -0.2], [5.9, -0.1], [6.0, 0.45], [7.8, -0.25], [9.0, 0.05], [11.6, 0.25], [12.9, -0.1]]) for (let i = 0; i < 3; i++) c.fillRect(...S(x, y - i * 0.035), 24 + R() * 20, 2);
  for (const [x, y] of [[4.95, 0.55], [8.9, 0.42], [10.6, 0.48]]) { c.fillStyle = '#2c3034'; c.fillRect(...S(x, y), 16, 16); }
  // formation light strips (pale green) on the nose and the tail
  c.fillStyle = 'rgba(214,228,170,.85)'; c.fillRect(...S(2.95, 0.05), 46, 7); c.fillRect(...S(14.2, 0.36), 50, 7);
  // the shark mouth: red inside, white teeth, black outline; an eye above
  { const m = [S(0.42, -0.02), S(0.75, 0.0), S(1.25, -0.08), S(1.65, -0.02), S(1.85, -0.2), S(1.55, -0.32), S(1.0, -0.33), S(0.55, -0.24), S(0.38, -0.14)];
    c.fillStyle = '#7d1a1a'; c.beginPath(); m.forEach((p, i) => i ? c.lineTo(...p) : c.moveTo(...p)); c.closePath(); c.fill();
    c.fillStyle = '#ecebe6'; for (let i = 0; i < 11; i++) { const x = 0.48 + i * 0.12, yt = i < 9 ? -0.02 - i * 0.004 : -0.06; const p = S(x, yt); c.beginPath(); c.moveTo(...p); c.lineTo(...S(x + 0.06, yt)); c.lineTo(...S(x + 0.03, yt - 0.1)); c.fill(); }
    for (let i = 0; i < 10; i++) { const x = 0.55 + i * 0.12, yb = -0.27 - Math.sin(i / 9 * Math.PI) * 0.05; c.beginPath(); c.moveTo(...S(x, yb)); c.lineTo(...S(x + 0.06, yb)); c.lineTo(...S(x + 0.03, yb + 0.09)); c.fill(); }
    c.strokeStyle = '#121212'; c.lineWidth = 3.5; c.beginPath(); m.forEach((p, i) => i ? c.lineTo(...p) : c.moveTo(...p)); c.closePath(); c.stroke();
    c.fillStyle = '#ecebe6'; c.beginPath(); c.moveTo(...S(1.05, 0.25)); c.quadraticCurveTo(...S(1.3, 0.36), ...S(1.5, 0.24)); c.quadraticCurveTo(...S(1.3, 0.18), ...S(1.05, 0.25)); c.fill();
    c.fillStyle = '#121212'; c.beginPath(); c.arc(...S(1.33, 0.25), 6, 0, 7); c.fill(); c.strokeStyle = '#121212'; c.lineWidth = 3; c.beginPath(); c.moveTo(...S(1.0, 0.3)); c.lineTo(...S(1.52, 0.33)); c.stroke(); }
  // top: the spine, the refuelling receptacle with its "H" guide lines, panels over the gun bay, walkways
  line([T(4.8, 0), T(15.6, 0)], { a: 0.4 }); for (const x of [1.9, 4.85, 6.45, 8.3, 10.2, 12.2, 14.1]) line([T(x, -0.7), T(x, 0.7)], { a: 0.4 });
  for (const s of [-1, 1]) { line([T(5.0, s * 0.45), T(13.5, s * 0.3)], { a: 0.35 }); rivets([T(5.0, s * 0.5), T(13.5, s * 0.34)], 120); }
  c.strokeStyle = 'rgba(215,218,220,.7)'; c.lineWidth = 3; c.beginPath(); c.moveTo(...T(0.95, -0.22)); c.lineTo(...T(1.55, -0.22)); c.moveTo(...T(0.95, 0.22)); c.lineTo(...T(1.55, 0.22)); c.moveTo(...T(1.25, -0.22)); c.lineTo(...T(1.25, 0.22)); c.stroke();
  c.fillStyle = '#2b2f33'; c.fillRect(...T(1.15, -0.07), 20, 14);
  line([T(0.7, -0.45), T(1.75, -0.55), T(1.75, 0.55), T(0.7, 0.45)], { close: 1, a: 0.5 });
  // belly: gun bay doors, the nose gear doors (offset right), antennas
  line([Bt(0.5, 0.25), Bt(4.2, 0.4)], { a: 0.55 }); line([Bt(2.3, 0), Bt(2.3, 0.4)]); line([Bt(4.2, 0), Bt(4.2, 0.45)]); for (const x of [6.0, 7.6, 9.3, 11.0, 12.6]) line([Bt(x, 0), Bt(x, 0.7)], { a: 0.4 });
  line([Bt(2.2, 0.15), Bt(3.6, 0.15), Bt(3.6, 0.5), Bt(2.2, 0.5)], { close: 1, a: 0.6, w: 2 });
  // fins: rudder, trim tab, the tip and base panels; then the team colour band at the top is a separate part
  for (const o of [0, 300]) { const P = (x, y) => [o + (x - 14.3) * PX, FINV + (2.7 - y) * PX]; line([P(15.72, -0.4), P(15.72, 2.35)], { a: 0.65, w: 2 }); line([P(14.7, 2.3), P(16.2, 2.3)], { a: 0.45 }); line([P(14.68, 0.3), P(16.3, 0.3)], { a: 0.4 });
    line([P(15.9, 0.5), P(16.25, 0.5), P(16.25, 0.8), P(15.9, 0.8)], { close: 1 }); for (const y of [0.9, 1.5]) line([P(14.75, y), P(15.7, y)], { a: 0.3 }); rivets([P(14.9, -0.3), P(15.0, 2.25)], 40);
    c.fillStyle = 'rgba(214,228,170,.85)'; c.fillRect(...P(15.2, 1.9), 10, 34); }
  // nacelles: ring seams, the long cowl doors, latches; v runs round the nacelle
  for (const o of [0, 500]) { const N = (x, a) => [o + (x - 9.4) * PX, NACV + a * 260];
    for (const x of [9.75, 10.35, 11.6, 12.55, 13.1]) line([N(x, 0), N(x, 1)], { a: 0.5 });
    for (const a of [0.12, 0.38, 0.62, 0.88]) { line([N(10.35, a), N(12.55, a)], { a: 0.45 }); for (const x of [10.8, 11.4, 12.0]) { c.fillStyle = '#3a3f45'; c.fillRect(...N(x, a + 0.015), 10, 4); } }
    c.fillStyle = 'rgba(50,46,42,.35)'; c.fillRect(...N(12.6, 0), 80, 260); }
  const tex = x => { const t = new THREE.CanvasTexture(x); t.anisotropy = 8; return t; }, map = tex(cv); map.colorSpace = THREE.SRGBColorSpace;
  return { map, bump: tex(bv) };
}
function paintWing() {
  const cv = document.createElement('canvas'); cv.width = WW; cv.height = WH; const c = cv.getContext('2d');
  const bv = document.createElement('canvas'); bv.width = WW; bv.height = WH; const b = bv.getContext('2d');
  let sd = 3; const R = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
  c.fillStyle = '#878e95'; c.fillRect(0, 0, WW, WH); c.fillStyle = '#7b8289'; c.fillRect(0, 0, WBOT - 30, WH); b.fillStyle = '#808080'; b.fillRect(0, 0, WW, WH);
  for (let i = 0; i < 700; i++) { const x = R() * WW, y = R() * WH, r = 10 + R() * 50, g = c.createRadialGradient(x, y, 0, x, y, r), d = R() < 0.55 ? '30,34,40' : '200,205,210'; g.addColorStop(0, `rgba(${d},.05)`); g.addColorStop(1, `rgba(${d},0)`); c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2); }
  const line = (pts, o = {}) => { for (const [x, st, w] of [[c, `rgba(34,38,44,${o.a ?? 0.5})`, o.w || 1.5], [b, '#4a4a4a', 2]]) { x.strokeStyle = st; x.lineWidth = w; x.beginPath(); pts.forEach((p, i) => i ? x.lineTo(...p) : x.moveTo(...p)); if (o.close) x.closePath(); x.stroke(); } };
  const dots = (a, z, n) => { c.fillStyle = 'rgba(40,44,50,.4)'; for (let i = 0; i <= n; i++) { const t = i / n; c.fillRect(a[0] + (z[0] - a[0]) * t - 0.7, a[1] + (z[1] - a[1]) * t - 0.7, 1.4, 1.4); } };
  for (const o of [0, WBOT]) {
    const P = (x, s) => [o + (x - 5.6) * WPX, 10 + s * WPX], at = s => { const [, , le, te] = wingAt(s); return { le, te }; };
    const chord = (s, k) => { const { le, te } = at(s); return P(le + (te - le) * k, s); };
    // spars and ribs, the outer-panel joint, slats inboard of the gear pods, flaps and the split ailerons
    for (const k of [0.15, 0.55]) { line([chord(0.6, k), chord(2.75, k), chord(8.5, k)], { a: 0.42 }); dots(chord(0.6, k + 0.015), chord(8.5, k + 0.015), 280); }
    for (const s of [1.2, 2.0, 2.75, 3.3, 4.2, 5.2, 6.2, 7.2, 8.1]) line([chord(s, 0.02), chord(s, 0.98)], { a: s === 2.75 || s === 3.3 ? 0.6 : 0.3 });
    line([chord(0.6, 0.1), chord(2.4, 0.1)], { a: 0.6, w: 2 });
    line([chord(0.6, 0.76), chord(5.5, 0.76)], { a: 0.65, w: 2.2 }); for (const s of [1.9, 3.3, 5.5]) line([chord(s, 0.76), chord(s, 1)], { a: 0.65, w: 2.2 });
    line([chord(5.6, 0.74), chord(8.5, 0.74)], { a: 0.65, w: 2.2 }); line([chord(5.6, 0.74), chord(5.6, 1)], { a: 0.65, w: 2.2 }); line([chord(7.6, 0.88), chord(8.2, 0.88)]);
    // tailplane: elevators and their hinge
    const TP = s => { const k = s / 3.0; return { le: 14.12 + k * 0.2, te: 16.05 - k * 0.3 }; }, tch = (s, k) => { const { le, te } = TP(s); return P(le + (te - le) * k, s); };
    line([tch(0.3, 0.62), tch(2.95, 0.62)], { a: 0.6, w: 2 }); for (const s of [0.9, 1.8, 2.6]) line([tch(s, 0.1), tch(s, 0.6)], { a: 0.3 });
    if (!o) { c.fillStyle = 'rgba(25,26,28,.5)'; for (const k of [0.25, 0.5]) c.fillRect(chord(0.7, k)[0], chord(0.7, k)[1], 8, 1.2 * WPX); } // black walkway marks by the root
  }
  const tex = x => { const t = new THREE.CanvasTexture(x); t.anisotropy = 8; return t; }, map = tex(cv); map.colorSpace = THREE.SRGBColorSpace;
  return { map, bump: tex(bv) };
}
// the instrument panel: two colour screens, the round standby gauges, the up-front keypad, engine dials
function paintPanel() {
  const W = 1024, H = 512, cv = document.createElement('canvas'); cv.width = W; cv.height = H; const c = cv.getContext('2d');
  const ev = document.createElement('canvas'); ev.width = W; ev.height = H; const e = ev.getContext('2d'); e.fillStyle = '#000'; e.fillRect(0, 0, W, H);
  c.fillStyle = '#2d3135'; c.fillRect(0, 0, W, H); c.fillStyle = '#25282b'; for (let i = 0; i < 6; i++) c.fillRect(i * 175, 0, 2, H);
  const screen = (x, y, w, h, draw) => { for (const k of [c, e]) { k.fillStyle = '#0a0f0c'; k.fillRect(x, y, w, h); k.save(); k.beginPath(); k.rect(x, y, w, h); k.clip(); draw(k, x, y, w, h); k.restore(); } c.strokeStyle = '#555b60'; c.lineWidth = 10; c.strokeRect(x - 8, y - 8, w + 16, h + 16); c.fillStyle = '#9aa0a4'; for (let i = 0; i < 5; i++) for (const yy of [y - 22, y + h + 14]) c.fillRect(x + 12 + i * w / 5, yy, 22, 9); };
  // left: the moving map with the threat rings; right: the situation display with your flight
  screen(70, 120, 250, 250, (k, x, y, w, h) => { k.strokeStyle = '#2f6b3a'; k.lineWidth = 2; for (let i = 0; i < 9; i++) { k.beginPath(); k.moveTo(x, y + i * 31 + 8); k.bezierCurveTo(x + 80, y + i * 28, x + 170, y + i * 36 + 20, x + w, y + i * 30); k.stroke(); } k.strokeStyle = '#d0d070'; k.beginPath(); k.arc(x + 170, y + 90, 45, 0, 7); k.stroke(); k.strokeStyle = '#e04030'; k.beginPath(); k.arc(x + 60, y + 60, 30, 0, 7); k.stroke(); k.fillStyle = '#e8e8e8'; k.beginPath(); k.moveTo(x + w / 2, y + h / 2 - 12); k.lineTo(x + w / 2 + 8, y + h / 2 + 10); k.lineTo(x + w / 2 - 8, y + h / 2 + 10); k.fill(); });
  screen(700, 120, 250, 250, (k, x, y, w, h) => { k.strokeStyle = '#3aa0e0'; k.lineWidth = 2; for (const r of [40, 80, 120]) { k.beginPath(); k.arc(x + w / 2, y + h - 30, r, Math.PI, 2 * Math.PI); k.stroke(); } k.fillStyle = '#3aa0e0'; for (const [dx, dy] of [[-30, -60], [25, -90]]) k.fillRect(x + w / 2 + dx, y + h - 30 + dy, 9, 9); k.fillStyle = '#e04030'; k.fillRect(x + w / 2 + 40, y + h - 170, 9, 9); k.fillStyle = '#7dff9a'; k.font = '600 20px monospace'; k.fillText('TAD', x + 10, y + 24); });
  // middle: standby attitude, airspeed, altimeter, and the keypad
  const dial = (x, y, r, ball) => { c.fillStyle = '#111'; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); c.strokeStyle = '#6a7075'; c.lineWidth = 6; c.stroke();
    if (ball) { c.save(); c.beginPath(); c.arc(x, y, r - 6, 0, 7); c.clip(); c.fillStyle = '#5a6f88'; c.fillRect(x - r, y - r, r * 2, r); c.fillStyle = '#4a3b2a'; c.fillRect(x - r, y, r * 2, r); c.restore(); c.strokeStyle = '#e8c040'; c.lineWidth = 4; c.beginPath(); c.moveTo(x - 30, y); c.lineTo(x + 30, y); c.stroke(); }
    else { for (const k of [c, e]) { k.strokeStyle = k === e ? '#4a4a4a' : '#d8d8d8'; k.lineWidth = 2; for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; k.beginPath(); k.moveTo(x + Math.cos(a) * (r - 6), y + Math.sin(a) * (r - 6)); k.lineTo(x + Math.cos(a) * (r - 14), y + Math.sin(a) * (r - 14)); k.stroke(); } k.lineWidth = 3; k.beginPath(); k.moveTo(x, y); k.lineTo(x + r * 0.6, y - r * 0.4); k.stroke(); } } };
  dial(512, 330, 70, true); dial(410, 440, 45); dial(614, 440, 45);
  c.fillStyle = '#1d2023'; c.fillRect(420, 60, 184, 160); for (let i = 0; i < 4; i++) for (let k = 0; k < 4; k++) { c.fillStyle = '#9aa0a4'; c.fillRect(436 + k * 42, 74 + i * 36, 30, 24); } e.fillStyle = '#123018'; e.fillRect(430, 30, 164, 22); c.fillStyle = '#0c1a10'; c.fillRect(430, 30, 164, 22);
  for (let i = 0; i < 6; i++) dial(780 + (i % 2) * 95, 420 + Math.floor(i / 2) * 0, 32), dial(110 + (i % 3) * 85, 440, 32);
  // yellow-and-black stripes on the emergency handles
  for (let i = 0; i < 8; i++) { c.fillStyle = i % 2 ? '#e2b83a' : '#111'; c.fillRect(960 + i * 7, 60, 7, 30); }
  const t = x => { const q = new THREE.CanvasTexture(x); q.colorSpace = THREE.SRGBColorSpace; q.anisotropy = 4; return q; };
  return { map: t(cv), emit: t(ev) };
}
let MT = null;
function mats() {
  if (MT) return MT;
  const base = materials(), b = paintBody(), w = paintWing(), p = paintPanel();
  MT = { ...base,
    body: new THREE.MeshStandardMaterial({ map: b.map, bumpMap: b.bump, bumpScale: 1, roughness: 0.72, metalness: 0.15, envMap: base.env, envMapIntensity: 0.35 }),
    wing: new THREE.MeshStandardMaterial({ map: w.map, bumpMap: w.bump, bumpScale: 1, roughness: 0.72, metalness: 0.15, envMap: base.env, envMapIntensity: 0.35 }),
    canopy: new THREE.MeshStandardMaterial({ color: 0x9ab0b8, roughness: 0.03, metalness: 0.4, envMap: base.env, envMapIntensity: 1.0, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide }),
    panel: new THREE.MeshStandardMaterial({ map: p.map, emissive: 0xffffff, emissiveMap: p.emit, emissiveIntensity: 0.9, roughness: 0.8 }),
    hud: new THREE.MeshBasicMaterial({ color: 0x9fe0b0, transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide }),
    mark: {},
  };
  for (const t of Object.keys(TEAMS)) MT.mark[t] = new THREE.MeshStandardMaterial({ map: markTex(t, t === 'A' ? '81-952' : '79-171'), transparent: true, opacity: 0.85, roughness: 0.7, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 });
  return MT;
}

// ---------- surfaces
// rows[r][c] = [x,y,z]: one smooth surface (normals averaged across the cuts), cut into pieces along column ranges,
// each piece painted from its own view. `closed`: the columns wrap round.
function skin(rows, closed, parts) {
  const R = rows.length, Cn = rows[0].length, pos = rows.flat(2), idx = [], cols = closed ? Cn : Cn - 1;
  for (let r = 0; r < R - 1; r++) for (let i = 0; i < cols; i++) { const a = r * Cn + i, b = r * Cn + (i + 1) % Cn; idx.push(a, b, a + Cn, b, b + Cn, a + Cn); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  const N = g.attributes.normal; let s = 0;
  for (let r = 0; r < R; r++) { let cx = 0, cy = 0, cz = 0; for (let i = 0; i < Cn; i++) { const k = (r * Cn + i) * 3; cx += pos[k]; cy += pos[k + 1]; cz += pos[k + 2]; } cx /= Cn; cy /= Cn; cz /= Cn; for (let i = 0; i < Cn; i++) { const k = r * Cn + i; s += N.getX(k) * (pos[k * 3] - cx) + N.getY(k) * (pos[k * 3 + 1] - cy) + N.getZ(k) * (pos[k * 3 + 2] - cz); } }
  const f = s < 0 ? -1 : 1;
  return parts.map(({ c0, c1, uv, r0 = 0, r1 = R - 1 }) => {
    const list = []; for (let i = c0; ; i = (i + 1) % Cn) { list.push(i); if (i === c1) break; }
    const w = list.length, P = [], Nn = [], U = [], I = [];
    for (let r = r0; r <= r1; r++) for (const i of list) { const k = r * Cn + i, x = pos[k * 3], y = pos[k * 3 + 1], z = pos[k * 3 + 2]; P.push(x, y, z); Nn.push(N.getX(k) * f, N.getY(k) * f, N.getZ(k) * f); U.push(...uv(x, y, z)); }
    for (let r = 0; r < r1 - r0; r++) for (let i = 0; i < w - 1; i++) { const a = r * w + i, b = a + 1, cc = a + w, d = cc + 1; if (f > 0) I.push(a, b, cc, b, d, cc); else I.push(a, cc, b, b, cc, d); }
    const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); q.setAttribute('normal', new THREE.Float32BufferAttribute(Nn, 3)); q.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); q.setIndex(I); return q;
  });
}
// wing-like surfaces: each section an airfoil going trailing edge -> over the top -> leading edge -> under -> trailing edge,
// with a round nose. `at(s, off, x)` turns (span position, offset from the chord plane, x) into a point
const AN = 14, cosK = k => (1 - Math.cos(Math.PI * k / AN)) / 2;
function foil(secs, at, cam = 0.02) {
  const rows = secs.map(q => { const ch = q.te - q.le, out = [];
    const pt = (cc, sgn) => { const yt = 5 * q.t * (0.2969 * Math.sqrt(cc) - 0.126 * cc - 0.3516 * cc * cc + 0.2843 * cc ** 3 - 0.1036 * cc ** 4), yc = cam * 4 * cc * (1 - cc); return at(q.s, q.h + (yc + sgn * yt) * ch, q.le + ch * cc); };
    for (let k = AN; k >= 0; k--) out.push(pt(cosK(k), 1)); for (let k = 1; k <= AN; k++) out.push(pt(cosK(k), -1)); return out; });
  return rows;
}
// close an open end: a fan from the middle of the last section
function cap(row, uv) { const n = row.length, m = row.reduce((a, p) => [a[0] + p[0] / n, a[1] + p[1] / n, a[2] + p[2] / n], [0, 0, 0]), P = [...m, ...row.flat()], I = [], U = [...uv(...m)]; for (const p of row) U.push(...uv(...p)); for (let i = 1; i < n; i++) I.push(0, i, i + 1); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(I); g.computeVertexNormals(); return g; }
const twoSided = g => { const h = g.clone(), I = [...h.index.array]; for (let i = 0; i < I.length; i += 3) [I[i], I[i + 1]] = [I[i + 1], I[i]]; h.setIndex(I); h.computeVertexNormals(); return [g, h]; };
// a body of revolution along z, painted round its circumference (the nacelles)
function nacelleSkin(pts, cx, cy, o) {
  const g = new THREE.LatheGeometry(pts.map(([r, x]) => new THREE.Vector2(r, Z(x))), 40).rotateX(Math.PI / 2).rotateZ(Math.PI / 2), uv = g.attributes.uv, p = g.attributes.position;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, ...nrm(o + (p.getZ(i) + 8 - 9.4) * PX, NACV + uv.getX(i) * 260, BW, BH));
  return g.translate(cx, cy, 0);
}

// ---------- the airframe
function buildHull() {
  const body = [], wing = [], g = new THREE.Group();
  // fuselage: rings from the nose to the tail cone, cut into the top, both sides and the belly
  const xs = [0.3, 0.36, 0.45, 0.58, 0.75, 0.95, 1.2, 1.5, ...steps(1.8, 15.6, 0.3), 15.8, 15.95, 16.08, 16.15], RN = 40, rows = xs.map(x => ringAt(x, RN));
  // ring points start at the right side's widest point and run anticlockwise (seen from behind): 0 right, 10 top, 20 left, 30 belly
  // the top is left open over the cockpit (the canopy covers it)
  const o0 = xs.findIndex(x => x >= 2.09), o1 = xs.findIndex(x => x >= 4.49), last = xs.length - 1;
  body.push(...skin(rows, true, [{ c0: 5, c1: 15, uv: UV.top, r1: o0 }, { c0: 5, c1: 15, uv: UV.top, r0: o1 }, { c0: 5, c1: 7, uv: UV.top, r0: o0, r1: o1 }, { c0: 13, c1: 15, uv: UV.top, r0: o0, r1: o1 },
    { c0: 35, c1: 5, uv: UV.side }, { c0: 15, c1: 25, uv: UV.side }, { c0: 25, c1: 35, uv: UV.bot }]));
  void last;
  body.push(cap(rows[0], UV.side));
  // the wings (with their dihedral and the drooped tips), the tailplane, the fins
  for (const s of [-1, 1]) {
    const w = foil(WING, (sp, h, x) => [s * sp, h, Z(x)]), n = w[0].length, half = (n - 1) / 2;
    wing.push(...skin(w, false, [{ c0: 0, c1: half, uv: UV.wtop }, { c0: half, c1: n - 1, uv: UV.wbot }]), cap(w[w.length - 1], UV.wtop));
    const t = foil(TAILP, (sp, h, x) => [s * sp, h, Z(x)], 0);
    wing.push(...skin(t, false, [{ c0: 0, c1: half, uv: UV.wtop }, { c0: half, c1: n - 1, uv: UV.wbot }]));
    const f = foil(FIN, (sp, off, x) => [s * FIN_X + off, sp, Z(x)], 0), o = s < 0 ? 0 : 300;
    body.push(...skin(f, false, [{ c0: 0, c1: n - 1, uv: UV.fin(o) }]), cap(f[f.length - 1], UV.fin(o)), cap(f[0], UV.fin(o)));
    // the gear pods under the wings: long rounded fairings, wheel wells underneath
    const pod = new THREE.LatheGeometry([[0.001, 5.5], [0.2, 5.58], [0.33, 5.75], [0.41, 6.05], [0.44, 6.5], [0.44, 8.1], [0.4, 8.8], [0.3, 9.3], [0.12, 9.62], [0.001, 9.7]].map(([r, x]) => new THREE.Vector2(r, Z(x))), 28).rotateX(Math.PI / 2);
    pod.scale(0.88, 1, 1).translate(s * POD_X, -0.22, 0); { const p = pod.attributes.position, u = pod.attributes.uv; for (let i = 0; i < p.count; i++) u.setXY(i, ...(p.getY(i) > -0.2 ? UV.wtop : UV.wbot)(p.getX(i), p.getY(i), p.getZ(i))); }
    wing.push(pod); add(g, new THREE.CircleGeometry(1, 20).scale(0.3, 1.0, 1).rotateX(Math.PI / 2), 0x16181a, s * POD_X, -0.655, Z(7.0));
    // the engines: nacelles on short pylons over the rear fuselage; fan blades in front, the fan and core exhausts behind
    const nx = s * NAC.x, ny = NAC.y;
    body.push(nacelleSkin([[0.53, 9.6], [0.6, 9.65], [0.643, 9.85], [0.66, 10.3], [0.66, 11.8], [0.64, 12.5], [0.58, 13.0], [0.5, 13.32], [0.47, 13.4]], nx, ny, s < 0 ? 0 : 500));
    const lip = new THREE.LatheGeometry([[0.53, 9.6], [0.5, 9.66], [0.48, 9.8], [0.47, 10.05]].map(([r, x]) => new THREE.Vector2(r, Z(x))), 36).rotateX(Math.PI / 2).translate(nx, ny, 0); add(g, lip, 0x50565c);
    add(g, new THREE.CircleGeometry(0.47, 32), 0x1a1c1f, nx, ny, Z(10.08));
    const fan = new THREE.Group(); fan.position.set(nx, ny, Z(10.0)); g.add(fan);
    for (let i = 0; i < 28; i++) { const bl = add(fan, box(0.012, 0.3, 0.08), 0x6e7378, 0, 0, 0, 0, 0, i / 28 * Math.PI * 2); bl.geometry = bl.geometry.clone().translate(0, 0.3, 0); bl.rotation.y = 0.5; bl.rotation.order = 'ZYX'; }
    add(fan, new THREE.ConeGeometry(0.15, 0.3, 20).rotateX(-Math.PI / 2), 0x8a9095, 0, 0, -0.08); add(fan, new THREE.CircleGeometry(0.15, 20), 0x2a2d30, 0, 0, 0.07);
    const aft = new THREE.LatheGeometry([[0.47, 13.4], [0.45, 13.3], [0.43, 13.0]].map(([r, x]) => new THREE.Vector2(r, Z(x))), 36).rotateX(Math.PI / 2).translate(nx, ny, 0); add(g, aft, 0x1d1f21);
    for (let i = 0; i < 20; i++) add(g, box(0.01, 0.12, 0.25), 0x2c2e30, nx + Math.cos(i / 20 * Math.PI * 2) * 0.39, ny + Math.sin(i / 20 * Math.PI * 2) * 0.39, Z(13.2), 0, 0, i / 20 * Math.PI * 2 + Math.PI / 2);
    add(g, lathe([[0.34, Z(12.8)], [0.34, Z(13.55)], [0.31, Z(13.68)]], 30), 0x5c564e, nx, ny, 0); add(g, new THREE.CircleGeometry(0.31, 28), 0x0c0c0d, nx, ny, Z(13.6));
    add(g, lathe([[0.2, Z(13.3)], [0.18, Z(13.7)], [0.08, Z(13.95)], [0.01, Z(14.0)]], 20), 0x4d4842, nx, ny, 0);
    // the pylon: a thick fairing from the shoulder of the fuselage up into the nacelle's underside
    const pyl = steps(10.3, 12.9, 0.26).map(x => { const k = Math.sin(Math.PI * (x - 10.3) / 2.6) ** 0.5, t = 0.12 * k + 0.02, a = [s * 0.25, BOD(x)[3] - 0.04], bb = [nx - s * 0.28, ny - 0.5]; return [[a[0] - s * t, a[1] - 0.1], [bb[0] - s * t * 0.4, bb[1] + 0.1], [bb[0] + s * t * 0.4, bb[1] + 0.12], [a[0] + s * t, a[1] + 0.05]].map(([X, Y]) => [X, Y, Z(x)]); });
    body.push(...skin(pyl, false, [{ c0: 0, c1: 3, uv: UV.top }]));
    // the canopy rails and the wing fences of the pods are painted; flap hinge fairings are small shapes under the wing
    for (const sp of [1.6, 4.0, 5.8, 7.4]) { const [, h, , te] = wingAt(sp); add(g, box(0.06, 0.12, 0.55), 0x6c737a, s * sp, h - 0.1, Z(te - 0.15)); }
    // pitot tube on the left wing, navigation lights at the tips
    if (s < 0) add(g, tube(0.012, 0.7, 6), C.metal, -8.0, 0.25, Z(6.5));
    add(g, box(0.05, 0.05, 0.16), s < 0 ? 0xff2a1c : 0x1cff5a, s * 8.7, 0.2, Z(7.4));
  }
  // the cockpit glass: a flat windscreen and a bubble; its frame
  const CN = table(CANOPY), arch = (x, q = 1, n = 18) => { const [, w, t, f] = CN(x); return Array.from({ length: n + 1 }, (_, i) => { const a = Math.PI * i / n, c = Math.cos(a), s = Math.sin(a); return [Math.sign(c) * Math.abs(c) ** 0.8 * w * q, f + (t - f) * s ** 0.85 + (q - 1) * 0.15, Z(x)]; }); };
  const glass = sheet([1.95, 2.0, ...steps(2.1, 4.75, 0.15)].map(x => arch(x)), [0, 1, 0]);
  for (const [x0, x1] of [[1.93, 1.99], [2.6, 2.645], [4.68, 4.78]]) add(g, sheet([arch(x0, 1.012), arch(x1, 1.012)], [0, 1, 0]), C.dark);
  for (const s of [-1, 1]) { add(g, sheet(steps(1.95, 4.75, 0.2).map(x => { const [, w, , f] = CN(x); return [[s * (w + 0.035), f - 0.06, Z(x)], [s * (w + 0.012), f + 0.012, Z(x)], [s * (w - 0.03), f + 0.02, Z(x)]]; }), [s, 1, 0]), 0x50565c);
    add(g, sheet([[[s * 0.08, 0.99, Z(1.97)], [s * 0.5, 0.95, Z(1.97)]], [[s * 0.08, 1.52, Z(2.58)], [s * 0.6, 0.97, Z(2.58)]]].map(r => r), [0, 0, -1]), C.dark).visible = false; }
  // the windscreen: a flat armoured front pane between two side panes
  for (const s of [-1, 1]) { const A = new THREE.Vector3(s * 0.36, 0.99, Z(1.97)), B = new THREE.Vector3(s * 0.4, 1.53, Z(2.6)), d = B.clone().sub(A), o = add(g, new THREE.CylinderGeometry(0.018, 0.018, d.length(), 6), C.dark); o.position.copy(A).addScaledVector(d, 0.5); o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()); }
  // the gun: seven barrels under the nose, a little left of the middle, with their clamp
  const gun = new THREE.Group(); gun.position.set(-0.06, -0.13, Z(0)); g.add(gun);
  for (let i = 0; i < 7; i++) { const a = i / 7 * Math.PI * 2; add(gun, tube(0.019, 1.0, 8), 0x2e3134, Math.cos(a) * 0.085, Math.sin(a) * 0.085, 0.45); add(gun, tube(0.009, 0.02, 8), C.black, Math.cos(a) * 0.085, Math.sin(a) * 0.085, -0.055); }
  add(gun, tube(0.12, 0.05, 20), 0x3a3d40, 0, 0, 0.02); add(gun, tube(0.115, 0.04, 20), 0x3a3d40, 0, 0, 0.3); add(gun, tube(0.03, 0.9, 10), 0x26282a, 0, 0, 0.45);
  add(g, new THREE.CircleGeometry(0.16, 24), 0x0e0f10, -0.06, -0.13, Z(0.5));
  // probes, antennas, lights; the slots of the angle-of-attack sensors
  for (const s of [-1, 1]) add(g, tube(0.01, 0.22, 6), C.metal, s * 0.42, 0.42, Z(0.95), 0, -s * 0.5);
  add(g, box(0.02, 0.22, 0.3), C.dark, 0, 1.12, Z(6.1), -0.2); add(g, box(0.02, 0.16, 0.24), C.dark, 0, -0.6, Z(5.4), 0.2); add(g, box(0.02, 0.12, 0.2), C.dark, 0, 0.88, Z(9.0), -0.2);
  add(g, tube(0.05, 0.03, 12), 0xdedede, 0.2, -0.52, Z(5.0), Math.PI / 2); // landing light
  // pylons under every station but the middle one
  for (const X of STATIONS) { if (!X) continue; const wingSt = Math.abs(X) > 1, L = wingSt ? 1.8 : 1.3, H = wingSt ? 0.28 : 0.22, top = stY(X) + H, s = new THREE.Shape([[-L / 2, H], [L / 2, H], [L / 2 - 0.25, 0], [-L / 2 + 0.2, 0]].map(p => new THREE.Vector2(...p)));
    add(g, new THREE.ExtrudeGeometry(s, { depth: 0.08, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.02, bevelSegments: 1 }).translate(0, 0, -0.04).rotateY(-Math.PI / 2), 0x737a81, X, top - H, stZ(X));
    for (const dz of [-0.35, 0.35]) add(g, box(0.16, 0.04, 0.05), C.dark, X, stY(X) + 0.01, stZ(X) + dz); }
  // inside the cockpit: the tub, side consoles, the panel and glareshield, the HUD, the seat, the stick and throttle
  { const tub = (w, h, d, x, y, z, c = C.tub, rx = 0) => add(g, box(w, h, d), c, x, y, Z(z), rx);
    tub(1.2, 0.04, 2.6, 0, 0.36, 3.5); for (const s of [-1, 1]) { tub(0.04, 0.6, 2.6, s * 0.66, 0.66, 3.5); tub(0.26, 0.05, 1.4, s * 0.5, 0.74, 3.9, 0x23272a); for (let i = 0; i < 9; i++) tub(0.03, 0.025, 0.03, s * (0.42 + (i % 3) * 0.06), 0.775, 3.4 + Math.floor(i / 3) * 0.35, i % 4 ? 0xc0c4c6 : 0xd8b030); }
    tub(1.36, 0.64, 0.04, 0, 0.66, 4.82); tub(0.92, 0.06, 0.3, 0, 0.99, 2.3, 0x1b1d1f); tub(1.36, 0.68, 0.04, 0, 0.66, 2.11); for (const s of [-1, 1]) tub(0.27, 0.03, 2.75, s * 0.555, 0.925, 3.46, C.tub);
    for (const s of [-1, 1]) add(g, box(0.02, 0.24, 0.02), 0x1b1d1f, s * 0.12, 1.12, Z(2.3), 0.25); add(g, box(0.26, 0.02, 0.05), 0x1b1d1f, 0, 1.24, Z(2.27));
    // ejection seat: cushions, headrest, the side beams, the yellow-and-black handle
    tub(0.52, 0.1, 0.5, 0, 0.55, 4.05, 0x3c3f2e); tub(0.5, 0.75, 0.12, 0, 0.98, 4.32, 0x3c3f2e, 0.12); tub(0.34, 0.24, 0.14, 0, 1.47, 4.4, 0x2a2c22, 0.12); for (const s of [-1, 1]) tub(0.05, 1.1, 0.1, s * 0.3, 0.95, 4.38, 0x52565a, 0.12);
    tub(0.16, 0.03, 0.06, 0, 0.62, 3.78, 0xe2b83a);
    add(g, tube(0.018, 0.36, 8).rotateX(Math.PI / 2), 0x111213, 0, 0.62, Z(3.55), 0.3); add(g, box(0.05, 0.1, 0.05), 0x111213, 0, 0.8, Z(3.5));
    tub(0.07, 0.12, 0.2, -0.46, 0.84, 3.55, 0x111213); }
  return { body: mergeGeometries(body), wing: mergeGeometries(wing), solid: g, glass };
}
// the panel and the HUD glass need their own materials, so they aren't baked with the rest
function buildPanel() {
  const M = mats(), g = new THREE.Group();
  const p = new THREE.Mesh(new THREE.PlaneGeometry(1.06, 0.53), M.panel); p.position.set(0, 0.69, Z(2.17)); p.rotation.x = -0.12; g.add(p);
  const h = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.2), M.hud); h.position.set(0, 1.14, Z(2.27)); h.rotation.x = 0.35; h.renderOrder = 3; g.add(h);
  return g;
}
// each side's emblem on the intake-side of the fuselage and on the wings, the tail code, a coloured band on the fins
function buildMarks(team, g) {
  const col = TEAMS[team].color, dec = [], m4 = new THREE.Matrix4();
  const decal = (w, h, u0, v0, u1, v1) => { const p = new THREE.PlaneGeometry(w, h), t = p.attributes.uv; for (let i = 0; i < 4; i++) t.setXY(i, t.getX(i) ? u1 : u0, 1 - (t.getY(i) ? v0 : v1)); return p.toNonIndexed(); };
  for (const s of [-1, 1]) {
    const [, w] = BOD(5.2); dec.push(decal(0.75, 0.75, 0, 0, 0.5, 0.5).rotateY(s * Math.PI / 2).translate(s * (w + 0.012), 0.42, Z(5.25)));
    dec.push(decal(1.0, 1.0 * 0.95, 0.51, 0.02, 0.99, 0.49).rotateY(s * Math.PI / 2).translate(s * (FIN_X + 0.06), 1.15, Z(15.4)));
    add(g, sheet([2.32, 2.57].map(y => [[s * FIN_X - 0.06, y, Z(14.85)], [s * FIN_X - 0.06, y, Z(16.2)]]).map((r, i) => r.map(p => [p[0], p[1], p[2] + (i ? 0.25 : 0)])), [-1, 0, 0]), col);
    add(g, sheet([2.32, 2.57].map(y => [[s * FIN_X + 0.06, y, Z(14.85)], [s * FIN_X + 0.06, y, Z(16.2)]]).map((r, i) => r.map(p => [p[0], p[1], p[2] + (i ? 0.25 : 0)])), [1, 0, 0]), col);
  }
  const [, h] = wingAt(6.2); dec.push(decal(1.25, 1.25, 0, 0, 0.5, 0.5).rotateX(-Math.PI / 2).translate(-6.2, h + 0.07, Z(7.8)), decal(1.25, 1.25, 0, 0, 0.5, 0.5).rotateX(Math.PI / 2).translate(6.2, h - 0.07, Z(7.8)));
  void m4; return mergeGeometries(dec);
}
function buildCrew() {
  const g = new THREE.Group(), z = 4.0;
  add(g, box(0.42, 0.36, 0.26), 0x4b5138, 0, 0.84, Z(z + 0.08), 0.12); add(g, box(0.3, 0.26, 0.08), 0x34382a, 0, 0.82, Z(z - 0.07), 0.12);
  add(g, new THREE.SphereGeometry(0.145, 18, 14), 0x8d9399, 0, 1.24, Z(z + 0.04)).scale.set(0.95, 1, 1.12); add(g, new THREE.SphereGeometry(0.135, 16, 10), 0x15181c, 0, 1.25, Z(z - 0.02)).scale.set(0.95, 0.72, 1);
  for (const s of [-1, 1]) { add(g, box(0.1, 0.1, 0.42), 0x4b5138, s * 0.25, 0.8, Z(z - 0.14), 0.3, s * 0.1); add(g, box(0.12, 0.12, 0.55), 0x4b5138, s * 0.13, 0.58, Z(z - 0.45), -0.05); }
  return g;
}
// the gear: offset nose leg (the gun takes the middle), trailing-link main legs coming down out of the pods
function buildGear() {
  const g = new THREE.Group(), rod = (a, b, r, c = C.white) => { const A = new THREE.Vector3(...a), d = new THREE.Vector3(...b).sub(A), o = add(g, new THREE.CylinderGeometry(r, r, d.length(), 10), c); o.position.copy(A).addScaledVector(d, 0.5); o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()); return o; };
  const wheel = (x, y, z, r, w) => { const p = [[r * 0.55, -w / 2], [r * 0.9, -w / 2], [r * 0.985, -w * 0.36], [r, -w * 0.18], [r, w * 0.18], [r * 0.985, w * 0.36], [r * 0.9, w / 2], [r * 0.55, w / 2]].map(q => new THREE.Vector2(...q)); add(g, new THREE.LatheGeometry(p, 28).rotateZ(Math.PI / 2), C.tire, x, y, z); for (const s of [-1, 1]) { add(g, new THREE.CylinderGeometry(r * 0.56, r * 0.56, 0.02, 20).rotateZ(Math.PI / 2), C.wheel, x + s * w * 0.4, y, z); add(g, new THREE.CylinderGeometry(r * 0.2, r * 0.24, 0.06, 12).rotateZ(-s * Math.PI / 2), 0x6f726f, x + s * w * 0.45, y, z); for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; add(g, new THREE.CylinderGeometry(r * 0.07, r * 0.07, 0.012, 8).rotateZ(Math.PI / 2), 0x2a2c2c, x + s * (w * 0.4 + 0.012), y + Math.cos(a) * r * 0.38, z + Math.sin(a) * r * 0.38); } } };
  const nx = 0.3, nz = Z(2.9), nr = 0.29; wheel(nx, -1.9 + nr, nz, nr, 0.2);
  rod([nx, -0.45, nz - 0.1], [nx, -1.25, nz], 0.07); rod([nx, -1.2, nz], [nx, -1.9 + nr, nz], 0.045, C.metal); rod([nx - 0.13, -1.9 + nr, nz], [nx + 0.13, -1.9 + nr, nz], 0.03); rod([nx, -0.9, nz - 0.05], [nx, -0.45, nz - 0.8], 0.035);
  add(g, box(0.025, 0.28, 0.9), C.grey, nx + 0.24, -0.66, Z(2.8)); add(g, box(0.025, 0.28, 0.9), C.grey, nx - 0.24, -0.66, Z(2.8));
  for (const s of [-1, 1]) { const x = s * POD_X, z = Z(8.35), r = 0.44; wheel(x, -1.9 + r, z, r, 0.3);
    rod([x - s * 0.2, -0.5, Z(7.45)], [x - s * 0.2, -1.2, Z(7.75)], 0.09); rod([x - s * 0.2, -1.2, Z(7.75)], [x - s * 0.2, -1.9 + r, z], 0.07, C.metal); rod([x - s * 0.22, -1.9 + r, z], [x + s * 0.02, -1.9 + r, z], 0.05, C.metal);
    rod([x - s * 0.2, -0.55, Z(8.4)], [x - s * 0.2, -1.05, Z(7.7)], 0.04); add(g, box(0.03, 0.5, 0.9), C.grey, x + s * 0.32, -0.85, Z(7.2)); }
  return g;
}
// wheels tucked up: the A-10's main wheels stay half out of their pods, so a belly landing does less damage
function buildStowed() { const g = new THREE.Group(); for (const s of [-1, 1]) { const r = 0.44, p = [[r * 0.55, -0.15], [r * 0.95, -0.15], [r, 0], [r * 0.95, 0.15], [r * 0.55, 0.15]].map(q => new THREE.Vector2(...q)); add(g, new THREE.LatheGeometry(p, 24).rotateZ(Math.PI / 2), C.tire, s * POD_X, -0.43, Z(6.75)); } return g; }

// ---------- weapons and pods
function agm(rail = true) { // AGM-65 Maverick on its LAU-117 rail; the store's origin is where it hangs from the pylon
  const g = new THREE.Group(), m = new THREE.Group(); m.position.y = rail ? -0.3 : 0; g.add(m);
  add(m, lathe([[0.152, -1.05], [0.153, 1.2], [0.12, 1.24], [0.002, 1.24]], 18), 0x9aa0a4); add(m, new THREE.SphereGeometry(0.15, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(-Math.PI / 2), 0x2a2622, 0, 0, -1.05);
  add(m, tube(0.1535, 0.05, 18), C.band, 0, 0, -0.55); add(m, tube(0.1535, 0.05, 18), 0x7a4a2a, 0, 0, 0.3); add(m, tube(0.1532, 0.012, 18), 0x4a4e52, 0, 0, -0.8);
  blades(m, 0x8c9296, 4, Math.PI / 4, 0.15, 0.36, -0.1, 0.95, 0.75, 0.95, 0.012); blades(m, 0x8c9296, 4, Math.PI / 4, 0.15, 0.26, 1.02, 1.22, 1.15, 1.22, 0.012);
  if (rail) { add(g, box(0.12, 0.13, 1.75), 0x6a7178, 0, -0.07, 0.05); add(g, box(0.07, 0.04, 1.6), 0x4a4f55, 0, -0.145, 0.05); }
  return g;
}
function aim9(n = 2) { // LAU-105 twin rail with up to two AIM-9 Sidewinders hanging off its sides
  const g = new THREE.Group(); add(g, box(0.16, 0.14, 1.5), 0x6a7178, 0, -0.07, 0.1);
  for (const s of [-1, 1]) { const r = new THREE.Group(); r.position.set(s * 0.12, -0.18, 0.1); r.rotation.z = s * 0.75; g.add(r); add(r, box(0.06, 0.05, 1.3), 0x5a6066, 0, 0, 0);
    if (n > (s < 0 ? 1 : 0)) { const m = sidewinder(); m.position.y = -0.1; r.add(m); } }
  return g;
}
function sidewinder() {
  const m = new THREE.Group();
  add(m, lathe([[0.002, -1.43], [0.04, -1.4], [0.0635, -1.33], [0.0635, 1.42]], 14), 0xbfc3c4); add(m, new THREE.SphereGeometry(0.045, 12, 8), 0x2c2a26, 0, 0, -1.4);
  add(m, tube(0.064, 0.04, 14), C.band, 0, 0, -0.95); add(m, tube(0.064, 0.04, 14), 0x7a4a2a, 0, 0, -0.75);
  blades(m, 0xa7abad, 4, Math.PI / 4, 0.06, 0.2, -1.18, -0.95, -1.03, -0.95, 0.008); blades(m, 0xa7abad, 4, Math.PI / 4, 0.06, 0.32, 1.0, 1.4, 1.3, 1.4, 0.008);
  for (let i = 0; i < 4; i++) { const a = Math.PI / 4 + i * Math.PI / 2; add(m, new THREE.CylinderGeometry(0.03, 0.03, 0.01, 10), 0x6c7073, Math.cos(a) * 0.3, Math.sin(a) * 0.3, 1.36, 0, 0, a); }
  return m;
}
// rocket pods, seven Hydra 70 tubes each: a LAU-131 with HE rockets, a LAU-68 with flechette rockets (white band),
// and a LAU-131 of APKWS laser-guided rockets (their seeker heads show in the tubes)
function lau131(kind = 'lau') {
  const g = new THREE.Group(), m = new THREE.Group(), body = kind === 'lauf' ? 0x5c5e48 : 0x585b42; m.position.y = -0.25; g.add(m);
  add(m, lathe([[0.19, -1.0], [0.21, -0.96], [0.21, 0.98], [0.19, 1.02]], 22), body); for (const z of [-0.6, 0.6]) add(m, tube(0.214, 0.08, 22), kind === 'lauf' ? 0xd8d8d0 : 0x494c36, 0, 0, z);
  if (kind === 'apk') add(m, tube(0.2135, 0.05, 22), 0xc8a43a, 0, 0, -0.3);
  for (const z of [-1.0, 1.02]) { add(m, new THREE.CircleGeometry(0.19, 22).rotateY(z < 0 ? Math.PI : 0), 0x2f3125, 0, 0, z); for (let i = 0; i < 7; i++) { const a = i / 6 * Math.PI * 2, r = i ? 0.12 : 0; add(m, new THREE.CircleGeometry(0.04, 10).rotateY(z < 0 ? Math.PI : 0), 0x0b0b0b, Math.cos(a) * r, Math.sin(a) * r, z + (z < 0 ? -0.002 : 0.002));
    if (z < 0 && kind === 'apk') add(m, new THREE.SphereGeometry(0.03, 8, 6), 0xc9cfd3, Math.cos(a) * r, Math.sin(a) * r, z + 0.02); } }
  for (const z of [-0.35, 0.35]) add(m, box(0.05, 0.06, 0.06), 0x3a3d40, 0, 0.22, z);
  return g;
}
// 500 lb bombs: a Mk-82 with an airburst fuze probe; a GBU-38 JDAM (the same bomb with a GPS tail kit and strakes)
function mk82(jdam = false) {
  const g = new THREE.Group(), m = new THREE.Group(); m.position.y = -0.19; g.add(m);
  add(m, lathe([[0.02, -1.1], [0.07, -1.0], [0.115, -0.75], [0.136, -0.45], [0.137, 0.3], [0.12, 0.62], [0.09, 0.82]], 18), jdam ? 0x666b52 : C.olive);
  add(m, tube(0.1385, 0.06, 18), C.band, 0, 0, -0.5); add(m, tube(0.012, 0.28, 8), 0x8a8a80, 0, 0, -1.22); add(m, tube(0.02, 0.03, 8), 0x7a4a20, 0, 0, -1.36);
  if (jdam) { add(m, lathe([[0.09, 0.8], [0.115, 0.9], [0.115, 1.35], [0.07, 1.4], [0.002, 1.4]], 16), 0x8d9296); blades(m, 0x7a7f84, 4, Math.PI / 4, 0.1, 0.3, 1.0, 1.36, 1.2, 1.36, 0.012); for (const s of [-1, 1]) add(m, box(0.2, 0.012, 0.5), 0x7a7f84, s * 0.2, 0, -0.1); }
  else blades(m, 0x55593c, 4, Math.PI / 4, 0.09, 0.3, 0.68, 1.12, 0.95, 1.12, 0.012);
  for (const z of [-0.25, 0.1]) add(m, box(0.03, 0.05, 0.05), C.dark, 0, 0.15, z);
  return g;
}
// cluster bombs (SUU-65 dispensers): a CBU-87, and a CBU-103 with the wind-corrected tail kit
function cbu(wcmd = false) {
  const g = new THREE.Group(), m = new THREE.Group(); m.position.y = -0.22; g.add(m);
  add(m, lathe([[0.002, -1.18], [0.07, -1.1], [0.15, -0.8], [0.2, -0.45], [0.2, 0.62], [0.17, 0.88], [0.12, 1.08]], 20), 0x4f5338);
  for (const z of [-0.2, 0.25]) add(m, tube(0.2015, 0.012, 20), 0x2e3022, 0, 0, z); add(m, tube(0.2015, 0.05, 20), C.band, 0, 0, -0.55);
  add(m, box(0.004, 0.4, 1.0), 0x2e3022, 0.2, 0, 0.2); add(m, box(0.004, 0.4, 1.0), 0x2e3022, -0.2, 0, 0.2);
  if (wcmd) { add(m, lathe([[0.12, 1.06], [0.13, 1.12], [0.13, 1.45], [0.08, 1.5], [0.002, 1.5]], 16), 0x8d9296); blades(m, 0x7a7f84, 4, Math.PI / 4, 0.12, 0.33, 1.15, 1.46, 1.3, 1.46, 0.012); }
  else blades(m, 0x45492f, 4, Math.PI / 4, 0.12, 0.32, 0.86, 1.12, 1.0, 1.12, 0.012);
  return g;
}
// the Sniper targeting pod: a slim grey body with the stabilised ball window at the front
function tgp() {
  const g = new THREE.Group(), m = new THREE.Group(); m.position.y = -0.22; g.add(m);
  add(m, lathe([[0.13, -0.95], [0.15, -0.9], [0.15, 1.05], [0.11, 1.25], [0.002, 1.32]], 18), 0x7f868c);
  add(m, new THREE.SphereGeometry(0.15, 18, 12), 0x6f767c, 0, 0, -0.98); add(m, new THREE.SphereGeometry(0.075, 12, 8).scale(1, 1, 0.5), 0x1b1d22, 0, -0.04, -1.1);
  for (const z of [0.2, 0.7]) add(m, tube(0.152, 0.012, 18), 0x4a4f55, 0, 0, z); add(m, box(0.03, 0.06, 0.5), 0x5c6268, 0, -0.16, 0.4);
  return g;
}
function ecm() { // AN/ALQ-184 jamming pod
  const g = new THREE.Group(), m = new THREE.Group(); m.position.y = -0.24; g.add(m);
  add(m, lathe([[0.002, -1.45], [0.12, -1.35], [0.2, -1.1], [0.21, -0.6], [0.21, 1.0], [0.17, 1.3], [0.002, 1.42]], 22), 0x8e959b);
  for (const z of [-0.95, 0.85]) add(m, new THREE.SphereGeometry(0.11, 12, 8).scale(1, 0.6, 1.6), 0x7d848a, 0, -0.18, z); add(m, box(0.02, 0.1, 0.4), 0x3b4045, 0, -0.24, 0.2);
  return g;
}
const STORE = {};
// k: 'agm', 'agm1' (the missile alone, in flight), 'lau' | 'lauf' | 'apk' (rocket pods), 'aim9:2'|'aim9:1'|'aim9:0', 'aim9m' (one
// in flight), 'ecm', 'tgp', 'gbu', 'gbu38', 'mk82', 'cbu87', 'cbu103' (hanging; with ':f' the bomb alone, falling), 'rocket'
const MAKE = { agm: () => agm(), agm1: () => agm(false), lau: () => lau131('lau'), lauf: () => lau131('lauf'), apk: () => lau131('apk'), aim9m: sidewinder, ecm, tgp, rocket,
  mk82: () => mk82(), gbu38: () => mk82(true), cbu87: () => cbu(), cbu103: () => cbu(true) };
export function a10Store(k) {
  const fall = k.endsWith(':f'), b0 = fall ? k.slice(0, -2) : k;
  if (b0 === 'gbu') { const g = new THREE.Group(), b = storeMesh('gbu'); b.position.y = fall ? 0 : -0.17; g.add(b); return g; }
  STORE[b0] ||= bakeTree(b0.startsWith('aim9:') ? aim9(+b0.slice(5)) : MAKE[b0](), mats().solid);
  const o = STORE[b0].clone(); if (fall) o.children.forEach(c => c.position.y += 0.2); return o;
}
function rocket() { const m = new THREE.Group(); add(m, lathe([[0.002, -0.55], [0.03, -0.48], [0.035, -0.3], [0.035, 0.52]], 10), 0x7c7f6c); blades(m, 0x55584a, 4, 0, 0.03, 0.09, 0.4, 0.52, 0.46, 0.52, 0.006); return m; }

// ---------- put together; the shapes are shared by every A-10
let HULL = null, GEAR = null, STOW = null, CREW = null; const SIDE_PARTS = {};
export function makeA10(team) {
  const M = mats(), root = new THREE.Group(); root.rotation.order = 'YXZ';
  if (!HULL) { HULL = buildHull(); GEAR = bakeTree(buildGear(), M.solid); STOW = bakeTree(buildStowed(), M.solid); CREW = bakeTree(buildCrew(), M.solid); }
  const part = SIDE_PARTS[team] ||= (() => { const g = HULL.solid.clone(); const marks = buildMarks(team, g); return { solid: bakeTree(g, M.solid), marks }; })();
  const body = new THREE.Group(), sk = new THREE.Mesh(HULL.body, M.body), wg = new THREE.Mesh(HULL.wing, M.wing); sk.castShadow = sk.receiveShadow = wg.castShadow = wg.receiveShadow = true;
  const solid = part.solid.clone(); solid.traverse(o => { if (o.isMesh) o.receiveShadow = true; });
  const glass = new THREE.Mesh(HULL.glass, M.canopy); glass.renderOrder = 2;
  body.add(sk, wg, solid, new THREE.Mesh(part.marks, M.mark[team]), buildPanel(), glass);
  const gearMesh = GEAR.clone(), stowed = STOW.clone(), crew = CREW.clone(); crew.visible = false; body.add(crew, stowed);
  const stores = STATIONS.map(X => { const s = new THREE.Group(); s.position.set(X, stY(X), stZ(X)); return s; });
  // no afterburner on the A-10: an empty flame so the shared code has something to fade
  const flame = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0 })); flame.visible = false;
  root.add(body, gearMesh, ...stores, flame);
  return { root, body, gearMesh, stowed, stores, flame, crew };
}
// where the pilot's eyes are (cockpit view)
export const A10_EYE = new THREE.Vector3(0, 1.32, Z(3.72));
export const A10_GUN = new THREE.Vector3(-0.06, -0.13, Z(-0.05));
