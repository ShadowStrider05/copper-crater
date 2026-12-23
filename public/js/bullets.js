// Every bullet in flight, from any shooter: drop, drag, penetration, hits on soldiers, near-miss suppression.
import * as THREE from 'three';
import { stepBullet, dmgAt } from './data.js';
import { segment } from './collide.js';
import { surfaceAt } from './terrain.js';
import { scene, hitTarget } from './world.js';
import { actors, hitSpheres, damage, NETF } from './actors.js';
import { structHit } from './structs.js';
import { puff, hole } from './fx.js';
import { sfx } from './audio.js';
import { VEH } from './hitreg.js';

export const bullets = [];
export const bhooks = { onShot: null, onHit: null, onTarget: null, onImpact: null, onFire: null };
const tracerGeo = new THREE.BoxGeometry(0.03, 0.03, 1); tracerGeo.translate(0, 0, 0.5);
const tracerMats = new Map();
const tracerMat = c => { let m = tracerMats.get(c); if (!m) tracerMats.set(c, m = new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, fog: false })); return m; };
const SURF = { grass: 0x8a7a56, dirt: 0x8a6a48, gravel: 0xb0a690, rock: 0x9a9284, water: 0xdfe8ec, ground: 0x8a7a56 };
const PEN = { wood: 1, hay: 0.5, fence: 1, concrete: 3, sand: 7, steel: 99, rock: 99 }; // how hard each material is to punch through (thickness x this vs the round's pen)
let tcount = 0;

// shooter: actor or null; w: weapon stats from data.build
export function fireBullet(shooter, o, dir, w, opts = {}) {
  bhooks.onFire?.(shooter, o, dir, w, opts);
  const n = w.cal.pellets || 1;
  for (let i = 0; i < n; i++) {
    let dx = dir.x, dy = dir.y, dz = dir.z;
    if (n > 1) { const s = w.cal.spread; dx += (Math.random() - .5) * s * 2; dy += (Math.random() - .5) * s * 2; dz += (Math.random() - .5) * s * 2; const l = Math.hypot(dx, dy, dz); dx /= l; dy /= l; dz /= l; }
    const b = { x: o.x, y: o.y, z: o.z, vx: dx * w.v0, vy: dy * w.v0, vz: dz * w.v0, ox: o.x, oy: o.y, oz: o.z, t: 0, w, shooter, pens: 0, tracer: null, cracked: new Set(), dmgMul: 1, he: !!opts.he };
    if (i === 0 && (opts.tracer ?? (++tcount % 3 === 0))) { b.tracer = new THREE.Mesh(tracerGeo, tracerMat(w.cal.tracer)); scene.add(b.tracer); }
    bullets.push(b);
  }
  bhooks.onShot?.(shooter, o, w);
}

const sph = [];
function actorHit(b, ax, ay, az, bx, by, bz) {
  const dx = bx - ax, dy = by - ay, dz = bz - az, L2 = dx * dx + dy * dy + dz * dz;
  let best = null;
  for (const a of actors) {
    if (!a.alive || a === b.shooter || a.jet) continue;
    const p = a.p, cx = p.x, cy = p.y + 0.8, cz = p.z;
    let t = ((cx - ax) * dx + (cy - ay) * dy + (cz - az) * dz) / L2; t = Math.max(0, Math.min(1, t));
    const qx = ax + dx * t - cx, qy = ay + dy * t - cy, qz = az + dz * t - cz, d2 = qx * qx + qy * qy + qz * qz;
    const friendly = b.shooter && b.shooter.team === a.team;
    // you hear a round go past (friendly ones too) at the moment it passes your head, as loud and sharp as it was close
    if (a.isPlayer && !b.heard) {
      const ey = p.y + (p.eye || 1.6), hu = ((cx - ax) * dx + (ey - ay) * dy + (cz - az) * dz) / L2;
      if (hu >= 0 && hu <= 1) {
        const hx = ax + dx * hu - cx, hy = ay + dy * hu - ey, hz = az + dz * hu - cz, m2 = hx * hx + hy * hy + hz * hz;
        const v = Math.hypot(b.vx, b.vy, b.vz), q = b.w.cal;
        if (m2 < 144 && (v > 340 || m2 < 64)) {
          b.heard = true;
          sfx('crack', { miss: Math.max(0.15, Math.sqrt(m2)), sub: v < 340, heavy: Math.min(1, Math.max(0, (q.dmg - 30) / 180)), at: { x: ax + dx * hu, y: ay + dy * hu, z: az + dz * hu }, near: true });
        }
      }
    }
    if (d2 > 9) continue;
    // near miss: suppression
    if (!friendly && d2 < 6.25 && !b.cracked.has(a)) {
      b.cracked.add(a); a.supp = Math.min(1, a.supp + (1 - Math.sqrt(d2) / 2.5) * 0.22 * (b.w.cal.loud || 1));
      if (a.ai) a.ai.nearMiss(b);
    }
    if (friendly) continue;
    for (const s of hitSpheres(a, sph)) {
      const fx = ax - s[0], fy = ay - s[1], fz = az - s[2];
      const B = fx * dx + fy * dy + fz * dz, C = fx * fx + fy * fy + fz * fz - s[3] * s[3], D = B * B - L2 * C;
      if (D < 0) continue;
      const tt = (-B - Math.sqrt(D)) / L2;
      if (tt >= 0 && tt <= 1 && (!best || tt < best.t)) best = { t: tt, a, zone: s[4] };
    }
  }
  return best;
}

export function updateBullets(dt, camPos) {
  const sub = 4, sdt = dt / sub;
  for (let i = bullets.length - 1; i >= 0; i--) {
    const b = bullets[i]; let dead = false;
    for (let s = 0; s < sub && !dead; s++) {
      const ax = b.x, ay = b.y, az = b.z;
      stepBullet(b, sdt, b.w.drag); b.t += sdt;
      const h = segment(ax, ay, az, b.x, b.y, b.z);
      const ah = actorHit(b, ax, ay, az, b.x, b.y, b.z);
      // vehicles: the steel body stops small arms; the rounds still wear it down
      const vh = VEH.ray?.(ax, ay, az, b.x, b.y, b.z, b.shooter);
      if (vh && (!h || vh.t < h.t) && (!ah || vh.t < ah.t)) {
        VEH.hit?.(vh.v, b.w.cal, b.shooter);
        impact(b, { x: vh.x, y: vh.y, z: vh.z, nx: vh.nx, ny: vh.ny, nz: vh.nz, obj: { veh: true }, mat: 'steel' }, camPos, false);
        if (b.he) bhooks.onHE?.(b, vh.x, vh.y, vh.z);
        dead = true; continue;
      }
      if (ah && (!h || ah.t < h.t)) {
        const x = ax + (b.x - ax) * ah.t, y = ay + (b.y - ay) * ah.t, z = az + (b.z - az) * ah.t;
        const sp = Math.hypot(b.vx, b.vy, b.vz), dist = Math.hypot(x - b.ox, z - b.oz);
        const dmg = dmgAt(b.w, dist) * b.dmgMul * Math.min(1.1, sp / b.w.v0 + 0.25);
        const wasAlive = ah.a.alive, wasDown = ah.a.downed > 0;
        damage(ah.a, { zone: ah.zone, dmg, cal: b.w.cal, attacker: b.shooter, dir: { x: b.vx / sp, y: b.vy / sp, z: b.vz / sp }, weapon: b.w.name, dist, x, y, z });
        bhooks.onHit?.(b.shooter, ah.a, ah.zone, wasAlive && !ah.a.alive, wasDown);
        if (b.he) bhooks.onHE?.(b, x, y, z);
        { const vd = Math.hypot(camPos.x - x, camPos.y - y, camPos.z - z); if (vd < 80 && !ah.a.isPlayer) sfx('flesh', { dist: vd, delay: vd / 343, at: { x, y, z }, cheap: true }); }
        dead = true; continue;
      }
      if (h) {
        const len = Math.hypot(b.x - ax, b.y - ay, b.z - az);
        const thick = h.exit !== undefined ? (h.exit - h.t) * len : 99;
        const res = PEN[h.mat] ?? 99;
        if (h.obj && !h.obj.target && thick * res < b.w.pen * b.dmgMul && b.pens < 2) {
          // punch through: entry and exit holes, lose energy
          impact(b, h, camPos, true);
          const k = h.exit + 0.02 / len;
          b.x = ax + (b.x - ax) * k; b.y = ay + (b.y - ay) * k; b.z = az + (b.z - az) * k;
          const keep = 1 - (thick * res) / (b.w.pen * b.dmgMul) * 0.7;
          b.vx *= keep; b.vy *= keep; b.vz *= keep; b.dmgMul *= keep; b.pens++;
          hole(b.x, b.y, b.z, -h.nx, -h.ny, -h.nz);
          continue;
        }
        impact(b, h, camPos, false); dead = true;
        if (b.he) bhooks.onHE?.(b, h.x, h.y, h.z);
      } else if (b.t > 4 || b.y < -50) dead = true;
    }
    if (b.tracer) {
      const sp = Math.hypot(b.vx, b.vy, b.vz) || 1, len = Math.min(10, Math.hypot(b.x - b.ox, b.y - b.oy, b.z - b.oz) * 0.6);
      b.tracer.position.set(b.x - b.vx / sp * len, b.y - b.vy / sp * len, b.z - b.vz / sp * len);
      b.tracer.lookAt(b.x, b.y, b.z); b.tracer.scale.set(1, 1, Math.max(0.01, len));
      if (dead) scene.remove(b.tracer);
    }
    if (dead) bullets.splice(i, 1);
  }
}

const _v = new THREE.Vector3();
function impact(b, h, camPos, through) {
  const viewD = camPos.distanceTo(_v.set(h.x, h.y, h.z)), big = Math.max(0.3, viewD * 0.006);
  const mat = h.obj ? h.mat : surfaceAt(h.x, h.z);
  const dist = Math.hypot(h.x - b.ox, h.z - b.oz), speed = Math.hypot(b.vx, b.vy, b.vz);
  if (h.obj && h.obj.ops) bhooks.onObjHit?.(h.obj.ops, b);
  if (h.obj && h.obj.target) {
    const t = h.obj.target; hitTarget(t, 1);
    for (let k = 0; k < 6; k++) puff(h.x - 0.05, h.y, h.z, 0xffc070, 0.08 + Math.random() * 0.1 + viewD * 0.0015, 0.18, -1.5 - Math.random() * 3, Math.random() * 2, (Math.random() - 0.5) * 3, true);
    puff(h.x - 0.1, h.y, h.z, 0xcfcac0, big * 0.8, 0.9, -0.3, 0.4, 0);
    sfx('ding', { delay: viewD / 343, dist: viewD });
    bhooks.onTarget?.(b.shooter, { kind: 'target', dist, time: b.t, speed, d: t.d });
    return;
  }
  if (mat === 'water') for (let k = 0; k < 3; k++) puff(h.x, h.y + 0.2, h.z, 0xe8f0f2, big * (0.6 + k * 0.3), 0.8, 0, 2 + k, 0);
  else if (mat === 'steel') for (let k = 0; k < 4; k++) puff(h.x + h.nx * 0.05, h.y, h.z + h.nz * 0.05, 0xffc070, 0.08, 0.15, h.nx * 3 + (Math.random() - .5) * 2, Math.random() * 2, h.nz * 3 + (Math.random() - .5) * 2, true);
  else {
    const c = h.obj ? (mat === 'wood' || mat === 'hay' ? 0x9a7a52 : mat === 'sand' ? 0xc4b080 : 0xb8b2a6) : SURF[mat] || 0x8a7a56;
    puff(h.x, h.y + 0.05, h.z, c, big, 1.3, h.nx * 0.6, 0.7, h.nz * 0.6);
    if (!through) puff(h.x, h.y + 0.1, h.z, c, big * 0.6, 0.7, h.nx * 1.4, 1.6, h.nz * 1.4);
  }
  if (h.obj && !h.obj.veh && mat !== 'water') hole(h.x, h.y, h.z, h.nx, h.ny, h.nz);
  // heavy rounds chew through walls: .50 cal breaks plaster in a few hits and wood in one (the host decides)
  if (h.obj?.bld && b.w.cal.heavy && !NETF.client) structHit(h.obj, h.x - h.nx * 0.05, h.y - h.ny * 0.05, h.z - h.nz * 0.05, b.w.cal.dmg * (b.w.cal.pen >= 1 ? 0.35 : 0.12) * b.dmgMul);
  if (viewD < 120) sfx('impact', { mat, dist: viewD, delay: viewD / 343, at: { x: h.x, y: h.y, z: h.z }, cheap: true });
  if (!through) bhooks.onImpact?.(b.shooter, { kind: 'miss', dist, time: b.t, speed, x: h.x, y: h.y, z: h.z });
}
