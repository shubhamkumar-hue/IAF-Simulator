import { clamp } from '../core/math.js';

/** Everything is synthesised: engine, wind, tones, and radio voices through the browser's speech engine. */
export class Audio {
  constructor() { this.vol = 0.7; this.voice = true; this.ctx = null; this.say = []; this.beepT = 0; }
  start() {
    if (this.ctx) { this.ctx.resume?.(); return; } const C = window.AudioContext ?? window.webkitAudioContext; if (!C) return; const c = (this.ctx = new C()); this.out = c.createGain(); this.out.gain.value = this.vol; const comp = c.createDynamicsCompressor(); this.out.connect(comp).connect(c.destination);
    const n = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), d = n.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; this.noise = n;
    const loop = (type, f, q) => { const s = c.createBufferSource(); s.buffer = n; s.loop = true; const b = c.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; const g = c.createGain(); g.gain.value = 0; s.connect(b).connect(g).connect(this.out); s.start(); return { b, g }; };
    this.rumble = loop('lowpass', 160, 0.6); this.roar = loop('bandpass', 700, 0.5); this.wind = loop('bandpass', 1800, 0.4); this.whine = c.createOscillator(); this.whine.type = 'sawtooth'; this.wg = c.createGain(); this.wg.gain.value = 0; const wf = c.createBiquadFilter(); wf.type = 'bandpass'; wf.frequency.value = 2400; wf.Q.value = 2; this.whine.connect(wf).connect(this.wg).connect(this.out); this.whine.start(); this.wf = wf;
    this.tone = c.createOscillator(); this.tone.type = 'square'; this.tg = c.createGain(); this.tg.gain.value = 0; this.tone.connect(this.tg).connect(this.out); this.tone.start(); this.voices = () => speechSynthesis?.getVoices() ?? []; try { this.voices(); } catch { this.voice = false; }
  }
  setVol(v) { this.vol = v; if (this.out) this.out.gain.value = v; }
  beep(f, dur = 0.09, vol = 0.12, type = 'sine', delay = 0, f2 = f) { const c = this.ctx; if (!c) return; const o = c.createOscillator(), g = c.createGain(), t = c.currentTime + delay; o.type = type; o.frequency.setValueAtTime(f, t); o.frequency.linearRampToValueAtTime(f2, t + dur); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.008); g.gain.setValueAtTime(vol, t + dur - 0.02); g.gain.linearRampToValueAtTime(0, t + dur); o.connect(g).connect(this.out); o.start(t); o.stop(t + dur + 0.02); }
  burst(f, dur, vol, type = 'lowpass', f2 = f) { const c = this.ctx; if (!c) return; const s = c.createBufferSource(); s.buffer = this.noise; const b = c.createBiquadFilter(); b.type = type; b.frequency.setValueAtTime(f, c.currentTime); b.frequency.exponentialRampToValueAtTime(f2, c.currentTime + dur); const g = c.createGain(); g.gain.setValueAtTime(vol, c.currentTime); g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + dur); s.connect(b).connect(g).connect(this.out); s.start(0, Math.random()); s.stop(c.currentTime + dur); }
  bind(bus, isPlayer) {
    bus.on('launch', ({ missile }) => { if (isPlayer(missile.shooter)) this.burst(1800, 1.6, 0.8, 'lowpass', 180); }).on('detonate', () => this.burst(300, 1.4, 0.5, 'lowpass', 50)).on('gun', ({ shooter }) => { if (isPlayer(shooter)) this.burst(900, 0.05, 0.5); }).on('playerHit', () => { this.burst(500, 1.2, 1, 'lowpass', 60); })
      .on('playerCM', () => this.burst(2600, 0.16, 0.25, 'bandpass')).on('touchdown', () => this.burst(1400, 0.4, 0.4, 'bandpass', 600)).on('noShot', () => this.beep(220, 0.14, 0.12, 'square')).on('newTrack', () => this.beep(1250, 0.05, 0.04)).on('weapon', () => this.beep(700, 0.04, 0.06)).on('playerDown', () => this.burst(400, 2.5, 1, 'lowpass', 40)).on('ap', ({ on }) => { this.beep(on ? 620 : 820, 0.09, 0.1); this.beep(on ? 820 : 520, 0.12, 0.1, 'sine', 0.1); })
      .on('warn', ({ key, level }) => { if (level === 'warning') this.beep(900, 0.12, 0.13, 'square'); else { this.beep(660, 0.14, 0.12); this.beep(660, 0.14, 0.12, 'sine', 0.22); } const s = { 'PULL UP': 'Pull up! Pull up!', STALL: 'Stall. Stall.', BINGO: 'Bingo fuel.', 'FUEL LOW': 'Fuel low.', 'OVER G': 'Over G.', GEAR: 'Landing gear.', MISSILE: 'Missile. Missile.', 'L ENG': 'Left engine.', 'R ENG': 'Right engine.', HYD: 'Flight controls.', OVERSPEED: 'Overspeed.' }[key]; if (s) this.speak(s, 'Betty', key === 'PULL UP' || key === 'MISSILE'); })
      .on('radio', m => { this.burst(3200, 0.07, 0.12, 'bandpass'); this.speak(m.say, m.from); });
  }
  speak(text, who, urgent) {
    if (!this.voice || !window.speechSynthesis || !this.ctx) return; try {
      const s = speechSynthesis, u = new SpeechSynthesisUtterance(text.replace(/niner/g, 'niner')), v = this.voices().filter(x => /^en/i.test(x.lang)), ind = v.filter(x => /IN/i.test(x.lang.slice(3))), pool = ind.length ? ind : v; if (!pool.length && v.length) return;
      const slot = { Netra: [0, 1.06, 1.16], 'Leh Tower': [1, 0.92, 1.1], 'Vajra Two': [2, 0.84, 1.18], 'Vajra One': [1, 0.98, 1.2], Guard: [0, 0.8, 1.05], Betty: [0, 1.3, 1.15] }[who] ?? [0, 1, 1.1]; u.voice = pool[slot[0] % pool.length] ?? null; u.pitch = slot[1]; u.rate = slot[2]; u.volume = clamp(this.vol * 1.2); if (urgent) s.cancel(); if (who === 'Betty' && s.speaking && !urgent) return; s.speak(u); } catch { this.voice = false; }
  }
  get speaking() { return this.voice && !!window.speechSynthesis?.speaking; }
  update(w, dt, inside, quiet) {
    const c = this.ctx; if (!c) return; const f = w.fm, set = (p, v) => p.setTargetAtTime(v, c.currentTime, 0.08), m = quiet ? 0 : inside ? 0.55 : 1, r = clamp((f.rpm - 0.25) / 0.75);
    set(this.rumble.g.gain, m * (0.1 + 0.32 * r + f.ab * 0.55)); set(this.rumble.b.frequency, 110 + 160 * r + f.ab * 120); set(this.roar.g.gain, m * (0.02 + 0.09 * r * r + f.ab * 0.24)); set(this.wind.g.gain, m * clamp(f.q / 60000) * 0.3); set(this.wind.b.frequency, 900 + f.mach * 1700); set(this.whine.frequency, 300 + r * 720); set(this.wf.frequency, 1600 + r * 2200); set(this.wg.gain, m * 0.022 * (0.4 + r));
    const lvl = quiet ? 0 : Math.max(0, ...w.sensors.rwr.map(x => x.level)); this.beepT -= dt; let tone = 0, fr = 0; if (lvl === 3) { tone = 0.035; fr = Math.floor(w.time * 14) % 2 ? 1500 : 1900; } else if (lvl === 2 && this.beepT <= 0) { this.beepT = 0.55; this.beep(1500, 0.07, 0.05, 'square'); } else if (lvl === 1 && this.beepT <= 0) { this.beepT = 2.4; this.beep(1150, 0.06, 0.04, 'square'); }
    if (!quiet && !tone && w.weapon === w.fm.arms.wvr && w.sensors.target && !w.launchCheck()) { tone = 0.022; fr = w.dlz?.noEscape ? 1050 : 640; } if (!quiet && w.warnings.on.STALL) { tone = 0.05; fr = Math.floor(w.time * 7) % 2 ? 420 : 340; } set(this.tg.gain, tone); if (fr) this.tone.frequency.setValueAtTime(fr, c.currentTime);
  }
  silence() { try { speechSynthesis?.cancel(); } catch {} }
}
