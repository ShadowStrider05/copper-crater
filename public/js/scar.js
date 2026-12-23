// Detailed first-person SCAR-H. Same contract as makeGun() in gunmodel.js: barrel down -z, bore at y 0.02, rail top y 0.052.
import * as THREE from 'three';
import { materials, markMat, shapeOf, rectPts, side, cross, box, cyl, pin, lathe, Build, buildOptic, buildMuzzle, buildUnder, arMag, picRail, rrect, crossH, P, foldIrons, arGrip, trigGroup } from './gunkit.js';

const BORE = 0.02, RAIL = 0.052;
export function makeSCARH(w, att, OPTICS) {
  const M = materials(), b = new Build(), root = new THREE.Group(), parts = {};
  const F = w.def.model.col === 'olive' ? 'fde' : 'poly', U = 'black';
  const r0 = -0.045, uF = 0.39, bF = 0.5; // upper from r0 to uF, muzzle threads at bF
  const bolt = parts.bolt = new THREE.Group(), mag = parts.mag = new THREE.Group();
  mag.position.set(0, -0.03, -0.122); root.add(bolt, mag);

  // aluminium upper: one piece from the stock hinge to the front of the rails, full-length top rail
  b.add('root', U, cross([[-0.0235, 0.0], [0.0235, 0.0], [0.025, 0.004], [0.025, 0.036], [0.021, 0.0425], [-0.021, 0.0425], [-0.025, 0.036], [-0.025, 0.004]], r0, 0.2, 0.0018));
  b.add('root', U, cross([[-0.021, -0.006], [0.021, -0.006], [0.0235, 0.0], [0.0235, 0.036], [0.019, 0.0425], [-0.019, 0.0425], [-0.0235, 0.036], [-0.0235, 0.0]], 0.2, uF, 0.0018));
  picRail(b, 'root', 'rail', r0 + 0.002, uF, RAIL, 0.0084, 0, 0);
  for (const r of [-Math.PI / 2, Math.PI / 2]) picRail(b, 'root', 'rail', 0.25, uF - 0.006, 0.0285, 0.0082, r, BORE);
  picRail(b, 'root', 'rail', 0.22, uF - 0.006, 0.0335, 0.0082, Math.PI, BORE);
  for (const sd of [-1, 1]) for (let f = 0.212; f < 0.245; f += 0.011) b.add('root', 'dark', box(0.0012, 0.012, 0.006, sd * 0.0236, 0.022, -f, 0)); // vents
  b.add('root', U, lathe([[0.016, uF - 0.002], [0.0175, uF], [0.0175, uF + 0.012], [0.012, uF + 0.016]], BORE, 22)); // barrel nut
  // ejection port, reciprocating charging handle on the left (moves with the bolt)
  b.add('root', 'dark', box(0.002, 0.016, 0.066, 0.025, 0.022, -0.095, 0));
  b.add('bolt', 'bright', box(0.003, 0.012, 0.058, 0.0245, 0.022, -0.095, 0.0006));
  b.add('root', 'dark', box(0.002, 0.006, 0.17, -0.0252, 0.03, -0.12, 0));
  b.add('bolt', 'black', box(0.008, 0.008, 0.012, -0.029, 0.03, -0.19, 0.0015), cyl(0.0055, 0.016, 0, 0, 0, 12).rotateY(Math.PI / 2).rotateX(0.2).translate(-0.04, 0.03, -0.19));
  const mk = new THREE.Mesh(new THREE.PlaneGeometry(0.046, 0.023), markMat('COPPER CRATER', 'SCAR-H', 'CAL 7.62 MM')); mk.rotation.y = -Math.PI / 2; mk.position.set(-0.0252, 0.014, -0.05); root.add(mk);

  // polymer lower: receiver, flared magazine well, ambidextrous controls
  b.add('root', F, side([[-0.04, 0.0005], [-0.04, -0.008], [-0.03, -0.022], [0.084, -0.025], [0.088, -0.01], [0.17, -0.008], [0.18, 0.0005]], 0.044, 0.003));
  b.add('root', F, side([[0.084, 0], [0.087, -0.054], [0.085, -0.06], [0.166, -0.064], [0.164, -0.054], [0.164, 0]], 0.043, 0.0035));
  b.add('root', F, side([[0.082, -0.054], [0.082, -0.062], [0.168, -0.066], [0.168, -0.057]], 0.047, 0.002));
  trigGroup(b, 0.022, 0.084, -0.022, F);
  for (const sd of [-1, 1]) { b.add('root', 'steel', side([[0.002, -0.0125], [0.024, -0.0105], [0.025, -0.0075], [0.002, -0.0065]], 0.004, 0.0008).translate(sd * 0.0232, 0, 0)); b.add('root', 'steel', pin(0.0052, 0.004, sd * 0.0225, -0.013, -0.09)); }
  b.add('root', 'steel', side([[0.071, 0.0], [0.083, 0.0], [0.084, -0.012], [0.072, -0.016]], 0.05, 0.001)); // bolt release
  for (const [f, y] of [[-0.03, -0.006], [0.172, -0.004], [0.036, -0.011], [0.058, -0.011]]) b.add('root', 'steel', pin(0.0028, 0.046, 0, y, -f));
  arGrip(b, F);

  // side-folding stock with an adjustable cheek riser and butt
  b.add('root', U, box(0.03, 0.04, 0.014, 0, 0.018, -r0 + 0.007, 0.002));
  b.add('root', 'steel', pin(0.004, 0.034, 0, 0.034, -r0 + 0.004, 10));
  b.add('root', F, side([[-0.058, 0.04], [-0.058, -0.002], [-0.075, -0.02], [-0.16, -0.026], [-0.2, -0.05], [-0.26, -0.088], [-0.29, -0.092], [-0.29, 0.03], [-0.2, 0.036]], 0.04, 0.005, [P([[-0.1, 0.0], [-0.16, -0.008], [-0.2, -0.032], [-0.24, -0.058], [-0.25, 0.0]])], 3));
  b.add('root', F, side([[-0.15, 0.036], [-0.27, 0.036], [-0.27, 0.05], [-0.16, 0.05]], 0.032, 0.005, [], 2));
  b.add('root', 'steel', pin(0.004, 0.044, 0, 0.042, 0.2, 10));
  b.add('root', 'rubber', side([[-0.288, 0.032], [-0.288, -0.094], [-0.302, -0.095], [-0.306, -0.03], [-0.306, 0.028], [-0.302, 0.032]], 0.042, 0.004, [], 2));

  // barrel, gas block, muzzle device
  b.add('root', 'steel', lathe([[0.0115, uF], [0.0115, uF + 0.016], [0.0098, uF + 0.02], [0.0098, bF]], BORE, 22));
  b.add('root', U, box(0.024, 0.03, 0.026, 0, BORE + 0.004, -(uF - 0.006), 0.002));
  const mF = buildMuzzle(b, att.muzzle, bF - 0.01, BORE, 1.15);

  // 20-round 7.62 magazine
  arMag(b, att, 'mag', 'poly', 0.45, 0.125, 0.034, 0.025);

  // grips, irons, optic
  const hand = buildUnder(b, att.under, att.under === 'bipod' ? uF - 0.04 : 0.3, BORE - 0.0335);
  const irons = att.optic === 'iron', H = OPTICS.iron.sightY, fF = uF - 0.015, fR = r0 + 0.018;
  foldIrons(b, H, irons, fF, fR, RAIL);
  const oz = -0.07, sightY = buildOptic(b, root, att.optic, RAIL, oz, parts, OPTICS);
  b.into({ root, bolt, mag });
  return { root, sightY: irons ? RAIL + H : sightY, sightZ: irons ? -fR : oz, muzzleZ: -mF, muzzleY: BORE, eject: new THREE.Vector3(0.026, 0.024, -0.095), parts,
    hands: { l: hand ? new THREE.Vector3(0, hand.ly, hand.lz) : new THREE.Vector3(0, -0.02, -0.3), r: new THREE.Vector3(0, -0.07, 0.005) } };
}
