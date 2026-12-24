// Frag and smoke grenades: arcs, bounces, fuse, blast damage behind cover.
import * as THREE from 'three';
import { scene } from './world.js';
import { heightAt, normalAt, surfaceAt } from './terrain.js';
import { segment } from './collide.js';
import { actors, damage, chestPos, blastBodies, NETF } from './actors.js';
import { structBlast, SH } from './structs.js';
import { explosionFx, smokeCloud, puff } from './fx.js';
import { VEH } from './hitreg.js';
import { aiCfg } from './ai.js';
// a sound from a spot in the world, heard only within `range` metres
function near(name, x, y, z, range, opt = {}) {
  const L = aiCfg.listener; if (!L) return;
  const d = Math.hypot(x - L.x, z - L.z); if (d > range) return;
  sfx(name, { ...opt, vol: Math.pow(1 - d / range, 1.5) * (opt.vol ?? 1), at: { x, y, z }, near: true });
}
import { hitSpheres } from './actors.js';
import { sfx } from './audio.js';

export const nades = [];
export const thooks = { onBlast: null, onThrow: null, onConcuss: null };
const fragGeo = new THREE.SphereGeometry(0.05, 10, 8), smokeGeo = new THREE.CylinderGeometry(0.035, 0.035, 0.13, 10);
const fragMat = new THREE.MeshStandardMaterial({ color: 0x3e4a2e, roughness: 0.7 }), smokeMat = new THREE.MeshStandardMaterial({ color: 0x8a8a80, roughness: 0.7 });

export function throwNade(owner, kind, o, dir, power = 1) {
  thooks.onThrow?.(owner, { k: kind, o, dir, power });
  const m = new THREE.Mesh(kind === 'frag' ? fragGeo : smokeGeo, kind === 'frag' ? fragMat : smokeMat);
  m.castShadow = true; m.position.copy(o); scene.add(m);
  const sp = 17 * power;
  nades.push({ owner, kind, m, x: o.x, y: o.y, z: o.z, vx: dir.x * sp, vy: dir.y * sp + 3.2, vz: dir.z * sp, fuse: kind === 'frag' ? 3.6 : 1.8, rest: 0 });
  if (owner?.isPlayer) sfx('throw'); else near('throw', o.x, o.y, o.z, 15);
}
// where will a throw land? (used by the AI to pick a throw strength)
export function throwPower(from, to) {
  const d = Math.hypot(to.x - from.x, to.z - from.z);
  return Math.max(0.3, Math.min(1.3, Math.sqrt(d * 9.81 / 2) / 17 * 0.92));
}

const _c = new THREE.Vector3();
// is this spot inside a building? (a roof overhead and walls on at least two sides)
function indoors(x, y, z) {
  const roof = segment(x, y + 0.3, z, x, y + 8, z); if (!roof || !roof.obj) return null;
  let w = 0; for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2; if (segment(x, y + 1, z, x + Math.cos(a) * 9, y + 1, z + Math.sin(a) * 9)) w++; }
  return w >= 2 ? roof.obj : null;
}
// an artillery shell landing (Operations)
export function shellBlast(x, y, z, owner) { blast({ x, y, z, r: 20, dmg: 380, kind: 'rocket', owner, wname: 'Artillery', hitMat: 'ground' }); }
// a demolition charge going off (Operations)
export function bigBlast(x, y, z, owner) { blast({ x, y, z, r: 16, dmg: 420, kind: 'rocket', owner, wname: 'Demolition charge', hitMat: 'concrete' }); }
// an ammo truck going up: the rockets, shells and rounds aboard all at once (load: 0..1 of a full truck), then cooking off
export function truckBlast(x, y, z, load, owner) { blast({ x, y, z, r: 10 + 14 * load, dmg: 320 + 380 * load, kind: 'rocket', owner, wname: 'Ammo truck explosion', hitMat: 'vehicle' }); }
export function cookBlast(x, y, z, owner) { blast({ x, y, z, r: 7, dmg: 160, kind: 'rocket', owner, wname: 'Ammo truck explosion', hitMat: 'vehicle' }); }
// any warhead (jets: bombs, missiles, 25 mm HE rounds)
export function warheadBlast(x, y, z, wh, owner, wname, hitMat) { blast({ x, y, z, wh, owner, wname, hitMat }); }
function blast(n) {
  const x = n.x, y = n.y, z = n.z, W = n.wh;
  // the warhead decides the danger zones: deadly inside `lethal`, wounding out to R
  let R = W ? W.r : n.r || 10, L = W ? W.lethal : 0; const D = W ? W.dmg : n.dmg || 175, kind = W ? W.kind : n.kind || 'frag';
  // what it hit: soft ground soaks up blast and fragments; concrete, rock and steel throw spall further
  const soft = n.hitMat && ['grass', 'dirt', 'sand', 'water', 'ground', 'hay'].includes(n.hitMat), hard = n.hitMat && ['concrete', 'rock', 'steel', 'vehicle'].includes(n.hitMat);
  if (soft) { R *= 0.75; L *= 0.8; } else if (hard) { R *= 1.25; }
  // a thermobaric round in a room fills the whole room
  const handFrag = !W && (n.kind || 'frag') === 'frag';
  const room = kind === 'tbx' || handFrag ? indoors(x, y, z) : null;
  const big = W ? W.big : n.kind === 'rocket' ? 2.4 : n.kind === 'gl' ? 1.25 : 1;
  // a hand grenade is a sharp flash and grey-black smoke; the fragments do the work
  if (big > 0) { explosionFx(x, y, z, big, handFrag ? 'frag' : ''); sfx('boom', { x, y, z, big, kind: kind === 'tbx' ? 'vehicle' : n.kind || 'frag' }); }
  if (kind === 'tbx') { for (let k = 0; k < 3; k++) explosionFx(x + (Math.random() - .5) * 6, y + 1 + Math.random() * 2, z + (Math.random() - .5) * 6, 1.6); }
  VEH.blast?.(x, y, z, R, D, n.owner, n.kind || 'frag', n.hitVeh || null, W);
  // buildings: walls and floors break (the host decides; joiners get the result)
  if (!NETF.client) { crushBy = { owner: n.owner, wname: n.wname }; structBlast(x, y, z, R, D, kind, handFrag, n.wname); }
  blastBodies(x, y, z, Math.min(R, 14), D, L || 4);
  if (handFrag) { fragGrenade(n, x, y, z, room); thooks.onBlast?.(x, y, z, 8, n.owner); return; }
  for (const a of actors) {
    if (!a.alive) continue;
    const c = chestPos(a, _c), d = c.distanceTo(new THREE.Vector3(x, y, z));
    if (a.isPlayer) thooks.onConcuss?.(Math.max(0, 1 - d / (R * 1.3)) * (segment(x, y + 0.3, z, c.x, c.y, c.z) ? 0.5 : 1), x, z);
    if (d < R + 12) a.supp = Math.min(1, a.supp + (1 - d / (R + 12)) * 0.9);
    const sameRoom = room && d < 16 && indoors(a.p.x, a.p.y, a.p.z) === room;
    if (d > R && !sameRoom) continue;
    const blocked = !sameRoom && !!segment(x, y + 0.3, z, c.x, c.y, c.z);
    // fragments are stopped by cover almost completely; a pressure wave wraps round it a little
    const cover = blocked ? (kind === 'frag' ? 0.12 : kind === 'tbx' ? 0.35 : 0.2) : 1;
    let dmg = sameRoom ? D : W ? (d <= L ? D : D * 0.45 * Math.pow(Math.max(0, 1 - (d - L) / (R - L)), 1.3)) * cover : D * Math.pow(Math.max(0, 1 - d / R), 1.5) * cover;
    if (n.owner && n.owner.team === a.team && a !== n.owner) dmg = 0; // no friendly fire in TDM
    if (dmg < 2) continue;
    const dl = Math.max(0.1, d);
    damage(a, { zone: Math.random() < 0.5 ? 'chest' : 'leg', dmg, explosive: true, attacker: n.owner, weapon: n.wname || 'Frag grenade', dist: d, dir: { x: (c.x - x) / dl, y: 0.3, z: (c.z - z) / dl }, x: c.x, y: c.y, z: c.z });
  }
  thooks.onBlast?.(x, y, z, R, n.owner);
}

// people under a falling building: a piece landing on them hurts, a storey landing on them kills
let crushBy = null;
SH.onCrush = (b, fell) => {
  if (NETF.client) return;
  for (const a of actors) {
    if (!a.alive || a.jet || a.p.x < b.x0 - 1 || a.p.x > b.x1 + 1 || a.p.z < b.z0 - 1 || a.p.z > b.z1 + 1) continue;
    let w = 0; for (const c of fell) if (c.y0 > a.p.y + 0.3 && a.p.x > c.x0 - 0.5 && a.p.x < c.x1 + 0.5 && a.p.z > c.z0 - 0.5 && a.p.z < c.z1 + 0.5) w += (c.x1 - c.x0) * (c.y1 - c.y0) * (c.z1 - c.z0);
    if (w < 0.05) continue;
    damage(a, { zone: 'chest', dmg: Math.min(400, 40 + w * 160), explosive: true, attacker: crushBy?.owner || null, weapon: 'Falling building', dist: 0, dir: { x: 0, y: -1, z: 0 }, x: a.p.x, y: a.p.y + 1.2, z: a.p.z });
  }
};
// A fragmentation grenade (M67 / F1 class): deadly within ~5 m, casualties to ~15 m, stray pieces further.
// Each person is hit by a random number of fragments: many up close, gaps opening up with distance.
// Lying flat shrinks what they can hit; solid cover between stops them; a closed room bounces them around.
const ZONES = [['leg', 0.3], ['chest', 0.32], ['arm', 0.15], ['belly', 0.13], ['head', 0.1]];
const zonePick = () => { let r = Math.random(); for (const [z, p] of ZONES) if ((r -= p) <= 0) return z; return 'chest'; };
function poisson(l) { if (l <= 0) return 0; if (l > 30) return Math.round(l); const L = Math.exp(-l); let k = 0, p = 1; do { k++; p *= Math.random(); } while (p > L); return k - 1; }
function fragGrenade(n, x, y, z, room) {
  const P = new THREE.Vector3(x, y, z);
  for (const a of actors) {
    if (!a.alive) continue;
    const c = chestPos(a, _c), d = c.distanceTo(P);
    if (a.isPlayer) thooks.onConcuss?.(Math.max(0, 1 - d / 14) * (segment(x, y + 0.3, z, c.x, c.y, c.z) ? 0.45 : 1), x, z);
    if (d < 30) a.supp = Math.min(1, a.supp + (1 - d / 30) * 0.9);
    if (d > 100) continue;
    if (n.owner && n.owner.team === a.team && a !== n.owner) continue; // no friendly fire
    const blocked = !!segment(x, y + 0.3, z, c.x, c.y, c.z);
    const sameRoom = room && d < 12 && indoors(a.p.x, a.p.y, a.p.z) === room;
    const lying = a.p.stance === 'prone' || a.downed > 0, sil = lying ? 0.3 : a.p.h < 1.5 ? 0.65 : 1;
    // expected fragment hits on someone standing: ~8 at 4 m, ~4 at 6 m, ~1.4 at 10 m, ~0.6 at 15 m
    let lam = (d <= 15 ? 140 / (d * d + 2) : 0.62 * Math.exp(-(d - 15) / 3) + 0.04 * (1 - (d - 15) / 85)) * sil; // past 15 m: the odd heavy piece (fuse, casing) still flies a long way
    if (blocked) lam *= sameRoom ? 0.4 : 0.04; else if (sameRoom) lam *= 1.6;
    const dl = Math.max(0.1, d), dir = { x: (c.x - x) / dl, y: 0.15, z: (c.z - z) / dl };
    // the blast itself only matters right on top of it
    if (d < 2.5 && !blocked) damage(a, { zone: 'chest', dmg: 130 * (1 - d / 2.5), explosive: true, attacker: n.owner, weapon: 'Frag grenade', dist: d, dir, x: c.x, y: c.y, z: c.z });
    const hits = Math.min(14, poisson(lam));
    for (let k = 0; k < hits && a.alive; k++) {
      const zone = lying && Math.random() < 0.5 ? 'head' : zonePick();
      damage(a, { zone, dmg: 20 + Math.random() * 22, cal: { armor: 0.7 }, frag: true, attacker: n.owner, weapon: 'Frag grenade', dist: d, dir, x: c.x + (Math.random() - .5) * 0.4, y: c.y + (Math.random() - .5) * 0.6, z: c.z + (Math.random() - .5) * 0.4 });
    }
  }
}

// rockets and 40 mm grenades: fly until they hit something, then explode
const flameGeo = new THREE.SphereGeometry(0.07, 6, 4);
const rocketGeo = new THREE.CylinderGeometry(0.04, 0.04, 0.5, 8).rotateX(Math.PI / 2), glGeo = new THREE.SphereGeometry(0.03, 8, 6);
const rocketMat = new THREE.MeshStandardMaterial({ color: 0x4d5236, roughness: 0.6 }), flameMat = new THREE.MeshBasicMaterial({ color: 0xffc060 });
const sph = [];
export function fireRocket(owner, o, dir, w) {
  thooks.onThrow?.(owner, { k: 'rk', o, dir, slot: owner ? owner.weps.indexOf(w) : -1 });
  const rk = w.cal.rocket, m = new THREE.Mesh(rk ? rocketGeo : glGeo, rk ? rocketMat : fragMat);
  if (rk) { const f = new THREE.Mesh(flameGeo, flameMat); f.position.z = 0.3; m.add(f); }
  m.position.copy(o); scene.add(m);
  nades.push({ owner, kind: rk ? 'rocket' : 'gl', m, x: o.x, y: o.y, z: o.z, vx: dir.x * w.v0, vy: dir.y * w.v0, vz: dir.z * w.v0, t: 0, r: w.blast.r, dmg: w.blast.dmg, wh: w.blast.kind ? w.blast : null, wname: w.name, ox: o.x, oz: o.z });
  if (rk) for (let k = 0; k < 6; k++) puff(o.x - dir.x * (1 + k * 0.6), o.y - dir.y, o.z - dir.z * (1 + k * 0.6), 0xd8d4cc, 0.8 + k * 0.2, 1.6, -dir.x * 4, 0.4, -dir.z * 4, false, 2);
}
function flyProjectile(n, dt) {
  n.t += dt;
  const sub = 4, s = dt / sub;
  for (let k = 0; k < sub; k++) {
    const ax = n.x, ay = n.y, az = n.z;
    if (n.kind === 'rocket') { const sp = Math.hypot(n.vx, n.vy, n.vz), acc = n.t < 1.2 ? 60 : 0; n.vx += n.vx / sp * acc * s; n.vy += n.vy / sp * acc * s - 2.5 * s; n.vz += n.vz / sp * acc * s; }
    else n.vy -= 9.81 * s;
    n.x += n.vx * s; n.y += n.vy * s; n.z += n.vz * s;
    let hit = segment(ax, ay, az, n.x, n.y, n.z);
    // direct hits on soldiers
    for (const a of actors) {
      if (!a.alive || a === n.owner) continue;
      if (Math.hypot(a.p.x - n.x, a.p.z - n.z) > 3) continue;
      for (const q of hitSpheres(a, sph)) if (Math.hypot(q[0] - n.x, q[1] - n.y, q[2] - n.z) < q[3] + 0.15) { hit = { x: n.x, y: n.y, z: n.z, obj: a }; break; }
      if (hit && hit.obj === a) break;
    }
    if (hit) n.hitMat = hit.obj ? (hit.obj.p ? 'flesh' : hit.mat) : surfaceAt(n.x, n.z);
    // vehicles: a direct hit does far more than the blast alone
    const vh = VEH.ray?.(ax, ay, az, n.x, n.y, n.z, n.owner);
    if (vh && (!hit || Math.hypot(vh.x - ax, vh.y - ay, vh.z - az) < Math.hypot(hit.x - ax, hit.y - ay, hit.z - az))) { hit = { x: vh.x, y: vh.y, z: vh.z }; n.hitVeh = vh.v; n.hitMat = 'vehicle'; }
    if (hit || n.t > 8) {
      // the fuse only arms after some flight (RPG ~10 m, 40 mm ~12 m); a dud still hits hard
      const armed = Math.hypot(n.x - n.ox, n.z - n.oz) > (n.wh?.arm || (n.kind === 'gl' ? 12 : 10));
      if (hit) { n.x = hit.x - n.vx * 0.002; n.y = hit.y - n.vy * 0.002; n.z = hit.z - n.vz * 0.002; }
      if (armed) blast(n);
      else {
        near('clink', n.x, n.y, n.z, 25);
        if (hit?.obj?.p) damage(hit.obj, { zone: 'chest', dmg: n.kind === 'rocket' ? 170 : 60, attacker: n.owner, weapon: n.wname, dist: 5, dir: { x: n.vx / 100, y: 0, z: n.vz / 100 }, x: n.x, y: n.y, z: n.z });
        if (n.hitVeh) VEH.hit?.(n.hitVeh, { dmg: 240, pen: 1 }, n.owner);
      }
      return true;
    }
  }
  n.m.position.set(n.x, n.y, n.z); n.m.lookAt(n.x + n.vx, n.y + n.vy, n.z + n.vz);
  if (n.kind === 'rocket') puff(n.x - n.vx * 0.01, n.y, n.z - n.vz * 0.01, 0xd8d4cc, 0.5, 1.4, 0, 0.3, 0, false, 2.5);
  return false;
}

export function updateNades(dt) {
  for (let i = nades.length - 1; i >= 0; i--) {
    const n = nades[i];
    if (n.kind === 'rocket' || n.kind === 'gl') { if (flyProjectile(n, dt)) { scene.remove(n.m); nades.splice(i, 1); } continue; }
    n.fuse -= dt;
    if (n.rest < 1) {
      const sub = 3, s = dt / sub;
      for (let k = 0; k < sub; k++) {
        const ax = n.x, ay = n.y, az = n.z;
        n.vy -= 9.81 * s; n.x += n.vx * s; n.y += n.vy * s; n.z += n.vz * s;
        const h = segment(ax, ay, az, n.x, n.y, n.z);
        if (h) {
          n.x = h.x + h.nx * 0.06; n.y = h.y + h.ny * 0.06; n.z = h.z + h.nz * 0.06;
          let nx = h.nx, ny = h.ny, nz = h.nz;
          if (!h.obj) { const t = normalAt(n.x, n.z); nx = t.x; ny = t.y; nz = t.z; }
          const vn = n.vx * nx + n.vy * ny + n.vz * nz;
          n.vx = (n.vx - 1.6 * vn * nx) * 0.55; n.vy = (n.vy - 1.6 * vn * ny) * 0.45; n.vz = (n.vz - 1.6 * vn * nz) * 0.55;
          if (Math.hypot(n.vx, n.vy, n.vz) > 2) near('clink', n.x, n.y, n.z, 20);
        }
        const g = heightAt(n.x, n.z); if (n.y < g + 0.05) { n.y = g + 0.05; if (n.vy < 0) n.vy *= -0.3; n.vx *= 0.8; n.vz *= 0.8; }
      }
      if (Math.hypot(n.vx, n.vy, n.vz) < 0.4) n.rest += dt * 4;
      n.m.position.set(n.x, n.y, n.z); n.m.rotation.x += dt * 8; n.m.rotation.z += dt * 5;
    }
    if (n.fuse <= 0) {
      scene.remove(n.m);
      if (n.kind === 'frag') blast(n); else { smokeCloud(n.x, n.y, n.z); near('smokepop', n.x, n.y, n.z, 22); }
      nades.splice(i, 1);
    }
  }
}

// ---------------- aiming a rocket or a 40 mm grenade: fly it in your head, fix the angle, lead a moving target
function simFlight(y0, pitch, v0, rocket, hd) {
  let x = 0, y = y0, vx = Math.cos(pitch) * v0, vy = Math.sin(pitch) * v0, t = 0; const s = 1 / 120;
  while (x < hd && t < 7) {
    if (rocket) { const sp = Math.hypot(vx, vy), acc = t < 1.2 ? 60 : 0; vx += vx / sp * acc * s; vy += vy / sp * acc * s - 2.5 * s; }
    else vy -= 9.81 * s;
    x += vx * s; y += vy * s; t += s;
  }
  return x >= hd ? { y, t } : null;
}
export function projAim(o, tp, w, tvx = 0, tvz = 0) {
  const rocket = !!w.cal.rocket;
  let tx = tp.x, tz = tp.z, pitch = Math.atan2(tp.y - o.y, Math.hypot(tx - o.x, tz - o.z));
  for (let it = 0; it < 6; it++) {
    const hd = Math.hypot(tx - o.x, tz - o.z);
    const r = simFlight(o.y, pitch, w.v0, rocket, hd);
    if (!r) { pitch = Math.min(0.78, pitch + 0.15); continue; }
    pitch += Math.atan2(tp.y - r.y, hd) * 0.95;
    tx = tp.x + tvx * r.t; tz = tp.z + tvz * r.t;
  }
  const dx = tx - o.x, dz = tz - o.z, l = Math.hypot(dx, dz) || 1;
  return new THREE.Vector3(dx / l * Math.cos(pitch), Math.sin(pitch), dz / l * Math.cos(pitch));
}
