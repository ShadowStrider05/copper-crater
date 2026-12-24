// Copper Crater match list: keeps the public list of player-hosted matches, and introduces
// joining players to hosts (WebRTC signalling). Matches themselves run on the host's computer, so this stays
// well inside Cloudflare's free plan. On the free plan, going over a limit makes requests fail; it never bills.
import { DurableObject } from 'cloudflare:workers';

const MAX_MSG = 16000;

// ---------------- the shared bot brain
// Every finished match sends a short summary; it is checked, clipped and blended in. Old matches fade slowly, so one match
// can only nudge the brain, and a few fake reports cannot wreck it.
const TACTICS = ['cover', 'flank', 'push', 'hold', 'nade'], ROLES = ['rifleman', 'medic', 'gunner', 'marksman', 'at', 'smg', 'breacher'];
const KEY = /^(ar|smg|sg|mg|dmr)[cmf]$/, CELLK = /^-?\d{1,4},-?\d{1,4}$/, MAPK = /^[a-z0-9]{1,12}$/;
const FADE = 0.997, MAX_CELLS = 900;
const num = (v, lo, hi) => { v = +v; return Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : 0; };
function emptyBrain() { return { v: 1, n: 0, tac: {}, roles: {}, maps: {} }; }
function checkReport(r) {
  if (!r || r.v !== 1 || !MAPK.test(r.map || '') || !['tdm', 'front'].includes(r.mode)) return 'bad';
  if (!(r.dur >= 180) || !(r.kills >= 8) || r.kills > 2000) return 'short';
  return null;
}
function mergeReport(b, r) {
  // everything already learned fades a little, then this match is added, clipped so no match counts for much
  for (const k in b.tac) for (const t in b.tac[k]) { const e = b.tac[k][t]; e[0] *= FADE; e[1] *= FADE; }
  for (const k in b.roles) { b.roles[k][0] *= FADE; b.roles[k][1] *= FADE; }
  for (const m in b.maps) { const c = b.maps[m].c; for (const k in c) { c[k][0] *= FADE; c[k][1] *= FADE; if (c[k][0] + c[k][1] < 0.05) delete c[k]; } }
  // a match is worth at most 60 fights in all, however many it claims
  const T = [];
  for (const k in r.tac || {}) {
    if (!KEY.test(k) || typeof r.tac[k] !== 'object') continue;
    for (const t of TACTICS) { const e = r.tac[k][t]; if (!Array.isArray(e)) continue; const n = num(e[1], 0, 12); if (n && T.length < 75) T.push([k, t, num(e[0], -n, n), n]); }
  }
  const tw = Math.min(1, 60 / (T.reduce((a, e) => a + e[3], 0) || 1));
  for (const [k, t, s, n] of T) { const B = (b.tac[k] ||= {}), x = (B[t] ||= [0, 0]); x[0] += s * tw; x[1] += n * tw; }
  for (const k of ROLES) { const e = r.roles?.[k]; if (!Array.isArray(e)) continue; const x = (b.roles[k] ||= [0, 0]); x[0] += num(e[0], 0, 60); x[1] += num(e[1], 0, 60); }
  // places: no more than two entries per kill the match had, at most 300 in all
  const C = [];
  for (const k in r.cells || {}) { if (!CELLK.test(k) || C.length >= 400) continue; const e = r.cells[k]; if (Array.isArray(e)) C.push([k, num(e[0], 0, 6), num(e[1], 0, 6)]); }
  const cw = Math.min(1, Math.min(300, 2 * Math.min(r.kills, 150)) / (C.reduce((a, e) => a + e[1] + e[2], 0) || 1));
  const M = (b.maps[r.map] ||= { c: {} }).c;
  for (const [k, d, f] of C) { const x = (M[k] ||= [0, 0]); x[0] += d * cw; x[1] += f * cw; }
  const keys = Object.keys(M);
  if (keys.length > MAX_CELLS) { keys.sort((a, c) => (M[a][0] + M[a][1]) - (M[c][0] + M[c][1])); for (const k of keys.slice(0, keys.length - MAX_CELLS)) delete M[k]; }
  if (Object.keys(b.maps).length > 20) delete b.maps[Object.keys(b.maps).find(m => m !== r.map)];
  b.n++;
  return b;
}
// a war's report: places, OPERA's battle groups, reserves, the last order it carried out (only numbers and short names)
function checkWar(w) {
  if (!w || w.v !== 1 || !Array.isArray(w.nodes) || w.nodes.length > 400) throw 0;
  const nodes = w.nodes.map(q => [q[0] | 0, clean(q[1]).slice(0, 32), clean(q[2]).slice(0, 10), Math.round(num(q[3], -40000, 40000)), Math.round(num(q[4], -40000, 40000)), q[5] === 'P' ? 'P' : 'E', Math.round(num(q[6], 0, 999))]);
  const groups = (Array.isArray(w.groups) ? w.groups.slice(0, 40) : []).map(g => [g[0] | 0, g[1] === 'P' ? 'P' : 'E', Math.round(num(g[2], -40000, 40000)), Math.round(num(g[3], -40000, 40000)), Math.round(num(g[4], 0, 999)), g[5] | 0]);
  return { v: 1, nodes, groups, man: Math.round(num(w.man, 0, 99999)), done: num(w.done, 0, 1e9) | 0, players: num(w.players, 0, 64) | 0, host: clean(w.host).slice(0, 20) };
}
// the admin's password against the secret, without giving away how much of it matched
async function sameKey(a, b) {
  const h = async s => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
  const x = await h(a), y = await h(b); let d = 0; for (let i = 0; i < x.length; i++) d |= x[i] ^ y[i]; return d === 0;
}
const round = b => JSON.stringify(b, (k, v) => typeof v === 'number' ? Math.round(v * 100) / 100 : v);
const clean = v => String(v ?? '').replace(/[\u0000-\u001f<>]/g, '').slice(0, 40);

export class Lobby extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    // hosts ping every 40 s so proxies keep the socket open; answered without waking this object
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }
  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === '/api/brain') {
      const brain = (await this.ctx.storage.get('brain')) || emptyBrain();
      if (req.method !== 'POST') return new Response(round(brain), { headers: { 'content-type': 'application/json', 'cache-control': 'public, max-age=300' } });
      const day = new Date().toISOString().slice(0, 10);
      // at most 8 reports a day from one address, and 4000 a day in all
      const ip = req.headers.get('cf-connecting-ip') || 'x';
      const h = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(day + ip)))].slice(0, 8).map(x => x.toString(16).padStart(2, '0')).join('');
      let lim = (await this.ctx.storage.get('lim')) || { day, ips: {}, all: 0 };
      if (lim.day !== day) lim = { day, ips: {}, all: 0 };
      if ((lim.ips[h] || 0) >= 8 || lim.all >= 4000) return Response.json({ ok: false, why: 'limit' }, { status: 429 });
      let r; try { const t = await req.text(); if (t.length > 40000) throw 0; r = JSON.parse(t); } catch { return Response.json({ ok: false, why: 'bad' }, { status: 400 }); }
      const bad = checkReport(r); if (bad) return Response.json({ ok: false, why: bad }, { status: 400 });
      lim.ips[h] = (lim.ips[h] || 0) + 1; lim.all++;
      await this.ctx.storage.put({ brain: mergeReport(brain, r), lim });
      return Response.json({ ok: true, n: brain.n });
    }
    // ---- the campaign: whoever is running a war reports how it stands (about once a minute) and picks up the
    // orders the admin gave OPERA; the admin's own requests carry the password set as the ADMIN_KEY secret
    if (url.pathname === '/api/war') {
      // the public war (the one everybody shares): its latest copy and the game running it now, if one is (a game that
      // reported in the last two and a half minutes and is still listed), so a player starting it joins that game
      const liveHost = async () => {
        const pub = await this.ctx.storage.get('pubHost');
        if (!pub || Date.now() - pub.at > 150000) return null;
        return this.ctx.getWebSockets('id:' + pub.id).some(w => w.deserializeAttachment()?.role === 'host') ? pub.id : null;
      };
      if (req.method !== 'POST') {
        const orders = ((await this.ctx.storage.get('orders')) || []).filter(o => Date.now() - o.t < 86400000);
        const out = { orders };
        if (url.searchParams.get('snap')) { out.snap = (await this.ctx.storage.get('pubSnap')) || null; out.host = await liveHost(); }
        return Response.json(out, { headers: { 'cache-control': 'no-store' } });
      }
      const last = (await this.ctx.storage.get('warAt')) || 0;
      if (Date.now() - last < 15000) return Response.json({ ok: false, why: 'soon' }, { status: 429 });
      let w, raw; try { const t = await req.text(); if (t.length > 90000) throw 0; raw = JSON.parse(t); w = checkWar(raw); } catch { return Response.json({ ok: false, why: 'bad' }, { status: 400 }); }
      const hid = clean(raw.hid).slice(0, 16), cur = await liveHost();
      // a second game running the public war at the same time is told which one is running it
      if (cur && hid && cur !== hid) return Response.json({ ok: false, why: 'taken', host: cur }, { status: 409 });
      const put = { war: { ...w, at: Date.now() }, warAt: Date.now() };
      if (hid) put.pubHost = { id: hid, at: Date.now() };
      const sn = raw.snap; let snOk = false;
      try { snOk = sn && typeof sn === 'object' && sn.v === 1 && Array.isArray(sn.own) && JSON.stringify(sn).length < 60000; } catch {}
      if (snOk) put.pubSnap = { ...sn, pub: 1, t: Date.now() };
      await this.ctx.storage.put(put);
      return Response.json({ ok: true });
    }
    if (url.pathname === '/api/cmd' && req.method === 'POST') {
      const ip = req.headers.get('cf-connecting-ip') || 'x', hr = new Date().toISOString().slice(0, 13);
      let fails = (await this.ctx.storage.get('fails')) || { hr, n: {} };
      if (fails.hr !== hr) fails = { hr, n: {} };
      if ((fails.n[ip] || 0) >= 8) return Response.json({ ok: false, why: 'Too many tries. Wait an hour.' }, { status: 429 });
      let m; try { const t = await req.text(); if (t.length > 4000) throw 0; m = JSON.parse(t); } catch { return Response.json({ ok: false, why: 'bad' }, { status: 400 }); }
      if (!this.env.ADMIN_KEY || !(await sameKey(String(m.key || ''), this.env.ADMIN_KEY))) {
        fails.n[ip] = (fails.n[ip] || 0) + 1; await this.ctx.storage.put('fails', fails);
        return Response.json({ ok: false, why: 'No' }, { status: 403 });
      }
      let orders = ((await this.ctx.storage.get('orders')) || []).filter(o => Date.now() - o.t < 86400000);
      if (m.a === 'order') {
        const k = ['attack', 'raid', 'reinforce'].includes(m.k) ? m.k : null, to = m.to | 0, from = m.from | 0;
        if (!k || !to) return Response.json({ ok: false, why: 'bad order' }, { status: 400 });
        const id = ((await this.ctx.storage.get('ordN')) || 0) + 1;
        orders.push({ id, k, to, from: from || 0, n: Math.max(4, Math.min(40, m.n | 0 || 12)), t: Date.now() });
        orders = orders.slice(-50);
        await this.ctx.storage.put({ orders, ordN: id });
      }
      if (m.a === 'cancel') { orders = orders.filter(o => o.id !== (m.id | 0)); await this.ctx.storage.put('orders', orders); }
      return Response.json({ ok: true, war: (await this.ctx.storage.get('war')) || null, orders }, { headers: { 'cache-control': 'no-store' } });
    }
    if (url.pathname === '/api/list') {
      const list = [];
      // friends-only campaigns are left off; asked for by their invite code, only that game is given
      const room = clean(url.searchParams.get('room')).toUpperCase().slice(0, 8);
      for (const ws of this.ctx.getWebSockets('host')) {
        const a = ws.deserializeAttachment();
        if (!a?.info || (room ? a.info.rk !== room : a.info.rk)) continue;
        const { rk, ...info } = a.info; list.push({ id: a.id, ...info });
      }
      return Response.json(list.slice(0, 100), { headers: { 'cache-control': 'no-store' } });
    }
    if (url.pathname === '/api/ws') {
      if (req.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
      const role = url.searchParams.get('role') === 'host' ? 'host' : 'join';
      if (this.ctx.getWebSockets().length > 2000) return new Response('Busy', { status: 503 });
      const { 0: client, 1: server } = new WebSocketPair();
      const id = crypto.randomUUID().replace(/-/g, '').slice(0, 10);
      const to = role === 'join' ? clean(url.searchParams.get('to')).slice(0, 16) : null;
      if (role === 'join' && !this.ctx.getWebSockets('id:' + to).some(w => w.deserializeAttachment()?.role === 'host')) {
        this.ctx.acceptWebSocket(server, ['join', 'id:' + id]);
        server.serializeAttachment({ id, role, to });
        server.send(JSON.stringify({ t: 'gone', id: to }));
        server.close(1000, 'gone');
        return new Response(null, { status: 101, webSocket: client });
      }
      this.ctx.acceptWebSocket(server, [role, 'id:' + id]);
      server.serializeAttachment({ id, role, to, info: null });
      server.send(JSON.stringify({ t: 'id', id }));
      return new Response(null, { status: 101, webSocket: client });
    }
    return new Response('Not found', { status: 404 });
  }
  async webSocketMessage(ws, raw) {
    if (typeof raw !== 'string' || raw.length > MAX_MSG) return;
    let m; try { m = JSON.parse(raw); } catch { return; }
    const me = ws.deserializeAttachment(); if (!me) return;
    if (m.t === 'info' && me.role === 'host' && m.info && typeof m.info === 'object') {
      const i = m.info;
      me.info = { name: clean(i.name).slice(0, 24), host: clean(i.host).slice(0, 20), map: clean(i.map).slice(0, 12), mapName: clean(i.mapName).slice(0, 24),
        mode: clean(i.mode).slice(0, 8), n: Math.max(0, Math.min(200, i.n | 0)), max: Math.max(0, Math.min(200, i.max | 0)), v: i.v | 0, st: clean(i.st).slice(0, 4),
        rk: clean(i.rk).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) || undefined };
      ws.serializeAttachment(me);
      return;
    }
    if (m.t === 'sig' && m.data && typeof m.data === 'object') {
      const to = me.role === 'host' ? clean(m.to).slice(0, 16) : me.to;
      const peer = this.ctx.getWebSockets('id:' + to)[0];
      // joiners may only talk to the host they asked for, hosts only to joiners asking for them
      const pa = peer?.deserializeAttachment();
      const ok = pa && (me.role === 'join' ? pa.role === 'host' : pa.role === 'join' && pa.to === me.id);
      if (ok) peer.send(JSON.stringify({ t: 'sig', from: me.id, data: m.data }));
      else ws.send(JSON.stringify({ t: 'gone', id: to }));
    }
  }
  async webSocketClose(ws, code) { try { ws.close(code === 1005 ? 1000 : code, 'bye'); } catch {} }
  async webSocketError(ws) { try { ws.close(1011, 'error'); } catch {} }
}

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-allow-headers': 'content-type', 'access-control-max-age': '86400' };
export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
    if (url.pathname === '/api/brain' && req.method === 'GET') {
      // the brain changes slowly: serve a copy cached for five minutes so downloads rarely wake the object
      const cache = caches.default, ck = new Request(url.origin + '/api/brain');
      let res = await cache.match(ck);
      if (!res) { res = await env.LOBBY.get(env.LOBBY.idFromName('main')).fetch(req); if (res.ok) await cache.put(ck, res.clone()); }
      const h = new Headers(res.headers); for (const [k, v] of Object.entries(CORS)) h.set(k, v);
      return new Response(res.body, { status: res.status, headers: h });
    }
    if (url.pathname === '/cmd' && req.method === 'GET') return new Response(CMD_PAGE, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex', 'referrer-policy': 'no-referrer', 'content-security-policy': "default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'" } });
    if (url.pathname === '/api/list' || url.pathname === '/api/ws' || url.pathname === '/api/brain' || url.pathname === '/api/war' || url.pathname === '/api/cmd') {
      const res = await env.LOBBY.get(env.LOBBY.idFromName('main')).fetch(req);
      if (res.webSocket) return res;
      const h = new Headers(res.headers); for (const [k, v] of Object.entries(CORS)) h.set(k, v);
      return new Response(res.body, { status: res.status, headers: h });
    }
    return new Response('Copper Crater match list. Play at https://coppercrater.pages.dev', { status: 404 });
  },
};

// ---- generated from cmd.html (the admin page; not linked from anywhere)
const CMD_PAGE = "<!doctype html>\n<html lang=\"en\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><meta name=\"robots\" content=\"noindex\">\n<title>Copper Crater</title>\n<style>\nbody{margin:0;background:#15110d;color:#eadfca;font:15px/1.4 system-ui,sans-serif}\n#login{max-width:320px;margin:18vh auto;display:grid;gap:10px}\ninput,select,button{font:inherit;padding:8px 10px;border-radius:6px;border:1px solid #5a4a38;background:#221b14;color:#eadfca}\nbutton{cursor:pointer;background:#b8683a;border-color:#b8683a;color:#160f09;font-weight:600}button.g{background:#221b14;color:#eadfca;border-color:#5a4a38}\n#app{display:none;grid-template-columns:1fr 340px;height:100vh}\n#map{width:100%;height:100%;display:block;cursor:crosshair}\n#side{padding:14px;overflow:auto;border-left:1px solid #3a2f24;display:grid;gap:12px;align-content:start}\nh3{margin:0;font-size:16px}.dim{color:#a8987c;font-size:13px}.row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}\n.o{display:flex;justify-content:space-between;gap:8px;padding:6px 8px;border:1px solid #3a2f24;border-radius:6px}\n#err{color:#f0a080}\n</style></head><body>\n<div id=\"login\"><input id=\"key\" type=\"password\" autocomplete=\"current-password\" placeholder=\"Password\"><button id=\"go\">Open</button><div id=\"err\"></div></div>\n<div id=\"app\"><canvas id=\"map\"></canvas><div id=\"side\">\n<div><h3>OPERA command</h3><div class=\"dim\" id=\"info\"></div></div>\n<div><h3 id=\"selN\">Click a place on the map</h3><div class=\"dim\" id=\"selD\"></div></div>\n<div class=\"row\"><label>Soldiers <select id=\"n\"><option>6</option><option>10</option><option selected>14</option><option>20</option><option>30</option><option>40</option></select></label></div>\n<div class=\"row\"><button id=\"atk\">Attack it</button><button id=\"raid\" class=\"g\">Raid it</button><button id=\"rein\" class=\"g\">Reinforce it</button></div>\n<div class=\"dim\">Attack and raid send a battle group from OPERA's nearest place with men to spare (or from the place you pick with Shift + click). Reinforce adds soldiers to a place OPERA holds. Orders reach the war the next time a game that runs it checks in (about once a minute), and stay for 24 hours.</div>\n<div><h3>Orders</h3><div id=\"ords\" class=\"dim\">None</div></div>\n<div class=\"row\"><button id=\"out\" class=\"g\">Close</button></div>\n</div></div>\n<script>\nvar K = sessionStorage.getItem('k') || '', W = null, ORD = [], sel = null, from = null;\nfunction $(i) { return document.getElementById(i); }\nfunction call(body) {\n  body.key = K;\n  return fetch('/api/cmd', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(function (r) { return r.json().then(function (j) { j.status = r.status; return j; }); });\n}\nfunction show(j) {\n  if (!j.ok) { $('err').textContent = j.status === 429 ? j.why : 'That didn\\u2019t work.'; $('login').style.display = 'grid'; $('app').style.display = 'none'; sessionStorage.removeItem('k'); return; }\n  $('login').style.display = 'none'; $('app').style.display = 'grid'; W = j.war; ORD = j.orders || []; draw(); side();\n}\n$('go').onclick = function () { K = $('key').value; sessionStorage.setItem('k', K); call({ a: 'state' }).then(show); };\n$('key').onkeydown = function (e) { if (e.key === 'Enter') $('go').onclick(); };\n$('out').onclick = function () { sessionStorage.removeItem('k'); location.reload(); };\nif (K) call({ a: 'state' }).then(show);\nsetInterval(function () { if (K && $('app').style.display === 'grid') call({ a: 'state' }).then(show); }, 30000);\nvar cv = $('map'), g = cv.getContext('2d'), S = 1, OX = 0, OY = 0;\nfunction fit() { cv.width = cv.clientWidth; cv.height = cv.clientHeight; S = Math.min(cv.width, cv.height) / 62000; OX = cv.width / 2; OY = cv.height / 2; }\nfunction tc(x, z) { return [OX + x * S, OY + z * S]; }\nfunction node(id) { if (!W) return null; for (var i = 0; i < W.nodes.length; i++) if (W.nodes[i][0] === id) return W.nodes[i]; return null; }\nfunction draw() {\n  fit(); g.fillStyle = '#1c2418'; g.fillRect(0, 0, cv.width, cv.height);\n  if (!W) { g.fillStyle = '#eadfca'; g.fillText('No war has reported in yet. Start the campaign in the game.', 20, 30); return; }\n  W.groups.forEach(function (q) { var p = tc(q[2], q[3]), t = node(q[5]); if (t) { var b = tc(t[3], t[4]); g.strokeStyle = q[1] === 'E' ? 'rgba(238,122,94,.8)' : 'rgba(106,168,232,.8)'; g.setLineDash([5, 4]); g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(b[0], b[1]); g.stroke(); g.setLineDash([]); } g.fillStyle = q[1] === 'E' ? '#ee7a5e' : '#6aa8e8'; g.fillRect(p[0] - 4, p[1] - 4, 8, 8); });\n  W.nodes.forEach(function (n) {\n    var p = tc(n[3], n[4]), r = n[2] === 'city' ? 7 : n[2] === 'town' ? 5 : n[2] === 'airfield' || n[2] === 'hq' ? 6 : 3;\n    g.beginPath(); g.arc(p[0], p[1], r, 0, 7); g.fillStyle = n[5] === 'P' ? '#6aa8e8' : '#ee7a5e'; g.fill();\n    g.lineWidth = (sel && sel[0] === n[0]) || (from && from[0] === n[0]) ? 3 : 1; g.strokeStyle = sel && sel[0] === n[0] ? '#fff' : from && from[0] === n[0] ? '#e8c070' : '#111'; g.stroke();\n    if (r >= 5) { g.fillStyle = '#eadfca'; g.font = '11px system-ui'; g.fillText(n[1], p[0] + r + 3, p[1] + 4); }\n  });\n}\nfunction side() {\n  if (W) { var e = 0; W.nodes.forEach(function (n) { if (n[5] === 'E') e++; }); $('info').textContent = 'OPERA holds ' + e + ' of ' + W.nodes.length + ' places, ' + W.man + ' men in reserve. Last report ' + Math.round((Date.now() - W.at) / 60000) + ' min ago' + (W.host ? ' from ' + W.host + '\\u2019s game' : '') + (W.players ? ', ' + W.players + ' playing' : '') + '.'; }\n  if (sel) { $('selN').textContent = sel[1]; $('selD').textContent = (sel[5] === 'P' ? 'Held by PSYCHO' : 'Held by OPERA') + ' \\u00b7 about ' + sel[6] + ' soldiers' + (from ? ' \\u00b7 from ' + from[1] : ''); }\n  var box = $('ords'); box.innerHTML = '';\n  if (!ORD.length) box.textContent = 'None';\n  ORD.slice().reverse().forEach(function (o) {\n    var t = node(o.to), f = o.from ? node(o.from) : null, d = document.createElement('div'); d.className = 'o';\n    var done = W && W.done >= o.id;\n    d.textContent = ({ attack: 'Attack ', raid: 'Raid ', reinforce: 'Reinforce ' })[o.k] + (t ? t[1] : '#' + o.to) + (f ? ' from ' + f[1] : '') + ' \\u00b7 ' + o.n + (done ? ' \\u00b7 carried out' : ' \\u00b7 waiting');\n    var b = document.createElement('button'); b.className = 'g'; b.textContent = 'Cancel'; b.onclick = function () { call({ a: 'cancel', id: o.id }).then(show); };\n    if (!done) d.appendChild(b); box.appendChild(d);\n  });\n}\ncv.onclick = function (e) {\n  if (!W) return; var r = cv.getBoundingClientRect(), x = (e.clientX - r.left - OX) / S, z = (e.clientY - r.top - OY) / S, best = null, bd = 1e9;\n  W.nodes.forEach(function (n) { var d = Math.hypot(n[3] - x, n[4] - z); if (d < bd) { bd = d; best = n; } });\n  if (bd * S > 20) return;\n  if (e.shiftKey) from = best[5] === 'E' ? best : null; else sel = best;\n  draw(); side();\n};\nfunction order(k) { if (!sel) return; call({ a: 'order', k: k, to: sel[0], from: from ? from[0] : 0, n: +$('n').value }).then(show); }\n$('atk').onclick = function () { order('attack'); }; $('raid').onclick = function () { order('raid'); }; $('rein').onclick = function () { order('reinforce'); };\nwindow.onresize = function () { draw(); };\n</script></body></html>\n";
