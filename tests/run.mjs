// Headless checks of the simulation core. `node tests/run.mjs [group]` runs one group, no argument runs all.
import assert from 'node:assert/strict';
import { Vector3 } from '../src/core/three.js';
import { KT, bearing } from '../src/core/math.js';
import { isa, cas } from '../src/core/atmosphere.js';
import { WEAPONS } from '../src/data/weapons.js';
import { AIRFRAMES } from '../src/data/aircraft.js';
import { launchZone } from '../src/avionics/dlz.js';
import { radarSees } from '../src/avionics/sensors.js';
import { Missile } from '../src/weapons/missile.js';
import { World } from '../src/world.js';
import { ScrambleMission } from '../src/mission/scramble.js';
import { OpsMission } from '../src/mission/ops.js';
import { HistoryMission } from '../src/mission/history.js';
import { Autoflight } from '../src/flight/autoflight.js';
import { bra } from '../src/comms/radio.js';
import { BORDERS, beyond } from '../src/data/borders.js';
import { Recorder, Replay } from '../src/replay/recorder.js';
import { loadTerrain, sector } from './helpers.mjs';
import { fly } from './pilot.mjs';

const hf = await loadTerrain(), only = process.argv[2]; let pass = 0, fail = 0;
const test = (group, name, fn) => { if (only && only !== group) return; try { const note = fn(); pass++; console.log('  ok  ', group, name, note ?? ''); } catch (e) { fail++; console.log('  FAIL', group, name, '\n      ', e.message.split('\n').slice(0, 4).join(' ')); } };
const world = (mode, o = {}) => { const w = new World(hf, sector, { seed: 3, ...o }); w.mission = new ScrambleMission(w, mode, o); return w; };
const air = Object.keys(AIRFRAMES);

test('core', 'standard atmosphere', () => { assert.ok(Math.abs(isa(0).rho - 1.225) < 0.002); assert.ok(Math.abs(isa(11000).p - 22632) < 60); assert.ok(Math.abs(cas(100, isa(0)) - 100) < 0.2); });
test('core', 'runway matches the terrain and is graded', () => { for (let s = -1300; s <= 1300; s += 100) { const p = hf.runwayPoint(s); assert.ok(Math.abs(hf.height(p.x, p.z) - hf.runwayElev(s)) < 0.05); } });
test('core', 'approach path clears terrain by 60 m until short final', () => { const w = world('landing'); let min = 1e9; for (let d = 1500; d < 23500; d += 50) { const p = w.ils.point(d); min = Math.min(min, p.y - hf.height(p.x, p.z)); } assert.ok(min > 60, `clearance ${min}`); return `min clearance ${min.toFixed(0)} m`; });
test('core', 'terrain masks a low target behind a ridge', () => { const a = new Vector3(0, 3500, 0); assert.equal(hf.los(a, new Vector3(-3000, 3400, -60000)), false); assert.equal(hf.los(new Vector3(0, 9000, 0), new Vector3(60000, 9000, 0)), true); });
test('core', 'BRA call geometry', () => { const b = bra({ x: 0, y: 0, z: 0 }, { pos: new Vector3(18520, 9144, 0), vel: new Vector3(-250, 0, 0) }); assert.equal(b.text, 'BRA 090/10, 30 thousand, hot'); });

for (const af of air) {
  test('flight', `${af}: alpha limiter and G limit hold in a full-stick pull`, () => { const w = world('air', { airframe: af }), f = w.fm; w.mission = null; let g = 0, a = 0; for (let i = 0; i < 600; i++) { f.controls.pitch = 1; f.controls.throttle = 1; w.step(1 / 60); g = Math.max(g, f.gLoad); a = Math.max(a, f.alpha); } assert.ok(g < f.nLimit + 0.8 && g > 3, `g ${g}`); assert.ok(a < f.a.alphaMax + 3.5, `alpha ${a}`); return `peak ${g.toFixed(1)} G, ${a.toFixed(0)}° alpha`; });
  test('flight', `${af}: idle and full back stick runs out of lift and sinks`, () => { const w = world('air', { airframe: af }), f = w.fm; w.mission = null; let stalled = false; for (let i = 0; i < 60 * 45; i++) { f.controls.pitch = 0.6; f.controls.throttle = 0; f.controls.airbrake = 1; w.step(1 / 60); if (w.warnings.on.STALL) stalled = true; if (f.crashed) break; } assert.ok(stalled); assert.ok(f.vs < -10, `vs ${f.vs}`); });
  test('flight', `${af}: afterburner outruns dry thrust and burns more`, () => { const run = th => { const w = world('air', { airframe: af }), f = w.fm; w.mission = null; const f0 = f.fuelTotal; for (let i = 0; i < 60 * 25; i++) { f.controls.throttle = th; w.step(1 / 60); } return [f.mach, f0 - f.fuelTotal]; }; const d = run(0.8), r = run(1); assert.ok(r[0] > d[0] + 0.08 && r[1] > d[1] * 2); return `M${d[0].toFixed(2)} dry, M${r[0].toFixed(2)} reheat`; });
  test('flight', `${af}: sits still on its gear`, () => { const w = world('scramble', { airframe: af }), f = w.fm; w.mission = null; f.controls.brake = 1; const p = f.pos.clone(); for (let i = 0; i < 600; i++) w.step(1 / 60); assert.ok(!f.crashed && f.pos.distanceTo(p) < 1.5, `${f.crashed} moved ${f.pos.distanceTo(p)}`); });
  test('flight', `${af}: sustained high G costs consciousness, then it returns`, () => { const w = world('air', { airframe: af }), P = w.fm.pilot; w.mission = null; w.fm.jettisonTanks(); w.fm.pos.y = 7000; w.fm.vel.setLength(390); P.reserve = 0.02; w.fm.gLoad = 8; w.fm.controls.pitch = 1; let out = false; for (let i = 0; i < 60 * 12; i++) { w.fm.controls.pitch = out ? 0 : 1; w.fm.controls.throttle = 1; w.fm.step(1 / 60, w.env); if (!P.conscious) out = true; } assert.ok(out && P.conscious); });
}
test('weapons', 'launch zone predicts live missile results', () => {
  // fly real missiles from inside and outside the computed zone at a non-manoeuvring target
  const out = []; for (const key of ['astra', 'meteor', 'asraam', 'mica']) {
    const shot = k => { const w = world('air'); w.mission = null; w.jets = []; w.brains = []; const from = new Vector3(0, 9000, 0), v = new Vector3(280, 0, 0), tv = new Vector3(-260, 0, 0), z = launchZone(key, from, v, new Vector3(30000, 9000, 0), tv); const t = { id: 't', alive: true, side: 'red', pos: new Vector3(z.rMax * k, 9000, 0), vel: tv, hit: () => { t.dead = true; } }, m = new Missile(key, { side: 'blue', id: 'x', alive: true }, t, from, v); for (let i = 0; i < 60 * 130 && m.alive; i++) { t.pos.addScaledVector(tv, 1 / 60); m.step(1 / 60, w, true); } return [!!t.dead, z]; };
    const [hitIn, z] = shot(0.8), [hitOut] = shot(1.25); assert.ok(hitIn, key + ' missed inside zone'); if (WEAPONS[key].kind === 'ir') assert.ok(z.rMax <= WEAPONS[key].seekerRange); else assert.ok(!hitOut, key + ' hit well outside zone'); assert.ok(z.rNe < z.rMax && z.rMin < z.rNe); out.push(`${key} ${(z.rMax / 1000).toFixed(0)}/${(z.rNe / 1000).toFixed(0)} km`); } return out.join(', '); });
test('weapons', 'refuses friendly, unlocked and out-of-gimbal shots', () => { const w = world('air'); assert.equal(w.launchCheck(), 'NO TARGET'); for (let i = 0; i < 300; i++) w.step(1 / 60); w.sensors.sel = 'wing'; assert.equal(w.launchCheck(), 'FRIEND'); w.sensors.sel = 'red1'; w.fm.quat.setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2); assert.equal(w.launchCheck(), 'GIMBAL'); });
test('weapons', 'early shot is scored as a rules-of-engagement breach', () => { const w = world('air'); for (let i = 0; i < 900 && !w.sensors.tracks.has('red1'); i++) w.step(1 / 60); w.sensors.sel = 'red1'; assert.equal(w.roe, 'hold'); w.fire(); assert.equal(w.stats.roe, 1); });
test('weapons', 'chaff can break a radar missile, flares do not', () => { const w = world('air'); let ch = 0, fl = 0; for (let i = 0; i < 400; i++) for (const k of ['chaff', 'flare']) { const t = { alive: true, side: 'blue', pos: new Vector3(4000, 9000, 0), vel: new Vector3(0, 0, 250) }, m = new Missile('r77', { side: 'red' }, t, new Vector3(0, 9000, 0), new Vector3(900, 0, 0)); m.active = true; m.decoy(w, k); if (!m.target) k === 'chaff' ? ch++ : fl++; } assert.ok(ch > 80 && ch < 320 && fl === 0, `${ch} ${fl}`); });
test('sensors', 'radar needs gimbal and line of sight', () => { const w = world('air'), t = { pos: new Vector3(w.fm.pos.x + 40000, 9000, w.fm.pos.z), vel: new Vector3(-250, 0, 0), rcs: 5 }; assert.ok(radarSees(w, w.fm.pos, w.fm.quat, t, { range: 130e3 }) > 0.5); t.pos.x -= 80000; assert.equal(radarSees(w, w.fm.pos, w.fm.quat, t, { range: 130e3 }), 0); t.pos.set(w.fm.pos.x + 60000, 3000, w.fm.pos.z); assert.equal(radarSees(w, w.fm.pos, w.fm.quat, t, { range: 130e3 }), 0); });
for (const af of air) for (const seed of [2, 9]) test('landing', `${af}: autopilot lands from final, seed ${seed}`, () => { const r = fly(world('landing', { airframe: af, seed })); assert.ok(r?.ok, r?.reason); assert.ok(r.score >= 80, `score ${r.score}`); return r.items.at(-1).note; });
for (const af of air) test('sortie', `${af}: full scramble, intercept and landing`, () => { let ok = 0, best; for (const seed of [2, 3, 12]) { const r = fly(world('scramble', { airframe: af, seed })); if (r?.ok) { ok++; best = r; } } assert.ok(ok >= 2, `${ok} of 3 completed`); return `${ok}/3 home, ${Math.round(best.time / 60)} min, ${Math.round(best.fuel)} kg left`; });
test('sortie', 'same seed gives the same sortie', () => { const go = () => { const w = world('air', { seed: 4 }); fly(w, { maxTime: 200 }); return w.fm.pos.toArray(); }; assert.deepEqual(go(), go()); });
test('replay', 'recording round-trips through JSON and interpolates', () => { const w = world('air'), rec = new Recorder(w); for (let i = 0; i < 600; i++) { w.step(1 / 60); rec.update(); } const p = w.fm.pos.clone(), r = new Replay(JSON.parse(JSON.stringify(rec.data({ arms: w.fm.arms })))); r.seek(r.end); const v = r.view(); assert.ok(v.player.pos.distanceTo(p) < 40); assert.equal(v.jets.length, w.jets.length); r.seek(5.05); assert.ok(r.view().player.vel.length() > 200); });
// --- missions added with the LOC alert, VVIP escort, dogfight and free-fire modes
const run = (w, s, until) => { for (let i = 0; i < s * 60 && !(until?.()); i++) w.step(1 / 60); };
const killAll = (w, m) => { for (const b of m.alive) b.hit(9, w, w.playerEnt); };
test('missions', 'LOC alert: sirens, then every wave arrives from the north-west after the last is cleared', () => {
  const w = world('alert', { difficulty: 'line' }), m = w.mission; let sirens = 0; w.bus.on('siren', () => sirens++);
  w.fm.pos.y += 3000; w.fm.vel.set(-200, 0, 0); m.set('climb'); run(w, 12); assert.equal(m.wave, 1); const counts = [m.alive.length];
  for (const b of m.alive) assert.ok(m.along(b.pos) > 100000 && b.pos.x < 0 && b.pos.z < 0, 'wave 1 comes from the north-west');
  for (let k = 1; k < m.waves.length; k++) { killAll(w, m); run(w, 30, () => m.wave > k); assert.equal(m.wave, k + 1, `wave ${k + 1} spawned`); counts.push(m.alive.length); }
  assert.deepEqual(counts, m.waves); assert.ok(sirens >= m.waves.length - 1, `sirens ${sirens}`); killAll(w, m); run(w, 12); assert.equal(m.phase, 'rtb'); return `waves ${counts.join(', ')}, ${sirens} siren calls`;
});
test('missions', 'VVIP escort: losing Air India One fails the sortie', () => {
  const w = world('escort'), m = w.mission; assert.ok(m.vip && m.vip.pos.distanceTo(w.fm.pos) < 2000, 'starts in close escort'); run(w, 40); assert.ok(m.alive.length > 0 && w.roe === 'free');
  m.vip.hit(9, w, m.alive[0]); run(w, 8, () => m.result); assert.equal(m.result?.ok, false); assert.match(m.result.reason, /Air India One/);
});
test('missions', 'VVIP escort: clearing both waves protects Air India One', () => {
  const w = world('escort'), m = w.mission; run(w, 40); killAll(w, m); run(w, 40, () => m.wave > 1); assert.equal(m.wave, 2); killAll(w, m); run(w, 30, () => m.result);
  assert.ok(m.result?.ok, m.result?.reason); assert.equal(m.result.items[0].pts, 40); return `score ${m.result.score}`;
});
test('missions', 'borders: Leh and Siachen on our side; Skardu beyond the LOC; Aksai Chin beyond the LAC', () => {
  assert.ok(beyond(BORDERS.loc, { x: 0, z: 0 }) < 0 && beyond(BORDERS.lac, { x: 0, z: 0 }) < 0); assert.ok(beyond(BORDERS.loc, { x: -30000, z: -121000 }) < 0);
  assert.ok(beyond(BORDERS.loc, { x: -176000, z: -129000 }) > 0); assert.ok(beyond(BORDERS.lac, { x: 150000, z: -30000 }) > 0);
});
test('missions', 'LOC raids are PAF types spawned beyond the LOC; the hostile call comes when they cross it', () => {
  const w = world('alert', { difficulty: 'ace' }), m = w.mission; w.fm.pos.y += 3000; w.fm.vel.set(-200, 0, 0); m.set('climb'); run(w, 12);
  assert.ok(m.alive.every(b => ['jf17', 'f16'].includes(b.type) && beyond(BORDERS.loc, b.pos) > 15000), 'spawned beyond the LOC'); assert.equal(w.roe, 'hold');
  run(w, 240, () => { w.fm.pos.y = Math.max(w.fm.pos.y, 9000); return w.roe === 'free'; }); assert.equal(w.roe, 'free');      // hold the unflown jet clear of the hills assert.ok(m.alive.some(b => beyond(BORDERS.loc, b.pos) < 2000), 'declared at the line');
  return [...new Set(m.bandits.map(b => b.T.short))].join(' + ');
});
test('missions', 'VVIP escort starts off Air India One\'s wing and scores close escort', () => {
  const w = world('escort'), m = w.mission; assert.equal(m.vip.type, 'vip'); const R = m.vip.pos.distanceTo(w.fm.pos); assert.ok(R < 250, `${R} m`);
  run(w, 40); assert.ok(m.alive.every(b => ['jf17', 'f16'].includes(b.type)));
  killAll(w, m); run(w, 40, () => m.wave > 1); killAll(w, m); run(w, 30, () => m.result); const c = m.result.items.find(i => i.label === 'Close escort'); assert.ok(c, 'close escort item'); return `${Math.round(R)} m off the wing, ${c.note}`;
});
test('missions', 'dogfight starts close with weapons free', () => {
  const w = world('dogfight'), m = w.mission; assert.equal(m.phase, 'engage'); assert.equal(w.roe, 'free'); const R = Math.min(...m.alive.map(b => b.pos.distanceTo(w.fm.pos))); assert.ok(R < 25000, `nearest ${R}`);
});
// --- Operation Snow Leopard and endless survival
const ops = (mode, seed = 7) => { const w = new World(hf, sector, { seed }); w.mission = new OpsMission(w, mode, {}); return w; };
const hold = (w, s, until) => run(w, s, () => { w.fm.pos.y = Math.max(w.fm.pos.y, w.hf.height(w.fm.pos.x, w.fm.pos.z) + 1500); return until?.(); });   // keep the unflown jet off the hills
test('ops', 'operation: six missions back to back, each starting in the air within 30 km of the enemy', () => {
  const w = ops('ops'), m = w.mission, near = [];
  for (let k = 0; k < 6; k++) { hold(w, 40, () => m.alive.length > 0); assert.equal(m.stage, k); assert.ok(!w.fm.wow && w.fm.pos.y > 6000, 'airborne'); near.push(Math.min(...m.alive.map(b => b.pos.distanceTo(w.fm.pos))));
    killAll(w, m); hold(w, 20, () => m.phase === 'break' || m.result); assert.equal(m.log.at(-1).pts >= 100, true, `mission ${k + 1} won`); hold(w, 10, () => m.stage > k || m.result); }
  assert.ok(near.every(d => d < 30000), near.map(Math.round).join(', ')); assert.ok(m.result?.ok); assert.equal(m.result.items.length, 7); return `score ${m.result.score}, first contact ${near.map(d => Math.round(d / 1000)).join('/')} km`;
});
test('ops', 'drone swarm: two drones reaching Thoise fail that mission and the operation moves on', () => {
  const w = ops('ops'), m = w.mission; hold(w, 2); killAll(w, m); hold(w, 20, () => m.stage === 1); hold(w, 1);
  const d = m.alive.filter(b => b.type === 'uav'); for (const j of d.slice(0, 2)) j.pos.set(-15000, j.pos.y, -55000); hold(w, 2, () => m.phase === 'break');
  assert.equal(m.phase, 'break'); assert.match(m.log.at(-1).note, /Thoise/); hold(w, 10, () => m.stage === 2); assert.equal(m.stage, 2);
});
test('ops', 'surprises: the patrol mission springs an ambush from behind', () => {
  const w = ops('ops'), m = w.mission; let ambush = 0; w.bus.on('banner', b => { if (b.title === 'Ambush!') ambush++; });
  for (let k = 0; k < 4; k++) { hold(w, 40, () => m.alive.length > 0); killAll(w, m); hold(w, 30, () => m.stage > k); }
  assert.equal(m.stage, 4); assert.equal(m.alive.length, 0); hold(w, 40, () => m.alive.length > 0); assert.equal(ambush, 1);
  const f = w.fm, behind = m.alive.filter(b => { const dx = b.pos.x - f.pos.x, dz = b.pos.z - f.pos.z, h = f.vel; return dx * h.x + dz * h.z < 0; }); assert.ok(behind.length >= 2, 'they come from the six');
});
test('ops', 'survival: waves keep coming, bigger and from any direction, and the result counts waves', () => {
  const w = ops('survival', 8), m = w.mission, sizes = [];
  for (let k = 0; k < 6; k++) { hold(w, 20, () => m.n > k && m.alive.length); sizes.push(m.alive.length); killAll(w, m); hold(w, 20, () => m.n > k + 1); }
  assert.equal(m.cleared, 6); assert.ok(sizes.at(-1) > sizes[0], sizes.join(',')); m.finish(false, 'Shot down'); assert.match(m.result.title, /Survived 6 waves/); return `wave sizes ${sizes.join(', ')}`;
});
// --- missions from history: the ORP scramble, air-to-ground weapons, ground fire and the rules of engagement
const hist = (mission, o = {}) => { const w = new World(hf, sector, { seed: 3, airframe: o.airframe ?? 'mirage', loadout: 'strike', unlimited: false }); w.mission = new HistoryMission(w, 'history', { mission, start: o.start ?? 'base' }); return w; };
test('history', 'ORP scramble: cold jet, run, checklist, engine start, then take-off on the autopilot', () => {
  const w = hist('batalik'), m = w.mission, s = w.start; let rel = null, air = null; w.bus.on('released', () => (rel = w.time)); w.bus.on('airborne', () => (air = w.time));
  run(w, 5); assert.equal(w.fm.engineOn, false); assert.ok(w.fm.vel.length() < 0.5, 'brakes hold the cold jet'); assert.equal(s.phase, 'run');
  run(w, 30); assert.equal(s.phase, 'cockpit'); assert.equal(w.fm.engineOn, false, 'the engine waits for the pilot');
  s.next(); assert.equal(s.phase, 'starting'); run(w, 15, () => s.phase === 'ready'); assert.ok(s.phase === 'ready' && w.fm.engineOn && w.fm.rpm > 0.25, 'engine at idle');
  w.fm.controls.throttle = 0.55; run(w, 4); assert.ok(w.fm.vel.length() < 0.5, 'the parking brake holds until the pilot lets go'); assert.ok(s.release()); assert.ok(rel);
  const w2 = hist('batalik'); run(w2, 2); w2.start.skip(); assert.equal(w2.start.phase, 'ready'); run(w2, 3); assert.ok(w2.fm.vel.length() < 0.5, 'Tab skips to idle, brakes still on');
  const ap = new Autoflight(w); ap.engage(); for (let i = 0; i < 90 * 60 && !air; i++) { ap.update(1 / 60); w.step(1 / 60); } assert.ok(air, 'airborne'); return `brakes off ${Math.round(rel)} s, airborne ${Math.round(air)} s`;
});
test('history', 'LGB released in range destroys the target; MANPADS and AAA shoot at a low jet', () => {
  const w = hist('batalik', { start: 'air' }), m = w.mission, t = w.ground.find(g => g.kind === 'camp'); w.gsel = t.id; w.weapon = 'lgb';
  let sam = 0, aaa = 0; w.bus.on('launch', ({ missile: x }) => { if (x.key === 'manpad') sam++; }); w.bus.on('aaa', () => aaa++);
  w.placeAir(new Vector3(t.pos.x + 5000, t.pos.y + 4500, t.pos.z), 270, 250); const r = w.agRange(); assert.ok(r.inRange, `range ${Math.round(r.R)} max ${Math.round(r.max)}`); w.fire(); assert.equal(w.fm.stores.lgb, 1);
  run(w, 40, () => !t.alive); assert.equal(t.alive, false, 'camp destroyed');
  const s = w.ground.find(g => g.kind === 'sam'), a = w.ground.find(g => g.kind === 'aaa');
  w.placeAir(new Vector3(s.pos.x + 3500, s.pos.y + 1500, s.pos.z), 270, 200); run(w, 8); w.placeAir(new Vector3(a.pos.x + 2500, a.pos.y + 1200, a.pos.z), 270, 200); run(w, 8); assert.ok(sam >= 1, 'MANPADS launched'); assert.ok(aaa >= 1, 'AAA opened fire'); return `${sam} SAM launch, AAA firing`;
});
test('history', 'skip transit: from the climb straight to the edge of the target area', () => {
  const w = hist('batalik'), m = w.mission, ap = new Autoflight(w); w.start.skip(); w.start.release(); ap.engage(); for (let i = 0; i < 90 * 60 && m.phase !== 'climb'; i++) { ap.update(1 / 60); w.step(1 / 60); }
  assert.ok(m.canSkip); assert.ok(m.skipTransit()); const R = Math.hypot(w.fm.pos.x - m.centre.x, w.fm.pos.z - m.centre.z); assert.ok(R < 40000, `${R}`); hold(w, 2); assert.equal(m.phase, 'attack'); assert.equal(w.fm.gearDown, false);
  const o = ops('ops'); hold(o, 1); assert.ok(o.mission.stage === 0); return `${Math.round(R / 1000)} km from Batalik`;
});
test('history', 'forward airfields: scramble from Thoise and Nyoma, runways graded into the valley floor', () => {
  const out = [];
  for (const key of ['thoise', 'nyoma']) {
    const b = hf.bases.find(x => x.key === key); hf.setBase(b); const w = new World(hf, sector, { seed: 3, airframe: 'tejas', loadout: 'strike' }); w.mission = new HistoryMission(w, 'history', { mission: 'galwan', start: 'base' });
    const s = w.start, ap = new Autoflight(w); let air = false; w.bus.on('airborne', () => (air = true)); s.skip(); s.release(); ap.engage();
    assert.ok(w.fm.pos.distanceTo(new Vector3(b.x, w.fm.pos.y, b.z)) < b.length, 'on its own runway'); for (let i = 0; i < 80 * 60 && !air && !w.fm.crashed; i++) { ap.update(1 / 60); w.step(1 / 60); }
    assert.ok(air && !w.fm.crashed, `${key} take-off`); out.push(`${b.name} ${b.landing}/${b.takeoff} at ${Math.round(b.elevLow)} m`);
  }
  hf.setBase(hf.bases[0]); return out.join(', ');
});
test('history', 'crossing the LOC fails the mission; destroying every target succeeds', () => {
  const w = hist('batalik', { start: 'air' }), m = w.mission; w.placeAir(new Vector3(-100000, 9500, -80000), 320, 250); hold(w, 30, () => m.result); assert.equal(m.result?.ok, false); assert.match(m.result.reason, /LOC/);
  const v = hist('batalik', { start: 'air' }), n = v.mission; hold(v, 1); n.set('attack'); for (const g of n.objectives) g.hit(9, v, v.playerEnt); hold(v, 40, () => n.result); assert.equal(n.result?.ok, true); assert.ok(n.result.score >= 90, `score ${n.result.score}`);
});
test('history', '2020 LAC patrol: intercepting the J-11s turns them back without a shot', () => {
  const w = hist('galwan', { start: 'air', airframe: 'su30' }), m = w.mission, ap = new Autoflight(w); ap.engage(); for (let i = 0; i < 400 * 60 && !m.result; i++) { ap.update(1 / 60); w.step(1 / 60); }
  assert.equal(m.result?.ok, true, m.result?.reason); assert.ok(m.shadow.every(j => j.turned)); return m.result.reason;
});
test('weapons', 'unlimited: fires without a lock, keeps its stores, and the seeker finds an enemy ahead', () => {
  const w = new World(hf, sector, { seed: 3, unlimited: true }); w.mission = new ScrambleMission(w, 'dogfight', {}); const k = w.weapon, n0 = w.fm.stores[k]; w.sensors.sel = null;
  for (let i = 0; i < 4; i++) { w.fire(); run(w, 0.3); } assert.equal(w.missiles.filter(x => x.shooter === w.playerEnt).length, 4); assert.equal(w.fm.stores[k], n0); assert.equal(w.stats.roe, 0);
  const tgt = w.mission.alive[0]; tgt.pos.copy(w.fm.pos).addScaledVector(new Vector3(0, 0, -1).applyQuaternion(w.fm.quat), 7000); w.fire(); const m = w.missiles.at(-1); run(w, 1.5); assert.equal(m.target, tgt);
  w.trigger = true; w.weapon = 'gun'; const r0 = w.gunRounds; run(w, 1); assert.equal(w.gunRounds, r0); return 'rails cycle every 0.25 s';
});
console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
