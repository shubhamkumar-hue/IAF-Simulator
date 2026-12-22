import { Vector3 } from '../core/three.js';
import { WEAPONS } from '../data/weapons.js';
import { navigate, propel, MIN_SPEED } from '../weapons/missile.js';

const p = new Vector3(), v = new Vector3(), tp = new Vector3(), tv = new Vector3(), a = new Vector3(), los = new Vector3(), rel = new Vector3();

/** Fly a missile numerically against a target at `range` along the current line of sight. Returns time of flight or null. */
function flyout(type, pos, vel, dir, range, tvel, evade) {
  p.copy(pos); tp.copy(pos).addScaledVector(dir, range); tv.copy(tvel);
  v.copy(vel); const dt = 0.2;
  if (evade) { const s = tv.length(); tv.copy(dir).multiplyScalar(s * 1.1); tv.y = 0; }      // target turns and runs
  let last = Infinity;
  for (let t = 0; t < type.life; t += dt) {
    const R = navigate(type, p, v, tp, tv, a);
    propel(type, p, v, t, dt, a); tp.addScaledVector(tv, dt);
    if (R < 400 || (R > last && R < 1500)) return t;
    if (t > type.boost[1] + type.sustain[1] && v.length() < MIN_SPEED) return null;
    if (t > 8 && R > last) return null;
    last = R;
  }
  return null;
}
function limit(type, pos, vel, dir, tvel, evade, hi) {
  let lo = 0; const cap = hi;
  for (let i = 0; i < 7; i++) { const m = (lo + hi) / 2; if (flyout(type, pos, vel, dir, m, tvel, evade) === null) hi = m; else lo = m; }
  return Math.min(lo, cap);
}
/**
 * Dynamic launch zone from the same equations the live missile uses.
 * rMax: target keeps flying as it is. rNe: no-escape, target turns away at once.
 */
export function launchZone(key, shooterPos, shooterVel, tpos, tvel) {
  const type = WEAPONS[key];
  los.copy(tpos).sub(shooterPos); const range = los.length(); los.divideScalar(range);
  const cap = type.kind === 'ir' ? type.seekerRange : 160000;   // a heat seeker must see the target before launch
  const rMax = limit(type, shooterPos, shooterVel, los, tvel, false, cap);
  const rNe = limit(type, shooterPos, shooterVel, los, tvel, true, rMax);
  const closure = -rel.copy(tvel).sub(shooterVel).dot(los);
  const rMin = Math.max(700, 700 + closure * 1.4);
  const tof = range < rMax ? flyout(type, shooterPos, shooterVel, los, range, tvel, false) : null;
  return { key, range, rMax, rNe, rMin, tof, closure, inZone: range < rMax && range > rMin, noEscape: range < rNe && range > rMin };
}
