// Detailed first-person AK family: AKM, AK-74M and RPK-74M. Same contract as makeGun() in gunmodel.js.
// Distances along the barrel are f (forward, = -z); the receiver runs from f -0.05 to 0.2, the bore sits at y 0.02.
import * as THREE from 'three';
import { materials, markMat, shapeOf, rectPts, side, cross, box, cyl, pin, lathe, Build, buildOptic, buildMuzzle, buildUnder, arMag, picRail, rrect, crossH, P, ribs } from './gunkit.js';

const BORE = 0.02, RAIL = 0.052;
export const makeAKM = (w, att, O) => makeAK(w, att, O, { wood: true, stock: 'wood', brake: 'slant', mag: 'steel', barrel: 0.415, mark: ['AKM', 'CAL 7.62x39'] });
export const makeAK74M = (w, att, O) => makeAK(w, att, O, { stock: 'fold', brake: '74', mag: 'plum', barrel: 0.415, rail: true, mark: ['AK-74M', 'CAL 5.45x39'] });
export const makeRPK74M = (w, att, O) => makeAK(w, att, O, { stock: 'club', brake: '74', mag: 'plum45', barrel: 0.59, heavy: true, bipod: true, mark: ['RPK-74M', 'CAL 5.45x39'] });

function makeAK(w, att, OPTICS, V) {
  const M = materials(), b = new Build(), root = new THREE.Group(), parts = {};
  const FUR = V.wood ? 'wood' : 'poly', R0 = -0.05, R1 = 0.2, muzF = R1 + V.barrel;
  const bolt = parts.bolt = new THREE.Group(), mag = parts.mag = new THREE.Group();
  mag.position.set(0, -0.03, -0.125); root.add(bolt, mag);

  // stamped receiver: sides with the magazine well cut, a flat bottom, rivets and the trunnion at the front
  b.add('root', 'park', side([[R0, 0.031], [R0, -0.006], [R0 + 0.012, -0.018], [0.09, -0.018], [0.09, -0.022], [0.158, -0.022], [0.16, -0.012], [R1, -0.012], [R1 + 0.004, 0.008], [R1 + 0.004, 0.031]], 0.036, 0.0016));
  b.add('root', 'park', cross([[-0.0185, -0.008], [0.0185, -0.008], [0.0185, 0.031], [-0.0185, 0.031]], R0 + 0.005, R1, 0.0004));
  for (const sd of [-1, 1]) {
    for (const [f, y] of [[R0 + 0.008, 0.024], [R0 + 0.008, 0.004], [0.165, -0.006], [0.178, 0.0], [0.19, -0.006], [0.178, 0.022], [0.04, -0.012], [0.07, -0.012]]) b.add('root', 'steel', pin(0.0024, 0.0012, sd * 0.0186, y, -f, 8));
    b.add('root', 'park', side(rectPts(0.02, 0.0005, 0.082, 0.004), 0.002, 0.0003).translate(sd * 0.0188, 0, 0)); // stamped rib
    b.add('root', 'park', side([[0.104, 0.006], [0.126, 0.006], [0.128, 0.014], [0.102, 0.014]], 0.002, 0.0003).translate(sd * 0.0188, 0, 0)); // magazine guide dimple
  }
  // ribbed dust cover, its rear button, the recoil spring guide
  const dc = [[-0.019, 0.03], [0.019, 0.03], [0.0195, 0.036], [0.015, 0.0445], [0.008, 0.048], [-0.008, 0.048], [-0.015, 0.0445], [-0.0195, 0.036]];
  b.add('root', 'park', cross(dc, R0 + 0.002, R1 - 0.008, 0.0012));
  for (const f of [0.02, 0.06, 0.1, 0.14]) b.add('root', 'park', cross([[-0.0198, 0.036], [0.0198, 0.036], [0.0158, 0.0458], [0.0082, 0.0494], [-0.0082, 0.0494], [-0.0158, 0.0458]], f, f + 0.012, 0.0008));
  b.add('root', 'steel', cyl(0.004, 0.008, 0, 0.038, -(R0 - 0.002), 12));
  // ejection port and the bolt carrier with its charging handle (moves with the bolt)
  b.add('root', 'dark', box(0.002, 0.015, 0.07, 0.0186, 0.02, -0.105, 0));
  b.add('bolt', 'bright', box(0.004, 0.012, 0.068, 0.0175, 0.021, -0.106, 0.0008));
  b.add('bolt', 'steel', box(0.006, 0.008, 0.012, 0.024, 0.023, -0.168, 0.0015), cyl(0.0042, 0.016, 0, 0, 0, 12).rotateY(Math.PI / 2).translate(0.033, 0.024, -0.168));
  // safety lever on the right, with its finger tab
  b.add('root', 'steel', side([[0.0, 0.028], [0.106, 0.023], [0.124, 0.0], [0.12, -0.005], [0.102, 0.016], [0.004, 0.02]], 0.0025, 0.0006).translate(0.0198, 0, 0));
  b.add('root', 'steel', side([[0.108, 0.002], [0.13, -0.004], [0.13, 0.004], [0.11, 0.008]], 0.006, 0.001).translate(0.022, 0, 0));
  // trigger guard, trigger, magazine release paddle
  b.add('root', 'park', side([[0.0, -0.018], [0.004, -0.032], [0.014, -0.04], [0.072, -0.04], [0.082, -0.03], [0.088, -0.018]], 0.012, 0.001, [P([[0.008, -0.019], [0.011, -0.03], [0.018, -0.036], [0.07, -0.036], [0.078, -0.028], [0.082, -0.019]])]));
  b.add('root', 'steel', side([[0.038, -0.018], [0.036, -0.026], [0.039, -0.034], [0.042, -0.034], [0.04, -0.027], [0.045, -0.018]], 0.006, 0.001));
  b.add('root', 'steel', side([[0.084, -0.02], [0.094, -0.026], [0.1, -0.026], [0.092, -0.018]], 0.014, 0.0012));
  const mk = new THREE.Mesh(new THREE.PlaneGeometry(0.042, 0.021), markMat('COPPER CRATER', ...V.mark)); mk.rotation.y = -Math.PI / 2; mk.position.set(-0.0187, 0.012, -0.045); root.add(mk);

  // pistol grip, raked back, with fine side texture
  b.add('root', FUR, side([[-0.018, -0.012], [-0.03, -0.03], [-0.052, -0.1], [-0.048, -0.108], [-0.02, -0.11], [-0.016, -0.102], [-0.004, -0.06], [0.012, -0.03], [0.014, -0.014]], 0.03, 0.006, [], 3));
  for (let i = 0; i < 8; i++) b.add('root', FUR, box(0.031, 0.0014, 0.016, 0, 0, 0, 0.0003).rotateX(-0.32).translate(0, -0.04 - i * 0.0075, 0.012 + i * 0.0025));

  // stocks
  if (V.stock === 'wood') {
    b.add('root', 'wood', side([[R0 + 0.003, 0.032], [R0 + 0.003, -0.012], [-0.12, -0.03], [-0.3, -0.082], [-0.37, -0.098], [-0.372, 0.004], [-0.25, 0.014], [-0.1, 0.03]], 0.034, 0.005, [], 3));
    b.add('root', 'park', side([[-0.37, 0.006], [-0.37, -0.1], [-0.38, -0.101], [-0.381, 0.005]], 0.038, 0.0015));
    b.add('root', 'steel', cyl(0.007, 0.004, 0, -0.05, 0.38, 14));
    b.add('root', 'park', side([[R0 + 0.003, 0.034], [-0.09, 0.032], [-0.09, 0.024], [R0 + 0.003, 0.024]], 0.036, 0.001)); // stock tang
  } else if (V.stock === 'fold') {
    b.add('root', 'park', box(0.03, 0.04, 0.018, 0, 0.012, -R0 + 0.009, 0.002)); // hinge block
    b.add('root', 'poly', side([[R0 - 0.016, 0.031], [R0 - 0.016, -0.006], [-0.13, -0.034], [-0.3, -0.082], [-0.355, -0.094], [-0.356, 0.004], [-0.24, 0.014], [-0.1, 0.03]], 0.03, 0.005, [P([[-0.12, -0.002], [-0.3, -0.06], [-0.33, -0.064], [-0.33, -0.004], [-0.24, 0.004], [-0.13, 0.012]])], 3));
    b.add('root', 'rubber', side([[-0.354, 0.006], [-0.354, -0.096], [-0.368, -0.097], [-0.37, 0.005]], 0.034, 0.003));
    b.add('root', 'steel', pin(0.005, 0.036, 0, 0.012, -(R0 - 0.004), 12));
  } else {
    // RPK club-foot stock
    b.add('root', 'poly', side([[R0 + 0.003, 0.032], [R0 + 0.003, -0.012], [-0.14, -0.036], [-0.22, -0.04], [-0.26, -0.065], [-0.3, -0.07], [-0.33, -0.12], [-0.372, -0.12], [-0.372, 0.004], [-0.25, 0.016], [-0.1, 0.03]], 0.036, 0.006, [], 3));
    b.add('root', 'rubber', side([[-0.37, 0.006], [-0.37, -0.122], [-0.382, -0.122], [-0.384, 0.005]], 0.04, 0.003));
  }

  // rear sight block on the trunnion, sight leaf and slider
  const rs = R1 + 0.005;
  b.add('root', 'park', side([[R1 - 0.002, 0.03], [rs + 0.05, 0.03], [rs + 0.05, 0.04], [rs + 0.012, 0.043], [R1 - 0.002, 0.044]], 0.026, 0.002));
  b.add('root', 'park', side([[R1 + 0.006, 0.043], [R1 + 0.066, 0.046], [R1 + 0.066, 0.05], [R1 + 0.01, 0.05]], 0.016, 0.0008));
  b.add('root', 'steel', box(0.02, 0.006, 0.008, 0, 0.051, -(R1 + 0.03), 0.001));
  b.add('root', 'park', box(0.014, 0.005, 0.004, 0, 0.0545, -(R1 + 0.012), 0.0006));
  b.add('root', 'dark', box(0.002, 0.0025, 0.0045, 0, 0.0565, -(R1 + 0.012), 0));
  // gas tube, upper and lower handguards
  const hg0 = R1 + 0.058, hg1 = R1 + 0.23;
  b.add('root', 'park', cyl(0.0085, hg1 - hg0 + 0.02, 0, BORE + 0.022, -(hg0 + hg1) / 2 + 0.01, 14));
  b.add('root', FUR, cross([[-0.0145, 0.03], [0.0145, 0.03], [0.0158, 0.038], [0.011, 0.0465], [0.0, 0.049], [-0.011, 0.0465], [-0.0158, 0.038]], hg0, hg1 - 0.06, 0.0025));
  for (const f of [hg0 + 0.03, hg0 + 0.06, hg0 + 0.09]) b.add('root', 'dark', cyl(0.003, 0.004, 0, 0.034, -f, 8).rotateX(0).translate(0, 0, 0)); // vent holes
  const lh = [[-0.0175, 0.03], [-0.02, 0.014], [-0.019, -0.002], [-0.012, -0.009], [0.012, -0.009], [0.019, -0.002], [0.02, 0.014], [0.0175, 0.03], [0.0135, 0.03], [0.0155, 0.014], [0.0145, 0.0], [0.0, -0.004], [-0.0145, 0.0], [-0.0155, 0.014], [-0.0135, 0.03]];
  b.add('root', FUR, cross(lh, hg0 - 0.012, hg1, 0.0018));
  if (V.wood) for (const sd of [-1, 1]) b.add('root', 'wood', side([[hg0 + 0.01, 0.003], [hg1 - 0.03, 0.003], [hg1 - 0.04, 0.018], [hg0 + 0.02, 0.018]], 0.004, 0.0015).translate(sd * 0.02, 0, 0)); // palm swells
  else for (let f = hg0; f < hg1 - 0.02; f += 0.014) for (const sd of [-1, 1]) b.add('root', 'poly', box(0.002, 0.022, 0.006, sd * 0.0202, 0.011, -f - 0.007, 0.0004));
  b.add('root', 'park', lathe([[0.0185, hg0 - 0.016], [0.0185, hg0 - 0.01], [0.016, hg0 - 0.008]], BORE + 0.003, 20), box(0.04, 0.006, 0.008, 0, BORE - 0.001, -(hg1 + 0.004), 0.001));
  // rail under the handguard for grips, when one is fitted (AK-74M has a railed lower handguard)
  const uy = BORE - 0.035;
  if (att.under !== 'none' && att.under !== 'bipod' || V.rail) picRail(b, 'root', 'rail', hg0 + 0.04, hg1 - 0.012, -uy, 0.0082, Math.PI, 0);

  // barrel, gas block, cleaning rod, front sight block
  const br = V.heavy ? 0.0105 : 0.0085, gb = hg1 + 0.004;
  b.add('root', 'steel', lathe([[0.0115, R1], [0.0115, R1 + 0.06], [br, R1 + 0.065], [br, muzF]], BORE, 20));
  b.add('root', 'park', side([[gb, BORE - 0.008], [gb + 0.03, BORE - 0.008], [gb + 0.03, BORE + 0.012], [gb + 0.022, BORE + 0.031], [gb - 0.004, BORE + 0.031], [gb - 0.004, BORE + 0.012]], 0.022, 0.0025));
  b.add('root', 'steel', cyl(0.0028, muzF - gb - 0.06, 0, BORE - 0.0145, -(gb + (muzF - gb - 0.06) / 2), 8));
  const fs = V.heavy ? muzF - 0.03 : muzF - 0.06;
  b.add('root', 'park', side([[fs - 0.02, BORE - 0.016], [fs + 0.016, BORE - 0.016], [fs + 0.016, BORE + 0.014], [fs + 0.004, BORE + 0.022], [fs - 0.012, BORE + 0.022], [fs - 0.02, BORE + 0.01]], 0.022, 0.0025));
  for (const sd of [-1, 1]) b.add('root', 'park', box(0.0025, 0.022, 0.012, sd * 0.0075, BORE + 0.031, -(fs - 0.002), 0.0006)); // ears
  b.add('root', 'park', cyl(0.0018, 0.022, 0, 0, 0, 8).rotateX(Math.PI / 2).translate(0, BORE + 0.031, -(fs - 0.002)));          // post
  b.add('root', 'steel', box(0.012, 0.004, 0.012, 0, BORE + 0.022, -(fs - 0.002), 0.0008));

  // muzzle device: AKM slant brake, AK-74 two-chamber brake, or a kit device on a thread adapter
  let mF;
  if (att.muzzle === 'comp' && V.brake === 'slant') {
    const sh = shapeOf([[muzF - 0.004, -0.0105], [muzF + 0.03, -0.0105], [muzF + 0.03, 0.002], [muzF + 0.022, 0.0105], [muzF - 0.004, 0.0105]]);
    b.add('root', 'park', side(sh, 0.019, 0.002).translate(0, BORE, 0)); mF = muzF + 0.03;
  } else if (att.muzzle === 'comp') {
    const s0 = muzF - 0.004;
    b.add('root', 'park', lathe([[0.0105, s0], [0.0118, s0 + 0.002], [0.0118, s0 + 0.08], [0.0108, s0 + 0.082], [0.0055, s0 + 0.082]], BORE, 24));
    b.add('root', 'dark', box(0.026, 0.012, 0.008, 0, BORE, -(s0 + 0.028), 0), box(0.008, 0.014, 0.012, 0, BORE + 0.006, -(s0 + 0.062), 0));
    for (const sd of [-1, 1]) b.add('root', 'dark', cyl(0.002, 0.003, 0, 0, 0, 8).rotateY(Math.PI / 2).translate(sd * 0.0112, BORE + 0.004, -(s0 + 0.045)));
    mF = s0 + 0.082;
  } else mF = buildMuzzle(b, att.muzzle, muzF - 0.006, BORE, V.heavy || V.wood ? 1.06 : 1);

  // magazine
  if (V.mag === 'steel') { arMag(b, att, 'mag', 'park', 2.4, 0.17, 0.034, 0.024); }
  else arMag(b, att, 'mag', 'woodDark', 2.0, V.mag === 'plum45' ? 0.205 : 0.16, 0.031, 0.023);

  // grips and bipods
  let hand = null;
  if (V.bipod) {
    // RPK bipod folded under the barrel, near the muzzle
    const bf = muzF - 0.08; b.add('root', 'park', lathe([[0.012, bf - 0.008], [0.013, bf - 0.006], [0.013, bf + 0.006], [0.012, bf + 0.008]], BORE, 18));
    for (const sd of [-1, 1]) { b.add('root', 'steel', cyl(0.0035, 0.2, sd * 0.009, BORE - 0.019, -(bf - 0.1), 10)); b.add('root', 'steel', box(0.012, 0.004, 0.014, sd * 0.011, BORE - 0.022, -(bf - 0.2), 0.001)); }
  } else hand = buildUnder(b, att.under, hg0 + (att.under === 'agrip' ? 0.075 : 0.09), uy);

  // side-mounted optic rail: a dovetail plate on the left and an arm reaching over the dust cover
  let sightY = 0.0565, sightZ = -(R1 + 0.012); const oz = -0.115;
  if (att.optic !== 'iron') {
    b.add('root', 'park', side(rectPts(0.07, 0.008, 0.19, 0.03), 0.003, 0.0006).translate(-0.0202, 0, 0));
    b.add('root', 'black', side([[0.06, 0.006], [0.18, 0.006], [0.18, 0.045], [0.06, 0.045]], 0.012, 0.0018).translate(-0.028, 0, 0));
    b.add('root', 'black', cross([[-0.034, 0.038], [0.012, 0.038], [0.012, 0.0435], [-0.034, 0.0435]], 0.03, 0.2, 0.0012));
    b.add('root', 'steel', side([[0.09, 0.006], [0.15, 0.006], [0.15, 0.016], [0.09, 0.016]], 0.006, 0.001).translate(-0.036, 0, 0)); // clamp lever
    picRail(b, 'root', 'rail', 0.03, 0.2, RAIL, 0.0084, 0, 0);
    sightY = buildOptic(b, root, att.optic, RAIL, oz, parts, OPTICS); sightZ = oz;
  }
  b.into({ root, bolt, mag });
  return { root, sightY, sightZ, muzzleZ: -mF, muzzleY: BORE, eject: new THREE.Vector3(0.022, 0.024, -0.105), parts,
    hands: { l: hand ? new THREE.Vector3(0, hand.ly, hand.lz) : new THREE.Vector3(0, -0.006, -(hg0 + 0.08)), r: new THREE.Vector3(0, -0.07, 0.012) } };
}
