import { Vector3 } from '../core/three.js';
/**
 * Quick-reaction scramble from the ORP (operational readiness platform) at the end of the runway: the alarm, the pilot's run
 * from the readiness hut to the jet, the climb up the ladder, then a short start-up checklist the player works through.
 * Sim-side only: it holds the brakes and drives the engine spool; main.js reads `phase` and `k` for the camera and checklist UI.
 */
export const START_STEPS = [
  { key: 'canopy', label: 'Strap in, helmet on, canopy closed and locked', t: 2.2 },
  { key: 'power', label: 'Battery and generators ON, comms check with Leh Tower', t: 1.6 },
  { key: 'start', label: 'Engine start: starter engaged, light-off, spool to idle', t: 8 },
  { key: 'align', label: 'INS fast align, ejection seat ARMED, master arm ON', t: 3.5 },
  { key: 'checks', label: 'Controls full and free, flaps take-off, chocks away', t: 2 },
  { key: 'go', label: 'Line up, release brakes, full afterburner', t: 0.3 },
];
export const RUN_T = 8, CLIMB_T = 2.4, ALARM_T = 1.6;

export class GroundStart {
  constructor(world) {
    this.w = world; const f = world.fm; this.phase = 'alarm'; this.t = 0; this.i = 0; this.busy = 0; this.t0 = world.time;
    f.engineOn = false; f.rpm = 0; f.startRpm = 0; f.controls.throttle = 0; f.controls.brake = 1;
  }
  get done() { return this.phase === 'done'; }
  get step() { return START_STEPS[this.i]; }
  /** Progress through the current phase, 0..1 (the run and climb drive the camera with it). */
  get k() { return this.phase === 'run' ? Math.min(1, this.t / RUN_T) : this.phase === 'climb' ? Math.min(1, this.t / CLIMB_T) : this.busy && this.step ? 1 - this.busy / this.step.t : 0; }
  /** Called every physics tick before the flight model. */
  tick(dt) {
    const f = this.w.fm, w = this.w; if (this.done) return; this.t += dt; f.controls.brake = 1;
    if (!this.alarmed) { this.alarmed = true; const p = w.hf.runwayPoint(0); w.bus.emit('scramble'); w.bus.emit('siren', { pos: new Vector3(p.x, w.hf.height(p.x, p.z) + 15, p.z) }); }
    if (this.phase === 'alarm' && this.t > ALARM_T) this.go('run');
    else if (this.phase === 'run' && this.t > RUN_T) this.go('climb');
    else if (this.phase === 'climb' && this.t > CLIMB_T) this.go('cockpit');
    if (this.phase !== 'cockpit' || !this.busy) return;
    this.busy = Math.max(0, this.busy - dt); const s = this.step, e = s.t - this.busy;
    if (s.key === 'start') f.startRpm = e < 2.5 ? 0.12 : e < 4 ? 0.2 : 0.3;                   // starter, light-off, accelerate to idle
    if (this.busy === 0) {
      if (s.key === 'start') { f.engineOn = true; f.controls.throttle = 0; }
      this.w.bus.emit('startStep', { key: s.key }); this.i++;
      if (s.key === 'go') { this.phase = 'done'; f.controls.brake = 0; f.controls.throttle = 1; this.w.bus.emit('released', { time: this.w.time - this.t0 }); }
    }
  }
  go(p) { this.phase = p; this.t = 0; this.w.bus.emit('startPhase', { phase: p }); }
  /** The pilot's action: skips the run, or works the next checklist item. */
  next() {
    if (this.done) return;
    if (this.phase !== 'cockpit') return this.go('cockpit');
    if (this.busy) return; this.busy = this.step.t; this.w.bus.emit('startAction', { key: this.step.key });
  }
}
