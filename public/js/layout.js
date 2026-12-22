// Map layout: settlements at each objective, scattered farms, roads, forests, hedgerows, the firing range. Pure JS.
import { heightAt, normalAt, fbm, rng, riverDist, riverZ, inCrater, onLane, RANGE, CRATER, PLAYX, PLAYZ, WATER, SITES, roads, roadDist, MAPID, inSea, VALLEYS } from './terrain.js';
import { addBox, addCyl } from './collide.js';

export const SPAWN = { x: RANGE.x0 + 12, z: RANGE.z, yaw: -Math.PI / 2 };
export const trees = [], bushes = [], rocks = [], props = [], targets = [], signs = [];
export const FRONT = {
  zone: { x0: -PLAYX, x1: PLAYX, z0: -PLAYZ, z1: PLAYZ },
  start: SITES.start, points: SITES.points, dspawn: SITES.dspawn,
};
export const TDM = { zone: SITES.tdm.zone, spawn: { A: SITES.tdm.A, B: SITES.tdm.B }, goals: [], arenas: [], name: '' };
// places kept free of trees and rocks, kept in a coarse grid so lookups stay fast
const CG = 40, cgrid = new Map(), ck = (i, j) => i * 100000 + j;
function addClear(...cs) {
  for (const c of cs) for (let i = Math.floor((c.x - c.r - 10) / CG); i <= Math.floor((c.x + c.r + 10) / CG); i++) for (let j = Math.floor((c.z - c.r - 10) / CG); j <= Math.floor((c.z + c.r + 10) / CG); j++) {
    let a = cgrid.get(ck(i, j)); if (!a) cgrid.set(ck(i, j), a = []); a.push(c);
  }
}
function isClear(x, z, pad = 0) {
  const a = cgrid.get(ck(Math.floor(x / CG), Math.floor(z / CG))); if (!a) return false;
  for (const c of a) if (Math.hypot(x - c.x, z - c.z) < c.r + pad) return true; return false;
}

const WOOD = 0x8a6a48, DWOOD = 0x5e4630, CONC = 0x9a968c, SAND = 0xa89366, STEEL = 0x4c5258, OLIVE = 0x5b6440, RUST = 0x8a5634;
const WALLS = [0xb3a58a, 0xa89a80, 0xb8ad94, 0x9f9a88, 0xc2b8a0, 0x8f8a7e];
const ROOFS = [0x7a4a3a, 0x5e5a52, 0x6e3e30, 0x4e5048];

function box(x0, x1, y0, y1, z0, z1, mat, color, opts = {}) {
  const b = addBox({ x0: Math.min(x0, x1), x1: Math.max(x0, x1), y0, y1, z0: Math.min(z0, z1), z1: Math.max(z0, z1), mat, ...opts });
  props.push({ b, color, mat }); return b;
}
// decoration only: drawn, but not solid (trim, frames, shutters)
function vbox(x0, x1, y0, y1, z0, z1, color, mat = 'wood') { props.push({ b: { x0: Math.min(x0, x1), x1: Math.max(x0, x1), y0, y1, z0: Math.min(z0, z1), z1: Math.max(z0, z1) }, color, mat }); }
const TRIM = 0xe2dccb, FRAME = 0x4a3a2a, SHUT = [0x3f5a4a, 0x6a3a2e, 0x3e4e68, 0x5a5a4a];
function gbox(x, z, w, d, h, mat, color, opts) {
  const g = opts?.y ?? heightAt(x, z);
  return box(x - w / 2, x + w / 2, g - (opts?.sink ?? 0.3), g + h, z - d / 2, z + d / 2, mat, color, opts);
}

export function buildLayout(progress) {
  const r = rng(7331);
  addClear({ x: SPAWN.x, z: SPAWN.z, r: 30 }, { x: SITES.start.x, z: SITES.start.z, r: 30 });
  for (const d of SITES.dspawn) addClear({ x: d.x, z: d.z, r: 16 });
  addClear({ x: TDM.spawn.A.x, z: TDM.spawn.A.z, r: 20 }, { x: TDM.spawn.B.x, z: TDM.spawn.B.z, r: 20 });
  // roads joining the start and the objectives
  const chain = [SITES.start, ...SITES.points];
  for (let i = 0; i < chain.length - 1; i++) roads.push({ ax: chain[i].x, az: chain[i].z, bx: chain[i + 1].x, bz: chain[i + 1].z, w: 2.5 });
  buildRange(); buildCourse();
  SITES.points.forEach((s, i) => site(s, i, r));
  progress?.(0.2);
  buildTowns(r);
  buildFarms(r);
  buildBridges();
  for (const s of SITES.points) addClear({ x: s.x, z: s.z, r: 14 });
  progress?.(0.35);
  growForests(r);
  progress?.(0.7);
  hedgerows(r);
  scatterRocks(r);
  progress?.(0.85);
  TDM.goals.push(...SITES.points[2].goals || [], ...siteGoals(SITES.points[2], 200));
  buildArenas();
}
// Team Deathmatch moves around the map: the original area, plus one around each settlement.
// Frontline always uses the whole map.
function buildArenas() {
  const dry = (x, z) => heightAt(x, z) > WATER + 0.5;
  const edgeSpawn = (x, z0) => { for (const dz of [0, 30, -30, 60, -60, 90, -90, 120, -120]) if (dry(x, z0 + dz)) return { x, z: z0 + dz }; return { x, z: z0 }; };
  TDM.arenas.push({ name: 'Original area', zone: { ...TDM.zone }, spawn: { A: { ...TDM.spawn.A }, B: { ...TDM.spawn.B } }, goals: [...TDM.goals] });
  for (const s of [...SITES.points, ...TOWNS]) {
    const zone = { x0: Math.max(-PLAYX + 30, s.x - 270), x1: Math.min(PLAYX - 30, s.x + 270), z0: Math.max(-PLAYZ + 30, s.z - 230), z1: Math.min(PLAYZ - 30, s.z + 230) };
    TDM.arenas.push({ name: s.n || 'Settlement', zone, spawn: { A: edgeSpawn(zone.x0 + 30, s.z), B: edgeSpawn(zone.x1 - 30, s.z) }, goals: [...(s.goals || []), ...siteGoals(s, 200)] });
  }
}
// switch Team Deathmatch to arena i (the AI and the zone limits read TDM directly)
export function pickArena(i) {
  const a = TDM.arenas[((i % TDM.arenas.length) + TDM.arenas.length) % TDM.arenas.length];
  TDM.zone = a.zone; TDM.spawn = a.spawn; TDM.goals = a.goals; TDM.name = a.name;
  return TDM.arenas.indexOf(a);
}
const goalsOf = new Map();
function siteGoals(s, rad) { return [{ x: s.x, z: s.z }, { x: s.x + rad * 0.5, z: s.z }, { x: s.x - rad * 0.5, z: s.z + 40 }, { x: s.x, z: s.z - rad * 0.5 }]; }

// ---------- towns and roads across the big map, away from the Frontline objectives
export const TOWNS = [];
const TOWN_NAMES = { valley: ['Oakridge', 'Hollin', 'Brackwater', 'Sedge Cross', 'Westmere', 'Larkfield', 'Stonebury', 'Elm Hollow', 'Ashby', 'Fennick', 'Redmill', 'Coldharbour'],
  pass: ['Tannenhof', 'Grauwald', 'Steinbach', 'Kaltbrunn', 'Eisental', 'Lärchenau', 'Felsheim', 'Bergstadt', 'Moorhaus', 'Hohenfurt', 'Wolfsgrund', 'Schneeberg'],
  coast: ['Saltby', 'Gullhaven', 'Marram', 'Reedham', 'Tidewell', 'Ebbston', 'Shingle End', 'Dykeside', 'Wrackford', 'Sandling', 'Brinehurst', 'Ferrymead'] };
function flatEnough(x, z, rad) { const h0 = heightAt(x, z); for (let a = 0; a < 6.28; a += 0.8) { const h = heightAt(x + Math.cos(a) * rad, z + Math.sin(a) * rad); if (Math.abs(h - h0) > rad * 0.12) return false; } return normalAt(x, z).y > 0.93; }
function inValley(x, z) { if (MAPID !== 'pass') return true; return Math.min(...Object.values(VALLEYS).map(f => Math.abs(z - f(x)))) < 230; }
function buildTowns(r) {
  const names = TOWN_NAMES[MAPID] || TOWN_NAMES.valley;
  for (let k = 0; k < 6000 && TOWNS.length < 11; k++) {
    const x = (r() * 2 - 1) * (PLAYX - 350), z = (r() * 2 - 1) * (PLAYZ - 350);
    if (SITES.points.some(s => Math.hypot(s.x - x, s.z - z) < 650) || TOWNS.some(t => Math.hypot(t.x - x, t.z - z) < 1000)) continue;
    if (Math.hypot(x - SITES.start.x, z - SITES.start.z) < 500 || onLane(x, z, 300) || inCrater(x, z) || riverDist(x, z) < 90) continue;
    if (inSea(x, z) || heightAt(x, z) < WATER + 2 || !inValley(x, z) || !flatEnough(x, z, 60)) continue;
    const t = { x, z, n: names[TOWNS.length % names.length], r: 110, kind: 'town' };
    TOWNS.push(t); town(t, r);
  }
  // a road network: every town joins its two nearest neighbours (towns, objectives or HQ), winding a little
  const nodes = [SITES.start, ...SITES.points, ...TOWNS], done = new Set();
  for (const t of TOWNS) {
    const near = nodes.filter(o => o !== t).sort((a, b) => Math.hypot(a.x - t.x, a.z - t.z) - Math.hypot(b.x - t.x, b.z - t.z)).slice(0, 2);
    for (const o of near) {
      const key = [nodes.indexOf(t), nodes.indexOf(o)].sort().join('-'); if (done.has(key)) continue; done.add(key);
      windingRoad(t, o, r, 2.2);
    }
  }
  // and a ring road joining the farthest towns, so there's always another way round
  const ring = [...TOWNS].sort((a, b) => Math.atan2(a.z, a.x) - Math.atan2(b.z, b.x));
  for (let i = 0; i < ring.length; i++) { const a = ring[i], b = ring[(i + 1) % ring.length]; const key = [nodes.indexOf(a), nodes.indexOf(b)].sort().join('-'); if (!done.has(key) && Math.hypot(a.x - b.x, a.z - b.z) < 2600) { done.add(key); windingRoad(a, b, r, 2); } }
}
// a road in a few bends from a to b; it bends towards flatter ground and (on the pass) keeps to the valleys
function windingRoad(a, b, r, w) {
  const L = Math.hypot(b.x - a.x, b.z - a.z), n = Math.max(2, Math.round(L / 260));
  const nx = -(b.z - a.z) / L, nz = (b.x - a.x) / L;
  let px = a.x, pz = a.z;
  for (let i = 1; i <= n; i++) {
    const t = i / n; let x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
    if (i < n) {
      let best = null, bs = 1e9;
      for (let k = 0; k < 7; k++) {
        const o = (r() - 0.5) * Math.min(220, L * 0.2), cx = x + nx * o, cz = z + nz * o;
        const s = (1 - normalAt(cx, cz).y) * 40 + Math.abs(heightAt(cx, cz) - heightAt(px, pz)) * 0.4 + (inValley(cx, cz) ? 0 : 30) + (heightAt(cx, cz) < WATER + 0.5 ? 50 : 0);
        if (s < bs) { bs = s; best = [cx, cz]; }
      }
      [x, z] = best;
    }
    roads.push({ ax: px, az: pz, bx: x, bz: z, w });
    px = x; pz = z;
  }
}
// a town: two crossing streets, houses along them, a yard or two
function town(t, r) {
  const ang = r() * Math.PI, cx = Math.cos(ang), sz = Math.sin(ang), L = 150;
  roads.push({ ax: t.x - cx * L, az: t.z - sz * L, bx: t.x + cx * L, bz: t.z + sz * L, w: 3.5 }, { ax: t.x + sz * L * 0.8, az: t.z - cx * L * 0.8, bx: t.x - sz * L * 0.8, bz: t.z + cx * L * 0.8, w: 3 });
  addClear({ x: t.x, z: t.z, r: 20 });
  let n = 0;
  for (let k = 0; k < 60 && n < 14; k++) {
    // along one of the streets, set back from it
    const main = r() < 0.6, along = (r() - 0.5) * (main ? 260 : 200), side = (r() < 0.5 ? -1 : 1) * (13 + r() * 10);
    const x = main ? t.x + cx * along - sz * side : t.x + sz * along + cx * side, z = main ? t.z + sz * along + cx * side : t.z - cx * along + sz * side;
    if (isClear(x, z, 6) || heightAt(x, z) < WATER + 1) continue;
    if (house(x, z, 8 + r() * 5, 7 + r() * 3, 900 + TOWNS.length * 50 + k, r() < 0.75)) n++;
  }
  if (r() < 0.7) warehouse(t.x + cx * 70 + sz * 40, t.z + sz * 70 - cx * 40, 16, 10, 77 + TOWNS.length);
  for (let k = 0; k < 3; k++) car(t.x + cx * (k * 20 - 20) + sz * 7, t.z + sz * (k * 20 - 20) - cx * 7, Math.abs(cx) > Math.abs(sz), 300 + k);
  t.goals = siteGoals(t, 160);
}

// ---------- buildings
// house(cx, cz, W, D, seed, roof): walls with door and window gaps; roofed houses become proper rooms
function house(cx, cz, W, D, seed, roof = false) {
  const hs = [heightAt(cx - W / 2, cz - D / 2), heightAt(cx + W / 2, cz - D / 2), heightAt(cx - W / 2, cz + D / 2), heightAt(cx + W / 2, cz + D / 2)];
  const g = Math.max(...hs), lo = Math.min(...hs), T = 0.35, H = roof ? 3.0 : 2.6 + (seed % 2) * 0.5;
  if (g - lo > 3) return false;
  const fl = g + 0.2;
  addClear({ x: cx, z: cz, r: Math.hypot(W, D) / 2 + 3 });
  box(cx - W / 2, cx + W / 2, lo - 1.2, fl, cz - D / 2, cz + D / 2, 'concrete', CONC);
  const wc = WALLS[seed % WALLS.length];
  const seg = (x0, x1, z0, z1, y0, y1) => { if (x1 - x0 > 0.05 && z1 - z0 > 0.05) box(x0, x1, y0, y1, z0, z1, 'concrete', wc); };
  const rr = rng(seed * 991 + 7);
  const gapsFor = (len, door) => { const n = len > 9 ? 2 : 1, out = []; for (let i = 0; i < n; i++) { const c = -len / 2 + (i + 0.5) * len / n + (rr() - 0.5) * 1.2; const d = door && i === 0; out.push([c - (d ? 0.8 : 0.75), c + (d ? 0.8 : 0.75), d ? 0 : 1.0, d ? 2.2 : 2.05]); } return out; };
  const ruin = () => !roof && rr() < 0.35;
  const wallX = (z, gaps, len) => { let x = cx - len / 2;
    for (const [a, b, sill, top] of gaps) { seg(x, cx + a, z - T / 2, z + T / 2, fl, fl + H); if (sill > 0) seg(cx + a, cx + b, z - T / 2, z + T / 2, fl, fl + sill); if (top < H) seg(cx + a, cx + b, z - T / 2, z + T / 2, fl + top, fl + H); trimX(z, cx + a, cx + b, sill, top); x = cx + b; }
    seg(x, cx + len / 2, z - T / 2, z + T / 2, fl, fl + H * (ruin() ? 0.55 : 1)); };
  const wallZ = (x, gaps, len) => { let z = cz - len / 2;
    for (const [a, b, sill, top] of gaps) { seg(x - T / 2, x + T / 2, z, cz + a, fl, fl + H); if (sill > 0) seg(x - T / 2, x + T / 2, cz + a, cz + b, fl, fl + sill); if (top < H) seg(x - T / 2, x + T / 2, cz + a, cz + b, fl + top, fl + H); trimZ(x, cz + a, cz + b, sill, top); z = cz + b; }
    seg(x - T / 2, x + T / 2, z, cz + len / 2, fl, fl + H); };
  // frames, sills and shutters around openings, on both faces of the wall
  const sh = SHUT[seed % SHUT.length], fr = roof ? FRAME : 0x5a5048;
  const trimX = (z, a, b, sill, top) => { for (const sgn of [-1, 1]) { const zf = z + sgn * (T / 2 + 0.03);
    vbox(a - 0.08, b + 0.08, fl + top, fl + top + 0.12, zf - 0.03, zf + 0.03, fr); vbox(a - 0.08, a, fl + sill, fl + top, zf - 0.03, zf + 0.03, fr); vbox(b, b + 0.08, fl + sill, fl + top, zf - 0.03, zf + 0.03, fr);
    if (sill > 0) { vbox(a - 0.12, b + 0.12, fl + sill - 0.06, fl + sill, zf - 0.07, zf + 0.07, TRIM, 'concrete'); if (roof && sgn > 0 === (z > cz)) { vbox(a - 0.55, a - 0.1, fl + sill, fl + top, zf, zf + 0.03, sh); vbox(b + 0.1, b + 0.55, fl + sill, fl + top, zf, zf + 0.03, sh); } } } };
  const trimZ = (x, a, b, sill, top) => { for (const sgn of [-1, 1]) { const xf = x + sgn * (T / 2 + 0.03);
    vbox(xf - 0.03, xf + 0.03, fl + top, fl + top + 0.12, a - 0.08, b + 0.08, fr); vbox(xf - 0.03, xf + 0.03, fl + sill, fl + top, a - 0.08, a, fr); vbox(xf - 0.03, xf + 0.03, fl + sill, fl + top, b, b + 0.08, fr);
    if (sill > 0) { vbox(xf - 0.07, xf + 0.07, fl + sill - 0.06, fl + sill, a - 0.12, b + 0.12, TRIM, 'concrete'); if (roof && sgn > 0 === (x > cx)) { vbox(xf, xf + 0.03, fl + sill, fl + top, a - 0.55, a - 0.1, sh); vbox(xf, xf + 0.03, fl + sill, fl + top, b + 0.1, b + 0.55, sh); } } } };
  // plinth along the bottom of the walls
  vbox(cx - W / 2 - 0.05, cx + W / 2 + 0.05, lo - 0.3, fl + 0.35, cz - D / 2 - 0.05, cz + D / 2 + 0.05, 0x7a7468, 'concrete');
  const doorSide = seed % 4;
  wallX(cz - D / 2, gapsFor(W, doorSide === 0), W); wallX(cz + D / 2, gapsFor(W, doorSide === 1), W);
  wallZ(cx - W / 2, gapsFor(D - T, doorSide === 2), D - T); wallZ(cx + W / 2, gapsFor(D - T, doorSide === 3), D - T);
  if (W > 9) seg(cx + 1.2, cx + 1.2 + T, cz - D / 2, cz - 0.9, fl, fl + 2.2);
  if (roof) {
    // solid ceiling slab (hidden) under a pitched tiled roof with eaves and a chimney
    box(cx - W / 2, cx + W / 2, fl + H, fl + H + 0.2, cz - D / 2, cz + D / 2, 'concrete', wc, { noClimb: true }); props[props.length - 1].hide = true;
    const along = W >= D, rc = ROOFS[seed % ROOFS.length];
    props.push({ roof: { x0: cx - W / 2 - 0.45, x1: cx + W / 2 + 0.45, z0: cz - D / 2 - 0.45, z1: cz + D / 2 + 0.45, y: fl + H, h: (along ? D : W) * 0.32, along, wall: wc }, color: rc, mat: 'concrete' });
    vbox(cx - W / 2 - 0.1, cx + W / 2 + 0.1, fl + H - 0.05, fl + H + 0.18, cz - D / 2 - 0.1, cz + D / 2 + 0.1, TRIM, 'concrete');
    const chx = cx + (along ? W * 0.28 : 0), chz = cz + (along ? 0 : D * 0.28);
    vbox(chx - 0.35, chx + 0.35, fl + H, fl + H + (along ? D : W) * 0.32 + 0.9, chz - 0.35, chz + 0.35, 0x7a5a4a, 'concrete');
  } else {
    // ruins: rubble on the floor
    for (let k = 0; k < 4; k++) { const rx = cx + (rr() - 0.5) * (W - 2), rz = cz + (rr() - 0.5) * (D - 2), s = 0.3 + rr() * 0.5; vbox(rx - s, rx + s, fl, fl + s * 0.6, rz - s * 0.8, rz + s * 0.8, wc, 'concrete'); }
  }
  return true;
}
function warehouse(cx, cz, W, D, seed) {
  const g = Math.max(heightAt(cx - W / 2, cz - D / 2), heightAt(cx + W / 2, cz + D / 2), heightAt(cx - W / 2, cz + D / 2), heightAt(cx + W / 2, cz - D / 2));
  const fl = g + 0.2, H = 5.5, T = 0.3, c = [0x6e7270, 0x7a6e5e, 0x5e6a6e][seed % 3];
  addClear({ x: cx, z: cz, r: Math.hypot(W, D) / 2 + 4 });
  box(cx - W / 2, cx + W / 2, g - 1.5, fl, cz - D / 2, cz + D / 2, 'concrete', CONC);
  // long walls with big doors in the middle, end walls with a door
  for (const s of [-1, 1]) {
    const z = cz + s * D / 2;
    box(cx - W / 2, cx - 2.5, fl, fl + H, z - T / 2, z + T / 2, 'steel', c); box(cx + 2.5, cx + W / 2, fl, fl + H, z - T / 2, z + T / 2, 'steel', c);
    box(cx - 2.5, cx + 2.5, fl + 4, fl + H, z - T / 2, z + T / 2, 'steel', c);
    const x = cx + s * W / 2;
    box(x - T / 2, x + T / 2, fl, fl + H, cz - D / 2, cz - 0.8, 'steel', c); box(x - T / 2, x + T / 2, fl, fl + H, cz + 0.8, cz + D / 2, 'steel', c);
    box(x - T / 2, x + T / 2, fl + 2.3, fl + H, cz - 0.8, cz + 0.8, 'steel', c);
  }
  box(cx - W / 2 - 0.4, cx + W / 2 + 0.4, fl + H, fl + H + 0.3, cz - D / 2 - 0.4, cz + D / 2 + 0.4, 'steel', 0x4a4e50, { noClimb: true });
  for (let i = 0; i < 3; i++) gbox(cx - W / 4 + i * 3, cz + (i % 2 ? 2 : -2), 1.4, 1.4, 1.2, 'wood', OLIVE, { y: fl });
}
function container(x, z, along, color) { const w = along ? 6.1 : 2.45, d = along ? 2.45 : 6.1; return gbox(x, z, w, d, 2.6, 'steel', color, { noClimb: false }); }
function wall(x, z, len, h, alongX, color = 0xa49a86) {
  const g = heightAt(x, z);
  if (alongX) box(x - len / 2, x + len / 2, g - 0.4, g + h, z - 0.2, z + 0.2, 'concrete', color);
  else box(x - 0.2, x + 0.2, g - 0.4, g + h, z - len / 2, z + len / 2, 'concrete', color);
}
function nest(x, z, o) {
  const sides = [[0, -1.6, 3.4, 0.6], [-1.6, 0, 0.6, 3.4], [1.6, 0, 0.6, 3.4], [0, 1.6, 3.4, 0.6]].filter((_, j) => j !== o);
  for (const [dx, dz, w, d] of sides) box(x + dx - w / 2, x + dx + w / 2, heightAt(x + dx, z + dz) - 0.3, heightAt(x + dx, z + dz) + 1.0, z + dz - d / 2, z + dz + d / 2, 'sand', SAND);
}
function car(x, z, along, i) {
  const g = heightAt(x, z), w = along ? 4.2 : 1.8, d = along ? 1.8 : 4.2;
  box(x - w / 2, x + w / 2, g - 0.2, g + 1.0, z - d / 2, z + d / 2, 'steel', [0x6a4a3a, 0x4a5258, 0x6a6a5a, 0x7a2e26][i % 4]);
  box(x - (along ? 1.0 : 0.8), x + (along ? 1.0 : 0.8), g + 1.0, g + 1.6, z - (along ? 0.8 : 1.0), z + (along ? 0.8 : 1.0), 'steel', 0x3a3a36, { noClimb: true });
}
function fence(x0, z0, x1, z1) {
  const L = Math.hypot(x1 - x0, z1 - z0), n = Math.floor(L / 3);
  for (let i = 0; i < n; i++) { if (i % 6 === 3) continue; const t = (i + 0.5) / n, x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t; Math.abs(x1 - x0) > Math.abs(z1 - z0) ? gbox(x, z, 3.0, 0.1, 1.1, 'wood', DWOOD) : gbox(x, z, 0.1, 3.0, 1.1, 'wood', DWOOD); }
}
function hayRow(x, z, n) { for (let i = 0; i < n; i++) gbox(x, z + i * 1.3, 1.2, 1.2, 1.1, 'hay', 0xc8a85a); }

function site(s, idx, r) {
  const goals = s.goals = [{ x: s.x, z: s.z }];
  const at = (dx, dz) => ({ x: s.x + dx, z: s.z + dz });
  if (s.kind === 'hamlet') {
    house(s.x - 6, s.z - 4, 12, 9, 11, true); house(s.x + 18, s.z + 14, 9, 8, 12); house(s.x - 22, s.z + 22, 8, 7, 13, true);
    warehouse(s.x + 30, s.z - 26, 16, 10, 1);
    hayRow(s.x + 8, s.z - 20, 5); hayRow(s.x - 30, s.z - 10, 4);
    fence(s.x - 60, s.z + 50, s.x + 60, s.z + 50); fence(s.x - 60, s.z - 50, s.x - 60, s.z + 50);
    nest(s.x + 40, s.z + 30, 2); car(s.x - 10, s.z + 12, true, 1);
    goals.push(at(18, 14), at(30, -26), at(-22, 22));
  } else if (s.kind === 'radio') {
    // bunker, mast and huts on the hilltop
    const g = heightAt(s.x, s.z);
    for (const [dx, dz] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) box(s.x + dx - 0.15, s.x + dx + 0.15, g - 0.5, g + 18, s.z + dz - 0.15, s.z + dz + 0.15, 'steel', 0x8a8e90, { noClimb: true });
    for (let k = 1; k < 6; k++) box(s.x - 2.2, s.x + 2.2, g + k * 3, g + k * 3 + 0.15, s.z - 2.2, s.z + 2.2, 'steel', 0x8a8e90, { noClimb: true });
    house(s.x + 14, s.z - 8, 7, 6, 21, true); house(s.x - 14, s.z + 10, 8, 6, 22, true);
    nest(s.x - 10, s.z - 18, 3); nest(s.x + 20, s.z + 18, 0); nest(s.x + 2, s.z + 26, 0);
    wall(s.x - 25, s.z, 12, 1.2, false); wall(s.x + 28, s.z - 2, 10, 1.2, false);
    container(s.x + 4, s.z - 22, true, RUST);
    goals.push(at(14, -8), at(-14, 10), at(-10, -18));
  } else if (s.kind === 'village' || s.kind === 'town') {
    // a main street with houses either side, a cross street, walls and gardens
    const n = s.kind === 'village' ? 9 : 7;
    roads.push({ ax: s.x - 180, az: s.z, bx: s.x + 180, bz: s.z, w: 4 }, { ax: s.x, az: s.z - 160, bx: s.x, bz: s.z + 160, w: 3.5 });
    let seed = 30 + idx * 40;
    for (let i = -n; i <= n; i++) {
      if (Math.abs(i) < 1) continue;
      for (const side of [-1, 1]) {
        if (r() < 0.25) continue;
        const W = 8 + r() * 5, D = 7 + r() * 3, x = s.x + i * 18 + (r() - .5) * 3, z = s.z + side * (12 + D / 2 + r() * 3);
        if (house(x, z, W, D, seed++, r() < 0.55)) {
          if (r() < 0.5) wall(x, z + side * (D / 2 + 5), W + 4, 1.1, true, WALLS[seed % 6]);
          if (r() < 0.3) car(x + W / 2 + 3, s.z + side * 7, true, seed);
          if (r() < 0.25) goals.push({ x, z });
        }
      }
    }
    for (let j = -4; j <= 4; j++) for (const side of [-1, 1]) {
      if (Math.abs(j) < 1 || r() < 0.35) continue;
      const W = 7 + r() * 4, D = 8 + r() * 3, x = s.x + side * (12 + W / 2 + r() * 3), z = s.z + j * 20 + (r() - .5) * 3;
      house(x, z, W, D, seed++, r() < 0.6);
    }
    if (s.kind === 'town') { warehouse(s.x + 60, s.z + 70, 22, 12, 2); warehouse(s.x - 70, s.z - 70, 18, 12, 3); container(s.x + 40, s.z - 50, true, RUST); container(s.x + 40, s.z - 46, true, 0x3e5a6e); }
    else { // church-like hall
      house(s.x + 30, s.z + 40, 16, 10, 99, true); nest(s.x - 40, s.z + 8, 2); nest(s.x + 60, s.z - 8, 0);
    }
    hayRow(s.x - 150, s.z + 40, 4);
    goals.push(at(60, 0), at(-60, 0), at(0, 50), at(0, -50));
  } else if (s.kind === 'mine') {
    warehouse(s.x - 20, s.z - 10, 20, 12, 4); warehouse(s.x + 10, s.z + 30, 14, 10, 5);
    house(s.x - 40, s.z + 30, 8, 6, 51, true); house(s.x + 30, s.z - 30, 7, 7, 52, true);
    for (let i = 0; i < 5; i++) container(s.x + 50 + (i % 2) * 3, s.z - 20 + i * 7, false, i % 2 ? RUST : 0x5a6a3e);
    // conveyor towards the pit
    for (let i = 0; i < 12; i++) { const x = s.x + 60 + i * 6, z = s.z - 40 - i * 1.5, g = heightAt(x, z); box(x - 0.3, x + 0.3, g - 0.3, g + 3 + i * 0.2, z - 0.3, z + 0.3, 'steel', 0x6a5a48, { noClimb: true }); box(x - 3.2, x + 3.2, g + 3 + i * 0.2, g + 3.4 + i * 0.2, z - 0.6, z + 0.6, 'steel', 0x4a4a46, { noClimb: true }); }
    for (let k = 0; k < 6; k++) gbox(s.x - 60 + k * 8, s.z - 50, 3.5, 3.5, 1.6 + (k % 3) * 0.4, 'rock', 0x8a6a52);
    nest(s.x, s.z + 4, 1);
    goals.push(at(-20, -10), at(10, 30), at(55, 0), at(-40, 30));
  } else if (s.kind === 'harbour') {
    // quay, piers out into the water, warehouses, stacked containers and a crane
    warehouse(s.x - 40, s.z + 40, 24, 12, 9); warehouse(s.x + 30, s.z + 50, 20, 12, 10);
    for (let i = 0; i < 10; i++) { const x = s.x - 60 + (i % 5) * 7, z = s.z - 5 + Math.floor(i / 5) * 3; container(x, z, false, [RUST, 0x3e5a6e, 0x5a6a3e, 0x7a6a3a][i % 4]); if (i % 3 === 0) box(x - 1.2, x + 1.2, heightAt(x, z) + 2.6, heightAt(x, z) + 5.2, z - 3, z + 3, 'steel', [0x6a2e26, 0x2e4a5e][i % 2]); }
    for (const px of [s.x - 20, s.x + 25]) { for (let dz = 0; dz < 90; dz += 2) { const z = s.z - 40 - dz; box(px - 3, px + 3, 1.0, 1.4, z - 1, z + 1, 'wood', WOOD); } for (let dz = 0; dz < 90; dz += 6) for (const sx of [-2.8, 2.8]) { const z = s.z - 40 - dz; box(px + sx - 0.2, px + sx + 0.2, -6, 1.0, z - 0.2, z + 0.2, 'wood', DWOOD, { noClimb: true }); } }
    const cx = s.x + 50, cz = s.z - 25, cg = heightAt(cx, cz);
    for (const [dx, dz] of [[-3, -3], [3, -3], [-3, 3], [3, 3]]) box(cx + dx - 0.3, cx + dx + 0.3, cg - 0.3, cg + 14, cz + dz - 0.3, cz + dz + 0.3, 'steel', 0xc8a030, { noClimb: true });
    box(cx - 4, cx + 4, cg + 14, cg + 16, cz - 22, cz + 6, 'steel', 0xc8a030, { noClimb: true });
    wall(s.x, s.z + 75, 90, 2.2, true, CONC); nest(s.x + 5, s.z + 20, 0); car(s.x - 5, s.z + 25, true, 1);
    goals.push(at(-40, 40), at(30, 50), at(-45, 0), at(50, -25));
  } else if (s.kind === 'works') {
    warehouse(s.x - 25, s.z + 10, 26, 14, 6); warehouse(s.x + 25, s.z + 30, 20, 12, 7); warehouse(s.x + 10, s.z - 40, 18, 10, 8);
    for (let i = 0; i < 8; i++) container(s.x - 70 + (i % 4) * 7, s.z - 30 + Math.floor(i / 4) * 3, false, [RUST, 0x3e5a6e, 0x5a6a3e, 0x7a6a3a][i % 4]);
    for (let i = 0; i < 3; i++) { const x = s.x + 60 + i * 10, z = s.z - 10, g = heightAt(x, z); addCyl({ x, z, r: 3.5, y0: g - 1, y1: g + 7, mat: 'steel' }); props.push({ cyl: { x, z, r: 3.5, y: g, h: 7 }, color: 0x9aa0a0, mat: 'steel' }); }
    wall(s.x, s.z + 70, 80, 2.2, true, CONC); wall(s.x - 40, s.z + 40, 60, 2.2, false, CONC);
    nest(s.x - 10, s.z + 50, 3); car(s.x + 40, s.z + 5, false, 2); car(s.x - 50, s.z + 55, true, 3);
    goals.push(at(-25, 10), at(25, 30), at(10, -40), at(-60, -25));
  }
  // sandbag nests and cover scattered around each objective
  for (let k = 0; k < 4; k++) { const a = r() * 6.28, d = 30 + r() * 40; const x = s.x + Math.cos(a) * d, z = s.z + Math.sin(a) * d; if (!isClear(x, z, 2) && heightAt(x, z) > WATER + 0.5) { nest(x, z, (r() * 4) | 0); addClear({ x, z, r: 4 }); } }
}

function buildFarms(r) {
  // farms dotted across the valley, away from objectives
  let made = 0;
  for (let k = 0; k < 2400 && made < 150; k++) {
    const x = (r() * 2 - 1) * (PLAYX - 100), z = (r() * 2 - 1) * (PLAYZ - 100);
    if (SITES.points.some(s => Math.hypot(s.x - x, s.z - z) < s.r + 120) || TOWNS.some(t => Math.hypot(t.x - x, t.z - z) < 260) || isClear(x, z, 40) || riverDist(x, z) < 50 || onLane(x, z, 60) || inSea(x, z) || heightAt(x, z) < WATER + 1.5) continue;
    if (normalAt(x, z).y < 0.9) continue;
    const seed = 200 + k;
    if (!house(x, z, 9 + r() * 4, 7 + r() * 3, seed, r() < 0.6)) continue;
    made++;
    if (r() < 0.5) house(x + 16 + r() * 6, z + (r() - .5) * 10, 7, 6, seed + 1, r() < 0.5);
    if (r() < 0.4) warehouse(x - 22, z + 14, 12, 8, seed);
    if (r() < 0.6) hayRow(x + 10, z - 16, 3 + ((r() * 3) | 0));
    if (r() < 0.5) fence(x - 40, z + 30, x + 40, z + 30);
    if (r() < 0.3) car(x + 6, z + 10, r() < 0.5, seed);
  }
}
function buildBridges() {
  // the old crossings, plus one wherever a new road meets the river
  const xs = [-1800, -300, 1100, 2300];
  if (MAPID !== 'pass') for (const rd of [...roads]) {
    const f = x => 0;
    const s0 = Math.sign(rd.az - riverZ(rd.ax)), s1 = Math.sign(rd.bz - riverZ(rd.bx));
    if (s0 === s1 || Math.abs(rd.bx - rd.ax) > Math.abs(rd.bz - rd.az) * 1.5) continue;
    let lo = 0, hi = 1; for (let k = 0; k < 20; k++) { const m = (lo + hi) / 2, x = rd.ax + (rd.bx - rd.ax) * m, z = rd.az + (rd.bz - rd.az) * m; if (Math.sign(z - riverZ(x)) === s0) lo = m; else hi = m; }
    const x = Math.round(rd.ax + (rd.bx - rd.ax) * lo);
    if (xs.every(o => Math.abs(o - x) > 150)) xs.push(x);
  }
  for (const x of xs) {
    const zr = riverZ(x); if (Math.abs(zr) > PLAYZ) continue;
    for (let dz = -18; dz < 18; dz += 1) {
      const z = zr + dz + 0.5, top = Math.max(2.3, Math.max(heightAt(x - 2, z), heightAt(x + 2, z)) + 0.08);
      box(x - 2, x + 2, top - 0.3, top, z - 0.5, z + 0.5, 'wood', WOOD);
    }
    for (const s of [-1, 1]) box(x + s * 1.95 - 0.08, x + s * 1.95 + 0.08, 2.3, 3.3, zr - 12, zr + 12, 'wood', DWOOD, { noClimb: true });
    roads.push({ ax: x, az: zr - 60, bx: x, bz: zr + 60, w: 2 });
  }
}

// ---------- vegetation: dense woods with brushy edges, open fields between
const forest = (x, z) => fbm(x * 0.0024 + 40, z * 0.0024 - 12, 4) + fbm(x * 0.012, z * 0.012, 2) * 0.25;
function treeOk(x, z, h) {
  return h > WATER + 1.2 && riverDist(x, z) > 16 && !inCrater(x, z) && !onLane(x, z, 26) && !isClear(x, z, 3) && roadDist(x, z) > 2 && normalAt(x, z).y > 0.74;
}
function growForests(r) {
  const LX = PLAYX + 220, LZ = PLAYZ + 220;
  const conifer = MAPID === 'pass' ? 0.6 : MAPID === 'coast' ? -0.45 : 0;
  for (let k = 0; k < 2600000 && trees.length < 190000; k++) {
    const x = (r() * 2 - 1) * LX, z = (r() * 2 - 1) * LZ, f = forest(x, z);
    const edge = Math.abs(x) > PLAYX - 20 || Math.abs(z) > PLAYZ - 20;
    const dens = edge ? 0.5 : f > 0.2 ? 0.95 : f > 0.12 ? 0.45 : f > 0.05 ? 0.08 : 0.006;
    if (r() > dens) continue;
    const h = heightAt(x, z); if (!treeOk(x, z, h)) continue;
    const pine = fbm(x * 0.006, z * 0.006, 2) + (h > 40 ? 0.35 : 0) + conifer > -0.05;
    const s = 0.7 + r() * 0.8, q = r();
    // conifer woods mix pine and spruce; broadleaf woods mix oak-like trees, birches and the odd dead tree
    const kind = pine ? (q < 0.45 ? 'spruce' : 'pine') : (q < 0.22 ? 'birch' : q < 0.25 ? 'dead' : 'broad');
    trees.push({ x, y: h, z, s, rot: r() * 6.28, pine, kind, tint: r() });
    if (Math.abs(x) < PLAYX + 30 && Math.abs(z) < PLAYZ + 30) addCyl({ x, z, r: 0.26 * s + 0.06, y0: h - 1, y1: h + (pine ? 3.2 : 3.6) * s, mat: 'wood', tree: true });
  }
  // undergrowth: thick at forest edges, scattered in fields
  for (let k = 0; k < 1500000 && bushes.length < 120000; k++) {
    const x = (r() * 2 - 1) * (PLAYX + 100), z = (r() * 2 - 1) * (PLAYZ + 100), f = forest(x, z);
    const dens = f > 0.05 && f < 0.24 ? 0.75 : f >= 0.24 ? 0.25 : riverDist(x, z) < 45 ? 0.35 : 0.03;
    if (r() > dens) continue;
    const h = heightAt(x, z); if (h < WATER + 0.4 || inCrater(x, z) || onLane(x, z, 10) || isClear(x, z, -1) || roadDist(x, z) < 1) continue;
    if (normalAt(x, z).y < 0.8) continue;
    bushes.push({ x, y: h, z, s: 0.6 + r() * 1.0, rot: r() * 6.28, tint: r() });
  }
}
function hedgerows(r) {
  for (let k = 0; k < (MAPID === 'coast' ? 1600 : MAPID === 'pass' ? 200 : 750); k++) {
    let x = (r() * 2 - 1) * (PLAYX - 50), z = (r() * 2 - 1) * (PLAYZ - 50);
    const a = r() < 0.5 ? 0 : Math.PI / 2 + (r() - .5) * 0.3, L = 60 + r() * 220, dx = Math.cos(a), dz = Math.sin(a);
    for (let d = 0; d < L; d += 1.4 + r()) {
      const px = x + dx * d, pz = z + dz * d, h = heightAt(px, pz);
      if (h < WATER + 0.4 || isClear(px, pz, 2) || roadDist(px, pz) < 1.5 || onLane(px, pz, 10)) continue;
      bushes.push({ x: px + (r() - .5), y: h, z: pz + (r() - .5), s: 0.9 + r() * 0.7, rot: r() * 6.28, tint: r() });
      if (r() < 0.07 && treeOk(px, pz, h)) { const s = 0.8 + r() * 0.6; trees.push({ x: px, y: h, z: pz, s, rot: r() * 6.28, pine: false, kind: r() < 0.3 ? 'birch' : 'broad', tint: r() }); addCyl({ x: px, z: pz, r: 0.26 * s + 0.06, y0: h - 1, y1: h + 3.6 * s, mat: 'wood', tree: true }); }
    }
  }
}
function scatterRocks(r) {
  for (let k = 0; k < 400000 && rocks.length < 14000; k++) {
    const x = (r() * 2 - 1) * (PLAYX + 150), z = (r() * 2 - 1) * (PLAYZ + 150), h = heightAt(x, z), n = normalAt(x, z);
    const want = inCrater(x, z) ? 0.4 : n.y < 0.85 ? 0.5 : 0.02;
    if (r() > want || h < WATER + 0.3 || onLane(x, z, 8) || isClear(x, z, 2) || roadDist(x, z) < 2) continue;
    const s = 0.5 + Math.pow(r(), 2.5) * 3.4;
    rocks.push({ x, y: h, z, s, rot: r() * 6.28, crater: inCrater(x, z) });
    if (s > 0.8) addCyl({ x, z, r: s * 0.85, y0: h - 1, y1: h + s * 0.75, mat: 'rock', walk: s > 1.4 });
  }
}

// ---------- firing range and movement course (north-west corner)
function buildRange() {
  const zc = RANGE.z, gy = RANGE.h, x0 = RANGE.x0;
  addClear({ x: (RANGE.x0 + RANGE.x1) / 2, z: zc, r: 30 });
  for (let i = 0; i < 5; i++) { const z = zc - 10 + i * 5; box(x0 + 13.2, x0 + 14.0, gy, gy + 0.95, z - 1.0, z + 1.0, 'wood', WOOD); }
  box(x0 + 9, x0 + 16, gy + 3.0, gy + 3.25, zc - 13, zc + 13, 'steel', STEEL, { noClimb: true });
  for (const zz of [zc - 13, zc + 13]) for (const xx of [x0 + 9.3, x0 + 15.7]) box(xx - 0.12, xx + 0.12, gy - 0.3, gy + 3.0, zz - 0.12, zz + 0.12, 'steel', STEEL, { noClimb: true });
  props.ammo = box(x0 + 10.5, x0 + 11.5, gy, gy + 0.6, zc - 4.5, zc - 3.5, 'wood', OLIVE, { ammo: true });
  for (const s of [-1, 1]) box(x0 + 20, RANGE.x1, gy - 0.5, gy + 1.0, zc + s * 17.5 - 0.8, zc + s * 17.5 + 0.8, 'sand', SAND, { noClimb: true });
  [25, 50, 100, 150, 200, 300, 400, 500, 600, 800].forEach((d, i) => {
    const x = x0 + 14 + d, z = zc + (i % 2 ? 5 : -5) + (i % 3 - 1) * 2, big = d >= 400 ? 1.5 : d >= 200 ? 1.2 : 1, w = 0.5 * big, hgt = 0.9 * big, g = heightAt(x, z);
    const plate = addBox({ x0: x - 0.03, x1: x + 0.03, y0: g + 0.9, y1: g + 0.9 + hgt, z0: z - w / 2, z1: z + w / 2, mat: 'steel', noClimb: true });
    const t = { x, z, y: g + 0.9, w, h: hgt, d, box: plate, swing: 0, swingV: 0, hits: 0 }; plate.target = t; targets.push(t);
    signs.push({ x: x - 2, z: z + (z > zc ? 2.2 : -2.2), y: g, text: d + ' m' });
  });
  box(RANGE.x1 - 6, RANGE.x1, gy - 1, gy + 6, zc - 18, zc + 18, 'sand', SAND, { noClimb: true });
}
function buildCourse() {
  const bx = RANGE.x0 + 4, bz = RANGE.z + 34;
  addClear({ x: bx + 25, z: bz, r: 32 });
  wall(bx + 6, bz, 4, 0.9, false, CONC); wall(bx + 12, bz, 4, 1.2, false, CONC);
  gbox(bx + 18, bz, 1.4, 1.4, 1.0, 'wood', OLIVE); gbox(bx + 19.4, bz, 1.4, 1.4, 1.9, 'wood', OLIVE);
  gbox(bx + 27, bz, 6.1, 2.4, 2.6, 'steel', RUST); gbox(bx + 23.3, bz - 0.4, 1.2, 1.2, 1.1, 'wood', OLIVE);
  for (let i = 0; i < 6; i++) gbox(bx + 36, bz - 8 + i * 3.2, 0.1, 3.0, 1.1, 'wood', DWOOD);
  house(bx + 52, bz + 2, 10, 8, 5, true);
}
void CRATER; void goalsOf;
