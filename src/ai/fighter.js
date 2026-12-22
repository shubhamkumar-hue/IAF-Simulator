import { Vector3 } from '../core/three.js';
import { DEG, clamp } from '../core/math.js';
import { WEAPONS } from '../data/weapons.js';
import { radarSees } from '../avionics/sensors.js';
const r = new Vector3(), t = new Vector3(), side = new Vector3(), UP = new Vector3(0, 1, 0);

/**
 * Fighter tactics as a small state machine: transit / formation -> commit -> crank -> defend -> merge -> egress.
 * Used by both sides; `skill` (0..1) sets reaction time, shot discipline and countermeasure use.
 */
export class FighterBrain {
  constructor(jet, { mode = 'transit', route = [], skill = 0.6, home, bvr = 2, wvr = 2, aggression = 1 } = {}) {
    Object.assign(this, { jet, mode, route, skill, home, bvr, wvr, aggression }); this.base = mode; this.target = null; this.shotT = -99; this.cmT = 0; this.cm = 24; this.think = 0; this.gun = 150; this.crank = 1; this.threat = null;
  }
  engage(target) { this.target = target; this.mode = 'commit'; }
  step(dt, world) {
    const j = this.jet; if (!j.alive) return;
    this.think -= dt;
    if (this.think <= 0) { this.think = 0.35 - 0.2 * this.skill; this.assess(world); }
    this[this.mode](dt, world);
  }
  assess(world) {
    const j = this.jet, foe = j.side === 'red' ? 'blue' : 'red';
    // inbound missile we can plausibly know about: active radar seeker (RWR) or a close plume (visual)
    this.threat = null; let best = 11000;
    for (const m of world.missiles) if (m.target === j) { const R = m.pos.distanceTo(j.pos); if (R < best && (m.active || R < 5000)) { best = R; this.threat = m; } }
    if (this.threat) { if (this.mode !== 'defend') this.mode = 'defend'; }
    else if (this.mode === 'defend') this.mode = j.health < 0.6 || (this.bvr + this.wvr === 0) ? 'egress' : this.target?.alive ? 'commit' : this.base;
    if (this.target && !this.target.alive) { this.target = null; if (this.mode !== 'egress') this.mode = this.base; }
    // radar picture of the player drives their warning receiver
    if (j.side === 'red') {
      const p = world.playerEnt, sees = p.alive && radarSees(world, j.pos, j.quat, p, { range: j.radarPower }) > 0;
      const shot = world.missiles.some(m => m.shooter === j && m.target === p);
      j.radarOnPlayer = sees ? (shot ? 3 : this.target === p && j.pos.distanceTo(p.pos) < 60000 ? 2 : 1) : 0;
    }
    if (this.aggression && j.side === 'red' && !this.target && this.mode === this.base) {
      let bd = 72000 * this.aggression;
      for (const e of world.combatants(foe)) { const R = e.pos.distanceTo(j.pos) * (world.brains.some(b => b !== this && b.target === e) ? 1.6 : 1); if (R < bd && radarSees(world, j.pos, j.quat, e, { range: j.radarPower })) { bd = R; this.target = e; } }
      if (this.target) { this.mode = 'commit'; world.bus.emit('redCommit', { jet: j, target: this.target }); }
    }
  }
  transit() {
    const j = this.jet, wp = this.route[0]; j.nCmd = 2.2; j.speedCmd = j.T.vCruise;
    if (!wp) return this.egress();
    r.copy(wp).sub(j.pos); if (Math.hypot(r.x, r.z) < 5000) this.route.push(this.route.shift());
    const h = Math.hypot(r.x, r.z); j.dir.set(r.x / h, clamp(r.y / 9000, -0.18, 0.18), r.z / h).normalize();
  }
  formation() {
    const j = this.jet, l = this.lead; j.nCmd = 5;
    t.set(this.slot.x, this.slot.y, this.slot.z).applyQuaternion(l.quat); t.y = this.slot.y;
    r.copy(l.pos).add(t);
    const g = this.jet.pos; r.y = Math.max(r.y, 4200); r.sub(g); const R = r.length();
    const along = r.dot(l.vel) / Math.max(l.vel.length(), 1);
    if (l.vel.length() < 110 || l.onGround) {                             // lead on the ground: hold overhead
      const a = Math.atan2(g.z, g.x) + 0.35; t.set(Math.cos(a) * 9000, 7200, Math.sin(a) * 9000).sub(g); j.dir.copy(t).normalize(); j.speedCmd = 210; return;
    }
    if (R > 1500) { j.dir.copy(r).normalize(); j.speedCmd = clamp(l.vel.length() + R * 0.03, 200, 480); }
    else { j.dir.copy(l.vel).normalize().multiplyScalar(500).add(r).normalize(); j.speedCmd = clamp(l.vel.length() + along * 0.12, 140, 520); }
  }
  commit(dt, world) {
    const j = this.jet, T = this.target; if (!T) { this.mode = this.base; return; }
    r.copy(T.pos).sub(j.pos); const R = r.length(); r.divideScalar(R);
    if (R < 9000) { this.mode = 'merge'; return; }
    const lead = clamp(R / 900, 0, 25); j.dir.copy(T.pos).addScaledVector(T.vel, lead * 0.6).sub(j.pos).normalize();
    j.dir.y = clamp(j.dir.y + (j.pos.y < 8500 ? 0.12 : 0), -0.4, 0.4); j.dir.normalize(); j.nCmd = 4; j.speedCmd = 370;
    const hot = -T.vel.dot(r) / Math.max(T.vel.length(), 1);                 // 1 = nose on
    const shootAt = (20000 + 14000 * hot) * clamp(j.pos.y / 9500, 0.6, 1.1) * (0.72 + 0.4 * this.skill);
    if (this.bvr > 0 && R < shootAt && world.time - this.shotT > 14 && j.nose?.dot(r) > 0.8 && world.mayFire(j, T) && radarSees(world, j.pos, j.quat, T, { range: j.radarPower })) {
      this.bvr--; this.shotT = world.time; this.crank = world.rand() < 0.5 ? 1 : -1; world.launch(j.side === 'red' ? 'r77' : world.fm.arms.bvr, j, T); this.mode = 'crankOff';
    } else if (this.bvr === 0 && this.wvr === 0) this.mode = 'egress';
  }
  crankOff(dt, world) {                                                       // turn to the gimbal edge, keep supporting the shot
    const j = this.jet, T = this.target; if (!T) { this.mode = this.base; return; }
    r.copy(T.pos).sub(j.pos); const R = r.length(); r.y = 0; r.normalize(); side.crossVectors(r, UP).multiplyScalar(this.crank);
    j.dir.copy(r).multiplyScalar(Math.cos(48 * DEG)).addScaledVector(side, Math.sin(48 * DEG)); j.dir.y = -0.05; j.dir.normalize(); j.nCmd = 4.5; j.speedCmd = 300;
    if (R < 9000) this.mode = 'merge';
    if (!world.missiles.some(m => m.shooter === j && m.alive && !m.active) || world.time - this.shotT > 20) this.mode = 'commit';
  }
  defend(dt, world) {
    const j = this.jet, m = this.threat; if (!m || !m.alive) { this.threat = null; this.assess(world); if (this.mode === 'defend') this.mode = this.base; return; }
    r.copy(m.pos).sub(j.pos); const R = r.length(); r.y = 0; r.normalize(); side.crossVectors(r, UP); if (side.dot(j.vel) < 0) side.negate();
    j.dir.copy(side); j.dir.y = R > 4000 ? -0.3 : (Math.sin(world.time * 2.2) > 0 ? 0.5 : -0.5); j.dir.normalize(); j.nCmd = 5 + 2.5 * this.skill; j.speedCmd = 420;
    this.cmT -= dt; if (this.cmT <= 0 && this.cm > 0 && R < 8000) { this.cmT = 1.7 - this.skill; this.cm--; world.release(j, m.type.kind === 'ir' ? 'flare' : 'chaff'); }
  }
  merge(dt, world) {
    const j = this.jet, T = this.target; if (!T) { this.mode = this.base; return; }
    r.copy(T.pos).sub(j.pos); const R = r.length(); if (R > 14000) { this.mode = 'commit'; return; }
    t.copy(T.pos).addScaledVector(T.vel, clamp(R / 900, 0, 3)); j.dir.copy(t).sub(j.pos).normalize(); j.nCmd = 4.5 + 3 * this.skill; j.speedCmd = 300;
    r.divideScalar(R); const off = j.nose ? j.nose.dot(r) : 0;
    if (this.wvr > 0 && R < 5500 && R > 700 && off > 0.82 && world.time - this.shotT > 5 + 5 * (1 - this.skill) && world.mayFire(j, T)) { this.wvr--; this.shotT = world.time; world.launch(j.side === 'red' ? 'r73' : world.fm.arms.wvr, j, T); }
    if (R < 750 && off > 0.985 && this.gun > 0 && world.mayFire(j, T)) { this.gun -= 40 * dt; world.fireGun(j, dt); }
    if (this.bvr + this.wvr <= 0 && R > 3000) this.mode = 'egress';
  }
  egress() {
    const j = this.jet; r.copy(this.home).sub(j.pos); r.y = 0; r.normalize(); j.dir.copy(r); j.dir.y = clamp((8500 - j.pos.y) / 9000, -0.2, 0.2); j.dir.normalize(); j.nCmd = 5; j.speedCmd = 440; this.target = null;
  }
}
