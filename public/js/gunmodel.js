// Procedural gun models from weapon parameters and attachments. Barrel points down -z.
import * as THREE from 'three';
import { OPTICS } from './data.js';
import { makeM4, makeHK416, makeM110 } from './m4model.js';
import { makeAKM, makeAK74M, makeRPK74M } from './ak.js';
import { makeSCARH } from './scar.js';
import { makeMP5, makeVector, makeP90 } from './smg.js';
import { makeM590, makeM1014 } from './shotgun.js';
import { makeM24, makeAX338, makeM82, makeSVD } from './sniper.js';
import { makeM249, makeM240, makePKM } from './mg.js';
import { makeM9, makeGlock18, makeDeagle, make686 } from './pistols.js';
import { makeRPG7, makeCarlG, makeM320 } from './launchers.js';
import { materials, Build, buildOptic } from './gunkit.js';

const mat = (c, r, m) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m });
export const GM = {
  black: mat(0x1e2023, 0.42, 0.55), steel: mat(0x2b2e31, 0.35, 0.7), dark: mat(0x141516, 0.6, 0.3),
  tan: mat(0x9a8562, 0.75, 0.05), olive: mat(0x5c6240, 0.75, 0.05), poly: mat(0x26282a, 0.7, 0.05),
  brass: mat(0xc9a14a, 0.3, 0.9), wood: mat(0x6e4a2c, 0.6, 0.05),
  lens: new THREE.MeshStandardMaterial({ color: 0x2a4a58, roughness: 0.05, metalness: 0.8, transparent: true, opacity: 0.28, depthWrite: false }),
  lensDark: mat(0x0b1418, 0.1, 0.9),
  red: new THREE.MeshBasicMaterial({ color: 0xff2418 }),
  blackOpen: new THREE.MeshStandardMaterial({ color: 0x1e2023, roughness: 0.42, metalness: 0.55, side: THREE.DoubleSide }),
  amber: new THREE.MeshBasicMaterial({ color: 0xffa020 }),
};
const furn = c => c === 'tan' ? GM.tan : c === 'olive' ? GM.olive : c === 'wood' ? GM.wood : GM.poly;

const geoCache = new Map();
function boxG(w, h, d) { const k = `b${w}|${h}|${d}`; let g = geoCache.get(k); if (!g) geoCache.set(k, g = new THREE.BoxGeometry(w, h, d)); return g; }
function cylG(r1, r2, l, s, open = false) { const k = `c${r1}|${r2}|${l}|${s}|${open}`; let g = geoCache.get(k); if (!g) { g = new THREE.CylinderGeometry(r1, r2, l, s, 1, open); g.rotateX(Math.PI / 2); geoCache.set(k, g); } return g; }
export function B(p, m, w, h, d, x, y, z, rx = 0, ry = 0, rz = 0) { const o = new THREE.Mesh(boxG(w, h, d), m); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); p.add(o); return o; }
export function Cy(p, m, r, l, x, y, z, s = 12, r2 = r, open = false) { const o = new THREE.Mesh(cylG(r, r2, l, s, open), m); o.position.set(x, y, z); p.add(o); return o; }
function torus(p, m, r, t, x, y, z) { const o = new THREE.Mesh(new THREE.TorusGeometry(r, t, 6, 24), m); o.position.set(x, y, z); p.add(o); return o; }

// returns { root, sightY, sightZ, muzzleZ, eject, parts: {mag, bolt, pump, slide, front, rear}, hands: {l, r} }
// detailed first-person models, by weapon id; other soldiers carry the simple models below
const DETAILED = { k7: makeM4, hk416: makeHK416, dmr: makeM110, ak47: makeAKM, kr74: makeAK74M, rpk: makeRPK74M, br: makeSCARH, mp5: makeMP5, v45: makeVector, pdw: makeP90, s12: makeM590, s20: makeM1014, m24: makeM24, r338: makeAX338, r50: makeM82, svd: makeSVD, l249: makeM249, l240: makeM240, pkm: makePKM, p9: makeM9, mp18: makeGlock18, deagle: makeDeagle, r357: make686, rk7: makeRPG7, rk7f: makeRPG7, rk7t: makeRPG7, cg84: makeCarlG, gl40: makeM320 };
export function makeGun(w, att, lite = false) {
  const md = w.def.model, root = new THREE.Group(), parts = {};
  if (!lite && DETAILED[w.id]) return DETAILED[w.id](w, att, OPTICS); // first person: the detailed models
  if (md.launcher) return makeLauncher(w, att, lite, root);
  if (md.revolver) return makeRevolver(w, att, lite, root);
  if (md.pistol) return makePistol(w, att, lite, root);
  const F = furn(md.col), R = md.recv, Gd = md.guard, rail = 0.052;
  const recvZ0 = 0.04, recvZ1 = recvZ0 - R, guardZ1 = recvZ1 - Gd;
  // lower and upper receiver
  B(root, GM.black, 0.05, 0.058, R * 0.78, 0, -0.008, recvZ0 - R * 0.45);
  B(root, GM.black, 0.056, 0.05, R, 0, 0.022, recvZ0 - R / 2);
  if (!lite) {
    B(root, GM.dark, 0.004, 0.022, 0.07, 0.029, 0.024, recvZ0 - R * 0.42);           // ejection port
    Cy(root, GM.steel, 0.007, 0.02, 0.031, 0.03, recvZ0 - R * 0.2, 8);                // forward assist
    B(root, GM.black, 0.058, 0.02, 0.04, 0, -0.03, recvZ0 - R * 0.62);                // magwell
    B(root, GM.steel, 0.008, 0.012, 0.022, -0.026, 0.008, recvZ0 - R * 0.25);         // mag release
  }
  // top rail with ribs
  B(root, GM.black, 0.026, 0.008, R + Gd * 0.95, 0, rail - 0.004, recvZ0 - (R + Gd * 0.95) / 2);
  if (!lite) for (let z = recvZ0 - 0.01; z > guardZ1 + 0.02; z -= 0.024) B(root, GM.dark, 0.028, 0.004, 0.006, 0, rail + 0.001, z);
  // charging handle / bolt
  const bolt = new THREE.Group(); root.add(bolt); parts.bolt = bolt;
  if (md.boltHandle) {
    B(bolt, GM.steel, 0.012, 0.012, 0.03, 0.028, 0.028, recvZ0 - 0.07);
    Cy(bolt, GM.steel, 0.005, 0.05, 0.05, 0.02, recvZ0 - 0.07, 6).rotation.set(0, Math.PI / 2, 0.5);
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.011, 10, 8), GM.black); knob.position.set(0.074, 0.008, recvZ0 - 0.07); bolt.add(knob);
  } else {
    B(bolt, GM.black, 0.03, 0.01, 0.03, 0, 0.044, recvZ0 + 0.005);
    B(bolt, GM.black, 0.05, 0.008, 0.012, 0, 0.044, recvZ0 + 0.018);
  }
  // handguard
  const gz = recvZ1 - Gd / 2;
  if (md.guardType === 'wood') {
    B(root, F, 0.062, 0.06, Gd, 0, 0.012, gz); B(root, GM.black, 0.02, 0.02, Gd * 0.9, 0, 0.044, gz);
  } else if (md.guardType === 'mlok' || md.guardType === 'short') {
    B(root, F, 0.064, 0.06, Gd, 0, 0.018, gz);
    if (!lite) for (let i = 0; i < Math.floor(Gd / 0.05); i++) for (const s of [-1, 1]) B(root, GM.dark, 0.002, 0.012, 0.026, s * 0.0325, 0.016, recvZ1 - 0.03 - i * 0.05);
  } else if (md.guardType === 'quad') {
    B(root, F, 0.06, 0.06, Gd, 0, 0.018, gz);
    if (!lite) for (const s of [-1, 1]) B(root, GM.black, 0.008, 0.016, Gd * 0.9, s * 0.034, 0.018, gz);
    B(root, GM.black, 0.016, 0.008, Gd * 0.9, 0, -0.014, gz);
  } else if (md.guardType === 'tube') {
    Cy(root, F, 0.03, Gd, 0, 0.02, gz, 10);
  } else if (md.guardType === 'pump') {
    Cy(root, GM.black, 0.013, Gd + 0.12, 0, -0.012, recvZ1 - (Gd + 0.12) / 2, 10); // magazine tube
    const pump = new THREE.Group(); root.add(pump); parts.pump = pump;
    Cy(pump, F, 0.024, Gd * 0.8, 0, -0.01, recvZ1 - Gd * 0.5, 10);
    if (!lite) for (let i = 0; i < 5; i++) Cy(pump, GM.dark, 0.0245, 0.004, 0, -0.01, recvZ1 - Gd * 0.2 - i * Gd * 0.12, 10);
  }
  // barrel, gas block, front sight
  const bLen = md.barrel, bz0 = recvZ1 - Gd;
  Cy(root, GM.steel, md.guardType === 'pump' ? 0.014 : 0.0105, bLen + 0.04, 0, md.guardType === 'pump' ? 0.016 : 0.02, bz0 - bLen / 2 + 0.02, 10);
  let muzzleZ = bz0 - bLen;
  // muzzle device
  const mz = att.muzzle, my = md.guardType === 'pump' ? 0.016 : 0.02;
  if (mz === 'supp') { Cy(root, GM.black, 0.02, 0.17, 0, my, muzzleZ - 0.075, 14); if (!lite) Cy(root, GM.dark, 0.0205, 0.006, 0, my, muzzleZ - 0.13, 14); muzzleZ -= 0.16; }
  else if (mz === 'comp') { B(root, GM.black, 0.026, 0.026, 0.06, 0, my, muzzleZ - 0.028); if (!lite) for (let i = 0; i < 3; i++) B(root, GM.dark, 0.006, 0.027, 0.008, 0, my, muzzleZ - 0.012 - i * 0.016); muzzleZ -= 0.058; }
  else if (mz === 'flash') { Cy(root, GM.black, 0.014, 0.05, 0, my, muzzleZ - 0.022, 8); if (!lite) for (let i = 0; i < 4; i++) B(root, GM.dark, 0.003, 0.028, 0.03, 0, my, muzzleZ - 0.032, 0, 0, i * Math.PI / 4); muzzleZ -= 0.05; }
  else Cy(root, GM.steel, 0.012, 0.012, 0, my, muzzleZ - 0.004, 10);
  // iron sights: fold flat when an optic is mounted
  const irons = att.optic === 'iron', sightLine = rail + OPTICS.iron.sightY;
  const front = new THREE.Group(); front.position.set(0, rail, recvZ1 - Gd + 0.03); root.add(front); parts.front = front;
  B(front, GM.black, 0.02, 0.012, 0.016, 0, 0.004, 0);
  B(front, GM.black, 0.0035, OPTICS.iron.sightY - 0.006, 0.0035, 0, OPTICS.iron.sightY / 2 + 0.003, 0);
  for (const s of [-1, 1]) B(front, GM.black, 0.003, OPTICS.iron.sightY - 0.002, 0.008, s * 0.009, OPTICS.iron.sightY / 2 + 0.002, 0);
  const rear = new THREE.Group(); rear.position.set(0, rail, recvZ0 - 0.015); root.add(rear); parts.rear = rear;
  B(rear, GM.black, 0.024, 0.01, 0.016, 0, 0.004, 0);
  torus(rear, GM.black, 0.0055, 0.0018, 0, OPTICS.iron.sightY, 0);
  B(rear, GM.black, 0.003, OPTICS.iron.sightY - 0.008, 0.006, 0, (OPTICS.iron.sightY - 0.008) / 2 + 0.008, 0);
  if (!irons) { front.rotation.x = -Math.PI / 2 + 0.05; rear.rotation.x = Math.PI / 2 - 0.05; front.position.y += 0.002; rear.position.y += 0.002; }
  // stock
  if (md.stock === 'adjust') {
    Cy(root, GM.black, 0.015, 0.2, 0, 0.012, recvZ0 + 0.1, 10);
    B(root, F, 0.044, 0.07, 0.15, 0, 0.0, recvZ0 + 0.17);
    B(root, F, 0.04, 0.03, 0.09, 0, 0.034, recvZ0 + 0.16);
    B(root, GM.poly, 0.046, 0.1, 0.02, 0, -0.005, recvZ0 + 0.25);
  } else if (md.stock === 'fixed') {
    B(root, F, 0.046, 0.06, 0.26, 0, 0.002, recvZ0 + 0.13, 0.08);
    B(root, F, 0.044, 0.05, 0.16, 0, -0.04, recvZ0 + 0.17, -0.2);
    B(root, GM.poly, 0.048, 0.12, 0.02, 0, -0.02, recvZ0 + 0.265);
  } else if (md.stock === 'folding') {
    for (const s of [-1, 1]) B(root, GM.steel, 0.006, 0.006, 0.2, s * 0.02, 0.0, recvZ0 + 0.1);
    B(root, GM.poly, 0.046, 0.08, 0.016, 0, -0.015, recvZ0 + 0.2);
  } else if (md.stock === 'chassis') {
    B(root, F, 0.04, 0.016, 0.24, 0, 0.022, recvZ0 + 0.12);
    B(root, F, 0.04, 0.016, 0.22, 0, -0.05, recvZ0 + 0.13, -0.12);
    B(root, F, 0.046, 0.028, 0.11, 0, 0.044, recvZ0 + 0.15);
    B(root, GM.poly, 0.048, 0.13, 0.024, 0, -0.012, recvZ0 + 0.25);
  }
  // pistol grip and trigger guard
  B(root, F, 0.032, 0.1, 0.044, 0, -0.07, recvZ0 - 0.04, -0.32);
  B(root, GM.black, 0.006, 0.022, 0.06, 0, -0.04, recvZ0 - 0.1);
  if (!lite) B(root, GM.steel, 0.003, 0.016, 0.004, 0, -0.035, recvZ0 - 0.085, 0.3);
  // magazine
  const mag = new THREE.Group(); mag.position.set(0, -0.03, recvZ0 - R * 0.62); root.add(mag); parts.mag = mag;
  const mt = md.magType, magScale = att.mag === 'ext' ? 1.35 : 1;
  if (mt === 'curved') {
    for (let i = 0; i < 4; i++) B(mag, GM.black, 0.026, 0.05 * magScale, 0.064, 0, -0.025 - i * 0.045 * magScale, -0.006 * i * i, i * 0.12);
    if (att.mag === 'fast') B(mag, GM.tan, 0.03, 0.01, 0.068, 0, -0.2 * magScale, -0.05);
  } else if (mt === 'straight') { B(mag, GM.black, 0.026, 0.15 * magScale, 0.058, 0, -0.075 * magScale, 0, 0.08); }
  else if (mt === 'box') { B(mag, GM.black, 0.04, 0.06 * magScale, 0.08, 0, -0.03 * magScale, 0); }
  else if (mt === 'drum') { const d = Cy(mag, GM.black, 0.07, 0.07, -0.0, -0.08, 0.0, 16); d.rotation.set(0, Math.PI / 2, 0); B(mag, GM.black, 0.03, 0.05, 0.06, 0, -0.02, 0); }
  // LMG carry handle, bipod and grips
  if (md.carry && !lite) { B(root, GM.black, 0.03, 0.012, 0.012, -0.04, 0.03, recvZ0 - R * 0.7); B(root, GM.black, 0.012, 0.012, 0.1, -0.055, 0.03, recvZ0 - R * 0.8); }
  let lz = recvZ1 - Gd * 0.55, ly = -0.02;
  if (att.under === 'vgrip') { B(root, GM.poly, 0.028, 0.075, 0.032, 0, -0.045, recvZ1 - Gd * 0.55); ly = -0.06; }
  else if (att.under === 'agrip') { B(root, GM.poly, 0.026, 0.03, 0.07, 0, -0.022, recvZ1 - Gd * 0.45, 0.5); ly = -0.035; lz = recvZ1 - Gd * 0.4; }
  else if (att.under === 'bipod') {
    B(root, GM.black, 0.03, 0.016, 0.03, 0, -0.018, recvZ1 - Gd * 0.85);
    for (const s of [-1, 1]) B(root, GM.steel, 0.008, 0.008, 0.16, s * 0.012, -0.028, recvZ1 - Gd * 0.85 + 0.08);
  }
  if (md.guardType === 'pump') { lz = recvZ1 - Gd * 0.5; ly = -0.025; }
  // optic
  const opt = att.optic, o = OPTICS[opt], oz = recvZ0 - R * 0.55;
  const sightY = rail + o.sightY;
  addOptic(root, opt, rail, oz, lite, parts);
  const eject = new THREE.Vector3(0.03, 0.025, recvZ0 - R * 0.42);
  return { root, sightY: irons ? sightLine : sightY, sightZ: irons ? recvZ0 - 0.015 : oz, muzzleZ, muzzleY: my, eject, parts,
    hands: { l: new THREE.Vector3(0, ly, lz), r: new THREE.Vector3(0, -0.07, recvZ0 - 0.035) } };
}

// red dot, holographic, 3x and variable scopes, standing on the rail at `oz`
function addOptic(root, opt, rail, oz, lite, parts, black = GM.black) {
  const sightY = rail + OPTICS[opt].sightY;
  if (!lite && opt !== 'iron') { materials(); const b = new Build(); buildOptic(b, root, opt, rail, oz, parts, OPTICS); b.into({ root }); return; } // first person: the detailed optics
  if (opt === 'dot') {
    B(root, black, 0.03, 0.01, 0.05, 0, rail + 0.004, oz);
    Cy(root, GM.blackOpen, 0.017, 0.034, 0, sightY, oz, 16, 0.017, true);
    Cy(root, GM.blackOpen, 0.0185, 0.006, 0, sightY, oz - 0.02, 16, 0.0185, true);
    Cy(root, GM.blackOpen, 0.0185, 0.004, 0, sightY, oz + 0.017, 16, 0.0185, true);
    if (!lite) {
      B(root, black, 0.01, 0.012, 0.014, 0.02, sightY, oz); B(root, black, 0.012, 0.01, 0.014, 0, sightY + 0.02, oz);
      const ln = Cy(root, GM.lens, 0.0145, 0.002, 0, sightY, oz - 0.012, 16); ln.renderOrder = 3;
      const d = new THREE.Mesh(new THREE.SphereGeometry(0.00055, 8, 6), GM.red); d.position.set(0, sightY, oz - 0.014); root.add(d); parts.reticle = d;
    }
  } else if (opt === 'holo') {
    B(root, black, 0.036, 0.016, 0.07, 0, rail + 0.006, oz);
    for (const s of [-1, 1]) B(root, black, 0.005, 0.044, 0.05, s * 0.019, sightY + 0.003, oz - 0.01);
    B(root, black, 0.043, 0.006, 0.05, 0, sightY + 0.026, oz - 0.01);
    B(root, black, 0.036, 0.018, 0.022, 0, rail + 0.016, oz + 0.028);
    if (!lite) {
      const ln = B(root, GM.lens, 0.034, 0.038, 0.002, 0, sightY + 0.003, oz - 0.032); ln.renderOrder = 3;
      const ring = torus(root, GM.red, 0.0042, 0.00022, 0, sightY, oz - 0.036); parts.reticle = ring;
      const d = new THREE.Mesh(new THREE.SphereGeometry(0.0003, 6, 4), GM.red); d.position.set(0, sightY, oz - 0.036); root.add(d);
    }
  } else if (opt === 'x3') {
    B(root, black, 0.034, 0.03, 0.08, 0, rail + 0.012, oz + 0.005);
    Cy(root, black, 0.019, 0.03, 0, sightY, oz - 0.045, 14);
    Cy(root, black, 0.016, 0.03, 0, sightY, oz + 0.05, 14);
    Cy(root, GM.lensDark, 0.016, 0.002, 0, sightY, oz - 0.061, 14);
  } else if (opt === 'scope') {
    Cy(root, black, 0.016, 0.24, 0, sightY, oz, 16);
    Cy(root, black, 0.025, 0.07, 0, sightY, oz - 0.14, 16, 0.017);
    Cy(root, black, 0.021, 0.05, 0, sightY, oz + 0.12, 16);
    Cy(root, GM.lensDark, 0.022, 0.002, 0, sightY, oz - 0.176, 16);
    B(root, black, 0.018, 0.024, 0.018, 0, sightY + 0.022, oz - 0.01);
    B(root, black, 0.024, 0.018, 0.018, 0.022, sightY, oz - 0.01);
    for (const dz of [-0.06, 0.05]) B(root, black, 0.022, sightY - rail, 0.014, 0, (sightY + rail) / 2, oz + dz);
  }
}

function makeLauncher(w, att, lite, root) {
  const parts = {}, F = furn(w.def.model.col);
  if (w.def.model.launcher === 'rocket') {
    Cy(root, F, 0.048, 1.05, 0, 0.0, -0.18, 14);
    Cy(root, GM.black, 0.056, 0.08, 0, 0.0, 0.32, 14); Cy(root, GM.black, 0.054, 0.06, 0, 0.0, -0.68, 14);
    const head = new THREE.Group(); root.add(head); parts.mag = head; head.position.set(0, 0, 0);
    const war = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.24, 12), GM.olive); war.rotation.x = -Math.PI / 2; war.position.set(0, 0, -0.84); head.add(war);
    Cy(head, GM.olive, 0.045, 0.08, 0, 0, -0.7, 12);
    B(root, GM.poly, 0.032, 0.1, 0.045, 0, -0.09, 0.0, -0.3); B(root, GM.poly, 0.03, 0.09, 0.04, 0, -0.085, -0.32, -0.1);
    B(root, GM.black, 0.006, 0.03, 0.006, 0, 0.068, -0.35); B(root, GM.black, 0.02, 0.006, 0.006, 0, 0.083, -0.35);
    torus(root, GM.black, 0.006, 0.0018, 0, 0.078, 0.05); B(root, GM.black, 0.004, 0.025, 0.006, 0, 0.06, 0.05);
    return { root, sightY: 0.078, sightZ: 0.05, muzzleZ: -0.72, muzzleY: 0, eject: new THREE.Vector3(0, 0, 0.3), parts,
      hands: { l: new THREE.Vector3(0, -0.1, -0.32), r: new THREE.Vector3(0, -0.11, 0.0) } };
  }
  // 40 mm grenade launcher
  Cy(root, GM.black, 0.03, 0.3, 0, 0.0, -0.25, 14); Cy(root, GM.dark, 0.026, 0.002, 0, 0.0, -0.401, 14);
  B(root, F, 0.06, 0.07, 0.18, 0, -0.005, -0.03);
  const shell = new THREE.Group(); root.add(shell); parts.mag = shell; Cy(shell, GM.brass, 0.025, 0.05, 0, 0, 0.03, 10); shell.visible = false;
  B(root, F, 0.04, 0.06, 0.24, 0, -0.02, 0.17, 0.08); B(root, GM.poly, 0.032, 0.1, 0.045, 0, -0.07, 0.02, -0.3);
  B(root, GM.black, 0.004, 0.04, 0.03, 0, 0.055, -0.1); B(root, GM.black, 0.026, 0.004, 0.004, 0, 0.074, -0.1);
  return { root, sightY: 0.07, sightZ: -0.1, muzzleZ: -0.4, muzzleY: 0, eject: new THREE.Vector3(0, 0, 0), parts,
    hands: { l: new THREE.Vector3(0, -0.03, -0.25), r: new THREE.Vector3(0, -0.07, 0.03) } };
}
function makeRevolver(w, att, lite, root) {
  const parts = {};
  B(root, GM.steel, 0.026, 0.04, 0.11, 0, 0.03, -0.03);
  Cy(root, GM.steel, 0.009, 0.14, 0, 0.042, -0.15, 10); B(root, GM.steel, 0.014, 0.014, 0.14, 0, 0.026, -0.15);
  const cyl = new THREE.Group(); root.add(cyl); parts.mag = cyl; cyl.position.set(0, 0.028, -0.04);
  Cy(cyl, GM.steel, 0.019, 0.04, 0, 0, 0, 12);
  B(root, GM.wood, 0.028, 0.1, 0.045, 0, -0.04, 0.035, -0.3); B(root, GM.steel, 0.005, 0.02, 0.04, 0, -0.005, -0.03);
  B(root, GM.black, 0.003, 0.01, 0.005, 0, 0.055, -0.215); B(root, GM.black, 0.012, 0.006, 0.006, 0, 0.055, 0.02);
  return { root, sightY: 0.058, sightZ: 0.02, muzzleZ: -0.225, muzzleY: 0.042, eject: new THREE.Vector3(0, 0, 0), parts,
    hands: { l: new THREE.Vector3(-0.012, -0.045, 0.02), r: new THREE.Vector3(0, -0.045, 0.03) } };
}
function makePistol(w, att, lite, root) {
  const parts = {};
  const slide = new THREE.Group(); root.add(slide); parts.slide = slide;
  B(slide, GM.black, 0.03, 0.032, 0.19, 0, 0.03, -0.09);
  if (!lite) { for (let i = 0; i < 6; i++) B(slide, GM.dark, 0.031, 0.022, 0.003, 0, 0.03, -0.005 - i * 0.006); B(slide, GM.dark, 0.0315, 0.012, 0.04, 0.0, 0.038, -0.07); }
  Cy(root, GM.steel, 0.006, 0.01, 0, 0.034, -0.186, 8);
  B(root, GM.poly, 0.028, 0.024, 0.16, 0, 0.004, -0.085);
  B(root, GM.poly, 0.03, 0.12, 0.05, 0, -0.055, 0.0, -0.22);
  B(root, GM.poly, 0.006, 0.022, 0.045, 0, -0.012, -0.05);
  const mag = new THREE.Group(); root.add(mag); parts.mag = mag; mag.position.set(0, -0.05, 0.005);
  B(mag, GM.black, 0.022, att.mag === 'ext' ? 0.15 : 0.11, 0.035, 0, att.mag === 'ext' ? -0.03 : -0.01, 0, -0.22);
  const sY = 0.046 + 0.006;
  B(slide, GM.black, 0.004, 0.008, 0.005, 0, 0.05, -0.18);
  for (const s of [-1, 1]) B(slide, GM.black, 0.008, 0.008, 0.006, s * 0.007, 0.05, -0.01);
  let sightY = sY, sightZ = -0.01;
  if (att.optic === 'dot') {
    B(slide, GM.black, 0.026, 0.006, 0.04, 0, 0.05, -0.05);
    for (const s of [-1, 1]) B(slide, GM.black, 0.003, 0.022, 0.006, s * 0.012, 0.063, -0.065);
    B(slide, GM.black, 0.028, 0.004, 0.006, 0, 0.075, -0.065);
    const d = new THREE.Mesh(new THREE.SphereGeometry(0.0005, 8, 6), GM.red); d.position.set(0, 0.064, -0.066); slide.add(d);
    sightY = 0.064; sightZ = -0.05;
  }
  let muzzleZ = -0.19;
  if (att.muzzle === 'supp') { Cy(root, GM.black, 0.016, 0.13, 0, 0.034, -0.25, 12); muzzleZ = -0.32; }
  return { root, sightY, sightZ, muzzleZ, muzzleY: 0.034, eject: new THREE.Vector3(0.02, 0.045, -0.05), parts,
    hands: { l: new THREE.Vector3(-0.012, -0.05, 0.0), r: new THREE.Vector3(0, -0.05, 0.005) } };
}
