// 3D markers for Frontline: flag poles with a ring of stakes at each point, and rally-point radios.
import * as THREE from 'three';
import { scene } from './world.js';
import { heightAt } from './terrain.js';

const poleMat = new THREE.MeshStandardMaterial({ color: 0x5a5a56, roughness: 0.6, metalness: 0.4 });
const stakeMat = new THREE.MeshStandardMaterial({ color: 0xd8d0b8, roughness: 0.8 });
const COLORS = { locked: 0x8a8a80, active: 0xe0802e, captured: 0x4f8fd0, defended: 0xd0563e };
export const pointViz = [];
export function buildPoints(points, radius) {
  clearPoints();
  points.forEach((q, i) => {
    const g = new THREE.Group(), y = heightAt(q.x, q.z);
    g.position.set(q.x, y, q.z);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 7, 8), poleMat); pole.position.y = 3.5; pole.castShadow = true; g.add(pole);
    const fm = new THREE.MeshStandardMaterial({ color: COLORS.locked, roughness: 0.8, side: THREE.DoubleSide, emissive: COLORS.locked, emissiveIntensity: 0.15 });
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 1.0, 6, 2), fm); flag.position.set(0.82, 6.4, 0); g.add(flag);
    const stakes = new THREE.Group();
    for (let k = 0; k < 24; k++) {
      const a = k / 24 * Math.PI * 2, sx = Math.cos(a) * radius, sz = Math.sin(a) * radius;
      const s = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.9, 5), stakeMat);
      s.position.set(sx, heightAt(q.x + sx, q.z + sz) - y + 0.45, sz); stakes.add(s);
    }
    g.add(stakes);
    scene.add(g);
    pointViz.push({ g, flag, fm, stakes, i });
  });
}
export function clearPoints() { for (const v of pointViz) scene.remove(v.g); pointViz.length = 0; }
export function setPointState(i, state, k = 0, time = 0) {
  const v = pointViz[i]; if (!v) return;
  const c = COLORS[state] ?? COLORS.locked;
  v.fm.color.setHex(c); v.fm.emissive.setHex(c);
  v.flag.position.y = 6.4 - (state === 'active' ? (1 - k) * 0 : 0);
  v.stakes.visible = state === 'active';
  // wave the flag
  const p = v.flag.geometry.attributes.position;
  for (let j = 0; j < p.count; j++) { const x = p.getX(j) + 0.8; p.setZ(j, Math.sin(time * 3 + x * 3) * 0.08 * x); }
  p.needsUpdate = true;
}

const rallyMat = new THREE.MeshStandardMaterial({ color: 0x4d5236, roughness: 0.85 });
const beacon = new THREE.MeshBasicMaterial({ color: 0x6aa8e8 });
export function makeRallyMesh(x, z) {
  const g = new THREE.Group(), y = heightAt(x, z); g.position.set(x, y, z);
  const crate = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.45, 0.5), rallyMat); crate.position.y = 0.22; crate.castShadow = true; g.add(crate);
  const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 1.6, 4), poleMat); ant.position.set(0.25, 1.2, 0.15); g.add(ant);
  const l = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), beacon); l.position.set(0.25, 2.0, 0.15); g.add(l);
  const tarp = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.06, 1.0), rallyMat); tarp.position.set(-0.5, 0.03, 0); g.add(tarp);
  scene.add(g); return g;
}
export function removeMesh(m) { if (m) scene.remove(m); }
