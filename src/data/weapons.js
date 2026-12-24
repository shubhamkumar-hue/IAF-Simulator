// Kinematics are generic approximations for gameplay, not real missile performance.
// cda = drag area per kg; boost/sustain = [m/s2, seconds].
export const WEAPONS = {
  meteor: { name: 'METEOR', short: 'MTR', kind: 'radar', mass: 190, drag: 0.0011, cda: 4.6e-5, boost: [250, 3], sustain: [15, 42], gMax: 38, seekerRange: 15000, gimbal: 65, life: 110, fuze: 11, warhead: 0.95, loft: 14, cmResist: 0.8 },
  mica:   { name: 'MICA IR', short: 'MICA', kind: 'ir', mass: 112, drag: 0.0008, cda: 7e-5, boost: [185, 4.8], sustain: [0, 0], gMax: 45, seekerRange: 14000, gimbal: 60, life: 55, fuze: 9, warhead: 0.8, loft: 0, cmResist: 0.72 },
  astra:  { name: 'ASTRA', short: 'ASTRA', kind: 'radar', mass: 154, drag: 0.0009, cda: 5.6e-5, boost: [215, 4.6], sustain: [6, 14], gMax: 36, seekerRange: 14000, gimbal: 65, life: 90, fuze: 10, warhead: 0.88, loft: 12, cmResist: 0.72 },
  asraam: { name: 'ASRAAM', short: 'ASRM', kind: 'ir', mass: 88, drag: 0.0006, cda: 6.8e-5, boost: [235, 3.6], sustain: [0, 0], gMax: 46, seekerRange: 13000, gimbal: 65, life: 50, fuze: 8, warhead: 0.8, loft: 0, cmResist: 0.74 },
  micaem: { name: 'MICA RF', short: 'MICA-R', kind: 'radar', mass: 112, drag: 0.0008, cda: 6.8e-5, boost: [190, 4.8], sustain: [0, 0], gMax: 45, seekerRange: 12000, gimbal: 60, life: 70, fuze: 9, warhead: 0.8, loft: 8, cmResist: 0.7 },
  r77:    { name: 'ACTIVE BVR', short: 'A-BVR', kind: 'radar', mass: 175, drag: 0, cda: 6.4e-5, boost: [230, 4.6], sustain: [0, 0], gMax: 30, seekerRange: 13000, gimbal: 60, life: 75, fuze: 9, warhead: 0.5, loft: 8, cmResist: 0.35 },
  r73:    { name: 'IR WVR', short: 'IR', kind: 'ir', mass: 105, drag: 0, cda: 7.5e-5, boost: [190, 3.4], sustain: [0, 0], gMax: 38, seekerRange: 10000, gimbal: 50, life: 28, fuze: 8, warhead: 0.5, loft: 0, cmResist: 0.35 },
  // Air to ground. 'ag' weapons guide on a designated ground target; blast = lethal radius in metres. maxRange is from 9 km above the target at 250 m/s.
  lgb:    { name: 'LGB PAVEWAY II', short: 'LGB', kind: 'ag', guide: 'laser', mass: 450, drag: 0.0016, cda: 2.2e-5, boost: [0, 0], sustain: [0, 0], gMax: 4, seekerRange: 99e3, gimbal: 75, life: 120, fuze: 6, warhead: 1, loft: 0, cmResist: 1, blast: 45, maxRange: 11000, ground: true },
  agm:    { name: 'ASM KH-29 CLASS', short: 'ASM', kind: 'ag', guide: 'tv', mass: 690, drag: 0.0019, cda: 3.0e-5, boost: [95, 6], sustain: [0, 0], gMax: 12, seekerRange: 99e3, gimbal: 70, life: 60, fuze: 5, warhead: 1, loft: 0, cmResist: 1, blast: 30, maxRange: 14000, ground: true },
  // Enemy shoulder-launched IR SAM (Stinger / Anza class): short, fast, dangerous below about 3.5 km above the shooter
  manpad: { name: 'MANPADS', short: 'SAM', kind: 'ir', mass: 10, drag: 0, cda: 1.5e-4, boost: [330, 2.0], sustain: [0, 0], gMax: 22, seekerRange: 6500, gimbal: 45, life: 17, fuze: 6, warhead: 0.55, loft: 0, cmResist: 0.45 },
};
export const GUN = { name: 'GUN 30', rounds: 125, rate: 2500 / 60, muzzle: 1025, damage: 0.2, life: 2.2, spread: 0.0022 };
export const TANK = { name: '1250 L TANK', mass: 110, fuel: 1000, drag: 0.0028 };

export const LOADOUTS = {
  intercept: { name: 'Intercept', note: 'Four long-range missiles, two short-range, one tank', weapons: { bvr: 4, wvr: 2 }, tanks: 1 },
  light:     { name: 'Point defence', note: 'Two long-range, four short-range, no tanks: lightest', weapons: { bvr: 2, wvr: 4 }, tanks: 0 },
  strike:    { name: 'Strike', note: 'Two laser-guided bombs, two air-to-ground missiles, two short-range missiles, one tank', weapons: { bvr: 0, wvr: 2, lgb: 2, agm: 2 }, tanks: 1 },
  endurance: { name: 'Long CAP', note: 'Four long-range, two short-range, two tanks: 6 G limit', weapons: { bvr: 4, wvr: 2 }, tanks: 2 },
};
export const COUNTERMEASURES = { chaff: 48, flare: 48 };
/** Menu choice: endless stores and fire at will, or the real load and rules of engagement. */
export const ARMAMENT = {
  unlimited: { name: 'Unlimited, fire at will', note: 'Endless missiles, rounds and flares. Fire with or without a lock, any time you are airborne.' },
  real: { name: 'Realistic', note: 'Real stores. Hold fire until the hostile declaration.' },
};
