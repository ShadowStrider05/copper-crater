// Flying a jet yourself: the controls, the chase and cockpit cameras, the targeting pod and the green HUD.
import * as THREE from 'three';
import { scene, sky } from './world.js';
import { heightAt, WATER, PLAYX, PLAYZ } from './terrain.js';
import { SENSE, dropChaff, jets, shots, count, locked, lockNeed, gLocked, gunLead, instructor, leaveJet, dropFlares, startRearm, canRearm, bombSolution, groundHit, agl, fireMissile, dropBomb, jcfg, pilotGun, onOwnField, fieldOf, fireAGM, fireRocket, rocketStep, rocketImpact, WNAME, isBomb, isRocket, BOMBS, ROCKETS, firstOf } from './aircraft.js';
import { A10_EYE } from './a10model.js';
import { V22_EYE } from './v22model.js';
import { hoverish, fwdSpeed, aboard, agl as tiltAgl, ospreySteer } from './osprey.js';
import { sfx, jetEars } from './audio.js';
import { actors } from './actors.js';
import { vehicles } from './vehicles.js';

export const VIEW = { oKeys: (() => { try { return localStorage.getItem('ccOspreyKeys') !== '0'; } catch { return true; } })(), cockpit: false, pod: false, ir: false, zoomed: false, free: null, hidden: null, podYaw: 0, podPitch: -0.6, zoom: 1, aim: new THREE.Vector3(0, 0, -1), saved: null, rearmT: 0, ejectT: 0, hintT: 0, spiT: 0, lastR: false, warnT: 0, hold: null };
const ZOOMS = [2, 5, 12, 30];
const dirOf = (yaw, pitch, o = new THREE.Vector3()) => o.set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
export function enteredJet(P, j) {
  VIEW.pod = false; VIEW.rearmT = 0; VIEW.ejectT = 0; VIEW.hintT = 14;
  const f = new THREE.Vector3(0, 0, -1).applyQuaternion(j.q); P.yaw = Math.atan2(-f.x, -f.z); P.pitch = Math.max(-1.4, Math.min(1.4, Math.asin(Math.max(-1, Math.min(1, f.y)))));
}
// io: { kd(action), kp(action), mouseL, mouseR, firePressed, wheel, P, client, me, noUse }
// The weapon keys pick by kind: F-35A 1 gun, 2 AIM-120, 3 GBU-12. A-10C 1 gun, 2 AGM-65 (again: AIM-9X), 3 the bombs
// it carries (again: the next kind), 4 the rockets (again: the next kind).
// Keys are the player's jet key bindings (Settings): by default W/S nose down/up, A/D roll, Q/E rudder,
// Shift/Ctrl throttle (Ctrl at idle = brakes), Space drops a bomb, hold C to look around, B targeting pod,
// T thermal view in the pod, G gear, X flares, Z chaff, V cockpit, R rearm, F get out (hold in the air to eject),
// 1/2/3 weapon (1-4 pick a loadout while rearming). Mouse buttons stay fixed: click fires, right click zooms.
const key = a => jcfg.key?.(a) ?? a;
const WKEY = { gun: 'jGun', aim: 'jAim', agm: 'jAim', aim9: 'jAim9', ...Object.fromEntries(BOMBS.map(k => [k, 'jGbu'])), ...Object.fromEntries(ROCKETS.map(k => [k, 'jBomber'])) }, LOKEYS = ['jGun', 'jAim', 'jGbu', 'jBomber'];
function pick(j, k, again) { if (k === 'gun' || count(j, k)) { j.sel = k; return true; } if (!again) jcfg.msg(`No ${WNAME[k]}s left`, 1); return false; }
// the next kind of a group the jet still carries (pressing the key again steps through them)
function cycle(j, list, none) { const have = list.filter(k => count(j, k)); if (!have.length) { jcfg.msg(none, 1); return; } const i = have.indexOf(j.sel); j.sel = have[(i + 1) % have.length]; jcfg.msg(WNAME[j.sel], 0.8); }
export function jetControls(j, dt, io) {
  if (VIEW.hold) endHold(j);
  if (j.spec.tilt) return ospreyControls(j, dt, io);
  const { kd, kp, P } = io, c = j.ctl;
  if (VIEW.rearmT > 0) {
    VIEW.rearmT -= dt;
    const LO = Object.keys(j.spec.LO), i = LOKEYS.findIndex(a => kp(a)), lo = i >= 0 ? LO[i] : null;
    if (lo) { VIEW.rearmT = 0; if (io.client) jcfg.send?.({ t: 'jet', a: 'rearm', lo }); else if (startRearm(j, lo)) jcfg.msg(`Rearming · ${j.spec.LO[lo].name} · 10 s`, 2); }
  } else {
    if (kp('jGun')) j.sel = 'gun';
    if (kp('jAim')) pick(j, j.type === 'a10' ? 'agm' : 'aim');
    if (kp('jAim9')) { if (j.type === 'a10') pick(j, 'aim9'); else jcfg.msg('The F-35A carries AIM-120s: ' + key('jAim'), 1.2); }
    if (kp('jGbu')) { if (j.type === 'a10') cycle(j, BOMBS, 'No bombs left'); else pick(j, 'gbu'); }
    if (kp('jBomber') && j.type === 'a10') cycle(j, ROCKETS, 'No rockets left');
  }
  if (kp('jRearm')) { if (canRearm(j)) VIEW.rearmT = 8; else jcfg.msg(j.rearmT > 0 ? 'Rearming…' : onOwnField(j) ? 'Stop the jet to rearm' : 'Land at your own airfield and stop to rearm', 1.6); }
  // throttle
  const up = kd('jThrUp'), dn = kd('jThrDn');
  j.throttle = Math.max(0, Math.min(1, j.throttle + ((up ? 1 : 0) - (dn ? 1 : 0)) * 0.6 * dt));
  if (kp('jGear')) { if (j.onGround) jcfg.msg('The gear stays down on the ground', 1); else { j.gear = !j.gear; j.autoGear = j.gear; jcfg.msg(j.gear ? 'Gear down' : 'Gear up', 1); sfx('ui'); } }
  if (kp('jView')) VIEW.cockpit = !VIEW.cockpit;
  // countermeasures: hold to keep firing salvos (X flares for heat-seeking SAMs, Z chaff for radar missiles)
  for (const [code, kind, left] of [['jFlare', 'flare', 'flares'], ['jChaff', 'chaff', 'chaff']]) if (kd(code) && ((VIEW[kind + 'T'] = (VIEW[kind + 'T'] ?? 0) - dt) <= 0 || kp(code))) { VIEW[kind + 'T'] = 0.4; if (j[left] <= 0) { if (kp(code)) jcfg.msg(`No ${left} left`, 1); } else if (io.client) jcfg.send?.({ t: 'jet', a: kind }); else (kind === 'flare' ? dropFlares : dropChaff)(j); }
  if (kp('jPod')) togglePod(j, P);
  if (kp('jIr') && VIEW.pod) { VIEW.ir = !VIEW.ir; jcfg.msg(VIEW.ir ? 'Thermal view' : 'Daylight view', 1); }
  // right click: zoom in and out (in the pod: the next zoom step)
  if (io.mouseR && !VIEW.lastR) { if (VIEW.pod) VIEW.zoom = (VIEW.zoom + 1) % ZOOMS.length; else VIEW.zoomed = !VIEW.zoomed; }
  VIEW.lastR = io.mouseR;
  // hold C: look around; the jet keeps flying where it was going
  const free = kd('jLook') && !VIEW.pod;
  if (free && !VIEW.free) VIEW.free = { yaw: P.yaw, pitch: P.pitch };
  if (!free && VIEW.free) { P.yaw = VIEW.free.yaw; P.pitch = VIEW.free.pitch; VIEW.free = null; }
  if (VIEW.pod) podLook(j, P, io.wheel, dt, io.client);
  else { dirOf(VIEW.free ? VIEW.free.yaw : P.yaw, VIEW.free ? VIEW.free.pitch : P.pitch, VIEW.aim); if (j.spi && (VIEW.spiT -= dt) <= 0 && io.client) { VIEW.spiT = 0.3; jcfg.send?.({ t: 'jet', a: 'spi', spi: [j.spi.x, j.spi.y, j.spi.z] }); } }
  // the stick: the mouse steers (the jet turns to where you look); the keys fly it directly
  // mouse and keys together: the mouse steer (the instructor) plus whatever the keys add, eased so nothing twitches.
  // While a key is held its axis belongs to the key, and the mouse aim drifts along with the nose (it keeps any
  // mouse movement on top), so letting go doesn't snap the jet back.
  const m = instructor(j, VIEW.aim, {});
  const kpit = (kd('jUp') ? 1 : 0) - (kd('jDown') ? 1 : 0), krol = (kd('jRollR') ? 1 : 0) - (kd('jRollL') ? 1 : 0), kyaw = (kd('jYawR') ? 1 : 0) - (kd('jYawL') ? 1 : 0);
  const want = { pitch: kpit ? kpit : m.pitch, roll: krol ? krol : m.roll, yaw: kyaw ? kyaw : m.yaw };
  const ease = Math.min(1, dt * 14);
  for (const k of ['pitch', 'roll', 'yaw']) c[k] += (want[k] - c[k]) * ease;
  if ((kpit || krol || kyaw) && !VIEW.free && !VIEW.pod) {
    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(j.q), ny = Math.atan2(-f.x, -f.z), np = Math.max(-1.44, Math.min(1.44, Math.asin(Math.max(-1, Math.min(1, f.y)))));
    let dy = ny - (VIEW.lastNose?.y ?? ny); while (dy > Math.PI) dy -= 2 * Math.PI; while (dy < -Math.PI) dy += 2 * Math.PI;
    P.yaw += dy; P.pitch = Math.max(-1.44, Math.min(1.44, P.pitch + (np - (VIEW.lastNose?.p ?? np))));
    // and settle onto the nose so the keys aren't fought once you let go
    let ey = ny - P.yaw; while (ey > Math.PI) ey -= 2 * Math.PI; while (ey < -Math.PI) ey += 2 * Math.PI; const kk = Math.min(1, dt * 3); P.yaw += ey * kk; P.pitch += (np - P.pitch) * kk;
  }
  { const f = new THREE.Vector3(0, 0, -1).applyQuaternion(j.q); VIEW.lastNose = { y: Math.atan2(-f.x, -f.z), p: Math.asin(Math.max(-1, Math.min(1, f.y))) }; }
  if (j.onGround) {
    c.yaw = (kd('jRollR') || kd('jYawR') ? 1 : 0) - (kd('jRollL') || kd('jYawL') ? 1 : 0); c.roll = 0;
    c.pitch = j.vel.length() > 70 ? (kd('jUp') ? 1 : kd('jDown') ? 0 : VIEW.aim.y > 0.05 ? 1 : 0) : 0;
  }
  c.brake = dn && j.throttle <= 0.001;
  // weapons: click fires the gun or a missile; Space drops a bomb whatever is picked
  pilotGun(j, dt, j.sel === 'gun' && io.mouseL && !(VIEW.rearmT > 0), io.client);
  // the Maverick's seeker takes what the pod is locked on
  j.podLock = VIEW.podLock;
  if (isRocket(j.sel) && count(j, j.sel) && rocketStep(j, dt, io.mouseL && !VIEW.pod && !(VIEW.rearmT > 0))) { if (io.client) jcfg.send?.({ t: 'jet', a: 'rk', k: j.sel }); else fireRocket(j, j.sel); }
  if (io.firePressed && VIEW.pod) podLockToggle(j, io.client);
  else if (io.firePressed) {
    if (j.sel === 'aim' || j.sel === 'aim9') { const heat = j.sel === 'aim9'; if (!count(j, j.sel)) jcfg.msg(`No ${WNAME[j.sel]}s left`, 1); else if (!locked(j)) jcfg.msg(heat ? 'No tone: put an enemy jet in the air in front of the nose, 200 m to 5 km away' : 'No lock: keep an enemy jet in front of you', 1.2); else if (io.client) jcfg.send?.({ t: 'jet', a: 'aim', id: j.lock.id, heat: heat ? 1 : 0 }); else fireMissile(j, j.lock, null, heat); }
    if (isBomb(j.sel)) releaseBomb(j, io.client);
    if (j.sel === 'agm') launchAGM(j, io.client);
  }
  if (kp('jBomb')) { if (j.sel === 'agm' && VIEW.pod) launchAGM(j, io.client); else releaseBomb(j, io.client); }
  // out: stopped on the ground; in the air hold the key to eject
  if (kd('jOut') && !io.noUse) {
    if (j.onGround && j.vel.length() < 3) { if (kp('jOut')) return io.client ? (jcfg.send?.({ t: 'jet', a: 'out' }), 'out') : (leaveJet(io.me, 'out'), 'out'); }
    else if ((VIEW.ejectT += dt) > 0.8) { VIEW.ejectT = 0; if (io.client) jcfg.send?.({ t: 'jet', a: 'eject' }); else leaveJet(io.me, 'eject'); return 'eject'; }
  } else VIEW.ejectT = 0;
  return null;
}
// A screen is open (the map, the pause menu, the command screen, the scoreboard…) and nobody has their hands on the
// controls: the aircraft flies itself the way it was going, so it never stalls or drops out of the sky while you look
// away. Jets: wings level on the heading they were flying, at the height they were at (climbing over hills ahead),
// at least the speed they need, and turning back before the edge of the map. The Osprey: with the rotors up it holds
// a hover, as letting go of the stick does; on the wing it flies on like a jet. The view goes with the nose, so
// closing the screen carries on from there instead of swinging back to where the mouse last pointed.
const _hf = new THREE.Vector3(), _ha = new THREE.Vector3(), _hr = new THREE.Vector3(), _hu = new THREE.Vector3();
export function holdFlight(j, dt, P) {
  const c = j.ctl, tilt = !!j.spec.tilt;
  if (VIEW.free) { P.yaw = VIEW.free.yaw; P.pitch = VIEW.free.pitch; VIEW.free = null; }
  VIEW.ejectT = 0; c.brake = false;
  if (j.onGround) { // rolling or parked: hands off the stick, the engines as they were
    if (tilt) { c.fwd = c.side = c.yaw = c.up = c.pitch = c.roll = 0; } else { c.pitch = c.roll = c.yaw = 0; c.brake = j.throttle < 0.05; }
    VIEW.hold = { j, ground: true }; return null;
  }
  const f = _hf.set(0, 0, -1).applyQuaternion(j.q), sp = j.vel.length();
  let H = VIEW.hold;
  if (!H || H.j !== j || H.ground) {
    // the heading it was flying (along its flight path; slow or hovering: where the nose points)
    const hx = sp > 20 && !(tilt && hoverish(j) >= 0.5) ? j.vel.x : f.x, hz = sp > 20 && !(tilt && hoverish(j) >= 0.5) ? j.vel.z : f.z;
    H = VIEW.hold = { j, yaw: tilt && hoverish(j) >= 0.5 ? j.yawA : Math.atan2(-hx, -hz), y: j.y, auto: false, s0: sp, min: sp, n: 0, t0: performance.now() };
    // the Osprey with its rotors up and next to no speed: its own hover hold does it (switched off again when the
    // screen closes); moving, it carries on at the speed it had (the hover hold would have brought it to a stop)
    if (tilt && hoverish(j) >= 0.5) {
      const vf = fwdSpeed(j);
      if (Math.abs(vf) < 8) { if (!j.hold) { j.hold = true; j.holdY = j.y; H.auto = true; } }
      else { H.heli = true; H.vf = vf; H.nac = j.nacT; }
    }
  }
  H.n++; H.min = Math.min(H.min, sp);
  if (tilt && H.heli && !j.hold) {
    // rotors up, flying forward: hold the heading, the speed and the height (clear of the ground ahead)
    const cl = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
    const cy = Math.cos(j.yawA), sy = Math.sin(j.yawA), vf = -(j.vel.x * sy + j.vel.z * cy), vs = j.vel.x * cy - j.vel.z * sy;
    const hx = -sy, hz = -cy;
    let hi = Math.max(heightAt(j.x, j.z), WATER);
    for (let s = 60; s <= Math.max(400, Math.abs(vf) * 10); s += 60) hi = Math.max(hi, heightAt(j.x + hx * s, j.z + hz * s));
    if (H.y < hi + 50) H.y = hi + 50;
    const edge = 1500;
    if ((Math.abs(j.x) > PLAYX - edge || Math.abs(j.z) > PLAYZ - edge) && (hx * j.x + hz * j.z) > 0) H.yaw = Math.atan2(j.x, j.z);
    H.iv = cl((H.iv || 0) + (H.vf - vf) * 0.02 * dt, -0.6, 0.6); // a little integral so the speed actually holds
    const want = { fwd: cl((H.vf - vf) * 0.12 + H.iv + (H.vf > 0 ? 0.15 : -0.15), -1, 1), side: cl(-vs * 0.2, -1, 1), up: cl((H.y - j.y) * 0.1, -0.7, 1), yaw: cl(-wrapA(H.yaw - j.yawA) * 1.3, -1, 1), pitch: 0, roll: 0 };
    const ease = Math.min(1, dt * 10); for (const k of ['fwd', 'side', 'up', 'yaw', 'pitch', 'roll']) c[k] = (c[k] || 0) + (want[k] - (c[k] || 0)) * ease;
    j.nacT = H.nac;
    if (!VIEW.pod) { P.yaw = j.yawA; } VIEW.lastYaw = j.yawA; return null;
  }
  if (tilt && j.hold) { // hovering on the hold: tiltFly's autopilot flies it; the view stays with the nose
    if (!VIEW.pod) P.yaw = j.yawA; VIEW.lastYaw = j.yawA; return null;
  }
  // turn back before the edge of the map (bounds: aircraft past it are lost)
  const edge = 1500, out = Math.abs(j.x) > PLAYX - edge || Math.abs(j.z) > PLAYZ - edge;
  if (out && (-Math.sin(H.yaw) * j.x - Math.cos(H.yaw) * j.z) > 0) H.yaw = Math.atan2(j.x, j.z); // head for the middle
  // the height: as it was, but well clear of the ground ahead
  const hx = -Math.sin(H.yaw), hz = -Math.cos(H.yaw), look = Math.max(800, sp * 12);
  let hi = Math.max(heightAt(j.x, j.z), WATER);
  for (let s = 100; s <= look; s += 100) hi = Math.max(hi, heightAt(j.x + hx * s, j.z + hz * s));
  const clear = tilt ? 90 : 150, floor = hi + clear;
  if (H.y < floor) H.y = floor;
  // climb as steeply as the ground ahead needs (more when it's close), but only as steeply as the speed allows
  let want = (H.y - j.y) / 700;
  for (let s = 100; s <= look; s += 100) want = Math.max(want, (heightAt(j.x + hx * s, j.z + hz * s) + clear - j.y) / s * 1.3);
  const agl = j.y - Math.max(heightAt(j.x, j.z), WATER);
  if (agl < clear) want = Math.max(want, 0.3);
  const top = tilt ? 0.25 : sp > j.spec.stall * 2 ? 0.55 : sp > j.spec.stall * 1.5 ? 0.3 : 0.08;
  const aim = _ha.set(hx, Math.max(-0.12, Math.min(top, want)), hz).normalize();
  VIEW.aim.copy(aim);
  if (!VIEW.pod) { P.yaw = H.yaw; P.pitch = Math.asin(aim.y); }
  if (tilt) {
    // on the wing: steer like a jet, keep the nacelles where they are, and keep it fast enough for the wing
    const m = ospreySteer(j, aim, {}), want = { fwd: 0, side: 0, up: fwdSpeed(j) < 72 ? 1 : 0, yaw: m.yaw, pitch: m.pitch, roll: m.roll };
    const ease = Math.min(1, dt * 10); for (const k of ['fwd', 'side', 'up', 'yaw', 'pitch', 'roll']) c[k] = (c[k] || 0) + (want[k] - (c[k] || 0)) * ease;
    VIEW.lastYaw = j.yawA; return null;
  }
  const m = instructor(j, aim, {}), ease = Math.min(1, dt * 14);
  // sinking towards the ground: wings level and pull, whatever else it was doing
  if (j.vel.y < -3 && agl / -j.vel.y < 7) {
    const r = _hr.set(1, 0, 0).applyQuaternion(j.q), u = _hu.set(0, 1, 0).applyQuaternion(j.q), bank = Math.atan2(-r.y, u.y);
    m.roll = Math.max(-1, Math.min(1, -bank * 2.5)); m.pitch = Math.abs(bank) < 1.2 ? 1 : 0; m.yaw = 0;
  }
  for (const k of ['pitch', 'roll', 'yaw']) c[k] += (m[k] - c[k]) * ease;
  // the throttle: never below a steady cruise while nobody flies it (a jet left at idle bleeds speed until it
  // stalls), and full power when it's getting slow, until it's safely fast again
  const cruise = j.type === 'a10' ? 0.9 : 0.8;
  if (sp < j.spec.stall * 1.6) j.throttle = Math.min(1, j.throttle + dt * 0.8);
  else if (j.throttle < cruise) j.throttle = Math.min(cruise, j.throttle + dt * 0.5);
  VIEW.lastNose = { y: Math.atan2(-f.x, -f.z), p: Math.asin(Math.max(-1, Math.min(1, f.y))) };
  return null;
}
// the screen has closed: hands back on the controls
// a short record of the last few times an aircraft flew itself while a screen was open (shown under Support, so a
// report of trouble can say what happened)
export function holdLog() { try { return JSON.parse(localStorage.getItem('cc-holdlog') || '[]'); } catch { return []; } }
function logHold(H, j, how) {
  if (!H || H.ground || !H.n) return;
  try { const l = holdLog(); l.unshift({ a: j.spec.name, s0: Math.round(H.s0), min: Math.round(H.min), s1: Math.round(j.vel.length()), sec: Math.round((performance.now() - H.t0) / 1000), stall: H.min < j.spec.stall && !(j.spec.tilt && hoverish(j) >= 0.5), how }); localStorage.setItem('cc-holdlog', JSON.stringify(l.slice(0, 5))); } catch {}
}
function endHold(j) {
  const H = VIEW.hold; VIEW.hold = null; logHold(H, j, 'ok');
  if (H && H.auto && H.j === j && j.spec.tilt) j.hold = false;
}
function launchAGM(j, client) {
  if (!count(j, 'agm')) { jcfg.msg('No Mavericks left · land at your airfield and rearm', 1.4); return; }
  if (!gLocked(j)) { jcfg.msg(`No lock: put the nose on an enemy vehicle, or lock one with the targeting pod (${key('jPod')})`, 1.6); return; }
  const g = j.glock;
  if (client) jcfg.send?.({ t: 'jet', a: 'agm', vid: g.v ? g.v.id : 0, p: g.p ? [g.p.x, g.p.y, g.p.z] : null }); else fireAGM(j, g);
  jcfg.msg(g.v ? 'Rifle · Maverick tracking the vehicle' : 'Rifle · Maverick on the spot', 1.4);
}
function releaseBomb(j, client) {
  const k = isBomb(j.sel) && count(j, j.sel) ? j.sel : firstOf(j, BOMBS);
  if (!k) { jcfg.msg('No bombs left · land at your airfield and rearm', 1.4); return; }
  if (j.onGround) return;
  if (client) jcfg.send?.({ t: 'jet', a: 'bomb', k, spi: j.spi ? [j.spi.x, j.spi.y, j.spi.z] : null }); else dropBomb(j, k);
  jcfg.msg(k === 'gbu' ? (j.spi ? 'Bomb away · keep the laser on the target' : 'Bomb away (unguided)') : k === 'gbu38' || k === 'cbu103' ? (j.spi ? `${WNAME[k]} away · GPS to the pod's spot` : `${WNAME[k]} away (no spot: unguided)`) : k === 'mk82' ? 'Bomb away · airburst' : 'CBU away', 1.4);
}
function togglePod(j, P) {
  VIEW.pod = !VIEW.pod;
  if (VIEW.pod) {
    VIEW.saved = { yaw: P.yaw, pitch: P.pitch };
    if (j.spi) aimPodAt(j, j.spi); else { const f = new THREE.Vector3(0, 0, -1).applyQuaternion(j.q); VIEW.podYaw = Math.atan2(-f.x, -f.z); VIEW.podPitch = -0.5; }
    P.yaw = 0; P.pitch = 0; VIEW.zoom = Math.max(1, VIEW.zoom);
  } else if (VIEW.saved) { P.yaw = VIEW.saved.yaw; P.pitch = VIEW.saved.pitch; }
}
function aimPodAt(j, s) { const e = podEye(j), dx = s.x - e.x, dy = s.y - e.y, dz = s.z - e.z; VIEW.podYaw = Math.atan2(-dx, -dz); VIEW.podPitch = Math.atan2(dy, Math.hypot(dx, dz)); }
// left click in the pod: lock the laser. On a vehicle or a soldier it tracks them (the bomb follows); anywhere
// else it holds that spot. Click again to unlock and move the crosshair.
function podLockToggle(j, client) {
  if (VIEW.podLock) { VIEW.podLock = null; jcfg.msg('Pod unlocked', 1); return; }
  if (!j.spi) { jcfg.msg('Point the pod at the ground first', 1.2); return; }
  const s = j.spi; let ref = null, bd = 25;
  for (const v of vehicles) if (v.alive) { const d = Math.hypot(v.x - s.x, v.z - s.z); if (d < bd) { bd = d; ref = { v }; } }
  if (!ref) { bd = 10; for (const a of actors) if (a.alive && !a.jet && !a.veh) { const d = Math.hypot(a.p.x - s.x, a.p.z - s.z); if (d < bd) { bd = d; ref = { a }; } } }
  VIEW.podLock = ref || { spot: true };
  jcfg.msg(ref?.v ? 'Locked: tracking the vehicle' : ref?.a ? 'Locked: tracking the soldier' : 'Locked on the spot', 1.4);
  sendSpi(j, client, true);
}
function sendSpi(j, client, now) { if (client && (now || (VIEW.spiT -= 1 / 60) <= 0)) { VIEW.spiT = 0.15; jcfg.send?.({ t: 'jet', a: 'spi', spi: j.spi ? [j.spi.x, j.spi.y, j.spi.z] : null }); } }
function podLook(j, P, wheel, dt, client) {
  if (wheel) VIEW.zoom = Math.max(0, Math.min(ZOOMS.length - 1, VIEW.zoom + (wheel < 0 ? 1 : -1)));
  const L = VIEW.podLock;
  if (L) {
    // locked: the mouse does nothing; the pod stays on the spot or follows what it tracks
    P.yaw = 0; P.pitch = 0;
    const t = L.v ? (L.v.alive ? { x: L.v.x, y: L.v.y + 1, z: L.v.z } : null) : L.a ? (L.a.alive ? { x: L.a.p.x, y: L.a.p.y + 0.9, z: L.a.p.z } : null) : null;
    if (t) { j.spi = new THREE.Vector3(t.x, t.y, t.z); if ((VIEW.spiT -= dt) <= 0 && client) { VIEW.spiT = 0.15; jcfg.send?.({ t: 'jet', a: 'spi', spi: [t.x, t.y, t.z] }); } }
    else if (L.v || L.a) { L.v = L.a = null; L.spot = true; } // it's gone: hold where it was
    if (j.spi) aimPodAt(j, j.spi);
    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(j.q); VIEW.aim.set(f.x, Math.max(-0.2, Math.min(0.2, f.y * 0.5)), f.z).normalize();
    return;
  }
  P.yaw *= 0.6; P.pitch *= 0.6; // finer slewing through the pod
  const moved = Math.abs(P.yaw) + Math.abs(P.pitch) > 1e-5;
  if (wheel) VIEW.zoom = Math.max(0, Math.min(ZOOMS.length - 1, VIEW.zoom + (wheel < 0 ? 1 : -1)));
  if (moved || !j.spi) {
    VIEW.podYaw += P.yaw; VIEW.podPitch = Math.max(-1.55, Math.min(0.2, VIEW.podPitch + P.pitch)); P.yaw = 0; P.pitch = 0;
    const o = podEye(j), d = dirOf(VIEW.podYaw, VIEW.podPitch);
    const hit = groundHit(o, d); j.spi = hit;
    if (client && (VIEW.spiT -= dt) <= 0) { VIEW.spiT = 0.2; jcfg.send?.({ t: 'jet', a: 'spi', spi: hit ? [hit.x, hit.y, hit.z] : null }); }
  } else aimPodAt(j, j.spi); // ground-stabilised: the pod stays on its spot as the jet flies on
  // the jet holds its heading while you look through the pod
  const f = new THREE.Vector3(0, 0, -1).applyQuaternion(j.q); VIEW.aim.set(f.x, Math.max(-0.2, Math.min(0.2, f.y * 0.5)), f.z).normalize();
}
const podEye = j => new THREE.Vector3(0, -1.4, -3).applyQuaternion(j.q).add(new THREE.Vector3(j.x, j.y, j.z));
// the Osprey: its own keys (Settings: MV-22B Osprey). Rotors up it flies like a helicopter, down like a jet; see osprey.js
const wrapA = a => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
function ospreyControls(j, dt, io) {
  const { kd, kp, P } = io, c = j.ctl, h = hoverish(j);
  // nacelles: hold a key (or turn the wheel) to tilt them; they stop where you let go
  const nf = kd('oNacF'), nb = kd('oNacB');
  if (nf) j.nacT = Math.max(0, j.nac - 6); else if (nb) j.nacT = Math.min(90, j.nac + 6); else if (VIEW.nacKey) j.nacT = j.nac;
  VIEW.nacKey = nf || nb;
  if (io.wheel && !VIEW.free) j.nacT = Math.max(0, Math.min(90, (VIEW.nacKey ? j.nac : j.nacT) + (io.wheel > 0 ? -15 : 15)));
  if (j.onGround && j.nacT < 60) { j.nacT = 60; if (nf || io.wheel > 0) jcfg.msg('On the ground the nacelles stay above 60°: the rotors would hit it', 1.4); }
  if (kp('oHover')) { j.hold = !j.hold; if (j.hold) j.holdY = j.y; jcfg.msg(j.hold ? `Hover hold: slowing to a hover · ${key('oOut')} to leave the seat` : 'Hover hold off', 1.6); sfx('ui'); }
  if (kp('oRamp')) { const opening = !j.rampOpen; if (io.client) jcfg.send?.({ t: 'jet', a: 'ramp' }); else j.rampOpen = opening; jcfg.msg(opening ? 'Ramp going down' : 'Ramp going up', 1.2); sfx('ui'); }
  if (kp('oView')) VIEW.cockpit = !VIEW.cockpit;
  if (kp('oKeys')) { VIEW.oKeys = VIEW.oKeys === false; try { localStorage.setItem('ccOspreyKeys', VIEW.oKeys ? '1' : '0'); } catch { /* private mode */ } }
  for (const [code, kind, left] of [['oFlare', 'flare', 'flares'], ['oChaff', 'chaff', 'chaff']]) if (kd(code) && ((VIEW[kind + 'T'] = (VIEW[kind + 'T'] ?? 0) - dt) <= 0 || kp(code))) { VIEW[kind + 'T'] = 0.4; if (j[left] <= 0) { if (kp(code)) jcfg.msg(`No ${left} left`, 1); } else if (io.client) jcfg.send?.({ t: 'jet', a: kind }); else if (kind === 'chaff') dropChaff(j); else dropFlares(j); }
  // the two 30 mm gun pods under the nose: left click (they point where the nose points)
  pilotGun(j, dt, io.mouseL && !VIEW.free);
  if (io.mouseR && !VIEW.lastR) VIEW.zoomed = !VIEW.zoomed; VIEW.lastR = io.mouseR;
  // hold C: look around without steering
  const free = kd('oLook');
  if (free && !VIEW.free) VIEW.free = { yaw: P.yaw, pitch: P.pitch };
  if (!free && VIEW.free) { P.yaw = VIEW.free.yaw; P.pitch = VIEW.free.pitch; VIEW.free = null; }
  dirOf(VIEW.free ? VIEW.free.yaw : P.yaw, VIEW.free ? VIEW.free.pitch : P.pitch, VIEW.aim);
  const kf = (kd('oFwd') ? 1 : 0) - (kd('oBack') ? 1 : 0), ks = (kd('oRight') ? 1 : 0) - (kd('oLeft') ? 1 : 0), ky = (kd('oYawR') ? 1 : 0) - (kd('oYawL') ? 1 : 0), ku = (kd('oUp') ? 1 : 0) - (kd('oDown') ? 1 : 0);
  if (j.hold && (kf || ks || ku || ky)) { j.hold = false; jcfg.msg('Hover hold off', 1); }
  if (!j.hold) {
    const lookYaw = VIEW.free ? VIEW.free.yaw : P.yaw, err = wrapA(lookYaw - j.yawA);
    const m = ospreySteer(j, VIEW.aim, {});
    const want = { fwd: kf, side: ks, up: ku, yaw: ky ? ky : h > 0.5 ? Math.max(-1, Math.min(1, -err * 2.4)) : m.yaw, pitch: kf ? -kf : m.pitch, roll: ks ? ks : m.roll };
    const ease = Math.min(1, dt * 10); for (const k of ['fwd', 'side', 'up', 'yaw', 'pitch', 'roll']) c[k] = (c[k] || 0) + (want[k] - (c[k] || 0)) * ease;
  }
  // keys turning it drag the view along with the nose, so letting go doesn't turn it back
  if ((ky || (h < 0.5 && (kf || ks))) && !VIEW.free) { const d = wrapA(j.yawA - (VIEW.lastYaw ?? j.yawA)); P.yaw += d; }
  VIEW.lastYaw = j.yawA;
  // out of the seat (stand up behind it; in the air the autopilot holds a hover)
  if (kp('oOut') && !io.noUse) { if (io.client) jcfg.send?.({ t: 'jet', a: 'out' }); else leaveJet(io.me, 'out'); return 'out'; }
  return null;
}

// ---------- cameras
const cam = new THREE.Vector3(); let camInit = false, shake = 0;
const fog0 = { near: 0, far: 0 };
// late: placed again after the jets move this frame, so the view sits on the jet, not where it was a frame ago
export function jetCamera(j, camera, P, dt, baseFov, late = false) {
  if (!fog0.far && scene.fog) { fog0.near = scene.fog.near; fog0.far = scene.fog.far; }
  if (camera.far !== 16000) { camera.far = 16000; camera.updateProjectionMatrix(); }
  const alt = Math.max(0, j.y - Math.max(heightAt(j.x, j.z), WATER));
  if (scene.fog) { scene.fog.near = fog0.near + alt * 1.6; scene.fog.far = fog0.far + alt * 3.2; }
  if (!late) { shake = Math.max(0, shake - dt * 3); if (j.firing) shake = Math.min(1, shake + dt * 8); }
  const sh = shake * 0.004, rx = (Math.random() - .5) * sh, ry = (Math.random() - .5) * sh;
  let fov = baseFov;
  if (VIEW.pod) {
    camera.position.copy(podEye(j)); camera.rotation.set(VIEW.podPitch, VIEW.podYaw, 0); fov = baseFov / ZOOMS[VIEW.zoom];
  } else if (VIEW.cockpit) {
    const model = j.spec.cockpit === 'model'; // the A-10's and the Osprey's cockpits are modelled; the F-35A's is a photo
    (j.spec.tilt ? camera.position.copy(V22_EYE) : model ? camera.position.copy(A10_EYE) : camera.position.set(0, 1.28, -4.85)).applyQuaternion(j.q).add(new THREE.Vector3(j.x, j.y, j.z));
    camera.quaternion.copy(j.q);
    if (VIEW.free) { let dy = P.yaw - VIEW.free.yaw; while (dy > Math.PI) dy -= 2 * Math.PI; while (dy < -Math.PI) dy += 2 * Math.PI; camera.rotateY(Math.max(-2.6, Math.min(2.6, dy))); camera.rotateX(Math.max(-0.9, Math.min(1.2, P.pitch - VIEW.free.pitch))); }
    camera.rotateX((j.spec.tilt ? -0.13 : model ? -0.02 : 0.1) + rx); camera.rotateY(ry);
    fov = baseFov + 10;
  } else {
    const a = dirOf(P.yaw, P.pitch), far = j.spec.tilt ? 36 : 26, want = new THREE.Vector3(j.x, j.y, j.z).addScaledVector(a, -far).add(new THREE.Vector3(0, j.spec.tilt ? 8 : 5.5, 0));
    want.y = Math.max(want.y, heightAt(want.x, want.z) + 2);
    if (!camInit) { cam.copy(want); camInit = true; } else if (late && VIEW.camJ) cam.add(new THREE.Vector3(j.x - VIEW.camJ.x, j.y - VIEW.camJ.y, j.z - VIEW.camJ.z)); else cam.lerp(want, Math.min(1, dt * 12));
    camera.position.copy(cam); camera.rotation.set(P.pitch - 0.08 + rx, P.yaw + ry, 0);
    fov = baseFov + Math.min(12, j.vel.length() * 0.03);
  }
  VIEW.camJ = { x: j.x, y: j.y, z: j.z };
  if (late) return;
  if (VIEW.zoomed && !VIEW.pod) fov = fov / 2.6;
  // in the cockpit the photo is the jet (wings and fins included): our own model would poke through it
  jetEars.cockpit = !!(VIEW.cockpit || VIEW.pod); // the chase view hears the jet from outside
  j.inCockpit = VIEW.cockpit && !VIEW.pod; if (VIEW.inJ && VIEW.inJ !== j) VIEW.inJ.inCockpit = false; VIEW.inJ = j;
  const hide = VIEW.cockpit && !VIEW.pod && j.spec.cockpit !== 'model';
  if (hide && VIEW.hidden !== j) { if (VIEW.hidden) VIEW.hidden.root.visible = true; j.root.visible = false; VIEW.hidden = j; }
  if (!hide && VIEW.hidden) { VIEW.hidden.root.visible = true; VIEW.hidden = null; }
  if (Math.abs(camera.fov - fov) > 0.01) { camera.fov += (fov - camera.fov) * Math.min(1, dt * (VIEW.pod ? 20 : 4)); camera.updateProjectionMatrix(); }
}
export function leftJet(camera) {
  VIEW.podLock = null; if (VIEW.inJ) { VIEW.inJ.inCockpit = false; VIEW.inJ.podLock = null; VIEW.inJ = null; }
  if (VIEW.hold?.j) logHold(VIEW.hold, VIEW.hold.j, VIEW.hold.j.alive ? 'left' : 'lost');
  VIEW.pod = false; VIEW.free = null; VIEW.zoomed = false; VIEW.hold = null; camInit = false;
  if (VIEW.hidden) { VIEW.hidden.root.visible = true; VIEW.hidden = null; }
  if (camera.far !== 6000) { camera.far = 6000; camera.updateProjectionMatrix(); }
  if (scene.fog && fog0.far) { scene.fog.near = fog0.near; scene.fog.far = fog0.far; }
  hud && (hud.style.display = 'none');
}
export const podOn = () => VIEW.pod;
// the pod's picture: black and white, or thermal (dark ground, people and engines drawn bright on top)
export const jetFilter = () => !VIEW.pod ? '' : VIEW.ir ? 'contrast(1.15)' : 'grayscale(1) contrast(1.25)';
// thermal: the world drawn cold and grey, then every soldier, vehicle and jet drawn white-hot on top of it
const HOT = 5, coldMat = new THREE.MeshLambertMaterial({ color: 0x5a5a5a }), hotMat = new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false });
const tagHot = root => { if (!root || root.userData.hotTag) return; root.userData.hotTag = true; root.traverse(o => o.layers.enable(HOT)); };
const hidden = [];
// High up, the land kilometres away and the water just under it are too close together for the depth buffer to tell
// which is in front, with the near plane a few centimetres out (they flicker: blue water through the fields). So when
// the eye is well off the ground the world is drawn in two parts: everything from some metres out with a near plane that
// far, then what's closer on top with the usual one.
export function renderWorld(renderer, scene, camera, me) {
  const agl = camera.position.y - Math.max(heightAt(camera.position.x, camera.position.z), WATER);
  if (agl < 25 || camera.far < 1000) { drawWorld(renderer, scene, camera, me); return false; }
  const n0 = camera.near, f0 = camera.far, n1 = Math.min(40, Math.max(1.5, agl * 0.05)), au = renderer.shadowMap.autoUpdate;
  camera.near = n1; camera.updateProjectionMatrix(); drawWorld(renderer, scene, camera, me);
  // second pass for what's close: the sky (drawn at the far plane) and the background stay as the first pass left them
  renderer.clearDepth(); renderer.shadowMap.autoUpdate = false; const sv = sky.visible, bg = scene.background; sky.visible = false; scene.background = null;
  camera.near = n0; camera.far = n1 * 1.05 + 0.5; camera.updateProjectionMatrix(); drawWorld(renderer, scene, camera, me);
  sky.visible = sv; scene.background = bg; renderer.shadowMap.autoUpdate = au; camera.far = f0; camera.updateProjectionMatrix(); return true;
}
function drawWorld(renderer, scene, camera, me) {
  if (!(VIEW.pod && VIEW.ir && me?.jet && me.alive)) { renderer.render(scene, camera); return; }
  for (const a of actors) if (a.alive && a.body?.root) tagHot(a.body.root);
  for (const v of vehicles) if (v.alive) tagHot(v.root);
  for (const q of jets) if (q.alive) tagHot(q.root);
  // sprites (smoke, sparks) and lines can't take the grey material: keep them out of the thermal picture
  scene.traverseVisible(o => { if (o.isSprite || o.isPoints || o.isLine) hidden.push(o); });
  for (const o of hidden) o.visible = false;
  const fog = scene.fog, bg = scene.background; scene.fog = null; scene.background = null;
  scene.overrideMaterial = coldMat; renderer.render(scene, camera);
  scene.overrideMaterial = hotMat; camera.layers.set(HOT); renderer.render(scene, camera); camera.layers.set(0);
  scene.overrideMaterial = null; scene.fog = fog; scene.background = bg;
  for (const o of hidden) o.visible = true; hidden.length = 0;
}

// ---------- the cockpit: the photo panorama around your head, glass cut out, drawn over the world
const cockScene = new THREE.Scene(), cockCam = new THREE.PerspectiveCamera(70, 1, 0.05, 50);
let pano = null;
function panoMesh() {
  if (pano) return pano;
  const tex = new THREE.TextureLoader().load('img/cockpit.webp'); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  const g = new THREE.SphereGeometry(10, 96, 48); g.scale(-1, 1, 1);
  pano = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: tex, transparent: true, alphaTest: 0.02, depthWrite: false, depthTest: false, fog: false, toneMapped: false }));
  cockScene.add(pano); return pano;
}
const _rq = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.PI / 2);
export function renderCockpit(renderer, camera, j) {
  if (!VIEW.cockpit || VIEW.pod || j.spec.cockpit === 'model') return;
  const m = panoMesh(); m.quaternion.copy(j.q).multiply(_rq);
  cockCam.fov = camera.fov; cockCam.aspect = camera.aspect; cockCam.updateProjectionMatrix(); cockCam.quaternion.copy(camera.quaternion);
  renderer.clearDepth(); renderer.render(cockScene, cockCam);
}

// ---------- the HUD: green lines over the view
let hud = null, hx = null;
function hudCanvas() {
  if (hud) return hud;
  hud = document.createElement('canvas'); hud.id = 'jetHud';
  Object.assign(hud.style, { position: 'fixed', left: 0, top: 0, width: '100%', height: '100%', pointerEvents: 'none', zIndex: 6 });
  document.body.appendChild(hud); hx = hud.getContext('2d'); return hud;
}
const _s = new THREE.Vector3();
function scr(camera, x, y, z, W, H) { _s.set(x, y, z).project(camera); if (_s.z > 1 || _s.z < -1) return null; return { x: (_s.x + 1) / 2 * W, y: (1 - _s.y) / 2 * H }; }
export function drawJetHud(j, camera, dt, me) {
  if (j.spec.tilt) return drawOspreyHud(j, camera, dt, me);
  const c = hudCanvas(); c.style.display = 'block'; camera.updateMatrixWorld(true);
  const W = innerWidth, H = innerHeight, dpr = Math.min(2, devicePixelRatio || 1);
  if (c.width !== W * dpr || c.height !== H * dpr) { c.width = W * dpr; c.height = H * dpr; }
  const x = hx; x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, W, H);
  const G = VIEW.pod ? '#e8f0e8' : '#7dff9a';
  x.strokeStyle = G; x.fillStyle = G; x.lineWidth = 1.6; x.font = '600 15px ui-monospace, Menlo, Consolas, monospace'; x.textBaseline = 'middle';
  x.shadowColor = 'rgba(0,0,0,0.6)'; x.shadowBlur = 3;
  const sp = j.vel.length(), alt = agl(j), msl = j.y, f = new THREE.Vector3(0, 0, -1).applyQuaternion(j.q);
  const hdg = ((Math.atan2(f.x, -f.z) * 180 / Math.PI) + 360) % 360;
  const txt = (s, px, py, al = 'left') => { x.textAlign = al; x.fillText(s, px, py); };
  const box = (s, px, py, al) => { const w = x.measureText(s).width + 14; const bx = al === 'right' ? px - w : px; x.strokeRect(bx, py - 12, w, 24); txt(s, bx + 7, py); };
  if (VIEW.pod) {
    // the pod: crosshair, zoom, range to the spot, the laser
    x.beginPath(); for (const [a, b, cc, d] of [[W / 2 - 60, H / 2, W / 2 - 12, H / 2], [W / 2 + 12, H / 2, W / 2 + 60, H / 2], [W / 2, H / 2 - 60, W / 2, H / 2 - 12], [W / 2, H / 2 + 12, W / 2, H / 2 + 60]]) { x.moveTo(a, b); x.lineTo(cc, d); } x.stroke();
    x.strokeRect(W / 2 - 4, H / 2 - 4, 8, 8);
    // thermal: people and vehicles show up bright, boxed in blue (your side) or red (the enemy)
    if (VIEW.ir) {
      const mine = me.team;
      for (const a of actors) { if (!a.alive || a.jet || a === me) continue; const p = scr(camera, a.p.x, a.p.y + 0.9, a.p.z, W, H); if (!p || p.x < -20 || p.y < -20 || p.x > W + 20 || p.y > H + 20) continue; const d = Math.hypot(a.p.x - j.x, a.p.y - j.y, a.p.z - j.z), r = Math.max(5, Math.min(14, 900 / d * ZOOMS[VIEW.zoom])); x.fillStyle = '#fff'; x.fillRect(p.x - r * 0.3, p.y - r * 0.6, r * 0.6, r * 1.2); x.strokeStyle = a.team === mine ? '#4aa8ff' : '#ff4a3a'; x.lineWidth = 2; x.strokeRect(p.x - r - 3, p.y - r - 3, r * 2 + 6, r * 2 + 6); }
      for (const v of vehicles) { if (!v.alive) continue; const p = scr(camera, v.x, v.y + 1, v.z, W, H); if (!p) continue; const d = Math.hypot(v.x - j.x, v.y - j.y, v.z - j.z), r = Math.max(6, Math.min(40, 2600 / d * ZOOMS[VIEW.zoom])); x.fillStyle = '#fff'; x.fillRect(p.x - r * 0.6, p.y - r * 0.35, r * 1.2, r * 0.7); const t = v.seats.find(Boolean)?.team || v.team; x.strokeStyle = t === mine ? '#4aa8ff' : '#ff4a3a'; x.lineWidth = 2.5; x.strokeRect(p.x - r - 4, p.y - r * 0.7 - 4, r * 2 + 8, r * 1.4 + 8); }
      for (const q of jets) { if (!q.alive || q === j || !q.onGround) continue; const p = scr(camera, q.x, q.y, q.z, W, H); if (!p) continue; x.strokeStyle = q.team === mine ? '#4aa8ff' : '#ff4a3a'; x.lineWidth = 2.5; x.strokeRect(p.x - 22, p.y - 22, 44, 44); }
      x.strokeStyle = G; x.fillStyle = G; x.lineWidth = 1.6;
    }
    // your bombs on the way down
    for (const b of shots) if (b.k === 'b' && b.from === j) { const p = scr(camera, b.x, b.y, b.z, W, H); if (p) { x.strokeRect(p.x - 6, p.y - 6, 12, 12); txt(WNAME[b.bk || 'gbu'].split(' ')[0], p.x + 9, p.y); } }
    txt(`TGP  x${ZOOMS[VIEW.zoom]}${VIEW.ir ? '  THERMAL' : ''}   click: lock · right click: zoom · ${key('jIr')}: thermal · ${key('jBomb')}: drop · ${key('jPod')}: back`, 24, 28);
    { const L = VIEW.podLock; if (L) { x.strokeStyle = x.fillStyle = '#ffd040'; x.lineWidth = 2.5; x.strokeRect(W / 2 - 22, H / 2 - 22, 44, 44); txt(L.v ? 'LOCKED · TRACKING VEHICLE' : L.a ? 'LOCKED · TRACKING SOLDIER' : 'LOCKED · SPOT', W / 2, H / 2 + 40, 'center'); x.strokeStyle = x.fillStyle = G; x.lineWidth = 1.6; } else txt('UNLOCKED · click to lock', W / 2, H / 2 + 40, 'center'); }
    if (j.spi) { const r = Math.hypot(j.spi.x - j.x, j.spi.y - j.y, j.spi.z - j.z); txt(`SPI  ${(r / 1000).toFixed(1)} km`, 24, 54); }
    if (isBomb(j.sel)) { txt(`${WNAME[j.sel]} · ${j.spi ? (j.sel === 'gbu' ? 'LASER ON' : j.sel === 'gbu38' || j.sel === 'cbu103' ? 'GPS SPOT SET' : 'SPOT') : 'NO SPOT'}`, W - 24, 28, 'right'); const s = bombSolution(j); txt(s.inRange ? `IN RANGE · ${key('jBomb').toUpperCase()} TO RELEASE` : 'OUT OF RANGE', W - 24, 54, 'right'); }
    if (j.sel === 'apk') txt(`APKWS ${count(j, 'apk')} · ${j.spi ? 'LASER ON · HOLD CLICK OUTSIDE THE POD' : 'NO SPOT'}`, W - 24, 28, 'right');
    if (j.sel === 'agm') { const r = j.spi ? Math.hypot(j.spi.x - j.x, j.spi.z - j.z) : 0, ok = gLocked(j) && r < 7000; txt(`AGM-65 ${count(j, 'agm')}`, W - 24, 28, 'right'); txt(!VIEW.podLock ? 'LOCK THE POD ON A TARGET' : r > 7000 ? 'OUT OF RANGE (7 km)' : ok ? `${key('jBomb').toUpperCase()} TO FIRE` : 'SEEKER…', W - 24, 54, 'right'); }
    const fl = shots.filter(s => s.k === 'b' && s.from === j); if (fl.length) txt(`BOMBS FALLING ${fl.length}`, W - 24, 80, 'right');
  } else {
    // where you're steering (the mouse) and where the nose actually points
    const n = scr(camera, j.x + f.x * 1500, j.y + f.y * 1500, j.z + f.z * 1500, W, H);
    const aimP = VIEW.cockpit ? scr(camera, j.x + VIEW.aim.x * 1500, j.y + VIEW.aim.y * 1500, j.z + VIEW.aim.z * 1500, W, H) : { x: W / 2, y: H / 2 };
    if (aimP) { x.beginPath(); x.arc(aimP.x, aimP.y, 9, 0, Math.PI * 2); x.stroke(); }
    if (n) { x.beginPath(); x.moveTo(n.x - 16, n.y); x.lineTo(n.x - 5, n.y); x.moveTo(n.x + 5, n.y); x.lineTo(n.x + 16, n.y); x.moveTo(n.x, n.y - 10); x.lineTo(n.x, n.y - 4); x.stroke(); }
    // gun pipper: where rounds fired now are at 800 m
    if (j.sel === 'gun' && n) { const t = 800 / (j.spec.gunDef.v0 + 215), p = scr(camera, j.x + f.x * 800 + j.vel.x * t * 0.1, j.y + f.y * 800 - 4.9 * t * t, j.z + f.z * 800 + j.vel.z * t * 0.1, W, H); if (p) { x.beginPath(); x.arc(p.x, p.y, 22, 0, Math.PI * 2); x.stroke(); x.fillRect(p.x - 1.5, p.y - 1.5, 3, 3); } }
    // enemy jets: boxes; the radar's choice gets a diamond, filled when locked
    // every other jet in the air: on screen a red square (enemy) or blue diamond (friendly) with the range;
    // off screen an arrow round the edge pointing the way to it
    const qi = camera.quaternion.clone().invert(), RED = '#ff3b30', BLUE = '#4aa8ff';
    for (const t of jets) {
      if (!t.alive || t === j || t.onGround) continue;
      const d = Math.hypot(t.x - j.x, t.y - j.y, t.z - j.z), foe = t.team !== j.team, col = foe ? RED : BLUE; if (foe && d > SENSE.air) continue; // enemies show within 4 km
      const p = scr(camera, t.x, t.y, t.z, W, H), on = p && p.x > 20 && p.y > 20 && p.x < W - 20 && p.y < H - 20;
      x.strokeStyle = x.fillStyle = col; x.lineWidth = 2.2;
      if (on) {
        if (foe) x.strokeRect(p.x - 14, p.y - 14, 28, 28); else { x.beginPath(); x.moveTo(p.x, p.y - 12); x.lineTo(p.x + 12, p.y); x.lineTo(p.x, p.y + 12); x.lineTo(p.x - 12, p.y); x.closePath(); x.stroke(); }
        txt(`${(d / 1000).toFixed(1)} km`, p.x + 18, p.y + 14);
        if (t === j.lock && (j.sel === 'aim' || j.sel === 'aim9')) { x.beginPath(); x.moveTo(p.x, p.y - 20); x.lineTo(p.x + 20, p.y); x.lineTo(p.x, p.y + 20); x.lineTo(p.x - 20, p.y); x.closePath(); if (locked(j)) { x.globalAlpha = 0.35; x.fill(); x.globalAlpha = 1; txt(j.sel === 'aim9' ? 'TONE' : 'LOCK', p.x, p.y - 30, 'center'); } else { x.beginPath(); x.arc(p.x, p.y, 28, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, j.lockT / lockNeed(j))); } x.stroke(); }
        if (t === j.lock && j.sel === 'gun') txt('TRACK', p.x, p.y - 26, 'center');
      } else {
        const v = new THREE.Vector3(t.x, t.y, t.z).sub(camera.position).applyQuaternion(qi), a = Math.atan2(-v.y, v.x);
        const ex = W / 2 + Math.cos(a) * (W / 2 - 46), ey = H / 2 + Math.sin(a) * (H / 2 - 46);
        x.save(); x.translate(ex, ey); x.rotate(a); x.beginPath(); x.moveTo(14, 0); x.lineTo(-6, -9); x.lineTo(-2, 0); x.lineTo(-6, 9); x.closePath(); x.fill(); x.restore();
        txt(`${foe ? '' : 'F '}${(d / 1000).toFixed(1)}`, ex - Math.cos(a) * 26, ey - Math.sin(a) * 18, 'center');
      }
    }
    // the gun's lead: with a target tracked, the circle is where the nose has to be for the rounds to meet it
    if (j.sel === 'gun' && j.lock && j.lock.alive) {
      const g = gunLead(j, j.lock);
      if (g) { const p = scr(camera, j.x + g.dir.x * 1000, j.y + g.dir.y * 1000, j.z + g.dir.z * 1000, W, H); if (p) { const dd = Math.hypot(j.lock.x - j.x, j.lock.y - j.y, j.lock.z - j.z), good = dd < 1500; x.strokeStyle = x.fillStyle = good ? RED : G; x.lineWidth = 2.4; x.beginPath(); x.arc(p.x, p.y, 16, 0, Math.PI * 2); x.stroke(); x.beginPath(); x.arc(p.x, p.y, 3, 0, Math.PI * 2); x.fill(); txt(good ? 'SHOOT' : `${(dd / 1000).toFixed(1)} km`, p.x, p.y + 28, 'center'); if (n) { x.globalAlpha = 0.5; x.beginPath(); x.moveTo(n.x, n.y); x.lineTo(p.x, p.y); x.stroke(); x.globalAlpha = 1; } } }
    }
    // missiles in the air: a small red square, MSL and the range
    for (const m of shots) {
      if (m.k !== 'm') continue; const d = Math.hypot(m.x - j.x, m.y - j.y, m.z - j.z); if (d > SENSE.msl && m.tgt !== j) continue; const p = scr(camera, m.x, m.y, m.z, W, H); if (!p) continue;
      x.strokeStyle = x.fillStyle = RED; x.lineWidth = 1.8; x.strokeRect(p.x - 5, p.y - 5, 10, 10); x.font = '600 12px ui-monospace, Menlo, Consolas, monospace'; txt(`MSL ${(d / 1000).toFixed(1)}`, p.x, p.y + 16, 'center'); x.font = '600 15px ui-monospace, Menlo, Consolas, monospace';
    }
    x.strokeStyle = x.fillStyle = G; x.lineWidth = 1.6;
    // the Maverick's seeker: a box on what it tracks, filled corners once it holds; the range
    if (j.sel === 'agm') {
      const g = j.glock, tp = g?.v ? { x: g.v.x, y: g.v.y + 1, z: g.v.z } : g?.p, p = tp && scr(camera, tp.x, tp.y, tp.z, W, H), ok = gLocked(j);
      if (p) { x.lineWidth = 2.2; const r = ok ? 16 : 22; x.strokeRect(p.x - r, p.y - r, r * 2, r * 2); if (ok) { x.beginPath(); x.moveTo(p.x - r - 8, p.y); x.lineTo(p.x - r, p.y); x.moveTo(p.x + r, p.y); x.lineTo(p.x + r + 8, p.y); x.stroke(); } txt(`${(Math.hypot(tp.x - j.x, tp.z - j.z) / 1000).toFixed(1)} km`, p.x + r + 6, p.y + r + 6); x.lineWidth = 1.6; }
      txt(ok ? 'AGM-65 LOCKED · CLICK TO FIRE' : g ? 'AGM-65 SEEKING…' : `AGM-65 · NOSE ON A VEHICLE, OR ${key('jPod')} FOR THE POD`, W / 2, H / 2 + 70, 'center');
    }
    // rockets: where they'd hit if fired now (it moves as you aim; put it on the target and hold the trigger)
    if (isRocket(j.sel)) {
      const r = rocketImpact(j), p = r && scr(camera, r.x, r.y, r.z, W, H);
      if (j.sel === 'apk' && j.spi) { const q = scr(camera, j.spi.x, j.spi.y, j.spi.z, W, H); if (q) { x.beginPath(); x.moveTo(q.x, q.y - 9); x.lineTo(q.x + 9, q.y); x.lineTo(q.x, q.y + 9); x.lineTo(q.x - 9, q.y); x.closePath(); x.stroke(); } }
      if (p) { x.lineWidth = 2; x.beginPath(); x.arc(p.x, p.y, 14, 0, Math.PI * 2); x.moveTo(p.x - 24, p.y); x.lineTo(p.x - 14, p.y); x.moveTo(p.x + 14, p.y); x.lineTo(p.x + 24, p.y); x.moveTo(p.x, p.y + 14); x.lineTo(p.x, p.y + 24); x.stroke(); x.fillRect(p.x - 1.5, p.y - 1.5, 3, 3); x.lineWidth = 1.6; const d = Math.hypot(r.x - j.x, r.z - j.z); txt(`RKT ${(d / 1000).toFixed(1)} km`, p.x + 28, p.y + 4); }
      txt(r && p ? `${WNAME[j.sel]} · ${count(j, j.sel)} LEFT · HOLD CLICK${j.sel === 'apk' ? (j.spi ? ' · THEY FLY TO THE LASER' : ` · NO LASER: ${key('jPod')} FOR THE POD`) : j.sel === 'lauf' ? ' · DARTS OPEN 150 M SHORT' : ''}` : `${WNAME[j.sel]} · NOSE DOWN TO SEE WHERE THEY LAND`, W / 2, H / 2 + 70, 'center');
    }
    // bombs: the laser spot, or where a dumb release would land
    if (isBomb(j.sel)) {
      const s = bombSolution(j);
      if (j.spi && s.guided) { const p = scr(camera, j.spi.x, j.spi.y, j.spi.z, W, H); if (p) { x.beginPath(); x.moveTo(p.x, p.y - 9); x.lineTo(p.x + 9, p.y); x.lineTo(p.x, p.y + 9); x.lineTo(p.x - 9, p.y); x.closePath(); x.stroke(); } txt(`${WNAME[j.sel]} · ${s.inRange ? 'IN RANGE' : 'OUT OF RANGE'}`, W / 2, H / 2 + 70, 'center'); }
      else { const p = scr(camera, s.x, s.y, s.z, W, H); if (p) { x.beginPath(); x.arc(p.x, p.y, 7, 0, Math.PI * 2); x.moveTo(p.x - 14, p.y); x.lineTo(p.x + 14, p.y); x.stroke(); } txt(s.guided ? `${WNAME[j.sel]} · NO SPOT · ${key('jPod')} for the targeting pod` : `${WNAME[j.sel]} · ${s.inRange ? 'ON THE SPOT · RELEASE' : 'PUT THE PIPPER ON THE TARGET'}`, W / 2, H / 2 + 70, 'center'); }
    }
    // speed, height, heading
    box(`${Math.round(sp * 3.6)} km/h`, W / 2 - 230, H / 2, 'right');
    box(`${Math.round(alt)} m`, W / 2 + 230, H / 2, 'left');
    txt(`${Math.round(msl)} MSL`, W / 2 + 237, H / 2 + 26);
    txt(`${String(Math.round(hdg)).padStart(3, '0')}°`, W / 2, H / 2 - 170, 'center');
  }
  // radar, top right: 6 km around you, your heading up. Red enemy jets (within 4 km), blue friendly, small squares for missiles
  { const R = 78, cx = W - R - 24, cy = R + 24, k = R / SENSE.scope, fa = Math.atan2(f.x, -f.z);
    x.globalAlpha = 0.85; x.strokeStyle = G; x.lineWidth = 1.2; x.beginPath(); x.arc(cx, cy, R, 0, Math.PI * 2); x.stroke(); x.beginPath(); x.arc(cx, cy, R / 2, 0, Math.PI * 2); x.stroke();
    x.beginPath(); x.moveTo(cx, cy - 7); x.lineTo(cx + 5, cy + 5); x.lineTo(cx - 5, cy + 5); x.closePath(); x.fillStyle = G; x.fill();
    const put = (wx, wz) => { const dx = wx - j.x, dz = wz - j.z, rx = dx * Math.cos(fa) + dz * Math.sin(fa), ry = -dx * Math.sin(fa) + dz * Math.cos(fa); const L = Math.hypot(rx, ry) * k, s2 = L > R ? R / L : 1; return [cx + rx * k * s2, cy + ry * k * s2]; };
    for (const t of jets) { if (!t.alive || t === j || (t.team !== j.team && Math.hypot(t.x - j.x, t.y - j.y, t.z - j.z) > SENSE.air)) continue; const [px, py] = put(t.x, t.z); x.fillStyle = t.team === j.team ? '#4aa8ff' : '#ff3b30'; x.beginPath(); x.arc(px, py, t.onGround ? 2.5 : 4, 0, Math.PI * 2); x.fill(); }
    for (const m of shots) if (m.k === 'm' && (m.tgt === j || Math.hypot(m.x - j.x, m.y - j.y, m.z - j.z) < SENSE.msl)) { const [px, py] = put(m.x, m.z); x.fillStyle = '#ff3b30'; x.fillRect(px - 2, py - 2, 4, 4); }
    x.globalAlpha = 1; x.fillStyle = G; x.font = '600 11px ui-monospace, Menlo, Consolas, monospace'; txt(`${SENSE.scope / 1000} km`, cx, cy + R + 10, 'center'); x.font = '600 15px ui-monospace, Menlo, Consolas, monospace'; }
  // the bottom line: throttle, gear, brakes, weapons
  const ab = j.spec.ab && j.throttle > 0.95;
  txt(`THR ${Math.round(j.throttle * 100)}%${ab ? ' AB' : ''}${j.gear ? '  GEAR' : ''}${j.ctl.brake ? '  BRK' : ''}${VIEW.zoomed ? '  ZOOM' : ''}${VIEW.free ? '  FREE LOOK' : ''}`, 24, H - 84);
  let wx = 24; for (const k of j.spec.weps) { if (k !== 'gun' && k !== j.sel && !count(j, k)) continue; const s = `${key(WKEY[k])} ${WNAME[k]} ${k === 'gun' ? j.gun : count(j, k)}`; if (k === j.sel) { const w = x.measureText(s).width; x.strokeRect(wx - 5, H - 64, w + 10, 22); } txt(s, wx, H - 53); wx += x.measureText(s).width + 26; }
  txt(`FLR ${j.flares}   CHF ${j.chaff ?? 0}${j.st.includes('ecm') ? '   ECM' : ''}   HP ${Math.max(0, Math.round(j.hp / j.spec.hp * 100))}%`, 24, H - 26);
  // warnings
  VIEW.warnT += dt; const blink = Math.floor(VIEW.warnT * 3) % 2 === 0;
  const mis = shots.some(s => s.k === 'm' && s.tgt === j), heat = s => s.sam || s.heat;
  const ahead = j.y + j.vel.y * 4 < Math.max(heightAt(j.x + j.vel.x * 4, j.z + j.vel.z * 4), WATER) + 20 && !j.onGround;
  x.fillStyle = '#ff6a50';
  const mm = shots.filter(s => s.k === 'm' && s.tgt === j && !s.fooled && !s.decoy);
  if (mis && blink) { txt(mm.some(heat) && mm.some(s => !heat(s)) ? `MISSILES · ${key('jFlare').toUpperCase()} FLARES + ${key('jChaff').toUpperCase()} CHAFF` : mm.some(heat) ? `${mm.some(s => s.sam) ? 'SAM' : 'MISSILE'} (HEAT) · ${key('jFlare').toUpperCase()} FOR FLARES` : mm.length ? `MISSILE (RADAR) · ${key('jChaff').toUpperCase()} FOR CHAFF` : 'MISSILE DECOYED', W / 2, H / 2 - 120, 'center'); if ((VIEW.beep = (VIEW.beep || 0) - dt) <= 0) { VIEW.beep = 0.35; sfx('ui'); } }
  if (ahead && blink) txt('PULL UP', W / 2, H / 2 + 120, 'center');
  if (j.oob > 0) txt(`TURN BACK · ${Math.max(0, Math.ceil(12 - j.oob))} s`, W / 2, H / 2 + 150, 'center');
  if (sp < j.spec.stall && !j.onGround && blink) txt('STALL', W / 2, H / 2 + 96, 'center');
  if (!j.onGround && alt < 150 && j.vel.y < -1) { const okV = j.vel.y > -10, okS = sp < j.spec.land; x.fillStyle = okV && okS && j.gear ? G : '#ff6a50'; txt(`LANDING  sink ${(-j.vel.y).toFixed(1)} m/s (max 10)  ${Math.round(sp * 3.6)} km/h (max ${Math.round(j.spec.land * 3.6 / 10) * 10})${j.gear ? '' : '  GEAR UP!'}`, W / 2, H / 2 + 210, 'center'); }
  x.fillStyle = G;
  // rearming
  if (VIEW.rearmT > 0) txt(`Rearm with: ${Object.entries(j.spec.LO).map(([, L], i) => `${key(LOKEYS[i])} ${L.name} (${L.d})`).join(' · ')}`, W / 2, H - 120, 'center');
  else if (j.rearmT > 0) txt(`Rearming · ${Math.ceil(j.rearmT)} s`, W / 2, H - 120, 'center');
  else if (canRearm(j)) txt(`${key('jRearm')}: rearm and change loadout · ${key('jOut')}: get out`, W / 2, H - 120, 'center');
  if (VIEW.ejectT > 0) txt(`Ejecting… ${Math.ceil((0.8 - VIEW.ejectT) * 10) / 10}`, W / 2, H / 2 + 180, 'center');
  // how to fly, for the first few seconds
  if ((VIEW.hintT -= dt) > 0) {
    const k2 = (a, b) => `${key(a)}/${key(b)}`;
    const a10 = j.type === 'a10';
    const lines = [`Mouse: steer (the jet turns to where you look) · ${k2('jDown', 'jUp')}: nose down/up · ${k2('jRollL', 'jRollR')}: roll · ${k2('jYawL', 'jYawR')}: rudder`, `${k2('jThrUp', 'jThrDn')}: throttle up/down (${a10 ? 'no afterburner' : 'full = afterburner'}, ${key('jThrDn')} at idle = brakes) · hold ${key('jLook')}: look around · right click: zoom`,
      a10 ? `${key('jGun')} GAU-8 · ${key('jAim')} AGM-65 · ${key('jAim9')} AIM-9X · ${key('jGbu')} bombs · ${key('jBomber')} rockets (press again for the next kind) · click: fire · ${key('jBomb')}: drop a bomb · ${key('jPod')}: targeting pod · ${key('jFlare')}: flares · ${key('jChaff')}: chaff`
        : `${key('jGun')}/${key('jAim')}/${key('jGbu')}: gun / AIM-120 / GBU-12 · click: fire · ${key('jBomb')}: drop a bomb · ${key('jPod')}: targeting pod (laser) · ${key('jIr')}: thermal · ${key('jFlare')}: flares · ${key('jChaff')}: chaff`,
      `${key('jView')}: cockpit view · ${key('jGear')}: gear · ${key('jRearm')}: rearm on your airfield · hold ${key('jOut')} in the air: eject · take-off: full throttle, ${key('jUp')} past ${Math.round(j.spec.lift * 3.5 / 10) * 10} km/h · keys can be changed in Settings`];
    x.globalAlpha = Math.min(1, VIEW.hintT / 2); lines.forEach((s, i) => txt(s, W / 2, 90 + i * 22, 'center')); x.globalAlpha = 1;
  }
}
export function hideJetHud() { if (hud) hud.style.display = 'none'; }
void fieldOf;

// ---------- the Osprey's HUD: speed, height and climb, the nacelles' angle, hover hold, the ramp, who's aboard
function drawOspreyHud(j, camera, dt, me) {
  const c = hudCanvas(); c.style.display = 'block'; camera.updateMatrixWorld(true);
  const W = innerWidth, H = innerHeight, dpr = Math.min(2, devicePixelRatio || 1);
  if (c.width !== W * dpr || c.height !== H * dpr) { c.width = W * dpr; c.height = H * dpr; }
  const x = hx; x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, W, H);
  const G = '#7dff9a', AMB = '#ffd040', RED = '#ff3b30';
  x.strokeStyle = G; x.fillStyle = G; x.lineWidth = 1.6; x.font = '600 15px ui-monospace, Menlo, Consolas, monospace'; x.textBaseline = 'middle'; x.shadowColor = 'rgba(0,0,0,0.6)'; x.shadowBlur = 3;
  const txt = (s, px, py, al = 'left') => { x.textAlign = al; x.fillText(s, px, py); };
  const box = (s, px, py, al) => { const w = x.measureText(s).width + 14; const bx = al === 'right' ? px - w : px; x.strokeRect(bx, py - 12, w, 24); txt(s, bx + 7, py); };
  const f = new THREE.Vector3(0, 0, -1).applyQuaternion(j.q), hdg = ((Math.atan2(f.x, -f.z) * 180 / Math.PI) + 360) % 360, gs = Math.hypot(j.vel.x, j.vel.z), alt = tiltAgl(j), h = hoverish(j);
  // the nose and, nacelles forward, where the mouse is steering
  const n = scr(camera, j.x + f.x * 1500, j.y + f.y * 1500, j.z + f.z * 1500, W, H);
  if (n) { x.beginPath(); x.moveTo(n.x - 16, n.y); x.lineTo(n.x - 5, n.y); x.moveTo(n.x + 5, n.y); x.lineTo(n.x + 16, n.y); x.moveTo(n.x, n.y - 10); x.lineTo(n.x, n.y - 4); x.stroke(); }
  if (h < 0.9 && VIEW.cockpit) { const a = scr(camera, j.x + VIEW.aim.x * 1500, j.y + VIEW.aim.y * 1500, j.z + VIEW.aim.z * 1500, W, H); if (a) { x.beginPath(); x.arc(a.x, a.y, 9, 0, Math.PI * 2); x.stroke(); } }
  // drift: which way it's sliding over the ground (in a hover the dot should sit in the middle of the ring)
  if (h > 0.5) { const cx = W / 2, cy = H / 2 + 120, R0 = 44, sy = Math.sin(j.yawA), cy2 = Math.cos(j.yawA), vf = -(j.vel.x * sy + j.vel.z * cy2), vs = j.vel.x * cy2 - j.vel.z * sy, k = Math.min(1, Math.hypot(vf, vs) / 20);
    x.beginPath(); x.arc(cx, cy, R0, 0, Math.PI * 2); x.stroke(); x.beginPath(); x.arc(cx, cy, 4, 0, Math.PI * 2); x.stroke(); const ang = Math.atan2(-vf, vs); x.beginPath(); x.arc(cx + Math.cos(ang) * R0 * k, cy + Math.sin(ang) * R0 * k, 6, 0, Math.PI * 2); x.fill(); txt('DRIFT', cx, cy + R0 + 14, 'center'); }
  // speed (knots), radar height and climb, heading
  box(`${Math.round(gs * 1.944)} KT`, W / 2 - 230, H / 2, 'right'); txt(`${Math.round(gs * 3.6)} km/h`, W / 2 - 237, H / 2 + 26, 'right');
  box(`${Math.round(alt)} m`, W / 2 + 230, H / 2, 'left'); txt(`${j.vel.y >= 0 ? '+' : ''}${j.vel.y.toFixed(1)} m/s`, W / 2 + 237, H / 2 + 26);
  box(`${String(Math.round(hdg)).padStart(3, '0')}`, W / 2 - 24, 40);
  // the nacelle gauge: a quarter circle from 0° (aeroplane) to 90° (helicopter), the target and where it is now
  { const cx = 80, cy = H - 90, R0 = 56, at = d => [cx + Math.cos(d * Math.PI / 180) * R0, cy - Math.sin(d * Math.PI / 180) * R0];
    x.beginPath(); x.arc(cx, cy, R0, -Math.PI / 2, 0); x.stroke(); for (const d of [0, 30, 60, 75, 90]) { const [a1, b1] = at(d), [a2, b2] = [cx + Math.cos(d * Math.PI / 180) * (R0 - 8), cy - Math.sin(d * Math.PI / 180) * (R0 - 8)]; x.beginPath(); x.moveTo(a1, b1); x.lineTo(a2, b2); x.stroke(); }
    const [px, py] = at(j.nac); x.lineWidth = 3; x.beginPath(); x.moveTo(cx, cy); x.lineTo(px, py); x.stroke(); x.lineWidth = 1.6; const [tx, ty] = at(j.nacT); x.beginPath(); x.arc(tx, ty, 4, 0, Math.PI * 2); x.stroke();
    txt(`NAC ${Math.round(j.nac)}°`, cx + R0 + 12, cy - 10); txt(h > 0.6 ? 'HELICOPTER' : h > 0.25 ? 'CONVERSION' : 'AEROPLANE', cx + R0 + 12, cy + 12); }
  // power and rotor speed
  txt(`TQ ${Math.round((j.coll || 0) * 100)}%   NR ${Math.round(j.rpm * 104)}%   GUN ${j.gun}   FLR ${j.flares}   CHF ${j.chaff}`, 24, H - 30);
  // status line: hover hold, ramp, gear, people aboard
  const pax = aboard(j).length, st = [];
  if (j.hold) st.push(['HOVER HOLD', AMB]); if (j.rampOpen || j.ramp < 0.3) st.push([j.rampOpen ? 'RAMP OPEN' : 'RAMP CLOSING', AMB]); st.push([j.gear ? 'GEAR DOWN' : 'GEAR UP', G]); st.push([`${pax} ABOARD`, G]);
  st.forEach(([t, col], i) => { x.fillStyle = col; txt(t, W - 24, 230 + i * 24, 'right'); }); x.fillStyle = G;
  // threats: enemy aircraft within 4 km (friendly ones always), missiles within 3 km or coming for you; on screen a
  // box (enemy) or diamond (friendly) with the range, off screen an arrow round the edge; the radar scope top right
  { const RED = '#ff3b30', BLUE = '#4aa8ff', qi = camera.quaternion.clone().invert();
    const edge = (wx, wy, wz, col, label) => { const v = new THREE.Vector3(wx, wy, wz).sub(camera.position).applyQuaternion(qi), a = Math.atan2(-v.y, v.x), ex = W / 2 + Math.cos(a) * (W / 2 - 46), ey = H / 2 + Math.sin(a) * (H / 2 - 46);
      x.fillStyle = col; x.save(); x.translate(ex, ey); x.rotate(a); x.beginPath(); x.moveTo(14, 0); x.lineTo(-6, -9); x.lineTo(-2, 0); x.lineTo(-6, 9); x.closePath(); x.fill(); x.restore(); txt(label, ex - Math.cos(a) * 26, ey - Math.sin(a) * 18, 'center'); };
    x.lineWidth = 2.2;
    for (const t of jets) {
      if (!t.alive || t === j || t.onGround) continue;
      const d = Math.hypot(t.x - j.x, t.y - j.y, t.z - j.z), foe = t.team !== j.team, col = foe ? RED : BLUE; if (foe && d > SENSE.air) continue;
      const p = scr(camera, t.x, t.y, t.z, W, H), on = p && p.x > 20 && p.y > 20 && p.x < W - 20 && p.y < H - 20; x.strokeStyle = x.fillStyle = col;
      if (on) { if (foe) x.strokeRect(p.x - 14, p.y - 14, 28, 28); else { x.beginPath(); x.moveTo(p.x, p.y - 12); x.lineTo(p.x + 12, p.y); x.lineTo(p.x, p.y + 12); x.lineTo(p.x - 12, p.y); x.closePath(); x.stroke(); } txt(`${t.spec.name.replace('MV-22B ', '')} ${(d / 1000).toFixed(1)} km`, p.x + 18, p.y + 14); }
      else edge(t.x, t.y, t.z, col, `${foe ? '' : 'F '}${(d / 1000).toFixed(1)}`);
    }
    const inc = shots.filter(m => m.k === 'm' && m.tgt === j && !m.fooled && !m.decoy);
    for (const m of shots) {
      if (m.k !== 'm') continue; const d = Math.hypot(m.x - j.x, m.y - j.y, m.z - j.z), mine = m.tgt === j; if (d > SENSE.msl && !mine) continue;
      const p = scr(camera, m.x, m.y, m.z, W, H), on = p && p.x > 20 && p.y > 20 && p.x < W - 20 && p.y < H - 20; x.strokeStyle = x.fillStyle = RED;
      if (on) { x.lineWidth = 1.8; x.strokeRect(p.x - 6, p.y - 6, 12, 12); x.font = '600 12px ui-monospace, Menlo, Consolas, monospace'; txt(`MSL ${(d / 1000).toFixed(1)}`, p.x, p.y + 17, 'center'); x.font = '600 15px ui-monospace, Menlo, Consolas, monospace'; }
      else if (mine) edge(m.x, m.y, m.z, RED, `MSL ${(d / 1000).toFixed(1)}`);
    }
    // the scope: heading up, 6 km
    const R = 78, cx = W - R - 24, cy = R + 24, k = R / SENSE.scope, fa = Math.atan2(f.x, -f.z);
    x.globalAlpha = 0.85; x.strokeStyle = G; x.lineWidth = 1.2; x.beginPath(); x.arc(cx, cy, R, 0, Math.PI * 2); x.stroke(); x.beginPath(); x.arc(cx, cy, R * SENSE.air / SENSE.scope, 0, Math.PI * 2); x.stroke();
    x.beginPath(); x.moveTo(cx, cy - 7); x.lineTo(cx + 5, cy + 5); x.lineTo(cx - 5, cy + 5); x.closePath(); x.fillStyle = G; x.fill();
    const put = (wx, wz) => { const dx = wx - j.x, dz = wz - j.z, rx = dx * Math.cos(fa) + dz * Math.sin(fa), ry = -dx * Math.sin(fa) + dz * Math.cos(fa); const L = Math.hypot(rx, ry) * k, s2 = L > R ? R / L : 1; return [cx + rx * k * s2, cy + ry * k * s2]; };
    for (const t of jets) { if (!t.alive || t === j || (t.team !== j.team && Math.hypot(t.x - j.x, t.y - j.y, t.z - j.z) > SENSE.air)) continue; const [px, py] = put(t.x, t.z); x.fillStyle = t.team === j.team ? BLUE : RED; x.beginPath(); x.arc(px, py, t.onGround ? 2.5 : 4, 0, Math.PI * 2); x.fill(); }
    for (const m of shots) if (m.k === 'm' && (m.tgt === j || Math.hypot(m.x - j.x, m.y - j.y, m.z - j.z) < SENSE.msl)) { const [px, py] = put(m.x, m.z); x.fillStyle = RED; x.fillRect(px - 3, py - 3, 6, 6); }
    x.globalAlpha = 1; x.fillStyle = G; x.font = '600 11px ui-monospace, Menlo, Consolas, monospace'; txt(`${SENSE.scope / 1000} km · enemies ${SENSE.air / 1000} km`, cx, cy + R + 12, 'center'); x.font = '600 15px ui-monospace, Menlo, Consolas, monospace';
    // the missile warning: what kind, which way it's coming from, what to drop; and a beep
    if (shots.some(m => m.k === 'm' && m.tgt === j)) {
      VIEW.warnT += dt; const blink = Math.floor(VIEW.warnT * 3) % 2 === 0, heat = m => m.sam || m.heat;
      const near = inc.sort((p, q) => Math.hypot(p.x - j.x, p.y - j.y, p.z - j.z) - Math.hypot(q.x - j.x, q.y - j.y, q.z - j.z))[0];
      if (near) { const v = new THREE.Vector3(near.x - j.x, 0, near.z - j.z), rel = Math.atan2(v.x, -v.z) - Math.atan2(f.x, -f.z), clock = ((Math.round(rel / (Math.PI / 6)) % 12) + 12) % 12 || 12;
        const cx2 = W / 2, cy2 = H / 2, r2 = 64; x.strokeStyle = x.fillStyle = RED; x.lineWidth = 2; x.globalAlpha = 0.9; x.beginPath(); x.arc(cx2, cy2, r2, 0, Math.PI * 2); x.stroke();
        x.save(); x.translate(cx2 + Math.sin(rel) * r2, cy2 - Math.cos(rel) * r2); x.rotate(rel); x.beginPath(); x.moveTo(0, 12); x.lineTo(-9, -6); x.lineTo(9, -6); x.closePath(); x.fill(); x.restore(); x.globalAlpha = 1;
        if (blink) { x.font = '700 17px ui-monospace, Menlo, Consolas, monospace'; txt(`MISSILE ${clock} O'CLOCK · ${(Math.hypot(near.x - j.x, near.y - j.y, near.z - j.z) / 1000).toFixed(1)} km · ${heat(near) ? `${key('oFlare').toUpperCase()} FLARES` : `${key('oChaff').toUpperCase()} CHAFF`}`, W / 2, H / 2 - 150, 'center'); x.font = '600 15px ui-monospace, Menlo, Consolas, monospace'; } }
      else if (blink) txt('MISSILE DECOYED', W / 2, H / 2 - 150, 'center');
      if ((VIEW.beep = (VIEW.beep || 0) - dt) <= 0) { VIEW.beep = 0.35; sfx('ui'); }
    }
    x.strokeStyle = x.fillStyle = G; x.lineWidth = 1.6;
  }
  // warnings
  const warn = [];
  if (j.rpm < 0.92 && j.onGround) warn.push(`ROTORS SPOOLING ${Math.round(j.rpm * 100)}%`);
  if (!j.onGround && h < 0.4 && fwdSpeed(j) < 50) warn.push('TOO SLOW FOR THE WING: NACELLES UP');
  if (!j.onGround && j.nac < 60 && alt < 60) warn.push('NACELLES UP TO LAND: THE ROTORS WILL HIT');
  if (!j.onGround && alt < 30 && j.vel.y < -6) warn.push('SINK RATE');
  x.font = '700 17px ui-monospace, Menlo, Consolas, monospace'; warn.forEach((t, i) => { x.fillStyle = t === 'MISSILE' || t === 'SINK RATE' ? RED : AMB; txt(t, W / 2, H / 2 - 120 - i * 26, 'center'); }); x.fillStyle = G;
  // the keys: a list on the left (I hides it), and a tip for what to do next
  if (VIEW.oKeys !== false) {
    const L = [['OSPREY KEYS', `${key('oKeys')} hides`],
      [`${key('oNacF')} / ${key('oNacB')}`, 'tilt rotors forward / up'], ['wheel', 'tilt rotors 15° a step'],
      [`${key('oUp')} / ${key('oDown')}`, h > 0.5 ? 'climb / descend' : 'throttle up / down'],
      [`${key('oFwd')}${key('oLeft')}${key('oBack')}${key('oRight')}`, h > 0.5 ? 'move fwd / left / back / right' : 'nose down / roll / nose up'],
      [`mouse, ${key('oYawL')} / ${key('oYawR')}`, 'turn'], [key('oHover'), 'hover hold (stops it)'], [key('oRamp'), 'ramp up / down'],
      [key('oOut'), 'leave seat, walk the cabin'], ['left click', `30 mm guns (${j.gun} rounds)`], [`${key('oFlare')} / ${key('oChaff')}`, `flares ${j.flares} / chaff ${j.chaff}`], [`${key('oView')} / ${key('oLook')}`, 'cockpit view / look around']];
    x.font = '600 13px ui-monospace, Menlo, Consolas, monospace'; const top = H / 2 - L.length * 10 - 30, lh = 19;
    x.fillStyle = 'rgba(0,0,0,0.38)'; x.shadowBlur = 0; x.fillRect(14, top - 14, 300, L.length * lh + 10); x.shadowBlur = 3;
    L.forEach(([k, t], i) => { x.fillStyle = i ? AMB : G; txt(k, 24, top + i * lh); x.fillStyle = G; txt(t, 120, top + i * lh); });
    x.fillStyle = G;
  }
  { // what to do next
    let tip = '';
    if (j.onGround && j.rpm < 0.92) tip = 'Rotors spooling up…';
    else if (j.onGround) tip = `Hold ${key('oUp')} to lift off`;
    else if (j.hold) tip = `Hover hold: ${key('oOut')} to leave the seat and walk the cabin · any flight key takes over`;
    else if (h > 0.5 && fwdSpeed(j) < 25 && alt > 15) tip = `Faster: hold ${key('oNacF')} to tilt the rotors forward and fly on the wing above 60 m/s`;
    else if (h < 0.4) tip = `To slow down or land: hold ${key('oNacB')} to tilt the rotors back up`;
    if (tip) { x.font = '600 14px ui-monospace, Menlo, Consolas, monospace'; txt(tip, W / 2, H - 46, 'center'); }
  }
}
