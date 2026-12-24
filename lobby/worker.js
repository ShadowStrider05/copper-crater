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
    if (url.pathname === '/api/list') {
      const list = [];
      for (const ws of this.ctx.getWebSockets('host')) {
        const a = ws.deserializeAttachment();
        if (a?.info) list.push({ id: a.id, ...a.info });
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
        mode: clean(i.mode).slice(0, 8), n: Math.max(0, Math.min(200, i.n | 0)), max: Math.max(0, Math.min(200, i.max | 0)), v: i.v | 0, st: clean(i.st).slice(0, 4) };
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
    if (url.pathname === '/api/list' || url.pathname === '/api/ws' || url.pathname === '/api/brain') {
      const res = await env.LOBBY.get(env.LOBBY.idFromName('main')).fetch(req);
      if (res.webSocket) return res;
      const h = new Headers(res.headers); for (const [k, v] of Object.entries(CORS)) h.set(k, v);
      return new Response(res.body, { status: res.status, headers: h });
    }
    return new Response('Copper Crater match list. Play at https://coppercrater.pages.dev', { status: 404 });
  },
};
