// New versions of the game, quietly: notice a new build on the website, download it in the background while you play,
// swap in recorded sounds that changed straight away, and let main.js switch to the new code at a natural break
// (end of a match, the menu, the lobby) with no question asked. Code is never swapped in the middle of a match:
// every player in a match has to run the same build, or the host and the joiners would disagree about the game.

export const BUILD = String(globalThis.CC_BUILD || 'dev');
export const UPD = {
  latest: null,     // newest build the website says it has
  staged: null,     // that build is downloaded and waiting for a break
  busy: false,      // downloading now
  tries: 0,         // failed downloads of `latest`
  skip: null,       // a build that we already reloaded into once but the website still served the old page for
  sounds: 0,        // recorded sounds already swapped in from the new build
  back: false,      // this page was loaded by a quiet switch (so the game carries on past the loading screen by itself)
};
const sleep = ms => new Promise(r => setTimeout(r, ms));
const later = (f, ms) => { const t = setTimeout(f, ms); t?.unref?.(); return t; }; // (unref: lets the tests exit)
const num = b => (/^\d+$/.test(String(b)) ? Number(b) : NaN);
// is build a newer than build b? (builds are numbers; 'dev' and anything odd never counts)
export const newer = (a, b) => { const x = num(a), y = num(b); return Number.isFinite(x) && Number.isFinite(y) && x > y; };
export const live = () => BUILD !== 'dev' && Number.isFinite(num(BUILD));
// can a joiner on build `j` play in a match hosted on build `h`? null = yes; 'old' = the joiner must update first;
// 'host-old' = the joiner is newer and has to wait for the host to switch. A copy without a build number ('dev') always may.
export function joinVerdict(h, j) {
  if (!Number.isFinite(num(h))) return null;
  if (j == null || j === '') return 'old'; // a game from before builds were compared
  if (!Number.isFinite(num(j)) || String(j) === String(h)) return null;
  return newer(h, j) ? 'old' : 'host-old';
}

// after a switch the new page should carry the build we switched to; if the website served the old page again
// (its edge can lag a few seconds behind a deploy), don't switch again for that build straight away
try {
  const s = JSON.parse(sessionStorage.getItem('cc-upd') || 'null'); sessionStorage.removeItem('cc-upd');
  UPD.back = !!(s && Date.now() - s.t < 300000);
  if (s && s.to && String(s.to) !== BUILD && Date.now() - s.t < 300000 && !newer(BUILD, s.to)) UPD.skip = { b: String(s.to), until: Date.now() + 120000 };
} catch {}

let hooks = { swapSounds: null, staged: null, low: () => false };
export function initUpdates(h) { hooks = { ...hooks, ...h }; }

// ask the website which build it has now (a tiny file, never from a cache)
export async function checkUpdate() {
  if (!live()) return null;
  try {
    const r = await fetch('version.json?t=' + Date.now(), { cache: 'no-store' }); if (!r.ok) return null;
    const v = await r.json(); const b = v && v.b != null ? String(v.b) : null;
    if (b && newer(b, BUILD) && (!UPD.latest || newer(b, UPD.latest))) { UPD.latest = b; UPD.staged = null; UPD.tries = 0; }
    if (UPD.latest && !UPD.staged && !UPD.busy) download(UPD.latest);
    return b;
  } catch { return null; }
}

// the files of the page as the website has them now, one at a time and politely, so the browser keeps them
// and the switch later is quick (most come back as "unchanged"). Returns how many were fetched.
async function grab(url, set) {
  const r = await fetch(url, { cache: 'no-cache', credentials: 'same-origin', priority: 'low' });
  if (!r.ok) throw new Error(url + ' ' + r.status);
  const body = await r.arrayBuffer(); set?.add(url);
  return { r, body };
}
const pageUrl = () => location.href.split('#')[0];
const same = u => { try { const x = new URL(u, location.href); return x.origin === location.origin ? x.href.split('#')[0] : null; } catch { return null; } };
// every module the game's code pulls in, followed from js/main.js
const IMPORT_RE = /\b(?:import|export)\b[^'"`;]*?\bfrom\s*['"]([^'"]+)['"]|\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)|\bimport\s+['"]([^'"]+)['"]/g;
export function importsOf(src, base) {
  const out = [];
  for (const m of src.matchAll(IMPORT_RE)) { const s = m[1] || m[2] || m[3]; if (s && /^\.{0,2}\//.test(s)) { const u = same(new URL(s, base).href); if (u) out.push(u); } }
  return out;
}

async function download(target) {
  UPD.busy = true;
  try {
    const gap = () => sleep(hooks.low() ? 400 : 120);
    const done = new Set();
    // the page itself first: it must already be the new build, or the website hasn't caught up yet
    const page = await grab(pageUrl());
    const html = new TextDecoder().decode(page.body);
    if (!html.includes(`CC_BUILD = '${target}'`)) throw new Error('page not updated yet');
    await gap();
    // the code, module by module
    const queue = [same(new URL('js/main.js', pageUrl()).href)];
    while (queue.length) {
      const u = queue.shift(); if (!u || done.has(u)) continue;
      const { body } = await grab(u, done);
      for (const n of importsOf(new TextDecoder().decode(body), u)) if (!done.has(n)) queue.push(n);
      await gap();
    }
    // recorded sounds and pictures
    const man = same(new URL('sfx/manifest.json', pageUrl()).href);
    let list = [];
    try { const { body } = await grab(man, done); const m = JSON.parse(new TextDecoder().decode(body)); list = Object.values(m).flat().map(u => same(new URL(u, pageUrl()).href)); } catch {}
    // and anything else this page has loaded from the website (icons, the cockpit picture, ...)
    for (const e of performance.getEntriesByType?.('resource') || []) { const u = same(e.name); if (u && !/version\.json/.test(u) && !/\?/.test(u)) list.push(u); }
    for (const u of list) { if (!u || done.has(u)) continue; try { await grab(u, done); } catch {} await gap(); }
    if (UPD.latest !== target) return; // an even newer build turned up meanwhile; that one downloads next
    UPD.staged = target;
    // sounds can change under a running match: only the next sound played uses the new recording
    try { UPD.sounds += (await hooks.swapSounds?.()) || 0; } catch {}
    hooks.staged?.(target);
  } catch {
    UPD.tries++;
  } finally {
    UPD.busy = false;
    // try again in a while (a failed download still lets the switch happen later: the browser fetches what it needs then)
    if (UPD.latest && !UPD.staged && UPD.latest !== target) download(UPD.latest);
    else if (UPD.latest === target && !UPD.staged && UPD.tries < 3) later(() => { if (!UPD.staged && !UPD.busy) download(UPD.latest); }, 30000 * UPD.tries);
  }
}

// ready to switch: downloaded (or the download kept failing), and not a build we just tried and didn't get
export function readyToSwitch() {
  const b = UPD.staged || (UPD.tries >= 3 ? UPD.latest : null);
  if (!b) return null;
  if (UPD.skip && UPD.skip.b === b && Date.now() < UPD.skip.until) return null;
  return b;
}
// switch now: remember where we were going, then load the new build
export function switchTo(b) {
  try { sessionStorage.setItem('cc-upd', JSON.stringify({ from: BUILD, to: String(b || UPD.latest || ''), t: Date.now() })); } catch {}
  location.reload();
}

// look again whenever the game comes back to the front, and every minute
export function startChecks() {
  if (!live()) return;
  setTimeout(checkUpdate, 15000); setInterval(checkUpdate, 60000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) checkUpdate(); });
}
