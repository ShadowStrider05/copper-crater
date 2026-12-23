// The detailed first-person M4A1. Same contract as makeGun() in gunmodel.js: barrel down -z, bore at y 0.02, rail top at
// y 0.052. Shapes are drawn as side outlines or cross-sections with bevelled edges, then merged to one mesh per material.
// The simple version other soldiers carry still comes from gunmodel.js (sizes shared through the weapon's `model` data).
import * as THREE from 'three';
import { MT, materials, markMat, shapeOf, rectPts, slot, extr, side, cross, box, cyl, pin, lathe, Build, buildOptic, buildMuzzle, buildUnder, arMag, picRail, rrect, crossH, P, ribs } from './gunkit.js';

const BORE = 0.02, RAIL = 0.052;
export const makeM4 = (w, att, OPTICS) => makeAR(w, att, OPTICS, {});
// HK416 A5: quad rail, HK stock, steel magazine, piston (no gas tube)
export const makeHK416 = (w, att, OPTICS) => makeAR(w, att, OPTICS, { guard: 'quad', stock: 'hk', mag: 'hk', piston: true, mark: ['HK416 A5', 'CAL 5.56 MM'] });
// M110 SASS: long round free-float rail, fixed precision stock, 20-round 7.62 magazine, bigger muzzle devices
export const makeM110 = (w, att, OPTICS) => makeAR(w, att, OPTICS, { guard: 'round', stock: 'fixed', mag: 'sr25', ms: 1.15, barrelR: 0.0105, mark: ['M110 SASS', 'CAL 7.62 MM'] });

// The AR family. V picks the variant parts; the M4 is the default.
export function makeAR(w, att, OPTICS, V) {
  const M = materials(), md = w.def.model, b = new Build(), root = new THREE.Group(), parts = {};
  const F = M[md.col] ? md.col : 'poly';
  const rz = 0.04, recvF = md.recv - rz, guardF = recvF + md.guard, barrelF = guardF + md.barrel; // forward distances of the receiver, handguard and barrel ends
  const magF = 0.12;
  const bolt = parts.bolt = new THREE.Group(), mag = parts.mag = new THREE.Group();
  mag.position.set(0, -0.03, -magF); root.add(bolt, mag);

  // upper receiver, with the ejection port on the right
  b.add('root', 'black', cross([[-0.02, 0.001], [0.02, 0.001], [0.021, 0.006], [0.021, 0.03], [0.0125, 0.045], [-0.0125, 0.045], [-0.021, 0.03], [-0.021, 0.006]], -rz, recvF, 0.0016));
  b.add('root', 'dark', box(0.002, 0.0165, 0.06, 0.0205, 0.0225, -0.075, 0));
  b.add('root', 'black', side(rectPts(0.043, 0.0325, 0.107, 0.035), 0.004, 0.0006).translate(0.0205, 0, 0), side(rectPts(0.043, 0.0098, 0.107, 0.0125), 0.005, 0.0006).translate(0.0205, 0, 0));
  b.add('bolt', 'bright', box(0.003, 0.0125, 0.05, 0.0211, 0.0225, -0.074, 0.0008)); // bolt carrier
  b.add('bolt', 'dark', box(0.0034, 0.0015, 0.02, 0.0211, 0.0255, -0.066, 0), box(0.0034, 0.0015, 0.02, 0.0211, 0.0195, -0.066, 0));
  b.add('root', 'black', box(0.0018, 0.017, 0.058, 0, 0, 0, 0.0005).rotateZ(-0.35).translate(0.0245, 0.0025, -0.075));                       // dust cover, hanging open
  b.add('root', 'steel', new THREE.CylinderGeometry(0.0011, 0.0011, 0.064, 8).rotateX(Math.PI / 2).translate(0.0232, 0.0108, -0.075));
  b.add('root', 'black', side([[0.012, 0.012], [0.04, 0.01], [0.04, 0.034], [0.03, 0.034]], 0.012, 0.003).translate(0.021, 0, 0));            // brass deflector
  b.add('root', 'black', cyl(0.0068, 0.03, 0, 0, 0, 16).rotateY(-0.42).translate(0.0225, 0.027, -0.004));                                      // forward assist
  b.add('root', 'steel', cyl(0.0052, 0.008, 0, 0, 0, 16).rotateY(-0.42).translate(0.0305, 0.027, 0.0135));
  // lower receiver, flared magazine well, trigger guard
  b.add('root', 'black',
    side([[-rz, 0.0005], [-rz, -0.008], [-0.03, -0.021], [0.082, -0.024], [0.09, -0.008], [0.168, -0.006], [0.168, 0.0005]], 0.036, 0.0022),
    side([[0.0835, 0], [0.0865, -0.05], [0.0845, -0.055], [0.1575, -0.059], [0.1565, -0.05], [0.1565, 0]], 0.035, 0.0028),
    side([[0.0825, -0.05], [0.0825, -0.0565], [0.1595, -0.0605], [0.1595, -0.0535]], 0.0375, 0.0018));
  const tg = shapeOf([[0.022, -0.02], [0.026, -0.043], [0.034, -0.051], [0.077, -0.0515], [0.0855, -0.046], [0.0855, -0.02]]);
  b.add('root', 'black', side(tg, 0.013, 0.0012, [new THREE.Path([[0.0265, -0.022], [0.0295, -0.041], [0.036, -0.0478], [0.076, -0.0483], [0.0822, -0.044], [0.0822, -0.022]].map(p => new THREE.Vector2(...p)))]));
  b.add('root', 'steel', side([[0.047, -0.02], [0.0445, -0.03], [0.0475, -0.0425], [0.0505, -0.0425], [0.0485, -0.031], [0.0535, -0.02]], 0.0065, 0.001)); // trigger
  // pins and controls
  for (const [f, y, r] of [[-0.03, -0.006, 0.0035], [0.16, -0.0015, 0.0035], [0.034, -0.01, 0.0021], [0.056, -0.0105, 0.0021]]) b.add('root', 'steel', pin(r, 0.0385, 0, y, -f));
  b.add('root', 'steel', pin(0.0052, 0.004, 0.0188, -0.013, -0.0885), pin(0.0046, 0.003, -0.0188, -0.0095, -0.005));                          // mag release, selector hub
  b.add('root', 'black', side(rectPts(0.081, -0.0215, 0.0835, -0.004), 0.006, 0.0008).translate(0.0185, 0, 0), side(rectPts(0.0835, -0.0225, 0.096, -0.0205), 0.006, 0.0006).translate(0.0185, 0, 0));
  b.add('root', 'steel', side([[0.002, -0.0125], [0.024, -0.0105], [0.025, -0.0075], [0.002, -0.0065]], 0.004, 0.0008).translate(-0.0212, 0, 0)); // selector lever
  b.add('root', 'steel', side([[0.077, 0.002], [0.088, 0.002], [0.0885, -0.008], [0.0855, -0.022], [0.0795, -0.022], [0.0785, -0.008]], 0.0045, 0.001).translate(-0.0195, 0, 0)); // bolt catch
  // charging handle
  b.add('root', 'black', box(0.014, 0.007, 0.03, 0, 0.0405, rz + 0.004), box(0.048, 0.0075, 0.0115, 0, 0.0405, rz + 0.0105, 0.0018), box(0.012, 0.0062, 0.017, -0.023, 0.0405, rz + 0.004, 0.0015));
  // roll-marks (left side)
  const mk = new THREE.Mesh(new THREE.PlaneGeometry(0.052, 0.026), V.mark ? markMat('COPPER CRATER', ...V.mark) : M.mark); mk.rotation.y = -Math.PI / 2; mk.position.set(-0.01765, -0.031, -0.1215); root.add(mk);

  // top rail: a low base and separate cross-slotted teeth
  b.add('root', 'rail', cross([[-0.0078, 0.043], [0.0078, 0.043], [0.0078, 0.0485], [-0.0078, 0.0485]], -rz, guardF, 0.0004));
  for (let f = -rz + 0.0004; f < guardF - 0.005; f += 0.01) b.add('root', 'rail', cross([[-0.0078, 0.0465], [0.0078, 0.0465], [0.0106, 0.0494], [0.0084, RAIL], [-0.0084, RAIL], [-0.0106, 0.0494]], f, f + 0.0052, 0.0004));

  const ap = 0.0235, cy = 0.0205, L = guardF - recvF;
  if (!V.guard) {
    const pw = 2 * ap * Math.tan(Math.PI / 8);
    for (let k = 0; k < 8; k++) {
      if (k === 2) continue; // the rail sits here
      const s = shapeOf(rectPts(recvF + 0.001, -pw / 2, guardF, pw / 2));
      if (k % 2 === 0 || k === 1 || k === 3) for (let f = recvF + 0.04; f < guardF - 0.022; f += 0.043) s.holes.push(slot(f, 0, 0.032, 0.0072));
      b.add('root', F, extr(s, 0.003, 0.0007).rotateY(Math.PI / 2).translate(ap - 0.0015, 0, 0).rotateZ(k * Math.PI / 4).translate(0, cy, 0));
    }
    b.add('root', F, box(0.017, 0.006, L - 0.001, 0, 0.0425, -(recvF + guardF) / 2, 0.0006));
  } else if (V.guard === 'quad') {
    // four-sided rail: a rounded square tube with rails on the sides and bottom, ladder covers on the sides
    const sh = shapeOf(rrect(-0.0215, cy - 0.0215, 0.0215, cy + 0.0225, 0.007)); sh.holes.push(P(rrect(-0.0172, cy - 0.0172, 0.0172, cy + 0.018, 0.005).reverse()));
    b.add('root', 'black', crossH(sh, recvF + 0.001, guardF, 0.0015));
    for (const r of [-Math.PI / 2, Math.PI / 2, Math.PI]) picRail(b, 'root', 'rail', recvF + 0.012, guardF - 0.004, 0.0262, 0.0082, r, cy);
    for (const sd of [-1, 1]) for (let f = recvF + 0.03; f < guardF - 0.07; f += 0.105) {
      b.add('root', F, box(0.0042, 0.016, 0.09, sd * 0.0292, cy, -(f + 0.045), 0.0012));
      for (let i = 0; i < 7; i++) b.add('root', F, box(0.0012, 0.0128, 0.0042, sd * 0.0316, cy, -(f + 0.008 + i * 0.0125), 0.0004));
    }
    b.add('root', 'black', lathe([[0.022, guardF - 0.002], [0.0235, guardF], [0.0235, guardF + 0.006], [0.0115, guardF + 0.009]], cy, 24)); // front cap
  } else if (V.guard === 'round') {
    // round free-float tube with lightening holes, short rails at 3, 6 and 9 o'clock near the front
    const tube = shapeOf(rrect(-0.024, cy - 0.024, 0.024, cy + 0.022, 0.02, 5)); tube.holes.push(P(rrect(-0.0205, cy - 0.0205, 0.0205, cy + 0.0185, 0.017, 5).reverse()));
    b.add('root', F, crossH(tube, recvF + 0.001, guardF, 0.0015));
    for (const sd of [-1, 1]) for (let f = recvF + 0.03; f < guardF - 0.11; f += 0.036) { const sl = shapeOf(rrect(f, cy - 0.007, f + 0.024, cy + 0.007, 0.0045)); b.add('root', 'dark', side(sl, 0.0012, 0).translate(sd * 0.0242, 0, 0)); }
    for (const r of [-Math.PI / 2, Math.PI / 2, Math.PI]) picRail(b, 'root', 'rail', guardF - 0.1, guardF - 0.008, 0.0275, 0.0082, r, cy);
    for (const r of [Math.PI]) picRail(b, 'root', 'rail', recvF + 0.03, recvF + 0.15, 0.0275, 0.0082, r, cy);
  }
  b.add('root', 'black', lathe([[0.0195, recvF - 0.002], [0.0205, recvF], [0.0205, recvF + 0.022], [0.017, recvF + 0.024]], cy));               // barrel nut
  for (const s of [-1, 1]) for (const f of [0.009, 0.02]) b.add('root', 'steel', pin(0.0024, 0.0016, s * (ap + 0.0004), cy, -(recvF + f), 6));      // clamp screws

  // barrel, gas block and tube
  const bR = V.barrelR || 0.0088;
  b.add('root', 'steel', lathe([[0.0125, recvF], [0.0125, recvF + 0.06], [bR, recvF + 0.068], [bR, guardF - 0.07], [bR + 0.0007, guardF - 0.068], [bR + 0.0007, barrelF - 0.002], [0.0078, barrelF], [0.004, barrelF]], BORE));
  b.add('root', 'black', box(0.02, 0.027, 0.03, 0, BORE + 0.003, -(guardF - 0.085), 0.002));
  if (!V.piston) b.add('root', 'steel', cyl(0.0024, L - 0.09, 0, BORE + 0.0135, -(recvF + (L - 0.09) / 2), 8));
  else b.add('root', 'steel', cyl(0.0034, L - 0.1, 0, BORE + 0.0135, -(recvF + 0.01 + (L - 0.1) / 2), 10)); // piston op rod
  // muzzle devices
  const muzzleF = buildMuzzle(b, att.muzzle, barrelF - 0.012, BORE, V.ms || 1);

  // stock: buffer tube, castle nut, and a collapsible stock with a cut-out
  const ty = 0.0175;
  b.add('root', 'black', cyl(0.0145, 0.16, 0, ty, rz + 0.08, 24), box(0.033, 0.041, 0.0045, 0, ty - 0.004, rz + 0.0025, 0.001));
  b.add('root', 'steel', cyl(0.0178, 0.0085, 0, ty, rz + 0.0095, 12));
  if (!V.stock) {
    const st = shapeOf([[-0.108, 0.036], [-0.105, 0.03], [-0.105, 0.001], [-0.112, -0.006], [-0.15, -0.012], [-0.2, -0.045], [-0.243, -0.09], [-0.262, -0.093], [-0.268, 0.036]]);
    b.add('root', F, side(st, 0.036, 0.0055, [new THREE.Path([[-0.178, -0.014], [-0.212, -0.041], [-0.243, -0.072], [-0.248, -0.014]].map(p => new THREE.Vector2(...p)))], 3));
    b.add('root', F, side([[-0.118, -0.004], [-0.118, -0.0125], [-0.128, -0.019], [-0.163, -0.022], [-0.166, -0.012]], 0.014, 0.0025));                 // adjustment lever
    for (let i = 0; i < 4; i++) b.add('root', F, box(0.0378, 0.0022, 0.05, 0, 0.004 + i * 0.0065, 0.15, 0.0006));
    b.add('root', 'rubber', side([[-0.266, 0.037], [-0.262, -0.094], [-0.271, -0.095], [-0.277, -0.03], [-0.278, 0.033], [-0.275, 0.037]], 0.038, 0.0035, [], 2));
  } else if (V.stock === 'hk') {
    // HK-style stock: a deeper solid body with two storage tubes along its sides and a thick butt pad
    b.add('root', F, side([[-0.104, 0.037], [-0.104, 0.0], [-0.13, -0.022], [-0.2, -0.052], [-0.252, -0.088], [-0.262, -0.092], [-0.268, 0.038]], 0.04, 0.006, [], 3));
    for (const sd of [-1, 1]) { b.add('root', F, cyl(0.0105, 0.13, sd * 0.016, -0.006, 0.195, 18)); b.add('root', 'black', cyl(0.0108, 0.008, sd * 0.016, -0.006, 0.128, 18)); }
    b.add('root', F, side([[-0.112, -0.004], [-0.112, -0.016], [-0.124, -0.024], [-0.15, -0.026], [-0.152, -0.014]], 0.016, 0.0025));
    b.add('root', 'rubber', side([[-0.266, 0.039], [-0.262, -0.094], [-0.282, -0.096], [-0.288, -0.03], [-0.288, 0.034], [-0.284, 0.039]], 0.042, 0.0045, [], 2));
    for (let i = 0; i < 6; i++) b.add('root', 'rubber', box(0.043, 0.0026, 0.004, 0, -0.08 + i * 0.022, 0.288, 0.0006));
  } else if (V.stock === 'fixed') {
    // fixed precision stock: straight comb with an adjustable cheek piece, a grip notch for the support hand, adjustable butt
    b.add('root', F, side([[-0.11, 0.037], [-0.11, -0.004], [-0.16, -0.03], [-0.2, -0.05], [-0.222, -0.05], [-0.228, -0.068], [-0.262, -0.082], [-0.3, -0.088], [-0.3, 0.032]], 0.04, 0.006, [], 3));
    b.add('root', F, side([[-0.15, 0.038], [-0.29, 0.038], [-0.29, 0.054], [-0.16, 0.054]], 0.03, 0.006, [], 2));
    b.add('root', 'black', cyl(0.004, 0.09, -0.0, 0.044, 0.21, 10));
    b.add('root', 'steel', pin(0.005, 0.044, 0, 0.042, 0.245, 12));
    b.add('root', 'black', side([[-0.3, 0.036], [-0.3, -0.09], [-0.31, -0.09], [-0.31, 0.036]], 0.038, 0.0015));
    b.add('root', 'rubber', side([[-0.31, 0.038], [-0.31, -0.092], [-0.322, -0.093], [-0.326, -0.03], [-0.326, 0.034], [-0.322, 0.038]], 0.04, 0.004, [], 2));
  }
  if (!V.stock) for (const s of [-1, 1]) b.add('root', 'steel', pin(0.0055, 0.0012, s * 0.0183, -0.0035, 0.257));                                              // sling sockets

  // pistol grip with moulded finger grooves and side texture
  b.add('root', F, side([[-0.026, -0.015], [-0.034, -0.026], [-0.0325, -0.036], [-0.054, -0.106], [-0.051, -0.113], [-0.017, -0.116], [-0.0125, -0.108], [-0.004, -0.083], [0.003, -0.075], [0.002, -0.062], [0.0095, -0.052], [0.009, -0.04], [0.02, -0.031], [0.0215, -0.017]], 0.031, 0.0065, [], 3));
  for (let i = 0; i < 9; i++) b.add('root', F, box(0.0322, 0.0016, 0.021 - Math.abs(i - 4) * 0.0012, 0, 0, 0, 0.0004).rotateX(-0.3).translate(0, -0.05 - i * 0.006, 0.0155 + i * 0.00185));

  // magazine: a smooth curve, ribs, floor plate, and rounds you can see during a reload
  if (V.mag === 'hk') { arMag(b, att, 'mag', 'park', 1.45); for (const sd of [-1, 1]) b.add('mag', 'park', box(0.0012, 0.07, 0.006, sd * 0.0122, -0.06, -0.012, 0.0003)); }
  else if (V.mag === 'sr25') arMag(b, att, 'mag', 'poly', 0.5, 0.125, 0.034, 0.025);
  else arMag(b, att);

  // grips and bipod under the handguard
  const uy = cy - ap, uf = recvF + L * (att.under === 'agrip' ? 0.45 : att.under === 'bipod' ? 0.85 : 0.55), hand = buildUnder(b, att.under, uf, uy);
  const ly = hand ? hand.ly : -0.022, lz = hand ? hand.lz : -(recvF + L * 0.55);

  // iron sights, folded flat under an optic
  const irons = att.optic === 'iron', H = OPTICS.iron.sightY, up = (g, f) => { if (!irons) g.rotateX(-Math.PI / 2 + 0.05); // folds forward, out of the aiming view
    return g.translate(0, RAIL + (irons ? 0 : 0.0055), -f); };
  const fF = guardF - 0.03, fR = -rz + 0.015;
  b.add('root', 'black', box(0.024, 0.008, 0.02, 0, RAIL + 0.0025, -fF, 0.0012), box(0.025, 0.008, 0.02, 0, RAIL + 0.0025, -fR, 0.0012));
  b.add('root', 'black', up(box(0.018, 0.0075, 0.006, 0, 0.0085, 0, 0.001), fF), up(box(0.0028, H - 0.008, 0.0028, 0, (H + 0.008) / 2, 0, 0.0003), fF));
  for (const s of [-1, 1]) b.add('root', 'black', up(box(0.0024, H - 0.003, 0.006, s * 0.0095, (H + 0.009) / 2, 0, 0.0007).rotateZ(-s * 0.05), fF));
  b.add('root', 'black', up(box(0.014, 0.011, 0.005, 0, 0.0095, 0, 0.001), fR), up(new THREE.TorusGeometry(0.0062, 0.002, 10, 28).translate(0, H, 0), fR));

  // optic
  const o = OPTICS[att.optic], oz = rz - md.recv * 0.55, sightY = RAIL + o.sightY;
  buildOptic(b, root, att.optic, RAIL, oz, parts, OPTICS);

  b.into({ root, bolt, mag });
  return { root, sightY: irons ? RAIL + H : sightY, sightZ: irons ? -fR : oz, muzzleZ: -muzzleF, muzzleY: BORE, eject: new THREE.Vector3(0.024, 0.024, -0.075), parts,
    hands: { l: new THREE.Vector3(0, ly, lz), r: new THREE.Vector3(0, -0.07, 0.005) } };
}
