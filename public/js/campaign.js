// The campaign's war on Harrow Reach: PSYCHO (you, team A) against OPERA (the AI army, team B), with no end.
// Every town, city, village and site has an owner, a garrison and the supplies it sends its owner. OPERA keeps sending
// battle groups against the nearest places you hold and takes them if nobody stops it, also while you're away: the time
// since you last played is fought out when you come back. Near you the war is real: a garrison is soldiers on the street
// and a battle group marching in is a squad coming down the road. Take a place by killing its garrison and standing in
// its centre. Side missions (in the spirit of Ghost Recon Wildlands): take out an officer, blow up a weapons cache,
// steal plans, free a prisoner. For now the war is kept in this browser; the shared save comes in a later stage.
import { WORLD, initWorld } from './reach.js';
import { heightAt, WATER, paved, FIELDS } from './terrain.js';
import { jets, spawnJet, removeJet } from './aircraft.js';
import { freeOsprey, landingSpot, ospreyPickup } from './osprey.js';
import { enterSeat } from './vehicles.js';
import { actors, makeActor, spawnActor, NETF, damage, eyePos } from './actors.js';
import { Brain, aiCfg } from './ai.js';
import { navFollow, navReset, navUse, findPath } from './nav.js';
import { spawnVehicle, removeVehicle, vehicleSpot } from './vehicles.js';
import { isFree, segment } from './collide.js';
import { disposeTree } from './bake.js';
import { NAMES, RANKS } from './data.js';
import { sfx } from './audio.js';
import { ECON, BUILT, PIECES, initBuild, clearBuild, updateBuild, saveBuilt, loadBuilt, tents, packBuilt, syncBuilt, canPlace, placePlan } from './build.js';
import { fireBullet } from './bullets.js';
import { BLD, bldFix } from './structs.js';
import { scene } from './world.js';
import * as THREE from 'three';
import { build as buildWeapon } from './data.js';
import { shellBlast } from './throwables.js';

const WALLET = 'cc-wallet';
// which war is being played. Your own campaign ('own', saved on this computer as before) only moves on while you play it;
// you can let friends join it with its invite code. The public war ('pub') is the one everybody shares: it is kept on the
// match-list server, goes on (in catch-up) for the time nobody was playing, and takes the admin's orders for OPERA.
// A friend's campaign you joined ('visit') is kept apart, so it never overwrites your own.
const SAVES = { own: 'cc-war-v1', pub: 'cc-war-pub', visit: 'cc-war-visit' };
export const CAMP = { kind: 'own', room: '', myRoom: '' };
const keyOf = k => SAVES[k] || SAVES.own;
// money: the side's budget grows with every town and city it holds (the highest-ranking officer present runs it, but
// anyone can spend it); your own budget comes from kills, missions and taking places. Spending takes your own first.
const INCOME = { city: 400, town: 120, village: 30, hq: 0, airfield: 80, depot: 60, quarry: 50, works: 50, outpost: 30, mast: 30 };
export const MONEY = { wallet: 0 };
try { MONEY.wallet = +(globalThis.localStorage?.getItem(WALLET) || 300) || 0; } catch { MONEY.wallet = 300; }
const saveWallet = () => { try { globalThis.localStorage?.setItem(WALLET, String(Math.round(MONEY.wallet))); } catch {} };
export function earn(n, why) { MONEY.wallet += n; saveWallet(); if (why && GAMEref && n >= 50) GAMEref.msg = `+$${n} · ${why}`; }
const costOf = k => typeof k === 'string' ? PIECES[k] : k;
ECON.can = (k, pl) => { const c = costOf(k); if (MONEY.wallet + WAR.bank < c.cost) return `Not enough money ($${c.cost})`; if (WAR.stock.mat < c.mat) return `Not enough materials (${c.mat})`; return null; };
ECON.pay = (k, pl) => { const c = costOf(k), own = Math.min(MONEY.wallet, c.cost); MONEY.wallet -= own; WAR.bank -= c.cost - own; WAR.stock.mat -= c.mat; saveWallet(); return own; };
const LIVE = 950, UNLIVE = 1350, MAXFOE = 22, MAXFRIEND = 8, HOLD = 15;
const RES = ['fuel', 'ammo', 'med', 'mat', 'man'];
const CAP = { city: 60, town: 22, village: 8, hq: 60, airfield: 30, depot: 12, quarry: 10, outpost: 10, mast: 8, works: 10 };
const zoneR = n => n.kind === 'city' ? 130 : n.kind === 'town' ? 85 : n.kind === 'village' ? 55 : n.kind === 'airfield' ? 120 : n.kind === 'hq' ? 90 : 45;
export const WAR = { on: false, nodes: [], byId: new Map(), stock: {}, eStock: {}, groups: [], missions: [], clock: 0, tickT: 0, saveT: 0, offT: 0, intelT: 0, squad: [], msgs: [] };
let player = null, GAMEref = null;
const say = (m, t = 5) => { if (GAMEref) GAMEref.msg = m; WNET.say?.(m, t); WAR.msgs.unshift({ m, t: WAR.clock }); if (WAR.msgs.length > 20) WAR.msgs.pop(); };
const xp = (n, why) => { import('./progress.js').then(m => m.addXP?.(n, why)).catch(() => {}); };
const yawTo = (x, z, tx, tz) => Math.atan2(-(tx - x), -(tz - z));
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
// everyone playing the war: you, and online the players who joined your game (their soldiers are puppets here)
export const humans = () => { const h = player ? [player] : []; for (const a of actors) if (a.remote && a.team === 'A') h.push(a); return h; };
const nearH = o => { let d = Infinity; for (const h of humans()) d = Math.min(d, Math.hypot(h.p.x - o.x, h.p.z - o.z)); return d; };
// what joined players' games are told (netgame.js fills these in): rewards, news, a restock at an ammo crate
export const WNET = { reward: null, say: null, restock: null, req: null, topRank: null, leader: null, me: null, hostId: null, taken: null };
function reward(h, xpN, money, why) { if (!h) return; if (h.remote) { WNET.reward?.(h, xpN, money, why); return; } if (xpN) xp(xpN, why); if (money) earn(money); }
const everyone = (xpN, money, why) => { for (const h of humans()) reward(h, xpN, money, why); };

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
  WAR.stock = { fuel: 40, ammo: 60, med: 30, mat: 40, man: 30 }; WAR.bank = 1500; WAR.order = 'follow';
  WAR.eStock = { fuel: 80, ammo: 120, med: 60, mat: 80, man: 120 };
  WAR.groups = []; WAR.missions = []; WAR.clock = 0; WAR.offT = 3600; WAR.offP = 5400; WAR.intelT = 0;
  airFresh(); WAR.lastOrd = 0; WAR.rebel = 2; WAR.supT = {}; WAR.shells = []; WAR.reconT = 0;
  makeRegions();
}
function load(given) {
  fresh();
  let s = given || null; if (!s) try { s = JSON.parse(globalThis.localStorage?.getItem(keyOf(CAMP.kind)) || 'null'); } catch {}
  if (!s || s.v !== 1) return 0;
  for (const [id, own, g, ruin] of s.own) { const n = WAR.byId.get(id); if (n) Object.assign(n, { own, g, ruin: ruin || 0 }); }
  Object.assign(WAR.stock, s.stock); Object.assign(WAR.eStock, s.eStock); WAR.bank = s.bank ?? 1500; loadBuilt(s.built);
  WAR.groups = (s.groups || []).filter(g => WAR.byId.has(g.to)).map(g => ({ ...g, id: gid++ })); WAR.offT = s.offT ?? 3600; WAR.offP = s.offP ?? 5400;
  WAR.clock = s.clock || 0; airLoad(s.air); WAR.lastOrd = s.lastOrd || 0; WAR.rebel = s.rebel ?? 2;
  for (const [id, down, steps] of s.reg || []) { const r = WAR.regions.find(q => q.id === id); if (!r) continue; r.down = !!down; (steps || []).forEach((st, i) => { if (r.lt[i]) r.lt[i].step = Math.max(0, Math.min(4, st | 0)); }); }
  return Math.max(0, (Date.now() - (s.t || Date.now())) / 1000);
}
export function saveWar() {
  if (!WAR.nodes.length || NETF.client) return;
  try { globalThis.localStorage?.setItem(keyOf(CAMP.kind), JSON.stringify(warSnapshot())); } catch {}
}
// the whole war in a few KB: kept in this browser, and online sent to everyone in the game now and then, so whoever
// hosts next (or takes over when the host leaves) carries on from the latest
export function warSnapshot() {
  return { v: 1, t: Date.now(), pub: CAMP.kind === 'pub' ? 1 : undefined, rk: CAMP.kind === 'pub' ? undefined : CAMP.room || undefined, clock: WAR.clock, own: WAR.nodes.map(n => [n.id, n.own, Math.round(n.g), n.ruin]), stock: WAR.stock, eStock: WAR.eStock, groups: WAR.groups.map(g => ({ id: g.id, side: g.side || 'E', x: g.x, z: g.z, n: g.n, to: g.to, from: g.from })), offT: WAR.offT, offP: WAR.offP, bank: Math.round(WAR.bank), built: saveBuilt(), air: airSave(), lastOrd: WAR.lastOrd || 0, rebel: WAR.rebel | 0, reg: (WAR.regions || []).map(r => [r.id, r.down ? 1 : 0, r.lt.map(l => l.step)]) };
}
export function resetWarSave() { try { globalThis.localStorage?.removeItem(SAVES.own); } catch {} }

// ---------------------------------------------------------------- the war as numbers (everywhere you aren't)
let gid = 1;
function strategic(dt) {
  const h = dt / 3600;
  // supplies from what each side holds
  for (const n of WAR.nodes) { const S = n.own === 'P' ? WAR.stock : WAR.eStock; for (const k in n.sup) S[k] = Math.min(9999, (S[k] || 0) + n.sup[k] * h * (n.ruin ? 0.5 : 1)); if (n.own === 'P') WAR.bank = Math.min(99999, WAR.bank + (INCOME[n.kind] || 0) * h); }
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
    if (side === 'E' && (WAR.intelT > 0 || nearH(t) < 3000)) say(`OPERA is moving on ${t.n}`, 6);
  }
  // battle groups march (about 1.6 m/s with halts) and fight it out where they arrive; defenders dug in count for more
  for (const g of [...WAR.groups]) {
    const t = WAR.byId.get(g.to), side = g.side || 'E'; if (!t) { drop(g); continue; }
    if (g.live) continue;
    const d = dist(g, t);
    if (d > zoneR(t)) { const s = Math.min(d, (g.raid ? 2.6 : 1.6) * dt); g.x += (t.x - g.x) / d * s; g.z += (t.z - g.z) / d * s; continue; }
    if (t.own === side) { t.g += g.n; drop(g); continue; }
    const k = Math.min(1, dt / 600);
    const lg = Math.min(g.n, t.g * 0.9 * k + 0.2 * k), lt = Math.min(t.g, g.n * 0.45 * k + 0.15 * k);
    g.n -= lg; t.g -= lt;
    const near = nearH(t) < 5000;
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
// somewhere to stand out in the open: on dry ground, clear of walls, with open sky above (so nobody ends up shut
// inside a building that can't be entered, where they could never be found)
export function openSpot(x, z) {
  const g = heightAt(x, z);
  return g > WATER + 0.3 && isFree(x, z, 0.45, g + 0.4, g + 1.8) && !segment(x, g + 0.6, z, x, g + 40, z);
}
// in a town: out on the street (roads, pavements and squares all join up, where a back yard may be walled in)
const STREET = new Set([1, 2, 4]);
const town = c => c && (c.kind === 'city' || c.kind === 'town' || c.kind === 'village');
function spot(c, spread, tries = 40) {
  const street = town(c);
  for (let pass = street ? 0 : 1; pass < 2; pass++) for (let k = 0; k < tries; k++) {
    const x = c.x + (Math.random() - .5) * spread, z = c.z + (Math.random() - .5) * spread;
    if (pass === 0 && !STREET.has(paved(x, z))) continue;
    if (openSpot(x, z)) return { x, z };
  }
  return null;
}
export const _spot = spot;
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
  const want = Math.min(max - here, left);
  for (let k = 0; k < want; k++) {
    const a = newSoldier(team, ROLES[(n.spawned++) % ROLES.length], { node: n });
    // the first few hold the centre, the rest come in from round about (reinforcements)
    const far = here + k > 6 ? zoneR(n) * 2.2 : zoneR(n) * 1.3;
    if (!put(a, n, far, n) && !put(a, n, zoneR(n) * 4, n)) {
      removeActor(a);
      // nowhere to stand: the rest of this garrison can't turn up, so it doesn't count any more
      if (team === 'B') n.g = Math.min(n.g, here + k);
      break;
    }
  }
}
function take(n) {
  n.own = 'P'; n.g = Math.min(4, WAR.stock.man); WAR.stock.man -= n.g; n.hold = 0; n.stuck = 0;
  const v = { city: 1500, town: 600, village: 250 }[n.kind] || 400;
  everyone(v, Math.round(v / 2), `Took ${n.n}`); say(`${n.n} is yours (+${v} XP, +$${Math.round(v / 2)})`, 7); sfx('win');
  rebelGain({ city: 3, town: 2, village: 1 }[n.kind] || 1);
  for (const a of [...actors]) if (a.camp?.node === n) removeActor(a);
  topUp(n);
}
// a soldier of a place or a battle group riding with a player (in their vehicle, or aboard their Osprey) isn't put
// away with the place when the player drives off: he goes with them, as one of that player's squad
function keepRider(a) {
  if (a.team !== 'A' || !a.alive) return false;
  const v = a.veh?.v, j = a.p.ob?.j || a.jet;
  const lead = humans().find(h => h !== a && ((v && h.veh?.v === v) || (j && (h.p.ob?.j === j || h.jet === j))));
  if (!lead) return false;
  if (a.camp?.node) a.camp.node.g = Math.max(0, a.camp.node.g - 1);
  if (a.camp?.group) a.camp.group.n = Math.max(0, a.camp.group.n - 1);
  a.camp = { squad: true, lead }; WAR.squad.push(a); return true;
}
function unliven(n) {
  n.live = false;
  for (const a of [...actors]) if (a.camp?.node === n && !keepRider(a)) removeActor(a);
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
  for (const a of [...actors]) if (a.camp?.group === g && !keepRider(a)) removeActor(a);
}
// the dead come off the numbers once
function tally() {
  for (const a of [...actors]) {
    const c = a.camp; if (!c || a.alive || c.counted) continue;
    c.counted = true;
    const by = a.lastAttacker;
    if (a.team === 'B' && (by === player || by?.remote)) reward(by, 0, 25);
    else if (a.team === 'B' && by?.camp?.squad) reward(by.camp.lead || player, 0, 5);
    if (c.node) c.node.g = Math.max(0, c.node.g - 1);
    if (c.group) c.group.n = Math.max(0, c.group.n - 1);
    if (c.officer) missionDone(c.officer);
    if (c.squad) WAR.squad = WAR.squad.filter(x => x !== a);
  }
  // bodies of the war's dead are cleared once nobody is near
  for (const a of [...actors]) if (a.camp?.counted && a.deadT > 90 && nearH(a.p) > 120) removeActor(a);
}

// ---------------------------------------------------------------- your squad
// three soldiers with every player; a player who left hands theirs over to you
const squadOf = h => WAR.squad.filter(a => a.camp.lead === h);
function squadUp(h) {
  const hs = humans();
  for (const a of WAR.squad) if (!hs.includes(a.camp.lead)) a.camp.lead = player;
  const want = 3, have = squadOf(h).filter(a => a.alive).length;
  for (let k = have; k < want && WAR.stock.man >= 1; k++) {
    const a = newSoldier('A', ['rifleman', 'medic', 'gunner'][k % 3], { squad: true, lead: h });
    if (!put(a, h.p, 14, null)) { removeActor(a); return; }
    WAR.stock.man -= 1; WAR.squad.push(a);
  }
}

// ---------------------------------------------------------------- where the AI goes
function goalFor(a) {
  const c = a.camp; if (!c) return null;
  const L = c.squad ? (c.lead && (c.lead === player || actors.includes(c.lead)) ? c.lead : (c.lead = player)) : null, mates = L ? squadOf(L) : null;
  if (c.squad && WAR.order === 'hold' && L.holdAt) { const i = mates.indexOf(a), an = i * 2.1; return { x: L.holdAt.x + Math.cos(an) * 3, z: L.holdAt.z + Math.sin(an) * 3, key: `sh${a.id}:${Math.round(L.holdAt.x)}`, hold: 'crouch', push: false }; }
  if (c.squad && WAR.order === 'build') {
    // the nearest plan near you that nobody else of the squad is on (or the nearest at all)
    const plans = BUILT.filter(o => o.prog < 1 && Math.hypot(o.x - L.p.x, o.z - L.p.z) < 250);
    if (plans.length) {
      let o = c.work && c.work.prog < 1 && plans.includes(c.work) ? c.work : null;
      if (!o) { const free = plans.filter(p => !mates.some(b => b !== a && b.camp?.work === p)); o = (free.length ? free : plans).sort((p, q) => Math.hypot(p.x - a.p.x, p.z - a.p.z) - Math.hypot(q.x - a.p.x, q.z - a.p.z))[0]; c.work = o; }
      const side = PIECES[o.k].d / 2 + 1.2, cx = Math.cos(o.yaw), sx = Math.sin(o.yaw);
      return { x: o.x - sx * side * (a.id % 2 ? 1 : -1) + cx * ((a.id % 3) - 1), z: o.z - cx * side * (a.id % 2 ? 1 : -1) - sx * ((a.id % 3) - 1), key: `sb${a.id}:${o.id}`, hold: 'crouch', push: false };
    }
    c.work = null;
  }
  if (c.squad && WAR.order === 'attack') {
    const t = objectives(L).find(o => o.kind === 'take');
    if (t) { c.slot ||= { x: t.x + (Math.random() - .5) * 60, z: t.z + (Math.random() - .5) * 60 }; return { x: c.slot.x, z: c.slot.z, key: `sa${a.id}:${t.key}`, push: true }; }
  }
  if (c.squad) {
    c.slot = null;
    // keep with you, a little behind and to the sides
    const p = L.p, i = mates.indexOf(a), side = (i % 2 ? 1 : -1) * (3 + i * 2), back = 5 + i * 2;
    const fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw);
    const x = p.x - fx * back + fz * side, z = p.z - fz * back - fx * side;
    return { x, z, key: `sq${a.id}:${Math.round(x / 8)}:${Math.round(z / 8)}`, hold: 'crouch', push: false };
  }
  if (c.group) { const t = WAR.byId.get(c.group.to); if (!t) return null; c.slot ||= { x: t.x + (Math.random() - .5) * zoneR(t), z: t.z + (Math.random() - .5) * zoneR(t) }; return { x: c.slot.x, z: c.slot.z, key: `g${c.group.id}`, push: true }; }
  // drawn off by the rebels' distraction
  if (c.lure && WAR.clock < c.lure.until) return { x: c.lure.x, z: c.lure.z, key: `l${a.id}`, push: true }; else if (c.lure) c.lure = null;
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
  lt: { name: 'Take down the lieutenant', icon: '♜' },
  boss: { name: 'Take down the region\'s commander', icon: '♛' },
};
// ---------------------------------------------------------------- the regions (a story in each, as in Wildlands)
// Every city's region is run by an OPERA commander with four lieutenants: supply, security, signals and air. Each
// lieutenant is reached through a chain of missions (the last one is the lieutenant); with all four down, the commander
// can be hunted at the city. Bringing down a commander breaks OPERA's hold on the whole region.
const LTS = [{ k: 'sup', role: 'Supply', rank: 'Major' }, { k: 'sec', role: 'Security', rank: 'Major' }, { k: 'sig', role: 'Signals', rank: 'Captain' }, { k: 'air', role: 'Air', rank: 'Captain' }];
const CHAIN = { sup: ['intel', 'cache', 'officer', 'lt'], sec: ['rescue', 'officer', 'intel', 'lt'], sig: ['intel', 'rescue', 'officer', 'lt'], air: ['cache', 'intel', 'officer', 'lt'] };
const nm = k => NAMES[((k * 2654435761) >>> 0) % NAMES.length];
function makeRegions() {
  WAR.regions = WAR.nodes.filter(n => n.kind === 'city').map(c => ({ id: c.id, city: c, boss: `General ${nm(c.id * 13 + 5)}`, down: false,
    lt: LTS.map((r, i) => ({ k: r.k, role: r.role, name: `${r.rank} ${nm(c.id * 7 + i * 3 + 1)}`, step: 0 })) }));
  for (const n of WAR.nodes) { let b = null, bd = Infinity; for (const r of WAR.regions) { const d = dist(n, r.city); if (d < bd) { bd = d; b = r; } } n.reg = b; }
}
export const regionOf = p => { let b = null, bd = Infinity; for (const r of WAR.regions || []) { const d = dist(p, r.city); if (d < bd) { bd = d; b = r; } } return b; };
const regLeft = r => r.lt.filter(l => l.step < CHAIN[l.k].length).length;
let mid = 1;
// where a mission's target goes: open ground inside the place (the streets of a town, the yard of a site). Only spots
// whose ground is already loaded can be checked, so far-off missions get a spot when you come near (see missionLive)
// With `from` (where you are), only a spot you can walk to from there (a street on the far side of a river, or behind a
// block with no way through, is passed over).
export function missionSpot(node, from) {
  let first = null;
  for (let k = 0; k < 10; k++) {
    const s = spot(node, zoneR(node) * (k < 6 ? 1.4 : 2.5), 40); if (!s) continue;
    first ||= s;
    if (!from) return s;
    const p = findPath(from.x, from.z, s.x, s.z); if (p && (p.found || p.gap < 4)) return s;
  }
  return first;
}
function newMission() {
  const types = ['officer', 'cache', 'intel', 'rescue'], type = types[(Math.random() * types.length) | 0];
  const hs = humans(), cand = WAR.nodes.filter(n => n.own === 'E' && n.kind !== 'hq' && !WAR.missions.some(m => m.node === n) && hs.every(h => dist(n, h.p) > 1500) && hs.some(h => dist(n, h.p) < 9000));
  if (!cand.length) return;
  const node = cand[(Math.random() * cand.length) | 0];
  const sp = missionSpot(node); if (!sp) return;
  const officer = `Colonel ${NAMES[(Math.random() * NAMES.length) | 0]}`;
  const m = { id: mid++, type, node, x: sp.x, z: sp.z, officer, prisoner: `Pvt ${NAMES[(Math.random() * NAMES.length) | 0]}`, done: false, prog: 0 };
  m.text = type === 'officer' ? `${MT.officer.name}: ${officer} at ${node.n}` : type === 'cache' ? `${MT.cache.name} at ${node.n}` : type === 'intel' ? `${MT.intel.name} from ${node.n}` : `${MT.rescue.name} held at ${node.n}`;
  WAR.missions.push(m);
}
// the region's story missions: the next step for each lieutenant still standing in the region you're in (and the
// regions your friends are in), or the commander once all four lieutenants are down
const CHAIN_TXT = { intel: 'Steal his plans', cache: 'Destroy his supplies', rescue: 'Free his prisoner, who knows where he is', officer: 'Take out his deputy', lt: 'Take him down', boss: 'Take down the commander' };
function chainMission(reg, lt) {
  const type = lt ? CHAIN[lt.k][lt.step] : 'boss';
  const used = new Set(WAR.missions.filter(m => !m.done).map(m => m.node));
  const hs = humans();
  let cand = WAR.nodes.filter(n => n.reg === reg && n.own === 'E' && n.kind !== 'hq' && !used.has(n));
  if (type === 'boss') cand = [reg.city, ...cand.filter(n => n.kind === 'town')].filter(n => n.own === 'E' && !used.has(n));
  const far = cand.filter(n => hs.every(h => dist(n, h.p) > 700));
  const pool = far.length ? far : cand; if (!pool.length) return null;
  const node = type === 'lt' ? pool.sort((a, b) => (b.kind === 'town') - (a.kind === 'town'))[0] : pool[(Math.random() * pool.length) | 0];
  const sp = missionSpot(node); if (!sp) return null;
  const officer = type === 'boss' ? reg.boss : type === 'lt' ? lt.name : `Lieutenant ${nm(node.id * 11 + lt.step)}`;
  const m = { id: mid++, type, node, x: sp.x, z: sp.z, officer, prisoner: `Sgt ${nm(node.id * 17 + 3)}`, done: false, prog: 0, chain: { reg: reg.id, k: lt?.k || 'boss' } };
  m.label = lt ? `${lt.role} · ${lt.name}: ${CHAIN_TXT[type]}` : `${reg.city.n} · ${reg.boss}: ${CHAIN_TXT.boss}`;
  { const a = ((m.id * 2654435761) >>> 0) / 4294967296 * 6.283, r = 200 + ((m.id * 40503) % 250); m.fx = m.x + Math.cos(a) * r; m.fz = m.z + Math.sin(a) * r; }
  // the first story mission in a region you come to is known; the rest wait for intel
  m.known = !reg.seen || type === 'boss' || lt.step > 0; reg.seen = true; // (a lieutenant's next step is known: the last one led to it)
  m.text = `${m.label} at ${node.n}`;
  WAR.missions.push(m); return m;
}
let chainT = 0;
function updateChains(dt) {
  if ((chainT -= dt) > 0 || !WAR.regions?.length) return; chainT = 4;
  const regs = new Set(); for (const h of humans()) { const r = regionOf(h.p); if (r) regs.add(r); }
  for (const reg of regs) {
    if (reg.down) continue;
    const open = WAR.missions.filter(m => !m.done && m.chain?.reg === reg.id);
    if (!regLeft(reg)) { if (!open.some(m => m.type === 'boss')) { const m = chainMission(reg, null); if (m) say(`All four of ${reg.boss}'s lieutenants are down: hunt him at ${m.node.n}`, 8); } continue; }
    for (const lt of reg.lt) if (lt.step < CHAIN[lt.k].length && !open.some(m => m.chain.k === lt.k)) chainMission(reg, lt);
    placeDocs(reg);
  }
  // scouting: get close to a hidden mission and you see what's there
  for (const m of WAR.missions) if (m.chain && !m.known && !m.done && nearH(m) < 350) { m.known = true; say(`You found it: ${m.label} at ${m.node.n}`, 7); }
  // story missions in a region nobody is in any more are put away (they come back when you return)
  for (const m of [...WAR.missions]) if (m.chain && !m.done && !m.live && ![...regs].some(r => r.id === m.chain.reg)) WAR.missions.splice(WAR.missions.indexOf(m), 1);
}
// intel: a hidden story mission in the region becomes known (finishing a mission, documents, an officer's papers)
function reveal(reg, why) {
  const hid = WAR.missions.filter(m => !m.done && !m.known && m.chain?.reg === reg.id); if (!hid.length) return false;
  const m = hid.sort((a, b) => nearH(a) - nearH(b))[0]; m.known = true;
  say(`Intel${why ? ` from ${why}` : ''}: ${m.label} at ${m.node.n}`, 8); return true;
}
// documents lying about in OPERA's places in the region: walk over them for intel on a hidden mission
let did = 1;
function updateDocs(dt) {
  WAR.docs ||= [];
  for (const d of [...WAR.docs]) {
    if (humans().some(h => h.alive && Math.hypot(h.p.x - d.x, h.p.z - d.z) < 3)) { WAR.docs.splice(WAR.docs.indexOf(d), 1); const reg = WAR.regions.find(r => r.id === d.reg); if (reg && !reveal(reg, 'documents')) say('Documents: nothing new in them', 3); everyone(60, 30); }
  }
}
function placeDocs(reg) {
  WAR.docs ||= [];
  const have = WAR.docs.filter(d => d.reg === reg.id).length;
  if (have >= 2 || !WAR.missions.some(m => !m.done && !m.known && m.chain?.reg === reg.id)) return;
  const cand = WAR.nodes.filter(n => n.reg === reg && (n.kind === 'town' || n.kind === 'village' || n.site) && !WAR.docs.some(d => d.node === n.id));
  if (!cand.length) return;
  const n = cand[(Math.random() * cand.length) | 0], sp = missionSpot(n); if (!sp) return;
  WAR.docs.push({ id: did++, reg: reg.id, node: n.id, n: n.n, x: sp.x, z: sp.z });
}
function chainDone(m) {
  const reg = WAR.regions.find(r => r.id === m.chain.reg); if (!reg) return;
  setTimeout(() => reveal(reg, 'what you found there'), 4000);
  if (m.type === 'boss') {
    reg.down = true;
    for (const n of WAR.nodes) if (n.reg === reg && n.own === 'E') n.g = Math.round(n.g * 0.5);
    WAR.eStock.man = Math.max(0, WAR.eStock.man - 40);
    say(`${reg.boss} is down. OPERA's hold on the ${reg.city.n} region is broken: its garrisons are cut in half`, 9); return;
  }
  const lt = reg.lt.find(l => l.k === m.chain.k); if (!lt) return;
  lt.step = Math.min(CHAIN[lt.k].length, lt.step + 1);
  if (m.type === 'lt') say(`${lt.name}, ${reg.boss}'s ${lt.role.toLowerCase()} lieutenant, is down · ${4 - regLeft(reg)} of 4 in the ${reg.city.n} region`, 8);
  else say(`${lt.role} · ${lt.name}: step ${lt.step} of ${CHAIN[lt.k].length} done. Next: ${CHAIN_TXT[CHAIN[lt.k][lt.step]].toLowerCase()}`, 7);
}
const OFFICERS = { officer: 4, lt: 6, boss: 8 };
// ---------------------------------------------------------------- rebel support (as in Wildlands)
// The people of Harrow Reach help those who free them: support points come from taking places, freeing prisoners and
// the regions' story missions, and pay for calls made where you're looking.
export const SUPPORT = {
  mortar: { n: 'Mortar strike', cost: 2, cd: 120, d: 'six rounds where you\'re looking' },
  squad: { n: 'Rebel squad', cost: 3, cd: 240, d: 'four rebels fight beside you for four minutes' },
  lure: { n: 'Distraction', cost: 1, cd: 60, d: 'OPERA soldiers nearby go to where you\'re looking' },
  recon: { n: 'Rebel recon', cost: 1, cd: 90, d: 'shows the soldiers round you and the region\'s hidden missions' },
};
export const SUP_KEYS = ['mortar', 'squad', 'lure', 'recon'];
function rebelGain(n) { if (n) WAR.rebel = Math.min(12, (WAR.rebel | 0) + n); }
export function supportState() { return { pts: WAR.rebel | 0, cd: Object.fromEntries(SUP_KEYS.map(k => [k, Math.max(0, Math.round((WAR.supT?.[k] || 0) - WAR.clock))])) }; }
export function callSupport(pl, k, x, z) {
  if (!WAR.on || NETF.client) return null;
  const S = SUPPORT[k]; if (!S) return 'Unknown call';
  if (!pl.alive || pl.downed > 0) return 'Not now';
  WAR.supT ||= {}; const wait = (WAR.supT[k] || 0) - WAR.clock;
  if (wait > 0) return `${S.n} is ready again in ${Math.ceil(wait)} s`;
  if ((WAR.rebel | 0) < S.cost) return `${S.n} needs ${S.cost} rebel support (you have ${WAR.rebel | 0}). Free places and prisoners for more`;
  if (!Number.isFinite(x) || !Number.isFinite(z) || Math.hypot(x - pl.p.x, z - pl.p.z) > 900) { x = pl.p.x - Math.sin(pl.p.yaw) * 60; z = pl.p.z - Math.cos(pl.p.yaw) * 60; }
  if (k === 'mortar') {
    if (Math.hypot(x - pl.p.x, z - pl.p.z) < 35) return 'Too close to you for mortars (35 m at least)';
    WAR.shells ||= []; for (let i = 0; i < 6; i++) { const a = Math.random() * 6.283, r = Math.sqrt(Math.random()) * 16; WAR.shells.push({ x: x + Math.cos(a) * r, z: z + Math.sin(a) * r, t: WAR.clock + 6 + i * 1.3, by: pl }); }
  }
  if (k === 'squad') {
    let n = 0;
    for (let i = 0; i < 4 && count(a => a.team === 'A') < MAXFRIEND + 4; i++) { const a = newSoldier('A', ['rifleman', 'gunner', 'rifleman', 'marksman'][i], { squad: true, lead: pl, rebel: WAR.clock + 240 }, `Rebel ${NAMES[(Math.random() * NAMES.length) | 0]}`); if (put(a, { x: pl.p.x - Math.sin(pl.p.yaw) * -30, z: pl.p.z - Math.cos(pl.p.yaw) * -30 }, 25, null)) n++; else removeActor(a); }
    if (!n) return 'No room for the rebels to reach you here';
  }
  if (k === 'lure') {
    let n = 0; for (const a of actors) if (a.alive && a.team === 'B' && a.camp && Math.hypot(a.p.x - x, a.p.z - z) < 260) { a.camp.lure = { x: x + (Math.random() - 0.5) * 12, z: z + (Math.random() - 0.5) * 12, until: WAR.clock + 40 }; n++; }
    if (!n) return 'No OPERA soldiers near there to draw off';
  }
  if (k === 'recon') { WAR.reconT = WAR.clock + 60; const r = regionOf(pl.p); if (r) { let k2 = 0; while (k2++ < 4 && reveal(r, 'the rebels')); } }
  WAR.rebel = (WAR.rebel | 0) - S.cost; WAR.supT[k] = WAR.clock + S.cd; sfx('ui');
  return `${S.n}: ${k === 'mortar' ? 'rounds on the way, about 6 s' : k === 'squad' ? 'four rebels are coming to you' : k === 'lure' ? 'they are drawing OPERA off' : 'the rebels are passing on what they see'}`;
}
// ---------------------------------------------------------------- sync shots
// Mark up to three OPERA soldiers, then on your word your squad (and rebels with you) fire on them at the same moment.
const _e = new THREE.Vector3(), _h = new THREE.Vector3();
const headOf = (a, v) => v.set(a.p.x, a.p.y + (a.p.h || 1.75) - 0.12, a.p.z);
const clearShot = (o, t) => !segment(o.x, o.y, o.z, t.x, t.y, t.z) && [0.25, 0.5, 0.75].every(k => o.y + (t.y - o.y) * k > heightAt(o.x + (t.x - o.x) * k, o.z + (t.z - o.z) * k) + 0.3);
export function syncMark(pl, o, dir) {
  if (!WAR.on || NETF.client || !pl) return null;
  pl.syncMarks ||= [];
  let best = null, bs = 0.045;
  for (const a of actors) {
    if (!a.alive || a.team !== 'B') continue;
    headOf(a, _h); const dx = _h.x - o.x, dy = _h.y - o.y, dz = _h.z - o.z, d = Math.hypot(dx, dy, dz); if (d > 400 || d < 2) continue;
    const off = Math.hypot(dx / d - dir.x, dy / d - dir.y, dz / d - dir.z); if (off < bs + 1.2 / d) { bs = off; best = a; }
  }
  if (!best) return 'Aim at an OPERA soldier to mark him';
  const i = pl.syncMarks.indexOf(best.id);
  if (i >= 0) { pl.syncMarks.splice(i, 1); return 'Mark taken off'; }
  pl.syncMarks.push(best.id); if (pl.syncMarks.length > 3) pl.syncMarks.shift();
  return `Marked ${pl.syncMarks.length} of 3 for a sync shot`;
}
export function syncFire(pl) {
  if (!WAR.on || NETF.client || !pl) return null;
  const marks = (pl.syncMarks || []).map(id => actors.find(a => a.id === id && a.alive)).filter(Boolean);
  if (!marks.length) return 'Mark targets first';
  const mates = actors.filter(a => a.alive && a.downed <= 0 && a.camp?.squad && a.camp.lead === pl && !a.veh && !a.jet);
  if (!mates.length) return 'No squad with you for a sync shot';
  let hit = 0; const used = new Set();
  for (const t of marks) {
    headOf(t, _h);
    const m = mates.filter(q => !used.has(q)).map(q => ({ q, d: Math.hypot(q.p.x - t.p.x, q.p.z - t.p.z) })).filter(x => x.d < 450 && clearShot(eyePos(x.q, _e), _h)).sort((a, b) => a.d - b.d)[0]?.q;
    if (!m) continue; used.add(m);
    const o = eyePos(m, new THREE.Vector3()), dir = new THREE.Vector3().subVectors(headOf(t, new THREE.Vector3()), o).normalize();
    m.p.yaw = Math.atan2(-dir.x, -dir.z); const w = m.weps?.[m.cur || 0];
    if (w) fireBullet(m, o, dir, w, { tracer: true });
    damage(t, { dmg: 999, zone: 'head', attacker: m, dir, x: _h.x, y: _h.y, z: _h.z, cal: w?.cal });
    hit++;
  }
  pl.syncMarks = [];
  if (!hit) return 'Nobody in your squad has a clear shot at the marks';
  return `Sync shot: ${hit} of ${marks.length} down${hit < marks.length ? ' (no clear shot at the rest)' : ''}`;
}
function updateSupport(dt) {
  for (const sh of [...(WAR.shells || [])]) if (WAR.clock >= sh.t) { WAR.shells.splice(WAR.shells.indexOf(sh), 1); const y = heightAt(sh.x, sh.z) + 0.3; shellBlast(sh.x, y, sh.z, sh.by); GAMEref?.opsFx?.('shell', sh.x, y, sh.z); }
  for (const a of [...actors]) if (a.camp?.rebel && WAR.clock > a.camp.rebel && nearH(a.p) > 60) { WAR.squad = WAR.squad.filter(x => x !== a); removeActor(a); }
}
function missionLive(m) {
  m.live = true;
  { const h = humans().reduce((b, h) => dist(m, h.p) < dist(m, b.p) ? h : b, player); navUse(m.x, m.z); const s = missionSpot(m.node, h.p); if (s) { m.x = s.x; m.z = s.z; } } // (now its ground is loaded: a spot you can get to)
  if (OFFICERS[m.type]) { const a = newSoldier('B', 'marksman', { mission: m, officer: m }, m.officer); if (!put(a, m, 8, null) && !put(a, m, 40, null)) { a.camp = null; removeActor(a); m.done = true; m.void = true; } else m.who = a; }
  if (m.type === 'cache' && !NETF.client) { const v = vehicleSpot(m.x, m.z, 24, 4.2); m.truck = spawnVehicle('B', v.x, v.z, Math.random() * 6.28, 'truck'); }
  // guards
  for (let k = 0; k < (OFFICERS[m.type] || 4) && count(a => a.team === 'B') < MAXFOE; k++) { const a = newSoldier('B', ROLES[k % ROLES.length], { mission: m, node: m.node }); put(a, m, 26, m); }
}
function missionUnlive(m) {
  m.live = false;
  for (const a of [...actors]) if (a.camp?.mission === m) removeActor(a);
  if (m.truck && m.truck.alive) { removeVehicle(m.truck); m.truck = null; }
}
function missionDone(m) {
  if (m.done) return; m.done = true;
  const rew = { officer: 450, cache: 350, intel: 300, rescue: 400, lt: 900, boss: 2500 }[m.type];
  everyone(rew, Math.round(rew / 2), MT[m.type].name);
  rebelGain(m.type === 'boss' ? 4 : m.type === 'lt' || m.type === 'rescue' ? 2 : m.chain ? 1 : 0);
  if (m.chain && !m.void) chainDone(m);
  else if (m.type === 'officer' && WAR.regions?.length) { const r = regionOf(m.node); if (r) setTimeout(() => reveal(r, "the officer's papers"), 3000); }
  if (m.type === 'officer') { m.node.g *= 0.6; WAR.eStock.man = Math.max(0, WAR.eStock.man - 10); }
  if (m.type === 'cache') { WAR.eStock.ammo = Math.max(0, WAR.eStock.ammo - 40); WAR.stock.ammo += 15; }
  if (m.type === 'intel') WAR.intelT = 1800;
  if (m.type === 'rescue') { WAR.stock.man += 4; const h = humans().reduce((b, h) => dist(m, h.p) < dist(m, b.p) ? h : b, player); const a = newSoldier('A', 'rifleman', { squad: true, lead: h }, m.prisoner); if (put(a, m, 4, null)) WAR.squad.push(a); else removeActor(a); }
  if (!m.chain || m.type === 'intel') say(`Mission done: ${MT[m.type].name}${m.type === 'intel' ? ' · OPERA moves show on your map for 30 min' : ''} (+${rew} XP, +$${Math.round(rew / 2)})`, 7); sfx('win');
}
function updateMissions(dt) {
  for (const m of [...WAR.missions]) {
    const d = nearH(m);
    if (m.done) { if (!m.live || d > UNLIVE) { if (m.live) missionUnlive(m); WAR.missions.splice(WAR.missions.indexOf(m), 1); } continue; }
    if (!m.live && d < LIVE) missionLive(m);
    else if (m.live && d > UNLIVE) missionUnlive(m);
    if (!m.live) continue;
    if (m.type === 'cache' && m.truck && !m.truck.alive) missionDone(m);
    if (m.type === 'intel' || m.type === 'rescue') {
      const at = humans().some(h => h.alive && Math.hypot(h.p.x - m.x, h.p.z - m.z) < 3.5);
      const safe = !actors.some(a => a.alive && a.team === 'B' && Math.hypot(a.p.x - m.x, a.p.z - m.z) < 35);
      if (at && (m.type === 'intel' || safe)) { m.prog += dt; if (GAMEref) GAMEref.msg = m.type === 'intel' ? `Taking the plans… ${Math.ceil(5 - m.prog)}` : `Cutting him loose… ${Math.ceil(3 - m.prog)}`; }
      else m.prog = Math.max(0, m.prog - dt);
      if (m.prog >= (m.type === 'intel' ? 5 : 3)) missionDone(m);
    }
    // the place fell to you first: the job's off (a lieutenant or commander gets away to another place, and is hunted there)
    if (m.node.own === 'P' && m.type !== 'rescue') { if (m.type === 'lt' || m.type === 'boss') { if (m.live) missionUnlive(m); WAR.missions.splice(WAR.missions.indexOf(m), 1); } else missionDone(m); }
  }
  // two side jobs at a time besides the region's story
  while (WAR.missions.filter(m => !m.done && !m.chain).length < 2) { const k = WAR.missions.length; newMission(); if (WAR.missions.length === k) break; }
  updateChains(dt); updateDocs(dt);
}

// ---------------------------------------------------------------- taking places
function updateCapture(dt) {
  for (const n of WAR.nodes) {
    if (!n.live || n.own !== 'E') continue;
    const R = zoneR(n);
    const foes = actors.filter(a => a.alive && a.team === 'B' && Math.hypot(a.p.x - n.x, a.p.z - n.z) < R * 1.6);
    const mine = actors.some(a => a.alive && a.downed <= 0 && a.team === 'A' && Math.hypot(a.p.x - n.x, a.p.z - n.z) < R);
    // reinforcements while the garrison lasts (and there's room for more soldiers)
    const here = count(a => a.camp.node === n), room = MAXFOE - count(a => a.team === 'B');
    const coming = Math.floor(n.g) > here && room > 0;
    if (coming) topUp(n);
    n.left = foes.length; n.coming = coming;
    if (mine && !foes.length && !coming) {
      n.hold = (n.hold || 0) + dt;
      if (GAMEref) GAMEref.msg = `Taking ${n.n}… ${Math.ceil(HOLD - n.hold)}`;
      if (n.hold >= HOLD) take(n);
    } else if (mine && foes.length <= 2 && !coming) {
      // the last one or two holed up somewhere: after a while they give up (they also show on screen, see objectives)
      n.stuck = (n.stuck || 0) + dt;
      if (n.stuck > 60) { for (const a of foes) removeActor(a); n.g = 0; n.stuck = 0; say(`The last of ${n.n}'s garrison gave up`, 5); }
    } else { n.stuck = 0; if (mine && foes.length) n.hold = Math.max(0, (n.hold || 0) - dt * 0.5); }
  }
  // a battle group that marched in for real: it takes the place if the defenders are gone
  for (const g of [...WAR.groups]) {
    if (!g.live) continue;
    const t = WAR.byId.get(g.to); if (!t) continue;
    const side = g.side || 'E', team = side === 'E' ? 'B' : 'A', other = team === 'A' ? 'B' : 'A';
    const att = actors.filter(a => a.alive && a.camp?.group === g);
    if (!att.length) { if (g.n < 1) { drop(g); if (side === 'E') { say(`${t.n} held off an OPERA attack`, 6); everyone(300, 150, `Defended ${t.n}`); } } else g.live = false; continue; } // (the rest of it comes up the road next)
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
export function startWar(pl, GAME, snap) {
  player = pl; GAMEref = GAME;
  const away = load(snap || newestSave());
  for (const n of WAR.nodes) { n.live = false; n.hold = 0; }
  // the public war: what happened while nobody was playing (up to three days, in ten-minute steps). Your own campaign
  // waits for you: nothing moves while it isn't being played
  const steps = CAMP.kind === 'pub' ? Math.min(432, Math.floor(away / 600)) : 0;
  for (let k = 0; k < steps; k++) strategic(600);
  if (steps >= 6) { const lost = WAR.nodes.filter(n => n.own === 'E').length; say(`While you were away ${Math.round(away / 3600)} h went by on Harrow Reach. OPERA holds ${lost} of ${WAR.nodes.length} places.`, 8); }
  WAR.on = true; WAR.squad = []; WAR.missions = []; GAME.war = WAR;
  aiCfg.goalFor = goalFor;
  navReset(); navFollow([player.p]);
  squadUp(player); updateMissions(0); linkT = 3;
  initBuild(scene, MGW ||= buildWeapon('l240', {}));
}
export function stopWar() {
  if (!WAR.on) return;
  saveWar(); clearBuild(); airClear();
  for (const m of WAR.missions) if (m.live) missionUnlive(m);
  for (const n of WAR.nodes) if (n.live) unliven(n);
  for (const g of WAR.groups) if (g.live) unlivenGroup(g);
  for (const a of [...actors]) if (a.camp) removeActor(a);
  WAR.on = false; WAR.squad = [];
}
let liveT = 0;
export function updateWar(dt) {
  if (!WAR.on || NETF.client) return;
  WAR.clock += dt;
  if (WAR.intelT > 0) WAR.intelT -= dt;
  if ((WAR.tickT -= dt) <= 0) { WAR.tickT = 5; strategic(5); }
  updateSupport(dt);
  tally();
  const H = humans();
  // the AI's route grids follow the players (one window round each group of them)
  navFollow(H.map(h => h.p));
  // places and battle groups come alive as you get near and go back to numbers as you leave
  if ((liveT -= dt) <= 0) {
    liveT = 1;
    for (const n of WAR.nodes) {
      const d = nearH(n) - Math.min(n.r, 300);
      if (!n.live && d < LIVE) { navUse(n.x, n.z); liven(n); } else if (n.live && d > UNLIVE) unliven(n);
    }
    for (const g of WAR.groups) { const d = nearH(g); if (!g.live && d < LIVE) { navUse(g.x, g.z); livenGroup(g); } else if (g.live && d > UNLIVE) unlivenGroup(g); }
    for (const h of H) if (h.alive) { navUse(h.p.x, h.p.z); squadUp(h); }
  }
  updateCapture(dt);
  updateMissions(dt);
  BH.humans = H; updateBuild(dt, player, actors, BH);
  updateAir(H); deliveries();
  warLink(dt);
  // the side that holds a place puts its broken buildings back up over time (ten minutes after they broke,
  // once you're not looking right at them); players can do it at once from build mode, for money
  if ((WAR.fixT = (WAR.fixT || 0) - dt) <= 0) {
    WAR.fixT = 20;
    for (const b of BLD) {
      if (!b.cells || b.gone) continue;
      b.brokeAt ??= WAR.clock;
      if (WAR.clock - b.brokeAt < 600) continue;
      const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2;
      if (nearH({ x: cx, z: cz }) < 160) continue;
      if (actors.some(a => a.alive && a.camp && Math.hypot(a.p.x - cx, a.p.z - cz) < 60 && a.ai?.target)) continue;
      b.brokeAt = undefined; bldFix(b);
    }
  }
  if ((WAR.saveT -= dt) <= 0) { WAR.saveT = 30; saveWar(); }
}
// after a death: the place you hold nearest to where you fell (towns, cities and Fort Albion)
// where you can come back in after dying: your side's tents (nearest first), then the cities, towns, airfields and
// headquarters your side holds, nearest first; up to six, picked on the death screen
const SPAWN_KINDS = ['city', 'town', 'hq', 'airfield'];
export function spawnChoices(pl) {
  if (!WAR.on || !pl) return [];
  const at = pl.p, near = o => WAR.nodes.reduce((b, n) => dist(n, o) < dist(b, o) ? n : b, WAR.nodes[0]);
  const T = tents().map(t => ({ x: t.x, z: t.z, name: `Tent near ${near(t)?.n || 'the front'}`, tent: true, d: dist(t, at) })).sort((a, b) => a.d - b.d).slice(0, 3);
  const P = WAR.nodes.filter(n => n.own === 'P' && SPAWN_KINDS.includes(n.kind)).map(n => ({ x: n.x, z: n.z, name: n.n, node: n, d: dist(n, at) })).sort((a, b) => a.d - b.d).slice(0, 6 - T.length);
  return T.concat(P);
}
export function warRespawn(pl, opt = 0) {
  const all = spawnChoices(pl), c = all[opt | 0] || all[0];
  if (!c) return null;
  if (c.tent) { for (let k = 0; k < 12; k++) { const a = k * 0.52, x = c.x + Math.cos(a) * 3.5, z = c.z + Math.sin(a) * 3.5; if (isFree(x, z, 0.45, heightAt(x, z) + 0.4, heightAt(x, z) + 1.8)) return { x, z }; } return { x: c.x + 3, z: c.z + 3 }; }
  return spot(c.node, zoneR(c.node)) || { x: c.x, z: c.z };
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
    const hid = m.chain && !m.known, [x, y] = tc(hid ? m.fx : m.x, hid ? m.fz : m.z);
    if (hid) { g.beginPath(); g.arc(x, y, Math.max(12, 450 * (tc(1, 0)[0] - tc(0, 0)[0])), 0, 7); g.fillStyle = 'rgba(232,192,112,.15)'; g.fill(); g.strokeStyle = 'rgba(232,192,112,.6)'; g.lineWidth = 1.5; g.setLineDash([4, 3]); g.stroke(); g.setLineDash([]); }
    g.beginPath(); g.arc(x, y, 9, 0, 7); g.fillStyle = m.chain ? '#f0d48a' : '#e8c070'; g.fill(); g.strokeStyle = '#111'; g.lineWidth = 2; g.stroke();
    g.fillStyle = '#111'; g.font = 'bold 10px Barlow, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(hid ? '?' : MT[m.type].icon, x, y + 0.5);
    label(g, hid ? `${m.label.split(':')[0]} · intel needed` : m.label || m.text, x, y + 11, '#e8c070');
  }
  // the totals
  const s = warStats(), st = WAR.stock;
  g.font = 'bold 13px Barlow, sans-serif'; g.textAlign = 'left'; g.textBaseline = 'top';
  const line = `PSYCHO holds ${s.mine} of ${s.all} places · Fuel ${st.fuel | 0} · Ammo ${st.ammo | 0} · Medical ${st.med | 0} · Materials ${st.mat | 0} · Men ${st.man | 0}`;
  g.lineWidth = 3; g.strokeStyle = 'rgba(0,0,0,.8)'; g.strokeText(line, 10, 10); g.fillStyle = '#fff'; g.fillText(line, 10, 10);
  // the region you're in: its commander and how many of his lieutenants are down
  const r = player && regionOf(player.p);
  if (r) { const l2 = r.down ? `${r.city.n} region · ${r.boss} is down` : `${r.city.n} region · ${r.boss} · lieutenants down: ${4 - regLeft(r)} of 4${regLeft(r) ? '' : ' · hunt the commander'} · regions freed: ${WAR.regions.filter(q => q.down).length} of ${WAR.regions.length}`;
    g.strokeText(l2, 10, 28); g.fillStyle = '#e8c070'; g.fillText(l2, 10, 28); }
}
// leaving the page mid-war keeps where things stood (the clock for the time away starts then)
globalThis.addEventListener?.('pagehide', () => { if (WAR.on) saveWar(); });
// for tests: a fresh war run for a while with nobody playing
export function _runWar(pl, hours, step = 600) { player = pl; fresh(); const log = []; for (let t = 0; t < hours * 3600; t += step) { const g0 = WAR.groups.length; strategic(step); if (t % 21600 === 0) log.push([t / 3600, WAR.nodes.filter(n => n.own === "P").length, WAR.groups.map(g => g.side).join(""), Math.round(WAR.stock.man), Math.round(WAR.eStock.man)]); } return log; }

// ---------------------------------------------------------------- what to do next, for the HUD tracker, the markers and the compass
// [{ key, icon, text, sub, x, z, y?, kind, prog }] nearest and most pressing first; WAR.track (a key) goes to the top
export function objectives(pl) {
  if (!WAR.on || !pl) return [];
  if (NETF.client) { const o = (WAR.cObj || []).slice(), t = WAR.track; if (t) o.sort((a, b) => (a.key === t ? -1 : b.key === t ? 1 : 0)); return o; }
  const P = pl.p, out = [];
  const d = o => Math.hypot(o.x - P.x, o.z - P.z);
  // the place you're taking, or the nearest OPERA place to take
  const live = WAR.nodes.filter(n => n.live && n.own === 'E' && d(n) < zoneR(n) * 3).sort((a, b) => d(a) - d(b));
  const next = live[0] || WAR.nodes.filter(n => n.own === 'E' && n.kind !== 'hq').sort((a, b) => d(a) - d(b))[0];
  if (next) {
    const inZ = d(next) < zoneR(next);
    const sub = !next.live ? `${kindName(next)} held by OPERA · about ${Math.max(1, Math.round(next.g))} soldiers` : next.hold > 0 ? `Hold the centre · ${Math.ceil(HOLD - next.hold)} s` : next.left ? `${next.left} OPERA soldier${next.left > 1 ? 's' : ''} left${next.coming ? ' · more coming' : ''}${inZ ? '' : ' · get into the centre'}` : next.coming ? 'Reinforcements coming' : 'Get into the centre and hold it';
    out.push({ key: 'take' + next.id, kind: 'take', icon: '⚑', text: `Take ${next.n}`, sub, x: next.x, z: next.z, prog: (next.hold || 0) / HOLD });
    // the last few defenders, so they can be found
    if (next.live && next.left && next.left <= 3 && !next.coming) for (const a of actors) if (a.alive && a.team === 'B' && Math.hypot(a.p.x - next.x, a.p.z - next.z) < zoneR(next) * 1.6) out.push({ key: 'foe' + a.id, kind: 'foe', icon: '✕', text: 'OPERA soldier', sub: '', x: a.p.x, z: a.p.z, y: a.p.y + 2.2, small: true });
  }
  // attacks on your places near you (everywhere while you have OPERA's plans)
  for (const g of WAR.groups) {
    if ((g.side || 'E') !== 'E') continue;
    const t = WAR.byId.get(g.to); if (!t || !(WAR.intelT > 0 || d(t) < 4000)) continue;
    const eta = Math.max(0, Math.hypot(g.x - t.x, g.z - t.z) - zoneR(t)) / 1.6;
    out.push({ key: 'def' + g.id, kind: 'defend', icon: '⛨', text: `Defend ${t.n}`, sub: eta > 30 ? `About ${Math.round(g.n)} OPERA soldiers, there in ${Math.ceil(eta / 60)} min` : `Under attack by about ${Math.round(g.n)} OPERA soldiers`, x: t.x, z: t.z });
  }
  // your sync-shot marks
  (pl.syncMarks || []).forEach((id, i) => { const f = actors.find(q => q.id === id && q.alive); if (f) out.push({ key: 'sy' + id, kind: 'foe', icon: String(i + 1), text: 'Marked', sub: '', x: f.p.x, z: f.p.z, y: f.p.y + 2.4, small: true }); });
  if (pl.syncMarks) pl.syncMarks = pl.syncMarks.filter(id => actors.some(q => q.id === id && q.alive));
  // rebel recon: every OPERA soldier round you, for a minute
  if (WAR.reconT > WAR.clock) for (const f of actors) if (f.alive && f.team === 'B' && Math.hypot(f.p.x - P.x, f.p.z - P.z) < 400) out.push({ key: 'rf' + f.id, kind: 'foe', icon: '✕', text: 'OPERA soldier', sub: '', x: f.p.x, z: f.p.z, y: f.p.y + 2.2, small: true });
  // documents in the region (shown once you're in the place where they are)
  for (const dc of WAR.docs || []) if (pl && Math.hypot(pl.p.x - dc.x, pl.p.z - dc.z) < 450) out.push({ key: 'doc' + dc.id, kind: 'mission', icon: '✉', text: `Documents · ${dc.n}`, sub: 'Intel on a hidden mission · walk over them', x: dc.x, z: dc.z });
  // side missions, nearest first
  for (const m of WAR.missions) {
    if (m.done) continue;
    if (m.chain && !m.known) { out.push({ key: 'm' + m.id, kind: 'story', icon: '?', text: `${m.label.split(':')[0]}: somewhere round here`, sub: 'Scout the area, find documents or finish another mission in the region', x: m.fx, z: m.fz }); continue; }
    let x = m.x, z = m.z;
    if (OFFICERS[m.type] && m.who?.alive) { x = m.who.p.x; z = m.who.p.z; }
    if (m.type === 'cache' && m.truck?.alive) { x = m.truck.x; z = m.truck.z; }
    const sub = m.type === 'lt' ? `${m.officer} · ${regionOf(m.node)?.boss || 'the commander'}'s lieutenant · kill him` : m.type === 'boss' ? `${m.officer} · the region's commander · kill him` : m.type === 'officer' ? `${m.officer} · kill him` : m.type === 'cache' ? 'An ammunition truck · blow it up' : m.type === 'intel' ? `Stand at the marker for 5 s${m.prog > 0 ? ` · ${Math.ceil(5 - m.prog)} s` : ''}` : 'Clear the guards, then stand at the marker for 3 s';
    out.push({ key: 'm' + m.id, kind: m.chain ? 'story' : 'mission', icon: MT[m.type].icon, text: (m.label || m.text.split(':')[0].replace(/ (at|from|held at) .*/, '')) + ` · ${m.node.n}`, sub, x, z, prog: m.type === 'intel' ? m.prog / 5 : m.type === 'rescue' ? m.prog / 3 : 0 });
  }
  const main = out.filter(o => !o.small), rest = out.filter(o => o.small);
  main.sort((a, b) => (a.key === WAR.track ? -1 : b.key === WAR.track ? 1 : 0) || (a.kind === 'defend' ? -1 : 0) - (b.kind === 'defend' ? -1 : 0) || d(a) - d(b));
  // the place to take stays first unless you picked something else or one of your places is under attack
  const ti = main.findIndex(o => o.kind === 'take'); if (ti > 0 && !WAR.track && main[0].kind !== 'defend') main.unshift(main.splice(ti, 1)[0]);
  return main.concat(rest);
}
const kindName = n => ({ city: 'A city', town: 'A town', village: 'A village', hq: 'A headquarters', airfield: 'An airfield', depot: 'A depot', quarry: 'A quarry', outpost: 'An outpost', mast: 'A radio mast', works: 'Works' })[n.kind] || 'A place';
// pick which objective leads the tracker (the next one each time), or null to go back to the nearest
export function cycleTrack(pl) { const o = objectives(pl).filter(x => !x.small); if (!o.length) return null; const i = o.findIndex(x => x.key === WAR.track); WAR.track = o[(i + 1) % o.length].key; return o[(i + 1) % o.length]; }

// ---------------------------------------------------------------- building and orders (see build.js)
let MGW = null;
// what the game tells the war each frame: is Use held (to build a plan you stand at)
const BH = {
  useHeld: false,
  fire: (pl, o, d) => { if (!MGW) return; fireBullet(pl, new THREE.Vector3(o.x, o.y, o.z), new THREE.Vector3(d.x, d.y, d.z).normalize(), MGW, { tracer: Math.random() < 0.3 }); const L = aiCfg.listener, ld = L ? Math.hypot(L.x - o.x, L.z - o.z) : 50; sfx('shot', { cal: '7.62', wid: 'l240', loud: 1.1, dist: Math.max(1, ld), delay: ld / 343, at: o }); },
  done: o => say(`${PIECES[o.k].name} built`, 3),
  useOf: a => !!a.remote?.useHeld,
  restockRemote: a => WNET.restock?.(a),
  restocked: () => { if (GAMEref) GAMEref.msg = 'Restocked at the ammo crate'; },
};
export const setUseHeld = on => { if (NETF.client) { if (!!on !== BH.useHeld) WNET.req?.({ a: 'use', on: !!on }); } BH.useHeld = !!on; };
// the squads' next order: only the highest-ranking player in the game gives them (alone, that's you)
export function giveOrder(pl, at) {
  if (NETF.client) { WNET.req?.({ a: 'order', at: at ? { x: Math.round(at.x), z: Math.round(at.z) } : null }); return null; }
  const best = WNET.topRank?.(); if (best && best !== pl) return `Only ${best.name}, the highest rank here, gives the squads orders`;
  return `Squads: ${nextOrder(pl, at)}`;
}
// the squad's orders: follow you, hold where you're looking, build the plans near you, take the place you're after.
// Only the highest-ranking player present gives them (for now: you; with others in the war, the one of highest rank)
const ORDERS = ['follow', 'hold', 'build', 'attack'];
export const ORDER_NAMES = { follow: 'Follow me', hold: 'Hold that spot', build: 'Build the plans near me', attack: 'Take the next place' };
export function nextOrder(pl, at) {
  WAR.order = ORDERS[(ORDERS.indexOf(WAR.order) + 1) % ORDERS.length];
  // (everyone's squad holds where its own player is; the one who gave the order picks the spot for theirs)
  if (WAR.order === 'hold') for (const h of humans()) h.holdAt = h === pl && at ? at : { x: h.p.x, z: h.p.z };
  for (const a of WAR.squad) { if (a.camp) { a.camp.slot = null; a.camp.work = null; } if (a.ai) { a.ai.slot = null; a.ai.route = null; } }
  return ORDER_NAMES[WAR.order];
}
export const moneyLine = () => `You $${Math.floor(MONEY.wallet)} · Side $${Math.floor(WAR.bank || 0)} · Materials ${Math.floor(WAR.stock.mat || 0)}`;

// ---------------------------------------------------------------- online (netgame.js carries these)
// the newest copy of the war this browser has: its own save, or one a host sent while you played in their game
export function newestSave(kind = CAMP.kind) {
  let s = null; try { s = JSON.parse(globalThis.localStorage?.getItem(keyOf(kind)) || 'null'); } catch {}
  return s;
}
// a copy of the war from the game you joined: kept as the public war's copy, as your own campaign's (a friend was running
// it), or as a friend's campaign's, so you can carry it on if the host leaves
export function keepSnapshot(snap) {
  if (!snap || snap.v !== 1) return;
  const kind = snap.pub ? 'pub' : snap.rk && snap.rk === CAMP.myRoom ? 'own' : 'visit';
  CAMP.kind = kind; CAMP.room = kind === 'pub' ? '' : snap.rk || '';
  const mine = newestSave(kind); if (mine && (mine.t || 0) >= (snap.t || 0)) return;
  try { globalThis.localStorage?.setItem(keyOf(kind), JSON.stringify(snap)); } catch {}
}
// the host's game, for each player who joined: what they need to see of the war
const packObj = o => ({ key: o.key, kind: o.kind, icon: o.icon, text: o.text, sub: o.sub, x: Math.round(o.x), z: Math.round(o.z), y: o.y != null ? Math.round(o.y * 10) / 10 : undefined, prog: Math.round((o.prog || 0) * 100) / 100, small: o.small || undefined });
export function warFor(a, full) {
  const m = { o: objectives(a).slice(0, 24).map(packObj), sp: supportState(), b: Math.round(WAR.bank), mat: Math.round(WAR.stock.mat), ord: WAR.order, ld: WNET.leader?.() || '' };
  if (full) {
    m.n = WAR.nodes.map(n => [n.id, n.own, Math.round(n.g), n.hold > 0 ? 1 : 0]);
    m.g = WAR.groups.map(g => [g.id, g.side || 'E', Math.round(g.x), Math.round(g.z), Math.round(g.n), g.to]);
    m.mi = WAR.missions.filter(q => !q.done).map(q => q.chain && !q.known ? [q.id, 'intel', Math.round(q.fx), Math.round(q.fz), `${q.label.split(':')[0]} · intel needed`] : [q.id, q.type, Math.round(q.x), Math.round(q.z), q.label || q.text]);
    m.st = { ...WAR.stock }; m.it = Math.round(WAR.intelT || 0);
    m.bl = packBuilt();
  }
  return m;
}
// a joined player's game: the war as the host says it is (nothing is worked out here)
export function startClientWar(pl, GAME) {
  player = pl; GAMEref = GAME;
  fresh(); for (const n of WAR.nodes) n.live = false;
  WAR.on = true; WAR.squad = []; WAR.missions = []; WAR.cObj = []; GAME.war = WAR;
  initBuild(scene, null); airFields();
}
export function applyWar(m) {
  if (!WAR.on) return;
  if (Array.isArray(m.o)) WAR.cObj = m.o;
  if (typeof m.b === 'number') WAR.bank = m.b;
  if (typeof m.mat === 'number') WAR.stock.mat = m.mat;
  if (typeof m.ord === 'string') WAR.order = m.ord;
  if (typeof m.ld === 'string') WAR.leader = m.ld;
  if (Array.isArray(m.n)) { for (const [id, own, g, h] of m.n) { const n = WAR.byId.get(id); if (n) { n.own = own; n.g = g; n.hold = h ? 1 : 0; } } airFields(); }
  if (Array.isArray(m.g)) WAR.groups = m.g.map(([id, side, x, z, n, to]) => ({ id, side, x, z, n, to }));
  if (Array.isArray(m.mi)) WAR.missions = m.mi.map(([id, type, x, z, text]) => ({ id, type, x, z, text: String(text || ''), done: false, node: { n: '' } }));
  if (m.st) Object.assign(WAR.stock, m.st);
  if (typeof m.it === 'number') WAR.intelT = m.it;
  if (m.sp && typeof m.sp.pts === 'number') WAR.cSup = m.sp;
  if (Array.isArray(m.bl)) syncBuilt(m.bl);
}
export function clientWarTick(dt) {
  if (!WAR.on || !NETF.client) return;
  updateBuild(dt, player, actors, { view: true });
}
// a request from a joined player (their own money is already spent in their game: own is how much of the price it was)
export function warRequest(a, m) {
  if (!WAR.on) return null;
  const own = Math.max(0, Math.min(5000, +m.own || 0));
  if (m.a === 'use') { if (a.remote) a.remote.useHeld = !!m.on; return null; }
  if (m.a === 'place') {
    const k = String(m.k), P = PIECES[k], x = +m.x, z = +m.z, yaw = +m.yaw; if (!P || ![x, z, yaw].every(Number.isFinite)) return 'Can\'t build that';
    if (Math.hypot(x - a.p.x, z - a.p.z) > 30) return 'Too far away';
    const why = canPlace(k, x, z, yaw); if (why) return why;
    if (WAR.bank < P.cost - own) return `Not enough money ($${P.cost})`; if (WAR.stock.mat < P.mat) return `Not enough materials (${P.mat})`;
    WAR.bank -= Math.max(0, P.cost - own); WAR.stock.mat -= P.mat; placePlan(k, x, z, yaw, a);
    return `${P.name} planned · hold Use at it to build it, or order your squad to build`;
  }
  if (m.a === 'fix') {
    const x = +m.x, z = +m.z, cost = Math.max(0, +m.cost || 0), mat = Math.max(0, +m.mat || 0); if (![x, z].every(Number.isFinite)) return null;
    const b = BLD.find(b => !b.gone && b.cells && x >= b.x0 - 0.5 && x <= b.x1 + 0.5 && z >= b.z0 - 0.5 && z <= b.z1 + 0.5); if (!b) return 'Nothing to repair there';
    if (WAR.bank < cost - own) return 'Not enough money'; if (WAR.stock.mat < mat) return 'Not enough materials';
    WAR.bank -= Math.max(0, cost - own); WAR.stock.mat -= mat; bldFix(b); return 'Building repaired';
  }
  if (m.a === 'order') return giveOrder(a, m.at && Number.isFinite(+m.at.x) && Number.isFinite(+m.at.z) ? { x: +m.at.x, z: +m.at.z } : null);
  return null;
}

// ---------------------------------------------------------------- airports and their aircraft
// Every airfield has aircraft parked by its runway for the side that holds it: Westbrook Field and Graumark Airbase
// (each side's own) two F-35As, an A-10C and an Osprey, the bigger airports an F-35A, an A-10C and an Osprey, the
// strips an F-35A and an A-10C. One that's destroyed (or left behind when the place falls) is replaced 5 minutes later,
// and only then. They're rolled out when a player comes within 5 km, put away again (if nobody took them) past 6 km.
const AIR_RESPAWN = 300, AIR_LIVE = 5000, AIR_UNLIVE = 6000;
const airKinds = n => n.id === WORLD.bases.airP?.id || n.id === WORLD.bases.airE?.id ? ['f35', 'f35', 'a10', 'v22'] : WORLD.sites.find(s => s.id === n.id)?.big ? ['f35', 'a10', 'v22'] : ['f35', 'a10'];
const teamOf = own => own === 'P' ? 'A' : 'B';
let AIR = [];   // { node, f (its FIELDS entry), slots: [{ type, jet, ready (war clock when the next one can come) }], live, own }
function airFresh() { AIR = WAR.nodes.filter(n => n.kind === 'airfield').map(n => ({ node: n, f: null, slots: airKinds(n).map(type => ({ type, jet: null, ready: 0 })), live: false, own: n.own })); airFields(); }
// the runways, for the jets' own code: which side's they are (landing, rearming, a bot's way home)
function airFields() {
  FIELDS.length = 0;
  for (const n of WAR.nodes) {
    if (n.kind !== 'airfield') continue;
    const s = WORLD.sites.find(q => q.id === n.id); if (!s) continue;
    const f = { x0: s.x - s.len / 2, x1: s.x + s.len / 2, z: s.z, half: 24, blend: 130, h: s.h, at: 'start', dir: 1, name: s.n, team: teamOf(n.own), node: n.id };
    FIELDS.push(f); const a = AIR.find(q => q.node === n); if (a) a.f = f;
  }
}
// where each slot parks: along the apron's edge beside the runway (the Osprey on the apron itself)
function airPark(a, i, type) {
  const f = a.f; if (type === 'v22') return { x: f.x0 + (f.x1 - f.x0) / 2 - 150 + i * 45, z: f.z - 72, yaw: -Math.PI / 2 };
  return { x: f.x0 + 90 + i * 48, z: f.z + (i % 2 ? 11 : -11), yaw: -Math.PI / 2 };
}
const parked = (j, a) => j && j.alive && !j.pilot && !j.call && Math.hypot(j.x - (a.f.x0 + a.f.x1) / 2, j.z - a.f.z) < (a.f.x1 - a.f.x0) / 2 + 250 && j.onGround;
function updateAir(H) {
  if (!AIR.length) return;
  for (const a of AIR) {
    if (!a.f) continue;
    const n = a.node, cx = (a.f.x0 + a.f.x1) / 2, d = Math.min(...H.map(h => Math.hypot(h.p.x - cx, h.p.z - a.f.z)));
    // the place changed hands: what was parked there is lost, the new owner's arrive 5 minutes later
    if (a.own !== n.own) {
      a.own = n.own; a.f.team = teamOf(n.own);
      for (const sl of a.slots) { if (sl.jet && (parked(sl.jet, a) || !sl.jet.alive)) { removeJet(sl.jet); sl.jet = null; } else if (sl.jet) sl.jet.campSlot = null; sl.jet = null; sl.ready = WAR.clock + AIR_RESPAWN; }
    }
    // a slot's aircraft was destroyed: the next one in 5 minutes
    for (const sl of a.slots) if (sl.jet && (!sl.jet.alive || !jets.includes(sl.jet))) { sl.jet = null; sl.ready = WAR.clock + AIR_RESPAWN; }
    if (!a.live && d < AIR_LIVE) a.live = true;
    else if (a.live && d > AIR_UNLIVE) { a.live = false; for (const sl of a.slots) if (sl.jet && parked(sl.jet, a)) { removeJet(sl.jet); sl.jet = null; } }
    if (!a.live) continue;
    a.slots.forEach((sl, i) => {
      if (sl.jet || WAR.clock < sl.ready) return;
      const p = airPark(a, i, sl.type);
      if (jets.some(j => j.alive && Math.hypot(j.x - p.x, j.z - p.z) < 22) || actors.some(q => q.alive && Math.hypot(q.p.x - p.x, q.p.z - p.z) < 8)) return;
      sl.jet = spawnJet(teamOf(n.own), p.x, p.z, p.yaw, 0, sl.type); sl.jet.slot = 100 + i; sl.jet.campSlot = sl; // (slots of 100 and up: the jets' own code doesn't replace them)
      if (sl.ready > 0 && n.own === 'P' && d < 3000) say(`A new ${sl.jet.spec.name} is ready at ${n.n}`, 4);
    });
  }
}
function airClear() { for (const a of AIR) for (const sl of a.slots) if (sl.jet) { removeJet(sl.jet); sl.jet = null; } }
const airSave = () => AIR.map(a => [a.node.id, a.slots.map(sl => Math.max(0, Math.round(sl.ready - WAR.clock)))]);
function airLoad(list) { for (const [id, rs] of list || []) { const a = AIR.find(q => q.node.id === id); if (a) a.slots.forEach((sl, i) => { sl.ready = WAR.clock + (rs[i] || 0); }); } for (const a of AIR) a.own = a.node.own; }
export const airStats = () => AIR.map(a => ({ n: a.node.n, own: a.node.own, live: a.live, slots: a.slots.map(sl => sl.jet ? (sl.jet.alive ? sl.type : 'wreck') : `${sl.type} in ${Math.max(0, Math.round(sl.ready - WAR.clock))} s`) }));

// ---------------------------------------------------------------- the admin's orders for OPERA
// The game running the war tells the match-list server how it stands about once a minute and picks up any orders
// given on the admin page there (attack or raid a place, reinforce one OPERA holds). Each order is carried out once.
let linkT = 3, linking = false;
const LOBBY = () => String(globalThis.CC_LOBBY || '').replace(/\/$/, '');
function warLink(dt) {
  if (CAMP.kind !== 'pub' || NETF.client || linking || !LOBBY() || typeof fetch !== 'function' || (linkT -= dt) > 0) return;
  linkT = 60; linking = true;
  const report = { v: 1, nodes: WAR.nodes.map(n => [n.id, n.n, n.kind, Math.round(n.x), Math.round(n.z), n.own, Math.round(n.g)]), groups: WAR.groups.map(g => [g.id, g.side || 'E', Math.round(g.x), Math.round(g.z), Math.round(g.n), g.to]), man: Math.round(WAR.eStock.man), done: WAR.lastOrd || 0, players: humans().length, host: WNET.me?.() || '', hid: WNET.hostId?.() || '', snap: warSnapshot() };
  fetch(LOBBY() + '/api/war', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(report) })
    .then(r => r.status === 409 ? r.json() : null).then(j => { if (j?.why === 'taken' && j.host && WAR.on) WNET.taken?.(String(j.host)); }).catch(() => {})
    .then(() => fetch(LOBBY() + '/api/war', { cache: 'no-store' })).then(r => r && r.ok ? r.json() : null)
    .then(j => { if (j && Array.isArray(j.orders) && WAR.on) for (const o of j.orders.sort((a, b) => a.id - b.id)) if ((o.id | 0) > (WAR.lastOrd || 0)) { WAR.lastOrd = o.id | 0; applyOrder(o); } })
    .catch(() => {}).finally(() => { linking = false; });
}
export function applyOrder(o) {
  const t = WAR.byId.get(o.to | 0); if (!t) return false;
  const want = Math.max(4, Math.min(40, o.n | 0 || 12));
  if (o.k === 'reinforce') { if (t.own !== 'E') return false; const n = Math.min(want, WAR.eStock.man); WAR.eStock.man -= n; t.g += n; return true; }
  if (o.k !== 'attack' && o.k !== 'raid') return false;
  if (t.own === 'E') return false;
  let f = o.from ? WAR.byId.get(o.from | 0) : null;
  if (!f || f.own !== 'E') f = WAR.nodes.filter(n => n.own === 'E' && n.g > 4).sort((a, b) => dist(a, t) - dist(b, t))[0];
  if (!f) return false;
  const n = Math.min(want, Math.max(4, Math.round(WAR.eStock.man))); WAR.eStock.man = Math.max(0, WAR.eStock.man - n);
  WAR.groups.push({ id: gid++, side: 'E', x: f.x, z: f.z, n, to: t.id, from: f.id, raid: o.k === 'raid' || undefined });
  if (nearH(t) < 5000 || WAR.intelT > 0) say(`OPERA is moving on ${t.n}`, 6);
  return true;
}

// ---------------------------------------------------------------- pickups: a 4x4 or the Osprey comes for you
// Paid from your own money first, then the side's (a joined player's from the side's). A 4x4 drives in from the
// direction of the nearest place you hold, its driver gets out when you're aboard and joins your squad. The Osprey
// flies itself from wherever it is (or is rolled out at your nearest airfield that has one ready), lands close by with
// the ramp toward you and waits about two and a half minutes; take the pilot's seat to fly it yourself.
const RIDE_COST = { jeep: 150, osprey: 400 };
function payRide(pl, cost) {
  if (pl.remote) { if (WAR.bank < cost) return `Not enough money ($${cost})`; WAR.bank -= cost; return null; }
  const why = ECON.can({ cost, mat: 0 }, pl); if (why) return why; ECON.pay({ cost, mat: 0 }, pl); return null;
}
export function callJeep(pl) {
  if (!WAR.on || NETF.client) return null;
  if (!pl.alive || pl.downed > 0) return 'Not now';
  if (pl.veh || pl.jet || pl.p.ob) return 'Get out first';
  if (actors.some(a => a.camp?.delivery && a.camp.lead === pl && a.alive && a.veh)) return 'Your 4x4 is already on its way';
  const home = WAR.nodes.filter(n => n.own === 'P').sort((a, b) => dist(a, pl.p) - dist(b, pl.p))[0];
  if (!home) return 'You hold nowhere a 4x4 can come from';
  // it starts about 600 m out on that side (or at the place, if that's nearer), on open ground it can drive from
  const d = dist(home, pl.p), k = d > 650 ? 600 / d : 1, cx = pl.p.x + (home.x - pl.p.x) * k, cz = pl.p.z + (home.z - pl.p.z) * k;
  const s = vehicleSpot(cx, cz, 120, 3.2); if (!s || heightAt(s.x, s.z) < WATER + 0.5) return 'No way for a 4x4 to reach you here';
  const why = payRide(pl, RIDE_COST.jeep); if (why) return why;
  const v = spawnVehicle('A', s.x, s.z, yawTo(s.x, s.z, pl.p.x, pl.p.z), 'ranger');
  const drv = newSoldier('A', 'rifleman', { squad: true, lead: pl, delivery: true });
  spawnActor(drv, s.x + 3, s.z + 3, 0); drv.ai.reset(); enterSeat(drv, v, 0); WAR.squad.push(drv);
  navUse(pl.p.x, pl.p.z); drv.ai.order = { x: pl.p.x, z: pl.p.z, stop: 10, pickup: pl };
  return `A 4x4 is coming from the direction of ${home.n} ($${RIDE_COST.jeep}). Its driver hands it over when you're in`;
}
export function callOsprey(pl) {
  if (!WAR.on || NETF.client) return null;
  if (!pl.alive || pl.downed > 0) return 'Not now';
  if (pl.veh || pl.jet || pl.p.ob) return 'Get out first';
  let j = freeOsprey('A', pl.p.x, pl.p.z, pl);
  if (!j) {
    // none about: roll out the one at your nearest airfield that has it ready
    for (const a of AIR.filter(a => a.f && a.node.own === 'P').sort((p, q) => dist(p.node, pl.p) - dist(q.node, pl.p))) {
      const i = a.slots.findIndex(sl => sl.type === 'v22' && !sl.jet && WAR.clock >= sl.ready); if (i < 0) continue;
      const sl = a.slots[i], p = airPark(a, i, 'v22');
      sl.jet = spawnJet('A', p.x, p.z, p.yaw, 0, 'v22'); sl.jet.slot = 100 + i; sl.jet.campSlot = sl; j = sl.jet; break;
    }
  }
  if (!j) return 'No Osprey is free: one at an airfield you hold comes back 5 minutes after it was lost';
  const spot = landingSpot(pl.p.x, pl.p.z); if (!spot) return 'Nowhere flat and open for the Osprey to land near you';
  if (j.call?.by !== pl) { const why = payRide(pl, RIDE_COST.osprey); if (why) return why; }
  const eta = ospreyPickup(j, pl, spot);
  return `The Osprey is coming for you ($${RIDE_COST.osprey}): about ${eta < 120 ? `${eta} s` : `${Math.round(eta / 60)} min`}. It lands close by with the ramp toward you`;
}
// the 4x4's driver: once you're aboard he gets out and joins your squad (so the wheel is yours)
function deliveries() {
  for (const a of actors) {
    const c = a.camp; if (!c?.delivery || !a.alive || !a.veh) continue;
    if (c.lead?.veh?.v === a.veh.v && Math.abs(a.veh.v.speed) < 2) { a.ai.order = null; a.ai.waitT = 0; a.ai.dismount = true; c.delivery = false; }
  }
}
// the public war as the server has it: its latest copy, and the game running it now (if one is), to join instead
export async function fetchPublicWar() {
  if (!LOBBY() || typeof fetch !== 'function') return null;
  const r = await fetch(LOBBY() + '/api/war?snap=1', { cache: 'no-store' }); if (!r.ok) return null;
  const j = await r.json(); const snap = j?.snap && j.snap.v === 1 ? { ...j.snap, pub: 1 } : null;
  return { snap, host: typeof j?.host === 'string' ? j.host : null };
}
export const _camptest = { done: m => missionDone(m), chains: () => updateChains(99) };
