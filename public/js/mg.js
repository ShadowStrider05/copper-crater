// Detailed first-person machine guns: M249 SAW, M240B and PKM. Same contract as makeGun() in gunmodel.js.
import * as THREE from 'three';
import { materials, markMat, shapeOf, rectPts, side, cross, box, cyl, pin, lathe, Build, buildOptic, buildMuzzle, buildUnder, picRail, rrect, crossH, P, arGrip, trigGroup, ribs } from './gunkit.js';

const BORE = 0.02, RAIL = 0.052;
const mark = (root, x, y, f, w, a, c) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, w / 2), markMat('COPPER CRATER', a, c)); m.rotation.y = -Math.PI / 2; m.position.set(x, y, -f); root.add(m); };
// a short run of linked rounds hanging from the feed on the left, ending in the box (part 'mag')
function belt(b, x0, y0, f0, n, part, big) {
  for (let i = 0; i < n; i++) {
    const y = y0 - i * 0.011, x = x0 - Math.sin(i * 0.25) * 0.01;
    b.add(part, 'brass', cyl(big ? 0.0062 : 0.0048, big ? 0.05 : 0.04, 0, 0, 0, 10).translate(x, y, -f0));
    b.add(part, 'copper', cyl(big ? 0.0038 : 0.003, 0.014, 0, 0, 0, 10, 0.0008).translate(x, y, -(f0 + (big ? 0.032 : 0.026))));
    b.add(part, 'black', box(0.012, 0.004, 0.012, x, y - 0.0055, -(f0 + 0.004), 0.0006));
  }
}
function legs(b, f, y, len, mat = 'steel') { // folded bipod legs along the barrel
  for (const sd of [-1, 1]) { b.add('root', mat, cyl(0.0045, len, sd * 0.011, y, -(f - len / 2), 10)); b.add('root', 'rubber', cyl(0.006, 0.012, sd * 0.011, y, -(f - len), 10)); }
  b.add('root', 'black', box(0.032, 0.014, 0.022, 0, y + 0.004, -f, 0.002));
}

export const makeM249 = (w, att, O) => makeMG(w, att, O, { kind: '249', r0: -0.05, r1: 0.25, barrel: 0.42, col: 'black', stock: '249', box: 'pouch', mark: ['M249 SAW', 'CAL 5.56 MM'] });
export const makeM240 = (w, att, O) => makeMG(w, att, O, { kind: '240', r0: -0.08, r1: 0.32, barrel: 0.5, col: 'black', stock: '240', box: 'box', big: true, mark: ['M240B', 'CAL 7.62 MM'] });
export const makePKM = (w, att, O) => makeMG(w, att, O, { kind: 'pkm', r0: -0.06, r1: 0.28, barrel: 0.56, col: 'park', stock: 'pkm', box: 'can', big: true, mark: ['PKM', 'CAL 7.62x54R'] });

function makeMG(w, att, OPTICS, V) {
  materials(); const b = new Build(), root = new THREE.Group(), parts = {};
  const K = V.col, { r0, r1 } = V, bF = r1 + V.barrel;
  const bolt = parts.bolt = new THREE.Group(), mag = parts.mag = new THREE.Group(); mag.position.set(0, -0.03, -0.12); root.add(bolt, mag);
  // receiver: stamped box, rivet rows, ejection port underneath, charging handle on the right
  const rw = V.big ? 0.026 : 0.023;
  b.add('root', K, cross([[-rw, -0.024], [rw, -0.024], [rw + 0.0015, -0.018], [rw + 0.0015, 0.03], [rw - 0.002, 0.034], [-rw + 0.002, 0.034], [-rw - 0.0015, 0.03], [-rw - 0.0015, -0.018]], r0, r1, 0.0016));
  for (const sd of [-1, 1]) { b.add('root', K, side(rectPts(r0 + 0.01, 0.004, r1 - 0.01, 0.009), 0.0016, 0.0004).translate(sd * (rw + 0.0016), 0, 0)); for (let f = r0 + 0.02; f < r1; f += 0.04) b.add('root', 'steel', pin(0.0022, 0.0012, sd * (rw + 0.0016), -0.012, -f, 8)); }
  b.add('root', 'dark', box(0.024, 0.002, 0.06, 0, -0.025, -(r1 - 0.12), 0));
  b.add('root', 'dark', box(0.002, 0.006, (r1 - r0) * 0.5, rw + 0.0018, 0.018, -(r0 + (r1 - r0) * 0.55), 0));
  b.add('bolt', 'steel', box(0.008, 0.01, 0.016, rw + 0.006, 0.018, -(r1 - 0.06), 0.0015), cyl(0.005, 0.03, 0, 0, 0, 12).rotateY(Math.PI / 2).translate(rw + 0.024, 0.018, -(r1 - 0.06)));
  mark(root, -(rw + 0.0018), 0.018, r0 + 0.08, 0.05, ...V.mark);
  // feed tray cover with its latch, feed port on the left, rail on top (PKM: cover hinged at the front, rear sight on it)
  const c0 = V.kind === 'pkm' ? r0 + 0.04 : r0 + 0.03, c1 = V.kind === 'pkm' ? r1 - 0.02 : r1 - 0.06;
  b.add('root', K, cross([[-rw + 0.001, 0.033], [rw - 0.001, 0.033], [rw - 0.001, 0.038], [rw - 0.008, 0.044], [-rw + 0.008, 0.044], [-rw + 0.001, 0.038]], c0, c1, 0.0012));
  b.add('root', 'steel', box(0.014, 0.008, 0.012, 0, 0.044, -(c0 + 0.008), 0.0015), pin(0.004, rw * 2 + 0.004, 0, 0.037, -(c1 - 0.004), 10));
  b.add('root', 'dark', box(0.004, 0.02, 0.05, -rw - 0.001, 0.012, -(r1 - 0.1), 0));
  const railed = V.kind !== 'pkm';
  if (railed) picRail(b, 'root', 'rail', c0 + 0.02, c1, RAIL, 0.0084, 0, 0);
  // grip, trigger guard, buttstock
  trigGroup(b, 0.0, 0.065, -0.024, K); arGrip(b, 'poly', -0.002);
  if (V.stock === '249') {
    b.add('root', 'poly', side([[r0 + 0.002, 0.03], [r0 + 0.002, -0.022], [-0.1, -0.03], [-0.22, -0.07], [-0.3, -0.085], [-0.31, -0.085], [-0.32, 0.024], [-0.2, 0.03]], 0.04, 0.006, [P([[-0.12, 0.012], [-0.12, -0.022], [-0.24, -0.054], [-0.27, -0.054], [-0.27, 0.014]])], 3));
    b.add('root', 'steel', side([[-0.32, 0.024], [-0.31, -0.085], [-0.33, -0.088], [-0.334, 0.026], [-0.322, 0.04], [-0.3, 0.044], [-0.3, 0.034]], 0.042, 0.002)); // shoulder rest
  } else if (V.stock === '240') {
    b.add('root', 'poly', side([[r0 + 0.002, 0.032], [r0 + 0.002, -0.024], [-0.14, -0.04], [-0.32, -0.088], [-0.35, -0.09], [-0.36, 0.028], [-0.2, 0.032]], 0.044, 0.006, [], 3));
    b.add('root', 'rubber', side([[-0.358, 0.03], [-0.35, -0.092], [-0.37, -0.094], [-0.376, 0.028]], 0.046, 0.004));
    b.add('root', K, box(0.03, 0.03, 0.05, 0, 0.004, -r0 + 0.02, 0.003)); // buffer housing
  } else {
    b.add('root', 'wood', side([[r0 + 0.003, 0.032], [r0 + 0.003, -0.02], [-0.06, -0.05], [-0.07, -0.105], [-0.1, -0.105], [-0.11, -0.06], [-0.22, -0.075], [-0.33, -0.1], [-0.35, -0.1], [-0.35, 0.03], [-0.25, 0.034]], 0.034, 0.005,
      [P([[-0.11, 0.02], [-0.09, -0.04], [-0.13, -0.052], [-0.22, -0.064], [-0.24, 0.02]])], 3));
    b.add('root', 'park', side([[-0.35, 0.032], [-0.35, -0.102], [-0.36, -0.102], [-0.36, 0.032]], 0.036, 0.0015));
  }
  // barrel: heat shield near the receiver, carry handle, gas cylinder and folded bipod, front sight, flash hider
  const fluted = V.kind === 'pkm';
  b.add('root', 'blued', lathe([[0.0135, r1], [0.0135, r1 + 0.04], [0.0112, r1 + 0.05], [0.0105, bF]], BORE, 22));
  if (fluted) for (let i = 0; i < 8; i++) b.add('root', 'dark', box(0.002, 0.0008, V.barrel * 0.55, 0, 0.0108, 0, 0).rotateZ(i * Math.PI / 4).translate(0, BORE, -(r1 + 0.1 + V.barrel * 0.28)));
  if (V.kind !== 'pkm') b.add('root', 'black', cross([[-0.018, BORE + 0.006], [0.018, BORE + 0.006], [0.02, BORE + 0.016], [0.014, BORE + 0.026], [-0.014, BORE + 0.026], [-0.02, BORE + 0.016]], r1 + 0.01, r1 + 0.13, 0.002));
  // lower handguard (M249) or the gas tube under the barrel
  const gy = BORE - 0.022;
  if (V.kind === '249') { b.add('root', 'poly', cross(rrect(-0.022, gy - 0.016, 0.022, BORE - 0.006, 0.008), r1 - 0.004, r1 + 0.14, 0.003)); for (let f = r1 + 0.01; f < r1 + 0.13; f += 0.014) for (const sd of [-1, 1]) b.add('root', 'poly', box(0.002, 0.016, 0.006, sd * 0.0222, gy - 0.002, -f, 0.0006)); }
  b.add('root', K, cyl(0.009, V.barrel * 0.55, 0, gy, -(r1 + V.barrel * 0.3), 14));
  const gb = r1 + V.barrel * 0.58;
  b.add('root', K, side([[gb - 0.018, gy - 0.012], [gb + 0.018, gy - 0.012], [gb + 0.018, BORE + 0.012], [gb - 0.018, BORE + 0.012]], 0.026, 0.003));
  // carrying handle on the barrel
  b.add('root', 'poly', side([[r1 + 0.05, BORE + 0.01], [r1 + 0.06, BORE + 0.058], [r1 + 0.16, BORE + 0.058], [r1 + 0.17, BORE + 0.01], [r1 + 0.155, BORE + 0.01], [r1 + 0.148, BORE + 0.046], [r1 + 0.072, BORE + 0.046], [r1 + 0.065, BORE + 0.01]], 0.014, 0.003).translate(-0.014, 0, 0));
  // front sight
  b.add('root', K, side([[bF - 0.05, BORE - 0.012], [bF - 0.03, BORE - 0.012], [bF - 0.03, BORE + 0.014], [bF - 0.036, BORE + 0.034], [bF - 0.044, BORE + 0.034], [bF - 0.05, BORE + 0.014]], 0.016, 0.0015));
  // folded bipod on the gas block
  if (att.under === 'bipod') legs(b, gb, gy - 0.014, V.barrel * 0.42); else if (att.under === 'vgrip') picRail(b, 'root', 'rail', r1 + 0.02, r1 + 0.13, -(gy - 0.016), 0.0082, Math.PI, 0);
  const hand = att.under === 'vgrip' ? buildUnder(b, 'vgrip', r1 + 0.075, gy - 0.016) : null;
  // muzzle: conical flash hider for the 240 and PKM, the kit devices otherwise
  let mF;
  if (att.muzzle === 'flash' && V.big) { b.add('root', K, lathe([[0.0098, bF - 0.004], [0.011, bF], [0.017, bF + 0.07], [0.0145, bF + 0.072]], BORE, 20)); for (let i = 0; i < 4; i++) b.add('root', 'dark', box(0.003, 0.004, 0.04, 0, 0.013, 0, 0).rotateZ(i * Math.PI / 2 + 0.4).translate(0, BORE, -(bF + 0.045))); mF = bF + 0.072; }
  else mF = buildMuzzle(b, att.muzzle, bF - 0.004, BORE, V.big ? 1.15 : 1);
  // ammunition: soft pouch (M249), steel box (M240B) or belt can (PKM), linked rounds running up into the feed on the left
  const big = !!V.big, bw = V.box === 'pouch' ? 0.07 : 0.08;
  if (V.box === 'pouch') {
    b.add('mag', 'odGreen', side(rrect(-0.06, -0.12, 0.06, 0.0, 0.014), bw, 0.012, [], 3).translate(-0.02, 0, 0));
    b.add('mag', 'odGreen', box(bw + 0.004, 0.014, 0.1, -0.02, -0.006, 0, 0.005)); b.add('mag', 'black', box(0.03, 0.006, 0.016, -0.02 - bw / 2 - 0.001, -0.03, 0, 0.002));
  } else if (V.box === 'box') {
    b.add('mag', 'odGreen', box(bw, 0.11, 0.14, -0.03, -0.06, 0, 0.004)); b.add('mag', 'black', box(0.014, 0.012, 0.06, -0.03, 0.0, 0, 0.003), box(bw + 0.002, 0.004, 0.142, -0.03, -0.012, 0, 0.001));
  } else {
    b.add('mag', 'park', box(bw, 0.1, 0.12, -0.026, -0.055, 0, 0.003)); for (const sd of [-1, 1]) b.add('mag', 'park', box(0.002, 0.08, 0.004, -0.026 + sd * (bw / 2 + 0.001), -0.055, -0.03, 0.0004), box(0.002, 0.08, 0.004, -0.026 + sd * (bw / 2 + 0.001), -0.055, 0.03, 0.0004));
  }
  belt(b, -rw - 0.012, 0.028, r1 - 0.1, 4, 'mag', big);
  // sights and optics
  const irons = att.optic === 'iron', H = OPTICS.iron.sightY; let sightY = RAIL + H, sightZ = -(c0 + 0.03); const oz = -(c0 + c1) / 2;
  b.add('root', 'black', side([[bF - 0.044, BORE + 0.03], [bF - 0.038, BORE + 0.03], [bF - 0.04, sightY - 0.006], [bF - 0.042, sightY - 0.006]], 0.003, 0.0004));
  if (irons) {
    if (railed) { b.add('root', 'black', box(0.024, 0.008, 0.02, 0, RAIL + 0.004, -(c0 + 0.03), 0.001), box(0.016, H - 0.004, 0.004, 0, RAIL + H / 2, -(c0 + 0.03), 0.0006)); b.add('root', 'steel', new THREE.TorusGeometry(0.005, 0.0018, 8, 24).translate(0, sightY, -(c0 + 0.03))); }
    else { sightY = 0.062; sightZ = -(c1 - 0.03); b.add('root', K, side([[c1 - 0.08, 0.044], [c1 - 0.02, 0.046], [c1 - 0.02, 0.052], [c1 - 0.075, 0.05]], 0.016, 0.0008), box(0.014, 0.008, 0.004, 0, 0.058, -(c1 - 0.03), 0.0006)); }
  } else {
    if (!railed) { // side mount over the PKM's cover
      b.add('root', 'park', side(rectPts(c0, 0.004, c0 + 0.12, 0.03), 0.003, 0.0006).translate(-rw - 0.002, 0, 0));
      b.add('root', 'black', side([[c0, 0.004], [c0 + 0.12, 0.004], [c0 + 0.12, 0.046], [c0, 0.046]], 0.012, 0.0018).translate(-rw - 0.01, 0, 0));
      b.add('root', 'black', cross([[-rw - 0.016, 0.04], [0.012, 0.04], [0.012, 0.0435], [-rw - 0.016, 0.0435]], c0 - 0.03, c0 + 0.15, 0.0012));
      picRail(b, 'root', 'rail', c0 - 0.03, c0 + 0.15, RAIL, 0.0084, 0, 0);
    }
    sightY = buildOptic(b, root, att.optic, RAIL, railed ? oz : -(c0 + 0.06), parts, OPTICS); sightZ = railed ? oz : -(c0 + 0.06);
  }
  b.into({ root, bolt, mag });
  return { root, sightY, sightZ, muzzleZ: -mF, muzzleY: BORE, eject: new THREE.Vector3(0.0, -0.03, -(r1 - 0.12)), parts,
    hands: { l: hand ? new THREE.Vector3(0, hand.ly, hand.lz) : new THREE.Vector3(0, gy - 0.02, -(r1 + 0.06)), r: new THREE.Vector3(0, -0.07, 0.01) } };
}
