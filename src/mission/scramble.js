import { Vector3 } from '../core/three.js';
import { NM, FT, KT, DEG, clamp, bearing, headingOf, pad3, wrap360, dirFrom } from '../core/math.js';
import { Jet } from '../ai/jet.js';
import { FighterBrain } from '../ai/fighter.js';
import { bra, digits } from '../comms/radio.js';
import { BORDERS, beyond, nearestOn } from '../data/borders.js';
import { GroundStart } from './groundstart.js';

const ME = 'Vajra One', AW = 'Netra', TW = 'Leh Tower', W2 = 'Vajra Two', VIP = 'Air India One';
/** Opposing air forces by threat axis: Pakistan beyond the LOC, China beyond the LAC. Types alternate through a wave. */
const FACTIONS = { paf: { name: 'PAF', types: ['jf17', 'f16', 'jf17'] }, plaaf: { name: 'PLAAF', types: ['j11', 'j11', 'j10'] } };
const COUNT = ['no', 'one', 'two', 'three', 'four', 'five', 'six'];

export const DIFFICULTY = {
  trainee: { name: 'Trainee', skill: 0.25, bvr: 1, wvr: 1 },
  line: { name: 'Line pilot', skill: 0.55, bvr: 2, wvr: 2 },
  ace: { name: 'Ace', skill: 0.9, bvr: 3, wvr: 2 },
};
/** Bandits per wave, by mode and difficulty. */
const WAVES = {
  scramble: { trainee: [2], line: [2], ace: [2] }, air: { trainee: [2], line: [2], ace: [2] },
  alert: { trainee: [2, 2, 3], line: [2, 3, 4], ace: [3, 4, 4] },
  escort: { trainee: [2, 2], line: [2, 3], ace: [3, 4] },
  dogfight: { trainee: [2], line: [2], ace: [3] },
};

/**
 * Sorties. `mode`:
 *  'scramble' take off, intercept, land; 'air' start on station; 'landing' start on final; 'free' no opposition;
 *  'alert' base on alert, sirens, waves of hostiles from the LOC side, land when the sector is clear;
 *  'escort' fly close escort on Air India One, the VVIP Boeing 777, through an ambush; 'dogfight' start close with weapons free.
 * Threats come along an axis from Leh: east for the classic sortie, north-west (the LOC side) for alert and escort.
 * The line on that axis is a game device for the hostile declaration, not a boundary.
 */
export class ScrambleMission {
  constructor(world, mode = 'scramble', { bandits = 2, difficulty = 'trainee', start } = {}) {
    this.w = world; this.mode = mode; this.phase = 'start'; this.t0 = 0; this.bandits = []; this.level = DIFFICULTY[difficulty] ?? DIFFICULTY.trainee;
    this.waves = mode === 'landing' || mode === 'free' ? [] : (WAVES[mode]?.[difficulty] ?? [bandits]); this.wave = 0; this.nBandits = this.waves.reduce((a, b) => a + b, 0); this.nextWaveAt = null;
    this.log = []; this.result = null; this.cleared = false; this.landing = null; this.steer = { pos: new Vector3(), label: '', dist: 0, brg: 0 }; this.flags = {};
    const s = world.sector, loc = mode === 'alert' || mode === 'escort';
    this.axis = loc ? { brg: 320, line: 108000, label: 'LOC (approx.)', side: 'the LOC', from: 'the north-west', border: BORDERS.loc } : { brg: 90, line: s.line, label: 'Commit line (notional)', side: 'the line', from: 'the east' };
    this.faction = FACTIONS[loc ? 'paf' : 'plaaf']; this.close = { t: 0, near: 0, last: 0 };
    const a = world.addJet(new Jet('awacs', 'netra', 'blue', AW, s.awacs, 0, 195)); this.awacsOrbit(a);
    const wp = mode === 'air' || mode === 'dogfight' ? { x: s.cap.x - 300, y: s.cap.alt, z: s.cap.z + 900 } : { x: 9000, y: 7000, z: -2000 };
    if (mode !== 'landing') {
      const j = world.addJet(new Jet('wing', world.airframe, 'blue', W2, wp, 90, 230)); this.wing = j;
      const b = new FighterBrain(j, { mode: 'formation', skill: 0.7, home: new Vector3(0, 7000, 0), bvr: world.unlimited ? 99 : 2, wvr: world.unlimited ? 99 : 2, aggression: 0 }); b.lead = world.playerEnt; b.slot = { x: 350, y: 60, z: 500 }; j.brain = b; world.brains.push(b);
    }
    world.spawn(mode === 'landing' ? 'final' : mode === 'air' || mode === 'dogfight' || mode === 'escort' ? 'air' : 'runway');
    if (mode === 'landing') { world.fm.stores = { [world.fm.arms.bvr]: 0, [world.fm.arms.wvr]: 2 }; world.weapon = world.fm.arms.wvr; world.fm.tanks = 0; }
    if (start === 'base' && (mode === 'scramble' || mode === 'alert')) world.start = new GroundStart(world);       // cold jet on the ORP
    if (mode === 'escort') this.setupEscort();
    this.bind();
    if (mode === 'air') this.set('vector'); else if (mode === 'landing') this.set('rtb'); else if (mode === 'escort') this.set('escort');
    else if (mode === 'dogfight') { this.spawnBandits(); this.declare('fight'); this.set('engage'); }
  }
  /** Unit vector from Leh towards the threat, the perpendicular, and a point on that frame. */
  get dir() { const d = dirFrom(this.axis.brg); return { x: d.x, z: d.z }; }
  at(along, lat = 0, y = 9000) { const d = this.dir; return new Vector3(d.x * along - d.z * lat, y, d.z * along + d.x * lat); }
  along(p) { const d = this.dir; return p.x * d.x + p.z * d.z; }
  awacsOrbit(j) { const c = this.w.sector.awacs; j.step2 = j.step; const b = { jet: j, step: () => { const a = Math.atan2(j.pos.z - c.z, j.pos.x - c.x) + 0.35; j.dir.set(c.x + Math.cos(a) * 14000 - j.pos.x, c.alt - j.pos.y, c.z + Math.sin(a) * 14000 - j.pos.z).normalize(); j.speedCmd = 190; j.nCmd = 1.6; } }; this.w.brains.push(b); j.pos.y = c.alt; }
  /** VVIP transport flies east to west past Leh; the player and Vajra Two start in close escort. */
  setupEscort() {
    const w = this.w, start = new Vector3(-6000, 8600, -1000), dest = new Vector3(-112000, 8600, -26000), hdg = bearing(start, dest);
    const v = w.addJet(new Jet('vip', 'vip', 'blue', VIP, start, hdg, 235)); this.vip = v; v.declared = false; this.dest = dest;
    let cmT = 0;
    w.brains.push({ jet: v, step: (dt, world) => {
      if (!v.alive) return; v.dir.copy(dest).sub(v.pos); v.dir.y = clamp((8600 - v.pos.y) / 4000, -0.1, 0.1); v.dir.normalize(); v.speedCmd = 235; v.nCmd = 1.5;
      const m = world.missiles.find(x => x.target === v && x.pos.distanceTo(v.pos) < 7000); cmT -= dt;
      if (m) { v.nCmd = 2; if (cmT <= 0) { cmT = 1.1; world.release(v, m.type.kind === 'ir' ? 'flare' : 'chaff'); } }
    } });
    const h = dirFrom(hdg), right = { x: -h.z, z: h.x };
    w.placeAir(new Vector3(start.x - h.x * 60 + right.x * 120, start.y + 15, start.z - h.z * 60 + right.z * 120), hdg, 235);       // off the right wingtip
    this.wing.pos.set(start.x - h.x * 90 - right.x * 140, start.y + 20, start.z - h.z * 90 - right.z * 140); this.wing.vel.set(h.x * 235, 0, h.z * 235);
    this.wing.brain.lead = v; this.wing.brain.slot = { x: -140, y: 20, z: 90 };                                                          // Vajra Two holds the left wing
  }
  say(from, text, o) {
    const b = this.w.hf.base;
    if (b.name !== 'Leh') { const T = `${b.name} Tower`, sp = r => r.split('').map(c => ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'niner'][+c]).join(' '), fix = t => t.replace(/Leh Tower/g, T).replace(/runway 25/g, `runway ${b.takeoff}`).replace(/runway 07/g, `runway ${b.landing}`).replace(/RTB Leh/g, `RTB ${b.name}`).replace(/scramble from Leh/gi, `scramble from ${b.name}`);
      if (from === 'Leh Tower') from = T; text = fix(text); if (o?.say) o = { ...o, say: fix(o.say).replace(/runway two five/g, `runway ${sp(b.takeoff)}`).replace(/runway zero seven/g, `runway ${sp(b.landing)}`) }; }
    this.w.radio.send(from, text, o);
  }
  /** Fast travel: the flight jumps ahead in clean cruise, `dist` short of `to`, heading for it. */
  jumpTo(to, dist, alt = 9000) {
    const w = this.w, f = w.fm, h = dirFrom(bearing(f.pos, to)), p = new Vector3(to.x - h.x * dist, 0, to.z - h.z * dist); p.y = Math.max(alt, w.hf.height(p.x, p.z) + 2500);
    w.missiles = w.missiles.filter(m => m.shooter !== w.playerEnt); w.placeAir(p, bearing(p, to), 265); f.gearDown = false; f.gear = 0; f.flap = 0; f.flapsDown = false; f.controls.throttle = 0.85;
    const hh = dirFrom(bearing(p, to)); if (this.wing?.alive && this.wing.brain?.lead === w.playerEnt) { this.wing.pos.set(p.x - hh.x * 500 - hh.z * 350, p.y + 60, p.z - hh.z * 500 + hh.x * 350); this.wing.vel.set(hh.x * 265, 0, hh.z * 265); }
    w.bus.emit('banner', { title: 'Skipped ahead', sub: `${Math.round(dist / 1000)} km from the target area` }); return p;
  }
  get canSkip() { const w = this.w; if (w.fm.wow || w.start && !w.start.done) return false; return (this.phase === 'climb' || this.phase === 'vector') && (!this.nearest() || this.nearest().pos.distanceTo(w.fm.pos) > 35000); }
  skipTransit() {
    if (!this.canSkip) return false; if (this.nBandits && !this.wave) this.spawnBandits();
    const n = this.nearest(); this.jumpTo(n ? n.pos : new Vector3(this.w.sector.cap.x, 0, this.w.sector.cap.z), n ? 30000 : 3000); if (this.phase === 'climb') this.set('vector'); return true;
  }
  set(p) { this.phase = p; this.t0 = this.w.time; this.w.bus.emit('phase', { phase: p }); }
  get age() { return this.w.time - this.t0; }
  get objective() {
    const w = this.w, f = w.fm;
    switch (this.phase) {
      case 'start': return w.fm.vel.length() > 5 ? 'Full afterburner. Rotate at 135 kt, gear up once climbing.' : this.mode === 'alert' ? 'SCRAMBLE! Sirens at Leh. Release brakes, full afterburner, runway 25.' : 'Cleared for take-off runway 25. Release brakes, full afterburner.';
      case 'climb': return f.gearDown ? 'Positive rate: gear up.' : 'Climb and turn with the steering cue. Build speed to 350 kt.';
      case 'vector': return this.nBandits ? (w.roe === 'free' ? 'Follow Netra’s vector. Hostiles declared: cleared to engage.' : 'Follow Netra’s vector. Identify before you shoot: weapons are on hold.') : 'Free flight. Request landing when you are ready.';
      case 'engage': return this.mode === 'escort' ? `Hostiles are going for ${VIP}. Kill them before they get a shot.` : 'Hostile declared. Lock the target and shoot inside the launch zone.';
      case 'lull': return `Picture clean for now. Hold near the CAP: Netra expects wave ${this.wave + 1} of ${this.waves.length}.`;
      case 'escort': return `Fly beside ${VIP} (blue circle, VIP on the HUD). Stay within 3 km and watch ${this.axis.side} to the ${this.axis.from.replace('the ', '')}.`;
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
        if (by?.id === 'player') { w.stats.kills++; this.say(ME, 'Splash one!', { pri: 3 }); } else { w.stats.wingKills++; const cs = by?.side === 'blue' && by.callsign ? by.callsign : W2; this.say(cs, `${cs}, splash one!`, { pri: 3 }); }
        const n = this.alive.length; if (n) this.say(AW, `Vajra, Netra, splash confirmed. ${COUNT[n] ?? n} hostile${n > 1 ? 's' : ''} remain${n > 1 ? '' : 's'}.`, { delay: 2, pri: 2 });
      } else if (victim === this.wing) this.say(AW, 'Vajra One, Netra, Vajra Two is down. Rescue is launching.', { pri: 3 });
      else if (victim === this.vip) { this.say(AW, `All stations, Netra. ${VIP} is down. I say again, ${VIP} is down.`, { pri: 5 }); setTimeoutSim(w, 5, () => this.finish(false, `${VIP}, the VVIP flight, was shot down`)); }
    });
    b.on('launch', ({ missile: m }) => {
      if (m.shooter === this.wing) this.say(W2, m.type.kind === 'radar' ? 'Vajra Two, Fox Three!' : 'Vajra Two, Fox Two!', { pri: 3 });
      if (m.shooter.side === 'red') { this.declare('fired'); if (m.target === w.playerEnt) this.say(AW, 'Vajra One, missile launch! Defend!', { pri: 4, key: 'inb', gap: 8 }); else if (m.target === this.vip) this.say(VIP, `${VIP}, missile inbound, missile inbound! Defending!`, { pri: 4, key: 'vipm', gap: 8 }); }
    });
    b.on('playerShot', ({ missile: m }) => this.say(ME, m.type.kind === 'radar' ? 'Vajra One, Fox Three.' : 'Vajra One, Fox Two.', { pri: 3, key: 'fox', gap: 3 }));
    b.on('pitbull', ({ missile: m }) => { if (m.shooter === w.playerEnt) { b.emit('ownPitbull'); this.say(ME, 'Vajra One, pitbull.', { pri: 2, key: 'pit', gap: 6 }); } });
    b.on('roe', () => this.say(AW, 'Vajra One, Netra, cease fire! You are not cleared to engage!', { pri: 4, key: 'roe', gap: 10 }));
    b.on('redCommit', ({ target }) => { if (target === w.playerEnt) this.say(AW, 'Vajra One, bogey is turning onto you.', { key: 'commit', gap: 40, pri: 2 }); });
    b.on('damaged', ({ victim }) => { if (victim === this.wing) this.say(W2, 'Vajra Two is hit, still flying.', { pri: 3 }); else if (victim === this.vip) this.say(VIP, `${VIP} is hit! We have damage, still flying!`, { pri: 4 }); });
    b.on('playerHit', () => this.say(W2, 'Vajra One, you are trailing smoke. Check your systems.', { delay: 2, pri: 2, key: 'smoke' }));
    b.on('warn', ({ key }) => { if (key === 'BINGO') this.say(ME, 'Vajra One, bingo fuel.', { pri: 2 }); });
    b.on('touchdown', t => this.touchdown(t));
    b.on('playerDown', ({ reason }) => this.finish(false, reason));
  }
  get alive() { return this.bandits.filter(b => b.alive); }
  /** The next wave, spread across the threat axis. In escort they go straight for the VVIP. */
  spawnBandits() {
    const w = this.w, n = this.waves[this.wave] ?? 0, k = this.wave++, f = w.fm;
    for (let i = 0; i < n; i++) {
      const east = this.axis.brg === 90 && this.mode !== 'dogfight', lat = east ? i * 2600 : (i - (n - 1) / 2) * 2600 + (k % 2 ? 9000 : 0), id = 'red' + (this.bandits.length + 1);
      let p, hdg;
      if (this.mode === 'dogfight') { const h = dirFrom(f.heading); p = new Vector3(f.pos.x + h.x * 21000 - h.z * lat, f.pos.y + 300 + i * 400, f.pos.z + h.z * 21000 + h.x * lat); hdg = wrap360(f.heading + 180); }
      else if (this.mode === 'escort') { const v = this.vip, a = { x: v.pos.x + v.vel.x * 200, z: v.pos.z + v.vel.z * 200 }, b = nearestOn(this.axis.border, a), tx = -b.nz, tz = b.nx; p = new Vector3(b.x + b.nx * 22000 + tx * lat, 9200 + i * 450, b.z + b.nz * 22000 + tz * lat); hdg = bearing(p, v.pos); }
      else { p = this.at(this.axis.border ? 140000 : 121000, (this.axis.brg === 90 ? 6000 : 0) + lat, 9200 + i * 500); hdg = wrap360(this.axis.brg + 180); }
      const types = this.mode === 'dogfight' ? ['j10', 'j11'] : this.faction.types, type = types[(i + k) % types.length], j = w.addJet(new Jet(id, type, 'red', 'Bogey ' + (this.bandits.length + 1), p, hdg, 265));
      const br = new FighterBrain(j, { mode: 'transit', route: [this.at(12000, east ? lat : lat * 0.5, 9000)], skill: this.level.skill, home: this.at(200000, 0, 9000), bvr: this.level.bvr, wvr: this.level.wvr });
      j.brain = br; w.brains.push(br); this.bandits.push(j);
      if (w.roe === 'free') j.declared = true;
      if (this.mode === 'escort' && this.vip?.alive) br.engage(this.vip); else if (this.mode === 'dogfight') br.engage(w.playerEnt);
    }
    if (n) { const c = {}; for (const b of this.bandits.slice(-n)) c[b.T.short] = (c[b.T.short] ?? 0) + 1; const s = Object.entries(c).map(([t, x]) => `${COUNT[x] ?? x} ${t}${x > 1 ? 's' : ''}`).join(' and ');
      this.say(AW, `Vajra, Netra, raid assessed as ${s}, ${this.faction.name}.`, { delay: 6, pri: 2 }); }
    return n;
  }
  /** Distance past the border (positive beyond it); on the classic east axis, past the commit line. */
  past(p) { return this.axis.border ? -beyond(this.axis.border, p) : this.axis.line - this.along(p); }
  /** Air-raid siren at the base and a scramble klaxon in the cockpit. */
  alarm() { const b = this.w.hf.base, p = this.w.hf.runwayPoint(0); this.w.bus.emit('siren', { pos: new Vector3(p.x, this.w.hf.height(p.x, p.z) + 15, p.z), base: b.name }); }
  declare(why) {
    if (this.w.roe === 'free') return; this.w.roe = 'free'; for (const b of this.bandits) b.declared = true; for (const t of this.w.sensors.tracks.values()) if (t.ent.side === 'red') t.iff = 'hostile';
    const msg = { fired: 'bogeys are shooting', line: `bogeys have crossed ${this.axis.side} with no response on guard`, escort: `bogeys are closing on ${VIP} with hostile intent`, fight: 'fight is on' }[why];
    this.say(AW, `Vajra, Netra, ${msg}. Declare hostile. Cleared to engage.`, { pri: 4 });
    if (this.phase === 'vector' || this.phase === 'climb' || this.phase === 'escort') this.set('engage'); this.w.bus.emit('hostile');
  }
  nearest() { const p = this.w.fm.pos; return this.alive.sort((a, b) => a.pos.distanceTo(p) - b.pos.distanceTo(p))[0]; }

  // --- Player radio requests
  bogeyDope() {
    this.say(ME, 'Netra, Vajra One, bogey dope.', { pri: 2, key: 'dope', gap: 4 }); const n = this.nearest();
    if (!n) return this.say(AW, 'Vajra One, Netra, picture clean.', { delay: 1, pri: 2 });
    const b = bra(this.w.fm.pos, n); this.say(AW, `Vajra One, ${b.text}, ${n.declared ? 'hostile' : 'bogey spades'}.`, { say: `Vajra One, ${b.say}, ${n.declared ? 'hostile' : 'bogey, spades'}.`, delay: 1, pri: 2 });
  }
  wingOrder(o) {
    const b = this.wing?.brain, w = this.w; if (!this.wing?.alive) return this.say(ME, 'Vajra Two, status? No reply.', { key: 'wo', gap: 5 });
    if (o === 'engage' || o === 'cover') {
      let t;
      if (o === 'cover') { const p = w.fm.pos; t = this.alive.find(x => x.brain?.target === w.playerEnt) ?? this.alive.sort((a, c) => a.pos.distanceTo(p) - c.pos.distanceTo(p))[0]; this.say(ME, 'Vajra Two, cover me!', { pri: 3 }); }
      else { const s = w.sensors.target?.ent; t = s?.side === 'red' ? s : this.nearest(); this.say(ME, 'Two, engage my target.', { pri: 2 }); }
      if (!t) return this.say(W2, 'Vajra Two, no joy, you are clean.', { delay: 1 });
      if (w.roe !== 'free' && !w.unlimited) return this.say(W2, 'Vajra Two is ready. Weapons hold, not declared yet.', { delay: 1 });
      this.say(W2, o === 'cover' ? 'Vajra Two, coming to your six, engaging the bandit on you.' : 'Vajra Two, engaging.', { delay: 1, pri: 2 }); t.declared = true; b.engage(t);
    } else if (o === 'status') {
      const j = this.wing, fuel = j.health > 0.8 ? 'fuel good' : 'damaged but flying', arms = b.bvr + b.wvr;
      this.say(ME, 'Vajra Two, say status.', { pri: 2 }); this.say(W2, `Vajra Two, ${fuel}, ${arms > 20 ? 'full load' : `${COUNT[arms] ?? arms} missiles`}, ${b.mode === 'formation' ? 'on your wing' : 'engaged'}.`, { delay: 1, pri: 2 });
    } else { this.say(ME, 'Two, rejoin.', { pri: 2 }); this.say(W2, 'Vajra Two, coming back to you.', { delay: 1, pri: 2 }); b.target = null; b.mode = 'formation'; b.lead = w.playerEnt; b.slot = { x: 350, y: 60, z: 500 }; }
  }
  requestLanding() {
    if (this.w.fm.wow) return;
    this.say(ME, 'Leh Tower, Vajra One, inbound, request landing.', { pri: 2, key: 'reql', gap: 6 });
    if ((this.phase === 'engage' || this.phase === 'lull') && (this.alive.length || this.nextWaveAt)) return this.say(TW, 'Vajra One, field is under air threat. Hold clear.', { delay: 1 });
    if (this.phase !== 'rtb') this.set('rtb');
    const wd = this.w.baseWind; this.cleared = true;
    this.say(TW, `Vajra One, Leh Tower, runway 07, wind ${pad3(wd.from)} at ${Math.round(wd.speed / KT)}. Offset final 093, turn at two kilometres. Report gear.`, { say: `Vajra One, Leh Tower, runway zero seven, wind ${digits(pad3(wd.from))} at ${Math.round(wd.speed / KT)}. Offset final zero niner three. Report gear.`, delay: 1, pri: 2 });
  }

  update() {
    const w = this.w, f = w.fm, il = w.ilsRead, age = this.age;
    this.updateSteer();
    if (this.phase === 'start') {
      if (!this.flags.clr) {
        this.flags.clr = 1; const wd = w.baseWind;
        if (this.mode === 'alert') { this.alarm(); w.bus.emit('scramble'); this.say(TW, 'Air raid warning red! Vajra flight, scramble, scramble, scramble!', { pri: 4 }); this.say(AW, `Vajra flight, Netra, multiple hostile aircraft forming up near ${this.axis.side}, ${this.axis.from} of Leh. Expect them across within minutes.`, { delay: 3, pri: 3 }); }
        else this.say(AW, 'Vajra flight, scramble, scramble. Two unknown aircraft inbound from the east.', { delay: 1.5, pri: 2 });
        this.say(TW, `Vajra One, Leh Tower, wind ${pad3(wd.from)} at ${Math.round(wd.speed / KT)}, runway 25, cleared for take-off.`, { say: `Vajra One, Leh Tower, wind ${digits(pad3(wd.from))} at ${Math.round(wd.speed / KT)}, runway two five, cleared for take off.`, delay: 5, pri: 2 }); this.say(W2, 'Vajra Two is airborne, holding overhead.', { delay: 12 });
      }
    }
    if (this.phase === 'climb' && age > 9) { if (this.nBandits && !this.wave) this.spawnBandits(); this.set('vector'); }
    if (this.phase === 'escort') {
      if (!this.flags.esc) { this.flags.esc = 1; this.say(AW, `Vajra flight, Netra. You have ${VIP}, the VVIP flight, westbound for Srinagar. Stay close. Intelligence expects an ambush from ${this.axis.from}.`, { delay: 1.5, pri: 3 }); this.say(VIP, `${VIP}, good morning Vajra. Glad of the company.`, { delay: 9 }); }
      if (!this.wave && age > 35) { this.spawnBandits(); this.say(AW, `Vajra, Netra, fast movers off ${this.axis.side}, closing on ${VIP}!`, { pri: 4 }); this.declare('escort'); }
      this.escortChecks();
    }
    if (this.phase === 'vector') {
      if (!this.nBandits) { if (!this.flags.free) { this.flags.free = 1; this.say(AW, 'Vajra One, Netra, picture clean. The sector is yours.', { delay: 1 }); } }
      else {
        if (!this.wave) this.spawnBandits();
        const n = this.nearest(), cnt = this.alive.length;
        if (n && !this.flags.vec && age > 3) { this.flags.vec = 1; const b = bra(f.pos, n); this.say(AW, `Vajra One, Netra, radar contact. Vector ${pad3(b.b)}, climb 30 thousand. ${COUNT[cnt] ?? cnt} bogeys, ${b.text}.`, { say: `Vajra One, Netra, radar contact. Vector ${digits(pad3(b.b))}, climb three zero thousand. ${COUNT[cnt] ?? cnt} bogeys, ${b.say}.`, pri: 2 }); this.say(ME, 'Vajra One, wilco.', { delay: 2 }); }
        else if (n && this.flags.vec && age > 34) { const b = bra(f.pos, n); w.radio.send(AW, `Vajra One, ${b.text}.`, { say: `Vajra One, ${b.say}.`, key: 'upd', gap: 34 }); }
        if (n && this.past(n.pos) > -14000 && !this.flags.warn) { this.flags.warn = 1; this.say('Guard', `Unidentified aircraft, you are approaching ${this.axis.side}. Turn back immediately.`, { pri: 3 }); }
        if (n && this.past(n.pos) > 0) this.declare('line');
        if (!n && this.wave) this.set('engage');          // the wave is gone (shot down or turned back) before it was declared
      }
    }
    if (this.phase === 'engage') {
      const n = this.nearest();
      if (n) {
        const R = n.pos.distanceTo(f.pos);
        if (R < 9500 && !this.flags.merge) { this.flags.merge = 1; this.say(AW, 'Vajra One, merge, merge.', { pri: 3 }); }
        if (R > 9500) { const b = bra(f.pos, n); w.radio.send(AW, `Vajra One, hostile ${b.text}.`, { say: `Vajra One, hostile, ${b.say}.`, key: 'upd', gap: 26 }); }
        if (!this.flags.wingGo && age > 6 && this.wing?.alive) { this.flags.wingGo = 1; const o = this.alive.find(x => x !== n) ?? n; this.wing.brain.engage(o); this.say(W2, 'Vajra Two, committing on the trailer.', { delay: 2 }); }
        for (const b of this.alive) if (b.brain.mode === 'egress' && (this.axis.border ? this.past(b.pos) < -20000 : this.along(b.pos) > 118000)) { b.gone = true; b.alive = false; this.flags.fled = (this.flags.fled ?? 0) + 1; }
        if (this.mode === 'escort') { for (const b of this.alive) if (!b.brain.target && this.vip?.alive && b.brain.mode !== 'egress') b.brain.engage(this.vip); this.escortChecks(); }
      } else if (age > 2 && !this.flags.clean) {
        if (this.wave < this.waves.length) {
          // more raiders coming: a short lull, the siren again, then the next wave
          this.flags.clean = 0; this.flags.merge = 0; this.flags.wingGo = 0; this.flags.vec = 0; this.flags.warn = 0; this.nextWaveAt = w.time + 22;
          this.say(AW, `Vajra, Netra, splash all. Good work. Stand by: more contacts building ${this.axis.from}.`, { delay: 3, pri: 3 }); this.set('lull');
          if (this.wing?.alive) { this.wing.brain.target = null; this.wing.brain.mode = 'formation'; }
        } else {
          this.flags.clean = 1; if (this.wing?.alive) { this.wing.brain.target = null; this.wing.brain.mode = 'formation'; }
          if (this.mode === 'escort') { this.say(AW, `Vajra, Netra, picture clean. ${VIP} is safe. Outstanding.`, { delay: 3, pri: 3 }); this.say(VIP, `${VIP}, thank you Vajra. Nicely done.`, { delay: 8 }); setTimeoutSim(w, 14, () => this.finish(true, `${VIP} protected`)); }
          else { this.say(AW, 'Vajra, Netra, picture clean. Good work. RTB Leh.', { delay: 4, pri: 2 }); this.set('rtb'); }
        }
      }
    }
    if (this.phase === 'lull') {
      if (this.mode === 'escort') this.escortChecks();
      if (this.nextWaveAt && w.time >= this.nextWaveAt) {
        this.nextWaveAt = null; const n = this.spawnBandits(); if (this.mode !== 'escort') this.alarm();
        this.say(AW, `Vajra, Netra, new raid! ${COUNT[n] ?? n} hostiles ${this.mode === 'escort' ? `closing on ${VIP}` : `crossing towards ${this.axis.side}`}. Wave ${this.wave} of ${this.waves.length}.`, { pri: 4 });
        if (this.mode === 'alert') this.say(TW, `Leh Tower, air raid warning red. All stations, take cover.`, { delay: 4, pri: 3 });
        this.set(w.roe === 'free' ? 'engage' : 'vector');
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
    for (const [t, fn] of this.timers ?? []) if (w.time >= t) { this.timers = this.timers.filter(x => x[1] !== fn); fn(); }
  }
  /** Escort nags: stay close, and the VVIP reaching its destination ends the sortie. */
  escortChecks() {
    const w = this.w, v = this.vip; if (!v?.alive) return; const R = v.pos.distanceTo(w.fm.pos);
    const c = this.close, dt = c.last ? w.time - c.last : 0; c.last = w.time; c.t += dt; if (R < 3000) c.near += dt;
    if (R > 12000) this.say(VIP, `Vajra One, ${VIP}, we have lost sight of you. Request you close up.`, { key: 'far', gap: 45, pri: 2 });
    if (v.pos.distanceTo(this.dest) < 7000 && !this.result) this.finish(true, `${VIP} reached Srinagar safely`);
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
    else if ((this.phase === 'escort' || (this.mode === 'escort' && this.phase === 'lull')) && this.vip?.alive) { s.pos.copy(this.vip.pos); s.label = 'VIP'; }
    else if (this.phase === 'climb' || this.phase === 'lull' || (this.phase === 'vector' && !n)) { const c = this.mode === 'alert' ? this.at(30000, 0, 9000) : w.sector.cap; s.pos.set(c.x, c.alt ?? c.y, c.z); s.label = 'CAP'; }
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
    if (this.mode === 'escort') add('VVIP flight', this.vip?.alive ? 40 : 0, 40, this.vip?.alive ? `${VIP} unharmed${this.vip.health < 1 ? ', but damaged' : ''}` : `${VIP} lost`);
    if (this.mode === 'escort') { const k = this.close.t ? this.close.near / this.close.t : 0; add('Close escort', 15 * k, 15, `Within 3 km for ${Math.round(k * 100)}% of the flight`); }
    if (this.nBandits) {
      const spawned = this.bandits.length, neutral = spawned - this.alive.length;
      add('Intercept', 40 * neutral / this.nBandits, 40, `${st.kills} by you, ${st.wingKills} by Vajra Two, ${this.flags.fled ?? 0} turned back${spawned < this.nBandits ? `, ${this.nBandits - spawned} never arrived` : ''}`);
      add('Rules of engagement', st.roe ? 0 : 15, 15, w.unlimited ? 'Free-fire mode' : st.roe ? 'Fired before the hostile declaration' : 'No early shots');
      add('Survivability', clamp(1 - st.hits * 0.5) * 10 + (this.wing?.alive ? 5 : 0), 15, st.hits ? `Hit ${st.hits} time${st.hits > 1 ? 's' : ''}` : this.wing?.alive ? 'Flight intact' : 'Wingman lost');
    }
    if (this.mode !== 'escort') {
      if (ok && L) {
        const fpm = L.sink * 196.85, a = clamp(1 - Math.max(0, fpm - 350) / 800) * 12, b = clamp(1 - Math.max(0, Math.abs(L.off) - 2) / 14) * 9, c = clamp(1 - Math.max(0, Math.abs(L.along - 380) - 180) / 700) * 9;
        add('Landing', a + b + c - L.bounce * 2, 30, `${Math.round(fpm)} ft/min, ${Math.abs(L.off).toFixed(1)} m off centre, ${Math.round(L.along)} m past threshold`);
      } else add('Landing', 0, 30, ok ? '' : reason);
    }
    const got = items.reduce((s, i) => s + Math.max(0, i.pts), 0), max = items.reduce((s, i) => s + i.max, 0);
    this.result = { ok, reason, items, score: Math.round(got / max * 100), time: w.time, fuel: f.fuelTotal, mode: this.mode }; this.set('done'); w.bus.emit('result', this.result);
  }
}
/** A callback on simulation time, so pause and time acceleration behave. */
function setTimeoutSim(w, s, fn) { const m = w.mission; (m.timers ??= []).push([w.time + s, fn]); }
