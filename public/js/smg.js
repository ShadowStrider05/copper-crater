// Detailed first-person submachine guns: MP5A3, Vector .45 and P90. Same contract as makeGun() in gunmodel.js.
import * as THREE from 'three';
import { MT, materials, markMat, shapeOf, rectPts, side, cross, box, cyl, pin, lathe, Build, buildOptic, buildMuzzle, buildUnder, arMag, picRail, rrect, crossH, P, foldIrons, arGrip, trigGroup, ribs } from './gunkit.js';

const BORE = 0.02, RAIL = 0.052;
const mark = (root, x, y, f, w, a, c) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, w / 2), markMat('COPPER CRATER', a, c)); m.rotation.y = -Math.PI / 2; m.position.set(x, y, -f); root.add(m); };

// ---------- MP5A3: round stamped receiver, cocking tube over the barrel, drum rear sight, collapsing stock
export function makeMP5(w, att, OPTICS) {
  materials(); const b = new Build(), root = new THREE.Group(), parts = {};
  const bolt = parts.bolt = new THREE.Group(), mag = parts.mag = new THREE.Group(); mag.position.set(0, -0.03, -0.118); root.add(bolt, mag);
  const r0 = -0.035, r1 = 0.215, cy = 0.024;
  // receiver: rounded top, flat sides, a stamped rib down each side
  b.add('root', 'black', cross([[-0.0185, -0.008], [0.0185, -0.008], [0.0185, 0.03], [0.014, 0.039], [0.007, 0.043], [-0.007, 0.043], [-0.014, 0.039], [-0.0185, 0.03]], r0, r1, 0.0012));
  for (const sd of [-1, 1]) { b.add('root', 'black', side(rectPts(r0 + 0.01, 0.014, r1 - 0.01, 0.019), 0.0018, 0.0004).translate(sd * 0.0192, 0, 0)); for (const f of [0.0, 0.06, 0.15, 0.2]) b.add('root', 'steel', pin(0.0022, 0.0012, sd * 0.019, 0.004, -f, 8)); }
  b.add('root', 'black', cyl(0.019, 0.004, 0, 0.016, -r0 + 0.002, 20)); // end cap
  b.add('root', 'dark', box(0.002, 0.014, 0.05, 0.0186, 0.024, -0.085, 0)); b.add('bolt', 'bright', box(0.003, 0.01, 0.044, 0.0178, 0.024, -0.085, 0.0006));
  // trigger housing, grip, magazine well and paddle release
  b.add('root', 'black', side([[-0.04, -0.007], [-0.04, -0.018], [0.08, -0.018], [0.09, -0.008]], 0.032, 0.002));
  trigGroup(b, 0.018, 0.075, -0.018, 'black');
  b.add('root', 'black', side([[0.093, -0.004], [0.097, -0.03], [0.147, -0.03], [0.145, -0.004]], 0.03, 0.002));
  b.add('root', 'steel', side([[0.078, -0.022], [0.09, -0.03], [0.094, -0.026], [0.084, -0.019]], 0.014, 0.001));
  arGrip(b, 'black', -0.003);
  for (const sd of [-1, 1]) b.add('root', 'steel', side([[-0.03, -0.004], [-0.004, -0.0005], [-0.002, -0.007], [-0.03, -0.01]], 0.003, 0.0006).translate(sd * 0.017, 0, 0)); // selector
  mark(root, -0.0193, 0.006, 0.08, 0.04, 'MP5A3', 'CAL 9 MM');
  // cocking tube over the barrel, slim handguard round it, cocking handle on the left near the front
  b.add('root', 'black', cyl(0.009, 0.15, 0, cy + 0.012, -(r1 + 0.075), 16));
  b.add('root', 'poly', cross([[-0.017, -0.01], [0.017, -0.01], [0.0205, 0.0], [0.0215, 0.022], [0.017, 0.036], [-0.017, 0.036], [-0.0215, 0.022], [-0.0205, 0.0]], r1 + 0.003, r1 + 0.125, 0.004));
  for (let f = r1 + 0.012; f < r1 + 0.118; f += 0.01) b.add('root', 'poly', box(0.0435, 0.0016, 0.004, 0, -0.0, -f, 0.0004));
  b.add('bolt', 'black', box(0.004, 0.006, 0.01, -0.014, cy + 0.012, -(r1 + 0.135), 0.001), cyl(0.004, 0.03, 0, 0, 0, 10).rotateY(Math.PI / 2 - 0.3).translate(-0.028, cy + 0.016, -(r1 + 0.128)));
  // barrel, front sight ring, three-lug
  const bF = r1 + 0.215;
  b.add('root', 'steel', lathe([[0.0085, r1], [0.0085, bF - 0.03], [0.0095, bF - 0.028], [0.0095, bF]], BORE, 18));
  const fs = r1 + 0.155;
  b.add('root', 'black', side([[fs - 0.012, BORE - 0.012], [fs + 0.012, BORE - 0.012], [fs + 0.012, cy + 0.028], [fs - 0.012, cy + 0.028]], 0.024, 0.002));
  b.add('root', 'black', new THREE.TorusGeometry(0.0095, 0.0022, 8, 24).translate(0, cy + 0.03, -fs));
  b.add('root', 'steel', cyl(0.0012, 0.01, 0, 0, 0, 6).rotateX(Math.PI / 2).translate(0, cy + 0.028, -fs));
  for (let i = 0; i < 3; i++) b.add('root', 'steel', box(0.004, 0.003, 0.014, 0, 0.0108, 0, 0.0005).rotateZ(i * Math.PI * 2 / 3).translate(0, BORE, -(bF - 0.022)));
  const mF = buildMuzzle(b, att.muzzle, bF - 0.004, BORE, 0.9);
  // collapsing stock: two struts to a curved butt plate
  for (const sd of [-1, 1]) b.add('root', 'steel', cyl(0.004, 0.15, sd * 0.017, 0.016, 0.105, 10));
  b.add('root', 'black', side([[-0.035, 0.03], [-0.05, 0.03], [-0.05, 0.002], [-0.035, 0.002]], 0.036, 0.002));
  b.add('root', 'black', side([[-0.17, 0.036], [-0.18, 0.04], [-0.192, 0.034], [-0.192, -0.085], [-0.18, -0.09], [-0.172, -0.08]], 0.04, 0.004, [], 2));
  b.add('root', 'rubber', side([[-0.192, 0.032], [-0.192, -0.083], [-0.198, -0.083], [-0.198, 0.032]], 0.038, 0.002));
  // 30-round 9 mm magazine
  arMag(b, att, 'mag', 'black', 1.7, 0.19, 0.019, 0.019);
  // drum rear sight on the receiver, claw-mount rail for optics
  const irons = att.optic === 'iron', rs = r0 + 0.02;
  b.add('root', 'black', side([[rs - 0.014, 0.04], [rs + 0.018, 0.04], [rs + 0.016, cy + 0.024], [rs - 0.012, cy + 0.024]], 0.022, 0.002));
  b.add('root', 'black', cyl(0.009, 0.02, 0, 0, 0, 18).rotateY(Math.PI / 2).translate(0, cy + 0.03, -rs));
  b.add('root', 'dark', cyl(0.0016, 0.004, 0, cy + 0.03, -rs + 0.009, 8));
  let sightY = cy + 0.03, sightZ = -rs; const oz = -0.08;
  if (!irons) {
    b.add('root', 'black', side([[0.02, 0.041], [0.15, 0.041], [0.15, 0.044], [0.02, 0.044]], 0.03, 0.001));
    for (const f of [0.035, 0.135]) b.add('root', 'black', box(0.044, 0.012, 0.016, 0, 0.036, -f, 0.002), pin(0.004, 0.006, 0.025, 0.036, -f, 10));
    picRail(b, 'root', 'rail', 0.015, 0.155, RAIL, 0.0084, 0, 0);
    sightY = buildOptic(b, root, att.optic, RAIL, oz, parts, OPTICS); sightZ = oz;
  }
  const hand = att.under !== 'none' ? (picRail(b, 'root', 'rail', r1 + 0.02, r1 + 0.11, 0.0115, 0.0082, Math.PI, 0), buildUnder(b, att.under, r1 + 0.065, -0.0115)) : null;
  b.into({ root, bolt, mag });
  return { root, sightY, sightZ, muzzleZ: -mF, muzzleY: BORE, eject: new THREE.Vector3(0.02, 0.025, -0.085), parts,
    hands: { l: hand ? new THREE.Vector3(0, hand.ly, hand.lz) : new THREE.Vector3(0, -0.012, -(r1 + 0.06)), r: new THREE.Vector3(0, -0.07, 0.008) } };
}

// ---------- Vector: tall angular lower with the mechanism block in front of the trigger, straight magazine, folding stock
export function makeVector(w, att, OPTICS) {
  materials(); const b = new Build(), root = new THREE.Group(), parts = {};
  const bolt = parts.bolt = new THREE.Group(), mag = parts.mag = new THREE.Group(); mag.position.set(0, -0.03, -0.128); root.add(bolt, mag);
  const r0 = -0.05, r1 = 0.27;
  // upper receiver with the full-length top rail and short side rails at the front
  b.add('root', 'black', cross([[-0.02, 0.004], [0.02, 0.004], [0.021, 0.008], [0.021, 0.04], [0.016, 0.0445], [-0.016, 0.0445], [-0.021, 0.04], [-0.021, 0.008]], r0, r1, 0.0016));
  picRail(b, 'root', 'rail', r0 + 0.003, r1, RAIL, 0.0084, 0, 0);
  for (const r of [-Math.PI / 2, Math.PI / 2]) picRail(b, 'root', 'rail', r1 - 0.075, r1 - 0.004, 0.0245, 0.0078, r, BORE + 0.004);
  b.add('root', 'dark', box(0.002, 0.014, 0.046, 0.021, 0.026, -0.075, 0)); b.add('bolt', 'bright', box(0.003, 0.01, 0.04, 0.0205, 0.026, -0.075, 0.0006));
  b.add('bolt', 'black', box(0.006, 0.008, 0.014, -0.023, 0.032, -0.2, 0.0015)); b.add('root', 'dark', box(0.002, 0.004, 0.1, -0.0212, 0.032, -0.16, 0));
  // the lower: grip, trigger guard, and the slanted block that houses the recoil mechanism
  const Lw = 0.04;
  b.add('root', 'poly', side([[r0, 0.006], [r1 - 0.01, 0.006], [r1 - 0.012, -0.006], [0.172, -0.096], [0.152, -0.096], [0.152, -0.04], [0.108, -0.04], [0.104, -0.02], [0.02, -0.02], [r0 + 0.01, -0.012]], Lw, 0.004, [], 2));
  for (let i = 0; i < 4; i++) b.add('root', 'dark', side([[0.236 - i * 0.02, -0.012 - i * 0.018], [0.244 - i * 0.02, -0.012 - i * 0.018], [0.236 - i * 0.02, -0.024 - i * 0.018], [0.228 - i * 0.02, -0.024 - i * 0.018]], Lw + 0.001, 0));
  trigGroup(b, 0.04, 0.104, -0.02, 'poly');
  arGrip(b, 'poly', 0.012);
  // magazine well (Glock pattern) at the front of the trigger guard
  b.add('root', 'poly', side([[0.106, -0.04], [0.108, -0.105], [0.152, -0.105], [0.152, -0.04]], 0.03, 0.003));
  for (const sd of [-1, 1]) b.add('root', 'steel', pin(0.005, 0.004, sd * 0.02, -0.004, -0.13, 12), side([[0.0, -0.006], [0.024, -0.004], [0.025, 0.0], [0.0, -0.001]], 0.004, 0.0008).translate(sd * 0.021, 0, 0));
  mark(root, -0.021, -0.006, 0.075, 0.04, 'VECTOR', 'CAL .45 ACP');
  // barrel shroud and barrel, muzzle device
  b.add('root', 'black', cross(rrect(-0.016, BORE - 0.016, 0.016, BORE + 0.018, 0.006), r1, r1 + 0.03, 0.0012));
  const bF = r1 + 0.06;
  b.add('root', 'steel', lathe([[0.0105, r1], [0.0105, bF - 0.01], [0.0095, bF]], BORE, 18));
  const mF = buildMuzzle(b, att.muzzle, bF - 0.004, BORE, 1.05);
  // folding stock: hinge block, buffer-tube adapter and a collapsible stock
  b.add('root', 'black', box(0.03, 0.036, 0.022, 0, 0.022, -r0 + 0.011, 0.002)); b.add('root', 'steel', pin(0.0045, 0.034, 0, 0.012, -r0 + 0.006, 10));
  b.add('root', 'black', cyl(0.0145, 0.1, 0, 0.026, -r0 + 0.07, 22));
  b.add('root', 'poly', side([[-0.1, 0.044], [-0.1, 0.014], [-0.14, -0.004], [-0.21, -0.07], [-0.235, -0.074], [-0.24, 0.044]], 0.034, 0.005, [P([[-0.15, 0.008], [-0.205, -0.05], [-0.222, -0.052], [-0.224, 0.006]])], 3));
  b.add('root', 'rubber', side([[-0.24, 0.045], [-0.236, -0.075], [-0.248, -0.076], [-0.252, 0.043]], 0.036, 0.003));
  // 30-round straight magazine with a base pad
  const ml = att.mag === 'ext' ? 0.21 : 0.17;
  b.add('mag', 'black', side([[-0.018, 0.016], [0.018, 0.016], [0.02, -ml], [-0.016, -ml]], 0.022, 0.002));
  b.add('mag', 'black', box(0.028, 0.012, 0.044, 0, -ml - 0.004, -0.002, 0.003));
  if (att.mag === 'fast') b.add('mag', 'tan', box(0.01, 0.02, 0.02, 0, -ml - 0.016, 0.01, 0.003));
  b.add('mag', 'brass', cyl(0.0056, 0.022, 0, 0.018, 0.004, 12)); b.add('mag', 'copper', cyl(0.0058, 0.008, 0, 0.018, -0.011, 12, 0.003));
  // irons and optic
  const irons = att.optic === 'iron', H = OPTICS.iron.sightY, fF = r1 - 0.012, fR = r0 + 0.016;
  foldIrons(b, H, irons, fF, fR, RAIL);
  const oz = -0.08, sightY = buildOptic(b, root, att.optic, RAIL, oz, parts, OPTICS);
  const hand = att.under !== 'none' ? (picRail(b, 'root', 'rail', 0.24, r1 - 0.004, 0.012, 0.008, Math.PI, 0), buildUnder(b, att.under, 0.258, -0.012)) : null;
  b.into({ root, bolt, mag });
  return { root, sightY: irons ? RAIL + H : sightY, sightZ: irons ? -fR : oz, muzzleZ: -mF, muzzleY: BORE, eject: new THREE.Vector3(0.022, 0.026, -0.075), parts,
    hands: { l: hand ? new THREE.Vector3(0, hand.ly, hand.lz) : new THREE.Vector3(0, -0.05, -0.2), r: new THREE.Vector3(0, -0.07, -0.007) } };
}

// ---------- P90: bullpup shell with the thumbhole grip, front trigger loop, and the clear magazine lying on top
export function makeP90(w, att, OPTICS) {
  const M = materials(), b = new Build(), root = new THREE.Group(), parts = {};
  const bolt = parts.bolt = new THREE.Group(); root.add(bolt);
  const F = w.def.model.col === 'tan' ? 'fde' : 'poly';
  // body: one moulded shell from the butt to the muzzle end
  const body = shapeOf([[-0.22, 0.03], [-0.22, -0.06], [-0.205, -0.075], [-0.12, -0.075], [-0.1, -0.055], [-0.02, -0.035], [0.02, -0.08], [0.05, -0.1], [0.1, -0.1], [0.14, -0.075], [0.2, -0.06], [0.24, -0.03], [0.28, -0.015], [0.3, 0.0], [0.3, 0.03], [0.24, 0.036], [-0.18, 0.036]]);
  body.holes.push(P([[0.04, -0.04], [0.06, -0.08], [0.1, -0.082], [0.14, -0.058], [0.12, -0.038]]), P([[-0.06, -0.02], [-0.04, -0.05], [-0.01, -0.06], [0.0, -0.035], [0.0, -0.012]]));
  b.add('root', F, side(body, 0.046, 0.007, [], 3));
  b.add('root', 'black', side([[-0.205, 0.028], [-0.205, -0.068], [-0.225, -0.06], [-0.226, 0.026]], 0.044, 0.003)); // butt pad
  for (let i = 0; i < 6; i++) b.add('root', F, box(0.047, 0.0016, 0.008, 0, -0.03 - i * 0.005, -0.015 + i * 0.002, 0.0004)); // thumbhole texture
  // the trigger in the front loop, a cocking slot on each side
  b.add('root', 'steel', side([[0.075, -0.035], [0.072, -0.046], [0.076, -0.056], [0.079, -0.055], [0.077, -0.046], [0.082, -0.035]], 0.008, 0.001));
  for (const sd of [-1, 1]) { b.add('root', 'dark', box(0.002, 0.006, 0.11, sd * 0.0232, 0.0, -0.18, 0)); b.add('bolt', 'black', box(0.008, 0.007, 0.012, sd * 0.026, 0.0, -0.225, 0.0015)); }
  b.add('root', 'steel', cyl(0.009, 0.003, 0, 0, 0, 16).rotateX(Math.PI / 2).translate(0, -0.032, -0.06)); // selector disc under the trigger
  mark(root, -0.0235, -0.01, 0.12, 0.042, 'P90', 'CAL 5.7x28');
  // the clear magazine along the top, rounds showing through
  const top = 0.036;
  b.add('root', 'poly', cross([[-0.022, top], [0.022, top], [0.022, top + 0.006], [-0.022, top + 0.006]], -0.14, 0.2, 0.0008));
  const clr = new THREE.MeshStandardMaterial({ color: 0x8f9488, roughness: 0.15, metalness: 0, transparent: true, opacity: 0.45, envMap: M.glass.envMap });
  const mg = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.018, 0.34), clr); mg.position.set(0, top + 0.016, -0.03); root.add(mg);
  for (let i = 0; i < 24; i++) b.add('root', 'brass', cyl(0.0035, 0.022, 0, 0, 0, 8).rotateY(Math.PI / 2).translate(0, top + 0.014, -(-0.14 + i * 0.0135)));
  b.add('root', 'poly', box(0.044, 0.02, 0.02, 0, top + 0.016, 0.145, 0.003), box(0.044, 0.006, 0.08, 0, top + 0.027, 0.11, 0.002));
  // rail bridge over the front of the magazine, the iron ring sight on it
  b.add('root', 'black', side([[0.12, top + 0.004], [0.26, top + 0.004], [0.26, top + 0.032], [0.232, top + 0.036], [0.15, top + 0.036], [0.12, top + 0.028]], 0.03, 0.003, [P([[0.14, top + 0.008], [0.23, top + 0.008], [0.23, top + 0.026], [0.14, top + 0.026]])]));
  picRail(b, 'root', 'rail', 0.12, 0.26, RAIL, 0.0084, 0, 0);
  // barrel stub and muzzle
  b.add('root', 'steel', lathe([[0.0095, 0.29], [0.0095, 0.33]], BORE, 16));
  const mF = buildMuzzle(b, att.muzzle, 0.325, BORE, 0.9);
  const irons = att.optic === 'iron', H = OPTICS.iron.sightY;
  let sightY = RAIL + H, sightZ = -0.14; const oz = -0.19;
  if (irons) { b.add('root', 'black', box(0.02, H - 0.006, 0.008, 0, RAIL + (H - 0.006) / 2, -0.14, 0.001), new THREE.TorusGeometry(0.006, 0.0018, 8, 24).translate(0, RAIL + H, -0.14)); b.add('root', 'black', box(0.003, H - 0.004, 0.003, 0, RAIL + H / 2, -0.25, 0.0004)); }
  else sightY = buildOptic(b, root, att.optic, RAIL, oz, parts, OPTICS), sightZ = oz;
  let hand = null;
  if (att.under === 'agrip') { picRail(b, 'root', 'rail', 0.21, 0.28, 0.022, 0.008, Math.PI, 0); hand = buildUnder(b, 'agrip', 0.245, -0.022); }
  b.into({ root, bolt });
  return { root, sightY, sightZ, muzzleZ: -mF, muzzleY: BORE, eject: new THREE.Vector3(0.0, -0.08, -0.02), parts,
    hands: { l: hand ? new THREE.Vector3(0, hand.ly, hand.lz) : new THREE.Vector3(0, -0.05, -0.14), r: new THREE.Vector3(0, -0.05, 0.0) } };
}
