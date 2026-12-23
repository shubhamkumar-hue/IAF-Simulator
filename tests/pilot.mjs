import { Vector3 } from '../src/core/three.js';
import { KT } from '../src/core/math.js';
import { Autoflight } from '../src/flight/autoflight.js';
/** Flies a mission hands-off with the in-game autopilot plus simple weapon employment. */
export function fly(world, { maxTime = 1500, trace = null, fight = true } = {}) {
  const ap = new Autoflight(world); ap.engage(); const dt = 1 / 60, m = world.mission; let next = 0, last = -99;
  while (!m.result && world.time < maxTime) {
    ap.update(dt); if (fight) ap.fight(dt); world.step(dt);
    if (trace && world.time >= next) { next += trace; const f = world.fm, i = world.ilsRead; console.log(world.time.toFixed(0).padStart(5), m.phase.padEnd(8), m.steer.label.padEnd(5), `x${(f.pos.x / 1000).toFixed(1)} z${(f.pos.z / 1000).toFixed(1)} alt${f.pos.y.toFixed(0)} agl${f.agl.toFixed(0)} kt${(f.cas / KT).toFixed(0)} M${f.mach.toFixed(2)} hdg${f.heading.toFixed(0)} g${f.gLoad.toFixed(1)} a${f.alpha.toFixed(1)} thr${f.controls.throttle.toFixed(2)} fuel${f.fuelTotal.toFixed(0)}`, m.phase === 'rtb' ? `d${i.d.toFixed(0)} lat${i.lat.toFixed(0)} gs${i.gs.toFixed(0)}` : `red:${m.bandits.map(b => (b.pos.distanceTo(f.pos) / 1000).toFixed(0) + b.brain.mode[0]).join()}`); }
  }
  return m.result;
}
