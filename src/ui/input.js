import { clamp, lag } from '../core/math.js';

export const BINDINGS = [
  ['Fly', [['↓ / ↑', 'Pull / push'], ['← / →', 'Roll'], ['A / D', 'Rudder, nose wheel'], ['W / S', 'Throttle up / down, past 80% is afterburner'], ['B', 'Wheel brakes and airbrake (hold)'], ['G', 'Landing gear'], ['F', 'Flaps manual'], ['Shift', 'Fine control (hold)'], ['U', 'Autopilot follows the cue, and lands'], ['M', 'Mouse stick on / off']]],
  ['Fight', [['T', 'Next target'], ['L', 'Single-target lock'], ['X', 'Next weapon'], ['Space', 'Fire'], ['C', 'Chaff and flare'], ['R', 'Radar range'], ['K', 'Padlock target'], ['I', 'Jettison tanks']]],
  ['Talk', [['Q', 'Talk on the radio (voice): “Two, engage”, “cover me”, “rejoin”, “status”, “picture”, “request landing”'], ['H', 'Bogey dope'], ['J', 'Two, engage'], ['E', 'Two, cover me'], ['N', 'Two, rejoin'], ['Z', 'Two, say status'], ['Y', 'Request landing'], ['Enter', 'Acknowledge caution']]],
  ['Scramble', [['Enter', 'Skip the run to the jet, then start the engine'], ['W', 'Throttle up once the engine is at idle'], ['B', 'Release the parking brake and roll'], ['Tab', 'Skip the run and the start (engine at idle, brakes on); in the air, skip the transit to the target']]],
  ['View', [['1–8', 'HUD, MFDs, chase, wingtip, weapon, pod, fly-by, map'], ['O', 'Outside view window in the cockpit'], ['V', 'Next view'], ['Drag / wheel', 'Look / zoom'], [', / .', 'Time ×1 to ×8'], ['P', 'Pause']]],
];
const ONCE = { KeyG: 'gear', KeyF: 'flap', KeyT: 'target', KeyL: 'lock', KeyX: 'weapon', KeyC: 'cm', KeyR: 'range', KeyK: 'padlock', KeyI: 'jettison', KeyH: 'dope', KeyJ: 'engage', KeyE: 'cover', KeyN: 'rejoin', KeyZ: 'status', KeyQ: 'talk', KeyO: 'pip', KeyY: 'landing', KeyV: 'view', KeyP: 'pause', Escape: 'pause', KeyU: 'ap', KeyM: 'mouse', Enter: 'ack', Comma: 'slower', Period: 'faster', Tab: 'skip' };

/** Keyboard, mouse, gamepad and touch merged into one control state plus one-shot actions. */
export class Input {
  constructor(el, act) {
    this.k = new Set(); this.act = act; this.pitch = this.roll = this.yaw = 0; this.mouse = false; this.mx = this.my = 0; this.touch = { p: 0, r: 0, on: false, brake: false, fire: false }; this.thr = 0; this.pad = []; this.enabled = false;
    addEventListener('keydown', e => { if (e.target.closest?.('input,select,textarea')) return; if (!this.enabled) return; if (e.metaKey || e.ctrlKey || e.altKey) return; if (/^(Arrow|Space|Tab)/.test(e.code) || (e.code === 'Enter')) e.preventDefault(); if (e.repeat) return; this.k.add(e.code); if (ONCE[e.code]) act(ONCE[e.code]); else if (/^Digit[1-8]$/.test(e.code)) act('view' + e.code[5]); else if (e.code === 'Space') act('fire'); });
    addEventListener('keyup', e => this.k.delete(e.code)); addEventListener('blur', () => this.k.clear());
    let drag = null; el.addEventListener('pointerdown', e => { if (e.button > 0) return; el.setPointerCapture(e.pointerId); drag = { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY }; act('look', true); });
    el.addEventListener('pointermove', e => { const r = el.getBoundingClientRect(); this.mx = clamp((e.clientX - r.left - r.width / 2) / (r.height * 0.33), -1, 1); this.my = clamp((e.clientY - r.top - r.height / 2) / (r.height * 0.33), -1, 1); if (drag) { act('drag', [e.clientX - drag.x, e.clientY - drag.y]); drag.x = e.clientX; drag.y = e.clientY; } });
    const end = e => { if (!drag) return; const r = el.getBoundingClientRect(); if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 5) act('click', [e.clientX - r.left, e.clientY - r.top]); drag = null; act('look', false); }; el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
    el.addEventListener('wheel', e => { e.preventDefault(); act('zoom', Math.sign(e.deltaY) * 100); }, { passive: false });
  }
  /** Writes the flight controls. Returns true while the pilot is touching the stick. */
  apply(c, dt, wow) {
    const k = this.k, has = (a, b) => (k.has(a) ? 1 : 0) - (k.has(b) ? 1 : 0), fine = k.has('ShiftLeft') || k.has('ShiftRight') ? 0.35 : 1; let p = has('ArrowDown', 'ArrowUp') * fine, r = has('ArrowRight', 'ArrowLeft') * fine, y = has('KeyD', 'KeyA') * fine, direct = false, brake = k.has('KeyB') || this.touch.brake, th = has('KeyW', 'KeyS');
    const curve = v => Math.sign(v) * Math.max(0, Math.abs(v) - 0.07) ** 1.6 * 1.12;
    if (this.mouse && !p && !r) { p = curve(this.my); r = curve(this.mx); direct = true; } if (this.touch.on) { p = curve(this.touch.p); r = curve(this.touch.r); direct = true; }
    const g = [...(navigator.getGamepads?.() ?? [])].find(Boolean);
    if (g) { const d = v => (Math.abs(v) < 0.1 ? 0 : Math.sign(v) * ((Math.abs(v) - 0.1) / 0.9) ** 1.5); const gr = d(g.axes[0] ?? 0), gp = d(g.axes[1] ?? 0), gy = d(g.axes[2] ?? 0); if (gr || gp) { p = gp; r = gr; direct = true; } if (gy) y = gy; th += (g.buttons[7]?.value ?? 0) - (g.buttons[6]?.value ?? 0); brake ||= g.buttons[4]?.pressed; this.padFire = g.buttons[0]?.pressed; [['fire', 0], ['weapon', 1], ['target', 2], ['cm', 3], ['ap', 5], ['view', 9], ['gear', 12], ['landing', 13], ['dope', 14], ['lock', 15]].forEach(([a, i]) => { const on = !!g.buttons[i]?.pressed; if (on && !this.pad[i]) this.act(a); this.pad[i] = on; }); }
    this.pitch = lag(this.pitch, p, direct ? 0.04 : p ? 0.28 : 0.1, dt); this.roll = lag(this.roll, r, direct ? 0.04 : r ? 0.2 : 0.08, dt); this.yaw = lag(this.yaw, y, 0.18, dt);
    const flying = Math.abs(p) + Math.abs(r) > 0.12; this.active = flying || Math.abs(y) > 0.1;
    if (th) { const s = c.throttle; c.throttle = clamp(s + th * dt * 0.45); if ((s - 0.8) * (c.throttle - 0.8) < 0) this.act('detent'); this.thrTouched = true; } else this.thrTouched = false;
    this.brake = brake; return flying;
  }
  get firing() { return this.k.has('Space') || this.touch.fire || this.padFire; }
}
