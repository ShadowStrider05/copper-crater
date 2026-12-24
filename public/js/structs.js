// Destructible buildings: which boxes make up each building, how they break, what holds them up, and the rubble.
// Pure JS (no three.js), so it runs in Node too. destruct.js draws the result.
//
// A map registers a building by wrapping the boxes that make it: bldBegin({ kind, fl, floors, hide }); addBox...; bldEnd().
// Nothing changes until something big goes off next to it. Then each of its boxes is cut into pieces about a metre
// across (thin wide boxes, the floors and ceilings, into 2 m tiles), the pieces near the blast lose strength and
// break, and anything that no longer rests on something leading down to the ground falls. A piece far out from the
// nearest support (a long lintel, a ceiling with its walls gone) falls too. When too much of a storey's walls is gone,
// that storey and everything above come down at once. Broken and fallen pieces pile up as rubble, low enough to climb.
//
// Online, only the host decides: each blast is one small event, applied the same way on every computer in the same
// order, so everyone sees the same holes (players joining late get the list of events so far).
import { addBox, removeBox, collideHooks } from './collide.js';
import { heightAt } from './terrain.js';
import { patchNav } from './nav.js';

export const BLD = [];             // every building on the map
export const SOPT = { on: true };  // the host's match setting: buildings break (true) or can't be damaged
export const SH = { onChange: null, onReset: null, onClear: null, onEvent: null, onCrush: null }; // destruct.js (drawing, debris), netgame.js (events), mode.js (crush damage)
const LOG = [];                    // events applied since the match began, in order
let open = null;
const GB = 32, bgrid = new Map(), bk = (i, j) => (i + 4096) * 8192 + (j + 4096);

// ---------- registering buildings while the map is laid out
export function bldBegin(meta = {}) {
  open = { id: BLD.length, kind: meta.kind || 'building', fl: meta.fl ?? null, floors: meta.floors || null, hide: meta.hide || null,
    parts: [], props: [], cells: null, x0: 1e9, x1: -1e9, y0: 1e9, y1: -1e9, z0: 1e9, z1: -1e9 };
  BLD.push(open); return open;
}
export function bldOpen() { return open; }
export function bldEnd() {
  const b = open; open = null; if (!b) return null;
  if (!b.parts.length) { BLD.pop(); return null; }
  for (const p of b.parts) { b.x0 = Math.min(b.x0, p.x0); b.x1 = Math.max(b.x1, p.x1); b.y0 = Math.min(b.y0, p.y0); b.y1 = Math.max(b.y1, p.y1); b.z0 = Math.min(b.z0, p.z0); b.z1 = Math.max(b.z1, p.z1);
    if (b.fl != null && p.y1 <= b.fl + 0.05) p.base = true; }
  for (let i = Math.floor(b.x0 / GB); i <= Math.floor(b.x1 / GB); i++) for (let j = Math.floor(b.z0 / GB); j <= Math.floor(b.z1 / GB); j++) {
    const k = bk(i, j); let a = bgrid.get(k); if (!a) bgrid.set(k, a = []); a.push(b);
  }
  return b;
}
// while the map is laid out: take some of a structure's boxes away again (a parked car or a stretch of fence that ended
// up on a road). Its drawn props that go with those boxes go too; a structure left with nothing is forgotten.
export function bldTrim(b, drop) {
  for (const p of drop) removeBox(p);
  b.parts = b.parts.filter(p => !drop.has(p)); b.props = b.props.filter(p => !(p.b && drop.has(p.b)));
  if (b.parts.length) return;
  b.gone = true; // (nothing has been drawn or broken yet, so there is nothing else to undo)
  for (const a of bgrid.values()) { const k = a.indexOf(b); if (k >= 0) a.splice(k, 1); }
}
// a drawn prop (layout's box/vbox/roof) that belongs to the open building
export function bldProp(p) { if (open) { open.props.push(p); p.bld = open; } }
collideHooks.onAdd = b => { if (open && !b.cell && !b.rubble) { b.bld = open; open.parts.push(b); } };
// the campaign map frees buildings far from everyone: take one out (its pieces, rubble and drawing; the caller takes out
// the boxes it added). Its slot in BLD stays (marked gone) so other buildings keep their numbers.
export function bldDrop(b) {
  if (!b || b.gone) return;
  if (b.cells) { for (const c of b.cells) if (c.alive) removeBox(c.box); for (const t of b.rub.values()) if (t.box) removeBox(t.box); }
  SH.onReset?.(b);
  for (let i = Math.floor(b.x0 / GB); i <= Math.floor(b.x1 / GB); i++) for (let j = Math.floor(b.z0 / GB); j <= Math.floor(b.z1 / GB); j++) {
    const a = bgrid.get(bk(i, j)); if (!a) continue; const k = a.indexOf(b); if (k >= 0) a.splice(k, 1);
  }
  b.cells = null; b.rub = null; b.storeys = null; b.gone = true; b.parts = []; b.props = [];
}
// a new map: forget the old one's buildings (the collision world is cleared separately)
export function clearStructs() { SH.onClear?.(); BLD.length = 0; bgrid.clear(); LOG.length = 0; open = null; }

// ---------- materials
const HP = { concrete: 150, wood: 70, steel: 130, sand: 230, hay: 25, rock: 420, glass: 10 };
const CS = { concrete: 1.25, wood: 1.1, steel: 1.6, sand: 1.0, hay: 1.2, rock: 1.6 };
// how much of a blast each material takes (sandbags soak it up, hay and wood go easily)
const TAKE = { concrete: 1, wood: 1.3, steel: 0.8, sand: 0.6, hay: 2, rock: 0.35 };

// ---------- blasts: the strength and reach against structures, from the blast that hurts people
// R, D: the blast's radius and damage against people; kind: frag | gl | rocket | heat | tbx; hand: a hand grenade
// heavy: 'bomb' (GBU, Mk-82, cluster bomblets) or 'missile' (AGM-65, Hydra, APKWS, AIM-9/120, SAM): they take far more down
export function structPower(R, D, kind, hand, heavy) {
  // a hand grenade: enough to splinter wood and wreck hay, a scorch and a chip on concrete
  if (hand) return { rs: 1.6, s: 70 };
  let rs = Math.max(0.5, 0.15 * R) * (kind === 'heat' ? 0.85 : 1);
  const mul = kind === 'heat' ? 1.3 : kind === 'tbx' ? 1.2 : kind === 'frag' ? 0.8 : kind === 'gl' ? 0.9 : 1;
  // the biggest blasts (bombs, a full ammo truck) bring down whole buildings
  let s = D * mul * (1 + Math.min(0.8, Math.max(0, (R - 20) / 40)));
  if (heavy === 'bomb') { rs *= 2.2; s *= 2.5; } else if (heavy === 'missile') { rs *= 1.8; s *= 2; }
  return { rs, s };
}
// which weapons count as bombs and missiles, by the name the blast carries
export const heavyOf = name => /GBU|Mk-?82|CBU|bomb/i.test(name || '') ? 'bomb' : /AGM|Maverick|Hydra|APKWS|AIM|SAM|missile/i.test(name || '') ? 'missile' : null;
const r2 = v => Math.round(v * 100) / 100, r1 = v => Math.round(v * 10) / 10;
// the host (or an offline game) calls this for every blast; returns what changed, or null
export function structBlast(x, y, z, R, D, kind, hand, wname) {
  if (!SOPT.on) return null;
  const { rs, s } = structPower(R, D, kind, hand, heavyOf(wname));
  if (s < 5) return null;
  const e = [r2(x), r2(y), r2(z), r1(rs), r1(s)];
  if (!anyNear(e)) return null;
  return applyEvent(e, true);
}
// a heavy round (.50 cal, .338) straight into a building's box at (x, y, z): [ 'h', building, piece, damage ]
export function structHit(box, x, y, z, dmg) {
  const b = box?.bld; if (!SOPT.on || !b || box.base || box.rubble || dmg < 1) return null;
  if (!box.cell && (b.cells || dmg < 20)) return null;
  if (!b.cells) materialize(b);
  let c = box.cell; if (!c) { let bd = 1e9; for (const q of b.cells) if (q.part === box && q.alive) { const d = boxDist(q, x, y, z); if (d < bd) { bd = d; c = q; } } }
  if (!c || !c.alive) return null;
  // (with the piece's middle: on the streamed campaign map buildings are numbered in the order each computer loaded them)
  return applyEvent(['h', b.id, c.i, r1(dmg * (TAKE[c.mat] ?? 1)), r1((c.x0 + c.x1) / 2), r1((c.y0 + c.y1) / 2), r1((c.z0 + c.z1) / 2)], true);
}
export function eventLog() { return LOG.slice(); }
export function applyLog(list) { if (Array.isArray(list)) for (const e of list) applyEvent(e, false); }

// is any building close enough to take damage?
function bldNear(x0, z0, x1, z1) {
  const out = new Set();
  for (let i = Math.floor(x0 / GB); i <= Math.floor(x1 / GB); i++) for (let j = Math.floor(z0 / GB); j <= Math.floor(z1 / GB); j++) for (const b of bgrid.get(bk(i, j)) || []) out.add(b);
  return [...out].sort((a, b) => a.id - b.id);
}
const boxDist = (o, x, y, z) => Math.hypot(Math.max(o.x0 - x, 0, x - o.x1), Math.max(o.y0 - y, 0, y - o.y1), Math.max(o.z0 - z, 0, z - o.z1));
// would this blast hurt any building at all? (so harmless blasts aren't recorded or sent)
function anyNear(e) {
  const [x, y, z, rs, s] = e;
  for (const b of bldNear(x - rs, z - rs, x + rs, z + rs)) if (boxDist(b, x, y, z) < rs && (b.cells ? b.cells.some(c => c.alive && hurts(c, x, y, z, rs, s) >= 1) : b.parts.some(p => !p.base && hurts(p, x, y, z, rs, s) > 0.35 * (HP[p.mat] ?? 150)))) return true;
  return false;
}
const hurts = (o, x, y, z, rs, s) => { const d = boxDist(o, x, y, z); return d >= rs ? 0 : s * Math.pow(1 - d / rs, 1.2) * (TAKE[o.mat] ?? 1); };

export function applyEvent(e, local) {
  if (!Array.isArray(e)) return null;
  const out = [];
  if (e[0] === 'fix') {
    const x = +e[1], z = +e[2]; if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
    const b = bldNear(x, z, x, z).find(b => !b.gone && x >= b.x0 - 0.5 && x <= b.x1 + 0.5 && z >= b.z0 - 0.5 && z <= b.z1 + 0.5);
    LOG.push(e); if (local) SH.onEvent?.(e);
    if (b) bldRepair(b); return null;
  }
  if (e[0] === 'h') {
    let b = BLD[e[1] | 0], c = null;
    if (e.length > 4 && !local) {
      // found by where the piece is, not by number
      const x = +e[4], y = +e[5], z = +e[6]; b = null;
      for (const q of bldNear(x, z, x, z)) { if (q.gone || boxDist(q, x, y, z) > 0.3) continue; if (!q.cells) materialize(q); c = q.cells.find(k => k.alive && x >= k.x0 - 0.05 && x <= k.x1 + 0.05 && y >= k.y0 - 0.05 && y <= k.y1 + 0.05 && z >= k.z0 - 0.05 && z <= k.z1 + 0.05); if (c) { b = q; break; } }
      if (!b) return null;
    }
    if (!b || b.gone) return null; if (!b.cells) materialize(b);
    if (!c) c = b.cells[e[2] | 0]; if (!c || !c.alive) return null;
    LOG.push(e); if (local) SH.onEvent?.(e);
    c.hp -= +e[3] || 0; b.dirty = true;
    const r = c.hp <= 0 ? settle(b, [c], (c.x0 + c.x1) / 2, (c.y0 + c.y1) / 2, (c.z0 + c.z1) / 2, 0.6) : { b, killed: [], fell: [], collapsed: false, x: (c.x0 + c.x1) / 2, y: (c.y0 + c.y1) / 2, z: (c.z0 + c.z1) / 2, rs: 0.6 };
    SH.onChange?.(r); return [r];
  }
  const [x, y, z, rs, s] = e.map(Number); if (![x, y, z, rs, s].every(Number.isFinite)) return null;
  LOG.push(e); if (local) SH.onEvent?.(e);
  for (const b of bldNear(x - rs, z - rs, x + rs, z + rs)) {
    if (boxDist(b, x, y, z) >= rs) continue;
    // only cut it up if a part would actually be hurt
    if (!b.cells) { if (!b.parts.some(p => !p.base && hurts(p, x, y, z, rs, s) > 0.35 * (HP[p.mat] ?? 150))) continue; materialize(b); }
    const killed = [];
    for (const c of b.cells) {
      if (!c.alive) continue;
      const dmg = hurts(c, x, y, z, rs, s); if (dmg <= 0) continue;
      c.hp -= dmg; b.dirty = true;
      if (c.hp <= 0) killed.push(c);
    }
    out.push(killed.length ? settle(b, killed, x, y, z, rs) : { b, killed, fell: [], collapsed: false, x, y, z, rs });
  }
  for (const r of out) SH.onChange?.(r);
  return out;
}

// ---------- cutting a building into pieces
const link = (p, q) => { if (!p.nb.includes(q)) { p.nb.push(q); q.nb.push(p); } };
function materialize(b) {
  b.cells = []; b.rub = new Map(); b.rubBoxes = [];
  for (const p of b.parts) {
    if (p.base) continue;
    removeBox(p);
    const mat = p.mat || 'concrete', w = p.x1 - p.x0, h = p.y1 - p.y0, d = p.z1 - p.z0;
    const slab = p.slab || (h < 0.6 && w > 2.2 && d > 2.2);
    let cs = slab ? 2 : CS[mat] || 1.25;
    const n = c => Math.max(1, Math.round(c / cs));
    let nx = n(w), ny = slab ? 1 : n(h), nz = n(d);
    if (w < 0.7) nx = 1; if (d < 0.7) nz = 1; if (h < 0.7) ny = 1;
    while (nx * ny * nz > 500) { nx = Math.max(1, nx >> 1); nz = Math.max(1, nz >> 1); if (ny > 4) ny = ny >> 1; }
    const vol0 = w * h * d / (nx * ny * nz);
    const hp = (HP[mat] ?? 150) * Math.min(4, Math.max(0.5, Math.sqrt(vol0 / 0.55))), grid = [];
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) for (let k = 0; k < nz; k++) {
      const c = { b, part: p, i: b.cells.length, mat, col: p.col ?? 0x9a968c, slab, noClimb: !!p.noClimb, alive: true, fell: false, hp, hp0: hp, nb: [], lim: 0,
        x0: p.x0 + w * i / nx, x1: p.x0 + w * (i + 1) / nx, y0: p.y0 + h * j / ny, y1: p.y0 + h * (j + 1) / ny, z0: p.z0 + d * k / nz, z1: p.z0 + d * (k + 1) / nz };
      c.box = addBox({ x0: c.x0, x1: c.x1, y0: c.y0, y1: c.y1, z0: c.z0, z1: c.z1, mat, noClimb: p.noClimb, cell: c, bld: b });
      b.cells.push(c); grid.push(c);
    }
    // neighbours inside the box: the pieces next to each other in its grid
    const at = (i, j, k) => grid[(i * ny + j) * nz + k];
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) for (let k = 0; k < nz; k++) { const c = at(i, j, k);
      if (i + 1 < nx) link(c, at(i + 1, j, k)); if (j + 1 < ny) link(c, at(i, j + 1, k)); if (k + 1 < nz) link(c, at(i, j, k + 1)); }
    p.grid = grid;
  }
  // between boxes: find the boxes that touch, then test only the pieces near where they meet
  const E = 0.06, P = b.parts.filter(p => p.grid).sort((p, q) => p.x0 - q.x0);
  const touch = (p, q) => { const ox = Math.min(p.x1, q.x1) - Math.max(p.x0, q.x0), oy = Math.min(p.y1, q.y1) - Math.max(p.y0, q.y0), oz = Math.min(p.z1, q.z1) - Math.max(p.z0, q.z0);
    return ox >= -E && oy >= -E && oz >= -E && (ox > 0.02) + (oy > 0.02) + (oz > 0.02) >= 2; };
  for (let u = 0; u < P.length; u++) for (let v = u + 1; v < P.length && P[v].x0 <= P[u].x1 + E; v++) {
    const p = P[u], q = P[v]; if (!touch(p, q)) continue;
    const R = { x0: Math.max(p.x0, q.x0) - E, x1: Math.min(p.x1, q.x1) + E, y0: Math.max(p.y0, q.y0) - E, y1: Math.min(p.y1, q.y1) + E, z0: Math.max(p.z0, q.z0) - E, z1: Math.min(p.z1, q.z1) + E };
    const inR = c => c.x1 >= R.x0 && c.x0 <= R.x1 && c.y1 >= R.y0 && c.y0 <= R.y1 && c.z1 >= R.z0 && c.z0 <= R.z1;
    const A = p.grid.filter(inR), Bq = q.grid.filter(inR);
    for (const c of A) for (const d of Bq) if (touch(c, d)) link(c, d);
  }
  for (const c of b.cells) c.nb.sort((p, q) => p.i - q.i);
  // the ground pieces, and how far out from support each piece already is: what stands now keeps standing
  for (const c of b.cells) { const g = Math.max(b.fl ?? -1e9, heightAt((c.x0 + c.x1) / 2, (c.z0 + c.z1) / 2)); c.ground = c.y0 <= g + 0.35; }
  const d0 = spans(b);
  for (const c of b.cells) { const d = d0[c.i]; c.anchor = !Number.isFinite(d); c.lim = c.anchor ? Infinity : Math.max(c.slab ? 7.5 : 3.5, d * 1.25 + 0.5); }
  // storeys: the wall pieces standing at each floor level, for the "too much of this storey is gone" rule
  const floors = b.floors?.length ? b.floors.slice().sort((p, q) => p - q) : b.fl != null ? [b.fl] : []; // walls, fences and sandbags just break where hit
  b.storeys = floors.map((f, k) => ({ f, top: floors[k + 1] ?? Infinity, walls: b.cells.filter(c => !c.slab && c.y0 >= f - 0.4 && c.y0 < f + 0.6 && c.y1 - c.y0 > 0.5 && c.y1 > f + 0.8) })).filter(s => s.walls.length >= 4);
  for (const s of b.storeys) s.n0 = s.walls.length;
  b.hide?.(true);
}

// distance out from support for every piece: 0 on anything resting (by a chain of pieces) straight down to the
// ground, growing with each metre sideways. Dijkstra over the touching pieces; unreachable = Infinity.
function spans(b) {
  const n = b.cells.length, D = new Float64Array(n).fill(Infinity), cap = n * 8 + 16, hd = new Float64Array(cap), hi = new Int32Array(cap); let hn = 0;
  const less = (a, c) => hd[a] < hd[c] || (hd[a] === hd[c] && hi[a] < hi[c]);
  const sw = (a, c) => { const d = hd[a]; hd[a] = hd[c]; hd[c] = d; const i = hi[a]; hi[a] = hi[c]; hi[c] = i; };
  const push = (c, d) => { if (!(d < D[c.i]) || hn >= cap) return; D[c.i] = d; let k = hn++; hd[k] = d; hi[k] = c.i;
    while (k > 0) { const p = (k - 1) >> 1; if (!less(k, p)) break; sw(k, p); k = p; } };
  let pd = 0, pi = 0;
  const pop = () => { pd = hd[0]; pi = hi[0]; hn--; if (hn > 0) { hd[0] = hd[hn]; hi[0] = hi[hn]; let k = 0;
    for (;;) { const l = 2 * k + 1, r = l + 1; let m = k; if (l < hn && less(l, m)) m = l; if (r < hn && less(r, m)) m = r; if (m === k) break; sw(k, m); k = m; } } };
  for (const c of b.cells) if (c.alive && (c.ground || c.anchor)) push(c, 0);
  while (hn > 0) {
    pop(); const d = pd, i = pi; if (d > D[i]) continue;
    const c = b.cells[i];
    for (const q of c.nb) {
      if (!q.alive) continue;
      // resting on top of a held piece: held as well as it is; beside it or hanging under it: further out by the step
      const up = q.y0 >= c.y1 - 0.08 && Math.min(q.x1, c.x1) - Math.max(q.x0, c.x0) > 0.05 && Math.min(q.z1, c.z1) - Math.max(q.z0, c.z0) > 0.05;
      push(q, up ? d : d + Math.max(0.3, Math.hypot((q.x0 + q.x1 - c.x0 - c.x1) / 2, (q.z0 + q.z1 - c.z0 - c.z1) / 2)));
    }
  }
  return D;
}

// after pieces break: what's left unsupported falls, a storey with too few walls comes down, rubble piles up
function settle(b, killed, x, y, z, rs = 1) {
  for (const c of killed) c.alive = false;
  const fell = [];
  let collapsed = false;
  for (let pass = 0; pass < 6; pass++) {
    let more = false;
    for (const s of b.storeys) {
      if (s.down) continue;
      const left = s.walls.reduce((n, c) => n + (c.alive ? 1 : 0), 0);
      const above = b.storeys.filter(q => q.f > s.f).length; // more storeys above: less of its walls can go
      if (left < s.n0 * Math.min(0.7, 0.55 + 0.06 * above)) { s.down = true; more = true; collapsed = true;
        for (const c of b.cells) if (c.alive && c.y0 >= s.f - 0.4) { c.alive = false; c.fell = true; fell.push(c); } }
    }
    const D = spans(b);
    for (const c of b.cells) if (c.alive && !(D[c.i] <= c.lim)) { c.alive = false; c.fell = true; fell.push(c); more = true; }
    // a lone piece hanging on by one neighbour beside it (not resting on it) breaks off
    for (const c of b.cells) {
      if (!c.alive || c.ground || c.anchor || c.slab) continue;
      let n = 0, under = false; for (const q of c.nb) if (q.alive) { n++; if (q.y1 <= c.y0 + 0.08) under = true; }
      if (n <= 1 && !under) { c.alive = false; c.fell = true; fell.push(c); more = true; }
    }
    if (!more) break;
  }
  for (const c of killed) removeBox(c.box);
  for (const c of fell) removeBox(c.box);
  if (killed.length || fell.length) {
    rubble(b, killed, fell);
    if (b.cells.every(c => !c.alive)) collapsed = true;
    patchNav(b.x0 - 4, b.z0 - 4, b.x1 + 4, b.z1 + 4);
    if (fell.length) SH.onCrush?.(b, fell);
  }
  return { b, killed, fell, collapsed, x, y, z, rs };
}

// rubble: what broke piles up on the floor below it in 1.5 m tiles, sloped so it can be walked over
const RT = 1.5;
function rubble(b, killed, fell) {
  const g0 = b.fl ?? null;
  const drop = (c, share) => {
    const cx = (c.x0 + c.x1) / 2, cz = (c.z0 + c.z1) / 2, v = (c.x1 - c.x0) * (c.y1 - c.y0) * (c.z1 - c.z0) * share;
    // spread over the tile under it and its neighbours (more to the middle)
    const i = Math.floor(cx / RT), j = Math.floor(cz / RT);
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
      const w = di || dj ? (di && dj ? 0.05 : 0.1) : 0.4, k = (i + di) * 100003 + (j + dj);
      let t = b.rub.get(k); if (!t) b.rub.set(k, t = { i: i + di, j: j + dj, v: 0, h: 0, col: c.col, box: null });
      t.v += v * w; if (share > 0.4) t.col = c.col;
    }
  };
  for (const c of killed) drop(c, c.mat === 'hay' ? 0.15 : c.mat === 'steel' ? 0.25 : 0.4);
  for (const c of fell) drop(c, c.mat === 'steel' ? 0.3 : 0.55);
  const T = [...b.rub.values()].sort((p, q) => p.i - q.i || p.j - q.j);
  for (const t of T) t.q = Math.min(12, Math.floor(t.v / (RT * RT) * 10)); // tenths of a metre
  // no step between neighbouring tiles higher than a stride
  for (let pass = 0; pass < 6; pass++) for (const t of T) {
    let lo = 99; for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const n = b.rub.get((t.i + di) * 100003 + (t.j + dj)); lo = Math.min(lo, n ? n.q : 0); }
    t.q = Math.min(t.q, lo + 4);
  }
  for (const t of T) {
    const x = (t.i + 0.5) * RT, z = (t.j + 0.5) * RT, g = Math.max(g0 ?? -1e9, heightAt(x, z)), h = t.q / 10;
    t.y = g; t.top = h; if (t.box && Math.abs(t.box.y1 - (g + h)) < 0.01) continue;
    if (t.box) { removeBox(t.box); t.box = null; }
    if (h >= 0.15) t.box = addBox({ x0: t.i * RT, x1: (t.i + 1) * RT, y0: g - 0.3, y1: g + h, z0: t.j * RT, z1: (t.j + 1) * RT, mat: 'concrete', rubble: true, bld: b });
  }
}

// a new match: every building as new again
export function resetStructs() {
  LOG.length = 0;
  for (const b of BLD) bldRepair(b);
}
// one building put back up by a player, sent to everyone in the match
export function bldFix(b) { if (!b || b.gone) return; applyEvent(['fix', r1((b.x0 + b.x1) / 2), r1((b.z0 + b.z1) / 2)], true); }
// one building as new again (the campaign's rebuilding)
export function bldRepair(b) {
  if (!b || !b.cells || b.gone) return;
  for (const c of b.cells) if (c.alive) removeBox(c.box);
  for (const t of b.rub.values()) if (t.box) removeBox(t.box);
  for (const p of b.parts) if (!p.base) addBox(p);
  b.cells = null; b.rub = null; b.storeys = null; b.dirty = false;
  patchNav(b.x0 - 4, b.z0 - 4, b.x1 + 4, b.z1 + 4);
  b.hide?.(false); SH.onReset?.(b);
}
export const structStats = () => ({ buildings: BLD.length, broken: BLD.filter(b => b.cells).length, events: LOG.length });
