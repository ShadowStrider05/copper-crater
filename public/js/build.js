// Building in the campaign: sandbag walls, cinder block walls, concrete barriers, HESCO, machine-gun turrets, ammo
// crates and forward spawn tents, paid from your own budget first and then your side's, plus materials. A piece goes
// down as a plan (a see-through outline) and is built by standing at it and holding Use, or by your squad when you
// order them to build. Turrets shoot at OPERA soldiers in sight, ammo crates top up anyone standing at them, and a spawn
// tent is a place to come back after a death. Built things can be blown up (not shot down), and are kept with the war.
// Damaged buildings can be repaired from build mode too.
import * as THREE from 'three';
import { heightAt, WATER } from './terrain.js';
import { addBox, removeBox, isFree, segment } from './collide.js';
import { VEH } from './hitreg.js';
import { BLD, bldFix } from './structs.js';

export const PIECES = {
  sandbag: { name: 'Sandbag wall', w: 3, d: 0.8, h: 1.05, cost: 40, mat: 2, hp: 900, t: 5 },
  sandtall: { name: 'Tall sandbag wall', w: 3, d: 0.9, h: 1.7, cost: 70, mat: 3, hp: 1200, t: 7 },
  block: { name: 'Cinder block wall', w: 4, d: 0.25, h: 2.4, cost: 80, mat: 5, hp: 700, t: 9 },
  barrier: { name: 'Concrete barrier', w: 3, d: 0.6, h: 1.1, cost: 60, mat: 4, hp: 1600, t: 5 },
  hesco: { name: 'HESCO barrier', w: 1.6, d: 1.6, h: 1.6, cost: 90, mat: 4, hp: 2000, t: 7 },
  turret: { name: 'MG turret', w: 1.4, d: 1.4, h: 1.5, cost: 400, mat: 10, hp: 600, t: 12 },
  ammo: { name: 'Ammo crate', w: 1.2, d: 0.8, h: 0.8, cost: 150, mat: 3, hp: 300, t: 4 },
  tent: { name: 'Spawn tent', w: 4, d: 4, h: 2.6, cost: 600, mat: 15, hp: 800, t: 18 },
};
export const PIECE_KEYS = Object.keys(PIECES);
// the money and materials: set by campaign.js (WAR) so this file doesn't need it
export const ECON = { pay: null, can: null, refund: null };
// a player in someone else's campaign: placing and repairing are asked of the host's game (netgame.js sets this)
export const NETB = { req: null };
export const BUILT = []; // { id, k, x, z, yaw, hp, prog (0..1, 1 = built), live: mesh/boxes when near }
let G = null, nid = 1;
const UP = new THREE.Vector3(0, 1, 0);

// ---------------------------------------------------------------- models
function merge(parts) {
  let n = 0; for (const [g] of parts) n += g.attributes.position.count;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3); let o = 0;
  for (const [g, c] of parts) { const k = g.attributes.position.count, C = new THREE.Color(c); pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3); for (let i = 0; i < k; i++) col.set([C.r, C.g, C.b], (o + i) * 3); o += k; g.dispose(); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); return g;
}
const bx = (parts, w, h, d, x, y, z, c, ry = 0) => { const g = new THREE.BoxGeometry(w, h, d); if (ry) g.rotateY(ry); g.translate(x, y, z); parts.push([g.toNonIndexed(), c]); };
const cyl = (parts, r0, r1, h, x, y, z, c, n = 8) => { const g = new THREE.CylinderGeometry(r0, r1, h, n); g.translate(x, y, z); parts.push([g.toNonIndexed(), c]); };
const geos = {};
function geoOf(k) {
  if (geos[k]) return geos[k];
  const P = PIECES[k], p = [];
  const SAND = [0x9c8a62, 0x8f7f58, 0xa6936a];
  if (k === 'sandbag' || k === 'sandtall') {
    const rows = Math.round(P.h / 0.19), per = 5;
    for (let r = 0; r < rows; r++) for (let i = 0; i < per + (r % 2 ? 0 : 1); i++) for (const s of [-1, 1]) {
      const x = -P.w / 2 + (i + (r % 2 ? 0.5 : 0)) * P.w / per + 0.05, w = Math.min(P.w / per - 0.04, P.w / 2 - Math.abs(x) + 0.3);
      if (Math.abs(x) > P.w / 2) continue;
      bx(p, Math.max(0.2, P.w / per - 0.05), 0.18, P.d / 2 - 0.03, Math.max(-P.w / 2 + 0.3, Math.min(P.w / 2 - 0.3, x)), 0.09 + r * 0.19, s * P.d / 4, SAND[(r + i) % 3]); void w;
    }
  } else if (k === 'block') {
    bx(p, P.w, P.h, P.d, 0, P.h / 2, 0, 0x9a9890);
    for (let y = 0.2; y < P.h; y += 0.2) bx(p, P.w + 0.01, 0.012, P.d + 0.01, 0, y, 0, 0x7c7a74);
    bx(p, P.w + 0.04, 0.06, P.d + 0.06, 0, P.h + 0.03, 0, 0x8a887f);
  } else if (k === 'barrier') {
    bx(p, P.w, 0.3, P.d, 0, 0.15, 0, 0xa8a49a); bx(p, P.w, 0.5, P.d * 0.55, 0, 0.55, 0, 0xa8a49a); bx(p, P.w, 0.3, P.d * 0.35, 0, 0.95, 0, 0xa8a49a);
    for (const s of [-1, 1]) bx(p, 0.08, 0.06, P.d * 0.5, s * (P.w / 2 - 0.3), 0.04, 0, 0x6a675f);
  } else if (k === 'hesco') {
    bx(p, P.w, P.h, P.d, 0, P.h / 2, 0, 0x8c8466);
    for (let i = -2; i <= 2; i++) for (const [ax, az] of [[1, 0], [0, 1]]) bx(p, ax ? 0.03 : P.w + 0.02, P.h, az ? 0.03 : P.d + 0.02, ax ? i * P.w / 5 : 0, P.h / 2, az ? i * P.d / 5 : 0, 0x5e5a48);
    bx(p, P.w - 0.1, 0.05, P.d - 0.1, 0, P.h + 0.02, 0, 0x7a6a4e);
  } else if (k === 'turret') {
    for (let a = 0; a < 6.28; a += 0.8) bx(p, 0.6, 0.55, 0.32, Math.cos(a) * 0.62, 0.28, Math.sin(a) * 0.62, SAND[(a * 3 | 0) % 3], -a + Math.PI / 2);
    for (const a of [0, 2.1, 4.2]) bx(p, 0.05, 1.05, 0.05, Math.cos(a) * 0.22, 0.5, Math.sin(a) * 0.22, 0x2a2a2a);
    bx(p, 0.16, 0.18, 0.75, 0, 1.12, -0.05, 0x2b2d2a); bx(p, 0.05, 0.05, 0.65, 0, 1.15, -0.72, 0x1c1c1c); bx(p, 0.4, 0.32, 0.04, 0, 1.25, -0.25, 0x3a3e36); bx(p, 0.14, 0.12, 0.16, 0.12, 1.08, 0.05, 0x4d5236);
  } else if (k === 'ammo') {
    bx(p, P.w, P.h * 0.85, P.d, 0, P.h * 0.425, 0, 0x4d5236); bx(p, P.w + 0.02, P.h * 0.15, P.d + 0.02, 0, P.h * 0.92, 0, 0x5b6040);
    bx(p, 0.3, 0.12, 0.02, 0, P.h * 0.55, P.d / 2 + 0.01, 0xd8c36a); for (const s of [-1, 1]) bx(p, 0.12, 0.05, 0.05, s * P.w * 0.38, P.h * 0.6, P.d / 2 + 0.03, 0x222222);
  } else if (k === 'tent') {
    const g = new THREE.CylinderGeometry(0.05, P.w * 0.72, P.h, 4, 1); g.rotateY(Math.PI / 4); g.translate(0, P.h / 2, 0); p.push([g.toNonIndexed(), 0x5c6044]);
    bx(p, 0.06, 3.4, 0.06, P.w / 2 + 0.4, 1.7, 0, 0x5a5a5a); bx(p, 0.9, 0.55, 0.02, P.w / 2 + 0.85, 3.05, 0, 0x6aa8e8);
    bx(p, 0.9, 1.6, 0.04, 0, 0.8, P.d * 0.36 + 0.02, 0x2a2c22);
  }
  return (geos[k] = merge(p));
}
const solidMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0.05 });
const planMat = new THREE.MeshBasicMaterial({ color: 0x9ccff0, transparent: true, opacity: 0.35, depthWrite: false });
const ghostOk = new THREE.MeshBasicMaterial({ color: 0x7ee07e, transparent: true, opacity: 0.4, depthWrite: false });
const ghostBad = new THREE.MeshBasicMaterial({ color: 0xe05a4a, transparent: true, opacity: 0.4, depthWrite: false });

// ---------------------------------------------------------------- placing things in the world
function corners(k, x, z, yaw, inset = 0) {
  const P = PIECES[k], c = Math.cos(yaw), s = Math.sin(yaw), hw = P.w / 2 - inset, hd = P.d / 2 - inset;
  return [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd], [0, 0]].map(([a, b]) => [x + a * c + b * s, z - a * s + b * c]);
}
// the boxes that make a built piece solid (axis-aligned pieces of it, a little inside its outline)
function boxesOf(o) {
  const P = PIECES[o.k], y = o.y, out = [];
  if (o.k === 'tent' || o.k === 'turret' || o.k === 'ammo') {
    // small or walk-into things: one box round the lower part (the tent's middle stays open to stand in)
    if (o.k === 'tent') return out;
    const r = Math.max(P.w, P.d) / 2 * 0.8; out.push(addBox({ x0: o.x - r, x1: o.x + r, z0: o.z - r, z1: o.z + r, y0: y, y1: y + (o.k === 'turret' ? 0.6 : P.h), mat: 'sand', col: 0x9c8a62, built: o })); return out;
  }
  // a long thin wall turned any way: a row of short boxes along it
  const c = Math.cos(o.yaw), s = Math.sin(o.yaw), n = Math.max(1, Math.round(P.w / Math.max(0.6, P.d))), seg = P.w / n;
  for (let i = 0; i < n; i++) {
    const a = -P.w / 2 + seg * (i + 0.5), cx = o.x + a * c, cz = o.z - a * s;
    const ex = (Math.abs(c) * seg + Math.abs(s) * P.d) / 2, ez = (Math.abs(s) * seg + Math.abs(c) * P.d) / 2;
    out.push(addBox({ x0: cx - ex * 0.92, x1: cx + ex * 0.92, z0: cz - ez * 0.92, z1: cz + ez * 0.92, y0: y - 0.1, y1: y + P.h, mat: o.k === 'block' || o.k === 'barrier' ? 'concrete' : 'sand', col: 0x9c8a62, built: o }));
  }
  return out;
}
function show(o) {
  if (o.mesh) return;
  o.y = heightAt(o.x, o.z);
  o.mesh = new THREE.Mesh(geoOf(o.k), o.prog >= 1 ? solidMat : planMat);
  o.mesh.position.set(o.x, o.y, o.z); o.mesh.rotation.y = o.yaw; o.mesh.castShadow = o.mesh.receiveShadow = o.prog >= 1;
  G.add(o.mesh);
  if (o.prog >= 1) o.boxes = boxesOf(o);
}
function hide(o) {
  if (o.mesh) { G.remove(o.mesh); o.mesh = null; }
  for (const b of o.boxes || []) removeBox(b); o.boxes = null;
}
export function finish(o) { o.prog = 1; o.hp = PIECES[o.k].hp; if (o.mesh) { hide(o); show(o); } }
export function removePiece(o) { hide(o); const i = BUILT.indexOf(o); if (i >= 0) BUILT.splice(i, 1); }

// is this a good place: flat enough, dry, nothing in the way, not on top of another piece
export function canPlace(k, x, z, yaw) {
  const pts = corners(k, x, z, yaw, 0.15), hs = pts.map(([a, b]) => heightAt(a, b)), lo = Math.min(...hs), hi = Math.max(...hs);
  if (lo < WATER + 0.2) return 'Not in water';
  if (hi - lo > Math.max(0.6, PIECES[k].w * 0.18)) return 'Too steep here';
  const P = PIECES[k];
  for (const [a, b] of pts) if (!isFree(a, b, 0.12, heightAt(a, b) + 0.3, heightAt(a, b) + Math.min(1.8, P.h))) return 'Something is in the way';
  for (const o of BUILT) if (Math.hypot(o.x - x, o.z - z) < (Math.max(PIECES[o.k].w, PIECES[o.k].d) + Math.max(P.w, P.d)) * 0.35 && !(o.k === k && Math.abs(Math.sin(o.yaw - yaw)) < 0.1 && Math.hypot(o.x - x, o.z - z) > P.w * 0.9)) return 'Too close to something you built';
  return null;
}
// line a wall up with the end of one already there (same kind, same heading) when it's close
export function snap(k, x, z, yaw) {
  const P = PIECES[k];
  let best = null, bd = 1.6;
  for (const o of BUILT) {
    if (o.k !== k) continue;
    for (const dy of [0, Math.PI / 2, -Math.PI / 2]) {
      const ny = o.yaw + dy, c = Math.cos(o.yaw), s = Math.sin(o.yaw);
      for (const sg of [-1, 1]) {
        // straight on from its end, or turned a corner at its end
        const ex = o.x + sg * (P.w / 2) * c, ez = o.z - sg * (P.w / 2) * s, nc = Math.cos(ny), ns = Math.sin(ny);
        const off = dy ? P.w / 2 - P.d / 2 : P.w / 2;
        const tx = ex + sg * (dy ? -P.d / 2 * c : 0) + (dy ? (dy > 0 ? 1 : -1) * sg * off * nc : sg * off * c), tz = ez - sg * (dy ? -P.d / 2 * s : 0) - (dy ? (dy > 0 ? 1 : -1) * sg * off * ns : sg * off * s);
        const d = Math.hypot(tx - x, tz - z);
        if (d < bd && Math.abs(Math.sin(yaw - ny)) < 0.5) { bd = d; best = { x: tx, z: tz, yaw: ny }; }
      }
    }
  }
  return best || { x, z, yaw };
}
export function placePlan(k, x, z, yaw, owner) {
  const o = { id: nid++, k, x, z, yaw, hp: PIECES[k].hp, prog: 0, owner: owner?.id };
  BUILT.push(o); if (G) show(o);
  return o;
}

// ---------------------------------------------------------------- build mode: the preview and what you're aiming at
export const BM = { on: false, k: 'sandbag', yaw: 0, ghost: null, ok: false, why: '', x: 0, z: 0, repair: null };
const _d = new THREE.Vector3();
export function aimPoint(cam, maxD = 14) {
  cam.getWorldDirection(_d);
  const o = cam.position;
  for (let t = 1; t < maxD; t += 0.25) {
    const x = o.x + _d.x * t, y = o.y + _d.y * t, z = o.z + _d.z * t;
    if (y <= heightAt(x, z) + 0.02) return { x, z };
    if (segment(o.x, o.y, o.z, x, y, z)) return null; // looking at a wall
  }
  const x = o.x + _d.x * maxD, z = o.z + _d.z * maxD; return { x, z };
}
export function buildPreview(cam, pl) {
  if (!BM.on || !G) { if (BM.ghost) BM.ghost.visible = false; return; }
  const k = BM.k;
  if (!BM.ghost || BM.ghost.userData.k !== k) { if (BM.ghost) G.remove(BM.ghost); BM.ghost = new THREE.Mesh(geoOf(k), ghostOk); BM.ghost.userData.k = k; BM.ghost.renderOrder = 5; G.add(BM.ghost); }
  // a damaged building in your sights: offer to repair it instead
  BM.repair = repairTarget(cam);
  const a = aimPoint(cam);
  if (!a || BM.repair) { BM.ghost.visible = false; BM.ok = false; BM.why = BM.repair ? '' : 'Look at the ground'; return; }
  const yaw = Math.atan2(-(a.x - pl.p.x), -(a.z - pl.p.z)) + BM.yaw; // faces you, turned by R / the wheel
  const s = snap(k, a.x, a.z, yaw);
  BM.x = s.x; BM.z = s.z; BM.ry = s.yaw;
  const why = canPlace(k, s.x, s.z, s.yaw) || (ECON.can ? ECON.can(k, pl) : null);
  BM.ok = !why; BM.why = why || '';
  BM.ghost.visible = true; BM.ghost.material = BM.ok ? ghostOk : ghostBad;
  BM.ghost.position.set(s.x, heightAt(s.x, s.z) + 0.02, s.z); BM.ghost.rotation.y = s.yaw;
}
export function buildPlace(pl) {
  if (BM.repair) return doRepair(pl);
  if (!BM.ok) return BM.why || 'Can\'t build here';
  const k = BM.k, own = ECON.pay?.(k, pl) || 0;
  if (NETB.req) NETB.req({ a: 'place', k, x: Math.round(BM.x * 100) / 100, z: Math.round(BM.z * 100) / 100, yaw: Math.round(BM.ry * 1000) / 1000, own });
  else placePlan(k, BM.x, BM.z, BM.ry, pl);
  return `${PIECES[k].name} planned · hold Use at it to build it, or order your squad to build`;
}
export function setBuildMode(on) { BM.on = on; if (!on && BM.ghost) BM.ghost.visible = false; }

// ---------------------------------------------------------------- repairing buildings
function repairTarget(cam) {
  cam.getWorldDirection(_d); const o = cam.position;
  const h = segment(o.x, o.y, o.z, o.x + _d.x * 25, o.y + _d.y * 25, o.z + _d.z * 25); if (!h) return null;
  const box = h.box || h.obj || h; const b = box?.bld || box?.cell?.b;
  if (!b || !b.cells || b.gone) return null;
  const dead = b.cells.filter(c => !c.alive).length; if (!dead) return null;
  return { b, dead, cost: Math.round(20 + dead * 6), mat: Math.ceil(dead / 4) };
}
function doRepair(pl) {
  const r = BM.repair; if (!r) return '';
  const why = ECON.can ? ECON.can({ cost: r.cost, mat: r.mat }, pl) : null; if (why) return why;
  const own = ECON.pay?.({ cost: r.cost, mat: r.mat }, pl) || 0;
  if (NETB.req) NETB.req({ a: 'fix', x: Math.round((r.b.x0 + r.b.x1) * 5) / 10, z: Math.round((r.b.z0 + r.b.z1) * 5) / 10, cost: r.cost, mat: r.mat, own });
  else bldFix(r.b);
  BM.repair = null;
  return `Building repaired ($${r.cost}, ${r.mat} materials)`;
}
export const repairInfo = () => BM.repair;

// ---------------------------------------------------------------- each frame
let fireT = 0;
const TURRET_W = { cal: null };
export function initBuild(group, mg) { G = group; TURRET_W.w = mg; for (const o of BUILT) { o.mesh = null; o.boxes = null; } hook(); }
export function clearBuild() { for (const o of BUILT) hide(o); BUILT.length = 0; if (BM.ghost) { G?.remove(BM.ghost); BM.ghost = null; } BM.on = false; G = null; }
// builders: who stands at a plan with Use held (you) or works on it (squad on the build order)
export function updateBuild(dt, pl, actors, hooks) {
  if (!G) return;
  const hum = hooks.humans || [pl];
  for (const o of BUILT) {
    let d = Infinity; for (const h of hum) d = Math.min(d, Math.hypot(o.x - h.p.x, o.z - h.p.z));
    if (d < 1500) show(o); else if (d > 1900) hide(o);
  }
  if (hooks.view) { if (BM.on && !pl.alive) setBuildMode(false); return; } // (a joining player's game only draws them)
  // building plans up
  for (const o of BUILT) {
    if (o.prog >= 1 || !o.mesh) continue;
    let rate = 0;
    for (const h of hum) if (h.alive && (h === pl ? hooks.useHeld : hooks.useOf?.(h)) && Math.hypot(o.x - h.p.x, o.z - h.p.z) < PIECES[o.k].w / 2 + 2.2) rate += 1;
    for (const a of actors) if (a.alive && a.camp?.squad && a.camp.work === o && Math.hypot(o.x - a.p.x, o.z - a.p.z) < PIECES[o.k].w / 2 + 2.5) rate += 0.8;
    if (rate) { o.prog += rate * dt / PIECES[o.k].t; o.mesh.material.opacity = 0.35; if (o.prog >= 1) { finish(o); hooks.done?.(o); } }
  }
  // turrets: short bursts at OPERA soldiers they can see
  if ((fireT -= dt) <= 0) {
    fireT = 0.12;
    for (const o of BUILT) {
      if (o.k !== 'turret' || o.prog < 1 || !o.mesh) continue;
      const mx = o.x, my = o.y + 1.15, mz = o.z;
      if (!o.tgt || !o.tgt.alive || o.tgt.downed > 0 || (o.look = (o.look || 0) - 1) <= 0) {
        o.look = 8; o.tgt = null; let bd = 140;
        for (const a of actors) { if (!a.alive || a.downed > 0 || a.team !== 'B') continue; const d = Math.hypot(a.p.x - mx, a.p.z - mz); if (d < bd && !segment(mx, my, mz, a.p.x, a.p.y + 1.2, a.p.z)) { bd = d; o.tgt = a; } }
      }
      if (!o.tgt || !hooks.fire) continue;
      const a = o.tgt, dx = a.p.x - mx, dy = a.p.y + 1.1 - my, dz = a.p.z - mz, l = Math.hypot(dx, dy, dz) || 1;
      o.mesh.rotation.y = Math.atan2(-dx, -dz);
      hooks.fire(pl, { x: mx - dx / l * -0.9, y: my, z: mz - dz / l * -0.9 }, { x: dx / l + (Math.random() - .5) * 0.02, y: dy / l + (Math.random() - .5) * 0.02, z: dz / l + (Math.random() - .5) * 0.02 });
    }
  }
  // ammo crates top up whoever stands at them, every few seconds
  for (const o of BUILT) {
    if (o.k !== 'ammo' || o.prog < 1 || !o.mesh) continue;
    o.cool = (o.cool || 0) - dt; if (o.cool > 0) continue;
    for (const a of actors) {
      if (!a.alive || a.team !== 'A' || Math.hypot(a.p.x - o.x, a.p.z - o.z) > 2.4 || !a.ammo) continue;
      if (a.remote) { if (hooks.restockRemote) { o.cool = 2; hooks.restockRemote(a); } continue; }
      let gave = false; a.ammo.forEach((m, i) => { const w = a.weps[i]; if (w && m.reserve < w.reserve) { m.reserve = Math.min(w.reserve, m.reserve + w.mag); gave = true; } });
      if (gave) { o.cool = 2; if (a === pl) hooks.restocked?.(); }
    }
  }
  if (BM.on && !pl.alive) setBuildMode(false);
}
// blasts wreck built things (bullets don't)
let hooked = false;
function hook() {
  if (hooked) return; hooked = true;
  const vb = VEH.blast;
  VEH.blast = (x, y, z, R, D, owner, kind, direct, wh) => {
    vb?.(x, y, z, R, D, owner, kind, direct, wh);
    const RR = Math.min(R, 14);
    for (const o of [...BUILT]) {
      if (!o.mesh) continue;
      const d = Math.max(0, Math.hypot(o.x - x, (o.y || 0) + 0.8 - y, o.z - z) - PIECES[o.k].w * 0.35); if (d > RR) continue;
      o.hp -= D * (kind === 'frag' ? 0.6 : 2) * Math.pow(1 - d / RR, 1.3) * (o.prog < 1 ? 3 : 1);
      if (o.hp <= 0) removePiece(o);
    }
  };
}
// what's kept with the war
export const saveBuilt = () => BUILT.map(o => [o.k, Math.round(o.x * 10) / 10, Math.round(o.z * 10) / 10, Math.round(o.yaw * 100) / 100, Math.round(o.hp), Math.round(o.prog * 100) / 100]);
export function loadBuilt(list) { for (const o of [...BUILT]) hide(o); BUILT.length = 0; for (const [k, x, z, yaw, hp, prog] of list || []) if (PIECES[k]) BUILT.push({ id: nid++, k, x, z, yaw, hp, prog }); }
export const tents = () => BUILT.filter(o => o.k === 'tent' && o.prog >= 1);
void UP; void BLD;

// a joining player's copy of what's built, from the host: [id, kind, x, z, yaw, built 0..1]
export function syncBuilt(list) {
  const seen = new Set();
  for (const [id, k, x, z, yaw, prog] of list || []) {
    if (!PIECES[k]) continue; seen.add(id);
    let o = BUILT.find(q => q.id === id);
    if (!o) { o = { id, k, x, z, yaw, hp: PIECES[k].hp, prog }; BUILT.push(o); continue; }
    if (prog >= 1 && o.prog < 1) finish(o); else o.prog = prog;
  }
  for (const o of [...BUILT]) if (!seen.has(o.id)) removePiece(o);
}
export const packBuilt = () => BUILT.map(o => [o.id, o.k, Math.round(o.x * 100) / 100, Math.round(o.z * 100) / 100, Math.round(o.yaw * 1000) / 1000, Math.round(o.prog * 100) / 100]);
