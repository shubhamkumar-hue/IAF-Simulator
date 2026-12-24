import { Vector3 } from '../core/three.js';
import { clamp, bearing, dirFrom, wrap360 } from '../core/math.js';
import { Jet } from '../ai/jet.js';
import { FighterBrain } from '../ai/fighter.js';
import { bra } from '../comms/radio.js';
import { GUN, COUNTERMEASURES } from '../data/weapons.js';
import { BORDERS, nearestOn } from '../data/borders.js';
import { ScrambleMission } from './scramble.js';
import { GroundStart } from './groundstart.js';

const ME = 'Vajra One', AW = 'Netra', W2 = 'Vajra Two';
const COUNT = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'];
const THOISE = new Vector3(-15000, 0, -57000);                 // forward airbase in the Nubra valley
const PAF = ['jf17', 'f16'], PLAAF = ['j10', 'j11'];
const mmss = s => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0')}`;

/** Our side and their side of a border near a reference point, and the heading from ours towards the line. */
function front(border, ref, back, ahead) {
  const n = nearestOn(border, ref), ours = new Vector3(n.x - n.nx * back, 0, n.z - n.nz * back), theirs = new Vector3(n.x + n.nx * ahead, 0, n.z + n.nz * ahead);
  return { n, ours, theirs, toward: bearing(ours, theirs) };
}

/**
 * The six sorties of Operation Snow Leopard, flown back to back. Each starts in the air within a minute of the fight.
 * setup() places the player and the threat, check() returns 'win', 'fail' or nothing yet.
 */
const STAGES = [
  { key: 'intercept', title: 'Hot intercept', goal: 'Splash the JF-17s probing the LOC', time: 180,
    setup(m) {
      if (m.launching) { const p = m.w.fm.pos, h = dirFrom(320), c = new Vector3(p.x + h.x * 42000, 0, p.z + h.z * 42000); m.origin = c; m.group(['jf17', 'jf17'], c, 140); m.say(AW, `Vajra, Netra, two JF-17s across the LOC, heading for Leh, ${m.picture()}. Weapons free!`, { pri: 4, delay: 1 }); return; }
      const f = front(BORDERS.loc, { x: -100000, z: -40000 }, 13000, 13000); m.origin = f.theirs; m.placePlayer(f.ours, f.toward);
      m.group(['jf17', 'jf17'], f.theirs, f.toward + 180); m.say(AW, `Vajra, Netra, two JF-17s crossing the LOC near Kargil, ${m.picture()}. Weapons free!`, { pri: 4, delay: 1 }); } },
  { key: 'drones', title: 'Drone swarm', goal: 'Kill the armed drones before they reach Thoise', time: 210,
    setup(m) { const n = nearestOn(BORDERS.loc, THOISE), d = new Vector3(n.x - THOISE.x, 0, n.z - THOISE.z).normalize(), c = THOISE.clone().addScaledVector(d, 26000); m.origin = c;
      m.placePlayer(THOISE.clone().addScaledVector(d, 15000), bearing(THOISE, c)); m.drones(6, c); m.strikes = 0;
      m.say(AW, `Vajra, Netra, pop-up! Six drones slipped across the LOC low, heading for Thoise. They are slow: use the gun!`, { pri: 4, delay: 1 }); },
    check(m) { if (m.strikes >= 2) return 'fail'; } },
  { key: 'hvt', title: 'Kill the AWACS', goal: 'Shoot down the enemy Erieye before it escapes', time: 200,
    setup(m) { const f = front(BORDERS.loc, { x: -110000, z: -70000 }, 15000, 22000); m.origin = f.theirs; m.placePlayer(f.ours, f.toward);
      const h = m.group(['aew'], f.theirs, f.toward + 180, { speed: 200, hvt: true })[0]; m.hvt = h; m.escape = new Vector3(f.n.x + f.n.nx * 95000, 9000, f.n.z + f.n.nz * 95000);
      m.group(['f16', 'f16'], new Vector3(f.n.x + f.n.nx * 8000, 0, f.n.z + f.n.nz * 8000), f.toward + 180);
      m.say(AW, `Vajra, Netra, their Erieye is spotting for the next raid, just across the LOC, two F-16s on guard. You are cleared across. Kill it!`, { pri: 4, delay: 1 }); },
    check(m) { if (!m.hvt.alive) return 'win'; if (m.hvt.pos.distanceTo(m.escape) < 8000) return 'fail'; } },
  { key: 'netra', title: 'Save Netra', goal: 'J-10Cs are going for Netra. Kill them first', time: 190,
    setup(m) { const a = m.netra(), h = dirFrom(25), c = new Vector3(a.pos.x + h.x * 34000, 0, a.pos.z + h.z * 34000); m.origin = c;
      m.placePlayer(new Vector3(a.pos.x + h.x * 6000, 0, a.pos.z + h.z * 6000), 25); const g = m.group(['j10', 'j10', 'j10'], c, 205, { target: a }); g[2].brain.engage(m.w.playerEnt);
      m.say(AW, 'Vajra, Netra! Three J-10Cs coming straight for me from the north. I need you now!', { pri: 5, delay: 1 }); },
    check(m) { if (!m.awacs.alive) return 'fail'; } },
  { key: 'ambush', title: 'Indus patrol', goal: 'Patrol west down the Indus valley', time: 220, quiet: true,
    setup(m) { m.placePlayer(new Vector3(14000, 0, -4000), 290); m.wp = new Vector3(-32000, 8200, -15000); m.surpriseAt = m.w.time + 14 + m.w.rand() * 10; m.surpriseKind = 'popup'; m.forced = true;
      m.say(AW, 'Vajra, Netra, picture clean. Continue patrol west along the Indus.', { delay: 1 }); } },
  { key: 'aces', title: 'Dragon flight', goal: 'The PLAAF ace squadron. Four of their best', time: 300,
    setup(m) { const f = front(BORDERS.lac, { x: 110000, z: 0 }, 17000, 12000); m.origin = f.theirs; m.placePlayer(f.ours, f.toward);
      m.group(['j10', 'j11', 'j10', 'j11'], f.theirs, f.toward + 180, { call: 'Dragon', skill: 0.95, extra: 2 });
      m.say(AW, `All Vajra, Netra. Four fast movers off the LAC at Pangong, J-10Cs and J-11s. Intercepted callsign: Dragon. These are their aces. ${m.picture()}. Good luck.`, { pri: 5, delay: 1 }); } },
];

/**
 * 'ops' Operation Snow Leopard: six short sorties back to back, rearmed and repositioned between them, with random surprises.
 * 'survival' endless air defence: ever bigger and sharper waves from any direction until you are shot down.
 */
export class OpsMission extends ScrambleMission {
  constructor(world, mode = 'ops', o = {}) {
    super(world, mode, o);
    this.waves = []; this.nBandits = 0; this.wave = 0; this.stage = -1; this.log = []; this.friends = []; this.stageSet = []; this.n = 0; this.cleared = 0; this.spawned = 0;
    this.axis = { brg: 320, line: 108000, label: 'LOC (approx.)', side: 'the LOC', from: 'the north-west', border: BORDERS.loc };
    world.roe = 'free'; this.fromBase = o.start === 'base';
    world.bus.on('kill', ({ victim }) => { if (victim === this.awacs) this.say(AW + ' Two', 'All stations, Netra is down! Netra is down!', { pri: 5 }); });
    if (this.fromBase) { world.start = new GroundStart(world); this.set('start'); }                     // scramble from the ORP, first tasking after take-off
    else { world.spawn('air'); this.breakUntil = 0.4; this.set('break'); }                                  // first tasking on the first tick, once the UI is listening
  }
  get ops() { return this.mode === 'ops'; }
  picture() { const n = this.nearest(); if (!n) return 'picture clean'; const b = bra(this.w.fm.pos, n); return b.text; }

  // --- building blocks
  placePlayer(p, hdg) {
    if (this.launching) return;
    const w = this.w, y = Math.max(9000, w.hf.height(p.x, p.z) + 2000); w.missiles = []; w.bullets = []; w.cms = [];
    w.placeAir(new Vector3(p.x, y, p.z), hdg, 265); const h = dirFrom(hdg);
    if (this.wing?.alive) { this.wing.pos.set(p.x - h.x * 500 - h.z * 350, y + 60, p.z - h.z * 500 + h.x * 350); this.wing.vel.set(h.x * 265, 0, h.z * 265); this.wing.brain.mode = 'formation'; this.wing.brain.target = null; this.wing.brain.lead = w.playerEnt; }
    for (const j of this.friends) if (j.alive) { j.pos.set(p.x - h.x * 1500 + h.z * 900, y + 200, p.z - h.z * 1500 - h.x * 900); j.vel.set(h.x * 265, 0, h.z * 265); }
  }
  /** A group of hostiles around `c`, heading `hdg`, already committed. */
  group(types, c, hdg, o = {}) {
    const w = this.w, out = [], h = dirFrom(hdg), n = types.length;
    types.forEach((type, i) => {
      const lat = (i - (n - 1) / 2) * 2400, x = c.x - h.z * lat, z = c.z + h.x * lat, y = o.y ?? Math.max(c.y || 9200, w.hf.height(x, z) + 1800) + i * 350;
      const id = 'red' + ++this.spawned, j = w.addJet(new Jet(id, type, 'red', o.call ? `${o.call} ${i + 1}` : `Bandit ${this.spawned}`, new Vector3(x, y, z), wrap360(hdg), o.speed ?? 265));
      j.declared = true;
      if (o.hvt) { const home = j.pos.clone(); let run = false; j.brain = { jet: j, step: (dt, world) => { if (!j.alive) return; const R = Math.hypot(world.fm.pos.x - j.pos.x, world.fm.pos.z - j.pos.z);
          if (!run && (R < 42000 || this.age > 45)) { run = true; this.say(AW, 'Vajra, Netra, the Erieye is running for home! Chase it down!', { pri: 4 }); }
          const t = run ? this.escape : new Vector3(home.x + Math.cos(world.time * 0.05) * 7000, home.y, home.z + Math.sin(world.time * 0.05) * 7000);
          j.dir.set(t.x - j.pos.x, 0, t.z - j.pos.z).normalize(); j.speedCmd = run ? 225 : 190; j.nCmd = 1.6;
          const m = world.missiles.find(x => x.target === j && x.pos.distanceTo(j.pos) < 6000); if (m && world.time - (j.cmT ?? -9) > 1.2) { j.cmT = world.time; world.release(j, m.type.kind === 'ir' ? 'flare' : 'chaff'); } } }; w.brains.push(j.brain); }
      else { const lv = this.level, br = new FighterBrain(j, { mode: 'transit', route: [w.fm.pos.clone()], skill: o.skill ?? clamp(lv.skill + (this.ops ? 0.1 : this.n * 0.06), 0, 0.95), home: c.clone().addScaledVector(new Vector3(h.x, 0, h.z), -60000), bvr: lv.bvr + (o.extra ?? 1), wvr: lv.wvr + 1 });
        j.brain = br; w.brains.push(br); br.engage(o.target ?? (i % 2 && this.wing?.alive ? this.wing : w.playerEnt)); }
      this.bandits.push(j); this.stageSet.push(j); out.push(j);
    });
    return out;
  }
  /** Slow armed drones that fly straight for a target and dive into it. */
  drones(n, c) {
    const w = this.w, hdg = bearing(c, THOISE), h = dirFrom(hdg);
    for (let i = 0; i < n; i++) {
      const lat = ((i % 3) - 1) * 1800, back = Math.floor(i / 3) * 2500, x = c.x - h.z * lat - h.x * back, z = c.z + h.x * lat - h.z * back, y = Math.max(6600, w.hf.height(x, z) + 900);
      const j = w.addJet(new Jet('red' + ++this.spawned, 'uav', 'red', `Drone ${i + 1}`, new Vector3(x, y, z), hdg, 115)); j.declared = true;
      j.brain = { jet: j, step: (dt, world) => { if (!j.alive) return; const r = THOISE.clone().sub(j.pos), d = Math.hypot(r.x, r.z); j.dir.set(r.x / d, clamp((y - j.pos.y) / 3000, -0.1, 0.1), r.z / d).normalize(); j.speedCmd = 118; j.nCmd = 1.4;
        if (d < 2500) { j.alive = false; j.gone = true; this.strikes = (this.strikes ?? 0) + 1; const g = new Vector3(THOISE.x + (world.rand() - 0.5) * 900, 0, THOISE.z + (world.rand() - 0.5) * 900); g.y = world.hf.height(g.x, g.z) + 4; world.bus.emit('impact', { pos: g, big: true }); this.say('Thoise', `Thoise, drone strike on the airfield! ${this.strikes >= 2 ? 'We are hit badly!' : 'One got through!'}`, { pri: 5 }); } } };
      w.brains.push(j.brain); this.bandits.push(j); this.stageSet.push(j);
    }
  }
  /** Netra, re-launched if the last one was lost. */
  netra() {
    let a = this.w.awacs; if (!a?.alive) { const s = this.w.sector.awacs; a = this.w.addJet(new Jet('awacs' + this.spawned++, 'netra', 'blue', AW, new Vector3(s.x, s.alt, s.z), 0, 195)); this.awacsOrbit(a); this.say(AW, 'Netra Two is on station. Picture is back.', { delay: 2 }); }
    this.awacs = a; return a;
  }
  rearm() {
    const w = this.w, f = w.fm; f.stores = { ...f.full }; f.fuel = f.a.fuel; w.gunRounds = GUN.rounds; w.cm = { ...COUNTERMEASURES }; Object.assign(f.damage, { engineL: 1, engineR: 1, controls: 1, fuelLeak: 0, radar: 1 }); w.playerEnt.health = 1;
    if (!this.wing?.alive) { const p = f.pos, j = w.addJet(new Jet('wing' + this.spawned++, w.airframe, 'blue', W2, new Vector3(p.x + 400, p.y + 60, p.z + 500), f.heading, 260)); const b = new FighterBrain(j, { mode: 'formation', skill: 0.7, home: new Vector3(0, 7000, 0), bvr: 99, wvr: 99, aggression: 0 }); b.lead = w.playerEnt; b.slot = { x: 350, y: 60, z: 500 }; j.brain = b; w.brains.push(b); this.wing = j; this.say(W2, 'Vajra Two, replacement jet, joining on your right.', { delay: 3 }); }
  }
  banner(title, sub, kind = '') { this.w.bus.emit('banner', { title, sub, kind }); }

  // --- surprises
  scheduleSurprise(p = 0.65) { const w = this.w; this.forced = false; if (w.rand() < p) { this.surpriseAt = w.time + 22 + w.rand() * 35; const r = w.rand(); this.surpriseKind = r < 0.45 ? 'popup' : r < 0.75 ? 'reinforce' : 'friends'; } else this.surpriseAt = null; }
  surprise(kind) {
    const w = this.w, f = w.fm, types = this.ops ? (STAGES[this.stage]?.key === 'netra' || STAGES[this.stage]?.key === 'aces' ? PLAAF : PAF) : this.types;
    if (kind === 'friends' && !this.friends.some(j => j.alive)) {
      const h = dirFrom(f.heading);
      for (let i = 0; i < 2; i++) { const j = w.addJet(new Jet('tiger' + this.spawned++, 'rafale', 'blue', `Tiger ${i + 1}`, new Vector3(f.pos.x - h.x * 4000 + h.z * (1200 + i * 500), f.pos.y + 300, f.pos.z - h.z * 4000 - h.x * (1200 + i * 500)), f.heading, 290)); const b = new FighterBrain(j, { mode: 'formation', skill: 0.8, home: new Vector3(0, 7000, 0), bvr: 4, wvr: 2, aggression: 0 }); b.lead = w.playerEnt; b.slot = { x: -600 - i * 300, y: 100, z: 700 }; j.brain = b; w.brains.push(b); this.friends.push(j); }
      this.banner('Help arrives', 'Tiger flight, two Rafales, joins the fight', 'good'); this.say('Tiger 1', 'Vajra, Tiger flight, two Rafales in from the south. Committing on your bandits!', { pri: 4 });
    } else if (kind === 'reinforce' && this.origin) {
      const n = this.ops ? 2 : 2 + Math.floor(this.n / 3), c = this.origin.clone(); this.group(Array.from({ length: n }, (_, i) => types[i % types.length]), c, bearing(c, f.pos));
      this.banner('New contacts', `${COUNT[n] ?? n} more hostiles inbound`, 'warn'); this.say(AW, `Vajra, Netra, new group! ${COUNT[n] ?? n} more, ${this.picture()}!`, { pri: 4 }); w.bus.emit('scramble');
    } else {
      const h = dirFrom(f.heading), n = this.ops ? (this.forced ? 3 : 2) : 2 + Math.floor(this.n / 4), c = new Vector3(f.pos.x - h.x * 7000, Math.max(f.pos.y - 900, w.hf.height(f.pos.x - h.x * 7000, f.pos.z - h.z * 7000) + 700), f.pos.z - h.z * 7000);
      this.group(Array.from({ length: n }, (_, i) => types[i % types.length]), c, f.heading, { y: c.y, target: w.playerEnt });
      this.banner('Ambush!', 'Pop-up group on your six. Break!', 'warn'); this.say(AW, `Vajra One, Netra, POP-UP GROUP, YOUR SIX, FOUR MILES, LOW! BREAK!`, { pri: 5 }); w.bus.emit('scramble');
    }
    this.surpriseAt = null; this.forced = false;
  }

  // --- flow
  next() {
    const w = this.w; for (const j of this.stageSet) if (j.alive) { j.alive = false; j.gone = true; } this.stageSet = []; this.wp = null; this.hvt = null; this.strikes = 0;
    if (this.stage >= 0 || this.n > 0) this.rearm(); this.launching = this.fromBase && this.stage < 0 && !this.n;
    if (this.ops) {
      this.stage++; const s = STAGES[this.stage]; if (!s) return this.finish(true, 'Operation Snow Leopard complete');
      this.netra(); s.setup(this); this.stageT = w.time; this.limit = s.time; if (!s.quiet) this.scheduleSurprise(this.stage === 0 ? 0.35 : 0.65);
      this.banner(`Mission ${this.stage + 1} of ${STAGES.length}: ${s.title}`, s.goal); this.set('fight');
    } else {
      this.n++; if (this.n === 1) this.placePlayer(new Vector3(-20000, 0, -20000), 320);
      const pak = this.n % 2 === 1; this.types = pak ? PAF : PLAAF; const k = Math.min(2 + Math.floor(this.n / 2), 6), f = w.fm, hdg = w.rand() * 360, h = dirFrom(hdg);
      const c = new Vector3(f.pos.x + h.x * (22000 + w.rand() * 8000), 0, f.pos.z + h.z * (22000 + w.rand() * 8000)); this.origin = c;
      const boss = this.n % 5 === 0; this.group(Array.from({ length: k }, (_, i) => boss ? PLAAF[i % 2] : this.types[i % 2]), c, bearing(c, f.pos), boss ? { call: 'Dragon', skill: 0.95, extra: 2 } : {});
      if (this.n % 3 === 0) this.drones(3 + Math.floor(this.n / 3), new Vector3(f.pos.x + h.x * 14000 + h.z * 6000, 0, f.pos.z + h.z * 14000 - h.x * 6000));
      this.scheduleSurprise(Math.min(0.9, 0.4 + this.n * 0.08)); if (this.n % 4 === 0 && !this.friends.some(j => j.alive)) { this.surpriseKind = 'friends'; this.surpriseAt = w.time + 30; }
      this.stageT = w.time; this.limit = null; w.bus.emit('scramble');
      this.banner(`Wave ${this.n}${boss ? ': Dragon flight' : ''}`, `${COUNT[k] ?? k} ${pak && !boss ? 'PAF' : 'PLAAF'} fighters${this.n % 3 === 0 ? ' plus drones heading for Thoise' : ''}, ${this.picture()}`, 'warn');
      this.say(AW, `Vajra, Netra, wave ${this.n}! ${COUNT[k] ?? k} ${boss ? 'Dragon flight aces' : pak ? 'PAF fighters' : 'PLAAF fighters'}, ${this.picture()}.`, { pri: 4 }); this.set('fight');
    }
  }
  endStage(ok, note) {
    const w = this.w, t = w.time - this.stageT;
    if (this.ops) { const s = STAGES[this.stage], pts = ok ? 100 + Math.round(50 * clamp(1 - t / s.time)) : Math.round(40 * this.stageSet.filter(j => !j.alive).length / Math.max(1, this.stageSet.length));
      this.log.push({ label: `${this.stage + 1}. ${s.title}`, pts, max: 150, note: note ?? (ok ? `Done in ${mmss(t)}` : 'Failed') }); }
    else this.cleared++;
    this.banner(ok ? (this.ops ? 'Mission complete' : `Wave ${this.n} cleared`) : 'Mission failed', note ?? (ok ? 'Rearming. Next tasking in a few seconds' : 'Regroup for the next tasking'), ok ? 'good' : 'bad');
    this.say(AW, ok ? `Vajra, Netra, good kills! ${this.ops && this.stage + 1 < STAGES.length ? 'Stand by for new tasking.' : this.ops ? '' : 'Rearm, next wave building.'}` : `Vajra, Netra, ${note}. Regroup.`, { pri: 3, delay: 1 });
    this.breakUntil = w.time + 7; this.set('break');
  }
  update() {
    const w = this.w; this.updateSteer(); if (this.phase === 'done' || this.phase === 'start') return;
    if (this.phase === 'climb') { if (this.age > 15) this.next(); return; }
    for (const j of this.friends) if (j.alive) { const b = j.brain; if (!b.target?.alive) { const n = this.alive.sort((a, c) => a.pos.distanceTo(j.pos) - c.pos.distanceTo(j.pos))[0]; if (n) b.engage(n); else if (b.mode !== 'formation') { b.target = null; b.mode = 'formation'; } } }
    if (this.wing?.alive && this.phase === 'fight' && !this.wing.brain.target && this.age > 8) { const n = this.alive.find(x => x.type !== 'uav'); if (n) this.wing.brain.engage(n); }
    if (this.phase === 'break') { if (w.time >= this.breakUntil) this.next(); return; }
    if (this.phase !== 'fight') return;
    if (this.surpriseAt && w.time >= this.surpriseAt) this.surprise(this.surpriseKind);
    const s = this.ops ? STAGES[this.stage] : null, r = s?.check?.(this);
    if (r === 'fail') return this.endStage(false, s.key === 'drones' ? 'Drones hit Thoise' : s.key === 'hvt' ? 'The Erieye escaped' : s.key === 'netra' ? 'Netra was shot down' : 'Failed');
    if (r === 'win') return this.endStage(true);
    if (this.limit && w.time - this.stageT > this.limit) return this.endStage(false, 'Out of time');
    if (this.stageSet.length && !this.alive.length && !(this.surpriseAt && this.forced)) this.endStage(true, s?.key === 'drones' && this.strikes ? 'One drone got through, the rest are down' : undefined);
    if (s?.quiet && this.wp && Math.hypot(w.fm.pos.x - this.wp.x, w.fm.pos.z - this.wp.z) < 4000 && this.surpriseAt) this.surprise('popup');
  }
  updateSteer() {
    if (this.phase === 'start' || this.phase === 'climb') { const s = this.steer, f = this.w.fm, p = this.w.hf.runwayPoint(-9000); s.pos.set(p.x, 4900, p.z); s.label = 'DEP'; s.dist = Math.hypot(s.pos.x - f.pos.x, s.pos.z - f.pos.z); s.brg = bearing(f.pos, s.pos); return; }
    const w = this.w, f = w.fm, s = this.steer, t = this.hvt?.alive ? this.hvt : w.sensors.target?.iff === 'hostile' ? w.sensors.target : this.nearest();
    if (this.wp && !this.alive.length) { s.pos.copy(this.wp); s.label = 'PTL'; }
    else if (t) { s.pos.copy(t.pos).addScaledVector(t.vel, clamp(t.pos.distanceTo(f.pos) / 900, 0, 40)); s.pos.y = Math.max(s.pos.y, 6000); s.label = this.hvt?.alive && t === this.hvt ? 'HVT' : 'TGT'; }
    else { const h = dirFrom(f.heading); s.pos.set(f.pos.x + h.x * 9000, f.pos.y, f.pos.z + h.z * 9000); s.label = ''; }
    s.dist = Math.hypot(s.pos.x - f.pos.x, s.pos.z - f.pos.z); s.brg = bearing(f.pos, s.pos);
  }
  get objective() {
    const w = this.w, n = this.alive.length;
    if (this.phase === 'start') return 'SCRAMBLE from Leh: release brakes, full afterburner, runway 25.';
    if (this.phase === 'climb') return this.w.fm.gearDown ? 'Positive rate: gear up.' : 'Climb out. Netra is building the picture: first tasking in a few seconds.';
    if (this.phase === 'break') return this.stage < 0 && !this.n ? 'Stand by for tasking…' : this.ops ? 'Rearmed and refuelled. Next mission in a few seconds…' : `Wave ${this.n} cleared. Rearmed. Next wave in a few seconds…`;
    if (this.phase === 'done') return '';
    const left = this.limit ? ` · ${mmss(this.limit - (w.time - this.stageT))} left` : '';
    if (this.ops) { const s = STAGES[this.stage]; return `Mission ${this.stage + 1}/${STAGES.length}, ${s.title}: ${s.quiet && !n ? 'fly the PTL cue west and keep your eyes open' : s.goal}${left}${n ? ` · ${n} hostile${n > 1 ? 's' : ''}` : ''}${s.key === 'drones' ? ` · strikes ${this.strikes}/2` : ''}`; }
    return `Wave ${this.n}: ${n} hostile${n === 1 ? '' : 's'} left · ${w.stats.kills} kills · waves cleared ${this.cleared}`;
  }
  get canSkip() { return this.phase === 'climb' && !this.w.fm.wow; }
  skipTransit() { if (!this.canSkip) return false; this.next(); return true; }
  requestLanding() { this.say(ME, 'Leh Tower, Vajra One, request landing.', { pri: 2, key: 'reql', gap: 6 }); this.say('Leh Tower', 'Vajra One, negative, the sector is hot. Stay on task.', { delay: 1, key: 'reqn', gap: 6 }); }
  finish(ok, reason) {
    if (this.result) return; const w = this.w, st = w.stats, items = [];
    if (this.ops) {
      if (this.phase === 'fight' && STAGES[this.stage]) this.log.push({ label: `${this.stage + 1}. ${STAGES[this.stage].title}`, pts: 0, max: 150, note: reason });
      for (let i = this.log.length; i < STAGES.length; i++) items.push({ label: `${i + 1}. ${STAGES[i].title}`, pts: 0, max: 150, note: 'Not flown' });
      items.unshift(...this.log); items.push({ label: 'Kills', pts: Math.min(st.kills * 5, 100), max: 100, note: `${st.kills} by you, ${st.wingKills} by your flight` });
    } else {
      let best = 0; if (typeof window !== 'undefined') try { best = +(localStorage.getItem('hs.bestWave') ?? 0); if (this.cleared > best) localStorage.setItem('hs.bestWave', this.cleared); } catch {}
      items.push({ label: 'Waves cleared', pts: this.cleared, max: Math.max(this.cleared, best, 10), note: this.cleared > best && best ? `New best! Previous best ${best}` : `Best so far ${Math.max(best, this.cleared)}` });
      items.push({ label: 'Kills', pts: st.kills, max: Math.max(st.kills, 30), note: `${st.kills} by you, ${st.wingKills} by your flight` });
    }
    const got = items.reduce((s, i) => s + Math.max(0, i.pts), 0), max = items.reduce((s, i) => s + i.max, 0);
    this.result = { ok: this.ops ? ok : this.cleared > 0, reason: this.ops ? reason : `${reason}. You survived ${this.cleared} wave${this.cleared === 1 ? '' : 's'}`, title: this.ops ? (ok ? 'Operation complete' : 'Shot down') : `Survived ${this.cleared} wave${this.cleared === 1 ? '' : 's'}`, items, score: Math.round(got / max * 100), time: w.time, fuel: w.fm.fuelTotal, mode: this.mode };
    this.set('done'); w.bus.emit('result', this.result);
  }
}
