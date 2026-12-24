import { Vector3 } from '../core/three.js';
import { G, DEG, clamp } from '../core/math.js';
import { isa } from '../core/atmosphere.js';
import { WEAPONS } from '../data/weapons.js';

const r = new Vector3(), vr = new Vector3(), om = new Vector3(), a = new Vector3(), u = new Vector3(), vh = new Vector3();

/** Proportional navigation with gravity compensation and optional loft. Writes the demanded acceleration. */
export function navigate(type, pos, vel, tpos, tvel, out) {
  r.copy(tpos).sub(pos); vr.copy(tvel).sub(vel);
  const R2 = Math.max(r.lengthSq(), 1), R = Math.sqrt(R2);
  om.copy(r).cross(vr).divideScalar(R2);
  u.copy(r).divideScalar(R);
  const vc = Math.max(-vr.dot(u), 150);
  out.crossVectors(om, u).multiplyScalar(4 * vc);
  out.y += G;
  if (type.loft && R > 26000) {                                    // climb into thin air on long shots
    vh.copy(vel).normalize();
    const climb = Math.asin(clamp(vh.y, -1, 1)) / DEG, los = Math.asin(clamp(u.y, -1, 1)) / DEG;
    out.y += clamp((los + type.loft - climb) * 6, -20, 60);
  }
  return R;
}
/** Point-mass propagation, shared by live missiles and the launch-zone calculator. */
export function propel(type, pos, vel, t, dt, cmd) {
  const atm = isa(pos.y), V = Math.max(vel.length(), 1), q = 0.5 * atm.rho * V * V;
  vh.copy(vel).divideScalar(V);
  cmd.addScaledVector(vh, -cmd.dot(vh));
  const lim = Math.min(type.gMax * G, q * 0.0024); const n = cmd.length(); if (n > lim) cmd.multiplyScalar(lim / n);
  const thrust = t < type.boost[1] ? type.boost[0] : t < type.boost[1] + type.sustain[1] ? type.sustain[0] : 0;
  const drag = q * type.cda + (cmd.lengthSq() / Math.max(q, 1000)) * 9;       // parasite + induced
  vel.addScaledVector(vh, (thrust - drag) * dt).addScaledVector(cmd, dt); vel.y -= G * dt;
  pos.addScaledVector(vel, dt);
}

/** Below this speed a coasting missile can no longer turn usefully and self-destructs. The launch-zone maths uses the same limit. */
export const MIN_SPEED = 300;
let nextId = 1;
export class Missile {
  constructor(key, shooter, target, pos, vel) {
    this.id = 'm' + nextId++; this.key = key; this.type = WEAPONS[key]; this.shooter = shooter; this.target = target; this.side = shooter.side;
    this.pos = pos.clone(); this.vel = vel.clone(); this.t = 0; this.alive = true; this.active = this.type.kind === 'ir' || this.type.kind === 'ag';
    this.aim = target ? target.pos.clone() : null; this.aimVel = target ? target.vel.clone() : new Vector3(); this.linkT = 0;
    this.range = Infinity; this.burning = true;
  }
  /** `supported` = the shooter or its datalink still holds a track on the target. */
  step(dt, world, supported) {
    this.t += dt;
    if (this.seek && !this.target && this.t > 0.4 && (this.scanT = (this.scanT ?? 0) - dt) <= 0) { this.scanT = 0.15; this.acquire(world); }
    const { type, target } = this;
    this.burning = this.t < type.boost[1] + type.sustain[1];
    if (target && target.alive) {
      const R = target.pos.distanceTo(this.pos);
      if (!this.active && R < type.seekerRange) {
        this.active = true; world.bus.emit('pitbull', { missile: this });
      }
      if (this.active) {
        // seeker gimbal and terrain
        u.copy(target.pos).sub(this.pos).normalize();
        if (u.dot(vh.copy(this.vel).normalize()) < Math.cos(type.gimbal * DEG) && this.t > 1) return this.lose(world, 'gimbal');
        // a target flying across the beam below a radar seeker can fall into ground clutter
        if (type.kind === 'radar' && R > 1500 && u.y < -0.03 && Math.abs(target.vel.dot(u)) < 45 && world.rand() < 0.06 * dt) return this.lose(world, 'notched');
        this.aim.copy(target.pos); this.aimVel.copy(target.vel);
      } else if (supported) {
        this.linkT += dt;
        if (this.linkT > 0.5) { this.aim.copy(target.pos); this.aimVel.copy(target.vel); this.linkT = 0; }
        else this.aim.addScaledVector(this.aimVel, dt);
      } else this.aim.addScaledVector(this.aimVel, dt);
    } else if (target) this.target = null;

    if (this.t > 0.35 && this.aim) this.range = navigate(type, this.pos, this.vel, this.aim, this.aimVel, a); else a.set(0, G, 0);
    const p0 = r.copy(this.pos).clone();
    propel(type, this.pos, this.vel, this.t, dt, a);
    // closest approach inside this step, against the live target
    if (this.target && this.t > 0.6) {
      const rel0 = p0.sub(this.target.pos), rv = vr.copy(this.vel).sub(this.target.vel);
      const s = clamp(-rel0.dot(rv) / Math.max(rv.lengthSq(), 1), 0, dt);
      const miss = rel0.addScaledVector(rv, s).length();
      if (miss < type.fuze && (s < dt || miss < 2)) { this.alive = false; world.missileHit(this, miss); return; }
    }
    if (this.pos.y < world.hf.height(this.pos.x, this.pos.z)) { if (type.ground) return world.groundBlast(this); this.alive = false; world.bus.emit('impact', { pos: this.pos.clone(), missile: this }); return; }
    if (this.t > type.life || (!type.ground && !this.burning && this.vel.length() < MIN_SPEED)) { this.alive = false; world.bus.emit('missileEnd', { missile: this }); }
  }
  lose(world, why) { this.seek = false; if (this.target) { world.bus.emit('missileLost', { missile: this, why }); this.target = null; this.aim = null; } }
  /** Fired without a lock: the seeker takes the enemy nearest its boresight, inside the gimbal and seeker range. */
  acquire(world) {
    const { type } = this; vh.copy(this.vel).normalize(); let best = null, bs = Infinity;
    for (const j of world.jets) {
      if (!j.alive || j.side === this.side) continue; u.copy(j.pos).sub(this.pos); const R = u.length(); if (R > type.seekerRange * (type.kind === 'radar' ? 1.6 : 1)) continue;
      const off = Math.acos(clamp(u.dot(vh) / R, -1, 1)) / DEG; if (off > type.gimbal * 0.8) continue; const s = off * 400 + R; if (s < bs) { bs = s; best = j; }
    }
    if (best) { this.target = best; this.aim = best.pos.clone(); this.aimVel.copy(best.vel); this.active = true; this.seek = false; world.bus.emit('pitbull', { missile: this }); }
  }
  /** One decoy release by the target: a single dice roll weighted by geometry. */
  decoy(world, kind) {
    if (!this.active || !this.target || (kind === 'flare') !== (this.type.kind === 'ir')) return;
    u.copy(this.target.pos).sub(this.pos); const R = u.length(); u.divideScalar(R);
    if (R < 350 || R > 12000) return;
    const cross = 1 - Math.abs(this.target.vel.dot(u)) / Math.max(this.target.vel.length(), 1);   // 1 = beaming
    const p = (1 - this.type.cmResist) * (0.12 + 0.5 * cross) * (kind === 'flare' && this.target.afterburner ? 0.5 : 1);
    if (world.rand() < p) this.lose(world, kind);
  }
}
