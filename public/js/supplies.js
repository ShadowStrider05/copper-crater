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

// ---------- the ammo truck: one big pool, counted in rifle rounds; heavier rounds cost more of it
export const TRUCK_STOCK = 6000;
const ROUND_COST = { rocket: 60, '40mm': 15, '.50': 3, '.338': 3, '12g': 2 };
const GEAR_COST = { frag: [2, 25], smoke: [1, 15] }; // most a soldier carries, and what each costs the truck
export const roundCost = w => ROUND_COST[w.def.cal] ?? 1;
// one hand-out: up to a magazine for each weapon (a rocket for a launcher) and a grenade if short, as far as the
// stock goes. Changes nothing: returns { give: [rounds per weapon], gear: { frag: 1 }, cost, needed }.
export function rearmPulse(weps, ammo, eq, stock) {
  let left = Math.max(0, Math.floor(stock)), cost = 0, needed = false;
  const give = weps.map((w, i) => {
    const r = ammo[i]?.reserve; if (!Number.isFinite(r)) return 0;
    const want = Math.max(0, Math.min(w.mag, w.reserve - r)); if (!want) return 0;
    needed = true;
    const c = roundCost(w), n = Math.min(want, Math.floor(left / c));
    left -= n * c; cost += n * c; return n;
  });
  const gear = {};
  for (const [k, [max, c]] of Object.entries(GEAR_COST)) {
    if ((eq?.[k] || 0) >= max) continue;
    needed = true;
    if (left >= c) { gear[k] = 1; left -= c; cost += c; }
  }
  return { give, gear, cost, needed };
}
