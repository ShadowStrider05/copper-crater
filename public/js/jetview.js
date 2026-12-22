// Flying a jet yourself: the controls, the chase and cockpit cameras, the targeting pod and the green HUD.
import * as THREE from 'three';
import { scene } from './world.js';
import { heightAt, WATER } from './terrain.js';
import { jets, shots, SEL, count, locked, instructor, leaveJet, dropFlares, startRearm, canRearm, LOADOUTS, bombSolution, groundHit, agl, fireMissile, dropBomb, jcfg, pilotGun, onOwnField, fieldOf } from './aircraft.js';
import { sfx } from './audio.js';

export const VIEW = { cockpit: false, pod: false, podYaw: 0, podPitch: -0.6, zoom: 1, aim: new THREE.Vector3(0, 0, -1), saved: null, rearmT: 0, ejectT: 0, hintT: 0, spiT: 0, lastR: false, warnT: 0 };
const ZOOMS = [2, 5, 12, 30];
const dirOf = (yaw, pitch, o = new THREE.Vector3()) => o.set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
export function enteredJet(P, j) {
  VIEW.pod = false; VIEW.rearmT = 0; VIEW.ejectT = 0; VIEW.hintT = 14;
  const f = new THREE.Vector3(0, 0, -1).applyQuaternion(j.q); P.yaw = Math.atan2(-f.x, -f.z); P.pitch = Math.max(-1.4, Math.min(1.4, Math.asin(Math.max(-1, Math.min(1, f.y)))));
}
// io: { K(action), KP(action), mouseL, mouseR, wheel, P, client, me }
export function jetControls(j, dt, io) {
  const { K, KP, P } = io, c = j.ctl;
  // the rearm menu takes the number keys while it's open
  if (VIEW.rearmT > 0) {
    VIEW.rearmT -= dt;
    const pick = KP('slot1') ? 'strike' : KP('slot2') ? 'air' : KP('slot3') ? 'mixed' : null;
    if (pick) { VIEW.rearmT = 0; if (io.client) jcfg.send?.({ t: 'jet', a: 'rearm', lo: pick }); else if (startRearm(j, pick)) jcfg.msg(`Rearming · ${LOADOUTS[pick].name} · 10 s`, 2); }
  } else {
    if (KP('slot1')) j.sel = 0;
    if (KP('slot2')) { if (count(j, 'aim')) j.sel = 1; else jcfg.msg('No AIM-120s left', 1); }
    if (KP('slot3')) { if (count(j, 'gbu')) j.sel = 2; else jcfg.msg('No GBU-12s left', 1); }
  }
  if (KP('reload')) { if (canRearm(j)) { VIEW.rearmT = 8; } else jcfg.msg(j.rearmT > 0 ? 'Rearming…' : onOwnField(j) ? 'Stop the jet to rearm' : 'Land at your own airfield and stop to rearm', 1.6); }
  j.throttle = Math.max(0, Math.min(1, j.throttle + ((K('fwd') ? 1 : 0) - (K('back') ? 1 : 0)) * 0.55 * dt));
  if (KP('frag')) { if (j.onGround) jcfg.msg('The gear stays down on the ground', 1); else { j.gear = !j.gear; jcfg.msg(j.gear ? 'Gear down' : 'Gear up', 1); sfx('ui'); } }
  if (KP('medkit')) VIEW.cockpit = !VIEW.cockpit;
  if (KP('bandage')) { if (io.client) jcfg.send?.({ t: 'jet', a: 'flare' }); else if (!dropFlares(j) && j.flares <= 0) jcfg.msg('No flares left', 1); }
  // the targeting pod on the right mouse button
  if (io.mouseR && !VIEW.lastR) togglePod(j, P);
  VIEW.lastR = io.mouseR;
  if (VIEW.pod) podLook(j, P, io.wheel, dt, io.client);
  else { dirOf(P.yaw, P.pitch, VIEW.aim); if (j.spi && j.sel === 2 && (VIEW.spiT -= dt) <= 0 && io.client) { VIEW.spiT = 0.3; jcfg.send?.({ t: 'jet', a: 'spi', spi: [j.spi.x, j.spi.y, j.spi.z] }); } }
  // the stick: mouse aim, with the keys on top
  instructor(j, VIEW.aim);
  if (K('left') || K('right')) c.roll = (K('right') ? 1 : 0) - (K('left') ? 1 : 0);
  if (K('leanL') || K('leanR')) c.yaw = (K('leanR') ? 1 : 0) - (K('leanL') ? 1 : 0);
  if (j.onGround) { c.yaw = (K('right') || K('leanR') ? 1 : 0) - (K('left') || K('leanL') ? 1 : 0); c.pitch = j.vel.length() > 70 ? Math.max(c.pitch, VIEW.aim.y > 0.05 ? 1 : 0) : 0; }
  c.brake = K('jump');
  // weapons
  if (j.sel === 0) pilotGun(j, dt, io.mouseL && !VIEW.rearmT, io.client);
  else pilotGun(j, dt, false, io.client);
  if (io.firePressed) {
    if (j.sel === 1) { if (!count(j, 'aim')) jcfg.msg('No AIM-120s left', 1); else if (!locked(j)) jcfg.msg('No lock: hold an enemy jet in front of you', 1.2); else if (io.client) jcfg.send?.({ t: 'jet', a: 'aim', id: j.lock.id }); else fireMissile(j, j.lock); }
    if (j.sel === 2) { if (!count(j, 'gbu')) jcfg.msg('No GBU-12s left', 1); else if (io.client) { jcfg.send?.({ t: 'jet', a: 'bomb', spi: j.spi ? [j.spi.x, j.spi.y, j.spi.z] : null }); } else dropBomb(j); }
  }
  // out: stopped on the ground; in the air hold the key to eject
  if (K('use') && !io.noUse) {
    if (j.onGround && j.vel.length() < 3) { if (KP('use')) return io.client ? (jcfg.send?.({ t: 'jet', a: 'out' }), 'out') : (leaveJet(io.me, 'out'), 'out'); }
    else if ((VIEW.ejectT += dt) > 0.8) { VIEW.ejectT = 0; if (io.client) jcfg.send?.({ t: 'jet', a: 'eject' }); else leaveJet(io.me, 'eject'); return 'eject'; }
  } else VIEW.ejectT = 0;
  return null;
}
function togglePod(j, P) {
  VIEW.pod = !VIEW.pod;
  if (VIEW.pod) {
    VIEW.saved = { yaw: P.yaw, pitch: P.pitch };
    if (j.spi) aimPodAt(j, j.spi); else { const f = new THREE.Vector3(0, 0, -1).applyQuaternion(j.q); VIEW.podYaw = Math.atan2(-f.x, -f.z); VIEW.podPitch = -0.5; }
    P.yaw = 0; P.pitch = 0; VIEW.zoom = Math.max(1, VIEW.zoom);
  } else if (VIEW.saved) { P.yaw = VIEW.saved.yaw; P.pitch = VIEW.saved.pitch; }
}
function aimPodAt(j, s) { const dx = s.x - j.x, dy = s.y - j.y, dz = s.z - j.z; VIEW.podYaw = Math.atan2(-dx, -dz); VIEW.podPitch = Math.atan2(dy, Math.hypot(dx, dz)); }
function podLook(j, P, wheel, dt, client) {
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

// ---------- cameras
const cam = new THREE.Vector3(); let camInit = false, shake = 0;
const fog0 = { near: 0, far: 0 };
export function jetCamera(j, camera, P, dt, baseFov) {
  if (!fog0.far && scene.fog) { fog0.near = scene.fog.near; fog0.far = scene.fog.far; }
  if (camera.far !== 16000) { camera.far = 16000; camera.updateProjectionMatrix(); }
  const alt = Math.max(0, j.y - Math.max(heightAt(j.x, j.z), WATER));
  if (scene.fog) { scene.fog.near = fog0.near + alt * 1.6; scene.fog.far = fog0.far + alt * 3.2; }
  shake = Math.max(0, shake - dt * 3); if (j.firing) shake = Math.min(1, shake + dt * 8);
  const sh = shake * 0.004, rx = (Math.random() - .5) * sh, ry = (Math.random() - .5) * sh;
  let fov = baseFov;
  if (VIEW.pod) {
    camera.position.copy(podEye(j)); camera.rotation.set(VIEW.podPitch, VIEW.podYaw, 0); fov = baseFov / ZOOMS[VIEW.zoom];
  } else if (VIEW.cockpit) {
    camera.position.set(0, 0.92, -4.35).applyQuaternion(j.q).add(new THREE.Vector3(j.x, j.y, j.z));
    camera.quaternion.copy(j.q); camera.rotateX(-0.06 + rx); camera.rotateY(ry);
    fov = baseFov + 6;
  } else {
    const a = dirOf(P.yaw, P.pitch), want = new THREE.Vector3(j.x, j.y, j.z).addScaledVector(a, -26).add(new THREE.Vector3(0, 5.5, 0));
    want.y = Math.max(want.y, heightAt(want.x, want.z) + 2);
    if (!camInit) { cam.copy(want); camInit = true; } else cam.lerp(want, Math.min(1, dt * 12));
    camera.position.copy(cam); camera.rotation.set(P.pitch - 0.08 + rx, P.yaw + ry, 0);
    fov = baseFov + Math.min(12, j.vel.length() * 0.03);
  }
  if (Math.abs(camera.fov - fov) > 0.01) { camera.fov += (fov - camera.fov) * Math.min(1, dt * (VIEW.pod ? 20 : 4)); camera.updateProjectionMatrix(); }
}
export function leftJet(camera) {
  VIEW.pod = false; camInit = false;
  if (camera.far !== 6000) { camera.far = 6000; camera.updateProjectionMatrix(); }
  if (scene.fog && fog0.far) { scene.fog.near = fog0.near; scene.fog.far = fog0.far; }
  hud && (hud.style.display = 'none');
}
export const podOn = () => VIEW.pod;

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
  if (!VIEW.cockpit || VIEW.pod) return;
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
  const c = hudCanvas(); c.style.display = 'block';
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
    txt(`TGP  x${ZOOMS[VIEW.zoom]}   wheel: zoom   right mouse: back`, 24, 28);
    if (j.spi) { const r = Math.hypot(j.spi.x - j.x, j.spi.y - j.y, j.spi.z - j.z); txt(`SPI  ${(r / 1000).toFixed(1)} km`, 24, 54); }
    if (j.sel === 2) { txt(j.spi ? 'LASER ON' : 'NO SPOT', W - 24, 28, 'right'); const s = bombSolution(j); txt(s.inRange ? 'IN RANGE · CLICK TO RELEASE' : 'OUT OF RANGE', W - 24, 54, 'right'); }
    const fl = shots.filter(s => s.k === 'b' && s.from === j); if (fl.length) txt(`BOMBS FALLING ${fl.length}`, W - 24, 80, 'right');
  } else {
    // where you're steering (the mouse) and where the nose actually points
    const n = scr(camera, j.x + f.x * 1500, j.y + f.y * 1500, j.z + f.z * 1500, W, H);
    const aimP = VIEW.cockpit ? scr(camera, j.x + VIEW.aim.x * 1500, j.y + VIEW.aim.y * 1500, j.z + VIEW.aim.z * 1500, W, H) : { x: W / 2, y: H / 2 };
    if (aimP) { x.beginPath(); x.arc(aimP.x, aimP.y, 9, 0, Math.PI * 2); x.stroke(); }
    if (n) { x.beginPath(); x.moveTo(n.x - 16, n.y); x.lineTo(n.x - 5, n.y); x.moveTo(n.x + 5, n.y); x.lineTo(n.x + 16, n.y); x.moveTo(n.x, n.y - 10); x.lineTo(n.x, n.y - 4); x.stroke(); }
    // gun pipper: where rounds fired now are at 800 m
    if (j.sel === 0 && n) { const t = 800 / 1300, p = scr(camera, j.x + f.x * 800 + j.vel.x * t * 0.1, j.y + f.y * 800 - 4.9 * t * t, j.z + f.z * 800 + j.vel.z * t * 0.1, W, H); if (p) { x.beginPath(); x.arc(p.x, p.y, 22, 0, Math.PI * 2); x.stroke(); x.fillRect(p.x - 1.5, p.y - 1.5, 3, 3); } }
    // enemy jets: boxes; the radar's choice gets a diamond, filled when locked
    for (const t of jets) {
      if (!t.alive || t === j || t.onGround) continue;
      const p = scr(camera, t.x, t.y, t.z, W, H); if (!p) continue;
      const d = Math.hypot(t.x - j.x, t.y - j.y, t.z - j.z); if (d > 12000) continue;
      if (t.team === j.team) { x.beginPath(); x.arc(p.x, p.y, 6, 0, Math.PI * 2); x.stroke(); continue; }
      x.strokeRect(p.x - 10, p.y - 10, 20, 20); txt(`${(d / 1000).toFixed(1)}`, p.x + 14, p.y + 12);
      if (t === j.lock) { x.beginPath(); x.moveTo(p.x, p.y - 18); x.lineTo(p.x + 18, p.y); x.lineTo(p.x, p.y + 18); x.lineTo(p.x - 18, p.y); x.closePath(); if (locked(j)) { x.globalAlpha = 0.35; x.fill(); x.globalAlpha = 1; txt('LOCK', p.x, p.y - 28, 'center'); } else { x.stroke(); x.beginPath(); x.arc(p.x, p.y, 26, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, j.lockT / 1.2)); x.stroke(); } x.stroke(); }
    }
    // bombs: the laser spot, or where a dumb release would land
    if (j.sel === 2) {
      const s = bombSolution(j);
      if (j.spi) { const p = scr(camera, j.spi.x, j.spi.y, j.spi.z, W, H); if (p) { x.beginPath(); x.moveTo(p.x, p.y - 9); x.lineTo(p.x + 9, p.y); x.lineTo(p.x, p.y + 9); x.lineTo(p.x - 9, p.y); x.closePath(); x.stroke(); } txt(s.inRange ? 'IN RANGE' : 'OUT OF RANGE', W / 2, H / 2 + 70, 'center'); }
      else { const p = scr(camera, s.x, s.y, s.z, W, H); if (p) { x.beginPath(); x.arc(p.x, p.y, 7, 0, Math.PI * 2); x.moveTo(p.x - 14, p.y); x.lineTo(p.x + 14, p.y); x.stroke(); } txt('NO LASER SPOT · right mouse for the pod', W / 2, H / 2 + 70, 'center'); }
    }
    // speed, height, heading
    box(`${Math.round(sp * 3.6)} km/h`, W / 2 - 230, H / 2, 'right');
    box(`${Math.round(alt)} m`, W / 2 + 230, H / 2, 'left');
    txt(`${Math.round(msl)} MSL`, W / 2 + 237, H / 2 + 26);
    txt(`${String(Math.round(hdg)).padStart(3, '0')}°`, W / 2, H / 2 - 170, 'center');
  }
  // the bottom line: throttle, gear, brakes, weapons
  const ab = j.throttle > 0.95;
  txt(`THR ${Math.round(j.throttle * 100)}%${ab ? ' AB' : ''}${j.gear ? '  GEAR' : ''}${j.ctl.brake ? '  BRK' : ''}`, 24, H - 84);
  const ws = [`GUN ${j.gun}`, `AIM-120 ${count(j, 'aim')}`, `GBU-12 ${count(j, 'gbu')}`];
  let wx = 24; for (let i = 0; i < 3; i++) { const s = `${i + 1} ${ws[i]}`; if (i === j.sel) { const w = x.measureText(s).width; x.strokeRect(wx - 5, H - 64, w + 10, 22); } txt(s, wx, H - 53); wx += x.measureText(s).width + 26; }
  txt(`FLR ${j.flares}   HP ${Math.max(0, Math.round(j.hp / 10))}%`, 24, H - 26);
  // warnings
  VIEW.warnT += dt; const blink = Math.floor(VIEW.warnT * 3) % 2 === 0;
  const mis = shots.some(s => s.k === 'm' && s.tgt === j);
  const ahead = j.y + j.vel.y * 4 < Math.max(heightAt(j.x + j.vel.x * 4, j.z + j.vel.z * 4), WATER) + 20 && !j.onGround;
  x.fillStyle = '#ff6a50';
  if (mis && blink) { txt('MISSILE · X FOR FLARES', W / 2, H / 2 - 120, 'center'); if ((VIEW.beep = (VIEW.beep || 0) - dt) <= 0) { VIEW.beep = 0.35; sfx('ui'); } }
  if (ahead && blink) txt('PULL UP', W / 2, H / 2 + 120, 'center');
  if (j.oob > 0) txt(`TURN BACK · ${Math.max(0, Math.ceil(12 - j.oob))} s`, W / 2, H / 2 + 150, 'center');
  if (sp < 70 && !j.onGround && blink) txt('STALL', W / 2, H / 2 + 96, 'center');
  x.fillStyle = G;
  // rearming
  if (VIEW.rearmT > 0) txt('Rearm with: 1 Strike (4 GBU-12, 2 AIM-120) · 2 Air superiority (6 AIM-120) · 3 Mixed', W / 2, H - 120, 'center');
  else if (j.rearmT > 0) txt(`Rearming · ${Math.ceil(j.rearmT)} s`, W / 2, H - 120, 'center');
  else if (canRearm(j)) txt(`${jcfg.key?.('reload') || 'R'}: rearm and change loadout · ${jcfg.key?.('use') || 'F'}: get out`, W / 2, H - 120, 'center');
  if (VIEW.ejectT > 0) txt(`Ejecting… ${Math.ceil((0.8 - VIEW.ejectT) * 10) / 10}`, W / 2, H / 2 + 180, 'center');
  // how to fly, for the first few seconds
  if ((VIEW.hintT -= dt) > 0) {
    const k = jcfg.key || (a => a);
    const lines = [`Mouse: steer (the jet turns to where you look) · ${k('fwd')}/${k('back')}: throttle (full = afterburner)`, `${k('left')}/${k('right')}: roll · ${k('leanL')}/${k('leanR')}: rudder · ${k('jump')}: brakes · ${k('frag')}: gear`,
      `1/2/3: gun / AIM-120 / GBU-12 · click: fire · right mouse: targeting pod (laser for bombs) · ${k('bandage')}: flares`, `${k('medkit')}: cockpit view · hold ${k('use')} in the air: eject · on the runway, full throttle and pull up past 270 km/h`];
    x.globalAlpha = Math.min(1, VIEW.hintT / 2); lines.forEach((s, i) => txt(s, W / 2, 90 + i * 22, 'center')); x.globalAlpha = 1;
  }
}
export function hideJetHud() { if (hud) hud.style.display = 'none'; }
void fieldOf;
