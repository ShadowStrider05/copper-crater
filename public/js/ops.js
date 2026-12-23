// Operations: the attackers have 3-5 hidden objectives picked from a pool of sites across the map; the defenders can see
// every site in the pool but not which ones are the real targets. Each side has a commander (voted in the lobby) with a
// budget the host sets, who appoints officers, calls in 4x4s and supply drops, and (with the officers) sets up spawn
// points that the enemy can shoot, blow up or dismantle. The host runs all of this; joiners get a view of their own side.
import { orderJet, JET_DELAY, jets, jetsOnOrder } from './aircraft.js';
import { aboard, freeOsprey, landingSpot, ospreyPickup, pickupHooks } from './osprey.js';
import * as THREE from 'three';
import { actors, makeActor, kill, NETF, chestPos, spawnActor } from './actors.js';
import { Brain, aiCfg, aiClock } from './ai.js';
import { spawnVehicle, vehicles, vehicleSpot, spawnCrate, crates, removeCrate, enterSeat, toWorld, vehicleById } from './vehicles.js';
import { FRONT, OBJ_SPOTS, HOUSES, WAREHOUSES, BRIDGES, TOWNS } from './layout.js';
import { SITES, heightAt, normalAt, WATER, PLAYX, PLAYZ, inSea } from './terrain.js';
import { addBox, isFree } from './collide.js';
import { bigBlast, shellBlast } from './throwables.js';
import { walkable } from './nav.js';
import { burn, explosionFx, puff } from './fx.js';
import { scene } from './world.js';
import { sfx } from './audio.js';
import { WEAPONS, NAMES, TEAMS, PRIMARIES, SECONDARIES, PISTOLS } from './data.js';
import { supplyCaliber, stockedAttachment } from './supplies.js';

export const OTYPES = {
  warehouse: { n: 'Blow up the warehouse', m: 'destroy', icon: 'W' },
  artillery: { n: 'Destroy the artillery gun', m: 'destroy', icon: 'G' },
  aa: { n: 'Destroy the anti-air gun', m: 'destroy', icon: 'AA' },
  radar: { n: 'Destroy the radar', m: 'destroy', icon: 'R' },
  fuel: { n: 'Sabotage the fuel depot', m: 'destroy', icon: 'F' },
  comms: { n: 'Bring down the radio mast', m: 'destroy', icon: 'M' },
  bridge: { n: 'Blow the bridge', m: 'destroy', icon: 'B' },
  hangar: { n: 'Destroy the hangar', m: 'destroy', icon: 'H' },
  intel: { n: 'Steal the documents', m: 'retrieve', icon: 'D' },
  blackbox: { n: 'Recover the black box', m: 'retrieve', icon: 'BB' },
  hostage: { n: 'Rescue the hostage', m: 'rescue', icon: 'HR' },
  pilot: { n: 'Rescue the downed pilot', m: 'rescue', icon: 'P' },
  vip: { n: 'Escort the VIP to HQ', m: 'rescue', icon: 'V' },
  officer: { n: 'Take out the officer', m: 'kill', icon: 'O' },
  vehicle: { n: 'Capture the enemy 4x4', m: 'steal', icon: '4x4' },
  bomb: { n: 'Defuse the bomb', m: 'defuse', icon: 'X' },
  hold: { n: 'Hold the position', m: 'hold', icon: 'HP' },
};
// how long each action takes (seconds), how close you have to be
export const T = { plant: 5, defuse: 6, fuse: 30, take: 3, pick: 2, ret: 3, free: 4, bomb: 8, hold: 60, dismantle: 3 };
export const R_USE = 3.5, R_HOLD = 20, R_HQ = 35, EXTRACT_D = 1000, EXTRACT_AGE = 60;
// where things can be brought: HQ, or one of your spawn points a kilometre or more from where it was taken, set up a minute ago
export function extractions(team, s) { const out = [{ x: O.hq[team].x, z: O.hq[team].z, r: R_HQ, name: 'HQ' }]; for (const p of O.spawns) if (p.team === team && p.hp > 0 && Math.hypot(p.x - s.x, p.z - s.z) >= EXTRACT_D && p.t0 - O.time >= EXTRACT_AGE) out.push({ x: p.x, z: p.z, r: 20, name: `spawn point ${p.n}` }); return out; }
export const COST = { spawn: 150, jeep: 300, osprey: 500, jet: 1500, drop: 100, gun: 40, ammo: 25, gear: 10 };
export const DIFFS = { easy: { n: 'Easy', obj: 3, lives: 20 }, normal: { n: 'Normal', obj: 4, lives: 10 }, hard: { n: 'Hard', obj: 5, lives: 5 } };
export const LIVES = [1, 2, 3, 5, 10, 15, 20, Infinity];
export const BUDGETS = [0, 500, 1000, 2000, 3000, 5000, 10000];
const MAX_SPAWNS = 6, SP_HP = 260, JEEP_DELAY = 30, DROP_DELAY = 20, MAX_CRATES = 6;
export const officerCount = size => Math.max(2, Math.floor(size / 6));

let O = null, H = null; // the running operation (host), and helpers from mode.js
export const opsState = () => O;
export function opsHelpers(h) { H = h; }
const other = t => t === 'A' ? 'B' : 'A';
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const rnd = a => a[(Math.random() * a.length) | 0];
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };

// ---------- where each side's HQ is
export function opsHQ(attTeam) {
  const att = SITES.defHQ ? SITES.start : FRONT.start;
  const def = SITES.defHQ || FRONT.dspawn.at(-1) || FRONT.points.at(-1);
  return { [attTeam]: { x: att.x, z: att.z }, [other(attTeam)]: { x: def.x, z: def.z } };
}
// ---------- the pool of possible objectives
function placeName(x, z) {
  let best = null, bd = 1e9;
  for (const s of [...FRONT.points, ...TOWNS, ...(SITES.ops || [])]) { const d = Math.hypot(s.x - x, s.z - z); if (d < bd) { bd = d; best = s; } }
  return best ? (bd < 400 ? best.n : 'near ' + best.n) : 'Map';
}
function candidates() {
  const C = {};
  const add = (type, x, z, n, extra) => (C[type] ||= []).push({ type, x, z, n: n || placeName(x, z), ...extra });
  for (const [type, list] of Object.entries(OBJ_SPOTS)) if (OTYPES[type]) for (const s of list) add(type, s.x, s.z, s.n, s.site ? { site: s.site } : null);
  const centres = [...FRONT.points, ...TOWNS];
  const inTown = (o, r) => centres.some(c => Math.hypot(c.x - o.x, c.z - o.z) < r);
  for (const w of WAREHOUSES) if (inTown(w, 260)) add('warehouse', w.x, w.z, placeName(w.x, w.z) + ' warehouse');
  for (const h of shuffle(HOUSES.filter(h => inTown(h, 200) && h.W >= 9))) { if ((C.hostage?.length || 0) < 14) add('hostage', h.x, h.z, placeName(h.x, h.z)); }
  // maps without the special sites still get documents, an officer, a 4x4 and a bomb, in buildings at the objectives
  const atPoints = shuffle(HOUSES.filter(h => FRONT.points.some(p => Math.hypot(p.x - h.x, p.z - h.z) < p.r)));
  if (!C.intel) for (const h of atPoints.slice(0, 3)) add('intel', h.x, h.z);
  if (!C.officer) for (const h of atPoints.slice(3, 6)) add('officer', h.x, h.z);
  if (!C.vehicle) for (const t of TOWNS.slice(0, 4)) add('vehicle', t.x + 20, t.z + 20, t.n);
  if (!C.bomb) for (const w of shuffle(WAREHOUSES.filter(w => inTown(w, 300))).slice(0, 3)) add('bomb', w.x, w.z);
  for (const b of BRIDGES) if (!C.bridge?.some(o => Math.hypot(o.x - b.x, o.z - b.z) < 30)) add('bridge', b.x, b.z, 'Bridge ' + placeName(b.x, b.z));
  return C;
}
function pickPool(hq, att, size) {
  const C = candidates(), big = PLAYX > 4000, gap = big ? 550 : 320, away = big ? 900 : 500;
  const pool = [];
  const ok = c => dist(c, hq[att]) > away && pool.every(p => dist(p, c) > gap) && Math.abs(c.x) < PLAYX - 60 && Math.abs(c.z) < PLAYZ - 60;
  for (let pass = 0; pass < 3 && pool.length < size; pass++)
    for (const type of shuffle(Object.keys(C))) {
      if (pool.length >= size) break;
      if (pass === 0 && pool.some(p => p.type === type)) continue;
      const c = shuffle([...C[type]]).find(ok); if (c) pool.push(c);
    }
  return pool;
}

// ---------- a figure for hostages, pilots and VIPs
const figMats = { shirt: new THREE.MeshStandardMaterial({ color: 0xc8c0a8, roughness: 0.9 }), pants: new THREE.MeshStandardMaterial({ color: 0x3e4250, roughness: 0.9 }), skin: new THREE.MeshStandardMaterial({ color: 0xc89a7a, roughness: 0.8 }), pilot: new THREE.MeshStandardMaterial({ color: 0x6a7048, roughness: 0.9 }), suit: new THREE.MeshStandardMaterial({ color: 0x24262c, roughness: 0.7 }), hood: new THREE.MeshStandardMaterial({ color: 0x2a2420, roughness: 1 }) };
export function makeFigure(type) {
  const g = new THREE.Group(), top = type === 'pilot' ? figMats.pilot : type === 'vip' ? figMats.suit : figMats.shirt, low = type === 'pilot' ? figMats.pilot : figMats.pants;
  const add = (geo, m, x, y, z, to = g) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = true; to.add(o); return o; };
  // each leg hangs from a hip joint, with a knee half way down, so they can walk and sit
  const legs = [-0.11, 0.11].map(x => {
    const hip = new THREE.Group(); hip.position.set(x, 0.86, 0); g.add(hip);
    add(new THREE.BoxGeometry(0.16, 0.44, 0.18), low, 0, -0.22, 0, hip);
    const knee = new THREE.Group(); knee.position.set(0, -0.44, 0); hip.add(knee);
    add(new THREE.BoxGeometry(0.15, 0.43, 0.16), low, 0, -0.215, 0, knee);
    return { hip, knee };
  });
  add(new THREE.BoxGeometry(0.42, 0.6, 0.24), top, 0, 1.15, 0);
  add(new THREE.BoxGeometry(0.11, 0.55, 0.12), top, -0.27, 1.12, 0.06); add(new THREE.BoxGeometry(0.11, 0.55, 0.12), top, 0.27, 1.12, 0.06);
  const head = add(new THREE.SphereGeometry(0.13, 10, 8), type === 'hostage' ? figMats.hood : figMats.skin, 0, 1.6, 0);
  g.rotation.order = 'YXZ';
  scene.add(g); return { g, legs, head, walk: 0 };
}
function poseFigure(f, x, z, yaw, moving, dt, hidden) {
  f.g.visible = !hidden; if (hidden) return;
  const y = heightAt(x, z);
  f.walk += moving ? dt * 9 : 0;
  const sw = moving ? Math.sin(f.walk) * 0.5 : 0;
  f.legs.forEach((l, k) => { l.hip.rotation.set(k ? -sw : sw, 0, 0); l.knee.rotation.x = moving ? -Math.max(0, Math.sin(f.walk + (k ? Math.PI : 0) + 1)) * 0.6 : 0; });
  // kneeling while waiting
  f.g.position.set(x, y - (moving ? 0 : 0.42), z); f.g.rotation.set(0, yaw, 0);
}
// riding in a vehicle: sat in the seat held for them, facing forward, moving with the body as it pitches and rolls
function seatFigure(f, v, spot) {
  const st = spot < 0 ? v.spec.escort : v.spec.seats[spot]; if (!st) return false;
  const w = toWorld(v, st.x, st.y, st.z);
  f.g.visible = true;
  f.legs.forEach((l, k) => { l.hip.rotation.set(1.45, 0, (k ? 1 : -1) * 0.1); l.knee.rotation.x = -1.4; });
  f.g.position.set(w.x, w.y - 0.86, w.z); f.g.rotation.set(v.pitch || 0, v.yaw, v.roll || 0);
  return true;
}
// planted charges and the bomb: a small box with a blinking light
const chargeMat = new THREE.MeshStandardMaterial({ color: 0x3a3a30, roughness: 0.7 }), blink = new THREE.MeshBasicMaterial({ color: 0xff3020 });
export function makeCharge() {
  const g = new THREE.Group(); const b = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.25, 0.3), chargeMat); b.position.y = 0.13; g.add(b);
  const l = new THREE.Mesh(new THREE.SphereGeometry(0.04, 6, 4), blink); l.position.set(0.12, 0.28, 0); g.add(l); g.light = l; scene.add(g); return g;
}
// spawn points: a radio crate under a tarp, with a mast and a team-coloured light
const spMat = new THREE.MeshStandardMaterial({ color: 0x4d5236, roughness: 0.85 }), spPole = new THREE.MeshStandardMaterial({ color: 0x5a5a56, roughness: 0.6, metalness: 0.4 });
const spLight = { A: new THREE.MeshBasicMaterial({ color: 0x6aa8e8 }), B: new THREE.MeshBasicMaterial({ color: 0xee7a5e }) };
export function makeSpawnMesh(team, x, z) {
  const g = new THREE.Group(); g.position.set(x, heightAt(x, z), z);
  const crate = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.55, 0.6), spMat); crate.position.y = 0.27; crate.castShadow = true; g.add(crate);
  const tarp = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.06, 1.6), spMat); tarp.position.set(-0.7, 0.03, 0); g.add(tarp);
  const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 2.4, 4), spPole); ant.position.set(0.3, 1.6, 0.18); g.add(ant);
  const l = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), spLight[team]); l.position.set(0.3, 2.8, 0.18); g.add(l);
  scene.add(g); return g;
}
const rmMesh = m => { if (m) scene.remove(m); };

// ---------- start
export function startOps(cfg) {
  clearOps();
  const att = cfg.attTeam, def = other(att), hq = opsHQ(att);
  const diff = DIFFS[cfg.diff] || DIFFS.normal, n = diff.obj;
  const pool = pickPool(hq, att, PLAYX > 4000 ? 12 : 10);
  // the attackers' targets: as many different kinds as possible
  const tg = []; for (const s of shuffle([...pool])) if (tg.length < n && !tg.some(t => t.type === s.type)) tg.push(s);
  for (const s of shuffle([...pool])) if (tg.length < n && !tg.includes(s)) tg.push(s);
  O = {
    att, def, hq, diff: cfg.diff || 'normal', livesCfg: cfg.lives ?? diff.lives, time: (cfg.minutes || 45) * 60, size: cfg.teamSize || 8,
    budget: { A: cfg.budget ?? 2000, B: cfg.budget ?? 2000 }, cmd: { A: null, B: null }, off: { A: new Set(), B: new Set() },
    sites: pool.map((c, i) => ({ id: i + 1, type: c.type, m: OTYPES[c.type].m, x: c.x, z: c.z, n: c.n, target: tg.includes(c), st: 'idle', prog: 0, user: null, ix: c.x, iz: c.z, held: 0, alert: false })),
    spawns: [], calls: [], using: new Map(), redeploys: new Map(), missions: [], marks: [], markN: 0, radioT: new Map(), arty: { A: [], B: [] }, artyT: { A: 60, B: 90 }, spN: 0, callN: 0, cmdT: { A: 4, B: 8 }, done: 0,
  };
  for (const s of O.sites) setupSite(s);
  for (const t of ['A', 'B']) placeGuns(t);
  return O;
}
// the spot you interact with has to be somewhere people (and bots) can walk to: just outside a building, not inside a wall
function reachable(s) {
  const ok = (x, z) => { const g = heightAt(x, z); return g > WATER + 0.3 && walkable(x, z) && isFree(x, z, 0.5, g + 0.4, g + 1.7); };
  if (ok(s.x, s.z)) return;
  for (let r = 2; r <= 30; r += 2) for (let k = 0; k < 16; k++) { const a = k / 16 * Math.PI * 2, x = s.x + Math.cos(a) * r, z = s.z + Math.sin(a) * r; if (ok(x, z)) { s.x = s.ix = x; s.z = s.iz = z; return; } }
}
function setupSite(s) {
  if (s.m !== 'steal' && s.m !== 'kill' && s.m !== 'hold') reachable(s);
  const g = heightAt(s.x, s.z);
  if (s.m === 'rescue') { s.fig = makeFigure(s.type); s.yaw = Math.random() * 6.28; }
  if (s.m === 'defuse') { s.charge = makeCharge(); s.charge.position.set(s.x, g, s.z); }
  if (s.m === 'retrieve') { s.charge = makeCharge(); s.charge.children[0].material = new THREE.MeshStandardMaterial({ color: s.type === 'blackbox' ? 0xe08020 : 0xd8d0b0 }); s.charge.light.visible = false; s.charge.position.set(s.x, g, s.z); }
  if (s.m === 'steal' && !NETF.client) spawnGuardVehicle(s);
  if (s.m === 'kill' && !NETF.client) spawnOfficer(s);
}
function spawnGuardVehicle(s) { const p = vehicleSpot(s.x, s.z, 25); s.veh = spawnVehicle(O.def, p.x, p.z, Math.random() * 6.28); s.veh.opsSite = s.id; s.vehT = 0; }
function spawnOfficer(s) {
  const a = makeActor({ team: O.def, role: 'marksman', name: `Colonel ${rnd(NAMES)}` }); new Brain(a);
  a.lives = 0; a.opsOfficer = s.id; s.actor = a;
  H.spawnAI(a, s.x + 2, s.z + 2, Math.random() * 6.28);
}
export function clearOps() {
  if (!O) return;
  for (const t of ['A', 'B']) for (const g of O.arty[t]) rmMesh(g.mesh);
  for (const s of O.sites) { rmMesh(s.fig?.g); rmMesh(s.charge); for (const f of s.fires || []) f.life = 0; }
  for (const v of vehicles) v.held?.clear();
  for (const p of O.spawns) { rmMesh(p.mesh); if (p.box) p.box.y1 = p.box.y0 = -100; }
  O = null;
}

// ---------- commanders and officers
export function setCommander(team, a) {
  if (!O) return; const old = O.cmd[team]; if (old) old.leader = false;
  O.cmd[team] = a; if (a) { a.leader = true; O.off[team].delete(a); H.feed({ info: `${a.isPlayer ? 'You are' : a.name + ' is'} ${TEAMS[team].short} commander`, t: 8 }); }
}
// a team with no commander (or one who left) gets a new one: a human if there is one, else a bot
export function refreshCommanders() {
  if (!O) return;
  for (const t of ['A', 'B']) {
    const c = O.cmd[t]; if (c && actors.includes(c) && c.team === t && !c.opsDriver && !c.opsOfficer) continue;
    const team = actors.filter(a => a.team === t && !a.opsOfficer && !a.opsDriver);
    setCommander(t, team.find(a => a.isPlayer || a.remote) || team[0] || null);
  }
  for (const t of ['A', 'B']) for (const a of [...O.off[t]]) if (!actors.includes(a) || a.team !== t) O.off[t].delete(a);
}
function autoOfficers(t) {
  const want = officerCount(O.size), team = actors.filter(a => a.team === t && a !== O.cmd[t] && !a.opsOfficer && !a.opsDriver);
  const order = [...team.filter(a => a.isPlayer || a.remote), ...team.filter(a => a.ai && ['rifleman', 'marksman', 'gunner'].includes(a.role)), ...team];
  for (const a of order) { if (O.off[t].size >= want) break; O.off[t].add(a); }
}
export const isOfficer = a => !!O && (O.off[a.team]?.has(a) || O.cmd[a.team] === a);
export function toggleOfficer(by, id) {
  if (!O || O.cmd[by.team] !== by) return 'Only the commander can appoint officers';
  const a = actors.find(x => x.id === id && x.team === by.team); if (!a || a === by) return 'Pick someone on your team';
  const S = O.off[by.team];
  if (S.has(a)) { S.delete(a); H.feed({ info: `${a.name} is no longer an officer`, t: 5 }); return null; }
  if (S.size >= officerCount(O.size)) return `You can have ${officerCount(O.size)} officers in this match`;
  S.add(a); H.feed({ info: `${a.name} is now an officer`, t: 5 }); return null;
}

// ---------- what a team controls: its HQ, its spawn points, finished objectives (attackers) or every site (defenders)
export function controlled(t, x, z) {
  if (!O) return false;
  const near = (p, r) => Math.hypot(p.x - x, p.z - z) < r;
  if (near(O.hq[t], 250)) return true;
  if (O.spawns.some(p => p.team === t && p.hp > 0 && near(p, 200))) return true;
  if (O.sites.some(s => (t === O.def ? s.st !== 'done' : s.st === 'done') && near(s, 200))) return true;
  return false;
}
const enemyNear = (t, x, z, r) => actors.some(e => e.alive && e.team !== t && e.downed <= 0 && Math.hypot(e.p.x - x, e.p.z - z) < r);
const landOK = (x, z) => Math.abs(x) < PLAYX - 20 && Math.abs(z) < PLAYZ - 20 && heightAt(x, z) > WATER + 0.4 && !inSea(x, z) && normalAt(x, z).y > 0.8;

// ---------- spending
export function placeSpawn(by, x, z) {
  if (!O || !isOfficer(by)) return 'Only the commander and officers can set spawn points';
  const t = by.team;
  if (O.budget[t] < COST.spawn) return `Not enough budget (${COST.spawn} needed)`;
  if (!landOK(x, z)) return 'Pick flat, dry ground';
  if (O.spawns.filter(p => p.team === t).length >= MAX_SPAWNS) return `Your team already has ${MAX_SPAWNS} spawn points: remove one first`;
  if (O.spawns.some(p => Math.hypot(p.x - x, p.z - z) < 40)) return 'Too close to another spawn point';
  if (enemyNear(t, x, z, 60)) return 'Enemies are too close to set one up there';
  const g = heightAt(x, z);
  let px = x, pz = z;
  for (let k = 0; k < 20 && !isFree(px, pz, 0.7, g + 0.2, g + 1.4); k++) { px = x + (Math.random() - .5) * 10; pz = z + (Math.random() - .5) * 10; }
  O.budget[t] -= COST.spawn;
  const p = { id: ++O.spN, team: t, x: px, z: pz, hp: SP_HP, by: by.name, n: 0, t0: O.time };
  p.n = Math.max(0, ...O.spawns.filter(q => q.team === t).map(q => q.n)) + 1;
  addSpawnBody(p);
  O.spawns.push(p);
  H.feed({ info: `${by.isPlayer ? 'You' : by.name} set up spawn point ${p.n}`, t: 6 }, t);
  return null;
}
function addSpawnBody(p) {
  const g = heightAt(p.x, p.z);
  p.mesh = makeSpawnMesh(p.team, p.x, p.z);
  if (!NETF.client) { p.box = addBox({ x0: p.x - 0.45, x1: p.x + 0.45, y0: g - 0.2, y1: g + 0.55, z0: p.z - 0.3, z1: p.z + 0.3, mat: 'wood', noClimb: true }); p.box.ops = p; }
}
export function removeSpawn(by, id) {
  if (!O) return 'No operation running';
  const p = O.spawns.find(q => q.id === id && q.team === by.team); if (!p) return 'That spawn point is gone';
  if (!isOfficer(by)) return 'Only the commander and officers can remove spawn points';
  breakSpawn(p, null, true); return null;
}
function breakSpawn(p, by, quiet) {
  p.hp = 0; rmMesh(p.mesh); if (p.box) p.box.y1 = p.box.y0 = -100;
  O.spawns.splice(O.spawns.indexOf(p), 1);
  if (!quiet) { explosionFx(p.x, heightAt(p.x, p.z) + 0.4, p.z, 0.6); H.feed({ info: `${TEAMS[p.team].short} spawn point ${p.n} destroyed${by ? ' by ' + by.name : ''}`, t: 6 }); if (by && by.team !== p.team) { O.budget[by.team] += 50; by.score += 150; } }
}
// shots and blasts against spawn points
export function hitObject(obj, b) {
  if (!O || NETF.client || !obj || obj.hp === undefined || obj.hp <= 0) return;
  if (b.shooter && b.shooter.team === obj.team) return;
  obj.hp -= 6 + b.w.dmg * b.dmgMul * 0.12;
  if (obj.hp <= 0) breakSpawn(obj, b.shooter);
}
export function blastObjects(x, y, z, r, owner) {
  if (!O || NETF.client) return;
  for (const p of [...O.spawns]) { const d = Math.hypot(p.x - x, p.z - z); if (d < r && (!owner || owner.team !== p.team)) { p.hp -= 420 * (1 - d / r); if (p.hp <= 0) breakSpawn(p, owner); } }
}
export function callJeep(by, x, z, force = false) {
  if (!O || O.cmd[by.team] !== by) return 'Only the commander can call in a 4x4';
  const t = by.team;
  if (O.budget[t] < COST.jeep) return `Not enough budget (${COST.jeep} needed)`;
  if (!landOK(x, z)) return 'Pick somewhere a 4x4 can drive to';
  if (!force && !controlled(t, x, z)) return 'Pick a place your team controls: HQ, a spawn point' + (t === O.att ? ' or a finished objective' : ' or one of your sites');
  O.budget[t] -= COST.jeep;
  O.calls.push({ id: ++O.callN, team: t, kind: 'jeep', x, z, t: JEEP_DELAY });
  H.feed({ info: `4x4 ordered: it leaves HQ in ${JEEP_DELAY} s`, t: 5 }, t);
  return null;
}
// a jet for the airfield: the most expensive thing the commander can buy
export function callJet(by, type = 'f35') {
  if (!O || O.cmd[by.team] !== by) return 'Only the commander can order a jet';
  const t = by.team;
  if (O.budget[t] < COST.jet) return `Not enough budget (${COST.jet} needed)`;
  const err = orderJet(t, type); if (err) return err;
  O.budget[t] -= COST.jet;
  H.feed({ info: `${type === 'v22' ? 'MV-22B Osprey' : type === 'a10' ? 'A-10C' : 'F-35A'} ordered: at the airfield in ${JET_DELAY} s`, t: 5 }, t);
  return null;
}
// a supply drop: what goes in it, and what that costs
export function dropCost(order) {
  let c = COST.drop;
  for (const [, n] of Object.entries(order.guns || {})) c += COST.gun * Math.max(0, n | 0);
  c += COST.ammo * Math.max(0, order.ammo | 0);
  for (const [, n] of Object.entries(order.gear || {})) c += COST.gear * Math.max(0, n | 0);
  return c;
}
export function cleanOrder(o) {
  const guns = {}, gear = {};
  for (const [id, n] of Object.entries(o?.guns || {})) if (WEAPONS[id] && (n | 0) > 0) guns[id] = Math.min(8, n | 0);
  for (const k of ['frag', 'smoke', 'bandage', 'medkit', 'plate']) if ((o?.gear?.[k] | 0) > 0) gear[k] = Math.min(20, o.gear[k] | 0);
  return { guns, gear, ammo: Math.max(0, Math.min(10, o?.ammo | 0)) };
}
function cargoFor(order) {
  const c = { guns: {}, attachments: {}, ammo: {}, gear: { frag: 0, smoke: 0, bandage: 0, medkit: 0, plate: 0 } };
  for (const [id, w] of Object.entries(WEAPONS)) {
    const n = order.guns[id] || 0; c.guns[id] = n;
    for (const [slot, values] of Object.entries(w.slots)) for (const v of values) { const k = stockedAttachment(id, slot, v); if (k) c.attachments[k] = (c.attachments[k] || 0) + n; }
    const cal = supplyCaliber({ id, def: w }); c.ammo[cal] = c.ammo[cal] || 0;
  }
  // each ammo box: 400 rounds of every rifle and pistol calibre, 3 rockets for each launcher
  for (const [id, w] of Object.entries(WEAPONS)) { const cal = supplyCaliber({ id, def: w }); c.ammo[cal] = (w.cal === 'rocket' ? 3 : w.cal === '40mm' ? 6 : w.cal === '.50' || w.cal === '.338' ? 60 : 400) * order.ammo; }
  for (const [k, n] of Object.entries(order.gear)) c.gear[k] = n;
  return c;
}
export function callDrop(by, x, z, raw, force = false) {
  if (!O || O.cmd[by.team] !== by) return 'Only the commander can call in supply drops';
  const t = by.team, order = cleanOrder(raw), cost = dropCost(order);
  if (cost <= COST.drop) return 'Put something in the drop first';
  if (O.budget[t] < cost) return `Not enough budget (${cost} needed)`;
  if (!landOK(x, z)) return 'Pick flat, dry ground';
  if (!force && !controlled(t, x, z)) return 'Pick a place your team controls: HQ, a spawn point' + (t === O.att ? ' or a finished objective' : ' or one of your sites');
  O.budget[t] -= cost;
  O.calls.push({ id: ++O.callN, team: t, kind: 'drop', x, z, t: DROP_DELAY, cargo: cargoFor(order) });
  H.feed({ info: `Supply drop on its way: ${DROP_DELAY} s`, t: 5 }, t);
  return null;
}
export const STD_DROP = { guns: { k7: 2, dmr: 1, l249: 1, rk7: 2 }, ammo: 4, gear: { frag: 6, smoke: 3, bandage: 8, medkit: 4, plate: 8 } };

// ---------- interacting with objectives: hold Use near the site (players), or just being there (bots)
export function setUsing(a, on) { if (O) { if (on) O.using.set(a, true); else O.using.delete(a); } }
const busy = a => !a.alive || a.downed > 0 || a.veh || a.action;
function wants(a) { if (a.isPlayer || a.remote) return O.using.has(a); return a.ai && !a.ai.tVis && a.ai.state !== 'engage'; }
function usersAt(x, z, r, team) { const out = []; for (const a of actors) if (a.team === team && !busy(a) && Math.hypot(a.p.x - x, a.p.z - z) < r && wants(a)) out.push(a); return out; }
function progress(s, who, dur, dt, kind) {
  if (!who.length) { if (s.user && !s.user.isPlayer && !s.user.remote) s.user = null; s.prog = Math.max(0, s.prog - dt * 0.5); if (s.prog === 0) s.act = null; return false; }
  if (s.act !== kind) { s.act = kind; s.prog = 0; }
  s.user = who[0]; s.prog += dt; s.dur = dur;
  if (s.prog >= dur) { s.prog = 0; s.act = null; s.user = null; return true; }
  return false;
}
function alertDefenders(s, text) { if (s.alert === text) return; s.alert = text; H.feed({ info: text, t: 8 }, O.def); H.alert?.(O.def, text); }
function complete(s, by) {
  s.st = 'done'; s.prog = 0; s.user = null; s.act = null; O.done++;
  O.budget[O.att] += 400; if (by) by.score += 500;
  H.feed({ info: `Objective complete: ${OTYPES[s.type].n} · ${s.n} (+400 budget)`, t: 10 }, O.att);
  H.feed({ info: `Lost: ${s.n}`, t: 8 }, O.def);
  H.big?.(O.att, `Objective complete · ${O.sites.filter(x => x.target && x.st === 'done').length} of ${O.sites.filter(x => x.target).length}`);
  sfx('win');
}
function foiled(s, by, text) { O.budget[O.def] += 150; if (by) by.score += 200; H.feed({ info: `${text} (+150 budget)`, t: 8 }, O.def); H.feed({ info: text, t: 8 }, O.att); }
const carrierOK = a => a && actors.includes(a) && a.alive && a.downed <= 0;
// ---------- people you escort can ride: they climb into a friendly vehicle with whoever leads them and sit there till
// they get out. The 4x4 has a spare rear seat for them; otherwise they hold a free passenger seat (-1 = the spare seat).
const ESC_PLACES = [3, 2];
const NAME = s => s.type === 'vip' ? 'The VIP' : `The ${s.type}`;
const vehOK = v => v && v.alive && vehicles.includes(v);
function escortPlace(v, skip = -9) {
  if (!vehOK(v)) return null;
  const taken = O.sites.filter(s => s.ride === v).map(s => s.rseat);
  if (v.spec.escort && !taken.includes(-1)) return -1;
  for (const i of ESC_PLACES) { const st = v.spec.seats[i]; if (i !== skip && st && !st.drive && !st.gun && !v.seats[i] && !taken.includes(i)) return i; }
  return null;
}
function board(s, v, spot) {
  s.ride = v; s.rseat = spot; s.moving = false; s.noRoom = false;
  if (spot >= 0) (v.held || (v.held = new Set())).add(spot);
  s.ix = v.x; s.iz = v.z;
  H.feed({ info: `${NAME(s)} got into the ${v.spec.name}`, t: 5 }, O.att);
}
// out of the vehicle on the side of their seat (or wherever there's room), standing on the ground
function unboard(s, quiet = false) {
  const v = s.ride; if (!v) return;
  if (s.rseat >= 0) v.held?.delete(s.rseat);
  s.ride = null;
  const st = (s.rseat < 0 ? v.spec.escort : v.spec.seats[s.rseat]) || { x: 0, z: 0 }, E = v.spec.exit, side = st.x < 0 ? -1 : 1;
  let put = null;
  for (const [lx, lz] of [[side * E.side, st.z], [-side * E.side, st.z], [0, E.rear], [0, E.front], [side * E.far, 0]]) {
    const w = toWorld(v, lx, 0, lz), g = heightAt(w.x, w.z);
    if (g > WATER + 0.2 && isFree(w.x, w.z, 0.4, g + 0.4, g + 1.7)) { put = w; break; }
  }
  if (!put) put = toWorld(v, side * E.side, 0, st.z);
  s.ix = put.x; s.iz = put.z; s.yaw = v.yaw;
  if (!quiet) H.feed({ info: `${NAME(s)} got out of the ${v.spec.name}`, t: 4 }, O.att);
}
// a friendly who's aboard and can lead them: the driver first
function leaderAboard(v, team) { const d = v.seats[0]; if (d && d.team === team && carrierOK(d)) return d; return v.seats.find(o => o && o.team === team && carrierOK(o)) || null; }
function updateSite(s, dt) {
  if (s.st === 'done') return;
  const A = O.att, D = O.def, hq = O.hq[A];
  switch (s.m) {
    case 'destroy': {
      if (s.st === 'idle') {
        if (progress(s, s.target ? usersAt(s.x, s.z, R_USE, A) : [], T.plant, dt, 'plant')) {
          s.st = 'planted'; s.fuse = T.fuse; s.planter = s.lastUser || null;
          s.charge = s.charge || makeCharge(); s.charge.visible = true; s.charge.position.set(s.x + 0.8, heightAt(s.x + 0.8, s.z), s.z);
          alertDefenders(s, `Charge planted at ${s.n}! Defuse it`); sfx('ammo');
        }
        if (s.user) s.lastUser = s.user;
      } else if (s.st === 'planted') {
        s.fuse -= dt;
        if (progress(s, usersAt(s.x, s.z, R_USE + 1, D), T.defuse, dt, 'defuse')) { const by = s.lastD; s.st = 'idle'; s.charge.visible = false; s.alert = false; foiled(s, by, `Charge at ${s.n} defused`); break; }
        if (s.user) s.lastD = s.user;
        if (s.fuse <= 0) {
          s.charge.visible = false;
          const g = heightAt(s.x, s.z);
          bigBlast(s.x, g + 1, s.z, s.planter);
          for (let k = 0; k < 4; k++) explosionFx(s.x + (Math.random() - .5) * 10, g + 2 + Math.random() * 4, s.z + (Math.random() - .5) * 10, 2.2);
          s.fires = [burn(s.x, g + 1, s.z, 2.6, 600), burn(s.x + 4, g + 0.5, s.z - 3, 1.6, 400)];
          complete(s, s.planter);
        }
      }
      return;
    }
    case 'retrieve': case 'rescue': {
      const rescue = s.m === 'rescue';
      if (s.st === 'idle') {
        if (progress(s, s.target ? usersAt(s.x, s.z, R_USE, A) : [], rescue ? T.free : T.take, dt, 'take')) { s.st = 'taken'; s.carrier = s.lastUser; alertDefenders(s, rescue ? `The ${s.type === 'vip' ? 'VIP' : s.type} at ${s.n} has been freed!` : `Something was taken from ${s.n}!`); }
        if (s.user) s.lastUser = s.user;
      } else if (s.st === 'taken') {
        let c = s.carrier;
        if (s.ride && !vehOK(s.ride)) unboard(s);
        if (s.ride) {
          // riding: they stay aboard while a friendly is with them; whoever is left in the vehicle leads them now
          if (!carrierOK(c) || c.team !== A || c.veh?.v !== s.ride) {
            const nb = leaderAboard(s.ride, A);
            if (nb) s.carrier = c = nb;
            else if (carrierOK(c) && c.team === A) unboard(s); // their leader got out and nobody's left with them: out they come too
            else { s.st = 'dropped'; s.carrier = null; break; }
          }
        }
        if (!carrierOK(c) || c.team !== A) { s.st = 'dropped'; s.carrier = null; break; }
        let cx = c.veh ? c.veh.v.x : c.p.x, cz = c.veh ? c.veh.v.z : c.p.z;
        // a bot carrying it home takes any friendly vehicle close by (with room for whoever it leads), and has it driven to HQ
        if (c.ai && !c.veh && !s.ride && (s.m === 'retrieve' || Math.hypot(s.ix - cx, s.iz - cz) < 6)) {
          const v = vehicles.find(v => v.alive && v.team === A && !(v === s.skipVeh && O.time > s.skipT) && Math.hypot(v.x - cx, v.z - cz) < 6 && !v.seats.some(o => o && !o.ai) && (!rescue || escortPlace(v) !== null));
          if (v) {
            const seat = !v.seats[0] ? 0 : [2, 3, 1].find(i => !v.seats[i] && !v.held?.has(i) && (!rescue || escortPlace(v, i) !== null));
            if (seat !== undefined && enterSeat(c, v, seat)) { const drv = v.seats[0]; if (drv?.ai) drv.ai.order = { x: hq.x, z: hq.z, stop: 12 }; cx = v.x; cz = v.z; }
          }
        }
        if (rescue && !s.ride) {
          // follows a couple of metres behind, at a jog; too far behind and they stop and wait.
          // When the leader is in a vehicle they go to it and climb in, if it's slow enough and there's room
          const v = c.veh?.v, d = Math.hypot(cx - s.ix, cz - s.iz);
          if (v) { const spot = escortPlace(v); if (spot !== null && d < 9 && Math.abs(v.speed) < 3) board(s, v, spot); else if (spot === null && !s.noRoom) { s.noRoom = true; H.feed({ info: `No room for ${NAME(s).replace(/^The/, 'the')} in the ${v.spec.name}`, t: 5 }, O.att); } }
          else s.noRoom = false;
          if (!s.ride) {
            if (d > 45) { s.st = 'dropped'; s.carrier = null; break; }
            const near = v ? Math.max(v.spec.half.x, 1) + 0.8 : 2.2;
            if (d > near) { const k = Math.min(1, (6.2 * dt) / d); s.ix += (cx - s.ix) * k; s.iz += (cz - s.iz) * k; s.yaw = Math.atan2(-(cx - s.ix), -(cz - s.iz)); s.moving = true; } else s.moving = false;
          }
        }
        if (s.ride) {
          s.ix = s.ride.x; s.iz = s.ride.z; s.moving = false; cx = s.ix; cz = s.iz;
          // a bot whose ride has got stuck (hardly moved in a minute) gets out and walks them home instead
          const k = s.rideChk;
          if (!k || k.v !== s.ride) s.rideChk = { v: s.ride, x: cx, z: cz, t: O.time };
          else if (k.t - O.time > 60) {
            if (c.ai && Math.hypot(cx - k.x, cz - k.z) < 10) { s.skipVeh = s.ride; s.skipT = O.time - 120; c.ai.order = null; c.ai.dismount = true; }
            s.rideChk = { v: s.ride, x: cx, z: cz, t: O.time };
          }
        } else {
          s.rideChk = null;
          if (!rescue) { s.ix = cx; s.iz = cz; s.moving = false; }
          // a bot walking to a vehicle it can't reach (no closer in a minute) leaves it and walks home
          const gk = c.ai && !c.veh ? c.ai.goal?.key : null, gv = gk?.startsWith('ride') ? vehicles.find(v => 'ride' + v.id === gk) : null, f = s.walkChk;
          if (!gv) s.walkChk = null;
          else if (!f || f.v !== gv) s.walkChk = { v: gv, d: Math.hypot(gv.x - cx, gv.z - cz), t: O.time };
          else if (f.t - O.time > 60) { const d = Math.hypot(gv.x - cx, gv.z - cz); if (d > f.d - 15) { s.skipVeh = gv; s.skipT = O.time - 120; } s.walkChk = null; }
        }
        if (extractions(A, s).some(e => Math.hypot(cx - e.x, cz - e.z) < e.r)) { if (s.ride) unboard(s, true); complete(s, c); }
      } else if (s.st === 'dropped') {
        s.moving = false;
        if (s.ride && !vehOK(s.ride)) unboard(s);
        let r = R_USE;
        if (s.ride) {
          // left in a vehicle with nobody to lead them: a friendly who gets in takes them on; the enemy can take them back
          // from it, standing next to it or sitting in it
          const v = s.ride; s.ix = v.x; s.iz = v.z; r = R_USE + Math.max(v.spec.half.f, v.spec.half.b);
          const nb = leaderAboard(v, A);
          if (nb) { s.st = 'taken'; s.carrier = nb; s.prog = 0; s.act = null; s.user = null; break; }
        }
        const att = usersAt(s.ix, s.iz, r, A), def = usersAt(s.ix, s.iz, r, D);
        if (s.ride) for (const o of s.ride.seats) if (o && o.team === D && carrierOK(o) && !def.includes(o)) def.push(o);
        if (att.length && !def.length) { if (progress(s, att, T.pick, dt, 'pick')) { s.st = 'taken'; s.carrier = s.lastUser; } if (s.user) s.lastUser = s.user; }
        else if (def.length) { if (progress(s, def, T.ret, dt, 'return')) { const by = s.lastD; if (s.ride) unboard(s, true); s.st = 'idle'; s.ix = s.x; s.iz = s.z; s.alert = false; foiled(s, by, rescue ? `The ${s.type} was recaptured` : `The ${OTYPES[s.type].n.split(' ').pop()} went back to ${s.n}`); } if (s.user) s.lastD = s.user; }
        else progress(s, [], 1, dt);
      }
      return;
    }
    case 'kill': {
      if (s.actor && !s.actor.alive) { complete(s, s.actor.lastAttacker); return; }
      if (s.actor && s.actor.alive) { s.ix = s.actor.p.x; s.iz = s.actor.p.z; }
      return;
    }
    case 'steal': {
      const v = s.veh;
      if (!v || !v.alive) { s.vehT = (s.vehT || 0) + dt; if (s.vehT > 60) spawnGuardVehicle(s); return; }
      s.ix = v.x; s.iz = v.z;
      // an attacker bot next to it gets in and drives it home
      if (!v.seats[0] && s.target) for (const a of actors) if (a.ai && a.team === A && !busy(a) && Math.hypot(a.p.x - v.x, a.p.z - v.z) < 5 && !a.ai.tVis) { if (enterSeat(a, v, 0)) { a.ai.order = { x: hq.x, z: hq.z, stop: 15 }; a.ai.ridingSince = undefined; } break; }
      const d = v.seats[0];
      if (d && d.team === A && !s.alert) alertDefenders(s, `The 4x4 at ${s.n} has been stolen!`);
      if (d && d.team === A && Math.hypot(v.x - hq.x, v.z - hq.z) < R_HQ + 10) { complete(s, d); v.team = A; }
      return;
    }
    case 'defuse': {
      if (s.charge) s.charge.light.visible = Math.sin(performance.now() / 150) > 0;
      if (progress(s, s.target ? usersAt(s.x, s.z, R_USE, A) : [], T.bomb, dt, 'bomb')) { if (s.charge) s.charge.visible = false; complete(s, s.lastUser); }
      if (s.user) { s.lastUser = s.user; alertDefenders(s, `Someone is working on the bomb at ${s.n}!`); }
      return;
    }
    case 'hold': {
      let att = 0, def = 0;
      for (const a of actors) if (a.alive && a.downed <= 0 && Math.hypot(a.p.x - s.x, a.p.z - s.z) < R_HOLD) { if (a.team === A) att++; else def++; }
      s.att = att; s.def = def;
      if (s.target && att > def) { s.held += dt; if (!s.alert) alertDefenders(s, `${s.n} is being taken!`); }
      if (s.held >= T.hold) { let by = null; for (const a of actors) if (a.team === A && a.alive && Math.hypot(a.p.x - s.x, a.p.z - s.z) < R_HOLD) by = a; complete(s, by); }
      return;
    }
  }
}
// spawn points can be taken apart by an enemy standing next to one
function updateSpawns(dt) {
  for (const p of [...O.spawns]) {
    const who = actors.filter(a => a.team !== p.team && !busy(a) && Math.hypot(a.p.x - p.x, a.p.z - p.z) < 2.6 && (a.ai ? !a.ai.tVis : O.using.has(a)));
    if (who.length) { p.dis = (p.dis || 0) + dt; p.disBy = who[0]; if (p.dis >= T.dismantle) breakSpawn(p, who[0]); } else p.dis = 0;
  }
}
function updateCalls(dt) {
  for (const c of [...O.calls]) {
    c.t -= dt; if (c.t > 0) continue;
    O.calls.splice(O.calls.indexOf(c), 1);
    if (c.kind === 'jeep') {
      // leave from the edge of HQ on the side it's heading, out of the way of anything parked there
      const hq = O.hq[c.team], dd = Math.hypot(c.x - hq.x, c.z - hq.z) || 1, s = vehicleSpot(hq.x + (c.x - hq.x) / dd * 60, hq.z + (c.z - hq.z) / dd * 60, 30);
      const v = spawnVehicle(c.team, s.x, s.z, Math.atan2(-(c.x - s.x), -(c.z - s.z)));
      const d = makeActor({ team: c.team, role: 'rifleman', name: `Driver ${rnd(NAMES)}` }); new Brain(d);
      d.lives = 0; d.opsDriver = true;
      H.spawnAI(d, s.x + 3, s.z, 0); enterSeat(d, v, 0);
      d.ai.order = { x: c.x, z: c.z, stop: 18 };
      H.feed({ info: `4x4 leaving HQ for the marked spot`, t: 5 }, c.team);
    } else {
      let cr = crates.filter(k => k.team === c.team); if (cr.length >= MAX_CRATES) removeCrate(cr[0]);
      spawnCrate(c.team, c.x, c.z, c.cargo);
      H.feed({ info: `Supply drop coming down`, t: 5 }, c.team);
    }
  }
}
// ---------- redeploying: on a big map, anyone away from the fight can move to one of their side's spawn points
// without spending a life. Stand still out of danger for 10 seconds.
export const REDEPLOY_T = 10;
export function redeploy(a, idx) {
  if (!O) return 'No operation running';
  if (!a.alive || a.downed > 0) return 'You need to be alive';
  if (a.veh) return 'Get out of the vehicle first';
  if (enemyNear(a.team, a.p.x, a.p.z, 150)) return 'Enemies are too close to redeploy';
  if (a.hp < 60 || (a.supp || 0) > 0.15 || a.bleed > 0.05) return 'Patch yourself up and get out of the fire first';
  const o = opsSpawnOptions(a)[idx]; if (!o) return 'That spawn point is gone';
  if (o.blocked) return 'Enemies are at that spawn point';
  if (Math.hypot(o.x - a.p.x, o.z - a.p.z) < 300) return 'You are already close to it';
  O.redeploys.set(a, { t: REDEPLOY_T, id: o.id, x: a.p.x, z: a.p.z, hp: a.hp });
  return null;
}
const tell = (a, text) => H.tell?.(a, text);
function updateRedeploys(dt) {
  for (const [a, r] of [...O.redeploys]) {
    const o = opsSpawnOptions(a).find(q => q.id === r.id);
    const why = !a.alive || a.downed > 0 || a.veh ? 'Redeploy cancelled' : !a.ai && Math.hypot(a.p.x - r.x, a.p.z - r.z) > 3 ? 'Redeploy cancelled: you moved' : a.hp < r.hp - 1 ? 'Redeploy cancelled: you were hit' : enemyNear(a.team, a.p.x, a.p.z, 150) ? 'Redeploy cancelled: enemies close' : !o || o.blocked ? 'Redeploy cancelled: the spawn point is gone or under attack' : null;
    if (why) { O.redeploys.delete(a); if (!a.ai) tell(a, why); continue; }
    r.t -= dt; a.redeployT = r.t;
    if (r.t > 0) continue;
    O.redeploys.delete(a); a.redeployT = 0;
    const lives = a.lives, eq = { ...a.eq };
    let x = o.x, z = o.z; for (let k = 0; k < 15; k++) { const g = heightAt(x, z); if (g > WATER + 0.3 && isFree(x, z, 0.45, g + 0.4, g + 1.8)) break; x = o.x + (Math.random() - .5) * 10; z = o.z + (Math.random() - .5) * 10; }
    const t = O.hq[other(a.team)], yaw = Math.atan2(-(t.x - x), -(t.z - z));
    if (a.ai) H.spawnAI(a, x, z, yaw); else if (a.isPlayer) H.respawnPlayerAt(x, z, yaw); else spawnActor(a, x, z, yaw);
    a.lives = lives; Object.assign(a.eq, eq);
    if (!a.ai) tell(a, `Redeployed to ${o.name}`);
  }
}
// bots far from their job move up to a spawn point near it
let botRedeployT = 0;
function botRedeploys(dt) {
  if ((botRedeployT -= dt) > 0) return; botRedeployT = 4;
  for (const a of actors) {
    if (!a.ai || !a.alive || a.veh || a.opsOfficer || a.opsDriver || O.redeploys.has(a) || a.ai.board) continue;
    if (O.sites.some(x => x.carrier === a && x.st === 'taken')) continue; // taking something home: keep going
    const s = a.ai.obj || opsGoal(a); if (!s) continue;
    const d = Math.hypot(s.x - a.p.x, s.z - a.p.z); if (d < 900) continue;
    const opts = opsSpawnOptions(a); let best = -1, bd = d - 700;
    opts.forEach((o, i) => { if (o.blocked) return; const e = Math.hypot(o.x - s.x, o.z - s.z); if (e < bd) { bd = e; best = i; } });
    if (best >= 0) redeploy(a, best);
  }
}
// ---------- artillery: five guns at each HQ, ten rounds each; the commander picks a spot and how many rounds
export const ARTY_GUNS = 5, ARTY_ROUNDS = 10;
// officers (players and bots) can call fire missions too: smaller ones, then a wait before their next one
export const OFF_ARTY_MAX = 6, OFF_ARTY_CD = 90, BOT_OFF_ARTY_CD = 150, BOT_OFF_RESERVE = 10;
// seconds until this officer can call another fire mission (0 = ready; the commander never waits)
export const artyWait = a => !O || !a || O.cmd[a.team] === a ? 0 : Math.max(0, Math.ceil(O.time - (O.artyCD?.get(a) ?? Infinity)));
const artyMats = { green: new THREE.MeshStandardMaterial({ color: 0x4d5236, roughness: 0.8 }), dark: new THREE.MeshStandardMaterial({ color: 0x2e3026, roughness: 0.7, metalness: 0.3 }) };
export function makeGunMesh(x, z, yaw) {
  const g = new THREE.Group(), y = heightAt(x, z); g.position.set(x, y, z); g.rotation.y = yaw;
  const add = (geo, m, px, py, pz, rx = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(px, py, pz); o.rotation.x = rx; o.castShadow = true; g.add(o); return o; };
  add(new THREE.BoxGeometry(1.6, 0.5, 1.4), artyMats.green, 0, 0.75, 0);
  add(new THREE.CylinderGeometry(0.55, 0.55, 0.25, 12), artyMats.dark, -1.0, 0.55, 0.3, 0).rotation.z = Math.PI / 2;
  add(new THREE.CylinderGeometry(0.55, 0.55, 0.25, 12), artyMats.dark, 1.0, 0.55, 0.3, 0).rotation.z = Math.PI / 2;
  add(new THREE.CylinderGeometry(0.09, 0.12, 4.6, 10), artyMats.dark, 0, 1.7, -1.6, -1.1);
  add(new THREE.BoxGeometry(0.14, 0.14, 3.4), artyMats.green, -0.5, 0.25, 1.9); add(new THREE.BoxGeometry(0.14, 0.14, 3.4), artyMats.green, 0.5, 0.25, 1.9);
  const shield = add(new THREE.BoxGeometry(1.9, 1.0, 0.08), artyMats.green, 0, 1.4, -0.75); shield.rotation.x = -0.15;
  scene.add(g); return g;
}
function placeGuns(t) {
  const hq = O.hq[t], other_ = O.hq[other(t)], face = Math.atan2(-(other_.x - hq.x), -(other_.z - hq.z));
  for (let i = 0; i < ARTY_GUNS; i++) {
    // a battery line behind the HQ, guns 14 m apart, pointing at the enemy
    const d = Math.hypot(other_.x - hq.x, other_.z - hq.z) || 1, bx = hq.x - (other_.x - hq.x) / d * 70, bz = hq.z - (other_.z - hq.z) / d * 70;
    const side = (i - (ARTY_GUNS - 1) / 2) * 14, px = -(other_.z - hq.z) / d, pz = (other_.x - hq.x) / d;
    let x = bx + px * side, z = bz + pz * side;
    for (let k = 0; k < 20 && !landOK(x, z); k++) { x = bx + px * side + (Math.random() - .5) * 40; z = bz + pz * side + (Math.random() - .5) * 40; }
    O.arty[t].push({ x, z, rounds: ARTY_ROUNDS, mesh: makeGunMesh(x, z, face) });
  }
}
export const artyLeft = t => O ? O.arty[t].reduce((n, g) => n + g.rounds, 0) : 0;
// flight time: about 12 s to lay the guns plus the shell's time in the air
export const artyDelay = (t, x, z) => { const h = O.hq[t]; return Math.round(12 + Math.hypot(x - h.x, z - h.z) / 330); };
export function callArty(by, x, z, n) {
  if (!O || !isOfficer(by)) return 'Only the commander and officers can call artillery';
  const cmd = O.cmd[by.team] === by, t = by.team; n = Math.max(1, Math.min(cmd ? ARTY_ROUNDS * ARTY_GUNS : OFF_ARTY_MAX, n | 0));
  if (!cmd && artyWait(by)) return `You can call another fire mission in ${artyWait(by)} s`;
  const left = artyLeft(t); if (!left) return 'The guns are out of rounds';
  if (Math.abs(x) > PLAYX || Math.abs(z) > PLAYZ) return 'That is off the map';
  if (O.missions.some(m => m.team === t && m.left > 0)) return 'A fire mission is already under way: wait for it to finish';
  n = Math.min(n, left);
  // take the rounds from the guns with most left
  for (let k = 0; k < n; k++) O.arty[t].sort((a, b) => b.rounds - a.rounds)[0].rounds--;
  const delay = artyDelay(t, x, z), d = Math.hypot(x - O.hq[t].x, z - O.hq[t].z);
  O.missions.push({ team: t, x, z, left: n, n, t: delay, gap: 0, spread: 18 + d * 0.004, by, who: by.name, fireT: 0, fired: 0 });
  if (!cmd) (O.artyCD ||= new Map()).set(by, O.time - (by.ai ? BOT_OFF_ARTY_CD : OFF_ARTY_CD));
  const close = actors.filter(f => f.alive && f.team === t && f !== by && Math.hypot(f.p.x - x, f.p.z - z) < 150).length;
  radio(t, by.name, `Fire mission, ${n} round${n > 1 ? 's' : ''}, ${placeName(x, z)}${close ? `. Danger close, ${close} of ours within 150 metres!` : ''}`);
  H.feed({ info: `Fire mission from ${by.isPlayer ? 'you' : by.name}: ${n} round${n > 1 ? 's' : ''}, splash in ${delay} s`, t: 8 }, t);
  return null;
}
function updateArty(dt) {
  for (const t of ['A', 'B']) for (const g of O.arty[t]) if (g.recoil > 0) { g.recoil -= dt; g.mesh.position.y = heightAt(g.x, g.z) - Math.max(0, g.recoil) * 0.4; }
  for (const m of [...O.missions]) {
    // the guns fire one after another (sound and flash at the HQ), then the rounds land the same way
    if (m.fired < m.n && (m.fireT -= dt) <= 0) { m.fireT = 1.2; m.fired++; const g = O.arty[m.team][m.fired % ARTY_GUNS]; explosionFx(g.x, heightAt(g.x, g.z) + 2.4, g.z, 0.5); g.recoil = 0.4; H.fx?.('gun', g.x, heightAt(g.x, g.z) + 2.4, g.z); }
    m.t -= dt;
    if (m.t <= 3 && !m.warned) { m.warned = true; H.incoming?.(other(m.team), m.x, m.z); H.incoming?.(m.team, m.x, m.z); }
    if (m.t > 0) continue;
    if ((m.gap -= dt) > 0) continue;
    m.gap = 1.2; m.left--;
    const r = m.spread * Math.sqrt(-2 * Math.log(Math.random() + 1e-9)) * 0.6, a = Math.random() * 6.28;
    const x = m.x + Math.cos(a) * r, z = m.z + Math.sin(a) * r, y = heightAt(x, z) + 0.3;
    shellBlast(x, y, z, m.by); H.fx?.('shell', x, y, z);
    if (m.left <= 0) { O.missions.splice(O.missions.indexOf(m), 1); H.feed({ info: 'Fire mission complete', t: 5 }, m.team); }
  }
}
// ---------- squads, marks on the map and requests
// every soldier who isn't the commander or an officer belongs to one officer's squad, shared out in turn
export function squadOf(a) {
  if (!O || !a || isOfficer(a)) return null;
  const offs = [...O.off[a.team]].filter(o => actors.includes(o)).sort((p, q) => p.id - q.id); if (!offs.length) return null;
  const men = actors.filter(x => x.team === a.team && !isOfficer(x) && !x.opsOfficer && !x.opsDriver).sort((p, q) => p.id - q.id);
  const i = men.indexOf(a); return i < 0 ? null : offs[i % offs.length];
}
const ENEMY_MARK = new Set(['inf', 'veh', 'esp', 'danger', 'pt']);
export function radio(team, who, text) { H.feed({ info: `[Radio] ${who}: ${text}`, t: 9, radio: true }, team); }
export { placeName };
// ---------- riding together (every mode): a driver calls riders in or tells everyone out; anyone on foot asks for a pickup
export function rideCall(a) {
  if (!a.alive || a.downed > 0) return 'Not now';
  if (a.jet?.spec.tilt) return ospreyCall(a, a.jet);
  const d2 = (v) => Math.hypot(v.x - a.p.x, v.z - a.p.z), v = a.veh?.v;
  if (v && a.veh.seat === 0) {
    const riders = v.seats.filter(o => o && o !== a);
    if (Math.abs(v.speed) < 2 && riders.some(o => o.ai)) { for (const o of riders) if (o.ai) o.ai.dismount = true; radio(a.team, a.name, 'Everyone out!'); return 'Everyone out'; }
    const free = [1, 2, 3].filter(i => !v.seats[i]); if (!free.length) return 'No free seats';
    const bots = actors.filter(o => o.ai && o.alive && o.team === a.team && !o.veh && o.downed <= 0 && !o.ai.tVis && !o.ai.board && !o.opsOfficer && !o.dragging && Math.hypot(o.p.x - v.x, o.p.z - v.z) < 70)
      .sort((p, q) => Math.hypot(p.p.x - v.x, p.p.z - v.z) - Math.hypot(q.p.x - v.x, q.p.z - v.z));
    let n = 0; for (const o of bots) { if (n >= free.length) break; o.ai.board = { v, seat: free[n], until: aiClock() + 30 }; n++; }
    radio(a.team, a.name, `4x4 leaving, ${free.length} seat${free.length > 1 ? 's' : ''} free, hop in!`);
    return n ? `${n} on their way: wait for them` : 'Nobody close enough to ride with you';
  }
  if (v) return 'You are a passenger: press F to get out';
  const cand = vehicles.filter(q => q.alive && q.team === a.team && q.seats[0]?.ai && q.seats.some((o, i) => i > 0 && !o)).sort((p, q) => d2(p) - d2(q))[0];
  const where = placeName(a.p.x, a.p.z);
  radio(a.team, a.name, `Need a pickup at ${where}`);
  if (!cand || d2(cand) > 900) return 'No 4x4 with a driver close enough';
  const drv = cand.seats[0]; drv.ai.order = { x: a.p.x, z: a.p.z, stop: 10, pickup: a };
  radio(a.team, drv.name, `${a.name}, on my way to you`);
  return `${drv.name} is coming for you`;
}
// any soldier: call the side's Osprey to come and pick you up, paid from the side's budget (500). It flies itself (nobody in the seat), lands nearby with
// the ramp toward you and waits about two and a half minutes with the ramp down; take the pilot's seat to fly it
export function callOsprey(a) {
  if (!O) return 'No operation running';
  if (!a.alive || a.downed > 0) return 'Not now';
  if (a.jet || a.p.ob) return a.jet?.spec.tilt || a.p.ob ? 'You are already in the Osprey' : 'Not from an aircraft';
  if (a.veh) return 'Get out of the vehicle first';
  const t = a.team, busy = jets.find(j => j.alive && j.team === t && j.call && j.call.by !== a && j.call.by?.alive);
  const j = freeOsprey(t, a.p.x, a.p.z, a);
  if (!j) return busy ? `The Osprey is already on its way to ${busy.call.by.name}` : jets.some(q => q.alive && q.team === t && q.spec.tilt) ? 'Somebody is flying the Osprey' : 'Your side has no Osprey: the commander can order one';
  if (j.call?.by !== a && O.budget[t] < COST.osprey) return `Not enough budget for an Osprey pickup (${COST.osprey} needed, ${Math.floor(O.budget[t])} left)`;
  const spot = landingSpot(a.p.x, a.p.z); if (!spot) return 'Nowhere flat and open for the Osprey to land near you';
  if (j.call?.by !== a) O.budget[t] -= COST.osprey; // calling again (moved on) changes the spot for free
  const eta = ospreyPickup(j, a, spot);
  radio(t, a.name, `Need an Osprey pickup at ${placeName(a.p.x, a.p.z)}`); radio(t, 'Osprey', `${a.name}, on our way, about ${eta} s`);
  return `The Osprey is coming for you (${COST.osprey} from the budget): about ${eta} s. It lands close by with the ramp toward you`;
}
pickupHooks.landed = (j, k) => { if (O) radio(j.team, 'Osprey', `${k.by?.name || 'Pickup'}, we're down at ${placeName(k.x, k.z)}, ramp down. Get aboard`); };
// the Osprey's pilot on the radio: on the ground with the ramp down, soldiers nearby come aboard (up to the seats
// free); landed again, everyone out; in the air with the ramp down, the green light: they jump one after another
function ospreyCall(a, j) {
  const riders = aboard(j).filter(o => o.ai);
  if (!j.onGround) {
    if (!riders.length) return 'Nobody aboard to jump';
    if (!j.rampOpen) return 'Lower the ramp first, then call the jump';
    j.jumpCall = true; radio(a.team, a.name, 'Green light! Go, go, go!'); return `${riders.length} jumping`;
  }
  if (!j.rampOpen) return 'Lower the ramp so they can get in or out';
  if (riders.length) { for (const o of riders) o.ai.dismount = true; radio(a.team, a.name, 'Everyone out!'); return 'Everyone out'; }
  const free = 24 - aboard(j).length - actors.filter(o => o.ai?.board?.j === j).length; if (free <= 0) return 'No free seats';
  const bots = actors.filter(o => o.ai && o.alive && o.team === a.team && !o.veh && !o.jet && !o.p.ob && o.downed <= 0 && !o.ai.tVis && !o.ai.board && !o.opsOfficer && !o.dragging && Math.hypot(o.p.x - j.x, o.p.z - j.z) < 140)
    .sort((p, q) => Math.hypot(p.p.x - j.x, p.p.z - j.z) - Math.hypot(q.p.x - j.x, q.p.z - j.z)).slice(0, free);
  for (const o of bots) o.ai.board = { j, until: aiClock() + 60 };
  radio(a.team, a.name, `Osprey lifting off, ${free} seats, get aboard!`);
  return bots.length ? `${bots.length} on their way: wait for them` : 'Nobody close enough to ride with you';
}
export function addMark(by, x, z, k) {
  if (!O) return 'No operation running';
  const off = isOfficer(by), cmd = O.cmd[by.team] === by;
  if (!['inf', 'veh', 'esp', 'danger', 'pt', 'go', 'def', 'rq4', 'rqd'].includes(k)) return 'Unknown mark';
  if ((k === 'go' || k === 'def') && !off) return 'Only officers and the commander can give orders';
  if ((k === 'rq4' || k === 'rqd') && (!off || cmd)) return cmd ? 'You are the commander: call it in directly' : 'Only officers can send requests';
  if (Math.abs(x) > PLAYX || Math.abs(z) > PLAYZ) return 'That is off the map';
  // a soldier's marks are seen by them and their squad's officer; officers' and the commander's by everyone;
  // requests go to the commander (and the officers)
  const scope = k === 'rq4' || k === 'rqd' ? 'cmd' : off ? 'team' : 'self';
  const mine = O.marks.filter(m => m.by === by.id); if (mine.length >= 12) O.marks.splice(O.marks.indexOf(mine[0]), 1);
  if (k === 'go' || k === 'def' || k === 'rq4' || k === 'rqd') for (const m of O.marks.filter(m => m.by === by.id && m.k === k)) O.marks.splice(O.marks.indexOf(m), 1); // one standing order or request of each kind
  const m = { id: ++O.markN, team: by.team, by: by.id, who: by.name, k, x, z, t: O.time, scope };
  O.marks.push(m);
  const where = placeName(x, z);
  if (k === 'go') radio(by.team, by.name, cmd ? `All units, move to ${where}` : `Squad, move to ${where}`);
  if (k === 'def') radio(by.team, by.name, cmd ? `All units, hold at ${where}` : `Squad, dig in at ${where}`);
  if (k === 'rq4') radio(by.team, by.name, `Commander, requesting a 4x4 at ${where}`);
  if (k === 'rqd') radio(by.team, by.name, `Commander, requesting supplies at ${where}`);
  return null;
}
export function removeMark(by, id) {
  const m = O?.marks.find(q => q.id === id && q.team === by.team); if (!m) return 'That mark is gone';
  if (m.by !== by.id && O.cmd[by.team] !== by && !(isOfficer(by) && m.scope === 'self')) return 'You can only remove your own marks';
  O.marks.splice(O.marks.indexOf(m), 1); return null;
}
export function relayMark(by, id) {
  const m = O?.marks.find(q => q.id === id && q.team === by.team); if (!m) return 'That mark is gone';
  if (!isOfficer(by)) return 'Only officers can relay marks';
  if (m.scope !== 'self') return 'The commander can already see that';
  m.scope = 'cmd'; m.who = `${m.who} via ${by.name}`;
  radio(by.team, by.name, `Commander, ${(MARK_NAMES[m.k] || 'contact').toLowerCase()} reported at ${placeName(m.x, m.z)}`);
  return null;
}
const MARK_NAMES = { inf: 'Enemy infantry', veh: 'Enemy vehicle', esp: 'Enemy spawn point', danger: 'Danger', pt: 'Point of interest' };
// the commander answers a request: a 4x4 or a standard supply drop, sent there even if it's not ground the team holds
export function approveReq(by, id, how) {
  const m = O?.marks.find(q => q.id === id && q.team === by.team); if (!m) return 'That request is gone';
  if (O.cmd[by.team] !== by) return 'Only the commander can answer requests';
  const r = how === 'jeep' ? callJeep(by, m.x, m.z, true) : callDrop(by, m.x, m.z, STD_DROP, true);
  if (!r) { O.marks.splice(O.marks.indexOf(m), 1); radio(by.team, by.name, `${m.who.split(' via ')[0]}, ${how === 'jeep' ? 'a 4x4 is on its way' : 'supplies are on their way'}`); }
  return r;
}
function canSee(m, v) {
  if (m.team !== v.team) return false;
  if (m.scope === 'team') return true;
  if (m.scope === 'cmd') return isOfficer(v);
  if (m.by === v.id) return true;
  const owner = actors.find(a => a.id === m.by);
  return !!owner && squadOf(owner) === v;
}
// orders a bot follows: its officer's latest, or the commander's
export function orderFor(a) {
  if (!O || a.opsOfficer || a.opsDriver) return null;
  const off = squadOf(a), cmd = O.cmd[a.team];
  const pick = who => who && O.marks.filter(m => m.by === who.id && (m.k === 'go' || m.k === 'def') && m.t - O.time < 480).at(-1);
  return pick(isOfficer(a) && a !== cmd ? cmd : off) || pick(cmd) || null;
}
// every bot reports what it sees: each group of enemies a bot on your side has eyes on gets an enemy mark for the
// whole team (moved along as they move, gone a minute and a half after the last sighting), with a call on the radio
function botSpotting(dt) {
  if ((O.spotT = (O.spotT || 0) - dt) > 0) return; O.spotT = 2;
  for (const t of ['A', 'B']) {
    const seen = (H.intel?.(t) || []).filter(q => q.exact && q.age < 5 && q.e?.alive && !q.e.jet);
    const groups = [];
    for (const q of seen) {
      const veh = !!q.e.veh, g = groups.find(g => g.veh === veh && Math.hypot(g.x - q.x, g.z - q.z) < 90);
      if (g) { g.n++; g.x += (q.x - g.x) / g.n; g.z += (q.z - g.z) / g.n; } else groups.push({ x: q.x, z: q.z, n: 1, veh });
    }
    for (const g of groups) {
      const k = g.veh ? 'veh' : 'inf';
      const old = O.marks.find(m => m.team === t && m.k === k && m.auto && Math.hypot(m.x - g.x, m.z - g.z) < 160);
      if (old) { old.x = g.x; old.z = g.z; old.t = O.time; old.n = Math.max(g.n, old.n || 1); continue; }
      let by = null, bd = 500; for (const a of actors) if (a.ai && a.alive && a.team === t && !a.jet) { const d = Math.hypot(a.p.x - g.x, a.p.z - g.z); if (d < bd) { bd = d; by = a; } }
      if (!by) continue;
      const autos = O.marks.filter(m => m.team === t && m.auto); if (autos.length >= 30) O.marks.splice(O.marks.indexOf(autos[0]), 1);
      O.marks.push({ id: ++O.markN, team: t, by: by.id, who: by.name, k, x: g.x, z: g.z, t: O.time, scope: 'team', auto: true, n: g.n });
      const rt = O.radioT.get(t);
      if (rt === undefined || rt - O.time > 6) { O.radioT.set(t, O.time); radio(t, by.name, g.veh ? `Enemy vehicle, ${placeName(g.x, g.z)}` : `Contact, ${g.n > 1 ? g.n + ' infantry' : 'enemy infantry'}, ${placeName(g.x, g.z)}`); }
    }
  }
}
function updateMarks(dt) {
  botSpotting(dt);
  for (const m of [...O.marks]) if (m.auto && m.t - O.time > 90) O.marks.splice(O.marks.indexOf(m), 1);
  for (const m of [...O.marks]) if (ENEMY_MARK.has(m.k) && m.t - O.time > 300) O.marks.splice(O.marks.indexOf(m), 1); // spotted enemies go stale after 5 minutes
}
// bot officers report what their squad sees, and ask for a ride when the squad is a long way from its job
function botOfficers(dt) {
  if ((O.offT = (O.offT || 0) - dt) > 0) return; O.offT = 6;
  for (const t of ['A', 'B']) for (const o of O.off[t]) {
    if (!o.ai || !o.alive || o === O.cmd[t]) continue;
    const last = O.radioT.get(o) || {}; const now = -O.time;
    const job = o.ai.obj, far = job && Math.hypot(job.x - o.p.x, job.z - o.p.z) > 1200;
    if (far && !o.veh && now - (last.r || -999) > 180 && !vehicles.some(v => v.alive && v.team === t && Math.hypot(v.x - o.p.x, v.z - o.p.z) < 350)) { addMark(o, o.p.x, o.p.z, 'rq4'); last.r = now; }
    O.radioT.set(o, last);
    botOfficerArty(o, t);
  }
}
// a bot officer calls a fire mission on a group of enemies its squad can see, when none of our own are close to them,
// the guns are free and there are rounds to spare (the last few are kept for the commander)
function botOfficerArty(o, t) {
  if (o.downed > 0 || artyWait(o) || artyLeft(t) <= BOT_OFF_RESERVE || O.missions.some(m => m.team === t)) return;
  const seen = (H.intel?.(t) || []).filter(q => q.exact && q.age < 10 && q.e?.alive && !q.e.jet && Math.hypot(q.x - o.p.x, q.z - o.p.z) < 700);
  let best = null, bs = 2.5;
  for (const q of seen) {
    const near = seen.filter(r => Math.hypot(r.x - q.x, r.z - q.z) < 50), s = near.reduce((n, r) => n + (r.e.veh ? 2 : 1), 0);
    if (s > bs && !actors.some(f => f.alive && f.team === t && Math.hypot(f.p.x - q.x, f.p.z - q.z) < 130)) {
      bs = s; best = { x: near.reduce((n, r) => n + r.x, 0) / near.length, z: near.reduce((n, r) => n + r.z, 0) / near.length };
    }
  }
  if (best) callArty(o, best.x, best.z, Math.min(OFF_ARTY_MAX, 2 + Math.round(bs)));
}
// ---------- the AI commander (when the team's commander is a bot)
function botCommander(t, dt) {
  const c = O.cmd[t]; if (!c || c.isPlayer || c.remote) return;
  if ((O.cmdT[t] -= dt) > 0) return; O.cmdT[t] = 12 + Math.random() * 6;
  if (O.off[t].size < officerCount(O.size)) autoOfficers(t);
  // requests from officers come first
  for (const m of O.marks.filter(q => q.team === t && (q.k === 'rq4' || q.k === 'rqd'))) {
    if (m.k === 'rq4' && O.budget[t] >= COST.jeep && !O.calls.some(k => k.team === t && k.kind === 'jeep')) { approveReq(c, m.id, 'jeep'); return; }
    if (m.k === 'rqd' && O.budget[t] >= dropCost(cleanOrder(STD_DROP))) { approveReq(c, m.id, 'drop'); return; }
  }
  // plenty in the bank and few jets: buy one (enemy jets about make it more likely)
  if (O.budget[t] >= COST.jet + 1000 && jets.filter(j => j.alive && j.team === t).length < 2 + (jets.some(j => j.alive && j.team !== t && !j.onGround) ? 1 : 0) && !jetsOnOrder(t).length && Math.random() < 0.5) { callJet(c, jets.some(j => j.alive && j.team !== t && !j.onGround) || Math.random() < 0.5 ? 'f35' : 'a10'); return; }
  const mine = O.spawns.filter(p => p.team === t), B = O.budget[t];
  const focus = t === O.att ? O.sites.filter(s => s.target && s.st !== 'done').sort((a, b) => dist(a, O.hq[t]) - dist(b, O.hq[t]))
    : O.sites.filter(s => s.st !== 'done').sort((a, b) => (b.alert ? 1 : 0) - (a.alert ? 1 : 0) || Math.random() - 0.5);
  // a spawn point within reach of what matters, short of it on the HQ side
  if (B >= COST.spawn && mine.length < Math.min(MAX_SPAWNS, t === O.att ? 3 : 4)) {
    for (const s of focus.slice(0, 3)) {
      if (mine.some(p => dist(p, s) < 450)) continue;
      const hq = O.hq[t], d = dist(s, hq) || 1, back = t === O.att ? 260 : 120;
      for (let k = 0; k < 12; k++) {
        const x = s.x + (hq.x - s.x) / d * back + (Math.random() - .5) * 120, z = s.z + (hq.z - s.z) / d * back + (Math.random() - .5) * 120;
        if (!placeSpawn(c, x, z)) return;
      }
    }
  }
  if ((O.artyT[t] -= 15) <= 0 && artyLeft(t) && !O.missions.some(m => m.team === t)) {
    const seen = [...(H.intel?.(t) || [])].filter(o => o.exact && o.age < 12);
    let best = null, bn = 3;
    for (const o of seen) {
      const n = seen.filter(q => Math.hypot(q.x - o.x, q.z - o.z) < 50).length;
      if (n > bn && !actors.some(f => f.alive && f.team === t && Math.hypot(f.p.x - o.x, f.p.z - o.z) < 130)) { bn = n; best = o; }
    }
    if (best) { O.artyT[t] = 120; callArty(c, best.x, best.z, Math.min(8, 2 + bn)); return; }
    O.artyT[t] = 0;
  }
  // someone is bringing something home on foot: a spawn point next to them, and a 4x4 sent to it
  if (t === O.att) for (const st of O.sites.filter(x => x.st === 'taken' && x.carrier && !x.carrier.veh)) {
    const c2 = st.carrier, far = Math.hypot(c2.p.x - O.hq[t].x, c2.p.z - O.hq[t].z) > 1200; if (!far) continue;
    // a spawn point a kilometre out on the way home works as an extraction point once it has been up a minute
    if (!O.spawns.some(q => q.team === t && Math.hypot(q.x - st.x, q.z - st.z) >= EXTRACT_D && Math.hypot(q.x - c2.p.x, q.z - c2.p.z) < 900) && O.budget[t] >= COST.spawn) {
      const hq = O.hq[t], d = Math.hypot(hq.x - st.x, hq.z - st.z) || 1, k = Math.min(1, (EXTRACT_D + 150) / d);
      for (let n = 0; n < 8; n++) if (!placeSpawn(c, st.x + (hq.x - st.x) * k + (Math.random() - .5) * 100, st.z + (hq.z - st.z) * k + (Math.random() - .5) * 100)) return;
    }
    let p = mine.find(q => Math.hypot(q.x - c2.p.x, q.z - c2.p.z) < 350);
    if (!p && O.budget[t] >= COST.spawn + COST.jeep && !placeSpawn(c, c2.p.x + 20, c2.p.z + 20)) p = O.spawns.at(-1);
    if (p && O.budget[t] >= COST.jeep && !O.calls.some(k => k.team === t && k.kind === 'jeep') && !vehicles.some(v => v.alive && v.team === t && Math.hypot(v.x - c2.p.x, v.z - c2.p.z) < 300)) { callJeep(c, p.x + 10, p.z + 10); return; }
  }
  // 4x4s to the front spawn point
  const vs = vehicles.filter(v => v.alive && v.team === t).length;
  if (B >= COST.jeep + COST.spawn && vs < 3 && mine.length && !O.calls.some(k => k.team === t && k.kind === 'jeep')) {
    const p = mine.sort((a, b) => dist(a, focus[0] || a) - dist(b, focus[0] || b))[0];
    if (!callJeep(c, p.x + 15, p.z + 15)) return;
  }
  if (O.budget[t] >= 1500 && mine.length && crates.filter(k => k.team === t).length < 2 && O.time < (O.lastDrop?.[t] ?? 1e9) - 180) { if (!callDrop(c, mine[0].x + 8, mine[0].z - 8, STD_DROP)) (O.lastDrop ||= {})[t] = O.time; }
}

// ---------- per frame (host)
export function updateOps(dt) {
  if (!O) return null;
  O.time -= dt;
  for (const s of O.sites) updateSite(s, dt);
  updateSpawns(dt); updateCalls(dt); updateRedeploys(dt); botRedeploys(dt); updateArty(dt); updateMarks(dt); botOfficers(dt);
  for (const t of ['A', 'B']) botCommander(t, dt);
  const targets = O.sites.filter(s => s.target);
  if (targets.every(s => s.st === 'done')) return O.att;
  if (O.time <= 0) return O.def;
  return null;
}
// visuals that every computer draws: hostages, charges
export function drawOps(view, dt) {
  if (!view) return;
  for (const s of view.sites) {
    const L = O && !NETF.client ? O.sites.find(x => x.id === s.id) : localSite(s);
    if (!L) continue;
    if (L.fig) {
      // riding: sat in their seat, following the vehicle every frame (not just when the host's update comes in)
      const rv = s.st !== 'done' && s.rv ? (O && !NETF.client ? L.ride : vehicleById(s.rv)) : null;
      if (!(rv?.alive && rv.spec && seatFigure(L.fig, rv, s.rs))) poseFigure(L.fig, s.ix, s.iz, s.yaw ?? L.yaw ?? 0, !!s.mv, dt, s.st === 'done' || s.hid);
    }
    if (L.charge && s.m === 'retrieve') { L.charge.visible = s.st === 'idle' || s.st === 'dropped'; L.charge.position.set(s.ix, heightAt(s.ix, s.iz), s.iz); }
    if (L.charge && s.m === 'destroy') { L.charge.visible = s.st === 'planted'; L.charge.light.visible = Math.sin(performance.now() / 120) > 0; }
  }
}
// on a joiner's computer: meshes for the sites and spawn points the host told us about
const local = new Map(), localSp = new Map();
function localSite(s) {
  let L = local.get(s.id);
  if (!L) {
    L = { id: s.id };
    if (s.m === 'rescue') L.fig = makeFigure(s.type);
    if (s.m === 'defuse' || s.m === 'retrieve' || s.m === 'destroy') { L.charge = makeCharge(); L.charge.position.set(s.x + (s.m === 'destroy' ? 0.8 : 0), heightAt(s.x, s.z), s.z); if (s.m === 'retrieve') L.charge.light.visible = false; }
    local.set(s.id, L);
  }
  if (s.st === 'done' && !L.burnt && s.m === 'destroy') { L.burnt = true; const g = heightAt(s.x, s.z); for (let k = 0; k < 3; k++) explosionFx(s.x + (Math.random() - .5) * 8, g + 2, s.z + (Math.random() - .5) * 8, 2.2); L.fires = [burn(s.x, g + 1, s.z, 2.6, 600)]; }
  return L;
}
const localGuns = [];
export function syncClientWorld(view) {
  // our own battery at HQ
  const gp = view?.arty?.pos || [];
  if (gp.length && !localGuns.length) { const t = view.att, h = view.hq; const me = gp[0]; const mine = Math.hypot(me[0] - h.A.x, me[1] - h.A.z) < Math.hypot(me[0] - h.B.x, me[1] - h.B.z) ? 'A' : 'B', en = h[mine === 'A' ? 'B' : 'A']; for (const [x, z] of gp) localGuns.push(makeGunMesh(x, z, Math.atan2(-(en.x - x), -(en.z - z)))); void t; }
  const seen = new Set();
  for (const p of view?.sp || []) { seen.add(p.id); if (!localSp.has(p.id)) localSp.set(p.id, makeSpawnMesh(p.team, p.x, p.z)); }
  for (const [id, m] of localSp) if (!seen.has(id)) { rmMesh(m); localSp.delete(id); }
  const ids = new Set((view?.sites || []).map(s => s.id));
  for (const [id, L] of local) if (!ids.has(id)) { rmMesh(L.fig?.g); rmMesh(L.charge); for (const f of L.fires || []) f.life = 0; local.delete(id); }
  // seats held for people being escorted, so this computer doesn't offer them to you
  for (const v of vehicles) v.held?.clear();
  for (const s of view?.sites || []) if (s.rv && s.rs >= 0 && s.st !== 'done') { const v = vehicleById(s.rv); if (v?.seats) (v.held || (v.held = new Set())).add(s.rs); }
  // supply crates
  const cs = new Set();
  for (const c of view?.cr || []) { cs.add(c.id); let k = crates.find(o => o.id === c.id); if (!k) k = spawnCrate(c.team, c.x, c.z, null, c.id, !c.l); }
  for (const k of [...crates]) if (!cs.has(k.id)) removeCrate(k);
}
export function clearClientOps() {
  for (const m of localGuns.splice(0)) rmMesh(m);
  for (const [, L] of local) { rmMesh(L.fig?.g); rmMesh(L.charge); for (const f of L.fires || []) f.life = 0; }
  local.clear(); for (const [, m] of localSp) rmMesh(m); localSp.clear();
}

// ---------- what one side is allowed to know (sent to joiners, and used by the host's own screens)
export function opsView(team, viewer = null) {
  if (!O) return null;
  const r1 = x => Math.round(x * 10) / 10;
  const mine = team === O.att;
  return {
    att: O.att, def: O.def, hq: O.hq, time: Math.round(O.time), diff: O.diff, lives: Number.isFinite(O.livesCfg) ? O.livesCfg : -1,
    budget: O.budget[team], cmd: O.cmd[team]?.id || 0, off: [...O.off[team]].map(a => a.id), offMax: officerCount(O.size),
    sites: O.sites.filter(s => !mine || s.target).map(s => ({ id: s.id, type: s.type, m: s.m, x: r1(s.x), z: r1(s.z), n: s.n, st: s.st, ix: r1(s.ix), iz: r1(s.iz), yaw: r1(s.yaw || 0), mv: s.moving ? 1 : 0, hid: 0, rv: vehOK(s.ride) ? s.ride.id : 0, rs: s.ride ? s.rseat : 0, nr: s.noRoom ? 1 : 0,
      p: s.dur ? Math.round(s.prog / s.dur * 100) / 100 : 0, act: s.act || null, u: s.user?.id || 0, held: Math.round(s.held || 0), fuse: s.st === 'planted' && (mine || s.alert) ? Math.round(s.fuse) : null,
      car: s.carrier?.id || 0, al: s.alert ? 1 : 0, ex: mine && (s.m === 'retrieve' || s.m === 'rescue') && s.st !== 'done' ? extractions(team, s).map(e => ({ x: r1(e.x), z: r1(e.z), n: e.name })) : null })),
    sp: O.spawns.map(p => ({ id: p.id, team: p.team, x: r1(p.x), z: r1(p.z), n: p.n, hp: p.team === team ? Math.round(p.hp / SP_HP * 100) : 0, dis: p.team === team ? 0 : Math.round((p.dis || 0) / T.dismantle * 100) })),
    calls: O.calls.filter(c => c.team === team).map(c => ({ kind: c.kind, x: r1(c.x), z: r1(c.z), t: Math.ceil(c.t) })),
    arty: { left: artyLeft(team), guns: O.arty[team].map(g => g.rounds), max: ARTY_GUNS * ARTY_ROUNDS, pos: O.arty[team].map(g => [r1(g.x), r1(g.z)]), omax: OFF_ARTY_MAX, wait: viewer ? artyWait(viewer) : 0 },
    fm: O.missions.filter(m => m.team === team).map(m => ({ x: r1(m.x), z: r1(m.z), n: m.n, left: m.left, t: Math.max(0, Math.ceil(m.t)), who: m.who || '' })),
    marks: viewer ? O.marks.filter(m => canSee(m, viewer)).map(m => ({ id: m.id, k: m.k, x: r1(m.x), z: r1(m.z), who: m.who, scope: m.scope, mine: m.by === viewer.id ? 1 : 0 })) : [],
    squad: viewer ? (squadOf(viewer)?.name || null) : null,
    cr: crates.map(c => ({ id: c.id, team: c.team, x: r1(c.x), z: r1(c.z), l: c.landed ? 1 : 0 })),
    done: O.sites.filter(s => s.target && s.st === 'done').length, of: O.sites.filter(s => s.target).length,
  };
}
// ---------- respawning
export function opsSpawnOptions(a) {
  if (!O) return [];
  const hq = O.hq[a.team];
  return [{ x: hq.x, z: hq.z, name: 'HQ', id: 0 }, ...O.spawns.filter(p => p.team === a.team).sort((x, y) => x.id - y.id).map(p => ({ x: p.x, z: p.z, name: `Spawn point ${p.n}`, id: p.id, blocked: enemyNear(a.team, p.x, p.z, 40) }))];
}
// where each bot should be
export function opsGoal(a) {
  if (!O) return null;
  if (a.opsOfficer) { const s = O.sites.find(x => x.id === a.opsOfficer); return s ? { x: s.x + 3, z: s.z + 3, key: 'off' + s.id, hold: 'crouch' } : null; }
  const A = O.att, rnd2 = (k, r) => { const h = Math.sin(a.id * 12.9898 + k * 78.233) * 43758.5453; return (h - Math.floor(h) - 0.5) * r; };
  // carrying something home always comes first; otherwise an order from the squad's officer (or the commander)
  const ord = !O.sites.some(s => s.carrier === a && s.st === 'taken') ? orderFor(a) : null;
  if (ord) return { x: ord.x + rnd2(9, 30), z: ord.z + rnd2(10, 30), key: 'ord' + ord.id, push: ord.k === 'go' || Math.hypot(ord.x - a.p.x, ord.z - a.p.z) > 80, hold: ord.k === 'def' ? 'crouch' : undefined };
  if (a.team === A) {
    // carrying something (or leading a hostage) home
    const carry = O.sites.find(s => s.carrier === a && s.st === 'taken');
    if (carry) {
      const v = !carry.ride && vehicles.find(v => v.alive && v.team === A && !(v === carry.skipVeh && O.time > carry.skipT) && Math.hypot(v.x - a.p.x, v.z - a.p.z) < 160 && v.seats.some((o, i) => !o && !v.held?.has(i)) && !v.seats.some(o => o && !o.ai) && (carry.m !== 'rescue' || escortPlace(v) !== null));
      if (v && Math.hypot(O.hq[A].x - a.p.x, O.hq[A].z - a.p.z) > 400) return { x: v.x, z: v.z, key: 'ride' + v.id, push: true };
      const e = extractions(A, carry).sort((p, q) => Math.hypot(p.x - a.p.x, p.z - a.p.z) - Math.hypot(q.x - a.p.x, q.z - a.p.z))[0];
      return { x: e.x, z: e.z, key: 'home' + e.name, push: true };
    }
    const open = O.sites.filter(s => s.target && s.st !== 'done'); if (!open.length) return null;
    // things lying on the ground get picked up first
    const loose = open.find(s => s.st === 'dropped' && Math.hypot(s.ix - a.p.x, s.iz - a.p.z) < 400);
    let s = loose || open.find(x => x.id === a.ai.opsSite);
    if (!s) { const team = actors.filter(o => o.team === A && o.ai && !o.opsDriver); const i = team.indexOf(a); s = open[(i < 0 ? 0 : i) % open.length]; }
    a.ai.opsSite = s.id;
    // two in each group go right to the spot to do the job; the rest cover from round about
    const sapper = actors.filter(o => o.team === A && o.ai?.opsSite === s.id && o.alive).slice(0, 2).includes(a);
    const near = sapper || s.m === 'hold';
    const tx = s.st === 'dropped' || s.st === 'taken' ? s.ix : s.x, tz = s.st === 'dropped' || s.st === 'taken' ? s.iz : s.z;
    if (s.m === 'kill' && s.actor?.alive) return { x: s.actor.p.x, z: s.actor.p.z, key: 'hunt' + s.id, push: true };
    if (s.m === 'steal' && s.veh?.alive) return { x: s.veh.x, z: s.veh.z, key: 'steal' + s.id, push: true };
    return near ? { x: tx + rnd2(1, 2), z: tz + rnd2(2, 2), key: 'do' + s.id + s.st, push: true } : { x: tx + rnd2(3, 40), z: tz + rnd2(4, 40), key: 'cov' + s.id, push: true };
  }
  // defenders: anything under attack first, then everyone spread over the sites
  const hot = O.sites.filter(s => s.st !== 'done' && (s.st === 'planted' || s.st === 'taken' || s.st === 'dropped' || (s.m === 'defuse' && s.alert) || (s.m === 'hold' && s.att > 0) || (s.m === 'steal' && s.alert)));
  const nearHot = hot.sort((x, y) => Math.hypot(x.ix - a.p.x, x.iz - a.p.z) - Math.hypot(y.ix - a.p.x, y.iz - a.p.z))[0];
  if (nearHot && Math.hypot(nearHot.ix - a.p.x, nearHot.iz - a.p.z) < 700) {
    if (nearHot.st === 'taken' && nearHot.carrier) { const c = nearHot.carrier; return { x: c.p.x, z: c.p.z, key: 'chase' + nearHot.id, push: true }; }
    return { x: nearHot.ix + rnd2(5, 3), z: nearHot.iz + rnd2(6, 3), key: 'save' + nearHot.id + nearHot.st, push: true };
  }
  const open = O.sites.filter(s => s.st !== 'done'); if (!open.length) return null;
  let s = open.find(x => x.id === a.ai.opsSite);
  if (!s) { const team = actors.filter(o => o.team !== A && o.ai && !o.opsOfficer && !o.opsDriver); const i = team.indexOf(a); s = open[(i < 0 ? 0 : i) % open.length]; a.ai.opsSite = s.id; }
  const far = Math.hypot(s.x - a.p.x, s.z - a.p.z) > 120;
  return { x: s.x + rnd2(7, 50), z: s.z + rnd2(8, 50), key: 'guard' + s.id, hold: far ? undefined : a.role === 'marksman' ? 'prone' : 'crouch', push: far };
}
// where a bot comes back after dying: the spawn point nearest its job, or HQ
export function opsBotSpawn(a) {
  const opts = opsSpawnOptions(a).filter(o => !o.blocked);
  const s = O.sites.find(x => x.id === a.ai?.opsSite) || O.sites.find(x => x.st !== 'done') || opts[0];
  return opts.sort((x, y) => Math.hypot(x.x - s.x, x.z - s.z) - Math.hypot(y.x - s.x, y.z - s.z))[0] || opts[0];
}
export function opsTeamLives(t) { let n = 0; for (const a of actors) if (a.team === t && !a.opsOfficer && !a.opsDriver) n += Math.max(0, a.lives); return n; }
void chestPos; void kill; void puff; void PRIMARIES; void SECONDARIES; void PISTOLS;
