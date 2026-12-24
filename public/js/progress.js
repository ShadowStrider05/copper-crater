// Your rank, your experience (XP) and what the campaign lets you carry. Pure JS, no three.js, so tests and other
// modules can use it. Saved on this computer ('cc-progress'); in the launcher, per Windows account like settings.
//
// Shared contract (menus thread + campaign thread):
//   RANKS            [{ name, short, xp }]  xp = total experience needed for that rank (first is 0)
//   getProgress()    { xp, rank, rankName, short, next, toNext, frac, max }
//   addXP(n, why)    adds experience, saves, tells listeners; returns the new progress (and .up when ranked up)
//   onProgress(cb)   cb(progress, gained, why) after each change
//   UNLOCKS          { itemId: rank index } for the CAMPAIGN only. Item ids: weapon ids from data.js WEAPONS,
//                    attachments as 'optic:<id>', 'muzzle:<id>', 'under:<id>', 'mag:<id>'. Anything not listed is open.
//   isUnlocked(id)   in the campaign. Every other mode keeps everything open.
//   lockedIn(kit)    the locked items a loadout carries [{ id, label, rank }]
//   campaignKit(kit) the same loadout with every locked item swapped for an open one
import { WEAPONS, OPTICS, ATTACH } from './data.js';
import { KIT_SLOTS } from './supplies.js';

// William's ladder (Dec 24): 30 ranks, Recruit to General of the Army, no tiers.
const NAMES = [
  ['Recruit', 'RCT'], ['Private', 'PVT'], ['Private Second Class', 'PV2'], ['Private First Class', 'PFC'], ['Specialist', 'SPC'],
  ['Corporal', 'CPL'], ['Sergeant', 'SGT'], ['Staff Sergeant', 'SSG'], ['Sergeant First Class', 'SFC'],
  ['Master Sergeant', 'MSG'], ['First Sergeant', '1SG'], ['Sergeant Major', 'SGM'], ['Command Sergeant Major', 'CSM'],
  ['Sergeant Major of the Army', 'SMA'], ['Warrant Officer 1', 'WO1'], ['Chief Warrant Officer 2', 'CW2'],
  ['Chief Warrant Officer 3', 'CW3'], ['Chief Warrant Officer 4', 'CW4'], ['Chief Warrant Officer 5', 'CW5'],
  ['Second Lieutenant', '2LT'], ['First Lieutenant', '1LT'], ['Captain', 'CPT'], ['Major', 'MAJ'], ['Lieutenant Colonel', 'LTC'],
  ['Colonel', 'COL'], ['Brigadier General', 'BG'], ['Major General', 'MG'], ['Lieutenant General', 'LTG'], ['General', 'GEN'],
  ['General of the Army', 'GA'],
];
// XP needed grows smoothly: Private in one short match, Sergeant after about 14 hours, Captain after about 350,
// General of the Army after roughly 800 hours of steady play (about 10,000 XP an hour: kills, wins, time).
export const XP_TOP = 8000000;
const CURVE = 2.6;
const nice = n => n < 10000 ? Math.round(n / 100) * 100 : n < 100000 ? Math.round(n / 500) * 500 : Math.round(n / 5000) * 5000;
export const RANKS = NAMES.map(([name, short], i) => ({ name, short, xp: i ? nice(XP_TOP * Math.pow(i / (NAMES.length - 1), CURVE)) : 0 }));
// what each thing is worth (the campaign adds its own sources with addXP)
export const XP = { kill: 100, head: 50, assist: 50, score: 1, minute: 40, finish: 400, win: 600 };
// bigger, longer modes pay more for everything (William, Dec 24): TDM least, then Frontline, Operations, the campaign most
export const MODE_XP = { tdm: 1, front: 1.25, ops: 1.5, camp: 2, range: 0 };
// finishing and winning pay more for longer matches: half for 5 minutes or less, full at 10, up to 3x at 30 or more
export const lengthMul = mins => Math.min(3, Math.max(0.5, mins / 10));

// What the campaign makes you earn. Starter kit: M4A1 as it comes (red dot, flash hider, vertical grip), M9, standard mags.
// Every gun and attachment is open by Sergeant Major of the Army (about 100 hours); the ranks above are for standing.
export const UNLOCKS = {
  // rifles and SMGs
  ak47: 1, mp5: 2, kr74: 3, hk416: 4, v45: 5, pdw: 6, br: 8,
  // shotguns, machine guns, marksman and sniper rifles
  s12: 2, s20: 6, rpk: 5, l249: 7, pkm: 9, l240: 10, dmr: 6, svd: 7, m24: 8, r338: 11, r50: 13,
  // launchers
  gl40: 4, rk7: 5, rk7f: 6, cg84: 10, rk7t: 12,
  // pistols
  mp18: 3, r357: 4, deagle: 8,
  // attachments
  'optic:holo': 2, 'optic:x3': 4, 'optic:scope': 6,
  'muzzle:comp': 3, 'muzzle:supp': 7,
  'under:agrip': 4, 'under:bipod': 5,
  'mag:fast': 3, 'mag:ext': 4,
};

const KEY = 'cc-progress';
const st = { xp: 0 };
try { const s = JSON.parse(globalThis.localStorage?.getItem(KEY) || 'null'); if (s && Number.isFinite(s.xp)) st.xp = Math.max(0, s.xp); } catch {}
const save = () => { try { globalThis.localStorage?.setItem(KEY, JSON.stringify(st)); } catch {} };
const subs = new Set();

export function rankOf(xp) { let r = 0; for (let i = 0; i < RANKS.length; i++) if (xp >= RANKS[i].xp) r = i; return r; }
export function getProgress() {
  const r = rankOf(st.xp), max = r === RANKS.length - 1, cur = RANKS[r], nx = RANKS[r + 1];
  return { xp: st.xp, rank: r, rankName: cur.name, short: cur.short, next: nx ? nx.name : null, toNext: nx ? nx.xp - st.xp : 0, frac: nx ? (st.xp - cur.xp) / (nx.xp - cur.xp) : 1, max };
}
export function addXP(n, why = '') {
  n = Math.round(+n || 0); if (n <= 0) return getProgress();
  const before = rankOf(st.xp);
  st.xp += n; save();
  const p = getProgress(); p.up = p.rank > before;
  for (const cb of subs) { try { cb(p, n, why); } catch (e) { console.error(e); } }
  return p;
}
export function onProgress(cb) { subs.add(cb); return () => subs.delete(cb); }

export const rankFor = id => UNLOCKS[id] || 0;
export const isUnlocked = (id, xp = st.xp) => rankOf(xp) >= rankFor(id);
export function itemLabel(id) {
  if (WEAPONS[id]) return WEAPONS[id].name;
  const [slot, v] = id.split(':');
  if (slot === 'optic') return OPTICS[v]?.name || id;
  return ATTACH[slot]?.[v]?.name || id;
}
// every item the armory shows, in groups
export function catalog() {
  const groups = [['Primary weapons', KIT_SLOTS[0][2]], ['Launchers', KIT_SLOTS[1][2].filter(x => x !== 'none' && !KIT_SLOTS[0][2].includes(x))], ['Sidearms', KIT_SLOTS[2][2]]];
  const out = groups.map(([name, ids]) => ({ name, items: ids.filter(id => WEAPONS[id]).map(id => ({ id, label: WEAPONS[id].name, sub: `${WEAPONS[id].cls} · ${WEAPONS[id].cal}`, rank: rankFor(id) })) }));
  out.push({ name: 'Attachments', items: [
    ...Object.keys(OPTICS).map(v => ['optic:' + v, 'Optic']),
    ...['muzzle', 'under', 'mag'].flatMap(s => Object.keys(ATTACH[s]).map(v => [s + ':' + v, { muzzle: 'Muzzle', under: 'Underbarrel', mag: 'Magazine' }[s]])),
  ].filter(([id]) => !/:(none|std)$/.test(id)).map(([id, sub]) => ({ id, label: itemLabel(id), sub, rank: rankFor(id) })) });
  for (const g of out) g.items.sort((a, b) => a.rank - b.rank);
  return out;
}
const ATT_SLOTS = ['optic', 'muzzle', 'under', 'mag'];
const filled = (id, att) => ({ ...(WEAPONS[id]?.def || {}), ...(att || {}) });
export function lockedIn(kit, xp = st.xp) {
  const out = [], seen = new Set();
  const add = id => { if (!seen.has(id) && !isUnlocked(id, xp)) { seen.add(id); out.push({ id, label: itemLabel(id), rank: rankFor(id) }); } };
  for (const [slot, attKey] of KIT_SLOTS) {
    const id = kit?.[slot]; if (!id || id === 'none' || !WEAPONS[id]) continue;
    add(id);
    const a = filled(id, kit[attKey]);
    for (const s of ATT_SLOTS) if (a[s] && WEAPONS[id].slots?.[s]?.length > 1) add(s + ':' + a[s]);
  }
  return out;
}
export function campaignKit(kit, xp = st.xp) {
  const k = { ...kit };
  const START = { primary: 'k7', secondary: 'none', sidearm: 'p9' };
  for (const [slot, attKey, ids] of KIT_SLOTS) {
    let id = k[slot] || START[slot];
    if (id !== 'none' && (!WEAPONS[id] || !isUnlocked(id, xp))) {
      // the nearest open gun of the same class, else the starter
      const cls = WEAPONS[id]?.cls;
      id = ids.find(x => x !== 'none' && WEAPONS[x]?.cls === cls && isUnlocked(x, xp)) || START[slot];
      k[attKey] = {};
    }
    k[slot] = id;
    if (id === 'none' || !WEAPONS[id]) continue;
    const w = WEAPONS[id], a = filled(id, k[attKey]);
    for (const s of ATT_SLOTS) {
      const opts = w.slots?.[s]; if (!opts || opts.length < 2) continue;
      if (!isUnlocked(s + ':' + a[s], xp)) a[s] = opts.find(v => isUnlocked(s + ':' + v, xp)) || opts[0];
    }
    k[attKey] = a;
  }
  return k;
}
// for tests
export function _setXP(n) { st.xp = Math.max(0, n | 0); }
