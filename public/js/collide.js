// Collision world: terrain + axis-aligned boxes + upright cylinders. Pure JS.
import { heightAt, PLAYX, PLAYZ } from './terrain.js';

export const boxes = [];   // {x0,x1,y0,y1,z0,z1,mat, target?}
export const cyls = [];    // {x,z,r,y0,y1,mat}
const GC = 8, grid = new Map();
let stamp = 1;
const key = (i, j) => (i + 4096) * 16384 + (j + 4096); // room for the 60 km campaign map (8 m cells, ±32 km)

function insert(o, x0, x1, z0, z1) {
  for (let i = Math.floor(x0 / GC); i <= Math.floor(x1 / GC); i++)
    for (let j = Math.floor(z0 / GC); j <= Math.floor(z1 / GC); j++) {
      const k = key(i, j); let a = grid.get(k); if (!a) grid.set(k, a = []); a.push(o);
    }
}
export function resetCollide() { boxes.length = 0; cyls.length = 0; grid.clear(); }
// onAdd: structs.js tags boxes made while a building is open (bldBegin ... bldEnd)
export const collideHooks = { onAdd: null };
export function addBox(b) { b.kind = 'box'; b.s = 0; b.bi = boxes.length; boxes.push(b); insert(b, b.x0, b.x1, b.z0, b.z1); collideHooks.onAdd?.(b); return b; }
// take a box out of the world again (destroyed building parts); order of `boxes` is not kept
export function removeBox(b) {
  if (boxes[b.bi] !== b) return false;
  const last = boxes.pop(); if (last !== b) { boxes[b.bi] = last; last.bi = b.bi; }
  b.bi = -1;
  for (let i = Math.floor(b.x0 / GC); i <= Math.floor(b.x1 / GC); i++)
    for (let j = Math.floor(b.z0 / GC); j <= Math.floor(b.z1 / GC); j++) {
      const a = grid.get(key(i, j)); if (!a) continue; const k = a.indexOf(b); if (k >= 0) { a[k] = a[a.length - 1]; a.pop(); }
    }
  return true;
}
export function addCyl(c) { c.kind = 'cyl'; c.s = 0; c.ci = cyls.length; cyls.push(c); insert(c, c.x - c.r, c.x + c.r, c.z - c.r, c.z + c.r); return c; }
// take a cylinder (a tree, a rock) out of the world again (the campaign map frees what's far from everyone)
export function removeCyl(c) {
  if (cyls[c.ci] !== c) return false;
  const last = cyls.pop(); if (last !== c) { cyls[c.ci] = last; last.ci = c.ci; }
  c.ci = -1;
  for (let i = Math.floor((c.x - c.r) / GC); i <= Math.floor((c.x + c.r) / GC); i++)
    for (let j = Math.floor((c.z - c.r) / GC); j <= Math.floor((c.z + c.r) / GC); j++) {
      const a = grid.get(key(i, j)); if (!a) continue; const k = a.indexOf(c); if (k >= 0) { a[k] = a[a.length - 1]; a.pop(); }
    }
  return true;
}

const tmp = [];
export function near(x0, z0, x1, z1) {
  stamp++; tmp.length = 0;
  for (let i = Math.floor(Math.min(x0, x1) / GC); i <= Math.floor(Math.max(x0, x1) / GC); i++)
    for (let j = Math.floor(Math.min(z0, z1) / GC); j <= Math.floor(Math.max(z0, z1) / GC); j++) {
      const a = grid.get(key(i, j)); if (!a) continue;
      for (const o of a) if (o.s !== stamp) { o.s = stamp; tmp.push(o); }
    }
  return tmp;
}

// only the grid cells a line actually passes through (much cheaper than a bounding box for long lines)
const ltmp = [];
export function nearLine(ax, az, bx, bz) {
  stamp++; ltmp.length = 0;
  const L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(L / (GC * 0.5)));
  let pi = 1e9, pj = 1e9;
  for (let s = 0; s <= n; s++) {
    const x = ax + (bx - ax) * s / n, z = az + (bz - az) * s / n, i = Math.floor(x / GC), j = Math.floor(z / GC);
    if (i === pi && j === pj) continue; pi = i; pj = j;
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
      if (di && dj) continue;
      const a = grid.get(key(i + di, j + dj)); if (!a) continue;
      for (const o of a) if (o.s !== stamp) { o.s = stamp; ltmp.push(o); }
    }
  }
  return ltmp;
}
export const STEP_UP = 0.45;

// Highest walkable surface under a circle at feet height (terrain, box tops, rock tops).
export function groundAt(x, z, feet, r = 0.2) {
  let g = heightAt(x, z);
  for (const o of near(x - r, z - r, x + r, z + r)) {
    if (o.kind === 'box') {
      if (x + r > o.x0 && x - r < o.x1 && z + r > o.z0 && z - r < o.z1 && o.y1 <= feet + STEP_UP + 0.01 && o.y1 > g) g = o.y1;
    } else if (o.walk && Math.hypot(x - o.x, z - o.z) < o.r * 0.8 && o.y1 <= feet + STEP_UP + 0.01 && o.y1 > g) g = o.y1;
  }
  return g;
}

// Push a vertical capsule (circle in xz) out of boxes and cylinders. Mutates p.
export function resolve(p, r, feet, height) {
  const list = near(p.x - r - 0.5, p.z - r - 0.5, p.x + r + 0.5, p.z + r + 0.5).slice();
  let hit = false;
  for (let pass = 0; pass < 2; pass++) for (const o of list) {
    if (o.kind === 'box') {
      if (o.y1 <= feet + STEP_UP || o.y0 >= feet + height) continue;
      const cx = Math.max(o.x0, Math.min(p.x, o.x1)), cz = Math.max(o.z0, Math.min(p.z, o.z1));
      let dx = p.x - cx, dz = p.z - cz; const d = Math.hypot(dx, dz);
      if (d >= r) continue;
      hit = true;
      if (d > 1e-6) { p.x += dx / d * (r - d); p.z += dz / d * (r - d); }
      else { // centre inside: shortest way out
        const px0 = p.x - o.x0, px1 = o.x1 - p.x, pz0 = p.z - o.z0, pz1 = o.z1 - p.z, m = Math.min(px0, px1, pz0, pz1);
        if (m === px0) p.x = o.x0 - r; else if (m === px1) p.x = o.x1 + r; else if (m === pz0) p.z = o.z0 - r; else p.z = o.z1 + r;
      }
    } else {
      if (o.y1 <= feet + STEP_UP || o.y0 >= feet + height) continue;
      const dx = p.x - o.x, dz = p.z - o.z, d = Math.hypot(dx, dz), m = r + o.r;
      if (d >= m || d < 1e-6) continue;
      hit = true; p.x = o.x + dx / d * m; p.z = o.z + dz / d * m;
    }
  }
  return hit;
}

// Is a capsule-shaped space free of boxes and cylinders?
export function isFree(x, z, r, y0, y1) {
  for (const o of near(x - r, z - r, x + r, z + r)) {
    if (o.y1 <= y0 || o.y0 >= y1) continue;
    if (o.kind === 'box') { if (x + r > o.x0 && x - r < o.x1 && z + r > o.z0 && z - r < o.z1) return false; }
    else if (Math.hypot(x - o.x, z - o.z) < r + o.r) return false;
  }
  return true;
}

// Segment test against boxes, cylinders and terrain. Returns nearest hit or null.
// hit = {t, x,y,z, nx,ny,nz, obj|null, mat}
export function segment(ax, ay, az, bx, by, bz) {
  const dx = bx - ax, dy = by - ay, dz = bz - az;
  let best = null, bt = 1;
  const list = Math.abs(bx - ax) + Math.abs(bz - az) > GC * 2 ? nearLine(ax, az, bx, bz) : near(ax, az, bx, bz);
  for (const o of list) {
    if (o.kind === 'box') {
      let t0 = 0, t1 = 1e9, ax_ = 0;
      const sl = [[ax, dx, o.x0, o.x1], [ay, dy, o.y0, o.y1], [az, dz, o.z0, o.z1]];
      let ok = true;
      for (let k = 0; k < 3; k++) {
        const [s, d, lo, hi] = sl[k];
        if (Math.abs(d) < 1e-9) { if (s < lo || s > hi) { ok = false; break; } continue; }
        let ta = (lo - s) / d, tb = (hi - s) / d; if (ta > tb) [ta, tb] = [tb, ta];
        if (ta > t0) { t0 = ta; ax_ = k; } if (tb < t1) t1 = tb;
        if (t0 > t1) { ok = false; break; }
      }
      if (ok && t0 < bt && t0 > 0) {
        bt = t0; const n = [0, 0, 0]; n[ax_] = -Math.sign(sl[ax_][1]);
        best = { t: t0, exit: t1, nx: n[0], ny: n[1], nz: n[2], obj: o, mat: o.mat };
      }
    } else {
      const fx = ax - o.x, fz = az - o.z, a = dx * dx + dz * dz; if (a < 1e-9) continue;
      const b = 2 * (fx * dx + fz * dz), c = fx * fx + fz * fz - o.r * o.r, D = b * b - 4 * a * c;
      if (D < 0) continue;
      const t = (-b - Math.sqrt(D)) / (2 * a);
      if (t > 0 && t < bt) {
        const y = ay + dy * t; if (y < o.y0 || y > o.y1) continue;
        bt = t; const hx = fx + dx * t, hz = fz + dz * t, l = Math.hypot(hx, hz) || 1;
        best = { t, exit: t + 2 * o.r / Math.sqrt(a), nx: hx / l, ny: 0, nz: hz / l, obj: o, mat: o.mat };
      }
    }
  }
  // terrain: march then refine
  const len = Math.hypot(dx, dy, dz), steps = Math.max(2, Math.ceil(len * bt / (len > 60 ? 3 : 1.5)));
  let prev = 0, prevAbove = ay - heightAt(ax, az);
  if (prevAbove < 0) prevAbove = 0.0001;
  for (let s = 1; s <= steps; s++) {
    const t = bt * s / steps, x = ax + dx * t, y = ay + dy * t, z = az + dz * t;
    const above = y - heightAt(x, z);
    if (above < 0) {
      let lo = prev, hi = t;
      for (let k = 0; k < 10; k++) {
        const m = (lo + hi) / 2;
        if (ay + dy * m - heightAt(ax + dx * m, az + dz * m) < 0) hi = m; else lo = m;
      }
      return { t: hi, nx: 0, ny: 1, nz: 0, obj: null, mat: 'ground',
        x: ax + dx * hi, y: ay + dy * hi, z: az + dz * hi };
    }
    prev = t; prevAbove = above;
  }
  if (best) { best.x = ax + dx * best.t; best.y = ay + dy * best.t; best.z = az + dz * best.t; }
  return best;
}

export function inBounds(x, z) { return Math.abs(x) <= PLAYX && Math.abs(z) <= PLAYZ; }
