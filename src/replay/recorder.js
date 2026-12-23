import { Quaternion, Vector3 } from '../core/three.js';
import { KT, FT } from '../core/math.js';

const RATE = 10, r3 = v => Math.round(v * 1000) / 1000, r1 = v => Math.round(v * 10) / 10;
const pack = (p, q) => [r1(p.x), r1(p.y), r1(p.z), r3(q.x), r3(q.y), r3(q.z), r3(q.w)];

/** Records the sortie at 10 Hz as plain JSON and plays it back through the same view interface as the live world. */
export class Recorder {
  constructor(world) {
    this.world = world; this.frames = []; this.events = []; this.next = 0;
    const ev = { airborne: 'Airborne', hostile: 'Hostile declared', playerShot: 'Shot', kill: 'Kill', playerHit: 'Hit taken', touchdown: 'Touchdown', playerDown: 'Lost' };
    for (const k in ev) world.bus.on(k, d => this.events.push({ t: r3(world.time), label: ev[k] + (d.missile ? ' ' + d.missile.type.name : ''), pos: d.victim ? [d.victim.pos.x, d.victim.pos.y, d.victim.pos.z].map(r1) : null, k }));
    world.bus.on('detonate', d => this.events.push({ t: r3(world.time), k: 'boom', pos: [d.pos.x, d.pos.y, d.pos.z].map(r1) })); world.bus.on('radio', m => this.events.push({ t: r3(m.t), k: 'radio', from: m.from, text: m.text }));
  }
  update() {
    const w = this.world; if (w.time < this.next) return; this.next = w.time + 1 / RATE; const f = w.fm;
    this.frames.push({ t: r3(w.time), p: pack(f.pos, f.quat), s: [r1(f.cas / KT), r1(f.gLoad), r1(f.alpha), r3(f.mach), r3(f.gear), r3(f.ab), r3(f.controls.throttle), Math.round(f.fuelTotal), f.stores[f.arms.bvr] ?? 0, f.stores[f.arms.wvr] ?? 0, f.tanks],
      j: w.jets.map(j => [j.id, j.type, ...pack(j.pos, j.quat), j.afterburner ? 1 : 0, j.dying ? 1 : 0]), m: w.missiles.map(m => [m.id, m.key, r1(m.pos.x), r1(m.pos.y), r1(m.pos.z), r1(m.vel.x), r1(m.vel.y), r1(m.vel.z), m.burning ? 1 : 0, m.t < m.type.boost[1] ? 1 : 0, m.shooter.id === 'player' ? 1 : 0]) });
  }
  data(meta) { return { v: 1, meta, frames: this.frames, events: this.events }; }
}
export function telemetryCsv(rec) {
  return ['time_s,x_m,alt_ft,z_m,cas_kt,g,aoa_deg,mach,gear,afterburner,throttle,fuel_kg', ...rec.frames.filter((_, i) => i % RATE === 0).map(f => [f.t, f.p[0], Math.round(f.p[1] / FT), f.p[2], ...f.s.slice(0, 8)].join())].join('\n');
}
export class Replay {
  constructor(rec) { this.rec = rec; this.t = rec.frames[0]?.t ?? 0; this.end = rec.frames.at(-1)?.t ?? 0; this.ents = new Map(); this.player = { pos: new Vector3(), quat: new Quaternion(), vel: new Vector3(), stores: {} }; this.i = 0; this.ev = 0; }
  seek(t) { this.t = Math.min(Math.max(t, this.rec.frames[0].t), this.end); this.ev = this.rec.events.findIndex(e => e.t > this.t); if (this.ev < 0) this.ev = this.rec.events.length; }
  step(dt) { const a = this.t; this.t = Math.min(this.t + dt, this.end); const out = []; while (this.ev < this.rec.events.length && this.rec.events[this.ev].t <= this.t) out.push(this.rec.events[this.ev++]); return a === this.t ? [] : out; }
  view() {
    const F = this.rec.frames; let lo = 0, hi = F.length - 1; while (lo < hi - 1) { const m = (lo + hi) >> 1; F[m].t <= this.t ? (lo = m) : (hi = m); } const a = F[lo], b = F[Math.min(lo + 1, F.length - 1)], h = Math.max(b.t - a.t, 0.001), k = Math.min(Math.max((this.t - a.t) / h, 0), 1);
    const q2 = new Quaternion(), mix = (o, x, y, off = 0) => { o.pos.set(x[off], x[off + 1], x[off + 2]).lerp(q3.set(y[off], y[off + 1], y[off + 2]), k); o.vel.set(y[off] - x[off], y[off + 1] - x[off + 1], y[off + 2] - x[off + 2]).divideScalar(h); o.quat.set(x[off + 3], x[off + 4], x[off + 5], x[off + 6]).normalize().slerp(q2.set(y[off + 3], y[off + 4], y[off + 5], y[off + 6]).normalize(), k); };
    const p = this.player; mix(p, a.p, b.p); const s = a.s; Object.assign(p, { cas: s[0], g: s[1], alpha: s[2], mach: s[3], gear: s[4], ab: s[5], stores: { [this.rec.meta.arms.bvr]: s[8], [this.rec.meta.arms.wvr]: s[9] }, tanks: s[10], smoking: false, crashed: this.rec.meta.lost && this.t >= this.end - 0.05 });
    const ent = id => this.ents.get(id) ?? this.ents.set(id, { id, pos: new Vector3(), quat: new Quaternion(), vel: new Vector3() }).get(id);
    const jets = a.j.map(x => { const y = b.j.find(z => z[0] === x[0]) ?? x, o = ent(x[0]); mix(o, x, y, 2); o.type = x[1]; o.ab = x[9]; o.dying = x[10]; return o; }), missiles = a.m.map(x => { const y = b.m.find(z => z[0] === x[0]) ?? x, o = ent(x[0]); o.pos.set(x[2], x[3], x[4]).lerp(q3.set(y[2], y[3], y[4]), k); o.vel.set(x[5], x[6], x[7]); o.key = x[1]; o.burning = !!x[8]; o.boost = !!x[9]; o.own = !!x[10]; return o; });
    return { t: this.t, player: p, jets, missiles, cms: [], bullets: [] };
  }
}
const q3 = new Vector3();
/** Last sortie is kept in this browser only. */
const db = () => new Promise((ok, no) => { const r = indexedDB.open('himalayan-scramble', 1); r.onupgradeneeded = () => r.result.createObjectStore('replay'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
export async function saveReplay(rec) { try { const d = await db(); d.transaction('replay', 'readwrite').objectStore('replay').put(rec, 'last'); } catch {} }
export async function loadReplay() { try { const d = await db(); return await new Promise(ok => { const r = d.transaction('replay').objectStore('replay').get('last'); r.onsuccess = () => ok(r.result ?? null); r.onerror = () => ok(null); }); } catch { return null; } }
