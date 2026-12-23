// Operations screens: the command map (commander and officers spend the budget, appoint officers; everyone sees the
// operation), choosing where to respawn, and the drop builder. Works the same for the host and for joiners.
import { freeJets, fieldOf, jetsOnOrder } from './aircraft.js';
import { MapView } from './bigmap.js';
import { OTYPES, COST, dropCost, cleanOrder, STD_DROP, T } from './ops.js';
import { WEAPONS, TEAMS, PRIMARIES, LAUNCHERS, PISTOLS } from './data.js';
import { actors } from './actors.js';

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let C = null, root = null, mv = null, open = false, mode = 'command', tool = 'none', note = '', drawT = 0, artyN = 4;
const order = { guns: { ...STD_DROP.guns }, ammo: STD_DROP.ammo, gear: { ...STD_DROP.gear } };
// ctx from main.js: me, view(), act(m) -> answer (host) or sends it (joiner), myId(), hostId(a), respawn(i), close(), game, kn(id), msg(t)
export function initOpsUI(ctx) { C = ctx; }
function ensure() {
  if (root) return;
  root = document.createElement('div'); root.id = 'cmdScr';
  root.innerHTML = `<div class="cmdMap"></div><div class="cmdSide" id="cmdSide"></div>`;
  document.body.appendChild(root);
  mv = new MapView(root.querySelector('.cmdMap'));
  mv.onClick = (x, z) => click(x, z);
  const st = document.createElement('style');
  st.textContent = `#cmdScr{position:fixed;inset:0;z-index:40;display:none;gap:14px;padding:14px;background:rgba(12,11,9,.92);color:var(--ink,#e8e0cc);font:15px Barlow,sans-serif}
#cmdScr .cmdMap{position:relative;flex:1;display:flex;align-items:center;justify-content:center;min-width:0}
#cmdScr .cmdMap canvas{border:2px solid #4a4334}
#cmdScr .cmdTip{position:absolute;left:10px;top:10px;background:rgba(0,0,0,.6);padding:6px 10px;border-radius:5px;font-size:14px;max-width:60%}
#cmdScr .cmdSide{width:340px;flex:none;overflow:auto;display:flex;flex-direction:column;gap:10px}
#cmdScr h3{margin:0;font:700 24px 'Barlow Condensed',sans-serif;letter-spacing:.5px}#cmdScr h4{margin:6px 0 2px;font:600 16px 'Barlow Condensed',sans-serif;letter-spacing:.5px;opacity:.85}
#cmdScr .big{font:700 30px 'Barlow Condensed',sans-serif;color:#e8c070}
#cmdScr button{font:600 14px Barlow,sans-serif;padding:7px 10px;border-radius:5px;border:1px solid #6a5e44;background:#2e2a22;color:inherit;cursor:pointer;text-align:left}
#cmdScr button.on{background:#7a5a2e;border-color:#e8c070}#cmdScr button:disabled{opacity:.4;cursor:default}
#cmdScr .tools{display:grid;grid-template-columns:1fr 1fr;gap:6px}
#cmdScr .row{display:flex;justify-content:space-between;align-items:center;gap:6px;padding:2px 0}
#cmdScr .row span{flex:1}#cmdScr .row b{min-width:22px;text-align:center}#cmdScr .row button{padding:2px 9px}
#cmdScr .note{font-size:13px;opacity:.75}#cmdScr .warn{color:#f0a070}
#cmdScr .obj{padding:5px 8px;border-radius:5px;background:rgba(255,255,255,.05);margin:3px 0}#cmdScr .obj.done{opacity:.5;text-decoration:line-through}#cmdScr .obj.hot{background:rgba(224,64,48,.25)}`;
  document.head.appendChild(st);
}
let hover = null;
export const opsScreenOpen = () => open;
export function openOpsScreen(m = 'command') {
  ensure(); mode = m; open = true; root.style.display = 'flex'; note = ''; drawT = 0;
  if (m === 'respawn') tool = 'none';
  render();
}
export function closeOpsScreen() { if (!open) return; open = false; root.style.display = 'none'; tool = 'none'; }
const me = () => C.me;
function role(V) { const id = C.myId(); return V.cmd === id ? 'commander' : V.off.includes(id) ? 'officer' : 'soldier'; }
function teamList() { return actors.filter(a => a.team === me().team && !/^(Colonel|Driver) /.test(a.name)); }
function answer(r) { if (r === undefined) return; note = r ? `<span class="warn">${esc(r)}</span>` : 'Done'; render(); }
function act(m) { const r = C.act(m); if (r !== undefined) answer(r); else { note = 'Sent…'; render(); } }
function click(x, z) {
  const V = C.view(); if (!V) return;
  if (mode === 'respawn') {
    // the nearest spawn point you clicked
    const opts = spawnList(V); let best = -1, bd = 200;
    opts.forEach((o, i) => { const d = Math.hypot(o.x - x, o.z - z); if (d < bd) { bd = d; best = i; } });
    if (best >= 0) { C.respawn(best); return; }
  }
  if (tool === 'spawn') act({ a: 'spawn', x, z });
  else if (tool === 'jeep') act({ a: 'jeep', x, z });
  else if (tool === 'drop') act({ a: 'drop', x, z, o: cleanOrder(order) });
  else if (tool === 'arty') act({ a: 'arty', x, z, n: artyN });
  else if (tool === 'remove') {
    let best = null, bd = 120; for (const p of V.sp) if (p.team === me().team) { const d = Math.hypot(p.x - x, p.z - z); if (d < bd) { bd = d; best = p; } }
    if (best) act({ a: 'rmspawn', id: best.id }); else answer('Click one of your spawn points');
  }
}
function spawnList(V) { return [{ x: V.hq[me().team].x, z: V.hq[me().team].z, name: 'HQ' }, ...V.sp.filter(p => p.team === me().team).sort((a, b) => a.id - b.id).map(p => ({ x: p.x, z: p.z, name: `Spawn point ${p.n}` }))]; }
const fmt = t => `${Math.floor(Math.max(0, t) / 60)}:${String(Math.floor(Math.max(0, t) % 60)).padStart(2, '0')}`;
const STATUS = { idle: '', planted: 'charge planted', taken: 'on the move', dropped: 'dropped', done: 'done' };
export function objLine(s, amAtt) {
  const st = s.st === 'planted' && s.fuse != null ? `charge · ${s.fuse} s` : s.m === 'hold' && s.held ? `held ${s.held}/${T.hold} s` : STATUS[s.st] || '';
  return `${esc(OTYPES[s.type].n)} · ${esc(s.n)}${st ? ` <span class="note">(${esc(st)})</span>` : ''}`;
}
// the most rounds this player may fire in one mission: the whole battery for the commander, fewer for an officer
const maxN = V => role(V) === 'commander' ? (V.arty?.max || 50) : (V.arty?.omax || 6);
function render() {
  if (!open) return;
  const V = C.view(), side = document.getElementById('cmdSide');
  if (!V) { side.innerHTML = '<h3>Operation</h3><p>Waiting for the host…</p>'; return; }
  const amAtt = me().team === V.att, r = role(V), T_ = TEAMS[me().team];
  const canSpawn = r !== 'soldier', isCmd = r === 'commander', cost = dropCost(cleanOrder(order));
  const objs = V.sites.map(s => `<div class="obj ${s.st === 'done' ? 'done' : s.al || s.st === 'planted' || s.st === 'taken' || s.st === 'dropped' ? 'hot' : ''}">${objLine(s, amAtt)}</div>`).join('');
  let h = `<h3>${mode === 'respawn' ? 'Choose where to respawn' : 'Command'} · ${esc(T_.short)} ${amAtt ? 'attacking' : 'defending'}</h3>
    <div class="row"><span>Budget</span><span class="big">${V.budget}</span></div>
    <div class="note">You are ${r === 'commander' ? '<b>the commander</b>' : r === 'officer' ? 'an <b>officer</b> (you can set spawn points and call artillery)' : 'a soldier'} · time left ${fmt(V.time)} · ${amAtt ? `objectives ${V.done} of ${V.of}` : `${V.sites.filter(s => s.st !== 'done').length} sites to defend`} · lives ${me().lives === Infinity ? 'unlimited' : me().lives}</div>`;
  if (mode === 'respawn') {
    const L = spawnList(V);
    h += `<h4>Spawn at</h4>${L.map((o, i) => `<button data-sp="${i}">${i < 9 ? `<b>${i + 1}</b> · ` : ''}${esc(o.name)}</button>`).join('')}${[['f35', 99, 'an F-35A'], ['a10', 98, 'an A-10C'], ['v22', 97, 'the MV-22B Osprey']].map(([t, n, nm]) => freeJets(me().team, t) ? `<button data-sp="${n}">✈ In ${nm} at ${esc(fieldOf(me().team)?.name || 'the airfield')} · ${freeJets(me().team, t)} free</button>` : '').join('')}<div class="note">Or click a spawn point on the map. Spawn points with enemies close by can't be used.</div>`;
  }
  if (mode === 'command' && me().alive) {
    const L = spawnList(V);
    h += `<h4>Redeploy</h4><div class="tools">${L.map((o, i) => `<button data-rd="${i}">${esc(o.name)}</button>`).join('')}</div><div class="note">Moves you to a spawn point without using a life: out of danger, stand still for 10 s.</div>`;
    if (fieldOf(me().team)) h += `<h4>Osprey pickup</h4><div class="tools"><button data-osp="1" ${V.budget >= COST.osprey ? '' : 'disabled'}>Call the Osprey to me · ${COST.osprey}</button></div><div class="note">Your side's Osprey flies itself to you, lands close by with the ramp toward you and waits with the ramp down. Walk aboard, or take the pilot's seat to fly it. Paid from your side's budget. Or press ${C.kn('osprey')} anywhere.</div>`;
  }
  if (canSpawn || isCmd) {
    h += `<h4>Orders</h4><div class="tools">
      ${canSpawn ? `<button data-t="spawn" class="${tool === 'spawn' ? 'on' : ''}">Spawn point · ${COST.spawn}</button><button data-t="remove" class="${tool === 'remove' ? 'on' : ''}">Remove a spawn point</button>` : ''}
      ${isCmd ? `${[['f35', 'an F-35A'], ['a10', 'an A-10C'], ['v22', 'an MV-22B Osprey']].map(([t, nm]) => `<button data-jet="${t}" ${V.budget >= COST.jet && fieldOf(me().team) ? '' : 'disabled'}>✈ Order ${nm} · ${COST.jet}</button>`).join('')}${jetsOnOrder(me().team).length ? `<span class="note">Jets on the way: ${jetsOnOrder(me().team).join(', ')} s</span>` : ''}<button data-t="jeep" class="${tool === 'jeep' ? 'on' : ''}">Call a 4x4 · ${COST.jeep}</button><button data-t="drop" class="${tool === 'drop' ? 'on' : ''}">Supply drop · ${cost}</button>` : ''}
      ${canSpawn ? `<button data-t="arty" class="${tool === 'arty' ? 'on' : ''}" ${V.arty?.left ? '' : 'disabled'}>Artillery · ${V.arty?.left ?? 0} rounds left${!isCmd && V.arty?.wait ? ` · ready in ${V.arty.wait} s` : ''}</button>` : ''}
    </div><div class="note">${tool === 'none' ? 'Pick an order, then click the map.' : tool === 'spawn' ? 'Click anywhere on land. The enemy can shoot, blow up or take apart spawn points they find.' : tool === 'remove' ? 'Click one of your spawn points (no refund).' : tool === 'arty' ? `Click anywhere on the map. The ${V.arty?.guns?.length || 5} guns at HQ fire ${artyN} round${artyN > 1 ? 's' : ''}; they land 12 s plus about 3 s per kilometre later, spread round the spot. Anyone near the spot is warned 3 s before. Keep your own men clear.${isCmd ? '' : ` Officers can fire up to ${V.arty?.omax || 6} rounds, then wait 90 s before the next mission.`}` : tool === 'jeep' ? `Click a place your team controls: HQ, a spawn point${amAtt ? ' or a finished objective' : ' or one of your sites'}. It leaves HQ after 30 s with a driver.` : `Click a place your team controls. It lands after 20 s.`}</div>`;
  }
  if (canSpawn && tool === 'arty') {
    const left = V.arty?.left || 0; artyN = Math.max(1, Math.min(artyN, maxN(V), left || 1));
    h += `<h4>Fire mission</h4><div class="row"><span>Rounds to fire</span><button data-an="-1">−</button><b>${artyN}</b><button data-an="1">+</button></div>
      <div class="note">Guns: ${(V.arty?.guns || []).map((n, i) => `#${i + 1} ${n}`).join(' · ')}${V.fm?.length ? ` · mission under way (${esc(V.fm[0].who || 'called')}): ${V.fm[0].left} to land${V.fm[0].t ? `, first in ${V.fm[0].t} s` : ''}` : ''}${!isCmd && V.arty?.wait ? ` · <span class="warn">your next mission in ${V.arty.wait} s</span>` : ''}</div>`;
  }
  if (isCmd && tool === 'drop') {
    const row = (label, val, key, sub) => `<div class="row"><span>${esc(label)}</span><button data-d="${key}" data-s="${sub}" data-v="-1">−</button><b>${val}</b><button data-d="${key}" data-s="${sub}" data-v="1">+</button></div>`;
    h += `<h4>In the drop</h4>${[...PRIMARIES, ...LAUNCHERS, ...PISTOLS].map(id => row(WEAPONS[id].name, order.guns[id] || 0, 'gun', id)).join('')}
      ${row('Ammo boxes (every calibre)', order.ammo, 'ammo', '')}
      ${[['frag', 'Frag grenades'], ['smoke', 'Smoke grenades'], ['bandage', 'Bandages'], ['medkit', 'Medkits'], ['plate', 'Armour plates']].map(([k, n]) => row(n, order.gear[k] || 0, 'gear', k)).join('')}
      <div class="note">Crate ${COST.drop} + ${COST.gun} a weapon (with its attachments) + ${COST.ammo} an ammo box + ${COST.gear} an item · total <b>${cost}</b></div>`;
  }
  if (isCmd) {
    const req = (V.marks || []).filter(m => m.k === 'rq4' || m.k === 'rqd');
    h += `<h4>Requests from officers · ${req.length}</h4>${req.map(m => `<div class="row"><span>${m.k === 'rq4' ? '4x4' : 'Supplies'} · ${esc(m.who || '')}</span><button data-rq="${m.id}" data-how="${m.k === 'rq4' ? 'jeep' : 'drop'}">${m.k === 'rq4' ? `Send · ${COST.jeep}` : 'Send drop'}</button><button data-rx="${m.id}">✕</button></div>`).join('') || '<div class="note">None. Officers can ask for 4x4s and supplies from their map (M).</div>'}`;
  }
  if (isCmd) {
    const team = teamList().filter(a => C.hostId(a) !== V.cmd);
    h += `<h4>Officers · ${V.off.length} of ${V.offMax}</h4>${team.map(a => { const on = V.off.includes(C.hostId(a)); return `<div class="row"><span>${esc(a.name)}${a === me() ? ' (you)' : ''}</span><button data-o="${C.hostId(a)}">${on ? 'Officer ✓' : 'Appoint'}</button></div>`; }).join('')}`;
  } else {
    const cmd = teamList().find(a => C.hostId(a) === V.cmd);
    h += `<div class="note">Commander: ${cmd ? esc(cmd.name) : '—'} · officers: ${teamList().filter(a => V.off.includes(C.hostId(a))).map(a => esc(a.name)).join(', ') || '—'}</div>`;
  }
  h += `<h4>${amAtt ? 'Your objectives' : 'Sites to defend (you don\'t know which ones they\'re after)'}</h4>${objs}
    <div class="note">${note}</div><button id="cmdClose">${mode === 'respawn' ? 'Close (watch)' : `Back to the fight (${esc(C.kn('command'))} or Esc)`}</button>`;
  side.innerHTML = h;
  side.querySelectorAll('[data-jet]').forEach(b => b.onclick = () => { act({ a: 'jet', type: b.dataset.jet }); });
  side.querySelectorAll('[data-osp]').forEach(b => b.onclick = () => { act({ a: 'osprey' }); });
  side.querySelectorAll('[data-t]').forEach(b => b.onclick = () => { tool = tool === b.dataset.t ? 'none' : b.dataset.t; note = ''; render(); });
  side.querySelectorAll('[data-sp]').forEach(b => b.onclick = () => C.respawn(+b.dataset.sp));
  side.querySelectorAll('[data-rq]').forEach(b => b.onclick = () => act({ a: 'approve', id: +b.dataset.rq, how: b.dataset.how }));
  side.querySelectorAll('[data-rx]').forEach(b => b.onclick = () => act({ a: 'unmark', id: +b.dataset.rx }));
  side.querySelectorAll('[data-an]').forEach(b => b.onclick = () => { artyN = Math.max(1, Math.min(V.arty?.left || 1, maxN(V), artyN + +b.dataset.an)); render(); });
  side.querySelectorAll('[data-rd]').forEach(b => b.onclick = () => { const r = C.act({ a: 'redeploy', i: +b.dataset.rd }); if (r) answer(r); else { C.msg?.(r === null ? 'Redeploying in 10 s: stay still' : 'Asking to redeploy…'); C.close(); } });
  side.querySelectorAll('[data-o]').forEach(b => b.onclick = () => act({ a: 'off', id: +b.dataset.o }));
  side.querySelectorAll('[data-d]').forEach(b => b.onclick = () => {
    const k = b.dataset.d, sub = b.dataset.s, v = +b.dataset.v;
    if (k === 'gun') order.guns[sub] = Math.max(0, Math.min(8, (order.guns[sub] || 0) + v));
    else if (k === 'ammo') order.ammo = Math.max(0, Math.min(10, order.ammo + v));
    else order.gear[sub] = Math.max(0, Math.min(20, (order.gear[sub] || 0) + v));
    render();
  });
  document.getElementById('cmdClose').onclick = () => C.close();
}
// once a frame while open
export function updateOpsScreen(dt) {
  if (!open) return;
  if ((drawT -= dt) > 0 && !mv.dirty) return; drawT = 0.15;
  const V = C.view(); if (!V) return;
  if ((renT -= 0.15 * 6.6) <= 0) { renT = 1; const k = JSON.stringify([freeJets(me().team), freeJets(me().team, 'a10'), freeJets(me().team, 'v22'), V.budget, V.off, V.sp.length, (V.marks || []).filter(m => m.k[0] === 'r').length, V.arty?.left, V.arty?.wait, V.fm?.map(m => m.left + ':' + m.t), V.sites.map(s => s.st + s.fuse + s.held), V.time >> 2, me().lives]); if (k !== lastK) { lastK = k; render(); } }
  mv.render(me(), C.game, V, { pick: mode === 'respawn', spec: C.spec?.(), marks: V.marks || [], myId: C.myId(), from: me().alive ? me().p : V.hq[me().team], tip: (x, z) => { hover = { x, z }; return tipText(V); } });
}
function tipText(V) {
  return (tool !== 'none' ? `click to ${({ spawn: 'set a spawn point', jeep: 'send a 4x4', drop: 'drop supplies', remove: 'remove a spawn point', arty: `fire ${artyN} rounds (splash in ~${Math.round(12 + Math.hypot(hover.x - V.hq[me().team].x, hover.z - V.hq[me().team].z) / 330)} s)` })[tool]}` : mode === 'respawn' ? 'click a spawn point' : '');
}
let renT = 0, lastK = '';
export function opsAnswer(text) { if (open) { note = esc(text); render(); } }
