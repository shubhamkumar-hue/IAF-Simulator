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
  su30: {
    name: 'Su-30MKI', role: 'Air superiority', model: 'su30', arms: { bvr: 'astra', wvr: 'r73' }, note: 'Big twin-engine fighter with thrust vectoring. Huge fuel and a high alpha limit.',
    emptyMass: 17700, fuel: 7600, S: 62, CLa: 3.0, alphaMax: 32, CD0: 0.019, K: 0.16, waveDrag: 0.032,
    thrustDry: 152000, thrustAB: 246000, sfcDry: 22e-6, sfcAB: 50e-6,
    nMax: 9, nMin: -3, nMaxHeavy: 7, rollMax: 230, inertia: [3.3e5, 4.0e5, 5.2e4],
    gear: { nose: [0, -2.55, -6.6], main: [2.25, -2.55, 1.2], kMain: 5.6e5, cMain: 7.6e4, kNose: 2.4e5, cNose: 3.6e4, sinkLimit: 6.5 },
    hull: [[0, 0, -11.0], [0, 0.1, 10.4], [7.3, 0, 4.6], [-7.3, 0, 4.6], [2.3, 4.0, 9.6], [-2.3, 4.0, 9.6]],
    eye: [0, 1.08, -6.55], span: 7.4, tail: 10.6, rcs: 4, rotateKt: 150, neverExceedKt: 760, bingo: 2600,
  },
  mirage: {
    name: 'Mirage 2000I', role: 'Multirole', model: 'mirage', arms: { bvr: 'micaem', wvr: 'mica' }, note: 'Pure delta, single engine. Fast climber with crisp handling, bleeds energy in hard turns.',
    emptyMass: 7600, fuel: 3100, S: 41, CLa: 2.6, alphaMax: 28, CD0: 0.0172, K: 0.19, waveDrag: 0.022,
    thrustDry: 64000, thrustAB: 95000, sfcDry: 23e-6, sfcAB: 50e-6,
    nMax: 9, nMin: -3.2, nMaxHeavy: 5.5, rollMax: 280, inertia: [7.6e4, 9.0e4, 1.4e4],
    gear: { nose: [0, -2.2, -4.7], main: [1.6, -2.2, 0.7], kMain: 2.5e5, cMain: 3.4e4, kNose: 1.1e5, cNose: 1.6e4, sinkLimit: 6.5 },
    hull: [[0, 0, -7.6], [0, -0.35, 6.4], [4.5, 0, 3.6], [-4.5, 0, 3.6], [0, 3.2, 5.8]],
    eye: [0, 1.0, -4.3], span: 4.6, tail: 6.4, rcs: 0.9, rotateKt: 150, neverExceedKt: 740, bingo: 1100,
  },
};

/** AI performance envelopes (point-mass model). */
export const AI_TYPES = {
  rafale:  { name: 'Rafale', short: 'Rafale', model: 'rafale', nMax: 8, vMax: 560, vCruise: 270, ceiling: 15000, accel: 7.5, rcs: 1.0, radar: 110e3 },
  tejas:   { name: 'Tejas', short: 'Tejas', model: 'tejas', nMax: 7.5, vMax: 520, vCruise: 260, ceiling: 15000, accel: 6.2, rcs: 0.8, radar: 100e3 },
  flanker: { name: 'Flanker', short: 'Flanker', model: 'flanker', nMax: 7.5, vMax: 580, vCruise: 265, ceiling: 15500, accel: 7, rcs: 9, radar: 105e3 },
  netra:   { name: 'NETRA AEW&C', short: 'Netra', model: 'netra', nMax: 1.8, vMax: 220, vCruise: 195, ceiling: 11000, accel: 1.2, rcs: 30, radar: 330e3 },
  su30:    { name: 'Su-30MKI', short: 'Su-30', model: 'su30', nMax: 8, vMax: 580, vCruise: 270, ceiling: 16000, accel: 7.5, rcs: 4, radar: 140e3 },
  mirage:  { name: 'Mirage 2000', short: 'M2000', model: 'mirage', nMax: 8, vMax: 560, vCruise: 265, ceiling: 16000, accel: 7, rcs: 0.9, radar: 95e3 },
  vip:     { name: 'AIR INDIA ONE B777', short: 'B777', model: 'vip', nMax: 1.8, vMax: 265, vCruise: 235, ceiling: 13000, accel: 1.8, rcs: 60, radar: 0 },
  // Opposing types: Pakistan Air Force and PLA Air Force
  jf17:    { name: 'JF-17 THUNDER', short: 'JF-17', model: 'jf17', nMax: 8, vMax: 520, vCruise: 255, ceiling: 15000, accel: 6.3, rcs: 2, radar: 90e3 },
  f16:     { name: 'F-16 BLOCK 52', short: 'F-16', model: 'f16', nMax: 9, vMax: 560, vCruise: 265, ceiling: 15200, accel: 7, rcs: 1.2, radar: 105e3 },
  j10:     { name: 'J-10C', short: 'J-10C', model: 'j10', nMax: 9, vMax: 570, vCruise: 265, ceiling: 16000, accel: 7.2, rcs: 1.5, radar: 110e3 },
  uav:     { name: 'WING LOONG UCAV', short: 'Drone', model: 'uav', nMax: 2, vMax: 150, vCruise: 115, ceiling: 9500, accel: 2.5, rcs: 0.5, radar: 0 },
  aew:     { name: 'ERIEYE AEW&C', short: 'Erieye', model: 'aew', nMax: 1.8, vMax: 235, vCruise: 200, ceiling: 11000, accel: 1.3, rcs: 25, radar: 300e3 },
  j11:     { name: 'J-11B', short: 'J-11', model: 'j11', nMax: 7.5, vMax: 580, vCruise: 265, ceiling: 15500, accel: 7, rcs: 9, radar: 105e3 },
};
