// The player's weapons in first person: models, aiming, sway, recoil springs, reloads, bolt and pump cycles,
// casings, muzzle flash, weapon switching and thrown equipment.
import * as THREE from 'three';
import { OPTICS, ZEROS, zeroFor } from './data.js';
import { makeGun, GM } from './gunmodel.js';
import { gunEnv } from './gunkit.js';
import { fireBullet } from './bullets.js';
import { near } from './collide.js';
import { scene } from './world.js';
import { puff } from './fx.js';
import { sfx } from './audio.js';
import { wep, ammo, startAction } from './actors.js';
import { throwNade, fireRocket } from './throwables.js';
import { fpArms, fpSleeveGeo } from './soldiermodel.js';

export const gunScene = new THREE.Scene();
export const gunCam = new THREE.PerspectiveCamera(50, 1, 0.01, 10);
const vHemi = new THREE.HemisphereLight(0xe6eef6, 0x4a3e2c, 1.5); gunScene.add(vHemi);
const key = new THREE.DirectionalLight(0xfff2dc, 2.4); key.position.set(-1, 2, 1.2); gunScene.add(key);
const rim = new THREE.DirectionalLight(0x9fc4ff, 0.9); rim.position.set(1.5, 0.5, -1); gunScene.add(rim);
// with the sky lighting on, the gun is lit like the world round it: the sun from where it really is (as seen from your
// eyes), less of it when you're standing in shade, and the sky's own light for the rest
const sunCam = new THREE.Vector3(); let vShade = 1, vWorld = false;
export function lightViewmodel(camera, sunDir, lit, worldEnv, dt) {
  if (!!worldEnv !== vWorld) { vWorld = !!worldEnv; gunEnv(vWorld); }
  gunScene.environment = worldEnv || null;
  if (!worldEnv) { vHemi.intensity = 1.5; key.intensity = 2.4; rim.intensity = 0.9; key.position.set(-1, 2, 1.2); return; }
  vShade += (lit - vShade) * Math.min(1, dt * 5);
  sunCam.copy(sunDir).transformDirection(camera.matrixWorldInverse); key.position.copy(sunCam).multiplyScalar(3);
  key.intensity = 0.25 + 2.55 * vShade; vHemi.intensity = 0.8; rim.intensity = 0.25 + 0.3 * vShade;
}

export const VM = {
  ads: 0, cool: 0, reload: null, cycle: 0, cycleDur: 0, cycleKind: '', switchT: 0, switchTo: -1, throwT: 0, throwKind: '',
  sinceShot: 9, recAcc: 0, shots: 0, swayX: 0, swayY: 0, swayT: 0, breath: 1, gasp: 0, holding: false, rested: false,
  zero: {}, mode: {}, scopeZoom: 4, camKick: 0, camKickV: 0, camRoll: 0, fovPunch: 0, landDip: 0, lastBurst: 0,
};
// springs for the gun's position and rotation offsets
const S = { p: new THREE.Vector3(), pv: new THREE.Vector3(), r: new THREE.Vector3(), rv: new THREE.Vector3() };
function spring(x, v, k, c, dt) { v.addScaledVector(x, -k * dt).multiplyScalar(Math.max(0, 1 - c * dt)); x.addScaledVector(v, dt); }

const holder = new THREE.Group(); gunScene.add(holder);
let cur = null; // {gun, w, key}
const cache = new Map();
// your arms: sleeves in your side's camouflage (multicam or CADPAT) and its gloves; set from your team when it changes
const sleeve = new THREE.MeshStandardMaterial({ color: 0x5a5d3e, roughness: 0.95 });
function limbMesh(m, r0, r1) { const o = new THREE.Mesh(fpSleeveGeo(r0, r1), m); holder.add(o); return o; }
const cuffGeo = new THREE.CylinderGeometry(0.0395, 0.0395, 0.022, 14, 1); cuffGeo.rotateX(Math.PI / 2);
const arm = { lF: limbMesh(sleeve, 0.034, 0.041), lU: limbMesh(sleeve, 0.041, 0.05), rF: limbMesh(sleeve, 0.036, 0.043), rU: limbMesh(sleeve, 0.043, 0.052),
  lH: new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.04, 0.095), sleeve), rH: new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.045, 0.095), sleeve),
  lC: new THREE.Mesh(cuffGeo, sleeve), rC: new THREE.Mesh(cuffGeo, sleeve) };
holder.add(arm.lH, arm.rH, arm.lC, arm.rC);
let armTeam = null;
function armsFor(team) {
  if (team === armTeam) return; armTeam = team;
  try {
    const k = fpArms(team);
    for (const x of ['lF', 'lU', 'rF', 'rU']) arm[x].material = k.sleeve;
    arm.lC.material = arm.rC.material = k.cuff;
    arm.lH.geometry = k.gloveL; arm.rH.geometry = k.gloveR; arm.lH.material = arm.rH.material = k.glove;
  } catch (e) { globalThis.__ccReport?.('first-person arms', e); }
}
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _d = new THREE.Vector3(), Z = new THREE.Vector3(0, 0, 1);
function setLimb(m, A, B) { _d.subVectors(B, A); const l = _d.length(); m.position.copy(A); m.scale.set(1, 1, Math.max(0.001, l)); m.quaternion.setFromUnitVectors(Z, _d.normalize()); }
// the back of each hand turns to face out (left hand to the left and a little down, right hand to the right and up),
// whatever angle the forearm comes in at for this weapon
const BACK = { [-1]: new THREE.Vector3(-1, -0.25, 0).normalize(), [1]: new THREE.Vector3(1, 0.35, 0).normalize() };
const _w = new THREE.Vector3(), _ax = new THREE.Vector3(), _ay = new THREE.Vector3();
function poseArm(hand, shoulder, side, F, U, H, C) {
  const elbow = _b.copy(hand).lerp(shoulder, 0.5); elbow.y -= 0.11; elbow.x += side * 0.07;
  _w.subVectors(elbow, hand).normalize();
  const wrist = _a.copy(hand).addScaledVector(_w, 0.05); // the sleeve ends at the wrist, behind the glove
  setLimb(F, wrist, elbow); setLimb(U, elbow, shoulder);
  H.position.copy(hand); H.quaternion.copy(F.quaternion); H.rotateX(Math.PI);
  _ax.set(1, 0, 0).applyQuaternion(H.quaternion); _ay.set(0, 1, 0).applyQuaternion(H.quaternion);
  const d = BACK[side]; H.rotateZ(Math.atan2(-_ax.dot(d), _ay.dot(d)));
  C.position.copy(wrist).addScaledVector(_w, 0.012); C.quaternion.copy(F.quaternion);
}

// muzzle flash: crossed additive planes + light in the world
const flashTex = (() => { const c = document.createElement('canvas'); c.width = 128; c.height = 64; const x = c.getContext('2d');
  const g = x.createRadialGradient(20, 32, 0, 20, 32, 110); g.addColorStop(0, 'rgba(255,250,220,1)'); g.addColorStop(0.2, 'rgba(255,200,110,.9)'); g.addColorStop(0.6, 'rgba(255,120,40,.3)'); g.addColorStop(1, 'rgba(255,90,20,0)');
  x.fillStyle = g; x.beginPath(); x.moveTo(0, 32); x.lineTo(128, 20); x.lineTo(110, 32); x.lineTo(128, 44); x.closePath(); x.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })();
const fm = new THREE.MeshBasicMaterial({ map: flashTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
const flash = new THREE.Group();
for (let i = 0; i < 3; i++) { const g = new THREE.PlaneGeometry(0.22, 0.11); g.translate(0.11, 0, 0); const m = new THREE.Mesh(g, fm); m.rotation.set(0, Math.PI / 2, i * Math.PI / 3); flash.add(m); }
const fstar = new THREE.Sprite(new THREE.SpriteMaterial({ map: flashTex, color: 0xffd9a0, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
fstar.scale.setScalar(0.12); flash.add(fstar); flash.visible = false;
export const muzzleLight = new THREE.PointLight(0xffa860, 0, 16, 2); scene.add(muzzleLight);

// brass
const casingGeo = new THREE.CylinderGeometry(0.0045, 0.0045, 0.03, 6), casings = [];
for (let i = 0; i < 16; i++) { const m = new THREE.Mesh(casingGeo, GM.brass); m.visible = false; m.userData = { v: new THREE.Vector3(), t: 0 }; gunScene.add(m); casings.push(m); }
let ci = 0;
function ejectCasing() {
  const c = casings[ci = (ci + 1) % casings.length], g = cur.gun;
  c.position.copy(g.eject); g.root.localToWorld(c.position); gunScene.worldToLocal(c.position);
  c.userData.v.set(0.9 + Math.random() * 0.5, 0.7 + Math.random() * 0.4, 0.25 + Math.random() * 0.2);
  c.userData.t = 0.7; c.visible = true; c.rotation.set(Math.random() * 3, 0, Math.PI / 2);
}

export function equip(a, idx = a.cur) {
  const w = a.weps[idx], k = w.id + JSON.stringify(w.att);
  let c = cache.get(k);
  if (!c) { c = { gun: makeGun(w, w.att, false), w, key: k }; cache.set(k, c); }
  if (cur) holder.remove(cur.gun.root);
  cur = c; holder.add(c.gun.root); c.gun.root.add(flash);
  flash.position.set(0, c.gun.muzzleY, c.gun.muzzleZ - 0.005); flash.rotation.set(0, 0, 0);
  if (VM.zero[w.id] === undefined) VM.zero[w.id] = w.optic === 'scope' ? 1 : w.optic === 'x3' ? 1 : 1;
  if (VM.mode[w.id] === undefined) VM.mode[w.id] = 0;
  VM.scopeZoom = OPTICS[w.optic].zoom;
  VM.reload = null; VM.cycle = 0;
}
// how many mils above the crosshair to hold for a target at `range`, with the current zero (negative: hold low)
export function holdMils(w, range) {
  if (w.cal.rocket || !range) return 0;
  const s = cur?.gun?.sightY ?? 0.04;
  return (zeroFor(range, s, w.v0, w.drag) - zeroFor(zeroDist(w), s, w.v0, w.drag)) * 1000;
}
export function zeroDist(w) { const z = ZEROS[w.optic]; return z[Math.min(VM.zero[w.id] ?? 1, z.length - 1)]; }
export function fireMode(w) { return w.def.modes[VM.mode[w.id] || 0]; }
export function zoomOf(w) { return OPTICS[w.optic].zmin ? VM.scopeZoom : OPTICS[w.optic].zoom; }
export function scoped(a) { const w = wep(a); return !!OPTICS[w.optic].scoped && VM.ads > 0.93 && !VM.cycleBlocksScope; }

// ---------------- firing
const _v = new THREE.Vector3(), _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ'), _o = new THREE.Vector3(), _up = new THREE.Vector3();
function fire(a, cam) {
  const w = wep(a), am = ammo(a), p = a.p;
  am.mag--; VM.shots++; VM.sinceShot = 0;
  VM.cool = 60 / w.rpm;
  const adsK = VM.ads > 0.85;
  const moving = Math.hypot(p.vx, p.vz) > 0.5;
  const spread = adsK ? w.moa * 0.00029 / 2 * (moving ? 3 : 1) : w.hip * (moving ? 1.6 : 1) * (p.stance === 'prone' ? 0.6 : p.stance === 'crouch' ? 0.8 : 1) * (a.armHurt ? 1.4 : 1);
  const r = Math.sqrt(Math.random()) * spread, an = Math.random() * Math.PI * 2;
  const sight = adsK ? cur.gun.sightY : 0.06;
  const za = w.cal.rocket ? 0.004 : zeroFor(zeroDist(w), sight, w.v0, w.drag) * (adsK || w.launcher ? 1 : 0.6);
  _e.set(za + Math.sin(an) * r, Math.cos(an) * r, 0, 'YXZ');
  _v.set(0, 0, -1).applyQuaternion(_q.setFromEuler(_e)).applyQuaternion(cam.quaternion);
  _up.set(0, 1, 0).applyQuaternion(cam.quaternion);
  _o.copy(cam.position).addScaledVector(_up, -sight);
  if (w.launcher) fireRocket(a, _o.clone().addScaledVector(_v, 0.8), _v.clone(), w);
  else fireBullet(a, _o, _v, w, { tracer: VM.shots % 4 === 0 });
  // recoil: real kick to aim + springs for the look
  const stanceK = p.stance === 'prone' ? 0.55 : p.stance === 'crouch' ? 0.8 : 1;
  const restK = VM.rested ? (w.rest ? 0.45 : 0.7) : 1;
  const k = w.kick * stanceK * restK * (adsK ? 0.85 : 1) * (0.85 + Math.random() * 0.3) * (a.armHurt ? 1.3 : 1);
  const kx = w.kickX * stanceK * restK * (Math.sin(VM.shots * 0.9) * 0.6 + (Math.random() - 0.4));
  p.pitch = Math.min(1.5, p.pitch + k); p.yaw -= kx;
  VM.recAcc += k;
  const heavy = Math.min(2.5, w.kick / 0.01);
  S.pv.z += 0.9 * (0.6 + heavy * 0.4) * (adsK ? 0.6 : 1); S.pv.y += 0.12 * heavy;
  S.rv.x += 2.2 * (0.6 + heavy * 0.4) * (adsK ? 0.5 : 1); S.rv.y += (Math.random() - 0.5) * 1.2; S.rv.z += (Math.random() - 0.5) * 2.4 * (adsK ? 0.3 : 1);
  VM.camKickV += 1.6 * k / 0.01 * 0.012; VM.fovPunch = Math.min(2.5, 0.6 + heavy * 0.5);
  // flash, light, smoke, casing, sound
  if (w.flash > 0.05) { flash.visible = true; flash.scale.setScalar((0.7 + Math.random() * 0.5) * w.flash * (w.cal.pellets ? 1.6 : 1)); flash.rotation.z = Math.random() * 6; flash.userData.t = 0.04; }
  muzzleLight.position.copy(cam.position).addScaledVector(_v, 1.0); muzzleLight.intensity = 26 * Math.max(0.15, w.flash);
  if (VM.shots % 2 === 0) puff(_o.x + _v.x * 0.9, _o.y + _v.y * 0.9, _o.z + _v.z * 0.9, 0xcfcac2, 0.12, 0.9, _v.x * 0.6, 0.3, _v.z * 0.6, false, 3);
  if (!w.def.bolt && !w.def.pump && !w.launcher && !w.def.model.revolver) ejectCasing();
  sfx(w.launcher ? (w.cal.rocket ? 'rocket' : 'gl') : 'shot', { cal: w.def.cal, wid: w.id, loud: w.loud, pistol: !!w.def.pistol, near: true });
  if (w.launcher && ammo(a).mag === 0) VM.autoReload = 0.5;
  if (w.def.bolt) { am.chambered = false; VM.cool = 0.25; } // the next round has to be chambered by hand
  if (w.def.pump) { VM.cycle = w.def.pump; VM.cycleDur = w.def.pump; VM.cycleKind = 'pump'; sfx('pump', { delay: 0.12 }); }
  a.fireT = 0.6; // visible to the AI for a moment
}

function workBolt(w, am) { VM.cycle = w.def.bolt; VM.cycleDur = w.def.bolt; VM.cycleKind = 'bolt'; sfx('bolt'); am.chambered = true; }
function startReload(a) {
  const w = wep(a), am = ammo(a);
  if (VM.reload || am.reserve <= 0 || am.mag >= w.mag + (w.def.pump || w.def.bolt || w.launcher ? 0 : 1)) return; // a launcher holds one round, none extra in a chamber
  if (w.def.shellReload) { VM.reload = { kind: 'shell', t: 0, dur: w.def.shellReload, total: w.def.shellReload }; sfx('shell', { delay: 0.25 }); return; }
  const empty = am.mag === 0, dur = empty ? w.reloadEmpty : w.reload;
  VM.reload = { kind: empty ? 'empty' : 'tac', t: 0, dur };
  sfx('magout', { delay: dur * 0.15 }); sfx('magin', { delay: dur * 0.55 });
  if (empty) sfx(w.def.bolt ? 'bolt' : 'charge', { delay: dur * 0.82 });
}
function finishReload(a) {
  const w = wep(a), am = ammo(a), r = VM.reload;
  if (r.kind === 'shell') {
    am.mag++; am.reserve--;
    if (am.mag < w.mag && am.reserve > 0) { VM.reload = { kind: 'shell', t: 0, dur: w.def.shellReload }; sfx('shell', { delay: 0.25 }); return; }
    VM.reload = null; sfx('pump'); return;
  }
  const cap = r.kind === 'tac' && !w.def.bolt && !w.launcher ? w.mag + 1 : w.mag;
  const take = Math.min(cap - am.mag, am.reserve); am.mag += take; am.reserve -= take; VM.reload = null;
  if (r.kind === 'empty') am.chambered = true;
}

function checkRest(a, cam) {
  const p = a.p; if (p.stance === 'prone') return true;
  const fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw), gy = cam.position.y - 0.12;
  for (let d = 0.3; d <= 0.8; d += 0.25) {
    const x = cam.position.x + fx * d, z = cam.position.z + fz * d;
    for (const o of near(x - 0.05, z - 0.05, x + 0.05, z + 0.05))
      if (o.kind === 'box' && x > o.x0 && x < o.x1 && z > o.z0 && z < o.z1 && o.y1 < gy + 0.05 && o.y1 > gy - 0.35) return true;
  }
  return false;
}

// ---------------- per-frame
export function updateViewmodel(a, dt, cam, inp, out) {
  const p = a.p, w = wep(a), am = ammo(a);
  const busy = !!p.vault || a.downed > 0 || !a.alive || !!p.stanceBusy || !!p.binos;
  VM.cool -= dt; VM.sinceShot += dt;
  // weapon switch
  if (!busy && VM.switchT <= 0 && VM.throwT <= 0 && !a.action) {
    let to = -1;
    const n = a.weps.length;
    if (inp.slot1 && a.cur !== 0) to = 0;
    const si = a.slotIdx || { secondary: n > 2 ? 1 : -1, sidearm: n - 1 };
    if (inp.slot2 && si.secondary >= 0 && a.cur !== si.secondary) to = si.secondary;
    if (inp.slot3 && a.cur !== si.sidearm) to = si.sidearm;
    if (inp.wheel && !(OPTICS[w.optic].zmin && VM.ads > 0.5)) to = (a.cur + (inp.wheel > 0 ? 1 : n - 1)) % n;
    if (to >= 0) { VM.switchT = 0.55; VM.switchTo = to; VM.reload = null; sfx('switch'); }
  }
  if (VM.switchT > 0) {
    VM.switchT -= dt;
    if (VM.switchT < 0.3 && VM.switchTo >= 0) { a.cur = VM.switchTo; VM.switchTo = -1; equip(a); }
  }
  // equipment
  if (!busy && VM.throwT <= 0 && VM.switchT <= 0 && !a.action) {
    for (const [k, kind] of [['fragPressed', 'frag'], ['smokePressed', 'smoke']]) if (inp[k] && a.eq[kind] > 0) { VM.throwT = 0.75; VM.throwKind = kind; VM.thrown = false; VM.reload = null; a.eq[kind]--; }
    if (inp.bandagePressed) startAction(a, 'bandage');
    if (inp.medkitPressed) startAction(a, 'medkit');
    if (inp.platePressed) startAction(a, 'plate');
  }
  if (VM.throwT > 0) {
    VM.throwT -= dt;
    if (!VM.thrown && VM.throwT < 0.45) {
      VM.thrown = true;
      _v.set(0, 0.12, -1).normalize().applyQuaternion(cam.quaternion);
      throwNade(a, VM.throwKind, cam.position.clone().addScaledVector(_v, 0.5), _v.clone(), 1);
    }
  }
  const lowered = VM.throwT > 0 || !!a.action || VM.switchT > 0 || busy;
  // aim
  const wantAds = inp.ads && !p.sprinting && !lowered && (!VM.reload || VM.reload.kind === 'shell');
  const rate = 1 / Math.max(0.1, w.ads);
  VM.ads = wantAds ? Math.min(1, VM.ads + dt * rate) : Math.max(0, VM.ads - dt * rate * 1.3);
  const adsE = VM.ads < 0.5 ? 2 * VM.ads * VM.ads : 1 - Math.pow(-2 * VM.ads + 2, 2) / 2;
  VM.adsE = adsE;
  // reload / cycle
  if (VM.autoReload > 0 && (VM.autoReload -= dt) <= 0 && !lowered) startReload(a);
  if (inp.reloadPressed && !lowered) startReload(a);
  if (VM.reload) { VM.reload.t += dt; if (VM.reload.t >= VM.reload.dur) finishReload(a); }
  if (VM.cycle > 0) VM.cycle -= dt;
  VM.cycleBlocksScope = VM.cycleKind === 'bolt' && VM.cycle > 0.25 && VM.cycle < VM.cycleDur - 0.2;
  // mode, zero, zoom
  if (inp.modePressed && w.def.modes.length > 1) { VM.mode[w.id] = ((VM.mode[w.id] || 0) + 1) % w.def.modes.length; sfx('switch'); }
  if (inp.zeroUp) { VM.zero[w.id] = Math.min(ZEROS[w.optic].length - 1, (VM.zero[w.id] ?? 1) + 1); sfx('ui'); }
  if (inp.zeroDown) { VM.zero[w.id] = Math.max(0, (VM.zero[w.id] ?? 1) - 1); sfx('ui'); }
  const o = OPTICS[w.optic];
  if (inp.wheel && o.zmin && VM.ads > 0.5) VM.scopeZoom = Math.max(o.zmin, Math.min(o.zmax, VM.scopeZoom - Math.sign(inp.wheel)));
  // breath and sway
  const canHold = VM.ads > 0.8 && VM.gasp <= 0;
  const holding = inp.breath && canHold && VM.breath > 0;
  if (holding && !VM.holding) sfx('inhale');
  if (!holding && VM.holding && VM.breath > 0.05) sfx('exhale');
  VM.holding = holding;
  if (holding) { VM.breath -= dt / 6; if (VM.breath <= 0) { VM.breath = 0; VM.gasp = 2.2; VM.holding = false; sfx('gasp'); } }
  else { VM.gasp = Math.max(0, VM.gasp - dt); VM.breath = Math.min(1, VM.breath + dt / 4); }
  VM.rested = VM.ads > 0.5 && checkRest(a, cam);
  const speed = Math.hypot(p.vx, p.vz);
  let amp = (VM.ads > 0.5 ? 0.003 : 0.0018) * (p.stance === 'prone' ? 0.3 : p.stance === 'crouch' ? 0.65 : 1) * w.weight;
  amp *= 1 + (100 - p.stamina) / 100 * 1.8 + speed * 0.25 + a.supp * 2 + (a.armHurt ? 1 : 0) + (a.hp < 35 ? 0.8 : 0);
  if (VM.rested) amp *= w.rest ? 0.15 : 0.3;
  if (VM.holding) amp *= 0.1;
  if (VM.gasp > 0) amp *= 2.4;
  VM.swayT += dt * (VM.gasp > 0 ? 1.8 : 1) * (1 + a.supp);
  const t = VM.swayT;
  const tx = (Math.sin(t * 0.9) + Math.sin(t * 2.3 + 1) * 0.35) * amp, ty = (Math.sin(t * 1.8) * 0.6 + Math.sin(t * 0.7 + 2) * 0.4) * amp;
  VM.swayX += (tx - VM.swayX) * Math.min(1, dt * 6); VM.swayY += (ty - VM.swayY) * Math.min(1, dt * 6);
  // recoil recovery
  if (VM.sinceShot > 0.08 && VM.recAcc > 0) { const d = Math.min(VM.recAcc, VM.recAcc * dt * 7 + 0.0002); p.pitch -= d * 0.55; VM.recAcc -= d; }
  // fire
  const mode = fireMode(w);
  const trig = mode === 'auto' ? inp.fire : inp.firePressed;
  const canFire = !lowered && !p.sprinting && VM.cool <= 0 && VM.cycle <= 0 && (!VM.reload || VM.reload.kind === 'shell');
  const needBolt = w.def.bolt && am.chambered === false && am.mag > 0;
  if (needBolt) { if (inp.firePressed && canFire) workBolt(w, am); }
  else if (trig && canFire) {
    if (am.mag > 0) { if (VM.reload) VM.reload = null; fire(a, cam); }
    else if (inp.firePressed) { sfx('dryfire'); VM.cool = 0.3; if (am.reserve > 0) startReload(a); }
  }
  if (inp.fire && p.sprinting) out.stopSprint = true;
  out.lowered = lowered;
  // camera kick spring
  VM.camKickV += (-VM.camKick * 140 - VM.camKickV * 16) * dt; VM.camKick += VM.camKickV * dt;
  VM.fovPunch *= Math.pow(0.002, dt);
  updateCasings(dt);
  pose(a, dt, inp);
}

function updateCasings(dt) {
  for (const c of casings) {
    if (!c.visible) continue; const u = c.userData; u.t -= dt;
    if (u.t <= 0) { c.visible = false; continue; }
    u.v.y -= 6 * dt; c.position.addScaledVector(u.v, dt); c.rotation.x += dt * 25; c.rotation.y += dt * 12;
  }
  if (flash.visible && (flash.userData.t -= dt) <= 0) flash.visible = false;
  muzzleLight.intensity *= Math.pow(0.0001, dt * 4);
}

// ---------------- pose the gun and arms
let lagX = 0, lagY = 0, bobT = 0, strafe = 0, airT = 0;
export function lookLag(dx, dy) { lagX += dx * 0.00042; lagY += dy * 0.00042; }
export function landImpulse(speed) { S.pv.y -= Math.min(1.2, speed * 0.08); S.rv.x -= Math.min(1.5, speed * 0.1); }
const HIP = new THREE.Vector3(0.11, -0.115, -0.2), HIPP = new THREE.Vector3(0.1, -0.1, -0.3), HIPL = new THREE.Vector3(0.15, -0.07, -0.12);
const _ads = new THREE.Vector3(), _hip = new THREE.Vector3(), _l = new THREE.Vector3(), _r = new THREE.Vector3(), _sl = new THREE.Vector3(), _sr = new THREE.Vector3();
function pose(a, dt, inp) {
  if (!cur) return;
  armsFor(a.team);
  const g = cur.gun, w = cur.w, p = a.p, adsE = VM.adsE || 0;
  const sc = scoped(a);
  holder.visible = !sc && a.alive && a.downed <= 0;
  // aim point: optic window on the camera axis
  const eye = w.launcher ? 0.12 : w.def.pistol ? 0.32 : OPTICS[w.optic].scoped ? 0.14 : w.optic === 'iron' ? 0.24 : 0.2;
  _ads.set(0, -g.sightY, -eye - g.sightZ);
  _hip.copy(w.launcher ? HIPL : w.def.pistol ? HIPP : HIP);
  holder.position.lerpVectors(_hip, _ads, adsE);
  // springs: recoil, landing
  spring(S.p, S.pv, 220, 18, dt); spring(S.r, S.rv, 260, 20, dt);
  const ak = 1 - adsE * 0.6;
  holder.position.x += S.p.x * 0.01; holder.position.y += S.p.y * 0.02; holder.position.z += S.p.z * 0.03 * ak;
  // bob, strafe tilt, lag
  const speed = Math.hypot(p.vx, p.vz);
  if (p.onGround && speed > 0.4 && !p.slide) bobT += dt * speed * (p.sprinting ? 1.15 : 1.55);
  const bobA = (1 - adsE * 0.88) * Math.min(1, speed / 4) * (p.sprinting ? 1.8 : 1);
  holder.position.x += Math.sin(bobT) * 0.009 * bobA;
  holder.position.y += (Math.abs(Math.cos(bobT)) - 0.5) * 0.012 * bobA;
  const right = (inp.r ? 1 : 0) - (inp.l ? 1 : 0);
  strafe += (right - strafe) * Math.min(1, dt * 6);
  lagX *= Math.pow(0.003, dt); lagY *= Math.pow(0.003, dt);
  lagX = Math.max(-0.05, Math.min(0.05, lagX)); lagY = Math.max(-0.05, Math.min(0.05, lagY));
  const lk = 1 - adsE * 0.85;
  holder.position.x -= lagX * lk; holder.position.y += lagY * lk;
  airT = p.onGround ? Math.max(0, airT - dt * 4) : Math.min(1, airT + dt * 3);
  holder.position.y += airT * 0.02 * lk;
  // poses: sprint, reload, cycle, lowered, prone
  const sp = p.sprinting ? 1 : 0; VM.sp = (VM.sp || 0) + (sp - (VM.sp || 0)) * Math.min(1, dt * 8);
  const low = (VM.throwT > 0 || a.action || VM.switchT > 0) ? 1 : 0; VM.low = (VM.low || 0) + (low - (VM.low || 0)) * Math.min(1, dt * 9);
  let rl = 0, magDrop = 0;
  const r = VM.reload;
  if (r) {
    const k = r.t / r.dur;
    if (r.kind === 'shell') { rl = 0.35; magDrop = 0; }
    else { rl = Math.sin(Math.min(1, k * 1.15) * Math.PI); magDrop = k > 0.12 && k < 0.62 ? Math.sin((k - 0.12) / 0.5 * Math.PI) : 0; }
  }
  const cyc = VM.cycle > 0 ? Math.sin((1 - VM.cycle / VM.cycleDur) * Math.PI) : 0;
  holder.rotation.set(
    S.r.x * 0.02 + rl * 0.3 - VM.sp * 0.32 - VM.low * 0.7 + cyc * (VM.cycleKind === 'bolt' ? 0.08 : 0.05),
    VM.sp * 0.75 + rl * 0.25 + S.r.y * 0.01 + lagX * 2 * lk,
    VM.sp * 0.4 + rl * 0.55 + S.r.z * 0.012 - strafe * 0.06 * lk - p.lean * 0.12 * (1 - adsE) + cyc * 0.12 * (VM.cycleKind === 'bolt' ? 1 : 0));
  holder.position.y -= VM.sp * 0.03 + rl * 0.04 + VM.low * 0.14 + (p.vault ? 0.1 : 0);
  holder.position.x -= VM.sp * 0.03;
  // moving parts
  if (g.parts.mag && w.launcher) { g.parts.mag.visible = ammo(a).mag > 0 || (r && r.t / r.dur > 0.55); }
  else if (g.parts.mag && w.def.model.revolver) { g.parts.mag.position.x = rl > 0.2 ? -0.03 * rl : 0; }
  else if (g.parts.mag) { g.parts.mag.position.y = (w.def.pistol ? -0.05 : -0.03) - magDrop * 0.24; g.parts.mag.visible = magDrop < 0.95; }
  if (g.parts.bolt) g.parts.bolt.position.z = VM.cycleKind === 'bolt' ? cyc * 0.07 : (VM.sinceShot < 0.05 ? 0.03 : 0);
  if (g.parts.pump) g.parts.pump.position.z = VM.cycleKind === 'pump' ? cyc * 0.08 : 0;
  if (g.parts.slide) g.parts.slide.position.z = VM.sinceShot < 0.06 ? 0.03 : (ammo(a).mag === 0 ? 0.03 : 0);
  // arms: left hand goes to the magazine during a reload
  _l.copy(g.hands.l); _r.copy(g.hands.r);
  g.root.updateMatrix();
  _l.applyMatrix4(g.root.matrix); _r.applyMatrix4(g.root.matrix);
  if (r && r.kind !== 'shell' && g.parts.mag && !w.launcher && !w.def.model.revolver) {
    const mp = _a.set(0, -0.05 - magDrop * 0.24, g.parts.mag.position.z);
    const k = Math.min(1, Math.sin(Math.min(1, r.t / r.dur * 1.2) * Math.PI) * 1.4);
    _l.lerp(mp, k);
  }
  if (r && r.kind === 'shell') { const k = (Math.sin(r.t / r.dur * Math.PI * 2) * 0.5 + 0.5); _l.lerp(_a.set(0.02, -0.06, -0.06), k); }
  if (VM.cycleKind === 'pump' && VM.cycle > 0) _l.z += cyc * 0.08;
  if (VM.cycleKind === 'bolt' && VM.cycle > 0) _r.lerp(_a.set(0.07, 0.01, 0.0 + cyc * 0.07), Math.min(1, cyc * 1.6));
  const pis = w.def.pistol;
  _sl.set(pis ? -0.16 : -0.2, -0.28, 0.25); _sr.set(0.2, -0.3, 0.28);
  poseArm(_l, _sl, -1, arm.lF, arm.lU, arm.lH, arm.lC);
  poseArm(_r, _sr, 1, arm.rF, arm.rU, arm.rH, arm.rC);
  // the left arm leaves the gun while throwing or using equipment
  const show = VM.throwT <= 0 && !a.action;
  for (const k of ['lF', 'lU', 'lH', 'lC']) arm[k].visible = show || pis;
}
export function vmCamera() { return { kick: VM.camKick, fov: VM.fovPunch }; }
