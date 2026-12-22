// Vehicles: the M-series light 4x4 ("Ranger"). Open-top with a roll cage and a roof machine gun.
// Four seats: driver, gunner (standing at the roof gun), front passenger, rear passenger.
// Driven in a follow camera. Bullets chip it, rockets wreck it; when it goes it takes everyone aboard with it.
import { disposeTree } from './bake.js';
import * as THREE from 'three';
import { scene } from './world.js';
import { heightAt, roadDist, PLAYX, PLAYZ, WATER } from './terrain.js';
import { isFree, groundAt, segment, near } from './collide.js';
import { actors, damage, NETF, setLoadout } from './actors.js';
import { makeGun } from './gunmodel.js';
import { build, TEAMS } from './data.js';
import { bakeTree } from './bake.js';
import { VEH } from './hitreg.js';
import { explosionFx, burn, puff } from './fx.js';
import { fireBullet } from './bullets.js';
import { sfx, engineVoice, listenerPos } from './audio.js';
import { newCargo, planCargo } from './supplies.js';

export const vehicles = [];
let nextVid = 1;
export const VSTAT = { name: 'Ranger 4x4', hp: 1000 };

// ------------------------------------------------------------------ model
// local axes: +X right, +Y up, -Z forward. Ground at y = 0 under the wheels.
const WB = 1.5, TRACK = 0.82, WR = 0.42;
export const SEATS = [
  { name: 'Driver', x: -0.42, y: 0.98, z: -0.2, drive: true },
  { name: 'Gunner', x: 0, y: 0.62, z: 0.75, gun: true, stand: true },
  { name: 'Passenger', x: 0.42, y: 0.98, z: -0.2 },
  { name: 'Rear passenger', x: 0.42, y: 0.98, z: 0.95 },
];
const COL = { body: 0x55603f, dark: 0x2b2d29, steel: 0x3a3c38, tire: 0x1d1d1b, seat: 0x5a5c45, strap: 0x7a7050, wood: 0x9a7444, can: 0x9a8a62, ammo: 0x4f5a3c, red: 0x8a1a12, lamp: 0xe8e2c8, black: 0x141414 };
// materials are shared between all vehicles of a colour (a new set per vehicle used to pile up match after match)
const MATS = new Map();
function mat(c, o = {}) { const k = c + JSON.stringify(o); let m = MATS.get(k); if (!m) MATS.set(k, m = new THREE.MeshStandardMaterial({ color: c, roughness: 0.8, ...o })); return m; }
function box(g, w, h, d, x, y, z, c, rx = 0, ry = 0, rz = 0) { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(c)); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); g.add(m); return m; }
function cyl(g, r, len, x, y, z, c, rx = 0, ry = 0, rz = 0, seg = 10) { const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, seg), mat(c)); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); g.add(m); return m; }
// a round tube from a to b
function tube(g, a, b, r = 0.03, c = COL.dark) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A), L = d.length();
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, L, 8), mat(c, { roughness: 0.5, metalness: 0.4 }));
  m.position.copy(A).addScaledVector(d, 0.5); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()); g.add(m); return m;
}
function buildBody(team) {
  const g = new THREE.Group();
  const C = COL.body, tc = TEAMS[team].color;
  // lower tub and floor
  box(g, 1.76, 0.5, 3.6, 0, 0.88, 0.35, C);
  box(g, 1.7, 0.08, 3.5, 0, 0.62, 0.35, COL.dark);
  // hood, cowl and the front clip
  box(g, 1.62, 0.36, 1.35, 0, 1.03, -1.62, C);
  box(g, 1.5, 0.06, 1.3, 0, 1.23, -1.64, C, -0.03);
  for (let k = 0; k < 6; k++) box(g, 0.05, 0.012, 0.36, -0.45 + k * 0.18, 1.265, -1.75, COL.dark); // vents
  // grille: two banks of horizontal slats either side of a centre post, round lamps outboard
  box(g, 1.5, 0.5, 0.06, 0, 0.98, -2.31, COL.dark);
  for (let k = 0; k < 5; k++) for (const s of [-1, 1]) box(g, 0.42, 0.035, 0.05, s * 0.28, 0.82 + k * 0.08, -2.345, C);
  box(g, 0.08, 0.46, 0.06, 0, 0.98, -2.35, C);
  for (const s of [-1, 1]) { cyl(g, 0.11, 0.06, s * 0.62, 1.02, -2.34, COL.dark, Math.PI / 2); cyl(g, 0.085, 0.07, s * 0.62, 1.02, -2.36, COL.lamp, Math.PI / 2); cyl(g, 0.05, 0.05, s * 0.62, 0.8, -2.35, COL.lamp, Math.PI / 2); }
  // fenders (flat flares) over each wheel
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    box(g, 0.3, 0.06, 1.15, sx * 0.96, 1.08, sz * WB + (sz < 0 ? -0.05 : 0.1), C);
    box(g, 0.08, 0.2, 1.15, sx * 1.08, 0.98, sz * WB + (sz < 0 ? -0.05 : 0.1), C);
  }
  // rock rails and step
  for (const s of [-1, 1]) box(g, 0.1, 0.1, 1.9, s * 0.92, 0.6, 0.0, COL.dark);
  // front bumper with winch, hooks and a hoop
  box(g, 1.95, 0.24, 0.26, 0, 0.74, -2.48, COL.dark);
  box(g, 0.42, 0.2, 0.22, 0, 0.78, -2.5, COL.steel);
  for (const s of [-1, 1]) { cyl(g, 0.04, 0.1, s * 0.55, 0.66, -2.62, COL.dark, 0, 0, Math.PI / 2); }
  tube(g, [-0.5, 0.86, -2.5], [-0.35, 1.08, -2.42], 0.03); tube(g, [0.5, 0.86, -2.5], [0.35, 1.08, -2.42], 0.03); tube(g, [-0.35, 1.08, -2.42], [0.35, 1.08, -2.42], 0.03);
  // rear: tailgate, bumper, lights, spare wheel
  box(g, 1.7, 0.5, 0.08, 0, 0.9, 2.17, C);
  box(g, 1.9, 0.2, 0.22, 0, 0.68, 2.3, COL.dark);
  for (const s of [-1, 1]) box(g, 0.1, 0.2, 0.04, s * 0.78, 0.98, 2.22, COL.red);
  cyl(g, 0.4, 0.28, 0, 1.12, 2.42, COL.tire, Math.PI / 2, 0, 0, 16); cyl(g, 0.24, 0.3, 0, 1.12, 2.42, COL.dark, Math.PI / 2, 0, 0, 12);
  // windscreen frame (glass added separately), mirrors
  for (const s of [-1, 1]) tube(g, [s * 0.8, 1.22, -0.98], [s * 0.78, 1.82, -0.92], 0.035);
  tube(g, [-0.8, 1.82, -0.92], [0.8, 1.82, -0.92], 0.035); tube(g, [-0.8, 1.22, -0.98], [0.8, 1.22, -0.98], 0.03);
  for (const s of [-1, 1]) box(g, 0.05, 0.16, 0.22, s * 0.98, 1.32, -0.92, COL.dark);
  // dash, steering wheel
  box(g, 1.6, 0.18, 0.3, 0, 1.18, -0.82, COL.dark);
  const sw = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.02, 6, 16), mat(COL.black)); sw.position.set(-0.42, 1.28, -0.62); sw.rotation.x = -0.9; g.add(sw);
  // seats
  for (const s of SEATS) { if (s.stand) continue; box(g, 0.46, 0.12, 0.48, s.x, s.y - 0.06, s.z, COL.seat); box(g, 0.46, 0.55, 0.1, s.x, s.y + 0.24, s.z + 0.26, COL.seat, -0.12); }
  box(g, 0.46, 0.12, 0.48, -0.42, 0.92, 0.95, COL.seat); box(g, 0.46, 0.55, 0.1, -0.42, 1.16, 1.21, COL.seat, -0.12);
  // roll cage: posts, side rails, cross bars, rear braces
  const top = 1.98, rails = [-0.78, 0.78];
  for (const x of rails) {
    tube(g, [x, top, -0.92], [x, top, 1.95], 0.04);
    for (const z of [0.18, 1.3]) tube(g, [x, 1.12, z], [x, top, z], 0.04);
    tube(g, [x, 1.12, 1.95], [x, top, 1.95], 0.04);
    tube(g, [x, top, 1.95], [x * 0.95, 1.15, 2.15], 0.035);
    tube(g, [x, 1.38, -0.4], [x, 1.38, 1.95], 0.03); // door bars
  }
  for (const z of [-0.92, 0.18, 1.3, 1.95]) tube(g, [-0.78, top, z], [0.78, top, z], 0.035);
  tube(g, [-0.78, top, 1.3], [0.78, 1.3, 1.95], 0.03);
  // canvas straps on the cage rails
  for (const x of rails) for (const z of [-0.4, 0.75, 1.6]) box(g, 0.1, 0.1, 0.35, x, top, z, COL.strap);
  // roof gun ring
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.03, 6, 24), mat(COL.dark, { metalness: 0.4 })); ring.rotation.x = Math.PI / 2; ring.position.set(0, top + 0.02, 0.75); g.add(ring);
  // cargo: ammo cans, a jerry can, tools on the hood
  box(g, 0.5, 0.3, 0.32, -0.45, 0.85, 1.75, COL.ammo); box(g, 0.5, 0.3, 0.32, 0.1, 0.85, 1.78, COL.ammo);
  box(g, 0.18, 0.42, 0.34, 0.6, 0.9, 1.78, COL.can);
  box(g, 0.08, 0.02, 0.7, -0.45, 1.27, -1.75, COL.wood, 0, 0.35); box(g, 0.2, 0.02, 0.12, -0.33, 1.27, -2.03, COL.steel, 0, 0.35);
  box(g, 0.06, 0.02, 0.6, 0.45, 1.27, -1.6, COL.wood, 0, -0.3); box(g, 0.16, 0.03, 0.08, 0.38, 1.27, -1.86, COL.steel, 0, -0.3);
  // whip antennas at the back corners
  for (const s of [-1, 1]) cyl(g, 0.008, 1.6, s * 0.86, 2.6, 2.05, COL.black, 0.18, 0, -s * 0.1, 5);
  // team markings: hood square and a door band in the team colour
  box(g, 0.34, 0.012, 0.34, 0.4, 1.262, -1.35, tc);
  for (const s of [-1, 1]) box(g, 0.012, 0.1, 0.5, s * 0.885, 0.98, -0.05, tc);
  return g;
}
function makeWheel() {
  const w = new THREE.Group(), spin = new THREE.Group(); w.add(spin);
  const tire = new THREE.Mesh(new THREE.CylinderGeometry(WR, WR, 0.32, 18), mat(COL.tire, { roughness: 0.95 })); tire.rotation.z = Math.PI / 2; spin.add(tire);
  const rim = new THREE.Mesh(new THREE.CylinderGeometry(WR * 0.55, WR * 0.55, 0.34, 10), mat(COL.dark, { metalness: 0.3 })); rim.rotation.z = Math.PI / 2; spin.add(rim);
  for (let k = 0; k < 6; k++) { const t = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.06, 0.06), mat(COL.black)); t.rotation.x = k * Math.PI / 3; t.position.set(0, Math.cos(k * Math.PI / 3) * WR * 0.92, Math.sin(k * Math.PI / 3) * WR * 0.92); spin.add(t); }
  return { g: w, spin };
}
const glassMat = new THREE.MeshStandardMaterial({ color: 0x9ab0b8, transparent: true, opacity: 0.25, roughness: 0.1, metalness: 0.2, depthWrite: false });
const wreckMat = new THREE.MeshStandardMaterial({ color: 0x2a2622, roughness: 1, vertexColors: false });
const MG = () => build('l240', {});

export function spawnVehicle(team, x, z, yaw) {
  const root = new THREE.Group(); root.rotation.order = 'YXZ';
  const body = bakeTree(buildBody(team)); root.add(body);
  body.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(1.56, 0.58), glassMat); glass.position.set(0, 1.52, -0.95); glass.rotation.x = -0.1; root.add(glass);
  const wheels = [];
  for (const sz of [-1, 1]) for (const sx of [-1, 1]) { const w = makeWheel(); w.g.position.set(sx * TRACK, WR, sz * WB); root.add(w.g); wheels.push({ ...w, front: sz < 0, sx, sz }); }
  // roof gun on a pintle that turns and tilts
  const mgYaw = new THREE.Group(); mgYaw.position.set(0, 2.0, 0.75); root.add(mgYaw);
  cyl(mgYaw, 0.03, 0.3, 0, 0.15, 0, COL.dark);
  const mgPitch = new THREE.Group(); mgPitch.position.set(0, 0.32, 0); mgYaw.add(mgPitch);
  const w = MG(), gm = makeGun(w, w.att, true);
  const gun = bakeTree(gm.root); gun.position.set(0, -0.02, -0.1); mgPitch.add(gun);
  const shield = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.32, 0.02), mat(COL.body)); shield.position.set(0, 0.02, -0.42); mgPitch.add(shield);
  scene.add(root);
  const g = heightAt(x, z);
  const v = { id: nextVid++, team, root, body, glass, wheels, mgYaw, mgPitch, muzzleZ: gm.muzzleZ - 0.1, x, y: g, z, yaw, pitch: 0, roll: 0, vy: 0, speed: 0, steer: 0, rpm: 0, load: 0,
    hp: VSTAT.hp, alive: true, cargo: NETF.client ? null : newCargo(), seats: [null, null, null, null], mg: { w, yaw: 0, pitch: 0, cool: 0, ammo: 200, reload: 0, n: 0 }, last: null, deadT: 0, fire: null, sound: null, net: null, spin: 0 };
  vehicles.push(v); place(v);
  return v;
}
export function clearVehicles() {
  clearCrates();
  for (const v of vehicles.splice(0)) { for (let i = 0; i < 4; i++) if (v.seats[i]) leaveSeat(v.seats[i], true); scene.remove(v.root); disposeTree(v.root); v.sound?.stop(); if (v.fire) v.fire.life = 0; }
}
function place(v) {
  v.root.position.set(v.x, v.y, v.z); v.root.rotation.set(v.pitch, v.yaw, v.roll);
  for (const w of v.wheels) { w.spin.rotation.x = v.spin; w.g.rotation.y = w.front ? v.steer : 0; }
  v.mgYaw.rotation.y = v.mg.yaw; v.mgPitch.rotation.x = v.mg.pitch;
}
// local <-> world (yaw only: good enough for seats, hits and pushing people out of the way)
function toWorld(v, lx, ly, lz, out = {}) { const c = Math.cos(v.yaw), s = Math.sin(v.yaw); out.x = v.x + lx * c + lz * s; out.z = v.z - lx * s + lz * c; out.y = v.y + ly - lz * Math.sin(v.pitch) + lx * Math.sin(v.roll); return out; }
function toLocal(v, x, z) { const dx = x - v.x, dz = z - v.z, c = Math.cos(v.yaw), s = Math.sin(v.yaw); return { x: dx * c - dz * s, z: dx * s + dz * c }; }
export const seatWorld = (v, i) => { const s = SEATS[i]; return toWorld(v, s.x, s.y, s.z); };

export function atVehicleCargo(a, v) {
  if (v?.crate) return v.alive && v.landed && a.alive && a.downed <= 0 && !a.veh && v.team === a.team && Math.hypot(a.p.x - v.x, a.p.z - v.z) < 2.4 && Math.abs(a.p.y - v.y) < 2.5;
  if (!v?.alive || !a.alive || a.downed > 0 || a.veh || v.team !== a.team || Math.abs(a.p.y - v.y) >= 2.5) return false;
  const l = toLocal(v, a.p.x, a.p.z);
  return l.z > 1.6 && l.z < 4.6 && Math.abs(l.x) < 1.4;
}
export function useCargo(a, v, lo, reportedAmmo) {
  if (!atVehicleCargo(a, v) || !v.cargo) return { error: 'Stand behind a friendly 4x4 to use its supplies' };
  if (lo === undefined) return { cargo: v.cargo };
  const result = planCargo(v.cargo, a, lo, reportedAmmo);
  if (result.error) return { error: result.error, cargo: v.cargo };
  const cur = a.cur, id = a.weps[cur].id;
  setLoadout(a, result.loadout);
  if (a.weps[cur]?.id === id) a.cur = cur;
  a.ammo = result.ammo;
  a.eq = result.eq;
  v.cargo = result.cargo;
  return { ...result, cur: a.cur };
}

// ------------------------------------------------------------------ seats
export function nearestVehicle(a, range = 2.8) {
  let best = null, bd = range;
  for (const v of vehicles) {
    if (!v.alive) continue;
    const l = toLocal(v, a.p.x, a.p.z), dx = Math.max(0, Math.abs(l.x) - 1.0), dz = Math.max(0, l.z < -2.5 ? -2.5 - l.z : l.z - 2.4, 0);
    const d = Math.hypot(dx, dz); if (d < bd && Math.abs(a.p.y - v.y) < 2.5) { bd = d; best = v; }
  }
  return best;
}
export function freeSeat(v, prefer = -1) { if (prefer >= 0 && !v.seats[prefer]) return prefer; for (const i of [0, 1, 2, 3]) if (!v.seats[i]) return i; return -1; }
export function enterSeat(a, v, i) {
  if (!v.alive || i < 0 || i > 3 || v.seats[i]) return false;
  if (a.veh) leaveSeat(a, true);
  v.seats[i] = a; a.veh = { v, seat: i };
  a.body.root.rotation.order = 'YXZ';
  if (a.isPlayer) a.body.root.visible = true;
  if (i === 0 && !v.sound) v.sound = engineVoice();
  return true;
}
export function switchSeat(a, i) { const s = a.veh; if (!s || s.seat === i || s.v.seats[i]) return false; s.v.seats[s.seat] = null; s.v.seats[i] = a; s.seat = i; if (i === 0 && !s.v.sound) s.v.sound = engineVoice(); return true; }
// get out to the nearest clear side; `quiet` skips finding a spot (for teardown)
export function leaveSeat(a, quiet = false) {
  const s = a.veh; if (!s) return false;
  const v = s.v; v.seats[s.seat] = null; a.veh = null;
  a.body.root.rotation.order = 'XYZ'; a.body.root.rotation.set(0, 0, 0); a.body.gunMount.visible = true;
  if (a.isPlayer) a.body.root.visible = false;
  if (quiet) return true;
  const side = SEATS[s.seat].x < 0 ? -1 : 1;
  const tries = [[side * 1.7, SEATS[s.seat].z], [-side * 1.7, SEATS[s.seat].z], [0, 3.2], [0, -3.4], [side * 2.6, 0]];
  const p = a.p;
  for (const [lx, lz] of tries) {
    const w = toWorld(v, lx, 0, lz), g = groundAt(w.x, w.z, v.y + 1.5, 0.3);
    if (isFree(w.x, w.z, 0.4, g + 0.4, g + 1.8)) { p.x = w.x; p.z = w.z; p.y = g; break; }
  }
  p.vx = p.vz = p.vy = 0; p.stance = 'stand'; p.h = 1.8; p.eye = 1.64; p.onGround = true; p.slide = p.vault = null;
  return true;
}
// sit occupants in their seats and pose their bodies
function poseOccupants(v) {
  for (let i = 0; i < 4; i++) {
    const a = v.seats[i]; if (!a) continue;
    if (!a.alive || a.downed > 0) { leaveSeat(a); continue; }
    const s = SEATS[i], w = toWorld(v, s.x, s.y, s.z), p = a.p, b = a.body;
    p.x = w.x; p.z = w.z; p.vx = p.vz = 0; p.lean = 0; p.sprinting = false;
    if (s.stand) { p.y = w.y; p.stance = 'stand'; p.h = 1.8; p.eye = 1.64; }
    else { p.y = w.y - 0.55; p.stance = 'crouch'; p.h = 1.25; p.eye = 1.15; }
    b.root.position.set(w.x, p.y, w.z);
    b.root.rotation.set(v.pitch, v.yaw + (s.gun ? v.mg.yaw : 0), v.roll);
    b.gunMount.visible = false;
    if (s.stand) {
      b.hips.position.y = 0.95; for (const l of b.legs) { l.thigh.rotation.set(0, 0, 0); l.knee.rotation.set(-0.08, 0, 0); }
      b.torso.rotation.set(v.mg.pitch * 0.5, 0, 0); b.head.rotation.x = v.mg.pitch * 0.3;
      b.arms[0].sh.rotation.set(1.4 + v.mg.pitch * 0.5, -0.35, 0); b.arms[0].el.rotation.set(0.35, 0, 0);
      b.arms[1].sh.rotation.set(1.4 + v.mg.pitch * 0.5, 0.35, 0); b.arms[1].el.rotation.set(0.35, 0, 0);
    } else {
      b.hips.position.y = 0.55; b.legs.forEach((l, k) => { l.thigh.rotation.set(1.45, 0, (k ? 1 : -1) * 0.12); l.knee.rotation.set(-1.4, 0, 0); });
      b.torso.rotation.set(-0.08, 0, 0); b.head.rotation.x = 0;
      if (s.drive) { b.arms[0].sh.rotation.set(1.15, -0.25, 0); b.arms[0].el.rotation.set(0.55, 0, 0); b.arms[1].sh.rotation.set(1.15, 0.25, 0); b.arms[1].el.rotation.set(0.55, 0, 0); }
      else b.arms.forEach((ar, k) => { ar.sh.rotation.set(0.35, 0, (k ? 1 : -1) * 0.12); ar.el.rotation.set(0.9, 0, 0); });
    }
  }
}

// ------------------------------------------------------------------ driving
const _g = [0, 0, 0, 0];
// inp: { throttle -1..1, steer -1..1 (right +), brake bool }
export function drive(v, inp, dt) {
  const c = Math.cos(v.yaw), s = Math.sin(v.yaw);
  // ground under the four wheels (bridges and decks count)
  let k = 0;
  for (const sz of [-1, 1]) for (const sx of [-1, 1]) { const lx = sx * TRACK, lz = sz * WB; _g[k++] = groundAt(v.x + lx * c + lz * s, v.z - lx * s + lz * c, v.y + 0.8, 0.3); }
  const front = (_g[0] + _g[1]) / 2, rear = (_g[2] + _g[3]) / 2, left = (_g[0] + _g[2]) / 2, right = (_g[1] + _g[3]) / 2, gy = (front + rear) / 2;
  const air = v.y > gy + 0.35;
  if (air) { v.vy -= 9.81 * dt; v.y += v.vy * dt; if (v.y <= gy) { if (v.vy < -7) hurtVehicle(v, (-v.vy - 7) * 25, null); v.y = gy; v.vy = 0; } }
  else { const ny = v.y + (gy - v.y) * Math.min(1, dt * 14); v.vy = (ny - v.y) / Math.max(dt, 1e-3); v.y = ny; if (v.vy > 4) v.vy = 4; }
  v.pitch += (Math.atan2(front - rear, WB * 2) - v.pitch) * Math.min(1, dt * 8);
  v.roll += (Math.atan2(right - left, TRACK * 2) - v.roll) * Math.min(1, dt * 8);
  // engine, brakes and the slope
  const onRoad = roadDist(v.x, v.z) < 4, deep = heightAt(v.x, v.z) < WATER - 0.7 && v.y < WATER + 0.3; // on a bridge deck is not in the water
  const maxF = deep ? 3 : onRoad ? 36 : 25, maxR = 8, TOP = onRoad ? 27.8 : 22; // 100 km/h on a road, about 80 off it
  const th = air ? 0 : inp.throttle;
  if (th > 0) v.speed += (v.speed < -0.3 ? 14 : 8.5 * Math.max(0, 1 - v.speed / maxF)) * th * dt;
  else if (th < 0) v.speed += (v.speed > 0.3 ? -14 : -4 * Math.max(0, 1 + v.speed / maxR)) * -th * dt;
  else if (!air) v.speed -= Math.sign(v.speed) * Math.min(Math.abs(v.speed), (onRoad ? 0.8 : 1.6) * dt);
  if (inp.brake && !air) v.speed -= Math.sign(v.speed) * Math.min(Math.abs(v.speed), 11 * dt);
  if (!air) v.speed -= 9.81 * Math.sin(v.pitch) * 0.75 * dt;
  if (v.speed > TOP) v.speed += (TOP - v.speed) * Math.min(1, dt * 2);
  if (deep) v.speed *= 1 - Math.min(1, dt * 1.5);
  // steering: tighter at low speed, a little looser with the handbrake on
  const tgt = -inp.steer * 0.6 / (1 + Math.abs(v.speed) * 0.05);
  v.steer += (tgt - v.steer) * Math.min(1, dt * 6);
  if (!air) v.yaw += v.speed / (WB * 2) * Math.tan(v.steer) * (inp.brake ? 1.5 : 1) * dt;
  // move, unless something solid is in the way
  const fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw), nx = v.x + fx * v.speed * dt, nz = v.z + fz * v.speed * dt;
  if (blocked(v, nx, nz)) {
    if (Math.abs(v.speed) > 7) { hurtVehicle(v, (Math.abs(v.speed) - 7) * 18, null); sfx('boom', { x: v.x + fx * 2, y: v.y + 0.8, z: v.z + fz * 2, big: 0.4 }); }
    v.speed *= -0.2;
  } else { v.x = Math.max(-PLAYX + 10, Math.min(PLAYX - 10, nx)); v.z = Math.max(-PLAYZ + 10, Math.min(PLAYZ - 10, nz)); }
  v.load += ((Math.abs(th) > 0 ? 1 : 0) - v.load) * Math.min(1, dt * 5);
  v.rpm += (Math.min(1, 0.15 + Math.abs(v.speed) / 26 + v.load * 0.25) - v.rpm) * Math.min(1, dt * 4);
}
function blocked(v, x, z) {
  // the ground here counts bridge decks and ramps, so they aren't mistaken for a wall
  const fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw), g = Math.min(groundAt(x, z, v.y + 0.8, 0.5), v.y);
  for (const d of [1.8, 0, -1.8]) if (!isFree(x + fx * d, z + fz * d, 0.92, g + 0.55, g + 1.9)) return true;
  return false;
}
// vehicles not driven on this computer: ease toward the latest position we were sent
function follow(v, dt) {
  const n = v.net; if (!n) return;
  const k = Math.min(1, dt * 12);
  v.x += (n.x - v.x) * k; v.y += (n.y - v.y) * k; v.z += (n.z - v.z) * k;
  let dy = n.yaw - v.yaw; while (dy > Math.PI) dy -= 2 * Math.PI; while (dy < -Math.PI) dy += 2 * Math.PI; v.yaw += dy * k;
  v.pitch += (n.pitch - v.pitch) * k; v.roll += (n.roll - v.roll) * k; v.speed = n.speed; v.steer = n.steer;
  v.rpm += (Math.min(1, 0.15 + Math.abs(v.speed) / 26) - v.rpm) * k;
}

// ------------------------------------------------------------------ damage
export const vhooks = { onDestroyed: null, local: null }; // local(): the actor playing on this computer
function hurtVehicle(v, dmg, by) {
  if (!v.alive || NETF.client || dmg <= 0) return;
  v.hp -= dmg; if (by) v.last = by;
  if (v.hp <= 0) destroy(v);
}
export function destroy(v, quiet = false) {
  if (!v.alive) return;
  v.alive = false; v.hp = 0; v.speed = 0; v.deadT = 0;
  const p = { x: v.x, y: v.y + 1, z: v.z };
  if (!quiet) {
    explosionFx(p.x, p.y, p.z, 3); sfx('boom', { ...p, big: 3, kind: 'vehicle' });
    // everyone aboard goes with it (only the host decides that online)
    if (!NETF.client) for (const a of [...v.seats]) if (a) { leaveSeat(a, true); damage(a, { zone: 'chest', dmg: 600, explosive: true, attacker: v.last, weapon: 'Vehicle explosion', dist: 0, x: a.p.x, y: a.p.y + 1, z: a.p.z }); }
    // and anyone standing next to it gets hurt
    if (!NETF.client) for (const a of actors) { if (!a.alive || a.veh) continue; const d = Math.hypot(a.p.x - p.x, a.p.z - p.z); if (d < 7) damage(a, { zone: 'chest', dmg: 160 * (1 - d / 7), explosive: true, attacker: v.last, weapon: 'Vehicle explosion', dist: d, dir: { x: (a.p.x - p.x) / (d || 1), y: 0.3, z: (a.p.z - p.z) / (d || 1) }, x: a.p.x, y: a.p.y + 1, z: a.p.z }); }
  } else for (const a of [...v.seats]) if (a) leaveSeat(a, true);
  // a burnt-out shell, still burning for a while
  v.body.traverse(o => { if (o.isMesh) o.material = wreckMat; });
  v.glass.visible = false; v.mgYaw.rotation.z = 0.5; v.root.position.y -= 0.12;
  for (const w of v.wheels) w.g.visible = Math.random() < 0.5;
  v.fire = burn(v.x, v.y + 0.9, v.z, 1.6, 40);
  v.sound?.stop(); v.sound = null;
  vhooks.onDestroyed?.(v);
}
// bullets, rockets and blasts reach vehicles through hitreg
const BOXES = [ // the solid parts: the tub and the engine; the cabin above them is open
  { x0: -0.98, x1: 0.98, y0: 0.45, y1: 1.15, z0: -2.45, z1: 2.3 },
  { x0: -0.82, x1: 0.82, y0: 1.15, y1: 1.28, z0: -2.32, z1: -1.0 },
];
function rayVehicle(ax, ay, az, bx, by, bz) {
  let best = null;
  for (const v of vehicles) {
    const mx = (ax + bx) / 2 - v.x, mz = (az + bz) / 2 - v.z, half = Math.hypot(bx - ax, bz - az) / 2 + 3;
    if (mx * mx + mz * mz > half * half) continue;
    const c = Math.cos(v.yaw), s = Math.sin(v.yaw);
    const lx0 = (ax - v.x) * c - (az - v.z) * s, lz0 = (ax - v.x) * s + (az - v.z) * c, ly0 = ay - v.y;
    const lx1 = (bx - v.x) * c - (bz - v.z) * s, lz1 = (bx - v.x) * s + (bz - v.z) * c, ly1 = by - v.y;
    const d = [lx1 - lx0, ly1 - ly0, lz1 - lz0], o = [lx0, ly0, lz0];
    for (const B of BOXES) {
      let t0 = 0, t1 = 1, ax_ = -1, sign = 1;
      const lo = [B.x0, B.y0, B.z0], hi = [B.x1, B.y1, B.z1];
      let ok = true;
      for (let i = 0; i < 3; i++) {
        if (Math.abs(d[i]) < 1e-9) { if (o[i] < lo[i] || o[i] > hi[i]) { ok = false; break; } continue; }
        let ta = (lo[i] - o[i]) / d[i], tb = (hi[i] - o[i]) / d[i], sg = -1;
        if (ta > tb) { const q = ta; ta = tb; tb = q; sg = 1; }
        if (ta > t0) { t0 = ta; ax_ = i; sign = sg; }
        t1 = Math.min(t1, tb); if (t0 > t1) { ok = false; break; }
      }
      if (!ok || (best && t0 >= best.t)) continue;
      // the face normal back in world space
      let nl = [0, 0, 0]; if (ax_ >= 0) nl[ax_] = sign; else nl = [0, 1, 0];
      const nx = nl[0] * c + nl[2] * s, nz = -nl[0] * s + nl[2] * c;
      best = { t: t0, x: ax + (bx - ax) * t0, y: ay + (by - ay) * t0, z: az + (bz - az) * t0, nx, ny: nl[1], nz, v };
    }
  }
  return best;
}
VEH.ray = rayVehicle;
VEH.hit = (v, cal, owner) => { if (v.alive) hurtVehicle(v, (cal.dmg * cal.pen) * 0.25, owner); };
VEH.blast = (x, y, z, R, D, owner, kind, direct, wh) => {
  for (const v of vehicles) {
    if (!v.alive) continue;
    const d = Math.max(0, Math.hypot(v.x - x, v.y + 0.9 - y, v.z - z) - 1.6);
    const scale = wh ? wh.vehMul * 1.5 : kind === 'rocket' ? 1.5 : kind === 'gl' ? 0.9 : 0.35, RR = wh ? Math.min(R, wh.lethal * 2 + 4) : R;
    let dmg = d < RR ? D * scale * Math.pow(1 - d / RR, 1.2) : 0;
    if (direct === v) dmg += wh ? wh.veh : kind === 'rocket' ? 520 : kind === 'gl' ? 140 : 0;
    hurtVehicle(v, dmg, owner);
  }
};

// ------------------------------------------------------------------ the roof gun
const _o = new THREE.Vector3(), _d = new THREE.Vector3(), _m = new THREE.Matrix4();
export function muzzleOf(v, out = _o) { v.root.updateMatrixWorld(true); return out.set(0, 0, v.muzzleZ - 0.25).applyMatrix4(v.mgPitch.matrixWorld); }
export function aimGun(v, tx, ty, tz, dt) {
  // where the target is, seen from the pintle in the vehicle's own frame
  v.root.updateMatrixWorld(true);
  const piv = new THREE.Vector3().setFromMatrixPosition(v.mgYaw.matrixWorld);
  const inv = _m.copy(v.root.matrixWorld).invert();
  const lt = new THREE.Vector3(tx, ty, tz).applyMatrix4(inv), lp = piv.clone().applyMatrix4(inv), d = lt.sub(lp);
  const wantYaw = Math.atan2(-d.x, -d.z), wantPitch = Math.max(-0.35, Math.min(0.9, Math.atan2(d.y - 0.32, Math.hypot(d.x, d.z))));
  let dy = wantYaw - v.mg.yaw; while (dy > Math.PI) dy -= 2 * Math.PI; while (dy < -Math.PI) dy += 2 * Math.PI;
  const r = 3.2 * dt; v.mg.yaw += Math.max(-r, Math.min(r, dy)); v.mg.pitch += Math.max(-r, Math.min(r, wantPitch - v.mg.pitch));
}
// fire: returns true when a round went
export function fireGun(v, shooter, dt, trigger) {
  const g = v.mg;
  g.cool -= dt;
  if (g.reload > 0) { g.reload -= dt; if (g.reload <= 0) { g.ammo = 200; } return false; }
  if (!trigger || g.cool > 0) return false;
  if (g.ammo <= 0) { g.reload = 6; sfx('magout'); return false; }
  g.cool = 60 / g.w.def.rpm; g.ammo--; g.n++;
  const o = muzzleOf(v).clone();
  v.mgPitch.getWorldDirection(_d); _d.negate(); // the gun points down its -Z
  _d.x += (Math.random() - .5) * 0.006; _d.y += (Math.random() - .5) * 0.006; _d.z += (Math.random() - .5) * 0.006; _d.normalize();
  fireBullet(shooter, o, _d.clone(), g.w, { tracer: g.n % 3 === 0 });
  puff(o.x + _d.x * 0.3, o.y + _d.y * 0.3, o.z + _d.z * 0.3, 0xffc070, 0.45, 0.05, 0, 0, 0, true, 0.6);
  v.mg.pitch += 0.004; v.mg.yaw += (Math.random() - .5) * 0.004;
  return true;
}

// ------------------------------------------------------------------ each frame
// local: who is playing on this computer; drives: (v) => true when this computer simulates v
export function updateVehicles(dt, ctl) {
  const L = listenerPos();
  for (const v of vehicles) {
    if (!v.alive) {
      // wrecks stay where they died for the rest of the match (only the oldest go, past a dozen)
      v.deadT += dt;
      continue;
    }
    if (ctl.simulates(v)) {
      const inp = ctl.inputFor(v);
      drive(v, inp, dt);
    } else follow(v, dt);
    v.spin -= v.speed / WR * dt;
    place(v);
    poseOccupants(v);
    // engine: running while someone is at the wheel
    if (v.seats[0]) { if (!v.sound) v.sound = engineVoice(); const d = Math.hypot(L.x - v.x, L.z - v.z); v.sound?.update(v.rpm, v.load, Math.abs(v.speed), Math.max(0, 1 - d / 160) * (v.seats.includes(ctl.me) ? 0.7 : 1), { x: v.x, y: v.y + 0.9, z: v.z }); }
    else if (v.sound) { v.sound.stop(); v.sound = null; }
    // dust off the wheels on dirt
    if (Math.abs(v.speed) > 6 && Math.random() < dt * Math.abs(v.speed) * 0.6) { const w = toWorld(v, (Math.random() < 0.5 ? -1 : 1) * TRACK, 0.2, WB); puff(w.x, w.y, w.z, 0x9a8a6a, 0.9, 1.6, 0, 0.6, 0, false, 2.4); }
    // smoke when badly hurt
    if (v.hp < 350 && Math.random() < dt * 8) { const w = toWorld(v, 0, 1.3, -1.7); puff(w.x, w.y, w.z, v.hp < 150 ? 0x1e1c1a : 0x55504a, 0.6, 2.2, 0, 1.5, 0, false, 2.5); }
    pushPeople(v, dt);
  }
}
// people standing where the vehicle is get shoved aside; hit at speed they get run over
function pushPeople(v, dt) {
  const driver = v.seats[0];
  for (const a of actors) {
    if (!a.alive || a.veh || !a.anim && !a.isPlayer) continue;
    const p = a.p; if (Math.abs(p.y - v.y) > 2) continue;
    const l = toLocal(v, p.x, p.z), ex = 1.0 + 0.35 - Math.abs(l.x), ezF = l.z + 2.55 + 0.35, ezB = 2.4 + 0.35 - l.z;
    if (ex <= 0 || ezF <= 0 || ezB <= 0) continue;
    const sp = Math.abs(v.speed);
    if (sp > 4 && !NETF.client && !(a.runT > 0)) {
      const friendly = driver && driver.team === a.team;
      a.runT = 1;
      if (!friendly || sp > 12) damage(a, { zone: 'chest', dmg: sp * 7, attacker: driver || v.last, weapon: 'Ranger 4x4', dist: 0, dir: { x: -Math.sin(v.yaw), y: 0.3, z: -Math.cos(v.yaw) }, x: p.x, y: p.y + 1, z: p.z });
    }
    // out along whichever side is nearest
    const c = Math.cos(v.yaw), s = Math.sin(v.yaw);
    let mx = 0, mz = 0;
    if (ex < Math.min(ezF, ezB)) mx = Math.sign(l.x || 1) * ex; else if (ezF < ezB) mz = -ezF; else mz = ezB;
    p.x += mx * c + mz * s; p.z += -mx * s + mz * c;
  }
  for (const a of actors) if (a.runT > 0) a.runT -= dt;
}

// ------------------------------------------------------------------ spawning
// a clear, flat spot near (cx, cz) facing yaw
// clear of buildings, rocks and tree trunks, and far enough from trees that the 4x4 isn't parked in a crown
export function vehicleSpot(cx, cz, spread = 30) {
  const ok = (x, z) => {
    const g = heightAt(x, z);
    if (g < WATER + 0.4) return false;
    if (Math.abs(heightAt(x + 3, z) - heightAt(x - 3, z)) > 1.2 || Math.abs(heightAt(x, z + 3) - heightAt(x, z - 3)) > 1.2) return false;
    if (!isFree(x, z, 2.9, g - 0.2, g + 2.4)) return false;
    for (const o of near(x - 5, z - 5, x + 5, z + 5)) if (o.kind === 'cyl' && (o.tree || o.mat === 'rock') && Math.hypot(o.x - x, o.z - z) < o.r + (o.tree ? 3.6 : 3)) return false;
    if (vehicles.some(v => Math.hypot(v.x - x, v.z - z) < 7)) return false;
    return true;
  };
  // widen the search until somewhere fits; roadside first
  for (const R of [spread, spread * 2.5, 150]) for (let k = 0; k < 120; k++) {
    const r = k < 1 && R === spread ? 0 : R * Math.sqrt(k / 120), a = k * 2.4, x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
    if (ok(x, z)) return { x, z };
  }
  return { x: cx, z: cz };
}

// ------------------------------------------------------------------ online
export const packVehicle = v => [v.id, v.team, r2(v.x), r2(v.y), r2(v.z), r3(v.yaw), r3(v.pitch), r3(v.roll), r2(v.speed), r3(v.steer), Math.round(v.hp), ...v.seats.map(a => a ? a.id : 0), r3(v.mg.yaw), r3(v.mg.pitch)];
const r2 = x => Math.round(x * 100) / 100, r3 = x => Math.round(x * 1000) / 1000;
export function vehicleById(id) { return vehicles.find(v => v.id === id) || crates.find(c => c.id === id); }
// ---------- supply crates dropped by a commander (Operations): opened like the back of a 4x4
export const crates = [];
const crateMat = new THREE.MeshStandardMaterial({ color: 0x4d5236, roughness: 0.85 }), chuteMat = new THREE.MeshStandardMaterial({ color: 0xb8b09a, roughness: 0.9, side: THREE.DoubleSide });
export function spawnCrate(team, x, z, cargo, id, fall = true) {
  const g = new THREE.Group(), y = heightAt(x, z);
  const box = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.9, 0.9), crateMat); box.position.y = 0.45; box.castShadow = true; g.add(box);
  for (const sx of [-0.45, 0.45]) { const band = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.92, 0.92), mat(0x2e3222)); band.position.set(sx, 0.45, 0); g.add(band); }
  const chute = new THREE.Mesh(new THREE.SphereGeometry(3, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), chuteMat); chute.position.y = 7; chute.scale.y = 0.5; g.add(chute);
  g.position.set(x, fall ? y + 120 : y, z); scene.add(g);
  const c = { id: id ?? 10000 + (nextCrate++), crate: true, team, x, y, z, yaw: 0, alive: true, landed: !fall, cargo: NETF.client ? null : cargo, root: g, chute };
  if (!fall) chute.visible = false;
  crates.push(c); return c;
}
let nextCrate = 1;
export function updateCrates(dt) {
  for (const c of crates) if (!c.landed) { c.root.position.y = Math.max(c.y, c.root.position.y - dt * 9); c.root.rotation.y += dt * 0.3; if (c.root.position.y <= c.y + 0.01) { c.landed = true; c.chute.visible = false; } }
}
export function removeCrate(c) { scene.remove(c.root); disposeTree(c.root); const i = crates.indexOf(c); if (i >= 0) crates.splice(i, 1); }
export function clearCrates() { for (const c of [...crates]) removeCrate(c); }
export function forceId(v, id) { v.id = id; nextVid = Math.max(nextVid, id + 1); }
export const localOf = (v, x, z) => toLocal(v, x, z);
export function removeVehicle(v) { for (let i = 0; i < 4; i++) if (v.seats[i]) leaveSeat(v.seats[i], true); scene.remove(v.root); v.sound?.stop(); if (v.fire) v.fire.life = 0; const i = vehicles.indexOf(v); if (i >= 0) vehicles.splice(i, 1); }
