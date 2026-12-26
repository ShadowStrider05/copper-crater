// Rendering of the world: chunked terrain with LOD, sky, lights, water, chunked vegetation, batched props, targets.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { H, NX, NZ, STEP, X0, Z0, SX, SZ, WATER, heightAt, normalAt, riverDist, inCrater, onLane, fbm, rng, PLAYX, PLAYZ, CRATER, roadDist, MAPID, grassCover, HUGE, paved } from './terrain.js';
import { trees, bushes, rocks, props, targets, signs, forest } from './layout.js';
import { buildRealVeg, updateRealVeg, disposeRealVeg } from './realveg.js';
import { buildCityDraw, updateCity, disposeCity } from './citydraw.js';
import { STREAM } from './terrain.js';
import { buildReach, updateReach, disposeReach } from './reachdraw.js';
import { clearStream } from './stream.js';
import { detailize, KIND } from './detail.js';

export const scene = new THREE.Scene();
const C = h => new THREE.Color(h);
export const SKY_TOP = C(0x4f7fb8), SKY_HOR = C(0xc4c8c6);
scene.fog = new THREE.Fog(0xb8bcb8, 1400, 4800);
// the sun: low in the late afternoon (about 16 degrees up), so slopes facing it glow warm, the rest falls into cool shade,
// shadows run long and the air between the ridges fills with light
export const SUN_DIR = new THREE.Vector3(-0.811, 0.276, 0.516).normalize();
// haze, for every material that takes fog: a light haze that starts well before the fog proper, thinner on what's higher
// up than you (hilltops stand out of the low haze), warmer looking towards the sun and a touch cooler away from it
{
  const SC = THREE.ShaderChunk, sd = SUN_DIR, v = n => n.toFixed(4);
  SC.fog_pars_vertex += '\n#ifdef USE_FOG\n  varying vec3 vFogV;\n#endif\n';
  SC.fog_vertex += '\n#ifdef USE_FOG\n  vFogV = mvPosition.xyz;\n#endif\n';
  SC.fog_pars_fragment += '\n#ifdef USE_FOG\n  varying vec3 vFogV;\n#endif\n';
  SC.fog_fragment = `#ifdef USE_FOG
  #ifdef FOG_EXP2
    float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
    gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );
  #else
    vec3 fogW = ( vec4( vFogV, 0.0 ) * viewMatrix ).xyz; float fogD = length( vFogV );
    // aerial haze: each ridge further off is paler and bluer than the one in front of it, so the hills stand in layers
    float fogFactor = max( smoothstep( fogNear, fogFar, fogD ), ( 1.0 - exp( - fogD / fogFar * 2.2 ) ) * 0.62 );
    fogFactor *= mix( 0.55, 1.0, exp( - max( 0.0, fogW.y ) / 450.0 ) );
    // looking towards the low sun the haze is lit gold; away from it, it is a cool blue-grey
    float fogSun = max( dot( normalize( vec3( fogW.x, 0.0, fogW.z ) + 1e-4 ), normalize( vec3( ${v(sd.x)}, 0.0, ${v(sd.z)} ) ) ), 0.0 );
    vec3 fogCol = fogColor * mix( vec3( 0.80, 0.90, 1.08 ), vec3( 1.32, 1.06, 0.74 ), pow( fogSun, 3.0 ) ) + vec3( 0.35, 0.22, 0.08 ) * pow( fogSun, 24.0 );
    gl_FragColor.rgb = mix( gl_FragColor.rgb, fogCol, fogFactor );
  #endif
#endif`;
}

// bumpy surfaces seen very small (a far-off aircraft is a few pixels) can measure no slope at all; three.js then divides
// by zero there, and the glow round bright things spread that one broken pixel into a black blot. Guard it.
{
  const SC = THREE.ShaderChunk, safe = v => `vec3 ${v} = dFdx( surf_pos.xyz ); ${v} *= inversesqrt( max( dot( ${v}, ${v} ), 1e-30 ) );`;
  SC.bumpmap_pars_fragment = SC.bumpmap_pars_fragment
    .replace('vec3 vSigmaX = normalize( dFdx( surf_pos.xyz ) );', safe('vSigmaX'))
    .replace('vec3 vSigmaY = normalize( dFdy( surf_pos.xyz ) );', safe('vSigmaY').replace('dFdx', 'dFdy'))
    .replace('return normalize( abs( fDet ) * surf_norm - vGrad );', 'vec3 bN = abs( fDet ) * surf_norm - vGrad; return dot( bN, bN ) > 1e-30 ? normalize( bN ) : surf_norm;');
}
// the same for every lit surface: a rocket or missile seen small and far off (its tail and nozzle above all) can have a
// pixel where the surface's facing works out as nothing; normalizing that gives a broken colour, and the glow and the
// sun rays then spread it into a big black octagon with a trail of black squares. Give such a pixel a facing instead.
{
  const SC = THREE.ShaderChunk, safeN = v => `float ccNl = dot( ${v}, ${v} ); vec3 normal = ccNl > 1e-24 ? ${v} * inversesqrt( ccNl ) : vec3( 0.0, 0.0, 1.0 );`;
  const before = SC.normal_fragment_begin;
  SC.normal_fragment_begin = before
    .replace('vec3 normal = normalize( cross( fdx, fdy ) );', 'vec3 ccFn = cross( fdx, fdy ); ' + safeN('ccFn'))
    .replace('vec3 normal = normalize( vNormal );', safeN('vNormal'));
  if (SC.normal_fragment_begin === before) console.warn('normal guard not applied');
}
export const hemi = new THREE.HemisphereLight(0xbcd2ec, 0x5a4a34, 1.25); scene.add(hemi);
export const sun = new THREE.DirectionalLight(0xffcf98, 3.6);
sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
const sc = sun.shadow.camera; sc.left = -70; sc.right = 70; sc.top = 70; sc.bottom = -70; sc.near = 1; sc.far = 400;
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.04;
scene.add(sun, sun.target);
// how much ground the sun's shadows cover round you (more on higher Graphics, with a bigger shadow picture to keep them sharp)
let SHADOW_RANGE = 140;
export function setShadowRange(r) { SHADOW_RANGE = r; sc.left = sc.bottom = -r / 2; sc.right = sc.top = r / 2; sc.far = Math.max(400, r * 2.2); sc.updateProjectionMatrix(); }
export function followSun(x, y, z) {
  const s = SHADOW_RANGE / sun.shadow.mapSize.x, sx = Math.round(x / s) * s, sz = Math.round(z / s) * s;
  sun.position.set(sx + SUN_DIR.x * 200, y + SUN_DIR.y * 200, sz + SUN_DIR.z * 200); sun.target.position.set(sx, y, sz);
}
const skyMat = new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false,
  uniforms: { top: { value: SKY_TOP }, hor: { value: SKY_HOR }, sunDir: { value: SUN_DIR } },
  vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = modelViewMatrix*vec4(position,1.); gl_Position = projectionMatrix*p; gl_Position.z = gl_Position.w; }`,
  fragmentShader: `uniform vec3 top; uniform vec3 hor; uniform vec3 sunDir; varying vec3 vDir;
    float hs(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
      return mix(mix(hs(i), hs(i + vec2(1., 0.)), f.x), mix(hs(i + vec2(0., 1.)), hs(i + vec2(1., 1.)), f.x), f.y); }
    float fbm(vec2 p){ float a = 0.5, s = 0.; for (int i = 0; i < 5; i++) { s += vn(p) * a; p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; } return s; }
    void main(){ float h = max(vDir.y, 0.);
      vec2 hz = normalize(vec2(vDir.x, vDir.z) + 1e-4), sz = normalize(sunDir.xz);
      float toward = max(dot(hz, sz), 0.), s = max(dot(vDir, sunDir), 0.);
      vec3 horC = mix(hor * vec3(0.92, 0.98, 1.06), vec3(1.18, 0.98, 0.72), pow(toward, 2.5) * 0.9);
      vec3 c = mix(horC, top, pow(h, 0.5)); c = mix(c, horC * 0.8, smoothstep(0., -0.2, vDir.y));
      // a broken layer of cloud high up, its edges lit gold where the sun is behind it
      if (vDir.y > 0.) {
        vec2 cp = vDir.xz / (vDir.y + 0.12) * 1.4;
        float n = fbm(cp + vec2(3.1, 7.7)), cl = smoothstep(0.48, 0.78, n) * smoothstep(0.0, 0.18, vDir.y) * 0.85;
        vec3 cc = mix(vec3(0.72, 0.74, 0.78), vec3(1.25, 1.0, 0.72), pow(toward, 3.) * (0.5 + 0.5 * smoothstep(0.75, 0.5, n)));
        c = mix(c, cc * mix(0.95, 1.25, pow(s, 8.)), cl);
      }
      c += vec3(1., .86, .62) * (pow(s, 900.) * 8. + pow(s, 14.) * 0.45 + pow(s, 3.) * 0.12);
      gl_FragColor = vec4(c,1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
});
export const sky = new THREE.Mesh(new THREE.SphereGeometry(5200, 32, 16), skyMat);
// light from the whole sky (image-based lighting): a small picture of the sky all round, with the ground's colour below
// the horizon, blurred into the lighting every shiny or matte surface picks up. It takes the place of most of the flat fill
// light. The picture is worked out here rather than drawn, so it comes out the same on every computer.
let envRT = null;
const ENV_GROUND = new THREE.Color().setRGB(0.3, 0.26, 0.19), ENV_SCALE = 0.55; // the ground below the horizon: sunlit earth, as light bounced up from it
function skyPicture(float) {
  const W = 128, Hh = 64, d = new Float32Array(W * Hh * 4), c = new THREE.Color(), sd = SUN_DIR;
  for (let j = 0; j < Hh; j++) {
    const th = ((j + 0.5) / Hh - 0.5) * Math.PI, y = Math.sin(th), cy = Math.cos(th);
    for (let i = 0; i < W; i++) {
      const ph = ((i + 0.5) / W - 0.5) * Math.PI * 2, x = cy * Math.cos(ph), z = cy * Math.sin(ph);
      const hl = Math.hypot(x, z) || 1, tw = Math.max(0, (x * sd.x + z * sd.z) / hl / (Math.hypot(sd.x, sd.z) || 1)), tg = Math.pow(tw, 2.5) * 0.9;
      c.setRGB(SKY_HOR.r * (0.92 + tg * (1.18 / SKY_HOR.r - 0.92)), SKY_HOR.g * (0.98 + tg * (0.98 / SKY_HOR.g - 0.98)), SKY_HOR.b * (1.06 + tg * (0.72 / SKY_HOR.b - 1.06))).lerp(SKY_TOP, Math.pow(Math.max(y, 0), 0.5));
      const g = y >= 0 ? 0 : Math.min(1, -y / 0.12); const gg = g * g * (3 - 2 * g); c.lerp(ENV_GROUND, gg);
      const s = Math.max(x * sd.x + y * sd.y + z * sd.z, 0), sun = y > 0 ? Math.pow(s, 60) * 3 + Math.pow(s, 6) * 0.3 : 0;
      const o = (j * W + i) * 4; d[o] = (c.r + sun) * ENV_SCALE; d[o + 1] = (c.g + sun * 0.93) * ENV_SCALE; d[o + 2] = (c.b + sun * 0.78) * ENV_SCALE; d[o + 3] = 1;
    }
  }
  let t;
  if (float) t = new THREE.DataTexture(d, W, Hh, THREE.RGBAFormat, THREE.FloatType);
  else { const h = new Uint16Array(d.length); for (let k = 0; k < d.length; k++) h[k] = THREE.DataUtils.toHalfFloat(d[k]); t = new THREE.DataTexture(h, W, Hh, THREE.RGBAFormat, THREE.HalfFloatType); }
  t.mapping = THREE.EquirectangularReflectionMapping; t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true; return t;
}
export function buildEnvironment(renderer, on = true) {
  envRT?.dispose(); envRT = null; scene.environment = null; hemi.intensity = 1.25; grassAmb.value.setRGB(0, 0, 0);
  if (!on) return;
  const pic = skyPicture(!!globalThis.__ccPostFloat), pm = new THREE.PMREMGenerator(renderer); envRT = pm.fromEquirectangular(pic); pm.dispose(); pic.dispose();
  scene.environment = envRT.texture; hemi.intensity = 0.3; grassAmb.value.setRGB(0.2, 0.22, 0.24);
}
sky.frustumCulled = false; sky.renderOrder = -1; scene.add(sky);

// ---------- terrain colours
const COL = { grass: C(0x6d7d3a), wood: C(0x2c3b22), needles: C(0x3e3426), grass2: C(0x8a8a45), dry: C(0x9a8f58), dirt: C(0x806a4a), mud: C(0x5f4f3a), sand: C(0xb4a273), rock: C(0x857d70), rock2: C(0x6b665e), copper: C(0xa8603a), copper2: C(0x7a5a46), gravel: C(0xa49c88), road: C(0x8c7c62), snow: C(0xb9b4a6), reed: C(0x6f7440), asph: C(0x4a4a48) };
const _c2 = new THREE.Color();
export function groundColor(x, z, h, ny, out) {
  const n1 = fbm(x * 0.02, z * 0.02, 2), n2 = fbm(x * 0.004 + 30, z * 0.004, 2);
  out.copy(COL.grass).lerp(COL.grass2, Math.max(0, n1 * 0.9 + 0.3)).lerp(COL.dry, Math.max(0, n2) * 0.9);
  const rd = riverDist(x, z);
  if (rd < 30) out.lerp(COL.dirt, (1 - rd / 30) * 0.6);
  if (h < WATER + 0.9) out.copy(COL.sand).lerp(COL.mud, Math.min(1, Math.max(0, (WATER + 0.3 - h) * 0.7)));
  // the floor of the woods: dark, needles and moss (and from far off, where the trees aren't drawn, a wooded slope)
  if (!HUGE && h > WATER + 1.2 && ny > 0.74) { const f = forest(x, z); const f0 = MAPID === 'pass' ? 0.02 : 0.1; if (f > f0) { out.lerp(_c2.copy(COL.wood).lerp(COL.needles, Math.max(0, n1) * 0.6), Math.min(0.85, (f - f0) * 5)); } }
  if (ny < 0.86) out.lerp(COL.rock, Math.min(1, (0.86 - ny) * 6));
  if (ny < 0.7) out.lerp(COL.rock2, 0.6);
  const cr = Math.hypot(x - CRATER.x, z - CRATER.z);
  if (cr < CRATER.r + 15) out.lerp(_c2.copy(COL.copper).lerp(COL.copper2, 0.5 + 0.5 * Math.sin(h * 0.9 + n1 * 2)), Math.min(1, (CRATER.r + 15 - cr) / 25) * 0.9);
  const road = roadDist(x, z); if (road < 2) out.lerp(COL.road, Math.min(1, (2 - road) / 2.5) * 0.85);
  if (onLane(x, z, 3)) out.copy(COL.gravel);
  if (MAPID === 'delta' && h < 5.5 && h > WATER + 0.3) out.lerp(COL.reed, Math.min(1, (5.5 - h) / 3) * 0.55 * (0.6 + 0.4 * n1));
  const snow = MAPID === 'pass' ? 330 : MAPID === 'delta' ? 999 : HUGE ? 400 : 110; if (h > snow) out.lerp(COL.snow, Math.min(1, (h - snow) / 40) * 0.85);
  // pavement (Calder Basin): the ground under streets, squares and buildings is grey, not grass
  const pv = h > WATER + 0.5 ? paved(x, z) : 0; if (pv) out.copy(pv === 1 || pv === 5 ? COL.asph : COL.gravel);
  return out;
}

// ---------- chunked terrain, two levels of detail with skirts to hide the seams
const CH = 64;
// everything built for the current map hangs off one group, so a new map can replace it cleanly
const WG = new THREE.Group(); scene.add(WG);
// smooth: the slopes are shaded from the land's own normals, not facet by facet. Steep ground breaks into bare grey rock,
// layered and broken up, at every distance (cliffs and crags read from far off, not only up close)
const terrainMat = (() => {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 });
  m.onBeforeCompile = sh => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', `{
      vec3 rWN = normalize((vec4(vNormal, 0.) * viewMatrix).xyz);
      vec2 rq = ccWP.xz;
      float rn1 = ccVN(rq * 0.018), rn2 = ccVN(rq * 0.11 + ccWP.y * 0.05);
      float rk = smoothstep(0.2, 0.36, 1. - rWN.y + (rn1 - 0.5) * 0.16);
      float strata = 0.9 + 0.1 * sin(ccWP.y * 0.41 + rn1 * 11. + rn2 * 2.5) * ccVN(rq * 0.006 + 3.);
      vec3 rockC = vec3(0.2, 0.192, 0.175) * strata * (0.8 + 0.4 * rn2);
      rockC *= mix(0.75, 1.1, smoothstep(0.35, 0.8, rWN.y + 0.4)); // undersides of the crags darker
      diffuseColor.rgb = mix(diffuseColor.rgb, rockC, rk * 0.92);
    }
    #include <normal_fragment_begin>`);
    sh.fragmentShader = 'float ccVH(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }\nfloat ccVN(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(ccVH(i), ccVH(i + vec2(1., 0.)), f.x), mix(ccVH(i + vec2(0., 1.)), ccVH(i + vec2(1., 1.)), f.x), f.y); }\n' + sh.fragmentShader;
  };
  return detailize(m, KIND.land);
})();
const tchunks = [];
let COLS = null;
function chunkGeo(ci, cj, st) {
  const i0 = ci * CH, j0 = cj * CH, i1 = Math.min(i0 + CH, NX - 1), j1 = Math.min(j0 + CH, NZ - 1);
  const nx = Math.floor((i1 - i0) / st) + 1, nz = Math.floor((j1 - j0) / st) + 1;
  const pos = [], col = [], idx = [], nor = [];
  // normals from the heights either side (at this level's own spacing, so far land isn't busier than it's drawn)
  const hh = (i, j) => H[Math.min(NX - 1, Math.max(0, i)) + Math.min(NZ - 1, Math.max(0, j)) * NX];
  const v = (i, j, drop) => { const k = i + j * NX; pos.push(X0 + i * STEP, H[k] - drop, Z0 + j * STEP); col.push(COLS[k * 3] / 255, COLS[k * 3 + 1] / 255, COLS[k * 3 + 2] / 255);
    const hx = (hh(i + st, j) - hh(i - st, j)) / (2 * st * STEP), hz = (hh(i, j + st) - hh(i, j - st)) / (2 * st * STEP), l = Math.hypot(hx, 1, hz); nor.push(-hx / l, 1 / l, -hz / l); return pos.length / 3 - 1; };
  const gi = (a, b) => Math.min(i0 + a * st, i1), gj = (a, b) => Math.min(j0 + b * st, j1);
  for (let b = 0; b < nz; b++) for (let a = 0; a < nx; a++) v(gi(a, b), gj(a, b), 0);
  for (let b = 0; b < nz - 1; b++) for (let a = 0; a < nx - 1; a++) { const p = a + b * nx, q = p + 1, r = p + nx, s = r + 1; idx.push(p, r, q, q, r, s); }
  // skirts
  const edge = (list) => { for (let k = 0; k < list.length - 1; k++) { const [a1, b1] = list[k], [a2, b2] = list[k + 1]; const t1 = a1 + b1 * nx, t2 = a2 + b2 * nx; const d1 = v(gi(a1, b1), gj(a1, b1), 6), d2 = v(gi(a2, b2), gj(a2, b2), 6); idx.push(t1, t2, d1, t2, d2, d1, t1, d1, t2, t2, d1, d2); } };
  const top = [], bot = [], lef = [], rig = [];
  for (let a = 0; a < nx; a++) { top.push([a, 0]); bot.push([a, nz - 1]); }
  for (let b = 0; b < nz; b++) { lef.push([0, b]); rig.push([nx - 1, b]); }
  edge(top); edge(bot); edge(lef); edge(rig);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx); g.computeBoundingSphere();
  return g;
}
// the ground colours of the whole map, a byte per channel (kept ready-made by the launcher, see mapcache.js)
export const terrainColours = () => COLS;
// `saved`: this map's ground colours as they were made before; used as they are when they fit. Returns true then.
export async function buildTerrain(progress, yieldFn, saved = null) {
  if (STREAM) { buildReach(WG); return true; } // the campaign's 60 km map draws its land as it streams in (reachdraw.js)
  const fromSaved = !!saved && saved.length === NX * NZ * 3;
  COLS = fromSaved ? saved : new Uint8Array(NX * NZ * 3); const c = new THREE.Color(); // a byte per channel (the 20 km map has 4.4 million points)
  let t = performance.now();
  if (!fromSaved) for (let j = 0; j < NZ; j++) {
    for (let i = 0; i < NX; i++) {
      const k = i + j * NX, x = X0 + i * STEP, z = Z0 + j * STEP, h = H[k];
      groundColor(x, z, h, normalAt(x, z).y, c);
      const vv = 0.92 + 0.16 * Math.random();
      COLS[k * 3] = Math.min(255, c.r * vv * 255); COLS[k * 3 + 1] = Math.min(255, c.g * vv * 255); COLS[k * 3 + 2] = Math.min(255, c.b * vv * 255);
    }
    if (yieldFn && performance.now() - t > 30) { progress?.(j / NZ); await yieldFn(); t = performance.now(); }
  }
  const ncx = Math.ceil((NX - 1) / CH), ncz = Math.ceil((NZ - 1) / CH);
  for (let cj = 0; cj < ncz; cj++) for (let ci = 0; ci < ncx; ci++) {
    // the far version of every patch is built now; the close-up one only when you get near it (and freed when you leave)
    const lo = new THREE.Mesh(chunkGeo(ci, cj, HUGE ? 2 : 4), terrainMat);
    lo.receiveShadow = true; lo.matrixAutoUpdate = false;
    WG.add(lo);
    tchunks.push({ hi: null, lo, ci, cj, x: X0 + (ci + 0.5) * CH * STEP, z: Z0 + (cj + 0.5) * CH * STEP });
  }
  const wg = new THREE.PlaneGeometry(SX, SZ, 1, 1); wg.rotateX(-Math.PI / 2);
  const water = new THREE.Mesh(wg, new THREE.MeshStandardMaterial({ color: 0x3f6a6e, roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.82 }));
  water.position.y = WATER - 0.05; water.receiveShadow = true; WG.add(water);
  return fromSaved;
}

// ---------- vegetation geometry
function colored(geo, hex) {
  geo = geo.index ? geo.toNonIndexed() : geo;
  const c = new THREE.Color(hex), n = geo.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(a, 3)); if (geo.attributes.uv) geo.deleteAttribute('uv');
  return geo;
}
function jitter(geo, amt, seed) {
  const r = rng(seed), p = geo.attributes.position, map = new Map();
  for (let i = 0; i < p.count; i++) {
    const k = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
    let o = map.get(k); if (!o) map.set(k, o = [(r() - .5) * amt, (r() - .5) * amt, (r() - .5) * amt]);
    p.setXYZ(i, p.getX(i) + o[0], p.getY(i) + o[1], p.getZ(i) + o[2]);
  }
  geo.computeVertexNormals(); return geo;
}
const vegMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: true });
// trunks get a bark gradient; crowns are layered and jittered so no two tiers line up
function trunk(r0, r1, h, col, seg = 7) { const g = colored(new THREE.CylinderGeometry(r1, r0, h, seg, 3).translate(0, h / 2, 0), col); return g; }
function branch(len, r, y, ay, tilt, col) { const g = colored(new THREE.CylinderGeometry(r * 0.5, r, len, 5).translate(0, len / 2, 0), col); g.rotateZ(tilt); g.rotateY(ay); g.translate(0, y, 0); return g; }
function blob(r, x, y, z, col, seed, sq = 0.85) { return colored(jitter(new THREE.IcosahedronGeometry(r, 1), r * 0.28, seed).scale(1, sq, 1).translate(x, y, z), col); }
const GEO = {
  // a mountain pine: a tall bare trunk, then ragged, drooping tiers of branches that thin out towards the top
  pine: () => { const p = [trunk(0.34, 0.08, 15.5, 0x5a4330)], N = 12;
    for (let i = 0; i < N; i++) { const t = i / (N - 1), y = 5.2 + t * 9.8, r = 2.5 * (1 - t) ** 0.85 + 0.35, h = 2.6 - t * 1.2;
      const g = jitter(new THREE.ConeGeometry(r, h, 7, 2).rotateY(i * 1.3).translate(0, y, 0), r * 0.32, 11 + i);
      p.push(colored(g, [0x2f4a2b, 0x34502e, 0x3a5631, 0x3f5c34, 0x456338, 0x4a693b][Math.min(5, Math.floor(t * 6))])); }
    return mergeGeometries(p.map(g => g.toNonIndexed ? (g.index ? g.toNonIndexed() : g) : g)); },
  // a spruce: branches nearly to the ground, dense, narrow and dark, with a spire
  spruce: () => { const p = [trunk(0.3, 0.07, 17, 0x4e3a2a)], N = 15;
    for (let i = 0; i < N; i++) { const t = i / (N - 1), y = 1.8 + t * 14.6, r = 2.2 * (1 - t) ** 0.95 + 0.18, h = 2.0 - t * 0.8;
      p.push(colored(jitter(new THREE.ConeGeometry(r, h, 8, 1).rotateY(i * 0.9).translate(0, y, 0), r * 0.25, 30 + i), i % 2 ? 0x26402b : 0x2d4a30)); }
    return mergeGeometries(p.map(g => g.index ? g.toNonIndexed() : g)); },
  pineLo: () => mergeGeometries([colored(new THREE.CylinderGeometry(0.2, 0.3, 4, 4).translate(0, 2, 0), 0x5a4330), colored(new THREE.ConeGeometry(2.4, 13, 6, 1).translate(0, 9.5, 0), 0x34502f)]),
  broad: () => mergeGeometries([trunk(0.34, 0.2, 4.2, 0x5e4a36),
    branch(2.2, 0.13, 3.0, 0.4, 0.75, 0x5e4a36), branch(2.0, 0.12, 3.4, 2.6, 0.8, 0x5e4a36), branch(1.8, 0.11, 3.2, 4.6, 0.7, 0x5e4a36),
    blob(2.1, 0, 5.4, 0, 0x5a7636, 3), blob(1.6, 1.6, 4.9, 0.6, 0x67833e, 4), blob(1.5, -1.5, 5.0, -0.6, 0x52702f, 5),
    blob(1.4, 0.4, 4.7, 1.6, 0x60803a, 6), blob(1.3, -0.5, 4.6, -1.6, 0x587533, 7), blob(1.1, 0.2, 6.6, 0.2, 0x6d8a44, 8)]),
  birch: () => { const t = trunk(0.17, 0.08, 7, 0xdedad0, 6); const c = t.attributes.color, pz = t.attributes.position;
    for (let i = 0; i < c.count; i++) if (Math.sin(pz.getY(i) * 9) > 0.7) c.setXYZ(i, 0.2, 0.2, 0.18); // dark bark bands
    return mergeGeometries([t, blob(1.3, 0.2, 5.4, 0, 0x7a9a48, 21, 1.2), blob(1.0, -0.6, 4.6, 0.4, 0x86a650, 22, 1.2), blob(0.9, 0.5, 6.4, -0.3, 0x8eac56, 23, 1.1)]); },
  dead: () => mergeGeometries([trunk(0.28, 0.1, 6, 0x4a4038), branch(2.2, 0.1, 3.2, 0.5, 0.9, 0x4a4038), branch(1.8, 0.09, 4.2, 2.8, 0.8, 0x4a4038), branch(1.5, 0.08, 2.4, 4.4, 1.1, 0x4a4038)]),
  broadLo: () => mergeGeometries([colored(new THREE.CylinderGeometry(0.2, 0.3, 3, 4).translate(0, 1.5, 0), 0x5e4a36), colored(new THREE.OctahedronGeometry(2.8, 0).scale(1, 0.9, 1).translate(0, 5, 0), 0x5a7636)]),
  bush: () => mergeGeometries([colored(jitter(new THREE.IcosahedronGeometry(0.85, 0), 0.3, 6).scale(1.1, 0.75, 1).translate(0, 0.5, 0), 0x55703a), colored(jitter(new THREE.IcosahedronGeometry(0.6, 0), 0.25, 7).translate(0.6, 0.42, 0.3), 0x62803f), colored(jitter(new THREE.IcosahedronGeometry(0.55, 0), 0.25, 8).translate(-0.5, 0.38, -0.5), 0x4b6634)]),
  rock: () => colored(jitter(new THREE.DodecahedronGeometry(1, 1), 0.35, 9).scale(1.2, 0.75, 1), 0x8a847a),
};
// Vegetation is drawn in as few pieces as possible: each draw call costs the CPU about the same whatever it holds.
// Big 480 m cells draw all their far trees in 2 pieces (conifers, broadleaves). Cells close to the player split into
// 160 m sub-cells: full-detail trees per kind near you, the same 2 simple pieces further out.
const VCH = 160, BIG = 480, cells = [], small = [];
const o3 = new THREE.Object3D(), c3 = new THREE.Color();
function inst(geo, items, shadow, hi) {
  const m = new THREE.InstancedMesh(geo, vegMat, items.length);
  items.forEach((t, i) => { t.place(t, o3, c3); o3.updateMatrix(); m.setMatrixAt(i, o3.matrix); m.setColorAt(i, c3); });
  m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true;
  m.castShadow = !!shadow; m.receiveShadow = hi; m.computeBoundingSphere(); m.visible = false; m.matrixAutoUpdate = false; WG.add(m);
  return m;
}
function bucket(list, size) {
  const map = new Map();
  for (const t of list) { const i = Math.floor((t.x + 4000) / size), j = Math.floor((t.z + 4000) / size), k = i * 1000 + j; let b = map.get(k); if (!b) map.set(k, b = { x: (i + 0.5) * size - 4000, z: (j + 0.5) * size - 4000, items: [] }); b.items.push(t); }
  return [...map.values()];
}
const split = (items, f) => items.filter(f);
// one kind, one level, fixed size chunks (bushes, dead trees, rocks)
function chunked(list, geo, place, size, range, shadow) {
  for (const b of bucket(list, size)) { b.items.forEach(t => t.place = place); small.push({ x: b.x, z: b.z, size, range, shadow, m: inst(geo, b.items, false, true) }); }
}
export function buildVegetation() {
  if (STREAM) return;
  // every map uses the realistic trees and bushes (realveg.js): full detail close by, a lighter model further out and
  // baked pictures of the same trees beyond, so the woods look the same at every distance; dead trees and rocks as before
  if (true) {
    buildRealVeg(WG, trees, bushes);
    chunked(trees.filter(t => t.kind === 'dead'), GEO.dead(), (t, o, c) => { o.position.set(t.x, t.y - 0.2, t.z); o.rotation.set(0, t.rot, 0); o.scale.setScalar(t.s); c.setRGB(1, 1, 1); }, BIG, 600, true);
    chunked(rocks, GEO.rock(), (t, o, c) => { o.position.set(t.x, t.y - t.s * 0.25, t.z); o.rotation.set(t.rot * 0.3, t.rot, 0); o.scale.setScalar(t.s); c.setRGB(1, 1, 1); }, BIG, 900, true);
    return;
  }
  const tp = (t, o, c) => { o.position.set(t.x, t.y - 0.2, t.z); o.rotation.set((t.tint - 0.5) * 0.06, t.rot, (t.tint - 0.5) * 0.05); o.scale.set(t.s, t.s * (0.9 + t.tint * 0.35), t.s); c.setHSL(0.25, 0.1, 0.8 + t.tint * 0.35); };
  const tb = (t, o, c) => { o.position.set(t.x, t.y - 0.2, t.z); o.rotation.set(0, t.rot, (t.tint - 0.5) * 0.08); o.scale.set(t.s, t.s * (0.85 + t.tint * 0.3), t.s); c.setRGB(0.8 + t.tint * 0.35, 0.85 + t.tint * 0.25, 0.75 + t.tint * 0.1); };
  const KINDS = { pine: [GEO.pine(), tp, 'con'], spruce: [GEO.spruce(), tp, 'con'], broad: [GEO.broad(), tb, 'brd'], birch: [GEO.birch(), tb, 'brd'] };
  const LO = { con: GEO.pineLo(), brd: GEO.broadLo() };
  const kindOf = t => t.kind || (t.pine ? 'pine' : 'broad');
  const live = [], dead = [];
  for (const t of trees) { const k = kindOf(t); if (k === 'dead') { t.place = tb; dead.push(t); } else if (KINDS[k]) { t.kk = k; t.place = KINDS[k][1]; live.push(t); } }
  const loPieces = items => ['con', 'brd'].map(g => split(items, t => KINDS[t.kk][2] === g)).map((l, i) => l.length ? inst(LO[i ? 'brd' : 'con'], l, false, false) : null).filter(Boolean);
  for (const c of bucket(live, BIG)) {
    const cell = { x: c.x, z: c.z, lo: loPieces(c.items), subs: [] };
    for (const s of bucket(c.items, VCH)) {
      const mk = () => Object.keys(KINDS).map(k => split(s.items, t => t.kk === k)).map((l, i) => l.length ? inst(KINDS[Object.keys(KINDS)[i]][0], l, true, true) : null).filter(Boolean);
      cell.subs.push({ x: s.x, z: s.z, hi: null, mk, lo: loPieces(s.items) });
    }
    cells.push(cell);
  }
  chunked(dead, GEO.dead(), tb, BIG, 600, true);
  chunked(bushes, GEO.bush(), (t, o, c) => { o.position.set(t.x, t.y - 0.15, t.z); o.rotation.set(0, t.rot, 0); o.scale.set(t.s, t.s * 0.9, t.s); c.setRGB(0.8 + t.tint * 0.35, 0.85 + t.tint * 0.25, 0.8); }, VCH, 170, false);
  chunked(rocks, GEO.rock(), (t, o, c) => { o.position.set(t.x, t.y - t.s * 0.25, t.z); o.rotation.set(t.rot * 0.3, t.rot, 0); o.scale.setScalar(t.s); if (t.crater) c.set(0xc08058); else c.setRGB(1, 1, 1); }, BIG, 900, true);
}
// distance-based detail for terrain, vegetation and buildings
export const gfx = { grassRadius: 90, grassDensity: 1, view: 1 };
// the campaign map: land, towns and woods, every frame around the camera
export function updateStreamWorld(px, pz, dt) { if (STREAM) lodStats.veg = updateReach(px, pz, gfx.view, dt); }
export const lodStats = { veg: 0 };
const show = (m, v) => { m.visible = v; return v ? 1 : 0; };
let lodX = 1e9, lodZ = 1e9;
export function updateLOD(px, pz) {
  if (STREAM) return; // the campaign map is updated every frame (updateStreamWorld)
  // a big jump (a respawn, the first frame): build everything nearby at once instead of a little each frame
  const jump = Math.hypot(px - lodX, pz - lodZ) > 250; lodX = px; lodZ = pz;
  // terrain: close-up patches near you (a couple built per frame, nearest first), simple ones further out
  let build = jump ? 1e9 : 2;
  // far patches past the fog aren't drawn at all (the 20 km map has over a thousand)
  const loFar = (scene.fog ? scene.fog.far : 4800) + 1500;
  const near = tchunks.map(t => [t, Math.hypot(t.x - px, t.z - pz)]).sort((a, b) => a[1] - b[1]);
  for (const [t, d] of near) {
    if (d < 650 && !t.hi && build > 0) { build--; t.hi = new THREE.Mesh(chunkGeo(t.ci, t.cj, 1), terrainMat); t.hi.receiveShadow = true; t.hi.matrixAutoUpdate = false; WG.add(t.hi); }
    if (d > 900 && t.hi) { WG.remove(t.hi); t.hi.geometry.dispose(); t.hi = null; }
    const hiOn = !!t.hi && d < 650; if (t.hi) t.hi.visible = hiOn; t.lo.visible = !hiOn && d < loFar;
  }
  const HI = 200 * gfx.view, FAR = 1600 * gfx.view; let n = 0, vegBuild = jump ? 1e9 : 3;
  for (const c of cells) {
    const d = Math.max(0, Math.hypot(c.x - px, c.z - pz) - BIG * 0.71), near = d < HI;
    for (const m of c.lo) n += show(m, !near && d < FAR);
    for (const s of c.subs) {
      const ds = Math.max(0, Math.hypot(s.x - px, s.z - pz) - VCH * 0.71);
      // detailed trees: built when you come close, freed when you've gone well past
      if (!s.hi && near && ds < HI && vegBuild > 0) { vegBuild--; s.hi = s.mk(); }
      if (s.hi && ds > HI + 300) { for (const m of s.hi) { WG.remove(m); m.dispose(); } s.hi = null; }
      const hi = near && ds < HI && !!s.hi;
      if (s.hi) for (const m of s.hi) { n += show(m, hi); m.castShadow = hi && ds < 60; } // only nearby trees need to cast shadows
      for (const m of s.lo) n += show(m, near && !hi);
    }
  }
  for (const s of small) { const d = Math.max(0, Math.hypot(s.x - px, s.z - pz) - s.size * 0.71); n += show(s.m, d < s.range * gfx.view); s.m.castShadow = s.shadow && d < 60; }
  n += updateRealVeg(px, pz, gfx.view, performance.now() / 1000); if (HUGE) updateCity(px, pz, gfx.view);
  lodStats.veg = n;
  for (const b of pchunks) b.m.visible = Math.hypot(b.x - px, b.z - pz) < 3200;
}

// ---------- grass
export const wind = { value: 0 };
const grassAmb = { value: new THREE.Color(0, 0, 0) }; // the sky's fill light for grass (it doesn't take the sky lighting itself)
const grassMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
grassMat.onBeforeCompile = sh => {
  sh.uniforms.uTime = wind; sh.uniforms.uAmb = grassAmb;
  sh.fragmentShader = 'uniform vec3 uAmb;\n' + sh.fragmentShader.replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n  reflectedLight.indirectDiffuse += uAmb * diffuseColor.rgb;');
  sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
    #ifdef USE_INSTANCING
      vec2 ip = instanceMatrix[3].xz;
    #else
      vec2 ip = vec2(0.);
    #endif
    float sw = sin(uTime*1.6 + ip.x*0.13 + ip.y*0.09)*0.6 + sin(uTime*3.1 + ip.x*0.37)*0.25;
    transformed.x += sw * position.y * 0.16; transformed.z += sw * position.y * 0.08;`);
};
function grassGeo() {
  const parts = [];
  const NB = 11;
  for (let b = 0; b < NB; b++) {
    const a = b / NB * Math.PI * 2 + b * 2.3, r = 0.04 + (b % 4) * 0.06, h = 0.16 + ((b * 7) % 5) * 0.05, w = 0.016 + (b % 3) * 0.006;
    const g = new THREE.BufferGeometry();
    const x = Math.cos(a) * r, z = Math.sin(a) * r, lx = Math.cos(a + 1.57) * w, lz = Math.sin(a + 1.57) * w;
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([x - lx, 0, z - lz, x + lx, 0, z + lz, x * 2.2 + Math.cos(a) * 0.05, h, z * 2.2 + Math.sin(a) * 0.05]), 3));
    const lo = new THREE.Color(0x3a4a20), hi = new THREE.Color([0x9aa056, 0x8c9a4c, 0xa8a45e, 0x7e9446][b % 4]);
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array([lo.r, lo.g, lo.b, lo.r, lo.g, lo.b, hi.r, hi.g, hi.b]), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0]), 3));
    parts.push(g);
  }
  return mergeGeometries(parts);
}
const GCH = 32, grassChunks = new Map(); let gGeo = null;
function makeGrassChunk(ci, cj) {
  const r = rng(ci * 7919 + cj * 104729 + 17), list = [], x0 = ci * GCH, z0 = cj * GCH;
  const tries = Math.round(3600 * gfx.grassDensity);
  for (let k = 0; k < tries; k++) {
    const x = x0 + r() * GCH, z = z0 + r() * GCH, h = heightAt(x, z);
    if (Math.abs(x) > PLAYX + 30 || Math.abs(z) > PLAYZ + 30 || h < WATER + 0.25 || inCrater(x, z) || onLane(x, z, 1)) continue;
    if (normalAt(x, z).y < 0.84 || roadDist(x, z) < 0.5) continue;
    if (r() > grassCover(x, z)) continue;
    list.push([x, h, z, 0.7 + r() * 0.8, r() * 6.28, r()]);
  }
  if (!list.length) return null;
  const m = new THREE.InstancedMesh(gGeo, grassMat, list.length), o = new THREE.Object3D(), c = new THREE.Color();
  list.forEach((g, i) => { o.position.set(g[0], g[1] - 0.02, g[2]); o.rotation.set(0, g[4], 0); o.scale.set(g[3], g[3] * (0.7 + g[5] * 0.9), g[3]); o.updateMatrix(); m.setMatrixAt(i, o.matrix); c.setRGB(0.85 + g[5] * 0.3, 0.9 + g[5] * 0.2, 0.75 + g[5] * 0.2); m.setColorAt(i, c); });
  m.computeBoundingSphere(); m.matrixAutoUpdate = false; WG.add(m); return m;
}
export function updateGrass(px, pz) {
  if (!gGeo) gGeo = grassGeo();
  const R = gfx.grassRadius, ci0 = Math.floor((px - R) / GCH), ci1 = Math.floor((px + R) / GCH), cj0 = Math.floor((pz - R) / GCH), cj1 = Math.floor((pz + R) / GCH);
  let made = 0;
  for (let i = ci0; i <= ci1; i++) for (let j = cj0; j <= cj1; j++) {
    const k = (i + 500) * 1000 + (j + 500);
    if (grassChunks.has(k)) continue;
    if (Math.hypot((i + 0.5) * GCH - px, (j + 0.5) * GCH - pz) > R + GCH * 0.7) continue;
    if (made++ > 0) continue; // one patch per frame so walking never hitches
    grassChunks.set(k, makeGrassChunk(i, j));
  }
  for (const [k, m] of grassChunks) {
    const i = Math.floor(k / 1000) - 500, j = k % 1000 - 500;
    if (Math.hypot((i + 0.5) * GCH - px, (j + 0.5) * GCH - pz) > R + GCH * 1.5) { if (m) { WG.remove(m); m.dispose(); } grassChunks.delete(k); }
  }
}
export function resetGrass() { for (const [, m] of grassChunks) if (m) { WG.remove(m); m.dispose(); } grassChunks.clear(); }

// ---------- props: merged per material and 256 m chunk so thousands of boxes stay cheap to draw
const propMats = new Map();
function propMat(color, mat) {
  const k = color + mat; let m = propMats.get(k);
  if (!m) propMats.set(k, m = detailize(new THREE.MeshStandardMaterial({ color, roughness: mat === 'steel' ? 0.55 : 0.92, metalness: mat === 'steel' ? 0.35 : 0, flatShading: true }), mat === 'steel' ? KIND.metal : KIND.mixed));
  return m;
}
const pchunks = [];
const batchMatte = detailize(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0, flatShading: true }), KIND.mixed);
const batchSteel = detailize(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.35, flatShading: true }), KIND.metal);
// one batch's geometry from its pieces, in order: three.js geometries, and box records (see buildProps)
function mergeBatch(parts, BOX) {
  const real = parts.find(g => !g.box);
  const names = real ? Object.keys(real.attributes) : ['position', 'normal', 'uv', 'color'];
  const size = { position: 3, normal: 3, uv: 2, color: 3 };
  for (const g of parts) if (!g.box && (Object.keys(g.attributes).length !== names.length || names.some(n => !g.attributes[n]))) {
    // pieces that don't line up: the general way, as before
    return mergeGeometries(parts.map(g => (g.box ? boxGeo(g, BOX) : g)));
  }
  let nv = 0; for (const g of parts) nv += g.attributes.position.count;
  const geo = new THREE.BufferGeometry(), out = {};
  for (const n of names) { const k = real ? real.attributes[n].itemSize : size[n]; out[n] = { k, a: new Float32Array(nv * k) }; }
  const P = BOX.attributes.position.array, N = BOX.attributes.normal.array, U = BOX.attributes.uv.array, bn = BOX.attributes.position.count;
  let v = 0;
  for (const g of parts) {
    if (g.box) {
      const { sx, sy, sz, tx, ty, tz, c } = g;
      for (let i = 0; i < bn; i++) {
        const o = (v + i) * 3, q = i * 3;
        if (out.position) { const a = out.position.a; a[o] = sx * P[q] + tx; a[o + 1] = sy * P[q + 1] + ty; a[o + 2] = sz * P[q + 2] + tz; }
        if (out.normal) { const a = out.normal.a; a[o] = N[q]; a[o + 1] = N[q + 1]; a[o + 2] = N[q + 2]; }
        if (out.color) { const a = out.color.a; a[o] = c[0]; a[o + 1] = c[1]; a[o + 2] = c[2]; }
        if (out.uv) { const a = out.uv.a; a[(v + i) * 2] = U[i * 2]; a[(v + i) * 2 + 1] = U[i * 2 + 1]; }
      }
      v += bn;
    } else {
      const n = g.attributes.position.count;
      for (const name of names) out[name].a.set(g.attributes[name].array, v * out[name].k);
      v += n;
    }
  }
  for (const n of names) geo.setAttribute(n, new THREE.BufferAttribute(out[n].a, out[n].k));
  return geo;
}
// a box record as a three.js geometry (only for the rare batch that has to be merged the general way)
function boxGeo(b, BOX) {
  const g = BOX.clone(), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setXYZ(i, b.sx * p.getX(i) + b.tx, b.sy * p.getY(i) + b.ty, b.sz * p.getZ(i) + b.tz);
  const a = new Float32Array(p.count * 3); for (let i = 0; i < p.count; i++) { a[i * 3] = b.c[0]; a[i * 3 + 1] = b.c[1]; a[i * 3 + 2] = b.c[2]; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}
export function buildProps() {
  if (STREAM) return;
  const groups = new Map(), unit = new THREE.BoxGeometry(1, 1, 1);
  const tint = (geo, color) => { const c = new THREE.Color(color), n = geo.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; } geo.setAttribute('color', new THREE.BufferAttribute(a, 3)); return geo; };
  // each prop remembers where its vertices sit in its batch, so a broken building's boxes can be hidden (destruct.js)
  const add0 = (key, geo, x, z, p) => { let g = groups.get(key); if (!g) groups.set(key, g = { geos: [], x: 0, z: 0, n: 0, nv: 0 }); g.geos.push(geo); g.x += x; g.z += z; g.n++;
    const n = geo.attributes.position.count; if (p?.bld) (p.vr ||= []).push({ g, off: g.nv, n }); g.nv += n; };
  // key "cx|cz|colour|mat" becomes one batch per chunk and surface; the colour goes into the vertices
  const add = (key, geo, x, z, p) => { const [a, b, color, mat] = key.split('|'); add0(`${a}|${b}|${mat === 'steel' ? 'steel' : 'matte'}`, tint(geo, +color), x, z, p); };
  // Plain boxes (nearly all props: 126,000 on Calder Basin) skip three.js geometry objects: each is a record of its size,
  // place and colour, written straight into its batch below. The vertices come out exactly as unit.clone()
  // .applyMatrix4().toNonIndexed() made them, so the batches are the same as before, only made several times faster.
  const BOX = unit.toNonIndexed(), cache = new Map();
  const rgb = color => { let v = cache.get(color); if (!v) { const c = new THREE.Color(+color); cache.set(color, v = [c.r, c.g, c.b]); } return v; };
  const addBox = (key, b, x, z, p) => {
    const [a, bz, color, mat] = key.split('|');
    const box = { box: true, sx: b.x1 - b.x0, sy: b.y1 - b.y0, sz: b.z1 - b.z0, tx: (b.x0 + b.x1) / 2, ty: (b.y0 + b.y1) / 2, tz: (b.z0 + b.z1) / 2, c: rgb(color), attributes: { position: { count: BOX.attributes.position.count } } };
    add0(`${a}|${bz}|${mat === 'steel' ? 'steel' : 'matte'}`, box, x, z, p);
  };
  for (const p of props) {
    if (p.hide) continue;
    if (p.roof) { const r = p.roof, g = roofGeo(r); add(`${Math.floor(r.x0 / 256)}|${Math.floor(r.z0 / 256)}|${p.color}|${p.mat}`, g, r.x0, r.z0, p);
      const e = gableGeo(r); add(`${Math.floor(r.x0 / 256)}|${Math.floor(r.z0 / 256)}|${r.wall}|concrete`, e, r.x0, r.z0, p); continue; }
    if (p.cyl) { const c = p.cyl, g = new THREE.CylinderGeometry(c.r, c.r * 1.05, c.h + 1, 14); g.translate(c.x, c.y + (c.h - 1) / 2, c.z); add(`${Math.floor(c.x / 256)}|${Math.floor(c.z / 256)}|${p.color}|${p.mat}`, g.toNonIndexed(), c.x, c.z); continue; }
    const b = p.b, cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2;
    addBox(`${Math.floor(cx / 256)}|${Math.floor(cz / 256)}|${p.color}|${p.mat}`, b, cx, cz, p);
  }
  if (HUGE) buildCityDraw(WG);
  for (const [k, g] of groups) {
    const [, , kind] = k.split('|');
    const m = new THREE.Mesh(mergeBatch(g.geos, BOX), kind === 'steel' ? batchSteel : batchMatte);
    m.castShadow = true; m.receiveShadow = true; m.matrixAutoUpdate = false; WG.add(m); g.m = m; g.geos = null;
    pchunks.push({ m, x: g.x / g.n, z: g.z / g.n });
  }
  // range targets and signs
  const postMat = propMat(0x4a3a2a, 'wood');
  const plateMat = new THREE.MeshStandardMaterial({ color: 0xd9dcd6, roughness: 0.5, metalness: 0.3, flatShading: true });
  for (const t of targets) {
    const post = new THREE.Mesh(unit, postMat); post.scale.set(0.12, 0.9 + t.h + 0.25, 0.12); post.position.set(t.x + 0.12, t.y - 0.9 + (0.9 + t.h + 0.25) / 2, t.z); WG.add(post);
    const pivot = new THREE.Group(); pivot.position.set(t.x, t.y + t.h + 0.15, t.z);
    const plate = new THREE.Mesh(silhouette(t.w, t.h), plateMat); plate.position.y = -0.15; plate.castShadow = true;
    pivot.add(plate); WG.add(pivot); t.mesh = pivot; t.plate = plate;
  }
  for (const s of signs) {
    const cv = document.createElement('canvas'); cv.width = 256; cv.height = 128; const x = cv.getContext('2d');
    x.fillStyle = '#e8e0c8'; x.fillRect(0, 0, 256, 128); x.fillStyle = '#2a2a22'; x.font = 'bold 72px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(s.text, 128, 68);
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    const board = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.8), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9 }));
    board.position.set(s.x, s.y + 1.3, s.z); board.rotation.y = -Math.PI / 2; WG.add(board);
  }
}
// hide (or show again) props drawn in the batches: their vertices fold to a point, so nothing is drawn there
export function hideProps(list, on = true) {
  const touched = new Set();
  for (const p of list) for (const r of p.vr || []) {
    const a = r.g.m?.geometry.attributes.position; if (!a) continue;
    if (on) { if (r.save) continue; r.save = a.array.slice(r.off * 3, (r.off + r.n) * 3); const x = r.save[0], y = r.save[1], z = r.save[2]; for (let k = r.off * 3; k < (r.off + r.n) * 3; k += 3) { a.array[k] = x; a.array[k + 1] = y; a.array[k + 2] = z; } }
    else { if (!r.save) continue; a.array.set(r.save, r.off * 3); r.save = null; }
    if (a.addUpdateRange) a.addUpdateRange(r.off * 3, r.n * 3); touched.add(a);
  }
  for (const a of touched) a.needsUpdate = true;
}
export { batchMatte, batchSteel, roofGeo, gableGeo, WG, GEO, vegMat, terrainMat };
// pitched roof: two sloped planes along the ridge, and the triangular gable ends in wall colour
function tri(pos) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals(); g.setAttribute('uv', new THREE.Float32BufferAttribute(new Array(pos.length / 3 * 2).fill(0), 2)); return g; }
function roofGeo(r) {
  const { x0, x1, z0, z1, y, h, along } = r, t = 0.12, p = [];
  const quad = (a, b, c, d) => p.push(...a, ...b, ...c, ...a, ...c, ...d, ...a, ...c, ...b, ...a, ...d, ...c);
  if (along) { const zm = (z0 + z1) / 2; quad([x0, y, z0], [x1, y, z0], [x1, y + h, zm], [x0, y + h, zm]); quad([x0, y, z1], [x0, y + h, zm], [x1, y + h, zm], [x1, y, z1]);
    quad([x0, y - t, z0], [x1, y - t, z0], [x1, y, z0], [x0, y, z0]); quad([x0, y - t, z1], [x1, y - t, z1], [x1, y, z1], [x0, y, z1]); }
  else { const xm = (x0 + x1) / 2; quad([x0, y, z0], [xm, y + h, z0], [xm, y + h, z1], [x0, y, z1]); quad([x1, y, z0], [x1, y, z1], [xm, y + h, z1], [xm, y + h, z0]);
    quad([x0, y - t, z0], [x0, y - t, z1], [x0, y, z1], [x0, y, z0]); quad([x1, y - t, z0], [x1, y - t, z1], [x1, y, z1], [x1, y, z0]); }
  return tri(p);
}
function gableGeo(r) {
  const { x0, x1, z0, z1, y, h, along } = r, i = 0.4, p = [];
  if (along) { const zm = (z0 + z1) / 2; for (const x of [x0 + i, x1 - i]) p.push(x, y, z0 + i, x, y, z1 - i, x, y + h - 0.1, zm, x, y, z0 + i, x, y + h - 0.1, zm, x, y, z1 - i); }
  else { const xm = (x0 + x1) / 2; for (const z of [z0 + i, z1 - i]) p.push(x0 + i, y, z, x1 - i, y, z, xm, y + h - 0.1, z, x0 + i, y, z, xm, y + h - 0.1, z, x1 - i, y, z); }
  return tri(p);
}
function silhouette(w, h) {
  const s = new THREE.Shape(), hw = w / 2, hh = h, head = w * 0.28;
  s.moveTo(-hw, -hh); s.lineTo(hw, -hh); s.lineTo(hw, -hh * 0.35); s.lineTo(head * 0.9, -hh * 0.25); s.lineTo(head, 0);
  s.lineTo(-head, 0); s.lineTo(-head * 0.9, -hh * 0.25); s.lineTo(-hw, -hh * 0.35); s.lineTo(-hw, -hh);
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.03, bevelEnabled: false }); g.translate(0, 0, -0.015); g.rotateY(Math.PI / 2); return g;
}
const hitMat = new THREE.MeshStandardMaterial({ color: 0xff8a3a, emissive: 0xc04010, emissiveIntensity: 0.6, roughness: 0.5 });
export function updateTargets(dt) {
  for (const t of targets) {
    if (!t.mesh) continue;
    t.swingV += (-t.swing * 40 - t.swingV * 2.2) * dt; t.swing += t.swingV * dt; t.mesh.rotation.z = t.swing;
    if (t.flash > 0) { t.flash -= dt; t.plate.material = t.flash > 0 ? hitMat : t.plate.userData.base || t.plate.material; }
  }
}
export function hitTarget(t, power = 1) { t.swingV += 5 * power; t.hits++; if (!t.plate.userData.base) t.plate.userData.base = t.plate.material; t.flash = 0.25; }

// free the current map's terrain, trees, buildings and signs (shared materials stay)
export function disposeWorld() {
  resetGrass(); disposeRealVeg(); disposeCity(); clearStream(); disposeReach();
  WG.traverse(o => { if (o.geometry && !o.geometry.userData?.keep) o.geometry.dispose(); if (o.isInstancedMesh) o.dispose(); if (o.material?.map) { o.material.map.dispose(); o.material.dispose(); } });
  WG.clear();
  tchunks.length = 0; cells.length = 0; small.length = 0; pchunks.length = 0; COLS = null; lodX = lodZ = 1e9;
}
