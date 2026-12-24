// Soldiers (player and AI share this): body model, animation, hit zones, damage, armor, bleeding, downed and revive.
import * as THREE from 'three';
import { scene } from './world.js';
import { makePlayer, R as PR } from './player.js';
import { build, EQUIP, WEAPONS, loadWeight, weightMul } from './data.js';
import { makeGun } from './gunmodel.js';
import { bloodDrop, bloodHit, bloodPool, clearGore, puff } from './fx.js';
import { heightAt } from './terrain.js';
import { startRagdoll, push as ragPush, stepRagdoll, PART, ragPelvis } from './ragdoll.js';
import { bakeTree, mergeGeometries, disposeTree, bakeGunParts } from './bake.js';
import { makeSoldier, fixArms, gripGun, bakeSoldierGeo, remainsMat, soldierPiece, forgetSoldier, SKIN_COUNT } from './soldiermodel.js';

export const actors = [];
export const hooks = { onKill: null, onDown: null, onHurtPlayer: null, onHurtRemote: null, onRevive: null, onNetRevive: null, onNetGiveUp: null, onGore: null };
// online: a joining player's game only draws what the host decides (damage, deaths, revives happen on the host)
export const NETF = { client: false };
let nextId = 1;

// the body: US soldiers for PSYCHO, Canadian soldiers for OPERA (soldiermodel.js), on the same skeleton
function makeBody(team, skin) {
  const b = makeSoldier(team, skin); b.team = team;
  scene.add(b.root);
  return b;
}
// a soldier who changes side gets the other side's uniform when they next spawn
function matchBody(a) {
  if (!a.body || a.body.team === a.team) return;
  const old = a.body, nb = makeBody(a.team, a.skin);
  if (old.gun) { old.gunMount.remove(old.gun.root); nb.gunMount.add(old.gun.root); nb.gun = old.gun; }
  old.root.parent?.remove(old.root); forgetSoldier(old);
  a.body = nb;
}

export function makeActor({ team, name, isPlayer = false, role = 'rifleman', loadout }) {
  const a = {
    id: nextId++, team, name, isPlayer, role, p: makePlayer(0, 0, 0),
    hp: 100, armor: 100, helmet: 1, helm: { front: 1, left: 1, right: 1, back: 1, top: 1 }, plates: { front: 1, back: 1, left: 1, right: 1 }, parts: { head: 0, chest: 0, belly: 0, armL: 0, armR: 0, legL: 0, legR: 0 }, partHit: {}, bleed: 0, legHurt: 0, armHurt: 0, alive: false, downed: 0, deadT: 0,
    supp: 0, kills: 0, deaths: 0, score: 0, spawnProt: 0, lastAttacker: null, lastHitBy: null, hitDir: null,
    eq: {}, action: null, lives: Infinity, dropT: 0, revivedBy: null, reviveT: 0, fireT: 0, ai: null, flash: 0,
  };
  a.skin = (a.id * 7) % SKIN_COUNT;
  a.body = makeBody(team, a.skin);
  a.body.root.visible = false; // shown once spawned
  setLoadout(a, loadout || defaultLoadout(role, team));
  actors.push(a);
  return a;
}
// each side has its own kit: PSYCHO carries western-style guns, OPERA the eastern-style ones
const KIT = {
  A: { rifleman: 'k7', marksman: 'dmr', gunner: 'l249', medic: 'k7', breacher: 's12', smg: 'v45', sniper: 'r338', at: 'k7' },
  B: { rifleman: 'kr74', marksman: 'br', gunner: 'l240', medic: 'kr74', breacher: 's20', smg: 'pdw', sniper: 'r338', at: 'kr74' },
};
export function defaultLoadout(role, team = 'A') {
  let id = (KIT[team] || KIT.A)[role] || 'k7';
  // some variety: the newer guns turn up on both sides
  const r = Math.random(), V = { A: { rifleman: ['hk416', 0.35], medic: ['hk416', 0.3], smg: ['mp5', 0.45], marksman: ['m24', 0.2], sniper: ['m24', 0.4] }, B: { rifleman: ['ak47', 0.45], medic: ['ak47', 0.4], at: ['ak47', 0.4], gunner: ['pkm', 0.4], marksman: ['svd', 0.6], smg: ['mp5', 0.3] } }[team]?.[role];
  if (V && r < V[1]) id = V[0];
  if (team === 'B' && role === 'gunner' && r > 0.75) id = 'rpk';
  const att = role === 'marksman' ? { optic: 'scope', under: 'bipod' } : team === 'B' && id === 'kr74' && Math.random() < 0.5 ? { optic: 'x3' } : {};
  return { primary: id, att, secondary: role === 'at' ? (team === 'A' && Math.random() < 0.5 ? 'cg84' : 'rk7') : role === 'breacher' && Math.random() < 0.5 ? 'gl40' : null, secAtt: {}, sidearm: Math.random() < 0.12 ? 'deagle' : team === 'B' ? 'mp18' : 'p9', satt: {} };
}
export function setLoadout(a, lo) {
  a.loadout = lo;
  a.weps = [build(lo.primary, lo.att)];
  if (lo.secondary && lo.secondary !== 'none' && WEAPONS[lo.secondary]) a.weps.push(build(lo.secondary, lo.secAtt || {}));
  a.weps.push(build(lo.sidearm || 'p9', lo.satt || {}));
  a.slotIdx = { primary: 0, secondary: a.weps.length === 3 ? 1 : -1, sidearm: a.weps.length - 1 };
  a.wmul = weightMul(loadWeight(lo));
  a.ammo = a.weps.map(w => ({ mag: w.mag, reserve: w.reserve, chambered: true }));
  a.cur = 0;
  if (a.body.gun) {
    a.body.gunMount.remove(a.body.gun.root);
    disposeTree(a.body.gun.root);
  }
  const g = makeGun(a.weps[0], a.weps[0].att, true);
  const W0 = a.weps[0].def; // how it is carried: a pistol out in front, a launcher's tube on the shoulder, anything else in the shoulder pocket
  a.body.gun = { ...g, kind: W0.pistol ? 'pistol' : W0.launcher && a.weps[0].id !== 'gl40' ? 'tube' : 'long', root: gunLOD(a.weps[0], bakeTree(g.root)) };
  a.body.gunMount.add(a.body.gun.root);
}
// the gun a soldier carries: within about 30 m the full detailed model (the same one you hold, made the first time anyone
// carrying it comes that close and shared after that), further off the simple one
const NEAR_GUN = globalThis.__ccNearGun ?? 30, nearGuns = new Map(); // (the headless tests can set the distance)
class GunLOD extends THREE.LOD {
  update(camera) {
    const L = this.levels; _gc.setFromMatrixPosition(camera.matrixWorld); _go.setFromMatrixPosition(this.matrixWorld);
    const f = camera.isPerspectiveCamera ? Math.tan(camera.fov * Math.PI / 360) / 0.7265 : 1, d = _gc.distanceTo(_go) * f / (camera.zoom || 1);
    if (L.length < 2 && d < NEAR_GUN) {
      const w = this.userData.w, k = w.id + JSON.stringify(w.att || {});
      let parts = nearGuns.get(k);
      if (parts === undefined) { try { parts = bakeGunParts(makeGun(w, w.att, false).root); } catch { parts = null; } nearGuns.set(k, parts); }
      if (!parts?.length) { this.userData.noNear = true; } else {
        const near = new THREE.Group(); for (const [geo, mat] of parts) { const m = new THREE.Mesh(geo, mat); m.castShadow = true; near.add(m); }
        const far = L[0].object; this.levels.length = 0; this.remove(far);
        this.addLevel(near, 0); this.addLevel(far, NEAR_GUN, 0.1);
      }
    }
    if (L.length < 2) { L[0].object.visible = true; return; }
    const farOn = d >= NEAR_GUN * (L[1].object.visible ? 0.9 : 1);
    L[0].object.visible = !farOn; L[1].object.visible = farOn;
  }
}
const _gc = new THREE.Vector3(), _go = new THREE.Vector3();
function gunLOD(w, far) { const l = new GunLOD(); l.userData.w = w; l.addLevel(far, 0); return l; }
export const wep = a => a.weps[a.cur];
export const ammo = a => a.ammo[a.cur];

export const HELM_AREAS = ['front', 'left', 'right', 'back', 'top'];
export const PLATE_AREAS = ['front', 'back', 'left', 'right'];
const newPlates = () => ({ front: 1, back: 1, left: 1, right: 1 });
// how hurt each part of the body is, 0..1, for the body diagram
export const BODY_PARTS = ['head', 'chest', 'belly', 'armL', 'armR', 'legL', 'legR'];
const PART_MAX = { head: 35, chest: 85, belly: 70, armL: 60, armR: 60, legL: 65, legR: 65 };
const newParts = () => Object.fromEntries(BODY_PARTS.map(k => [k, 0]));
// what a whole match did to a soldier, for the squad photo after it (the host keeps it; joiners get it at the end):
// damage each part took (1 = enough to wreck it once), limbs blown off, and deaths. Cleared when a match starts.
export function wearOf(a) { return a.wear ||= { d: {}, lost: {}, deaths: 0 }; }
function sideOfHit(a, info) {
  if (info.x === undefined) return Math.random() < 0.5 ? 'L' : 'R';
  const rx = Math.cos(a.p.yaw), rz = -Math.sin(a.p.yaw);
  return (info.x - a.p.x) * rx + (info.z - a.p.z) * rz > 0 ? 'R' : 'L';
}
// which plate a round struck, from where it came in relative to which way they face
function plateArea(a, info) {
  let dx, dz;
  if (info.dir) { dx = -info.dir.x; dz = -info.dir.z; } else return PLATE_AREAS[(Math.random() * 4) | 0];
  const l = Math.hypot(dx, dz) || 1, fwd = (dx * -Math.sin(a.p.yaw) + dz * -Math.cos(a.p.yaw)) / l, right = (dx * Math.cos(a.p.yaw) + dz * -Math.sin(a.p.yaw)) / l;
  return fwd > 0.5 ? 'front' : fwd < -0.5 ? 'back' : right > 0 ? 'right' : 'left';
}
const newHelm = () => ({ front: 1, left: 1, right: 1, back: 1, top: 1 });
export function spawnActor(a, x, z, yaw) {
  // the last body stays where it fell
  if (!a.isPlayer && a.anim && a.anim.fall > 0 && a.body?.root.parent && a.body.root.visible) leaveBody(a);
  matchBody(a);
  const p = a.p; Object.assign(p, makePlayer(x, z, yaw));
  Object.assign(a, { hp: 100, armor: 100, helmet: 1, helm: newHelm(), plates: newPlates(), parts: newParts(), partHit: {}, bleed: 0, legHurt: 0, armHurt: 0, alive: true, downed: 0, deadT: 0, dmgBy: null, supp: 0, action: null, spawnProt: 3, lastAttacker: null, reviveT: 0, revivedBy: null });
  a.eq = { frag: 2, smoke: 1, bandage: 3, medkit: a.role === 'medic' ? 2 : 1, plate: 2 };
  a.ammo = a.weps.map(w => ({ mag: w.mag, reserve: w.reserve, chambered: true }));
  a.cur = 0;
  a.body.root.rotation.order = 'YXZ'; a.body.root.rotation.set(0, 0, 0); a.body.root.visible = !a.isPlayer;
  a.body.helm.visible = true; a.body.head.visible = true;
  // straighten the body out again after a ragdoll
  a.rag = null; const B = a.body;
  for (const o of [B.hips, B.torso, B.head, ...B.legs.flatMap(l => [l.thigh, l.knee]), ...B.arms.flatMap(r => [r.sh, r.el])]) o.rotation.set(0, 0, 0);
  B.hips.position.set(0, B.hipY || 0.95, 0); B.root.scale.set(1, 1, 1);
  for (const l of a.body.legs) { l.thigh.visible = true; l.knee.visible = true; } for (const ar of a.body.arms) { ar.sh.visible = true; ar.el.visible = true; }
  a.anim = { phase: 0, fall: 0, fallDir: 1 };
  a.spawnSeq = (a.spawnSeq || 0) + 1;
}

// ---------- hit zones
const F = new THREE.Vector3();
export function hitSpheres(a, out) {
  const p = a.p, fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw), x = p.x, y = p.y, z = p.z;
  out.length = 0;
  const lying = a.downed > 0 || p.stance === 'prone';
  if (lying) {
    out.push([x + fx * 0.85, y + 0.25, z + fz * 0.85, 0.14, 'head'], [x + fx * 0.45, y + 0.22, z + fz * 0.45, 0.22, 'chest'],
      [x + fx * 0.05, y + 0.2, z + fz * 0.05, 0.2, 'belly'], [x - fx * 0.5, y + 0.15, z - fz * 0.5, 0.18, 'leg'], [x - fx * 0.9, y + 0.12, z - fz * 0.9, 0.16, 'leg']);
  } else if (p.h < 1.5) {
    out.push([x + fx * 0.12, y + 1.12, z + fz * 0.12, 0.14, 'head'], [x + fx * 0.06, y + 0.86, z + fz * 0.06, 0.21, 'chest'],
      [x, y + 0.6, z, 0.2, 'belly'], [x - fx * 0.1, y + 0.3, z - fz * 0.1, 0.24, 'leg']);
  } else {
    const lx = Math.cos(p.yaw) * p.lean * 0.3, lz = -Math.sin(p.yaw) * p.lean * 0.3;
    out.push([x + lx * 1.4, y + 1.66, z + lz * 1.4, 0.14, 'head'], [x + lx, y + 1.34, z + lz, 0.21, 'chest'],
      [x + lx * 0.4, y + 1.04, z + lz * 0.4, 0.2, 'belly'], [x, y + 0.7, z, 0.17, 'leg'], [x, y + 0.3, z, 0.16, 'leg']);
  }
  return out;
}
export function eyePos(a, v = new THREE.Vector3()) {
  const p = a.p; const lx = Math.cos(p.yaw) * p.lean * 0.42, lz = -Math.sin(p.yaw) * p.lean * 0.42;
  return v.set(p.x + lx, p.y + (a.downed > 0 ? 0.3 : p.eye), p.z + lz);
}
export const chestPos = (a, v = new THREE.Vector3()) => { const s = hitSpheres(a, []); const c = s[1]; return v.set(c[0], c[1], c[2]); };

// ---------- damage
// info: {zone, dmg, cal, attacker, dir:{x,y,z}, explosive, weapon, dist, x,y,z}
export function damage(a, info) {
  if (!a.alive || a.spawnProt > 0 || (a.jet && !info.jet)) return 0;
  if (NETF.client) { if (info.dir && !info.explosive) bloodHit(info.x ?? a.p.x, info.y ?? a.p.y + 1.2, info.z ?? a.p.z, info.dir.x, info.dir.y, info.dir.z, 1); return 0; }
  let dmg = info.dmg, zone = info.zone, head = false;
  const cal = info.cal || {};
  if (zone === 'head') {
    // the helmet covers the forehead, sides, back and top; each part stops rounds until it's been shot through.
    // The face and the neck have nothing.
    const area = headArea(a, info); info.headArea = area;
    const hp = a.helm?.[area] ?? 0;
    if (hp > 0 && !info.explosive) {
      info.helmetHit = true; a.flash = 0.5;
      if (cal.heavy) { a.helm[area] = 0; dmg *= 2.4; head = true; } // .338 and .50 go straight through
      else { a.helm[area] = Math.max(0, hp - dmg * (cal.armor || 1) / 30); dmg *= 0.3; }
      a.helmet = HELM_AREAS.reduce((s, k) => s + a.helm[k], 0) / 5;
    }
    else { dmg *= 3.4; head = true; }
  } else if (zone === 'chest' || zone === 'belly') {
    if (Math.random() < 0.18) { zone = 'arm'; dmg *= 0.7; a.armHurt = 1; }
    else if (!info.explosive) {
      // plates work like the helmet: front, back and both sides each stop rounds until that plate is shot through
      const area = plateArea(a, info), pl = a.plates?.[area] ?? 0; info.plateArea = area;
      if (pl > 0) { a.plates[area] = Math.max(0, pl - dmg * (cal.armor || 1) * 1.8 / 100); dmg *= cal.heavy ? 0.6 : 0.33; info.plateHit = true; }
    }
    else if (PLATE_AREAS.some(k => a.plates?.[k] > 0)) { for (const k of PLATE_AREAS) a.plates[k] = Math.max(0, a.plates[k] - dmg * 0.004); dmg *= 0.6; }
    if (a.plates) a.armor = PLATE_AREAS.reduce((s, k) => s + a.plates[k], 0) / 4 * 100;
  } else if (zone === 'leg') { dmg *= 0.75; a.legHurt = 1; }
  a.hp -= dmg;
  { const pk = zone === 'arm' || zone === 'leg' ? zone + sideOfHit(a, info) : zone; if (a.parts && pk in a.parts) { a.parts[pk] = Math.min(1, a.parts[pk] + dmg / PART_MAX[pk]); a.partHit[pk] = 1; } if (pk in PART_MAX) { const w = wearOf(a); w.d[pk] = (w.d[pk] || 0) + dmg / PART_MAX[pk]; } }
  a.bleed += dmg * 0.014 + (dmg > 32 ? 0.6 : 0);
  a.lastAttacker = info.attacker || a.lastAttacker; a.lastHitBy = info;
  if (info.attacker && info.attacker !== a) (a.dmgBy ||= new Map()).set(info.attacker, performance.now()); // for assists
  a.supp = Math.min(1, a.supp + 0.5);
  if (info.dir) { a.hitDir = { x: -info.dir.x, z: -info.dir.z, t: 1.2 }; if (zone !== 'head' || !head) bloodHit(info.x ?? a.p.x, info.y ?? a.p.y + 1.2, info.z ?? a.p.z, info.dir.x, info.dir.y, info.dir.z, dmg > 40 ? 1.5 : 1); }
  if (a.isPlayer) hooks.onHurtPlayer?.(a, info, dmg); else if (a.remote) hooks.onHurtRemote?.(a, info, dmg);
  if (a.ai) a.ai.hurt(info);
  if (a.hp <= 0) {
    if (a.downed > 0 || head || dmg > 95 || (info.explosive && (dmg > 70 || info.dmg > 90)) || Math.random() < 0.12) {
      kill(a, info, head);
      // blasts and heavy rounds (.338, .50) tear bodies apart
      if (!a.alive) {
        const parts = [];
        const raw = info.dmg;
        if (info.explosive && raw > 55) {
          const n = raw > 280 ? 4 : raw > 190 ? 3 : raw > 110 ? 2 : 1;
          const all = ['legL', 'legR', 'armL', 'armR', 'shinL', 'shinR'];
          for (let k = 0; k < n; k++) parts.push(all.splice((Math.random() * all.length) | 0, 1)[0]);
          if (raw > 190 && Math.random() < 0.35) parts.push('head');
        } else if (info.frag && info.dist < 6 && Math.random() < 0.65) {
          parts.push(['legL', 'legR', 'armL', 'armR', 'shinL', 'shinR'][(Math.random() * 6) | 0]);
        } else if (cal.heavy) {
          if (zone === 'arm' || zone === 'leg') parts.push(limbFor(a, zone, info));
          else if (head) parts.push('head');
          else if (Math.random() < 0.4) parts.push(limbFor(a, 'arm', info));
        }
        if (parts.length) {
          const dir = info.dir || { x: 0, y: 0.3, z: 0 };
          for (const pt of new Set(parts)) sever(a, pt, dir);
          hooks.onGore?.(a, [...new Set(parts)], dir);
        }
      }
    }
    else down(a, info);
  }
  return dmg;
}
function down(a, info) {
  a.hp = 0; a.downed = 30; a.stab = false; releaseDrag(a); a.action = null; a.p.stance = 'prone'; a.p.slide = null; a.p.vault = null;
  a.bleed = Math.max(a.bleed, 0.8);
  hooks.onDown?.(a, info);
}
export function kill(a, info = a.lastHitBy || {}, head = false) {
  if (!a.alive) return;
  if (NETF.client) { if (a.isPlayer) hooks.onNetGiveUp?.(); return; }
  a.alive = false; a.downed = 0; a.deadT = 0; a.hp = 0; a.action = null; a.deaths++; wearOf(a).deaths++; a.stab = false; releaseDrag(a);
  a.anim.fall = 0.001; a.anim.fallDir = Math.random() < 0.5 ? 1 : -1;
  if (info.dir) { const fwdx = -Math.sin(a.p.yaw), fwdz = -Math.cos(a.p.yaw); a.anim.fallDir = (info.dir.x * fwdx + info.dir.z * fwdz) > 0 ? 1 : -1; }
  for (let k = 0; k < 3; k++) bloodDrop(a.p.x, a.p.z, 0.5);
  // the body goes limp, shoved by whatever killed it: a round pushes the part it hit, a blast throws the lot
  if (a.body?.root.parent) {
    const d = info.dir || { x: Math.sin(a.p.yaw) * 0.3, y: 0, z: Math.cos(a.p.yaw) * 0.3 };
    let imp;
    if (info.explosive) imp = { dir: d, force: Math.min(9, (info.dmg || 100) / 30), lift: 0.55 };
    else if (info.frag) imp = { dir: d, force: 2.5, at: PART.chest };
    else {
      const z = info.zone || 'chest', side = Math.random() < 0.5;
      const at = z === 'leg' ? (side ? 4 : 7) : z === 'arm' ? (side ? 10 : 13) : PART[z] ?? PART.chest;
      imp = { dir: d, force: Math.min(9, (info.cal?.dmg || 30) / 22 + (head ? 1.5 : 0.6)), at };
    }
    startRagdoll(a, imp);
  }
  // a pool spreads out from under the body
  const fx = -Math.sin(a.p.yaw) * a.anim.fallDir * 0.7, fz = -Math.cos(a.p.yaw) * a.anim.fallDir * 0.7;
  bloodPool(a.p.x + fx, a.p.z + fz, 1.2 + Math.random() * 0.8);
  hooks.onKill?.(a, info.attacker || a.lastAttacker, info, head);
}

// ---------- severed limbs
// which limb a bullet went through: the side it hit, and a whole limb or just the lower part
function limbFor(a, zone, info) {
  const rx = Math.cos(a.p.yaw), rz = -Math.sin(a.p.yaw);
  const side = info.x !== undefined ? ((info.x - a.p.x) * rx + (info.z - a.p.z) * rz > 0 ? 'R' : 'L') : (Math.random() < 0.5 ? 'L' : 'R');
  return (zone === 'leg' ? (Math.random() < 0.5 ? 'leg' : 'shin') : 'arm') + side;
}
// where on the head a round struck: forehead, left, right, back, top (helmet), or face and neck (nothing)
const _hs = [];
function headArea(a, info) {
  const h = hitSpheres(a, _hs)[0];
  let dx, dy, dz;
  if (info.x !== undefined && Math.hypot(info.x - h[0], info.y - h[1], info.z - h[2]) < h[3] * 1.8) { dx = info.x - h[0]; dy = info.y - h[1]; dz = info.z - h[2]; }
  else if (info.dir) { dx = -info.dir.x; dy = -(info.dir.y || 0) + (Math.random() - .5) * 0.9; dz = -info.dir.z; }
  else { const r = Math.random(); return r < 0.3 ? 'face' : HELM_AREAS[(Math.random() * 5) | 0]; }
  const l = Math.hypot(dx, dy, dz) || 1; dx /= l; dy /= l; dz /= l;
  const fx = -Math.sin(a.p.yaw), fz = -Math.cos(a.p.yaw), rx = Math.cos(a.p.yaw), rz = -Math.sin(a.p.yaw);
  const fwd = dx * fx + dz * fz, right = dx * rx + dz * rz;
  if (dy > 0.6) return 'top';
  if (fwd > 0.55) return dy > 0.2 ? 'front' : 'face';
  if (dy < -0.45) return 'neck';
  if (fwd < -0.55) return 'back';
  return right > 0 ? 'right' : 'left';
}
const gibs = [];
export function sever(a, part, dir) {
  const b = a.body, i = part.endsWith('L') ? 0 : 1;
  const g = part === 'head' ? b.head : part.startsWith('leg') ? b.legs[i].thigh : part.startsWith('shin') ? b.legs[i].knee : b.arms[i].sh;
  if (!g.visible || !b.root.parent) return;
  wearOf(a).lost[part] = 1;
  b.root.updateMatrixWorld(true);
  const piece = soldierPiece(g); piece.visible = true;
  g.matrixWorld.decompose(piece.position, piece.quaternion, piece.scale);
  scene.add(piece); g.visible = false;
  const wp = piece.position;
  // a burst of blood and mist where it came away, and a spray on the ground around
  for (let k = 0; k < 14; k++) puff(wp.x, wp.y, wp.z, k % 3 ? 0x7a0c08 : 0x5a0604, 0.18 + Math.random() * 0.3, 0.7 + Math.random() * 0.5, (dir.x || 0) * 5 + (Math.random() - .5) * 5, 1 + Math.random() * 4, (dir.z || 0) * 5 + (Math.random() - .5) * 5, false, 1.4, 6);
  puff(wp.x, wp.y, wp.z, 0x6a0806, 0.9, 1.4, (dir.x || 0) * 1.2, 0.3, (dir.z || 0) * 1.2, false, 2.2);
  for (let k = 0; k < 7; k++) bloodDrop(wp.x + (dir.x || 0) * k * 0.5 + (Math.random() - .5) * 1.5, wp.z + (dir.z || 0) * k * 0.5 + (Math.random() - .5) * 1.5, 0.4 + Math.random() * 0.4);
  bloodPool(wp.x, wp.z, 0.8 + Math.random() * 0.5);
  const fast = part === 'head' ? 1.6 : 1;
  gibs.push({ m: piece, vx: ((dir.x || 0) * 6 + (Math.random() - .5) * 3) * fast, vy: 3 + Math.random() * 3, vz: ((dir.z || 0) * 6 + (Math.random() - .5) * 3) * fast, sx: (Math.random() - .5) * 12, sz: (Math.random() - .5) * 12, t: 0, rest: false });
}
export function updateGibs(dt) {
  for (let i = gibs.length - 1; i >= 0; i--) {
    const g = gibs[i]; g.t += dt;
    // once it has come to rest it joins the bodies on the ground (one mesh), and stays till the match ends
    if (g.rest) { if (g.t > g.restT + 1) { try { addRemains(bakeSoldierGeo(g.m), bakeSoldierGeo(g.m, undefined, 2)); } catch (e) { globalThis.__ccReport?.('leaving a limb', e); } g.m.parent?.remove(g.m); gibs.splice(i, 1); } continue; }
    if (g.t > 12) { g.rest = true; g.restT = g.t; continue; }
    g.vy -= 9.8 * dt; const p = g.m.position; p.x += g.vx * dt; p.y += g.vy * dt; p.z += g.vz * dt;
    g.m.rotation.x += g.sx * dt; g.m.rotation.z += g.sz * dt;
    if (Math.random() < dt * 20) puff(p.x, p.y, p.z, 0x6a0a06, 0.08, 0.5, 0, 0, 0, false, 1, 3);
    const h = heightAt(p.x, p.z) + 0.06;
    if (p.y < h) { p.y = h; if (g.vy < -2) { g.vy *= -0.25; g.vx *= 0.5; g.vz *= 0.5; bloodDrop(p.x, p.z, 0.3); } else { g.rest = true; g.restT = g.t; g.m.rotation.x = Math.PI / 2 * Math.sign(g.m.rotation.x || 1); bloodDrop(p.x, p.z, 0.55); bloodPool(p.x, p.z, 0.6); } }
  }
}

// ---------- bodies left on the ground: merged a dozen at a time, so a battlefield full of them stays cheap to draw.
// They stay until the match ends.
const remains = [];
// the newest few dozen keep the medium model; older ones drop to the light model, so a long match stays cheap
const REMAINS_FULL = 2;
function addRemains(geo, lo) {
  if (!geo) return;
  const mk = geo.userData.mk || 'proc', mat = remainsMat(mk);
  if (lo && lo.userData.mk !== geo.userData.mk) lo = null;
  let r = remains.findLast(x => x.mk === mk && !x.light); if (!r || r.geos.length >= 14) { r = { mk, geos: [], lo: [], mesh: null }; remains.push(r); }
  r.geos.push(geo); r.lo.push(lo || geo);
  const mg = mergeGeometries(r.geos); if (!mg) { r.geos.pop(); r.lo.pop(); return; }
  if (r.mesh) { scene.remove(r.mesh); r.mesh.geometry.dispose(); }
  r.mesh = new THREE.Mesh(mg, mat); r.mesh.castShadow = true; r.mesh.receiveShadow = true; scene.add(r.mesh);
  const old = remains.at(-1 - REMAINS_FULL);
  if (old && !old.light && old !== r) {
    const lg = mergeGeometries(old.lo);
    if (lg) { scene.remove(old.mesh); old.mesh.geometry.dispose(); old.mesh = new THREE.Mesh(lg, remainsMat(old.mk)); old.mesh.castShadow = true; old.mesh.receiveShadow = true; scene.add(old.mesh); }
    for (const g of old.geos) if (!old.lo.includes(g)) g.dispose();
    old.geos = old.lo; old.light = true;
  }
  // a very long match: the oldest go, so the game keeps running smoothly (about 400 bodies and limbs)
  if (remains.length > 30) { const o = remains.shift(); scene.remove(o.mesh); o.mesh.geometry.dispose(); }
}
// a blast near bodies already on the ground throws them about, and can tear them up further
export function blastBodies(x, y, z, R, D, lethal = 3) {
  for (const a of actors) {
    if (a.alive || !a.rag || !a.body?.root.parent) continue;
    const c = ragPelvis(a); if (!c) continue;
    const d = Math.hypot(c.x - x, c.y - y, c.z - z); if (d > R) continue;
    const dl = Math.max(0.3, d), dir = { x: (c.x - x) / dl, y: 0, z: (c.z - z) / dl };
    ragPush(a, { dir, force: Math.min(8, D / 32) * (1 - d / R), lift: 0.6 });
    if (d < Math.max(3, lethal) && Math.random() < 0.6) {
      const all = ['legL', 'legR', 'armL', 'armR', 'shinL', 'shinR', 'head'], pt = all[(Math.random() * (d < 2 ? 7 : 6)) | 0];
      sever(a, pt, { ...dir, y: 0.4 }); hooks.onGore?.(a, [pt], dir);
    }
  }
}
export function ragdollNet(a) { if (!a.rag && a.body?.root.parent) startRagdoll(a, { dir: { x: Math.sin(a.p.yaw), y: 0, z: Math.cos(a.p.yaw) }, force: 1.2, at: 1 }); }
function leaveBody(a) { const sk = o => o === a.body.gunMount; try { addRemains(bakeSoldierGeo(a.body.root, sk), bakeSoldierGeo(a.body.root, sk, 2)); } catch (e) { globalThis.__ccReport?.('leaving a body', e); } }
export function clearBodies() {
  for (const r of remains) { scene.remove(r.mesh); r.mesh.geometry.dispose(); } remains.length = 0;
  for (const g of gibs) g.m.parent?.remove(g.m); gibs.length = 0;
  clearGore();
}
export const remainsCount = () => remains.reduce((s, r) => s + r.geos.length, 0);

// ---------- vitals, actions, revive
export function startAction(a, kind) {
  if (a.action || !a.alive || a.downed > 0 || (a.eq[kind] | 0) <= 0) return false;
  if (kind === 'plate' && PLATE_AREAS.every(k => (a.plates?.[k] ?? 1) >= 1)) return false;
  if (kind === 'bandage' && a.bleed <= 0.05) return false;
  if (kind === 'medkit' && a.hp >= 100 && a.bleed <= 0.05 && !a.legHurt && !a.armHurt) return false;
  a.action = { kind, t: 0, dur: EQUIP[kind].time };
  return true;
}
function finishAction(a) {
  const k = a.action.kind; a.eq[k]--;
  if (k === 'bandage') { a.bleed = a.bleed < 1.2 ? 0 : a.bleed * 0.3; }
  if (k === 'medkit') { if (a.parts) for (const q of BODY_PARTS) a.parts[q] *= 0.35; a.hp = Math.min(100, a.hp + 55); a.bleed = 0; a.legHurt = 0; a.armHurt = 0; }
  // a fresh plate goes where the worst damage is
  if (k === 'plate') { const w = PLATE_AREAS.reduce((m, q) => a.plates[q] < a.plates[m] ? q : m, 'front'); a.plates[w] = 1; a.armor = PLATE_AREAS.reduce((s, q) => s + a.plates[q], 0) / 4 * 100; }
  a.action = null;
}
// stabilising a downed teammate stops them bleeding out; they stay down until someone revives them
export function stabilise(a, by) {
  if (NETF.client) { hooks.onNetStab?.(a); return; }
  if (!a.alive || a.downed <= 0 || a.stab) return;
  a.stab = true; a.bleed = Math.min(a.bleed, 0.15); a.downed = Math.max(a.downed, 5);
  by.score += 25; hooks.onStab?.(a, by);
}
// dragging: a downed teammate is pulled along on a short rope behind you, slowly
export function startDrag(a, t) {
  if (!a.alive || a.downed > 0 || a.veh || !t || t === a || !t.alive || t.downed <= 0 || t.team !== a.team) return false;
  if (Math.hypot(t.p.x - a.p.x, t.p.z - a.p.z) > 2.4) return false;
  releaseDrag(a); if (t.dragBy) releaseDrag(t.dragBy);
  a.dragging = t; t.dragBy = a; return true;
}
export function releaseDrag(a) {
  if (!a) return;
  if (a.dragging) { a.dragging.dragBy = null; a.dragging = null; }
  if (a.dragBy) { a.dragBy.dragging = null; a.dragBy = null; }
}
export function updateDrag(a) {
  const t = a.dragging; if (!t) return;
  if (!a.alive || a.downed > 0 || a.veh || !t.alive || t.downed <= 0 || Math.hypot(t.p.x - a.p.x, t.p.z - a.p.z) > 4) { releaseDrag(a); return; }
  const dx = t.p.x - a.p.x, dz = t.p.z - a.p.z, d = Math.hypot(dx, dz) || 1, L = 1.15;
  if (d > L) { t.p.x = a.p.x + dx / d * L; t.p.z = a.p.z + dz / d * L; }
  t.p.y = Math.max(heightAt(t.p.x, t.p.z), a.p.y - 0.4); t.p.vx = a.p.vx; t.p.vz = a.p.vz;
  t.p.yaw = Math.atan2(dx, dz); // head towards whoever is pulling
}
export function revive(a, by) {
  if (NETF.client) { hooks.onNetRevive?.(a); return; }
  releaseDrag(a); a.stab = false;
  a.downed = 0; a.hp = 30; a.bleed = Math.min(a.bleed, 0.3); a.p.stance = 'crouch'; a.spawnProt = 1;
  by.score += 50; hooks.onRevive?.(a, by);
}
export function updateVitals(a, dt) {
  if (!a.alive) { a.deadT += dt; return; }
  a.spawnProt = Math.max(0, a.spawnProt - dt);
  a.flash = Math.max(0, a.flash - dt);
  a.supp = Math.max(0, a.supp - dt * (a.supp > 0.6 ? 0.25 : 0.4));
  if (a.hitDir && (a.hitDir.t -= dt) <= 0) a.hitDir = null;
  if (a.bleed > 0) {
    if (a.downed <= 0) a.hp -= a.bleed * dt;
    if (a.bleed < 0.7 && a.downed <= 0) a.bleed = Math.max(0, a.bleed - dt * 0.012);
    const moving = Math.hypot(a.p.vx, a.p.vz);
    a.dropT -= dt * (0.6 + a.bleed * 1.6) * (moving > 0.3 ? 1.6 : 0.5);
    if (a.dropT <= 0) { a.dropT = 0.14 + Math.random() * 0.22 / (1 + a.bleed); bloodDrop(a.p.x, a.p.z, 0.1 + Math.min(0.3, a.bleed * 0.08), groundY(a)); if (a.downed > 0 || a.bleed > 2) bloodDrop(a.p.x, a.p.z, 0.25, groundY(a)); }
    if (a.hp <= 0 && a.downed <= 0) { a.hp = 0; down(a, a.lastHitBy || {}); }
  }
  if (a.downed > 0) {
    if (!a.stab) a.downed -= dt; // stabilised: no longer bleeding out
    if (a.reviveT > 0 && a.revivedBy) { if (!a.revivedBy.alive || a.revivedBy.downed > 0) { a.reviveT = 0; a.revivedBy = null; } }
    if (a.downed <= 0) kill(a);
  }
  if (a.action) { a.action.t += dt; if (a.action.t >= a.action.dur) finishAction(a); }
}
function groundY(a) { return a.p.y > heightAt(a.p.x, a.p.z) + 0.05 ? a.p.y : undefined; }

// movement modifiers from wounds and actions
export function speedMul(a) {
  let m = 1;
  if (a.legHurt) m *= 0.72;
  if (a.action) m *= 0.5;
  if (a.dragging) m *= 0.38;
  m *= a.wmul || 1;
  return m;
}

// ---------- animation
export function animate(a, dt, aimPitch) {
  const b = a.body, p = a.p, an = a.anim;
  if (a.isPlayer) return;
  if (a.veh && a.alive) return; // riding: vehicles.js poses them
  if (!an) { b.root.visible = false; return; } // not deployed yet (e.g. during the squad-leader vote)
  b.root.position.set(p.x, p.y, p.z);
  b.root.rotation.y = p.yaw;
  if (!a.alive) {
    if (a.rag) { stepRagdoll(a, dt); return; }
    an.fall = Math.min(1, an.fall + dt * 2.6);
    const e = 1 - Math.pow(1 - an.fall, 3);
    b.root.rotation.x = -an.fallDir * e * 1.45;
    const HY = b.hipY || 0.95; b.hips.position.y = HY - e * 0.75 * HY / 0.95;
    for (const l of b.legs) { l.thigh.rotation.x = e * 0.2; l.knee.rotation.x = -e * 0.3; }
    b.torso.rotation.set(0, 0, 0); b.head.rotation.x = 0;
    for (const [i, ar] of b.arms.entries()) { ar.sh.rotation.set(e * 0.4, 0, (i ? 1 : -1) * e * 0.9); ar.el.rotation.x = 0.3; }
    b.gunMount.visible = e < 0.5;
    b.root.visible = true;
    return;
  }
  b.gunMount.visible = true;
  const hs = Math.hypot(p.vx, p.vz);
  an.phase += hs * dt * (p.sprinting ? 2.2 : 2.9);
  const sw = Math.sin(an.phase) * Math.min(1, hs / 3) * (p.sprinting ? 0.85 : 0.55);
  // stance blends with the body's height, so getting down, diving and getting up are seen, not snapped
  const lie = a.downed > 0 ? 1 : Math.max(0, Math.min(1, (1.2 - p.h) / 0.62));
  const cr = Math.max(0, Math.min(1, (1.8 - p.h) / 0.6)) * (1 - lie);
  const st = 1 - lie - cr, lying = lie > 0.5;
  an.lie = lie;
  b.root.rotation.x = -1.42 * lie;
  b.root.rotation.z = a.downed > 0 ? 0.6 : 0;
  const HY = b.hipY || 0.95; // hip height standing: the model's legs are a little shorter than the old body's
  b.hips.position.y = HY * st + 0.62 * HY / 0.95 * cr + 0.18 * lie;
  b.root.position.y += 0.12 * lie;
  const pitch = Math.max(-0.8, Math.min(0.8, aimPitch));
  b.torso.rotation.x = lie * (0.3 + aimPitch * 0.3) + cr * (-0.22 + pitch * 0.8) + st * (pitch * 0.8 - (p.sprinting ? 0.18 : 0));
  b.torso.rotation.z = -p.lean * 0.35;
  b.head.rotation.x = lie * -0.2 + (1 - lie) * pitch * 0.2;
  b.legs.forEach((l, i) => {
    const s = i ? 1 : -1;
    l.thigh.rotation.x = lie * sw * 0.3 * s + cr * (1.05 + sw * s * 0.6) + st * sw * s;
    l.knee.rotation.x = lie * -0.2 + cr * -1.6 + st * -(Math.max(0, -sw * s) * 1.3 + 0.08);
    l.thigh.rotation.z = lie * s * 0.15 + cr * s * 0.08;
  });
  // arms hold the weapon
  const sprintArm = p.sprinting ? 1 : 0;
  b.arms[0].sh.rotation.set(1.25 - sprintArm * 0.7, -0.5, 0.2); b.arms[0].el.rotation.set(0.7, 0, 0);
  b.arms[1].sh.rotation.set(0.9 - sprintArm * 0.5, 0.25, -0.1); b.arms[1].el.rotation.set(1.05, 0, 0);
  // lying down the body is tipped forward, so the gun is tipped back up to point ahead along the ground, not into it
  b.gunMount.rotation.set(-sprintArm * 0.5 - (a.action ? 0.8 : 0) + (a.downed > 0 ? 0 : lie * 1.12), sprintArm * 0.6, 0);
  if (a.downed > 0) { b.arms[0].sh.rotation.set(2.6, 0, 0.3); b.gunMount.visible = false; }
  else if (b.gun?.hands && !p.sprinting) gripGun(b, b.gun, a.action ? 0 : 1, 1, 1 - lie * 0.8);
  else fixArms(b);
}
export { PR };
