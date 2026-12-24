// Game modes: firing range, Team Deathmatch, and Frontline (six capture points, lives, squad-leader spawns).
import { disposeTree } from './bake.js';
import { actors, makeActor, spawnActor, hooks, kill, wep, setLoadout, NETF, clearBodies } from './actors.js';
import { spawnVehicle, clearVehicles, vehicleSpot, vehicles, removeVehicle, vhooks } from './vehicles.js';
import { Brain, aiCfg, clearIntel, intel, aiClock, crewVehicles } from './ai.js';
import { bhooks } from './bullets.js';
import { thooks, nades, truckBlast, cookBlast } from './throwables.js';
import { SPAWN, TDM, FRONT, pickArena } from './layout.js';
import { isFree } from './collide.js';
import { resetStructs } from './structs.js';
import { heightAt, WATER, PLAYX, PLAYZ } from './terrain.js';
import { NAMES, RANKS, TEAMS } from './data.js';
import { buildPoints, clearPoints, setPointState, makeRallyMesh, removeMesh } from './objviz.js';
import { sfx } from './audio.js';
import { buildFine } from './nav.js';
import { clearVnav } from './vnav.js';
import { learnStart, learnKill, learnEnd, tacticResult, roleMix } from './learn.js';
import { startOps, clearOps, updateOps, opsHelpers, opsGoal, opsSpawnOptions, opsBotSpawn, refreshCommanders, setCommander, opsTeamLives, placeName, hitObject, blastObjects, opsState, opsHQ, clearClientOps, DIFFS } from './ops.js';
import { updateCrates } from './vehicles.js';
import { setupJets, clearJets, botPilot, jetFor, enterJet, jcfg, jets, fieldOf, setFieldTeams } from './aircraft.js';
import { startWar, stopWar, updateWar, warRespawn, startClientWar } from './campaign.js';

export const GAME = { mode: 'range', state: 'play', score: { A: 0, B: 0 }, limit: 40, time: 600, feed: [], deathInfo: null, respawnT: 0, msg: null, teamSize: 8, front: null, clock: 0 };
let player = null;
export const RADIUS = 15, HOLD = 30, ATT_LIVES = 25, DEF_LIVES = 50, MAX_RALLY = 2;
const zoneOf = () => GAME.mode === 'tdm' ? TDM.zone : GAME.mode === 'front' ? FRONT.zone : { x0: -PLAYX, x1: PLAYX, z0: -PLAYZ, z1: PLAYZ };
const isOps = () => GAME.mode === 'ops';
export const zone = zoneOf;
// a feed line for everyone, or for one team only (Operations keeps each side's news to itself)
const feed = (e, team) => { GAME.feed.unshift({ t: 6, ...e, ...(team ? { team } : {}) }); if (GAME.feed.length > 8) GAME.feed.pop(); };

export function initModes(pl) {
  player = pl;
  hooks.onKill = (v, k, info, head) => {
    const w = info?.weapon || (k ? wep(k).name : 'unknown');
    feed({ k: k ? k.name : null, kt: k?.team, v: v.name, vt: v.team, w, head });
    // the bots learn from every death: which tactic won or lost, and where it happened
    if (GAME.state === 'play' && !NETF.client) {
      learnKill(v, k);
      if (k?.ai?.tac && k !== v && k.team !== v.team) { tacticResult(k, k.ai.tac, 1); k.ai.tac = null; }
      if (v.ai?.tac) { tacticResult(v, v.ai.tac, -1); v.ai.tac = null; }
    }
    if (k && k !== v && k.team !== v.team) { k.kills++; k.score += head ? 120 : 100; if (GAME.mode === 'tdm' && GAME.state === 'play') GAME.score[k.team]++; }
    // assists: anyone else on the killer's side who hurt the victim in the last 15 seconds (+50 score each)
    if (v.dmgBy && !NETF.client) { const now = performance.now(); for (const [a, t] of v.dmgBy) if (a !== k && a !== v && a.team !== v.team && now - t < 15000) { a.assists = (a.assists || 0) + 1; a.score += 50; if (a === player) GAME.onPlayerAssist?.(v); } v.dmgBy = null; }
    if (v === player) {
      const d = k ? Math.hypot(k.p.x - v.p.x, k.p.z - v.p.z) : 0;
      GAME.deathInfo = { by: k && k !== v ? k.name : null, team: k?.team, w, d, head };
      GAME.respawnT = GAME.mode === 'range' ? 2 : 5;
    }
    if (k === player && v !== player) GAME.onPlayerKill?.(v, head);
  };
  hooks.onDown = (v, info) => {
    feed({ down: true, v: v.name, vt: v.team, k: info?.attacker?.name, kt: info?.attacker?.team, t: 4 });
    if (info?.attacker === player) GAME.onPlayerKill?.(v, false, true);
  };
  hooks.onRevive = (v, by) => { if (v === player) GAME.msg = `Revived by ${by.name}`; if (by === player) GAME.msg = `You revived ${v.name}`; };
  bhooks.onShot = (s, o, w) => { if (!s) return; for (const a of actors) if (a.ai && a.alive && a.team !== s.team) a.ai.heard(s, o.x, o.z, w.loud); };
  thooks.onBlast = (x, y, z, r, owner) => { for (const a of actors) if (a.ai && a.alive) a.ai.alert = 1; if (isOps() && x !== undefined) blastObjects(x, y, z, Math.max(6, r || 8), owner); };
  bhooks.onObjHit = (obj, b) => { if (isOps()) hitObject(obj, b); };
  aiCfg.radio = (team, who, text) => feed({ info: `[Radio] ${who}: ${text}`, t: 9, radio: true }, team);
  aiCfg.placeName = (x, z) => placeName(x, z);
  // jets: what the side has seen (for bombing), its anti-air sites, kills and messages
  jcfg.known = t => { const out = []; for (const [, o] of intel[t]) if (aiClock() - o.t < 40 && o.e.alive && !o.e.jet) out.push({ x: o.x, z: o.z, veh: !!o.e.veh }); return out; };
  jcfg.aa = () => { const O = GAME.ops; if (!O) return []; return O.sites.filter(s => s.type === 'aa' && s.st !== 'done').map(s => ({ id: s.id, x: s.x, z: s.z, n: s.n, team: O.def })); };
  jcfg.feed = (team, text) => { if (text) feed({ info: text, t: 6 }, team); };
  jcfg.fx = (k, x, y, z) => GAME.opsFx?.(k, x, y, z);
  jcfg.onKill = (j, by) => { if (by) { by.score = (by.score || 0) + 100; by.kills = (by.kills || 0) + 1; } feed({ info: `${by ? by.name : 'Someone'} shot down ${/^[AEIOU]/.test(TEAMS[j.team].short) ? 'an' : 'a'} ${TEAMS[j.team].short} jet`, t: 6 }); };
  opsHelpers({ feed,
    intel: t => [...intel[t].values()].map(o => ({ x: o.x, z: o.z, exact: o.exact, age: aiClock() - o.t, e: o.e })),
    fx: (k, x, y, z) => { GAME.opsFx?.(k, x, y, z); if (k === 'gun') { const L = aiCfg.listener; if (L) { const d = Math.hypot(L.x - x, L.z - z); sfx('boom', { x, y, z, big: 0.9, dist: d, delay: d / 343 }); } } },
    incoming: (team, x, z) => { if (player.team === team && Math.hypot(player.p.x - x, player.p.z - z) < 250) GAME.msg = 'Incoming artillery! Take cover'; GAME.opsIncoming?.(team, x, z); }, spawnAI: (a, x, z, yaw) => spawnAI(a, x, z, yaw), respawnPlayerAt: (x, z, yaw) => { respawnAt(x, z, yaw); GAME.afterSpawn?.(); }, tell: (a, text) => { if (a === player) GAME.msg = text; else if (a.remote) GAME.opsTell?.(a, text); }, alert: (team, text) => { if (player.team === team) GAME.msg = text; GAME.opsAlert?.(team, text); }, big: (team, text) => { if (player.team === team) GAME.msg = text; GAME.opsAlert?.(team, text); } });
}

function freeSpot(c, spread = 30) {
  for (let k = 0; k < 40; k++) {
    const x = c.x + (Math.random() - .5) * spread, z = c.z + (Math.random() - .5) * spread, g = heightAt(x, z);
    if (g < WATER + 0.3 || !isFree(x, z, 0.45, g + 0.4, g + 1.8)) continue;
    if (actors.some(a => a.alive && Math.hypot(a.p.x - x, a.p.z - z) < 1.5)) continue;
    return { x, z };
  }
  return { x: c.x, z: c.z };
}
const yawTo = (x, z, tx, tz) => Math.atan2(-(tx - x), -(tz - z));
function zoneCenter() { const z = zoneOf(); return { x: (z.x0 + z.x1) / 2, z: (z.z0 + z.z1) / 2 }; }

function resetWorld() {
  stopWar(); GAME.war = null;
  resetStructs(); // every building as new
  clearJets(); clearVehicles(); clearBodies(); clearVnav();
  for (const n of nades.splice(0)) n.m.parent?.remove(n.m);
  for (const a of actors) if (a !== player) { a.body.root.parent?.remove(a.body.root); disposeTree(a.body.root); }
  actors.splice(0, actors.length, player);
  if (GAME.front) { for (const r of GAME.front.rallies) removeMesh(r.mesh); }
  GAME.front = null; clearPoints(); clearOps(); clearClientOps(); GAME.ops = null; GAME.opsView = null;
  aiCfg.goalFor = null; aiCfg.onLeader = null; player.leader = false; player.lives = Infinity;
  GAME.feed.length = 0; GAME.state = 'play'; clearIntel();
}
const ROLES = ['rifleman', 'medic', 'gunner', 'marksman', 'at', 'rifleman', 'smg', 'breacher', 'rifleman', 'medic'];
function roster(teamSize, skill, hostTeam = 'A') {
  aiCfg.skill = skill || 1;
  learnStart(aiCfg.skill, GAME.mode);
  const roles = { A: roleMix(ROLES), B: roleMix(ROLES) };
  const names = [...NAMES].sort(() => Math.random() - 0.5); let ni = 0;
  for (const team of ['A', 'B']) {
    const n = team === hostTeam ? teamSize - 1 : teamSize;
    for (let i = 0; i < n; i++) {
      const a = makeActor({ team, role: roles[team][i % ROLES.length], name: `${RANKS[(ni * 3 + Math.floor(ni / names.length)) % RANKS.length]} ${names[ni % names.length]}` }); ni++; // a new rank each time the names come round again, so nobody shares a name
      new Brain(a);
    }
  }
  player.team = hostTeam; player.kills = player.deaths = player.score = 0;
}
function spawnAI(a, x, z, yaw) { if (a.remote) { spawnActor(a, x, z, yaw); return; } spawnActor(a, x, z, yaw); a.ammo.forEach(m => m.reserve *= 2); a.ai.reset(); }

// ---------------- campaign (Harrow Reach): you start at the headquarters, Fort Albion, with vehicles beside it
// taking the war over from a host who left: the latest copy of it, and you stay where you were
export function startCampFrom(snap, at) {
  resetWorld(); GAME.mode = 'camp'; GAME.state = 'play'; GAME.clock = 0; player.team = 'A'; player.lives = Infinity;
  const p = at || SPAWN; respawnAt(p.x, p.z, player.p.yaw || 0);
  startWar(player, GAME, snap);
}
export function startCamp(snap = null) {
  resetWorld(); GAME.mode = 'camp'; GAME.state = 'play'; GAME.clock = 0; player.team = 'A'; player.lives = Infinity;
  respawnAt(SPAWN.x, SPAWN.z, SPAWN.yaw);
  if (!NETF.client) startWar(player, GAME, snap);
  if (!NETF.client) for (let k = 0; k < 3; k++) { const s = vehicleSpot(SPAWN.x + 14 + k * 6, SPAWN.z + 14, 20, k === 2 ? 4.2 : 3); spawnVehicle('A', s.x, s.z, SPAWN.yaw, k === 2 ? 'truck' : 'ranger'); }
}
// ---------------- range
export function startRange() { resetWorld(); GAME.mode = 'range'; player.team = 'A'; respawnAt(SPAWN.x, SPAWN.z, SPAWN.yaw); if (!NETF.client) { const s = vehicleSpot(SPAWN.x + 14, SPAWN.z + 14, 20); spawnVehicle('A', s.x, s.z, SPAWN.yaw); const t = vehicleSpot(SPAWN.x - 16, SPAWN.z + 16, 24, 4.2); spawnVehicle('A', t.x, t.z, SPAWN.yaw, 'truck'); } }
// one vehicle for each side at the start of every match, near where that side starts
// four 4x4s for each side at the start of every match
// a destroyed jeep stays as a wreck; a new one turns up at the team's HQ 45 seconds later (a new ammo truck after 90)
// and three ammo trucks for each side, which restock their loads while parked at HQ
const HQV = { spots: null, face: null, due: { A: [], B: [] } };
vhooks.home = t => HQV.spots?.[t] || (GAME.mode === 'range' ? SPAWN : null);
vhooks.bigBlast = truckBlast; vhooks.cookBlast = cookBlast;
// refilling a truck is paid for where a side has a budget (Operations): a full load of rounds and gear 600, a gun 40
export const TRUCK_REFILL = 600;
vhooks.pay = (t, share, guns) => {
  const O = GAME.mode === 'ops' ? GAME.ops : null; if (!O?.budget) return true;
  const price = Math.ceil(share * TRUCK_REFILL + guns * 40);
  if (O.budget[t] < price) return false;
  O.budget[t] -= price; return true;
};
const CAP = { ranger: 4, truck: 3 };
function hqSpot(c, type) {
  const room = type === 'truck' ? 4.2 : 2.9;
  for (let k = 0; k < 12; k++) { const a = Math.random() * 6.28, q = vehicleSpot(c.x + Math.cos(a) * (14 + k * 4), c.z + Math.sin(a) * (14 + k * 4), 26, room); if (vehicles.every(o => !o.alive || Math.hypot(o.x - q.x, o.z - q.z) > (type === 'truck' ? 11 : 8))) return q; }
  return null;
}
function replaceVehicles(dt) {
  if (NETF.client || !HQV.spots || GAME.state !== 'play' || isOps()) return; // in Operations the commander buys new ones
  for (const v of vehicles) if (!v.alive && !v.replaced) { v.replaced = true; HQV.due[v.team].push({ t: v.type === 'truck' ? 90 : 45, type: v.type || 'ranger' }); }
  for (const t of ['A', 'B']) {
    const q = HQV.due[t]; for (const d of q) d.t -= dt;
    for (const d of q.filter(d => d.t <= 0)) {
      q.splice(q.indexOf(d), 1);
      if (vehicles.filter(v => v.alive && v.team === t && (v.type || 'ranger') === d.type).length >= CAP[d.type]) continue;
      const s = hqSpot(HQV.spots[t], d.type);
      if (s) { spawnVehicle(t, s.x, s.z, yawTo(s.x, s.z, HQV.face.x, HQV.face.z), d.type); feed({ info: `${TEAMS[t].name}: a new ${d.type === 'truck' ? 'ammo truck' : '4x4'} has arrived at HQ` }); }
      else d.t = 10; // no room just now: try again shortly
      if (!s) q.push(d);
    }
  }
  // keep at most 12 wrecks about
  const wrecks = vehicles.filter(v => !v.alive);
  if (wrecks.length > 12) removeVehicle(wrecks.sort((a, b) => b.deadT - a.deadT)[0]);
}
function teamVehicles(spots, face) {
  HQV.spots = spots; HQV.face = face; HQV.due = { A: [], B: [] };
  if (NETF.client) return;
  for (const t of ['A', 'B']) {
    const c = spots[t], placed = [];
    for (let k = 0; k < 4; k++) {
      let s = null;
      for (let tries = 0; tries < 12 && !s; tries++) {
        const a = Math.random() * Math.PI * 2, r = 14 + tries * 4, q = vehicleSpot(c.x + Math.cos(a) * r, c.z + Math.sin(a) * r, 26);
        if (placed.every(o => Math.hypot(o.x - q.x, o.z - q.z) > 8)) s = q;
      }
      if (!s) continue;
      placed.push(s); spawnVehicle(t, s.x, s.z, yawTo(s.x, s.z, face.x, face.z));
    }
    for (let k = 0; k < CAP.truck; k++) { const s = hqSpot(c, 'truck'); if (s) spawnVehicle(t, s.x, s.z, yawTo(s.x, s.z, face.x, face.z), 'truck'); }
  }
}

// ---------------- TDM
export function startTDM(opts = {}) {
  resetWorld();
  // a different part of the map each match (never the same one twice in a row)
  const n = TDM.arenas.length; let ai = opts.arena ?? Math.floor(Math.random() * n); if (n > 1 && ai === GAME.arena && opts.arena === undefined) ai = (ai + 1 + Math.floor(Math.random() * (n - 1))) % n;
  GAME.arena = pickArena(ai);
  GAME.mode = 'tdm'; GAME.score = { A: 0, B: 0 }; GAME.time = opts.time || 600; GAME.limit = opts.limit || 40; GAME.teamSize = opts.teamSize || 8;
  aiCfg.zone = TDM.zone; aiCfg.goals = TDM.goals;
  buildFine((TDM.zone.x0 + TDM.zone.x1) / 2, (TDM.zone.z0 + TDM.zone.z1) / 2);
  roster(GAME.teamSize, opts.skill, opts.hostTeam);
  const c = zoneCenter();
  teamVehicles(TDM.spawn, c);
  for (const a of actors) if (a !== player) { const s = freeSpot(TDM.spawn[a.team]); spawnAI(a, s.x, s.z, yawTo(s.x, s.z, c.x, c.z)); }
  if (!NETF.client) crewVehicles(true);
  respawnPlayer();
}

// ---------------- Frontline
export function startFront(opts = {}) {
  resetWorld();
  GAME.mode = 'front'; GAME.clock = 0; GAME.teamSize = opts.teamSize || 8;
  aiCfg.zone = FRONT.zone; aiCfg.goals = FRONT.points;
  roster(GAME.teamSize, opts.skill, opts.hostTeam);
  const attTeam = opts.attTeam || (opts.side === 'def' ? 'B' : 'A');
  GAME.front = {
    attTeam, defTeam: attTeam === 'A' ? 'B' : 'A', active: 0, rallies: [], leader: null, election: null, rallyCd: 0,
    points: FRONT.points.map(q => ({ ...q, held: 0, status: 'idle', att: 0, def: 0 })),
  };
  buildPoints(FRONT.points, RADIUS);
  fineFor(0);
  for (const a of actors) a.lives = a.team === attTeam ? ATT_LIVES : DEF_LIVES;
  aiCfg.goalFor = goalFor; aiCfg.onLeader = aiLeader;
  teamVehicles({ [attTeam]: FRONT.start, [attTeam === 'A' ? 'B' : 'A']: FRONT.dspawn[0] || FRONT.points[0] }, FRONT.points[0]);
  setupJets(attTeam, attTeam === 'A' ? 'B' : 'A'); // each side's airfield and its aircraft (every mode but Team Deathmatch)
  const F = GAME.front;
  refreshLeader();
  const P0 = F.points[0];
  for (const a of actors) {
    const s = a.team === F.attTeam ? freeSpot(FRONT.start, 26) : freeSpot(Math.random() < 0.5 ? FRONT.dspawn[0] : P0, 22);
    const tgt = a.team === F.attTeam ? P0 : FRONT.start;
    if (a === player) respawnAt(s.x, s.z, yawTo(s.x, s.z, tgt.x, tgt.z));
    else spawnAI(a, s.x, s.z, yawTo(s.x, s.z, tgt.x, tgt.z));
  }
  if (!NETF.client) crewVehicles(true);
}
// ---------------- Operations
export function startOpsMode(opts = {}) {
  resetWorld();
  GAME.mode = 'ops'; GAME.clock = 0; GAME.teamSize = opts.teamSize || 8;
  aiCfg.zone = { x0: -PLAYX, x1: PLAYX, z0: -PLAYZ, z1: PLAYZ }; aiCfg.goals = [];
  roster(GAME.teamSize, opts.skill, opts.hostTeam);
  const attTeam = opts.attTeam || (opts.side === 'def' ? 'B' : 'A');
  const O = GAME.ops = startOps({ attTeam, diff: opts.diff, lives: opts.lives, minutes: opts.minutes, budget: opts.budget, teamSize: GAME.teamSize });
  for (const a of actors) if (!a.opsOfficer) a.lives = O.livesCfg;
  aiCfg.goalFor = a => opsGoal(a); aiCfg.onLeader = null;
  const hq = O.hq, mid = { x: (hq.A.x + hq.B.x) / 2, z: (hq.A.z + hq.B.z) / 2 };
  teamVehicles(hq, mid);
  setupJets(attTeam, attTeam === 'A' ? 'B' : 'A');
  for (const a of actors) {
    if (a.opsOfficer) continue;
    const goal = a.team === O.def && a !== player ? opsGoal(a) : null;
    const s = goal ? freeSpot(goal, 20) : freeSpot(hq[a.team], 26), face = a.team === O.att ? mid : hq[O.att];
    if (a === player) respawnAt(s.x, s.z, yawTo(s.x, s.z, face.x, face.z));
    else spawnAI(a, s.x, s.z, yawTo(s.x, s.z, face.x, face.z));
  }
  refreshCommanders();
  if (!NETF.client) crewVehicles(true);
}
export function opsCommander(team, a) { if (GAME.ops && a) setCommander(team, a); }
function updateOpsMode(dt) {
  const O = GAME.ops; if (!O) return;
  const w = updateOps(dt);
  if (w) return end(w);
  for (const a of actors) {
    if (a === player || a.remote || a.alive || a.deadT < 6 || a.lives <= 0 || a.opsOfficer || a.opsDriver) continue;
    if (botPilot(a)) { a.lives--; continue; }
    const o = opsBotSpawn(a); if (!o) continue;
    const s = freeSpot(o, 10), t = O.sites.find(x => x.id === a.ai?.opsSite) || hqOf(O, a.team === O.att ? O.def : O.att);
    spawnAI(a, s.x, s.z, yawTo(s.x, s.z, t.x, t.z)); a.lives--;
  }
  const out = t => !actors.some(a => a.team === t && (a.alive || a.lives > 0) && !a.opsOfficer);
  if (GAME.clock > 5 && out(O.att)) return end(O.def);
  if (GAME.clock > 5 && out(O.def)) return end(O.att);
}
const hqOf = (O, t) => O.hq[t];
function setLeader(a) {
  const F = GAME.front;
  if (F.leader === a) return;
  if (F.leader) F.leader.leader = false;
  F.leader = a;
  if (a) {
    a.leader = true;
    feed({ info: `${a === player ? 'You are' : a.name + ' is'} squad leader`, t: 8 });
  }
}
// the leader the players voted for in the lobby (no second vote once the match starts)
export function lobbyLeader(a) {
  const F = GAME.front; if (!F || !a) return;
  setLeader(a);
  F.election = null;
  F.electionKey = actors.filter(x => x.team === F.attTeam && (x.isPlayer || x.remote)).map(x => x.id).join(',');
}
export function refreshLeader() {
  const F = GAME.front; if (!F || GAME.state !== 'play') return;
  const team = actors.filter(a => a.team === F.attTeam);
  const humans = team.filter(a => a.isPlayer || a.remote);
  const key = humans.map(a => a.id).join(',');
  if (F.electionKey === key && (humans.length || team.includes(F.leader))) return;
  F.electionKey = key;
  F.election = null;
  if (humans.length < 2) {
    setLeader(humans[0] || (team.includes(F.leader) ? F.leader : team[0]) || null);
    return;
  }
  if (!humans.includes(F.leader)) setLeader(null);
  F.election = { candidates: humans, votes: new Map(), deadline: GAME.clock + 20 };
}
function finishElection() {
  const F = GAME.front, E = F.election;
  const tally = new Map(E.candidates.map(a => [a, 0]));
  for (const choice of E.votes.values()) tally.set(choice, tally.get(choice) + 1);
  const incumbent = E.candidates.includes(F.leader) ? F.leader : E.candidates[0];
  const winner = E.candidates.reduce((best, a) => tally.get(a) > tally.get(best) ? a : best, incumbent);
  F.election = null;
  setLeader(winner);
}
export function castVote(voter, choiceId) {
  const E = GAME.state === 'play' && GAME.front?.election;
  const choice = E && E.candidates.find(a => a.id === choiceId);
  if (!choice || !E.candidates.includes(voter) || E.votes.has(voter)) return 'That squad-leader vote is no longer available';
  E.votes.set(voter, choice);
  if (E.votes.size === E.candidates.length) finishElection();
  return null;
}
// detailed AI routing covers the point being fought over and its approach
function fineFor(i) {
  const q = FRONT.points[i], prev = i > 0 ? FRONT.points[i - 1] : FRONT.start;
  const dx = prev.x - q.x, dz = prev.z - q.z, dl = Math.hypot(dx, dz) || 1;
  buildFine(q.x + dx / dl * 160, q.z + dz / dl * 160);
}
export function placeRally(a) {
  if (NETF.client) { GAME.netRally?.(); return null; }
  const F = GAME.front; if (!F || GAME.state !== 'play' || F.leader !== a || !a.alive || a.downed > 0) return 'Only the active squad leader can do that';
  if (F.rallyCd > 0) return `Wait ${Math.ceil(F.rallyCd)} s`;
  const p = a.p, g = heightAt(p.x, p.z);
  if (!p.onGround || g < WATER + 0.2) return 'Find solid ground first';
  const q = F.points[F.active];
  if (q && Math.hypot(p.x - q.x, p.z - q.z) < RADIUS + 8) return 'Too close to the point';
  if (actors.some(e => e.team !== a.team && e.alive && Math.hypot(e.p.x - p.x, e.p.z - p.z) < 25)) return 'Enemies too close';
  F.rallies.push({ x: p.x, z: p.z, mesh: makeRallyMesh(p.x, p.z), t: GAME.clock, n: (F.rallyN = (F.rallyN || 0) + 1) });
  if (F.rallies.length > MAX_RALLY) removeMesh(F.rallies.shift().mesh);
  F.rallyCd = 10;
  feed({ info: `${a === player ? 'You' : a.name} placed spawn point ${F.rallyN}`, t: 6 });
  sfx('ammo');
  return null;
}
function aiLeader(a, brain) {
  const F = GAME.front; if (!F || F.rallyCd > 0) return;
  const q = F.points[F.active]; if (!q) return;
  if (!F.rallies.length) { if (GAME.clock > 2) placeRally(a); return; }
  // keep a spawn point within reach of the fight: drop a new one once we are well ahead of the old ones
  const nearest = Math.min(...F.rallies.map(r => Math.hypot(r.x - q.x, r.z - q.z)));
  const me = Math.hypot(a.p.x - q.x, a.p.z - q.z);
  if (nearest > me + 120 && me < 300 && me > 60 && !brain.tVis && GAME.clock - F.rallies.at(-1).t > 25) placeRally(a);
}
// where each AI should be: attackers push into the point, defenders hold it and the approach
function goalFor(a) {
  const F = GAME.front, q = F.points[F.active]; if (!q) return null;
  const s = a.ai.slot;
  if (!s || s.i !== F.active) {
    const prev = F.active > 0 ? F.points[F.active - 1] : FRONT.start;
    const dx = prev.x - q.x, dz = prev.z - q.z, dl = Math.hypot(dx, dz) || 1;
    let x, z, hold = 'crouch';
    if (a.team === F.attTeam || Math.random() < 0.6) { const r = Math.sqrt(Math.random()) * (RADIUS - 3), an = Math.random() * 6.28; x = q.x + Math.cos(an) * r; z = q.z + Math.sin(an) * r; }
    else { const fwd = 20 + Math.random() * 30, side = (Math.random() - .5) * 40; x = q.x + dx / dl * fwd - dz / dl * side; z = q.z + dz / dl * fwd + dx / dl * side; if (a.role === 'marksman') hold = 'prone'; }
    a.ai.slot = { i: F.active, x, z, hold, face: yawTo(q.x, q.z, prev.x, prev.z), key: `${F.active}:${a.id}` };
  }
  const t = a.ai.slot;
  return { x: t.x, z: t.z, key: t.key, hold: t.hold, face: a.team === F.defTeam ? t.face : undefined, push: a.team === F.attTeam };
}
export function spawnOptions(a) {
  if (isOps()) return opsSpawnOptions(a);
  const F = GAME.front; if (!F) return [];
  const fl = fieldOf(a.team), air = fl ? [{ x: fl.dir > 0 ? fl.x0 + 160 : fl.x1 - 160, z: fl.z - 60, name: fl.name || 'Airfield' }] : [];
  if (a.team === F.defTeam) { const d = FRONT.dspawn[Math.min(F.active, FRONT.dspawn.length - 1)]; return [{ x: d.x, z: d.z, name: 'Defender base' }, ...air]; }
  return [{ ...FRONT.start, name: 'HQ' }, ...F.rallies.map(r => ({ x: r.x, z: r.z, name: `Spawn point ${r.n}` })), ...air];
}
export function respawnAt(x, z, yaw, lo) {
  if (lo) setLoadout(player, lo); else GAME.beforeRespawn?.();
  spawnActor(player, x, z, yaw); GAME.deathInfo = null;
}
export function respawnPlayer(opt) {
  if (NETF.client) { GAME.netRespawn?.(opt); return false; }
  if (GAME.mode === 'tdm') { const s = freeSpot(TDM.spawn[player.team]), c = zoneCenter(); respawnAt(s.x, s.z, yawTo(s.x, s.z, c.x, c.z)); return true; }
  if (isOps()) {
    if (player.lives <= 0) return false;
    if (opt === 99 || opt === 98 || opt === 97) { const j = jetFor(player.team, opt === 97 ? 'v22' : opt === 98 ? 'a10' : 'f35'); if (!j) { GAME.msg = 'No free aircraft of that kind at your airfield'; return false; } respawnAt(j.x + 4, j.z, 0); enterJet(player, j); player.lives--; return true; }
    const o = spawnOptions(player)[opt || 0]; if (!o) return false;
    if (o.blocked) { GAME.msg = 'Enemies are at that spawn point'; return false; }
    const s = freeSpot(o, 10), O = GAME.ops, t = O.hq[player.team === O.att ? O.def : O.att];
    respawnAt(s.x, s.z, yawTo(s.x, s.z, t.x, t.z)); player.lives--; return true;
  }
  if (GAME.mode === 'front') {
    if (player.lives <= 0) return false;
    const o = spawnOptions(player)[opt || 0]; if (!o) return false;
    const s = freeSpot(o, 8), q = GAME.front.points[GAME.front.active] || o;
    respawnAt(s.x, s.z, yawTo(s.x, s.z, q.x, q.z)); player.lives--; return true;
  }
  if (GAME.mode === 'camp') { const s = warRespawn(player, opt); if (s) { respawnAt(s.x, s.z, Math.random() * 6.28); return true; } }
  respawnAt(SPAWN.x, SPAWN.z, SPAWN.yaw); return true;
}

// ---------------- per frame
export function updateMode(dt) {
  replaceVehicles(dt); updateCrates(dt);
  for (const f of GAME.feed) f.t -= dt;
  while (GAME.feed.length && GAME.feed[GAME.feed.length - 1].t <= 0) GAME.feed.pop();
  if (GAME.mode === 'camp') updateWar(dt);
  if (GAME.mode === 'range' || GAME.mode === 'camp') { if (!player.alive && (GAME.respawnT -= dt) <= 0) respawnPlayer(); return; }
  if (GAME.state !== 'play') return;
  GAME.clock += dt;
  if (!player.alive) GAME.respawnT -= dt;
  if (GAME.mode === 'tdm') return updateTDM(dt);
  if (isOps()) return updateOpsMode(dt);
  updateFront(dt);
}
function updateTDM(dt) {
  GAME.time -= dt;
  if (GAME.score.A >= GAME.limit || GAME.score.B >= GAME.limit || GAME.time <= 0) return end(GAME.score.A === GAME.score.B ? null : GAME.score.A > GAME.score.B ? 'A' : 'B');
  const c = zoneCenter(), z = TDM.zone;
  for (const a of actors) {
    if (a === player || a.remote) continue;
    if (!a.alive && a.deadT > 6) { const s = freeSpot(TDM.spawn[a.team]); spawnAI(a, s.x, s.z, yawTo(s.x, s.z, c.x, c.z)); }
    if (a.alive && (a.p.x < z.x0 - 40 || a.p.x > z.x1 + 40 || a.p.z < z.z0 - 40 || a.p.z > z.z1 + 40)) a.ai.goal = { x: c.x, z: c.z };
  }
}
function updateFront(dt) {
  const F = GAME.front;
  if (F.election && GAME.clock >= F.election.deadline) finishElection();
  F.rallyCd = Math.max(0, F.rallyCd - dt);
  const q = F.points[F.active];
  // capture: attackers inside with no defenders build up hold time; it stays if they leave
  let att = 0, def = 0;
  for (const a of actors) if (a.alive && a.downed <= 0 && Math.hypot(a.p.x - q.x, a.p.z - q.z) < RADIUS) { if (a.team === F.attTeam) att++; else def++; }
  q.att = att; q.def = def;
  // attackers capture while they outnumber the defenders on the point
  q.status = att > def ? 'capturing' : att ? 'contested' : def ? 'held' : 'idle';
  if (att > def) q.held += dt;
  F.points.forEach((p, i) => setPointState(i, i < F.active ? (F.attTeam === 'A' ? 'captured' : 'defended') : i === F.active ? 'active' : 'locked', p.held / HOLD, GAME.clock));
  if (q.held >= HOLD) {
    q.held = HOLD; F.active++;
    feed({ info: `${q.n} captured`, t: 8 }); sfx(F.attTeam === player.team ? 'win' : 'lose');
    GAME.msg = `${q.n} captured${F.active < F.points.length ? ` · next: ${F.points[F.active].n}` : ''}`;
    if (F.active >= F.points.length) return end(F.attTeam);
    for (const a of actors) if (a.ai) { a.ai.slot = null; a.ai.route = null; }
    fineFor(F.active);
  }
  // respawns
  const ds = FRONT.dspawn[Math.min(F.active, FRONT.dspawn.length - 1)], nq = F.points[F.active];
  for (const a of actors) {
    if (a === player || a.remote || a.alive || a.deadT < 6 || a.lives <= 0) continue;
    if (botPilot(a)) { a.lives--; continue; }
    if (a.team === F.defTeam) { const s = freeSpot(ds, 20); spawnAI(a, s.x, s.z, yawTo(s.x, s.z, nq.x, nq.z)); a.lives--; }
    else { const r = (F.rallies.length > 1 && Math.random() < 0.4 ? F.rallies[0] : F.rallies.at(-1)) || FRONT.start; const s = freeSpot(r, 8); spawnAI(a, s.x, s.z, yawTo(s.x, s.z, nq.x, nq.z)); a.lives--; }
  }
  // win and loss
  const canSpawn = t => actors.some(a => a.team === t && a.lives > 0);
  const anyAlive = t => actors.some(a => a.team === t && a.alive && a.downed <= 0);
  if (!anyAlive(F.attTeam) && !canSpawn(F.attTeam) && !actors.some(a => a.team === F.attTeam && a.alive)) return end(F.defTeam);
  if (!anyAlive(F.defTeam) && !canSpawn(F.defTeam) && !actors.some(a => a.team === F.defTeam && a.alive)) return end(F.attTeam);
}
// ---------------- online
// the host brings a joining player (or one rejoining after 'play again') into the running match
export function spawnRemote(a, opt, joining = false) {
  if (a.alive || GAME.state !== 'play') return false;
  if (GAME.mode === 'tdm') {
    const s = freeSpot(TDM.spawn[a.team]), c = zoneCenter();
    if (a.remote.lo !== a.loadout) setLoadout(a, a.remote.lo);
    spawnActor(a, s.x, s.z, yawTo(s.x, s.z, c.x, c.z)); return true;
  }
  if (isOps()) {
    if (a.lives <= 0 && !joining) return false;
    if (opt === 99 || opt === 98 || opt === 97) { const j = jetFor(a.team, opt === 97 ? 'v22' : opt === 98 ? 'a10' : 'f35'); if (!j) return false; if (a.remote.lo !== a.loadout) setLoadout(a, a.remote.lo); spawnActor(a, j.x + 4, j.z, 0); enterJet(a, j); if (!joining) a.lives--; return true; }
    const o = spawnOptions(a)[opt || 0]; if (!o || o.blocked) return false;
    const s = freeSpot(o, 10), O = GAME.ops, t = O.hq[a.team === O.att ? O.def : O.att];
    if (a.remote.lo !== a.loadout) setLoadout(a, a.remote.lo);
    spawnActor(a, s.x, s.z, yawTo(s.x, s.z, t.x, t.z)); if (!joining) a.lives--; return true;
  }
  if (GAME.mode === 'front') {
    if (a.lives <= 0 && !joining) return false;
    const o = spawnOptions(a)[opt || 0]; if (!o) return false;
    const s = freeSpot(o, 8), q = GAME.front.points[GAME.front.active] || o;
    if (a.remote.lo !== a.loadout) setLoadout(a, a.remote.lo);
    spawnActor(a, s.x, s.z, yawTo(s.x, s.z, q.x, q.z)); if (!joining) a.lives--; return true;
  }
  if (GAME.mode === 'camp') {
    // joining: next to the host (if they're alive); after that at the nearest place you hold, or a tent
    // (a player coming over from the last host keeps their place)
    const s = joining && a.remote.at ? freeSpot(a.remote.at, 4) : joining && player.alive ? freeSpot({ x: player.p.x + 3, z: player.p.z + 3 }, 6) : warRespawn(a, opt) || SPAWN;
    if (a.remote.lo !== a.loadout) setLoadout(a, a.remote.lo);
    spawnActor(a, s.x, s.z, Math.random() * 6.28); return true;
  }
  return false;
}
// a joining player's own game: an empty copy of the host's mode, filled in from the host's updates
export function startNetClient(info) {
  resetWorld();
  GAME.mode = info.mode; GAME.state = info.state; GAME.score = { A: 0, B: 0 }; GAME.limit = info.limit || 40; GAME.time = info.time || 600; GAME.teamSize = info.teamSize || 8;
  GAME.winner = null; GAME.deathInfo = null; GAME.respawnT = 0;
  player.team = info.team; player.kills = player.deaths = player.score = 0;
  if (info.mode === 'tdm' && info.arena !== undefined) GAME.arena = pickArena(info.arena);
  if (info.mode === 'front') {
    GAME.front = { attTeam: info.att, defTeam: info.att === 'A' ? 'B' : 'A', active: 0, rallies: [], leader: null, election: null, rallyCd: 0,
      points: FRONT.points.map(q => ({ ...q, held: 0, status: 'idle', att: 0, def: 0 })) };
    buildPoints(FRONT.points, RADIUS);
    setFieldTeams(info.att, info.att === 'A' ? 'B' : 'A'); // which airfield is whose (the host sends the aircraft)
  }
  if (info.mode === 'ops') GAME.opsAtt = info.att;
  if (info.mode === 'camp') { player.lives = Infinity; startClientWar(player, GAME); }
}
export { feed as pushFeed };
function end(winner) { if (!NETF.client) GAME.taught = learnEnd(); GAME.state = 'end'; GAME.winner = winner; sfx(winner === player.team ? 'win' : winner ? 'lose' : 'ui'); }
export function teamLives(t) { if (isOps() && GAME.ops) return opsTeamLives(t); let n = 0; for (const a of actors) if (a.team === t) n += Math.max(0, a.lives); return n; }
export function outOfZone(a) { const z = zoneOf(), m = 12; return a.p.x < z.x0 - m || a.p.x > z.x1 + m || a.p.z < z.z0 - m || a.p.z > z.z1 + m; }
export { intel, kill, setLoadout, aiClock, TEAMS, refreshCommanders, opsState, opsHQ, DIFFS };
