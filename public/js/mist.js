// mist lying in the valleys: soft banks of low cloud sitting in the low ground some way off, as in the early morning or late
// afternoon in the mountains. Only drawn at a distance (from about 1 km out), so you never fly into a flat card; they fade
// in and out as you move, and the haze softens them further off. Placed fresh round the camera every few seconds.
import * as THREE from 'three';
import { scene } from './world.js';
import { heightAt, PLAY } from './terrain.js';
import { TEX } from './fx.js';

const N = 70, banks = [];
const mat = () => new THREE.SpriteMaterial({ map: TEX.billow, color: 0xf4ece0, transparent: true, depthWrite: false, opacity: 0, fog: true });
for (let i = 0; i < N; i++) { const s = new THREE.Sprite(mat()); s.visible = false; s.renderOrder = 2; s.userData = { a: 0, want: 0 }; scene.add(s); banks.push(s); }
let t = 0, on = true, cx = 1e9, cz = 1e9;
const hash = (x, z) => { const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453; return s - Math.floor(s); };
export function setMist(v) { on = v; if (!v) for (const s of banks) { s.visible = false; s.userData.a = 0; } }
// valley floors on a coarse grid round (x, z): ground well below the ground round it
function place(x, z) {
  const G = 420, R = 14, spots = [];
  const gx = Math.round(x / G), gz = Math.round(z / G);
  for (let i = -R; i <= R; i++) for (let j = -R; j <= R; j++) {
    const X = (gx + i) * G + (hash(gx + i, gz + j) - 0.5) * G * 0.8, Z = (gz + j) * G + (hash(gz + j, gx + i + 7) - 0.5) * G * 0.8;
    const d = Math.hypot(X - x, Z - z); if (d < 1100 || d > 6500) continue;
    if (Math.abs(X) > PLAY + 3000 || Math.abs(Z) > PLAY + 3000) continue;
    const h = heightAt(X, Z), m = (heightAt(X + 350, Z) + heightAt(X - 350, Z) + heightAt(X, Z + 350) + heightAt(X, Z - 350)) / 4;
    const deep = m - h; if (deep < 40) continue;
    spots.push({ X, Z, h, deep, k: hash(X * 0.01, Z * 0.01) });
  }
  spots.sort((a, b) => b.deep - a.deep);
  return spots.slice(0, N);
}
export function updateMist(x, y, z, dt) {
  if (!on) return;
  if ((t -= dt) <= 0 || Math.hypot(x - cx, z - cz) > 600) {
    t = 3; cx = x; cz = z; const sp = place(x, z);
    for (let i = 0; i < N; i++) {
      const s = banks[i], p = sp[i];
      if (!p) { s.userData.want = 0; continue; }
      const moved = Math.hypot(s.position.x - p.X, s.position.z - p.Z) > 50;
      if (moved && s.userData.a > 0.02) { s.userData.want = 0; s.userData.next = p; continue; } // fade out before moving
      const sz = 260 + p.deep * 3 + p.k * 200;
      s.position.set(p.X, p.h + Math.min(60, p.deep * 0.35) + sz * 0.08, p.Z); s.scale.set(sz * 1.9, sz * 0.55, 1);
      s.material.rotation = (p.k - 0.5) * 0.3; s.userData.want = 0.22 + p.k * 0.16; s.userData.next = null;
    }
  }
  for (const s of banks) {
    const u = s.userData, n = u.next;
    if (n && u.a <= 0.02) { const sz = 260 + n.deep * 3 + n.k * 200; s.position.set(n.X, n.h + Math.min(60, n.deep * 0.35) + sz * 0.08, n.Z); s.scale.set(sz * 1.9, sz * 0.55, 1); u.want = 0.22 + n.k * 0.16; u.next = null; }
    const d = Math.hypot(s.position.x - x, s.position.z - z), near = Math.min(1, Math.max(0, (d - 900) / 700)) * Math.min(1, Math.max(0, (6500 - d) / 800));
    u.a += (u.want - u.a) * Math.min(1, dt * 0.6);
    s.material.opacity = u.a * near; s.visible = s.material.opacity > 0.01;
  }
}
