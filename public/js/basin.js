// Calder Basin's city of Calder: a street grid either side of the river, pavements, squares, parks, a rail yard and
// multi-storey buildings you can go into (stairs to every floor and the roof). Pure JS: the drawing is in citydraw.js.
// Town buildings are made of axis-aligned collision boxes like every other building, but they are drawn by citydraw.js
// in 160 m cells (a plain block with painted windows from afar, every wall, floor and stair close up), because the
// thousands of storeys here would be far too heavy merged into the general prop batches.
import { heightAt, townEdge, TOWN_H, riverZ, rng, roads, PAVE, fbm } from './terrain.js';
import { addBox, addCyl } from './collide.js';
import { bldBegin, bldEnd } from './structs.js';

export const CITY = { lines: null, blocks: [], segs: [], gates: [], bridges: [], quays: [], lamps: [], rails: [], marks: [], walks: [], yards: [], districts: [], areas: [], misc: [] };
export const BUILDINGS = [];
// the building-damage system plugs in here: begin({ kind, fl, floors, hide }) returns its record, end() closes it
export const BLD = { begin: bldBegin, end: bldEnd };
// citydraw.js plugs in here so a building can be left out of (or put back into) its cell's drawing
export const CITYDRAW = { hide: null };

const CS = 160; // drawing cells
export const cellOf = (x, z) => Math.floor((x + 3200) / CS) * 1000 + Math.floor((z + 3200) / CS);
export const cellCentre = k => ({ x: Math.floor(k / 1000) * CS - 3200 + CS / 2, z: (k % 1000) * CS - 3200 + CS / 2 });

// pavement codes (PAVE): 1 road, 2 pavement and yards, 3 building floor, 4 stone square and quayside, 5 car park and rail yard
function paveInit() { const R = 2100; Object.assign(PAVE, { x0: -R, z0: -R, w: 2 * R, h: 2 * R }); PAVE.m = new Uint8Array(PAVE.w * PAVE.h); }
function pave(x0, x1, z0, z1, code, keep = false) {
  const m = PAVE.m, i0 = Math.max(0, Math.floor(Math.min(x0, x1) - PAVE.x0)), i1 = Math.min(PAVE.w - 1, Math.ceil(Math.max(x0, x1) - PAVE.x0) - 1);
  const j0 = Math.max(0, Math.floor(Math.min(z0, z1) - PAVE.z0)), j1 = Math.min(PAVE.h - 1, Math.ceil(Math.max(z0, z1) - PAVE.z0) - 1);
  for (let j = j0; j <= j1; j++) { const o = j * PAVE.w; for (let i = i0; i <= i1; i++) if (!keep || !m[o + i]) m[o + i] = code; }
}

const WALLC = [0xd8cdb4, 0xc9b48e, 0xb9b2a6, 0xa86a52, 0xc8bfae, 0x9fa6a8, 0xe2dccb, 0xb08a64, 0x8e7f70, 0xcfc29a, 0x9c5a44, 0xbfb8a8];
const ROOFC = [0x4a4a48, 0x5a5752, 0x3e3f40, 0x625d56];
const SLAB = 0xb2aea4, STEPC = 0x9a958a, CURB = 0xa8a49a, QUAY = 0x8f8a80;
// a solid box with its colour (b.col) for drawing; drawn by citydraw.js, not by the general prop batches
const Bm = (...a) => B(...a);
function B(x0, x1, y0, y1, z0, z1, mat, col, o) { const b = addBox({ x0: Math.min(x0, x1), x1: Math.max(x0, x1), y0, y1, z0: Math.min(z0, z1), z1: Math.max(z0, z1), mat, ...o }); b.col = col; b.city = true; return b; }

// ---------------------------------------------------------------- buildings
// floors are fh apart; windows sit in bays about 3.4 m wide, 0.9 m above each floor up to 2.4 m; a door takes the
// ground-floor window in the middle bay of the front wall. Open buildings have every floor, a stair to each and to the
// roof; closed ones are four walls and a roof (their windows are painted on).
const T = 0.3, SILL = 0.9, WTOP = 2.4, WW = 1.6, PARA = 1.0;
export function bays(len) { const n = Math.max(1, Math.round(len / 3.8)); return { n, w: len / n }; }
let bid = 0;
export function makeBuilding(o) {
  const { x0, x1, z0, z1 } = o, floors = o.floors, fh = o.fh || 3.0, open = !!o.open;
  const g = TOWN_H, fl = g + 0.15, top = fl + floors * fh, col = o.col, roof = o.roof ?? ROOFC[bid % ROOFC.length];
  const rec = { id: ++bid, x0, x1, z0, z1, fl, floors, fh, top, para: o.para ?? PARA, col, roof, open, door: o.door || 'S', kind: o.kind || 'block', boxes: [], hidden: false, st: null, cell: cellOf((x0 + x1) / 2, (z0 + z1) / 2) };
  // the ground slab belongs to the ground, not the building (it isn't knocked down with it)
  B(x0, x1, g - 0.6, fl, z0, z1, 'concrete', SLAB, { base: true });
  pave(x0, x1, z0, z1, 3);
  const levels = []; for (let k = 0; k < floors; k++) levels.push(fl + k * fh);
  rec.st = BLD.begin?.({ kind: open ? 'city' : 'city-closed', fl, floors: levels, hide: on => { rec.hidden = !!on; CITYDRAW.hide?.(rec, !!on); } }) || null;
  const add = (a, b_, c, d, e, f, mat, cl, opt) => { const bx = B(a, b_, c, d, e, f, mat, cl, opt); rec.boxes.push(bx); return bx; };
  const wallTop = top + rec.para;
  if (!open) {
    add(x0, x1, fl, wallTop, z0, z0 + T, 'concrete', col, { face: 'S' }); add(x0, x1, fl, wallTop, z1 - T, z1, 'concrete', col, { face: 'N' });
    add(x0, x0 + T, fl, wallTop, z0 + T, z1 - T, 'concrete', col, { face: 'W' }); add(x1 - T, x1, fl, wallTop, z0 + T, z1 - T, 'concrete', col, { face: 'E' });
    add(x0 + T, x1 - T, top - 0.3, top, z0 + T, z1 - T, 'concrete', roof, { slab: true, noClimb: true, roof: true });
  } else {
    // walls: piers the full height between the windows, and a band across the wall between each row of windows
    const wall = (side) => {
      const along = side === 'S' || side === 'N', a0 = along ? x0 : z0 + T, a1 = along ? x1 : z1 - T, len = a1 - a0, { n, w } = bays(len);
      const ww = Math.min(WW, w - 0.8), door = side === rec.door ? Math.floor(n / 2) : -1;
      const put = (p0, p1, y0, y1) => { if (p1 - p0 < 0.04 || y1 - y0 < 0.04) return;
        if (side === 'S') add(p0, p1, y0, y1, z0, z0 + T, 'concrete', col, { face: side }); else if (side === 'N') add(p0, p1, y0, y1, z1 - T, z1, 'concrete', col, { face: side });
        else if (side === 'W') add(x0, x0 + T, y0, y1, p0, p1, 'concrete', col, { face: side }); else add(x1 - T, x1, y0, y1, p0, p1, 'concrete', col, { face: side }); };
      let p = a0;
      for (let m = 0; m < n; m++) { const c = a0 + (m + 0.5) * w; put(p, c - ww / 2, fl, wallTop); p = c + ww / 2; }
      put(p, a1, fl, wallTop);
      for (let k = 0; k <= floors; k++) {
        const y0 = k === 0 ? fl : levels[k - 1] + WTOP, y1 = k === floors ? wallTop : levels[k] + SILL;
        if (k === 0 && door >= 0) { const c = a0 + (door + 0.5) * w; put(a0, c - ww / 2, y0, y1); put(c + ww / 2, a1, y0, y1); }
        else put(a0, a1, y0, y1);
      }
    };
    for (const s of ['S', 'N', 'W', 'E']) wall(s);
    // the stair: one straight flight a storey, stacked, in the corner at the back; each floor has a hole over the flight
    const back = rec.door === 'E' ? 'W' : 'E', sw = 1.3, run = Math.min(3.6, z1 - z0 - 2 * T - 2.6);
    const hx0 = back === 'E' ? x1 - T - sw : x0 + T, hx1 = hx0 + sw, hz0 = z0 + T + 1.1, hz1 = hz0 + run;
    const n = Math.ceil(fh / 0.4), rise = fh / n, sr = run / n;
    for (let k = 0; k < floors; k++) for (let s = 1; s <= n; s++) { const y = levels[k] + s * rise; add(hx0, hx1, y - 0.35, y, hz0 + (s - 1) * sr, hz0 + s * sr, 'concrete', STEPC, { slab: true, step: true }); }
    // floors and the roof, around the stair hole
    const ix0 = x0 + T, ix1 = x1 - T, iz0 = z0 + T, iz1 = z1 - T;
    for (let k = 1; k <= floors; k++) {
      const y = k === floors ? top : levels[k], c = k === floors ? roof : SLAB, o2 = { slab: true, roof: k === floors };
      if (hx0 > ix0 + 0.05) add(ix0, hx0, y - 0.25, y, iz0, iz1, 'concrete', c, o2);
      if (hx1 < ix1 - 0.05) add(hx1, ix1, y - 0.25, y, iz0, iz1, 'concrete', c, o2);
      add(hx0, hx1, y - 0.25, y, iz0, hz0, 'concrete', c, o2); add(hx0, hx1, y - 0.25, y, hz1, iz1, 'concrete', c, o2);
      // a rail along the open side of the hole (and across its low end on the roof, where nothing climbs on from)
      const rx = back === 'E' ? hx0 - 0.06 : hx1 + 0.06;
      add(rx - 0.05, rx + 0.05, y, y + 1.0, k === floors ? hz0 : hz0 + 1.4, hz1 - 1.1, 'steel', 0x4a4c4e, { noClimb: true, rail: true });
      if (k === floors) add(hx0, hx1, y, y + 1.0, hz0 - 0.1, hz0, 'steel', 0x4a4c4e, { noClimb: true, rail: true });
    }
    // an inner wall with a doorway on each floor of the wider buildings, for cover inside
    if (x1 - x0 > 13) {
      const px = (x0 + x1) / 2 + (back === 'E' ? -1.5 : 1.5), mz = (z0 + z1) / 2;
      for (let k = 0; k < floors; k++) { const y0 = levels[k], y1 = levels[k] + fh - 0.25;
        add(px - 0.1, px + 0.1, y0, y1, iz0, mz - 0.6, 'concrete', col, { inner: true }); add(px - 0.1, px + 0.1, y0, y1, mz + 0.6, iz1, 'concrete', col, { inner: true }); }
    }
  }
  BLD.end?.();
  BUILDINGS.push(rec);
  return rec;
}

// ---------------------------------------------------------------- the city
const near = (a, b, d) => Math.abs(a - b) < d;
function lineSet(r) { const out = []; let v = -2050 + r() * 30; while (v < 2050) { out.push(Math.round(v)); const a = Math.abs(v); v += a < 520 ? 64 + r() * 26 : a < 1100 ? 92 + r() * 34 : 118 + r() * 42; } return out; }
// the river's band across [a0, a1] along x: its lowest and highest centre line
function riverBand(a0, a1) { let lo = 1e9, hi = -1e9; for (let k = 0; k <= 6; k++) { const z = riverZ(a0 + (a1 - a0) * k / 6); lo = Math.min(lo, z); hi = Math.max(hi, z); } return [lo, hi]; }
const RIV = 26; // quay walls this far either side of the river's centre line

// h: helpers from layout.js (house, warehouse, container, car, tree, bush, addClear, spot, HOUSES, WAREHOUSES)
export function buildCity(h) {
  for (const k of Object.keys(CITY)) if (Array.isArray(CITY[k])) CITY[k].length = 0;
  BUILDINGS.length = 0; bid = 0;
  paveInit();
  const r = rng(4417);
  const xs = lineSet(r), zs = lineSet(r);
  const mid = a => a.reduce((b, v, i) => Math.abs(v) < Math.abs(a[b]) ? i : b, 0);
  const avX = new Set(), avZ = new Set(), mx = mid(xs), mz = mid(zs);
  xs.forEach((_, i) => { if ((i - mx) % 4 === 0) avX.add(i); }); zs.forEach((_, j) => { if ((j - mz) % 4 === 0) avZ.add(j); });
  const hwX = i => avX.has(i) ? 7 : 4.5, hwZ = j => avZ.has(j) ? 7 : 4.5, swX = i => avX.has(i) ? 4 : 3, swZ = j => avZ.has(j) ? 4 : 3;
  CITY.lines = { xs, zs, avX, avZ };
  const NI = xs.length - 1, NJ = zs.length - 1;
  // what each block is
  const kind = [], bk = (i, j) => (i < 0 || j < 0 || i >= NI || j >= NJ) ? 'out' : kind[i + j * NI];
  for (let j = 0; j < NJ; j++) for (let i = 0; i < NI; i++) {
    const a0 = xs[i], a1 = xs[i + 1], b0 = zs[j], b1 = zs[j + 1];
    const inside = [[a0, b0], [a1, b0], [a0, b1], [a1, b1]].every(([x, z]) => townEdge(x, z) > 12);
    const [lo, hi] = riverBand(a0, a1);
    kind.push(!inside ? 'out' : (hi > b0 - RIV - 6 && lo < b1 + RIV + 6) ? 'river' : 'city');
  }
  // streets: a stretch of line between two crossings exists when a city block lies on either side of it
  const segs = CITY.segs;
  const crossesRiverX = (x, z0, z1) => { const zr = riverZ(x); return zr > z0 - RIV - 8 && zr < z1 + RIV + 8; };
  for (let j = 0; j <= NJ; j++) for (let i = 0; i < NI; i++) {
    const A = bk(i, j - 1), C = bk(i, j); if (A !== 'city' && C !== 'city') continue;
    const z = zs[j], [lo, hi] = riverBand(xs[i], xs[i + 1]); if (hi > z - RIV - hwZ(j) && lo < z + RIV + hwZ(j)) continue;
    const alley = !avZ.has(j) && A === 'city' && C === 'city' && Math.hypot((xs[i] + xs[i + 1]) / 2, z) > 650 && r() < 0.1;
    segs.push({ ax: xs[i], az: z, bx: xs[i + 1], bz: z, hw: hwZ(j), sw: swZ(j), along: 'x', av: avZ.has(j), alley, li: j, i });
  }
  for (let i = 0; i <= NI; i++) for (let j = 0; j < NJ; j++) {
    const A = bk(i - 1, j), C = bk(i, j), x = xs[i];
    const wet = crossesRiverX(x, zs[j], zs[j + 1]);
    if (wet) {
      // a bridge on every avenue and every third street, where there is city on both banks
      if (!(avX.has(i) || i % 3 === 0)) continue;
      let ju = j; while (ju > 0 && bk(i, ju) === 'river' && bk(i - 1, ju) !== 'city' && bk(i, ju - 1) === 'river') ju--;
      const north = [bk(i - 1, j - 1), bk(i, j - 1)].includes('city') || [bk(i - 1, j - 2), bk(i, j - 2)].includes('city');
      const south = [bk(i - 1, j + 1), bk(i, j + 1)].includes('city') || [bk(i - 1, j + 2), bk(i, j + 2)].includes('city');
      if (!north || !south) continue;
      segs.push({ ax: x, az: zs[j], bx: x, bz: zs[j + 1], hw: hwX(i), sw: swX(i), along: 'z', av: avX.has(i), bridge: true, li: i, j });
      continue;
    }
    if (A !== 'city' && C !== 'city' && !(A === 'river' || C === 'river')) continue;
    if (A !== 'city' && C !== 'city') { // between river blocks: only where it joins a bridge
      if (!(avX.has(i) || i % 3 === 0)) continue;
    }
    const alley = !avX.has(i) && A === 'city' && C === 'city' && Math.hypot(x, (zs[j] + zs[j + 1]) / 2) > 650 && r() < 0.1;
    segs.push({ ax: x, az: zs[j], bx: x, bz: zs[j + 1], hw: hwX(i), sw: swX(i), along: 'z', av: avX.has(i), alley, li: i, j });
  }
  // drop stretches that lead nowhere (no other stretch at either end)
  const endKey = (x, z) => Math.round(x) * 100000 + Math.round(z);
  for (let pass = 0; pass < 3; pass++) {
    const cnt = new Map(); for (const s of segs) for (const k of [endKey(s.ax, s.az), endKey(s.bx, s.bz)]) cnt.set(k, (cnt.get(k) || 0) + 1);
    for (let n = segs.length - 1; n >= 0; n--) { const s = segs[n]; if (s.bridge) continue; if ((cnt.get(endKey(s.ax, s.az)) || 0) < 2 && (cnt.get(endKey(s.bx, s.bz)) || 0) < 2) segs.splice(n, 1); }
  }
  // the streets: roads for vehicles and bots, the carriageway paved, a raised pavement each side (alleys have none)
  const hasSeg = new Set(segs.filter(s => !s.alley).map(s => s.along + ':' + s.li + ':' + (s.along === 'x' ? s.i : s.j)));
  for (const s of segs) {
    const w = s.alley ? 3 : s.hw;
    roads.push({ ax: s.ax, az: s.az, bx: s.bx, bz: s.bz, w, city: true, bridge: !!s.bridge });
    if (s.along === 'x') pave(s.ax - w, s.bx + w, s.az - w, s.az + w, 1); else pave(s.ax - w, s.ax + w, s.az - w, s.bz + w, 1);
  }
  // pavements: a ring round each block, inside the street edges (where a street is missing, up to the line)
  const blocks = CITY.blocks;
  for (let j = 0; j < NJ; j++) for (let i = 0; i < NI; i++) {
    const k = bk(i, j); if (k === 'out') continue;
    const sS = hasSeg.has('x:' + j + ':' + i), sN = hasSeg.has('x:' + (j + 1) + ':' + i), sW = hasSeg.has('z:' + i + ':' + j), sE = hasSeg.has('z:' + (i + 1) + ':' + j);
    const e = { x0: xs[i] + (sW ? hwX(i) : 3), x1: xs[i + 1] - (sE ? hwX(i + 1) : 3), z0: zs[j] + (sS ? hwZ(j) : 3), z1: zs[j + 1] - (sN ? hwZ(j + 1) : 3) };
    const lot = { x0: e.x0 + (sW ? swX(i) : 0), x1: e.x1 - (sE ? swX(i + 1) : 0), z0: e.z0 + (sS ? swZ(j) : 0), z1: e.z1 - (sN ? swZ(j + 1) : 0) };
    blocks.push({ i, j, kind: k, e, lot, sS, sN, sW, sE, d: Math.hypot((e.x0 + e.x1) / 2, (e.z0 + e.z1) / 2) });
  }
  const curb = (x0, x1, z0, z1) => { if (x1 - x0 < 0.5 || z1 - z0 < 0.5) return; CITY.walks.push(B(x0, x1, TOWN_H - 0.3, TOWN_H + 0.15, z0, z1, 'concrete', CURB, { walk: true, curb: true })); pave(x0, x1, z0, z1, 2); };
  for (const b of blocks) {
    if (b.kind === 'river') continue;
    const { e, lot } = b;
    if (b.sS) curb(e.x0, e.x1, e.z0, lot.z0); if (b.sN) curb(e.x0, e.x1, lot.z1, e.z1);
    if (b.sW) curb(e.x0, lot.x0, b.sS ? lot.z0 : e.z0, b.sN ? lot.z1 : e.z1); if (b.sE) curb(lot.x1, e.x1, b.sS ? lot.z0 : e.z0, b.sN ? lot.z1 : e.z1);
  }
  // the river through the city: quay walls on both banks, a stone promenade between them and the street
  for (const b of blocks) if (b.kind === 'river') for (let x = b.e.x0; x < b.e.x1 - 0.5; x += 6) {
    // the promenade either side of the water, in strips that follow the river
    const x1 = Math.min(b.e.x1, x + 6), [lo, hi] = riverBand(x, x1);
    if (lo - RIV - 1 > b.e.z0) { pave(x, x1, b.e.z0, lo - RIV - 1, 4); CITY.areas.push({ x0: x, x1, z0: b.e.z0, z1: lo - RIV - 1, code: 4 }); }
    if (hi + RIV + 1 < b.e.z1) { pave(x, x1, hi + RIV + 1, b.e.z1, 4); CITY.areas.push({ x0: x, x1, z0: hi + RIV + 1, z1: b.e.z1, code: 4 }); }
  }
  const bridgeX = segs.filter(s => s.bridge).map(s => [s.ax - s.hw - s.sw - 1, s.ax + s.hw + s.sw + 1]);
  for (let x = -2100; x < 2100; x += 6) {
    const xm = x + 3; if (townEdge(xm, riverZ(xm)) < 30 || bridgeX.some(([a, c]) => xm > a - 3 && xm < c + 3)) continue;
    const z0 = riverZ(x), z1 = riverZ(x + 6), lo = Math.min(z0, z1), hi = Math.max(z0, z1);
    // each bank: the quay filled out to the water at street level, and a parapet along its edge
    for (const s of [-1, 1]) {
      const za = s < 0 ? lo - RIV - 1 : lo + 17, zb = s < 0 ? hi - 17 : hi + RIV + 1;
      CITY.quays.push(B(x, x + 6, -3.5, TOWN_H, za, zb, 'concrete', QUAY, { quay: true }));
      const pz0 = s < 0 ? lo - 17.6 : lo + 17, pz1 = s < 0 ? hi - 17 : hi + 17.6;
      CITY.quays.push(B(x, x + 6, TOWN_H, TOWN_H + 1.0, pz0, pz1, 'concrete', QUAY, { noClimb: true, quay: true }));
      pave(x, x + 6, za, zb, 4);
    }
  }
  // the bridges: a deck across from quay to quay, at street level, with a parapet each side
  for (const s of segs.filter(s => s.bridge)) {
    if (CITY.bridges.some(o => Math.abs(o.x - s.ax) < 1)) continue;
    const x = s.ax, zr = riverZ(x), half = RIV + 6, w = s.hw + s.sw;
    const deck = B(x - w, x + w, TOWN_H - 0.4, TOWN_H + 0.02, zr - half, zr + half, 'concrete', 0x7e7a72, { deck: true, bridgeDeck: true }); CITY.misc.push(deck);
    for (const sg of [-1, 1]) CITY.misc.push(B(x + sg * w - (sg > 0 ? 0.5 : 0), x + sg * w + (sg < 0 ? 0.5 : 0), TOWN_H, TOWN_H + 1.1, zr - half, zr + half, 'concrete', QUAY, { noClimb: true }));
    for (const dz of [-RIV * 0.45, RIV * 0.45]) CITY.misc.push(B(x - w + 0.5, x + w - 0.5, -4, TOWN_H - 0.4, zr + dz - 1.2, zr + dz + 1.2, 'concrete', QUAY, { noClimb: true }));
    pave(x - w, x + w, zr - half, zr + half, 1);
    CITY.bridges.push({ x, z: zr, half, w, deck });
    h.bridge?.(x, zr, half, w);
  }
  // ---- what goes in each block
  const sq = h.points[2], yard = h.points[3];
  const sqBlock = blocks.filter(b => b.kind === 'city').sort((a, c) => Math.hypot((a.e.x0 + a.e.x1) / 2 - sq.x, (a.e.z0 + a.e.z1) / 2 - sq.z) - Math.hypot((c.e.x0 + c.e.x1) / 2 - sq.x, (c.e.z0 + c.e.z1) / 2 - sq.z))[0];
  const churches = [[620, 380], [-980, -760], [-300, 1300]].map(([x, z]) => blocks.filter(b => b.kind === 'city' && b !== sqBlock).sort((a, c) => Math.hypot((a.e.x0 + a.e.x1) / 2 - x, (a.e.z0 + a.e.z1) / 2 - z) - Math.hypot((c.e.x0 + c.e.x1) / 2 - x, (c.e.z0 + c.e.z1) / 2 - z))[0]);
  for (const b of blocks) {
    if (b.kind !== 'city') continue;
    const cx = (b.lot.x0 + b.lot.x1) / 2, cz = (b.lot.z0 + b.lot.z1) / 2, q = r();
    b.use = b === sqBlock ? 'square' : churches.includes(b) ? 'church' : Math.hypot(cx - yard.x, cz - yard.z) < 330 ? 'industry'
      : q < (b.d > 700 ? 0.1 : 0.06) ? 'park' : q < (b.d > 700 ? 0.14 : 0.1) ? 'parking' : b.d > 1100 && r() < 0.3 ? 'houses' : 'perimeter';
  }
  for (const b of blocks) if (b.kind === 'city') fillBlock(b, r, h);
  // along the river: a row of buildings facing the street on each side of the promenade, where there's room
  for (const b of blocks) {
    if (b.kind !== 'river') continue;
    const [lo, hi] = riverBand(b.e.x0, b.e.x1), L = b.lot;
    const parts = [{ ...L, z1: Math.min(L.z1, lo - RIV - 14), door: 'S', st: b.sS }, { ...L, z0: Math.max(L.z0, hi + RIV + 14), door: 'N', st: b.sN }];
    for (const p of parts) {
      const D = p.z1 - p.z0; if (D < 12 || !p.st || p.x1 - p.x0 < 12) continue;
      const dp = Math.min(D, 12 + r() * 4), z0 = p.door === 'S' ? p.z0 : p.z1 - dp;
      let a = p.x0; while (p.x1 - a > 8) { let Lw = 18 + r() * 14; if (p.x1 - a - Lw < 9) Lw = p.x1 - a;
        const open = r() < 0.4, rec = makeBuilding({ x0: a, x1: a + Lw, z0, z1: z0 + dp, floors: floorsAt(b.d, r), open, col: pick(r, WALLC), door: p.door });
        if (open && Lw >= 9) h.HOUSES.push({ x: a + Lw / 2, z: z0 + dp / 2, W: Lw, D: dp, fl: rec.fl }); a += Lw; }
    }
  }
  // street lamps along the pavements, and trees along the avenues
  for (const s of segs) {
    if (s.alley || s.bridge) continue;
    const L = s.along === 'x' ? s.bx - s.ax : s.bz - s.az;
    for (let d = 14; d < L - 14; d += 32) for (const sg of [-1, 1]) {
      const off = s.hw + 0.6, x = s.along === 'x' ? s.ax + d : s.ax + sg * off, z = s.along === 'x' ? s.az + sg * off : s.az + d;
      if (!isPaved(x, z, 2)) continue;
      CITY.lamps.push({ x, z, a: s.along === 'x' ? (sg > 0 ? 1 : 3) : (sg > 0 ? 0 : 2) });
      addCyl({ x, z, r: 0.1, y0: TOWN_H, y1: TOWN_H + 6, mat: 'steel' });
    }
    if (s.av) for (let d = 30; d < L - 20; d += 14) for (const sg of [-1, 1]) {
      const off = s.hw + s.sw * 0.6, x = s.along === 'x' ? s.ax + d : s.ax + sg * off, z = s.along === 'x' ? s.az + sg * off : s.az + d;
      if (isPaved(x, z, 2) && r() < 0.8) h.tree(x, z, 0.7 + r() * 0.25, 'broad');
    }
    // parked cars along the kerb of ordinary streets
    if (!s.av) for (let d = 18; d < L - 18; d += 12) for (const sg of [-1, 1]) {
      if (r() > 0.18) continue;
      const off = s.hw - 1.3, x = s.along === 'x' ? s.ax + d : s.ax + sg * off, z = s.along === 'x' ? s.az + sg * off : s.az + d;
      h.car(x, z, s.along === 'x', (d * 7 + sg) | 0);
    }
  }
  // road markings: a dashed centre line on avenues, zebra crossings at avenue junctions
  for (const s of segs) if (s.av && !s.alley) CITY.marks.push({ s });
  // the ways out of town: each avenue carries on past the last block, and the countryside roads join there
  const lines = new Map();
  for (const s of segs) if (s.av && !s.alley) { const k = s.along + s.li; const L = lines.get(k) || []; L.push(s); lines.set(k, L); }
  for (const L of lines.values()) {
    const ax = L[0].along === 'x', lo = L.reduce((a, s) => Math.min(a, ax ? s.ax : s.az), 1e9), hi = L.reduce((a, s) => Math.max(a, ax ? s.bx : s.bz), -1e9), c = ax ? L[0].az : L[0].ax;
    for (const [e, sg] of [[lo, -1], [hi, 1]]) {
      const x = ax ? e : c, z = ax ? c : e, gx = ax ? e + sg * 160 : c, gz = ax ? c : e + sg * 160;
      if (townEdge(gx, gz) > -20 || CITY.gates.some(g => Math.hypot(g.x - gx, g.z - gz) < 300)) continue;
      roads.push({ ax: x, az: z, bx: gx, bz: gz, w: 3.5 }); CITY.gates.push({ x: gx, z: gz });
    }
  }
  // districts, for names on the map and for objectives
  CITY.districts.push({ x: sq.x, z: sq.z, n: 'Calder Old Town' }, { x: -900, z: 1150, n: 'Calder Riverside' }, { x: 900, z: -400, n: 'Calder East' }, { x: -1000, z: -700, n: 'Calder West' }, { x: 300, z: 1300, n: 'South Calder' }, { x: 100, z: -1150, n: 'North Calder' });
}
export function isPaved(x, z, code) { const m = PAVE.m, i = Math.floor(x - PAVE.x0), j = Math.floor(z - PAVE.z0); if (!m || i < 0 || j < 0 || i >= PAVE.w || j >= PAVE.h) return false; return code ? m[i + j * PAVE.w] === code : !!m[i + j * PAVE.w]; }

const pick = (r, a) => a[(r() * a.length) | 0];
function floorsAt(d, r) { return d < 420 ? 4 + ((r() * 5) | 0) : d < 850 ? 3 + ((r() * 3) | 0) : d < 1200 ? 2 + ((r() * 3) | 0) : 1 + ((r() * 3) | 0); }
const openOdds = d => d < 420 ? 0.36 : d < 850 ? 0.32 : 0.36;
function fillBlock(b, r, h) {
  const { lot } = b, W = lot.x1 - lot.x0, D = lot.z1 - lot.z0, cx = (lot.x0 + lot.x1) / 2, cz = (lot.z0 + lot.z1) / 2;
  if (W < 8 || D < 8) { pave(lot.x0, lot.x1, lot.z0, lot.z1, 2); CITY.areas.push({ ...lot, code: 2 }); return; }
  if (b.use === 'square') {
    pave(lot.x0, lot.x1, lot.z0, lot.z1, 4); CITY.areas.push({ ...lot, code: 4 });
    const B = (...a) => { const b = Bm(...a); CITY.misc.push(b); return b; };
    // a monument on a stepped plinth, a fountain, trees round the edge
    B(cx - 6, cx + 6, TOWN_H - 0.2, TOWN_H + 0.6, cz - 6, cz + 6, 'concrete', 0x9a958a); B(cx - 4, cx + 4, TOWN_H + 0.6, TOWN_H + 1.4, cz - 4, cz + 4, 'concrete', 0x9a958a);
    B(cx - 1.2, cx + 1.2, TOWN_H + 1.4, TOWN_H + 12, cz - 1.2, cz + 1.2, 'concrete', 0xb4ad9e, { noClimb: true });
    for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) h.tree(cx + dx * (W / 2 - 5), cz + dz * (D / 2 - 5), 0.85, 'broad');
    for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2; B(cx + Math.cos(a) * 16 - 1, cx + Math.cos(a) * 16 + 1, TOWN_H, TOWN_H + 0.45, cz + Math.sin(a) * 16 - 0.3, cz + Math.sin(a) * 16 + 0.3, 'wood', 0x6a4e34); }
    h.addClear({ x: cx, z: cz, r: Math.max(W, D) / 2 });
    return;
  }
  if (b.use === 'park') {
    // grass, two crossing paths, trees and bushes
    pave(cx - 1.5, cx + 1.5, lot.z0, lot.z1, 2); pave(lot.x0, lot.x1, cz - 1.5, cz + 1.5, 2);
    CITY.areas.push({ x0: cx - 1.5, x1: cx + 1.5, z0: lot.z0, z1: lot.z1, code: 2 }, { x0: lot.x0, x1: lot.x1, z0: cz - 1.5, z1: cz + 1.5, code: 2 });
    const n = Math.round(W * D / 260);
    for (let k = 0; k < n; k++) { const x = lot.x0 + 3 + r() * (W - 6), z = lot.z0 + 3 + r() * (D - 6); if (isPaved(x, z) || Math.abs(x - cx) < 4 || Math.abs(z - cz) < 4) continue; h.tree(x, z, 0.8 + r() * 0.5, r() < 0.3 ? 'pine' : 'broad'); }
    for (let k = 0; k < n * 2; k++) { const x = lot.x0 + 2 + r() * (W - 4), z = lot.z0 + 2 + r() * (D - 4); if (Math.abs(x - cx) < 3 || Math.abs(z - cz) < 3) continue; h.bush(x, z, 0.7 + r() * 0.6); }
    return;
  }
  if (b.use === 'parking') {
    pave(lot.x0, lot.x1, lot.z0, lot.z1, 5); CITY.areas.push({ ...lot, code: 5 });
    for (let z = lot.z0 + 6; z < lot.z1 - 4; z += 14) for (let x = lot.x0 + 3; x < lot.x1 - 3; x += 3) if (r() < 0.45) h.car(x, z, false, (x * 3 + z) | 0);
    h.addClear({ x: cx, z: cz, r: Math.max(W, D) / 2 });
    return;
  }
  if (b.use === 'industry') {
    pave(lot.x0, lot.x1, lot.z0, lot.z1, 5); CITY.areas.push({ ...lot, code: 5 });
    // warehouses and containers, and the railway sidings across the yard
    if (W > 44 && D > 30) { const ww = Math.min(44, W - 12), dd = Math.min(24, D - 20); h.warehouse(lot.x0 + 4 + ww / 2, lot.z0 + 4 + dd / 2, ww, dd, (cx * 7) | 0); pave(lot.x0 + 4, lot.x0 + 4 + ww, lot.z0 + 4, lot.z0 + 4 + dd, 3); }
    for (let k = 0; k < 8; k++) { const x = lot.x0 + 4 + r() * (W - 8), z = lot.z1 - 4 - r() * Math.min(12, D * 0.3); if (!isPaved(x, z, 3)) h.container(x, z, r() < 0.5); }
    for (const tz of [lot.z1 - 22, lot.z1 - 17]) if (tz > lot.z0 + 30) CITY.rails.push({ x0: lot.x0, x1: lot.x1, z: tz });
    return;
  }
  if (b.use === 'church') {
    pave(lot.x0, lot.x1, lot.z0, lot.z1, 2); CITY.areas.push({ ...lot, code: 2 });
    const nW = Math.min(16, W - 10), nD = Math.min(34, D - 12), x0 = cx - nW / 2, z0 = cz - nD / 2 + 4;
    makeBuilding({ x0, x1: x0 + nW, z0, z1: z0 + nD, floors: 1, fh: 9, open: false, col: 0xcbbf9e, roof: 0x5a4a40, door: 'S', kind: 'church' });
    const t0 = cx - 4, tz = z0 - 8;
    const tower = makeBuilding({ x0: t0, x1: t0 + 8, z0: tz, z1: tz + 8, floors: 6, fh: 3.6, open: true, col: 0xc0b392, roof: 0x4a4440, door: 'W', kind: 'tower' });
    h.spot('comms', cx, tz + 4, 'Church tower'); h.HOUSES.push({ x: cx, z: cz, W: nW, D: nD, fl: tower.fl });
    for (let k = 0; k < 6; k++) h.tree(lot.x0 + 3 + r() * (W - 6), lot.z1 - 3 - r() * 4, 0.9, 'broad');
    return;
  }
  if (b.use === 'houses') {
    // the edge of town: detached houses on garden plots
    for (let z = lot.z0 + 12; z < lot.z1 - 8; z += 24) for (let x = lot.x0 + 10; x < lot.x1 - 8; x += 22) {
      if (r() < 0.15) continue;
      const hw = 8 + r() * 4, hd = 7 + r() * 3, hx = x + (r() - 0.5) * 3, hz = z + (r() - 0.5) * 3;
      if (h.house(hx, hz, hw, hd, 3000 + ((hx * 13 + hz) | 0) % 9000, true)) { pave(hx - hw / 2, hx + hw / 2, hz - hd / 2, hz + hd / 2, 3); pave(hx - 1.2, hx + 1.2, hz - hd / 2 - 6, hz - hd / 2, 2); CITY.areas.push({ x0: hx - 1.2, x1: hx + 1.2, z0: hz - hd / 2 - 6, z1: hz - hd / 2, code: 2 }); }
      if (r() < 0.4) h.tree(x + 8, z + 8, 0.8 + r() * 0.4, r() < 0.4 ? 'pine' : 'broad');
    }
    return;
  }
  // perimeter block: buildings along every street side round a courtyard
  const d = b.d, dp = d < 420 ? 14 + r() * 4 : 12 + r() * 3, fr = () => d < 420 ? 22 + r() * 18 : 18 + r() * 16;
  const colOf = () => pick(r, WALLC), bld = (x0, x1, z0, z1, door) => {
    if (x1 - x0 < 6 || z1 - z0 < 6) return;
    const open = r() < openOdds(d), f = floorsAt(d, r);
    const rec = makeBuilding({ x0, x1, z0, z1, floors: f, open, col: colOf(), door });
    if (open && x1 - x0 >= 9 && z1 - z0 >= 9) h.HOUSES.push({ x: (x0 + x1) / 2, z: (z0 + z1) / 2, W: x1 - x0, D: z1 - z0, fl: rec.fl });
  };
  const run = (a0, a1, make) => { let a = a0; while (a1 - a > 6) { let L = fr(); if (a1 - a - L < 9) L = a1 - a; if (r() < 0.08 && a > a0 + 1 && a1 - a - L > 1) { a += Math.min(L, 8); continue; } make(a, a + L); a += L; } };
  if (W < 2 * dp + 10 || D < 2 * dp + 10) {
    // too small for a courtyard: a row of buildings across the block
    if (W >= D) run(lot.x0, lot.x1, (a, c) => bld(a, c, lot.z0, lot.z1, b.sS ? 'S' : 'N'));
    else run(lot.z0, lot.z1, (a, c) => bld(lot.x0, lot.x1, a, c, b.sW ? 'W' : 'E'));
    return;
  }
  run(lot.x0, lot.x1, (a, c) => bld(a, c, lot.z0, lot.z0 + dp, 'S'));
  run(lot.x0, lot.x1, (a, c) => bld(a, c, lot.z1 - dp, lot.z1, 'N'));
  run(lot.z0 + dp, lot.z1 - dp, (a, c) => bld(lot.x0, lot.x0 + dp, a, c, 'W'));
  run(lot.z0 + dp, lot.z1 - dp, (a, c) => bld(lot.x1 - dp, lot.x1, a, c, 'E'));
  // the courtyard: paved or a garden with a tree or two
  const yx0 = lot.x0 + dp, yx1 = lot.x1 - dp, yz0 = lot.z0 + dp, yz1 = lot.z1 - dp;
  if (r() < 0.55) { pave(yx0, yx1, yz0, yz1, 2, true); CITY.areas.push({ x0: yx0, x1: yx1, z0: yz0, z1: yz1, code: 2, low: true }); }
  else for (let k = 0; k < Math.min(4, (yx1 - yx0) * (yz1 - yz0) / 300); k++) h.tree(yx0 + 3 + r() * (yx1 - yx0 - 6), yz0 + 3 + r() * (yz1 - yz0 - 6), 0.7 + r() * 0.4, 'broad');
  CITY.yards.push({ x0: yx0, x1: yx1, z0: yz0, z1: yz1 });
}
