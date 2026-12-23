import { clamp } from '../core/math.js';

/**
 * Everything is synthesised: engine, afterburner, missiles, guns, explosions, airflow, gear, tyres, breathing,
 * tones, and radio voices through the browser's speech engine.
 *
 * World sounds are placed in space from the camera: distance fades them, air absorbs their highs, sound takes
 * time to arrive (343 m/s), they pan left and right, and moving sources are Doppler shifted.
 * Routing: world sounds -> ext -> cabin filter (closed in the cockpit) -> out -> hearing filter (G-LOC) -> speakers.
 * Cockpit sounds (tones, breathing, canopy noise) go straight to out.
 */
const SOUND = 343;
const MAX_MISSILE_VOICES = 10, MAX_JET_VOICES = 6, JET_RANGE = 9000, MISSILE_RANGE = 14000;
const absorb = d => clamp(18000 * Math.exp(-d / 1600), 220, 18000);   // air takes the highs out of distant sound
/**
 * Filtering white noise keeps only the energy inside the pass band, so a 150 Hz rumble comes out about 25 dB
 * quieter than the noise it came from. This gain puts it back, so the levels written below are what you hear.
 */
const makeup = (type, f, q = 1, nyq = 24000) => { const bw = type === 'lowpass' ? f : type === 'highpass' ? nyq - f : f / Math.max(q, 0.3); return clamp(Math.sqrt(nyq / Math.max(bw, 30)), 1, 18); };

export class Audio {
  constructor() {
    this.vol = 0.7; this.voice = true; this.ctx = null; this.say = []; this.beepT = 0;
    this.lis = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, rx: 1, ry: 0, rz: 0, ok: false };
    this.mv = new Map(); this.jv = new Map(); this.reset();
  }
  reset() { this.abWas = 0; this.gearWas = null; this.flapWas = null; this.supersonic = false; this.gunT = 0; this.seam = 0; this.breathT = 1; this.breathStep = 0; this.gunNext = new Map(); }

  start() {
    if (this.ctx) { this.ctx.resume?.(); return; } const C = window.AudioContext ?? window.webkitAudioContext; if (!C) return; const c = (this.ctx = new C());
    // master chain
    this.out = c.createGain(); this.out.gain.value = this.vol;
    this.hear = c.createBiquadFilter(); this.hear.type = 'lowpass'; this.hear.frequency.value = 20000; this.hear.Q.value = 0.5;
    const comp = c.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 6; comp.attack.value = 0.004; comp.release.value = 0.25;
    this.out.connect(this.hear).connect(comp).connect(c.destination);
    this.ext = c.createGain(); this.cabin = c.createBiquadFilter(); this.cabin.type = 'lowpass'; this.cabin.frequency.value = 20000; this.cabin.Q.value = 0.4; this.ext.connect(this.cabin).connect(this.out);
    this.stereo = typeof c.createStereoPanner === 'function';
    // shared sources: white noise and crackle (sparse popping, the texture of afterburners and rocket motors)
    const n = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), d = n.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; this.noise = n;
    const k = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), e = k.getChannelData(0); let a = 0;
    for (let i = 0; i < e.length; i++) { if (Math.random() < 0.0022) a = 0.35 + Math.random() * 0.65; e[i] = a * (Math.random() * 2 - 1) + (Math.random() * 2 - 1) * 0.08; a *= 0.984; } this.crackle = k;
    const loop = (buf, type, f, q, to = this.ext) => { const s = c.createBufferSource(); s.buffer = buf; s.loop = true; const b = c.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; const mk = c.createGain(); mk.gain.value = makeup(type, f, q, c.sampleRate / 2); const g = c.createGain(); g.gain.value = 0; s.connect(b).connect(mk).connect(g).connect(to); s.start(0, Math.random() * 1.9); return { s, b, g }; };
    // own aircraft: engine and afterburner
    this.rumble = loop(n, 'lowpass', 160, 0.6); this.roar = loop(n, 'bandpass', 700, 0.5); this.wind = loop(n, 'bandpass', 1800, 0.4);
    this.whine = c.createOscillator(); this.whine.type = 'sawtooth'; this.wg = c.createGain(); this.wg.gain.value = 0; const wf = c.createBiquadFilter(); wf.type = 'bandpass'; wf.frequency.value = 2400; wf.Q.value = 2; this.whine.connect(wf).connect(this.wg).connect(this.ext); this.whine.start(); this.wf = wf;
    this.abRoar = loop(k, 'bandpass', 900, 0.7); this.abLow = loop(k, 'lowpass', 260, 0.8);
    // airflow: buffet near the stall, turbulence round open gear and airbrake, canopy noise in the cockpit
    this.buffet = loop(n, 'lowpass', 70, 1.2); this.drag = loop(n, 'bandpass', 420, 0.8); this.canopy = loop(n, 'bandpass', 2800, 4, this.out);
    // on the ground: tyre roar and brake squeal; hydraulics for gear and flaps
    this.tyre = loop(n, 'lowpass', 140, 0.9);
    this.squeal = c.createOscillator(); this.squeal.frequency.value = 1850; this.sqg = c.createGain(); this.sqg.gain.value = 0; this.squeal.connect(this.sqg).connect(this.ext); this.squeal.start();
    this.hyd = c.createOscillator(); this.hyd.type = 'sawtooth'; this.hyd.frequency.value = 190; const hf = c.createBiquadFilter(); hf.type = 'lowpass'; hf.frequency.value = 700; this.hydg = c.createGain(); this.hydg.gain.value = 0; this.hyd.connect(hf).connect(this.hydg).connect(this.out); this.hyd.start();
    // gun: noise chopped at the firing rate (about 42 rounds a second)
    const gb = c.createBiquadFilter(); gb.type = 'lowpass'; gb.frequency.value = 2600; this.gunAm = c.createGain(); this.gunAm.gain.value = 0.5; this.gunGate = c.createGain(); this.gunGate.gain.value = 0;
    const gs = c.createBufferSource(); gs.buffer = n; gs.loop = true; gs.connect(gb).connect(this.gunAm).connect(this.gunGate).connect(this.ext); gs.start();
    const lfo = c.createOscillator(); lfo.type = 'square'; lfo.frequency.value = 41.7; const depth = c.createGain(); depth.gain.value = 0.5; lfo.connect(depth).connect(this.gunAm.gain); lfo.start();
    const gt = c.createOscillator(); gt.type = 'triangle'; gt.frequency.value = 41.7; this.gunBody = c.createGain(); this.gunBody.gain.value = 0; gt.connect(this.gunBody).connect(this.ext); gt.start();
    // cockpit tone (RWR, missile growl, stall warning)
    this.tone = c.createOscillator(); this.tone.type = 'square'; this.tg = c.createGain(); this.tg.gain.value = 0; this.tone.connect(this.tg).connect(this.out); this.tone.start(); this.voices = () => speechSynthesis?.getVoices() ?? []; try { this.voices(); } catch { this.voice = false; }
  }
  setVol(v) { this.vol = v; if (this.out) this.out.gain.value = v; }

  // --- one-shot building blocks ------------------------------------------------------------------------------
  beep(f, dur = 0.09, vol = 0.12, type = 'sine', delay = 0, f2 = f) { const c = this.ctx; if (!c) return; const o = c.createOscillator(), g = c.createGain(), t = c.currentTime + delay; o.type = type; o.frequency.setValueAtTime(f, t); o.frequency.linearRampToValueAtTime(f2, t + dur); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.008); g.gain.setValueAtTime(vol, t + dur - 0.02); g.gain.linearRampToValueAtTime(0, t + dur); o.connect(g).connect(this.out); o.start(t); o.stop(t + dur + 0.02); }
  /** Filtered noise with an exponential decay. `to` is the destination node, `at` a delay in seconds. */
  burst(f, dur, vol, type = 'lowpass', f2 = f, { to = this.ext, at = 0, q = 1, attack = 0, buf = this.noise } = {}) {
    const c = this.ctx; if (!c || vol < 1e-4) return; vol *= makeup(type, Math.sqrt(f * Math.max(f2, 20)), q, c.sampleRate / 2);
    const t = c.currentTime + at, s = c.createBufferSource(); s.buffer = buf; const b = c.createBiquadFilter(); b.type = type; b.Q.value = q;
    b.frequency.setValueAtTime(f, t); b.frequency.exponentialRampToValueAtTime(Math.max(f2, 20), t + dur); const g = c.createGain();
    if (attack) { g.gain.setValueAtTime(1e-4, t); g.gain.exponentialRampToValueAtTime(vol, t + attack); } else g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(1e-3, t + dur); s.connect(b).connect(g).connect(to); s.start(t, Math.random() * 1.5); s.stop(t + dur + 0.05);
  }
  /** A falling sine: the felt part of a bang, a clunk or a thump. */
  thump(f1, f2, dur, vol, { to = this.ext, at = 0 } = {}) {
    const c = this.ctx; if (!c || vol < 1e-4) return; const t = c.currentTime + at, o = c.createOscillator(), g = c.createGain(); o.frequency.setValueAtTime(f1, t); o.frequency.exponentialRampToValueAtTime(Math.max(f2, 15), t + dur);
    g.gain.setValueAtTime(1e-4, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.006); g.gain.exponentialRampToValueAtTime(1e-3, t + dur); o.connect(g).connect(to); o.start(t); o.stop(t + dur + 0.05);
  }
  /** Inharmonic partials: struck metal. */
  ring(freqs, dur, vol, opts) { for (const [i, f] of freqs.entries()) this.thump(f, f * 0.985, dur * (1 - i * 0.12), vol / (1 + i * 0.5), opts); }

  /** A chain for one sound at a world position. Returns where to connect it, its arrival delay and its loudness, or null if inaudible. */
  place(p, ref = 100) {
    const c = this.ctx, L = this.lis; if (!c) return null; if (!L.ok) return { to: this.ext, at: 0, g: 1 };
    const dx = p.x - L.x, dy = p.y - L.y, dz = p.z - L.z, d = Math.hypot(dx, dy, dz), g = ref / (ref + d); if (g < 0.004) return null;
    const node = c.createGain(); node.gain.value = g; const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = absorb(d); node.connect(lp);
    if (this.stereo) { const pn = c.createStereoPanner(); pn.pan.value = clamp((dx * L.rx + dy * L.ry + dz * L.rz) / Math.max(d, 1), -1, 1) * 0.85; lp.connect(pn).connect(this.ext); } else lp.connect(this.ext);
    return { to: node, at: Math.min(d / SOUND, 8), g, d };
  }

  // --- recipes ---------------------------------------------------------------------------------------------
  explosion(p, big) {
    const s = this.place(p, big ? 260 : 170); if (!s) return; const o = { to: s.to, at: s.at };
    this.burst(7000, 0.22, 1.1, 'lowpass', 300, o);                                         // crack
    this.burst(1100, big ? 3.2 : 2.2, 1.3, 'lowpass', 40, o);                                // body
    this.thump(80, 24, big ? 1.4 : 0.9, 1.4, o);                                             // pressure wave
    if (big) for (let i = 0; i < 5; i++) this.burst(2400, 0.25, 0.35, 'bandpass', 500, { ...o, at: s.at + 0.25 + Math.random() * 1.2, q: 1.5 });   // fuel and debris
    // the valley walls throw it back
    this.burst(500, 2.4, 0.3, 'lowpass', 50, { ...o, at: s.at + 1.3 + Math.random() * 0.6 }); this.burst(380, 3, 0.16, 'lowpass', 40, { ...o, at: s.at + 3 + Math.random() * 1.5 });
  }
  launch(m, own) {
    if (own) {
      this.thump(170, 60, 0.14, 0.5); this.burst(1200, 0.08, 0.35, 'bandpass', 600, { q: 2 });                  // ejector release
      this.burst(6000, 1.1, 0.9, 'lowpass', 280, { at: 0.09 }); this.thump(95, 40, 0.5, 0.6, { at: 0.09 });        // motor ignition
      this.burst(2500, 1.6, 0.35, 'bandpass', 500, { at: 0.12, buf: this.crackle });
    } else { const s = this.place(m.pos, 130); if (!s) return; this.burst(5000, 1.2, 0.9, 'lowpass', 250, { to: s.to, at: s.at }); this.thump(90, 40, 0.5, 0.6, { to: s.to, at: s.at }); }
  }
  /** Air-raid siren at the base: two rotor tones winding up and down, heard across the valley with distance and delay. */
  siren(pos, cycles = 3) {
    const s = this.place(pos, 1400); if (!s) return; const c = this.ctx, t0 = c.currentTime + s.at, up = 2.4, hold = 1.3, down = 2.8, T = up + hold + down, end = t0 + cycles * T;
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2200; const g = c.createGain(); g.gain.setValueAtTime(1e-4, t0); g.gain.exponentialRampToValueAtTime(0.45, t0 + 1.2); g.gain.setValueAtTime(0.45, end - 1.5); g.gain.exponentialRampToValueAtTime(1e-3, end);
    for (const [type, k] of [['sawtooth', 1], ['square', 1.5]]) {
      const o = c.createOscillator(); o.type = type; const og = c.createGain(); og.gain.value = type === 'square' ? 0.35 : 0.6;
      for (let i = 0; i < cycles; i++) { const t = t0 + i * T; o.frequency.setValueAtTime(240 * k, t); o.frequency.linearRampToValueAtTime(700 * k, t + up); o.frequency.setValueAtTime(700 * k, t + up + hold); o.frequency.linearRampToValueAtTime(240 * k, t + T); }
      o.connect(og).connect(lp); o.start(t0); o.stop(end + 0.1);
    }
    lp.connect(g).connect(s.to);
  }
  /** Scramble klaxon in the cockpit. */
  klaxon() { for (let i = 0; i < 8; i++) this.beep(i % 2 ? 620 : 470, 0.22, 0.09, 'square', i * 0.27); }
  /** Press-to-talk click and squelch tail. */
  mic(on) { this.beep(on ? 1900 : 1300, 0.04, 0.06, 'square'); if (!on) this.burst(3500, 0.12, 0.05, 'bandpass', 3500, { to: this.out, q: 0.7 }); }
  boom(vol) { this.burst(4000, 0.32, vol, 'lowpass', 60); this.thump(55, 22, 0.5, vol * 0.9); this.burst(4000, 0.3, vol * 0.8, 'lowpass', 60, { at: 0.13 }); this.thump(50, 20, 0.5, vol * 0.7, { at: 0.13 }); }
  breathe(kind, vol) {
    const o = { to: this.out, q: 1.6 };
    if (kind === 'in') this.burst(1000, 0.95, vol, 'bandpass', 1500, { ...o, attack: 0.4 });
    else if (kind === 'out') this.burst(1300, 0.8, vol * 1.2, 'bandpass', 650, { ...o, attack: 0.08 });
    else { this.burst(750, 0.2, vol * 1.8, 'bandpass', 480, { ...o, q: 2.5 }); this.thump(140, 90, 0.12, vol * 0.8, { to: this.out }); }   // strain manoeuvre: a hard grunt against the closed throat
  }

  bind(bus, isPlayer) {
    this.reset(); this.lis.ok = false;          // the old listener belongs to the menu camera
    bus.on('launch', ({ missile }) => this.launch(missile, isPlayer(missile.shooter)))
      .on('detonate', ({ pos }) => this.explosion(pos, false))
      .on('impact', ({ pos, big }) => this.explosion(pos, !!big))
      .on('kill', ({ victim }) => { const s = this.place(victim.pos, 220); if (s) for (let i = 0; i < 3; i++) this.burst(900, 1.6, 0.7, 'lowpass', 50, { to: s.to, at: s.at + 0.35 + i * (0.3 + Math.random() * 0.4) }); })
      .on('gun', ({ shooter }) => {
        if (isPlayer(shooter)) { this.gunT = 0.08; return; }
        const c = this.ctx; if (!c || (this.gunNext.get(shooter.id) ?? 0) > c.currentTime) return; this.gunNext.set(shooter.id, c.currentTime + 0.11);
        const s = this.place(shooter.pos, 90); if (s) { this.burst(1400, 0.13, 0.7, 'lowpass', 400, { to: s.to, at: s.at }); this.thump(60, 40, 0.1, 0.4, { to: s.to, at: s.at }); }
      })
      .on('gunHit', ({ pos, target }) => { if (isPlayer(target)) return; const s = this.place(pos, 45); if (s) { this.burst(5000, 0.09, 0.6, 'highpass', 2000, { to: s.to, at: s.at }); this.ring([1300, 2170, 3350], 0.25, 0.25, { to: s.to, at: s.at }); } })
      .on('playerHit', () => { this.burst(500, 1.2, 1, 'lowpass', 60); this.burst(6000, 0.15, 0.9, 'highpass', 1500, { to: this.out }); this.ring([420, 1130, 1870, 2650], 0.7, 0.35, { to: this.out }); })
      .on('cm', ({ kind, ent }) => {
        const own = isPlayer(ent), s = own ? { to: this.ext, at: 0, g: 1 } : this.place(ent.pos, 60); if (!s) return; const o = { to: s.to, at: s.at };
        if (kind === 'flare') { this.burst(1900, 0.07, 0.55, 'bandpass', 1200, { ...o, q: 1.5 }); this.thump(240, 90, 0.08, 0.35, o); this.burst(4200, 0.8, 0.07, 'bandpass', 3000, { ...o, at: s.at + 0.05, buf: this.crackle }); }
        else { this.thump(150, 60, 0.1, 0.4, o); this.burst(2800, 0.16, 0.22, 'bandpass', 2000, { ...o, q: 0.8 }); }
      })
      .on('touchdown', ({ sink = 1, speed = 70 }) => {
        const k = clamp(sink / 3), v = clamp(speed / 80);
        this.thump(90, 40, 0.25, 0.3 + 0.7 * k); this.burst(700, 0.25, 0.25 + 0.5 * k, 'lowpass', 120);                      // oleos compress
        this.burst(2700, 0.45, 0.12 + 0.3 * v, 'bandpass', 1600, { q: 7 }); this.burst(2500, 0.35, 0.1 + 0.25 * v, 'bandpass', 1500, { q: 7, at: 0.07 });   // tyres spin up
        this.burst(900, 0.6, 0.25 * v, 'lowpass', 200, { attack: 0.02 });
      })
      .on('noShot', () => this.beep(220, 0.14, 0.12, 'square')).on('newTrack', () => this.beep(1250, 0.05, 0.04)).on('weapon', () => this.beep(700, 0.04, 0.06))
      .on('playerDown', ({ pos }) => { this.burst(400, 2.5, 1, 'lowpass', 40); if (pos) this.explosion(pos, true); })
      .on('gloc', () => this.burst(300, 1.5, 0.3, 'lowpass', 60, { to: this.out }))
      .on('siren', ({ pos }) => this.siren(pos)).on('scramble', () => this.klaxon())
      .on('ap', ({ on }) => { this.beep(on ? 620 : 820, 0.09, 0.1); this.beep(on ? 820 : 520, 0.12, 0.1, 'sine', 0.1); })
      .on('warn', ({ key, level }) => { if (level === 'warning') this.beep(900, 0.12, 0.13, 'square'); else { this.beep(660, 0.14, 0.12); this.beep(660, 0.14, 0.12, 'sine', 0.22); } const s = { 'PULL UP': 'Pull up! Pull up!', STALL: 'Stall. Stall.', BINGO: 'Bingo fuel.', 'FUEL LOW': 'Fuel low.', 'OVER G': 'Over G.', GEAR: 'Landing gear.', MISSILE: 'Missile. Missile.', 'L ENG': 'Left engine.', 'R ENG': 'Right engine.', HYD: 'Flight controls.', OVERSPEED: 'Overspeed.' }[key]; if (s) this.speak(s, 'Betty', key === 'PULL UP' || key === 'MISSILE'); })
      .on('radio', m => { this.burst(3200, 0.07, 0.12, 'bandpass', 3200, { to: this.out }); this.speak(m.say, m.from); });
  }
  speak(text, who, urgent) {
    if (!this.voice || !window.speechSynthesis || !this.ctx) return; try {
      const s = speechSynthesis, u = new SpeechSynthesisUtterance(text.replace(/niner/g, 'niner')), v = this.voices().filter(x => /^en/i.test(x.lang)), ind = v.filter(x => /IN/i.test(x.lang.slice(3))), pool = ind.length ? ind : v; if (!pool.length && v.length) return;
      const slot = { Netra: [0, 1.06, 1.16], 'Leh Tower': [1, 0.92, 1.1], 'Vajra Two': [2, 0.84, 1.18], 'Vajra One': [1, 0.98, 1.2], Guard: [0, 0.8, 1.05], Betty: [0, 1.3, 1.15] }[who] ?? [0, 1, 1.1]; u.voice = pool[slot[0] % pool.length] ?? null; u.pitch = slot[1]; u.rate = slot[2]; u.volume = clamp(this.vol * 1.2); if (urgent) s.cancel(); if (who === 'Betty' && s.speaking && !urgent) return; s.speak(u); } catch { this.voice = false; }
  }
  get speaking() { return this.voice && !!window.speechSynthesis?.speaking; }

  // --- continuous voices for missiles and other aircraft -------------------------------------------------
  /** Where a source is relative to the listener: distance, Doppler factor, pan. */
  spatial(p, v) {
    const L = this.lis, dx = p.x - L.x, dy = p.y - L.y, dz = p.z - L.z, d = Math.max(Math.hypot(dx, dy, dz), 0.5);
    const closing = -((v.x - L.vx) * dx + (v.y - L.vy) * dy + (v.z - L.vz) * dz) / d;   // speed at which the source approaches
    return { d, dop: clamp(SOUND / Math.max(SOUND - closing, 60), 0.45, 2.4), pan: clamp((dx * L.rx + dy * L.ry + dz * L.rz) / d, -1, 1) * 0.85 };
  }
  makeVoice(parts) {
    const c = this.ctx, air = c.createBiquadFilter(); air.type = 'lowpass'; air.frequency.value = 18000; let pan = null;
    if (this.stereo) { pan = c.createStereoPanner(); air.connect(pan).connect(this.ext); } else air.connect(this.ext);
    const v = { air, pan, parts: {} };
    for (const [name, [src, type, f, q]] of Object.entries(parts)) {
      let s; if (src === 'saw') { s = c.createOscillator(); s.type = 'sawtooth'; s.frequency.value = f; } else { s = c.createBufferSource(); s.buffer = src === 'crackle' ? this.crackle : this.noise; s.loop = true; }
      const b = c.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; const mk = c.createGain(); mk.gain.value = src === 'saw' ? 1 : makeup(type, f, q, c.sampleRate / 2); const g = c.createGain(); g.gain.value = 0; s.connect(b).connect(mk).connect(g).connect(air); src === 'saw' ? s.start() : s.start(0, Math.random() * 1.9); v.parts[name] = { s, b, g, f };
    }
    return v;
  }
  dropVoice(v) { const c = this.ctx, t = c.currentTime; for (const p of Object.values(v.parts)) { p.g.gain.setTargetAtTime(0, t, 0.08); p.s.stop(t + 0.5); } setTimeout(() => { try { v.air.disconnect(); v.pan?.disconnect(); } catch {} }, 700); }
  steer(v, sp, gains, freqs) {
    const t = this.ctx.currentTime, set = (p, x, tc = 0.05) => p.setTargetAtTime(x, t, tc);
    set(v.air.frequency, absorb(sp.d)); if (v.pan) set(v.pan.pan, sp.pan);
    for (const k in v.parts) { const p = v.parts[k]; set(p.g.gain, gains[k] ?? 0); const f = (freqs[k] ?? p.f) * sp.dop; set(p.b.frequency, Math.min(f, 16000)); if (p.s.frequency) set(p.s.frequency, f * 0.5); }
  }
  /** Keep one voice per nearby source; fade and free the rest. */
  sync(map, items, max, range, build, drive, quiet) {
    const near = []; for (const it of items) { const sp = this.spatial(it.pos, it.vel); if (sp.d < range) near.push([it, sp]); }
    near.sort((a, b) => a[1].d - b[1].d); near.length = Math.min(near.length, max);
    const keep = new Set();
    for (const [it, sp] of near) { keep.add(it.id); let v = map.get(it.id); if (!v) map.set(it.id, (v = this.makeVoice(build(it)))); const [g, f] = drive(it, sp); if (quiet) for (const k in g) g[k] = 0; this.steer(v, sp, g, f); }
    for (const [id, v] of map) if (!keep.has(id)) { this.dropVoice(v); map.delete(id); }
  }

  // --- every frame -----------------------------------------------------------------------------------------
  update(w, dt, inside, quiet, cam) {
    const c = this.ctx; if (!c) return; const f = w.fm, now = c.currentTime, set = (p, v, tc = 0.08) => p.setTargetAtTime(v, now, tc);
    // listener = camera; its velocity is estimated from movement, ignoring camera cuts
    const L = this.lis, e = cam?.matrixWorld?.elements, px = e ? e[12] : f.pos.x, py = e ? e[13] : f.pos.y, pz = e ? e[14] : f.pos.z;
    if (L.ok && dt > 0) { const vx = (px - L.x) / dt, vy = (py - L.y) / dt, vz = (pz - L.z) / dt; if (Math.hypot(vx, vy, vz) < 1500) { const k = clamp(dt * 8); L.vx += (vx - L.vx) * k; L.vy += (vy - L.vy) * k; L.vz += (vz - L.vz) * k; } }
    Object.assign(L, { x: px, y: py, z: pz, ok: true }); if (e) { const r = Math.hypot(e[0], e[1], e[2]) || 1; L.rx = e[0] / r; L.ry = e[1] / r; L.rz = e[2] / r; }
    set(this.cabin.frequency, inside ? 1900 : 20000, 0.15);
    // hearing fades as the pilot greys out under G
    const P = f.pilot, res = P ? (P.conscious ? P.reserve : 0) : 1; set(this.hear.frequency, quiet ? 20000 : res > 0.5 ? 20000 : 200 + 19800 * (res / 0.5) ** 2.2, 0.3);

    // own engine: heard from the camera when outside, louder behind the nozzle, Doppler shifted on a fly-by
    const r = clamp((f.rpm - 0.25) / 0.75), sp = this.spatial(f.pos, f.vel);
    let near = 1, aft = 1, fore = 1, dop = 1;
    if (!inside) {
      near = clamp(40 / (16 + sp.d)); dop = sp.dop; const q = f.quat, fx = -2 * (q.x * q.z + q.w * q.y), fy = -2 * (q.y * q.z - q.w * q.x), fz = -(1 - 2 * (q.x * q.x + q.y * q.y));
      const behind = -(fx * (L.x - f.pos.x) + fy * (L.y - f.pos.y) + fz * (L.z - f.pos.z)) / sp.d; aft = 0.6 + 0.7 * Math.max(0, behind); fore = 0.6 + 0.9 * Math.max(0, -behind);
    }
    const sick = 1 - Math.min(f.damage.engineL, f.damage.engineR), rough = 1 - sick * 0.6 * Math.random();     // a damaged engine runs rough
    const m = (quiet ? 0 : inside ? 0.85 : 1) * near * rough;
    set(this.rumble.g.gain, m * aft * (0.1 + 0.32 * r + f.ab * 0.55)); set(this.rumble.b.frequency, (110 + 160 * r + f.ab * 120) * dop); set(this.roar.g.gain, m * aft * (0.02 + 0.09 * r * r + f.ab * 0.24)); set(this.roar.b.frequency, 700 * dop);
    set(this.whine.frequency, (300 + r * 720) * dop); set(this.wf.frequency, (1600 + r * 2200) * dop); set(this.wg.gain, m * fore * 0.022 * (0.4 + r));
    // afterburner: crackling roar, and a thump as it lights
    set(this.abRoar.g.gain, m * aft * f.ab * (inside ? 0.25 : 0.42)); set(this.abRoar.b.frequency, (750 + 500 * f.ab) * dop); set(this.abLow.g.gain, m * aft * f.ab * 0.5);
    if (!quiet && f.ab > 0.3 && this.abWas <= 0.3) { const v = inside ? 0.45 : 0.9 * near; this.thump(58, 28, 0.6, v); this.burst(1600, 0.55, v * 0.6, 'lowpass', 90); this.burst(3000, 0.4, v * 0.3, 'bandpass', 900, { buf: this.crackle }); }
    if (!quiet && f.ab < 0.15 && this.abWas >= 0.15) this.burst(500, 0.35, 0.2 * (inside ? 0.5 : near), 'lowpass', 80);
    this.abWas = f.ab;

    // airflow
    const air = !quiet && !f.wow, qn = clamp(f.q / 60000);
    const fog = clamp(this.cloud ?? 0);            // flying through cloud: a softer, wetter rush of air
    set(this.wind.g.gain, (quiet ? 0 : inside ? 0.7 : near) * qn * 0.3 * (1 + fog * 0.6) + (quiet ? 0 : 0.012)); set(this.wind.b.Q, 0.4 + fog * 0.6); set(this.wind.b.frequency, (900 + f.mach * 1700) * dop);
    set(this.canopy.g.gain, !quiet && inside ? qn * 0.05 : 0); set(this.canopy.b.frequency, 2400 + f.mach * 1100);
    const stall = clamp((Math.abs(f.alpha) - 15) / 12) * clamp(f.q / 12000), gBuff = clamp((f.gLoad - 6.5) / 3) * 0.4;
    set(this.buffet.g.gain, air ? (stall + gBuff) * (0.5 + Math.random() * 0.8) * (inside ? 1 : near) : 0, 0.03); set(this.buffet.b.frequency, 50 + Math.random() * 40, 0.03);
    set(this.drag.g.gain, air ? clamp(f.q / 25000) * (0.12 * f.gear + 0.2 * f.airbrake) * (inside ? 0.7 : near) : 0);
    // sonic boom on going supersonic: a felt double thump inside, a sharp double crack outside
    if (!quiet && f.mach >= 1 && !this.supersonic) { this.supersonic = true; this.boom(inside ? 0.35 : 1.1 * Math.max(near, 0.3)); } else if (f.mach < 0.97) this.supersonic = false;

    // undercarriage: hydraulics while moving, a clunk when it locks
    const gearMoving = f.gear > 0 && f.gear < 1, flapMoving = this.flapWas !== null && Math.abs(f.flap - this.flapWas) > 1e-6;
    set(this.hydg.gain, !quiet && (gearMoving || flapMoving) ? (inside ? 0.03 : 0.012 * near) * (gearMoving ? 1 : 0.6) : 0, 0.05); set(this.hyd.frequency, gearMoving ? 190 : 260);
    if (!quiet && this.gearWas !== null) {
      if (this.gearWas === 0 && f.gear > 0 || this.gearWas === 1 && f.gear < 1) this.thump(120, 70, 0.1, 0.25);           // uplock / downlock release
      if (this.gearWas > 0 && this.gearWas < 1 && (f.gear === 0 || f.gear === 1)) { this.thump(95, 45, 0.18, 0.6); this.burst(900, 0.15, 0.35, 'bandpass', 300, { q: 1.5 }); }
    }
    this.gearWas = f.gear; this.flapWas = f.flap;
    // tyres on the runway: roar with speed, a thud at each slab joint, squeal under hard braking
    const V = f.vel.length(), roll = !quiet && f.wow && V > 1;
    set(this.tyre.g.gain, roll ? clamp(V / 80) * 0.35 * (inside ? 1 : near) : 0); set(this.tyre.b.frequency, 90 + V * 1.4);
    set(this.sqg.gain, roll && f.controls.brake && V > 8 ? 0.012 + 0.01 * Math.random() : 0, 0.04); set(this.squeal.frequency, 1800 + Math.random() * 120, 0.04);
    if (roll) { this.seam += V * dt; if (this.seam > 20 && V > 6) { this.seam = 0; this.thump(70, 45, 0.07, clamp(V / 90) * 0.16 * (inside ? 1 : near)); } }

    // gun
    this.gunT -= dt; const firing = !quiet && this.gunT > 0; set(this.gunGate.gain, firing ? (inside ? 0.5 : 0.8 * near) : 0, 0.01); set(this.gunBody.gain, firing ? 0.25 : 0, 0.01);

    // breathing through the mask in the cockpit; short hard strains under high G
    this.breathT -= dt;
    if (!quiet && inside && P?.conscious && this.breathT <= 0) {
      const g = f.gLoad;
      if (g > 4.5) { const strain = this.breathStep++ % 2 === 0; this.breathe(strain ? 'strain' : 'in', 0.05); this.breathT = strain ? 0.45 : clamp(2.6 - (g - 4.5) * 0.3, 1.1, 2.6); }
      else { const inhale = this.breathStep++ % 2 === 0; this.breathe(inhale ? 'in' : 'out', 0.016 + clamp((g - 1) / 4) * 0.02); this.breathT = inhale ? 1.4 : 2.4 - clamp((g - 1) / 4) * 0.9; }
    }

    // missiles: motor roar and crackle while burning, airflow hiss while coasting, all Doppler shifted
    this.sync(this.mv, w.missiles, MAX_MISSILE_VOICES, MISSILE_RANGE, () => ({ roar: ['noise', 'lowpass', 1300, 0.8], crack: ['crackle', 'bandpass', 1900, 0.8], hiss: ['noise', 'bandpass', 3800, 1.3] }), (m, s) => {
      const boost = m.t < m.type.boost[1], att = 60 / (60 + s.d), spd = clamp(m.vel.length() / 700), start = clamp(m.t / 0.08);
      return [{ roar: att * start * (boost ? 1.3 : m.burning ? 0.55 : 0), crack: att * start * (boost ? 0.7 : m.burning ? 0.3 : 0), hiss: att * spd * (m.burning ? 0.25 : 0.4) }, { roar: boost ? 1300 : 800, crack: boost ? 1900 : 1200, hiss: 2600 + spd * 2400 }];
    }, quiet);
    // other aircraft: engine roar and turbine whine, afterburner crackle
    this.sync(this.jv, w.jets.filter(j => !j.gone), MAX_JET_VOICES, JET_RANGE, () => ({ roar: ['noise', 'lowpass', 420, 0.7], whine: ['saw', 'bandpass', 2400, 2.5], ab: ['crackle', 'bandpass', 900, 0.7] }), (j, s) => {
      // the VVIP 777's two big fans: a deep, heavy rumble with a strong fan buzz; Netra's turboprop-sized jets are quieter
      const att = 110 / (110 + s.d), vip = j.type === 'vip', big = vip ? 1.7 : j.type === 'netra' ? 0.7 : 1, ab = j.afterburner ? 1 : 0, burning = j.dying > 0;
      return [{ roar: att * big * (0.45 + 0.4 * ab) * (burning ? 0.6 : 1), whine: att * (vip ? 0.16 : big * 0.05), ab: att * ab * 0.5 + (burning ? att * 0.4 : 0) }, { roar: vip ? 300 : 420 + ab * 200, whine: vip ? 1700 : 2400, ab: 900 }];
    }, quiet);

    // cockpit tones: RWR, missile growl, stall
    const lvl = quiet ? 0 : Math.max(0, ...w.sensors.rwr.map(x => x.level)); this.beepT -= dt; let tone = 0, fr = 0; if (lvl === 3) { tone = 0.035; fr = Math.floor(w.time * 14) % 2 ? 1500 : 1900; } else if (lvl === 2 && this.beepT <= 0) { this.beepT = 0.55; this.beep(1500, 0.07, 0.05, 'square'); } else if (lvl === 1 && this.beepT <= 0) { this.beepT = 2.4; this.beep(1150, 0.06, 0.04, 'square'); }
    if (!quiet && !tone && w.weapon === w.fm.arms.wvr && w.sensors.target && !w.launchCheck()) { tone = 0.022; fr = w.dlz?.noEscape ? 1050 : 640; } if (!quiet && w.warnings.on.STALL) { tone = 0.05; fr = Math.floor(w.time * 7) % 2 ? 420 : 340; } set(this.tg.gain, tone); if (fr) this.tone.frequency.setValueAtTime(fr, now);
  }
  silence() { try { speechSynthesis?.cancel(); } catch {} }
}
