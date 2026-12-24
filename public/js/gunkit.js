// Shared parts for the detailed first-person guns: materials with reflections and surface texture, outline and lathe
// helpers that bevel their edges, and the attachments every gun can carry (optics, muzzle devices, grips, bipods).
// Every gun keeps the contract of makeGun() in gunmodel.js: barrel down -z, distances along it written as f (forward).
import * as THREE from 'three';
import { detailize, KIND } from './detail.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// ---------- materials, made the first time an M4 is built
export let MT = null;
function canvasTex(w, h, draw, srgb) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; }
function noiseTex(lo, hi, blur) {
  const t = canvasTex(256, 256, (x, w, h) => {
    const im = x.createImageData(w, h); let s = 7;
    for (let i = 0; i < w * h; i++) { s = (s * 16807) % 2147483647; const v = lo + (hi - lo) * (s / 2147483647); im.data.set([v, v, v, 255], i * 4); }
    x.putImageData(im, 0, 0);
    if (blur) { x.globalAlpha = 0.5; for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) x.drawImage(x.canvas, dx, dy); }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; return t;
}
export function materials() {
  if (MT) return MT;
  // something for the metal to reflect: open sky, a bright horizon, dry ground
  const env = canvasTex(512, 256, (x, w, h) => {
    const g = x.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#9db4c8'); g.addColorStop(0.4, '#dfe6e8'); g.addColorStop(0.5, '#fff4de'); g.addColorStop(0.53, '#8a7a5e'); g.addColorStop(1, '#3a3022');
    x.fillStyle = g; x.fillRect(0, 0, w, h);
    x.fillStyle = 'rgba(48,56,40,.75)'; for (let i = 0; i < 16; i++) x.fillRect(i * 34, h * 0.45 - (i * 37 % 13), 20, 16 + (i * 37 % 13)); // a broken treeline
  }, true);
  env.mapping = THREE.EquirectangularReflectionMapping;
  const fine = noiseTex(90, 200, true), rough = noiseTex(170, 255, true);
  const m = (color, roughness, metalness, bump, k = 1) => detailize(new THREE.MeshStandardMaterial({ color, roughness, metalness, envMap: env, envMapIntensity: k, bumpMap: fine, bumpScale: bump, roughnessMap: rough, vertexColors: true }), KIND.gun);
  MT = {
    black: m(0x34373a, 0.56, 0.6, 0.25, 0.8), rail: m(0x2c2e31, 0.62, 0.5, 0.25, 0.75), steel: m(0x55595d, 0.36, 0.9, 0.12, 0.9), bright: m(0xa9adb0, 0.26, 1, 0.08),
    poly: m(0x2b2d2f, 0.82, 0, 0.7, 0.6), rubber: m(0x1a1b1c, 0.95, 0, 0.9, 0.4), dark: m(0x0b0c0d, 0.9, 0, 0, 0.2), brass: m(0xd0a24a, 0.3, 1, 0.05), copper: m(0xb8683c, 0.35, 1, 0.05),
    tan: m(0xa68e66, 0.78, 0, 0.7, 0.6), olive: m(0x646b48, 0.78, 0, 0.7, 0.6),
    wood: m(0x7a4a28, 0.62, 0, 0.35, 0.7), woodDark: m(0x4e2e18, 0.6, 0, 0.35, 0.7), blued: m(0x2a2d33, 0.42, 0.85, 0.12, 0.9), park: m(0x3c3d39, 0.7, 0.4, 0.4, 0.6),
    odGreen: m(0x4c5236, 0.8, 0, 0.7, 0.55), fde: m(0x8f7a58, 0.78, 0, 0.7, 0.6), alu: m(0x8a8e92, 0.4, 0.85, 0.15, 0.9),
    lensDark: new THREE.MeshStandardMaterial({ color: 0x0d1a22, roughness: 0.05, metalness: 0.9, envMap: env, envMapIntensity: 1.4 }),
    glass: new THREE.MeshStandardMaterial({ color: 0x4d7fa0, roughness: 0.04, metalness: 0.6, envMap: env, transparent: true, opacity: 0.07, depthWrite: false }),
    red: new THREE.MeshBasicMaterial({ color: 0xff2418 }),
  };
  // roll-marks on the left of the magazine well
  const mark = canvasTex(256, 128, (x, w) => { x.fillStyle = '#fff'; x.textAlign = 'center'; x.font = '700 32px sans-serif'; x.fillText('COPPER CRATER', w / 2, 38, 240); x.font = '600 23px sans-serif'; x.fillText('M4A1 CARBINE', w / 2, 72); x.fillText('CAL 5.56 MM', w / 2, 102); });
  MT.mark = new THREE.MeshStandardMaterial({ color: 0xa8aaa8, map: mark, transparent: true, opacity: 0.6, roughness: 0.7, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  MT._env = env;
  return MT;
}
// with the sky lighting on (Graphics Medium and up) the guns reflect the world's own sky, otherwise their own little one
export function gunEnv(worldEnv) {
  if (!MT) return;
  for (const k in MT) { const m = MT[k]; if (!m?.isMeshStandardMaterial || m === MT.mark) continue; const e = worldEnv ? null : MT._env; if (m.envMap !== e) { m.envMap = e; m.needsUpdate = true; } }
}

// roll-marks: one material per text, made when first needed
const marks = new Map();
export function markMat(top, a, b2) {
  const key = [top, a, b2].join('|'); let m = marks.get(key); if (m) return m;
  const t = canvasTex(256, 128, (x, w) => { x.fillStyle = '#fff'; x.textAlign = 'center'; x.font = '700 32px sans-serif'; x.fillText(top, w / 2, 38, 240); x.font = '600 23px sans-serif'; if (a) x.fillText(a, w / 2, 72, 240); if (b2) x.fillText(b2, w / 2, 102, 240); });
  marks.set(key, m = new THREE.MeshStandardMaterial({ color: 0xa8aaa8, map: t, transparent: true, opacity: 0.6, roughness: 0.7, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
  return m;
}
// ---------- geometry. Outlines use f = distance forward (-z) and y.
export const shapeOf = pts => new THREE.Shape(pts.map(p => new THREE.Vector2(p[0], p[1])));
export const rectPts = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
export function slot(x, y, l, h) { const p = new THREE.Path(), r = h / 2; p.absarc(x - l / 2 + r, y, r, Math.PI / 2, Math.PI * 1.5); p.absarc(x + l / 2 - r, y, r, -Math.PI / 2, Math.PI / 2); p.closePath(); return p; }
// extrude along local z, centred, `w` thick overall, with the bevel inside the outline; bevel faces are marked as worn edges
export function extr(shape, w, bev, seg = 1) {
  const g = new THREE.ExtrudeGeometry(shape, { depth: w - bev * 2, bevelEnabled: bev > 0, bevelThickness: bev, bevelSize: bev, bevelOffset: -bev, bevelSegments: seg, curveSegments: 5 });
  g.translate(0, 0, bev - w / 2);
  const n = g.attributes.normal, e = new Float32Array(n.count);
  for (let i = 0; i < n.count; i++) { const a = Math.abs(n.getZ(i)); e[i] = a > 0.12 && a < 0.96 ? 1 : 0; }
  g.setAttribute('edge', new THREE.BufferAttribute(e, 1));
  return g;
}
export const side = (pts, w, bev = 0.0015, holes = [], seg = 1) => { const s = Array.isArray(pts) ? shapeOf(pts) : pts; s.holes.push(...holes); return extr(s, w, bev, seg).rotateY(Math.PI / 2); };
export const cross = (pts, f0, f1, bev = 0.001) => extr(shapeOf(pts), f1 - f0, bev).translate(0, 0, -(f0 + f1) / 2);
export const box = (w, h, d, x, y, z, bev = 0.0012) => extr(shapeOf(rectPts(-w / 2, -h / 2, w / 2, h / 2)), d, bev).translate(x, y, z);
export const cyl = (r, l, x, y, z, s = 20, r2 = r) => new THREE.CylinderGeometry(r2, r, l, s).rotateX(-Math.PI / 2).translate(x, y, z); // r at the back, r2 at the front
export const pin = (r, l, x, y, z, s = 14) => new THREE.CylinderGeometry(r, r, l, s).rotateZ(Math.PI / 2).translate(x, y, z);
// turned part along the bore: [radius, f] pairs, back to front
export const lathe = (pts, y, s = 24) => new THREE.LatheGeometry(pts.map(p => new THREE.Vector2(p[0], p[1])), s).rotateX(-Math.PI / 2).translate(0, y, 0);

export class Build {
  constructor() { this.bins = new Map(); }
  add(part, mat, ...geos) {
    for (const g0 of geos) {
      const g = g0.index ? g0.toNonIndexed() : g0, p = g.attributes.position, n = g.attributes.normal, e = g.attributes.edge;
      const uv = new Float32Array(p.count * 2), col = new Float32Array(p.count * 3), T = 1 / 0.05;
      const wear = mat === 'black' || mat === 'steel' || mat === 'blued' || mat === 'park' ? 1.9 : mat === 'rail' ? 1.7 : mat === 'tan' || mat === 'olive' || mat === 'odGreen' || mat === 'fde' ? 1.14 : mat === 'wood' || mat === 'woodDark' ? 1.25 : 1.3;
      for (let i = 0; i < p.count; i++) {
        const nx = Math.abs(n.getX(i)), ny = Math.abs(n.getY(i)), nz = Math.abs(n.getZ(i));
        const u = nx >= ny && nx >= nz ? p.getZ(i) : p.getX(i), v = ny > nx && ny >= nz ? p.getZ(i) : p.getY(i);
        uv[i * 2] = u * T; uv[i * 2 + 1] = v * T;
        col.fill(e && e.getX(i) ? wear : 1, i * 3, i * 3 + 3);
      }
      const o = new THREE.BufferGeometry();
      o.setAttribute('position', p); o.setAttribute('normal', n); o.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); o.setAttribute('color', new THREE.BufferAttribute(col, 3));
      const k = part + '|' + mat; if (!this.bins.has(k)) this.bins.set(k, []); this.bins.get(k).push(o);
    }
  }
  into(groups) { for (const [k, geos] of this.bins) { const [part, mat] = k.split('|'); groups[part].add(new THREE.Mesh(mergeGeometries(geos), MT[mat])); } this.bins.clear(); }
}


// ---------- more shape helpers
export const P = pts => new THREE.Path(pts.map(p => new THREE.Vector2(p[0], p[1])));
// a cross-section (x, y) with holes, run from f0 forward to f1
export const crossH = (shape, f0, f1, bev = 0.001) => extr(shape, f1 - f0, bev).translate(0, 0, -(f0 + f1) / 2);
// rounded rectangle outline
export function rrect(x0, y0, x1, y1, r, s = 3) {
  const o = [], c = [[x1 - r, y1 - r, 0], [x0 + r, y1 - r, Math.PI / 2], [x0 + r, y0 + r, Math.PI], [x1 - r, y0 + r, Math.PI * 1.5]];
  for (const [cx, cy, a0] of c) for (let i = 0; i <= s; i++) { const a = a0 + i / s * Math.PI / 2; o.push([Math.round((cx + Math.cos(a) * r) * 1e6) / 1e6, Math.round((cy + Math.sin(a) * r) * 1e6) / 1e6]); }
  return o;
}
export const ring = (r, t, y, f, s = 24, rs = 6) => new THREE.TorusGeometry(r, t, rs, s).translate(0, y, -f);
// knurled band: thin ribs round a cylinder along the bore
export function ribs(b, part, mat, r, y, f0, f1, n, x = 0, h = 0.0012) {
  for (let i = 0; i < n; i++) b.add(part, mat, box(0.0016, h, f1 - f0, 0, r, 0, 0.0003).rotateZ(i * Math.PI * 2 / n).translate(x, y, -(f0 + f1) / 2));
}
// picatinny rail along the bore: base plus cross-slotted teeth; top surface at `top` above the axis, half width `hw`,
// turned by `rot` round the axis (0 on top, -PI/2 on the right), the axis at height `cy`
export function picRail(b, part, mat, f0, f1, top, hw = 0.0084, rot = 0, cy = 0) {
  const g = [cross([[-hw + 0.0006, top - 0.0095], [hw - 0.0006, top - 0.0095], [hw - 0.0006, top - 0.0035], [-hw + 0.0006, top - 0.0035]], f0, f1, 0.0004)];
  for (let f = f0 + 0.0008; f < f1 - 0.004; f += 0.01) g.push(cross([[-hw + 0.0006, top - 0.0055], [hw - 0.0006, top - 0.0055], [hw + 0.0022, top - 0.0026], [hw, top], [-hw, top], [-hw - 0.0022, top - 0.0026]], f, f + 0.0052, 0.0004));
  for (const q of g) b.add(part, mat, q.rotateZ(rot).translate(0, cy, 0));
}
// rail clamp with a cross bolt and nut, centred at forward distance f
function clamp(b, rail, f, len = 0.02, w = 0.029, h = 0.0075, lever = false) {
  b.add('root', 'black', box(w, h, len, 0, rail + h / 2 - 0.002, -f, 0.0018));
  b.add('root', 'steel', pin(0.0036, w + 0.006, 0, rail - 0.002, -f, 6));
  if (lever) b.add('root', 'black', side([[f - 0.012, rail - 0.004], [f + 0.016, rail - 0.002], [f + 0.016, rail + 0.003], [f - 0.012, rail + 0.002]], 0.004, 0.001).translate(-w / 2 - 0.003, 0, 0));
}

// ---------- optics. `rail` is the rail top, `oz` the optic's centre (z). Returns the sight line height.
export function buildOptic(b, root, opt, rail, oz, parts, OPTICS) {
  const M = MT, sightY = rail + OPTICS[opt].sightY, of = -oz;
  const glass = (r, dz) => { const ln = new THREE.Mesh(new THREE.CircleGeometry(r, 32), M.glass); ln.position.set(0, sightY, oz + dz); ln.renderOrder = 3; root.add(ln); };
  const dark = (r, dz, flip) => { const g = new THREE.CircleGeometry(r, 32); if (flip) g.rotateY(Math.PI); const ln = new THREE.Mesh(g, M.lensDark); ln.position.set(0, sightY, oz + dz); root.add(ln); };
  if (opt === 'dot') {
    // tube red dot on a cantilever mount
    const ri = 0.0163, ro = 0.0186;
    b.add('root', 'black', lathe([[ri, of - 0.022], [ro, of - 0.022], [ro + 0.0008, of - 0.02], [ro + 0.0008, of - 0.014], [ro - 0.0004, of - 0.0125], [ro - 0.0004, of + 0.013], [ro + 0.0012, of + 0.015], [ro + 0.0012, of + 0.024], [ro, of + 0.026], [ri, of + 0.026]], sightY, 40));
    b.add('root', 'dark', lathe([[ri, of + 0.026], [ri, of - 0.022]], sightY, 40));
    b.add('root', 'black', box(0.02, 0.0115, 0.034, 0, rail + 0.0065, oz, 0.0016), box(0.029, 0.0075, 0.04, 0, rail + 0.0015, oz, 0.0018));
    b.add('root', 'black', pin(0.0072, 0.0105, ro + 0.004, sightY, oz, 20), new THREE.CylinderGeometry(0.0062, 0.0066, 0.008, 20).translate(0, sightY + ro + 0.003, oz));
    b.add('root', 'steel', pin(0.0046, 0.0008, ro + 0.0096, sightY, oz, 16), pin(0.0042, 0.006, 0.0165, rail + 0.0015, oz, 6));
    b.add('root', 'dark', box(0.0008, 0.0009, 0.0075, ro + 0.0101, sightY, oz, 0));
    for (const dz of [-0.019, 0.015]) glass(ri, dz);
    const d = new THREE.Mesh(new THREE.SphereGeometry(0.00055, 10, 8), M.red); d.position.set(0, sightY, oz - 0.017); root.add(d); parts.reticle = d;
  } else if (opt === 'holo') {
    // holographic sight: low base with the battery across it, a hooded window, buttons at the back
    const yb = sightY - 0.021, yt = sightY + 0.024, fr = of + 0.034, bk = of - 0.018;
    b.add('root', 'black', side([[of - 0.05, rail + 0.001], [of + 0.046, rail + 0.001], [of + 0.049, yb - 0.004], [of + 0.044, yb + 0.001], [of - 0.046, yb + 0.003], [of - 0.05, yb - 0.002]], 0.034, 0.0022));
    b.add('root', 'black', side([[of - 0.05, yb], [bk + 0.004, yb], [bk + 0.004, sightY - 0.006], [of - 0.044, sightY - 0.004], [of - 0.05, sightY - 0.01]], 0.03, 0.002)); // rear housing
    const hood = shapeOf(rrect(-0.0215, yb - 0.002, 0.0215, yt, 0.006)); hood.holes.push(new THREE.Path(rrect(-0.0172, yb + 0.0015, 0.0172, yt - 0.0042, 0.003).map(p => new THREE.Vector2(...p)).reverse()));
    b.add('root', 'black', crossH(hood, bk, fr, 0.0012));
    b.add('root', 'dark', box(0.033, 0.0005, fr - bk - 0.004, 0, yb + 0.0018, -(fr + bk) / 2, 0));
    b.add('root', 'black', box(0.03, 0.004, 0.006, 0, yt - 0.003, -(fr - 0.004), 0.001)); // front hood lip
    b.add('root', 'black', pin(0.0085, 0.006, 0.0195, rail + 0.008, -(of + 0.03), 18)); b.add('root', 'steel', pin(0.007, 0.0015, 0.023, rail + 0.008, -(of + 0.03), 18)); // battery cap
    b.add('root', 'rubber', box(0.007, 0.006, 0.004, -0.007, sightY - 0.0125, -(of - 0.051), 0.0015), box(0.007, 0.006, 0.004, 0.007, sightY - 0.0125, -(of - 0.051), 0.0015));
    b.add('root', 'black', side([[of - 0.036, rail - 0.004], [of - 0.004, rail - 0.003], [of - 0.004, rail + 0.004], [of - 0.036, rail + 0.003]], 0.004, 0.001).translate(-0.019, 0, 0)); // cross-bolt lever
    b.add('root', 'steel', pin(0.0034, 0.044, 0, rail - 0.002, -(of - 0.01), 8));
    const win = new THREE.Mesh(new THREE.PlaneGeometry(0.034, 0.038), M.glass); win.position.set(0, sightY + 0.0015, -(fr - 0.008)); win.renderOrder = 3; root.add(win);
    const win2 = win.clone(); win2.position.z = -(bk + 0.004); root.add(win2);
    const rg = new THREE.Mesh(new THREE.TorusGeometry(0.0042, 0.00022, 4, 40), M.red); rg.position.set(0, sightY, -(fr - 0.01)); root.add(rg); parts.reticle = rg;
    const d = new THREE.Mesh(new THREE.SphereGeometry(0.0003, 6, 4), M.red); d.position.copy(rg.position); root.add(d);
  } else if (opt === 'x3') {
    // fixed prism sight: objective bell, angular prism housing with turrets, eyepiece with a rubber ring, on a riser
    const hb = sightY - 0.017, ht = sightY + 0.016;
    b.add('root', 'black', lathe([[0.0145, of + 0.056], [0.0192, of + 0.056], [0.0198, of + 0.052], [0.0198, of + 0.03], [0.0172, of + 0.022], [0.0172, of + 0.016]], sightY, 32));
    b.add('root', 'black', cross([[-0.0172, hb], [0.0172, hb], [0.0182, hb + 0.006], [0.0182, ht - 0.009], [0.012, ht], [-0.012, ht], [-0.0182, ht - 0.009], [-0.0182, hb + 0.006]], of - 0.03, of + 0.018, 0.0018));
    b.add('root', 'black', lathe([[0.012, of - 0.032], [0.0145, of - 0.032], [0.0145, of - 0.046], [0.0158, of - 0.05], [0.0158, of - 0.064], [0.014, of - 0.066]], sightY, 28));
    b.add('root', 'rubber', lathe([[0.0158, of - 0.054], [0.0172, of - 0.056], [0.0172, of - 0.07], [0.0128, of - 0.072], [0.0128, of - 0.066]], sightY, 28));
    b.add('root', 'black', new THREE.CylinderGeometry(0.0075, 0.0082, 0.009, 18).translate(0, ht + 0.004, oz + 0.004), pin(0.0075, 0.009, 0.0218, sightY, oz + 0.004, 18));
    b.add('root', 'steel', new THREE.CylinderGeometry(0.0062, 0.0062, 0.0012, 18).translate(0, ht + 0.0088, oz + 0.004), pin(0.0062, 0.0012, 0.0268, sightY, oz + 0.004, 18));
    b.add('root', 'black', box(0.0012, 0.004, 0.034, 0, ht + 0.001, oz + 0.012, 0)); // fibre channel
    b.add('root', 'black', side([[of - 0.028, rail + 0.001], [of + 0.022, rail + 0.001], [of + 0.018, hb + 0.001], [of - 0.024, hb + 0.001]], 0.022, 0.0016), box(0.029, 0.0075, 0.05, 0, rail + 0.0015, oz + 0.003, 0.0018));
    for (const dz of [-0.016, 0.014]) { b.add('root', 'steel', pin(0.0045, 0.006, 0.0166, rail + 0.002, oz + dz, 6)); b.add('root', 'black', pin(0.006, 0.004, -0.0165, rail + 0.002, oz + dz, 12)); }
    dark(0.0145, -0.0545); dark(0.0122, 0.069, true);
  } else if (opt === 'scope') {
    // variable scope: 30 mm tube, objective bell, power ring and eyepiece, three turrets on a saddle, two rings on a base
    const r = 0.015;
    b.add('root', 'black', lathe([[0.0001, of - 0.175], [0.0205, of - 0.175], [0.0212, of - 0.168], [0.0212, of - 0.14], [0.0185, of - 0.128], [0.0185, of - 0.124], [0.0175, of - 0.122], [0.0175, of - 0.11], [0.0188, of - 0.106], [0.0188, of - 0.095], [0.0172, of - 0.09], [r, of - 0.084], [r, of + 0.096], [0.0175, of + 0.1], [0.0222, of + 0.13], [0.0232, of + 0.135], [0.0232, of + 0.172], [0.0218, of + 0.176], [0.0001, of + 0.176]], sightY, 36));
    b.add('root', 'rubber', lathe([[0.0186, of - 0.172], [0.0212, of - 0.168], [0.0218, of - 0.15], [0.0218, of - 0.14], [0.0186, of - 0.14]], sightY, 36));
    ribs(b, 'root', 'black', 0.0185, sightY, of - 0.123, of - 0.111, 30, 0, 0.0018);
    b.add('root', 'black', box(0.004, 0.006, 0.004, 0.0185, sightY + 0.002, -(of - 0.117), 0.001)); // throw lever
    b.add('root', 'black', cross(rrect(-0.0178, sightY - 0.0165, 0.0178, sightY + 0.0175, 0.008), of - 0.022, of + 0.028, 0.0015));
    const tur = (rot, R2, h, cap) => { const g = [new THREE.CylinderGeometry(R2, R2, h, 24).translate(0, 0.0175 + h / 2, 0), new THREE.CylinderGeometry(R2 + 0.0007, R2 + 0.0007, 0.004, 24).translate(0, 0.0175 + h - 0.006, 0)];
      return g.map(q => q.rotateZ(rot).translate(0, sightY, oz)); };
    b.add('root', 'black', ...tur(0, 0.0115, 0.017), ...tur(-Math.PI / 2, 0.0095, 0.013), ...tur(Math.PI / 2, 0.0095, 0.011));
    b.add('root', 'steel', new THREE.CylinderGeometry(0.0105, 0.0105, 0.0006, 24).translate(0, sightY + 0.0348, oz));
    for (let i = 0; i < 24; i++) b.add('root', 'dark', box(0.0007, 0.006, 0.0012, 0, 0, 0, 0).translate(0, 0, 0.0116).rotateY(i * Math.PI / 12).translate(0, sightY + 0.0255, oz));
    for (const dz of [-0.062, 0.058]) {
      b.add('root', 'black', ring(r + 0.0012, 0.0024, sightY, -(oz + dz), 32, 8).rotateY(0), side([[-(oz + dz) - 0.009, rail + 0.002], [-(oz + dz) + 0.009, rail + 0.002], [-(oz + dz) + 0.008, sightY - 0.006], [-(oz + dz) - 0.008, sightY - 0.006]], 0.022, 0.0015));
      for (const s of [-1, 1]) b.add('root', 'steel', pin(0.0022, 0.004, s * 0.0185, sightY + 0.006, oz + dz, 8), pin(0.0022, 0.004, s * 0.0185, sightY - 0.006, oz + dz, 8));
      clamp(b, rail, -(oz + dz), 0.018, 0.028, 0.006);
    }
    dark(0.019, -0.172); dark(0.0175, 0.172, true);
  }
  return sightY;
}

// ---------- muzzle devices. B0 is the forward distance of the barrel's threaded end, y the bore, s a size factor.
export function buildMuzzle(b, mz, B0, y, s = 1, part = 'root') {
  const S = v => v * s;
  if (mz === 'supp') {
    b.add(part, 'black', lathe([[S(0.01), B0 - S(0.004)], [S(0.0165), B0 - S(0.002)], [S(0.0185), B0 + S(0.002)], [S(0.0185), B0 + S(0.03)], [S(0.0175), B0 + S(0.0315)], [S(0.0175), B0 + S(0.034)], [S(0.0193), B0 + S(0.0355)], [S(0.0193), B0 + S(0.158)], [S(0.0178), B0 + S(0.162)], [S(0.0062), B0 + S(0.162)], [S(0.0062), B0 + S(0.15)]], y, 32));
    for (let i = 0; i < 12; i++) b.add(part, 'black', box(S(0.0024), S(0.0016), S(0.022), 0, S(0.0187), 0, 0.0004).rotateZ(i * Math.PI / 6).translate(0, y, -(B0 + S(0.016))));
    return B0 + S(0.162);
  } else if (mz === 'comp') {
    const sh = shapeOf(rectPts(B0, -S(0.0115), B0 + S(0.062), S(0.0115))); for (let i = 0; i < 3; i++) sh.holes.push(slot(B0 + S(0.021) + i * S(0.0145), 0, S(0.0085), S(0.0145)));
    b.add(part, 'steel', side(sh, S(0.024), S(0.0025)).translate(0, y, 0)); b.add(part, 'dark', cyl(S(0.0045), 0.0006, 0, y, -(B0 + S(0.0622)), 14));
    return B0 + S(0.062);
  } else if (mz === 'flash') {
    b.add(part, 'steel', lathe([[S(0.0085), B0], [S(0.0108), B0 + S(0.001)], [S(0.0108), B0 + S(0.006)], [S(0.0098), B0 + S(0.0075)], [S(0.0098), B0 + S(0.0105)], [S(0.0112), B0 + S(0.0125)], [S(0.0112), B0 + S(0.0165)]], y));
    for (let i = 0; i < 6; i++) b.add(part, 'steel', box(S(0.0066), S(0.0036), S(0.031), 0, S(0.0092), 0, 0.0008).rotateZ(i * Math.PI / 3).translate(0, y, -(B0 + S(0.0305))));
    b.add(part, 'steel', lathe([[S(0.0066), B0 + S(0.044)], [S(0.0112), B0 + S(0.044)], [S(0.0112), B0 + S(0.0495)], [S(0.01), B0 + S(0.051)], [S(0.0066), B0 + S(0.051)], [S(0.0066), B0 + S(0.044)]], y));
    return B0 + S(0.051);
  }
  b.add(part, 'steel', lathe([[S(0.0098), B0], [S(0.0108), B0 + S(0.001)], [S(0.0108), B0 + S(0.013)], [S(0.0098), B0 + S(0.0145)], [S(0.0045), B0 + S(0.0145)]], y));
  return B0 + S(0.0145);
}

// ---------- under-barrel kit on a rail section whose bottom is at uy. f is the forward distance of the grip's centre.
// Returns where the left hand goes.
export function buildUnder(b, kind, f, uy, mountW = 0.018, part = 'root') {
  if (kind === 'none') return null;
  b.add(part, 'black', box(mountW, 0.006, 0.05, 0, uy - 0.0025, -f, 0.0015));
  if (kind === 'vgrip') {
    b.add(part, 'poly', lathe([[0.0001, 0], [0.0145, 0], [0.0165, 0.004], [0.0155, 0.02], [0.0135, 0.045], [0.0145, 0.066], [0.0175, 0.074]], 0, 20).rotateX(Math.PI / 2).scale(0.88, 1, 1.12).translate(0, uy - 0.079, -f));
    for (let i = 0; i < 6; i++) b.add(part, 'poly', new THREE.TorusGeometry(0.0143, 0.0011, 6, 20).rotateX(Math.PI / 2).scale(0.9, 1, 1.13).translate(0, uy - 0.027 - i * 0.0078, -f));
    return { ly: uy - 0.055, lz: -f };
  } else if (kind === 'agrip') {
    b.add(part, 'poly', side([[f - 0.045, uy - 0.004], [f - 0.04, uy - 0.03], [f - 0.03, uy - 0.034], [f + 0.045, uy - 0.009], [f + 0.05, uy - 0.004]], 0.026, 0.005, [], 2));
    return { ly: uy - 0.032, lz: -(f - 0.01) };
  } else if (kind === 'bipod') {
    b.add(part, 'black', box(0.034, 0.012, 0.022, 0, uy - 0.01, -f, 0.002));
    for (const s of [-1, 1]) { b.add(part, 'steel', cyl(0.0045, 0.1, s * 0.0125, uy - 0.0125, -f + 0.055, 12), cyl(0.0032, 0.05, s * 0.0125, uy - 0.0125, -f + 0.125, 12)); b.add(part, 'rubber', cyl(0.0055, 0.014, s * 0.0125, uy - 0.0125, -f + 0.152, 12)); }
    return null;
  }
  return null;
}
// a curved 5.56 magazine (as on the M4), in its own group, top at y 0.018 relative to the group
export function arMag(b, att, part = 'mag', mat = 'poly', bendK = 1.55, len0 = 0.152, half = 0.0305, wd = 0.0235) {
  const len = len0 * (att.mag === 'ext' ? 1.35 : 1), bend = y => { const t = Math.max(0, -y - 0.03); return t * t * bendK; }, N = 12, fr = [], bk = [];
  for (let i = 0; i <= N; i++) { const y = 0.018 - (len + 0.018) * i / N; fr.push([half + bend(y), y + bend(y) * 0.12]); bk.push([-half + bend(y), y - bend(y) * 0.28]); }
  b.add(part, mat, side([...fr, ...bk.reverse()], wd, 0.002));
  const slope = y => Math.atan(2 * bendK * Math.max(0, -y - 0.03));
  for (let y = -0.052; y > -len + 0.012; y -= 0.0125) b.add(part, mat, box(wd + 0.0027, 0.0048, half * 1.67, 0, 0, 0, 0.001).rotateX(slope(y) * 0.6).translate(0, y - bend(y) * 0.08, -bend(y)));
  { const y = -len, sl = slope(y) * 0.6; b.add(part, mat, box(wd + 0.005, 0.011, half * 2.3, 0, 0, 0, 0.0025).rotateX(sl).translate(0, y - bend(y) * 0.08 - 0.002, -bend(y)));
    if (att.mag === 'fast') b.add(part, 'tan', box(0.011, 0.026, 0.024, 0, -0.012, 0.012, 0.003).rotateX(sl).translate(0, y - bend(y) * 0.08 - 0.004, -bend(y))); }
  for (const [x, y] of [[0.0035, 0.0215], [-0.0035, 0.0165]]) { b.add(part, 'brass', cyl(0.0047, 0.034, x, y, 0.0085, 12), cyl(0.0032, 0.007, x, y, -0.0115, 12)); b.add(part, 'copper', cyl(0.0028, 0.013, x, y, -0.0205, 12, 0.0006)); }
}
// folding iron sights on the rail (front at fF, rear at fR), folded flat when an optic is fitted. H: sight height above the rail
export function foldIrons(b, H, irons, fF, fR, rail) {
  const up = (g, f) => { if (!irons) g.rotateX(-Math.PI / 2 + 0.05); return g.translate(0, rail + (irons ? 0 : 0.0055), -f); };
  if (fF !== null) {
    b.add('root', 'black', box(0.024, 0.008, 0.02, 0, rail + 0.0025, -fF, 0.0012));
    b.add('root', 'black', up(box(0.018, 0.0075, 0.006, 0, 0.0085, 0, 0.001), fF), up(box(0.0028, H - 0.008, 0.0028, 0, (H + 0.008) / 2, 0, 0.0003), fF));
    for (const s of [-1, 1]) b.add('root', 'black', up(box(0.0024, H - 0.003, 0.006, s * 0.0095, (H + 0.009) / 2, 0, 0.0007).rotateZ(-s * 0.05), fF));
  }
  b.add('root', 'black', box(0.025, 0.008, 0.02, 0, rail + 0.0025, -fR, 0.0012));
  b.add('root', 'black', up(box(0.014, 0.011, 0.005, 0, 0.0095, 0, 0.001), fR), up(new THREE.TorusGeometry(0.0062, 0.002, 10, 28).translate(0, H, 0), fR));
}
// a pistol grip like the M4's, its top at y -0.015 round f 0 (pass dx to shift it forward)
export function arGrip(b, mat, df = 0) {
  b.add('root', mat, side([[-0.026, -0.015], [-0.034, -0.026], [-0.0325, -0.036], [-0.054, -0.106], [-0.051, -0.113], [-0.017, -0.116], [-0.0125, -0.108], [-0.004, -0.083], [0.003, -0.075], [0.002, -0.062], [0.0095, -0.052], [0.009, -0.04], [0.02, -0.031], [0.0215, -0.017]].map(([f, y]) => [f + df, y]), 0.031, 0.0065, [], 3));
  for (let i = 0; i < 9; i++) b.add('root', mat, box(0.0322, 0.0016, 0.021 - Math.abs(i - 4) * 0.0012, 0, 0, 0, 0.0004).rotateX(-0.3).translate(0, -0.05 - i * 0.006, 0.0155 + i * 0.00185 - df));
}
// trigger guard and trigger, the guard's front at f1
export function trigGroup(b, f0, f1, y = -0.02, mat = 'black') {
  const d = f1 - f0;
  b.add('root', mat, side([[f0, y], [f0 + 0.004, y - 0.023], [f0 + 0.012, y - 0.031], [f1 - 0.008, y - 0.0315], [f1, y - 0.026], [f1, y]], 0.013, 0.0012, [P([[f0 + 0.0045, y - 0.002], [f0 + 0.0075, y - 0.021], [f0 + 0.014, y - 0.0278], [f1 - 0.0095, y - 0.0283], [f1 - 0.0033, y - 0.024], [f1 - 0.0033, y - 0.002]])]));
  const t = f0 + d * 0.4;
  b.add('root', 'steel', side([[t, y], [t - 0.0025, y - 0.01], [t + 0.0005, y - 0.0225], [t + 0.0035, y - 0.0225], [t + 0.0015, y - 0.011], [t + 0.0065, y]], 0.0065, 0.001));
}
