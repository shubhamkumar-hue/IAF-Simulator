import { Vector3, Quaternion, Matrix4 } from '../core/three.js';
import { G, DEG, clamp, lag } from '../core/math.js';
import { AI_TYPES } from '../data/aircraft.js';
const v = new Vector3(), L = new Vector3(), a = new Vector3(), up = new Vector3(), back = new Vector3(), right = new Vector3(), m = new Matrix4(), q = new Quaternion();

/** Point-mass aircraft for AI: limited by load factor, energy and terrain, with bank derived from lift. */
export class Jet {
  constructor(id, type, side, callsign, pos, heading, speed) {
    const T = AI_TYPES[type]; this.T = T; this.id = id; this.type = type; this.model = T.model; this.typeName = T.name; this.side = side; this.callsign = callsign;
    this.pos = new Vector3().copy(pos); this.vel = new Vector3(Math.sin(heading * DEG), 0, -Math.cos(heading * DEG)).multiplyScalar(speed);
    this.quat = new Quaternion(); this.up = new Vector3(0, 1, 0); this.dir = this.vel.clone().normalize(); this.speedCmd = speed; this.nCmd = 3;
    this.health = 1; this.alive = true; this.rcs = T.rcs; this.declared = false; this.radarOnPlayer = 0; this.afterburner = false; this.n = 1; this.gearDown = false;
    this.radarPower = T.radar; this.dying = 0;
  }
  step(dt, world) {
    const V = Math.max(this.vel.length(), 60), T = this.T; v.copy(this.vel).divideScalar(V);
    if (this.dying > 0) {                                                  // hit: tumble, burn, fall
      this.dying += dt; this.vel.y -= G * dt * 0.8; this.vel.multiplyScalar(1 - 0.06 * dt); this.pos.addScaledVector(this.vel, dt);
      this.quat.multiply(q.setFromAxisAngle(a.set(0.15, 0.1, 1).normalize(), dt * 3.5));
      if (this.pos.y < world.hf.height(this.pos.x, this.pos.z)) { this.gone = true; world.bus.emit('impact', { pos: this.pos.clone(), big: true }); }
      return;
    }
    // terrain avoidance overrides whatever the tactic wants
    let clear = Infinity;
    for (const s of [2, 5, 9]) clear = Math.min(clear, this.pos.y + this.vel.y * s - world.hf.height(this.pos.x + this.vel.x * s, this.pos.z + this.vel.z * s));
    let n = Math.min(this.nCmd, T.nMax * clamp((V - 90) / 160, 0.25, 1));
    if (clear < 350) { this.dir.y = Math.max(this.dir.y, clear < 100 ? 0.9 : 0.35); this.dir.normalize(); n = Math.max(n, 4); }
    if (this.pos.y > T.ceiling) this.dir.y = Math.min(this.dir.y, -0.05);
    const dot = this.dir.dot(v); L.copy(this.dir).addScaledVector(v, -dot);
    if (dot < 0) { L.y = Math.max(L.y, 0); L.setLength(1); }
    L.multiplyScalar(1.3 * V); if (L.length() > n * G) L.setLength(n * G);
    a.copy(L); L.y += G; this.n = L.length() / G;
    const e = this.speedCmd - V, thin = clamp(1.25 - this.pos.y / 18000, 0.3, 1);
    this.afterburner = e > 25;
    a.addScaledVector(v, clamp(e * 0.35, -5, T.accel * thin) - v.y * G * 0.6 - (this.n ** 2 - 1) * 0.11);
    this.vel.addScaledVector(a, dt); if (this.vel.length() < 95) this.vel.setLength(95);
    this.pos.addScaledVector(this.vel, dt);
    // attitude: nose along velocity plus a little alpha, lift vector up
    this.up.lerp(up.copy(L).normalize(), 1 - Math.exp(-dt * 3.2)).normalize();
    back.copy(this.vel).normalize().negate(); right.crossVectors(this.up, back).normalize(); up.crossVectors(back, right);
    m.makeBasis(right, up, back); this.quat.setFromRotationMatrix(m);
    if (this.type !== 'netra') this.quat.multiply(q.setFromAxisAngle(a.set(1, 0, 0), clamp(this.n * 2.2 * (260 / V) ** 2, 0, 20) * DEG));
    this.nose = back.negate().clone();
  }
  hit(dmg, world, by) {
    if (!this.alive) return;
    this.health -= dmg;
    if (this.health <= 0.25) { this.alive = false; this.dying = 0.01; this.killer = by; world.bus.emit('kill', { victim: this, by }); }
    else world.bus.emit('damaged', { victim: this, by });
  }
}
