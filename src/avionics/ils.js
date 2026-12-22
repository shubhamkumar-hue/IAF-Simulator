import { Vector3 } from '../core/three.js';
import { DEG, clamp, dirFrom, wrapPi, headingOf } from '../core/math.js';

/**
 * Landing guidance for a two-leg final: an offset leg that clears the ridge, then the runway leg.
 * Distances run along the path from the aim point, so glidepath and DME stay continuous in the turn.
 */
export class LandingGuidance {
  constructor(hf) {
    const b = hf.base, a = b.approach;
    this.hf = hf; this.b = b;
    this.tan = Math.tan(a.glide * DEG);
    const sAim = -b.length / 2 + a.aim, p = hf.runwayPoint(sAim);
    this.aim = new Vector3(p.x, hf.runwayElev(sAim), p.z);
    this.legA = a.turnDist + a.aim;
    this.in1 = dirFrom(b.heading); this.in2 = dirFrom(a.offsetCourse);
    this.turn = { x: p.x - this.in1.x * this.legA, z: p.z - this.in1.z * this.legA };
    this.maxDist = a.length;
  }
  /** Point on the path, d metres before the aim point. */
  point(d, out = new Vector3()) {
    const y = this.aim.y + Math.max(d, -400) * this.tan;
    if (d <= this.legA) return out.set(this.aim.x - this.in1.x * d, y, this.aim.z - this.in1.z * d);
    const e = d - this.legA;
    return out.set(this.turn.x - this.in2.x * e, y, this.turn.z - this.in2.z * e);
  }
  read(pos, vel) {
    const rx = pos.x - this.aim.x, rz = pos.z - this.aim.z, tx = pos.x - this.turn.x, tz = pos.z - this.turn.z;
    const e2 = -(tx * this.in2.x + tz * this.in2.z), e1 = -(rx * this.in1.x + rz * this.in1.z);
    const outer = e2 > 0;
    const d = outer ? this.legA + e2 : Math.min(e1, this.legA);
    const c = outer ? this.in2 : this.in1, px = outer ? tx : rx, pz = outer ? tz : rz;
    const lat = -px * c.z + pz * c.x;                       // + = right of course
    const course = outer ? this.b.approach.offsetCourse : this.b.heading;
    const gs = pos.y - (this.aim.y + d * this.tan);
    const range = Math.max(d, 300);
    const track = headingOf(vel);
    return {
      d, lat, gs, course, outer, dme: Math.hypot(pos.x - this.b.x, pos.z - this.b.z),
      locDeg: Math.atan2(lat, range + 1500) / DEG, gsDeg: Math.atan2(gs, range) / DEG,
      valid: d > -200 && d < this.maxDist + 6000 && Math.abs(Math.atan2(lat, range + 1500)) < 35 * DEG,
      hdgErr: wrapPi((track - course) * DEG) / DEG,
    };
  }
  established(r) { return r.valid && Math.abs(r.locDeg) < 2.5 && Math.abs(r.gsDeg) < 1.2 && Math.abs(r.hdgErr) < 30; }
  /** Flight-director direction: chase a point ahead on the path, then flare against the rising runway. */
  direct(fm, out = new Vector3()) {
    const r = this.read(fm.pos, fm.vel), V = fm.vel.length();
    const look = clamp(V * 9, 500, 2500);
    this.point(r.d - (r.outer ? look : Math.min(look, Math.max(r.d * 0.7, 420))), out).sub(fm.pos);
    const h = fm.agl;
    if (!r.outer && h < 40) {
      const f = dirFrom(this.b.heading), slope = (this.b.elevHigh - this.b.elevLow) / this.b.length;
      const sink = Math.min(1 + h * 0.17, 8);
      const corr = clamp(-r.lat * 0.004, -0.06, 0.06);
      out.set(f.x - f.z * corr, (slope * V - sink) / V, f.z + f.x * corr);
    }
    return out.normalize();
  }
}
