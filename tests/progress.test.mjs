// Ranks, XP and campaign unlocks (public/js/progress.js)
import assert from 'node:assert/strict';
const mem = {};
globalThis.localStorage = { getItem: k => mem[k] ?? null, setItem: (k, v) => { mem[k] = String(v); } };
const P = await import('../public/js/progress.js');

assert.equal(P.RANKS.length, 30);
assert.equal(P.RANKS[0].name, 'Recruit'); assert.equal(P.RANKS.at(-1).name, 'General of the Army');
for (let i = 1; i < P.RANKS.length; i++) {
  assert.ok(P.RANKS[i].xp > P.RANKS[i - 1].xp, 'XP rises every rank');
  if (i > 1) assert.ok(P.RANKS[i].xp - P.RANKS[i - 1].xp >= P.RANKS[i - 1].xp - P.RANKS[i - 2].xp, 'each rank takes at least as long as the one before');
}
assert.ok(P.RANKS.at(-1).xp >= 5e6, 'top rank takes many hundreds of hours');
assert.equal(P.getProgress().rank, 0);

// the starter kit is open; locked items are swapped for open ones in the campaign
const starter = { primary: 'k7', att: {}, secondary: 'none', secAtt: {}, sidearm: 'p9', satt: {} };
assert.deepEqual(P.lockedIn(starter), []);
const big = { primary: 'hk416', att: { optic: 'scope', muzzle: 'supp' }, secondary: 'rk7t', secAtt: {}, sidearm: 'deagle', satt: {} };
assert.ok(P.lockedIn(big).length >= 4);
const camp = P.campaignKit(big);
assert.deepEqual(P.lockedIn(camp), [], 'nothing locked survives campaignKit');
assert.equal(camp.secondary, 'none');

// XP is saved and promotions are reported
let heard = null; P.onProgress((p, n, why) => { heard = { p, n, why }; });
const p = P.addXP(P.RANKS[1].xp, 'test');
assert.equal(p.rank, 1); assert.ok(p.up); assert.equal(heard.why, 'test');
assert.equal(JSON.parse(mem['cc-progress']).xp, P.RANKS[1].xp);
P._setXP(P.RANKS.at(-1).xp + 5);
assert.ok(P.getProgress().max); assert.deepEqual(P.lockedIn(big), [], 'everything open at the top');

// longer and bigger modes pay more
assert.ok(P.MODE_XP.tdm < P.MODE_XP.front && P.MODE_XP.front < P.MODE_XP.ops && P.MODE_XP.ops < P.MODE_XP.camp);
assert.ok(P.lengthMul(30) > P.lengthMul(10) && P.lengthMul(10) > P.lengthMul(3));
console.log('progress: ok');
