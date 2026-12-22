// Bot learning, in two layers.
//  The shared brain lives on the lobby server and is the same for everyone. Each finished match sends a short summary
//  (which tactics won or lost fights, where soldiers died and where the killing shots came from, how each role did), and
//  the server blends it in. Every match starts by downloading it.
//  Match memory is what the bots learn about the people in this match: who keeps killing them from where, and which
//  tactics are working against them. It is thrown away when the match ends.
// Difficulty decides how much of the brain the bots use and how fast they adapt during the match.
import { wep } from './actors.js';
import { MAPID } from './terrain.js';

const API = (globalThis.CC_LOBBY || 'https://coppercrater-lobby.national-justice.workers.dev').replace(/\/$/, '');
export const TACTICS = ['cover', 'flank', 'push', 'hold', 'nade'];
export const CELL = 32;
const cellKey = (x, z) => Math.floor(x / CELL) + ',' + Math.floor(z / CELL);
const cellMid = k => { const [i, j] = k.split(',').map(Number); return { x: (i + 0.5) * CELL, z: (j + 0.5) * CELL }; };
// a sensible start before anything has been learned
const PRIOR = {
  dmr: { hold: 0.3, cover: 0.1, push: -0.3, flank: -0.1 }, sg: { push: 0.3, flank: 0.1, hold: -0.3 },
  mg: { hold: 0.2, cover: 0.1, push: -0.2 }, smg: { push: 0.1, flank: 0.1 }, ar: { cover: 0.1 },
};
export const LEARN = { use: 0.6, rate: 1, explore: 0.15, brain: null, matches: 0, state: 'none', T: 0, on: false };
let M = null; // match memory

// ---------------- the shared brain: download, keep a copy for offline play
const LS = 'cc_brain_v1';
function setBrain(b, from) { if (!b || b.v !== 1) return; LEARN.brain = b; LEARN.matches = b.n | 0; LEARN.state = from; rebuildBrainCells(); }
export async function loadBrain() {
  try { const c = globalThis.localStorage?.getItem(LS); if (c && !LEARN.brain) setBrain(JSON.parse(c), 'saved'); } catch {}
  try {
    const r = await fetch(API + '/api/brain', { cache: 'no-store' });
    if (!r.ok) throw 0;
    const b = await r.json();
    setBrain(b, 'server');
    try { globalThis.localStorage?.setItem(LS, JSON.stringify(b)); } catch {}
  } catch { if (!LEARN.brain) LEARN.state = 'offline'; }
  return LEARN;
}
let BC = null; // brain cells for this map, with danger and threat scaled 0..1
function rebuildBrainCells() {
  BC = new Map();
  const c = LEARN.brain?.maps?.[MAPID]?.c; if (!c) return;
  let md = 0, mf = 0; for (const k in c) { md = Math.max(md, c[k][0]); mf = Math.max(mf, c[k][1]); }
  // the busiest cells set the scale, ignoring the very top so one bloody corner does not flatten the rest
  const top = (i, m) => { const v = Object.values(c).map(x => x[i]).sort((a, b) => b - a); return Math.max(2, v[Math.min(v.length - 1, 3)] || m); };
  const sd = top(0, md), sf = top(1, mf);
  for (const k in c) BC.set(k, { d: Math.min(1, c[k][0] / sd), f: Math.min(1, c[k][1] / sf) });
}

// ---------------- a match
export function learnStart(skill, mode) {
  // Recruit: barely uses the brain and adapts slowly. Veteran: the full brain, adapts fast.
  const s = skill || 1;
  LEARN.use = s <= 0.8 ? 0.3 : s >= 1.2 ? 1 : 0.75;
  LEARN.rate = s <= 0.8 ? 0.6 : s >= 1.2 ? 2.4 : 1.5;
  LEARN.explore = s <= 0.8 ? 0.3 : s >= 1.2 ? 0.07 : 0.15;
  LEARN.on = mode === 'tdm' || mode === 'front' || mode === 'ops';
  LEARN.T = 0;
  M = { mode, skill: s, t0: 0, tac: { A: {}, B: {} }, rep: {}, cells: new Map(), fire: { A: new Map(), B: new Map() }, roles: {}, kills: 0, counterT: { A: 0, B: 0 } };
  threatCache.A = threatCache.B = null;
}
export function learnTick(dt) { LEARN.T += dt; }

// ---------------- tactics
export function wclass(a) {
  const w = wep(a);
  if (w.cal?.pellets) return 'sg';
  if (w.def?.bolt || a.role === 'marksman') return 'dmr';
  if (['l249', 'l240', 'rpk', 'pkm'].includes(w.id)) return 'mg';
  if (w.def?.pistol || ['v45', 'pdw', 'mp18', 'mp5'].includes(w.id)) return 'smg';
  return 'ar';
}
export const band = d => d < 25 ? 'c' : d < 90 ? 'm' : 'f';
const mean = e => e ? e[0] / (e[1] + 4) : 0; // shrunk towards 0 until there is enough evidence
const conf = e => e ? e[1] / (e[1] + 4) : 0;
function value(team, key, t) {
  const cls = key.slice(0, -1);
  const b = LEARN.brain?.tac?.[key]?.[t], m = M?.tac[team][key]?.[t];
  return (PRIOR[cls]?.[t] || 0) * (1 - conf(b) * LEARN.use) + mean(b) * conf(b) * LEARN.use * 1.2 + mean(m) * conf(m) * LEARN.rate * 1.2;
}
// pick a tactic for a fight: mostly the one that has been working, sometimes another to keep learning
export function chooseTactic(a, d, canNade) {
  const key = wclass(a) + band(d), team = a.team;
  const opts = TACTICS.filter(t => t !== 'nade' || canNade);
  if (Math.random() < LEARN.explore) return { key, t: opts[(Math.random() * opts.length) | 0] };
  let tot = 0; const w = opts.map(t => { const v = Math.exp(value(team, key, t) * 2.2); tot += v; return v; });
  let r = Math.random() * tot; for (let i = 0; i < opts.length; i++) { r -= w[i]; if (r <= 0) return { key, t: opts[i] }; }
  return { key, t: opts[0] };
}
function add(obj, key, t, out) { const k = obj[key] || (obj[key] = {}); const e = k[t] || (k[t] = [0, 0]); e[0] += out; e[1] += 1; }
// a fight ended: +1 won it, -1 lost it, 0 nothing came of it
export function tacticResult(a, tac, out) {
  if (!M || !tac || !LEARN.on || tac.t === 'fallback') return;
  add(M.tac[a.team], tac.key, tac.t, out);
  add(M.rep, tac.key, tac.t, out);
}

// ---------------- places: where soldiers die, and where the shots that kill them come from
export function learnKill(v, k) {
  if (!M || !LEARN.on || !v || v === k) return;
  M.kills++;
  const ck = cellKey(v.p.x, v.p.z);
  const c = M.cells.get(ck) || [0, 0]; c[0]++; M.cells.set(ck, c);
  if (k && k.team !== v.team) {
    const fk = cellKey(k.p.x, k.p.z);
    const f = M.cells.get(fk) || [0, 0]; f[1]++; M.cells.set(fk, f);
    // match memory: this team keeps dying to fire from there
    const fm = M.fire[v.team], e = fm.get(fk) || { n: 0, t: 0, who: null };
    e.n = e.n * Math.exp(-(LEARN.T - e.t) / 180) + 1; e.t = LEARN.T; e.who = k; fm.set(fk, e);
    threatCache[v.team] = null;
    if (k.role) { const r = M.roles[k.role] || (M.roles[k.role] = [0, 0]); r[0]++; }
  }
  if (v.role) { const r = M.roles[v.role] || (M.roles[v.role] = [0, 0]); r[1]++; }
}
const threatCache = { A: null, B: null };
// cells the team has learned to watch, each with a strength 0..1
function threats(team) {
  let t = threatCache[team];
  if (t && LEARN.T - t.at < 3) return t;
  t = { at: LEARN.T, cells: new Map(), list: [] };
  if (BC) for (const [k, c] of BC) if (c.f > 0.25) t.cells.set(k, c.f * LEARN.use * 0.8);
  if (M) for (const [k, e] of M.fire[team]) {
    const n = e.n * Math.exp(-(LEARN.T - e.t) / 180);
    if (n > 0.6) t.cells.set(k, Math.min(1, (t.cells.get(k) || 0) + n * 0.35 * LEARN.rate));
  }
  for (const [k, s] of t.cells) if (s > 0.3) t.list.push({ k, s, ...cellMid(k) });
  t.list.sort((a, b) => b.s - a.s); t.list.length = Math.min(t.list.length, 40);
  threatCache[team] = t; return t;
}
// how hard this team is watching the spot an enemy stands on (spots it faster there)
export const watched = (team, x, z) => LEARN.on ? threats(team).cells.get(cellKey(x, z)) || 0 : 0;
// the spot worth checking from here
export function threatNear(team, x, z, range = 220) {
  if (!LEARN.on) return null;
  let best = null, bs = 0;
  for (const c of threats(team).list) { const d = Math.hypot(c.x - x, c.z - z); if (d > range || d < 12) continue; const s = c.s / (1 + d / 80); if (s > bs) { bs = s; best = c; } }
  return best;
}
// how dangerous it is to be here, 0..1
export function danger(team, x, z) {
  if (!LEARN.on) return 0;
  const k = cellKey(x, z), b = BC?.get(k)?.d || 0;
  let m = 0; if (M) { const c = M.cells.get(k); if (c) m = Math.min(1, c[0] / 4); }
  return Math.min(1, b * LEARN.use + m * 0.6 * LEARN.rate);
}
// spots where one enemy has killed this team again and again: send someone round the side
export function hotSpot(team) {
  if (!M || !LEARN.on || LEARN.T < M.counterT[team]) return null;
  let best = null;
  for (const [k, e] of M.fire[team]) { const n = e.n * Math.exp(-(LEARN.T - e.t) / 180); if (n >= 1.8 && (!best || n > best.n)) best = { k, n, who: e.who, ...cellMid(k) }; }
  if (best) M.counterT[team] = LEARN.T + 25 / LEARN.rate;
  return best;
}

// ---------------- roles: lean the team towards the roles that have been paying off
export function roleMix(base) {
  const R = LEARN.brain?.roles; if (!R || LEARN.use < 0.3) return base;
  const pool = ['rifleman', 'gunner', 'marksman', 'at', 'smg', 'breacher'];
  const sc = pool.map(r => { const e = R[r]; return e && e[0] + e[1] > 20 ? Math.max(0.2, (e[0] + 1) / (e[1] + 1)) ** 2 : 1; });
  const tot = sc.reduce((s, v) => s + v, 0);
  return base.map(r => {
    if (r === 'medic' || Math.random() > LEARN.use * 0.35) return r;
    let x = Math.random() * tot; for (let i = 0; i < pool.length; i++) { x -= sc[i]; if (x <= 0) return pool[i]; }
    return r;
  });
}

// ---------------- the summary each match sends to the server
export function summary(dur) {
  if (!M) return null;
  const cells = {}; let n = 0;
  for (const [k, c] of M.cells) { if (n++ >= 400) break; cells[k] = c; }
  return { v: 1, map: MAPID, mode: M.mode, skill: M.skill, dur: Math.round(dur), kills: M.kills, tac: M.rep, cells, roles: M.roles };
}
let sent = false;
export function learnEnd() {
  const dur = LEARN.T;
  if (!M || !LEARN.on || sent) return false;
  const s = summary(dur);
  LEARN.on = false;
  if (!s || s.dur < 180 || s.kills < 8) return false;
  sent = true; setTimeout(() => { sent = false; }, 5000);
  try {
    fetch(API + '/api/brain', { method: 'POST', body: JSON.stringify(s), headers: { 'content-type': 'text/plain' }, keepalive: true }).then(() => loadBrain()).catch(() => {});
  } catch {}
  return true;
}
export const learnInfo = () => LEARN.brain ? `Bots have learned from ${LEARN.matches.toLocaleString()} match${LEARN.matches === 1 ? '' : 'es'}` : LEARN.state === 'offline' ? 'Bot brain offline · bots learn within each match' : '';
export const _match = () => M;
