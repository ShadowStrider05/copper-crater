// The MV-22B Osprey tilt-rotor, from the studio's four reference pictures (a six-view sheet, the cockpit, and the
// cabin with the ramp up and down). Same local axes as the jets: +X right, +Y up, -Z forward, wheels 1.9 m below
// the origin. In the tables `x` is metres back from the nose (z = x - 9). 17.8 m long, 25.8 m across the rotors,
// 6.4 m to the rotor hubs with the nacelles up. The cabin is a real room: 7.3 m of floor between the cockpit and
// the ramp, troop seats down both walls, quilted insulation, frames, ducts and lights, round windows; the ramp and
// the upper door open, the nacelles tilt, the proprotors turn. osprey.js flies it and lets people walk around in it.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { bakeTree } from './bake.js';
import { TEAMS } from './data.js';
import { KIT, markTex } from './jetmodel.js';
import { SKIN } from './a10model.js';

const { table, sheet, steps, add, box, tube, lathe, materials } = KIT, { skin, foil, cap } = SKIN;
const Z = x => x - 9;
const C = { grey: 0x8f969d, dark: 0x3b4045, black: 0x0c0d0f, metal: 0x9a9c98, alu: 0xb4b8b9, tire: 0x1a1a19, olive: 0x5a5c3c, oliveD: 0x45472e, red: 0xa2302a, tub: 0x2a2d30, seat: 0x4a4d50, wheel: 0xb9bcb8, panel: 0x6f767c, yellow: 0xd9b032 };

// ---------- the cabin as the walking code sees it (local metres)
export const CAB = {
  floor: -0.95, ceil: 1.12, half: 0.93, aisle: 0.45, // floor height, roof, half width of the cabin, of the aisle between the seats
  z0: -5.1, z1: 2.2, // the forward bulkhead and the ramp's hinge
  cockpit: { z0: -6.35, half: 0.32 }, cockFloor: -0.72, // the cockpit floor is a step up from the cabin's // where you can stand behind the pilots' seats
  rampL: 3.0, rampUp: 0.42, rampLevel: -0.02, // the ramp: length, closed angle (up into the tail), open in flight
  rampDown: -Math.asin(0.9 / 3.0), // open on the ground: its lip on the ground
  seats: [], // the troop seats: { x, z, side }
  btn: new THREE.Vector3(0.84, 0.12, 1.62), // the ramp switch panel on the right wall at the back
  door: { z: -4.55, x: 1.2 }, // the crew door, front right
  pilot: new THREE.Vector3(0.5, -0.72, -6.2), copilot: new THREE.Vector3(-0.5, -0.72, -6.2),
};
for (let i = 0; i < 12; i++) for (const s of [-1, 1]) CAB.seats.push({ x: s * 0.68, z: -4.55 + i * 0.545, side: s });
export const V22_EYE = new THREE.Vector3(0.5, 0.56, -6.3); // the pilot, in the right seat
export const NAC = { x: 7.0, y: 2.18, z: Z(7.65) }; // the nacelles' pivots at the wingtips
export const ROTOR_R = 5.8, HUB = 2.55; // proprotor radius; hub distance along the nacelle from the pivot

// ---------- the fuselage, measured off the six-view sheet
//            x    half width  widest at  top    belly
const BODY = [[0.0, 0.06, -0.62, -0.52, -0.72], [0.15, 0.30, -0.62, -0.30, -0.90], [0.4, 0.52, -0.60, -0.08, -1.04], [0.75, 0.72, -0.56, 0.02, -1.14], [1.2, 0.88, -0.50, 0.22, -1.20],
  [1.8, 1.00, -0.44, 0.62, -1.24], [2.5, 1.10, -0.38, 1.12, -1.26], [3.2, 1.17, -0.32, 1.36, -1.27], [4.0, 1.22, -0.27, 1.43, -1.28], [5.0, 1.24, -0.24, 1.44, -1.28], [11.2, 1.24, -0.22, 1.46, -1.28],
  [12.2, 1.19, -0.15, 1.47, -0.82], [13.2, 1.08, -0.02, 1.48, -0.36], [14.0, 0.96, 0.10, 1.49, 0.12], [15.0, 0.79, 0.35, 1.49, 0.50], [16.0, 0.59, 0.65, 1.48, 0.82], [17.0, 0.37, 0.95, 1.43, 1.04], [17.6, 0.16, 1.08, 1.34, 1.14], [17.8, 0.04, 1.15, 1.26, 1.19]];
const BOD = table(BODY);
const RN = 48, NT = 2.4, NB = 4.2;
// a ring round the fuselage: 0 the right side at its widest, 12 the top, 24 the left side, 36 the belly
const ringAt = x => { const [, w, yw, t, b] = BOD(x); return Array.from({ length: RN }, (_, i) => { const a = i / RN * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), e = s >= 0 ? NT : NB; return [w * Math.sign(c) * Math.abs(c) ** (2 / e), yw + (s >= 0 ? t - yw : yw - b) * Math.sign(s) * Math.abs(s) ** (2 / e), Z(x)]; }); };
export const halfWidthAt = z => BOD(z + 9)[1];
// wing and tail sections { s: out from the middle, h: height, le, te: edges (x), t: thickness / chord }
const WING = [[0.85, 1.90, 6.86, 9.36, 0.21], [2.5, 1.98, 6.82, 9.30, 0.21], [4.5, 2.07, 6.76, 9.22, 0.205], [6.45, 2.16, 6.70, 9.15, 0.2]].map(([s, h, le, te, t]) => ({ s, h, le, te, t }));
const wingAt = table(WING.map(q => [q.s, q.h, q.le, q.te, q.t]));
const STAB = [[0.0, 1.62, 15.95, 17.35, 0.12], [1.5, 1.62, 16.02, 17.31, 0.12], [2.9, 1.62, 16.1, 17.27, 0.11]].map(([s, h, le, te, t]) => ({ s, h, le, te, t }));
const FIN = [[-0.62, 0, 15.95, 17.5, 0.1], [-0.2, 0, 15.98, 17.47, 0.1], [0.7, 0, 16.1, 17.44, 0.1], [1.6, 0, 16.28, 17.4, 0.095], [2.2, 0, 16.45, 17.36, 0.09]].map(([s, h, le, te, t]) => ({ s, h, le, te, t }));
const FIN_X = 2.92;

// ---------- the paint: one sheet for the body (top, belly, both sides, the fins and the nacelles), one for the wings
const PX = 100, BW = 2048, BH = 2048, TOP_C = 140, BOT = 300, SIDE_R = 520, SIDE_L = 830, SIDE_TOP = 1.5, FINV = 1120, NACV = 1420;
const nrm = (u, v, W, H) => [u / W, 1 - v / H];
const UV = {
  top: (x, y, z) => nrm((z + 9.15) * PX, TOP_C + x * PX, BW, BH),
  bot: (x, y, z) => nrm((z + 9.15) * PX, BOT + Math.min(1.8, Math.abs(x)) * PX, BW, BH),
  side: (x, y, z) => nrm((z + 9.15) * PX, (x >= 0 ? SIDE_R : SIDE_L) + (SIDE_TOP - y) * PX, BW, BH),
  fin: o => (x, y, z) => nrm(o + (z - 6.7) * PX, FINV + (3.5 - y) * PX, BW, BH),
};
const WPX = 140, WW = 2048, WH = 1024;
const WUV = { top: (x, y, z) => nrm((z + 2.7) * WPX, 10 + Math.abs(x) * 70, WW, WH), bot: (x, y, z) => nrm(700 + (z + 2.7) * WPX, 10 + Math.abs(x) * 70, WW, WH),
  stop: (x, y, z) => nrm(1400 + (z - 6.8) * WPX, 10 + Math.abs(x) * 140, WW, WH), sbot: (x, y, z) => nrm(1400 + (z - 6.8) * WPX, 520 + Math.abs(x) * 140, WW, WH) };
// the windows, in the paint's own coordinates (cut out of the skin, glazed separately)
const WIN = { ports: [-3.85, -1.45, 0.95], portY: 0.55, portR: 0.19, door: [-4.95, -4.15] };
const zU = z => (z + 9.15) * PX;
function cockpitSideWindows(c, base) {
  // the big side window and the small one behind it (both sides), and the chin window by the pedals
  const yV = y => base + (SIDE_TOP - y) * PX;
  const rr = (z0, y0, z1, y1, r) => { c.beginPath(); c.roundRect(zU(z0), yV(y1), zU(z1) - zU(z0), yV(y0) - yV(y1), r); };
  rr(-7.98, -0.12, -6.62, 1.3, 10); c.fill(); rr(-6.52, 0.05, -5.98, 1.3, 8); c.fill();
  rr(-7.6, -0.66, -6.95, -0.24, 10); c.fill();
}
function windscreen(c) {
  // seen from above: the windscreen's two big panes either side of the middle post, the eyebrow panes behind them
  const yT = x => TOP_C + x * PX;
  for (const s of [-1, 1]) { c.beginPath(); c.rect(zU(-8.3), Math.min(yT(s * 0.025), yT(s * 1.2)), zU(-6.55) - zU(-8.3), Math.abs(yT(s * 1.2) - yT(s * 0.025))); c.fill(); }
}
function windowMask(c, color) { c.fillStyle = color; windscreen(c); for (const base of [SIDE_R, SIDE_L]) { cockpitSideWindows(c, base); for (const z of WIN.ports) { c.beginPath(); c.arc(zU(z), base + (SIDE_TOP - WIN.portY) * PX, WIN.portR * PX, 0, 7); c.fill(); } } c.beginPath(); c.arc(zU(-4.55), SIDE_R + (SIDE_TOP - 0.55) * PX, 0.15 * PX, 0, 7); c.fill(); }
const canvas = (w, h) => { const cv = document.createElement('canvas'); cv.width = w; cv.height = h; return [cv, cv.getContext('2d')]; };
const tex = (cv, srgb = true, aniso = 8) => { const t = new THREE.CanvasTexture(cv); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso; return t; };
function paintBody() {
  const [cv, c] = canvas(BW, BH), [bv, b] = canvas(BW, BH);
  let sd = 11; const R = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
  c.fillStyle = '#676e75'; c.fillRect(0, 0, BW, BH); b.fillStyle = '#808080'; b.fillRect(0, 0, BW, BH);
  c.fillStyle = '#62696f'; c.fillRect(0, 0, BW, 290); // the top a shade darker
  for (let i = 0; i < 1500; i++) { const x = R() * BW, y = R() * BH, r = 8 + R() * 55, g = c.createRadialGradient(x, y, 0, x, y, r), d = R() < 0.6 ? '40,44,50' : '210,214,218'; g.addColorStop(0, `rgba(${d},.06)`); g.addColorStop(1, `rgba(${d},0)`); c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2); }
  const line = (pts, o = {}) => { for (const [x, st, w] of [[c, `rgba(38,42,48,${o.a ?? 0.48})`, o.w || 1.4], [b, '#4c4c4c', 2]]) { x.strokeStyle = st; x.lineWidth = w; x.beginPath(); pts.forEach((p, i) => i ? x.lineTo(...p) : x.moveTo(...p)); if (o.close) x.closePath(); x.stroke(); } };
  const rect = (z0, v0, z1, v1, o) => line([[zU(z0), v0], [zU(z1), v0], [zU(z1), v1], [zU(z0), v1]], { ...o, close: true });
  const rivets = (a, z, n) => { c.fillStyle = 'rgba(44,48,54,.42)'; for (let i = 0; i <= n; i++) { const t = i / n; c.fillRect(a[0] + (z[0] - a[0]) * t - 0.7, a[1] + (z[1] - a[1]) * t - 0.7, 1.4, 1.4); } };
  // sides: frames, stringers, the radome joint, the crew door, emergency hatches, the sponsons' gear doors
  for (const [base, right] of [[SIDE_R, true], [SIDE_L, false]]) {
    const yV = y => base + (SIDE_TOP - y) * PX;
    for (let z = -7.2; z <= 8.2; z += 0.62) { line([[zU(z), yV(1.3)], [zU(z), yV(-1.25)]], { a: 0.26 }); rivets([zU(z) + 3, yV(1.3)], [zU(z) + 3, yV(-1.25)], 60); }
    for (const y of [0.95, 0.55, -0.35, -0.8]) { line([[zU(-6.0), yV(y)], [zU(5.5), yV(y)]], { a: 0.22 }); rivets([zU(-6.0), yV(y) + 3], [zU(5.5), yV(y) + 3], 400); }
    line([[zU(-8.15), yV(1.0)], [zU(-8.15), yV(-1.2)]], { a: 0.6, w: 2 }); // the radome
    if (right) { rect(-4.95, yV(0.98), -4.15, yV(-0.98), { a: 0.75, w: 2.4 }); c.fillStyle = 'rgba(30,32,36,.5)'; c.fillRect(zU(-4.3), yV(0.05), 14, 40); // the crew door and its handle
      c.fillStyle = '#c9a032'; c.fillRect(zU(-4.2), yV(-0.45), 30, 8); c.fillStyle = '#141414'; for (let i = 0; i < 4; i++) c.fillRect(zU(-4.2) + i * 8, yV(-0.45), 4, 8); }
    rect(-0.35, yV(0.9), 0.35, yV(0.15), { a: 0.6 }); // an emergency exit round a porthole
    rect(-2.0, yV(-0.62), 2.9, yV(-1.2), { a: 0.55, w: 1.8 }); line([[zU(0.4), yV(-0.62)], [zU(0.4), yV(-1.2)]], { a: 0.55 }); // sponson and gear doors
    for (const z of [-6.8, -3.0, 4.1, 6.6]) rect(z, yV(0.2), z + 0.35, yV(-0.15), { a: 0.38 }); // access panels
    // little stencils and the rescue arrow
    c.fillStyle = 'rgba(40,44,50,.55)'; for (let i = 0; i < 9; i++) c.fillRect(zU(-6 + i * 1.4), yV(-0.5), 16 + (i % 3) * 6, 3);
    if (right) { c.fillStyle = 'rgba(200,160,40,.75)'; c.beginPath(); c.moveTo(zU(-3.6), yV(0.75)); c.lineTo(zU(-3.2), yV(0.75)); c.lineTo(zU(-3.2), yV(0.82)); c.lineTo(zU(-3.05), yV(0.7)); c.lineTo(zU(-3.2), yV(0.58)); c.lineTo(zU(-3.2), yV(0.65)); c.lineTo(zU(-3.6), yV(0.65)); c.closePath(); c.fill(); }
    // window frames: a dark rim round each cut-out
    c.strokeStyle = 'rgba(30,33,38,.8)'; c.lineWidth = 7; for (const z of WIN.ports) { c.beginPath(); c.arc(zU(z), yV(WIN.portY), WIN.portR * PX + 3, 0, 7); c.stroke(); }
    c.save(); c.lineWidth = 9; c.strokeStyle = 'rgba(46,50,56,.9)'; c.fillStyle = 'rgba(0,0,0,0)'; const tmp = c.fill; c.fill = () => c.stroke(); cockpitSideWindows(c, base); c.fill = tmp; c.restore();
    // exhaust grime trailing back off the wing root
    const g = c.createLinearGradient(zU(1.0), 0, zU(7), 0); g.addColorStop(0, 'rgba(40,40,40,.16)'); g.addColorStop(1, 'rgba(40,40,40,0)'); c.fillStyle = g; c.fillRect(zU(1.0), yV(1.3), zU(7) - zU(1), 40);
  }
  // top: the black anti-glare panel ahead of the windscreen, the wing fairing, walkways and the panels behind the wing
  { const yT = x => TOP_C + x * PX; c.fillStyle = '#2b2e31'; c.beginPath(); c.moveTo(zU(-8.55), yT(-0.6)); c.lineTo(zU(-8.12), yT(-0.92)); c.lineTo(zU(-8.12), yT(0.92)); c.lineTo(zU(-8.55), yT(0.6)); c.fill();
    for (const z of [-5.2, -3.4, 1.0, 2.6, 4.4]) line([[zU(z), yT(-1.2)], [zU(z), yT(1.2)]], { a: 0.35 });
    line([[zU(-6.4), yT(0)], [zU(8.6), yT(0)]], { a: 0.25 }); for (const s of [-1, 1]) line([[zU(-6.4), yT(s * 0.6)], [zU(6.0), yT(s * 0.6)]], { a: 0.3 });
    c.fillStyle = 'rgba(28,30,32,.55)'; for (const s of [-1, 1]) c.fillRect(zU(1.0), yT(s * 0.45) - 9, zU(3.6) - zU(1.0), 18); // walkways
    for (const [z, x] of [[-4.2, 0.0], [2.2, 0.0], [3.4, 0.0], [5.6, 0.0]]) { c.fillStyle = 'rgba(60,64,70,.5)'; c.beginPath(); c.arc(zU(z), yT(x), 9, 0, 7); c.fill(); } }
  // belly: panel lines, the hook, drains
  { for (let z = -7; z <= 2; z += 0.9) line([[zU(z), BOT], [zU(z), BOT + 180]], { a: 0.3 }); line([[zU(-8.0), BOT + 60], [zU(2.0), BOT + 60]], { a: 0.35 }); rect(-1.6, BOT, 0.8, BOT + 45, { a: 0.6 }); }
  // fins (both sides of each): the rudders, a dark de-ice strip along the leading edge
  for (const o of [0, 220]) { const fy = y => FINV + (3.5 - y) * PX, fz = z => o + (z - 6.7) * PX; line([[fz(8.15), fy(3.3)], [fz(8.08), fy(0.6)]], { a: 0.6, w: 2 }); for (const y of [1.2, 2.0, 2.8]) line([[fz(7.6), fy(y)], [fz(8.4), fy(y)]], { a: 0.3 });
    c.fillStyle = 'rgba(60,64,68,.55)'; c.beginPath(); c.moveTo(fz(6.85), fy(0.6)); c.lineTo(fz(7.0), fy(0.6)); c.lineTo(fz(7.5), fy(3.45)); c.lineTo(fz(7.35), fy(3.45)); c.fill(); }
  // nacelles: wrapped round; panel lines along and across, the intake lip, soot at the exhaust end
  { const nv = y => NACV + (y + 3.1) * PX; for (let k = 0; k < 8; k++) line([[k * 212, nv(-3.0)], [k * 212, nv(2.2)]], { a: 0.3 }); for (const y of [-2.2, -1.0, 0.4, 1.4]) line([[0, nv(y)], [1700, nv(y)]], { a: 0.35 });
    for (let k = 0; k < 4; k++) rect(-9.15 + k * 4.2 + 0.4, nv(0.9), -9.15 + k * 4.2 + 1.5, nv(0.1), { a: 0.4 });
    const g = c.createLinearGradient(0, nv(-3.1), 0, nv(-1.6)); g.addColorStop(0, 'rgba(25,25,25,.75)'); g.addColorStop(1, 'rgba(25,25,25,0)'); c.fillStyle = g; c.fillRect(0, nv(-3.1), 1700, nv(-1.6) - nv(-3.1)); }
  // weathering: touched-up panels in a slightly different grey, streaks of dirt run down by the rain and the airflow,
  // and oil and exhaust grime low down and aft
  for (let i = 0; i < 70; i++) { const x = R() * BW, y = R() * BH, w = 30 + R() * 140, h = 20 + R() * 90; c.fillStyle = R() < 0.5 ? 'rgba(150,156,162,.10)' : 'rgba(70,76,82,.10)'; c.fillRect(x, y, w, h); c.strokeStyle = 'rgba(40,44,50,.18)'; c.lineWidth = 1; c.strokeRect(x, y, w, h); }
  for (let i = 0; i < 900; i++) { const x = R() * BW, y = R() * BH, len = 20 + R() * 120, g = c.createLinearGradient(x, y, x + len * 0.25, y + len); g.addColorStop(0, `rgba(45,42,36,${0.05 + R() * 0.08})`); g.addColorStop(1, 'rgba(45,42,36,0)'); c.fillStyle = g; c.fillRect(x, y, 1.5 + R() * 3, len); }
  for (let i = 0; i < 260; i++) { const x = R() * BW, y = R() * BH, r = 2 + R() * 8; c.fillStyle = `rgba(30,28,24,${0.08 + R() * 0.12})`; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); }
  // the windows: cut out of the paint (the glass is its own mesh)
  c.globalCompositeOperation = 'destination-out'; windowMask(c, '#000'); c.globalCompositeOperation = 'source-over';
  const map = tex(cv); return { map, bump: tex(bv, false) };
}
function paintGlassMask() { const [cv, c] = canvas(1024, 1024); c.fillStyle = '#000'; c.fillRect(0, 0, 1024, 1024); c.scale(0.5, 0.5); windowMask(c, '#fff'); return tex(cv, false, 4); }
function paintWing() {
  const [cv, c] = canvas(WW, WH), [bv, b] = canvas(WW, WH);
  let sd = 5; const R = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
  c.fillStyle = '#656c73'; c.fillRect(0, 0, WW, WH); b.fillStyle = '#808080'; b.fillRect(0, 0, WW, WH);
  for (let i = 0; i < 700; i++) { const x = R() * WW, y = R() * WH, r = 8 + R() * 45, g = c.createRadialGradient(x, y, 0, x, y, r), d = R() < 0.55 ? '40,44,50' : '205,210,214'; g.addColorStop(0, `rgba(${d},.06)`); g.addColorStop(1, `rgba(${d},0)`); c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2); }
  const line = (pts, o = {}) => { for (const [x, st, w] of [[c, `rgba(36,40,46,${o.a ?? 0.5})`, o.w || 1.5], [b, '#4a4a4a', 2]]) { x.strokeStyle = st; x.lineWidth = w; x.beginPath(); pts.forEach((p, i) => i ? x.lineTo(...p) : x.moveTo(...p)); x.stroke(); } };
  for (const o of [0, 700]) {
    const P = (x, s) => [o + (Z(x) + 2.7) * WPX, 10 + s * 70], ch = (s, k) => { const [, , le, te] = wingAt(s); return P(le + (te - le) * k, s); };
    for (const k of [0.12, 0.55, 0.7]) line([ch(0.85, k), ch(6.45, k)], { a: 0.38 }); for (const s of [1.6, 2.6, 3.6, 4.6, 5.6]) line([ch(s, 0.03), ch(s, 0.97)], { a: 0.28 });
    // the flaperons: two long surfaces along the trailing edge
    line([ch(1.3, 0.74), ch(6.3, 0.74)], { a: 0.7, w: 2.2 }); for (const s of [1.3, 3.7, 6.3]) line([ch(s, 0.74), ch(s, 1)], { a: 0.7, w: 2.2 });
    if (!o) { c.fillStyle = 'rgba(28,30,32,.5)'; for (const k of [0.25, 0.5]) { const [u, v] = ch(0.9, k); c.fillRect(u, v, 14, 1.4 * 70); } }
  }
  // the tailplane: elevator hinge
  for (const o of [0, 510]) { const P = (z, s) => [1400 + (z - 6.8) * WPX, 10 + o + s * 140]; line([P(Z(16.85), 0.1), P(Z(16.82), 2.85)], { a: 0.65, w: 2 }); }
  return { map: tex(cv), bump: tex(bv, false) };
}
// the cockpit's glass panel: six colour displays, the keypads, standby instruments; the overhead switches
function paintPanel() {
  const W = 1024, H = 1024, [cv, c] = canvas(W, H), [ev, e] = canvas(W, H); e.fillStyle = '#000'; e.fillRect(0, 0, W, H);
  c.fillStyle = '#1d2023'; c.fillRect(0, 0, W, H);
  const screen = (x, y, w, h, draw) => { c.fillStyle = '#3a3f44'; c.fillRect(x - 14, y - 14, w + 28, h + 28); c.fillStyle = '#9aa0a4'; for (let i = 0; i < 5; i++) for (const yy of [y - 11, y + h + 4]) c.fillRect(x + 6 + i * w / 5, yy, 14, 7); for (let i = 0; i < 4; i++) for (const xx of [x - 11, x + w + 4]) c.fillRect(xx, y + 10 + i * h / 4, 7, 14);
    for (const k of [c, e]) { k.fillStyle = '#050906'; k.fillRect(x, y, w, h); k.save(); k.beginPath(); k.rect(x, y, w, h); k.clip(); draw(k, x, y, w, h); k.restore(); } };
  const pfd = (k, x, y, w, h) => { k.fillStyle = '#2d5c8c'; k.fillRect(x, y, w, h * 0.5); k.fillStyle = '#7a5530'; k.fillRect(x, y + h * 0.5, w, h * 0.5); k.strokeStyle = '#fff'; k.lineWidth = 2; for (let i = -2; i <= 2; i++) { k.beginPath(); k.moveTo(x + w * 0.4, y + h * 0.5 + i * 14); k.lineTo(x + w * 0.6, y + h * 0.5 + i * 14); k.stroke(); } k.strokeStyle = '#f0d040'; k.lineWidth = 4; k.beginPath(); k.moveTo(x + w * 0.3, y + h / 2); k.lineTo(x + w * 0.45, y + h / 2); k.lineTo(x + w * 0.5, y + h / 2 + 8); k.lineTo(x + w * 0.55, y + h / 2); k.lineTo(x + w * 0.7, y + h / 2); k.stroke(); k.fillStyle = '#000a'; k.fillRect(x, y, 26, h); k.fillRect(x + w - 26, y, 26, h); k.fillStyle = '#7dff9a'; k.font = '600 13px monospace'; for (let i = 0; i < 6; i++) { k.fillText(String(120 + i * 10), x + 2, y + h - 12 - i * 24); k.fillText(String(1500 + i * 100).slice(0, 3), x + w - 25, y + h - 12 - i * 24); } };
  const nav = (k, x, y, w, h) => { k.strokeStyle = '#46d060'; k.lineWidth = 2; for (const r of [30, 60, 90]) { k.beginPath(); k.arc(x + w / 2, y + h / 2, r, 0, 7); k.stroke(); } k.beginPath(); k.moveTo(x + w / 2, y + 6); k.lineTo(x + w / 2, y + h - 6); k.moveTo(x + 6, y + h / 2); k.lineTo(x + w - 6, y + h / 2); k.stroke(); k.fillStyle = '#e8e8e8'; k.beginPath(); k.moveTo(x + w / 2, y + h / 2 - 10); k.lineTo(x + w / 2 + 7, y + h / 2 + 8); k.lineTo(x + w / 2 - 7, y + h / 2 + 8); k.fill(); k.fillStyle = '#46d060'; k.font = '600 14px monospace'; k.fillText('N', x + w / 2 - 4, y + 16); k.fillText('HSD', x + 6, y + h - 8); };
  const eng = (k, x, y, w, h) => { k.strokeStyle = '#46d060'; k.lineWidth = 3; for (let i = 0; i < 4; i++) { const cx = x + 36 + (i % 2) * (w - 72), cy = y + 40 + Math.floor(i / 2) * 76; k.beginPath(); k.arc(cx, cy, 26, Math.PI * 0.8, Math.PI * 2.2); k.stroke(); k.beginPath(); k.moveTo(cx, cy); k.lineTo(cx + 20, cy - 12); k.stroke(); } k.fillStyle = '#46d060'; k.font = '600 13px monospace'; ['NAC 90', 'TQ 62%', 'NR 104', 'FUEL 9.8'].forEach((t, i) => k.fillText(t, x + 10, y + h - 54 + i * 15)); };
  const radar = (k, x, y, w, h) => { k.strokeStyle = '#46d060'; k.lineWidth = 2; for (const r of [25, 55, 85]) { k.beginPath(); k.arc(x + w / 2, y + h / 2, r, 0, 7); k.stroke(); } for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; k.beginPath(); k.moveTo(x + w / 2, y + h / 2); k.lineTo(x + w / 2 + Math.cos(a) * 90, y + h / 2 + Math.sin(a) * 90); k.stroke(); } k.fillStyle = '#e0e040'; k.fillRect(x + w / 2 + 30, y + h / 2 - 40, 8, 8); };
  // the main panel (top half of the sheet): left PFD, left nav, middle engine page, right nav (radar), right PFD; a small display up top each side
  screen(40, 150, 150, 170, pfd); screen(225, 150, 150, 170, nav); screen(437, 150, 150, 170, eng); screen(649, 150, 150, 170, radar); screen(834, 150, 150, 170, pfd);
  screen(180, 30, 90, 60, (k, x, y, w, h) => { k.fillStyle = '#2d5c8c'; k.fillRect(x, y, w, h / 2); k.fillStyle = '#7a5530'; k.fillRect(x, y + h / 2, w, h / 2); }); screen(754, 30, 90, 60, (k, x, y, w, h) => { k.fillStyle = '#46d060'; k.font = '600 12px monospace'; k.fillText('ICS 1', x + 6, y + 18); k.fillText('UHF 243.0', x + 6, y + 38); });
  const dial = (x, y, r) => { c.fillStyle = '#0d0e0f'; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); c.strokeStyle = '#5c6267'; c.lineWidth = 5; c.stroke(); for (const k of [c, e]) { k.strokeStyle = k === e ? '#3c3c3c' : '#d8d8d8'; k.lineWidth = 2; for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2; k.beginPath(); k.moveTo(x + Math.cos(a) * (r - 4), y + Math.sin(a) * (r - 4)); k.lineTo(x + Math.cos(a) * (r - 10), y + Math.sin(a) * (r - 10)); k.stroke(); } k.lineWidth = 3; k.beginPath(); k.moveTo(x, y); k.lineTo(x + r * 0.55, y - r * 0.35); k.stroke(); } };
  for (const [x, y] of [[512, 380], [440, 400], [584, 400], [120, 400], [904, 400]]) dial(x, y, 28);
  // the keypads (CDUs) for the console, the lower sheet; rows of push buttons and their green screens
  for (const ox of [40, 540]) { screen(ox + 40, 560, 340, 120, (k, x, y) => { k.fillStyle = '#46d060'; k.font = '600 18px monospace'; ['MISSION  1/3', 'WPT 04  LZ HAWK', 'ETE 06:20', 'FUEL 9.8  RES 2.1'].forEach((t, i) => k.fillText(t, x + 10, y + 26 + i * 26)); });
    for (let i = 0; i < 6; i++) for (let k = 0; k < 7; k++) { c.fillStyle = '#8a9094'; c.fillRect(ox + 40 + k * 50, 720 + i * 46, 38, 30); c.fillStyle = '#2a2d30'; c.fillRect(ox + 46 + k * 50, 732 + i * 46, 26, 5); } }
  // switch rows along the edges
  for (let i = 0; i < 40; i++) { c.fillStyle = '#5a6065'; c.fillRect(20 + i * 25, 470, 14, 26); c.fillStyle = '#c6cacc'; c.fillRect(24 + i * 25, 474, 6, 12); }
  for (let i = 0; i < 8; i++) { c.fillStyle = i % 2 ? '#e2b83a' : '#111'; c.fillRect(470 + i * 9, 110, 9, 26); }
  return { map: tex(cv, true, 4), emit: tex(ev, true, 4) };
}
// the quilted cabin insulation: diamond-stitched pads between the frames, grey metal along the bottom of the walls
const LPX = 128, LW = 2048, LH = 512; // along the cabin, round the arch
function paintLining() {
  const [cv, c] = canvas(LW, LH), [bv, b] = canvas(LW, LH);
  c.fillStyle = '#4e524c'; c.fillRect(0, 0, LW, LH); b.fillStyle = '#808080'; b.fillRect(0, 0, LW, LH);
  const q = 18; // diamond spacing in pixels (about 14 cm)
  for (const [k, col, w] of [[c, 'rgba(24,26,24,.75)', 1.6], [b, '#3a3a3a', 3]]) { k.strokeStyle = col; k.lineWidth = w; for (let x = -LH; x < LW + LH; x += q) { k.beginPath(); k.moveTo(x, 0); k.lineTo(x + LH, LH); k.stroke(); k.beginPath(); k.moveTo(x, LH); k.lineTo(x + LH, 0); k.stroke(); } }
  // soft highlights on each pad
  for (let x = 0; x < LW; x += q) for (let y = 0; y < LH; y += q) { const g = c.createRadialGradient(x + q / 2, y + q / 2, 0, x + q / 2, y + q / 2, q * 0.6); g.addColorStop(0, 'rgba(150,156,146,.16)'); g.addColorStop(1, 'rgba(150,156,146,0)'); c.fillStyle = g; c.fillRect(x, y, q, q); }
  // the frames: a dark gap between pads every 0.545 m (the ribs themselves are modelled)
  for (let z = CAB.z0; z < 5.2; z += 0.545) { const u = (z - CAB.z0 + 0.1) * LPX; c.fillStyle = 'rgba(20,22,20,.8)'; c.fillRect(u - 4, 0, 8, LH); b.fillStyle = '#202020'; b.fillRect(u - 4, 0, 8, LH); }
  // the bottom of each wall (v near both ends) is bare grey metal with rivets
  for (const [v0, v1] of [[0, 70], [LH - 70, LH]]) { c.fillStyle = '#6c737a'; c.fillRect(0, v0, LW, v1 - v0); c.fillStyle = 'rgba(30,32,36,.55)'; for (let x = 0; x < LW; x += 9) { c.fillRect(x, v0 + 8, 2, 2); c.fillRect(x, v1 - 10, 2, 2); } }
  // round windows: cut out
  c.globalCompositeOperation = 'destination-out'; c.fillStyle = '#000'; for (const s of [-1, 1]) for (const z of WIN.ports) { c.beginPath(); c.arc((z - CAB.z0 + 0.1) * LPX, liningV(s, WIN.portY) * LH, WIN.portR * LPX * 0.9, 0, 7); c.fill(); } c.globalCompositeOperation = 'source-over';
  c.strokeStyle = '#2b2e30'; c.lineWidth = 9; for (const s of [-1, 1]) for (const z of WIN.ports) { c.beginPath(); c.arc((z - CAB.z0 + 0.1) * LPX, liningV(s, WIN.portY) * LH, WIN.portR * LPX * 0.9 + 4, 0, 7); c.stroke(); }
  return { map: tex(cv, true, 4), bump: tex(bv, false, 4) };
}
// the cabin's inner arch: a flat-sided superellipse from the floor up; v runs 0 (right floor) .. 1 (left floor)
const LN = 28, LE = 3.4, innerRing = (z, half = CAB.half) => Array.from({ length: LN + 1 }, (_, i) => { const a = Math.PI * i / LN, c = Math.cos(a), s = Math.sin(a); return [half * Math.sign(c) * Math.abs(c) ** (2 / LE), CAB.floor + (CAB.ceil - CAB.floor) * Math.abs(s) ** (2 / LE), z]; });
function liningV(side, y) { const r = innerRing(0); let best = 0, bd = 9; r.forEach((p, i) => { if (Math.sign(p[0]) !== side && side) return; const d = Math.abs(p[1] - y); if (d < bd) { bd = d; best = i; } }); return best / LN; }
function paintFloor() {
  const W = 256, H = 2048, [cv, c] = canvas(W, H), mpx = H / 10.4; // across x 1.86 m, along z from z0 to the ramp's lip
  c.fillStyle = '#5d6266'; c.fillRect(0, 0, W, H);
  // the anti-slip treads: dark lengthwise slats down the middle, and the rows of tie-down rings
  c.fillStyle = '#3a3d40'; for (let i = 0; i < 9; i++) c.fillRect(40 + i * 20, 0, 9, H);
  for (let z = 0; z < H; z += mpx * 0.51) for (const x of [22, 128, 234]) { c.fillStyle = '#2a2c2e'; c.fillRect(x - 9, z, 18, 18); c.strokeStyle = '#8a8e90'; c.lineWidth = 2; c.beginPath(); c.arc(x, z + 9, 5, 0, 7); c.stroke(); }
  for (let i = 0; i < 400; i++) { c.fillStyle = `rgba(${Math.random() < 0.5 ? '200,200,190' : '30,30,30'},.08)`; c.fillRect(Math.random() * W, Math.random() * H, 2 + Math.random() * 18, 2 + Math.random() * 6); }
  c.fillStyle = 'rgba(30,32,34,.6)'; for (const k of [0, W - 6]) c.fillRect(k, 0, 6, H);
  const t = tex(cv, true, 4); return t;
}
function paintBlur() { // a turning proprotor: a faint see-through disc, three smeared blade sweeps, the painted tips a ring
  const [cv, c] = canvas(512, 512); c.translate(256, 256);
  for (let r = 40; r < 250; r += 2) { c.strokeStyle = `rgba(150,154,158,${0.07 - r / 9000})`; c.lineWidth = 2.2; c.beginPath(); c.arc(0, 0, r, 0, 7); c.stroke(); }
  for (let k = 0; k < 3; k++) for (let i = 0; i < 40; i++) { const a0 = k * 2.094 + i * 0.012; // each blade: dark at the leading edge, fading round behind it
    c.strokeStyle = `rgba(28,30,32,${0.62 * (1 - i / 40) ** 2.2})`; c.lineWidth = 3; c.beginPath(); c.moveTo(Math.cos(a0) * 40, Math.sin(a0) * 40); c.lineTo(Math.cos(a0 + 0.01) * 236, Math.sin(a0 + 0.01) * 236); c.stroke(); }
  for (let r = 236; r < 254; r += 2) { const a = r > 246 ? 0.22 : 0.14; c.strokeStyle = r > 246 ? `rgba(205,120,80,${a})` : `rgba(225,225,222,${a})`; c.lineWidth = 2; c.beginPath(); c.arc(0, 0, r, 0, 7); c.stroke(); }
  return tex(cv);
}
function teamText(team) { // the side lettering, in the place of "MARINES" on the reference
  const [cv, c] = canvas(512, 128); c.fillStyle = 'rgba(52,56,62,.88)'; c.font = '700 92px "Barlow Condensed","Arial Narrow",sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(TEAMS[team].short.toUpperCase(), 256, 68);
  return tex(cv);
}
let MT = null;
function mats() {
  if (MT) return MT;
  const base = materials(), b = paintBody(), w = paintWing(), p = paintPanel(), l = paintLining();
  // the hull is seen from both sides: from inside (the cockpit) it's dark, like the reference's bare black interior
  const inner = s => { s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n if (!gl_FrontFacing) diffuseColor.rgb = vec3(0.075, 0.08, 0.085);'); };
  const body = new THREE.MeshStandardMaterial({ map: b.map, bumpMap: b.bump, bumpScale: 1, roughness: 0.68, metalness: 0.12, envMap: base.env, envMapIntensity: 0.35, alphaTest: 0.5, side: THREE.DoubleSide });
  body.onBeforeCompile = inner; body.customProgramCacheKey = () => 'v22hull';
  MT = { ...base, body,
    wing: new THREE.MeshStandardMaterial({ map: w.map, bumpMap: w.bump, bumpScale: 1, roughness: 0.7, metalness: 0.12, envMap: base.env, envMapIntensity: 0.35 }),
    glass: new THREE.MeshStandardMaterial({ color: 0x4a5860, roughness: 0.05, metalness: 0.45, envMap: base.env, envMapIntensity: 0.6, transparent: true, opacity: 0.34, depthWrite: false, side: THREE.DoubleSide, alphaMap: paintGlassMask() }),
    panel: new THREE.MeshStandardMaterial({ map: p.map, emissive: 0xffffff, emissiveMap: p.emit, emissiveIntensity: 1.0, roughness: 0.8 }),
    lining: new THREE.MeshStandardMaterial({ map: l.map, bumpMap: l.bump, bumpScale: 1.4, roughness: 0.95, alphaTest: 0.5, side: THREE.BackSide, emissive: 0x161814 }),
    floor: new THREE.MeshStandardMaterial({ map: paintFloor(), roughness: 0.8, metalness: 0.25, emissive: 0x0c0d0e }),
    lamp: new THREE.MeshBasicMaterial({ color: 0xfff4dc }),
    blur: new THREE.MeshBasicMaterial({ map: paintBlur(), transparent: true, depthWrite: false, side: THREE.DoubleSide, opacity: 0 }),
    solidIn: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, metalness: 0.2, envMap: base.env, envMapIntensity: 0.25, emissive: 0x101010 }),
    mark: {}, text: {},
  };
  for (const t of Object.keys(TEAMS)) { MT.mark[t] = new THREE.MeshStandardMaterial({ map: markTex(t, t === 'A' ? '01-68' : '04-12'), transparent: true, opacity: 0.85, roughness: 0.7, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 });
    MT.text[t] = new THREE.MeshStandardMaterial({ map: teamText(t), transparent: true, roughness: 0.7, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 }); }
  return MT;
}

// ---------- the airframe (everything that doesn't move)
function buildHull() {
  const body = [], wing = [], glass = [], g = new THREE.Group();
  const xs = [0, 0.05, 0.15, 0.27, 0.4, 0.56, 0.75, 0.97, 1.2, 1.5, 1.8, 2.15, 2.5, 2.85, 3.2, 3.6, 4.0, 4.5, 5.0, ...steps(5.6, 11.2, 0.7), 11.6, 12.2, 12.7, 13.2, 13.6, 14.0, 14.5, 15.0, 15.5, 16.0, 16.5, 17.0, 17.3, 17.6, 17.75, 17.8];
  const rows = xs.map(ringAt), i112 = xs.indexOf(11.2), i14 = xs.indexOf(14.0), last = xs.length - 1;
  // right side 42..6, top 6..18, left side 18..30, belly 30..42; no belly over the ramp (between 11.2 and 14.0 m)
  body.push(...skin(rows, true, [{ c0: 6, c1: 18, uv: UV.top }, { c0: 42, c1: 6, uv: UV.side }, { c0: 18, c1: 30, uv: UV.side }, { c0: 30, c1: 42, uv: UV.bot, r1: i112 }, { c0: 30, c1: 42, uv: UV.bot, r0: i14 }]));
  body.push(cap(rows[last], UV.side));
  // the glass: the same rings a hair outside the skin, seen only where the windows are cut
  { const gx = xs.filter(x => x <= 12.0), gr = gx.map(x => ringAt(x).map(([X, Y, Zz]) => { const [, , yw] = BOD(x); return [X * 1.004, yw + (Y - yw) * 1.004, Zz]; })), gu = (x, y, z) => { const u = UV.top(x, y, z); return u; };
    const parts = skin(gr, true, [{ c0: 6, c1: 18, uv: gu }, { c0: 42, c1: 6, uv: UV.side }, { c0: 18, c1: 30, uv: UV.side }]);
    for (const p of parts) { const uv = p.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i), uv.getY(i)); } glass.push(...parts); }
  // the sponsons along the lower sides (the main gear and fuel live in them)
  for (const s of [-1, 1]) {
    const sx = steps(6.2, 12.6, 0.3), pr = x => { const t = (x - 6.2) / 6.4, k = Math.min(1, 1.25 * Math.max(0, Math.sin(Math.PI * t)) ** (t < 0.5 ? 0.55 : 0.8)), w0 = BOD(x)[1]; return [[w0 - 0.04, 0.05], [w0 + 0.1 * k, -0.08], [w0 + 0.33 * k, -0.32], [w0 + 0.47 * k, -0.62], [w0 + 0.47 * k, -0.92], [w0 + 0.33 * k, -1.15], [w0 + 0.1 * k, -1.26], [w0 - 0.06, -1.27]]; };
    const sr = sx.map(x => pr(x).map(([X, Y]) => [s * X, Y, Z(x)]));
    body.push(...skin(sr, false, [{ c0: 0, c1: 7, uv: UV.side }]));
    // the wing's fairing on the roof
  }
  { const fx = steps(6.3, 10.9, 0.3), fr = fx.map(x => { const k = Math.max(0, Math.sin(Math.PI * (x - 6.3) / 4.6)) ** 0.6, t = BOD(x)[3]; return [[-1.0, t - 0.08], [-0.95, t + 0.12 * k], [-0.6, t + 0.34 * k], [0, t + 0.42 * k], [0.6, t + 0.34 * k], [0.95, t + 0.12 * k], [1.0, t - 0.08]].map(([X, Y]) => [X, Y, Z(x)]); });
    body.push(...skin(fr, false, [{ c0: 0, c1: 6, uv: UV.top }])); }
  // the wings (forward-swept a little, with dihedral), the tailplane and the twin fins
  for (const s of [-1, 1]) {
    const w = foil(WING, (sp, h, x) => [s * sp, h, Z(x)], 0.03), n = w[0].length, half = (n - 1) / 2;
    wing.push(...skin(w, false, [{ c0: 0, c1: half, uv: WUV.top }, { c0: half, c1: n - 1, uv: WUV.bot }]));
    const t = foil(STAB, (sp, h, x) => [s * sp, h, Z(x)], 0);
    wing.push(...skin(t, false, [{ c0: 0, c1: half, uv: WUV.stop }, { c0: half, c1: n - 1, uv: WUV.sbot }]));
    const f = foil(FIN, (sp, off, x) => [s * FIN_X + off, 1.62 + sp, Z(x)], 0), o = s < 0 ? 0 : 220;
    body.push(...skin(f, false, [{ c0: 0, c1: n - 1, uv: UV.fin(o) }]), cap(f[f.length - 1], UV.fin(o)), cap(f[0], UV.fin(o)));
    // flaperon hinge fairings under the wing, the wing's end rib where the nacelle turns
    for (const sp of [1.8, 3.4, 5.0]) { const [, h, , te] = wingAt(sp); add(g, box(0.07, 0.12, 0.6), 0x80878e, s * sp, h - 0.2, Z(te - 0.2)); }
    const [, h, le, te] = wingAt(6.45); add(g, box(0.1, 0.42, te - le - 0.2), 0x6b7279, s * 6.5, h, Z((le + te) / 2));
    // navigation light on the wing's end; the formation light strip
    add(g, box(0.06, 0.06, 0.14), s < 0 ? 0xff2a1c : 0x1cff5a, s * 6.48, h + 0.25, Z(le + 0.2));
    add(g, box(0.02, 0.05, 0.6), 0xc8d0a0, s * (BOD(6.0)[1] + 0.005), 1.0, Z(6.6));
    // the crashworthy steps and the strakes along the cabin
    add(g, box(0.05, 0.08, 4.6), 0x7c838a, s * (BOD(8.5)[1] + 0.03), -0.1, Z(8.6));
  }
  // the wing's middle where it sits on the fairing
  { const mid = foil([{ s: -0.85, h: 1.90, le: 6.86, te: 9.36, t: 0.21 }, { s: 0.85, h: 1.90, le: 6.86, te: 9.36, t: 0.21 }], (sp, h, x) => [sp, h, Z(x)], 0.03), n = mid[0].length, half = (n - 1) / 2;
    wing.push(...skin(mid, false, [{ c0: 0, c1: half, uv: WUV.top }, { c0: half, c1: n - 1, uv: WUV.bot }])); }
  // the nose: the refuelling probe on the right, the FLIR turret under the chin, pitot probes, antennas
  { add(g, tube(0.05, 2.1, 10, 0.04), 0x8a9096, 0.56, -0.18, Z(0.75), 0.03, 0.04); add(g, tube(0.09, 0.24, 14, 0.06), 0x6d7378, 0.52, -0.21, Z(-0.38), 0.03, 0.04); add(g, new THREE.TorusGeometry(0.062, 0.016, 6, 14), 0x2a2c2e, 0.515, -0.215, Z(-0.5));
    add(g, new THREE.SphereGeometry(0.22, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI), 0x3a3f44, 0, -1.08, Z(1.4)); add(g, new THREE.CircleGeometry(0.08, 14).rotateY(Math.PI), 0x162024, 0, -1.2, Z(1.21));
    for (const s of [-1, 1]) add(g, tube(0.012, 0.35, 6), C.metal, s * 0.6, -0.25, Z(0.75), 0, -s * 0.3);
    add(g, box(0.02, 0.26, 0.34), C.dark, 0, 1.42, Z(11.2), -0.25); add(g, box(0.02, 0.18, 0.3), C.dark, 0, -1.3, Z(6.2), 0.25); add(g, box(0.02, 0.22, 0.3), C.dark, 0, 1.45, Z(14.2), -0.25);
    // the cabin roof: the engine-out cross-shaft fairing behind the wing and the two cooling scoops
    add(g, box(0.5, 0.18, 1.4), 0x8d949b, 0, BOD(11.2)[3] + 0.05, Z(11.0)); for (const s of [-1, 1]) add(g, box(0.18, 0.14, 0.5), 0x7f868d, s * 0.5, BOD(11.6)[3] + 0.06, Z(11.6));
    // the tail light and the IR jammers
    add(g, box(0.08, 0.06, 0.08), 0xf4f4f4, 0, 1.22, Z(17.8)); for (const s of [-1, 1]) add(g, new THREE.SphereGeometry(0.1, 10, 8), 0x2c3034, s * 0.98, 0.3, Z(14.6)); }
  // the flare dispensers on the sponsons
  for (const s of [-1, 1]) for (let i = 0; i < 3; i++) add(g, box(0.04, 0.12, 0.18), 0x2c3034, s * 1.62, -0.75, Z(11.2 + i * 0.22));
  return { body: mergeGeometries(body), wing: mergeGeometries(wing), glass: mergeGeometries(glass), solid: g };
}

// ---------- the inside: cabin and cockpit
function buildCabin() {
  const g = new THREE.Group(), lin = [];
  // the lining from the bulkhead to the ramp, then on into the tail over the ramp (narrowing with the hull)
  const lz = [...steps(CAB.z0, CAB.z1, 0.545 / 2), ...steps(CAB.z1 + 0.35, 4.9, 0.35)];
  const lrows = lz.map(z => innerRing(z, Math.min(CAB.half, halfWidthAt(z) - 0.24)));
  const luv = (x, y, z) => [(z - CAB.z0 + 0.1) * LPX / LW, 0];
  const lg = skin(lrows, false, [{ c0: 0, c1: LN, uv: luv }])[0];
  { const uv = lg.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - (i % (LN + 1)) / LN); } lin.push(lg);
  // the frames: a band round the arch at every 0.545 m
  for (let z = CAB.z0 + 0.445; z < 4.8; z += 0.545) { const hh = Math.min(CAB.half, halfWidthAt(z) - 0.24) - 0.05, a = innerRing(z, hh).map(([X, Y]) => [X, Y + (Y > 0 ? -0.04 : 0), z]), b = a.map(([X, Y]) => [X, Y, z + 0.07]);
    add(g, sheet([a, b], [0, 0, 1]), 0x6a7177); add(g, sheet([a.map(([X, Y, Zz]) => [X * 1.05, Y, Zz]), a], [0, 0, -1]), 0x5d6369); add(g, sheet([b, b.map(([X, Y, Zz]) => [X * 1.05, Y, Zz])], [0, 0, 1]), 0x5d6369); }
  // the floor: one textured plate (the ramp has its own)
  const fl = new THREE.PlaneGeometry(CAB.half * 2, CAB.z1 - (-7.7)).rotateX(-Math.PI / 2).translate(0, CAB.floor, (CAB.z1 - 7.7) / 2);
  // the ceiling: two big air ducts in the upper corners, cable runs and trays, light tubes
  for (const s of [-1, 1]) {
    add(g, tube(0.068, CAB.z1 + 0.3 - CAB.z0, 12), 0x9a9fa2, s * 0.5, 0.96, (CAB.z0 + CAB.z1 + 0.3) / 2);
    for (let z = CAB.z0 + 0.3; z < CAB.z1; z += 1.1) add(g, tube(0.076, 0.05, 12), 0x6a6f72, s * 0.5, 0.96, z);
    for (const dx of [0.14, 0.2]) add(g, tube(0.007, CAB.z1 - CAB.z0, 5), 0x3a3c3d, s * dx, 1.08, (CAB.z0 + CAB.z1) / 2);
    add(g, box(0.16, 0.03, CAB.z1 - CAB.z0), 0x555b60, s * 0.7, 0.55, (CAB.z0 + CAB.z1) / 2); // the cable tray along the wall
    for (const dx of [0.0, 0.025, 0.05]) add(g, tube(0.01, CAB.z1 - CAB.z0, 5), [0xb08a2a, 0x2a2a2a, 0x6a6a6a][Math.round(dx * 40)], s * (0.66 + dx), 0.58, (CAB.z0 + CAB.z1) / 2);
    // the seat-back rail along each wall
    add(g, tube(0.022, 6.6, 8), C.alu, s * 0.86, 0.32, -1.3);
  }
  // the troop seats: olive canvas on aluminium frames, red belts on a couple of them
  for (const [i, st] of CAB.seats.entries()) {
    const s = st.side, x = st.x, z = st.z, red = (i >> 1) % 6 === 2;
    add(g, box(0.4, 0.03, 0.44), C.olive, x, -0.5, z); add(g, box(0.38, 0.02, 0.06), C.oliveD, x - s * 0.18, -0.48, z, 0, 0, 0.2);
    add(g, box(0.03, 0.72, 0.44), C.olive, s * 0.85, -0.12, z, 0, 0, s * 0.08); // the back: canvas hanging from the rail
    for (const dz of [-0.14, 0.14]) add(g, box(0.035, 0.62, 0.045), red ? C.red : C.oliveD, s * 0.835, -0.12, z + dz, 0, 0, s * 0.08);
    for (const dz of [-0.2, 0.2]) { add(g, tube(0.014, 0.44, 6).rotateX(Math.PI / 2), C.alu, x - s * 0.18, -0.73, z + dz); add(g, tube(0.012, 0.45, 6), C.alu, x, -0.52, z + dz, 0, Math.PI / 2); const br = add(g, tube(0.01, 0.6, 5).rotateX(Math.PI / 2), C.alu, x - s * 0.02, -0.75, z + dz, 0, 0, -s * 0.75); void br; }
    add(g, tube(0.012, 0.44, 6), C.alu, x - s * 0.19, -0.52, z); // front bar
    add(g, box(0.08, 0.02, 0.12), red ? C.red : 0x2c2e22, x - s * 0.05, -0.47, z); // the buckle
  }
  // the forward bulkhead with its doorway into the cockpit, the electrical panels each side of it
  { const bz = CAB.z0; add(g, box(0.5, 1.97, 0.06), 0x5f666c, 0.68, 0.035, bz); add(g, box(0.5, 1.97, 0.06), 0x5f666c, -0.68, 0.035, bz); add(g, box(0.86, 0.08, 0.06), 0x5f666c, 0, 0.98, bz);
    for (const s of [-1, 1]) { add(g, box(0.36, 0.7, 0.08), 0x3d4247, s * 0.68, 0.25, bz + 0.06); for (let i = 0; i < 12; i++) add(g, box(0.035, 0.035, 0.03), i % 5 ? 0x1a1a1a : 0xa03028, s * (0.56 + (i % 4) * 0.08), 0.42 - Math.floor(i / 4) * 0.16, bz + 0.11);
      add(g, box(0.06, 0.24, 0.05), 0x1c1d1e, s * 0.84, -0.3, bz + 0.08); add(g, box(0.28, 0.4, 0.06), 0x50575c, s * 0.68, -0.55, bz + 0.07); } }
  // the ramp switch panel at the back on the right: yellow-and-black guard, the big UP / DOWN switch
  { const p = CAB.btn; add(g, box(0.05, 0.3, 0.24), 0x2b2e31, p.x + 0.04, p.y, p.z); add(g, box(0.02, 0.26, 0.2), C.yellow, p.x, p.y, p.z); for (let i = 0; i < 4; i++) add(g, box(0.022, 0.03, 0.2), 0x111111, p.x - 0.002, p.y - 0.09 + i * 0.065, p.z);
    add(g, box(0.05, 0.08, 0.08), 0xc0302a, p.x - 0.03, p.y + 0.02, p.z); add(g, box(0.03, 0.05, 0.05), 0x2bb040, p.x - 0.02, p.y - 0.08, p.z + 0.06); }
  // fire extinguisher and first-aid kit by the bulkhead; a cargo winch box at the back
  add(g, tube(0.07, 0.42, 12).rotateX(Math.PI / 2), 0xb32820, -0.82, -0.3, CAB.z0 + 0.25); add(g, box(0.3, 0.2, 0.08), 0x3c5a3a, 0.83, 0.5, CAB.z0 + 0.4);
  add(g, box(0.5, 0.35, 0.45), 0x464b50, 0, -0.77, -4.85);
  // the lights: fluorescent tubes in the roof (lit, so not baked with the rest)
  const lamps = [];
  for (let z = CAB.z0 + 0.9; z < CAB.z1; z += 1.8) for (const s of [-1, 1]) lamps.push(new THREE.BoxGeometry(0.08, 0.03, 0.62).translate(s * 0.28, CAB.ceil - 0.06, z));
  lamps.push(new THREE.BoxGeometry(0.06, 0.02, 0.3).translate(0, 0.96, -5.45));
  return { g, lining: mergeGeometries(lin), floor: fl, lamps: mergeGeometries(lamps) };
}
// the cockpit: seats, the glass panel and glareshield, the centre pedestal with its keypads and thrust levers, the
// centre sticks and pedals, the overhead panel, side consoles, mirrors
function buildCockpit() {
  const g = new THREE.Group(), C2 = 0x25282b, F = CAB.cockFloor;
  for (const s of [-1, 1]) {
    const x = s * 0.5, z = -6.2;
    add(g, box(0.56, 0.24, 0.56), 0x2c2f32, x, F + 0.12, z); add(g, box(0.5, 0.12, 0.5), C.seat, x, F + 0.3, z); add(g, box(0.48, 0.1, 0.46), 0x55585b, x, F + 0.4, z + 0.02);
    add(g, box(0.5, 0.82, 0.14), C.seat, x, F + 0.84, z + 0.3, 0.12); add(g, box(0.36, 0.26, 0.14), 0x46494c, x, F + 1.36, z + 0.36, 0.12);
    for (const dx of [-0.14, 0.14]) add(g, box(0.06, 0.7, 0.02), C.olive, x + dx, F + 0.86, z + 0.21, 0.12); add(g, box(0.06, 0.02, 0.42), C.olive, x, F + 0.46, z - 0.02); add(g, new THREE.CylinderGeometry(0.06, 0.06, 0.03, 14), 0xa4a8aa, x, F + 0.74, z + 0.2);
    for (const dx of [-0.27, 0.27]) add(g, box(0.06, 0.95, 0.1), 0x34373a, x + dx, F + 0.62, z + 0.26, 0.12);
    // centre stick (the V-22 has a stick between the knees) and the pedals
    add(g, tube(0.022, 0.5, 8).rotateX(Math.PI / 2), 0x18191a, x, F + 0.22, z - 0.5, -0.25); add(g, box(0.05, 0.13, 0.06), 0x111213, x, F + 0.5, z - 0.57); add(g, box(0.16, 0.05, 0.14), C2, x, F + 0.02, z - 0.5);
    for (const dx of [-0.13, 0.13]) add(g, box(0.09, 0.2, 0.04), 0x3a3d40, x + dx, F + 0.12, z - 0.92, -0.5);
    // side consoles under the side windows, the outboard thrust lever
    add(g, box(0.22, 0.42, 1.1), C2, s * 0.84, F + 0.21, -6.55); for (let i = 0; i < 10; i++) add(g, box(0.03, 0.02, 0.03), i % 4 ? 0xc0c4c6 : 0xd8b030, s * (0.79 + (i % 2) * 0.08), F + 0.43, -6.95 + Math.floor(i / 2) * 0.16);
    add(g, box(0.06, 0.26, 0.22), 0x2e3134, s * 0.72, F + 0.55, -6.72);
    // the mirrors up by the windscreen's corners
    add(g, box(0.26, 0.09, 0.02), 0x1d2022, s * 0.64, 0.78, -6.9, -0.25, s * 0.3); add(g, box(0.22, 0.065, 0.005), 0x6a8a78, s * 0.64, 0.78, -6.888, -0.25, s * 0.3);
  }
  // the panel: glareshield on top, the glass faces (their own material, added in makeV22), the floor under it all
  add(g, box(1.38, 0.04, 0.26), 0x16181a, 0, 0.45, -7.1); add(g, box(1.42, 0.6, 0.1), C2, 0, 0.17, -7.07, -0.15); add(g, box(1.55, 0.34, 0.1), C2, 0, -0.27, -7.0, 0.25); add(g, box(1.7, 0.06, 2.3), 0x1f2224, 0, F - 0.03, -6.5);
  add(g, box(1.6, F - CAB.floor, 0.06), 0x2a2d30, 0, (F + CAB.floor) / 2, -5.36); // the step down into the cabin
  // the centre pedestal: keypads (textured too), the two thrust control levers, the nacelle thumbwheel
  add(g, box(0.42, 0.58, 1.15), C2, 0, F + 0.29, -6.55); add(g, box(0.4, 0.02, 1.1), 0x2e3236, 0, F + 0.585, -6.55);
  for (const dx of [-0.06, 0.06]) { add(g, box(0.03, 0.2, 0.08), 0x4a4e52, dx, F + 0.68, -6.25, -0.4); add(g, box(0.08, 0.06, 0.1), 0x111111, dx, F + 0.78, -6.3); }
  // overhead panel: two rows of switch blocks and the big engine knobs
  add(g, box(0.86, 0.08, 1.2), C2, 0, 1.02, -6.0); for (let i = 0; i < 36; i++) add(g, box(0.025, 0.04, 0.025), i % 7 ? 0xc0c4c6 : 0xd04030, -0.36 + (i % 12) * 0.065, 0.97, -6.45 + Math.floor(i / 12) * 0.35);
  for (const s of [-1, 1]) { add(g, new THREE.CylinderGeometry(0.035, 0.035, 0.05, 12), 0xe0e0e0, s * 0.16, 0.96, -5.6); add(g, box(0.12, 0.012, 0.12), C.yellow, s * 0.16, 0.985, -5.6); }
  return g;
}
// the pilot (shown from outside when someone flies it)
function buildCrew() {
  const g = new THREE.Group(), x = 0.5, z = -6.2, F = CAB.cockFloor;
  add(g, box(0.42, 0.52, 0.28), 0x4b5138, x, F + 0.74, z + 0.05, 0.1); add(g, new THREE.SphereGeometry(0.14, 16, 12), 0x5a5f48, x, F + 1.2, z + 0.02).scale.set(0.95, 1, 1.12); add(g, box(0.22, 0.09, 0.04), 0x15181c, x, F + 1.2, z - 0.13);
  for (const s of [-1, 1]) { add(g, box(0.1, 0.1, 0.42), 0x4b5138, x + s * 0.2, F + 0.66, z - 0.2, 0.4); add(g, box(0.13, 0.13, 0.5), 0x4b5138, x + s * 0.12, F + 0.44, z - 0.3, -0.05); }
  return g;
}
// the landing gear: twin nose wheels, twin mains out of the sponsons
function buildGear() {
  const g = new THREE.Group(), wheel = (r, w, x, y, z) => { add(g, tube(r, w, 20).rotateY(Math.PI / 2), C.tire, x, y, z); add(g, tube(r * 0.58, w + 0.02, 16).rotateY(Math.PI / 2), C.wheel, x, y, z); add(g, tube(r * 0.18, w + 0.06, 10).rotateY(Math.PI / 2), 0x6a6e70, x, y, z); };
  const nz = Z(1.75); add(g, tube(0.055, 0.85, 10).rotateX(Math.PI / 2), C.metal, 0, -1.2, nz); add(g, box(0.36, 0.06, 0.1), C.metal, 0, -1.6, nz); for (const s of [-1, 1]) wheel(0.28, 0.17, s * 0.19, -1.62, nz);
  add(g, box(0.04, 0.6, 0.05), 0x5a5e62, 0, -1.25, nz + 0.25, -0.5);
  for (const s of [-1, 1]) { const mx = s * 1.55, mz = Z(9.7); add(g, tube(0.08, 0.7, 10).rotateX(Math.PI / 2), C.metal, mx, -1.2, mz); add(g, box(0.62, 0.08, 0.12), C.metal, mx, -1.52, mz); for (const d of [-0.2, 0.2]) wheel(0.36, 0.22, mx + d, -1.54, mz);
    add(g, box(0.05, 0.6, 0.05), 0x5a5e62, mx - s * 0.2, -1.1, mz - 0.3, 0.5); add(g, box(0.02, 0.5, 0.9), 0x8d949b, s * 1.74, -1.45, Z(9.7)); } // the sponson door, open
  add(g, box(0.02, 0.4, 0.7), 0x8d949b, 0.22, -1.32, nz); add(g, box(0.02, 0.4, 0.7), 0x8d949b, -0.22, -1.32, nz);
  return g;
}
// the gun pods: one each side of the lower nose on a short pylon, a rotary 30 mm gun in each (barrels out front)
export const GUN_POD = { x: 1.02, y: -0.88, zMuzzle: -8.55 };
function buildGuns() {
  const g = new THREE.Group();
  for (const s of [-1, 1]) {
    const x = s * GUN_POD.x, y = GUN_POD.y;
    add(g, box(0.3, 0.12, 1.3), 0x4a4f54, s * 0.86, y + 0.12, -6.4); // the pylon
    add(g, tube(0.17, 2.0, 16), 0x5b6066, x, y, -6.75); // the pod
    add(g, new THREE.SphereGeometry(0.17, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2), 0x5b6066, x, y, -5.75); // its rounded back
    add(g, tube(0.1, 0.08, 14), 0x2b2e31, x, y, -7.78);
    for (let i = 0; i < 7; i++) { const a = i / 7 * Math.PI * 2; add(g, tube(0.022, 0.8, 8), 0x202224, x + Math.cos(a) * 0.065, y + Math.sin(a) * 0.065, -8.15); }
  }
  return g;
}
function buildStowed() { const g = new THREE.Group(); add(g, box(0.42, 0.02, 0.8), 0x8d949b, 0, -1.215, Z(1.75)); for (const s of [-1, 1]) add(g, box(0.02, 0.62, 1.0), 0x8d949b, s * 1.71, -0.85, Z(9.7)); return g; }
// the ramp (its hinge at the group's origin; it lies along +z) and the upper door (hinged at the top)
function buildRamp() {
  const g = new THREE.Group(), L = CAB.rampL, W = 1.82;
  add(g, box(W, 0.04, L), 0x5d6266, 0, -0.02, L / 2); // the deck
  for (let i = 0; i < 9; i++) add(g, box(0.09, 0.03, L - 0.2), 0x3a3d40, -0.6 + i * 0.15, 0.01, L / 2); // treads
  for (const s of [-1, 1]) { add(g, box(0.06, 0.2, L), 0x6c737a, s * (W / 2 - 0.03), 0.06, L / 2); add(g, box(0.36, 0.03, 0.7), 0x7a8086, s * 0.5, 0.0, L + 0.3); } // side rails; the toes that rest on the ground
  // the underside: the hull's skin carried on round the ramp (grey), its frames
  add(g, box(W + 0.24, 0.05, L), C.grey, 0, -0.2, L / 2); for (let i = 1; i < 5; i++) add(g, box(W, 0.14, 0.05), 0x5e646a, 0, -0.11, i * L / 5);
  // hydraulic jacks to the walls
  for (const s of [-1, 1]) add(g, tube(0.03, 1.2, 8), 0x9aa0a4, s * 0.82, 0.25, 0.8, 0.5);
  const door = new THREE.Group(); const dh = 0.95;
  add(door, box(1.7, dh, 0.06), 0x5e646a, 0, -dh / 2, 0); add(door, box(1.85, dh + 0.1, 0.04), C.grey, 0, -dh / 2, 0.05); for (let i = 0; i < 3; i++) add(door, box(1.6, 0.05, 0.05), 0x4a5056, 0, -0.2 - i * 0.28, -0.04);
  return { ramp: g, door };
}
// a proprotor: three twisted, tapered blades with orange tips and a white band, on a hub with its pitch links
function buildRotor(dir) {
  const g = new THREE.Group();
  const blade = new THREE.Group(), sec = r => { const k = (r - 0.45) / (ROTOR_R - 0.45), ch = 0.78 - k * 0.3, tw = (0.75 - k * 0.68) * dir, th = 0.09 - k * 0.06, pts = [[-0.25, 0], [-0.12, 0.6], [0.2, 1], [0.6, 0.6], [0.75, 0], [0.6, -0.4], [0.2, -0.5], [-0.12, -0.35]];
    return pts.map(([a, t]) => { const cx = a * ch - ch * 0.25, cy = t * th * 0.5, c = Math.cos(tw), s = Math.sin(tw); return [r, cx * s + cy * c + r * 0.03, cx * c - cy * s]; }); };
  const bands = [[0.45, 4.95, 0x4a5055], [4.95, 5.12, 0xd8d8d4], [5.12, 5.42, 0x4a5055], [5.42, ROTOR_R, 0xc0562e]];
  for (const [a, b, col] of bands) { const rs = steps(a, b, 0.35), rows = rs.map(sec); rows.forEach(r => r.push(r[0])); add(blade, sheet(rows, [0, 1, 0]), col); add(blade, sheet([rows[rows.length - 1], rows[rows.length - 1].map(() => [b, b * 0.03, 0])], [1, 0, 0]), col); }
  add(blade, tube(0.07, 0.5, 10).rotateY(Math.PI / 2), 0x5a6066, 0.35, 0, 0); // the cuff where it meets the hub
  for (let i = 0; i < 3; i++) { const b = blade.clone(); b.rotation.y = i * Math.PI * 2 / 3; g.add(b); add(g, box(0.05, 0.25, 0.05), 0x8a9095, Math.cos(-i * 2.094) * 0.3, -0.12, Math.sin(-i * 2.094) * 0.3); }
  add(g, new THREE.CylinderGeometry(0.34, 0.4, 0.3, 18), 0x5e6469, 0, -0.1, 0); add(g, new THREE.CylinderGeometry(0.08, 0.12, 0.5, 10), 0x3b4045, 0, -0.35, 0);
  return g;
}
// a nacelle (pivot at the origin, the rotor end up +Y): the engine body, intake scoop, exhaust, the spinner
function nacelleGeo(s) {
  const prof = [[0.04, -3.05], [0.32, -3.02], [0.48, -2.85], [0.58, -2.4], [0.64, -1.7], [0.66, -0.7], [0.65, 0.4], [0.61, 1.25], [0.55, 1.85], [0.5, 2.2]];
  const g = new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 40), p = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) { p.setX(i, p.getX(i) * 0.86); uv.setXY(i, ...nrm((s < 0 ? 0 : 850) + uv.getX(i) * 840, NACV + (p.getY(i) + 3.1) * PX, BW, BH)); }
  g.computeVertexNormals(); return g;
}
function buildNacelle(s) {
  const g = new THREE.Group();
  // the spinner on the front, the exhausts at the back with their grilles, the intake scoop (outboard side)
  add(g, lathe([[0.5, 2.2], [0.47, 2.45], [0.38, 2.7], [0.22, 2.92], [0.04, 3.05]], 24).rotateX(-Math.PI / 2), 0x868d93);
  add(g, new THREE.CircleGeometry(0.34, 20).rotateX(Math.PI / 2), 0x121314, 0, -3.04, 0); for (let i = 0; i < 7; i++) add(g, box(0.6, 0.02, 0.03), 0x2a2c2e, 0, -3.03, -0.27 + i * 0.09);
  add(g, box(0.34, 0.6, 0.36), 0x8a9197, s * 0.5, 1.25, 0.15); add(g, box(0.02, 0.44, 0.24), 0x141516, s * 0.68, 1.3, 0.15);
  // the tilting joint: a drum where the nacelle meets the wing, the fixed fairing over it
  add(g, new THREE.CylinderGeometry(0.42, 0.42, 0.3, 20).rotateZ(Math.PI / 2), 0x6c737a, -s * 0.58, 0, 0);
  // panel seams and a white anti-collision light near the spinner
  add(g, box(0.05, 0.05, 0.08), 0xf2f2f2, s * 0.58, 1.9, 0); add(g, box(0.03, 3.0, 0.03), 0x7f868d, 0, -0.5, 0.64);
  return g;
}
function buildMarks(team) {
  const dec = [], text = [];
  const decal = (w, h, u0, v0, u1, v1) => { const p = new THREE.PlaneGeometry(w, h), t = p.attributes.uv; for (let i = 0; i < 4; i++) t.setXY(i, t.getX(i) ? u1 : u0, 1 - (t.getY(i) ? v0 : v1)); return p.toNonIndexed(); };
  for (const s of [-1, 1]) {
    const z1 = 3.3, w1 = halfWidthAt(z1); dec.push(decal(0.78, 0.78, 0, 0, 0.5, 0.5).rotateY(s * Math.PI / 2).translate(s * (w1 + 0.015), 0.62, z1));
    dec.push(decal(1.0, 1.0 * 0.95, 0.51, 0.02, 0.99, 0.49).rotateY(s * Math.PI / 2).translate(s * (FIN_X + 0.065), 2.75, 7.9));
    const z2 = 5.6, w2 = halfWidthAt(z2); text.push(new THREE.PlaneGeometry(1.7, 0.42).rotateY(s * Math.PI / 2).translate(s * (w2 + 0.02), 0.9, z2 + (s > 0 ? 0 : 0)));
  }
  const [, h] = wingAt(4.4); dec.push(decal(1.3, 1.3, 0, 0, 0.5, 0.5).rotateX(-Math.PI / 2).translate(-4.4, h + 0.25, Z(8.1)), decal(1.3, 1.3, 0, 0, 0.5, 0.5).rotateX(Math.PI / 2).translate(4.4, h - 0.24, Z(8.1)));
  return { marks: mergeGeometries(dec), text: mergeGeometries(text.map(t => t.toNonIndexed())) };
}

// ---------- put together; the shapes are shared by every Osprey
let GUNS = null, HULL = null, CABIN = null, GEAR = null, STOW = null, CREW = null, COCK = null, NACG = {}, ROT = {}; const SIDE_PARTS = {};
export function makeV22(team) {
  const M = mats(), root = new THREE.Group(); root.rotation.order = 'YXZ';
  if (!HULL) { HULL = buildHull(); CABIN = buildCabin(); GEAR = bakeTree(buildGear(), M.solid); STOW = bakeTree(buildStowed(), M.solid); CREW = bakeTree(buildCrew(), M.solid); COCK = bakeTree(buildCockpit(), M.solidIn);
    CABIN.solid = bakeTree(CABIN.g, M.solidIn); for (const s of [-1, 1]) { NACG[s] = { skin: nacelleGeo(s), solid: bakeTree(buildNacelle(s), M.solid) }; ROT[s] = bakeTree(buildRotor(s), M.solid); }
    const r = buildRamp(); CABIN.ramp = bakeTree(r.ramp, M.solid); CABIN.door = bakeTree(r.door, M.solid); }
  const part = SIDE_PARTS[team] ||= (() => { const solid = bakeTree(HULL.solid, M.solid), mk = buildMarks(team); return { solid, ...mk }; })();
  const body = new THREE.Group(), sk = new THREE.Mesh(HULL.body, M.body), wg = new THREE.Mesh(HULL.wing, M.wing); sk.castShadow = sk.receiveShadow = wg.castShadow = wg.receiveShadow = true;
  sk.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: M.body.map, alphaTest: 0.5 });
  const solid = part.solid.clone(); solid.traverse(o => { if (o.isMesh) o.receiveShadow = true; });
  const glass = new THREE.Mesh(HULL.glass, M.glass); glass.renderOrder = 2;
  const lining = new THREE.Mesh(CABIN.lining, M.lining), floor = new THREE.Mesh(CABIN.floor, M.floor), lamps = new THREE.Mesh(CABIN.lamps, M.lamp); lining.receiveShadow = floor.receiveShadow = true;
  const cab = CABIN.solid.clone(), cock = COCK.clone(); cab.traverse(o => { if (o.isMesh) { o.receiveShadow = true; o.castShadow = false; } }); cock.traverse(o => { if (o.isMesh) { o.receiveShadow = true; o.castShadow = false; } });
  const panel = new THREE.Mesh(new THREE.PlaneGeometry(1.38, 0.59), M.panel); panel.geometry.attributes.uv.array.forEach((v, i, a) => { if (i % 2) a[i] = 0.5 + v * 0.5; }); panel.position.set(0, 0.17, -7.012); panel.rotation.x = -0.15;
  const cdu = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 1.1), M.panel); cdu.geometry.attributes.uv.array.forEach((v, i, a) => { if (i % 2) a[i] = v * 0.5; else a[i] = v; }); cdu.rotation.x = -Math.PI / 2; cdu.position.set(0, CAB.cockFloor + 0.6, -6.55);
  body.add(sk, wg, solid, glass, new THREE.Mesh(part.marks, M.mark[team]), new THREE.Mesh(part.text, M.text[team]), lining, floor, lamps, cab, cock, panel, cdu);
  if (!GUNS) GUNS = bakeTree(buildGuns(), M.solid);
  const gearMesh = GEAR.clone(), stowed = STOW.clone(), crew = CREW.clone(); crew.visible = false; body.add(crew, stowed); body.add(GUNS.clone());
  // the moving parts: nacelles (each with its rotor and the blur of it turning), the ramp and the upper door
  const nac = [], rotor = [], blur = [];
  for (const s of [-1, 1]) {
    const n = new THREE.Group(); n.position.set(s * NAC.x, NAC.y, NAC.z); const ns = new THREE.Mesh(NACG[s].skin, M.body); ns.castShadow = true; n.add(ns, NACG[s].solid.clone());
    const r = ROT[s].clone(); r.position.y = HUB; n.add(r);
    const bl = new THREE.Mesh(new THREE.CircleGeometry(ROTOR_R, 48).rotateX(-Math.PI / 2), M.blur.clone()); bl.position.y = HUB + 0.1; bl.renderOrder = 3; bl.visible = false; n.add(bl);
    root.add(n); nac.push(n); rotor.push(r); blur.push(bl);
  }
  const ramp = CABIN.ramp.clone(); ramp.position.set(0, CAB.floor - 0.02, CAB.z1); ramp.rotation.x = -CAB.rampUp;
  const door = CABIN.door.clone(); door.position.set(0, 1.18, 4.95);
  const stores = [], flame = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0 })); flame.visible = false;
  root.add(body, gearMesh, ramp, door, flame);
  return { root, body, gearMesh, stowed, stores, flame, crew, nacG: nac, rotorG: rotor, blurG: blur, rampG: ramp, doorG: door, glassMesh: glass, cockpit: cock };
}
// pose the moving parts: nacelle angle (deg, 90 = up), rotor turn (rad), how blurred, ramp angle, door 0..1 open
export function poseV22(m, nacDeg, turn, blurK, rampAng, doorK) {
  for (let i = 0; i < 2; i++) { m.nacG[i].rotation.x = -(Math.PI / 2) * (1 - nacDeg / 90); m.rotorG[i].rotation.y = (i ? -1 : 1) * turn; m.blurG[i].visible = blurK > 0.02; m.blurG[i].material.opacity = blurK * 0.9; m.blurG[i].rotation.y = (i ? -1 : 1) * turn * 0.06; /* the sweeps drift round slowly, like a camera catching the blades */ m.rotorG[i].visible = blurK < 0.97; }
  m.rampG.rotation.x = -rampAng; m.doorG.rotation.x = -doorK * 1.45; m.doorG.visible = doorK < 0.99;
}
