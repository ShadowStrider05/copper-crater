// The colour of Harrow Reach's land (the campaign's 60 km map), worked out without three.js so the background threads
// can do it along with the heights: grass and dry grass, dirt by the rivers, sand and mud at the water, rock on steep
// ground, snow on the high peaks, darker where woods stand and greyer in the towns. Pavement is laid over it later
// (it's only known once a town has been laid out).
import { fbm } from './terrain.js';
import { riverDistW, townEdgeW } from './reach.js';

const C = h => [((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255];
const COL = { grass: C(0x6d7d3a), grass2: C(0x8a8a45), dry: C(0x9a8f58), dirt: C(0x806a4a), mud: C(0x5f4f3a), sand: C(0xb4a273), rock: C(0x857d70), rock2: C(0x6b665e), snow: C(0xc4c0b4), wood: [0.22, 0.3, 0.16], town: [0.42, 0.44, 0.3] };
// the farmland's patchwork: pasture, hay, stubble, ploughed earth and crops, in fields of a couple of hundred metres
// lined up a different way in each stretch of country, with darker hedgerows between them
const FIELD = [C(0x6f8440), C(0x7d8a45), C(0x5f7a34), C(0xb5a262), C(0xc2a95a), C(0x7a5e40), C(0x8f8a52), C(0x687a3c)];
const HEDGE = C(0x3f5226), HEATH = C(0x6e5e48), HEATH2 = C(0x7d7650);
const hash = (i, j) => { const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return s - Math.floor(s); };
const _f = [0, 0];
function field(x, z) {
  const a = fbm(x * 0.00006 + 7, z * 0.00006 - 3, 1) * 2.2, c = Math.cos(a), s = Math.sin(a);
  const u = x * c + z * s, v = -x * s + z * c, rv = v / 150, iv = Math.floor(rv), ru = u / 230 + hash(iv, 3) * 0.7, iu = Math.floor(ru);
  _f[0] = hash(iu, iv); _f[1] = Math.min((ru - iu) * 230, (iu + 1 - ru) * 230, (rv - iv) * 150, (iv + 1 - rv) * 150);
  return _f;
}
const mix = (o, c, t) => { o[0] += (c[0] - o[0]) * t; o[1] += (c[1] - o[1]) * t; o[2] += (c[2] - o[2]) * t; };
export const forest = (x, z) => fbm(x * 0.0021 + 40, z * 0.0021 - 12, 4) + fbm(x * 0.011, z * 0.011, 2) * 0.25;
// out: [r, g, b] 0..1; h the height, ny the up part of the ground's normal
export function landColor(x, z, h, ny, out) {
  const n1 = fbm(x * 0.007, z * 0.007, 2), n2 = fbm(x * 0.004 + 30, z * 0.004, 2);
  out[0] = COL.grass[0]; out[1] = COL.grass[1]; out[2] = COL.grass[2];
  mix(out, COL.grass2, Math.max(0, n1 * 0.9 + 0.3)); mix(out, COL.dry, Math.max(0, n2) * 0.75);
  const rd = riverDistW(x, z); if (rd < 30) mix(out, COL.dirt, (1 - rd / 30) * 0.6);
  // fields on the lower farmland, heather and rough grass up on the moors
  const te0 = townEdgeW(x, z), f0 = forest(x, z);
  if (h > 1.5 && h < 150 && ny > 0.9 && rd > 45 && te0 < -40 && f0 < 0.12) {
    const [r, e] = field(x, z), k = Math.min(0.8, (0.12 - f0) * 8) * Math.min(1, (-40 - te0) / 120);
    mix(out, FIELD[(r * FIELD.length) | 0], 0.7 * k);
    if (e < 3) mix(out, HEDGE, (1 - e / 3) * 0.8 * k);
  } else if (h >= 150 && ny > 0.8) mix(out, fbm(x * 0.006, z * 0.006, 2) > 0 ? HEATH : HEATH2, Math.min(0.6, (h - 150) / 80));
  if (h < 0.9) { out[0] = COL.sand[0]; out[1] = COL.sand[1]; out[2] = COL.sand[2]; mix(out, COL.mud, Math.min(1, Math.max(0, (0.3 - h) * 0.7))); }
  if (ny < 0.86) mix(out, COL.rock, Math.min(1, (0.86 - ny) * 6));
  if (ny < 0.7) mix(out, COL.rock2, 0.6);
  if (h > 330) mix(out, COL.snow, Math.min(1, (h - 330) / 50) * 0.85);
  const te = townEdgeW(x, z);
  const f = forest(x, z); if (f > 0.15 && h > 1 && ny > 0.74 && te < -30) mix(out, COL.wood, Math.min(0.7, (f - 0.15) * 4));
  if (te > 0) mix(out, COL.town, 0.25);
  // the colours above are as a paint chart has them (sRGB); the renderer works in linear light, as THREE.Color does
  out[0] = lin(out[0]); out[1] = lin(out[1]); out[2] = lin(out[2]);
  return out;
}
const SLOPE = 32; // the far grid's spacing (terrain.js STEP on Harrow Reach)
export const lin = c => c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
// the heights and colours of a block of the land: n x n points 'step' apart from (x0, z0), from a height function
export function landBlock(x0, z0, n, step, hf) {
  const h = new Float32Array(n * n), c = new Uint8Array(n * n * 3), o = [0, 0, 0];
  for (let b = 0; b < n; b++) for (let a = 0; a < n; a++) h[a + b * n] = hf(x0 + a * step, z0 + b * step);
  for (let b = 0; b < n; b++) for (let a = 0; a < n; a++) {
    const k = a + b * n, x = x0 + a * step, z = z0 + b * step;
    // colours every other point, the rest in between (the colour changes slowly; this is most of the work)
    if ((a & 1) || (b & 1)) continue;
    // the ground's slope measured 32 m either side, the same as the far-off land is coloured by (so a hillside is the
    // same colour close up and from a distance; the small steep bits get their rock from the ground's shader)
    const hx = (hf(x + SLOPE, z) - hf(x - SLOPE, z)) / (2 * SLOPE), hz = (hf(x, z + SLOPE) - hf(x, z - SLOPE)) / (2 * SLOPE);
    const ny = 1 / Math.sqrt(1 + hx * hx + hz * hz);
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
