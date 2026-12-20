// World effects: dust and spark puffs, bullet holes, blood, explosions, smoke clouds.
import * as THREE from 'three';
import { scene } from './world.js';
import { heightAt } from './terrain.js';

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
for (let i = 0; i < 260; i++) {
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
export function bloodDrop(x, z, size = 0.18, y) {
  const h = y ?? heightAt(x, z);
  decal(bloodMat, x + (Math.random() - .5) * 0.2, h, z + (Math.random() - .5) * 0.2, 0, 1, 0, size * (0.6 + Math.random() * 0.8), 70);
}
export function bloodHit(x, y, z, dx, dy, dz, big = 1) {
  for (let k = 0; k < 3; k++) puff(x, y, z, 0x7a0c08, 0.15 * big + Math.random() * 0.12, 0.45, dx * 2 + (Math.random() - .5), dy * 2 + Math.random(), dz * 2 + (Math.random() - .5), false, 1.2, 4);
  puff(x, y, z, 0x5a0806, 0.35 * big, 0.7, 0, 0.1, 0, false, 1.4);
  // spatter on the ground behind
  const gx = x + dx * (1 + Math.random() * 1.5), gz = z + dz * (1 + Math.random() * 1.5);
  bloodDrop(gx, gz, 0.35 * big);
}

// ---- explosions
export const flashes = [];
const boomLight = new THREE.PointLight(0xffa050, 0, 40, 2); scene.add(boomLight);
export function explosionFx(x, y, z) {
  for (let k = 0; k < 10; k++) puff(x, y + 0.3, z, 0xffa040, 0.8 + Math.random() * 1.2, 0.35, (Math.random() - .5) * 8, Math.random() * 6, (Math.random() - .5) * 8, true, 2.4);
  for (let k = 0; k < 12; k++) puff(x, y + 0.5, z, k % 2 ? 0x4a4038 : 0x6a5e50, 1.4 + Math.random() * 1.5, 2.5 + Math.random() * 2, (Math.random() - .5) * 4, 1 + Math.random() * 3, (Math.random() - .5) * 4, false, 2.5);
  for (let k = 0; k < 16; k++) puff(x, y + 0.3, z, 0x3a3026, 0.15, 1.2, (Math.random() - .5) * 18, 4 + Math.random() * 10, (Math.random() - .5) * 18, false, 0.6, 14);
  boomLight.position.set(x, y + 1.5, z); boomLight.intensity = 400;
  decal(holeMat, x, heightAt(x, z), z, 0, 1, 0, 2.6, 160);
}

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
  boomLight.intensity *= Math.pow(0.0005, dt * 2);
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
