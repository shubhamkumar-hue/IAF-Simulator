import { Vector3 } from '../core/three.js';
/**
 * Quick-reaction scramble from the ORP (operational readiness platform) at the end of the runway. The alarm, the pilot's
 * run from the readiness hut and the climb up the ladder play out (Enter skips them). Then the pilot does the flying:
 *   Enter starts the engine (canopy, power, light-off, spool to idle, align: about eight seconds),
 *   W brings the throttle up, B releases the parking brake. Nothing moves until then.
 * Tab skips the run and the start, leaving the engine at idle with the brakes on.
 * Sim-side only: it holds the brakes and drives the engine spool; main.js reads `phase` and `k` for the cutscene and the status strip.
 * Phases: alarm, run, climb, cockpit (waiting for engine start), starting, ready (engine at idle, brakes on), done.
 */
export const START_STEPS = [
  { key: 'canopy', label: 'Canopy closed and locked', t: 1.0 },
  { key: 'power', label: 'Battery and generators on', t: 0.8 },
  { key: 'start', label: 'Engine start: light-off, spool to idle', t: 4.5 },
  { key: 'align', label: 'INS fast align, seat armed', t: 1.5 },
];
export const RUN_T = 8, CLIMB_T = 3, ALARM_T = 1.4;

export class GroundStart {
  constructor(world) {
    this.w = world; const f = world.fm; this.phase = 'alarm'; this.t = 0; this.i = 0; this.busy = 0; this.t0 = world.time;
    f.engineOn = false; f.rpm = 0; f.startRpm = 0; f.controls.throttle = 0; f.controls.brake = 1;
  }
  get done() { return this.phase === 'done'; }
  get step() { return START_STEPS[this.i]; }
  get cold() { return this.phase === 'alarm' || this.phase === 'run' || this.phase === 'climb'; }
  /** Progress through the current phase, 0..1. */
  get k() {
    if (this.phase === 'run') return Math.min(1, this.t / RUN_T); if (this.phase === 'climb') return Math.min(1, this.t / CLIMB_T);
    if (this.phase !== 'starting') return this.phase === 'ready' || this.done ? 1 : 0;
    const all = START_STEPS.reduce((s, x) => s + x.t, 0), done = START_STEPS.slice(0, this.i).reduce((s, x) => s + x.t, 0) + (this.step && this.busy ? this.step.t - this.busy : 0); return Math.min(1, done / all);
  }
  /** Called every physics tick before the flight model. */
  tick(dt) {
    const f = this.w.fm, w = this.w; if (this.done) return; this.t += dt; f.controls.brake = 1;                 // parking brake
    if (!this.alarmed) { this.alarmed = true; const p = w.hf.runwayPoint(0); w.bus.emit('scramble'); w.bus.emit('siren', { pos: new Vector3(p.x, w.hf.height(p.x, p.z) + 15, p.z) }); }
    if (this.phase === 'alarm' && this.t > ALARM_T) this.go('run');
    else if (this.phase === 'run' && this.t > RUN_T) this.go('climb');
    else if (this.phase === 'climb' && this.t > CLIMB_T) this.go('cockpit');
    if (this.phase !== 'starting') return;
    if (!this.busy) { this.busy = this.step.t; w.bus.emit('startAction', { key: this.step.key }); }
    this.busy = Math.max(0, this.busy - dt); const s = this.step, e = s.t - this.busy;
    if (s.key === 'start') f.startRpm = e < 1.5 ? 0.12 : e < 2.5 ? 0.2 : 0.3;                                   // starter, light-off, accelerate to idle
    if (this.busy === 0) { if (s.key === 'start') f.engineOn = true; w.bus.emit('startStep', { key: s.key }); this.i++; if (this.i >= START_STEPS.length) this.ready(); }
  }
  go(p) { this.phase = p; this.t = 0; this.w.bus.emit('startPhase', { phase: p }); }
  ready() { const f = this.w.fm; this.i = START_STEPS.length; this.busy = 0; f.engineOn = true; f.rpm = Math.max(f.rpm, 0.3); this.go('ready'); }
  /** Enter: skip the cutscene, or start the engine, or finish the start at once. */
  next() {
    if (this.cold) return this.go('cockpit');
    if (this.phase === 'cockpit') { this.i = 0; this.busy = 0; return this.go('starting'); }
    if (this.phase === 'starting') this.ready();
  }
  /** Tab: straight to engine at idle, brakes on. */
  skip() { if (this.phase !== 'ready' && !this.done) this.ready(); }
  /** B with the engine running: the pilot lets the brakes go. */
  release() {
    if (this.phase !== 'ready') return false; this.phase = 'done'; this.w.fm.controls.brake = 0;
    this.w.bus.emit('startPhase', { phase: 'done' }); this.w.bus.emit('released', { time: this.w.time - this.t0 }); return true;
  }
}
