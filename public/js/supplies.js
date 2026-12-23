import { WEAPONS, PRIMARIES, SECONDARIES, PISTOLS, build } from './data.js';

export const KIT_SLOTS = [
  ['primary', 'att', PRIMARIES], ['secondary', 'secAtt', SECONDARIES], ['sidearm', 'satt', PISTOLS],
];
const BUILT_IN = { optic: 'iron', muzzle: 'none', under: 'none', mag: 'std' };
const GEAR_LIMITS = { frag: 2, smoke: 1, bandage: 3, medkit: 1, plate: 2 };
const attachmentKey = (id, slot, value) => `${id}:${slot}:${value}`;
export const supplyCaliber = w => w.def.cal === 'rocket' ? w.id : w.def.cal;
export const stockedAttachment = (id, slot, value) => value === BUILT_IN[slot] ? null : attachmentKey(id, slot, value);

export function newCargo() {
  const guns = {}, attachments = {}, ammo = {};
  for (const [id, w] of Object.entries(WEAPONS)) {
    guns[id] = 1;
    ammo[supplyCaliber({ id, def: w })] = w.cal === 'rocket' ? 5 : 2000;
    for (const [slot, values] of Object.entries(w.slots)) for (const value of values) {
      const key = stockedAttachment(id, slot, value);
      if (key) attachments[key] = 1;
    }
  }
  return { guns, attachments, ammo, gear: Object.fromEntries(Object.keys(GEAR_LIMITS).map(k => [k, 10])) };
}

function kitOf(lo) {
  const kit = {}, weapons = [];
  for (const [slot, att, allowed] of KIT_SLOTS) {
    const id = lo?.[slot] || (slot === 'secondary' ? 'none' : null);
    if (!allowed.includes(id)) return null;
    kit[slot] = id;
    if (id === 'none') { kit[att] = {}; continue; }
    const def = WEAPONS[id];
    const w = build(id, Object.fromEntries(Object.keys(def.slots).map(k => [k, lo[att]?.[k] ?? def.def[k]])));
    kit[att] = w.att;
    weapons.push(w);
  }
  return { kit, weapons };
}

function stockKit(stock, weapons, amount) {
  for (const w of weapons) {
    stock.guns[w.id] += amount;
    for (const slot of Object.keys(w.def.slots)) {
      const key = stockedAttachment(w.id, slot, w.att[slot]);
      if (key) stock.attachments[key] += amount;
    }
  }
}

export function planCargo(stock, actor, loadout, reportedAmmo) {
  const next = kitOf(loadout);
  if (!next) return { error: 'Choose a valid 4x4 loadout' };
  if (reportedAmmo !== undefined && (!Array.isArray(reportedAmmo) || reportedAmmo.length !== actor.weps.length
    || reportedAmmo.some(m => !m || !Number.isSafeInteger(m.mag) || m.mag < 0 || !Number.isSafeInteger(m.reserve) || m.reserve < 0))) {
    return { error: 'Ammo changed. Reopen the 4x4 and try again' };
  }
  const previous = actor.weps;
  const cargo = Object.fromEntries(Object.entries(stock).map(([k, v]) => [k, { ...v }]));
  stockKit(cargo, previous, 1);
  stockKit(cargo, next.weapons, -1);
  const missingGun = Object.keys(cargo.guns).find(k => cargo.guns[k] < 0);
  if (missingGun) return { error: `${WEAPONS[missingGun].name} is out of stock in this 4x4` };
  const missingAttachment = Object.keys(cargo.attachments).find(k => cargo.attachments[k] < 0);
  if (missingAttachment) return { error: `An attachment for ${WEAPONS[missingAttachment.split(':')[0]].name} is out of stock` };

  const matched = next.weapons.map((w, i) => previous[i]?.id === w.id ? i : -1);
  const spare = previous.map((_, i) => i).filter(i => !matched.includes(i));
  for (const [i, w] of next.weapons.entries()) {
    if (matched[i] >= 0) continue;
    const index = spare.findIndex(j => previous[j].id === w.id);
    if (index >= 0) [matched[i]] = spare.splice(index, 1);
  }
  const ammo = next.weapons.map((w, i) => {
    const caliber = supplyCaliber(w);
    const take = n => { const count = Math.min(n, cargo.ammo[caliber]); cargo.ammo[caliber] -= count; return count; };
    const j = matched[i];
    if (j < 0) return { mag: take(w.mag), reserve: take(w.reserve), chambered: true };
    const budget = actor.ammo[j], rounds = reportedAmmo?.[j] || budget;
    const cap = w.mag + (w.def.bolt || w.def.pump || w.launcher ? 0 : 1);
    const total = Math.min(rounds.mag + rounds.reserve, budget.mag + budget.reserve);
    const mag = Math.min(rounds.mag, total, cap, previous[j].mag + 1);
    const reserve = total - mag;
    return { mag, reserve: reserve + take(Math.max(0, w.reserve - reserve)), chambered: rounds.chambered !== false };
  });
  const eq = { ...actor.eq };
  for (const [k, limit] of Object.entries(GEAR_LIMITS)) {
    const count = Math.min(Math.max(0, (k === 'medkit' && actor.role === 'medic' ? 2 : limit) - (eq[k] || 0)), cargo.gear[k]);
    eq[k] = (eq[k] || 0) + count;
    cargo.gear[k] -= count;
  }
  return { cargo, loadout: next.kit, ammo, eq };
}

// ---------- the ammo truck: two of every gun and accessory, a big stock of each calibre, 20 of each RPG rocket
export const TRUCK_STOCK = 6000; // its load shown as a number from 0 to this (how full, weighted by what each round is worth)
const ROUND_COST = { rocket: 60, '40mm': 15, '.50': 3, '.338': 3, '12g': 2 };
const GEAR_VALUE = { frag: 25, smoke: 15, bandage: 5, medkit: 15, plate: 20 };
const isRocket = k => WEAPONS[k]?.cal === 'rocket';
const keyCost = k => isRocket(k) ? ROUND_COST.rocket : ROUND_COST[k] ?? 1;
export const roundCost = w => keyCost(supplyCaliber(w));
export function truckCargo() {
  const c = newCargo();
  for (const k of Object.keys(c.guns)) c.guns[k] = 2;
  for (const k of Object.keys(c.attachments)) c.attachments[k] = 2;
  for (const k of Object.keys(c.ammo)) c.ammo[k] = isRocket(k) ? 20 : k === '40mm' ? 60 : k === '.50' || k === '.338' ? 600 : 3000;
  for (const k of Object.keys(c.gear)) c.gear[k] = 20;
  return c;
}
export const TRUCK_FULL_CARGO = truckCargo();
// how much is aboard, by value: rounds and gear (the guns go back and forth, so they don't count)
export const cargoValue = c => Object.entries(c.ammo).reduce((n, [k, v]) => n + v * keyCost(k), 0) + Object.entries(c.gear).reduce((n, [k, v]) => n + v * (GEAR_VALUE[k] || 5), 0);
const FULL_VALUE = cargoValue(TRUCK_FULL_CARGO);
export const cargoStock = c => Math.round(cargoValue(c) / FULL_VALUE * TRUCK_STOCK);
// one hand-out at the truck: up to a magazine for each weapon (a rocket for a launcher) and a grenade if short, as far
// as the cargo goes (null cargo: a joiner's own check, as if there were plenty). Changes nothing:
// returns { give: [rounds per weapon], gear: { frag: 1 }, take: { calibre: n }, cost, needed }.
export function rearmPulse(weps, ammo, eq, cargo) {
  let cost = 0, needed = false;
  const left = cargo ? { ...cargo.ammo } : null, take = {};
  const give = weps.map((w, i) => {
    const r = ammo[i]?.reserve; if (!Number.isFinite(r)) return 0;
    const want = Math.max(0, Math.min(w.mag, w.reserve - r)); if (!want) return 0;
    needed = true;
    const k = supplyCaliber(w), n = left ? Math.min(want, Math.max(0, left[k] | 0)) : want;
    if (left) left[k] -= n; take[k] = (take[k] || 0) + n; cost += n * keyCost(k); return n;
  });
  const gear = {};
  for (const [k, max] of [['frag', 2], ['smoke', 1]]) {
    if ((eq?.[k] || 0) >= max) continue;
    needed = true;
    if (!cargo || cargo.gear[k] > 0) { gear[k] = 1; cost += GEAR_VALUE[k]; }
  }
  return { give, gear, take, cost, needed };
}
// a second at HQ: about 1/90 of what is missing comes back aboard; guns and accessories one at a time.
// Returns the refill (not applied) and its share of a full load's value, for pricing.
export function restockStep(c) {
  const F = TRUCK_FULL_CARGO, add = { ammo: {}, gear: {}, guns: {}, attachments: {} };
  let value = 0, guns = 0;
  for (const [k, full] of Object.entries(F.ammo)) { const n = Math.min(full - (c.ammo[k] || 0), Math.ceil(full / 90)); if (n > 0) { add.ammo[k] = n; value += n * keyCost(k); } }
  for (const [k, full] of Object.entries(F.gear)) { const n = Math.min(full - (c.gear[k] || 0), 1); if (n > 0) { add.gear[k] = n; value += n * (GEAR_VALUE[k] || 5); } }
  for (const [k, full] of Object.entries(F.guns)) if ((c.guns[k] || 0) < full) { add.guns[k] = 1; guns++; }
  for (const [k, full] of Object.entries(F.attachments)) if ((c.attachments[k] || 0) < full) add.attachments[k] = 1;
  return { add, share: value / FULL_VALUE, guns, empty: !value && !guns && !Object.keys(add.attachments).length };
}
export function applyRestock(c, add) { for (const part of ['ammo', 'gear', 'guns', 'attachments']) for (const [k, n] of Object.entries(add[part])) c[part][k] = (c[part][k] || 0) + n; }
