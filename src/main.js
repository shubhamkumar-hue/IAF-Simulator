import * as THREE from './core/three.js';
import { DEG, KT, clamp, dirFrom, rng, lag } from './core/math.js';
import { SECTORS } from './data/sectors.js';
import { AIRFRAMES } from './data/aircraft.js';
import { LOADOUTS, ARMAMENT, WEAPONS } from './data/weapons.js';
import { Heightfield } from './terrain/heightfield.js';
import { TerrainView } from './terrain/terrainView.js';
import { buildAirbase } from './terrain/airbase.js';
import { World } from './world.js';
import { OpsMission } from './mission/ops.js';
import { HistoryMission, HISTORY } from './mission/history.js';
import { START_STEPS, RUN_T, CLIMB_T } from './mission/groundstart.js';
import { PLACES, regionAt, xz } from './data/places.js';
import { ScrambleMission, DIFFICULTY } from './mission/scramble.js';
import { Autoflight } from './flight/autoflight.js';
import { atmo, setTime, setFlir, makeSky, makeNoise, makeClouds, cloudDensity, TIMES } from './render/atmosphere.js';
import { buildModel, missileMesh, animate, HOT, groundModel, wreck, orpProps, pilotFigure, animatePilot } from './render/models.js';
import { Effects } from './render/effects.js';
import { CameraRig, VIEWS } from './render/cameras.js';
import { Cockpit } from './render/cockpit.js';
import { Post, sunOnScreen, exhaust } from './render/post.js';
import { MfdPages } from './ui/mfd.js';
import { Hud } from './ui/hud.js';
import { TacMap } from './ui/map.js';
import { Input, BINDINGS } from './ui/input.js';
import { Audio } from './audio/audio.js';
import { VoiceCommands } from './ui/voice.js';
import { Recorder, Replay, saveReplay, loadReplay, telemetryCsv } from './replay/recorder.js';

const $ = id => document.getElementById(id), sector = SECTORS.ladakh, esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const store = { get: (k, d) => { try { return JSON.parse(localStorage.getItem('hs.' + k)) ?? d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem('hs.' + k, JSON.stringify(v)); } catch {} } };
const MODES = { history: ['Missions from history', 'Real IAF operations over Ladakh: Kargil 1999 (Operation Safed Sagar) strikes in the Batalik sector, and the 2020 LAC patrols. Scramble from Leh, fly to the target, bomb it, mind the MANPADS and never cross the line.'], ops: ['Operation Snow Leopard', 'Six fast missions back to back, starting in the air near the fight: intercept, drone swarm, kill their AWACS, save Netra, an ambush, then the PLAAF aces. Random surprises.'], survival: ['Endless air defence', 'Non-stop waves from any direction, bigger and sharper each time, with drones, ambushes and ace squadrons. How long can you last?'], scramble: ['Scramble', 'Take off, intercept, land. 15 to 20 minutes.'], air: ['On patrol', 'Start on station with two bogeys inbound.'], landing: ['Landing practice', 'Start on the offset final for runway 07.'], free: ['Free flight', 'No opposition. Explore the valleys.'], alert: ['LOC alert', 'Sirens at Leh. Scramble against waves of PAF JF-17s and F-16s crossing the LOC, then land.'], escort: ['VVIP escort', 'Fly beside Air India One, the VVIP Boeing 777, westbound along the LOC. PAF fighters will try to ambush it.'], dogfight: ['Dogfight', 'Start close to the bandits with weapons free.'] };
const STARTS = { base: { name: 'Scramble from Leh', note: 'Siren, run to the jet, start-up checklist, take-off' }, air: { name: 'Start in the air', note: 'Skip the take-off and start near the action' } };
const BASES = { leh: { name: 'Leh', note: 'Main base, Indus valley' }, ...Object.fromEntries((sector.forward ?? []).map(b => [b.key, { name: b.name, note: b.note }])) };
const cfg = { mode: 'history', mission: 'batalik', start: 'base', base: 'leh', airframe: 'tejas', loadout: 'intercept', difficulty: 'trainee', time: 'morning', vol: 0.7, voice: true, quality: matchMedia('(pointer:coarse)').matches ? 'low' : 'high', invert: false, weapons: 'unlimited', ...store.get('cfg', {}) };

// --- Asset loading: the heightmaps are PNGs whose pixels are elevation, so colour management must stay off
const prog = {};
const io = {
  json: async u => { const r = await fetch(u); if (!r.ok) throw new Error(`${u}: ${r.status}`); return r.json(); },
  png: async (u, size, on) => {
    const r = await fetch(u); if (!r.ok) throw new Error(`${u}: ${r.status}`); const rd = r.body.getReader(), parts = []; let n = 0;
    for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); n += value.length; prog[u] = n; on(Object.values(prog).reduce((a, b) => a + b, 0)); }
    const bmp = await createImageBitmap(new Blob(parts, { type: 'image/png' }), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }), c = document.createElement('canvas'); c.width = c.height = size;
    const g = c.getContext('2d', { willReadFrequently: true, colorSpace: 'srgb' }); g.drawImage(bmp, 0, 0); return { data: g.getImageData(0, 0, size, size).data, stride: 4 };
  },
};

class App {
  constructor(hf) {
    this.hf = hf; const R = (this.r = new THREE.WebGLRenderer({ canvas: $('gl'), antialias: true, powerPreference: 'high-performance' })); R.toneMapping = THREE.ACESFilmicToneMapping; R.toneMappingExposure = 1.0; R.autoClear = false; R.shadowMap.enabled = true; R.shadowMap.type = THREE.PCFSoftShadowMap;
    this.post = new Post(R); this.scene = new THREE.Scene(); this.noise = makeNoise(); this.sky = makeSky(); this.scene.add(this.sky); this.tv = new TerrainView(hf, this.noise); this.scene.add(this.tv.group);
    this.sun = new THREE.DirectionalLight(0xffffff, 3); this.sun.castShadow = true; this.sun.shadow.mapSize.set(2048, 2048); const sc = this.sun.shadow.camera; sc.left = sc.bottom = -26; sc.right = sc.top = 26; sc.near = 1; sc.far = 260; this.sun.shadow.bias = -0.0006; this.sun.shadow.normalBias = 0.03; this.scene.add(this.sun, this.sun.target); this.hemi = new THREE.HemisphereLight(0x9ec4e0, 0x8a6a48, 1.2); this.scene.add(this.hemi);
    const rand = rng(11), parked = () => { const m = buildModel('tejas', LOADOUTS.light); animate(m, { ab: 0, gear: 1, stores: { astra: 0, asraam: 2 }, tanks: 0 }, 0); return m; };
    this.airfields = hf.bases.map((b, i) => { hf.setBase(b); const a = buildAirbase(hf, rand, parked, { town: i === 0 }); this.scene.add(a.group); return a; }); hf.setBase(hf.bases[0]); this.base = { update: p => this.airfields.forEach(a => a.update(p)) };
    this.clouds = makeClouds(rand, hf); this.clouds.material.uniforms.tN.value = this.noise; this.scene.add(this.clouds); this.fx = new Effects(this.scene, this.noise); this._mz = new THREE.Vector3();
    this.rig = new CameraRig(hf); this.mfd = new MfdPages(); this.cockpit = new Cockpit(this.mfd); this.hud = new Hud($('hud')); this.map = new TacMap($('map'), hf); this.audio = new Audio(); this.input = new Input($('look'), (a, v) => this.action(a, v)); this.models = new Map(); this.state = 'menu'; this.speed = 1; this.paused = false;
    this.labels = this.makeLabels(); this.scene.add(this.labels);
    $('skip').onclick = e => { this.action('skip'); e.target.blur(); };
    this.pip = false; this.pipCam = new THREE.PerspectiveCamera(55, 1.6, 1, 230000); this.mistV = 0; this.voice = new VoiceCommands((a, said) => this.heard(a, said), (st, e) => this.talkState(st, e));
    for (const k of ['radar', 'defence']) $('mfds').append(this.mfd.canvas[k]); this.applySettings(); this.setLight(cfg.time); this.buildViews(); this.attract(); addEventListener('resize', () => this.resize()); this.resize(); this.last = performance.now(); this.r.setAnimationLoop(t => this.frame(t));
  }
  applySettings() { this.audio.setVol(cfg.vol); this.audio.voice = cfg.voice; if (!cfg.voice) this.audio.silence(); const lo = cfg.quality === 'low'; this.r.setPixelRatio(lo ? Math.min(devicePixelRatio, 1) : Math.min(devicePixelRatio, 1.75)); this.tv.detail = lo ? 1.6 : 2.4; this.clouds.visible = true; this.r.shadowMap.enabled = !lo; store.set('cfg', cfg); this.resize?.(); }
  setLight(k) {
    const t = setTime(k); this.sun.color.setRGB(...t.sun); this.sun.intensity = t.power * 1.05; this.hemi.color.setRGB(...t.amb); this.hemi.intensity = 2.1; this.tv.light(); this.sunCol = t.sun;
    const p = new THREE.PMREMGenerator(this.r), s = new THREE.Scene(), m = makeSky(), ground = new THREE.Mesh(new THREE.CircleGeometry(9, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.2, 0.145, 0.095) })); m.scale.setScalar(20); m.material.depthTest = false; ground.position.y = -1.2; s.add(m, ground); this.scene.environment?.dispose(); this.scene.environment = p.fromScene(s, 0.02).texture; this.scene.environmentIntensity = 0.75; this.cockpit.scene.environment = this.scene.environment; this.cockpit.scene.environmentIntensity = 0.3; p.dispose();
  }
  resize() { const w = innerWidth, h = innerHeight; this.w = w; this.h = h; this.r.setSize(w, h, false); { const k = this.r.getPixelRatio(); this.post.size(Math.floor(w * k), Math.floor(h * k)); } const d = Math.min(devicePixelRatio, 2); this.hud?.size(w, h, d); this.map?.size(w, h, d); }

  // --- Sessions
  newWorld(o) { this.clearModels(); this.fx.reset(); this.hf.setBase(this.hf.bases.find(b => b.key === o.base) ?? this.hf.bases[0]); const H = o.mode === 'history' ? HISTORY[o.mission] ?? HISTORY.batalik : null; const w = new World(this.hf, sector, { airframe: o.airframe, loadout: H ? H.loadout : o.loadout, seed: o.seed ?? (Math.random() * 1e9) | 0, unlimited: o.weapons !== 'real' }); w.mission = new (o.mode === 'history' ? HistoryMission : o.mode === 'ops' || o.mode === 'survival' ? OpsMission : ScrambleMission)(w, o.mode, { difficulty: o.difficulty, start: o.start ?? 'air', mission: o.mission }); if (w.mission.axis.border) Object.assign(this.map, { x: -45000, z: -45000, k: 1 / 230 }); else Object.assign(this.map, { x: 30000, z: 0, k: 1 / 130 }); this.world = w; this.ap = new Autoflight(w); return w; }
  /** Menu backdrop: the selected jet cruising over the range on autopilot. */
  attract() { this.state = 'menu'; const w = this.newWorld({ airframe: cfg.airframe, loadout: cfg.loadout, mode: 'free', difficulty: 'trainee', seed: 5 }); const f = w.fm; f.pos.set(-9000, 6900, 9000); const h = dirFrom(62); f.vel.set(h.x * 230, 0, h.z * 230); f.quat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -62 * DEG); f.gearDown = false; f.gear = f.flap = 0; f.flapsDown = false; f.controls.throttle = 0.6; f.rpm = 0.85; w.airborneAt = 0; w.mission.phase = 'demo'; w.mission.update = () => { const p = f.pos; w.mission.steer.pos.set(p.x + h.x * 9000, 7000, p.z + h.z * 9000); w.mission.steer.dist = 9000; if (Math.hypot(p.x, p.z) > 80000) { p.x = -9000; p.z = 9000; } }; w.mission.update(); this.ap.engage(); this.hero = true; this.input.enabled = false; this.tv.budget = 60; }
  start(o = cfg) {
    this.audio.start(); this.hero = false; this.opts = { ...o }; const w = this.newWorld(o); this.state = 'fly'; this.paused = false; this.speed = 1; this.rec = new Recorder(w); this.input.enabled = true; this.tv.budget = 60; setTimeout(() => (this.tv.budget = 8), 1500); this.audio.bind(w.bus, e => e === w.playerEnt); w.radio.hold = () => this.audio.speaking && this.speed === 1; if (o.time) this.setLightIf(o.time);
    w.bus.on('groundBlast', d => { this.fx.explosion(w.time, d.pos, d.big, 'ground'); const r = d.pos.distanceTo(w.fm.pos); if (r < 2500) this.rig.shake = Math.max(this.rig.shake, 3 * (1 - r / 2500)); }).on('groundKill', d => { this.fx.burn(d.target.pos, d.target.K.secondary ? 2 : 1); if (d.target.K.secondary) this.fx.explosion(w.time, d.target.pos.clone().setY(d.target.pos.y + 6), true, 'ground'); }).on('gtarget', d => { if (d.target) this.toast(`Target: ${d.target.name}, ${(d.target.pos.distanceTo(w.fm.pos) / 1000).toFixed(1)} km`); }).on('startPhase', d => { if (d.phase === 'cockpit') this.setView('cockpit'); }).on('banner', b => this.banner(b)).on('radio', m => this.caption(m)).on('result', r => this.finish(r)).on('detonate', d => { this.fx.explosion(w.time, d.pos, false); if (d.pos.distanceTo(w.fm.pos) < 200) this.rig.shake = 5; }).on('kill', d => { this.fx.explosion(w.time, d.victim.pos, true); const r = d.victim.pos.distanceTo(w.fm.pos); if (r < 1500) this.rig.shake = Math.max(this.rig.shake, 6 * (1 - r / 1500)); }).on('impact', d => this.fx.explosion(w.time, d.pos, d.big, 'ground')).on('playerDown', d => { this.fx.explosion(w.time, d.pos, true); this.rig.set('chase'); }).on('playerHit', () => (this.rig.shake = 7)).on('gunHit', d => this.fx.hit(w.time, d.pos)).on('gun', d => { const sh = d.shooter, v = sh.vel, L = v.length() || 1; this.fx.muzzle(w.time, this._mz.copy(sh.pos).addScaledVector(v, 9 / L), v); if (sh === w.playerEnt) this.rig.shake = Math.max(this.rig.shake, 1.6); }).on('touchdown', t => (this.rig.shake = clamp(t.sink * 1.2, 1, 6)));
    $('menu').classList.add('hide'); $('flight').hidden = false; $('radio').innerHTML = ''; $('replaybar').hidden = true; const tch = matchMedia('(pointer:coarse)').matches; $('touch').hidden = !tch; $('flight').classList.toggle('tch', tch); this.setView('cockpit'); $('look').focus?.();
  }
  setLightIf(k) { if (this.lit !== k) { this.lit = k; this.setLight(k); } }
  menu() { this.audio.silence(); $('dlg').close(); $('menu').classList.remove('hide'); $('flight').hidden = true; $('replaybar').hidden = true; $('mfds').hidden = true; $('map').hidden = true; this.rig.set('chase'); this.attract(); showLog(); }
  finish(res) {
    const o = this.opts, rec = this.rec.data({ mode: o.mode, airframe: o.airframe, loadout: o.loadout, time: o.time, arms: this.world.fm.arms, lost: !res.ok, score: res.score }); saveReplay(rec); this.lastRec = rec; const lb = store.get('log', []); lb.unshift({ m: o.mode, a: o.airframe, s: res.score, ok: res.ok }); store.set('log', lb.slice(0, 30));
    setTimeout(() => { if (this.state !== 'fly' || this.world.mission.result !== res) return; this.input.enabled = false; dialog(`<header><h2>${esc(res.title ?? (res.ok ? 'Sortie complete' : 'Aircraft lost'))}</h2><p>${esc(res.ok ? MODES[o.mode][0] + ', ' + AIRFRAMES[o.airframe].name : res.reason)}</p></header><div><div class="score"><b>${res.score}</b><span>out of 100, in ${Math.floor(res.time / 60)} min ${Math.round(res.time % 60)} s with ${Math.round(res.fuel)} kg of fuel left</span></div>${res.items.map(i => `<div class="item"><div><span>${esc(i.label)}</span><span>${i.pts} / ${i.max}</span></div><i style="--v:${clamp(i.pts / i.max) * 100}%"></i><small>${esc(i.note)}</small></div>`).join('')}<div class="btns"><button class="main" data-a="again">Fly again</button><button data-a="replay">Watch replay</button><button data-a="menu">Menu</button></div></div>`, a => a === 'again' ? this.start(o) : a === 'replay' ? this.replay(rec) : this.menu()); }, res.ok ? 1200 : 3200);
  }
  replay(rec) { this.audio.silence(); this.audio.start(); this.clearModels(); this.fx.reset(); this.state = 'replay'; this.hero = false; this.rep = new Replay(rec); this.input.enabled = true; this.speed = 1; this.paused = false; this.setLightIf(rec.meta.time ?? 'morning'); $('menu').classList.add('hide'); $('flight').hidden = false; $('obj').hidden = true; $('radio').innerHTML = ''; $('replaybar').hidden = false; $('touch').hidden = true; $('rplay').textContent = 'Pause'; $('rspeed').textContent = '×1'; this.setView('flyby'); }

  // --- Commands
  action(a, v) {
    const w = this.world, s = w?.sensors, m = w?.mission, fly = this.state === 'fly' && !w.fm.crashed;
    if (a === 'look') { this.rig.lookHeld = v; return; } if (a === 'drag') { if (this.input.mouse && this.state === 'fly' && this.rig.mode !== 'map') return; this.rig.mode === 'map' ? this.map.pan(...v) : this.rig.drag(...v); return; } if (a === 'zoom') { this.rig.mode === 'map' ? this.map.zoom(v) : this.rig.zoom(v); return; }
    if (this.state === 'menu') return; if (a === 'click') { if (this.rig.mode === 'map' && fly) { const id = this.map.pick(...v); if (id) { s.sel = id; s.stt = false; } } return; }
    if (a === 'view') { const i = VIEWS.findIndex(x => x.key === this.rig.mode); let n = VIEWS[(i + 1) % 8].key; if (this.state === 'replay') while (!REPLAY_VIEWS.includes(n)) n = VIEWS[(VIEWS.findIndex(x => x.key === n) + 1) % 8].key; return this.setView(n); } if (/^view\d/.test(a)) return this.setView(VIEWS[+a[4] - 1].key);
    if (a === 'pause') return this.state === 'fly' ? this.pause() : $('rplay').click(); if (a === 'faster' || a === 'slower') { this.speed = clamp(a === 'faster' ? this.speed * 2 : this.speed / 2, this.state === 'replay' ? 0.25 : 1, 8); $('rspeed').textContent = '×' + this.speed; if (this.speed > 1) this.audio.silence(); this.toast('Time ×' + this.speed); return; }
    if (!fly) return; const f = w.fm;
    if (w.start && !w.start.done && a === 'ack') { w.start.next(); return; }
    if (w.start && !w.start.done && a === 'skip') { w.start.skip(); return; }
    if (a === 'skip') { if (!m.skipTransit?.()) this.toast('Nothing to skip right now: take off first, or you are already near the target'); return; }
    if (a === 'target' && WEAPONS[w.weapon]?.ground) { if (!w.cycleGround()) this.toast('No ground targets in range'); this.rig.pod.manual = false; return; }
    if (a === 'pip') { this.pip = !this.pip; this.toast(this.pip ? 'Outside view window on (O)' : 'Outside view window off'); return; }
    if (a === 'talk') { this.voice.listen(); return; }
    if (a === 'cover' || a === 'status') { m.wingOrder(a); return; }
    ({ gear: () => { if (!f.wow) { f.gearDown = !f.gearDown; this.toast(f.gearDown ? 'Gear down' : 'Gear up'); } }, flap: () => { f.flapsAuto = false; f.flapsDown = !f.flapsDown; this.toast('Flaps ' + (f.flapsDown ? 'down' : 'up')); }, target: () => { if (!s.cycle()) this.toast('No tracks. Turn towards the threat or ask for bogey dope (H).'); this.rig.pod.manual = false; }, lock: () => { if (!s.toggleSTT()) this.toast('Lock needs a target on your own radar'); }, weapon: () => w.cycleWeapon(), fire: () => { if (w.weapon !== 'gun') w.fire(); }, cm: () => w.playerCM(), range: () => (s.rangeNm = { 10: 20, 20: 40, 40: 80, 80: 10 }[s.rangeNm]), padlock: () => { this.rig.padlock = !this.rig.padlock; this.toast('Padlock ' + (this.rig.padlock ? 'on' : 'off')); }, jettison: () => this.toast(f.jettisonTanks() ? 'Tanks away: full G available' : 'No tanks fitted'), dope: () => m.bogeyDope(), engage: () => m.wingOrder('engage'), rejoin: () => m.wingOrder('rejoin'), landing: () => m.requestLanding(), ack: () => w.warnings.ack(), ap: () => { this.ap.toggle(); this.toast(this.ap.on ? 'Autopilot on: following the cue' : 'Autopilot off'); }, mouse: () => { this.input.mouse = !this.input.mouse; this.toast(this.input.mouse ? 'Mouse stick on: screen centre is neutral' : 'Mouse stick off'); } })[a]?.();
  }
  setView(k) { if (this.state === 'replay' && !REPLAY_VIEWS.includes(k)) return; this.rig.set(k); this.rig.pod.manual = false; $('map').hidden = k !== 'map'; $('orders').hidden = k !== 'map' || this.state !== 'fly'; for (const b of $('views').children) { b.setAttribute('aria-pressed', b.dataset.v === k); b.hidden = this.state === 'replay' && !REPLAY_VIEWS.includes(b.dataset.v); } if (k === 'map' && this.world) { this.map.x = clamp(this.world.fm.pos.x + 12000, -60000, 45000); this.map.z = this.world.fm.pos.z; this.map.k = Math.min(innerWidth, innerHeight * 1.5) / 175000; } }
  buildViews() { $('views').innerHTML = VIEWS.map((v, i) => `<button data-v="${v.key}" title="Key ${i + 1}">${v.name}</button>`).join(''); $('views').onclick = e => { const v = e.target.dataset.v; if (v) this.setView(v); e.target.blur?.(); }; $('ordbtns').innerHTML = [['dope', 'Bogey dope'], ['landing', 'Request landing'], ['engage', 'Two, engage'], ['cover', 'Two, cover me'], ['rejoin', 'Two, rejoin'], ['status', 'Two, status'], ['talk', 'Talk (voice)'], ['ap', 'Autopilot'], ['view1', 'Back to cockpit']].map(([a, t]) => `<button data-a="${a}">${t}</button>`).join(''); $('ordbtns').onclick = e => { const a = e.target.dataset.a; if (a) this.action(a); e.target.blur?.(); }; }
  pause() { if (this.paused || this.world.mission.result) return; this.paused = true; this.audio.silence(); this.input.enabled = false; dialog(`<header><h2>Paused</h2></header><div>${keysHtml()}<div class="btns"><button class="main" data-a="go">Resume</button><button data-a="set">Settings</button><button data-a="again">Restart</button><button data-a="menu">Menu</button></div></div>`, a => { this.paused = false; this.input.enabled = true; if (a === 'menu') this.menu(); else if (a === 'again') this.start(this.opts); else if (a === 'set') { this.paused = true; settings(() => { this.paused = false; }); } }); }
  banner(b) { const e = $('banner'); e.innerHTML = `<b>${esc(b.title)}</b><span>${esc(b.sub ?? '')}</span>`; e.className = 'show ' + (b.kind ?? ''); clearTimeout(this.bannerT); this.bannerT = setTimeout(() => (e.className = ''), 4200); }
  /** The pilot's run from the ORP hut to the jet and up the ladder, first person. Positions are in the jet's frame. */
  scene3(st, P, air, dt) {
    if (this.rig.mode !== 'scene') this.rig.set('scene'); const q = P.quat, e = air.eye, toW = (x, z, y = null) => { const v = new THREE.Vector3(x, 0, z).applyQuaternion(q).add(P.pos); v.y = y ?? this.hf.height(v.x, v.z); return v; };
    const door = [-45, 27], foot = [-2.6, e[2] + 1.1], pf = this.mesh('pilotFig', () => pilotFigure()), T = performance.now() / 1000; let pos, kind = 'stand', face;
    if (st.phase === 'alarm') { pos = toW(...door); face = toW(...foot); }
    else if (st.phase === 'run') { const k = st.k, sm = k * k * (3 - 2 * k); pos = toW(door[0] + (foot[0] - door[0]) * sm, door[1] + (foot[1] - door[1]) * sm); face = toW(...foot); kind = 'run';
      if ((this.stepT = (this.stepT ?? 0) - dt) <= 0) { this.stepT = 0.33; this.audio.thump?.(115, 55, 0.07, 0.32); if ((this.br = !this.br)) this.audio.breathe?.('in', 0.035); else this.audio.breathe?.('out', 0.03); } }
    else { const k = st.k, g0 = toW(foot[0], foot[1]), top = new THREE.Vector3(-1.1, e[1] - 0.95, e[2] + 0.3).applyQuaternion(q).add(P.pos), seat = new THREE.Vector3(0, e[1] - 0.9, e[2] + 0.35).applyQuaternion(q).add(P.pos);
      pos = k < 0.75 ? g0.clone().lerp(top, k / 0.75) : top.clone().lerp(seat, (k - 0.75) / 0.25); face = pos.clone().add(new THREE.Vector3(1, 0, 0).applyQuaternion(q)); kind = k < 0.75 ? 'climb' : 'stand'; }
    pf.position.copy(pos); pf.rotation.set(0, Math.atan2(-(face.x - pos.x), -(face.z - pos.z)), 0); animatePilot(pf, kind, T);
    // camera: behind the running pilot and a little to the side, then beside the ladder
    const fw = new THREE.Vector3(face.x - pos.x, 0, face.z - pos.z).normalize(), side = new THREE.Vector3(-fw.z, 0, fw.x);
    const cam = st.phase === 'climb' ? toW(-7.5, e[2] + 4, P.pos.y + 0.5) : pos.clone().addScaledVector(fw, -4.6).addScaledVector(side, -1.4); if (st.phase !== 'climb') cam.y = Math.max(pos.y + 2.1, this.hf.height(cam.x, cam.z) + 1.2);
    const look = st.phase === 'climb' ? pos.clone().setY(pos.y + 1.2) : pos.clone().addScaledVector(fw, 9).setY(pos.y + 1.4);
    this.rig.scenePos = cam; this.rig.sceneLook = look;
  }
  /** Floating names over the real valleys, passes, towns and ridges; they fade with distance and hide behind the mountains. */
  makeLabels() {
    const g = new THREE.Group(), col = { valley: '#bfe8ff', glacier: '#d9f1ff', lake: '#bfe8ff', pass: '#ffd9a8', peak: '#ffd9a8', ridge: '#ffe3c8', sector: '#ff9d8f', town: '#ffffff', base: '#a8ffcf' };
    for (const q of PLACES) {
      const c = document.createElement('canvas'), x = c.getContext('2d'), it = q.kind === 'valley' || q.kind === 'glacier' || q.kind === 'lake', txt = it ? q.name.toUpperCase() : q.kind === 'pass' ? '▲ ' + q.name : q.name; x.font = `${it ? 'italic ' : ''}600 44px Saira, Arial, sans-serif`; const w = Math.ceil(x.measureText(txt).width) + 24; c.width = w; c.height = 64;
      x.font = `${it ? 'italic ' : ''}600 44px Saira, Arial, sans-serif`; x.textBaseline = 'middle'; x.lineWidth = 7; x.strokeStyle = 'rgba(0,0,0,.6)'; x.strokeText(txt, 12, 34); x.fillStyle = col[q.kind] ?? '#fff'; x.fillText(txt, 12, 34);
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false, sizeAttenuation: false, fog: false }));
      const h = this.hf.height(q.x, q.z); sp.position.set(q.x, h + (it ? 900 : 380), q.z); const k = it ? 0.034 : 0.026; sp.scale.set(k * w / 64, k, 1); sp.userData = { range: it || q.kind === 'sector' ? 70000 : q.kind === 'town' ? 22000 : 40000 }; sp.renderOrder = 9; g.add(sp);
    }
    return g;
  }
  /** A one-line status strip while on the ORP: what is happening, what the pilot does next, and the key for it. */
  startUI(w) {
    const st = w.start, el = $('startup'), sk = $('skip'), can = !!w.mission?.canSkip; if (sk.hidden === can) sk.hidden = !can;
    if (!st || st.done) { if (!el.hidden) el.hidden = true; return; }
    const tm = Math.max(0, w.time - st.t0), ph = st.phase, thr = Math.round(w.fm.controls.throttle * 100);
    const [what, btn, act] = ph === 'alarm' ? ['SCRAMBLE! Klaxon at the ORP', 'Skip run · Enter', 'next'] : ph === 'run' ? ['Pilot running to the jet', 'Skip run · Enter', 'next'] : ph === 'climb' ? ['Up the ladder, strapping in', 'Skip · Enter', 'next']
      : ph === 'cockpit' ? ['In the seat. Start the engine', 'Start engine · Enter', 'next'] : ph === 'starting' ? [st.step?.label ?? 'Engine start', 'Hurry · Enter', 'next']
      : [`Engine at idle. Throttle ${thr}%: W to advance, then B to release the brakes`, 'Release brakes · B', 'release'];
    const sig = `${what}|${Math.round(st.k * 40)}|${Math.floor(tm)}`; if (sig === this.stSig) return; this.stSig = sig; el.hidden = false; el.classList.toggle('go', ph === 'ready');
    el.innerHTML = `<b>${what}</b><i style="--v:${Math.round((ph === 'starting' || ph === 'ready' ? st.k : 0) * 100)}%"></i><span>${Math.floor(tm / 60)}:${String(Math.floor(tm % 60)).padStart(2, '0')}</span><button data-a="${act}">${btn}</button>`;
    el.onclick = e => { const a = e.target.dataset.a; if (!a) return; if (a === 'release') { if (w.start.release()) this.toast('Brakes off. Rolling!'); } else w.start.next(); e.target.blur(); };
  }
  toast(s) { this.caption({ from: '', text: s, dur: 1.6 }); }
  /** Voice radio: what the recogniser heard becomes the matching command. */
  heard(a, said) {
    if (this.state !== 'fly') return; this.audio.mic(false); $('ptt').hidden = true;
    if (!a) { this.caption({ from: 'Radio', text: said ? `Say again? Heard “${said}”. Try “two, engage”, “cover me”, “rejoin”, “status”, “picture”.` : 'Nothing heard. Hold the mic closer and try again.', dur: 3 }); return; }
    this.caption({ from: 'You', text: `“${said}”`, dur: 1.5 }); this.action(a);
  }
  talkState(st, e) {
    if (st === 'listening') { this.audio.mic(true); $('ptt').hidden = false; return; }
    $('ptt').hidden = true; if (st === 'unsupported') this.caption({ from: 'Radio', text: 'Voice radio needs Chrome or Edge. Use the keys instead: J engage, E cover me, N rejoin, Z status, H picture.', dur: 4 });
    else if (st === 'error' && e !== 'no-speech' && e !== 'aborted') this.caption({ from: 'Radio', text: e === 'not-allowed' ? 'Microphone blocked. Allow the microphone for this page to talk on the radio.' : `Voice radio: ${e}`, dur: 3.5 });
  }
  caption(m) { const p = document.createElement('p'); if (m.from) { const b = document.createElement('b'); b.textContent = m.from; p.append(b); } p.append(m.text); const r = $('radio'); for (const x of r.children) x.classList.add('old'); r.append(p); while (r.children.length > 2) r.firstChild.remove(); setTimeout(() => p.remove(), (m.dur + 3.5) * 1000); }

  // --- Frame
  clearModels() { for (const m of this.models?.values() ?? []) this.scene.remove(m); this.models = new Map(); }
  mesh(id, make) { let m = this.models.get(id); if (!m) { m = make(); this.scene.add(m); this.models.set(id, m); } m.userData.seen = this.tick; return m; }
  /** Same shape as Replay.view(), extrapolated by the unspent physics remainder so motion is smooth at any frame rate. */
  liveView() {
    const w = this.world, f = w.fm, k = this.paused ? 0 : w.acc, at = (e, o) => { o.pos = (o.pos ?? new THREE.Vector3()).copy(e.pos).addScaledVector(e.vel, k); o.vel = e.vel; o.quat = e.quat; return o; }; this.vp ??= {}; const p = at(f, this.vp);
    Object.assign(p, { g: f.gLoad, mach: f.mach, cas: f.cas / KT, alpha: f.alpha, gear: f.gear, flap: f.flap, ab: f.ab, stores: f.stores, tanks: f.tanks, pitchCmd: f.controls.pitch, rollCmd: f.controls.roll, lift: f.wow && f.touch, crashed: f.crashed, smoking: w.playerEnt.health < 1 && !f.crashed });
    return { t: w.time, player: p, jets: w.jets.map(j => Object.assign(at(j, (j.view ??= {})), { id: j.id, type: j.type, ab: j.afterburner ? 1 : 0, dying: j.dying > 0 })), missiles: w.missiles.map(m => Object.assign(at(m, (m.view ??= {})), { id: m.id, key: m.key, burning: m.burning, boost: m.t < m.type.boost[1], own: m.shooter === w.playerEnt })), cms: w.cms, bullets: w.bullets };
  }
  frame(now) {
    const dt = Math.min((now - this.last) / 1000, 0.1); this.last = now; this.tick = (this.tick ?? 0) + 1; const w = this.world; let view; const run = !this.paused;
    if (this.state === 'replay') { const ev = run ? this.rep.step(dt * this.speed) : []; view = this.rep.view(); for (const e of ev) { if (e.pos) this.fx.explosion(view.t, new THREE.Vector3(...e.pos), e.k === 'kill'); if (e.k === 'radio' && this.speed <= 2) this.caption({ from: e.from, text: e.text, dur: 3 }); } $('rseek').value = (this.rep.t - this.rep.rec.frames[0].t) / Math.max(1, this.rep.end - this.rep.rec.frames[0].t) * 1000; $('rtime').textContent = `${Math.floor(view.t / 60)}:${String(Math.floor(view.t % 60)).padStart(2, '0')}  ${Math.round(view.player.cas)} kt  ${view.player.g.toFixed(1)} G`; }
    else {
      if (run) { for (let i = 0, n = this.state === 'fly' ? this.speed : 1; i < n; i++) { if (this.state === 'fly') { const c = w.fm.controls, keep = this.ap.on, tmp = keep ? { throttle: c.throttle } : c, stick = this.input.apply(tmp, dt, w.fm.wow); if (keep && (stick || this.input.thrTouched)) { this.ap.disengage(); this.toast('Autopilot off'); } if (!this.ap.on) { c.pitch = this.input.pitch * (cfg.invert ? -1 : 1); c.roll = this.input.roll; c.yaw = this.input.yaw; c.brake = this.input.brake ? 1 : 0; c.airbrake = this.input.brake ? 1 : 0; } w.trigger = this.input.firing; if (w.start?.phase === 'ready' && this.input.brake && !this.brakeHeld) { if (w.start.release()) this.toast('Brakes off. Rolling!'); } this.brakeHeld = this.input.brake; if (w.unlimited && this.input.firing && w.weapon !== 'gun' && w.time - w.lastShot > 0.5) w.fire(); } this.ap.update(dt); w.step(dt); if (this.state === 'fly') this.rec.update(); } }
      view = this.liveView();
    }
    const air = AIRFRAMES[this.state === 'replay' ? this.rep.rec.meta.airframe : w.airframe], lo = LOADOUTS[this.state === 'replay' ? this.rep.rec.meta.loadout : this.hero ? cfg.loadout : this.opts.loadout], P = view.player; P.eye = air.eye; P.span = air.span; P.tail = air.tail; const mode = this.rig.mode, inside = !this.hero && (mode === 'cockpit' || mode === 'mfd');
    // models
    const pm = this.mesh('player', () => buildModel(air.model, lo)); pm.position.copy(P.pos); pm.quaternion.copy(P.quat); pm.visible = !inside && !P.crashed && mode !== 'pod'; animate(pm, P, view.t); { const sc = this.state === 'fly' && w.start && !w.start.done && w.start.cold; for (const x of pm.userData.pilotParts ?? []) x.visible = !sc; }
    for (const j of view.jets) { const m = this.mesh(j.id, () => buildModel(j.type, LOADOUTS.intercept)); m.position.copy(j.pos); m.quaternion.copy(j.quat); animate(m, j, view.t); }
    if (this.state === 'fly') for (const t of w.ground) { const m = this.mesh('g:' + t.id, () => { const g = groundModel(t.kind); g.position.set(t.pos.x, this.hf.height(t.pos.x, t.pos.z), t.pos.z); g.rotation.y = t.heading; return g; }); m.position.y = this.hf.height(t.pos.x, t.pos.z) + (this.rig.mode === 'pod' ? 0.5 : clamp(this.rig.cam.position.distanceTo(t.pos) / 400, 0, 25)); if (m.userData.turret) m.userData.turret.rotation.y = -t.aim - m.rotation.y; if (!t.alive && !m.userData.wrecked) { m.userData.wrecked = true; wreck(m); } }
    const st = this.state === 'fly' ? w.start : null;
    if (st && (!st.done || (w.fm.wow && w.fm.vel.length() < 40))) { const o = this.mesh('orp', () => orpProps(air.eye, this.hf.base.name)); if (!o.userData.placed) { o.userData.placed = true; o.position.set(P.pos.x, this.hf.height(P.pos.x, P.pos.z), P.pos.z); o.rotation.y = -w.fm.heading * DEG; } const away = st.phase === 'ready' || st.done; o.children.forEach((c, i) => { if (i === 1) c.visible = st.cold || st.phase === 'cockpit'; }); for (const [i, c] of o.userData.crew.entries()) if (away) c.position.x = lag(c.position.x, i ? 14 : -14, 2, dt); }
    for (const s of view.missiles) { const m = this.mesh(s.id, () => missileMesh(s.key)); m.position.copy(s.pos); m.lookAt(q1.copy(s.pos).sub(s.vel)); }
    for (const [id, m] of this.models) if (m.userData.seen !== this.tick) { this.scene.remove(m); this.models.delete(id); }
    // camera
    const tg = this.state === 'fly' ? w.sensors.target : null, tv = view.jets.find(j => j.id === tg?.id); this.rig.shake = Math.max(this.rig.shake * Math.exp(-dt * 3), run && P.g > 4 ? (P.g - 4) * 0.35 : 0, run && P.ab > 0.3 && P.cas < 200 ? 0.7 : 0, run && P.alpha > 18 && !this.hero ? 1.2 : 0); if (st && !st.done && st.cold) this.scene3(st, P, air, dt); else if (this.rig.mode === 'scene') this.setView('cockpit');
    const ag = this.state === 'fly' && WEAPONS[w.weapon]?.ground ? w.gtarget : null;
    let cam = this.rig.update(run ? dt : 0.0001, view, ag?.pos ?? tv?.pos ?? tg?.pos, this.w / this.h);
    if (this.hero) { const a = now / 1000 * 0.05, nar = this.w < 760, fw = q1.copy(P.vel).setY(0).normalize(), rt = q2.set(-fw.z, 0, fw.x); cam.position.copy(P.pos).addScaledVector(fw, 9.5 + Math.sin(a) * 2.5).addScaledVector(rt, 10.5).add(q3.set(0, 3.6 + Math.sin(a * 0.7) * 1.3, 0)); cam.fov = nar ? 62 : 48; cam.near = 1; q3.copy(P.pos); if (nar) q3.y -= 4.2; else q3.addScaledVector(fw, 0.0).add(q4.copy(P.pos).sub(cam.position).cross(q5.set(0, 1, 0)).normalize().multiplyScalar(-4.2)); cam.lookAt(q3); cam.updateProjectionMatrix(); cam.updateMatrixWorld(); }
    this.labels.visible = !this.hero && mode !== 'pod' && mode !== 'scene' && cfg.labels !== false; if (this.labels.visible) for (const sp of this.labels.children) { const d = sp.position.distanceTo(cam.position), r = sp.userData.range; sp.visible = d < r; if (sp.visible) sp.material.opacity = clamp((r - d) / (r * 0.35)) * 0.9; }
    this.tv.update(mode === 'pod' && ag ? ag.pos : cam.position, now / 1000);   // the pod looks far away: refine the terrain where it looks
    this.base.update(cam.position); this.sun.target.position.copy(P.pos); this.sun.position.copy(P.pos).addScaledVector(atmo.uSun.value, 130);
    if (mode !== 'pod' || this.hero) { if (this.flir) { this.flir = false; setFlir(false, this.lit); $('gl').classList.remove('flir'); for (const m of HOT) m.emissive.setRGB(0, 0, 0); } } else if (!this.flir) { this.flir = true; setFlir(true); $('gl').classList.add('flir'); for (const m of HOT) m.emissive.setRGB(0.55, 0.55, 0.55); }
    this.fx.update(view, (cfg.quality === 'low' ? this.h * this.r.getPixelRatio() : this.post.h) / (2 * Math.tan(cam.fov * DEG / 2)), this.state !== 'replay');
    const R = this.r, hq = cfg.quality !== 'low' && (mode !== 'map' || this.hero); if (mode !== 'map' || this.hero) { if (hq) { this.post.adapt(dt); this.post.begin(); } else R.clear(); R.render(this.scene, cam); }
    const fresh = this.state === 'fly' && this.mfd.update(w, dt); if (inside) { q1.copy(atmo.uSun.value).applyQuaternion(qq.copy(P.quat).conjugate()); R.clearDepth(); this.cockpit.update(this.rig.head, cam.fov, this.w / this.h, q1, this.sunCol, this.state === 'fly' ? w.fm.controls : { pitch: 0, roll: 0, throttle: 0.5 }, this.state === 'fly' ? { gear: w.fm.gear, gearDown: w.fm.gearDown, caution: w.warnings.master, ab: w.fm.ab, launch: w.missiles.some(x => x.target === w.playerEnt), lock: !!w.sensors.stt } : {}, now / 1000, { power: atmo.uPower.value, fresh }); R.render(this.cockpit.scene, this.cockpit.cam); }
    if (hq) this.post.end(now / 1000, { plain: this.flir, sun: sunOnScreen(cam, atmo.uSun.value), heat: !inside && !P.crashed && mode !== 'pod' ? exhaust(cam, P.pos, P.quat, P.tail, 0.35 + 0.65 * (P.ab ?? 0)) : null });
    // outside view window: a chase camera drawn into a corner while flying from the cockpit
    const pipOn = inside && this.pip && this.state === 'fly' && !P.crashed; $('pip').hidden = !pipOn;
    if (pipOn) {
      const pw = Math.round(Math.min(this.w * 0.3, 440)), ph = Math.round(pw * 0.6), c2 = this.pipCam; $('pip').style.setProperty('--pw', pw + 'px'); $('pip').style.setProperty('--ph', ph + 'px');
      c2.aspect = pw / ph; c2.updateProjectionMatrix(); c2.position.set(0, 5.5, P.tail * 4.4 + 8).applyQuaternion(P.quat).add(P.pos); c2.up.set(0, 1, 0); c2.lookAt(q2.set(0, 0, -20).applyQuaternion(P.quat).add(P.pos)); c2.updateMatrixWorld();
      const was = pm.visible; pm.visible = true; R.setScissorTest(true); R.setViewport(this.w - pw - 17, 17, pw, ph); R.setScissor(this.w - pw - 17, 17, pw, ph); R.clear(); R.render(this.scene, c2); R.setScissorTest(false); R.setViewport(0, 0, this.w, this.h); pm.visible = was;
    }
    // inside a cloud: the world turns to grey-white mist
    const cd = this.hero || mode === 'map' ? 0 : cloudDensity(this.clouds, cam.position); this.mistV += (cd - this.mistV) * clamp(dt * 6); this.audio.cloud = this.mistV;
    if (Math.abs(this.mistV - (this.mistShown ?? -1)) > 0.01) { this.mistShown = this.mistV; const lp = clamp(atmo.uPower.value / 3.3), c = [215, 222, 230].map(v => Math.round(18 + (v - 18) * lp)); $('mist').style.setProperty('--mist', c.join(',')); $('mist').style.opacity = clamp(this.mistV * 1.1, 0, 0.97).toFixed(3); }
    if (this.state === 'fly') { this.hud.draw(w, cam, w.fm.crashed ? 'none' : mode, { riding: this.rig.has, hidden: !!w.fm.crashed }); if (mode === 'map') { this.map.draw(w); $('ordtext').textContent = `${w.sensors.linkUp ? 'Netra datalink up' : 'Netra masked by terrain'}. Weapons ${w.roe === 'free' ? 'free' : 'hold'}. Vajra Two: ${!w.mission.wing ? 'not flying' : w.mission.wing.alive ? { formation: 'on your wing', commit: 'engaging', crankOff: 'supporting a shot', defend: 'defending', merge: 'in the merge', egress: 'returning' }[w.mission.wing.brain.mode] : 'lost'}.`; } this.startUI(w); if ((this.regT = (this.regT ?? 0) - dt) <= 0) { this.regT = 1; const r = regionAt(w.fm.pos), txt = [r.area, r.spot && r.spot !== r.area ? `${r.spot}${r.spotDist > 3000 ? ` ${(r.spotDist / 1000).toFixed(0)} km` : ''}` : null].filter(Boolean).join(' · '); if (txt !== this.regTxt) { this.regTxt = txt; $('region').textContent = txt; } } const t = w.mission.objective; if (this.objT !== t) { this.objT = t; $('obj').textContent = t; } $('obj').hidden = !t; $('mfds').hidden = !['chase', 'wing', 'flyby', 'weapon'].includes(mode); } else { this.hud.draw(w, cam, 'none', { hidden: true }); $('mfds').hidden = true; if (mode === 'map') this.rig.set('chase'); }
    const pl = this.state === 'fly' ? w.fm.pilot : null, k = pl ? clamp(1 - pl.reserve) ** 1.5 : 0, rd = pl?.red ?? 0; const vg = k > 0.03 ? `radial(${k.toFixed(2)})` : rd > 0.03 ? `red(${rd.toFixed(2)})` : ''; if (vg !== this.vg) { this.vg = vg; $('vig').style.background = k > 0.03 ? `radial-gradient(ellipse at center, rgba(0,0,0,${clamp(k * 1.6 - 0.65)}) ${70 - k * 70}%, rgba(0,0,0,${clamp(k * 1.7)}) ${125 - k * 95}%)` : rd > 0.03 ? `rgba(160,10,5,${rd * 0.65})` : 'none'; }
    if (this.state === 'fly') { this.audio.update(w, dt, inside, this.paused || !!w.fm.crashed || !!w.mission.result, cam); $('thr').firstElementChild.style.height = w.fm.controls.throttle * 100 + '%'; } else if (this.audio.ctx) this.audio.update(w, dt, true, true);
  }
}
const REPLAY_VIEWS = ['chase', 'wing', 'weapon', 'flyby'];
const q1 = new THREE.Vector3(), q2 = new THREE.Vector3(), q3 = new THREE.Vector3(), q4 = new THREE.Vector3(), q5 = new THREE.Vector3(), qq = new THREE.Quaternion();

// --- Menus
let app;
function dialog(html, done) { const d = $('dlg'); $('dlgbody').innerHTML = html; let used = false; const end = a => { if (used) return; used = true; if (d.open) d.close(); done?.(a); }; d.onclick = e => { const a = e.target.dataset?.a; if (a) end(a); }; d.oncancel = e => { e.preventDefault(); end('go'); }; if (!d.open) d.showModal(); }
const keysHtml = () => `<div class="keys">${BINDINGS.map(([h, l]) => `<section><h3>${h}</h3><dl>${l.map(([k, t]) => `<dt>${k}</dt><dd>${t}</dd>`).join('')}</dl></section>`).join('')}</div>`;
function settings(done) {
  dialog(`<header><h2>Settings</h2></header><div><div class="set"><label>Volume <input id="x-vol" type="range" min="0" max="1" step="0.05" value="${cfg.vol}"></label><label>Spoken radio and warnings <input id="x-voice" type="checkbox" ${cfg.voice ? 'checked' : ''}></label><label>Invert pitch <input id="x-inv" type="checkbox" ${cfg.invert ? 'checked' : ''}></label><label>Graphics <select id="x-q"><option value="high">High</option><option value="low" ${cfg.quality === 'low' ? 'selected' : ''}>Fast</option></select></label></div><div class="btns"><button class="main" data-a="ok">Done</button></div></div>`, () => { cfg.vol = +$('x-vol').value; cfg.voice = $('x-voice').checked; cfg.invert = $('x-inv').checked; cfg.quality = $('x-q').value; app.applySettings(); done?.(); });
}
function showLog() { const l = store.get('log', []); if (!l.length) return; const best = Math.max(...l.map(x => x.s)); $('log').textContent = `Logbook: ${l.length}${l.length === 30 ? '+' : ''} ${l.length === 1 ? 'sortie' : 'sorties'}, best score ${best}.`; }
function buildMenu() {
  const radio = (id, key, items) => { $(id).insertAdjacentHTML('beforeend', items.map(([k, t, s]) => `<label class="opt"><input type="radio" name="${key}" value="${k}" ${cfg[key] === k ? 'checked' : ''}><span><b>${t}</b><small>${s}</small></span></label>`).join('')); $(id).onchange = e => { cfg[key] = e.target.value; store.set('cfg', cfg); if (key === 'airframe') app?.attract(); }; };
  radio('f-mode', 'mode', Object.entries(MODES).map(([k, [t, s]]) => [k, t, s])); radio('f-hist', 'mission', Object.entries(HISTORY).map(([k, h]) => [k, `${h.date}: ${h.title}`, h.note]));
  const showHist = () => { $('f-hist').hidden = cfg.mode !== 'history'; }; showHist(); $('f-mode').addEventListener('change', showHist); radio('f-airframe', 'airframe', Object.entries(AIRFRAMES).map(([k, a]) => [k, a.name, a.note]));
  const sel = (id, key, o) => { const s = $(id); s.innerHTML = Object.entries(o).map(([k, v]) => `<option value="${k}" title="${v.note ?? ''}">${v.name}</option>`).join(''); s.value = cfg[key]; s.onchange = () => { cfg[key] = s.value; store.set('cfg', cfg); if (key === 'time') app?.setLightIf(s.value); if (key === 'loadout') app?.attract(); }; }; sel('s-loadout', 'loadout', LOADOUTS); sel('s-start', 'start', STARTS); sel('s-base', 'base', BASES); sel('s-weapons', 'weapons', ARMAMENT); sel('s-difficulty', 'difficulty', DIFFICULTY); sel('s-time', 'time', TIMES);
  $('go').onclick = () => app.start(cfg); $('b-keys').onclick = () => dialog(`<header><h2>Controls</h2><p>A gamepad works too: right trigger is throttle, A fires.</p></header><div>${keysHtml()}<div class="btns"><button class="main" data-a="ok">Close</button></div></div>`); $('b-set').onclick = () => settings(); $('b-replay').onclick = async () => { const r = app.lastRec ?? (await loadReplay()); if (r) app.replay(r); };
  $('rplay').onclick = () => { app.paused = !app.paused; if (!app.paused && app.rep.t >= app.rep.end) app.rep.seek(0); $('rplay').textContent = app.paused ? 'Play' : 'Pause'; }; $('rexit').onclick = () => { $('obj').hidden = false; app.menu(); }; $('rspeed').onclick = () => { app.speed = { 1: 2, 2: 4, 4: 8, 8: 0.25, 0.25: 0.5, 0.5: 1 }[app.speed] ?? 1; $('rspeed').textContent = '×' + app.speed; }; $('rseek').oninput = e => { const F = app.rep.rec.frames; app.fx.reset(); $('radio').innerHTML = ''; app.rep.seek(F[0].t + e.target.value / 1000 * (app.rep.end - F[0].t)); };
  $('rcsv').onclick = async () => { try { await navigator.clipboard.writeText(telemetryCsv(app.rep.rec)); $('rcsv').textContent = 'Copied as CSV'; } catch { $('rcsv').textContent = 'Copy blocked'; } setTimeout(() => ($('rcsv').textContent = 'Copy telemetry'), 2000); };
}
function buildTouch() {
  const T = [['gear', 'Gear'], ['target', 'Target'], ['weapon', 'Weapon'], ['cm', 'Flares'], ['ap', 'Auto'], ['faster', 'Time+'], ['slower', 'Time−'], ['pause', 'Pause']]; $('tbtns').innerHTML = '<button data-h="fire">Fire</button><button data-h="brake">Brake</button>' + T.map(([a, t]) => `<button data-a="${a}">${t}</button>`).join('');
  $('tbtns').onpointerdown = e => { const { a, h } = e.target.dataset; if (a) app.action(a); if (h) { app.input.touch[h] = true; if (h === 'fire') app.action('fire'); } }; for (const ev of ['pointerup', 'pointercancel', 'pointerout']) $('tbtns').addEventListener(ev, e => { const h = e.target.dataset.h; if (h) app.input.touch[h] = false; });
  const s = $('stickpad'), n = s.firstElementChild, mv = e => { const r = s.getBoundingClientRect(), x = clamp((e.clientX - r.left - 66) / 60, -1, 1), y = clamp((e.clientY - r.top - 66) / 60, -1, 1); Object.assign(app.input.touch, { on: true, r: x, p: y }); n.style.transform = `translate(${x * 40}px,${y * 40}px)`; }; s.onpointerdown = e => { s.setPointerCapture(e.pointerId); mv(e); }; s.onpointermove = e => { if (app.input.touch.on) mv(e); }; s.onpointerup = s.onpointercancel = () => { Object.assign(app.input.touch, { on: false, r: 0, p: 0 }); n.style.transform = ''; };
  const t = $('thr'), tm = e => { const r = t.getBoundingClientRect(); if (app.ap.on) app.ap.disengage(); app.world.fm.controls.throttle = clamp((r.bottom - e.clientY) / r.height); }; t.onpointerdown = e => { t.setPointerCapture(e.pointerId); tm(e); }; t.onpointermove = e => { if (e.buttons) tm(e); };
}
(async () => {
  buildMenu(); showLog();
  try {
    const hf = await Heightfield.load(sector.terrain, io, sector.base, n => ($('golabel').textContent = `Loading terrain ${(n / 1048576).toFixed(1)} of 6.2 MB`)); for (const fb of sector.forward ?? []) hf.addBase({ ...fb, ...xz(fb.lat, fb.lon) }); $('golabel').textContent = 'Building the valley'; await new Promise(r => setTimeout(r, 30));
    app = new App(hf); app.lit = cfg.time; buildTouch(); $('golabel').textContent = 'Start sortie'; $('go').disabled = false; $('b-replay').hidden = !(await loadReplay()); globalThis.__app = app;
  } catch (e) { console.error(e); $('golabel').textContent = 'Could not start'; $('tag').textContent = /webgl/i.test(e.message) ? 'This browser or device has WebGL turned off, and the simulator needs it.' : `Terrain did not load (${e.message}). Reload to try again.`; }
})();
