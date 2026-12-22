/**
 * Airframe data. Every number is a rounded, open-source or estimated value tuned for believable
 * handling; none of it is a performance reference. Adding a type means adding an entry here and a
 * mesh builder in render/models.js.
 */
export const AIRFRAMES = {
  tejas: {
    name: 'Tejas Mk1A', role: 'Light multirole', model: 'tejas', arms: { bvr: 'astra', wvr: 'asraam' }, note: 'Single engine, small and agile. Watch your energy at this altitude.',
    emptyMass: 6560, fuel: 2460, S: 38.4, CLa: 2.75, alphaMax: 25, CD0: 0.0185, K: 0.185, waveDrag: 0.03,
    thrustDry: 54000, thrustAB: 85000, sfcDry: 23e-6, sfcAB: 49e-6,
    nMax: 8, nMin: -3, nMaxHeavy: 6, rollMax: 270, inertia: [6.8e4, 7.8e4, 1.25e4],
    gear: { nose: [0, -2.1, -3.9], main: [1.1, -2.1, 0.75], kMain: 2.2e5, cMain: 3.0e4, kNose: 1e5, cNose: 1.5e4, sinkLimit: 6.5 },
    hull: [[0, 0, -7.0], [0, -0.35, 5.4], [4.1, 0, 3.4], [-4.1, 0, 3.4], [0, 2.9, 5.0]],
    eye: [0, 0.98, -3.55], span: 4.1, tail: 5.9, rcs: 0.8, rotateKt: 135, neverExceedKt: 720, bingo: 950,
  },
  rafale: {
    name: 'Rafale', role: 'Omnirole', model: 'rafale', arms: { bvr: 'meteor', wvr: 'mica' }, note: 'Twin engines and long legs. The easier jet at high altitude.', emptyMass: 10300, fuel: 4700, S: 45.7,
    CLa: 3.05, alphaMax: 29, CD0: 0.0165, K: 0.155, waveDrag: 0.026,
    thrustDry: 100000, thrustAB: 150000, sfcDry: 22e-6, sfcAB: 47e-6,
    nMax: 9, nMin: -3, nMaxHeavy: 6, rollMax: 270, inertia: [1.45e5, 1.6e5, 2.2e4],
    gear: { nose: [0, -2.35, -5.0], main: [1.7, -2.35, 0.9], kMain: 3.4e5, cMain: 4.6e4, kNose: 1.5e5, cNose: 2.2e4, sinkLimit: 6.5 },
    hull: [[0, 0.1, -8.2], [0, -0.4, 6.6], [5.4, 0, 4.0], [-5.4, 0, 4.0], [0, 4.0, 6.2]],
    eye: [0, 1.02, -4.75], span: 5.3, tail: 7.0, bingo: 1900, rcs: 1.0, rotateKt: 135, neverExceedKt: 750,
  },
};

/** AI performance envelopes (point-mass model). */
export const AI_TYPES = {
  rafale:  { name: 'Rafale', model: 'rafale', nMax: 8, vMax: 560, vCruise: 270, ceiling: 15000, accel: 7.5, rcs: 1.0, radar: 110e3 },
  tejas:   { name: 'Tejas', model: 'tejas', nMax: 7.5, vMax: 520, vCruise: 260, ceiling: 15000, accel: 6.2, rcs: 0.8, radar: 100e3 },
  flanker: { name: 'Flanker', model: 'flanker', nMax: 7.5, vMax: 580, vCruise: 265, ceiling: 15500, accel: 7, rcs: 9, radar: 105e3 },
  netra:   { name: 'NETRA AEW&C', model: 'netra', nMax: 1.8, vMax: 220, vCruise: 195, ceiling: 11000, accel: 1.2, rcs: 30, radar: 330e3 },
};
