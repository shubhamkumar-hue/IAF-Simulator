import { Vector3, Quaternion } from '../core/three.js';
import { DEG, clamp } from '../core/math.js';
const d = new Vector3(), q = new Quaternion();

/** Radar detection range scales with the fourth root of radar cross-section. */
export function radarSees(world, pos, quat, target, { range, gimbal = 60, refRcs = 3 }) {
  d.copy(target.pos).sub(pos); const R = d.length();
  const Rm = range * Math.pow(target.rcs / refRcs, 0.25); if (R > Rm) return 0;
  if (quat) { d.applyQuaternion(q.copy(quat).conjugate()); if (Math.acos(clamp(-d.z / R, -1, 1)) > gimbal * DEG) return 0; }
  if (!world.hf.los(pos, target.pos)) return 0;
  d.copy(target.pos).sub(pos).divideScalar(R);
  const clutter = d.y < -0.02 && Math.abs(target.vel.dot(d)) < 45 ? 0.35 : 1;       // Doppler notch, look-down only
  return clutter * Math.exp(-0.35 * (R / Rm) ** 4);
}

/**
 * Player sensor fusion. Own radar, AWACS datalink and passive warning feed one track file;
 * each track keeps the list of sources that currently support it.
 */
export class SensorSuite {
  constructor(world) {
    this.world = world; this.tracks = new Map(); this.sel = null; this.stt = false; this.radarOn = true;
    this.rangeNm = 80; this.scanT = 0; this.linkT = 0; this.rwr = []; this.maws = []; this.sweep = 0; this.jamT = 0;
  }
  get target() { const t = this.tracks.get(this.sel); return t && t.ent.alive ? t : null; }
  update(dt) {
    const w = this.world, fm = w.fm, own = w.playerEnt;
    this.sweep += dt;
    // own radar: 1.2 s track-while-scan frame, or 10 Hz on a single locked target
    this.scanT -= dt;
    if (this.scanT <= 0) {
      this.scanT = this.stt ? 0.1 : 1.2;
      if (this.radarOn && fm.damage.radar > 0.3) for (const e of w.others) {
        if (!e.alive || (this.stt && e.id !== this.sel)) continue;
        const p = radarSees(w, fm.pos, fm.quat, e, { range: 130e3 * (this.stt ? 1.15 : 1), gimbal: 62 });
        if (p > 0 && w.rand() < p) this.feed(e, 'radar');
      }
    }
    // datalink picture
    this.linkT -= dt;
    if (this.linkT <= 0) {
      this.linkT = 3;
      const a = w.awacs; this.linkUp = !!a?.alive && w.hf.los(a.pos, fm.pos);
      if (this.linkUp) for (const e of w.others) if (e.alive && e !== a && (e.side === own.side || radarSees(w, a.pos, null, e, { range: 330e3 }))) this.feed(e, 'link');
    }
    for (const [id, t] of this.tracks) {
      t.pos.addScaledVector(t.vel, dt);
      t.own = w.time - t.radarT < (this.stt ? 1.5 : 5); t.link = w.time - t.linkT < 7;
      if (!t.own && !t.link || !t.ent.alive) { this.tracks.delete(id); if (id === this.sel) { this.sel = null; this.stt = false; w.bus.emit('trackLost', { id }); } }
    }
    if (this.stt && !this.target?.own) this.stt = false;
    this.updateWarning();
  }
  feed(e, src) {
    let t = this.tracks.get(e.id);
    if (!t) { t = { id: e.id, ent: e, pos: e.pos.clone(), vel: e.vel.clone(), radarT: -99, linkT: -99, first: this.world.time }; this.tracks.set(e.id, t); this.world.bus.emit('newTrack', { track: t, src }); }
    if (src === 'radar' || this.world.time - t.radarT > 1.5) { t.pos.copy(e.pos); t.vel.copy(e.vel); }
    t[src + 'T'] = this.world.time;
    t.iff = e.side === this.world.playerEnt.side ? 'friend' : e.declared ? 'hostile' : 'unknown';
    t.type = t.iff === 'friend' || this.world.time - t.first > 25 ? e.typeName : 'UNKNOWN';
  }
  /** Radar warning receiver and missile approach warning. Bearings are relative to the nose, clockwise. */
  updateWarning() {
    const w = this.world, own = w.playerEnt, rel = p => { d.copy(p).sub(own.pos).applyQuaternion(q.copy(w.fm.quat).conjugate()); return Math.atan2(d.x, -d.z) / DEG; };
    this.rwr.length = 0; this.maws.length = 0;
    for (const e of w.others) if (e.alive && e.side !== own.side && e.radarOnPlayer) this.rwr.push({ id: e.id, brg: rel(e.pos), level: e.radarOnPlayer, label: 'F', range: e.pos.distanceTo(own.pos) });
    for (const m of w.missiles) if (m.target === own) {
      const R = m.pos.distanceTo(own.pos);
      if (m.active && m.type.kind === 'radar') this.rwr.push({ id: m.id, brg: rel(m.pos), level: 3, label: 'M', range: R });
      if (R < 9000 || (m.burning && R < 15000)) this.maws.push({ id: m.id, brg: rel(m.pos), range: R, tti: R / Math.max(50, m.vel.length()) });
    }
  }
  /** Step through tracks: hostiles first, nearest first. */
  cycle() {
    const own = this.world.fm.pos, l = [...this.tracks.values()].filter(t => t.iff !== 'friend').sort((a, b) => a.pos.distanceTo(own) - b.pos.distanceTo(own));
    if (!l.length) return null;
    const i = l.findIndex(t => t.id === this.sel); this.sel = l[(i + 1) % l.length].id; this.stt = false;
    return this.target;
  }
  toggleSTT() { const t = this.target; if (t?.own) { this.stt = !this.stt; return true; } return false; }
}
