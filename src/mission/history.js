import { Vector3 } from '../core/three.js';
import { clamp, bearing, dirFrom, pad3, KT } from '../core/math.js';
import { Jet } from '../ai/jet.js';
import { FighterBrain } from '../ai/fighter.js';
import { bra, digits } from '../comms/radio.js';
import { BORDERS, beyond, nearestOn } from '../data/borders.js';
import { xz } from '../data/places.js';
import { GroundTarget, blast } from '../weapons/ground.js';
import { ScrambleMission } from './scramble.js';
import { GroundStart } from './groundstart.js';

const ME = 'Vajra One', AW = 'Netra', TW = 'Leh Tower', W2 = 'Vajra Two';
const mmss = s => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0')}`;
/** Targets in a ring around a named spot: [kind, latOffset m, lonOffset m, options]. */
const at = (lat, lon) => xz(lat, lon);

/**
 * Missions from IAF history in Ladakh. The Kargil missions follow Operation Safed Sagar (May to July 1999) in the Batalik
 * sector, which lies on this terrain; positions are approximate and some details are simplified for play.
 * 'whatIf' marks a mission that departs from what happened.
 */
export const HISTORY = {
  batalik: {
    title: 'Safed Sagar: first strikes on Batalik', date: '26 May 1999', loadout: 'strike', side: 'loc',
    brief: 'Intruders have occupied the heights in the Batalik sector on our side of the LOC. Operation Safed Sagar begins: the IAF is cleared to strike, but must not cross the LOC. Destroy the sangars on Jubar and Kukarthang and the supply camp at Khalubar. Stinger-type MANPADS are reported: attack from height and use flares.',
    note: 'Historically flown by MiG-21, MiG-23, MiG-27 and Mi-17 helicopters from Srinagar and Avantipur; here you scramble from Leh.',
    centre: at(34.685, 76.36), targets: [['sangar', 34.675, 76.395, 'Jubar sangar'], ['sangar', 34.677, 76.399, 'Jubar sangar'], ['sangar', 34.672, 76.391, 'Jubar sangar'], ['bunker', 34.690, 76.300, 'Kukarthang bunker'], ['sangar', 34.692, 76.305, 'Kukarthang sangar'], ['camp', 34.700, 76.350, 'Khalubar supply camp']],
    threats: [['sam', 34.684, 76.372], ['aaa', 34.694, 76.318]],
  },
  stinger: {
    title: 'Safed Sagar: the MANPADS threat', date: '27 to 28 May 1999', loadout: 'strike', side: 'loc',
    brief: 'Yesterday a MiG-27 was lost to engine failure and a MiG-21 to a shoulder-fired missile while searching for its pilot; an Mi-17 has also been shot down. Hunt the MANPADS teams and anti-aircraft guns covering the Batalik ridges so the strikes can continue. They will shoot at you: stay fast, stay high, dispense flares when warned.',
    note: 'Based on the losses of 27 and 28 May 1999. The air-defence sites here are illustrative.',
    centre: at(34.688, 76.37), targets: [['sam', 34.684, 76.372], ['sam', 34.695, 76.340], ['sam', 34.678, 76.405], ['aaa', 34.690, 76.318], ['aaa', 34.701, 76.388]], threatsAreTargets: true,
  },
  muntho: {
    title: 'Safed Sagar: Muntho Dhalo', date: 'June 1999', loadout: 'strike', side: 'loc', airframe: 'mirage',
    brief: 'Mirage 2000s are tasked against Muntho Dhalo, the intruders’ main logistics base in the Batalik sector: stores, ammunition, shelters and the command post. Bomb from high altitude, above the MANPADS. A clean strike here starves every post on the ridges.',
    note: 'Mirage 2000s did destroy the Muntho Dhalo logistics base in June 1999. Flown here from Leh; layout of the camp is illustrative.',
    centre: at(34.705, 76.43), targets: [['camp', 34.705, 76.430, 'Muntho Dhalo camp'], ['camp', 34.707, 76.436, 'Muntho Dhalo camp'], ['dump', 34.703, 76.425, 'Ammunition dump'], ['dump', 34.709, 76.428, 'Fuel and stores dump'], ['hq', 34.706, 76.433, 'Command post'], ['artillery', 34.700, 76.420, 'Gun position'], ['artillery', 34.711, 76.440, 'Gun position']],
    threats: [['aaa', 34.703, 76.437], ['aaa', 34.710, 76.422], ['sam', 34.699, 76.432]],
  },
  escort: {
    title: 'Safed Sagar: escort the strike (what if)', date: 'June 1999', loadout: 'intercept', side: 'loc', whatIf: true,
    brief: 'Four Mirage 2000s are striking Muntho Dhalo. PAF F-16s are flying combat air patrols on their side of the LOC, as they did throughout the conflict. Escort the strikers and keep the F-16s off them. Hold fire unless they cross the LOC, and do not cross it yourself.',
    note: 'What if: in 1999 the PAF F-16s stayed on their side and there was no air combat. Here a pair comes across.',
    centre: at(34.705, 76.43), targets: [['camp', 34.705, 76.430, 'Muntho Dhalo camp'], ['dump', 34.703, 76.425, 'Ammunition dump'], ['hq', 34.706, 76.433, 'Command post']],
  },
  galwan: {
    title: 'Ladakh 2020: LAC patrol', date: 'Summer 2020', loadout: 'intercept', side: 'lac',
    brief: 'During the 2020 standoff the IAF flew constant patrols along the LAC from Leh. PLAAF J-11s are approaching the Galwan sector. Intercept them before they reach the LAC and show them you are there. Do not cross the LAC and do not fire first: this is deterrence, not war.',
    note: 'There was no air combat in 2020. Win by getting to them in time, without firing.',
    centre: at(34.76, 78.22),
  },
};

export class HistoryMission extends ScrambleMission {
  constructor(world, mode = 'history', o = {}) {
    super(world, mode, o);
    const H = HISTORY[o.mission] ?? HISTORY.batalik; this.H = H; this.key = o.mission ?? 'batalik'; this.waves = []; this.nBandits = 0;
    this.border = BORDERS[H.side]; this.axis = H.side === 'loc' ? { brg: 300, line: 0, label: 'LOC (approx.)', side: 'the LOC', from: 'the north-west', border: BORDERS.loc } : { brg: 45, line: 0, label: 'LAC (approx.)', side: 'the LAC', from: 'the north-east', border: BORDERS.lac };
    this.centre = new Vector3(H.centre.x, 0, H.centre.z); this.centre.y = world.hf.height(this.centre.x, this.centre.z) + 400; this.crossT = 0; this.fired = 0; this.flags = {}; this.strikers = []; this.shadow = [];
    world.roe = H.side === 'lac' || this.key === 'escort' ? 'hold' : 'free';
    let n = 0; const mk = (kind, lat, lon, name, objective) => { const p = xz(lat, lon), t = new GroundTarget('g' + ++n, kind, p.x, p.z, world.hf, { name, objective, delay: world.rand() * 4 }); world.ground.push(t); return t; };
    for (const [k, lat, lon, name] of H.targets ?? []) mk(k, lat, lon, name, true);
    for (const [k, lat, lon] of H.threats ?? []) mk(k, lat, lon, undefined, false);
    if (H.threatsAreTargets) for (const g of world.ground) g.objective = true;
    if (o.start === 'air') { const h = dirFrom(bearing({ x: 0, z: 0 }, this.centre)); world.spawn('air'); const p = new Vector3(this.centre.x - h.x * 45000, 9500, this.centre.z - h.z * 45000); world.placeAir(p, bearing(p, this.centre), 260); this.set('transit'); }
    else { world.start = new GroundStart(world); this.set('start'); }
    if (this.key === 'escort') this.setupStrikers();
    if (this.key === 'galwan') this.setupShadow();
  }
  get canSkip() { const w = this.w; return !w.fm.wow && (!w.start || w.start.done) && (this.phase === 'climb' || this.phase === 'transit'); }
  /** Fast travel to just outside the target area; the Hammer flight is brought along in the escort mission. */
  skipTransit() {
    if (!this.canSkip) return false; const R = this.key === 'galwan' ? 58000 : 30000, p = this.jumpTo(this.centre, R, 9500);
    this.strikers.forEach((j, i) => { j.pos.set(p.x + 1200 + i * 300, p.y + 100, p.z + 1500 + i * 300); j.vel.copy(this.w.fm.vel); });
    this.set('transit'); return true;
  }
  get objectives() { return this.w.ground.filter(g => g.objective); }
  get left() { return this.objectives.filter(g => g.alive); }

  // --- AI flights for the escort and LAC missions
  setupStrikers() {
    const w = this.w, c = this.centre, s = new Vector3(-12000, 8800, -9000);
    for (let i = 0; i < 4; i++) {
      const j = w.addJet(new Jet('striker' + i, 'mirage', 'blue', `Hammer ${i + 1}`, new Vector3(s.x - i * 250, s.y + i * 60, s.z + i * 400), bearing(s, c), 230)); j.declared = true; let dropped = false;
      j.brain = { jet: j, step: (dt, world) => { if (!j.alive) return; if (this.phase === 'start' || this.phase === 'climb') { const a = Math.atan2(j.pos.z, j.pos.x) + 0.4; j.dir.set(Math.cos(a) * 9000 - j.pos.x, 0, Math.sin(a) * 9000 - j.pos.z).normalize(); j.speedCmd = 200; j.nCmd = 2; return; } const home = dropped; const t = home ? new Vector3(0, 8500, 0) : c; const r = t.clone().sub(j.pos), d = Math.hypot(r.x, r.z); j.dir.set(r.x / d, clamp((9200 - j.pos.y) / 4000, -0.15, 0.15), r.z / d).normalize(); j.speedCmd = 240; j.nCmd = 3;
        const mm = world.missiles.find(x => x.target === j && x.pos.distanceTo(j.pos) < 8000); if (mm) { j.nCmd = 6; j.dir.set(-r.z / d * (i % 2 ? 1 : -1), -0.1, r.x / d * (i % 2 ? 1 : -1)).normalize(); if (world.time - (j.cmT ?? -9) > 0.9) { j.cmT = world.time; world.release(j, mm.type.kind === 'ir' ? 'flare' : 'chaff'); } }
        if (!dropped && d < 5500 && this.phase !== 'start') { dropped = true; const tg = this.left[i % Math.max(1, this.left.length)]; if (tg) setTimeoutSim(world, 22, () => { if (j.alive || true) { world.bus.emit('groundBlast', { pos: tg.pos.clone(), big: true }); blast(world, tg.pos, 45, j); } }); this.say(j.callsign, `${j.callsign}, bombs gone.`, { pri: 2 }); } } };
      w.brains.push(j.brain); this.strikers.push(j);
    }
  }
  setupShadow() {
    const w = this.w, n = nearestOn(BORDERS.lac, { x: 62000, z: -70000 }), p = new Vector3(n.x + n.nx * 30000, 9500, n.z + n.nz * 30000), tgt = new Vector3(n.x - n.nx * 30000, 9500, n.z - n.nz * 30000);
    for (let i = 0; i < 2; i++) {
      const j = w.addJet(new Jet('pla' + i, 'j11', 'red', `Bogey ${i + 1}`, new Vector3(p.x + i * 1500, p.y + i * 300, p.z - i * 1500), bearing(p, tgt), 240)); let turned = false; this.shadow.push(j);
      j.brain = { jet: j, step: (dt, world) => { if (!j.alive) return; if (this.phase === 'start' || this.phase === 'climb') { j.speedCmd = 180; j.dir.set(n.nx, 0, n.nz); j.nCmd = 2; return; }
        const R = j.pos.distanceTo(world.fm.pos); if (!turned && R < 11000) { turned = true; this.say(AW, `Vajra One, Netra, the ${i ? 'second' : 'lead'} J-11 is turning away. They have seen you.`, { pri: 3 }); }
        const t = turned ? new Vector3(n.x + n.nx * 70000, 9500, n.z + n.nz * 70000) : tgt; const r = t.clone().sub(j.pos), d = Math.hypot(r.x, r.z); j.dir.set(r.x / d, 0, r.z / d); j.speedCmd = turned ? 300 : 245; j.nCmd = 4; j.turned = turned;
        j.radarOnPlayer = R < 40000 ? 2 : 0; } };
      w.brains.push(j.brain);
    }
  }

  // --- flow
  get objective() {
    const w = this.w, f = w.fm, n = this.left.length, st = w.start;
    if (st && !st.done) return st.cold ? 'SCRAMBLE! Run to the jet (Enter to skip)' : st.phase === 'cockpit' ? 'Start the engine: Enter' : st.phase === 'starting' ? `Engine start: ${st.step?.label ?? ''}` : 'Engine at idle. Throttle up (W), then release the brakes (B).';
    switch (this.phase) {
      case 'start': return `Throttle up (W), brakes off (B), rotate at 135 kt. Runway ${w.hf.base.takeoff}.`;
      case 'climb': return f.gearDown ? 'Positive rate: gear up (G).' : 'Climb out and follow the cue. Tab or ⏩ skips the transit.';
      case 'transit': return `Transit to ${this.H.side === 'lac' ? 'the Galwan sector' : 'the Batalik sector'}: ${Math.round(this.steer.dist / 1000)} km. Tab or ⏩ skips the trip.`;
      case 'attack': return this.key === 'galwan' ? 'Intercept the J-11s before they reach the LAC. Do not fire, do not cross the LAC.' : this.key === 'escort' ? 'Protect the Hammer flight. Hold fire unless the F-16s cross the LOC.' : `Destroy the targets: ${n} left. T selects a target, X picks LGB or missile. Stay above the MANPADS.`;
      case 'egress': return 'Mission accomplished. Turn for home.';
      default: return '';
    }
  }
  bind() {
    super.bind(); const w = this.w, b = w.bus;
    b.on('groundKill', ({ target, by }) => { if (!target.objective && !target.K.threat) return; if (by === w.playerEnt) w.stats.kills++; const n = this.left.length;
      this.say(by === w.playerEnt ? ME : by?.callsign ?? W2, target.K.threat ? `${target.name} destroyed.` : `Shack! ${target.name} destroyed.`, { pri: 3 }); if (n && target.objective) this.say(AW, `Good hits. ${n} target${n > 1 ? 's' : ''} remaining.`, { delay: 2, pri: 2 }); });
    b.on('aaa', () => this.say(W2, 'Vajra One, triple-A, triple-A! Tracers below you!', { pri: 4, key: 'aaa', gap: 20 }));
    b.on('launch', ({ missile: m }) => { if (m.key === 'manpad' && m.target === w.playerEnt) this.say(W2, 'Vajra One, SAM launch from the ridge! Flares, flares!', { pri: 5, key: 'manpad', gap: 6 }); });
    b.on('playerShot', ({ missile: m }) => { if (m.type.kind !== 'ag' && w.roe !== 'free') this.fired++; if (m.type.kind === 'ag') this.say(ME, m.key === 'lgb' ? 'Vajra One, bombs away, lasing.' : 'Vajra One, rifle.', { pri: 2, key: 'agshot', gap: 3 }); });
    b.on('released', ({ time }) => { this.scrambleT = time; this.say(TW, `Vajra One, Leh Tower, scramble, runway 25, cleared for take-off. ${this.H.date}.`, { pri: 3 }); });
    b.on('airborne', () => { if (this.airborneT == null && w.start) { this.set('climb'); this.airborneT = w.time - w.start.t0; this.say(TW, 'Vajra One, airborne. Contact Netra.', { delay: 2 }); this.banner('Airborne', 'Long way to the target? Press Tab or ⏩ to skip the transit'); } });
  }
  banner(title, sub, kind = '') { this.w.bus.emit('banner', { title, sub, kind }); }
  updateSteer() {
    const w = this.w, f = w.fm, s = this.steer, g = w.gtarget;
    if (this.phase === 'start') { const p = w.hf.runwayPoint(-9000); s.pos.set(p.x, 4900, p.z); s.label = 'DEP'; }
    else if (this.phase === 'egress') { const b = w.hf.base; s.pos.set(b.x, 7000, b.z); s.label = 'HOME'; }
    else if (this.key === 'galwan' && this.phase === 'attack') { const j = this.shadow.find(x => x.alive && !x.turned) ?? this.shadow[0]; s.pos.copy(j.pos); const n = nearestOn(BORDERS.lac, j.pos), past = beyond(BORDERS.lac, j.pos) + 6000; if (past > 0) { s.pos.x -= n.nx * past; s.pos.z -= n.nz * past; } s.label = 'BOGEY'; }
    else if (this.key === 'escort' && this.phase === 'attack') { const j = this.strikers.find(x => x.alive); if (j) { s.pos.copy(j.pos); s.label = 'HAMMER'; } }
    else if (g && this.phase === 'attack') { s.pos.copy(g.pos); s.pos.y = Math.max(f.pos.y, g.pos.y + 4500); s.label = 'TGT'; }
    else { s.pos.copy(this.centre); s.pos.y = Math.max(8500, this.centre.y + 4500); s.label = this.phase === 'climb' || this.phase === 'transit' ? 'IP' : 'TGT'; }
    s.dist = Math.hypot(s.pos.x - f.pos.x, s.pos.z - f.pos.z); s.brg = bearing(f.pos, s.pos);
  }
  update() {
    const w = this.w, f = w.fm; this.updateSteer(); if (this.phase === 'done') return;
    if (this.phase === 'climb' && this.age > 25 && !f.wow) this.set('transit');
    const R = Math.hypot(f.pos.x - this.centre.x, f.pos.z - this.centre.z);
    if (this.phase === 'transit' && R < (this.key === 'galwan' ? 60000 : 32000)) { this.set('attack'); this.brief(); if (!w.gtarget) w.cycleGround(); }
    // rules of engagement: the border is not to be crossed, and in the LAC mission nobody fires first
    if (!f.wow && beyond(this.border, f.pos) > 500) { this.crossT += w.time - (this.lastT ?? w.time); this.say(AW, `Vajra One, Netra, you are across ${this.axis.side}! Turn back now!`, { pri: 5, key: 'cross', gap: 12 }); if (this.crossT > 20) return this.finish(false, `Crossed ${this.axis.side}: the orders were never to cross it`); }
    this.lastT = w.time;
    if (this.key === 'galwan') return this.galwan();
    if (this.key === 'escort') return this.escort();
    if (this.phase === 'attack' && !this.left.length) { this.set('egress'); this.say(AW, `Vajra One, Netra, all targets destroyed. Outstanding. Return to base.`, { pri: 3 }); this.banner('Targets destroyed', 'Mission accomplished. Turn for home.', 'good'); }
    if (this.phase === 'egress' && this.age > 25) this.finish(true, `${this.H.title}: targets destroyed`);
  }
  brief() {
    const n = this.left.length;
    if (this.key === 'galwan') this.say(AW, `Vajra One, Netra, two J-11s, ${bra(this.w.fm.pos, this.shadow[0]).text}, heading for the LAC. Intercept. Weapons hold.`, { pri: 4 });
    else if (this.key === 'escort') this.say(AW, 'Vajra One, Netra, Hammer flight is inbound to Muntho Dhalo. Two F-16s orbiting across the LOC. Weapons hold.', { pri: 4 });
    else { this.say(AW, `Vajra One, Netra, you are in the Batalik sector. ${n} targets marked on your HUD. Expect MANPADS on the ridges.`, { pri: 4 }); this.banner(this.H.title, `${n} targets. T: next target · X: LGB or missile · Space: release`, 'warn'); }
  }
  galwan() {
    const w = this.w; if (this.phase !== 'attack') return;
    if (this.fired) return this.finish(false, 'You fired first. The orders were clear: deterrence, not war');
    if (this.shadow.some(j => j.alive && beyond(BORDERS.lac, j.pos) < -4000)) return this.finish(false, 'The J-11s crossed the LAC before you reached them');
    if (this.shadow.every(j => j.turned) && this.shadow.every(j => beyond(BORDERS.lac, j.pos) > 15000)) { this.say(AW, 'Vajra One, Netra, both J-11s are heading home. Message delivered. RTB.', { pri: 3 }); this.banner('They turned back', 'Deterrence worked. No shots fired.', 'good'); this.finish(true, 'The J-11s turned back at the LAC'); }
  }
  escort() {
    const w = this.w; if (this.phase !== 'attack') return;
    if (!this.flags.f16) {
      this.flags.f16 = 1; const n = nearestOn(BORDERS.loc, this.centre), p = new Vector3(n.x + n.nx * 22000, 9800, n.z + n.nz * 22000);
      for (let i = 0; i < 2; i++) { const j = w.addJet(new Jet('f16' + i, 'f16', 'red', `Bogey ${i + 1}`, new Vector3(p.x + i * 1800, p.y, p.z), bearing(p, this.centre), 260)); const br = new FighterBrain(j, { mode: 'transit', route: [this.centre.clone().setY(9000)], skill: this.level.skill + 0.1, home: p.clone(), bvr: this.level.bvr, wvr: 2, aggression: 0 }); j.brain = br; w.brains.push(br); this.bandits.push(j); } this.flags.f16t = w.time + 20;
    }
    for (const b of this.bandits) if (b.alive && b.brain && !b.brain.target && b.brain.mode !== 'egress' && this.flags.f16t && w.time > this.flags.f16t) { if (this.left.length) b.brain.engage(this.strikers.find(s => s.alive) ?? w.playerEnt); else { b.brain.mode = 'egress'; if (!this.flags.bug) { this.flags.bug = 1; this.say(AW, 'Vajra, Netra, the F-16s are turning back west. Let them go.', { pri: 3 }); } } }
    for (const b of this.bandits) if (b.alive && b.brain?.mode === 'egress' && beyond(BORDERS.loc, b.pos) > 25000) { b.alive = false; b.gone = true; this.say(AW, 'Vajra, Netra, one F-16 has run back across the LOC.', { pri: 2 }); }
    const crossed = this.bandits.some(b => b.alive && beyond(BORDERS.loc, b.pos) < 0); if (crossed && w.roe !== 'free') { this.declare('line'); this.banner('F-16s across the LOC', 'Hostile declared. Weapons free!', 'warn'); }
    const alive = this.strikers.filter(j => j.alive).length;
    if (!alive) return this.finish(false, 'Hammer flight was shot down');
    if (!this.left.length && !this.alive.length && !this.flags.done) { this.flags.done = 1; this.say(AW, 'Vajra, Netra, targets destroyed and the F-16s are gone. Escort Hammer home.', { pri: 3 }); this.banner('Strike successful', `${alive} of 4 Mirages coming home`, 'good'); setTimeoutSim(w, 20, () => this.finish(true, 'Strike delivered, escort complete')); }
  }
  requestLanding() { super.requestLanding(); }
  finish(ok, reason) {
    if (this.result) return; const w = this.w, st = w.stats, items = [], add = (label, pts, max, note) => items.push({ label, pts: Math.round(pts), max, note });
    if (this.scrambleT != null) { const a = this.airborneT ?? 999; add('Scramble', clamp(1 - (a - 150) / 300) * 15, 15, `Airborne ${mmss(a)} after the alarm (target under 2:30)`); }
    const obj = this.objectives;
    if (this.key === 'galwan') add('Deterrence', ok ? 60 : 0, 60, ok ? 'Both J-11s turned back, no shots fired' : reason);
    else if (this.key === 'escort') { const a = this.strikers.filter(j => j.alive).length; add('Strikers home', a * 10, 40, `${a} of 4 Mirages survived`); add('Targets', 20 * obj.filter(g => !g.alive).length / Math.max(1, obj.length), 20, `${obj.filter(g => !g.alive).length} of ${obj.length} destroyed`); }
    else add('Targets destroyed', 60 * obj.filter(g => !g.alive).length / Math.max(1, obj.length), 60, `${obj.filter(g => !g.alive).length} of ${obj.length}`);
    add('Rules of engagement', this.crossT > 0 || (this.key === 'galwan' && this.fired) ? 0 : 15, 15, this.crossT > 0 ? `Across ${this.axis.side} for ${Math.round(this.crossT)} s` : `${this.axis.side} respected`);
    add('Survivability', clamp(1 - st.hits * 0.5) * 10, 10, st.hits ? `Hit ${st.hits} time${st.hits > 1 ? 's' : ''}` : 'No damage');
    const got = items.reduce((s, i) => s + Math.max(0, i.pts), 0), max = items.reduce((s, i) => s + i.max, 0);
    this.result = { ok, reason, title: ok ? 'Mission accomplished' : w.fm.crashed ? 'Aircraft lost' : 'Mission failed', items, score: Math.round(got / max * 100), time: w.time, fuel: w.fm.fuelTotal, mode: this.mode };
    this.set('done'); w.bus.emit('result', this.result);
  }
}
/** Mission-scoped delay on simulation time. */
function setTimeoutSim(w, s, fn) { const t = w.time + s; const b = { jet: { gone: false, alive: true }, step: () => { if (w.time >= t && !b.fired) { b.fired = true; fn(); b.jet.gone = true; } } }; w.brains.push(b); }
