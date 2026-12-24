// Makes the surface detail pictures the game lays over its plain colours (public/tex/detail-a.webp and detail-n.webp).
// Everything is worked out here from noise, so the game needs no photos or outside files. Run with node (needs pngjs),
// then turn the two PNGs into WebP (quality 86) and keep only the WebP files in public/tex:
//   node tools/maketex.mjs
//   python3 -c "from PIL import Image; Image.open('public/tex/detail-a.png').convert('RGB').save('public/tex/detail-a.webp', 'WEBP', quality=86, method=6); Image.open('public/tex/detail-n.png').save('public/tex/detail-n.webp', 'WEBP', quality=86, method=6)"
//   (detail-a drops its height channel: the game doesn't use it, and browsers can spoil colour stored beside a low alpha)
//   rm public/tex/detail-a.png public/tex/detail-n.png
// Each picture is an atlas of 8 tiles (4 across, 2 down), 512 px each: 448 px of tileable surface with a 32 px border of
// the same surface wrapped round, so the smaller copies the graphics card makes don't bleed one tile into the next.
//   tiles: 0 grass  1 dirt  2 rock  3 asphalt  4 concrete  5 plaster  6 brick  7 metal
// detail-a: RGB = colour multiplier / 2 (128 = no change), A = height.  detail-n: RG = surface tilt, B = roughness / 2, A = cavity.
import fs from 'node:fs'; import { PNG } from 'pngjs';
const N = 448, G = 32, C = N + 2 * G, AW = C * 4, AH = C * 2;

// ---- periodic noise (repeats every `p` cells, so every tile wraps cleanly)
function rnd(i, j, s) { let h = (i * 374761393 + j * 668265263 + s * 2147483647) | 0; h = (h ^ (h >>> 13)) * 1274126177 | 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
const fade = t => t * t * t * (t * (t * 6 - 15) + 10);
function grad(i, j, p, s, x, y) { const a = rnd(((i % p) + p) % p, ((j % p) + p) % p, s) * Math.PI * 2; return Math.cos(a) * x + Math.sin(a) * y; }
function perlin(x, y, p, s) { // x, y in cells; period p cells
  const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, u = fade(fx), v = fade(fy);
  const a = grad(i, j, p, s, fx, fy), b = grad(i + 1, j, p, s, fx - 1, fy), c = grad(i, j + 1, p, s, fx, fy - 1), d = grad(i + 1, j + 1, p, s, fx - 1, fy - 1);
  return (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 1.4;
}
function fbm(u, v, base, oct, s, gain = 0.5) { let f = 0, a = 1, n = 0, p = base; for (let o = 0; o < oct; o++, p *= 2, a *= gain) { f += perlin(u * p, v * p, p, s + o * 17) * a; n += a; } return f / n; }
function ridged(u, v, base, oct, s) { let f = 0, a = 1, n = 0, p = base; for (let o = 0; o < oct; o++, p *= 2, a *= 0.5) { f += (1 - Math.abs(perlin(u * p, v * p, p, s + o * 31))) * a; n += a; } return f / n; }
const cellular = (u, v, p, s) => { // distance to the nearest of a few points per cell (periodic)
  const x = u * p, y = v * p, i = Math.floor(x), j = Math.floor(y); let d1 = 9, d2 = 9, id = 0;
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const ci = i + a, cj = j + b, wi = ((ci % p) + p) % p, wj = ((cj % p) + p) % p;
    const px = ci + rnd(wi, wj, s), py = cj + rnd(wi, wj, s + 1), d = Math.hypot(px - x, py - y); if (d < d1) { d2 = d1; d1 = d; id = rnd(wi, wj, s + 2); } else if (d < d2) d2 = d; }
  return { d1, d2, id };
};
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x)), sm = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };

// ---- each surface: (u, v) in 0..1 -> { r, g, b (colour multiplier, about 1), h (height 0..1), rough (multiplier), cav (0..1) }
const T = [
  // 0 grass: clumps of blades, dark roots between, the odd dry patch
  (u, v) => { const cl = fbm(u, v, 6, 4, 11), bl = fbm(u, v * 3, 40, 3, 12), sp = fbm(u, v, 90, 2, 13), dry = sm(0.25, 0.6, fbm(u, v, 3, 3, 14));
    const h = clamp(0.5 + cl * 0.3 + bl * 0.45 + sp * 0.3), l = 0.62 + h * 0.7;
    return { r: l * (1 + dry * 0.2), g: l * (1 - dry * 0.04), b: l * (0.9 - dry * 0.12), h, rough: 1.05, cav: 0.65 + h * 0.35 }; },
  // 1 dirt: soil, small stones of different sizes half sunk in it, damp darker patches
  (u, v) => { const n = fbm(u, v, 5, 5, 21), c = cellular(u, v, 46, 22), sz = 0.18 + c.id * 0.22, peb = sm(sz, sz * 0.4, c.d1) * (c.id > 0.45 ? 1 : 0), damp = sm(-0.1, 0.3, fbm(u, v, 4, 3, 23)), grit = fbm(u, v, 120, 2, 24);
    const h = clamp(0.45 + n * 0.3 + peb * (0.3 + c.id * 0.2) + grit * 0.1), l = 0.8 + n * 0.25 + grit * 0.12 + peb * (c.id - 0.6) * 0.6 - damp * 0.15;
    return { r: l * 1.02, g: l, b: l * 0.96, h, rough: 1.05 - peb * 0.1 - damp * 0.1, cav: 0.8 + h * 0.2 }; },
  // 2 rock: layered and cracked, with pale lichen spots
  (u, v) => { const r = ridged(u, v, 4, 5, 31), st = Math.sin((v + fbm(u, v, 3, 3, 32) * 0.15) * Math.PI * 2 * 9) * 0.5 + 0.5, li = sm(0.55, 0.7, fbm(u, v, 10, 3, 33)) * 0.6;
    const ck = sm(0.9, 0.985, ridged(u, v, 6, 3, 34)), gr = fbm(u, v, 100, 2, 35), h = clamp(r * 0.8 + st * 0.15 - ck * 0.5 + gr * 0.1), l = 0.5 + r * 0.75 + st * 0.12 - ck * 0.45 + li * 0.3 + gr * 0.12;
    return { r: l * (1 + li * 0.05), g: l * (1 + li * 0.1), b: l * (1 - li * 0.05), h, rough: 1.0, cav: 1 - ck * 0.7 }; },
  // 3 asphalt: fine stones in tar, patches and a few cracks
  (u, v) => { const ag = fbm(u, v, 96, 2, 41), c = cellular(u, v, 120, 42), stone = sm(0.35, 0.2, c.d1), pat = fbm(u, v, 3, 3, 43), ck = sm(0.975, 0.995, ridged(u, v, 4, 4, 44));
    const h = clamp(0.5 + stone * 0.3 + ag * 0.2 - ck * 0.5), l = 0.85 + ag * 0.25 + stone * (c.id - 0.4) * 0.5 + pat * 0.18 - ck * 0.45;
    return { r: l, g: l, b: l * 1.01, h, rough: 1.05 - stone * 0.1, cav: 1 - ck * 0.7 }; },
  // 4 concrete: paving slabs, pores, stains, joints every half tile
  (u, v) => { const por = sm(0.18, 0.08, cellular(u, v, 140, 51).d1) * 0.5, st = fbm(u, v, 4, 4, 52), fine = fbm(u, v, 64, 2, 53);
    const ju = Math.min(Math.abs(((u * 2) % 1) - 0), Math.abs(((u * 2) % 1) - 1)), jv = Math.min(Math.abs(((v * 2) % 1)), Math.abs(((v * 2) % 1) - 1)), j = sm(0.008, 0.002, Math.min(ju, jv));
    const h = clamp(0.6 + fine * 0.15 - por * 0.3 - j * 0.5), l = 0.9 + st * 0.18 + fine * 0.1 - por * 0.2 - j * 0.35;
    return { r: l, g: l, b: l * 0.99, h, rough: 0.95 + st * 0.1, cav: 1 - j * 0.6 - por * 0.3 }; },
  // 5 plaster: soft blotches, fine grain, dirt run down from above
  (u, v) => { const bl = fbm(u, v, 3, 4, 61), gr = fbm(u, v, 80, 2, 62), run = Math.max(0, fbm(u * 3, v * 0.25, 8, 3, 63)) * sm(0.2, 0.9, fbm(u, v, 2, 2, 64) + 0.5);
    const h = clamp(0.55 + gr * 0.2 + bl * 0.1), l = 0.95 + bl * 0.12 + gr * 0.08 - run * 0.35;
    return { r: l, g: l * 0.995, b: l * 0.98, h, rough: 1.0, cav: 1 - run * 0.2 }; },
  // 6 brick: running bond, 16 courses a tile, each brick its own shade, mortar set back
  (u, v) => { const rows = 16, cols = 6, y = v * rows, row = Math.floor(y), x = u * cols + (row % 2) * 0.5, col = Math.floor(x), fx = x - col, fy = y - row;
    const id = rnd(((col % cols) + cols) % cols, row % rows, 71), mx = Math.min(fx, 1 - fx) * 2.1 / cols * 6, my = Math.min(fy, 1 - fy);
    const edge = fbm(u, v, 40, 2, 72) * 0.04, mortar = sm(0.055 + edge, 0.035 + edge, Math.min(mx * 0.32, my * 0.9) ), fine = fbm(u, v, 70, 2, 73), soot = fbm(u, v, 3, 3, 74);
    const h = clamp(0.7 - mortar * 0.55 + fine * 0.1), bl = 0.8 + id * 0.4 + fine * 0.1 + soot * 0.1;
    const r = mortar > 0.5 ? 1.35 : bl * (1 + (id - 0.5) * 0.12), g = mortar > 0.5 ? 1.5 : bl, b = mortar > 0.5 ? 1.55 : bl * (1 - (id - 0.5) * 0.1);
    return { r, g, b, h, rough: mortar > 0.5 ? 1.05 : 0.95, cav: 1 - mortar * 0.45 }; },
  // 7 metal: brushed, scratched, a little rust
  (u, v) => { const br = fbm(u * 0.15, v * 6, 40, 3, 81), sc = sm(0.985, 0.998, ridged(u, v, 8, 2, 82)), ru = sm(0.35, 0.6, fbm(u, v, 5, 4, 83)), sp = fbm(u, v, 60, 2, 84);
    const h = clamp(0.6 + br * 0.08 - sc * 0.3 + ru * sp * 0.2), l = 0.95 + br * 0.08 + sc * 0.3 - ru * 0.25;
    return { r: l * (1 + ru * 0.25), g: l * (1 - ru * 0.05), b: l * (1 - ru * 0.2), h, rough: 0.8 + ru * 0.5 - sc * 0.3, cav: 1 - ru * 0.1 }; },
];
const NORMAL_K = [2.5, 3, 4, 3, 2, 1.5, 4, 1.2];

const A = new PNG({ width: AW, height: AH }), Nn = new PNG({ width: AW, height: AH });
for (let t = 0; t < 8; t++) {
  const ox = (t % 4) * C, oy = Math.floor(t / 4) * C, f = T[t], hs = new Float32Array(N * N), px = [];
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const s = f((i + 0.5) / N, (j + 0.5) / N); hs[j * N + i] = s.h; px.push(s); }
  // brighten or darken so the tile averages a multiplier of 1 (the plain colour stays the plain colour)
  let mr = 0, mg = 0, mb = 0; for (const s of px) { mr += s.r; mg += s.g; mb += s.b; } mr /= px.length; mg /= px.length; mb /= px.length; const ml = (mr + mg + mb) / 3;
  const H = (i, j) => hs[(((j % N) + N) % N) * N + (((i % N) + N) % N)];
  for (let y = 0; y < C; y++) for (let x = 0; x < C; x++) {
    const i = (((x - G) % N) + N) % N, j = (((y - G) % N) + N) % N, s = px[j * N + i], o = ((oy + y) * AW + ox + x) * 4;
    A.data[o] = clamp(s.r / ml * 0.5) * 255; A.data[o + 1] = clamp(s.g / ml * 0.5) * 255; A.data[o + 2] = clamp(s.b / ml * 0.5) * 255; A.data[o + 3] = clamp(s.h) * 255;
    const dx = (H(i + 1, j) - H(i - 1, j)) * NORMAL_K[t], dy = (H(i, j + 1) - H(i, j - 1)) * NORMAL_K[t], l = Math.hypot(dx, dy, 1);
    Nn.data[o] = clamp(0.5 - dx / l * 0.5) * 255; Nn.data[o + 1] = clamp(0.5 - dy / l * 0.5) * 255; Nn.data[o + 2] = clamp(s.rough * 0.5) * 255; Nn.data[o + 3] = clamp(s.cav) * 255;
  }
  console.log('tile', t, 'mean', ml.toFixed(3));
}
fs.mkdirSync(new URL('../public/tex/', import.meta.url), { recursive: true });
fs.writeFileSync(new URL('../public/tex/detail-a.png', import.meta.url), PNG.sync.write(A));
fs.writeFileSync(new URL('../public/tex/detail-n.png', import.meta.url), PNG.sync.write(Nn));
console.log('done');
