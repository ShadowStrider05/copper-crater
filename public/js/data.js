// Weapons, attachments and equipment. Pure data + bullet physics helpers.
export const G = 9.81;

// pen = how much wood (m) the round can punch through; armor = how hard it is on plates
export const CAL = {
  '5.56':  { v0: 910, drag: 0.00105, dmg: 34, pen: 0.22, armor: 1.0, loud: 1.0, tracer: 0xffb070 },
  '7.62':  { v0: 830, drag: 0.00085, dmg: 50, pen: 0.36, armor: 1.4, loud: 1.25, tracer: 0xff9a50 },
  '.338':  { v0: 880, drag: 0.00060, dmg: 115, pen: 0.55, armor: 2.2, loud: 1.6, tracer: 0xffc080, heavy: true },
  '.45':   { v0: 290, drag: 0.00190, dmg: 30, pen: 0.08, armor: 0.5, loud: 0.8, tracer: 0xffd090 },
  '9mm':   { v0: 370, drag: 0.00180, dmg: 26, pen: 0.08, armor: 0.5, loud: 0.75, tracer: 0xffd090 },
  '12g':   { v0: 410, drag: 0.00500, dmg: 15, pen: 0.04, armor: 0.25, loud: 1.2, tracer: 0xffd090, pellets: 9, spread: 0.028 },
  '5.45':  { v0: 880, drag: 0.00110, dmg: 32, pen: 0.2, armor: 0.95, loud: 1.0, tracer: 0x9aff70 },
  '5.7':   { v0: 715, drag: 0.00150, dmg: 25, pen: 0.15, armor: 0.9, loud: 0.85, tracer: 0xffd090 },
  '.50':   { v0: 850, drag: 0.00048, dmg: 210, pen: 1.2, armor: 3.5, loud: 2.0, tracer: 0xffb060, heavy: true },
  '7.62x39': { v0: 715, drag: 0.00130, dmg: 44, pen: 0.26, armor: 1.15, loud: 1.1, tracer: 0x9aff70 },
  '.50 AE': { v0: 470, drag: 0.00160, dmg: 62, pen: 0.14, armor: 0.8, loud: 1.3, tracer: 0xffd090 },
  '.357':  { v0: 430, drag: 0.00170, dmg: 46, pen: 0.1, armor: 0.6, loud: 1.0, tracer: 0xffd090 },
  'rocket': { v0: 115, drag: 0, dmg: 0, pen: 0, armor: 0, loud: 1.6, rocket: true, blast: { r: 7.5, dmg: 330 } },
  '40mm':  { v0: 76, drag: 0, dmg: 0, pen: 0, armor: 0, loud: 0.5, grenade: true, blast: { r: 5, dmg: 170 } },
};

// model: parameters for the procedural gun model
export const WEAPONS = {
  k7: { name: 'M4A1 Carbine', cls: 'Assault rifle', cal: '5.56', rpm: 780, modes: ['auto', 'semi'], mag: 30, reserve: 180,
    reload: 2.4, reloadEmpty: 2.9, kick: 0.0095, kickX: 0.0038, hip: 0.026, moa: 1.6, ads: 0.24, weight: 1, falloff: [60, 300, 0.7],
    slots: { optic: ['iron', 'dot', 'holo', 'x3', 'scope'], muzzle: ['none', 'comp', 'flash', 'supp'], under: ['none', 'vgrip', 'agrip', 'bipod'], mag: ['std', 'ext', 'fast'] },
    def: { optic: 'dot', muzzle: 'flash', under: 'vgrip', mag: 'std' },
    model: { recv: 0.225, barrel: 0.065, guard: 0.3, stock: 'adjust', magType: 'curved', col: 'tan', guardType: 'mlok', detailed: true } },
  br: { name: 'SCAR-H', cls: 'Battle rifle', cal: '7.62', rpm: 600, modes: ['semi', 'auto'], mag: 20, reserve: 120,
    reload: 2.7, reloadEmpty: 3.2, kick: 0.019, kickX: 0.006, hip: 0.032, moa: 1.2, ads: 0.3, weight: 1.35, falloff: [100, 500, 0.75],
    slots: { optic: ['iron', 'dot', 'holo', 'x3', 'scope'], muzzle: ['none', 'comp', 'flash', 'supp'], under: ['none', 'vgrip', 'agrip', 'bipod'], mag: ['std', 'ext', 'fast'] },
    def: { optic: 'x3', muzzle: 'comp', under: 'none', mag: 'std' },
    model: { recv: 0.36, barrel: 0.34, guard: 0.32, stock: 'fixed', magType: 'straight', col: 'olive', guardType: 'quad' } },
  v45: { name: 'Vector .45', cls: 'SMG', cal: '.45', rpm: 880, modes: ['auto', 'semi'], mag: 30, reserve: 210,
    reload: 2.0, reloadEmpty: 2.4, kick: 0.0062, kickX: 0.0035, hip: 0.018, moa: 3.5, ads: 0.17, weight: 0.7, falloff: [25, 90, 0.5],
    slots: { optic: ['iron', 'dot', 'holo'], muzzle: ['none', 'comp', 'supp'], under: ['none', 'vgrip', 'agrip'], mag: ['std', 'ext', 'fast'] },
    def: { optic: 'holo', muzzle: 'none', under: 'agrip', mag: 'std' },
    model: { recv: 0.26, barrel: 0.1, guard: 0.14, stock: 'folding', magType: 'straight', col: 'black', guardType: 'short' } },
  r338: { name: 'AX338', cls: 'Bolt-action', cal: '.338', rpm: 45, bolt: 1.15, modes: ['bolt'], mag: 5, reserve: 30,
    reload: 3.2, reloadEmpty: 3.6, kick: 0.05, kickX: 0.008, hip: 0.05, moa: 0.5, ads: 0.36, weight: 1.5, falloff: [300, 900, 0.8],
    slots: { optic: ['iron', 'x3', 'scope'], muzzle: ['none', 'comp', 'supp'], under: ['none', 'bipod'], mag: ['std', 'ext'] },
    def: { optic: 'scope', muzzle: 'comp', under: 'bipod', mag: 'std' },
    model: { recv: 0.32, barrel: 0.5, guard: 0.3, stock: 'chassis', magType: 'box', col: 'olive', guardType: 'tube', boltHandle: true } },
  s12: { name: 'M590A1', cls: 'Shotgun', cal: '12g', rpm: 70, pump: 0.6, modes: ['pump'], mag: 7, reserve: 35, shellReload: 0.5,
    reload: 0.6, reloadEmpty: 0.6, kick: 0.038, kickX: 0.01, hip: 0.02, moa: 6, ads: 0.24, weight: 1.1, falloff: [10, 45, 0.15],
    slots: { optic: ['iron', 'dot', 'holo'], muzzle: ['none'], under: ['none', 'vgrip'], mag: ['std'] },
    def: { optic: 'iron', muzzle: 'none', under: 'none', mag: 'std' },
    model: { recv: 0.3, barrel: 0.42, guard: 0.2, stock: 'fixed', magType: 'tube', col: 'black', guardType: 'pump' } },
  l249: { name: 'M249 SAW', cls: 'Light machine gun', cal: '5.56', rpm: 760, modes: ['auto'], mag: 100, reserve: 300,
    reload: 5.5, reloadEmpty: 6.0, kick: 0.009, kickX: 0.0055, hip: 0.04, moa: 2.2, ads: 0.4, weight: 1.9, falloff: [60, 300, 0.7],
    slots: { optic: ['iron', 'dot', 'holo', 'x3'], muzzle: ['none', 'comp', 'flash', 'supp'], under: ['bipod', 'none', 'vgrip'], mag: ['std'] },
    def: { optic: 'holo', muzzle: 'flash', under: 'bipod', mag: 'std' },
    model: { recv: 0.38, barrel: 0.34, guard: 0.22, stock: 'fixed', magType: 'drum', col: 'black', guardType: 'quad', carry: true } },
  kr74: { name: 'AK-74M', cls: 'Assault rifle', cal: '5.45', rpm: 650, modes: ['auto', 'semi'], mag: 30, reserve: 180,
    reload: 2.6, reloadEmpty: 3.1, kick: 0.0105, kickX: 0.0048, hip: 0.028, moa: 2.2, ads: 0.25, weight: 1.05, falloff: [60, 280, 0.7],
    slots: { optic: ['iron', 'dot', 'holo', 'x3'], muzzle: ['none', 'comp', 'supp'], under: ['none', 'vgrip', 'agrip'], mag: ['std', 'ext'] },
    def: { optic: 'iron', muzzle: 'comp', under: 'none', mag: 'std' },
    model: { recv: 0.3, barrel: 0.22, guard: 0.22, stock: 'fixed', magType: 'curved', col: 'black', guardType: 'wood' } },
  dmr: { name: 'M110 SASS', cls: 'Marksman rifle', cal: '7.62', rpm: 320, modes: ['semi'], mag: 20, reserve: 100,
    reload: 2.6, reloadEmpty: 3.0, kick: 0.017, kickX: 0.005, hip: 0.034, moa: 0.9, ads: 0.3, weight: 1.35, falloff: [150, 600, 0.8],
    slots: { optic: ['iron', 'dot', 'x3', 'scope'], muzzle: ['none', 'comp', 'flash', 'supp'], under: ['none', 'vgrip', 'bipod'], mag: ['std', 'ext'] },
    def: { optic: 'scope', muzzle: 'flash', under: 'bipod', mag: 'std' },
    model: { recv: 0.235, barrel: 0.13, guard: 0.38, stock: 'fixed', magType: 'straight', col: 'tan', guardType: 'mlok' } },
  r50: { name: 'M82A1', cls: 'Anti-materiel', cal: '.50', rpm: 50, bolt: 1.5, modes: ['bolt'], mag: 5, reserve: 20,
    reload: 3.8, reloadEmpty: 4.2, kick: 0.075, kickX: 0.012, hip: 0.07, moa: 0.8, ads: 0.5, weight: 2.6, falloff: [400, 1400, 0.8],
    slots: { optic: ['iron', 'x3', 'scope'], muzzle: ['comp', 'supp'], under: ['bipod', 'none'], mag: ['std'] },
    def: { optic: 'scope', muzzle: 'comp', under: 'bipod', mag: 'std' },
    model: { recv: 0.44, barrel: 0.72, guard: 0.36, stock: 'chassis', magType: 'box', col: 'olive', guardType: 'tube', boltHandle: true, big: true } },
  pdw: { name: 'P90', cls: 'SMG', cal: '5.7', rpm: 900, modes: ['auto', 'semi'], mag: 50, reserve: 200,
    reload: 2.5, reloadEmpty: 2.9, kick: 0.0048, kickX: 0.003, hip: 0.017, moa: 3, ads: 0.17, weight: 0.75, falloff: [30, 120, 0.55],
    slots: { optic: ['iron', 'dot', 'holo'], muzzle: ['none', 'flash', 'supp'], under: ['none', 'agrip'], mag: ['std'] },
    def: { optic: 'dot', muzzle: 'none', under: 'none', mag: 'std' },
    model: { recv: 0.28, barrel: 0.1, guard: 0.14, stock: 'folding', magType: 'straight', col: 'tan', guardType: 'short' } },
  s20: { name: 'M1014', cls: 'Shotgun', cal: '12g', rpm: 240, modes: ['semi'], mag: 8, reserve: 40,
    reload: 2.6, reloadEmpty: 3.0, kick: 0.04, kickX: 0.012, hip: 0.022, moa: 6, ads: 0.26, weight: 1.25, falloff: [10, 45, 0.15],
    slots: { optic: ['iron', 'dot', 'holo'], muzzle: ['none'], under: ['none', 'vgrip'], mag: ['std'] },
    def: { optic: 'holo', muzzle: 'none', under: 'vgrip', mag: 'std' },
    model: { recv: 0.3, barrel: 0.36, guard: 0.22, stock: 'adjust', magType: 'box', col: 'black', guardType: 'quad' } },
  l240: { name: 'M240B', cls: 'Machine gun', cal: '7.62', rpm: 650, modes: ['auto'], mag: 100, reserve: 200,
    reload: 6.5, reloadEmpty: 7.0, kick: 0.014, kickX: 0.008, hip: 0.05, moa: 2, ads: 0.45, weight: 2.4, falloff: [100, 500, 0.75],
    slots: { optic: ['iron', 'holo', 'x3'], muzzle: ['flash', 'comp', 'none'], under: ['bipod', 'none'], mag: ['std'] },
    def: { optic: 'iron', muzzle: 'flash', under: 'bipod', mag: 'std' },
    model: { recv: 0.42, barrel: 0.42, guard: 0.2, stock: 'fixed', magType: 'drum', col: 'olive', guardType: 'quad', carry: true } },
  rk7: { name: 'RPG-7 · PG-7V HEAT', cls: 'Launcher', note: 'Anti-armour. Kills a 4x4 in one hit; small blast to the sides (deadly within ~4 m, hurts to ~12 m)',
    warhead: { kind: 'heat', lethal: 4, r: 12, dmg: 260, veh: 980, vehMul: 0.8, big: 1.6, arm: 10 }, cal: 'rocket', rpm: 20, modes: ['single'], mag: 1, reserve: 2, launcher: true,
    reload: 3.6, reloadEmpty: 3.6, kick: 0.03, kickX: 0.004, hip: 0.03, moa: 6, ads: 0.4, weight: 1.6, falloff: [1, 2, 1],
    slots: { optic: ['iron', 'x3'], muzzle: ['none'], under: ['none'], mag: ['std'] }, def: { optic: 'iron', muzzle: 'none', under: 'none', mag: 'std' },
    model: { launcher: 'rocket', col: 'olive' } },
  rk7f: { name: 'RPG-7 · OG-7V Frag', cls: 'Launcher', cal: 'rocket', rpm: 20, modes: ['single'], mag: 1, reserve: 2, launcher: true, note: 'Anti-personnel. Shatters into fragments: deadly within ~10 m, wounds out to ~30 m. Weak against vehicles',
    warhead: { kind: 'frag', lethal: 10, r: 30, dmg: 260, veh: 220, vehMul: 0.45, big: 2, arm: 10 },
    reload: 3.6, reloadEmpty: 3.6, kick: 0.03, kickX: 0.004, hip: 0.03, moa: 6, ads: 0.4, weight: 1.5, falloff: [1, 2, 1],
    slots: { optic: ['iron', 'x3'], muzzle: ['none'], under: ['none'], mag: ['std'] }, def: { optic: 'iron', muzzle: 'none', under: 'none', mag: 'std' },
    model: { launcher: 'rocket', col: 'olive' } },
  rk7t: { name: 'RPG-7 · TBG-7V Thermobaric', cls: 'Launcher', cal: 'rocket', rpm: 20, modes: ['single'], mag: 1, reserve: 2, launcher: true, note: 'Bunker buster. A huge fireball: deadly within ~10 m in the open, everyone in the room indoors',
    warhead: { kind: 'tbx', lethal: 10, r: 20, dmg: 300, veh: 500, vehMul: 1.1, big: 2.8, arm: 10 },
    reload: 3.8, reloadEmpty: 3.8, kick: 0.035, kickX: 0.004, hip: 0.035, moa: 6, ads: 0.42, weight: 1.9, falloff: [1, 2, 1],
    slots: { optic: ['iron', 'x3'], muzzle: ['none'], under: ['none'], mag: ['std'] }, def: { optic: 'iron', muzzle: 'none', under: 'none', mag: 'std' },
    model: { launcher: 'rocket', col: 'olive' } },
  gl40: { name: 'M320 Grenade Launcher', cls: 'Launcher', cal: '40mm', rpm: 40, modes: ['single'], mag: 1, reserve: 8, launcher: true,
    reload: 2.2, reloadEmpty: 2.2, kick: 0.025, kickX: 0.004, hip: 0.03, moa: 8, ads: 0.25, weight: 0.9, falloff: [1, 2, 1],
    slots: { optic: ['iron'], muzzle: ['none'], under: ['none'], mag: ['std'] }, def: { optic: 'iron', muzzle: 'none', under: 'none', mag: 'std' },
    model: { launcher: 'gl', col: 'black' } },
  r357: { name: 'Model 686 .357', cls: 'Pistol', cal: '.357', rpm: 160, modes: ['semi'], mag: 6, reserve: 36, pistol: true,
    reload: 2.7, reloadEmpty: 2.7, kick: 0.024, kickX: 0.006, hip: 0.02, moa: 3, ads: 0.17, weight: 0.5, falloff: [25, 70, 0.6],
    slots: { optic: ['iron'], muzzle: ['none'], under: ['none'], mag: ['std'] }, def: { optic: 'iron', muzzle: 'none', under: 'none', mag: 'std' },
    model: { pistol: true, revolver: true, col: 'black' } },
  mp18: { name: 'Glock 18C', cls: 'Pistol', cal: '9mm', rpm: 1100, modes: ['auto', 'semi'], mag: 20, reserve: 80, pistol: true,
    reload: 1.8, reloadEmpty: 2.1, kick: 0.009, kickX: 0.006, hip: 0.03, moa: 5, ads: 0.15, weight: 0.45, falloff: [15, 50, 0.6],
    slots: { optic: ['iron', 'dot'], muzzle: ['none', 'supp'], under: ['none'], mag: ['std', 'ext'] }, def: { optic: 'iron', muzzle: 'none', under: 'none', mag: 'std' },
    model: { pistol: true, col: 'black' } },
  p9: { name: 'M9 Pistol', cls: 'Pistol', cal: '9mm', rpm: 420, modes: ['semi'], mag: 15, reserve: 60, pistol: true,
    reload: 1.6, reloadEmpty: 1.9, kick: 0.012, kickX: 0.005, hip: 0.02, moa: 4, ads: 0.15, weight: 0.4, falloff: [20, 60, 0.6],
    slots: { optic: ['iron', 'dot'], muzzle: ['none', 'supp'], under: ['none'], mag: ['std', 'ext'] },
    def: { optic: 'iron', muzzle: 'none', under: 'none', mag: 'std' },
    model: { pistol: true, col: 'black' } },
  // ---- added in step 9
  ak47: { name: 'AKM', cls: 'Assault rifle', cal: '7.62x39', rpm: 600, modes: ['auto', 'semi'], mag: 30, reserve: 180,
    reload: 2.6, reloadEmpty: 3.1, kick: 0.0145, kickX: 0.0062, hip: 0.03, moa: 2.6, ads: 0.26, weight: 1.1, falloff: [50, 250, 0.7],
    slots: { optic: ['iron', 'dot', 'holo', 'x3'], muzzle: ['none', 'comp', 'supp'], under: ['none', 'vgrip', 'agrip'], mag: ['std', 'ext'] },
    def: { optic: 'iron', muzzle: 'comp', under: 'none', mag: 'std' },
    model: { recv: 0.3, barrel: 0.24, guard: 0.22, stock: 'fixed', magType: 'curved', col: 'wood', guardType: 'wood' } },
  hk416: { name: 'HK416 A5', cls: 'Assault rifle', cal: '5.56', rpm: 850, modes: ['auto', 'semi'], mag: 30, reserve: 180,
    reload: 2.3, reloadEmpty: 2.8, kick: 0.009, kickX: 0.0036, hip: 0.025, moa: 1.3, ads: 0.25, weight: 1.08, falloff: [60, 320, 0.7],
    slots: { optic: ['iron', 'dot', 'holo', 'x3', 'scope'], muzzle: ['none', 'comp', 'flash', 'supp'], under: ['none', 'vgrip', 'agrip', 'bipod'], mag: ['std', 'ext', 'fast'] },
    def: { optic: 'holo', muzzle: 'supp', under: 'agrip', mag: 'std' },
    model: { recv: 0.225, barrel: 0.075, guard: 0.3, stock: 'adjust', magType: 'curved', col: 'black', guardType: 'quad' } },
  mp5: { name: 'MP5A3', cls: 'SMG', cal: '9mm', rpm: 800, modes: ['auto', 'semi'], mag: 30, reserve: 210,
    reload: 2.2, reloadEmpty: 2.7, kick: 0.0045, kickX: 0.0028, hip: 0.016, moa: 3, ads: 0.16, weight: 0.65, falloff: [25, 80, 0.5],
    slots: { optic: ['iron', 'dot', 'holo'], muzzle: ['none', 'flash', 'supp'], under: ['none', 'vgrip', 'agrip'], mag: ['std', 'ext'] },
    def: { optic: 'iron', muzzle: 'none', under: 'none', mag: 'std' },
    model: { recv: 0.27, barrel: 0.12, guard: 0.16, stock: 'adjust', magType: 'curved', col: 'black', guardType: 'short' } },
  rpk: { name: 'RPK-74M', cls: 'Light machine gun', cal: '5.45', rpm: 650, modes: ['auto', 'semi'], mag: 45, reserve: 225,
    reload: 3.0, reloadEmpty: 3.5, kick: 0.0085, kickX: 0.0045, hip: 0.034, moa: 1.9, ads: 0.33, weight: 1.45, falloff: [70, 320, 0.7],
    slots: { optic: ['iron', 'dot', 'holo', 'x3'], muzzle: ['none', 'comp', 'flash'], under: ['bipod', 'none', 'vgrip'], mag: ['std', 'ext'] },
    def: { optic: 'iron', muzzle: 'comp', under: 'bipod', mag: 'std' },
    model: { recv: 0.32, barrel: 0.34, guard: 0.22, stock: 'fixed', magType: 'curved', col: 'black', guardType: 'wood' } },
  pkm: { name: 'PKM', cls: 'Machine gun', cal: '7.62', rpm: 650, modes: ['auto'], mag: 100, reserve: 200,
    reload: 6.2, reloadEmpty: 6.8, kick: 0.0135, kickX: 0.0078, hip: 0.05, moa: 2.1, ads: 0.44, weight: 2.2, falloff: [100, 500, 0.75],
    slots: { optic: ['iron', 'holo', 'x3'], muzzle: ['flash', 'none'], under: ['bipod', 'none'], mag: ['std'] },
    def: { optic: 'iron', muzzle: 'flash', under: 'bipod', mag: 'std' },
    model: { recv: 0.4, barrel: 0.44, guard: 0.18, stock: 'fixed', magType: 'drum', col: 'black', guardType: 'quad', carry: true } },
  svd: { name: 'SVD Dragunov', cls: 'Marksman rifle', cal: '7.62', rpm: 300, modes: ['semi'], mag: 10, reserve: 60,
    reload: 2.7, reloadEmpty: 3.1, kick: 0.019, kickX: 0.005, hip: 0.036, moa: 1.2, ads: 0.31, weight: 1.3, falloff: [150, 600, 0.8],
    slots: { optic: ['iron', 'x3', 'scope'], muzzle: ['none', 'flash', 'supp'], under: ['none', 'bipod'], mag: ['std'] },
    def: { optic: 'scope', muzzle: 'flash', under: 'none', mag: 'std' },
    model: { recv: 0.33, barrel: 0.48, guard: 0.3, stock: 'fixed', magType: 'straight', col: 'wood', guardType: 'wood' } },
  m24: { name: 'M24 SWS', cls: 'Bolt-action', cal: '7.62', rpm: 50, bolt: 1.0, modes: ['bolt'], mag: 5, reserve: 40,
    reload: 3.0, reloadEmpty: 3.4, kick: 0.03, kickX: 0.006, hip: 0.045, moa: 0.6, ads: 0.33, weight: 1.35, falloff: [250, 800, 0.8],
    slots: { optic: ['iron', 'x3', 'scope'], muzzle: ['none', 'comp', 'supp'], under: ['none', 'bipod'], mag: ['std'] },
    def: { optic: 'scope', muzzle: 'none', under: 'bipod', mag: 'std' },
    model: { recv: 0.32, barrel: 0.48, guard: 0.3, stock: 'fixed', magType: 'box', col: 'olive', guardType: 'tube', boltHandle: true } },
  cg84: { name: 'Carl Gustaf M4 · HEDP', cls: 'Launcher', cal: 'rocket', rpm: 20, modes: ['single'], mag: 1, reserve: 3, launcher: true, note: 'Recoilless rifle. Dual-purpose round: kills a 4x4 in one hit and has a bigger blast than the RPG HEAT (deadly within ~6 m, hurts to ~16 m)',
    warhead: { kind: 'heat', lethal: 6, r: 16, dmg: 300, veh: 950, vehMul: 0.9, big: 2.1, arm: 15 },
    reload: 3.2, reloadEmpty: 3.2, kick: 0.032, kickX: 0.004, hip: 0.032, moa: 5, ads: 0.42, weight: 1.6, falloff: [1, 2, 1],
    slots: { optic: ['iron', 'x3'], muzzle: ['none'], under: ['none'], mag: ['std'] }, def: { optic: 'x3', muzzle: 'none', under: 'none', mag: 'std' },
    model: { launcher: 'rocket', col: 'olive' } },
  deagle: { name: 'Desert Eagle .50', cls: 'Pistol', cal: '.50 AE', rpm: 150, modes: ['semi'], mag: 7, reserve: 35, pistol: true,
    reload: 2.0, reloadEmpty: 2.3, kick: 0.032, kickX: 0.008, hip: 0.026, moa: 3, ads: 0.18, weight: 0.6, falloff: [25, 70, 0.6],
    slots: { optic: ['iron', 'dot'], muzzle: ['none'], under: ['none'], mag: ['std'] }, def: { optic: 'iron', muzzle: 'none', under: 'none', mag: 'std' },
    model: { pistol: true, col: 'black' } },
};
export const PRIMARIES = ['k7', 'hk416', 'kr74', 'ak47', 'br', 'dmr', 'svd', 'v45', 'pdw', 'mp5', 'r338', 'm24', 'r50', 's12', 's20', 'l249', 'rpk', 'l240', 'pkm'];
export const LAUNCHERS = ['rk7', 'rk7f', 'rk7t', 'cg84', 'gl40'];
export const SECONDARIES = ['none', ...LAUNCHERS, ...PRIMARIES];
export const PISTOLS = ['p9', 'r357', 'mp18', 'deagle'];
// heavier kit slows you down a little
export function loadWeight(lo) { let w = 0; for (const id of [lo.primary, lo.secondary, lo.sidearm]) if (id && WEAPONS[id]) w += WEAPONS[id].weight; return w; }
export const weightMul = w => Math.max(0.78, Math.min(1, 1 - Math.max(0, w - 2.3) * 0.07));

// zoom: magnification; sightY: height of the sight line above the rail top; scoped: drawn as a full-screen scope
export const OPTICS = {
  iron:  { name: 'Iron sights', zoom: 1.15, sightY: 0.024 },
  dot:   { name: 'Red dot', zoom: 1.3, sightY: 0.03 },
  holo:  { name: 'Holographic', zoom: 1.3, sightY: 0.034 },
  x3:    { name: '3x prism', zoom: 3, sightY: 0.036, scoped: true, reticle: 'chevron', ads: 0.06 },
  scope: { name: 'Variable scope', zoom: 4, zmin: 2, zmax: 10, sightY: 0.042, scoped: true, reticle: 'mil', ads: 0.1 },
};
export const ZEROS = { iron: [50, 100, 200, 300], dot: [50, 100, 200, 300], holo: [50, 100, 200, 300], x3: [100, 200, 300, 400, 500], scope: [100, 200, 300, 400, 500, 600, 700, 800, 900, 1000, 1200, 1500] };

export const ATTACH = {
  muzzle: {
    none: { name: 'None' },
    comp: { name: 'Compensator', kick: 0.75, loud: 1.15, flash: 1.2, note: 'Less climb, louder' },
    flash: { name: 'Flash hider', flash: 0.35, note: 'Hides your muzzle flash' },
    supp: { name: 'Suppressor', kick: 0.88, loud: 0.33, flash: 0.1, v0: 0.97, ads: 0.03, note: 'Quiet and hard to locate, slower aim' },
  },
  under: {
    none: { name: 'None' },
    vgrip: { name: 'Vertical grip', kickX: 0.65, ads: 0.02, note: 'Steadier side to side' },
    agrip: { name: 'Angled grip', ads: -0.05, note: 'Faster aiming' },
    bipod: { name: 'Bipod', rest: true, ads: 0.03, note: 'Very steady when prone or resting on cover' },
  },
  mag: {
    std: { name: 'Standard' },
    ext: { name: 'Extended', mag: 1.5, reload: 1.15, ads: 0.03, note: 'More rounds, slower reload' },
    fast: { name: 'Fast mag', reload: 0.75, note: 'Quicker reloads' },
  },
};

// Stats of a weapon with its attachments.
export function build(id, att = {}) {
  const w = WEAPONS[id], a = { ...w.def, ...att };
  for (const k of Object.keys(w.slots)) if (!w.slots[k].includes(a[k])) a[k] = w.def[k];
  const c = CAL[w.cal], mz = ATTACH.muzzle[a.muzzle] || {}, un = ATTACH.under[a.under] || {}, mg = ATTACH.mag[a.mag] || {}, op = OPTICS[a.optic];
  return {
    id, def: w, att: a, cal: c, name: w.name,
    v0: c.v0 * (mz.v0 || 1), drag: c.drag, dmg: c.dmg, pen: c.pen,
    rpm: w.rpm, mag: Math.round(w.mag * (mg.mag || 1)), reserve: w.reserve,
    reload: w.reload * (mg.reload || 1), reloadEmpty: w.reloadEmpty * (mg.reload || 1),
    kick: w.kick * (mz.kick || 1), kickX: w.kickX * (mz.kick || 1) * (un.kickX || 1),
    hip: w.hip, moa: w.moa, ads: w.ads + (mz.ads || 0) + (un.ads || 0) + (mg.ads || 0) + (op.ads || 0),
    loud: c.loud * (mz.loud || 1), flash: (mz.flash ?? 1), rest: !!un.rest,
    optic: a.optic, weight: w.weight, falloff: w.falloff, launcher: !!w.launcher, blast: w.warhead ? { ...c.blast, ...w.warhead } : c.blast,
  };
}

export const EQUIP = {
  frag: { name: 'Frag grenade', key: 'G', max: 2 },
  smoke: { name: 'Smoke grenade', key: 'H', max: 1 },
  bandage: { name: 'Bandage', key: 'X', max: 3, time: 2.6 },
  medkit: { name: 'Medkit', key: 'V', max: 1, time: 5.5 },
  plate: { name: 'Armor plate', key: '4', max: 3, time: 2.2 },
};

export function stepBullet(b, dt, drag) {
  const sp = Math.hypot(b.vx, b.vy, b.vz), k = drag * sp;
  b.vx -= b.vx * k * dt; b.vz -= b.vz * k * dt; b.vy -= (b.vy * k + G) * dt;
  b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
}
// bore angle above the sight line so the bullet meets it at `range`
export function zeroAngle(range, sight, v0, drag) {
  let lo = -0.01, hi = 0.06;
  for (let it = 0; it < 36; it++) {
    const a = (lo + hi) / 2, b = { x: 0, y: -sight, z: 0, vx: v0 * Math.cos(a), vy: v0 * Math.sin(a), vz: 0 };
    let t = 0;
    while (b.x < range && t < 6) { const px = b.x, py = b.y; stepBullet(b, 1 / 1500, drag); t += 1 / 1500; if (b.x >= range) { b.y = py + (b.y - py) * (range - px) / (b.x - px); break; } }
    if (b.y > 0) hi = a; else lo = a;
  }
  return (lo + hi) / 2;
}
const zc = new Map();
export function zeroFor(range, sight, v0, drag) {
  const k = `${range}|${sight.toFixed(3)}|${v0.toFixed(0)}|${drag}`;
  let a = zc.get(k); if (a === undefined) zc.set(k, a = zeroAngle(range, sight, v0, drag));
  return a;
}
// damage at distance
export function dmgAt(w, d) {
  const [a, b, m] = w.falloff; if (d <= a) return w.dmg; if (d >= b) return w.dmg * m;
  return w.dmg * (1 - (1 - m) * (d - a) / (b - a));
}

export const NAMES = ['Vance', 'Ruiz', 'Okafor', 'Brandt', 'Halloran', 'Sato', 'Mireles', 'Kowal', 'Dunmore', 'Achebe', 'Lindqvist', 'Petrov', 'Haddad', 'Moreau', 'Tanaka', 'Quill', 'Barros', 'Nakai', 'Fenwick', 'Strand', 'Oduya', 'Varga', 'Castell', 'Reyes', 'Albrecht', 'Mbeki', 'Novak', 'Delacroix', 'Iwata', 'Kerr', 'Sandoval', 'Brennan', 'Volkov', 'Asante', 'Lund', 'Prieto', 'Hale', 'Osei', 'Marsh', 'Tavares'];
export const RANKS = ['Pvt', 'Cpl', 'Sgt', 'Spc', 'LCpl'];
export const TEAMS = {
  A: { name: 'Copper Squad', short: 'Copper', color: 0x4f8fd0, css: '#6aa8e8', uniform: 0x6b6a4a, vest: 0x4d5236, helmet: 0x5a5d3e },
  B: { name: 'Iron Front', short: 'Iron', color: 0xd0563e, css: '#ee7a5e', uniform: 0x6e6a62, vest: 0x3e3e3a, helmet: 0x55534c },
};
