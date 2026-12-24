// The realistic trees and bushes (vegreal.js) placed and drawn across a map, used on Calder Basin.
// Three levels of detail: every leaf within about 40 m, the lighter model out to about 170 m, and painted cards
// (three crossed pictures of the tree) out to the fog. Built a 160 m cell at a time as you come near, freed as you leave.
import * as THREE from 'three';
import { makeRealVeg } from './vegreal.js';

let M = null;
function cardTex(kind) {
  const W = 256, cv = document.createElement('canvas'); cv.width = cv.height = W; const g = cv.getContext('2d');
  let s = kind === 'oak' ? 7 : 13; const r = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  g.fillStyle = kind === 'oak' ? '#4a3a2c' : '#4e3a2a';
  if (kind === 'oak') { g.fillRect(121, 140, 14, 116); g.save(); g.lineWidth = 5; g.strokeStyle = '#4a3a2c'; for (const a of [-0.7, 0.6, -0.3, 0.9]) { g.beginPath(); g.moveTo(128, 170); g.lineTo(128 + Math.sin(a) * 60, 170 - Math.cos(a) * 60); g.stroke(); } g.restore(); }
  else g.fillRect(124, 60, 8, 196);
  const greens = kind === 'oak' ? ['#3d5524', '#4a6a2a', '#5a7d2c', '#6b8a34', '#7f9a3c'] : ['#2e4424', '#38522a', '#435e30', '#4f6a34'];
  for (let k = 0; k < (kind === 'oak' ? 1400 : 1600); k++) {
    let x, y, ok = false;
    for (let t = 0; t < 8 && !ok; t++) {
      x = r() * W; y = r() * W;
      if (kind === 'oak') { const dx = (x - 128) / 112, dy = (y - 104) / 92; ok = dx * dx + dy * dy < 0.85 + (r() - 0.5) * 0.35 && y < 196; }
      else { const top = 12, bot = 214, w = (y - top) / (bot - top) * 92 + 4; ok = y > top && y < bot && Math.abs(x - 128) < w * (0.75 + 0.25 * Math.sin(y * 0.18)); }
    }
    if (!ok) continue;
    const light = (kind === 'oak' ? (1 - y / W) * 0.6 + (1 - x / W) * 0.4 : 1 - y / W) + (r() - 0.5) * 0.5;
    g.fillStyle = greens[Math.max(0, Math.min(greens.length - 1, Math.floor(light * greens.length)))];
    g.beginPath(); g.ellipse(x, y, kind === 'oak' ? 3 + r() * 6 : 2 + r() * 7, kind === 'oak' ? 2 + r() * 4 : 1.5 + r() * 2, r() * 3.14, 0, 6.29); g.fill();
  }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
// three crossed pictures of the tree standing up; with a baked atlas (side view on the left half, the view from above
// on the right) also one lying flat across the crown, so the trees still look like trees from an aircraft
function cardGeo(w, h, atlas = false) {
  const parts = [], uvs = [], u1 = atlas ? 0.5 : 1;
  for (let k = 0; k < 3; k++) {
    const a = k / 3 * Math.PI, c = Math.cos(a) * w / 2, s = Math.sin(a) * w / 2;
    parts.push([[-c, 0, -s], [c, 0, s], [c, h, s], [-c, h, -s]]); uvs.push([0, 0, u1, 0, u1, 1, 0, 1]);
  }
  if (atlas) { const y = h * 0.42, q = w / 2; parts.push([[-q, y, q], [q, y, q], [q, y, -q], [-q, y, -q]]); uvs.push([0.5, 0.5, 1, 0.5, 1, 1, 0.5, 1]); }
  const p = [], n = [], uv = [], col = [], idx = [];
  parts.forEach((q, qi) => { const o = p.length / 3; q.forEach(v => p.push(...v)); for (let k = 0; k < 4; k++) { n.push(0, 1, 0); col.push(1, 1, 1); } uv.push(...uvs[qi]); idx.push(o, o + 1, o + 2, o, o + 2, o + 3); });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx); g.computeBoundingSphere(); g.userData.keep = true; return g;
}
// Baked cards: once the renderer exists, each tree's own model is photographed from the side into a picture, and the
// distant cards (and the far woods) use that picture, so a tree looks the same near and far and nothing switches look
// as you travel. The picture is taken under flat white light (its own colours), and the cards are lit by the sun like
// everything else. Its smaller copies keep the same share of solid leaves, so far-off trees don't thin out to nothing.
export const BAKED = { on: false, size: {} };
let RND = null; export function setVegRenderer(r) { RND = r; } // the game hands over its renderer; the cards are baked when a map first needs them
export function bakeTreeCards(renderer) {
  if (BAKED.on || !renderer) return; models();
  const W = 512, Hh = 512, sc = new THREE.Scene(), amb = new THREE.AmbientLight(0xffffff, Math.PI); sc.add(amb);
  const rt = new THREE.WebGLRenderTarget(W, Hh, { depthBuffer: true }); rt.texture.colorSpace = THREE.SRGBColorSpace;
  const prevRT = renderer.getRenderTarget(), prevCol = new THREE.Color(), prevA = renderer.getClearAlpha(); renderer.getClearColor(prevCol);
  for (const sp of ['oak', 'pine', 'spruce']) {
    const g = new THREE.Group(); for (const [geo, mat] of M.full[sp][0]) g.add(new THREE.Mesh(geo, mat));
    const box = new THREE.Box3().setFromObject(g), r = Math.max(-box.min.x, box.max.x, -box.min.z, box.max.z) * 1.02, top = box.max.y * 1.01;
    // keep the picture's shape: the card is as wide as the tree, as tall as it is, the picture stretched to fit
    const cam = new THREE.OrthographicCamera(-r, r, top, 0, -r * 3, r * 3); cam.position.set(0, 0, r * 1.5); cam.lookAt(0, 0, 0); cam.updateMatrixWorld();
    const camT = new THREE.OrthographicCamera(-r, r, r, -r, 0.1, top * 3); camT.position.set(0, top * 2, 0); camT.up.set(0, 0, -1); camT.lookAt(0, 0, 0); camT.updateMatrixWorld();
    sc.add(g); renderer.setRenderTarget(rt); renderer.setClearColor(0x000000, 0); renderer.clear();
    rt.viewport.set(0, 0, 256, 512); renderer.setRenderTarget(rt); renderer.render(sc, cam); // the side, on the left half
    rt.viewport.set(256, 256, 256, 256); renderer.setRenderTarget(rt); renderer.render(sc, camT); // from above, top right
    rt.viewport.set(0, 0, W, Hh); sc.remove(g);
    const px = new Uint8Array(W * Hh * 4); renderer.readRenderTargetPixels(rt, 0, 0, W, Hh, px);
    const tex = cardFromPixels(px, W, Hh);
    const mat = new THREE.MeshStandardMaterial({ map: tex, alphaTest: 0.45, side: THREE.DoubleSide, vertexColors: true, roughness: 0.92, color: new THREE.Color(1.15, 1.15, 1.15) });
    M.card[sp] = [cardGeo(r * 2, top, true), mat]; BAKED.size[sp] = [r * 2, top]; BAKED[sp] = tex;
  }
  renderer.setRenderTarget(prevRT); renderer.setClearColor(prevCol, prevA); rt.dispose();
  BAKED.on = true;
}
// the picture with its edges' colour spread into the empty space (so the smaller copies don't fringe dark) and smaller
// copies made by hand, each keeping as many solid pixels (by share) as the full-size one
function cardFromPixels(px, W, Hh) {
  const CUT = 0.45 * 255;
  for (let k = 3; k < px.length; k += 4) px[k] = px[k] > 20 ? 255 : 0; // leaves that showed at all are solid on the card
  // spread the colour outwards a few times
  for (let pass = 0; pass < 8; pass++) { const src = px.slice();
    for (let y = 0; y < Hh; y++) for (let x = 0; x < W; x++) { const k = (y * W + x) * 4; if (src[k + 3] > 8) continue; let r = 0, g = 0, b = 0, n = 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= W || yy >= Hh) continue; const q = (yy * W + xx) * 4; if (src[q + 3] > 8 || (src[q] | src[q + 1] | src[q + 2])) { r += src[q]; g += src[q + 1]; b += src[q + 2]; n++; } }
      if (n) { px[k] = r / n; px[k + 1] = g / n; px[k + 2] = b / n; } } }
  const cover = (a, n) => { let c = 0; for (let k = 3; k < n * 4; k += 4) if (a[k] > CUT) c++; return c / n; };
  const target = cover(px, W * Hh), mips = [{ data: px, width: W, height: Hh }];
  let cur = px, w = W, h = Hh;
  while (w > 1 || h > 1) {
    const nw = Math.max(1, w >> 1), nh = Math.max(1, h >> 1), out = new Uint8Array(nw * nh * 4), sx = w / nw, sy = h / nh;
    for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) { let r = 0, g = 0, b = 0, a = 0, n = 0;
      for (let yy = 0; yy < sy; yy++) for (let xx = 0; xx < sx; xx++) { const q = ((y * sy + yy) * w + x * sx + xx) * 4; r += cur[q]; g += cur[q + 1]; b += cur[q + 2]; a += cur[q + 3]; n++; }
      const k = (y * nw + x) * 4; out[k] = r / n; out[k + 1] = g / n; out[k + 2] = b / n; out[k + 3] = a / n; }
    // scale the alpha so the same share of pixels stays solid
    let lo = 0.5, hi = 8; const tmp = new Uint8Array(out.length);
    for (let it = 0; it < 14; it++) { const m = (lo + hi) / 2; for (let k = 3; k < out.length; k += 4) tmp[k] = Math.min(255, out[k] * m); if (cover(tmp, nw * nh) < target) lo = m; else hi = m; }
    for (let k = 3; k < out.length; k += 4) out[k] = Math.min(255, out[k] * hi);
    mips.push({ data: out, width: nw, height: nh }); cur = out; w = nw; h = nh;
  }
  const t = new THREE.DataTexture(px, W, Hh, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.mipmaps = mips; t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; t.generateMipmaps = false;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 4; t.needsUpdate = true; return t;
}
// the models are made once and kept for every map built afterwards
function models() {
  if (M) return M;
  const V = makeRealVeg(THREE), tex = V.textures();
  const wood = b => new THREE.MeshStandardMaterial({ map: tex[b].map, normalMap: tex[b].normalMap, vertexColors: true, roughness: 0.95 });
  // leaves further off use a lower cut-off: as the leaf pictures shrink their edges fade, and at the usual cut-off
  // a tree a hundred metres away would lose all its leaves
  const leaf = (f, a) => new THREE.MeshStandardMaterial({ map: tex[f].map, alphaTest: a, side: THREE.DoubleSide, vertexColors: true, roughness: 0.85 });
  const MATS = { oakBark: wood('oakBark'), pineBark: wood('pineBark'), leaf: leaf('leaf', 0.3), bushLeaf: leaf('bushLeaf', 0.4), needle: leaf('needle', 0.22), scale: leaf('scale', 0.4) };
  const FAR = { leaf: leaf('leaf', 0.12), bushLeaf: leaf('bushLeaf', 0.2), needle: leaf('needle', 0.12), scale: leaf('scale', 0.2) };
  const mk = (fn, seed, light) => { const t = V[fn](seed, 'summer', { light }); t.wood.userData.keep = t.leaves.userData.keep = true; return [[t.wood, MATS[t.bark]], [t.leaves, (light ? FAR : MATS)[t.foliage]]]; };
  const card = k => [cardGeo(k === 'oak' ? 10 : 7.6, k === 'oak' ? 10.5 : 15.2), new THREE.MeshStandardMaterial({ map: cardTex(k), alphaTest: 0.5, side: THREE.DoubleSide, vertexColors: true, roughness: 0.95 })];
  M = {
    full: { oak: [mk('oak', 1, false), mk('oak', 2, false)], pine: [mk('pine', 1, false), mk('pine', 2, false)], spruce: [mk('spruce', 1, false), mk('spruce', 2, false)] },
    light: { oak: [mk('oak', 1, true), mk('oak', 2, true)], pine: [mk('pine', 1, true), mk('pine', 2, true)], spruce: [mk('spruce', 1, true), mk('spruce', 2, true)], bush: [mk('bush', 1, true)], scrub: [mk('scrub', 1, true)] },
    card: { oak: card('oak'), pine: card('pine'), spruce: card('pine') },
  };
  return M;
}

const BIGC = 480, SUB = 160, o3 = new THREE.Object3D(), c3 = new THREE.Color(), ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
let WG = null, cells = [], fullSet = new Set(), full = null, lastFull = { x: 1e9, z: 1e9, t: 0 };
const spOf = t => t.kind === 'spruce' ? 'spruce' : (t.kind === 'pine' || (!t.kind && t.pine)) ? 'pine' : 'oak';
const varOf = t => ((t.x * 7.3 + t.z * 3.1) | 0) & 1;
function place(t, sp, o, c) {
  const s = t.s * (sp === 'pine' ? 0.72 : sp === 'spruce' ? 0.88 : sp === 'oak' ? 0.75 : 0.8);
  o.position.set(t.x, t.y - 0.2, t.z); o.rotation.set(0, t.rot, 0); o.scale.set(s, s * (0.92 + t.tint * 0.16), s); o.updateMatrix();
  c.setRGB(0.86 + t.tint * 0.24, 0.88 + t.tint * 0.2, 0.84 + t.tint * 0.16);
}
function inst(geo, mat, items, sp, shadow) {
  const m = new THREE.InstancedMesh(geo, mat, items.length);
  items.forEach((t, i) => { place(t, sp, o3, c3); m.setMatrixAt(i, o3.matrix); m.setColorAt(i, c3); });
  m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true;
  m.castShadow = !!shadow; m.receiveShadow = true; m.computeBoundingSphere(); m.matrixAutoUpdate = false; m.visible = false; WG.add(m); return m;
}
const freeAll = list => { for (const m of list) { WG.remove(m); m.dispose(); } };
function bucket(list, size) {
  const map = new Map();
  for (const t of list) { const i = Math.floor((t.x + 12000) / size), j = Math.floor((t.z + 12000) / size), k = i * 10000 + j; let b = map.get(k); if (!b) map.set(k, b = { x: (i + 0.5) * size - 12000, z: (j + 0.5) * size - 12000, items: [] }); b.items.push(t); }
  return [...map.values()];
}
function cardsFor(items) {
  const out = [];
  for (const sp of ['oak', 'pine', 'spruce']) { const l = items.filter(t => spOf(t) === sp); if (l.length) out.push(inst(M.card[sp][0], M.card[sp][1], l, sp, false)); }
  return out;
}
export function buildRealVeg(group, trees, bushes) {
  WG = group; models(); bakeTreeCards(RND); cells = []; fullSet = new Set(); lastFull = { x: 1e9, z: 1e9, t: 0 };
  const all = [...trees.filter(t => t.kind !== 'dead'), ...bushes.map(b => (b.bush = true, b))];
  for (const c of bucket(all, BIGC)) {
    const tr = c.items.filter(t => !t.bush);
    const cell = { x: c.x, z: c.z, cards: cardsFor(tr), subs: [] };
    for (const s of bucket(c.items, SUB)) cell.subs.push({ x: s.x, z: s.z, trees: s.items.filter(t => !t.bush), bushes: s.items.filter(t => t.bush), light: null, cards: null, bush: null });
    cells.push(cell);
  }
  // the close-up set: one batch per model, refilled as you move
  full = [];
  for (const sp of ['oak', 'pine', 'spruce']) M.full[sp].forEach((parts, v) => { for (const [g, mat] of parts) { const m = new THREE.InstancedMesh(g, mat, 400); m.count = 0; m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; m.matrixAutoUpdate = false; WG.add(m); full.push({ sp, v, m }); } });
}
// the lighter models for one cell; each tree remembers where it is so it can be hidden while it's drawn in full
function buildLight(s) {
  const out = [];
  for (const sp of ['oak', 'pine', 'spruce']) for (let v = 0; v < 2; v++) {
    const l = s.trees.filter(t => spOf(t) === sp && varOf(t) === v); if (!l.length) continue;
    for (const [g, mat] of M.light[sp][v]) { const m = inst(g, mat, l, sp, true); out.push(m); l.forEach((t, i) => { (t.li ||= []).push([m, i]); }); }
  }
  return out;
}
function freeLight(s) { for (const t of s.trees) t.li = null; freeAll(s.light); s.light = null; }
function buildBush(s) {
  const out = [];
  for (const sp of ['bush', 'scrub']) {
    const l = s.bushes.filter(b => (((b.x * 5.1 + b.z * 2.3) | 0) % 5 < 3) === (sp === 'bush')); if (!l.length) continue;
    for (const [g, mat] of M.light[sp][0]) out.push(inst(g, mat, l, sp, false));
  }
  return out;
}
// the campaign map streams its trees in: one cell a tile, added and freed with the tile
export function realVegInit(group) {
  if (WG === group && full) return;
  WG = group; models(); bakeTreeCards(RND); cells = []; fullSet = new Set(); lastFull = { x: 1e9, z: 1e9, t: 0 }; full = [];
  for (const sp of ['oak', 'pine', 'spruce']) M.full[sp].forEach((parts, v) => { for (const [g, mat] of parts) { const m = new THREE.InstancedMesh(g, mat, 400); m.count = 0; m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; m.matrixAutoUpdate = false; WG.add(m); full.push({ sp, v, m }); } });
}
export function addVegCell(x, z, trees, bushes) {
  const tr = trees.filter(t => t.kind !== 'dead');
  const cell = { x, z, cards: tr.length ? cardsFor(tr) : [], subs: [{ x, z, trees: tr, bushes, light: null, cards: null, bush: null }], live: true };
  cells.push(cell); return cell;
}
export function dropVegCell(cell) {
  if (!cell || !cell.live) return; cell.live = false;
  freeAll(cell.cards); for (const s of cell.subs) { if (s.light) freeLight(s); if (s.cards) freeAll(s.cards); if (s.bush) freeAll(s.bush); for (const t of s.trees) fullSet.delete(t); }
  const k = cells.indexOf(cell); if (k >= 0) { cells[k] = cells[cells.length - 1]; cells.pop(); }
}
export const vegStats = { n: 0, full: 0 };
export function updateRealVeg(px, pz, view = 1, now = 0) {
  if (!WG) return 0;
  const HI = 120 * view, FAR = 1700 * view, BUSH = 120 * view, FULL = 40;
  let n = 0, build = 3;
  for (const c of cells) {
    const d = Math.max(0, Math.hypot(c.x - px, c.z - pz) - BIGC * 0.71), near = d < HI;
    for (const m of c.cards) { m.visible = !near && d < FAR; n += m.visible ? 1 : 0; }
    for (const s of c.subs) {
      const ds = Math.max(0, Math.hypot(s.x - px, s.z - pz) - SUB * 0.71);
      if (near && ds < HI && !s.light && build > 0 && s.trees.length) { build--; s.light = buildLight(s); }
      if (s.light && ds > HI + 150) freeLight(s);
      const lightOn = near && ds < HI && !!s.light;
      if (s.light) for (const m of s.light) { m.visible = lightOn; m.castShadow = lightOn && ds < 50; n += lightOn ? 1 : 0; }
      // painted cards for the cells near you that aren't drawn as models yet
      const cardOn = near && !lightOn && ds < FAR;
      if (cardOn && !s.cards) s.cards = cardsFor(s.trees);
      if (s.cards && !near) { freeAll(s.cards); s.cards = null; }
      if (s.cards) for (const m of s.cards) { m.visible = cardOn; n += cardOn ? 1 : 0; }
      if (ds < BUSH && !s.bush && build > 0 && s.bushes.length) { build--; s.bush = buildBush(s); }
      if (s.bush && ds > BUSH + 100) { freeAll(s.bush); s.bush = null; }
      if (s.bush) for (const m of s.bush) { m.visible = ds < BUSH; n += m.visible ? 1 : 0; }
    }
  }
  // the trees right next to you, every leaf
  if (Math.hypot(px - lastFull.x, pz - lastFull.z) > 4 || now - lastFull.t > 1) {
    lastFull = { x: px, z: pz, t: now };
    const want = new Set();
    for (const c of cells) { if (Math.hypot(c.x - px, c.z - pz) > BIGC + FULL) continue;
      for (const s of c.subs) if (s.light && Math.hypot(s.x - px, s.z - pz) < SUB * 0.71 + FULL) for (const t of s.trees) if (Math.abs(t.x - px) < FULL && Math.abs(t.z - pz) < FULL && Math.hypot(t.x - px, t.z - pz) < FULL) want.add(t); }
    // put back the light model of trees that left, hide it for those that came
    for (const t of fullSet) if (!want.has(t) && t.li) for (const [m, i] of t.li) { place(t, spOf(t), o3, c3); m.setMatrixAt(i, o3.matrix); m.instanceMatrix.needsUpdate = true; }
    for (const t of want) if (t.li) for (const [m, i] of t.li) { m.setMatrixAt(i, ZERO); m.instanceMatrix.needsUpdate = true; }
    // only trees whose light model is hidden are drawn in full, so none is drawn twice or missed
    fullSet = new Set([...want].filter(t => t.li));
    for (const f of full) f.m.count = 0;
    for (const t of fullSet) { const sp = spOf(t), v = varOf(t); place(t, sp, o3, c3); for (const f of full) if (f.sp === sp && f.v === v && f.m.count < 400) { f.m.setMatrixAt(f.m.count, o3.matrix); f.m.setColorAt(f.m.count, c3); f.m.count++; } }
    for (const f of full) { f.m.instanceMatrix.needsUpdate = true; if (f.m.instanceColor) f.m.instanceColor.needsUpdate = true; }
  }
  vegStats.full = fullSet.size; vegStats.n = n + full.length;
  return vegStats.n;
}
export function disposeRealVeg() { cells = []; full = null; fullSet = new Set(); WG = null; }
export const _vegM = () => M; // (a self-check: the models and cards)
