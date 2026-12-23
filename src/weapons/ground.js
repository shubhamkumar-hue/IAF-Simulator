import { Vector3, Quaternion, Matrix4 } from '../core/three.js';
import { clamp } from '../core/math.js';

/** Ground target kinds. hp is in the same units as aircraft health; a direct LGB hit does about 3. */
export const GROUND_KINDS = {
  bunker:    { name: 'BUNKER', hp: 1.8 },
  sangar:    { name: 'SANGAR POST', hp: 1.0 },
  camp:      { name: 'SUPPLY CAMP', hp: 1.3 },
  dump:      { name: 'AMMO DUMP', hp: 1.0, secondary: true },
  artillery: { name: 'ARTILLERY', hp: 1.3 },
  hq:        { name: 'COMMAND POST', hp: 2.2 },
  aaa:       { name: 'AAA GUN', hp: 1.0, threat: 'aaa' },
  sam:       { name: 'MANPADS TEAM', hp: 0.6, threat: 'sam' },
  helipad:   { name: 'HELIPAD', hp: 1.2 },
};
const AAA = { range: 3600, above: 3200, rate: 28, burst: 1.3, pause: [1.4, 3.2], muzzle: 980, spread: 0.009, dmg: 0.07, life: 4.2 };
const SAM = { range: 6000, above: 3800, cool: [9, 15] };
const d = new Vector3(), lead = new Vector3(), m4 = new Matrix4(), UP = new Vector3(0, 1, 0);

/**
 * A fixed target on the terrain. It looks like an entity to the weapons code (pos, vel, side, alive, hit) so missiles,
 * bombs and bullets can guide on it and hurt it. Air defence sites shoot at the player when the geometry allows.
 */
export class GroundTarget {
  constructor(id, kind, x, z, hf, o = {}) {
    const K = GROUND_KINDS[kind]; this.K = K; this.id = id; this.kind = kind; this.name = o.name ?? K.name; this.typeName = this.name;
    this.pos = new Vector3(x, hf.height(x, z) + 1.5, z); this.vel = new Vector3(); this.quat = new Quaternion(); this.heading = o.hdg ?? 0;
    this.side = o.side ?? 'red'; this.alive = true; this.health = K.hp; this.ground = true; this.objective = o.objective ?? !K.threat; this.known = o.known ?? true;
    this.cool = 2 + (o.delay ?? 0); this.burstT = 0; this.acc = 0; this.rounds = kind === 'sam' ? (o.rounds ?? 2) : Infinity; this.aim = 0;
  }
  hit(dmg, world, by) {
    if (!this.alive) return; this.health -= dmg;
    if (this.health <= 0) { this.alive = false; this.killer = by; world.bus.emit('groundKill', { target: this, by }); }
    else world.bus.emit('groundHit', { target: this, by });
  }
  step(dt, w) {
    if (!this.alive || !this.K.threat) return;
    const p = w.playerEnt, f = w.fm; if (!p.alive || f.wow) return;
    d.copy(p.pos).sub(this.pos); const R = d.length(), above = d.y; this.cool -= dt;
    const inside = this.K.threat === 'aaa' ? R < AAA.range && above < AAA.above : R < SAM.range && above < SAM.above;
    if (!inside) { this.burstT = 0; return; }
    if ((this.losT = (this.losT ?? 0) - dt) <= 0) { this.losT = 0.5; this.sees = w.hf.los(this.pos.clone().add(UP.clone().multiplyScalar(6)), p.pos); }
    if (!this.sees) return;
    this.aim = Math.atan2(d.x, -d.z);
    if (this.K.threat === 'aaa') {
      if (this.burstT <= 0 && this.cool <= 0) { this.burstT = AAA.burst; if (!this.warned) { this.warned = true; w.bus.emit('aaa', { site: this }); } }
      if (this.burstT > 0) {
        this.burstT -= dt; if (this.burstT <= 0) this.cool = AAA.pause[0] + w.rand() * (AAA.pause[1] - AAA.pause[0]);
        this.acc += AAA.rate * dt;
        while (this.acc >= 1) {
          this.acc--; const tof = R / AAA.muzzle; lead.copy(p.pos).addScaledVector(p.vel, tof * 0.9); lead.y += 4.9 * tof * tof;
          const dir = lead.sub(this.pos).normalize(); dir.x += (w.rand() - 0.5) * AAA.spread * 2; dir.y += (w.rand() - 0.5) * AAA.spread * 2; dir.z += (w.rand() - 0.5) * AAA.spread * 2; dir.normalize();
          w.bullets.push({ pos: this.pos.clone().addScaledVector(dir, 4).add(UP.clone().multiplyScalar(2)), prev: this.pos.clone(), vel: dir.multiplyScalar(AAA.muzzle), t: 0, side: this.side, shooter: this, dmg: AAA.dmg, life: AAA.life });
          w.bus.emit('gun', { shooter: this });
        }
      }
    } else if (this.cool <= 0 && this.rounds > 0) {
      this.rounds--; this.cool = SAM.cool[0] + w.rand() * (SAM.cool[1] - SAM.cool[0]);
      m4.lookAt(this.pos, p.pos, UP); this.quat.setFromRotationMatrix(m4);
      const m = w.launch('manpad', this, p); m.pos.copy(this.pos).add(UP.clone().multiplyScalar(2)); m.vel.copy(p.pos).sub(this.pos).normalize().multiplyScalar(45);
    }
  }
}

/** Damage every ground target near a blast. Returns the targets destroyed. */
export function blast(w, pos, radius, by) {
  const out = [];
  for (const t of w.ground) {
    if (!t.alive) continue; const r = Math.hypot(t.pos.x - pos.x, t.pos.z - pos.z, (t.pos.y - pos.y) * 0.5);
    if (r > radius * 2) continue; t.hit(r < radius ? 3 : 1.4 * clamp(1 - (r - radius) / radius), w, by); if (!t.alive) out.push(t);
  }
  return out;
}
