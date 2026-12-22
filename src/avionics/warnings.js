import { Vector3 } from '../core/three.js';
import { KT } from '../core/math.js';
const p = new Vector3();

/** Watches aircraft state and publishes edge-triggered cautions on the bus. */
export class Warnings {
  constructor(world) { this.world = world; this.on = {}; this.t = 0; this.bingo = world.fm.a.bingo; this.acked = true; this.master = false; }
  set(key, active, level = 'caution') {
    if (active && !this.on[key]) { this.on[key] = level; this.world.bus.emit('warn', { key, level }); if (level !== 'info') this.master = true; }
    if (!active && this.on[key]) { delete this.on[key]; this.world.bus.emit('warnClear', { key }); }
  }
  ack() { this.master = false; }
  update(dt) {
    const w = this.world, f = w.fm; this.t -= dt; if (this.t > 0) return; this.t = 0.1;
    const air = !f.wow && f.agl > 3, ils = w.ilsRead;
    const landing = f.gearDown && ils && ils.d < 9000 && Math.abs(ils.lat) < 700;
    let pull = false;
    if (air && !landing) for (let s = 1.5; s <= 7; s += 0.5) { p.copy(f.pos).addScaledVector(f.vel, s); if (p.y < w.hf.height(p.x, p.z) + 45) { pull = true; break; } }
    if (air && landing && f.vs - f.tas * 0.03 < -13 && f.agl < 250) pull = true;
    if (air && !f.gearDown && w.time < w.airborneAt + 25) pull = pull && f.vs < -4;
    this.set('PULL UP', pull, 'warning');
    this.set('STALL', air && f.tas > 15 && (f.alpha > 31 || (f.stallMargin < 2 && f.cas / KT < 165) || (f.gearDown && f.agl > 15 && f.alpha > 18)), 'warning');
    this.set('OVER G', f.gLoad > f.nzMax + 0.4 || f.gLoad < -3.2, 'warning');
    this.set('BINGO', f.fuelTotal < this.bingo);
    this.set('FUEL LOW', f.fuelTotal < this.bingo * 0.4, 'warning');
    this.set('GEAR', air && !f.gearDown && f.agl < 250 && f.cas / KT < 190 && f.vs < 0 && w.time > w.airborneAt + 60);
    this.set('OVERSPEED', f.cas / KT > f.a.neverExceedKt || (f.gear > 0.1 && f.cas / KT > 260));
    this.set('L ENG', f.damage.engineL < 0.6); this.set('R ENG', f.damage.engineR < 0.6);
    this.set('HYD', f.damage.controls < 0.7); this.set('FUEL LEAK', f.damage.fuelLeak > 0); this.set('RADAR', f.damage.radar < 0.4);
    this.set('MISSILE', w.sensors.maws.length > 0, 'warning');
  }
}
