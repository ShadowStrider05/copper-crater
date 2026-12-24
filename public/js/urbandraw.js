// Drawing the cities, towns and villages of Harrow Reach (laid out by urban.js).
//
// Every surface is painted by one shader that knows what it's made of: brick in courses with mortar, plaster, stone
// blocks, concrete panels, glass curtain walls with mullions, ribbed metal cladding, timber boards, clay tiles and
// slates on the roofs, and the windows of every storey (frames, sills, glass, curtains, shop fronts and their signs),
// laid out exactly where the real openings are. Patterns fade out smoothly with distance so nothing shimmers.
//
// Three levels of detail, by distance:
//  - far: each building a block with its roof (gable, hip, mansard, spire, sawtooth or flat) in 512 m cells, out to
//    the fog, for every settlement that has been laid out;
//  - middle (within about 450 m): the same plus cornices, string courses, plinths, balconies, awnings, signs,
//    chimneys and what stands on flat roofs, in 128 m cells;
//  - close (within about 90 m): walls with real openings and window frames, floors, stairs and furniture inside the
//    ones you can enter, in 64 m cells.
// A building drawn at one level is folded out of the coarser ones (its vertices collapsed), so nothing is drawn twice.
import * as THREE from 'three';
import { detailize, KIND } from './detail.js';
import { URBAN, M, T, bays, winDims, roofH, layoutPlace } from './urban.js';

const C = new THREE.Color(), C2 = new THREE.Color();
// ---------------------------------------------------------------- the material
const U = { uFade: { value: 1 } };
function facadeMat() {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, metalness: 0, flatShading: true });
  m.onBeforeCompile = sh => {
    sh.vertexShader = 'attribute vec4 aFac;\nattribute vec4 aWin;\nattribute vec4 aMat;\nattribute vec3 aTrim;\nvarying vec4 vFac;\nvarying vec4 vWin;\nvarying vec4 vMat;\nvarying vec3 vTrim;\nvarying vec3 vWP;\nvarying vec3 vWN;\n' +
      sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vFac = aFac; vWin = aWin; vMat = aMat; vTrim = aTrim; vWP = (modelMatrix * vec4(position, 1.0)).xyz; vWN = normal;');
    sh.fragmentShader = `varying vec4 vFac;
varying vec4 vWin;
varying vec4 vMat;
varying vec3 vTrim;
varying vec3 vWP;
varying vec3 vWN;
float uh(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(uh(i), uh(i+vec2(1,0)), f.x), mix(uh(i+vec2(0,1)), uh(i+vec2(1,1)), f.x), f.y); }
// lines of a grid (mortar, joints) with their width w in grid units, smoothed and faded with distance
float lines(vec2 q, vec2 w, out float fade){ vec2 f = fract(q), d = min(f, 1.-f), aa = fwidth(q); vec2 l = 1. - smoothstep(w - aa, w + aa, d); vec2 fa = clamp(1.3 - aa * 3.6, 0., 1.); l *= fa; fade = clamp(1.2 - max(aa.x, aa.y) * 7., 0., 1.); return max(l.x, l.y); }
` + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
  float glass = 0.0;
  vec3 N = normalize(vWN);
  float mat = vMat.x;
  bool wall = abs(N.y) < 0.5;
  float along = abs(N.x) > 0.5 ? vWP.z : vWP.x;
  vec3 base = diffuseColor.rgb;
  float fd = 1.0;
  if (wall) {
    if (mat > 0.5 && mat < 1.5) { // brick: stretcher bond, a tint per brick
      vec2 q = vec2(along / 0.24, vWP.y / 0.075); q.x += mod(floor(q.y), 2.) * 0.5;
      float l = lines(q, vec2(0.045, 0.14), fd);
      float t = (uh(floor(q)) - 0.5) * 0.22 * fd;
      base = mix(base * (1. + t), vec3(0.72, 0.68, 0.6), l * 0.6);
      base *= 0.93 + 0.1 * vnoise(vec2(along, vWP.y) * 0.9);
    } else if (mat > 1.5 && mat < 2.5) { // plaster: a little unevenness and weathering towards the ground
      base *= 0.94 + 0.08 * vnoise(vec2(along, vWP.y) * 1.7) + 0.04 * vnoise(vec2(along, vWP.y) * 0.21);
      base *= 1. - 0.12 * smoothstep(1.2, 0., vWP.y - vFac.w);
    } else if (mat > 2.5 && mat < 3.5) { // stone blocks
      vec2 q = vec2(along / 0.62, vWP.y / 0.34); q.x += mod(floor(q.y), 2.) * 0.37;
      float l = lines(q, vec2(0.02, 0.04), fd);
      base = mix(base * (1. + (uh(floor(q)) - 0.5) * 0.16 * fd), base * 0.7, l * 0.8);
    } else if (mat > 3.5 && mat < 4.5) { // precast panels: a joint at each bay and storey
      vec2 q = vec2((along - vFac.x) / max(vFac.y, 0.5), (vWP.y - vFac.w) / max(vFac.z, 1.));
      float l = lines(q, vec2(0.006, 0.008), fd);
      base = mix(base * (0.95 + 0.07 * uh(floor(q))), base * 0.62, l);
    } else if (mat > 4.5 && mat < 5.5) { // glass curtain wall: mullions, a dark spandrel at each floor, the sky in the glass
      vec2 q = vec2((along - vFac.x) / max(vFac.y, 0.5), (vWP.y - vFac.w) / max(vFac.z, 1.));
      float l = lines(q, vec2(0.025, 0.012), fd);
      float sp = step(fract(q.y), 0.22);
      float sky = clamp((vWP.y - vFac.w) / 60., 0., 1.);
      vec3 g = mix(base * 0.7, vec3(0.55, 0.66, 0.74), 0.25 + 0.35 * sky + 0.15 * uh(floor(q)));
      base = mix(mix(g, base * 0.45, sp), vec3(0.32, 0.34, 0.36), l);
      glass = (1. - sp) * (1. - l);
    } else if (mat > 5.5 && mat < 6.5) { // ribbed metal cladding
      float rib = 0.5 + 0.5 * sin(along * 6.2832 / 0.3);
      float aa = clamp(1. - fwidth(along / 0.3) * 2., 0., 1.);
      base *= 1. - 0.16 * rib * aa;
    } else if (mat > 9.5 && mat < 10.5) { // timber boards
      float l = lines(vec2(0.5, vWP.y / 0.19), vec2(0.0, 0.06), fd);
      base = mix(base * (0.93 + 0.1 * uh(vec2(floor(vWP.y / 0.19), floor(along / 2.7)))), base * 0.55, l);
    }
    // the windows of each storey, where the real openings are (the bay pattern of this wall)
    if (vFac.y > 0.5 && vWP.y < vMat.y && mat < 4.5 || vFac.y > 0.5 && vWP.y < vMat.y && mat > 5.5) {
      float u = (along - vFac.x) / vFac.y, fb = fract(u), bi = floor(u);
      float hh = vWP.y - vFac.w, flr = floor(hh / vFac.z), fv = hh - flr * vFac.z;
      float ww = vWin.x, sill = vWin.y, top = vWin.z;
      // a shop front on the ground floor of the front wall
      float side = abs(N.x) > 0.5 ? (N.x > 0. ? 4. : 3.) : (N.z > 0. ? 2. : 1.);
      bool shop = flr < 0.5 && vWin.w > 0.5 && abs(vWin.w - side) < 0.1;
      if (shop) { ww = vFac.y - 0.6; sill = 0.45; top = min(vFac.z - 0.35, 2.9); }
      float hw = ww * 0.5 / vFac.y, fw = (ww * 0.5 + 0.09) / vFac.y;
      float inW = step(abs(fb - 0.5), hw) * step(sill, fv) * step(fv, top) * step(0., hh);
      float inF = step(abs(fb - 0.5), fw) * step(sill - 0.07, fv) * step(fv, top + 0.1) * step(0., hh);
      float sl = step(abs(fb - 0.5), fw + 0.05 / vFac.y) * step(sill - 0.12, fv) * step(fv, sill) * step(0., hh);
      float h = uh(vec2(bi, flr) + vFac.xw * 0.013);
      vec3 gl = mix(vec3(0.09, 0.12, 0.15), vec3(0.26, 0.3, 0.34), h) + vec3(0.1, 0.12, 0.14) * smoothstep(top - 0.6, top, fv);
      if (h > 0.8 && !shop) gl = mix(vec3(0.48, 0.42, 0.33), vec3(0.62, 0.6, 0.55), uh(vec2(flr, bi))); // curtains
      if (shop) gl = mix(vec3(0.18, 0.2, 0.2), vec3(0.42, 0.4, 0.34), step(fv, 1.2) * 0.6); // goods in the window
      // glazing bars across ordinary windows
      float bars = (1. - step(0.5, float(shop))) * max(step(abs(fract((fb - 0.5) / max(hw * 2., 0.01) + 0.5) - 0.5), 0.02), step(abs(fv - (sill + (top - sill) * 0.62)), 0.03)) * fd;
      base = mix(base, vTrim * 0.95, max(inF - inW, sl));
      base = mix(base, mix(gl, vTrim * 0.9, bars), inW);
      glass = max(glass, inW * (1. - bars));
      // the shop's sign above the window
      if (shop) { float sg = step(top + 0.15, fv) * step(fv, min(vFac.z - 0.1, top + 0.75)) * step(abs(fb - 0.5), 0.47); base = mix(base, vTrim, sg); }
    }
    base *= 1. - 0.14 * step(vWP.y - vFac.w, 0.55) * step(0., vWP.y - vFac.w + 0.8); // a darker plinth
  } else if (N.y > 0.2) {
    if (mat > 6.5 && mat < 7.5) { // clay tiles in rows, overlapping
      vec2 q = vec2(along / 0.3, vWP.y / 0.13); q.x += mod(floor(q.y), 2.) * 0.5;
      float l = lines(q, vec2(0.03, 0.12), fd);
      base = mix(base * (0.9 + 0.2 * uh(floor(q)) * fd), base * 0.55, l * 0.8);
    } else if (mat > 7.5 && mat < 8.5) { // slates
      vec2 q = vec2(along / 0.25, vWP.y / 0.09); q.x += mod(floor(q.y), 2.) * 0.5;
      float l = lines(q, vec2(0.04, 0.1), fd);
      base = mix(base * (0.92 + 0.14 * uh(floor(q)) * fd), base * 0.6, l * 0.8);
    } else if (mat > 8.5 && mat < 9.5) { // flat roofs: membrane, gravel and stains
      base *= 0.88 + 0.16 * vnoise(vWP.xz * 0.7) + 0.06 * vnoise(vWP.xz * 4.1);
    }
  }
  diffuseColor.rgb = base;`).replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n  roughnessFactor = mix(roughnessFactor, 0.12, glass);\n  metalnessFactor = mix(metalnessFactor, 0.25, glass);');
  };
  m.customProgramCacheKey = () => 'cc-urban';
  return detailize(m, KIND.grain, 'glass');
}
export const urbanMat = facadeMat();
const plainMat = detailize(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0, flatShading: true }), KIND.mixed);
const groundMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0, flatShading: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
groundMat.onBeforeCompile = sh => {
  sh.vertexShader = 'varying vec3 vWP2;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vWP2 = (modelMatrix * vec4(position, 1.0)).xyz;');
  sh.fragmentShader = 'varying vec3 vWP2;\nfloat gh(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }\nfloat gn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(gh(i), gh(i+vec2(1,0)), f.x), mix(gh(i+vec2(0,1)), gh(i+vec2(1,1)), f.x), f.y); }\n' +
    sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n  diffuseColor.rgb *= 0.9 + 0.12 * gn(vWP2.xz * 0.9) + 0.06 * gn(vWP2.xz * 6.0);');
};
groundMat.customProgramCacheKey = () => 'cc-urban-ground';
detailize(groundMat, KIND.road);

// ---------------------------------------------------------------- a geometry builder with the shader's attributes
class Geo {
  constructor() { this.p = []; this.n = []; this.c = []; this.f = []; this.w = []; this.m = []; this.t = []; this.i = []; }
  get count() { return this.p.length / 3; }
  // a quad with corners a b c d (counter-clockwise from outside), normal, colour and the face's window/material info
  quad(a, b, c, d, nx, ny, nz, col, F) {
    const o = this.p.length / 3;
    this.p.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2], d[0], d[1], d[2]);
    const fac = F?.fac || Z4, win = F?.win || Z4, mat = F?.mat || Z4, tr = F?.trim || Z3;
    for (let k = 0; k < 4; k++) { this.n.push(nx, ny, nz); this.c.push(col.r, col.g, col.b); this.f.push(fac[0], fac[1], fac[2], fac[3]); this.w.push(win[0], win[1], win[2], win[3]); this.m.push(mat[0], mat[1], mat[2], mat[3]); this.t.push(tr[0], tr[1], tr[2]); }
    this.i.push(o, o + 1, o + 2, o, o + 2, o + 3);
  }
  tri(a, b, c, nx, ny, nz, col, F) { this.quad(a, b, c, c, nx, ny, nz, col, F); }
  // a box; faces(side) gives the info for each face (side: E W N S top bottom), skip lists faces to leave out
  box(x0, x1, y0, y1, z0, z1, col, faces, skip) {
    const F = s => typeof faces === 'function' ? faces(s) : faces, K = f => f?.col || col;
    let f;
    if (!skip?.E) { f = F('E'); this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], 1, 0, 0, K(f), f); }
    if (!skip?.W) { f = F('W'); this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], -1, 0, 0, K(f), f); }
    if (!skip?.top) { f = F('top'); this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], 0, 1, 0, K(f), f); }
    if (!skip?.bot) { f = F('bot'); this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], 0, -1, 0, K(f), f); }
    if (!skip?.N) { f = F('N'); this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], 0, 0, 1, K(f), f); }
    if (!skip?.S) { f = F('S'); this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], 0, 0, -1, K(f), f); }
  }
  // a sloping quad: the normal worked out from the corners
  slope(a, b, c, d, col, F) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    this.quad(a, b, c, d, nx, ny, nz, col, F);
  }
  get empty() { return !this.i.length; }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute('aFac', new THREE.Float32BufferAttribute(this.f, 4)); g.setAttribute('aWin', new THREE.Float32BufferAttribute(this.w, 4)); g.setAttribute('aMat', new THREE.Float32BufferAttribute(this.m, 4)); g.setAttribute('aTrim', new THREE.Float32BufferAttribute(this.t, 3));
    g.setIndex(this.p.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(this.i, 1) : new THREE.Uint16BufferAttribute(this.i, 1));
    g.computeBoundingSphere();
    return g;
  }
  mesh(mat = urbanMat) { const m = new THREE.Mesh(this.geometry(), mat); m.matrixAutoUpdate = false; return m; }
}
const Z4 = [0, 0, 0, 0], Z3 = [0, 0, 0];
const col = hex => new THREE.Color(hex);
// ---------------------------------------------------------------- per building: face info, shells, roofs, details
// tint each building a little so neighbours of the same colour differ
const shade = rec => C2.setHex(rec.col).multiplyScalar(0.92 + ((rec.id * 2654435761) >>> 0) % 1000 / 6000).clone();
const doorSide = { S: 1, N: 2, W: 3, E: 4 };
function faceInfo(rec) {
  if (rec._fi) return rec._fi;
  const tr = col(rec.trim || 0xe8e2d4), trim = [tr.r, tr.g, tr.b];
  const lenX = rec.x1 - rec.x0, lenZ = rec.z1 - rec.z0 - 2 * T, bx = bays(lenX, rec.bay).w, bz = bays(lenZ, rec.bay).w;
  const winTop = rec.top - 0.05;
  const mk = (start, bay) => { const d = winDims(rec.win, bay, rec.fh); return { fac: [start, bay, rec.fh, rec.fl], win: [d.ww, d.sill, d.top, rec.shop ? doorSide[rec.door] : 0], mat: [rec.wall, winTop, 0, 0], trim }; };
  const plain = { fac: [0, 0, rec.fh, rec.fl], win: Z4, mat: [rec.wall, 0, 0, 0], trim };
  const roofM = rec.roof?.t === 'flat' ? 9 : rec.roof?.t === 'saw' || rec.roof?.t === 'spire' && false ? 9 : (rec.roof && rec.roof.col && [0xa0553c, 0x8e4a34, 0xb06448, 0x7e4232].includes(rec.roof.col)) ? 7 : 8;
  rec._fi = { S: mk(rec.x0, bx), N: mk(rec.x0, bx), W: mk(rec.z0 + T, bz), E: mk(rec.z0 + T, bz), plain, trimF: { fac: Z4, win: Z4, mat: [rec.wall === M.stone ? 3 : 0, 0, 0, 0], trim }, roof: { fac: Z4, win: Z4, mat: [roofM, 0, 0, 0], trim }, trimC: tr };
  return rec._fi;
}
function roofOf(g, rec, top, over = 0.35) {
  const fi = faceInfo(rec), rc = col(rec.roof.col), wc = shade(rec), t = rec.roof.t, rh = roofH(rec);
  const x0 = rec.x0 - over, x1 = rec.x1 + over, z0 = rec.z0 - over, z1 = rec.z1 + over, along = (rec.x1 - rec.x0) >= (rec.z1 - rec.z0);
  const R = fi.roof, W = fi.plain;
  if (t === 'gable') {
    if (along) { const zm = (z0 + z1) / 2, y = top + rh;
      g.slope([x0, top, z0], [x1, top, z0], [x1, y, zm], [x0, y, zm], rc, R); g.slope([x1, top, z1], [x0, top, z1], [x0, y, zm], [x1, y, zm], rc, R);
      for (const [x, s] of [[rec.x0, -1], [rec.x1, 1]]) g.tri(s < 0 ? [x, top, rec.z1] : [x, top, rec.z0], s < 0 ? [x, top, rec.z0] : [x, top, rec.z1], [x, y - 0.12, zm], s, 0, 0, wc, W);
    } else { const xm = (x0 + x1) / 2, y = top + rh;
      g.slope([x0, top, z1], [x0, top, z0], [xm, y, z0], [xm, y, z1], rc, R); g.slope([x1, top, z0], [x1, top, z1], [xm, y, z1], [xm, y, z0], rc, R);
      for (const [z, s] of [[rec.z0, -1], [rec.z1, 1]]) g.tri(s < 0 ? [rec.x0, top, z] : [rec.x1, top, z], s < 0 ? [rec.x1, top, z] : [rec.x0, top, z], [xm, y - 0.12, z], 0, 0, s, wc, W);
    }
    return;
  }
  if (t === 'hip' || t === 'spire' || t === 'mansard') {
    // four slopes to a ridge (hip), a point (spire), or a steep lower slope under a flat top (mansard)
    const y = top + rh, inX = t === 'spire' ? (x1 - x0) / 2 : t === 'mansard' ? Math.min(1.4, (x1 - x0) * 0.2) : along ? Math.min((z1 - z0) / 2, (x1 - x0) / 2) : (x1 - x0) / 2;
    const inZ = t === 'spire' ? (z1 - z0) / 2 : t === 'mansard' ? Math.min(1.4, (z1 - z0) * 0.2) : along ? (z1 - z0) / 2 : Math.min((x1 - x0) / 2, (z1 - z0) / 2);
    const a = [x0 + inX, y, z0 + inZ], b = [x1 - inX, y, z0 + inZ], c = [x1 - inX, y, z1 - inZ], d = [x0 + inX, y, z1 - inZ];
    g.slope([x0, top, z0], [x1, top, z0], b, a, rc, R); g.slope([x1, top, z0], [x1, top, z1], c, b, rc, R);
    g.slope([x1, top, z1], [x0, top, z1], d, c, rc, R); g.slope([x0, top, z1], [x0, top, z0], a, d, rc, R);
    if (t === 'mansard') g.quad(d, c, b, a, 0, 1, 0, rc.clone().multiplyScalar(0.85), R);
    return;
  }
  if (t === 'saw') {
    // sawtooth: teeth across the hall, glazed on the steep side
    const n = Math.max(2, Math.round((rec.x1 - rec.x0) / 9)), w = (x1 - x0) / n;
    for (let k = 0; k < n; k++) { const a0 = x0 + k * w, a1 = a0 + w;
      g.slope([a0, top, z1], [a0, top, z0], [a1, top + rh, z0], [a1, top + rh, z1], rc, R);
      g.quad([a1, top, z0], [a1, top, z1], [a1, top + rh, z1], [a1, top + rh, z0], 1, 0, 0, col(0x5a6a78), { ...R, mat: [5, 0, 0, 0], fac: [z0, 1.6, rh, top] });
      g.tri([a0, top, z0], [a1, top, z0], [a1, top + rh, z0], 0, 0, -1, wc, W); g.tri([a1, top, z1], [a0, top, z1], [a1, top + rh, z1], 0, 0, 1, wc, W); }
  }
}
// the far block: walls with their windows, and the roof
function shellOf(g, rec) {
  const fi = faceInfo(rec), wc = shade(rec), pitched = rec.roof && rec.roof.t !== 'flat', wt = rec.top + (pitched ? 0 : rec.para);
  g.box(rec.x0, rec.x1, rec.fl - 0.6, wt, rec.z0, rec.z1, wc, s => fi[s] || fi.plain, { top: pitched, bot: true });
  if (!pitched) g.quad([rec.x0, wt, rec.z1], [rec.x1, wt, rec.z1], [rec.x1, wt, rec.z0], [rec.x0, wt, rec.z0], 0, 1, 0, col(rec.roof?.col ?? 0x5a5a56), fi.roof);
  else roofOf(g, rec, rec.top);
}
// the middle level adds the details that shape a building from a street away
function detailsOf(g, rec, near) {
  const fi = faceInfo(rec), tc = fi.trimC, pitched = rec.roof && rec.roof.t !== 'flat', P = fi.trimF, top = rec.top, { x0, x1, z0, z1 } = rec;
  const dark = shade(rec).multiplyScalar(0.72);
  // plinth and cornice
  g.box(x0 - 0.06, x1 + 0.06, rec.fl - 0.6, rec.fl + 0.55, z0 - 0.06, z1 + 0.06, dark, fi.plain, { bot: true });
  if (!pitched) { g.box(x0 - 0.28, x1 + 0.28, top + rec.para - 0.05, top + rec.para + 0.22, z0 - 0.28, z1 + 0.28, tc, P, { bot: false }); }
  else g.box(x0 - 0.12, x1 + 0.12, top - 0.32, top, z0 - 0.12, z1 + 0.12, tc, P);
  // string courses between the storeys of older buildings
  if ((rec.kind === 'terrace' || rec.kind === 'civic' || rec.kind === 'church') && rec.floors > 1) for (let k = 1; k < rec.floors; k++) { const y = rec.fl + k * rec.fh - 0.12; g.box(x0 - 0.07, x1 + 0.07, y, y + 0.16, z0 - 0.07, z1 + 0.07, tc, P, { bot: true, top: true }); }
  // corner quoins on stone and plaster terraces
  if (rec.kind === 'terrace' && rec.wall !== M.brick) for (const [cx, cz] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]]) for (let y = rec.fl + 0.55; y < top - 0.5; y += 0.7) g.box(cx - 0.32, cx + 0.32, y, y + 0.32, cz - 0.32, cz + 0.32, tc, P, { bot: true });
  // the front: a shop's awning, an entrance canopy
  const sideBox = (side, a0, a1, y0, y1, out, d0 = 0) => {
    if (side === 'S') g.box(a0, a1, y0, y1, z0 - out, z0 - d0, tc, P); else if (side === 'N') g.box(a0, a1, y0, y1, z1 + d0, z1 + out, tc, P);
    else if (side === 'W') g.box(x0 - out, x0 - d0, y0, y1, a0, a1, tc, P); else g.box(x1 + d0, x1 + out, y0, y1, a0, a1, tc, P);
  };
  const along = rec.door === 'S' || rec.door === 'N', a0 = along ? x0 : z0, a1 = along ? x1 : z1;
  if (rec.shop) {
    const ac = col([0xa83a2a, 0x2e5a3a, 0x2e4a6a, 0x8a6a2a, 0x6a2e4a][rec.id % 5]), y = rec.fl + Math.min(rec.fh - 0.25, 3.0);
    // awning: sloping down from the wall over the pavement
    const o = 1.6, s = rec.door;
    if (s === 'S') g.slope([a1 - 0.3, y, z0], [a0 + 0.3, y, z0], [a0 + 0.3, y - 0.7, z0 - o], [a1 - 0.3, y - 0.7, z0 - o], ac, P);
    else if (s === 'N') g.slope([a0 + 0.3, y, z1], [a1 - 0.3, y, z1], [a1 - 0.3, y - 0.7, z1 + o], [a0 + 0.3, y - 0.7, z1 + o], ac, P);
    else if (s === 'W') g.slope([x0, y, a0 + 0.3], [x0, y, a1 - 0.3], [x0 - o, y - 0.7, a1 - 0.3], [x0 - o, y - 0.7, a0 + 0.3], ac, P);
    else g.slope([x1, y, a1 - 0.3], [x1, y, a0 + 0.3], [x1 + o, y - 0.7, a0 + 0.3], [x1 + o, y - 0.7, a1 - 0.3], ac, P);
  } else if (rec.kind === 'apartment' || rec.kind === 'office' || rec.kind === 'hospital' || rec.kind === 'civic' || rec.kind === 'school') {
    const m = (a0 + a1) / 2; sideBox(rec.door, m - 1.8, m + 1.8, rec.fl + 2.6, rec.fl + 2.85, 1.6);
  }
  // balconies: a slab and a railing in front of every other window, every storey above the ground
  if (rec.balc) {
    const rail = col(0x6e7478), slab = col(0xb8b4aa);
    for (const s of ['S', 'N', 'W', 'E']) {
      if (s !== rec.door && (s === 'W' || s === 'E') && Math.abs(x1 - x0) < 14) continue;
      const al = s === 'S' || s === 'N', b0 = al ? x0 : z0 + T, len = al ? x1 - x0 : z1 - z0 - 2 * T, { n, w } = bays(len, rec.bay);
      for (let k = 1; k < rec.floors; k++) for (let m = (k % 2); m < n; m += 2) {
        const c = b0 + (m + 0.5) * w, y = rec.fl + k * rec.fh, hw = Math.min(1.5, w / 2 - 0.1), o = 1.25;
        // the slab, a top rail, and either bars (close up) or a half-height panel
        const rl = (a0, a1, b0, b1) => { if (s === 'S' || s === 'N') g.box(a0, a1, y + 0.95, y + 1.0, b0, b1, rail, P); else g.box(b0, b1, y + 0.95, y + 1.0, a0, a1, rail, P); };
        const zf = s === 'S' ? z0 - o : s === 'N' ? z1 + o - 0.05 : 0, xf = s === 'W' ? x0 - o : s === 'E' ? x1 + o - 0.05 : 0;
        if (s === 'S') g.box(c - hw, c + hw, y - 0.16, y, z0 - o, z0, slab, P); else if (s === 'N') g.box(c - hw, c + hw, y - 0.16, y, z1, z1 + o, slab, P); else if (s === 'W') g.box(x0 - o, x0, y - 0.16, y, c - hw, c + hw, slab, P); else g.box(x1, x1 + o, y - 0.16, y, c - hw, c + hw, slab, P);
        if (s === 'S' || s === 'N') rl(c - hw, c + hw, zf, zf + 0.05); else rl(c - hw, c + hw, xf, xf + 0.05);
        if (near) { for (let b = c - hw + 0.05; b < c + hw; b += 0.18) { if (s === 'S' || s === 'N') g.box(b, b + 0.025, y, y + 0.95, zf, zf + 0.025, rail, P, { top: true, bot: true }); else g.box(xf, xf + 0.025, y, y + 0.95, b, b + 0.025, rail, P, { top: true, bot: true }); } }
        else { if (s === 'S' || s === 'N') g.box(c - hw, c + hw, y + 0.1, y + 0.75, zf + 0.01, zf + 0.03, col(0x5a6066), P); else g.box(xf + 0.01, xf + 0.03, y + 0.1, y + 0.75, c - hw, c + hw, col(0x5a6066), P); }
      }
    }
  }
  // on the roof: chimneys on pitched roofs; the stair head, lift room, air conditioners and tanks on flat ones
  const r = (k) => (((rec.id * 9301 + k * 49297) % 233280) / 233280);
  if (pitched && rec.roof.t !== 'spire' && rec.roof.t !== 'saw') {
    const rh = roofH(rec), cc = col(rec.wall === M.brick ? rec.col : 0x8a5a48);
    const nC = rec.kind === 'house' ? 1 : Math.max(1, Math.round((x1 - x0 + z1 - z0) / 18));
    for (let k = 0; k < nC; k++) { const cx = x0 + 1.2 + r(k) * (x1 - x0 - 2.4), cz = z0 + 1.2 + r(k + 7) * (z1 - z0 - 2.4); g.box(cx - 0.35, cx + 0.35, top, top + rh + 0.9, cz - 0.45, cz + 0.45, cc, P, { bot: true }); g.box(cx - 0.42, cx + 0.42, top + rh + 0.9, top + rh + 1.05, cz - 0.52, cz + 0.52, tc, P); }
    // dormers on mansard and big gable roofs
    if (rec.roof.t === 'mansard' || (rec.roof.t === 'gable' && rec.kind === 'terrace' && rec.x1 - rec.x0 > 8)) {
      const al = (x1 - x0) >= (z1 - z0), len = al ? x1 - x0 : z1 - z0, nd = Math.max(1, Math.floor(len / 4.5)), w = len / nd, wc = shade(rec), rc = col(rec.roof.col), dy = top + Math.min(rh * 0.25, 1.2);
      for (let k = 0; k < nd; k++) { const c = (al ? x0 : z0) + (k + 0.5) * w;
        for (const s of [-1, 1]) {
          const e = al ? (s < 0 ? z0 + 0.6 : z1 - 0.6) : (s < 0 ? x0 + 0.6 : x1 - 0.6), d = s * -1.6;
          const fi2 = { ...P, fac: [c - 0.65, 1.3, 2.2, dy - 0.0], win: [0.9, 0.25, 1.35, 0], mat: [rec.wall, dy + 1.6, 0, 0] };
          if (al) { const zz0 = Math.min(e, e + d), zz1 = Math.max(e, e + d); g.box(c - 0.75, c + 0.75, dy, dy + 1.6, zz0, zz1, wc, side => side === (s < 0 ? 'S' : 'N') ? fi2 : P, { bot: true, top: true }); g.box(c - 0.9, c + 0.9, dy + 1.6, dy + 1.8, zz0 - 0.1, zz1 + 0.1, rc, fi.roof); }
          else { const xx0 = Math.min(e, e + d), xx1 = Math.max(e, e + d); g.box(xx0, xx1, dy, dy + 1.6, c - 0.75, c + 0.75, wc, side => side === (s < 0 ? 'W' : 'E') ? fi2 : P, { bot: true, top: true }); g.box(xx0 - 0.1, xx1 + 0.1, dy + 1.6, dy + 1.8, c - 0.9, c + 0.9, rc, fi.roof); }
        }
      }
    }
  } else if (!pitched) {
    const y = top, gray = col(0x8a8a86), dk = col(0x5a5c5e);
    if (rec.floors >= 3) { const sx = rec.door === 'E' ? x0 + 1 : x1 - 2.6, sz = z0 + 1; g.box(sx, sx + 1.8, y, y + 2.6, sz, sz + 4.6, shade(rec), P, { bot: true }); }
    const nU = Math.round((x1 - x0) * (z1 - z0) / 90);
    for (let k = 0; k < nU; k++) { const ux = x0 + 1.5 + r(k * 3 + 1) * (x1 - x0 - 3), uz = z0 + 1.5 + r(k * 3 + 2) * (z1 - z0 - 3), big = r(k * 3) < 0.25;
      if (big) g.box(ux - 1, ux + 1, y, y + 2.2, uz - 1, uz + 1, dk, P, { bot: true }); else g.box(ux - 0.5, ux + 0.5, y, y + 0.8, uz - 0.4, uz + 0.4, gray, P, { bot: true }); }
    if (rec.kind === 'office' && rec.floors > 8) { const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2; g.box(mx - 0.08, mx + 0.08, y, y + 9, mz - 0.08, mz + 0.08, dk, P); }
  }
  // a hospital's red cross
  if (rec.sign === 'H' && rec.door === 'S') { const m = (x0 + x1) / 2, y = top - 2.2, red = col(0xc8281e), wh = col(0xf2f0ea); g.box(m - 1.4, m + 1.4, y - 1.4, y + 1.4, z0 - 0.12, z0, wh, P); g.box(m - 1.0, m + 1.0, y - 0.3, y + 0.3, z0 - 0.16, z0 - 0.1, red, P); g.box(m - 0.3, m + 0.3, y - 1.0, y + 1.0, z0 - 0.16, z0 - 0.1, red, P); }
  void near;
}
// close up: the real walls (with openings) and everything inside the buildings you can enter, window frames
function nearOf(g, rec) {
  const fi = faceInfo(rec), wc = shade(rec), tc = fi.trimC, pitched = rec.roof && rec.roof.t !== 'flat';
  if (!rec.open || !rec.boxes) { shellOf(g, rec); }
  else {
    // inside: plastered walls, a wooden or tiled floor, a pale ceiling
    const inPl = { ...fi.plain, mat: [2, 0, 0, 0], col: col(rec.kind === 'works' ? 0x9a968e : 0xe2dccc) }, ceil = { ...fi.plain, mat: [0, 0, 0, 0], col: col(0xd8d4ca) };
    const floorF = { ...fi.plain, mat: [0, 0, 0, 0], col: col(rec.kind === 'works' ? 0x6e6c66 : rec.kind === 'office' || rec.kind === 'hospital' ? 0xb4b0a6 : 0x8a6a4a) };
    for (const b of rec.boxes) {
      if (b.roofStep) continue;
      const c = b.roof ? col(rec.roof.col) : b.col === rec.col ? wc : col(b.col);
      let out;
      if (b.face && !b.inner) { const o = { fac: [0, 0, rec.fh, rec.fl], win: Z4, mat: [rec.wall, 0, 0, 0], trim: fi.S.trim }; out = side => side === b.face ? o : side === 'top' || side === 'bot' ? o : inPl; }
      else if (b.inner) out = inPl;
      else if (b.slab && !b.step && !b.furn) out = side => side === 'top' ? (b.roof ? fi.roof : floorF) : side === 'bot' ? ceil : fi.trimF;
      else out = fi.trimF;
      g.box(b.x0, b.x1, b.y0, b.y1, b.z0, b.z1, c, out, b.slab ? null : { bot: true });
    }
    if (pitched) roofOf(g, rec, rec.top);
    else g.quad([rec.x0, rec.top + rec.para, rec.z1], [rec.x1, rec.top + rec.para, rec.z1], [rec.x1, rec.top + rec.para, rec.z0], [rec.x0, rec.top + rec.para, rec.z0], 0, 1, 0, col(rec.roof?.col ?? 0x5a5a56), fi.roof);
  }
  // window frames and sills standing out from the wall, where the windows are (real or painted)
  if (rec.wall !== M.glass) for (const s of ['S', 'N', 'W', 'E']) {
    const al = s === 'S' || s === 'N', a0 = al ? rec.x0 : rec.z0 + T, len = al ? rec.x1 - rec.x0 : rec.z1 - rec.z0 - 2 * T, { n, w } = bays(len, rec.bay), d = winDims(rec.win, w, rec.fh);
    const o = 0.06, P = fi.trimF;
    const fb = (p0, p1, y0, y1, out) => { const e = out || o; if (s === 'S') g.box(p0, p1, y0, y1, rec.z0 - e, rec.z0, tc, P); else if (s === 'N') g.box(p0, p1, y0, y1, rec.z1, rec.z1 + e, tc, P); else if (s === 'W') g.box(rec.x0 - e, rec.x0, y0, y1, p0, p1, tc, P); else g.box(rec.x1, rec.x1 + e, y0, y1, p0, p1, tc, P); };
    for (let k = 0; k < rec.floors; k++) {
      if (k === 0 && rec.shop && s === rec.door) continue;
      const y = rec.fl + k * rec.fh;
      for (let m = 0; m < n; m++) {
        const c = a0 + (m + 0.5) * w, hw = d.ww / 2; if (k === 0 && s === rec.door && m === Math.floor(n / 2)) { fb(c - 0.65, c - 0.55, y, y + 2.3); fb(c + 0.55, c + 0.65, y, y + 2.3); fb(c - 0.65, c + 0.65, y + 2.2, y + 2.32); continue; }
        fb(c - hw - 0.1, c + hw + 0.1, y + d.sill - 0.1, y + d.sill, 0.12); // sill
        fb(c - hw - 0.08, c + hw + 0.08, y + d.top, y + d.top + 0.14, rec.kind === 'terrace' || rec.kind === 'civic' ? 0.12 : o); // head
        fb(c - hw - 0.08, c - hw, y + d.sill, y + d.top, o); fb(c + hw, c + hw + 0.08, y + d.sill, y + d.top, o);
      }
    }
  }
  detailsOf(g, rec, true);
}

// ---------------------------------------------------------------- cells, levels and switching between them
const FAR = 512, MID = 128, NEAR = 64;
const cellK = (x, z, s) => (Math.floor(x / s) + 512) * 1024 + (Math.floor(z / s) + 512);
let WG = null;
const levels = { far: new Map(), mid: new Map(), near: new Map() };
function cellFor(L, s, rec) { const k = cellK(rec.cx, rec.cz, s); let c = L.get(k); if (!c) L.set(k, c = { k, x: (Math.floor(rec.cx / s) + 0.5) * s, z: (Math.floor(rec.cz / s) + 0.5) * s, s, recs: [], mesh: null, dirty: true, on: false, ranges: new Map() }); return c; }
export function urbanAttach(group) { WG = group; }
// a settlement has been laid out: its buildings join the far cells
URBAN.hooks.laid = L => { for (const rec of L.bldgs) { cellFor(levels.far, FAR, rec).recs.push(rec); cellFor(levels.mid, MID, rec).recs.push(rec); cellFor(levels.near, NEAR, rec).recs.push(rec); } for (const c of levels.far.values()) c.dirty = true; };
// a building broke (drawn by destruct.js now) or was put back
URBAN.hooks.hide = (rec) => { for (const L of [levels.far, levels.mid, levels.near]) { const c = L.get(cellK(rec.cx, rec.cz, L === levels.far ? FAR : L === levels.mid ? MID : NEAR)); if (c) c.dirty = true; } };
URBAN.hooks.made = rec => { const c = levels.near.get(cellK(rec.cx, rec.cz, NEAR)); if (c) c.dirty = true; };
URBAN.hooks.dropped = rec => { const c = levels.near.get(cellK(rec.cx, rec.cz, NEAR)); if (c) c.dirty = true; };
// build a cell's mesh; each building remembers where its vertices are so a finer level can fold it out
function buildCell(c, fn) {
  if (c.mesh) { WG.remove(c.mesh); c.mesh.geometry.dispose(); c.mesh = null; }
  c.ranges.clear(); c.folded = new Set();
  const g = new Geo();
  for (const rec of c.recs) { if (rec.hidden || rec.ruin) continue; const s = g.count; fn(g, rec); if (g.count > s) c.ranges.set(rec, [s, g.count - s]); } // (nothing drawn: a building whose walls aren't loaded yet; the coarser level keeps it)
  c.dirty = false;
  if (g.empty) return;
  c.mesh = g.mesh(); c.mesh.castShadow = c.s <= MID; c.mesh.receiveShadow = true; WG.add(c.mesh);
  // its bounds now, with every building in it whole: folding one out later (drawn at a finer level) mustn't shrink them,
  // or the whole cell is skipped as out of view while its buildings are on screen
  c.mesh.geometry.computeBoundingSphere(); c.mesh.geometry.computeBoundingBox(); c.mesh.geometry.boundingSphere.radius += 2;
  c.save = null;
}
// fold one building's vertices to a point (it's drawn at a finer level) or put them back
function fold(c, rec, on) {
  const r = c.ranges.get(rec); if (!r || !c.mesh) return;
  if (on === c.folded.has(rec)) return;
  const a = c.mesh.geometry.attributes.position, arr = a.array, [s, n] = r;
  if (on) { (c.save ||= new Map()).set(rec, arr.slice(s * 3, (s + n) * 3)); const x = arr[s * 3], y = arr[s * 3 + 1], z = arr[s * 3 + 2]; for (let k = s * 3; k < (s + n) * 3; k += 3) { arr[k] = x; arr[k + 1] = y; arr[k + 2] = z; } c.folded.add(rec); }
  else { const sv = c.save?.get(rec); if (sv) arr.set(sv, s * 3); c.folded.delete(rec); }
  a.needsUpdate = true;
}
export const urbanStats = { far: 0, mid: 0, near: 0, tris: 0 };
const VIEW = { near: 90, mid: 460, far: 7000 };
export function updateUrban(px, pz, view = 1) {
  if (!WG) return;
  let budget = 3, nf = 0, nm = 0, nn = 0;
  const NR = VIEW.near * Math.max(0.8, view), MR = VIEW.mid * view, FR = VIEW.far;
  const dOf = c => Math.max(0, Math.hypot(c.x - px, c.z - pz) - c.s * 0.71);
  // near cells: only buildings that are solid (their tile is loaded)
  const nearOn = new Set(), midOn = new Set();
  for (const c of levels.near.values()) {
    const d = dOf(c), want = d < NR;
    if (want && (c.dirty || !c.mesh) && budget-- > 0) buildCell(c, nearOf);
    if (c.mesh && d > NR + 80) { WG.remove(c.mesh); c.mesh.geometry.dispose(); c.mesh = null; c.dirty = true; }
    c.on = want && !!c.mesh; if (c.mesh) c.mesh.visible = c.on;
    if (c.on) { nn++; for (const rec of c.recs) if (c.ranges.has(rec)) nearOn.add(rec); }
  }
  for (const c of levels.mid.values()) {
    const d = dOf(c), want = d < MR;
    if (want && (c.dirty || !c.mesh) && budget-- > 0) buildCell(c, (g, rec) => { shellOf(g, rec); detailsOf(g, rec, false); });
    if (c.mesh && d > MR + 200) { WG.remove(c.mesh); c.mesh.geometry.dispose(); c.mesh = null; c.dirty = true; }
    c.on = want && !!c.mesh; if (c.mesh) c.mesh.visible = c.on;
    if (c.on) { nm++; for (const rec of c.recs) { fold(c, rec, nearOn.has(rec)); if (c.ranges.has(rec)) midOn.add(rec); } }
  }
  for (const c of levels.far.values()) {
    const d = dOf(c), want = d < FR;
    if (want && (c.dirty || !c.mesh) && budget-- > 0) buildCell(c, shellOf);
    if (c.mesh) { c.mesh.visible = want; if (want) { nf++; for (const rec of c.recs) fold(c, rec, midOn.has(rec) || nearOn.has(rec)); } }
  }
  urbanStats.far = nf; urbanStats.mid = nm; urbanStats.near = nn;
  return budget < 0;
}
// lay out (and so draw from afar) the settlements within reach of the camera, one a call
export function layoutAround(px, pz, reach = 7500) {
  const { WORLD } = URBAN.world || {};
  void WORLD;
}
export function disposeUrban() {
  for (const L of Object.values(levels)) { for (const c of L.values()) if (c.mesh) { WG?.remove(c.mesh); c.mesh.geometry.dispose(); } L.clear(); }
  WG = null;
}

// ---------------------------------------------------------------- the street level of a tile
// carriageways, pavements and kerbs, squares, parks, car parks, markings, lamps and street furniture: one mesh a tile
const ASPH = 0x4a4a48, AREA = { 2: 0x9e9a90, 4: 0xb4aa94, 5: 0x5e5e5a, 6: null };
export function streetMesh(tile, TILE, placesNear) {
  const x0 = tile.x0, x1 = x0 + TILE, z0 = tile.z0, z1 = z0 + TILE, g = new Geo(), solid = new Geo();
  const inT = (x, z) => x >= x0 && x < x1 && z >= z0 && z < z1;
  const clipFlat = (a0, a1, b0, b1, y, c) => { const ax = Math.max(a0, x0), bx = Math.min(a1, x1), az = Math.max(b0, z0), bz = Math.min(b1, z1); if (bx - ax < 0.01 || bz - az < 0.01) return; g.quad([ax, y, bz], [bx, y, bz], [bx, y, az], [ax, y, az], 0, 1, 0, c, null); };
  for (const p of placesNear(x0, x1, z0, z1)) {
    const L = layoutPlace(p), y = p.h + 0.03;
    for (const s of L.segs) { const w = s.hw; clipFlat(Math.min(s.ax, s.bx) - w, Math.max(s.ax, s.bx) + w, Math.min(s.az, s.bz) - w, Math.max(s.az, s.bz) + w, y, col(ASPH)); }
    for (const a of L.areas) if (AREA[a.code]) clipFlat(a.x0, a.x1, a.z0, a.z1, y + (a.code === 5 ? 0.012 : 0.018), col(AREA[a.code]));
    for (const w of L.walls) { const cx = (w.x0 + w.x1) / 2, cz = (w.z0 + w.z1) / 2; if (!inT(cx, cz)) continue; solid.box(w.x0, w.x1, w.y0, w.y1, w.z0, w.z1, col(0xa8a49a), { fac: Z4, win: Z4, mat: [3, 0, 0, 0], trim: Z3 }, { bot: true }); }
    // markings: dashed centre lines and give-way lines on the avenues, crossings at the ends
    const white = col(0xdcdad0), yl = y + 0.025;
    for (const s of L.marks) {
      const len = s.along === 'x' ? s.bx - s.ax : s.bz - s.az;
      for (let d = 12; d < len - 12; d += 9) { const mx = s.along === 'x' ? s.ax + d : s.ax, mz = s.along === 'x' ? s.az : s.az + d; if (!inT(mx, mz)) continue; if (s.along === 'x') g.quad([mx, yl, mz + 0.12], [mx + 4, yl, mz + 0.12], [mx + 4, yl, mz - 0.12], [mx, yl, mz - 0.12], 0, 1, 0, white, null); else g.quad([mx - 0.12, yl, mz + 4], [mx + 0.12, yl, mz + 4], [mx + 0.12, yl, mz], [mx - 0.12, yl, mz], 0, 1, 0, white, null); }
      for (const e of [0, 1]) for (let k = -s.hw + 1; k < s.hw - 1; k += 1.4) {
        if (s.along === 'x') { const x = e ? s.bx - s.hw - 5 : s.ax + s.hw + 2; if (inT(x, s.az)) g.quad([x, yl, s.az + k + 0.7], [x + 3, yl, s.az + k + 0.7], [x + 3, yl, s.az + k], [x, yl, s.az + k], 0, 1, 0, white, null); }
        else { const z = e ? s.bz - s.hw - 5 : s.az + s.hw + 2; if (inT(s.ax, z)) g.quad([s.ax + k, yl, z + 3], [s.ax + k + 0.7, yl, z + 3], [s.ax + k + 0.7, yl, z], [s.ax + k, yl, z], 0, 1, 0, white, null); }
      }
    }
    const pole = col(0x3a3c3e), lampC = col(0xeae4cc), P0 = { fac: Z4, win: Z4, mat: Z4, trim: Z3 };
    for (const l of L.lamps) {
      if (!inT(l.x, l.z)) continue;
      const dx = [0, 1, 0, -1][l.a] * -1.5, dz = [1, 0, -1, 0][l.a] * -1.5, y0 = l.y;
      solid.box(l.x - 0.08, l.x + 0.08, y0, y0 + 6.2, l.z - 0.08, l.z + 0.08, pole, P0, { bot: true });
      solid.box(Math.min(l.x, l.x + dx) - 0.05, Math.max(l.x, l.x + dx) + 0.05, y0 + 6.05, y0 + 6.15, Math.min(l.z, l.z + dz) - 0.05, Math.max(l.z, l.z + dz) + 0.05, pole, P0);
      solid.box(l.x + dx - 0.3, l.x + dx + 0.3, y0 + 5.9, y0 + 6.05, l.z + dz - 0.18, l.z + dz + 0.18, lampC, P0);
    }
    for (const it of L.items) itemOf(solid, it, p.h, inT);
  }
  return { ground: g.empty ? null : g.mesh(groundMat), solid: solid.empty ? null : solid.mesh(urbanMat) };
}
function itemOf(g, it, gy, inT) {
  const P0 = { fac: Z4, win: Z4, mat: Z4, trim: Z3 }, y = gy + 0.15;
  const cx = it.x ?? (it.x0 + it.x1) / 2, cz = it.z ?? (it.z0 + it.z1) / 2; if (!inT(cx, cz)) return;
  const B = (a, b, c, d, e, f, hex, mat = 0) => g.box(a, b, c, d, e, f, col(hex), mat ? { ...P0, mat: [mat, 0, 0, 0] } : P0, { bot: true });
  switch (it.k) {
    case 'bench': B(it.x - 0.9, it.x + 0.9, y + 0.4, y + 0.48, it.z - 0.25, it.z + 0.25, 0x6a4e34); B(it.x - 0.9, it.x + 0.9, y + 0.48, y + 0.9, it.z + 0.2, it.z + 0.26, 0x6a4e34); B(it.x - 0.8, it.x - 0.72, y, y + 0.4, it.z - 0.2, it.z + 0.2, 0x3a3c3e); B(it.x + 0.72, it.x + 0.8, y, y + 0.4, it.z - 0.2, it.z + 0.2, 0x3a3c3e); break;
    case 'monument': B(it.x - 5, it.x + 5, y - 0.2, y + 0.5, it.z - 5, it.z + 5, 0x9a958a, 3); B(it.x - 3.4, it.x + 3.4, y + 0.5, y + 1.2, it.z - 3.4, it.z + 3.4, 0x9a958a, 3); B(it.x - 1.1, it.x + 1.1, y + 1.2, y + 4.2, it.z - 1.1, it.z + 1.1, 0xb4ad9e, 3); B(it.x - 0.6, it.x + 0.6, y + 4.2, y + 7.4, it.z - 0.5, it.z + 0.5, 0x5a6a5e); break;
    case 'fountain': B(it.x - 3, it.x + 3, y, y + 0.6, it.z - 3, it.z + 3, 0xa8a294, 3); B(it.x - 2.6, it.x + 2.6, y + 0.4, y + 0.55, it.z - 2.6, it.z + 2.6, 0x5a7a86); B(it.x - 0.4, it.x + 0.4, y, y + 1.8, it.z - 0.4, it.z + 0.4, 0xa8a294, 3); break;
    case 'canopy': { const h = y + 5.2; B(it.x - it.w / 2, it.x + it.w / 2, h, h + 0.9, it.z - it.d / 2, it.z + it.d / 2, it.col); B(it.x - it.w / 2 - 0.02, it.x + it.w / 2 + 0.02, h + 0.3, h + 0.7, it.z - it.d / 2 - 0.02, it.z + it.d / 2 + 0.02, it.band); for (const dx of [-it.w / 3, it.w / 3]) B(it.x + dx - 0.2, it.x + dx + 0.2, y, h, it.z - 0.2, it.z + 0.2, 0xc8c4bc); break; }
    case 'pump': B(it.x - 0.5, it.x + 0.5, y, y + 0.25, it.z - 1.2, it.z + 1.2, 0x9a968c); B(it.x - 0.35, it.x + 0.35, y + 0.25, y + 1.9, it.z - 0.5, it.z + 0.5, 0xd8d4cc); B(it.x - 0.36, it.x + 0.36, y + 1.5, y + 1.85, it.z - 0.51, it.z + 0.51, 0xc83a2a); break;
    case 'tank': { const r = 2.6; for (let k = 0; k < 8; k++) { const a = k / 8 * 6.28, b = (k + 1) / 8 * 6.28; g.slope([it.x + Math.cos(a) * r, y, it.z + Math.sin(a) * r], [it.x + Math.cos(b) * r, y, it.z + Math.sin(b) * r], [it.x + Math.cos(b) * r, y + 7, it.z + Math.sin(b) * r], [it.x + Math.cos(a) * r, y + 7, it.z + Math.sin(a) * r], col(0xc8c6be), { ...P0, mat: [6, 0, 0, 0] }); } B(it.x - r * 0.75, it.x + r * 0.75, y + 7, y + 7.3, it.z - r * 0.75, it.z + r * 0.75, 0xb8b6ae); break; }
    case 'container': { const w = it.along ? 6.1 : 2.45, d = it.along ? 2.45 : 6.1; B(it.x - w / 2, it.x + w / 2, y, y + 2.6, it.z - d / 2, it.z + d / 2, it.col, 6); break; }
    case 'chimney': { const r = 1.3; B(it.x - r, it.x + r, y, y + it.h, it.z - r, it.z + r, 0x8a4434, 1); B(it.x - r - 0.2, it.x + r + 0.2, y + it.h - 1.2, y + it.h - 0.6, it.z - r - 0.2, it.z + r + 0.2, 0x5a3a30, 1); break; }
    case 'hedge': B(it.x0, it.x1, y - 0.1, y + 1.3, it.z0, it.z1, 0x3e5a2c); break;
    case 'fence': { const L = Math.max(it.x1 - it.x0, it.z1 - it.z0), ax = it.x1 - it.x0 > it.z1 - it.z0; B(it.x0, it.x1, y + 0.75, y + 0.85, ax ? cz - 0.03 : it.z0, ax ? cz + 0.03 : it.z1, 0xe6e2d8); for (let d = 0; d <= L; d += 0.25) { const x = ax ? it.x0 + d : cx, z = ax ? cz : it.z0 + d; B(x - 0.04, x + 0.04, y, y + 1.0, z - 0.04, z + 0.04, 0xe6e2d8); } break; }
    case 'helipad': g.quad([it.x - 9, y + 0.02, it.z + 9], [it.x + 9, y + 0.02, it.z + 9], [it.x + 9, y + 0.02, it.z - 9], [it.x - 9, y + 0.02, it.z - 9], 0, 1, 0, col(0x4e4e4c), P0); B(it.x - 3, it.x - 2.2, y, y + 0.05, it.z - 4, it.z + 4, 0xf2f0ea); B(it.x + 2.2, it.x + 3, y, y + 0.05, it.z - 4, it.z + 4, 0xf2f0ea); B(it.x - 2.2, it.x + 2.2, y, y + 0.05, it.z - 0.4, it.z + 0.4, 0xf2f0ea); break;
  }
}
export { Geo, col };

// a self-check: every laid-out building within sight should be drawn at one level (not folded out of all of them)
export function urbanCheck(px, pz, R = 7000) {
  const lv = [levels.near, levels.mid, levels.far], S = [NEAR, MID, FAR], out = { expected: 0, drawn: 0, missing: [] };
  for (const L of URBAN.places.values()) for (const rec of L.bldgs) {
    if (rec.hidden || rec.ruin) continue;
    const d = Math.hypot(rec.cx - px, rec.cz - pz); if (d > R) continue;
    out.expected++;
    let ok = false;
    for (let i = 0; i < 3 && !ok; i++) { const c = lv[i].get(cellK(rec.cx, rec.cz, S[i])); if (c && c.mesh && c.mesh.visible && c.ranges.has(rec) && !c.folded?.has(rec)) ok = true; }
    if (ok) out.drawn++; else if (out.missing.length < 400) out.missing.push({ id: rec.id, d: Math.round(d), kind: rec.kind });
  }
  return out;
}
