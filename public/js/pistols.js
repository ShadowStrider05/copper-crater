// Detailed first-person pistols: M9, Glock 18C, Desert Eagle and the Model 686 revolver. Same contract as makePistol()
// and makeRevolver() in gunmodel.js: bore along -z, the slide (or cylinder) in its own group for the animations.
import * as THREE from 'three';
import { materials, markMat, shapeOf, rectPts, side, cross, box, cyl, pin, lathe, Build, rrect, P, ribs, crossH } from './gunkit.js';

const mark = (g, x, y, f, w, a, c) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, w / 2), markMat('COPPER CRATER', a, c)); m.rotation.y = -Math.PI / 2; m.position.set(x, y, -f); g.add(m); };
// slide serrations: thin grooves across the slide's sides
function serr(b, part, f0, n, y0, y1, hw, step = 0.0045) { for (let i = 0; i < n; i++) for (const sd of [-1, 1]) b.add(part, 'dark', box(0.0008, y1 - y0, 0.0016, sd * hw, (y0 + y1) / 2, -(f0 + i * step), 0)); }
// red dot on the slide (RMR style): a low base, a hooded frame open front and back with a clear lens, the dot inside;
// returns the sight line
function slideDot(b, root, slide, M, f, top, part = 'slide') {
  const c = top + 0.0155;
  b.add(part, 'black', side([[f - 0.02, top], [f + 0.02, top], [f + 0.02, top + 0.005], [f + 0.016, top + 0.006], [f - 0.014, top + 0.006], [f - 0.02, top + 0.004]], 0.026, 0.0015));
  b.add(part, 'black', side([[f - 0.016, top + 0.005], [f - 0.006, top + 0.005], [f - 0.006, top + 0.0075], [f - 0.016, top + 0.0075]], 0.022, 0.001)); // battery / adjuster block at the back, below the sight line
  const hood = shapeOf(rrect(-0.013, top + 0.004, 0.013, top + 0.027, 0.004));
  hood.holes.push(P(rrect(-0.0098, top + 0.0075, 0.0098, top + 0.0235, 0.0025).reverse()));
  b.add(part, 'black', crossH(hood, f + 0.002, f + 0.016, 0.0012));
  b.add(part, 'steel', pin(0.0022, 0.002, 0.0135, top + 0.016, -(f + 0.009), 10)); // windage screw
  const ln = new THREE.Mesh(new THREE.PlaneGeometry(0.019, 0.015), M.glass); ln.position.set(0, c, -(f + 0.012)); ln.renderOrder = 3; slide.add(ln);
  const d = new THREE.Mesh(new THREE.SphereGeometry(0.00055, 8, 6), M.red); d.position.set(0, c, -(f + 0.011)); slide.add(d);
  return c;
}
// pistol suppressor threaded onto the barrel; returns its front
function pSupp(b, f, y) { b.add('root', 'black', lathe([[0.006, f - 0.002], [0.0155, f + 0.002], [0.0165, f + 0.006], [0.0165, f + 0.13], [0.0155, f + 0.134], [0.0052, f + 0.134]], y, 28)); for (let i = 0; i < 10; i++) b.add('root', 'black', box(0.002, 0.0014, 0.016, 0, 0.0162, 0, 0.0003).rotateZ(i * Math.PI / 5).translate(0, y, -(f + 0.012))); return f + 0.134; }
// a pistol magazine in its own group; the group sits at y -0.05 and the magazine's top meets the frame
function pMag(b, att, base, w = 0.022, d = 0.032, rake = 0.22, len = 0.082) {
  const L = att.mag === 'ext' ? len + 0.04 : len;
  const g = side([[-d / 2, 0.03], [d / 2, 0.03], [d / 2, 0.03 - L], [-d / 2, 0.03 - L]], w, 0.0015).rotateX(-rake).translate(0, 0, 0);
  b.add('mag', 'black', g);
  b.add('mag', base, box(w + 0.004, 0.008, d + 0.008, 0, 0, 0, 0.0025).translate(0, 0.03 - L - 0.003, 0).applyMatrix4(new THREE.Matrix4().makeRotationX(-rake)));
  b.add('mag', 'brass', cyl(0.0048, 0.018, 0, 0.032, 0.002, 12)); b.add('mag', 'copper', cyl(0.0048, 0.008, 0, 0.032, -0.011, 12, 0.003));
}
// a grip frame raked back, its top at y 0.006; tex adds stippling rows
function gripFrame(b, mat, f0, f1, rake, len, w, tex = true) {
  const s = Math.tan(rake);
  b.add('root', mat, side([[f0, 0.008], [f1, 0.008], [f1 + 0.004 - len * s, -len + 0.01], [f1 - len * s, -len], [f0 - len * s - 0.004, -len], [f0 - len * s - 0.006, -len + 0.008]], w, 0.004, [], 2));
  if (tex) for (let i = 0; i < 9; i++) b.add('root', mat, box(w + 0.001, 0.0014, (f1 - f0) * 0.8, 0, 0, 0, 0.0003).translate(0, -0.012 - i * 0.008, -((f0 + f1) / 2 - (0.012 + i * 0.008) * s)));
}

// ---------- M9: open-top slide, exposed barrel, decocking safety levers, external hammer
export function makeM9(w, att) {
  const M = materials(), b = new Build(), root = new THREE.Group(), parts = {};
  const slide = parts.slide = new THREE.Group(), mag = parts.mag = new THREE.Group(); mag.position.set(0, -0.05, 0.005); root.add(slide, mag);
  const BY = 0.034, S0 = -0.012, S1 = 0.2;
  // slide: closed at the back, open on top from the ejection port forward, a round nose
  b.add('slide', 'black', cross([[-0.0145, 0.018], [0.0145, 0.018], [0.0148, 0.038], [0.011, 0.046], [-0.011, 0.046], [-0.0148, 0.038]], S0, 0.06, 0.0015));
  for (const sd of [-1, 1]) b.add('slide', 'black', side([[0.06, 0.018], [S1 - 0.006, 0.018], [S1, 0.026], [S1, 0.036], [S1 - 0.012, 0.04], [0.11, 0.04], [0.06, 0.046]], 0.006, 0.0012).translate(sd * 0.0118, 0, 0));
  b.add('slide', 'black', cross([[-0.0148, 0.018], [0.0148, 0.018], [0.0148, 0.032], [0.008, 0.04], [-0.008, 0.04], [-0.0148, 0.032]], S1 - 0.03, S1, 0.002));
  serr(b, 'slide', 0.0, 9, 0.022, 0.04, 0.0149);
  for (const sd of [-1, 1]) b.add('slide', 'steel', side([[0.006, 0.033], [0.024, 0.035], [0.026, 0.04], [0.004, 0.039]], 0.004, 0.0008).translate(sd * 0.016, 0, 0)); // safety levers
  b.add('root', 'steel', lathe([[0.0062, 0.02], [0.0062, S1 - 0.03], [0.0058, S1 - 0.002], [0.003, S1 - 0.002]], BY, 18)); // barrel in the open top
  b.add('slide', 'dark', box(0.0012, 0.012, 0.04, 0.0149, 0.03, -0.08, 0)); mark(slide, -0.0149, 0.03, 0.12, 0.034, 'M9', 'CAL 9 MM');
  // frame: dust cover, trigger guard, grip with panels, hammer
  b.add('root', 'black', side([[-0.006, 0.018], [S1 - 0.03, 0.018], [S1 - 0.03, 0.006], [0.11, 0.004], [0.09, 0.006], [-0.006, 0.006]], 0.026, 0.002));
  b.add('root', 'black', side([[0.032, 0.006], [0.036, -0.016], [0.05, -0.03], [0.088, -0.03], [0.1, -0.02], [0.108, 0.006]], 0.012, 0.0012, [P([[0.04, 0.004], [0.042, -0.012], [0.054, -0.024], [0.086, -0.024], [0.094, -0.016], [0.1, 0.004]])]));
  b.add('root', 'steel', side([[0.058, 0.006], [0.054, -0.006], [0.058, -0.018], [0.062, -0.018], [0.06, -0.006], [0.066, 0.006]], 0.006, 0.0008));
  gripFrame(b, 'black', -0.012, 0.034, 0.22, 0.105, 0.026, false);
  for (const sd of [-1, 1]) { b.add('root', 'poly', side([[-0.008, 0.002], [0.03, 0.002], [0.03 - 0.1 * 0.22, -0.096], [-0.008 - 0.1 * 0.22, -0.096]], 0.003, 0.0012).translate(sd * 0.0135, 0, 0)); b.add('root', 'steel', pin(0.0025, 0.002, sd * 0.0152, -0.04, -0.0, 8)); }
  b.add('root', 'steel', side([[-0.02, 0.026], [-0.01, 0.028], [-0.006, 0.014], [-0.012, 0.012], [-0.022, 0.024]], 0.007, 0.0012)); // hammer
  // sights, optic, suppressor, magazine
  let sightY = 0.052, sightZ = -0.01;
  b.add('slide', 'black', box(0.004, 0.008, 0.006, 0, 0.049, -0.18, 0.0008));
  for (const sd of [-1, 1]) b.add('slide', 'black', box(0.008, 0.008, 0.006, sd * 0.007, 0.05, -0.01, 0.0008));
  if (att.optic === 'dot') { sightY = slideDot(b, root, slide, M, 0.04, 0.046); sightZ = -0.049; }
  const muzzleZ = att.muzzle === 'supp' ? -pSupp(b, S1 - 0.004, BY) : -S1;
  pMag(b, att, 'black', 0.022, 0.032, 0.22);
  b.into({ root, slide, mag });
  return { root, sightY, sightZ, muzzleZ, muzzleY: BY, eject: new THREE.Vector3(0.02, 0.045, -0.05), parts,
    hands: { l: new THREE.Vector3(-0.012, -0.05, 0.0), r: new THREE.Vector3(0, -0.05, 0.005) } };
}

// ---------- Glock 18C: boxy slide with compensator cuts, selector on the slide, polymer frame with a rail
export function makeGlock18(w, att) {
  const M = materials(), b = new Build(), root = new THREE.Group(), parts = {};
  const slide = parts.slide = new THREE.Group(), mag = parts.mag = new THREE.Group(); mag.position.set(0, -0.05, 0.005); root.add(slide, mag);
  const BY = 0.034, S0 = -0.012, S1 = 0.19;
  b.add('slide', 'black', cross([[-0.0128, 0.018], [0.0128, 0.018], [0.0128, 0.042], [0.0105, 0.046], [-0.0105, 0.046], [-0.0128, 0.042]], S0, S1, 0.0015));
  serr(b, 'slide', -0.002, 8, 0.024, 0.043, 0.0129, 0.005);
  b.add('slide', 'dark', box(0.0012, 0.012, 0.038, 0.0129, 0.031, -0.075, 0)); // ejection port
  for (const f of [S1 - 0.04, S1 - 0.025]) b.add('slide', 'dark', box(0.004, 0.0012, 0.008, 0, 0.0461, -f, 0)); // compensator cuts
  b.add('slide', 'steel', box(0.003, 0.006, 0.01, -0.0136, 0.032, -0.006, 0.0008)); // selector switch
  mark(slide, -0.0129, 0.03, 0.12, 0.03, 'GLOCK 18C', '9x19');
  b.add('root', 'poly', side([[-0.006, 0.018], [S1 - 0.012, 0.018], [S1 - 0.012, 0.008], [S1 - 0.03, 0.002], [0.1, 0.002], [0.09, 0.006], [-0.006, 0.006]], 0.024, 0.002));
  for (let f = 0.13; f < S1 - 0.02; f += 0.01) b.add('root', 'poly', box(0.026, 0.004, 0.005, 0, 0.002, -f, 0.0006)); // rail
  b.add('root', 'poly', side([[0.032, 0.006], [0.034, -0.026], [0.098, -0.026], [0.106, -0.016], [0.106, 0.006]], 0.012, 0.0012, [P([[0.038, 0.004], [0.04, -0.021], [0.094, -0.021], [0.1, -0.014], [0.1, 0.004]])]));
  b.add('root', 'steel', side([[0.058, 0.006], [0.054, -0.006], [0.058, -0.016], [0.062, -0.016], [0.06, -0.006], [0.066, 0.006]], 0.006, 0.0008));
  gripFrame(b, 'poly', -0.012, 0.032, 0.24, 0.1, 0.03);
  for (let i = 0; i < 3; i++) b.add('root', 'poly', box(0.031, 0.006, 0.006, 0, -0.03 - i * 0.022, -(0.032 - (0.03 + i * 0.022) * Math.tan(0.24) + 0.002), 0.002)); // finger grooves
  let sightY = 0.052, sightZ = -0.01;
  b.add('slide', 'black', box(0.004, 0.008, 0.006, 0, 0.049, -(S1 - 0.012), 0.0008), box(0.02, 0.008, 0.007, 0, 0.05, -0.01, 0.0008));
  b.add('slide', 'dark', box(0.004, 0.005, 0.008, 0, 0.052, -0.01, 0));
  if (att.optic === 'dot') { sightY = slideDot(b, root, slide, M, 0.035, 0.046); sightZ = -0.044; }
  b.add('root', 'steel', lathe([[0.0062, S1 - 0.01], [0.0062, S1 + 0.004], [0.003, S1 + 0.004]], BY, 16));
  const muzzleZ = att.muzzle === 'supp' ? -pSupp(b, S1, BY) : -S1;
  pMag(b, att, 'poly', 0.024, 0.032, 0.24, 0.078);
  b.into({ root, slide, mag });
  return { root, sightY, sightZ, muzzleZ, muzzleY: BY, eject: new THREE.Vector3(0.02, 0.045, -0.05), parts,
    hands: { l: new THREE.Vector3(-0.012, -0.05, 0.0), r: new THREE.Vector3(0, -0.05, 0.005) } };
}

// ---------- Desert Eagle: big slide, fixed polygonal barrel with a rail on top, rubber wrap-around grip
export function makeDeagle(w, att) {
  const M = materials(), b = new Build(), root = new THREE.Group(), parts = {};
  const slide = parts.slide = new THREE.Group(), mag = parts.mag = new THREE.Group(); mag.position.set(0, -0.05, 0.005); root.add(slide, mag);
  const BY = 0.036, S0 = -0.016, S1 = 0.1, B1 = 0.25;
  b.add('slide', 'black', cross([[-0.0165, 0.018], [0.0165, 0.018], [0.0168, 0.04], [0.013, 0.05], [-0.013, 0.05], [-0.0168, 0.04]], S0, S1, 0.002));
  serr(b, 'slide', -0.008, 7, 0.024, 0.045, 0.0169, 0.0055);
  b.add('slide', 'dark', box(0.0012, 0.014, 0.034, 0.0169, 0.034, -0.065, 0));
  for (const sd of [-1, 1]) b.add('slide', 'steel', side([[0.002, 0.038], [0.022, 0.04], [0.024, 0.046], [0.0, 0.045]], 0.004, 0.0008).translate(sd * 0.018, 0, 0));
  // the barrel block: triangular top, ports at the front, a short rail
  b.add('root', 'black', cross([[-0.0155, 0.018], [0.0155, 0.018], [0.0155, 0.04], [0.006, 0.052], [-0.006, 0.052], [-0.0155, 0.04]], S1, B1, 0.002));
  b.add('root', 'black', box(0.012, 0.004, B1 - S1 - 0.03, 0, 0.054, -(S1 + B1) / 2, 0.001));
  for (let f = S1 + 0.02; f < B1 - 0.02; f += 0.01) b.add('root', 'black', box(0.015, 0.003, 0.0045, 0, 0.0565, -f, 0.0005));
  b.add('root', 'dark', cyl(0.0068, 0.002, 0, BY, -(B1 + 0.0005), 16));
  mark(root, -0.0156, 0.03, 0.18, 0.04, 'DESERT EAGLE', '.50 AE');
  b.add('root', 'black', side([[-0.01, 0.018], [S1 + 0.02, 0.018], [S1 + 0.02, 0.004], [0.11, 0.002], [0.1, 0.006], [-0.01, 0.006]], 0.03, 0.002));
  b.add('root', 'black', side([[0.034, 0.006], [0.036, -0.018], [0.05, -0.032], [0.096, -0.032], [0.108, -0.022], [0.114, 0.006]], 0.013, 0.0012, [P([[0.04, 0.004], [0.042, -0.014], [0.054, -0.026], [0.094, -0.026], [0.102, -0.018], [0.106, 0.004]])]));
  b.add('root', 'steel', side([[0.062, 0.006], [0.058, -0.006], [0.062, -0.019], [0.066, -0.019], [0.064, -0.006], [0.07, 0.006]], 0.007, 0.0008));
  gripFrame(b, 'rubber', -0.016, 0.036, 0.2, 0.112, 0.034);
  b.add('root', 'steel', side([[-0.026, 0.032], [-0.014, 0.034], [-0.01, 0.018], [-0.016, 0.016], [-0.028, 0.028]], 0.008, 0.0012));
  let sightY = 0.058, sightZ = -0.006;
  b.add('root', 'black', box(0.004, 0.006, 0.006, 0, 0.059, -(B1 - 0.01), 0.0006));
  for (const sd of [-1, 1]) b.add('slide', 'black', box(0.009, 0.008, 0.006, sd * 0.008, 0.054, -0.006, 0.0008));
  if (att.optic === 'dot') { sightY = slideDot(b, root, root, M, 0.14, 0.058, 'root'); sightZ = -0.149; } // on the barrel rail, so it doesn't move
  pMag(b, att, 'black', 0.025, 0.036, 0.2, 0.09);
  b.into({ root, slide, mag });
  return { root, sightY, sightZ, muzzleZ: -B1, muzzleY: BY, eject: new THREE.Vector3(0.02, 0.05, -0.065), parts,
    hands: { l: new THREE.Vector3(-0.012, -0.05, 0.0), r: new THREE.Vector3(0, -0.05, 0.005) } };
}

// ---------- Model 686: stainless frame, fluted six-shot cylinder that swings out for reloads, full-lug barrel, rubber grip
export function make686(w, att) {
  materials(); const b = new Build(), root = new THREE.Group(), parts = {};
  const cylG = parts.mag = new THREE.Group(); cylG.position.set(0, 0.028, -0.04); root.add(cylG);
  const BY = 0.042, ST = 'alu';
  // frame: top strap, cylinder window, the crane and recoil shield, trigger guard
  b.add('root', ST, side([[-0.02, 0.05], [0.07, 0.052], [0.08, 0.054], [0.082, 0.026], [0.074, 0.004], [0.05, 0.002], [0.04, 0.006], [0.012, 0.006], [-0.006, 0.014], [-0.022, 0.03]], 0.028, 0.002,
    [P([[0.012, 0.012], [0.07, 0.012], [0.072, 0.044], [0.012, 0.044]])]));
  b.add('root', ST, side([[0.012, 0.006], [0.012, -0.014], [0.026, -0.026], [0.06, -0.026], [0.07, -0.016], [0.074, 0.004]], 0.012, 0.0012, [P([[0.018, 0.004], [0.02, -0.012], [0.03, -0.021], [0.058, -0.021], [0.064, -0.013], [0.066, 0.002]])]));
  b.add('root', 'steel', side([[0.03, 0.006], [0.026, -0.006], [0.03, -0.019], [0.034, -0.019], [0.032, -0.006], [0.038, 0.006]], 0.006, 0.0008));
  b.add('root', 'steel', side([[-0.03, 0.046], [-0.016, 0.05], [-0.012, 0.034], [-0.02, 0.03], [-0.032, 0.042]], 0.008, 0.0012)); // hammer
  b.add('root', 'steel', box(0.006, 0.006, 0.014, -0.0145, 0.032, -0.006, 0.0012)); // cylinder release
  mark(root, -0.0142, 0.014, 0.1, 0.03, 'MODEL 686', '.357 MAGNUM');
  // barrel with a full under-lug and a ventilated rib, front sight ramp
  const BF = 0.235;
  b.add('root', ST, cross([[-0.009, BY - 0.019], [0.009, BY - 0.019], [0.0105, BY - 0.012], [0.0105, BY + 0.006], [0.005, BY + 0.0115], [-0.005, BY + 0.0115], [-0.0105, BY + 0.006], [-0.0105, BY - 0.012]], 0.082, BF, 0.002));
  b.add('root', 'dark', side(rectPts(0.1, BY - 0.006, BF - 0.02, BY - 0.004), 0.0215, 0));
  b.add('root', 'black', cyl(0.0048, 0.002, 0, BY, -(BF + 0.0005), 16));
  b.add('root', ST, side([[BF - 0.03, BY + 0.011], [BF - 0.004, BY + 0.011], [BF - 0.008, 0.058], [BF - 0.02, 0.058]], 0.004, 0.0006));
  b.add('root', 'red', box(0.0045, 0.003, 0.004, 0, 0.0565, -(BF - 0.011), 0));
  b.add('root', 'black', box(0.012, 0.006, 0.012, 0, 0.057, 0.01, 0.0008), box(0.003, 0.004, 0.013, 0, 0.059, 0.01, 0));
  // cylinder with six chambers and flutes, the ejector rod
  const C = new THREE.Group();
  b.add('cyl', ST, lathe([[0.006, -0.024], [0.0185, -0.024], [0.019, -0.022], [0.019, 0.02], [0.0175, 0.023], [0.006, 0.023]], 0, 36));
  for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3, a2 = a + Math.PI / 6;
    b.add('cyl', 'dark', cyl(0.0048, 0.0006, Math.cos(a) * 0.012, Math.sin(a) * 0.012, 0.0243, 12));
    b.add('cyl', 'brass', cyl(0.0052, 0.001, Math.cos(a) * 0.012, Math.sin(a) * 0.012, 0.0249, 12));
    b.add('cyl', 'steel', box(0.004, 0.0024, 0.03, 0, 0, 0, 0.001).rotateZ(a2 + Math.PI / 2).translate(Math.cos(a2) * 0.0186, Math.sin(a2) * 0.0186, 0)); }
  b.add('cyl', 'steel', cyl(0.0032, 0.05, 0, -0.014, -0.045, 12));
  // rubber grip with finger grooves
  b.add('root', 'rubber', side([[-0.02, 0.026], [0.012, 0.006], [0.014, -0.016], [0.008, -0.026], [0.01, -0.038], [0.004, -0.048], [0.004, -0.06], [-0.008, -0.08], [-0.03, -0.082], [-0.036, -0.054], [-0.034, -0.02], [-0.03, 0.016]], 0.028, 0.006, [], 3));
  b.into({ root, cyl: cylG });
  return { root, sightY: 0.058, sightZ: 0.01, muzzleZ: -BF, muzzleY: BY, eject: new THREE.Vector3(0, 0, 0), parts,
    hands: { l: new THREE.Vector3(-0.012, -0.045, 0.02), r: new THREE.Vector3(0, -0.045, 0.03) } };
}
