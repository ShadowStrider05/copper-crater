// The cities, towns and villages of Harrow Reach (the campaign's 60 km map): their streets and what stands in each block.
// Pure JS: urbandraw.js draws them.
//
// Each settlement is laid out once, the first time a player comes near it: a street grid that is tight and old in
// the middle and opens out towards the edge, pavements and squares, and a list of buildings, each described by a
// record (its footprint, storeys, style, walls, roof, windows, shop front, balconies...). Nothing solid exists yet.
// When the streamed tile a building stands in loads, the building is made: its collision boxes (walls with real
// window and door openings, floors, stairs, inner walls with doorways and furniture for the ones you can enter),
// registered with the damage system. When the tile is freed again, so is the building.
//
// Building ids are fixed per settlement (place id x 100000 + number), so every computer agrees which is which, and the
// campaign can keep a list of the ruined ones.
import { rng, PAVE, paveKey, roads } from './terrain.js';
import { WORLD, initWorld } from './reach.js';
import { addBox, removeBox, addCyl, removeCyl } from './collide.js';
import { bldBegin, bldEnd, bldDrop } from './structs.js';

export const URBAN = { places: new Map(), bld: new Map(), hooks: { hide: null, made: null, dropped: null, laid: null }, ruined: new Set() };

// ---------------------------------------------------------------- pavement (1 m cells in 256 m tiles)
// codes: 1 road, 2 pavement and paths, 3 building floor, 4 stone square, 5 car park and yards, 6 garden (no trees from the
// forest, but grass)
function paveRect(x0, x1, z0, z1, code, keep = false) {
  if (x1 < x0) [x0, x1] = [x1, x0]; if (z1 < z0) [z0, z1] = [z1, z0];
  const i0 = Math.floor(x0), i1 = Math.ceil(x1) - 1, j0 = Math.floor(z0), j1 = Math.ceil(z1) - 1;
  for (let tj = j0 >> 8; tj <= j1 >> 8; tj++) for (let ti = i0 >> 8; ti <= i1 >> 8; ti++) {
    const k = paveKey(ti, tj); let t = PAVE.tiles.get(k); if (!t) PAVE.tiles.set(k, t = new Uint8Array(65536));
    const a0 = Math.max(i0, ti << 8) - (ti << 8), a1 = Math.min(i1, (ti << 8) + 255) - (ti << 8), b0 = Math.max(j0, tj << 8) - (tj << 8), b1 = Math.min(j1, (tj << 8) + 255) - (tj << 8);
    for (let b = b0; b <= b1; b++) { const o = b << 8; for (let a = a0; a <= a1; a++) if (!keep || !t[o + a]) t[o + a] = code; }
  }
}
// a strip along a line in any direction (the roads joining the countryside to the streets)
function paveLine(ax, az, bx, bz, w, code) {
  const L = Math.hypot(bx - ax, bz - az), n = Math.ceil(L / 0.8);
  for (let k = 0; k <= n; k++) { const x = ax + (bx - ax) * k / n, z = az + (bz - az) * k / n; paveRect(x - w, x + w, z - w, z + w, code, true); }
}
export const paveAt = (x, z) => { const fx = Math.floor(x), fz = Math.floor(z), t = PAVE.tiles?.get(paveKey(fx >> 8, fz >> 8)); return t ? t[(fx & 255) + ((fz & 255) << 8)] : 0; };

// ---------------------------------------------------------------- looks
// wall surfaces (urbandraw.js draws each with its own pattern): 1 brick, 2 plaster, 3 stone, 4 concrete panels,
// 5 glass curtain wall, 6 metal cladding, 10 timber boards
export const M = { brick: 1, plaster: 2, stone: 3, panel: 4, glass: 5, metal: 6, wood: 10 };
const PAL = {
  brick: [0x9a4f3c, 0x8a4434, 0xa45c44, 0x7e4a3a, 0xb06a4c, 0x8c5a48, 0x6e3e30],
  plaster: [0xe6dcc4, 0xd8c8a0, 0xeadfc8, 0xc8b48a, 0xd9cdb6, 0xe8d8b0, 0xcfc6b8, 0xdcc4a4],
  pastel: [0xe8d27a, 0xd78f6a, 0x9fb8c8, 0xe6e0d0, 0xc8d8a8, 0xe0a8a0, 0xf0e4c0, 0xa8c0b0],
  stone: [0xb8b0a0, 0xa89e8c, 0xc4bca8, 0x9c968a],
  panel: [0xbcb8ae, 0xa8a49a, 0xc8c4b8, 0x9a9890, 0xd0ccc0],
  glass: [0x5a7286, 0x4a6274, 0x6a8494, 0x3e5464],
  metal: [0x7a8288, 0x8a8478, 0x5e6a70, 0xa09a8e, 0x6e7e6a],
  wood: [0x8a6a4a, 0x6e5640, 0x9a7a58],
};
const ROOFC = { tile: [0xa0553c, 0x8e4a34, 0xb06448, 0x7e4232], slate: [0x4e5258, 0x5a5c60, 0x44484e], flat: [0x5a5a56, 0x666660, 0x4e4e4a, 0x707068], metal: [0x6a6e70, 0x7a7e7c] };
const TRIM = [0xece6d6, 0xd8d2c2, 0xf2eee4, 0xc8c0ae];
const pick = (r, a) => a[(r() * a.length) | 0];

// window kinds (urbandraw.js paints the far-off ones and frames the near ones the same way):
// [width, sill, top] in metres for a storey; 'wide' fills the bay, 'strip' is a floor-to-ceiling office band
const WIN = { std: [1.4, 0.9, 2.3], tall: [1.15, 0.55, 2.55], wide: [-0.7, 0.85, 2.35], strip: [-0.25, 0.35, -0.35], small: [0.9, 1.0, 2.0], high: [-0.6, 3.0, -0.6] };
export function winDims(kind, bay, fh) {
  const w = WIN[kind] || WIN.std;
  const ww = w[0] < 0 ? bay + w[0] : Math.min(w[0], bay - 0.7), top = w[2] < 0 ? fh + w[2] : w[2], sill = w[1];
  return { ww: Math.max(0.6, ww), sill: Math.min(sill, top - 0.6), top };
}
export const T = 0.3; // wall thickness
export function bays(len, bw = 3.6) { const n = Math.max(1, Math.round(len / bw)); return { n, w: len / n }; }

// ---------------------------------------------------------------- the street plan
function lineSet(lo, hi, r, step) {
  const out = []; let v = lo + r() * 10;
  while (v < hi) { out.push(Math.round(v)); v += step(v) * (0.85 + r() * 0.35); }
  return out;
}
const near = (a, b, d) => Math.abs(a - b) < d;

// lay out one settlement (once); returns its plan
export function layoutPlace(p) {
  if (URBAN.places.has(p.id)) return URBAN.places.get(p.id);
  initWorld();
  const r = rng(p.id * 7919 + 13), R = p.r * 1.12, ins = (x, z, m = 8) => p.edge(x, z) > m;
  const city = p.kind === 'city', town = p.kind === 'town';
  const L = { p, segs: [], blocks: [], bldgs: [], lamps: [], trees: [], cars: [], items: [], areas: [], squares: [], gates: [], marks: [], walls: [], spots: [] };
  URBAN.places.set(p.id, L);
  // street lines: tight in the old middle, wider out (villages: one main street each way and a few lanes)
  const step = c => { const d = Math.abs(c) / p.r; return city ? (d < 0.3 ? 52 : d < 0.62 ? 86 : 118) : town ? (d < 0.35 ? 56 : 92) : 74; };
  const xs = lineSet(p.x - R, p.x + R, r, v => step(v - p.x)), zs = lineSet(p.z - R, p.z + R, r, v => step(v - p.z));
  const mid = (a, c) => a.reduce((b, v, i) => Math.abs(v - c) < Math.abs(a[b] - c) ? i : b, 0);
  const mx = mid(xs, p.x), mz = mid(zs, p.z), avEvery = city ? 4 : 3;
  const avX = new Set(), avZ = new Set();
  xs.forEach((_, i) => { if ((i - mx) % avEvery === 0) avX.add(i); }); zs.forEach((_, j) => { if ((j - mz) % avEvery === 0) avZ.add(j); });
  const hwX = i => avX.has(i) ? (city ? 7.5 : 5.5) : (city ? 4.6 : 3.8), hwZ = j => avZ.has(j) ? (city ? 7.5 : 5.5) : (city ? 4.6 : 3.8);
  const swX = i => avX.has(i) ? (city ? 4.5 : 3) : 2.6, swZ = j => avZ.has(j) ? (city ? 4.5 : 3) : 2.6;
  const NI = xs.length - 1, NJ = zs.length - 1, kind = [];
  for (let j = 0; j < NJ; j++) for (let i = 0; i < NI; i++) {
    const a0 = xs[i], a1 = xs[i + 1], b0 = zs[j], b1 = zs[j + 1];
    let inside = [[a0, b0], [a1, b0], [a0, b1], [a1, b1]].every(([x, z]) => ins(x, z, 6));
    // villages: only the blocks along the two main streets
    if (!city && !town && inside) inside = Math.abs(i - mx) <= 1 || Math.abs(j - mz) <= 1 || (Math.abs(i - mx) <= 2 && Math.abs(j - mz) <= 2 && r() < 0.5);
    kind.push(inside ? 'in' : 'out');
  }
  const bk = (i, j) => (i < 0 || j < 0 || i >= NI || j >= NJ) ? 'out' : kind[i + j * NI];
  for (let j = 0; j <= NJ; j++) for (let i = 0; i < NI; i++) {
    const A = bk(i, j - 1), C = bk(i, j); if (A !== 'in' && C !== 'in') continue;
    L.segs.push({ ax: xs[i], az: zs[j], bx: xs[i + 1], bz: zs[j], hw: hwZ(j), sw: swZ(j), along: 'x', av: avZ.has(j), li: j, i, edge: A !== 'in' || C !== 'in' });
  }
  for (let i = 0; i <= NI; i++) for (let j = 0; j < NJ; j++) {
    const A = bk(i - 1, j), C = bk(i, j); if (A !== 'in' && C !== 'in') continue;
    L.segs.push({ ax: xs[i], az: zs[j], bx: xs[i], bz: zs[j + 1], hw: hwX(i), sw: swX(i), along: 'z', av: avX.has(i), li: i, j, edge: A !== 'in' || C !== 'in' });
  }
  const hasSeg = new Set(L.segs.map(s => s.along + ':' + s.li + ':' + (s.along === 'x' ? s.i : s.j)));
  for (const s of L.segs) {
    s.city = true;
    roads.push({ ax: s.ax, az: s.az, bx: s.bx, bz: s.bz, w: s.hw, city: true, place: p.id });
    if (s.along === 'x') paveRect(s.ax - s.hw, s.bx + s.hw, s.az - s.hw, s.az + s.hw, 1); else paveRect(s.ax - s.hw, s.ax + s.hw, s.az - s.hw, s.bz + s.hw, 1);
    if (s.av) L.marks.push(s);
  }
  // blocks: the land between the streets, a kerbed pavement round the edge, the lot inside
  for (let j = 0; j < NJ; j++) for (let i = 0; i < NI; i++) {
    if (bk(i, j) !== 'in') continue;
    const sS = hasSeg.has('x:' + j + ':' + i), sN = hasSeg.has('x:' + (j + 1) + ':' + i), sW = hasSeg.has('z:' + i + ':' + j), sE = hasSeg.has('z:' + (i + 1) + ':' + j);
    const e = { x0: xs[i] + (sW ? hwX(i) : 3), x1: xs[i + 1] - (sE ? hwX(i + 1) : 3), z0: zs[j] + (sS ? hwZ(j) : 3), z1: zs[j + 1] - (sN ? hwZ(j + 1) : 3) };
    const lot = { x0: e.x0 + (sW ? swX(i) : 0), x1: e.x1 - (sE ? swX(i + 1) : 0), z0: e.z0 + (sS ? swZ(j) : 0), z1: e.z1 - (sN ? swZ(j + 1) : 0) };
    const cx = (lot.x0 + lot.x1) / 2, cz = (lot.z0 + lot.z1) / 2;
    const b = { i, j, e, lot, sS, sN, sW, sE, d: Math.hypot(cx - p.x, cz - p.z) / p.r, avS: avZ.has(j), avN: avZ.has(j + 1), avW: avX.has(i), avE: avX.has(i + 1), ang: Math.atan2(cz - p.z, cx - p.x) };
    L.blocks.push(b);
    const curb = (x0, x1, z0, z1) => { if (x1 - x0 < 0.5 || z1 - z0 < 0.5) return; L.walls.push({ x0, x1, z0, z1, y0: p.h - 0.3, y1: p.h + 0.15, curb: true }); paveRect(x0, x1, z0, z1, 2); };
    if (sS) curb(e.x0, e.x1, e.z0, lot.z0); if (sN) curb(e.x0, e.x1, lot.z1, e.z1);
    if (sW) curb(e.x0, lot.x0, sS ? lot.z0 : e.z0, sN ? lot.z1 : e.z1); if (sE) curb(lot.x1, e.x1, sS ? lot.z0 : e.z0, sN ? lot.z1 : e.z1);
  }
  // what goes in each block
  const ctr = L.blocks.slice().sort((a, b) => a.d - b.d);
  const take = (f, n = 1) => { const out = []; for (const b of ctr) if (!b.use && f(b)) { out.push(b); if (out.length >= n) break; } return out; };
  const W = b => b.lot.x1 - b.lot.x0, D = b => b.lot.z1 - b.lot.z0;
  for (const b of take(b => W(b) > 30 && D(b) > 30)) b.use = 'square';
  if (city || town) for (const b of take(b => W(b) > 36 && D(b) > 40)) b.use = 'church';
  if (city) for (const b of take(b => W(b) > 50 && D(b) > 50 && b.d > 0.25)) b.use = 'hospital';
  else if (town && p.supply?.med) for (const b of take(b => W(b) > 40 && D(b) > 36 && b.d > 0.2)) b.use = 'hospital';
  if (city || town) for (const b of take(b => W(b) > 40 && D(b) > 30 && b.d > 0.45 && (b.avS || b.avN || b.avW || b.avE), city ? 2 : 1)) b.use = 'fuel';
  if (city) for (const b of take(b => W(b) > 50 && D(b) > 40 && b.d > 0.15 && b.d < 0.5)) b.use = 'civic';
  if (city) for (const b of take(b => W(b) > 50 && D(b) > 40 && b.d > 0.3 && b.d < 0.7, 2)) b.use = 'school';
  // an industrial quarter: one side of a city, the works of an industrial town
  const indAng = (p.id * 2.39) % 6.28, indOK = b => Math.abs(((b.ang - indAng + 9.42) % 6.28) - 3.14) < 0.75;
  for (const b of L.blocks) {
    if (b.use) continue;
    const q = r(), d = b.d;
    if (!city && !town) { b.use = q < 0.12 ? 'farm' : 'village'; continue; }
    if ((p.style === 'industrial' || (city && indOK(b))) && d > (city ? 0.45 : 0.3) && q < 0.75) { b.use = 'industry'; continue; }
    if (q < (d > 0.6 ? 0.09 : 0.05)) { b.use = 'park'; continue; }
    if (q < (d > 0.6 ? 0.12 : 0.09)) { b.use = 'parking'; continue; }
    if (city) b.use = d < 0.32 ? (p.style === 'modern' && r() < 0.6 ? 'offices' : 'terrace') : d < 0.66 ? (p.style === 'modern' && r() < 0.25 ? 'offices' : 'apartments') : 'houses';
    else b.use = d < 0.45 ? 'terrace' : 'houses';
  }
  for (const b of L.blocks) fillBlock(L, b, r);
  // street lamps along the pavements, trees along the avenues, cars parked along ordinary streets
  for (const s of L.segs) {
    const len = s.along === 'x' ? s.bx - s.ax : s.bz - s.az;
    for (let d = 14; d < len - 14; d += city ? 30 : 38) for (const sg of [-1, 1]) {
      const off = s.hw + 0.6, x = s.along === 'x' ? s.ax + d : s.ax + sg * off, z = s.along === 'x' ? s.az + sg * off : s.az + d;
      if (paveAt(x, z) !== 2) continue;
      L.lamps.push({ x, z, a: s.along === 'x' ? (sg > 0 ? 1 : 3) : (sg > 0 ? 0 : 2), y: p.h + 0.15 });
    }
    if (s.av) for (let d = 26; d < len - 20; d += 13) for (const sg of [-1, 1]) {
      const off = s.hw + s.sw * 0.62, x = s.along === 'x' ? s.ax + d : s.ax + sg * off, z = s.along === 'x' ? s.az + sg * off : s.az + d;
      if (paveAt(x, z) === 2 && r() < 0.85) L.trees.push({ x, z, s: 0.68 + r() * 0.25, kind: 'broad' });
    }
    if (!s.av) for (let d = 16; d < len - 16; d += 6) for (const sg of [-1, 1]) {
      if (r() > (city ? 0.22 : 0.14)) continue;
      const off = s.hw - 1.25, x = s.along === 'x' ? s.ax + d : s.ax + sg * off, z = s.along === 'x' ? s.az + sg * off : s.az + d;
      if (!L.cars.some(c => Math.hypot(c.x - x, c.z - z) < 5.5)) L.cars.push({ x, z, yaw: s.along === 'x' ? (sg > 0 ? Math.PI / 2 : -Math.PI / 2) : (sg > 0 ? Math.PI : 0), parked: true, seed: (r() * 1e6) | 0 });
    }
  }
  // the roads from the countryside: from where each one meets the edge to the nearest street crossing
  const cross = [];
  for (const s of L.segs) cross.push([s.ax, s.az], [s.bx, s.bz]);
  for (const rd of WORLD.roads) for (const end of [rd.pts[0], rd.pts[rd.pts.length - 1]]) {
    if (Math.hypot(end.x - p.x, end.z - p.z) > p.r * 1.6) continue;
    if (p.edge(end.x, end.z) < -40) continue;
    let best = null, bd = 1e9; for (const c of cross) { const d = Math.hypot(c[0] - end.x, c[1] - end.z); if (d < bd && p.edge(c[0], c[1]) > 0) { bd = d; best = c; } }
    if (!best) continue;
    const w = rd.w; roads.push({ ax: end.x, az: end.z, bx: best[0], bz: best[1], w, place: p.id, join: true });
    paveLine(end.x, end.z, best[0], best[1], w, 1); L.gates.push({ x: end.x, z: end.z, to: best });
  }
  URBAN.hooks.laid?.(L);
  return L;
}

// ---------------------------------------------------------------- filling a block
let nb = 0;
function addB(L, o) {
  const p = L.p, rec = { id: p.id * 100000 + (++nb % 100000), pid: p.id, fl: p.h + 0.15, fh: 3.1, para: 0.9, open: false, door: 'S', shop: 0, balc: 0, win: 'std', bay: 3.6, ...o };
  rec.top = rec.fl + rec.floors * rec.fh;
  rec.cx = (rec.x0 + rec.x1) / 2; rec.cz = (rec.z0 + rec.z1) / 2;
  paveRect(rec.x0, rec.x1, rec.z0, rec.z1, 3);
  L.bldgs.push(rec); URBAN.bld.set(rec.id, rec);
  return rec;
}
// looks for a building of this settlement's style; kind: terrace | apartment | office | house | shop | works ...
function look(L, kind, r) {
  const st = L.p.style;
  const o = { trim: pick(r, TRIM) };
  if (kind === 'office') { const g = r() < 0.65; Object.assign(o, { wall: g ? M.glass : M.panel, col: g ? pick(r, PAL.glass) : pick(r, PAL.panel), win: g ? 'strip' : 'wide', bay: g ? 1.8 : 3.4, roof: { t: 'flat', col: pick(r, ROOFC.flat) }, fh: 3.6, para: 1.2 }); return o; }
  if (kind === 'apartment') {
    const m = st === 'modern' ? (r() < 0.6 ? M.panel : M.plaster) : st === 'industrial' ? (r() < 0.6 ? M.brick : M.panel) : r() < 0.45 ? M.brick : M.plaster;
    Object.assign(o, { wall: m, col: m === M.brick ? pick(r, PAL.brick) : m === M.panel ? pick(r, PAL.panel) : pick(r, st === 'port' ? PAL.pastel : PAL.plaster), win: 'std', bay: 3.6, roof: { t: 'flat', col: pick(r, ROOFC.flat) }, balc: r() < 0.7 ? 1 : 0, fh: 3.0 });
    return o;
  }
  if (kind === 'terrace') {
    const m = st === 'port' ? M.plaster : st === 'upland' ? (r() < 0.5 ? M.stone : M.plaster) : r() < 0.5 ? M.brick : r() < 0.85 ? M.plaster : M.stone;
    const pitched = st !== 'modern' && r() < 0.8;
    Object.assign(o, { wall: m, col: m === M.brick ? pick(r, PAL.brick) : m === M.stone ? pick(r, PAL.stone) : pick(r, st === 'port' ? PAL.pastel : PAL.plaster), win: 'tall', bay: 3.0, fh: 3.3,
      roof: pitched ? { t: r() < 0.3 ? 'mansard' : 'gable', col: r() < 0.6 ? pick(r, ROOFC.tile) : pick(r, ROOFC.slate) } : { t: 'flat', col: pick(r, ROOFC.flat) }, para: pitched ? 0.3 : 0.9 });
    return o;
  }
  if (kind === 'house') {
    const m = st === 'upland' ? (r() < 0.5 ? M.wood : M.stone) : r() < 0.4 ? M.brick : r() < 0.85 ? M.plaster : M.wood;
    Object.assign(o, { wall: m, col: m === M.brick ? pick(r, PAL.brick) : m === M.wood ? pick(r, PAL.wood) : m === M.stone ? pick(r, PAL.stone) : pick(r, st === 'port' ? PAL.pastel : PAL.plaster), win: 'std', bay: 3.2, fh: 2.9,
      roof: { t: r() < 0.55 ? 'gable' : 'hip', col: r() < 0.55 ? pick(r, ROOFC.tile) : pick(r, ROOFC.slate) }, para: 0.25 });
    return o;
  }
  if (kind === 'works') { const m = r() < 0.5 ? M.metal : M.brick; Object.assign(o, { wall: m, col: m === M.metal ? pick(r, PAL.metal) : pick(r, PAL.brick), win: 'high', bay: 6, fh: 7, roof: { t: r() < 0.5 ? 'saw' : 'flat', col: pick(r, ROOFC.metal) }, para: 0.4 }); return o; }
  Object.assign(o, { wall: M.plaster, col: pick(r, PAL.plaster), roof: { t: 'flat', col: pick(r, ROOFC.flat) } });
  return o;
}
// a row of buildings along one side of a block, frontages len apart; make(a0, a1) adds one
function row(a0, a1, minL, maxL, r, make) {
  let a = a0;
  while (a1 - a > minL * 0.75) { let len = minL + r() * (maxL - minL); if (a1 - a - len < minL * 0.75) len = a1 - a; make(a, a + len); a += len; }
}
const openOdds = kind => kind === 'house' ? 0.55 : kind === 'terrace' ? 0.42 : kind === 'apartment' ? 0.32 : kind === 'office' ? 0.3 : 0.5;
function fillBlock(L, b, r) {
  const p = L.p, { lot } = b, W = lot.x1 - lot.x0, D = lot.z1 - lot.z0, cx = (lot.x0 + lot.x1) / 2, cz = (lot.z0 + lot.z1) / 2;
  if (W < 8 || D < 8) { paveRect(lot.x0, lot.x1, lot.z0, lot.z1, 2); return; }
  const area = (code, x0 = lot.x0, x1 = lot.x1, z0 = lot.z0, z1 = lot.z1) => { paveRect(x0, x1, z0, z1, code); L.areas.push({ x0, x1, z0, z1, code }); };
  const doorTo = (side) => side;
  if (b.use === 'square') {
    area(4);
    L.items.push({ k: 'monument', x: cx, z: cz }); L.items.push({ k: 'fountain', x: cx + Math.min(W, D) * 0.25, z: cz });
    for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) L.trees.push({ x: cx + dx * (W / 2 - 5), z: cz + dz * (D / 2 - 5), s: 0.85, kind: 'broad' });
    for (let k = 0; k < 8; k++) { const a = k / 8 * 6.28; L.items.push({ k: 'bench', x: cx + Math.cos(a) * Math.min(W, D) * 0.32, z: cz + Math.sin(a) * Math.min(W, D) * 0.32, a }); }
    L.squares.push({ x: cx, z: cz, w: W, d: D }); L.spots.push({ type: 'hold', x: cx, z: cz, n: `${p.n} square` });
    return;
  }
  if (b.use === 'park') {
    area(6); paveRect(cx - 1.5, cx + 1.5, lot.z0, lot.z1, 2); paveRect(lot.x0, lot.x1, cz - 1.5, cz + 1.5, 2);
    L.areas.push({ x0: cx - 1.5, x1: cx + 1.5, z0: lot.z0, z1: lot.z1, code: 2 }, { x0: lot.x0, x1: lot.x1, z0: cz - 1.5, z1: cz + 1.5, code: 2 });
    const n = Math.round(W * D / 240);
    for (let k = 0; k < n; k++) { const x = lot.x0 + 3 + r() * (W - 6), z = lot.z0 + 3 + r() * (D - 6); if (Math.abs(x - cx) < 4 || Math.abs(z - cz) < 4) continue; L.trees.push({ x, z, s: 0.8 + r() * 0.5, kind: r() < 0.3 ? 'pine' : 'broad' }); }
    for (let k = 0; k < 4; k++) L.items.push({ k: 'bench', x: cx + (k < 2 ? -3 : 3), z: cz + (k % 2 ? 6 : -6), a: 0 });
    return;
  }
  if (b.use === 'parking') {
    area(5);
    for (let z = lot.z0 + 6; z < lot.z1 - 4; z += 13) for (let x = lot.x0 + 3; x < lot.x1 - 3; x += 2.9) if (r() < 0.55) L.cars.push({ x, z, yaw: r() < 0.5 ? 0 : Math.PI, parked: true, seed: (r() * 1e6) | 0 });
    return;
  }
  if (b.use === 'fuel') {
    area(5);
    // a forecourt on the street, pumps under a canopy, the shop at the back
    const sx = cx, sz = lot.z1 - 9;
    addB(L, { x0: sx - 9, x1: sx + 9, z0: sz - 5, z1: sz + 5, floors: 1, fh: 3.6, kind: 'shop', wall: M.panel, col: 0xe8e4da, trim: 0xc83a2a, win: 'wide', bay: 3, shop: 1, roof: { t: 'flat', col: 0x5a5a56 }, open: true, door: 'S' });
    L.items.push({ k: 'canopy', x: sx, z: lot.z0 + 13, w: 22, d: 12, col: 0xd8d4cc, band: 0xc83a2a });
    for (let k = -1; k <= 1; k++) L.items.push({ k: 'pump', x: sx + k * 6, z: lot.z0 + 13 });
    L.items.push({ k: 'tank', x: lot.x0 + 6, z: lot.z1 - 6 });
    L.spots.push({ type: 'fuel', x: sx, z: lot.z0 + 13, n: `${p.n} fuel station` });
    return;
  }
  if (b.use === 'church') {
    area(2);
    const nW = Math.min(16, W - 12), nD = Math.min(36, D - 14), x0 = cx - nW / 2, z0 = cz - nD / 2 + 4;
    const st = L.p.style === 'upland' ? M.stone : r() < 0.6 ? M.stone : M.brick, col = st === M.stone ? pick(r, PAL.stone) : pick(r, PAL.brick);
    addB(L, { x0, x1: x0 + nW, z0, z1: z0 + nD, floors: 1, fh: 10, kind: 'church', wall: st, col, trim: 0xd8d0bc, win: 'tall', bay: 4.5, roof: { t: 'gable', col: pick(r, ROOFC.slate), steep: 0.9 }, para: 0.2, open: false, door: 'S' });
    addB(L, { x0: cx - 4, x1: cx + 4, z0: z0 - 8, z1: z0, floors: 7, fh: 3.6, kind: 'tower', wall: st, col, trim: 0xd8d0bc, win: 'small', bay: 4, roof: { t: 'spire', col: pick(r, ROOFC.slate) }, para: 0.4, open: true, door: 'W' });
    for (let k = 0; k < 6; k++) L.trees.push({ x: lot.x0 + 3 + r() * (W - 6), z: lot.z1 - 3 - r() * 4, s: 0.9, kind: r() < 0.5 ? 'pine' : 'broad' });
    L.spots.push({ type: 'comms', x: cx, z: z0 - 4, n: `${p.n} church tower` });
    return;
  }
  if (b.use === 'hospital') {
    area(5);
    const x0 = lot.x0 + 4, x1 = lot.x1 - 4, z0 = lot.z0 + 4, dp = Math.min(18, D - 16);
    addB(L, { x0, x1, z0, z1: z0 + dp, floors: 5, kind: 'hospital', wall: M.panel, col: 0xe4e2da, trim: 0x3a7a9a, win: 'wide', bay: 3.4, fh: 3.4, roof: { t: 'flat', col: 0x6a6a66 }, open: true, door: 'S', sign: 'H' });
    addB(L, { x0: x0, x1: x0 + Math.min(20, W - 10), z0: z0 + dp, z1: Math.min(lot.z1 - 4, z0 + dp + 18), floors: 3, kind: 'hospital', wall: M.panel, col: 0xdcdad2, trim: 0x3a7a9a, win: 'wide', bay: 3.4, fh: 3.4, roof: { t: 'flat', col: 0x6a6a66 }, open: false, door: 'E' });
    L.items.push({ k: 'helipad', x: x1 - 12, z: lot.z1 - 12 });
    L.spots.push({ type: 'med', x: (x0 + x1) / 2, z: z0 - 3, n: `${p.n} hospital` });
    return;
  }
  if (b.use === 'civic' || b.use === 'school') {
    area(2);
    const civic = b.use === 'civic', dp = Math.min(20, D - 16), x0 = lot.x0 + 6, x1 = lot.x1 - 6, z0 = lot.z0 + 6;
    addB(L, { x0, x1, z0, z1: z0 + dp, floors: civic ? 3 : 2, fh: civic ? 4.2 : 3.6, kind: b.use, wall: civic ? M.stone : M.brick, col: civic ? 0xd0c8b4 : pick(r, PAL.brick), trim: 0xeeeae0, win: 'tall', bay: 3.6,
      roof: civic ? { t: 'hip', col: pick(r, ROOFC.slate) } : { t: 'flat', col: 0x5e5e5a }, para: civic ? 0.4 : 0.9, open: true, door: 'S' });
    if (civic) addB(L, { x0: (x0 + x1) / 2 - 3.5, x1: (x0 + x1) / 2 + 3.5, z0: z0 + 3, z1: z0 + 10, floors: 6, fh: 3.6, kind: 'tower', wall: M.stone, col: 0xd0c8b4, trim: 0xeeeae0, win: 'small', bay: 3.5, roof: { t: 'hip', col: pick(r, ROOFC.slate) }, para: 0.4, open: false, door: 'S' });
    L.spots.push({ type: civic ? 'intel' : 'hold', x: (x0 + x1) / 2, z: z0 - 3, n: `${p.n} ${civic ? 'town hall' : 'school'}` });
    if (!civic) { area(5, lot.x0 + 6, lot.x1 - 6, z0 + dp + 4, lot.z1 - 4); }
    return;
  }
  if (b.use === 'industry') {
    area(5);
    // sheds and halls round a yard, tanks, a chimney, containers and loading bays
    const big = W > 60 && D > 44;
    if (big) {
      const ww = Math.min(60, W - 14), dd = Math.min(30, D - 18), x0 = lot.x0 + 6, z0 = lot.z0 + 6;
      addB(L, { x0, x1: x0 + ww, z0, z1: z0 + dd, floors: 1, kind: 'works', ...look(L, 'works', r), open: r() < 0.45, door: 'N' });
      if (r() < 0.5) L.items.push({ k: 'chimney', x: x0 + ww + 3, z: z0 + 4, h: 26 + r() * 16 });
    } else {
      const ww = Math.min(30, W - 10), dd = Math.min(20, D - 12);
      addB(L, { x0: lot.x0 + 5, x1: lot.x0 + 5 + ww, z0: lot.z0 + 5, z1: lot.z0 + 5 + dd, floors: 1, kind: 'works', ...look(L, 'works', r), fh: 6, open: r() < 0.5, door: 'N' });
    }
    for (let k = 0; k < 2 + ((r() * 3) | 0); k++) L.items.push({ k: 'tank', x: lot.x1 - 6 - k * 7, z: lot.z1 - 7 });
    for (let k = 0; k < 6; k++) { const x = lot.x0 + 4 + r() * (W - 8), z = lot.z1 - 4 - r() * Math.min(14, D * 0.3); if (paveAt(x, z) !== 3) L.items.push({ k: 'container', x, z, along: r() < 0.5, col: pick(r, [0x8a5634, 0x3e5a6e, 0x5a6a3e, 0x7a6a3a, 0x8a2e2a]) }); }
    L.spots.push({ type: 'warehouse', x: cx, z: cz, n: `${p.n} works` });
    return;
  }
  if (b.use === 'houses' || b.use === 'village' || b.use === 'farm') {
    // detached houses on garden plots facing the street, a hedge or fence round each garden
    area(6);
    const vill = b.use !== 'houses', pl = vill ? 26 : 24;
    const sides = [];
    if (b.sS) sides.push('S'); if (b.sN) sides.push('N'); if (b.sW) sides.push('W'); if (b.sE) sides.push('E');
    if (!sides.length) sides.push('S');
    const done = [];
    for (const sd of sides) {
      const alongX = sd === 'S' || sd === 'N', a0 = alongX ? lot.x0 : lot.z0, a1 = alongX ? lot.x1 : lot.z1;
      for (let a = a0 + 3; a < a1 - pl * 0.7; a += pl) {
        if (r() < 0.12) continue;
        const hw = 8 + r() * 4, hd = 7 + r() * 3, mid = a + pl / 2, set = 5 + r() * 3;
        let x0, x1, z0, z1;
        if (sd === 'S') { x0 = mid - hw / 2; x1 = mid + hw / 2; z0 = lot.z0 + set; z1 = z0 + hd; }
        else if (sd === 'N') { x0 = mid - hw / 2; x1 = mid + hw / 2; z1 = lot.z1 - set; z0 = z1 - hd; }
        else if (sd === 'W') { z0 = mid - hw / 2; z1 = mid + hw / 2; x0 = lot.x0 + set; x1 = x0 + hd; }
        else { z0 = mid - hw / 2; z1 = mid + hw / 2; x1 = lot.x1 - set; x0 = x1 - hd; }
        if (x1 > lot.x1 - 1 || x0 < lot.x0 + 1 || z1 > lot.z1 - 1 || z0 < lot.z0 + 1) continue;
        if (done.some(q => q.x0 < x1 + 3 && q.x1 > x0 - 3 && q.z0 < z1 + 3 && q.z1 > z0 - 3)) continue;
        const farm = b.use === 'farm' && r() < 0.5;
        const rec = addB(L, { x0, x1, z0, z1, floors: farm ? 1 : r() < 0.7 ? 2 : 1, kind: farm ? 'barn' : 'house', ...look(L, 'house', r), door: sd, open: r() < openOdds('house') });
        if (farm) Object.assign(rec, { wall: M.wood, col: pick(r, [0x7a3a2e, 0x6a5a48, 0x8a7a5a]), fh: 4.5, roof: { t: 'gable', col: pick(r, ROOFC.metal) }, win: 'small', top: rec.fl + 4.5 });
        done.push(rec);
        // the garden: a path to the door, a hedge or a low fence along the street
        const pth = sd === 'S' ? [mid - 0.8, mid + 0.8, lot.z0, z0] : sd === 'N' ? [mid - 0.8, mid + 0.8, z1, lot.z1] : sd === 'W' ? [lot.x0, x0, mid - 0.8, mid + 0.8] : [x1, lot.x1, mid - 0.8, mid + 0.8];
        if (sd === 'S' || sd === 'N') paveRect(pth[0], pth[1], pth[2], pth[3], 2); else paveRect(pth[0], pth[1], pth[2], pth[3], 2);
        const fz = sd === 'S' ? lot.z0 + 0.4 : sd === 'N' ? lot.z1 - 0.4 : null, fx = sd === 'W' ? lot.x0 + 0.4 : sd === 'E' ? lot.x1 - 0.4 : null;
        const hedge = r() < 0.55;
        if (fz !== null) { L.items.push({ k: hedge ? 'hedge' : 'fence', x0: a + 0.5, x1: mid - 1.2, z0: fz - 0.3, z1: fz + 0.3 }, { k: hedge ? 'hedge' : 'fence', x0: mid + 1.2, x1: a + pl - 0.5, z0: fz - 0.3, z1: fz + 0.3 }); }
        else { L.items.push({ k: hedge ? 'hedge' : 'fence', x0: fx - 0.3, x1: fx + 0.3, z0: a + 0.5, z1: mid - 1.2 }, { k: hedge ? 'hedge' : 'fence', x0: fx - 0.3, x1: fx + 0.3, z0: mid + 1.2, z1: a + pl - 0.5 }); }
        if (r() < 0.6) L.trees.push({ x: Math.min(lot.x1 - 3, Math.max(lot.x0 + 3, (x0 + x1) / 2 + (r() - 0.5) * 14)), z: Math.min(lot.z1 - 3, Math.max(lot.z0 + 3, (z0 + z1) / 2 + (sd === 'S' ? 9 : sd === 'N' ? -9 : (r() - 0.5) * 14))), s: 0.7 + r() * 0.5, kind: r() < 0.4 ? 'pine' : 'broad' });
        if (r() < 0.35) { const cxp = sd === 'S' || sd === 'N' ? x1 + 2.2 : (x0 + x1) / 2, czp = sd === 'S' ? lot.z0 + 3 : sd === 'N' ? lot.z1 - 3 : z1 + 2.2; L.cars.push({ x: cxp, z: czp, yaw: sd === 'S' || sd === 'N' ? 0 : Math.PI / 2, parked: true, seed: (r() * 1e6) | 0 }); }
      }
    }
    return;
  }
  // perimeter blocks: buildings shoulder to shoulder along every street side round a courtyard
  const kind = b.use === 'offices' ? 'office' : b.use === 'apartments' ? 'apartment' : 'terrace';
  const city = p.kind === 'city', d = b.d;
  const floors = () => kind === 'office' ? 6 + ((r() * (p.style === 'modern' ? 10 : 5)) | 0) : kind === 'apartment' ? (city ? 4 + ((r() * 5) | 0) : 3 + ((r() * 2) | 0)) : (city ? (d < 0.2 ? 4 : 3) + ((r() * 2) | 0) : 2 + ((r() * 2) | 0));
  const dp = kind === 'office' ? 16 + r() * 6 : kind === 'apartment' ? 12 + r() * 3 : 10 + r() * 3;
  const fr = kind === 'office' ? [22, 38] : kind === 'apartment' ? [18, 30] : [7, 13];
  const blockLook = kind === 'terrace' ? null : look(L, kind, r);
  const bld = (x0, x1, z0, z1, door, onAv) => {
    if (x1 - x0 < 5.5 || z1 - z0 < 5.5) return;
    const lk = blockLook && r() < 0.7 ? { ...blockLook, trim: pick(r, TRIM) } : look(L, kind, r);
    addB(L, { x0, x1, z0, z1, floors: floors(), kind, ...lk, door, open: r() < openOdds(kind), shop: (onAv || (kind === 'terrace' && r() < 0.55)) && kind !== 'office' ? 1 : 0 });
  };
  const front = (sd) => sd === 'S' ? b.avS : sd === 'N' ? b.avN : sd === 'W' ? b.avW : b.avE;
  if (W < 2 * dp + 8 || D < 2 * dp + 8) {
    if (W >= D) row(lot.x0, lot.x1, fr[0], fr[1], r, (a, c) => bld(a, c, lot.z0, lot.z1, b.sS ? 'S' : 'N', front(b.sS ? 'S' : 'N')));
    else row(lot.z0, lot.z1, fr[0], fr[1], r, (a, c) => bld(lot.x0, lot.x1, a, c, b.sW ? 'W' : 'E', front(b.sW ? 'W' : 'E')));
    return;
  }
  row(lot.x0, lot.x1, fr[0], fr[1], r, (a, c) => bld(a, c, lot.z0, lot.z0 + dp, 'S', front('S')));
  row(lot.x0, lot.x1, fr[0], fr[1], r, (a, c) => bld(a, c, lot.z1 - dp, lot.z1, 'N', front('N')));
  row(lot.z0 + dp, lot.z1 - dp, fr[0], fr[1], r, (a, c) => bld(lot.x0, lot.x0 + dp, a, c, 'W', front('W')));
  row(lot.z0 + dp, lot.z1 - dp, fr[0], fr[1], r, (a, c) => bld(lot.x1 - dp, lot.x1, a, c, 'E', front('E')));
  // the courtyard: paved with a tree or two, or a garden
  const y0 = lot.x0 + dp, y1 = lot.x1 - dp, q0 = lot.z0 + dp, q1 = lot.z1 - dp;
  if (r() < 0.5) area(5, y0, y1, q0, q1); else { area(6, y0, y1, q0, q1); for (let k = 0; k < Math.min(4, (y1 - y0) * (q1 - q0) / 300); k++) L.trees.push({ x: y0 + 3 + r() * (y1 - y0 - 6), z: q0 + 3 + r() * (q1 - q0 - 6), s: 0.7 + r() * 0.4, kind: 'broad' }); }
}

// ---------------------------------------------------------------- making a building solid
// the record's collision boxes: walls with openings where the windows and the door are (open buildings), floors,
// a stair to every floor (and the roof when it's flat), inner walls with doorways and furniture; closed buildings
// are four walls and a roof (their windows are painted on)
const STEPC = 0x9a958a, SLAB = 0xb2aea4, RAIL = 0x4a4c4e;
function shopFloor(rec) { return rec.shop ? 1 : 0; }
export function makeSolid(rec) {
  if (rec.boxes) return rec;
  const { x0, x1, z0, z1, floors, fh, fl, open } = rec, top = fl + floors * fh, col = rec.col, roof = rec.roof?.col ?? 0x5a5a56;
  const pitched = rec.roof && rec.roof.t !== 'flat';
  rec.top = top; rec.boxes = []; rec.extra = [];
  const levels = []; for (let k = 0; k < floors; k++) levels.push(fl + k * fh);
  rec.st = bldBegin({ kind: open ? 'city' : 'city-closed', fl, floors: levels, hide: on => { rec.hidden = !!on; URBAN.hooks.hide?.(rec, !!on); } });
  const add = (a, b_, c, d, e, f, mat, cl, o) => { if (b_ - a < 0.02 || d - c < 0.02 || f - e < 0.02) return null; const bx = addBox({ x0: Math.min(a, b_), x1: Math.max(a, b_), y0: c, y1: d, z0: Math.min(e, f), z1: Math.max(e, f), mat, col: cl, city: true, ...o }); rec.boxes.push(bx); return bx; };
  const wmat = rec.wall === M.wood ? 'wood' : rec.wall === M.metal || rec.wall === M.glass ? 'steel' : 'concrete';
  // the ground slab (not part of the building: it isn't knocked down with it)
  rec.extra.push(addBox({ x0, x1, y0: fl - 0.75, y1: fl, z0, z1, mat: 'concrete', col: SLAB, city: true, base: true }));
  const wallTop = top + (pitched ? 0 : rec.para);
  if (!open) {
    add(x0, x1, fl, wallTop, z0, z0 + T, wmat, col, { face: 'S' }); add(x0, x1, fl, wallTop, z1 - T, z1, wmat, col, { face: 'N' });
    add(x0, x0 + T, fl, wallTop, z0 + T, z1 - T, wmat, col, { face: 'W' }); add(x1 - T, x1, fl, wallTop, z0 + T, z1 - T, wmat, col, { face: 'E' });
    add(x0 + T, x1 - T, top - 0.3, top, z0 + T, z1 - T, 'concrete', roof, { slab: true, noClimb: pitched, roof: true });
  } else {
    // walls: openings for the windows (and a shop front and the door on the ground floor)
    const wall = side => {
      const along = side === 'S' || side === 'N', a0 = along ? x0 : z0 + T, a1 = along ? x1 : z1 - T, len = a1 - a0, { n, w } = bays(len, rec.bay);
      const wd = winDims(rec.win, w, fh), door = side === rec.door ? Math.floor(n / 2) : -1;
      const put = (p0, p1, y0, y1) => { if (p1 - p0 < 0.04 || y1 - y0 < 0.04) return;
        if (side === 'S') add(p0, p1, y0, y1, z0, z0 + T, wmat, col, { face: side }); else if (side === 'N') add(p0, p1, y0, y1, z1 - T, z1, wmat, col, { face: side });
        else if (side === 'W') add(x0, x0 + T, y0, y1, p0, p1, wmat, col, { face: side }); else add(x1 - T, x1, y0, y1, p0, p1, wmat, col, { face: side }); };
      for (let k = 0; k < floors; k++) {
        const y = levels[k], shop = k === 0 && rec.shop && side === rec.door;
        const ww = shop ? w - 0.6 : wd.ww, sill = shop ? 0.45 : wd.sill, wtop = shop ? Math.min(fh - 0.35, 2.9) : wd.top;
        let p = a0;
        for (let m = 0; m < n; m++) {
          const c = a0 + (m + 0.5) * w, isDoor = k === 0 && m === door, hw = isDoor ? Math.max(0.55, Math.min(ww, 1.1) / 2) : ww / 2;
          put(p, c - hw, y, y + fh); // pier
          if (!isDoor) put(c - hw, c + hw, y, y + sill); // under the window
          put(c - hw, c + hw, y + (isDoor ? 2.2 : wtop), y + fh); // over it
          p = c + hw;
        }
        put(p, a1, y, y + fh);
      }
      if (!pitched) put(a0, a1, top, wallTop); // parapet
    };
    for (const s of ['S', 'N', 'W', 'E']) wall(s);
    // the stair: one straight flight a storey, stacked in the back corner; a hole in each floor over it
    const back = rec.door === 'E' ? 'W' : rec.door === 'W' ? 'E' : 'E', sw = 1.3, run = Math.min(3.8, z1 - z0 - 2 * T - 2.4);
    const hx0 = back === 'E' ? x1 - T - sw : x0 + T, hx1 = hx0 + sw, hz0 = z0 + T + 1.0, hz1 = hz0 + run;
    const flights = pitched ? floors - 1 : floors, ns = Math.ceil(fh / 0.4), rise = fh / ns, sr = run / ns;
    for (let k = 0; k < flights; k++) for (let s = 1; s <= ns; s++) { const y = levels[k] + s * rise; add(hx0, hx1, y - 0.35, y, hz0 + (s - 1) * sr, hz0 + s * sr, 'concrete', STEPC, { slab: true, step: true }); }
    const ix0 = x0 + T, ix1 = x1 - T, iz0 = z0 + T, iz1 = z1 - T;
    for (let k = 1; k <= floors; k++) {
      const y = k === floors ? top : levels[k], c = k === floors ? roof : SLAB, o2 = { slab: true, roof: k === floors, noClimb: k === floors && pitched };
      const hole = k < floors || !pitched;
      if (!hole) { add(ix0, ix1, y - 0.25, y, iz0, iz1, 'concrete', c, o2); continue; }
      if (hx0 > ix0 + 0.05) add(ix0, hx0, y - 0.25, y, iz0, iz1, 'concrete', c, o2);
      if (hx1 < ix1 - 0.05) add(hx1, ix1, y - 0.25, y, iz0, iz1, 'concrete', c, o2);
      add(hx0, hx1, y - 0.25, y, iz0, hz0, 'concrete', c, o2); add(hx0, hx1, y - 0.25, y, hz1, iz1, 'concrete', c, o2);
      const rx = back === 'E' ? hx0 - 0.06 : hx1 + 0.06;
      add(rx - 0.05, rx + 0.05, y, y + 1.0, k === floors ? hz0 : hz0 + 1.4, hz1 - 1.1, 'steel', RAIL, { noClimb: true, rail: true });
      if (k === floors) add(hx0, hx1, y, y + 1.0, hz0 - 0.1, hz0, 'steel', RAIL, { noClimb: true, rail: true });
    }
    // rooms: a wall down the middle of deep buildings and across the long ones, each with a doorway, and furniture
    const r = rng(rec.id), deep = Math.min(x1 - x0, z1 - z0) >= 9, alongX = x1 - x0 >= z1 - z0;
    const inner = [];
    for (let k = 0; k < floors; k++) {
      const y0 = levels[k], y1 = levels[k] + fh - 0.25;
      if (deep && rec.kind !== 'works' && rec.kind !== 'church') {
        if (alongX) { const mz = (z0 + z1) / 2; let a = ix0; while (a < ix1 - 0.5) { const b = Math.min(ix1, a + 6 + r() * 3); const dc = (a + b) / 2; if (!(dc > hx0 - 1 && dc < hx1 + 1)) { add(a, dc - 0.55, y0, y1, mz - 0.1, mz + 0.1, wmat, col, { inner: true }); add(dc + 0.55, b, y0, y1, mz - 0.1, mz + 0.1, wmat, col, { inner: true }); add(dc - 0.55, dc + 0.55, y0 + 2.15, y1, mz - 0.1, mz + 0.1, wmat, col, { inner: true }); } a = b; } }
        else { const mx = (x0 + x1) / 2; let a = iz0; while (a < iz1 - 0.5) { const b = Math.min(iz1, a + 6 + r() * 3); const dc = (a + b) / 2; if (!(mx > hx0 - 1 && mx < hx1 + 1 && dc < hz1 + 1)) { add(mx - 0.1, mx + 0.1, y0, y1, a, dc - 0.55, wmat, col, { inner: true }); add(mx - 0.1, mx + 0.1, y0, y1, dc + 0.55, b, wmat, col, { inner: true }); add(mx - 0.1, mx + 0.1, y0 + 2.15, y1, dc - 0.55, dc + 0.55, wmat, col, { inner: true }); } a = b; } }
      }
      inner.push(furnish(rec, k, y0, add, r, { hx0: hx0 - 0.4, hx1: hx1 + 0.4, hz0: hz0 - 1.4, hz1: hz1 + 0.4 }));
    }
    rec.furn = inner.flat();
  }
  // pitched roofs: the roof itself is drawn; a few stepped slabs make it solid for bullets and blasts
  if (pitched) {
    const rh = roofH(rec), along = (x1 - x0) >= (z1 - z0), n = 3;
    for (let k = 1; k <= n; k++) {
      const t = k / (n + 1), y = top + rh * t;
      if (along) { const half = (z1 - z0) / 2 * (1 - t); add(x0, x1, y - rh / (n + 1), y, (z0 + z1) / 2 - half, (z0 + z1) / 2 + half, 'concrete', roof, { noClimb: true, roofStep: true }); }
      else { const half = (x1 - x0) / 2 * (1 - t); add((x0 + x1) / 2 - half, (x0 + x1) / 2 + half, y - rh / (n + 1), y, z0, z1, 'concrete', roof, { noClimb: true, roofStep: true }); }
    }
  }
  bldEnd();
  return rec;
}
export function roofH(rec) {
  const t = rec.roof?.t; if (!t || t === 'flat') return 0;
  const span = Math.min(rec.x1 - rec.x0, rec.z1 - rec.z0);
  if (t === 'spire') return 14;
  if (t === 'saw') return 2.6;
  if (t === 'mansard') return Math.min(4.2, span * 0.35);
  return Math.min(span * (rec.roof.steep || (t === 'hip' ? 0.38 : 0.45)), 9);
}
// furniture for one storey of an open building: tables, beds, sofas, shelves, desks, counters (low ones are cover)
const FURN = { wood: 0x7a5a3e, dark: 0x4a3a2c, sofa: [0x6a4a3a, 0x3e4e5e, 0x5a6a4a, 0x7a6a5a], metal: 0x6a6e70, white: 0xd8d6d0 };
function furnish(rec, k, y, add, r, stair) {
  const out = [], { x0, x1, z0, z1 } = rec, ix0 = x0 + T + 0.2, ix1 = x1 - T - 0.2, iz0 = z0 + T + 0.2, iz1 = z1 - T - 0.2;
  const free = (a, b, c, d) => !(a < stair.hx1 && b > stair.hx0 && c < stair.hz1 && d > stair.hz0) && a > ix0 && b < ix1 && c > iz0 && d < iz1;
  const put = (a, b, h, c, d, mat, cl, vis) => { if (!free(a, b, c, d)) return; if (vis) { out.push({ x0: a, x1: b, y0: y, y1: y + h, z0: c, z1: d, col: cl }); return; } const bx = add(a, b, y, y + h, c, d, mat, cl, { furn: true, noClimb: h > 1.2 }); if (bx) out.push(bx); };
  const W = ix1 - ix0, D = iz1 - iz0, n = Math.max(1, Math.round(W * D / 30));
  const kind = rec.kind, shopFl = k === 0 && rec.shop;
  for (let q = 0; q < n; q++) {
    const x = ix0 + 1 + r() * Math.max(0.5, W - 2), z = iz0 + 1 + r() * Math.max(0.5, D - 2), t = r();
    if (kind === 'works') { if (t < 0.5) put(x - 1.2, x + 1.2, 1.6, z - 0.8, z + 0.8, 'steel', FURN.metal); else put(x - 0.6, x + 0.6, 1.2, z - 0.6, z + 0.6, 'wood', 0x6e6a40); continue; }
    if (shopFl) { if (t < 0.6) put(x - 1.4, x + 1.4, 1.7, z - 0.25, z + 0.25, 'wood', FURN.wood); else put(x - 1, x + 1, 1.0, z - 0.4, z + 0.4, 'wood', FURN.dark); continue; }
    if (kind === 'office' || kind === 'hospital' || kind === 'civic' || kind === 'school') { if (t < 0.7) put(x - 0.8, x + 0.8, 0.75, z - 0.4, z + 0.4, 'wood', kind === 'hospital' ? FURN.white : FURN.wood); else put(x - 1, x + 1, 1.9, z - 0.2, z + 0.2, 'steel', FURN.metal); continue; }
    // homes: a table, a sofa, a bed, a wardrobe or bookcase
    if (t < 0.3) put(x - 0.9, x + 0.9, 0.76, z - 0.5, z + 0.5, 'wood', FURN.wood);
    else if (t < 0.55) put(x - 1, x + 1, 0.85, z - 0.45, z + 0.45, 'wood', pick(r, FURN.sofa));
    else if (t < 0.8) put(x - 1, x + 1, 0.55, z - 0.8, z + 0.8, 'wood', 0xd8d0c0);
    else put(x - 0.6, x + 0.6, 1.9, z - 0.3, z + 0.3, 'wood', FURN.dark);
  }
  return out;
}

// ---------------------------------------------------------------- streaming: buildings come and go with their tiles
// the buildings of every settlement that reaches into a tile, laid out first if needed
export function placesNear(x0, x1, z0, z1) { initWorld(); return WORLD.places.filter(p => p.x + p.r * 1.3 > x0 && p.x - p.r * 1.3 < x1 && p.z + p.r * 1.3 > z0 && p.z - p.r * 1.3 < z1); }
export function tileBuildings(tile, TILE) {
  const x0 = tile.x0, x1 = x0 + TILE, z0 = tile.z0, z1 = z0 + TILE, out = [];
  for (const p of placesNear(x0, x1, z0, z1)) { const L = layoutPlace(p); for (const b of L.bldgs) if (b.cx >= x0 && b.cx < x1 && b.cz >= z0 && b.cz < z1) out.push(b); }
  return out;
}
export function solidify(rec) { if (URBAN.ruined.has(rec.id)) { rec.ruin = true; return rec; } makeSolid(rec); URBAN.hooks.made?.(rec); return rec; }
export function unsolidify(rec) {
  if (!rec.boxes) return;
  URBAN.hooks.dropped?.(rec);
  if (rec.st) bldDrop(rec.st);
  for (const b of rec.boxes) removeBox(b); for (const b of rec.extra || []) removeBox(b);
  rec.boxes = null; rec.extra = null; rec.st = null; rec.hidden = false; rec.furn = null;
}
// street-level solids of a tile (kerbs), and the things in the streets with a cylinder each (lamps, trees)
export function tileStreet(tile, TILE) {
  const x0 = tile.x0, x1 = x0 + TILE, z0 = tile.z0, z1 = z0 + TILE, made = { boxes: [], cyls: [] };
  for (const p of placesNear(x0, x1, z0, z1)) {
    const L = layoutPlace(p);
    for (const w of L.walls) { const cx = (w.x0 + w.x1) / 2, cz = (w.z0 + w.z1) / 2; if (cx < x0 || cx >= x1 || cz < z0 || cz >= z1) continue; made.boxes.push(addBox({ ...w, mat: 'concrete', col: 0xa8a49a, walk: true, city: true })); }
    for (const l of L.lamps) if (l.x >= x0 && l.x < x1 && l.z >= z0 && l.z < z1) made.cyls.push(addCyl({ x: l.x, z: l.z, r: 0.1, y0: l.y, y1: l.y + 6, mat: 'steel' }));
    for (const t of L.trees) if (t.x >= x0 && t.x < x1 && t.z >= z0 && t.z < z1) made.cyls.push(addCyl({ x: t.x, z: t.z, r: 0.26 * t.s + 0.06, y0: p.h - 1, y1: p.h + 3.6 * t.s, mat: 'wood', tree: true }));
  }
  return made;
}
export function dropStreet(made) { for (const b of made.boxes) removeBox(b); for (const c of made.cyls) removeCyl(c); }
