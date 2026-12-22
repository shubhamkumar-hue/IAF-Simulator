import { clamp } from './math.js';
// International Standard Atmosphere up to 20 km.
const R = 287.053, G0 = 9.80665;
export function isa(h) {
  h = clamp(h, 0, 20000);
  let T, p;
  if (h < 11000) { T = 288.15 - 0.0065 * h; p = 101325 * Math.pow(T / 288.15, 5.25588); }
  else { T = 216.65; p = 22632 * Math.exp(-G0 * (h - 11000) / (R * T)); }
  const rho = p / (R * T);
  return { T, p, rho, a: Math.sqrt(1.4 * R * T), sigma: rho / 1.225 };
}
/** Calibrated airspeed (m/s) from true airspeed, i.e. what the HUD shows. */
export function cas(tas, atm) {
  const m = tas / atm.a;
  const qc = atm.p * (Math.pow(1 + 0.2 * m * m, 3.5) - 1);
  return 340.294 * Math.sqrt(5 * (Math.pow(qc / 101325 + 1, 1 / 3.5) - 1));
}
