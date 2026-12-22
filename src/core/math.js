export const G = 9.80665;
export const DEG = Math.PI / 180;
export const NM = 1852;
export const FT = 0.3048;
export const KT = 1852 / 3600;
export const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
export const wrapPi = a => { a = (a + Math.PI) % (2 * Math.PI); return a < 0 ? a + Math.PI : a - Math.PI; };
export const wrap360 = d => ((d % 360) + 360) % 360;
/** Frame-rate independent approach of `a` towards `b` with time constant tau. */
export const lag = (a, b, tau, dt) => a + (b - a) * (1 - Math.exp(-dt / tau));
/** World axes: +x east, +y up, +z south. Heading is degrees true, 0 = north. */
export const headingOf = v => wrap360(Math.atan2(v.x, -v.z) / DEG);
export const bearing = (from, to) => wrap360(Math.atan2(to.x - from.x, -(to.z - from.z)) / DEG);
export const dirFrom = hdg => ({ x: Math.sin(hdg * DEG), z: -Math.cos(hdg * DEG) });
export const pad3 = n => String(Math.round(wrap360(n)) % 360).padStart(3, '0');

/** Small seeded generator so missions, tests and replays are repeatable. */
export function rng(seed = 1) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
