// Surface detail (Graphics Medium and up): the plain colours of the ground, roads, walls and metal get a close-up
// texture laid over them, worked out in tools/maketex.mjs: grass, soil, rock, asphalt, paving, plaster, brick and metal.
// It's projected from the world's three axes (so nothing needs texture co-ordinates), keeps each surface's own colour
// (the picture only lightens, darkens and tilts it), and fades out with distance so far away there's no repeating pattern.
// Which texture a pixel gets comes from the material's kind and, for mixed meshes, from which way it faces and its colour.
import * as THREE from 'three';

export const DETAIL = { on: { value: 0 }, far: { value: 160 }, A: { value: null }, N: { value: null } };
let loading = false;
export function setDetail(q) {
  DETAIL.far.value = q === 'ultra' ? 240 : q === 'high' ? 180 : 120;
  const want = q !== 'low';
  if (want && !DETAIL.A.value && !loading) {
    loading = true;
    const ld = new THREE.TextureLoader(), ok = () => { if (DETAIL.A.value?.image && DETAIL.N.value?.image) DETAIL.on.value = 1; };
    const prep = t => { t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.anisotropy = 8; t.colorSpace = THREE.NoColorSpace; return t; };
    DETAIL.A.value = prep(ld.load('tex/detail-a.webp?2', ok)); DETAIL.N.value = prep(ld.load('tex/detail-n.webp', ok));
  }
  DETAIL.on.value = want && DETAIL.A.value?.image && DETAIL.N.value?.image ? 1 : 0;
}
export function setDetailTextures(a, n) { DETAIL.A.value = a; DETAIL.N.value = n; DETAIL.on.value = 1; } // the headless tests

// kinds: 0 mixed (works it out per pixel), 1 land, 2 road and paving, 3 building, 4 metal, 5 rock, 6 a building that
// paints its own bricks and panels (it only gets a fine grain and bumps), 7 a gun in your hands (metal or polymer, laid
// on the gun itself so it doesn't slide as the gun sways)
export const KIND = { mixed: 0, land: 1, road: 2, wall: 3, metal: 4, rock: 5, grain: 6, gun: 7 };
const GLSL = `
uniform sampler2D ccDA, ccDN; uniform float ccOn, ccFar;
varying vec3 ccWP;
varying vec3 ccON;
// one tile of the atlas (4 x 2 tiles of 512 px: 448 px of surface inside a 32 px border), sampled with the slope of the
// unwrapped position so its smaller copies are picked right across the wrap
vec4 ccTile(sampler2D t, vec2 uv, float k) {
  vec2 cell = vec2(mod(k, 4.), floor(k / 4.)), sz = vec2(448. / 2048., 448. / 1024.);
  vec2 a = (cell * 512. + 32.) / vec2(2048., 1024.) + fract(uv) * sz;
  #if __VERSION__ >= 300
    return textureGrad(t, a, dFdx(uv) * sz, dFdy(uv) * sz);
  #else
    return texture2DGradEXT(t, a, dFdx(uv) * sz, dFdy(uv) * sz);
  #endif
}
// metres covered by one tile of each surface
float ccScale(float k) { return k < 0.5 ? 2.6 : k < 1.5 ? 3.0 : k < 2.5 ? 4.5 : k < 3.5 ? 3.2 : k < 4.5 ? 3.0 : k < 5.5 ? 2.8 : k < 6.5 ? 1.7 : 2.2; }
// sample a surface three ways (along x, y and z) and blend by which way the face points; returns the colour change
// (rgb, about 1) with height in a, and adds the surface's tilt in world space to nw
void ccTri(float k, vec3 p, vec3 n, vec3 w, inout vec4 col, inout vec4 nrm, inout vec3 nw, float amt) {
  float s = 1. / ccScale(k);
  vec4 ax = vec4(0.5), ay = vec4(0.5), az = vec4(0.5), nx = vec4(0.5, 0.5, 0.5, 1.), ny = nx, nz = nx;
  if (w.x > 0.02) { ax = ccTile(ccDA, p.zy * s, k); nx = ccTile(ccDN, p.zy * s, k); }
  if (w.y > 0.02) { ay = ccTile(ccDA, p.xz * s, k); ny = ccTile(ccDN, p.xz * s, k); }
  if (w.z > 0.02) { az = ccTile(ccDA, p.xy * s, k); nz = ccTile(ccDN, p.xy * s, k); }
  vec4 c = ax * w.x + ay * w.y + az * w.z, m = nx * w.x + ny * w.y + nz * w.z;
  col += c * amt; nrm += m * amt;
  vec2 tx = (nx.xy - 0.5) * 2., ty = (ny.xy - 0.5) * 2., tz = (nz.xy - 0.5) * 2.;
  nw += amt * (w.x * vec3(0., tx.y, tx.x) + w.y * vec3(ty.x, 0., ty.y) + w.z * vec3(tz.x, tz.y, 0.));
}
`;
// what the vertex colour and the face's direction say the surface is (returns two tiles and how much of the second)
const PICK = `
  vec3 ccN = normalize((vec4(normal, 0.) * viewMatrix).xyz); // the face's direction in the world
  vec3 bc = diffuseColor.rgb; float lum = dot(bc, vec3(0.3, 0.59, 0.11)), sat = max(bc.r, max(bc.g, bc.b)) - min(bc.r, min(bc.g, bc.b));
  float green = bc.g - max(bc.r, bc.b) * 0.92, red = bc.r - bc.g * 1.25;
  float k1 = 4., k2 = 4., mixk = 0.;
  #if CC_KIND == 1
    k1 = green > 0. ? 0. : 1.; k2 = 2.; mixk = smoothstep(0.62, 0.45, ccN.y);
    if (green > -0.04 && green < 0.02) { k2 = 1.; mixk = 0.5; if (ccN.y < 0.6) { k2 = 2.; mixk = smoothstep(0.62, 0.45, ccN.y); } }
  #elif CC_KIND == 2
    k1 = (lum < 0.09 && sat < 0.06) ? 3. : 4.; k2 = k1;
  #elif CC_KIND == 3
    k1 = abs(ccN.y) > 0.6 ? 4. : (red > 0.02 ? 6. : 5.); k2 = k1;
  #elif CC_KIND == 4
    k1 = 7.; k2 = 7.;
  #elif CC_KIND == 5
    k1 = 2.; k2 = 2.;
  #elif CC_KIND == 6
    k1 = abs(ccN.y) > 0.6 ? 4. : 5.; k2 = k1;
  #elif CC_KIND == 7
    k1 = metalnessFactor > 0.2 ? 7. : 5.; k2 = k1; ccN = normalize(ccON);
  #else
    if (metalnessFactor > 0.2) k1 = 7.;
    else if (ccN.y > 0.7) k1 = green > 0. ? 0. : (sat < 0.06 ? (lum < 0.09 ? 3. : 4.) : 1.);
    else k1 = red > 0.02 ? 6. : (sat < 0.05 ? 4. : 5.);
    k2 = k1;
  #endif
`;
export function detailize(mat, kind = 0, skip = '') { // skip: a float the material's own shader sets where it paints glass
  if (mat.userData.ccDetail) return mat;
  mat.userData.ccDetail = true;
  const prev = mat.onBeforeCompile, prevKey = mat.customProgramCacheKey;
  mat.extensions = { ...(mat.extensions || {}), derivatives: true, shaderTextureLOD: true };
  mat.onBeforeCompile = (sh, r) => {
    prev?.call(mat, sh, r);
    sh.uniforms.ccDA = DETAIL.A; sh.uniforms.ccDN = DETAIL.N; sh.uniforms.ccOn = DETAIL.on; sh.uniforms.ccFar = DETAIL.far;
    sh.defines = { ...(sh.defines || {}), CC_KIND: kind };
    sh.vertexShader = 'varying vec3 ccWP;\nvarying vec3 ccON;\n' + sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
  { vec4 ccP = vec4(transformed, 1.0);
    #ifdef USE_INSTANCING
      ccP = instanceMatrix * ccP;
    #endif
    ccWP = (modelMatrix * ccP).xyz;
    #if CC_KIND == 7
      ccWP = transformed * 7.; ccON = objectNormal;
    #endif
  }`);
    sh.fragmentShader = GLSL + sh.fragmentShader
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n  vec4 ccCol = vec4(1.), ccNrm = vec4(0.5, 0.5, 0.5, 1.); vec3 ccTilt = vec3(0.); float ccAmt = 0.;\n  if (ccOn > 0.5) {\n' + PICK + `
    float dist = CC_KIND == 7 ? 0. : length(ccWP - cameraPosition);
    ccAmt = (1. - smoothstep(ccFar * 0.55, ccFar, dist)) * (CC_KIND == 6 ? 0.5 : CC_KIND == 7 ? (k1 > 6.5 ? 0.6 : 0.35) : 1.);
    if (ccAmt > 0.01) {
      vec3 w = pow(abs(ccN), vec3(4.)); w /= w.x + w.y + w.z;
      vec4 c = vec4(0.), m = vec4(0.); vec3 t = vec3(0.);
      ccTri(k1, ccWP, ccN, w, c, m, t, 1. - mixk);
      if (mixk > 0.01) ccTri(k2, ccWP, ccN, w, c, m, t, mixk);
      ccCol = mix(vec4(1.), vec4(c.rgb * 2., c.a), ccAmt); ccNrm = mix(ccNrm, m, ccAmt); ccTilt = t * ccAmt;
    }
  }
  #if CC_KIND == 7
    // worn edges: where the surface turns sharply (the bevelled edges of each part) the finish is rubbed through, bare
    // metal showing on the metal parts and a paler scuff on the polymer
    if (ccOn > 0.5) {
      float ccE = smoothstep(0.06, 0.28, length(fwidth(normal))) * (0.75 + 0.5 * ccCol.r - 0.25);
      bool ccMetal = metalnessFactor > 0.2;
      diffuseColor.rgb = mix(diffuseColor.rgb, ccMetal ? vec3(0.36, 0.37, 0.38) : diffuseColor.rgb * 1.45 + 0.03, clamp(ccE, 0., 1.) * (ccMetal ? 0.6 : 0.4));
      roughnessFactor = mix(roughnessFactor, ccMetal ? 0.32 : roughnessFactor * 0.85, clamp(ccE, 0., 1.) * 0.7);
    }
  #endif
  float ccKeep = ${skip || '0.'};
  diffuseColor.rgb *= mix(ccCol.rgb, vec3(1.), ccKeep);
  roughnessFactor = mix(clamp(roughnessFactor * ccNrm.b * 2., 0.04, 1.), roughnessFactor, ccKeep);
  if (ccAmt > 0.01 && ccKeep < 0.5 && CC_KIND != 7) { vec3 nw = normalize((vec4(normal, 0.) * viewMatrix).xyz + ccTilt * 0.6); normal = normalize((viewMatrix * vec4(nw, 0.)).xyz); }`)
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n  reflectedLight.indirectDiffuse *= mix(1., ccNrm.a, 0.8); reflectedLight.indirectSpecular *= ccNrm.a;');
  };
  mat.customProgramCacheKey = () => (prevKey ? prevKey.call(mat) : '') + '|ccd' + kind + skip;
  mat.needsUpdate = true;
  return mat;
}
