// The map (M): the whole valley, you, your teammates, your vehicle, the objectives,
// and enemies only while someone on your side can see them.
import { drawWar } from './campaign.js';
import { heightAt, roadDist, PLAYX, PLAYZ, WATER, MAP, paved, STREAM, gridHeight } from './terrain.js';
import { WORLD } from './reach.js';
import { BUILDINGS } from './basin.js';
import { trees, FRONT, TDM } from './layout.js';
import { boxes, segment } from './collide.js';
import { actors } from './actors.js';
import { seenEnemies } from './ai.js';
import { vehicles } from './vehicles.js';
import { jets, shots } from './aircraft.js';
import { FIELDS } from './terrain.js';
import { TEAMS } from './data.js';
import { OTYPES } from './ops.js';
import { crates, TRUCK_FULL } from './vehicles.js';

let PX = PLAYX > 20000 ? 30 : PLAYX > 6000 ? 10 : 5; // metres per pixel of the background (10 on the 20 km map, so the picture stays 2000 px)
let bg = null, wrap = null, cv = null, open = false, drawT = 0;
let W = Math.round(PLAYX * 2 / PX), H = Math.round(PLAYZ * 2 / PX);
export const toC = (x, z) => [(x + PLAYX) / PX, (z + PLAYZ) / PX];
export const fromC = (cx, cz) => [cx * PX - PLAYX, cz * PX - PLAYZ];
export let MAPW = W, MAPH = H;
// a new map: a new background, at the new size
export function resetMap() { PX = PLAYX > 20000 ? 30 : PLAYX > 6000 ? 10 : 5; W = MAPW = Math.round(PLAYX * 2 / PX); H = MAPH = Math.round(PLAYZ * 2 / PX); bg = null; if (cv) { cv.width = W; cv.height = H; } if (mv) mv.mpp = 0; }

// the campaign's 60 km map: the land from the 32 m grid, the towns' outlines, the roads
function reachBackground() {
  const g = bg.getContext('2d'), img = g.createImageData(W, H), D = img.data;
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const x = -PLAYX + i * PX, z = -PLAYZ + j * PX, h = gridHeight(x, z), k = (j * W + i) * 4, sh = Math.max(-1, Math.min(1, (gridHeight(x - PX, z - PX) - h) * 0.12));
    let r, gg, b; if (h < WATER) { r = 58; gg = 92; b = 112; } else { const t = Math.min(1, Math.max(0, h / 300)); r = 92 + t * 70; gg = 104 + t * 46; b = 64 + t * 60; }
    const l = 1 + sh * 0.35; D[k] = r * l; D[k + 1] = gg * l; D[k + 2] = b * l; D[k + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  g.strokeStyle = 'rgba(190,170,120,0.9)';
  for (const rd of WORLD.roads) { g.lineWidth = rd.kind === 'highway' ? 2 : 1; g.beginPath(); rd.pts.forEach((p, n) => { const [a, c] = toC(p.x, p.z); if (n) g.lineTo(a, c); else g.moveTo(a, c); }); g.stroke(); }
  for (const p of WORLD.places) { g.fillStyle = p.kind === 'city' ? 'rgba(70,60,52,0.85)' : 'rgba(90,78,66,0.8)'; g.beginPath(); for (let a = 0; a <= 6.3; a += 0.2) { let rr = p.r; while (rr > 0 && p.edge(p.x + Math.cos(a) * rr, p.z + Math.sin(a) * rr) < 0) rr -= 10; const [cx, cz] = toC(p.x + Math.cos(a) * rr, p.z + Math.sin(a) * rr); if (a) g.lineTo(cx, cz); else g.moveTo(cx, cz); } g.fill(); }
  g.font = 'bold 13px sans-serif'; g.textAlign = 'center'; g.fillStyle = '#f2ead8';
  for (const p of WORLD.places) { if (p.kind === 'village') continue; const [cx, cz] = toC(p.x, p.z); g.font = p.kind === 'city' ? 'bold 15px sans-serif' : '11px sans-serif'; g.fillText(p.n, cx, cz - (p.kind === 'city' ? p.r / PX + 4 : p.r / PX + 2)); }
}
function buildBackground() {
  bg = document.createElement('canvas'); bg.width = W; bg.height = H;
  if (STREAM) return reachBackground();
  const g = bg.getContext('2d'), img = g.createImageData(W, H), D = img.data;
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const x = -PLAYX + i * PX, z = -PLAYZ + j * PX, h = heightAt(x, z), k = (j * W + i) * 4;
    // light from the north-west so the hills read
    const sh = Math.max(-1, Math.min(1, ((heightAt(x - PX, z - PX) - h) * 0.35)));
    let r, gg, b;
    if (h < WATER) { r = 58; gg = 92; b = 112; }
    else if (paved(x, z)) { r = 150; gg = 146; b = 136; }
    else if (roadDist(x, z) < 3.5) { r = 170; gg = 150; b = 112; }
    else { const t = Math.min(1, Math.max(0, h / 160)); r = 92 + t * 60; gg = 104 + t * 40; b = 64 + t * 50; }
    const l = 1 + sh * 0.35; D[k] = r * l; D[k + 1] = gg * l; D[k + 2] = b * l; D[k + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  g.fillStyle = 'rgba(30,52,30,0.55)';
  for (let n = 0; n < trees.length; n += 2) { const t = trees[n]; const [cx, cz] = toC(t.x, t.z); g.fillRect(cx, cz, 1, 1); }
  g.fillStyle = 'rgba(40,34,30,0.9)';
  for (const o of boxes) if (!o.city && o.y1 - o.y0 > 2 && (o.x1 - o.x0) * (o.z1 - o.z0) > 6) { const [a, c] = toC(o.x0, o.z0); g.fillRect(a, c, Math.max(1, (o.x1 - o.x0) / PX), Math.max(1, (o.z1 - o.z0) / PX)); }
  // the city's buildings (Calder Basin), darker the taller they are
  for (const b of BUILDINGS) { g.fillStyle = `rgba(${60 - b.floors * 4},${52 - b.floors * 3},${46 - b.floors * 3},0.92)`; const [a, c] = toC(b.x0, b.z0); g.fillRect(a, c, Math.max(1, (b.x1 - b.x0) / PX), Math.max(1, (b.z1 - b.z0) / PX)); }
}
// ---------- marks on the map
export const MARKS = {
  inf: { n: 'Enemy infantry', c: '#e04030', i: 'I' }, veh: { n: 'Enemy vehicle', c: '#e04030', i: 'V' }, esp: { n: 'Enemy spawn point', c: '#e04030', i: 'S' },
  danger: { n: 'Danger', c: '#f0a030', i: '!' }, pt: { n: 'Point of interest', c: '#f4f0e0', i: '•' },
  go: { n: 'Move here (order)', c: '#60b0ff', i: '➜', lead: true }, def: { n: 'Defend here (order)', c: '#60b0ff', i: 'D', lead: true },
  rq4: { n: 'Request a 4x4', c: '#e8c070', i: '4x4', off: true }, rqd: { n: 'Request supplies', c: '#e8c070', i: '+', off: true },
};
export const localMarks = []; let localN = 0; // marks outside Operations stay on this computer
export function drawMarks(g, tc, marks, me, hilite) {
  for (const m of marks) {
    const T = MARKS[m.k] || MARKS.pt, [x, y] = tc(m.x, m.z), w = T.i.length > 1 ? 13 : 9;
    g.beginPath(); g.moveTo(x, y - w - 4); g.lineTo(x + w, y - 4); g.lineTo(x, y + w - 4); g.lineTo(x - w, y - 4); g.closePath();
    g.fillStyle = T.c; g.globalAlpha = m.scope === 'self' && m.by !== me ? 0.75 : 1; g.fill(); g.globalAlpha = 1;
    g.strokeStyle = hilite === m.id ? '#fff' : '#111'; g.lineWidth = hilite === m.id ? 3 : 1.5; g.stroke();
    g.fillStyle = '#111'; g.font = 'bold 10px Barlow, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(T.i, x, y - 4);
    if (m.who) label(g, m.who, x, y + w - 2, '#ddd');
  }
}
// ---------- an interactive map: fits its box, wheel to zoom about the cursor, drag to pan, a scale bar
export class MapView {
  constructor(host) {
    this.c = document.createElement('canvas'); Object.assign(this.c.style, { width: '100%', height: '100%', display: 'block', cursor: 'grab', borderRadius: '6px' });
    host.appendChild(this.c); this.g = this.c.getContext('2d'); this.mpp = 0; this.cx = 0; this.cz = 0; this.mouse = null; this.drag = null; this.dirty = true;
    this.onClick = null; this.onRight = null;
    this.c.addEventListener('wheel', e => { e.preventDefault(); const [mx, my] = this.local(e), [wx, wz] = this.s2w(mx, my); const f = Math.exp(e.deltaY * 0.0015); this.mpp = Math.max(0.6, Math.min(this.fitMpp() * 1.4, this.mpp * f)); const [nx, nz] = this.s2w(mx, my); this.cx += wx - nx; this.cz += wz - nz; this.dirty = true; }, { passive: false });
    this.c.addEventListener('mousedown', e => { if (e.button === 0) this.drag = { x: e.clientX, y: e.clientY, cx: this.cx, cz: this.cz, moved: false }; });
    addEventListener('mousemove', e => {
      if (this.drag) { const dx = e.clientX - this.drag.x, dy = e.clientY - this.drag.y; if (Math.hypot(dx, dy) > 4) this.drag.moved = true; if (this.drag.moved) { const k = this.mpp * (this.c.width / this.c.clientWidth || 1); this.cx = this.drag.cx - dx * k; this.cz = this.drag.cz - dy * k; this.c.style.cursor = 'grabbing'; this.dirty = true; } }
      if (e.target === this.c) { this.mouse = this.local(e); this.dirty = true; } else if (this.mouse) { this.mouse = null; this.dirty = true; }
    });
    addEventListener('mouseup', e => { if (e.button !== 0 || !this.drag) return; const d = this.drag; this.drag = null; this.c.style.cursor = 'grab'; if (!d.moved && e.target === this.c) { const [x, z] = this.s2w(...this.local(e)); this.onClick?.(x, z, this.local(e)); } });
    this.c.addEventListener('contextmenu', e => { e.preventDefault(); const [x, z] = this.s2w(...this.local(e)); this.onRight?.(x, z, this.local(e)); });
  }
  local(e) { const r = this.c.getBoundingClientRect(), k = this.c.width / (r.width || 1); return [(e.clientX - r.left) * k, (e.clientY - r.top) * k]; }
  size() { const dpr = Math.min(2, globalThis.devicePixelRatio || 1), w = Math.max(200, Math.round((this.c.clientWidth || 800) * dpr)), h = Math.max(200, Math.round((this.c.clientHeight || 600) * dpr)); if (this.c.width !== w || this.c.height !== h) { this.c.width = w; this.c.height = h; this.dirty = true; } }
  fitMpp() { return Math.max(2 * PLAYX / this.c.width, 2 * PLAYZ / this.c.height) * 1.02; }
  fit() { this.size(); this.cx = 0; this.cz = 0; this.mpp = this.fitMpp(); this.dirty = true; }
  focus(x, z, mpp) { this.size(); this.cx = x; this.cz = z; this.mpp = mpp || Math.min(this.fitMpp(), 3); this.dirty = true; }
  w2s(x, z) { return [(x - this.cx) / this.mpp + this.c.width / 2, (z - this.cz) / this.mpp + this.c.height / 2]; }
  s2w(sx, sy) { return [(sx - this.c.width / 2) * this.mpp + this.cx, (sy - this.c.height / 2) * this.mpp + this.cz]; }
  render(me, game, view, extra = {}) {
    this.size(); if (!this.mpp) this.fit();
    const w = this.c.width, h = this.c.height, g = this.g, mpp = this.mpp;
    const [x0, z0] = this.s2w(0, 0);
    const crop = { sx: (x0 + PLAYX) / PX, sy: (z0 + PLAYZ) / PX, sw: w * mpp / PX, sh: h * mpp / PX, w, h };
    const tc = (x, z) => this.w2s(x, z);
    drawMap(g, me, game, view, { ...extra, tc, crop, k: PX / mpp });
    if (extra.marks) drawMarks(g, tc, extra.marks, extra.myId, extra.hilite);
    if (extra.pick) { const [x, y] = tc(extra.pick.x, extra.pick.z); g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.arc(x, y, 12, 0, 7); g.stroke(); }
    // scale bar, bottom left
    const steps = [10, 25, 50, 100, 250, 500, 1000, 2000, 5000];
    let L = steps[0]; for (const s of steps) if (s / mpp <= 170 * (w / (this.c.clientWidth || w))) L = s;
    const px = L / mpp, bx = 16, by = h - 22;
    g.fillStyle = 'rgba(0,0,0,.55)'; g.fillRect(bx - 8, by - 22, px + 90, 34);
    g.strokeStyle = '#f4ecd8'; g.lineWidth = 3; g.beginPath(); g.moveTo(bx, by - 6); g.lineTo(bx, by); g.lineTo(bx + px, by); g.lineTo(bx + px, by - 6); g.stroke();
    g.fillStyle = '#f4ecd8'; g.font = 'bold 13px Barlow, sans-serif'; g.textAlign = 'left'; g.textBaseline = 'alphabetic';
    g.fillText(L >= 1000 ? `${L / 1000} km` : `${L} m`, bx + px + 8, by + 1);
    // where the cursor is: grid square and the distance from you
    if (this.mouse) {
      const [mx, mz] = this.s2w(...this.mouse), from = extra.from || (me.alive ? me.p : null);
      const gx = 'ABCDEFGHIJKLMNOPQRST'[Math.floor((mx + PLAYX) / 1000)] || '?', gz = Math.floor((mz + PLAYZ) / 1000) + 1;
      const t = `${gx}${gz}${from ? ` · ${(Math.hypot(mx - from.x, mz - from.z) / 1000).toFixed(2)} km from you` : ''}${extra.tip ? ' · ' + extra.tip(mx, mz) : ''}`;
      g.font = '13px Barlow, sans-serif'; const tw = g.measureText(t).width;
      g.fillStyle = 'rgba(0,0,0,.6)'; g.fillRect(this.mouse[0] + 14, this.mouse[1] + 10, tw + 12, 22); g.fillStyle = '#f4ecd8'; g.fillText(t, this.mouse[0] + 20, this.mouse[1] + 26);
      if (from) { const [fx, fy] = tc(from.x, from.z); g.setLineDash([5, 5]); g.strokeStyle = 'rgba(255,255,255,.5)'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(fx, fy); g.lineTo(this.mouse[0], this.mouse[1]); g.stroke(); g.setLineDash([]); }
    }
    // 1 km grid letters along the edges
    g.font = 'bold 11px Barlow, sans-serif'; g.fillStyle = 'rgba(255,255,255,.55)'; g.textAlign = 'center';
    for (let i = 0; i < PLAYX * 2 / 1000; i++) { const [x] = tc(-PLAYX + (i + 0.5) * 1000, 0); if (x > 10 && x < w - 10) g.fillText('ABCDEFGHIJKLMNOPQRST'[i], x, 14); }
    for (let j = 0; j < PLAYZ * 2 / 1000; j++) { const [, y] = tc(0, -PLAYZ + (j + 0.5) * 1000); if (y > 20 && y < h - 30) g.fillText(String(j + 1), 10, y); }
    this.dirty = false;
  }
}
// ---------- the M map: full screen, the mouse free to zoom, pan and mark; the match goes on behind it
let mv = null, tool = 'pan', sel = null, CTX = null, note = '';
export function initMapUI(ctx) { CTX = ctx; }
function ensureDom() {
  if (wrap) return;
  wrap = document.createElement('div'); wrap.id = 'bigmap';
  Object.assign(wrap.style, { pointerEvents: 'auto', justifyContent: 'stretch', alignItems: 'stretch', padding: '10px', gap: '8px', background: 'rgba(10,9,7,.88)' });
  wrap.innerHTML = `<div class="bmBar" style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;font:14px Barlow,sans-serif;color:#e8e0cc"></div><div class="bmBox" style="flex:1;min-height:0;position:relative"></div><div class="bmNote" style="font:13px Barlow,sans-serif;color:#cfc6b0;min-height:18px"></div>`;
  (document.getElementById('hud') || document.body).appendChild(wrap);
  mv = new MapView(wrap.querySelector('.bmBox'));
  mv.onClick = (x, z, s) => mapClick(x, z, s);
  mv.onRight = (x, z, s) => { const m = markAt(s); if (m) { sel = m.id; renderBar(); } else if (tool !== 'pan') { tool = 'pan'; renderBar(); } };
}
const shared = () => !!CTX?.shared?.();
function visibleMarks() { return shared() ? CTX.marks() || [] : localMarks; }
function markAt(s) { let best = null, bd = 16; for (const m of visibleMarks()) { const [x, y] = mv.w2s(m.x, m.z), d = Math.hypot(x - s[0], y - s[1] + 4); if (d < bd) { bd = d; best = m; } } return best; }
function mapClick(x, z, s) {
  const m = markAt(s);
  if (tool === 'pan' || m) { sel = m ? m.id : null; renderBar(); return; }
  if (shared()) { const r = CTX.mark(x, z, tool); note = r || `${MARKS[tool].n} marked`; }
  else { localMarks.push({ id: ++localN, k: tool, x, z, by: 0, scope: 'self', t: performance.now() }); if (localMarks.length > 20) localMarks.shift(); note = `${MARKS[tool].n} marked (only you can see marks outside Operations)`; }
  renderBar();
}
function renderBar() {
  if (!wrap) return;
  const role = shared() ? CTX.role() : 'solo', bar = wrap.querySelector('.bmBar'), btn = (k, t, on, extra = '') => `<button data-k="${k}" style="padding:5px 9px;border-radius:5px;border:1px solid ${on ? '#e8c070' : '#6a5e44'};background:${on ? '#7a5a2e' : '#2e2a22'};color:inherit;cursor:pointer;font:600 13px Barlow,sans-serif" ${extra}>${t}</button>`;
  const kinds = Object.entries(MARKS).filter(([, T]) => (!T.lead || role === 'commander' || role === 'officer') && (!T.off || role === 'officer'));
  const m = sel ? visibleMarks().find(q => q.id === sel) : null;
  let act = '';
  if (m) {
    const T = MARKS[m.k] || MARKS.pt;
    act = `<span style="margin-left:8px">Selected: <b>${T.n}</b>${m.who ? ` by ${m.who}` : ''}</span>`;
    if (m.mine || role === 'commander' || !shared()) act += btn('rm', 'Remove', false);
    if (role === 'officer' && m.scope === 'self') act += btn('relay', 'Relay to commander', false);
    if (role === 'commander' && m.k === 'rq4') act += btn('ok4', 'Send a 4x4 there', false);
    if (role === 'commander' && m.k === 'rqd') act += btn('okd', 'Drop supplies there', false);
  }
  bar.innerHTML = `<b style="font:700 18px 'Barlow Condensed',sans-serif;letter-spacing:.5px;margin-right:6px">${MAP.name}</b>${btn('pan', 'Move / select', tool === 'pan')}${kinds.map(([k, T]) => btn(k, `<span style="color:${T.c}">◆</span> ${T.n}`, tool === k)).join('')}${btn('fit', 'Fit map', false)}${btn('me', 'Centre on me', false)}${act}<span style="flex:1"></span>${btn('close', 'Close (M)', false)}`;
  bar.querySelectorAll('[data-k]').forEach(b => b.onclick = () => {
    const k = b.dataset.k;
    if (k === 'fit') mv.fit(); else if (k === 'me') { const p = CTX?.me?.().p; if (p) mv.focus(p.x, p.z, 2); }
    else if (k === 'close') CTX?.close?.();
    else if (k === 'rm' && m) { if (shared()) note = CTX.unmark(m.id) || 'Mark removed'; else localMarks.splice(localMarks.indexOf(m), 1); sel = null; }
    else if (k === 'relay' && m) { note = CTX.relay(m.id) || 'Relayed to the commander'; sel = null; }
    else if ((k === 'ok4' || k === 'okd') && m) { note = CTX.approve(m.id, k === 'ok4' ? 'jeep' : 'drop') || 'Done'; sel = null; }
    else tool = k;
    renderBar();
  });
  wrap.querySelector('.bmNote').textContent = note || (tool === 'pan' ? 'Drag to move the map, scroll to zoom. Click a mark to select it. Pick a mark type above, then click the map to place it.' : `Click the map to place: ${MARKS[tool]?.n}. Right-click to stop marking.`);
  mv.dirty = true;
}
export function toggleMap(force) {
  open = force ?? !open;
  if (open) { ensureDom(); if (!bg) buildBackground(); drawT = 0; note = ''; sel = null; }
  if (wrap) wrap.style.display = open ? 'flex' : 'none';
  if (open) { mv.size(); if (!mv.mpp) mv.fit(); renderBar(); }
  return open;
}
export const mapOpen = () => open;
// me: the local player; game: GAME
export function updateMap(dt, me, game) {
  if (!open) return;
  if ((drawT -= dt) > 0 && !mv.dirty) return; drawT = 0.12;
  wrap.style.setProperty('--a', TEAMS[me.team].css);
  mv.render(me, game, game.opsNow?.(), { marks: visibleMarks(), myId: CTX?.myId?.(), hilite: sel, spec: CTX?.spec?.() });
}
// the map onto any canvas of MAPW x MAPH (the M map, the command screen); view: this side's Operations picture
export function drawMap(g, me, game, view, extra = {}) {
  if (!bg) buildBackground();
  const tc = extra.tc || toC, k = extra.k || 1; // k: screen pixels per background pixel
  const cr = extra.crop;
  if (cr) {
    // only the part of the background on screen, scaled: clamp the source rectangle to the picture
    g.fillStyle = '#1a1712'; g.fillRect(0, 0, cr.w, cr.h);
    const sx0 = Math.max(0, cr.sx), sy0 = Math.max(0, cr.sy), sx1 = Math.min(W, cr.sx + cr.sw), sy1 = Math.min(H, cr.sy + cr.sh);
    if (sx1 > sx0 && sy1 > sy0) g.drawImage(bg, sx0, sy0, sx1 - sx0, sy1 - sy0, (sx0 - cr.sx) * k, (sy0 - cr.sy) * k, (sx1 - sx0) * k, (sy1 - sy0) * k);
  } else g.drawImage(bg, 0, 0);
  const team = me.team, col = TEAMS[team].css, ecol = '#e04030';
  // the fight area
  if (game.mode === 'tdm' && TDM.zone) { const z = TDM.zone, [a, c] = tc(z.x0, z.z0); g.strokeStyle = 'rgba(255,255,255,.6)'; g.setLineDash([6, 4]); g.lineWidth = 2; g.strokeRect(a, c, (z.x1 - z.x0) / PX * k, (z.z1 - z.z0) / PX * k); g.setLineDash([]); }
  if (game.mode === 'front' && game.front) {
    const F = game.front;
    F.points.forEach((q, i) => {
      const [a, c] = tc(q.x, q.z), done = i < F.active, act = i === F.active;
      g.beginPath(); g.arc(a, c, act ? 9 : 7, 0, 7); g.fillStyle = done ? TEAMS[F.attTeam].css : act ? '#e8c070' : 'rgba(40,40,40,.7)'; g.fill();
      g.strokeStyle = '#111'; g.lineWidth = 1.5; g.stroke();
      g.fillStyle = '#111'; g.font = 'bold 10px Barlow, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('ABCDEF'[i] || i + 1, a, c + 0.5);
    });
    if (team === F.attTeam) {
      const [x, y] = tc(FRONT.start.x, FRONT.start.z);
      g.fillStyle = col; g.fillRect(x - 10, y - 7, 20, 14); g.strokeStyle = '#111'; g.strokeRect(x - 10, y - 7, 20, 14);
      g.fillStyle = '#111'; g.fillText('HQ', x, y);
      for (const r of F.rallies) { const [a, c] = tc(r.x, r.z); g.fillStyle = col; g.fillRect(a - 4, c - 4, 8, 8); g.strokeStyle = '#111'; g.strokeRect(a - 4, c - 4, 8, 8); }
    }
  }
  if (game.mode === 'ops' && view) drawOps(g, me, view, col, { ...extra, tc });
  if (game.mode === 'camp' && game.war?.on) drawWar(g, me, tc, label);
  // airfields, and your side's jets (enemy jets show while someone has eyes on them: within 4 km of one of yours)
  for (const f of FIELDS) { const [a, c] = tc((f.x0 + f.x1) / 2, f.z), [a0] = tc(f.x0, f.z), [a1] = tc(f.x1, f.z); g.strokeStyle = f.team ? TEAMS[f.team].css : '#ddd'; g.lineWidth = 3; g.beginPath(); g.moveTo(a0, c); g.lineTo(a1, c); g.stroke(); label(g, `✈ ${f.name}`, a, c + 5, f.team === team ? col : '#fff'); }
  for (const j of jets) if (j.alive && (j.team === team || (!j.onGround && jets.some(q => q.team === team && q.alive && Math.hypot(q.x - j.x, q.z - j.z) < 4000)) || Math.hypot(me.p.x - j.x, me.p.z - j.z) < 2500)) {
    const [a, c] = tc(j.x, j.z), f = { x: 2 * (j.q.x * j.q.z + j.q.w * j.q.y), z: 1 - 2 * (j.q.x * j.q.x + j.q.y * j.q.y) }, yaw = Math.atan2(f.x, f.z);
    g.save(); g.translate(a, c); g.rotate(-yaw); g.beginPath(); g.moveTo(0, -9); g.lineTo(7, 6); g.lineTo(0, 3); g.lineTo(-7, 6); g.closePath(); g.fillStyle = j.team === team ? col : '#e0503c'; g.fill(); g.strokeStyle = '#111'; g.lineWidth = 1.2; g.stroke(); g.restore();
  }
  // missiles in flight: a small red square, MSL and how far it is from you
  for (const m of shots) if (m.k === 'm') { const [a, c] = tc(m.x, m.z); g.strokeStyle = '#ff3b30'; g.lineWidth = 2; g.strokeRect(a - 4, c - 4, 8, 8); label(g, `MSL ${(Math.hypot(m.x - me.p.x, m.z - me.p.z) / 1000).toFixed(1)} km`, a, c + 6, '#ff6a5a'); }
  // your side's vehicles
  for (const v of vehicles) if (v.alive && v.team === team) {
    const [a, c] = tc(v.x, v.z), T = v.spec?.supply, hw = T ? 4 : 3, hl = T ? 7 : 5; g.save(); g.translate(a, c); g.rotate(-v.yaw); g.fillStyle = col; g.fillRect(-hw, -hl, hw * 2, hl * 2); g.strokeStyle = '#111'; g.strokeRect(-hw, -hl, hw * 2, hl * 2); g.restore();
    if (T) label(g, `AMMO ${Math.round(v.stock / TRUCK_FULL * 100)}%`, a, c + 9, col); // the ammo truck, and how much it has left
  }
  // teammates
  for (const a of actors) if (a !== me && a.alive && a.team === team && (a.anim || a.veh)) { const [x, y] = tc(a.p.x, a.p.z); g.beginPath(); g.arc(x, y, 3.5, 0, 7); g.fillStyle = a.downed > 0 ? '#f0d060' : col; g.fill(); g.strokeStyle = '#111'; g.lineWidth = 1; g.stroke(); }
  // enemies only while one of your side has eyes on them (or you do)
  const shown = new Set();
  for (const o of seenEnemies(team)) shown.add(o.e);
  for (const e of actors) if (e.alive && e.team !== team && !shown.has(e) && e.anim) {
    const d = Math.hypot(e.p.x - me.p.x, e.p.z - me.p.z); if (d > 250 || !me.alive) continue;
    if (!segment(me.p.x, me.p.y + (me.p.eye || 1.6), me.p.z, e.p.x, e.p.y + 1.2, e.p.z)) shown.add(e);
  }
  for (const e of shown) { const [x, y] = tc(e.p.x, e.p.z); g.beginPath(); g.arc(x, y, 3.5, 0, 7); g.fillStyle = ecol; g.fill(); g.strokeStyle = '#111'; g.lineWidth = 1; g.stroke(); }
  // you: an arrow pointing where you face
  if (extra.spec) { const [x, y] = tc(extra.spec.x, extra.spec.z); g.beginPath(); g.arc(x, y, 6, 0, 7); g.strokeStyle = '#fff'; g.lineWidth = 2; g.stroke(); }
  if (me.alive) {
    const [x, y] = tc(me.p.x, me.p.z), yaw = me.veh ? me.veh.v.yaw : me.p.yaw;
    g.save(); g.translate(x, y); g.rotate(-yaw); g.beginPath(); g.moveTo(0, -8); g.lineTo(5, 5); g.lineTo(0, 2); g.lineTo(-5, 5); g.closePath();
    g.fillStyle = '#fff'; g.fill(); g.strokeStyle = '#111'; g.lineWidth = 1.5; g.stroke(); g.restore();
  }
}

const label = (g, t, x, y, c = '#fff') => { g.font = 'bold 12px Barlow, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'top'; g.lineWidth = 3; g.strokeStyle = 'rgba(0,0,0,.8)'; g.strokeText(t, x, y); g.fillStyle = c; g.fillText(t, x, y); };
function drawOps(g, me, V, col, extra) {
  const tc = extra.tc || toC;
  const amAtt = me.team === V.att;
  // HQs
  for (const t of ['A', 'B']) { const h = V.hq[t]; if (!h) continue; const [x, y] = tc(h.x, h.z); g.fillStyle = TEAMS[t].css; g.fillRect(x - 12, y - 8, 24, 16); g.strokeStyle = '#111'; g.lineWidth = 1.5; g.strokeRect(x - 12, y - 8, 24, 16); g.fillStyle = '#111'; g.font = 'bold 10px Barlow, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('HQ', x, y + 0.5); }
  // the objectives this side can see
  for (const s of V.sites) {
    const [x, y] = tc(s.x, s.z), done = s.st === 'done', hot = !done && (s.al || s.st === 'planted' || s.st === 'taken' || s.st === 'dropped');
    g.beginPath(); g.arc(x, y, 11, 0, 7);
    g.fillStyle = done ? 'rgba(60,60,60,.85)' : hot ? '#e04030' : amAtt ? '#e8c070' : 'rgba(230,220,200,.9)'; g.fill();
    g.strokeStyle = '#111'; g.lineWidth = 2; g.stroke();
    g.fillStyle = done ? '#bbb' : '#111'; g.font = 'bold 9px Barlow, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(done ? '✓' : OTYPES[s.type]?.icon || '?', x, y + 0.5);
    if (extra.labels !== false) label(g, s.n, x, y + 13, done ? '#aaa' : '#fff');
    // something carried or lying about
    if ((s.st === 'taken' || s.st === 'dropped') && (Math.abs(s.ix - s.x) > 5 || Math.abs(s.iz - s.z) > 5)) { const [a, b] = tc(s.ix, s.iz); g.beginPath(); g.arc(a, b, 5, 0, 7); g.fillStyle = '#ffd040'; g.fill(); g.strokeStyle = '#111'; g.stroke(); g.setLineDash([3, 3]); g.beginPath(); g.moveTo(x, y); g.lineTo(a, b); g.strokeStyle = 'rgba(255,208,64,.7)'; g.stroke(); g.setLineDash([]); }
  }
  // this side's spawn points, calls on their way, and supply crates
  for (const p of V.sp) if (p.team === me.team) { const [x, y] = tc(p.x, p.z); g.fillStyle = col; g.fillRect(x - 7, y - 7, 14, 14); g.strokeStyle = extra.pick && !p.blocked ? '#fff' : '#111'; g.lineWidth = extra.pick ? 2.5 : 1.5; g.strokeRect(x - 7, y - 7, 14, 14); g.fillStyle = '#111'; g.font = 'bold 10px Barlow, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(p.n), x, y + 0.5); }
  for (const c of V.calls) { const [x, y] = tc(c.x, c.z); g.strokeStyle = col; g.lineWidth = 2; g.beginPath(); g.moveTo(x - 7, y - 7); g.lineTo(x + 7, y + 7); g.moveTo(x + 7, y - 7); g.lineTo(x - 7, y + 7); g.stroke(); label(g, `${c.kind === 'jeep' ? '4x4' : 'Drop'} ${c.t}s`, x, y + 9, col); }
  // artillery: the guns at HQ, and fire missions on their way (a ring with the seconds to splash)
  for (const [x0, z0] of V.arty?.pos || []) { const [x, y] = tc(x0, z0); g.fillStyle = col; g.beginPath(); g.moveTo(x, y - 5); g.lineTo(x + 5, y + 4); g.lineTo(x - 5, y + 4); g.closePath(); g.fill(); g.strokeStyle = '#111'; g.lineWidth = 1; g.stroke(); }
  for (const m of V.fm || []) { const [x, y] = tc(m.x, m.z); g.strokeStyle = '#ff6030'; g.lineWidth = 2; g.setLineDash([4, 3]); g.beginPath(); g.arc(x, y, 9, 0, 7); g.stroke(); g.setLineDash([]); label(g, (m.t ? `Arty ${m.left} · ${m.t}s` : `Arty ${m.left}`) + (m.who ? ` · ${m.who}` : ''), x, y + 11, '#ff9060'); }
  for (const c of crates) if (c.team === me.team) { const [x, y] = tc(c.x, c.z); g.fillStyle = '#c8b070'; g.fillRect(x - 5, y - 4, 10, 8); g.strokeStyle = '#111'; g.lineWidth = 1; g.strokeRect(x - 5, y - 4, 10, 8); }
}
