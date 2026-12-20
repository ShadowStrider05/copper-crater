// Copper Crater match list: keeps the public list of player-hosted matches, and introduces
// joining players to hosts (WebRTC signalling). Matches themselves run on the host's computer, so this stays
// well inside Cloudflare's free plan. On the free plan, going over a limit makes requests fail; it never bills.
import { DurableObject } from 'cloudflare:workers';

const MAX_MSG = 16000;
const clean = v => String(v ?? '').replace(/[\u0000-\u001f<>]/g, '').slice(0, 40);

export class Lobby extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    // hosts ping every 40 s so proxies keep the socket open; answered without waking this object
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }
  async fetch(req) {
    const url = new URL(req.url);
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
        mode: clean(i.mode).slice(0, 8), n: Math.max(0, Math.min(64, i.n | 0)), max: Math.max(0, Math.min(64, i.max | 0)), v: i.v | 0, st: clean(i.st).slice(0, 4) };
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

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, OPTIONS', 'access-control-max-age': '86400' };
export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
    if (url.pathname === '/api/list' || url.pathname === '/api/ws') {
      const res = await env.LOBBY.get(env.LOBBY.idFromName('main')).fetch(req);
      if (res.webSocket) return res;
      const h = new Headers(res.headers); for (const [k, v] of Object.entries(CORS)) h.set(k, v);
      return new Response(res.body, { status: res.status, headers: h });
    }
    return new Response('Copper Crater match list. Play at https://coppercrater.pages.dev', { status: 404 });
  },
};
