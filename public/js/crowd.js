// Far-off soldiers drawn in bulk. A soldier is 12 body parts (and a gun), each its own draw call, so 128 of them would
// be well over 1,500 draw calls a frame. Past about 110 m (counted like the soldier LOD, so a scope's zoom brings them
// closer) a living soldier on foot is drawn instead as one copy of a ready-posed figure: standing, two running steps,
// crouching, lying down or wounded on the ground. Two sides x six poses = 12 draw calls for everyone far away, however
// many there are. Up close nothing changes: the full body, its animation and its gun.
import * as THREE from 'three';
import { makeSoldier, bakeSoldierGeo, soldierMat } from './soldiermodel.js';
import { animate } from './actors.js';
import { scene } from './world.js';

const POSES = ['stand', 'stepA', 'stepB', 'crouch', 'prone', 'down'];
const FAR = 110, HYST = 6, T36 = Math.tan(36 * Math.PI / 180), HOT = 5; // HOT: jetview.js's thermal-picture layer
const C = { built: false, mesh: { A: {}, B: {} }, cap: 0 };
export const crowdStats = { far: 0, near: 0, calls: 0 };

// one figure per pose, baked from a real soldier posed by the same animation code (medium-low detail, no gun)
function poseGeo(team, pose) {
  const b = makeSoldier(team, 0);
  const p = { x: 0, y: 0, z: 0, yaw: 0, vx: 0, vz: 0, h: 1.8, lean: 0, stance: 'stand', sprinting: false };
  const a = { body: b, p, alive: true, downed: 0, action: null, anim: { phase: 0, fall: 0, fallDir: 1 } };
  if (pose === 'stepA' || pose === 'stepB') { p.vx = 3.5; a.anim.phase = pose === 'stepA' ? Math.PI / 2 : -Math.PI / 2; }
  if (pose === 'crouch') { p.h = 1.2; p.stance = 'crouch'; }
  if (pose === 'prone') { p.h = 0.58; p.stance = 'prone'; }
  if (pose === 'down') { p.h = 0.58; p.stance = 'prone'; a.downed = 1; }
  animate(a, 0, 0);
  const g = bakeSoldierGeo(b.root, o => o === b.gunMount, 2);
  g.computeBoundingSphere();
  return g;
}
function build(cap) {
  for (const t of ['A', 'B']) for (const k of POSES) {
    const old = C.mesh[t][k], geo = old ? old.geometry : poseGeo(t, k);
    if (old) { scene.remove(old); old.dispose(); }
    const m = new THREE.InstancedMesh(geo, soldierMat, cap);
    m.count = 0; m.frustumCulled = false; m.castShadow = false; m.receiveShadow = true; m.layers.enable(HOT);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(m); C.mesh[t][k] = m;
  }
  C.cap = cap; C.built = true;
}
// made before the shaders are warmed up, so the first far soldier doesn't stall a frame
export function initCrowd() { if (!C.built) build(160); }

function pick(a) {
  const p = a.p;
  if (a.downed > 0) return 'down';
  if (p.h < 0.9 || p.stance === 'prone') return 'prone';
  if (p.h < 1.5) return 'crouch';
  if (Math.hypot(p.vx || 0, p.vz || 0) > 0.6) return Math.sin(a.anim?.phase || 0) >= 0 ? 'stepA' : 'stepB';
  return 'stand';
}
// can this one be drawn as a far figure? (only soldiers on foot, alive and shown; riders, pilots, the falling
// and the dead keep their own body, which other code poses)
const able = a => !a.isPlayer && a.alive && a.anim && !a.anim.fall && !a.rag && !a.veh && !a.jet && !a.p.ob && !a.p.para && a.body?.root.visible && a.body.root.parent;
function setNear(a, near) {
  const h = a.body.hips;
  if (near) { if (a._farB === a.body && a._far) { h.visible = true; h.matrixWorldAutoUpdate = true; } a._far = false; a._farB = a.body; return; }
  a._far = true; a._farB = a.body; h.visible = false; h.matrixWorldAutoUpdate = false; // hidden parts don't need their matrices worked out either
}
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(1, 1, 1), _p = new THREE.Vector3(), _y = new THREE.Vector3(0, 1, 0);
const _c = new THREE.Vector3();
export function updateCrowd(camera, list) {
  if (!C.built) build(160);
  let n = 0; for (const a of list) if (!a.isPlayer) n++;
  if (n > C.cap) build(Math.ceil(n * 1.25));
  camera.updateMatrixWorld(); _c.setFromMatrixPosition(camera.matrixWorld);
  const f = camera.isPerspectiveCamera ? Math.tan(camera.fov * Math.PI / 360) / T36 / (camera.zoom || 1) : 1;
  const M = C.mesh; for (const t of ['A', 'B']) for (const k of POSES) M[t][k].count = 0;
  let far = 0, near = 0;
  for (const a of list) {
    if (a.isPlayer || !a.body) continue;
    if (a._farB && a._farB !== a.body) { a._far = false; a._farB = a.body; } // a new body (changed sides): starts shown
    if (!able(a)) { if (a._far) setNear(a, true); continue; }
    const p = a.p, d = Math.hypot(p.x - _c.x, p.y + 1 - _c.y, p.z - _c.z) * f;
    const isFar = a._far ? d > FAR - HYST : d > FAR + HYST;
    if (!isFar) { if (a._far) setNear(a, true); near++; continue; }
    if (!a._far) setNear(a, false);
    const m = M[a.team === 'B' ? 'B' : 'A'][pick(a)];
    _q.setFromAxisAngle(_y, p.yaw); _p.set(p.x, p.y, p.z);
    m.setMatrixAt(m.count++, _m.compose(_p, _q, _s)); far++;
  }
  let calls = 0;
  for (const t of ['A', 'B']) for (const k of POSES) { const m = M[t][k]; m.visible = m.count > 0; if (m.count) { m.instanceMatrix.needsUpdate = true; calls++; } }
  crowdStats.far = far; crowdStats.near = near; crowdStats.calls = calls;
}
