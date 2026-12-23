// The quiet update path (public/js/update.js): finds a newer build, downloads it in the background, then says it's ready.
import assert from 'node:assert/strict';
import test from 'node:test';

const ORIGIN = 'https://coppercrater.pages.dev';
function fakeSite(files) {
  const got = [];
  globalThis.fetch = async (url, opt = {}) => {
    const u = new URL(url, ORIGIN + '/'); got.push({ url: u.pathname, cache: opt.cache });
    const body = files[u.pathname];
    if (body === undefined) return { ok: false, status: 404, headers: new Map(), arrayBuffer: async () => new ArrayBuffer(0), json: async () => null };
    const bytes = new TextEncoder().encode(typeof body === 'string' ? body : JSON.stringify(body));
    return { ok: true, status: 200, headers: new Map([['etag', 'x']]), arrayBuffer: async () => bytes.buffer, json: async () => JSON.parse(new TextDecoder().decode(bytes)) };
  };
  return got;
}
function setup(build, session = {}) {
  globalThis.CC_BUILD = build;
  globalThis.location = { href: ORIGIN + '/#valley', origin: ORIGIN, reload() {} };
  const store = { ...session };
  globalThis.sessionStorage = { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = v; }, removeItem: k => { delete store[k]; } };
  globalThis.performance = { getEntriesByType: () => [{ name: ORIGIN + '/img/cockpit.webp' }, { name: 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js' }] };
  globalThis.document = { hidden: false, addEventListener() {} };
  return store;
}
let n = 0;
const load = () => import('../public/js/update.js?t=' + (n++));
const wait = async (f, ms = 3000) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) throw new Error('timed out'); await new Promise(r => setTimeout(r, 20)); } };

const site = b => ({
  '/version.json': { b },
  '/': `<script>window.CC_BUILD = '${b}';</script>`,
  '/js/main.js': `import * as THREE from 'three';\nimport { a } from './a.js';\nexport { b } from "./b.js";\nconst c = () => import('./c.js');`,
  '/js/a.js': `import { b } from './b.js'; export const a = 1;`,
  '/js/b.js': 'export const b = 2;', '/js/c.js': 'export const c = 3;',
  '/sfx/manifest.json': { crack: ['sfx/crack_1.mp3'] }, '/sfx/crack_1.mp3': 'mp3', '/img/cockpit.webp': 'img',
});

test('build numbers and imports', async () => {
  setup('100'); const U = await load();
  assert.ok(!U.UPD.back); assert.ok(U.newer('101', '100')); assert.ok(!U.newer('100', '100')); assert.ok(!U.newer('dev', '100')); assert.ok(!U.newer('101', 'dev'));
  const deps = U.importsOf(site('1')['/js/main.js'], ORIGIN + '/js/main.js');
  assert.deepEqual(deps, [ORIGIN + '/js/a.js', ORIGIN + '/js/b.js', ORIGIN + '/js/c.js']);
});

test('who may join whom', async () => {
  setup('100'); const U = await load();
  assert.equal(U.joinVerdict('100', '100'), null);
  assert.equal(U.joinVerdict('100', '90'), 'old');
  assert.equal(U.joinVerdict('100', null), 'old');
  assert.equal(U.joinVerdict('100', '110'), 'host-old');
  assert.equal(U.joinVerdict('dev', '110'), null);
  assert.equal(U.joinVerdict('100', 'dev'), null);
});

test('a newer build downloads in the background, then is ready to switch to', async () => {
  setup('100'); const got = fakeSite(site('105')); const U = await load();
  let swapped = 0, staged = null;
  U.initUpdates({ swapSounds: async () => { swapped++; return 1; }, staged: b => { staged = b; } });
  assert.equal(U.readyToSwitch(), null);
  await U.checkUpdate();
  await wait(() => staged);
  assert.equal(staged, '105'); assert.equal(U.readyToSwitch(), '105'); assert.equal(swapped, 1); assert.equal(U.UPD.sounds, 1);
  const paths = got.map(g => g.url);
  for (const p of ['/', '/js/main.js', '/js/a.js', '/js/b.js', '/js/c.js', '/sfx/manifest.json', '/sfx/crack_1.mp3', '/img/cockpit.webp']) assert.ok(paths.includes(p), p);
  assert.ok(got.filter(g => g.url !== '/version.json').every(g => g.cache === 'no-cache'));
  assert.equal(paths.filter(p => p === '/js/b.js').length, 1, 'each file once');
});

test('the same build, or a page the website has not updated yet, is not switched to', async () => {
  setup('105'); fakeSite(site('105')); let U = await load(); await U.checkUpdate(); assert.equal(U.UPD.latest, null); assert.equal(U.readyToSwitch(), null);
  setup('100'); const s = site('106'); s['/'] = `<script>window.CC_BUILD = '100';</script>`; fakeSite(s); U = await load();
  await U.checkUpdate(); await wait(() => !U.UPD.busy && U.UPD.tries === 1);
  assert.equal(U.UPD.staged, null); assert.equal(U.readyToSwitch(), null);
});

test('after a switch that landed on the old page again, that build waits instead of looping', async () => {
  const store = setup('100', { 'cc-upd': JSON.stringify({ from: '100', to: '107', t: Date.now() }) });
  fakeSite(site('107')); const U = await load();
  assert.equal(store['cc-upd'], undefined); assert.ok(U.UPD.back);
  let staged = null; U.initUpdates({ staged: b => { staged = b; } });
  await U.checkUpdate(); await wait(() => staged);
  assert.equal(U.readyToSwitch(), null, 'skipped for now');
  U.switchTo('107'); assert.equal(JSON.parse(store['cc-upd']).to, '107');
});

test('a dev copy never checks', async () => {
  setup('dev'); const got = fakeSite(site('105')); const U = await load();
  await U.checkUpdate(); assert.equal(got.length, 0); assert.ok(!U.live());
});
