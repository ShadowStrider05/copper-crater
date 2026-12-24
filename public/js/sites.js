// The places of Harrow Reach that aren't towns: each side's headquarters, the airfields, fuel and ammunition depots,
// field hospitals, quarries and works, outposts, checkpoints and radio masts. Each is made (solid and drawn) when the
// tile its middle is in streams in, and freed with it. Pure layout plus one mesh a site (urbandraw.js's builder).
import { addBox, removeBox, addCyl, removeCyl } from './collide.js';
import { heightAt, PAVE, paveKey } from './terrain.js';
import { Geo, col, urbanMat } from './urbandraw.js';
import { bldBegin, bldEnd, bldDrop } from './structs.js';

const Z4 = [0, 0, 0, 0], Z3 = [0, 0, 0];
const F = m => ({ fac: Z4, win: Z4, mat: [m, 0, 0, 0], trim: Z3 });
const SAND = 0xa89366, OLIVE = 0x5b6440, CONC = 0x9a968c, STEEL = 0x6a7076, TENT = 0x6e6a48, HESCO = 0x8a7a5a;
function paveRect(x0, x1, z0, z1, code) {
  for (let tj = Math.floor(z0) >> 8; tj <= Math.floor(z1) >> 8; tj++) for (let ti = Math.floor(x0) >> 8; ti <= Math.floor(x1) >> 8; ti++) {
    const k = paveKey(ti, tj); let t = PAVE.tiles.get(k); if (!t) PAVE.tiles.set(k, t = new Uint8Array(65536));
    const a0 = Math.max(Math.floor(x0), ti << 8) - (ti << 8), a1 = Math.min(Math.ceil(x1) - 1, (ti << 8) + 255) - (ti << 8), b0 = Math.max(Math.floor(z0), tj << 8) - (tj << 8), b1 = Math.min(Math.ceil(z1) - 1, (tj << 8) + 255) - (tj << 8);
    for (let b = b0; b <= b1; b++) for (let a = a0; a <= a1; a++) t[a + (b << 8)] = code;
  }
}
// the ground of the sites that need it (runways, aprons, yards) is paved when the world is first made
export function paveSites(WORLD) {
  for (const s of WORLD.sites) {
    if (s.kind === 'airfield') { paveRect(s.x - s.len / 2, s.x + s.len / 2, s.z - 24, s.z + 24, 1); paveRect(s.x - 300, s.x + 200, s.z - 120, s.z - 24, 5); }
    else if (s.kind === 'hq') paveRect(s.x - 47, s.x + 47, s.z - 47, s.z + 47, 2); // gravel yard
    else if (s.kind === 'depot' || s.kind === 'works') paveRect(s.x - 40, s.x + 40, s.z - 40, s.z + 40, 5);
  }
}
export function buildSite(s) {
  const g = new Geo(), made = { boxes: [], cyls: [], st: [] }, y0 = s.h;
  const B = (x0, x1, b0, b1, z0, z1, mat, c, o = {}, m = 0, vis = false) => {
    g.box(x0, x1, y0 + b0, y0 + b1, z0, z1, col(c), F(m), { bot: true });
    if (!vis) made.boxes.push(addBox({ x0, x1, y0: y0 + b0, y1: y0 + b1, z0, z1, mat, col: c, ...o }));
  };
  // (site structures don't break yet: their drawing is one mesh a site)
  const struct = (kind, fn) => fn();
  const sandbags = (x, z, len, alongX) => struct('sandbags', () => { if (alongX) B(x - len / 2, x + len / 2, -0.3, 1.1, z - 0.4, z + 0.4, 'sand', SAND); else B(x - 0.4, x + 0.4, -0.3, 1.1, z - len / 2, z + len / 2, 'sand', SAND); });
  const hesco = (x0, x1, z0, z1) => struct('wall', () => {
    made.boxes.push(addBox({ x0, x1, y0: y0 - 0.3, y1: y0 + 2.2, z0, z1, mat: 'sand', col: HESCO }));
    const along = x1 - x0 > z1 - z0, L = along ? x1 - x0 : z1 - z0, n = Math.max(1, Math.round(L / 1.6)), sz = L / n;
    for (let k = 0; k < n; k++) {
      const p0 = (along ? x0 : z0) + k * sz, p1 = p0 + sz - 0.04, tint = col(HESCO).multiplyScalar(0.92 + ((k * 7) % 5) * 0.03);
      if (along) { g.box(p0, p1, y0 - 0.3, y0 + 2.1, z0, z1, tint, F(0), { bot: true }); g.box(p0 + 0.05, p1 - 0.05, y0 + 2.1, y0 + 2.2, z0 + 0.05, z1 - 0.05, col(0x7a6a4e), F(0)); g.box(p0 - 0.02, p0 + 0.04, y0 - 0.3, y0 + 2.18, z0 - 0.02, z1 + 0.02, col(0x5e5a48), F(0)); }
      else { g.box(x0, x1, y0 - 0.3, y0 + 2.1, p0, p1, tint, F(0), { bot: true }); g.box(x0 + 0.05, x1 - 0.05, y0 + 2.1, y0 + 2.2, p0 + 0.05, p1 - 0.05, col(0x7a6a4e), F(0)); g.box(x0 - 0.02, x1 + 0.02, y0 - 0.3, y0 + 2.18, p0 - 0.02, p0 + 0.04, col(0x5e5a48), F(0)); }
      for (const y of [0.55, 1.35]) { if (along) g.box(p0, p1, y0 + y, y0 + y + 0.04, z0 - 0.02, z1 + 0.02, col(0x6e6650), F(0)); else g.box(x0 - 0.02, x1 + 0.02, y0 + y, y0 + y + 0.04, p0, p1, col(0x6e6650), F(0)); }
    }
  });
  const tent = (x, z, w, d, c = TENT) => {
    struct('hay', () => { B(x - w / 2, x + w / 2, 0, 1.9, z - d / 2, z + d / 2, 'hay', c); });
    const a = x - w / 2 - 0.25, b = x + w / 2 + 0.25, lo = y0 + 1.75, hi = y0 + 3.3, rc = col(c).multiplyScalar(0.92);
    g.slope([a, lo, z - d / 2 - 0.3], [a, hi, z], [b, hi, z], [b, lo, z - d / 2 - 0.3], rc, F(0));
    g.slope([b, lo, z + d / 2 + 0.3], [b, hi, z], [a, hi, z], [a, lo, z + d / 2 + 0.3], rc, F(0));
    for (const [e, sg] of [[x - w / 2, -1], [x + w / 2, 1]]) g.slope(sg < 0 ? [e, y0 + 1.9, z + d / 2] : [e, y0 + 1.9, z - d / 2], sg < 0 ? [e, y0 + 1.9, z - d / 2] : [e, y0 + 1.9, z + d / 2], [e, hi - 0.05, z], [e, hi - 0.05, z], col(c), F(0));
    g.box(x - 0.6, x + 0.6, y0, y0 + 1.7, z - d / 2 - 0.02, z - d / 2, col(0x2c2e24), F(0)); // the door flap
  };
  const hangar = (x, z, w, d) => struct('warehouse', () => { const T = 0.3; B(x - w / 2, x + w / 2, 0, 8, z - d / 2, z - d / 2 + T, 'steel', STEEL, {}, 6); B(x - w / 2, x - w / 2 + T, 0, 8, z - d / 2, z + d / 2, 'steel', STEEL, {}, 6); B(x + w / 2 - T, x + w / 2, 0, 8, z - d / 2, z + d / 2, 'steel', STEEL, {}, 6); B(x - w / 2, x + w / 2, 6, 8, z + d / 2 - T, z + d / 2, 'steel', STEEL, {}, 6); B(x - w / 2 - 0.4, x + w / 2 + 0.4, 8, 8.4, z - d / 2 - 0.4, z + d / 2 + 0.4, 'steel', 0x5a5e60, { noClimb: true }); });
  const tower = (x, z) => struct('house', () => { for (const [dx, dz] of [[-1.4, -1.4], [1.4, -1.4], [-1.4, 1.4], [1.4, 1.4]]) B(x + dx - 0.15, x + dx + 0.15, 0, 6, z + dz - 0.15, z + dz + 0.15, 'wood', 0x6a4e34); B(x - 1.8, x + 1.8, 6, 6.2, z - 1.8, z + 1.8, 'wood', 0x6a4e34); B(x - 1.8, x + 1.8, 6.2, 7.2, z - 1.8, z - 1.6, 'sand', SAND); B(x - 1.8, x + 1.8, 6.2, 7.2, z + 1.6, z + 1.8, 'sand', SAND); for (const [dx, dz] of [[-1.7, -1.7], [1.7, -1.7], [-1.7, 1.7], [1.7, 1.7]]) B(x + dx - 0.08, x + dx + 0.08, 6.2, 8.6, z + dz - 0.08, z + dz + 0.08, 'wood', 0x5a4a3a, {}, 0, true); B(x - 2.1, x + 2.1, 8.6, 8.8, z - 2.1, z + 2.1, 'wood', 0x5a4a3a, { noClimb: true }); });
  const tank = (x, z, r, h, c = 0xd0cec6) => { for (let k = 0; k < 10; k++) { const a = k / 10 * 6.28, b = (k + 1) / 10 * 6.28; g.slope([x + Math.cos(a) * r, y0, z + Math.sin(a) * r], [x + Math.cos(b) * r, y0, z + Math.sin(b) * r], [x + Math.cos(b) * r, y0 + h, z + Math.sin(b) * r], [x + Math.cos(a) * r, y0 + h, z + Math.sin(a) * r], col(c), F(6)); } g.box(x - r * 0.72, x + r * 0.72, y0 + h - 0.1, y0 + h + 0.2, z - r * 0.72, z + r * 0.72, col(c), F(0)); made.cyls.push(addCyl({ x, z, r, y0: y0 - 1, y1: y0 + h, mat: 'steel' })); };
  const crates = (x, z, n) => { for (let k = 0; k < n; k++) B(x + (k % 3) * 1.6, x + (k % 3) * 1.6 + 1.4, 0, 1.2 + (k % 2) * 1.2, z + ((k / 3) | 0) * 1.6, z + ((k / 3) | 0) * 1.6 + 1.4, 'wood', OLIVE); };
  const flag = (x, z, c) => { g.box(x - 0.06, x + 0.06, y0, y0 + 9, z - 0.06, z + 0.06, col(0xc8c8c4), F(0)); g.box(x + 0.06, x + 2.4, y0 + 7.4, y0 + 8.8, z - 0.02, z + 0.02, col(c), F(0)); };
  switch (s.kind) {
    case 'hq': {
      const R = 46, gate = 8;
      hesco(s.x - R, s.x + R, s.z - R - 1, s.z - R + 1); hesco(s.x - R - 1, s.x - R + 1, s.z - R, s.z + R);
      hesco(s.x + R - 1, s.x + R + 1, s.z - R, s.z + R); hesco(s.x - R, s.x - gate, s.z + R - 1, s.z + R + 1); hesco(s.x + gate, s.x + R, s.z + R - 1, s.z + R + 1);
      for (const [dx, dz] of [[-R + 4, -R + 4], [R - 4, -R + 4], [-R + 4, R - 4], [R - 4, R - 4]]) tower(s.x + dx, s.z + dz);
      for (let k = 0; k < 6; k++) tent(s.x - 30 + (k % 3) * 12, s.z - 22 + ((k / 3) | 0) * 14, 8, 5, s.side === 'E' ? 0x5a5040 : TENT);
      struct('house', () => { B(s.x + 12, s.x + 34, -0.3, 4, s.z - 30, s.z - 14, 'concrete', CONC, {}, 4); B(s.x + 11.6, s.x + 34.4, 4, 4.3, s.z - 30.4, s.z - 13.6, 'concrete', 0x6a6a66, { noClimb: true }); });
      crates(s.x + 14, s.z + 12, 9); flag(s.x, s.z, s.side === 'E' ? 0x8a2a24 : 0x2a4a8a);
      // the helipad: a concrete square with a white ring and an H
      { const hx = s.x, hz = s.z + 20, py = y0 + 0.04, Q = (x0, x1, z0, z1, c, dy = 0) => g.quad([x0, py + dy, z1], [x1, py + dy, z1], [x1, py + dy, z0], [x0, py + dy, z0], 0, 1, 0, col(c), F(0));
        Q(hx - 11, hx + 11, hz - 11, hz + 11, 0x8e8b84);
        for (let k = 0; k < 24; k++) { const a = k / 24 * 6.283, b = (k + 1) / 24 * 6.283, r0 = 7.2, r1 = 7.9; g.quad([hx + Math.cos(a) * r1, py + 0.02, hz + Math.sin(a) * r1], [hx + Math.cos(b) * r1, py + 0.02, hz + Math.sin(b) * r1], [hx + Math.cos(b) * r0, py + 0.02, hz + Math.sin(b) * r0], [hx + Math.cos(a) * r0, py + 0.02, hz + Math.sin(a) * r0], 0, 1, 0, col(0xe8e6e0), F(0)); }
        Q(hx - 2.6, hx - 1.6, hz - 3.5, hz + 3.5, 0xe8e6e0, 0.03); Q(hx + 1.6, hx + 2.6, hz - 3.5, hz + 3.5, 0xe8e6e0, 0.03); Q(hx - 1.6, hx + 1.6, hz - 0.5, hz + 0.5, 0xe8e6e0, 0.03); }
      // sandbag positions either side of the gate
      sandbags(s.x - 12, s.z + R + 6, 5, true); sandbags(s.x + 12, s.z + R + 6, 5, true);
      break;
    }
    case 'airfield': {
      // runway with centre-line dashes and thresholds, an apron, hangars and a control tower
      const L = s.len, x0 = s.x - L / 2, ay = y0 + 0.05;
      g.quad([x0, ay, s.z + 24], [x0 + L, ay, s.z + 24], [x0 + L, ay, s.z - 24], [x0, ay, s.z - 24], 0, 1, 0, col(0x4a4a48), F(0));
      for (let x = x0 + 30; x < x0 + L - 30; x += 50) g.quad([x, ay + 0.02, s.z + 0.6], [x + 24, ay + 0.02, s.z + 0.6], [x + 24, ay + 0.02, s.z - 0.6], [x, ay + 0.02, s.z - 0.6], 0, 1, 0, col(0xd8d4c8), F(0));
      for (const e of [x0 + 8, x0 + L - 26]) for (let k = -4; k <= 4; k++) if (k) g.quad([e, ay + 0.02, s.z + k * 4.2 + 1], [e + 18, ay + 0.02, s.z + k * 4.2 + 1], [e + 18, ay + 0.02, s.z + k * 4.2 - 1], [e, ay + 0.02, s.z + k * 4.2 - 1], 0, 1, 0, col(0xd8d4c8), F(0));
      g.quad([s.x - 300, ay, s.z - 24], [s.x + 200, ay, s.z - 24], [s.x + 200, ay, s.z - 120], [s.x - 300, ay, s.z - 120], 0, 1, 0, col(0x55554f), F(0));
      hangar(s.x - 200, s.z - 160, 44, 30); hangar(s.x - 130, s.z - 160, 44, 30); hangar(s.x - 60, s.z - 160, 44, 30);
      struct('house', () => { B(s.x + 120, s.x + 128, -0.3, 12, s.z - 150, s.z - 142, 'concrete', CONC, {}, 4); B(s.x + 118.5, s.x + 129.5, 12, 15, s.z - 151.5, s.z - 140.5, 'steel', 0x3e5464, { noClimb: true }, 5); });
      for (let k = 0; k < 4; k++) tank(s.x + 160 + k * 9, s.z - 170, 3.2, 6);
      break;
    }
    case 'depot': {
      const R = 32; for (const [a, b, c, d] of [[-R, R, -R - 0.3, -R + 0.3], [-R, R, R - 0.3, R + 0.3], [-R - 0.3, -R + 0.3, -R, R], [R - 0.3, R + 0.3, -R, -6]]) struct('fence', () => B(s.x + a, s.x + b, -0.2, 2.2, s.z + c, s.z + d, 'steel', 0x7a7e80, { noClimb: true }));
      if (/Fuel/.test(s.n)) { for (let k = 0; k < 4; k++) tank(s.x - 18 + (k % 2) * 16, s.z - 14 + ((k / 2) | 0) * 18, 6, 8); }
      else if (/Hospital/.test(s.n)) { for (let k = 0; k < 4; k++) tent(s.x - 14 + (k % 2) * 18, s.z - 12 + ((k / 2) | 0) * 16, 9, 6, 0xe6e2d6); g.box(s.x - 2, s.x + 2, y0 + 3.25, y0 + 3.3, s.z - 0.6, s.z + 0.6, col(0xc8281e), F(0)); g.box(s.x - 0.6, s.x + 0.6, y0 + 3.25, y0 + 3.3, s.z - 2, s.z + 2, col(0xc8281e), F(0)); }
      else { for (let k = 0; k < 4; k++) crates(s.x - 20 + (k % 2) * 22, s.z - 16 + ((k / 2) | 0) * 20, 9); }
      tent(s.x + 20, s.z + 20, 8, 5); flag(s.x + 26, s.z - 26, 0x6a6a5a);
      break;
    }
    case 'quarry': case 'works': {
      for (let k = 0; k < 3; k++) struct('warehouse', () => B(s.x - 40 + k * 28, s.x - 20 + k * 28, -0.3, 6, s.z - 20, s.z - 6, 'steel', 0x8a8478, {}, 6));
      for (let k = 0; k < 5; k++) { const x = s.x - 30 + k * 14, z = s.z + 22; g.slope([x - 6, y0, z - 6], [x + 6, y0, z - 6], [x, y0 + 5, z], [x - 6, y0, z - 6], col(0xa49c8c), F(3)); g.slope([x + 6, y0, z + 6], [x - 6, y0, z + 6], [x, y0 + 5, z], [x + 6, y0, z + 6], col(0xa49c8c), F(3)); g.slope([x - 6, y0, z + 6], [x - 6, y0, z - 6], [x, y0 + 5, z], [x - 6, y0, z + 6], col(0x9a9282), F(3)); g.slope([x + 6, y0, z - 6], [x + 6, y0, z + 6], [x, y0 + 5, z], [x + 6, y0, z - 6], col(0x9a9282), F(3)); made.cyls.push(addCyl({ x, z, r: 5, y0: y0 - 1, y1: y0 + 3, mat: 'rock', walk: true })); }
      break;
    }
    case 'mast': {
      g.box(s.x - 0.4, s.x + 0.4, y0, y0 + 42, s.z - 0.4, s.z + 0.4, col(0xb8b4ac), F(0)); for (let y = 6; y < 42; y += 6) g.box(s.x - 1.2, s.x + 1.2, y0 + y, y0 + y + 0.1, s.z - 0.05, s.z + 0.05, col(0x9a968e), F(0));
      made.cyls.push(addCyl({ x: s.x, z: s.z, r: 0.5, y0: y0 - 1, y1: y0 + 42, mat: 'steel' }));
      struct('house', () => B(s.x + 6, s.x + 12, -0.3, 2.8, s.z - 3, s.z + 3, 'concrete', CONC, {}, 4));
      sandbags(s.x - 8, s.z + 6, 5, true); break;
    }
    default: { // outposts and checkpoints: sandbagged posts, a hut, a barrier
      sandbags(s.x - 10, s.z, 6, false); sandbags(s.x + 10, s.z, 6, false); sandbags(s.x, s.z - 10, 6, true);
      struct('house', () => B(s.x + 14, s.x + 20, -0.3, 2.6, s.z + 6, s.z + 12, 'concrete', CONC, {}, 4));
      tower(s.x - 16, s.z + 14); flag(s.x, s.z + 4, 0x6a6a5a);
    }
  }
  made.mesh = g.empty ? null : g.mesh(urbanMat);
  if (made.mesh) { made.mesh.castShadow = true; made.mesh.receiveShadow = true; }
  return made;
}
export function dropSite(made) {
  for (const b of made.st) bldDrop(b);
  for (const b of made.boxes) removeBox(b); for (const c of made.cyls) removeCyl(c);
  if (made.mesh) { made.mesh.parent?.remove(made.mesh); made.mesh.geometry.dispose(); }
}
void heightAt;
