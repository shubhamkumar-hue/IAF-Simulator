import { Vector3, Quaternion } from '../core/three.js';
import { G, DEG, KT, clamp, lag, headingOf } from '../core/math.js';
import { isa, cas } from '../core/atmosphere.js';
import { TANK, WEAPONS } from '../data/weapons.js';

const X = new Vector3(), Y = new Vector3(), Z = new Vector3();
const va = new Vector3(), vb = new Vector3(), F = new Vector3(), M = new Vector3(), t1 = new Vector3(), t2 = new Vector3(), t3 = new Vector3(), n = new Vector3();
const q1 = new Quaternion();

/**
 * Six-degree-of-freedom rigid body with a fly-by-wire control law.
 * Body axes follow Three.js: nose -Z, up +Y, right wing +X.
 *
 * The control law works like a modern delta: the stick commands load factor (pitch) and
 * velocity-vector roll rate; the computer converts load factor into angle of attack and clamps it
 * to alphaMax, so the jet cannot be pulled into a departure. It can still run out of lift.
 */
export class FlightModel {
  constructor(airframe, loadout) {
    this.a = airframe;
    this.pos = new Vector3(); this.vel = new Vector3(); this.quat = new Quaternion(); this.w = new Vector3();
    this.controls = { pitch: 0, roll: 0, yaw: 0, throttle: 0, brake: 0, airbrake: 0 };
    this.gearDown = true; this.gear = 1; this.flapsAuto = true; this.flapsDown = true; this.flap = 1;
    this.airbrake = 0; this.rpm = 0.3; this.ab = 0;
    this.fuel = airframe.fuel; this.tanks = loadout.tanks; this.tankFuel = loadout.tanks * TANK.fuel;
    this.arms = airframe.arms; this.stores = { [airframe.arms.bvr]: loadout.weapons.bvr, [airframe.arms.wvr]: loadout.weapons.wvr }; for (const k of ['lgb', 'agm']) if (loadout.weapons[k]) this.stores[k] = loadout.weapons[k];
    this.engineOn = true; this.startRpm = 0; this.full = { ...this.stores };   // a cold jet on the ORP has engineOn false until the start sequence spools it up
    this.fuelMax = this.fuel + this.tankFuel;
    this.damage = { engineL: 1, engineR: 1, controls: 1, fuelLeak: 0, radar: 1 };
    this.wow = false; this.crashed = null; this.gLoad = 1; this.alpha = 0; this.beta = 0;
    this.pilot = { reserve: 1, red: 0, conscious: true };
    this.touch = null; this.time = 0; this.sinceWow = 9;
  }
  get mass() {
    let m = this.a.emptyMass + this.fuel + this.tankFuel + this.tanks * TANK.mass + 120;
    for (const k in this.stores) m += WEAPONS[k].mass * this.stores[k];
    return m;
  }
  get fuelTotal() { return this.fuel + this.tankFuel; }
  get storeDrag() {
    let d = this.tanks * TANK.drag;
    for (const k in this.stores) d += WEAPONS[k].drag * this.stores[k];
    return d;
  }
  get nLimit() { return this.tanks > 0 && this.tankFuel > 50 ? this.a.nMaxHeavy : this.a.nMax; }
  jettisonTanks() { const had = this.tanks; this.tanks = 0; this.tankFuel = 0; return had; }

  /** Lift curve: linear, rolling over past alphaMax, collapsing in deep stall. */
  CL(alpha) {
    const a = Math.abs(alpha), lim = this.a.alphaMax * DEG, peak = this.a.CLa * lim;
    const c = a < lim ? this.a.CLa * a : Math.max(peak * (1 - (a - lim) * 1.6), 0.25);
    return Math.sign(alpha) * c;
  }

  step(dt, env) {
    if (this.crashed) return;
    this.time += dt;
    const { a, controls: c, pos, vel, quat, w } = this;
    const atm = isa(pos.y), mass = this.mass;
    X.set(1, 0, 0).applyQuaternion(quat); Y.set(0, 1, 0).applyQuaternion(quat); Z.set(0, 0, 1).applyQuaternion(quat);

    // --- Configuration
    this.gear = clamp(this.gear + (this.gearDown ? dt : -dt) / 4);
    if (this.flapsAuto) this.flapsDown = this.gearDown;
    this.flap = clamp(this.flap + (this.flapsDown ? dt : -dt) / 3);
    this.airbrake = lag(this.airbrake, c.airbrake, 0.35, dt);

    // --- Air data
    va.copy(vel).sub(env.wind);
    const V = Math.max(va.length(), 0.1);
    vb.copy(va).applyQuaternion(q1.copy(quat).conjugate());
    const alpha = V > 8 ? Math.atan2(-vb.y, -vb.z) : 0, beta = V > 8 ? Math.asin(clamp(vb.x / V, -1, 1)) : 0;
    const q = 0.5 * atm.rho * V * V, mach = V / atm.a, qS = q * a.S;

    // --- Engine: spool lag, then afterburner light-up
    const eng = (this.damage.engineL + this.damage.engineR) / 2;
    const hasFuel = this.fuelTotal > 0;
    const dry = clamp(c.throttle / 0.8), abCmd = clamp((c.throttle - 0.8) / 0.2);
    this.rpm = this.engineOn ? lag(this.rpm, hasFuel ? 0.3 + 0.7 * dry : 0, this.rpm < 0.7 ? 1.6 : 0.7, dt) : lag(this.rpm, this.startRpm, 2.2, dt);
    this.ab = lag(this.ab, hasFuel && this.rpm > 0.93 && c.throttle > 0.82 ? 0.25 + 0.75 * abCmd : 0, 0.35, dt);
    const lapse = Math.pow(atm.sigma, 0.75) * (1 - 0.18 * mach + 0.42 * Math.min(mach, 1.7) ** 2);
    const spool = clamp((this.rpm - 0.3) / 0.7);
    const dryT = a.thrustDry * (0.04 + 0.96 * spool ** 1.4) * lapse * eng * (hasFuel && this.engineOn ? 1 : 0);
    const abT = (a.thrustAB - a.thrustDry) * this.ab * lapse * eng;
    const thrust = dryT + abT;
    const flow = dryT * a.sfcDry + (this.ab > 0.05 ? (dryT + abT) * a.sfcAB * this.ab : 0) + (hasFuel && this.engineOn ? 0.12 : 0);
    let burn = (flow + this.damage.fuelLeak) * dt;
    const ext = Math.min(burn, this.tankFuel); this.tankFuel -= ext; this.fuel = Math.max(0, this.fuel - (burn - ext));
    this.fuelFlow = flow;

    // --- Aerodynamic forces. After touchdown at idle the elevons dump lift, so a skip does not become a bounce.
    const ground = this.wow || (this.sinceWow < 1.2 && c.throttle < 0.6), dump = ground && this.touch && c.throttle < 0.6 ? 0.55 : 1;
    const cl = dump * this.CL(alpha) + this.flap * 0.22 * clamp(1 - Math.abs(alpha) / 0.7);
    const wave = a.waveDrag * clamp((mach - 0.88) / 0.22) * (mach > 1.3 ? 1.15 - 0.12 * mach : 1);
    const overstall = Math.max(0, Math.abs(alpha) - a.alphaMax * DEG);
    const cd = a.CD0 + this.storeDrag + wave + a.K * (1 + clamp(mach - 0.95, 0, 0.8)) * cl * cl
      + this.gear * 0.02 + this.flap * 0.018 + this.airbrake * 0.055 + overstall * 1.2 + (1 - this.damage.controls) * 0.02;
    t1.copy(va).divideScalar(V);                       // velocity direction
    t2.crossVectors(X, t1).normalize();                // lift direction
    F.set(0, 0, 0).addScaledVector(t2, cl * qS).addScaledVector(t1, -cd * qS).addScaledVector(X, -0.9 * beta * qS).addScaledVector(Z, -thrust);
    this.stallMargin = a.alphaMax - Math.abs(alpha) / DEG;

    // --- Fly-by-wire law
    const auth = clamp(q / 5200) * (0.35 + 0.65 * this.damage.controls) * (this.pilot.conscious ? 1 : 0.2);
    const n0 = Y.y, nz = cl * qS / (mass * G), nMax = this.nLimit;
    const stick = this.pilot.conscious ? c.pitch : 0;
    const nCmd = stick >= 0 ? n0 + stick * (nMax - n0) : n0 + stick * (n0 - a.nMin);
    const aLim = (this.gear > 0.5 ? 19 : a.alphaMax) * DEG;
    const aCmd = clamp((nCmd * mass * G / Math.max(qS, 1) - this.flap * 0.22) / a.CLa, -12 * DEG, aLim);
    let wx, kx = 6 * auth;
    if (ground) {                                      // direct law with weight on wheels
      const pitch = Math.asin(clamp(-Z.y, -1, 1)), rel = pitch - env.slopeAlong(pos, Z);
      wx = clamp(stick, -0.3, 1) * 0.3; if (rel > 13 * DEG) wx = Math.min(wx, (15 * DEG - rel) * 2);
      kx = 5 * auth * (0.25 + Math.abs(stick));
    } else wx = clamp(2.6 * (aCmd - alpha), -0.9, 0.9) + (G / Math.max(V, 40)) * (nz - n0);
    const p = c.roll * a.rollMax * DEG * clamp(q / 11000, 0.12, 1) * (1 - 0.7 * clamp(Math.abs(alpha) / (a.alphaMax * DEG))) * (ground ? 0.15 : 1);
    const bCmd = -c.yaw * 7 * DEG;
    const wy = ground ? -c.yaw * 0.12 - 1.2 * beta : -p * Math.sin(alpha) - 1.8 * (beta - bCmd) + (G / Math.max(V, 40)) * X.y;
    const wz = -p * Math.cos(alpha);
    // angular acceleration in body axes
    M.set(kx * (wx - w.x), 3.5 * auth * (wy - w.y), 7 * auth * (wz - w.z));
    // natural nose-drop and wing rock once lift is gone
    if (!this.wow) {
      M.x -= overstall * 2.2 * clamp(q / 1500);
      if (overstall > 0.02) M.z += Math.sin(this.time * 2.7) * overstall * 5 * clamp(q / 1500);
      M.x -= 0.18 * w.x; M.y -= 0.18 * w.y; M.z -= 0.35 * w.z;
    }

    // --- Landing gear: three sprung, damped, steerable, braked contacts
    const wasDown = this.sinceWow < 1; let contact = 0; this.sink = 0;
    if (this.gear > 0.95 && pos.y - env.ground(pos.x, pos.z) < 8) {
      const g = a.gear, mains = [[-g.main[0], g.main[1], g.main[2]], g.main];
      for (let i = 0; i < 3; i++) {
        const nose = i === 2, L = nose ? g.nose : mains[i];
        t1.set(L[0], L[1], L[2]).applyQuaternion(quat);
        const px = pos.x + t1.x, pz = pos.z + t1.z, pen = env.ground(px, pz) - (pos.y + t1.y);
        if (pen <= 0) continue;
        contact++;
        env.normal(px, pz, n);
        t2.copy(w).applyQuaternion(quat).cross(t1).add(vel);               // contact-point velocity
        const vn = t2.dot(n);
        if (!wasDown) this.sink = Math.max(this.sink, -vn);
        const N = Math.max(0, (nose ? g.kNose : g.kMain) * pen - (nose ? g.cNose : g.cMain) * vn);
        const paved = env.paved(px, pz);
        // wheel heading, with nose-wheel steering fading out at speed
        t3.copy(Z).negate();
        if (nose) t3.applyAxisAngle(Y, -c.yaw * clamp(1.2 - vel.length() / 28, 0.05, 1) * 45 * DEG);
        t3.addScaledVector(n, -t3.dot(n)).normalize();
        const vl = t2.dot(t3), side = Y.clone().cross(t3).normalize(), vs = -t2.dot(side);
        const muR = (paved ? 0.02 : 0.13) + (nose ? 0 : 0.42 * c.brake * (paved ? 1 : 0.5));
        const f = side.multiplyScalar(N * 0.75 * clamp(vs / (0.1 * Math.max(Math.abs(vl), 4)), -1, 1));
        f.addScaledVector(t3, -N * muR * clamp(vl / 0.6, -1, 1)).addScaledVector(n, N);
        F.add(f);
        t1.cross(f).applyQuaternion(q1);
        M.x += t1.x / a.inertia[0]; M.y += t1.y / a.inertia[1]; M.z += t1.z / a.inertia[2];
      }
      if (contact && this.sink > a.gear.sinkLimit) this.crash('Undercarriage collapse: touchdown at ' + Math.round(this.sink * 197) + ' ft/min');
    }
    this.wow = contact > 0; const before = this.sinceWow; this.sinceWow = this.wow ? 0 : before + dt;
    if (this.wow && !wasDown && this.time > 2 && vel.length() > 20) {
      this.touch = { sink: this.sink, speed: V, x: pos.x, z: pos.z, t: this.time };
      env.bus?.emit('touchdown', this.touch);
    }
    if (before < 1 && this.sinceWow >= 1 && V > 40) env.bus?.emit('airborne');

    // --- Integrate
    this.gLoad = lag(this.gLoad, F.dot(Y) / (mass * G), 0.06, dt);
    vel.addScaledVector(F, dt / mass); vel.y -= G * dt;
    pos.addScaledVector(vel, dt);
    w.addScaledVector(M, dt);
    if (this.wow) w.multiplyScalar(1 - 0.4 * dt);
    const ang = w.length();
    if (ang > 1e-7) { q1.setFromAxisAngle(t1.copy(w).divideScalar(ang), ang * dt); quat.multiply(q1).normalize(); }

    // --- Structure and terrain contact
    if (pos.y - env.ground(pos.x, pos.z) < 14) for (const h of a.hull) {
      t1.set(h[0], h[1], h[2]).applyQuaternion(quat).add(pos);
      if (t1.y < env.ground(t1.x, t1.z) - 0.05) { this.crash(this.wow ? 'Ground strike' : this.fuelTotal <= 0 ? 'Out of fuel' : this.damage.controls < 0.4 ? 'Loss of control' : 'Controlled flight into terrain'); break; }
    }

    // --- Pilot: about five seconds of tolerance at high g, slow recovery
    const P = this.pilot, gg = this.gLoad;
    P.reserve = clamp(P.reserve + (gg > 5.8 ? -(gg - 5.8) * 0.045 : 0.14) * dt);
    P.red = clamp(P.red + (gg < -1.6 ? (-gg - 1.6) * 0.35 : -0.5) * dt);
    if (P.reserve <= 0.01 && P.conscious) { P.conscious = false; env.bus?.emit('gloc'); }
    if (!P.conscious && P.reserve > 0.45) P.conscious = true;

    // --- Published air data for avionics
    Object.assign(this, { alpha: alpha / DEG, beta: beta / DEG, tas: V, mach, q, thrust, flow, nzMax: nMax });
    this.cas = cas(V, atm);
    Z.set(0, 0, -1).applyQuaternion(quat); X.set(1, 0, 0).applyQuaternion(quat); Y.set(0, 1, 0).applyQuaternion(quat);
    this.heading = headingOf(Z); this.pitch = Math.asin(clamp(Z.y, -1, 1)) / DEG;
    this.bank = Math.atan2(-X.y, Y.y) / DEG;
    this.agl = pos.y - env.ground(pos.x, pos.z) + a.gear.main[1];
    this.vs = vel.y;
    // aircraft above structural speed shake themselves apart slowly
    if (this.cas / KT > a.neverExceedKt + 40) this.damage.controls = Math.max(0.3, this.damage.controls - 0.03 * dt);
  }
  crash(reason) { if (!this.crashed) { this.crashed = reason; this.vel.multiplyScalar(0); } }
}
