// Player-hosted matches. The host's game is the referee: it runs the AI, bullets that hurt, damage, captures,
// scores and spawns, exactly as offline. Joining players move their own soldier and send what they do; the host
// sends back where everyone is about 15 times a second. Joiners also fly every bullet and grenade locally so
// tracers, impacts, cracks and blasts look and sound right, but only the host's copies can hurt anyone.
import * as THREE from 'three';
import { actors, makeActor, spawnActor, setLoadout, hooks, NETF, defaultLoadout, startAction, revive, kill, sever, stabilise, startDrag, releaseDrag, HELM_AREAS, PLATE_AREAS, BODY_PARTS, ragdollNet } from './actors.js';
import { bhooks, fireBullet } from './bullets.js';
import { thooks, throwNade, fireRocket } from './throwables.js';
import { GAME, startNetClient, spawnRemote, placeRally, refreshLeader as frontLeader, castVote, startRange, ATT_LIVES, DEF_LIVES, HOLD, respawnAt, refreshCommanders } from './mode.js';
import { opsView, setUsing, placeSpawn, removeSpawn, callJeep, callJet, callDrop, toggleOfficer, syncClientWorld, clearClientOps, redeploy, callArty, rideCall, addMark, removeMark, relayMark, approveReq, callOsprey } from './ops.js';
import { setPointState, makeRallyMesh, removeMesh } from './objviz.js';
import { MAPID, MAP } from './terrain.js';
import { aiCfg, panOf } from './ai.js';
import { build } from './data.js';
import { BUILD, joinVerdict } from './update.js';
import { KIT_SLOTS } from './supplies.js';
import { sfx } from './audio.js';
import { SH as STRUCT, SOPT, eventLog, applyEvent, applyLog } from './structs.js';
import { puff, explosionFx, bombFx } from './fx.js';
import { packJets, packShots, applyJets, jetState, applyJetState, jetMsg, gunWeapon, gunWeapon30, setFieldTeams, jets } from './aircraft.js';
import { obWorld } from './osprey.js';
import { openHost, joinHost, PROTO } from './net.js';
import { syncMark as campSyncMark, syncFire as campSyncFire, callSupport as campSupport, callJeep as campJeep, callOsprey as campOsprey, WNET, warFor, applyWar, warRequest, warSnapshot, keepSnapshot, clientWarTick, earn, WAR } from './campaign.js';
import { NETB } from './build.js';
import { getProgress, addXP } from './progress.js';
import { vehicles, packVehicle, vehicleById, spawnVehicle, forceId, enterSeat, leaveSeat, switchSeat, destroy, removeVehicle, useCargo, rearmFrom } from './vehicles.js';

export const NET = { lobby: null, lobbyView: null, stats: { fire: 0, hit: 0, sp: 0, died: 0 }, role: null, hostId: null, status: '', peers: [], peer: null, myId: 0, ss: 0, matchName: '', name: 'Player' };
let ME = null, UI = {};
const STANCES = ['stand', 'crouch', 'prone'];
const num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const r2 = v => Math.round(v * 100) / 100, r3 = v => Math.round(v * 1000) / 1000;
const V = a => new THREE.Vector3(num(a?.[0]), num(a?.[1]), num(a?.[2]));
const unit = a => { const v = V(a); const l = v.length(); return l > 1e-6 ? v.multiplyScalar(1 / l) : null; };
const arr = v => [r3(v.x), r3(v.y), r3(v.z)];
export const cleanName = s => String(s || '').replace(/[^\p{L}\p{N} _.\-]/gu, '').trim().slice(0, 18) || 'Player';
const pitchOf = a => a.ai ? a.ai.aimPitch : a.isPlayer ? a.p.pitch || 0 : a.netPitch || 0;
const send = (rec, m, rel = true) => rec.peer.send(m, rel);
const toAll = (m, rel = true, except = null) => { for (const r of NET.peers) if (r !== except && r.actor) send(r, m, rel); };

export function initNet(me, ui) { ME = me; UI = ui; installHooks();
  // the campaign online: what the host's war tells the players who joined it, and what they ask of it
  WNET.reward = (a, x, m, why) => { if (a.remote) send(a.remote, { t: 'wr', x: x | 0, m: m | 0, why: String(why || '').slice(0, 60) }); };
  WNET.say = (text, secs) => { if (NET.role === 'host') toAll({ t: 'msg', text: String(text).slice(0, 120), big: secs >= 6 ? 1 : 0 }); };
  WNET.restock = a => { if (a.remote) send(a.remote, { t: 'wrs' }); };
  WNET.topRank = () => { let best = ME, br = getProgress().rank; for (const r of NET.peers) if (r.actor && (r.rank | 0) > br) { br = r.rank | 0; best = r.actor; } return best; };
  WNET.leader = () => WNET.topRank()?.name || '';
  WNET.me = () => NET.name; WNET.hostId = () => NET.hostConn?.id || '';
  WNET.req = m => { if (NET.role === 'client') NET.peer?.send({ t: 'cw', ...m }); };
  // broken buildings: the host sends every blast that hurt one; joiners apply them in the same order
  STRUCT.onEvent = e => { if (NET.role === 'host') toAll({ t: 'bd', e }); }; GAME.opsTell = (a, text) => send(a.remote, { t: 'msg', text, big: 1 });
  // effects every computer should see: the guns firing, shells landing
  GAME.opsFx = (k, x, y, z) => { if (NET.role === 'host') toAll({ t: 'ofx', k, x: r2(x), y: r2(y), z: r2(z) }); };
  GAME.opsIncoming = (team, x, z) => { for (const r of NET.peers) { const a = r.actor; if (a?.team === team && Math.hypot(a.p.x - x, a.p.z - z) < 250) send(r, { t: 'msg', text: 'Incoming artillery! Take cover', big: 1 }); } }; GAME.opsAlert = (team, text) => { for (const r of NET.peers) if (r.actor?.team === team) send(r, { t: 'msg', text, big: 1 }); }; }
const refreshLeader = () => { if (GAME.mode === 'ops') refreshCommanders(); else frontLeader(); };
// Operations requests from a joiner (or the host's own screens): what to do, and the answer to show
export function opsAct(a, m) {
  if (GAME.mode === 'camp' && m?.a === 'osprey') return campOsprey(a) || '';
  if (GAME.mode === 'camp' && m?.a === 'sync') { const o = m.o || {}, d = m.d || {}; return (m.m === 'fire' ? campSyncFire(a) : campSyncMark(a, { x: num(o.x, a.p.x), y: num(o.y, a.p.y + 1.6), z: num(o.z, a.p.z) }, (() => { const v = { x: num(d.x), y: num(d.y), z: num(d.z, -1) }, l = Math.hypot(v.x, v.y, v.z) || 1; return { x: v.x / l, y: v.y / l, z: v.z / l }; })())) || ''; }
  if (GAME.mode === 'camp' && m?.a === 'support') return campSupport(a, String(m.k || ''), num(m.x), num(m.z)) || '';
  if (GAME.mode !== 'ops' || GAME.state !== 'play' || !m) return 'No operation running';
  const x = num(m.x), z = num(m.z);
  switch (m.a) {
    case 'use': setUsing(a, !!m.on); return null;
    case 'spawn': return placeSpawn(a, x, z);
    case 'rmspawn': return removeSpawn(a, m.id | 0);
    case 'jeep': return callJeep(a, x, z);
    case 'jet': return callJet(a, m.type === 'a10' || m.type === 'v22' ? m.type : 'f35');
    case 'drop': return callDrop(a, x, z, m.o);
    case 'off': return toggleOfficer(a, m.id | 0);
    case 'redeploy': return redeploy(a, m.i | 0);
    case 'arty': return callArty(a, x, z, m.n | 0);
    case 'mark': return addMark(a, x, z, String(m.k || ''));
    case 'unmark': return removeMark(a, m.id | 0);
    case 'relay': return relayMark(a, m.id | 0);
    case 'approve': return approveReq(a, m.id | 0, m.how === 'drop' ? 'drop' : 'jeep');
    case 'osprey': return GAME.mode === 'camp' ? campOsprey(a) : callOsprey(a);
  }
  return 'Unknown order';
}
export const myNetId = () => NET.role === 'client' ? NET.myId : ME.id;
export const netActor = id => NET.role === 'client' ? (id === NET.myId ? ME : puppets.get(id) || null) : actors.find(a => a.id === id) || null;
export function netOps(m) { NET.peer?.send({ t: 'ops', ...m }); }

// ======================================================================= host
// room: a campaign only friends can join, by its invite code (left off the public match list)
export function startHosting(matchName, name, room = '') {
  NET.name = cleanName(name); NET.matchName = cleanName(matchName) || `${NET.name}'s match`; ME.name = NET.name; NET.room = String(room || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
  if (NET.role === 'host') { updateInfo(); return; }
  if (NET.role === 'client') leave();
  NET.role = 'host'; NET.peers = []; setStatus('Listing your match…');
  NET.hostConn = openHost({
    onPeer: peer => { const rec = { peer, actor: null, name: '', lo: null, sentSeq: 0, lastFire: 0 }; peer.onmsg = m => hostMsg(rec, m); peer.onclose = () => dropPeer(rec, 'left'); setTimeout(() => { if (!rec.actor && !rec.lob && peer.open) peer.close(); }, 10000); },
    onStatus: s => setStatus(s === 'listed' ? 'Your match is listed' : 'Lost the server list, reconnecting…'),
  });
  updateInfo();
}
export function stopHosting(why = 'The host ended the match') {
  if (NET.role !== 'host') return;
  const mig = GAME.mode === 'camp' && WAR.on;
  if (mig) { const snap = warSnapshot(); sendSucc(); for (const r of NET.peers) if (r.actor) send(r, { t: 'wsave', s: snap }); }
  for (const r of NET.peers.splice(0)) { send(r, { t: 'bye', why, mig: mig ? 1 : 0 }); setTimeout(() => r.peer.close(), 200); removeActor(r.actor); }
  refreshLeader();
  NET.hostConn?.close(); NET.hostConn = null; NET.role = null; setStatus('');
}
// after the host starts a new match (play again, or another mode) everyone already connected is brought into it
export function rehost() {
  if (NET.role !== 'host') return;
  for (const r of NET.peers) { r.actor = null; if (!addRemote(r)) { send(r, { t: 'bye', why: 'No room in the new match' }); r.peer.close(); } }
  NET.peers = NET.peers.filter(r => r.actor);
  sendRoster(); updateInfo();
}
function setStatus(s) { NET.status = s; UI.status?.(s); }
function humans() { return 1 + NET.peers.filter(r => r.actor || r.lob).length; }
function updateInfo() {
  if (NET.role !== 'host' || !NET.hostConn) return;
  const L = NET.lobby;
  const mode = L ? L.s.mode : GAME.mode, cap = !L && GAME.mode === 'camp' ? 16 : (L ? L.s.size : GAME.teamSize) * 2;
  // the match list server keeps player counts up to 64: a bigger match puts its real size after the mode, in base 36
  // ('front~5k' is Frontline for 200), which fits the list's 8 letters for a mode
  NET.hostConn.setInfo({ name: NET.matchName, host: NET.name, map: MAPID, mapName: MAP.name, mode: cap > 64 ? `${mode}~${cap.toString(36)}` : mode, n: humans(), max: Math.min(64, cap), v: PROTO, st: L ? 'lobby' : GAME.state === 'end' ? 'end' : 'on', rk: NET.room || undefined });
}
function cleanLoadout(lo) {
  const L = defaultLoadout('rifleman');
  for (const [slot, att, allowed] of KIT_SLOTS) {
    const id = allowed.includes(lo?.[slot]) ? lo[slot] : L[slot] || 'none';
    L[slot] = id;
    L[att] = id === 'none' ? {} : build(id, Object.fromEntries(['optic', 'muzzle', 'under', 'mag']
      .filter(k => typeof lo?.[att]?.[k] === 'string').map(k => [k, lo[att][k]]))).att;
  }
  return L;
}
function removeActor(a) {
  if (!a) return; const i = actors.indexOf(a); if (i < 0) return;
  a.body.root.parent?.remove(a.body.root); actors.splice(i, 1);
}
// a joining player takes the place of an AI soldier on the side with fewer people
function addRemote(rec, want) {
  if (GAME.mode === 'camp' && GAME.war?.on) return addCamper(rec);
  if (GAME.mode !== 'tdm' && GAME.mode !== 'front' && GAME.mode !== 'ops') return false;
  const count = t => (ME.team === t ? 1 : 0) + NET.peers.filter(r => r.actor && r.actor.team === t).length;
  const order = want === 'A' || want === 'B' ? [want, want === 'A' ? 'B' : 'A'] : count('A') <= count('B') ? ['A', 'B'] : ['B', 'A'];
  let team = null, swap = null;
  for (const t of order) { const ai = actors.filter(a => a.ai && a.team === t && !a.opsOfficer && !a.opsDriver); if (ai.length) { team = t; swap = ai.find(a => !a.alive) || ai[ai.length - 1]; break; } }
  if (!swap) return false;
  let a;
  try { a = makeActor({ team, name: rec.name, role: 'rifleman', loadout: rec.lo }); } catch { a = makeActor({ team, name: rec.name, role: 'rifleman' }); }
  a.remote = rec; rec.actor = a; rec.sentSeq = 0;
  a.lives = GAME.mode === 'front' ? (Number.isFinite(swap.lives) ? swap.lives : team === GAME.front.attTeam ? ATT_LIVES : DEF_LIVES) : GAME.mode === 'ops' ? swap.lives : Infinity;
  removeActor(swap);
  refreshLeader();
  const F = GAME.front;
  const BDL = eventLog();
  send(rec, { t: 'welcome', id: a.id, map: MAPID, mode: GAME.mode, state: GAME.state, team, att: GAME.mode === 'ops' ? GAME.ops?.att : F?.attTeam, arena: GAME.arena, limit: GAME.limit, time: GAME.time, teamSize: GAME.teamSize, roster: roster(), de: SOPT.on ? 1 : 0, bd: BDL.slice(0, 1500) });
  for (let k = 1500; k < BDL.length; k += 1500) send(rec, { t: 'bdl', e: BDL.slice(k, k + 1500) }); // broken buildings so far, in parts
  if (GAME.state === 'play' && (swap.alive || a.lives > 0)) spawnRemote(a, 0, true);
  return true;
}
// a friend joining your campaign: on your side, next to you, with the war as it stands
function addCamper(rec) {
  if (NET.peers.filter(r => r.actor).length >= 15) return false;
  let a; try { a = makeActor({ team: 'A', name: rec.name, role: 'rifleman', loadout: rec.lo }); } catch { a = makeActor({ team: 'A', name: rec.name, role: 'rifleman' }); }
  a.remote = rec; rec.actor = a; rec.sentSeq = 0; a.lives = Infinity; rec.warT = 0; rec.warN = 0;
  const BDL = eventLog();
  send(rec, { t: 'welcome', id: a.id, map: MAPID, mode: 'camp', state: GAME.state, team: 'A', roster: roster(), de: SOPT.on ? 1 : 0, bd: BDL.slice(0, 1500) });
  for (let k = 1500; k < BDL.length; k += 1500) send(rec, { t: 'bdl', e: BDL.slice(k, k + 1500) });
  send(rec, { t: 'w', ...warFor(a, true) }); send(rec, { t: 'wsave', s: warSnapshot() });
  spawnRemote(a, 0, true);
  return true;
}
function roster() { return actors.map(a => ({ id: a.id, team: a.team, name: a.name, role: a.role, lo: a.loadout })); }
function sendRoster() { toAll({ t: 'roster', r: roster() }); }
function dropPeer(rec, why) {
  const i = NET.peers.indexOf(rec); if (i < 0) return;
  NET.peers.splice(i, 1);
  if (NET.lobby) { lobbySend(); updateInfo(); return; }
  if (rec.actor) { GAME.feed.unshift({ info: `${rec.name} ${why === 'left' ? 'left the match' : why}`, t: 5 }); removeActor(rec.actor); rec.actor = null; refreshLeader(); sendRoster(); }
  updateInfo();
}
function hostMsg(rec, m) {
  if (!m || typeof m.t !== 'string') return;
  if (NET.lobby && m.t !== 'hello') return lobbyMsg(rec, m);
  if (m.t === 'hello') {
    if (rec.actor) return;
    if (m.v !== PROTO) { send(rec, { t: 'bye', why: 'Your game is a different version from the host\'s. Reload the page.' }); return setTimeout(() => rec.peer.close(), 300); }
    // everyone in a match runs the same build. A joiner on an older one updates and comes back by itself;
    // a joiner on a newer one waits for the host, who switches at the next break (now, if this is the lobby)
    const verdict = joinVerdict(BUILD, m.b == null ? null : String(m.b));
    if (verdict) {
      const old = verdict === 'old';
      if (!old) UI.newerJoiner?.();
      send(rec, old ? { t: 'bye', upd: 'old', why: 'Your game is an older version than the host\'s. Updating…' }
        : { t: 'bye', upd: 'host-old', why: NET.lobby ? 'The host is updating to the new version. Joining again in a moment…' : 'This match is still on the previous version of Copper Crater. It switches when the match ends.' });
      return setTimeout(() => rec.peer.close(), 300);
    }
    if (m.map !== MAPID && !NET.lobby) { send(rec, { t: 'bye', why: 'The host changed map' }); return setTimeout(() => rec.peer.close(), 300); }
    rec.name = cleanName(m.name); rec.lo = cleanLoadout(m.lo); rec.perf = num(m.pf, 1); rec.joinedAt = performance.now();
    if (m.at && Number.isFinite(+m.at.x) && Number.isFinite(+m.at.z)) rec.at = { x: +m.at.x, z: +m.at.z };
    if (actors.some(a => a.name === rec.name) || NET.peers.some(r => r.name === rec.name) || rec.name === NET.name) rec.name = (rec.name + ' ' + ((Math.random() * 90 + 10) | 0)).slice(0, 18);
    NET.peers.push(rec);
    if (NET.lobby) {
      // the match hasn't started: wait in the lobby
      if (NET.peers.filter(r => r.lob).length + 1 >= NET.lobby.s.size * 2) { NET.peers.pop(); send(rec, { t: 'bye', why: 'The lobby is full' }); return setTimeout(() => rec.peer.close(), 300); }
      rec.lob = { team: 'auto', ready: false, vote: null, id: 'p' + (++lobbyN) }; rec.lobId = rec.lob.id;
      lobbySend(); updateInfo(); return;
    }
    if (!addRemote(rec)) { NET.peers.pop(); send(rec, { t: 'bye', why: GAME.mode === 'tdm' || GAME.mode === 'front' || GAME.mode === 'ops' ? 'The match is full' : 'The host isn\'t in a match' }); return setTimeout(() => rec.peer.close(), 300); }
    GAME.feed.unshift({ info: `${rec.name} joined`, t: 5 });
    sendRoster(); updateInfo();
    return;
  }
  const a = rec.actor; if (!a || actors.indexOf(a) < 0) return;
  switch (m.t) {
    case 'st': { // where the player is: movement belongs to their own game
      const s = m.s; if (!Array.isArray(s) || !a.alive || s[12] !== a.spawnSeq) return;
      const p = a.p;
      if (a.dragBy) { p.yaw = num(s[3], p.yaw); return; } // someone is dragging them: the host says where they are
      p.x = num(s[0], p.x); p.y = num(s[1], p.y); p.z = num(s[2], p.z); p.yaw = num(s[3], p.yaw);
      a.netPitch = p.pitch = Math.max(-1.6, Math.min(1.6, num(s[4]))); p.h = Math.max(0.4, Math.min(1.9, num(s[5], 1.8))); p.eye = Math.max(0.2, Math.min(1.8, num(s[6], 1.62)));
      p.lean = Math.max(-1, Math.min(1, num(s[7]))); p.vx = num(s[8]); p.vz = num(s[9]);
      const f = s[10] | 0; p.sprinting = !!(f & 1); p.onGround = !!(f & 2); if (a.downed <= 0) p.stance = STANCES[(f >> 3) & 3] || 'stand';
      const c = s[11] | 0; if (c >= 0 && c < a.weps.length) a.cur = c;
      setAboard(a, s, 13);
      return;
    }
    case 'fire': {
      if (!a.alive || a.downed > 0) return;
      const w = m.s === 9 ? (a.veh?.seat === 1 ? a.veh.v.mg.w : null) : m.s === 8 ? (a.p.ob?.gun ? a.p.ob.j.rgW : null) : a.weps[m.s | 0], o = V(m.o), d = unit(m.d); if (!w || w.launcher || !d) return;
      if (o.distanceTo(new THREE.Vector3(a.p.x, a.p.y + 1.2, a.p.z)) > 4) return;
      if (m.s !== 9 && m.s !== 8) a.cur = m.s | 0; a.fireT = 0.7; NET.stats.fire++;
      fireBullet(a, o, d, w, { tracer: !!m.tr });
      const L = aiCfg.listener; if (L) { const ld = Math.hypot(L.x - o.x, L.z - o.z); sfx('shot', { cal: w.def.cal, wid: w.id, loud: w.loud, dist: Math.max(1, ld), delay: ld / 343, at: o, pistol: !!w.def.pistol }); }
      return;
    }
    case 'throw': {
      if (!a.alive || a.downed > 0) return;
      const o = V(m.o), d = unit(m.d); if (!d || o.distanceTo(new THREE.Vector3(a.p.x, a.p.y + 1.2, a.p.z)) > 4) return;
      if (m.k === 'rk') { const w = a.weps[m.s | 0]; if (w?.launcher) { fireRocket(a, o, d, w); const L = aiCfg.listener; if (L) { const ld = Math.hypot(L.x - o.x, L.z - o.z); sfx(w.cal.rocket ? 'rocket' : 'gl', { dist: Math.max(1, ld), delay: ld / 343, at: o, vol: Math.min(1, 60 / (30 + ld)) }); } } }
      else if (m.k === 'frag' || m.k === 'smoke') throwNade(a, m.k, o, d, Math.max(0.2, Math.min(1.4, num(m.p, 1))));
      return;
    }
    case 'act': if (['bandage', 'medkit', 'plate'].includes(m.k)) startAction(a, m.k); return;
    case 'rev': { const t = actors.find(x => x.id === m.id); if (t && t.team === a.team && t.alive && t.downed > 0 && a.alive && a.downed <= 0 && Math.hypot(t.p.x - a.p.x, t.p.z - a.p.z) < 2.6) revive(t, a); return; }
    case 'giveup': if (a.alive) kill(a); return;
    case 'stab': { const t = actors.find(x => x.id === m.id); if (t && t.team === a.team && t.alive && t.downed > 0 && a.alive && a.downed <= 0 && Math.hypot(t.p.x - a.p.x, t.p.z - a.p.z) < 2.6) stabilise(t, a); return; }
    case 'drag': { if (!m.id) { releaseDrag(a); return; } const t = actors.find(x => x.id === m.id); if (!startDrag(a, t)) send(rec, { t: 'msg', text: 'Get closer to drag them' }); return; }
    case 'spawn':
      if (!a.alive && (!a.anim || a.deadT > 4)) {
        rec.lo = cleanLoadout(m.lo);
        if (spawnRemote(a, Math.max(0, m.o | 0))) sendRoster();
      }
      return;
    case 'vote': {
      const error = castVote(a, m.id);
      send(rec, { t: 'msg', text: error || 'Vote recorded' }); return;
    }
    case 'rally': { const r = placeRally(a); send(rec, { t: 'msg', text: r || 'Spawn point placed' }); return; }
    case 'ride': { send(rec, { t: 'msg', text: GAME.mode === 'camp' && !a.veh && !a.jet && !a.p.ob ? campJeep(a) || '' : rideCall(a) }); return; }
    case 'jet': { const r = jetMsg(a, m); if (typeof r === 'string') send(rec, { t: 'msg', text: r }); return; }
    case 'js': { if (a.jet && a.jet.pilot === a) applyJetState(a.jet, m.s); return; }
    case 'ops': { const r = opsAct(a, m); if (m.a !== 'use') send(rec, { t: 'msg', text: r || ({ spawn: 'Spawn point set up', rmspawn: 'Spawn point removed', jeep: '4x4 ordered', jet: 'Jet ordered', drop: 'Supply drop ordered', off: 'Done', redeploy: 'Redeploying in 10 s: stay still', arty: 'Fire mission sent', mark: 'Marked', unmark: 'Mark removed', relay: 'Relayed to the commander', approve: 'Sent' }[m.a] || 'Done') }); return; }
    case 'veh': {
      if (m.a === 'cargo' || m.a === 'supply') {
        const v = vehicleById(m.id);
        const result = GAME.state !== 'play' || m.ss !== a.spawnSeq ? { error: 'The 4x4 is not available now' }
          : m.a === 'cargo' ? useCargo(a, v)
            : useCargo(a, v, m.lo ?? null, m.ammo ?? null);
        send(rec, { t: 'cargo', id: m.id, req: m.req, ss: a.spawnSeq, ...result });
        if (result.loadout) sendRoster();
        return;
      }
      if (m.a === 'rearm') { // a joiner standing at an ammo truck: their own reserve counts, the truck pays what it gives
        const v = vehicleById(m.id), r = GAME.state === 'play' && m.ss === a.spawnSeq && Array.isArray(m.r) && m.r.length === a.weps.length ? rearmFrom(v, a, m.r) : null;
        if (r?.cost) send(rec, { t: 'rearm', ss: a.spawnSeq, give: r.give, gear: r.gear });
        return;
      }
      if (!a.alive || a.downed > 0) return;
      if (m.a === 'in') { const v = vehicleById(m.id), i = m.s | 0; if (v && v.alive && i >= 0 && i < 4 && !v.seats[i] && Math.hypot(v.x - a.p.x, v.z - a.p.z) < 6) enterSeat(a, v, i); }
      else if (m.a === 'out') leaveSeat(a);
      else if (m.a === 'seat') { const i = m.s | 0; if (i >= 0 && i < 4) switchSeat(a, i); }
      return;
    }
    case 'vs': { // the rider's computer says where the vehicle is (driver) or where the gun points (gunner)
      const s = a.veh; if (!s || !Array.isArray(m.s)) return;
      const q = m.s.map(x => num(x)), v = s.v;
      if (s.seat === 0) v.net = { x: q[0], y: q[1], z: q[2], yaw: q[3], pitch: q[4], roll: q[5], speed: q[6], steer: q[7] };
      if (s.seat === 1) { v.mg.yaw = q[8]; v.mg.pitch = q[9]; }
      return;
    }
    case 'cw': { // the campaign: a request, or their rank (the highest rank in the game gives the squads orders)
      if (m.a === 'rank') { rec.rank = Math.max(0, Math.min(99, m.r | 0)); return; }
      const r = warRequest(a, m); if (r) send(rec, { t: 'msg', text: r }); return;
    }
    case 'bye': rec.peer.close(); return;
  }
}
function lobbyMsg(rec, m) {
  if (m.t === 'lset' && rec.lob) {
    const L = NET.lobby, o = rec.lob;
    if (['A', 'B', 'auto'].includes(m.team) && L.s.teams === 'choose') o.team = m.team;
    if (typeof m.ready === 'boolean') o.ready = m.ready;
    if (m.vote === null || typeof m.vote === 'string') o.vote = m.vote;
    if (typeof m.mapOk === 'string' || m.mapOk === null) o.mapOk = m.mapOk;
    if (m.lo) rec.lo = cleanLoadout(m.lo);
    lobbySend();
  }
  if (m.t === 'bye') rec.peer.close();
}

// ---- what the host sends: positions 15 times a second, events as they happen
const sentFeed = new WeakSet();
let succT = 0, handedAt = 0, shotQ = [], snapT = 0, boardT = 0, infoT = 0, opsT = 0, snapN = 0;
// Big matches (over 40 soldiers): each joiner gets the soldiers near them in every update, and the far-off ones less
// often: within 120 m 15 times a second, to 300 m every 2nd update, to 600 m every 4th, beyond that every 8th (their
// game carries them on at their speed in between). Anyone who just died, went down, got up or changed stance goes in
// the next three updates whatever the distance. At 100 a side sending everyone every time would be about 15 KB,
// 15 times a second, to every joiner: too much for the host's upload once a few people join.
function nearFirst(me, all, A) {
  const out = [], x = me.p.x, z = me.p.z;
  for (let i = 0; i < all.length; i++) {
    const a = all[i]; if (a === me) continue; // their own soldier: they don't use it
    const d = Math.hypot(a.p.x - x, a.p.z - z), every = d < 120 ? 1 : d < 300 ? 2 : d < 600 ? 4 : 8;
    if (every === 1 || snapN - (a.netFN || 0) < 3 || (snapN + a.id) % every === 0) out.push(A[i]);
  }
  return out;
}
function packActor(a) {
  const p = a.p;
  return [a.id, r2(p.x), r2(p.y), r2(p.z), r3(p.yaw), r3(pitchOf(a)), r2(p.h), r2(p.eye || 1.6), r2(p.lean || 0), r2(p.vx || 0), r2(p.vz || 0),
    (a.alive ? 1 : 0) | (a.downed > 0 ? 2 : 0) | (p.sprinting ? 4 : 0) | (Math.max(0, STANCES.indexOf(p.stance)) << 3), a.cur | 0, ...(p.ob || p.para ? aboardOf(p) : [])]; // aboard/parachute part only when there is one
}
// someone aboard an Osprey: which one, where in its cabin (local metres), and whether they're falling or under a canopy
const aboardOf = p => p.ob ? [p.ob.j.id, r2(p.ob.x), r2(p.ob.y), r2(p.ob.z), p.para | 0, p.ob.gun ? -2 : p.ob.sat ? p.ob.seat ?? -1 : -1] : [0, 0, 0, 0, p.para | 0, -1]; // -2: on the ramp gun
function setAboard(a, s, i) {
  const id = s[i] | 0, p = a.p; p.para = (s[i + 4] | 0) === 2 ? 2 : (s[i + 4] | 0) === 1 ? 1 : 0;
  if (!id) { p.ob = null; return; }
  const j = jets.find(q => q.id === id && q.spec.tilt && q.alive); if (!j) { p.ob = null; return; }
  const sv = s[i + 5] | 0, seat = sv >= 0 ? sv : null;
  if (!p.ob || p.ob.j !== j) p.ob = { j, x: 0, y: 0, z: 0, vx: 0, vz: 0, vy: 0, seat, yawJ: j.yawA };
  p.ob.x = num(s[i + 1]); p.ob.y = num(s[i + 2]); p.ob.z = num(s[i + 3]); p.ob.seat = seat; p.ob.sat = seat !== null; p.ob.gun = sv === -2; obWorld(a);
}
function gameState() {
  const F = GAME.front;
  return { st: GAME.state, sc: [GAME.score.A, GAME.score.B], tm: Math.round(GAME.time), w: GAME.winner || null,
    f: F ? { a: F.active, p: F.points.map(q => [Math.round(q.held * 10) / 10, q.status, q.att, q.def]), r: F.rallies.map(r => [r2(r.x), r2(r.z), r.n]), L: F.leader?.id || 0, cd: Math.round(F.rallyCd) } : null };
}
function vitals(a) {
  return { hp: Math.round(a.hp * 10) / 10, ar: Math.round(a.armor), bl: r2(a.bleed), al: a.alive ? 1 : 0, dn: r2(a.downed), hm: Math.round(a.helmet * 100) / 100, pt: BODY_PARTS.map(k => Math.round((a.parts?.[k] || 0) * 100)), pz: PLATE_AREAS.reduce((m, k, i) => m | ((a.plates?.[k] ?? 1) <= 0 ? 1 << i : 0), 0), hz: HELM_AREAS.reduce((m, k, i) => m | ((a.helm?.[k] ?? 1) <= 0 ? 1 << i : 0), 0), lh: a.legHurt ? 1 : 0, ah: a.armHurt ? 1 : 0,
    li: Number.isFinite(a.lives) ? a.lives : -1, sb: a.stab ? 1 : 0, eq: a.eq, sp: r2(a.supp), ss: a.spawnSeq || 0 };
}
function ballot(a) {
  const E = GAME.state === 'play' && GAME.front?.election;
  if (!E || !E.candidates.includes(a)) return null;
  return { c: E.candidates.map(p => [p.id, p.name]), voted: E.votes.has(a) };
}
function hostTick(dt) {
  if (!NET.peers.length) { shotQ = []; if ((infoT -= dt) <= 0) { infoT = 5; updateInfo(); } return; }
  // new kill-feed lines and big announcements
  for (const f of GAME.feed) if (!sentFeed.has(f)) { sentFeed.add(f); const { t, ...e } = f; for (const r of NET.peers) if (r.actor && (!f.team || r.actor.team === f.team)) send(r, { t: 'feed', e: { ...e, t } }); }
  // Operations: each side's own picture of the operation, four times a second
  if (GAME.mode === 'ops' && (opsT -= dt) <= 0) { opsT = 0.25; for (const r of NET.peers) if (r.actor) send(r, { t: 'ops', v: opsView(r.actor.team, r.actor) }); }
  if (GAME.msg && /captured/.test(GAME.msg)) toAll({ t: 'msg', text: GAME.msg, big: 1 });
  // spawns the host decided (joining, the squad-leader vote, a requested respawn)
  for (const r of NET.peers) { const a = r.actor; if (a && a.alive && a.spawnSeq !== r.sentSeq) { r.sentSeq = a.spawnSeq; send(r, { t: 'sp', x: r2(a.p.x), z: r2(a.p.z), yaw: r3(a.p.yaw), ss: a.spawnSeq, li: Number.isFinite(a.lives) ? a.lives : -1, lo: a.loadout }); } }
  for (const r of NET.peers) if (r.actor?.dragBy && (r.dragT = (r.dragT || 0) - dt) <= 0) { r.dragT = 0.08; send(r, { t: 'dp', x: r2(r.actor.p.x), z: r2(r.actor.p.z) }, false); }
  if ((snapT -= dt) <= 0) {
    const all = actors.filter(a => a.anim || a.alive), A = all.map(packActor), g = gameState();
    snapT = all.length > 120 ? 1 / 10 : 1 / 15; snapN++; // over 60 a side: 10 updates a second, to spare the host's upload
    for (let i = 0; i < all.length; i++) { const a = all[i], f = A[i][11]; if (a.netF !== f) { a.netF = f; a.netFN = snapN; } } // died, went down, got up, changed stance
    const VV = vehicles.map(packVehicle);
    const J = packJets(), JS = packShots();
    for (const r of NET.peers) if (r.actor) send(r, { t: 's', A: all.length > 40 ? nearFirst(r.actor, all, A) : A, g, V: VV, J, JS, me: vitals(r.actor), vote: ballot(r.actor), S: shotQ.filter(s => s[0] !== r.actor.id) }, false);
    shotQ = [];
  }
  if (GAME.mode === 'camp' && WAR.on && (succT -= dt) <= 0) { succT = 10; sendSucc(); handOver(); }
  if (GAME.mode === 'camp' && WAR.on) for (const r of NET.peers) {
    if (!r.actor || (r.warT -= dt) > 0) continue;
    r.warT = 0.5; r.warN++;
    send(r, { t: 'w', ...warFor(r.actor, r.warN % 6 === 0) });
    if (r.warN % 40 === 0) send(r, { t: 'wsave', s: warSnapshot() }); // (every 20 s: the copy they keep)
  }
  if ((boardT -= dt) <= 0) { boardT = 1; toAll({ t: 'b', r: actors.map(a => [a.id, a.kills, a.deaths, a.score, Number.isFinite(a.lives) ? a.lives : -1]) }); }
  if ((infoT -= dt) <= 0) { infoT = 5; updateInfo(); }
}

// ---- the campaign moves between computers: who's next (the fastest computer first), and handing it on
// how fast this computer runs the game: cores and memory, and the frame time it's managing now (higher is better)
let frameMs = 16;
export function perfScore() { const n = globalThis.navigator || {}; return Math.round(((n.hardwareConcurrency || 4) * Math.min(16, n.deviceMemory || 8)) / Math.max(8, frameMs) * 100) / 100; }
function sendSucc() {
  const list = NET.peers.filter(r => r.actor).sort((a, b) => (b.perf || 0) - (a.perf || 0)).map(r => r.name);
  toAll({ t: 'succ', n: list, h: NET.name });
}
function handOver() {
  const best = NET.peers.filter(r => r.actor && performance.now() - (r.joinedAt || 0) > 30000).sort((a, b) => (b.perf || 0) - (a.perf || 0))[0];
  if (!best || (best.perf || 0) < perfScore() * 1.6 || (handedAt && performance.now() - handedAt < 600000) || performance.now() < 60000) return;
  handedAt = performance.now();
  // everyone gets the war as it stands; the faster computer starts hosting it and the rest (this one too) join it
  const snap = warSnapshot();
  for (const r of NET.peers) if (r.actor) { send(r, { t: 'wsave', s: snap }); send(r, { t: 'hand', to: best.name }); }
  keepSnapshot(snap);
  const at = { x: ME.p.x, z: ME.p.z }, next = best.name;
  setTimeout(() => { stopHostingQuiet(); UI.follow?.(next, at); }, 600);
}
function stopHostingQuiet() {
  for (const r of NET.peers.splice(0)) { send(r, { t: 'bye', why: 'Moving the war', mig: 1 }); setTimeout(() => r.peer.close(), 200); removeActor(r.actor); }
  NET.hostConn?.close(); NET.hostConn = null; NET.role = null; setStatus('');
}
// a joined player who lost the host (it left, or handed over): the next in line hosts, the rest find them
function migrate() {
  const was = NET.hostName, next = (NET.succ || []).find(n => n && n !== was) || null;
  const at = ME.alive ? { x: ME.p.x, z: ME.p.z } : null;
  const p = NET.peer; NET.peer = null; NET.role = null; NETF.client = false; NETB.req = null;
  setTimeout(() => p?.close(), 100);
  for (const a of puppets.values()) removeActor(a); puppets.clear();
  WAR.on = false; // (the copy of the war here waits for the new host)
  if (!next) { UI.left?.('The host left the campaign'); return; }
  if (next === NET.name) UI.takeOver?.(at); else UI.follow?.(next, at);
}

// ======================================================================= joiner
const puppets = new Map();
let rankT = 0, helloWait = null, sendT = 0, lastAction = null, lastReq = 0, snapG = null;
export async function joinMatch(hostId, name, loadout) {
  if (NET.role === 'host') stopHosting();
  if (NET.role === 'client') leave();
  NET.name = cleanName(name); setStatus('Connecting to the host…');
  let peer;
  try { peer = await joinHost(hostId); }
  catch (e) { setStatus(''); throw new Error(e.message === 'gone' ? 'That match has closed' : e.message === 'timeout' ? 'Couldn\'t reach the host. Their network, or yours, may block direct connections.' : 'Couldn\'t connect'); }
  NET.peer = peer; NET.role = 'client'; NET.hostId = hostId; NETF.client = true;
  peer.onmsg = clientMsg;
  peer.onclose = () => { if (NET.role !== 'client') return; if (GAME.mode === 'camp' && !helloWait) migrate(); else leave('Lost the connection to the host'); };
  return new Promise((resolve, reject) => {
    helloWait = { resolve, reject, t: setTimeout(() => { helloWait = null; leave(); reject(new Error('The host didn\'t answer')); }, 10000) };
    peer.send({ t: 'hello', v: PROTO, b: BUILD, map: MAPID, name: NET.name, lo: loadout, at: NET.keepAt || undefined, pf: perfScore() }); NET.keepAt = null;
  });
}
export function leave(why) {
  if (NET.role !== 'client') return;
  try { NET.peer?.send({ t: 'bye' }); } catch {}
  const p = NET.peer; NET.peer = null; NET.role = null; NETF.client = false; NETB.req = null;
  setTimeout(() => p?.close(), 100);
  for (const a of puppets.values()) removeActor(a); puppets.clear();
  if (GAME.front) for (const r of GAME.front.rallies) removeMesh(r.mesh);
  clearClientOps(); GAME.opsView = null;
  ME.name = 'You';
  startRange(); setStatus('');
  if (why) UI.left?.(why);
}
function makePuppet(e) {
  let a;
  try { a = makeActor({ team: e.team, name: cleanName(e.name), role: e.role || 'rifleman', loadout: e.lo || undefined }); }
  catch { a = makeActor({ team: e.team, name: cleanName(e.name), role: e.role || 'rifleman', loadout: defaultLoadout(e.role, e.team) }); }
  a.netId = e.id; a.buf = []; a.alive = false; a.lives = Infinity;
  puppets.set(e.id, a); return a;
}
function syncRoster(list) {
  const seen = new Set();
  for (const e of list) {
    if (e.id === NET.myId) continue;
    seen.add(e.id);
    const a = puppets.get(e.id);
    if (!a) makePuppet(e);
    else if (e.lo && JSON.stringify(a.loadout) !== JSON.stringify(e.lo)) setLoadout(a, e.lo);
  }
  for (const [id, a] of puppets) if (!seen.has(id)) { removeActor(a); puppets.delete(id); }
}
function clientMsg(m) {
  if (!m || typeof m.t !== 'string') return;
  switch (m.t) {
    case 'welcome': {
      if (m.map !== MAPID) { leave('The host is on another map'); return; }
      for (const a of puppets.values()) removeActor(a); puppets.clear();
      if (GAME.front) for (const r of GAME.front.rallies) removeMesh(r.mesh);
      NETB.req = m.mode === 'camp' ? WNET.req : null;
      startNetClient(m); SOPT.on = m.de !== 0; applyLog(m.bd); NET.myId = m.id; NET.ss = 0; ME.name = NET.name; ME.alive = false; ME.anim = null;
      syncRoster(m.roster || []);
      setStatus('In a match');
      UI.joined?.(m);
      if (helloWait) { clearTimeout(helloWait.t); helloWait.resolve(m); helloWait = null; }
      return;
    }
    case 'bye': { const w = m.why || 'The host closed the match'; if (helloWait) { clearTimeout(helloWait.t); const e = new Error(w); e.upd = m.upd === 'old' || m.upd === 'host-old' ? m.upd : null; helloWait.reject(e); helloWait = null; leave(); } else if (m.mig && GAME.mode === 'camp') migrate(); else leave(w); return; }
    case 'upd': UI.hostUpdating?.(String(m.b || '')); return; // the host is switching to a new build: follow it
    case 'roster': syncRoster(m.r || []); return;
    case 'wear': { // what the match did to each soldier (host's tally): parts' damage, lost limbs, deaths
      for (const r of Array.isArray(m.w) ? m.w.slice(0, 500) : []) {
        const a = r?.[0] === NET.myId ? ME : puppets.get(r?.[0]); if (!a) continue;
        const d = {}, lost = {};
        for (const k of ['head', 'chest', 'belly', 'armL', 'armR', 'legL', 'legR']) { const v = num(r[1]?.[k]); if (v > 0) d[k] = Math.min(60, v); }
        for (const k of ['head', 'legL', 'legR', 'shinL', 'shinR', 'armL', 'armR']) if (r[2]?.[k]) lost[k] = 1;
        a.wear = { d, lost, deaths: Math.max(0, Math.min(999, num(r[3]) | 0)) };
      }
      UI.wear?.(); return;
    }
    case 'lobby': {
      NET.lobbyView = m; NET.hostName = m.m?.find?.(x => x.host)?.name || NET.hostName;
      if (helloWait) { clearTimeout(helloWait.t); helloWait.resolve(m); helloWait = null; }
      UI.lobby?.(m); return;
    }
    case 'remap': UI.remap?.(String(m.map || ''), String(m.host || '')); return;
    case 'w': applyWar(m); return;
    case 'wr': { if (m.x > 0) addXP(Math.min(5000, m.x | 0), String(m.why || '')); if (m.m > 0) earn(Math.min(5000, m.m | 0), m.why ? String(m.why) : null); return; }
    case 'wrs': { if (ME.alive && ME.ammo) { ME.ammo.forEach((q, i) => { const w = ME.weps[i]; if (w) q.reserve = Math.max(q.reserve, Math.min(w.reserve, q.reserve + w.mag)); }); UI.msg?.('Restocked at the ammo crate', 1.6); } return; }
    case 'wsave': keepSnapshot(m.s); return;
    case 'succ': NET.succ = Array.isArray(m.n) ? m.n.map(String).slice(0, 16) : []; NET.hostName = String(m.h || NET.hostName || ''); return;
    case 'hand': NET.succ = [String(m.to || '')]; UI.msg?.(`${m.to} has a faster computer: the war moves to their game in a moment`, 4); return;
    case 'bd': applyEvent(m.e, false); return;
    case 'bdl': applyLog(m.e); return;
    case 's': return snapshot(m);
    case 'sp': { // the host put us in the world
      NET.ss = m.ss; respawnAt(num(m.x), num(m.z), num(m.yaw), m.lo); ME.lives = m.li === -1 ? Infinity : m.li;
      GAME.deathInfo = null; UI.spawned?.(); return;
    }
    case 'cargo': {
      if (m.ss === NET.ss && m.loadout && ME.alive) {
        setLoadout(ME, m.loadout); ME.cur = m.cur; ME.ammo = m.ammo; ME.eq = m.eq;
        UI.rearmed?.();
      }
      UI.cargo?.(m); return;
    }
    case 'rearm': if (m.ss === NET.ss && ME.alive && Array.isArray(m.give)) UI.resupplied?.({ give: m.give.map(n => Math.max(0, num(n) | 0)), gear: m.gear }); return;
    case 'died': NET.stats.died++; GAME.deathInfo = { by: m.by, team: m.team, w: m.w, d: num(m.d), head: !!m.head }; GAME.respawnT = 5; ME.alive = false; ME.deadT = 0; ME.downed = 0; return;
    case 'hurt': { const dir = m.dx != null ? { x: num(m.dx), y: 0, z: num(m.dz) } : null; hooks.onHurtPlayer?.(ME, { zone: m.z, helmetHit: !!m.hm, explosive: !!m.ex, dir }, num(m.dmg)); if (dir) ME.hitDir = { x: -dir.x, z: -dir.z, t: 1.2 }; return; }
    case 'gore': { const a = puppets.get(m.id); if (a && Array.isArray(m.p)) { const pend = () => { for (const pt of m.p) if ((/^(leg|shin|arm)[LR]$/.test(pt) || pt === 'head')) sever(a, pt, { x: num(m.d?.[0]), y: 0.3, z: num(m.d?.[1]) }); }; setTimeout(pend, 150); } return; }
    case 'hit': NET.stats.hit++; origOnHit?.(ME, null, m.z, !!m.k); return;
    case 'msg': UI.msg?.(String(m.text || '').slice(0, 120), m.big ? 4 : 1.8); return;
    case 'feed': if (m.e) { GAME.feed.unshift({ ...m.e, t: num(m.e.t, 5) }); if (GAME.feed.length > 6) GAME.feed.pop(); } return;
    case 'th': {
      const a = puppets.get(m.i); if (!a) return;
      const o = V(m.o), d = unit(m.d); if (!d) return;
      if (m.k === 'rk') { const w = a.weps[m.s | 0]; if (w?.launcher) { fireRocket(a, o, d, w); farSound(w.cal.rocket ? 'rocket' : 'gl', o, {}); } }
      else throwNade(a, m.k === 'smoke' ? 'smoke' : 'frag', o, d, num(m.p, 1));
      return;
    }
    case 'ofx': { const x = num(m.x), y = num(m.y), z = num(m.z), big = { shell: 2.6, bomb: 5.5, jet: 4, missile: 1.6 }[m.k] || 0.5; if (m.k === 'bomb') bombFx(x, y, z); else explosionFx(x, y, z, big); const L = aiCfg.listener; const d = L ? Math.hypot(L.x - x, L.z - z) : 100; sfx('boom', { x, y, z, big: m.k === 'bomb' ? 7 : Math.min(5, big * 0.92), dist: d, delay: d / 343 }); return; }
    case 'dp': if (ME.alive && ME.downed > 0) { ME.p.x = num(m.x, ME.p.x); ME.p.z = num(m.z, ME.p.z); ME.draggedT = performance.now(); } return;
    case 'ops': GAME.opsView = m.v || null; syncClientWorld(GAME.opsView); if (m.v?.att) setFieldTeams(m.v.att, m.v.att === 'A' ? 'B' : 'A'); return;
    case 'b': for (const [id, k, d, s, li] of m.r || []) { const a = id === NET.myId ? ME : puppets.get(id); if (a) { a.kills = k; a.deaths = d; a.score = s; a.lives = li === -1 ? Infinity : li; } } return;
  }
}
function farSound(kind, o, extra) {
  const L = aiCfg.listener; if (!L) return;
  const ld = Math.hypot(L.x - o.x, L.z - o.z);
  sfx(kind, { dist: Math.max(1, ld), delay: ld / 343, at: { x: o.x, y: o.y, z: o.z }, ...extra, ...(kind === 'shot' ? {} : { vol: Math.min(1, 60 / (30 + ld)) }) });
}
function snapshot(m) {
  const now = performance.now();
  for (const s of m.A || []) { if (s[0] === NET.myId) continue; const a = puppets.get(s[0]); if (!a) continue; a.buf.push({ t: now, s }); if (a.buf.length > 12) a.buf.shift(); }
  // other people's shots: fly them here too, for tracers, impacts and cracks
  for (const s of m.S || []) {
    const a = puppets.get(s[0]); if (!a) continue;
    const w = s[7] === 9 ? a.veh?.v.mg.w : s[7] === 8 ? a.p.ob?.j?.rgW : s[7] >= 12 ? gunWeapon30 : s[7] >= 10 ? gunWeapon : a.weps[s[7] | 0]; if (!w || w.launcher) continue;
    if (s[7] >= 10) { const o = V([s[1], s[2], s[3]]), d = unit([s[4], s[5], s[6]]); if (d) fireBullet(a, o, d, w, { tracer: !!s[8], he: s[7] === 11 || s[7] === 13 }); continue; }
    const o = V([s[1], s[2], s[3]]), d = unit([s[4], s[5], s[6]]); if (!d) continue;
    fireBullet(a, o, d, w, { tracer: !!s[8] }); a.fireT = 0.7;
    if (w.flash > 0.2) { const z = o.clone().addScaledVector(d, 0.4); puff(z.x, z.y, z.z, 0xffc070, 0.35 * w.flash, 0.06, 0, 0, 0, true, 0.5); }
    farSound('shot', o, { cal: w.def.cal, wid: w.id, loud: w.loud, pistol: !!w.def.pistol });
  }
  if (m.g) applyGame(m.g);
  UI.vote?.(m.vote);
  if (m.V) applyVehicles(m.V);
  if (m.J) applyJets(m.J, m.JS, ME, id => id === NET.myId ? ME : puppets.get(id) || null);
  if (m.me) applyMe(m.me);
}
function applyVehicles(list) {
  const seen = new Set();
  for (const e of list) {
    if (!Array.isArray(e) || e.length < 17) continue;
    const [id, team, x, y, z, yaw, pitch, roll, speed, steer, hp] = e.slice(0, 11).map((q, i) => i === 1 ? q : num(q)), occ = e.slice(11, 15), my = num(e[15]), mp = num(e[16]);
    seen.add(id);
    let v = vehicleById(id);
    if (!v) { v = spawnVehicle(team === 'B' ? 'B' : 'A', x, z, yaw, e[17] === 1 ? 'truck' : 'ranger'); forceId(v, id); Object.assign(v, { y, pitch, roll }); }
    if (v.spec?.supply) v.stock = Math.max(0, num(e[18]));
    if (!v.alive) continue;
    if (v.seats[0] !== ME) v.net = { x, y, z, yaw, pitch, roll, speed, steer };
    if (v.seats[1] !== ME) { v.mg.yaw = my; v.mg.pitch = mp; }
    v.hp = hp;
    if (hp <= 0) { destroy(v); continue; }
    // our own seat first, so changing seats doesn't throw us out
    const mine = NET.myId ? occ.indexOf(NET.myId) : -1;
    if (mine >= 0) {
      const there = v.seats[mine]; if (there && there !== ME) leaveSeat(there, true);
      if (ME.veh?.v !== v) { if (ME.alive && enterSeat(ME, v, mine)) UI.entered?.(v, mine); }
      else if (ME.veh.seat !== mine) switchSeat(ME, mine);
    } else if (ME.veh?.v === v) { leaveSeat(ME); UI.exited?.(); }
    occ.forEach((aid, i) => {
      const cur = v.seats[i]; if (cur === ME) return;
      const want = aid && aid !== NET.myId ? puppets.get(aid) || null : null;
      if (cur === want) return;
      if (cur) leaveSeat(cur, true);
      if (want && want.alive) { if (want.veh) leaveSeat(want, true); enterSeat(want, v, i); }
    });
  }
  for (const v of [...vehicles]) if (!seen.has(v.id) && v.alive) removeVehicle(v);
}
export function netVeh(m) { NET.peer?.send({ t: 'veh', ...m }); }
export function netVote(id) { NET.peer?.send({ t: 'vote', id }); }
function applyGame(g) {
  snapG = g;
  const was = GAME.state;
  GAME.state = g.st; GAME.score.A = g.sc[0]; GAME.score.B = g.sc[1]; GAME.time = g.tm; GAME.winner = g.w;
  if (was !== 'end' && g.st === 'end') sfx(g.w === ME.team ? 'win' : g.w ? 'lose' : 'ui');
  const F = GAME.front;
  if (F && g.f) {
    if (g.f.a !== F.active && g.f.a > F.active) sfx(F.attTeam === ME.team ? 'win' : 'lose');
    F.active = g.f.a; F.rallyCd = g.f.cd;
    g.f.p.forEach((q, i) => { const P = F.points[i]; if (!P) return; [P.held, P.status, P.att, P.def] = q; setPointState(i, i < F.active ? (F.attTeam === 'A' ? 'captured' : 'defended') : i === F.active ? 'active' : 'locked', P.held / HOLD, GAME.clock); });
    // spawn points: keep the markers in step with the host's list
    const want = new Map(g.f.r.map(r => [r[2], r]));
    F.rallies = F.rallies.filter(r => { if (want.has(r.n)) return true; removeMesh(r.mesh); return false; });
    for (const [n, r] of want) if (!F.rallies.some(x => x.n === n)) F.rallies.push({ x: r[0], z: r[1], n, mesh: makeRallyMesh(r[0], r[1]), t: GAME.clock });
    F.rallies.sort((a, b) => a.n - b.n);
    if (F.leader) F.leader.leader = false;
    F.leader = g.f.L === NET.myId ? ME : puppets.get(g.f.L) || null;
    if (F.leader) F.leader.leader = true;
  }
}
function applyMe(v) {
  const wasDown = ME.downed > 0;
  ME.hp = v.hp; ME.armor = v.ar; ME.bleed = v.bl; ME.helmet = v.hm; ME.helm = Object.fromEntries(HELM_AREAS.map((k, i) => [k, (v.hz | 0) & (1 << i) ? 0 : 1])); if (Array.isArray(v.pt)) { ME.parts ||= {}; ME.partHit ||= {}; BODY_PARTS.forEach((k, i) => { const n = (+v.pt[i] || 0) / 100; if (n > (ME.parts[k] || 0) + 0.01) ME.partHit[k] = 1; ME.parts[k] = n; }); }
  ME.plates = Object.fromEntries(PLATE_AREAS.map((k, i) => [k, (v.pz | 0) & (1 << i) ? 0 : 1])); ME.legHurt = v.lh; ME.armHurt = v.ah; ME.supp = Math.max(ME.supp, v.sp);
  ME.lives = v.li === -1 ? Infinity : v.li; ME.stab = !!v.sb;
  if (v.eq && typeof v.eq === 'object') for (const k of ['frag', 'smoke', 'bandage', 'medkit', 'plate']) if (typeof v.eq[k] === 'number') ME.eq[k] = v.eq[k];
  if (!v.al && ME.alive && v.ss === NET.ss) { ME.alive = false; ME.deadT = 0; ME.downed = 0; if (GAME.respawnT <= 0) GAME.respawnT = 5; }
  if (ME.alive && v.ss === NET.ss) {
    ME.downed = v.dn;
    if (!wasDown && v.dn > 0) { ME.p.stance = 'prone'; ME.p.slide = null; ME.p.vault = null; ME.action = null; }
    if (wasDown && v.dn <= 0) ME.p.stance = 'crouch';
  }
}
// draw everyone else about 130 ms in the past, between the two updates either side of that moment. Soldiers far away
// get fewer updates in big matches: past their latest one they carry on at the speed it gave, for up to 0.35 s, so
// they keep moving smoothly and stay where the host has them (what a shot is judged against)
const lerpAng = (a, b, t) => { let d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return a + d * t; };
function placePuppets(dt) {
  const rt = performance.now() - 130;
  for (const a of puppets.values()) {
    const B = a.buf; if (!B.length) continue;
    let i = B.length - 1; while (i > 0 && B[i - 1].t > rt) i--;
    const s1 = B[Math.max(0, i - 1)], s2 = B[i];
    const span = s2.t - s1.t, t = span > 0 ? Math.max(0, Math.min(1, (rt - s1.t) / span)) : 1;
    const a1 = s1.s, a2 = s2.s, L = k => a1[k] + (a2[k] - a1[k]) * t;
    const f = (t < 0.5 ? a1 : a2)[11], alive = !!(f & 1);
    const p = a.p;
    if (alive && !a.alive) { spawnActor(a, a2[1], a2[3], a2[4]); }
    if (!alive && a.alive) { a.alive = false; a.deadT = 0; if (a.anim) { a.anim.fall = 0.001; a.anim.fallDir = Math.random() < 0.5 ? 1 : -1; } ragdollNet(a); }
    if (!a.alive) { a.deadT += dt; continue; }
    p.x = L(1); p.y = L(2); p.z = L(3); p.yaw = lerpAng(a1[4], a2[4], t); a.netPitch = L(5); p.h = L(6); p.eye = L(7); p.lean = L(8); p.vx = L(9); p.vz = L(10);
    const ahead = (rt - s2.t) / 1000; if (ahead > 0 && alive) { const k = Math.min(0.35, ahead); p.x += a2[9] * k; p.z += a2[10] * k; }
    p.sprinting = !!(f & 4); p.stance = STANCES[(f >> 3) & 3] || 'stand'; a.downed = f & 2 ? 1 : 0;
    const cur = (t < 0.5 ? a1 : a2)[12] | 0; if (a.weps[cur]) a.cur = cur;
    if (a2.length > 13) setAboard(a, a2, 13); else { p.ob = null; p.para = 0; }
  }
}
function clientTick(dt) {
  GAME.clock += dt;
  if (GAME.mode === 'camp') { clientWarTick(dt); if ((rankT -= dt) <= 0) { rankT = 30; NET.peer.send({ t: 'cw', a: 'rank', r: getProgress().rank }); } }
  for (const f of GAME.feed) f.t -= dt;
  while (GAME.feed.length && GAME.feed[GAME.feed.length - 1].t <= 0) GAME.feed.pop();
  if (!ME.alive) GAME.respawnT -= dt;
  if (ME.hitDir && (ME.hitDir.t -= dt) <= 0) ME.hitDir = null;
  ME.flash = Math.max(0, (ME.flash || 0) - dt); ME.supp = Math.max(0, ME.supp - dt * 0.4);
  // bandages, medkits and plates: the animation plays here, the effect comes from the host
  if (ME.action) { if (ME.action !== lastAction) { lastAction = ME.action; NET.peer.send({ t: 'act', k: ME.action.kind }); } ME.action.t += dt; if (ME.action.t >= ME.action.dur) ME.action = null; }
  placePuppets(dt);
  if ((sendT -= dt) <= 0 && ME.alive) {
    sendT = 1 / 30;
    const p = ME.p;
    if (ME.jet && ME.jet.pilot === ME) NET.peer.send({ t: 'js', s: jetState(ME.jet) }, false);
    if (ME.veh && ME.veh.seat <= 1) { const v = ME.veh.v; NET.peer.send({ t: 'vs', s: [r2(v.x), r2(v.y), r2(v.z), r3(v.yaw), r3(v.pitch), r3(v.roll), r2(v.speed), r3(v.steer), r3(v.mg.yaw), r3(v.mg.pitch)] }, false); }
    NET.peer.send({ t: 'st', s: [r2(p.x), r2(p.y), r2(p.z), r3(p.yaw), r3(p.pitch || 0), r2(p.h), r2(p.eye), r2(p.lean || 0), r2(p.vx), r2(p.vz),
      (p.sprinting ? 1 : 0) | (p.onGround ? 2 : 0) | (Math.max(0, STANCES.indexOf(p.stance)) << 3), ME.cur | 0, NET.ss, ...aboardOf(p)] }, false);
  }
}

// ======================================================================= shared
let origOnHit = null;
function installHooks() {
  origOnHit = bhooks.onHit;
  // joiners only show hit markers the host confirms
  bhooks.onHit = (...args) => { if (NETF.client) return; origOnHit?.(...args); const [s, , zone, killed] = args; if (NET.role === 'host' && s?.remote) send(s.remote, { t: 'hit', z: zone, k: killed ? 1 : 0 }); };
  bhooks.onFire = (s, o, d, w, opts) => {
    if (!s) return;
    if (w.id === 'gau22' || w.id === 'gau8') { // the jets' cannon (and the Osprey's 30 mm pods): the A-10's 30 mm sent as 12/13
      if (NET.role === 'client' && s === ME) NET.peer.send({ t: 'jet', a: 'gun', o: arr(o), d: arr(d), he: opts?.he ? 1 : 0, tr: opts?.tracer ? 1 : 0 }, false);
      else if (NET.role === 'host' && NET.peers.length) shotQ.push([s.id, r3(o.x), r3(o.y), r3(o.z), r3(d.x), r3(d.y), r3(d.z), (w.id === 'gau8' ? 12 : 10) + (opts?.he ? 1 : 0), opts?.tracer ? 1 : 0]);
      return;
    }
    const slot = w === s.veh?.v.mg.w ? 9 : w === s.p?.ob?.j?.rgW ? 8 : s.weps.indexOf(w);
    if (NET.role === 'client' && s === ME) NET.peer.send({ t: 'fire', o: arr(o), d: arr(d), s: slot, tr: opts?.tracer ? 1 : 0 });
    else if (NET.role === 'host' && NET.peers.length) shotQ.push([s.id, r3(o.x), r3(o.y), r3(o.z), r3(d.x), r3(d.y), r3(d.z), slot, opts?.tracer ? 1 : (s.ai ? 1 : 0)]);
  };
  thooks.onThrow = (s, t) => {
    if (!s) return;
    const m = { o: arr(t.o), d: arr(t.dir), k: t.k, s: t.slot, p: t.power };
    if (NET.role === 'client' && s === ME) NET.peer.send({ t: 'throw', ...m });
    else if (NET.role === 'host' && NET.peers.length) toAll({ t: 'th', i: s.id, ...m }, true, s.remote || null);
  };
  const onKill = hooks.onKill, onDown = hooks.onDown, onRevive = hooks.onRevive;
  hooks.onKill = (v, k, info, head) => {
    onKill?.(v, k, info, head);
    if (NET.role !== 'host') return;
    if (v.remote) { const d = k ? Math.hypot(k.p.x - v.p.x, k.p.z - v.p.z) : 0; send(v.remote, { t: 'died', by: k && k !== v ? k.name : null, team: k?.team, w: info?.weapon || (k ? k.weps[k.cur]?.name : ''), d: Math.round(d), head: head ? 1 : 0 }); }
    if (k?.remote && k !== v) send(k.remote, { t: 'msg', text: `Killed ${v.name}${head ? ' · headshot' : ''}` });
  };
  hooks.onDown = (v, info) => { onDown?.(v, info); if (NET.role === 'host' && info?.attacker?.remote) send(info.attacker.remote, { t: 'msg', text: `Downed ${v.name}` }); };
  hooks.onRevive = (v, by) => { onRevive?.(v, by); if (NET.role !== 'host') return; if (v.remote) send(v.remote, { t: 'msg', text: `Revived by ${by.name}` }); if (by.remote) send(by.remote, { t: 'msg', text: `You revived ${v.name}` }); };
  hooks.onHurtRemote = (a, info, dmg) => { if (NET.role === 'host') send(a.remote, { t: 'hurt', dmg: Math.round(dmg), dx: info.dir ? r3(info.dir.x) : null, dz: info.dir ? r3(info.dir.z) : null, z: info.zone, hm: info.helmetHit ? 1 : 0, ex: info.explosive ? 1 : 0 }); };
  // severed limbs: everyone sees the same body
  hooks.onGore = (a, parts, dir) => { if (NET.role === 'host' && NET.peers.length) toAll({ t: 'gore', id: a.id, p: parts, d: [r3(dir.x || 0), r3(dir.z || 0)] }); };
  // joiner actions that only the host may carry out
  hooks.onNetRevive = t => { if (t.netId) NET.peer?.send({ t: 'rev', id: t.netId }); };
  hooks.onNetStab = t => { if (t.netId) NET.peer?.send({ t: 'stab', id: t.netId }); };
  hooks.onNetGiveUp = () => NET.peer?.send({ t: 'giveup' });
  GAME.netRespawn = opt => { const now = performance.now(); if (now - lastReq < 800) return; lastReq = now; NET.peer?.send({ t: 'spawn', o: opt | 0, lo: UI.loadout?.() }); };
  GAME.netRally = () => NET.peer?.send({ t: 'rally' });
}
// once per frame, whatever the game is doing
export function netTick(dt) {
  frameMs = frameMs * 0.98 + Math.min(100, dt * 1000) * 0.02;
  if (NET.role === 'host') hostTick(dt);
  else if (NET.role === 'client' && NET.peer) clientTick(dt);
}
export const isClient = () => NET.role === 'client';
export const isOnline = () => !!NET.role;

// ======================================================================= the pre-match lobby
// The host sets the match up (mode, map, team size, lobby type); everyone picks a team (if allowed), sorts out their
// loadout, readies up and votes for their team's leader. The host starts the match when they're ready.
let lobbyN = 0;
export const LOBBY_SIZES = [4, 6, 8, 10, 12, 16, 20, 24, 32, 40, 48, 56, 64, 80, 100];
export function openLobby(settings, name, matchName, listed = true) {
  if (listed) startHosting(matchName, name); else { NET.name = cleanName(name); NET.matchName = cleanName(matchName) || `${NET.name}'s match`; ME.name = NET.name; }
  NET.lobby = { listed, s: { mode: 'tdm', size: 8, skill: 1, limit: 40, att: 'A', teams: 'choose', bots: true, destr: true, diff: 'normal', lives: 10, minutes: 45, budget: 2000, ...settings }, me: { id: 'host', team: 'auto', ready: false, vote: null, mapOk: MAPID } };
  for (const r of NET.peers) { r.actor = null; r.lob = { team: 'auto', ready: false, vote: null, id: r.lobId || 'p' + (++lobbyN) }; r.lobId = r.lob.id; }
  lobbySend(); updateInfo();
}
// listing the match from the setup screen: others can see it straight away; unlisting sends anyone waiting away
export function lobbyListed(on, name, matchName) {
  if (!NET.lobby) return;
  NET.lobby.listed = on;
  if (on && NET.role !== 'host') startHosting(matchName, name);
  if (!on && NET.role === 'host') stopHosting('The host made the match private');
  lobbySend(); updateInfo();
}
export function lobbyRename(name, matchName) { NET.name = cleanName(name); NET.matchName = cleanName(matchName) || `${NET.name}'s match`; ME.name = NET.name; lobbySend(); updateInfo(); }
export function closeLobby() { NET.lobby = null; for (const r of NET.peers) r.lob = null; }
function lobbyMembers() {
  const L = NET.lobby;
  return [{ id: 'host', name: NET.name, host: true, ...L.me }, ...NET.peers.filter(r => r.lob).map(r => ({ id: r.lob.id, name: r.name, team: r.lob.team, ready: r.lob.ready, vote: r.lob.vote, mapOk: r.lob.mapOk || null }))];
}
export function lobbyState(you = 'host') { return { t: 'lobby', you, map: MAPID, mapName: MAP.name, s: NET.lobby.s, m: lobbyMembers() }; }
let lobbyQ = 0;
function lobbySend() {
  if (!NET.lobby) return;
  clearTimeout(lobbyQ);
  lobbyQ = setTimeout(() => { if (!NET.lobby) return; for (const r of NET.peers) if (r.lob) send(r, lobbyState(r.lob.id)); UI.lobby?.(lobbyState('host')); }, 30);
}
// the host changes a setting, or their own team / ready / vote
export function lobbyHost(patch) {
  const L = NET.lobby; if (!L) return;
  for (const k of ['mode', 'size', 'skill', 'limit', 'att', 'teams', 'bots', 'destr', 'diff', 'lives', 'minutes', 'budget']) if (k in patch) L.s[k] = patch[k];
  if (L.s.teams !== 'choose') { L.me.team = 'auto'; for (const r of NET.peers) if (r.lob) r.lob.team = 'auto'; }
  for (const k of ['team', 'ready', 'vote', 'mapOk']) if (k in patch) L.me[k] = patch[k];
  lobbySend(); updateInfo();
}
// a joiner changes their own team / ready / vote / loadout
export function lobbySet(patch) { NET.peer?.send({ t: 'lset', ...patch }); }
// the host is changing map: everyone reloads into it and comes back to this lobby
export function lobbyRemap(map) { for (const r of NET.peers) if (r.lob) send(r, { t: 'remap', map, host: NET.name }); }
// who goes where when the match starts, and who each team's leader is
export function lobbyPlan() {
  const L = NET.lobby, mem = lobbyMembers();
  const team = new Map(), cnt = { A: 0, B: 0 };
  const pick = () => cnt.A <= cnt.B ? 'A' : 'B';
  const list = L.s.teams === 'random' ? [...mem].sort(() => Math.random() - 0.5) : [...mem.filter(x => x.team !== 'auto'), ...mem.filter(x => x.team === 'auto')];
  for (const x of list) { let t = L.s.teams === 'choose' && x.team !== 'auto' ? x.team : pick(); if (cnt[t] >= L.s.size) t = t === 'A' ? 'B' : 'A'; team.set(x.id, t); cnt[t]++; }
  // leader: most votes among that team's players (votes for someone on the other side don't count)
  const leader = {};
  for (const t of ['A', 'B']) {
    const side = mem.filter(x => team.get(x.id) === t); if (!side.length) continue;
    const tally = new Map(side.map(x => [x.id, 0]));
    for (const x of side) if (tally.has(x.vote)) tally.set(x.vote, tally.get(x.vote) + 1);
    let best = side[Math.floor(Math.random() * side.length)].id;
    for (const [id, n] of tally) if (n > tally.get(best)) best = id;
    leader[t] = best;
  }
  return { team, leader, hostTeam: team.get('host') };
}
// after the host has started the match: bring everyone from the lobby into it on their team, bots out if not wanted
export function lobbyLaunch(plan) {
  const L = NET.lobby; NET.lobby = null;
  for (const r of NET.peers) { if (!r.lob) continue; const want = plan.team.get(r.lob.id); r.actor = null; r.lob = null; if (!addRemote(r, want)) { send(r, { t: 'bye', why: 'No room in the match' }); r.peer.close(); } }
  NET.peers = NET.peers.filter(r => r.actor);
  if (!L.s.bots) for (const a of [...actors]) if (a.ai && !a.isPlayer && !a.remote && !a.opsOfficer) removeActor(a);
  sendRoster(); updateInfo();
  // map lobby ids to the soldiers that now stand for them
  const byLobby = { host: ME };
  for (const r of NET.peers) if (r.actor) byLobby[r.lobId] = r.actor;
  return byLobby;
}

// the host is about to switch to a new build: tell everyone connected (lobby and match) so they follow and come back
// the host's tally of what the match did to each soldier, sent once when it ends (for the squad photo)
export function netWear(rows) { toAll({ t: 'wear', w: rows }); }
export function netUpdating(b) { for (const r of NET.peers) send(r, { t: 'upd', b: String(b || '') }); }
export function netDrag(t) { NET.peer?.send({ t: 'drag', id: t ? t.netId : 0 }); }
