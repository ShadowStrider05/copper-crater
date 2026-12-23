// Player movement: walk, sprint, crouch, prone, slide, lean, jump, vault, mantle. Pure JS.
import { heightAt, normalAt, surfaceAt, WATER, PLAYX, PLAYZ } from './terrain.js';
import { groundAt, resolve, isFree, near, STEP_UP } from './collide.js';

export const R = 0.32;
export const STANCE = {
  stand:  { h: 1.80, eye: 1.64, speed: 4.1 },
  crouch: { h: 1.20, eye: 1.06, speed: 2.1 },
  prone:  { h: 0.55, eye: 0.34, speed: 0.85 },
};
const SPRINT = 6.6, ADS_MUL = 0.55, GRAV = 19, JUMP = 5.3;

export function makePlayer(x, z, yaw = 0) {
  return {
    x, y: heightAt(x, z), z, vx: 0, vy: 0, vz: 0, yaw, pitch: 0,
    stance: 'stand', h: 1.8, eye: 1.64, onGround: true, sprinting: false,
    stamina: 100, staminaWait: 0, slide: null, vault: null,
    lean: 0, leanBlocked: false, stepAcc: 0, inWater: 0, outOfBounds: 0, stanceT: 0, trans: null, dive: null, stanceBusy: false,
  };
}

// changing stance takes time: dropping to the ground or getting up from it is slow, crouching is quick
const TRANS = { 'stand>crouch': 0.32, 'crouch>stand': 0.36, 'crouch>prone': 0.7, 'prone>crouch': 0.75, 'stand>prone': 0.95, 'prone>stand': 1.1 };
function setStance(p, s, dur) {
  if (s === p.stance) return true;
  const need = STANCE[s].h;
  if (need > p.h + 0.01 && !isFree(p.x, p.z, R * 0.9, p.y + STEP_UP, p.y + need)) return false;
  const d = dur ?? TRANS[p.stance + '>' + s] ?? 0.4;
  p.trans = { t: 0, dur: d, h0: p.h, e0: p.eye, prone: s === 'prone' || p.stance === 'prone' };
  p.stance = s; p.stanceT = d; return true;
}

function startVault(p, ev) {
  // probe in the facing direction for an obstacle we can vault or climb
  const fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw);
  let best = null;
  for (let d = 0.35; d <= 1.1; d += 0.15) {
    const px = p.x + fx * d, pz = p.z + fz * d;
    for (const o of near(px - 0.1, pz - 0.1, px + 0.1, pz + 0.1)) {
      if (o.kind !== 'box' || o.noClimb) continue;
      if (px < o.x0 || px > o.x1 || pz < o.z0 || pz > o.z1) continue;
      const top = o.y1 - p.y;
      if (top < 0.35 || top > 2.15) continue;
      if (!best || o.y1 > best.o.y1) best = { o, d };
    }
    if (best) break;
  }
  if (!best) return false;
  const top = best.o.y1;
  if (!isFree(p.x, p.z, R * 0.8, top, top + 0.9)) return false; // no room above the obstacle at our spot
  // how deep is the obstacle along our facing direction?
  let depth = 0;
  for (let d = best.d; d < best.d + 3; d += 0.1) {
    const px = p.x + fx * d, pz = p.z + fz * d, g = groundAt(px, pz, top + 0.05, 0.05);
    if (g < top - 0.05) break;
    depth = d - best.d;
  }
  const rise = top - p.y;
  if (rise <= 1.3 && depth <= 1.2) {
    // vault over: land beyond
    const ld = best.d + depth + 0.7, lx = p.x + fx * ld, lz = p.z + fz * ld;
    const lg = groundAt(lx, lz, top + 0.5);
    if (lg < top + 0.3 && isFree(lx, lz, R * 0.9, lg + STEP_UP, lg + 1.2) && isFree((p.x + lx) / 2, (p.z + lz) / 2, R * 0.6, top + 0.05, top + 0.9)) {
      p.vault = { t: 0, dur: 0.5 + rise * 0.12, sx: p.x, sy: p.y, sz: p.z, tx: lx, ty: lg, tz: lz, peak: top + 0.35, kind: 'vault' };
      ev.push({ type: 'vault' }); return true;
    }
  }
  // mantle on top
  const md = best.d + 0.45, mx = p.x + fx * md, mz = p.z + fz * md;
  if (groundAt(mx, mz, top + 0.05) >= top - 0.05 && isFree(mx, mz, R * 0.9, top + 0.05, top + 1.25)) {
    p.vault = { t: 0, dur: 0.55 + rise * 0.22, sx: p.x, sy: p.y, sz: p.z, tx: mx, ty: top, tz: mz, peak: top + 0.25, kind: 'mantle' };
    if (!isFree(mx, mz, R * 0.9, top + STEP_UP, top + 1.8)) p.stance = 'crouch';
    ev.push({ type: 'mantle' }); return true;
  }
  return false;
}

export function updatePlayer(p, inp, dt) {
  const ev = [];
  // ---- vault / mantle animation
  if (p.vault) {
    const v = p.vault; v.t += dt; const k = Math.min(1, v.t / v.dur);
    const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
    p.x = v.sx + (v.tx - v.sx) * e; p.z = v.sz + (v.tz - v.sz) * e;
    const up = Math.min(1, k * 2.2);
    p.y = k < 0.55 ? v.sy + (v.peak - v.sy) * Math.sin(up * Math.PI / 2) : v.peak + (v.ty - v.peak) * ((k - 0.55) / 0.45);
    if (k >= 1) { p.y = v.ty; p.vault = null; p.vx = p.vz = p.vy = 0; p.onGround = true; ev.push({ type: 'land', speed: 2 }); }
    if (v.kind === 'vault' && p.stance === 'prone') p.stance = 'crouch';
    lerpHeight(p, dt); p.lean += (0 - p.lean) * Math.min(1, dt * 10);
    return ev;
  }

  if (inp.downed) { p.stance = 'prone'; p.slide = null; inp = { f: inp.f, b: inp.b, l: inp.l, r: inp.r, speedMul: 0.45 }; }
  // ---- stance input
  if (inp.pronePressed && !p.dive) {
    if (p.slide) p.slide = null;
    // sprinting: throw yourself forward onto the ground
    if (p.sprinting && p.onGround && p.stance === 'stand' && p.stamina > 10) {
      const sp = Math.hypot(p.vx, p.vz) || 1;
      p.dive = { t: 0, dx: p.vx / sp, dz: p.vz / sp, v: Math.max(5.5, sp * 0.95), landed: false };
      p.vy = 2.4; p.onGround = false; p.stamina -= 10; p.staminaWait = 0.8; p.sprinting = false;
      setStance(p, 'prone', 0.5); ev.push({ type: 'dive' });
    } else setStance(p, p.stance === 'prone' ? 'stand' : 'prone') || setStance(p, 'crouch');
  }
  // the dive: no control until you've hit the ground and slid to a stop
  if (p.dive) inp = { speedMul: 0 };
  p.stanceBusy = !!p.dive || (p.stanceT > 0.08 && !!p.trans?.prone);
  if (inp.crouchPressed) {
    if (p.sprinting && p.onGround && p.stance === 'stand' && Math.hypot(p.vx, p.vz) > 5 && p.stamina > 10) {
      const sp = Math.hypot(p.vx, p.vz);
      p.slide = { t: 0, dx: p.vx / sp, dz: p.vz / sp, v: Math.max(sp + 2.2, 8.4) };
      p.stance = 'crouch'; p.stamina -= 8; ev.push({ type: 'slide' });
    } else if (p.slide) { p.slide = null; }
    else setStance(p, p.stance === 'crouch' ? 'stand' : 'crouch');
  }
  if (inp.jumpPressed) {
    if (p.stance === 'prone') setStance(p, 'crouch');
    else if (p.onGround && !startVault(p, ev)) {
      if (p.stance === 'crouch') setStance(p, 'stand');
      else if (p.stamina > 8) { p.vy = JUMP; p.onGround = false; p.stamina -= 10; p.staminaWait = 0.8; ev.push({ type: 'jump' }); }
    }
    if (p.vault) { p.slide = null; return ev; }
  }

  // ---- wished movement
  let ix = (inp.r ? 1 : 0) - (inp.l ? 1 : 0), iz = (inp.b ? 1 : 0) - (inp.f ? 1 : 0);
  const il = Math.hypot(ix, iz); if (il > 0) { ix /= il; iz /= il; }
  // lying down you crawl forwards; shuffling sideways or back is much slower
  if (p.stance === 'prone') { ix *= 0.3; if (iz > 0) iz *= 0.55; }
  const s = Math.sin(p.yaw), c = Math.cos(p.yaw);
  let wx = ix * c + iz * s, wz = -ix * s + iz * c;

  p.sprinting = inp.sprint && !inp.noSprint && inp.f && !inp.ads && p.stance === 'stand' && p.stamina > (p.sprinting ? 0 : 12) && p.onGround && !p.slide;
  if (inp.sprint && inp.f && p.stance === 'crouch' && !p.slide && !inp.ads) { if (setStance(p, 'stand')) p.sprinting = p.stamina > 0; }
  let speed = p.sprinting ? SPRINT : STANCE[p.stance].speed;
  if (inp.ads && !p.sprinting) speed *= ADS_MUL;
  if (inp.walk) speed = Math.min(speed, 1.6);
  speed *= inp.speedMul ?? 1;
  if (p.stamina < 15 && !p.sprinting) speed *= 0.9;
  if (p.stanceBusy) speed *= 0.2; // getting down or up off the ground

  // water slows you down
  const depth = WATER - heightAt(p.x, p.z);
  p.inWater = depth > 0 ? depth : 0;
  if (depth > 0) speed *= Math.max(0.45, 1 - depth * 0.35);

  // steep terrain
  const n = normalAt(p.x, p.z);
  const onTerrain = p.y <= heightAt(p.x, p.z) + 0.05;
  if (onTerrain && n.y < 0.72) {
    const hl = Math.hypot(n.x, n.z) || 1, hx = n.x / hl, hz = n.z / hl;
    const into = wx * hx + wz * hz; // negative = moving uphill
    if (into < 0) { wx -= into * hx; wz -= into * hz; speed *= 0.5; }
  }

  // ---- stamina
  if (p.sprinting) { p.stamina = Math.max(0, p.stamina - 4.3 * dt); p.staminaWait = 1.0; }
  else if ((p.staminaWait -= dt) <= 0) p.stamina = Math.min(100, p.stamina + (p.stance === 'stand' ? 16 : 22) * dt);
  if (inp.holdingBreath) p.staminaWait = Math.max(p.staminaWait, 0.3);

  // ---- slide or normal velocity
  if (p.dive) {
    const dv = p.dive; dv.t += dt;
    if (!dv.landed && p.onGround && dv.t > 0.12) { dv.landed = true; ev.push({ type: 'diveland', speed: dv.v }); }
    if (dv.landed) dv.v = Math.max(0, dv.v - 14 * dt);
    p.vx = dv.dx * dv.v; p.vz = dv.dz * dv.v;
    if (dv.landed && dv.v <= 0.2) p.dive = null;
    if (dv.t > 1.6) p.dive = null;
  } else if (p.slide) {
    const sl = p.slide; sl.t += dt;
    const downhill = -(sl.dx * n.x + sl.dz * n.z); // positive when sliding uphill
    sl.v -= (3.6 + downhill * 14) * dt;
    p.vx = sl.dx * sl.v; p.vz = sl.dz * sl.v;
    // a little steering
    p.vx += wx * 1.2; p.vz += wz * 1.2;
    if (sl.t > 1.1 || sl.v < 2.8 || !p.onGround) { p.slide = null; if (inp.sprint && inp.f) setStance(p, 'stand'); }
  } else if (p.para === 2) {
    // under the canopy: chuteStep below sets the speed
  } else {
    const acc = p.onGround ? (p.stance === 'prone' ? 10 : 30) : 3;
    const tx = wx * speed, tz = wz * speed;
    p.vx += (tx - p.vx) * Math.min(1, acc * dt);
    p.vz += (tz - p.vz) * Math.min(1, acc * dt);
  }
  if (onTerrain && n.y < 0.62 && !p.slide) { p.vx += n.x * 9 * dt; p.vz += n.z * 9 * dt; } // too steep: slip

  // ---- integrate with collision (substeps)
  const sub = Math.max(1, Math.ceil(Math.hypot(p.vx, p.vz) * dt / 0.15));
  const sdt = dt / sub;
  const wasGround = p.onGround;
  for (let k = 0; k < sub; k++) {
    const pos = { x: p.x + p.vx * sdt, z: p.z + p.vz * sdt };
    resolve(pos, R, p.y, p.h);
    // stepping up onto a box edge: only if headroom
    p.x = pos.x; p.z = pos.z;
  }
  // bounds
  const ox = Math.abs(p.x) > PLAYX, oz = Math.abs(p.z) > PLAYZ;
  p.outOfBounds = (ox || oz) ? p.outOfBounds + dt : 0;
  p.x = Math.max(-PLAYX - 8, Math.min(PLAYX + 8, p.x)); p.z = Math.max(-PLAYZ - 8, Math.min(PLAYZ + 8, p.z));

  // vertical
  p.vy -= GRAV * dt;
  if (p.inWater > 0.6 && p.y < WATER + 1) p.vy = Math.max(p.vy, -3); // (in the water, not falling from high over it)
  // jumped out of an aircraft: free fall (p.para 1) until F opens the canopy (p.para 2), then about 5 m/s down;
  // the mouse steers it, W runs faster and S slows it (flaring)
  if (p.para === 2) {
    const spd = 7.5 + (inp.f ? 3 : 0) - (inp.b ? 4 : 0), tx = -Math.sin(p.yaw) * spd, tz = -Math.cos(p.yaw) * spd; p.chuteFwd = (inp.f ? 1 : 0) - (inp.b ? 1 : 0);
    p.vx += (tx - p.vx) * Math.min(1, dt * 0.9); p.vz += (tz - p.vz) * Math.min(1, dt * 0.9);
    const sink = -5.2 + (inp.b ? 1.4 : 0); p.vy += GRAV * dt; p.vy += (sink - p.vy) * Math.min(1, dt * 3); // the canopy holds it, not gravity
  } else if (p.para === 1) { p.vx *= 1 - dt * 0.12; p.vz *= 1 - dt * 0.12; p.vy = Math.max(p.vy, -54); }
  // ejected pilots: free fall, then the parachute opens 300 m up
  if (p.chute) { const gh = groundAt(p.x, p.z, p.y, R * 0.6); p.vy = Math.max(p.vy, p.y - gh > 300 ? -50 : -7); p.vx *= 1 - dt * 0.5; p.vz *= 1 - dt * 0.5; if (p.onGround) p.chute = false; }
  let ny = p.y + p.vy * dt;
  const g = groundAt(p.x, p.z, p.y, R * 0.6);
  if (ny <= g) {
    if (!p.onGround && (p.vy < -6 || p.para === 2)) ev.push({ type: 'land', speed: -p.vy, para: p.para || 0 });
    ny = g; p.vy = 0; p.onGround = true; p.para = 0;
  } else if (wasGround && p.vy <= 0 && p.y - g < 0.55 && !p.slide) {
    ny = g; p.vy = 0; p.onGround = true; // stick to slopes and steps going down
  } else if (p.slide && wasGround && p.y - g < 0.9) { ny = g; p.vy = 0; p.onGround = true; }
  else p.onGround = false;
  // ceiling
  if (p.vy > 0 && !isFree(p.x, p.z, R * 0.8, ny + p.h - 0.1, ny + p.h)) p.vy = 0, ny = p.y;
  p.y = ny;

  // ---- lean
  const want = (inp.leanR ? 1 : 0) - (inp.leanL ? 1 : 0);
  let target = p.sprinting || p.slide ? 0 : want;
  if (target !== 0) {
    const rx = Math.cos(p.yaw), rz = -Math.sin(p.yaw), off = target * 0.45;
    if (!isFree(p.x + rx * off, p.z + rz * off, 0.18, p.y + p.eye - 0.2, p.y + p.eye + 0.1)) target *= 0.25, p.leanBlocked = true;
    else p.leanBlocked = false;
  }
  p.lean += (target - p.lean) * Math.min(1, dt * 9);

  lerpHeight(p, dt);

  // ---- footsteps
  const hs = Math.hypot(p.vx, p.vz);
  if (p.onGround && hs > 0.6 && !p.slide) {
    p.stepAcc += hs * dt;
    const stride = p.stance === 'prone' ? 0.9 : p.sprinting ? 1.9 : 1.45;
    if (p.stepAcc > stride) { p.stepAcc = 0; ev.push({ type: 'step', surface: p.inWater > 0.05 ? 'water' : surfaceUnder(p), loud: p.sprinting ? 1 : p.stance === 'stand' ? 0.6 : 0.3 }); }
  }
  return ev;
}

function surfaceUnder(p) {
  if (p.y > heightAt(p.x, p.z) + 0.1) return 'wood';
  return surfaceAt(p.x, p.z);
}

function lerpHeight(p, dt) {
  const st = STANCE[p.stance], tr = p.trans;
  if (tr && !p.slide) {
    // eased: slow to start, quick in the middle, settling at the end
    tr.t += dt; const k = Math.min(1, tr.t / tr.dur), e = k * k * (3 - 2 * k);
    p.h = tr.h0 + (st.h - tr.h0) * e; p.eye = tr.e0 + (st.eye - tr.e0) * e;
    if (k >= 1) p.trans = null;
  } else {
    p.h += (st.h - p.h) * Math.min(1, dt * 10);
    p.eye += (st.eye - p.eye) * Math.min(1, dt * 10);
  }
  p.stanceT = Math.max(0, p.stanceT - dt);
}
