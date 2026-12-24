// The squad in a line: the "before and after" photo at the end of a match, and the soldiers waiting in the
// pre-match lobby. Both use the game's own soldier model.
//
// After a match every soldier is still in the picture, but each one carries what the match did to them: the host
// adds up the damage each body part took over the match and the limbs that were blown off (actors.js wear), and the
// photo turns that into blood, bandages, a missing arm or leg, crutches or a wheelchair.
import * as THREE from 'three';
import { makeSoldier, forgetSoldier, fixArms } from './soldiermodel.js';
import { makeGun } from './gunmodel.js';
import { build, WEAPONS, TEAMS } from './data.js';

const V3 = THREE.Vector3;
const std = (color, roughness = 0.9, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness: 0, ...extra });
const MAT = {
  band: std(0xe9e3d2), bandOld: std(0xc9b996), bandRed: std(0x8a2a1c, 0.75), blood: std(0x4b0705, 0.45), bloodDry: std(0x3a0c08, 0.8),
  patch: std(0x14110e, 0.6), frame: std(0x8d9196, 0.35, { metalness: 0.6 }), tire: std(0x161616, 0.9), seat: std(0x2e2c28, 0.8),
  wood: std(0x6e4b2d, 0.8), rubber: std(0x222222), cig: std(0xf3f0e8, 0.7), filter: std(0xc58b4a, 0.7), ground: std(0x5c5346, 1),
  sand: std(0x8a7a5c, 1), plank: std(0x4f3a26, 0.95), lighter: std(0x9aa0a6, 0.3, { metalness: 0.8 }),
  ember: new THREE.MeshBasicMaterial({ color: 0xff6a20 }), flame: new THREE.MeshBasicMaterial({ color: 0xffc060, transparent: true, opacity: 0.85 }),
  smoke: new THREE.MeshBasicMaterial({ color: 0xd8d4cc, transparent: true, opacity: 0.35, depthWrite: false }),
};
const G = {};
const cyl = (r, h, s = 14, open = false) => G[`c${r}|${h}|${s}|${open}`] ||= new THREE.CylinderGeometry(r, r, h, s, 1, open);
const sph = r => G['s' + r] ||= new THREE.SphereGeometry(r, 10, 8);
const box = (x, y, z) => G[`b${x}|${y}|${z}`] ||= new THREE.BoxGeometry(x, y, z);
const tor = (r, t) => G[`t${r}|${t}`] ||= new THREE.TorusGeometry(r, t, 8, 24);
const mesh = (geo, mat, parent, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; parent?.add(m); return m; };
const rnd = seed => { let s = (seed * 2654435761) >>> 0 || 1; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// how big each part is on the model, roughly (radius of the cloth around the bone, segment length from the rig)
const LIMB = { thigh: 0.088, shin: 0.064, upper: 0.058, fore: 0.05 };

// ---------------------------------------------------------------- one soldier
// m: { team, skin, gun (weapon id), att, name, wear }
function makeMan(m, i) {
  const b = makeSoldier(m.team === 'B' ? 'B' : 'A', m.skin | 0);
  const man = { b, m, i, extras: new THREE.Group(), r: rnd(i * 977 + (m.name || '').length * 13 + 5), wear: null, pose: 'stand', idle: { t: 0, look: 0, lookT: 0, act: null, actT: 2 + i * 1.7 } };
  b.root.add(man.extras);
  let gid = m.gun && WEAPONS[m.gun] && !WEAPONS[m.gun].launcher && !WEAPONS[m.gun].pistol ? m.gun : (m.team === 'B' ? 'kr74' : 'k7');
  try { const w = build(gid, m.att || {}); man.gun = makeGun(w, w.att, true); b.gunMount.add(man.gun.root); } catch { man.gun = null; }
  b.root.traverse(o => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; } });
  return man;
}
function dropMan(man) { forgetSoldier(man.b); man.b.root.parent?.remove(man.b.root); }

// standing easy, rifle held low across the body
function poseStand(man, t = 0, slump = 0) {
  const b = man.b, sw = Math.sin(t * 0.5 + man.i) * 0.02;
  b.root.rotation.set(0, 0, 0);
  b.hips.position.y = (b.hipY || 0.95) - slump * 0.02; b.hips.rotation.set(0, 0, sw);
  b.torso.rotation.set(0.05 + slump * 0.16 + Math.sin(t * 1.6 + man.i) * 0.012, 0, -sw);
  b.head.rotation.set(slump * 0.22, 0, 0);
  b.legs.forEach((l, k) => { const s = k ? 1 : -1; l.thigh.rotation.set(0, 0, s * 0.07); l.knee.rotation.set(-0.04, 0, 0); });
  b.arms[0].sh.rotation.set(0.75, -0.35, 0.15); b.arms[0].el.rotation.set(0.75, 0, 0);
  b.arms[1].sh.rotation.set(0.45, 0.25, -0.12); b.arms[1].el.rotation.set(0.95, 0, 0);
  b.gunMount.rotation.set(-0.95, 0.5, 0.15); b.gunMount.visible = !!man.gun && !man.slung;
}
// arms hanging (rifle slung on the back)
function armsDown(b, k = [0, 1]) { for (const i of k) { const s = i ? 1 : -1; b.arms[i].sh.rotation.set(0.05, 0, s * 0.12); b.arms[i].el.rotation.set(0.15, 0, 0); } }
function sling(man) {
  if (man.slung || !man.gun) return; man.slung = true;
  const g = man.gun.root; g.parent?.remove(g); man.b.torso.add(g);
  g.position.set(0.02, 0.33, 0.16); g.rotation.set(0, Math.PI, 1.05);
}
// sitting in a wheelchair
function poseSeated(man) {
  const b = man.b;
  b.hips.position.y = 0.56; b.hips.rotation.set(0, 0, 0);
  b.torso.rotation.set(0.12, 0, 0); b.head.rotation.set(0.12, 0, 0);
  b.legs.forEach(l => { l.thigh.rotation.set(1.5, 0, 0); l.knee.rotation.set(-1.45, 0, 0); });
  b.arms.forEach((a, k) => { const s = k ? 1 : -1; a.sh.rotation.set(0.55, 0, s * 0.05); a.el.rotation.set(1.0, 0, 0); });
  b.gunMount.visible = false;
}

// ---------------------------------------------------------------- what the match did to them
// wear: { d: { head, chest, belly, armL, armR, legL, legR } damage taken by each part over the match (1 = enough to
// wreck that part once), lost: { legL, shinL, legR, shinR, armL, armR, head }, deaths }
function wrapOn(parent, y, r, h, mat, tilt = 0) { const w = mesh(cyl(r, h, 16), mat, parent, 0, y, 0); w.rotation.z = tilt; return w; }
function stain(parent, y, r, rand, big = 1) {
  const a = rand() * Math.PI * 2, s = (0.045 + rand() * 0.05) * big;
  const m = mesh(sph(1), rand() < 0.6 ? MAT.blood : MAT.bloodDry, parent, Math.sin(a) * r, y + (rand() - 0.5) * 0.08, Math.cos(a) * r);
  m.scale.set(s, s * (0.8 + rand() * 0.9), s * 0.25); m.rotation.set(0, a, (rand() - 0.5) * 1.2); m.castShadow = false;
  return m;
}
function limbDressing(seg, len, r, v, rand, bloody) {
  // a part with damage: stains first, then bandages that get bloodier
  const n = Math.min(5, Math.floor(v * 2.2));
  for (let k = 0; k < n; k++) stain(seg, -len * (0.2 + rand() * 0.6), r * 1.02, rand, 0.8 + v * 0.25);
  if (v >= 0.7) { const y = -len * (0.35 + rand() * 0.3); wrapOn(seg, y, r * 1.14, 0.1 + rand() * 0.05, MAT.band); if (bloody || v >= 1.6) { const sp = stain(seg, y, r * 1.16, rand, 1.3); sp.material = MAT.bandRed; } }
  if (v >= 2) wrapOn(seg, -len * (0.68 + rand() * 0.15), r * 1.15, 0.08, MAT.bandOld);
}
function stump(parent, y, r, x = 0) {
  // where a limb came off: a bloody dressing round the end
  const s = mesh(sph(r * 1.15), MAT.band, parent, x, y, 0); s.scale.set(1, 0.7, 1);
  const c = mesh(sph(r * 0.7), MAT.bandRed, parent, x, y - r * 0.55, 0); c.scale.set(1, 0.45, 1);
}
function applyWear(man, w) {
  if (!w) return;
  const b = man.b, d = w.d || {}, lost = w.lost || {}, deaths = w.deaths | 0, rand = man.r;
  const kneeY = b.legs[0].knee.position.y || -0.44, elY = b.arms[0].el.position.y || -0.3;
  const legLost = [0, 1].map(k => lost[k ? 'legR' : 'legL'] ? 2 : lost[k ? 'shinR' : 'shinL'] ? 1 : 0);
  const nLegs = legLost.filter(Boolean).length, armLost = [!!lost.armL, !!lost.armR];
  const legHurt = (d.legL || 0) + (d.legR || 0);
  // how they stand: a wheelchair for both legs gone, or one gone and many deaths; crutches otherwise
  man.chair = nLegs >= 2 || (nLegs === 1 && deaths >= 4);
  man.crutch = !man.chair && (nLegs === 1 || legHurt >= 5);
  man.slump = clamp(deaths / 8 + (d.chest || 0) / 6 + (d.belly || 0) / 6, 0, 1);
  // the uniform gets darker and dirtier with every death
  const grime = clamp(deaths * 0.05 + (d.chest || 0) * 0.03, 0, 0.42);
  if (grime > 0) b.root.traverse(o => {
    if (!o.isMesh || o.userData.lvl === undefined) return;
    if (!o.userData.grimed) { o.material = o.material.clone(); o.userData.grimed = true; }
    o.material.color.setRGB(1 - grime, 1 - grime * 1.15, 1 - grime * 1.2);
  });
  // limbs gone
  b.legs.forEach((l, k) => {
    if (legLost[k] === 2) { for (const c of [...l.thigh.children]) if (c.isLOD) c.visible = false; l.knee.visible = false; stump(l.thigh, -0.06, LIMB.thigh); }
    else if (legLost[k] === 1) { l.knee.visible = false; stump(l.knee, -0.02, LIMB.shin); }
  });
  b.arms.forEach((a, k) => { if (armLost[k]) { a.sh.visible = false; stump(b.torso, a.sh.position.y - 0.03, LIMB.upper, a.sh.position.x * 1.04); } });
  if (armLost[0] || armLost[1] || man.crutch || man.chair) sling(man);
  // wounds on what's left
  const bloody = deaths >= 3;
  b.legs.forEach((l, k) => {
    const v = d[k ? 'legR' : 'legL'] || 0; if (!v || legLost[k] === 2) return;
    limbDressing(l.thigh, -kneeY, LIMB.thigh, v * 0.6, rand, bloody);
    if (!legLost[k]) limbDressing(l.knee, 0.42, LIMB.shin, v * 0.5, rand, bloody);
  });
  b.arms.forEach((a, k) => {
    const v = d[k ? 'armR' : 'armL'] || 0; if (!v || armLost[k]) return;
    limbDressing(a.sh, -elY, LIMB.upper, v * 0.6, rand, bloody);
    limbDressing(a.el, 0.26, LIMB.fore, v * 0.5, rand, bloody);
    if (v >= 2 && !armLost[1 - k]) man.sling = k; // an arm in a sling
  });
  // body: stains, then wraps round the chest and the belly
  for (const [part, y] of [['chest', 0.38], ['belly', 0.17]]) {
    const v = d[part] || 0; if (!v) continue;
    const n = Math.min(6, Math.floor(v * 2.5));
    for (let k = 0; k < n; k++) { const s = stain(b.torso, y, 0.15, rand, 1.1 + v * 0.2); s.position.x *= 1.15; s.position.z *= 0.8; }
    if (v >= 1.2) { const w = wrapOn(b.torso, y, 0.168, 0.09, bloody ? MAT.bandRed : MAT.band); w.scale.set(1.12, 1, 0.82); }
  }
  // head: a dressing round it, and an eye patch for the worst
  const hv = d.head || 0;
  if (hv >= 0.8 || lost.head) {
    const hb = mesh(cyl(0.104, 0.055, 18), hv >= 2 ? MAT.bandOld : MAT.band, b.head, 0, 0.09, 0.005); hb.rotation.x = -0.12;
    if (hv >= 1.6 || lost.head) { const p = mesh(cyl(0.024, 0.01, 12), MAT.patch, b.head, -0.034, 0.075, -0.1); p.rotation.x = Math.PI / 2; mesh(sph(0.03), MAT.bandRed, b.head, 0.06, 0.12, -0.07).scale.set(1, 0.6, 0.4); }
  }
  for (let k = 0; k < Math.min(4, Math.floor(hv * 2)); k++) stain(b.head, 0.05, 0.1, rand, 0.7);
  if (man.chair) addChair(man); else if (man.crutch) addCrutch(man, legLost[0] ? 1 : 0);
}
function addChair(man) {
  const c = new THREE.Group(), ch = man.extras; ch.add(c);
  mesh(box(0.46, 0.05, 0.44), MAT.seat, c, 0, 0.5, 0.02);
  mesh(box(0.46, 0.42, 0.04), MAT.seat, c, 0, 0.74, 0.24);
  for (const s of [-1, 1]) {
    const w = mesh(tor(0.3, 0.02), MAT.tire, c, s * 0.27, 0.31, 0.08); w.rotation.y = Math.PI / 2;
    const rim = mesh(tor(0.27, 0.008), MAT.frame, c, s * 0.29, 0.31, 0.08); rim.rotation.y = Math.PI / 2;
    const cast = mesh(tor(0.06, 0.015), MAT.tire, c, s * 0.2, 0.06, -0.3); cast.rotation.y = Math.PI / 2;
    mesh(cyl(0.012, 0.48, 6), MAT.frame, c, s * 0.23, 0.27, -0.3);
    const arm = mesh(cyl(0.012, 0.46, 6), MAT.frame, c, s * 0.235, 0.7, 0.01); arm.rotation.x = Math.PI / 2;
    mesh(cyl(0.012, 0.5, 6), MAT.frame, c, s * 0.235, 0.83, 0.27);
    const foot = mesh(box(0.14, 0.015, 0.1), MAT.frame, c, s * 0.11, 0.1, -0.36);
    void foot;
  }
  poseSeated(man);
}
function addCrutch(man, side) {
  const s = side ? 1 : -1, c = new THREE.Group(); man.extras.add(c);
  c.position.set(s * 0.33, 0, -0.04); c.rotation.z = -s * 0.1;
  mesh(cyl(0.014, 1.3, 6), MAT.wood, c, 0, 0.68, 0);
  mesh(box(0.05, 0.035, 0.14), MAT.rubber, c, 0, 1.34, 0);
  mesh(box(0.03, 0.03, 0.1), MAT.wood, c, 0, 1.0, 0);
  mesh(cyl(0.02, 0.04, 8), MAT.rubber, c, 0, 0.02, 0);
  man.crutchSide = side;
}
function poseWorn(man, t) {
  if (man.chair) { poseSeated(man); return; }
  poseStand(man, t, man.slump || 0);
  const b = man.b;
  if (man.slung) armsDown(b);
  if (man.crutch) { const k = man.crutchSide; const s = k ? 1 : -1; b.arms[k].sh.rotation.set(0.05, 0, s * 0.32); b.arms[k].el.rotation.set(0.2, 0, -s * 0.15); b.root.rotation.z = -s * 0.03; }
  if (man.sling !== undefined) { const k = man.sling, s = k ? 1 : -1; b.arms[k].sh.rotation.set(0.35, 0, -s * 0.08); b.arms[k].el.rotation.set(1.7, 0, s * 0.3); }
}

// ---------------------------------------------------------------- the set: a sandbagged yard
function makeSet(scene) {
  const set = new THREE.Group(); scene.add(set);
  const ground = mesh(new THREE.PlaneGeometry(160, 90), MAT.ground, set); ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; ground.castShadow = false;
  const r = rnd(7);
  for (let row = 0; row < 3; row++) for (let k = -36; k <= 36; k++) {
    const bag = mesh(sph(0.36), MAT.sand, set, k * 0.58 + (row % 2) * 0.29 + (r() - 0.5) * 0.06, 0.16 + row * 0.25, 2.6 + (r() - 0.5) * 0.05);
    bag.scale.set(1, 0.42, 0.62); bag.rotation.y = (r() - 0.5) * 0.2; bag.receiveShadow = true;
  }
  for (let k = -100; k <= 100; k++) { const p = mesh(box(0.2, 2.4 + r() * 0.3, 0.05), r() < 0.5 ? MAT.plank : MAT.wood, set, k * 0.205, 1.25, 3.1); p.rotation.z = (r() - 0.5) * 0.02; p.receiveShadow = true; p.castShadow = false; }
  for (const y of [0.5, 2.1]) mesh(box(42, 0.12, 0.06), MAT.plank, set, 0, y, 3.05).castShadow = false;
  scene.add(new THREE.HemisphereLight(0xd8d2c4, 0x4a4036, 0.9));
  const sun = new THREE.DirectionalLight(0xfff0d8, 2.2); sun.position.set(-4, 7, -6); sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024); Object.assign(sun.shadow.camera, { left: -7, right: 7, top: 4, bottom: -2, near: 1, far: 25 }); sun.shadow.bias = -0.0005;
  scene.add(sun); scene.add(sun.target);
  return set;
}

// ---------------------------------------------------------------- the line of soldiers
class Line {
  constructor() { this.scene = new THREE.Scene(); this.scene.background = new THREE.Color(0x8e877a); this.set = makeSet(this.scene); this.men = []; this.key = ''; this.t = 0; this.fx = []; }
  setMembers(list, worn) {
    const key = JSON.stringify([worn, list.map(m => [m.name, m.team, m.skin, m.gun, worn ? m.wear : 0])]);
    if (key === this.key) return; this.key = key;
    for (const man of this.men) dropMan(man);
    for (const f of this.fx) f.m.parent?.remove(f.m); this.fx = [];
    this.men = list.map((m, i) => makeMan(m, i));
    const gap = 0.92, x0 = -(this.men.length - 1) * gap / 2;
    this.men.forEach((man, i) => {
      man.b.root.position.set(-(x0 + i * gap), 0, 0); // a soldier faces -z, where the camera stands, so the first is on the left as seen
      this.scene.add(man.b.root);
      if (worn) applyWear(man, man.m.wear);
      man.base = man.b.root.position.clone();
    });
    this.worn = worn; this.pose(0);
  }
  pose(t) { for (const man of this.men) { if (this.worn) poseWorn(man, t); else poseStand(man, t); if (!man.chair) fixArms(man.b); } }
  width() { return Math.max(3, this.men.length * 0.92 + 1); }
}

// ---------------------------------------------------------------- after a match: before and after, as old photos
let photoLine = null;
const photoRT = { rt: null, w: 0, h: 0, msaa: false };
const PHOTO = { msaa: true };
function renderTo(renderer, scene, cam, w, h) {
  const msaa = PHOTO.msaa && renderer.capabilities.isWebGL2;
  if (!photoRT.rt || photoRT.w !== w || photoRT.h !== h || photoRT.msaa !== msaa) { photoRT.rt?.dispose(); photoRT.rt = new THREE.WebGLRenderTarget(w, h, msaa ? { samples: 4 } : {}); photoRT.rt.texture.colorSpace = THREE.SRGBColorSpace; Object.assign(photoRT, { w, h, msaa }); }
  const prev = renderer.getRenderTarget(), ac = renderer.autoClear, px = new Uint8Array(w * h * 4);
  try {
    renderer.setRenderTarget(photoRT.rt); renderer.autoClear = true; renderer.clear(); renderer.render(scene, cam);
    renderer.readRenderTargetPixels(photoRT.rt, 0, 0, w, h, px);
  } catch (e) {
    if (!msaa) throw e;
    PHOTO.msaa = false; photoRT.rt.dispose(); photoRT.rt = null; // some graphics drivers can't smooth an off-screen picture: take it without
    renderer.setRenderTarget(prev); renderer.autoClear = ac;
    return renderTo(renderer, scene, cam, w, h);
  } finally { renderer.setRenderTarget(prev); renderer.autoClear = ac; }
  return px;
}
// members: [{ team, skin, gun, att, name, wear }], worn: false for "before", true for "after"
export function squadPhoto(renderer, members, worn, { w = 760, h = 360, doc = globalThis.document, caption = '' } = {}) {
  photoLine ||= new Line();
  photoLine.setMembers(members, worn); photoLine.pose(0.6);
  const wd = photoLine.width(), fov = 24, cam = new THREE.PerspectiveCamera(fov, w / h, 0.1, 80), tn = Math.tan(THREE.MathUtils.degToRad(fov) / 2);
  const dist = Math.max(2.25 / (2 * tn), wd / (2 * tn * (w / h)) * 1.02);
  cam.position.set(0.3, 1.15, -dist); cam.lookAt(0, 0.98, 0); cam.updateMatrixWorld();
  const names = photoLine.men.map(man => { const p = man.b.root.position.clone(); p.project(cam); return { x: (p.x + 1) / 2 * w, name: man.m.name || '' }; });
  const px = renderTo(renderer, photoLine.scene, cam, w, h);
  return developPhoto(px, w, h, doc, caption, worn, names);
}
// old print: sepia, grain, a soft vignette, a white border and a pencilled caption
function developPhoto(px, w, h, doc, caption, worn, names = []) {
  const pad = 18, cap = 58, c = doc.createElement('canvas'); c.width = w + pad * 2; c.height = h + pad + cap;
  const g = c.getContext('2d');
  g.fillStyle = '#efe6d2'; g.fillRect(0, 0, c.width, c.height);
  const img = g.createImageData(w, h), r = rnd(worn ? 11 : 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const s = ((h - 1 - y) * w + x) * 4, o = (y * w + x) * 4;
    let l = 255 * Math.pow((0.3 * px[s] + 0.59 * px[s + 1] + 0.11 * px[s + 2]) / 255, 1 / 2.2); // (the render is linear light)
    const dx = (x / w - 0.5) * 1.6, dy = (y / h - 0.5) * 1.9, vig = 1 - Math.min(0.55, (dx * dx + dy * dy) * 0.38);
    l = clamp((l - 128) * 1.12 + 128 + (r() - 0.5) * 26, 0, 255) * vig;
    img.data[o] = clamp(l * 1.07 + 10, 0, 255); img.data[o + 1] = clamp(l * 0.95 + 4, 0, 255); img.data[o + 2] = clamp(l * 0.76, 0, 255); img.data[o + 3] = 255;
  }
  g.putImageData(img, pad, pad);
  g.fillStyle = '#4a3f33'; g.font = 'italic 600 19px "Barlow Condensed", Georgia, serif'; g.textBaseline = 'middle';
  g.font = '600 13px "Barlow Condensed", Arial, sans-serif'; g.textAlign = 'center';
  for (const n of names) g.fillText(n.name.slice(0, 16), pad + n.x, h + pad + 14);
  g.textAlign = 'left'; g.font = 'italic 600 19px "Barlow Condensed", Georgia, serif';
  g.fillText(caption, pad + 4, h + pad + cap - 16);
  return c;
}

// ---------------------------------------------------------------- the pre-match lobby: the squad waiting, sharp and idle
let lobbyLine = null;
const lobbyCam = new THREE.PerspectiveCamera(34, 1, 0.1, 80);
export function lobbyLineup(members) { lobbyLine ||= new Line(); lobbyLine.setMembers(members, false); return lobbyLine; }
// idle moves: look around, shift weight, check a watch, fix the helmet, and light a cigarette
const ACTS = ['look', 'watch', 'helmet', 'cig', 'look', 'look'];
function idle(man, t, dt, L) {
  const b = man.b, I = man.idle;
  I.t += dt; I.lookT -= dt;
  if (I.lookT <= 0) { I.look = (man.r() - 0.5) * 1.1; I.lookUp = (man.r() - 0.5) * 0.25; I.lookT = 2 + man.r() * 4; }
  I.hy = (I.hy || 0) + (I.look - (I.hy || 0)) * Math.min(1, dt * 2.2);
  I.hx = (I.hx || 0) + ((I.lookUp || 0) - (I.hx || 0)) * Math.min(1, dt * 2);
  if (man.smoker && !man.slung) sling(man);
  if (man.slung) armsDown(b);
  b.head.rotation.y = I.hy; b.head.rotation.x += I.hx;
  // start something now and then
  if (!I.act && (I.actT -= dt) <= 0) { I.act = man.smoker && !man.lit ? 'cig' : ACTS[(man.r() * ACTS.length) | 0]; I.at = 0; I.actT = 5 + man.r() * 9; if (I.act === 'cig') { man.smoker = true; sling(man); } }
  if (I.act) {
    I.at += dt; const a = I.at;
    if (I.act === 'watch' && !man.slung) I.act = null;
    else if (I.act === 'watch') { const e = env(a, 0.6, 2.4, 0.6); b.arms[0].sh.rotation.set(1.2 * e + 0.05, 0.5 * e, -0.12 + 0.1 * e); b.arms[0].el.rotation.set(0.15 + 1.5 * e, 0, 0); b.head.rotation.x += 0.4 * e; b.head.rotation.y *= 1 - e; if (a > 3.6) I.act = null; }
    else if (I.act === 'helmet') { const e = env(a, 0.45, 0.7, 0.45); const R = b.arms[1]; R.sh.rotation.set(R.sh.rotation.x * (1 - e) + 2.2 * e, R.sh.rotation.y * (1 - e) - 0.2 * e, R.sh.rotation.z * (1 - e) + 0.35 * e); R.el.rotation.set(R.el.rotation.x * (1 - e) + 1.9 * e, 0, 0); b.head.rotation.x -= 0.08 * e; if (a > 1.7) I.act = null; }
    else if (I.act === 'cig') cigarette(man, a, L);
    else if (a > 0.1) I.act = null;
  }
  if (man.lit) puffSmoke(man, t, dt, L);
}
// 0 -> 1 over `inT`, holds for `hold`, back to 0 over `outT`
function env(a, inT, hold, outT) { if (a < inT) return smooth(a / inT); if (a < inT + hold) return 1; return smooth(1 - (a - inT - hold) / outT); }
const smooth = x => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
function cigarette(man, a, L) {
  const b = man.b;
  if (!man.cig) {
    const c = new THREE.Group(); mesh(cyl(0.0045, 0.07, 6), MAT.cig, c).rotation.x = Math.PI / 2; mesh(cyl(0.0047, 0.02, 6), MAT.filter, c, 0, 0, 0.03).rotation.x = Math.PI / 2;
    man.ember = mesh(sph(0.005), MAT.ember, c, 0, 0, -0.037); man.ember.visible = false; man.cig = c;
    man.lighter = new THREE.Group(); mesh(box(0.018, 0.045, 0.01), MAT.lighter, man.lighter); man.flame = mesh(sph(0.009), MAT.flame, man.lighter, 0, 0.032, 0); man.flame.scale.set(0.7, 1.8, 0.7); man.flame.visible = false;
  }
  const R = b.arms[1], Lh = b.arms[0];
  // 0-1.2 right hand comes up with the cigarette, 1.2-2 it goes in the mouth, 2-3.6 the lighter, then hands down
  const up = env(a, 1.0, 2.8, 0.9), lit = env(a - 1.6, 0.5, 1.4, 0.6);
  R.sh.rotation.set(0.05 + 1.15 * up, -0.45 * up, -0.12 + 0.05 * up); R.el.rotation.set(0.15 + 2.1 * up, 0, 0);
  Lh.sh.rotation.set(0.05 + 1.25 * lit, 0.55 * lit, 0.12); Lh.el.rotation.set(0.15 + 1.95 * lit, 0, 0);
  b.head.rotation.x += 0.18 * lit; b.head.rotation.y *= 1 - up;
  const inMouth = a > 1.3;
  if (inMouth && man.cig.parent !== b.head) { man.cig.parent?.remove(man.cig); b.head.add(man.cig); man.cig.position.set(0.02, 0.055, -0.115); man.cig.rotation.set(0.25, -0.35, 0); }
  if (!inMouth && man.cig.parent !== R.el) { man.cig.parent?.remove(man.cig); R.el.add(man.cig); man.cig.position.set(0, (b.handL ? -b.handL : -0.2), -0.03); man.cig.rotation.set(0, 0, 0); }
  if (lit > 0.05 && man.lighter.parent !== Lh.el) { Lh.el.add(man.lighter); man.lighter.position.set(0.0, (b.handL ? -b.handL : -0.2) + 0.02, -0.04); }
  man.lighter.visible = lit > 0.05; man.flame.visible = lit > 0.6 && a > 2.0 && a < 3.4; man.flame.scale.y = 1.6 + Math.sin(a * 40) * 0.3;
  if (a > 2.6) { man.lit = true; man.ember.visible = true; }
  if (a > 4.6) { man.idle.act = null; man.lighter.visible = false; }
}
function puffSmoke(man, t, dt, L) {
  man.ember.material = MAT.ember; man.ember.scale.setScalar(1 + Math.sin(t * 3 + man.i) * 0.25);
  man.smokeT = (man.smokeT || 0) - dt;
  if (man.smokeT <= 0) {
    man.smokeT = 0.35 + man.r() * 0.4;
    const p = man.ember.getWorldPosition(new V3()), m = mesh(sph(0.02), MAT.smoke.clone(), L.scene, p.x, p.y, p.z); m.castShadow = false;
    L.fx.push({ m, t: 0, vx: (man.r() - 0.5) * 0.05, vz: (man.r() - 0.5) * 0.05 });
  }
}
function updateFx(L, dt) {
  for (let i = L.fx.length - 1; i >= 0; i--) {
    const f = L.fx[i]; f.t += dt; const m = f.m;
    m.position.y += dt * 0.16; m.position.x += f.vx * dt + Math.sin(f.t * 2) * 0.002; m.position.z += f.vz * dt;
    m.scale.setScalar(1 + f.t * 2.2); m.material.opacity = 0.3 * Math.max(0, 1 - f.t / 3);
    if (f.t > 3) { m.parent?.remove(m); m.material.dispose(); L.fx.splice(i, 1); }
  }
}
// draw the lobby line full screen, shifted to the left of the screen (the lobby's panel is on the right)
export function renderLobbyLineup(renderer, dt, w, h, shift = 0.22) {
  const L = lobbyLine; if (!L || !L.men.length) return false;
  L.t += dt;
  for (const man of L.men) { poseStand(man, L.t); idle(man, L.t, dt, L); fixArms(man.b); }
  updateFx(L, dt);
  const wd = L.width();
  lobbyCam.aspect = w / h; lobbyCam.fov = 26; const tn = Math.tan(THREE.MathUtils.degToRad(lobbyCam.fov) / 2);
  const dist = Math.max(2.4 / (2 * tn), wd / (2 * tn * lobbyCam.aspect * (1 - shift)) * 1.04);
  lobbyCam.position.set(0.5 + Math.sin(L.t * 0.05) * 0.3, 1.25, -dist); lobbyCam.lookAt(0, 0.98, 0);
  lobbyCam.setViewOffset(w, h, w * shift * 0.5, 0, w, h); lobbyCam.updateProjectionMatrix();
  renderer.render(L.scene, lobbyCam);
  return true;
}
// where each soldier's name goes on screen (for labels under them)
export function lobbyLabels(w, h) {
  const L = lobbyLine; if (!L) return [];
  return L.men.map(man => { const p = man.b.root.position.clone(); p.y = 0.02; p.project(lobbyCam); return { name: man.m.name, team: man.m.team, x: (p.x + 1) / 2 * w, y: (1 - p.y) / 2 * h }; });
}
export const teamCss = t => TEAMS[t]?.css || '#ccc';
