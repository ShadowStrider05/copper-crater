// Copper Crater: boot, input, camera, HUD, menus and the main loop.
import { setVegRenderer } from './realveg.js';
import * as THREE from 'three';
import { generateAsync, heightAt, MAP, MAPS, MAPID, setMap, rememberMap, opsOnly, campOnly, PLAYX, H, STREAM } from './terrain.js';
import { loadBytes, saveBytes, floats, saved as mapsSaved } from './mapcache.js';
import { buildLayout, props, TDM, SPAWN } from './layout.js';
import { buildEnvironment, setShadowRange, SUN_DIR } from './world.js';
import { setPost, postBegin, postAO, postEnd, postSun } from './post.js';
import { updateMist, setMist } from './mist.js';
import { setDetail } from './detail.js';
import { scene, sky, followSun, buildTerrain, terrainColours, buildVegetation, buildProps, updateGrass, resetGrass, updateTargets, updateLOD, wind, gfx, sun, disposeWorld, updateStreamWorld } from './world.js';
import { setFoci, updateStream, settleStream } from './stream.js';
import { resetCollide } from './collide.js';
import { clearVnav } from './vnav.js';
import { resetMap } from './bigmap.js';
import { clearGore } from './fx.js';
import { updatePlayer } from './player.js';
import { WEAPONS, OPTICS, ATTACH, TEAMS, ZEROS, build, loadWeight, weightMul } from './data.js';
import { KIT_SLOTS, stockedAttachment, supplyCaliber } from './supplies.js';
import { actors, makeActor, updateVitals, animate, wep, ammo, speedMul, kill, revive, stabilise, startDrag, releaseDrag, updateDrag, setLoadout, hooks, updateGibs , HELM_AREAS, PLATE_AREAS, chestPos } from './actors.js';
import { lightViewmodel } from './viewmodel.js';
import { VM, gunScene, gunCam, equip, updateViewmodel, lookLag, landImpulse, zeroDist, fireMode, zoomOf, scoped, vmCamera, holdMils } from './viewmodel.js';
import { updateBullets, bhooks } from './bullets.js';
import { updateNades, thooks } from './throwables.js';
import { updateFx, fxHooks } from './fx.js';
import { segment } from './collide.js';
import { jets, updateJets, nearestJet, enterJet, jcfg } from './aircraft.js';
import { cabinWalk, cabinUse, carryYaw, tryBoard, board, doorOut, canOpenChute, fallHeight, updateChutes, isTilt, updateAboard, nearOsprey, manGun, fireRampGun, rgReady, sitDown, standUp } from './osprey.js';
import { jetControls, holdFlight, holdLog, jetCamera, renderCockpit, drawJetHud, hideJetHud, leftJet, enteredJet, jetFilter, renderWorld } from './jetview.js';
import { vehicles, updateVehicles, nearestVehicle, freeSeat, enterSeat, leaveSeat, switchSeat, aimGun, fireGun, atVehicleCargo, useCargo, truckAt, vhooks, TRUCK_FULL } from './vehicles.js';
import { rearmPulse } from './supplies.js';
import { EYES } from './rangermodel.js';
import { toggleMap, updateMap, mapOpen, initMapUI } from './bigmap.js';
import { tickAI, indexFoliage, aiCfg, clearIntel } from './ai.js';
import { syncMark, syncFire, SUPPORT as REBEL_SUP, SUP_KEYS, callSupport, supportState, CAMP, newestSave as campSave, fetchPublicWar, WNET as CWNET, objectives as campObjectives, cycleTrack, giveOrder, setUseHeld, moneyLine, ORDER_NAMES, spawnChoices as campSpawns, callJeep as campJeep, callOsprey as campOsprey } from './campaign.js';
import { BM, PIECES, PIECE_KEYS, setBuildMode, buildPreview, buildPlace, aimPoint, repairInfo } from './build.js';
import { GAME, initModes, startRange, startCamp, startCampFrom, startTDM, startFront, startOpsMode, opsCommander, refreshCommanders, lobbyLeader, castVote, placeRally, spawnOptions, teamLives, updateMode, respawnPlayer, outOfZone, RADIUS, HOLD } from './mode.js';
import { rideCall, opsView, setUsing, drawOps, OTYPES, R_USE, R_HOLD, T as OPT, DIFFS, LIVES, BUDGETS } from './ops.js';
import { initOpsUI, openOpsScreen, closeOpsScreen, opsScreenOpen, updateOpsScreen, opsAnswer, objLine } from './opsui.js';
import { buildNav } from './nav.js';
import { updateDestruct } from './destruct.js';
import { SOPT } from './structs.js';
import { initAudio, sfx, setVolume, setListener, startAmbience, setMicStyle, setEars, swapSamples } from './audio.js';
import { updateCrowd, initCrowd } from './crowd.js';
import { NET, LOBBY_SIZES, initNet, netTick, startHosting, stopHosting, rehost, joinMatch, leave, isClient, cleanName, netVeh, netVote, openLobby, closeLobby, lobbyState, lobbyHost, lobbySet, lobbyRemap, lobbyPlan, lobbyLaunch, lobbyListed, lobbyRename, netDrag, opsAct, netOps, myNetId, netActor, netUpdating, netWear } from './netgame.js';
import { onlineAvailable, listMatches, PROTO } from './net.js';
import { UPD, BUILD, live, newer, initUpdates, startChecks, checkUpdate, readyToSwitch, switchTo } from './update.js';
import { loadBrain, learnInfo } from './learn.js';
import { gunPicture } from './gunshot.js';
import { squadPhoto, lobbyLineup, renderLobbyLineup, lobbyLabels, teamCss } from './lineup.js';
import { RANKS, XP, MODE_XP, lengthMul, getProgress, addXP, onProgress, isUnlocked, rankFor, lockedIn, campaignKit, catalog } from './progress.js';

const $ = id => document.getElementById(id);
const tick = () => new Promise(r => setTimeout(r, 0));
const bar = $('bar').firstElementChild;
const step = (t, k) => { $('step').textContent = t; bar.style.width = Math.round(k * 100) + '%'; return tick(); };
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------- settings and loadout
const S = { sens: 1, asens: 1, fov: 72, vol: 0.8, gfx: 'med', res: 1, perf: 1 };
try { Object.assign(S, JSON.parse(localStorage.getItem('cc-settings') || '{}')); } catch {}
const saveS = () => { try { localStorage.setItem('cc-settings', JSON.stringify(S)); } catch {} };
let LO = { primary: 'k7', att: {}, secondary: 'none', secAtt: {}, sidearm: 'p9', satt: {} };
try { const l = JSON.parse(localStorage.getItem('cc-loadout') || 'null'); if (l && WEAPONS[l.primary]) LO = { ...LO, ...l }; } catch {}
const saveLO = () => { try { localStorage.setItem('cc-loadout', JSON.stringify(LO)); } catch {} if (typeof LOS !== 'undefined' && LOS) saveLOS(); };

// ---------- renderer
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
setVegRenderer(renderer);
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.autoClear = false;
renderer.info.autoReset = false;
document.body.prepend(renderer.domElement);
const camera = new THREE.PerspectiveCamera(S.fov, 1, 0.08, 6000);
camera.rotation.order = 'YXZ'; scene.add(camera);
function applyGfx() {
  const q = S.gfx;
  setMist(q !== 'low');
  renderer.setPixelRatio((q === 'low' ? 0.75 : q === 'med' ? 1 : q === 'high' ? Math.min(devicePixelRatio, 1.5) : Math.min(devicePixelRatio, 2)) * (S.res || 1));
  renderer.shadowMap.enabled = q !== 'low'; sun.castShadow = q !== 'low';
  renderer.shadowMap.type = q === 'high' || q === 'ultra' ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
  $('perf').style.display = S.perf ? 'block' : 'none';
  const ms = q === 'ultra' ? 4096 : q === 'high' ? 2048 : 1024;
  if (sun.shadow.mapSize.x !== ms) { sun.shadow.mapSize.set(ms, ms); sun.shadow.map?.dispose(); sun.shadow.map = null; }
  setShadowRange(q === 'ultra' ? 260 : q === 'high' ? 170 : 140);
  gfx.grassRadius = q === 'low' ? 40 : q === 'med' ? 60 : q === 'high' ? 90 : 120; gfx.grassDensity = q === 'low' ? 0.6 : q === 'med' ? 0.9 : q === 'high' ? 1.15 : 1.3; gfx.view = q === 'low' ? 0.65 : q === 'med' ? 0.85 : q === 'high' ? 1.15 : 1.3;
  setPost(q); setDetail(q); if (envFor !== (q !== 'low')) { envFor = q !== 'low'; buildEnvironment(renderer, envFor); }
  resetGrass(); resize();
}
let envFor = null;
// is the sun on you? (buildings in the way, or the land): checked a few times a second, for lighting the gun in your hands
let sunT = 0, sunLit = 1;
function gunLight(dt) {
  if ((sunT -= dt) <= 0) {
    sunT = 0.15; const p = camera.position, d = SUN_DIR; sunLit = 1;
    if (segment(p.x, p.y, p.z, p.x + d.x * 160, p.y + d.y * 160, p.z + d.z * 160)) sunLit = 0;
    else for (const t of [3, 8, 20, 50, 120, 300]) if (p.y + d.y * t < heightAt(p.x + d.x * t, p.z + d.z * t)) { sunLit = 0; break; }
  }
  lightViewmodel(camera, SUN_DIR, sunLit, envFor ? scene.environment : null, dt);
}
function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix();
  gunCam.aspect = w / h; gunCam.updateProjectionMatrix();
  const sc = $('scope'); sc.width = w * Math.min(devicePixelRatio, 2); sc.height = h * Math.min(devicePixelRatio, 2);
}
addEventListener('resize', resize);

// ---------- the player
const hot = window.claude?.hot;
let ME = null, P = null;
// spectating after the last life: a free camera that shows your own side
const SPEC = { on: false, x: 0, y: 60, z: 0 };
// Operations: this side's picture of the operation (worked out here when hosting, sent by the host when joining)
let opsCache = null, opsCacheT = -1, opsMode = 'command', opsDismissed = false;
function opsNow() {
  if (GAME.mode !== 'ops') return null;
  if (isClient()) return GAME.opsView;
  if (opsCacheT !== time) { opsCacheT = time; opsCache = GAME.ops ? opsView(ME.team, ME) : null; }
  return opsCache;
}
function makeMe() {
  ME = makeActor({ team: 'A', name: 'You', isPlayer: true, loadout: LO });
  P = ME.p; equip(ME);
}

// ---------- input
const keys = new Set(), pressed = new Set();
let mouseL = false, mouseR = false, firePressed = false, wheel = 0, playing = false, locked = false, freeLook = false;
addEventListener('keydown', e => {
  if (listening) { e.preventDefault(); if (!e.repeat) finishBind(e.code); return; }
  if (e.code === 'Escape' && supplyOpen()) { closeSupply(); return; }
  if (opsScreenOpen() && !e.repeat && (e.code === 'Escape' || KB.command.includes(e.code))) { closeOps(); return; }
  if (mapOpen() && !e.repeat && (e.code === 'Escape' || KB.map.includes(e.code))) { closeMap(); return; }
  if (mapOpen()) return;
  if (opsScreenOpen()) { const n = +e.code.replace(/^Digit/, ''); if (n >= 1 && n <= 9 && opsMode === 'respawn') opsRespawn(n - 1); return; }
  if (!playing) return;
  if (['Tab', 'Space', 'AltLeft', 'AltRight', 'KeyQ'].includes(e.code) || (e.code !== 'Escape' && Object.values(KB).some(l => l.includes(e.code)))) e.preventDefault();
  if (!e.repeat) pressed.add(e.code);
  keys.add(e.code);
  if (e.code === 'Escape' && !locked) pause();
});
addEventListener('keyup', e => keys.delete(e.code));
addEventListener('blur', () => { keys.clear(); mouseL = mouseR = false; });
const cv = renderer.domElement;
// if something goes wrong, say so on screen (so it can be reported) instead of freezing silently
const errBox = document.createElement('div');
Object.assign(errBox.style || {}, { position: 'fixed', left: '10px', top: '10px', maxWidth: '520px', padding: '8px 10px', background: 'rgba(90,10,6,.88)', color: '#fff', font: '12px system-ui', borderRadius: '6px', zIndex: 50, display: 'none', whiteSpace: 'pre-wrap', pointerEvents: 'none' });
document.body.appendChild?.(errBox);
let errN = 0;
const reported = new Set();
function reportOnce(where, e) { const k = where + (e?.message || e); if (reported.has(k)) return; reported.add(k); console.error(where, e); showError(`Error in ${where}: ${e?.message || e}\n${String(e?.stack || '').split('\n').slice(1, 3).join('\n')}`); }
globalThis.__ccReport = reportOnce;
export function showError(t) { errN++; if (errN > 5 && !/graphics/.test(t)) return; errBox.textContent = t + '\n(take a screenshot of this for Claude)'; errBox.style.display = 'block'; clearTimeout(errBox._t); errBox._t = setTimeout(() => { errBox.style.display = 'none'; }, 15000); }
addEventListener('error', e => showError(`Error: ${e.message} · ${String(e.filename || '').split('/').pop()}:${e.lineno}`));
addEventListener('unhandledrejection', e => showError(`Error: ${e.reason?.message || e.reason}`));
// the graphics driver can drop the 3D view (out of memory, a driver hiccup); ask for it back instead of dying
cv.addEventListener?.('webglcontextlost', e => { e.preventDefault(); showError('The graphics driver reset the 3D view (out of graphics memory or a driver hiccup). Restoring it…'); });
cv.addEventListener?.('webglcontextrestored', () => { errBox.style.display = 'none'; });
cv.addEventListener('contextmenu', e => e.preventDefault());
cv.addEventListener('mousedown', e => {
  if (!playing) return;
  if (!locked) lock();
  if (e.button === 0) { mouseL = true; firePressed = true; } if (e.button === 2) mouseR = true;
});
addEventListener('mouseup', e => { if (e.button === 0) mouseL = false; if (e.button === 2) mouseR = false; });
addEventListener('wheel', e => { if (playing) wheel += e.deltaY; }, { passive: true });
// Browsers sometimes report a huge mouse jump while the pointer is locked (and often the jump straight back),
// which snaps the view. Raw mouse input avoids most of it; anything wildly bigger than recent movement is dropped.
let mAvg = 8, lockT = -1e9; const spikes = { n: 0 };
addEventListener('mousemove', e => {
  if (!playing || (!locked && !freeLook) || (!ME?.alive && !SPEC.on)) return;
  // just back from the map or a menu: the first moves after the mouse is captured again can carry the whole way the
  // pointer travelled while it was free, which yanked the view (and an aircraft's nose) up or down; skip them
  if (locked && performance.now() - lockT < 150) return;
  const mm = Math.hypot(e.movementX, e.movementY);
  if (locked && mm > 250 && mm > mAvg * 12) { spikes.n++; return; }
  mAvg += (Math.min(mm, 400) - mAvg) * 0.1;
  const zoomK = Math.tan(camera.fov * Math.PI / 360) / Math.tan(S.fov * Math.PI / 360);
  const k = 0.0021 * S.sens * zoomK * (VM.ads > 0.5 ? S.asens : 1);
  P.yaw -= e.movementX * k; P.pitch -= e.movementY * k;
  P.pitch = Math.max(-1.45, Math.min(1.45, P.pitch));
  lookLag(e.movementX, e.movementY);
});
function lock() {
  // raw (unaccelerated) mouse input where the browser has it; fall back to the normal lock
  const plain = () => { try { const r = cv.requestPointerLock?.(); if (r && r.catch) r.catch(() => { freeLook = true; }); } catch { freeLook = true; } };
  try { const r = cv.requestPointerLock?.({ unadjustedMovement: true }); if (r && r.catch) r.catch(plain); } catch { plain(); }
}
document.addEventListener('pointerlockchange', () => {
  locked = document.pointerLockElement === cv;
  if (locked) { freeLook = false; lockT = performance.now(); } else if (playing) pause();
});
document.addEventListener('pointerlockerror', () => { freeLook = true; });

// ---------- key bindings (saved in this browser)
// Three sets: on foot, the Ranger 4x4 and the jet. A key can only do one thing inside a set; the same key can
// mean different things in different sets (W walks on foot, drives the 4x4 and pushes the jet's nose down).
const FOOT_ACTIONS = [
  ['fwd', 'Move forward', ['KeyW']], ['back', 'Move back', ['KeyS']], ['left', 'Move left', ['KeyA']], ['right', 'Move right', ['KeyD']],
  ['sprint', 'Sprint · hold breath while aiming', ['ShiftLeft', 'ShiftRight']], ['walk', 'Walk slowly', ['AltLeft']],
  ['jump', 'Jump · vault · climb · respawn', ['Space']], ['crouch', 'Crouch · slide while sprinting', ['KeyC', 'ControlLeft']], ['prone', 'Prone', ['KeyZ']],
  ['leanL', 'Lean left', ['KeyQ']], ['leanR', 'Lean right', ['KeyE']],
  ['reload', 'Reload', ['KeyR']], ['mode', 'Fire mode', ['KeyB']], ['zeroUp', 'Zero up', ['BracketRight', 'PageUp']], ['zeroDown', 'Zero down', ['BracketLeft', 'PageDown']],
  ['slot1', 'Primary · spawn point 1', ['Digit1']], ['slot2', 'Secondary · spawn point 2', ['Digit2']], ['slot3', 'Sidearm', ['Digit3']],
  ['frag', 'Frag grenade', ['KeyG']], ['smoke', 'Smoke grenade', ['KeyH']], ['bandage', 'Bandage', ['KeyX']], ['medkit', 'Medkit', ['KeyV']], ['plate', 'Armor plate', ['Digit4']],
  ['use', 'Revive · use supplies · get in a vehicle · give up when downed', ['KeyF']], ['rally', 'Place a spawn point (squad leader)', ['KeyT']], ['board', 'Scoreboard', ['Tab']], ['map', 'Map', ['KeyM']],
  ['binos', 'Binoculars (click to range)', ['KeyN']],
  ['command', 'Command map · objectives, orders, respawn (Operations) · rebel support (Campaign)', ['KeyJ']],
  ['drag', 'Drag a downed teammate (press again to let go)', ['KeyY']],
  ['radio', 'Radio: call riders into your 4x4 · everyone out · ask for a pickup (Campaign: a 4x4 comes for you)', ['KeyK']],
  ['osprey', 'Call the Osprey to pick you up (Operations and Campaign)', ['KeyO']],
  ['tracker', 'Objective tracker on / off (Campaign)', ['KeyL']], ['trackNext', 'Track the next objective (Campaign)', ['KeyP']],
  ['syncMark', 'Sync shot (Campaign): mark the OPERA soldier you aim at (up to 3; again to unmark)', ['Digit5']], ['syncFire', 'Sync shot (Campaign): your squad fires on the marks together', ['Digit6']],
  ['build', 'Build mode on / off (Campaign): 1-8 pick, click place, R turn, right click leave', ['KeyU']], ['order', 'Next order for your squad (Campaign): follow, hold, build, attack', ['KeyI']],
];
const CAR_ACTIONS = [
  ['cFwd', 'Drive forward', ['KeyW']], ['cBack', 'Brake · reverse', ['KeyS']], ['cLeft', 'Steer left', ['KeyA']], ['cRight', 'Steer right', ['KeyD']],
  ['cBrake', 'Handbrake', ['Space']], ['cOut', 'Get out', ['KeyF']],
  ['cView', 'Inside view · follow camera', ['KeyV']],
  ['cSeat1', 'Move to the driver seat', ['Digit1']], ['cSeat2', 'Move to the roof gun', ['Digit2']], ['cSeat3', 'Move to the front passenger seat', ['Digit3']], ['cSeat4', 'Move to the rear passenger seat', ['Digit4']],
];
const JET_ACTIONS = [
  ['jDown', 'Nose down', ['KeyW']], ['jUp', 'Nose up · lift off', ['KeyS']], ['jRollL', 'Roll left', ['KeyA']], ['jRollR', 'Roll right', ['KeyD']],
  ['jYawL', 'Rudder left', ['KeyQ']], ['jYawR', 'Rudder right', ['KeyE']],
  ['jThrUp', 'Throttle up (full = afterburner)', ['ShiftLeft', 'ShiftRight']], ['jThrDn', 'Throttle down · brakes at idle', ['ControlLeft', 'ControlRight']],
  ['jGun', 'Cannon · 1st loadout when rearming', ['Digit1']], ['jAim', 'AIM-120 (F-35A) · AGM-65 Maverick (A-10C) · 2nd loadout when rearming', ['Digit2']], ['jGbu', 'Bombs (A-10C: again for the next kind) · 3rd loadout when rearming', ['Digit3']], ['jBomber', 'Rockets (A-10C: again for the next kind) · 4th loadout when rearming', ['Digit4']], ['jAim9', 'AIM-9X Sidewinder (A-10C)', ['Digit5']],
  ['jBomb', 'Drop a bomb', ['Space']], ['jPod', 'Targeting pod (laser)', ['KeyB']], ['jIr', 'Thermal view in the pod', ['KeyT']], ['jLook', 'Look around (hold)', ['KeyC']],
  ['jView', 'Cockpit view', ['KeyV']], ['jGear', 'Landing gear', ['KeyG']], ['jFlare', 'Flares (hold for salvos)', ['KeyX']], ['jChaff', 'Chaff (hold for salvos)', ['KeyZ']],
  ['jRearm', 'Rearm and change loadout (on your airfield)', ['KeyR']], ['jOut', 'Get out · hold in the air to eject', ['KeyF']],
];
const OSPREY_ACTIONS = [
  ['oFwd', 'Forward (nacelles up) · nose down (nacelles forward)', ['KeyW']], ['oBack', 'Back · nose up', ['KeyS']], ['oLeft', 'Slide left · roll left', ['KeyA']], ['oRight', 'Slide right · roll right', ['KeyD']],
  ['oYawL', 'Turn left', ['KeyQ']], ['oYawR', 'Turn right', ['KeyE']],
  ['oUp', 'Climb · throttle up (nacelles forward)', ['ShiftLeft', 'ShiftRight']], ['oDown', 'Descend · throttle down', ['ControlLeft', 'ControlRight']],
  ['oNacF', 'Tilt the nacelles forward (towards aeroplane)', ['KeyR']], ['oNacB', 'Tilt the nacelles up (towards helicopter)', ['KeyT']],
  ['oHover', 'Hover hold (autopilot: stop and hold still)', ['KeyH']], ['oRamp', 'Ramp up / down', ['KeyB']],
  ['oView', 'Cockpit view', ['KeyV']], ['oLook', 'Look around (hold)', ['KeyC']], ['oKeys', 'Show / hide the key list', ['KeyI']], ['oFlare', 'Flares (hold for salvos)', ['KeyX']], ['oChaff', 'Chaff (hold for salvos)', ['KeyZ']], ['oOut', 'Leave the seat (walk around inside)', ['KeyF']],
];
const BIND_SETS = [['foot', 'On foot', FOOT_ACTIONS], ['car', 'Ranger 4x4 and ammo truck', CAR_ACTIONS], ['jet', 'Jets (F-35A and A-10C)', JET_ACTIONS], ['osprey', 'MV-22B Osprey', OSPREY_ACTIONS]];
const ACTIONS = BIND_SETS.flatMap(([set, , list]) => list.map(([id, label, d]) => [id, label, d, set]));
// on-foot keys that still work while you are in a vehicle, so a vehicle key on them does two things at once
const IN_VEHICLE = ['board', 'map', 'command', 'radio', 'tracker', 'trackNext'];
// the 4x4 used the on-foot keys until it got its own; someone who moved those keeps their keys in the 4x4
const CAR_FROM_FOOT = { cFwd: 'fwd', cBack: 'back', cLeft: 'left', cRight: 'right', cBrake: 'jump', cOut: 'use', cSeat1: 'slot1', cSeat2: 'slot2', cSeat3: 'slot3', cSeat4: 'plate' };
const KB = {};
function resetKB(set) { for (const [id, , d, s] of ACTIONS) if (!set || s === set) KB[id] = [...d]; }
resetKB();
try {
  const s = JSON.parse(localStorage.getItem('cc-keys') || '{}');
  for (const k in s) if (KB[k] && Array.isArray(s[k])) KB[k] = s[k].filter(c => typeof c === 'string');
  if (Object.keys(s).length && !Object.keys(CAR_FROM_FOOT).some(k => k in s)) for (const [c, f] of Object.entries(CAR_FROM_FOOT)) if (Array.isArray(s[f])) KB[c] = [...KB[f]];
} catch {}
const saveKB = () => { try { localStorage.setItem('cc-keys', JSON.stringify(KB)); } catch {} };
const K = a => KB[a].some(c => keys.has(c)), KP = a => KB[a].some(c => pressed.has(c));
const KEYN = { Space: 'Space', ShiftLeft: 'Shift', ShiftRight: 'Right Shift', ControlLeft: 'Ctrl', ControlRight: 'Right Ctrl', AltLeft: 'Alt', AltRight: 'Right Alt', BracketLeft: '[', BracketRight: ']', Backquote: '`', Minus: '-', Equal: '=', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', Backslash: '\\', CapsLock: 'Caps Lock', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', PageUp: 'Page Up', PageDown: 'Page Down', MetaLeft: 'Meta', Enter: 'Enter', Backspace: 'Backspace' };
const codeName = c => KEYN[c] || c.replace(/^Key/, '').replace(/^Digit/, '').replace(/^Numpad/, 'Num ');
const kn = a => KB[a].length ? codeName(KB[a][0]) : '—';
const knAll = a => KB[a].length ? KB[a].map(codeName).join(' / ') : 'Unbound';
const actOf = id => ACTIONS.find(x => x[0] === id);
const actLabel = id => actOf(id)[1];
const setName = set => BIND_SETS.find(x => x[0] === set)[1];
// keys that do two things at once: a vehicle key that is also a map/scoreboard/command/radio key
function clashesOf(id) {
  const set = actOf(id)[3], out = [];
  for (const c of KB[id]) for (const [o, ol, , os] of ACTIONS) {
    if (o === id || !KB[o].includes(c)) continue;
    if (set !== 'foot' && os === 'foot' && IN_VEHICLE.includes(o)) out.push({ short: `${codeName(c)} is also ${ol.split(' · ')[0].toLowerCase()}`, long: `${codeName(c)} is also your ${ol.split(' · ')[0].toLowerCase()} key, so in the ${setName(set)} it will do both.` });
    else if (set === 'foot' && IN_VEHICLE.includes(id) && os !== 'foot') out.push({ short: `${codeName(c)} is also ${setName(os)}: ${ol.toLowerCase()}`, long: `${codeName(c)} is also the ${setName(os)}'s ${ol.toLowerCase()} key, so there it will do both.` });
  }
  return out;
}
let listening = null;
function finishBind(code) {
  const id = listening; listening = null;
  if (code === 'Escape') return renderBinds();
  const old = KB[id], set = actOf(id)[3]; const notes = [];
  for (const [o, , , os] of ACTIONS) if (o !== id && os === set && KB[o].includes(code)) {
    KB[o] = KB[o].filter(c => c !== code);
    if (!KB[o].length) KB[o] = old.filter(c => c !== code).slice(0, 1);
    notes.push(`${codeName(code)} was on ${actLabel(o)}, which now uses ${knAll(o)}.`);
  }
  KB[id] = [code];
  for (const cl of clashesOf(id)) notes.push(`Heads up: ${cl.long}`);
  saveKB(); sfx('ui'); renderBinds(notes.join(' '));
}
function renderBinds(note = '') {
  $('binds').innerHTML = BIND_SETS.map(([set, name, list]) => `<div class="bindHead"><h4>${esc(name)}</h4><button class="ghost" data-r="${set}">Reset ${esc(name.toLowerCase())} keys</button></div>`
    + list.map(([id, label]) => { const cl = clashesOf(id); return `<div class="bind${cl.length ? ' clash' : ''}"><span>${esc(label)}${cl.length ? `<small>${esc(cl.map(x => x.short).join(' · '))}</small>` : ''}</span><button class="ghost${listening === id ? ' on' : ''}" data-k="${id}">${listening === id ? 'Press a key…' : esc(knAll(id))}</button></div>`; }).join('')).join('');
  $('binds').querySelectorAll('[data-k]').forEach(b => b.onclick = () => { listening = listening === b.dataset.k ? null : b.dataset.k; renderBinds(); });
  $('binds').querySelectorAll('[data-r]').forEach(b => b.onclick = () => { resetKB(b.dataset.r); saveKB(); listening = null; sfx('ui'); renderBinds(`${setName(b.dataset.r)} keys are back to their defaults.`); });
  $('bindNote').textContent = note || 'Click an action, then press its new key. Esc cancels. Mouse buttons and Esc stay fixed. On foot, the 4x4 and the jet each have their own keys.';
  renderControls();
}
function renderControls() {
  const r = (k, d) => `<tr><td>${esc(k)}</td><td>${esc(d)}</td></tr>`;
  const a = r(['fwd', 'left', 'back', 'right'].map(kn).join(' '), 'Move') + r(knAll('sprint'), actLabel('sprint')) + r(knAll('crouch'), actLabel('crouch')) + r(knAll('prone'), 'Prone')
    + r(knAll('jump'), actLabel('jump')) + r(`${kn('leanL')} / ${kn('leanR')}`, 'Lean left / right') + r(knAll('walk'), 'Revive a teammate · use supplies · give up when downed');
  const b = r('Left / right click', 'Fire / aim down sights · click again to work a bolt') + r(knAll('reload'), 'Reload')
    + r(`${kn('slot1')} / ${kn('slot2')} / ${kn('slot3')} or wheel`, 'Primary / secondary / sidearm') + r('Wheel while scoped', 'Scope zoom') + r(kn('binos'), 'Binoculars: click to range, then your scope shows where to hold')
    + r(knAll('mode'), 'Fire mode') + r(`${kn('zeroDown')} and ${kn('zeroUp')}`, 'Zero down / up') + r(`${kn('frag')} / ${kn('smoke')}`, 'Frag / smoke grenade')
    + r(`${kn('bandage')} / ${kn('medkit')} / ${kn('plate')}`, 'Bandage / medkit / armor plate') + r(knAll('rally'), 'Place a spawn point (squad leader, Frontline)')
    + r(`${kn('slot1')} / ${kn('slot2')} when dead`, 'Pick a spawn point') + r(knAll('board'), 'Scoreboard') + r('Esc', 'Pause');
  const c = r(['cFwd', 'cLeft', 'cBack', 'cRight'].map(kn).join(' '), 'Ranger 4x4: drive') + r(knAll('cBrake'), '4x4: handbrake') + r(knAll('cOut'), '4x4: get out')
    + r(['cSeat1', 'cSeat2', 'cSeat3', 'cSeat4'].map(kn).join(' '), '4x4: driver / roof gun / front / rear seat') + r(knAll('cView'), '4x4 and truck: inside view from your seat / follow camera') + r('Stand by its load bed', 'Ammo truck: restocks your ammo and grenades') + r('Mouse (roof gun)', '4x4: aim and fire the roof gun');
  const d = r('Mouse', 'Jet: steer (the jet turns to where you look)') + r(`${kn('jDown')} / ${kn('jUp')}`, 'Jet: nose down / up') + r(`${kn('jRollL')} / ${kn('jRollR')}`, 'Jet: roll left / right')
    + r(`${kn('jYawL')} / ${kn('jYawR')}`, 'Jet: rudder left / right') + r(`${kn('jThrUp')} / ${kn('jThrDn')}`, 'Jet: throttle up / down (idle + down = brakes)')
    + r(`${kn('jGun')} / ${kn('jAim')} / ${kn('jGbu')}`, 'Jet: cannon / AIM-120 / GBU-12') + r(`${kn('jAim')} / ${kn('jAim9')} / ${kn('jBomber')}`, 'A-10C: AGM-65 Maverick / AIM-9X Sidewinder / rockets (again: next kind)') + r('Left / right click', 'Jet: fire / zoom') + r(knAll('jBomb'), 'Jet: drop a bomb')
    + r(`${kn('jPod')} / ${kn('jIr')}`, 'Jet: targeting pod / thermal') + r(`${kn('jFlare')} / ${kn('jChaff')}`, 'Jet: flares / chaff') + r(knAll('jLook'), 'Jet: look around (hold)')
    + r(`${kn('jView')} / ${kn('jGear')}`, 'Jet: cockpit view / gear') + r(knAll('jRearm'), 'Jet: rearm on your airfield') + r(knAll('jOut'), 'Jet: get out · hold in the air to eject');
  const e = r(['oFwd', 'oLeft', 'oBack', 'oRight'].map(kn).join(' '), 'Osprey, nacelles up: move like a helicopter · forward: fly like a jet') + r(`Mouse · ${kn('oYawL')} / ${kn('oYawR')}`, 'Osprey: turn (it turns to where you look)')
    + r(`${kn('oUp')} / ${kn('oDown')}`, 'Osprey: climb / descend (it holds its height) · nacelles forward: throttle') + r(`${kn('oNacF')} / ${kn('oNacB')} or wheel`, 'Osprey: nacelles forward / up (60 m/s to fly on the wing)')
    + r(knAll('oHover'), 'Osprey: hover hold') + r(knAll('oRamp'), 'Osprey: ramp up / down') + r(`${kn('oView')} / ${kn('oLook')}`, 'Osprey: cockpit view / look around') + r(knAll('oOut'), 'Osprey: leave the seat and walk around inside')
    + r(knAll('use'), 'Inside: the ramp switch at the back · the pilot\'s seat · the crew door (landed)') + r(knAll('use'), 'Falling: open your parachute (W/S faster / slower, the mouse steers)') + r(knAll('use'), 'Inside: man the ramp gun (kneel behind it at the back; left click fires over the open ramp)') + r('Left click', 'Osprey: fire the two 30 mm gun pods (A-10 rounds)') + r(`${kn('oFlare')} / ${kn('oChaff')}`, 'Osprey: flares / chaff') + r(knAll('oKeys'), 'Osprey: show / hide the key list') + r(knAll('osprey'), `Operations: call the Osprey to pick you up (it lands by you, ramp down) · 500 from the budget`);
  $('ctrl').innerHTML = `<table>${a}</table><table>${b}</table><table>${c}</table><table>${d}</table><table>${e}</table>`;
}
$('bindReset').onclick = () => { resetKB(); saveKB(); listening = null; sfx('ui'); renderBinds('All keys are back to their defaults.'); };
renderBinds();

// ---------- menus
// The title screen (on top of the loading art) leads to the main menu: Play (one big Campaign button, then mode,
// server and Create game, which opens the match setup), Loadouts, Armory, Settings and Controls, with your rank at the
// top right. In a match, Esc shows the same menu with a pause panel instead of the play screen.
const menu = $('menu');
let started = false;
let cargoMenu = null, cargoSeq = 0;

function pause() {
  cargoMenu = null; playing = false; menu.style.display = 'grid'; keys.clear(); pressed.clear(); firePressed = mouseL = mouseR = false;
  $('mTitle').textContent = started ? 'Paused' : 'Copper Crater';
  playLayout(); showTab('play'); renderRank();
}
// which parts of the play screen show: the pause panel in a match, the lobby, or the home screen
function playLayout() {
  const inL = !!lobbyView;
  $('pausePanel').style.display = started && !inL ? '' : 'none';
  const waiting = started && !inL && isClient() && GAME.state === 'end';
  $('resume').style.display = waiting ? 'none' : '';
  $('pausePanel').querySelector('h3').textContent = waiting ? 'Waiting for the host' : 'Paused';
  $('playHome').style.display = !started && !inL ? '' : 'none';
  $('mBack').style.display = started || inL ? 'none' : '';
  if (started) $('pauseInfo').textContent = waiting ? `${NET.hostName || 'The host'} is setting up the next match. You'll join it here when it starts.` : matchLine();
}
const matchLine = () => GAME.mode === 'camp' ? `${CAMP.kind === 'pub' ? 'The public war' : CAMP.kind === 'visit' ? `${NET.hostName || 'A friend'}'s campaign` : 'Your campaign'} · ${MAP.name}${NET.role === 'host' && NET.room ? ` · invite code ${NET.room}` : ''}` : GAME.mode === 'range' ? `Firing range · ${MAP.name}` : `${MODE_NAMES[GAME.mode] || 'Match'} · ${MAP.name}${NET.role === 'client' ? ' · online' : NET.role === 'host' && S.listed ? ' · hosting online' : ''}`;
const MODE_NAMES = { tdm: 'Team Deathmatch', front: 'Frontline', ops: 'Operations', range: 'Firing Range', camp: 'Campaign' };
let warmed = false;
function resume() { cargoMenu = null; menu.style.display = 'none'; playing = true; initAudio(); lock(); if (!warmed) { warmed = true; try { renderer.compile(scene, camera); } catch {} } last = performance.now(); $('board').style.display = 'none'; if ($('aar')) $('aar').style.display = 'none'; }
function showTab(t) {
  if (t === 'play') lobbyLoadoutSync();
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.t === t));
  document.querySelectorAll('.pane').forEach(p => p.classList.toggle('on', p.id === 'p-' + t));
  if (t === 'loadout') renderLoadout();
  if (t === 'armory') renderArmory();
  if (t === 'account') renderAccount();
  if (listening || t === 'settings') { listening = null; renderBinds(); }
}
document.querySelectorAll('#tabs button').forEach(b => b.onclick = () => { sfx('ui'); showTab(b.dataset.t); });
$('resume').onclick = resume;
$('pauseLoad').onclick = () => { sfx('ui'); showTab('loadout'); };
$('pauseSet').onclick = () => { sfx('ui'); showTab('settings'); };
$('rankBtn').onclick = () => { sfx('ui'); showTab('account'); };
$('mBack').onclick = () => { sfx('ui'); if (lobbyView) return; showTitle(); };
// buildings break or not: the host's choice for the match (saved with the settings)
$('destr').value = S.destr === false ? '0' : '1';
$('destr').onchange = () => { S.destr = $('destr').value === '1'; saveS(); };
const setDestr = on => { SOPT.on = on !== false; };

// ---------- the title screen: Play, Settings, Specifications, Support, Quit Game
const SUPPORT = 'support@wildhavengames.com';
// the browser version offers the launcher on the title screen; inside the launcher it stays hidden
function launcherAd() { const e = $('getLauncher'); if (e) e.hidden = !!globalThis.WHG?.isLauncher; }
function showTitle() {
  playing = false; menu.style.display = 'none';
  const L = $('load'); L.style.display = 'grid'; L.classList.add('ready'); closePanel();
  launcherAd();
  document.exitPointerLock?.(); setTimeout(() => $('go').focus(), 0);
}
function enterMenu(tab = 'play') {
  initAudio(); $('load').style.display = 'none'; $('hud').style.display = 'block';
  pause(); if (tab !== 'play') showTab(tab); setupOnline();
}
function openPanel(title, html) { $('tPanelH').textContent = title; $('tPanelB').innerHTML = html; $('tPanel').style.display = 'grid'; setTimeout(() => $('tPanelX').focus(), 0); }
function closePanel() { $('tPanel').style.display = 'none'; }
$('tPanelX').onclick = () => { sfx('ui'); closePanel(); $('go').focus(); };
$('tPanel').addEventListener('keydown', e => { if (e.code === 'Escape') { closePanel(); $('go').focus(); } });
$('tSettings').onclick = () => { sfx('ui'); enterMenu('settings'); };
$('tSupport').onclick = () => {
  sfx('ui');
  openPanel('Support', `<p>Found a bug, lost progress, or need a hand? Email the WildHavenGames™ team and say what happened, what you were doing and which map and mode you were on. A screenshot helps.</p>
    <div class="mail"><a href="mailto:${SUPPORT}?subject=${encodeURIComponent('Copper Crater support (build ' + BUILD + ')')}">${SUPPORT}</a><button class="ghost" id="tCopy">Copy address</button></div>
    <p class="note">Your build is ${esc(BUILD)}${globalThis.WHG?.isLauncher ? ` · launcher ${esc(globalThis.WHG.launcherVersion || '')}` : ''}. Put it in your email so we can find the problem faster.</p>${(() => { const l = holdLog(); return l.length ? `<p class="note">Aircraft flying themselves while the map or a menu was open (newest first): ${l.map(h => `${esc(h.a)} ${h.s0}→${h.s1} m/s (lowest ${h.min}${h.stall ? ', stalled' : ''}) ${h.sec} s${h.how === 'lost' ? ', lost' : ''}`).join(' · ')}</p>` : ''; })()}`);
  $('tCopy').onclick = async () => { try { await navigator.clipboard.writeText(SUPPORT); $('tCopy').textContent = 'Copied'; } catch { $('tCopy').textContent = SUPPORT; } };
};
// Specifications: estimates until the game has been measured on real PCs; your own PC underneath where it can tell
function thisPC() {
  const pc = globalThis.WHG?.pc;
  let gpu = pc?.gpu || '';
  if (!gpu) { try { const gl = renderer.getContext(), x = gl.getExtension('WEBGL_debug_renderer_info'); gpu = x ? gl.getParameter(x.UNMASKED_RENDERER_WEBGL) : ''; } catch {} }
  const cores = pc?.cpuCores || navigator.hardwareConcurrency || 0, ram = pc?.ramGB ? `${Math.round(pc.ramGB)} GB` : navigator.deviceMemory ? `at least ${navigator.deviceMemory} GB (browsers only report up to 8)` : 'not reported by the browser';
  return `${cores ? cores + ' CPU threads' : 'CPU not reported'}${pc?.cpuModel ? ' · ' + esc(pc.cpuModel) : ''} · memory ${ram}${gpu ? ' · ' + esc(String(gpu).replace(/^ANGLE \(|\)$/g, '')) : ''}`;
}
$('tSpecs').onclick = () => {
  sfx('ui');
  openPanel('Specifications', `<p>These are estimates until Copper Crater has been measured on a range of real PCs. They'll be updated as frame rates come in.</p>
    <table><tr><th>For</th><th>Processor</th><th>Memory</th><th>Graphics</th></tr>
    <tr><td>Browser modes · minimum</td><td>4 cores</td><td>8 GB</td><td>GTX 1050 class, or recent integrated graphics</td></tr>
    <tr><td>Browser modes · recommended</td><td>6 cores</td><td>16 GB</td><td>GTX 1660 or RTX 2060 class</td></tr>
    <tr><td>Campaign (launcher)</td><td>6 to 8 cores</td><td>16 GB (the game alone may use up to 8 GB)</td><td>RTX 2060 or RX 6600 class · SSD with about 5 GB free</td></tr>
    <tr><td>Hosting 100 v 100</td><td>8 cores</td><td>32 GB</td><td>As recommended, plus a fast upload connection</td></tr></table>
    <p class="note">This computer: ${thisPC()}</p>
    <p class="note">Browser modes are Team Deathmatch, Frontline, Operations and the firing range. The campaign is made for the WildHavenGames™ launcher on PC.</p>`);
};
// Quit: the launcher closes the game's window; a browser tab can't close itself, so it says so and stops the game
$('tQuit').onclick = () => {
  sfx('ui'); netOff();
  if (globalThis.WHG?.isLauncher) { try { if (globalThis.WHG.quit) { globalThis.WHG.quit(); return; } } catch {} window.close(); return; }
  try { window.close(); } catch {}
  setTimeout(() => {
    if (window.closed) return;
    try { setVolume(0); } catch {}
    openPanel('Thanks for playing', `<p>Your browser doesn't let a game close its own tab, so close this tab whenever you're ready. Your settings, loadouts and rank are saved on this computer.</p>`);
    $('tPanelX').textContent = 'Back to the title screen';
    $('tPanelX').onclick = () => { setVolume(S.vol); $('tPanelX').textContent = 'Back'; $('tPanelX').onclick = () => { sfx('ui'); closePanel(); $('go').focus(); }; closePanel(); $('go').focus(); };
  }, 150);
};

// ---------- play: mode, server, create game
const SETUP_DEF = { tdm: { size: 8, skill: 1, limit: 40 }, front: { size: 8, skill: 1, att: 'A' }, ops: { size: 8, skill: 1, att: 'A', diff: 'normal', lives: 10, minutes: 45, budget: 2000 } };
let pickMode = ['tdm', 'front', 'ops', 'range'].includes(S.pmode) ? S.pmode : 'tdm', pickSrv = ['off', 'host', 'join'].includes(S.psrv) ? S.psrv : 'off';
function renderPlayHome() {
  if (!onlineOK && pickSrv !== 'off') pickSrv = 'off';
  document.querySelectorAll('#modeCards .mcard').forEach(b => b.classList.toggle('on', b.dataset.mode === pickMode && pickSrv !== 'join'));
  document.querySelectorAll('#srvCards .mcard').forEach(b => { b.classList.toggle('on', b.dataset.srv === pickSrv); b.disabled = b.dataset.srv !== 'off' && !onlineOK; });
  $('onlineOff').style.display = onlineOK ? 'none' : '';
  const range = pickMode === 'range' && pickSrv !== 'join';
  $('srvBox').style.opacity = range ? 0.45 : 1;
  $('mapCard').style.display = range ? '' : 'none';
  $('online').style.display = pickSrv === 'join' && onlineOK ? '' : 'none';
  $('goRow').style.display = pickSrv === 'join' ? 'none' : '';
  $('createGame').textContent = range ? 'Go to the range' : 'Create game';
  $('createNote').textContent = mapLoading ? `Loading ${MAPS[mapLoading.id].name}… ${Math.round(mapLoading.k * 100)}%`
    : range ? `On ${MAP.name}` : `Opens the match setup: map, players, bots, buildings${pickSrv === 'host' ? ', and it\'s listed for others to join' : ''}`;
  $('createGame').disabled = !!mapLoading;
}
document.querySelectorAll('#modeCards .mcard').forEach(b => b.onclick = () => { sfx('ui'); pickMode = b.dataset.mode; if (pickSrv === 'join') pickSrv = S.psrv === 'host' ? 'host' : 'off'; S.pmode = pickMode; saveS(); renderPlayHome(); });
document.querySelectorAll('#srvCards .mcard').forEach(b => b.onclick = () => { if (b.disabled) return; sfx('ui'); pickSrv = b.dataset.srv; S.psrv = pickSrv; if (pickSrv !== 'join') { S.listed = pickSrv === 'host'; } saveS(); renderPlayHome(); if (pickSrv === 'join') refreshList(); });
$('createGame').onclick = () => { sfx('ui'); if (pickMode === 'range') goRange(); else createGame(pickMode); };
// the match setup for a mode, with the settings you used last time
function createGame(mode) {
  if (isClient()) leave();
  // Calder Basin is for Operations only and Harrow Reach for the campaign: make your last ordinary map first
  if ((mode !== 'ops' && opsOnly(MAPID)) || campOnly(MAPID)) {
    const back = S.lastPlain && MAPS[S.lastPlain] && !opsOnly(S.lastPlain) ? S.lastPlain : 'valley';
    loadMap(mode === 'ops' && campOnly(MAPID) ? (S.lastOps && MAPS[S.lastOps] && !campOnly(S.lastOps) ? S.lastOps : 'delta') : back, () => createGame(mode)); renderPlayHome(); return;
  }
  S.listed = pickSrv === 'host' && onlineOK; saveS();
  const saved = S.setup?.[mode] || {};
  hostLobby({ ...SETUP_DEF[mode], ...saved, mode });
}
function goRange() { netOff(); setDestr(S.destr); applyLoadout(); startRange(); started = true; equip(ME); hudMode(); beginMatch(); resume(); msg(`${MAP.name} · firing range`, 2.5); }
$('campHost').onclick = e => { e.stopPropagation(); sfx('ui'); S.campHost = !S.campHost; saveS(); mapStatus(); };
$('campHost').onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('campHost').onclick(e); } };
// which war: your own campaign (yours and invited friends', moves on only while you play) or the public one everybody shares
for (const k of $('campKind').children) {
  k.onclick = e => { e.stopPropagation(); sfx('ui'); S.campKind = k.dataset.k; saveS(); mapStatus(); };
  k.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); k.onclick(e); } };
}
// your own campaign's invite code: made once on this computer, the same every time you let friends in
function campRoom() {
  if (!S.campRoom) { const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; let c = ''; for (let i = 0; i < 6; i++) c += A[Math.floor(Math.random() * A.length)]; S.campRoom = c; saveS(); }
  return S.campRoom;
}
CAMP.myRoom = S.campRoom || '';
const campName = () => CAMP.kind === 'pub' ? 'The public war' : `${playerName()}'s campaign`;
let campBusy = false;
$('goCamp').onclick = async () => {
  sfx('ui');
  if (campBusy) return;
  if (MAPID !== 'reach') { loadMap('reach', () => $('goCamp').onclick()); return; }
  const pub = S.campKind === 'pub';
  let snap = null;
  if (pub) {
    if (!onlineOK) { netUI.status('The public war needs an internet connection. Pick My own campaign to play on your own.'); msg('The public war needs an internet connection', 4); return; }
    // someone is already running the public war: join their game; otherwise carry it on from the server's latest copy
    campBusy = true; $('campCta').textContent = 'Finding the public war…';
    let pw = null; try { pw = await fetchPublicWar(); } catch {}
    campBusy = false; mapStatus();
    if (pw?.host) { CAMP.kind = 'pub'; joinFromList(pw.host, 'reach'); return; }
    const local = campSave('pub'); snap = pw?.snap && (!local || (pw.snap.t || 0) >= (local.t || 0)) ? pw.snap : local;
  }
  netOff(); setDestr(S.destr);
  CAMP.kind = pub ? 'pub' : 'own'; CAMP.myRoom = campRoom(); CAMP.room = pub ? '' : CAMP.myRoom;
  startCamp(snap); applyLoadout(); started = true; equip(ME); hudMode(); beginMatch(); resume();
  // the public war is always listed, so anyone can join it; your own campaign only with its invite code, if you let friends in
  if (pub) startHosting(campName(), playerName());
  else if (S.campHost && onlineOK) startHosting(campName(), playerName(), CAMP.room);
  if (!pub && S.campHost && onlineOK) setTimeout(() => msg(`Friends can join your campaign with the invite code ${CAMP.room}`, 9), 9500);
  const lk = lockedIn(LO);
  const first = campObjectives(ME)[0], lock = lk.length ? ` · ${lk.length} locked item${lk.length > 1 ? 's' : ''} swapped for your rank` : '';
  msg(GAME.msg || (first ? `${first.text}, ${fmtD(Math.hypot(first.x - ME.p.x, first.z - ME.p.z))} ${dirName(first.x - ME.p.x, first.z - ME.p.z)}. Follow the marker · ${kn('tracker')} tracker · ${kn('map')} war map${lock}` : `Campaign · ${MAP.name}${lock}`), 9);
};
$('again').onclick = () => {
  sfx('ui'); $('board').style.display = 'none'; $('aar').style.display = 'none';
  // someone else's match: wait in the lobby area until the host starts the next one
  if (isClient()) { pause(); return; }
  // everyone goes back to the match setup with the same settings
  if (lastLobby) { hostLobby(lastLobby); return; }
  createGame(GAME.mode === 'ops' || GAME.mode === 'front' ? GAME.mode : 'tdm');
};
function opsIntro() {
  const V = opsNow(); if (!V) return;
  const att = ME.team === V.att, cmd = V.cmd === myNetId();
  msg(`Operations · ${att ? `attacking: ${V.of} objectives, hidden from the enemy` : `defending ${V.sites.length} sites: you don't know which they're after`}${cmd ? ` · you are the commander (${kn('command')} for orders)` : ` · ${kn('command')} for the command map`}`, 6);
}
let ballotKey = '', ballotStatus = '';
function renderVote(ballot) {
  const key = ballot ? ballot.c.map(([id]) => id).join(',') : '';
  const status = ballot ? JSON.stringify(ballot) : '';
  if (status === ballotStatus) return;
  if (key && key !== ballotKey) msg('Squad leader vote open · Esc to vote', 6);
  ballotKey = key; ballotStatus = status;
  $('vote').style.display = ballot ? 'grid' : 'none';
  $('voteList').innerHTML = ballot?.voted ? '<p class="note">Vote recorded.</p>'
    : ballot ? ballot.c.map(([id, name]) => `<button data-v="${id}">${esc(name)}</button>`).join('') : '';
  $('voteList').querySelectorAll('button').forEach(b => b.onclick = () => {
    if (isClient()) netVote(+b.dataset.v);
    else { const error = castVote(ME, +b.dataset.v); if (error) msg(error); }
  });
}
function leaveMatch() { endMatch(true); netOff(); $('board').style.display = 'none'; $('aar').style.display = 'none'; started = false; startRange(); hudMode(); pause(); }
$('toMenu').onclick = () => { sfx('ui'); leaveMatch(); };
$('leaveMatch').onclick = () => { sfx('ui'); leaveMatch(); };
const bind = (id, key, fmt, after) => {
  const el = $(id), out = $(id + 'V'); el.value = S[key]; if (out) out.textContent = fmt(S[key]);
  el.oninput = () => { S[key] = +el.value; if (out) out.textContent = fmt(S[key]); saveS(); after?.(); };
};
bind('sens', 'sens', v => (+v).toFixed(1)); bind('asens', 'asens', v => (+v).toFixed(1));
bind('res', 'res', v => Math.round(v * 100), () => applyGfx());
$('micSel').value = S.mic ? '1' : '0'; setMicStyle(!!S.mic); $('micSel').onchange = () => { S.mic = +$('micSel').value; saveS(); setMicStyle(!!S.mic); };
$('perfSel').value = String(S.perf); $('perfSel').onchange = () => { S.perf = +$('perfSel').value; saveS(); applyGfx(); };
bind('fov', 'fov', v => v); bind('vol', 'vol', v => Math.round(v * 100), () => setVolume(S.vol));
$('gfx').value = S.gfx; $('gfx').onchange = () => { S.gfx = $('gfx').value; saveS(); applyGfx(); };

const kitNow = () => GAME.mode === 'camp' ? campaignKit(LO) : { ...LO };
function applyLoadout() { setLoadout(ME, kitNow()); if (GAME.mode === 'range' && ME.alive) { ME.ammo = ME.weps.map(w => ({ mag: w.mag, reserve: w.reserve })); } equip(ME); }
let loSlot = 'primary';
const lists = Object.fromEntries(KIT_SLOTS.map(([slot, , ids]) => [slot, ids]));
const attKey = Object.fromEntries(KIT_SLOTS.map(([slot, att]) => [slot, att]));
// pictures of the guns (gunshot.js): drawn a few at a time so opening the screen doesn't stall
const GPQ = []; let gpBusy = false;
function gunImg(id, att, w, h) { return id && WEAPONS[id] ? `<img class="gp" alt="" data-gid="${esc(id)}" data-gatt="${esc(JSON.stringify(att || {}))}" data-w="${w}" data-h="${h}">` : ''; }
function fillGunPics(root) {
  root.querySelectorAll('img[data-gid]:not([src])').forEach(i => GPQ.push(i));
  if (gpBusy || !GPQ.length) return; gpBusy = true;
  const step = () => {
    const t0 = performance.now();
    while (GPQ.length && performance.now() - t0 < 14) {
      const i = GPQ.shift(); if (!i.isConnected || i.getAttribute('src')) continue;
      let att = {}; try { att = JSON.parse(i.dataset.gatt || '{}'); } catch {}
      const u = gunPicture(renderer, i.dataset.gid, att, +i.dataset.w, +i.dataset.h); if (u) i.src = u; else i.remove();
    }
    if (GPQ.length) requestAnimationFrame(step); else gpBusy = false;
  };
  requestAnimationFrame(step);
}
function renderShowcase(kit) {
  const box = $('loShow'); if (!box) return;
  const desc = (id, att) => { const b = build(id, att || {}), w = WEAPONS[id]; const bits = [b.att.optic && b.att.optic !== 'iron' ? OPTICS[b.att.optic]?.name : '', ...['muzzle', 'under', 'mag'].map(k => b.att[k] && w.slots?.[k]?.length > 1 && b.att[k] !== w.slots[k][0] ? ATTACH[k][b.att[k]]?.name : '')].filter(Boolean); return `${esc(w.cls)} · ${esc(w.cal)}${bits.length ? ' · ' + esc(bits.join(', ')) : ''}`; };
  const bay = (slot, label, main, w, h) => { const id = slot === 'sidearm' ? kit.sidearm || 'p9' : kit[slot], att = kit[attKey[slot]] || {};
    return `<div class="bay${main ? ' main' : ''}"><div class="k">${label}</div>${id && id !== 'none' && WEAPONS[id] ? `<div class="pic">${gunImg(id, att, w, h)}</div><div><b>${esc(WEAPONS[id].name)}</b><small>${desc(id, att)}</small></div>` : '<div class="pic none">Nothing carried</div><div></div>'}</div>`; };
  box.innerHTML = bay('primary', 'Primary', true, 640, 230) + bay('secondary', 'Secondary', false, 420, 160) + bay('sidearm', 'Sidearm', false, 320, 160);
  fillGunPics(box);
}
function updateKit(kit, key, value) {
  if (cargoMenu?.pending) { renderLoadout(); return; }
  kit[key] = value;
  if (!cargoMenu) { saveLO(); if (GAME.mode === 'range') applyLoadout(); }
  renderLoadout();
}
function renderLoadout() {
  const kit = cargoMenu?.draft || LO, stock = cargoMenu?.stock;
  if (!cargoMenu) renderSlots();
  renderShowcase(kit);
  $('cargoTools').style.display = cargoMenu ? 'grid' : 'none';
  $('loadoutNote').style.display = cargoMenu ? 'none' : '';
  $('cargoApply').disabled = !!cargoMenu && (cargoMenu.pending || !stock);
  const tabs = `<div style="display:flex;gap:6px;margin-bottom:8px">${['primary', 'secondary', 'sidearm'].map(k => `<button data-slot="${k}" style="${loSlot === k ? '' : 'background:#2a271f'}">${k[0].toUpperCase() + k.slice(1)}</button>`).join('')}</div>`;
  $('guns').innerHTML = tabs + lists[loSlot].map(id => id === 'none' ? `<button data-g="none" class="${(kit.secondary || 'none') === 'none' ? 'on' : ''}">Nothing<span>travel light</span></button>`
    : `<button data-g="${id}" class="${kit[loSlot] === id ? 'on' : ''}">${gunImg(id, {}, 240, 92)}<span class="gname">${esc(WEAPONS[id].name)}</span><span>${esc(WEAPONS[id].cls)} · ${esc(WEAPONS[id].cal)}${stock ? ` · ${stock.guns[id]} in 4x4` : ''}${stock ? '' : lockNote(id)}</span></button>`).join('');
  $('guns').querySelectorAll('button[data-slot]').forEach(b => b.onclick = () => { loSlot = b.dataset.slot; renderLoadout(); sfx('ui'); });
  fillGunPics($('guns'));
  $('guns').querySelectorAll('button[data-g]').forEach(b => b.onclick = () => {
    if (cargoMenu?.pending || b.dataset.g === kit[loSlot]) return;
    kit[attKey[loSlot]] = {}; updateKit(kit, loSlot, b.dataset.g); sfx('ui');
  });
  const id = kit[loSlot];
  const wt = loadWeight(kit), mul = weightMul(wt);
  const summary = `<p class="note">Carrying ${esc(WEAPONS[kit.primary].name)}${kit.secondary && kit.secondary !== 'none' ? ', ' + esc(WEAPONS[kit.secondary].name) : ''} and ${esc(WEAPONS[kit.sidearm || 'p9'].name)} · weight ${wt.toFixed(1)} · move speed ${Math.round(mul * 100)}%${!cargoMenu && started && GAME.mode !== 'range' ? ' · changes apply when you next respawn' : ''}</p>`;
  if (!id || id === 'none') { $('atts').innerHTML = summary; $('stats').innerHTML = ''; return; }
  const w = WEAPONS[id], cur = build(id, kit[attKey[loSlot]] || {});
  const names = { optic: 'Optic', muzzle: 'Muzzle', under: 'Underbarrel', mag: 'Magazine' };
  $('atts').innerHTML = summary + Object.keys(w.slots).filter(k => w.slots[k].length > 1).map(k => `<label>${names[k]}<select data-s="${k}">${w.slots[k].map(v => {
    const key = stockedAttachment(id, k, v);
    return `<option value="${v}" ${cur.att[k] === v ? 'selected' : ''}>${esc(k === 'optic' ? OPTICS[v].name : ATTACH[k][v].name)}${stock && key ? ` (${stock.attachments[key]} in 4x4)` : ''}${!stock && !isUnlocked(k + ':' + v) ? ` · campaign: ${RANKS[rankFor(k + ':' + v)].name}` : ''}</option>`;
  }).join('')}</select><span></span></label>`).join('')
    + `<p class="note">${esc(Object.keys(w.slots).filter(k => k !== 'optic').map(k => ATTACH[k][cur.att[k]]?.note).filter(Boolean).join(' · '))}</p>`;
  $('atts').querySelectorAll('select').forEach(sel => sel.onchange = () => updateKit(kit, attKey[loSlot], { ...cur.att, [sel.dataset.s]: sel.value }));
  const st = w.launcher ? [['Blast', cur.blast.dmg / 350], ['Blast radius', cur.blast.r / 8], ['Handling', 1 - Math.min(1, cur.ads / 0.6)], ['Rounds', Math.min(1, (cur.mag + cur.reserve) / 10)]]
    : [['Damage', cur.dmg / 220], ['Fire rate', Math.min(1, cur.rpm / 1100)], ['Range', cur.falloff[1] / 1400], ['Control', 1 - Math.min(1, cur.kick / 0.08)], ['Handling', 1 - Math.min(1, cur.ads / 0.55)], ['Magazine', Math.min(1, cur.mag / 100)]];
  $('stats').innerHTML = `<p style="margin:10px 0 4px;font:600 18px 'Barlow Condensed'">${esc(cur.name)} · ${cur.mag} round${cur.mag > 1 ? 's' : ''}${w.launcher ? ` + ${cur.reserve} spare` : ` · ${cur.rpm} rpm · ${Math.round(cur.v0)} m/s`}</p>` + st.map(([n, v]) => `<div>${n}<i style="width:${Math.max(4, Math.round(v * 100))}%"></i></div>`).join('')
    + (stock ? `<p class="note">${stock.ammo[supplyCaliber(cur)]} rounds in this 4x4 for this weapon.</p>` : '');
}

// ---------- saved loadouts: up to six, named; LO is always the one you're on (saved as before in 'cc-loadout')
const LO_MAX = 6;
let LOS = null;
try { LOS = JSON.parse(localStorage.getItem('cc-loadouts') || 'null'); } catch {}
if (!LOS || !Array.isArray(LOS.list) || !LOS.list.length) LOS = { on: 0, list: [{ name: 'Loadout 1', kit: { ...LO } }] };
LOS.list = LOS.list.filter(x => x && x.kit && WEAPONS[x.kit.primary]).slice(0, LO_MAX); if (!LOS.list.length) LOS.list = [{ name: 'Loadout 1', kit: { ...LO } }];
LOS.on = Math.min(Math.max(0, LOS.on | 0), LOS.list.length - 1);
LO = { ...LO, ...LOS.list[LOS.on].kit };
const saveLOS = () => { LOS.list[LOS.on].kit = { ...LO }; try { localStorage.setItem('cc-loadouts', JSON.stringify(LOS)); } catch {} };
const kitLine = k => [k.primary, k.secondary !== 'none' && k.secondary, k.sidearm || 'p9'].filter(id => id && WEAPONS[id]).map(id => WEAPONS[id].name).join(' · ');
function renderSlots() {
  const box = $('loSlots'); if (!box) return;
  box.innerHTML = LOS.list.map((x, i) => {
    const lk = lockedIn(x.kit);
    return `<button class="lslot ${i === LOS.on ? 'on' : ''}" data-i="${i}"><b>${esc(x.name)}</b>${gunImg(x.kit.primary, x.kit[attKey.primary], 320, 108)}<small>${esc(kitLine(x.kit))}</small>${lk.length ? `<span class="lkw">Campaign: ${lk.length} locked</span>` : ''}</button>`;
  }).join('') + `<div style="display:flex;gap:6px;flex-wrap:wrap">${LOS.list.length < LO_MAX ? '<button class="ghost" id="loNew">New</button>' : ''}<button class="ghost" id="loRen">Rename</button>${LOS.list.length > 1 ? '<button class="ghost" id="loDel">Delete</button>' : ''}</div>`;
  fillGunPics(box);
  box.querySelectorAll('.lslot').forEach(b => b.onclick = () => {
    if (cargoMenu) return; const i = +b.dataset.i; if (i === LOS.on) return;
    sfx('ui'); saveLOS(); LOS.on = i; LO = { ...LO, ...LOS.list[i].kit }; saveLO(); saveLOS(); if (GAME.mode === 'range') applyLoadout(); renderLoadout();
  });
  const nw = $('loNew'), rn = $('loRen'), dl = $('loDel');
  if (nw) nw.onclick = () => { sfx('ui'); saveLOS(); LOS.list.push({ name: `Loadout ${LOS.list.length + 1}`, kit: { ...LO } }); LOS.on = LOS.list.length - 1; saveLOS(); renderLoadout(); };
  if (rn) rn.onclick = () => { const n = prompt('Name this loadout', LOS.list[LOS.on].name); if (n && n.trim()) { LOS.list[LOS.on].name = n.trim().slice(0, 24); saveLOS(); renderLoadout(); } };
  if (dl) dl.onclick = () => { if (!confirm(`Delete "${LOS.list[LOS.on].name}"?`)) return; LOS.list.splice(LOS.on, 1); LOS.on = Math.max(0, LOS.on - 1); LO = { ...LO, ...LOS.list[LOS.on].kit }; saveLO(); saveLOS(); renderLoadout(); };
}
const lockNote = id => { const r = rankFor(id); return r && !isUnlocked(id) ? `<span class="lock">Campaign: ${esc(RANKS[r].name)}</span>` : ''; };

// ---------- rank, account and the armory
function renderRank() {
  const p = getProgress();
  $('rkShort').textContent = p.short; $('rkName').textContent = p.rankName;
  $('rkUser').textContent = `${playerName()} · ${p.xp.toLocaleString()} XP`;
  $('rkBar').style.width = Math.round(p.frac * 100) + '%';
}
const playerName = () => S.pname || (globalThis.WHG?.player && !globalThis.WHG.guest ? cleanName(String(globalThis.WHG.player)) : '') || 'Player';
function renderAccount() {
  const p = getProgress(), W = globalThis.WHG;
  const next = catalog().flatMap(g => g.items).filter(x => !isUnlocked(x.id)).sort((a, b) => a.rank - b.rank).slice(0, 6);
  $('account').innerHTML = `<div class="acct"><div>
      <h3 class="sec">Your account</h3>
      <div class="mode"><div class="me"><span class="rk big">${esc(p.short)}</span><div><h3>${esc(p.rankName)}</h3><p>${p.xp.toLocaleString()} XP${p.max ? ' · top rank' : ` · ${p.toNext.toLocaleString()} XP to ${esc(p.next)}`}</p><i class="xpbar" style="width:260px"><i style="width:${Math.round(p.frac * 100)}%"></i></i></div></div>
        <label>Player name<input type="text" id="acName" maxlength="18" value="${esc(S.pname || '')}" placeholder="${esc(playerName())}"><span></span></label>
        <p class="note">${W?.isLauncher ? (W.guest ? 'Playing as a guest in the WildHavenGames™ launcher. Sign in from the launcher to use your WildHavenGames™ account name.' : `Signed in to the launcher as <b>${esc(String(W.player || ''))}</b>. Your name here is what other players see in matches.`) : 'Your name is what other players see in matches. Sign-in comes with the WildHavenGames™ launcher.'}</p>
        <p class="note">Your rank, XP and loadouts are saved on this computer${W?.isLauncher ? ', in the launcher' : ' in this browser'}.</p>
      </div>
      <h3 class="sec" style="margin-top:16px">How you earn XP</h3>
      <div class="mode"><table>
        <tr><td>Kill</td><td>${XP.kill} XP, headshot +${XP.head}</td></tr><tr><td>Assist</td><td>${XP.assist} XP (you hurt them in the last 15 s)</td></tr>
        <tr><td>Score</td><td>Revives, objectives, captures and other score, 1 XP a point</td></tr>
        <tr><td>Time played</td><td>${XP.minute} XP a minute in a match</td></tr><tr><td>Finish a match</td><td>${XP.finish} XP, a win +${XP.win}, both more for longer matches (up to 3x at 30 minutes)</td></tr>
        <tr><td>Mode</td><td>Everything above x${MODE_XP.tdm} in Team Deathmatch, x${MODE_XP.front} in Frontline, x${MODE_XP.ops} in Operations, x${MODE_XP.camp} in the campaign</td></tr></table>
        <p class="note">The firing range gives no XP. Top rank takes many hundreds of hours.</p></div>
    </div><div>
      ${next.length ? `<h3 class="sec">Next in the campaign</h3><div class="arm">${next.map(x => `<div class="shut"><b>${esc(x.label)}</b><small>${esc(x.sub)}</small><em>${esc(RANKS[x.rank].name)}</em></div>`).join('')}</div>` : ''}
      <h3 class="sec">All ranks</h3>
      <div class="mode"><div class="ranks">${RANKS.map((r, i) => `<div class="${i === p.rank ? 'now' : i < p.rank ? 'done' : ''}"><span>${i + 1}. ${esc(r.name)}</span><span>${r.xp.toLocaleString()}</span></div>`).join('')}</div></div>
    </div></div>`;
  const n = $('acName');
  n.onchange = () => { S.pname = cleanName(n.value); n.value = S.pname; saveS(); if ($('pname')) $('pname').value = S.pname; renderRank(); };
}
function renderArmory() {
  const p = getProgress();
  $('armory').innerHTML = `<h3 class="sec">Armory · what the campaign lets you carry</h3>
    <p class="note" style="margin:0 0 14px">You're ${esc(p.rankName)}. In Team Deathmatch, Frontline, Operations and the firing range every weapon and attachment is open. In the campaign you earn them by rank; a locked item in your loadout is swapped for an open one when you deploy.</p>`
    + catalog().map(g => `<h3 class="sec">${esc(g.name)}</h3><div class="arm">${g.items.map(x => { const ok = isUnlocked(x.id); return `<div class="${ok ? 'open' : 'shut'}"><b>${esc(x.label)}</b><small>${esc(x.sub)}</small><em>${ok ? 'Unlocked' : `Locked · ${esc(RANKS[x.rank].name)}`}</em></div>`; }).join('')}</div>`).join('');
}

// ---------- XP: counted while you play (any mode), shown after the match
// The tally follows your kills and score as the scoreboard has them, so it works the same hosting, offline or joined.
const M = { on: false };
function beginMatch() {
  if ($('aar')) $('aar').style.display = 'none';
  for (const a of actors) a.wear = null; // what this match does to each soldier (the host's count is sent at the end)
  Object.assign(M, { on: true, mode: GAME.mode, t0: performance.now(), mins: 0, k: ME.kills | 0, s: ME.score | 0, d: ME.deaths | 0, as: ME.assists | 0, heads: 0, xp: {}, start: getProgress(), unl: new Set(catalog().flatMap(g => g.items).filter(x => isUnlocked(x.id)).map(x => x.id)), done: false, kills: 0, deaths: 0, assists: 0 });
}
function gain(src, n) { n = Math.round((n || 0) * (MODE_XP[M.mode] ?? 1)); if (n <= 0) return; M.xp[src] = (M.xp[src] || 0) + n; addXP(n, src); }
function xpTick() {
  if (!M.on || M.done || !started || !ME) return;
  const k = ME.kills | 0, s = ME.score | 0, d = ME.deaths | 0, as = ME.assists | 0;
  const dk = Math.max(0, k - M.k), ds = s - M.s, da = Math.max(0, as - M.as);
  if (k < M.k || s < M.s - 1000) { M.k = k; M.s = s; M.d = d; M.as = as; return; } // a new round reset the scoreboard
  if (dk) { gain('Kills', dk * XP.kill); M.kills += dk; }
  if (da) { gain('Assists', da * XP.assist); M.assists += da; }
  // score beyond what kills and assists gave: headshots, revives, objectives, captures
  const extra = ds - dk * 100 - da * 50;
  if (extra > 0) gain('Teamwork and objectives', extra * XP.score);
  if (d > M.d) M.deaths += d - M.d;
  M.k = k; M.s = s; M.d = d; M.as = as;
  if (GAME.mode !== 'range' && GAME.state === 'play') { const mins = Math.floor((performance.now() - M.t0) / 60000); if (mins > M.mins) { gain('Time played', (mins - M.mins) * XP.minute); M.mins = mins; } }
}
setInterval(xpTick, 1000);
GAME.onPlayerAssist = () => {};
onProgress((p, n, why) => {
  renderRank();
  if (p.up && started) msg(`Promoted to ${p.rankName}`, 4);
});
// a match ended: finishing and winning pay out, then the after-action report shows under the scoreboard
function endMatch(left = false) {
  if (!M.on || M.done) return;
  xpTick(); M.done = true;
  if (left || M.mode === 'range' || M.mode === 'camp') { M.on = false; return; }
  const won = !!GAME.winner && GAME.winner === ME.team, len = lengthMul((performance.now() - M.t0) / 60000);
  gain('Match finished', XP.finish * len); if (won) gain('Win', XP.win * len);
  M.won = won; renderAAR();
}
{ let was = GAME.state; setInterval(() => { if (GAME.state === 'end' && was !== 'end') { sendWear(); endMatch(false); } was = GAME.state; }, 500); }
// the host tells everyone what the match did to each soldier: damage per body part, lost limbs, deaths
function sendWear() {
  if (NET.role !== 'host') return;
  const r2 = v => Math.round(v * 100) / 100;
  try { netWear(actors.filter(a => a.wear).map(a => [a.id, Object.fromEntries(Object.entries(a.wear.d).map(([k, v]) => [k, r2(v)])), a.wear.lost, a.wear.deaths])); } catch (e) { reportOnce('squad photo data', e); }
}
// the squad for the photo: you in the middle, the other players on your side, then the soldiers who scored most
function squadMembers(worn) {
  if (!ME) return [];
  const side = actors.filter(a => a !== ME && a.team === ME.team && a.body).sort((a, b) => (!!a.ai - !!b.ai) || (b.score | 0) - (a.score | 0)).slice(0, 6);
  const list = side.slice(); list.splice(Math.floor(side.length / 2), 0, ME);
  const none = { d: {}, lost: {}, deaths: 0 };
  return list.map(a => ({ name: a === ME ? (S.pname || ME.name || 'You') : a.name || '', team: a.team, skin: a.skin | 0, gun: a.loadout?.primary, att: a.loadout?.att, wear: worn ? a.wear || none : null }));
}
function drawPhotos() {
  const box = $('aarPhotos'); if (!box || !ME) return;
  try {
    const mem = squadMembers(true), cap = `${TEAMS[ME.team]?.name || 'The squad'}, ${MAP.name}`, w = 760, h = 360;
    const before = squadPhoto(renderer, mem.map(m => ({ ...m, wear: null })), false, { w, h, caption: cap + ' · before' });
    const after = squadPhoto(renderer, mem, true, { w, h, caption: cap + ' · after' });
    before.className = 'ph'; after.className = 'ph';
    box.querySelector('.phB').replaceChildren(before); box.querySelector('.phA').replaceChildren(after);
    box.style.display = '';
  } catch (e) { console.warn('squad photo', e); box.style.display = 'none'; } // the photo is a nice extra: if it can't be taken, the report goes on without it
}
function renderAAR() {
  const box = $('aar'); if (!box) return;
  const p = getProgress(), s0 = M.start, total = Object.values(M.xp).reduce((a, b) => a + b, 0);
  const newly = catalog().flatMap(g => g.items).filter(x => isUnlocked(x.id) && !M.unl.has(x.id));
  const ups = p.rank - s0.rank;
  const mins = Math.max(1, Math.round((performance.now() - M.t0) / 60000));
  box.innerHTML = `<div class="aarIn">
    <div id="aarPhotos" style="display:none"><div class="phB"></div><div class="phA"></div></div>
    <div class="aarStats"><div class="aarHead"><span class="rk big">${esc(p.short)}</span><div style="flex:1;min-width:0">
      <div class="aarK">After action report · ${esc(MODE_NAMES[M.mode] || 'Match')} · ${esc(MAP.name)} · ${mins} min${M.won ? ' · victory' : ''}${(MODE_XP[M.mode] ?? 1) !== 1 ? ` · XP x${MODE_XP[M.mode]}` : ''}</div>
      <h3>${ups > 0 ? `Promoted to ${esc(p.rankName)}` : esc(p.rankName)}</h3>
      <div class="aarBar"><i class="old" style="width:${ups > 0 ? 0 : Math.round(s0.frac * 100)}%"></i><i class="new" style="width:0" data-w="${Math.round(p.frac * 100)}"></i></div>
      <div class="note">${p.xp.toLocaleString()} XP${p.max ? ' · top rank' : ` · ${p.toNext.toLocaleString()} to ${esc(p.next)}`}</div></div>
      <div class="aarTot">+${total.toLocaleString()}<small>XP this match</small></div></div>
    <div class="aarCols">
      <div><h4>XP earned</h4><table>${Object.entries(M.xp).map(([k, v]) => `<tr><td>${esc(k)}</td><td>+${v.toLocaleString()}</td></tr>`).join('') || '<tr><td>Nothing this time</td><td></td></tr>'}</table></div>
      <div><h4>Your match</h4><table><tr><td>Kills</td><td>${M.kills}</td></tr><tr><td>Assists</td><td>${M.assists}</td></tr><tr><td>Deaths</td><td>${M.deaths}</td></tr><tr><td>Score</td><td>${(ME.score | 0).toLocaleString()}</td></tr></table></div>
      <div><h4>${newly.length ? 'Unlocked for the campaign' : 'Next unlock'}</h4>${newly.length ? newly.map(x => `<p class="aarU">${esc(x.label)}</p>`).join('')
        : (() => { const nx = catalog().flatMap(g => g.items).filter(x => !isUnlocked(x.id)).sort((a, b) => a.rank - b.rank)[0]; return nx ? `<p class="aarU dim">${esc(nx.label)} at ${esc(RANKS[nx.rank].name)}</p>` : '<p class="note">Everything is unlocked.</p>'; })()}</div>
    </div>
    </div>
  </div>`;
  box.style.display = 'block';
  // the sequence: the squad's photos first, then your numbers
  box.classList.remove('aarNum'); drawPhotos();
  requestAnimationFrame(() => box.scrollIntoView({ block: 'start', behavior: 'smooth' }));
  clearTimeout(renderAAR.t); renderAAR.t = setTimeout(() => box.classList.add('aarNum'), $('aarPhotos')?.style.display === 'none' ? 0 : 4500);
  setTimeout(() => { const i = box.querySelector('.aarBar .new'); if (i) i.style.width = i.dataset.w + '%'; if (ups > 0) sfx('win'); }, box.classList.contains('aarNum') ? 60 : 4700);
}

// ---------- HUD
let msgT = 0, cardT = 0, hitT = 0, hbT = 0;
function msg(t, secs = 2.2) { $('msg').textContent = t; $('msg').style.opacity = 1; msgT = secs; }
function hudMode() { $('score').style.display = GAME.mode === 'tdm' ? 'flex' : 'none'; $('obj').style.display = GAME.mode === 'front' || GAME.mode === 'ops' ? 'block' : 'none'; $('marks').innerHTML = ''; }
const compC = $('compC').getContext('2d');
function drawCompass(heading) {
  const c = compC, w = 460, h = 28; c.clearRect(0, 0, w, h);
  c.fillStyle = '#efe8d8'; c.font = '600 14px "Barlow Condensed",sans-serif'; c.textAlign = 'center';
  const names = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };
  for (let d = -80; d <= 80; d += 5) {
    const a = Math.round(heading / 5) * 5 + d, x = w / 2 + (a - heading) * 3, ad = ((a % 360) + 360) % 360;
    if (names[ad] !== undefined) { c.fillStyle = ad === 0 ? '#e39a5f' : '#efe8d8'; c.fillText(names[ad], x, 20); c.fillStyle = '#efe8d8'; }
    else if (ad % 15 === 0) c.fillRect(x - 0.5, 8, 1, 9); else c.fillRect(x - 0.5, 12, 1, 5);
  }
  // teammates on the compass
  for (const a of actors) {
    if (a === ME || !a.alive || a.team !== ME.team) continue;
    let hd = Math.atan2(a.p.x - P.x, -(a.p.z - P.z)) * 180 / Math.PI; if (hd < 0) hd += 360;
    let dd = hd - heading; if (dd > 180) dd -= 360; if (dd < -180) dd += 360;
    if (Math.abs(dd) < 75) { c.fillStyle = a.downed > 0 ? '#ffd060' : '#7db4ec'; c.fillRect(w / 2 + dd * 3 - 2, 23, 4, 4); }
  }
  // the campaign's objectives on the compass: the one you're tracking bigger
  if (GAME.mode === 'camp') campObjs.forEach((o, i) => {
    if (o.small) return;
    let hd = Math.atan2(o.x - P.x, -(o.z - P.z)) * 180 / Math.PI; if (hd < 0) hd += 360;
    let dd = hd - heading; if (dd > 180) dd -= 360; if (dd < -180) dd += 360;
    const x = w / 2 + Math.max(-75, Math.min(75, dd)) * 3, s = i === 0 ? 6 : 4;
    c.fillStyle = o.kind === 'take' ? '#ee7a5e' : o.kind === 'defend' ? '#7db4ec' : '#e8c070';
    c.beginPath(); c.moveTo(x, 28 - s * 1.6); c.lineTo(x + s, 28); c.lineTo(x - s, 28); c.closePath(); c.fill();
  });
  c.fillStyle = '#e39a5f'; c.fillRect(w / 2 - 1, 0, 2, 6);
}
const scopeX = $('scope').getContext('2d');
function drawScope(w) {
  const cvs = $('scope'), c = scopeX, W = cvs.width, H = cvs.height, cx = W / 2, cy = H / 2, R = Math.min(W, H) * 0.46;
  const o = OPTICS[w.optic];
  c.clearRect(0, 0, W, H);
  c.fillStyle = '#000'; c.beginPath(); c.rect(0, 0, W, H); c.arc(cx, cy, R, 0, Math.PI * 2, true); c.fill();
  const g = c.createRadialGradient(cx, cy, R * 0.8, cx, cy, R); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.85)');
  c.fillStyle = g; c.beginPath(); c.arc(cx, cy, R, 0, Math.PI * 2); c.fill();
  const ppm = (H / 2) / Math.tan(camera.fov * Math.PI / 360) * 0.001, lw = Math.max(1, H / 900);
  c.strokeStyle = '#111'; c.fillStyle = '#111'; c.lineWidth = lw;
  if (o.reticle === 'chevron') {
    c.strokeStyle = '#d83a20'; c.lineWidth = lw * 1.6;
    c.beginPath(); c.moveTo(cx - ppm * 1.2, cy + ppm * 1.2); c.lineTo(cx, cy); c.lineTo(cx + ppm * 1.2, cy + ppm * 1.2); c.stroke();
    c.strokeStyle = '#111'; c.lineWidth = lw;
    for (const m of [2.2, 4.5, 7.5]) { c.beginPath(); c.moveTo(cx - ppm * 1.4, cy + m * ppm); c.lineTo(cx + ppm * 1.4, cy + m * ppm); c.stroke(); }
    c.lineWidth = lw * 2.4; c.beginPath(); c.moveTo(cx - R, cy); c.lineTo(cx - ppm * 6, cy); c.moveTo(cx + ppm * 6, cy); c.lineTo(cx + R, cy); c.moveTo(cx, cy + ppm * 9); c.lineTo(cx, cy + R); c.stroke();
  } else {
    c.beginPath(); c.moveTo(cx - R, cy); c.lineTo(cx - ppm * 0.5, cy); c.moveTo(cx + ppm * 0.5, cy); c.lineTo(cx + R, cy);
    c.moveTo(cx, cy - R); c.lineTo(cx, cy - ppm * 0.5); c.moveTo(cx, cy + ppm * 0.5); c.lineTo(cx, cy + R); c.stroke();
    c.lineWidth = lw * 2.4; c.beginPath(); c.moveTo(cx - R, cy); c.lineTo(cx - ppm * 10, cy); c.moveTo(cx + ppm * 10, cy); c.lineTo(cx + R, cy); c.moveTo(cx, cy + ppm * 10); c.lineTo(cx, cy + R); c.stroke();
    c.lineWidth = lw; c.font = `${Math.max(10, H / 70)}px Barlow,sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle';
    for (let m = 1; m <= 10; m++) {
      const L = (m % 5 === 0 ? 0.5 : m % 2 === 0 ? 0.35 : 0.2) * ppm;
      for (const s of [-1, 1]) { c.beginPath(); c.moveTo(cx + s * m * ppm, cy - L); c.lineTo(cx + s * m * ppm, cy + L); c.stroke(); c.beginPath(); c.moveTo(cx - L, cy + s * m * ppm); c.lineTo(cx + L, cy + s * m * ppm); c.stroke(); }
      if (m % 2 === 0 && ppm > 6) { c.fillText(m, cx + m * ppm, cy + ppm * 1.2); c.fillText(m, cx - ppm * 1.3, cy + m * ppm); }
    }
    for (let m = 0.5; m < 10; m += 1) { c.beginPath(); c.moveTo(cx - ppm * 0.12, cy + m * ppm); c.lineTo(cx + ppm * 0.12, cy + m * ppm); c.stroke(); }
    c.fillStyle = '#c33'; c.beginPath(); c.arc(cx, cy, Math.max(1.2, lw * 1.3), 0, 7); c.fill();
  }
  c.fillStyle = 'rgba(239,232,216,.85)'; c.font = `600 ${Math.max(13, H / 48)}px "Barlow Condensed",sans-serif`; c.textAlign = 'center';
  c.fillText(`${zoomOf(w).toFixed(0)}x · zero ${zeroDist(w)} m${o.reticle === 'mil' ? ' · 1 mil = 1 m at 1000 m' : ''}`, cx, cy + R * 0.86);
  // with a ranged distance: where to hold, and the nearest zero to dial
  const fs = Math.max(12, H / 56); c.font = `600 ${fs}px "Barlow Condensed",sans-serif`;
  if (BINO.last && time - BINO.last.t < 120) {
    const r = BINO.last.d, hm = holdMils(w, r);
    const zs = ZEROS[w.optic], near = zs.reduce((b, z) => Math.abs(z - r) < Math.abs(b - r) ? z : b, zs[0]);
    c.fillStyle = 'rgba(255,214,120,.95)';
    c.fillText(`Ranged ${Math.round(r)} m · hold ${Math.abs(hm) < 0.05 ? 'centre' : `${Math.abs(hm).toFixed(1)} mil ${hm > 0 ? 'high' : 'low'}`}${near !== zeroDist(w) ? ` · or set zero ${near} m` : ''}`, cx, cy + R * 0.93);
    // mark the hold point on the reticle
    if (Math.abs(hm) < 12) { c.strokeStyle = 'rgba(255,170,40,.95)'; c.lineWidth = lw * 1.6; const y = cy - hm * ppm; c.beginPath(); c.moveTo(cx - ppm * 0.8, y); c.lineTo(cx - ppm * 0.25, y); c.moveTo(cx + ppm * 0.25, y); c.lineTo(cx + ppm * 0.8, y); c.stroke(); }
  }
  // a range card down the right: how far to hold for each distance with this weapon and zero
  if (o.reticle === 'mil' || o.reticle === 'chevron') {
    const z = zeroDist(w), rows = [];
    for (const r of [100, 200, 300, 400, 500, 600, 700, 800, 1000, 1200]) { if (r > w.falloff[1] * 2.2) break; rows.push([r, holdMils(w, r)]); }
    c.textAlign = 'left'; c.fillStyle = 'rgba(239,232,216,.8)';
    const x0 = cx + R * 0.58, y0 = cy - rows.length * fs * 0.55;
    c.fillText('Range  Hold', x0, y0 - fs * 1.2);
    rows.forEach(([r, hm], i) => { c.fillStyle = r === z ? 'rgba(255,214,120,.95)' : 'rgba(239,232,216,.8)'; c.fillText(`${String(r).padStart(4, ' ')} m  ${hm >= 0 ? '+' : ''}${hm.toFixed(1)}`, x0, y0 + i * fs * 1.1); });
    c.textAlign = 'center';
  }
  if (VM.ads > 0.9) { const bw = R * 0.5, by = cy + R * 0.74; c.fillStyle = 'rgba(255,255,255,.18)'; c.fillRect(cx - bw / 2, by, bw, 4); c.fillStyle = VM.gasp > 0 ? '#e0603a' : '#9fd0e6'; c.fillRect(cx - bw / 2, by, bw * VM.breath, 4); }
}
// ---------- binoculars: a laser rangefinder and a mil scale for judging distance and size
const BINO = { on: false, zoom: 7, d: null, t: 0, last: null, flash: 0, scanT: 0 };
function laseRange() {
  const o = camera.position, d = new THREE.Vector3(); camera.getWorldDirection(d);
  const MAX = 3000; let best = MAX;
  // the ground: march out, then narrow in
  let prev = 0;
  for (let s = 2; s < MAX; s += Math.min(8, 2 + s * 0.01)) {
    const x = o.x + d.x * s, y = o.y + d.y * s, z = o.z + d.z * s;
    if (y < heightAt(x, z)) { let a = prev, b = s; for (let k = 0; k < 10; k++) { const m = (a + b) / 2; if (o.y + d.y * m < heightAt(o.x + d.x * m, o.z + d.z * m)) b = m; else a = m; } best = b; break; }
    prev = s;
  }
  // buildings and walls
  const h = segment(o.x, o.y, o.z, o.x + d.x * best, o.y + d.y * best, o.z + d.z * best); if (h) best = Math.min(best, h.t * best);
  // soldiers and vehicles
  const mine = ME.veh?.v;
  for (const a of actors) { if (a === ME || !a.alive || !a.body?.root.visible || (mine && a.veh?.v === mine)) continue; const c = chestPos(a, new THREE.Vector3()), v = c.sub(o), t = v.dot(d); if (t > 0 && t < best && v.lengthSq() - t * t < 0.36) best = t; }
  for (const v of vehicles) { if (v === mine) continue; const rx = v.x - o.x, ry = v.y + 0.9 - o.y, rz = v.z - o.z, t = rx * d.x + ry * d.y + rz * d.z; if (t > 0 && t < best && rx * rx + ry * ry + rz * rz - t * t < 2.2) best = t; }
  return best >= MAX ? null : best;
}
function updateBinos(dt, inp) {
  if (inp.binos) { BINO.on = !BINO.on && ME.alive && ME.downed <= 0 && !(ME.veh && ME.veh.seat <= 1) && !ME.jet; sfx('ui'); }
  if (BINO.on && (!ME.alive || ME.downed > 0 || ME.jet || (ME.veh && ME.veh.seat <= 1))) BINO.on = false;
  P.binos = BINO.on;
  if (!BINO.on) return;
  if (wheel) { BINO.zoom = Math.max(3, Math.min(12, BINO.zoom * (wheel > 0 ? 0.85 : 1.18))); }
  // the readout updates a few times a second; a click "lases" and remembers the distance for your scope
  if ((BINO.scanT -= dt) <= 0) { BINO.scanT = 0.15; BINO.d = laseRange(); }
  if (firePressed) { const r = laseRange(); if (r) { BINO.last = { d: r, t: time }; BINO.flash = 1.2; sfx('ui'); msg(`Ranged ${Math.round(r)} m · your scope will show where to hold`, 2.5); } }
  BINO.flash = Math.max(0, BINO.flash - dt);
}
// built once per screen size, at half resolution (it is all soft edges): per pixel, how far inside the nearer eyepiece edge it is
let binoMask = null, binoKey = '';
function binoHousing(W0, H0, R0, lx0, rx0, cy0) {
  if (binoMask && binoKey === W0 + 'x' + H0) return binoMask;
  const W = Math.ceil(W0 / 2), H = Math.ceil(H0 / 2), R = R0 / 2, lx = lx0 / 2, rx = rx0 / 2, cy = cy0 / 2;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H; binoKey = W0 + 'x' + H0;
  const g = cv.getContext('2d'), img = g.createImageData(W, H), px = img.data, soft = R * 0.2;
  for (let y = 0; y < H; y++) {
    const dy2 = (y - cy) * (y - cy);
    for (let x = 0; x < W; x++) {
      const inD = R - Math.sqrt(Math.min((x - lx) * (x - lx), (x - rx) * (x - rx)) + dy2);
      const t = inD <= 0 ? 0 : Math.min(1, inD / soft);
      px[(y * W + x) * 4 + 3] = inD <= -1 ? 255 : inD <= 0 ? 255 * -inD + 235 * (1 + inD) : 235 * Math.pow(1 - t, 1.8);
    }
  }
  g.putImageData(img, 0, 0); return (binoMask = cv);
}
function drawBinos() {
  const cvs = $('scope'), c = scopeX, W = cvs.width, H = cvs.height, cx = W / 2, cy = H / 2, R = Math.min(W * 0.3, H * 0.46), lx = cx - R * 0.55, rx = cx + R * 0.55;
  c.clearRect(0, 0, W, H);
  // the housing: black with two round eyepieces that merge into one view, darkening softly toward the rim
  c.drawImage(binoHousing(W, H, R, lx, rx, cy), 0, 0, W, H);
  const ppm = (H / 2) / Math.tan(camera.fov * Math.PI / 360) * 0.001, lw = Math.max(1, H / 900);
  // mil scale: across for width and lead, down for height and drop (dark lines with a faint light edge so they show on dark ground too)
  c.beginPath(); c.moveTo(cx - ppm * 20, cy); c.lineTo(cx + ppm * 20, cy); c.moveTo(cx, cy - ppm * 2); c.lineTo(cx, cy + ppm * 8);
  for (let m = -20; m <= 20; m++) { if (!m) continue; const L = (m % 5 === 0 ? 0.6 : 0.3) * ppm; c.moveTo(cx + m * ppm, cy - L); c.lineTo(cx + m * ppm, cy); }
  for (let m = 1; m <= 8; m++) { const L = (m % 5 === 0 ? 0.6 : 0.3) * ppm; c.moveTo(cx - L, cy + m * ppm); c.lineTo(cx + L, cy + m * ppm); }
  c.lineCap = 'round'; c.strokeStyle = 'rgba(235,235,220,.35)'; c.lineWidth = lw * 3; c.stroke(); c.strokeStyle = 'rgba(15,15,15,.9)'; c.lineWidth = lw; c.stroke(); c.lineCap = 'butt';
  c.font = `${Math.max(10, H / 72)}px Barlow,sans-serif`; c.textAlign = 'center'; c.fillStyle = 'rgba(15,15,15,.9)';
  if (ppm > 3) for (let m = -20; m <= 20; m += 5) if (m) c.fillText(Math.abs(m), cx + m * ppm, cy - ppm * 0.6 - 3);
  // the rangefinder's aiming box
  c.strokeStyle = 'rgba(220,40,30,.95)'; c.lineWidth = lw * 1.4; c.strokeRect(cx - ppm * 0.6, cy - ppm * 0.6, ppm * 1.2, ppm * 1.2);
  // readout
  const d = new THREE.Vector3(); camera.getWorldDirection(d);
  const brg = ((Math.atan2(d.x, -d.z) * 180 / Math.PI) + 360) % 360, el = Math.asin(Math.max(-1, Math.min(1, d.y))) * 1000;
  c.font = `700 ${Math.max(16, H / 34)}px "Barlow Condensed",sans-serif`; c.fillStyle = BINO.flash > 0 ? '#ffd27a' : '#ff5a44';
  c.fillText(BINO.d ? `${Math.round(BINO.d)} m` : '---- m', cx, cy + R * 0.52);
  c.font = `600 ${Math.max(12, H / 56)}px "Barlow Condensed",sans-serif`; c.fillStyle = 'rgba(235,235,220,.9)';
  c.fillText(`${BINO.zoom.toFixed(0)}x · bearing ${brg.toFixed(0)}° · ${el >= 0 ? '+' : ''}${el.toFixed(0)} mil`, cx, cy + R * 0.62);
  c.fillText(BINO.last && time - BINO.last.t < 120 ? `Last ranged ${Math.round(BINO.last.d)} m · click to range · wheel to zoom` : 'click to range · wheel to zoom', cx, cy + R * 0.71);
}
const EQN = [['frag', 'frag', 'Frag'], ['smoke', 'smoke', 'Smoke'], ['bandage', 'bandage', 'Bandage'], ['medkit', 'medkit', 'Medkit'], ['plate', 'plate', 'Plates']];
let lastEq = '';
// only touch the page when something actually changed (rewriting it every frame is slow)
const _dom = {};
function setH(id, v) { if (_dom[id] !== v) { _dom[id] = v; $(id).innerHTML = v; } }
function setT(id, v) { if (_dom['t' + id] !== v) { _dom['t' + id] = v; $(id).textContent = v; } }
function updateHud(dt) {
  const w = wep(ME), am = ammo(ME);
  const sc = scoped(ME);
  $('scope').style.display = sc || BINO.on ? 'block' : 'none'; if (BINO.on) drawBinos(); else if (sc) drawScope(w);
  const spread = VM.ads > 0.3 || P.sprinting || !ME.alive || BINO.on ? 0 : 1;
  $('xh').style.opacity = spread * 0.9;
  const gap = 4 + Math.hypot(P.vx, P.vz) * 1.5 + (VM.sinceShot < 0.2 ? 5 : 0);
  $('xh').style.transform = `scale(${(1 + gap / 12).toFixed(2)})`;
  let hd = Math.atan2(-Math.sin(P.yaw), Math.cos(P.yaw)) * 180 / Math.PI; if (hd < 0) hd += 360;
  drawCompass(hd);
  setT('stance', ME.downed > 0 ? 'Downed' : P.vault ? (P.vault.kind === 'vault' ? 'Vaulting' : 'Climbing') : P.slide ? 'Sliding' : P.sprinting ? 'Sprinting' : P.inWater > 0.3 ? 'Wading' : { stand: 'Standing', crouch: 'Crouched', prone: 'Prone' }[P.stance] + (VM.rested ? ' · rested' : ''));
  setT('hpN', Math.max(0, Math.ceil(ME.hp)) + '%');
  $('hpb').style.width = Math.max(0, ME.hp) + '%'; $('hpb').style.background = ME.hp < 35 ? '#e0603a' : ME.hp < 65 ? '#e0b85a' : '#9cc47e';
  $('arb').style.width = ME.armor + '%'; setT('arN', Math.round(ME.armor) + '%'); setT('stN', Math.round(P.stamina) + '%');
  bodyFig(dt);
  const wd = [];
  if (ME.bleed > 0.05) wd.push(ME.bleed > 1 ? 'Bleeding heavily' : 'Bleeding');
  if (ME.legHurt) wd.push('Leg wound'); if (ME.armHurt) wd.push('Arm wound'); { const gone = HELM_AREAS.filter(k => ME.helm && ME.helm[k] <= 0); if (gone.length === 5) wd.push('Helmet wrecked'); else if (gone.length) wd.push('Helmet broken: ' + gone.join(', ')); const pg = PLATE_AREAS.filter(k => ME.plates && ME.plates[k] <= 0); if (pg.length) wd.push('Plate broken: ' + pg.join(', ')); }
  setT('wounds', wd.join(' · '));
  $('stam').style.width = P.stamina + '%';
  $('breath').style.width = VM.breath * 100 + '%'; $('breath').style.background = VM.gasp > 0 ? '#e0603a' : '#9fd0e6';
  const eqs = EQN.map(([k, key, n]) => `<span class="${(ME.eq[k] | 0) ? '' : 'z'}"><b>${esc(kn(key))}</b>${n} ${ME.eq[k] | 0}</span>`).join('');
  if (eqs !== lastEq) { setH('equip', eqs); lastEq = eqs; }
  setH('ammoN', `${am.mag} <small>/ ${am.reserve}</small>`);
  setT('ammoM', `${w.name} · ${({ auto: 'Auto', semi: 'Semi', bolt: 'Bolt', pump: 'Pump' })[fireMode(w)]}${VM.reload ? ' · reloading' : ''}${w.def.bolt && am.chambered === false && am.mag > 0 && VM.cycle <= 0 && !VM.reload ? ' · click to chamber' : ''}`);
  setT('ammoO', `${OPTICS[w.optic].name} · zero ${zeroDist(w)} m`);
  if (GAME.msg) { msg(GAME.msg, 3); GAME.msg = null; }
  if ((msgT -= dt) <= 0) $('msg').style.opacity = 0;
  if ((cardT -= dt) <= 0) $('card').style.display = 'none';
  if ((hitT -= dt) <= 0) $('hitm').style.opacity = 0;
  // vignettes
  $('vig').style.opacity = ME.alive ? Math.max(0, Math.min(0.9, (60 - ME.hp) / 60)) + (ME.downed > 0 ? 0.3 : 0) : 0.6;
  $('sup').style.opacity = Math.min(0.85, ME.supp * 0.9);
  if (ME.alive && ME.hp < 35 && (hbT -= dt) <= 0) { hbT = 0.9 + ME.hp / 50; sfx('heartbeat', { vol: 0.8 }); }
  // damage direction
  const dirs = $('dirs').children;
  if (ME.hitDir) { const a = Math.atan2(ME.hitDir.x, -ME.hitDir.z) * 180 / Math.PI - hd; const i = Math.floor(performance.now() / 300) % 1; dirs[i].style.transform = `rotate(${a}deg)`; dirs[i].style.opacity = Math.min(1, ME.hitDir.t); }
  else for (const d of dirs) d.style.opacity = 0;
  // action progress
  const ac = ME.action || (ME.reviving && { kind: 'revive', t: ME.reviving.reviveT, dur: 4 }) || opsAction();
  $('act').style.display = ac ? 'block' : 'none';
  if (ac) { setT('actT', { bandage: 'Bandaging', medkit: 'Using medkit', plate: 'Fitting armor plate', revive: ME.reviving && ME.reviving.reviveT < 1.5 && !ME.reviving.stab ? 'Stabilising' : 'Reviving' }[ac.kind] || ac.kind); $('actB').style.width = Math.min(100, ac.t / ac.dur * 100) + '%'; }
  // score and feed
  if (GAME.mode === 'tdm') {
    setT('scA', `${TEAMS.A.short} ${GAME.score.A}`); setT('scB', `${GAME.score.B} ${TEAMS.B.short}`);
    const t = Math.max(0, GAME.time); setT('scT', `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`);
  }
  setH('feed', GAME.feed.filter(f => !f.team || f.team === ME.team).map(f => f.info ? `<div>${esc(f.info)}</div>` : f.down
    ? `<div>${f.k ? `<span class="${f.kt === 'A' ? 'a' : 'b'}">${esc(f.k)}</span><em>downed</em>` : ''}<span class="${f.vt === 'A' ? 'a' : 'b'}">${esc(f.v)}</span>${f.k ? '' : '<em>is down</em>'}</div>`
    : `<div>${f.k && f.k !== f.v ? `<span class="${f.kt === 'A' ? 'a' : 'b'}">${esc(f.k)}</span>` : ''}<em>${esc(f.w)}${f.head ? ' · head' : ''}</em><span class="${f.vt === 'A' ? 'a' : 'b'}">${esc(f.v)}</span></div>`).join(''));
  // death / downed overlays
  const over = $('over');
  if (!ME.alive) {
    over.style.display = 'grid'; const d = GAME.deathInfo || {};
    setT('overH', d.by ? `Killed by ${d.by}` : 'You died');
    setT('overP', d.by ? `${d.w}${d.head ? ' · headshot' : ''} · ${Math.round(d.d)} m` : '');
    if (GAME.mode === 'ops') {
      setT('overQ', ME.lives <= 0 ? 'No lives left · spectating your team' : GAME.respawnT > 0 ? `Respawn in ${Math.ceil(GAME.respawnT)} s · ${ME.lives === Infinity ? 'unlimited lives' : ME.lives + ' lives left'}` : `${kn('command')}: choose a spawn point on the map · ${kn('jump')}: HQ · ${ME.lives === Infinity ? 'unlimited lives' : ME.lives + ' lives left'}`);
      if (ME.lives <= 0) { over.style.display = SPEC.on ? 'none' : 'grid'; }
    } else if (GAME.mode === 'front') {
      const opts = spawnOptions(ME);
      setT('overQ', ME.lives <= 0 ? 'No lives left · watch your team' : GAME.respawnT > 0 ? `Respawn in ${Math.ceil(GAME.respawnT)} s · ${ME.lives} lives left` : opts.map((o, i) => `${kn('slot' + (i + 1))}: ${o.name} (${Math.round(Math.hypot(o.x - GAME.front.points[GAME.front.active].x, o.z - GAME.front.points[GAME.front.active].z))} m from point)`).join(' · ') + ` · ${ME.lives} lives left`);
    } else if (GAME.mode === 'camp') {
      const opts = campSpawns(ME);
      setT('overQ', GAME.respawnT > 0 ? `Respawn in ${Math.ceil(GAME.respawnT)} s` : opts.length ? `Pick where to come back in: ${opts.map((o, i) => `${i + 1}: ${o.name} (${fmtD(o.d)})`).join(' · ')}` : `Press ${kn('jump')} to respawn`);
    } else setT('overQ', GAME.respawnT > 0 ? `Respawn in ${Math.ceil(GAME.respawnT)} s` : `Press ${kn('jump')} to respawn · Esc to change loadout`);
  } else if (ME.downed > 0) {
    over.style.display = 'grid'; setT('overH', 'Downed');
    const dragger = ME.dragBy || (performance.now() - (ME.draggedT || 0) < 400 ? { name: 'a teammate' } : null);
    setT('overP', ME.reviveT > 0 ? `Being treated… ${Math.round(ME.reviveT / 4 * 100)}%` : dragger ? `${dragger.name} is dragging you to cover${ME.stab ? ' · stabilised' : ` · bleeding out in ${Math.ceil(ME.downed)} s`}` : ME.stab ? 'Stabilised: you won\'t bleed out · wait for a teammate to revive you' : `Bleeding out in ${Math.ceil(ME.downed)} s · a teammate can stabilise or revive you`);
    setT('overQ', `Crawl with ${['fwd', 'left', 'back', 'right'].map(kn).join(' ')} · hold ${kn('use')} to give up`);
  } else over.style.display = 'none';
  // prompts: revive, ammo crate
  let hint = '';
  const a = props.ammo;
  if (GAME.mode === 'range' && a && Math.hypot(P.x - (a.x0 + a.x1) / 2, P.z - (a.z0 + a.z1) / 2) < 2.2) { hint = `Press ${kn('use')} to refill ammo`; if (KP('use')) { ME.ammo.forEach((m, i) => { m.reserve = ME.weps[i].reserve; }); ME.eq = { frag: 2, smoke: 1, bandage: 3, medkit: 1, plate: 2 }; sfx('ammo'); msg('Ammo and gear refilled', 1.2); } }
  if (GAME.mode === 'front' && ME.leader && ME.alive && GAME.front.rallies.length === 0) hint = `You are squad leader · press ${kn('rally')} to place a spawn point`;
  const rt = reviveTarget();
  const dn = !rt && !ME.dragging && ME.alive && ME.downed <= 0 ? downedNear(2.2) : null;
  if (dn) hint = `${kn('drag')} to drag ${dn.name} · get close and hold ${kn('use')} to treat`;
  if (rt) hint = `Hold ${kn('use')} to ${rt.stab ? 'revive' : 'stabilise (1.5 s) and revive (4 s)'} ${rt.name} · ${kn('drag')} to ${ME.dragging === rt ? 'let go' : 'drag'}`;
  if (ME.dragging && !K('use')) hint = `Dragging ${ME.dragging.name} · ${kn('drag')} to let go · hold ${kn('use')} to treat`;
  $('hint').style.display = hint ? 'block' : 'none'; setT('hint', hint);
  // out of bounds
  $('oob').style.display = ME.alive && ME.oobT > 0 ? 'grid' : 'none';
  if (ME.oobT > 0) setT('oobT', `${Math.max(0, 6 - ME.oobT).toFixed(0)} s`);
  if (GAME.mode === 'front' && GAME.front) drawObjective();
  drawCamp();
  if (GAME.mode === 'ops') { const h2 = drawOpsHud(); if (h2 && !rt) { $('hint').style.display = 'block'; setT('hint', h2); } }
  // scoreboard
  const inMenu = menu.style.display !== 'none', showBoard = !inMenu && (GAME.state === 'end' || K('board'));
  if (showBoard && GAME.mode !== 'range') drawBoard(); else if (GAME.state !== 'end' || inMenu) $('board').style.display = 'none';
}
const _pv = new THREE.Vector3();
function marker(id, x, y, z, html, cls) {
  let el = document.getElementById(id);
  if (!el) { el = document.createElement('div'); el.id = id; $('marks').appendChild(el); }
  _pv.set(x, y, z).project(camera);
  const vis = _pv.z < 1 && Math.abs(_pv.x) < 1.1 && Math.abs(_pv.y) < 1.1 && !scoped(ME);
  el.style.display = vis ? 'block' : 'none';
  if (vis) { el.style.left = ((_pv.x + 1) / 2 * innerWidth) + 'px'; el.style.top = ((1 - _pv.y) / 2 * innerHeight) + 'px'; if (el.dataset.h !== html) { el.innerHTML = html; el.dataset.h = html; } el.className = cls || ''; }
}
// ---------- building in the campaign (build.js): the mode, its keys and its panel, and the squad's orders
function campBuild() {
  const on = GAME.mode === 'camp' && GAME.war?.on;
  if (!on) { if (BM.on) setBuildMode(false); $('cbuild').style.display = 'none'; return; }
  setUseHeld(playing && ME.alive && !ME.veh && K('use'));
  const can = playing && ME.alive && !ME.veh && !ME.jet;
  if (!can && BM.on) setBuildMode(false);
  if (can && KP('build')) { setBuildMode(!BM.on); msg(BM.on ? `Build mode · ${PIECES[BM.k].name}` : 'Build mode off', 1.4); }
  if (playing && ME.alive && !ME.veh && !ME.jet && KP('order')) { const r = giveOrder(ME, aimPoint(camera, 60)); if (r) msg(r, 2.2); }
  if (BM.on) {
    PIECE_KEYS.forEach((k, i) => { const c = 'Digit' + (i + 1); if (pressed.has(c)) { BM.k = k; pressed.delete(c); } });
    if (KP('reload')) { BM.yaw += Math.PI / 2; for (const c of KB.reload) pressed.delete(c); }
    if (wheel) { BM.yaw += Math.sign(wheel) * Math.PI / 12; wheel = 0; }
    buildPreview(camera, ME);
    if (firePressed) { msg(buildPlace(ME), 2.6); firePressed = false; }
    mouseL = false; // (no shooting while building)
    if (mouseR) { setBuildMode(false); mouseR = false; }
  }
  const box = $('cbuild');
  if (!BM.on) { if (box.style.display !== 'none') box.style.display = 'none'; return; }
  box.style.display = 'block';
  const r = repairInfo();
  const html = `<div class="row">${PIECE_KEYS.map((k, i) => `<span class="${k === BM.k ? 'on' : ''}"><b>${i + 1}</b> ${esc(PIECES[k].name)}<em>$${PIECES[k].cost} · ${PIECES[k].mat} mat</em></span>`).join('')}</div>`
    + `<div class="st">${r ? `Click to repair this building · $${r.cost}, ${r.mat} materials` : BM.ok ? 'Click to place the plan, then hold ' + kn('use') + ' at it (or order your squad to build)' : esc(BM.why)} · ${esc(moneyLine())} · R turn · right click leave</div>`;
  if (box.dataset.h !== html) { box.innerHTML = html; box.dataset.h = html; }
}
// ---------- the campaign on the HUD: markers over every objective (with how far), and the tracker (a key shows and hides it)
let campObjs = [], campT = 0, trackerOn = true, campMk = 0;
try { trackerOn = localStorage.getItem('cc-tracker') !== '0'; } catch {}
function campKeys() {
  if (GAME.mode !== 'camp') return;
  if (KP('tracker')) { trackerOn = !trackerOn; try { localStorage.setItem('cc-tracker', trackerOn ? '1' : '0'); } catch {} msg(trackerOn ? 'Objective tracker on' : `Objective tracker off · ${kn('tracker')} to show it`, 1.6); }
  if (KP('trackNext')) { const o = cycleTrack(ME); if (o) msg(`Tracking: ${o.text}`, 2); }
}
const dirName = (dx, dz) => ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(((Math.atan2(dx, -dz) * 180 / Math.PI + 360) % 360) / 45) % 8];
const fmtD = d => d < 1000 ? `${Math.round(d / 10) * 10} m` : `${(d / 1000).toFixed(1)} km`;
function drawCamp() {
  const box = $('ctrack');
  if (GAME.mode !== 'camp' || !GAME.war?.on) { if (box.style.display !== 'none') box.style.display = 'none'; for (let i = 0; i < campMk; i++) { const el = document.getElementById('mk-c' + i); if (el) el.style.display = 'none'; } campObjs = []; return; }
  if ((campT -= 1 / 30) <= 0) { campT = 0.25; campObjs = campObjectives(ME); }
  // markers: every objective while the tracker is on, the one you're tracking when it's off; the last defenders always
  let k = 0;
  campObjs.forEach((o, i) => {
    if (!trackerOn && i > 0 && !o.small) return;
    const d = Math.hypot(o.x - P.x, o.z - P.z), y = o.y ?? heightAt(o.x, o.z) + (o.kind === 'take' ? 14 : 4);
    const cls = (o.small ? 'cf' : o.kind === 'take' ? 'ct' : o.kind === 'defend' ? 'cd' : 'cm') + (i === 0 ? ' lead' : '');
    marker('mk-c' + k++, o.x, y, o.z, o.small ? `<b>${o.icon}</b>` : `<b>${o.icon}</b><br>${esc(i === 0 || d < 400 ? o.text : '')}<small>${fmtD(d)}</small>`, cls);
  });
  for (let i = k; i < campMk; i++) { const el = document.getElementById('mk-c' + i); if (el) el.style.display = 'none'; }
  campMk = Math.max(campMk, k);
  // the tracker
  box.style.display = trackerOn ? 'block' : 'none';
  if (!trackerOn) return;
  const main = campObjs.filter(o => !o.small).slice(0, 5);
  const html = `<h4>Objectives</h4><div class="k">${esc(moneyLine())} · Squad: ${esc(ORDER_NAMES[GAME.war.order] || '')}</div>` + (main.length ? main.map((o, i) => { const d = Math.hypot(o.x - P.x, o.z - P.z); return `<div class="o${i === 0 ? ' top' : ''}"><i>${o.icon}</i><b>${esc(o.text)}</b><em>${fmtD(d)} ${dirName(o.x - P.x, o.z - P.z)}</em><span>${esc(o.sub)}</span>${o.prog > 0 ? `<div class="bar"><i style="width:${Math.min(100, o.prog * 100)}%"></i></div>` : ''}</div>`; }).join('') : '<div class="o"><span>Nothing to do nearby</span></div>')
    + `<div class="k">${kn('trackNext')} track the next one · ${kn('tracker')} hide · ${kn('map')} war map · ${kn('build')} build · ${kn('order')} squad orders</div>`;
  if (box.dataset.h !== html) { box.innerHTML = html; box.dataset.h = html; }
}
// ---------- Operations on the HUD: the objective list, markers, what Use does here, and progress
const OPT_RD = 10;
const ACTN = { plant: 'Planting charge', defuse: 'Defusing charge', take: 'Taking it', pick: 'Picking it up', return: 'Returning it', bomb: 'Defusing the bomb' };
function opsAction() {
  const V = GAME.mode === 'ops' && ME.alive ? opsNow() : null; if (!V) return null;
  if (ME.redeployT > 0) return { kind: 'Redeploying', t: OPT_RD - ME.redeployT, dur: OPT_RD };
  const s = V.sites.find(x => x.u === myNetId() && x.act); if (!s || !opsUseOn) return null;
  return { kind: s.act === 'take' && s.m === 'rescue' ? 'Freeing them' : ACTN[s.act] || 'Working', t: s.p, dur: 1 };
}
let opsMk = 0;
// riding with someone you're escorting: who it is, and the way to the nearest place to bring them
const ESC_NAME = { vip: 'VIP', pilot: 'pilot', hostage: 'hostage' };
function escortLine(v) {
  const V = GAME.mode === 'ops' ? opsNow() : null; if (!V) return '';
  const rs = V.sites.filter(s => s.rv === v.id && s.st === 'taken'); if (!rs.length) return '';
  const e = (rs[0].ex || [{ ...V.hq[ME.team], n: 'HQ' }]).sort((p, q) => Math.hypot(p.x - v.x, p.z - v.z) - Math.hypot(q.x - v.x, q.z - v.z))[0];
  return ` · ${rs.map(s => ESC_NAME[s.type] || s.type).join(' and ')} aboard: ${e.n} ${Math.round(Math.hypot(e.x - v.x, e.z - v.z))} m`;
}
function drawOpsHud() {
  const V = opsNow(); if (!V) { setT('objH', 'Operations'); return ''; }
  const amAtt = ME.team === V.att, myId = myNetId(), fmt = v => `${Math.floor(Math.max(0, v) / 60)}:${String(Math.floor(Math.max(0, v) % 60)).padStart(2, '0')}`;
  setT('objH', `${amAtt ? 'Attack' : 'Defend'} · ${fmt(V.time)} · budget ${V.budget}${V.cmd === myId ? ' · commander' : V.off.includes(myId) ? ' · officer' : ''}`);
  const list = amAtt ? V.sites : V.sites.filter(s => s.st !== 'done' && (s.al || s.st !== 'idle')).concat(V.sites.filter(s => !(s.st !== 'done' && (s.al || s.st !== 'idle'))).slice(0, 0));
  setH('objPts', V.sites.map(s => `<span class="${s.st === 'done' ? 'c' : s.al || s.st !== 'idle' ? 'a' : ''}" title="${esc(s.n)}">${esc(OTYPES[s.type].icon)}</span>`).join(''));
  const hot = V.sites.filter(s => s.st !== 'done' && (s.al || s.st === 'planted' || s.st === 'taken' || s.st === 'dropped'));
  $('objB').style.width = (V.of ? V.done / V.of * 100 : 0) + '%';
  const lines = amAtt ? V.sites.filter(s => s.st !== 'done').slice(0, 5).map(s => objLine(s, true).replace(/<[^>]+>/g, '')) : hot.length ? hot.map(s => `⚠ ${OTYPES[s.type].n} · ${s.n}${s.fuse != null ? ` · ${s.fuse} s` : ''}`) : [`${V.sites.filter(s => s.st !== 'done').length} sites · lost ${V.sites.filter(s => s.st === 'done').length}`];
  setT('objS', `${amAtt ? `${V.done} of ${V.of} done · ` : ''}${lines.join(' · ')} · lives ${ME.lives === Infinity ? '∞' : ME.lives} · ${kn('command')} map`);
  void list;
  // markers over the objectives this side can see (the nearest eight), and over anything being carried
  const near = [...V.sites].filter(s => s.st !== 'done').sort((a, b) => Math.hypot(a.x - P.x, a.z - P.z) - Math.hypot(b.x - P.x, b.z - P.z)).slice(0, 8);
  let i = 0;
  for (const s of near) {
    const x = s.st === 'taken' || s.st === 'dropped' ? s.ix : s.x, z = s.st === 'taken' || s.st === 'dropped' ? s.iz : s.z;
    const d = Math.round(Math.hypot(x - P.x, z - P.z)), hotS = s.al || s.st !== 'idle';
    marker('mk-o' + i++, x, heightAt(x, z) + 4, z, `<b style="border-color:${hotS ? '#e04030' : amAtt ? '#e8c070' : '#d8d0bc'}">${esc(OTYPES[s.type].icon)}</b><br>${d} m`);
  }
  for (; i < opsMk; i++) { const el = document.getElementById('mk-o' + i); if (el) el.style.display = 'none'; }
  opsMk = Math.max(opsMk, near.length);
  // spawn points of your side
  const sps = V.sp.filter(p => p.team === ME.team); let j = 0;
  for (const p of sps) marker('mk-s' + j++, p.x, heightAt(p.x, p.z) + 3.2, p.z, `<b>${p.n}</b><br>${Math.round(Math.hypot(p.x - P.x, p.z - P.z))} m`, 'r');
  for (; j < 8; j++) { const el = document.getElementById('mk-s' + j); if (el) el.style.display = 'none'; }
  // your side's fire missions: a red marker over the target with the time to splash, so nobody walks into it
  let q = 0;
  for (const m of (V.fm || []).slice(0, 2)) { const d = Math.round(Math.hypot(m.x - P.x, m.z - P.z)); marker('mk-a' + q++, m.x, heightAt(m.x, m.z) + 6, m.z, `<b style="border-color:#ff5030;color:#ff9060">✹</b><br><span style="color:${d < 150 ? '#ff6040' : '#ffb080'}">Artillery${m.t ? ` · ${m.t} s` : ' · landing'} · ${d} m</span>`); }
  for (; q < 2; q++) { const el = document.getElementById('mk-a' + q); if (el) el.style.display = 'none'; }
  // spectating: names over your side
  if (SPEC.on) { let k = 0; for (const a of actors) if (a !== ME && a.alive && a.team === ME.team && k < 40) marker('mk-t' + k++, a.p.x, a.p.y + 2.2, a.p.z, `<span style="color:${TEAMS[ME.team].css}">${esc(a.name)}</span>`); for (; k < 40; k++) { const el = document.getElementById('mk-t' + k); if (el) el.style.display = 'none'; } }
  // what holding Use would do here
  if (!ME.alive || ME.veh || ME.jet || ME.downed > 0) return '';
  const u = kn('use');
  for (const s of V.sites) {
    if (s.st === 'done') continue;
    const at = (x, z, r = R_USE) => Math.hypot(x - P.x, z - P.z) < r;
    if (amAtt) {
      if (s.m === 'destroy' && s.st === 'idle' && at(s.x, s.z)) return `Hold ${u} to plant a charge (${OPT.plant} s)`;
      if (s.m === 'destroy' && s.st === 'planted' && at(s.x, s.z, 40)) return `Charge planted · ${s.fuse ?? '?'} s · keep them off it`;
      if ((s.m === 'retrieve' || s.m === 'rescue') && s.st === 'idle' && at(s.x, s.z)) return `Hold ${u} to ${s.m === 'rescue' ? 'free them' : 'take it'} (${s.m === 'rescue' ? OPT.free : OPT.take} s)`;
      if (s.m === 'rescue' && s.st === 'dropped' && s.rv && at(s.ix, s.iz, 7)) return `They're waiting in the vehicle: get in with them to take them on`;
      if ((s.m === 'retrieve' || s.m === 'rescue') && s.st === 'dropped' && at(s.ix, s.iz)) return `Hold ${u} to ${s.m === 'rescue' ? 'lead them again' : 'pick it up'}`;
      if ((s.m === 'retrieve' || s.m === 'rescue') && s.st === 'taken' && s.car === myId) { const e = (s.ex || [{ ...V.hq[ME.team], n: 'HQ' }]).sort((p, q) => Math.hypot(p.x - P.x, p.z - P.z) - Math.hypot(q.x - P.x, q.z - P.z))[0]; return `${s.m === 'rescue' ? (s.nr ? 'No room for them in that vehicle: they follow on foot' : 'They follow you, and get in a vehicle with you') : 'You have it'}: get to ${e.n} (${Math.round(Math.hypot(e.x - P.x, e.z - P.z))} m) · or a spawn point 1 km from the site, set up at least a minute`; }
      if (s.m === 'defuse' && at(s.x, s.z)) return `Hold ${u} to defuse the bomb (${OPT.bomb} s)`;
      if (s.m === 'hold' && at(s.x, s.z, R_HOLD)) return `Hold the position · ${s.held || 0} / ${OPT.hold} s`;
      if (s.m === 'steal' && at(s.ix, s.iz, 6)) return `Drive the 4x4 back to HQ`;
    } else {
      if (s.m === 'destroy' && s.st === 'planted' && at(s.x, s.z, R_USE + 1)) return `Hold ${u} to defuse the charge (${OPT.defuse} s) · ${s.fuse ?? '?'} s left`;
      if (s.m === 'rescue' && s.st === 'dropped' && s.rv && at(s.ix, s.iz, 7)) return `Get in the vehicle, or hold ${u} near it, to recapture them (${OPT.ret} s)`;
      if ((s.m === 'retrieve' || s.m === 'rescue') && s.st === 'dropped' && at(s.ix, s.iz)) return `Hold ${u} to ${s.m === 'rescue' ? 'recapture them' : 'return it'}`;
    }
  }
  for (const p of V.sp) if (p.team !== ME.team && Math.hypot(p.x - P.x, p.z - P.z) < 2.6) return `Hold ${u} to take apart the enemy spawn point${p.dis ? ` · ${p.dis}%` : ''}`;
  return '';
}
function drawObjective() {
  const F = GAME.front, q = F.points[Math.min(F.active, F.points.length - 1)];
  const amAtt = ME.team === F.attTeam;
  setT('objH', `${amAtt ? 'Capture' : 'Defend'} ${String.fromCharCode(65 + F.active)} · ${q.n}`);
  setH('objPts', F.points.map((p, i) => `<span class="${i < F.active ? 'c' : i === F.active ? 'a' : ''}">${String.fromCharCode(65 + i)}</span>`).join(''));
  const t = q.held, fmt = v => `${Math.floor(v / 60)}:${String(Math.floor(v % 60)).padStart(2, '0')}`;
  $('objB').style.width = (t / HOLD * 100) + '%';
  const st = { contested: 'Contested', capturing: amAtt ? 'Capturing' : 'Being captured', held: amAtt ? 'Defenders on the point' : 'Holding', idle: 'Empty' }[q.status];
  setT('objS', `${fmt(t)} / ${fmt(HOLD)} · ${st} · lives ${teamLives(F.attTeam)} attack, ${teamLives(F.defTeam)} defend · you ${ME.lives}`);
  const d = Math.round(Math.hypot(q.x - P.x, q.z - P.z));
  marker('mk-pt', q.x, heightAt(q.x, q.z) + 7.5, q.z, `<b>${String.fromCharCode(65 + F.active)}</b><br>${d} m`);
  if (amAtt) F.rallies.forEach((r, i) => marker('mk-r' + i, r.x, heightAt(r.x, r.z) + 2.4, r.z, `<b>${r.n}</b><br>${Math.round(Math.hypot(r.x - P.x, r.z - P.z))} m`, 'r'));
  for (let i = amAtt ? F.rallies.length : 0; i < 3; i++) { const el = document.getElementById('mk-r' + i); if (el) el.style.display = 'none'; }
  const L = F.leader; if (L && L !== ME && L.team === ME.team && L.alive) marker('mk-l', L.p.x, L.p.y + 2.3, L.p.z, `<span style="color:#7db4ec">Leader</span>`); else { const el = document.getElementById('mk-l'); if (el) el.style.display = 'none'; }
}
let boardT = 0;
function drawBoard() {
  if ((boardT -= 1) > 0 && GAME.state !== 'end') return; boardT = 10;
  const b = $('board'); b.style.display = 'grid'; b.classList.toggle('many', actors.length > 40); // big matches: tighter rows, and it scrolls
  const OV = GAME.mode === 'ops' ? opsNow() : null;
  const fw = GAME.mode === 'front' && GAME.state === 'end' ? (GAME.winner === GAME.front.attTeam ? `${TEAMS[GAME.winner].name} captured every point` : `${TEAMS[GAME.winner].name} held the line`)
    : OV && GAME.state === 'end' && GAME.winner ? (GAME.winner === OV.att ? `${TEAMS[GAME.winner].name} completed the operation` : `${TEAMS[GAME.winner].name} stopped the operation`) : null;
  $('bH').textContent = fw || (GAME.state === 'end' ? (GAME.winner === 'A' ? `${TEAMS.A.name} wins ${GAME.score.A} to ${GAME.score.B}` : GAME.winner === 'B' ? `${TEAMS.B.name} wins ${GAME.score.B} to ${GAME.score.A}` : `Draw ${GAME.score.A} to ${GAME.score.B}`) : 'Scoreboard');
  for (const t of ['A', 'B']) {
    const rows = actors.filter(a => a.team === t).sort((x, y) => y.score - x.score);
    $('b' + t).innerHTML = `<table><tr><th style="color:${TEAMS[t].css}">${esc(TEAMS[t].name)} · ${GAME.mode === 'front' ? (t === GAME.front.attTeam ? 'attack' : 'defend') + ' · ' + teamLives(t) + ' lives' : OV ? (t === OV.att ? 'attack' : 'defend') : GAME.score[t]}</th><th>K</th><th>D</th><th>Score</th></tr>${rows.map(a => `<tr class="${a === ME ? 'me' : ''}"><td>${esc(a.name)}${a.leader ? ' ★' : ''}${a.alive ? (a.downed > 0 ? ' · down' : '') : ' · dead'}</td><td>${a.kills}</td><td>${a.deaths}</td><td>${a.score}</td></tr>`).join('')}</table>`;
  }
  $('bBtns').style.display = GAME.state === 'end' ? 'flex' : 'none';
  if (GAME.state === 'end' && GAME.taught && !$('bH').textContent.includes('·')) $('bH').textContent += ' · the bots learned from this match';
  if (GAME.state === 'end' && playing) { playing = false; document.exitPointerLock?.(); }
}
function downedNear(r) { let best = null, bd = r; for (const a of actors) if (a !== ME && a.team === ME.team && a.alive && a.downed > 0) { const d = Math.hypot(a.p.x - P.x, a.p.z - P.z); if (d < bd) { bd = d; best = a; } } return best; }
function reviveTarget() {
  if (!ME.alive || ME.downed > 0 || ME.veh || ME.jet) return null;
  let best = null;
  for (const a of actors) if (a !== ME && a.team === ME.team && a.alive && a.downed > 0 && Math.hypot(a.p.x - P.x, a.p.z - P.z) < 1.8) best = a;
  return best;
}
bhooks.onHit = (s, v, zone, killed, wasDown) => {
  if (s !== ME) return;
  const head = zone === 'head';
  const h = $('hitm'); h.style.color = killed ? '#ff4a2a' : head ? '#ffd060' : '#ffffff'; h.style.opacity = 1; hitT = killed ? 0.5 : 0.18;
  h.style.transform = `scale(${killed ? 1.5 : 1})`;
  sfx(killed ? 'killmark' : head ? 'headshot' : 'hit');
};
const showCard = h => {
  if (h.kind === 'target') { $('card').innerHTML = `<b>Hit · ${h.d} m plate</b><br>Range ${h.dist.toFixed(0)} m · flight ${h.time.toFixed(2)} s<br>Impact speed ${h.speed.toFixed(0)} m/s`; $('hitm').style.color = '#fff'; $('hitm').style.opacity = 1; hitT = 0.2; }
  else $('card').innerHTML = `<b>Impact ${h.dist.toFixed(0)} m</b><br>Flight ${h.time.toFixed(2)} s · ${h.speed.toFixed(0)} m/s`;
  $('card').style.display = 'block'; cardT = 4;
};
bhooks.onTarget = (s, h) => { if (s === ME) showCard(h); };
bhooks.onImpact = (s, h) => { if (s === ME && GAME.mode === 'range') showCard(h); };
GAME.beforeRespawn = () => { setLoadout(ME, kitNow()); equip(ME, 0); };
GAME.onPlayerKill = (v, head, downed) => msg(downed ? `Downed ${v.name}` : `Killed ${v.name}${head ? ' · headshot' : ''}`, 1.6);
hooks.onHurtPlayer = (a, info, dmg) => {
  sfx('hurt', { vol: Math.min(1, dmg / 40) }); if (!info.explosive && dmg > 0) sfx('flesh', { dist: 0.4 }); shake = Math.min(1, shake + dmg / 60);
  // the side of your head it came from
  const side = info.dir ? sideOf(P.x - info.dir.x, P.z - info.dir.z) : null;
  if (info.helmetHit) { sfx('helmet'); concuss(0.5 + Math.random() * 0.25, side); }
  else if (info.zone === 'head') concuss(0.9, side);
  if (dmg > 0) bloodScreen(Math.min(1, dmg / 45));
};
// ---------- knocks to the head, blasts and dying: what you see and hear
const SENSE = { daze: 0, dazeRate: 0.15, muffle: 0, ring: 0, muffleRate: 0.3, ringRate: 0.1, eyeL: 0, eyeR: 0, rateL: 0.2, rateR: 0.2, blur: 0, blood: 0, black: 0, t: 0 };
function sideOf(x, z) { const rx = Math.cos(P.yaw), rz = -Math.sin(P.yaw); return (x - P.x) * rx + (z - P.z) * rz > 0 ? 'R' : 'L'; }
// lvl 0..1: how hard it rattled you. Hearing goes dull and rings; a hard knock can black out the eye on that side.
// Each comes back at its own pace: sometimes quickly, sometimes slowly.
function concuss(lvl, side) {
  if (lvl <= 0.03 || !ME.alive) return;
  SENSE.muffle = Math.max(SENSE.muffle, Math.min(1, lvl * 1.05)); SENSE.ring = Math.max(SENSE.ring, Math.min(1, lvl * 1.2));
  SENSE.muffleRate = 0.1 + Math.random() * 0.25; SENSE.ringRate = 0.04 + Math.random() * 0.1;
  SENSE.blur = Math.max(SENSE.blur, lvl * 0.9);
  // the world goes dark round the edges and dim, then slowly comes back
  SENSE.daze = Math.max(SENSE.daze, Math.min(1, lvl * 1.15)); SENSE.dazeRate = 0.08 + Math.random() * 0.12;
  shake = Math.min(1.4, shake + lvl * 0.8);
  // the eye on the side that took it goes completely black for a moment, then clears slowly
  if (lvl > 0.3) { const s = side || (Math.random() < 0.5 ? 'L' : 'R'); SENSE['eye' + s] = 1; SENSE['hold' + s] = Math.max(SENSE['hold' + s] || 0, 0.25 + lvl * 0.5); SENSE['rate' + s] = Math.random() < 0.5 ? 0.25 + Math.random() * 0.3 : 0.07 + Math.random() * 0.08; }
}
thooks.onConcuss = (lvl, x, z) => concuss(lvl, sideOf(x, z));
function bloodScreen(k) {
  const box = $('bloodScr'); SENSE.blood = Math.min(1, SENSE.blood + k);
  for (let i = 0; i < 1 + Math.round(k * 3); i++) {
    const d = document.createElement('i'), edge = Math.random() < 0.5, sz = 12 + Math.random() * 22;
    d.style.cssText = `left:${edge ? (Math.random() < 0.5 ? -4 : 78) + Math.random() * 26 : Math.random() * 90}%;top:${edge ? Math.random() * 85 : (Math.random() < 0.5 ? -4 : 70) + Math.random() * 30}%;width:${sz}vmin;height:${sz * (0.7 + Math.random() * 0.6)}vmin;transform:rotate(${Math.random() * 360}deg)`;
    box.appendChild(d); while (box.children.length > 10) box.firstChild.remove();
  }
}
// the body diagram: each part coloured by how hurt it is, plates and helmet by what's left of them, a drop where it's bleeding
const partEls = [...document.querySelectorAll('#bodyFig [data-p]')], plEls = [...document.querySelectorAll('#bodyFig [data-pl]')], hmEls = [...document.querySelectorAll('#bodyFig [data-hm]')];
const hurtCol = k => k < 0.02 ? '#7fae6a' : k < 0.35 ? '#b9b85a' : k < 0.65 ? '#d9903a' : k < 0.95 ? '#c8452e' : '#6e1712';
const bodyCache = new Map();
const setCls = (el, c) => { if (bodyCache.get(el) !== c) { bodyCache.set(el, c); el.setAttribute('class', c); } };
const DROP = { head: [46, 30], chest: [46, 48], belly: [46, 74], armL: [21, 62], armR: [71, 62], legL: [37, 120], legR: [55, 120] };
let lastDrops = '';
function bodyFig(dt) {
  const parts = ME.parts || {}, hit = ME.partHit || {};
  for (const el of partEls) {
    const k = el.dataset.p, v = ME.alive ? parts[k] || 0 : 1;
    const col = hurtCol(v); if (bodyCache.get(el.dataset.p) !== col) { bodyCache.set(el.dataset.p, col); el.style.fill = col; }
    if (hit[k] > 0) hit[k] = Math.max(0, hit[k] - dt * 1.6);
    setCls(el, hit[k] > 0.05 ? 'bp hit' : 'bp');
  }
  const state = v => v <= 0 ? ' gone' : v < 0.999 ? ' worn' : '';
  for (const el of plEls) setCls(el, 'pl' + state(ME.plates?.[el.dataset.pl] ?? 1));
  for (const el of hmEls) setCls(el, 'hm' + (el.dataset.hm === 'front' ? ' hmf' : el.dataset.hm === 'back' ? ' hmb' : '') + state(ME.helm?.[el.dataset.hm] ?? 1));
  // bleeding: drops on the parts that were hit hardest
  const drops = ME.bleed > 0.05 ? Object.keys(DROP).filter(k => (parts[k] || 0) > 0.25).slice(0, 3) : [];
  const key = drops.join(',') + (ME.bleed > 1 ? '!' : '');
  if (key !== lastDrops) { lastDrops = key; $('bleedMarks').innerHTML = drops.map(k => { const [x, y] = DROP[k]; return `<path class="drop" d="M${x} ${y - 5} q4 5 0 8 q-4 -3 0 -8z" transform="scale(${ME.bleed > 1 ? 1.3 : 1})" transform-origin="${x} ${y}"/>`; }).join(''); }
}
function updateSenses(dt) {
  const dead = !ME.alive;
  SENSE.black = dead ? Math.min(1, SENSE.black + dt * 2.2) : Math.max(0, SENSE.black - dt * 1.6);
  SENSE.muffle = Math.max(0, SENSE.muffle - dt * SENSE.muffleRate); SENSE.ring = Math.max(0, SENSE.ring - dt * SENSE.ringRate);
  for (const s of ['L', 'R']) { if ((SENSE['hold' + s] || 0) > 0) SENSE['hold' + s] -= dt; else SENSE['eye' + s] = Math.max(0, SENSE['eye' + s] - dt * SENSE['rate' + s]); }
  SENSE.blur = Math.max(0, SENSE.blur - dt * 0.35); SENSE.daze = Math.max(0, SENSE.daze - dt * SENSE.dazeRate); SENSE.blood = Math.max(0, SENSE.blood - dt * 0.3);
  if (dead) { SENSE.muffle = SENSE.ring = SENSE.eyeL = SENSE.eyeR = SENSE.blur = SENSE.daze = 0; }
  $('daze').style.opacity = Math.min(1, SENSE.daze * 1.2).toFixed(3);
  $('blackout').style.opacity = SENSE.black.toFixed(3);
  $('eyeL').style.opacity = Math.min(1, SENSE.eyeL ** 0.7).toFixed(3); $('eyeR').style.opacity = Math.min(1, SENSE.eyeR ** 0.7).toFixed(3);
  $('bloodScr').style.opacity = Math.min(0.95, SENSE.blood).toFixed(3);
  const bl = (SENSE.blur > 0.04 ? `blur(${(SENSE.blur * 4.5).toFixed(1)}px) ` : '') + (SENSE.daze > 0.03 ? `brightness(${(1 - SENSE.daze * 0.6).toFixed(2)}) saturate(${(1 - SENSE.daze * 0.5).toFixed(2)})` : '');
  const jf = ME?.jet && ME.alive ? jetFilter() : ''; const fl = (bl + ' ' + jf).trim();
  if (cv.style.filter !== fl) cv.style.filter = fl;
  if ((SENSE.t -= dt) <= 0) { SENSE.t = 0.05; setEars(SENSE.muffle, SENSE.ring, dead && SENSE.black > 0.3); }
}

// ---------- camera
const fovFor = z => 2 * Math.atan(Math.tan(S.fov * Math.PI / 360) / z) * 180 / Math.PI;
let bobT = 0, shake = 0, deathCam = 0;
function placeCamera(dt) {
  if (ME.jet && ME.alive) {
    jetCamera(ME.jet, camera, P, dt, fovFor(1));
    sky.position.copy(camera.position); followSun(ME.jet.x, ME.jet.y, ME.jet.z);
    return; // the ears go with the late placing below, once the jet has moved

  }
  if (ME.veh && ME.alive) return followCam(dt);
  if (SPEC.on && !ME.alive) {
    camera.position.set(SPEC.x, SPEC.y, SPEC.z); camera.rotation.set(P.pitch, P.yaw, 0);
    const target = fovFor(1); if (Math.abs(camera.fov - target) > 0.01) { camera.fov = target; camera.updateProjectionMatrix(); }
    sky.position.copy(camera.position); followSun(SPEC.x, heightAt(SPEC.x, SPEC.z), SPEC.z);
    aiCfg.listener = { x: SPEC.x, z: SPEC.z, yaw: P.yaw }; setListener(SPEC.x, SPEC.y, SPEC.z, P.yaw, dt);
    return;
  }
  const rx = Math.cos(P.yaw), rz = -Math.sin(P.yaw);
  const hs = Math.hypot(P.vx, P.vz);
  if (P.onGround && hs > 0.5 && !P.slide) bobT += dt * hs * 1.7;
  const bob = (1 - VM.ads * 0.9) * Math.min(1, hs / 5) * 0.028;
  const vc = vmCamera();
  shake = Math.max(0, shake - dt * 2);
  const sh = shake * 0.02, sx = (Math.random() - .5) * sh, sy = (Math.random() - .5) * sh;
  if (!ME.alive) deathCam = Math.min(1, deathCam + dt * 1.5); else deathCam = 0;
  const eye = ME.downed > 0 ? 0.32 : P.eye;
  camera.position.set(P.x + rx * P.lean * 0.42, P.y + eye - Math.abs(P.lean) * 0.07 + Math.abs(Math.sin(bobT)) * bob - deathCam * (P.eye - 0.25), P.z + rz * P.lean * 0.42);
  camera.rotation.set(P.pitch + VM.swayY + vc.kick + sy - deathCam * 0.3, P.yaw + VM.swayX + sx, -P.lean * 0.14 + Math.sin(bobT) * bob * 0.15 + deathCam * 0.9 + (ME.downed > 0 ? 0.25 : 0));
  const w = wep(ME), sc = scoped(ME);
  const target = BINO.on ? fovFor(BINO.zoom) : sc ? fovFor(zoomOf(w)) : fovFor(1 + (OPTICS[w.optic].scoped ? 0.5 : OPTICS[w.optic].zoom - 1) * (VM.adsE || 0)) + (P.sprinting ? 4 : 0) + vc.fov;
  if (Math.abs(camera.fov - target) > 0.01) { camera.fov += (target - camera.fov) * Math.min(1, dt * (sc ? 30 : 14)); camera.updateProjectionMatrix(); }
  sky.position.copy(camera.position);
  followSun(P.x, P.y, P.z);
  aiCfg.listener = { x: camera.position.x, z: camera.position.z, yaw: P.yaw };
  setListener(camera.position.x, camera.position.y, camera.position.z, P.yaw, dt);
}

// the ramp gun's crosshair
let rgRet = null;
function rgReticle(on) {
  if (!rgRet) { if (!on) return; rgRet = document.createElement('div'); rgRet.style.cssText = 'position:fixed;left:50%;top:50%;width:26px;height:26px;margin:-13px 0 0 -13px;pointer-events:none;z-index:5;background:linear-gradient(#ffd040,#ffd040) center/2px 26px no-repeat,linear-gradient(#ffd040,#ffd040) center/26px 2px no-repeat;opacity:.85;border-radius:50%;box-shadow:0 0 0 1px rgba(0,0,0,.4)'; document.body.appendChild(rgRet); }
  rgRet.style.display = on ? 'block' : 'none';
}
// ---------- the Osprey: F next to one (the pilot's seat if it's free, else in by the crew door), F inside it
function ospreyFromOutside(j) {
  if (!j.pilot && j.onGround) { if (isClient()) NET.peer?.send({ t: 'jet', a: 'in', id: j.id }); else enterJet(ME, j); return; }
  if (!j.onGround) return;
  board(ME, j, 0.5, -4.55); msg(`${j.spec.name} · in by the crew door`, 1.4); sfx('ui');
}
function useInside() {
  const u = cabinUse(ME); if (!u) return;
  const j = P.ob.j;
  if (u.k === 'ramp') { const opening = !j.rampOpen; if (isClient()) NET.peer?.send({ t: 'jet', a: 'ramp', id: j.id }); else j.rampOpen = opening; msg(opening ? 'Ramp going down' : 'Ramp going up', 1.2); sfx('ui'); }
  else if (u.k === 'seat') { if (isClient()) NET.peer?.send({ t: 'jet', a: 'seat', id: j.id }); else enterJet(ME, j); }
  else if (u.k === 'gun') { manGun(ME, true); sfx('ui'); msg(`Ramp gun · left click to fire · ${kn('use')} to leave it${rgReady(j) ? '' : ' · it fires once the ramp is open'}`, 2.5); }
  else if (u.k === 'ungun') { manGun(ME, false); sfx('ui'); }
  else if (u.k === 'sit') { sitDown(ME, u.i); sfx('ui'); msg(`Seated · ${kn('use')} to stand up`, 1.6); }
  else if (u.k === 'stand') { standUp(ME); sfx('ui'); }
  else if (u.k === 'door') { doorOut(ME); sfx('ui'); }
  else msg(u.text, 1.2);
}
// people aboard ride along: placed again once the aircraft has moved this frame (and the view with you)
function aboardLate(dt) {
  const ox = P.x, oy = P.y, oz = P.z, had = !!P.ob;
  updateAboard();
  if (had && P.ob && ME.alive && !ME.jet) {
    const d = carryYaw(ME); camera.position.x += P.x - ox; camera.position.y += P.y - oy; camera.position.z += P.z - oz; camera.rotation.y += d; sky.position.copy(camera.position);
    aiCfg.listener = { x: camera.position.x, z: camera.position.z, yaw: P.yaw }; setListener(camera.position.x, camera.position.y, camera.position.z, P.yaw, dt);
  }
}
// ---------- jets: getting in (by F, by respawning into one, or the host putting us there) and out
let jetWas = null;
function jetSwitch() {
  const j = ME.alive ? ME.jet : null;
  if (j && j !== jetWas) { jetWas = j; P.ob = null; enteredJet(P, j); document.body.classList.add('injet'); BINO.on = false; msg(isTilt(j) ? `${j.spec.name} · ${kn('oHover')} hover hold · ${kn('oOut')} leave the seat` : `${j.spec.name} · ${kn('jOut')} to get out when stopped`, 2.5); }
  else if (!j && jetWas) { const was = jetWas; jetWas = null; leftJet(camera); if (ME.alive && isClient() && isTilt(was) && was.alive && !P.ob) board(ME, was, 0, -5.62); // a joiner out of the Osprey's seat: standing behind it (the host did the same)
    hideJetHud(); document.body.classList.remove('injet'); if (ME.alive) equip(ME, ME.cur || 0); }
}
aiCfg.splat = a => { if (!isClient()) kill(a, { weapon: 'Fell without a parachute' }); };
jcfg.me = () => ME; jcfg.msg = (t, s) => msg(t, s); jcfg.key = a => kn(a); jcfg.send = m => NET.peer?.send(m);
// ---------- vehicles: driving, the roof gun, the follow camera
const VIN = { throttle: 0, steer: 0, brake: false };
let vehPressT = -9; // the press that got you in doesn't also get you out
const vctl = {
  get me() { return ME; },
  // who works out where a vehicle goes: its driver's computer (the host's when nobody is driving)
  simulates: v => NET.role === 'client' ? v.seats[0] === ME : !(v.seats[0] && v.seats[0].remote),
  inputFor: v => v.seats[0] === ME ? VIN : v.seats[0]?.ai && v.aiInp ? v.aiInp : { throttle: 0, steer: 0, brake: !v.seats[0] },
};
const _cd = new THREE.Vector3();
function vehicleControls(dt) {
  const s = ME.veh, v = s.v, drv = s.seat === 0;
  VIN.throttle = drv ? (K('cFwd') ? 1 : 0) - (K('cBack') ? 1 : 0) : 0;
  VIN.steer = drv ? (K('cRight') ? 1 : 0) - (K('cLeft') ? 1 : 0) : 0;
  VIN.brake = drv && K('cBrake');
  if (s.seat === 1) {
    // the roof gun follows the camera: aim at whatever is under the crosshair
    camera.getWorldDirection(_cd);
    const o = camera.position, fx = o.x + _cd.x * 900, fy = o.y + _cd.y * 900, fz = o.z + _cd.z * 900;
    const h = segment(o.x + _cd.x * 9, o.y + _cd.y * 9, o.z + _cd.z * 9, fx, fy, fz);
    aimGun(v, h ? h.x : fx, h ? h.y : fy, h ? h.z : fz, dt);
    if (fireGun(v, ME, dt, mouseL)) { sfx('shot', { cal: '7.62', wid: 'l240', loud: 1.25 }); shake = Math.min(0.45, shake + 0.035); }
  } else fireGun(v, ME, dt, false);
  const want = KP('cSeat1') ? 0 : KP('cSeat2') ? 1 : KP('cSeat3') ? 2 : KP('cSeat4') ? 3 : -1;
  if (want >= 0 && want !== s.seat) { if (isClient()) netVeh({ a: 'seat', s: want }); else if (switchSeat(ME, want)) msg(v.spec.seats[want].name, 1); else msg('That seat is taken', 1); }
  if (KP('cView')) { vehInside = !vehInside; msg(vehInside ? 'Inside view' : 'Follow camera', 0.8); }
  if (KP('cOut') && time - vehPressT > 0.3) { if (isClient()) netVeh({ a: 'out' }); else { leaveSeat(ME); equip(ME, ME.cur || 0); } }
}
const camV = new THREE.Vector3(); let camInit = false;
// the inside view: your eyes in your seat; the mouse looks round the cabin and the view turns and tilts with the 4x4
let vehInside = false, lastVyaw = null;
const _qv = new THREE.Quaternion(), _ql = new THREE.Quaternion(), _ev = new THREE.Euler();
function insideCam(dt, late = false) {
  const v = ME.veh.v, e = (v.spec.eyes || EYES)[ME.veh.seat];
  if (lastVyaw !== null) { let d = v.yaw - lastVyaw; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; P.yaw += d; }
  lastVyaw = v.yaw;
  v.root.updateMatrixWorld(true);
  camera.position.set(e[0], e[1], e[2]).applyMatrix4(v.root.matrixWorld);
  _qv.setFromEuler(_ev.set(v.pitch, v.yaw, v.roll, 'YXZ')); _ql.setFromEuler(_ev.set(P.pitch, P.yaw - v.yaw, 0, 'YXZ'));
  camera.quaternion.copy(_qv).multiply(_ql);
  if (!late) shake = Math.max(0, shake - dt * 2);
  const sh = shake * 0.012 + Math.min(1, Math.abs(v.speed) / 25) * 0.0025; // a little road judder at speed
  camera.rotation.x += (Math.random() - .5) * sh; camera.rotation.y += (Math.random() - .5) * sh;
  const target = fovFor(1);
  if (!late && Math.abs(camera.fov - target) > 0.01) { camera.fov += (target - camera.fov) * Math.min(1, dt * 6); camera.updateProjectionMatrix(); }
  sky.position.copy(camera.position); followSun(v.x, v.y, v.z);
  if (!late) return; // the ears move once a frame, with the cab
  aiCfg.listener = { x: camera.position.x, z: camera.position.z, yaw: P.yaw }; setListener(camera.position.x, camera.position.y, camera.position.z, P.yaw, dt);
}
// the camera is placed before the vehicles move each frame; in a seat that left it a frame behind the cab, so at speed
// you slid back through your seat and the view shook. Once the vehicles have moved, put the eyes back in the seat.
function seatCamLate(dt) { if (ME.veh && ME.alive && vehInside && !BINO.on) insideCam(dt, true); }
// the same for jets: at 200 m/s a frame behind is metres, so the cockpit slid away from your eyes and the chase view shook
function jetCamLate(dt) {
  if (!(ME.jet && ME.alive)) return;
  jetCamera(ME.jet, camera, P, dt, fovFor(1), true);
  sky.position.copy(camera.position); followSun(ME.jet.x, ME.jet.y, ME.jet.z);
  camera.getWorldDirection(_cd); const cy = Math.atan2(-_cd.x, -_cd.z);
  aiCfg.listener = { x: camera.position.x, z: camera.position.z, yaw: cy }; setListener(camera.position.x, camera.position.y, camera.position.z, cy, dt);
}
function followCam(dt) {
  const inside = vehInside && !BINO.on;
  ME.body.root.visible = !inside; // your own body would fill the inside view
  if (inside) return insideCam(dt);
  lastVyaw = null;
  const v = ME.veh.v, cp = Math.cos(P.pitch), dist = v.spec.camD - (ME.veh.seat === 1 ? 1.5 : 0);
  if (BINO.on) {
    const st = v.spec.seats[ME.veh.seat], cy = Math.cos(v.yaw), sy = Math.sin(v.yaw);
    camV.set(v.x + st.x * cy + st.z * sy, v.y + st.y + 0.72 - st.z * Math.sin(v.pitch) + st.x * Math.sin(v.roll), v.z - st.x * sy + st.z * cy); camInit = false;
    camera.position.copy(camV); camera.rotation.set(P.pitch, P.yaw, 0);
    const bt = fovFor(BINO.zoom); if (Math.abs(camera.fov - bt) > 0.01) { camera.fov += (bt - camera.fov) * Math.min(1, dt * 14); camera.updateProjectionMatrix(); }
    sky.position.copy(camera.position); followSun(v.x, v.y, v.z);
    aiCfg.listener = { x: camera.position.x, z: camera.position.z, yaw: P.yaw }; setListener(camera.position.x, camera.position.y, camera.position.z, P.yaw, dt);
    return;
  }
  const tx = v.x, ty = v.y + v.spec.camH, tz = v.z;
  let x = tx + Math.sin(P.yaw) * cp * dist, y = ty - Math.sin(P.pitch) * dist + 0.4, z = tz + Math.cos(P.yaw) * cp * dist;
  y = Math.max(y, heightAt(x, z) + 0.7);
  if (!camInit) { camV.set(x, y, z); camInit = true; } else camV.lerp(new THREE.Vector3(x, y, z), Math.min(1, dt * 14));
  shake = Math.max(0, shake - dt * 2);
  const sh = shake * 0.02;
  camera.position.copy(camV);
  camera.rotation.set(P.pitch + (Math.random() - .5) * sh, P.yaw + (Math.random() - .5) * sh, 0);
  const target = fovFor(1) + Math.min(10, Math.abs(v.speed) * 0.25);
  if (Math.abs(camera.fov - target) > 0.01) { camera.fov += (target - camera.fov) * Math.min(1, dt * 4); camera.updateProjectionMatrix(); }
  sky.position.copy(camera.position);
  followSun(v.x, v.y, v.z);
  aiCfg.listener = { x: camera.position.x, z: camera.position.z, yaw: P.yaw };
  setListener(camera.position.x, camera.position.y, camera.position.z, P.yaw, dt);
}
const vehicleRear = () => vehicles.find(v => atVehicleCargo(ME, v));
// ---------- the ammo truck: stand at its load bed and it tops you up, a magazine a weapon each second
function truckHint(v) {
  const r = rearmPulse(ME.weps, ME.ammo, ME.eq, isClient() ? (v.stock > 0 ? null : { ammo: {}, gear: {} }) : v.cargo), load = `ammo load ${Math.round(v.stock / TRUCK_FULL * 100)}%`;
  return !r.needed ? `Ammo truck · you're fully stocked · ${load}` : r.cost ? `Ammo truck · restocking your ammo and grenades · ${load}` : `Ammo truck · out of what you need · it refills at your HQ${GAME.mode === 'ops' ? ' (paid from the budget)' : ''}`;
}
let truckReqT = 0, truckSaidT = -9;
function truckGave(give, gear) {
  // a joiner's computer adds what the host handed out (never past a full reserve)
  if (give) give.forEach((n, i) => { const w = ME.weps[i], m = ME.ammo[i]; if (w && m && n > 0) m.reserve = Math.min(w.reserve, m.reserve + (n | 0)); });
  sfx('ammo');
  if (time - truckSaidT > 4) { truckSaidT = time; msg('Restocking at the ammo truck', 1.2); }
}
vhooks.rearmed = (a, v, r) => { if (a === ME && !isClient()) truckGave(null, r.gear); };
// a joiner asks the host once a second while standing at a truck; the host checks and answers with the rounds
function truckRequests(dt) {
  if (!isClient() || (truckReqT -= dt) > 0) return;
  truckReqT = 1;
  const v = ME.alive ? truckAt(ME) : null; if (!v) return;
  if (!rearmPulse(ME.weps, ME.ammo, ME.eq, null).needed) return;
  netVeh({ a: 'rearm', id: v.id, ss: NET.ss, r: ME.ammo.map(m => m.reserve) });
}
let refillT = -99;
function refillAtRangeVehicle() {
  if (time - refillT < 15) { msg(`Ammo cans are being restocked · ${Math.ceil(15 - (time - refillT))} s`, 1.2); return; }
  refillT = time;
  ME.ammo.forEach((m, i) => { m.reserve = ME.weps[i].reserve; });
  for (const [k, n] of Object.entries({ frag: 2, smoke: 1, bandage: 3, medkit: 1, plate: 2 })) ME.eq[k] = Math.max(ME.eq[k] || 0, n);
  sfx('ammo'); msg('Ammo and gear refilled from the 4x4', 1.4);
}
function cargoReply(result) {
  if (!cargoMenu || result.req !== cargoMenu.req) return;
  cargoMenu.pending = false;
  if (result.cargo) cargoMenu.stock = result.cargo;
  if (result.loadout) cargoMenu.draft = { ...result.loadout };
  const gear = cargoMenu.stock?.gear;
  const stock = gear ? ` · Gear left: ${gear.frag} frags, ${gear.smoke} smoke, ${gear.bandage} bandages, ${gear.medkit} medkits, ${gear.plate} plates` : '';
  $('cargoStatus').textContent = (result.error || (result.loadout ? 'Loadout applied; available supplies issued' : (cargoMenu.v?.spec?.supply ? 'Ammo truck stock' : '4x4 stock'))) + stock;
  renderLoadout(); renderSupply();
}
function cargoRequest(apply) {
  const req = ++cargoSeq, v = cargoMenu.v, lo = apply ? cargoMenu.draft : undefined;
  cargoMenu.req = req; cargoMenu.pending = true;
  $('cargoStatus').textContent = apply ? 'Checking supplies…' : 'Checking stock…';
  renderLoadout(); renderSupply();
  if (isClient()) {
    netVeh({ a: apply ? 'supply' : 'cargo', id: v.id, req, ss: NET.ss, ...(apply ? { lo, ammo: ME.ammo } : {}) });
    setTimeout(() => {
      if (cargoMenu?.req === req && cargoMenu.pending) cargoReply({ req, error: 'The host did not answer. Check the connection and reopen the 4x4.' });
    }, 5000);
  } else {
    const result = useCargo(ME, v, lo);
    if (result.loadout) { equip(ME); sfx('ammo'); }
    cargoReply({ req, ...result });
  }
}
// ---------- the supply screen (the back of a 4x4, or a supply crate)
const GEAR_NAMES = { frag: 'Frag grenades', smoke: 'Smoke grenades', bandage: 'Bandages', medkit: 'Medkits', plate: 'Armour plates' };
const GEAR_MAX = { frag: 2, smoke: 1, bandage: 3, medkit: 1, plate: 2 };
const SLOT_NAMES = { primary: 'Primary', secondary: 'Secondary', sidearm: 'Sidearm' };
let supSlot = 'primary', supCat = 'All';
const supplyOpen = () => $('supply').style.display !== 'none';
function openCargo(v, title = '4x4 supplies') {
  playing = false; keys.clear(); pressed.clear(); firePressed = mouseL = mouseR = false;
  document.exitPointerLock?.();
  cargoMenu = { v, draft: { ...ME.loadout }, stock: null, pending: false, title };
  supSlot = 'primary'; supCat = 'All';
  $('supply').style.display = ''; $('sStatus').textContent = '';
  cargoRequest(false);
}
function closeSupply() { $('supply').style.display = 'none'; cargoMenu = null; resume(); }
$('sClose').onclick = closeSupply;
$('sApply').onclick = () => { if (cargoMenu?.stock && !cargoMenu.pending) cargoRequest(true); };
function wStats(cur) {
  return cur.launcher ? [['Blast', cur.blast.dmg / 350], ['Radius', cur.blast.r / 8], ['Handling', 1 - Math.min(1, cur.ads / 0.6)]]
    : [['Damage', cur.dmg / 220], ['Fire rate', Math.min(1, cur.rpm / 1100)], ['Range', cur.falloff[1] / 1400], ['Control', 1 - Math.min(1, cur.kick / 0.08)], ['Handling', 1 - Math.min(1, cur.ads / 0.55)]];
}
const sbar = v => `<span><i style="width:${Math.max(4, Math.round(Math.min(1, v) * 100))}%"></i></span>`;
function renderSupply() {
  if (!cargoMenu || !supplyOpen()) return;
  const kit = cargoMenu.draft, stock = cargoMenu.stock, busy = cargoMenu.pending || !stock;
  $('sTitle').textContent = cargoMenu.title || '4x4 supplies';
  $('sSub').textContent = `${TEAMS[ME.team]?.name || ''} · pick a weapon for each slot, then take your kit. What you hand in goes back into stock.`;
  $('sApply').disabled = busy;
  if (cargoMenu.pending) $('sStatus').textContent = 'Checking supplies…';
  else $('sStatus').textContent = $('cargoStatus').textContent.split(' · Gear')[0];
  // your kit: three slots
  $('sSlots').innerHTML = ['primary', 'secondary', 'sidearm'].map(k => {
    const id = kit[k] || 'none';
    if (id === 'none') return `<div class="slot ${supSlot === k ? 'on' : ''}" data-slot="${k}"><small>${SLOT_NAMES[k]}</small><b>Nothing</b><small>travel light</small></div>`;
    const cur = build(id, kit[attKey[k]] || {}), w = WEAPONS[id];
    const chips = Object.keys(w.slots).filter(s => w.slots[s].length > 1).map(s => cur.att[s]).filter(a => !['iron', 'none', 'std'].includes(a))
      .map(a => `<span class="chip">${esc(OPTICS[a]?.name || ATTACH.muzzle[a]?.name || ATTACH.under[a]?.name || ATTACH.mag[a]?.name || a)}</span>`).join('');
    const rounds = stock ? stock.ammo[supplyCaliber(cur)] : null;
    return `<div class="slot ${supSlot === k ? 'on' : ''}" data-slot="${k}"><small>${SLOT_NAMES[k]} · ${esc(w.cls)} · ${esc(w.cal)}</small><b>${esc(w.name)}</b><div class="chips">${chips || '<span class="chip">no attachments</span>'}</div>${rounds != null ? `<small>${rounds} ${w.launcher ? 'rockets' : 'rounds'} of ${esc(w.cal)} in stock</small>` : ''}</div>`;
  }).join('');
  $('sSlots').querySelectorAll('[data-slot]').forEach(e => e.onclick = () => { supSlot = e.dataset.slot; supCat = 'All'; sfx('ui'); renderSupply(); });
  // gear: topped up to what you can carry, as far as stock allows
  $('sGear').innerHTML = Object.keys(GEAR_NAMES).map(k => {
    const have = ME.eq?.[k] || 0, max = k === 'medkit' && ME.role === 'medic' ? 2 : GEAR_MAX[k], left = stock?.gear?.[k];
    const get = left == null ? 0 : Math.min(Math.max(0, max - have), left);
    return `<div class="gear"><span>${GEAR_NAMES[k]}</span><span>${have}${get ? ` <b style="color:#9cc47e">+${get}</b>` : ''} / ${max}${left != null ? ` <small style="color:var(--dim)">(${left} left)</small>` : ''}</span></div>`;
  }).join('');
  const wt = loadWeight(kit);
  $('sWeight').innerHTML = `<p class="note" style="margin-top:8px">Weight ${wt.toFixed(1)} · move speed ${Math.round(weightMul(wt) * 100)}%</p>`;
  // the weapons for this slot, by class
  const ids = lists[supSlot];
  const cats = ['All', ...new Set(ids.filter(i => i !== 'none').map(i => WEAPONS[i].cls))];
  $('sCats').innerHTML = cats.length > 2 ? cats.map(c => `<button class="${supCat === c ? 'on' : ''}" data-c="${esc(c)}">${esc(c)}</button>`).join('') : '';
  $('sCats').querySelectorAll('button').forEach(b => b.onclick = () => { supCat = b.dataset.c; renderSupply(); });
  $('sGuns').innerHTML = ids.filter(i => i === 'none' || supCat === 'All' || WEAPONS[i].cls === supCat).map(id => {
    if (id === 'none') return `<button class="card ${(kit[supSlot] || 'none') === 'none' ? 'on' : ''}" data-g="none"><b>Nothing</b><small>carry less weight</small></button>`;
    const w = WEAPONS[id], cur = build(id, {}), n = stock?.guns?.[id], mine = kit[supSlot] === id || ME.loadout[supSlot] === id;
    const out = n === 0 && !mine;
    return `<button class="card ${kit[supSlot] === id ? 'on' : ''} ${out ? 'out' : ''}" data-g="${id}" ${out ? 'disabled' : ''}><b>${esc(w.name)}</b><small>${esc(w.cls)} · ${esc(w.cal)} · ${n == null ? '…' : n} in stock</small><div class="bars">${wStats(cur).slice(0, 4).map(([l, v]) => `<em>${l}</em>${sbar(v)}`).join('')}</div></button>`;
  }).join('');
  $('sGuns').querySelectorAll('[data-g]').forEach(b => b.onclick = () => { if (busy || b.disabled || b.dataset.g === kit[supSlot]) return; kit[attKey[supSlot]] = {}; kit[supSlot] = b.dataset.g; sfx('ui'); renderSupply(); });
  // attachments and the weapon's numbers
  const id = kit[supSlot];
  if (!id || id === 'none') { $('sAtts').innerHTML = '<h3>Attachments</h3><p class="note">Nothing in this slot.</p>'; $('sStats').innerHTML = ''; return; }
  const w = WEAPONS[id], cur = build(id, kit[attKey[supSlot]] || {});
  const NAMES = { optic: 'Optic', muzzle: 'Muzzle', under: 'Underbarrel', mag: 'Magazine' };
  $('sAtts').innerHTML = '<h3>Attachments</h3>' + (Object.keys(w.slots).filter(k => w.slots[k].length > 1).map(k => `<div class="aSlot"><small style="color:var(--dim)">${NAMES[k]}</small><div>${w.slots[k].map(v => {
    const key = stockedAttachment(id, k, v), n = key && stock ? stock.attachments[key] : null, on = cur.att[k] === v;
    const have = (ME.loadout[supSlot] === id && build(id, ME.loadout[attKey[supSlot]] || {}).att[k] === v);
    return `<button class="${on ? 'on' : ''} ${n === 0 && !have ? 'out' : ''}" data-a="${k}" data-v="${v}">${esc(k === 'optic' ? OPTICS[v].name : ATTACH[k][v].name)}${n != null ? ` · ${n}` : ''}</button>`;
  }).join('')}</div></div>`).join('') || '<p class="note">This weapon takes no attachments.</p>');
  $('sAtts').querySelectorAll('[data-a]').forEach(b => b.onclick = () => { if (busy) return; kit[attKey[supSlot]] = { ...cur.att, [b.dataset.a]: b.dataset.v }; sfx('ui'); renderSupply(); });
  $('sStats').innerHTML = `<h3>${esc(cur.name)}</h3><p class="note">${cur.mag} round${cur.mag > 1 ? 's' : ''}${w.launcher ? ` + ${cur.reserve} spare` : ` · ${cur.rpm} rpm · ${Math.round(cur.v0)} m/s`}</p>` + wStats(cur).map(([l, v]) => `<div class="r"><span style="background:none">${l}</span>${sbar(v)}</div>`).join('')
    + `<p class="note">${esc(Object.keys(w.slots).filter(k => k !== 'optic').map(k => ATTACH[k][cur.att[k]]?.note).filter(Boolean).join(' · '))}</p>`;
  // what's left in the vehicle
  if (stock) {
    const cals = Object.entries(stock.ammo).map(([c, n]) => `<span>${esc(WEAPONS[c]?.name ? WEAPONS[c].name.replace(/^RPG-7 · /, '') : c)}: ${n}</span>`).join('');
    $('sStock').innerHTML = cals + Object.entries(stock.gear).map(([k, n]) => `<span>${GEAR_NAMES[k]}: ${n}</span>`).join('');
  } else $('sStock').textContent = 'Checking…';
}
$('cargoApply').onclick = () => { if (cargoMenu?.stock && !cargoMenu.pending) cargoRequest(true); };
$('cargoBack').onclick = resume;
function vehicleHud() {
  const s = ME.veh, el = $('vhud');
  if (!s || !ME.alive) {
    camInit = false; lastVyaw = null;
    if (el.style.display !== 'none') el.style.display = 'none';
    // prompt when standing next to one
    if (ME.alive && P.ob?.sat && !ME.jet) { $('hint').style.display = 'block'; setT('hint', `Seated in the ${P.ob.j.spec.name} · ${kn('use')} to stand up · the mouse looks around`); rgReticle(false); return; }
    if (ME.alive && P.ob?.gun && !ME.jet) { const g = P.ob.j.rg; $('hint').style.display = 'block'; setT('hint', `Ramp gun · ${g?.reload > 0 ? 'reloading' : `${g?.ammo ?? 0} rounds`} · left click to fire · ${kn('use')} to leave it${rgReady(P.ob.j) ? '' : ' · ramp closed'}`); rgReticle(true); return; }
    rgReticle(false);
    if (ME.alive && P.ob && !ME.jet) { const u = cabinUse(ME); $('hint').style.display = 'block'; setT('hint', u ? (u.k === 'busy' ? u.text : `Press ${kn('use')} to ${u.text}`) : `${P.ob.j.spec.name} · walk off the open ramp to get out${P.ob.j.onGround ? '' : ' (jump: then ' + kn('use') + ' opens your parachute)'}`); return; }
    if (ME.alive && !ME.jet && !ME.veh && P.para === 1) { $('hint').style.display = 'block'; setT('hint', canOpenChute(P) ? `Press ${kn('use')} to open your parachute · ${Math.round(fallHeight(P))} m` : `Falling · ${Math.round(fallHeight(P))} m`); return; }
    if (ME.alive && !ME.jet && !ME.veh && P.para === 2) { $('hint').style.display = 'block'; setT('hint', `Parachute · ${Math.round(fallHeight(P))} m · the mouse steers · ${kn('fwd')} faster, ${kn('back')} slower`); return; }
    { const oj = ME.alive && ME.downed <= 0 && !ME.jet && !ME.veh ? nearOsprey(ME) : null; if (oj) { $('hint').style.display = 'block'; setT('hint', !oj.pilot && oj.onGround ? `Press ${kn('use')} to fly the ${oj.spec.name}` : oj.onGround ? `Press ${kn('use')} to get in by the crew door, or walk up the ramp` : `${oj.spec.name}`); return; } }
    const tk = ME.alive && ME.downed <= 0 && !reviveTarget() ? truckAt(ME) : null, rear = ME.alive && ME.downed <= 0 && !reviveTarget() ? vehicleRear() : null;
    if (rear) { $('hint').style.display = 'block'; setT('hint', `Press ${kn('use')} to ${GAME.mode === 'range' ? 'refill ammo and gear' : 'open loadouts and supplies'} at the ${rear.spec?.supply ? 'ammo truck' : '4x4'}` + (tk === rear ? ` · ${truckHint(tk).replace('Ammo truck · ', '')}` : '')); }
    else if (tk) { $('hint').style.display = 'block'; setT('hint', truckHint(tk)); }
    else if (ME.alive && ME.downed <= 0 && !reviveTarget()) { const nv = nearestVehicle(ME); if (nv) { const i = freeSeat(nv); $('hint').style.display = 'block'; setT('hint', i < 0 ? `${nv.spec.name} · no free seats` : `Press ${kn('use')} to get in the ${nv.spec.name} (${nv.spec.seats[i].name.toLowerCase()})` + (nv.spec.supply ? ` · ammo load ${Math.round(nv.stock / TRUCK_FULL * 100)}%` : '')); } }
    return;
  }
  const v = s.v;
  el.style.display = 'block';
  setT('vhud', `${v.spec.name} · ${v.spec.seats[s.seat].name} · ${Math.round(Math.abs(v.speed) * 3.6)} km/h · armour ${Math.max(0, Math.round(v.hp / v.spec.hp * 100))}%` + (v.spec.supply ? ` · ammo load ${Math.round(v.stock / TRUCK_FULL * 100)}%` : '') + (s.seat === 1 ? ` · ${v.mg.reload > 0 ? 'reloading' : v.mg.ammo + ' rounds'}` : '') + escortLine(v));
  $('xh').style.opacity = s.seat === 1 ? 0.9 : 0; $('xh').style.transform = 'scale(1)';
  $('hint').style.display = 'block';
  setT('hint', (s.seat === 0 ? `${kn('cFwd')} ${kn('cLeft')} ${kn('cBack')} ${kn('cRight')} drive · ${kn('cBrake')} handbrake · ` : s.seat === 1 ? 'Mouse aims and fires the roof gun · ' : '') + `${kn('cView')} ${vehInside ? 'follow camera' : 'inside view'} · ${kn('cOut')} get out · ${['cSeat1', 'cSeat2', 'cSeat3', 'cSeat4'].map(kn).join(' ')} change seat`);
}
fxHooks.blast = (x, y, z, b) => { const d = Math.hypot(camera.position.x - x, camera.position.z - z); shake = Math.min(1.2, shake + Math.max(0, 1 - d / (20 * b)) * 0.45 * b); };

// ---------- loop
let last = performance.now(), time = 0, fHold = 0, lodT = 0, ambOn = false;
const perf = { n: 0, acc: 0, logic: 0, draw: 0, t: 0, gpu: '', long: 0, longMax: 0 };
try { const gl = renderer.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info'); perf.gpu = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER); } catch {}
function perfTick(dt, logicMs, drawMs) {
  perf.n++; perf.acc += dt; perf.logic += logicMs; perf.draw += drawMs;
  if (perf.acc < 0.5) return;
  const fps = perf.n / perf.acc, i = renderer.info.render;
  const weak = /intel|uhd|iris|radeon\(tm\) graphics|vega \d graphics|microsoft basic|swiftshader|llvmpipe/i.test(perf.gpu);
  setH('perf', `${fps.toFixed(0)} fps · game ${(perf.logic / perf.n).toFixed(1)} ms · draw ${(perf.draw / perf.n).toFixed(1)} ms · ${i.calls} draws · ${(i.triangles / 1e6).toFixed(2)}M tris<br>hitches ${perf.long}${perf.long ? ` (worst ${Math.round(perf.longMax)} ms)` : ''} · mouse jumps dropped ${spikes.n}<br>${esc(perf.gpu || 'GPU unknown')}${weak ? '<br><b>This is the built-in graphics chip, not your gaming GPU. See Settings.</b>' : ''}`);
  perf.n = perf.acc = perf.logic = perf.draw = 0;
}
function frame(now) {
  requestAnimationFrame(frame);
  try { frameBody(now); } catch (e) { reportOnce('game loop', e); last = now; }
}
// the M map: the mouse is freed to zoom, pan and mark; the match carries on
function openMap() { if (!toggleMap(true)) return; playing = false; keys.clear(); pressed.clear(); firePressed = mouseL = mouseR = false; document.exitPointerLock?.(); }
function closeMap() { toggleMap(false); if (GAME.state === 'play' && started) resume(); }
function openOps(m) {
  if (GAME.mode !== 'ops') return;
  opsMode = m; playing = false; keys.clear(); pressed.clear(); firePressed = mouseL = mouseR = false;
  document.exitPointerLock?.(); openOpsScreen(m);
}
function closeOps() { closeOpsScreen(); if (opsMode === 'respawn') opsDismissed = true; if (GAME.state === 'play' && started) resume(); }
function opsRespawn(i) {
  if (ME.alive) return;
  if (GAME.respawnT > 0) { opsAnswer(`Wait ${Math.ceil(GAME.respawnT)} s`); return; }
  if (isClient()) { respawnPlayer(i); return; }
  if (respawnPlayer(i)) { equip(ME); closeOpsScreen(); resume(); }
  else opsAnswer(GAME.msg || 'You can\'t spawn there right now');
}
// the free camera: WASD, mouse to look, Space up, Crouch down, Sprint for speed
function spectate(dt) {
  if (!SPEC.on) { SPEC.on = true; SPEC.x = P.x; SPEC.z = P.z; SPEC.y = heightAt(P.x, P.z) + 40; P.pitch = -0.5; msg(`Out of lives · spectating your team · ${['fwd', 'left', 'back', 'right'].map(kn).join(' ')} to fly, ${kn('jump')}/${kn('crouch')} up and down, ${kn('sprint')} faster`, 6); }
  if (!playing) return;
  const sp = (K('sprint') ? 120 : 35) * dt, fx = -Math.sin(P.yaw), fz = -Math.cos(P.yaw), cp = Math.cos(P.pitch);
  const f = (K('fwd') ? 1 : 0) - (K('back') ? 1 : 0), r = (K('right') ? 1 : 0) - (K('left') ? 1 : 0);
  SPEC.x += (fx * cp * f - fz * r) * sp; SPEC.z += (fz * cp * f + fx * r) * sp; SPEC.y += (Math.sin(P.pitch) * f + (K('jump') ? 1 : 0) - (K('crouch') ? 1 : 0)) * sp;
  const LIM = Math.max(PLAYXZ, PLAYX + 200); SPEC.x = Math.max(-LIM, Math.min(LIM, SPEC.x)); SPEC.z = Math.max(-LIM, Math.min(LIM, SPEC.z));
  SPEC.y = Math.max(heightAt(SPEC.x, SPEC.z) + 2, Math.min(900, SPEC.y));
}
const PLAYXZ = 5200; // (the 20 km map lets the spectator camera go wider: see spectate)
let opsUseOn = false;
// ---------- the pre-match area: the squad lined up behind the lobby, idling (lineup.js)
function lineupMembers() {
  const L = lobbyView, side = t => t === 'B' ? 'B' : t === 'A' ? 'A' : (ME?.team || 'A');
  if (L) {
    const me = L.m.find(x => x.id === L.you), mine = side(me?.team);
    const list = L.m.map(x => ({ name: x.name || 'Player', team: side(x.team), skin: [...String(x.name || x.id)].reduce((n, c) => n + c.charCodeAt(0), 0) % 5, gun: x.id === L.you ? LO.primary : x.lo?.primary, att: x.id === L.you ? LO.att : x.lo?.att }))
      .sort((a, b) => (a.team !== mine) - (b.team !== mine)).slice(0, 10);
    if (L.s?.bots) for (let i = 0; list.length < 4; i++) list.push({ name: '', team: mine, skin: (i * 3 + 1) % 5 });
    return list;
  }
  return squadMembers(false); // waiting for the host after a match: the squad from that match, cleaned up
}
let lineupKey = '', lineupOn = false;
function drawLineup(dt) {
  { const home = menu.style.display !== 'none' && !started && !lobbyView; if (home !== drawLineup.home) { drawLineup.home = home; menu.classList.toggle('home', home); } } // no match running: the picture behind the menu
  const waiting = started && isClient() && GAME.state === 'end' && $('board').style.display === 'none';
  const want = menu.style.display !== 'none' && (!!lobbyView || waiting) && S.lineup !== false;
  if (want !== lineupOn) { lineupOn = want; menu.classList.toggle('lineup', want); $('hud').style.visibility = want ? 'hidden' : ''; if (!want) $('lineLabels').innerHTML = ''; }
  if (!want) return false;
  try {
    const mem = lineupMembers(), key = JSON.stringify(mem.map(m => [m.name, m.team, m.gun]));
    if (key !== lineupKey) { lineupKey = key; lobbyLineup(mem); }
    const w = renderer.domElement.clientWidth || innerWidth, h = renderer.domElement.clientHeight || innerHeight;
    const panel = innerWidth > 900 ? Math.min(640, innerWidth * 0.46) / innerWidth : 0;
    if (!renderLobbyLineup(renderer, dt, w, h, panel)) return false;
    if ((drawLineup.t = (drawLineup.t || 0) - dt) <= 0) {
      drawLineup.t = 0.25;
      $('lineLabels').innerHTML = lobbyLabels(innerWidth, innerHeight).filter(l => l.name).map(l => `<span style="left:${l.x.toFixed(0)}px;top:${(l.y + 8).toFixed(0)}px;border-color:${teamCss(l.team)}">${esc(l.name)}</span>`).join('');
    }
    return true;
  } catch (e) { reportOnce('lobby lineup', e); S.lineup = false; return false; }
}
function frameBody(now) {
  const t0 = performance.now();
  if (now - last > 60 && last) { perf.long++; perf.longMax = Math.max(perf.longMax, now - last); }
  const dt = Math.min(0.05, (now - last) / 1000); last = now; time += dt;
  if (mapLoading) { netTick(dt); postBegin(renderer); renderer.clear(); if (!drawLineup(dt)) renderer.render(scene, camera); postEnd(renderer, performance.now() / 1000); return; } // a new map is being made: only keep the connection going
  wind.value = time;
  // online, the match keeps running while the menu is open: other people are still playing
  if ((playing || NET.role || opsScreenOpen() || mapOpen()) && GAME.state === 'play') {
    if (playing) updateBinos(dt, { binos: KP('binos') }); else BINO.on = P.binos = false;
    campBuild();
    // rebel support (Campaign): the panel opens and closes, and while it is open 1 to 4 make the calls
    if (GAME.mode === 'camp' && KP('command')) { SUPP.open = !SUPP.open; sfx('ui'); supportPanel(); }
    if (SUPP.open && GAME.mode === 'camp') {
      const pick = [['slot1'], ['slot2'], ['slot3'], ['plate']].findIndex(([k]) => KP(k));
      for (const k of ['slot1', 'slot2', 'slot3', 'plate']) for (const c of KB[k]) pressed.delete(c);
      if (pick >= 0) { const k = SUP_KEYS[pick], at = aimGround(); SUPP.open = false; if (isClient()) netOps({ a: 'support', k, x: at.x, z: at.z }); else msg(callSupport(ME, k, at.x, at.z) || '', 5); }
      if ((SUPP.t -= dt) <= 0) supportPanel();
    } else if (SUPP.open) SUPP.open = false;
    if (!SUPP.open && $('supp')?.style.display === 'block') supportPanel();
    if (GAME.mode === 'camp' && ME.alive && (KP('syncMark') || KP('syncFire'))) {
      const o = camera.position, d = new THREE.Vector3(); camera.getWorldDirection(d);
      if (KP('syncMark')) { if (isClient()) netOps({ a: 'sync', m: 'mark', o: { x: o.x, y: o.y, z: o.z }, d: { x: d.x, y: d.y, z: d.z } }); else msg(syncMark(ME, o, d) || '', 2); }
      if (KP('syncFire')) { if (isClient()) netOps({ a: 'sync', m: 'fire' }); else msg(syncFire(ME) || '', 3); }
    }
    const inp = {
      f: K('fwd'), b: K('back'), l: K('left'), r: K('right'),
      sprint: K('sprint'), walk: K('walk'),
      jumpPressed: KP('jump'), crouchPressed: KP('crouch'), pronePressed: KP('prone'),
      leanL: K('leanL'), leanR: K('leanR'), ads: mouseR,
      fire: mouseL, firePressed, reloadPressed: KP('reload'), modePressed: KP('mode'),
      zeroUp: KP('zeroUp'), zeroDown: KP('zeroDown'),
      breath: K('sprint') && mouseR, wheel: BINO.on ? 0 : wheel,
      slot1: KP('slot1'), slot2: KP('slot2'), slot3: KP('slot3'), fragPressed: KP('frag'), smokePressed: KP('smoke'),
      bandagePressed: KP('bandage'), medkitPressed: KP('medkit'), platePressed: KP('plate'),
      speedMul: speedMul(ME), noSprint: !!ME.legHurt,
    };
    if (VM.ads > 0.5) inp.sprint = false;
    inp.holdingBreath = VM.holding;
    if (opsUseOn && (!ME.alive || GAME.mode !== 'ops')) { opsUseOn = false; if (isClient()) netOps({ a: 'use', on: false }); else setUsing(ME, false); }
    if (KP('command') && GAME.mode === 'ops') openOps(!ME.alive && ME.lives > 0 ? 'respawn' : 'command');
    campKeys();
    if (!ME.alive) {
      if (KP('map')) openMap();
      if ((GAME.mode === 'ops' || GAME.mode === 'front') && ME.lives <= 0 && !ME.anim?.fall) spectate(dt); else SPEC.on = false;
      if (GAME.mode === 'ops' && ME.lives > 0 && GAME.respawnT <= 0 && !opsScreenOpen() && !opsDismissed && playing) openOps('respawn');
      if (GAME.respawnT <= 0) {
        if (GAME.mode === 'ops') {
          const k = KP('slot3') ? 2 : KP('slot2') ? 1 : (KP('slot1') || KP('jump')) ? 0 : -1;
          if (k >= 0) opsRespawn(k);
        } else if (GAME.mode === 'front') {
          const k = KP('slot3') ? 2 : KP('slot2') ? 1 : (KP('slot1') || KP('jump')) ? 0 : -1;
          if (k >= 0 && k < spawnOptions(ME).length && respawnPlayer(k)) equip(ME);
        }
        else if (GAME.mode === 'camp') {
          // your choice: 1 to 6 (Space: the first, nearest tent or place)
          let k = -1; for (let i = 0; i < 6; i++) if (pressed.has('Digit' + (i + 1))) { k = i; pressed.delete('Digit' + (i + 1)); }
          if (k < 0 && KP('jump')) k = 0;
          if (k >= 0 && k < Math.max(1, campSpawns(ME).length) && respawnPlayer(k)) equip(ME);
        }
        else if (KP('jump') || GAME.respawnT < -10) { respawnPlayer(); equip(ME); }
      }
    } else {
      SPEC.on = false; opsDismissed = false;
      // Operations: hold Use at an objective (plant, defuse, pick up, free, take apart an enemy spawn point)
      if (GAME.mode === 'ops') { const on = K('use') && ME.downed <= 0 && !ME.veh && !ME.jet; if (on !== opsUseOn) { opsUseOn = on; if (isClient()) netOps({ a: 'use', on }); else setUsing(ME, on); } }
      if (ME.downed > 0) { inp.downed = true; if (K('use')) { fHold += dt; if (fHold > 1.2) { kill(ME); fHold = 0; } } else fHold = 0; }
      // being dragged: you go where they pull you
      if (ME.downed > 0 && (ME.dragBy || performance.now() - (ME.draggedT || 0) < 400)) inp.f = inp.b = inp.l = inp.r = false;
      // drag a downed teammate to cover (press again to let go)
      if (ME.dragging && (!ME.dragging.alive || ME.dragging.downed <= 0 || Math.hypot(ME.dragging.p.x - P.x, ME.dragging.p.z - P.z) > 4 || ME.downed > 0)) { if (isClient()) { netDrag(null); ME.dragging = null; } else releaseDrag(ME); }
      if (KP('drag') && ME.downed <= 0 && !ME.veh && !ME.jet) {
        if (ME.dragging) { if (isClient()) { netDrag(null); ME.dragging = null; } else releaseDrag(ME); msg('Let go', 1); }
        else { const t = downedNear(2.2); if (!t) msg('No downed teammate close enough to drag', 1.4); else if (isClient()) { netDrag(t); ME.dragging = t; msg(`Dragging ${t.name} · ${kn('drag')} to let go`, 2); } else if (startDrag(ME, t)) msg(`Dragging ${t.name} · ${kn('drag')} to let go`, 2); }
      }
      if (ME.dragging) { inp.sprint = false; inp.fire = false; inp.firePressed = false; inp.ads = false; }
      if (P.ob?.gun || P.ob?.sat) { inp.f = inp.b = inp.l = inp.r = inp.sprint = false; inp.jumpPressed = inp.crouchPressed = inp.pronePressed = false; inp.fire = inp.firePressed = inp.ads = inp.reloadPressed = false; inp.fragPressed = inp.smokePressed = false; }
      // treat a downed teammate by holding F: stabilised after 1.5 s (no more bleeding out), up on their feet at 4 s
      const rt = reviveTarget();
      if (rt && K('use')) {
        rt.reviveT = (rt.reviveT || 0) + dt; rt.revivedBy = ME; ME.reviving = rt; inp.f = inp.b = inp.l = inp.r = false;
        if (rt.reviveT >= 1.5 && !rt.stab && !rt.stabSent) { rt.stabSent = true; stabilise(rt, ME); if (isClient()) rt.stab = true; }
        if (rt.reviveT >= 4) { rt.reviveT = 0; rt.stabSent = false; revive(rt, ME); ME.reviving = null; }
      }
      else { if (ME.reviving) { ME.reviving.reviveT = 0; ME.reviving.stabSent = false; } ME.reviving = null; }
      if (KP('osprey') && GAME.mode === 'camp' && !ME.jet) { if (isClient()) netOps({ a: 'osprey' }); else msg(campOsprey(ME) || '', 4); }
      if (KP('osprey') && GAME.mode === 'ops' && !ME.jet) { if (isClient()) netOps({ a: 'osprey' }); else msg(opsAct(ME, { a: 'osprey' }), 3); }
      if (KP('radio') && GAME.mode !== 'range') { if (isClient()) NET.peer?.send({ t: 'ride' }); else msg(GAME.mode === 'camp' && !ME.veh && !ME.jet && !P.ob ? campJeep(ME) || '' : rideCall(ME), 4); }
      if (KP('rally') && GAME.mode === 'front') { const r = placeRally(ME); if (r) msg(r, 1.6); }
      // get in a vehicle with F (reviving a teammate comes first)
      if (KP('map')) openMap();
      const atBack = !ME.veh && !ME.jet && ME.downed <= 0 && !rt ? vehicleRear() : null;
      if (atBack && KP('use')) { if (GAME.mode === 'range') refillAtRangeVehicle(); else { openCargo(atBack, atBack.spec?.supply ? 'Ammo truck supplies' : undefined); return; } }
      else if (P.ob && KP('use') && ME.downed <= 0) { useInside(); vehPressT = time; }
      else if (!ME.veh && !ME.jet && ME.downed <= 0 && KP('use') && canOpenChute(P)) { P.para = 2; P.chute = false; sfx('chute'); msg('Canopy open · the mouse steers · W faster, S slower', 2); }
      else if (!ME.veh && !ME.jet && ME.downed <= 0 && !rt && KP('use') && nearOsprey(ME)) { ospreyFromOutside(nearOsprey(ME)); vehPressT = time; }
      else if (!ME.veh && !ME.jet && ME.downed <= 0 && !rt && KP('use') && nearestJet(ME)) { const nj = nearestJet(ME); if (isClient()) NET.peer?.send({ t: 'jet', a: 'in', id: nj.id }); else enterJet(ME, nj); vehPressT = time; }
      else if (!ME.veh && !ME.jet && ME.downed <= 0 && !rt && KP('use')) { const nv = nearestVehicle(ME); if (nv) { const i = freeSeat(nv); if (i < 0) msg('No free seats', 1); else if (isClient()) netVeh({ a: 'in', id: nv.id, s: i }); else if (enterSeat(ME, nv, i)) msg(`${nv.spec.name} · ${nv.spec.seats[i].name}`, 1.4); vehPressT = time; } }
      if (P.ob) carryYaw(ME);
      const ev = ME.jet ? ((playing ? jetControls(ME.jet, dt, { kd: K, kp: KP, mouseL, mouseR, wheel, P, firePressed, client: isClient(), me: ME, noUse: time - vehPressT < 0.4 }) : holdFlight(ME.jet, dt, P)), []) : ME.veh ? (vehicleControls(dt), []) : P.ob ? cabinWalk(ME, inp, dt) : updatePlayer(P, inp, dt);
      if (!ME.jet && !ME.veh && !P.ob && ME.downed <= 0) tryBoard(ME);
      if (P.ob?.gun && ME.alive && ME.downed <= 0) { // on the ramp gun: the view stays inside its arc, left click fires
        const j = P.ob.j; let rel = P.yaw - (j.yawA + Math.PI); while (rel > Math.PI) rel -= 2 * Math.PI; while (rel < -Math.PI) rel += 2 * Math.PI;
        P.yaw = j.yawA + Math.PI + Math.max(-1.2, Math.min(1.2, rel)); P.pitch = Math.max(-1.05, Math.min(0.3, P.pitch));
        if (fireRampGun(j, ME, mouseL)) { sfx('shot', { cal: '7.62', wid: 'l240', loud: 1.25 }); shake = Math.min(0.45, shake + 0.035); }
        else if (firePressed && !rgReady(j)) msg('The ramp is closed: open it to fire (the switch on the right wall, or the pilot presses ' + kn('oRamp') + ')', 2);
      }
      for (const e of ev) {
        if (e.type === 'step') sfx('step', e);
        else if (e.type === 'land') { sfx('land', e); landImpulse(e.speed); if (e.para === 1 && e.speed > 16) { if (isClient()) NET.peer?.send({ t: 'giveup' }); else kill(ME, { weapon: 'Fell without a parachute' }); } }
        else if (e.type === 'jump') sfx('jump');
        else if (e.type === 'slide') sfx('slide');
        else if (e.type === 'dive') sfx('jump');
        else if (e.type === 'diveland') { sfx('land', { speed: 7 }); sfx('slide'); landImpulse(7); shake = Math.min(1.2, shake + 0.5); }
        else if (e.type === 'vault' || e.type === 'mantle') sfx('vault');
      }
      // zone limits
      ME.oobT = outOfZone(ME) && !ME.jet && !P.chute && !P.ob && !P.para ? (ME.oobT || 0) + dt : 0;
      if (ME.oobT > 6) { ME.oobT = 0; if (GAME.mode === 'tdm') kill(ME, { weapon: 'Left the area' }); else { $('fade').style.opacity = 1; setTimeout(() => { respawnPlayer(); $('fade').style.opacity = 0; }, 350); } }
    }
    placeCamera(dt);
    jetSwitch();
    if (!ME.veh && !ME.jet && !P.ob?.gun) updateViewmodel(ME, dt, camera, inp, {});
    updateBullets(dt, camera.position);
    updateNades(dt);
    if (!isClient()) { for (const a of actors) updateVitals(a, dt); for (const a of actors) updateDrag(a); tickAI(dt); updateMode(dt); }
    netTick(dt);
    updateVehicles(dt, vctl); seatCamLate(dt); updateJets(dt); aboardLate(dt); jetCamLate(dt); updateChutes(dt);
    updateHud(dt); vehicleHud(); truckRequests(dt); updateMap(dt, ME, GAME);
    if (ME.jet && ME.alive) drawJetHud(ME.jet, camera, dt, ME); else hideJetHud();
    if (GAME.mode === 'ops') { drawOps(opsNow(), dt); updateOpsScreen(dt); }
    pressed.clear(); firePressed = false; wheel = 0;
  } else {
    // the menu is open in a game on your own (the rest of the match waits): your aircraft flies itself as it was
    // going, and a vehicle you drive lets go of the pedals and the wheel (it used to keep the last keys held)
    if (ME.jet && ME.alive && ME.jet.alive) holdFlight(ME.jet, dt, P);
    VIN.throttle = VIN.steer = 0; VIN.brake = false;
    jetSwitch(); placeCamera(dt); netTick(dt); updateVehicles(dt, vctl); seatCamLate(dt); updateJets(dt); aboardLate(dt); jetCamLate(dt); updateChutes(dt); if (!(ME.jet && ME.alive)) hideJetHud(); updateMap(dt, ME, GAME); if (GAME.mode === 'ops') { drawOps(opsNow(), dt); updateOpsScreen(dt); } if (GAME.state === 'end') updateHud(dt); }
  if (!isClient()) {
    const E = GAME.state === 'play' && GAME.front?.election;
    renderVote(E?.candidates?.includes(ME) ? { c: E.candidates.map(p => [p.id, p.name]), voted: E.votes.has(ME) } : null);
  }
  updateFx(dt); updateGibs(dt); updateSenses(dt); updateDestruct(dt);
  // distant battle sounds during matches, not on the range
  { const want = (GAME.mode === 'tdm' || GAME.mode === 'front' || GAME.mode === 'ops') && GAME.state !== 'end' && started; if (want !== ambOn) { ambOn = want; startAmbience(want); } }
  for (const a of actors) if (a !== ME) { try { animate(a, dt, a.ai ? a.ai.aimPitch : (a.netPitch || 0)); } catch (e) { reportOnce('animate', e); } }
  try { updateCrowd(camera, actors); } catch (e) { reportOnce('far soldiers', e); } // far-off soldiers: one draw call per pose
  const t1 = performance.now();
  if (!mapLoading) {
  updateTargets(dt);
  updateGrass(SPEC.on ? SPEC.x : P.x, SPEC.on ? SPEC.z : P.z);
  if ((lodT -= dt) <= 0) { lodT = 0.25; updateLOD(camera.position.x, camera.position.z); }
  updateMist(camera.position.x, camera.position.y, camera.position.z, dt);
  if (STREAM) { setFoci(streamFoci()); updateStream(dt); updateStreamWorld(camera.position.x, camera.position.z, dt); }
  }
  renderer.info.reset(); postBegin(renderer); renderer.clear();
  if (drawLineup(dt)) { postEnd(renderer, performance.now() / 1000); return; }
  const split = renderWorld(renderer, scene, camera, ME);
  postAO(renderer, camera, split);
  renderer.clearDepth();
  if (!scoped(ME) && ME.alive && !ME.veh && !ME.jet && !P.ob?.gun) { gunLight(dt); renderer.render(gunScene, gunCam); }
  if (ME.jet && ME.alive) renderCockpit(renderer, camera, ME.jet);
  postSun(camera, SUN_DIR); postEnd(renderer, performance.now() / 1000);
  if (S.perf) perfTick(dt, t1 - t0, performance.now() - t1);
}


// ---------- a new version of the game is live: it downloads in the background (update.js) and the game switches to it
// by itself at a natural break, with no question: the scoreboard after a match, the host's lobby, or the menu.
// Never in the middle of a match. A joiner follows its host, so everyone in a match stays on the same build.
let lastInput = Date.now();
for (const ev of ['keydown', 'mousedown', 'mousemove', 'wheel', 'touchstart']) addEventListener(ev, () => { lastInput = Date.now(); }, { passive: true, capture: true });
const idleFor = ms => Date.now() - lastInput > ms;
const typing = () => { const a = document.activeElement; return !!a && (/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) || a.isContentEditable); };
const SW = { endT: 0, going: false };
let joinUpd = 0, waitHost = null, lastList = []; // joining across a version change (joinFromList)
// one quiet line while the switch happens (nothing to press)
function updNote(text) {
  let e = $('updNote');
  if (!e) { e = document.createElement('div'); e.id = 'updNote'; Object.assign(e.style, { position: 'fixed', right: '14px', bottom: '14px', zIndex: 60, background: 'rgba(30,26,20,.9)', border: '1px solid #6a5e44', borderRadius: '6px', padding: '6px 10px', color: '#e8e0cc', font: '13px Barlow,sans-serif', pointerEvents: 'none' }); document.body.appendChild(e); }
  e.textContent = text;
}
// switch now, coming back to the same place: the host's lobby reopens, joiners find it again
function updateNow(b) {
  if (SW.going) return; SW.going = true;
  const host = NET.role === 'host' && NET.peers.length;
  try {
    if (NET.role === 'host' && lastLobby) sessionStorage.setItem('cc-lobby', JSON.stringify({ s: lastLobby, t: Date.now() }));
    if (NET.role === 'client' && NET.hostName) sessionStorage.setItem('cc-rejoin', JSON.stringify({ host: NET.hostName, t: Date.now() }));
  } catch {}
  if (NET.role === 'host') netUpdating(b || UPD.latest);
  updNote('Updating Copper Crater…');
  setTimeout(() => switchTo(b), host ? 700 : 250);
}
// is this a natural break for the new code?
function atBreak() {
  if (mapLoading || launching || cargoMenu) return false;
  if (NET.role === 'client') return false; // a joiner switches when its host does (netUI.hostUpdating)
  if (started && GAME.mode !== 'range') {
    // a match, offline against bots or hosted online: only once it's over, after a few seconds on the scoreboard
    if (GAME.state !== 'end') { SW.endT = 0; return false; }
    if (!SW.endT) SW.endT = Date.now();
    // (a minute when the after-action report is up, so a new build doesn't cut it short)
    return Date.now() - SW.endT > ($('aar')?.style.display === 'block' ? 60000 : 10000);
  }
  SW.endT = 0;
  if (NET.role === 'host') return !!NET.lobby && idleFor(4000) && !typing(); // the host's lobby, between matches
  // the menu (also the firing range's pause menu), once you've stopped clicking and typing for a moment
  if (menu.style.display === 'none' && $('load').style.display === 'none') return false;
  return (document.hidden || idleFor(15000)) && !typing();
}
initUpdates({
  swapSounds: swapSamples,
  low: () => !!NET.role, // online: download more gently, the match connection matters more
  staged: () => { if (atBreak()) updateNow(readyToSwitch()); },
});
startChecks();
setInterval(() => { if (SW.going) return; const b = readyToSwitch(); if (b && atBreak()) updateNow(b); }, 1000);
// a match just ended: look for a new build straight away, so the switch can happen on this scoreboard
{ let was = GAME.state; setInterval(() => { if (GAME.state === 'end' && was !== 'end') checkUpdate(); was = GAME.state; }, 1000); }
// ---------- online: host from your own computer, or join someone else's match
let onlineOK = false, listT = null;
const netUI = {
  status: s => { const e = $('netStatus'); if (e) e.textContent = s; },
  msg: (t, secs) => { msg(t, secs); opsAnswer(t); },
  lobby: st => {
    if (NET.role === 'client') {
      if (started) { started = false; } pause();
      // the host's lobby is on another map: make it here too, then say so
      if (st.map !== MAPID || mapLoading) { if (!mapLoading || mapLoading.id !== st.map) loadMap(st.map, () => lobbySet({ mapOk: MAPID })); }
      else if (st.m.find(x => x.id === st.you)?.mapOk !== MAPID) lobbySet({ mapOk: MAPID });
    }
    showLobby(st);
  },
  remap: map => { if (map !== MAPID) loadMap(map, () => lobbySet({ mapOk: MAPID })); },
  // the host is switching to a new build: switch too, and find the host again afterwards
  hostUpdating: b => { if (!live() || !b || newer(b, BUILD)) updateNow(b || null); },
  // someone tried to join on a build newer than ours: look now, so we switch at the next break (at once in the lobby)
  newerJoiner: () => checkUpdate(),
  joined: m => { showLobby(null); started = true; hudMode(); $('board').style.display = 'none'; beginMatch(); resume(); msg(m.mode === 'camp' ? `Joined ${NET.hostName || 'a friend'}'s campaign · ${TEAMS.A.name} · ${kn('tracker')} tracker · ${kn('map')} war map` : `Joined ${m.mode === 'tdm' ? 'Team Deathmatch' : m.mode === 'ops' ? 'Operations' : 'Frontline'} · ${TEAMS[m.team].name}${m.mode === 'ops' ? ` · ${kn('command')} for the command map` : ''}`, 5); },
  spawned: () => { equip(ME, 0); if (opsScreenOpen() && opsMode === 'respawn') { closeOpsScreen(); resume(); } },
  vote: renderVote,
  cargo: cargoReply,
  rearmed: () => { equip(ME); sfx('ammo'); },
  loadout: () => kitNow(),
  entered: (v, i) => msg(`${v.spec.name} · ${v.spec.seats[i].name}`, 1.4),
  resupplied: m => truckGave(m.give, m.gear),
  exited: () => equip(ME, ME.cur || 0),
  left: why => { started = false; hudMode(); pause(); netUI.status(why); msg(why, 4); refreshList(); },
  // the campaign's host left or handed over: you run the war now, or you move to whoever does
  takeOver: at => { startCampFrom(null, at); applyLoadout(); equip(ME); startHosting(CAMP.kind === 'pub' ? campName() : NET.hostName ? `${NET.hostName}'s campaign` : campName(), playerName(), CAMP.kind === 'pub' ? '' : CAMP.room); msg('The host left: your computer runs the war now, and your friends are joining you', 6); },
  follow: (name, at) => { msg(`Moving to ${name}'s game…`, 6); followHost(name, at, 0); },
  wear: () => { if ($('aar')?.style.display === 'block') drawPhotos(); },
};
// the public war turned out to be running in another game as well: join that one
CWNET.taken = host => { if (CAMP.kind !== 'pub' || NET.role !== 'host') return; msg('The public war is running in another game: moving you there', 6); joinFromList(host, 'reach'); };
// join a friend's own campaign with the invite code they gave you
async function joinByCode() {
  const code = String($('campCode').value || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
  if (code.length < 4) { netUI.status('Type the invite code your friend gave you'); return; }
  if (!onlineOK) { netUI.status('Joining a friend needs an internet connection'); return; }
  let list = []; try { list = await listMatches(code); } catch {}
  const m = list.find(x => x.mode === 'camp' && x.v === PROTO);
  if (!m) { netUI.status(list.length ? 'Your friend is on another version of the game: it updates by itself at their next break' : `No campaign with the code ${code} is running right now`); msg(`No campaign with the code ${code} is running right now`, 4); return; }
  CAMP.kind = code === S.campRoom ? 'own' : 'visit'; CAMP.room = code; lastList = [...lastList.filter(x => x.id !== m.id), m];
  joinFromList(m.id, m.map);
}
$('campJoin').onclick = () => { sfx('ui'); joinByCode(); };
$('campCode').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); joinByCode(); } };
// ---- rebel support panel (Campaign, J)
const SUPP = { open: false, t: 0 };
function supportPanel() {
  let el = $('supp');
  if (!el) { el = document.createElement('div'); el.id = 'supp'; el.style.cssText = 'position:fixed;left:50%;bottom:120px;transform:translateX(-50%);background:rgba(18,13,9,.88);border:1px solid #b8683a;border-radius:8px;padding:10px 14px;color:#eadfca;font:500 15px Barlow,sans-serif;z-index:30;min-width:360px;pointer-events:none'; document.body.appendChild(el); }
  SUPP.t = 0.25;
  if (!SUPP.open) { el.style.display = 'none'; return; }
  const st = isClient() ? (GAME.war?.cSup || { pts: 0, cd: {} }) : supportState();
  el.innerHTML = `<div style="font:700 14px 'Barlow Condensed',sans-serif;letter-spacing:.14em;color:#e8a878">REBEL SUPPORT · ${st.pts} point${st.pts === 1 ? '' : 's'}</div>` + SUP_KEYS.map((k, i) => {
    const S = REBEL_SUP[k], cd = st.cd?.[k] || 0, ok = !cd && st.pts >= S.cost;
    return `<div style="margin-top:6px;opacity:${ok ? 1 : 0.5}"><b>${i < 3 ? kn('slot' + (i + 1)) : kn('plate')}</b> ${S.n} · ${S.cost} pt${S.cost > 1 ? 's' : ''}${cd ? ` · ready in ${cd} s` : ''}<br><small style="color:#bfae90">${S.d}</small></div>`;
  }).join('') + `<div style="margin-top:8px;color:#bfae90;font-size:13px">Free places and prisoners for more points · ${kn('command')} closes</div>`;
  el.style.display = 'block';
}
// the ground where you're looking (up to 900 m), for calls made "where you're looking"
function aimGround() {
  const d = new THREE.Vector3(); camera.getWorldDirection(d); const o = camera.position;
  for (let t = 4; t < 900; t += 4) { const x = o.x + d.x * t, y = o.y + d.y * t, z = o.z + d.z * t; if (y <= heightAt(x, z)) return { x, z }; }
  return { x: o.x + d.x * 300, z: o.z + d.z * 300 };
}
function netOff() { if (isClient()) leave(); closeLobby(); showLobby(null); stopHosting(); }

// ---------- the pre-match lobby
let launching = false, lastLobby = null, lobbyView = null;
const TN = t => TEAMS[t]?.name || t;
function hostLobby(s) {
  if (mapLoading) { msg('Wait for the map to finish loading', 2); return; }
  lastLobby = { ...(lastLobby || {}), destr: S.destr !== false, ...s };
  openLobby(lastLobby, S.pname || 'Player', S.mname, onlineOK && !!S.listed);
  started = false; pause(); showLobby(lobbyState('host'));
}
function showLobby(st) {
  lobbyView = st;
  const box = $('lobbyBox'), inL = !!st;
  box.style.display = inL ? '' : 'none';
  if (menu.style.display !== 'none') playLayout();
  if (!inL) { box.innerHTML = ''; renderPlayHome(); return; }
  const host = NET.role !== 'client', s = st.s, me = st.m.find(x => x.id === st.you) || {}; // the setup screen is the host's even before the match is listed
  const opt = (v, t, cur) => `<option value="${esc(v)}" ${String(cur) === String(v) ? 'selected' : ''}>${esc(t)}</option>`;
  const dis = host ? '' : 'disabled';
  const sizes = LOBBY_SIZES;
  const col = t => {
    const ps = st.m.filter(x => x.team === t);
    return `<div class="tcol"><h4>${t === 'auto' ? 'Not picked yet' : esc(TN(t))}${(s.mode === 'front' || s.mode === 'ops') && t !== 'auto' ? ` · ${s.att === t ? 'attacking' : 'defending'}` : ''}</h4>${ps.map(x => `<div class="pl ${x.id === st.you ? 'me' : ''}"><span>${x.host ? '★ ' : ''}${esc(x.name)}</span><span class="${x.ready ? 'rdy' : 'nrdy'}">${x.ready ? 'Ready' : '…'}</span></div>`).join('') || '<div class="pl"><span class="nrdy">' + (t === 'auto' ? '' : s.bots ? 'Bots' : 'Empty') + '</span></div>'}</div>`;
  };
  const sameSide = me.team === 'auto' ? st.m : st.m.filter(x => x.team === me.team);
  const ready = st.m.filter(x => x.ready).length;
  const listed = host && NET.role === 'host';
  box.innerHTML = `<h3>${host ? 'Match setup' : 'Lobby'} · ${esc(host ? (S.mname || (S.pname || 'Player') + "'s match") : NET.matchName || 'Match')}</h3>
    <p>${host ? (listed ? 'Listed: others can see this match and join. Start it when everyone is ready.' : 'Set the match up and start it. Tick "List this match" to let others join.') : 'Waiting for the host to start the match.'} Map: <b>${esc(st.mapName)}</b> · <span id="lbMapLoad">${mapLoading ? 'loading…' : 'Map ready'}</span> · ${st.m.length} of ${s.size * 2} places</p>
    ${host ? `<div class="lgrid">
      <label>Your name<input type="text" id="lbName" maxlength="18" value="${esc(S.pname || '')}" placeholder="Player"></label>
      <label>Match name<input type="text" id="lbMName" maxlength="18" value="${esc(S.mname || '')}" placeholder="optional"></label>
      ${onlineOK ? `<label class="chk" style="flex-direction:row;align-items:center;gap:8px"><input type="checkbox" id="lbList" ${listed ? 'checked' : ''}> List this match so others can join</label>` : '<span class="note">Online play works on the game\'s website, not inside Claude.</span>'}
    </div>` : ''}
    <div class="lgrid">
      <label>Mode<select id="lbMode" ${dis}>${[['tdm', 'Team Deathmatch'], ['front', 'Frontline'], ['ops', 'Operations']].map(([v, t]) => opt(v, t, s.mode).replace('<option', v !== 'ops' && opsOnly(st.map) ? '<option disabled' : '<option')).join('')}</select></label>
      <label>Map<select id="lbMap" ${dis}>${Object.entries(MAPS).filter(([k, m]) => !m.camp || k === st.map).map(([k, m]) => opt(k, m.name + (m.ops ? ' (Operations only)' : ''), st.map).replace('<option', s.mode !== 'ops' && m.ops ? '<option disabled' : '<option')).join('')}</select></label>
      <label>Players<select id="lbSize" ${dis}>${sizes.map(n => opt(n, n + ' v ' + n, s.size)).join('')}</select></label>
      <label>Difficulty<select id="lbSkill" ${dis}>${opt(0.75, 'Recruit', s.skill)}${opt(1, 'Regular', s.skill)}${opt(1.3, 'Veteran', s.skill)}</select></label>
      ${s.mode === 'tdm' ? `<label>Kill limit<select id="lbLimit" ${dis}>${[30, 40, 60, 100, 150].map(n => opt(n, n, s.limit)).join('')}</select></label>` : `<label>Attacking team<select id="lbAtt" ${dis}>${opt('A', TN('A'), s.att)}${opt('B', TN('B'), s.att)}</select></label>`}
      ${s.mode === 'ops' ? `<label>Objectives<select id="lbDiff" ${dis}>${Object.entries(DIFFS).map(([k, d]) => opt(k, `${d.n} · ${d.obj}`, s.diff)).join('')}</select></label>
      <label>Lives each<select id="lbLives" ${dis}>${LIVES.map(n => opt(Number.isFinite(n) ? n : -1, Number.isFinite(n) ? (n === 1 ? '1 (then spectate)' : n) : 'Unlimited', s.lives)).join('')}</select></label>
      <label>Time limit<select id="lbTime" ${dis}>${[30, 45, 60, 90].map(n => opt(n, n + ' min', s.minutes)).join('')}</select></label>
      <label>Starting budget (both teams)<select id="lbBudget" ${dis}>${BUDGETS.map(n => opt(n, n, s.budget)).join('')}</select></label>` : ''}
      <label>Teams<select id="lbTeams" ${dis}>${opt('choose', 'Players pick their team', s.teams)}${opt('random', 'Random teams', s.teams)}</select></label>
      <label>Empty places<select id="lbBots" ${dis}>${opt('1', 'Filled with bots', s.bots ? 1 : 0)}${opt('0', 'Left empty (players only)', s.bots ? 1 : 0)}</select></label>
      <label>Buildings<select id="lbDestr" ${dis}>${opt('1', 'Break under fire', s.destr === false ? 0 : 1)}${opt('0', "Can't be damaged", s.destr === false ? 0 : 1)}</select></label>
    </div>
    <div class="teams">${col('A')}${col('B')}${col('auto')}</div>
    <div class="row">
      ${s.teams === 'choose' ? `<button class="ghost" data-team="A">Join ${esc(TN('A'))}</button><button class="ghost" data-team="B">Join ${esc(TN('B'))}</button>` : '<span class="note">Teams are picked at random when the match starts</span>'}
      <button class="ghost" id="lbLoad">Change loadout</button>
      <label style="flex-direction:row;align-items:center;gap:6px">Vote for ${s.mode === 'front' ? 'squad leader' : s.mode === 'ops' ? 'commander' : 'leader'}<select id="lbVote"><option value="">No vote</option>${sameSide.map(x => opt(x.id, x.name, me.vote)).join('')}</select></label>
    </div>
    <div class="row">
      <button id="lbReady" class="${me.ready ? '' : 'ghost'}">${me.ready ? 'Ready ✓' : 'Ready up'}</button>
      ${host ? `<button id="lbStart" ${mapLoading || !lobbyMapsReady() ? 'disabled' : ''}>${mapLoading ? 'Loading the map…' : !lobbyMapsReady() ? 'Players still loading the map…' : `Start match (${ready}/${st.m.length} ready)`}</button><button class="ghost" id="lbClose">Back</button>` : '<button class="ghost" id="lbLeave">Leave</button>'}
    </div>`;
  const set = patch => host ? lobbyHost(patch) : lobbySet(patch);
  const bind = (id, f) => { const e = $(id); if (e) e.onchange = () => f(e.value); };
  if (host) {
    bind('lbMode', v => { lastLobby.mode = v; lobbyHost({ mode: v }); });
    bind('lbSize', v => { lastLobby.size = +v; lobbyHost({ size: +v }); });
    bind('lbSkill', v => { lastLobby.skill = +v; lobbyHost({ skill: +v }); });
    bind('lbLimit', v => { lastLobby.limit = +v; lobbyHost({ limit: +v }); });
    bind('lbAtt', v => { lastLobby.att = v; lobbyHost({ att: v }); });
    bind('lbTeams', v => { lastLobby.teams = v; lobbyHost({ teams: v }); });
    bind('lbBots', v => { lastLobby.bots = v === '1'; lobbyHost({ bots: v === '1' }); });
    bind('lbDestr', v => { lastLobby.destr = v === '1'; S.destr = v === '1'; saveS(); if ($('destr')) $('destr').value = v; lobbyHost({ destr: v === '1' }); });
    bind('lbDiff', v => { const d = DIFFS[v]; lastLobby.diff = v; lastLobby.lives = d.lives; lobbyHost({ diff: v, lives: d.lives }); });
    bind('lbLives', v => { lastLobby.lives = +v; lobbyHost({ lives: +v }); });
    bind('lbTime', v => { lastLobby.minutes = +v; lobbyHost({ minutes: +v }); });
    bind('lbBudget', v => { lastLobby.budget = +v; lobbyHost({ budget: +v }); });
    // a new map is made in the background; everyone in the lobby makes it too, and Start waits until all have it
    bind('lbMap', v => { if (v === MAPID && !mapLoading) return; lobbyHost({ mapOk: null }); loadMap(v, () => { lobbyHost({ mapOk: MAPID }); }); setTimeout(() => lobbyHost({}), 50); });
    const nm = $('lbName'), mn = $('lbMName'), li = $('lbList');
    if (nm) nm.onchange = () => { S.pname = cleanName(nm.value); nm.value = S.pname; saveS(); if ($('pname')) $('pname').value = S.pname; lobbyRename(S.pname, S.mname); };
    if (mn) mn.onchange = () => { S.mname = mn.value.trim().slice(0, 18); saveS(); lobbyRename(S.pname, S.mname); };
    if (li) li.onchange = () => { S.listed = li.checked; saveS(); lobbyListed(li.checked, S.pname || 'Player', S.mname); };
    $('lbStart').onclick = () => { if (opsOnly(MAPID) && lastLobby?.mode !== 'ops') { msg(`${MAP.name} is for Operations only`, 3); return; } if (!mapLoading && lobbyMapsReady()) launchFromLobby(); };
    $('lbClose').onclick = () => { closeLobby(); stopHosting(); showLobby(null); };
  } else $('lbLeave').onclick = () => { leave(); showLobby(null); refreshList(); };
  box.querySelectorAll('[data-team]').forEach(b => b.onclick = () => set({ team: b.dataset.team }));
  $('lbReady').onclick = () => set({ ready: !me.ready });
  bind('lbVote', v => set({ vote: v || null }));
  $('lbLoad').onclick = () => showTab('loadout');
}
// back from the loadout tab: tell the host what we're carrying
function lobbyMapsReady() { const L = lobbyView; return !L || L.m.every(x => x.host || x.mapOk === L.map); }
function lobbyLoadoutSync() { if (lobbyView && NET.role === 'client') { applyLoadout(); lobbySet({ lo: { ...LO } }); } }
function launchFromLobby() {
  const s = { ...NET.lobby.s }, plan = lobbyPlan();
  if (!s.bots) { const n = { A: 0, B: 0 }; for (const t of plan.team.values()) n[t]++; if (!n.A || !n.B) { msg('With bots off, each team needs at least one player', 3); return; } }
  launching = true;
  try {
    applyLoadout(); started = true; setDestr(s.destr);
    if (s.mode === 'ops') startOpsMode({ attTeam: s.att, skill: s.skill, teamSize: s.size, hostTeam: plan.hostTeam, diff: s.diff, lives: s.lives === -1 ? Infinity : s.lives, minutes: s.minutes, budget: s.budget });
    else if (s.mode === 'front') startFront({ attTeam: s.att, skill: s.skill, teamSize: s.size, hostTeam: plan.hostTeam });
    else startTDM({ skill: s.skill, limit: s.limit, teamSize: s.size, hostTeam: plan.hostTeam });
    const who = lobbyLaunch(plan);
    if (s.mode === 'front') { const lid = plan.leader[GAME.front.attTeam]; if (who[lid]) lobbyLeader(who[lid]); }
    if (s.mode === 'ops') { refreshCommanders(); for (const t of ['A', 'B']) if (who[plan.leader[t]]) opsCommander(t, who[plan.leader[t]]); }
    for (const a of actors) if (a !== ME) animate(a, 0.016, 0);
    S.setup = { ...(S.setup || {}), [s.mode]: { ...s } }; saveS();
    showLobby(null); equip(ME); hudMode(); beginMatch(); resume();
    if (s.mode === 'ops') opsIntro(); else msg(s.mode === 'front' ? `Frontline · ${ME.team === GAME.front.attTeam ? 'attacking' : 'defending'}${ME.leader ? ` · you are squad leader (${kn('rally')} places a spawn point)` : ''}` : `Team Deathmatch · ${TDM.name || MAP.name} · first to ${GAME.limit}`, 4);
  } finally { launching = false; }
}
// a match from the list: matches over 64 players carry their real size after the mode ('front~5k' = Frontline, 200)
const listed = m => { const [mode, big] = String(m.mode || '').split('~'), cap = big ? parseInt(big, 36) : 0; return { ...m, mode, max: cap > 0 && cap <= 400 ? cap : m.max }; };
function netAfterStart() {
  if (!onlineOK || !S.listed) { stopHosting(); return; }
  if (NET.role === 'host') { startHosting(S.mname, S.pname); rehost(); } else startHosting(S.mname, S.pname);
}
async function refreshList() {
  if (!onlineOK) return;
  const box = $('mlist');
  let list;
  try { list = await listMatches(); } catch { box.innerHTML = '<p class="note">Couldn\'t load the list. Try again in a moment.</p>'; return; }
  list = list.filter(m => m.v === PROTO && m.st !== 'end' && m.id !== NET.hostConn?.id);
  lastList = list;
  if (!list.length) { box.innerHTML = '<p class="note">No public matches right now. Host one: pick a mode, choose Host online, then Create game.</p>'; return; }
  box.innerHTML = list.map(listed).map(m => `<button data-j="${esc(m.id)}" data-map="${esc(m.map)}">${esc(m.name || 'Match')}<span>${esc(m.mode === 'tdm' ? 'Team Deathmatch' : m.mode === 'front' ? 'Frontline' : m.mode === 'ops' ? 'Operations' : m.mode === 'camp' ? 'Campaign' : m.mode)} · ${esc(m.mapName || m.map)} · ${m.n | 0}/${m.max | 0} players${m.st === 'lobby' ? ' · in the lobby' : ''}</span></button>`).join('');
  box.querySelectorAll('button').forEach(b => b.onclick = () => joinFromList(b.dataset.j, b.dataset.map));
}
async function joinFromList(id, map) {
  S.pname = cleanName($('pname').value); saveS();
  if (map && map !== MAPID) { // make the host's map here first (in the background), then join
    netUI.status(`Loading ${MAPS[map]?.name || map}…`);
    loadMap(map, () => joinFromList(id, MAPID)); return;
  }
  stopHosting();
  netUI.status('Connecting to the host…');
  // who hosts it, so we can find them again if the game switches to a new build mid-session
  NET.hostName = lastList.find(x => x.id === id)?.host || (waitHost?.id === id ? waitHost.host : null) || null;
  try { applyLoadout(); await joinMatch(id, S.pname, { ...LO }); joinUpd = 0; waitHost = null; }
  catch (e) {
    netUI.status(e.message);
    // our build is older than the host's: switch to the new one and join the same match from there (twice at most)
    if (e.upd === 'old' && live() && joinUpd < 2) {
      try { sessionStorage.setItem('cc-join', JSON.stringify({ id, map: MAPID, t: Date.now(), n: joinUpd + 1 })); } catch {}
      updateNow(null); return;
    }
    // the host is still on the previous build: it switches at its next break; keep trying for a few minutes
    if (e.upd === 'host-old') { hostWait(id); return; }
    refreshList();
  }
}
async function followHost(name, at, n) {
  let list = []; try { list = await listMatches(CAMP.kind === 'pub' ? '' : CAMP.room); } catch {}
  const m = list.map(listed).find(x => x.host === name && x.mode === 'camp');
  if (m) { NET.keepAt = at; joinFromList(m.id, m.map); return; }
  if (n < 20) { setTimeout(() => followHost(name, at, n + 1), 2000); return; }
  // they never turned up: carry on alone from the latest copy of the war
  startCampFrom(null, at); applyLoadout(); equip(ME); msg(`Couldn't reach ${name}'s game: you're carrying on the war on your own`, 6);
}
async function hostWait(id) {
  if (!waitHost || waitHost.id !== id) { let list = []; try { list = await listMatches(); } catch {} waitHost = { id, host: list.find(x => x.id === id)?.host || waitHost?.host || null, n: 0 }; }
  if (++waitHost.n > 20) { netUI.status('The host hasn\'t switched to the new version yet. Try joining again later.'); waitHost = null; refreshList(); return; }
  setTimeout(async () => {
    if (!waitHost || NET.role) return;
    let list = []; try { list = await listMatches(); } catch {}
    const m = list.find(x => x.id === waitHost.id) || (waitHost.host && list.find(x => x.host === waitHost.host));
    if (m) { waitHost.id = m.id; joinFromList(m.id, m.map); } else hostWait(waitHost.id);
  }, 9000);
}
async function setupOnline() {
  if (setupOnline.done) return; setupOnline.done = true;
  onlineOK = await onlineAvailable();
  renderPlayHome(); mapStatus();
  if (!onlineOK) return;
  $('pname').value = S.pname || '';
  $('pname').onchange = () => { S.pname = cleanName($('pname').value); $('pname').value = S.pname; saveS(); };
  $('refresh').onclick = refreshList;
  refreshList();
  // refresh while the menu is open (each refresh is a request on the free plan, so not too often)
  clearInterval(listT); listT = setInterval(() => { if (menu.style.display !== 'none' && $('p-play').classList.contains('on')) refreshList(); }, 20000);
  let pend = null; try { pend = JSON.parse(sessionStorage.getItem('cc-join') || 'null'); sessionStorage.removeItem('cc-join'); } catch {}
  if (pend && Date.now() - pend.t < 120000) { joinUpd = pend.n || 0; joinFromList(pend.id, pend.map || MAPID); }
  // came back from a map change: the host reopens the lobby; joiners find it again and rejoin
  let lb = null, rj = null;
  try { lb = JSON.parse(sessionStorage.getItem('cc-lobby') || 'null'); sessionStorage.removeItem('cc-lobby'); rj = JSON.parse(sessionStorage.getItem('cc-rejoin') || 'null'); sessionStorage.removeItem('cc-rejoin'); } catch {}
  if (lb && Date.now() - lb.t < 120000) { S.listed = true; hostLobby(lb.s); }
  if (rj && Date.now() - rj.t < 120000) {
    let tries = 0;
    // (after an update the host may take a while to build its map again, so keep looking for a couple of minutes)
    const look = async () => { if (NET.role) return; let list = []; try { list = await listMatches(); } catch {} const mine = list.filter(x => x.host === rj.host && x.st !== 'end'), m = mine.find(x => x.st === 'lobby' && x.map === MAPID) || mine.find(x => x.st === 'lobby') || mine[0]; if (m) joinFromList(m.id, m.map); else if (++tries < 48) setTimeout(look, 2500); else netUI.status('Couldn\'t find the host\'s match again'); };
    setTimeout(look, 2000);
  }
}
addEventListener('beforeunload', () => netOff());

// ---------- map choice: the page reloads with the map in its address and builds that world
$('mapSub').textContent = `Phase 2 build · ${MAP.name}`;
const brainLine = () => { const t = learnInfo(); $('mapSub').textContent = `Phase 2 build · ${MAP.name}${t ? ' · ' + t : ''}`; };
loadBrain().then(brainLine);
$('mapSel').innerHTML = Object.entries(MAPS).map(([k, m]) => `<option value="${k}" ${k === MAPID ? 'selected' : ''}>${esc(m.name)}</option>`).join('');
$('mapBlurb').textContent = MAP.blurb;
$('mapSel').onchange = () => { const k = $('mapSel').value; if (k === MAPID) return; loadMap(k); };
setTimeout(() => mapStatus(), 0); // (Operations-only maps: grey out the other modes from the start)
// ---------- boot
// make the world for the current map. At boot it shows on the loading screen; later (another map picked in the menu or
// the lobby) it runs in the background, a slice at a time, while the menu and the lobby connection keep working.
const yieldNow = () => new Promise(r => setTimeout(r, 0));
async function buildWorld(say) {
  await say('Shaping the land', 0.05);
  // the land comes ready-made when the launcher has it (mapcache.js); otherwise it's made and kept for next time
  const land = floats(await loadBytes('land', MAPID));
  if (!(await generateAsync(k => say('Shaping the land', 0.05 + k * 0.3, true), yieldNow, land))) saveBytes('land', MAPID, H.slice());
  await say('Building towns, farms and roads', 0.36);
  buildLayout(); indexFoliage();
  await say('Mapping routes for the AI', 0.5);
  buildNav(); clearVnav();
  await say('Building the terrain', 0.58);
  const colours = await loadBytes('colours', MAPID);
  if (!(await buildTerrain(k => say('Building the terrain', 0.58 + k * 0.2, true), yieldNow, colours))) saveBytes('colours', MAPID, terrainColours().slice());
  await say('Growing trees and bushes', 0.8);
  buildVegetation();
  await say('Placing buildings and cover', 0.9);
  buildProps();
  // the campaign's 60 km map: load the land and what stands on it around where you start
  mapView();
  if (STREAM) { setFoci([{ x: SPAWN.x, z: SPAWN.z }]); await settleStream(k => say('Loading the land around you', 0.9 + k * 0.09, true), yieldNow, 900); }
}
// the campaign map is seen much further (the land and the cities' outlines out to about 10 km)
function mapView() {
  const far = STREAM ? 12000 : 6000; if (camera.far !== far) { camera.far = far; camera.updateProjectionMatrix(); }
  if (scene.fog) { scene.fog.near = STREAM ? 2600 : 1400; scene.fog.far = STREAM ? 10500 : 4800; }
}
// the places the campaign map keeps loaded: you (the camera) and, on the host, every other player
function streamFoci() {
  const f = [{ x: camera.position.x, z: camera.position.z }];
  for (const a of actors) if (a !== ME && a.alive && (a.isPlayer || a.remote)) f.push({ x: a.p.x, z: a.p.z });
  return f;
}
export let mapLoading = null; // { id, k, text } while a new map is being made
async function loadMap(id, onDone) {
  if (!MAPS[id] || id === MAPID && !mapLoading) { onDone?.(true); return; }
  if (mapLoading) { mapLoading.next = { id, onDone }; return; }
  mapLoading = { id, k: 0, text: 'Starting' };
  const say = async (text, k) => { mapLoading.text = text; mapLoading.k = k; mapStatus(); await yieldNow(); };
  try {
    // leave whatever was going on, and free the old world
    if (GAME.mode !== 'range') { started = false; }
    startRange(); clearGore(); clearIntel();
    disposeWorld(); resetCollide();
    setMap(id); resetMap();
    try { history.replaceState(null, '', '#' + id); } catch {}
    await buildWorld(say);
    rememberMap();
    startRange(); placeCamera(0.016); updateLOD(P.x, P.z); updateGrass(P.x, P.z);
    try { renderer.compile(scene, camera); } catch {}
  } catch (e) { reportOnce('loading the map', e); }
  const next = mapLoading.next; mapLoading = null; mapStatus(); brainLine();
  $('mapSel').value = MAPID; $('mapBlurb').textContent = MAP.blurb;
  onDone?.(true);
  if (next) loadMap(next.id, next.onDone);
}
// show progress where people are looking: the map card, and the lobby
function mapStatus() {
  const t = mapLoading ? `Loading ${MAPS[mapLoading.id].name}… ${Math.round(mapLoading.k * 100)}% · ${mapLoading.text}` : '';
  if (mapLoading) $('mapBlurb').textContent = t;
  const e = document.getElementById('lbMapLoad'); if (e) e.textContent = t || 'Map ready';
  const b = document.getElementById('lbStart'); if (b && NET.role !== 'client') b.disabled = !!mapLoading || !lobbyMapsReady();
  // the home screen: Create game waits for the map; the campaign tile says what it will do
  { const c = $('goCamp'), t = $('campCta'); if (c && t) { c.disabled = !!mapLoading; t.textContent = mapLoading?.id === 'reach' ? `Loading Harrow Reach… ${Math.round(mapLoading.k * 100)}%` : MAPID === 'reach' ? 'Deploy' : 'Deploy (loads Harrow Reach)'; } }
  { const pub = S.campKind === 'pub';
    for (const k of $('campKind')?.children || []) { const on = (k.dataset.k === 'pub') === pub; k.classList.toggle('on', on); k.setAttribute('aria-checked', on ? 'true' : 'false'); }
    const kn = $('campKindNote'); if (kn) kn.textContent = pub ? 'The one war everybody shares. It goes on while you\'re away, and anyone can join the game running it.' : 'Yours alone (and any friends you invite). It only moves on while you play it.';
    const h = $('campHost'); if (h) { h.textContent = onlineOK && !pub ? `${S.campHost ? '☑' : '☐'} Friends can join with your invite code${S.campHost && S.campRoom ? ` (${S.campRoom})` : ''}` : ''; h.classList.toggle('on', !!S.campHost); }
    const cc = $('campCode'); if (cc) cc.disabled = !onlineOK; }
  { const n = $('campNote'); if (n) n.textContent = globalThis.WHG ? '' : 'In a browser this map needs a fast computer with plenty of memory; the launcher is the way to play it.'; }
  { const l = $('campLocks'); if (l) { const k = lockedIn(LO); l.textContent = k.length ? `Your loadout has ${k.length} item${k.length > 1 ? 's' : ''} you haven't unlocked yet (${k.slice(0, 3).map(x => x.label).join(', ')}${k.length > 3 ? '…' : ''}); open ones go in their place.` : ''; } }
  if (!mapLoading) { if (!opsOnly(MAPID)) S.lastPlain = MAPID; else if (!campOnly(MAPID)) S.lastOps = MAPID; }
  renderPlayHome();
}
globalThis.__cc = { loadMap: (id, f) => loadMap(id, f), get loading() { return mapLoading; } };
async function boot(saved) {
  await buildWorld((t, k) => step(t, k));
  rememberMap();
  makeMe(); initModes(ME); initNet(ME, netUI); startRange();
  GAME.opsNow = opsNow; GAME.afterSpawn = () => equip(ME);
  const opsDo = m => { if (isClient()) { netOps(m); return 'Sent'; } return opsAct(ME, m); };
  initMapUI({
    me: () => ME, close: closeMap, myId: myNetId, spec: () => SPEC.on ? SPEC : null,
    shared: () => GAME.mode === 'ops' && !!opsNow(),
    role: () => { const V = opsNow(), id = myNetId(); return !V ? 'solo' : V.cmd === id ? 'commander' : V.off.includes(id) ? 'officer' : 'soldier'; },
    marks: () => opsNow()?.marks || [],
    mark: (x, z, k) => opsDo({ a: 'mark', x, z, k }), unmark: id => opsDo({ a: 'unmark', id }), relay: id => opsDo({ a: 'relay', id }), approve: (id, how) => opsDo({ a: 'approve', id, how }),
  });
  initOpsUI({
    get me() { return ME; }, game: GAME, view: opsNow, myId: myNetId, kn,
    hostId: a => isClient() ? (a === ME ? NET.myId : a.netId) : a.id,
    act: m => { if (isClient()) { netOps(m); return undefined; } return opsAct(ME, m); },
    respawn: i => opsRespawn(i), close: closeOps, msg: t => msg(t, 3), spec: () => SPEC.on ? SPEC : null,
  });
  applyGfx(); placeCamera(0.016); updateLOD(P.x, P.z);
  await step('Warming up shaders', 0.88);
  updateGrass(P.x, P.z); updateGrass(P.x, P.z); updateGrass(P.x, P.z);
  initCrowd();
  renderer.compile(scene, camera); renderer.compile(gunScene, gunCam);
  await step('Ready', 1);
  // the loading screen turns into the title screen
  const go = $('go'); go.style.visibility = 'visible'; $('load').classList.add('ready'); go.focus(); launcherAd();
  go.onclick = () => { sfx('ui'); enterMenu('play'); };
  // back from a quiet switch to a new build: carry straight on to the menu (and the lobby or match we were in);
  // the browser only lets sound start after a click or a key, so it wakes on the first one
  if (UPD.back) {
    enterMenu('play');
    const wake = () => { initAudio(); removeEventListener('pointerdown', wake, true); removeEventListener('keydown', wake, true); };
    addEventListener('pointerdown', wake, true); addEventListener('keydown', wake, true);
  }
  requestAnimationFrame(frame);
  void saved; void TDM; void heightAt;
}
// The WildHavenGames launcher opens the game hidden once after each install or update (WHG.prebake) to make every
// map's slow parts ahead of time, so no match waits for them. Nothing is shown and nothing else starts.
async function prebakeMaps() {
  const ids = Object.keys(MAPS);
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i];
    try {
      disposeWorld(); resetCollide();
      setMap(id); resetMap();
      await buildWorld((t, k) => globalThis.WHG.prebakeProgress(`${MAPS[id].name}: ${t}`, (i + (k || 0)) / ids.length));
    } catch (e) { console.error('preparing', id, e); }
  }
  await mapsSaved();
  await globalThis.WHG.prebakeDone(true);
}
// Discord status through the WildHavenGames launcher: "Playing Copper Crater" with the mode and map.
// Only in the launcher (WHG.setActivity); the launcher sends Discord at most one update every 15 s.
if (globalThis.WHG?.setActivity && !globalThis.WHG.prebake) {
  let lastAct = '';
  const activity = () => {
    if (!started || !MAP) return { details: 'In the menu', state: '' };
    const where = GAME.mode === 'camp' ? `Campaign · ${MAP.name}` : GAME.mode === 'range' ? `Firing Range · ${MAP.name}` : GAME.mode === 'tdm' && TDM?.name ? `Team Deathmatch · ${TDM.name}, ${MAP.name}` : `${MODE_NAMES[GAME.mode] || 'Match'} · ${MAP.name}`;
    const how = NET.role === 'client' ? 'Online match' : NET.role === 'host' && (S.listed || GAME.mode === 'camp' && NET.room) ? 'Hosting online' : GAME.mode === 'range' ? 'Practising' : 'Playing with bots';
    return { details: where, state: how };
  };
  const sendActivity = () => {
    let a; try { a = activity(); } catch { return; }
    const k = a.details + '|' + a.state;
    if (k !== lastAct) { lastAct = k; globalThis.WHG.setActivity(a).catch?.(() => {}); }
  };
  setInterval(sendActivity, 5000); setTimeout(sendActivity, 1500);
}
if (globalThis.WHG?.prebake) prebakeMaps();
else if (hot?.ready) hot.ready(d => boot(d)); else boot(hot?.data);
