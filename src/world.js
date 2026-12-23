import { Vector3, Quaternion } from './core/three.js';
import { DEG, clamp, rng, dirFrom, lag } from './core/math.js';
import { Bus } from './core/events.js';
import { AIRFRAMES } from './data/aircraft.js';
import { WEAPONS, LOADOUTS, GUN, COUNTERMEASURES } from './data/weapons.js';
import { blast } from './weapons/ground.js';
import { FlightModel } from './flight/flightModel.js';
import { LandingGuidance } from './avionics/ils.js';
import { SensorSuite } from './avionics/sensors.js';
import { Warnings } from './avionics/warnings.js';
import { launchZone } from './avionics/dlz.js';
import { Missile } from './weapons/missile.js';
import { Radio } from './comms/radio.js';

const d = new Vector3(), e = new Vector3(), f = new Vector3();
const STEP = 1 / 120;

/** The whole simulation state. Contains no rendering or DOM code, so it runs the same in Node and the browser. */
export class World {
  constructor(hf, sector, { airframe = 'tejas', loadout = 'intercept', seed = 7, wind = null, unlimited = false } = {}) {
    this.unlimited = unlimited; this.lastShot = -9;
    this.hf = hf; this.sector = sector; this.bus = new Bus(); this.rand = rng(seed); this.time = 0; this.acc = 0; this.airborneAt = Infinity;
    const lo = LOADOUTS[loadout]; this.loadout = lo;
    this.fm = new FlightModel(AIRFRAMES[airframe], lo);
    const fm = this.fm, w = this;
    this.playerEnt = {
      id: 'player', side: 'blue', type: airframe, typeName: fm.a.name, callsign: 'Vajra One', alive: true, rcs: fm.a.rcs, health: 1,
      pos: fm.pos, vel: fm.vel, quat: fm.quat, get afterburner() { return fm.ab > 0.3; }, get onGround() { return fm.wow; },
      hit: (dmg, _w, by) => this.playerHit(dmg, by),
    };
    this.jets = []; this.brains = []; this.missiles = []; this.bullets = []; this.cms = []; this.ground = []; this.gsel = null;
    this.airframe = airframe; this.weapon = fm.arms.bvr; this.gunRounds = GUN.rounds; this.gunAcc = 0; this.trigger = false; this.cm = { ...COUNTERMEASURES }; this.dlz = null; this.dlzT = 0; this.roe = 'hold'; if (!fm.stores[this.weapon]) this.weapon = [fm.arms.wvr, 'lgb', 'agm'].find(k => fm.stores[k]) ?? 'gun';
    this.baseWind = wind ?? sector.wind; this.wind = new Vector3(); this.gust = new Vector3();
    this.env = {
      bus: this.bus, wind: this.wind, ground: (x, z) => hf.height(x, z), normal: (x, z, o) => hf.normal(x, z, o), paved: (x, z) => hf.onRunway(x, z),
      slopeAlong: (p, Z) => (hf.height(p.x - Z.x * 5, p.z - Z.z * 5) - hf.height(p.x + Z.x * 5, p.z + Z.z * 5)) / 10,
    };
    this.ils = new LandingGuidance(hf); this.sensors = new SensorSuite(this); this.warnings = new Warnings(this); this.radio = new Radio(this);
    this.stats = { shots: 0, kills: 0, wingKills: 0, hits: 0, roe: 0 };
    this.bus.on('airborne', () => { if (this.airborneAt === Infinity) this.airborneAt = this.time; });
    this.mission = null; w.ilsRead = null;
  }
  get others() { return this.jets; }
  get awacs() { return this.jets.find(j => j.type === 'netra'); }
  combatants(side) { return [this.playerEnt, ...this.jets].filter(x => x.alive && x.side === side && x.type !== 'netra' && !x.onGround); }
  addJet(j, brain) { this.jets.push(j); if (brain) { j.brain = brain; this.brains.push(brain); } return j; }

  /** Place the player: 'runway' (lined up), 'air' or 'final'. */
  spawn(where) {
    const b = this.hf.base, fm = this.fm;
    if (where === 'runway') {
      const s = b.length / 2 - 90, p = this.hf.runwayPoint(s), hdg = b.heading + 180;   // departures use 25, downhill and down-valley
      const slope = Math.atan((b.elevHigh - b.elevLow) / b.length);
      fm.pos.set(p.x, this.hf.runwayElev(s) - fm.a.gear.main[1] - 0.14, p.z); fm.quat.setFromAxisAngle(d.set(0, 1, 0), -hdg * DEG).multiply(pitchQuat(-slope)); fm.gearDown = true;
    } else {
      const dist = where === 'final' ? 16000 : 0, p = where === 'final' ? this.ils.point(dist + this.ils.legA) : new Vector3(this.sector.cap.x, this.sector.cap.alt, this.sector.cap.z);
      const hdg = where === 'final' ? b.approach.offsetCourse : 90, sp = where === 'final' ? 120 : 270, h = dirFrom(hdg);
      const g = where === 'final' ? -b.approach.glide * DEG : 0;
      fm.pos.copy(p); fm.vel.set(h.x * sp, sp * Math.tan(g), h.z * sp); fm.quat.setFromAxisAngle(d.set(0, 1, 0), -hdg * DEG).multiply(pitchQuat(where === 'final' ? 0.02 : 0.03));
      fm.gearDown = where === 'final'; fm.gear = +fm.gearDown; fm.flap = fm.gear; fm.flapsDown = fm.gearDown; fm.controls.throttle = where === 'final' ? 0.45 : 0.62; fm.rpm = 0.75;
      if (where === 'final') { fm.fuel = fm.a.fuel * 0.45; fm.tankFuel = 0; }
      this.airborneAt = 0;
    }
    fm.step(1e-4, this.env); this.ilsRead = this.ils.read(fm.pos, fm.vel);
  }

  /** Put the player in level flight at a point, heading and speed. */
  placeAir(p, hdg, sp) {
    const fm = this.fm, h = dirFrom(hdg); fm.pos.copy(p); fm.vel.set(h.x * sp, 0, h.z * sp); fm.quat.setFromAxisAngle(d.set(0, 1, 0), -hdg * DEG).multiply(pitchQuat(0.03)); fm.step(1e-4, this.env); this.ilsRead = this.ils.read(fm.pos, fm.vel);
  }
  step(dt) {
    dt = Math.min(dt, 0.1); this.acc += dt;
    while (this.acc >= STEP) { this.acc -= STEP; this.tick(STEP); }
    const fm = this.fm;
    this.ilsRead = this.ils.read(fm.pos, fm.vel);
    this.sensors.update(dt); this.warnings.update(dt); this.radio.update(dt); this.mission?.update(dt);
    this.dlzT -= dt;
    const t = this.sensors.target;
    if (!t || this.weapon === 'gun' || WEAPONS[this.weapon]?.ground) this.dlz = null;
    else if (this.dlzT <= 0) { this.dlzT = 0.5; this.dlz = launchZone(this.weapon, fm.pos, fm.vel, t.pos, t.vel); }
  }
  tick(dt) {
    this.time += dt; const fm = this.fm;
    // wind strengthens with height above ground; turbulence is filtered noise, worst near ridges
    const bw = this.baseWind, k = bw.speed * clamp(0.75 + (fm.pos.y - 3300) / 5000, 0.5, 2.6), from = dirFrom(bw.from);
    const rough = clamp(1.4 - fm.agl / 1500, 0.1, 1) * bw.speed * 0.22;
    for (const ax of ['x', 'y', 'z']) this.gust[ax] = lag(this.gust[ax], (this.rand() - 0.5) * rough * 14, 1.1, dt);
    if (fm.agl < 12) this.gust.y *= 0.99;
    this.wind.set(-from.x * k, 0, -from.z * k).add(this.gust);
    this.start?.tick(dt);
    fm.step(dt, this.env);
    if (fm.crashed && this.playerEnt.alive) { this.playerEnt.alive = false; this.bus.emit('playerDown', { reason: fm.crashed, pos: fm.pos.clone() }); }
    for (const b of this.brains) b.step(dt, this);
    for (const j of this.jets) j.step(dt, this);
    for (const g of this.ground) g.step(dt, this);
    if (this.jets.some(j => j.gone)) { this.jets = this.jets.filter(j => !j.gone); this.brains = this.brains.filter(b => !b.jet.gone); }
    for (const m of this.missiles) m.step(dt, this, m.shooter.id === 'player' ? !!m.target && this.sensors.tracks.has(m.target.id) : m.shooter.alive);
    if (this.missiles.some(m => !m.alive)) this.missiles = this.missiles.filter(m => m.alive);
    this.gunnery(dt);
    for (const c of this.cms) { c.t += dt; c.vel.multiplyScalar(1 - 1.4 * dt); c.vel.y -= (c.kind === 'flare' ? 6 : 2) * dt; c.pos.addScaledVector(c.vel, dt); }
    if (this.cms.length && this.cms[0].t > 5) this.cms.shift();
  }

  // --- Weapons -------------------------------------------------------------------------------
  mayFire(shooter, target) { return shooter.side === 'red' || (this.roe === 'free' && target.declared); }
  /** IR missiles need the seeker on the target; radar missiles need a track. Returns a reason when a shot is refused. */
  launchCheck() {
    const fm = this.fm, k = this.weapon; if (k === 'gun') return null;
    if (fm.wow) return 'WOW'; if (!fm.stores[k]) return 'NO STORES';
    if (WEAPONS[k].ground) { const r = this.agRange(); return !r ? 'NO GROUND TARGET' : r.off > WEAPONS[k].gimbal * 0.9 ? 'GIMBAL' : r.R > r.max ? 'OUT OF RANGE' : null; }
    const t = this.sensors.target; if (!t) return 'NO TARGET'; if (t.iff === 'friend') return 'FRIEND';
    d.copy(t.pos).sub(fm.pos); const R = d.length(); d.divideScalar(R); e.set(0, 0, -1).applyQuaternion(fm.quat);
    const off = Math.acos(clamp(d.dot(e), -1, 1)) / DEG;
    if (off > WEAPONS[k].gimbal * 0.92) return 'GIMBAL';
    if (WEAPONS[k].kind === 'ir' && (R > WEAPONS[k].seekerRange || !this.hf.los(fm.pos, t.pos))) return 'NO SEEKER LOCK';
    return null;
  }
  fire() {
    if (this.weapon === 'gun') return;
    if (this.unlimited) return this.fireFree();
    const why = this.launchCheck(), fm = this.fm;
    if (why) { this.bus.emit('noShot', { why }); return; }
    if (WEAPONS[this.weapon].ground) { const g = this.gtarget; fm.stores[this.weapon]--; this.stats.shots++; const m = this.launch(this.weapon, this.playerEnt, g); this.bus.emit('playerShot', { missile: m }); if (!fm.stores[this.weapon]) this.cycleWeapon(); return; }
    const t = this.sensors.target;
    if (t.iff !== 'hostile' || this.roe !== 'free') { this.stats.roe++; this.bus.emit('roe', { track: t }); }
    fm.stores[this.weapon]--; this.stats.shots++;
    const m = this.launch(this.weapon, this.playerEnt, t.ent); m.dlzAtShot = this.dlz;
    this.bus.emit('playerShot', { missile: m });
    if (!fm.stores[this.weapon]) this.cycleWeapon();
  }
  /**
   * Unlimited mode: any time airborne, as often as the rails cycle (a quarter second), lock or no lock.
   * Without a usable target the missile leaves on the boresight and its seeker takes the first enemy it sees.
   */
  fireFree() {
    const fm = this.fm; if (fm.wow || fm.crashed) { this.bus.emit('noShot', { why: 'WOW' }); return; }
    if (this.time - this.lastShot < 0.25) return; this.lastShot = this.time;
    if (WEAPONS[this.weapon].ground) { if (!this.gtarget) this.cycleGround(); const g = this.gtarget; if (!g) { this.bus.emit('noShot', { why: 'NO GROUND TARGET' }); return; } this.stats.shots++; const m = this.launch(this.weapon, this.playerEnt, g); this.bus.emit('playerShot', { missile: m }); return; }
    const t = this.sensors.target, ent = t && t.iff !== 'friend' && t.ent.alive ? t.ent : null; this.stats.shots++;
    const m = this.launch(this.weapon, this.playerEnt, ent); m.seek = true; m.dlzAtShot = this.dlz;
    this.bus.emit('playerShot', { missile: m });
  }
  launch(key, shooter, target) {
    const side = (this.sideToggle = -(this.sideToggle ?? 1));
    d.set(side * 2.6, -0.9, -1).applyQuaternion(shooter.quat).add(shooter.pos);
    e.set(0, -1, 0).applyQuaternion(shooter.quat).multiplyScalar(7).add(shooter.vel);
    const m = new Missile(key, shooter, target, d, e); this.missiles.push(m); this.bus.emit('launch', { missile: m }); return m;
  }
  cycleWeapon() {
    const o = [this.fm.arms.bvr, this.fm.arms.wvr, 'lgb', 'agm', 'gun'], i = o.indexOf(this.weapon), n = o.length;
    for (let k = 1; k <= n; k++) { const w = o[(i + k) % n]; if (w === 'gun' || this.fm.stores[w]) { this.weapon = w; break; } }
    if (WEAPONS[this.weapon]?.ground && !this.gtarget) this.cycleGround();
    this.dlzT = 0; this.bus.emit('weapon', { key: this.weapon });
  }
  missileHit(m, miss) {
    if (m.type.ground) return this.groundBlast(m);
    const pk = m.type.warhead * clamp(1.25 - miss / m.type.fuze);
    this.bus.emit('detonate', { pos: m.pos.clone(), missile: m, miss, target: m.target });
    m.target.hit(this.rand() < pk ? 0.8 + this.rand() * 0.4 : 0.2 + this.rand() * 0.25, this, m.shooter);
  }
  /** Bomb or missile warhead on the ground: blast damage to every target around it. */
  groundBlast(m) {
    m.alive = false; const p = m.pos.clone(), h = this.hf.height(p.x, p.z); if (p.y < h + 2) p.y = h + 2;
    this.bus.emit('groundBlast', { pos: p, missile: m, big: m.key === 'lgb' }); blast(this, p, m.type.blast, m.shooter);
  }
  get gtarget() { const g = this.ground.find(x => x.id === this.gsel); return g?.alive ? g : null; }
  /** Next known live ground target, nearest the nose first. Returns it, or null. */
  cycleGround() {
    const f = this.fm, n = d.set(0, 0, -1).applyQuaternion(f.quat), list = this.ground.filter(g => g.alive && g.known && g.pos.distanceTo(f.pos) < 60000)
      .map(g => ({ g, a: Math.acos(clamp(e.copy(g.pos).sub(f.pos).normalize().dot(n), -1, 1)) })).sort((a, b) => a.a - b.a).map(x => x.g);
    if (!list.length) { this.gsel = null; return null; } const i = list.findIndex(g => g.id === this.gsel); this.gsel = list[(i + 1) % list.length].id; this.bus.emit('gtarget', { target: this.gtarget }); return this.gtarget;
  }
  /** Air-to-ground launch geometry for the selected weapon: slant range, maximum range from height and speed, off-boresight angle. */
  agRange(k = this.weapon) {
    const g = this.gtarget, W = WEAPONS[k], f = this.fm; if (!g || !W?.ground) return null;
    const R = g.pos.distanceTo(f.pos), above = Math.max(0, f.pos.y - g.pos.y), V = f.vel.length();
    const max = W.maxRange * (k === 'lgb' ? clamp((above + 1500) / 9000, 0.3, 1.15) : clamp((above + 4000) / 9000, 0.5, 1.1)) * clamp(V / 250, 0.75, 1.3);
    const off = Math.acos(clamp(e.copy(g.pos).sub(f.pos).normalize().dot(d.set(0, 0, -1).applyQuaternion(f.quat)), -1, 1)) / DEG;
    return { R, max, off, above, inRange: R <= max && off < W.gimbal * 0.9 };
  }
  release(ent, kind) {
    d.set((this.rand() - 0.5) * 30, -18, 25).applyQuaternion(ent.quat).add(ent.vel);
    this.cms.push({ pos: ent.pos.clone(), vel: d.clone(), t: 0, kind }); this.bus.emit('cm', { kind, ent });
    for (const m of this.missiles) if (m.target === ent) m.decoy(this, kind);
  }
  playerCM() {
    for (const k of ['chaff', 'flare']) if (this.cm[k] > 0) { if (!this.unlimited) this.cm[k]--; this.release(this.playerEnt, k); }
    this.bus.emit('playerCM');
  }
  gunnery(dt) {
    const fm = this.fm;
    if (this.trigger && this.weapon === 'gun' && this.gunRounds > 0 && !fm.wow && !fm.crashed) this.fireGun(this.playerEnt, dt);
    for (const b of this.bullets) {
      b.t += dt; b.prev.copy(b.pos); b.vel.y -= 9.8 * dt; b.vel.multiplyScalar(1 - 0.12 * dt); b.pos.addScaledVector(b.vel, dt);
      for (const t of b.side === 'blue' ? this.jets : [this.playerEnt, ...this.jets]) {
        if (!t.alive || t.side === b.side) continue;
        d.copy(b.pos).sub(b.prev); e.copy(t.pos).sub(b.prev); const s = clamp(e.dot(d) / d.lengthSq(), 0, 1);
        if (e.addScaledVector(d, -s).length() < 7) { b.t = 99; t.hit(b.dmg ?? GUN.damage, this, b.shooter); this.bus.emit('gunHit', { pos: b.pos.clone(), target: t }); break; }
      }
      if (b.t < 99 && b.pos.y < this.hf.height(b.pos.x, b.pos.z) + 3) {
        if (b.side === 'blue') for (const g of this.ground) if (g.alive && b.pos.distanceTo(g.pos) < 16) g.hit(0.12, this, b.shooter);
        b.t = 99; if (b.side === 'blue' && this.rand() < 0.35) this.bus.emit('gunHit', { pos: b.pos.clone(), ground: true });
      }
    }
    if (this.bullets.length) this.bullets = this.bullets.filter(b => b.t < (b.life ?? GUN.life));
  }
  fireGun(shooter, dt) {
    shooter.gunAcc = (shooter.gunAcc ?? 0) + GUN.rate * dt;
    while (shooter.gunAcc >= 1) {
      shooter.gunAcc--; const own = shooter === this.playerEnt; if (own && !this.unlimited && this.gunRounds-- <= 0) { this.gunRounds = 0; return; }
      f.set((this.rand() - 0.5) * GUN.spread * 2, (this.rand() - 0.5) * GUN.spread * 2 + (own ? 0 : 0), -1).applyQuaternion(shooter.quat);
      if (!own) f.copy(shooter.nose).add(d.set(this.rand() - 0.5, this.rand() - 0.5, this.rand() - 0.5).multiplyScalar(0.012));
      this.bullets.push({ pos: shooter.pos.clone().addScaledVector(f, 9), prev: shooter.pos.clone(), vel: f.clone().multiplyScalar(GUN.muzzle).add(shooter.vel), t: 0, side: shooter.side, shooter });
      this.bus.emit('gun', { shooter });
    }
  }
  playerHit(dmg, by) {
    const D = this.fm.damage, r = this.rand(); this.stats.hits++; this.playerEnt.health -= dmg * 0.7;
    if (this.playerEnt.health <= 0.12) { this.fm.crash('Shot down'); }
    else if (r < 0.3) { D.engineL = 0.15; } else if (r < 0.55) D.engineR = 0.15; else if (r < 0.75) { D.controls = 0.55; } else if (r < 0.88) D.fuelLeak = 3; else D.radar = 0.1;
    this.bus.emit('playerHit', { dmg, by });
  }
}

const qx = new Quaternion(), ax = new Vector3(1, 0, 0);
const pitchQuat = a => qx.setFromAxisAngle(ax, a);
