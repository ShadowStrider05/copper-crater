// Pictures of guns for the menus: each gun is rendered side on, muzzle to the right, on a clear background, the way a
// loadout screen shows the guns at a glance. Pictures are kept by gun and attachments, so each is drawn only once.
import * as THREE from 'three';
import { makeGun } from './gunmodel.js';
import { build, WEAPONS } from './data.js';

const cache = new Map();
let scene = null, cam = null, rt = null, holder = null;
function setup() {
  scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xf4efe6, 0x3a3630, 1.5));
  const key = new THREE.DirectionalLight(0xfff4e4, 2.6); key.position.set(3, 4, 2); scene.add(key);
  const rim = new THREE.DirectionalLight(0xc8dcff, 1.4); rim.position.set(-3, 2, -3); scene.add(rim);
  const fill = new THREE.DirectionalLight(0xffe2c4, 0.8); fill.position.set(2, -1, 3); scene.add(fill);
  cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 20);
  holder = new THREE.Group(); scene.add(holder);
}
const keyOf = (id, att) => id + '|' + JSON.stringify(att || {});
// a data URL of the gun's picture, or '' if it can't be drawn here
export function gunPicture(renderer, id, att = {}, w = 360, h = 140) {
  if (!WEAPONS[id] || !renderer) return '';
  if (/glstub/.test(location.search)) return 'preview-guns/' + id + '.png'; // PREVIEW ONLY: pictures drawn on a real graphics chip
  const k = keyOf(id, att) + '|' + w + 'x' + h; if (cache.has(k)) return cache.get(k);
  let url = '';
  try { url = draw(renderer, id, att, w, h); } catch (e) { console.warn('gun picture', id, e); }
  cache.set(k, url); return url;
}
export const hasPicture = (id, att = {}, w = 360, h = 140) => cache.has(keyOf(id, att) + '|' + w + 'x' + h);
function draw(renderer, id, att, w, h) {
  if (!scene) setup();
  const bw = build(id, att), g = makeGun(bw, bw.att, false), root = g.root;
  holder.clear(); holder.add(root); root.position.set(0, 0, 0); root.rotation.set(0, 0, 0); root.updateMatrixWorld(true);
  // fit the gun: the camera looks at its left side, so the barrel (down -z) points to the right of the picture
  const box = new THREE.Box3().setFromObject(root), c = box.getCenter(new THREE.Vector3()), s = box.getSize(new THREE.Vector3());
  const aspect = w / h, pad = 1.08, halfW = Math.max(s.z / 2, (s.y / 2) * aspect) * pad, halfH = halfW / aspect;
  Object.assign(cam, { left: -halfW, right: halfW, top: halfH, bottom: -halfH });
  cam.position.set(c.x + 5, c.y + 0.35, c.z - 0.12); cam.up.set(0, 1, 0); cam.lookAt(c.x, c.y, c.z); cam.updateProjectionMatrix();
  if (!rt || rt.width !== w * 2 || rt.height !== h * 2) { rt?.dispose(); rt = new THREE.WebGLRenderTarget(w * 2, h * 2); rt.texture.colorSpace = THREE.SRGBColorSpace; }
  const prev = renderer.getRenderTarget(), ac = renderer.autoClear, cc = renderer.getClearColor(new THREE.Color()), ca = renderer.getClearAlpha();
  const W = w * 2, H = h * 2, px = new Uint8Array(W * H * 4);
  try {
    renderer.setRenderTarget(rt); renderer.setClearColor(0x000000, 0); renderer.autoClear = true; renderer.clear(); renderer.render(scene, cam);
    renderer.readRenderTargetPixels(rt, 0, 0, W, H, px);
  } finally { renderer.setRenderTarget(prev); renderer.autoClear = ac; renderer.setClearColor(cc, ca); holder.remove(root); }
  // drawn at twice the size and halved, which smooths the edges; the render is linear light, so it gets its gamma here
  const big = document.createElement('canvas'); big.width = W; big.height = H;
  const bg = big.getContext('2d'), img = bg.createImageData(W, H), d = img.data;
  const gam = new Uint8Array(256); for (let i = 0; i < 256; i++) gam[i] = Math.round(255 * Math.pow(i / 255, 1 / 2.2));
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const s0 = ((H - 1 - y) * W + x) * 4, o = (y * W + x) * 4, a = px[s0 + 3];
    if (!a) continue;
    // colours come premultiplied by coverage on a clear background: undo that before the gamma
    const u = v => gam[Math.min(255, Math.round(v * 255 / a))];
    d[o] = u(px[s0]); d[o + 1] = u(px[s0 + 1]); d[o + 2] = u(px[s0 + 2]); d[o + 3] = a;
  }
  bg.putImageData(img, 0, 0);
  const out = document.createElement('canvas'); out.width = w; out.height = h;
  const og = out.getContext('2d'); og.imageSmoothingQuality = 'high'; og.drawImage(big, 0, 0, w, h);
  return out.toDataURL('image/png');
}
