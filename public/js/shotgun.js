// Detailed first-person shotguns: M590A1 (pump) and M1014 (semi-auto). Same contract as makeGun() in gunmodel.js.
import * as THREE from 'three';
import { materials, markMat, shapeOf, rectPts, side, cross, box, cyl, pin, lathe, Build, buildOptic, buildUnder, picRail, rrect, P, arGrip, trigGroup, ribs } from './gunkit.js';

const BORE = 0.02, RAIL = 0.052;
const mark = (root, x, y, f, w, a, c) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, w / 2), markMat('COPPER CRATER', a, c)); m.rotation.y = -Math.PI / 2; m.position.set(x, y, -f); root.add(m); };
// a 12-gauge shell lying along the bore (brass base at the back)
function shell(b, part, x, y, f, len = 0.065, rot = null) {
  const g = [cyl(0.0105, len - 0.012, 0, 0, -(len - 0.012) / 2, 14), cyl(0.0108, 0.012, 0, 0, 0.006, 14)];
  if (rot) g.forEach(q => q.rotateY(rot));
  b.add(part, 'red2', g[0].translate(x, y, -f)); b.add(part, 'brass', g[1].translate(x, y, -f));
}

// ---------- M590A1: steel receiver, heavy barrel over a full-length magazine tube, ribbed pump, ghost ring sights
export function makeM590(w, att, OPTICS) {
  const M = materials(); if (!M.red2) M.red2 = M.poly.clone(), M.red2.color.set(0x7a1e18);
  const b = new Build(), root = new THREE.Group(), parts = {};
  const pump = parts.pump = new THREE.Group(); root.add(pump);
  const r0 = -0.03, r1 = 0.17, bF = r1 + 0.5, ty = -0.008;
  // receiver: rounded top, ejection port, loading port underneath, tang safety
  b.add('root', 'park', cross([[-0.021, -0.024], [0.021, -0.024], [0.0225, -0.018], [0.0225, 0.03], [0.016, 0.0415], [0.006, 0.0445], [-0.006, 0.0445], [-0.016, 0.0415], [-0.0225, 0.03], [-0.0225, -0.018]], r0, r1, 0.002));
  b.add('root', 'dark', box(0.002, 0.024, 0.075, 0.0226, 0.018, -0.08, 0), box(0.03, 0.002, 0.09, 0, -0.0245, -0.11, 0));
  b.add('root', 'bright', box(0.003, 0.016, 0.06, 0.021, 0.018, -0.082, 0.0006));
  b.add('root', 'steel', box(0.012, 0.004, 0.016, 0, 0.045, -(r0 + 0.012), 0.0012), box(0.004, 0.003, 0.004, 0, 0.0475, -(r0 + 0.012), 0.0005));
  for (const sd of [-1, 1]) for (const f of [0.01, 0.15]) b.add('root', 'steel', pin(0.0028, 0.0012, sd * 0.0226, -0.012, -f, 10));
  b.add('root', 'park', side(rectPts(0.0, -0.006, 0.14, -0.002), 0.0016, 0.0003).translate(-0.0228, 0, 0));
  mark(root, -0.0229, 0.012, 0.075, 0.05, 'M590A1', '12 GA 3 IN');
  trigGroup(b, 0.0, 0.06, -0.024, 'park');
  b.add('root', 'steel', pin(0.0045, 0.004, -0.0215, -0.018, -0.07, 10)); // action release
  // synthetic stock with pistol grip
  arGrip(b, 'poly', -0.004);
  b.add('root', 'poly', side([[r0 + 0.002, 0.038], [r0 + 0.002, -0.02], [-0.07, -0.03], [-0.17, -0.062], [-0.32, -0.096], [-0.33, -0.098], [-0.336, 0.03], [-0.2, 0.033]], 0.038, 0.007, [], 3));
  b.add('root', 'rubber', side([[-0.334, 0.032], [-0.33, -0.1], [-0.35, -0.1], [-0.354, 0.03]], 0.042, 0.004, [], 2));
  for (let i = 0; i < 5; i++) b.add('root', 'rubber', box(0.043, 0.003, 0.004, 0, -0.085 + i * 0.026, 0.354, 0.0008));
  b.add('root', 'steel', pin(0.007, 0.004, 0, -0.06, 0.2, 12));
  // shell carrier on the left of the receiver with six spare shells
  b.add('root', 'black', box(0.004, 0.04, 0.1, -0.0245, 0.008, -0.07, 0.0012));
  for (let i = 0; i < 6; i++) { const g = [cyl(0.0105, 0.05, 0, 0, 0, 12), cyl(0.0108, 0.012, 0, 0, 0.03, 12)]; g.forEach(q => q.rotateX(Math.PI / 2).translate(-0.036, 0.004, -(0.03 + i * 0.016))); b.add('root', 'red2', g[0]); b.add('root', 'brass', g[1]); }
  // heavy barrel, magazine tube under it, barrel clamp with bayonet lug, front blade
  b.add('root', 'park', lathe([[0.0135, r1], [0.0135, r1 + 0.03], [0.0118, r1 + 0.034], [0.0118, bF - 0.004], [0.0112, bF], [0.009, bF]], BORE, 24));
  b.add('root', 'park', cyl(0.0132, bF - r1 - 0.01, 0, ty - 0.012, -(r1 + (bF - r1 - 0.01) / 2), 22));
  b.add('root', 'steel', cyl(0.0138, 0.014, 0, ty - 0.012, -(bF - 0.017), 22));
  b.add('root', 'park', side([[bF - 0.05, BORE + 0.005], [bF - 0.022, BORE + 0.005], [bF - 0.022, ty - 0.03], [bF - 0.05, ty - 0.03]], 0.016, 0.002), box(0.006, 0.02, 0.03, 0, ty - 0.036, -(bF - 0.036), 0.001));
  b.add('root', 'park', side([[bF - 0.04, BORE + 0.01], [bF - 0.012, BORE + 0.01], [bF - 0.012, BORE + 0.016], [bF - 0.03, BORE + 0.03], [bF - 0.04, BORE + 0.03]], 0.004, 0.0008));
  // ribbed pump on the magazine tube, action bars running back into the receiver
  const p0 = r1 + 0.05, p1 = r1 + 0.23;
  b.add('pump', 'poly', lathe([[0.0175, p0], [0.022, p0 + 0.008], [0.022, p1 - 0.008], [0.0175, p1]], ty - 0.012, 20).scale(1.05, 1.1, 1));
  for (let f = p0 + 0.014; f < p1 - 0.01; f += 0.011) b.add('pump', 'poly', lathe([[0.022, f], [0.0242, f + 0.002], [0.0242, f + 0.005], [0.022, f + 0.007]], ty - 0.012, 20).scale(1.05, 1.1, 1));
  for (const sd of [-1, 1]) b.add('pump', 'steel', box(0.002, 0.006, p0 - r1 + 0.04, sd * 0.0155, ty - 0.004, -(r1 + (p0 - r1 + 0.04) / 2 - 0.04), 0.0004));
  let hand = null; if (att.under === 'vgrip') hand = buildUnder(b, 'vgrip', (p0 + p1) / 2, ty - 0.036, 0.018, 'pump');
  // ghost ring sights, or a rail on the receiver for an optic
  const irons = att.optic === 'iron'; let sightY = RAIL + OPTICS.iron.sightY, sightZ = -(r0 + 0.03); const oz = -0.07;
  b.add('root', 'park', side([[r0 + 0.012, 0.044], [r0 + 0.05, 0.044], [r0 + 0.05, 0.05], [r0 + 0.04, RAIL + OPTICS.iron.sightY - 0.004], [r0 + 0.022, RAIL + OPTICS.iron.sightY - 0.004], [r0 + 0.012, 0.05]], 0.03, 0.002));
  if (irons) { for (const sd of [-1, 1]) b.add('root', 'park', box(0.004, 0.024, 0.014, sd * 0.012, RAIL + OPTICS.iron.sightY - 0.004, -(r0 + 0.03), 0.001)); b.add('root', 'steel', new THREE.TorusGeometry(0.0055, 0.0022, 8, 24).translate(0, sightY, -(r0 + 0.03))); }
  else { picRail(b, 'root', 'rail', r0 + 0.06, r1, RAIL, 0.0084, 0, 0); b.add('root', 'park', box(0.02, 0.006, r1 - r0 - 0.06, 0, 0.044, -(r0 + r1 + 0.06) / 2, 0.001)); sightY = buildOptic(b, root, att.optic, RAIL, oz, parts, OPTICS); sightZ = oz; }
  b.into({ root, pump });
  return { root, sightY, sightZ, muzzleZ: -bF, muzzleY: BORE, eject: new THREE.Vector3(0.024, 0.02, -0.08), parts,
    hands: { l: hand ? new THREE.Vector3(0, hand.ly, hand.lz) : new THREE.Vector3(0, ty - 0.03, -(p0 + p1) / 2), r: new THREE.Vector3(0, -0.07, 0.01) } };
}

// ---------- M1014: semi-automatic with a railed receiver, twin gas pistons, telescoping stock, ghost ring sights on the rail
export function makeM1014(w, att, OPTICS) {
  const M = materials(); if (!M.red2) M.red2 = M.poly.clone(), M.red2.color.set(0x7a1e18);
  const b = new Build(), root = new THREE.Group(), parts = {};
  const bolt = parts.bolt = new THREE.Group(); root.add(bolt);
  const r0 = -0.035, r1 = 0.19, bF = r1 + 0.42, ty = -0.008;
  b.add('root', 'black', cross([[-0.0215, -0.026], [0.0215, -0.026], [0.023, -0.02], [0.023, 0.036], [0.018, 0.043], [-0.018, 0.043], [-0.023, 0.036], [-0.023, -0.02]], r0, r1, 0.002));
  picRail(b, 'root', 'rail', r0 + 0.004, r1, RAIL, 0.0084, 0, 0);
  b.add('root', 'dark', box(0.002, 0.026, 0.08, 0.0232, 0.014, -0.09, 0), box(0.03, 0.002, 0.09, 0, -0.0265, -0.12, 0));
  b.add('bolt', 'bright', box(0.003, 0.016, 0.06, 0.022, 0.014, -0.09, 0.0006), box(0.012, 0.008, 0.012, 0.028, 0.014, -0.12, 0.002), cyl(0.0055, 0.01, 0, 0, 0, 12).rotateY(Math.PI / 2).translate(0.038, 0.014, -0.12));
  b.add('root', 'steel', pin(0.0045, 0.004, 0.0225, -0.018, -0.07, 10), pin(0.0045, 0.05, 0, -0.012, -0.005, 12));
  mark(root, -0.0232, 0.006, 0.09, 0.05, 'M1014', '12 GA 3 IN');
  b.add('root', 'black', side([[-0.04, -0.012], [-0.04, -0.028], [0.07, -0.028], [0.08, -0.02]], 0.04, 0.002));
  trigGroup(b, 0.004, 0.064, -0.026, 'black'); arGrip(b, 'poly', -0.002);
  // telescoping stock on a tube, with a cheek rest
  b.add('root', 'black', cyl(0.0145, 0.2, 0, 0.012, -r0 + 0.1, 22));
  b.add('root', 'poly', side([[-0.12, 0.034], [-0.12, -0.005], [-0.16, -0.026], [-0.24, -0.088], [-0.262, -0.092], [-0.27, 0.036]], 0.036, 0.005, [P([[-0.17, -0.012], [-0.226, -0.06], [-0.244, -0.062], [-0.246, -0.012]])], 3));
  b.add('root', 'poly', side([[-0.13, 0.034], [-0.26, 0.034], [-0.26, 0.046], [-0.14, 0.046]], 0.03, 0.004, [], 2));
  b.add('root', 'rubber', side([[-0.268, 0.038], [-0.264, -0.094], [-0.28, -0.095], [-0.284, 0.036]], 0.04, 0.004, [], 2));
  // barrel and magazine tube, the forend round them with the twin gas pistons at the front, magazine cap
  b.add('root', 'black', lathe([[0.0128, r1], [0.0128, r1 + 0.03], [0.0115, r1 + 0.034], [0.0115, bF]], BORE, 24));
  b.add('root', 'black', cyl(0.0132, bF - r1 - 0.06, 0, ty - 0.012, -(r1 + (bF - r1 - 0.06) / 2), 22));
  b.add('root', 'black', lathe([[0.012, bF - 0.065], [0.0145, bF - 0.063], [0.0145, bF - 0.04], [0.011, bF - 0.036]], ty - 0.012, 22));
  const fe0 = r1, fe1 = r1 + 0.21;
  b.add('root', 'poly', cross([[-0.021, ty - 0.034], [0.021, ty - 0.034], [0.025, ty - 0.016], [0.025, BORE + 0.006], [0.018, BORE + 0.016], [-0.018, BORE + 0.016], [-0.025, BORE + 0.006], [-0.025, ty - 0.016]], fe0, fe1, 0.005));
  for (let f = fe0 + 0.02; f < fe1 - 0.02; f += 0.016) for (const sd of [-1, 1]) b.add('root', 'poly', box(0.002, 0.03, 0.008, sd * 0.0255, ty - 0.004, -f, 0.0006));
  for (const sd of [-1, 1]) b.add('root', 'steel', cyl(0.006, 0.05, sd * 0.012, BORE - 0.012, -(fe1 + 0.02), 14));
  b.add('root', 'black', box(0.036, 0.034, 0.02, 0, BORE - 0.012, -(fe1 + 0.05), 0.003));
  let hand = null; if (att.under === 'vgrip') { picRail(b, 'root', 'rail', fe0 + 0.04, fe1 - 0.04, -(ty - 0.034), 0.0082, Math.PI, 0); hand = buildUnder(b, 'vgrip', (fe0 + fe1) / 2, ty - 0.034); }
  // ghost ring rear on the rail, protected front post near the muzzle
  const irons = att.optic === 'iron', H = OPTICS.iron.sightY;
  let sightY = RAIL + H, sightZ = -(r0 + 0.02); const oz = -0.08;
  if (irons) {
    b.add('root', 'black', box(0.026, 0.008, 0.024, 0, RAIL + 0.003, -(r0 + 0.02), 0.0012));
    for (const sd of [-1, 1]) b.add('root', 'black', box(0.004, H + 0.004, 0.012, sd * 0.012, RAIL + H / 2, -(r0 + 0.02), 0.001));
    b.add('root', 'steel', new THREE.TorusGeometry(0.0055, 0.0022, 8, 24).translate(0, sightY, -(r0 + 0.02)));
  } else { sightY = buildOptic(b, root, att.optic, RAIL, oz, parts, OPTICS); sightZ = oz; }
  b.add('root', 'black', side([[bF - 0.08, BORE + 0.01], [bF - 0.05, BORE + 0.01], [bF - 0.05, BORE + 0.03], [bF - 0.06, RAIL + H - 0.012], [bF - 0.07, RAIL + H - 0.012], [bF - 0.08, BORE + 0.03]], 0.02, 0.002));
  b.add('root', 'black', box(0.003, 0.016, 0.004, 0, RAIL + H - 0.008, -(bF - 0.065), 0.0005));
  b.into({ root, bolt });
  return { root, sightY, sightZ, muzzleZ: -bF, muzzleY: BORE, eject: new THREE.Vector3(0.024, 0.016, -0.09), parts,
    hands: { l: hand ? new THREE.Vector3(0, hand.ly, hand.lz) : new THREE.Vector3(0, ty - 0.03, -(fe0 + fe1) / 2), r: new THREE.Vector3(0, -0.07, 0.01) } };
}
