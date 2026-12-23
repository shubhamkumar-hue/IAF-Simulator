import { Vector3, Quaternion } from '../core/three.js';
import { G, DEG, clamp, dirFrom, wrapPi } from '../core/math.js';
const v = new Vector3(), L = new Vector3(), q = new Quaternion(), Y = new Vector3();

/** Fly the velocity vector towards a world direction. Shared by the in-game autopilot and the test pilot. */
export function steer(fm, dir, { gain = 0.9, nMax = 4, dt = 1 / 60 } = {}) {
  const c = fm.controls, V = Math.max(fm.vel.length(), 30);
  v.copy(fm.vel).divideScalar(V);
  // For big heading changes aim part-way round, so the turn stays level instead of pulling through the vertical.
  const hv = Math.atan2(v.x, -v.z), dh = wrapPi(Math.atan2(dir.x, -dir.z) - hv);
  if (Math.abs(dh) > 1.1) { const h = hv + Math.sign(dh) * 1.1, k = Math.hypot(dir.x, dir.z); L.set(Math.sin(h) * k, dir.y, -Math.cos(h) * k); } else L.copy(dir);
  L.addScaledVector(v, -L.dot(v)).multiplyScalar(gain * V);
  const lim = Math.sqrt(Math.max(nMax * nMax - 1, 0.1)) * G; if (L.length() > lim) L.setLength(lim);
  L.y += G; L.addScaledVector(v, -L.dot(v));
  const nWant = clamp(L.length() / G, 0, nMax);
  L.applyQuaternion(q.copy(fm.quat).conjugate());
  const err = Math.atan2(L.x, L.y);
  c.roll = clamp(err * 1.1 + fm.w.z * 0.32, -1, 1);
  Y.set(0, 1, 0).applyQuaternion(fm.quat);
  const n = nWant * Math.max(0, Math.cos(err)), n0 = Y.y;
  const want = n >= n0 ? (n - n0) / (fm.nLimit - n0) : (n - n0) / (n0 - fm.a.nMin);
  c.pitch += (clamp(want, -0.5, 1) - c.pitch) * Math.min(1, dt * 8);
  c.yaw = 0;
}

/** Hold calibrated airspeed (m/s) with throttle and airbrake. */
export function holdSpeed(fm, cas, dt, { maxT = 0.8 } = {}) {
  const e = cas - fm.cas, acc = fm._lastCas === undefined ? 0 : (fm.cas - fm._lastCas) / dt; fm._lastCas = fm.cas;
  fm._acc = (fm._acc ?? 0) * 0.95 + acc * 0.05;
  fm.controls.throttle = clamp(fm.controls.throttle + (e * 0.02 - fm._acc * 0.09) * dt * 2, 0, maxT);
  fm.controls.airbrake = e < -8 ? clamp((-e - 8) / 15) : 0;
}

export function dirTo(fm, point, out = new Vector3()) { return out.copy(point).sub(fm.pos).normalize(); }
export function levelDir(hdg, gammaDeg, out = new Vector3()) {
  const d = dirFrom(hdg), c = Math.cos(gammaDeg * DEG); return out.set(d.x * c, Math.sin(gammaDeg * DEG), d.z * c);
}
