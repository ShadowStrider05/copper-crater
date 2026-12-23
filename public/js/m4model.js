// The detailed first-person M4A1. Same contract as makeGun() in gunmodel.js: barrel down -z, bore at y 0.02, rail top at
// y 0.052. Shapes are drawn as side outlines or cross-sections with bevelled edges, then merged to one mesh per material.
// The simple version other soldiers carry still comes from gunmodel.js (sizes shared through the weapon's `model` data).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// ---------- materials, made the first time an M4 is built
let MT = null;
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
function materials() {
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
  const m = (color, roughness, metalness, bump, k = 1) => new THREE.MeshStandardMaterial({ color, roughness, metalness, envMap: env, envMapIntensity: k, bumpMap: fine, bumpScale: bump, roughnessMap: rough, vertexColors: true });
  MT = {
    black: m(0x34373a, 0.56, 0.6, 0.25, 0.8), rail: m(0x2c2e31, 0.62, 0.5, 0.25, 0.75), steel: m(0x55595d, 0.36, 0.9, 0.12, 0.9), bright: m(0xa9adb0, 0.26, 1, 0.08),
    poly: m(0x2b2d2f, 0.82, 0, 0.7, 0.6), rubber: m(0x1a1b1c, 0.95, 0, 0.9, 0.4), dark: m(0x0b0c0d, 0.9, 0, 0, 0.2), brass: m(0xd0a24a, 0.3, 1, 0.05), copper: m(0xb8683c, 0.35, 1, 0.05),
    tan: m(0xa68e66, 0.78, 0, 0.7, 0.6), olive: m(0x646b48, 0.78, 0, 0.7, 0.6),
    glass: new THREE.MeshStandardMaterial({ color: 0x4d7fa0, roughness: 0.04, metalness: 0.6, envMap: env, transparent: true, opacity: 0.07, depthWrite: false }),
    red: new THREE.MeshBasicMaterial({ color: 0xff2418 }),
  };
  // roll-marks on the left of the magazine well
  const mark = canvasTex(256, 128, (x, w) => { x.fillStyle = '#fff'; x.textAlign = 'center'; x.font = '700 32px sans-serif'; x.fillText('COPPER CRATER', w / 2, 38, 240); x.font = '600 23px sans-serif'; x.fillText('M4A1 CARBINE', w / 2, 72); x.fillText('CAL 5.56 MM', w / 2, 102); });
  MT.mark = new THREE.MeshStandardMaterial({ color: 0xa8aaa8, map: mark, transparent: true, opacity: 0.6, roughness: 0.7, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  return MT;
}

// ---------- geometry. Outlines use f = distance forward (-z) and y.
const shapeOf = pts => new THREE.Shape(pts.map(p => new THREE.Vector2(p[0], p[1])));
const rectPts = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
function slot(x, y, l, h) { const p = new THREE.Path(), r = h / 2; p.absarc(x - l / 2 + r, y, r, Math.PI / 2, Math.PI * 1.5); p.absarc(x + l / 2 - r, y, r, -Math.PI / 2, Math.PI / 2); p.closePath(); return p; }
// extrude along local z, centred, `w` thick overall, with the bevel inside the outline; bevel faces are marked as worn edges
function extr(shape, w, bev, seg = 1) {
  const g = new THREE.ExtrudeGeometry(shape, { depth: w - bev * 2, bevelEnabled: bev > 0, bevelThickness: bev, bevelSize: bev, bevelOffset: -bev, bevelSegments: seg, curveSegments: 5 });
  g.translate(0, 0, bev - w / 2);
  const n = g.attributes.normal, e = new Float32Array(n.count);
  for (let i = 0; i < n.count; i++) { const a = Math.abs(n.getZ(i)); e[i] = a > 0.12 && a < 0.96 ? 1 : 0; }
  g.setAttribute('edge', new THREE.BufferAttribute(e, 1));
  return g;
}
const side = (pts, w, bev = 0.0015, holes = [], seg = 1) => { const s = Array.isArray(pts) ? shapeOf(pts) : pts; s.holes.push(...holes); return extr(s, w, bev, seg).rotateY(Math.PI / 2); };
const cross = (pts, f0, f1, bev = 0.001) => extr(shapeOf(pts), f1 - f0, bev).translate(0, 0, -(f0 + f1) / 2);
const box = (w, h, d, x, y, z, bev = 0.0012) => extr(shapeOf(rectPts(-w / 2, -h / 2, w / 2, h / 2)), d, bev).translate(x, y, z);
const cyl = (r, l, x, y, z, s = 20, r2 = r) => new THREE.CylinderGeometry(r2, r, l, s).rotateX(-Math.PI / 2).translate(x, y, z); // r at the back, r2 at the front
const pin = (r, l, x, y, z, s = 14) => new THREE.CylinderGeometry(r, r, l, s).rotateZ(Math.PI / 2).translate(x, y, z);
// turned part along the bore: [radius, f] pairs, back to front
const lathe = (pts, y, s = 24) => new THREE.LatheGeometry(pts.map(p => new THREE.Vector2(p[0], p[1])), s).rotateX(-Math.PI / 2).translate(0, y, 0);

class Build {
  constructor() { this.bins = new Map(); }
  add(part, mat, ...geos) {
    for (const g0 of geos) {
      const g = g0.index ? g0.toNonIndexed() : g0, p = g.attributes.position, n = g.attributes.normal, e = g.attributes.edge;
      const uv = new Float32Array(p.count * 2), col = new Float32Array(p.count * 3), T = 1 / 0.05;
      const wear = mat === 'black' || mat === 'steel' ? 1.9 : mat === 'rail' ? 1.7 : mat === 'tan' || mat === 'olive' ? 1.14 : 1.3;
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
  into(groups) { for (const [k, geos] of this.bins) { const [part, mat] = k.split('|'); groups[part].add(new THREE.Mesh(mergeGeometries(geos), MT[mat])); } }
}

const BORE = 0.02, RAIL = 0.052;
export function makeM4(w, att, OPTICS, addOptic) {
  const M = materials(), md = w.def.model, b = new Build(), root = new THREE.Group(), parts = {};
  const F = M[md.col] ? md.col : 'poly';
  const rz = 0.04, recvF = md.recv - rz, guardF = recvF + md.guard, barrelF = guardF + md.barrel; // forward distances of the receiver, handguard and barrel ends
  const magF = 0.12;
  const bolt = parts.bolt = new THREE.Group(), mag = parts.mag = new THREE.Group();
  mag.position.set(0, -0.03, -magF); root.add(bolt, mag);

  // upper receiver, with the ejection port on the right
  b.add('root', 'black', cross([[-0.02, 0.001], [0.02, 0.001], [0.021, 0.006], [0.021, 0.03], [0.0125, 0.045], [-0.0125, 0.045], [-0.021, 0.03], [-0.021, 0.006]], -rz, recvF, 0.0016));
  b.add('root', 'dark', box(0.002, 0.0165, 0.06, 0.0205, 0.0225, -0.075, 0));
  b.add('root', 'black', side(rectPts(0.043, 0.0325, 0.107, 0.035), 0.004, 0.0006).translate(0.0205, 0, 0), side(rectPts(0.043, 0.0098, 0.107, 0.0125), 0.005, 0.0006).translate(0.0205, 0, 0));
  b.add('bolt', 'bright', box(0.003, 0.0125, 0.05, 0.0211, 0.0225, -0.074, 0.0008)); // bolt carrier
  b.add('bolt', 'dark', box(0.0034, 0.0015, 0.02, 0.0211, 0.0255, -0.066, 0), box(0.0034, 0.0015, 0.02, 0.0211, 0.0195, -0.066, 0));
  b.add('root', 'black', box(0.0018, 0.017, 0.058, 0, 0, 0, 0.0005).rotateZ(-0.35).translate(0.0245, 0.0025, -0.075));                       // dust cover, hanging open
  b.add('root', 'steel', new THREE.CylinderGeometry(0.0011, 0.0011, 0.064, 8).rotateX(Math.PI / 2).translate(0.0232, 0.0108, -0.075));
  b.add('root', 'black', side([[0.012, 0.012], [0.04, 0.01], [0.04, 0.034], [0.03, 0.034]], 0.012, 0.003).translate(0.021, 0, 0));            // brass deflector
  b.add('root', 'black', cyl(0.0068, 0.03, 0, 0, 0, 16).rotateY(-0.42).translate(0.0225, 0.027, -0.004));                                      // forward assist
  b.add('root', 'steel', cyl(0.0052, 0.008, 0, 0, 0, 16).rotateY(-0.42).translate(0.0305, 0.027, 0.0135));
  // lower receiver, flared magazine well, trigger guard
  b.add('root', 'black',
    side([[-rz, 0.0005], [-rz, -0.008], [-0.03, -0.021], [0.082, -0.024], [0.09, -0.008], [0.168, -0.006], [0.168, 0.0005]], 0.036, 0.0022),
    side([[0.0835, 0], [0.0865, -0.05], [0.0845, -0.055], [0.1575, -0.059], [0.1565, -0.05], [0.1565, 0]], 0.035, 0.0028),
    side([[0.0825, -0.05], [0.0825, -0.0565], [0.1595, -0.0605], [0.1595, -0.0535]], 0.0375, 0.0018));
  const tg = shapeOf([[0.022, -0.02], [0.026, -0.043], [0.034, -0.051], [0.077, -0.0515], [0.0855, -0.046], [0.0855, -0.02]]);
  b.add('root', 'black', side(tg, 0.013, 0.0012, [new THREE.Path([[0.0265, -0.022], [0.0295, -0.041], [0.036, -0.0478], [0.076, -0.0483], [0.0822, -0.044], [0.0822, -0.022]].map(p => new THREE.Vector2(...p)))]));
  b.add('root', 'steel', side([[0.047, -0.02], [0.0445, -0.03], [0.0475, -0.0425], [0.0505, -0.0425], [0.0485, -0.031], [0.0535, -0.02]], 0.0065, 0.001)); // trigger
  // pins and controls
  for (const [f, y, r] of [[-0.03, -0.006, 0.0035], [0.16, -0.0015, 0.0035], [0.034, -0.01, 0.0021], [0.056, -0.0105, 0.0021]]) b.add('root', 'steel', pin(r, 0.0385, 0, y, -f));
  b.add('root', 'steel', pin(0.0052, 0.004, 0.0188, -0.013, -0.0885), pin(0.0046, 0.003, -0.0188, -0.0095, -0.005));                          // mag release, selector hub
  b.add('root', 'black', side(rectPts(0.081, -0.0215, 0.0835, -0.004), 0.006, 0.0008).translate(0.0185, 0, 0), side(rectPts(0.0835, -0.0225, 0.096, -0.0205), 0.006, 0.0006).translate(0.0185, 0, 0));
  b.add('root', 'steel', side([[0.002, -0.0125], [0.024, -0.0105], [0.025, -0.0075], [0.002, -0.0065]], 0.004, 0.0008).translate(-0.0212, 0, 0)); // selector lever
  b.add('root', 'steel', side([[0.077, 0.002], [0.088, 0.002], [0.0885, -0.008], [0.0855, -0.022], [0.0795, -0.022], [0.0785, -0.008]], 0.0045, 0.001).translate(-0.0195, 0, 0)); // bolt catch
  // charging handle
  b.add('root', 'black', box(0.014, 0.007, 0.03, 0, 0.0405, rz + 0.004), box(0.048, 0.0075, 0.0115, 0, 0.0405, rz + 0.0105, 0.0018), box(0.012, 0.0062, 0.017, -0.023, 0.0405, rz + 0.004, 0.0015));
  // roll-marks (left side)
  const mk = new THREE.Mesh(new THREE.PlaneGeometry(0.052, 0.026), M.mark); mk.rotation.y = -Math.PI / 2; mk.position.set(-0.01765, -0.031, -0.1215); root.add(mk);

  // top rail: a low base and separate cross-slotted teeth
  b.add('root', 'rail', cross([[-0.0078, 0.043], [0.0078, 0.043], [0.0078, 0.0485], [-0.0078, 0.0485]], -rz, guardF, 0.0004));
  for (let f = -rz + 0.0004; f < guardF - 0.005; f += 0.01) b.add('root', 'rail', cross([[-0.0078, 0.0465], [0.0078, 0.0465], [0.0106, 0.0494], [0.0084, RAIL], [-0.0084, RAIL], [-0.0106, 0.0494]], f, f + 0.0052, 0.0004));

  // free-floating octagonal handguard: eight flat panels with real slots, so the barrel shows through
  const ap = 0.0235, cy = 0.0205, pw = 2 * ap * Math.tan(Math.PI / 8), L = guardF - recvF;
  for (let k = 0; k < 8; k++) {
    if (k === 2) continue; // the rail sits here
    const s = shapeOf(rectPts(recvF + 0.001, -pw / 2, guardF, pw / 2));
    if (k % 2 === 0 || k === 1 || k === 3) for (let f = recvF + 0.04; f < guardF - 0.022; f += 0.043) s.holes.push(slot(f, 0, 0.032, 0.0072));
    b.add('root', F, extr(s, 0.003, 0.0007).rotateY(Math.PI / 2).translate(ap - 0.0015, 0, 0).rotateZ(k * Math.PI / 4).translate(0, cy, 0));
  }
  b.add('root', F, box(0.017, 0.006, L - 0.001, 0, 0.0425, -(recvF + guardF) / 2, 0.0006));
  b.add('root', 'black', lathe([[0.0195, recvF - 0.002], [0.0205, recvF], [0.0205, recvF + 0.022], [0.017, recvF + 0.024]], cy));               // barrel nut
  for (const s of [-1, 1]) for (const f of [0.009, 0.02]) b.add('root', 'steel', pin(0.0024, 0.0016, s * (ap + 0.0004), cy, -(recvF + f), 6));      // clamp screws

  // barrel, gas block and tube
  b.add('root', 'steel', lathe([[0.0125, recvF], [0.0125, recvF + 0.06], [0.0088, recvF + 0.068], [0.0088, guardF - 0.07], [0.0095, guardF - 0.068], [0.0095, barrelF - 0.002], [0.0078, barrelF], [0.004, barrelF]], BORE));
  b.add('root', 'black', box(0.02, 0.027, 0.03, 0, BORE + 0.003, -(guardF - 0.085), 0.002));
  b.add('root', 'steel', cyl(0.0024, L - 0.09, 0, BORE + 0.0135, -(recvF + (L - 0.09) / 2), 8));
  // muzzle devices
  let muzzleF = barrelF; const mz = att.muzzle, B0 = barrelF - 0.012;
  if (mz === 'supp') {
    b.add('root', 'black', lathe([[0.01, B0 - 0.004], [0.0165, B0 - 0.002], [0.0185, B0 + 0.002], [0.0185, B0 + 0.03], [0.0175, B0 + 0.0315], [0.0175, B0 + 0.034], [0.0193, B0 + 0.0355], [0.0193, B0 + 0.158], [0.0178, B0 + 0.162], [0.0062, B0 + 0.162], [0.0062, B0 + 0.15]], BORE, 32));
    for (let i = 0; i < 12; i++) b.add('root', 'black', box(0.0024, 0.0016, 0.022, 0, 0.0187, 0, 0.0004).rotateZ(i * Math.PI / 6).translate(0, BORE, -(B0 + 0.016)));
    muzzleF = B0 + 0.162;
  } else if (mz === 'comp') {
    const s = shapeOf(rectPts(B0, -0.0115, B0 + 0.062, 0.0115)); for (let i = 0; i < 3; i++) s.holes.push(slot(B0 + 0.021 + i * 0.0145, 0, 0.0085, 0.0145));
    b.add('root', 'steel', side(s, 0.024, 0.0025).translate(0, BORE, 0)); b.add('root', 'dark', cyl(0.0045, 0.0006, 0, BORE, -(B0 + 0.0622), 14)); muzzleF = B0 + 0.062;
  } else if (mz === 'flash') {
    b.add('root', 'steel', lathe([[0.0085, B0], [0.0108, B0 + 0.001], [0.0108, B0 + 0.006], [0.0098, B0 + 0.0075], [0.0098, B0 + 0.0105], [0.0112, B0 + 0.0125], [0.0112, B0 + 0.0165]], BORE));
    for (let i = 0; i < 6; i++) b.add('root', 'steel', box(0.0066, 0.0036, 0.031, 0, 0.0092, 0, 0.0008).rotateZ(i * Math.PI / 3).translate(0, BORE, -(B0 + 0.0305))); // cage bars, open between
    b.add('root', 'steel', lathe([[0.0066, B0 + 0.044], [0.0112, B0 + 0.044], [0.0112, B0 + 0.0495], [0.01, B0 + 0.051], [0.0066, B0 + 0.051], [0.0066, B0 + 0.044]], BORE)); muzzleF = B0 + 0.051;
  } else { b.add('root', 'steel', lathe([[0.0098, B0], [0.0108, B0 + 0.001], [0.0108, B0 + 0.013], [0.0098, B0 + 0.0145], [0.0045, B0 + 0.0145]], BORE)); muzzleF = B0 + 0.0145; }

  // stock: buffer tube, castle nut, and a collapsible stock with a cut-out
  const ty = 0.0175;
  b.add('root', 'black', cyl(0.0145, 0.16, 0, ty, rz + 0.08, 24), box(0.033, 0.041, 0.0045, 0, ty - 0.004, rz + 0.0025, 0.001));
  b.add('root', 'steel', cyl(0.0178, 0.0085, 0, ty, rz + 0.0095, 12));
  const st = shapeOf([[-0.108, 0.036], [-0.105, 0.03], [-0.105, 0.001], [-0.112, -0.006], [-0.15, -0.012], [-0.2, -0.045], [-0.243, -0.09], [-0.262, -0.093], [-0.268, 0.036]]);
  b.add('root', F, side(st, 0.036, 0.0055, [new THREE.Path([[-0.178, -0.014], [-0.212, -0.041], [-0.243, -0.072], [-0.248, -0.014]].map(p => new THREE.Vector2(...p)))], 3));
  b.add('root', F, side([[-0.118, -0.004], [-0.118, -0.0125], [-0.128, -0.019], [-0.163, -0.022], [-0.166, -0.012]], 0.014, 0.0025));                 // adjustment lever
  for (let i = 0; i < 4; i++) b.add('root', F, box(0.0378, 0.0022, 0.05, 0, 0.004 + i * 0.0065, 0.15, 0.0006));
  b.add('root', 'rubber', side([[-0.266, 0.037], [-0.262, -0.094], [-0.271, -0.095], [-0.277, -0.03], [-0.278, 0.033], [-0.275, 0.037]], 0.038, 0.0035, [], 2));
  for (const s of [-1, 1]) b.add('root', 'steel', pin(0.0055, 0.0012, s * 0.0183, -0.0035, 0.257));                                              // sling sockets

  // pistol grip with moulded finger grooves and side texture
  b.add('root', F, side([[-0.026, -0.015], [-0.034, -0.026], [-0.0325, -0.036], [-0.054, -0.106], [-0.051, -0.113], [-0.017, -0.116], [-0.0125, -0.108], [-0.004, -0.083], [0.003, -0.075], [0.002, -0.062], [0.0095, -0.052], [0.009, -0.04], [0.02, -0.031], [0.0215, -0.017]], 0.031, 0.0065, [], 3));
  for (let i = 0; i < 9; i++) b.add('root', F, box(0.0322, 0.0016, 0.021 - Math.abs(i - 4) * 0.0012, 0, 0, 0, 0.0004).rotateX(-0.3).translate(0, -0.05 - i * 0.006, 0.0155 + i * 0.00185));

  // magazine: a smooth curve, ribs, floor plate, and rounds you can see during a reload
  const len = 0.152 * (att.mag === 'ext' ? 1.35 : 1), bend = y => { const t = Math.max(0, -y - 0.03); return t * t * 1.55; }, N = 12, fr = [], bk = [];
  for (let i = 0; i <= N; i++) { const y = 0.018 - (len + 0.018) * i / N; fr.push([0.0305 + bend(y), y + bend(y) * 0.12]); bk.push([-0.0305 + bend(y), y - bend(y) * 0.28]); }
  b.add('mag', 'poly', side([...fr, ...bk.reverse()], 0.0235, 0.002));
  const slope = y => Math.atan(2 * 1.55 * Math.max(0, -y - 0.03));
  for (let y = -0.052; y > -len + 0.012; y -= 0.0125) b.add('mag', 'poly', box(0.0262, 0.0048, 0.051, 0, 0, 0, 0.001).rotateX(slope(y) * 0.6).translate(0, y - bend(y) * 0.08, -bend(y)));
  { const y = -len, sl = slope(y) * 0.6; b.add('mag', 'poly', box(0.0285, 0.011, 0.07, 0, 0, 0, 0.0025).rotateX(sl).translate(0, y - bend(y) * 0.08 - 0.002, -bend(y)));
    if (att.mag === 'fast') b.add('mag', 'tan', box(0.011, 0.026, 0.024, 0, -0.012, 0.012, 0.003).rotateX(sl).translate(0, y - bend(y) * 0.08 - 0.004, -bend(y))); } // pull loop
  for (const [x, y] of [[0.0035, 0.0215], [-0.0035, 0.0165]]) { b.add('mag', 'brass', cyl(0.0047, 0.034, x, y, 0.0085, 12), cyl(0.0032, 0.007, x, y, -0.0115, 12)); b.add('mag', 'copper', cyl(0.0028, 0.013, x, y, -0.0205, 12, 0.0006)); }

  // grips and bipod under the handguard
  let lz = -(recvF + L * 0.55), ly = -0.022; const uy = cy - ap;
  const mount = f => { b.add('root', 'black', box(0.018, 0.006, 0.05, 0, uy - 0.0025, -f, 0.0015)); };
  if (att.under === 'vgrip') {
    const f = recvF + L * 0.55; mount(f); ly = -0.058;
    b.add('root', 'poly', lathe([[0.0001, 0], [0.0145, 0], [0.0165, 0.004], [0.0155, 0.02], [0.0135, 0.045], [0.0145, 0.066], [0.0175, 0.074]], 0, 20).rotateX(Math.PI / 2).scale(0.88, 1, 1.12).translate(0, uy - 0.079, -f));
    for (let i = 0; i < 6; i++) b.add('root', 'poly', new THREE.TorusGeometry(0.0143, 0.0011, 6, 20).rotateX(Math.PI / 2).scale(0.9, 1, 1.13).translate(0, uy - 0.027 - i * 0.0078, -f));
  } else if (att.under === 'agrip') {
    const f = recvF + L * 0.45; mount(f); ly = -0.035; lz = -(recvF + L * 0.4);
    b.add('root', 'poly', side([[f - 0.045, uy - 0.004], [f - 0.04, uy - 0.03], [f - 0.03, uy - 0.034], [f + 0.045, uy - 0.009], [f + 0.05, uy - 0.004]], 0.026, 0.005, [], 2));
  } else if (att.under === 'bipod') {
    const f = recvF + L * 0.85; mount(f); b.add('root', 'black', box(0.034, 0.012, 0.022, 0, uy - 0.01, -f, 0.002));
    for (const s of [-1, 1]) { b.add('root', 'steel', cyl(0.0045, 0.1, s * 0.0125, uy - 0.0125, -f + 0.055, 12), cyl(0.0032, 0.05, s * 0.0125, uy - 0.0125, -f + 0.125, 12)); b.add('root', 'rubber', cyl(0.0055, 0.014, s * 0.0125, uy - 0.0125, -f + 0.152, 12)); }
  }

  // iron sights, folded flat under an optic
  const irons = att.optic === 'iron', H = OPTICS.iron.sightY, up = (g, f) => { if (!irons) g.rotateX(-Math.PI / 2 + 0.05); // folds forward, out of the aiming view
    return g.translate(0, RAIL + (irons ? 0 : 0.0055), -f); };
  const fF = guardF - 0.03, fR = -rz + 0.015;
  b.add('root', 'black', box(0.024, 0.008, 0.02, 0, RAIL + 0.0025, -fF, 0.0012), box(0.025, 0.008, 0.02, 0, RAIL + 0.0025, -fR, 0.0012));
  b.add('root', 'black', up(box(0.018, 0.0075, 0.006, 0, 0.0085, 0, 0.001), fF), up(box(0.0028, H - 0.008, 0.0028, 0, (H + 0.008) / 2, 0, 0.0003), fF));
  for (const s of [-1, 1]) b.add('root', 'black', up(box(0.0024, H - 0.003, 0.006, s * 0.0095, (H + 0.009) / 2, 0, 0.0007).rotateZ(-s * 0.05), fF));
  b.add('root', 'black', up(box(0.014, 0.011, 0.005, 0, 0.0095, 0, 0.001), fR), up(new THREE.TorusGeometry(0.0062, 0.002, 10, 28).translate(0, H, 0), fR));

  // optic
  const o = OPTICS[att.optic], oz = rz - md.recv * 0.55, sightY = RAIL + o.sightY;
  if (att.optic === 'dot') {
    const of = -oz, ri = 0.0163, ro = 0.0186;
    b.add('root', 'black', lathe([[ri, of - 0.022], [ro, of - 0.022], [ro + 0.0008, of - 0.02], [ro + 0.0008, of - 0.014], [ro - 0.0004, of - 0.0125], [ro - 0.0004, of + 0.013], [ro + 0.0012, of + 0.015], [ro + 0.0012, of + 0.024], [ro, of + 0.026], [ri, of + 0.026]], sightY, 40));
    b.add('root', 'dark', lathe([[ri, of + 0.026], [ri, of - 0.022]], sightY, 40));
    b.add('root', 'black', box(0.02, 0.0115, 0.034, 0, RAIL + 0.0065, oz, 0.0016), box(0.029, 0.0075, 0.04, 0, RAIL + 0.0015, oz, 0.0018));
    b.add('root', 'black', pin(0.0072, 0.0105, ro + 0.004, sightY, oz, 20), new THREE.CylinderGeometry(0.0062, 0.0066, 0.008, 20).translate(0, sightY + ro + 0.003, oz));
    b.add('root', 'steel', pin(0.0046, 0.0008, ro + 0.0096, sightY, oz, 16), pin(0.0042, 0.006, 0.0165, RAIL + 0.0015, oz, 6));
    b.add('root', 'dark', box(0.0008, 0.0009, 0.0075, ro + 0.0101, sightY, oz, 0));
    for (const dz of [-0.019, 0.015]) { const ln = new THREE.Mesh(new THREE.CircleGeometry(ri, 32), M.glass); ln.position.set(0, sightY, oz + dz); ln.renderOrder = 3; root.add(ln); }
    const d = new THREE.Mesh(new THREE.SphereGeometry(0.00055, 10, 8), M.red); d.position.set(0, sightY, oz - 0.017); root.add(d); parts.reticle = d;
  } else addOptic(root, att.optic, RAIL, oz, false, parts, plain());

  b.into({ root, bolt, mag });
  return { root, sightY: irons ? RAIL + H : sightY, sightZ: irons ? -fR : oz, muzzleZ: -muzzleF, muzzleY: BORE, eject: new THREE.Vector3(0.024, 0.024, -0.075), parts,
    hands: { l: new THREE.Vector3(0, ly, lz), r: new THREE.Vector3(0, -0.07, 0.005) } };
}
// the same finish for the shared optics, which have no vertex colours or matching UVs
let PL = null;
function plain() { if (!PL) { PL = MT.black.clone(); PL.vertexColors = false; PL.bumpMap = PL.roughnessMap = null; } return PL; }
