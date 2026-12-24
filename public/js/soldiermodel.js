// The soldiers of both sides, built from the two reference sheets: PSYCHO (A) as US Army in multicam,
// OPERA (B) as Canadian Army in CADPAT. Same skeleton as before (hips, torso, head, thighs, shins, upper arms,
// forearms; the helmet apart so it can come off), so animation, ragdolls, vehicles and hit zones are unchanged.
// Every segment is one mesh per detail level, with the camouflage, webbing, flags and tapes in one shared texture
// (the colours of plain parts are in the vertices), so a soldier is a dozen draw calls whatever its detail.
// Three levels: full detail up close, a medium model to ~55 m, a light one beyond (scaled with the zoom).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { TEAMS } from './data.js';

// ---------------------------------------------------------------- the texture: camouflage, fabric, decals
const AT = 2048, TILE = 512, PER = 0.45; // a camouflage tile is 512 px for 0.45 m of cloth; a quadrant holds 2 x 2 tiles
const QUV = { mc: [0, 0.5], cp: [0.5, 0.5], plain: [0, 0], dec: [0.5, 0] }; // uv origin of each quadrant (0.5 wide)
const FLAT = [(1024 + 520) / AT, 1 - (1024 + 880) / AT]; // a plain patch in the decal quadrant: skin, plastic, metal
// periodic smooth noise, so the tiles repeat without seams
function pnoise(seed, nx, ny) {
  const v = new Float32Array(nx * ny); let s = seed >>> 0;
  for (let i = 0; i < v.length; i++) { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; v[i] = s / 4294967296; }
  return (x, y) => {
    x *= nx; y *= ny; const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = xf * xf * (3 - 2 * xf), w = yf * yf * (3 - 2 * yf);
    const i0 = ((xi % nx) + nx) % nx, i1 = (i0 + 1) % nx, j0 = ((yi % ny) + ny) % ny, j1 = (j0 + 1) % ny;
    const a = v[j0 * nx + i0], b = v[j0 * nx + i1], c = v[j1 * nx + i0], d = v[j1 * nx + i1];
    return a + (b - a) * u + (c - a) * w + (a - b - c + d) * u * w;
  };
}
function fbm(seed, nx, ny, oct) {
  const ns = []; for (let k = 0; k < oct; k++) ns.push(pnoise(seed + k * 977, nx << k, ny << k));
  return (x, y) => { let s = 0, a = 0.5, t = 0; for (const f of ns) { s += f(x, y) * a; t += a; a *= 0.5; } return s / t; };
}
const hexRGB = h => [(h >> 16) & 255, (h >> 8) & 255, h & 255];
const sstep = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
function rnd(seed) { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }
function newCanvas(doc, w, h = w) { const c = doc.createElement('canvas'); c.width = w; c.height = h; return c; }
// ripstop: a fine grid of slightly darker threads, and a little noise in every thread
const weave = (x, y, r) => (x % 7 === 0 || y % 7 === 0 ? 0.955 : 1) * (0.965 + r() * 0.07);

// multicam: a khaki ground fading to light tan, with soft olive and brown shapes, small dark-brown spots and pale specks
function multicamTile(doc) {
  const N = TILE, c = newCanvas(doc, N), g = c.getContext('2d'), im = g.createImageData(N, N), d = im.data, r = rnd(5);
  const low = fbm(11, 2, 2, 3), green = fbm(23, 6, 4, 4), brown = fbm(37, 8, 5, 3), dark = fbm(51, 14, 9, 2), cream = fbm(67, 12, 7, 2), warp = fbm(81, 5, 5, 2);
  const K = hexRGB(0xa99c76), LT = hexRGB(0xc1b48e), GR = hexRGB(0x7c7b55), BR = hexRGB(0x83694a), DK = hexRGB(0x584732), CR = hexRGB(0xd2c8a6);
  const mix = (o, c2, t) => { o[0] += (c2[0] - o[0]) * t; o[1] += (c2[1] - o[1]) * t; o[2] += (c2[2] - o[2]) * t; };
  const o = [0, 0, 0];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N, v = y / N, w = (warp(u, v) - 0.5) * 0.08, uu = u + w, vv = v - w * 0.7;
    o[0] = K[0]; o[1] = K[1]; o[2] = K[2];
    mix(o, LT, sstep(0.45, 0.62, low(uu, vv)));
    mix(o, GR, sstep(0.52, 0.56, green(uu, vv)) * 0.9);
    mix(o, BR, sstep(0.575, 0.605, brown(uu + 0.31, vv + 0.17)) * 0.85);
    mix(o, DK, sstep(0.64, 0.66, dark(uu + 0.53, vv)) * 0.85);
    mix(o, CR, sstep(0.63, 0.65, cream(uu + 0.11, vv + 0.41)) * 0.8);
    const f = weave(x, y, r), i = (y * N + x) * 4;
    d[i] = o[0] * f; d[i + 1] = o[1] * f; d[i + 2] = o[2] * f; d[i + 3] = 255;
  }
  g.putImageData(im, 0, 0); return c;
}
// CADPAT: square pixels in four greens and black, in layered blotches
function cadpatTile(doc) {
  const N = TILE, C = 128, S = N / C, c = newCanvas(doc, N), g = c.getContext('2d'), im = g.createImageData(N, N), d = im.data, r = rnd(9);
  const f1 = fbm(101, 7, 5, 3), f2 = fbm(131, 10, 7, 3), f3 = fbm(171, 18, 13, 2), jit = rnd(13);
  const L = hexRGB(0x8a9663), M = hexRGB(0x66744a), D = hexRGB(0x435130), K = hexRGB(0x2e3026);
  for (let cy = 0; cy < C; cy++) for (let cx = 0; cx < C; cx++) {
    const u = cx / C, v = cy / C, j = (jit() - 0.5) * 0.045;
    let col = L;
    if (f1(u, v) + j > 0.505) col = M;
    if (f2(u + 0.37, v + 0.21) + j > 0.585) col = D;
    if (f3(u + 0.13, v + 0.57) + j > 0.655) col = K;
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const px = cx * S + x, py = cy * S + y, f = weave(px, py, r), i = (py * N + px) * 4;
      d[i] = col[0] * f; d[i + 1] = col[1] * f; d[i + 2] = col[2] * f; d[i + 3] = 255;
    }
  }
  g.putImageData(im, 0, 0); return c;
}
// plain cloth (coloured by the vertices): near white, a faint mottle and the weave
function plainTile(doc) {
  const N = TILE, c = newCanvas(doc, N), g = c.getContext('2d'), im = g.createImageData(N, N), d = im.data, r = rnd(17), m = fbm(191, 6, 6, 3);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const f = 238 * weave(x, y, r) * (0.97 + (m(x / N, y / N) - 0.5) * 0.1), i = (y * N + x) * 4;
    d[i] = d[i + 1] = d[i + 2] = Math.min(255, f); d[i + 3] = 255;
  }
  g.putImageData(im, 0, 0); return c;
}
// decals, in pixels of the decal quadrant (its top-left corner is 1024, 1024)
const DEC = {
  usFlag: [16, 16, 300, 170], caFlag: [340, 16, 300, 150], caSub: [660, 16, 300, 150],
  usUnit: [16, 220, 220, 260], caLeaf: [260, 220, 240, 240], usRank: [520, 220, 200, 200], caRank: [740, 220, 200, 200],
  usTape: [16, 500, 480, 90], caTape: [16, 610, 480, 90], usName: [520, 500, 480, 90],
};
const LEAF = [[0, -1], [0.1, -0.78], [0.36, -0.9], [0.28, -0.5], [0.62, -0.62], [0.54, -0.42], [0.86, -0.28], [0.74, -0.1], [0.95, 0.12], [0.5, 0.14], [0.58, 0.38], [0.07, 0.3], [0.08, 0.75],
  [-0.08, 0.75], [-0.07, 0.3], [-0.58, 0.38], [-0.5, 0.14], [-0.95, 0.12], [-0.74, -0.1], [-0.86, -0.28], [-0.54, -0.42], [-0.62, -0.62], [-0.28, -0.5], [-0.36, -0.9], [-0.1, -0.78]];
function leaf(g, cx, cy, s, col) { g.fillStyle = col; g.beginPath(); LEAF.forEach(([x, y], i) => i ? g.lineTo(cx + x * s, cy + y * s) : g.moveTo(cx + x * s, cy + y * s)); g.closePath(); g.fill(); }
function chevrons(g, cx, cy, w, n, col, up = true) {
  g.strokeStyle = col; g.lineWidth = w * 0.12; g.lineCap = 'butt';
  for (let k = 0; k < n; k++) { const y = cy + k * w * 0.22 * (up ? 1 : -1); g.beginPath(); g.moveTo(cx - w / 2, y + w * 0.25 * (up ? 1 : -1)); g.lineTo(cx, y); g.lineTo(cx + w / 2, y + w * 0.25 * (up ? 1 : -1)); g.stroke(); }
}
function drawDecals(g, ox, oy) {
  const R = (k, f) => { const [x, y, w, h] = DEC[k]; g.save(); g.translate(ox + x, oy + y); f(w, h); g.restore(); };
  const border = (w, h, col, lw = 6) => { g.strokeStyle = col; g.lineWidth = lw; g.strokeRect(lw / 2, lw / 2, w - lw, h - lw); };
  // US flag worn on the right shoulder: reversed, stars toward the front (the right of the patch)
  R('usFlag', (w, h) => {
    for (let i = 0; i < 13; i++) { g.fillStyle = i % 2 ? '#f2efe6' : '#a3232b'; g.fillRect(0, i * h / 13, w, h / 13 + 1); }
    const cw = w * 0.42, ch = h * 7 / 13; g.fillStyle = '#26315a'; g.fillRect(w - cw, 0, cw, ch);
    g.fillStyle = '#f2efe6'; for (let r = 0; r < 9; r++) for (let k = 0; k < (r % 2 ? 5 : 6); k++) { g.beginPath(); g.arc(w - cw + (k + (r % 2 ? 1 : 0.5)) * cw / 6, (r + 0.6) * ch / 9.4, 3.2, 0, 7); g.fill(); }
    border(w, h, '#3b3428', 8);
  });
  R('caFlag', (w, h) => { g.fillStyle = '#c4262e'; g.fillRect(0, 0, w, h); g.fillStyle = '#f4f1ea'; g.fillRect(w / 4, 0, w / 2, h); leaf(g, w / 2, h / 2 - 2, h * 0.36, '#c4262e'); border(w, h, '#2e2a22', 6); });
  R('caSub', (w, h) => { g.fillStyle = '#3e4430'; g.fillRect(0, 0, w, h); g.fillStyle = '#2b3022'; g.fillRect(0, 0, w / 4, h); g.fillRect(w * 3 / 4, 0, w / 4, h); leaf(g, w / 2, h / 2 - 2, h * 0.36, '#23271b'); border(w, h, '#1e2118', 6); });
  R('usUnit', (w, h) => {
    g.fillStyle = '#8c8164'; g.beginPath(); g.moveTo(10, 10); g.lineTo(w - 10, 10); g.lineTo(w - 10, h * 0.62); g.quadraticCurveTo(w - 10, h - 20, w / 2, h - 8); g.quadraticCurveTo(10, h - 20, 10, h * 0.62); g.closePath(); g.fill();
    g.strokeStyle = '#2a2620'; g.lineWidth = 8; g.stroke();
    g.fillStyle = '#2a2620'; g.beginPath(); g.moveTo(w / 2, 40); g.lineTo(w / 2 + 50, h * 0.55); g.lineTo(w / 2, h * 0.47); g.lineTo(w / 2 - 50, h * 0.55); g.closePath(); g.fill();
    chevrons(g, w / 2, h * 0.62, 90, 2, '#2a2620');
  });
  R('caLeaf', (w, h) => { g.fillStyle = '#5a6142'; g.fillRect(0, 0, w, h); g.save(); g.translate(w / 2, h / 2); g.rotate(Math.PI / 4); g.fillStyle = '#4a5136'; g.fillRect(-w * 0.34, -w * 0.34, w * 0.68, w * 0.68); g.strokeStyle = '#22261a'; g.lineWidth = 7; g.strokeRect(-w * 0.34, -w * 0.34, w * 0.68, w * 0.68); g.restore(); leaf(g, w / 2, h / 2 + 4, w * 0.24, '#1f2318'); });
  R('usRank', (w, h) => { g.fillStyle = '#8d8162'; g.fillRect(0, 0, w, h); chevrons(g, w / 2, h * 0.24, w * 0.72, 3, '#24211b'); g.lineWidth = 10; g.beginPath(); g.moveTo(w * 0.14, h * 0.78); g.quadraticCurveTo(w / 2, h * 0.95, w * 0.86, h * 0.78); g.stroke(); border(w, h, '#3a3428', 6); });
  R('caRank', (w, h) => { g.fillStyle = '#4b5237'; g.fillRect(0, 0, w, h); leaf(g, w / 2, h * 0.27, w * 0.17, '#1d2017'); chevrons(g, w / 2, h * 0.55, w * 0.7, 2, '#1d2017'); border(w, h, '#262a1d', 6); });
  const tape = (bg, txt, col) => (w, h) => { g.fillStyle = bg; g.fillRect(0, 0, w, h); g.fillStyle = col; g.font = `bold ${h * 0.62 | 0}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(txt, w / 2, h / 2 + 3); border(w, h, '#2a261e', 5); };
  R('usTape', tape('#a39672', 'U.S. ARMY', '#1d1b17'));
  R('usName', tape('#a39672', 'PSYCHO', '#1d1b17'));
  R('caTape', tape('#5e6543', 'OPERA', '#14160f'));
}
let atlasTex = null, tileCanvas = null;
function atlas(doc = globalThis.document) {
  if (atlasTex) return atlasTex;
  const c = newCanvas(doc, AT), g = c.getContext('2d');
  const mc = multicamTile(doc), cp = cadpatTile(doc), pl = plainTile(doc);
  tileCanvas = { mc, cp, pl };
  for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) { g.drawImage(mc, i * TILE, j * TILE); g.drawImage(cp, 1024 + i * TILE, j * TILE); g.drawImage(pl, i * TILE, 1024 + j * TILE); }
  g.fillStyle = '#ededed'; g.fillRect(1024, 1024, 1024, 1024);
  drawDecals(g, 1024, 1024);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  atlasTex = t; return t;
}
export const soldierMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0 });
let matReady = false;
function readyMat() { if (!matReady) { soldierMat.map = atlas(); soldierMat.needsUpdate = true; matReady = true; } return soldierMat; }

// ---------------------------------------------------------------- geometry kit
const V3 = THREE.Vector3;
const tf = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => new THREE.Matrix4().compose(new V3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new V3(sx, sy, sz));
// a tube along y from rings {y, rx, rz, x, z}, cross-sections between an ellipse and a rounded square (sq 2..4)
function loft(rings, n, { top = false, bot = false, sq = 2, gap = 0 } = {}) {
  const pos = [], idx = [];
  for (const r of rings) for (let j = 0; j < n; j++) {
    const a = j / n * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), e = 2 / (r.sq || sq);
    pos.push((r.x || 0) + r.rx * Math.sign(c) * Math.abs(c) ** e, r.y, (r.z || 0) + r.rz * Math.sign(s) * Math.abs(s) ** e);
  }
  for (let i = 0; i < rings.length - 1; i++) for (let j = 0; j < n; j++) {
    if (gap && Math.abs(((j + 0.5) / n * Math.PI * 2) - Math.PI * 1.5) < gap / 2) continue;
    const a = i * n + j, b = i * n + (j + 1) % n, c = a + n, d = b + n;
    if (rings[i + 1].y > rings[i].y) idx.push(a, c, b, b, c, d); else idx.push(a, b, c, b, d, c);
  }
  const last = rings.length - 1, iTop = rings[last].y > rings[0].y ? last : 0, iBot = iTop ? 0 : last;
  const cap = (ri, isTop) => {
    const r = rings[ri], ci = pos.length / 3; pos.push(r.x || 0, r.y + (isTop ? 1 : -1) * Math.min(r.rx, r.rz) * 0.25, r.z || 0);
    for (let j = 0; j < n; j++) { const a = ri * n + j, b = ri * n + (j + 1) % n; if (isTop) idx.push(b, a, ci); else idx.push(a, b, ci); }
  };
  if (top) cap(iTop, true);
  if (bot) cap(iBot, false);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
const R = (y, rx, rz, z = 0, x = 0, sq) => ({ y, rx, rz, z, x, sq });
const rbox = (w, h, d, q, r = 0.008) => q === 0 && Math.min(w, h, d) > r * 2.2 ? new RoundedBoxGeometry(w, h, d, 1, r) : new THREE.BoxGeometry(w, h, d);
const ell = (ws, hs, t0 = 0, tl = Math.PI) => new THREE.SphereGeometry(1, ws, hs, 0, Math.PI * 2, t0, tl);
const tubeGeo = (n) => new THREE.CylinderGeometry(1, 1, 1, n, 1, true);
// matrix for a tube of radius r from a to b
function along(a, b, r) {
  const A = new V3(...a), B = new V3(...b), d = B.clone().sub(A), L = d.length();
  return new THREE.Matrix4().compose(A.clone().add(B).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(new V3(0, 1, 0), d.normalize()), new V3(r, L, r));
}
function strap(a, b, w, t) {
  const A = new V3(...a), B = new V3(...b), d = B.clone().sub(A), L = d.length();
  return new THREE.Matrix4().compose(A.clone().add(B).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(new V3(0, 1, 0), d.normalize()), new V3(w, L, t));
}
const lin = h => new THREE.Color(h); // sRGB hex -> working (linear) colour
class Kit {
  constructor(seed) { this.g = []; const r = rnd(seed); this.off = [r() * PER, r() * PER, r() * PER]; }
  // spec: { t: 'mc'|'cp'|'plain' texture quadrant, c: colour, k: brightness, d: decal {n: normal axis vector, r: rect key, b: [a0,a1,b0,b1] in local coords}, f(x,y,z) shade }
  add(geo, spec, m) {
    let g = geo.index ? geo.toNonIndexed() : geo.clone();
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    if (!g.attributes.normal) g.computeVertexNormals();
    if (m) g.applyMatrix4(m);
    g.clearGroups(); this.paint(g, spec); this.g.push(g); return this;
  }
  paint(g, s) {
    const P = g.attributes.position.array, n = P.length / 3, uv = new Float32Array(n * 2), col = new Float32Array(n * 3);
    const base = lin(s.c ?? 0xffffff).multiplyScalar(s.k ?? 1), q = QUV[s.t === 'flat' ? 'plain' : s.t || 'plain'], sc = 0.5 / (2 * PER), [ox, oy, oz] = this.off;
    const e1 = new V3(), e2 = new V3(), fn = new V3();
    for (let i = 0; i < n; i += 3) {
      e1.set(P[i * 3 + 3] - P[i * 3], P[i * 3 + 4] - P[i * 3 + 1], P[i * 3 + 5] - P[i * 3 + 2]);
      e2.set(P[i * 3 + 6] - P[i * 3], P[i * 3 + 7] - P[i * 3 + 1], P[i * 3 + 8] - P[i * 3 + 2]);
      fn.crossVectors(e1, e2).normalize();
      const d = s.d;
      if (s.t === 'flat') { for (let k = i; k < i + 3; k++) { uv[k * 2] = FLAT[0]; uv[k * 2 + 1] = FLAT[1]; } continue; }
      if (d && fn.dot(d.n) > 0.5) {
        // decal: flat projection along its axis into its rectangle of the texture
        const [rx, ry, rw, rh] = DEC[d.r], [a0, a1, b0, b1] = d.b;
        for (let k = i; k < i + 3; k++) {
          const x = P[k * 3], y = P[k * 3 + 1], z = P[k * 3 + 2], a = Math.abs(d.n.x) > 0.5 ? z : x, b = Math.abs(d.n.y) > 0.5 ? z : y;
          const fu = Math.max(0, Math.min(1, (a - a0) / (a1 - a0))), fv = Math.max(0, Math.min(1, (b - b0) / (b1 - b0)));
          uv[k * 2] = (1024 + rx + fu * rw) / AT; uv[k * 2 + 1] = 1 - (1024 + ry + (1 - fv) * rh) / AT;
        }
        continue;
      }
      // box projection by the face's facing, kept near the middle of the quadrant (the tiles repeat every PER)
      const ax = Math.abs(fn.x), ay = Math.abs(fn.y), az = Math.abs(fn.z), A = [], B = [];
      for (let k = i; k < i + 3; k++) {
        const x = P[k * 3] + ox, y = P[k * 3 + 1] + oy, z = P[k * 3 + 2] + oz;
        if (ax >= ay && ax >= az) { A.push(z * Math.sign(fn.x)); B.push(y); } else if (ay >= az) { A.push(x); B.push(z); } else { A.push(-x * Math.sign(fn.z)); B.push(y); }
      }
      const ca = (A[0] + A[1] + A[2]) / 3, cb = (B[0] + B[1] + B[2]) / 3, sa = Math.floor((ca - PER / 2) / PER) * PER, sb = Math.floor((cb - PER / 2) / PER) * PER;
      for (let j = 0; j < 3; j++) { uv[(i + j) * 2] = q[0] + (A[j] - sa) * sc; uv[(i + j) * 2 + 1] = q[1] + (B[j] - sb) * sc; }
    }
    for (let k = 0; k < n; k++) {
      const f = s.f ? s.f(P[k * 3], P[k * 3 + 1], P[k * 3 + 2]) : 1;
      col[k * 3] = base.r * f; col[k * 3 + 1] = base.g * f; col[k * 3 + 2] = base.b * f;
    }
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  }
  geo() { const out = mergeGeometries(this.g); for (const x of this.g) x.dispose(); out.userData.keep = true; out.computeBoundingSphere(); return out; }
}
// a flat patch on a surface: its face toward n gets the decal
const patch = (K, q, rect, w, h, x, y, z, n, rot = [0, 0, 0], t = 0.006) => {
  const nx = n[0], nz = n[2], ny = n[1];
  const dims = Math.abs(nx) ? [t, h, w] : Math.abs(ny) ? [w, t, h] : [w, h, t];
  const N = new V3(...n), M = tf(x, y, z, ...rot);
  // decal bounds in local coordinates (after the patch's own small rotation the projection is close enough)
  const hw = w / 2, hh = h / 2, a = Math.abs(nx) ? z : x, b = y;
  let a0, a1; if (nx > 0) { a0 = a + hw; a1 = a - hw; } else if (nx < 0) { a0 = a - hw; a1 = a + hw; } else if (nz < 0) { a0 = a + hw; a1 = a - hw; } else { a0 = a - hw; a1 = a + hw; }
  K.add(rbox(...dims, q, 0.002), { c: 0xffffff, d: { n: N, r: rect, b: [a0, a1, b - hh, b + hh] } }, M);
};

// ---------------------------------------------------------------- the two sides
const STYLE = {
  A: { // US Army, OCP (multicam)
    camo: 'mc', gearT: 'mc', gearC: 0xd8ccb0, pouchC: 0xcfc2a2, web: 0x8d7c5b, boot: 0xa88d63, sole: 0x3b3229, lace: 0x5d4b35,
    glove: 0x9d8660, knuck: 0x7b694c, pad: 0x8f7d5a, strap: 0x6c5f47, headset: 0x5d6048, band: 0x7f7156, shirt: 0xa8956e,
    radio: 0x222220, rail: 0x3c3b34, shroud: 0x1e1e1c, hair: 0x3b2c1f, belt: false, elbow: false, tq: false,
    armR: 'usFlag', armL: 'usUnit', chest: [['usRank', 0.06, 0.07, 0, 0.44], ['usTape', 0.1, 0.022, -0.078, 0.488], ['usName', 0.1, 0.022, 0.078, 0.488]], helmIFF: true,
  },
  B: { // Canadian Army, CADPAT (temperate woodland)
    camo: 'cp', gearT: 'plain', gearC: 0x6b6f4a, pouchC: 0x666b46, web: 0x5a5f40, boot: 0x4c4335, sole: 0x24211c, lace: 0x2c2820,
    glove: 0x7a785a, knuck: 0x55553f, pad: 0x4e5438, strap: 0x3e4330, headset: 0x4b5038, band: 0x4f553a, shirt: 0x4b5633,
    radio: 0x1f201c, rail: 0x34362c, shroud: 0x1e1e1c, hair: 0x2f241a, belt: true, elbow: true, tq: true,
    armR: 'caLeaf', armL: 'caFlag', chest: [['caRank', 0.05, 0.055, 0, 0.44], ['caTape', 0.105, 0.024, 0, 0.488]], helmIFF: true,
  },
};
const SKINS = [0xc99a78, 0xa5734f, 0x7a5236, 0xe0b896, 0x5c3c28];
export const SKIN_COUNT = SKINS.length;
const DETAIL = [{ n: 16, h: 12 }, { n: 9, h: 7 }, { n: 6, h: 4 }];

// ---------------- hips: trousers, the jacket's tail, (Canada) the battle belt
function hips(K, S, q) {
  const n = DETAIL[q].n, C = { t: S.camo };
  K.add(loft([R(-0.13, 0.15, 0.1), R(-0.06, 0.168, 0.112), R(0.02, 0.172, 0.115), R(0.1, 0.166, 0.11), R(0.15, 0.156, 0.104)], n, { top: true, bot: true, sq: 2.3 }), { ...C, f: (x, y) => y < -0.09 ? 0.82 : 1 });
  K.add(loft([R(-0.085, 0.19, 0.13), R(0.0, 0.187, 0.127), R(0.15, 0.177, 0.12)], n, { sq: 2.5 }), C);
  if (q < 2) {
    for (const s of [-1, 1]) {
      K.add(rbox(0.085, 0.085, 0.014, q, 0.004), C, tf(s * 0.085, -0.035, -0.129, 0, s * -0.32, 0)); // lower jacket pockets
      K.add(rbox(0.089, 0.03, 0.017, q, 0.004), { ...C, k: 0.9 }, tf(s * 0.085, 0.01, -0.131, 0, s * -0.32, s * 0.08));
    }
    K.add(new THREE.BoxGeometry(0.02, 0.16, 0.008), { ...C, k: 0.85 }, tf(0, 0.005, -0.131)); // zip placket
  }
  if (S.belt) {
    K.add(loft([R(0.03, 0.2, 0.139), R(0.105, 0.2, 0.139)], n, { sq: 2.6 }), { c: S.gearC, t: 'plain', k: 0.95 });
    if (q < 2) K.add(rbox(0.075, 0.05, 0.016, q, 0.004), { c: 0x26261f, t: 'flat' }, tf(0, 0.068, -0.143));
    for (const s of [-1, 1]) {
      K.add(rbox(0.055, 0.105, 0.09, q, 0.01), { c: S.pouchC, t: 'plain' }, tf(s * 0.205, 0.035, -0.035, 0, 0, 0));
      if (q < 2) K.add(rbox(0.059, 0.032, 0.094, q, 0.006), { c: S.pouchC, t: 'plain', k: 0.88 }, tf(s * 0.207, 0.083, -0.035));
      if (q === 0) K.add(rbox(0.05, 0.075, 0.05, q, 0.008), { c: S.pouchC, t: 'plain', k: 0.93 }, tf(s * 0.12, 0.045, 0.15, 0, s * 0.25, 0));
    }
  }
}
// ---------------- torso: jacket, plate carrier, pouches, radio, patches
function torso(K, S, q, team) {
  const n = DETAIL[q].n, C = { t: S.camo }, G = { t: S.gearT, c: S.gearC }, P = { t: S.gearT, c: S.pouchC };
  K.add(loft([R(0.04, 0.172, 0.116), R(0.15, 0.168, 0.112), R(0.28, 0.172, 0.116), R(0.38, 0.187, 0.122, -0.004), R(0.46, 0.197, 0.124, -0.004), R(0.52, 0.188, 0.116), R(0.565, 0.158, 0.098), R(0.6, 0.1, 0.078), R(0.625, 0.068, 0.066)], n, { sq: 2.5 }), C);
  if (q < 2) for (const s of [-1, 1]) K.add(ell(DETAIL[q].n - 4, DETAIL[q].h - 4), C, tf(s * 0.19, 0.497, 0.002, 0, 0, 0, 0.056, 0.06, 0.06)); // deltoids
  K.add(loft([R(0.585, 0.094, 0.088), R(0.622, 0.09, 0.084, 0.003), R(0.66, 0.082, 0.076, 0.01)], q === 0 ? 18 : n, { gap: q === 2 ? 0 : 1.1 }), { ...C, k: 0.95 }); // collar, open at the front
  if (q < 2) K.add(ell(8, 5), { c: S.shirt }, tf(0, 0.605, -0.06, 0, 0, 0, 0.042, 0.028, 0.02));
  // plate carrier
  K.add(rbox(0.29, 0.31, 0.055, q, 0.014), G, tf(0, 0.355, -0.142, 0.04));
  K.add(rbox(0.3, 0.34, 0.05, q, 0.014), G, tf(0, 0.37, 0.137, -0.03));
  K.add(loft([R(0.195, 0.207, 0.143), R(0.33, 0.209, 0.145)], n, { sq: 2.7 }), { ...G, k: 0.96 });
  for (const s of [-1, 1]) { // shoulder straps over the top of the shoulders
    const f = [s * 0.095, 0.5, -0.165], t0 = [s * 0.1, 0.607, -0.05], t1 = [s * 0.1, 0.607, 0.06], b = [s * 0.1, 0.52, 0.158];
    const SB = q === 0 ? new RoundedBoxGeometry(1, 1, 1, 1, 0.25) : new THREE.BoxGeometry(1, 1, 1);
    K.add(SB, G, strap(f, t0, 0.056, 0.017)); K.add(SB, G, strap(t0, t1, 0.056, 0.017)); K.add(SB, G, strap(t1, b, 0.056, 0.017));
  }
  if (q === 0) {
    for (let y = 0.225; y < 0.52; y += 0.045) K.add(new THREE.BoxGeometry(0.27, 0.024, 0.008), { c: S.web, t: 'plain' }, tf(0, y, 0.165, -0.03)); // webbing on the back
    for (const y of [0.405, 0.45]) for (const s of [-1, 1]) K.add(new THREE.BoxGeometry(0.075, 0.022, 0.008), { c: S.web, t: 'plain' }, tf(s * 0.1, y, -0.173, 0.04));
    for (const s of [-1, 1]) for (const y of [0.235, 0.28]) K.add(new THREE.BoxGeometry(0.006, 0.022, 0.1), { c: S.web, t: 'plain' }, tf(s * 0.213, y, 0.02));
    K.add(rbox(0.07, 0.018, 0.024, q, 0.006), { c: S.strap }, tf(0, 0.548, 0.16)); // drag handle
  }
  // three magazine pouches, a radio, side pouches
  const mags = [0.088, 0.018, -0.052];
  if (q < 2) for (const x of mags) {
    K.add(rbox(0.064, 0.12, 0.05, q, 0.008), P, tf(x, 0.262, -0.193, 0.04));
    K.add(rbox(0.067, 0.04, 0.055, q, 0.008), { ...P, k: 0.9 }, tf(x, 0.33, -0.196, 0.04));
    if (q === 0) K.add(new THREE.BoxGeometry(0.068, 0.012, 0.054), { c: S.web, t: 'plain' }, tf(x, 0.255, -0.194, 0.04));
  } else K.add(new THREE.BoxGeometry(0.21, 0.14, 0.05), P, tf(0.018, 0.275, -0.19, 0.04));
  if (q < 2) {
    K.add(rbox(0.058, 0.11, 0.05, q, 0.008), P, tf(-0.122, 0.262, -0.19, 0.04, 0.2, 0));
    K.add(rbox(0.048, 0.1, 0.032, q, 0.006), { c: S.radio, t: 'flat' }, tf(-0.124, 0.345, -0.192, 0.04, 0.2, 0));
    K.add(tubeGeo(4), { c: 0x141414, t: 'flat' }, along([-0.13, 0.39, -0.19], [-0.145, 0.56, -0.18], 0.004)); // antenna
    for (const s of [-1, 1]) {
      K.add(rbox(0.055, 0.115, 0.085, q, 0.01), P, tf(s * 0.218, 0.255, -0.04, 0, s * 0.25, 0));
      K.add(rbox(0.058, 0.035, 0.088, q, 0.007), { ...P, k: 0.88 }, tf(s * 0.22, 0.322, -0.04, 0, s * 0.25, 0));
    }
  }
  if (q === 0) {
    // push-to-talk on the chest, its cable up to the collar
    if (!S.tq) {
      K.add(rbox(0.032, 0.055, 0.024, q, 0.006), { c: S.radio, t: 'flat' }, tf(-0.098, 0.54, -0.132, -0.83));
      K.add(tubeGeo(4), { c: 0x161616, t: 'flat' }, along([-0.1, 0.565, -0.105], [-0.085, 0.62, -0.06], 0.003));
    }
    // patches and tapes on the chest
    for (const [rect, w, h, x, y] of S.chest) patch(K, q, rect, w, h, x, y, -0.172, [0, 0, -1], [0.04, 0, 0]);
    if (S.tq) { // a tourniquet on the shoulder strap
      K.add(rbox(0.03, 0.09, 0.028, q, 0.008), { c: 0x1c1c1b, t: 'flat' }, tf(-0.098, 0.545, -0.128, -0.83));
      K.add(rbox(0.034, 0.018, 0.03, q, 0.004), { c: 0xb3261e, t: 'flat' }, tf(-0.098, 0.578, -0.098, -0.83));
    }
    // velcro panel and IFF marker on the back
    K.add(rbox(0.13, 0.08, 0.006, q, 0.002), { ...G, k: 0.82 }, tf(0, 0.465, 0.166, -0.03));
    K.add(rbox(0.045, 0.03, 0.005, q, 0.002), { c: TEAMS[team].color, k: 1.15 }, tf(0, 0.468, 0.171, -0.03));
  }
}
// ---------------- head: face, glasses, headset
function head(K, S, q, skin) {
  const n = q === 0 ? 20 : DETAIL[q].n, SK = { c: skin, t: 'flat' }, D = DETAIL[q];
  K.add(loft([R(-0.03, 0.05, 0.05, 0.006), R(0.05, 0.048, 0.05, 0.004), R(0.08, 0.05, 0.054, 0.002)], Math.min(n, 12)), SK);
  K.add(loft([R(0.062, 0.05, 0.054, 0.004), R(0.082, 0.058, 0.07, -0.012), R(0.1, 0.068, 0.084, -0.016), R(0.125, 0.074, 0.09, -0.014), R(0.155, 0.079, 0.096, -0.008), R(0.185, 0.082, 0.099, -0.004), R(0.22, 0.081, 0.1), R(0.25, 0.074, 0.092, 0.002), R(0.275, 0.058, 0.074, 0.004), R(0.29, 0.03, 0.04, 0.004)], n, { top: true, sq: 2.2 }), SK);
  if (q < 2) {
    K.add(new THREE.SphereGeometry(1, q === 0 ? 14 : 8, q === 0 ? 7 : 4, -0.3, Math.PI + 0.6, Math.PI * 0.18, Math.PI * 0.52), { c: S.hair, t: 'plain', k: 0.9 }, tf(0, 0.19, 0.004, 0, 0, 0, 0.085, 0.104, 0.103)); // short hair at the back
    K.add(new THREE.BoxGeometry(0.022, 0.046, 0.03), SK, tf(0, 0.165, -0.112, -0.28)); // nose
    K.add(ell(8, 6), SK, tf(0, 0.146, -0.122, 0, 0, 0, 0.014, 0.012, 0.013));
    K.add(rbox(0.105, 0.012, 0.016, q, 0.005), { c: skin, t: 'flat', k: 0.94 }, tf(0, 0.205, -0.098)); // brow
    for (const s of [-1, 1]) {
      K.add(ell(8, 6), { c: 0xe4dfd4, t: 'flat' }, tf(s * 0.031, 0.186, -0.1, 0, 0, 0, 0.0115, 0.0068, 0.0105));
      if (q === 0) K.add(ell(8, 4, 0, Math.PI / 2), SK, tf(s * 0.031, 0.1875, -0.1005, 0, 0, 0, 0.0122, 0.0058, 0.0113)); // upper lid
      K.add(ell(6, 4), { c: 0x34271b, t: 'flat' }, tf(s * 0.031, 0.1855, -0.1097, 0, 0, 0, 0.005, 0.005, 0.0022));
    }
    K.add(new THREE.BoxGeometry(0.112, 0.006, 0.006), { c: 0x1d1d1d, t: 'flat' }, tf(0, 0.2, -0.121)); // glasses: top bar
  }
  if (q === 0) {
    K.add(ell(10, 6), SK, tf(0, 0.094, -0.086, 0, 0, 0, 0.024, 0.015, 0.013)); // chin
    for (const s of [-1, 1]) {
      K.add(new THREE.BoxGeometry(0.034, 0.007, 0.006), { c: S.hair, t: 'flat' }, tf(s * 0.031, 0.21, -0.11, 0, 0, s * -0.1)); // eyebrows
      K.add(new THREE.BoxGeometry(0.007, 0.03, 0.02), { c: S.hair, t: 'flat' }, tf(s * 0.079, 0.183, -0.025)); // sideburns
      // glasses: rims and arms
      K.add(new THREE.BoxGeometry(0.044, 0.004, 0.004), { c: 0x1d1d1d, t: 'flat' }, tf(s * 0.031, 0.166, -0.118, 0, s * 0.12, 0));
      K.add(new THREE.BoxGeometry(0.004, 0.036, 0.004), { c: 0x1d1d1d, t: 'flat' }, tf(s * 0.056, 0.185, -0.112, 0, s * 0.35, 0));
      K.add(new THREE.BoxGeometry(0.004, 0.006, 0.1), { c: 0x1d1d1d, t: 'flat' }, tf(s * 0.079, 0.196, -0.065));
      K.add(ell(6, 4), { c: skin, t: 'flat', k: 0.95 }, tf(s * 0.084, 0.172, 0.008, 0, 0, 0, 0.012, 0.03, 0.02)); // ears
    }
    K.add(new THREE.BoxGeometry(0.036, 0.005, 0.006), { c: skin, t: 'flat', k: 0.6 }, tf(0, 0.124, -0.105)); // mouth
    K.add(ell(8, 4), { c: skin, t: 'flat', k: 0.8 }, tf(0, 0.118, -0.1, 0, 0, 0, 0.013, 0.0045, 0.005)); // lower lip
    K.add(tubeGeo(4), { c: 0x161616, t: 'flat' }, along([-0.1, 0.13, 0.0], [-0.085, 0.0, -0.035], 0.003)); // headset cable
    K.add(tubeGeo(4), { c: S.strap }, along([0.092, 0.135, 0.005], [0.03, 0.075, -0.07], 0.005)); // chin strap
    K.add(tubeGeo(4), { c: S.strap }, along([-0.092, 0.135, 0.005], [-0.03, 0.075, -0.07], 0.005));
    K.add(tubeGeo(4), { c: S.strap }, along([-0.032, 0.075, -0.07], [0.032, 0.075, -0.07], 0.005));
    K.add(tubeGeo(5), { c: 0x1d1d1b, t: 'flat' }, along([0.1, 0.15, -0.02], [0.055, 0.115, -0.095], 0.004)); // boom mic
    K.add(ell(6, 4), { c: 0x1d1d1b, t: 'flat' }, tf(0.052, 0.113, -0.098, 0, 0, 0, 0.009, 0.009, 0.009));
  }
  // headset ear cups
  for (const s of [-1, 1]) {
    K.add(new THREE.CylinderGeometry(0.043, 0.043, 0.032, Math.max(8, D.n), 1), { c: S.headset }, tf(s * 0.1, 0.165, 0.004, 0, 0, Math.PI / 2));
    if (q < 2) K.add(new THREE.CylinderGeometry(0.03, 0.036, 0.012, 10, 1), { c: S.headset, k: 0.8 }, tf(s * 0.121, 0.165, 0.004, 0, 0, Math.PI / 2));
    if (q === 0) K.add(new THREE.CylinderGeometry(0.039, 0.039, 0.012, 12, 1), { c: 0x232320, t: 'flat' }, tf(s * 0.079, 0.165, 0.004, 0, 0, Math.PI / 2));
  }
}
// ---------------- helmet (comes off on its own): cover, band, night-vision mount, side rails, headset band
function helmet(K, S, q, team) {
  const D = DETAIL[q], ws = q === 0 ? 26 : D.n + 3, hs = q === 0 ? 12 : D.h - 1;
  // the cut-away over the ears, and the front edge lifted above the brow
  const shape = g => {
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const ear = sstep(0.5, 0.85, Math.abs(x)) * (1 - sstep(0.15, 0.6, Math.abs(z - 0.1))), front = sstep(0.2, 0.85, -z);
      p.setY(i, y + Math.max(ear * 0.12, front * 0.15) * Math.max(0, 1 - (y + 0.19) / 0.42));
    }
    g.computeVertexNormals(); return g;
  };
  K.add(shape(ell(ws, hs, 0, Math.PI * 0.56)), { t: S.camo, k: 0.97 }, tf(0, 0.215, 0.004, 0, 0, 0, 0.139, 0.13, 0.153));
  if (q === 0) K.add(shape(ell(16, 8, 0, Math.PI * 0.55)), { c: 0x2a2a26, t: 'flat' }, tf(0, 0.215, 0.004, 0, 0, 0, -0.132, 0.123, 0.146));
  K.add(loft([R(0.252, 0.139, 0.153), R(0.274, 0.131, 0.145)], q === 0 ? 24 : D.n), { c: S.band }); // band
  if (q < 2) {
    K.add(rbox(0.056, 0.046, 0.02, q, 0.006), { c: S.shroud, t: 'flat' }, tf(0, 0.29, -0.144, -0.45)); // NVG shroud
    if (q === 0) K.add(rbox(0.02, 0.024, 0.016, q, 0.004), { c: 0x2a2a28, t: 'flat' }, tf(0, 0.272, -0.158, -0.45));
    for (const s of [-1, 1]) K.add(rbox(0.012, 0.022, 0.12, q, 0.004), { c: S.rail, t: 'flat' }, tf(s * 0.134, 0.222, 0.008, 0, 0, s * 0.2)); // rails
    K.add(rbox(0.075, 0.045, 0.01, q, 0.003), { t: S.camo, k: 0.8 }, tf(0, 0.276, 0.148, 0.48)); // velcro at the back
    if (S.helmIFF) K.add(rbox(0.032, 0.022, 0.004, q, 0.0015), { c: TEAMS[team].color, k: 1.15 }, tf(0, 0.278, 0.155, 0.48));
  }
  if (q === 0) for (const s of [-1, 1]) K.add(tubeGeo(6), { c: S.headset, k: 0.9 }, along([s * 0.1, 0.19, 0.004], [s * 0.118, 0.225, 0.004], 0.008));
}
// ---------------- arms
function upperArm(K, S, q, s, team) {
  const n = DETAIL[q].n, C = { t: S.camo };
  K.add(loft([R(-0.32, 0.047, 0.05), R(-0.27, 0.049, 0.052), R(-0.2, 0.054, 0.056), R(-0.12, 0.059, 0.061), R(-0.05, 0.065, 0.067), R(-0.005, 0.062, 0.064), R(0.03, 0.05, 0.056)], n, { top: true }), C);
  if (q < 2) {
    K.add(rbox(0.016, 0.12, 0.085, q, 0.006), C, tf(s * 0.062, -0.115, 0.002)); // shoulder pocket
    K.add(rbox(0.018, 0.034, 0.088, q, 0.006), { ...C, k: 0.88 }, tf(s * 0.064, -0.045, 0.002));
  }
  // the side's IFF band
  K.add(loft([R(-0.235, 0.0535, 0.0555), R(-0.208, 0.055, 0.057)], n), { c: TEAMS[team].color, k: 1.1 });
  if (q === 0) {
    const r = s > 0 ? S.armR : S.armL;
    if (r === 'usFlag' || r === 'caFlag') patch(K, q, r, 0.08, 0.05, s * 0.072, -0.1, 0.002, [s, 0, 0]);
    else patch(K, q, r, 0.065, r === 'usUnit' ? 0.075 : 0.065, s * 0.072, -0.11, 0.002, [s, 0, 0]);
    if (r === 'caFlag') patch(K, q, 'caSub', 0.062, 0.035, s * 0.068, -0.17, 0.004, [s, 0, 0]);
  } else if (q === 1) K.add(new THREE.BoxGeometry(0.006, 0.05, 0.075), { c: S.armR === 'usFlag' && s > 0 ? 0x8a4848 : s < 0 && S.armL === 'caFlag' ? 0xb84a46 : 0x4a4636 }, tf(s * 0.072, -0.1, 0.002));
}
function forearm(K, S, q, s) {
  const n = DETAIL[q].n, C = { t: S.camo };
  K.add(loft([R(0.03, 0.05, 0.052), R(-0.03, 0.052, 0.055, 0.004), R(-0.1, 0.049, 0.051), R(-0.19, 0.043, 0.045), R(-0.24, 0.044, 0.046), R(-0.268, 0.046, 0.048)], n, { bot: true }), C);
  if (q < 2) K.add(loft([R(-0.268, 0.047, 0.049), R(-0.242, 0.047, 0.049)], n), { ...C, k: 0.82 });
  if (S.elbow && q < 2) {
    K.add(ell(DETAIL[q].n, DETAIL[q].h, 0, Math.PI / 2), { c: S.pad }, tf(0, -0.012, 0.044, Math.PI / 2, 0, 0, 0.05, 0.026, 0.056));
    K.add(loft([R(-0.06, 0.052, 0.054), R(-0.042, 0.053, 0.055)], n), { c: S.strap });
  }
  glove(K, S, q, s);
}
function glove(K, S, q, s) {
  const GL = { c: S.glove }, KN = { c: S.knuck };
  K.add(loft([R(-0.29, 0.039, 0.043), R(-0.255, 0.042, 0.045)], DETAIL[q].n, { bot: true }), GL);
  if (q === 2) { K.add(new THREE.BoxGeometry(0.035, 0.12, 0.08), GL, tf(0, -0.345, -0.004)); return; }
  K.add(rbox(0.034, 0.09, 0.082, q, 0.012), GL, tf(0, -0.33, -0.004)); // palm
  if (q === 1) { K.add(rbox(0.03, 0.05, 0.078, q), GL, tf(-s * 0.008, -0.395, -0.004, 0, 0, s * 0.35)); return; }
  K.add(rbox(0.012, 0.03, 0.076, q, 0.005), KN, tf(s * 0.019, -0.362, -0.004)); // hard knuckles
  K.add(rbox(0.008, 0.045, 0.06, q, 0.003), KN, tf(s * 0.018, -0.318, 0));
  const fz = [-0.031, -0.0105, 0.0105, 0.03], len = [0.034, 0.038, 0.036, 0.03];
  fz.forEach((z, i) => {
    const a = [0, -0.372, z], b = [-s * 0.01, -0.372 - len[i], z], c = [-s * 0.028, -0.386 - len[i], z];
    K.add(tubeGeo(6), GL, along(a, b, 0.0105)); K.add(tubeGeo(6), GL, along(b, c, 0.0098));
    K.add(ell(6, 4), GL, tf(...b, 0, 0, 0, 0.0105, 0.0105, 0.0105)); K.add(ell(6, 4), GL, tf(...c, 0, 0, 0, 0.0098, 0.0098, 0.0098));
  });
  K.add(tubeGeo(6), GL, along([-s * 0.008, -0.31, -0.038], [-s * 0.02, -0.355, -0.055], 0.012)); // thumb
  K.add(ell(6, 4), GL, tf(-s * 0.02, -0.355, -0.055, 0, 0, 0, 0.012, 0.012, 0.012));
}
// ---------------- legs
function thigh(K, S, q, s) {
  const n = DETAIL[q].n, C = { t: S.camo };
  K.add(loft([R(-0.44, 0.057, 0.063), R(-0.34, 0.065, 0.07), R(-0.24, 0.078, 0.084), R(-0.12, 0.087, 0.093), R(-0.02, 0.093, 0.1), R(0.06, 0.09, 0.1)], n, { top: true }), C);
  if (q < 2) {
    K.add(rbox(0.03, 0.15, 0.125, q, 0.01), C, tf(s * 0.082, -0.205, 0.0, 0, 0, s * -0.06)); // cargo pocket
    K.add(rbox(0.032, 0.042, 0.13, q, 0.008), { ...C, k: 0.86 }, tf(s * 0.087, -0.117, 0.0, 0, 0, s * -0.06));
  }
}
function shin(K, S, q, s) {
  const D = DETAIL[q], n = D.n, C = { t: S.camo }, B = { c: S.boot };
  K.add(loft([R(-0.345, 0.05, 0.054), R(-0.33, 0.053, 0.057), R(-0.29, 0.046, 0.05), R(-0.2, 0.053, 0.059, 0.004), R(-0.1, 0.058, 0.066, 0.006), R(-0.02, 0.06, 0.066), R(0.04, 0.061, 0.066)], n), { ...C, f: (x, y) => 1 - Math.max(0, -0.25 - y) * 1.2 });
  // knee pad and its straps
  K.add(ell(D.n, D.h, 0, Math.PI / 2), { c: S.pad }, tf(0, -0.005, -0.045, -Math.PI / 2, 0, 0, 0.06, 0.045, 0.068));
  if (q === 0) {
    for (const y of [0.02, -0.03]) K.add(new THREE.BoxGeometry(0.06, 0.006, 0.012), { c: S.pad, k: 0.8 }, tf(0, y, -0.083, 0.15));
    K.add(loft([R(0.035, 0.061, 0.067), R(0.055, 0.061, 0.067)], n), { c: S.strap });
  }
  if (q < 2) K.add(loft([R(-0.075, 0.057, 0.065, 0.004), R(-0.055, 0.058, 0.066, 0.004)], n), { c: S.strap });
  // boot
  const dust = (x, y) => 1 + Math.max(0, -0.44 - y) * 4;
  K.add(loft([R(-0.452, 0.052, 0.078, -0.03), R(-0.425, 0.05, 0.066, -0.012), R(-0.37, 0.049, 0.056), R(-0.31, 0.05, 0.055)], n, { top: true }), { ...B, f: dust });
  K.add(rbox(0.098, 0.07, 0.24, q, 0.025), { ...B, f: dust }, tf(0, -0.462, -0.05));
  K.add(rbox(0.106, 0.024, 0.262, q, 0.008), { c: S.sole, t: 'flat' }, tf(0, -0.488, -0.052));
  if (q === 0) {
    K.add(rbox(0.04, 0.12, 0.012, q, 0.004), { c: S.boot, k: 0.82 }, tf(0, -0.385, -0.058, 0.2)); // tongue
    for (let i = 0; i < 6; i++) { const y = -0.33 - i * 0.02; K.add(new THREE.BoxGeometry(0.044, 0.005, 0.006), { c: S.lace }, tf(0, y, -0.062 - i * 0.004, 0.2)); }
    K.add(rbox(0.1, 0.03, 0.06, q, 0.01), { c: S.boot, k: 0.9 }, tf(0, -0.465, -0.15)); // toe cap
  }
}

// ---------------------------------------------------------------- building, caching and level of detail
const cache = new Map();
function partGeo(team, key, q, skin = 0) {
  const id = `${team}|${key}|${q}|${key === 'head' ? skin : 0}`;
  let g = cache.get(id); if (g) return g;
  const S = STYLE[team] || STYLE.A, s = key.endsWith('R') ? 1 : -1, K = new Kit(id.length * 131 + key.charCodeAt(0) * 7 + (key.charCodeAt(key.length - 1) | 0));
  const base = key.replace(/[LR]$/, '');
  if (base === 'hips') hips(K, S, q);
  else if (base === 'torso') torso(K, S, q, team);
  else if (base === 'head') head(K, S, q, SKINS[skin % SKINS.length]);
  else if (base === 'helm') helmet(K, S, q, team);
  else if (base === 'upper') upperArm(K, S, q, s, team);
  else if (base === 'fore') forearm(K, S, q, s);
  else if (base === 'thigh') thigh(K, S, q, s);
  else if (base === 'shin') shin(K, S, q, s);
  g = K.geo(); g.userData.part = id; cache.set(id, g); return g;
}
export const LOD_DIST = [0, 14, 55];
const T36 = Math.tan(36 * Math.PI / 180), _c = new V3(), _o = new V3();
// a level-of-detail switch that also counts the zoom of a scope (a narrower view brings the soldier closer)
class SoldierLOD extends THREE.LOD {
  update(camera) {
    const L = this.levels; if (L.length < 2) return;
    _c.setFromMatrixPosition(camera.matrixWorld); _o.setFromMatrixPosition(this.matrixWorld);
    const f = camera.isPerspectiveCamera ? Math.tan(camera.fov * Math.PI / 360) / T36 : 1, d = _c.distanceTo(_o) * f / (camera.zoom || 1);
    L[0].object.visible = true; let i = 1;
    for (; i < L.length; i++) {
      let ld = L[i].distance; if (L[i].object.visible) ld -= ld * L[i].hysteresis;
      if (d >= ld) { L[i - 1].object.visible = false; L[i].object.visible = true; } else break;
    }
    this._currentLevel = i - 1; for (; i < L.length; i++) L[i].object.visible = false;
  }
}
function attach(node, team, key, skin) {
  const lod = new SoldierLOD(), mat = readyMat();
  for (let q = 0; q < 3; q++) {
    const m = new THREE.Mesh(partGeo(team, key, q, skin), mat); m.castShadow = true; m.receiveShadow = q < 2; m.userData.lvl = q;
    lod.addLevel(m, LOD_DIST[q], 0.12);
  }
  for (let q = 1; q < 3; q++) lod.levels[q].object.visible = false;
  node.add(lod); return lod;
}
// ---------------------------------------------------------------- the soldier model (William's 3D model)
// One mesh for both sides (the US uniform is a recoloured texture), skinned to the game's own skeleton: the groups
// below are the bones, so animation, ragdolls, vehicles and hit zones drive it as they did the old body. Each body part
// is its own skinned mesh (so a severed limb can be hidden), with three detail levels. Until the files have loaded
// (or if they can't), soldiers use the built-in model above and switch over once they arrive.
const MDL = { ready: false, rig: null, geo: null, mats: {}, inv: null, hooks: [] };
export const soldierModelReady = () => MDL.ready;
export function onSoldierModel(f) { if (MDL.ready) f(); else MDL.hooks.push(f); }
const BONES = ['hips', 'torso', 'head', 'thighL', 'kneeL', 'thighR', 'kneeR', 'shL', 'elL', 'shR', 'elR'];
// rough bounds of each part around its own joint, for leaving off-screen parts out
const BOUND = { hips: [0, -0.05, 0, 0.36], torso: [0, 0.3, 0, 0.5], head: [0, 0.14, 0, 0.26], thigh: [0, -0.18, 0, 0.3], knee: [0, -0.26, 0, 0.36], sh: [0, -0.15, 0, 0.26], el: [0, -0.2, 0, 0.3] };
const RIG0 = { hipY: 0.95, thigh: [[-0.1, 0, 0], [0.1, 0, 0]], kneeY: -0.44, sh: [[-0.22, 0.52, 0], [0.22, 0.52, 0]], elY: -0.3, headY: 0.6, gun: [0.06, 0.4, -0.12] };
const procedural = new Set(); // bodies still on the built-in model
function sub(a, b) { return new V3(a[0] - b[0], a[1] - b[1], a[2] - b[2]); }
// use the model: buf is soldier.bin, tex = { A, B } base colour textures and the shared normal map
// the model's elbows and knees came with a hard switch from one bone to the next, so a bent arm pinched and spiked
// (the sleeve folding through itself). Each point of the upper and lower limb is shared out between the two bones
// smoothly over a short stretch either side of the joint instead, by how far along the limb it sits.
function smoothJoints(pos, si, sw, nv, J) {
  const V = (a) => new V3().fromArray(a);
  const joints = [[7, 8, J.shL, J.elL, J.tipL, 0.075], [9, 10, J.shR, J.elR, J.tipR, 0.075], [3, 4, J.thighL, J.kneeL, J.footL, 0.085], [5, 6, J.thighR, J.kneeR, J.footR, 0.085]];
  const p = new V3();
  for (const [a, b, j0, j1, j2, r] of joints) {
    const P0 = V(j0), P1 = V(j1), P2 = V(j2), ax = new V3().subVectors(P1, P0).normalize().add(new V3().subVectors(P2, P1).normalize()).normalize();
    for (let v = 0; v < nv; v++) {
      let only = true, any = false;
      for (let k = 0; k < 4; k++) { const w = sw[v * 4 + k]; if (!w) continue; const bi = si[v * 4 + k]; if (bi === a || bi === b) any = true; else only = false; }
      if (!any || !only) continue;
      p.set(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]);
      const t = p.sub(P1).dot(ax), x = Math.max(0, Math.min(1, (t + r) / (2 * r))), wb = x * x * (3 - 2 * x);
      const qb = Math.round(wb * 255);
      si[v * 4] = a; si[v * 4 + 1] = b; si[v * 4 + 2] = 0; si[v * 4 + 3] = 0;
      sw[v * 4] = 255 - qb; sw[v * 4 + 1] = qb; sw[v * 4 + 2] = 0; sw[v * 4 + 3] = 0;
    }
  }
}
export function useSoldierModel(buf, tex) {
  const dv = new DataView(buf), hl = dv.getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, hl)));
  const bin = (4 + hl + 3) & ~3, J = head.joints;
  const hip = J.hips, rig = {
    hipY: hip[1], thigh: [sub(J.thighL, hip).toArray(), sub(J.thighR, hip).toArray()], kneeY: -sub(J.kneeL, J.thighL).length(),
    sh: [sub(J.shL, hip).toArray(), sub(J.shR, hip).toArray()], elY: -sub(J.elL, J.shL).length(), headY: J.head[1] - hip[1],
  };
  // the model's shoulders sit wider than the old body's, so the hand poses (made for the old body) are pulled in to
  // the gun by fixArms, and the gun sits a little further back to meet the shorter reach
  rig.armIn = Math.max(0, Math.abs(rig.sh[0][0]) - 0.22); rig.hand = sub(J.tipL, J.elL).length() * 0.7;
  rig.gun = [0.06, rig.sh[1][1] - 0.08, -0.08];
  // the model's own pose (arms out, legs a little apart): where the bones were when it was made
  const down = new V3(0, -1, 0), q = (a, b) => new THREE.Quaternion().setFromUnitVectors(down, sub(b, a).normalize());
  const pose = {
    thighL: q(J.thighL, J.kneeL), thighR: q(J.thighR, J.kneeR), kneeL: q(J.kneeL, J.footL), kneeR: q(J.kneeR, J.footR),
    shL: q(J.shL, J.elL), shR: q(J.shR, J.elR), elL: q(J.elL, J.tipL), elR: q(J.elR, J.tipR),
  };
  for (const [c, p] of [['kneeL', 'thighL'], ['kneeR', 'thighR'], ['elL', 'shL'], ['elR', 'shR']]) pose[c] = pose[p].clone().invert().multiply(pose[c]);
  const sk = skeletonGroups(rig);
  for (const k of Object.keys(pose)) sk.bone[k].quaternion.copy(pose[k]);
  sk.root.updateMatrixWorld(true);
  MDL.inv = BONES.map(k => sk.bone[k].matrixWorld.clone().invert());
  // geometry: per level, per part, sharing the level's vertex data
  MDL.geo = head.levels.map(L => {
    const at = (o, T, n) => new T(buf, bin + o, n);
    const pos = new THREE.BufferAttribute(at(L.pos, Float32Array, L.nv * 3), 3), nrm = new THREE.BufferAttribute(at(L.nrm, Int16Array, L.nv * 3), 3, true);
    const uv = new THREE.BufferAttribute(at(L.uv, Uint16Array, L.nv * 2), 2, true), si = new THREE.BufferAttribute(at(L.si, Uint8Array, L.nv * 4), 4), sw = new THREE.BufferAttribute(at(L.sw, Uint8Array, L.nv * 4), 4, true);
    const idx = at(L.idx, L.i32 ? Uint32Array : Uint16Array, L.ni);
    if (!L.smoothed) { smoothJoints(at(L.pos, Float32Array, L.nv * 3), at(L.si, Uint8Array, L.nv * 4), at(L.sw, Uint8Array, L.nv * 4), L.nv, J); L.smoothed = true; }
    return L.parts.map(([st, n]) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', pos); g.setAttribute('normal', nrm); g.setAttribute('uv', uv); g.setAttribute('skinIndex', si); g.setAttribute('skinWeight', sw);
      g.setIndex(new THREE.BufferAttribute(idx.subarray(st, st + n), 1)); g.userData.keep = true; return g;
    });
  });
  for (const t of ['A', 'B']) {
    const m = tex[t]; m.flipY = false; m.colorSpace = THREE.SRGBColorSpace; m.anisotropy = 8; m.needsUpdate = true;
    MDL.mats[t] = new THREE.MeshStandardMaterial({ map: m, normalMap: tex.normal || null, roughness: 0.88, metalness: 0 });
  }
  if (tex.normal) { tex.normal.flipY = false; tex.normal.colorSpace = THREE.NoColorSpace; tex.normal.needsUpdate = true; }
  MDL.rig = rig; MDL.ready = true;
  for (const b of procedural) upgrade(b);
  procedural.clear();
  for (const f of MDL.hooks.splice(0)) { try { f(); } catch (e) { globalThis.__ccReport?.('soldier model', e); } }
}
// the body's groups (the bones), placed for a rig
function skeletonGroups(rig) {
  const root = new THREE.Group(), bone = {};
  for (const k of BONES) bone[k] = new THREE.Group();
  root.add(bone.hips); bone.hips.add(bone.torso); bone.torso.add(bone.head);
  bone.hips.position.y = rig.hipY; bone.head.position.y = rig.headY;
  [['thighL', 'kneeL', 0], ['thighR', 'kneeR', 1]].forEach(([t, k, i]) => { bone.hips.add(bone[t]); bone[t].position.fromArray(rig.thigh[i]); bone[t].add(bone[k]); bone[k].position.set(0, rig.kneeY, 0); });
  [['shL', 'elL', 0], ['shR', 'elR', 1]].forEach(([s_, e, i]) => { bone.torso.add(bone[s_]); bone[s_].position.fromArray(rig.sh[i]); bone[s_].add(bone[e]); bone[e].position.set(0, rig.elY, 0); });
  root.rotation.order = 'YXZ';
  return { root, bone };
}
function bodyFrom(sk, rig) {
  const B = sk.bone, gunMount = new THREE.Group(); gunMount.position.fromArray(rig.gun); B.torso.add(gunMount);
  const gunHome = gunMount.position.clone();
  const helm = new THREE.Group(); B.head.add(helm);
  return { root: sk.root, hips: B.hips, torso: B.torso, head: B.head, helm, gunMount, gunHome, hipY: rig.hipY, armIn: rig.armIn || 0, handL: rig.hand || 0.2,
    legs: [{ thigh: B.thighL, knee: B.kneeL }, { thigh: B.thighR, knee: B.kneeR }], arms: [{ sh: B.shL, el: B.elL }, { sh: B.shR, el: B.elR }] };
}
// hang the skinned parts on a body's bones
function dress(b, team) {
  const bones = [b.hips, b.torso, b.head, b.legs[0].thigh, b.legs[0].knee, b.legs[1].thigh, b.legs[1].knee, b.arms[0].sh, b.arms[0].el, b.arms[1].sh, b.arms[1].el];
  const skel = new THREE.Skeleton(bones, MDL.inv), mat = MDL.mats[team] || MDL.mats.A, I = new THREE.Matrix4();
  bones.forEach((bone, p) => {
    const lod = new SoldierLOD(), bb = BOUND[BONES[p].replace(/[LR]$/, '')];
    for (let q = 0; q < 3; q++) {
      const m = new THREE.SkinnedMesh(MDL.geo[q][p], mat); m.bind(skel, I);
      m.boundingSphere = new THREE.Sphere(new V3(bb[0], bb[1], bb[2]), bb[3]);
      m.castShadow = true; m.receiveShadow = q < 2; m.userData.lvl = q; m.userData.team = team;
      lod.addLevel(m, LOD_DIST[q], 0.12);
    }
    for (let q = 1; q < 3; q++) lod.levels[q].object.visible = false;
    bone.add(lod);
  });
  b.skeleton = skel; b.model = true; b.team = team;
}
// a body made before the model loaded: take the built-in parts off and put the model on
function upgrade(b) {
  const rig = MDL.rig, T = b.team || 'A';
  for (const g of [b.hips, b.torso, b.head, b.helm, ...b.legs.flatMap(l => [l.thigh, l.knee]), ...b.arms.flatMap(a => [a.sh, a.el])]) for (const c of [...g.children]) if (c.isLOD) g.remove(c);
  b.hips.position.y = rig.hipY; b.head.position.y = rig.headY; b.hipY = rig.hipY;
  b.legs.forEach((l, i) => { l.thigh.position.fromArray(rig.thigh[i]); l.knee.position.set(0, rig.kneeY, 0); });
  b.arms.forEach((a, i) => { a.sh.position.fromArray(rig.sh[i]); a.el.position.set(0, rig.elY, 0); });
  b.gunMount.position.fromArray(rig.gun); b.gunHome?.copy(b.gunMount.position); b.armIn = rig.armIn; b.handL = rig.hand;
  dress(b, T);
}
// bring the hands in to the gun: each arm reaching forward is turned at the shoulder so its hand lands armIn nearer
// the middle (none for an arm hanging down). Call after the pose is set; the pose is set fresh every frame.
const _fa = new V3(), _fb = new V3(), _fq = new THREE.Quaternion();
export function fixArms(b) {
  b.hips.rotation.y = 0; b.torso.rotation.y = 0; b.head.rotation.y = 0; for (const l of b.legs) l.thigh.rotation.y = 0; if (b.gunHome) b.gunMount.position.copy(b.gunHome);
  if (!b.armIn) return;
  for (const ar of b.arms) {
    _fa.set(0, -b.handL, 0).applyQuaternion(ar.el.quaternion).add(ar.el.position).applyQuaternion(ar.sh.quaternion);
    const len = _fa.length(), w = Math.max(0, Math.min(1, -_fa.z / len * 1.4)); if (w <= 0) continue;
    _fb.copy(_fa); _fb.x -= Math.sign(ar.sh.position.x) * b.armIn * w;
    ar.sh.quaternion.premultiply(_fq.setFromUnitVectors(_fa.normalize(), _fb.normalize()));
  }
}
// hold the gun properly: each hand is placed on its grip (the right on the pistol grip, the left on the handguard or its
// grip) by turning the shoulder and bending the elbow (two-bone reach), with the elbow dropped down and out like a
// shooter's. Everything is worked out in the torso's space, where the shoulders and the gun mount both sit.
const _S = new V3(), _T = new V3(), _E = new V3(), _D = new V3(), _P = new V3(), _U = new V3(), _Q1 = new THREE.Quaternion(), DOWN = new V3(0, -1, 0);
const _BUTT = new V3(), _Q2 = new THREE.Quaternion(), _Q3 = new THREE.Quaternion();
export function gripGun(b, gun, reachL = 1, reachR = 1, blade = 1) {
  const hands = gun?.hands; if (!hands) return fixArms(b);
  // a long gun is shouldered: the body turns side-on to it (left shoulder forward), the head and the gun turn back to
  // the front, and the gun sits with its stock in the pocket of the right shoulder instead of inside the chest
  const kind = gun.kind || (hands.l.z - hands.r.z < -0.1 ? 'long' : 'pistol'), turn = (kind === 'pistol' ? 0.18 : 0.72) * blade;
  if (b.gunHome) b.gunMount.position.copy(b.gunHome);
  // the turn is shared between the hips and the chest, so the waist doesn't twist all of it
  b.hips.rotation.y = -turn * 0.45; b.torso.rotation.y = -turn * 0.55; b.head.rotation.y = turn * 0.95; b.gunMount.rotation.y += turn;
  for (const l of b.legs) l.thigh.rotation.y = turn * 0.3;
  const sR = b.arms[1].sh.position; b.gunMount.updateMatrix();
  if (kind === 'long') { // the stock's butt (a hand's width behind the pistol grip) in the pocket inside the right shoulder
    _BUTT.set(0, -0.012, hands.r.z + 0.262).applyQuaternion(b.gunMount.quaternion);
    b.gunMount.position.set(sR.x * 0.62 - _BUTT.x, sR.y - 0.07 - _BUTT.y, sR.z - 0.075 - _BUTT.z);
  } else if (kind === 'tube') { // the tube rests on top of the right shoulder, the grip a forearm's length in front of it
    _BUTT.set(0, 0, hands.r.z + 0.24).applyQuaternion(b.gunMount.quaternion);
    b.gunMount.position.set(sR.x * 0.72 - _BUTT.x, sR.y + 0.1 - _BUTT.y, sR.z - _BUTT.z);
  } else { // a pistol is held out in front in both hands, below the eyes
    _BUTT.copy(hands.r).applyQuaternion(b.gunMount.quaternion);
    b.gunMount.position.set(0.03 - _BUTT.x, sR.y - 0.16 - _BUTT.y, -0.38 - _BUTT.z);
  }
  b.gunMount.updateMatrix();
  for (let i = 0; i < 2; i++) {
    const ar = b.arms[i], h = i ? hands.r : hands.l, w = i ? reachR : reachL; if (!h || w <= 0) continue;
    const side = Math.sign(ar.sh.position.x) || (i ? 1 : -1);
    _S.copy(ar.sh.position); _T.copy(h).applyMatrix4(b.gunMount.matrix);
    const A = Math.abs(ar.el.position.y), B = b.handL * 1.17; // the middle of the palm (handL is 70% of the way to the fingertips)
    if (!i) for (let k = 0; k < 4 && _T.distanceTo(_S) > A + B - 0.01; k++) _T.copy(h).setZ(h.z + 0.03 * (k + 1)).applyMatrix4(b.gunMount.matrix); // slide the hand back along the handguard to reach it
    _D.subVectors(_T, _S); let d = _D.length(); if (d < 1e-4) continue;
    d = Math.min(A + B - 0.002, Math.max(Math.abs(A - B) + 0.002, d)); _D.normalize();
    // where the elbow goes: along the reach, then out toward the pole (down, out to the side, a little back)
    const x = (A * A - B * B + d * d) / (2 * d), hh = Math.sqrt(Math.max(0, A * A - x * x));
    _P.set(side * 0.55, -1, 0.25).normalize(); _P.addScaledVector(_D, -_P.dot(_D)); if (_P.lengthSq() < 1e-6) _P.set(side, 0, 0); _P.normalize();
    _E.copy(_S).addScaledVector(_D, x).addScaledVector(_P, hh);
    // shoulder: from hanging straight down to pointing at the elbow; elbow: from the upper arm's line to the hand
    _U.subVectors(_E, _S).normalize();
    const qs = _Q1.setFromUnitVectors(DOWN, _U);
    if (w < 1) ar.sh.quaternion.slerp(qs, w); else ar.sh.quaternion.copy(qs);
    _T.copy(_S).addScaledVector(_D, d); _U.subVectors(_T, _E).normalize().applyQuaternion(_Q3.copy(ar.sh.quaternion).invert());
    const qe = _Q2.setFromUnitVectors(DOWN, _U);
    if (w < 1) ar.el.quaternion.slerp(qe, w); else ar.el.quaternion.copy(qe);
  }
}
// the body: same groups and joints as ever (the old box soldier's), so all the code that poses it still works
export function makeSoldier(team, skin = 0) {
  const T = STYLE[team] ? team : 'A';
  if (MDL.ready) { const b = bodyFrom(skeletonGroups(MDL.rig), MDL.rig); dress(b, T); return b; }
  const b = bodyFrom(skeletonGroups(RIG0), RIG0); b.team = T;
  attach(b.hips, T, 'hips'); attach(b.torso, T, 'torso'); attach(b.head, T, 'head', skin); attach(b.helm, T, 'helm');
  b.legs.forEach((l, i) => { const sd = i ? 'R' : 'L'; attach(l.thigh, T, 'thigh' + sd); attach(l.knee, T, 'shin' + sd); });
  b.arms.forEach((a, i) => { const sd = i ? 'R' : 'L'; attach(a.sh, T, 'upper' + sd); attach(a.el, T, 'fore' + sd); });
  procedural.add(b);
  return b;
}
// stop waiting to upgrade a body that has left the game
export function forgetSoldier(b) { procedural.delete(b); }
export const soldierMatFor = team => MDL.ready ? (MDL.mats[team] || MDL.mats.A) : readyMat();
// a skinned part, posed as it stands now, as plain geometry (position, normal, uv) in the space `toLocal` maps world into
const _sm = [], _v = new V3(), _n = new V3(), _a = new V3(), _b = new V3(), _nm = new THREE.Matrix3();
function skinBake(mesh, toLocal) {
  const g = mesh.geometry, sk = mesh.skeleton, ix = g.index.array, P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv, SI = g.attributes.skinIndex, SW = g.attributes.skinWeight;
  sk.bones.forEach((bn, k) => { (_sm[k] ||= new THREE.Matrix4()).multiplyMatrices(bn.matrixWorld, sk.boneInverses[k]); if (toLocal) _sm[k].premultiply(toLocal); });
  const map = new Map(), pos = [], nrm = [], uv = [], out = new Uint32Array(ix.length);
  for (let i = 0; i < ix.length; i++) {
    const v = ix[i]; let j = map.get(v);
    if (j === undefined) {
      j = pos.length / 3; map.set(v, j);
      _a.fromBufferAttribute(P, v); _n.fromBufferAttribute(N, v); _v.set(0, 0, 0); _b.set(0, 0, 0);
      for (let k = 0; k < 4; k++) {
        const w = SW.getComponent(v, k); if (!w) continue; const M = _sm[SI.getComponent(v, k)];
        _v.addScaledVector(_a.clone().applyMatrix4(M), w); _b.addScaledVector(_n.clone().applyMatrix3(_nm.setFromMatrix4(M)), w);
      }
      _b.normalize(); pos.push(_v.x, _v.y, _v.z); nrm.push(_b.x, _b.y, _b.z); uv.push(U.getX(v), U.getY(v));
    }
    out[i] = j;
  }
  const o = new THREE.BufferGeometry();
  o.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); o.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3)); o.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  o.setIndex(new THREE.BufferAttribute(out, 1)); return o;
}
// one geometry in world space from a body or a severed piece (left on the ground, or a far-away figure): one detail
// level of every part still attached, with texture coordinates, so the bodies on the ground keep their uniforms.
// userData.mk says which material it needs: 'A'/'B' for the model's sides, 'proc' for the built-in model.
export function bakeSoldierGeo(root, skip = () => false, lvl = 1) {
  root.updateMatrixWorld(true);
  const geos = [], tm = []; let mk = null;
  const walk = (o, inLod) => {
    if (skip(o)) return;
    if (!inLod && !o.visible) return;
    if (o.isMesh && (o.userData.lvl !== undefined || o.userData.piece)) {
      if (!o.userData.piece && o.userData.lvl !== lvl) return;
      if (o.isSkinnedMesh) { geos.push(skinBake(o)); mk = o.userData.team; }
      else { const g = o.geometry.clone(); g.applyMatrix4(o.matrixWorld); geos.push(g); mk = o.userData.team || 'proc'; }
      return;
    }
    for (const c of o.children) walk(c, o.isLOD);
  };
  walk(root, false);
  if (!geos.length) return null;
  const out = mergeGeometries(geos); if (!out) return null;
  for (const g of geos) g.dispose();
  out.userData.mk = mk || 'proc'; return out;
}
export const remainsMat = mk => mk === 'proc' ? readyMat() : MDL.mats[mk] || readyMat();
// a severed part: a copy that flies off on its own. The model's skinned parts are baked as they stand into plain meshes.
export function soldierPiece(g) {
  let skinned = false; g.traverse(o => { if (o.isSkinnedMesh) skinned = true; });
  if (!skinned) return g.clone(true);
  g.updateMatrixWorld(true);
  const inv = g.matrixWorld.clone().invert(), out = new THREE.Group();
  g.traverse(o => {
    if (!o.isSkinnedMesh || o.userData.lvl !== 1) return;
    let vis = true; for (let p = o.parent; p && p !== g.parent; p = p.parent) if (!p.visible && !p.isLOD) vis = false;
    if (!vis) return;
    const m = new THREE.Mesh(skinBake(o, inv), o.material); m.castShadow = true; m.userData.piece = true; m.userData.team = o.userData.team; out.add(m);
  });
  return out;
}

// ---------------------------------------------------------------- first-person arms
// sleeves in the side's camouflage (a repeating tile), gloves with hard knuckles
const fp = {};
export function fpArms(team) {
  const T = STYLE[team] ? team : 'A';
  if (fp[T]) return fp[T];
  atlas(); const S = STYLE[T];
  const tex = new THREE.CanvasTexture(S.camo === 'mc' ? tileCanvas.mc : tileCanvas.cp);
  tex.colorSpace = THREE.SRGBColorSpace; tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.anisotropy = 8; tex.repeat.set(0.5, 0.7);
  const sleeve = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.92 });
  const cuff = new THREE.MeshStandardMaterial({ map: tex, color: 0xcfcfcf, roughness: 0.95 });
  const glove = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82 });
  fp[T] = { sleeve, cuff, glove, gloveL: fpGlove(S, -1), gloveR: fpGlove(S, 1) };
  return fp[T];
}
// tapered sleeve, unit length along +z (scaled to the limb's length), wrist end at z 0
export function fpSleeveGeo(r0, r1) {
  const g = new THREE.CylinderGeometry(r1, r0, 1, 14, 3, true); g.rotateX(Math.PI / 2); g.translate(0, 0, 0.5);
  return g;
}
// a gloved hand gripping: built along +z (wrist to fingers) with the back of the hand up (+y before the arm's turn)
function fpGlove(S, s) {
  const parts = [], add = (geo, c, m) => { let g = geo.index ? geo.toNonIndexed() : geo.clone(); for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k); if (m) g.applyMatrix4(m); const n = g.attributes.position.count, a = new Float32Array(n * 3), C = lin(c); for (let i = 0; i < n; i++) { a[i * 3] = C.r; a[i * 3 + 1] = C.g; a[i * 3 + 2] = C.b; } g.setAttribute('color', new THREE.BufferAttribute(a, 3)); g.clearGroups(); parts.push(g); };
  const GL = S.glove, KN = S.knuck;
  add(new RoundedBoxGeometry(0.078, 0.032, 0.09, 2, 0.013), GL, tf(0, 0, 0)); // back of the hand / palm
  add(new THREE.CylinderGeometry(0.036, 0.038, 0.04, 14, 1), GL, tf(0, -0.002, -0.058, Math.PI / 2, 0, 0, 1, 1, 0.85)); // cuff
  add(new RoundedBoxGeometry(0.07, 0.012, 0.03, 1, 0.005), KN, tf(0, 0.017, 0.032)); // hard knuckles
  add(new RoundedBoxGeometry(0.05, 0.008, 0.045, 1, 0.003), KN, tf(0, 0.016, -0.008));
  // four fingers curling round under the grip
  const xs = [-0.027, -0.009, 0.009, 0.027], L = [0.028, 0.032, 0.03, 0.024];
  xs.forEach((x, i) => {
    const a = [x, 0, 0.044], b = [x, -0.008, 0.044 + L[i]], c = [x, -0.034, 0.05 + L[i]], d = [x, -0.045, 0.03 + L[i] * 0.6];
    for (const [p, q, r] of [[a, b, 0.0105], [b, c, 0.0098], [c, d, 0.009]]) add(new THREE.CylinderGeometry(1, 1, 1, 7, 1, true), GL, along(p, q, r));
    for (const [p, r] of [[b, 0.0105], [c, 0.0098], [d, 0.009]]) add(new THREE.SphereGeometry(1, 7, 5), GL, tf(...p, 0, 0, 0, r, r, r));
  });
  // thumb along the side
  const t0 = [-s * 0.036, -0.008, 0.0], t1 = [-s * 0.045, -0.02, 0.035], t2 = [-s * 0.035, -0.03, 0.062];
  add(new THREE.CylinderGeometry(1, 1, 1, 7, 1, true), GL, along(t0, t1, 0.0125)); add(new THREE.CylinderGeometry(1, 1, 1, 7, 1, true), GL, along(t1, t2, 0.011));
  add(new THREE.SphereGeometry(1, 7, 5), GL, tf(...t1, 0, 0, 0, 0.0125, 0.0125, 0.0125)); add(new THREE.SphereGeometry(1, 7, 5), GL, tf(...t2, 0, 0, 0, 0.011, 0.011, 0.011));
  const g = mergeGeometries(parts); g.computeBoundingSphere(); return g;
}
export const soldierStyle = t => STYLE[t] || STYLE.A;
// for tests and previews: build every level of both sides now
export function warmSoldiers() { for (const t of ['A', 'B']) for (const k of ['hips', 'torso', 'head', 'helm', 'thighL', 'thighR', 'shinL', 'shinR', 'upperL', 'upperR', 'foreL', 'foreR']) for (let q = 0; q < 3; q++) partGeo(t, k, q, 0); }
export function soldierTris(team = 'A') {
  const out = [0, 0, 0];
  for (const k of ['hips', 'torso', 'head', 'helm', 'thighL', 'thighR', 'shinL', 'shinR', 'upperL', 'upperR', 'foreL', 'foreR']) for (let q = 0; q < 3; q++) out[q] += partGeo(team, k, q, 0).attributes.position.count / 3;
  return out;
}

// ---------------------------------------------------------------- loading the model files (in the browser)
if (typeof fetch === 'function' && globalThis.document?.createElement && globalThis.location) {
  const base = new URL('../models/soldier/', import.meta.url), v = `?b=${globalThis.CC_BUILD || 'dev'}`;
  const tl = new THREE.TextureLoader(), tex = f => tl.loadAsync(new URL(f + v, base).href);
  Promise.all([fetch(new URL('soldier.bin' + v, base)).then(r => { if (!r.ok) throw new Error('soldier.bin ' + r.status); return r.arrayBuffer(); }), tex('us_base.jpg'), tex('ca_base.jpg'), tex('normal.jpg')])
    .then(([buf, A, B, normal]) => useSoldierModel(buf, { A, B, normal }))
    .catch(e => globalThis.__ccReport?.('loading the soldier model', e));
}
