// Sound. Gunshots are rendered sample by sample when the game starts, from the physics of a real shot:
// the blast wave (a Friedlander pressure pulse), the turbulent gas jet, the low "whump" of expanding gas,
// the supersonic crack of the bullet, and the action cycling. Each shot then plays through a real-time
// environment: echoes from the hills, buildings and treelines around you (measured from the map),
// a long outdoor tail, or a short room sound when you are indoors.
// Recorded sounds can replace any of this: put files in sfx/ and list them in sfx/manifest.json, e.g.
// { "shot_5.56": ["sfx/ar1.mp3", "sfx/ar2.mp3"], "far_5.56": ["sfx/ar_far.mp3"], "boom": ["sfx/boom.mp3"] }
import { heightAt } from './terrain.js';
import { segment } from './collide.js';

let natural = null, mic = null, roomTone = null, roomOutG = null, earsLP = null, earsG = null, ringG = null, ringO = null;
let ctx = null, master = null, noiseBuf = null, verbOut = null, verbIn = null, roomIn = null, echoIn = null, crackBuf = null;
export const audio = { volume: 0.8, mic: false };
const samples = {}, rendered = new Map();
const taps = [];
let indoor = 0, envT = 0;

// ---------------- tiny DSP helpers (run once at start-up)
function rand(seed) { return () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 * 2 - 1; }; }
function biquad(x, type, f, q, sr) {
  const w = 2 * Math.PI * Math.min(f, sr * 0.45) / sr, cs = Math.cos(w), al = Math.sin(w) / (2 * q);
  let b0, b1, b2; const a0 = 1 + al, a1 = -2 * cs, a2 = 1 - al;
  if (type === 'lp') { b0 = (1 - cs) / 2; b1 = 1 - cs; b2 = b0; } else if (type === 'hp') { b0 = (1 + cs) / 2; b1 = -(1 + cs); b2 = b0; } else { b0 = al; b1 = 0; b2 = -al; }
  const y = new Float32Array(x.length); let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) { const v = (b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0; x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v; }
  return y;
}
// per calibre: blast pulse length (ms), turbulence band, gas whump pitch, decay, supersonic?
const CAL = {
  '5.56': { ts: 0.9, hi: 3400, low: 95, body: 0.09, sup: true, mech: 1 }, '5.45': { ts: 0.9, hi: 3200, low: 92, body: 0.09, sup: true, mech: 1 },
  '7.62': { ts: 1.3, hi: 2600, low: 76, body: 0.13, sup: true, mech: 1.2 }, '.338': { ts: 1.7, hi: 2200, low: 64, body: 0.17, sup: true, mech: 0.6 },
  '.50': { ts: 2.4, hi: 1700, low: 50, body: 0.24, sup: true, mech: 0.6 }, '5.7': { ts: 0.7, hi: 3600, low: 110, body: 0.07, sup: true, mech: 0.8 },
  '.45': { ts: 0.8, hi: 1900, low: 90, body: 0.08, sup: false, mech: 0.8 }, '9mm': { ts: 0.6, hi: 2700, low: 115, body: 0.06, sup: false, mech: 0.7 },
  '.357': { ts: 0.9, hi: 2500, low: 95, body: 0.1, sup: false, mech: 0.2 }, '7.62x39': { ts: 1.1, hi: 2800, low: 82, body: 0.115, sup: true, mech: 1.1 }, '.50 AE': { ts: 1.05, hi: 2100, low: 80, body: 0.13, sup: false, mech: 0.4 }, '12g': { ts: 1.6, hi: 1600, low: 68, body: 0.15, sup: false, mech: 0.9 },
};
function shotBuffer(cal, supp, far, variant) {
  const key = `${cal}|${supp}|${far}|${variant}`; let b = rendered.get(key); if (b) return b;
  const c = CAL[cal] || CAL['5.56'], sr = ctx.sampleRate, n = Math.floor(sr * (far ? 1.1 : 0.7)), r = rand(1 + variant * 7919 + cal.length * 31);
  const out = new Float32Array(n), noiseA = new Float32Array(n);
  for (let i = 0; i < n; i++) noiseA[i] = r();
  const ts = c.ts * 0.001 * (supp ? 2.2 : 1) * (0.9 + 0.2 * Math.abs(r()));
  // 1. blast wave: sharp positive pressure spike with a longer negative phase
  const A = far ? 0.55 : supp ? 0.28 : 1;
  for (let i = 0; i < Math.min(n, sr * ts * 8); i++) { const t = i / sr; out[i] += A * (1 - t / ts) * Math.exp(-1.6 * t / ts); }
  // 2. turbulent gas jet: band of noise with a very fast attack
  const hiN = biquad(noiseA, 'bp', c.hi * (supp ? 0.45 : 1), 0.7, sr), loN = biquad(noiseA, 'lp', 700, 0.7, sr);
  const dB = c.body * (supp ? 0.6 : 1) * (far ? 1.6 : 1);
  for (let i = 0; i < n; i++) {
    const t = i / sr, att = Math.min(1, t / 0.0003);
    out[i] += att * (hiN[i] * 1.5 * Math.exp(-t / (dB * 0.35)) * (far ? 0.25 : supp ? 0.35 : 1) + loN[i] * 0.9 * Math.exp(-t / dB) * (supp ? 0.4 : 1));
  }
  // 3. the whump of expanding gas
  let ph = 0;
  for (let i = 0; i < n; i++) { const t = i / sr, f = c.low * (0.55 + 1.3 * Math.exp(-t / 0.03)); ph += 2 * Math.PI * f / sr; out[i] += Math.sin(ph) * 0.75 * Math.exp(-t / (c.body * 0.7)) * (supp ? 0.45 : 1) * Math.min(1, t / 0.0015); }
  // 4. supersonic crack (an N-wave) and the action cycling
  if (c.sup && !far) { const nN = Math.floor(sr * 0.0012); for (let i = 0; i < nN; i++) out[i] += (1 - 2 * i / nN) * (supp ? 0.7 : 0.8); }
  if (!far && c.mech > 0) {
    const t0 = Math.floor(sr * (0.018 + Math.abs(r()) * 0.01)), m = c.mech * (supp ? 2.2 : 1);
    for (let i = t0; i < Math.min(n, t0 + sr * 0.05); i++) { const t = (i - t0) / sr; out[i] += m * 0.07 * (Math.sin(2 * Math.PI * 2350 * t) + 0.6 * Math.sin(2 * Math.PI * 3720 * t) + 0.5 * noiseA[i]) * Math.exp(-t / 0.006); }
    const t1 = t0 + Math.floor(sr * 0.045);
    for (let i = t1; i < Math.min(n, t1 + sr * 0.03); i++) { const t = (i - t1) / sr; out[i] += m * 0.05 * (Math.sin(2 * Math.PI * 1650 * t) + 0.5 * noiseA[i]) * Math.exp(-t / 0.005); }
  }
  // 5. far shots: the air eats the highs and the ground rolls the boom out
  let y = out;
  if (far) {
    y = biquad(biquad(out, 'lp', 1100, 0.7, sr), 'lp', 1400, 0.6, sr);
    const roll = biquad(noiseA, 'lp', 260, 0.7, sr);
    for (let i = 0; i < n; i++) { const t = i / sr; y[i] += roll[i] * 0.45 * Math.min(1, t / 0.02) * Math.exp(-t / 0.28); }
  } else y = biquad(out, 'hp', 28, 0.7, sr);
  // 6. saturate like a real recording, then normalise
  let peak = 0; for (let i = 0; i < n; i++) { y[i] = Math.tanh(y[i] * 1.6); peak = Math.max(peak, Math.abs(y[i])); }
  for (let i = 0; i < n; i++) y[i] *= 0.95 / (peak || 1);
  b = ctx.createBuffer(1, n, sr); b.getChannelData(0).set(y); rendered.set(key, b);
  return b;
}
function boomBuffer(variant, size = 1) {
  const key = `boom|${variant}|${size}`; let b = rendered.get(key); if (b) return b;
  const sr = ctx.sampleRate, n = Math.floor(sr * 2.4), r = rand(77 + variant), nz = new Float32Array(n);
  for (let i = 0; i < n; i++) nz[i] = r();
  const out = new Float32Array(n), ts = 0.006 * size;
  for (let i = 0; i < sr * ts * 8; i++) { const t = i / sr; out[i] += (1 - t / ts) * Math.exp(-1.4 * t / ts); }
  const lo = biquad(nz, 'lp', 220, 0.7, sr), mid = biquad(nz, 'bp', 900, 0.6, sr);
  let ph = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sr; ph += 2 * Math.PI * (40 + 50 * Math.exp(-t / 0.08)) / sr;
    out[i] += lo[i] * 1.4 * Math.min(1, t / 0.004) * Math.exp(-t / (0.35 * size)) + mid[i] * 0.6 * Math.exp(-t / 0.08) + Math.sin(ph) * 0.9 * Math.exp(-t / 0.25);
    if (t > 0.12 && Math.abs(nz[i]) > 0.9995) out[i] += nz[(i * 7) % n] * 0.3; // debris
  }
  let peak = 0; for (let i = 0; i < n; i++) { out[i] = Math.tanh(out[i] * 1.4); peak = Math.max(peak, Math.abs(out[i])); }
  for (let i = 0; i < n; i++) out[i] *= 0.95 / peak;
  b = ctx.createBuffer(1, n, sr); b.getChannelData(0).set(out); rendered.set(key, b); return b;
}
// open air: no hall reverb, just scattered reflections off ground, trees and far hills that thin out and darken
function outdoorIR() {
  const sr = ctx.sampleRate, n = Math.floor(sr * 3), b = ctx.createBuffer(2, n, sr);
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch), r = rand(41 + ch * 7);
    let t = 0.012;
    while (t < 2.9) {
      const amp = 0.55 * Math.exp(-t * 1.6) * (0.4 + 0.6 * Math.abs(r()));
      const len = Math.floor(sr * (0.004 + t * 0.012)), i0 = Math.floor(t * sr), cut = 0.5 * Math.exp(-t * 2.2) + 0.02;
      let lp = 0;
      for (let i = 0; i < len && i0 + i < n; i++) { lp += (r() - lp) * cut; d[i0 + i] += lp * amp * Math.exp(-i / (len * 0.35)); }
      t += 0.01 + t * 0.06 + Math.abs(r()) * (0.02 + t * 0.05);
    }
  }
  return b;
}
function makeIR(sec, decay, bright, early) {
  const sr = ctx.sampleRate, n = Math.floor(sr * sec), b = ctx.createBuffer(2, n, sr);
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch), r = rand(5 + ch * 99); let lp = 0;
    for (let i = 0; i < n; i++) {
      const t = i / sr, e = Math.exp(-t * decay) * Math.min(1, t / 0.008);
      lp += (r() - lp) * (0.04 + bright * Math.exp(-t * 3));
      d[i] = lp * e;
    }
    for (const [t, g] of early) { const i = Math.floor((t + (ch ? 0.003 : 0)) * sr); if (i < n) d[i] += g * (ch ? -1 : 1); }
  }
  return b;
}

export function initAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  // a slightly bigger output buffer (about 40 ms instead of the browser's 10 ms): with the game's graphics, streaming and
  // up to 200 soldiers keeping the computer busy, the smallest buffer is what makes sound crackle and drop out
  const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
  try { ctx = new AC({ latencyHint: 0.04 }); } catch { try { ctx = new AC(); } catch { return; } }
  const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -4; comp.knee.value = 8; comp.ratio.value = 3; comp.attack.value = 0.002; comp.release.value = 0.25;
  master = ctx.createGain(); master.gain.value = audio.volume;
  // two ways out: natural ears, or a small body-camera mic (thin low end, harsh presence, clips on loud shots)
  natural = ctx.createGain(); mic = ctx.createGain(); mic.gain.value = 0;
  const mhp = ctx.createBiquadFilter(); mhp.type = 'highpass'; mhp.frequency.value = 55; // low enough to keep the weight of shots and blasts
  const mpk = ctx.createBiquadFilter(); mpk.type = 'peaking'; mpk.frequency.value = 3200; mpk.Q.value = 0.9; mpk.gain.value = 4;
  const mlo = ctx.createBiquadFilter(); mlo.type = 'lowshelf'; mlo.frequency.value = 130; mlo.gain.value = 5;
  const mlp = ctx.createBiquadFilter(); mlp.type = 'lowpass'; mlp.frequency.value = 9500;
  const clip = ctx.createWaveShaper(); const cv = new Float32Array(1024); for (let i = 0; i < 1024; i++) { const x = i / 511.5 - 1; cv[i] = Math.tanh(x * 3.2) / Math.tanh(3.2); } clip.curve = cv; clip.oversample = '2x';
  const pre = ctx.createGain(); pre.gain.value = 1.6;
  // your ears: muffled and ringing after a blast or a hit to the head, silent when you're dead
  earsLP = ctx.createBiquadFilter(); earsLP.type = 'lowpass'; earsLP.frequency.value = 20000; earsLP.Q.value = 0.4;
  earsG = ctx.createGain();
  // overall tone: a touch less top, a bit more bottom
  const eqLo = ctx.createBiquadFilter(); eqLo.type = 'lowshelf'; eqLo.frequency.value = 130; eqLo.gain.value = 6;
  const eqHi = ctx.createBiquadFilter(); eqHi.type = 'highshelf'; eqHi.frequency.value = 5500; eqHi.gain.value = -3;
  master.connect(eqLo); eqLo.connect(eqHi); eqHi.connect(earsLP); earsLP.connect(earsG);
  ringO = ctx.createOscillator(); ringO.frequency.value = 4700; ringG = ctx.createGain(); ringG.gain.value = 0;
  const ringO2 = ctx.createOscillator(); ringO2.frequency.value = 4718; ringO.connect(ringG); ringO2.connect(ringG); ringG.connect(comp); ringO.start(); ringO2.start();
  earsG.connect(natural); natural.connect(comp);
  earsG.connect(pre); pre.connect(mhp); mhp.connect(mlo); mlo.connect(mpk); mpk.connect(clip); clip.connect(mlp); mlp.connect(mic); mic.connect(comp);
  // the last stage: a fast limiter that holds the peaks under full scale, then a gentle clip for anything it misses,
  // so a pile of blasts at once gets squeezed instead of breaking up
  const lim = ctx.createDynamicsCompressor(); lim.threshold.value = -3; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = 0.001; lim.release.value = 0.12;
  const soft = ctx.createWaveShaper(); const sc = new Float32Array(2049); for (let i = 0; i < sc.length; i++) { const x = i / 1024 - 1, a = Math.abs(x); sc[i] = Math.sign(x) * (a < 0.8 ? a : 0.8 + 0.19 * Math.tanh((a - 0.8) / 0.19)); } soft.curve = sc;
  comp.connect(lim); lim.connect(soft); soft.connect(ctx.destination); setMicStyle(audio.mic);
  watchState();
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const nd = noiseBuf.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
  crackBuf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.004), ctx.sampleRate);
  const cd = crackBuf.getChannelData(0), nN = Math.floor(ctx.sampleRate * 0.0015);
  for (let i = 0; i < cd.length; i++) cd[i] = i < nN ? 1 - 2 * i / nN : Math.exp(-(i - nN) / 20) * -0.2;
  // outdoor tail: long, dark, rolling
  const verb = ctx.createConvolver(); verb.buffer = outdoorIR();
  verbOut = ctx.createGain(); verbOut.gain.value = 0.6; verb.connect(verbOut); verbOut.connect(master);
  verbIn = ctx.createGain(); verbIn.connect(verb);
  // indoor room: short and bright
  const room = ctx.createConvolver(); room.buffer = makeIR(0.7, 7, 0.9, [[0.004, 0.6], [0.009, 0.45], [0.014, 0.35], [0.021, 0.25]]);
  const roomOut = ctx.createGain(); roomOut.gain.value = 1.1; roomTone = ctx.createBiquadFilter(); roomTone.type = 'lowpass'; roomTone.frequency.value = 8000;
  room.connect(roomTone); roomTone.connect(roomOut); roomOut.connect(master); roomOutG = roomOut;
  roomIn = ctx.createGain(); roomIn.gain.value = 0; roomIn.connect(room);
  // echoes off the terrain and buildings around the listener (updated as you move)
  echoIn = ctx.createGain();
  for (let k = 0; k < 4; k++) {
    const d = ctx.createDelay(4), f = ctx.createBiquadFilter(), g = ctx.createGain(), p = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    f.type = 'lowpass'; f.frequency.value = 1500; g.gain.value = 0; d.delayTime.value = 0.3;
    echoIn.connect(d); d.connect(f); f.connect(g); if (p) { g.connect(p); p.connect(master); p.connect(verbIn); } else g.connect(master);
    taps.push({ d, f, g, p });
  }
  wind();
  // pre-render the common shots so the first one plays instantly; the rest render on demand
  setTimeout(() => { for (const c of ['5.56', '5.45', '7.62', '9mm']) for (let v = 0; v < 3; v++) { shotBuffer(c, false, false, v); shotBuffer(c, false, true, v); } boomBuffer(0); }, 0);
  loadSamples();
}
async function loadSamples() {
  try {
    // recorded sounds sit next to the game (on the website they come from the same place as the code)
    const base = globalThis.CC_ASSETS || '';
    const r = await fetch(base + 'sfx/manifest.json'); if (!r.ok) return;
    const m = await r.json(), cache = new Map();
    const get = url => { if (!cache.has(url)) cache.set(url, fetch(base + url).then(x => { tags.set(url, fileTag(x)); return x.arrayBuffer(); }).then(b => ctx.decodeAudioData(b)).catch(() => null)); return cache.get(url); };
    // the battle bed last: it's the biggest file and the least urgent
    const keys = Object.keys(m).sort((a, b) => (a === 'ambience') - (b === 'ambience'));
    for (const k of keys) { const list = []; for (const url of m[k]) { const b = await get(url); if (b) list.push(b); } if (list.length) samples[k] = list; }
    if (ambWant) startAmbience(true);
  } catch {}
}
// which version of each recording we have (the website's tag for the file), so a new build's changed sounds can swap in
const tags = new Map(), fileTag = r => r.headers.get('etag') || r.headers.get('last-modified') || null;
// a new build of the game is downloaded: load the recordings that changed (or are new) and use them from the next
// sound on; sounds already playing finish as they are. Looping recordings whose loop points are written in this code
// (LOOPS) wait for the new code, since the new file may not fit the old loop points. Returns how many changed.
export async function swapSamples() {
  if (!ctx) return 0;
  const base = globalThis.CC_ASSETS || '';
  const r = await fetch(base + 'sfx/manifest.json', { cache: 'no-cache' }); if (!r.ok) return 0;
  const m = await r.json(); let n = 0;
  for (const [k, urls] of Object.entries(m)) {
    if (k in LOOPS || !Array.isArray(urls) || !urls.length) continue;
    let changed = !samples[k] || samples[k].length !== urls.length, ok = true; const list = [], fresh = [];
    for (let i = 0; i < urls.length && ok; i++) {
      try {
        const x = await fetch(base + urls[i], { cache: 'no-cache' }), tag = x.ok ? fileTag(x) : null;
        if (!tag) { ok = false; break; } // can't tell whether it changed: leave it
        if (tag === tags.get(urls[i]) && samples[k]?.[i]) { list.push(samples[k][i]); continue; }
        list.push(await ctx.decodeAudioData(await x.arrayBuffer())); fresh.push([urls[i], tag]); changed = true;
      } catch { ok = false; }
    }
    if (ok && changed) { samples[k] = list; for (const [u, t] of fresh) tags.set(u, t); n++; }
  }
  return n;
}
export function setVolume(v) { audio.volume = v; if (master) master.gain.value = v; }

// ---------------- the space around the listener: indoors? where are the hills and walls?
const LIS = { x: 0, y: 0, z: 0, yaw: 0, vx: 0, vy: 0, vz: 0 };
let refl = 0.5;
// how quickly a gunshot's own echo dies away here (0 = let it ring out in full)
const tailFade = (d = 0) => refl > 0.72 ? 0 : 0.1 + refl * 1.1 + Math.min(0.4, d / 900);
export const reflectivity = () => refl;
export function setListener(x, y, z, yaw, dt) {
  if (!(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z) && Number.isFinite(yaw))) return; // a bad frame: keep the last good place
  if (ctx && ctx.state !== 'running') audio.kick?.();
  // the game can place the listener twice in one frame (once more after vehicles move): time it by the clock, so the
  // second call doesn't read as a standstill (it used to halve the speed the Doppler shift uses)
  const now = performance.now(); dt = LIS.at ? Math.min(0.25, (now - LIS.at) / 1000) : dt; LIS.at = now;
  if (dt > 0.0005) fitBudget(dt);
  // how fast the listener is moving (a jump of hundreds of metres in a frame is a respawn or a seat change, not speed)
  if (dt > 0.004) {
    let vx = (x - LIS.x) / dt, vy = (y - LIS.y) / dt, vz = (z - LIS.z) / dt;
    if (vx * vx + vy * vy + vz * vz > 700 * 700) vx = vy = vz = 0;
    const k = Math.min(1, dt * 6); LIS.vx += (vx - LIS.vx) * k; LIS.vy += (vy - LIS.vy) * k; LIS.vz += (vz - LIS.vz) * k;
  }
  LIS.x = x; LIS.y = y; LIS.z = z; LIS.yaw = yaw;
  if (!ctx || (envT -= dt) > 0) return;
  envT = 1.2;
  const roof = segment(x, y + 0.1, z, x, y + 8, z);
  let walls = 0;
  for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2; if (segment(x, y, z, x + Math.cos(a) * 8, y, z + Math.sin(a) * 8)) walls++; }
  indoor = roof && roof.obj && walls >= 2 ? 1 : roof && roof.obj ? 0.5 : 0;
  // concrete and brick ring hard and bright; timber rooms are softer and duller
  const hardRoom = roof?.obj && ['concrete', 'rock', 'steel', 'sand'].includes(roof.mat);
  if (roomTone) { roomTone.frequency.setTargetAtTime(hardRoom ? 9000 : 3200, ctx.currentTime, 0.3); roomOutG.gain.setTargetAtTime(hardRoom ? 0.8 : 0.5, ctx.currentTime, 0.3); }
  const t = ctx.currentTime;
  roomIn.gain.setTargetAtTime(indoor * 0.6, t, 0.2);
  verbIn.gain.setTargetAtTime(1 - indoor * 0.7, t, 0.2);
  // probe 12 directions for the nearest rise in the ground or a building
  const hits = [];
  for (let k = 0; k < 12; k++) {
    const a = k / 12 * Math.PI * 2, dx = Math.cos(a), dz = Math.sin(a);
    const b = segment(x, y, z, x + dx * 60, y, z + dz * 60);
    if (b && b.obj) { hits.push({ r: Math.max(6, b.t * 60), a, hard: 0.45 }); continue; } // walls nearby: a short, quiet slap, not a big echo
    for (let r = 30; r <= 600; r += 15) {
      const h = heightAt(x + dx * r, z + dz * r);
      if (h > y + 3 + r * 0.03) { hits.push({ r, a, hard: Math.min(1, (h - y) / 30) }); break; }
    }
  }
  hits.sort((u, v) => u.r - v.r);
  // how much there is around you to throw sound back: open fields let a shot die away fast, a valley or a street of
  // buildings keeps it rolling
  let rf = 0; for (const h of hits) rf += h.hard * 70 / (70 + h.r);
  refl = Math.max(0.05, Math.min(1, rf / 4)) * (indoor >= 1 ? 0.3 : 1);
  taps.forEach((tp, i) => {
    const h = hits[i];
    if (!h || indoor >= 1) { tp.g.gain.setTargetAtTime(0, t, 0.3); return; }
    tp.d.delayTime.setTargetAtTime(Math.min(3.8, 2 * h.r / 343), t, 0.3);
    tp.g.gain.setTargetAtTime((0.26 * 60 / (60 + h.r)) * (0.4 + 0.6 * h.hard), t, 0.3);
    tp.f.frequency.setTargetAtTime(600 + 2400 * 50 / (50 + h.r), t, 0.3);
    if (tp.p) tp.p.pan.setTargetAtTime(Math.max(-1, Math.min(1, Math.cos(h.a) * Math.cos(yaw) - Math.sin(h.a) * Math.sin(yaw))), t, 0.3);
  });
}

// ---------------- playback helpers
function env(g, t, a, peak, dur) { g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + dur); }
function noise(t, dur, freq, q, gain, type = 'bandpass', dest = master, attack = 0.002, sweepTo = 0) {
  const s = ctx.createBufferSource(); s.buffer = noiseBuf; s.playbackRate.value = 0.8 + Math.random() * 0.4;
  const f = ctx.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
  if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t + dur);
  const g = ctx.createGain(); env(g, t, attack, gain, dur);
  s.connect(f); f.connect(g); g.connect(dest); s.start(t, Math.random()); s.stop(t + dur + attack + 0.05); track(s, g, t + dur + attack + 0.05);
}
function tone(t, dur, f0, f1, gain, type = 'sine', dest = master) {
  const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  const g = ctx.createGain(); env(g, t, 0.002, gain, dur); o.connect(g); g.connect(dest); o.start(t); o.stop(t + dur + 0.05); track(o, g, t + dur + 0.05);
}
// play a buffer: direct, plus sends into the tail, the room and the echoes
function play(t, b, gain, dest, { rate = 1, lp = 0, verb = 0, echo = 0, room = 0, fade = 0 } = {}) {
  const s = ctx.createBufferSource(); s.buffer = b; s.playbackRate.value = rate;
  let n = s;
  if (lp) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = lp; f.Q.value = 0.6; n.connect(f); n = f; }
  const g = ctx.createGain(); g.gain.value = gain; n.connect(g); g.connect(dest);
  // a recording's own tail cut short where there's nothing to echo off
  // (and stopped once it has faded below hearing, so it doesn't hold a voice)
  let end = t + b.duration / Math.max(0.05, rate) + 0.05;
  if (fade) { g.gain.setValueAtTime(gain, t + 0.16); g.gain.setTargetAtTime(0.0001, t + 0.16, fade); const e2 = t + 0.16 + fade * 7; if (e2 < end) end = e2; }
  const sendTo = (node, lvl) => { if (lvl > 0.001) { const sg = ctx.createGain(); sg.gain.value = lvl; n.connect(sg); sg.connect(node); } };
  sendTo(verbIn, verb); sendTo(echoIn, echo); sendTo(roomIn, room);
  s.start(t); if (fade) s.stop(end); track(s, g, end);
}
// where a sound comes from, relative to your head: x right, y up, z back (Web Audio's own axes)
function localDir(at) {
  const dx = at.x - LIS.x, dy = (at.y ?? LIS.y) - LIS.y, dz = at.z - LIS.z;
  const c = Math.cos(LIS.yaw), s = Math.sin(LIS.yaw);
  const right = dx * c - dz * s, fwd = -dx * s - dz * c, d = Math.hypot(dx, dy, dz) || 1;
  return { x: right / d, y: dy / d, z: -fwd / d, fwd: fwd / d, d };
}
// a positioned voice: head-related filtering so you hear left/right, front/back and up/down,
// and a little extra muffling for sounds behind you, the way the outer ear shades them
// what's between a sound and you: a wall or a hill takes the sharpness out and leaves it deep and muffled.
// Concrete and rock block most of it; wood, fences and hay much less; a ridge in between muffles a distant shot.
const occCache = new Map(); let occT = 0;
function occlusion(at) {
  const now = ctx.currentTime;
  if (now - occT > 0.5) { occCache.clear(); occT = now; }
  const key = `${Math.round(at.x / 2)},${Math.round(at.z / 2)},${Math.round(LIS.x)},${Math.round(LIS.z)}`;
  let r = occCache.get(key);
  if (r === undefined) {
    const sy = (at.y ?? LIS.y) + 0.4, d = Math.hypot(at.x - LIS.x, at.z - LIS.z);
    r = null;
    if (d > 1.5 && d < 900) {
      const h = segment(at.x, sy, at.z, LIS.x, LIS.y, LIS.z);
      if (h && Math.hypot(h.x - LIS.x, h.z - LIS.z) > 0.3) {
        const m = h.obj ? h.mat : 'ground';
        r = ['concrete', 'rock', 'steel', 'sand'].includes(m) ? { f: 520, g: 0.32 } : m === 'ground' ? { f: 750, g: 0.45 } : { f: 1700, g: 0.65 };
      }
    }
    occCache.set(key, r);
  }
  return r;
}
function bus(opt) {
  const g = ctx.createGain(); g.gain.value = opt.vol ?? 1;
  let dir = null;
  const oc = opt.occ && opt.at ? occlusion(opt.at) : null;
  if (oc) { g.gain.value *= oc.g; const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = oc.f; f.Q.value = 0.5; g.connect(f); const g2 = ctx.createGain(); f.connect(g2); return route(g2, opt, g); }
  return route(g, opt, g);
}
function route(n0, opt, head) {
  let dir = null;
  if (opt.at) dir = localDir(opt.at);
  else if (opt.pan !== undefined) { const p = Math.max(-1, Math.min(1, opt.pan)); dir = { x: p, y: 0, z: -Math.sqrt(Math.max(0, 1 - p * p)), fwd: 1 }; }
  if (!dir) { n0.connect(master); return head; }
  let n = n0;
  if (dir.fwd < -0.2) { const f = ctx.createBiquadFilter(); f.type = 'highshelf'; f.frequency.value = 3500; f.gain.value = 9 * dir.fwd; n.connect(f); n = f; }
  if (ctx.createPanner && !opt.cheap) {
    const p = ctx.createPanner(); p.panningModel = wantHrtf ? 'HRTF' : 'equalpower'; if (cur && wantHrtf) cur.pans.push(p); p.distanceModel = 'linear'; p.rolloffFactor = 0; p.refDistance = 1; p.maxDistance = 1e6;
    if (p.positionX) { p.positionX.value = dir.x; p.positionY.value = dir.y; p.positionZ.value = dir.z; } else p.setPosition(dir.x, dir.y, dir.z);
    n.connect(p); p.connect(master);
  } else if (ctx.createStereoPanner) { const pn = ctx.createStereoPanner(); pn.pan.value = dir.x; n.connect(pn); pn.connect(master); }
  else n.connect(master);
  return head;
}
// ---------------- the voice budget. A browser mixes sound on one thread, and when a fight asks for more than it can
// mix in time the whole output stutters and drops out: every positioned sound takes nodes, and head-related (HRTF)
// panning is the costliest part. So: at most VOICES.max world sounds play at once, only the VOICES.hrtf loudest of them
// get HRTF panning (the rest a cheap left/right panner), and when the budget is full the quietest sound gives way.
const VOICES = { max: 32, hrtf: 10 };
// when the computer is struggling (the game's frames are slow), the sound asks for less: fewer voices and less HRTF
let frameT = 1 / 60;
function fitBudget(dt) {
  frameT += (Math.min(0.25, dt) - frameT) * 0.05;
  const busy = frameT > 1 / 24 ? 2 : frameT > 1 / 38 ? 1 : 0;
  VOICES.max = [32, 22, 14][busy]; VOICES.hrtf = [10, 5, 2][busy];
}
const active = []; let cur = null, wantHrtf = true;
function track(src, g, end) { if (!cur) return; cur.srcs.push(src); if (g) cur.gains.push(g); if (end > cur.end) cur.end = end; }
// roughly how loud a sound reaches you (explosions and launches count extra: they're what the fight is about)
function loudness(name, opt) {
  let d = opt.dist ?? 0; if (opt.x !== undefined) d = Math.hypot(opt.x - LIS.x, opt.z - LIS.z);
  switch (name) {
    case 'boom': return 3 * Math.min(2, 120 * Math.sqrt(opt.big || 1) / (60 + d));
    case 'rocket': case 'gl': return 2 * Math.min(1, 60 / (60 + d));
    case 'shot': return Math.min(1, Math.pow(10 / (d + 4), 0.9)) * (opt.loud ?? 1) * 1.4;
    case 'crack': return Math.min(1.8, 1.3 / Math.pow(Math.max(0.15, opt.miss ?? d ?? 1), 1.1));
    case 'impact': case 'flesh': return 1.6 / (d + 1);
    default: return (opt.vol ?? 0.6) * 10 / (10 + d);
  }
}
function admit(name, opt, t) {
  const now = ctx.currentTime, lvl = loudness(name, opt);
  for (let i = active.length - 1; i >= 0; i--) if (active[i].end <= now) active.splice(i, 1);
  if (active.length >= VOICES.max) {
    let q = null; for (const v of active) if (!q || v.lvl < q.lvl) q = v;
    if (!q || q.lvl >= lvl) return false; // quieter than everything playing: you wouldn't hear it under the rest
    steal(q, now);
  }
  // HRTF for the loudest few; a quieter one already playing hands its HRTF over and carries on with the cheap panner
  const hr = active.filter(v => v.hrtf);
  wantHrtf = lvl > 0.05 && hr.length < VOICES.hrtf;
  if (!wantHrtf && lvl > 0.05) { let q = null; for (const v of hr) if (!q || v.lvl < q.lvl) q = v; if (q && q.lvl < lvl) { q.hrtf = false; for (const p of q.pans) try { p.panningModel = 'equalpower'; } catch {} wantHrtf = true; } }
  cur = { lvl, end: t + 0.1, srcs: [], gains: [], pans: [], hrtf: wantHrtf };
  active.push(cur);
  return true;
}
// a sound giving way: a quick fade (no click), then its sources stop
function steal(v, now) {
  const i = active.indexOf(v); if (i >= 0) active.splice(i, 1);
  for (const g of v.gains) { try { g.gain.cancelScheduledValues(now); g.gain.setTargetAtTime(0, now, 0.012); } catch {} }
  for (const s of v.srcs) { try { s.stop(now + 0.06); } catch {} }
}
let warned = 0; function warnOnce(e) { if (warned++ < 3) console.warn('sound:', e); }
// a voice that keeps running (an engine, a jet, a rotor) must never stop the game if it's handed a bad number
function safe(o) { for (const k of Object.keys(o)) if (typeof o[k] === 'function') { const f = o[k]; o[k] = function (...a) { try { return f.apply(this, a); } catch (e) { warnOnce(e); } }; } return o; }
// browsers can suspend or interrupt sound (another tab, a call, a device change): pick it back up
let resumeT = 0;
function watchState() {
  const kick = () => { if (ctx && ctx.state !== 'running' && ctx.state !== 'closed' && !(globalThis.document?.hidden)) { const now = Date.now(); if (now - resumeT > 1500) { resumeT = now; ctx.resume().catch(() => {}); } } };
  ctx.onstatechange = kick; globalThis.document?.addEventListener?.('visibilitychange', kick); audio.kick = kick;
}
const pick = k => { const a = samples[k]; return a && a.length ? a[(Math.random() * a.length) | 0] : null; };
const vari = () => (Math.random() * 3) | 0;

export function sfx(name, opt = {}) {
  if (!ctx) return;
  try { sfxIn(name, opt); } catch (e) { warnOnce(e); } finally { cur = null; wantHrtf = true; }
}
function sfxIn(name, opt) {
  if (opt.vol !== undefined && !(opt.vol > 0.01)) return;
  if (!Number.isFinite(opt.delay || 0) || (opt.at && !(Number.isFinite(opt.at.x) && Number.isFinite(opt.at.z))) || (opt.x !== undefined && !(Number.isFinite(opt.x) && Number.isFinite(opt.z)))) return;
  const t = ctx.currentTime + Math.max(0, opt.delay || 0);
  // a world position gives distance and direction for free
  if (opt.at && opt.dist === undefined && !opt.near) opt.dist = Math.hypot(opt.at.x - LIS.x, opt.at.z - LIS.z);
  if (opt.at && OCC.has(name)) opt.occ = true;
  // sounds out in the world share a fixed number of voices: when they're all busy, a quiet one gives way to a louder one
  if (opt.at || opt.x !== undefined) { if (!admit(name, opt, t)) return; }
  const out = (opt.vol !== undefined || opt.pan !== undefined || opt.at) ? bus(opt) : master;
  switch (name) {
    case 'shot': {
      // each gun has its own recording (WSND); suppressed guns and anything without one use the modelled report
      const L = opt.loud ?? 1, d = opt.dist ?? 0, supp = L < 0.5, cal = CAL[opt.cal] ? opt.cal : '5.56';
      const ws = !supp && opt.wid ? WSND[opt.wid] : null, rec = ws ? one(ws[0]) : null;
      const rate = (ws ? ws[1] : 1) * (0.99 + Math.random() * 0.02);
      if (d < 1) {
        const g = Math.min(1.3, 0.55 + L * 0.45);
        if (rec) play(t, rec, g * (ws[2] || 1), out, { rate, verb: 0.02 * L * refl, echo: 0.12 * refl, room: 0.45, fade: tailFade() });
        else play(t, shotBuffer(cal, supp, false, vari()), g, out, { rate: 0.97 + Math.random() * 0.06, verb: (supp ? 0.03 : 0.08) * L, echo: supp ? 0.1 : 0.25, room: 0.45 });
      } else {
        const v = Math.min(1, Math.pow(10 / (d + 4), 0.9)) * L * (opt.pistol ? 0.7 : 1) * 1.4;
        if (v < 0.004) break;
        // the same recording, with the air taking the top off and more of the valley's echo the further it is
        const lp = Math.max(300, 18000 * Math.exp(-d / 160));
        const tail = 0.055 * L * Math.min(1, Math.pow(30 / (d + 10), 0.35)), echo = 0.1 * L * Math.min(1, 60 / (d + 20));
        if (rec) play(t, rec, v * (ws[2] || 1), out, { rate: rate * (1 - Math.min(0.05, d / 8000)), lp, verb: tail * 0.9 * (0.3 + 0.7 * refl), echo: echo * 1.1 * (0.3 + 0.7 * refl), fade: tailFade(d) });
        else play(t, pick(`far_${cal}`) || shotBuffer(cal, supp, d >= 60, vari()), v, out, { rate: 0.96 + Math.random() * 0.08, lp, verb: tail, echo });
      }
      break;
    }
    case 'crack': {
      // a round passing you. d = how far it missed by (m). heavy = bigger bullet (0 small .. 1 for .50)
      const d = Math.max(0.15, opt.miss ?? opt.dist ?? 1), heavy = opt.heavy ?? 0.3;
      if (opt.sub) {
        // subsonic: no crack, a fast whizz that drops in pitch as it goes by, only heard fairly close
        const v = Math.min(1.5, 1.4 / Math.pow(d, 1.4));
        if (v < 0.015) break;
        const wz = one('whiz'); if (wz) play(t, wz, v, out, { rate: 1.12 - heavy * 0.3, lp: Math.max(2500, 16000 / (1 + d * 0.3)) });
        noise(t, 0.16 + d * 0.02, 2600 - heavy * 900, 3, v * 0.6, 'bandpass', out, 0.03, 500);
        tone(t, 0.14, 900 - heavy * 300, 260, v * 0.15, 'sine', out);
        break;
      }
      // supersonic: the shock wave's N-wave. Closer = louder, sharper and brighter; further = softer, longer, duller.
      const amp = Math.min(1.8, 1.3 / Math.pow(d, 1.1)) * (0.8 + heavy * 0.5);
      const s = ctx.createBufferSource(); s.buffer = crackBuf;
      s.playbackRate.value = (1.15 - heavy * 0.45) / (1 + Math.min(1.5, d * 0.12)) * (0.95 + Math.random() * 0.1);
      const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 350 + 900 / (1 + d);
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = Math.max(2500, 16000 / (1 + d * 0.35));
      const g = ctx.createGain(); g.gain.value = amp;
      s.connect(f); f.connect(lp); lp.connect(g); g.connect(out);
      const sg = ctx.createGain(); sg.gain.value = 0.12 + Math.min(0.2, d * 0.02); lp.connect(sg); sg.connect(echoIn); s.start(t);
      const cr = pick('crack');
      if (cr && d < 12) play(t, cr, Math.min(1.8, 1.6 / Math.pow(d, 1.25)) * (0.85 + heavy * 0.3), out, { rate: (1.08 - heavy * 0.25) * (0.95 + Math.random() * 0.1), lp: Math.max(3000, 16000 / (1 + d * 0.4)), echo: 0.15 });
      // the air tearing just after the crack: strong when it's within a couple of metres
      if (d < 4) noise(t + 0.003, 0.05 + d * 0.015, 3200 - d * 400, 1.2, Math.min(0.5, 0.4 / d), 'bandpass', out, 0.002, 900);
      // a very close one leaves a brief ring in your ears
      if (d < 0.8) tone(t + 0.01, 0.5, 6200 + Math.random() * 800, 6000, 0.03 * (1 - d), 'sine', out);
      // bigger rounds thump the chest a little
      if (heavy > 0.6 && d < 3) tone(t, 0.08, 120, 60, 0.25 * heavy / d, 'sine', out);
      break;
    }
    case 'jetstart': case 'jetdown': {
      const b = one(name === 'jetstart' ? 'jet_start' : 'jet_down'); if (!b) break;
      const d = opt.dist ?? 0; play(t, b, Math.min(0.9, 60 / (40 + d)), out, { lp: d < 30 ? 0 : Math.max(800, 12000 * 60 / (60 + d)), echo: 0.2 });
      break;
    }
    case 'rocket': {
      const d = opt.dist ?? 0, v = d < 1 ? 0.9 : Math.min(0.9, 60 / (60 + d));
      const rl = one('launch_rpg'); if (rl) { play(t, rl, v * 1.1, out, { lp: d < 1 ? 0 : Math.max(500, 12000 * 60 / (60 + d)), verb: 0.25, echo: 0.4, room: 0.3 }); break; }
      play(t, boomBuffer(1, 0.6), v * 0.8, out, { lp: d < 1 ? 0 : Math.max(500, 9000 * 60 / (60 + d)), verb: 0.5, echo: 0.8, room: 0.5 });
      noise(t + 0.05, 1.6, 1800, 0.4, 0.35 * v, 'bandpass', out, 0.05, 500); // motor hiss
      break;
    }
    case 'gl': { const v = (opt.dist ?? 0) < 1 ? 1 : Math.min(0.8, 30 / (30 + opt.dist)); const rl = one('launch_rpg'); if (rl) { play(t, rl, v * 0.55, out, { rate: 1.7, lp: (opt.dist ?? 0) < 1 ? 6000 : Math.max(400, 5000 * 30 / (30 + opt.dist)), echo: 0.4, room: 0.4 }); break; } tone(t, 0.12, 160, 60, 0.9 * v, 'sine', out); noise(t, 0.08, 900, 0.6, 0.6 * v, 'lowpass', out); break; }
    // a building coming down (big) or a wall breaking (small): a rumble, then masonry falling
    case 'collapse': {
      let d = 20, tt = t, o2 = out; const big = opt.big || 1;
      if (opt.x !== undefined) { d = Math.hypot(opt.x - LIS.x, opt.z - LIS.z); tt = t + d / 343; o2 = bus({ at: { x: opt.x, y: opt.y, z: opt.z }, occ: true }); }
      const v = Math.min(1.3, 60 * Math.sqrt(big) / (30 + d));
      noise(tt, 0.6 + big * 0.9, 260, 0.5, v * 0.9, 'lowpass', o2, 0.08 * big, 90);
      const n = Math.min(7, 1 + Math.round(big * 2));
      for (let k = 0; k < n; k++) { const rec = pick('impact_hard'); const at = tt + (k ? 0.08 + Math.random() * 0.55 * big : 0);
        if (rec) play(at, rec, v * (0.9 - k * 0.07), o2, { rate: 0.5 + Math.random() * 0.25, lp: Math.max(700, 6000 * 40 / (40 + d)), echo: 0.15, room: 0.3 });
        else noise(at, 0.14, 700, 1, v * 0.6, 'bandpass', o2); }
      break;
    }
    case 'boom': {
      const smp = pick('boom');
      let d = opt.dist ?? 20, tt = t, o2 = out;
      const big = opt.big || 1;
      if (opt.x !== undefined) { const at = { x: opt.x, y: opt.y, z: opt.z }; d = Math.hypot(opt.x - LIS.x, opt.z - LIS.z); tt = t + d / 343; o2 = bus({ at, occ: true }); }
      // a bomb: its own recordings, heard a long way off
      const bb = big >= 6 && (d > 700 ? one('boom_bomb_far') || one('boom_bomb') : one('boom_bomb'));
      if (bb) { play(tt, bb, Math.min(2, 900 / (300 + d)), o2, { lp: Math.max(300, 14000 * 500 / (500 + d)), verb: 0.25, echo: 0.6, room: 0.3 }); tone(tt, 1.4, 40, 22, Math.min(1, 300 / (150 + d)), 'sine', o2); break; }
      const v = Math.min(1.2 + (big - 1) * 0.3, 120 * Math.sqrt(big) / (60 + d));
      const lp = Math.max(500, 14000 * 80 / (80 + d));
      const size = { frag: 1.12, gl: 1.22, rocket: 0.95, vehicle: 0.84 }[opt.kind];
      const rb = size && (d > 350 ? one('boom_far') : one('boom_close') || one('boom_real'));
      if (rb) {
        const far = d > 350, k = { frag: 0.95, gl: 0.85, rocket: 1.1, vehicle: 1.25 }[opt.kind];
        play(tt, rb, Math.min(1.6, (far ? 220 : 140) * k / (50 + d)), o2, { rate: far ? 1 : size * (0.98 + Math.random() * 0.04), lp: far ? Math.max(400, 4000 * 600 / (600 + d)) : Math.min(lp, 9000), verb: far ? 0.12 : 0.14 * big, echo: far ? 0.18 : Math.min(0.6, big * 0.3), room: 0.35 });
        // the deep thump you feel in your chest when it's close
        if (!far && d < 120) tone(tt, 0.7, 48, 26, Math.min(0.8, 40 * k / (30 + d)), 'sine', o2);
        break;
      }
      play(tt, smp || boomBuffer(vari() % 2), v, o2, { rate: 1 / Math.pow(big, 0.25), lp, verb: 0.8 * big, echo: Math.min(1.6, big), room: 0.6 });
      if (big > 1.3) {
        // a rocket: deeper body, a second rolling thump and debris coming down after it
        tone(tt, 0.9, 55, 28, Math.min(0.9, v * 0.7), 'sine', o2);
        play(tt + 0.08, boomBuffer(1, 0.6), v * 0.45, o2, { rate: 0.7, lp: lp * 0.5, verb: 0.6, echo: 0.8 });
        if (d < 120) for (let k = 0; k < 7; k++) noise(tt + 0.5 + Math.random() * 1.4, 0.06 + Math.random() * 0.1, 900 + Math.random() * 2500, 2, Math.min(0.12, 4 / (10 + d)), 'bandpass', o2);
      }
      break;
    }
    case 'dryfire': tone(t, 0.04, 1800, 1200, 0.15, 'square', out); noise(t, 0.03, 3000, 3, 0.2, 'bandpass', out); break;
    case 'magout': { const r = pick('magout'); if (r) play(t, r, 0.5, out, { rate: 0.95 + Math.random() * 0.1, room: 0.2 }); else { noise(t, 0.05, 1800, 5, 0.32, 'bandpass', out); tone(t, 0.04, 700, 450, 0.12, 'triangle', out); } break; }
    case 'magin': { const r = pick('magin'); if (r) play(t, r, 0.6, out, { rate: 0.95 + Math.random() * 0.1, room: 0.2 }); else { noise(t, 0.035, 1500, 6, 0.5, 'bandpass', out); tone(t + 0.008, 0.05, 520, 330, 0.28, 'square', out); noise(t + 0.06, 0.02, 3800, 8, 0.25, 'bandpass', out); } break; }
    case 'charge': { const r = pick('charge'); if (r) { play(t, r, 0.55, out, { rate: 0.95 + Math.random() * 0.1, room: 0.2 }); break; } } noise(t, 0.04, 2600, 5, 0.45, 'bandpass', out); noise(t + 0.12, 0.04, 2000, 6, 0.55, 'bandpass', out); tone(t + 0.12, 0.04, 900, 520, 0.18, 'square', out); break;
    case 'bolt': noise(t, 0.05, 2000, 5, 0.45, 'bandpass', out); noise(t + 0.22, 0.05, 1500, 6, 0.45, 'bandpass', out); tone(t + 0.4, 0.04, 760, 460, 0.2, 'square', out); noise(t + 0.6, 0.04, 2400, 6, 0.45, 'bandpass', out); break;
    case 'pump': noise(t, 0.06, 1200, 4, 0.5, 'bandpass', out); noise(t + 0.18, 0.05, 1600, 5, 0.55, 'bandpass', out); tone(t + 0.18, 0.04, 520, 320, 0.22, 'square', out); break;
    case 'shell': noise(t, 0.04, 1400, 6, 0.32, 'bandpass', out); tone(t, 0.035, 400, 280, 0.14, 'square', out); break;
    case 'switch': noise(t, 0.03, 3500, 6, 0.25, 'bandpass', out); break;
    case 'ding': { const vol = Math.min(0.6, 30 / Math.max(30, opt.dist || 30) + 0.08); tone(t, 0.6, 2150, 2080, vol, 'triangle', out); tone(t, 0.45, 3420, 3380, vol * 0.5, 'sine', out); tone(t, 0.25, 5100, 5000, vol * 0.25, 'sine', out); break; }
    case 'impact': {
      const d = opt.dist || 12, vol = Math.min(1.6, 4 / (d + 1)), m = opt.mat;
      const hard = m === 'rock' || m === 'concrete' || m === 'gravel', soft = !hard && m !== 'steel' && m !== 'water';
      const rec = soft ? pick('impact_dirt') : hard ? pick('impact_hard') : null;
      if (rec) play(t, rec, vol, out, { rate: (m === 'wood' || m === 'hay' ? 0.85 : 1) * (0.92 + Math.random() * 0.16), lp: Math.max(1500, 14000 * 20 / (20 + d)), echo: 0.05 });
      if (!rec) noise(t, 0.08, m === 'wood' ? 900 : m === 'steel' ? 4000 : 1400, 1.5, vol * 0.5, 'bandpass', out);
      if (m === 'steel') tone(t, 0.18, 2600 + Math.random() * 1200, 1800, vol * 0.4, 'triangle', out);
      if (m === 'water') noise(t, 0.25, 900, 0.8, vol * 0.8, 'bandpass', out, 0.01, 400);
      break;
    }
    case 'flesh': { const rec = pick('impact_flesh'); const d = opt.dist || 5, vol = Math.min(1.6, 5 / (d + 1.5)); if (rec) play(t, rec, vol, out, { rate: 0.9 + Math.random() * 0.2, lp: Math.max(1500, 12000 * 15 / (15 + d)) }); else noise(t, 0.07, 500, 1, vol * 0.5, 'lowpass', out); break; }
    case 'step': {
      const s = opt.surface, l = opt.loud ?? 0.6;
      if (s === 'water') { noise(t, 0.22, 900, 0.8, 0.22 * l, 'bandpass', out); noise(t + 0.05, 0.15, 2400, 1, 0.1 * l, 'bandpass', out); }
      else if (s === 'gravel' || s === 'rock') { noise(t, 0.09, 2400, 1.2, 0.2 * l, 'bandpass', out); noise(t + 0.02, 0.06, 4200, 2, 0.1 * l, 'bandpass', out); }
      else if (s === 'wood') { tone(t, 0.08, 160, 110, 0.18 * l, 'sine', out); noise(t, 0.05, 1200, 2, 0.12 * l, 'bandpass', out); }
      else noise(t, 0.1, 1300, 0.9, 0.14 * l, 'bandpass', out);
      break;
    }
    case 'jump': noise(t, 0.1, 900, 1, 0.12, 'bandpass', out); break;
    case 'land': noise(t, 0.16, 500, 0.8, Math.min(0.45, 0.1 + (opt.speed || 6) * 0.03), 'bandpass', out); tone(t, 0.12, 90, 50, 0.2, 'sine', out); break;
    case 'chute': noise(t, 0.7, 1100, 0.6, 0.3, 'bandpass', out, 0.05, 400); noise(t + 0.55, 0.45, 160, 0.9, 0.55, 'lowpass', out, 0.01); noise(t + 0.6, 1.2, 2200, 0.5, 0.08, 'bandpass', out, 0.2); break;
    case 'slide': noise(t, 0.7, 1100, 0.6, 0.18, 'bandpass', out, 0.05); break;
    case 'vault': noise(t, 0.12, 700, 1, 0.16, 'bandpass', out); noise(t + 0.25, 0.12, 600, 1, 0.14, 'bandpass', out); break;
    case 'inhale': noise(t, 0.45, 1500, 0.7, 0.08, 'bandpass', out, 0.2); break;
    case 'exhale': noise(t, 0.6, 900, 0.6, 0.09, 'bandpass', out, 0.05); break;
    case 'gasp': noise(t, 0.35, 1100, 0.9, 0.16, 'bandpass', out, 0.05); noise(t + 0.4, 0.4, 900, 0.8, 0.12, 'bandpass', out, 0.05); break;
    case 'ammo': noise(t, 0.1, 1200, 2, 0.35, 'bandpass', out); noise(t + 0.15, 0.1, 1400, 2, 0.3, 'bandpass', out); tone(t + 0.15, 0.08, 500, 380, 0.12, 'square', out); break;
    case 'ui': tone(t, 0.06, 880, 660, 0.08, 'triangle', out); break;
    case 'throw': noise(t, 0.2, 700, 0.8, 0.2, 'bandpass', out, 0.05); tone(t, 0.03, 2400, 2000, 0.08, 'square', out); break;
    case 'clink': tone(t, 0.08, 2600 + Math.random() * 800, 2000, 0.08, 'triangle', out); break;
    case 'smokepop': noise(t, 0.05, 1400, 2, 0.25, 'bandpass', out); noise(t + 0.04, 2.6, 2400, 0.5, 0.18, 'bandpass', out, 0.15, 1400); break; // a pop and a hiss: quiet, you only hear it close
    case 'hit': tone(t, 0.05, 1500, 1300, 0.18, 'triangle', out); break;
    case 'helmet': { // a round glancing off your own helmet: a hard metallic clang right in your head
      noise(t, 0.02, 5000, 1, 1.0, 'highpass', out); tone(t, 0.9, 2650, 2600, 0.45, 'triangle', out); tone(t, 0.7, 4130, 4100, 0.3, 'sine', out); tone(t, 0.5, 6350, 6300, 0.18, 'sine', out); tone(t, 0.12, 180, 90, 0.6, 'sine', out); break; }
    case 'headshot': tone(t, 0.08, 2300, 2100, 0.22, 'triangle', out); tone(t + 0.02, 0.06, 3200, 3000, 0.1, 'sine', out); break;
    case 'killmark': tone(t, 0.12, 900, 880, 0.2, 'triangle', out); tone(t + 0.06, 0.14, 1350, 1300, 0.18, 'triangle', out); break;
    case 'hurt': noise(t, 0.12, 400, 0.6, 0.5, 'lowpass', out); tone(t, 0.1, 120, 60, 0.4, 'sine', out); break;
    case 'heartbeat': tone(t, 0.12, 60, 40, 0.5, 'sine', out); tone(t + 0.22, 0.1, 55, 40, 0.35, 'sine', out); break;
    case 'win': [523, 659, 784, 1046].forEach((f, i) => tone(t + i * 0.14, 0.4, f, f, 0.15, 'triangle', out)); break;
    case 'lose': [392, 330, 262].forEach((f, i) => tone(t + i * 0.2, 0.5, f, f * 0.98, 0.15, 'triangle', out)); break;
    case 'bandage': noise(t, 0.5, 2500, 0.6, 0.12, 'bandpass', out, 0.1); noise(t + 0.7, 0.5, 2200, 0.6, 0.12, 'bandpass', out, 0.1); break;
  }
}

function wind() {
  const s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = true;
  const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 380;
  const g = ctx.createGain(); g.gain.value = 0.05;
  const lfo = ctx.createOscillator(); lfo.frequency.value = 0.09; const lg = ctx.createGain(); lg.gain.value = 0.03;
  lfo.connect(lg); lg.connect(g.gain); lfo.start();
  s.connect(f); f.connect(g); g.connect(master); s.start();
}

// ---------------- vehicle engine: a running voice you steer every frame
// rpm01 0 (idle) .. 1 (redline), load 0..1 (throttle), vol 0..1, at = world position
export function engineVoice() {
  if (!ctx) return null;
  const o1 = ctx.createOscillator(), o2 = ctx.createOscillator(), o3 = ctx.createOscillator();
  o1.type = 'sawtooth'; o2.type = 'square'; o3.type = 'sine';
  const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 1.6; f.frequency.value = 300;
  const g = ctx.createGain(); g.gain.value = 0;
  const m2 = ctx.createGain(); m2.gain.value = 0.35; const m3 = ctx.createGain(); m3.gain.value = 0.9;
  o1.connect(f); o2.connect(m2); m2.connect(f); o3.connect(m3); m3.connect(f); f.connect(g);
  // tyres on the ground: a soft rumble that grows with speed
  const rs = ctx.createBufferSource(); rs.buffer = noiseBuf; rs.loop = true;
  const rf = ctx.createBiquadFilter(); rf.type = 'lowpass'; rf.frequency.value = 350; const rg = ctx.createGain(); rg.gain.value = 0;
  rs.connect(rf); rf.connect(rg);
  let pan = null;
  if (ctx.createPanner) { pan = ctx.createPanner(); pan.panningModel = 'HRTF'; pan.distanceModel = 'linear'; pan.rolloffFactor = 0; g.connect(pan); rg.connect(pan); pan.connect(master); }
  else { g.connect(master); rg.connect(master); }
  const send = ctx.createGain(); send.gain.value = 0.15; g.connect(send); send.connect(echoIn);
  for (const o of [o1, o2, o3]) o.start(); rs.start();
  let dead = false;
  return safe({
    update(rpm01, load, speed, vol, at) {
      if (dead) return;
      const t = ctx.currentTime, hz = 26 + rpm01 * 95;
      o1.frequency.setTargetAtTime(hz, t, 0.06); o2.frequency.setTargetAtTime(hz * 2.01, t, 0.06); o3.frequency.setTargetAtTime(hz * 0.5, t, 0.06);
      f.frequency.setTargetAtTime(220 + load * 700 + rpm01 * 500, t, 0.08);
      g.gain.setTargetAtTime(vol * (0.07 + load * 0.07 + rpm01 * 0.05), t, 0.08);
      rg.gain.setTargetAtTime(vol * Math.min(0.12, speed * 0.006), t, 0.1);
      if (pan && at) { const d = localDir(at); hrtfFor(pan, d.d * 4); if (pan.positionX) { pan.positionX.setTargetAtTime(d.x, t, 0.05); pan.positionY.setTargetAtTime(d.y, t, 0.05); pan.positionZ.setTargetAtTime(d.z, t, 0.05); } else pan.setPosition(d.x, d.y, d.z); }
    },
    stop() { if (dead) return; dead = true; const t = ctx.currentTime; g.gain.setTargetAtTime(0, t, 0.1); rg.gain.setTargetAtTime(0, t, 0.1); setTimeout(() => { for (const o of [o1, o2, o3, rs]) try { o.stop(); } catch {} }, 600); },
  });
}
// a jet engine: turbine whine over a broad roar; afterburner adds a deep rumble and a crackle. Positioned like the 4x4's engine.
// an engine far off doesn't need head-related panning (it's the costly kind): left/right is enough out there
function hrtfFor(pan, d) { const m = d < 250 ? 'HRTF' : d > 320 ? 'equalpower' : pan.panningModel; if (pan.panningModel !== m) pan.panningModel = m; }
function panned(g) { if (!ctx.createPanner) { g.connect(master); return null; } const pan = ctx.createPanner(); pan.panningModel = 'HRTF'; pan.distanceModel = 'linear'; pan.rolloffFactor = 0; g.connect(pan); pan.connect(master); return pan; }
function placePan(pan, at, t) { if (!pan || !at) return; const d = localDir(at); hrtfFor(pan, d.d); if (pan.positionX) { pan.positionX.setTargetAtTime(d.x, t, 0.05); pan.positionY.setTargetAtTime(d.y, t, 0.05); pan.positionZ.setTargetAtTime(d.z, t, 0.05); } else pan.setPosition(d.x, d.y, d.z); }
// the camera is in the cockpit (the engine heard through the airframe) or outside it (the chase view)
export const jetEars = { cockpit: true };
const C_AIR = 343;
// afterburner crackle: sparse, uneven pops, made once and looped
let crackleBuf = null;
function crackle() {
  if (crackleBuf) return crackleBuf;
  const sr = ctx.sampleRate, n = sr * 2, b = ctx.createBuffer(1, n, sr), d = b.getChannelData(0), r = rand(7);
  for (let i = 0; i < n;) { const amp = 0.3 + Math.abs(r()) * 0.7, len = 20 + ((Math.abs(r()) * 60) | 0); for (let k = 0; k < len && i + k < n; k++) d[i + k] += amp * r() * Math.exp(-k / (len * 0.3)); i += (sr / 70) * (0.2 + Math.abs(r()) * 1.6) | 0; }
  return (crackleBuf = b);
}
// A-10 recordings are cut as seamless loops: the file holds PAD seconds either side, and the loop itself is this long
const PAD = 0.1, LOOPS = { a10_engine: 14.9, a10_gun: 1.14, a10_strafe: 0.98 };
// cold: the engines are only now being started, so they wind up from silence
export function jetVoice(kind = 'f35', cold = false) {
  if (!ctx) return null;
  // the A-10 uses only its own recordings: until they've loaded it has just the made-up layers (the jet asks for a new voice then)
  const A10 = kind === 'a10', A10rec = A10 && !!one('a10_engine');
  // g: the engine; air: what the air between the jet and you does to it (highs die away with distance)
  const g = ctx.createGain(); g.gain.value = 0;
  const air = ctx.createBiquadFilter(); air.type = 'lowpass'; air.frequency.value = 18000; air.Q.value = 0.5; g.connect(air);
  const wh = ctx.createOscillator(); wh.type = 'sawtooth'; const wf = ctx.createBiquadFilter(); wf.type = 'bandpass'; wf.Q.value = 6; const wg = ctx.createGain(); wg.gain.value = 0.12;
  wh.connect(wf); wf.connect(wg); wg.connect(g);
  const rs = ctx.createBufferSource(); rs.buffer = noiseBuf; rs.loop = true; const rf = ctx.createBiquadFilter(); rf.type = 'lowpass'; rf.frequency.value = 600; const rg = ctx.createGain(); rg.gain.value = 0.9;
  rs.connect(rf); rf.connect(rg); rg.connect(g);
  const lo = ctx.createOscillator(); lo.type = 'triangle'; lo.frequency.value = 38; const lg = ctx.createGain(); lg.gain.value = 0; lo.connect(lg); lg.connect(g);
  // afterburner crackle, mostly heard from behind and outside
  const cs = ctx.createBufferSource(); cs.buffer = crackle(); cs.loop = true; const cf = ctx.createBiquadFilter(); cf.type = 'bandpass'; cf.frequency.value = 1300; cf.Q.value = 0.7; const cg = ctx.createGain(); cg.gain.value = 0;
  cs.connect(cf); cf.connect(cg); cg.connect(g);
  // rushing air: over the canopy in the cockpit, a tearing whoosh outside when one goes low and fast past you
  const as = ctx.createBufferSource(); as.buffer = noiseBuf; as.loop = true; const af = ctx.createBiquadFilter(); af.type = 'bandpass'; af.Q.value = 0.6; af.frequency.value = 900; const ag = ctx.createGain(); ag.gain.value = 0;
  as.connect(af); af.connect(ag); ag.connect(air);
  const pan = panned(air); const send = ctx.createGain(); send.gain.value = 0.2; air.connect(send); send.connect(echoIn);
  wh.start(); rs.start(); lo.start(); cs.start(ctx.currentTime, Math.random() * 1.5); as.start(ctx.currentTime, Math.random());
  // the recordings (when they've loaded): the engine loop, and a roar on top for power and afterburner
  const rec = [];
  const layer = (k) => { const b = one(k); if (!b) return null; const src = ctx.createBufferSource(); src.buffer = b; src.loop = true; src.loopStart = LOOPS[k] ? PAD : 0.06; src.loopEnd = LOOPS[k] ? PAD + LOOPS[k] : b.duration - 0.06; const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 18000; const lg = ctx.createGain(); lg.gain.value = 0; src.connect(f); f.connect(lg); lg.connect(g); src.start(ctx.currentTime, Math.random() * (b.duration - 1)); const L = { src, f, g: lg }; rec.push(L); return L; };
  // the A-10's two TF34s: one recording at full power, pitched down for low power, and a second copy of it for the roar
  const loopL = A10 ? (A10rec ? layer('a10_engine') : null) : layer('jet_loop'), roarL = A10 ? (A10rec ? layer('a10_engine') : null) : layer('jet_roar');
  if (loopL) { wg.gain.value = 0.03; rg.gain.value = 0.25; }
  if (A10rec) wg.gain.value = rg.gain.value = 0; // the recording has the TF34's whine and rumble in it
  let wake = cold ? 0 : 1; // 0..1 through an A-10 engine start
  // where the jet has been: sound left it a moment ago, so you hear it where it was, not where it is
  const hist = []; let dead = false, lastT = ctx.currentTime, spool = 0, burner = 0, abWas = false, wasInside = null;
  return safe({
    // rpm 0..1, ab 0/1, vol (before distance), at = where the jet is, inside = you're in its cockpit,
    // info = { vx, vy, vz (velocity), fx, fy, fz (nose direction), sp (airspeed), me (it's your own jet) }
    update(rpm, ab, vol, at, inside, info) {
      if (dead) return; const t = ctx.currentTime, dt = Math.min(0.25, Math.max(0, t - lastT)); lastT = t;
      // turbines take a moment to wind up, and a little longer to wind down
      spool = wasInside === null ? rpm : spool + (rpm - spool) * Math.min(1, dt * (rpm > spool ? 1.1 : 0.7));
      burner += ((ab ? 1 : 0) - burner) * Math.min(1, dt * 4);
      let src = at, dop = 1, dist = 0, front = 0.5, rear = 0.5;
      if (at && info && !info.me && !inside) {
        hist.push({ t, x: at.x, y: at.y, z: at.z, vx: info.vx, vy: info.vy, vz: info.vz, fx: info.fx, fy: info.fy, fz: info.fz });
        while (hist.length > 2 && t - hist[1].t > 14) hist.shift();
        // the newest place whose sound has had time to reach you
        let e = hist[0];
        for (let i = hist.length - 1; i >= 0; i--) { const h = hist[i]; if ((t - h.t) * C_AIR >= Math.hypot(h.x - LIS.x, h.y - LIS.y, h.z - LIS.z)) { e = h; break; } }
        src = e; dist = Math.hypot(e.x - LIS.x, e.y - LIS.y, e.z - LIS.z) || 1;
        const ux = (LIS.x - e.x) / dist, uy = (LIS.y - e.y) / dist, uz = (LIS.z - e.z) / dist;
        // Doppler: higher coming in, lower going away (your own speed counts too)
        const vs = e.vx * ux + e.vy * uy + e.vz * uz, vl = LIS.vx * ux + LIS.vy * uy + LIS.vz * uz;
        dop = Math.max(0.6, Math.min(1.5, (C_AIR - vl) / Math.max(40, C_AIR - vs))); // kept within a range that still sounds like an engine
        // the intake whine carries forward, the exhaust roar backward
        const c = e.fx * ux + e.fy * uy + e.fz * uz; front = Math.max(0, c); rear = Math.max(0, Math.min(1, (0.2 - c) / 1.2));
      } else if (at) { hist.length = 0; dist = Math.hypot(at.x - LIS.x, at.y - LIS.y, at.z - LIS.z); }
      const near = inside ? 1 : Math.min(1, 500 / (120 + dist)), fw = 0.6 + 0.8 * front, bk = 0.6 + 0.8 * rear, tc = inside === wasInside ? 0.08 : 0.01;
      wasInside = inside;
      if (A10rec) { // a turbofan with no afterburner: the recording is full power, so it plays at its own pitch there
        wake = Math.min(1, wake + dt / 6); const wp = 0.35 + 0.65 * wake, wv = Math.pow(wake, 1.6); // starting: the whine climbs out of silence
        loopL.src.playbackRate.setTargetAtTime((0.68 + spool * 0.32) * wp * dop, t, tc); loopL.g.gain.setTargetAtTime(1.7 * wv * (0.45 + spool * 0.55) * (inside ? 1 : 0.5 + 0.5 * fw), t, 0.2); loopL.f.frequency.setTargetAtTime(inside ? 1400 : 16000, t, 0.2);
        roarL.src.playbackRate.setTargetAtTime((0.7 + spool * 0.3) * wp * dop * 0.98, t, tc); roarL.g.gain.setTargetAtTime(0.8 * wv * spool * spool * (inside ? 0.6 : bk), t, 0.2); roarL.f.frequency.setTargetAtTime(inside ? 600 : 9000, t, 0.2);
      } else {
      if (loopL) { loopL.src.playbackRate.setTargetAtTime((0.75 + spool * 0.45) * dop, t, tc); loopL.g.gain.setTargetAtTime(1.6 * (0.5 + spool * 0.5) * (inside ? 1 : 0.5 + 0.5 * fw), t, 0.2); loopL.f.frequency.setTargetAtTime(inside ? 1200 : 16000, t, 0.2); }
      if (roarL) { roarL.src.playbackRate.setTargetAtTime((0.85 + spool * 0.2) * dop, t, tc); roarL.g.gain.setTargetAtTime(1.4 * (spool * 0.6 + burner * 0.9) * (inside ? 1 : bk), t, 0.2); roarL.f.frequency.setTargetAtTime(inside ? 700 : 14000, t, 0.2); }
      }
      wh.frequency.setTargetAtTime((700 + spool * 2400) * dop, t, tc); wf.frequency.setTargetAtTime((1400 + spool * 4200) * dop, t, tc);
      wg.gain.setTargetAtTime((loopL ? 0.03 : 0.12) * (inside ? 0.6 : fw), t, 0.2);
      rf.frequency.setTargetAtTime(inside ? 300 + spool * 500 : (500 + spool * 1600 + burner * 1800) * dop, t, tc);
      rg.gain.setTargetAtTime((loopL ? 0.25 : 0.9) * (inside ? 1 : bk), t, 0.2);
      lo.frequency.setTargetAtTime(38 * dop, t, tc);
      lg.gain.setTargetAtTime(burner * (inside ? 0.5 : 0.35 * bk), t, 0.2);
      cg.gain.setTargetAtTime(burner * (inside ? 0.06 : 0.25 + 0.6 * rear), t, 0.15);
      if (A10rec) { wg.gain.setTargetAtTime(0, t, 0.05); rg.gain.setTargetAtTime(0, t, 0.05); }
      // lighting the afterburner: a deep thump you feel
      if (ab && !abWas && spool > 0.5) noise(t, 0.6, 70, 0.8, inside ? 1.2 : 1.8 * bk, 'lowpass', g, 0.01, 35);
      abWas = !!ab;
      g.gain.setTargetAtTime(vol * near * (0.05 + spool * 0.12 + burner * 0.12), t, 0.2);
      // the air takes the top off with distance: a far jet is a rumble
      air.frequency.setTargetAtTime(inside ? 18000 : Math.max(900, 18000 * 260 / (260 + dist)), t, 0.15);
      const s = Math.min(1, (info?.sp || 0) / 280);
      af.frequency.setTargetAtTime(inside ? 700 + s * 1400 : (600 + s * 1600) * dop, t, 0.2);
      ag.gain.setTargetAtTime(vol * (inside ? 0.03 + 0.22 * s * s : 0.5 * s * s * Math.max(0, 1 - dist / 450)), t, 0.2);
      if (inside) { if (pan) placePan(pan, { x: LIS.x + Math.sin(LIS.yaw) * -1, y: LIS.y, z: LIS.z - Math.cos(LIS.yaw) }, t); }
      else placePan(pan, src, t);
    },
    real: A10 ? A10rec : true,
    // down: the engines are shut down (an A-10 winds down on its own recording); otherwise the sound just goes
    stop(down = false) {
      if (dead) return; dead = true; const t = ctx.currentTime; ag.gain.setTargetAtTime(0, t, 0.3);
      if (down && A10rec) {
        for (const L of rec) { L.src.playbackRate.cancelScheduledValues(t); L.src.playbackRate.setValueAtTime(L.src.playbackRate.value, t); L.src.playbackRate.linearRampToValueAtTime(0.22, t + 7); }
        g.gain.setTargetAtTime(0, t + 0.5, 2.2);
        setTimeout(() => { for (const o of [wh, rs, lo, cs, as, ...rec.map(r => r.src)]) try { o.stop(); } catch {} }, 9000); return;
      }
      g.gain.setTargetAtTime(0, t, 0.3); setTimeout(() => { for (const o of [wh, rs, lo, cs, as, ...rec.map(r => r.src)]) try { o.stop(); } catch {} }, 1500);
    },
  });
}
// ---------- the MV-22B Osprey, made up from what makes its sound (no recording we could use; see README):
// two 11.6 m three-bladed proprotors at 397 rpm in a hover (a deep beat of about 20 blade passes a second, each one
// a low thump with a slap of air on top; the two rotors drift in and out of step), 333 rpm with the nacelles
// forward (a lower, buzzier prop note); the broadband hiss of the blades ("a pit of hissing snakes"), pulsing
// with the beat; and the two Rolls-Royce AE 1107C turboshafts' whine and the gearboxes' tone, which is most of
// what you hear inside. Far away only the beat is left.
let rotorBufs = null;
function rotorBuffers() {
  if (rotorBufs) return rotorBufs;
  const sr = ctx.sampleRate, bpf = 3 * 397 / 60, N = 20, len = Math.round(sr * N / bpf), mk = (seed, slapF) => {
    const b = ctx.createBuffer(1, len, sr), d = b.getChannelData(0); let r = seed; const rnd = () => ((r = (r * 16807) % 2147483647) / 2147483647) * 2 - 1;
    let lp = 0, bp1 = 0, bp2 = 0;
    for (let k = 0; k < N; k++) { const t0 = Math.round(k * len / N), amp = 0.85 + 0.15 * rnd(), slap = 0.75 + 0.25 * rnd();
      for (let i = 0; i < len; i++) { const n = (i - t0 + len) % len, t = n / sr; if (t > 0.045) continue; const e = Math.exp(-t * 95), e2 = Math.exp(-t * 260);
        d[i] += amp * (Math.sin(2 * Math.PI * 62 * t) * e * 0.9 + Math.sin(2 * Math.PI * 124 * t) * e * 0.25) + slap * rnd() * e2 * 0.5; } }
    // soften the slap into a band (a two-pole resonator) and keep the thump
    const w = 2 * Math.PI * slapF / sr, q = 0.6, a = Math.exp(-w / (2 * q));
    for (let pass = 0; pass < 2; pass++) for (let i = 0; i < len; i++) { lp += (d[i] - lp) * 0.35; bp1 = a * bp1 + (1 - a) * (d[i] - lp); bp2 = a * bp2 + (1 - a) * bp1; if (pass) d[i] = lp * 0.9 + bp2 * 1.6; }
    let m = 0; for (let i = 0; i < len; i++) m = Math.max(m, Math.abs(d[i])); for (let i = 0; i < len; i++) d[i] /= m || 1;
    return b; };
  return (rotorBufs = { a: mk(7, 700), b: mk(19, 640), bpf });
}
export function ospreyVoice() {
  if (!ctx) return null;
  const R = rotorBuffers();
  const g = ctx.createGain(); g.gain.value = 0;
  const air = ctx.createBiquadFilter(); air.type = 'lowpass'; air.frequency.value = 18000; air.Q.value = 0.5; g.connect(air);
  // the two rotors
  const rot = [R.a, R.b].map((b, i) => { const src = ctx.createBufferSource(); src.buffer = b; src.loop = true; const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 2500; const gg = ctx.createGain(); gg.gain.value = 0.5; src.connect(f); f.connect(gg); gg.connect(g); src.start(ctx.currentTime, Math.random() * b.duration + i * 0.013); return { src, f, g: gg }; });
  // the hiss, beating with the blades
  const hs = ctx.createBufferSource(); hs.buffer = noiseBuf; hs.loop = true; const hf = ctx.createBiquadFilter(); hf.type = 'bandpass'; hf.frequency.value = 3600; hf.Q.value = 0.8; const hg = ctx.createGain(); hg.gain.value = 0;
  const am = ctx.createOscillator(); am.type = 'sine'; const amg = ctx.createGain(); amg.gain.value = 0; am.connect(amg); amg.connect(hg.gain);
  hs.connect(hf); hf.connect(hg); hg.connect(g);
  // turbines and gearboxes
  const t1 = ctx.createOscillator(); t1.type = 'sawtooth'; const t2 = ctx.createOscillator(); t2.type = 'triangle'; const tf = ctx.createBiquadFilter(); tf.type = 'bandpass'; tf.Q.value = 5; const tg = ctx.createGain(); tg.gain.value = 0;
  t1.connect(tf); t2.connect(tf); tf.connect(tg); tg.connect(g);
  const gb = ctx.createOscillator(); gb.type = 'square'; const gbf = ctx.createBiquadFilter(); gbf.type = 'lowpass'; gbf.frequency.value = 1200; const gbg = ctx.createGain(); gbg.gain.value = 0; gb.connect(gbf); gbf.connect(gbg); gbg.connect(g);
  // the low rumble you feel
  const rs = ctx.createBufferSource(); rs.buffer = noiseBuf; rs.loop = true; const rf = ctx.createBiquadFilter(); rf.type = 'lowpass'; rf.frequency.value = 160; const rg = ctx.createGain(); rg.gain.value = 0; rs.connect(rf); rf.connect(rg); rg.connect(g);
  const pan = panned(air); const send = ctx.createGain(); send.gain.value = 0.25; air.connect(send); send.connect(echoIn);
  for (const o of [hs, am, t1, t2, gb, rs]) o.start(ctx.currentTime, o.buffer ? Math.random() : 0);
  let dead = false, last = ctx.currentTime, spool = 0, wasIn = null;
  return safe({
    real: true,
    // rpm 0..1, coll 0..1 (power), nac (degrees, 90 up), at = where it is, inside = you're in it,
    // info = { vx, vy, vz (velocity), fx, fy, fz (nose), sp, me }
    update(rpm, coll, nac, at, inside, info) {
      if (dead) return; const t = ctx.currentTime, dt = Math.min(0.25, Math.max(0, t - last)); last = t;
      spool = wasIn === null ? rpm : spool + (rpm - spool) * Math.min(1, dt * 1.5);
      const tc = inside === wasIn ? 0.08 : 0.01; wasIn = inside;
      let dist = 0, dop = 1;
      if (at) { dist = Math.hypot(at.x - LIS.x, at.y - LIS.y, at.z - LIS.z) || 1; if (info && !inside) { const ux = (LIS.x - at.x) / dist, uy = (LIS.y - at.y) / dist, uz = (LIS.z - at.z) / dist, vs = info.vx * ux + info.vy * uy + info.vz * uz, vl = LIS.vx * ux + LIS.vy * uy + LIS.vz * uz; dop = Math.max(0.7, Math.min(1.4, (C_AIR - vl) / Math.max(60, C_AIR - vs))); } }
      const prop = Math.max(0, Math.min(1, (60 - nac) / 40)); // nacelles forward: the rotors slow to 333 rpm and buzz like propellers
      const rate = spool * (1 - prop * 0.16) * dop, load = 0.45 + 0.55 * Math.min(1, coll * 1.4);
      rot.forEach((r, i) => { r.src.playbackRate.setTargetAtTime(Math.max(0.05, rate * (1 + i * 0.004)), t, tc); r.g.gain.setTargetAtTime(spool * spool * load * (inside ? 0.45 : 0.75), t, 0.15); r.f.frequency.setTargetAtTime(inside ? 500 : 900 + prop * 2400 + load * 1200, t, 0.2); });
      am.frequency.setTargetAtTime(R.bpf * rate, t, tc);
      hf.frequency.setTargetAtTime((2600 + prop * 1800) * dop, t, tc);
      const hiss = spool * spool * load * (inside ? 0.02 : 0.11 + prop * 0.05); hg.gain.setTargetAtTime(hiss * 0.6, t, 0.2); amg.gain.setTargetAtTime(hiss * 0.5, t, 0.2);
      t1.frequency.setTargetAtTime((380 + spool * 820) * dop, t, tc); t2.frequency.setTargetAtTime((1100 + spool * 2300) * dop, t, tc); tf.frequency.setTargetAtTime((1100 + spool * 2300) * dop, t, tc);
      tg.gain.setTargetAtTime((0.02 + spool * 0.05) * (inside ? 1.4 : 0.6), t, 0.2);
      gb.frequency.setTargetAtTime(spool * 418 * dop, t, tc); gbg.gain.setTargetAtTime(inside ? spool * 0.05 : 0.004 * spool, t, 0.2);
      rg.gain.setTargetAtTime(spool * load * (inside ? 0.9 : 0.5), t, 0.2);
      const near = inside ? 1 : Math.min(1, 700 / (140 + dist));
      g.gain.setTargetAtTime(near * (inside ? 0.32 : 0.6) * Math.min(1, spool * 1.5), t, 0.2);
      air.frequency.setTargetAtTime(inside ? 4500 : Math.max(500, 18000 * 200 / (200 + dist)), t, 0.15);
      if (inside) placePan(pan, { x: LIS.x + Math.sin(LIS.yaw) * -1, y: LIS.y, z: LIS.z - Math.cos(LIS.yaw) }, t); else placePan(pan, at, t);
    },
    stop() { if (dead) return; dead = true; const t = ctx.currentTime; g.gain.setTargetAtTime(0, t, 0.5); setTimeout(() => { for (const o of [hs, am, t1, t2, gb, rs, ...rot.map(r => r.src)]) try { o.stop(); } catch {} }, 3000); },
  });
}
// a looping gun sound plays only while the game keeps saying the trigger is held (it says so every frame): if those
// calls stop (the aircraft is gone, the game is paused, anything at all), the gun is let go within half a second,
// so a burst can never be left looping
const guns = new Set(); let gunTick = null;
function watchGun(v) {
  guns.add(v);
  if (!gunTick) gunTick = setInterval(() => { const now = performance.now(); for (const g of guns) { if (g.dead()) { guns.delete(g); continue; } if (g.on() && now - g.seen > 1500) g.release(); } }, 150);
}
// the A-10's GAU-8: a recorded burst, looped while the trigger is held, then the burst's own end.
// From your own cockpit you hear the close recording; anyone else hears the strafing run, dulled by distance.
function gau8Voice() {
  const air = ctx.createBiquadFilter(); air.type = 'lowpass'; air.frequency.value = 18000; air.Q.value = 0.5;
  const lg = ctx.createGain(); lg.gain.value = 0; lg.connect(air);
  const pan = panned(air); const send = ctx.createGain(); send.gain.value = 0.3; air.connect(send); send.connect(echoIn);
  let src = null, k = null, fb = null, dead = false, lastV = 1, lastAt = null, lastNear = false;
  const me = safe({
    set(on, vol, at, near) {
      if (dead) return; const t = ctx.currentTime;
      seen.seen = performance.now();
      // letting go of the trigger may come without a level or a place: the burst's end keeps the last ones
      if (Number.isFinite(vol)) lastV = vol; else vol = lastV;
      if (at) { lastAt = at; lastNear = !!near; } else { at = lastAt; near = lastNear; }
      // the recordings haven't loaded yet: the made-up cannon stands in
      if (on && !src && !one('a10_gun')) fb = fb || cannonVoice();
      if (fb) { fb.set(on, vol, at); if (!on) { fb.stop(); fb = null; } return; }
      // from your own cockpit the gun is just ahead of you, under the nose
      placePan(pan, near ? { x: LIS.x - Math.sin(LIS.yaw), y: LIS.y - 0.5, z: LIS.z - Math.cos(LIS.yaw) } : at, t);
      const d = at && !near ? Math.hypot(at.x - LIS.x, at.y - LIS.y, at.z - LIS.z) : 0;
      air.frequency.setTargetAtTime(near ? 18000 : Math.max(700, 18000 * 300 / (300 + d)), t, 0.1);
      const v = (near ? 0.75 : 1.1) * vol;
      if (on && !src) {
        k = near || !one('a10_strafe') ? 'a10_gun' : 'a10_strafe';
        src = ctx.createBufferSource(); src.buffer = one(k); src.loop = true; src.loopStart = PAD; src.loopEnd = PAD + LOOPS[k];
        src.playbackRate.value = 0.97 + Math.random() * 0.06; src.connect(lg); src.start(t, PAD);
        lg.gain.cancelScheduledValues(t); lg.gain.setValueAtTime(0, t); lg.gain.linearRampToValueAtTime(v, t + 0.015);
      } else if (on) lg.gain.setTargetAtTime(v, t, 0.05);
      else if (src) {
        lg.gain.cancelScheduledValues(t); lg.gain.setTargetAtTime(0, t, 0.025); src.stop(t + 0.25); src = null;
        const e = one(k + '_end'); if (e) play(t, e, v, air);
      }
    },
    stop() { if (dead) return; dead = true; if (fb) fb.stop(); lg.gain.setTargetAtTime(0, ctx.currentTime, 0.05); if (src) try { src.stop(ctx.currentTime + 0.3); } catch {} },
  });
  const seen = { seen: performance.now(), dead: () => dead, on: () => !!src || !!fb, release: () => me.set(false) };
  watchGun(seen);
  return me;
}
// a rotary cannon: a 55 Hz buzz-saw with a crackle on top
export function cannonVoice(kind) {
  if (!ctx) return null;
  if (kind === 'a10') return gau8Voice();
  const g = ctx.createGain(); g.gain.value = 0;
  const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = 55; const of = ctx.createBiquadFilter(); of.type = 'lowpass'; of.frequency.value = 900; o.connect(of); of.connect(g);
  const n = ctx.createBufferSource(); n.buffer = noiseBuf; n.loop = true; const nf = ctx.createBiquadFilter(); nf.type = 'bandpass'; nf.frequency.value = 700; nf.Q.value = 0.8;
  const am = ctx.createGain(); am.gain.value = 0; const lfo = ctx.createOscillator(); lfo.type = 'square'; lfo.frequency.value = 55; const lg = ctx.createGain(); lg.gain.value = 0.6; lfo.connect(lg); lg.connect(am.gain);
  n.connect(nf); nf.connect(am); am.connect(g);
  const pan = panned(g); const send = ctx.createGain(); send.gain.value = 0.35; g.connect(send); send.connect(echoIn);
  o.start(); n.start(); lfo.start();
  let dead = false, firing = false;
  const me = safe({
    set(on, vol, at) {
      if (dead) return; const t = ctx.currentTime, b = one('cannon_shot');
      seen.seen = performance.now(); firing = !!on; if (!Number.isFinite(vol)) vol = 0;
      g.gain.setTargetAtTime(on ? (b ? 0.12 : 0.35) * vol : 0, t, on ? 0.01 : 0.05); placePan(pan, at, t);
      if (on && b) { if (!this.next || this.next < t) this.next = t; while (this.next < t + 0.2) { play(this.next, b, 0.55 * vol, pan || master, { rate: 0.95 + Math.random() * 0.12, echo: 0.25, room: 0.15 }); this.next += 1 / 16; } }
      else this.next = 0;
    },
    stop() { if (dead) return; dead = true; g.gain.setTargetAtTime(0, ctx.currentTime, 0.05); setTimeout(() => { for (const x of [o, n, lfo]) try { x.stop(); } catch {} }, 600); },
  });
  const seen = { seen: performance.now(), dead: () => dead, on: () => firing, release: () => me.set(false, 0) };
  watchGun(seen);
  return me;
}
export const listenerPos = () => LIS;
export const hasSound = k => !!one(k);

// ---------------- a distant battle going on around the match (recorded bed, looped, quiet)
let amb = null, ambWant = false;
export function startAmbience(on) {
  ambWant = on;
  if (!ctx) return;
  if (!on) { if (amb) { const a = amb; amb = null; a.g.gain.setTargetAtTime(0, ctx.currentTime, 0.6); setTimeout(() => { try { a.s.stop(); } catch {} }, 3000); } return; }
  if (amb || !samples.ambience) return;
  const s = ctx.createBufferSource(); s.buffer = samples.ambience[0]; s.loop = true;
  const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 2200;
  const g = ctx.createGain(); g.gain.value = 0; g.gain.setTargetAtTime(0.16, ctx.currentTime, 2);
  s.connect(f); f.connect(g); g.connect(master); s.start(0, Math.random() * 60);
  amb = { s, g };
}

// one recording per gun: [sound, pitch, level]. Guns that share a recording are pitched apart.
const WSND = {
  k7: ['w_m4', 1], l249: ['w_m249', 1], kr74: ['w_ak', 1], br: ['w_scar', 1], l240: ['w_m240', 1], dmr: ['w_m110', 1],
  r338: ['w_ax', 1], r50: ['w_m82', 1], pdw: ['w_p90', 1.18, 0.8], v45: ['w_hand', 0.88], mp18: ['w_hand', 1.08, 0.85],
  p9: ['w_pistol', 1, 0.9], r357: ['w_pistol', 0.82], s12: ['w_m110', 0.72, 1.1], s20: ['w_m110', 0.8, 1.05],
  ak47: ['w_ak', 0.9, 1.08], hk416: ['w_m4', 1.04], mp5: ['w_p90', 0.96, 0.8], rpk: ['w_ak', 0.96, 1.04], pkm: ['w_m240', 0.93], svd: ['w_m110', 0.92, 1.05], m24: ['w_ax', 1.12, 0.9], deagle: ['w_pistol', 0.68, 1.2],
};
const one = k => samples[k]?.[0] || null;

const OCC = new Set(['shot', 'boom', 'rocket', 'gl', 'impact', 'flesh', 'step']);
// 'mic' = sound as a body camera hears it; 'ears' = natural
export function setMicStyle(on) { audio.mic = !!on; if (!ctx || !mic) return; const t = ctx.currentTime; mic.gain.setTargetAtTime(on ? 0.75 : 0, t, 0.05); natural.gain.setTargetAtTime(on ? 0 : 1, t, 0.05); }

// muffle 0 (normal) .. 1 (almost deaf), ring 0..1 (tinnitus level); dead = total silence
export function setEars(muffle, ring, dead = false) {
  if (!ctx || !earsLP) return;
  const t = ctx.currentTime, m = Math.max(0, Math.min(1, muffle));
  // a blast dulls your hearing and makes it ring, but you still hear the fight (it used to drop to near silence)
  earsLP.frequency.setTargetAtTime(dead ? 200 : 20000 * Math.pow(1 - m, 2.2) + 700, t, 0.05);
  earsG.gain.setTargetAtTime(dead ? 0 : 1 - m * 0.45, t, dead ? 0.12 : 0.05);
  ringG.gain.setTargetAtTime(dead ? 0 : Math.max(0, Math.min(1, ring)) * 0.05, t, 0.08);
}
