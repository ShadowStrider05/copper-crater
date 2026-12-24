// Jets (Operations on Korvan Delta): F-35A fighters and A-10C ground-attack jets flying from each side's airfield.
// Mouse-aim flying (the jet turns towards where you look), throttle on W/S, roll on A/D, rudder on Q/E.
// Weapons: GAU-22/A 25 mm cannon (every 4th round explosive, no tracers), AIM-120 radar missiles against jets,
// GBU-12 laser-guided bombs aimed with the targeting pod (right mouse). Back at your own airfield, stopped:
// rearm and pick a new loadout. Bots fly them too: they take off, hunt jets, bomb what their side has seen,
// strafe, come home to land and rearm. The host decides hits; the pilot's own computer flies the jet.
// The A-10C (a10model.js) is low and slow: a 30 mm GAU-8, AGM-65 Mavericks, Hydra 70 rocket pods, GBU-12s, a pair of
// AIM-9s for self-defence and an ECM pod; it lands short, turns tight, takes a beating and has no afterburner.
// The MV-22B Osprey (v22model.js, flown by osprey.js) carries no weapons: it lifts 24 soldiers from anywhere to anywhere.
import * as THREE from 'three';
import { scene } from './world.js';
import { heightAt, FIELDS, PLAYX, PLAYZ, WATER } from './terrain.js';
import { segment } from './collide.js';
import { actors, damage, NETF, spawnActor } from './actors.js';
import { TEAMS } from './data.js';
import { VEH } from './hitreg.js';
import { explosionFx, burn, puff, bombFx } from './fx.js';
import { fireBullet, bhooks } from './bullets.js';
import { sfx, jetVoice, cannonVoice, listenerPos, jetEars, hasSound, ospreyVoice } from './audio.js';
import { warheadBlast, thooks } from './throwables.js';
import { makeJet, storeMesh, STATIONS } from './jetmodel.js';
import { makeA10, a10Store, STATIONS as ST10 } from './a10model.js';
import { vehicles } from './vehicles.js';
import { makeV22 } from './v22model.js';
import { initTilt, tiltFly, poseTilt, packTilt, applyTilt, tiltState, applyTiltState, syncEuler, aboard, board, unboard } from './osprey.js';

export const jets = [];
export const shots = []; // missiles, bombs and flares in flight: { k: 'm'|'b'|'f', id, x,y,z, vx,vy,vz, ... }
// set by the game: me(), client(), known(team) -> [{x,z,veh}], feed(team, text), fx(kind, x, y, z), send(msg), aa() -> [{x,z,team}]
export const jcfg = { me: () => null, known: () => [], feed: () => {}, fx: () => {}, send: null, aa: () => [], onKill: null, msg: () => {} };
let nextJid = 1, nextSid = 1;
const G = 9.81; export const GEAR_H = 1.9;
export const LOADOUTS = {
  strike: { name: 'Strike', st: ['aim', 'gbu', 'gbu', 'gbu', 'gbu', 'aim'], d: '4 GBU-12, 2 AIM-120' },
  air: { name: 'Air superiority', st: ['aim', 'aim', 'aim', 'aim', 'aim', 'aim'], d: '6 AIM-120' },
  mixed: { name: 'Mixed', st: ['aim', 'aim', 'gbu', 'gbu', 'aim', 'aim'], d: '2 GBU-12, 4 AIM-120' },
  bomber: { name: 'Bomber', st: ['gbu', 'gbu', 'gbu', 'gbu', 'gbu', 'gbu'], d: '6 GBU-12' },
};
// the A-10's eleven stations, left wingtip to right (the middle one is never used). Every loadout keeps the AIM-9X pair
// on station 1, a Sniper targeting pod on station 2 and an ALQ-184 jamming pod on the other wingtip
export const LOADOUTS10 = {
  cas: { name: 'Close air support', st: ['aim9', 'tgp', 'agm', 'gbu', 'gbu', null, 'gbu', 'gbu', 'agm', 'lau', 'ecm'], d: '4 GBU-12, 2 AGM-65, 7 HE rockets' },
  troops: { name: 'Troops in the open', st: ['aim9', 'tgp', 'lauf', 'cbu87', 'mk82', null, 'mk82', 'cbu87', 'lauf', 'lau', 'ecm'], d: '2 CBU-87, 2 Mk-82 airburst, 14 flechette + 7 HE rockets' },
  precision: { name: 'Precision', st: ['aim9', 'tgp', 'apk', 'gbu38', 'gbu38', null, 'gbu38', 'gbu38', 'apk', 'agm', 'ecm'], d: '4 GBU-38, 14 APKWS, 1 AGM-65' },
  armor: { name: 'Armour', st: ['aim9', 'tgp', 'agm', 'agm', 'cbu103', null, 'cbu103', 'agm', 'agm', 'lau', 'ecm'], d: '4 AGM-65, 2 CBU-103, 7 HE rockets' },
};
const PER = { aim9: 2, lau: 7, lauf: 7, apk: 7 }; // rounds a station carries: two Sidewinders on the twin rail, seven rockets a pod
export const BOMBS = ['gbu', 'gbu38', 'mk82', 'cbu87', 'cbu103'], ROCKETS = ['lau', 'lauf', 'apk'];
export const isBomb = k => BOMBS.includes(k), isRocket = k => ROCKETS.includes(k);
const GPS = ['gbu38', 'cbu103']; // these take the pod's spot when released and need no laser after that
// the GAU-22/A as the bullet code sees it: 25 mm, 1,085 m/s, 3,300 rounds a minute
const GUN = { id: 'gau22', name: 'GAU-22/A 25 mm', def: { cal: '25mm', name: 'GAU-22/A' }, cal: { v0: 1085, drag: 0.00032, dmg: 420, pen: 2.5, armor: 3, loud: 3, tracer: 0xff8a30 }, v0: 1085, drag: 0.00032, dmg: 420, pen: 2.5, falloff: [0, 4000, 1], loud: 3, flash: 1, launcher: false, rpm: 3300, he: 4 };
// the GAU-8/A Avenger: 30 mm, 1,010 m/s, 3,900 rounds a minute; armour-piercing with an explosive round in three
// (combat mix: armour-piercing incendiary with every other round high-explosive incendiary)
const GAU8 = { id: 'gau8', name: 'GAU-8/A 30 mm', def: { cal: '30mm', name: 'GAU-8/A' }, cal: { v0: 1010, drag: 0.00028, dmg: 520, pen: 4, armor: 5, loud: 3.6, tracer: 0xff7a28 }, v0: 1010, drag: 0.00028, dmg: 520, pen: 4, falloff: [0, 4000, 1], loud: 3.6, flash: 1, launcher: false, rpm: 3900, he: 2 };
export const gunWeapon = GUN, gunWeapon30 = GAU8;
// warheads: a GBU-12 (Mk 82, 87 kg of HE), 25 and 30 mm HEI rounds, a Maverick's 136 kg blast warhead, a Hydra 70's 4.5 kg
const GBU_WH = { r: 75, lethal: 30, dmg: 420, kind: 'rocket', big: 6, vehMul: 2.6, veh: 1400 };
const HEI_WH = { r: 5, lethal: 1.8, dmg: 110, kind: 'gl', big: 0.55, vehMul: 0.25, veh: 0 };
const HEI30_WH = { r: 6, lethal: 2.3, dmg: 140, kind: 'gl', big: 0.7, vehMul: 0.4, veh: 0 };
const AGM_WH = { r: 32, lethal: 10, dmg: 520, kind: 'rocket', big: 3, vehMul: 3, veh: 2600 };
const HYDRA_WH = { r: 13, lethal: 4.5, dmg: 280, kind: 'rocket', big: 1.3, vehMul: 1.4, veh: 900 };
const BLU97_WH = { r: 10, lethal: 3.5, dmg: 240, kind: 'gl', big: 0.6, vehMul: 1.5, veh: 600 }; // one of a CBU's 202 bomblets
// what each jet is and how it flies. thr/ab: push (m/s²) at full military power and in afterburner; drag: per m²/s²;
// rot/lift: rotate and lift-off speeds; l0..l1: lift builds up over that speed range; e0, e1, eHi: control authority;
// g: the g limit; pr/rr/yr: pitch, roll and yaw rates; stall, land (fastest touchdown), auto (gear drops below it)
export const TYPES = {
  f35: { id: 'f35', name: 'F-35A', hp: 1000, gun: 500, flares: 120, chaff: 120, gunDef: GUN, gunAt: [-0.9, 0.4, 6.2], st: STATIONS, LO: LOADOUTS, lo: 'mixed', weps: ['gun', 'aim', 'gbu'],
    thr: 7, ab: 12, drag: 1.04e-4, sdrag: 0, rot: 72, lift: 78, l0: 45, l1: 90, e0: 25, e1: 100, eHi: 380, g: 9.5, pr: 1.65, rr: 4.4, yr: 0.7, stall: 70, land: 140, auto: 125, slow: 60, cush: 58, align: [40, 100],
    app: [160, 115, 88, 70], bombAlt: 1400, patrol: 1500, bound: 9, cockpit: 'photo' },
  a10: { id: 'a10', name: 'A-10C', hp: 1700, gun: 1150, flares: 240, chaff: 240, gunDef: GAU8, gunAt: [-0.06, -0.13, 7.9], st: ST10, LO: LOADOUTS10, lo: 'cas', weps: ['gun', 'agm', ...BOMBS, ...ROCKETS, 'aim9'],
    thr: 5.4, ab: 0, drag: 1.3e-4, sdrag: 0.022, rot: 52, lift: 57, l0: 28, l1: 58, e0: 18, e1: 68, eHi: 235, g: 7.3, pr: 1.95, rr: 3.1, yr: 0.95, stall: 42, land: 95, auto: 85, slow: 42, cush: 40, align: [25, 70],
    app: [115, 88, 64, 50], bombAlt: 750, patrol: 900, bound: 11, cockpit: 'model' },
  v22: { id: 'v22', name: 'MV-22B Osprey', hp: 2600, gun: 1150, flares: 60, chaff: 60, gunDef: GAU8, gunAt: [1.02, -0.88, 8.55], twinGun: true, st: [], LO: { troops: { name: 'Troops', st: [] } }, lo: 'troops', weps: [],
    thr: 0, ab: 0, drag: 1e-4, sdrag: 0, rot: 999, lift: 999, l0: 30, l1: 60, e0: 10, e1: 60, eHi: 200, g: 3, pr: 0.6, rr: 1.3, yr: 0.4, stall: 45, land: 30, auto: 70, slow: 40, cush: 10, align: [30, 70],
    app: [60, 40, 20, 10], bombAlt: 300, patrol: 300, bound: 14, cockpit: 'model', tilt: true },
};
export const JET = TYPES.f35;
export const WNAME = { gun: 'GUN', aim: 'AIM-120', gbu: 'GBU-12', gbu38: 'GBU-38', mk82: 'MK-82 AB', cbu87: 'CBU-87', cbu103: 'CBU-103', agm: 'AGM-65', lau: 'HYDRA HE', lauf: 'HYDRA FL', apk: 'APKWS', aim9: 'AIM-9X' };

// the models are in jetmodel.js (F-35A) and a10model.js (A-10C)
function makeJetMesh(team, type) { const m = type === 'v22' ? makeV22(team) : type === 'a10' ? makeA10(team) : makeJet(team); scene.add(m.root); return m; }

// ------------------------------------------------------------------ airfields
// each airfield belongs to the side whose HQ it serves; jets park at the end take-offs start from
export function fieldOf(team) { return FIELDS.find(f => f.team === team); }
// the Osprey parks on the apron beside the runway (its rotors are 26 m across), the others along the runway
function parkSpot(f, slot, type) { if (type === 'v22') { const k = Math.max(0, slot - 3); return { x: f.dir > 0 ? f.x0 + 260 + k * 40 : f.x1 - 420 + k * 40, z: f.z + (f.at === 'start' ? -68 : 56), yaw: f.dir > 0 ? -Math.PI / 2 : Math.PI / 2 }; } const x = f.dir > 0 ? f.x0 + 70 + slot * 45 : f.x1 - 70 - slot * 45; return { x, z: f.z + (slot % 2 ? 11 : -11), yaw: f.dir > 0 ? -Math.PI / 2 : Math.PI / 2 }; }
export function onOwnField(j) { return FIELDS.some(f => f.team === j.team && j.x > f.x0 - 40 && j.x < f.x1 + 40 && Math.abs(j.z - f.z) < 140); } // (any of your side's airfields: the campaign has several)

// ------------------------------------------------------------------ jets
const _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ'), _v = new THREE.Vector3(), _w = new THREE.Vector3(), _f = new THREE.Vector3(), _u = new THREE.Vector3(), _r = new THREE.Vector3();
export function spawnJet(team, x, z, yaw, id, type = 'f35') {
  const T = TYPES[type] || TYPES.f35, m = makeJetMesh(team, T.id), y = heightAt(x, z) + GEAR_H;
  const j = { id: id || nextJid++, type: T.id, spec: T, team, ...m, x, y, z, q: new THREE.Quaternion().setFromEuler(_e.set(0, yaw, 0)), vel: new THREE.Vector3(), throttle: 0, gear: true, onGround: true,
    hp: T.hp, alive: true, pilot: null, gun: T.gun, flares: T.flares, chaff: T.chaff, lo: T.lo, st: [], n: [], rearmT: 0, spi: null, lock: null, lockT: 0, sel: 'gun', glock: null, side: 1,
    ctl: { pitch: 0, roll: 0, yaw: 0, brake: false }, aim: new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw)), gunT: 0, gunN: 0, firing: false, deadT: 0, slot: 0, last: null, isJet: true, net: null, voice: null, cvoice: null, warn: 0, oob: 0 };
  if (id) nextJid = Math.max(nextJid, id + 1);
  if (T.tilt) initTilt(j, yaw);
  loadOut(j, T.lo); place(j); jets.push(j); return j;
}
function loadOut(j, lo) { const L = j.spec.LO[lo] || j.spec.LO[j.spec.lo]; j.lo = lo in j.spec.LO ? lo : j.spec.lo; j.st = [...L.st]; j.n = j.st.map(k => k ? PER[k] || 1 : 0); showStores(j); }
function showStores(j) {
  const a10 = j.type === 'a10';
  j.stores.forEach((s, i) => { for (const c of [...s.children]) s.remove(c); const k = j.st[i]; if (k) s.add(a10 ? a10Store(k === 'aim9' ? 'aim9:' + j.n[i] : k) : storeMesh(k)); });
}
// take one round of a kind off the jet: the fullest station, alternating sides; returns the station or -1
function takeStore(j, k) {
  let best = -1, bn = 0;
  for (let i = 0; i < j.st.length; i++) { if (j.st[i] !== k || j.n[i] <= 0) continue; const x = j.spec.st[i], sc = j.n[i] + (Math.sign(x) === j.side ? 0.5 : 0); if (sc > bn) { bn = sc; best = i; } }
  if (best < 0) return -1;
  j.side = -Math.sign(j.spec.st[best]) || -j.side; j.n[best]--;
  if (!PER[k] && j.n[best] <= 0) j.st[best] = null;
  showStores(j); return best;
}
// where a station is in the world, and a little below it
function stationAt(j, i, drop = 0.3) { const s = j.stores[i].position; return new THREE.Vector3(s.x, s.y - drop, s.z).applyQuaternion(j.q).add(new THREE.Vector3(j.x, j.y, j.z)); }
export function removeJet(j) {
  if (j.pilot) leaveJet(j.pilot, 'quiet');
  scene.remove(j.root); j.voice?.stop(); j.cvoice?.stop();
  const i = jets.indexOf(j); if (i >= 0) jets.splice(i, 1);
}
export function clearJets() { ferry.length = 0; bomblets.length = 0; respawnT.clear(); for (const j of [...jets]) removeJet(j); for (const s of [...shots]) killShot(s); TEAMFIELDS.length = 0; nextJid = 1; }
const TEAMFIELDS = [];
// Operations: the attackers fly from the field by their HQ, the defenders from Korvan Airfield; two F-35As and an A-10C each
const SLOT_TYPE = ['f35', 'f35', 'a10', 'v22'], HOME_SLOTS = SLOT_TYPE.length;
export function setupJets(att, def) {
  clearJets(); if (NETF.client) return;
  for (const f of FIELDS) { f.team = f.at === 'start' ? att : def; TEAMFIELDS.push(f); for (let k = 0; k < HOME_SLOTS; k++) { const p = parkSpot(f, k, SLOT_TYPE[k]), j = spawnJet(f.team, p.x, p.z, p.yaw, 0, SLOT_TYPE[k]); j.slot = k; } }
}
export function setFieldTeams(att, def) { for (const f of FIELDS) f.team = f.at === 'start' ? att : def; }
const fwdOf = (j, o = _f) => o.set(0, 0, -1).applyQuaternion(j.q), upOf = (j, o = _u) => o.set(0, 1, 0).applyQuaternion(j.q), rightOf = (j, o = _r) => o.set(1, 0, 0).applyQuaternion(j.q);
export const agl = j => j.y - Math.max(heightAt(j.x, j.z), WATER);
export const speedOf = j => j.vel.length();
function place(j) {
  j.root.position.set(j.x, j.y, j.z); j.root.quaternion.copy(j.q);
  j.gearMesh.visible = j.gear; if (j.stowed) j.stowed.visible = !j.gear; j.crew.visible = (!!j.pilot || !!j.call || !!j.callVis) && j.alive && !j.inCockpit;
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
// engine push and drag for this jet as it is loaded (every store on an A-10 costs it a little speed)
export const thrustOf = j => { const T = j.spec; return j.throttle * T.thr + (T.ab && j.throttle > 0.95 ? T.ab - T.thr : 0); };
const dragOf = j => j.spec.drag * (1 + j.spec.sdrag * j.st.filter(Boolean).length);
// one step of flight; returns 'crash' if it hit the ground or a building
export function fly(j, dt) {
  if (j.spec.tilt) return tiltFly(j, dt);
  const c = j.ctl, sp = j.vel.length(), T = j.spec;
  if (j.onGround) return roll(j, dt);
  // landing assist: gear down and close over the ground, the nose comes up to level and the wings roll flat
  if (j.gear && sp < T.land) { const ag = j.y - GEAR_H - Math.max(heightAt(j.x, j.z), WATER); if (ag < 40) { const f0 = fwdOf(j), r0 = rightOf(j), u0 = upOf(j), pt = Math.asin(Math.max(-1, Math.min(1, f0.y))), bk = Math.atan2(-r0.y, u0.y), k = 1 - ag / 40; if (pt < -0.06) c.pitch = Math.max(c.pitch, Math.min(1, (-0.06 - pt) * 6 * k + 0.15 * k)); c.roll = c.roll * (1 - k) + Math.max(-1, Math.min(1, -bk * 3)) * k; } }
  const eff = Math.min(1, Math.max(0.12, (sp - T.e0) / (T.e1 - T.e0))) * Math.min(1, Math.max(0.6, 1.75 - sp / T.eHi));
  const gmax = T.g * G / Math.max(sp, T.slow * 0.66);
  rotLocal(j, 1, 0, 0, Math.max(-gmax * 0.55, Math.min(gmax, c.pitch * T.pr * eff)) * dt);
  rotLocal(j, 0, 0, 1, -c.roll * T.rr * eff * dt);
  rotLocal(j, 0, 1, 0, -c.yaw * T.yr * eff * dt);
  j.q.normalize();
  const fwd = fwdOf(j), up = upOf(j);
  // slow jets drop their nose into the airflow
  if (sp < T.slow && sp > 1) { const vd = _w.copy(j.vel).normalize(), ax = _v.copy(fwd).cross(vd); const s = ax.length(); if (s > 1e-4) { _dq.setFromAxisAngle(ax.normalize(), Math.min(Math.asin(Math.min(1, s)), (1 - sp / T.slow) * 0.9 * dt)); j.q.premultiply(_dq); } }
  // the airflow swings the velocity round to the nose; lift holds the jet up when the wings are level
  const align = Math.min(1, Math.max(0, (sp - T.align[0]) / (T.align[1] - T.align[0]))) * 2.4;
  if (sp > 1) { const nd = _w.copy(j.vel).multiplyScalar(1 / sp).lerp(fwd, Math.min(1, align * dt)).normalize(); j.vel.copy(nd).multiplyScalar(sp); }
  const thrust = thrustOf(j);
  const drag = dragOf(j) * sp * sp * (j.gear ? 1.8 : 1) * (c.brake ? 2.6 : 1) + Math.abs(c.pitch) * 0.016 * sp * eff;
  const vd = sp > 1 ? _w.copy(j.vel).multiplyScalar(1 / sp) : fwd;
  j.vel.addScaledVector(fwd, thrust * dt).addScaledVector(vd, -Math.min(sp / dt, drag) * dt);
  j.vel.y -= G * dt;
  const lift = Math.min(1, Math.max(0, (sp - T.l0) / (T.l1 - T.l0)));
  j.vel.addScaledVector(up, G * lift * Math.max(0, up.y) * dt);
  // ground cushion: with the gear down close over the ground the sink rate eases off (a gentle flare)
  { const ag = j.y - GEAR_H - Math.max(heightAt(j.x, j.z), WATER); if (j.gear && ag < 25 && sp < T.land && sp > T.cush) j.vel.y = Math.max(j.vel.y, -(2.5 + ag * 0.3)); }
  if (!j.gear && j.autoGear !== false && sp < T.auto && j.vel.y < -0.5 && j.y - Math.max(heightAt(j.x, j.z), WATER) < 120) { j.gear = true; if (j.pilot?.isPlayer) jcfg.msg?.('Gear down', 1); }
  const ox = j.x, oy = j.y, oz = j.z;
  j.x += j.vel.x * dt; j.y += j.vel.y * dt; j.z += j.vel.z * dt;
  if (j.y > 4500) { j.y = 4500; j.vel.y = Math.min(0, j.vel.y); }
  const gy = Math.max(heightAt(j.x, j.z), WATER);
  // touching down: gear out, gentle, wings level, nose not too high, on dry ground
  if (j.y - GEAR_H <= gy) {
    const fe = fwdOf(j, new THREE.Vector3()), pitch = Math.asin(Math.max(-1, Math.min(1, fe.y))), rl = Math.atan2(-rightOf(j).y, upOf(j).y);
    const ok = j.gear && j.vel.y > -10 && Math.abs(rl) < 0.6 && pitch > -0.2 && pitch < 0.4 && sp < T.land && heightAt(j.x, j.z) > WATER + 0.5;
    if (!ok) { jcfg.debug?.('touch p' + pitch.toFixed(2) + ' r' + rl.toFixed(2) + ' g' + j.gear, j); return 'crash'; }
    j.y = gy + GEAR_H; j.vel.y = 0; j.onGround = true; j.yaw = Math.atan2(-fe.x, -fe.z); j.pitch = Math.max(0, pitch);
    return 'land';
  }
  if (j.y - gy < 60 && segment(ox, oy, oz, j.x, j.y, j.z)) { jcfg.debug?.('air-hit', j); return 'crash'; }
  return null;
}
// on the ground: rolling on the wheels, steering with rudder and roll keys, rotating at take-off speed
function roll(j, dt) {
  const c = j.ctl, T = j.spec; let sp = j.vel.length() * Math.sign(fwdOf(j).dot(j.vel) || 1);
  j.yaw ??= Math.atan2(-fwdOf(j).x, -fwdOf(j).z); j.pitch ??= 0;
  const thrust = thrustOf(j);
  sp += (thrust - dragOf(j) * sp * Math.abs(sp) * 1.8 - Math.sign(sp) * (c.brake ? 7 : 0.25)) * dt;
  if (c.brake && Math.abs(sp) < 0.5 && j.throttle < 0.05) sp = 0;
  sp = Math.max(-2, sp);
  const steer = (c.yaw || c.roll) * Math.min(1, Math.abs(sp) / 6) * (Math.abs(sp) > 40 ? 0.08 : 0.5);
  j.yaw -= steer * dt * Math.sign(sp || 1);
  // rotate: the nose comes up with back stick past 72 m/s; airborne past 80 with the nose up
  if (sp > T.rot && c.pitch > 0.1) j.pitch = Math.min(0.24, j.pitch + c.pitch * 0.35 * dt); else j.pitch = Math.max(0, j.pitch - 0.3 * dt);
  j.q.setFromEuler(_e.set(j.pitch, j.yaw, 0));
  const f = fwdOf(j); j.vel.set(-Math.sin(j.yaw), 0, -Math.cos(j.yaw)).multiplyScalar(sp);
  j.x += j.vel.x * dt; j.z += j.vel.z * dt;
  const gy = heightAt(j.x, j.z); j.y = gy + GEAR_H;
  if (sp > T.lift && j.pitch > 0.1) { j.onGround = false; j.vel.copy(f).multiplyScalar(sp); j.vel.y += 2; j.y += 0.3; j.yaw = j.pitch = undefined; }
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
  if (a.p.ob) a.p.ob = null; // from the cabin into the seat
  j.pilot = a; a.jet = j; j.lock = null; j.lockT = 0;
  if (j.spec.tilt) { a.body.root.visible = false; return true; }
  if (j.onGround && j.throttle < 0.05) { if (j.type === 'a10') { j.voice?.stop(); j.voice = null; j.coldStart = true; } else sfx('jetstart', { at: { x: j.x, y: j.y, z: j.z } }); } // the A-10's start is its own engine recording winding up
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
  // the Osprey: out of the seat and stand up behind it; in the air the autopilot takes over and holds a hover
  if (j.spec.tilt) { if (!j.onGround && !j.hold) { j.hold = true; j.holdY = j.y; if (a.isPlayer) jcfg.msg?.('Hover hold on: it slows to a hover and waits', 2.4); } p.stance = 'stand'; p.h = 1.8; p.eye = 1.64; board(a, j, 0, -5.62); return true; }
  if (how === 'eject') { const u = upOf(j); p.x = j.x + u.x * 4; p.z = j.z + u.z * 4; p.y = j.y + Math.max(2, u.y * 6); p.vx = j.vel.x * 0.15; p.vz = j.vel.z * 0.15; p.vy = 8; p.chute = true; p.onGround = false; if (!j.onGround) j.throttle = 0.3; }
  else { if (j.type !== 'a10') sfx('jetdown', { at: { x: j.x, y: j.y, z: j.z } }); const r = rightOf(j); p.x = j.x - r.x * 4; p.z = j.z - r.z * 4; p.y = heightAt(p.x, p.z); p.vx = p.vz = p.vy = 0; p.onGround = true; j.throttle = 0; }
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
  if (j.spec.tilt) { for (const o of aboard(j)) { unboard(o); o.p.para = 0; if (!NETF.client) damage(o, { zone: 'chest', dmg: 900, explosive: true, jet: true, attacker: why === 'crash' ? null : j.last, weapon: why === 'crash' ? 'Osprey crashed' : 'Osprey shot down', dist: 0, x: j.x, y: j.y, z: j.z }); } j.rpm = 0; for (const o of [...j.nacG, j.rampG, j.doorG]) o.traverse(q => { if (q.isMesh) q.material = wreckMat; }); for (const b of j.blurG) b.visible = false; }
  if (j.last && !NETF.client) jcfg.onKill?.(j, j.last);
  j.body.traverse(o => { if (o.isMesh) o.material = wreckMat; }); j.flame.visible = false; for (const s of j.stores) s.clear();
  if (j.onGround || agl(j) < 3) j.fire = burn(j.x, j.y - 1, j.z, 2.2, 45);
  j.voice?.stop(); j.voice = null; j.cvoice?.stop(); j.cvoice = null;
}
const wreckMat = new THREE.MeshStandardMaterial({ color: 0x2a2622, roughness: 1 });
// bullets and blasts reach jets through hitreg, alongside the 4x4s
TYPES.f35.sph = [[0, 0.45, -6.2, 0.8], [0, 0.5, -3.6, 1.2], [0, 0.4, -0.5, 1.7], [0, 0.4, 3, 1.7], [0, 0.4, 6.2, 1.1], [3.3, 0.25, 2.2, 1.6], [-3.3, 0.25, 2.2, 1.6], [0, 1.9, 5.6, 1.1]];
TYPES.a10.sph = [[0, 0.2, -7.2, 0.7], [0, 0.4, -5.2, 1.0], [0, 0.3, -3.2, 1.0], [0, 0.3, -1.0, 1.0], [0, 0.3, 1.4, 0.9], [0, 0.4, 3.8, 0.8], [0, 0.4, 6.6, 0.7], [1.38, 1.32, 3.4, 0.9], [-1.38, 1.32, 3.4, 0.9],
  [2.2, -0.1, -0.3, 1.3], [-2.2, -0.1, -0.3, 1.3], [4.6, 0.05, -0.2, 1.1], [-4.6, 0.05, -0.2, 1.1], [7.0, 0.25, -0.2, 0.9], [-7.0, 0.25, -0.2, 0.9], [2.95, 1.0, 7.4, 0.9], [-2.95, 1.0, 7.4, 0.9]];
// the Osprey: fuselage, sponsons, the wing, both nacelles (rotor hubs) and the two fins
TYPES.v22.sph = [[0, -0.2, -8.2, 0.8], [0, 0.0, -6.6, 1.15], [0, 0.05, -4.6, 1.35], [0, 0.05, -2.4, 1.4], [0, 0.05, -0.2, 1.4], [0, 0.1, 2.0, 1.35], [0, 0.3, 4.2, 1.15], [0, 0.6, 6.2, 0.9], [0, 0.9, 7.8, 0.7],
  [1.45, -0.55, -1.8, 0.75], [-1.45, -0.55, -1.8, 0.75], [0, 2.0, -1.2, 1.0], [2.6, 2.05, -1.25, 0.8], [-2.6, 2.05, -1.25, 0.8], [4.8, 2.1, -1.25, 0.75], [-4.8, 2.1, -1.25, 0.75],
  [7.0, 2.2, -1.35, 1.0], [-7.0, 2.2, -1.35, 1.0], [2.92, 1.4, 7.6, 0.9], [-2.92, 1.4, 7.6, 0.9]];
function rayJets(ax, ay, az, bx, by, bz, shooter) {
  let best = null; const dx = bx - ax, dy = by - ay, dz = bz - az, L2 = dx * dx + dy * dy + dz * dz; if (L2 < 1e-9) return null;
  for (const j of jets) {
    if (!j.alive || (shooter && (j.pilot === shooter || shooter.p?.ob?.j === j))) continue;
    const mx = (ax + bx) / 2 - j.x, my = (ay + by) / 2 - j.y, mz = (az + bz) / 2 - j.z, half = Math.sqrt(L2) / 2 + j.spec.bound;
    if (mx * mx + my * my + mz * mz > half * half) continue;
    for (const [sx, sy, sz, r] of j.spec.sph) {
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
export const count = (j, k) => j.st.reduce((a, s, i) => a + (s === k ? j.n[i] : 0), 0);
export const hasEcm = j => j.st.includes('ecm');
// the cannon while the trigger is held (F-35A: 55 rounds a second, every 4th explosive; A-10C: 65, every 3rd)
function gunStep(j, dt, trigger) {
  const on = trigger && j.gun > 0 && j.alive;
  j.gunF = jetFrame; // the trigger was looked at this frame (see updateJets: a trigger nobody looks at is let go)
  j.gunT = on ? j.gunT - dt : Math.max(0, j.gunT - dt);
  if (on !== j.firing) { j.firing = on; }
  if (!on) return 0;
  let n = 0; const fwd = fwdOf(j, new THREE.Vector3()), up = upOf(j, new THREE.Vector3()), right = rightOf(j, new THREE.Vector3()), W = j.spec.gunDef, [ga, gb, gc] = j.spec.gunAt;
  while (j.gunT <= 0 && j.gun > 0) {
    j.gunT += 60 / W.rpm; j.gun--; j.gunN++; n++;
    // F-35A: the gun sits left of the cockpit, a hair below the nose line. A-10C: under the nose. 6 mrad of dispersion
    const o = new THREE.Vector3(j.x, j.y, j.z).addScaledVector(right, j.spec.twinGun && j.gunN % 2 ? -ga : ga).addScaledVector(up, gb).addScaledVector(fwd, gc).addScaledVector(j.vel, dt * 0.5);
    const d = fwd.clone().addScaledVector(right, (Math.random() - .5) * 0.012).addScaledVector(up, (Math.random() - .5) * 0.012 + 0.006).normalize();
    // the shell leaves at the jet's speed plus its own
    const sp = j.vel.length(); fireBullet(j.pilot, o, d.multiplyScalar(1).addScaledVector(j.vel, 1 / W.v0).normalize(), sp > 1 ? { ...W, v0: W.v0 + sp * 0.9 } : W, { tracer: j.gunN % 3 === 0, he: j.gunN % W.he === 0 });
  }
  return n;
}
export const pilotGun = (j, dt, trigger) => gunStep(j, dt, trigger);
bhooks.onHE = (b, x, y, z) => { const big = b.w?.id === 'gau8'; warheadBlast(x, y, z, big ? HEI30_WH : HEI_WH, b.shooter, big ? GAU8.name : GUN.name, 'ground'); };
// how far aircraft see other aircraft and missiles (HUD markers, the radar scope, locks, bots). Shorter since Dec 24:
// enemy aircraft 4 km (was unlimited on the HUD, 9 km for locks), missiles 3 km unless one is coming for you
export const SENSE = { air: 4000, msl: 3000, scope: 6000 };
// locks. AIM-120 radar: the enemy jet nearest the nose within 35 degrees and 4 km, held 1.2 s (1.8 s on a jet with an
// ECM pod). AIM-9X heat seeker: off-boresight, within 40 degrees and 3 km, 0.6 s. Gun: tracks a jet for the lead circle.
// AGM-65 seeker: the enemy vehicle nearest the nose within 10 degrees and 7 km, 0.8 s (or what the pod is locked on).
function lockStep(j, dt) {
  const k = j.sel;
  if (k === 'agm') { j.lock = null; seekGround(j, dt); return; }
  j.glock = null; j.glockT = 0;
  if (!['gun', 'aim', 'aim9'].includes(k) || (k !== 'gun' && !count(j, k))) { j.lock = null; j.lockT = 0; return; }
  const f = fwdOf(j, new THREE.Vector3()), R = k === 'gun' ? [50, 2000, 0.7] : k === 'aim9' ? [200, 3000, 0.77] : [300, SENSE.air, 0.82];
  let best = null, bs = R[2];
  for (const t of jets) { if (t === j || !t.alive || t.team === j.team || t.onGround) continue; const dx = t.x - j.x, dy = t.y - j.y, dz = t.z - j.z, d = Math.hypot(dx, dy, dz); if (d > R[1] || d < R[0]) continue; const c = (dx * f.x + dy * f.y + dz * f.z) / d; if (c > bs) { bs = c; best = t; } }
  if (best !== j.lock) { j.lock = best; j.lockT = 0; } else if (best) j.lockT += dt;
}
export const lockNeed = j => j.sel === 'aim9' ? 0.6 : 1.2 + (j.lock && hasEcm(j.lock) ? 0.6 : 0);
export const locked = j => j.lock && j.lockT >= lockNeed(j);
const enemyVeh = (j, v) => v.alive && !v.crate && (v.seats?.find(Boolean)?.team || v.team) !== j.team;
// the Maverick's seeker: a pod lock (vehicle or spot) wins; otherwise the vehicle nearest the boresight
function seekGround(j, dt) {
  const P = j.podLock;
  if (P?.v && P.v.alive) { if (j.glock?.v !== P.v) { j.glock = { v: P.v }; j.glockT = 0.8; } return; }
  if (P && j.spi) { j.glock = { p: j.spi.clone() }; j.glockT = 0.8; return; }
  const f = fwdOf(j, new THREE.Vector3()); let best = null, bs = 0.985;
  for (const v of vehicles) { if (!enemyVeh(j, v)) continue; const dx = v.x - j.x, dy = v.y - j.y, dz = v.z - j.z, d = Math.hypot(dx, dy, dz); if (d > 7000 || d < 300) continue; const c = (dx * f.x + dy * f.y + dz * f.z) / d; if (c > bs) { bs = c; best = v; } }
  if (!best) { j.glock = null; j.glockT = 0; return; }
  if (j.glock?.v !== best) { j.glock = { v: best }; j.glockT = 0; } else j.glockT += dt;
}
export const gLocked = j => !!(j.glock && (j.glock.p || j.glock.v?.alive) && j.glockT >= 0.8);
export function gunLead(j, t) {
  const v0 = j.spec.gunDef.v0, R = new THREE.Vector3(t.x - j.x, t.y - j.y, t.z - j.z), V = new THREE.Vector3().copy(t.vel).sub(j.vel);
  const a = V.dot(V) - v0 * v0, b = 2 * R.dot(V), c = R.dot(R), disc = b * b - 4 * a * c; if (disc < 0) return null;
  const tt = Math.max((-b - Math.sqrt(disc)) / (2 * a), (-b + Math.sqrt(disc)) / (2 * a)); if (!(tt > 0) || tt > 4) return null;
  const d = R.addScaledVector(V, tt).multiplyScalar(1 / (v0 * tt)); d.y += 0.5 * G * tt / v0; // aim a little high for the drop
  return { dir: d.normalize(), t: tt };
}
function newShot(s) { s.id = s.id || nextSid++; s.t = 0; s.mesh = shotMesh(s); shots.push(s); return s; }
function shotMesh(s) {
  const k = s.k;
  if (k === 'f' || k === 'c') { const m = new THREE.Mesh(flareGeo, flareMat); scene.add(m); return m; }
  const m = k === 'g' ? a10Store('agm1') : k === 'r' ? a10Store('rocket') : k === 'm' && s.heat ? a10Store('aim9m') : k === 'b' && s.bk && s.bk !== 'gbu' ? a10Store(s.bk + ':f') : storeMesh(k === 'b' ? 'gbu' : 'aim'); scene.add(m); return m;
}
const flareGeo = new THREE.SphereGeometry(0.6, 8, 6), flareMat = new THREE.MeshBasicMaterial({ color: 0xfff0c0, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
function killShot(s) { scene.remove(s.mesh); const i = shots.indexOf(s); if (i >= 0) shots.splice(i, 1); }
// fire an AIM-120 (or, heat = true, an AIM-9) at what the radar or the seeker holds (host)
export function fireMissile(j, tgt, from, heat = false) {
  const k = takeStore(j, heat ? 'aim9' : 'aim'); if (k < 0) return false;
  const o = from || stationAt(j, k, heat ? 0.45 : 0.8);
  newShot({ k: 'm', x: o.x, y: o.y, z: o.z, vx: j.vel.x, vy: j.vel.y - 3, vz: j.vel.z, tgt, owner: j.pilot, team: j.team, from: j, heat });
  sfx('rocket', { at: o, vol: 1 });
  if (tgt) tgt.warn = 3;
  return true;
}
// an AGM-65 Maverick at a vehicle (it follows it) or a spot on the ground (host)
export function fireAGM(j, g) {
  if (!g || !(g.p || g.v?.alive)) return false;
  const k = takeStore(j, 'agm'); if (k < 0) return false;
  const o = stationAt(j, k, 0.35), f = fwdOf(j, new THREE.Vector3());
  newShot({ k: 'g', x: o.x, y: o.y, z: o.z, vx: j.vel.x + f.x * 15, vy: j.vel.y - 2, vz: j.vel.z + f.z * 15, tv: g.v || null, tp: g.p ? g.p.clone() : null, owner: j.pilot, team: j.team, from: j });
  sfx('rocket', { at: o, vol: 1.1 });
  return true;
}
// one Hydra 70 rocket from a pod, straight down the nose (host). Rockets ripple left and right.
// HE bursts on impact; flechette throws a cone of darts ahead of it; APKWS homes on the pod's laser spot
export const firstOf = (j, list) => list.find(k => count(j, k)) || null;
export function fireRocket(j, kind) {
  kind = isRocket(kind) && count(j, kind) ? kind : isRocket(j.sel) && count(j, j.sel) ? j.sel : firstOf(j, ROCKETS);
  const k = kind ? takeStore(j, kind) : -1; if (k < 0) return false;
  const f = fwdOf(j, new THREE.Vector3()), u = upOf(j, new THREE.Vector3()), r = rightOf(j, new THREE.Vector3()), o = stationAt(j, k, 0.25).addScaledVector(f, 1.2);
  const d = f.clone().addScaledVector(r, (Math.random() - .5) * 0.01).addScaledVector(u, (Math.random() - .5) * 0.01 + 0.004).normalize();
  newShot({ k: 'r', rk: kind, x: o.x, y: o.y, z: o.z, vx: j.vel.x + d.x * 45, vy: j.vel.y + d.y * 45, vz: j.vel.z + d.z * 45, owner: j.pilot, team: j.team, from: j });
  sfx('rocket', { at: o, vol: 0.7 });
  return true;
}
// the pilot holding the trigger with rockets picked: about eight a second (host)
export function rocketStep(j, dt, trigger) { j.rkT = Math.max(0, (j.rkT || 0) - dt); if (!trigger || j.rkT > 0 || !firstOf(j, ROCKETS)) return false; j.rkT = 0.12; return true; }
export function fireSAM(x, y, z, team, tgt) {
  newShot({ k: 'm', x, y, z, vx: 0, vy: 60, vz: 0, tgt, owner: null, team, sam: true });
  sfx('rocket', { at: { x, y, z } }); tgt.warn = 3;
}
// drop a bomb (the picked kind, or the first there is). A GBU-12 steers for the jet's laser spot while there is one;
// a GBU-38 or CBU-103 is given the pod's spot as it leaves and flies to it on GPS; a Mk-82 or CBU-87 just falls
export function dropBomb(j, kind) {
  kind = isBomb(kind) && count(j, kind) ? kind : isBomb(j.sel) && count(j, j.sel) ? j.sel : firstOf(j, BOMBS);
  const k = kind ? takeStore(j, kind) : -1; if (k < 0) return false;
  const o = stationAt(j, k, 0.45);
  newShot({ k: 'b', bk: kind, tp: GPS.includes(kind) && j.spi ? j.spi.clone() : null, x: o.x, y: o.y, z: o.z, vx: j.vel.x, vy: j.vel.y - 1, vz: j.vel.z, owner: j.pilot, team: j.team, from: j });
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
    // the AIM-9X's seeker gets one look at each new spread of flares, about every 1.5 s, not a fresh chance at every salvo
    if (m.heat) { if (m.t - (m.cmAt ?? -9) < 1.5) continue; m.cmAt = m.t; }
    const d = Math.hypot(m.x - j.x, m.y - j.y, m.z - j.z); if (d > 4500) continue;
    const right = (k === 'f') === !!(m.sam || m.heat), near = d < 1500 ? 1 : d < 3000 ? 0.75 : 0.45, ecm = k === 'c' && right && hasEcm(j) ? 1.3 : 1;
    // the AIM-9X's imaging seeker sees a flare for what it is far more often than an older heat seeker or a SAM does
    if (Math.random() < Math.min(0.92, (right ? (m.heat ? 0.15 : 0.7) : 0.12) * near * ecm)) m.decoy = made[Math.floor(Math.random() * made.length)];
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
    if (s.k === 'm') missileStep(s, dt); else if (s.k === 'g') agmStep(s, dt); else if (s.k === 'r') hydraStep(s, dt); else bombStep(s, dt);
  }
}
// an AIM-120: boost, then sustain, proportional navigation, proximity fuse
function missileStep(s, dt) {
  const sp = Math.hypot(s.vx, s.vy, s.vz) || 1;
  const acc = s.heat ? (s.t < 2.2 ? 260 : 0) : s.t < 1.6 ? 300 : s.t < 6 ? 70 : 0, drag = 0.00006 * sp * sp;
  const tg = s.decoy && shots.includes(s.decoy) ? s.decoy : s.tgt && s.tgt.alive ? s.tgt : null;
  let ax = 0, ay = 0, az = 0;
  if (tg && s.t > 0.3) {
    const rx = tg.x - s.x, ry = tg.y - s.y, rz = tg.z - s.z, R = Math.hypot(rx, ry, rz) || 1;
    const tvx = tg.vel ? tg.vel.x : tg.vx, tvy = tg.vel ? tg.vel.y : tg.vy, tvz = tg.vel ? tg.vel.z : tg.vz;
    const tgo = R / Math.max(200, sp + 100), px = rx + tvx * tgo * 0.9, py = ry + tvy * tgo * 0.9, pz = rz + tvz * tgo * 0.9, pl = Math.hypot(px, py, pz) || 1;
    // steer the velocity towards the lead point, limited to 30 g
    const wx = px / pl * sp - s.vx, wy = py / pl * sp - s.vy, wz = pz / pl * sp - s.vz, wl = Math.hypot(wx, wy, wz) || 1, lim = Math.min(300, wl * 4);
    ax = wx / wl * lim; ay = wy / wl * lim; az = wz / wl * lim;
    // proximity fuse: inside 18 m, or at the closest pass once within 40 m (a miss that would have slid by)
    if (!NETF.client && (R < 18 || (R < 40 && s.lastR !== undefined && R > s.lastR))) return explodeMissile(s, tg);
    s.lastR = R;
  }
  s.vx += (s.vx / sp * (acc - drag) + ax) * dt; s.vy += (s.vy / sp * (acc - drag) + ay - (tg ? 0 : G)) * dt; s.vz += (s.vz / sp * (acc - drag) + az) * dt;
  const ox = s.x, oy = s.y, oz = s.z;
  s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt;
  if (Math.random() < dt * 40) puff(s.x - s.vx * 0.01, s.y - s.vy * 0.01, s.z - s.vz * 0.01, s.t < 6 ? 0xe8e4dc : 0xb8b4ac, 0.8, s.t < 6 ? 3 : 1.5, 0, 0.3, 0);
  s.mesh.position.set(s.x, s.y, s.z); s.mesh.lookAt(_p.set(s.x + s.vx, s.y + s.vy, s.z + s.vz)); s.mesh.rotateY(Math.PI);
  if (NETF.client) { if (s.t > 30) killShot(s); return; }
  if (s.t > 30 || (s.t > 8 && sp < (s.heat ? 120 : 150)) || s.y < heightAt(s.x, s.z) || segment(ox, oy, oz, s.x, s.y, s.z)) explodeMissile(s, null);
}
// a Maverick: a short hard burn, then it glides in on its seeker, up to about 20 g
function agmStep(s, dt) {
  const sp = Math.hypot(s.vx, s.vy, s.vz) || 1, acc = s.t < 3.5 ? 110 : 0, drag = 0.00004 * sp * sp;
  const tv = s.tv && s.tv.alive ? s.tv : null, tp = tv ? { x: tv.x, y: tv.y + 1.2, z: tv.z } : s.tp;
  let ax = 0, ay = -G, az = 0;
  if (tp && s.t > 0.5) {
    const rx = tp.x - s.x, ry = tp.y - s.y, rz = tp.z - s.z, R0 = Math.hypot(rx, ry, rz) || 1;
    const wx = rx / R0 * sp - s.vx, wy = ry / R0 * sp - s.vy, wz = rz / R0 * sp - s.vz, wl = Math.hypot(wx, wy, wz) || 1, lim = Math.min(200, wl * 3);
    ax = wx / wl * lim; ay = wy / wl * lim; az = wz / wl * lim;
    if (R0 < 3.5 && !NETF.client) { agmBlast(s, tp.x, tp.y - 0.6, tp.z, tv); return; }
  }
  s.vx += (s.vx / sp * (acc - drag) + ax) * dt; s.vy += (s.vy / sp * (acc - drag) + ay) * dt; s.vz += (s.vz / sp * (acc - drag) + az) * dt;
  const ox = s.x, oy = s.y, oz = s.z;
  s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt;
  if (s.t < 3.5 && Math.random() < dt * 40) puff(s.x - s.vx * 0.01, s.y - s.vy * 0.01, s.z - s.vz * 0.01, 0xe8e4dc, 0.9, 3, 0, 0.3, 0);
  s.mesh.position.set(s.x, s.y, s.z); s.mesh.lookAt(_p.set(s.x + s.vx, s.y + s.vy, s.z + s.vz)); s.mesh.rotateY(Math.PI);
  if (NETF.client) { if (s.t > 30) killShot(s); return; }
  const gy = Math.max(heightAt(s.x, s.z), WATER), hit = s.y <= gy ? { x: s.x, y: gy, z: s.z } : segment(ox, oy, oz, s.x, s.y, s.z);
  if (hit || s.t > 25) agmBlast(s, hit ? hit.x : s.x, hit ? hit.y : s.y, hit ? hit.z : s.z, null);
}
function agmBlast(s, x, y, z, direct) {
  killShot(s); explosionFx(x, y, z, 3); sfx('boom', { x, y, z, big: 3, kind: 'rocket' }); jcfg.fx('missile', x, y, z);
  warheadBlast(x, y, z, AGM_WH, s.owner, 'AGM-65', 'ground');
  if (direct && direct.alive && !(s.owner && s.owner.team === direct.team)) VEH.hit?.(direct, { dmg: 9000, pen: 1 }, s.owner);
  for (const v of vehicles) if (v !== direct && v.alive && !v.crate && Math.hypot(v.x - x, v.z - z) < 7 && !(s.owner && s.owner.team === v.team)) VEH.hit?.(v, { dmg: 4000, pen: 1 }, s.owner);
}
// a Hydra 70: a one-second burn to about 700 m/s, then it falls like a shell; goes off on whatever it hits
function hydraStep(s, dt) {
  const sp = Math.hypot(s.vx, s.vy, s.vz) || 1, acc = s.t < 1.1 ? 520 : 0, drag = 0.00008 * sp * sp;
  s.vx += s.vx / sp * (acc - drag) * dt; s.vy += (s.vy / sp * (acc - drag) - G) * dt; s.vz += s.vz / sp * (acc - drag) * dt;
  // APKWS: once its wings open it flies to the laser spot, up to about 15 g
  const spot = s.rk === 'apk' && s.t > 0.5 ? s.from?.spi : null;
  if (spot) { const rx = spot.x - s.x, ry = spot.y + 0.5 - s.y, rz = spot.z - s.z, R0 = Math.hypot(rx, ry, rz) || 1, wx = rx / R0 * sp - s.vx, wy = ry / R0 * sp - s.vy + G * dt, wz = rz / R0 * sp - s.vz, wl = Math.hypot(wx, wy, wz) || 1, lim = Math.min(150, wl * 4); s.vx += wx / wl * lim * dt; s.vy += wy / wl * lim * dt; s.vz += wz / wl * lim * dt; }
  // flechette: the warhead opens about 150 m short of the ground and throws its darts on ahead
  if (s.rk === 'lauf' && s.t > 0.8 && !NETF.client && s.vy < 0) { const ag = s.y - Math.max(heightAt(s.x, s.z), WATER); if (ag * sp / -s.vy < 160) { flechette(s); return; } }
  const ox = s.x, oy = s.y, oz = s.z;
  s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt;
  if (s.t < 1.1 && Math.random() < dt * 50) puff(s.x - s.vx * 0.01, s.y - s.vy * 0.01, s.z - s.vz * 0.01, 0xe2ded6, 0.6, 2.2, 0, 0.2, 0);
  s.mesh.position.set(s.x, s.y, s.z); s.mesh.lookAt(_p.set(s.x + s.vx, s.y + s.vy, s.z + s.vz)); s.mesh.rotateY(Math.PI);
  if (NETF.client) { if (s.t > 14) killShot(s); return; }
  const gy = Math.max(heightAt(s.x, s.z), WATER), hit = s.y <= gy ? { x: s.x, y: gy, z: s.z } : segment(ox, oy, oz, s.x, s.y, s.z);
  if (hit || s.t > 14) {
    const x = hit ? hit.x : s.x, y = hit ? hit.y : s.y, z = hit ? hit.z : s.z; killShot(s);
    explosionFx(x, y, z, 1.3); sfx('boom', { x, y, z, big: 1.3, kind: 'rocket' }); jcfg.fx('missile', x, y, z);
    warheadBlast(x, y, z, HYDRA_WH, s.owner, s.rk === 'apk' ? 'APKWS' : 'Hydra 70', 'ground');
    if (s.rk === 'apk') for (const v of vehicles) if (v.alive && !v.crate && Math.hypot(v.x - x, v.z - z) < 3.5 && !(s.owner && s.owner.team === v.team)) VEH.hit?.(v, { dmg: 2500, pen: 1 }, s.owner);
  }
}
// 1,179 steel darts in a cone along the rocket's path: cruel against men in the open, nothing against a vehicle
function flechette(s) {
  killShot(s); const sp = Math.hypot(s.vx, s.vy, s.vz) || 1, ux = s.vx / sp, uy = s.vy / sp, uz = s.vz / sp;
  puff(s.x, s.y, s.z, 0xd8d2c4, 2.5, 3, 0, 0, 0); sfx('boom', { x: s.x, y: s.y, z: s.z, big: 0.4, kind: 'gl' }); jcfg.fx('bomblet', s.x, s.y, s.z);
  for (const a of actors) {
    if (!a.alive || a.jet || (s.owner && s.owner.team === a.team && a !== s.owner)) continue;
    const dx = a.p.x - s.x, dy = a.p.y + 1 - s.y, dz = a.p.z - s.z, along = dx * ux + dy * uy + dz * uz; if (along < 0 || along > 260) continue;
    const off = Math.hypot(dx - ux * along, dy - uy * along, dz - uz * along); if (off > 5 + along * 0.11 || Math.random() > 0.6) continue;
    if (segment(s.x, s.y, s.z, a.p.x, a.p.y + 1, a.p.z)) continue;
    damage(a, { zone: Math.random() < 0.3 ? 'head' : 'chest', dmg: 130, attacker: s.owner, weapon: 'Hydra 70 flechette', dist: along, dir: { x: ux, y: uy, z: uz }, x: a.p.x, y: a.p.y + 1, z: a.p.z });
  }
  for (let i = 0; i < 6; i++) { const t = 40 + i * 35, gx = s.x + ux * t + (Math.random() - .5) * t * 0.15, gz = s.z + uz * t + (Math.random() - .5) * t * 0.15; puff(gx, heightAt(gx, gz) + 0.4, gz, 0x8a7a60, 1.6, 2, 0, 0.5, 0); }
}
function explodeMissile(s, tg) {
  killShot(s); explosionFx(s.x, s.y, s.z, 1.6); sfx('boom', { x: s.x, y: s.y, z: s.z, big: 1.6, kind: 'rocket' }); jcfg.fx('missile', s.x, s.y, s.z);
  for (const j of jets) { if (!j.alive || j.team === s.team) continue; const d = Math.hypot(j.x - s.x, j.y - s.y, j.z - s.z); if (d < 30) hurtJet(j, (d < 10 ? 1100 : 1100 * (1 - (d - 10) / 20)) * (s.heat ? 0.8 : 1), s.owner); }
  if (s.y - heightAt(s.x, s.z) < 8) warheadBlast(s.x, s.y, s.z, { r: 14, lethal: 5, dmg: 300, kind: 'rocket', big: 1.6, vehMul: 1, veh: 300 }, s.owner, s.sam ? 'SAM' : s.heat ? 'AIM-9' : 'AIM-120', 'ground');
}
// a GBU-12: falls with drag; with a laser spot it glides to it (bang-bang canards, about 2.5 g), 1.1 m CEP
function bombStep(s, dt) {
  const sp = Math.hypot(s.vx, s.vy, s.vz) || 1, drag = 0.00012 * sp * sp, bk = s.bk || 'gbu';
  s.vx -= s.vx / sp * drag * dt; s.vy -= (s.vy / sp * drag + G) * dt; s.vz -= s.vz / sp * drag * dt;
  const spot = bk === 'gbu' ? s.from?.spi : GPS.includes(bk) ? s.tp : null;
  if (spot && s.t > 0.8) {
    const cep = bk === 'gbu' ? 2.2 : bk === 'gbu38' ? 5 : 10; s.ox ??= (Math.random() - .5) * cep; s.oz ??= (Math.random() - .5) * cep;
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
  // cluster bombs open about 300 m up; the Mk-82's airburst fuze fires a few metres over the ground
  if ((bk === 'cbu87' || bk === 'cbu103') && s.t > 1.2 && s.y - gy < 300) { openCluster(s, gy); return; }
  if (bk === 'mk82' && s.y - gy < 3.5) { killShot(s); bombBlast(s.x, gy + 3, s.z, s.vx, s.vz, s.owner, 'Mk-82'); return; }
  const hit = s.y <= gy ? { x: s.x, y: gy, z: s.z } : segment(ox, oy, oz, s.x, s.y, s.z);
  if (hit || s.t > 60) { killShot(s); bombBlast(hit ? hit.x : s.x, hit ? hit.y : s.y, hit ? hit.z : s.z, s.vx, s.vz, s.owner, WNAME[bk] === 'GBU-12' ? 'GBU-12' : WNAME[bk]); }
}
// a CBU's case splits open and 202 bomblets (here about 40 that matter) rain down on an oval along its path
const bomblets = [];
function openCluster(s, gy) {
  killShot(s); puff(s.x, s.y, s.z, 0xcfc8b8, 4, 4, 0, 0, 0); sfx('boom', { x: s.x, y: s.y, z: s.z, big: 0.5, kind: 'gl' });
  const h = s.y - gy, tf = Math.max(2, h / Math.max(25, -s.vy * 0.8)), hs = Math.hypot(s.vx, s.vz) || 1, ux = s.vx / hs, uz = s.vz / hs;
  const cx = s.x + s.vx * tf * 0.55, cz = s.z + s.vz * tf * 0.55, name = s.bk === 'cbu103' ? 'CBU-103' : 'CBU-87';
  for (let i = 0; i < 40; i++) { const r = Math.sqrt(Math.random()), a = Math.random() * Math.PI * 2, al = Math.cos(a) * r * 80, ac = Math.sin(a) * r * 35;
    bomblets.push({ x: cx + ux * al - uz * ac, z: cz + uz * al + ux * ac, t: tf + Math.random() * 1.2, owner: s.owner, name, n: i }); }
}
function updateBomblets(dt) {
  for (let i = bomblets.length - 1; i >= 0; i--) {
    const b = bomblets[i]; if ((b.t -= dt) > 0) continue; bomblets.splice(i, 1);
    const y = Math.max(heightAt(b.x, b.z), WATER); explosionFx(b.x, y, b.z, 0.6); if (b.n % 5 === 0) sfx('boom', { x: b.x, y, z: b.z, big: 1.4, kind: 'rocket' }); jcfg.fx('bomblet', b.x, y, b.z);
    warheadBlast(b.x, y, b.z, BLU97_WH, b.owner, b.name, 'ground');
    for (const v of vehicles) if (v.alive && !v.crate && Math.hypot(v.x - b.x, v.z - b.z) < 4 && !(b.owner && b.owner.team === v.team)) VEH.hit?.(v, { dmg: 1800, pen: 1 }, b.owner);
  }
}
// a 500 lb bomb going off: the blast code does the round zones; on top of that the fragment pattern is an
// 80 x 30 m ellipse along the bomb's path (deadly), soft vehicles go inside 20 m, and everyone to 250 m is shaken
export function bombBlast(x, y, z, vx, vz, owner, wname = 'GBU-12') {
  jcfg.fx('bomb', x, y, z);
  bombFx(x, y, z); sfx('boom', { x, y, z, big: 7, kind: 'rocket' });
  warheadBlast(x, y, z, { ...GBU_WH, big: 0 }, owner, wname, 'ground');
  const h = Math.hypot(vx, vz) || 1, ux = vx / h, uz = vz / h;
  for (const a of actors) {
    if (!a.alive || a.jet) continue;
    const dx = a.p.x - x, dz = a.p.z - z, d = Math.hypot(dx, dz), along = dx * ux + dz * uz, across = -dx * uz + dz * ux;
    if (d < 250) { a.supp = Math.min(1, (a.supp || 0) + (1 - d / 250)); if (a.isPlayer) thooks.onConcuss?.(Math.max(0, 1 - d / 250) * 0.9, x, z); }
    if (owner && owner.team === a.team && a !== owner) continue;
    if ((along / 40) ** 2 + (across / 15) ** 2 < 1 && !segment(x, y + 1, z, a.p.x, a.p.y + 1, a.p.z)) damage(a, { zone: 'chest', dmg: 600, explosive: true, attacker: owner, weapon: wname, dist: d, dir: { x: dx / (d || 1), y: 0.4, z: dz / (d || 1) }, x: a.p.x, y: a.p.y + 1, z: a.p.z });
  }
  for (const v of vehicles) if (v.alive && Math.hypot(v.x - x, v.z - z) < 20 && !(owner && owner.team === v.team)) VEH.hit?.(v, { dmg: 5000, pen: 1 }, owner);
}

// where a bomb released now would land (no guidance), and whether a guided one could reach the laser spot
export function bombSolution(j, kind) {
  kind = isBomb(kind) ? kind : isBomb(j.sel) ? j.sel : 'gbu';
  let x = j.x, y = j.y - 1, z = j.z, vx = j.vel.x, vy = j.vel.y, vz = j.vel.z, t = 0;
  for (let k = 0; k < 400; k++) { const sp = Math.hypot(vx, vy, vz) || 1, dr = 0.00012 * sp * sp; vx -= vx / sp * dr * 0.1; vy -= (vy / sp * dr + G) * 0.1; vz -= vz / sp * dr * 0.1; x += vx * 0.1; y += vy * 0.1; z += vz * 0.1; t += 0.1; if (y <= Math.max(heightAt(x, z), WATER)) break; }
  const out = { x, y: Math.max(heightAt(x, z), WATER), z, t, inRange: false, kind, guided: kind === 'gbu' || GPS.includes(kind) };
  // guided bombs can glide a long way to the spot; the others land where they fall (a cluster's oval is forgiving)
  if (j.spi) { const miss = Math.hypot(j.spi.x - x, j.spi.z - z), reach = out.guided ? (kind === 'cbu103' ? 80 + t * t * 6 : 120 + t * t * 9) : kind === 'cbu87' ? 55 : 25; out.miss = miss; out.inRange = miss < reach && t > (out.guided ? 3 : 1.5); }
  return out;
}
// where a rocket fired now would hit (the A-10's rocket pipper): the same physics as hydraStep, run ahead
export function rocketImpact(j) {
  const f = fwdOf(j, new THREE.Vector3()), u = upOf(j, new THREE.Vector3());
  let x = j.x + f.x * 1.2 - u.x * 0.6, y = j.y + f.y * 1.2 - u.y * 0.6, z = j.z + f.z * 1.2 - u.z * 0.6, vx = j.vel.x + f.x * 45, vy = j.vel.y + f.y * 45 + 0.004 * 45, vz = j.vel.z + f.z * 45, t = 0;
  for (let k = 0; k < 400; k++) { const dt = 0.04, sp = Math.hypot(vx, vy, vz) || 1, acc = t < 1.1 ? 520 : 0, dr = 0.00008 * sp * sp; vx += vx / sp * (acc - dr) * dt; vy += (vy / sp * (acc - dr) - G) * dt; vz += vz / sp * (acc - dr) * dt; x += vx * dt; y += vy * dt; z += vz * dt; t += dt; if (y <= Math.max(heightAt(x, z), WATER)) return { x, y: Math.max(heightAt(x, z), WATER), z, t }; }
  return null;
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
let respawnT = new Map(), jetFrame = 0;
export function updateJets(dt) {
  const me = jcfg.me(), client = NETF.client, L = listenerPos(); jetFrame++;
  for (const j of [...jets]) {
    if (!j.alive) {
      j.deadT += dt;
      // a wreck in the air falls and burns; on the ground it stays a while, then a new jet is rolled out
      if (!j.onGround && j.y > heightAt(j.x, j.z) + 1) { j.vel.y -= G * dt; j.x += j.vel.x * dt; j.y += j.vel.y * dt; j.z += j.vel.z * dt; rotLocal(j, 1, 0, 0.3, dt * 1.2); place(j); if (Math.random() < dt * 20) puff(j.x, j.y, j.z, 0x1e1c1a, 3, 4, 0, 1, 0); if (j.y <= heightAt(j.x, j.z) + 1) { j.onGround = true; explosionFx(j.x, j.y, j.z, 3); sfx('boom', { x: j.x, y: j.y, z: j.z, big: 3, kind: 'vehicle' }); j.fire = burn(j.x, j.y, j.z, 2, 40); } }
      if (!client && j.deadT > 60) { const f = fieldOf(j.team), slot = j.slot; removeJet(j); if (f && slot < HOME_SLOTS) respawnT.set(f.team + slot, 240); } // (a lost aircraft is back at its field 5 minutes after it went down) // bought jets aren't replaced
      continue;
    }
    j.fT = Math.max(0, (j.fT || 0) - dt); j.cT = Math.max(0, (j.cT || 0) - dt); j.warn = Math.max(0, (j.warn || 0) - dt);
    const mine = j.pilot === me && me;
    const sim = mine || (!client && !(j.pilot && j.pilot.remote));
    if (sim) {
      if (j.pilot?.ai && !client && !j.spec.tilt) pilotAI(j, dt);
      if (!j.pilot && !j.spec.tilt) { j.ctl.pitch = j.ctl.roll = j.ctl.yaw = 0; j.ctl.brake = true; j.throttle = j.onGround ? 0 : j.throttle; if (!j.onGround) instructor(j, _v.set(fwdOf(j).x, 0, fwdOf(j).z).normalize()); }
      const r = fly(j, dt);
      if (r === 'crash') { if (!client) destroyJet(j, 'crash'); else jcfg.send?.({ t: 'jet', a: 'crash' }); }
      else if (r === 'land' && j.pilot?.isPlayer) jcfg.msg?.('Touchdown', 1.2);
      // the map's edge: turn back
      const out = Math.max(Math.abs(j.x) - PLAYX, Math.abs(j.z) - PLAYZ);
      j.oob = out > 600 ? j.oob + dt : 0; if (out > 1800 || j.oob > 12) { if (!client) destroyJet(j, 'crash'); }
    } else if (j.net) { follow(j, dt); if (j.spec.tilt) { syncEuler(j); j.nac += Math.max(-8 * dt, Math.min(8 * dt, (j.nacNet ?? j.nac) - j.nac)); } }
    else if (!j.onGround) { j.x += j.vel.x * dt; j.y += j.vel.y * dt; j.z += j.vel.z * dt; }
    j.idleT = j.pilot ? 0 : (j.idleT || 0) + dt;
    if (!client) { if (!j.spec.tilt) lockStep(j, dt); else if (j.rearmT <= 0 && (j.gun < j.spec.gun || j.flares < j.spec.flares || j.chaff < j.spec.chaff) && canRearm(j)) { startRearm(j, 'troops'); if (j.pilot?.isPlayer) jcfg.msg?.('On your airfield: rearming the guns, flares and chaff (10 s)', 2); } if (j.rearmT > 0 && (j.rearmT -= dt) <= 0) finishRearm(j); }
    else if (mine && !j.spec.tilt) lockStep(j, dt);
    place(j); poseCrew(j); if (j.spec.tilt) { if (!sim) j.turn += j.rpm * (j.nac > 45 ? 41.6 : 34.9) * dt; poseTilt(j, dt); }
    // a gun counts as firing only while someone is holding its trigger: a bot pilot that turns away from a fight
    // (its target shot down, a missile to dodge, heading home) stops calling the gun, and the cannon sound used to loop on
    if (j.firing && jetFrame - (j.gunF ?? -9) > 2) j.firing = false;
    // engine and cannon sound
    const d = Math.hypot(L.x - j.x, L.y - j.y, L.z - j.z);
    if (j.voice && !j.voice.real && hasSound('a10_engine')) { j.voice.stop(); j.voice = null; } // its recordings have just loaded
    if (j.spec.tilt) { const on = j.rpm > 0.02 && j.alive; if (on && !j.voice) j.voice = ospreyVoice(); if (j.voice) { if (on) { const f = fwdOf(j); j.voice.update(j.rpm, j.coll || 0, j.nac, { x: j.x, y: j.y, z: j.z }, (!!mine && jetEars.cockpit) || me?.p?.ob?.j === j, { vx: j.vel.x, vy: j.vel.y, vz: j.vel.z, fx: f.x, fy: f.y, fz: f.z, sp: j.vel.length(), me: !!mine }); } else { j.voice.stop(); j.voice = null; } } }
    else if (j.pilot || j.throttle > 0.05) { if (!j.voice) { j.voice = jetVoice(j.type, !!j.coldStart); j.coldStart = false; } const f = fwdOf(j); j.voice?.update(Math.max(0.15, j.throttle), j.spec.ab && j.throttle > 0.95 ? 1 : 0, mine ? 0.55 : 1, { x: j.x, y: j.y, z: j.z }, !!mine && jetEars.cockpit, { vx: j.vel.x, vy: j.vel.y, vz: j.vel.z, fx: f.x, fy: f.y, fz: f.z, sp: j.vel.length(), me: !!mine }); }
    else if (j.voice) { j.voice.stop(j.alive && j.onGround); j.voice = null; }
    if (j.firing || j.cvoice) { if (!j.cvoice) j.cvoice = cannonVoice(j.spec.gunDef === GAU8 ? 'a10' : j.type); j.cvoice?.set(j.firing, Math.min(1, 900 / (200 + d)), { x: j.x, y: j.y, z: j.z }, !!mine); }
    if (j.hp < (j.spec.tilt ? 700 : 450) && Math.random() < dt * 12) puff(j.x, j.y, j.z + 0, j.hp < 200 ? 0x1e1c1a : 0x55504a, 1.4, 3, 0, 0.5, 0);
  }
  if (!client) {
    for (const [k, t] of respawnT) { const tt = t - dt; if (tt > 0) { respawnT.set(k, tt); continue; } respawnT.delete(k); const f = TEAMFIELDS.find(q => q.team === k[0]); if (!f) continue; const slot = +k.slice(1), p = parkSpot(f, slot, SLOT_TYPE[slot]); if (jets.some(q => q.alive && Math.hypot(q.x - p.x, q.z - p.z) < 25)) { respawnT.set(k, 10); continue; } const j = spawnJet(f.team, p.x, p.z, p.yaw, 0, SLOT_TYPE[slot]); j.slot = slot; jcfg.feed?.(f.team, `A new ${j.spec.name} is ready at ${f.name}`); }
    samSites(dt); updateFerry(dt);
  }
  updateShots(dt); if (!client) updateBomblets(dt);
}
function follow(j, dt) {
  const n = j.net, k = Math.min(1, dt * 10);
  n.x += n.vx * dt; n.y += n.vy * dt; n.z += n.vz * dt;
  j.x += (n.x - j.x) * k; j.y += (n.y - j.y) * k; j.z += (n.z - j.z) * k;
  j.q.slerp(n.q, k); j.vel.set(n.vx, n.vy, n.vz);
}
// rearming: stopped on your own airfield; takes 10 s, and patches the jet up too
export function canRearm(j) { return j.alive && j.onGround && j.vel.length() < 2 && onOwnField(j) && j.rearmT <= 0; }
export function startRearm(j, lo) { if (!canRearm(j) || !j.spec.LO[lo]) return false; j.rearmT = 10; j.nextLo = lo; return true; }
function finishRearm(j) { const T = j.spec; loadOut(j, j.nextLo || j.lo); j.gun = T.gun; j.flares = T.flares; j.chaff = T.chaff; j.hp = T.hp; if (j.pilot?.isPlayer) jcfg.msg?.(`Rearmed · ${T.LO[j.lo].name}`, 2); }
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
    const empty = emptyOf(j);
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
    if ((empty || j.hp < j.spec.hp * 0.7) && canRearm(j)) { startRearm(j, j.type === 'a10' ? ['cas', 'troops', 'precision', 'armor'][Math.floor(Math.random() * 4)] : count(j, 'gbu') || Math.random() < 0.6 ? 'strike' : 'mixed'); b.st = 'parked'; b.t = 0; return; }
    if (b.st === 'parked' && b.t < 3) { j.throttle = 0; c.brake = true; return; }
    // take off along the runway
    b.st = 'takeoff'; j.gear = true; j.throttle = 1;
    const hd = f ? f.dir : Math.sign(-fwd.x) || 1, posR = (j.z - (f ? f.z : j.z)) * hd, headR = fwd.z * hd;
    c.yaw = Math.max(-1, Math.min(1, -posR * 0.03 - headR * 3));
    c.roll = 0; c.pitch = sp > j.spec.rot + 2 ? 1 : 0; return;
  }
  if (j.gear && alt > 40) j.gear = false;
  // missiles coming: flares and a hard break
  const threat = shots.find(m => m.k === 'm' && m.tgt === j && Math.hypot(m.x - j.x, m.y - j.y, m.z - j.z) < 3000);
  if (threat) { if (threat.sam || threat.heat) dropFlares(j); else dropChaff(j); const tx = threat.x - j.x, tz = threat.z - j.z; aim.set(-tz, 0.1, tx).normalize(); if (aim.dot(fwd) < 0) aim.negate(); aim.y = 0.1; aim.normalize(); }
  else {
    if (b.thinkT <= 0) { b.thinkT = 2; think(j, b); }
    if (b.st === 'rtb') land(j, b, aim);
    else if (b.st === 'fight' && b.tgt?.alive && !b.tgt.onGround) {
      const t = b.tgt, d = Math.hypot(t.x - j.x, t.y - j.y, t.z - j.z), lead = Math.min(3, d / 900);
      goTo(t.x + t.vel.x * lead, t.y + t.vel.y * lead, t.z + t.vel.z * lead);
      const msl = j.type === 'a10' ? 'aim9' : 'aim';
      j.sel = count(j, msl) && d > (msl === 'aim9' ? 600 : 1200) && d < (msl === 'aim9' ? 2900 : SENSE.air - 100) ? msl : 'gun';
      if (j.sel === msl && j.lock === t && locked(j) && (b.relT -= dt) <= 0 && shots.filter(m => m.k === 'm' && m.from === j && m.tgt === t).length < 1) { fireMissile(j, t, null, msl === 'aim9'); b.relT = 6; }
      const ang = Math.acos(Math.max(-1, Math.min(1, _v.set(t.x - j.x, t.y - j.y, t.z - j.z).normalize().dot(fwd))));
      gunStep(j, dt, j.sel === 'gun' && d < 1000 && ang < 0.03);
      if (d > 1500) thr = 1; else thr = 0.85;
    } else if (b.st === 'bomb' && b.gt) {
      const g = b.gt; j.sel = b.bk && count(j, b.bk) ? b.bk : 'gbu'; j.spi = new THREE.Vector3(g.x, heightAt(g.x, g.z), g.z);
      const want = heightAt(g.x, g.z) + j.spec.bombAlt, s = bombSolution(j);
      // unguided: steer so the fall line runs over the target (aim off by how far the impact point is out to the side)
      let ax = g.x, az = g.z; if (!s.guided) { const hd = Math.hypot(j.vel.x, j.vel.z) || 1, ux = j.vel.x / hd, uz = j.vel.z / hd, ex = s.x - g.x, ez = s.z - g.z, side = -ex * uz + ez * ux; if (Math.hypot(g.x - j.x, g.z - j.z) < 5000) { ax -= -uz * side * 1.5; az -= ux * side * 1.5; } }
      // too close to line up a free-fall bomb: run out a few kilometres and come back round
      const dg = Math.hypot(g.x - j.x, g.z - j.z); if (!s.guided && dg < 1300 && s.miss > 150) b.out = true; if (b.out && dg > 3400) b.out = false;
      if (b.out) { const hd = Math.hypot(j.vel.x, j.vel.z) || 1; ax = j.x + j.vel.x / hd * 2000; az = j.z + j.vel.z / hd * 2000; }
      goTo(ax, Math.max(want, j.y), az); aim.y = Math.max(-0.1, Math.min(0.25, (want - j.y) / 1500)); aim.normalize();
      if (s.inRange && !b.out && (b.relT -= dt) <= 0 && count(j, j.sel)) { dropBomb(j, j.sel); b.relT = 1.2; b.drops = (b.drops || 0) + 1; if (b.drops >= (g.n > 6 ? 2 : 1)) { b.st = 'egress'; b.t = 0; b.drops = 0; } }
      thr = 0.85;
    } else if (b.st === 'agm' && b.gt) {
      // Maverick: run in at a few hundred metres, the seeker on the vehicle, fire from 1.5 to 6 km, then turn away
      const v = b.tv, gy = v ? heightAt(v.x, v.z) : 0, d = v ? Math.hypot(v.x - j.x, v.z - j.z) : 0;
      if (!v?.alive || !count(j, 'agm')) { b.st = 'egress'; b.t = 0; j.podLock = null; }
      else {
        j.sel = 'agm'; j.podLock = { v }; goTo(v.x, Math.max(gy + 600, j.y), v.z); aim.y = Math.max(-0.12, Math.min(0.2, (gy + 600 - j.y) / 1200)); aim.normalize();
        const ang = Math.acos(Math.max(-1, Math.min(1, _v.set(v.x - j.x, gy - j.y, v.z - j.z).normalize().dot(fwd))));
        if (d < 6000 && d > 1500 && ang < 0.25 && gLocked(j) && (b.relT -= dt) <= 0) { fireAGM(j, j.glock); b.relT = 4; b.shots = (b.shots || 0) + 1; if (b.shots >= (g_n(b) > 6 ? 2 : 1)) { b.st = 'egress'; b.t = 0; b.shots = 0; j.podLock = null; } }
        if (d < 1300) { b.st = 'egress'; b.t = 0; j.podLock = null; }
      }
      thr = 0.85;
    } else if (b.st === 'strafe' && b.gt) {
      // gun or rocket runs: line up from a few kilometres out, dive at the target, pull out low, go round for another pass
      const g = b.gt, gy = heightAt(g.x, g.z), d = Math.hypot(g.x - j.x, g.z - j.z), a10 = j.type === 'a10', hi = a10 ? 650 : 900, low = a10 ? 140 : 280;
      j.sel = isRocket(b.wep) && count(j, b.wep) ? b.wep : 'gun'; if (j.sel === 'apk') j.spi = new THREE.Vector3(g.x, gy, g.z);
      const run = a10 ? 2600 : 3200;
      if (d > run || b.pull) { goTo(g.x, gy + hi, g.z); aim.y = Math.max(-0.05, Math.min(0.2, (gy + hi - j.y) / 1200)); aim.normalize(); if (b.pull && d > run - (a10 ? 500 : 700)) b.pull = false; }
      else {
        // aim a little high for the drop: shells and rockets fall on the way down
        const rkt = isRocket(j.sel), tof = d / (rkt ? sp + 520 : sp + j.spec.gunDef.v0), drop = 0.5 * G * tof * tof * (rkt ? 0.8 : 1);
        goTo(g.x, gy + 1 + drop, g.z); const ang = Math.acos(Math.max(-1, Math.min(1, aim.dot(fwd))));
        if (rkt) { if (d < 2300 && d > 800 && ang < (j.sel === 'apk' ? 0.08 : 0.03) && rocketStep(j, dt, true)) fireRocket(j, j.sel); gunStep(j, dt, false); }
        else gunStep(j, dt, d < (a10 ? 1600 : 1400) && ang < 0.02);
        if (alt < low || d < 350) { b.pull = true; b.passes = (b.passes || 0) + 1; if (b.passes > 2) { b.st = 'egress'; b.t = 0; b.passes = 0; } }
      }
      thr = d < run && !b.pull ? (a10 ? 0.75 : 0.55) : 0.9;
    } else {
      // patrol: a wide circle over the middle of the map on your side, 1,500 m up (an A-10 lower)
      const cx = f ? (f.x0 + f.x1) / 2 * 0.35 : 0, cz = f ? f.z * 0.3 : 0, ang = b.t * 0.05 + j.id;
      let px = cx + Math.cos(ang) * 2200, pz = cz + Math.sin(ang) * 2200;
      // keep clear of the other side's anti-air
      for (const q of jcfg.aa()) if (q.team !== j.team) { const dx = px - q.x, dz = pz - q.z, dd = Math.hypot(dx, dz) || 1; if (dd < 3200) { px = q.x + dx / dd * 3200; pz = q.z + dz / dd * 3200; } }
      const pa = j.spec.patrol; px = Math.max(-PLAYX + 600, Math.min(PLAYX - 600, px)); pz = Math.max(-PLAYZ + 600, Math.min(PLAYZ - 600, pz)); goTo(px, heightAt(px, pz) + pa, pz); aim.y = Math.max(-0.15, Math.min(0.3, (heightAt(j.x, j.z) + pa - j.y) / 1500)); aim.normalize(); thr = 0.8;
      if (b.st === 'egress' && b.t > 12) b.st = 'patrol';
    }
  }
  // the ground comes first: no steep dives low down, and a hard pull-out if the ground is coming up
  if (b.st !== 'rtb') { const floor = alt < 500 ? 0 : alt < 1500 ? -0.35 : -0.7; if (aim.y < floor && !(b.st === 'strafe' && !b.pull)) { aim.y = floor; aim.normalize(); } }
  const look = 3 + sp / 90, minAlt = b.st === 'rtb' ? 30 : b.st === 'strafe' && !b.pull ? (j.type === 'a10' ? 60 : 90) : j.type === 'a10' ? 180 : 250;
  let danger = false;
  for (const k of [0.4, 0.7, 1]) { const ax = j.x + j.vel.x * look * k, az = j.z + j.vel.z * look * k, ay = j.y + j.vel.y * look * k; if (ay < Math.max(heightAt(ax, az), WATER) + minAlt) danger = true; }
  if (danger || alt < minAlt * 0.6) b.recover = 2.5;
  if (b.st === 'rtb' && b.wp < 2 && (danger || alt < 120)) b.recover = 2.5; // coming home: the ground still comes first until short final
  if ((b.recover = (b.recover || 0) - dt) > 0 && (b.st !== 'rtb' || b.wp < 2)) { aim.set(fwd.x, 0, fwd.z).normalize(); aim.y = 0.75; aim.normalize(); thr = 1; }
  if (j.y > 3800) { aim.y = Math.min(aim.y, -0.05); aim.normalize(); }
  instructor(j, aim);
  j.throttle += (thr - j.throttle) * Math.min(1, dt * 2);
  if (b.st !== 'rtb') j.gear = alt < 40;
}
const emptyOf = j => (j.type === 'a10' ? !count(j, 'agm') && !firstOf(j, BOMBS) && !firstOf(j, ROCKETS) : !count(j, 'aim') && !count(j, 'gbu')) && j.gun < 60;
const g_n = b => b.gt?.n || 0;
function think(j, b) {
  const empty = emptyOf(j), hurt = j.hp < j.spec.hp * 0.45, a10 = j.type === 'a10';
  if (b.st === 'rtb') { if (!empty && !hurt) {} else return; }
  if (empty || hurt) { b.st = 'rtb'; b.wp = 0; j.podLock = null; return; }
  // enemy jets in the air nearby (an A-10 only takes on one that comes close)
  const foe = jets.filter(t => t.alive && t.team !== j.team && !t.onGround && Math.hypot(t.x - j.x, t.z - j.z) < (a10 ? 2500 : count(j, 'aim') ? SENSE.air : 2500)).sort((p, q) => Math.hypot(p.x - j.x, p.z - j.z) - Math.hypot(q.x - j.x, q.z - j.z))[0];
  if (foe && (count(j, a10 ? 'aim9' : 'aim') || j.gun > 40)) { b.st = 'fight'; b.tgt = foe; j.podLock = null; return; }
  if (b.st === 'egress' && b.t < 10) return;
  if ((b.st === 'bomb' || b.st === 'strafe' || b.st === 'agm') && b.gt && b.t < 60) return;
  // something on the ground the side has seen, with no friendlies close to it
  const known = jcfg.known(j.team) || [];
  const clusters = known.map(k => ({ x: k.x, z: k.z, n: known.filter(o => Math.hypot(o.x - k.x, o.z - k.z) < 60).length + (k.veh ? 4 : 0) }))
    .filter(k => !actors.some(a => a.alive && a.team === j.team && !a.jet && Math.hypot(a.p.x - k.x, a.p.z - k.z) < 70))
    .sort((p, q) => q.n - p.n);
  const g = clusters[0];
  if (g && a10) {
    // the A-10: a Maverick for a vehicle, rockets for a group, bombs, then the gun
    let tv = null, bd = 60; for (const v of vehicles) if (enemyVeh(j, v)) { const d = Math.hypot(v.x - g.x, v.z - g.z); if (d < bd) { bd = d; tv = v; } }
    if (tv && count(j, 'agm')) { b.st = 'agm'; b.gt = g; b.tv = tv; b.t = 0; b.relT = 0; return; }
    // vehicles: a Maverick, then guided or cluster bombs, then rockets; men in the open: cluster and airburst bombs first
    const rk = firstOf(j, tv ? ['apk', 'lau', 'lauf'] : ['lauf', 'lau', 'apk']), bomb = firstOf(j, tv ? ['cbu103', 'gbu38', 'gbu', 'cbu87', 'mk82'] : ['cbu87', 'mk82', 'cbu103', 'gbu', 'gbu38']);
    if (bomb && (tv || g.n >= 3 || !rk)) { b.st = 'bomb'; b.bk = bomb; b.gt = g; b.t = 0; b.relT = 0; return; }
    if (rk && (tv || g.n >= 2)) { b.st = 'strafe'; b.wep = rk; b.gt = g; b.t = 0; b.pull = false; return; }
    if (bomb) { b.st = 'bomb'; b.bk = bomb; b.gt = g; b.t = 0; b.relT = 0; return; }
    if (j.gun > 60) { b.st = 'strafe'; b.wep = 'gun'; b.gt = g; b.t = 0; b.pull = false; return; }
  }
  if (g && count(j, 'gbu')) { b.st = 'bomb'; b.gt = g; b.t = 0; b.relT = 0; return; }
  if (g && j.gun > 60 && g.n >= 2) { b.st = 'strafe'; b.wep = 'gun'; b.gt = g; b.t = 0; b.pull = false; return; }
  if (b.st !== 'egress') b.st = 'patrol';
}
// coming home: a long final approach lined up with the runway, gear down, a gentle touchdown, then brakes
function land(j, b, aim) {
  const f = fieldOf(j.team); if (!f) return;
  // land towards the parking end (the approach then stays over the map), taxi back, turn round
  const d = -f.dir, th = d > 0 ? f.x0 + 150 : f.x1 - 150, gy = f.h;
  const A = j.spec.app, W = [{ x: th - d * 4200, y: gy + 500, s: A[0] }, { x: th - d * 2200, y: gy + 170, s: A[1] }, { x: th - d * 300, y: gy + 18, s: A[2] }, { x: th + d * 400, y: gy + GEAR_H, s: A[3] }];
  // only turn onto the approach when already heading down it; otherwise swing out past its start and come round
  const along = j.vel.x * d / Math.max(1, j.vel.length());
  if (b.wp === 0 && Math.hypot(j.x - W[0].x, j.z - f.z) < 1200) { if (along > 0.75) b.wp = 1; else b.wide = true; }
  if (b.wide && b.wp === 0) { if ((W[0].x - j.x) * d > 1800) b.wide = false; else { aim.set(W[0].x - d * 2600 - j.x, W[0].y + 100 - j.y, f.z - j.z).normalize(); j.throttle = j.vel.length() > W[0].s * 1.25 ? 0.4 : 0.8; return; } }
  if (b.wp === 1 && (j.x - W[1].x) * d > 0) b.wp = 2;
  if (b.wp === 2 && (j.x - W[2].x) * d > 0) b.wp = 3;
  // a long way off and on the wrong side: go round to the start of the approach first
  if (b.wp === 0) { aim.set(W[0].x - j.x, W[0].y - j.y, f.z - j.z).normalize(); j.throttle = 0.8; return; }
  const w = W[b.wp];
  const ahead = (j.x - w.x) * d, look = Math.min(-400, ahead);
  aim.set(w.x + d * 400 - j.x, w.y - j.y, f.z - j.z).normalize();
  if (b.wp >= 2) { j.gear = true; aim.y = Math.max(-0.08, Math.min(0.02, aim.y)); aim.normalize(); }
  else if (b.wp === 1) { aim.y = Math.max(-0.12, aim.y); aim.normalize(); }
  void look;
  const sp = j.vel.length(); j.throttle = Math.max(0, Math.min(1, j.throttle + (w.s - sp) * 0.02));
  j.ctl.brake = sp > w.s + 15;
  if (j.onGround) { b.st = 'landed'; j.throttle = 0; j.ctl.brake = true; }
}
// Operations: a bot respawning may go straight into a free jet of its side (one bot per jet)
export function botPilot(a) {
  const j = jets.find(q => q.alive && !q.pilot && !q.spec.tilt && q.team === a.team && q.onGround && q.rearmT <= 0 && q.vel.length() < 1 && !q.claimed);
  if (!j) return false;
  if (actors.some(o => o.isPlayer && o.team === a.team && o.alive && Math.hypot(o.p.x - j.x, o.p.z - j.z) < 150)) return false; // a human walking over to it gets it
  if ((j.idleT || 0) < 20) return false;
  spawnActor(a, j.x + 4, j.z, 0); enterJet(a, j); BP.delete(j);
  return true;
}
// the commander buys another jet: it lands at the airfield 45 s later. Up to 4 jets a side at once.
export const MAX_JETS = 4, JET_DELAY = 45;
const ferry = [];
export function orderJet(team, type = 'f35') {
  const f = fieldOf(team); if (!f) return 'This map has no airfield for your side';
  const have = jets.filter(j => j.alive && j.team === team).length + ferry.filter(q => q.team === team).length + [...respawnT.keys()].filter(k => k[0] === team).length;
  if (have >= MAX_JETS + HOME_SLOTS - 2) return `Your side already has ${MAX_JETS + HOME_SLOTS - 2} jets (or they're on the way)`;
  ferry.push({ team, t: JET_DELAY, type: TYPES[type] ? type : 'f35' }); return null;
}
function updateFerry(dt) {
  for (const q of [...ferry]) {
    if ((q.t -= dt) > 0) continue;
    const f = fieldOf(q.team); if (!f) { ferry.splice(ferry.indexOf(q), 1); continue; }
    let slot = -1; for (let k = HOME_SLOTS; k < 9; k++) { const p = parkSpot(f, k, q.type); if (!jets.some(j => j.alive && j.team === q.team && j.slot === k) && !jets.some(j => j.alive && Math.hypot(j.x - p.x, j.z - p.z) < 25)) { slot = k; break; } }
    if (slot < 0) { q.t = 10; continue; }
    ferry.splice(ferry.indexOf(q), 1);
    const p = parkSpot(f, slot, q.type), j = spawnJet(q.team, p.x, p.z, p.yaw, 0, q.type); j.slot = slot;
    jcfg.feed?.(q.team, `The ${j.spec.name} the commander ordered is on the runway at ${f.name}`);
  }
}
export const jetsOnOrder = team => ferry.filter(q => q.team === team).map(q => Math.ceil(q.t));
const isFree = (j, team, type) => j.alive && !j.pilot && j.team === team && j.onGround && j.vel.length() < 1 && (!type || j.type === type);
export function freeJets(team, type) { return jets.filter(j => isFree(j, team, type)).length; }
export function jetFor(team, type) { return jets.find(j => isFree(j, team, type)); }

// ------------------------------------------------------------------ network
const r2 = x => Math.round(x * 100) / 100, r4 = x => Math.round(x * 10000) / 10000;
const SCODE = [null, 'aim', 'gbu', 'agm', 'lau', 'aim9', 'ecm', 'tgp', 'lauf', 'apk', 'mk82', 'gbu38', 'cbu87', 'cbu103'];
export const packJets = () => jets.map(j => [j.id, j.team, r2(j.x), r2(j.y), r2(j.z), r4(j.q.x), r4(j.q.y), r4(j.q.z), r4(j.q.w), r2(j.vel.x), r2(j.vel.y), r2(j.vel.z), Math.round(j.hp), j.pilot ? j.pilot.id : 0,
  (j.gear ? 1 : 0) | (j.onGround ? 4 : 0) | (j.alive ? 8 : 0), Math.round(j.throttle * 100), j.st.map(s => Math.max(0, SCODE.indexOf(s)).toString(36)).join(''), j.gun, j.flares, Math.ceil(j.rearmT), j.chaff, j.type, j.n.join(''), j.spec.tilt ? packTilt(j) : 0]);
export const packShots = () => shots.map(s => [s.id, s.k, r2(s.x), r2(s.y), r2(s.z), r2(s.vx), r2(s.vy), r2(s.vz), s.tgt?.id || 0, (s.sam ? 1 : 0) | (s.heat ? 2 : 0), s.decoy ? 1 : 0, s.bk || s.rk || 0]);
// joiner: mirror the host's jets; the one we fly is ours
export function applyJets(list, shotList, myActor, actorOf) {
  const seen = new Set();
  for (const e of list || []) {
    if (!Array.isArray(e) || e.length < 20) continue;
    const [id, team] = e; seen.add(id);
    let j = jets.find(q => q.id === id);
    const n = e.map((x, i) => i === 1 || i === 16 || i >= 21 ? x : +x || 0);
    if (!j) { j = spawnJet(team === 'B' ? 'B' : 'A', n[2], n[4], 0, id, TYPES[e[21]] ? e[21] : 'f35'); j.y = n[3]; j.q.set(n[5], n[6], n[7], n[8]); }
    const flags = n[14];
    if (!(flags & 8)) { if (j.alive) { j.vel.set(n[9], n[10], n[11]); destroyJet(j); } continue; }
    j.hp = n[12]; j.gun = n[17]; j.flares = n[18]; j.rearmT = n[19]; j.chaff = n[20] ?? j.chaff;
    const st = String(e[16] || ''), want = [...st].map(c => SCODE[parseInt(c, 36)] || null), cnt = [...String(e[22] ?? '')].map(c => +c || 0);
    if (want.join() !== j.st.join() || (cnt.length && cnt.join() !== j.n.join())) { j.st = want; j.n = cnt.length === want.length ? cnt : want.map(k => k ? PER[k] || 1 : 0); showStores(j); }
    const pid = n[13], pilot = pid ? actorOf(pid) : null;
    if (pilot !== j.pilot) { if (j.pilot) leaveJet(j.pilot, j.pilot !== myActor ? 'quiet' : j.onGround ? 'out' : 'eject'); if (pilot && pilot.alive) enterJet(pilot, j); }
    if (j.spec.tilt) { applyTilt(j, e[23], j.pilot === myActor); j.nacNet = j.nac; }
    if (j.pilot !== myActor) {
      j.net ||= { q: new THREE.Quaternion() }; Object.assign(j.net, { x: n[2], y: n[3], z: n[4], vx: n[9], vy: n[10], vz: n[11] }); j.net.q.set(n[5], n[6], n[7], n[8]);
      j.gear = !!(flags & 1); j.onGround = !!(flags & 4); j.throttle = n[15] / 100;
    }
  }
  for (const j of [...jets]) if (!seen.has(j.id)) removeJet(j);
  const ss = new Set();
  for (const e of shotList || []) {
    const [id, k] = e; ss.add(id); let s = shots.find(q => q.id === id);
    if (!s) { s = newShot({ id, k, x: +e[2], y: +e[3], z: +e[4], vx: +e[5], vy: +e[6], vz: +e[7], heat: !!(e[9] & 2), bk: k === 'b' && BOMBS.includes(e[11]) ? e[11] : undefined, rk: k === 'r' && ROCKETS.includes(e[11]) ? e[11] : undefined }); s.t = 0; }
    else { s.x += (+e[2] - s.x) * 0.5; s.y += (+e[3] - s.y) * 0.5; s.z += (+e[4] - s.z) * 0.5; s.vx = +e[5]; s.vy = +e[6]; s.vz = +e[7]; }
    s.tgt = jets.find(q => q.id === e[8]) || null; s.sam = !!(e[9] & 1); s.heat = !!(e[9] & 2); s.fooled = !!e[10]; if (s.tgt && s.k === 'm') s.tgt.warn = 1;
  }
  for (const s of [...shots]) if (!ss.has(s.id)) killShot(s);
}
// the pilot's computer says where the jet is
export const jetState = j => [r2(j.x), r2(j.y), r2(j.z), r4(j.q.x), r4(j.q.y), r4(j.q.z), r4(j.q.w), r2(j.vel.x), r2(j.vel.y), r2(j.vel.z), r2(j.throttle), j.gear ? 1 : 0, j.onGround ? 1 : 0, j.spec.tilt ? tiltState(j) : 0];
export function applyJetState(j, s) {
  if (!Array.isArray(s) || s.length < 13) return; const n = s.map(x => +x || 0);
  j.x = n[0]; j.y = n[1]; j.z = n[2]; j.q.set(n[3], n[4], n[5], n[6]).normalize(); j.vel.set(n[7], n[8], n[9]); j.throttle = Math.max(0, Math.min(1, n[10])); j.gear = !!n[11]; j.onGround = !!n[12];
  if (j.spec.tilt) { applyTiltState(j, s[13]); return; }
  if (j.onGround) { const f = fwdOf(j); j.yaw = Math.atan2(-f.x, -f.z); j.pitch = Math.max(0, Math.asin(Math.max(-1, Math.min(1, f.y)))); }
}
// host: what a joiner in a jet asks for
export function jetMsg(a, m) {
  const j = a.jet;
  switch (m.a) {
    case 'in': { const t = jets.find(q => q.id === m.id); if (t && t.alive && !t.pilot && t.team === a.team && t.onGround && a.alive && a.downed <= 0 && Math.hypot(t.x - a.p.x, t.z - a.p.z) < 9) enterJet(a, t); return; }
    case 'out': if (j && (j.spec.tilt || (j.onGround && j.vel.length() < 3))) leaveJet(a, 'out'); return;
    case 'ramp': { const t = j && j.spec.tilt ? j : jets.find(q => q.id === m.id && q.spec.tilt && a.p.ob?.j === q); if (t && t.alive) t.rampOpen = !t.rampOpen; return; }
    case 'seat': { const t = jets.find(q => q.id === m.id); if (t && t.spec.tilt && t.alive && !t.pilot && a.p.ob?.j === t && a.alive && a.downed <= 0) enterJet(a, t); return; }
    case 'eject': if (j) leaveJet(a, 'eject'); return;
    case 'crash': if (j) destroyJet(j, 'crash'); return;
    case 'rearm': if (j) return startRearm(j, m.lo) ? 'Rearming: 10 s' : 'Stop on your own airfield to rearm';
    case 'gun': { if (!j || !Array.isArray(m.o) || !Array.isArray(m.d)) return; const o = new THREE.Vector3(+m.o[0], +m.o[1], +m.o[2]), d = new THREE.Vector3(+m.d[0], +m.d[1], +m.d[2]).normalize(); if (o.distanceTo(_v.set(j.x, j.y, j.z)) > 80 || !Number.isFinite(d.x)) return; if (j.gun <= 0) return; j.gun--; const W = j.spec.gunDef; fireBullet(a, o, d, { ...W, v0: W.v0 + j.vel.length() * 0.9 }, { tracer: !!m.tr, he: !!m.he, net: true }); return; }
    case 'aim': { if (!j) return; const t = jets.find(q => q.id === m.id); if (t && t.team !== j.team && t.alive) fireMissile(j, t, null, !!m.heat); else fireMissile(j, null, null, !!m.heat); return; }
    case 'agm': { if (!j) return; const v = m.vid ? vehicles.find(q => q.id === m.vid) : null; if (v) fireAGM(j, { v }); else if (Array.isArray(m.p)) fireAGM(j, { p: new THREE.Vector3(+m.p[0], +m.p[1], +m.p[2]) }); return; }
    case 'rk': if (j && (j.netRkT ?? 0) <= performance.now()) { j.netRkT = performance.now() + 100; fireRocket(j, m.k); } return;
    case 'bomb': if (j) { if (Array.isArray(m.spi)) j.spi = new THREE.Vector3(+m.spi[0], +m.spi[1], +m.spi[2]); dropBomb(j, m.k); } return;
    case 'spi': if (j) j.spi = Array.isArray(m.spi) ? new THREE.Vector3(+m.spi[0], +m.spi[1], +m.spi[2]) : null; return;
    case 'flare': if (j) dropFlares(j); return;
    case 'chaff': if (j) dropChaff(j); return;
  }
}
