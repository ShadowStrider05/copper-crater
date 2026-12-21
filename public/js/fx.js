// World effects: dust and spark puffs, bullet holes, blood, explosions, smoke clouds.
import * as THREE from 'three';
import { scene } from './world.js';
import { heightAt } from './terrain.js';
import { segment } from './collide.js';

function radial(stops, size = 64) {
  const c = document.createElement('canvas'); c.width = c.height = size; const x = c.getContext('2d');
  const g = x.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  stops.forEach(([o, col]) => g.addColorStop(o, col)); x.fillStyle = g; x.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
export const TEX = {
  soft: radial([[0, 'rgba(255,255,255,1)'], [0.4, 'rgba(255,255,255,.6)'], [1, 'rgba(255,255,255,0)']]),
  hole: radial([[0, 'rgba(8,6,5,1)'], [0.35, 'rgba(24,20,15,.9)'], [0.6, 'rgba(60,50,40,.35)'], [1, 'rgba(0,0,0,0)']], 32),
  blood: (() => {
    const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d');
    for (let i = 0; i < 9; i++) { const r = 6 + Math.random() * 12, a = Math.random() * 6.28, d = i ? 6 + Math.random() * 16 : 0;
      x.fillStyle = `rgba(${90 + Math.random() * 30},8,6,${0.75 + Math.random() * 0.25})`; x.beginPath(); x.arc(32 + Math.cos(a) * d, 32 + Math.sin(a) * d, r * (i ? 0.45 : 1), 0, 7); x.fill(); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })(),
};

// ---- puffs (sprites)
const puffs = [];
for (let i = 0; i < 420; i++) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX.soft, transparent: true, depthWrite: false }));
  s.visible = false; s.userData = { life: 0 }; scene.add(s); puffs.push(s);
}
let pi = 0;
export function puff(x, y, z, color, size, life, vx = 0, vy = 0.6, vz = 0, add = false, grow = 1.6, g = 0) {
  const s = puffs[pi = (pi + 1) % puffs.length];
  s.position.set(x, y, z); s.material.color.set(color); s.material.opacity = 1;
  s.material.blending = add ? THREE.AdditiveBlending : THREE.NormalBlending;
  s.material.rotation = Math.random() * 6.28;
  s.scale.setScalar(size); s.visible = true; Object.assign(s.userData, { life, max: life, size, vx, vy, vz, grow, g });
}
// ---- decals (holes, blood)
const decGeo = new THREE.PlaneGeometry(1, 1);
const holeMat = new THREE.MeshBasicMaterial({ map: TEX.hole, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
const bloodMat = new THREE.MeshLambertMaterial({ map: TEX.blood, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 });
const decals = []; let di = 0; const MAXD = 420;
function decal(mat, x, y, z, nx, ny, nz, size, life = 90) {
  let m = decals[di]; if (!m) { m = new THREE.Mesh(decGeo, mat); scene.add(m); decals[di] = m; }
  m.material = mat; m.visible = true; m.userData.life = life;
  di = (di + 1) % MAXD;
  m.position.set(x + nx * 0.012, y + ny * 0.012, z + nz * 0.012); m.lookAt(x + nx, y + ny, z + nz); m.rotateZ(Math.random() * 6.28);
  m.scale.setScalar(size); return m;
}
export function hole(x, y, z, nx, ny, nz) { decal(holeMat, x, y, z, nx, ny, nz, 0.07, 120); }
// blood stays where it lands until the match ends: all of it is one instanced mesh, so thousands of drops cost one draw
const GORE_MAX = 3000;
const gore = new THREE.InstancedMesh(decGeo, bloodMat, GORE_MAX); gore.count = 0; gore.frustumCulled = false; gore.renderOrder = 1; scene.add(gore);
let gi = 0, gn = 0; const _o = new THREE.Object3D(), pools = [];
function goreDecal(x, y, z, nx, ny, nz, size) {
  _o.position.set(x + nx * 0.014, y + ny * 0.014, z + nz * 0.014); _o.lookAt(x + nx, y + ny, z + nz); _o.rotateZ(Math.random() * 6.28); _o.scale.setScalar(size); _o.updateMatrix();
  const i = gi; gore.setMatrixAt(i, _o.matrix); gi = (gi + 1) % GORE_MAX; gn = Math.min(GORE_MAX, gn + 1);
  gore.count = gn; gore.instanceMatrix.needsUpdate = true; return i;
}
export function bloodDrop(x, z, size = 0.18, y) {
  const h = y ?? heightAt(x, z);
  goreDecal(x + (Math.random() - .5) * 0.2, h, z + (Math.random() - .5) * 0.2, 0, 1, 0, size * (0.6 + Math.random() * 0.8));
}
// a pool spreading out under a body over several seconds
export function bloodPool(x, z, size = 1.4, y) {
  const h = y ?? heightAt(x, z);
  const i = goreDecal(x, h, z, 0, 1, 0, 0.2);
  _o.position.set(x, h + 0.014, z); _o.lookAt(x, h + 1, z); _o.rotateZ(Math.random() * 6.28);
  pools.push({ i, q: _o.quaternion.clone(), p: _o.position.clone(), s: 0.2, to: size * (0.8 + Math.random() * 0.4), t: 0 });
}
export function clearGore() { gi = gn = 0; gore.count = 0; pools.length = 0; }
export function bloodHit(x, y, z, dx, dy, dz, big = 1) {
  // a spray out of the back of the wound, a red mist, and droplets that fall
  for (let k = 0; k < 7; k++) puff(x, y, z, k % 2 ? 0x7a0c08 : 0x8e1208, 0.08 * big + Math.random() * 0.12, 0.5 + Math.random() * 0.3, dx * (3 + Math.random() * 3) + (Math.random() - .5) * 1.5, dy * 2 + Math.random() * 1.5, dz * (3 + Math.random() * 3) + (Math.random() - .5) * 1.5, false, 0.8, 9);
  puff(x, y, z, 0x6a0806, 0.45 * big, 0.9, dx * 0.8, 0.1, dz * 0.8, false, 1.8);
  puff(x - dx * 0.1, y, z - dz * 0.1, 0x7a0c08, 0.2 * big, 0.35, -dx * 1.5, 0.5, -dz * 1.5, false, 1.2, 4); // entry side
  // splatter on a wall just behind them
  const h = segment(x, y, z, x + dx * 2.5, y + dy * 2.5, z + dz * 2.5);
  if (h && h.obj) goreDecal(h.x, h.y, h.z, h.nx, h.ny, h.nz, 0.35 * big + Math.random() * 0.35);
  // spatter on the ground behind
  const gx = x + dx * (1 + Math.random() * 1.5), gz = z + dz * (1 + Math.random() * 1.5);
  bloodDrop(gx, gz, 0.35 * big);
}

// ---- explosions
export const flashes = [];
const boomLight = new THREE.PointLight(0xffa050, 0, 40, 2); scene.add(boomLight);
// big = 1 for a hand grenade, ~1.25 for a 40 mm grenade, ~2.4 for a rocket, ~3 for a vehicle going up
export const fxHooks = { blast: null }; // (x, y, z, big) => camera shake etc.
const fires = [], rings = [];
const ringMat = new THREE.MeshBasicMaterial({ color: 0xfff0d0, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
const ringGeo = new THREE.RingGeometry(0.85, 1, 40).rotateX(-Math.PI / 2);
const rnd = (a = 1) => (Math.random() - .5) * 2 * a;
export function explosionFx(x, y, z, big = 1, style = '') {
  const b = big, n = k => Math.round(k * Math.min(2.6, b));
  if (style === 'frag') {
    // a hand grenade: a sharp white flash, a short dirty pop, grey-black smoke and dirt; almost no flame
    puff(x, y + 0.4, z, 0xfff4e0, 2.2, 0.07, 0, 0, 0, true, 0.6);
    for (let k = 0; k < 3; k++) puff(x + rnd(0.3), y + 0.3, z + rnd(0.3), 0xffb060, 0.6 + Math.random() * 0.4, 0.1, rnd(3), Math.random() * 3, rnd(3), true, 1.8);
    for (let k = 0; k < 14; k++) puff(x + rnd(0.6), y + 0.3 + Math.random() * 0.6, z + rnd(0.6), k % 2 ? 0x45423e : 0x2c2a27, 1.1 + Math.random() * 1.2, 2.2 + Math.random() * 2.2, rnd(2.2), 0.8 + Math.random() * 2.2, rnd(2.2), false, 2.6);
    for (let k = 0; k < 10; k++) { const a = Math.random() * 6.28, s = 6 + Math.random() * 8; puff(x, y + 0.2, z, 0x8a7a62, 0.6, 0.8 + Math.random() * 0.5, Math.cos(a) * s, 0.4 + Math.random(), Math.sin(a) * s, false, 2.6); }
    for (let k = 0; k < 18; k++) puff(x, y + 0.3, z, 0x3a3026, 0.1 + Math.random() * 0.08, 1 + Math.random() * 0.5, rnd(10), 3 + Math.random() * 9, rnd(10), false, 0.5, 14);
    for (let k = 0; k < 16; k++) puff(x, y + 0.4, z, 0xffe0a0, 0.04 + Math.random() * 0.04, 0.25 + Math.random() * 0.25, rnd(22), 2 + Math.random() * 10, rnd(22), true, 0.1, 6);
    boomLight.position.set(x, y + 1.2, z); boomLight.intensity = 500; boomLight.distance = 30;
    decal(holeMat, x, heightAt(x, z), z, 0, 1, 0, 2.2, 160);
    fxHooks.blast?.(x, y, z, 1);
    return;
  }
  // the fireball: a bright core and rolling orange-red flame
  for (let k = 0; k < n(10); k++) puff(x + rnd(0.4 * b), y + 0.3 + Math.random() * 0.6 * b, z + rnd(0.4 * b), k % 3 ? 0xffa040 : 0xffe0a0, (0.8 + Math.random() * 1.2) * b, 0.3 + 0.18 * b, rnd(4 * b), Math.random() * 4 * b, rnd(4 * b), true, 2.4);
  if (b > 1.2) for (let k = 0; k < n(8); k++) { const a = Math.random() * 6.28, s = 6 + Math.random() * 8; puff(x, y + 0.6, z, k % 2 ? 0xff7a2a : 0xffb050, 0.9 * b, 0.5 + Math.random() * 0.35, Math.cos(a) * s, 2 + Math.random() * 5, Math.sin(a) * s, true, 2.2); }
  // black and brown smoke: a column that keeps rising for big blasts
  for (let k = 0; k < n(12); k++) puff(x + rnd(0.6 * b), y + 0.5 + Math.random() * b, z + rnd(0.6 * b), k % 2 ? 0x3a332c : 0x5a5046, (1.4 + Math.random() * 1.5) * b, 2.5 + Math.random() * 2 * b, rnd(2 * b), 1 + Math.random() * 3 * b, rnd(2 * b), false, 2.5);
  // dust thrown out along the ground by the shock wave
  for (let k = 0; k < n(10); k++) { const a = Math.random() * 6.28, s = 8 + Math.random() * 10 * b; puff(x, y + 0.2, z, 0x8a7a62, 0.8 * b, 0.9 + Math.random() * 0.6, Math.cos(a) * s, 0.4 + Math.random(), Math.sin(a) * s, false, 3); }
  // dirt and debris arcing out, and bright sparks
  for (let k = 0; k < n(16); k++) puff(x, y + 0.3, z, 0x3a3026, 0.12 + Math.random() * 0.1 * b, 1.2 + Math.random() * 0.5, rnd(9 * b), 4 + Math.random() * 10 * Math.sqrt(b), rnd(9 * b), false, 0.6, 14);
  for (let k = 0; k < n(12); k++) puff(x, y + 0.4, z, 0xffd070, 0.06 + Math.random() * 0.05, 0.7 + Math.random() * 0.6, rnd(12 * b), 3 + Math.random() * 9, rnd(12 * b), true, 0.2, 12);
  // shock ring
  if (b > 1.1) { let r = rings.find(q => !q.m.visible); if (!r) { r = { m: new THREE.Mesh(ringGeo, ringMat.clone()) }; scene.add(r.m); rings.push(r); } r.m.position.set(x, heightAt(x, z) + 0.15, z); r.m.visible = true; r.t = 0; r.b = b; }
  // things keep burning for a while after a big one
  if (b > 1.2) fires.push({ x, y: Math.max(y, heightAt(x, z)), z, t: 0, life: 3 + 2.5 * b, b, acc: 0 });
  boomLight.position.set(x, y + 1.5, z); boomLight.intensity = 400 * b * b; boomLight.distance = 40 * b;
  decal(holeMat, x, heightAt(x, z), z, 0, 1, 0, 2.6 * Math.sqrt(b) * (b > 1.5 ? 1.4 : 1), 160);
  fxHooks.blast?.(x, y, z, b);
}
// a fire that keeps going on its own (a burning wreck); returns a handle with .stop()
export function burn(x, y, z, b = 1.5, life = 30) { const f = { x, y, z, t: 0, life, b, acc: 0, steady: true }; fires.push(f); return f; }

// ---- smoke clouds (block AI sight)
export const smokes = [];
export function smokeCloud(x, y, z) {
  const c = { x, y: y + 1.5, z, r: 0.5, t: 0, life: 28, sprites: [] };
  for (let k = 0; k < 18; k++) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX.soft, color: 0xd8d6d0, transparent: true, depthWrite: false, opacity: 0 }));
    s.userData = { a: Math.random() * 6.28, d: Math.random(), h: Math.random() * 2.5, sz: 3 + Math.random() * 3 };
    scene.add(s); c.sprites.push(s);
  }
  smokes.push(c);
}
export function inSmoke(ax, ay, az, bx, by, bz) {
  for (const s of smokes) {
    if (s.r < 1.5) continue;
    const dx = bx - ax, dy = by - ay, dz = bz - az, L = dx * dx + dy * dy + dz * dz || 1;
    let t = ((s.x - ax) * dx + (s.y - ay) * dy + (s.z - az) * dz) / L; t = Math.max(0, Math.min(1, t));
    const px = ax + dx * t - s.x, py = ay + dy * t - s.y, pz = az + dz * t - s.z;
    if (px * px + py * py * 2 + pz * pz < s.r * s.r * 0.8) return true;
  }
  return false;
}

export function updateFx(dt) {
  for (const s of puffs) {
    if (!s.visible) continue; const u = s.userData;
    u.life -= dt; if (u.life <= 0) { s.visible = false; continue; }
    const k = 1 - u.life / u.max;
    u.vy -= u.g * dt;
    s.position.x += u.vx * dt; s.position.y += u.vy * dt; s.position.z += u.vz * dt;
    u.vx *= 0.96; u.vz *= 0.96;
    s.scale.setScalar(u.size * (1 + k * u.grow)); s.material.opacity = (1 - k) * (1 - k) * 0.9;
  }
  for (const m of decals) if (m && m.visible && (m.userData.life -= dt) <= 0) m.visible = false;
  for (let k = pools.length - 1; k >= 0; k--) {
    const q = pools[k]; q.t += dt; q.s += (q.to - q.s) * Math.min(1, dt * 0.25);
    _o.position.copy(q.p); _o.quaternion.copy(q.q); _o.scale.setScalar(q.s); _o.updateMatrix(); gore.setMatrixAt(q.i, _o.matrix); gore.instanceMatrix.needsUpdate = true;
    if (q.t > 14) pools.splice(k, 1);
  }
  boomLight.intensity *= Math.pow(0.0005, dt * 2);
  for (const r of rings) if (r.m.visible) { r.t += dt; const k = r.t / 0.35; if (k >= 1) { r.m.visible = false; continue; } r.m.scale.setScalar(1 + k * 9 * r.b); r.m.material.opacity = 0.55 * (1 - k); }
  for (let i = fires.length - 1; i >= 0; i--) {
    const f = fires[i]; f.t += dt;
    if (f.t > f.life) { fires.splice(i, 1); continue; }
    const fade = f.steady ? Math.min(1, (f.life - f.t) / 5) : 1 - f.t / f.life;
    f.acc += dt * (f.steady ? 14 : 22) * fade;
    while (f.acc > 1) {
      f.acc--;
      if (Math.random() < 0.6) puff(f.x + rnd(0.8 * f.b), f.y + 0.2 + Math.random() * 0.4, f.z + rnd(0.8 * f.b), Math.random() < 0.5 ? 0xff8a30 : 0xffc060, (0.35 + Math.random() * 0.45) * f.b * fade + 0.15, 0.45 + Math.random() * 0.3, rnd(0.4), 2 + Math.random() * 2, rnd(0.4), true, 1.4);
      else puff(f.x + rnd(0.5 * f.b), f.y + 1 + Math.random(), f.z + rnd(0.5 * f.b), Math.random() < 0.5 ? 0x26221e : 0x3a342c, (0.9 + Math.random()) * f.b, 3 + Math.random() * 3, rnd(0.6) + 0.5, 2 + Math.random() * 1.5, rnd(0.6), false, 3);
    }
  }
  for (let i = smokes.length - 1; i >= 0; i--) {
    const c = smokes[i]; c.t += dt;
    c.r = Math.min(7, 0.5 + c.t * 2.2) * (c.t > c.life - 5 ? Math.max(0.2, (c.life - c.t) / 5) : 1);
    const op = Math.min(1, c.t / 1.5) * (c.t > c.life - 5 ? Math.max(0, (c.life - c.t) / 5) : 1);
    for (const s of c.sprites) {
      const u = s.userData; u.a += dt * 0.05;
      s.position.set(c.x + Math.cos(u.a) * c.r * 0.7 * u.d, c.y - 1.2 + u.h * Math.min(1, c.r / 4), c.z + Math.sin(u.a) * c.r * 0.7 * u.d);
      s.scale.setScalar(u.sz * Math.min(1.4, c.r / 3.5 + 0.3)); s.material.opacity = op * 0.85;
    }
    if (c.t > c.life) { for (const s of c.sprites) { scene.remove(s); s.material.dispose(); } smokes.splice(i, 1); }
  }
}
