// Vehicles: the M-series light 4x4 ("Ranger"), open-top with a roll cage and a roof machine gun, and the 6x6 ammo truck
// (armoured cab, a gun on the roof hatch, a bed full of ammunition it hands out to anyone standing at it).
// Four seats each: driver, gunner (standing at the roof gun), front passenger, rear passenger (the truck's rides in the bed).
// Driven in a follow camera. Bullets chip it, rockets wreck it; when it goes it takes everyone aboard with it.
import { disposeTree } from './bake.js';
import * as THREE from 'three';
import { detailize, KIND } from './detail.js';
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
import { makeRanger, makeRangerWheel, buildMount, WB, TRACK, WR, SEATS, BOXES, GUN_AT } from './rangermodel.js';
import { buildTruck, TRUCK_SEATS, TRUCK_EYES, TRUCK_BOXES, TRUCK_MG, WR as T_WR, TRACK as T_TRACK, AXLES as T_AXLES } from './truckmodel.js';
import { newCargo, planCargo, rearmPulse, TRUCK_STOCK, truckCargo, cargoStock, restockStep, applyRestock } from './supplies.js';

export const vehicles = [];
let nextVid = 1;
export const VSTAT = { name: 'Ranger 4x4', hp: 1000 };

// ------------------------------------------------------------------ model (rangermodel.js builds the Ranger itself)
// local axes: +X right, +Y up, -Z forward. Ground at y = 0 under the wheels.
export { SEATS };
// what differs between the two: size, seats, where you get out, how it drives
export const TYPES = {
  ranger: { id: 'ranger', name: 'Ranger 4x4', hp: 1000, seats: SEATS, boxes: BOXES, wr: WR, track: TRACK, axF: -WB, axR: WB, half: { x: 1.0, f: 2.5, b: 2.4 },
    col: { r: 0.92, at: [1.8, 0, -1.8], y0: 0.55, y1: 1.9 }, exit: { side: 1.7, rear: 3.2, front: -3.4, far: 2.6 }, escort: { name: 'Rear seat', x: -0.42, y: 1.02, z: 0.9 }, smoke: [0, 1.3, -1.7], mid: 0.9, blastR: 1.6, spot: 2.9, camH: 2.1, camD: 7.5,
    drive: { accel: 8.5, maxF: 36, maxFOff: 25, maxR: 8, rev: 4, top: 27.8, topOff: 22, brake: 11, turnBack: 14, coast: 0.8, steer: 0.6, steerFall: 0.05, crash: 7, land: 7, rpm: 1 } },
  // FMTV-style 6x6: slower to pick up speed, about 88 km/h on a road and 60 across country, wide turns, brakes that take longer
  truck: { id: 'truck', name: 'Ammo truck', hp: 1800, seats: TRUCK_SEATS, eyes: TRUCK_EYES, boxes: TRUCK_BOXES, wr: T_WR, track: T_TRACK, axF: T_AXLES[0], axR: (T_AXLES[1] + T_AXLES[2]) / 2, half: { x: 1.26, f: 3.6, b: 3.55 },
    col: { r: 1.22, at: [2.4, 1.2, 0, -1.2, -2.4], y0: 0.6, y1: 2.9 }, exit: { side: 2.1, rear: 4.5, front: -4.6, far: 3.2 }, smoke: [0, 1.5, -2.6], mid: 1.4, blastR: 2.6, spot: 4.2, camH: 3.0, camD: 11, supply: true,
    drive: { accel: 4.0, maxF: 30, maxFOff: 21, maxR: 5, rev: 2.6, top: 24.5, topOff: 17, brake: 8, turnBack: 9, coast: 0.5, steer: 0.55, steerFall: 0.07, crash: 6, land: 6, rpm: 0.72 } },
};
export const seatsOf = v => (v?.spec || TYPES.ranger).seats;
export const TRUCK_FULL = TRUCK_STOCK;
// materials are shared between all crates of a colour
const MATS = new Map();
function mat(c, o = {}) { const k = c + JSON.stringify(o); let m = MATS.get(k); if (!m) MATS.set(k, m = detailize(new THREE.MeshStandardMaterial({ color: c, roughness: 0.8, ...o }), (o.metalness || 0) > 0.2 ? KIND.metal : KIND.mixed)); return m; }
const wreckMat = new THREE.MeshStandardMaterial({ color: 0x2a2622, roughness: 1, vertexColors: false });
const MG = () => build('l240', {});

export function spawnVehicle(team, x, z, yaw, type = 'ranger') {
  const spec = TYPES[type] || TYPES.ranger, truck = !!spec.supply;
  const root = new THREE.Group(); root.rotation.order = 'YXZ';
  const R = truck ? buildTruck(TEAMS[team === 'B' ? 'B' : 'A'].color) : makeRanger(team), body = R.body; root.add(body);
  const glass = R.glass || new THREE.Group(); root.add(glass);
  const wheels = [];
  if (truck) for (const w of R.wheels) { root.add(w.g); wheels.push(w); }
  else for (const sz of [-1, 1]) for (const sx of [-1, 1]) { const w = makeRangerWheel(); w.g.position.set(sx * TRACK, WR, sz * WB); if (sx < 0) w.g.scale.x = -1; root.add(w.g); wheels.push({ ...w, front: sz < 0, sx, sz }); }
  // roof gun on a pintle that rides the ring, turns and tilts
  const mgYaw = new THREE.Group(); mgYaw.position.set(...(truck ? TRUCK_MG : GUN_AT)); root.add(mgYaw);
  const mgPitch = new THREE.Group(); mgPitch.position.set(0, 0.32, 0); mgYaw.add(mgPitch);
  buildMount(mgYaw, mgPitch);
  const w = MG(), gm = makeGun(w, w.att, true);
  const gun = bakeTree(gm.root); gun.position.set(0, -0.02, -0.1); mgPitch.add(gun);
  scene.add(root);
  const g = heightAt(x, z);
  const v = { id: nextVid++, team, type: spec.id, spec, stock: truck ? TRUCK_STOCK : 0, root, body, glass, wheels, parts: R, mgYaw, mgPitch, muzzleZ: gm.muzzleZ - 0.1, x, y: g, z, yaw, pitch: 0, roll: 0, vy: 0, speed: 0, steer: 0, rpm: 0, load: 0,
    hp: spec.hp, alive: true, cargo: NETF.client ? null : truck ? truckCargo() : newCargo(), seats: [null, null, null, null], mg: { w, yaw: 0, pitch: 0, cool: 0, ammo: 200, reload: 0, n: 0 }, last: null, deadT: 0, fire: null, sound: null, net: null, spin: 0 };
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
  // the steering wheel turns with the front wheels; the needles show speed and revs
  if (v.parts?.setLoad) v.parts.setLoad(v.stock / TRUCK_STOCK);
  const P = v.parts; if (P) { P.steer.rotation.z = v.steer * 4.5; P.speedo.rotation.z = 2.36 - Math.min(1, Math.abs(v.speed) * 3.6 / 160) * 4.71; P.tach.rotation.z = 2.36 - Math.min(1, 0.12 + (v.rpm || 0) * 0.8) * 4.71; }
}
// local <-> world (yaw only: good enough for seats, hits and pushing people out of the way)
export function toWorld(v, lx, ly, lz, out = {}) { const c = Math.cos(v.yaw), s = Math.sin(v.yaw); out.x = v.x + lx * c + lz * s; out.z = v.z - lx * s + lz * c; out.y = v.y + ly - lz * Math.sin(v.pitch) + lx * Math.sin(v.roll); return out; }
function toLocal(v, x, z) { const dx = x - v.x, dz = z - v.z, c = Math.cos(v.yaw), s = Math.sin(v.yaw); return { x: dx * c - dz * s, z: dx * s + dz * c }; }
export const seatWorld = (v, i) => { const s = seatsOf(v)[i]; return toWorld(v, s.x, s.y, s.z); };

export function atVehicleCargo(a, v) {
  if (v?.crate) return v.alive && v.landed && a.alive && a.downed <= 0 && !a.veh && v.team === a.team && Math.hypot(a.p.x - v.x, a.p.z - v.z) < 2.4 && Math.abs(a.p.y - v.y) < 2.5;
  if (!v?.alive || !a.alive || a.downed > 0 || a.veh || v.team !== a.team || Math.abs(a.p.y - v.y) >= 2.5) return false;
  const l = toLocal(v, a.p.x, a.p.z);
  if (v.spec?.supply) return l.z > 3.4 && l.z < 5.6 && Math.abs(l.x) < 1.5; // the truck's tailgate
  return l.z > 1.6 && l.z < 4.6 && Math.abs(l.x) < 1.4;
}
export function useCargo(a, v, lo, reportedAmmo) {
  if (!atVehicleCargo(a, v) || !v.cargo) return { error: `Stand behind a friendly ${v?.spec?.supply ? 'ammo truck' : '4x4'} to use its supplies` };
  if (lo === undefined) return { cargo: v.cargo };
  const result = planCargo(v.cargo, a, lo, reportedAmmo);
  if (result.error) return { error: result.error, cargo: v.cargo };
  const cur = a.cur, id = a.weps[cur].id;
  setLoadout(a, result.loadout);
  if (a.weps[cur]?.id === id) a.cur = cur;
  a.ammo = result.ammo;
  a.eq = result.eq;
  v.cargo = result.cargo;
  if (v.spec?.supply) v.stock = cargoStock(v.cargo);
  return { ...result, cur: a.cur };
}

// ------------------------------------------------------------------ the ammo truck
// standing beside its load bed or behind it, on its side, out of any vehicle
export function atTruckBed(a, v) {
  if (!v?.alive || !v.spec?.supply || !a.alive || a.downed > 0 || a.veh || a.jet || v.team !== a.team || Math.abs(a.p.y - v.y) >= 2.6) return false;
  const l = toLocal(v, a.p.x, a.p.z);
  return Math.abs(l.x) < 2.7 && l.z > -1.4 && l.z < 5.2 && (Math.abs(l.x) > 1.1 || l.z > 3.4);
}
export const truckAt = a => vehicles.find(v => atTruckBed(a, v)) || null;
// one hand-out to a soldier: a magazine for each weapon, a grenade if short. `reported`: a joiner's own reserve counts
// (their computer keeps their ammo); otherwise the soldier's are topped up here. Returns what was given, or null.
export function rearmFrom(v, a, reported = null) {
  if (!atTruckBed(a, v) || NETF.client || !v.cargo) return null;
  const ammo = reported ? a.weps.map((w, i) => ({ reserve: Math.max(0, Math.min(w.reserve, Math.floor(+reported[i] || 0))) })) : a.ammo;
  const r = rearmPulse(a.weps, ammo, a.eq, v.cargo);
  if (!r.cost) return r;
  for (const [k, n] of Object.entries(r.take)) v.cargo.ammo[k] = Math.max(0, v.cargo.ammo[k] - n);
  for (const [k, n] of Object.entries(r.gear)) v.cargo.gear[k] = Math.max(0, v.cargo.gear[k] - n);
  v.stock = cargoStock(v.cargo);
  if (!reported) r.give.forEach((n, i) => { if (n) a.ammo[i].reserve += n; });
  for (const [k, n] of Object.entries(r.gear)) a.eq[k] = (a.eq[k] || 0) + n;
  vhooks.rearmed?.(a, v, r);
  return r;
}
// a bot low on rounds looks for a parked friendly truck nearby: the spot beside its bed to walk to
export function truckFor(a, range = 220) {
  let best = null, bd = range;
  for (const v of vehicles) {
    if (!v.alive || !v.spec?.supply || v.team !== a.team || v.stock < 150 || Math.abs(v.speed) > 1.5) continue;
    const d = Math.hypot(v.x - a.p.x, v.z - a.p.z); if (d >= bd) continue;
    const l = toLocal(v, a.p.x, a.p.z), side = l.x < 0 ? -1 : 1, w = toWorld(v, side * 1.9, 0, 1.4);
    bd = d; best = { v, x: w.x, z: w.z };
  }
  return best;
}
function supplyTick(v, dt) {
  if ((v.supT = (v.supT || 0) - dt) > 0) return;
  v.supT = 1;
  // back at its own HQ the load is made up again (about a minute and a half from empty), while it stands still;
  // where the side has a budget (Operations), the refill is paid from it a second at a time
  const h = vhooks.home?.(v.team);
  v.unpaid = false;
  if (h && v.cargo && Math.abs(v.speed) < 1 && Math.hypot(v.x - h.x, v.z - h.z) < 90) {
    const st = restockStep(v.cargo);
    if (!st.empty) { if (!vhooks.pay || vhooks.pay(v.team, st.share, st.guns)) { applyRestock(v.cargo, st.add); v.stock = cargoStock(v.cargo); } else v.unpaid = true; }
  }
  // everyone on this computer standing at the bed gets a hand-out (joiners ask for theirs)
  for (const a of actors) if (!a.remote && a.alive && !a.veh && a.team === v.team) rearmFrom(v, a);
}

// ------------------------------------------------------------------ seats
export function nearestVehicle(a, range = 2.8) {
  let best = null, bd = range;
  for (const v of vehicles) {
    if (!v.alive) continue;
    const h = v.spec.half, l = toLocal(v, a.p.x, a.p.z), dx = Math.max(0, Math.abs(l.x) - h.x), dz = Math.max(0, l.z < -h.f ? -h.f - l.z : l.z - h.b, 0);
    const d = Math.hypot(dx, dz); if (d < bd && Math.abs(a.p.y - v.y) < 2.5) { bd = d; best = v; }
  }
  return best;
}
// a seat held for someone you're escorting (a hostage, a pilot, the VIP: see ops.js) counts as taken; the host decides
const held = (v, i) => !!v.held?.has(i);
export function freeSeat(v, prefer = -1) { if (prefer >= 0 && !v.seats[prefer] && !held(v, prefer)) return prefer; for (const i of [0, 1, 2, 3]) if (!v.seats[i] && !held(v, i)) return i; return -1; }
export function enterSeat(a, v, i) {
  if (!v.alive || i < 0 || i > 3 || v.seats[i] || (!NETF.client && held(v, i))) return false;
  if (a.veh) leaveSeat(a, true);
  v.seats[i] = a; a.veh = { v, seat: i };
  a.body.root.rotation.order = 'YXZ';
  if (a.isPlayer) a.body.root.visible = true;
  if (i === 0 && !v.sound) v.sound = engineVoice();
  return true;
}
export function switchSeat(a, i) { const s = a.veh; if (!s || s.seat === i || s.v.seats[i] || (!NETF.client && held(s.v, i))) return false; s.v.seats[s.seat] = null; s.v.seats[i] = a; s.seat = i; if (i === 0 && !s.v.sound) s.v.sound = engineVoice(); return true; }
// get out to the nearest clear side; `quiet` skips finding a spot (for teardown)
export function leaveSeat(a, quiet = false) {
  const s = a.veh; if (!s) return false;
  const v = s.v; v.seats[s.seat] = null; a.veh = null;
  a.body.root.rotation.order = 'XYZ'; a.body.root.rotation.set(0, 0, 0); a.body.gunMount.visible = true;
  if (a.isPlayer) a.body.root.visible = false;
  if (quiet) return true;
  const st = seatsOf(v)[s.seat], E = v.spec.exit, side = st.x < 0 ? -1 : 1;
  const tries = [[side * E.side, st.z], [-side * E.side, st.z], [0, E.rear], [0, E.front], [side * E.far, 0]];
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
    const s = v.spec.seats[i], w = toWorld(v, s.x, s.y, s.z), p = a.p, b = a.body;
    p.x = w.x; p.z = w.z; p.vx = p.vz = 0; p.lean = 0; p.sprinting = false;
    if (s.stand) { p.y = w.y; p.stance = 'stand'; p.h = 1.8; p.eye = 1.64; }
    else { p.y = w.y - 0.55; p.stance = 'crouch'; p.h = 1.25; p.eye = 1.15; }
    b.root.position.set(w.x, p.y, w.z);
    b.root.rotation.set(v.pitch, v.yaw + (s.gun ? v.mg.yaw : 0), v.roll);
    b.gunMount.visible = false;
    if (s.stand) {
      b.hips.position.y = b.hipY || 0.95; for (const l of b.legs) { l.thigh.rotation.set(0, 0, 0); l.knee.rotation.set(-0.08, 0, 0); }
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
  const c = Math.cos(v.yaw), s = Math.sin(v.yaw), S = v.spec, D = S.drive, TRACK = S.track, L = S.axR - S.axF;
  // ground under the four wheels (bridges and decks count)
  let k = 0;
  for (const lz of [S.axF, S.axR]) for (const sx of [-1, 1]) { const lx = sx * TRACK; _g[k++] = groundAt(v.x + lx * c + lz * s, v.z - lx * s + lz * c, v.y + 0.8, 0.3); }
  const front = (_g[0] + _g[1]) / 2, rear = (_g[2] + _g[3]) / 2, left = (_g[0] + _g[2]) / 2, right = (_g[1] + _g[3]) / 2, gy = (front + rear) / 2;
  const air = v.y > gy + 0.35;
  if (air) { v.vy -= 9.81 * dt; v.y += v.vy * dt; if (v.y <= gy) { if (v.vy < -D.land) hurtVehicle(v, (-v.vy - D.land) * 25, null); v.y = gy; v.vy = 0; } }
  else { const ny = v.y + (gy - v.y) * Math.min(1, dt * 14); v.vy = (ny - v.y) / Math.max(dt, 1e-3); v.y = ny; if (v.vy > 4) v.vy = 4; }
  v.pitch += (Math.atan2(front - rear, L) - v.pitch) * Math.min(1, dt * 8);
  // a tall truck leans out of a turn on its springs
  const lean = S.supply ? Math.max(-0.07, Math.min(0.07, -v.speed * v.speed / L * Math.tan(v.steer) * 0.004)) : 0;
  v.roll += (Math.atan2(right - left, TRACK * 2) + lean - v.roll) * Math.min(1, dt * (S.supply ? 4 : 8));
  // engine, brakes and the slope
  const onRoad = roadDist(v.x, v.z) < 4, deep = heightAt(v.x, v.z) < WATER - 0.7 && v.y < WATER + 0.3; // on a bridge deck is not in the water
  const maxF = deep ? 3 : onRoad ? D.maxF : D.maxFOff, maxR = D.maxR, TOP = onRoad ? D.top : D.topOff; // 4x4: 100 km/h on a road, about 80 off it
  const th = air ? 0 : inp.throttle;
  if (th > 0) v.speed += (v.speed < -0.3 ? D.turnBack : D.accel * Math.max(0, 1 - v.speed / maxF)) * th * dt;
  else if (th < 0) v.speed += (v.speed > 0.3 ? -D.turnBack : -D.rev * Math.max(0, 1 + v.speed / maxR)) * -th * dt;
  else if (!air) v.speed -= Math.sign(v.speed) * Math.min(Math.abs(v.speed), (onRoad ? D.coast : D.coast * 2) * dt);
  if (inp.brake && !air) v.speed -= Math.sign(v.speed) * Math.min(Math.abs(v.speed), D.brake * dt);
  if (!air) v.speed -= 9.81 * Math.sin(v.pitch) * 0.75 * dt;
  if (v.speed > TOP) v.speed += (TOP - v.speed) * Math.min(1, dt * 2);
  if (deep) v.speed *= 1 - Math.min(1, dt * 1.5);
  // steering: tighter at low speed, a little looser with the handbrake on
  const tgt = -inp.steer * D.steer / (1 + Math.abs(v.speed) * D.steerFall);
  v.steer += (tgt - v.steer) * Math.min(1, dt * (S.supply ? 4 : 6));
  if (!air) v.yaw += v.speed / L * Math.tan(v.steer) * (inp.brake ? 1.5 : 1) * dt;
  // move, unless something solid is in the way
  const fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw), nx = v.x + fx * v.speed * dt, nz = v.z + fz * v.speed * dt;
  if (blocked(v, nx, nz)) {
    if (Math.abs(v.speed) > D.crash) { hurtVehicle(v, (Math.abs(v.speed) - D.crash) * 18, null); sfx('boom', { x: v.x + fx * 2, y: v.y + 0.8, z: v.z + fz * 2, big: 0.4 }); }
    v.speed *= -0.2;
  } else { v.x = Math.max(-PLAYX + 10, Math.min(PLAYX - 10, nx)); v.z = Math.max(-PLAYZ + 10, Math.min(PLAYZ - 10, nz)); }
  v.load += ((Math.abs(th) > 0 ? 1 : 0) - v.load) * Math.min(1, dt * 5);
  v.rpm += (Math.min(1, 0.15 + Math.abs(v.speed) / 26 + v.load * 0.25) - v.rpm) * Math.min(1, dt * 4);
}
function blocked(v, x, z) {
  // the ground here counts bridge decks and ramps, so they aren't mistaken for a wall
  const fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw), g = Math.min(groundAt(x, z, v.y + 0.8, 0.5), v.y), C = v.spec.col;
  for (const d of C.at) if (!isFree(x + fx * d, z + fz * d, C.r, g + C.y0, g + C.y1)) return true;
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
export const vhooks = { onDestroyed: null, local: null, home: null, rearmed: null, pay: null, bigBlast: null, cookBlast: null }; // local(): the actor playing on this computer; home(team): where its trucks restock; rearmed(a, v, r): a hand-out at a truck;
// pay(team, share of a full load, guns): true when a truck's refill is paid for; bigBlast / cookBlast: an ammo truck going up
function hurtVehicle(v, dmg, by) {
  if (!v.alive || NETF.client || dmg <= 0) return;
  v.hp -= dmg; if (by) v.last = by;
  if (v.hp <= 0) destroy(v);
}
export function destroy(v, quiet = false) {
  if (!v.alive) return;
  v.alive = false; v.hp = 0; v.speed = 0; v.deadT = 0;
  const p = { x: v.x, y: v.y + 1, z: v.z };
  // a truck with ammunition aboard keeps cooking off for a while after it goes
  const load = v.spec.supply ? v.stock / TRUCK_STOCK : 0;
  v.cook = !quiet && v.spec.supply && load > 0.05 ? [0.9, 1.7, 2.6, 3.4, 4.6, 5.5, 7.0, 8.4, 10.5, 13].slice(0, 3 + Math.round(load * 7)) : null;
  // everything aboard goes up at once: a blast that grows with the load (only the host decides the damage online)
  if (!quiet && v.spec.supply && load > 0.02 && !NETF.client) vhooks.bigBlast?.(v.x, v.y + 1.6, v.z, load, v.last);
  if (!quiet) {
    explosionFx(p.x, p.y, p.z, v.spec.supply ? 4 : 3); sfx('boom', { ...p, big: 3, kind: 'vehicle' });
    // everyone aboard goes with it (only the host decides that online)
    if (!NETF.client) for (const a of [...v.seats]) if (a) { leaveSeat(a, true); damage(a, { zone: 'chest', dmg: 600, explosive: true, attacker: v.last, weapon: 'Vehicle explosion', dist: 0, x: a.p.x, y: a.p.y + 1, z: a.p.z }); }
    // and anyone standing next to it gets hurt
    if (!NETF.client) for (const a of actors) { if (!a.alive || a.veh) continue; const d = Math.hypot(a.p.x - p.x, a.p.z - p.z); if (d < 7) damage(a, { zone: 'chest', dmg: 160 * (1 - d / 7), explosive: true, attacker: v.last, weapon: 'Vehicle explosion', dist: d, dir: { x: (a.p.x - p.x) / (d || 1), y: 0.3, z: (a.p.z - p.z) / (d || 1) }, x: a.p.x, y: a.p.y + 1, z: a.p.z }); }
  } else for (const a of [...v.seats]) if (a) leaveSeat(a, true);
  // a burnt-out shell, still burning for a while
  v.body.traverse(o => { if (o.isMesh) { if (o.material.transparent) o.visible = false; else o.material = wreckMat; } });
  v.glass.visible = false; v.mgYaw.rotation.z = 0.5; v.root.position.y -= 0.12;
  for (const w of v.wheels) w.g.visible = Math.random() < 0.5;
  v.fire = burn(v.x, v.y + v.spec.mid, v.z, v.spec.supply ? 2.4 : 1.6, v.spec.supply ? 70 : 40);
  v.sound?.stop(); v.sound = null;
  vhooks.onDestroyed?.(v);
}
// bullets, rockets and blasts reach vehicles through hitreg; the solid boxes come from the model (BOXES)
function rayVehicle(ax, ay, az, bx, by, bz) {
  let best = null;
  for (const v of vehicles) {
    const mx = (ax + bx) / 2 - v.x, mz = (az + bz) / 2 - v.z, half = Math.hypot(bx - ax, bz - az) / 2 + v.spec.half.f + 0.5;
    if (mx * mx + mz * mz > half * half) continue;
    const c = Math.cos(v.yaw), s = Math.sin(v.yaw);
    const lx0 = (ax - v.x) * c - (az - v.z) * s, lz0 = (ax - v.x) * s + (az - v.z) * c, ly0 = ay - v.y;
    const lx1 = (bx - v.x) * c - (bz - v.z) * s, lz1 = (bx - v.x) * s + (bz - v.z) * c, ly1 = by - v.y;
    const d = [lx1 - lx0, ly1 - ly0, lz1 - lz0], o = [lx0, ly0, lz0];
    for (const B of v.spec.boxes) {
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
    const d = Math.max(0, Math.hypot(v.x - x, v.y + v.spec.mid - y, v.z - z) - v.spec.blastR);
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
      const was = v.deadT; v.deadT += dt;
      // the load cooking off: a crack and a flash every so often
      if (v.cook) for (const t of v.cook) if (was < t && v.deadT >= t) { const w = toWorld(v, (Math.random() - 0.5) * 1.6, 2.2, 0.4 + Math.random() * 2.6); if (!NETF.client && vhooks.cookBlast) vhooks.cookBlast(w.x, w.y, w.z, v.last); else { explosionFx(w.x, w.y, w.z, 1.2 + Math.random()); sfx('boom', { ...w, big: 1.2 }); } }
      continue;
    }
    if (ctl.simulates(v)) {
      const inp = ctl.inputFor(v);
      drive(v, inp, dt);
    } else follow(v, dt);
    v.spin -= v.speed / v.spec.wr * dt;
    if (v.spec.supply && !NETF.client) supplyTick(v, dt);
    place(v);
    poseOccupants(v);
    // engine: running while someone is at the wheel
    if (v.seats[0]) { if (!v.sound) v.sound = engineVoice(); const d = Math.hypot(L.x - v.x, L.z - v.z); v.sound?.update(v.rpm * v.spec.drive.rpm, v.load, Math.abs(v.speed), Math.max(0, 1 - d / 160) * (v.seats.includes(ctl.me) ? 0.7 : 1), { x: v.x, y: v.y + v.spec.mid, z: v.z }); }
    else if (v.sound) { v.sound.stop(); v.sound = null; }
    // dust off the wheels on dirt
    if (Math.abs(v.speed) > 6 && Math.random() < dt * Math.abs(v.speed) * 0.6) { const w = toWorld(v, (Math.random() < 0.5 ? -1 : 1) * v.spec.track, 0.2, v.spec.axR); puff(w.x, w.y, w.z, 0x9a8a6a, 0.9, 1.6, 0, 0.6, 0, false, 2.4); }
    // smoke when badly hurt
    if (v.hp < v.spec.hp * 0.35 && Math.random() < dt * 8) { const w = toWorld(v, ...v.spec.smoke); puff(w.x, w.y, w.z, v.hp < v.spec.hp * 0.15 ? 0x1e1c1a : 0x55504a, 0.6, 2.2, 0, 1.5, 0, false, 2.5); }
    pushPeople(v, dt);
  }
}
// people standing where the vehicle is get shoved aside; hit at speed they get run over
function pushPeople(v, dt) {
  const driver = v.seats[0];
  for (const a of actors) {
    if (!a.alive || a.veh || !a.anim && !a.isPlayer) continue;
    const p = a.p; if (Math.abs(p.y - v.y) > 2) continue;
    const h = v.spec.half, l = toLocal(v, p.x, p.z), ex = h.x + 0.35 - Math.abs(l.x), ezF = l.z + h.f + 0.05 + 0.35, ezB = h.b + 0.35 - l.z;
    if (ex <= 0 || ezF <= 0 || ezB <= 0) continue;
    const sp = Math.abs(v.speed);
    if (sp > 4 && !NETF.client && !(a.runT > 0)) {
      const friendly = driver && driver.team === a.team;
      a.runT = 1;
      if (!friendly || sp > 12) damage(a, { zone: 'chest', dmg: sp * 7, attacker: driver || v.last, weapon: v.spec.name, dist: 0, dir: { x: -Math.sin(v.yaw), y: 0.3, z: -Math.cos(v.yaw) }, x: p.x, y: p.y + 1, z: p.z });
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
export function vehicleSpot(cx, cz, spread = 30, room = 2.9) {
  const ok = (x, z) => {
    const g = heightAt(x, z);
    if (g < WATER + 0.4) return false;
    if (Math.abs(heightAt(x + 3, z) - heightAt(x - 3, z)) > 1.2 || Math.abs(heightAt(x, z + 3) - heightAt(x, z - 3)) > 1.2) return false;
    if (!isFree(x, z, room, g - 0.2, g + 2.4)) return false;
    if (room > 3 && (Math.abs(heightAt(x + room, z) - heightAt(x - room, z)) > 1.4 || Math.abs(heightAt(x, z + room) - heightAt(x, z - room)) > 1.4)) return false;
    for (const o of near(x - 5 - room, z - 5 - room, x + 5 + room, z + 5 + room)) if (o.kind === 'cyl' && (o.tree || o.mat === 'rock') && Math.hypot(o.x - x, o.z - z) < o.r + (o.tree ? 3.6 : 3) + room - 2.9) return false;
    if (vehicles.some(v => Math.hypot(v.x - x, v.z - z) < 7 + (room - 2.9) * 2)) return false;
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
export const packVehicle = v => [v.id, v.team, r2(v.x), r2(v.y), r2(v.z), r3(v.yaw), r3(v.pitch), r3(v.roll), r2(v.speed), r3(v.steer), Math.round(v.hp), ...v.seats.map(a => a ? a.id : 0), r3(v.mg.yaw), r3(v.mg.pitch), v.spec.supply ? 1 : 0, Math.round(v.stock)];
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
