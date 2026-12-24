// Copper Crater vegetation, realistic version: an oak, a Scots pine, a leafy bush and a juniper scrub.
// Wood is grown as real branching tubes (trunk -> limbs -> branches -> twigs) with tiling bark;
// foliage is leaf-cluster and needle cards with alpha cut-outs, the way most realistic game trees are built.
// Every texture is drawn by code (no image files), so this one file is the whole asset.
//
//   const VEG = makeRealVeg(THREE);
//   const tex = VEG.textures();                 // DataTextures: oakBark, pineBark, leaf, bushLeaf, needle, scale
//   const t = VEG.oak(seed, 'summer', { light }); // { wood, leaves, foliage: 'leaf'|'bushLeaf'|'needle'|'scale', bark: 'oakBark'|'pineBark', height }
//   wood:   MeshStandardMaterial({ map: tex.oakBark.map, normalMap: tex.oakBark.normalMap, vertexColors: true })
//   leaves: MeshStandardMaterial({ map: tex.leaf.map, alphaTest: 0.45, side: THREE.DoubleSide, vertexColors: true })
// Same seed, same plant. light: true makes a lighter version for mid distance.
export function makeRealVeg(THREE) {
  const V = THREE.Vector3, C = THREE.Color, Q = THREE.Quaternion;
  const rng = seed => { let s = (seed * 2654435761) >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; };
  const lerp = (a, b, t) => a + (b - a) * t, clamp = x => Math.max(0, Math.min(1, x)), sstep = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };

  // ---------- noise for textures (tiles seamlessly)
  function hash(x, y, s) { let h = (x * 374761393 + y * 668265263 + s * 982451653) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
  function vnoise(x, y, s, px, py) {
    const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
    const w = (i, j) => hash(((i % px) + px) % px, ((j % py) + py) % py, s);
    return lerp(lerp(w(xi, yi), w(xi + 1, yi), u), lerp(w(xi, yi + 1), w(xi + 1, yi + 1), u), v);
  }
  function fbm(x, y, s, px, py, oct = 4) { let a = 0, amp = 0.5, f = 1, n = 0; for (let o = 0; o < oct; o++) { a += amp * vnoise(x * f, y * f, s + o * 17, px * f, py * f); n += amp; amp *= 0.5; f *= 2; } return a / n; }

  // ---------- textures
  function dataTex(data, w, h, repeat, srgb) {
    const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
    t.wrapS = t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
    t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true; return t;
  }
  // bark: ridges and fissures running up the trunk; the colour is near-neutral so vertex colours can tint it
  function barkData(kind) {
    const w = 256, h = 512, H = new Float32Array(w * h), col = new Uint8Array(w * h * 4), nrm = new Uint8Array(w * h * 4);
    const oak = kind === 'oak', fx = oak ? 9 : 5, fy = oak ? 2 : 3;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const u = x / w, v = y / h, warp = fbm(u * 4, v * 4, 3, 4, 4, 3) * 0.6;
      const n = fbm(u * fx + warp, v * fy, oak ? 11 : 23, fx, fy, 4), ridge = 1 - Math.abs(2 * n - 1);
      let hh = oak ? Math.pow(ridge, 1.6) : sstep(0.08, 0.3, ridge) * (0.75 + 0.25 * fbm(u * 6, v * 6, 5, 6, 6, 2));
      hh = hh * 0.85 + fbm(u * 32, v * 32, 7, 32, 32, 2) * 0.15;
      H[y * w + x] = hh;
    }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x, hh = H[i], g = (xx, yy) => H[((yy + h) % h) * w + ((xx + w) % w)];
      const dx = g(x + 1, y) - g(x - 1, y), dy = g(x, y + 1) - g(x, y - 1), k = oak ? 6 : 5;
      const nx = -dx * k, ny = -dy * k, nl = Math.hypot(nx, ny, 1);
      nrm.set([(nx / nl * 0.5 + 0.5) * 255, (ny / nl * 0.5 + 0.5) * 255, (1 / nl * 0.5 + 0.5) * 255, 255], i * 4);
      const l = 0.2 + hh * 0.62, speck = fbm(x / w * 48, y / h * 48, 9, 48, 48, 1) * 0.12;
      col.set([Math.min(255, (l * 0.86 + speck) * 255), Math.min(255, (l * 0.8 + speck) * 255), Math.min(255, (l * 0.72 + speck * 0.8) * 255), 255], i * 4);
    }
    return { col, nrm, w, h };
  }
  // a sprig of leaves: a stem up the middle with leaves on alternate sides and one at the tip
  function leafData(lobed, seed) {
    const w = 256, h = 256, data = new Uint8Array(w * h * 4), r = rng(seed), leaves = [];
    const n = lobed ? 7 : 9;
    for (let i = 0; i < n; i++) {
      const tip = i === n - 1, t = tip ? 0.86 : 0.18 + (i / (n - 1)) * 0.66, side = i % 2 ? 1 : -1;
      const ang = tip ? 0 : side * (0.75 + r() * 0.35), len = (tip ? 0.34 : 0.3 + r() * 0.08) * (lobed ? 1 : 0.85), wid = lobed ? 0.4 : 0.34;
      leaves.push({ bx: 0.5 + Math.sin(t * 3) * 0.02, by: t, ang, len, wid, shade: 0.82 + r() * 0.18 });
    }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let a = 0, R = 0, G = 0, B = 0;
      for (let sy = 0; sy < 2; sy++) for (let sx = 0; sx < 2; sx++) {
        const u = (x + 0.25 + sx * 0.5) / w, v = (y + 0.25 + sy * 0.5) / h;
        let hit = 0, lum = 0;
        const sxp = 0.5 + Math.sin(v * 3) * 0.02;   // stem
        if (v < 0.9 && Math.abs(u - sxp) < 0.007 + (1 - v) * 0.006) { hit = 1; lum = 0.45; }
        for (const L of leaves) {
          const dx = u - L.bx, dy = v - L.by, ca = Math.cos(L.ang), sa = Math.sin(L.ang);
          const along = (dx * sa + dy * ca) / L.len, across = (dx * ca - dy * sa) / (L.len * L.wid);
          if (along < 0 || along > 1) continue;
          let prof = Math.pow(Math.sin(Math.PI * Math.pow(along, 0.75)), 0.8);
          if (lobed) prof *= 0.78 + 0.22 * Math.abs(Math.sin(along * Math.PI * 4.5));
          else prof *= 1 - 0.04 * Math.abs(Math.sin(along * 60));
          if (Math.abs(across) > prof) continue;
          const vein = Math.abs(across) < 0.05 ? 0.78 : (Math.abs(((along * 7 - Math.abs(across) * 1.6) % 1 + 1) % 1 - 0.5) < 0.05 ? 0.9 : 1);
          const edge = 0.92 + 0.08 * (1 - Math.abs(across) / Math.max(prof, 1e-3));
          hit = 1; lum = L.shade * vein * edge * (0.9 + 0.1 * along);
        }
        if (hit) { a += 1; R += lum * 0.93; G += lum; B += lum * 0.8; }
      }
      const i = (y * w + x) * 4;
      if (a) data.set([R / a * 255, G / a * 255, B / a * 255, a / 4 * 255], i); else data.set([200, 210, 170, 0], i);
    }
    return { col: data, w, h };
  }
  // needles: a twig with needles fanning out along it and a brush at the tip
  function needleData(short, seed) {
    const w = 256, h = 256, data = new Uint8Array(w * h * 4), r = rng(seed), cov = new Float32Array(w * h), lum = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) { data[i * 4] = 170; data[i * 4 + 1] = 190; data[i * 4 + 2] = 160; }
    const line = (x0, y0, x1, y1, th, l) => {
      const len = Math.hypot(x1 - x0, y1 - y0) * w, steps = Math.ceil(len * 2);
      for (let s = 0; s <= steps; s++) {
        const t = s / steps, px = lerp(x0, x1, t) * w, py = lerp(y0, y1, t) * h, rad = th * (1 - t * 0.6);
        for (let yy = Math.floor(py - 2); yy <= py + 2; yy++) for (let xx = Math.floor(px - 2); xx <= px + 2; xx++) {
          if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
          const d = Math.hypot(xx + 0.5 - px, yy + 0.5 - py), c = clamp(rad + 0.5 - d);
          const k = yy * w + xx; if (c > cov[k]) { cov[k] = c; lum[k] = l * (0.85 + 0.15 * t); }
        }
      }
    };
    line(0.5, 0, 0.5, 0.8, 1.6, 0.4);
    const n = short ? 140 : 110, L0 = short ? 0.12 : 0.26;
    for (let i = 0; i < n; i++) {
      const t = 0.08 + r() * 0.78, side = r() < 0.5 ? -1 : 1, ang = side * (0.35 + r() * 0.75), len = L0 * (0.7 + r() * 0.5) * (1 - t * 0.25);
      const bx = 0.5, by = t * 0.8 + 0.02;
      line(bx, by, bx + Math.sin(ang) * len, by + Math.cos(ang) * len, short ? 0.9 : 0.75, 0.6 + r() * 0.4);
    }
    for (let i = 0; i < 26; i++) { const ang = (r() - 0.5) * 1.6, len = L0 * (0.6 + r() * 0.5); line(0.5, 0.8, 0.5 + Math.sin(ang) * len, 0.8 + Math.cos(ang) * len * 0.8, 0.75, 0.65 + r() * 0.35); }
    for (let k = 0; k < w * h; k++) if (cov[k] > 0) data.set([lum[k] * 0.9 * 255, lum[k] * 255, lum[k] * 0.82 * 255, cov[k] * 255], k * 4);
    return { col: data, w, h };
  }
  let TEX = null;
  function textures() {
    if (TEX) return TEX;
    const ob = barkData('oak'), pb = barkData('pine');
    const mk = d => dataTex(d.col, d.w, d.h, false, true);
    TEX = {
      oakBark: { map: dataTex(ob.col, ob.w, ob.h, true, true), normalMap: dataTex(ob.nrm, ob.w, ob.h, true, false) },
      pineBark: { map: dataTex(pb.col, pb.w, pb.h, true, true), normalMap: dataTex(pb.nrm, pb.w, pb.h, true, false) },
      leaf: { map: mk(leafData(true, 3)) }, bushLeaf: { map: mk(leafData(false, 5)) },
      needle: { map: mk(needleData(false, 7)) }, scale: { map: mk(needleData(true, 9)) },
    };
    TEX.raw = { oakBark: ob, pineBark: pb }; // for tools that want the pixels
    return TEX;
  }

  // ---------- geometry building
  class Build {
    constructor() { this.p = []; this.n = []; this.uv = []; this.c = []; this.i = []; }
    v(p, n, u, v, c) { this.p.push(p.x, p.y, p.z); this.n.push(n.x, n.y, n.z); this.uv.push(u, v); this.c.push(c.r, c.g, c.b); return this.p.length / 3 - 1; }
    tri(a, b, c) { this.i.push(a, b, c); }
    geo() {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
      g.setIndex(this.i); g.computeBoundingSphere(); g.computeBoundingBox(); return g;
    }
  }
  const perp = d => { const a = Math.abs(d.y) < 0.9 ? new V(0, 1, 0) : new V(1, 0, 0); return new V().crossVectors(d, a).normalize(); };
  // a tube along pts [{p, r}], with bark uvs and a colour per ring
  function tube(b, pts, sides, colAt, lumpy) {
    const r0 = pts[0].r, rep = Math.max(1, Math.round(r0 * 9)), circ = 2 * Math.PI * r0 / rep;
    let nrm = null, len = 0; const rings = [];
    for (let i = 0; i < pts.length; i++) {
      const prev = pts[Math.max(0, i - 1)].p, next = pts[Math.min(pts.length - 1, i + 1)].p, t = new V().subVectors(next, prev).normalize();
      if (!nrm) nrm = perp(t); else { nrm.addScaledVector(t, -nrm.dot(t)).normalize(); }
      const bin = new V().crossVectors(t, nrm);
      if (i) len += pts[i].p.distanceTo(pts[i - 1].p);
      const ring = [], c = colAt(i / (pts.length - 1), pts[i].p);
      for (let k = 0; k <= sides; k++) {
        const a = k / sides * Math.PI * 2, dir = nrm.clone().multiplyScalar(Math.cos(a)).addScaledVector(bin, Math.sin(a));
        const rr = pts[i].r * (lumpy ? lumpy(a, pts[i].p.y) : 1);
        ring.push(b.v(pts[i].p.clone().addScaledVector(dir, rr), dir, k / sides * rep, len / (circ * 2), c));
      }
      rings.push(ring);
    }
    for (let i = 0; i < rings.length - 1; i++) for (let k = 0; k < sides; k++) {
      const a = rings[i][k], bb = rings[i][k + 1], c = rings[i + 1][k], d = rings[i + 1][k + 1];
      b.tri(a, bb, c); b.tri(bb, d, c);
    }
    // close the end so thick branches look solid when you look into them
    const last = pts[pts.length - 1], lr = rings[rings.length - 1];
    if (last.r > 0.02) { const prev = pts[pts.length - 2].p, t = new V().subVectors(last.p, prev).normalize();
      const mid = b.v(last.p.clone().addScaledVector(t, last.r * 0.3), t, 0.5, len / (circ * 2), colAt(1, last.p));
      for (let k = 0; k < sides; k++) b.tri(lr[k], lr[k + 1], mid); }
  }
  // a direction tilted `theta` away from d, turned `phi` around it, then nudged up or down
  function spread(d, theta, phi, up) {
    const a = perp(d), bb = new V().crossVectors(d, a);
    const v = d.clone().multiplyScalar(Math.cos(theta)).addScaledVector(a, Math.sin(theta) * Math.cos(phi)).addScaledVector(bb, Math.sin(theta) * Math.sin(phi));
    v.y += up; return v.normalize();
  }
  // grows one branch, returns its points; pts carry position, radius and direction
  function branch(r, p0, dir, len, r0, taper, segs, wiggle, upBias) {
    const pts = []; let p = p0.clone(), d = dir.clone().normalize();
    for (let i = 0; i <= segs; i++) {
      const t = i / segs; pts.push({ p: p.clone(), r: r0 * lerp(1, taper, t), d: d.clone() });
      d.add(new V((r() - .5) * wiggle, upBias + (r() - .5) * wiggle * 0.6, (r() - .5) * wiggle)).normalize();
      p.addScaledVector(d, len / segs);
    }
    return pts;
  }
  const at = (pts, t) => { const f = t * (pts.length - 1), i = Math.min(pts.length - 2, Math.floor(f)), k = f - i;
    return { p: pts[i].p.clone().lerp(pts[i + 1].p, k), r: lerp(pts[i].r, pts[i + 1].r, k), d: pts[i].d.clone().lerp(pts[i + 1].d, k).normalize() }; };

  // a foliage card: base at p, growing along `dir`, folded a little down its middle (4 triangles)
  function card(b, p, dir, roll, w, h, col, ctr, R, out) {
    const up = dir.clone().normalize(), side = perp(up).applyAxisAngle(up, roll), face = new V().crossVectors(side, up);
    const toOut = p.clone().sub(ctr); if (face.dot(toOut) < 0) { face.negate(); side.negate(); } // front faces away from the crown's middle
    const sph = toOut.clone().normalize(), n = face.clone().lerp(sph, 0.7).normalize(), fold = face.clone().multiplyScalar(w * 0.12);
    const d = clamp(toOut.length() / R), ao = 0.5 + 0.5 * sstep(0.15, 0.95, d) + 0.12 * clamp(toOut.y / R);
    const c = col.clone().multiplyScalar(Math.min(1.15, ao));
    const P = (s, t, f) => p.clone().addScaledVector(side, s * w * 0.5).addScaledVector(up, t * h).add(f ? fold : new V());
    const v0 = b.v(P(-1, 0), n, 0, 0, c), v1 = b.v(P(0, 0, 1), n, 0.5, 0, c), v2 = b.v(P(1, 0), n, 1, 0, c);
    const v3 = b.v(P(-1, 1), n, 0, 1, c), v4 = b.v(P(0, 1, 1), n, 0.5, 1, c), v5 = b.v(P(1, 1), n, 1, 1, c);
    b.tri(v0, v1, v3); b.tri(v1, v4, v3); b.tri(v1, v2, v4); b.tri(v2, v5, v4);
  }
  // crossed cards for needles: two cards at right angles along the twig
  function cross(b, p, dir, roll, w, h, col, ctr, R) { card(b, p, dir, roll, w, h, col, ctr, R); card(b, p, dir, roll + Math.PI / 2, w, h, col, ctr, R); }

  const SEASON = {
    summer: { leaf: [0x6b8a34, 0x5a7d2c, 0x7f9a3c], bush: [0x5f8a3a, 0x6f9440, 0x547a30], needle: [0x4f6a34, 0x46622e], scale: [0x4d6b58, 0x587560], spruce: [0x3f6032, 0x37572c, 0x456a36, 0x324e28] },
    autumn: { leaf: [0xc8762a, 0xb4521e, 0xd9a43c, 0x8f4a1c], bush: [0xb8402a, 0xd07a2c, 0x9a3a24], needle: [0x55693a, 0x4d6534], scale: [0x5a6b50, 0x66745a] },
    dry:    { leaf: [0x8f8f45, 0x9c8a40, 0x7c8040], bush: [0x8a8a48, 0x9a8c4c], needle: [0x6a7240, 0x5f6a3c], scale: [0x6c7458, 0x78805e] },
  };
  const pick = (r, list, vary = 0.12) => { const c = new C(list[Math.floor(r() * list.length)]); const k = 1 + (r() - .5) * vary * 2; return c.multiplyScalar(k); };
  const wrap = (wood, leaves) => ({ wood: wood.geo(), leaves: leaves.geo() });

  // ---------- oak: ~10 m, short thick trunk with root flare splitting into wide spreading limbs
  function oak(seed = 1, season = 'summer', opt = {}) {
    const r = rng(seed * 31 + 7), S = SEASON[season] || SEASON.summer, light = !!opt.light, wood = new Build(), leaves = new Build();
    const barkCol = (t, p) => new C(0.62, 0.56, 0.5).multiplyScalar(0.55 + 0.45 * sstep(0, 1.2, p.y));
    const twigCol = () => new C(0.5, 0.42, 0.34);
    const H = 4.2 + r() * 0.8, trunk = branch(r, new V(), new V((r() - .5) * 0.12, 1, (r() - .5) * 0.12), H, 0.48, 0.66, 7, 0.05, 0.01);
    const roots = 5 + Math.floor(r() * 3), ph = r() * 6;
    tube(wood, trunk, light ? 8 : 12, barkCol, (a, y) => 1 + Math.max(0, 0.9 - y) * (0.5 + 0.7 * Math.pow(Math.max(0, Math.cos(a * roots + ph)), 3)));
    const tips = [], twigs = [];
    const nL = 5 + Math.floor(r() * 2);
    for (let i = 0; i < nL; i++) {
      const t = i < 2 ? 0.55 + r() * 0.15 : 0.82 + r() * 0.18, base = at(trunk, t), phi = i * 2.4 + r() * 0.6;
      const dir = spread(base.d, 0.85 + r() * 0.4, phi, 0.02), len = 3.6 + r() * 1.4;
      const limb = branch(r, base.p, dir, len, base.r * 0.72, 0.4, 5, 0.14, 0.03);
      tube(wood, limb, light ? 6 : 8, barkCol);
      const n2 = light ? 4 : 6 + Math.floor(r() * 2);
      for (let j = 0; j < n2; j++) {
        const t2 = 0.25 + (j / n2) * 0.75, b2 = at(limb, t2), d2 = spread(b2.d, 0.6 + r() * 0.5, r() * 6.28, 0.1), l2 = (1.9 + r() * 0.9) * (1 - t2 * 0.3);
        const br = branch(r, b2.p, d2, l2, b2.r * 0.62, 0.4, 3, 0.18, 0.03);
        tube(wood, br, light ? 3 : 5, barkCol);
        if (light) { twigs.push(br); continue; }
        const n3 = 4 + Math.floor(r() * 3);
        for (let k = 0; k < n3; k++) {
          const t3 = 0.3 + (k / n3) * 0.7, b3 = at(br, t3), d3 = spread(b3.d, 0.5 + r() * 0.5, r() * 6.28, 0.1);
          const tw = branch(r, b3.p, d3, 0.8 + r() * 0.5, Math.max(0.014, b3.r * 0.6), 0.45, 2, 0.2, 0.03);
          tube(wood, tw, 3, twigCol); twigs.push(tw);
        }
      }
      tips.push(limb[limb.length - 1].p);
    }
    // crown middle for shading the leaves
    const all = twigs.flatMap(tw => [tw[tw.length - 1].p]), ctr = all.reduce((s, p) => s.add(p), new V()).multiplyScalar(1 / all.length);
    const R = Math.max(...all.map(p => p.distanceTo(ctr))) + 0.8;
    for (const tw of twigs) {
      const nC = light ? 7 : 6;
      for (let k = 0; k < nC; k++) {
        const t = k === nC - 1 ? 1 : 0.35 + r() * 0.6, b3 = at(tw, t), dir = spread(b3.d, k === nC - 1 ? r() * 0.3 : 0.7 + r() * 0.6, r() * 6.28, 0.25);
        const s = (light ? 1.4 : 0.72) * (0.8 + r() * 0.4);
        card(leaves, b3.p, dir, r() * 6.28, s * 0.9, s, pick(r, S.leaf), ctr, R);
      }
    }
    return { ...wrap(wood, leaves), foliage: 'leaf', bark: 'oakBark', height: ctr.y + R * 0.8 };
  }

  // ---------- Scots pine: ~14 m, tall bare trunk, orange flaky bark up high, clumpy flat-topped crown
  function pine(seed = 1, season = 'summer', opt = {}) {
    const r = rng(seed * 57 + 3), S = SEASON[season] || SEASON.summer, light = !!opt.light, wood = new Build(), leaves = new Build();
    const H = 12 + r() * 2.5;
    const barkCol = (t, p) => { const k = sstep(H * 0.35, H * 0.7, p.y); return new C(0.48, 0.42, 0.38).lerp(new C(1.1, 0.62, 0.4), k).multiplyScalar(0.6 + 0.4 * sstep(0, 1, p.y)); };
    const trunk = branch(r, new V(), new V((r() - .5) * 0.08, 1, (r() - .5) * 0.08), H, 0.38, 0.2, 10, 0.035, 0.008);
    const roots = 4 + Math.floor(r() * 2), ph = r() * 6;
    tube(wood, trunk, light ? 7 : 10, barkCol, (a, y) => 1 + Math.max(0, 0.6 - y) * (0.4 + 0.5 * Math.pow(Math.max(0, Math.cos(a * roots + ph)), 3)));
    // dead stubs lower down
    for (let i = 0; i < (light ? 0 : 4); i++) { const b = at(trunk, 0.18 + r() * 0.3); tube(wood, branch(r, b.p, spread(b.d, 1.3 + r() * 0.3, r() * 6.28, -0.1), 0.3 + r() * 0.5, 0.05, 0.3, 1, 0, 0), 4, barkCol); }
    const twigs = [], n1 = 12 + Math.floor(r() * 5);
    for (let i = 0; i < n1; i++) {
      const f = i / (n1 - 1), t = 0.5 + f * 0.48, b = at(trunk, t);
      const dir = spread(b.d, lerp(1.45, 0.7, f) + (r() - .5) * 0.25, i * 2.39996 + r() * 0.4, 0.04), len = lerp(3.4, 0.9, f) * (0.8 + r() * 0.4);
      const limb = branch(r, b.p, dir, len, Math.max(0.035, b.r * 0.5), 0.35, 4, 0.12, 0.035);
      tube(wood, limb, light ? 4 : 6, barkCol); twigs.push(limb);
      const n2 = light ? 3 : 6 + Math.floor(r() * 3);
      for (let j = 0; j < n2; j++) {
        const t2 = 0.35 + (j / n2) * 0.6, b2 = at(limb, t2);
        const br = branch(r, b2.p, spread(b2.d, 0.6 + r() * 0.5, r() * 6.28, 0.18), (0.8 + r() * 0.6) * (1 - t2 * 0.3), Math.max(0.016, b2.r * 0.6), 0.45, 2, 0.18, 0.05);
        tube(wood, br, 3, barkCol); twigs.push(br);
      }
    }
    const all = twigs.map(tw => tw[tw.length - 1].p), ctr = all.reduce((s, p) => s.add(p), new V()).multiplyScalar(1 / all.length);
    const R = Math.max(...all.map(p => p.distanceTo(ctr))) + 0.6;
    for (const tw of twigs) {
      const n = light ? 2 : 4;
      for (let k = 0; k < n; k++) {
        const t = 0.3 + (k / n) * 0.7, b = at(tw, t), s = (light ? 1.6 : 1.15) * (0.85 + r() * 0.3);
        cross(leaves, b.p, spread(b.d, 0.2 + r() * 0.3, r() * 6.28, 0.12), r() * 6.28, s * 0.75, s, pick(r, S.needle, 0.1), ctr, R);
      }
    }
    return { ...wrap(wood, leaves), foliage: 'needle', bark: 'pineBark', height: H + 1 };
  }

  // ---------- spruce: ~17 m, a straight trunk and a narrow cone of drooping branches in whorls almost to the ground,
  // each branch lined with flat sprays of needles that turn up at the tips. The full tree has a spray every 40 cm or so
  // along every branch; the light one far fewer, bigger sprays on every other whorl.
  function spruce(seed = 1, season = 'summer', opt = {}) {
    const r = rng(seed * 91 + 17), S = SEASON[season] || SEASON.summer, light = !!opt.light, wood = new Build(), leaves = new Build();
    const H = 16 + r() * 3.5, cb = H * (0.06 + r() * 0.06), W0 = H * (0.21 + r() * 0.04); // height, where the crown starts, its half-width at the bottom
    const barkCol = (t, p) => new C(0.36, 0.3, 0.26).multiplyScalar(0.75 + 0.35 * sstep(0, H, p.y));
    const trunk = branch(r, new V(), new V((r() - .5) * 0.03, 1, (r() - .5) * 0.03), H, 0.34, 0.06, 12, 0.012, 0.004);
    tube(wood, trunk, light ? 5 : 8, barkCol, (a, y) => 1 + Math.max(0, 0.5 - y) * 0.5 * Math.pow(Math.max(0, Math.cos(a * 5)), 3));
    const ctr = new V(0, H * 0.42, 0), R = Math.max(W0, H * 0.55), col = S.spruce || S.needle;
    const spray = (p, d, w, h) => {
      // a flat spray lying along the branch (its face up), and a narrower one standing on edge so it shows from the side
      const c = pick(r, col, 0.14); card(leaves, p, d, Math.PI / 2 + (r() - .5) * 0.5, w * 1.7, h, c, ctr, R);
      if (!light || r() < 0.5) card(leaves, p, d, (r() - .5) * 0.6, w * 1.0, h * 0.9, c.clone().multiplyScalar(0.88), ctr, R);
    };
    const step = light ? 1.2 : 0.65;
    let wi = 0;
    for (let y = cb; y < H - 0.5; y += step * (0.85 + r() * 0.3), wi++) {
      const f = (y - cb) / (H - cb), reach = W0 * Math.pow(1 - f, 0.95) + 0.35, nb = light ? 5 : 5 + Math.floor(r() * 2), ph = r() * 6.28;
      const b0 = at(trunk, y / H);
      for (let k = 0; k < nb; k++) {
        const a = ph + k / nb * 6.28 + (r() - .5) * 0.4, droop = lerp(0.55, 0.05, f) + (r() - .5) * 0.15;
        const dir = new V(Math.cos(a), -droop, Math.sin(a)).normalize(), len = reach * (0.8 + r() * 0.35);
        const limb = branch(r, b0.p, dir, len, Math.max(0.02, b0.r * 0.28), 0.25, 4, 0.06, 0.07); // sags, then turns up at the tip
        if (!light && f < 0.6) tube(wood, limb, 3, barkCol);
        // sprays along it: bigger near the trunk, tipped upwards at the end
        const n = Math.max(1, Math.round(len / step));
        for (let j = 0; j < n; j++) {
          const t = (j + 0.5) / n, b = at(limb, t), sz = (light ? 2.0 : 1.0) * lerp(1.15, 0.8, t) * (0.85 + r() * 0.3) * lerp(1, 0.7, f);
          const d = b.d.clone(); d.y += 0.1 + t * 0.25; d.normalize();
          spray(b.p.clone().addScaledVector(b.d, -sz * 0.35), d, sz * 0.9, sz);
          if (t > 0.2 && (!light || j % 2)) for (const sg of [(j % 2) * 2 - 1]) { const side = new V().crossVectors(b.d, new V(0, 1, 0)).normalize().multiplyScalar(sg); spray(b.p, d.clone().lerp(side, 0.6).normalize(), sz * 0.75, sz * 0.85); }
        }
      }
    }
    // the leader at the top
    for (let k = 0; k < (light ? 2 : 5); k++) { const b = at(trunk, 0.9 + k * 0.02); card(leaves, b.p, new V((r() - .5) * 0.3, 1, (r() - .5) * 0.3).normalize(), k * 1.1, 0.5, 1.2, pick(r, col, 0.1), ctr, R); }
    return { ...wrap(wood, leaves), foliage: 'needle', bark: 'pineBark', height: H };
  }

  // ---------- leafy bush: ~1.6 m, many arching stems from the ground (hazel / dogwood)
  function bush(seed = 1, season = 'summer', opt = {}) {
    const r = rng(seed * 13 + 5), S = SEASON[season] || SEASON.summer, light = !!opt.light, wood = new Build(), leaves = new Build();
    const stemCol = (t, p) => new C(0.55, 0.42, 0.34).multiplyScalar(0.6 + 0.4 * t);
    const twigs = [], n = 10 + Math.floor(r() * 4);
    for (let i = 0; i < n; i++) {
      const a = r() * 6.28, d0 = r() * 0.22, base = new V(Math.cos(a) * d0, 0, Math.sin(a) * d0);
      const stem = branch(r, base, spread(new V(0, 1, 0), 0.2 + r() * 0.6, a, 0), 1.2 + r() * 0.6, 0.024, 0.4, 4, 0.12, -0.02);
      tube(wood, stem, light ? 3 : 4, stemCol); twigs.push(stem);
      for (let j = 0; j < (light ? 1 : 3); j++) { const b = at(stem, 0.35 + j * 0.2 + r() * 0.1);
        const tw = branch(r, b.p, spread(b.d, 0.6 + r() * 0.4, r() * 6.28, 0.1), 0.35 + r() * 0.3, 0.013, 0.5, 2, 0.2, 0.02); tube(wood, tw, 3, stemCol); twigs.push(tw); }
    }
    const all = twigs.map(tw => tw[tw.length - 1].p), ctr = all.reduce((s, p) => s.add(p), new V()).multiplyScalar(1 / all.length);
    ctr.y *= 0.7; const R = Math.max(...all.map(p => p.distanceTo(ctr))) + 0.3;
    for (const tw of twigs) {
      const m = light ? 3 : 4;
      for (let k = 0; k < m; k++) { const t = 0.3 + (k / m) * 0.7, b = at(tw, t), s = (light ? 0.6 : 0.42) * (0.8 + r() * 0.4);
        card(leaves, b.p, spread(b.d, 0.6 + r() * 0.6, r() * 6.28, 0.2), r() * 6.28, s * 0.85, s, pick(r, S.bush), ctr, R); }
    }
    return { ...wrap(wood, leaves), foliage: 'bushLeaf', bark: 'oakBark', height: 1.7 };
  }

  // ---------- juniper scrub: ~1.3 m, dense upright stems of short blue-green needles
  function scrub(seed = 1, season = 'summer', opt = {}) {
    const r = rng(seed * 19 + 11), S = SEASON[season] || SEASON.summer, light = !!opt.light, wood = new Build(), leaves = new Build();
    const stemCol = () => new C(0.5, 0.4, 0.34);
    const twigs = [], n = 18 + Math.floor(r() * 6);
    for (let i = 0; i < n; i++) {
      const a = r() * 6.28, d0 = Math.sqrt(r()) * 0.35, base = new V(Math.cos(a) * d0, 0, Math.sin(a) * d0);
      const stem = branch(r, base, spread(new V(0, 1, 0), 0.1 + d0 * 1.3 + r() * 0.3, a, 0), 0.7 + r() * 0.6 - d0 * 0.4, 0.018, 0.45, 3, 0.1, 0.015);
      tube(wood, stem, 3, stemCol); twigs.push(stem);
      if (!light) for (let j = 0; j < 2; j++) { const b = at(stem, 0.4 + j * 0.25);
        const tw = branch(r, b.p, spread(b.d, 0.5 + r() * 0.4, r() * 6.28, 0.1), 0.25 + r() * 0.2, 0.01, 0.5, 1, 0.3, 0.02); tube(wood, tw, 3, stemCol); twigs.push(tw); }
    }
    const all = twigs.map(tw => tw[tw.length - 1].p), ctr = all.reduce((s, p) => s.add(p), new V()).multiplyScalar(1 / all.length);
    ctr.y *= 0.6; const R = Math.max(...all.map(p => p.distanceTo(ctr))) + 0.25;
    for (const tw of twigs) {
      const m = light ? 2 : 4;
      for (let k = 0; k < m; k++) { const t = 0.08 + (k / m) * 0.92, b = at(tw, t), s = (light ? 0.7 : 0.5) * (0.8 + r() * 0.4);
        cross(leaves, b.p, spread(b.d, 0.15 + r() * 0.3, r() * 6.28, 0.1), r() * 6.28, s * 0.7, s, pick(r, S.scale, 0.08), ctr, R); }
    }
    return { ...wrap(wood, leaves), foliage: 'scale', bark: 'oakBark', height: 1.4 };
  }

  return { oak, pine, spruce, bush, scrub, textures, seasons: Object.keys(SEASON) };
}
