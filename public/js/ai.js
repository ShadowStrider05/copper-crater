// AI soldiers: sight (partial exposure, slow to spot at range), hearing, team callouts, A* routes,
// cover, peeking, bursts, suppression, grenades, healing, reviving, and squad-leader spawn points.
import * as THREE from 'three';
import { segment, isFree, near } from './collide.js';
import { heightAt, grassCover, roadDist, PLAYX } from './terrain.js';
import { bushes, trees } from './layout.js';
import { updatePlayer } from './player.js';
import { actors, eyePos, wep, ammo, startAction, revive, speedMul, hitSpheres, chestPos, stabilise, startDrag, releaseDrag } from './actors.js';
import { fireBullet } from './bullets.js';
import { zeroFor, OPTICS } from './data.js';
import { inSmoke, puff } from './fx.js';
import { throwNade, throwPower, fireRocket, projAim } from './throwables.js';
import { vehicles, aimGun, fireGun, muzzleOf, enterSeat, leaveSeat, freeSeat, nearestVehicle, localOf, truckFor, atTruckBed } from './vehicles.js';
import { findPath, vaultAt, inFine, localPath, walkable, sameArea, nearestReachable, navUse } from './nav.js';
import { vehiclePath, roadRoute } from './vnav.js';
import { sfx } from './audio.js';
import { tryBoard, board, freeSeat as ospreySeat, toWorld, rampEnd, unboard, fallHeight, floorAt } from './osprey.js';
import { CAB } from './v22model.js';
import { chooseTactic, tacticResult, watched, threatNear, danger, hotSpot, learnTick, wclass, band } from './learn.js';

export const intel = { A: new Map(), B: new Map() };
const rideMax = () => PLAYX > 4000 ? 480 : 150; // the 10 km map has long drives
export const aiCfg = { skill: 1, listener: null, zone: null, goals: [], goalFor: null, onLeader: null };
let clock = 0;

// foliage that blocks sight (not bullets): tree crowns and bushes as soft spheres
const FG = 8, fgrid = new Map(), fk = (i, j) => (i + 1000) * 4000 + (j + 1000);
function addLeaf(x, y, z, r, k) {
  const o = { x, y, z, r, k, s: 0 };
  for (let i = Math.floor((x - r) / FG); i <= Math.floor((x + r) / FG); i++) for (let j = Math.floor((z - r) / FG); j <= Math.floor((z + r) / FG); j++) { let a = fgrid.get(fk(i, j)); if (!a) fgrid.set(fk(i, j), a = []); a.push(o); }
}
export function indexFoliage() {
  fgrid.clear();
  for (const t of trees) {
    const s = t.s;
    const k = t.kind || (t.pine ? 'pine' : 'broad');
    if (k === 'pine' || k === 'spruce') { addLeaf(t.x, t.y + 2.9 * s, t.z, 2.2 * s, 0.6); addLeaf(t.x, t.y + 4.9 * s, t.z, 1.8 * s, 0.6); addLeaf(t.x, t.y + 6.9 * s, t.z, 1.1 * s, 0.6); }
    else if (k === 'broad') { addLeaf(t.x, t.y + 5.2 * s, t.z, 2.9 * s, 0.5); }
    else if (k === 'birch') { addLeaf(t.x, t.y + 5.3 * s, t.z, 1.7 * s, 0.4); }
  }
  for (const b of bushes) addLeaf(b.x, b.y + 0.55 * b.s, b.z, 1.0 * b.s, 1.1);
  indexBushes();
}
let fstamp = 1;
// how much light gets through foliage between two points (1 = clear, 0 = solid)
export function foliage(ax, ay, az, bx, by, bz) {
  const dx = bx - ax, dy = by - ay, dz = bz - az, L = Math.hypot(dx, dy, dz) || 1, ux = dx / L, uy = dy / L, uz = dz / L;
  let optical = 0; fstamp++;
  let ci = -99999, cj = -99999;
  for (let t = 0; t <= L; t += 3) {
    const i = Math.floor((ax + ux * t) / FG), j = Math.floor((az + uz * t) / FG);
    if (i === ci && j === cj) continue; ci = i; cj = j;
    const a = fgrid.get(fk(i, j)); if (!a) continue;
    for (const o of a) {
      if (o.s === fstamp) continue; o.s = fstamp;
      const fx = o.x - ax, fy = o.y - ay, fz = o.z - az, tc = fx * ux + fy * uy + fz * uz;
      if (tc < 0.5 || tc > L - 0.5) continue; // ignore leaves right at either end
      const d2 = fx * fx + fy * fy + fz * fz - tc * tc, r2 = o.r * o.r;
      if (d2 >= r2) continue;
      optical += 2 * Math.sqrt(r2 - d2) * o.k;
      if (optical > 4) return 0;
    }
  }
  return Math.exp(-optical);
}
const BG = 4, bgrid = new Map();
function indexBushes() { for (const b of bushes) { const k = Math.floor(b.x / BG) * 10000 + Math.floor(b.z / BG); let a = bgrid.get(k); if (!a) bgrid.set(k, a = []); a.push(b); } }
function inBush(x, z) {
  const a = bgrid.get(Math.floor(x / BG) * 10000 + Math.floor(z / BG)); if (!a) return false;
  for (const b of a) if (Math.hypot(b.x - x, b.z - z) < b.s * 1.1) return true; return false;
}

const _e = new THREE.Vector3(), _t = new THREE.Vector3(), _v = new THREE.Vector3(), sph = [];
const angDiff = (a, b) => { let d = a - b; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; };
const yawTo = (dx, dz) => Math.atan2(-dx, -dz);
function report(team, e, x, z, exact) {
  const m = intel[team], o = m.get(e.id);
  if (!o || exact || !o.exact || clock - o.t > 2) m.set(e.id, { x, z, t: clock, exact, e });
}
const los = (ax, ay, az, bx, by, bz) => !segment(ax, ay, az, bx, by, bz) && !inSmoke(ax, ay, az, bx, by, bz);
const EXPO = [0.15, 0.4, 0.3, 0.15, 0.1]; // how much each body part counts towards being seen
const expoCache = new Map(); // team + casualty -> how many known enemies can see them, and when that was worked out
const KNOWN_LOOKS = 8, KNOWN_TURN = 4, known = []; // enemies already made out, checked per look the same way
const NEAR_LOOKS = 8, TURN_LOOKS = 4, cand = []; // unspotted enemies in view checked per look: the nearest 8, then 4 more in turn

export class Brain {
  constructor(a) {
    this.a = a; a.ai = this;
    this.spot = new Map(); this.vis = new Map(); this.reset();
    this.thinkT = Math.random() * 0.3; this.decideT = Math.random() * 0.5;
  }
  reset() {
    this.spot.clear(); this.target = null; this.tVis = false; this.state = 'advance'; this.goal = null; this.cover = null; this.reload = 0;
    this.reviveTarget = null; this.alert = 0; this.aimYaw = this.a.p.yaw; this.aimPitch = 0; this.engageT = 0; this.reactT = 0;
    this.peek = 0; this.peekT = 0; this.burst = 0; this.burstGap = 0; this.err = { x: 0, y: 0 }; this.nadeT = 8 + Math.random() * 10;
    this.stuck = { t: 0, x: this.a.p.x, z: this.a.p.z, lt: 0 }; this.avoidT = 0; this.bans = null; this.nogos = null; this.strikes = 0; this.backT = 0; this.avoidSide = 0; this.lean = 0; this.far = false;
    this.route = null; this.stanceCd = 0; this.lastSeen = -99; this.rallyT = 0;
    this.tac = null; this.counter = null; this.watch = null; this.watchT = Math.random() * 3; this.watchUntil = 0; this.dg = 0;
  }
  hurt(info) {
    this.alert = 1;
    const s = info.attacker;
    if (s && s.alive && s.team !== this.a.team) { const d = Math.hypot(s.p.x - this.a.p.x, s.p.z - this.a.p.z), j = 2 + d * 0.08; report(this.a.team, s, s.p.x + (Math.random() - .5) * j, s.p.z + (Math.random() - .5) * j, false); this.spot.set(s.id, Math.max(this.spot.get(s.id) || 0, 0.45)); }
    this.cover = null; this.decideT = 0;
  }
  nearMiss(b) {
    this.alert = 1;
    const s = b.shooter; if (s && s.team !== this.a.team && s.alive) {
      const d = Math.hypot(s.p.x - this.a.p.x, s.p.z - this.a.p.z), j = d * 0.2;
      report(this.a.team, s, s.p.x + (Math.random() - .5) * j, s.p.z + (Math.random() - .5) * j, false);
      this.spot.set(s.id, Math.max(this.spot.get(s.id) || 0, 0.25));
    }
  }
  heard(s, x, z, loud) {
    const a = this.a, d = Math.hypot(x - a.p.x, z - a.p.z);
    if (d > 220 * loud) return;
    this.alert = Math.max(this.alert, 0.6);
    const j = d * (loud < 0.5 ? 0.45 : 0.15);
    report(a.team, s, x + (Math.random() - .5) * j, z + (Math.random() - .5) * j, false);
  }

  // ---- sight: 5 times a second. Spotting builds up over time, faster for close, moving, firing, fully exposed targets.
  perceive(dt) {
    const a = this.a, eye = eyePos(a, _e);
    let best = null, bestScore = -1;
    const lt = this.lt || (this.lt = new Map()), pc = this.pc = (this.pc || 0) + 1;
    // one enemy: sight lines (when rays is set), then spotting builds up or fades over the time since this one was last looked at
    const look = (e, d, ang, s, t, rays) => {
      let expo = 0, vis = null;
      if (rays) {
        hitSpheres(e, sph);
        const parts = d > 120 ? 2 : sph.length; // far away only head and chest matter
        // someone we've already made out: one part in sight is enough to keep track of them (saves sight lines in big fights)
        const known = s >= 1;
        for (let k = 0; k < parts; k++) { const h = sph[k]; if (los(eye.x, eye.y, eye.z, h[0], h[1], h[2])) { expo += EXPO[k] || 0.1; if (vis === null) vis = k; if (known) { expo = Math.max(expo, 0.5); break; } } }
        if (expo > 0) { const c = sph[vis]; const tr = foliage(eye.x, eye.y, eye.z, c[0], c[1], c[2]); expo *= tr < 0.2 ? 0 : tr; }
      }
      if (expo > 0) {
        const st = e.downed > 0 ? 0.3 : e.p.stance === 'prone' ? 0.3 : e.p.h < 1.5 ? 0.6 : 1;
        const sp = Math.hypot(e.p.vx, e.p.vz), mv = sp < 0.3 ? 0.55 : 1 + sp * 0.25;
        const fire = e.fireT > 0 ? 2.5 : 1;
        const bush = e.p.stance !== 'stand' && inBush(e.p.x, e.p.z) ? 0.3 : 1;
        // lying or crouching in grass: hard to make out except up close
        const gc = e.p.stance === 'stand' ? 0 : grassCover(e.p.x, e.p.z) * Math.min(1, Math.max(0, (d - 6) / 30));
        const grass = e.p.stance === 'prone' || e.downed > 0 ? 1 - 0.85 * gc : e.p.h < 1.5 ? 1 - 0.4 * gc : 1;
        const periph = ang < 0.35 ? 1 : ang < 0.8 ? 0.4 : 0.12;
        const rate = expo * st * mv * fire * bush * grass * periph * (1 + this.alert * 0.5) * 40 / (20 + d) * aiCfg.skill * (1 + 0.9 * watched(a.team, e.p.x, e.p.z));
        s = Math.min(1.5, s + rate * t * 0.9);
        this.vis.set(e.id, vis);
        if (s >= 1 && e.downed <= 0) { report(a.team, e, e.p.x, e.p.z, true); const sc = 1 / (d + 5) * (e === this.target ? 1.6 : 1); if (sc > bestScore) { bestScore = sc; best = e; } }
      } else { s = Math.max(0, s - t * (s >= 1 ? 0.15 : 0.5)); this.vis.delete(e.id); }
      this.spot.set(e.id, s); lt.set(e.id, clock);
    };
    // enemies already made out (and our target) are checked every time; of the rest in view, the nearest few every time
    // and the others in turn, so a 64-a-side fight costs a soldier about as much looking as a small one
    const wait = cand, kn = known; wait.length = 0; kn.length = 0;
    for (const e of actors) {
      if (e.team === a.team || !e.alive || e.jet) continue;
      const dx = e.p.x - eye.x, dz = e.p.z - eye.z, d = Math.hypot(dx, dz);
      if (d > 300) { this.spot.delete(e.id); lt.delete(e.id); continue; }
      const s = this.spot.get(e.id) || 0, ang = Math.abs(angDiff(yawTo(dx, dz), this.aimYaw)), inView = ang < 1.5 || d < 6;
      if (!inView) look(e, d, ang, s, dt, false);
      else if (e === this.target) look(e, d, ang, s, dt, true);
      else (s >= 1 ? kn : wait).push({ e, d, ang, s });
    }
    // in view: our target every time; of the enemies already made out and of the rest, the nearest few every time
    // and the others in turn
    const take = (L, near, turn) => {
      if (L.length > near + turn) L.sort((p, q) => p.d - q.d);
      const rest = L.length - near, off = rest > 0 ? (pc * turn) % rest : 0;
      for (let k = 0; k < L.length; k++) {
        const w = L[k];
        if (k >= near && (k - near - off + rest) % rest >= turn) continue; // not this one's turn: its spotting just waits
        const since = lt.has(w.e.id) ? clock - lt.get(w.e.id) : dt;
        look(w.e, w.d, w.ang, w.s, Math.min(1, Math.max(dt, since)), true);
      }
    };
    take(kn, KNOWN_LOOKS, KNOWN_TURN); take(wait, NEAR_LOOKS, TURN_LOOKS);
    if (best) {
      if (best !== this.target || !this.tVis) { this.reactT = (0.45 + Math.random() * 0.6) / aiCfg.skill; this.engageT = 0; }
      this.target = best; this.tVis = true; this.lastSeen = clock; this.alert = 1;
    } else this.tVis = false;
  }

  // ---- decisions: 2.5 times a second
  decide() {
    const a = this.a, p = a.p;
    if (a.action) return;
    const known = this.knownThreat();
    if (!this.tVis) {
      if (a.bleed > 0.5 && a.eq.bandage > 0 && startAction(a, 'bandage')) return;
      if ((a.hp < 50 || a.legHurt) && a.eq.medkit > 0 && startAction(a, 'medkit')) return;
      if (a.armor < 60 && a.eq.plate > 0 && !known && startAction(a, 'plate')) return;
      if (ammo(a).mag < wep(a).mag * 0.4 && ammo(a).reserve > 0 && !this.reload) this.startReload();
    }
    if (a.leader && aiCfg.onLeader) aiCfg.onLeader(a, this);
    if (this.board?.j) { // called into an Osprey: walk up its ramp, then to a seat
      const j = this.board.j;
      if (!j.alive || !j.onGround || !j.rampOpen || clock > this.board.until || this.tVis) this.board = null;
      else { const seat = ospreySeat(j); if (seat < 0) { this.board = null; } else if (tryBoard(a) || this.nearRamp(j)) { a.p.ob.seat = seat; a.p.ob.sat = false; this.board = null; this.ridingSince = clock; return; } else { const w = toWorld(j, 0, CAB.floor, rampEnd(j) - 0.6); this.state = 'advance'; this.goal = { x: w.x, z: w.z, key: 'board' }; return; } }
    }
    if (this.board) {
      const b = this.board, v = b.v;
      if (!v.alive || clock > b.until || this.tVis) this.board = null;
      else {
        if (nearestVehicle(a, 3.2) === v) { const i = v.seats[b.seat] ? freeSeat(v) : b.seat; if (i >= 0 && enterSeat(a, v, i)) { this.board = null; this.ridingSince = clock; return; } this.board = null; }
        else { this.state = 'advance'; this.goal = { x: v.x, z: v.z, key: 'board' }; return; }
      }
    }
    // short of rounds with nothing in sight: walk over to a friendly ammo truck parked nearby and stand at its bed
    if (!this.tVis && !a.leader) {
      const w0 = a.weps[0], m0 = a.ammo[0], low = w0 && m0 && !w0.launcher && m0.reserve < w0.mag * 1.5;
      if (low && (!this.rearm || clock > this.rearm.until)) { const t = truckFor(a); this.rearm = t ? { ...t, until: clock + 45 } : { v: null, until: clock + 20 }; }
      const R = this.rearm;
      if (R?.v && clock < R.until && R.v.alive && R.v.stock >= 1 && m0 && m0.reserve < w0.reserve * 0.95) {
        if (!atTruckBed(a, R.v)) { this.state = 'advance'; this.goal = { x: R.x, z: R.z, key: 'rearm' }; return; }
        this.goal = { x: p.x, z: p.z, key: 'rearm' }; return; // there: wait while it hands out
      } else if (R?.v) this.rearm = null;
    }
    // a buddy is down: go and get them, unless we can't get there in time or it would get us killed too
    {
      const cur = this.reviveTarget;
      if (cur && cur.alive && cur.downed > 0 && (this.rescue?.committed || this.rescueOk(cur))) { this.state = 'revive'; return; }
      const plan = this.pickRescue();
      if (plan) { if (cur && cur !== plan.f && cur.revivedBy === a) cur.revivedBy = null; this.state = 'revive'; this.reviveTarget = plan.f; plan.f.revivedBy = a; this.rescue = plan; return; }
    }
    if (this.reviveTarget) { if (this.reviveTarget.revivedBy === a) this.reviveTarget.revivedBy = null; this.reviveTarget = null; }
    if (this.rescue) { if (this.a.dragging) releaseDrag(this.a); this.rescue = null; }
    this.obj = aiCfg.goalFor ? aiCfg.goalFor(a, this) : null;
    if (this.tVis) {
      const t = this.target, d = Math.hypot(t.p.x - p.x, t.p.z - p.z);
      // switching between enemies in the same firefight keeps the plan
      if (this.tac && this.tac.target !== t && clock - this.tac.t0 < 10) this.tac.target = t;
      if (!this.tac || this.tac.target !== t || clock - this.tac.t0 > 25) {
        // a new fight: choose how to take it, from what has been working. A long fight that came to nothing counts as a draw.
        if (this.tac && this.tac.t !== 'fallback' && clock - this.tac.t0 > 20) tacticResult(a, this.tac, 0.25); // came out of it alive
        const canNade = a.eq.frag > 0 && this.nadeT <= 0 && d > 12 && d < 38;
        // work as a team: if someone is already moving on this enemy, pin them down; if two are already firing, go round
        let moving = 0, fixing = 0;
        for (const f of actors) {
          if (f === a || !f.alive || f.team !== a.team || f.ai?.tac?.target !== t || Math.hypot(f.p.x - p.x, f.p.z - p.z) > 70) continue;
          const ft = f.ai.tac.t; if (ft === 'flank' || ft === 'push') moving++; else if (ft === 'cover' || ft === 'hold') fixing++;
        }
        const key = wclass(a) + band(d);
        // outnumbered, or badly hurt: don't go forward
        let foes = 0, friends = 1;
        for (const [, o] of intel[a.team]) if (o.exact && clock - o.t < 5 && Math.hypot(o.x - p.x, o.z - p.z) < 90) foes++;
        for (const f of actors) if (f !== a && f.alive && f.team === a.team && f.downed <= 0 && Math.hypot(f.p.x - p.x, f.p.z - p.z) < 35) friends++;
        const careful = foes >= friends + 2 || a.hp < 55;
        const c = a.hp < 35 && d > 12 ? { key, t: 'fallback' }
          : careful ? { key, t: key.startsWith('dmr') || d > 90 ? 'hold' : 'cover' }
          : moving && Math.random() < 0.75 ? { key, t: key.startsWith('dmr') || key.startsWith('mg') ? 'hold' : 'cover' }
          : fixing >= 2 && !moving && Math.random() < 0.7 ? { key, t: key.startsWith('sg') || key.startsWith('smg') ? 'push' : 'flank' }
          : chooseTactic(a, d, canNade);
        this.tac = { ...c, target: t, t0: clock, fp: null, done: false };
        if (c.t === 'nade') this.throwFrag(t.p, d);
        if (c.t === 'flank') {
          const ux = (p.x - t.p.x) / (d || 1), uz = (p.z - t.p.z) / (d || 1), sd = Math.random() < 0.5 ? -1 : 1, off = Math.max(15, Math.min(45, d * 0.5));
          this.tac.fp = { x: t.p.x + ux * d * 0.6 - uz * sd * off, z: t.p.z + uz * d * 0.6 + ux * sd * off };
        }
      }
      this.state = 'engage';
      if (this.tac.t === 'fallback' && (clock - this.tac.t0 > 7)) this.tac.t = 'cover';
      if (this.tac.t !== 'push' && this.tac.t !== 'fallback' && !(this.tac.t === 'flank' && !this.tac.done)) this.pickCover();
      return;
    }
    const huntR = !this.obj ? 1e9 : this.obj.push ? 30 : 25;
    if (known && Math.hypot(known.x - p.x, known.z - p.z) < huntR && (!this.obj || this.obj.push || Math.hypot(known.x - this.obj.x, known.z - this.obj.z) < 30)) {
      this.state = 'hunt'; this.goal = { x: known.x, z: known.z };
      const d = Math.hypot(known.x - p.x, known.z - p.z);
      if (a.eq.frag > 0 && this.nadeT <= 0 && d > 12 && d < 38 && clock - known.t < 6) this.throwFrag(known, d);
      return;
    }
    this.state = 'advance';
    this.dg = danger(a.team, p.x, p.z);
    // someone keeps killing us from one spot: go round the side and take it
    if (!this.obj && !a.leader && a.role !== 'medic') {
      if (this.counter && (clock > this.counter.until || this.counter.phase > 1)) this.counter = null;
      if (!this.counter) { const h = hotSpot(a.team); if (h) { const d = Math.hypot(h.x - p.x, h.z - p.z); if (d > 25 && d < 260) {
        const ux = (p.x - h.x) / d, uz = (p.z - h.z) / d, sd = Math.random() < 0.5 ? -1 : 1, r = Math.min(40, d * 0.6);
        this.counter = { x: h.x, z: h.z, wx: h.x + ux * r * 0.5 - uz * sd * r, wz: h.z + uz * r * 0.5 + ux * sd * r, phase: 0, until: clock + 70, smoke: false };
        this.goal = null;
      } } }
      const c = this.counter;
      if (c) {
        const gx = c.phase ? c.x : c.wx, gz = c.phase ? c.z : c.wz, d = Math.hypot(gx - p.x, gz - p.z), ds = Math.hypot(c.x - p.x, c.z - p.z);
        if (d < 6) c.phase++;
        if (!c.smoke && a.eq.smoke > 0 && ds > 30 && ds < 75) {
          c.smoke = true; a.eq.smoke--;
          const hx = (c.x - p.x) / ds, hz = (c.z - p.z) / ds, eye = eyePos(a, _e);
          throwNade(a, 'smoke', eye.clone().add(_v.set(hx * 0.4, 0, hz * 0.4)), new THREE.Vector3(hx * 0.8, 0.6, hz * 0.8), throwPower(p, { x: c.x - hx * 8, z: c.z - hz * 8 }));
        }
        this.goal = { x: gx, z: gz, key: 'counter' }; return;
      }
    }
    const g = this.obj;
    if (g) { if (!this.goal || this.goal.key !== g.key || Math.hypot(this.goal.x - p.x, this.goal.z - p.z) < 3) this.goal = g; }
    else if (!this.goal || Math.hypot(this.goal.x - p.x, this.goal.z - p.z) < 6) this.goal = this.pickGoal();
  }
  // how many enemies we know about can see a spot right now
  exposure(x, y, z) {
    let n = 0;
    for (const [, o] of intel[this.a.team]) {
      if (clock - o.t > 6 || !o.e.alive || o.e.downed > 0) continue;
      const d = Math.hypot(o.x - x, o.z - z); if (d > 160) continue;
      if (!segment(o.e.p.x, o.e.p.y + 1.5, o.e.p.z, x, y + 0.4, z)) n++;
    }
    return n;
  }
  // the same for a downed teammate: one answer for the whole side, kept half a second (in a 100-a-side fight every
  // soldier weighs up every nearby casualty, and each check is a sight line from every enemy they know of)
  exposureOf(f) {
    const k = this.a.team + f.id, c = expoCache.get(k);
    if (c && clock - c.t < 0.5) return c.n;
    const n = this.exposure(f.p.x, f.p.y, f.p.z); expoCache.set(k, { t: clock, n }); return n;
  }
  // is going to this downed teammate worth it? (time to reach them before they bleed out, and the risk)
  rescueOk(f) {
    const a = this.a, p = a.p, d = Math.hypot(f.p.x - p.x, f.p.z - p.z);
    const left = f.stab ? 999 : f.downed, need = d / 5.2 + 1.6;
    if (need > left) return false; // can't get there in time
    const ex = this.exposureOf(f);
    if (ex >= 3 || (ex >= 2 && (a.hp < 60 || d > 25)) || (ex >= 1 && a.hp < 35)) return false; // we'd be next
    return true;
  }
  pickRescue() {
    const a = this.a, p = a.p;
    if (a.veh || a.downed > 0 || a.dragging) return null;
    const R = (a.role === 'medic' ? 90 : 45) * (this.obj && !this.obj.push ? 0.6 : 1) * (this.tVis && a.role !== 'medic' ? 0.5 : 1);
    let best = null, bs = 1e9;
    for (const f of actors) {
      if (f === a || f.team !== a.team || !f.alive || f.downed <= 0 || (f.revivedBy && f.revivedBy !== a && f.revivedBy.alive)) continue;
      const d = Math.hypot(f.p.x - p.x, f.p.z - p.z); if (d > R || !this.rescueOk(f)) continue;
      const ex = this.exposureOf(f), s = d + ex * 40;
      if (s < bs) { bs = s; best = { f, ex, phase: 'reach', smoke: false, cover: null, t0: clock }; }
    }
    return best;
  }
  // somewhere near the casualty that the enemies we know of can't see
  coverNear(f) {
    let best = null, bd = 1e9;
    for (let r = 3; r <= 15; r += 3) for (let k = 0; k < 12; k++) {
      const an = k / 12 * Math.PI * 2, x = f.p.x + Math.cos(an) * r, z = f.p.z + Math.sin(an) * r, g = heightAt(x, z);
      if (!isFree(x, z, 0.4, g + 0.3, g + 1.6) || g < 0.2) continue;
      if (this.exposure(x, g, z) > 0) continue;
      if (r < bd) { bd = r; best = { x, z }; }
    }
    return best;
  }
  knownThreat() {
    let best = null, bd = 1e9; const p = this.a.p;
    for (const [, o] of intel[this.a.team]) {
      if (clock - o.t > 25 || !o.e.alive) continue;
      const d = Math.hypot(o.x - p.x, o.z - p.z) + (clock - o.t) * 4;
      if (d < bd) { bd = d; best = o; }
    }
    return best;
  }
  pickGoal() {
    // a few options; places where the team keeps dying are avoided
    let best = null, bs = 1e9;
    for (let i = 0; i < 3; i++) { const q = this.goalOption(), s = danger(this.a.team, q.x, q.z) + Math.random() * 0.35; if (s < bs) { bs = s; best = q; } }
    return best;
  }
  goalOption() {
    const g = aiCfg.goals, z = aiCfg.zone;
    if (g.length && Math.random() < 0.75) { const q = g[(Math.random() * g.length) | 0]; return { x: q.x + (Math.random() - .5) * 20, z: q.z + (Math.random() - .5) * 20 }; }
    if (z) return { x: z.x0 + Math.random() * (z.x1 - z.x0), z: z.z0 + Math.random() * (z.z1 - z.z0) };
    return { x: (Math.random() - .5) * 400, z: (Math.random() - .5) * 400 };
  }
  throwFrag(at, d) {
    const a = this.a, p = a.p; if (a.eq.frag <= 0) return;
    this.nadeT = 14 + Math.random() * 12; a.eq.frag--;
    const eye = eyePos(a, _e), hx = (at.x - p.x) / d, hz = (at.z - p.z) / d;
    this.aimYaw = yawTo(hx, hz);
    throwNade(a, 'frag', eye.clone().add(_v.set(hx * 0.4, 0, hz * 0.4)), new THREE.Vector3(hx * 0.82, 0.57, hz * 0.82), throwPower(p, at) * 1.05);
  }

  pickCover() {
    const a = this.a, p = a.p, t = this.target; if (!t) return;
    if (this.cover && clock - this.coverT < 4 && this.coverOk(this.cover)) return;
    const te = eyePos(t, _t), myD = Math.hypot(te.x - p.x, te.z - p.z);
    let best = null, bs = 1e9; const cand = [];
    const anchor = this.obj && !this.obj.push ? this.obj : null;
    for (const o of near(p.x - 18, p.z - 18, p.x + 18, p.z + 18)) {
      if (o.kind === 'box') {
        if (o.y1 - heightAt((o.x0 + o.x1) / 2, (o.z0 + o.z1) / 2) < 0.85 || o.target) continue;
        const cx = (o.x0 + o.x1) / 2, cz = (o.z0 + o.z1) / 2, dx = cx - te.x, dz = cz - te.z;
        const hw = (o.x1 - o.x0) / 2, hd = (o.z1 - o.z0) / 2;
        if (Math.abs(dx) / (hw + 0.1) > Math.abs(dz) / (hd + 0.1)) cand.push([cx + Math.sign(dx) * (hw + 0.6), Math.max(o.z0 + 0.4, Math.min(o.z1 - 0.4, p.z)), o]);
        else cand.push([Math.max(o.x0 + 0.4, Math.min(o.x1 - 0.4, p.x)), cz + Math.sign(dz) * (hd + 0.6), o]);
      } else if (o.r > 0.25) {
        const dx = o.x - te.x, dz = o.z - te.z, dl = Math.hypot(dx, dz) || 1;
        cand.push([o.x + dx / dl * (o.r + 0.55), o.z + dz / dl * (o.r + 0.55), o]);
      }
    }
    cand.sort((u, v) => Math.hypot(u[0] - p.x, u[1] - p.z) - Math.hypot(v[0] - p.x, v[1] - p.z));
    for (const c of cand.slice(0, 10)) {
      const d = Math.hypot(c[0] - p.x, c[1] - p.z); if (d > 20) break;
      if (anchor && Math.hypot(c[0] - anchor.x, c[1] - anchor.z) > 28) continue; // defenders stay near their post
      const cov = { x: c[0], z: c[1], o: c[2], side: Math.random() < 0.5 ? -1 : 1 };
      const g = heightAt(cov.x, cov.z);
      if (!isFree(cov.x, cov.z, 0.3, g + 0.5, g + 1.2) || !this.coverOk(cov)) continue;
      const toT = Math.hypot(te.x - cov.x, te.z - cov.z);
      const s = d + Math.max(0, myD - toT) * 0.8 + (toT < 10 ? 20 : 0) + danger(a.team, cov.x, cov.z) * 20;
      if (s < bs) { bs = s; best = cov; }
    }
    this.cover = best; this.coverT = clock; this.peek = 0; this.peekT = 0;
  }
  coverOk(c) {
    const t = this.target; if (!t || !t.alive) return false;
    const te = eyePos(t, _t), g = heightAt(c.x, c.z);
    return !los(te.x, te.y, te.z, c.x, g + 0.95, c.z);
  }
  startReload() { const w = wep(this.a), am = ammo(this.a); if (am.reserve <= 0 || am.mag >= w.mag) return; this.reload = am.mag === 0 ? w.reloadEmpty : w.reload; sfx('magout', at(this.a, 0.2)); }

  // ---- routes: A* on the nav grid for anything further than a few metres
  steer(target, dt) {
    const p = this.a.p;
    // on a long move, sometimes go round by another way: left, right or straight, whichever has been least deadly,
    // with some randomness so they keep finding new routes
    if (this.via && (this.via.tx !== target.x || this.via.tz !== target.z || Math.hypot(this.via.x - p.x, this.via.z - p.z) < 8 || clock > this.via.until)) this.via = null;
    const D = Math.hypot(target.x - p.x, target.z - p.z);
    this.wantD = D;
    if (!this.via && D > 60 && clock > (this.viaT || 0) && (this.state === 'advance' || this.state === 'hunt')) {
      this.viaT = clock + 12;
      const ux = (target.x - p.x) / D, uz = (target.z - p.z) / D, team = this.a.team;
      let best = null, bs = routeDanger(team, p.x, p.z, target.x, target.z) + Math.random() * 0.35;
      for (const side of [-1, 1]) {
        const off = Math.min(70, D * (0.2 + Math.random() * 0.25)), vx = p.x + ux * D * 0.5 - uz * side * off, vz = p.z + uz * D * 0.5 + ux * side * off;
        const s = (routeDanger(team, p.x, p.z, vx, vz) + routeDanger(team, vx, vz, target.x, target.z)) / 2 + Math.random() * 0.35 + 0.05;
        if (s < bs) { bs = s; best = { x: vx, z: vz, tx: target.x, tz: target.z, until: clock + 60 }; }
      }
      this.via = best;
    }
    // backing off from something we walked into
    if (this.backT > 0) { this.backT -= dt; this.stuck.t = 0; return { x: p.x + this.backX * 3, z: p.z + this.backZ * 3, v: false }; }
    // a place found to be out of reach: the nearest place that can be reached stands in for it
    if (this.via && this.noGo(this.via)) { this.via = null; this.viaT = clock + 20; }
    if (this.via) target = this.via;
    const ng = this.noGo(target); if (ng) target = ng.alt;
    const d = Math.hypot(target.x - p.x, target.z - p.z);
    if (d < 7) { if (this.route && !this.route.local) this.route = null; if (!this.route) return { x: target.x, z: target.z, v: false }; }
    const r = this.route;
    const wantFine = r && !r.fine && !r.triedFine && inFine(p.x, p.z) && inFine(target.x, target.z);
    if (!r || wantFine || Math.hypot(r.tx - target.x, r.tz - target.z) > 5 || clock - r.t > 8 || (r.bad && clock - r.planT > 1)) {
      // only one route is planned per frame, so a squad changing plans at once never stalls the game
      // (and a soldier whose route went bad plans again at most once a second)
      if (pathBudget <= 0) return r ? (r.pts[Math.min(r.i, r.pts.length - 1)] || target) : { x: target.x, z: target.z, v: false };
      pathBudget--;
      const path = findPath(p.x, p.z, target.x, target.z, this.liveBans());
      this.route = { pts: path || [{ x: target.x, z: target.z }], i: 1, tx: target.x, tz: target.z, t: clock, fine: !!path?.fine, triedFine: !!r?.triedFine || wantFine, found: !!path?.found, shut: !!path?.shut, sx: p.x, sz: p.z, planT: clock };
      // no way there from here: go as near as we can get instead, and don't keep trying for a while
      if (!path || (!path.found && (path.shut || path.gap > 30 && !sameArea(p.x, p.z, target.x, target.z)))) this.unreachable(target, path);
      // starting from somewhere the big grid can't see into (inside a building, in a walled yard): the first stretch is
      // worked out on a 1 m grid made for the spot, so the way out is through the door
      else if (path && !path.fine && path.snapped && path.length > 1) this.detour(pointAlong(path, 1, p, 30));
    }
    const R = this.route, pts = R.pts;
    while (R.i < pts.length - 1 && Math.hypot(pts[R.i].x - p.x, pts[R.i].z - p.z) < (pts[R.i].v ? 0.6 : 1.4)) R.i++;
    const end = pts[pts.length - 1];
    // the route has run out but the place is still some way off (it's somewhere the big grid can't see into, like a
    // yard or a room): find the last bit on a 1 m grid made for the spot
    if (R.i >= pts.length - 1 && !R.local && Math.hypot(end.x - p.x, end.z - p.z) < 1.5 && d > 3 && clock - (this.lastLocalT ?? -9) > 3) {
      this.lastLocalT = clock;
      if (this.detour(target)) { const Q = this.route; return Q.pts[Math.min(Q.i, Q.pts.length - 1)]; }
      if (R.found || d < 8) this.unreachable(target, null, true); // this is as near as it gets
    }
    if (R.i >= pts.length - 1 && !R.found && !R.local && Math.hypot(end.x - p.x, end.z - p.z) < 1.5 && d > 8) {
      // at the end of a route that stopped short: search on from here, or if every way was tried, this is as near as it gets
      if (R.shut || Math.hypot(p.x - (R.sx ?? p.x), p.z - (R.sz ?? p.z)) < 10) this.unreachable(target, null, true); else R.bad = true;
    }
    if (R.local && R.i >= pts.length - 1 && Math.hypot(end.x - p.x, end.z - p.z) < 1.5) R.bad = true; // round the obstacle: back to the full route
    return pts[Math.min(R.i, pts.length - 1)] || target;
  }
  // ---- getting unstuck
  liveBans() { if (!this.bans) return null; this.bans = this.bans.filter(b => clock - b.t < 45); return this.bans.length ? this.bans : null; }
  noGo(t) {
    if (!this.nogos) return null;
    let hit = null;
    for (let k = this.nogos.length - 1; k >= 0; k--) { const n = this.nogos[k]; if (clock > n.until) { this.nogos.splice(k, 1); continue; } if (!hit && Math.hypot(t.x - n.x, t.z - n.z) < n.r) hit = n; }
    return hit;
  }
  // somewhere we can walk to, between r0 and r1 metres away and not back the way we were blocked (fx, fz)
  freePlace(fx, fz, r0, r1) {
    const p = this.a.p;
    for (let k = 0; k < 14; k++) {
      const an = Math.random() * Math.PI * 2, ux = Math.cos(an), uz = Math.sin(an); if (ux * fx + uz * fz > 0.2) continue;
      const r = r0 + Math.random() * (r1 - r0), x = p.x + ux * r, z = p.z + uz * r;
      if (walkable(x, z) && sameArea(p.x, p.z, x, z) && !(this.bans || []).some(b => Math.hypot(b.x - x, b.z - z) < b.r + 1)) return { x, z };
    }
    return null;
  }
  // can't get to (target): the nearest place we can reach stands in for it for a while; a place we chose ourselves
  // is given up for another one
  unreachable(t, path, here) {
    const a = this.a, p = a.p;
    stuckStats.unreach++;
    let alt = here ? { x: p.x, z: p.z } : null;
    if (!alt) {
      const e = path && path.length ? path[path.length - 1] : null, nr = nearestReachable(p.x, p.z, t.x, t.z, 400);
      const de = e ? Math.hypot(e.x - t.x, e.z - t.z) : 1e9, dn = nr ? Math.hypot(nr.x - t.x, nr.z - t.z) : 1e9;
      alt = nr && dn < de - 4 && dn > 2 ? nr : e && Math.hypot(e.x - p.x, e.z - p.z) > 3 ? e : nr && dn > 2 ? nr : null;
    }
    if (!alt) alt = this.freePlace(0, 0, 10, 30) || { x: p.x, z: p.z };
    (this.nogos ||= []).push({ x: t.x, z: t.z, r: 6, until: clock + (here ? 30 : 20), alt });
    if (this.via && Math.hypot(this.via.x - t.x, this.via.z - t.z) < 6) { this.via = null; this.viaT = clock + 20; }
    if (!this.obj && this.state === 'advance') { this.counter = null; if (!aiCfg.goalFor) this.goal = this.pickGoal(); }
    if (this.route) this.route.bad = true;
  }
  // a way to (to) on a 1 m grid made for the spot, then on with the rest of the route from there
  detour(to) {
    const p = this.a.p, R = this.route;
    const lp = localPath(p.x, p.z, to.x, to.z, this.liveBans(), vehicleDiscs(p.x, p.z, 60));
    if (!lp || lp.length < 2 || !(lp.found || lp.gap < 2.5)) return false;
    stuckStats.local++;
    let rest = [];
    if (R && R.pts.length > 1) { let k = R.i, best = 1e9; for (let i = R.i; i < R.pts.length; i++) { const dd = Math.hypot(R.pts[i].x - to.x, R.pts[i].z - to.z); if (dd < best) { best = dd; k = i; } } if (Math.hypot(R.tx - to.x, R.tz - to.z) > 2) rest = R.pts.slice(k + 1); }
    const tx = R ? R.tx : to.x, tz = R ? R.tz : to.z;
    this.route = { ...(R || {}), pts: [...lp, ...rest], i: 1, tx, tz, t: clock + 6, planT: clock - 1, fine: true, local: !rest.length, found: (R?.found ?? lp.found) || !rest.length, shut: false, bad: false, sx: p.x, sz: p.z };
    return true;
  }
  // walked into something, or got nowhere for a while: step aside, then find a way round it, then back off and go
  // another way, and if it still can't get through, go somewhere it can and try again from there
  blocked(my) {
    const a = this.a, p = a.p, fx = -Math.sin(my), fz = -Math.cos(my);
    // another soldier in the way: step aside and let them by (nothing to remember about the place)
    let jam = false;
    for (const o of actors) { if (o === a || !o.alive) continue; const ox = o.p.x - p.x, oz = o.p.z - p.z; if (ox * ox + oz * oz < 2.6 && ox * fx + oz * fz > 0) { jam = true; break; } }
    if (jam && (this.jams = (this.jams || 0) + 1) < 3) { this.avoidSide = (Math.random() < 0.5 ? -1 : 1) * 1.4; this.avoidT = 0.5 + Math.random() * 0.7; return; }
    this.jams = 0;
    // close enough to where it was going: that will do
    const R0 = this.route;
    if (this.wantD < 4) { const t = R0 ? { x: R0.tx, z: R0.tz } : this.goal; if (t) (this.nogos ||= []).push({ x: t.x, z: t.z, r: 4, until: clock + 15, alt: { x: p.x, z: p.z } }); return; }
    if (!this.strikes || clock - this.strikeT > 20 || Math.hypot(p.x - this.strikeX, p.z - this.strikeZ) > 8) { this.strikes = 0; this.strikeX = p.x; this.strikeZ = p.z; }
    const n = ++this.strikes; this.strikeT = clock; stuckStats.n++;
    const bans = this.bans ||= [];
    if (bans.length > 14) bans.shift();
    bans.push({ x: p.x + fx * 1.1, z: p.z + fz * 1.1, r: 0.9, t: clock, fine: true });
    const R = this.route, tgt = R ? { x: R.tx, z: R.tz } : null;
    if (n <= 2 && tgt) {
      // a short way round on a 1 m grid made for the spot, to a point further along the route, then on with the route
      if (this.detour(R.pts.length > 1 ? pointAlong(R.pts, R.i, p, 30) : tgt)) { this.avoidT = 0; return; }
    }
    if (n <= 3) {
      // back off a step and plan again, leaving out the cell we couldn't get through
      this.backT = 0.6; this.backX = -fx; this.backZ = -fz;
      bans.push({ x: p.x + fx * 3, z: p.z + fz * 3, r: 1.2, t: clock });
      if (R) R.bad = true;
      return;
    }
    // still stuck: the place we're going can't be reached this way. Go somewhere we can, and come back to it from there
    stuckStats.giveUp++;
    const away = this.freePlace(fx, fz, n > 4 ? 18 : 10, n > 4 ? 40 : 25);
    if (tgt) (this.nogos ||= []).push({ x: tgt.x, z: tgt.z, r: 6, until: clock + (n > 4 ? 25 : 12), alt: away || { x: p.x - fx * 6, z: p.z - fz * 6 } });
    if (this.via) { this.via = null; this.viaT = clock + 20; }
    if (!this.obj && this.state === 'advance' && !aiCfg.goalFor) this.goal = this.pickGoal();
    if (R) R.bad = true;
    if (n > 4) this.strikes = 0; // somewhere new: start again from the first step
  }

  setStance(inp, want, dt) {
    const p = this.a.p;
    this.stanceCd -= dt;
    if (want === p.stance || this.stanceCd > 0 || p.vault || p.sprinting) return;
    this.stanceCd = 0.5;
    if (want === 'prone' || p.stance === 'prone') inp.pronePressed = true;
    else inp.crouchPressed = true;
  }

  // ---- every frame
  update(dt) {
    const a = this.a, p = a.p;
    if (a.jet) return; // aircraft.js flies
    if (a.p.ob) return this.aboard(dt);
    if (a.p.para && a.downed <= 0) return this.falling(dt);
    if (a.veh) return this.ride(dt);
    this.thinkT -= dt; this.decideT -= dt; this.nadeT -= dt; this.alert = Math.max(0, this.alert - dt * 0.03);
    if (a.fireT > 0) a.fireT -= dt;
    if (this.thinkT <= 0 && perceiveBudget > 0) { perceiveBudget--; const dtp = 0.25 - this.thinkT; this.thinkT = 0.25; this.perceive(Math.min(0.5, dtp)); }
    if (this.decideT <= 0) { this.decideT = 0.4; this.decide(); }
    if (this.reload > 0) { this.reload -= dt; if (this.reload <= 0) { const w = wep(a), am = ammo(a), take = Math.min(w.mag - am.mag, am.reserve); am.mag += take; am.reserve -= take; sfx('magin', at(a)); } }
    const inp = { speedMul: speedMul(a) };
    if (a.downed > 0) { inp.downed = true; updatePlayer(p, inp, dt); return; }
    let moveTo = null, run = 'run', stance = 'stand';
    this.far = false;
    const t = this.target, tv = this.tVis && t && t.alive;
    if (tv) this.engageT += dt;
    let wantYaw = this.aimYaw, wantPitch = 0;
    if (tv) {
      const eye = eyePos(a, _e), aimP = this.aimPoint(t, eye);
      wantYaw = yawTo(aimP.x - eye.x, aimP.z - eye.z);
      wantPitch = Math.atan2(aimP.y - eye.y, Math.hypot(aimP.x - eye.x, aimP.z - eye.z));
    }
    let lean = 0;
    if (a.action) stance = 'crouch';
    else if (this.state === 'revive' && this.reviveTarget) {
      const f = this.reviveTarget, d = Math.hypot(f.p.x - p.x, f.p.z - p.z), R = this.rescue || (this.rescue = { f, ex: 0, phase: 'reach', t0: clock });
      if (R.phase === 'reach') {
        // in the open and being watched: smoke between them and the enemy first
        if (!R.smoke && R.ex > 0 && a.eq.smoke > 0 && d < 35 && d > 6) {
          R.smoke = true; a.eq.smoke--;
          const hx = (f.p.x - p.x) / d, hz = (f.p.z - p.z) / d, eye = eyePos(a, _e);
          throwNade(a, 'smoke', eye.clone().add(_v.set(hx * 0.4, 0, hz * 0.4)), new THREE.Vector3(hx * 0.8, 0.5, hz * 0.8), throwPower(p, { x: f.p.x + hx * 4, z: f.p.z + hz * 4 }));
        }
        if (d > 1.6) { moveTo = f.p; run = d > 12 ? 'sprint' : 'run'; if (d < 5) stance = 'crouch'; }
        else {
          R.committed = true;
          // still exposed where they lie: drag them somewhere the enemy can't see
          const ex = this.exposure(f.p.x, f.p.y, f.p.z);
          R.cover = ex > 0 ? this.coverNear(f) : null;
          if (R.cover && startDrag(a, f)) { R.phase = 'drag'; R.dragT = clock; } else R.phase = 'treat';
        }
      }
      if (R.phase === 'drag') {
        const dc = Math.hypot(R.cover.x - p.x, R.cover.z - p.z);
        if (!a.dragging || dc < 1.2 || clock - R.dragT > 12) { releaseDrag(a); R.phase = 'treat'; }
        else { moveTo = R.cover; run = 'walk'; stance = 'crouch'; }
      }
      if (R.phase === 'treat') {
        if (d > 1.6) { moveTo = f.p; run = 'run'; stance = 'crouch'; }
        else {
          stance = 'crouch'; f.reviveT = (f.reviveT || 0) + dt; f.revivedBy = a;
          wantYaw = yawTo(f.p.x - p.x, f.p.z - p.z); wantPitch = -0.5;
          if (f.reviveT > 1.5 && !f.stab) stabilise(f, a);
          if (f.reviveT > 4) { f.reviveT = 0; revive(f, a); this.reviveTarget = null; this.rescue = null; this.state = 'advance'; }
        }
      }
    } else if (this.state === 'engage' && t) {
      const d = Math.hypot(t.p.x - p.x, t.p.z - p.z);
      const shotgun = !!wep(a).cal.pellets;
      this.far = d > engageRange(a);
      // attackers keep pushing onto the objective: fight for a few seconds, then move up while firing
      const ob = this.obj && this.obj.push ? this.obj : null;
      let pushing = false;
      if (ob) {
        this.pushT = (this.pushT || 0) - dt;
        if (this.pushT <= 0) { this.pushing = !this.pushing; this.pushT = this.pushing ? 5 + Math.random() * 4 : 2.5 + Math.random() * 3; }
        const od = Math.hypot(ob.x - p.x, ob.z - p.z);
        if (this.pushing && a.eq.smoke > 0 && od > 25 && clock > (this.smokeT || 0)) {
          // cover the advance with smoke between us and them
          this.smokeT = clock + 25; a.eq.smoke--;
          const hx = (t.p.x - p.x) / d, hz = (t.p.z - p.z) / d, eye = eyePos(a, _e);
          throwNade(a, 'smoke', eye.clone().add(_v.set(hx * 0.4, 0, hz * 0.4)), new THREE.Vector3(hx * 0.85, 0.5, hz * 0.85), throwPower(p, { x: p.x + hx * Math.min(30, d * 0.4), z: p.z + hz * Math.min(30, d * 0.4) }));
        }
        if (od > 9 && (this.pushing || this.far)) { pushing = true; this.cover = null; moveTo = ob; run = 'run'; stance = 'stand'; this.far = d > engageRange(a) * 1.3; }
      }
      const holding = this.obj && !this.obj.push;
      const tac = this.tac && this.tac.target === t ? this.tac : null, tt = tac?.t;
      var flanking = false;
      if (tt === 'flank' && !tac.done && tac.fp) { const fd = Math.hypot(tac.fp.x - p.x, tac.fp.z - p.z); if (fd < 4 || clock - tac.t0 > 14) { tac.done = true; this.cover = null; } else flanking = true; }
      if (pushing) { /* moving up */ }
      else if (tt === 'fallback') {
        // badly hurt: get away from them, out of their sight, then patch up
        this.cover = null; const ax = (p.x - t.p.x) / d, az = (p.z - t.p.z) / d;
        moveTo = tac.away ||= { x: p.x + ax * 22 - az * (Math.random() - .5) * 16, z: p.z + az * 22 + ax * (Math.random() - .5) * 16 };
        run = 'run'; stance = 'crouch'; this.far = true;
      }
      else if (tt === 'push' && d > 9 && !holding) { this.cover = null; moveTo = t.p; run = 'run'; stance = 'stand'; this.far = d > engageRange(a) * 1.3; }
      else if (flanking) { this.cover = null; moveTo = tac.fp; run = tv ? 'run' : 'sprint'; stance = 'stand'; this.far = d > engageRange(a) * 1.3; }
      else if (tt === 'hold' && !this.far) { this.cover = null; stance = d > 40 && !shotgun ? 'prone' : 'crouch'; }
      else if (this.far && holding) { stance = d > 90 ? 'prone' : 'crouch'; this.far = d > engageRange(a) * 1.6; }
      else if (this.far) { this.cover = null; run = 'run'; moveTo = { x: p.x + (t.p.x - p.x) / d * 25, z: p.z + (t.p.z - p.z) / d * 25 }; }
      else if (this.cover) {
        const cd = Math.hypot(this.cover.x - p.x, this.cover.z - p.z);
        if (cd > 0.7) { moveTo = this.cover; run = cd > 8 && !tv ? 'sprint' : 'run'; stance = cd < 3 ? 'crouch' : 'stand'; }
        else {
          this.peekT -= dt;
          if (this.peekT <= 0) { this.peek = this.peek ? 0 : 1; this.peekT = this.peek ? 1.4 + Math.random() * 1.6 : (1 + Math.random() * 1.4) * (1 + a.supp * 2); }
          const g = heightAt(this.cover.x, this.cover.z);
          const low = this.cover.o.kind === 'box' && this.cover.o.y1 - g < 1.5;
          const up = this.peek && !this.reload && a.supp < 0.75;
          stance = up && low ? 'stand' : 'crouch';
          lean = up && !low ? this.cover.side : 0;
          if (!up) wantPitch = 0;
        }
      } else {
        stance = d > 90 && !shotgun ? 'prone' : d > 25 ? 'crouch' : 'stand';
        if (shotgun && d > 25) { moveTo = t.p; stance = 'stand'; }
        else if (d < 12 && !shotgun) {
          this.strafeT = (this.strafeT || 0) - dt; if (this.strafeT <= 0) { this.strafeDir = Math.random() < 0.5 ? -1 : 1; this.strafeT = 0.7 + Math.random(); }
          const yy = this.aimYaw + this.strafeDir * Math.PI / 2; moveTo = { x: p.x - Math.sin(yy) * 3, z: p.z - Math.cos(yy) * 3 };
        }
      }
      if (!tv && !flanking) {
        const k = intel[a.team].get(t.id);
        // keep their heads down while a teammate moves on them
        if (k && clock - k.t < 4 && (tt === 'cover' || tt === 'hold') && !this.reload && actors.some(f => f !== a && f.alive && f.team === a.team && f.ai?.tac?.target === t && (f.ai.tac.t === 'flank' || f.ai.tac.t === 'push'))) this.suppress(dt, k);
        if (k && clock - k.t > 2.5) moveTo = this.obj && !this.obj.push ? (Math.hypot(k.x - this.obj.x, k.z - this.obj.z) < 30 ? k : this.obj) : k;
        if (this.cover && clock - this.lastSeen > 3) this.cover = null;
        stance = 'crouch';
        if (k) wantYaw = yawTo(k.x - p.x, k.z - p.z);
        if (clock - this.lastSeen > 8) this.state = 'hunt';
      }
    } else if (this.state === 'hunt' && this.goal) {
      const d = Math.hypot(this.goal.x - p.x, this.goal.z - p.z);
      moveTo = d > 3 ? this.goal : null; run = d > 50 ? 'run' : 'walk'; stance = d < 40 ? 'crouch' : 'stand';
      if (d < 4) { this.goal = null; intel[a.team].forEach((o, k) => { if (Math.hypot(o.x - p.x, o.z - p.z) < 10) intel[a.team].delete(k); }); }
    } else if (this.goal) {
      const d = Math.hypot(this.goal.x - p.x, this.goal.z - p.z);
      if (d > 2) { moveTo = this.goal; run = d > 150 && this.alert < 0.3 && p.stamina > 40 && this.dg < 0.5 ? 'sprint' : 'run'; if (this.dg > 0.55 || this.counter?.phase) stance = 'crouch'; }
      else if (this.goal.hold) { stance = this.goal.hold; wantYaw = this.goal.face ?? wantYaw; }
    }
    // a vehicle wants to get past: step out of its way first
    if (this.giveWay && clock < this.giveWay.until && !a.action) { moveTo = this.giveWay; run = 'run'; if (stance === 'prone') stance = 'crouch'; } else this.giveWay = null;
    // a moving soldier never stays prone
    if (moveTo && stance === 'prone' && Math.hypot(moveTo.x - p.x, moveTo.z - p.z) > 2) stance = 'crouch';
    // route and look direction
    let wp = null;
    if (moveTo) {
      wp = this.steer(moveTo, dt);
      if (!tv && this.state !== 'revive') wantYaw = yawTo(wp.x - p.x, wp.z - p.z);
    }
    // check the angles that have been killing us
    // lying down: no crawling about while in a fight, and the body turns to face the way it crawls
    if (p.stance === 'prone' && moveTo && tv && this.state === 'engage') { moveTo = null; wp = null; }
    if (p.stance === 'prone' && wp) wantYaw = yawTo(wp.x - p.x, wp.z - p.z);
    if (!tv && this.state !== 'revive' && !a.action && p.stance !== 'prone') {
      this.watchT -= dt;
      if (this.watchT <= 0) { this.watchT = 2 + Math.random() * 3; this.watch = Math.random() < 0.6 ? threatNear(a.team, p.x, p.z, 160) : null; this.watchUntil = clock + 1.2 + Math.random(); }
      if (this.watch && clock < this.watchUntil) { wantYaw = yawTo(this.watch.x - p.x, this.watch.z - p.z); if (run === 'sprint') run = 'run'; }
    }
    const turn = (tv ? 5 : 3.5) * dt;
    this.aimYaw += Math.max(-turn, Math.min(turn, angDiff(wantYaw, this.aimYaw)));
    this.aimPitch += (wantPitch - this.aimPitch) * Math.min(1, dt * 6);
    p.yaw = this.aimYaw; p.pitch = this.aimPitch;
    this.setStance(inp, stance, dt);
    if (wp) {
      const dx = wp.x - p.x, dz = wp.z - p.z, d = Math.hypot(dx, dz);
      if (d > 0.3) {
        let my = yawTo(dx, dz);
        my = this.avoid(my, dt);
        const rel = angDiff(my, this.aimYaw);
        inp.f = Math.abs(rel) < 1.2; inp.b = Math.abs(rel) > 1.95;
        inp.l = rel > 0.4 && rel < 2.75; inp.r = rel < -0.4 && rel > -2.75;
        if (run === 'sprint' && inp.f && Math.abs(rel) < 0.3 && !a.legHurt && !tv && p.stance === 'stand') inp.sprint = true;
        if (run === 'walk') inp.walk = true;
        if ((wp.v || vaultAt(p.x - Math.sin(my) * 0.9, p.z - Math.cos(my) * 0.9)) && d < 1.6 && p.onGround) { inp.jumpPressed = true; this.vaultYaw = my; }
        this.checkStuck(dt, d, my);
      }
    }
    inp.leanL = lean < 0; inp.leanR = lean > 0;
    inp.ads = tv;
    if (inp.jumpPressed && this.vaultYaw !== undefined) { p.yaw = this.vaultYaw; this.aimYaw = this.vaultYaw; } // vault the way we are going
    this.vaultYaw = undefined;
    const ev = updatePlayer(p, inp, dt);
    for (const e of ev) if (e.type === 'step' && aiCfg.listener) { const L = aiCfg.listener, d = Math.hypot(L.x - p.x, L.z - p.z); if (d < 30) sfx('step', { ...e, loud: e.loud * Math.max(0, 1 - d / 30) * 0.9 }); }
    if (tv && !this.far && !this.reload && !a.action && !p.sprinting && !p.vault && !p.stanceBusy) this.shoot(dt, t);
    else this.burst = 0;
    if (ammo(a).mag <= 0 && !this.reload) this.startReload();
  }

  // suppressing fire at where an enemy was last seen
  suppress(dt, k) {
    const a = this.a, w = wep(a), am = ammo(a);
    this.cool = (this.cool || 0) - dt; if (this.cool > 0 || am.mag <= 0 || w.def.bolt || w.def.pump || w.launcher) return;
    const eye = eyePos(a, _e), tx = k.x + (Math.random() - .5) * 3, tz = k.z + (Math.random() - .5) * 3, ty = heightAt(tx, tz) + 0.6 + Math.random();
    const dir = _v.set(tx - eye.x, ty - eye.y, tz - eye.z); const dist = dir.length(); dir.normalize();
    if (Math.abs(angDiff(yawTo(dir.x, dir.z), this.aimYaw)) > 0.25) return;
    dir.y += zeroFor(Math.max(25, Math.round(dist / 25) * 25), 0, w.v0, w.drag); dir.normalize();
    const o = eye.clone().addScaledVector(dir, 0.6);
    fireBullet(a, o, dir.clone(), w); am.mag--; a.fireT = 0.7;
    const L = aiCfg.listener; if (L) { const ld = Math.hypot(L.x - o.x, L.z - o.z); sfx('shot', { cal: w.def.cal, wid: w.id, loud: w.loud, dist: Math.max(1, ld), delay: ld / 343, at: o, pistol: !!w.def.pistol }); }
    this.cool = (this.burstN = ((this.burstN || 0) + 1) % 4) ? 60 / w.rpm * 1.4 : 0.6 + Math.random() * 0.8;
  }

  // at the foot of an Osprey's lowered ramp (bots stop a step short of their goals): step on
  nearRamp(j) { const a = this.a, f = toWorld(j, 0, CAB.floor, rampEnd(j) - 0.3); if (Math.hypot(f.x - a.p.x, f.z - a.p.z) > 2.4 || Math.abs(f.y - a.p.y) > 1.5) return false; board(a, j, 0, rampEnd(j) - 0.3); return true; }
  // ---- aboard an Osprey: walk to a seat and sit; out down the ramp once it has flown somewhere and landed with the
  // ramp down, or when told to; in the air with the ramp down and the green light on, jump one after another
  aboard(dt) {
    const a = this.a, p = a.p, o = p.ob, j = o.j;
    if (!j.onGround) o.flew = true;
    if (j.onGround && !j.pilot && (j.idleT || 0) > 40) this.dismount = true;
    const out = (this.dismount || (o.flew && j.onGround && j.rampOpen) || (j.jumpCall && !j.onGround && j.rampOpen)) && j.ramp < 0.12;
    let tx, tz;
    if (out) { o.sat = false; p.stance = 'stand'; const order = o.seat ?? 0; if (!j.onGround && clock < (this.jumpAt ??= clock + 0.5 + (23 - order) * 0.45)) { tx = o.x; tz = o.z; } else { tx = 0; tz = rampEnd(j) + 1; } }
    else { this.jumpAt = null; const st = CAB.seats[o.seat ?? -1]; if (!st || o.sat) { if (o.sat) p.stance = 'crouch'; return; } tx = Math.abs(o.z - st.z) > 0.3 ? 0 : st.x; tz = st.z; }
    // walk there: along the aisle first, then across
    const dx = (Math.abs(o.x) > 0.2 && Math.abs(tz - o.z) > 0.3 ? -o.x : tx - o.x), dz = Math.abs(o.x) > 0.2 && Math.abs(tz - o.z) > 0.3 ? 0 : tz - o.z, d = Math.hypot(dx, dz), sp = out ? 3.2 : 2.2;
    if (!out && d < 0.06) { o.sat = true; o.vx = o.vz = 0; p.stance = 'crouch'; return; }
    const k = Math.min(1, sp * dt / Math.max(d, 1e-3)); const nx = o.x + dx * k, nz = o.z + dz * k;
    if (out && nz > rampEnd(j)) { o.x = nx; o.z = nz; o.vx = 0; o.vz = 3; unboard(a); this.route = null; this.goal = null; this.state = 'advance'; this.decideT = 0; this.dismount = false; this.fallT = 0; if (j.jumpCall && !aboardAny(j)) j.jumpCall = false; return; }
    const f = floorAt(j, nx, nz); if (f !== null || (!out && Math.abs(tz - nz) < 0.31) || (Math.abs(nx) < Math.abs(o.x) && Math.abs(nz - o.z) < 0.01)) { o.x = nx; o.z = nz; o.y = f ?? CAB.floor; } // (the seats are off the aisle)
    o.vx = dx / Math.max(d, 1e-3) * sp; o.vz = dz / Math.max(d, 1e-3) * sp; p.yaw = j.yawA + Math.atan2(-o.vx, -o.vz);
    const w = toWorld(j, o.vx, 0, o.vz).sub(toWorld(j, 0, 0, 0)); p.vx = w.x; p.vz = w.z; p.onGround = true;
  }
  // ---- jumped from an Osprey: open the canopy a couple of seconds out (or low down), then drift down onto the ground
  falling(dt) {
    const a = this.a, p = a.p; this.fallT = (this.fallT || 0) + dt;
    if (p.para === 1 && (this.fallT > 2.2 + (a.id % 5) * 0.3 || fallHeight(p) < 220)) { p.para = 2; sfx('chute', { at: { x: p.x, y: p.y, z: p.z }, vol: 0.5 }); }
    const ev = updatePlayer(p, { f: true, speedMul: 1 }, dt);
    for (const e of ev) if (e.type === 'land' && e.para === 1 && e.speed > 16) aiCfg.splat?.(a);
  }
  // ---- in a vehicle: drive it, man its gun, or ride along
  ride(dt) {
    const a = this.a, v = a.veh.v, seat = a.veh.seat;
    this.thinkT -= dt; this.decideT -= dt; if (a.fireT > 0) a.fireT -= dt;
    if (this.thinkT <= 0 && perceiveBudget > 0) { perceiveBudget--; this.thinkT = 0.25; this.perceive(0.25); }
    const t = this.target, tv = this.tVis && t && t.alive;
    if (seat === 1) {
      let fire = false;
      if (tv) {
        const c = chestPos(t, _t); aimGun(v, c.x, c.y, c.z, dt);
        if (this.reactT > 0) this.reactT -= dt;
        const o = muzzleOf(v), dir = _v.set(c.x - o.x, c.y - o.y, c.z - o.z).normalize();
        const Y = v.yaw + v.mg.yaw, P = v.mg.pitch + v.pitch, g = _t.set(-Math.sin(Y) * Math.cos(P), Math.sin(P), -Math.cos(Y) * Math.cos(P));
        if (this.reactT <= 0 && g.dot(dir) > 0.992) {
          this.mgGap = (this.mgGap || 0) - dt;
          if ((this.mgBurst || 0) > 0) fire = true; else if (this.mgGap <= 0) { this.mgBurst = 0.4 + Math.random() * 0.8; this.mgGap = 0.4 + Math.random() * 0.7; }
          if (fire) this.mgBurst -= dt;
        }
      }
      if (fireGun(v, a, dt, fire)) {
        a.fireT = 0.7;
        const L = aiCfg.listener, o = muzzleOf(v);
        if (L) { const ld = Math.hypot(L.x - o.x, L.z - o.z); sfx('shot', { cal: '7.62', wid: 'l240', loud: 1.25, dist: Math.max(1, ld), delay: ld / 343, at: { x: o.x, y: o.y, z: o.z } }); }
      }
    }
    if (seat === 0) this.driveVehicle(dt);
    // told to get out (stopped at the destination, or under fire), or the ride has gone on too long
    // a gunner left in a jeep with nobody driving gets out after a while and walks
    if (seat === 1 && !v.seats[0]) { this.noDrv = (this.noDrv || 0) + dt; if (this.noDrv > 20 && !this.tVis) this.dismount = true; } else this.noDrv = 0;
    if (this.dismount || (seat !== 1 && clock - (this.ridingSince || clock) > rideMax())) {
      this.dismount = false;
      if (Math.abs(v.speed) < 2.5) { leaveSeat(a); this.route = null; this.goal = null; this.state = 'advance'; this.decideT = 0; v.aiCd = clock + 30; }
    }
  }
  // places this driver keeps clear of: where it got stuck, and wrecks or empty vehicles any driver found in the way
  vavoids() {
    this.vavoid = (this.vavoid || []).filter(p => clock - p.t < 90);
    for (let k = blocked.length - 1; k >= 0; k--) { const b = blocked[k]; if (clock - b.t > 180 || (b.v && (Math.hypot(b.v.x - b.x, b.v.z - b.z) > 3 || !vehicles.includes(b.v)))) blocked.splice(k, 1); }
    if (!blocked.length) return this.vavoid;
    // only those anywhere near the way from here to there (each one is checked against every cell searched)
    const v = this.a.veh?.v, dst = this.dest; if (!v || !dst) return this.vavoid;
    const dx = dst.x - v.x, dz = dst.z - v.z, L = dx * dx + dz * dz || 1;
    const nearWay = b => { const t = Math.max(0, Math.min(1, ((b.x - v.x) * dx + (b.z - v.z) * dz) / L)); return Math.hypot(b.x - v.x - dx * t, b.z - v.z - dz * t) < 300; };
    return [...this.vavoid, ...blocked.filter(nearWay)].slice(-24);
  }
  driveVehicle(dt) {
    const a = this.a, v = a.veh.v, inp = v.aiInp || (v.aiInp = { throttle: 0, steer: 0, brake: false });
    this.dT = (this.dT || 0) - dt;
    if (this.dT <= 0) { this.dT = 2; this.dest = vehicleDest(a, this); }
    const dest = this.dest, t = this.target, tv = this.tVis && t && t.alive;
    const td = tv ? Math.hypot(t.p.x - v.x, t.p.z - v.z) : 1e9, close = td < 50;
    const park = () => {
      inp.throttle = 0; inp.steer = 0; inp.brake = true;
      if (Math.abs(v.speed) < 1.5) for (let i = 0; i < 4; i++) { const o = v.seats[i]; if (o?.ai && i !== 1) o.ai.dismount = true; }
    };
    // waiting for someone who asked for a pickup: engine running, nobody gets out
    if (this.waitT && clock < this.waitT) { if (this.waitFor?.veh?.v === v || !this.waitFor?.alive) this.waitT = 0; else { inp.throttle = 0; inp.steer = 0; inp.brake = true; return; } }
    if (!dest || (close && !this.order) || v.hp < 300) return park(); // a 4x4 sent by the commander keeps going through a firefight
    // a trip starting with seats free: say so on the radio (teammates nearby get in)
    if (Math.abs(v.speed) < 1 && dest !== this.lastAnn && clock - (v.annT || -99) > 90 && v.seats.some((o, i) => i > 1 && !o) && actors.some(o => o.team === a.team && o.alive && !o.veh && Math.hypot(o.p.x - v.x, o.p.z - v.z) < 60)) {
      v.annT = clock; this.lastAnn = dest; aiCfg.radio?.(a.team, a.name, `4x4 heading to ${aiCfg.placeName?.(dest.x, dest.z) || 'the front'}, hop in!`);
    }
    // wait for the rest of the crew to climb in
    if (clock - (this.ridingSince || 0) < 25 && actors.some(o => o.alive && o.ai?.board?.v === v)) { inp.throttle = 0; inp.steer = 0; inp.brake = true; return; }
    if (this.vprog === undefined || clock - this.vprogT > 12) { if (this.vprog !== undefined && Math.hypot(v.x - this.vprogX, v.z - this.vprogZ) < 8) { this.vfail = (this.vfail || 0) + 1; if (this.order && dest === this.order && Math.hypot(dest.x - v.x, dest.z - v.z) < 250) { this.order = null; return park(); } } this.vprogX = v.x; this.vprogZ = v.z; this.vprogT = clock; this.vprog = 1; }
    const d = Math.hypot(dest.x - v.x, dest.z - v.z);
    // driving, but 25 s on no nearer (round in circles, or back and forth at a spot it can't get past): leave out the
    // place it keeps trying for and plan again; after a few of these the crew get out and walk
    if (this.vgoalT === undefined || clock - this.vgoalT > 25 || Math.hypot((this.vgoalX ?? dest.x) - dest.x, (this.vgoalZ ?? dest.z) - dest.z) > 30) {
      if (this.vgoalT !== undefined && clock - this.vgoalT > 25 && d > this.vgoalD - 20 && (this.vwait || 0) < 10) {
        this.vfail = (this.vfail || 0) + 1; stuckStats.vcircle = (stuckStats.vcircle || 0) + 1;
        const R = this.vroute, q = R ? R.pts[Math.min(R.i, R.pts.length - 1)] : null;
        if (q && Math.hypot(q.x - dest.x, q.z - dest.z) > 20) (this.vavoid ||= []).push({ x: q.x, z: q.z, r: 6, t: clock });
        this.vroute = null;
      }
      this.vgoalT = clock; this.vgoalD = d; this.vgoalX = dest.x; this.vgoalZ = dest.z; this.vwait = 0;
    }
    if (d < dest.stop) {
      if (this.order === dest) { this.order = null; if (dest.pickup) { this.waitT = clock + 30; this.waitFor = dest.pickup; aiCfg.radio?.(a.team, a.name, `${dest.pickup.name}, I'm here, get in`); inp.throttle = 0; inp.brake = true; return; } }
      if (v.seats.some((o, i) => o && i > 1 && o.ai) && Math.abs(v.speed) < 3 && !this.outSaid) { this.outSaid = true; aiCfg.radio?.(a.team, a.name, 'Everyone out!'); }
      return park();
    }
    this.outSaid = false;
    // follow a route, looking well ahead
    const r = this.vroute;
    if ((!r || clock - r.t > (r.pts.length > 40 ? 60 : 20) || Math.hypot(r.tx - dest.x, r.tz - dest.z) > 25) && clock - (this.vpathT || -9) > 4) {
      this.vpathT = clock;
      if (pathBudget > 0) { pathBudget--; const far = Math.hypot(dest.x - v.x, dest.z - v.z) > 500, avoid = this.vavoids(), path = (far ? roadRoute(v.x, v.z, dest.x, dest.z, avoid) : null) || vehiclePath(v.x, v.z, dest.x, dest.z, 3500, avoid, true); if (!path) this.vfail = (this.vfail || 0) + 1; this.vroute = { pts: path || [dest], i: 0, t: clock, tx: dest.x, tz: dest.z, partial: !!path?.partial }; }
    }
    // steer for a point a little way along the route (further ahead the faster we go), and look further still for bends
    const R = this.vroute, spd = Math.abs(v.speed);
    let wp = dest, bend = 0;
    if (R) {
      // move on past points we've reached, or already driven past (along the next leg)
      while (R.i < R.pts.length - 1) { const p = R.pts[R.i], q = R.pts[R.i + 1]; if (Math.hypot(p.x - v.x, p.z - v.z) < 6 || (v.x - p.x) * (q.x - p.x) + (v.z - p.z) * (q.z - p.z) > 0) R.i++; else break; }
      wp = alongRoute(R, v, 6 + spd * 0.7);
      const far = alongRoute(R, v, 18 + spd * 1.6);
      const a1 = Math.atan2(wp.x - v.x, wp.z - v.z), a2 = Math.atan2(far.x - wp.x, far.z - wp.z);
      bend = Math.abs(angDiff(a1, a2));
    }
    // the vehicle can't get all the way there: drive as near as it can, then everyone gets out and walks the rest
    if (R?.partial && R.i >= R.pts.length - 1 && Math.hypot(R.pts.at(-1).x - v.x, R.pts.at(-1).z - v.z) < 12) { stuckStats.vpart++; if (this.order === dest) this.order = null; this.vfail = 0; this.dest = null; v.aiCd = clock + 60; return park(); }
    const l = localOf(v, wp.x, wp.z), ang = Math.atan2(l.x, -l.z);
    // the point to make for is off to the side and close: driving on would only circle round it, so back and turn
    { const wd = Math.hypot(wp.x - v.x, wp.z - v.z); this.vorbit = Math.abs(ang) > 1.1 && wd < 16 && Math.abs(v.speed) < 9 ? (this.vorbit || 0) + dt : 0; }
    if (this.vorbit > 2.5 && !(this.vrev > 0)) { this.vorbit = 0; this.vrev = 1.6; stuckStats.vturn = (stuckStats.vturn || 0) + 1; }
    // stuck against something: back up and turn the other way
    this.vstuck = Math.abs(v.speed) < 1 && inp.throttle > 0.3 ? (this.vstuck || 0) + dt : 0;
    if (this.vstuck > 2.5) {
      // ran into something: remember where, back off, and find a way round it rather than trying the same line again
      const fx0 = -Math.sin(v.yaw), fz0 = -Math.cos(v.yaw);
      this.vavoid = (this.vavoid || []).filter(p => clock - p.t < 90); this.vavoid.push({ x: v.x + fx0 * 4, z: v.z + fz0 * 4, r: 5, t: clock });
      this.vrev = 1.8; this.vstuck = 0; this.vfail = (this.vfail || 0) + 1; stuckStats.vstuck++;
      this.vdetour = true;
    }
    // no way through: everyone out, the gunner stays on the gun
    if (this.vfail >= 4 && !this.order) { this.vfail = 0; this.dest = null; v.aiCd = clock + 90; return park(); }
    if (this.vfail >= 8) { this.vfail = 0; this.vavoid = []; this.vroute = null; } // a called-in 4x4 never gives up: start the route afresh
    if (this.vrev > 0) { this.vrev -= dt; inp.throttle = -1; inp.steer = ang > 0 ? -1 : 1; inp.brake = false; return; }
    if (this.vdetour && pathBudget > 0) {
      this.vdetour = false; pathBudget--;
      // a short searched path round the obstacle to a point further along the old route, then carry on with the rest of it
      const old = this.vroute, ahead = old ? alongRoute(old, v, 70) : dest;
      const avoid = this.vavoids();
      const path = vehiclePath(v.x, v.z, ahead.x, ahead.z, 2500, avoid);
      if (path) {
        let rest = [];
        if (old) { let k = old.i, best = 1e9; for (let i = old.i; i < old.pts.length; i++) { const d = Math.hypot(old.pts[i].x - ahead.x, old.pts[i].z - ahead.z); if (d < best) { best = d; k = i; } } rest = old.pts.slice(k + 1); }
        this.vroute = { pts: [...path, ...rest], i: 0, t: clock, tx: dest.x, tz: dest.z };
      } else this.vroute = null;
    }
    inp.steer = Math.max(-1, Math.min(1, ang * 1.6));
    // pick a sensible speed: fast on a straight road, slower off it, slow for bends, slower still near the destination or
    // when there's shooting, and ease off for anyone (or anything) right in front
    const onRoad = roadDist(v.x, v.z) < 4;
    let limit = onRoad ? 27 : 14;
    limit = Math.min(limit, Math.max(3, 27 - bend * 16), Math.max(3, 27 - Math.abs(ang) * 20)); // fast on straight roads, slow for bends // tight turns are slow, never a stop
    if (d < 90) limit = Math.min(limit, 4 + (d - dest.stop) * 0.2);
    if (td < 160) limit = Math.min(limit, 8);
    const fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw);
    for (const o of actors) {
      if (!o.alive || o.veh) continue; const rx = o.p.x - v.x, rz = o.p.z - v.z, ahead = rx * fx + rz * fz, side = Math.abs(rx * fz - rz * fx);
      if (ahead > 0 && ahead < 14 && side < 2.2 && o.team === v.team) {
        limit = Math.min(limit, ahead < 6 ? 0 : 3);
        // a teammate standing in the way is asked to step aside (to whichever side they're already nearer)
        if (o.ai && ahead < 10 && Math.abs(v.speed) < 3) { const sd = rx * fz - rz * fx >= 0 ? 1 : -1; o.ai.giveWay = { x: o.p.x + fz * sd * 4.5, z: o.p.z - fx * sd * 4.5, until: clock + 2.5 }; }
      }
    }
    let blk = null;
    for (const o of vehicles) { if (o === v) continue; const rx = o.x - v.x, rz = o.z - v.z, ahead = rx * fx + rz * fz, side = Math.abs(rx * fz - rz * fx); if (ahead > 0 && ahead < 16 && side < 3) { limit = Math.min(limit, ahead < 8 ? 0 : 3); if (ahead < 8) blk = o; } }
    // something has been sitting in the way for a while: back off and go round it
    this.vblock = limit <= 0 ? (this.vblock || 0) + dt : 0;
    if (limit <= 0) this.vwait = (this.vwait || 0) + dt;
    // something has been in the way for a while: a parked 4x4 gets driven round, anything else waited out then reversed from
    // (vehicles that block each other don't all give up at the same moment, so one of them gets clear first)
    if (this.vblock > 3 + ((v.id || 0) % 3) * 0.9) {
      this.vblock = 0;
      // nearly there and something's in the way (usually the rest of the convoy, already unloading): get out and walk
      if (!this.order && d < (dest.stop || 0) + 120) { stuckStats.vpart++; this.dest = null; v.aiCd = clock + 60; return park(); }
      this.vrev = 0.9 + Math.random() * 0.8;
      if (blk && Math.abs(blk.speed) < 2) {
        const h = blk.spec?.half, spot = { x: blk.x, z: blk.z, r: h ? (h.f + h.b) / 2 + 0.8 : 4, t: clock };
        (this.vavoid ||= []).push(spot); this.vdetour = true;
        if (!blk.alive || !blk.seats?.some(Boolean)) { blocked.push({ ...spot, v: blk }); if (blocked.length > 40) blocked.shift(); } // a wreck or an empty vehicle: every driver keeps clear of it
      } else this.vroute = null;
    }
    limit = Math.max(limit, this.vblock > 0 ? 0 : 2.5);
    inp.throttle = v.speed > limit ? 0 : Math.min(1, 0.35 + (limit - v.speed) * 0.25);
    inp.brake = v.speed > limit + 1.5;
  }

  // aim at whatever part of the target we can actually see
  aimPoint(t, eye) {
    hitSpheres(t, sph);
    const k = this.vis.get(t.id), h = sph[k ?? 1] || sph[1];
    const d = Math.hypot(t.p.x - eye.x, t.p.z - eye.z), w = wep(this.a), tof = d / (w.v0 * 0.85);
    return _v.set(h[0] + t.p.vx * tof, h[1], h[2] + t.p.vz * tof);
  }
  shoot(dt, t) {
    const a = this.a, w = wep(a), am = ammo(a), p = a.p;
    if (this.reactT > 0) { this.reactT -= dt; return; }
    const eye = eyePos(a, _e), d = Math.hypot(t.p.x - eye.x, t.p.z - eye.z);
    this.cool = (this.cool || 0) - dt; this.burstGap -= dt;
    if (this.burstGap > 0 || this.cool > 0 || am.mag <= 0) return;
    // aim error in metres at the target; large at first, settling over a few seconds
    const settle = 2.3 - Math.min(1, this.engageT / 3) * 1.5;
    const mv = 1 + Math.hypot(p.vx, p.vz) * 0.25 + Math.hypot(t.p.vx, t.p.vz) * 0.3;
    const st = p.stance === 'prone' ? 0.6 : p.stance === 'crouch' ? 0.8 : 1;
    const opt = OPTICS[w.optic].zoom > 2 ? 0.55 : 1;
    const errM = (0.22 + d * 0.0072 * opt) * settle * mv * st * (1 + a.supp * 2.4) * (a.armHurt ? 1.4 : 1) / aiCfg.skill;
    const g2 = () => (Math.random() + Math.random() + Math.random() - 1.5) / 1.5;
    if (this.burst <= 0) { this.err.x = g2() * errM; this.err.y = g2() * errM * 0.8; }
    const aim = this.aimPoint(t, eye);
    const side = _t.set(Math.cos(this.aimYaw), 0, -Math.sin(this.aimYaw));
    aim.addScaledVector(side, this.err.x + (Math.random() - .5) * errM * 0.35); aim.y += this.err.y + (Math.random() - .5) * errM * 0.3;
    const dir = aim.sub(eye); const dist = dir.length(); dir.normalize();
    dir.y += zeroFor(Math.max(25, Math.round(dist / 25) * 25), 0, w.v0, w.drag); dir.normalize();
    if (Math.abs(angDiff(yawTo(dir.x, dir.z), this.aimYaw)) > 0.2) return;
    const o = eye.clone().addScaledVector(dir, 0.6);
    const li = a.weps.findIndex(x => x.launcher);
    this.rocketCd = (this.rocketCd || 0);
    const tveh = t.veh?.v;
    if (li >= 0 && a.ammo[li].mag + a.ammo[li].reserve > 0 && clock > this.rocketCd && d > (tveh ? 14 : 30) && d < (tveh ? 300 : 230) && (tveh || t.p.stance !== 'stand' || Math.random() < 0.3)) {
      const L = a.weps[li];
      // aim low at a soldier so the blast catches them even on a near miss; at the middle of a vehicle; lead what's moving
      const tp = tveh ? { x: tveh.x, y: tveh.y + 0.9, z: tveh.z } : { x: t.p.x, y: t.p.y + (t.p.stance === 'prone' ? 0.15 : 0.45), z: t.p.z };
      const tvx = tveh ? -Math.sin(tveh.yaw) * tveh.speed : t.p.vx, tvz = tveh ? -Math.cos(tveh.yaw) * tveh.speed : t.p.vz;
      const rd = projAim(o, tp, L, tvx * 0.9, tvz * 0.9);
      const e = 0.012 / aiCfg.skill * (1 + a.supp); rd.x += (Math.random() - .5) * e; rd.y += (Math.random() - .5) * e * 0.6; rd.z += (Math.random() - .5) * e; rd.normalize();
      fireRocket(a, o.clone().addScaledVector(rd, 0.6), rd, L);
      const am2 = a.ammo[li]; if (am2.mag > 0) am2.mag--; else am2.reserve--;
      this.rocketCd = clock + 10 + Math.random() * 8; a.fireT = 1;
      const Lr = aiCfg.listener; if (Lr) { const ld = Math.hypot(Lr.x - o.x, Lr.z - o.z); sfx(L.cal.rocket ? 'rocket' : 'gl', { dist: Math.max(1, ld), delay: ld / 343, at: o, vol: Math.min(1, 60 / (30 + ld)) }); }
      this.cool = 1.2; return;
    }
    fireBullet(a, o, dir, w); am.mag--; a.fireT = 0.7;
    const mzl = o.clone().addScaledVector(dir, 0.4);
    if (w.flash > 0.2) puff(mzl.x, mzl.y, mzl.z, 0xffc070, 0.35 * w.flash, 0.06, 0, 0, 0, true, 0.5);
    const L = aiCfg.listener;
    if (L) { const ld = Math.hypot(L.x - o.x, L.z - o.z); sfx('shot', { cal: w.def.cal, wid: w.id, loud: w.loud, dist: Math.max(1, ld), delay: ld / 343, at: o, pistol: !!w.def.pistol }); }
    const mode = w.def.bolt ? 'bolt' : w.def.pump ? 'pump' : d > 90 ? 'tap' : 'burst';
    this.cool = 60 / w.rpm;
    if (mode === 'bolt') { this.cool = w.def.bolt + 0.5; this.burst = 0; }
    else if (mode === 'pump') this.cool = w.def.pump + 0.15;
    else if (mode === 'tap') this.cool = 0.35 + Math.random() * 0.45;
    else {
      if (this.burst <= 0) this.burst = w.id === 'l249' ? 6 + (Math.random() * 10 | 0) : 2 + (Math.random() * 4 | 0);
      this.burst--; if (this.burst <= 0) this.burstGap = 0.3 + Math.random() * 0.5;
    }
  }

  // small dodges for things the grid does not know about (other soldiers, corners)
  avoid(my, dt) {
    const p = this.a.p;
    if (this.avoidT > 0) { this.avoidT -= dt; return my + this.avoidSide; }
    const fx = -Math.sin(my), fz = -Math.cos(my);
    const cx = p.x + fx * 0.8, cz = p.z + fz * 0.8; // a square test first: with 128 soldiers this runs 16,000 times a frame
    for (const o of actors) { const ox = o.p.x - cx, oz = o.p.z - cz; if (ox > 0.7 || ox < -0.7 || oz > 0.7 || oz < -0.7) continue; if (o !== this.a && o.alive && ox * ox + oz * oz < 0.49) { this.avoidSide = 0.8; this.avoidT = 0.4; return my + 0.8; } }
    return my;
  }
  checkStuck(dt, d, my) {
    const s = this.stuck, p = this.a.p;
    // a fresh start after a break in walking (a fight, a reload, a new place to go)
    const tk = this.route ? this.route.tx * 7 + this.route.tz : 0;
    if (clock - (s.call ?? -9) > 1 || s.tk !== tk) { s.t = 0; s.x = p.x; s.z = p.z; s.lt = 0; s.lx = p.x; s.lz = p.z; s.lD = this.wantD; s.tk = tk; }
    s.call = clock; s.t += dt; s.lt += dt;
    if (p.vault || this.a.action) { s.t = 0; s.x = p.x; s.z = p.z; return; }
    // short: hardly moved in 1.5 s
    if (s.t > 1.5) {
      const moved = Math.hypot(p.x - s.x, p.z - s.z);
      s.t = 0; s.x = p.x; s.z = p.z;
      if (moved < 0.5 && d > 1) { this.blocked(my); s.lt = 0; s.lx = p.x; s.lz = p.z; s.lD = this.wantD; return; }
    }
    // long: moving, but 6 s on it's no nearer (going round in circles, sliding along a wall)
    if (s.lt > 6) {
      const moved = Math.hypot(p.x - s.lx, p.z - s.lz), D = this.wantD;
      if (moved < 3 && D > 10 && D > s.lD - 2) this.blocked(my);
      s.lt = 0; s.lx = p.x; s.lz = p.z; s.lD = D;
    }
  }
}

// where a bot driver takes the vehicle: Frontline attackers to the active point, defenders stay put;
// in TDM towards the nearest known enemy, or the middle of the area
function vehicleDest(a, br) {
  if (br.order) return br.order; // a 4x4 called in by the commander: drive it to the spot
  if (aiCfg.goalFor) { const g = aiCfg.goalFor(a, br); return g && g.push ? { x: g.x, z: g.z, stop: 65 } : null; }
  const k = br.knownThreat(); if (k) return { x: k.x, z: k.z, stop: 80 };
  const z = aiCfg.zone; if (z) { const cx = (z.x0 + z.x1) / 2, cz = (z.z0 + z.z1) / 2; return { x: cx, z: cz, stop: 45 }; }
  return null;
}
// send bots to man the team's vehicles: at the start a driver, gunner and a passenger each (no more than 60% of the team);
// later, an idle pair takes an empty one that's far from the fighting
export function crewVehicles(initial = false) {
  crewPass(initial, false);
  if (initial) crewPass(true, true); // then passengers, if there are bots to spare
}
function crewPass(initial, passengers) {
  const used = { A: 0, B: 0 }, bots = { A: 0, B: 0 };
  for (const a of actors) if (a.ai && a.alive) { bots[a.team]++; if (a.veh || a.ai.board) used[a.team]++; }
  for (const v of vehicles) {
    if (!v.alive || clock < (v.aiCd || 0) || v.opsSite) continue; // an Operations objective 4x4 stays where it is
    if (v.seats.some(s => s && !s.ai)) continue; // a person is in it: theirs to use
    if (!initial && v.seats[0]) continue;
    if (passengers && !v.seats[0] && !actors.some(a => a.ai?.board?.v === v && a.ai.board.seat === 0)) continue;
    const lead = actors.find(a => a.ai && a.alive && a.team === v.team);
    if (!lead) continue;
    const dest = vehicleDest(lead, lead.ai);
    if (!initial && (!dest || Math.hypot(dest.x - v.x, dest.z - v.z) < 150)) continue;
    const seats = passengers ? (dest ? [2, 3] : []) : !dest ? [1] : [0, 1];
    const crew = actors.filter(a => a.ai && a.alive && a.team === v.team && !a.veh && !a.jet && !a.ai.board && !a.ai.tVis && a.downed <= 0 && !a.leader && Math.hypot(a.p.x - v.x, a.p.z - v.z) < (initial ? 70 : 40))
      .sort((x, y) => Math.hypot(x.p.x - v.x, x.p.z - v.z) - Math.hypot(y.p.x - v.x, y.p.z - v.z));
    let k = 0;
    for (const s of seats) {
      if (v.seats[s] || actors.some(a => a.ai?.board?.v === v && a.ai.board.seat === s) || used[v.team] >= Math.max(2, Math.floor(bots[v.team] * 0.6))) continue;
      const b = crew[k++]; if (!b) break;
      b.ai.board = { v, seat: s, until: clock + 35 }; used[v.team]++;
    }
  }
}
// the point a given distance further along a vehicle route from where the vehicle is now
function alongRoute(R, v, dist) {
  const P = R.pts; let i = Math.min(R.i, P.length - 1), px = v.x, pz = v.z, left = dist;
  while (i < P.length) { const q = P[i], s = Math.hypot(q.x - px, q.z - pz); if (s >= left) return { x: px + (q.x - px) / s * left, z: pz + (q.z - pz) / s * left }; left -= s; px = q.x; pz = q.z; i++; }
  return P[P.length - 1];
}
// the point a given distance on along a list of route points, starting from p heading for point i
function pointAlong(P, i, p, dist) {
  let px = p.x, pz = p.z, left = dist; i = Math.min(i, P.length - 1);
  while (i < P.length) { const q = P[i], s = Math.hypot(q.x - px, q.z - pz); if (s >= left) return { x: px + (q.x - px) / s * left, z: pz + (q.z - pz) / s * left }; left -= s; px = q.x; pz = q.z; i++; }
  return P[P.length - 1];
}
// parked and moving vehicles near (x, z) as a row of circles each, for a soldier finding a way round them
function vehicleDiscs(x, z, R) {
  const out = [];
  for (const v of vehicles) {
    if (Math.abs(v.x - x) > R || Math.abs(v.z - z) > R) continue;
    const h = v.spec?.half; if (!h) { out.push({ x: v.x, z: v.z, r: 2.5 }); continue; }
    const sy = Math.sin(v.yaw), cy = Math.cos(v.yaw), r = h.x;
    for (let lz = -h.f + r; lz <= h.b - r + 0.01; lz += r) out.push({ x: v.x + sy * lz, z: v.z + cy * lz, r });
    if (h.f + h.b < 2 * r) out.push({ x: v.x, z: v.z, r });
  }
  return out;
}
const blocked = []; // wrecks and empty vehicles found blocking the way: { x, z, r, t, v }
export const stuckStats = { n: 0, local: 0, giveUp: 0, unreach: 0, vpart: 0, vstuck: 0 };
// how deadly a stretch of ground has been for this team, sampled along the way
function routeDanger(team, ax, az, bx, bz) { let s = 0; for (let k = 1; k <= 5; k++) { const t = k / 6; s += danger(team, ax + (bx - ax) * t, az + (bz - az) * t); } return s / 5; }
function engageRange(a) {
  const w = wep(a);
  if (w.cal.pellets) return 40;
  if (w.def.bolt || a.role === 'marksman') return 320;
  if (w.id === 'v45' || w.def.pistol) return 70;
  if (w.id === 'l249') return 170;
  return 130;
}
export function panOf(L, o) { const dx = o.x - L.x, dz = o.z - L.z, d = Math.hypot(dx, dz) || 1; return Math.max(-1, Math.min(1, (dx * Math.cos(L.yaw) - dz * Math.sin(L.yaw)) / d)); }
function at(a, delay = 0) { const L = aiCfg.listener; if (!L) return { delay, vol: 0 }; const d = Math.hypot(L.x - a.p.x, L.z - a.p.z); return { delay, vol: Math.max(0, 1 - d / 25), at: { x: a.p.x, y: a.p.y + 0.3, z: a.p.z }, cheap: true }; }
let perceiveBudget = 0, pathBudget = 0;
let crewT = 0;
const aboardAny = j => actors.some(o => o.ai && o.alive && o.p.ob?.j === j);
export function tickAI(dt) { clock += dt; learnTick(dt); if ((crewT -= dt) <= 0) { crewT = 8; crewVehicles(false); } tickBots(dt); }
// Who looks around this frame. Each soldier wants a look about 4 times a second; with 64 a side that's more than a frame
// can afford, so: as many looks as the soldier count needs (at least 4), never more than about 3 ms of them, and the
// next frame starts with whoever was turned away, so nobody is left blind at the end of the list. Routes the same way.
let rr = 0;
function tickBots(dt) {
  const n = actors.length; if (!n) return;
  let bots = 0; for (const a of actors) if (a.ai && a.alive) bots++;
  perceiveBudget = Math.max(4, Math.ceil(bots * dt / 0.25 * 1.05)); pathBudget = 1 + Math.floor(bots / 48);
  const t0 = performance.now(), start = rr % n; let denied = -1;
  for (let k = 0; k < n; k++) {
    const i = (start + k) % n, a = actors[i]; if (!a.ai || !a.alive) continue;
    navUse(a.p.x, a.p.z);
    try { a.ai.update(dt); } catch (e) { globalThis.__ccReport?.('soldier AI', e); a.ai.route = null; a.ai.board = null; }
    if (denied < 0 && a.ai.thinkT <= 0) denied = i; // wanted a look and didn't get one
    if (perceiveBudget > 0 && performance.now() - t0 > 3) perceiveBudget = 0;
  }
  rr = denied >= 0 ? denied : start + 1;
}
export function clearIntel() { intel.A.clear(); intel.B.clear(); expoCache.clear(); clock = 0; blocked.length = 0; }
export function aiClock() { return clock; }
// enemies your side has actually seen in the last few seconds (for the map)
export function seenEnemies(team, maxAge = 4) { const out = []; for (const [, o] of intel[team]) if (o.exact && clock - o.t < maxAge && o.e.alive) out.push(o); return out; }
