// Merges many small meshes into one, colours baked into the vertices, so a soldier or a gun costs a few
// draw calls instead of dozens. Only for things that never change shape (body segments, third-person guns).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const bodyMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, flatShading: true });
export const gunMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.35, flatShading: true });

function colourGeo(geo, mat, matrix) {
  let g = geo.index ? geo.toNonIndexed() : geo.clone();
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
  g.applyMatrix4(matrix);
  const c = mat.color ? mat.color.clone() : new THREE.Color(1, 1, 1);
  if (mat.emissive && mat.emissiveIntensity) c.add(mat.emissive.clone().multiplyScalar(mat.emissiveIntensity));
  const n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}
const usable = o => o.isMesh && !Array.isArray(o.material) && !o.material.transparent && o.geometry?.attributes?.position;

// merge the meshes sitting directly under `node` (child groups keep moving on their own)
export function bakeChildren(node, mat = bodyMat, keep = () => false) {
  const meshes = node.children.filter(o => usable(o) && !keep(o));
  if (meshes.length < 2) return null;
  const geos = meshes.map(m => { m.updateMatrix(); return colourGeo(m.geometry, m.material, m.matrix); });
  for (const m of meshes) { node.remove(m); m.geometry.dispose(); }
  const out = new THREE.Mesh(mergeGeometries(geos), mat); out.castShadow = true; out.receiveShadow = true;
  node.add(out); return out;
}
// merge a whole model (a third-person gun) into one mesh in the root's own space
export function bakeTree(root, mat = gunMat) {
  root.updateMatrixWorld(true);
  const inv = root.matrixWorld.clone().invert(), geos = [];
  root.traverseVisible(o => { if (usable(o)) geos.push(colourGeo(o.geometry, o.material, inv.clone().multiply(o.matrixWorld))); });
  const g = new THREE.Group();
  if (geos.length) { const m = new THREE.Mesh(mergeGeometries(geos), mat); m.castShadow = true; g.add(m); }
  return g;
}
// a gun up close: its metal parts and the rest baked separately (so the metal can shine), shared between every soldier
// carrying the same gun (the geometry is kept when one of them drops it)
export const gunMetalMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.75, flatShading: true });
export function bakeGunParts(root) {
  root.updateMatrixWorld(true);
  const inv = root.matrixWorld.clone().invert(), metal = [], rest = [];
  root.traverseVisible(o => { if (usable(o)) (o.material.metalness >= 0.5 ? metal : rest).push(colourGeo(o.geometry, o.material, inv.clone().multiply(o.matrixWorld))); });
  const out = [];
  for (const [list, mat] of [[rest, gunMat], [metal, gunMetalMat]]) if (list.length) { const g = mergeGeometries(list); g.userData.keep = true; g.computeBoundingSphere(); out.push([g, mat]); }
  return out;
}
// one geometry in world space from everything visible under root (a body left on the ground). Vertex colours are kept;
// plain-coloured meshes get their colour baked in.
export function bakeWorldGeo(root, skip = () => false) {
  root.updateMatrixWorld(true);
  const geos = [];
  const walk = o => {
    if (!o.visible || skip(o)) return;
    if (usable(o)) {
      let g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
      for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'color') g.deleteAttribute(k);
      if (!g.attributes.color || !o.material.vertexColors) {
        const c = o.material.color ? o.material.color.clone() : new THREE.Color(1, 1, 1), n = g.attributes.position.count, a = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
        g.setAttribute('color', new THREE.BufferAttribute(a, 3));
      }
      if (!g.attributes.normal) g.computeVertexNormals();
      g.applyMatrix4(o.matrixWorld); geos.push(g);
    }
    for (const c of o.children) walk(c);
  };
  walk(root);
  return geos.length ? mergeGeometries(geos) : null;
}
export { mergeGeometries };

// free the graphics memory of a model that's leaving the world for good (geometry only: materials are shared)
export function disposeTree(root) { root?.traverse?.(o => { if (o.geometry && !o.geometry.userData?.keep) o.geometry.dispose(); }); }
