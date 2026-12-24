// The campaign's war on Harrow Reach: PSYCHO (you, team A) against OPERA (the AI army, team B), with no end.
// Every town, city, village and site has an owner, a garrison and the supplies it sends its owner. OPERA keeps sending
// battle groups against the nearest places you hold and takes them if nobody stops it, also while you're away: the time
// since you last played is fought out when you come back. Near you the war is real: a garrison is soldiers on the street
// and a battle group marching in is a squad coming down the road. Take a place by killing its garrison and standing in
// its centre. Side missions (in the spirit of Ghost Recon Wildlands): take out an officer, blow up a weapons cache,
// steal plans, free a prisoner. For now the war is kept in this browser; the shared save comes in a later stage.
import { WORLD, initWorld } from './reach.js';
import { heightAt, WATER } from './terrain.js';
import { actors, makeActor, spawnActor, NETF } from './actors.js';
import { Brain, aiCfg } from './ai.js';
import { navWindow, navWindowAt, buildFine } from './nav.js';
import { spawnVehicle, removeVehicle } from './vehicles.js';
import { isFree } from './collide.js';
import { disposeTree } from './bake.js';
import { NAMES, RANKS } from './data.js';
import { sfx } from './audio.js';

const SAVE = 'cc-war-v1';
const LIVE = 950, UNLIVE = 1350, MAXFOE = 22, MAXFRIEND = 8, HOLD = 15;
const RES = ['fuel', 'ammo', 'med', 'mat', 'man'];
const CAP = { city: 60, town: 22, village: 8, hq: 60, airfield: 30, depot: 12, quarry: 10, outpost: 10, mast: 8, works: 10 };
const zoneR = n => n.kind === 'city' ? 130 : n.kind === 'town' ? 85 : n.kind === 'village' ? 55 : n.kind === 'airfield' ? 120 : n.kind === 'hq' ? 90 : 45;
export const WAR = { on: false, nodes: [], byId: new Map(), stock: {}, eStock: {}, groups: [], missions: [], clock: 0, tickT: 0, saveT: 0, offT: 0, intelT: 0, squad: [], msgs: [] };
let player = null, GAMEref = null;
const say = (m, t = 5) => { if (GAMEref) GAMEref.msg = m; WAR.msgs.unshift({ m, t: WAR.clock }); if (WAR.msgs.length > 20) WAR.msgs.pop(); };
const xp = (n, why) => { import('./progress.js').then(m => m.addXP?.(n, why)).catch(() => {}); };
const yawTo = (x, z, tx, tz) => Math.atan2(-(tx - x), -(tz - z));
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

// ---------------------------------------------------------------- the war's starting state, or the saved one
function fresh() {
  const W = initWorld(), P = W.bases.P, E = W.bases.E;
  WAR.nodes = [];
  for (const p of W.places) WAR.nodes.push({ id: p.id, n: p.n, kind: p.kind, x: p.x, z: p.z, r: p.r, sup: p.supply || {} });
  for (const s of W.sites) WAR.nodes.push({ id: s.id, n: s.n, kind: s.kind, x: s.x, z: s.z, r: s.r, sup: s.supply || {}, site: true, side: s.side });
  for (const n of WAR.nodes) {
    // a foothold round Fort Albion and Westbrook Field is yours, everything else OPERA's
    n.own = n.side ? n.side : dist(n, P) < 6500 || dist(n, W.bases.airP) < 2500 ? 'P' : 'E';
    n.g = Math.round((CAP[n.kind] || 10) * (n.own === 'P' ? 0.35 : 0.7));
    n.ruin = 0;
  }
  WAR.byId = new Map(WAR.nodes.map(n => [n.id, n]));
  WAR.stock = { fuel: 40, ammo: 60, med: 30, mat: 40, man: 30 };
  WAR.eStock = { fuel: 80, ammo: 120, med: 60, mat: 80, man: 120 };
  WAR.groups = []; WAR.missions = []; WAR.clock = 0; WAR.offT = 3600; WAR.offP = 5400; WAR.intelT = 0;
}
function load() {
  fresh();
  let s = null; try { s = JSON.parse(globalThis.localStorage?.getItem(SAVE) || 'null'); } catch {}
  if (!s || s.v !== 1) return 0;
  for (const [id, own, g, ruin] of s.own) { const n = WAR.byId.get(id); if (n) Object.assign(n, { own, g, ruin: ruin || 0 }); }
  Object.assign(WAR.stock, s.stock); Object.assign(WAR.eStock, s.eStock);
  WAR.groups = (s.groups || []).filter(g => WAR.byId.has(g.to)); WAR.offT = s.offT ?? 3600; WAR.offP = s.offP ?? 5400;
  WAR.clock = s.clock || 0;
  return Math.max(0, (Date.now() - (s.t || Date.now())) / 1000);
}
export function saveWar() {
  if (!WAR.nodes.length) return;
  const s = { v: 1, t: Date.now(), clock: WAR.clock, own: WAR.nodes.map(n => [n.id, n.own, Math.round(n.g), n.ruin]), stock: WAR.stock, eStock: WAR.eStock, groups: WAR.groups.map(g => ({ id: g.id, side: g.side || 'E', x: g.x, z: g.z, n: g.n, to: g.to, from: g.from })), offT: WAR.offT, offP: WAR.offP };
  try { globalThis.localStorage?.setItem(SAVE, JSON.stringify(s)); } catch {}
}
export function resetWarSave() { try { globalThis.localStorage?.removeItem(SAVE); } catch {} }

// ---------------------------------------------------------------- the war as numbers (everywhere you aren't)
let gid = 1;
function strategic(dt) {
  const h = dt / 3600;
  // supplies from what each side holds
  for (const n of WAR.nodes) { const S = n.own === 'P' ? WAR.stock : WAR.eStock; for (const k in n.sup) S[k] = Math.min(9999, (S[k] || 0) + n.sup[k] * h * (n.ruin ? 0.5 : 1)); }
  WAR.eStock.man += 6 * h; // OPERA brings men in from over the border
  // garrisons fill up from each side's manpower
  for (const n of WAR.nodes) {
    if (n.live) continue;
    const cap = CAP[n.kind] || 10, S = n.own === 'P' ? WAR.stock : WAR.eStock, want = cap * (n.own === 'P' ? 0.5 : 0.8);
    if (n.g < want && S.man >= 1) { const add = Math.min(want - n.g, 4 * h * (n.kind === 'city' ? 3 : 1), S.man); n.g += add; S.man -= add; }
    n.ruin = Math.max(0, n.ruin - h / 12); // the holder rebuilds over half a day
  }
  // offensives: a battle group sets off from the side's place nearest the other side's ground towards the nearest place
  // the other side holds (OPERA every couple of hours, PSYCHO's own AI a little less often), so the line moves both ways
  for (const side of ['E', 'P']) {
    const k = side === 'E' ? 'offT' : 'offP';
    WAR[k] = (WAR[k] ?? 3600) - dt;
    const S = side === 'E' ? WAR.eStock : WAR.stock, mine = WAR.groups.filter(g => (g.side || 'E') === side).length;
    if (WAR[k] > 0 || mine >= (side === 'E' ? 3 : 2) || S.man < 16) continue;
    WAR[k] = (side === 'E' ? 5400 : 8100) * (0.7 + Math.random() * 0.6);
    let best = null, bd = 1e9;
    for (const t of WAR.nodes) if (t.own !== side && t.kind !== 'hq') for (const f of WAR.nodes) if (f.own === side && f.g > 6) { const d = dist(f, t); if (d < bd && d > 300) { bd = d; best = [f, t]; } }
    if (!best) continue;
    const [f, t] = best, n = 10 + Math.round(Math.random() * 6);
    S.man -= n; f.g -= 2;
    WAR.groups.push({ id: gid++, side, x: f.x, z: f.z, n, to: t.id, from: f.id });
    if (side === 'E' && (WAR.intelT > 0 || dist(t, player.p) < 3000)) say(`OPERA is moving on ${t.n}`, 6);
  }
  // battle groups march (about 1.6 m/s with halts) and fight it out where they arrive; defenders dug in count for more
  for (const g of [...WAR.groups]) {
    const t = WAR.byId.get(g.to), side = g.side || 'E'; if (!t) { drop(g); continue; }
    if (g.live) continue;
    const d = dist(g, t);
    if (d > zoneR(t)) { const s = Math.min(d, 1.6 * dt); g.x += (t.x - g.x) / d * s; g.z += (t.z - g.z) / d * s; continue; }
    if (t.own === side) { t.g += g.n; drop(g); continue; }
    const k = Math.min(1, dt / 600);
    const lg = Math.min(g.n, t.g * 0.9 * k + 0.2 * k), lt = Math.min(t.g, g.n * 0.45 * k + 0.15 * k);
    g.n -= lg; t.g -= lt;
    const near = dist(t, player.p) < 5000;
    if (t.g <= 0.5) { t.own = side; t.g = Math.max(2, g.n * 0.7); drop(g); if (side === 'E') say(`OPERA has taken ${t.n}`, 7); else if (near) say(`PSYCHO troops took ${t.n}`, 6); }
    else if (g.n <= 0.5) { drop(g); if (near) say(side === 'E' ? `${t.n} held off an OPERA attack` : `The attack on ${t.n} failed`, 6); }
  }
}
function drop(g) { const i = WAR.groups.indexOf(g); if (i >= 0) WAR.groups.splice(i, 1); }

// ---------------------------------------------------------------- soldiers on the ground near you
let ni = 0;
function newSoldier(team, role, tag, name) {
  const a = makeActor({ team, role, name: name || `${RANKS[ni % RANKS.length]} ${NAMES[(ni * 7) % NAMES.length]}` }); ni++;
  new Brain(a); a.camp = tag; return a;
}
function spot(c, spread) {
  for (let k = 0; k < 30; k++) {
    const x = c.x + (Math.random() - .5) * spread, z = c.z + (Math.random() - .5) * spread, g = heightAt(x, z);
    if (g < WATER + 0.3 || !isFree(x, z, 0.45, g + 0.4, g + 1.8)) continue;
    return { x, z };
  }
  return null;
}
function put(a, c, spread, face) { const s = spot(c, spread) || spot(c, spread * 2); if (!s) return false; spawnActor(a, s.x, s.z, face ? yawTo(s.x, s.z, face.x, face.z) : Math.random() * 6.28); a.ammo.forEach(m => m.reserve *= 2); a.ai.reset(); return true; }
function removeActor(a) { a.alive = false; a.body?.root.parent?.remove(a.body.root); if (a.body) disposeTree(a.body.root); const i = actors.indexOf(a); if (i >= 0) actors.splice(i, 1); }
const ROLES = ['rifleman', 'rifleman', 'gunner', 'medic', 'marksman', 'at', 'smg', 'rifleman'];
const count = (pred) => actors.reduce((k, a) => k + (a.alive && a.camp && pred(a) ? 1 : 0), 0);

// a place near you comes alive: its garrison takes up positions (only as many at once as a fight needs)
function liven(n) {
  n.live = true; n.spawned = 0;
  if (n.own === 'E' || count(a => a.team === 'A') < MAXFRIEND) topUp(n);
}
function topUp(n) {
  const team = n.own === 'P' ? 'A' : 'B', here = count(a => a.camp.node === n);
  const max = team === 'B' ? Math.min(n.kind === 'city' || n.kind === 'hq' ? 14 : n.kind === 'town' || n.kind === 'airfield' ? 10 : 6, MAXFOE - count(a => a.team === 'B')) : Math.min(5, MAXFRIEND - count(a => a.team === 'A'));
  const left = Math.floor(n.g) - here;
  for (let k = 0; k < Math.min(max - here, left); k++) {
    const a = newSoldier(team, ROLES[(n.spawned++) % ROLES.length], { node: n });
    // the first few hold the centre, the rest come in from round about (reinforcements)
    const far = here + k > 6 ? zoneR(n) * 2.2 : zoneR(n) * 1.3;
    if (!put(a, n, far, n)) { removeActor(a); break; }
  }
}
function unliven(n) {
  n.live = false;
  for (const a of [...actors]) if (a.camp?.node === n) removeActor(a);
  delete n.hold;
}
// an OPERA battle group marching near you is a real squad on the road
function livenGroup(g) {
  g.live = true;
  const t = WAR.byId.get(g.to), team = (g.side || 'E') === 'E' ? 'B' : 'A';
  const k = Math.min(Math.floor(g.n), 12, team === 'B' ? MAXFOE - count(a => a.team === 'B') : MAXFRIEND + 6 - count(a => a.team === 'A'));
  for (let i = 0; i < k; i++) { const a = newSoldier(team, ROLES[i % ROLES.length], { group: g }); if (!put(a, g, 30, t)) { removeActor(a); break; } }
}
function unlivenGroup(g) {
  g.live = false;
  const alive = actors.filter(a => a.camp?.group === g && a.alive);
  if (alive.length) { g.x = alive.reduce((s, a) => s + a.p.x, 0) / alive.length; g.z = alive.reduce((s, a) => s + a.p.z, 0) / alive.length; }
  for (const a of [...actors]) if (a.camp?.group === g) removeActor(a);
}
// the dead come off the numbers once
function tally() {
  for (const a of [...actors]) {
    const c = a.camp; if (!c || a.alive || c.counted) continue;
    c.counted = true;
    if (c.node) c.node.g = Math.max(0, c.node.g - 1);
    if (c.group) c.group.n = Math.max(0, c.group.n - 1);
    if (c.officer) missionDone(c.officer);
    if (c.squad) WAR.squad = WAR.squad.filter(x => x !== a);
  }
  // bodies of the war's dead are cleared once nobody is near
  for (const a of [...actors]) if (a.camp?.counted && a.deadT > 90 && Math.hypot(a.p.x - player.p.x, a.p.z - player.p.z) > 120) removeActor(a);
}

// ---------------------------------------------------------------- your squad
function squadUp() {
  const want = 3, have = WAR.squad.filter(a => a.alive).length;
  for (let k = have; k < want && WAR.stock.man >= 1; k++) {
    const a = newSoldier('A', ['rifleman', 'medic', 'gunner'][k % 3], { squad: true });
    if (!put(a, player.p, 14, null)) { removeActor(a); return; }
    WAR.stock.man -= 1; WAR.squad.push(a);
  }
}

// ---------------------------------------------------------------- where the AI goes
function goalFor(a) {
  const c = a.camp; if (!c) return null;
  if (c.squad) {
    // keep with you, a little behind and to the sides
    const p = player.p, i = WAR.squad.indexOf(a), side = (i % 2 ? 1 : -1) * (3 + i * 2), back = 5 + i * 2;
    const fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw);
    const x = p.x - fx * back + fz * side, z = p.z - fz * back - fx * side;
    return { x, z, key: `sq${a.id}:${Math.round(x / 8)}:${Math.round(z / 8)}`, hold: 'crouch', push: false };
  }
  if (c.group) { const t = WAR.byId.get(c.group.to); if (!t) return null; c.slot ||= { x: t.x + (Math.random() - .5) * zoneR(t), z: t.z + (Math.random() - .5) * zoneR(t) }; return { x: c.slot.x, z: c.slot.z, key: `g${c.group.id}`, push: true }; }
  // an officer keeps near where the mission put him
  if (c.officer) { const m = c.officer; return { x: m.x, z: m.z, key: `o${m.id}`, hold: 'crouch', push: false }; }
  const n = c.node || c.mission?.node; if (!n) return null;
  if (!c.slot) { const r = Math.sqrt(Math.random()) * zoneR(n) * 0.9, an = Math.random() * 6.28; c.slot = { x: n.x + Math.cos(an) * r, z: n.z + Math.sin(an) * r }; }
  // the defenders of a place you're taking push back into its centre
  const push = a.team === 'B' && n.own === 'E' && n.hold > 0;
  return { x: c.slot.x, z: c.slot.z, key: `n${n.id}:${a.id}`, hold: Math.random() < 0.3 ? 'prone' : 'crouch', push };
}

// ---------------------------------------------------------------- side missions
const MT = {
  officer: { name: 'Take out the officer', icon: '☠' },
  cache: { name: 'Destroy the weapons cache', icon: '✸' },
  intel: { name: 'Steal the plans', icon: '✉' },
  rescue: { name: 'Free the prisoner', icon: '⚑' },
};
let mid = 1;
function newMission() {
  const types = Object.keys(MT), type = types[(Math.random() * types.length) | 0];
  const cand = WAR.nodes.filter(n => n.own === 'E' && n.kind !== 'hq' && !WAR.missions.some(m => m.node === n) && dist(n, player.p) > 1500 && dist(n, player.p) < 9000);
  if (!cand.length) return;
  const node = cand[(Math.random() * cand.length) | 0];
  const sp = spot({ x: node.x + (Math.random() - .5) * zoneR(node), z: node.z + (Math.random() - .5) * zoneR(node) }, 20) || { x: node.x, z: node.z };
  const officer = `Colonel ${NAMES[(Math.random() * NAMES.length) | 0]}`;
  const m = { id: mid++, type, node, x: sp.x, z: sp.z, officer, prisoner: `Pvt ${NAMES[(Math.random() * NAMES.length) | 0]}`, done: false, prog: 0 };
  m.text = type === 'officer' ? `${MT.officer.name}: ${officer} at ${node.n}` : type === 'cache' ? `${MT.cache.name} at ${node.n}` : type === 'intel' ? `${MT.intel.name} from ${node.n}` : `${MT.rescue.name} held at ${node.n}`;
  WAR.missions.push(m);
}
function missionLive(m) {
  m.live = true;
  if (m.type === 'officer') { const a = newSoldier('B', 'marksman', { mission: m, officer: m }, m.officer); put(a, m, 8, null); m.who = a; }
  if (m.type === 'cache' && !NETF.client) { m.truck = spawnVehicle('B', m.x, m.z, Math.random() * 6.28, 'truck'); }
  // guards
  for (let k = 0; k < 4 && count(a => a.team === 'B') < MAXFOE; k++) { const a = newSoldier('B', ROLES[k], { mission: m, node: m.node }); put(a, m, 26, m); }
}
function missionUnlive(m) {
  m.live = false;
  for (const a of [...actors]) if (a.camp?.mission === m) removeActor(a);
  if (m.truck && m.truck.alive) { removeVehicle(m.truck); m.truck = null; }
}
function missionDone(m) {
  if (m.done) return; m.done = true;
  const rew = { officer: 450, cache: 350, intel: 300, rescue: 400 }[m.type];
  xp(rew, MT[m.type].name);
  if (m.type === 'officer') { m.node.g *= 0.6; WAR.eStock.man = Math.max(0, WAR.eStock.man - 10); }
  if (m.type === 'cache') { WAR.eStock.ammo = Math.max(0, WAR.eStock.ammo - 40); WAR.stock.ammo += 15; }
  if (m.type === 'intel') WAR.intelT = 1800;
  if (m.type === 'rescue') { WAR.stock.man += 4; const a = newSoldier('A', 'rifleman', { squad: true }, m.prisoner); if (put(a, m, 4, null)) WAR.squad.push(a); else removeActor(a); }
  say(`Mission done: ${MT[m.type].name}${m.type === 'intel' ? ' · OPERA moves show on your map for 30 min' : ''} (+${rew} XP)`, 7); sfx('win');
}
function updateMissions(dt) {
  for (const m of [...WAR.missions]) {
    const d = dist(m, player.p);
    if (m.done) { if (!m.live || d > UNLIVE) { if (m.live) missionUnlive(m); WAR.missions.splice(WAR.missions.indexOf(m), 1); } continue; }
    if (!m.live && d < LIVE) missionLive(m);
    else if (m.live && d > UNLIVE) missionUnlive(m);
    if (!m.live) continue;
    if (m.type === 'cache' && m.truck && !m.truck.alive) missionDone(m);
    if (m.type === 'intel' || m.type === 'rescue') {
      const at = player.alive && Math.hypot(player.p.x - m.x, player.p.z - m.z) < 3.5;
      const safe = !actors.some(a => a.alive && a.team === 'B' && Math.hypot(a.p.x - m.x, a.p.z - m.z) < 35);
      if (at && (m.type === 'intel' || safe)) { m.prog += dt; if (GAMEref) GAMEref.msg = m.type === 'intel' ? `Taking the plans… ${Math.ceil(5 - m.prog)}` : `Cutting him loose… ${Math.ceil(3 - m.prog)}`; }
      else m.prog = Math.max(0, m.prog - dt);
      if (m.prog >= (m.type === 'intel' ? 5 : 3)) missionDone(m);
    }
    // the place fell to you first: the job's off
    if (m.node.own === 'P' && m.type !== 'rescue') missionDone(m);
  }
  while (WAR.missions.filter(m => !m.done).length < 4) { const k = WAR.missions.length; newMission(); if (WAR.missions.length === k) break; }
}

// ---------------------------------------------------------------- taking places
function updateCapture(dt) {
  for (const n of WAR.nodes) {
    if (!n.live || n.own !== 'E') continue;
    const R = zoneR(n);
    const foes = actors.filter(a => a.alive && a.team === 'B' && Math.hypot(a.p.x - n.x, a.p.z - n.z) < R * 1.6).length;
    const mine = actors.some(a => a.alive && a.downed <= 0 && a.team === 'A' && Math.hypot(a.p.x - n.x, a.p.z - n.z) < R);
    if (Math.floor(n.g) > count(a => a.camp.node === n)) topUp(n); // reinforcements while the garrison lasts
    if (mine && !foes && n.g < 1) {
      n.hold = (n.hold || 0) + dt;
      if (GAMEref) GAMEref.msg = `Taking ${n.n}… ${Math.ceil(HOLD - n.hold)}`;
      if (n.hold >= HOLD) {
        n.own = 'P'; n.g = Math.min(4, WAR.stock.man); WAR.stock.man -= n.g; n.hold = 0;
        const v = { city: 1500, town: 600, village: 250 }[n.kind] || 400;
        xp(v, `Took ${n.n}`); say(`${n.n} is yours (+${v} XP)`, 7); sfx('win');
        for (const a of [...actors]) if (a.camp?.node === n) removeActor(a);
        topUp(n);
      }
    } else if (mine && foes) n.hold = Math.max(0, (n.hold || 0) - dt * 0.5);
  }
  // a battle group that marched in for real: it takes the place if the defenders are gone
  for (const g of [...WAR.groups]) {
    if (!g.live) continue;
    const t = WAR.byId.get(g.to); if (!t) continue;
    const side = g.side || 'E', team = side === 'E' ? 'B' : 'A', other = team === 'A' ? 'B' : 'A';
    const att = actors.filter(a => a.alive && a.camp?.group === g);
    if (!att.length) { if (g.n < 1) { drop(g); if (side === 'E') { say(`${t.n} held off an OPERA attack`, 6); xp(300, `Defended ${t.n}`); } } else g.live = false; continue; } // (the rest of it comes up the road next)
    if (t.own === side) { t.g += g.n; unlivenGroup(g); drop(g); continue; }
    const inZone = att.filter(a => Math.hypot(a.p.x - t.x, a.p.z - t.z) < zoneR(t)).length;
    const def = actors.some(a => a.alive && a.team === other && Math.hypot(a.p.x - t.x, a.p.z - t.z) < zoneR(t) * 1.3);
    if (inZone && !def && t.g < 1) {
      g.hold = (g.hold || 0) + dt;
      if (g.hold > HOLD * 2) { unliven(t); t.own = side; t.g = g.n; unlivenGroup(g); drop(g); say(side === 'E' ? `OPERA has taken ${t.n}` : `PSYCHO troops took ${t.n}`, 7); }
    }
  }
}

// ---------------------------------------------------------------- start, every frame, stop
export function startWar(pl, GAME) {
  player = pl; GAMEref = GAME;
  const away = load();
  for (const n of WAR.nodes) { n.live = false; n.hold = 0; }
  // what happened while nobody was playing (up to three days, in ten-minute steps)
  const steps = Math.min(432, Math.floor(away / 600));
  for (let k = 0; k < steps; k++) strategic(600);
  if (steps >= 6) { const lost = WAR.nodes.filter(n => n.own === 'E').length; say(`While you were away ${Math.round(away / 3600)} h went by on Harrow Reach. OPERA holds ${lost} of ${WAR.nodes.length} places.`, 8); }
  WAR.on = true; WAR.squad = []; WAR.missions = []; GAME.war = WAR;
  aiCfg.goalFor = goalFor;
  navWindow(player.p.x, player.p.z); buildFine(player.p.x, player.p.z, 600);
  squadUp(); updateMissions(0);
}
export function stopWar() {
  if (!WAR.on) return;
  saveWar();
  for (const m of WAR.missions) if (m.live) missionUnlive(m);
  for (const n of WAR.nodes) if (n.live) unliven(n);
  for (const g of WAR.groups) if (g.live) unlivenGroup(g);
  for (const a of [...actors]) if (a.camp) removeActor(a);
  WAR.on = false; WAR.squad = [];
}
let fineAt = null, liveT = 0;
export function updateWar(dt) {
  if (!WAR.on || NETF.client) return;
  WAR.clock += dt;
  if (WAR.intelT > 0) WAR.intelT -= dt;
  if ((WAR.tickT -= dt) <= 0) { WAR.tickT = 5; strategic(5); }
  tally();
  const P = player.p;
  // the AI's route grid follows the fighting
  const w = navWindowAt();
  if (!w || Math.hypot(P.x - w.cx, P.z - w.cz) > 700) navWindow(P.x, P.z);
  if (!fineAt || Math.hypot(P.x - fineAt.x, P.z - fineAt.z) > 180) { buildFine(P.x, P.z, 600); fineAt = { x: P.x, z: P.z }; }
  // places and battle groups come alive as you get near and go back to numbers as you leave
  if ((liveT -= dt) <= 0) {
    liveT = 1;
    for (const n of WAR.nodes) {
      const d = dist(n, P) - Math.min(n.r, 300);
      if (!n.live && d < LIVE) liven(n); else if (n.live && d > UNLIVE) unliven(n);
    }
    for (const g of WAR.groups) { const d = dist(g, P); if (!g.live && d < LIVE) livenGroup(g); else if (g.live && d > UNLIVE) unlivenGroup(g); }
    if (player.alive) squadUp();
  }
  updateCapture(dt);
  updateMissions(dt);
  if ((WAR.saveT -= dt) <= 0) { WAR.saveT = 30; saveWar(); }
}
// after a death: the place you hold nearest to where you fell (towns, cities and Fort Albion)
export function warRespawn(pl) {
  const ok = WAR.nodes.filter(n => n.own === 'P' && (n.kind === 'city' || n.kind === 'town' || n.kind === 'hq' || n.kind === 'airfield'));
  if (!ok.length) return null;
  const n = ok.reduce((b, n) => dist(n, pl.p) < dist(b, pl.p) ? n : b, ok[0]);
  return spot(n, zoneR(n)) || { x: n.x, z: n.z };
}
export const warStats = () => ({ mine: WAR.nodes.filter(n => n.own === 'P').length, all: WAR.nodes.length, groups: WAR.groups.length, missions: WAR.missions.filter(m => !m.done).length, stock: WAR.stock });

// ---------------------------------------------------------------- the war map (M)
export function drawWar(g, me, tc, label) {
  for (const n of WAR.nodes) {
    const [x, y] = tc(n.x, n.z), big = n.kind === 'city' ? 7 : n.kind === 'town' ? 5 : n.site ? 3.5 : 3;
    g.beginPath(); g.arc(x, y, big, 0, 7); g.fillStyle = n.own === 'P' ? '#6aa8e8' : '#ee7a5e'; g.globalAlpha = 0.85; g.fill(); g.globalAlpha = 1;
    g.strokeStyle = n.hold > 0 ? '#fff' : '#111'; g.lineWidth = n.hold > 0 ? 2.5 : 1; g.stroke();
    if (n.kind === 'hq') label(g, n.n, x, y + 8, n.own === 'P' ? '#9cc8f0' : '#f4a090');
  }
  // OPERA's battle groups: seen near you, or everywhere while you have their plans
  for (const gr of WAR.groups) {
    if (!(WAR.intelT > 0 || dist(gr, me.p) < 2500)) continue;
    const t = WAR.byId.get(gr.to), [x, y] = tc(gr.x, gr.z);
    if (t) { const [a, b] = tc(t.x, t.z); g.strokeStyle = 'rgba(238,122,94,.8)'; g.lineWidth = 2; g.setLineDash([5, 4]); g.beginPath(); g.moveTo(x, y); g.lineTo(a, b); g.stroke(); g.setLineDash([]); }
    g.fillStyle = '#ee7a5e'; g.fillRect(x - 5, y - 5, 10, 10); g.strokeStyle = '#111'; g.lineWidth = 1.5; g.strokeRect(x - 5, y - 5, 10, 10);
    label(g, `${Math.round(gr.n)}`, x, y + 6, '#f4a090');
  }
  for (const m of WAR.missions) {
    if (m.done) continue;
    const [x, y] = tc(m.x, m.z);
    g.beginPath(); g.arc(x, y, 9, 0, 7); g.fillStyle = '#e8c070'; g.fill(); g.strokeStyle = '#111'; g.lineWidth = 2; g.stroke();
    g.fillStyle = '#111'; g.font = 'bold 10px Barlow, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(MT[m.type].icon, x, y + 0.5);
    label(g, m.text, x, y + 11, '#e8c070');
  }
  // the totals
  const s = warStats(), st = WAR.stock;
  g.font = 'bold 13px Barlow, sans-serif'; g.textAlign = 'left'; g.textBaseline = 'top';
  const line = `PSYCHO holds ${s.mine} of ${s.all} places · Fuel ${st.fuel | 0} · Ammo ${st.ammo | 0} · Medical ${st.med | 0} · Materials ${st.mat | 0} · Men ${st.man | 0}`;
  g.lineWidth = 3; g.strokeStyle = 'rgba(0,0,0,.8)'; g.strokeText(line, 10, 10); g.fillStyle = '#fff'; g.fillText(line, 10, 10);
}
// leaving the page mid-war keeps where things stood (the clock for the time away starts then)
globalThis.addEventListener?.('pagehide', () => { if (WAR.on) saveWar(); });
// for tests: a fresh war run for a while with nobody playing
export function _runWar(pl, hours, step = 600) { player = pl; fresh(); const log = []; for (let t = 0; t < hours * 3600; t += step) { const g0 = WAR.groups.length; strategic(step); if (t % 21600 === 0) log.push([t / 3600, WAR.nodes.filter(n => n.own === "P").length, WAR.groups.map(g => g.side).join(""), Math.round(WAR.stock.man), Math.round(WAR.eStock.man)]); } return log; }
