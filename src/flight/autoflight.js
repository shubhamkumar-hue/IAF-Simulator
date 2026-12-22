import { Vector3 } from '../core/three.js';
import { KT, DEG, clamp, headingOf } from '../core/math.js';
import { steer, holdSpeed, levelDir } from './autopilot.js';
const dir = new Vector3(), tmp = new Vector3();

/**
 * Mission autopilot. Follows the mission steering cue through take-off, transit, approach and landing.
 * The same code flies the automated end-to-end test, so if the test lands, the player's autopilot lands.
 */
export class Autoflight {
  constructor(world) { this.w = world; this.on = false; this.shotT = -99; this.cmT = 0; }
  engage() { this.on = true; this.w.bus.emit('ap', { on: true }); }
  disengage() { if (this.on) { this.on = false; this.w.fm.controls.airbrake = 0; this.w.bus.emit('ap', { on: false }); } }
  toggle() { this.on ? this.disengage() : this.engage(); }
  update(dt) {
    if (!this.on) return; const w = this.w, f = w.fm, c = f.controls, m = w.mission, kt = f.cas / KT, b = w.hf.base; if (f.crashed) return;
    if (f.wow || (m.phase === 'rollout' && f.agl < 25)) {
      if (m.phase === 'start') {                                                   // take-off roll
        c.throttle = 1; c.brake = 0; c.roll = 0; const rc = w.hf.runwayCoords(f.pos.x, f.pos.z);
        const trk = ((f.heading - (b.heading + 180) + 540) % 360) - 180; c.yaw = clamp(-trk * 0.12 + rc.o * 0.03, -1, 1); c.pitch = kt > f.a.rotateKt ? 0.55 : 0;
      } else {                                                                     // roll-out
        c.throttle = 0; c.airbrake = 1; c.pitch = 0; c.roll = 0; c.brake = kt < 130 ? 0.9 : 0; const rc = w.hf.runwayCoords(f.pos.x, f.pos.z);
        const trk = ((f.heading - b.heading + 540) % 360) - 180; c.yaw = clamp(-trk * 0.1 - rc.o * 0.025, -1, 1);
      }
      return;
    }
    c.brake = 0;
    if (f.gearDown && m.phase !== 'rtb' && f.agl > 25 && f.vs > 2) f.gearDown = false;
    if (m.phase === 'start' || (m.phase === 'climb' && f.agl < 600)) { steer(f, levelDir(b.heading + 180, 11, dir), { dt }); c.throttle = 1; return; }
    if (m.onFinal && m.phase === 'rtb') {
      const il = w.ilsRead; if (il.d < 13500 && kt < 235) f.gearDown = true;
      const vref = Math.sqrt(2 * f.mass * 9.81 / (1.225 * f.a.S * (f.a.CLa * 0.195 + 0.19))) / KT; const v = il.d > 17000 ? 250 : il.d > 11000 ? 205 : il.d > 7000 ? 165 : vref;
      steer(f, w.ils.direct(f, dir), { gain: f.agl < 30 ? 1.3 : 0.85, nMax: 2.6, dt });
      if (!il.outer && f.agl < 14) { c.throttle = Math.max(0, c.throttle - dt * 0.35); c.airbrake = 0; } else holdSpeed(f, v * KT, dt);
      return;
    }
    const rtb = m.phase === 'rtb', s = m.steer; dir.copy(s.pos).sub(f.pos);
    const h = Math.hypot(dir.x, dir.z); dir.set(dir.x / h, clamp(dir.y / clamp(h * 0.75, 2500, 13000), -0.2, 0.24), dir.z / h);
    // keep clear of rising ground along the track
    let need = -1; for (const t of [4, 8, 14, 22, 32]) { const V = f.vel.length() * t; need = Math.max(need, (w.hf.height(f.pos.x + dir.x * V, f.pos.z + dir.z * V) + 350 - f.pos.y) / V, (w.hf.height(f.pos.x + f.vel.x * t, f.pos.z + f.vel.z * t) + 350 - f.pos.y) / V); }
    dir.y = Math.max(dir.y, Math.min(need, 0.6));
    steer(f, dir.normalize(), { nMax: rtb ? 3.5 : 5, dt });
    holdSpeed(f, (rtb ? (s.label === 'IAF' ? 250 : s.dist < 20000 ? 290 : 350) : m.phase === 'engage' ? 430 : 400) * KT, dt, { maxT: rtb ? 0.8 : dir.y > 0.08 || kt < 300 ? 1 : 0.85 });
  }
  /** Test pilot weapon use: shoot in the zone, then defend with countermeasures and a notch. */
  fight(dt) {
    const w = this.w, f = w.fm, m = w.mission; if (f.wow) return;
    const threat = w.sensors.maws[0]; this.cmT -= dt;
    if (threat) { if (this.cmT <= 0) { this.cmT = 0.9; w.playerCM(); } const a = headingOf(f.vel) + threat.brg; steer(f, levelDir(a + (threat.brg > 0 ? -90 : 90), f.agl > 2500 ? -12 : 4, tmp), { nMax: 7, dt }); f.controls.throttle = 1; }
    if (m.phase !== 'engage') return;
    // own missile in the air: crank to the gimbal edge while it needs support
    const mine = w.missiles.find(x => x.shooter === w.playerEnt && x.target);
    if (mine && !threat) { tmp.copy(mine.target.pos).sub(f.pos); steer(f, levelDir(headingOf(tmp) + 42, 0, tmp), { nMax: 5, dt }); }
    if (!w.sensors.target) w.sensors.cycle();
    const busy = w.missiles.some(x => x.shooter === w.playerEnt); const z = w.dlz, t = w.sensors.target; if (!t || !z) { if (w.weapon === 'gun') return; }
    if (z && !busy && z.range < z.rNe * 1.25 && z.range > z.rMin && w.time - this.shotT > 6 && t.iff === 'hostile' && !w.launchCheck()) { this.shotT = w.time; w.fire(); }
  }
}
