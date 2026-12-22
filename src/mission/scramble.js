import { Vector3 } from '../core/three.js';
import { NM, FT, KT, clamp, bearing, headingOf, pad3, wrap360 } from '../core/math.js';
import { Jet } from '../ai/jet.js';
import { FighterBrain } from '../ai/fighter.js';
import { bra, digits } from '../comms/radio.js';

const ME = 'Vajra One', AW = 'Netra', TW = 'Leh Tower', W2 = 'Vajra Two';

export const DIFFICULTY = {
  trainee: { name: 'Trainee', skill: 0.25, bvr: 1, wvr: 1 },
  line: { name: 'Line pilot', skill: 0.55, bvr: 2, wvr: 2 },
  ace: { name: 'Ace', skill: 0.9, bvr: 3, wvr: 2 },
};

/**
 * Vertical-slice sortie: scramble, vector, identify, intercept, recover.
 * `mode`: 'scramble' full mission, 'air' starts on station, 'landing' starts on final, 'free' no opposition.
 */
export class ScrambleMission {
  constructor(world, mode = 'scramble', { bandits = 2, difficulty = 'trainee' } = {}) {
    this.w = world; this.mode = mode; this.phase = 'start'; this.t0 = 0; this.bandits = []; this.nBandits = mode === 'landing' || mode === 'free' ? 0 : bandits; this.level = DIFFICULTY[difficulty];
    this.log = []; this.result = null; this.cleared = false; this.landing = null; this.steer = { pos: new Vector3(), label: '', dist: 0, brg: 0 }; this.flags = {};
    const s = world.sector;
    const a = world.addJet(new Jet('awacs', 'netra', 'blue', AW, s.awacs, 0, 195)); this.awacsOrbit(a);
    const wp = mode === 'air' ? { x: s.cap.x - 300, y: s.cap.alt, z: s.cap.z + 900 } : { x: 9000, y: 7000, z: -2000 };
    if (mode !== 'landing') {
      const j = world.addJet(new Jet('wing', world.airframe, 'blue', W2, wp, 90, 230)); this.wing = j;
      const b = new FighterBrain(j, { mode: 'formation', skill: 0.7, home: new Vector3(0, 7000, 0), bvr: 2, wvr: 2, aggression: 0 }); b.lead = world.playerEnt; b.slot = { x: 350, y: 60, z: 500 }; j.brain = b; world.brains.push(b);
    }
    world.spawn(mode === 'landing' ? 'final' : mode === 'air' ? 'air' : 'runway');
    if (mode === 'landing') { world.fm.stores = { [world.fm.arms.bvr]: 0, [world.fm.arms.wvr]: 2 }; world.weapon = world.fm.arms.wvr; world.fm.tanks = 0; }
    this.bind();
    if (mode === 'air') this.set('vector'); else if (mode === 'landing') this.set('rtb');
  }
  awacsOrbit(j) { const c = this.w.sector.awacs; j.step2 = j.step; const b = { jet: j, step: () => { const a = Math.atan2(j.pos.z - c.z, j.pos.x - c.x) + 0.35; j.dir.set(c.x + Math.cos(a) * 14000 - j.pos.x, c.alt - j.pos.y, c.z + Math.sin(a) * 14000 - j.pos.z).normalize(); j.speedCmd = 190; j.nCmd = 1.6; } }; this.w.brains.push(b); j.pos.y = c.alt; }
  say(from, text, o) { this.w.radio.send(from, text, o); }
  set(p) { this.phase = p; this.t0 = this.w.time; this.w.bus.emit('phase', { phase: p }); }
  get age() { return this.w.time - this.t0; }
  get objective() {
    const w = this.w, f = w.fm;
    switch (this.phase) {
      case 'start': return w.fm.vel.length() > 5 ? 'Full afterburner. Rotate at 135 kt, gear up once climbing.' : 'Cleared for take-off runway 25. Release brakes, full afterburner.';
      case 'climb': return f.gearDown ? 'Positive rate: gear up.' : 'Climb and turn east with the steering cue. Build speed to 350 kt.';
      case 'vector': return this.nBandits ? 'Follow Netra’s vector. Identify before you shoot: weapons are on hold.' : 'Free flight. Request landing when you are ready.';
      case 'engage': return 'Hostile declared. Lock the target and shoot inside the launch zone.';
      case 'rtb': return this.cleared ? (f.gearDown ? 'Fly the approach cue to touchdown on 07.' : 'Gear down below 230 kt, then fly the approach cue.') : 'Return to Leh. Join the approach for runway 07.';
      case 'rollout': return 'On the ground. Hold the centreline and brake to a stop.';
      default: return '';
    }
  }
  bind() {
    const w = this.w, b = w.bus;
    b.on('airborne', () => { if (this.phase === 'start') { this.set('climb'); this.say(TW, 'Vajra One, airborne. Contact Netra. Good hunting.', { delay: 3 }); } });
    b.on('kill', ({ victim, by }) => {
      if (victim.side === 'red') {
        if (by?.id === 'player') { w.stats.kills++; this.say(ME, 'Splash one!', { pri: 3 }); } else { w.stats.wingKills++; this.say(W2, 'Vajra Two, splash one!', { pri: 3 }); }
        if (this.alive.length) this.say(AW, 'Vajra, Netra, splash confirmed. One hostile remains.', { delay: 2, pri: 2 });
      } else if (victim === this.wing) this.say(AW, 'Vajra One, Netra, Vajra Two is down. Rescue is launching.', { pri: 3 });
    });
    b.on('launch', ({ missile: m }) => {
      if (m.shooter === this.wing) this.say(W2, m.type.kind === 'radar' ? 'Vajra Two, Fox Three!' : 'Vajra Two, Fox Two!', { pri: 3 });
      if (m.shooter.side === 'red') { this.declare('fired'); if (m.target === w.playerEnt) this.say(AW, 'Vajra One, missile launch! Defend!', { pri: 4, key: 'inb', gap: 8 }); }
    });
    b.on('playerShot', ({ missile: m }) => this.say(ME, m.type.kind === 'radar' ? 'Vajra One, Fox Three.' : 'Vajra One, Fox Two.', { pri: 3 }));
    b.on('pitbull', ({ missile: m }) => { if (m.shooter === w.playerEnt) { b.emit('ownPitbull'); this.say(ME, 'Vajra One, pitbull.', { pri: 2, key: 'pit', gap: 6 }); } });
    b.on('roe', () => this.say(AW, 'Vajra One, Netra, cease fire! You are not cleared to engage!', { pri: 4, key: 'roe', gap: 10 }));
    b.on('redCommit', ({ target }) => { if (target === w.playerEnt) this.say(AW, 'Vajra One, bogey is turning onto you.', { key: 'commit', gap: 40, pri: 2 }); });
    b.on('damaged', ({ victim }) => { if (victim === this.wing) this.say(W2, 'Vajra Two is hit, still flying.', { pri: 3 }); });
    b.on('playerHit', () => this.say(W2, 'Vajra One, you are trailing smoke. Check your systems.', { delay: 2, pri: 2, key: 'smoke' }));
    b.on('warn', ({ key }) => { if (key === 'BINGO') this.say(ME, 'Vajra One, bingo fuel.', { pri: 2 }); });
    b.on('touchdown', t => this.touchdown(t));
    b.on('playerDown', ({ reason }) => this.finish(false, reason));
  }
  get alive() { return this.bandits.filter(b => b.alive); }
  spawnBandits() {
    const w = this.w;
    for (let i = 0; i < this.nBandits; i++) {
      const p = { x: 121000, y: 9200 + i * 500, z: 6000 + i * 2600 }, j = w.addJet(new Jet('red' + (i + 1), 'flanker', 'red', 'Bogey ' + (i + 1), p, 272, 265));
      const b = new FighterBrain(j, { mode: 'transit', route: [new Vector3(12000, 9000, i * 2600)], skill: this.level.skill, home: new Vector3(200000, 9000, 0), bvr: this.level.bvr, wvr: this.level.wvr });
      j.brain = b; w.brains.push(b); this.bandits.push(j);
    }
  }
  declare(why) {
    if (this.w.roe === 'free') return; this.w.roe = 'free'; for (const b of this.bandits) b.declared = true; for (const t of this.w.sensors.tracks.values()) if (t.ent.side === 'red') t.iff = 'hostile';
    this.say(AW, `Vajra, Netra, ${why === 'fired' ? 'bogeys are shooting' : 'bogeys have crossed the line with no response on guard'}. Declare hostile. Cleared to engage.`, { pri: 4 });
    if (this.phase === 'vector' || this.phase === 'climb') this.set('engage'); this.w.bus.emit('hostile');
  }
  nearest() { const p = this.w.fm.pos; return this.alive.sort((a, b) => a.pos.distanceTo(p) - b.pos.distanceTo(p))[0]; }

  // --- Player radio requests
  bogeyDope() {
    this.say(ME, 'Netra, Vajra One, bogey dope.', { pri: 2, key: 'dope', gap: 4 }); const n = this.nearest();
    if (!n) return this.say(AW, 'Vajra One, Netra, picture clean.', { delay: 1, pri: 2 });
    const b = bra(this.w.fm.pos, n); this.say(AW, `Vajra One, ${b.text}, ${n.declared ? 'hostile' : 'bogey spades'}.`, { say: `Vajra One, ${b.say}, ${n.declared ? 'hostile' : 'bogey, spades'}.`, delay: 1, pri: 2 });
  }
  wingOrder(o) {
    const b = this.wing?.brain; if (!this.wing?.alive) return this.say(ME, 'Vajra Two, status? No reply.', { key: 'wo', gap: 5 });
    if (o === 'engage') {
      const s = this.w.sensors.target?.ent, t = s?.side === 'red' ? s : this.nearest();
      if (!t) return this.say(W2, 'Vajra Two, no joy, clean.', {});
      if (this.w.roe !== 'free') return this.say(W2, 'Vajra Two is ready. Weapons hold, not declared yet.', {});
      this.say(ME, 'Two, engage my target.', { pri: 2 }); this.say(W2, 'Vajra Two, engaging.', { delay: 1, pri: 2 }); b.engage(t);
    } else { this.say(ME, 'Two, rejoin.', { pri: 2 }); this.say(W2, 'Vajra Two, coming back to you.', { delay: 1, pri: 2 }); b.target = null; b.mode = 'formation'; }
  }
  requestLanding() {
    if (this.w.fm.wow) return;
    this.say(ME, 'Leh Tower, Vajra One, inbound, request landing.', { pri: 2, key: 'reql', gap: 6 });
    if (this.phase === 'engage' && this.alive.length) return this.say(TW, 'Vajra One, field is under air threat. Hold clear.', { delay: 1 });
    if (this.phase !== 'rtb') this.set('rtb');
    const wd = this.w.baseWind; this.cleared = true;
    this.say(TW, `Vajra One, Leh Tower, runway 07, wind ${pad3(wd.from)} at ${Math.round(wd.speed / KT)}. Offset final 093, turn at two kilometres. Report gear.`, { say: `Vajra One, Leh Tower, runway zero seven, wind ${digits(pad3(wd.from))} at ${Math.round(wd.speed / KT)}. Offset final zero niner three. Report gear.`, delay: 1, pri: 2 });
  }

  update() {
    const w = this.w, f = w.fm, il = w.ilsRead, age = this.age;
    this.updateSteer();
    if (this.phase === 'start') {
      if (!this.flags.clr) { this.flags.clr = 1; const wd = w.baseWind; this.say(AW, 'Vajra flight, scramble, scramble. Two unknown aircraft inbound from the east.', { delay: 1.5, pri: 2 }); this.say(TW, `Vajra One, Leh Tower, wind ${pad3(wd.from)} at ${Math.round(wd.speed / KT)}, runway 25, cleared for take-off.`, { say: `Vajra One, Leh Tower, wind ${digits(pad3(wd.from))} at ${Math.round(wd.speed / KT)}, runway two five, cleared for take off.`, delay: 5, pri: 2 }); this.say(W2, 'Vajra Two is airborne, holding overhead.', { delay: 12 }); }
    }
    if (this.phase === 'climb' && age > 9) { if (this.nBandits) this.spawnBandits(); this.set('vector'); }
    if (this.phase === 'vector') {
      if (!this.nBandits) { if (!this.flags.free) { this.flags.free = 1; this.say(AW, 'Vajra One, Netra, picture clean. The sector is yours.', { delay: 1 }); } }
      else {
        if (!this.bandits.length) this.spawnBandits();
        const n = this.nearest();
        if (!this.flags.vec && age > 3) { this.flags.vec = 1; const b = bra(f.pos, n); this.say(AW, `Vajra One, Netra, radar contact. Vector ${pad3(b.b)}, climb 30 thousand. Two bogeys, ${b.text}.`, { say: `Vajra One, Netra, radar contact. Vector ${digits(pad3(b.b))}, climb three zero thousand. Two bogeys, ${b.say}.`, pri: 2 }); this.say(ME, 'Vajra One, wilco.', { delay: 2 }); }
        else if (this.flags.vec && age > 34) { const b = bra(f.pos, n); if (this.say2 = w.radio.send(AW, `Vajra One, ${b.text}.`, { say: `Vajra One, ${b.say}.`, key: 'upd', gap: 34 })); }
        if (n && n.pos.x < w.sector.line + 14000 && !this.flags.warn) { this.flags.warn = 1; this.say('Guard', 'Unidentified aircraft, you are approaching controlled airspace. Turn back immediately.', { pri: 3 }); }
        if (n && n.pos.x < w.sector.line) this.declare('line');
      }
    }
    if (this.phase === 'engage') {
      const n = this.nearest();
      if (n) {
        const R = n.pos.distanceTo(f.pos);
        if (R < 9500 && !this.flags.merge) { this.flags.merge = 1; this.say(AW, 'Vajra One, merge, merge.', { pri: 3 }); }
        if (R > 9500) { const b = bra(f.pos, n); w.radio.send(AW, `Vajra One, hostile ${b.text}.`, { say: `Vajra One, hostile, ${b.say}.`, key: 'upd', gap: 26 }); }
        if (!this.flags.wingGo && age > 6 && this.wing?.alive) { this.flags.wingGo = 1; const o = this.alive.find(x => x !== n) ?? n; this.wing.brain.engage(o); this.say(W2, 'Vajra Two, committing on the trailer.', { delay: 2 }); }
        for (const b of this.alive) if (b.brain.mode === 'egress' && b.pos.x > 118000) { b.gone = true; b.alive = false; this.flags.fled = (this.flags.fled ?? 0) + 1; }
      } else if (age > 2 && !this.flags.clean) {
        this.flags.clean = 1; this.say(AW, 'Vajra, Netra, picture clean. Good work. RTB Leh.', { delay: 4, pri: 2 }); this.set('rtb');
        if (this.wing?.alive) { this.wing.brain.target = null; this.wing.brain.mode = 'formation'; }
      }
    }
    if (this.phase === 'rtb' && !f.wow) {
      if (!this.cleared && il.dme < 45000) this.requestLanding();
      if (this.cleared && il.valid) {
        if (w.ils.established(il) && il.outer && !this.flags.est) { this.flags.est = 1; this.say(TW, 'Vajra One, on course, on glidepath. Continue.', {}); }
        if (il.d < 9500 && !f.gearDown && Math.abs(il.lat) < 1500) this.say(TW, 'Vajra One, check gear!', { key: 'gear', gap: 9, pri: 3 });
        if (il.d < 7500 && f.gearDown && !this.flags.land && Math.abs(il.lat) < 900) { this.flags.land = 1; this.say(TW, 'Vajra One, gear checked, runway 07, cleared to land.', { say: 'Vajra One, gear checked, runway zero seven, cleared to land.', pri: 3 }); }
        if (il.outer && il.d < 9000 && il.d > 2600) {
          if (il.gsDeg < -0.9) this.say(TW, 'Below glidepath, correct up.', { key: 'low', gap: 9 }); else if (il.gsDeg > 1.3) this.say(TW, 'High on glidepath.', { key: 'low', gap: 9 });
        }
        if (il.outer && il.d < 2600 && !this.flags.turn) { this.flags.turn = 1; this.say(TW, 'Turn left now, runway 07 in sight.', { say: 'Turn left now, runway zero seven.', pri: 3 }); }
        if (!il.outer && il.d < 700 && il.d > 100 && (Math.abs(il.lat) > 70 || il.gs > 80) && f.agl > 20) this.goAround();
        if (il.d < -900 && f.agl > 15) this.goAround();
      }
    }
    if (this.phase === 'rollout') {
      if (!f.wow && f.agl > 25) { this.set('rtb'); this.resetApproach(); }
      else if (f.vel.length() < 4) { this.finish(true, 'Landed'); }
    }
  }
  resetApproach() { for (const k of ['est', 'land', 'turn']) this.flags[k] = 0; }
  goAround() { if (this.w.radio.send(TW, 'Vajra One, go around, I say again, go around!', { key: 'ga', gap: 25, pri: 4 })) { this.resetApproach(); this.w.bus.emit('goAround'); } }
  touchdown(t) {
    if (this.phase === 'start' || this.phase === 'climb' || this.phase === 'done') return;
    const rc = this.w.hf.runwayCoords(t.x, t.z), b = this.w.hf.base, along = rc.s + b.length / 2;
    if (!this.landing) this.landing = { sink: t.sink, off: rc.o, along, speed: this.w.fm.cas, on: this.w.hf.onRunway(t.x, t.z), bounce: 0 }; else this.landing.bounce++;
    if (this.landing.on) { this.set('rollout'); if (!this.landing.bounce) this.say(TW, 'Vajra One, touchdown. Roll out to the end.', { say: 'Vajra One, touchdown.', delay: 1 }); }
  }
  /** Steering cue for HUD, map and autopilot. */
  updateSteer() {
    const w = this.w, f = w.fm, s = this.steer;
    const t = w.sensors.target, n = this.nearest();
    if (this.phase === 'start') { const p = w.hf.runwayPoint(-9000); s.pos.set(p.x, 4900, p.z); s.label = 'DEP'; }
    else if (this.phase === 'climb' || (this.phase === 'vector' && !n)) { s.pos.set(w.sector.cap.x, w.sector.cap.alt, w.sector.cap.z); s.label = 'CAP'; }
    else if ((this.phase === 'vector' || this.phase === 'engage') && (t || n)) { const x = t && t.iff !== 'friend' ? t : n; if (x) { s.pos.copy(x.pos).addScaledVector(x.vel, clamp(x.pos.distanceTo(f.pos) / 900, 0, 40)); s.pos.y = Math.max(s.pos.y, 7500); s.label = 'TGT'; } }
    else if (this.phase === 'rtb') this.recoverySteer(s);
    s.dist = Math.hypot(s.pos.x - f.pos.x, s.pos.z - f.pos.z); s.brg = bearing(f.pos, s.pos);
  }
  /** Arrive west of the field, high, then drop onto the offset final. */
  recoverySteer(s) {
    const w = this.w, f = w.fm, il = w.ilsRead;
    const iaf = w.ils.point(23500, this._iaf ??= new Vector3());
    if (this.onFinal && (il.d > 26500 || Math.abs(il.locDeg) > 20 || il.d < -1500)) this.onFinal = false;
    if (!this.onFinal && il.outer && il.d > 5000 && il.d < 24500 && Math.abs(il.lat) < 1600 && Math.abs(il.hdgErr) < 70 && il.gs < 900) this.onFinal = true;
    if (this.onFinal) { s.pos.copy(w.ils.point(Math.max(il.d - 1500, 0))); s.label = 'ILS'; this.leg = 0; return; }
    // joining leg: a point beyond the initial fix gives room to turn inbound
    const gate = this._gate ??= new Vector3(); gate.copy(iaf); gate.x -= 6000; gate.z -= 7000; gate.y = Math.max(iaf.y + 500, w.hf.height(gate.x, gate.z) + 900);
    if (f.pos.distanceTo(gate) < 3500) this.leg = 1;
    if (this.leg === 1 && Math.hypot(f.pos.x - iaf.x, f.pos.z - iaf.z) > 16000) this.leg = 0;
    if (this.leg) { s.pos.copy(w.ils.point(20500)); s.label = 'IAF'; }
    else { s.pos.copy(gate); if (Math.hypot(f.pos.x - gate.x, f.pos.z - gate.z) > 14000) s.pos.y = 7000; s.label = 'JOIN'; }
  }
  finish(ok, reason) {
    if (this.result) return; const w = this.w, f = w.fm, st = w.stats, L = this.landing, items = [];
    const add = (label, pts, max, note) => items.push({ label, pts: Math.round(pts), max, note });
    if (this.nBandits) {
      const neutral = this.nBandits - this.alive.length;
      add('Intercept', 40 * neutral / this.nBandits, 40, `${st.kills} by you, ${st.wingKills} by Vajra Two`);
      add('Rules of engagement', st.roe ? 0 : 15, 15, st.roe ? 'Fired before the hostile declaration' : 'No early shots');
      add('Survivability', clamp(1 - st.hits * 0.5) * 10 + (this.wing?.alive ? 5 : 0), 15, st.hits ? `Hit ${st.hits} time${st.hits > 1 ? 's' : ''}` : this.wing?.alive ? 'Flight intact' : 'Wingman lost');
    }
    if (ok && L) {
      const fpm = L.sink * 196.85, a = clamp(1 - Math.max(0, fpm - 350) / 800) * 12, b = clamp(1 - Math.max(0, Math.abs(L.off) - 2) / 14) * 9, c = clamp(1 - Math.max(0, Math.abs(L.along - 380) - 180) / 700) * 9;
      add('Landing', a + b + c - L.bounce * 2, 30, `${Math.round(fpm)} ft/min, ${Math.abs(L.off).toFixed(1)} m off centre, ${Math.round(L.along)} m past threshold`);
    } else add('Landing', 0, 30, ok ? '' : reason);
    const got = items.reduce((s, i) => s + Math.max(0, i.pts), 0), max = items.reduce((s, i) => s + i.max, 0);
    this.result = { ok, reason, items, score: Math.round(got / max * 100), time: w.time, fuel: f.fuelTotal, mode: this.mode }; this.set('done'); w.bus.emit('result', this.result);
  }
}
