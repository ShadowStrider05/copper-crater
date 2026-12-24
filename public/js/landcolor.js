// The colour of Harrow Reach's land (the campaign's 60 km map), worked out without three.js so the background threads
// can do it along with the heights: grass and dry grass, dirt by the rivers, sand and mud at the water, rock on steep
// ground, snow on the high peaks, darker where woods stand and greyer in the towns. Pavement is laid over it later
// (it's only known once a town has been laid out).
import { fbm } from './terrain.js';
import { riverDistW, townEdgeW } from './reach.js';

const C = h => [((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255];
const COL = { grass: C(0x6d7d3a), grass2: C(0x8a8a45), dry: C(0x9a8f58), dirt: C(0x806a4a), mud: C(0x5f4f3a), sand: C(0xb4a273), rock: C(0x857d70), rock2: C(0x6b665e), snow: C(0xc4c0b4), wood: [0.22, 0.3, 0.16], town: [0.42, 0.44, 0.3] };
const mix = (o, c, t) => { o[0] += (c[0] - o[0]) * t; o[1] += (c[1] - o[1]) * t; o[2] += (c[2] - o[2]) * t; };
export const forest = (x, z) => fbm(x * 0.0021 + 40, z * 0.0021 - 12, 4) + fbm(x * 0.011, z * 0.011, 2) * 0.25;
// out: [r, g, b] 0..1; h the height, ny the up part of the ground's normal
export function landColor(x, z, h, ny, out) {
  const n1 = fbm(x * 0.02, z * 0.02, 2), n2 = fbm(x * 0.004 + 30, z * 0.004, 2);
  out[0] = COL.grass[0]; out[1] = COL.grass[1]; out[2] = COL.grass[2];
  mix(out, COL.grass2, Math.max(0, n1 * 0.9 + 0.3)); mix(out, COL.dry, Math.max(0, n2) * 0.75);
  const rd = riverDistW(x, z); if (rd < 30) mix(out, COL.dirt, (1 - rd / 30) * 0.6);
  if (h < 0.9) { out[0] = COL.sand[0]; out[1] = COL.sand[1]; out[2] = COL.sand[2]; mix(out, COL.mud, Math.min(1, Math.max(0, (0.3 - h) * 0.7))); }
  if (ny < 0.86) mix(out, COL.rock, Math.min(1, (0.86 - ny) * 6));
  if (ny < 0.7) mix(out, COL.rock2, 0.6);
  if (h > 330) mix(out, COL.snow, Math.min(1, (h - 330) / 50) * 0.85);
  const te = townEdgeW(x, z);
  const f = forest(x, z); if (f > 0.15 && h > 1 && ny > 0.74 && te < -30) mix(out, COL.wood, Math.min(0.7, (f - 0.15) * 4));
  if (te > 0) mix(out, COL.town, 0.25);
  return out;
}
// the heights and colours of a block of the land: n x n points 'step' apart from (x0, z0), from a height function
export function landBlock(x0, z0, n, step, hf) {
  const h = new Float32Array(n * n), c = new Uint8Array(n * n * 3), o = [0, 0, 0];
  for (let b = 0; b < n; b++) for (let a = 0; a < n; a++) h[a + b * n] = hf(x0 + a * step, z0 + b * step);
  for (let b = 0; b < n; b++) for (let a = 0; a < n; a++) {
    const k = a + b * n, x = x0 + a * step, z = z0 + b * step;
    // the ground's slope from the neighbouring heights
    const hx = (a > 0 && a < n - 1 ? h[k + 1] - h[k - 1] : a ? (h[k] - h[k - 1]) * 2 : (h[k + 1] - h[k]) * 2) / (2 * step);
    const hz = (b > 0 && b < n - 1 ? h[k + n] - h[k - n] : b ? (h[k] - h[k - n]) * 2 : (h[k + n] - h[k]) * 2) / (2 * step);
    const ny = 1 / Math.sqrt(1 + hx * hx + hz * hz);
    // colours every other point, the rest in between (the colour changes slowly; this is most of the work)
    if ((a & 1) || (b & 1)) continue;
    landColor(x, z, h[k], ny, o); const v = 0.94 + 0.12 * (((Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1 + 1) % 1);
    c[k * 3] = Math.min(255, o[0] * v * 255); c[k * 3 + 1] = Math.min(255, o[1] * v * 255); c[k * 3 + 2] = Math.min(255, o[2] * v * 255);
  }
  for (let b = 0; b < n; b++) for (let a = 0; a < n; a++) {
    if (!((a & 1) || (b & 1))) continue;
    const k = a + b * n, a0 = a & ~1, b0 = b & ~1, a1 = Math.min(n - 1, a0 + 2) & ~1 || a0, b1 = Math.min(n - 1, b0 + 2) & ~1 || b0;
    for (let ch = 0; ch < 3; ch++) c[k * 3 + ch] = (c[(a0 + b0 * n) * 3 + ch] + c[(a1 + b0 * n) * 3 + ch] + c[(a0 + b1 * n) * 3 + ch] + c[(a1 + b1 * n) * 3 + ch]) >> 2;
  }
  return { h, c };
}
