// Jets (Operations on Korvan Delta): F-35-style single-seat fighters flying from each side's airfield.
// Mouse-aim flying (the jet turns towards where you look), throttle on W/S, roll on A/D, rudder on Q/E.
// Weapons: GAU-22/A 25 mm cannon (every 4th round explosive, no tracers), AIM-120 radar missiles against jets,
// GBU-12 laser-guided bombs aimed with the targeting pod (right mouse). Back at your own airfield, stopped:
// rearm and pick a new loadout. Bots fly them too: they take off, hunt jets, bomb what their side has seen,
// strafe, come home to land and rearm. The host decides hits; the pilot's own computer flies the jet.
import * as THREE from 'three';
import { scene } from './world.js';
import { heightAt, FIELDS, PLAYX, PLAYZ, WATER } from './terrain.js';
import { segment } from './collide.js';
import { actors, damage, NETF, spawnActor } from './actors.js';
import { TEAMS } from './data.js';
import { VEH } from './hitreg.js';
import { explosionFx, burn, puff, bombFx } from './fx.js';
import { fireBullet, bhooks } from './bullets.js';
import { sfx, jetVoice, cannonVoice, listenerPos } from './audio.js';
import { warheadBlast, thooks } from './throwables.js';
import { bakeTree } from './bake.js';
import { vehicles } from './vehicles.js';

export const jets = [];
export const shots = []; // missiles, bombs and flares in flight: { k: 'm'|'b'|'f', id, x,y,z, vx,vy,vz, ... }
// set by the game: me(), client(), known(team) -> [{x,z,veh}], feed(team, text), fx(kind, x, y, z), send(msg), aa() -> [{x,z,team}]
export const jcfg = { me: () => null, known: () => [], feed: () => {}, fx: () => {}, send: null, aa: () => [], onKill: null, msg: () => {} };
let nextJid = 1, nextSid = 1;
const G = 9.81, GEAR_H = 1.9, TOP_AB = 12, TOP_MIL = 7, DRAG = 1.04e-4;
export const JET = { name: 'F-35A', hp: 1000, gun: 500, flares: 120, chaff: 120 };
export const LOADOUTS = {
  strike: { name: 'Strike', st: ['aim', 'gbu', 'gbu', 'gbu', 'gbu', 'aim'] },
  air: { name: 'Air superiority', st: ['aim', 'aim', 'aim', 'aim', 'aim', 'aim'] },
  mixed: { name: 'Mixed', st: ['aim', 'aim', 'gbu', 'gbu', 'aim', 'aim'] },
  bomber: { name: 'Bomber', st: ['gbu', 'gbu', 'gbu', 'gbu', 'gbu', 'gbu'] },
};
const LO_KEYS = Object.keys(LOADOUTS);
// the GAU-22/A as the bullet code sees it: 25 mm, 1,085 m/s, 3,300 rounds a minute
const GUN = { id: 'gau22', name: 'GAU-22/A 25 mm', def: { cal: '25mm', name: 'GAU-22/A' }, cal: { v0: 1085, drag: 0.00032, dmg: 420, pen: 2.5, armor: 3, loud: 3, tracer: 0xff8a30 }, v0: 1085, drag: 0.00032, dmg: 420, pen: 2.5, falloff: [0, 4000, 1], loud: 3, flash: 1, launcher: false, rpm: 3300, he: 4 };
export const gunWeapon = GUN;
// warheads: a GBU-12 (Mk 82, 87 kg of HE) and a 25 mm HEI round, as the blast code wants them
const GBU_WH = { r: 75, lethal: 30, dmg: 420, kind: 'rocket', big: 6, vehMul: 2.6, veh: 1400 };
const HEI_WH = { r: 5, lethal: 1.8, dmg: 110, kind: 'gl', big: 0.55, vehMul: 0.25, veh: 0 };

// ------------------------------------------------------------------ model
// local axes like the 4x4: +X right, +Y up, -Z forward. The origin is the jet's middle; wheels touch GEAR_H below it.
const C = { skin: 0x7c8187, panel: 0x6e7379, dark: 0x464b51, black: 0x141516, gear: 0x9a9c98, tire: 0x1b1b1a, glass: 0x8a7444, aim: 0xd6d8d2, gbu: 0x55603f, band: 0xc8a43a };
const M = new Map();
const mat = (c, o = {}) => { const k = c + JSON.stringify(o); let m = M.get(k); if (!m) M.set(k, m = new THREE.MeshStandardMaterial({ color: c, roughness: 0.62, metalness: 0.2, ...o })); return m; };
const jetMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.22 });
function loft(sections, segs = 16) {
  const pos = [], idx = [];
  for (const [z, w, yc, yt, yb] of sections) for (let i = 0; i < segs; i++) {
    const a = i / segs * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    pos.push(w * Math.sign(c) * Math.pow(Math.abs(c), 0.5), yc + (s > 0 ? yt - yc : yc - yb) * Math.sign(s) * Math.pow(Math.abs(s), 0.85), z);
  }
  for (let k = 0; k < sections.length - 1; k++) for (let i = 0; i < segs; i++) {
    const a = k * segs + i, b = k * segs + (i + 1) % segs, c = a + segs, d = b + segs;
    idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
// a flat surface from a planform given as [x, z] points, `t` thick
function plate(pts, t) {
  const s = new THREE.Shape(); pts.forEach(([x, z], i) => i ? s.lineTo(x, z) : s.moveTo(x, z));
  const g = new THREE.ExtrudeGeometry(s, { depth: t, bevelEnabled: false }); g.rotateX(Math.PI / 2); g.translate(0, t / 2, 0); return g;
}
// a fin from a side profile given as [z, y] points
function fin(pts, t) {
  const s = new THREE.Shape(); pts.forEach(([z, y], i) => i ? s.lineTo(z, y) : s.moveTo(z, y));
  const g = new THREE.ExtrudeGeometry(s, { depth: t, bevelEnabled: false }); g.rotateY(-Math.PI / 2); g.translate(t / 2, 0, 0); return g;
}
const add = (g, geo, m, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); g.add(o); return o; };
// The airframe, measured off a three-view of an F-35A (length 15.7 m, span 10 m on the model photographed).
// x below is metres back from the nose tip; the model's z = x - 8. Heights are from the jet's middle (wheels 1.9 m down).
const FUS = [[0.0, 0.03, 0.40, 0.42, 0.38], [0.5, 0.17, 0.38, 0.55, 0.26], [1.0, 0.30, 0.36, 0.66, 0.14], [2.0, 0.50, 0.33, 0.86, -0.05], [3.0, 0.62, 0.30, 0.98, -0.15], [4.0, 0.78, 0.28, 1.05, -0.22],
  [4.6, 1.05, 0.27, 1.12, -0.38], [5.5, 1.35, 0.26, 1.24, -0.48], [7.0, 1.60, 0.25, 1.30, -0.52], [9.0, 1.62, 0.25, 1.30, -0.52], [11.0, 1.55, 0.25, 1.25, -0.48], [12.5, 1.30, 0.25, 1.05, -0.28], [13.5, 0.90, 0.25, 0.85, -0.10], [14.0, 0.66, 0.25, 0.80, -0.02]];
const WING = [[7.0, 1.3], [9.7, 5.0], [11.0, 5.0], [12.35, 1.3]], TAILP = [[12.5, 1.2], [14.0, 3.25], [15.3, 3.25], [15.7, 1.0]], FIN = [[11.6, 0], [13.15, 1.9], [14.6, 1.9], [14.25, -0.1]];
const STATIONS = [-4.6, -3.75, -2.7, 2.7, 3.75, 4.6], stZ = x => 1.4 + Math.abs(x) * 0.12;
function buildAirframe(team) {
  const g = new THREE.Group(), S = mat(C.skin), D = mat(C.dark), K = mat(C.black), tc = mat(TEAMS[team].color), P = mat(C.panel);
  add(g, loft(FUS.map(([x, w, yc, yt, yb]) => [x - 8, w, yc, yt, yb]), 20), S);
  // a lighter panel along the spine and the darker radar-absorbent edges round the nose
  add(g, loft([[2.4, 0.18, 0.95, 1.0, 0.94], [5, 0.5, 1.2, 1.26, 1.19], [11, 0.55, 1.22, 1.27, 1.21], [12.6, 0.3, 1.02, 1.06, 1.0]].map(([x, w, a, b, c]) => [x - 8, w, a, b, c]), 12), P);
  // the canopy: one long gold-tinted bubble, and its frame
  add(g, new THREE.SphereGeometry(1, 24, 14, 0, Math.PI * 2, 0, Math.PI / 2), mat(C.glass, { roughness: 0.06, metalness: 0.8 }), 0, 1.0, 3.0 - 8).scale.set(0.47, 0.48, 1.15);
  add(g, new THREE.TorusGeometry(0.47, 0.035, 6, 20, Math.PI), D, 0, 1.0, 3.6 - 8, 0, 0, 0).scale.set(1, 1.02, 1);
  // intakes: the dark mouths either side, set behind the cockpit
  for (const s of [-1, 1]) {
    add(g, new THREE.BoxGeometry(0.42, 0.62, 0.04), K, s * 1.12, -0.08, 4.62 - 8, 0, s * 0.35, s * 0.08);
    add(g, new THREE.BoxGeometry(0.06, 0.7, 1.1), S, s * 1.38, -0.08, 5.1 - 8, 0, s * 0.3, 0);
  }
  // wings, tailplanes and the twin canted fins
  for (const s of [-1, 1]) {
    add(g, plate(WING.map(([x, y]) => [s * y, x - 8]), 0.16), S, 0, 0.25, 0);
    add(g, plate([[s * 4.7, 10.9 - 8], [s * 5.0, 9.7 - 8], [s * 5.0, 11.0 - 8]], 0.18), tc, 0, 0.25, 0);
    add(g, plate(TAILP.map(([x, y]) => [s * y, x - 8]), 0.1), S, 0, 0.33, 0);
    const f = new THREE.Group(); f.position.set(s * 1.05, 0.82, 0); f.rotation.z = -s * 0.46; g.add(f);
    add(f, fin(FIN.map(([x, h]) => [x - 8, h]), 0.1), S);
    add(f, fin([[13.8 - 8, 1.35], [14.15 - 8, 1.9], [14.6 - 8, 1.9], [14.5 - 8, 1.35]], 0.11), tc);
  }
  // the engine: a faceted nozzle with dark petals and the hot dark inside
  add(g, new THREE.CylinderGeometry(0.58, 0.66, 0.75, 14), D, 0, 0.25, 14.35 - 8, Math.PI / 2);
  add(g, new THREE.CylinderGeometry(0.52, 0.56, 0.12, 14, 1, true), mat(C.black, { side: THREE.DoubleSide }), 0, 0.25, 14.76 - 8, Math.PI / 2);
  add(g, new THREE.CircleGeometry(0.46, 14), K, 0, 0.25, 14.6 - 8, 0, 0, 0).rotation.y = 0;
  // pylons under the wings
  for (const x of STATIONS) add(g, new THREE.BoxGeometry(0.1, 0.24, 1.0), D, x, 0.06, stZ(x));
  return g;
}
function buildGear() {
  const g = new THREE.Group(), GM = mat(C.gear), T = mat(C.tire, { roughness: 0.95 }), D = mat(C.dark);
  const leg = (x, z, top, r) => { const h = top + GEAR_H - r; add(g, new THREE.CylinderGeometry(0.07, 0.07, h, 8), GM, x, top - h / 2, z); add(g, new THREE.CylinderGeometry(r, r, 0.28, 16), T, x, -GEAR_H + r, z, 0, 0, Math.PI / 2); add(g, new THREE.CylinderGeometry(r * 0.55, r * 0.55, 0.3, 12), GM, x, -GEAR_H + r, z, 0, 0, Math.PI / 2); };
  leg(0, 3.9 - 8, -0.2, 0.3); leg(-1.75, 10.0 - 8, 0.1, 0.42); leg(1.75, 10.0 - 8, 0.1, 0.42);
  // the main legs come out of the wing roots: a bracing strut each
  for (const s of [-1, 1]) add(g, new THREE.BoxGeometry(0.06, 0.05, 1.3), D, s * 1.55, -0.2, 10.0 - 8, 0.0, 0, s * -0.6);
  return g;
}
function aimMesh() {
  const g = new THREE.Group(), W = mat(C.aim), D = mat(C.dark);
  add(g, new THREE.CylinderGeometry(0.09, 0.09, 3.3, 10), W, 0, 0, 0, Math.PI / 2);
  add(g, new THREE.ConeGeometry(0.09, 0.35, 10), W, 0, 0, -1.82, -Math.PI / 2);
  for (const r of [0, Math.PI / 2]) { add(g, new THREE.BoxGeometry(0.42, 0.02, 0.3), D, 0, 0, -0.5, 0, 0, r); add(g, new THREE.BoxGeometry(0.4, 0.02, 0.22), D, 0, 0, 1.5, 0, 0, r); }
  return g;
}
function gbuMesh() {
  const g = new THREE.Group(), O = mat(C.gbu), Y = mat(C.band), D = mat(C.dark);
  add(g, new THREE.CylinderGeometry(0.137, 0.137, 2.2, 12), O, 0, 0, 0.1, Math.PI / 2);
  add(g, new THREE.CylinderGeometry(0.14, 0.14, 0.08, 12), Y, 0, 0, -0.75, Math.PI / 2);
  add(g, new THREE.ConeGeometry(0.137, 0.5, 12), O, 0, 0, -1.25, -Math.PI / 2);
  add(g, new THREE.CylinderGeometry(0.06, 0.06, 0.5, 8), D, 0, 0, -1.65, Math.PI / 2);
  for (const r of [Math.PI / 4, -Math.PI / 4]) { add(g, new THREE.BoxGeometry(0.34, 0.015, 0.12), D, 0, 0, -1.6, 0, 0, r); add(g, new THREE.BoxGeometry(0.62, 0.02, 0.36), D, 0, 0, 1.15, 0, 0, r); }
  return g;
}
const STORE_MESH = { aim: null, gbu: null };
function storeMesh(k) { STORE_MESH[k] ||= bakeTree(k === 'aim' ? aimMesh() : gbuMesh(), jetMat); return STORE_MESH[k].clone(); }
const AIRFRAME = {};
function makeJetMesh(team) {
  const root = new THREE.Group(); root.rotation.order = 'YXZ';
  AIRFRAME[team] ||= bakeTree(buildAirframe(team), jetMat);
  const body = AIRFRAME[team].clone(); body.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } }); root.add(body);
  const gearMesh = bakeTree(buildGear(), jetMat); root.add(gearMesh);
  const stores = STATIONS.map(x => { const s = new THREE.Group(); s.position.set(x, -0.26, stZ(x)); root.add(s); return s; });
  // afterburner flame
  const flame = new THREE.Mesh(new THREE.ConeGeometry(0.48, 3.2, 12, 1, true), new THREE.MeshBasicMaterial({ color: 0xffb060, transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending, depthWrite: false }));
  flame.rotation.x = -Math.PI / 2; flame.position.set(0, 0.25, 8.4); root.add(flame);
  scene.add(root);
  return { root, body, gearMesh, stores, flame };
}

// ------------------------------------------------------------------ airfields
// each airfield belongs to the side whose HQ it serves; jets park at the end take-offs start from
export function fieldOf(team) { return FIELDS.find(f => f.team === team); }
function parkSpot(f, slot) { const x = f.dir > 0 ? f.x0 + 70 + slot * 45 : f.x1 - 70 - slot * 45; return { x, z: f.z + (slot % 2 ? 11 : -11), yaw: f.dir > 0 ? -Math.PI / 2 : Math.PI / 2 }; }
export function onOwnField(j) { const f = fieldOf(j.team); return f && j.x > f.x0 - 40 && j.x < f.x1 + 40 && Math.abs(j.z - f.z) < 140; }

// ------------------------------------------------------------------ jets
const _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ'), _v = new THREE.Vector3(), _w = new THREE.Vector3(), _f = new THREE.Vector3(), _u = new THREE.Vector3(), _r = new THREE.Vector3();
export function spawnJet(team, x, z, yaw, id) {
  const m = makeJetMesh(team), y = heightAt(x, z) + GEAR_H;
  const j = { id: id || nextJid++, team, ...m, x, y, z, q: new THREE.Quaternion().setFromEuler(_e.set(0, yaw, 0)), vel: new THREE.Vector3(), throttle: 0, gear: true, onGround: true,
    hp: JET.hp, alive: true, pilot: null, gun: JET.gun, flares: JET.flares, chaff: JET.chaff, lo: 'mixed', st: [...LOADOUTS.mixed.st], rearmT: 0, spi: null, lock: null, lockT: 0, sel: 0,
    ctl: { pitch: 0, roll: 0, yaw: 0, brake: false }, aim: new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw)), gunT: 0, gunN: 0, firing: false, deadT: 0, slot: 0, last: null, isJet: true, net: null, voice: null, cvoice: null, warn: 0, oob: 0 };
  if (id) nextJid = Math.max(nextJid, id + 1);
  showStores(j); place(j); jets.push(j); return j;
}
function showStores(j) {
  j.stores.forEach((s, i) => { for (const c of [...s.children]) s.remove(c); const k = j.st[i]; if (k) s.add(storeMesh(k)); });
}
export function removeJet(j) {
  if (j.pilot) leaveJet(j.pilot, 'quiet');
  scene.remove(j.root); j.voice?.stop(); j.cvoice?.stop();
  const i = jets.indexOf(j); if (i >= 0) jets.splice(i, 1);
}
export function clearJets() { ferry.length = 0; respawnT.clear(); for (const j of [...jets]) removeJet(j); for (const s of [...shots]) killShot(s); TEAMFIELDS.length = 0; nextJid = 1; }
const TEAMFIELDS = [];
// Operations: the attackers fly from the field by their HQ, the defenders from Korvan Airfield; two jets each
export function setupJets(att, def) {
  clearJets(); if (NETF.client) return;
  for (const f of FIELDS) { f.team = f.at === 'start' ? att : def; TEAMFIELDS.push(f); for (let k = 0; k < 2; k++) { const p = parkSpot(f, k), j = spawnJet(f.team, p.x, p.z, p.yaw); j.slot = k; } }
}
export function setFieldTeams(att, def) { for (const f of FIELDS) f.team = f.at === 'start' ? att : def; }
const fwdOf = (j, o = _f) => o.set(0, 0, -1).applyQuaternion(j.q), upOf = (j, o = _u) => o.set(0, 1, 0).applyQuaternion(j.q), rightOf = (j, o = _r) => o.set(1, 0, 0).applyQuaternion(j.q);
export const agl = j => j.y - Math.max(heightAt(j.x, j.z), WATER);
export const speedOf = j => j.vel.length();
function place(j) {
  j.root.position.set(j.x, j.y, j.z); j.root.quaternion.copy(j.q);
  j.gearMesh.visible = j.gear;
  const ab = j.alive && j.throttle > 0.95 ? 1 : 0; j.flame.material.opacity = ab * (0.55 + Math.random() * 0.2); j.flame.scale.set(1, 0.8 + Math.random() * 0.3, 1);
}

// ---------- flying: where the stick and the throttle put the jet
// the instructor: turn controls that bring the nose round to `aim` (a world direction), banking into turns
export function instructor(j, aim, out = j.ctl) {
  const inv = _q.copy(j.q).invert(), l = _v.copy(aim).applyQuaternion(inv);
  const fwd = -l.z, off = Math.acos(Math.max(-1, Math.min(1, fwd)));
  const right = rightOf(j, new THREE.Vector3()), up = upOf(j, new THREE.Vector3());
  const bank = Math.atan2(-right.y, up.y);
  const w = Math.min(1, Math.max(0, (off - 0.04) / 0.22));
  // big turns: roll so the target is overhead, then pull; small ones: wings level and nudge with pitch and rudder
  // straight behind: turn (bank to whichever side the wings already lean) rather than loop over the top
  if (fwd < 0 && Math.abs(l.x) < 0.3) l.x = (Math.abs(l.x) > 0.02 ? Math.sign(l.x) : bank >= 0 ? 1 : -1) * 0.3;
  const toward = Math.atan2(l.x, Math.max(l.y, -0.15 * Math.hypot(l.x, l.y)));
  out.roll = Math.max(-1, Math.min(1, w * toward * 2.4 + (1 - w) * (-bank * 1.6 + l.x * 3)));
  out.pitch = Math.max(-1, Math.min(1, Math.atan2(l.y, Math.max(0.05, fwd)) * 5));
  out.yaw = Math.max(-1, Math.min(1, (1 - w) * Math.atan2(l.x, Math.max(0.05, fwd)) * 4));
  return out;
}
const _dq = new THREE.Quaternion(), _ax = new THREE.Vector3();
function rotLocal(j, ax, ay, az, ang) { _dq.setFromAxisAngle(_ax.set(ax, ay, az), ang); j.q.multiply(_dq); }
// one step of flight; returns 'crash' if it hit the ground or a building
export function fly(j, dt) {
  const c = j.ctl, sp = j.vel.length();
  if (j.onGround) return roll(j, dt);
  // landing assist: gear down and close over the ground, the nose comes up to level and the wings roll flat
  if (j.gear && sp < 140) { const ag = j.y - GEAR_H - Math.max(heightAt(j.x, j.z), WATER); if (ag < 40) { const f0 = fwdOf(j), r0 = rightOf(j), u0 = upOf(j), pt = Math.asin(Math.max(-1, Math.min(1, f0.y))), bk = Math.atan2(-r0.y, u0.y), k = 1 - ag / 40; if (pt < -0.06) c.pitch = Math.max(c.pitch, Math.min(1, (-0.06 - pt) * 6 * k + 0.15 * k)); c.roll = c.roll * (1 - k) + Math.max(-1, Math.min(1, -bk * 3)) * k; } }
  const eff = Math.min(1, Math.max(0.12, (sp - 25) / 75)) * Math.min(1, Math.max(0.6, 1.75 - sp / 380));
  const gmax = 9.5 * G / Math.max(sp, 40);
  rotLocal(j, 1, 0, 0, Math.max(-gmax * 0.55, Math.min(gmax, c.pitch * 1.65 * eff)) * dt);
  rotLocal(j, 0, 0, 1, -c.roll * 4.4 * eff * dt);
  rotLocal(j, 0, 1, 0, -c.yaw * 0.7 * eff * dt);
  j.q.normalize();
  const fwd = fwdOf(j), up = upOf(j);
  // slow jets drop their nose into the airflow
  if (sp < 60 && sp > 1) { const vd = _w.copy(j.vel).normalize(), ax = _v.copy(fwd).cross(vd); const s = ax.length(); if (s > 1e-4) { _dq.setFromAxisAngle(ax.normalize(), Math.min(Math.asin(Math.min(1, s)), (1 - sp / 60) * 0.9 * dt)); j.q.premultiply(_dq); } }
  // the airflow swings the velocity round to the nose; lift holds the jet up when the wings are level
  const align = Math.min(1, Math.max(0, (sp - 40) / 60)) * 2.4;
  if (sp > 1) { const nd = _w.copy(j.vel).multiplyScalar(1 / sp).lerp(fwd, Math.min(1, align * dt)).normalize(); j.vel.copy(nd).multiplyScalar(sp); }
  const ab = j.throttle > 0.95, thrust = j.throttle * TOP_MIL + (ab ? TOP_AB - TOP_MIL : 0);
  const drag = DRAG * sp * sp * (j.gear ? 1.8 : 1) * (c.brake ? 2.6 : 1) + Math.abs(c.pitch) * 0.016 * sp * eff;
  const vd = sp > 1 ? _w.copy(j.vel).multiplyScalar(1 / sp) : fwd;
  j.vel.addScaledVector(fwd, thrust * dt).addScaledVector(vd, -Math.min(sp / dt, drag) * dt);
  j.vel.y -= G * dt;
  const lift = Math.min(1, Math.max(0, (sp - 45) / 45));
  j.vel.addScaledVector(up, G * lift * Math.max(0, up.y) * dt);
  // ground cushion: with the gear down close over the ground the sink rate eases off (a gentle flare)
  { const ag = j.y - GEAR_H - Math.max(heightAt(j.x, j.z), WATER); if (j.gear && ag < 25 && sp < 140 && sp > 58) j.vel.y = Math.max(j.vel.y, -(2.5 + ag * 0.3)); }
  if (!j.gear && j.autoGear !== false && sp < 125 && j.vel.y < -0.5 && j.y - Math.max(heightAt(j.x, j.z), WATER) < 120) { j.gear = true; if (j.pilot?.isPlayer) jcfg.msg?.('Gear down', 1); }
  const ox = j.x, oy = j.y, oz = j.z;
  j.x += j.vel.x * dt; j.y += j.vel.y * dt; j.z += j.vel.z * dt;
  if (j.y > 4500) { j.y = 4500; j.vel.y = Math.min(0, j.vel.y); }
  const gy = Math.max(heightAt(j.x, j.z), WATER);
  // touching down: gear out, gentle, wings level, nose not too high, on dry ground
  if (j.y - GEAR_H <= gy) {
    const fe = fwdOf(j, new THREE.Vector3()), pitch = Math.asin(Math.max(-1, Math.min(1, fe.y))), rl = Math.atan2(-rightOf(j).y, upOf(j).y);
    const ok = j.gear && j.vel.y > -10 && Math.abs(rl) < 0.6 && pitch > -0.2 && pitch < 0.4 && sp < 140 && heightAt(j.x, j.z) > WATER + 0.5;
    if (!ok) { jcfg.debug?.('touch p' + pitch.toFixed(2) + ' r' + rl.toFixed(2) + ' g' + j.gear, j); return 'crash'; }
    j.y = gy + GEAR_H; j.vel.y = 0; j.onGround = true; j.yaw = Math.atan2(-fe.x, -fe.z); j.pitch = Math.max(0, pitch);
    return 'land';
  }
  if (j.y - gy < 60 && segment(ox, oy, oz, j.x, j.y, j.z)) { jcfg.debug?.('air-hit', j); return 'crash'; }
  return null;
}
// on the ground: rolling on the wheels, steering with rudder and roll keys, rotating at take-off speed
function roll(j, dt) {
  const c = j.ctl; let sp = j.vel.length() * Math.sign(fwdOf(j).dot(j.vel) || 1);
  j.yaw ??= Math.atan2(-fwdOf(j).x, -fwdOf(j).z); j.pitch ??= 0;
  const thrust = j.throttle * TOP_MIL + (j.throttle > 0.95 ? TOP_AB - TOP_MIL : 0);
  sp += (thrust - DRAG * sp * Math.abs(sp) * 1.8 - Math.sign(sp) * (c.brake ? 7 : 0.25)) * dt;
  if (c.brake && Math.abs(sp) < 0.5 && j.throttle < 0.05) sp = 0;
  sp = Math.max(-2, sp);
  const steer = (c.yaw || c.roll) * Math.min(1, Math.abs(sp) / 6) * (Math.abs(sp) > 40 ? 0.08 : 0.5);
  j.yaw -= steer * dt * Math.sign(sp || 1);
  // rotate: the nose comes up with back stick past 72 m/s; airborne past 80 with the nose up
  if (sp > 72 && c.pitch > 0.1) j.pitch = Math.min(0.24, j.pitch + c.pitch * 0.35 * dt); else j.pitch = Math.max(0, j.pitch - 0.3 * dt);
  j.q.setFromEuler(_e.set(j.pitch, j.yaw, 0));
  const f = fwdOf(j); j.vel.set(-Math.sin(j.yaw), 0, -Math.cos(j.yaw)).multiplyScalar(sp);
  j.x += j.vel.x * dt; j.z += j.vel.z * dt;
  const gy = heightAt(j.x, j.z); j.y = gy + GEAR_H;
  if (sp > 78 && j.pitch > 0.1) { j.onGround = false; j.vel.copy(f).multiplyScalar(sp); j.vel.y += 2; j.y += 0.3; j.yaw = j.pitch = undefined; }
  // off the runway at speed, or into water
  if (gy < WATER + 0.3 || (Math.abs(sp) > 30 && Math.abs(gy - heightAt(j.x + j.vel.x * 0.3, j.z + j.vel.z * 0.3)) > 1.5)) { jcfg.debug?.('ground', j); return 'crash'; }
  if (Math.abs(sp) > 2 && segment(j.x, j.y - 0.5, j.z, j.x + j.vel.x * dt * 2, j.y - 0.5, j.z + j.vel.z * dt * 2)) { jcfg.debug?.('hit', j, segment(j.x, j.y - 0.5, j.z, j.x + j.vel.x * dt * 2, j.y - 0.5, j.z + j.vel.z * dt * 2)); return 'crash'; }
  return null;
}

// ---------- getting in and out
export function nearestJet(a, range = 7) {
  let best = null, bd = range;
  for (const j of jets) { if (!j.alive || j.pilot || j.team !== a.team || !j.onGround || j.vel.length() > 2) continue; const d = Math.hypot(j.x - a.p.x, j.z - a.p.z); if (d < bd) { bd = d; best = j; } }
  return best;
}
export function enterJet(a, j) {
  if (!j.alive || j.pilot || a.veh) return false;
  if (a.jet) leaveJet(a, 'quiet');
  j.pilot = a; a.jet = j; j.lock = null; j.lockT = 0;
  if (j.onGround && j.throttle < 0.05) sfx('jetstart', { at: { x: j.x, y: j.y, z: j.z } });
  a.body.root.visible = false;
  if (!j.onGround) j.throttle = Math.max(j.throttle, 0.7);
  return true;
}
// how: 'out' (stopped on the ground), 'eject' (by parachute), 'quiet' (teardown)
export function leaveJet(a, how = 'out') {
  const j = a.jet; if (!j) return false;
  j.pilot = null; a.jet = null; j.firing = false; j.cvoice?.set(false);
  a.body.root.visible = !a.isPlayer;
  const p = a.p;
  if (how === 'quiet') return true;
  if (how === 'eject') { const u = upOf(j); p.x = j.x + u.x * 4; p.z = j.z + u.z * 4; p.y = j.y + Math.max(2, u.y * 6); p.vx = j.vel.x * 0.15; p.vz = j.vel.z * 0.15; p.vy = 8; p.chute = true; p.onGround = false; if (!j.onGround) j.throttle = 0.3; }
  else { sfx('jetdown', { at: { x: j.x, y: j.y, z: j.z } }); const r = rightOf(j); p.x = j.x - r.x * 4; p.z = j.z - r.z * 4; p.y = heightAt(p.x, p.z); p.vx = p.vz = p.vy = 0; p.onGround = true; j.throttle = 0; }
  p.stance = 'stand'; p.h = 1.8; p.eye = 1.64;
  return true;
}
function poseCrew(j) { const a = j.pilot; if (!a) return; if (!a.alive) { leaveJet(a, 'quiet'); return; } const p = a.p; p.x = j.x; p.y = j.y - 0.6; p.z = j.z; p.vx = p.vz = p.vy = 0; a.body.root.position.set(j.x, j.y - 0.6, j.z); }

// ---------- damage
function hurtJet(j, dmg, by) {
  if (!j.alive || NETF.client || dmg <= 0) return;
  j.hp -= dmg; if (by) j.last = by;
  if (j.hp <= 0) destroyJet(j);
}
export function destroyJet(j, why) {
  if (!j.alive) return;
  jcfg.debug?.('destroy:' + (why || 'shot') + ':' + (j.last?.name || '') + ':oob' + j.oob.toFixed(1), j);
  j.alive = false; j.hp = 0; j.deadT = 0; j.throttle = 0; j.firing = false;
  explosionFx(j.x, j.y, j.z, 4); sfx('boom', { x: j.x, y: j.y, z: j.z, big: 4, kind: 'vehicle' }); jcfg.fx('jet', j.x, j.y, j.z);
  const a = j.pilot;
  if (a) { leaveJet(a, 'quiet'); if (!NETF.client) damage(a, { zone: 'chest', dmg: 900, explosive: true, jet: true, attacker: why === 'crash' ? null : j.last, weapon: why === 'crash' ? 'Crashed' : 'Jet shot down', dist: 0, x: j.x, y: j.y, z: j.z }); }
  if (j.last && !NETF.client) jcfg.onKill?.(j, j.last);
  j.body.traverse(o => { if (o.isMesh) o.material = wreckMat; }); j.flame.visible = false; for (const s of j.stores) s.clear();
  if (j.onGround || agl(j) < 3) j.fire = burn(j.x, j.y - 1, j.z, 2.2, 45);
  j.voice?.stop(); j.voice = null; j.cvoice?.stop(); j.cvoice = null;
}
const wreckMat = new THREE.MeshStandardMaterial({ color: 0x2a2622, roughness: 1 });
// bullets and blasts reach jets through hitreg, alongside the 4x4s
const SPH = [[0, 0.45, -6.2, 0.8], [0, 0.5, -3.6, 1.2], [0, 0.4, -0.5, 1.7], [0, 0.4, 3, 1.7], [0, 0.4, 6.2, 1.1], [3.3, 0.25, 2.2, 1.6], [-3.3, 0.25, 2.2, 1.6], [0, 1.9, 5.6, 1.1]];
function rayJets(ax, ay, az, bx, by, bz, shooter) {
  let best = null; const dx = bx - ax, dy = by - ay, dz = bz - az, L2 = dx * dx + dy * dy + dz * dz; if (L2 < 1e-9) return null;
  for (const j of jets) {
    if (!j.alive || (shooter && j.pilot === shooter)) continue;
    const mx = (ax + bx) / 2 - j.x, my = (ay + by) / 2 - j.y, mz = (az + bz) / 2 - j.z, half = Math.sqrt(L2) / 2 + 9;
    if (mx * mx + my * my + mz * mz > half * half) continue;
    for (const [sx, sy, sz, r] of SPH) {
      const c = _v.set(sx, sy, sz).applyQuaternion(j.q); const cx = j.x + c.x, cy = j.y + c.y, cz = j.z + c.z;
      const fx = ax - cx, fy = ay - cy, fz = az - cz, B = fx * dx + fy * dy + fz * dz, CC = fx * fx + fy * fy + fz * fz - r * r, D = B * B - L2 * CC;
      if (D < 0) continue; const t = (-B - Math.sqrt(D)) / L2;
      if (t >= 0 && t <= 1 && (!best || t < best.t)) { const x = ax + dx * t, y = ay + dy * t, z = az + dz * t, l = Math.hypot(x - cx, y - cy, z - cz) || 1; best = { t, x, y, z, nx: (x - cx) / l, ny: (y - cy) / l, nz: (z - cz) / l, v: j }; }
    }
  }
  return best;
}
const vRay = VEH.ray, vHit = VEH.hit, vBlast = VEH.blast;
VEH.ray = (...a) => { const v = vRay?.(...a), j = rayJets(...a); return !v ? j : !j ? v : j.t < v.t ? j : v; };
VEH.hit = (v, cal, owner) => { if (v.isJet) { if (owner && owner.team === v.team) return; hurtJet(v, cal.dmg * cal.pen * 0.12, owner); } else vHit?.(v, cal, owner); };
VEH.blast = (x, y, z, R, D, owner, kind, direct, wh) => {
  vBlast?.(x, y, z, R, D, owner, kind, direct, wh);
  for (const j of jets) { if (!j.alive || (owner && owner.team === j.team)) continue; const d = Math.max(0, Math.hypot(j.x - x, j.y - y, j.z - z) - 3); const RR = wh ? Math.min(R, wh.lethal * 2 + 6) : R; if (d < RR) hurtJet(j, D * (wh ? wh.vehMul : 1) * 1.6 * Math.pow(1 - d / RR, 1.2) + (direct === j ? 500 : 0), owner); }
};

// ------------------------------------------------------------------ weapons
export const SEL = ['GUN', 'AIM-120', 'GBU-12'];
export const count = (j, k) => j.st.filter(s => s === k).length;
// the cannon: 55 rounds a second while the trigger is held; every 4th round explodes
function gunStep(j, dt, trigger) {
  const on = trigger && j.gun > 0 && j.alive;
  j.gunT = on ? j.gunT - dt : Math.max(0, j.gunT - dt);
  if (on !== j.firing) { j.firing = on; }
  if (!on) return 0;
  let n = 0; const fwd = fwdOf(j, new THREE.Vector3()), up = upOf(j, new THREE.Vector3()), right = rightOf(j, new THREE.Vector3());
  while (j.gunT <= 0 && j.gun > 0) {
    j.gunT += 60 / GUN.rpm; j.gun--; j.gunN++; n++;
    // the gun sits left of the cockpit, a hair below the nose line; 6 mrad of dispersion
    const o = new THREE.Vector3(j.x, j.y, j.z).addScaledVector(right, -0.9).addScaledVector(up, 0.4).addScaledVector(fwd, 6.2).addScaledVector(j.vel, dt * 0.5);
    const d = fwd.clone().addScaledVector(right, (Math.random() - .5) * 0.012).addScaledVector(up, (Math.random() - .5) * 0.012 + 0.006).normalize();
    // the shell leaves at the jet's speed plus its own
    const sp = j.vel.length(); fireBullet(j.pilot, o, d.multiplyScalar(1).addScaledVector(j.vel, 1 / GUN.v0).normalize(), sp > 1 ? { ...GUN, v0: GUN.v0 + sp * 0.9 } : GUN, { tracer: j.gunN % 3 === 0, he: j.gunN % GUN.he === 0 });
  }
  return n;
}
export const pilotGun = (j, dt, trigger) => gunStep(j, dt, trigger);
bhooks.onHE = (b, x, y, z) => { warheadBlast(x, y, z, HEI_WH, b.shooter, GUN.name, 'ground'); };
// radar lock: the enemy jet nearest the nose within 35 degrees and 9 km, held for 1.2 s
function lockStep(j, dt) {
  const gun = j.sel === 0; if (j.sel === 2 || (j.sel === 1 && !count(j, 'aim'))) { j.lock = null; j.lockT = 0; return; }
  const f = fwdOf(j, new THREE.Vector3());
  let best = null, bs = gun ? 0.7 : 0.82;
  for (const t of jets) { if (t === j || !t.alive || t.team === j.team || t.onGround) continue; const dx = t.x - j.x, dy = t.y - j.y, dz = t.z - j.z, d = Math.hypot(dx, dy, dz); if (d > (gun ? 3000 : 9000) || d < (gun ? 50 : 300)) continue; const c = (dx * f.x + dy * f.y + dz * f.z) / d; if (c > bs) { bs = c; best = t; } }
  if (best !== j.lock) { j.lock = best; j.lockT = 0; } else if (best) j.lockT += dt;
}
export const locked = j => j.lock && j.lockT >= 1.2;
export function gunLead(j, t) {
  const v0 = GUN.v0, R = new THREE.Vector3(t.x - j.x, t.y - j.y, t.z - j.z), V = new THREE.Vector3().copy(t.vel).sub(j.vel);
  const a = V.dot(V) - v0 * v0, b = 2 * R.dot(V), c = R.dot(R), disc = b * b - 4 * a * c; if (disc < 0) return null;
  const tt = Math.max((-b - Math.sqrt(disc)) / (2 * a), (-b + Math.sqrt(disc)) / (2 * a)); if (!(tt > 0) || tt > 4) return null;
  const d = R.addScaledVector(V, tt).multiplyScalar(1 / (v0 * tt)); d.y += 0.5 * G * tt / v0; // aim a little high for the drop
  return { dir: d.normalize(), t: tt };
}
function newShot(s) { s.id = s.id || nextSid++; s.t = 0; s.mesh = shotMesh(s.k); shots.push(s); return s; }
function shotMesh(k) {
  if (k === 'f' || k === 'c') { const m = new THREE.Mesh(flareGeo, flareMat); scene.add(m); return m; }
  const m = storeMesh(k === 'b' ? 'gbu' : 'aim'); scene.add(m); return m;
}
const flareGeo = new THREE.SphereGeometry(0.6, 8, 6), flareMat = new THREE.MeshBasicMaterial({ color: 0xfff0c0, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
function killShot(s) { scene.remove(s.mesh); const i = shots.indexOf(s); if (i >= 0) shots.splice(i, 1); }
// fire an AIM-120 at what the radar holds (host)
export function fireMissile(j, tgt, from) {
  const k = j.st.lastIndexOf('aim'); if (k < 0) return false;
  j.st[k] = null; showStores(j);
  const f = fwdOf(j, new THREE.Vector3()), o = from || new THREE.Vector3(j.x, j.y - 0.8, j.z).addScaledVector(rightOf(j, new THREE.Vector3()), STATIONS[k]);
  newShot({ k: 'm', x: o.x, y: o.y, z: o.z, vx: j.vel.x, vy: j.vel.y - 3, vz: j.vel.z, tgt, owner: j.pilot, team: j.team, from: j });
  sfx('rocket', { at: o, vol: 1 });
  if (tgt) tgt.warn = 3;
  return true;
}
export function fireSAM(x, y, z, team, tgt) {
  newShot({ k: 'm', x, y, z, vx: 0, vy: 60, vz: 0, tgt, owner: null, team, sam: true });
  sfx('rocket', { at: { x, y, z } }); tgt.warn = 3;
}
// drop a GBU-12; it steers for the launching jet's laser spot if there is one
export function dropBomb(j) {
  const k = j.st.indexOf('gbu'); if (k < 0) return false;
  j.st[k] = null; showStores(j);
  const o = new THREE.Vector3(j.x, j.y - 1, j.z).addScaledVector(rightOf(j, new THREE.Vector3()), STATIONS[k]);
  newShot({ k: 'b', x: o.x, y: o.y, z: o.z, vx: j.vel.x, vy: j.vel.y - 1, vz: j.vel.z, owner: j.pilot, team: j.team, from: j });
  return true;
}
// Countermeasures. Flares (X) are hot: they pull heat-seeking missiles (the SAMs) away. Chaff (Z) is a cloud of foil:
// it pulls radar missiles (AIM-120s) away. Each press fires a salvo of 4; the closer the missile, the better it works,
// and the wrong kind still has a small chance. A missile that's been fooled chases the decoy and is gone.
export function dropFlares(j) { return countermeasure(j, 'f'); }
export function dropChaff(j) { return countermeasure(j, 'c'); }
function countermeasure(j, k) {
  const key = k === 'f' ? 'flares' : 'chaff', tk = k + 'T';
  if (j[key] <= 0 || (j[tk] || 0) > 0) return false;
  const n = Math.min(4, j[key]); j[key] -= n; j[tk] = 0.35;
  const r = rightOf(j, new THREE.Vector3()), u = upOf(j, new THREE.Vector3()), made = [];
  for (let i = 0; i < n; i++) {
    const s = i % 2 ? 1 : -1, sp = k === 'f' ? 28 + i * 6 : 12, dn = k === 'f' ? 10 : 4;
    made.push(newShot({ k, x: j.x - u.x, y: j.y - u.y, z: j.z - u.z, vx: j.vel.x * 0.55 + r.x * s * sp - u.x * dn, vy: j.vel.y * 0.55 + r.y * s * sp - u.y * dn - (k === 'f' ? 4 : 1), vz: j.vel.z * 0.55 + r.z * s * sp - u.z * dn, team: j.team, from: j, delay: i * 0.08 }));
  }
  if (!NETF.client) for (const m of shots) {
    if (m.k !== 'm' || m.tgt !== j || m.decoy) continue;
    const d = Math.hypot(m.x - j.x, m.y - j.y, m.z - j.z); if (d > 4500) continue;
    const right = (k === 'f') === !!m.sam, near = d < 1500 ? 1 : d < 3000 ? 0.75 : 0.45;
    if (Math.random() < (right ? 0.7 : 0.12) * near) m.decoy = made[Math.floor(Math.random() * made.length)];
  }
  return true;
}
const _p = new THREE.Vector3();
function updateShots(dt) {
  for (const s of [...shots]) {
    s.t += dt;
    if (s.k === 'f') { // a flare: a white-hot ball burning 5 s with a smoke trail
      s.vy -= G * dt * 0.35; s.vx *= 1 - dt * 0.7; s.vz *= 1 - dt * 0.7; s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt;
      if (Math.random() < dt * 45) puff(s.x, s.y, s.z, 0xe6e2da, 1.4 + s.t * 0.4, 3.5, 0, 0.6, 0, false, 1.6);
      s.mesh.visible = s.t > (s.delay || 0); s.mesh.scale.setScalar(1.3 + Math.random() * 0.6); s.mesh.position.set(s.x, s.y, s.z);
      if (s.t > 5) killShot(s); continue;
    }
    if (s.k === 'c') { // chaff: a glittering grey cloud, spreading and drifting down for 6 s
      s.vy -= G * dt * 0.08; s.vx *= 1 - dt * 2.2; s.vz *= 1 - dt * 2.2; s.vy *= 1 - dt * 1.5; s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt;
      if (s.t > (s.delay || 0) && Math.random() < dt * 14) puff(s.x + (Math.random() - .5) * 6, s.y + (Math.random() - .5) * 4, s.z + (Math.random() - .5) * 6, Math.random() < 0.3 ? 0xf0f0f0 : 0xa8acb0, 3 + s.t * 1.2, 4, 0, -0.5, 0, false, 1.4);
      s.mesh.visible = false; if (s.t > 6) killShot(s); continue;
    }
    if (s.k === 'm') missileStep(s, dt); else bombStep(s, dt);
  }
}
// an AIM-120: boost, then sustain, proportional navigation, proximity fuse
function missileStep(s, dt) {
  const sp = Math.hypot(s.vx, s.vy, s.vz) || 1;
  const acc = s.t < 1.6 ? 300 : s.t < 6 ? 70 : 0, drag = 0.00006 * sp * sp;
  const tg = s.decoy && shots.includes(s.decoy) ? s.decoy : s.tgt && s.tgt.alive ? s.tgt : null;
  let ax = 0, ay = 0, az = 0;
  if (tg && s.t > 0.3) {
    const rx = tg.x - s.x, ry = tg.y - s.y, rz = tg.z - s.z, R = Math.hypot(rx, ry, rz) || 1;
    const tvx = tg.vel ? tg.vel.x : tg.vx, tvy = tg.vel ? tg.vel.y : tg.vy, tvz = tg.vel ? tg.vel.z : tg.vz;
    const tgo = R / Math.max(200, sp + 100), px = rx + tvx * tgo * 0.9, py = ry + tvy * tgo * 0.9, pz = rz + tvz * tgo * 0.9, pl = Math.hypot(px, py, pz) || 1;
    // steer the velocity towards the lead point, limited to 30 g
    const wx = px / pl * sp - s.vx, wy = py / pl * sp - s.vy, wz = pz / pl * sp - s.vz, wl = Math.hypot(wx, wy, wz) || 1, lim = Math.min(300, wl * 4);
    ax = wx / wl * lim; ay = wy / wl * lim; az = wz / wl * lim;
    if (R < 18 && !NETF.client) return explodeMissile(s, tg);
  }
  s.vx += (s.vx / sp * (acc - drag) + ax) * dt; s.vy += (s.vy / sp * (acc - drag) + ay - (tg ? 0 : G)) * dt; s.vz += (s.vz / sp * (acc - drag) + az) * dt;
  const ox = s.x, oy = s.y, oz = s.z;
  s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt;
  if (Math.random() < dt * 40) puff(s.x - s.vx * 0.01, s.y - s.vy * 0.01, s.z - s.vz * 0.01, s.t < 6 ? 0xe8e4dc : 0xb8b4ac, 0.8, s.t < 6 ? 3 : 1.5, 0, 0.3, 0);
  s.mesh.position.set(s.x, s.y, s.z); s.mesh.lookAt(_p.set(s.x + s.vx, s.y + s.vy, s.z + s.vz)); s.mesh.rotateY(Math.PI);
  if (NETF.client) { if (s.t > 30) killShot(s); return; }
  if (s.t > 30 || (s.t > 8 && sp < 150) || s.y < heightAt(s.x, s.z) || segment(ox, oy, oz, s.x, s.y, s.z)) explodeMissile(s, null);
}
function explodeMissile(s, tg) {
  killShot(s); explosionFx(s.x, s.y, s.z, 1.6); sfx('boom', { x: s.x, y: s.y, z: s.z, big: 1.6, kind: 'rocket' }); jcfg.fx('missile', s.x, s.y, s.z);
  for (const j of jets) { if (!j.alive || j.team === s.team) continue; const d = Math.hypot(j.x - s.x, j.y - s.y, j.z - s.z); if (d < 30) hurtJet(j, d < 10 ? 1100 : 1100 * (1 - (d - 10) / 20), s.owner); }
  if (s.y - heightAt(s.x, s.z) < 8) warheadBlast(s.x, s.y, s.z, { r: 14, lethal: 5, dmg: 300, kind: 'rocket', big: 1.6, vehMul: 1, veh: 300 }, s.owner, s.sam ? 'SAM' : 'AIM-120', 'ground');
}
// a GBU-12: falls with drag; with a laser spot it glides to it (bang-bang canards, about 2.5 g), 1.1 m CEP
function bombStep(s, dt) {
  const sp = Math.hypot(s.vx, s.vy, s.vz) || 1, drag = 0.00012 * sp * sp;
  s.vx -= s.vx / sp * drag * dt; s.vy -= (s.vy / sp * drag + G) * dt; s.vz -= s.vz / sp * drag * dt;
  const spot = s.from?.spi;
  if (spot && s.t > 0.8) {
    s.ox ??= (Math.random() - .5) * 2.2; s.oz ??= (Math.random() - .5) * 2.2;
    // a moving spot: lead it by how it has been moving
    s.sAcc = (s.sAcc || 0) + dt;
    if (s.lastSX !== undefined && (spot.x !== s.lastSX || spot.z !== s.lastSZ)) { const k = Math.min(1, s.sAcc * 3); s.svx = (s.svx || 0) + ((spot.x - s.lastSX) / s.sAcc - (s.svx || 0)) * k; s.svz = (s.svz || 0) + ((spot.z - s.lastSZ) / s.sAcc - (s.svz || 0)) * k; s.sAcc = 0; }
    const R0 = Math.hypot(spot.x - s.x, spot.y - s.y, spot.z - s.z), tg = R0 / Math.max(60, sp), lx = Math.max(-40, Math.min(40, (s.svx || 0) * tg * 0.8)), lz = Math.max(-40, Math.min(40, (s.svz || 0) * tg * 0.8));
    const ax = spot.x + s.ox + lx - s.x, az = spot.z + s.oz + lz - s.z, ay = spot.y - s.y, R = Math.hypot(ax, ay, az) || 1;
    const wx = ax / R * sp - s.vx, wy = ay / R * sp - s.vy, wz = az / R * sp - s.vz, wl = Math.hypot(wx, wy, wz) || 1, lim = Math.min(30, wl * 2);
    s.vx += wx / wl * lim * dt; s.vy += wy / wl * lim * dt; s.vz += wz / wl * lim * dt;
    s.lastSX = spot.x; s.lastSZ = spot.z;
  }
  const ox = s.x, oy = s.y, oz = s.z;
  s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt;
  s.mesh.position.set(s.x, s.y, s.z); s.mesh.lookAt(_p.set(s.x + s.vx, s.y + s.vy, s.z + s.vz)); s.mesh.rotateY(Math.PI);
  if (NETF.client) { if (s.t > 60) killShot(s); return; }
  const gy = Math.max(heightAt(s.x, s.z), WATER);
  const hit = s.y <= gy ? { x: s.x, y: gy, z: s.z } : segment(ox, oy, oz, s.x, s.y, s.z);
  if (hit || s.t > 60) { killShot(s); bombBlast(hit ? hit.x : s.x, hit ? hit.y : s.y, hit ? hit.z : s.z, s.vx, s.vz, s.owner); }
}
// a 500 lb bomb going off: the blast code does the round zones; on top of that the fragment pattern is an
// 80 x 30 m ellipse along the bomb's path (deadly), soft vehicles go inside 20 m, and everyone to 250 m is shaken
export function bombBlast(x, y, z, vx, vz, owner) {
  jcfg.fx('bomb', x, y, z);
  bombFx(x, y, z); sfx('boom', { x, y, z, big: 7, kind: 'rocket' });
  warheadBlast(x, y, z, { ...GBU_WH, big: 0 }, owner, 'GBU-12', 'ground');
  const h = Math.hypot(vx, vz) || 1, ux = vx / h, uz = vz / h;
  for (const a of actors) {
    if (!a.alive || a.jet) continue;
    const dx = a.p.x - x, dz = a.p.z - z, d = Math.hypot(dx, dz), along = dx * ux + dz * uz, across = -dx * uz + dz * ux;
    if (d < 250) { a.supp = Math.min(1, (a.supp || 0) + (1 - d / 250)); if (a.isPlayer) thooks.onConcuss?.(Math.max(0, 1 - d / 250) * 0.9, x, z); }
    if (owner && owner.team === a.team && a !== owner) continue;
    if ((along / 40) ** 2 + (across / 15) ** 2 < 1 && !segment(x, y + 1, z, a.p.x, a.p.y + 1, a.p.z)) damage(a, { zone: 'chest', dmg: 600, explosive: true, attacker: owner, weapon: 'GBU-12', dist: d, dir: { x: dx / (d || 1), y: 0.4, z: dz / (d || 1) }, x: a.p.x, y: a.p.y + 1, z: a.p.z });
  }
  for (const v of vehicles) if (v.alive && Math.hypot(v.x - x, v.z - z) < 20 && !(owner && owner.team === v.team)) VEH.hit?.(v, { dmg: 5000, pen: 1 }, owner);
}

// where a bomb released now would land (no guidance), and whether a guided one could reach the laser spot
export function bombSolution(j) {
  let x = j.x, y = j.y - 1, z = j.z, vx = j.vel.x, vy = j.vel.y, vz = j.vel.z, t = 0;
  for (let k = 0; k < 400; k++) { const sp = Math.hypot(vx, vy, vz) || 1, dr = 0.00012 * sp * sp; vx -= vx / sp * dr * 0.1; vy -= (vy / sp * dr + G) * 0.1; vz -= vz / sp * dr * 0.1; x += vx * 0.1; y += vy * 0.1; z += vz * 0.1; t += 0.1; if (y <= Math.max(heightAt(x, z), WATER)) break; }
  const out = { x, y: Math.max(heightAt(x, z), WATER), z, t, inRange: false };
  if (j.spi) { const miss = Math.hypot(j.spi.x - x, j.spi.z - z), reach = 120 + t * t * 9; out.miss = miss; out.inRange = miss < reach && t > 3; }
  return out;
}
// where a ray from o along d meets the ground (the targeting pod)
export function groundHit(o, d, max = 14000) {
  let prev = 0;
  for (let t = 20; t < max; t += Math.max(20, t * 0.02)) {
    const x = o.x + d.x * t, y = o.y + d.y * t, z = o.z + d.z * t;
    if (y <= Math.max(heightAt(x, z), WATER)) {
      let lo = prev, hi = t; for (let k = 0; k < 14; k++) { const m = (lo + hi) / 2; if (o.y + d.y * m <= Math.max(heightAt(o.x + d.x * m, o.z + d.z * m), WATER)) hi = m; else lo = m; }
      const x2 = o.x + d.x * hi, z2 = o.z + d.z * hi; return new THREE.Vector3(x2, Math.max(heightAt(x2, z2), WATER), z2);
    }
    prev = t;
  }
  return null;
}

// ------------------------------------------------------------------ the frame
let respawnT = new Map();
export function updateJets(dt) {
  const me = jcfg.me(), client = NETF.client, L = listenerPos();
  for (const j of [...jets]) {
    if (!j.alive) {
      j.deadT += dt;
      // a wreck in the air falls and burns; on the ground it stays a while, then a new jet is rolled out
      if (!j.onGround && j.y > heightAt(j.x, j.z) + 1) { j.vel.y -= G * dt; j.x += j.vel.x * dt; j.y += j.vel.y * dt; j.z += j.vel.z * dt; rotLocal(j, 1, 0, 0.3, dt * 1.2); place(j); if (Math.random() < dt * 20) puff(j.x, j.y, j.z, 0x1e1c1a, 3, 4, 0, 1, 0); if (j.y <= heightAt(j.x, j.z) + 1) { j.onGround = true; explosionFx(j.x, j.y, j.z, 3); sfx('boom', { x: j.x, y: j.y, z: j.z, big: 3, kind: 'vehicle' }); j.fire = burn(j.x, j.y, j.z, 2, 40); } }
      if (!client && j.deadT > 60) { const f = fieldOf(j.team), slot = j.slot; removeJet(j); if (f && slot < 2) respawnT.set(f.team + slot, 30); } // bought jets aren't replaced
      continue;
    }
    j.fT = Math.max(0, (j.fT || 0) - dt); j.cT = Math.max(0, (j.cT || 0) - dt); j.warn = Math.max(0, (j.warn || 0) - dt);
    const mine = j.pilot === me && me;
    const sim = mine || (!client && !(j.pilot && j.pilot.remote));
    if (sim) {
      if (j.pilot?.ai && !client) pilotAI(j, dt);
      if (!j.pilot) { j.ctl.pitch = j.ctl.roll = j.ctl.yaw = 0; j.ctl.brake = true; j.throttle = j.onGround ? 0 : j.throttle; if (!j.onGround) instructor(j, _v.set(fwdOf(j).x, 0, fwdOf(j).z).normalize()); }
      const r = fly(j, dt);
      if (r === 'crash') { if (!client) destroyJet(j, 'crash'); else jcfg.send?.({ t: 'jet', a: 'crash' }); }
      else if (r === 'land' && j.pilot?.isPlayer) jcfg.msg?.('Touchdown', 1.2);
      // the map's edge: turn back
      const out = Math.max(Math.abs(j.x) - PLAYX, Math.abs(j.z) - PLAYZ);
      j.oob = out > 600 ? j.oob + dt : 0; if (out > 1800 || j.oob > 12) { if (!client) destroyJet(j, 'crash'); }
    } else if (j.net) follow(j, dt);
    else if (!j.onGround) { j.x += j.vel.x * dt; j.y += j.vel.y * dt; j.z += j.vel.z * dt; }
    j.idleT = j.pilot ? 0 : (j.idleT || 0) + dt;
    if (!client) { lockStep(j, dt); if (j.rearmT > 0 && (j.rearmT -= dt) <= 0) finishRearm(j); }
    else if (mine) lockStep(j, dt);
    place(j); poseCrew(j);
    // engine and cannon sound
    const d = Math.hypot(L.x - j.x, L.y - j.y, L.z - j.z);
    if (j.pilot || j.throttle > 0.05) { if (!j.voice) j.voice = jetVoice(); j.voice?.update(Math.max(0.15, j.throttle), j.throttle > 0.95 ? 1 : 0, Math.min(1, 500 / (120 + d)) * (mine ? 0.55 : 1), { x: j.x, y: j.y, z: j.z }, !!mine); }
    else if (j.voice) { j.voice.stop(); j.voice = null; }
    if (j.firing || j.cvoice) { if (!j.cvoice) j.cvoice = cannonVoice(); j.cvoice?.set(j.firing, Math.min(1, 900 / (200 + d)), { x: j.x, y: j.y, z: j.z }); }
    if (j.hp < 450 && Math.random() < dt * 12) puff(j.x, j.y, j.z + 0, j.hp < 200 ? 0x1e1c1a : 0x55504a, 1.4, 3, 0, 0.5, 0);
  }
  if (!client) {
    for (const [k, t] of respawnT) { const tt = t - dt; if (tt > 0) { respawnT.set(k, tt); continue; } respawnT.delete(k); const f = TEAMFIELDS.find(q => q.team === k[0]); if (!f) continue; const slot = +k.slice(1), p = parkSpot(f, slot); if (jets.some(q => q.alive && Math.hypot(q.x - p.x, q.z - p.z) < 25)) { respawnT.set(k, 10); continue; } const j = spawnJet(f.team, p.x, p.z, p.yaw); j.slot = slot; jcfg.feed?.(f.team, `A new jet is ready at ${f.name}`); }
    samSites(dt); updateFerry(dt);
  }
  updateShots(dt);
}
function follow(j, dt) {
  const n = j.net, k = Math.min(1, dt * 10);
  n.x += n.vx * dt; n.y += n.vy * dt; n.z += n.vz * dt;
  j.x += (n.x - j.x) * k; j.y += (n.y - j.y) * k; j.z += (n.z - j.z) * k;
  j.q.slerp(n.q, k); j.vel.set(n.vx, n.vy, n.vz);
}
// rearming: stopped on your own airfield; takes 10 s, and patches the jet up too
export function canRearm(j) { return j.alive && j.onGround && j.vel.length() < 2 && onOwnField(j) && j.rearmT <= 0; }
export function startRearm(j, lo) { if (!canRearm(j) || !LOADOUTS[lo]) return false; j.rearmT = 10; j.nextLo = lo; return true; }
function finishRearm(j) { j.lo = j.nextLo || j.lo; j.st = [...LOADOUTS[j.lo].st]; j.gun = JET.gun; j.flares = JET.flares; j.chaff = JET.chaff; j.hp = JET.hp; showStores(j); if (j.pilot?.isPlayer) jcfg.msg?.(`Rearmed · ${LOADOUTS[j.lo].name}`, 2); }
// anti-air sites (Operations) shoot at enemy jets that come within 2.5 km above 40 m
const samT = new Map();
function samSites(dt) {
  for (const s of jcfg.aa()) {
    const t = (samT.get(s.id) ?? 4) - dt; samT.set(s.id, t); if (t > 0) continue;
    const gy = heightAt(s.x, s.z), tgt = jets.filter(j => j.alive && !j.onGround && j.team !== s.team && agl(j) > 40 && Math.hypot(j.x - s.x, j.z - s.z) < 2500).sort((a, b) => Math.hypot(a.x - s.x, a.z - s.z) - Math.hypot(b.x - s.x, b.z - s.z))[0];
    if (!tgt) { samT.set(s.id, 1); continue; }
    fireSAM(s.x, gy + 4, s.z, s.team, tgt); samT.set(s.id, 16);
    jcfg.feed?.(tgt.team, `SAM launch from ${s.n}!`);
  }
}

// ------------------------------------------------------------------ the bot pilot
// takes off, climbs, hunts enemy jets, bombs or strafes what its side has seen, comes home when empty or hurt
const BP = new WeakMap();
function pilotAI(j, dt) {
  let b = BP.get(j); if (!b) BP.set(j, b = { st: 'parked', t: 0, tgt: null, gt: null, thinkT: 0, wp: 0, relT: 0 });
  b.t += dt; b.thinkT -= dt; j.bst = b.st;
  const c = j.ctl, f = fieldOf(j.team), alt = agl(j), sp = j.vel.length(), fwd = fwdOf(j, new THREE.Vector3());
  const aim = new THREE.Vector3(); let thr = 1;
  c.brake = false;
  const goTo = (x, y, z, lead = 0) => aim.set(x - j.x, y - j.y, z - j.z).normalize();
  if (j.onGround) {
    if (j.rearmT > 0) { j.throttle = 0; c.brake = true; c.pitch = c.roll = c.yaw = 0; return; }
    const empty = !count(j, 'aim') && !count(j, 'gbu') && j.gun < 60;
    // after landing: brake, taxi back to the parking spot, turn to face down the runway, rearm
    if (b.st === 'landed' || b.st === 'rtb') { j.throttle = 0; c.brake = true; c.pitch = c.roll = 0; c.yaw = 0; if (sp < 6) { b.st = 'taxi'; b.t = 0; } return; }
    if (b.st === 'taxi' && f) {
      const p = parkSpot(f, j.slot || 0), dx = p.x - j.x, dz = p.z - j.z, d = Math.hypot(dx, dz);
      const want = d > 14 ? Math.atan2(-dx, -dz) : p.yaw, have = Math.atan2(-fwd.x, -fwd.z);
      let e = want - have; while (e > Math.PI) e -= 2 * Math.PI; while (e < -Math.PI) e += 2 * Math.PI;
      c.yaw = Math.max(-1, Math.min(1, -e * 3)); c.roll = 0; c.pitch = 0;
      const vt = d > 14 ? Math.min(12, d * 0.4) : Math.abs(e) > 0.08 ? 3 : 0;
      j.throttle = sp < vt ? 0.12 : 0; c.brake = sp > vt + 1.5 || (vt === 0);
      if (vt === 0 && sp < 0.6) { b.st = 'parked'; b.t = 0; }
      if (b.t > 120) { b.st = 'parked'; b.t = 0; }
      return;
    }
    if ((empty || j.hp < 700) && canRearm(j)) { startRearm(j, count(j, 'gbu') || Math.random() < 0.6 ? 'strike' : 'mixed'); b.st = 'parked'; b.t = 0; return; }
    if (b.st === 'parked' && b.t < 3) { j.throttle = 0; c.brake = true; return; }
    // take off along the runway
    b.st = 'takeoff'; j.gear = true; j.throttle = 1;
    const hd = f ? f.dir : Math.sign(-fwd.x) || 1, posR = (j.z - (f ? f.z : j.z)) * hd, headR = fwd.z * hd;
    c.yaw = Math.max(-1, Math.min(1, -posR * 0.03 - headR * 3));
    c.roll = 0; c.pitch = sp > 74 ? 1 : 0; return;
  }
  if (j.gear && alt > 40) j.gear = false;
  // missiles coming: flares and a hard break
  const threat = shots.find(m => m.k === 'm' && m.tgt === j && Math.hypot(m.x - j.x, m.y - j.y, m.z - j.z) < 3000);
  if (threat) { if (threat.sam) dropFlares(j); else dropChaff(j); const tx = threat.x - j.x, tz = threat.z - j.z; aim.set(-tz, 0.1, tx).normalize(); if (aim.dot(fwd) < 0) aim.negate(); aim.y = 0.1; aim.normalize(); }
  else {
    if (b.thinkT <= 0) { b.thinkT = 2; think(j, b); }
    if (b.st === 'rtb') land(j, b, aim);
    else if (b.st === 'fight' && b.tgt?.alive && !b.tgt.onGround) {
      const t = b.tgt, d = Math.hypot(t.x - j.x, t.y - j.y, t.z - j.z), lead = Math.min(3, d / 900);
      goTo(t.x + t.vel.x * lead, t.y + t.vel.y * lead, t.z + t.vel.z * lead);
      j.sel = count(j, 'aim') && d > 1200 ? 1 : 0;
      if (j.sel === 1 && j.lock === t && locked(j) && (b.relT -= dt) <= 0 && shots.filter(m => m.k === 'm' && m.from === j && m.tgt === t).length < 1) { fireMissile(j, t); b.relT = 6; }
      const ang = Math.acos(Math.max(-1, Math.min(1, _v.set(t.x - j.x, t.y - j.y, t.z - j.z).normalize().dot(fwd))));
      gunStep(j, dt, j.sel === 0 && d < 1000 && ang < 0.03);
      if (d > 1500) thr = 1; else thr = 0.85;
    } else if (b.st === 'bomb' && b.gt) {
      const g = b.gt; j.sel = 2; j.spi = new THREE.Vector3(g.x, heightAt(g.x, g.z), g.z);
      const want = heightAt(g.x, g.z) + 1400; goTo(g.x, Math.max(want, j.y), g.z); aim.y = Math.max(-0.1, Math.min(0.25, (want - j.y) / 1500)); aim.normalize();
      const s = bombSolution(j);
      if (s.inRange && (b.relT -= dt) <= 0 && count(j, 'gbu')) { dropBomb(j); b.relT = 1.2; b.drops = (b.drops || 0) + 1; if (b.drops >= (g.n > 6 ? 2 : 1)) { b.st = 'egress'; b.t = 0; b.drops = 0; } }
      thr = 0.85;
    } else if (b.st === 'strafe' && b.gt) {
      const g = b.gt, gy = heightAt(g.x, g.z), d = Math.hypot(g.x - j.x, g.z - j.z);
      j.sel = 0;
      if (d > 3200 || b.pull) { goTo(g.x, gy + 900, g.z); aim.y = Math.max(-0.05, Math.min(0.2, (gy + 900 - j.y) / 1200)); aim.normalize(); if (b.pull && d > 2500) b.pull = false; }
      else { goTo(g.x, gy + 1, g.z); const ang = Math.acos(Math.max(-1, Math.min(1, aim.dot(fwd)))); gunStep(j, dt, d < 1400 && ang < 0.02); if (alt < 280 || d < 350) { b.pull = true; b.passes = (b.passes || 0) + 1; if (b.passes > 2) { b.st = 'egress'; b.t = 0; b.passes = 0; } } }
      thr = d < 3200 && !b.pull ? 0.55 : 0.9;
    } else {
      // patrol: a wide circle over the middle of the map on your side, 1,500 m up
      const cx = f ? (f.x0 + f.x1) / 2 * 0.35 : 0, cz = f ? f.z * 0.3 : 0, ang = b.t * 0.05 + j.id;
      let px = cx + Math.cos(ang) * 2200, pz = cz + Math.sin(ang) * 2200;
      // keep clear of the other side's anti-air
      for (const q of jcfg.aa()) if (q.team !== j.team) { const dx = px - q.x, dz = pz - q.z, dd = Math.hypot(dx, dz) || 1; if (dd < 3200) { px = q.x + dx / dd * 3200; pz = q.z + dz / dd * 3200; } }
      px = Math.max(-PLAYX + 600, Math.min(PLAYX - 600, px)); pz = Math.max(-PLAYZ + 600, Math.min(PLAYZ - 600, pz)); goTo(px, heightAt(px, pz) + 1500, pz); aim.y = Math.max(-0.15, Math.min(0.3, (heightAt(j.x, j.z) + 1500 - j.y) / 1500)); aim.normalize(); thr = 0.8;
      if (b.st === 'egress' && b.t > 12) b.st = 'patrol';
    }
  }
  // the ground comes first: no steep dives low down, and a hard pull-out if the ground is coming up
  if (b.st !== 'rtb') { const floor = alt < 500 ? 0 : alt < 1500 ? -0.35 : -0.7; if (aim.y < floor && !(b.st === 'strafe' && !b.pull)) { aim.y = floor; aim.normalize(); } }
  const look = 3 + sp / 90, minAlt = b.st === 'rtb' ? 30 : b.st === 'strafe' && !b.pull ? 90 : 250;
  let danger = false;
  for (const k of [0.4, 0.7, 1]) { const ax = j.x + j.vel.x * look * k, az = j.z + j.vel.z * look * k, ay = j.y + j.vel.y * look * k; if (ay < Math.max(heightAt(ax, az), WATER) + minAlt) danger = true; }
  if (danger || alt < minAlt * 0.6) b.recover = 2.5;
  if ((b.recover = (b.recover || 0) - dt) > 0 && b.st !== 'rtb') { aim.set(fwd.x, 0, fwd.z).normalize(); aim.y = 0.75; aim.normalize(); thr = 1; }
  if (j.y > 3800) { aim.y = Math.min(aim.y, -0.05); aim.normalize(); }
  instructor(j, aim);
  j.throttle += (thr - j.throttle) * Math.min(1, dt * 2);
  if (b.st !== 'rtb') j.gear = alt < 40;
}
function think(j, b) {
  const empty = !count(j, 'aim') && !count(j, 'gbu') && j.gun < 60;
  if (b.st === 'rtb') { if (!empty && j.hp > 450) {} else return; }
  if (empty || j.hp < 450) { b.st = 'rtb'; b.wp = 0; return; }
  // enemy jets in the air nearby
  const foe = jets.filter(t => t.alive && t.team !== j.team && !t.onGround && Math.hypot(t.x - j.x, t.z - j.z) < (count(j, 'aim') ? 8000 : 3000)).sort((p, q) => Math.hypot(p.x - j.x, p.z - j.z) - Math.hypot(q.x - j.x, q.z - j.z))[0];
  if (foe && (count(j, 'aim') || j.gun > 40)) { b.st = 'fight'; b.tgt = foe; return; }
  if (b.st === 'egress' && b.t < 10) return;
  if ((b.st === 'bomb' || b.st === 'strafe') && b.gt && b.t < 60) return;
  // something on the ground the side has seen, with no friendlies close to it
  const known = jcfg.known(j.team) || [];
  const clusters = known.map(k => ({ x: k.x, z: k.z, n: known.filter(o => Math.hypot(o.x - k.x, o.z - k.z) < 60).length + (k.veh ? 4 : 0) }))
    .filter(k => !actors.some(a => a.alive && a.team === j.team && !a.jet && Math.hypot(a.p.x - k.x, a.p.z - k.z) < 70))
    .sort((p, q) => q.n - p.n);
  const g = clusters[0];
  if (g && count(j, 'gbu')) { b.st = 'bomb'; b.gt = g; b.t = 0; b.relT = 0; return; }
  if (g && j.gun > 60 && g.n >= 2) { b.st = 'strafe'; b.gt = g; b.t = 0; b.pull = false; return; }
  if (b.st !== 'egress') b.st = 'patrol';
}
// coming home: a long final approach lined up with the runway, gear down, a gentle touchdown, then brakes
function land(j, b, aim) {
  const f = fieldOf(j.team); if (!f) return;
  // land towards the parking end (the approach then stays over the map), taxi back, turn round
  const d = -f.dir, th = d > 0 ? f.x0 + 150 : f.x1 - 150, gy = f.h;
  const W = [{ x: th - d * 4200, y: gy + 500, s: 160 }, { x: th - d * 2200, y: gy + 170, s: 115 }, { x: th - d * 300, y: gy + 18, s: 88 }, { x: th + d * 400, y: gy + GEAR_H, s: 70 }];
  if (b.wp === 0 && Math.hypot(j.x - W[0].x, j.z - f.z) < 1200) b.wp = 1;
  if (b.wp === 1 && (j.x - W[1].x) * d > 0) b.wp = 2;
  if (b.wp === 2 && (j.x - W[2].x) * d > 0) b.wp = 3;
  // a long way off and on the wrong side: go round to the start of the approach first
  if (b.wp === 0) { aim.set(W[0].x - j.x, W[0].y - j.y, f.z - j.z).normalize(); j.throttle = 0.8; return; }
  const w = W[b.wp];
  const ahead = (j.x - w.x) * d, look = Math.min(-400, ahead);
  aim.set(w.x + d * 400 - j.x, w.y - j.y, f.z - j.z).normalize();
  if (b.wp >= 2) { j.gear = true; aim.y = Math.max(-0.08, Math.min(0.02, aim.y)); aim.normalize(); }
  void look;
  const sp = j.vel.length(); j.throttle = Math.max(0, Math.min(1, j.throttle + (w.s - sp) * 0.02));
  j.ctl.brake = sp > w.s + 15;
  if (j.onGround) { b.st = 'landed'; j.throttle = 0; j.ctl.brake = true; }
}
// Operations: a bot respawning may go straight into a free jet of its side (one bot per jet)
export function botPilot(a) {
  const j = jets.find(q => q.alive && !q.pilot && q.team === a.team && q.onGround && q.rearmT <= 0 && q.vel.length() < 1 && !q.claimed);
  if (!j) return false;
  if (actors.some(o => o.isPlayer && o.team === a.team && o.alive && Math.hypot(o.p.x - j.x, o.p.z - j.z) < 150)) return false; // a human walking over to it gets it
  if ((j.idleT || 0) < 20) return false;
  spawnActor(a, j.x + 4, j.z, 0); enterJet(a, j); BP.delete(j);
  return true;
}
// the commander buys another jet: it lands at the airfield 45 s later. Up to 4 jets a side at once.
export const MAX_JETS = 4, JET_DELAY = 45;
const ferry = [];
export function orderJet(team) {
  const f = fieldOf(team); if (!f) return 'This map has no airfield for your side';
  const have = jets.filter(j => j.alive && j.team === team).length + ferry.filter(q => q.team === team).length + [...respawnT.keys()].filter(k => k[0] === team).length;
  if (have >= MAX_JETS) return `Your side already has ${MAX_JETS} jets (or they're on the way)`;
  ferry.push({ team, t: JET_DELAY }); return null;
}
function updateFerry(dt) {
  for (const q of [...ferry]) {
    if ((q.t -= dt) > 0) continue;
    const f = fieldOf(q.team); if (!f) { ferry.splice(ferry.indexOf(q), 1); continue; }
    let slot = -1; for (let k = 2; k < 8; k++) { const p = parkSpot(f, k); if (!jets.some(j => j.alive && j.team === q.team && j.slot === k) && !jets.some(j => j.alive && Math.hypot(j.x - p.x, j.z - p.z) < 25)) { slot = k; break; } }
    if (slot < 0) { q.t = 10; continue; }
    ferry.splice(ferry.indexOf(q), 1);
    const p = parkSpot(f, slot), j = spawnJet(q.team, p.x, p.z, p.yaw); j.slot = slot;
    jcfg.feed?.(q.team, `The jet the commander ordered is on the runway at ${f.name}`);
  }
}
export const jetsOnOrder = team => ferry.filter(q => q.team === team).map(q => Math.ceil(q.t));
export function freeJets(team) { return jets.filter(j => j.alive && !j.pilot && j.team === team && j.onGround && j.vel.length() < 1).length; }
export function jetFor(team) { return jets.find(j => j.alive && !j.pilot && j.team === team && j.onGround && j.vel.length() < 1); }

// ------------------------------------------------------------------ network
const r2 = x => Math.round(x * 100) / 100, r4 = x => Math.round(x * 10000) / 10000;
export const packJets = () => jets.map(j => [j.id, j.team, r2(j.x), r2(j.y), r2(j.z), r4(j.q.x), r4(j.q.y), r4(j.q.z), r4(j.q.w), r2(j.vel.x), r2(j.vel.y), r2(j.vel.z), Math.round(j.hp), j.pilot ? j.pilot.id : 0,
  (j.gear ? 1 : 0) | (j.onGround ? 4 : 0) | (j.alive ? 8 : 0), Math.round(j.throttle * 100), j.st.map(s => s === 'aim' ? 1 : s === 'gbu' ? 2 : 0).join(''), j.gun, j.flares, Math.ceil(j.rearmT), j.chaff]);
export const packShots = () => shots.map(s => [s.id, s.k, r2(s.x), r2(s.y), r2(s.z), r2(s.vx), r2(s.vy), r2(s.vz), s.tgt?.id || 0, s.sam ? 1 : 0, s.decoy ? 1 : 0]);
// joiner: mirror the host's jets; the one we fly is ours
export function applyJets(list, shotList, myActor, actorOf) {
  const seen = new Set();
  for (const e of list || []) {
    if (!Array.isArray(e) || e.length < 20) continue;
    const [id, team] = e; seen.add(id);
    let j = jets.find(q => q.id === id);
    const n = e.map((x, i) => i === 1 || i === 16 ? x : +x || 0);
    if (!j) { j = spawnJet(team === 'B' ? 'B' : 'A', n[2], n[4], 0, id); j.y = n[3]; j.q.set(n[5], n[6], n[7], n[8]); }
    const flags = n[14];
    if (!(flags & 8)) { if (j.alive) { j.vel.set(n[9], n[10], n[11]); destroyJet(j); } continue; }
    j.hp = n[12]; j.gun = n[17]; j.flares = n[18]; j.rearmT = n[19]; j.chaff = n[20] ?? j.chaff;
    const st = String(e[16] || ''); const want = [...st].map(c => c === '1' ? 'aim' : c === '2' ? 'gbu' : null);
    if (want.join() !== j.st.join()) { j.st = want; showStores(j); }
    const pid = n[13], pilot = pid ? actorOf(pid) : null;
    if (pilot !== j.pilot) { if (j.pilot) leaveJet(j.pilot, j.pilot !== myActor ? 'quiet' : j.onGround ? 'out' : 'eject'); if (pilot && pilot.alive) enterJet(pilot, j); }
    if (j.pilot !== myActor) {
      j.net ||= { q: new THREE.Quaternion() }; Object.assign(j.net, { x: n[2], y: n[3], z: n[4], vx: n[9], vy: n[10], vz: n[11] }); j.net.q.set(n[5], n[6], n[7], n[8]);
      j.gear = !!(flags & 1); j.onGround = !!(flags & 4); j.throttle = n[15] / 100;
    }
  }
  for (const j of [...jets]) if (!seen.has(j.id)) removeJet(j);
  const ss = new Set();
  for (const e of shotList || []) {
    const [id, k] = e; ss.add(id); let s = shots.find(q => q.id === id);
    if (!s) { s = newShot({ id, k, x: +e[2], y: +e[3], z: +e[4], vx: +e[5], vy: +e[6], vz: +e[7] }); s.t = 0; }
    else { s.x += (+e[2] - s.x) * 0.5; s.y += (+e[3] - s.y) * 0.5; s.z += (+e[4] - s.z) * 0.5; s.vx = +e[5]; s.vy = +e[6]; s.vz = +e[7]; }
    s.tgt = jets.find(q => q.id === e[8]) || null; s.sam = !!e[9]; s.fooled = !!e[10]; if (s.tgt && s.k === 'm') s.tgt.warn = 1;
  }
  for (const s of [...shots]) if (!ss.has(s.id)) killShot(s);
}
// the pilot's computer says where the jet is
export const jetState = j => [r2(j.x), r2(j.y), r2(j.z), r4(j.q.x), r4(j.q.y), r4(j.q.z), r4(j.q.w), r2(j.vel.x), r2(j.vel.y), r2(j.vel.z), r2(j.throttle), j.gear ? 1 : 0, j.onGround ? 1 : 0];
export function applyJetState(j, s) {
  if (!Array.isArray(s) || s.length < 13) return; const n = s.map(x => +x || 0);
  j.x = n[0]; j.y = n[1]; j.z = n[2]; j.q.set(n[3], n[4], n[5], n[6]).normalize(); j.vel.set(n[7], n[8], n[9]); j.throttle = Math.max(0, Math.min(1, n[10])); j.gear = !!n[11]; j.onGround = !!n[12];
  if (j.onGround) { const f = fwdOf(j); j.yaw = Math.atan2(-f.x, -f.z); j.pitch = Math.max(0, Math.asin(Math.max(-1, Math.min(1, f.y)))); }
}
// host: what a joiner in a jet asks for
export function jetMsg(a, m) {
  const j = a.jet;
  switch (m.a) {
    case 'in': { const t = jets.find(q => q.id === m.id); if (t && t.alive && !t.pilot && t.team === a.team && t.onGround && a.alive && a.downed <= 0 && Math.hypot(t.x - a.p.x, t.z - a.p.z) < 9) enterJet(a, t); return; }
    case 'out': if (j && j.onGround && j.vel.length() < 3) leaveJet(a, 'out'); return;
    case 'eject': if (j) leaveJet(a, 'eject'); return;
    case 'crash': if (j) destroyJet(j, 'crash'); return;
    case 'rearm': if (j) return startRearm(j, m.lo) ? 'Rearming: 10 s' : 'Stop on your own airfield to rearm';
    case 'gun': { if (!j || !Array.isArray(m.o) || !Array.isArray(m.d)) return; const o = new THREE.Vector3(+m.o[0], +m.o[1], +m.o[2]), d = new THREE.Vector3(+m.d[0], +m.d[1], +m.d[2]).normalize(); if (o.distanceTo(_v.set(j.x, j.y, j.z)) > 80 || !Number.isFinite(d.x)) return; if (j.gun <= 0) return; j.gun--; fireBullet(a, o, d, { ...GUN, v0: GUN.v0 + j.vel.length() * 0.9 }, { tracer: !!m.tr, he: !!m.he, net: true }); return; }
    case 'aim': { if (!j) return; const t = jets.find(q => q.id === m.id); if (t && t.team !== j.team && t.alive) fireMissile(j, t); else fireMissile(j, null); return; }
    case 'bomb': if (j) { if (Array.isArray(m.spi)) j.spi = new THREE.Vector3(+m.spi[0], +m.spi[1], +m.spi[2]); dropBomb(j); } return;
    case 'spi': if (j) j.spi = Array.isArray(m.spi) ? new THREE.Vector3(+m.spi[0], +m.spi[1], +m.spi[2]) : null; return;
    case 'flare': if (j) dropFlares(j); return;
    case 'chaff': if (j) dropChaff(j); return;
  }
}
