import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from '../public/js/data.js';
import { newCargo, planCargo } from '../public/js/supplies.js';

const rifle = { primary: 'k7', secondary: 'none', sidearm: 'p9' };
const equip = lo => {
  const weps = [build(lo.primary, lo.att), ...(lo.secondary === 'none' ? [] : [build(lo.secondary, lo.secAtt)]), build(lo.sidearm, lo.satt)];
  return { weps, ammo: weps.map(w => ({ mag: w.mag, reserve: w.reserve })), eq: {} };
};

test('a teammate sees depleted guns and attachments, but another 4x4 has its own stock', () => {
  const differentJeep = newCargo();
  const lo = { ...rifle, primary: 'kr74', att: { optic: 'x3' } };
  const first = planCargo(newCargo(), equip(rifle), lo);
  assert.equal(first.cargo.guns.kr74, 0);
  assert.equal(first.cargo.attachments['kr74:optic:x3'], 0);
  assert.match(planCargo(first.cargo, equip(rifle), lo).error, /out of stock/);
  assert.ok(planCargo(differentJeep, equip(rifle), lo).loadout);
  const returned = planCargo(first.cargo, equip(lo), rifle);
  assert.equal(returned.cargo.guns.kr74, 1);
  assert.equal(returned.cargo.attachments['kr74:optic:x3'], 1);
});

test('an accessory can run out independently of the weapon, and a failed swap changes nothing', () => {
  const stock = newCargo();
  stock.attachments['kr74:optic:x3'] = 0;
  const before = structuredClone(stock);
  const result = planCargo(stock, equip(rifle), { ...rifle, primary: 'kr74', att: { optic: 'x3' } });
  assert.match(result.error, /attachment/);
  assert.deepEqual(stock, before);
});

test('resupply uses only available rounds and gear, with separate stocks for RPG variants', () => {
  const stock = newCargo();
  const player = equip(rifle);
  stock.ammo['5.56'] = 2;
  stock.gear.bandage = 1;
  player.ammo[0] = { mag: 4, reserve: 0 };
  let result = planCargo(stock, player, { ...rifle, secondary: 'rk7f' });
  assert.deepEqual(result.ammo[0], { mag: 4, reserve: 2, chambered: true });
  assert.equal(result.cargo.ammo['5.56'], 0);
  assert.equal(result.eq.bandage, 1);
  assert.equal(result.cargo.gear.bandage, 0);
  assert.equal(result.ammo[1].mag + result.ammo[1].reserve, 3);
  assert.equal(result.cargo.ammo.rk7f, 2);
  assert.equal(result.cargo.ammo.rk7, 5);
  result = planCargo(result.cargo, equip(rifle), { ...rifle, secondary: 'none' });
  assert.equal(result.eq.bandage, 0);
});

import { rearmPulse, truckCargo, cargoStock, restockStep, applyRestock, TRUCK_STOCK, roundCost } from '../public/js/supplies.js';
test('an ammo truck carries two of every gun and 20 of each RPG rocket', () => {
  const c = truckCargo();
  assert.ok(Object.values(c.guns).every(n => n === 2));
  for (const k of ['rk7', 'rk7f', 'rk7t']) assert.equal(c.ammo[k], 20);
  assert.equal(cargoStock(c), TRUCK_STOCK);
});
test('the truck hands out a magazine a weapon at a time from its own stock, and stops at a full reserve', () => {
  const c = truckCargo(), p = equip({ primary: 'k7', secondary: 'rk7', sidearm: 'p9' });
  p.ammo[0].reserve = 0; p.ammo[1].reserve = 0; p.eq = { frag: 0, smoke: 1 };
  const r = rearmPulse(p.weps, p.ammo, p.eq, c);
  assert.equal(r.give[0], p.weps[0].mag); assert.equal(r.give[1], 1); assert.equal(r.give[2], 0);
  assert.deepEqual(r.gear, { frag: 1 }); assert.equal(r.take.rk7, 1);
  assert.equal(r.cost, p.weps[0].mag + roundCost(p.weps[1]) + 25);
  const full = equip({ primary: 'k7', secondary: 'none', sidearm: 'p9' }); full.eq = { frag: 2, smoke: 1 };
  const none = rearmPulse(full.weps, full.ammo, full.eq, c);
  assert.equal(none.cost, 0); assert.equal(none.needed, false);
});
test('out of a calibre gives nothing of it; HQ makes the load up again a step at a time', () => {
  const c = truckCargo(), p = equip({ primary: 'k7', secondary: 'none', sidearm: 'p9' });
  p.ammo[0].reserve = 0; p.eq = { frag: 2, smoke: 1 }; c.ammo['5.56'] = 7;
  assert.equal(rearmPulse(p.weps, p.ammo, p.eq, c).give[0], 7);
  c.ammo['5.56'] = 0; const e = rearmPulse(p.weps, p.ammo, p.eq, c); assert.equal(e.cost, 0); assert.equal(e.needed, true);
  c.guns.k7 = 0; const st = restockStep(c); assert.ok(st.share > 0 && st.guns === 1);
  applyRestock(c, st.add); assert.ok(c.ammo['5.56'] > 0 && c.guns.k7 === 1);
  let k = 0; while (!restockStep(c).empty && k++ < 200) applyRestock(c, restockStep(c).add);
  assert.ok(k < 120); assert.equal(cargoStock(c), TRUCK_STOCK);
});
