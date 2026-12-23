// Detailed first-person sniper rifles: M24 SWS, AX338, M82A1 and SVD Dragunov. Same contract as makeGun() in gunmodel.js.
import * as THREE from 'three';
import { materials, markMat, shapeOf, rectPts, side, cross, box, cyl, pin, lathe, Build, buildOptic, buildMuzzle, buildUnder, arMag, picRail, rrect, crossH, P, arGrip, trigGroup, ribs } from './gunkit.js';

const RAIL = 0.052;
const mark = (root, x, y, f, w, a, c) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, w / 2), markMat('COPPER CRATER', a, c)); m.rotation.y = -Math.PI / 2; m.position.set(x, y, -f); root.add(m); };
// turn-bolt: body in the receiver, handle out to the right with a knob where the hand works it (x 0.07, y 0.01, f 0)
function boltAction(b, y, f0, f1, r, knob = 0.0095, mat = 'bright') {
  b.add('bolt', mat, cyl(r, f1 - f0, 0, y, -(f0 + f1) / 2, 18));
  b.add('bolt', 'steel', lathe([[r * 0.5, f0 - 0.012], [r * 1.05, f0 - 0.01], [r * 1.05, f0], [r * 0.5, f0 + 0.002]], y, 18));
  b.add('bolt', 'steel', cyl(0.0042, 0.055, 0, 0, 0, 10).rotateY(Math.PI / 2).rotateZ(-0.25).translate(0.035, y - 0.008, -f0 - 0.008));
  b.add('bolt', 'black', new THREE.SphereGeometry(knob, 16, 12).scale(1, 1, 1.15).translate(0.068, y - 0.019, -f0 - 0.008));
}

// ---------- M24 SWS: round receiver on a fibreglass stock, heavy barrel, internal magazine
export function makeM24(w, att, OPTICS) {
  materials(); const b = new Build(), root = new THREE.Group(), parts = {};
  const bolt = parts.bolt = new THREE.Group(); root.add(bolt);
  const BY = 0.02, r0 = -0.05, r1 = 0.17, bF = r1 + 0.6, S = 'odGreen';
  b.add('root', 'blued', lathe([[0.0005, r0 - 0.004], [0.0145, r0], [0.0168, r0 + 0.01], [0.0168, r1 - 0.004], [0.0158, r1]], BY, 26));
  b.add('root', 'dark', box(0.003, 0.016, 0.07, 0.0155, BY + 0.002, -0.06, 0));
  boltAction(b, BY, 0.0, 0.11, 0.0098);
  b.add('root', 'blued', side([[-0.02, BY - 0.012], [r1, BY - 0.012], [r1, BY - 0.02], [-0.02, BY - 0.02]], 0.03, 0.002)); // recoil lug and bottom metal
  // one-piece scope base
  b.add('root', 'black', box(0.02, 0.008, r1 - r0, 0, RAIL - 0.0085, -(r0 + r1) / 2, 0.0015));
  picRail(b, 'root', 'rail', r0 + 0.004, r1 - 0.004, RAIL, 0.0084, 0, 0);
  mark(root, -0.0168, BY + 0.002, 0.08, 0.04, 'M24 SWS', '7.62 MM NATO');
  // fibreglass stock: wide fore-end, vertical-ish grip, adjustable butt spacer
  b.add('root', S, side([[0.44, BY - 0.005], [0.44, BY - 0.032], [0.2, BY - 0.044], [0.13, BY - 0.052], [0.07, BY - 0.054], [0.05, -0.06], [0.02, -0.09], [-0.002, -0.112], [-0.04, -0.112], [-0.05, -0.07], [-0.11, -0.045], [-0.2, -0.07], [-0.33, -0.1], [-0.36, -0.1], [-0.36, 0.034], [-0.18, 0.04], [-0.08, 0.034], [-0.05, BY + 0.004], [0.2, BY + 0.004], [0.24, BY - 0.002]], 0.046, 0.008, [P([[0.05, -0.035], [0.064, -0.04], [0.064, -0.05], [0.004, -0.05], [-0.002, -0.04]])], 3));
  b.add('root', 'blued', side([[-0.006, -0.03], [0.002, -0.05], [0.06, -0.052], [0.072, -0.03]], 0.014, 0.0012, [P([[0.002, -0.032], [0.008, -0.047], [0.056, -0.048], [0.066, -0.032]])]));
  b.add('root', 'steel', side([[0.03, -0.03], [0.028, -0.04], [0.031, -0.046], [0.034, -0.046], [0.032, -0.04], [0.036, -0.03]], 0.006, 0.0008));
  b.add('root', 'black', side([[-0.36, 0.036], [-0.36, -0.102], [-0.372, -0.102], [-0.372, 0.036]], 0.046, 0.002));
  b.add('root', 'rubber', side([[-0.372, 0.036], [-0.372, -0.102], [-0.39, -0.104], [-0.394, 0.03]], 0.046, 0.004, [], 2));
  for (const f of [0.38, -0.3]) b.add('root', 'steel', cyl(0.004, 0.006, 0, 0, 0, 10).rotateX(Math.PI / 2).translate(0, f > 0 ? BY - 0.044 : -0.098, -f));
  // heavy barrel and the muzzle
  b.add('root', 'blued', lathe([[0.0155, r1], [0.0155, r1 + 0.04], [0.0135, r1 + 0.06], [0.0112, bF - 0.004], [0.009, bF]], BY, 24));
  const mF = buildMuzzle(b, att.muzzle, bF - 0.004, BY, 1.15);
  const irons = att.optic === 'iron'; let sightY, sightZ; const oz = -0.06;
  if (irons) { b.add('root', 'black', box(0.02, 0.022, 0.012, 0, RAIL + 0.011, -(r0 + 0.02), 0.0015)); b.add('root', 'steel', new THREE.TorusGeometry(0.0055, 0.002, 8, 24).translate(0, RAIL + 0.024, -(r0 + 0.02)));
    b.add('root', 'black', side([[bF - 0.05, BY + 0.008], [bF - 0.02, BY + 0.008], [bF - 0.024, RAIL + 0.02], [bF - 0.046, RAIL + 0.02]], 0.014, 0.002)); sightY = RAIL + 0.024; sightZ = -(r0 + 0.02); }
  else { sightY = buildOptic(b, root, att.optic, RAIL, oz, parts, OPTICS); sightZ = oz; }
  const hand = att.under === 'bipod' ? (buildUnder(b, 'bipod', 0.39, BY - 0.04), null) : null;
  b.into({ root, bolt });
  return { root, sightY, sightZ, muzzleZ: -mF, muzzleY: BY, eject: new THREE.Vector3(0.02, 0.02, -0.06), parts,
    hands: { l: new THREE.Vector3(0, BY - 0.05, -0.28), r: new THREE.Vector3(0, -0.07, 0.01) } };
}

// ---------- AX338: aluminium chassis, folding stock with cheek and butt adjusters, railed fore-end, detachable magazine
export function makeAX338(w, att, OPTICS) {
  materials(); const b = new Build(), root = new THREE.Group(), parts = {};
  const bolt = parts.bolt = new THREE.Group(), mag = parts.mag = new THREE.Group(); mag.position.set(0, -0.03, -0.09); root.add(bolt, mag);
  const BY = 0.016, r0 = -0.06, r1 = 0.2, bF = r1 + 0.62, C = 'odGreen';
  b.add('root', 'blued', lathe([[0.0005, r0 - 0.004], [0.017, r0], [0.019, r0 + 0.01], [0.019, r1]], BY, 26));
  picRail(b, 'root', 'rail', r0 + 0.002, r1 + 0.14, RAIL, 0.0084, 0, 0);
  b.add('root', 'black', box(0.022, 0.012, r1 + 0.14 - r0, 0, RAIL - 0.013, -(r0 + r1 + 0.14) / 2, 0.0015));
  b.add('root', 'dark', box(0.003, 0.018, 0.08, 0.0175, BY + 0.002, -0.06, 0));
  boltAction(b, BY, -0.01, 0.13, 0.011, 0.011);
  // chassis: bedding block, magazine well, trigger guard, grip
  b.add('root', C, side([[r0, BY - 0.006], [r1 + 0.01, BY - 0.006], [r1 + 0.01, -0.03], [0.14, -0.03], [0.14, -0.06], [0.06, -0.06], [0.06, -0.03], [r0 + 0.02, -0.03], [r0, -0.02]], 0.05, 0.003));
  trigGroup(b, -0.005, 0.055, -0.03, C);
  arGrip(b, 'poly', -0.012);
  mark(root, -0.0255, -0.01, 0.1, 0.044, 'AX338', '.338 LAPUA MAG');
  // railed fore-end tube
  const fe0 = r1 + 0.005, fe1 = r1 + 0.34;
  const tube = shapeOf(rrect(-0.026, BY - 0.03, 0.026, RAIL - 0.016, 0.01)); tube.holes.push(P(rrect(-0.022, BY - 0.026, 0.022, RAIL - 0.02, 0.008).reverse()));
  b.add('root', C, crossH(tube, fe0, fe1, 0.002));
  for (let f = fe0 + 0.03; f < fe1 - 0.03; f += 0.04) for (const sd of [-1, 1]) b.add('root', 'dark', side(rrect(f, BY - 0.012, f + 0.024, BY + 0.006, 0.004), 0.001, 0).translate(sd * 0.0262, 0, 0));
  picRail(b, 'root', 'rail', fe0 + 0.12, fe1 - 0.01, -(BY - 0.03) + 0.006, 0.0082, Math.PI, 0);
  // folding stock: hinge, skeleton with cheek piece and butt pad on screws, monopod
  b.add('root', 'black', box(0.034, 0.05, 0.02, 0, BY, -r0 + 0.01, 0.003)); b.add('root', 'steel', pin(0.005, 0.04, 0, BY + 0.018, -r0 + 0.004, 12));
  b.add('root', C, side([[-0.08, 0.044], [-0.08, -0.03], [-0.12, -0.05], [-0.3, -0.06], [-0.33, -0.09], [-0.37, -0.09], [-0.37, 0.03], [-0.3, 0.03], [-0.29, 0.044]], 0.036, 0.004, [P([[-0.12, 0.024], [-0.12, -0.03], [-0.28, -0.042], [-0.28, 0.024]])], 2));
  b.add('root', 'black', side([[-0.14, 0.05], [-0.3, 0.05], [-0.3, 0.066], [-0.15, 0.066]], 0.032, 0.004), cyl(0.005, 0.05, 0, 0, 0, 10).rotateX(Math.PI / 2).translate(0, 0.045, 0.22));
  b.add('root', 'rubber', side([[-0.372, 0.036], [-0.372, -0.1], [-0.39, -0.1], [-0.392, 0.034]], 0.044, 0.004, [], 2));
  b.add('root', 'steel', new THREE.CylinderGeometry(0.005, 0.005, 0.05, 12).translate(0, -0.11, 0.315)); b.add('root', 'rubber', new THREE.CylinderGeometry(0.008, 0.009, 0.01, 12).translate(0, -0.138, 0.315));
  // fluted heavy barrel and brake
  b.add('root', 'blued', lathe([[0.017, r1], [0.017, r1 + 0.05], [0.0135, r1 + 0.07], [0.0122, bF]], BY, 24));
  for (let i = 0; i < 6; i++) b.add('root', 'dark', box(0.003, 0.0006, 0.2, 0, 0.0128, 0, 0).rotateZ(i * Math.PI / 3).translate(0, BY, -(fe1 + 0.14)));
  let mF;
  if (att.muzzle === 'comp') { b.add('root', 'black', lathe([[0.012, bF - 0.004], [0.017, bF], [0.017, bF + 0.085], [0.012, bF + 0.088]], BY, 22)); for (let i = 0; i < 3; i++) b.add('root', 'dark', box(0.036, 0.018, 0.012, 0, BY, -(bF + 0.018 + i * 0.024), 0)); mF = bF + 0.088; }
  else mF = buildMuzzle(b, att.muzzle, bF - 0.004, BY, 1.35);
  // 5-round magazine
  const ml = att.mag === 'ext' ? 0.075 : 0.06;
  b.add('mag', 'black', side([[-0.042, 0.012], [0.042, 0.012], [0.044, -ml], [-0.04, -ml]], 0.024, 0.002));
  b.add('mag', 'black', box(0.03, 0.01, 0.094, 0, -ml - 0.004, 0, 0.003));
  b.add('mag', 'brass', cyl(0.007, 0.07, 0, 0.014, 0.0, 14)); b.add('mag', 'copper', cyl(0.0048, 0.018, 0, 0.014, -0.044, 14, 0.001));
  const irons = att.optic === 'iron'; let sightY, sightZ; const oz = -0.08;
  if (irons) { b.add('root', 'black', box(0.02, 0.02, 0.012, 0, RAIL + 0.012, -(r0 + 0.03), 0.0015)); b.add('root', 'steel', new THREE.TorusGeometry(0.0055, 0.002, 8, 24).translate(0, RAIL + 0.024, -(r0 + 0.03)));
    b.add('root', 'black', box(0.004, 0.024, 0.008, 0, RAIL + 0.012, -(r1 + 0.13), 0.0008)); sightY = RAIL + 0.024; sightZ = -(r0 + 0.03); }
  else { sightY = buildOptic(b, root, att.optic, RAIL, oz, parts, OPTICS); sightZ = oz; }
  if (att.under === 'bipod') buildUnder(b, 'bipod', fe1 - 0.06, BY - 0.036);
  b.into({ root, bolt, mag });
  return { root, sightY, sightZ, muzzleZ: -mF, muzzleY: BY, eject: new THREE.Vector3(0.02, 0.02, -0.06), parts,
    hands: { l: new THREE.Vector3(0, BY - 0.04, -0.3), r: new THREE.Vector3(0, -0.07, 0.0) } };
}

// ---------- M82A1: big stamped receiver, ported barrel shroud, double-chamber brake, carry handle, monopod
export function makeM82(w, att, OPTICS) {
  materials(); const b = new Build(), root = new THREE.Group(), parts = {};
  const bolt = parts.bolt = new THREE.Group(), mag = parts.mag = new THREE.Group(); mag.position.set(0, -0.03, -0.14); root.add(bolt, mag);
  const BY = 0.004, r0 = -0.1, r1 = 0.36, bF = r1 + 0.52, K = 'park';
  // upper receiver: tall stamped box, the barrel shroud with its rows of round holes
  b.add('root', K, cross([[-0.026, -0.028], [0.026, -0.028], [0.028, -0.022], [0.028, 0.038], [0.022, 0.044], [-0.022, 0.044], [-0.028, 0.038], [-0.028, -0.022]], r0, r1, 0.002));
  for (const sd of [-1, 1]) { b.add('root', K, side(rectPts(r0 + 0.02, 0.0, r1 - 0.02, 0.006), 0.002, 0.0004).translate(sd * 0.0285, 0, 0)); for (let f = 0.2; f < r1 - 0.02; f += 0.026) for (const y of [0.018, -0.012]) b.add('root', 'dark', pin(0.0068, 0.001, sd * 0.0285, y, -f, 12)); }
  picRail(b, 'root', 'rail', r0 + 0.04, 0.24, RAIL, 0.0084, 0, 0);
  b.add('root', K, box(0.03, 0.008, 0.2, 0, 0.047, -0.14, 0.0015));
  // charging handle on the right (moves with the bolt), ejection port
  b.add('root', 'dark', box(0.002, 0.022, 0.1, 0.0286, 0.008, -0.03, 0));
  b.add('bolt', 'steel', box(0.006, 0.014, 0.02, 0.032, 0.012, -0.02, 0.002), cyl(0.006, 0.028, 0, 0, 0, 12).rotateY(Math.PI / 2).translate(0.048, 0.012, -0.02));
  b.add('bolt', 'bright', box(0.004, 0.016, 0.09, 0.0272, 0.008, -0.03, 0.0008));
  mark(root, -0.0285, 0.018, 0.06, 0.06, 'M82A1', 'CAL .50 BMG');
  // lower receiver, grip, trigger guard, magazine well
  b.add('root', K, side([[r0, -0.026], [0.22, -0.026], [0.22, -0.044], [0.06, -0.044], [0.06, -0.05], [r0 + 0.03, -0.05], [r0, -0.04]], 0.052, 0.003));
  b.add('root', K, side([[0.08, -0.04], [0.082, -0.08], [0.21, -0.08], [0.21, -0.04]], 0.05, 0.003));
  trigGroup(b, -0.02, 0.05, -0.05, K); arGrip(b, 'poly', -0.03);
  // butt with the big recoil pad and the monopod
  b.add('root', K, side([[r0, 0.044], [r0, -0.05], [-0.2, -0.07], [-0.3, -0.08], [-0.34, -0.11], [-0.36, 0.03], [-0.3, 0.044]], 0.05, 0.004, [], 2));
  b.add('root', 'poly', side([[-0.18, 0.044], [-0.33, 0.044], [-0.33, 0.06], [-0.19, 0.06]], 0.036, 0.004));
  b.add('root', 'rubber', side([[-0.36, 0.034], [-0.34, -0.114], [-0.38, -0.12], [-0.39, -0.04], [-0.39, 0.03]], 0.06, 0.006, [], 2));
  b.add('root', 'steel', new THREE.CylinderGeometry(0.0065, 0.0065, 0.05, 12).translate(0, -0.1, 0.27)); b.add('root', 'rubber', box(0.022, 0.01, 0.03, 0, -0.128, 0.27, 0.003));
  // carry handle over the shroud
  b.add('root', 'black', side([[0.25, 0.044], [0.26, 0.09], [0.33, 0.09], [0.34, 0.044], [0.33, 0.044], [0.32, 0.082], [0.27, 0.082], [0.262, 0.044]], 0.012, 0.002));
  // barrel, front sight, bipod mount, the brake
  b.add('root', 'blued', lathe([[0.017, r1], [0.0165, bF - 0.004], [0.0145, bF]], BY, 24));
  b.add('root', K, lathe([[0.022, r1 - 0.004], [0.026, r1], [0.026, r1 + 0.03], [0.02, r1 + 0.034]], BY, 24));
  for (const sd of [-1, 1]) b.add('root', 'steel', cyl(0.007, 0.36, sd * 0.016, BY - 0.032, -(r1 + 0.2), 12), box(0.014, 0.016, 0.03, sd * 0.016, BY - 0.032, -(r1 + 0.38), 0.002)); // folded bipod legs
  b.add('root', K, box(0.06, 0.022, 0.04, 0, BY - 0.024, -(r1 + 0.02), 0.003));
  let mF;
  if (att.muzzle === 'comp') {
    const s0 = bF - 0.004; b.add('root', 'park', lathe([[0.0175, s0], [0.022, s0 + 0.004], [0.022, s0 + 0.012], [0.019, s0 + 0.016]], BY, 24));
    for (const d of [0.016, 0.072]) b.add('root', 'park', side([[s0 + d, -0.022], [s0 + d + 0.05, -0.034], [s0 + d + 0.05, 0.034], [s0 + d, 0.022]], 0.05, 0.004).translate(0, BY, 0).rotateZ(0));
    mF = s0 + 0.122;
  } else mF = buildMuzzle(b, att.muzzle, bF - 0.004, BY, 1.7);
  // 10-round .50 magazine
  b.add('mag', 'park', side([[-0.07, 0.01], [0.07, 0.01], [0.074, -0.075], [-0.066, -0.075]], 0.036, 0.003));
  for (let i = 0; i < 3; i++) b.add('mag', 'park', box(0.038, 0.004, 0.13, 0, -0.02 - i * 0.02, -0.002, 0.001));
  b.add('mag', 'brass', cyl(0.0105, 0.1, 0, 0.012, 0.0, 14)); b.add('mag', 'copper', cyl(0.0068, 0.03, 0, 0.012, -0.064, 14, 0.0015));
  const irons = att.optic === 'iron'; let sightY, sightZ; const oz = -0.1;
  if (irons) { b.add('root', 'black', box(0.02, 0.02, 0.012, 0, RAIL + 0.012, -(r0 + 0.05), 0.0015)); b.add('root', 'steel', new THREE.TorusGeometry(0.0055, 0.002, 8, 24).translate(0, RAIL + 0.024, -(r0 + 0.05)));
    b.add('root', 'black', box(0.004, 0.034, 0.008, 0, RAIL + 0.008, -0.235, 0.0008)); sightY = RAIL + 0.024; sightZ = -(r0 + 0.05); }
  else { sightY = buildOptic(b, root, att.optic, RAIL, oz, parts, OPTICS); sightZ = oz; }
  b.into({ root, bolt, mag });
  return { root, sightY, sightZ, muzzleZ: -mF, muzzleY: BY, eject: new THREE.Vector3(0.03, 0.01, -0.03), parts,
    hands: { l: new THREE.Vector3(0, -0.04, -0.18), r: new THREE.Vector3(0, -0.075, 0.03) } };
}

// ---------- SVD: long AK-type receiver, skeleton thumbhole stock with cheek rest, wood handguards, slotted flash hider
export function makeSVD(w, att, OPTICS) {
  materials(); const b = new Build(), root = new THREE.Group(), parts = {};
  const bolt = parts.bolt = new THREE.Group(), mag = parts.mag = new THREE.Group(); mag.position.set(0, -0.03, -0.12); root.add(bolt, mag);
  const BY = 0.02, R0 = -0.07, R1 = 0.21, bF = R1 + 0.6;
  b.add('root', 'park', side([[R0, 0.031], [R0, -0.014], [0.09, -0.016], [0.09, -0.02], [0.155, -0.02], [0.16, -0.012], [R1, -0.012], [R1 + 0.004, 0.031]], 0.036, 0.0016));
  b.add('root', 'park', cross([[-0.019, 0.03], [0.019, 0.03], [0.0195, 0.036], [0.015, 0.0445], [0.008, 0.048], [-0.008, 0.048], [-0.015, 0.0445], [-0.0195, 0.036]], R0 + 0.002, R1 - 0.01, 0.0012));
  b.add('root', 'dark', box(0.002, 0.015, 0.07, 0.0186, 0.02, -0.1, 0));
  b.add('bolt', 'steel', box(0.006, 0.008, 0.012, 0.024, 0.023, -0.16, 0.0015), cyl(0.0042, 0.016, 0, 0, 0, 12).rotateY(Math.PI / 2).translate(0.033, 0.024, -0.16));
  b.add('root', 'steel', side([[0.0, 0.028], [0.1, 0.023], [0.118, 0.0], [0.114, -0.005], [0.096, 0.016], [0.004, 0.02]], 0.0025, 0.0006).translate(0.0198, 0, 0));
  for (const sd of [-1, 1]) for (const [f, y] of [[R0 + 0.008, 0.02], [0.17, -0.004], [0.19, 0.0]]) b.add('root', 'steel', pin(0.0024, 0.0012, sd * 0.0186, y, -f, 8));
  b.add('root', 'park', side([[0.0, -0.016], [0.004, -0.032], [0.014, -0.04], [0.072, -0.04], [0.082, -0.03], [0.088, -0.016]], 0.012, 0.001, [P([[0.008, -0.017], [0.011, -0.03], [0.018, -0.036], [0.07, -0.036], [0.078, -0.028], [0.082, -0.017]])]));
  b.add('root', 'steel', side([[0.038, -0.016], [0.036, -0.026], [0.039, -0.034], [0.042, -0.034], [0.04, -0.027], [0.045, -0.016]], 0.006, 0.001));
  mark(root, -0.0187, 0.012, 0.05, 0.042, 'SVD', 'CAL 7.62x54R');
  // skeleton thumbhole stock with a cheek rest
  b.add('root', 'wood', side([[R0 + 0.003, 0.034], [R0 + 0.003, -0.016], [-0.03, -0.05], [-0.04, -0.105], [-0.07, -0.105], [-0.08, -0.06], [-0.2, -0.08], [-0.33, -0.1], [-0.35, -0.1], [-0.35, 0.03], [-0.25, 0.034]], 0.034, 0.005,
    [P([[-0.08, 0.02], [-0.06, -0.035], [-0.1, -0.05], [-0.2, -0.066], [-0.23, 0.02]])], 3));
  b.add('root', 'poly', side([[-0.12, 0.036], [-0.27, 0.036], [-0.27, 0.052], [-0.13, 0.05]], 0.036, 0.005, [], 2));
  b.add('root', 'park', side([[-0.35, 0.032], [-0.35, -0.102], [-0.36, -0.102], [-0.36, 0.032]], 0.036, 0.0015));
  // handguards over the gas system, barrel, front sight, flash hider
  const h0 = R1 + 0.06, h1 = R1 + 0.27;
  b.add('root', 'park', side([[R1 - 0.002, 0.03], [R1 + 0.06, 0.03], [R1 + 0.06, 0.044], [R1 - 0.002, 0.046]], 0.026, 0.002));
  b.add('root', 'wood', cross([[-0.02, 0.0], [-0.022, 0.024], [-0.016, 0.044], [0.016, 0.044], [0.022, 0.024], [0.02, 0.0], [0.014, -0.012], [-0.014, -0.012]], h0, h1, 0.003));
  for (let f = h0 + 0.02; f < h1 - 0.02; f += 0.03) for (const sd of [-1, 1]) b.add('root', 'dark', side(rrect(f, 0.026, f + 0.016, 0.034, 0.003), 0.001, 0).translate(sd * 0.0215, 0, 0));
  b.add('root', 'park', lathe([[0.022, h1], [0.022, h1 + 0.012], [0.013, h1 + 0.016]], BY + 0.006, 20));
  b.add('root', 'blued', lathe([[0.012, R1], [0.012, R1 + 0.06], [0.0095, R1 + 0.065], [0.0095, bF]], BY, 20));
  b.add('root', 'park', side([[bF - 0.06, BY - 0.012], [bF - 0.03, BY - 0.012], [bF - 0.03, BY + 0.016], [bF - 0.04, BY + 0.03], [bF - 0.052, BY + 0.03], [bF - 0.06, BY + 0.014]], 0.02, 0.002));
  for (const sd of [-1, 1]) b.add('root', 'park', box(0.0025, 0.02, 0.012, sd * 0.0075, BY + 0.034, -(bF - 0.046), 0.0006));
  let mF;
  if (att.muzzle === 'flash') { b.add('root', 'park', lathe([[0.0105, bF - 0.004], [0.0125, bF], [0.0125, bF + 0.075], [0.0085, bF + 0.078]], BY, 20)); for (let i = 0; i < 5; i++) b.add('root', 'dark', box(0.0035, 0.004, 0.05, 0, 0.012, 0, 0).rotateZ(i * Math.PI * 2 / 5).translate(0, BY, -(bF + 0.045))); mF = bF + 0.078; }
  else mF = buildMuzzle(b, att.muzzle, bF - 0.004, BY, 1.1);
  arMag(b, att, 'mag', 'park', 1.0, 0.1, 0.038, 0.024);
  // rear sight, or the side mount carrying the optic
  let sightY = 0.0565, sightZ = -(R1 + 0.012); const oz = -0.105;
  b.add('root', 'park', box(0.014, 0.005, 0.004, 0, 0.0545, -(R1 + 0.012), 0.0006));
  if (att.optic !== 'iron') {
    b.add('root', 'park', side(rectPts(0.02, 0.004, 0.18, 0.03), 0.003, 0.0006).translate(-0.0202, 0, 0));
    b.add('root', 'black', side([[0.04, 0.004], [0.17, 0.004], [0.17, 0.045], [0.04, 0.045]], 0.012, 0.0018).translate(-0.028, 0, 0));
    b.add('root', 'black', cross([[-0.034, 0.038], [0.012, 0.038], [0.012, 0.0435], [-0.034, 0.0435]], 0.0, 0.21, 0.0012));
    picRail(b, 'root', 'rail', 0.0, 0.21, RAIL, 0.0084, 0, 0);
    sightY = buildOptic(b, root, att.optic, RAIL, oz, parts, OPTICS); sightZ = oz;
  }
  if (att.under === 'bipod') buildUnder(b, 'bipod', h1 - 0.03, -0.012);
  b.into({ root, bolt, mag });
  return { root, sightY, sightZ, muzzleZ: -mF, muzzleY: BY, eject: new THREE.Vector3(0.022, 0.024, -0.1), parts,
    hands: { l: new THREE.Vector3(0, -0.012, -(h0 + 0.1)), r: new THREE.Vector3(0, -0.07, 0.05) } };
}
