// The MV-22B Osprey (v22model.js): flying a tilt-rotor, its autopilot, the cabin you can walk around in, the ramp,
// and parachutes for anyone who leaves an aircraft in the air.
// Flying: the nacelles tilt from straight up (90°, a helicopter) to straight ahead (0°, an aeroplane), 8° a second.
// Nacelles up: W/S tilt the nose to move forward and back, A/D bank to slide sideways, the mouse (or Q/E) turns it,
// Shift/Ctrl climb and descend, and it holds its height when you let go. Nacelles down: it flies like the jets
// (the nose follows the mouse) and Shift/Ctrl are the throttle; the wing needs about 60 m/s (120 kt) to hold it up.
// Hover hold (H) brings it to a stop, nacelles up, and keeps it there; then the pilot can leave the seat (F) and walk
// around inside while it waits. Nobody at the controls in the air: it holds a hover, and after 90 s lets itself down.
// The rotors reach 5.8 m out: with the nacelles below 60° they hit the ground long before the wheels do.
import * as THREE from 'three';
import { scene } from './world.js';
import { heightAt, WATER, PLAYX, PLAYZ } from './terrain.js';
import { segment, isFree } from './collide.js';
import { actors } from './actors.js';
import { puff } from './fx.js';
import { makeGun } from './gunmodel.js';
import { build } from './data.js';
import { bakeTree } from './bake.js';
import { fireBullet } from './bullets.js';
import { CAB, NAC, ROTOR_R, HUB, poseV22 } from './v22model.js';
import { jets, jcfg, instructor, GEAR_H } from './aircraft.js';

const G = 9.81, TMAX = 16.5, NAC_RATE = 8, RPM_UP = 0.11, RPM_DN = 0.06;
const _e = new THREE.Euler(0, 0, 0, 'YXZ'), _v = new THREE.Vector3(), _w = new THREE.Vector3(), _q = new THREE.Quaternion();
const clamp = (x, a, b) => Math.max(a, Math.min(b, x)), sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const wrap = a => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
export const isTilt = j => !!j?.spec?.tilt;

// ---------- state
export function initTilt(j, yaw) {
  Object.assign(j, { nac: 90, nacT: 90, rpm: 0, turn: Math.random() * 6, hold: false, holdY: 0, auto: 0, ramp: CAB.rampUp, rampOpen: false, door: 0, yawA: yaw, pitchA: 0, rollA: 0, coll: 0, gear: true, gearT: 0 });
  j.ctl = { fwd: 0, side: 0, yaw: 0, up: 0, pitch: 0, roll: 0, brake: false };
}
export const axisOf = j => _v.set(0, Math.sin(j.nac * Math.PI / 180), -Math.cos(j.nac * Math.PI / 180)).applyQuaternion(j.q); // where the rotors push
const setQ = j => j.q.setFromEuler(_e.set(j.pitchA, j.yawA, j.rollA));
export const fwdSpeed = j => j.vel.dot(_w.set(-Math.sin(j.yawA), 0, -Math.cos(j.yawA)));
export const hoverish = j => sstep(35, 65, j.nac); // 1: flies like a helicopter, 0: like an aeroplane

// the autopilot: bring it to a stop and hold it there (hover hold, or nobody flying)
function autopilot(j, dt) {
  const c = j.ctl, cy = Math.cos(j.yawA), sy = Math.sin(j.yawA);
  const vf = -(j.vel.x * sy + j.vel.z * cy), vs = j.vel.x * cy - j.vel.z * sy; // forward and sideways speed over the ground
  j.nacT = Math.abs(vf) > 70 ? Math.min(j.nac + 30, 86) : Math.abs(vf) > 12 ? 86 : 90;
  c.fwd = clamp(-vf * 0.25, -1, 1); c.side = clamp(-vs * 0.25, -1, 1); c.yaw = 0;
  c.pitch = 0; c.roll = 0; j.throttle = Math.max(0.2, j.throttle - dt * 0.2);
  if (j.auto > 90 && !j.pilot && heightAt(j.x, j.z) > WATER + 0.5) { c.up = -0.45; } // nobody coming back: let it down gently (not into the water)
  else c.up = clamp((j.holdY - j.y) * 0.25, -0.8, 0.8);
}
// ---------- called in for a pickup: it flies itself to a clear spot near whoever called, lands with its tail (and
// ramp) toward them, lowers the ramp and waits. Anyone who takes the pilot's seat takes it over.
export const pickupHooks = { landed: null }; // ops.js: the radio call when it's down
// a flat, dry, open spot 18 to 70 m from (cx, cz), facing so the ramp points back at (cx, cz)
export function landingSpot(cx, cz) {
  const flat = (x, z) => { const h = heightAt(x, z); if (h < WATER + 0.6) return null; let lo = h, hi = h; for (const [ox, oz] of [[9, 0], [-9, 0], [0, 10], [0, -10], [7, 7], [-7, -7], [7, -7], [-7, 7]]) { const q = heightAt(x + ox, z + oz); lo = Math.min(lo, q); hi = Math.max(hi, q); if (q < WATER + 0.3) return null; } return hi - lo < 1.4 ? h : null; };
  for (let r = 18; r <= 70; r += 6) {
    const n = Math.round(r / 3);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + r * 0.37, x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
      if (Math.abs(x) > PLAYX - 30 || Math.abs(z) > PLAYZ - 30) continue;
      const h = flat(x, z); if (h === null) continue;
      if (!isFree(x, z, 10, h - 1, h + 40)) continue;
      return { x, z, face: Math.atan2(-(x - cx), -(z - cz)) };
    }
  }
  return null;
}
// the team's Osprey that can come: alive, nobody flying it, nearest first
export function freeOsprey(team, x, z, by = null) { return jets.filter(j => isTilt(j) && j.alive && j.team === team && !j.pilot && !(j.call && j.call.by !== by && j.call.by?.alive)).sort((p, q) => Math.hypot(p.x - x, p.z - z) - Math.hypot(q.x - x, q.z - z))[0] || null; }
export function ospreyPickup(j, by, spot) {
  j.call = { x: spot.x, z: spot.z, face: spot.face, by, phase: j.onGround ? 'start' : 'cruise', t: 0 }; j.hold = false; j.jumpCall = false;
  return Math.round((j.onGround ? 12 : 0) + Math.hypot(j.x - spot.x, j.z - spot.z) / 55 + 20);
}
function callPilot(j, dt) {
  const k = j.call, c = j.ctl, dx = k.x - j.x, dz = k.z - j.z, d = Math.hypot(dx, dz);
  c.pitch = c.roll = 0; c.brake = false;
  if (j.onGround) {
    c.fwd = c.side = c.yaw = 0; j.nacT = 90;
    if (k.phase === 'land' || k.phase === 'wait') { // down at the pickup: ramp down, rotors turning, wait a while
      if (k.phase === 'land') { k.phase = 'wait'; k.t = 0; pickupHooks.landed?.(j, k); }
      j.rampOpen = true; c.up = 0; k.t += dt; if (k.t > 150) j.call = null; return;
    }
    // at the start (the airfield, or wherever it was left): ramp up, rotors up to speed, then up
    j.rampOpen = false; c.up = j.rpm > 0.95 && j.ramp > CAB.rampUp - 0.05 ? 1 : 0; if (c.up > 0) k.phase = 'cruise'; return;
  }
  j.rampOpen = false;
  const cy = Math.cos(j.yawA), sy = Math.sin(j.yawA), vf = -(j.vel.x * sy + j.vel.z * cy), vs = j.vel.x * cy - j.vel.z * sy;
  const here = Math.max(heightAt(j.x, j.z), WATER);
  // the highest ground on the way (so it clears the hills), and how fast to go: slowing down for the spot
  let hi = here; if (d > 1) for (let s = 40; s <= 440; s += 40) { const t = Math.min(s, d); hi = Math.max(hi, heightAt(j.x + dx / d * t, j.z + dz / d * t), WATER); if (t === d) break; }
  if (k.phase === 'cruise' && d < 7 && Math.hypot(j.vel.x, j.vel.z) < 2.5) k.phase = 'land';
  const vT = k.phase === 'land' ? 0 : Math.min(64, d * 0.13), wx = d > 0.5 ? dx / d * vT : 0, wz = d > 0.5 ? dz / d * vT : 0;
  const vfT = -(wx * sy + wz * cy), vsT = wx * cy - wz * sy;
  c.fwd = clamp((vfT - vf) * 0.16, -1, 1); c.side = clamp((vsT - vs) * 0.2, -1, 1);
  const yawT = d > 30 ? Math.atan2(-dx, -dz) : k.face, err = wrap(yawT - j.yawA);
  c.yaw = clamp(-err * 1.3, -1, 1);
  j.nacT = Math.abs(err) > 0.35 ? 90 : vT > 45 ? 58 : vT > 22 ? 72 : 90;
  if (k.phase === 'land') { const a = j.y - GEAR_H - here; c.up = a > 14 ? -0.65 : a > 4 ? -0.35 : -0.22; }
  else c.up = clamp((hi + (d < 220 ? 30 : 70) + GEAR_H - j.y) * 0.1, -0.7, 1);
}
// one step of flight; returns 'crash' or 'land' like the jets' fly()
export function tiltFly(j, dt) {
  const c = j.ctl, flown = !!j.pilot || j.hold || !j.onGround;
  // engines: running while someone flies it or it's in the air; the rotors spool up over about nine seconds
  if (j.call && (j.pilot || !j.alive)) j.call = null; // someone took the seat: it's theirs
  j.rpm = clamp(j.rpm + ((j.pilot || !j.onGround || j.hold || j.call) && j.alive ? RPM_UP : -RPM_DN) * dt, 0, 1);
  if (j.call) { j.hold = false; callPilot(j, dt); }
  else {
    if (!j.pilot && !j.onGround && !j.hold) { j.hold = true; j.holdY = j.y; }
    j.auto = j.pilot ? 0 : j.auto + dt;
    if (j.hold) autopilot(j, dt);
  }
  // nacelles toward their target
  j.nac += clamp(j.nacT - j.nac, -NAC_RATE * dt, NAC_RATE * dt);
  j.turn += j.rpm * (j.nac > 45 ? 41.6 : 34.9) * dt; // 397 / 333 rpm
  const h = hoverish(j), sp = j.vel.length(), vf = fwdSpeed(j);
  if (j.onGround) return onGround(j, dt, flown);
  // ---- attitude. Helicopter: the stick sets the nose and the bank (they come back level when let go), the pedals or
  // the mouse turn it. Aeroplane: the stick turns it like the jets', banked turns.
  const tp = -c.fwd * 0.2, tr = -c.side * 0.32;
  const hp = (tp - j.pitchA) * 2.2, hr = (tr - j.rollA) * 2.4;
  // aeroplane: no more than about 3 g at speed, and it won't roll past 75° or point the nose past 50° (an Osprey doesn't loop)
  const gmax = 3.2 * G / Math.max(sp, 45);
  let ap = clamp(c.pitch * 0.6, -gmax * 0.6, gmax), ar = -c.roll * 1.3; const ay = -c.yaw * 0.18;
  if ((j.rollA > 1.3 && ar > 0) || (j.rollA < -1.3 && ar < 0)) ar = 0;
  if ((j.pitchA > 0.87 && ap > 0) || (j.pitchA < -0.87 && ap < 0)) ap = 0;
  // helicopter: the angles themselves; aeroplane: rates about the aircraft's own axes (a banked pull turns it)
  j.pitchA += h * hp * dt; j.rollA += h * hr * dt; j.yawA = wrap(j.yawA - h * c.yaw * 0.9 * dt); setQ(j);
  const k = (1 - h) * dt;
  if (k > 0) { j.q.multiply(_q.setFromAxisAngle(_v.set(1, 0, 0), ap * k)).multiply(_q.setFromAxisAngle(_v.set(0, 0, 1), ar * k)).multiply(_q.setFromAxisAngle(_v.set(0, 1, 0), ay * k)).normalize(); syncEuler(j); }
  if (h >= 0.5) { j.pitchA = clamp(j.pitchA, -0.9, 1.0); j.rollA = clamp(j.rollA, -1.2, 1.2); } // (clamping the angles in a banked turn would lock it there)
  if (h < 0.5 && Math.abs(c.roll) < 0.05 && Math.abs(j.rollA) < 0.06) j.rollA *= 1 - dt * 1.5;
  setQ(j);
  // aeroplane: banked wings turn it (a coordinated turn: the steeper the bank and the slower it flies, the faster it turns)
  if (h < 0.9 && sp > 20) {
    const ry = _w.set(1, 0, 0).applyQuaternion(j.q).y, uy = _v.set(0, 1, 0).applyQuaternion(j.q).y, bk = Math.atan2(-ry, Math.max(0.2, uy));
    const r = -clamp(G * Math.tan(clamp(bk, -1.1, 1.1)) / Math.max(sp, 40) * 1.4, -0.32, 0.32) * (1 - h) * sstep(20, 45, sp) * dt;
    j.q.premultiply(_q.setFromAxisAngle(_v.set(0, 1, 0), r)).normalize(); syncEuler(j);
  }
  // ---- forces
  const ax = axisOf(j).clone(), up = _w.set(0, 1, 0).applyQuaternion(j.q).clone();
  const lift = G * sstep(28, 62, vf) * Math.min(1, Math.max(0, up.y) * 2.2) * (1 + clamp(j.pitchA, -0.2, 0.3) * (1 - h));
  // the collective: helicopter-ish, it holds the climb rate you ask for; aeroplane-ish, it's the throttle
  const vyT = c.up > 0 ? c.up * 7 : c.up * 5.5;
  const needY = G - lift * up.y + (vyT - j.vel.y) * 2.6;
  const heli = clamp(needY / Math.max(0.25, ax.y) / TMAX, 0, 1);
  const wH = sstep(0.35, 0.6, h);
  if (wH > 0.98) j.throttle = heli; // so the throttle starts where the collective was
  if (!j.hold && wH < 0.98) j.throttle = clamp(j.throttle + c.up * 0.5 * dt * (1 - wH), 0, 1);
  j.coll = wH * heli + (1 - wH) * j.throttle;
  const T = j.coll * TMAX * j.rpm * j.rpm;
  j.vel.addScaledVector(ax, T * dt);
  j.vel.addScaledVector(up, lift * dt);
  j.vel.y -= G * dt;
  // drag: light along the nose (much more with the rotors up), heavy sideways and up-and-down; a little always
  const f = _v.set(0, 0, -1).applyQuaternion(j.q), vfa = j.vel.dot(f), lat = j.vel.clone().addScaledVector(f, -vfa);
  const kf = 7.8e-4 + h * 1.0e-3, kl = 0.006;
  j.vel.addScaledVector(f, -Math.sign(vfa) * Math.min(Math.abs(vfa), kf * vfa * vfa * dt));
  j.vel.addScaledVector(lat, -Math.min(1, (kl * lat.length() + 0.25) * dt));
  // aeroplane: the airflow swings the velocity round to the nose
  const align = sstep(30, 70, vf) * (1 - h) * 1.8;
  if (align > 0 && sp > 1) { const s2 = j.vel.length(), fn = f.clone(), nd = _w.copy(j.vel).normalize().lerp(fn, Math.min(1, align * dt)).normalize(); j.vel.copy(nd).multiplyScalar(s2); }
  // ---- move
  const ox = j.x, oy = j.y, oz = j.z;
  j.x += j.vel.x * dt; j.y += j.vel.y * dt; j.z += j.vel.z * dt;
  if (j.y > 4000) { j.y = 4000; j.vel.y = Math.min(0, j.vel.y); }
  // the landing gear: down below 70 m/s near the ground, up when it's flying like an aeroplane
  j.gearT -= dt; if (j.gearT <= 0) { const want = j.nac > 60 || agl(j) < 40; if (want !== j.gear) { j.gear = want; j.gearT = 2; } }
  // the rotors' tips: with the nacelles forward they reach far below the wheels
  for (const s of [-1, 1]) { const hub = hubAt(j, s), a = axisOf(j), low = hub.y - ROTOR_R * Math.sqrt(Math.max(0, 1 - a.y * a.y)); if (low < Math.max(heightAt(hub.x, hub.z), WATER) + 0.3) { jcfg.debug?.('rotor strike', j); return 'crash'; } }
  const gy = Math.max(heightAt(j.x, j.z), WATER);
  if (j.y - GEAR_H <= gy) {
    const hv = Math.hypot(j.vel.x, j.vel.z), ok = j.gear && j.vel.y > -6 && Math.abs(j.rollA) < 0.35 && j.pitchA > -0.25 && j.pitchA < 0.4 && hv < 22 && j.nac > 55 && heightAt(j.x, j.z) > WATER + 0.3;
    if (!ok) { jcfg.debug?.(`v22 touch vy${j.vel.y.toFixed(1)} hv${hv.toFixed(1)} nac${j.nac.toFixed(0)} gear${j.gear}`, j); return 'crash'; }
    j.y = gy + GEAR_H; j.onGround = true; j.vel.set(0, 0, 0); j.pitchA = 0; j.rollA = 0; setQ(j);
    if (j.hold && !j.pilot) j.hold = false;
    return 'land';
  }
  if (j.y - gy < 60 && segment(ox, oy, oz, j.x, j.y, j.z)) { jcfg.debug?.('v22 air-hit', j); return 'crash'; }
  return null;
}
// on the wheels: taxi slowly, turn on the spot; lift off when the collective asks to climb and the rotors are turning
function onGround(j, dt, flown) {
  const c = j.ctl;
  j.vel.set(0, 0, 0); j.pitchA = 0; j.rollA = 0;
  if (j.pilot) {
    j.yawA = wrap(j.yawA - c.yaw * 0.6 * dt);
    const v = c.fwd * 4 * (j.nac > 60 ? 1 : 0);
    if (Math.abs(v) > 0.1) { const nx = j.x - Math.sin(j.yawA) * v * dt, nz = j.z - Math.cos(j.yawA) * v * dt; if (!segment(j.x, j.y - 0.6, j.z, nx, j.y - 0.6, nz) && Math.abs(heightAt(nx, nz) - heightAt(j.x, j.z)) < 0.5) { j.x = nx; j.z = nz; j.vel.set(-Math.sin(j.yawA) * v, 0, -Math.cos(j.yawA) * v); } }
  }
  j.y = Math.max(heightAt(j.x, j.z), WATER) + GEAR_H; setQ(j);
  j.coll = 0.1 * j.rpm; j.throttle = 0; j.gear = true;
  if (j.nac < 60 && j.pilot) j.nacT = Math.max(j.nacT, 60); // the rotors would hit the ground
  if (c.up > 0.2 && j.rpm > 0.92 && j.nac > 60 && j.alive) { j.onGround = false; j.vel.y = 1.5; j.y += 0.15; j.hold = false; return null; }
  void flown; return null;
}
export const hubAt = (j, s) => { const a = axisOf(j); return new THREE.Vector3(s * NAC.x, NAC.y, NAC.z).applyQuaternion(j.q).add(new THREE.Vector3(j.x, j.y, j.z)).addScaledVector(a, HUB); };
export const agl = j => j.y - GEAR_H - Math.max(heightAt(j.x, j.z), WATER);

// ---------- each frame, after it has moved: the moving parts, the ramp, the dust, everyone aboard
export function poseTilt(j, dt) {
  // the ramp: down to the ground when landed, level in the air (to jump from), up when closed; the upper door with it
  const want = !j.rampOpen ? CAB.rampUp : j.onGround ? CAB.rampDown : CAB.rampLevel;
  const dOpen = j.rampOpen ? 1 : 0;
  if (j.rampOpen) j.door += clamp(dOpen - j.door, -dt / 3, dt / 3); // the door goes up first,
  if (!j.rampOpen || j.door > 0.6) j.ramp += clamp(want - j.ramp, -0.22 * dt, 0.22 * dt); // then the ramp moves
  if (!j.rampOpen && Math.abs(j.ramp - CAB.rampUp) < 0.05) j.door += clamp(0 - j.door, -dt / 3, dt / 3); // and the door comes down last
  const blur = j.rpm > 0.4 ? sstep(0.4, 0.95, j.rpm) * 0.85 : 0;
  poseV22(j, j.nac, j.turn, blur, j.ramp, j.door);
  poseRampGun(j, dt);
  j.gearMesh.visible = j.gear; if (j.stowed) j.stowed.visible = !j.gear;
  // rotor wash: dust and spray under the rotors when they're turning hard near the ground
  if (j.rpm > 0.7 && j.alive && j.nac > 50) { const a = agl(j); if (a < 30 && Math.random() < dt * 30 * (1 - a / 30)) { const s = Math.random() < 0.5 ? -1 : 1, an = Math.random() * 6.28, r = 3 + Math.random() * 9, hx = j.x + Math.cos(an) * r + s * Math.cos(j.yawA) * 7, hz = j.z + Math.sin(an) * r - s * Math.sin(j.yawA) * 7, gy = Math.max(heightAt(hx, hz), WATER); const wet = gy <= WATER + 0.05; puff(hx, gy + 0.6, hz, wet ? 0xdfe6ea : 0xb5a78a, 2.2 + Math.random() * 2, 1.4, Math.cos(an) * 9, 1.2, Math.sin(an) * 9); } }
}
// where a point in the cabin (local) is in the world
export function toWorld(j, x, y, z, o = new THREE.Vector3()) { return o.set(x, y, z).applyQuaternion(j.q).add(_w.set(j.x, j.y, j.z)); }
export function toLocal(j, x, y, z, o = new THREE.Vector3()) { _q.copy(j.q).invert(); return o.set(x - j.x, y - j.y, z - j.z).applyQuaternion(_q); }

// ---------- the ramp gun: an M240 on a post at the back of the cabin, firing out over the open ramp. Whoever mans it
// kneels behind it; it covers the arc behind the aircraft (about 70° either side, from well down to a little up)
export const RG = { x: 0, y: CAB.floor + 0.92, z: CAB.z1 - 0.4, len: 1.15, yawMax: 1.2, pMin: -1.05, pMax: 0.3, stand: CAB.z1 - 1.15 };
const rgMat = new THREE.MeshStandardMaterial({ color: 0x2a2c2e, roughness: 0.6, metalness: 0.5 });
export function addRampGun(j) {
  const yawG = new THREE.Group(); yawG.position.set(RG.x, RG.y, RG.z); yawG.rotation.order = 'YXZ';
  const pitchG = new THREE.Group(); pitchG.position.set(0, 0.06, 0); yawG.add(pitchG);
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.05, 0.92, 8), rgMat); post.position.set(0, -0.46, 0); yawG.add(post);
  const cradle = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.08, 0.22), rgMat); cradle.position.set(0, 0.01, 0); yawG.add(cradle);
  const w = build('l240', {}); j.rgW = w; j.rgLen = RG.len;
  try { const gm = makeGun(w, w.att, true), g = bakeTree(gm.root); g.position.set(0, -0.02, -0.12); pitchG.add(g); j.rgLen = Number.isFinite(gm.muzzleZ) ? Math.max(0.8, 0.12 - gm.muzzleZ) : RG.len; }
  catch { const g = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.12, 1.1), rgMat); g.position.z = -0.45; pitchG.add(g); }
  j.body.add(yawG); j.rgYaw = yawG; j.rgPitch = pitchG; j.rg = { yaw: 0, pitch: -0.5, cool: 0, ammo: 200, reload: 0, n: 0 };
}
// the gun can fire: ramp open and level or down, the upper door up out of the way
export const rgReady = j => j.rampOpen && j.ramp < 0.12 && j.door > 0.9;
// a look direction (world yaw and pitch) as the gun's angles, kept inside its arc
export function rgAim(j, yaw, pitch, out = {}) {
  const d = _w.set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)).applyQuaternion(_q.copy(j.q).invert());
  out.yaw = clamp(Math.atan2(d.x, d.z), -RG.yawMax, RG.yawMax); out.pitch = clamp(Math.atan2(d.y, Math.hypot(d.x, d.z)), RG.pMin, RG.pMax); return out;
}
const rgDir = (j, o = new THREE.Vector3()) => o.set(Math.sin(j.rg.yaw) * Math.cos(j.rg.pitch), Math.sin(j.rg.pitch), Math.cos(j.rg.yaw) * Math.cos(j.rg.pitch));
export const rgGunner = j => aboard(j).find(a => a.p.ob.gun);
function poseRampGun(j, dt) {
  if (!j.rgYaw) addRampGun(j);
  const a = rgGunner(j), g = j.rg;
  if (a) rgAim(j, a.p.yaw, a.netPitch ?? a.p.pitch ?? 0, _aim); else { _aim.yaw = 0; _aim.pitch = -0.5; }
  const k = Math.min(1, dt * (a ? 25 : 3)); g.yaw += (_aim.yaw - g.yaw) * k; g.pitch += (_aim.pitch - g.pitch) * k;
  j.rgYaw.rotation.y = Math.PI + g.yaw; j.rgPitch.rotation.x = g.pitch;
  if (g.reload > 0 && (g.reload -= dt) <= 0) g.ammo = 200;
  g.cool -= dt;
}
const _aim = { yaw: 0, pitch: 0 };
// one shot (if it's time for one); returns true when it fired
export function fireRampGun(j, shooter, trigger) {
  const g = j.rg; if (!g || !trigger || g.cool > 0 || g.reload > 0 || !rgReady(j)) return false;
  if (g.ammo <= 0) { g.reload = 6; return false; }
  g.cool = 60 / (j.rgW.def.rpm || 650); g.ammo--; g.n++;
  const dl = rgDir(j), o = toWorld(j, RG.x + dl.x * j.rgLen, RG.y + 0.06 + dl.y * j.rgLen, RG.z + dl.z * j.rgLen), d = dl.applyQuaternion(j.q);
  d.x += (Math.random() - .5) * 0.007; d.y += (Math.random() - .5) * 0.007; d.z += (Math.random() - .5) * 0.007; d.normalize();
  fireBullet(shooter, o, d, j.rgW, { tracer: g.n % 3 === 0 });
  puff(o.x + d.x * 0.3, o.y + d.y * 0.3, o.z + d.z * 0.3, 0xffc070, 0.45, 0.05, 0, 0, 0, true, 0.6);
  return true;
}
// sit in a troop seat / get up into the aisle (someone aboard)
export function sitDown(a, i) { const o = a.p.ob, st = CAB.seats[i]; if (!o || !st) return; o.seat = i; o.sat = true; o.gun = false; o.vx = o.vz = 0; o.x = st.x; o.z = st.z; o.y = CAB.floor; a.p.stance = 'crouch'; a.p.yaw = o.j.yawA + (st.side > 0 ? Math.PI / 2 : -Math.PI / 2); a.p.pitch = -0.05; }
export function standUp(a) { const o = a.p.ob; if (!o) return; const st = CAB.seats[o.seat]; o.sat = false; o.seat = null; a.p.stance = 'stand'; if (st) { o.x = Math.sign(st.x) * 0.3; o.z = st.z; } }
// take the gun / let it go (someone aboard, standing near it)
export function manGun(a, on) { const o = a.p.ob; if (!o) return; o.gun = !!on; o.sat = false; o.seat = null; a.p.stance = on ? 'crouch' : 'stand'; if (on) { o.x = RG.x; o.z = RG.stand; o.vx = o.vz = 0; a.p.yaw = o.j.yawA + Math.PI; a.p.pitch = -0.3; } }

// ---------- the cabin floor. Returns the floor's height at a local spot, or null where nobody can stand.
const RAMP_W = 0.86;
export function rampEnd(j) { return CAB.z1 + CAB.rampL * Math.cos(j.ramp); }
export function floorAt(j, x, z) {
  if (z < CAB.z0 - 0.26) { if (z < CAB.cockpit.z0 || Math.abs(x) > CAB.cockpit.half) return null; return CAB.cockFloor; } // between the pilots' seats
  if (z < CAB.z0 + 0.04) return Math.abs(x) <= 0.4 ? (z < -5.36 ? CAB.cockFloor : CAB.floor) : null; // the doorway in the bulkhead
  if (z <= CAB.z1) return Math.abs(x) <= CAB.aisle + (z > CAB.z1 - 0.5 || z < CAB.seats[0].z - 0.3 ? 0.35 : 0) ? CAB.floor : null;
  // on the ramp: only when it's open (level or down)
  if (j.ramp > 0.12 || Math.abs(x) > RAMP_W) return null;
  if (z > rampEnd(j)) return null;
  return CAB.floor + (z - CAB.z1) * Math.tan(j.ramp);
}
export const pastRamp = (j, x, z) => j.ramp < 0.12 && z > rampEnd(j) && Math.abs(x) <= RAMP_W + 0.2;

// ---------- people aboard: p.ob = { j, x, y, z (local), vx, vz, vy, yaw (relative), seat }
export function board(a, j, x, z, seat = null) {
  const p = a.p, f = floorAt(j, x, z) ?? CAB.floor;
  p.ob = { j, x, y: f, z, vx: 0, vz: 0, vy: 0, seat, yawJ: j.yawA };
  p.para = 0; p.chute = false; p.vx = p.vz = p.vy = 0; p.onGround = true; p.slide = null; p.vault = null; p.dive = null;
  obWorld(a); return true;
}
// off the aircraft: where you are in the world, moving with it (and your own step)
export function unboard(a) {
  const p = a.p, o = p.ob; if (!o) return;
  const j = o.j, w = toWorld(j, o.x, o.y, o.z), sv = _v.set(o.vx, o.vy, o.vz).applyQuaternion(j.q);
  p.x = w.x; p.y = w.y; p.z = w.z; p.vx = j.vel.x + sv.x; p.vz = j.vel.z + sv.z; p.vy = j.vel.y + sv.y;
  p.ob = null; p.onGround = false;
  const gy = heightAt(p.x, p.z); if (p.y - gy > 20 && !j.onGround) p.para = 1; // jumped out in the air: free fall until the canopy opens
}
export function obWorld(a) { const p = a.p, o = p.ob; if (!o) return; const w = toWorld(o.j, o.x, o.y, o.z); p.x = w.x; p.y = w.y; p.z = w.z; }
export const aboard = j => actors.filter(a => a.alive && a.p.ob?.j === j);
// the yaw the aircraft turned since last frame: people aboard turn with it
export function carryYaw(a) { const o = a.p.ob; if (!o) return 0; const d = wrap(o.j.yawA - o.yawJ); o.yawJ = o.j.yawA; a.p.yaw += d; return d; }

// walking around inside, in the cabin's own frame. inp as for updatePlayer. Returns events (steps, landings).
const STAND = { stand: [1.8, 1.64], crouch: [1.2, 1.06] };
export function cabinWalk(a, inp, dt) {
  const p = a.p, o = p.ob, j = o.j, ev = [];
  if (inp.crouchPressed || inp.pronePressed) p.stance = p.stance === 'stand' ? 'crouch' : 'stand';
  if (p.stance === 'prone') p.stance = 'crouch';
  const [hh, ee] = STAND[p.stance] || STAND.stand; p.h += (hh - p.h) * Math.min(1, dt * 10); p.eye += (ee - p.eye) * Math.min(1, dt * 10);
  let ix = (inp.r ? 1 : 0) - (inp.l ? 1 : 0), iz = (inp.b ? 1 : 0) - (inp.f ? 1 : 0); const il = Math.hypot(ix, iz); if (il) { ix /= il; iz /= il; }
  const ly = p.yaw - j.yawA, s = Math.sin(ly), c = Math.cos(ly);
  const wx = ix * c + iz * s, wz = -ix * s + iz * c, speed = (p.stance === 'crouch' ? 1.5 : inp.sprint && inp.f ? 4.6 : 2.9) * (inp.speedMul ?? 1) * (inp.walk ? 0.55 : 1);
  p.sprinting = inp.sprint && inp.f && p.stance === 'stand';
  o.vx += (wx * speed - o.vx) * Math.min(1, dt * 12); o.vz += (wz * speed - o.vz) * Math.min(1, dt * 12);
  // slide along the walls: try each axis on its own
  const R = 0.22, nx = o.x + o.vx * dt, nz = o.z + o.vz * dt, ok = (x, z) => [-R, R].every(dx => [-R, R].every(dz => floorAt(j, x + dx, z + dz) !== null || pastRamp(j, x + dx, z + dz)));
  if (pastRamp(j, nx, nz)) { o.x = nx; o.z = nz; unboard(a); ev.push({ type: 'jump' }); return ev; }
  if (ok(nx, o.z)) o.x = nx; else o.vx = 0;
  if (ok(o.x, nz)) o.z = nz; else o.vz = 0;
  const fl = floorAt(j, o.x, o.z) ?? o.y;
  if (inp.jumpPressed && o.y <= fl + 0.02) { o.vy = 3.6; ev.push({ type: 'jump' }); }
  o.vy -= 19 * dt; o.y += o.vy * dt;
  if (o.y <= fl) { if (o.vy < -4) ev.push({ type: 'land', speed: -o.vy }); o.y = fl; o.vy = 0; }
  // camera bob and footsteps go by how fast you walk
  const w = _v.set(o.vx, 0, o.vz).applyQuaternion(j.q); p.vx = w.x; p.vz = w.z; p.onGround = o.y <= fl + 0.02;
  const hs = Math.hypot(o.vx, o.vz); if (p.onGround && hs > 0.6) { p.stepAcc = (p.stepAcc || 0) + hs * dt; if (p.stepAcc > (p.sprinting ? 1.7 : 1.3)) { p.stepAcc = 0; ev.push({ type: 'step', surface: 'metal', loud: p.sprinting ? 0.8 : 0.45 }); } }
  obWorld(a); return ev;
}
// what's within reach inside: the ramp switch, the pilot's seat, the crew door
export function cabinUse(a) {
  const o = a.p.ob; if (!o) return null; const j = o.j;
  if (o.gun) return { k: 'ungun', text: 'leave the ramp gun' };
  if (o.sat) return { k: 'stand', text: 'stand up' };
  if (Math.hypot(o.x - RG.x, o.z - RG.stand) < 0.55) { const g = rgGunner(j); return g ? { k: 'busy', text: `${g.name} is on the ramp gun` } : { k: 'gun', text: 'man the ramp gun' }; }
  if (Math.hypot(o.x - CAB.btn.x, o.z - CAB.btn.z) < 0.5) return { k: 'ramp', text: j.rampOpen ? 'raise the ramp' : 'lower the ramp' };
  if (j.onGround && o.x > 0.1 && Math.abs(o.z - CAB.door.z) < 0.3) return { k: 'door', text: 'get out by the crew door' };
  if (Math.abs(o.x) > 0.12) { // a troop seat beside you (step toward it), if nobody has it
    const taken = new Set(aboard(j).filter(q => q.p.ob !== o).map(q => q.p.ob.seat));
    let best = -1, bd = 0.65; CAB.seats.forEach((st, i) => { const d = Math.hypot(o.x - st.x, o.z - st.z); if (Math.sign(st.x) === Math.sign(o.x) && d < bd && !taken.has(i)) { bd = d; best = i; } });
    if (best >= 0) return { k: 'sit', i: best, text: 'sit down' };
  }
  if (Math.hypot(o.x - CAB.btn.x, o.z - CAB.btn.z) < 0.95) return { k: 'ramp', text: j.rampOpen ? 'raise the ramp' : 'lower the ramp' };
  if (Math.hypot(o.x - CAB.pilot.x, o.z - (CAB.pilot.z + 0.5)) < 0.75 || (o.z < -5.5 && Math.abs(o.x) < 0.35)) return j.pilot ? { k: 'busy', text: `${j.pilot.name} is flying` } : { k: 'seat', text: 'take the pilot\'s seat' };
  if (j.onGround && o.z > CAB.door.z - 0.6 && o.z < CAB.door.z + 0.6 && o.x > 0.1) return { k: 'door', text: 'get out by the crew door' };
  return null;
}
// out through the crew door (on the ground)
export function doorOut(a) { const o = a.p.ob, j = o.j; o.x = CAB.door.x + 0.6; o.z = CAB.door.z; o.y = -1.85; const w = toWorld(j, o.x, o.y, o.z); a.p.ob = null; Object.assign(a.p, { x: w.x, y: heightAt(w.x, w.z), z: w.z, vx: 0, vz: 0, vy: 0, onGround: true, para: 0 }); }
// someone on foot walking up the lowered ramp (or standing where the cabin is) is aboard
export function tryBoard(a) {
  const p = a.p; if (p.ob || !a.alive) return null;
  for (const j of jets) {
    if (!isTilt(j) || !j.alive || Math.hypot(j.x - p.x, j.z - p.z) > 14) continue;
    const l = toLocal(j, p.x, p.y, p.z), f = floorAt(j, l.x, l.z);
    if (f === null || l.z < CAB.z0 + 0.2 || l.y < f - 0.5 || l.y > f + 0.9) continue;
    board(a, j, l.x, l.z); return j;
  }
  return null;
}
// a free seat for a bot (nearest the ramp first, so they fill from the back)
export function freeSeat(j) { const taken = new Set(aboard(j).map(a => a.p.ob.seat).filter(s => s !== null)); for (let i = CAB.seats.length - 1; i >= 0; i--) if (!taken.has(i)) return i; return -1; }
export const SEAT_EYE = 0.95; // a seated soldier's head over the floor

// ---------- parachutes: free fall (p.para 1) until F opens the canopy (p.para 2), down at about 5 m/s
const chuteGeo = (() => {
  // a ram-air canopy: seven cells, curved across, a little arched along; suspension lines to the harness
  const g = [], W = 8.4, Cd = 3.0, cells = 7;
  const rows = []; for (let i = 0; i <= 28; i++) { const t = i / 28 - 0.5, a = t * 1.6, yy = Math.cos(a) * 2.2 - 2.2, xx = Math.sin(a) * W * 0.62; rows.push([xx, yy]); }
  const top = [], bot = []; for (const [x, y] of rows) { const r1 = [], r2 = []; for (let k = 0; k <= 8; k++) { const zz = (k / 8 - 0.4) * Cd, arch = Math.sin(Math.PI * k / 8) * 0.38; r1.push(new THREE.Vector3(x, y + arch, zz)); r2.push(new THREE.Vector3(x, y + arch * 0.3 - 0.06, zz)); } top.push(r1); bot.push(r2); }
  const surf = (R, flip) => { const pos = [], idx = []; const w = R[0].length; R.forEach(r => r.forEach(v => pos.push(v.x, v.y, v.z))); for (let i = 0; i < R.length - 1; i++) for (let k = 0; k < w - 1; k++) { const a = i * w + k, b = a + 1, c = a + w, d = c + 1; if (flip) idx.push(a, c, b, b, c, d); else idx.push(a, b, c, b, d, c); } const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); q.setIndex(idx); q.computeVertexNormals(); return q.toNonIndexed(); };
  const colour = (geo, col) => { const n = geo.attributes.position.count, a = new Float32Array(n * 3), c = new THREE.Color(col); for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3); geo.setAttribute('color', new THREE.BufferAttribute(a, 3)); return geo; };
  g.push(colour(surf(top, false), 0x6d6a48), colour(surf(bot, true), 0x58563a));
  // cell walls
  for (let i = 0; i <= cells; i++) { const k = Math.round(i / cells * 28), r = [top[k], bot[k]]; g.push(colour(surf(r, false), 0x4c4b33)); }
  const lines = [];
  for (let i = 0; i <= cells; i++) for (const k of [1, 4, 7]) { const v = bot[Math.round(i / cells * 28)][k]; lines.push(v.x, v.y, v.z, Math.sign(v.x) * 0.22, -5.4, 0.1); }
  const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(lines, 3));
  return { canopy: g, lines: lg };
})();
let chuteMesh = null;
const chuteMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide }), lineMat = new THREE.LineBasicMaterial({ color: 0x2a2a22 });
function makeChute() {
  chuteMesh ||= chuteGeo.canopy;
  const g = new THREE.Group(); for (const geo of chuteMesh) { const m = new THREE.Mesh(geo, chuteMat); m.castShadow = true; g.add(m); } g.add(new THREE.LineSegments(chuteGeo.lines, lineMat)); g.rotation.order = 'YXZ'; return g;
}
const chutes = new Map();
export function updateChutes(dt) {
  for (const a of actors) {
    const p = a.p, open = a.alive && p.para === 2;
    let c = chutes.get(a);
    if (!open) { if (c) { c.g.visible = false; c.k = 0; } continue; }
    if (!c) { c = { g: makeChute(), k: 0 }; chutes.set(a, c); scene.add(c.g); }
    c.g.visible = true; c.k = Math.min(1, c.k + dt * 1.1);
    const e = 1 - (1 - c.k) ** 3; c.g.scale.set(0.2 + 0.8 * e, 0.4 + 0.6 * e, 0.3 + 0.7 * e);
    c.g.position.set(p.x, p.y + 1.6 + 5.4 * (0.5 + 0.5 * e), p.z); c.g.rotation.set(-0.12 - (p.chuteFwd || 0) * 0.08, p.yaw, Math.sin(performance.now() / 900 + a.id) * 0.04);
  }
  for (const [a, c] of chutes) if (!actors.includes(a)) { scene.remove(c.g); chutes.delete(a); }
}
// the canopy's physics, inside player.js's movement: steer with the mouse, W/S faster and slower
export function chuteStep(p, inp, dt) {
  if (p.para === 2) {
    const spd = 7.5 + (inp.f ? 3 : 0) - (inp.b ? 4 : 0); p.chuteFwd = (inp.f ? 1 : 0) - (inp.b ? 1 : 0);
    const tx = -Math.sin(p.yaw) * spd, tz = -Math.cos(p.yaw) * spd; p.vx += (tx - p.vx) * Math.min(1, dt * 0.9); p.vz += (tz - p.vz) * Math.min(1, dt * 0.9);
    p.vy = Math.max(p.vy, -5.2 + (inp.b ? 1.2 : 0)); if (p.vy < -5.2) p.vy += (-5.2 - p.vy) * Math.min(1, dt * 2);
  } else if (p.para === 1) { p.vx *= 1 - dt * 0.12; p.vz *= 1 - dt * 0.12; p.vy = Math.max(p.vy, -54); }
}
// how far it is to the ground below someone falling
export const fallHeight = p => p.y - Math.max(heightAt(p.x, p.z), WATER);
// can F open a canopy now? (falling, well clear of the ground)
export const canOpenChute = p => !p.ob && p.para !== 2 && !p.onGround && p.vy < -4 && fallHeight(p) > 12;

// ---------- network: what the host adds for each Osprey, and what the pilot's computer adds
export const packTilt = j => [Math.round(j.nac * 10) / 10, (j.rampOpen ? 1 : 0) | (j.hold ? 2 : 0) | (j.call ? 4 : 0), Math.round(j.rpm * 100), Math.round(j.yawA * 1000) / 1000];
export function applyTilt(j, e, mine) {
  if (!Array.isArray(e)) return;
  j.rampOpen = !!(e[1] & 1); j.callVis = !!(e[1] & 4);
  if (!mine) { j.nac = +e[0] || 0; j.nacT = j.nac; j.hold = !!(e[1] & 2); j.rpm = (+e[2] || 0) / 100; }
}
export const tiltState = j => [Math.round(j.nac * 10) / 10, j.hold ? 1 : 0, Math.round(j.rpm * 100), Math.round(j.yawA * 1000) / 1000, Math.round(j.pitchA * 1000) / 1000, Math.round(j.rollA * 1000) / 1000];
export function applyTiltState(j, s) { if (!Array.isArray(s)) return; j.nac = clamp(+s[0] || 0, 0, 90); j.hold = !!s[1]; j.rpm = clamp((+s[2] || 0) / 100, 0, 1); j.yawA = +s[3] || 0; j.pitchA = +s[4] || 0; j.rollA = +s[5] || 0; }
// after a network update set the quaternion: keep the Euler angles in step for the flight code
export function syncEuler(j) { _e.setFromQuaternion(j.q, 'YXZ'); j.pitchA = _e.x; j.yawA = _e.y; j.rollA = _e.z; }
export { instructor };
// the mouse steering with the rotors forward: bank toward where you look (no more than about 55°), pull to hold the
// climb or dive you look at. (The jets' instructor rolls the target overhead and loops; an Osprey shouldn't.)
export function ospreySteer(j, aim, out = {}) {
  const ty = Math.atan2(-aim.x, -aim.z), dh = wrap(ty - j.yawA); // + = to the left
  const right = _w.set(1, 0, 0).applyQuaternion(j.q), ry = right.y, uy = _v.set(0, 1, 0).applyQuaternion(j.q).y;
  const bank = Math.atan2(-ry, uy); // + = right wing down
  const bankT = clamp(-dh * 1.8, -0.95, 0.95);
  out.roll = clamp((bankT - bank) * 2.6, -1, 1);
  const sp = Math.max(1, j.vel.length()), e = Math.asin(clamp(j.vel.y / sp, -1, 1)), te = clamp(Math.asin(clamp(aim.y, -1, 1)), -0.6, 0.6);
  out.pitch = clamp((te - e) * 3.5, -1, 1);
  out.yaw = clamp(-dh * 2.5, -1, 1) * (1 - Math.min(1, Math.abs(bank) * 2)) * 0.6;
  return out;
}
// each frame once the aircraft have moved: everyone aboard goes with theirs (seated soldiers face across the cabin);
// an aircraft that's gone leaves them where they were
export function updateAboard() {
  for (const a of actors) {
    const o = a.p.ob; if (!o) continue;
    if (!a.alive || !o.j.alive || !jets.includes(o.j)) { a.p.ob = null; continue; }
    if (o.gun) { o.x = RG.x; o.z = RG.stand; o.y = CAB.floor; }
    else if (o.sat && o.seat !== null && o.seat !== undefined) { const st = CAB.seats[o.seat]; if (st) { o.x = st.x; o.z = st.z; o.y = CAB.floor; if (a.ai) a.p.yaw = o.j.yawA + (st.side > 0 ? Math.PI / 2 : -Math.PI / 2); } }
    obWorld(a);
  }
}
// the Osprey someone on foot is standing next to (along its whole length, not only near the middle)
export function nearOsprey(a, reach = 3.5) {
  const p = a.p; if (p.ob || !a.alive) return null;
  let best = null, bd = 1e9;
  for (const j of jets) {
    if (!isTilt(j) || !j.alive || Math.hypot(j.x - p.x, j.z - p.z) > 16) continue;
    const l = toLocal(j, p.x, p.y, p.z), dx = Math.max(0, Math.abs(l.x) - 1.3), dz = Math.max(0, Math.abs(l.z + 0.5) - 8.8), d = Math.hypot(dx, dz);
    if (d < reach && d < bd && l.y > -3 && l.y < 2) { bd = d; best = j; }
  }
  return best;
}
