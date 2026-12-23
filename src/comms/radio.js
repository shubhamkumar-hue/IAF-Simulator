import { NM, FT, bearing, headingOf, wrap360, pad3 } from '../core/math.js';

const DIG = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'niner'];
export const digits = s => String(s).split('').map(c => DIG[c] ?? c).join(' ');

/** One frequency, one speaker at a time: queued by priority, stale calls dropped. */
export class Radio {
  constructor(world) { this.world = world; this.q = []; this.busyUntil = 0; this.hold = null; this.log = []; this.last = {}; }
  /** say = spoken form when it differs from the caption. key + gap stop repeats. */
  send(from, text, { say = text, pri = 1, key = null, gap = 20, ttl = 25, delay = 0 } = {}) {
    const t = this.world.time;
    if (key && t - (this.last[key] ?? -999) < gap) return false;
    if (key) this.last[key] = t;
    this.q.push({ from, text, say, pri, at: t + delay, ttl }); return true;
  }
  update() {
    const t = this.world.time;
    this.q = this.q.filter(m => t - m.at < m.ttl);
    if (t < this.busyUntil || (this.hold?.() && t < this.busyUntil + 5)) return;
    const ready = this.q.filter(m => m.at <= t); if (!ready.length) return;
    ready.sort((a, b) => b.pri - a.pri || a.at - b.at);
    const m = ready[0]; this.q.splice(this.q.indexOf(m), 1);
    const dur = 0.9 + m.say.split(' ').length * 0.3; this.busyUntil = t + dur + 0.35;
    const entry = { t, from: m.from, text: m.text, say: m.say, dur }; this.log.push(entry); this.world.bus.emit('radio', entry);
  }
}

/** Bearing, range, altitude, aspect, in the order a controller gives it. */
export function bra(from, tgt) {
  const b = bearing(from, tgt.pos), r = Math.hypot(tgt.pos.x - from.x, tgt.pos.z - from.z) / NM, alt = Math.round(tgt.pos.y / FT / 1000);
  const off = Math.abs(((headingOf(tgt.vel) - wrap360(b + 180) + 540) % 360) - 180);
  const asp = off < 30 ? 'hot' : off < 70 ? 'flanking' : off < 110 ? 'beaming' : 'cold';
  const rr = Math.max(1, Math.round(r));
  return { b, r, alt, asp, text: `BRA ${pad3(b)}/${rr}, ${alt} thousand, ${asp}`, say: `BRA ${digits(pad3(b))}, ${rr} miles, ${alt} thousand, ${asp}` };
}
