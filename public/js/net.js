// Transport for player-hosted matches. The game's website keeps a public list of matches and introduces
// players to the host; after that, players talk to the host's computer directly (WebRTC data channels).
// Nothing here runs a match: see netgame.js for that.

const ICE = [{ urls: 'stun:stun.cloudflare.com:3478' }, { urls: 'stun:stun.l.google.com:19302' }];
export const PROTO = 7; // bump when host and joiner must run the same build

// the match list lives on its own small Cloudflare service; the page tells us where (same site when it doesn't)
const API = (globalThis.CC_LOBBY || globalThis.location?.origin || '').replace(/\/$/, '');
const wsUrl = q => API.replace(/^http/, 'ws') + '/api/ws?' + q;

// is the server list reachable from this page? (it isn't inside the Claude artifact, only on the website)
export async function onlineAvailable() {
  if (typeof RTCPeerConnection === 'undefined' || typeof WebSocket === 'undefined') return false;
  try { const r = await fetch(API + '/api/list', { cache: 'no-store' }); return r.ok && (r.headers.get('content-type') || '').includes('json'); } catch { return false; }
}
// room: a friends-only campaign's invite code (those are left off the public list)
export async function listMatches(room = '') {
  const r = await fetch(API + '/api/list' + (room ? '?room=' + encodeURIComponent(room) : ''), { cache: 'no-store' });
  if (!r.ok) throw new Error('list ' + r.status);
  return r.json();
}

// a connected player at the other end: send(obj, reliable), onmsg(obj), onclose()
function makePeer(pc, r, u) {
  const peer = { pc, open: true, onmsg: null, onclose: null, sentBytes: 0 };
  const recv = e => { let m; try { m = JSON.parse(e.data); } catch { return; } peer.onmsg?.(m); };
  r.onmessage = recv; u.onmessage = recv;
  const closed = () => { if (!peer.open) return; peer.open = false; peer.onclose?.(); };
  r.onclose = closed; u.onclose = closed;
  pc.onconnectionstatechange = () => { if (['failed', 'closed', 'disconnected'].includes(pc.connectionState)) setTimeout(() => { if (pc.connectionState !== 'connected') closed(); }, pc.connectionState === 'disconnected' ? 4000 : 0); };
  peer.send = (obj, reliable = true) => {
    if (!peer.open) return;
    const ch = reliable ? r : u;
    if (ch.readyState !== 'open') return;
    if (!reliable && ch.bufferedAmount > 64000) return; // drop a snapshot rather than queue stale ones
    const s = JSON.stringify(obj); peer.sentBytes += s.length;
    try { ch.send(s); } catch { /* channel closing */ }
  };
  peer.close = () => { try { r.close(); u.close(); pc.close(); } catch {} closed(); };
  return peer;
}
const bothOpen = (chs, done) => { let n = 0; for (const c of chs) { if (c.readyState === 'open') n++; else c.addEventListener('open', () => { if (++n === chs.length) done(); }); } if (n === chs.length) done(); };

// ---------- host: list the match and accept players
export function openHost({ onPeer, onStatus }) {
  const H = { id: null, ws: null, info: null, closed: false, pending: new Map() };
  let lastInfo = '', retry = 0, pingT = null;
  const connect = () => {
    if (H.closed) return;
    const ws = new WebSocket(wsUrl('role=host')); H.ws = ws;
    ws.onopen = () => { retry = 0; onStatus?.('listed'); if (H.info) { lastInfo = ''; H.setInfo(H.info); } };
    ws.onmessage = e => {
      let m; try { m = JSON.parse(e.data); } catch { return; }
      if (m.t === 'id') { H.id = m.id; return; }
      if (m.t === 'sig') hostSignal(H, m.from, m.data, onPeer);
    };
    ws.onclose = () => { if (H.closed) return; onStatus?.('reconnecting'); setTimeout(connect, Math.min(15000, 1000 * 2 ** retry++)); };
  };
  // keeps the list entry alive through proxies that drop idle connections; answered without waking the server
  pingT = setInterval(() => { if (H.ws?.readyState === 1) H.ws.send('ping'); }, 40000);
  // only send when something changed, and not more than every few seconds: each update is a request on the free plan
  let infoT = null;
  H.setInfo = info => {
    H.info = info;
    const s = JSON.stringify(info);
    if (s === lastInfo || infoT) return;
    infoT = setTimeout(() => { infoT = null; const s2 = JSON.stringify(H.info); if (s2 !== lastInfo && H.ws?.readyState === 1) { lastInfo = s2; H.ws.send(JSON.stringify({ t: 'info', info: H.info })); } }, 1500);
  };
  H.close = () => { H.closed = true; clearInterval(pingT); try { H.ws?.close(); } catch {} for (const p of H.pending.values()) try { p.pc.close(); } catch {} H.pending.clear(); };
  connect();
  return H;
}
async function hostSignal(H, from, data, onPeer) {
  let P = H.pending.get(from);
  const sig = d => { if (H.ws?.readyState === 1) H.ws.send(JSON.stringify({ t: 'sig', to: from, data: d })); };
  if (data.sdp && data.sdp.type === 'offer') {
    if (P) try { P.pc.close(); } catch {}
    const pc = new RTCPeerConnection({ iceServers: ICE });
    P = { pc, ice: [], ready: false }; H.pending.set(from, P);
    const chans = {};
    pc.ondatachannel = e => {
      chans[e.channel.label] = e.channel;
      if (chans.r && chans.u) bothOpen([chans.r, chans.u], () => { H.pending.delete(from); onPeer(makePeer(pc, chans.r, chans.u)); });
    };
    pc.onicecandidate = e => { if (e.candidate) sig({ ice: e.candidate }); };
    setTimeout(() => { if (H.pending.get(from) === P) { H.pending.delete(from); try { pc.close(); } catch {} } }, 30000);
    try {
      await pc.setRemoteDescription(data.sdp);
      P.ready = true; for (const c of P.ice.splice(0)) await pc.addIceCandidate(c).catch(() => {});
      await pc.setLocalDescription(await pc.createAnswer());
      sig({ sdp: pc.localDescription });
    } catch { H.pending.delete(from); try { pc.close(); } catch {} }
    return;
  }
  if (data.ice && P) { if (P.ready) P.pc.addIceCandidate(data.ice).catch(() => {}); else P.ice.push(data.ice); }
}

// ---------- joiner: connect to a host by its list id
export function joinHost(hostId, timeoutMs = 20000) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl('role=join&to=' + encodeURIComponent(hostId)));
    const pc = new RTCPeerConnection({ iceServers: ICE });
    const r = pc.createDataChannel('r'), u = pc.createDataChannel('u', { ordered: false, maxRetransmits: 0 });
    let done = false, remoteSet = false; const ice = [];
    const fail = why => { if (done) return; done = true; try { ws.close(); pc.close(); } catch {} reject(new Error(why)); };
    const timer = setTimeout(() => fail('timeout'), timeoutMs);
    const sig = d => { if (ws.readyState === 1) ws.send(JSON.stringify({ t: 'sig', data: d })); };
    pc.onicecandidate = e => { if (e.candidate) sig({ ice: e.candidate }); };
    ws.onopen = async () => { await pc.setLocalDescription(await pc.createOffer()); sig({ sdp: pc.localDescription }); };
    ws.onmessage = async e => {
      let m; try { m = JSON.parse(e.data); } catch { return; }
      if (m.t === 'gone') return fail('gone');
      if (m.t !== 'sig') return;
      const d = m.data;
      try {
        if (d.sdp) { await pc.setRemoteDescription(d.sdp); remoteSet = true; for (const c of ice.splice(0)) await pc.addIceCandidate(c).catch(() => {}); }
        else if (d.ice) { if (remoteSet) await pc.addIceCandidate(d.ice).catch(() => {}); else ice.push(d.ice); }
      } catch { fail('signal'); }
    };
    ws.onerror = () => fail('lobby');
    bothOpen([r, u], () => { if (done) return; done = true; clearTimeout(timer); try { ws.close(); } catch {} resolve(makePeer(pc, r, u)); });
  });
}
