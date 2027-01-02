// Terrain height data: 7 x 7 km maps (10 x 10 km for Korvan Delta), with mountains round the edge. Pure JS, no three.js.
// Harrow Reach (the campaign's 60 km world) is different: its land comes from reach.js and is streamed in tiles around
// the players by stream.js, so heightAt() asks the stream there instead of one big height grid.
import { initWorld, riverDistW, inSeaW, townEdgeW, RIVERS, worldHeight } from './reach.js';
// ---------------- maps. The map is picked from the page address (#pass, #coast, #delta), or else the last map played, before anything is built.
export const MAPS = {
  valley: { name: 'Kessel Valley', blurb: 'Rolling farmland, woods and a river, with a terraced copper mine.' },
  pass: { name: 'Highland Pass', blurb: 'A mountain road climbing through pine forest to a dam, with snow on the peaks.' },
  coast: { name: 'Saltmarsh Coast', blurb: 'Flat hedged fields, canals and a marsh running down to the sea and a harbour.' },
  delta: { name: 'Korvan Delta', blurb: '10 x 10 km border region: a port city where the river fans out into the sea, farmland and towns, and hills with an airfield. Built for Operations.' },
  basin: { name: 'Calder Basin', blurb: '20 x 20 km valley with the city of Calder in the middle: about 3 km of streets and multi-storey buildings on both banks of a river, villages, farms, forest and hills, an airstrip for each side. Operations only.', ops: true },
  reach: { name: 'Harrow Reach', blurb: 'The campaign\'s world: one 60 x 60 km map with nine cities, 34 towns and 84 villages, three rivers, lakes, a coast and mountains, streamed in around you. Campaign only, made for the WildHavenGames™ launcher on PC.', camp: true },
};
// the campaign's map: only the campaign is played there
export const campOnly = id => !!MAPS[id]?.camp;
// maps that only Operations can be played on
export const opsOnly = id => !!MAPS[id]?.ops || !!MAPS[id]?.camp;
// a map in the address wins (links, joining a match); otherwise the map you last played, saved in this browser; otherwise Kessel Valley
const LAST_MAP = 'cc-map';
const pickId = () => {
  try { const h = location.hash.slice(1); if (MAPS[h]) return h; } catch {}
  try { const s = globalThis.localStorage?.getItem(LAST_MAP); if (MAPS[s]) return s; } catch {}
  return 'valley';
};
// called once a map has finished building, so a map that fails to load is never the one picked next time
export function rememberMap() { try { globalThis.localStorage?.setItem(LAST_MAP, MAPID); } catch {} }
// the map's size and everything else map-specific is set by setMap(); the world can be rebuilt for another map in place
export let MAPID, MAP, BIG, HUGE, SX, SZ, X0, Z0, NX, NZ, PLAYX, PLAYZ, PLAY, RIVER_W, CHANNELS, H;
export let STEP = 5; // metres between height samples (10 on the 20 km map; on Harrow Reach H is only the far-off 32 m grid)
// streaming (Harrow Reach): heightAt() asks the stream for the close-up tiles, which falls back to the 32 m grid
export let STREAM = false;
export const STREAMH = { get: null, coarse: null };
export const WATER = 0;

export const SITES = {};
export const RANGE = { x0: -2960, x1: -2080, z: 640, h: 0, half: 18, blend: 40 };
export const CRATER = { x: 1660, z: 250, r: 170 };
const RANGE0 = { ...RANGE }, CRATER0 = { ...CRATER };
const passZ = x => 90 * Math.sin(x * 0.0008) + 30 * Math.sin(x * 0.0023 + 1);
// side valleys on the pass, north and south of the main road
const northZ = x => 1900 + 260 * Math.sin(x * 0.0009 + 2) + 80 * Math.sin(x * 0.003);
const southZ = x => -1900 + 240 * Math.sin(x * 0.001 - 1) + 70 * Math.sin(x * 0.0027 + 3);
export const VALLEYS = { passZ, northZ, southZ };
const seaZ = x => -2100 + 120 * Math.sin(x * 0.0015) + 60 * Math.sin(x * 0.004); // the coast's sea: the south of the map
function initSites() {
  for (const k of Object.keys(SITES)) delete SITES[k];
  Object.assign(RANGE, RANGE0); Object.assign(CRATER, CRATER0);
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
} else if (MAPID === 'reach') {
  // the campaign fills these in from the war (where each side holds); a placeholder until then
  CRATER.x = 99999; CRATER.r = 0;
  const W = initWorld(), P = W.bases.P || { x: -20000, z: -19000 }, E = W.bases.E || { x: 20000, z: 3000 };
  Object.assign(RANGE, { x0: P.x - 12, x1: P.x + 868, z: P.z + 26 }); // (no range here: this only places the start, inside the HQ)
  const points = W.cities.slice(0, 6).map(c => ({ x: c.x, z: c.z, n: c.n, r: 200, kind: 'city' }));
  Object.assign(SITES, { start: { x: P.x, z: P.z }, points, dspawn: points.map(q => ({ x: q.x + 300, z: q.z })), ops: [], defHQ: { x: E.x, z: E.z },
    tdm: { zone: { x0: P.x - 260, x1: P.x + 260, z0: P.z - 230, z1: P.z + 230 }, A: { x: P.x - 240, z: P.z }, B: { x: P.x + 240, z: P.z } } });
} else if (MAPID === 'basin') {
  CRATER.x = 99999; CRATER.r = 0;
  Object.assign(RANGE, { x0: -8000, x1: -7120, z: -6900 });
  const points = [
    { x: -6200, z: -5200, n: 'Millford', r: 200, kind: 'village' },
    { x: -3600, z: -2400, n: 'Signal Hill', r: 70, kind: 'radio' },
    { x: -150, z: -250, n: 'Calder Square', r: 220, kind: 'city' },
    { x: 1250, z: -1050, n: 'Calder Rail Yard', r: 180, kind: 'city' },
    { x: 4300, z: 3100, n: 'Ashgrove Works', r: 160, kind: 'works' },
    { x: 6900, z: 6100, n: 'Hollow Ridge', r: 70, kind: 'radio' },
  ];
  const dspawn = points.map((q, i) => { const nx = points[Math.min(i + 1, 5)], pv = points[Math.max(i - 1, 0)]; const dx = i < 5 ? nx.x - q.x : q.x - pv.x, dz = i < 5 ? nx.z - q.z : q.z - pv.z, l = Math.hypot(dx, dz); return { x: q.x + dx / l * (q.r + 60), z: q.z + dz / l * (q.r + 60) }; });
  const ops = [
    { x: -7000, z: 2500, n: 'Kestrel Battery', r: 90, kind: 'artillery' }, { x: 5500, z: -6500, n: 'Quarry Battery', r: 90, kind: 'artillery' },
    { x: -2500, z: 6500, n: 'West AA Site', r: 80, kind: 'aa' }, { x: 8300, z: -1900, n: 'East AA Site', r: 80, kind: 'aa' },
    { x: -8200, z: 7300, n: 'Fenwick Mast', r: 60, kind: 'comms' }, { x: 3000, z: -8000, n: 'Brae Hill Mast', r: 60, kind: 'comms' },
    { x: -4800, z: 4200, n: 'Crash Site Alpha', r: 70, kind: 'crash' }, { x: 2500, z: 6800, n: 'Crash Site Bravo', r: 70, kind: 'crash' },
    { x: -1500, z: -6800, n: 'Mayor\'s Villa', r: 80, kind: 'villa' }, { x: 7600, z: 4600, n: 'Lakeside Villa', r: 80, kind: 'villa' },
    { x: -5800, z: -900, n: 'Motor Pool', r: 90, kind: 'motorpool' }, { x: 4600, z: -4100, n: 'Depot Motor Pool', r: 90, kind: 'motorpool' },
    { x: -9000, z: -2700, n: 'Ordnance Bunker', r: 70, kind: 'cache' }, { x: 9000, z: -5200, n: 'Hill Bunker', r: 70, kind: 'cache' },
  ];
  Object.assign(SITES, {
    start: { x: -8200, z: -7600 }, points, dspawn, ops, defHQ: { x: 8500, z: 2500 },
    tdm: { zone: { x0: points[2].x - 260, x1: points[2].x + 260, z0: points[2].z - 230, z1: points[2].z + 230 }, A: { x: points[2].x - 240, z: points[2].z }, B: { x: points[2].x + 240, z: points[2].z } },
  });
} else if (MAPID === 'delta') {
  CRATER.x = 99999; CRATER.r = 0;
  Object.assign(RANGE, { x0: 560, x1: 1440, z: 4300 });
  const points = [
    { x: -3930, z: 700, n: 'Korvan Port', r: 300, kind: 'port' },
    { x: -2300, z: 1050, n: 'Delta Village', r: 230, kind: 'village' },
    { x: -620, z: 950, n: 'Riverside Town', r: 200, kind: 'town' },
    { x: 1150, z: 900, n: 'Fuel Depot', r: 170, kind: 'depot' },
    { x: 2650, z: 120, n: 'Radar Ridge', r: 90, kind: 'radio' },
    { x: 3800, z: -1600, n: 'Korvan Airfield', r: 320, kind: 'airfield' },
  ];
  const dspawn = points.map((q, i) => { const nx = points[Math.min(i + 1, 5)], pv = points[Math.max(i - 1, 0)]; const dx = i < 5 ? nx.x - q.x : q.x - pv.x, dz = i < 5 ? nx.z - q.z : q.z - pv.z, l = Math.hypot(dx, dz); return { x: q.x + dx / l * (q.r + 60), z: q.z + dz / l * (q.r + 60) }; });
  // places that only Operations uses for its objectives (the Frontline points, towns, bridges and warehouses are used too)
  const ops = [
    { x: 1850, z: -2650, n: 'Hollow Battery', r: 90, kind: 'artillery' }, { x: -1150, z: -2900, n: 'Marsh Battery', r: 90, kind: 'artillery' },
    { x: 2850, z: -3550, n: 'North AA Site', r: 80, kind: 'aa' }, { x: 350, z: 2950, n: 'South AA Site', r: 80, kind: 'aa' },
    { x: -2650, z: -2350, n: 'Reedmoor Mast', r: 60, kind: 'comms' }, { x: 2250, z: 3250, n: 'Kestrel Hill Mast', r: 60, kind: 'comms' },
    { x: -450, z: -1750, n: 'Crash Site Alpha', r: 70, kind: 'crash' }, { x: 4100, z: 2450, n: 'Crash Site Bravo', r: 70, kind: 'crash' },
    { x: -1550, z: 3350, n: 'Governor\'s Villa', r: 80, kind: 'villa' }, { x: 3350, z: 1550, n: 'Colonel\'s Villa', r: 80, kind: 'villa' },
    { x: 550, z: -3350, n: 'Motor Pool', r: 90, kind: 'motorpool' }, { x: -3300, z: -3550, n: 'Ordnance Bunker', r: 70, kind: 'cache' },
  ];
  Object.assign(SITES, {
    start: { x: -3750, z: 3800 }, points, dspawn, ops, defHQ: { x: 4300, z: -3900 },
    tdm: { zone: { x0: points[2].x - 260, x1: points[2].x + 260, z0: points[2].z - 230, z1: points[2].z + 230 }, A: { x: points[2].x - 240, z: points[2].z }, B: { x: points[2].x + 240, z: points[2].z } },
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
  if (MAPID === 'delta') return 220 + 260 * Math.sin(x * 0.0006) + 90 * Math.sin(x * 0.0021 + 1);
  if (MAPID === 'basin') return 600 * Math.sin(x * 0.00021 + 0.9) + 200 * Math.sin(x * 0.0012 + 2) + 60 * Math.sin(x * 0.0041);
  return -300 + 180 * Math.sin(x * 0.0011) + 90 * Math.sin(x * 0.0031 + 1);
}
// the delta: west of SPLIT the river fans out into three channels down to the sea
export const SPLIT = -1600;
const brOff = x => 1300 * smooth(SPLIT, -4300, x);

function chDist(c, x, z) { const z0 = c.z(x), dz = (c.z(x + 1) - c.z(x - 1)) / 2; return Math.abs(z - z0) / Math.sqrt(1 + dz * dz); }
// distance to the river; a narrower channel counts as farther away, so it's carved narrower
export function riverDist(x, z) {
  if (STREAM) return riverDistW(x, z);
  if (MAPID !== 'delta') { const z0 = riverZ(x), dz = (riverZ(x + 1) - riverZ(x - 1)) / 2; return Math.abs(z - z0) / Math.sqrt(1 + dz * dz); }
  let best = chDist(CHANNELS[0], x, z);
  if (x < SPLIT + 20) for (let i = 1; i < 3; i++) { const c = CHANNELS[i]; best = Math.min(best, chDist(c, x, z) * RIVER_W / c.w); }
  return best;
}
export const seaX = z => -4350 + 150 * Math.sin(z * 0.0012) + 60 * Math.sin(z * 0.004 + 1); // the delta's sea: the west of the map
export const AIRSTRIP = { x0: 2950, x1: 4650, z: -1720, half: 32, blend: 130, h: 0 };
// runways jets fly from (Korvan Delta): the attackers' field by their HQ, and Korvan Airfield for the defenders.
// dir: which way take-offs roll along x (+1 east, -1 west); at: whose HQ it serves
export const FIELDS = [];
const inField = (f, x, z, pad) => x > f.x0 - pad && x < f.x1 + pad && Math.abs(z - f.z) < 400;

function baseHeight(x, z) {
  if (MAPID === 'pass') return passHeight(x, z);
  if (MAPID === 'coast') return coastHeight(x, z);
  if (MAPID === 'delta') return deltaHeight(x, z);
  if (MAPID === 'basin') return basinHeight(x, z);
  let h = 14 + fbm(x * 0.0032, z * 0.0032, 5) * 30 + fbm(x * 0.0009 + 9, z * 0.0009 - 4, 3) * 34;
  h += Math.pow(1 - Math.abs(fbm(x * 0.0018 - 3, z * 0.0018 + 7, 3)), 3) * 20;
  const ex = Math.abs(x) - (PLAYX + 60), ez = Math.abs(z) - (PLAYZ + 60);
  h += smooth(-40, 260, Math.max(ex, ez)) * (120 + fbm(x * 0.005, z * 0.005, 3) * 50) + crags(x, z, smooth(60, 700, Math.max(ex, ez))) * 0.8;
  const cr = Math.hypot(x - CRATER.x, z - CRATER.z);
  h += 28 * Math.exp(-Math.pow(cr / (CRATER.r * 1.8), 2));
  // radio hill rises above its surroundings
  const p2 = SITES.points[1], rh = Math.hypot(x - p2.x, z - p2.z);
  h += 26 * Math.exp(-Math.pow(rh / 260, 2));
  return Math.max(h, 2.5);
}
// the mountains round the edge of a map, past where you can go: sharp ridges and peaks with steep faces (ridged noise,
// sharpened), rising further out. k: how far into the mountains (0 to 1)
export function crags(x, z, k) {
  if (k <= 0) return 0;
  let r = 0, a = 1, f = 0.0021;
  for (let o = 0; o < 4; o++) { const n = 1 - Math.abs(fbm(x * f + o * 17.3, z * f - o * 9.1, 2)); r += Math.pow(n, 2.6) * a; a *= 0.48; f *= 2.1; }
  return k * (60 + r * 260);
}
function edge(x, z) { const ex = Math.abs(x) - (PLAYX + 60), ez = Math.abs(z) - (PLAYZ + 60); return smooth(-40, 260, Math.max(ex, ez)); }
function passHeight(x, z) {
  // high ridges either side of a valley road that climbs from west to east
  const dv = Math.min(Math.abs(z - passZ(x)), Math.abs(z - northZ(x)) * 1.15, Math.abs(z - southZ(x)) * 1.15), floor = 20 + (x + 3000) * 0.014;
  let h = floor + 25 + fbm(x * 0.003, z * 0.003, 5) * 40 + fbm(x * 0.0008 + 3, z * 0.0008, 3) * 70;
  h += Math.pow(1 - Math.abs(fbm(x * 0.0022 + 5, z * 0.0022 - 2, 4)), 2.5) * 60;
  h = floor + (h - floor) * smooth(40, 420, dv) + fbm(x * 0.01, z * 0.01, 2) * 3;
  const av = SITES.points[1], ra = Math.hypot(x - av.x, z - av.z); h += 22 * Math.exp(-Math.pow(ra / 200, 2));
  h += edge(x, z) * (150 + fbm(x * 0.005, z * 0.005, 3) * 60) + crags(x, z, smooth(60, 700, Math.max(Math.abs(x) - PLAYX, Math.abs(z) - PLAYZ)));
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
function deltaHeight(x, z) {
  // flat wet delta in the west, farmland in the middle, hills rising in the east
  const east = smooth(700, 4300, x);
  let h = 7 + fbm(x * 0.003, z * 0.003, 4) * 5 + fbm(x * 0.0009 + 4, z * 0.0009 - 7, 3) * 9;
  h += east * (38 + fbm(x * 0.0018 + 2, z * 0.0018, 4) * 34 + Math.pow(1 - Math.abs(fbm(x * 0.0025 - 6, z * 0.0025 + 1, 4)), 2.5) * 42);
  const low = 1 - smooth(-2300, -900, x);
  h = lerp(h, 3.4 + fbm(x * 0.004, z * 0.004, 3) * 2.2, low * 0.85);
  const pond = fbm(x * 0.0035 + 11, z * 0.0035 - 3, 3);
  if (low > 0.3 && pond > 0.36) h = lerp(h, -1.6, smooth(0.36, 0.5, pond) * low);
  const p = SITES.points[4], rr = Math.hypot(x - p.x, z - p.z); h += 30 * Math.exp(-Math.pow(rr / 320, 2));
  const ds = x - seaX(z);
  h += Math.max(0, 1 - Math.abs(ds - 90) / 55) * (3 + fbm(x * 0.02, z * 0.02, 2) * 3); // dunes
  if (ds < 40) h = lerp(-8, h, smooth(-120, 40, ds));
  h += edge(x, z) * (90 + fbm(x * 0.005, z * 0.005, 3) * 50) * (ds > 250 ? 1 : 0.15);
  return h;
}
// ---------- Calder Basin (20 x 20 km): the city of Calder in the middle, on both banks of the river
// the city's outline: a wobbly ring about 3 km across. townEdge > 0 inside, in metres from the edge
export const TOWN = { x: 0, z: 0 };
export function townEdge(x, z) {
  if (STREAM) return townEdgeW(x, z);
  const dx = x - TOWN.x, dz = z - TOWN.z, a = Math.atan2(dz, dx);
  return 1420 + 240 * Math.sin(2 * a + 0.7) + 160 * Math.sin(3 * a + 2.1) + 100 * Math.sin(5 * a + 0.4) - Math.hypot(dx, dz);
}
// the city's ground: level, 6 m above the river (quay walls along the banks)
export const TOWN_H = 6;
const townW = (x, z) => smooth(-450, 0, townEdge(x, z));
function basinHeight(x, z) {
  let h = 34 + fbm(x * 0.00045 + 3, z * 0.00045 - 8, 4) * 55 + fbm(x * 0.0019, z * 0.0019, 4) * 14 + fbm(x * 0.006, z * 0.006, 2) * 3;
  // highlands to the north, a lower ridge to the south
  const hi = smooth(2500, 7500, z) + smooth(-4000, -8500, z) * 0.6;
  const ridge = 1 - Math.abs(fbm(x * 0.00055 - 4, z * 0.00055 + 2, 5));
  h += hi * (30 + Math.pow(ridge, 2.2) * 190 + fbm(x * 0.0024 + 7, z * 0.0024, 3) * 25);
  // the basin drains to the river
  const rd = Math.abs(z - riverZ(x));
  h = lerp(h, 7 + fbm(x * 0.003, z * 0.003, 2) * 4, (1 - smooth(300, 2600, rd)) * 0.7);
  // the radio hills
  for (const k of [1, 5]) { const p = SITES.points[k], d = Math.hypot(x - p.x, z - p.z); h += 30 * Math.exp(-Math.pow(d / 300, 2)); }
  // Sorrel Lake, south-east of the city
  const lk = Math.hypot((x - 6100) * 0.8, z + 2600) / (800 + 260 * fbm(x * 0.002, z * 0.002, 2));
  if (lk < 1.6) h = lerp(h, -5, 1 - smooth(0.7, 1.5, lk));
  h += edge(x, z) * (200 + fbm(x * 0.004, z * 0.004, 3) * 80);
  return lk < 1.6 ? h : Math.max(h, 2.5);
}
// pavement in towns (roads, pavements, squares, building floors), 1 m cells: no grass or trees grow there
// (and rects: runways and aprons, code 1)
// (Harrow Reach keeps its pavement in 256 m tiles, made as each town is laid out: PAVE.tiles)
export const PAVE = { m: null, x0: 0, z0: 0, w: 0, h: 0, rects: [], tiles: null };
export const paveKey = (i, j) => (i + 512) * 1024 + (j + 512);
export function paved(x, z) {
  for (const r of PAVE.rects) if (x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1) return 1;
  if (PAVE.tiles) { const fx = Math.floor(x), fz = Math.floor(z), t = PAVE.tiles.get(paveKey(fx >> 8, fz >> 8)); if (!t) return 0; const v = t[(fx & 255) + ((fz & 255) << 8)]; return v === 6 ? 0 : v; } // 6: gardens and parks, grass
  const m = PAVE.m; if (!m) return 0;
  const i = Math.floor(x - PAVE.x0), j = Math.floor(z - PAVE.z0);
  return i >= 0 && j >= 0 && i < PAVE.w && j < PAVE.h ? m[i + j * PAVE.w] : 0;
}
export const nearField = (x, z, pad = 120) => FIELDS.some(f => x > f.x0 - pad && x < f.x1 + pad && Math.abs(z - f.z) < f.half + pad);
export function inSea(x, z) { return STREAM ? inSeaW(x, z) : MAPID === 'coast' ? z < seaZ(x) + 20 : MAPID === 'delta' ? x < seaX(z) + 20 : false; }
const flatTargets = [];
function flatten() {
  flatTargets.length = 0;
  if (STREAM) { FIELDS.length = 0; return; }
  for (const s of [...SITES.points, ...(SITES.ops || [])]) flatTargets.push({ x: s.x, z: s.z, r: s.r, h: Math.max(baseHeight(s.x, s.z), 2.5) });
  FIELDS.length = 0;
  if (MAPID === 'delta') {
    FIELDS.push(Object.assign(AIRSTRIP, { at: 'def', dir: -1, name: 'Korvan Airfield' }), { x0: -3300, x1: -1600, z: 4300, half: 32, blend: 130, h: 0, at: 'start', dir: 1, name: 'Southfield Strip' });
  }
  // the three smaller maps: a strip behind each side's start, 1300 m long, on the flattest ground found clear of the
  // rivers, the sea and the objectives (attackers in the west, defenders in the east, like the bigger maps)
  const SMALLF = { valley: [[-2400, 1200, 'Kessel Strip'], [2600, -1000, 'Eastfield']], pass: [[-1700, -2100, 'Lowmoor Strip'], [2000, 1700, 'Dam Road Airfield']], coast: [[-2400, 800, 'Saltmarsh Strip'], [2200, -1600, 'Harbour Airfield']] }[MAPID];
  if (SMALLF) SMALLF.forEach(([cx, cz, name], i) => FIELDS.push({ x0: cx - 650, x1: cx + 650, z: cz, half: 32, blend: 130, h: 0, at: i ? 'def' : 'start', dir: i ? -1 : 1, name, gen: true }));
  if (MAPID === 'basin') {
    FIELDS.push({ x0: -9400, x1: -7700, z: -8550, half: 32, blend: 130, h: 0, at: 'start', dir: 1, name: 'Westbrook Strip' }, { x0: 7700, x1: 9400, z: 1700, half: 32, blend: 130, h: 0, at: 'def', dir: -1, name: 'Calder Airfield' });
  }
  if (FIELDS.length) {
    for (const f of FIELDS) { let t = 0; for (let k = 0; k <= 8; k++) t += baseHeight(f.x0 + (f.x1 - f.x0) * k / 8, f.z); f.h = Math.max(2.5, t / 9); }
  }
  RANGE.h = baseHeight(RANGE.x0 + 10, RANGE.z);
}
function rawHeight(x, z) {
  if (STREAM) return worldHeight(x, z);
  let h = baseHeight(x, z);
  for (const f of flatTargets) {
    const d = Math.hypot(x - f.x, z - f.z); if (d > f.r + 80) continue;
    h = lerp(h, f.h + (h - f.h) * 0.25, 1 - smooth(f.r * 0.7, f.r + 80, d));
  }
  for (const f of FIELDS) if (inField(f, x, z, 300)) {
    const dz = Math.abs(z - f.z), ex = Math.max(f.x0 - x, x - f.x1, 0);
    h = lerp(h, f.h, (1 - smooth(f.half + 60, f.half + 60 + f.blend, dz)) * (1 - smooth(60, 260, ex)));
  }
  const tw = HUGE ? townW(x, z) : 0;
  if (tw > 0) h = lerp(h, TOWN_H, tw);
  const rd = riverDist(x, z);
  if (!inSea(x, z)) {
    const w = RIVER_W, bed = 2.2;
    const valley = (1 - smooth(16 * w, 140 * w, rd)) * (1 - tw); // through the city the river runs between quay walls
    h = lerp(h, Math.min(h, bed + rd * 0.1), valley);
    h = lerp(h, bed - 3.9, 1 - smooth(6 * w, 15 * w, rd));
  }
  if (MAPID === 'delta') { const ds = x - seaX(z); if (ds < 40) h = lerp(Math.min(h, -8), h, smooth(-120, 40, ds)); } // the sea wins over flattened sites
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

export function setMap(id) {
  MAPID = MAPS[id] ? id : 'valley'; MAP = MAPS[MAPID]; STREAM = MAPID === 'reach'; HUGE = MAPID === 'basin'; BIG = MAPID === 'delta' || HUGE || STREAM;
  STEP = STREAM ? 32 : HUGE ? 10 : 5;
  SX = STREAM ? 60800 : HUGE ? 21000 : BIG ? 10900 : 7900; SZ = SX; X0 = -SX / 2; Z0 = -SZ / 2; NX = SX / STEP + 1; NZ = SZ / STEP + 1;
  PLAYX = STREAM ? 29000 : HUGE ? 10000 : BIG ? 5000 : 3500; PLAYZ = PLAYX; PLAY = PLAYZ;
  PAVE.tiles = STREAM ? new Map() : null;
  RIVER_W = MAPID === 'pass' ? 0.6 : MAPID === 'delta' ? 1.5 : HUGE ? 1.3 : 1; // the mountain stream is narrower, the delta river wider
  PAVE.m = null; PAVE.rects.length = 0;
  CHANNELS = MAPID === 'pass' ? [] : STREAM ? RIVERS.map(c => ({ z: c.z, w: c.w, x1: c.src, name: c.name })) : MAPID !== 'delta' ? [{ z: riverZ, w: RIVER_W }] : [
  { z: riverZ, w: 1.5 },
  { z: x => riverZ(x) - brOff(x) + 70 * Math.sin(x * 0.003) * smooth(SPLIT, SPLIT - 600, x), w: 1.0, x1: SPLIT },
  { z: x => riverZ(x) + brOff(x) * 0.9 + 60 * Math.sin(x * 0.0037 + 2) * smooth(SPLIT, SPLIT - 600, x), w: 1.0, x1: SPLIT },
];
  initSites();
  if (!H || H.length !== NX * NZ) H = new Float32Array(NX * NZ);
  roads.length = 0; rgrid = null; rgridN = -1; flatTargets.length = 0;
}
// the same, a slice at a time, so the page keeps running while a new map is made.
// `saved` is this map's land as it was made before (see mapcache.js): used as it is when it fits. Returns true then.
export async function generateAsync(onRow, yieldFn, saved = null) {
  flatten();
  if (saved && saved.length === H.length) { H.set(saved); return true; }
  if (STREAM && STREAMH.coarse) { await STREAMH.coarse(H, onRow, yieldFn); return false; }
  let t = performance.now();
  for (let j = 0; j < NZ; j++) {
    const z = Z0 + j * STEP;
    for (let i = 0; i < NX; i++) H[i + j * NX] = rawHeight(X0 + i * STEP, z);
    if (performance.now() - t > 30) { onRow?.(j / NZ); await yieldFn(); t = performance.now(); }
  }
  return false;
}
export function generate(onRow) {
  flatten();
  for (let j = 0; j < NZ; j++) {
    const z = Z0 + j * STEP;
    for (let i = 0; i < NX; i++) H[i + j * NX] = rawHeight(X0 + i * STEP, z);
    if (onRow && j % 40 === 0) onRow(j / NZ);
  }
}
// the 32 m grid on Harrow Reach (stream.js uses it where no close-up tile is loaded)
export function gridHeight(x, z) {
  let fx = (x - X0) / STEP, fz = (z - Z0) / STEP;
  fx = Math.min(NX - 1.0001, Math.max(0, fx)); fz = Math.min(NZ - 1.0001, Math.max(0, fz));
  const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j;
  const k = i + j * NX, h00 = H[k], h10 = H[k + 1], h01 = H[k + NX], h11 = H[k + NX + 1];
  if (u + v <= 1) return h00 + (h10 - h00) * u + (h01 - h00) * v;
  return h11 + (h01 - h11) * (1 - u) + (h10 - h11) * (1 - v);
}
export function heightAt(x, z) {
  if (STREAM) return STREAMH.get(x, z);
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
// low causeways where a road runs through a pond or marsh (never across the river or into the sea)
export function raiseRoads() {
  for (const r of roads) {
    if (r.bridge) continue;
    const L = Math.hypot(r.bx - r.ax, r.bz - r.az), n = Math.ceil(L / 2.5);
    for (let k = 0; k <= n; k++) {
      const x = r.ax + (r.bx - r.ax) * k / n, z = r.az + (r.bz - r.az) * k / n;
      if (heightAt(x, z) > WATER + 1 || riverDist(x, z) < 40 * RIVER_W || inSea(x, z)) continue;
      const rad = r.w + 8, i0 = Math.floor((x - rad - X0) / STEP), i1 = Math.ceil((x + rad - X0) / STEP), j0 = Math.floor((z - rad - Z0) / STEP), j1 = Math.ceil((z + rad - Z0) / STEP);
      for (let j = Math.max(0, j0); j <= Math.min(NZ - 1, j1); j++) for (let i = Math.max(0, i0); i <= Math.min(NX - 1, i1); i++) {
        const d = Math.hypot(X0 + i * STEP - x, Z0 + j * STEP - z), t = 1.3 - Math.max(0, d - r.w - 1.5) * 0.35;
        if (H[i + j * NX] < t) H[i + j * NX] = t;
      }
    }
  }
}
// Calder Basin: even out every country road so a 4x4 can drive it. Each road is given a smooth profile with no stretch
// steeper than about 1 in 8, and the ground under it is laid flat across, blending back into the hillside beside it.
// skip(x, z) says where the ground must stay as it is (town streets, bridges, airfields, next to buildings).
export function gradeRoads(skip, maxG = 0.12) {
  // twice over: where two roads meet or run close, the second pass evens out what the first left
  for (let pass = 0; pass < 2; pass++) gradeOnce(skip, maxG);
}
function gradeOnce(skip, maxG) {
  const ds = 5;
  for (const r of roads) {
    if (r.bridge || r.city) continue;
    const L = Math.hypot(r.bx - r.ax, r.bz - r.az); if (L < 1) continue;
    const n = Math.ceil(L / ds), d = L / n, ux = (r.bx - r.ax) / L, uz = (r.bz - r.az) / L;
    const raw = [], px = [], pz = [];
    for (let k = 0; k <= n; k++) { px.push(r.ax + ux * d * k); pz.push(r.az + uz * d * k); raw.push(heightAt(px[k], pz[k])); }
    // smooth (ends stay where they are, so joined roads still meet), then limit the grade both ways
    const p = raw.map((h, k) => { if (k === 0 || k === n) return h; let s = 0, c = 0; for (let q = Math.max(0, k - 4); q <= Math.min(n, k + 4); q++) { s += raw[q]; c++; } return s / c; });
    for (let k = 1; k <= n; k++) p[k] = Math.min(p[k - 1] + maxG * d, Math.max(p[k - 1] - maxG * d, p[k]));
    for (let k = n - 1; k >= 0; k--) p[k] = Math.min(p[k + 1] + maxG * d, Math.max(p[k + 1] - maxG * d, p[k]));
    for (let k = 0; k <= n; k++) if (p[k] < WATER + 1.2 && raw[k] >= WATER + 1.2) p[k] = WATER + 1.2;
    // each ground point near the road takes the height of the nearest point on the road's profile
    const best = new Map(), flat = r.w + 6, pad = flat + 9 + 40;
    const i0 = Math.max(0, Math.floor((Math.min(r.ax, r.bx) - pad - X0) / STEP)), i1 = Math.min(NX - 1, Math.ceil((Math.max(r.ax, r.bx) + pad - X0) / STEP));
    const j0 = Math.max(0, Math.floor((Math.min(r.az, r.bz) - pad - Z0) / STEP)), j1 = Math.min(NZ - 1, Math.ceil((Math.max(r.az, r.bz) + pad - Z0) / STEP));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = X0 + i * STEP, z = Z0 + j * STEP, t = Math.max(0, Math.min(L, (x - r.ax) * ux + (z - r.az) * uz));
      const dist = Math.hypot(x - r.ax - ux * t, z - r.az - uz * t), k = Math.round(t / d), cur = H[i + j * NX];
      const target = p[k], delta = Math.abs(cur - target), fall = 9 + Math.min(40, delta * 2.2);
      if (dist > flat + fall) continue;
      const wt = dist <= flat ? 1 : 0.5 + 0.5 * Math.cos(Math.PI * (dist - flat) / fall);
      if (wt <= 0.001 || skip(x, z)) continue;
      const key = i + j * NX, o = best.get(key); if (!o || dist < o.dist) best.set(key, { dist, wt, target });
    }
    for (const [key, o] of best) H[key] = H[key] * (1 - o.wt) + o.target * o.wt;
  }
}
export function surfaceAt(x, z) {
  const h = heightAt(x, z);
  if (h < WATER + 0.05) return 'water';
  if (onLane(x, z, 2) || roadDist(x, z) < 0) return 'gravel';
  if (paved(x, z)) return 'concrete';
  if (inCrater(x, z)) return 'rock';
  if (normalAt(x, z).y < 0.8) return 'rock';
  if (riverDist(x, z) < 22) return 'dirt';
  return 'grass';
}
// how thick the grass is here (0..1); used both to draw it and to hide people lying in it
export function grassCover(x, z) {
  const h = heightAt(x, z);
  if (h < WATER + 0.25 || inCrater(x, z) || onLane(x, z, 1) || roadDist(x, z) < 0.5 || paved(x, z)) return 0;
  if (normalAt(x, z).y < 0.84 || (MAPID === 'pass' && h > 160)) return 0;
  return Math.max(0, Math.min(1, 0.7 + fbm(x * 0.008 - 5, z * 0.008 + 3, 2) * 1.2));
}

setMap(pickId());
