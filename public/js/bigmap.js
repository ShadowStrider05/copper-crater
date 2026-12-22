// The map (M): the whole valley, you, your teammates, your vehicle, the objectives,
// and enemies only while someone on your side can see them.
import { heightAt, roadDist, PLAYX, PLAYZ, WATER, MAP } from './terrain.js';
import { trees, FRONT, TDM } from './layout.js';
import { boxes, segment } from './collide.js';
import { actors } from './actors.js';
import { seenEnemies } from './ai.js';
import { vehicles } from './vehicles.js';
import { TEAMS } from './data.js';
import { OTYPES } from './ops.js';
import { crates } from './vehicles.js';

const PX = 5; // metres per pixel of the background
let bg = null, wrap = null, cv = null, open = false, drawT = 0;
let W = Math.round(PLAYX * 2 / PX), H = Math.round(PLAYZ * 2 / PX);
export const toC = (x, z) => [(x + PLAYX) / PX, (z + PLAYZ) / PX];
export const fromC = (cx, cz) => [cx * PX - PLAYX, cz * PX - PLAYZ];
export let MAPW = W, MAPH = H;
// a new map: a new background, at the new size
export function resetMap() { W = MAPW = Math.round(PLAYX * 2 / PX); H = MAPH = Math.round(PLAYZ * 2 / PX); bg = null; if (cv) { cv.width = W; cv.height = H; } if (wrap) wrap.querySelector('.bmTitle').innerHTML = `${MAP.name} · <span>M to close</span>`; }

function buildBackground() {
  bg = document.createElement('canvas'); bg.width = W; bg.height = H;
  const g = bg.getContext('2d'), img = g.createImageData(W, H), D = img.data;
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const x = -PLAYX + i * PX, z = -PLAYZ + j * PX, h = heightAt(x, z), k = (j * W + i) * 4;
    // light from the north-west so the hills read
    const sh = Math.max(-1, Math.min(1, ((heightAt(x - PX, z - PX) - h) * 0.35)));
    let r, gg, b;
    if (h < WATER) { r = 58; gg = 92; b = 112; }
    else if (roadDist(x, z) < 3.5) { r = 170; gg = 150; b = 112; }
    else { const t = Math.min(1, Math.max(0, h / 160)); r = 92 + t * 60; gg = 104 + t * 40; b = 64 + t * 50; }
    const l = 1 + sh * 0.35; D[k] = r * l; D[k + 1] = gg * l; D[k + 2] = b * l; D[k + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  g.fillStyle = 'rgba(30,52,30,0.55)';
  for (let n = 0; n < trees.length; n += 2) { const t = trees[n]; const [cx, cz] = toC(t.x, t.z); g.fillRect(cx, cz, 1, 1); }
  g.fillStyle = 'rgba(40,34,30,0.9)';
  for (const o of boxes) if (o.y1 - o.y0 > 2 && (o.x1 - o.x0) * (o.z1 - o.z0) > 6) { const [a, c] = toC(o.x0, o.z0); g.fillRect(a, c, Math.max(1, (o.x1 - o.x0) / PX), Math.max(1, (o.z1 - o.z0) / PX)); }
}
function ensureDom() {
  if (wrap) return;
  wrap = document.createElement('div'); wrap.id = 'bigmap';
  wrap.innerHTML = `<div class="bmTitle">${MAP.name} · <span>M to close</span></div>`;
  cv = document.createElement('canvas'); cv.width = W; cv.height = H; wrap.appendChild(cv);
  const key = document.createElement('div'); key.className = 'bmKey';
  key.innerHTML = '<i style="background:#fff"></i>You <i style="background:var(--a)"></i>Team <i style="background:#e04030"></i>Enemy (seen by your side) <i class="sq"></i>Vehicle';
  wrap.appendChild(key);
  (document.getElementById('hud') || document.body).appendChild(wrap);
}
export function toggleMap(force) {
  open = force ?? !open;
  if (open) { ensureDom(); if (!bg) buildBackground(); drawT = 0; }
  if (wrap) wrap.style.display = open ? 'flex' : 'none';
  return open;
}
export const mapOpen = () => open;
// me: the local player; game: GAME
export function updateMap(dt, me, game) {
  if (!open) return;
  if ((drawT -= dt) > 0) return; drawT = 0.1;
  wrap.style.setProperty('--a', TEAMS[me.team].css);
  drawMap(cv.getContext('2d'), me, game, game.opsNow?.());
}
// the map onto any canvas of MAPW x MAPH (the M map, the command screen); view: this side's Operations picture
export function drawMap(g, me, game, view, extra = {}) {
  if (!bg) buildBackground();
  g.drawImage(bg, 0, 0);
  const team = me.team, col = TEAMS[team].css, ecol = '#e04030';
  // the fight area
  if (game.mode === 'tdm' && TDM.zone) { const z = TDM.zone, [a, c] = toC(z.x0, z.z0); g.strokeStyle = 'rgba(255,255,255,.6)'; g.setLineDash([6, 4]); g.lineWidth = 2; g.strokeRect(a, c, (z.x1 - z.x0) / PX, (z.z1 - z.z0) / PX); g.setLineDash([]); }
  if (game.mode === 'front' && game.front) {
    const F = game.front;
    F.points.forEach((q, i) => {
      const [a, c] = toC(q.x, q.z), done = i < F.active, act = i === F.active;
      g.beginPath(); g.arc(a, c, act ? 9 : 7, 0, 7); g.fillStyle = done ? TEAMS[F.attTeam].css : act ? '#e8c070' : 'rgba(40,40,40,.7)'; g.fill();
      g.strokeStyle = '#111'; g.lineWidth = 1.5; g.stroke();
      g.fillStyle = '#111'; g.font = 'bold 10px Barlow, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('ABCDEF'[i] || i + 1, a, c + 0.5);
    });
    if (team === F.attTeam) {
      const [x, y] = toC(FRONT.start.x, FRONT.start.z);
      g.fillStyle = col; g.fillRect(x - 10, y - 7, 20, 14); g.strokeStyle = '#111'; g.strokeRect(x - 10, y - 7, 20, 14);
      g.fillStyle = '#111'; g.fillText('HQ', x, y);
      for (const r of F.rallies) { const [a, c] = toC(r.x, r.z); g.fillStyle = col; g.fillRect(a - 4, c - 4, 8, 8); g.strokeStyle = '#111'; g.strokeRect(a - 4, c - 4, 8, 8); }
    }
  }
  if (game.mode === 'ops' && view) drawOps(g, me, view, col, extra);
  // your side's vehicles
  for (const v of vehicles) if (v.alive && v.team === team) {
    const [a, c] = toC(v.x, v.z); g.save(); g.translate(a, c); g.rotate(-v.yaw); g.fillStyle = col; g.fillRect(-3, -5, 6, 10); g.strokeStyle = '#111'; g.strokeRect(-3, -5, 6, 10); g.restore();
  }
  // teammates
  for (const a of actors) if (a !== me && a.alive && a.team === team && (a.anim || a.veh)) { const [x, y] = toC(a.p.x, a.p.z); g.beginPath(); g.arc(x, y, 3.5, 0, 7); g.fillStyle = a.downed > 0 ? '#f0d060' : col; g.fill(); g.strokeStyle = '#111'; g.lineWidth = 1; g.stroke(); }
  // enemies only while one of your side has eyes on them (or you do)
  const shown = new Set();
  for (const o of seenEnemies(team)) shown.add(o.e);
  for (const e of actors) if (e.alive && e.team !== team && !shown.has(e) && e.anim) {
    const d = Math.hypot(e.p.x - me.p.x, e.p.z - me.p.z); if (d > 250 || !me.alive) continue;
    if (!segment(me.p.x, me.p.y + (me.p.eye || 1.6), me.p.z, e.p.x, e.p.y + 1.2, e.p.z)) shown.add(e);
  }
  for (const e of shown) { const [x, y] = toC(e.p.x, e.p.z); g.beginPath(); g.arc(x, y, 3.5, 0, 7); g.fillStyle = ecol; g.fill(); g.strokeStyle = '#111'; g.lineWidth = 1; g.stroke(); }
  // you: an arrow pointing where you face
  if (extra.spec) { const [x, y] = toC(extra.spec.x, extra.spec.z); g.beginPath(); g.arc(x, y, 6, 0, 7); g.strokeStyle = '#fff'; g.lineWidth = 2; g.stroke(); }
  if (me.alive) {
    const [x, y] = toC(me.p.x, me.p.z), yaw = me.veh ? me.veh.v.yaw : me.p.yaw;
    g.save(); g.translate(x, y); g.rotate(-yaw); g.beginPath(); g.moveTo(0, -8); g.lineTo(5, 5); g.lineTo(0, 2); g.lineTo(-5, 5); g.closePath();
    g.fillStyle = '#fff'; g.fill(); g.strokeStyle = '#111'; g.lineWidth = 1.5; g.stroke(); g.restore();
  }
}

const label = (g, t, x, y, c = '#fff') => { g.font = 'bold 12px Barlow, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'top'; g.lineWidth = 3; g.strokeStyle = 'rgba(0,0,0,.8)'; g.strokeText(t, x, y); g.fillStyle = c; g.fillText(t, x, y); };
function drawOps(g, me, V, col, extra) {
  const amAtt = me.team === V.att;
  // HQs
  for (const t of ['A', 'B']) { const h = V.hq[t]; if (!h) continue; const [x, y] = toC(h.x, h.z); g.fillStyle = TEAMS[t].css; g.fillRect(x - 12, y - 8, 24, 16); g.strokeStyle = '#111'; g.lineWidth = 1.5; g.strokeRect(x - 12, y - 8, 24, 16); g.fillStyle = '#111'; g.font = 'bold 10px Barlow, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('HQ', x, y + 0.5); }
  // the objectives this side can see
  for (const s of V.sites) {
    const [x, y] = toC(s.x, s.z), done = s.st === 'done', hot = !done && (s.al || s.st === 'planted' || s.st === 'taken' || s.st === 'dropped');
    g.beginPath(); g.arc(x, y, 11, 0, 7);
    g.fillStyle = done ? 'rgba(60,60,60,.85)' : hot ? '#e04030' : amAtt ? '#e8c070' : 'rgba(230,220,200,.9)'; g.fill();
    g.strokeStyle = '#111'; g.lineWidth = 2; g.stroke();
    g.fillStyle = done ? '#bbb' : '#111'; g.font = 'bold 9px Barlow, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(done ? '✓' : OTYPES[s.type]?.icon || '?', x, y + 0.5);
    if (extra.labels !== false) label(g, s.n, x, y + 13, done ? '#aaa' : '#fff');
    // something carried or lying about
    if ((s.st === 'taken' || s.st === 'dropped') && (Math.abs(s.ix - s.x) > 5 || Math.abs(s.iz - s.z) > 5)) { const [a, b] = toC(s.ix, s.iz); g.beginPath(); g.arc(a, b, 5, 0, 7); g.fillStyle = '#ffd040'; g.fill(); g.strokeStyle = '#111'; g.stroke(); g.setLineDash([3, 3]); g.beginPath(); g.moveTo(x, y); g.lineTo(a, b); g.strokeStyle = 'rgba(255,208,64,.7)'; g.stroke(); g.setLineDash([]); }
  }
  // this side's spawn points, calls on their way, and supply crates
  for (const p of V.sp) if (p.team === me.team) { const [x, y] = toC(p.x, p.z); g.fillStyle = col; g.fillRect(x - 7, y - 7, 14, 14); g.strokeStyle = extra.pick && !p.blocked ? '#fff' : '#111'; g.lineWidth = extra.pick ? 2.5 : 1.5; g.strokeRect(x - 7, y - 7, 14, 14); g.fillStyle = '#111'; g.font = 'bold 10px Barlow, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(p.n), x, y + 0.5); }
  for (const c of V.calls) { const [x, y] = toC(c.x, c.z); g.strokeStyle = col; g.lineWidth = 2; g.beginPath(); g.moveTo(x - 7, y - 7); g.lineTo(x + 7, y + 7); g.moveTo(x + 7, y - 7); g.lineTo(x - 7, y + 7); g.stroke(); label(g, `${c.kind === 'jeep' ? '4x4' : 'Drop'} ${c.t}s`, x, y + 9, col); }
  // artillery: the guns at HQ, and fire missions on their way (a ring with the seconds to splash)
  for (const [x0, z0] of V.arty?.pos || []) { const [x, y] = toC(x0, z0); g.fillStyle = col; g.beginPath(); g.moveTo(x, y - 5); g.lineTo(x + 5, y + 4); g.lineTo(x - 5, y + 4); g.closePath(); g.fill(); g.strokeStyle = '#111'; g.lineWidth = 1; g.stroke(); }
  for (const m of V.fm || []) { const [x, y] = toC(m.x, m.z); g.strokeStyle = '#ff6030'; g.lineWidth = 2; g.setLineDash([4, 3]); g.beginPath(); g.arc(x, y, 9, 0, 7); g.stroke(); g.setLineDash([]); label(g, m.t ? `Arty ${m.left} · ${m.t}s` : `Arty ${m.left}`, x, y + 11, '#ff9060'); }
  for (const c of crates) if (c.team === me.team) { const [x, y] = toC(c.x, c.z); g.fillStyle = '#c8b070'; g.fillRect(x - 5, y - 4, 10, 8); g.strokeStyle = '#111'; g.lineWidth = 1; g.strokeRect(x - 5, y - 4, 10, 8); }
}
