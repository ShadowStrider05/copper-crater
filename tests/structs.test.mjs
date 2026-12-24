// Destructible buildings (public/js/structs.js): breaking, support, storeys coming down, rubble, replaying events.
import assert from 'node:assert/strict';
import test from 'node:test';
globalThis.location = { hash: '#valley' };
const T = await import('../public/js/terrain.js');
const C = await import('../public/js/collide.js');
const S = await import('../public/js/structs.js');
T.generate();

// a three-storey block, 10 x 8 m, 3 m storeys, walls 0.3 m thick, a slab on each storey, windows in the long walls
function block(x, z) {
  const g = T.heightAt(x, z) + 0.2, fh = 3, b = S.bldBegin({ kind: 'block', fl: g, floors: [g, g + fh, g + 2 * fh] });
  C.addBox({ x0: x - 5, x1: x + 5, y0: g - 1, y1: g, z0: z - 4, z1: z + 4, mat: 'concrete' }); // foundation
  for (let k = 0; k < 3; k++) {
    const y = g + k * fh;
    for (const s of [-1, 1]) {
      C.addBox({ x0: x - 5, x1: x - 1, y0: y, y1: y + fh, z0: z + s * 4 - 0.15, z1: z + s * 4 + 0.15, mat: 'concrete', col: 0xb3a58a });
      C.addBox({ x0: x + 1, x1: x + 5, y0: y, y1: y + fh, z0: z + s * 4 - 0.15, z1: z + s * 4 + 0.15, mat: 'concrete', col: 0xb3a58a });
      C.addBox({ x0: x - 1, x1: x + 1, y0: y + 2.1, y1: y + fh, z0: z + s * 4 - 0.15, z1: z + s * 4 + 0.15, mat: 'concrete', col: 0xb3a58a }); // lintel over a gap
      C.addBox({ x0: x + s * 5 - 0.15, x1: x + s * 5 + 0.15, y0: y, y1: y + fh, z0: z - 3.85, z1: z + 3.85, mat: 'concrete', col: 0xb3a58a });
    }
    C.addBox({ x0: x - 5, x1: x + 5, y0: y + fh, y1: y + fh + 0.25, z0: z - 4, z1: z + 4, mat: 'concrete', col: 0x9a968c, slab: true });
  }
  S.bldEnd(); return { b, g };
}
const alive = b => b.cells.filter(c => c.alive).length;

test('a block stands when cut up, takes a rocket hole, and comes down when its ground floor is blown out', () => {
  S.clearStructs();
  const x = 300, z = 300, { b, g } = block(x, z), n0 = C.boxes.length;
  // a grenade against concrete chips it but breaks nothing
  assert.ok(!(S.structBlast(x - 3, g + 1.2, z - 4.2, 10, 175, 'frag', true) || []).some(o => o.killed.length));
  // an RPG into the middle storey: a hole, nothing else falls
  const r = S.structBlast(x - 3, g + 4.5, z - 4.16, 15, 260, 'heat');
  assert.ok(r[0].killed.length >= 1 && r[0].killed.length <= 8, `rpg killed ${r[0].killed.length}`);
  assert.equal(r[0].fell.length, 0);
  assert.equal(r[0].collapsed, false);
  const before = alive(b);
  // the lintel over the first-floor gap breaks: nothing above it falls (it spans from the walls beside)
  // ground floor walls blown out one by one: once too little holds it, everything above comes down
  let collapsed = false;
  for (const [dx, dz] of [[-4, -4.3], [4, -4.3], [-4, 4.3], [4, 4.3], [-5.3, 0], [5.3, 0], [-2, -4.3], [2, 4.3]]) {
    const o = S.structBlast(x + dx, g + 1.2, z + dz, 15, 380, 'rocket')[0];
    if (o.collapsed) { collapsed = true; break; }
  }
  assert.ok(collapsed, 'block came down');
  assert.ok(alive(b) < before * 0.3, `left standing ${alive(b)} of ${before}`);
  assert.ok(b.cells.filter(c => c.alive && c.y0 > g + 3).length === 0, 'nothing left in the air');
  // rubble: walkable steps (no step over 0.4 m between neighbouring tiles), some of it high enough for cover
  const tiles = [...b.rub.values()];
  assert.ok(tiles.some(t => t.q >= 6), 'some rubble at least 0.6 m');
  for (const t of tiles) for (const [di, dj] of [[1, 0], [0, 1]]) { const n = b.rub.get((t.i + di) * 100003 + t.j + dj); assert.ok(Math.abs(t.q - (n ? n.q : 0)) <= 4); }
  // the same events, replayed from scratch, give the same building
  const log = S.eventLog(), snap = b.cells.map(c => +c.alive).join('');
  S.resetStructs();
  assert.equal(C.boxes.length, n0, 'every original box back');
  assert.equal(b.cells, null);
  S.applyLog(log);
  assert.equal(b.cells.map(c => +c.alive).join(''), snap);
});

test('blast strength: bombs and missiles reach much further than rockets, a hand grenade only splinters wood', () => {
  const rpg = S.structPower(15, 260, 'heat'), bomb = S.structPower(56, 420, 'rocket', false, S.heavyOf('GBU-12')), agm = S.structPower(24, 520, 'rocket', false, S.heavyOf('AGM-65')), nade = S.structPower(10, 175, 'frag', true);
  assert.equal(S.heavyOf('Mk-82'), 'bomb'); assert.equal(S.heavyOf('Hydra 70'), 'missile'); assert.equal(S.heavyOf('RPG-7'), null); assert.equal(S.heavyOf('Artillery'), null);
  assert.ok(bomb.rs > rpg.rs * 6 && bomb.s > rpg.s * 4);
  assert.ok(agm.rs > rpg.rs * 2 && agm.s > rpg.s * 2);
  assert.ok(nade.s * 1.3 > 70 && nade.s < 150); // more than a wooden piece holds, less than concrete
});

test('with buildings set to "can\'t be damaged", nothing breaks and nothing is recorded', () => {
  S.clearStructs();
  const x = 340, z = 300, { b, g } = block(x, z), n = S.eventLog().length;
  S.SOPT.on = false;
  try {
    assert.equal(S.structBlast(x, g + 1.2, z - 4.2, 56, 420, 'rocket'), null);
    assert.equal(S.structHit(b.parts[3], x, g + 1, z - 4, 200), null);
    assert.equal(b.cells, null);
    assert.equal(S.eventLog().length, n);
  } finally { S.SOPT.on = true; }
  assert.ok(S.structBlast(x, g + 1.2, z - 4.2, 56, 420, 'rocket')?.length);
});
