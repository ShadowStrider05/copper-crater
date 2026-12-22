// Terrain height data: 7 x 7 km to play in, with mountains round the edge. Pure JS, no three.js.
export const SX = 7900, SZ = 7900;            // generated area, metres
export const X0 = -SX / 2, Z0 = -SZ / 2;
export const STEP = 5;
export const NX = SX / STEP + 1, NZ = SZ / STEP + 1;
export const PLAYX = 3500, PLAYZ = 3500;      // playable half-extents (7 x 7 km)
export const PLAY = PLAYZ;                    // kept for older callers
export const WATER = 0;

// ---------------- maps. The map is picked from the page address (#pass, #coast) before anything is built.
export const MAPS = {
  valley: { name: 'Kessel Valley', blurb: 'Rolling farmland, woods and a river, with a terraced copper mine.' },
  pass: { name: 'Highland Pass', blurb: 'A mountain road climbing through pine forest to a dam, with snow on the peaks.' },
  coast: { name: 'Saltmarsh Coast', blurb: 'Flat hedged fields, canals and a marsh running down to the sea and a harbour.' },
};
const pickId = () => { try { const h = location.hash.slice(1); return MAPS[h] ? h : 'valley'; } catch { return 'valley'; } };
export const MAPID = pickId();
export const MAP = MAPS[MAPID];
export const SITES = {};
export const RANGE = { x0: -2960, x1: -2080, z: 640, h: 0, half: 18, blend: 40 };
export const CRATER = { x: 1660, z: 250, r: 170 };
const passZ = x => 90 * Math.sin(x * 0.0008) + 30 * Math.sin(x * 0.0023 + 1);
// side valleys on the pass, north and south of the main road
const northZ = x => 1900 + 260 * Math.sin(x * 0.0009 + 2) + 80 * Math.sin(x * 0.003);
const southZ = x => -1900 + 240 * Math.sin(x * 0.001 - 1) + 70 * Math.sin(x * 0.0027 + 3);
export const VALLEYS = { passZ, northZ, southZ };
const seaZ = x => -2100 + 120 * Math.sin(x * 0.0015) + 60 * Math.sin(x * 0.004); // the coast's sea: the south of the map
if (MAPID === 'valley') {
  Object.assign(SITES, {
    start: { x: -2950, z: 110 },
    points: [
      { x: -2350, z: 130, n: 'Millbrook Farm', r: 120, kind: 'hamlet' },
      { x: -1400, z: 330, n: 'Radio Hill', r: 70, kind: 'radio' },
      { x: -430, z: 90, n: 'Kessel Village', r: 230, kind: 'village' },
      { x: 560, z: 250, n: 'Crossroads', r: 190, kind: 'town' },
      { x: 1460, z: 300, n: 'Copper Mine', r: 130, kind: 'mine' },
      { x: 2580, z: -60, n: 'River Works', r: 160, kind: 'works' },
    ],
    dspawn: [{ x: -2180, z: 200 }, { x: -1230, z: 380 }, { x: -230, z: 160 }, { x: 760, z: 320 }, { x: 1680, z: 420 }, { x: 2790, z: 40 }],
    tdm: { zone: { x0: -700, x1: -170, z0: -140, z1: 330 }, A: { x: -660, z: 260 }, B: { x: -210, z: -90 } },
  });
} else {
  CRATER.x = 99999; CRATER.r = 0;
  const pass = MAPID === 'pass';
  const at = (x, off, n, r, kind) => ({ x, z: (pass ? passZ(x) : 0) + off, n, r, kind });
  const points = pass
    ? [at(-2350, 20, "Hunter's Lodge", 110, 'hamlet'), at(-1400, 230, 'Avalanche Station', 70, 'radio'), at(-430, 0, 'Alder Village', 210, 'village'),
       at(560, 30, 'Switchback Town', 180, 'town'), at(1460, -40, 'Granite Quarry', 130, 'mine'), at(2580, 10, 'Dam Works', 160, 'works')]
    : [at(-2350, 360, 'Dairy Farm', 120, 'hamlet'), at(-1400, 140, 'Radar Dunes', 70, 'radio'), at(-430, 260, 'Marsh Village', 230, 'village'),
       at(560, 300, 'Canal Town', 190, 'town'), at(1460, 180, 'Salt Works', 150, 'works'), { x: 2580, z: seaZ(2580) + 170, n: 'Harbour', r: 160, kind: 'harbour' }];
  const dspawn = points.map((q, i) => { const nx = points[Math.min(i + 1, 5)], pv = points[Math.max(i - 1, 0)]; const dx = i < 5 ? nx.x - q.x : q.x - pv.x, dz = i < 5 ? nx.z - q.z : q.z - pv.z, l = Math.hypot(dx, dz); return { x: q.x + dx / l * 180, z: q.z + dz / l * 180 }; });
  const p3 = points[2];
  Object.assign(SITES, {
    start: { x: -2950, z: points[0].z - 20 }, points, dspawn,
    tdm: { zone: { x0: p3.x - 260, x1: p3.x + 260, z0: p3.z - 230, z1: p3.z + 230 }, A: { x: p3.x - 240, z: p3.z }, B: { x: p3.x + 240, z: p3.z } },
  });
}

export function rng(seed) {
  return () => {
    seed |= 0; seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
function hash(x, y) {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16;
  return (h & 0xffffff) / 0x7fffff - 1;
}
const fade = t => t * t * (3 - 2 * t);
export function noise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
  const u = fade(xf), v = fade(yf);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export function fbm(x, y, oct = 4) {
  let s = 0, a = 1, f = 1, n = 0;
  for (let i = 0; i < oct; i++) { s += a * noise(x * f + i * 31.7, y * f - i * 17.3); n += a; a *= 0.5; f *= 2.03; }
  return s / n;
}
export const smooth = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;

export function riverZ(x) {
  if (MAPID === 'pass') return 1e6; // no river in the mountains
  if (MAPID === 'coast') return -170 + 140 * Math.sin(x * 0.0012) + 60 * Math.sin(x * 0.0035 + 2);
  return -300 + 180 * Math.sin(x * 0.0011) + 90 * Math.sin(x * 0.0031 + 1);
}
export const RIVER_W = MAPID === 'pass' ? 0.6 : 1; // the mountain stream is narrower
export function riverDist(x, z) { const z0 = riverZ(x), dz = (riverZ(x + 1) - riverZ(x - 1)) / 2; return Math.abs(z - z0) / Math.sqrt(1 + dz * dz); }

function baseHeight(x, z) {
  if (MAPID === 'pass') return passHeight(x, z);
  if (MAPID === 'coast') return coastHeight(x, z);
  let h = 14 + fbm(x * 0.0032, z * 0.0032, 5) * 30 + fbm(x * 0.0009 + 9, z * 0.0009 - 4, 3) * 34;
  h += Math.pow(1 - Math.abs(fbm(x * 0.0018 - 3, z * 0.0018 + 7, 3)), 3) * 20;
  const ex = Math.abs(x) - (PLAYX + 60), ez = Math.abs(z) - (PLAYZ + 60);
  h += smooth(-40, 260, Math.max(ex, ez)) * (120 + fbm(x * 0.005, z * 0.005, 3) * 50);
  const cr = Math.hypot(x - CRATER.x, z - CRATER.z);
  h += 28 * Math.exp(-Math.pow(cr / (CRATER.r * 1.8), 2));
  // radio hill rises above its surroundings
  const p2 = SITES.points[1], rh = Math.hypot(x - p2.x, z - p2.z);
  h += 26 * Math.exp(-Math.pow(rh / 260, 2));
  return Math.max(h, 2.5);
}
function edge(x, z) { const ex = Math.abs(x) - (PLAYX + 60), ez = Math.abs(z) - (PLAYZ + 60); return smooth(-40, 260, Math.max(ex, ez)); }
function passHeight(x, z) {
  // high ridges either side of a valley road that climbs from west to east
  const dv = Math.min(Math.abs(z - passZ(x)), Math.abs(z - northZ(x)) * 1.15, Math.abs(z - southZ(x)) * 1.15), floor = 20 + (x + 3000) * 0.014;
  let h = floor + 25 + fbm(x * 0.003, z * 0.003, 5) * 40 + fbm(x * 0.0008 + 3, z * 0.0008, 3) * 70;
  h += Math.pow(1 - Math.abs(fbm(x * 0.0022 + 5, z * 0.0022 - 2, 4)), 2.5) * 60;
  h = floor + (h - floor) * smooth(40, 420, dv) + fbm(x * 0.01, z * 0.01, 2) * 3;
  const av = SITES.points[1], ra = Math.hypot(x - av.x, z - av.z); h += 22 * Math.exp(-Math.pow(ra / 200, 2));
  h += edge(x, z) * (150 + fbm(x * 0.005, z * 0.005, 3) * 60);
  return Math.max(h, 2.5);
}
function coastHeight(x, z) {
  // low fields, a sea to the south with a beach, dunes near the shore
  let h = 7 + fbm(x * 0.003, z * 0.003, 4) * 6 + fbm(x * 0.0009, z * 0.0009, 3) * 9;
  const sz = seaZ(x), ds = z - sz;
  h += Math.max(0, 1 - Math.abs(ds - 90) / 60) * (4 + fbm(x * 0.02, z * 0.02, 2) * 4); // dunes
  if (ds < 40) h = lerp(-7, h, smooth(-90, 40, ds));
  const rd = Math.hypot(x - SITES.points[1].x, z - SITES.points[1].z); h += 10 * Math.exp(-Math.pow(rd / 160, 2));
  h += edge(x, z) * (60 + fbm(x * 0.005, z * 0.005, 3) * 30) * (ds > 0 ? 1 : 0.2);
  return h;
}
export function inSea(x, z) { return MAPID === 'coast' && z < seaZ(x) + 20; }
const flatTargets = [];
function flatten() {
  flatTargets.length = 0;
  for (const s of SITES.points) flatTargets.push({ x: s.x, z: s.z, r: s.r, h: baseHeight(s.x, s.z) });
  RANGE.h = baseHeight(RANGE.x0 + 10, RANGE.z);
}
function rawHeight(x, z) {
  let h = baseHeight(x, z);
  for (const f of flatTargets) {
    const d = Math.hypot(x - f.x, z - f.z); if (d > f.r + 80) continue;
    h = lerp(h, f.h + (h - f.h) * 0.25, 1 - smooth(f.r * 0.7, f.r + 80, d));
  }
  const rd = riverDist(x, z);
  if (!inSea(x, z)) {
    const w = RIVER_W, bed = 2.2;
    const valley = 1 - smooth(16 * w, 140 * w, rd);
    h = lerp(h, Math.min(h, bed + rd * 0.1), valley);
    h = lerp(h, bed - 3.9, 1 - smooth(6 * w, 15 * w, rd));
  }
  const cr = Math.hypot(x - CRATER.x, z - CRATER.z);
  if (cr < CRATER.r + 30) {
    const t = cr / CRATER.r, L = Math.floor(t * 6), fr = t * 6 - L;
    const target = 6 + 7 * L + 7 * smooth(0.78, 1, fr);
    h = lerp(h, Math.min(h, target), smooth(CRATER.r + 20, CRATER.r - 10, cr));
  }
  if (x > RANGE.x0 - 60 && x < RANGE.x1 + 60) {
    const dz = Math.abs(z - RANGE.z), ex = Math.max(RANGE.x0 - x, x - RANGE.x1, 0);
    h = lerp(h, RANGE.h, (1 - smooth(RANGE.half, RANGE.half + RANGE.blend, dz)) * (1 - smooth(0, 50, ex)));
  }
  return h;
}

export const H = new Float32Array(NX * NZ);
export function generate(onRow) {
  flatten();
  for (let j = 0; j < NZ; j++) {
    const z = Z0 + j * STEP;
    for (let i = 0; i < NX; i++) H[i + j * NX] = rawHeight(X0 + i * STEP, z);
    if (onRow && j % 40 === 0) onRow(j / NZ);
  }
}
export function heightAt(x, z) {
  let fx = (x - X0) / STEP, fz = (z - Z0) / STEP;
  fx = Math.min(NX - 1.0001, Math.max(0, fx)); fz = Math.min(NZ - 1.0001, Math.max(0, fz));
  const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j;
  const k = i + j * NX, h00 = H[k], h10 = H[k + 1], h01 = H[k + NX], h11 = H[k + NX + 1];
  if (u + v <= 1) return h00 + (h10 - h00) * u + (h01 - h00) * v;
  return h11 + (h01 - h11) * (1 - u) + (h10 - h11) * (1 - v);
}
export function normalAt(x, z, out = { x: 0, y: 1, z: 0 }) {
  const e = 1.0, hx = heightAt(x + e, z) - heightAt(x - e, z), hz = heightAt(x, z + e) - heightAt(x, z - e);
  const l = Math.hypot(hx, 2 * e, hz); out.x = -hx / l; out.y = 2 * e / l; out.z = -hz / l; return out;
}
export function inCrater(x, z) { return Math.hypot(x - CRATER.x, z - CRATER.z) < CRATER.r; }
export function onLane(x, z, pad = 0) { return x > RANGE.x0 - 20 && x < RANGE.x1 + 20 && Math.abs(z - RANGE.z) < RANGE.half + pad; }
export const roads = []; // filled by the layout: [{ax,az,bx,bz,w}]
// roads are looked up through a 100 m grid (there are hundreds of road pieces on the big maps)
const RG = 100; let rgrid = null, rgridN = -1;
function roadGrid() {
  rgrid = new Map(); rgridN = roads.length;
  for (const r of roads) {
    const pad = r.w + 32;
    for (let i = Math.floor((Math.min(r.ax, r.bx) - pad) / RG); i <= Math.floor((Math.max(r.ax, r.bx) + pad) / RG); i++)
      for (let j = Math.floor((Math.min(r.az, r.bz) - pad) / RG); j <= Math.floor((Math.max(r.az, r.bz) + pad) / RG); j++) {
        const k = i * 4096 + j; let l = rgrid.get(k); if (!l) rgrid.set(k, l = []); l.push(r);
      }
  }
}
const NOROADS = [];
export function roadDist(x, z) {
  if (rgridN !== roads.length) roadGrid();
  let best = 1e9;
  for (const r of rgrid.get(Math.floor(x / RG) * 4096 + Math.floor(z / RG)) || NOROADS) {
    if (x < Math.min(r.ax, r.bx) - 30 || x > Math.max(r.ax, r.bx) + 30 || z < Math.min(r.az, r.bz) - 30 || z > Math.max(r.az, r.bz) + 30) continue;
    const dx = r.bx - r.ax, dz = r.bz - r.az, L = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - r.ax) * dx + (z - r.az) * dz) / L));
    best = Math.min(best, Math.hypot(x - r.ax - dx * t, z - r.az - dz * t) - r.w);
  }
  return best;
}
export function surfaceAt(x, z) {
  const h = heightAt(x, z);
  if (h < WATER + 0.05) return 'water';
  if (onLane(x, z, 2) || roadDist(x, z) < 0) return 'gravel';
  if (inCrater(x, z)) return 'rock';
  if (normalAt(x, z).y < 0.8) return 'rock';
  if (riverDist(x, z) < 22) return 'dirt';
  return 'grass';
}
// how thick the grass is here (0..1); used both to draw it and to hide people lying in it
export function grassCover(x, z) {
  const h = heightAt(x, z);
  if (h < WATER + 0.25 || inCrater(x, z) || onLane(x, z, 1) || roadDist(x, z) < 0.5) return 0;
  if (normalAt(x, z).y < 0.84 || (MAPID === 'pass' && h > 160)) return 0;
  return Math.max(0, Math.min(1, 0.7 + fbm(x * 0.008 - 5, z * 0.008 + 3, 2) * 1.2));
}
