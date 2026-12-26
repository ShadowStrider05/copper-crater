// Screen effects (Graphics Medium and up): the world is drawn into an offscreen picture first, then shading in corners
// and under things (ambient occlusion, from the depth of each pixel), a glow round very bright things (bloom), the
// film-style tone curve and a colour grade, a soft vignette and (Ultra) a fine grain and sharpening are put on top.
// Low draws straight to the screen as before.
import * as THREE from 'three';

export const POST = { on: false, ao: 0, bloom: true, samples: 0, grain: false, sharpen: false, shafts: false };
const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
const qScene = new THREE.Scene(); qScene.add(quad);
const qCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
quad.frustumCulled = false;
const VS = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`;
// one broken pixel (not a number, or too bright to store) in the world's picture must not spread: the glow and the sun
// rays blur it over a big area, which drew as a huge black octagon and a trail of black squares behind rockets.
// ccFin() reads a colour and turns a broken one into black, and caps the rest
const SAFE = `
#if __VERSION__ >= 300
  bool ccBad(float v){ return (floatBitsToUint(v) & 0x7f800000u) == 0x7f800000u; }
#else
  bool ccBad(float v){ return !(v > -1e30 && v < 1e30); }
#endif
  vec3 ccFin(vec3 c){ return (ccBad(c.r) || ccBad(c.g) || ccBad(c.b)) ? vec3(0.) : clamp(c, 0., 16000.); }
`;
const mat = (fs, uniforms, defines = {}) => new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: fs, uniforms, defines, depthTest: false, depthWrite: false, toneMapped: false });
function blit(renderer, m, target) { quad.material = m; renderer.setRenderTarget(target); renderer.render(qScene, qCam); }

let W = 0, H = 0, rtW = null, rtAO = null, rtAOb = null, blm = [], rtSh = null;
const HF = globalThis.__ccPostFloat ? THREE.FloatType : THREE.HalfFloatType;
function makeTargets(w, h) {
  dispose(); W = w; H = h;
  rtW = new THREE.WebGLRenderTarget(w, h, { type: HF, samples: POST.samples, depthBuffer: true });
  if (!globalThis.__ccPostFloat) rtW.depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
  const aw = POST.ao > 1 ? w : w >> 1, ah = POST.ao > 1 ? h : h >> 1;
  if (POST.ao) { rtAO = new THREE.WebGLRenderTarget(aw, ah, { type: THREE.UnsignedByteType, depthBuffer: false }); rtAOb = rtAO.clone(); }
  // bloom: a chain of ever smaller copies, blurred on the way down and added back up
  let bw = w >> 1, bh = h >> 1;
  for (let i = 0; i < 5 && bw > 4 && bh > 4; i++, bw >>= 1, bh >>= 1) blm.push(new THREE.WebGLRenderTarget(bw, bh, { type: HF, depthBuffer: false }));
  rtSh = new THREE.WebGLRenderTarget(Math.max(4, w >> 2), Math.max(4, h >> 2), { type: HF, depthBuffer: false });
}
function dispose() { rtW?.depthTexture?.dispose(); rtW?.dispose(); rtAO?.dispose(); rtAOb?.dispose(); for (const r of blm) r.dispose(); rtSh?.dispose(); rtW = rtAO = rtAOb = rtSh = null; blm = []; }

// ---------------------------------------------------------------- ambient occlusion (from depth alone)
const aoMat = mat(`
  varying vec2 vUv; uniform sampler2D tDepth; uniform mat4 projInv; uniform vec2 texel; uniform float radius, fade, near, far;
  vec3 viewPos(vec2 uv){ float d = texture2D(tDepth, uv).x; vec4 p = projInv * vec4(vec3(uv, d) * 2. - 1., 1.); return p.xyz / p.w; }
  float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
  void main(){
    float d = texture2D(tDepth, vUv).x;
    if (d >= 0.99999) { gl_FragColor = vec4(1.); return; }
    vec3 P = viewPos(vUv);
    float dist = -P.z;
    if (dist > fade) { gl_FragColor = vec4(1.); return; }
    // the surface's facing, from the pixels either side (the nearer of each pair, so edges don't smear)
    vec3 px = viewPos(vUv + vec2(texel.x, 0.)) - P, nx = P - viewPos(vUv - vec2(texel.x, 0.));
    vec3 py = viewPos(vUv + vec2(0., texel.y)) - P, ny = P - viewPos(vUv - vec2(0., texel.y));
    vec3 N = normalize(cross(abs(px.z) < abs(nx.z) ? px : nx, abs(py.z) < abs(ny.z) ? py : ny));
    float r = min(radius / (dist * projInv[1][1] * 2.), 0.08); // the world radius as a share of the screen's height
    float a0 = hash(gl_FragCoord.xy) * 6.2832, occ = 0.;
    const int N_S = SAMPLES;
    for (int i = 0; i < N_S; i++) {
      float t = (float(i) + 0.5) / float(N_S), a = a0 + float(i) * 2.399963;
      vec2 o = vec2(cos(a), sin(a)) * r * t;
      vec3 v = viewPos(vUv + o * vec2(texel.x / texel.y, 1.)) - P;
      float vv = dot(v, v), vn = dot(v, N);
      occ += max(0., vn - 0.02 * dist) / (vv + 0.05) * (1. - smoothstep(radius * radius * 0.5, radius * radius * 2., vv));
    }
    occ = clamp(1. - occ * 2.4 / float(N_S), 0., 1.);
    gl_FragColor = vec4(vec3(mix(occ, 1., smoothstep(fade * 0.5, fade, dist))), 1.);
  }`, { tDepth: { value: null }, projInv: { value: new THREE.Matrix4() }, texel: { value: new THREE.Vector2() }, radius: { value: 1.4 }, fade: { value: 160 }, near: { value: 0.1 }, far: { value: 1000 } }, { SAMPLES: 10 });
// a blur that keeps to one surface (it skips pixels at a different depth)
const aoBlur = mat(`
  varying vec2 vUv; uniform sampler2D tAO, tDepth; uniform vec2 dir; uniform float near, far;
  float lin(float d){ return near * far / (far - d * (far - near)); }
  void main(){
    float z = lin(texture2D(tDepth, vUv).x), s = 0., w = 0.;
    for (int i = -3; i <= 3; i++) {
      vec2 uv = vUv + dir * float(i);
      float zz = lin(texture2D(tDepth, uv).x), k = exp(-abs(zz - z) / (0.03 * z + 0.05)) * (1. - abs(float(i)) / 4.5);
      s += texture2D(tAO, uv).x * k; w += k;
    }
    gl_FragColor = vec4(vec3(s / max(w, 1e-4)), 1.);
  }`, { tAO: { value: null }, tDepth: { value: null }, dir: { value: new THREE.Vector2() }, near: { value: 0.1 }, far: { value: 1000 } });

const applyAO = mat(`varying vec2 vUv; uniform sampler2D tAO; void main(){ gl_FragColor = vec4(texture2D(tAO, vUv).xxx, 1.); }`, { tAO: { value: null } });
applyAO.blending = THREE.CustomBlending; applyAO.blendSrc = THREE.ZeroFactor; applyAO.blendDst = THREE.SrcColorFactor; applyAO.transparent = true;

// ---------------------------------------------------------------- bloom
const bright = mat(`
  varying vec2 vUv; uniform sampler2D tex; uniform vec2 texel; uniform float thresh;${SAFE}
  void main(){
    vec3 c = (ccFin(texture2D(tex, vUv + texel * vec2(-1., -1.)).rgb) + ccFin(texture2D(tex, vUv + texel * vec2(1., -1.)).rgb)
            + ccFin(texture2D(tex, vUv + texel * vec2(-1., 1.)).rgb) + ccFin(texture2D(tex, vUv + texel * vec2(1., 1.)).rgb)) * 0.25;
    float l = max(c.r, max(c.g, c.b));
    gl_FragColor = vec4(min(c * max(l - thresh, 0.) / max(l, 1e-4), vec3(2000.)), 1.);
  }`, { tex: { value: null }, texel: { value: new THREE.Vector2() }, thresh: { value: 1.6 } });
const down = mat(`
  varying vec2 vUv; uniform sampler2D tex; uniform vec2 texel;
  void main(){ vec3 c = texture2D(tex, vUv).rgb * 4.;
    c += texture2D(tex, vUv + texel * vec2(-1., -1.)).rgb + texture2D(tex, vUv + texel * vec2(1., -1.)).rgb + texture2D(tex, vUv + texel * vec2(-1., 1.)).rgb + texture2D(tex, vUv + texel * vec2(1., 1.)).rgb;
    gl_FragColor = vec4(c / 8., 1.); }`, { tex: { value: null }, texel: { value: new THREE.Vector2() } });
const up = mat(`
  varying vec2 vUv; uniform sampler2D tex; uniform vec2 texel;
  void main(){ vec3 c = texture2D(tex, vUv + texel * vec2(-2., 0.)).rgb + texture2D(tex, vUv + texel * vec2(2., 0.)).rgb + texture2D(tex, vUv + texel * vec2(0., -2.)).rgb + texture2D(tex, vUv + texel * vec2(0., 2.)).rgb;
    c += (texture2D(tex, vUv + texel * vec2(-1., 1.)).rgb + texture2D(tex, vUv + texel * vec2(1., 1.)).rgb + texture2D(tex, vUv + texel * vec2(-1., -1.)).rgb + texture2D(tex, vUv + texel * vec2(1., -1.)).rgb) * 2.;
    gl_FragColor = vec4(c / 12., 1.); }`, { tex: { value: null }, texel: { value: new THREE.Vector2() } });
up.blending = THREE.AdditiveBlending; up.transparent = true;

// ---------------------------------------------------------------- light shafts: the bright sky round the sun smeared out from
// the sun across the picture, so where ridges, trees or buildings block it, beams of light and shadow fan out through the haze
const shaftMat = mat(`
  varying vec2 vUv; uniform sampler2D tex; uniform vec2 sunUV; uniform float aspect;${SAFE}
  float hs(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
  void main(){
    vec2 d = (sunUV - vUv) / 40.; vec2 uv = vUv + d * hs(gl_FragCoord.xy); vec3 s = vec3(0.); float w = 1.;
    for (int i = 0; i < 40; i++) {
      vec3 c = min(ccFin(texture2D(tex, uv).rgb), vec3(60.)); float l = max(c.r, max(c.g, c.b));
      s += c * smoothstep(1.05, 2.2, l) * w; w *= 0.965; uv += d;
    }
    vec2 q = (vUv - sunUV) * vec2(aspect, 1.);
    gl_FragColor = vec4(s / 40. * exp(-length(q) * 1.6), 1.);
  }`, { tex: { value: null }, sunUV: { value: new THREE.Vector2() }, aspect: { value: 1 } });
const SUN = { uv: new THREE.Vector2(), vis: 0 }, _sp = new THREE.Vector3();
// where the sun is on the screen this frame (and how much it is in view): call before postEnd
export function postSun(camera, dir) {
  _sp.copy(dir).add(camera.position).project(camera); // a point along the sun's direction, as seen by the camera
  const inFront = _sp.z < 1 && _sp.z > -1 ? 1 : 0, off = Math.max(Math.abs(_sp.x), Math.abs(_sp.y));
  SUN.uv.set(_sp.x * 0.5 + 0.5, _sp.y * 0.5 + 0.5); SUN.vis = inFront * Math.max(0, Math.min(1, (2.2 - off) / 1.2));
}

// ---------------------------------------------------------------- the last step: tone curve, grade, vignette, grain
const finalMat = mat(`
  varying vec2 vUv; uniform sampler2D tex, tBloom, tShaft; uniform vec2 texel; uniform float exposure, bloomAmt, time, grain, sharpen, shaftAmt;
  vec3 RRTAndODTFit(vec3 v){ vec3 a = v * (v + 0.0245786) - 0.000090537; vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081; return a / b; }
  vec3 aces(vec3 c){
    const mat3 i = mat3(vec3(0.59719, 0.07600, 0.02840), vec3(0.35458, 0.90834, 0.13383), vec3(0.04823, 0.01566, 0.83777));
    const mat3 o = mat3(vec3(1.60475, -0.10208, -0.00327), vec3(-0.53108, 1.10813, -0.07276), vec3(-0.07367, -0.00605, 1.07602));
    c *= exposure / 0.6; c = i * c; c = RRTAndODTFit(c); c = o * c; return clamp(c, 0., 1.);
  }
  vec3 toSRGB(vec3 c){ return mix(c * 12.92, 1.055 * pow(c, vec3(1. / 2.4)) - 0.055, step(0.0031308, c)); }${SAFE}
  void main(){
    vec3 c0 = texture2D(tex, vUv).rgb;
    vec3 n = ccFin(texture2D(tex, vUv + vec2(texel.x, 0.)).rgb) + ccFin(texture2D(tex, vUv - vec2(texel.x, 0.)).rgb) + ccFin(texture2D(tex, vUv + vec2(0., texel.y)).rgb) + ccFin(texture2D(tex, vUv - vec2(0., texel.y)).rgb);
    // a broken pixel takes the colour of the ones round it
    vec3 c = (ccBad(c0.r) || ccBad(c0.g) || ccBad(c0.b)) ? n * 0.25 : ccFin(c0);
    if (sharpen > 0.) c = max(c + (c - n * 0.25) * sharpen, 0.); // a light sharpen, to win back what the edge smoothing softens
    c += ccFin(texture2D(tBloom, vUv).rgb) * bloomAmt + ccFin(texture2D(tShaft, vUv).rgb) * shaftAmt;
    c = aces(c);
    // grade: a little more contrast, slightly less colour, warm light and cool shade
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    c = mix(vec3(l), c, 0.95);
    c = mix(c, c * c * (3. - 2. * c), 0.3);
    c *= mix(vec3(0.95, 1.0, 1.06), vec3(1.04, 1.0, 0.94), smoothstep(0.1, 0.7, l));
    vec2 q = vUv - 0.5; c *= 1. - dot(q, q) * 0.45;
    c = toSRGB(clamp(c, 0., 1.));
    if (grain > 0.) c += (fract(sin(dot(gl_FragCoord.xy + time * 61., vec2(12.9898, 78.233))) * 43758.5453) - 0.5) * grain;
    gl_FragColor = vec4(c, 1.);
  }`, { tex: { value: null }, tBloom: { value: null }, texel: { value: new THREE.Vector2() }, exposure: { value: 1.05 }, bloomAmt: { value: 0.12 }, time: { value: 0 }, grain: { value: 0 }, sharpen: { value: 0 }, tShaft: { value: null }, shaftAmt: { value: 0 } });
const white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); white.needsUpdate = true;
const black = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1); black.needsUpdate = true;

// ---------------------------------------------------------------- what main.js calls each frame
const SZ = new THREE.Vector2();
let aoDone = false, active = false;
export const _test = { depth: null }; // the headless tests hand in the depth themselves (their WebGL has no depth pictures)
const depthTex = () => _test.depth || rtW.depthTexture;
export function setPost(q) {
  const was = JSON.stringify(POST);
  POST.on = q !== 'low'; POST.ao = q === 'ultra' ? 2 : q === 'high' ? 1 : 0;
  POST.samples = q === 'ultra' || q === 'high' ? 4 : q === 'med' ? 2 : 0; POST.grain = q === 'ultra'; POST.sharpen = q !== 'low'; POST.shafts = q === 'ultra' || q === 'high';
  if (JSON.stringify(POST) !== was) { dispose(); W = H = 0; }
}
// start of a frame: draw into the offscreen picture (or straight to the screen on Low)
export function postBegin(renderer) {
  aoDone = false;
  if (!POST.on || !renderer.capabilities.isWebGL2 && !globalThis.__ccPostFloat) { renderer.setRenderTarget(null); return false; } // old WebGL 1 browsers: straight to the screen
  const s = renderer.getDrawingBufferSize(SZ);
  if (s.x !== W || s.y !== H || !rtW) makeTargets(s.x, s.y);
  renderer.setRenderTarget(rtW); active = true; return true;
}
// after the world, before the gun: work out the shading from the world's depth (skipped when the camera is high, where the
// world is drawn in two parts)
export function postAO(renderer, camera, split) {
  if (!active || !POST.ao || split) return;
  const u = aoMat.uniforms; u.tDepth.value = depthTex(); u.projInv.value.copy(camera.projectionMatrixInverse);
  u.texel.value.set(1 / rtAO.width, 1 / rtAO.height); aoMat.defines.SAMPLES = POST.ao > 1 ? 14 : 10;
  blit(renderer, aoMat, rtAO);
  const b = aoBlur.uniforms; b.tDepth.value = depthTex(); b.near.value = camera.near; b.far.value = camera.far;
  b.tAO.value = rtAO.texture; b.dir.value.set(1 / rtAO.width, 0); blit(renderer, aoBlur, rtAOb);
  b.tAO.value = rtAOb.texture; b.dir.value.set(0, 1 / rtAO.height); blit(renderer, aoBlur, rtAO);
  // darken the world's picture by it now, before the gun in your hands is drawn over it
  _test.rtAO = rtAO; applyAO.uniforms.tAO.value = rtAO.texture; const ac = renderer.autoClear; renderer.autoClear = false; blit(renderer, applyAO, rtW); renderer.autoClear = ac; aoDone = true;
}
// end of the frame: bloom, then the tone curve and grade onto the screen
export function postEnd(renderer, time) {
  if (!active) return;
  active = false;
  const src = rtW.texture;
  if (POST.bloom && blm.length) {
    const ac = renderer.autoClear; renderer.autoClear = true;
    bright.uniforms.tex.value = src; bright.uniforms.texel.value.set(1 / W, 1 / H); blit(renderer, bright, blm[0]);
    for (let i = 1; i < blm.length; i++) { down.uniforms.tex.value = blm[i - 1].texture; down.uniforms.texel.value.set(1 / blm[i - 1].width, 1 / blm[i - 1].height); blit(renderer, down, blm[i]); }
    renderer.autoClear = false;
    for (let i = blm.length - 1; i > 0; i--) { up.uniforms.tex.value = blm[i].texture; up.uniforms.texel.value.set(1 / blm[i].width, 1 / blm[i].height); blit(renderer, up, blm[i - 1]); }
    renderer.autoClear = ac;
  }
  let shaft = 0;
  if (POST.shafts && SUN.vis > 0.01 && rtSh) {
    const sm = shaftMat.uniforms; sm.tex.value = src; sm.sunUV.value.copy(SUN.uv); sm.aspect.value = W / H;
    const ac = renderer.autoClear; renderer.autoClear = true; blit(renderer, shaftMat, rtSh); renderer.autoClear = ac; shaft = SUN.vis * 0.55;
  }
  const f = finalMat.uniforms;
  f.tex.value = src; f.tShaft.value = shaft ? rtSh.texture : black; f.shaftAmt.value = shaft;
  f.tBloom.value = POST.bloom && blm.length ? blm[0].texture : black; f.texel.value.set(1 / W, 1 / H);
  f.exposure.value = renderer.toneMappingExposure; f.time.value = time % 100; f.grain.value = POST.grain ? 0.018 : 0; f.sharpen.value = POST.sharpen ? 0.12 : 0;
  blit(renderer, finalMat, null);
}
