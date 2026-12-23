// Detailed first-person launchers: RPG-7 (HEAT, frag and thermobaric rockets), Carl Gustaf M4 and M320.
// Same contract as makeLauncher() in gunmodel.js: the tube along -z at y 0, the round in parts.mag.
import * as THREE from 'three';
import { materials, markMat, shapeOf, rectPts, side, cross, box, cyl, pin, lathe, Build, rrect, P, ribs, picRail, arGrip, trigGroup } from './gunkit.js';

const mark = (g, x, y, f, w, a, c) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, w / 2), markMat('COPPER CRATER', a, c)); m.rotation.y = -Math.PI / 2; m.position.set(x, y, -f); g.add(m); };
const vgrip = (b, f, y, mat = 'wood') => b.add('root', mat, side([[f - 0.02, y], [f + 0.018, y], [f + 0.012, y - 0.08], [f + 0.016, y - 0.09], [f - 0.022, y - 0.092], [f - 0.026, y - 0.08]], 0.03, 0.007, [], 3));

// ---------- RPG-7: steel tube, wooden heat guards, flared venturi, two grips, folding sights, and the rocket in front
export function makeRPG7(w, att) {
  const M = materials(), b = new Build(), root = new THREE.Group(), parts = {};
  const head = parts.mag = new THREE.Group(); root.add(head);
  // tube from the venturi (f -0.35) to the muzzle (f 0.6)
  b.add('root', 'park', lathe([[0.0001, -0.43], [0.046, -0.43], [0.048, -0.425], [0.038, -0.36], [0.026, -0.33], [0.0235, -0.31], [0.0235, 0.56], [0.026, 0.57], [0.026, 0.6], [0.022, 0.602], [0.0001, 0.602]], 0, 32));
  b.add('root', 'dark', lathe([[0.04, -0.4305], [0.0001, -0.4305]], 0, 32));
  b.add('root', 'park', lathe([[0.0255, -0.315], [0.029, -0.31], [0.029, -0.29], [0.0255, -0.285]], 0, 28), lathe([[0.0255, 0.525], [0.0285, 0.53], [0.0285, 0.55], [0.0255, 0.555]], 0, 28));
  // wooden heat guards in two halves, clamped by steel bands
  b.add('root', 'wood', lathe([[0.0235, -0.24], [0.033, -0.235], [0.036, -0.2], [0.036, 0.05], [0.033, 0.07], [0.0235, 0.075]], 0, 24));
  for (const f of [-0.225, -0.02, 0.06]) b.add('root', 'steel', lathe([[0.0365, f - 0.006], [0.038, f - 0.004], [0.038, f + 0.004], [0.0365, f + 0.006]], 0, 24));
  b.add('root', 'dark', box(0.074, 0.002, 0.3, 0, 0, 0.08, 0));
  // pistol grip with trigger and guard, forward grip
  b.add('root', 'park', side([[-0.04, -0.022], [0.07, -0.022], [0.07, -0.036], [-0.04, -0.036]], 0.024, 0.002));
  b.add('root', 'park', side([[0.0, -0.034], [0.004, -0.06], [0.014, -0.068], [0.058, -0.068], [0.066, -0.058], [0.068, -0.034]], 0.012, 0.001, [P([[0.008, -0.036], [0.01, -0.056], [0.018, -0.062], [0.054, -0.062], [0.06, -0.054], [0.062, -0.036]])]));
  b.add('root', 'steel', side([[0.03, -0.034], [0.028, -0.046], [0.031, -0.056], [0.034, -0.056], [0.032, -0.046], [0.038, -0.034]], 0.006, 0.0008));
  vgrip(b, -0.01, -0.034, 'woodDark');
  b.add('root', 'park', side([[0.3, -0.022], [0.36, -0.022], [0.36, -0.034], [0.3, -0.034]], 0.024, 0.002)); vgrip(b, 0.33, -0.034, 'woodDark');
  b.add('root', 'steel', cyl(0.004, 0.02, 0, -0.02, -0.08, 8).rotateY(0)); // hammer housing
  for (const f of [-0.27, 0.48]) b.add('root', 'steel', new THREE.TorusGeometry(0.007, 0.0015, 6, 16).rotateY(Math.PI / 2).translate(-0.03, 0.0, -f)); // sling loops
  mark(root, -0.0362, 0.0, -0.08, 0.05, 'RPG-7', '40 MM');
  // sights: folding rear leaf over the trigger, front post on the muzzle end; PGO-7 optic on the left when fitted
  b.add('root', 'park', box(0.02, 0.03, 0.014, 0, 0.034, -0.0 + 0.05, 0.002), box(0.03, 0.03, 0.018, 0, 0.034, -0.35, 0.002));
  b.add('root', 'park', box(0.024, 0.012, 0.004, 0, 0.072, 0.05, 0.0008)); b.add('root', 'dark', box(0.004, 0.006, 0.005, 0, 0.0765, 0.05, 0));
  b.add('root', 'park', box(0.003, 0.03, 0.003, 0, 0.064, -0.35, 0.0004));
  for (const sd of [-1, 1]) b.add('root', 'park', box(0.003, 0.03, 0.008, sd * 0.009, 0.06, -0.35, 0.0006));
  if (att.optic === 'x3') {
    b.add('root', 'park', side(rectPts(-0.06, -0.016, 0.06, 0.016), 0.01, 0.002).translate(-0.03, 0.02, 0));
    b.add('root', 'black', lathe([[0.014, -0.08], [0.019, -0.078], [0.019, -0.04], [0.016, -0.03], [0.016, 0.04], [0.022, 0.06], [0.022, 0.09], [0.015, 0.092]], 0, 28).translate(-0.055, 0.075, 0));
    b.add('root', 'rubber', lathe([[0.019, -0.08], [0.024, -0.1], [0.024, -0.12], [0.016, -0.12]], 0, 28).translate(-0.055, 0.075, 0));
    b.add('root', 'black', box(0.03, 0.04, 0.05, -0.05, 0.04, 0.0, 0.004), pin(0.008, 0.012, -0.03, 0.075, 0.01, 18));
  }
  // the rocket in front of the muzzle
  const kind = w.def.warhead?.kind || 'heat', o = 0.6, OL = 'olive';
  b.add('mag', 'park', lathe([[0.02, o - 0.02], [0.0215, o], [0.0215, o + 0.1]], 0, 24));
  if (kind === 'heat') {
    b.add('mag', OL, lathe([[0.0215, o + 0.1], [0.032, o + 0.12], [0.0425, o + 0.16], [0.0425, o + 0.215], [0.036, o + 0.24], [0.02, o + 0.32], [0.008, o + 0.355], [0.0045, o + 0.38]], 0, 32));
    b.add('mag', 'black', lathe([[0.0425, o + 0.17], [0.0432, o + 0.172], [0.0432, o + 0.18], [0.0425, o + 0.182]], 0, 32));
    b.add('mag', 'steel', lathe([[0.0045, o + 0.38], [0.0055, o + 0.385], [0.0055, o + 0.4], [0.0001, o + 0.402]], 0, 16));
  } else if (kind === 'frag') {
    b.add('mag', OL, lathe([[0.0215, o + 0.1], [0.0215, o + 0.3], [0.019, o + 0.33], [0.016, o + 0.34]], 0, 28));
    b.add('mag', 'black', lathe([[0.0218, o + 0.15], [0.0218, o + 0.26]], 0, 28));
    for (let i = 0; i < 7; i++) b.add('mag', 'park', lathe([[0.0219, o + 0.155 + i * 0.015], [0.0226, o + 0.158 + i * 0.015], [0.0226, o + 0.164 + i * 0.015], [0.0219, o + 0.167 + i * 0.015]], 0, 28));
    b.add('mag', 'steel', lathe([[0.016, o + 0.34], [0.012, o + 0.36], [0.009, o + 0.4], [0.0001, o + 0.41]], 0, 20));
  } else {
    b.add('mag', OL, lathe([[0.0215, o + 0.1], [0.04, o + 0.12], [0.0525, o + 0.15], [0.0525, o + 0.33], [0.046, o + 0.37], [0.03, o + 0.4], [0.008, o + 0.42]], 0, 32));
    b.add('mag', 'black', lathe([[0.053, o + 0.2], [0.053, o + 0.25]], 0, 32));
    b.add('mag', 'steel', lathe([[0.008, o + 0.42], [0.009, o + 0.43], [0.0001, o + 0.44]], 0, 16));
  }
  for (let i = 0; i < 4; i++) b.add('mag', 'steel', box(0.002, 0.008, 0.06, 0, 0.0255, 0, 0.0004).rotateZ(i * Math.PI / 2 + 0.785).translate(0, 0, -(o + 0.05))); // folded fins
  b.into({ root, mag: head });
  return { root, sightY: 0.078, sightZ: 0.05, muzzleZ: -0.6, muzzleY: 0, eject: new THREE.Vector3(0, 0, 0.3), parts,
    hands: { l: new THREE.Vector3(0, -0.1, -0.32), r: new THREE.Vector3(0, -0.11, 0.0) } };
}

// ---------- Carl Gustaf M4: carbon tube, venturi, shoulder pad and rest, front grip, top sight
export function makeCarlG(w, att) {
  const M = materials(), b = new Build(), root = new THREE.Group(), parts = {};
  const rnd = parts.mag = new THREE.Group(); root.add(rnd);
  const R = 0.05;
  b.add('root', 'poly', lathe([[R, -0.36], [R + 0.004, -0.34], [R + 0.004, 0.56], [R, 0.6], [0.045, 0.6]], 0, 36));
  for (let f = -0.3; f < 0.55; f += 0.035) b.add('root', 'dark', lathe([[R + 0.0042, f], [R + 0.0045, f + 0.004], [R + 0.0042, f + 0.008]], 0, 36));
  b.add('root', 'black', lathe([[0.045, 0.6], [0.056, 0.6], [0.058, 0.62], [0.058, 0.64], [0.05, 0.645]], 0, 36)); // muzzle ring
  // venturi block at the back with its hinge and the funnel
  b.add('root', 'alu', lathe([[R + 0.004, -0.36], [0.06, -0.38], [0.06, -0.42], [0.054, -0.43]], 0, 36));
  b.add('root', 'black', lathe([[0.034, -0.43], [0.054, -0.43], [0.064, -0.5], [0.07, -0.52], [0.064, -0.522], [0.034, -0.44]], 0, 36));
  b.add('root', 'steel', box(0.02, 0.03, 0.04, 0.062, 0.0, 0.4, 0.004), pin(0.008, 0.02, 0.07, 0.0, -(-0.4), 12));
  // shoulder pad and rest underneath, grips
  b.add('root', 'rubber', side(rrect(-0.32, -R - 0.03, -0.04, -R + 0.01, 0.015), 0.07, 0.01, [], 3));
  b.add('root', 'poly', side([[-0.04, -R + 0.006], [0.08, -R + 0.006], [0.08, -R - 0.012], [-0.04, -R - 0.012]], 0.04, 0.004));
  b.add('root', 'poly', side([[0.0, -R - 0.012], [0.004, -R - 0.034], [0.014, -R - 0.042], [0.056, -R - 0.042], [0.064, -R - 0.032], [0.066, -R - 0.012]], 0.012, 0.001, [P([[0.008, -R - 0.014], [0.01, -R - 0.03], [0.018, -R - 0.036], [0.052, -R - 0.036], [0.058, -R - 0.028], [0.06, -R - 0.014]])]));
  b.add('root', 'steel', side([[0.03, -R - 0.012], [0.028, -R - 0.024], [0.031, -R - 0.032], [0.034, -R - 0.032], [0.032, -R - 0.024], [0.038, -R - 0.012]], 0.006, 0.0008));
  vgrip(b, -0.01, -R - 0.012, 'poly');
  b.add('root', 'poly', side([[0.26, -R + 0.006], [0.34, -R + 0.006], [0.34, -R - 0.01], [0.26, -R - 0.01]], 0.03, 0.004)); vgrip(b, 0.3, -R - 0.01, 'poly');
  mark(root, -(R + 0.0045), 0.0, 0.1, 0.07, 'CARL GUSTAF M4', '84 MM');
  // top rail carrying the sight (a 3x sight when fitted), and a folding iron post at the front
  b.add('root', 'black', side([[-0.12, R - 0.002], [0.12, R - 0.002], [0.12, R + 0.01], [-0.12, R + 0.01]], 0.03, 0.003));
  picRail(b, 'root', 'rail', -0.12, 0.12, R + 0.018, 0.0084, 0, 0);
  let sightY = 0.078, sightZ = 0.05;
  if (att.optic === 'x3') {
    b.add('root', 'black', box(0.03, 0.028, 0.09, 0, R + 0.03, -0.02, 0.004));
    b.add('root', 'black', lathe([[0.012, 0.0], [0.018, 0.0], [0.018, 0.06], [0.014, 0.062]], 0.078, 28), lathe([[0.012, -0.06], [0.016, -0.06], [0.016, 0.0], [0.012, 0.0]], 0.078, 28));
    b.add('root', 'rubber', lathe([[0.016, -0.06], [0.02, -0.075], [0.02, -0.085], [0.013, -0.085]], 0.078, 28));
    b.add('root', 'black', pin(0.008, 0.012, 0.024, 0.078, 0.0, 18));
  } else { b.add('root', 'black', box(0.024, 0.016, 0.01, 0, 0.07, 0.05, 0.001), box(0.004, 0.008, 0.004, 0, 0.081, 0.05, 0)); b.add('root', 'black', box(0.003, 0.03, 0.003, 0, R + 0.015, -0.4, 0.0004)); }
  // the round sitting in the venturi during a reload
  b.add('mag', 'odGreen', cyl(0.042, 0.16, 0, 0, 0.44, 28)); b.add('mag', 'brass', cyl(0.043, 0.02, 0, 0, 0.53, 28));
  b.into({ root, mag: rnd });
  return { root, sightY, sightZ, muzzleZ: -0.645, muzzleY: 0, eject: new THREE.Vector3(0, 0, 0.3), parts,
    hands: { l: new THREE.Vector3(0, -0.12, -0.3), r: new THREE.Vector3(0, -0.11, 0.0) } };
}

// ---------- M320: side-opening breech, short barrel, grip and collapsing stock, folding leaf sight
export function makeM320(w, att) {
  materials(); const b = new Build(), root = new THREE.Group(), parts = {};
  const shell = parts.mag = new THREE.Group(); root.add(shell); shell.visible = false;
  // barrel (opens to the left) and the receiver it hinges on
  b.add('root', 'black', lathe([[0.0205, 0.09], [0.028, 0.09], [0.03, 0.095], [0.03, 0.39], [0.028, 0.4], [0.0205, 0.4]], 0, 32));
  b.add('root', 'dark', lathe([[0.0205, 0.4], [0.0205, 0.38]], 0, 32));
  for (let f = 0.16; f < 0.36; f += 0.025) b.add('root', 'black', lathe([[0.03, f], [0.0315, f + 0.004], [0.0315, f + 0.01], [0.03, f + 0.014]], 0, 32));
  b.add('root', 'black', side([[-0.06, 0.024], [0.13, 0.024], [0.13, -0.028], [0.09, -0.04], [-0.04, -0.04], [-0.06, -0.026]], 0.05, 0.004));
  picRail(b, 'root', 'rail', -0.04, 0.12, 0.034, 0.0084, 0, 0);
  b.add('root', 'steel', pin(0.005, 0.054, 0, -0.03, -0.1, 12), box(0.012, 0.016, 0.02, -0.028, -0.01, -0.06, 0.002)); // hinge, latch
  trigGroup(b, -0.004, 0.06, -0.04, 'black'); arGrip(b, 'poly', -0.012);
  mark(root, -0.0252, -0.005, 0.03, 0.044, 'M320', '40 MM');
  // collapsing stock on a tube
  b.add('root', 'black', cyl(0.013, 0.16, 0, 0.0, 0.14, 20));
  b.add('root', 'poly', side([[-0.12, 0.024], [-0.12, -0.01], [-0.16, -0.03], [-0.25, -0.08], [-0.27, -0.084], [-0.276, 0.026]], 0.034, 0.005, [P([[-0.16, -0.014], [-0.23, -0.06], [-0.25, -0.062], [-0.252, -0.012]])], 3));
  b.add('root', 'rubber', side([[-0.276, 0.028], [-0.27, -0.086], [-0.286, -0.087], [-0.29, 0.026]], 0.036, 0.004));
  // leaf sight on the left, folded up, with range bars
  for (const sd of [-1, 1]) b.add('root', 'black', box(0.003, 0.04, 0.006, sd * 0.011, 0.054, -0.1, 0.0008));
  for (let i = 0; i < 4; i++) b.add('root', 'black', box(0.025, 0.0015, 0.003, 0, 0.046 + i * 0.006, -0.1, 0));
  b.add('root', 'black', box(0.025, 0.006, 0.006, 0, 0.072, -0.1, 0.001), box(0.004, 0.004, 0.007, 0, 0.0675, -0.1, 0));
  b.add('root', 'black', box(0.012, 0.012, 0.012, 0, 0.034, -0.37, 0.0015), box(0.003, 0.03, 0.003, 0, 0.055, -0.37, 0.0004));
  b.add('shell', 'brass', cyl(0.025, 0.05, 0, 0, 0.03, 18)); b.add('shell', 'olive', lathe([[0.02, -0.0], [0.02, -0.03], [0.01, -0.05], [0.0001, -0.052]], 0, 18).translate(0, 0, 0.005));
  b.into({ root, shell });
  return { root, sightY: 0.07, sightZ: -0.1, muzzleZ: -0.4, muzzleY: 0, eject: new THREE.Vector3(0, 0, 0), parts,
    hands: { l: new THREE.Vector3(0, -0.03, -0.25), r: new THREE.Vector3(0, -0.07, 0.03) } };
}
