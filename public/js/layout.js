// Map layout: settlements at each objective, scattered farms, roads, forests, hedgerows, the firing range. Pure JS.
import { heightAt, normalAt, fbm, rng, riverDist, riverZ, inCrater, onLane, RANGE, CRATER, PLAYX, PLAYZ, WATER, SITES, roads, roadDist, MAPID, inSea, VALLEYS, CHANNELS, SPLIT, seaX, AIRSTRIP, BIG, HUGE, raiseRoads, gradeRoads, H, X0, Z0, STEP, NX, NZ, FIELDS, nearField, townEdge, paved, PAVE, STREAM } from './terrain.js';
import { WORLD, initWorld } from './reach.js';
import { addBox, addCyl, removeBox, removeCyl, near as nearCol, nearLine, boxes, cyls } from './collide.js';
import { buildCity, CITY } from './basin.js';
import { bldBegin, bldEnd, bldProp, bldOpen, clearStructs, bldTrim } from './structs.js';

export const SPAWN = { x: RANGE.x0 + 12, z: RANGE.z, yaw: -Math.PI / 2 };
export const trees = [], bushes = [], rocks = [], props = [], targets = [], signs = [];
// places Operations can choose objectives from: roofed houses, warehouses, bridges, and the special sites by type
export const HOUSES = [], WAREHOUSES = [], BRIDGES = [], OBJ_SPOTS = {};
const spot = (type, x, z, n, extra) => (OBJ_SPOTS[type] ||= []).push({ x, z, n, ...extra });
export const FRONT = {}, TDM = {};
// everything from the last map goes before a new one is laid out
function resetLayout() {
  Object.assign(SPAWN, { x: RANGE.x0 + 12, z: RANGE.z, yaw: -Math.PI / 2 });
  for (const a of [trees, bushes, rocks, props, targets, signs, HOUSES, WAREHOUSES, BRIDGES, TOWNS]) a.length = 0;
  delete props.ammo;
  for (const k of Object.keys(OBJ_SPOTS)) delete OBJ_SPOTS[k];
  cgrid.clear(); clearStructs();
  Object.assign(FRONT, { zone: { x0: -PLAYX, x1: PLAYX, z0: -PLAYZ, z1: PLAYZ }, start: SITES.start, points: SITES.points, dspawn: SITES.dspawn });
  Object.assign(TDM, { zone: SITES.tdm.zone, spawn: { A: SITES.tdm.A, B: SITES.tdm.B }, goals: [], arenas: [], name: '' });
}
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
  const b = addBox({ x0: Math.min(x0, x1), x1: Math.max(x0, x1), y0, y1, z0: Math.min(z0, z1), z1: Math.max(z0, z1), mat, col: color, ...opts });
  const p = { b, color, mat }; props.push(p); bldProp(p); return b;
}
// decoration only: drawn, but not solid (trim, frames, shutters)
function vbox(x0, x1, y0, y1, z0, z1, color, mat = 'wood') { const p = { b: { x0: Math.min(x0, x1), x1: Math.max(x0, x1), y0, y1, z0: Math.min(z0, z1), z1: Math.max(z0, z1) }, color, mat }; props.push(p); bldProp(p); }
// a structure that can be broken: everything made inside fn belongs to it (see structs.js)
function struct(meta, fn) { if (bldOpen()) return fn(); bldBegin(meta); try { return fn(); } finally { bldEnd(); } }
const TRIM = 0xe2dccb, FRAME = 0x4a3a2a, SHUT = [0x3f5a4a, 0x6a3a2e, 0x3e4e68, 0x5a5a4a];
function gbox(x, z, w, d, h, mat, color, opts) {
  const g = opts?.y ?? heightAt(x, z);
  return box(x - w / 2, x + w / 2, g - (opts?.sink ?? 0.3), g + h, z - d / 2, z + d / 2, mat, color, opts);
}

export function buildLayout(progress) {
  resetLayout();
  if (STREAM) return reachLayout();
  const r = rng(7331);
  addClear({ x: SPAWN.x, z: SPAWN.z, r: 30 }, { x: SITES.start.x, z: SITES.start.z, r: 30 });
  for (const d of SITES.dspawn) addClear({ x: d.x, z: d.z, r: 16 });
  addClear({ x: TDM.spawn.A.x, z: TDM.spawn.A.z, r: 20 }, { x: TDM.spawn.B.x, z: TDM.spawn.B.z, r: 20 });
  // roads joining the start and the objectives
  const chain = [SITES.start, ...SITES.points];
  if (!HUGE) for (let i = 0; i < chain.length - 1; i++) { if (BIG) windingRoad(chain[i], chain[i + 1], rng(91 + i), 2.6); else roads.push({ ax: chain[i].x, az: chain[i].z, bx: chain[i + 1].x, bz: chain[i + 1].z, w: 2.5 }); }
  buildRange(); buildCourse();
  if (HUGE) buildCity(cityHelpers(r));
  SITES.points.forEach((s, i) => site(s, i, r));
  for (const s of SITES.ops || []) { site(s, 10 + SITES.ops.indexOf(s), r); }
  if (SITES.defHQ) addClear({ x: SITES.defHQ.x, z: SITES.defHQ.z, r: 30 });
  for (const f of FIELDS) { for (let x = f.x0 - 250; x <= f.x1 + 250; x += 40) addClear({ x, z: f.z, r: 90 }); if (f.at === 'start' || HUGE || f.gen) southfield(f); }
  progress?.(0.2);
  buildTowns(r);
  buildFarms(r);
  // the city's districts count as towns from here on (names on the map, objectives), after the road network is made
  if (HUGE) for (const d of CITY.districts) TOWNS.push({ ...d, r: 300, kind: 'district', goals: siteGoals(d, 160) });
  if (HUGE) { keepOut(); detourRange(); }
  buildBridges();
  if (BIG) raiseRoads();
  if (HUGE) {
    clearRoads();
    // ground next to anything already standing (village houses, farms, objectives, bridges) is left alone
    const keep = [...TOWNS.filter(t => !t.ends).map(t => ({ x: t.x, z: t.z, r: (t.r || 160) + 40 })), ...[...SITES.points, ...(SITES.ops || [])].map(s => ({ x: s.x, z: s.z, r: s.r + 15 }))];
    const solid = o => (o.bld && !LOOSE.has(o.bld.kind) && !OPENABLE.has(o.bld.kind)) || (o.kind === 'box' && (o.x1 - o.x0 > 6 || o.z1 - o.z0 > 6)) || (o.kind === 'cyl' && o.r > 1.5);
    const before = H.slice();
    gradeRoads((x, z) => townEdge(x, z) > -40 || nearField(x, z, 60) || keep.some(k => Math.abs(x - k.x) < k.r && Math.abs(z - k.z) < k.r && Math.hypot(x - k.x, z - k.z) < k.r)
      || BRIDGES.some(b => Math.abs(x - b.x) < 40 && Math.abs(z - b.z) < (b.half || 40) + 70) || (x > RANGE.x0 - 60 && x < RANGE.x1 + 60 && Math.abs(z - RANGE.z) < 140) || nearCol(x - 6, z - 6, x + 6, z + 6).some(solid));
    reseat(before, solid);
  }
  for (const s of [...SITES.points, ...(SITES.ops || [])]) addClear({ x: s.x, z: s.z, r: 14 });
  for (const s of SITES.points) { spot('hold', s.x, s.z, s.n); }
  for (const t of TOWNS) spot('vip', t.x, t.z, t.n);
  progress?.(0.35);
  growForests(r);
  progress?.(0.7);
  hedgerows(r);
  scatterRocks(r);
  progress?.(0.85);
  TDM.goals.push(...SITES.points[2].goals || [], ...siteGoals(SITES.points[2], 200));
  buildArenas();
}
// the campaign's 60 km map: only its road network and its places are known up front; what stands on the land is
// made as each tile streams in (reachdraw.js, urban.js)
function reachLayout() {
  initWorld();
  for (const rd of WORLD.roads) for (let k = 0; k < rd.pts.length - 1; k++) { const a = rd.pts[k], b = rd.pts[k + 1]; roads.push({ ax: a.x, az: a.z, bx: b.x, bz: b.z, w: rd.w, kind: rd.kind }); }
  for (const p of WORLD.places) TOWNS.push({ x: p.x, z: p.z, n: p.n, r: p.r, kind: p.kind, place: p, goals: siteGoals(p, Math.min(200, p.r * 0.5)) });
  for (const p of WORLD.places) spot('vip', p.x, p.z, p.n);
}
// the attackers' own airstrip (Korvan Delta): runway, apron, two hangars, a small tower, a road from HQ
function southfield(f) {
  const ay = f.h + 0.04, CONC = 0x8c8a84;
  // (the smaller maps' defenders park at the east end, so their apron and buildings are mirrored to that end)
  const M = f.gen && f.dir < 0, X = o => M ? f.x1 - o : f.x0 + o, XB = (a, b) => [Math.min(X(a), X(b)), Math.max(X(a), X(b))];
  vbox(f.x0, f.x1, ay - 0.3, ay, f.z - 22, f.z + 22, 0x4a4a48, 'concrete');
  for (let x = f.x0 + 30; x < f.x1 - 30; x += 50) vbox(x, x + 24, ay, ay + 0.02, f.z - 0.6, f.z + 0.6, 0xd8d4c8, 'concrete');
  for (const e of [f.x0 + 8, f.x1 - 26]) for (let k = -4; k <= 4; k++) if (k) vbox(e, e + 18, ay, ay + 0.02, f.z + k * 4.2 - 1, f.z + k * 4.2 + 1, 0xd8d4c8, 'concrete');
  vbox(...XB(120, 520), ay - 0.3, ay, f.z - 95, f.z - 40, 0x55554f, 'concrete');
  vbox(...XB(300, 320), ay - 0.3, ay, f.z - 40, f.z - 22, 0x55554f, 'concrete');
  warehouse(X(200), f.z - 130, 40, 28, 61); warehouse(X(330), f.z - 130, 40, 28, 62);
  const tx = X(460), tz = f.z - 125, tg = heightAt(tx, tz);
  box(tx - 3, tx + 3, tg - 0.3, tg + 9, tz - 3, tz + 3, 'concrete', CONC); box(tx - 4, tx + 4, tg + 9, tg + 11.5, tz - 4, tz + 4, 'concrete', 0x5e5a52, { noClimb: true });
  const hq = f.at === 'start' ? SITES.start : SITES.defHQ || (f.gen ? SITES.dspawn?.at(-1) || SITES.points.at(-1) : SITES.start);
  // (on Calder Basin the road comes in beside the apron, clear of the hangars and the tower)
  roads.push(HUGE ? { ax: hq.x, az: hq.z, bx: f.x0 + 545, bz: f.z - 68, w: 2.5 } : { ax: hq.x, az: hq.z, bx: X(150), bz: f.z - 150, w: 2.5 });
  if (HUGE) PAVE.rects.push({ x0: f.x0, x1: f.x1, z0: f.z - 22, z1: f.z + 22 }, { x0: f.x0 + 120, x1: f.x0 + 520, z0: f.z - 95, z1: f.z - 22 });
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

// Calder Basin's city is laid out by basin.js with these
function cityHelpers(r) {
  const COLS = [RUST, 0x3e5a6e, 0x5a6a3e, 0x7a6a3a];
  return {
    points: SITES.points, HOUSES, addClear, spot, house, warehouse, car,
    container: (x, z, along) => container(x, z, along, COLS[(Math.abs(x * 7 + z) | 0) % 4]),
    tree: (x, z, s, kind) => { const h = heightAt(x, z); trees.push({ x, y: h, z, s, rot: r() * 6.28, pine: kind === 'pine', kind, tint: r() }); addCyl({ x, z, r: 0.26 * s + 0.06, y0: h - 1, y1: h + 3.6 * s, mat: 'wood', tree: true }); },
    bush: (x, z, s) => bushes.push({ x, y: heightAt(x, z), z, s, rot: r() * 6.28, tint: r() }),
    bridge: (x, z, half, w) => { BRIDGES.push({ x, z, half, w }); spot('bridge', x, z, 'Calder bridge'); },
  };
}
// ---------- towns and roads across the big map, away from the Frontline objectives
export const TOWNS = [];
const TOWN_NAMES = { valley: ['Oakridge', 'Hollin', 'Brackwater', 'Sedge Cross', 'Westmere', 'Larkfield', 'Stonebury', 'Elm Hollow', 'Ashby', 'Fennick', 'Redmill', 'Coldharbour'],
  pass: ['Tannenhof', 'Grauwald', 'Steinbach', 'Kaltbrunn', 'Eisental', 'Lärchenau', 'Felsheim', 'Bergstadt', 'Moorhaus', 'Hohenfurt', 'Wolfsgrund', 'Schneeberg'],
  delta: ['Varna Mill', 'Ostrel', 'Kalvik', 'Brenmoor', 'Tessa', 'Duvno', 'Lissy Ford', 'Morava', 'Peln', 'Zarek', 'Holmgard', 'Velka', 'Ruskan', 'Otrava', 'Brod', 'Selo Nova'],
  basin: ['Thornbury', 'Ashwell', 'Kirkby Fell', 'Wenlow', 'Harrowgate', 'Elsdon', 'Brindle', 'Coldstream', 'Marsham', 'Ottery', 'Pellow', 'Rookwood', 'Stanwick', 'Tarrow', 'Ulverby', 'Wexcombe', 'Yarrow Cross', 'Alderwick', 'Bexley Moor', 'Crane Hollow', 'Dunmere', 'Fallowfield', 'Greystone', 'Holloway'],
  coast: ['Saltby', 'Gullhaven', 'Marram', 'Reedham', 'Tidewell', 'Ebbston', 'Shingle End', 'Dykeside', 'Wrackford', 'Sandling', 'Brinehurst', 'Ferrymead'] };
function flatEnough(x, z, rad) { const h0 = heightAt(x, z); for (let a = 0; a < 6.28; a += 0.8) { const h = heightAt(x + Math.cos(a) * rad, z + Math.sin(a) * rad); if (Math.abs(h - h0) > rad * 0.12) return false; } return normalAt(x, z).y > 0.93; }
function inValley(x, z) { if (MAPID !== 'pass') return true; return Math.min(...Object.values(VALLEYS).map(f => Math.abs(z - f(x)))) < 230; }
const PORTS = new Map();
function buildTowns(r) {
  PORTS.clear();
  // a villa's drive runs out to the lane round it
  if (HUGE) for (const s of SITES.ops || []) if (s.kind === 'villa') { PORTS.set(s, [{ x: s.x, z: s.z + s.r + 30 }]); roads.push({ ax: s.x, az: s.z + 90, bx: s.x, bz: s.z + s.r + 30, w: 2.5 }); }
  const names = TOWN_NAMES[MAPID] || TOWN_NAMES.valley;
  const OPS = SITES.ops || [];
  for (let k = 0; k < (HUGE ? 30000 : BIG ? 12000 : 6000) && TOWNS.length < (HUGE ? 24 : BIG ? 16 : 11); k++) {
    const x = (r() * 2 - 1) * (PLAYX - 350), z = (r() * 2 - 1) * (PLAYZ - 350);
    if (HUGE && townEdge(x, z) > -900) continue;
    if (SITES.points.some(s => Math.hypot(s.x - x, s.z - z) < 650) || OPS.some(s => Math.hypot(s.x - x, s.z - z) < 450) || TOWNS.some(t => Math.hypot(t.x - x, t.z - z) < (HUGE ? 1600 : 1000))) continue;
    if (SITES.defHQ && Math.hypot(x - SITES.defHQ.x, z - SITES.defHQ.z) < 500) continue;
    if (nearField(x, z, 500)) continue;
    if (Math.hypot(x - SITES.start.x, z - SITES.start.z) < 500 || onLane(x, z, 300) || inCrater(x, z) || riverDist(x, z) < 90) continue;
    if (inSea(x, z) || heightAt(x, z) < WATER + 2 || !inValley(x, z) || !flatEnough(x, z, 60)) continue;
    // Calder Basin: the streets run 150 m out, so the whole village has to sit on gentle ground
    if (HUGE && [40, 80, 120, 165].some(d => { const h0 = heightAt(x, z); for (let a = 0; a < 6.28; a += 0.4) if (Math.abs(heightAt(x + Math.cos(a) * d, z + Math.sin(a) * d) - h0) > d * 0.1) return true; return false; })) continue;
    if (BIG && [70, 140, 200].some(rad => { for (let a = 0; a < 6.28; a += 0.5) if (heightAt(x + Math.cos(a) * rad, z + Math.sin(a) * rad) < WATER + 1) return true; return false; })) continue;
    const t = { x, z, n: names[TOWNS.length % names.length], r: 110, kind: 'town' };
    TOWNS.push(t); town(t, r);
  }
  // a road network: every town joins its two nearest neighbours (towns, objectives or HQ), winding a little
  // (on Calder Basin the roads into the city end at the ends of its avenues, and nothing is routed through it)
  // (on Calder Basin roads come into a village at the end of one of its streets, and stop at the edge of an objective)
  const port = (n, o) => !HUGE ? n : n.ends ? n.ends.reduce((a, e) => Math.hypot(e.x - o.x, e.z - o.z) < Math.hypot(a.x - o.x, a.z - o.z) ? e : a) 
    : n.r && n.kind ? (() => { const d = Math.hypot(o.x - n.x, o.z - n.z) || 1, k = n.r + 30, p = { x: n.x + (o.x - n.x) / d * k, z: n.z + (o.z - n.z) / d * k }; (PORTS.get(n) || PORTS.set(n, []).get(n)).push(p); return p; })() : n;
  const LINKS = [], link = (a, b, w) => { LINKS.push([a, b]); windingRoad(port(a, b), port(b, a), r, w); };
  const cityPt = s => HUGE && townEdge(s.x, s.z) > 0, through = (a, b) => HUGE && [0.25, 0.5, 0.75].some(t => townEdge(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t) > -60);
  const nodes = [SITES.start, ...SITES.points.filter(s => !cityPt(s)), ...TOWNS, ...CITY.gates.filter(() => HUGE), ...(SITES.defHQ ? [SITES.defHQ] : [])], done = new Set();
  // the Operations sites and the defenders' HQ each get a road to the nearest town or objective
  for (const o of [...OPS, ...(SITES.defHQ ? [SITES.defHQ] : [])]) {
    const near = [...SITES.points.filter(s => !cityPt(s)), ...TOWNS].sort((a, b) => Math.hypot(a.x - o.x, a.z - o.z) - Math.hypot(b.x - o.x, b.z - o.z))[0];
    if (near) link(o, near, 2);
  }
  for (const t of TOWNS) {
    const near = nodes.filter(o => o !== t && !through(t, o)).sort((a, b) => Math.hypot(a.x - t.x, a.z - t.z) - Math.hypot(b.x - t.x, b.z - t.z)).slice(0, 2);
    for (const o of near) {
      const key = [nodes.indexOf(t), nodes.indexOf(o)].sort().join('-'); if (done.has(key)) continue; done.add(key);
      link(t, o, 2.2);
    }
  }
  // and a ring road joining the farthest towns, so there's always another way round
  const ring = [...TOWNS].sort((a, b) => Math.atan2(a.z, a.x) - Math.atan2(b.z, b.x));
  for (let i = 0; i < ring.length; i++) { const a = ring[i], b = ring[(i + 1) % ring.length]; const key = [nodes.indexOf(a), nodes.indexOf(b)].sort().join('-'); if (!done.has(key) && !through(a, b) && Math.hypot(a.x - b.x, a.z - b.z) < (HUGE ? 5200 : BIG ? 3400 : 2600)) { done.add(key); link(a, b, 2); } }
  // every way into the city joins the nearest town, objective or the other gates' roads
  if (HUGE) for (const g of CITY.gates) { const o = nodes.filter(n => n !== g && !CITY.gates.includes(n) && !through(g, n)).sort((a, b) => Math.hypot(a.x - g.x, a.z - g.z) - Math.hypot(b.x - g.x, b.z - g.z))[0]; const key = [nodes.indexOf(g), nodes.indexOf(o)].sort().join('-'); if (o && !done.has(key)) { done.add(key); link(g, o, 2.4); } }
  // Calder Basin: any group of places whose roads don't reach the rest gets a road to the nearest place that does
  if (HUGE) {
    const all = [...new Set([...nodes, ...OPS])], par = new Map(all.map(n => [n, n])), find = n => { while (par.get(n) !== n) n = par.get(n); return n; };
    const uni = (a, b) => par.set(find(a), find(b));
    for (const [a, b] of LINKS) if (par.has(a) && par.has(b)) uni(a, b);
    for (const g of CITY.gates) uni(g, CITY.gates[0]);
    for (let guard = 0; guard < 40; guard++) {
      const main = find(SITES.start), out = all.filter(n => find(n) !== main); if (!out.length) break;
      let best = null, bd = 1e9;
      for (const a of out) for (const b of all) if (find(b) === main && !through(a, b)) { const d = Math.hypot(a.x - b.x, a.z - b.z); if (d < bd) { bd = d; best = [a, b]; } }
      if (!best) break;
      link(best[0], best[1], 2); uni(best[0], best[1]);
    }
  }
  // roads stop at the edge of an objective: join those ends with a lane running round it, so they still meet
  if (HUGE) for (const [n, ps] of PORTS) {
    if (ps.length < 2) continue;
    const k = n.r + 30, an = ps.map(p => Math.atan2(p.z - n.z, p.x - n.x)).sort((a, b) => a - b);
    let gap = -1, at = 0; for (let q = 0; q < an.length; q++) { const g = (an[(q + 1) % an.length] - an[q] + (q === an.length - 1 ? Math.PI * 2 : 0)); if (g > gap) { gap = g; at = q; } }
    for (let q = 1; q < an.length; q++) {
      const a0 = an[(at + q) % an.length], a1raw = an[(at + q + 1) % an.length], a1 = a1raw < a0 ? a1raw + Math.PI * 2 : a1raw, m = Math.max(1, Math.ceil((a1 - a0) / 0.26));
      for (let e = 0; e < m; e++) { const u = a0 + (a1 - a0) * e / m, v = a0 + (a1 - a0) * (e + 1) / m; roads.push({ ax: n.x + Math.cos(u) * k, az: n.z + Math.sin(u) * k, bx: n.x + Math.cos(v) * k, bz: n.z + Math.sin(v) * k, w: 2 }); }
    }
  }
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
  t.ends = [{ x: t.x - cx * L, z: t.z - sz * L }, { x: t.x + cx * L, z: t.z + sz * L }, { x: t.x + sz * L * 0.8, z: t.z - cx * L * 0.8 }, { x: t.x - sz * L * 0.8, z: t.z + cx * L * 0.8 }];
  let n = 0;
  for (let k = 0; k < 60 && n < 14; k++) {
    // along one of the streets, set back from it
    const main = r() < 0.6, along = (r() - 0.5) * (main ? 260 : 200), side = (r() < 0.5 ? -1 : 1) * (13 + r() * 10);
    const x = main ? t.x + cx * along - sz * side : t.x + sz * along + cx * side, z = main ? t.z + sz * along + cx * side : t.z - cx * along + sz * side;
    if (isClear(x, z, 6) || heightAt(x, z) < WATER + 1) continue;
    if (house(x, z, 8 + r() * 5, 7 + r() * 3, 900 + TOWNS.length * 50 + k, r() < 0.75)) n++;
  }
  if (r() < 0.7) warehouse(t.x + cx * 70 + sz * 40, t.z + sz * 70 - cx * 40, 16, 10, 77 + TOWNS.length);
  // parked cars along the main street (on Calder Basin kept off the cross street)
  for (let k = 0; k < 3; k++) { const a = HUGE ? [-45, 30, 60][k] : k * 20 - 20; car(t.x + cx * a + sz * 7, t.z + sz * a - cx * 7, Math.abs(cx) > Math.abs(sz), 300 + k); }
  t.goals = siteGoals(t, 160);
}

// ---------- buildings
// house(cx, cz, W, D, seed, roof): walls with door and window gaps; roofed houses become proper rooms
function house(cx, cz, W, D, seed, roof = false) {
  const hs0 = [heightAt(cx - W / 2, cz - D / 2), heightAt(cx + W / 2, cz - D / 2), heightAt(cx - W / 2, cz + D / 2), heightAt(cx + W / 2, cz + D / 2)];
  if (Math.max(...hs0) - Math.min(...hs0) > 3) return false;
  return struct({ kind: 'house', fl: Math.max(...hs0) + 0.2 }, () => house0(cx, cz, W, D, seed, roof));
}
function house0(cx, cz, W, D, seed, roof) {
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
    HOUSES.push({ x: cx, z: cz, W, D, fl });
    // solid ceiling slab (hidden) under a pitched tiled roof with eaves and a chimney
    box(cx - W / 2, cx + W / 2, fl + H, fl + H + 0.2, cz - D / 2, cz + D / 2, 'concrete', wc, { noClimb: true }); props[props.length - 1].hide = true;
    const along = W >= D, rc = ROOFS[seed % ROOFS.length];
    { const p = { roof: { x0: cx - W / 2 - 0.45, x1: cx + W / 2 + 0.45, z0: cz - D / 2 - 0.45, z1: cz + D / 2 + 0.45, y: fl + H, h: (along ? D : W) * 0.32, along, wall: wc }, color: rc, mat: 'concrete' }; props.push(p); bldProp(p); }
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
  const g0 = Math.max(heightAt(cx - W / 2, cz - D / 2), heightAt(cx + W / 2, cz + D / 2), heightAt(cx - W / 2, cz + D / 2), heightAt(cx + W / 2, cz - D / 2));
  return struct({ kind: 'warehouse', fl: g0 + 0.2 }, () => warehouse0(cx, cz, W, D, seed));
}
function warehouse0(cx, cz, W, D, seed) {
  const g = Math.max(heightAt(cx - W / 2, cz - D / 2), heightAt(cx + W / 2, cz + D / 2), heightAt(cx - W / 2, cz + D / 2), heightAt(cx + W / 2, cz - D / 2));
  const fl = g + 0.2, H = 5.5, T = 0.3, c = [0x6e7270, 0x7a6e5e, 0x5e6a6e][seed % 3];
  WAREHOUSES.push({ x: cx, z: cz, W, D, fl });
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
function wall(x, z, len, h, alongX, color = 0xa49a86) { struct({ kind: 'wall' }, () => wall0(x, z, len, h, alongX, color)); }
function wall0(x, z, len, h, alongX, color) {
  const g = heightAt(x, z);
  if (alongX) box(x - len / 2, x + len / 2, g - 0.4, g + h, z - 0.2, z + 0.2, 'concrete', color);
  else box(x - 0.2, x + 0.2, g - 0.4, g + h, z - len / 2, z + len / 2, 'concrete', color);
}
function nest(x, z, o) { struct({ kind: 'sandbags' }, () => nest0(x, z, o)); }
function nest0(x, z, o) {
  const sides = [[0, -1.6, 3.4, 0.6], [-1.6, 0, 0.6, 3.4], [1.6, 0, 0.6, 3.4], [0, 1.6, 3.4, 0.6]].filter((_, j) => j !== o);
  for (const [dx, dz, w, d] of sides) box(x + dx - w / 2, x + dx + w / 2, heightAt(x + dx, z + dz) - 0.3, heightAt(x + dx, z + dz) + 1.0, z + dz - d / 2, z + dz + d / 2, 'sand', SAND);
}
function car(x, z, along, i) { struct({ kind: 'car' }, () => car0(x, z, along, i)); }
function car0(x, z, along, i) {
  const g = heightAt(x, z), w = along ? 4.2 : 1.8, d = along ? 1.8 : 4.2;
  box(x - w / 2, x + w / 2, g - 0.2, g + 1.0, z - d / 2, z + d / 2, 'steel', [0x6a4a3a, 0x4a5258, 0x6a6a5a, 0x7a2e26][i % 4]);
  box(x - (along ? 1.0 : 0.8), x + (along ? 1.0 : 0.8), g + 1.0, g + 1.6, z - (along ? 0.8 : 1.0), z + (along ? 0.8 : 1.0), 'steel', 0x3a3a36, { noClimb: true });
}
function fence(x0, z0, x1, z1) { struct({ kind: 'fence' }, () => fence0(x0, z0, x1, z1)); }
function fence0(x0, z0, x1, z1) {
  const L = Math.hypot(x1 - x0, z1 - z0), n = Math.floor(L / 3);
  for (let i = 0; i < n; i++) { if (i % 6 === 3) continue; const t = (i + 0.5) / n, x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t; if (roadDist(x, z) < 2.5) continue; Math.abs(x1 - x0) > Math.abs(z1 - z0) ? gbox(x, z, 3.0, 0.1, 1.1, 'wood', DWOOD) : gbox(x, z, 0.1, 3.0, 1.1, 'wood', DWOOD); }
}
function hayRow(x, z, n) { struct({ kind: 'hay' }, () => { for (let i = 0; i < n; i++) gbox(x, z + i * 1.3, 1.2, 1.2, 1.1, 'hay', 0xc8a85a); }); }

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
    spot('radar', s.x, s.z, s.n);
  } else if (s.kind === 'village' || s.kind === 'town') {
    // a main street with houses either side, a cross street, walls and gardens
    const n = s.kind === 'village' ? 9 : 7;
    roads.push({ ax: s.x - 180, az: s.z, bx: s.x + 180, bz: s.z, w: 4 }, { ax: s.x, az: s.z - 160, bx: s.x, bz: s.z + 160, w: 3.5 });
    if (HUGE) s.ends = [{ x: s.x - 180, z: s.z }, { x: s.x + 180, z: s.z }, { x: s.x, z: s.z - 160 }, { x: s.x, z: s.z + 160 }];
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
  } else if (s.kind === 'port') {
    // Korvan Port: quay and piers on the sea to the west, cranes and containers, warehouses, then a grid of city blocks
    const qx = z => seaX(z) + 34;
    for (let z = s.z - 260; z < s.z + 260; z += 4) { const x = qx(z), g = Math.max(2.6, heightAt(x + 6, z)); box(x - 6, x + 4, -6, g + 0.1, z - 2, z + 2, 'concrete', CONC, { noClimb: true }); }
    for (const pz of [s.z - 150, s.z - 20, s.z + 120]) {
      const x0 = qx(pz) - 6;
      for (let dx = 0; dx < 110; dx += 2) box(x0 - dx - 2, x0 - dx, 1.0, 1.4, pz - 3, pz + 3, 'wood', WOOD);
      for (let dx = 0; dx < 110; dx += 6) for (const sz of [-2.8, 2.8]) box(x0 - dx - 1.2, x0 - dx - 0.8, -7, 1.0, pz + sz - 0.2, pz + sz + 0.2, 'wood', DWOOD, { noClimb: true });
      spot('boat', x0 - 90, pz, s.n + ' pier');
    }
    for (const cz of [s.z - 90, s.z + 60]) { const cx = qx(cz) + 8, cg = heightAt(cx, cz);
      for (const [dx, dz] of [[-3, -3], [3, -3], [-3, 3], [3, 3]]) box(cx + dx - 0.3, cx + dx + 0.3, cg - 0.3, cg + 16, cz + dz - 0.3, cz + dz + 0.3, 'steel', 0xc8a030, { noClimb: true });
      box(cx - 26, cx + 8, cg + 16, cg + 18, cz - 4, cz + 4, 'steel', 0xc8a030, { noClimb: true }); }
    for (let i = 0; i < 24; i++) { const z = s.z - 200 + (i % 8) * 7, x = qx(z) + 22 + Math.floor(i / 8) * 8; container(x, z, false, [RUST, 0x3e5a6e, 0x5a6a3e, 0x7a6a3a][i % 4]); if (i % 3 === 0) box(x - 1.2, x + 1.2, heightAt(x, z) + 2.6, heightAt(x, z) + 5.2, z - 3, z + 3, 'steel', [0x6a2e26, 0x2e4a5e][i % 2]); }
    for (let i = 0; i < 4; i++) { const z = s.z - 30 + i * 60, x = qx(z) + 62; warehouse(x, z, 30, 16, 20 + i); }
    const ox = qx(s.z + 200) + 40; house(ox, s.z + 200, 16, 11, 501, true); spot('intel', ox, s.z + 200, 'Harbour Office');
    // city blocks: streets every 70 m, houses round each block
    const cx0 = qx(s.z) + 110, cx1 = s.x + 300;
    for (let x = cx0; x <= cx1; x += 70) roads.push({ ax: x, az: s.z - 300, bx: x, bz: s.z + 300, w: 3.5 });
    for (let z = s.z - 280; z <= s.z + 280; z += 70) roads.push({ ax: cx0 - 60, az: z, bx: cx1, bz: z, w: 3.5 });
    let seed = 600;
    for (let bx = cx0 + 35; bx < cx1; bx += 70) for (let bz = s.z - 245; bz < s.z + 280; bz += 70) {
      for (const [dx, dz] of [[-17, -17], [5, -17], [-17, 5], [5, 5], [-17, 22], [22, -17]]) {
        if (r() < 0.2) continue;
        const x = bx + dx + 6, z = bz + dz + 4; if (heightAt(x, z) < WATER + 1.2) continue;
        if (house(x, z, 9 + r() * 4, 8 + r() * 3, seed++, r() < 0.8) && r() < 0.12) goals.push({ x, z });
      }
      if (r() < 0.35) car(bx - 30, bz + 30, true, seed);
    }
    goals.push(at(-150, 0), at(0, 150), at(0, -150), at(150, 0));
  } else if (s.kind === 'depot') {
    // fuel depot: big tanks behind a wall, a pump house, tanker trucks
    const tanks = [[-40, -30, 9], [-10, -30, 9], [20, -30, 9], [-40, 5, 7], [-14, 5, 7], [30, 20, 6]];
    for (const [dx, dz, rr] of tanks) { const x = s.x + dx, z = s.z + dz, g = heightAt(x, z); addCyl({ x, z, r: rr, y0: g - 1, y1: g + 9, mat: 'steel' }); props.push({ cyl: { x, z, r: rr, y: g, h: 9 }, color: 0xb8bcb4, mat: 'steel' }); }
    for (let i = 0; i < 5; i++) { const x = s.x - 50 + i * 20, z = s.z - 12; box(x - 9, x + 9, heightAt(x, z) + 0.8, heightAt(x, z) + 1.3, z - 0.3, z + 0.3, 'steel', 0x7a6a40, { noClimb: true }); }
    warehouse(s.x + 55, s.z - 30, 18, 12, 30); house(s.x + 55, s.z + 25, 10, 8, 510, true);
    for (let k = 0; k < 3; k++) { car(s.x + 10 + k * 12, s.z + 45, true, 1); container(s.x + 10 + k * 12, s.z + 49, true, 0xb8a040); }
    wall(s.x, s.z - 75, 160, 2.4, true, CONC); wall(s.x, s.z + 75, 160, 2.4, true, CONC); wall(s.x - 80, s.z, 150, 2.4, false, CONC); wall(s.x + 80, s.z - 40, 70, 2.4, false, CONC); wall(s.x + 80, s.z + 48, 54, 2.4, false, CONC);
    nest(s.x - 70, s.z - 65, 0); nest(s.x + 70, s.z + 65, 3);
    spot('fuel', s.x - 15, s.z - 12, s.n);
    goals.push(at(-25, -30), at(55, -30), at(55, 25), at(-27, 5));
  } else if (s.kind === 'airfield') {
    // runway and taxiway (drawn on the flattened strip), hangars, tower, fuel, revetments
    const A = AIRSTRIP, ay = A.h + 0.04;
    vbox(A.x0, A.x1, ay - 0.3, ay, A.z - 22, A.z + 22, 0x4a4a48, 'concrete');
    for (let x = A.x0 + 30; x < A.x1 - 30; x += 50) vbox(x, x + 24, ay, ay + 0.02, A.z - 0.6, A.z + 0.6, 0xd8d4c8, 'concrete');
    vbox(A.x0 + 300, A.x1 - 300, ay - 0.3, ay, A.z + 50, A.z + 62, 0x55554f, 'concrete');
    for (const x of [A.x0 + 300, (A.x0 + A.x1) / 2, A.x1 - 300]) vbox(x - 6, x + 6, ay - 0.3, ay, A.z + 22, A.z + 56, 0x55554f, 'concrete');
    for (let i = 0; i < 3; i++) { const x = s.x - 260 + i * 130, z = A.z + 110; warehouse(x, z, 40, 28, 40 + i); spot('hangar', x, z, 'Hangar ' + (i + 1)); }
    const tx = s.x + 200, tz = A.z + 100, tg = heightAt(tx, tz);
    for (const [dx, dz] of [[-3, -3], [3, -3], [-3, 3], [3, 3]]) box(tx + dx - 0.4, tx + dx + 0.4, tg - 0.3, tg + 12, tz + dz - 0.4, tz + dz + 0.4, 'concrete', CONC);
    box(tx - 3.5, tx + 3.5, tg + 12, tg + 12.3, tz - 3.5, tz + 3.5, 'concrete', CONC);
    box(tx - 4, tx + 4, tg + 15, tg + 15.4, tz - 4, tz + 4, 'concrete', 0x5e5a52, { noClimb: true });
    for (const [dx, dz] of [[-3.8, -3.8], [3.8, -3.8], [-3.8, 3.8], [3.8, 3.8]]) box(tx + dx - 0.15, tx + dx + 0.15, tg + 12.3, tg + 15, tz + dz - 0.15, tz + dz + 0.15, 'steel', STEEL, { noClimb: true });
    house(tx + 16, tz + 4, 12, 9, 520, true); spot('intel', tx, tz, 'Control Tower');
    for (let k = 0; k < 3; k++) { const x = s.x + 300 + k * 18, z = A.z + 150, g = heightAt(x, z); addCyl({ x, z, r: 5, y0: g - 1, y1: g + 6, mat: 'steel' }); props.push({ cyl: { x, z, r: 5, y: g, h: 6 }, color: 0xa8aca4, mat: 'steel' }); }
    spot('fuel', s.x + 318, A.z + 150, 'Airfield fuel');
    for (let k = 0; k < 4; k++) { const x = s.x - 420 + k * 60, z = A.z - 90; for (const [dx, dz, w, d] of [[0, -14, 22, 2], [-11, 0, 2, 28], [11, 0, 2, 28]]) box(x + dx - w / 2, x + dx + w / 2, heightAt(x + dx, z + dz) - 0.3, heightAt(x + dx, z + dz) + 3.2, z + dz - d / 2, z + dz + d / 2, 'sand', SAND); spot('aircraft', x, z, 'Revetment ' + (k + 1)); }
    nest(s.x - 60, A.z + 70, 0); nest(s.x + 120, A.z - 50, 2); nest(s.x + 400, A.z + 80, 1);
    for (const [dx, dz] of [[-80, 80], [380, 120]]) { const x = s.x + dx, z = A.z + dz; addCyl({ x, z, r: 2.2, y0: heightAt(x, z) - 1, y1: heightAt(x, z) + 1.4, mat: 'sand' }); props.push({ cyl: { x, z, r: 2.2, y: heightAt(x, z), h: 1.4 }, color: SAND, mat: 'sand' }); }
    roads.push({ ax: s.x - 300, az: A.z + 140, bx: s.x + 380, bz: A.z + 140, w: 3 });
    goals.push({ x: s.x - 260, z: A.z + 110 }, { x: s.x - 130, z: A.z + 110 }, { x: tx, z: tz }, { x: s.x + 318, z: A.z + 150 }, { x: s.x - 330, z: A.z - 90 });
  } else if (s.kind === 'artillery') {
    // four guns in sandbag pits, an ammo dump and a command bunker
    for (let k = 0; k < 4; k++) {
      const x = s.x - 45 + k * 30, z = s.z + (k % 2 ? 10 : -10), g = heightAt(x, z);
      for (const [dx, dz, w, d] of [[0, -4.5, 9, 1], [0, 4.5, 9, 1], [-4.5, 0, 1, 9]]) box(x + dx - w / 2, x + dx + w / 2, g - 0.3, g + 1.3, z + dz - d / 2, z + dz + d / 2, 'sand', SAND);
      box(x - 1.2, x + 1.2, g, g + 1.1, z - 1, z + 1, 'steel', OLIVE); box(x + 1, x + 5.5, g + 1.0, g + 1.35, z - 0.18, z + 0.18, 'steel', 0x3e4232, { noClimb: true });
      for (const sz of [-1.2, 1.2]) box(x - 3.5, x - 0.5, g, g + 0.3, z + sz - 0.15, z + sz + 0.15, 'steel', 0x3e4232, { noClimb: true });
      gbox(x - 3, z + 3, 1.2, 0.8, 0.6, 'wood', OLIVE);
      spot('artillery', x, z, `${s.n} gun ${k + 1}`, { site: s.n });
    }
    for (let i = 0; i < 6; i++) gbox(s.x - 20 + (i % 3) * 1.6, s.z + 35 + Math.floor(i / 3) * 1.2, 1.4, 1.0, 0.9, 'wood', OLIVE);
    gbox(s.x + 30, s.z + 35, 9, 7, 2.4, 'concrete', CONC); nest(s.x - 55, s.z + 30, 1); nest(s.x + 60, s.z - 25, 3);
    goals.push(at(-45, -10), at(15, 10), at(30, 35));
  } else if (s.kind === 'aa') {
    // two anti-air guns and a radar trailer
    for (const [dx, dz] of [[-22, 0], [22, 6]]) {
      const x = s.x + dx, z = s.z + dz, g = heightAt(x, z);
      addCyl({ x, z, r: 4, y0: g - 1, y1: g + 1.2, mat: 'sand' }); props.push({ cyl: { x, z, r: 4, y: g, h: 1.2 }, color: SAND, mat: 'sand' });
      box(x - 1, x + 1, g + 1.2, g + 2.2, z - 1, z + 1, 'steel', OLIVE, { noClimb: true });
      for (const sz of [-0.45, 0.45]) box(x - 0.1, x + 3.6, g + 2.0, g + 2.25, z + sz - 0.1, z + sz + 0.1, 'steel', 0x3e4232, { noClimb: true });
      spot('aa', x, z, `${s.n} gun`, { site: s.n });
    }
    const x = s.x, z = s.z - 22, g = heightAt(x, z);
    box(x - 4, x + 4, g, g + 1.6, z - 1.5, z + 1.5, 'steel', OLIVE); box(x - 0.2, x + 0.2, g + 1.6, g + 4, z - 0.2, z + 0.2, 'steel', STEEL, { noClimb: true });
    box(x - 2.4, x + 2.4, g + 4, g + 5.6, z - 0.15, z + 0.15, 'steel', 0x9aa0a0, { noClimb: true });
    spot('radar', x, z, `${s.n} radar`);
    container(s.x + 5, s.z + 28, true, 0x5a6a3e); nest(s.x - 40, s.z + 25, 0); nest(s.x + 40, s.z - 25, 2);
    goals.push(at(-22, 0), at(22, 6), at(0, -22));
  } else if (s.kind === 'comms') {
    // a tall lattice mast with a hut and a fence
    const g = heightAt(s.x, s.z);
    for (const [dx, dz] of [[-2.5, -2.5], [2.5, -2.5], [-2.5, 2.5], [2.5, 2.5]]) box(s.x + dx - 0.18, s.x + dx + 0.18, g - 0.5, g + 38, s.z + dz - 0.18, s.z + dz + 0.18, 'steel', 0xa04030, { noClimb: true });
    for (let k = 1; k < 10; k++) box(s.x - 2.7, s.x + 2.7, g + k * 4, g + k * 4 + 0.15, s.z - 2.7, s.z + 2.7, 'steel', k % 2 ? 0xd8d4c8 : 0xa04030, { noClimb: true });
    box(s.x - 0.2, s.x + 0.2, g + 38, g + 44, s.z - 0.2, s.z + 0.2, 'steel', 0x8a8e90, { noClimb: true });
    house(s.x + 14, s.z + 8, 7, 6, 530, true); container(s.x - 14, s.z + 10, true, 0x3e5a6e);
    fence(s.x - 30, s.z - 30, s.x + 30, s.z - 30); fence(s.x - 30, s.z + 30, s.x + 30, s.z + 30); fence(s.x - 30, s.z - 30, s.x - 30, s.z + 30);
    spot('comms', s.x, s.z, s.n);
    goals.push(at(14, 8), at(-14, 10));
  } else if (s.kind === 'crash') {
    // a downed transport: broken fuselage, a wing, the tail, debris
    const g = heightAt(s.x, s.z), c = 0x6a7068;
    box(s.x - 12, s.x + 4, g - 0.5, g + 3.2, s.z - 1.8, s.z + 1.8, 'steel', c); box(s.x + 7, s.x + 15, g - 0.8, g + 2.6, s.z + 1, s.z + 4.2, 'steel', c);
    box(s.x - 4, s.x + 2, g - 0.3, g + 0.4, s.z + 2, s.z + 16, 'steel', 0x5a605a); box(s.x - 30, s.x - 22, g - 0.3, g + 3.5, s.z - 8, s.z - 7.4, 'steel', c);
    for (let k = 0; k < 10; k++) { const a = r() * 6.28, d = 8 + r() * 30; gbox(s.x + Math.cos(a) * d, s.z + Math.sin(a) * d, 0.6 + r() * 1.5, 0.6 + r() * 1.5, 0.2 + r() * 0.6, 'steel', 0x3a3a36); }
    spot('crash', s.x - 4, s.z, s.n); spot('blackbox', s.x - 26, s.z - 6, s.n); spot('pilot', s.x + 18, s.z - 14, s.n);
    nest(s.x + 30, s.z + 20, 2);
    goals.push(at(0, 0), at(-26, -6));
  } else if (s.kind === 'villa') {
    // a walled compound: big house, guest house, garage, guard posts
    house(s.x, s.z - 5, 17, 12, 540, true); house(s.x + 26, s.z + 18, 9, 8, 541, true); warehouse(s.x - 24, s.z + 20, 12, 9, 50);
    wall(s.x, s.z - 40, 80, 2.6, true, 0xc2b8a0); wall(s.x - 25, s.z + 40, 30, 2.6, true, 0xc2b8a0); wall(s.x + 25, s.z + 40, 30, 2.6, true, 0xc2b8a0);
    wall(s.x - 40, s.z, 80, 2.6, false, 0xc2b8a0); wall(s.x + 40, s.z, 80, 2.6, false, 0xc2b8a0);
    car(s.x + 4, s.z + 22, true, 3); car(s.x - 6, s.z + 28, true, 2); nest(s.x - 34, s.z - 34, 0); nest(s.x + 34, s.z + 34, 3);
    roads.push({ ax: s.x, az: s.z + 40, bx: s.x, bz: s.z + 90, w: 2.5 });
    spot('officer', s.x, s.z - 5, s.n); spot('intel', s.x, s.z - 5, s.n); spot('hostage', s.x + 26, s.z + 18, s.n);
    goals.push(at(0, -5), at(26, 18), at(-24, 20));
  } else if (s.kind === 'motorpool') {
    // a fenced vehicle yard with garages
    warehouse(s.x - 30, s.z - 20, 24, 14, 60); warehouse(s.x + 10, s.z - 20, 24, 14, 61);
    for (let k = 0; k < 4; k++) { car(s.x - 40 + k * 14, s.z + 20, false, k); }
    for (let k = 0; k < 3; k++) container(s.x + 45, s.z - 20 + k * 3, true, k % 2 ? RUST : 0x5a6a3e);
    const x = s.x + 50, z = s.z + 25, g = heightAt(x, z); addCyl({ x, z, r: 3.5, y0: g - 1, y1: g + 5, mat: 'steel' }); props.push({ cyl: { x, z, r: 3.5, y: g, h: 5 }, color: 0xa8aca4, mat: 'steel' });
    fence(s.x - 70, s.z - 50, s.x + 70, s.z - 50); fence(s.x - 70, s.z + 50, s.x + 70, s.z + 50); fence(s.x - 70, s.z - 50, s.x - 70, s.z + 50); fence(s.x + 70, s.z - 50, s.x + 70, s.z + 50);
    nest(s.x, s.z + 45, 3);
    spot('vehicle', s.x - 20, s.z + 20, s.n);
    goals.push(at(-30, -20), at(10, -20), at(-20, 20));
  } else if (s.kind === 'cache') {
    // an earth-covered ordnance bunker and crates
    const g = heightAt(s.x, s.z);
    box(s.x - 10, s.x + 10, g - 0.5, g + 0.4, s.z - 7, s.z + 7, 'concrete', CONC);
    for (const sz of [-1, 1]) box(s.x - 10, s.x + 10, g, g + 3.2, s.z + sz * 6.6 - 0.4, s.z + sz * 6.6 + 0.4, 'concrete', CONC);
    box(s.x + 9.6, s.x + 10.4, g, g + 3.2, s.z - 7, s.z + 7, 'concrete', CONC);
    box(s.x - 10.4, s.x - 9.6, g, g + 3.2, s.z - 7, s.z - 1.5, 'concrete', CONC); box(s.x - 10.4, s.x - 9.6, g, g + 3.2, s.z + 1.5, s.z + 7, 'concrete', CONC);
    box(s.x - 11, s.x + 11, g + 3.2, g + 4.2, s.z - 8, s.z + 8, 'sand', 0x7a6a4a, { noClimb: true });
    for (let i = 0; i < 8; i++) gbox(s.x - 6 + (i % 4) * 3, s.z - 3 + Math.floor(i / 4) * 5, 1.4, 1.0, 0.9, 'wood', OLIVE, { y: g + 0.4 });
    nest(s.x - 30, s.z, 1); nest(s.x + 26, s.z + 22, 0);
    spot('bomb', s.x, s.z, s.n);
    goals.push(at(0, 0), at(-30, 0));
  } else if (s.kind === 'works') {
    warehouse(s.x - 25, s.z + 10, 26, 14, 6); warehouse(s.x + 25, s.z + 30, 20, 12, 7); warehouse(s.x + 10, s.z - 40, 18, 10, 8);
    for (let i = 0; i < 8; i++) container(s.x - 70 + (i % 4) * 7, s.z - 30 + Math.floor(i / 4) * 3, false, [RUST, 0x3e5a6e, 0x5a6a3e, 0x7a6a3a][i % 4]);
    for (let i = 0; i < 3; i++) { const x = s.x + 60 + i * 10, z = s.z - 10, g = heightAt(x, z); addCyl({ x, z, r: 3.5, y0: g - 1, y1: g + 7, mat: 'steel' }); props.push({ cyl: { x, z, r: 3.5, y: g, h: 7 }, color: 0x9aa0a0, mat: 'steel' }); }
    wall(s.x, s.z + 70, 80, 2.2, true, CONC); wall(s.x - 40, s.z + 40, 60, 2.2, false, CONC);
    nest(s.x - 10, s.z + 50, 3); car(s.x + 40, s.z + 5, false, 2); car(s.x - 50, s.z + 55, true, 3);
    goals.push(at(-25, 10), at(25, 30), at(10, -40), at(-60, -25));
  }
  // sandbag nests and cover scattered around each objective (not in the city's streets)
  if (s.kind !== 'city') for (let k = 0; k < 4; k++) { const a = r() * 6.28, d = 30 + r() * 40; const x = s.x + Math.cos(a) * d, z = s.z + Math.sin(a) * d; if (!isClear(x, z, 2) && heightAt(x, z) > WATER + 0.5) { nest(x, z, (r() * 4) | 0); addClear({ x, z, r: 4 }); } }
}

function buildFarms(r) {
  // farms dotted across the valley, away from objectives
  let made = 0;
  for (let k = 0; k < (HUGE ? 12000 : BIG ? 4000 : 2400) && made < (HUGE ? 320 : BIG ? 210 : 150); k++) {
    const x = (r() * 2 - 1) * (PLAYX - 100), z = (r() * 2 - 1) * (PLAYZ - 100);
    if (HUGE && townEdge(x, z) > -250) continue;
    if ([...SITES.points, ...(SITES.ops || [])].some(s => Math.hypot(s.x - x, s.z - z) < s.r + 120) || TOWNS.some(t => Math.hypot(t.x - x, t.z - z) < 260) || isClear(x, z, 40) || riverDist(x, z) < 50 || onLane(x, z, 60) || inSea(x, z) || heightAt(x, z) < WATER + 1.5 || nearField(x, z, 150)) continue;
    if (normalAt(x, z).y < 0.9 || (BIG && roadDist(x, z) < 30)) continue;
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
// after the roads are levelled: small things standing near them (posts, fences, sandbags, parked cars) are moved up or
// down with the ground, so nothing floats or sinks
function reseat(before, solid) {
  const old = (x, z) => { let fx = (x - X0) / STEP, fz = (z - Z0) / STEP; fx = Math.min(NX - 1.0001, Math.max(0, fx)); fz = Math.min(NZ - 1.0001, Math.max(0, fz));
    const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, k = i + j * NX; return (before[k] * (1 - u) + before[k + 1] * u) * (1 - v) + (before[k + NX] * (1 - u) + before[k + NX + 1] * u) * v; };
  const moved = new Map();
  for (const o of [...boxes, ...cyls]) {
    if (solid(o) || o.deck || o.city) continue;
    const x = o.kind === 'cyl' ? o.x : (o.x0 + o.x1) / 2, z = o.kind === 'cyl' ? o.z : (o.z0 + o.z1) / 2, d = heightAt(x, z) - old(x, z);
    if (Math.abs(d) < 0.05) continue;
    o.y0 += d; o.y1 += d; moved.set(o, d);
  }
  if (!moved.size) return;
  const cm = new Map(); for (const [o, d] of moved) if (o.kind === 'cyl') cm.set(o.x + ',' + o.z, d);
  for (const p of props) if (p.cyl) { const d = cm.get(p.cyl.x + ',' + p.cyl.z); if (d) p.cyl.y += d; }
  for (const t of targets) { const d = moved.get(t.box); if (d) t.y += d; }
}
// Calder Basin: a road that only passes a village or objective (it isn't going there) is bent round it, so it doesn't
// run through gardens and houses
function keepOut() {
  const ns = [...TOWNS.filter(t => t.ends).map(t => ({ x: t.x, z: t.z, K: 185, ps: t.ends })), ...[...SITES.points, ...(SITES.ops || [])].filter(s => s.kind !== 'city').map(s => ({ x: s.x, z: s.z, K: s.kind === 'village' || s.kind === 'town' ? 205 : s.r + 20, ps: s.ends || PORTS.get(s) || [] }))];
  for (let pass = 0; pass < 3; pass++) for (const rd of [...roads]) {
    if (rd.city || rd.bridge) continue;
    const dx = rd.bx - rd.ax, dz = rd.bz - rd.az, L2 = dx * dx + dz * dz || 1;
    for (const n of ns) {
      const att = (x, z) => n.ps.some(p => Math.hypot(p.x - x, p.z - z) < 50);
      if (att(rd.ax, rd.az) || att(rd.bx, rd.bz)) continue;
      // a bend of the road that landed inside: move it out (both pieces that meet there follow)
      const inside = e => Math.hypot(rd[e + 'x'] - n.x, rd[e + 'z'] - n.z) < n.K + rd.w + 4;
      if (inside('a') && inside('b')) continue; // the place's own lane
      for (const e of ['a', 'b']) { const x = rd[e + 'x'], z = rd[e + 'z'], d = Math.hypot(x - n.x, z - n.z); if (d >= n.K + rd.w + 4) continue;
        const nx = n.x + (x - n.x) / (d || 1) * (n.K + 45), nz = n.z + (z - n.z) / (d || 1) * (n.K + 45);
        for (const q of roads) { if (q.ax === x && q.az === z) { q.ax = nx; q.az = nz; } if (q.bx === x && q.bz === z) { q.bx = nx; q.bz = nz; } } }
      const t = Math.max(0, Math.min(1, ((n.x - rd.ax) * dx + (n.z - rd.az) * dz) / L2)), qx = rd.ax + dx * t, qz = rd.az + dz * t, d = Math.hypot(qx - n.x, qz - n.z);
      if (d >= n.K + rd.w + 4) continue;
      // out to the side the road was already passing on, a little past the edge
      const ux = d > 1 ? (qx - n.x) / d : -dz / Math.sqrt(L2), uz = d > 1 ? (qz - n.z) / d : dx / Math.sqrt(L2), k = n.K + 45;
      const p = { x: n.x + ux * k, z: n.z + uz * k }, b = { x: rd.bx, z: rd.bz };
      rd.bx = p.x; rd.bz = p.z; roads.push({ ax: p.x, az: p.z, bx: b.x, bz: b.z, w: rd.w });
      break;
    }
  }
}
// Calder Basin: the firing range sits on a raised strip; a road that would cross it goes round the nearer end instead
function detourRange() {
  const zh = RANGE.half + RANGE.blend + 10, inR = (x, z) => x > RANGE.x0 - 70 && x < RANGE.x1 + 70 && Math.abs(z - RANGE.z) < zh;
  for (const rd of [...roads]) {
    if (rd.city || rd.bridge || Math.sign(rd.az - RANGE.z) === Math.sign(rd.bz - RANGE.z)) continue;
    const t = (RANGE.z - rd.az) / (rd.bz - rd.az), x = rd.ax + (rd.bx - rd.ax) * t;
    if (!inR(x, RANGE.z)) continue;
    const ex = x - RANGE.x0 < RANGE.x1 - x ? RANGE.x0 - 110 : RANGE.x1 + 110, s0 = Math.sign(rd.az - RANGE.z);
    const p1 = { x: ex, z: RANGE.z + s0 * zh }, p2 = { x: ex, z: RANGE.z - s0 * zh }, b = { x: rd.bx, z: rd.bz };
    rd.bx = p1.x; rd.bz = p1.z;
    roads.push({ ax: p1.x, az: p1.z, bx: p2.x, bz: p2.z, w: rd.w }, { ax: p2.x, az: p2.z, bx: b.x, bz: b.z, w: rd.w });
  }
}
// Calder Basin: take loose obstacles (parked cars, crates, sandbags, fences, posts) off the country roads, so no road is
// blocked by something that was placed on it. Buildings are kept; roads are laid so that they don't run into them.
const CLEARED = { loose: 0, kept: [] };
const LOOSE = new Set(['car', 'hay', 'sandbags']), OPENABLE = new Set(['fence', 'wall']);
function clearRoads() {
  const hit = new Set();
  for (const r of roads) {
    if (r.bridge || r.city) continue;
    const dx = r.bx - r.ax, dz = r.bz - r.az, L2 = dx * dx + dz * dz || 1, pad = r.w + 1.4;
    for (const o of [...nearLine(r.ax, r.az, r.bx, r.bz)]) {
      if (hit.has(o) || o.deck || o.city) continue;
      const cx = o.kind === 'cyl' ? o.x : (o.x0 + o.x1) / 2, cz = o.kind === 'cyl' ? o.z : (o.z0 + o.z1) / 2;
      const hx = o.kind === 'cyl' ? o.r : (o.x1 - o.x0) / 2, hz = o.kind === 'cyl' ? o.r : (o.z1 - o.z0) / 2;
      const t = Math.max(0, Math.min(1, ((cx - r.ax) * dx + (cz - r.az) * dz) / L2)), qx = r.ax + dx * t, qz = r.az + dz * t;
      // nearest point of the obstacle to the road's centre line
      const ox = Math.max(cx - hx, Math.min(cx + hx, qx)), oz = Math.max(cz - hz, Math.min(cz + hz, qz));
      if (Math.hypot(ox - qx, oz - qz) > pad || townEdge(cx, cz) > -60) continue;
      if (BRIDGES.some(b => Math.abs(cx - b.x) < 30 && Math.abs(cz - b.z) < (b.half || 40) + 60)) continue;
      if (o.y1 < heightAt(qx, qz) + 0.3) continue;
      hit.add(o);
    }
  }
  // loose things go whole (both boxes of a car), fences and walls get a gap, buildings stay and are counted
  const gone = new Set(), per = new Map();
  for (const o of hit) {
    const b = o.bld;
    if (!b) { gone.add(o); continue; }
    if (LOOSE.has(b.kind)) { for (const p of b.parts) gone.add(p); per.set(b, new Set(b.parts)); }
    else if (OPENABLE.has(b.kind)) { gone.add(o); if (!per.has(b)) per.set(b, new Set()); per.get(b).add(o); }
    else if (!CLEARED.kept.includes(b)) CLEARED.kept.push(b);
  }
  for (const [b, set] of per) bldTrim(b, set);
  for (const o of gone) if (!o.bld) (o.kind === 'cyl' ? removeCyl : removeBox)(o);
  const cylAt = new Set([...gone].filter(o => o.kind === 'cyl').map(o => o.x + ',' + o.z));
  if (gone.size) { let w = 0; for (const p of props) if (!((p.b && gone.has(p.b)) || (p.cyl && cylAt.has(p.cyl.x + ',' + p.cyl.z)))) props[w++] = p; props.length = w; }
  CLEARED.loose = gone.size;
}
export { CLEARED };
function buildBridges() {
  // the old crossings, plus one wherever a road meets a river channel
  for (const [ci, ch] of CHANNELS.entries()) {
    const xs = ci === 0 && MAPID !== 'delta' && !HUGE ? [-1800, -300, 1100, 2300] : [];
    if (ci === 0 && MAPID === 'delta') {
      // fixed crossings on the main river, each joined to the nearest town or objective on both banks
      const nodes = [...SITES.points, ...TOWNS];
      for (const x of [-900, 700, 3400, 4500]) {
        const zr = ch.z(x); xs.push(x);
        for (const sgn of [-1, 1]) {
          const end = { x, z: zr + sgn * 70 }, near = nodes.filter(n => Math.sign(n.z - ch.z(n.x)) === sgn).sort((a, b) => Math.hypot(a.x - x, a.z - end.z) - Math.hypot(b.x - x, b.z - end.z))[0];
          if (near) windingRoad(end, near, rng(x * 7 + sgn), 2.2);
        }
      }
    }
    const inCh = x => ch.x1 === undefined || x < ch.x1 - 60;
    // Calder Basin: a road that meets the river at a slant is bent so it crosses straight, on its own bridge
    if (HUGE) for (const rd of [...roads]) {
      if (rd.bridge || rd.city) continue;
      const s0 = Math.sign(rd.az - ch.z(rd.ax)), s1 = Math.sign(rd.bz - ch.z(rd.bx)); if (s0 === s1) continue;
      let lo = 0, hi = 1; for (let k = 0; k < 20; k++) { const m = (lo + hi) / 2, x = rd.ax + (rd.bx - rd.ax) * m, z = rd.az + (rd.bz - rd.az) * m; if (Math.sign(z - ch.z(x)) === s0) lo = m; else hi = m; }
      const x = Math.round(rd.ax + (rd.bx - rd.ax) * lo), zr = ch.z(x), off = Math.round(18 * ch.w * 1.15) + 45;
      const p1 = { x, z: zr + s0 * off }, p2 = { x, z: zr - s0 * off }, b = { x: rd.bx, z: rd.bz };
      rd.bx = p1.x; rd.bz = p1.z;
      roads.push({ ax: p1.x, az: p1.z, bx: p2.x, bz: p2.z, w: rd.w }, { ax: p2.x, az: p2.z, bx: b.x, bz: b.z, w: rd.w });
    }
    for (const rd of [...roads]) {
      if (rd.bridge || (HUGE && rd.city)) continue;
      const s0 = Math.sign(rd.az - ch.z(rd.ax)), s1 = Math.sign(rd.bz - ch.z(rd.bx));
      if (s0 === s1 || Math.abs(rd.bx - rd.ax) > Math.abs(rd.bz - rd.az) * (BIG ? 4 : 1.5)) continue;
      let lo = 0, hi = 1; for (let k = 0; k < 20; k++) { const m = (lo + hi) / 2, x = rd.ax + (rd.bx - rd.ax) * m, z = rd.az + (rd.bz - rd.az) * m; if (Math.sign(z - ch.z(x)) === s0) lo = m; else hi = m; }
      const x = Math.round(rd.ax + (rd.bx - rd.ax) * lo);
      if (inCh(x) && (HUGE ? !xs.includes(x) : xs.every(o => Math.abs(o - x) > 150))) xs.push(x);
    }
    const half = Math.round(18 * (MAPID === 'delta' || HUGE ? ch.w * 1.15 : 1)), w = (MAPID === 'delta' || HUGE) && ci === 0 ? 3 : 2;
    for (const x of xs) {
      const zr = ch.z(x); if (Math.abs(zr) > PLAYZ || inSea(x, zr) || !inCh(x)) continue;
      // the deck sits level above the water; past each bank it ramps down 12 cm a metre until it meets the ground, so
      // a 4x4 can drive straight on (each step is lower than a wheel can climb)
      const cm = (MAPID === 'delta' || HUGE) && ci === 0, mat = cm ? 'concrete' : 'wood', col = cm ? CONC : WOOD;
      const gnd = z => Math.max(heightAt(x - w, z), heightAt(x + w, z), heightAt(x, z));
      const deckH = Math.max(2.3, gnd(zr - half), gnd(zr + half)) + 0.08;
      for (let dz = -half; dz < half; dz += 1) { const z = zr + dz + 0.5; box(x - w, x + w, deckH - 0.3, deckH, z - 0.5, z + 0.5, mat, col); }
      for (const sgn of [-1, 1]) for (let k = 0; k < 40; k++) {
        const z = zr + sgn * (half + k + 0.5), g = gnd(z), top = deckH - (k + 1) * 0.12;
        if (top <= g + 0.04) break;
        box(x - w, x + w, Math.min(g - 0.4, top - 0.3), top, z - 0.5, z + 0.5, mat, col);
      }
      for (const s of [-1, 1]) box(x + s * (w - 0.05) - 0.08, x + s * (w - 0.05) + 0.08, deckH, deckH + 1, zr - half + 6, zr + half - 6, 'wood', DWOOD, { noClimb: true });
      if (MAPID === 'delta') for (const dz of [-half * 0.5, 0, half * 0.5]) box(x - w + 0.3, x + w - 0.3, -6, deckH - 0.3, zr + dz - 0.6, zr + dz + 0.6, 'concrete', CONC, { noClimb: true });
      roads.push({ ax: x, az: zr - half - 42, bx: x, bz: zr + half + 42, w, bridge: true });
      BRIDGES.push({ x, z: zr, half, w });
      spot('bridge', x, zr, 'Bridge');
    }
  }
}

// ---------- vegetation: dense woods with brushy edges, open fields between
export const forest = (x, z) => fbm(x * 0.0024 + 40, z * 0.0024 - 12, 4) + fbm(x * 0.012, z * 0.012, 2) * 0.25;
function treeOk(x, z, h) {
  return h > WATER + 1.2 && riverDist(x, z) > 16 && !inCrater(x, z) && !onLane(x, z, 26) && !isClear(x, z, 3) && roadDist(x, z) > 2 && normalAt(x, z).y > 0.74 && !paved(x, z) && !(HUGE && townEdge(x, z) > -40);
}
function growForests(r) {
  const LX = PLAYX + 220, LZ = PLAYZ + 220;
  const conifer = MAPID === 'pass' ? 0.6 : MAPID === 'coast' ? -0.45 : MAPID === 'delta' ? -0.25 : 0;
  for (let k = 0; k < (HUGE ? 9000000 : BIG ? 4200000 : 2600000) && trees.length < (HUGE ? 300000 : BIG ? 280000 : MAPID === 'pass' ? 340000 : 260000); k++) {
    const x = (r() * 2 - 1) * LX, z = (r() * 2 - 1) * LZ, f = forest(x, z);
    const edge = Math.abs(x) > PLAYX - 20 || Math.abs(z) > PLAYZ - 20;
    // (the 20 km map has fewer, thicker woods, so its trees don't spread thin over the whole map)
    const dens = HUGE ? (edge ? 0.3 : f > 0.27 ? 0.97 : f > 0.2 ? 0.45 : f > 0.12 ? 0.05 : 0.003) : MAPID === 'pass' ? (edge ? 0.6 : f > 0.1 ? 0.97 : f > 0.02 ? 0.6 : f > -0.06 ? 0.12 : 0.01) : edge ? 0.5 : f > 0.2 ? 0.95 : f > 0.12 ? 0.45 : f > 0.05 ? 0.08 : 0.006; // (Highland Pass: mountain forest over most of it)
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
  for (let k = 0; k < (HUGE ? 6000000 : BIG ? 2600000 : 1500000) && bushes.length < (HUGE ? 150000 : BIG ? 130000 : 120000); k++) {
    const x = (r() * 2 - 1) * (PLAYX + 100), z = (r() * 2 - 1) * (PLAYZ + 100), f = forest(x, z);
    const dens = f > 0.05 && f < 0.24 ? 0.75 : f >= 0.24 ? 0.25 : riverDist(x, z) < 45 ? 0.35 : 0.03;
    if (r() > dens) continue;
    const h = heightAt(x, z); if (h < WATER + 0.4 || inCrater(x, z) || onLane(x, z, 10) || isClear(x, z, -1) || roadDist(x, z) < 1) continue;
    if (normalAt(x, z).y < 0.8 || paved(x, z) || (HUGE && townEdge(x, z) > -40)) continue;
    bushes.push({ x, y: h, z, s: 0.6 + r() * 1.0, rot: r() * 6.28, tint: r() });
  }
}
function hedgerows(r) {
  for (let k = 0; k < (MAPID === 'coast' ? 1600 : MAPID === 'pass' ? 200 : MAPID === 'delta' ? 1300 : HUGE ? 1100 : 750); k++) {
    let x = (r() * 2 - 1) * (PLAYX - 50), z = (r() * 2 - 1) * (PLAYZ - 50);
    const a = r() < 0.5 ? 0 : Math.PI / 2 + (r() - .5) * 0.3, L = 60 + r() * 220, dx = Math.cos(a), dz = Math.sin(a);
    for (let d = 0; d < L; d += 1.4 + r()) {
      const px = x + dx * d, pz = z + dz * d, h = heightAt(px, pz);
      if (h < WATER + 0.4 || isClear(px, pz, 2) || roadDist(px, pz) < 1.5 || onLane(px, pz, 10) || paved(px, pz) || (HUGE && townEdge(px, pz) > -40)) continue;
      bushes.push({ x: px + (r() - .5), y: h, z: pz + (r() - .5), s: 0.9 + r() * 0.7, rot: r() * 6.28, tint: r() });
      if (r() < 0.07 && treeOk(px, pz, h)) { const s = 0.8 + r() * 0.6; trees.push({ x: px, y: h, z: pz, s, rot: r() * 6.28, pine: false, kind: r() < 0.3 ? 'birch' : 'broad', tint: r() }); addCyl({ x: px, z: pz, r: 0.26 * s + 0.06, y0: h - 1, y1: h + 3.6 * s, mat: 'wood', tree: true }); }
    }
  }
}
function scatterRocks(r) {
  for (let k = 0; k < (HUGE ? 2000000 : BIG ? 700000 : 400000) && rocks.length < (HUGE ? 30000 : BIG ? 16000 : 14000); k++) {
    const x = (r() * 2 - 1) * (PLAYX + 150), z = (r() * 2 - 1) * (PLAYZ + 150), h = heightAt(x, z), n = normalAt(x, z);
    const want = inCrater(x, z) ? 0.4 : n.y < 0.85 ? 0.5 : 0.02;
    if (r() > want || h < WATER + 0.3 || onLane(x, z, 8) || isClear(x, z, 2) || roadDist(x, z) < 2 || paved(x, z) || (HUGE && townEdge(x, z) > -40)) continue;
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
