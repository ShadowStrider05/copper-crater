// Ragdolls: when a soldier dies, the body goes limp and is thrown by whatever killed them. Fifteen points (pelvis, neck,
// head, hips, knees, feet, shoulders, elbows, hands) joined by sticks, pulled down by gravity and stopped by the ground.
// The body's segments are then turned to follow the points. A bullet shoves the part it hit; a blast throws the lot.
import * as THREE from 'three';
import { heightAt } from './terrain.js';

const PELVIS = 0, NECK = 1, HEAD = 2, HIPL = 3, KNEEL = 4, FOOTL = 5, HIPR = 6, KNEER = 7, FOOTR = 8, SHL = 9, ELL = 10, HANDL = 11, SHR = 12, ELR = 13, HANDR = 14;
const N = 15;
// rigid trunk (cross-braced), head on the neck, then the limbs
const STICKS = [
  [PELVIS, NECK], [PELVIS, SHL], [PELVIS, SHR], [NECK, SHL], [NECK, SHR], [SHL, SHR], [HIPL, HIPR], [HIPL, PELVIS], [HIPR, PELVIS],
  [HIPL, NECK], [HIPR, NECK], [HIPL, SHL], [HIPR, SHR], [HIPL, SHR], [HIPR, SHL],
  [NECK, HEAD], [HEAD, SHL, 0.6], [HEAD, SHR, 0.6],
  [HIPL, KNEEL], [KNEEL, FOOTL], [HIPR, KNEER], [KNEER, FOOTR], [SHL, ELL], [ELL, HANDL], [SHR, ELR], [ELR, HANDR],
];
// joints can't fold flat back on themselves
const MINS = [[HIPL, FOOTL, 0.55], [HIPR, FOOTR, 0.55], [SHL, HANDL, 0.3], [SHR, HANDR, 0.3], [FOOTL, PELVIS, 0.4], [FOOTR, PELVIS, 0.4]];
const R = [0.12, 0.1, 0.12, 0.08, 0.07, 0.06, 0.08, 0.07, 0.06, 0.07, 0.05, 0.05, 0.07, 0.05, 0.05];
const v = () => new THREE.Vector3();

function points(b) {
  b.root.updateMatrixWorld(true);
  const w = o => o.getWorldPosition(v()), at = (o, x, y, z) => o.localToWorld(v().set(x, y, z));
  const [L, Rl] = b.legs, [AL, AR] = b.arms;
  return [w(b.hips), w(b.head), at(b.head, 0, 0.32, 0), w(L.thigh), w(L.knee), at(L.knee, 0, -0.45, 0), w(Rl.thigh), w(Rl.knee), at(Rl.knee, 0, -0.45, 0),
    w(AL.sh), w(AL.el), at(AL.el, 0, -0.32, 0), w(AR.sh), w(AR.el), at(AR.el, 0, -0.32, 0)];
}
// imp: { dir:{x,y,z}, force (m/s), at: point index or -1 for the whole body }
export function startRagdoll(a, imp) {
  const b = a.body, p = points(b);
  const rag = { p, o: p.map(q => q.clone()), len: STICKS.map(([i, j, k]) => [i, j, p[i].distanceTo(p[j]) * (k ? 1 : 1), k || 1]), t: 0, still: 0, asleep: false };
  // the body was already moving
  const vx = (a.p.vx || 0) / 60, vz = (a.p.vz || 0) / 60;
  for (const q of rag.o) { q.x -= vx; q.z -= vz; }
  b.gunMount.visible = false;
  a.rag = rag;
  if (imp) push(a, imp);
  return rag;
}
// a shove: on one part (a bullet) or on everything (a blast), in metres per second
export function push(a, { dir, force, at = -1, lift = 0 }) {
  const r = a.rag; if (!r) return;
  r.asleep = false; r.still = 0;
  const l = Math.hypot(dir.x, dir.y || 0, dir.z) || 1, k = force / 60;
  for (let i = 0; i < N; i++) {
    let f = at < 0 ? 1 : i === at ? 1 : near(at, i) ? 0.45 : 0.12;
    if (at < 0) f *= 0.75 + Math.random() * 0.5;
    r.o[i].x -= dir.x / l * k * f; r.o[i].z -= dir.z / l * k * f; r.o[i].y -= ((dir.y || 0) / l + lift) * k * f;
  }
}
const GROUP = { [HEAD]: [NECK, SHL, SHR], [NECK]: [HEAD, PELVIS, SHL, SHR], [PELVIS]: [NECK, HIPL, HIPR], [KNEEL]: [HIPL, FOOTL], [KNEER]: [HIPR, FOOTR], [ELL]: [SHL, HANDL], [ELR]: [SHR, HANDR] };
const near = (a, i) => (GROUP[a] || []).includes(i);
export const PART = { head: HEAD, chest: NECK, belly: PELVIS, leg: KNEEL, arm: ELL };

const _a = v(), _b = v();
export function stepRagdoll(a, dt) {
  const r = a.rag; if (!r || r.asleep) return;
  r.t += dt;
  const steps = Math.min(3, Math.ceil(dt / (1 / 60)));
  for (let s = 0; s < steps; s++) {
    const h = Math.min(dt / steps, 1 / 40);
    let moved = 0;
    for (let i = 0; i < N; i++) {
      const p = r.p[i], o = r.o[i];
      const vx = (p.x - o.x) * 0.995, vy = (p.y - o.y) * 0.995, vz = (p.z - o.z) * 0.995;
      o.copy(p); p.x += vx; p.y += vy - 9.8 * h * h; p.z += vz;
      moved = Math.max(moved, Math.abs(vx) + Math.abs(vy) + Math.abs(vz));
    }
    for (let it = 0; it < 6; it++) {
      for (const [i, j, L, k] of r.len) {
        const A = r.p[i], B = r.p[j]; _a.subVectors(B, A); const d = _a.length() || 1e-4, diff = (d - L) / d * 0.5 * k;
        A.addScaledVector(_a, diff); B.addScaledVector(_a, -diff);
      }
      for (const [i, j, m] of MINS) {
        const A = r.p[i], B = r.p[j]; _a.subVectors(B, A); const d = _a.length() || 1e-4; if (d >= m) continue;
        const diff = (d - m) / d * 0.5; A.addScaledVector(_a, diff); B.addScaledVector(_a, -diff);
      }
      for (let i = 0; i < N; i++) {
        const p = r.p[i], g = heightAt(p.x, p.z) + R[i];
        if (p.y < g) { p.y = g; const o = r.o[i]; o.x += (p.x - o.x) * 0.7; o.z += (p.z - o.z) * 0.7; if (o.y < p.y) o.y = p.y - (o.y - p.y) * 0.0; }
      }
    }
    r.still = moved < 0.002 ? r.still + h : 0;
  }
  if (r.still > 0.8 || r.t > 10) r.asleep = true;
  pose(a.body, r.p);
}

// turn the body's segments to follow the points
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _pq = new THREE.Quaternion(), X = v(), Y = v(), Z = v();
function frame(down, right, out) {
  Y.copy(down).negate().normalize();
  X.copy(right).addScaledVector(Y, -right.dot(Y)); if (X.lengthSq() < 1e-6) X.set(1, 0, 0).addScaledVector(Y, -Y.x); X.normalize();
  Z.crossVectors(X, Y);
  return out.setFromRotationMatrix(_m.makeBasis(X, Y, Z));
}
function setWorld(o, worldQ, parentWorldQ) { o.quaternion.copy(parentWorldQ).invert().multiply(worldQ); }
const qHips = new THREE.Quaternion(), tmp = v(), right = v(), up = v();
function pose(b, p) {
  b.root.position.set(0, 0, 0); b.root.quaternion.identity(); b.root.scale.set(1, 1, 1);
  // trunk: up along pelvis to neck, right along the hips and shoulders
  right.subVectors(p[HIPR], p[HIPL]).add(tmp.subVectors(p[SHR], p[SHL]));
  up.subVectors(p[NECK], p[PELVIS]);
  frame(up.clone().negate(), right, qHips);
  b.hips.position.copy(p[PELVIS]); b.hips.quaternion.copy(qHips);
  b.torso.quaternion.identity();
  // head
  frame(tmp.subVectors(p[NECK], p[HEAD]), right, _q); setWorld(b.head, _q, qHips);
  // legs and arms: each segment points from its joint to the next
  const limbs = [[b.legs[0].thigh, b.legs[0].knee, HIPL, KNEEL, FOOTL], [b.legs[1].thigh, b.legs[1].knee, HIPR, KNEER, FOOTR],
    [b.arms[0].sh, b.arms[0].el, SHL, ELL, HANDL], [b.arms[1].sh, b.arms[1].el, SHR, ELR, HANDR]];
  for (const [up1, lo, j0, j1, j2] of limbs) {
    frame(tmp.subVectors(p[j1], p[j0]), right, _q); setWorld(up1, _q, qHips); _pq.copy(_q);
    frame(tmp.subVectors(p[j2], p[j1]), right, _q); setWorld(lo, _q, _pq);
  }
}
export const ragPelvis = a => a.rag?.p[PELVIS];
