// Harrow Reach: the campaign's world, one seamless 60 x 60 km map (x and z from -30 km to +30 km). Pure JS, no three.js.
// Everything here is worked out from fixed seeds, so every computer (and the launcher's bake) gets the same world:
// the shape of the land, three rivers running west to the sea, lakes, the cities, towns and villages with what each
// one supplies, the airfields and bases, and the road network joining them. The game streams the land and what
// stands on it in tiles around the players (stream.js); this file only answers "what is here".
import { fbm, smooth, rng, crags } from './terrain.js';

export const HALF = 30000;          // the map runs from -HALF to +HALF on both axes
export const EDGE = 29200;          // past this the land rises into mountains (or the sea in the west)
const lerp = (a, b, t) => a + (b - a) * t;

// ---------------------------------------------------------------- water
// the coast: the sea lies west of coastX(z)
export const coastX = z => -26600 + 1500 * Math.sin(z * 0.00013 + 0.7) + 620 * Math.sin(z * 0.00041 + 2) + 240 * Math.sin(z * 0.0013) - 2600 * Math.exp(-Math.pow((z - 6000) / 3200, 2));
// three rivers rising in the eastern hills and running west to the sea; each is z = f(x) west of its source
export const RIVERS = [
  { name: 'Harrow', w: 1.5, src: 21000, z: x => 11500 + 1900 * Math.sin(x * 0.000105 + 0.4) + 640 * Math.sin(x * 0.00041 + 1.3) + 160 * Math.sin(x * 0.0017 + 0.2) },
  { name: 'Vell', w: 1.25, src: 16000, z: x => -2200 + 2300 * Math.sin(x * 0.00009 + 2.1) + 700 * Math.sin(x * 0.00037 + 0.5) + 150 * Math.sin(x * 0.0019 + 2.4) },
  { name: 'Corran', w: 1.1, src: 12500, z: x => -16800 + 1500 * Math.sin(x * 0.00012 + 4.0) + 520 * Math.sin(x * 0.00046 + 2.2) + 140 * Math.sin(x * 0.0016 + 1.1) },
];
// each river's course in a table every 4 m, so the many distance checks don't keep working out the curves
for (const c of RIVERS) {
  const x0 = -30800, n = Math.ceil((c.src + 800 - x0) / 4) + 2, t = new Float32Array(n), d = new Float32Array(n);
  for (let k = 0; k < n; k++) { const x = x0 + k * 4; t[k] = c.z(x); d[k] = (c.z(x + 1) - c.z(x - 1)) / 2; }
  c.zf = x => { const f = Math.min(n - 1.001, Math.max(0, (x - x0) / 4)), k = f | 0, u = f - k; return t[k] + (t[k + 1] - t[k]) * u; };
  c.df = x => { const f = Math.min(n - 1.001, Math.max(0, (x - x0) / 4)), k = f | 0; return d[k]; };
}
// distance to a river (narrower rivers count as farther away, so they are carved narrower)
function chanDist(c, x, z) {
  if (x > c.src) return Math.hypot(x - c.src, z - c.zf(c.src)) / c.w;
  const dz = c.df(x); return Math.abs(z - c.zf(x)) / Math.sqrt(1 + dz * dz) / c.w;
}
export function riverDistW(x, z) { let best = 1e9; for (const c of RIVERS) { const d = chanDist(c, x, z); if (d < best) best = d; } return best; }
// how far up a river we are (0 at the source, 1 at the sea): rivers widen towards the sea
const LAKES = [
  { x: 9800, z: 4200, r: 1300, name: 'Lake Orrin' }, { x: -4600, z: 19800, r: 900, name: 'Mere Tallow' }, { x: 15400, z: -9600, r: 1000, name: 'Kell Water' },
];
export { LAKES };
export function inSeaW(x, z) { return x < coastX(z) + 20; }

// ---------------------------------------------------------------- the land
// where the nine cities stand: each sits on a broad level floor (in the eastern mountains, a basin between the ridges)
const ANCHORS = [[-22000, -21000, 'port'], [-21300, 1800, 'port'], [-19800, 18800, 'port'], [-8000, -11500, 'old'], [-6500, 9500, 'old'],
  [5500, -3500, 'industrial'], [8000, 20500, 'modern'], [19000, -16000, 'industrial'], [20500, 8500, 'modern']].map(([x, z, style], i) => {
  // keep clear of the rivers
  for (let k = 0; k < 40; k++) { const c = RIVERS.reduce((b, c) => chanDist(c, x, z) * c.w < chanDist(b, x, z) * b.w ? c : b, RIVERS[0]); const d = chanDist(c, x, z) * c.w; if (d > 1900) break; z += z > c.z(Math.min(x, c.src)) ? 150 : -150; }
  return { x, z, style, i, floor: null };
});
// highlands in the east and north-east, a line of downs across the middle, low farmland and marsh towards the coast
function landHeight(x, z) {
  let h = 26 + fbm(x * 0.00011 + 3, z * 0.00011 - 7, 4) * 70 + fbm(x * 0.00055, z * 0.00055, 4) * 26 + fbm(x * 0.0024, z * 0.0024, 3) * 6 + fbm(x * 0.009, z * 0.009, 2) * 1.6;
  // the eastern ranges
  const east = smooth(5000, 26000, x + 0.25 * z), ridge = 1 - Math.abs(fbm(x * 0.00032 - 4, z * 0.00032 + 2, 5));
  h += east * (40 + Math.pow(ridge, 2.6) * 380 + fbm(x * 0.0019 + 7, z * 0.0019, 3) * 30);
  // the northern moors
  const north = smooth(14000, 27000, z), ridge2 = 1 - Math.abs(fbm(x * 0.0005 + 9, z * 0.0005 - 3, 4));
  h += north * (50 + Math.pow(ridge2, 2) * 170);
  // the downs: a long low ridge running south-west to north-east through the middle
  const dl = Math.abs((z - 0.55 * x) - 4200) / 1.14, downs = Math.exp(-Math.pow(dl / 2600, 2)) * (1 - smooth(4000, 12000, x));
  h += downs * (55 + fbm(x * 0.0011, z * 0.0011, 3) * 30);
  // low land towards the coast
  const west = 1 - smooth(-26000, -14000, x);
  h = lerp(h, 6 + fbm(x * 0.0012, z * 0.0012, 3) * 5, west * 0.75);
  // river valleys
  const rd = riverDistW(x, z);
  h = lerp(h, 6 + fbm(x * 0.003, z * 0.003, 2) * 3, (1 - smooth(260, 3400, rd)) * 0.86);
  // the world's edge: mountains on three sides
  const ex = Math.max(x - EDGE, Math.abs(z) - EDGE);
  h += smooth(-300, 900, ex) * (320 + fbm(x * 0.002, z * 0.002, 3) * 120);
  h += crags(x * 0.55, z * 0.55, smooth(200, 1800, ex)) * 1.6; // sharp peaks and rock faces, past where the land can be played
  // the cities' floors
  for (const A of ANCHORS) {
    const d = Math.hypot(x - A.x, z - A.z); if (d > 4600) continue;
    if (A.floor === null) { A.floor = -1; let t = 0; for (let k = 0; k < 8; k++) t += landHeight(A.x + Math.cos(k) * 900, A.z + Math.sin(k) * 900); A.floor = Math.max(8, Math.min(140, t / 8)); }
    if (A.floor < 0) continue;
    h = lerp(h, A.floor + (h - A.floor) * 0.12, 1 - smooth(1700, 4600, d));
  }
  return h;
}
// the land's height with the lakes, rivers and sea cut into it (no towns yet)
export function naturalHeight(x, z) {
  let h = landHeight(x, z);
  for (const L of LAKES) {
    const d = Math.hypot(x - L.x, z - L.z) / (L.r * (1 + 0.22 * fbm(x * 0.0012 + L.r, z * 0.0012, 2)));
    if (d < 1.7) h = lerp(h, -5, 1 - smooth(0.68, 1.55, d));
  }
  const rd = riverDistW(x, z), bed = 2.2;
  if (rd < 220) { h = lerp(h, Math.min(h, bed + rd * 0.1), 1 - smooth(18, 140, rd)); h = lerp(h, bed - 4.2, 1 - smooth(7, 17, rd)); }
  const ds = x - coastX(z);
  h += Math.max(0, 1 - Math.abs(ds - 100) / 60) * (3 + fbm(x * 0.02, z * 0.02, 2) * 3); // dunes along the shore
  if (ds < 50) h = lerp(-9, h, smooth(-140, 50, ds));
  return h;
}

// ---------------------------------------------------------------- settlements
// kinds: city (about 1.6-2.4 km across), town (500-900 m), village (200-350 m)
// supplies: what each one gives the side that holds it, per hour: fuel, ammo, med (medical), mat (materials), man (manpower)
const CITY_NAMES = ['Harrowgate', 'Vellmouth', 'Corran', 'Kestrel Bay', 'Ashby Cross', 'Dunmarrow', 'Greyhaven', 'Thornwick', 'Old Sarum'];
const TOWN_NAMES = ['Brackley', 'Elmstead', 'Hollin', 'Westmere', 'Larkfield', 'Stonebury', 'Fennick', 'Redmill', 'Coldharbour', 'Saltby', 'Marram',
  'Reedham', 'Tidewell', 'Ebbston', 'Wrackford', 'Sandling', 'Ferrymead', 'Kirkby Fell', 'Wenlow', 'Elsdon', 'Brindle', 'Coldstream', 'Marsham',
  'Ottery', 'Pellow', 'Rookwood', 'Stanwick', 'Tarrow', 'Ulverby', 'Wexcombe', 'Alderwick', 'Dunmere', 'Fallowfield', 'Greystone', 'Holloway', 'Ivybridge'];
const V_PRE = ['Ash', 'Bram', 'Cot', 'Dale', 'Elm', 'Fern', 'Gill', 'Hart', 'Ivy', 'Kell', 'Lin', 'Moss', 'Nether', 'Oak', 'Pen', 'Rye', 'Sedge', 'Thorn', 'Upper', 'Wold', 'Yew', 'Brook', 'Crane', 'Holm'];
const V_SUF = ['ford', 'ley', 'ham', 'thorpe', 'by', 'wick', 'stead', 'combe', 'hurst', 'field', 'well', 'den', 'gate', 'moor', 'worth', 'cott'];
export const RES = { fuel: 'Fuel', ammo: 'Ammunition', med: 'Medical supplies', mat: 'Building materials', man: 'Manpower' };

export const WORLD = { ready: false, places: [], cities: [], towns: [], villages: [], sites: [], roads: [], grid: new Map(), bases: {} };
const GS = 2000, gk = (i, j) => (i + 64) * 256 + (j + 64);
// is this spot fit for a settlement of radius r: dry, not too steep, not on a river, the same height across
function goodSpot(x, z, r, maxH = 180) {
  if (inSeaW(x, z) || x - coastX(z) < r * 0.6 + 150) return false;
  if (Math.abs(x) > EDGE - r - 800 || Math.abs(z) > EDGE - r - 800) return false;
  if (riverDistW(x, z) < r + 140) return false;
  for (const L of LAKES) if (Math.hypot(x - L.x, z - L.z) < L.r * 1.7 + r) return false;
  const h0 = naturalHeight(x, z); if (h0 < 4 || h0 > maxH) return false;
  let lo = h0, hi = h0;
  for (let k = 0; k < 12; k++) { const a = k / 12 * Math.PI * 2; for (const f of [0.5, 1]) { const h = naturalHeight(x + Math.cos(a) * r * f, z + Math.sin(a) * r * f); lo = Math.min(lo, h); hi = Math.max(hi, h); } }
  return hi - lo < Math.max(14, r * 0.035);
}
function place(kind, x, z, r, name, extra) {
  const h0 = naturalHeight(x, z);
  // the ground the settlement is built on: the average height across it
  let s = 0, n = 0; for (let k = 0; k < 16; k++) { const a = k / 16 * Math.PI * 2; s += naturalHeight(x + Math.cos(a) * r * 0.6, z + Math.sin(a) * r * 0.6); n++; }
  const p = { id: WORLD.places.length + 1, kind, x, z, r, n: name, h: Math.max(3, (s / n + h0) / 2), ...extra };
  // its outline: a wobbly ring (edge(x, z) > 0 inside, in metres from the edge)
  const ph = [rng(p.id * 31)(), rng(p.id * 77)(), rng(p.id * 13)()].map(v => v * 6.28);
  p.edge = (px, pz) => { const dx = px - p.x, dz = pz - p.z, a = Math.atan2(dz, dx); return p.r * (1 + 0.13 * Math.sin(2 * a + ph[0]) + 0.08 * Math.sin(3 * a + ph[1]) + 0.05 * Math.sin(5 * a + ph[2])) - Math.hypot(dx, dz); };
  WORLD.places.push(p);
  (kind === 'city' ? WORLD.cities : kind === 'town' ? WORLD.towns : WORLD.villages).push(p);
  const R = r * 1.25 + 450;
  for (let i = Math.floor((x - R) / GS); i <= Math.floor((x + R) / GS); i++) for (let j = Math.floor((z - R) / GS); j <= Math.floor((z + R) / GS); j++) { const k = gk(i, j); let a = WORLD.grid.get(k); if (!a) WORLD.grid.set(k, a = []); a.push(p); }
  return p;
}
// the settlements whose ground reaches (x, z)
const NONE = [];
export function placesAt(x, z) { return WORLD.grid.get(gk(Math.floor(x / GS), Math.floor(z / GS))) || NONE; }
// the settlement this spot is in (or nearest the edge of), and how far inside it is
export function placeAt(x, z) { let best = null, be = -1e9; for (const p of placesAt(x, z)) { const e = p.edge(x, z); if (e > be) { be = e; best = p; } } return best ? { p: best, e: be } : null; }
export function townEdgeW(x, z) { let be = -1e9; for (const p of placesAt(x, z)) { const e = p.edge(x, z); if (e > be) be = e; } return be; }

// the height of the ground, settlements levelled (this is what the game uses)
export function worldHeight(x, z) {
  let h = naturalHeight(x, z);
  for (const p of placesAt(x, z)) {
    const e = p.edge(x, z), blend = p.kind === 'city' ? 450 : p.kind === 'town' || p.kind === 'airfield' ? 300 : 160;
    if (e < -blend) continue;
    const t = smooth(-blend, 0, e);
    h = lerp(h, p.h, t);
  }
  return h;
}

function makeSettlements() {
  const r = rng(90210);
  // cities: on their floors, each with a character of its own
  for (const A of ANCHORS) {
    const rad = 860 + r() * 340;
    place('city', A.x, A.z, rad, CITY_NAMES[A.i], { style: A.style === 'port' && A.x - coastX(A.z) > 4500 ? 'old' : A.style, supply: { man: 12, med: 10, mat: 6, ammo: 4, fuel: 4 } });
  }
  // towns: no two within 3.6 km, and clear of the cities
  const tsup = [['fuel', 8], ['ammo', 8], ['med', 6], ['mat', 9], ['man', 6], ['fuel', 6], ['mat', 7], ['ammo', 6]];
  for (let k = 0; k < 9000 && WORLD.towns.length < 34; k++) {
    const x = (r() * 2 - 1) * 27500, z = (r() * 2 - 1) * 27500, rad = 260 + r() * 200;
    if (WORLD.cities.some(c => Math.hypot(c.x - x, c.z - z) < c.r + rad + 2200) || WORLD.towns.some(t => Math.hypot(t.x - x, t.z - z) < 3600)) continue;
    if (!goodSpot(x, z, rad, 240)) continue;
    const [res, amt] = tsup[WORLD.towns.length % tsup.length], i = WORLD.towns.length;
    const style = x - coastX(z) < 4000 ? 'port' : naturalHeight(x, z) > 120 ? 'upland' : res === 'fuel' || res === 'ammo' ? 'industrial' : 'old';
    place('town', x, z, rad, TOWN_NAMES[i % TOWN_NAMES.length], { style, supply: { [res]: amt, man: 2 } });
  }
  // villages
  const used = new Set();
  for (let k = 0; k < 20000 && WORLD.villages.length < 84; k++) {
    const x = (r() * 2 - 1) * 28000, z = (r() * 2 - 1) * 28000, rad = 110 + r() * 70;
    if ([...WORLD.cities, ...WORLD.towns].some(c => Math.hypot(c.x - x, c.z - z) < c.r + rad + 1300) || WORLD.villages.some(t => Math.hypot(t.x - x, t.z - z) < 1700)) continue;
    if (!goodSpot(x, z, rad, 320)) continue;
    let name; do { name = V_PRE[(r() * V_PRE.length) | 0] + V_SUF[(r() * V_SUF.length) | 0]; } while (used.has(name)); used.add(name);
    const res = ['mat', 'man', 'fuel', 'med', 'mat', 'ammo'][WORLD.villages.length % 6];
    place('village', x, z, rad, name, { style: naturalHeight(x, z) > 140 ? 'upland' : 'old', supply: { [res]: 2 } });
  }
}

// ---------------------------------------------------------------- sites outside the settlements
// airfields (each side has one to start from), the two sides' headquarters, depots and outposts
function makeSites() {
  let r = rng(4242);
  const site = (kind, n, x0, z0, spread, rad, extra = {}) => {
    for (let k = 0; k < 3000; k++) {
      const x = x0 + (r() * 2 - 1) * spread, z = z0 + (r() * 2 - 1) * spread;
      if (WORLD.places.some(p => Math.hypot(p.x - x, p.z - z) < p.r + rad + 500) || WORLD.sites.some(s => Math.hypot(s.x - x, s.z - z) < s.r + rad + 900)) continue;
      if (!goodSpot(x, z, rad, kind === 'mast' ? 600 : 300)) continue;
      const s = { id: 1000 + WORLD.sites.length, kind, n, x, z, r: rad, h: naturalHeight(x, z), site: true, ...extra };
      // its ground is levelled like a settlement's: a long strip for a runway, a round patch otherwise
      if (kind === 'airfield') {
        let t = 0; for (let k = 0; k <= 8; k++) t += naturalHeight(x - s.len / 2 + s.len * k / 8, z); s.h = Math.max(4, t / 9);
        s.edge = (px, pz) => Math.min(s.len / 2 + 120 - Math.abs(px - x), 170 - Math.abs(pz - z));
      } else s.edge = (px, pz) => rad - Math.hypot(px - x, pz - z);
      s.h = Math.max(3, s.h);
      WORLD.sites.push(s);
      const R = (kind === 'airfield' ? s.len / 2 + 300 : rad) + 400;
      for (let i = Math.floor((x - R) / GS); i <= Math.floor((x + R) / GS); i++) for (let j = Math.floor((z - R) / GS); j <= Math.floor((z + R) / GS); j++) { const k = gk(i, j); let a = WORLD.grid.get(k); if (!a) WORLD.grid.set(k, a = []); a.push(s); }
      return s;
    }
    return null;
  };
  // the players' foothold in the south-west, the enemy's stronghold in the east
  WORLD.bases.P = site('hq', 'Fort Albion', -21000, -18000, 3500, 180, { side: 'P' });
  WORLD.bases.E = site('hq', 'Kessler Keep', ANCHORS[8].x + 1500, ANCHORS[8].z - 4200, 1500, 220, { side: 'E' });
  WORLD.bases.airP = site('airfield', 'Westbrook Field', -19000, -9000, 4000, 520, { side: 'P', len: 1700 });
  WORLD.bases.airE = site('airfield', 'Graumark Airbase', ANCHORS[7].x - 800, ANCHORS[7].z + 3600, 1200, 520, { side: 'E', len: 1800 });
  site('airfield', 'Moorend Strip', 2000, 22000, 5000, 420, { len: 1300 });
  const kinds = [['depot', 'Fuel Depot', 'fuel'], ['depot', 'Ammunition Dump', 'ammo'], ['quarry', 'Quarry', 'mat'], ['outpost', 'Outpost'], ['mast', 'Radio Mast'], ['outpost', 'Checkpoint'], ['depot', 'Field Hospital', 'med'], ['works', 'Works', 'mat']];
  for (let k = 0; k < 34; k++) {
    const [kind, n, res] = kinds[k % kinds.length], x = (r() * 2 - 1) * 27000, z = (r() * 2 - 1) * 27000;
    const s = site(kind, `${n} ${String.fromCharCode(65 + (k >> 3))}${(k % 8) + 1}`, x, z, 1500, kind === 'quarry' ? 160 : 90, res ? { supply: { [res]: kind === 'depot' ? 5 : 4 } } : {});
    if (s) { const near = WORLD.places.reduce((b, p) => Math.hypot(p.x - s.x, p.z - s.z) < Math.hypot(b.x - s.x, b.z - s.z) ? p : b, WORLD.places[0]); s.n = `${near.n} ${n}`; }
  }
  // two more airports, added later (after everything above, with their own numbers, so nothing else moves)
  r = rng(5151);
  site('airfield', 'Harrow Regional Airport', -7000, 2500, 6000, 520, { len: 1800, big: true });
  site('airfield', 'Eastmarsh Airfield', 13000, -7000, 6000, 460, { len: 1500 });
}

// ---------------------------------------------------------------- roads
// highways between neighbouring cities, roads from every town to its nearest neighbours, lanes to the villages.
// Each is a chain of straight pieces about 250 m long that bends towards flatter ground; where one crosses a river
// the streaming code puts a bridge.
function route(a, b, w, r, kind) {
  const L = Math.hypot(b.x - a.x, b.z - a.z), n = Math.max(2, Math.round(L / 250));
  const nx = -(b.z - a.z) / L, nz = (b.x - a.x) / L, pts = [{ x: a.x, z: a.z }];
  let px = a.x, pz = a.z;
  for (let i = 1; i < n; i++) {
    const t = i / n, x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
    let best = null, bs = 1e9;
    for (let k = 0; k < 7; k++) {
      const o = (r() - 0.5) * Math.min(420, L * 0.12), cx = x + nx * o, cz = z + nz * o, h = naturalHeight(cx, cz);
      let s = Math.abs(h - naturalHeight(px, pz)) * 0.8 + (h < 1 ? 400 : 0) + Math.abs(o) * 0.02;
      for (const p of placesAt(cx, cz)) if (p !== a.p && p !== b.p && p.edge(cx, cz) > -60) s += 300; // around other settlements
      if (s < bs) { bs = s; best = [cx, cz]; }
    }
    pts.push({ x: best[0], z: best[1] }); px = best[0]; pz = best[1];
  }
  pts.push({ x: b.x, z: b.z });
  WORLD.roads.push({ pts, w, kind, a: a.p?.id || 0, b: b.p?.id || 0 });
}
// a road ends at the edge of a settlement facing the other end (the streets inside are the town's own)
function gate(p, toward) {
  const a = Math.atan2(toward.z - p.z, toward.x - p.x);
  for (let d = p.r * 0.5; d < p.r * 2; d += 10) { const x = p.x + Math.cos(a) * d, z = p.z + Math.sin(a) * d; if (p.edge(x, z) < -6) return { x, z, p }; }
  return { x: p.x + Math.cos(a) * p.r, z: p.z + Math.sin(a) * p.r, p };
}
function makeRoads() {
  const r = rng(5150), done = new Set(), key = (a, b) => a.id < b.id ? a.id + '-' + b.id : b.id + '-' + a.id;
  const link = (a, b, w, kind) => { const k = key(a, b); if (done.has(k)) return; done.add(k); route(gate(a, b), gate(b, a), w, r, kind); };
  const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  // highways: each city to its three nearest cities
  for (const c of WORLD.cities) for (const o of WORLD.cities.filter(o => o !== c).sort((a, b) => dist(a, c) - dist(b, c)).slice(0, 3)) if (dist(c, o) < 26000) link(c, o, 4.6, 'highway');
  // towns: to their two nearest towns or cities
  const big = [...WORLD.cities, ...WORLD.towns];
  for (const t of WORLD.towns) for (const o of big.filter(o => o !== t).sort((a, b) => dist(a, t) - dist(b, t)).slice(0, 2)) link(t, o, 3.6, 'road');
  // villages: to the nearest town or city, and the nearest village
  for (const v of WORLD.villages) {
    const o = big.reduce((b, p) => dist(p, v) < dist(b, v) ? p : b, big[0]); link(v, o, 2.8, 'lane');
    const w = WORLD.villages.filter(o => o !== v).reduce((b, p) => !b || dist(p, v) < dist(b, v) ? p : b, null); if (w && dist(w, v) < 5000) link(v, w, 2.6, 'lane');
  }
  // sites: a track to the nearest settlement
  for (const s of WORLD.sites) { const o = WORLD.places.reduce((b, p) => dist(p, s) < dist(b, s) ? p : b, WORLD.places[0]); const g = gate(o, s); route({ x: s.x, z: s.z }, g, s.kind === 'airfield' || s.kind === 'hq' ? 3.6 : 2.6, r, 'track'); }
}

// the 16 regions, for names on the war map and in messages (the map itself has no borders)
export function regionName(x, z) {
  const cols = ['West', 'Midwest', 'Mideast', 'East'], rows = ['South', 'Lower', 'Upper', 'North'];
  const i = Math.max(0, Math.min(3, Math.floor((x + HALF) / 15000))), j = Math.max(0, Math.min(3, Math.floor((z + HALF) / 15000)));
  return `${rows[j]} ${cols[i]}`;
}

// build the world description once (about a second); everything else asks for it
export function initWorld() {
  if (WORLD.ready) return WORLD;
  makeSettlements(); makeSites(); makeRoads();
  WORLD.ready = true;
  return WORLD;
}
