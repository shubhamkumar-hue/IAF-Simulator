import * as THREE from '../core/three.js';
import { DEG, KT, FT, NM, clamp, wrapPi, pad3, wrap360, headingOf } from '../core/math.js';
import { GUN, WEAPONS } from '../data/weapons.js';

const v = new THREE.Vector3(), u = new THREE.Vector3(), nose = new THREE.Vector3();
const G = '#5dffa6', R = '#ff5646', A = '#ffb03a', B = '#7cc8ff', W = '#f2f7f5';

/** Conformal symbology on a 2D overlay. Directions are projected through the live camera, so every symbol sits on the world. */
export class Hud {
  constructor(canvas) { this.c = canvas; this.g = canvas.getContext('2d'); this.msg = null; }
  size(w, h, dpr) { this.w = w; this.h = h; this.c.width = w * dpr; this.c.height = h * dpr; this.dpr = dpr; }
  proj(dir) { v.copy(dir).applyQuaternion(this.inv); if (v.z > -0.02) { const l = Math.hypot(v.x, v.y) || 1; return [this.w / 2 + v.x / l * 1e4, this.h / 2 - v.y / l * 1e4, false]; } return [this.w / 2 + v.x / -v.z * this.f, this.h / 2 - v.y / -v.z * this.f, true]; }
  at(p) { return this.proj(u.copy(p).sub(this.cam.position).normalize()); }
  dir(h, p, o = new THREE.Vector3()) { const c = Math.cos(p * DEG); return o.set(Math.sin(h * DEG) * c, Math.sin(p * DEG), -Math.cos(h * DEG) * c); }
  t(s, x, y, al = 'left', n = 1, b = '') { const g = this.g; g.font = `${b} ${this.fs * n}px "B612 Mono", Menlo, Consolas, monospace`; g.textAlign = al; g.textBaseline = 'middle'; g.fillText(s, x, y); }
  line(...p) { const g = this.g; g.beginPath(); g.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]); g.stroke(); }
  col(c) { this.g.strokeStyle = this.g.fillStyle = c; }

  draw(world, cam, mode, opt) {
    const g = this.g; g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); g.clearRect(0, 0, this.w, this.h); if (mode === 'map' || mode === 'scene' || opt.hidden) return;
    this.cam = cam; this.inv = cam.quaternion.clone().conjugate(); this.f = this.h / 2 / Math.tan(cam.fov * DEG / 2); this.fs = clamp(Math.min(this.h, this.w * 1.3) / 52, 11, 17); g.lineWidth = 2; g.lineJoin = 'round'; g.shadowColor = 'rgba(0,14,8,.95)'; g.shadowBlur = 0; g.shadowOffsetX = g.shadowOffsetY = this.dpr;   // a hard shadow: blurred canvas shadows cost more than the whole 3D scene
    const f = world.fm; nose.set(0, 0, -1).applyQuaternion(f.quat); this.col(G);
    if (mode === 'cockpit') { const n = this.proj(nose), off = Math.acos(clamp(nose.dot(u.set(0, 0, -1).applyQuaternion(cam.quaternion)), -1, 1)) / DEG; this.ladder(f, n); if (off < 21) this.hud(world, n); else this.hmd(world); this.targets(world, true); this.guidance(world); this.alerts(world); }
    else if (mode === 'pod') this.podView(world);
    else if (mode === 'mfd') this.alerts(world, true);
    else { this.targets(world, false); if (mode !== 'weapon') this.guidance(world); this.strip(world, opt); this.alerts(world); if (mode === 'weapon') this.t(opt.riding ? 'WEAPON CAMERA' : 'STATION CAMERA: FIRE A MISSILE TO RIDE IT', this.w / 2, 66 + this.fs, 'center'); }
  }
  ladder(f, n) {   // rungs stop short of the heading tape
    const g = this.g, ppd = this.f * Math.tan(DEG), lim = 13 * ppd; g.save(); g.beginPath(); g.rect(n[0] - lim, n[1] - 6.6 * ppd, lim * 2, lim + 6.6 * ppd); g.clip();
    const h = f.vel.length() > 15 && !f.wow ? headingOf(f.vel) : f.heading, d = new THREE.Vector3();
    for (let p = -85; p <= 85; p += 5) {
      if (Math.abs(p - f.pitch) > 18) continue; const wd = p === 0 ? 9 : 4.4, gap = p === 0 ? 1.7 : 1.7, k = 1 / Math.max(Math.cos(p * DEG), 0.2);
      if (p < 0) g.setLineDash([7, 5]);
      for (const s of [-1, 1]) { const a = this.proj(this.dir(h + s * gap * k, p, d)), b = this.proj(this.dir(h + s * wd * k, p, d)); if (!a[2] || !b[2]) continue; this.line(a[0], a[1], b[0], b[1]); if (p) { const e = this.proj(this.dir(h + s * wd * k, p - Math.sign(p) * 0.7, d)); g.setLineDash([]); this.line(b[0], b[1], e[0], e[1]); if (p < 0) g.setLineDash([7, 5]); const x = this.proj(this.dir(h + s * (wd + 0.9) * k, p, d)); this.t(Math.abs(p), x[0], x[1], 'center', 0.85); } }
      g.setLineDash([]);
    }
    g.restore();
  }
  fpv(f) { if (f.vel.length() < 25) return; const [x, y, ok] = this.proj(u.copy(f.vel).normalize()); if (!ok) return; const r = this.fs * 0.55, g = this.g; g.beginPath(); g.arc(x, y, r, 0, 7); g.stroke(); this.line(x - r, y, x - r * 2.6, y); this.line(x + r, y, x + r * 2.6, y); this.line(x, y - r, x, y - r * 2); return [x, y]; }
  box(s, x, y, al, wd) { const h = this.fs * 1.55, x0 = al === 'right' ? x - wd : x; this.g.strokeRect(x0, y - h / 2, wd, h); this.t(s, al === 'right' ? x - 6 : x0 + wd - 6, y + 1, 'right', 1.12, 'bold'); }
  hud(w, n) {
    const g = this.g, f = w.fm, fs = this.fs, ppd = this.f * Math.tan(DEG), sx = clamp(11 * ppd, 120, this.w * 0.4), cx = n[0], cy = n[1] + 1.5 * ppd, L = cx - sx, Rr = cx + sx;
    const kt = f.cas / KT, alt = f.pos.y / FT; this.line(cx - 12, n[1], cx - 5, n[1], cx, n[1] + 6, cx + 5, n[1], cx + 12, n[1]);
    this.box(Math.round(kt), L, cy, 'left', fs * 3.6); this.box(Math.round(alt / 10) * 10, Rr, cy, 'right', fs * 4.7);
    this.t('M ' + f.mach.toFixed(2), L, cy + fs * 2.2); this.t('G ' + f.gLoad.toFixed(1), L, cy + fs * 3.5); this.t('α ' + f.alpha.toFixed(0), L, cy + fs * 4.8); this.t((f.controls.throttle > 0.82 ? 'AB ' + Math.round((f.controls.throttle - 0.8) * 500) : 'THR ' + Math.round(f.controls.throttle * 125)), L, cy + fs * 6.1);
    this.t((f.vs >= 0 ? '+' : '') + Math.round(f.vs * 196.85 / 100) * 100, Rr, cy - fs * 2.1, 'right', 0.9); if (f.agl < 1500) this.t('R ' + Math.round(f.agl / FT), Rr, cy + fs * 2.2, 'right');
    // heading tape
    const ty = cy - 11 * ppd < 30 ? 30 : cy - 11 * ppd, kx = ppd * 0.55; g.save(); g.beginPath(); g.rect(cx - 9 * ppd, ty - fs * 2, 18 * ppd, fs * 5); g.clip();
    for (let h = Math.ceil((f.heading - 18) / 5) * 5; h <= f.heading + 18; h += 5) { const x = cx + (h - f.heading) * kx; this.line(x, ty, x, ty + (h % 10 ? 4 : 8)); if (h % 10 === 0) this.t(String(wrap360(h) / 10).padStart(2, '0'), x, ty - fs * 0.7, 'center', 0.85); }
    const s = w.mission?.steer; if (s?.label) { const d = clamp(wrapPi((s.brg - f.heading) * DEG) / DEG, -15.5, 15.5), x = cx + d * kx; g.beginPath(); g.moveTo(x, ty + 9); g.lineTo(x + 6, ty + 18); g.lineTo(x - 6, ty + 18); g.fill(); } g.restore();
    this.t(pad3(f.heading), cx, ty + fs * 2.1, 'center', 1, 'bold');
    this.fpv(f); this.weapon(w, cx, cy, Rr, fs, ppd);
    if (s?.label) this.t(`${s.label} ${(s.dist / NM).toFixed(1)}`, Rr, cy + fs * 6.1, 'right'); if (f.gearDown) this.t(f.gear > 0.95 ? 'GEAR' : 'GEAR..', Rr, cy + fs * 4.8, 'right'); if (f.controls.airbrake > 0.1 || f.controls.brake > 0.1) this.t('BRK', Rr, cy + fs * 3.5, 'right');
    this.ilsBars(w, cx, cy, ppd);
  }
  weapon(w, cx, cy, Rr, fs, ppd) {
    const g = this.g, f = w.fm, t = w.sensors.target, z = w.dlz, k = w.weapon; if (f.wow) return;
    this.t(`${k === 'gun' ? 'GUN' : WEAPONS[k].short} ${k === 'gun' ? w.gunRounds : f.stores[k] ?? 0}`, cx - clamp(11 * ppd, 120, this.w * 0.4), cy + fs * 7.8);
    if (z && t) {                                                             // dynamic launch zone scale
      const x = Rr + fs * 1.6, h = 9 * ppd, y0 = cy + h / 2, top = Math.max(z.rMax * 1.3, 8000), y = r => y0 - h * clamp(r / top); if (x + 60 < this.w) {
        this.line(x, y0, x, y0 - h); for (const [r, l] of [[z.rMax, 'MAX'], [z.rNe, 'NE'], [z.rMin, 'MIN']]) { this.line(x, y(r), x + 9, y(r)); if (l !== 'MIN' || z.rNe > z.rMin) this.t(l, x + 13, y(r), 'left', 0.72); }
        g.fillStyle = 'rgba(84,255,159,.25)'; g.fillRect(x + 1, y(z.rNe), 7, Math.max(0, y(z.rMin) - y(z.rNe))); this.col(G); const yr = y(z.range); g.beginPath(); g.moveTo(x - 1, yr); g.lineTo(x - 11, yr - 6); g.lineTo(x - 11, yr + 6); g.fill(); this.t((z.range / NM).toFixed(1), x - 15, yr, 'right', 0.9);
      }
      g.beginPath(); g.arc(cx, cy, 5 * ppd, 0, 7); g.globalAlpha = 0.55; g.stroke(); g.globalAlpha = 1; const why = w.launchCheck(), ok = !why && w.roe === 'free' && t.iff === 'hostile';
      if (ok && z.noEscape) { if (Math.floor(w.time * 5) % 2) this.t('SHOOT', cx, cy + 6.4 * ppd, 'center', 1.7, 'bold'); } else if (ok && z.inZone) this.t('IN RANGE', cx, cy + 6.4 * ppd, 'center', 1.2); else if (why && why !== 'NO TARGET') this.t(why, cx, cy + 6.4 * ppd, 'center', 1); else if (!ok) this.t('HOLD FIRE', cx, cy + 6.4 * ppd, 'center', 1.1);
      if (z.tof) this.t('TOF ' + z.tof.toFixed(0), cx, cy + 7.7 * ppd, 'center', 0.85);
    }
    if (k === 'gun' && t) {                                                    // lead-computing sight: lay the pipper on the target
      const Rn = t.pos.distanceTo(f.pos), tf = Rn / (GUN.muzzle * 0.93); if (Rn < 2600) { const p = new THREE.Vector3().copy(nose).multiplyScalar(GUN.muzzle * 0.93).add(f.vel).sub(t.vel).multiplyScalar(tf); p.y -= 4.9 * tf * tf; const [x, y, ok] = this.proj(p.normalize()); if (ok) { g.beginPath(); g.arc(x, y, fs * 1.5, 0, 7); g.stroke(); g.beginPath(); g.arc(x, y, 2, 0, 7); g.fill(); } if (Rn < 900) this.t('IN RANGE', cx, cy + 6 * ppd, 'center', 1.2, 'bold'); }
    }
    const m = w.missiles.find(x => x.shooter === w.playerEnt && x.target); if (m) this.t(m.active ? 'ACTIVE' : `T-ACT ${Math.max(0, (m.range - m.type.seekerRange) / Math.max(300, m.vel.length() + 250)).toFixed(0)}`, cx, cy + 8.9 * ppd, 'center', 0.95);
  }
  ilsBars(w, cx, cy, ppd) {
    const r = w.ilsRead, m = w.mission; if (m?.phase !== 'rtb' || !r.valid || r.d > 26000) return; const g = this.g, y = cy - 7.2 * ppd, k = 3.4 * ppd;
    this.t(`ILS 07  CRS ${pad3(r.course)}  D${(r.d / NM).toFixed(1)}`, cx, y + this.fs * 1.4, 'center', 0.9); this.line(cx - k, y, cx + k, y); for (const i of [-1, -0.5, 0, 0.5, 1]) this.line(cx + i * k, y - 3, cx + i * k, y + 3); const lx = cx - clamp(r.locDeg / 2.5, -1, 1) * k; g.fillRect(lx - 3, y - 8, 6, 16);
    const gx = cx + 7.4 * ppd; this.line(gx, cy - k, gx, cy + k); for (const i of [-1, -0.5, 0, 0.5, 1]) this.line(gx - 3, cy + i * k, gx + 3, cy + i * k); const gy = cy + clamp(r.gsDeg / 1.2, -1, 1) * k; g.fillRect(gx - 8, gy - 3, 16, 6);
  }
  hmd(w) {
    const f = w.fm, cx = this.w / 2, cy = this.h / 2, fs = this.fs; this.line(cx - 10, cy, cx - 3, cy); this.line(cx + 3, cy, cx + 10, cy); this.line(cx, cy - 10, cx, cy - 3); this.line(cx, cy + 3, cx, cy + 10);
    this.t(Math.round(f.cas / KT), cx - fs * 11, cy, 'right', 1.15); this.t(Math.round(f.pos.y / FT / 10) * 10, cx + fs * 11, cy, 'left', 1.15); this.t('G ' + f.gLoad.toFixed(1), cx - fs * 11, cy + fs * 1.6, 'right'); this.t('α ' + f.alpha.toFixed(0), cx - fs * 11, cy + fs * 3, 'right'); this.t(pad3(headingOf(u.set(0, 0, -1).applyQuaternion(this.cam.quaternion))), cx, cy - fs * 9, 'center', 1.1); const why = w.launchCheck(); if (w.sensors.target && w.weapon !== 'gun') this.t(why ?? (w.roe === 'free' ? 'IN PARAMETERS' : 'HOLD FIRE'), cx, cy + fs * 8, 'center');
  }
  targets(w, mono) {
    const g = this.g, f = w.fm;
    for (const t of w.sensors.tracks.values()) {
      const [x, y, ok] = this.at(t.pos), sel = t.id === w.sensors.sel, R0 = t.pos.distanceTo(f.pos), c = mono ? G : t.iff === 'friend' ? B : t.iff === 'hostile' ? R : A; this.col(c); if (!sel && R0 > 120000) continue;
      const on = ok && x > 10 && x < this.w - 10 && y > 10 && y < this.h - 10, s = sel ? this.fs * 1.05 : this.fs * 0.6;
      if (on) { if (t.iff === 'friend') { g.beginPath(); g.arc(x, y, s * 0.8, 0, 7); g.stroke(); if (R0 < 40000) this.t(t.ent.callsign, x, y - s - 9, 'center', 0.72); } else { if (!t.own) g.setLineDash([4, 3]); g.strokeRect(x - s, y - s, s * 2, s * 2); g.setLineDash([]); if (w.sensors.stt && sel) this.line(x, y - s - 5, x + 5, y - s, x, y - s + 5, x - 5, y - s, x, y - s - 5); if (sel || !mono) this.t(`${(R0 / NM).toFixed(1)} ${Math.round(t.pos.y / FT / 1000)}K`, x, y + s + this.fs * 0.9, 'center', 0.85); if (sel) this.t(t.iff === 'hostile' ? 'HOSTILE' : 'UNKNOWN', x, y - s - this.fs * 0.8, 'center', 0.75); } }
      else if (sel) { const a = Math.atan2(y - this.h / 2, x - this.w / 2), r = Math.min(this.w, this.h) * 0.3, px = this.w / 2 + Math.cos(a) * r, py = this.h / 2 + Math.sin(a) * r; g.save(); g.translate(px, py); g.rotate(a); g.beginPath(); g.moveTo(14, 0); g.lineTo(-6, 8); g.lineTo(-6, -8); g.fill(); g.restore(); this.t((R0 / NM).toFixed(1), px - Math.cos(a) * 26, py - Math.sin(a) * 20, 'center', 0.85); }
    }
    this.ground(w);
    for (const m of w.missiles) { if (m.target !== w.playerEnt) continue; const [x, y, ok] = this.at(m.pos); if (!ok) continue; this.col(R); this.line(x - 7, y - 7, x + 7, y + 7); this.line(x + 7, y - 7, x - 7, y + 7); }
    this.col(G);
  }
  /** Known ground targets: small squares on the terrain, the selected one boxed with the release cue for the bomb or missile. */
  ground(w) {
    const g = this.g, f = w.fm, sel = w.gtarget, ag = WEAPONS[w.weapon]?.ground; if (!w.ground.length) return;
    for (const t of w.ground) {
      if (!t.known) continue; const R0 = t.pos.distanceTo(f.pos); if (R0 > 45000 && t !== sel) continue; const [x, y, ok] = this.at(t.pos); if (!ok) continue; const on = x > 10 && x < this.w - 10 && y > 10 && y < this.h - 10; if (!on) continue;
      const s = t === sel ? this.fs * 0.95 : this.fs * 0.42; this.col(!t.alive ? 'rgba(160,170,165,.6)' : t.K.threat ? A : R);
      if (!t.alive) { this.line(x - s, y - s, x + s, y + s); this.line(x + s, y - s, x - s, y + s); continue; }
      g.strokeRect(x - s, y - s, s * 2, s * 2); if (t.K.threat) this.t(t.kind === 'sam' ? 'SAM' : 'AAA', x, y - s - 8, 'center', 0.7);
      if (t === sel) { this.line(x, y - s, x, y - s - 6); this.line(x, y + s, x, y + s + 6); this.t(t.name, x, y - s - this.fs * 0.9, 'center', 0.8, 'bold'); this.t(`${(R0 / 1000).toFixed(1)} KM`, x, y + s + this.fs * 0.9, 'center', 0.85); }
    }
    if (ag && sel) {
      const r = w.agRange(); if (!r) return; const cx = this.w / 2, y = this.h * 0.73, inR = r.inRange, bl = Math.floor(w.time * 4) % 2; this.col(inR ? G : A);
      this.t(`${WEAPONS[w.weapon].short}  RNG ${(r.R / 1000).toFixed(1)} / MAX ${(r.max / 1000).toFixed(1)} KM`, cx, y, 'center', 0.95, 'bold');
      this.t(inR ? (bl ? 'IN RANGE · RELEASE' : '') : r.off > WEAPONS[w.weapon].gimbal * 0.9 ? 'TURN TOWARDS TARGET' : r.R > r.max ? (w.weapon === 'lgb' ? 'CLOSE IN OR CLIMB' : 'CLOSE IN') : '', cx, y + this.fs * 1.3, 'center', 1.0, 'bold');
      const lim = Math.min(this.w, this.h) * 0.2; g.strokeRect(cx - lim * 0.5, y - this.fs * 3.2, lim, 5); g.fillRect(cx - lim * 0.5, y - this.fs * 3.2, lim * clamp(r.max / Math.max(r.R, 1)), 5);
    }
    this.col(G);
  }
  guidance(w) {
    const g = this.g, m = w.mission, f = w.fm; if (!m?.steer.label || (m.steer.label === 'TGT' && w.sensors.target) || f.wow && m.phase !== 'start') return; let d;
    if (m.onFinal && m.phase === 'rtb') d = w.ils.direct(f, new THREE.Vector3()); else if (m.phase === 'start') return; else d = new THREE.Vector3().copy(m.steer.pos).sub(f.pos).normalize();
    const [x, y, ok] = this.proj(d); this.col(m.onFinal ? G : B);
    if (ok && x > 0 && x < this.w && y > 0 && y < this.h) { const r = this.fs * 0.85; this.line(x, y - r, x + r, y, x, y + r, x - r, y, x, y - r); if (!m.onFinal) this.t(`${m.steer.label} ${(m.steer.dist / NM).toFixed(0)}`, x, y + r + 9, 'center', 0.78); }
    else if (!w.sensors.target) { const a = Math.atan2(y - this.h / 2, x - this.w / 2), r = Math.min(this.w, this.h) * 0.27, px = this.w / 2 + Math.cos(a) * r, py = this.h / 2 + Math.sin(a) * r; g.save(); g.translate(px, py); g.rotate(a); this.line(-5, -8, 7, 0, -5, 8); g.restore(); this.t(m.steer.label, px - Math.cos(a) * 26, py - Math.sin(a) * 18, 'center', 0.8); }
    if (m.phase === 'rtb' && w.ilsRead.d < 14000) {                             // synthetic runway outline
      const b = w.hf.base, P = (s, o) => { const p = w.hf.runwayPoint(s, o); return this.at({ x: p.x, y: w.hf.runwayElev(s), z: p.z }); }, q = [P(-b.length / 2, -b.width / 2), P(b.length / 2, -b.width / 2), P(b.length / 2, b.width / 2), P(-b.length / 2, b.width / 2)]; if (q.every(p => p[2])) { this.col(G); g.globalAlpha = 0.7; this.line(...q.flatMap(p => [p[0], p[1]]), q[0][0], q[0][1]); g.globalAlpha = 1; }
    }
    this.col(G);
  }
  /** Compact flight data for external cameras. */
  strip(w) {
    const g = this.g, f = w.fm, fs = this.fs, it = [[Math.round(f.cas / KT), 'kt'], [Math.round(f.pos.y / FT / 10) * 10, 'ft'], [pad3(f.heading), 'hdg'], [f.gLoad.toFixed(1), 'G'], [f.alpha.toFixed(0), 'AoA'], [f.controls.throttle > 0.82 ? 'AB' : Math.round(f.controls.throttle * 125) + '%', 'thr'], [Math.round(f.fuelTotal), 'kg']];
    const wd = Math.min(fs * 5.2, (this.w - 24) / it.length), x0 = this.w / 2 - wd * it.length / 2, y = this.h - (this.w < 760 ? 214 : 34); g.fillStyle = 'rgba(8,22,32,.55)'; g.fillRect(x0 - 8, y - fs * 1.5, wd * it.length + 16, fs * 3.1); it.forEach(([a, b], i) => { this.col(W); this.t(a, x0 + wd * (i + 0.5), y - fs * 0.35, 'center', 1.1, 'bold'); this.t(b, x0 + wd * (i + 0.5), y + fs * 0.95, 'center', 0.72); }); this.col(G); this.fpv(f);
    this.ilsBars(w, this.w / 2, this.h * 0.4, this.h * 0.016);
  }
  alerts(w, low) {
    const o = w.warnings.on, f = w.fm, bl = Math.floor(w.time * 5) % 2, cx = this.w / 2; let y = this.h * (low ? 0.12 : 0.27);
    for (const [k, c] of [['PULL UP', R], ['MISSILE', R], ['STALL', R], ['OVER G', A], ['GEAR', A]]) if (o[k]) { this.col(c); if (bl || c === A) this.t(k, cx, y, 'center', 2.1, 'bold'); y += this.fs * 2.6; }
    if (w.warnings.master) { this.col(A); this.g.strokeRect(cx + this.fs * 8, 60, this.fs * 9.5, this.fs * 1.8); this.t('MASTER CAUTION', cx + this.fs * 12.75, 61 + this.fs * 0.9, 'center', 0.95, 'bold'); }
    if (f.wow && w.mission?.phase === 'start' && f.cas / KT > 60) { this.col(G); this.t(f.cas / KT > f.a.rotateKt ? 'ROTATE' : 'V ' + Math.round(f.cas / KT), cx, y + 10, 'center', 1.7, 'bold'); }
    this.col(G);
  }
  podView(w) {
    const g = this.g, cx = this.w / 2, cy = this.h / 2, t = w.sensors.target, fs = this.fs; this.col(W); this.line(cx - 90, cy, cx - 18, cy); this.line(cx + 18, cy, cx + 90, cy); this.line(cx, cy - 90, cx, cy - 18); this.line(cx, cy + 18, cx, cy + 90); g.strokeRect(cx - 16, cy - 12, 32, 24);
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) this.line(cx + a * this.w * 0.3, cy + b * this.h * 0.32, cx + a * (this.w * 0.3 - 30), cy + b * this.h * 0.32); const x = cx - this.w * 0.3, y = cy - this.h * 0.32; d_.set(0, 0, -1).applyQuaternion(this.cam.quaternion);
    this.t('TGP  WHOT', x, y - fs, 'left', 1.05, 'bold'); this.t(`AZ ${pad3(headingOf(d_))}  EL ${(Math.asin(d_.y) / DEG).toFixed(0)}`, cx + this.w * 0.3, y - fs, 'right'); const gt = WEAPONS[w.weapon]?.ground ? w.gtarget : null; this.t(gt ? `LASER TRACK  ${gt.name}${gt.alive ? '' : '  DESTROYED'}` : t ? `POINT TRACK  ${t.type}` : 'SLEW: DRAG TO AIM', x, cy + this.h * 0.32 + fs, 'left'); if (gt) { this.t(`${(gt.pos.distanceTo(w.fm.pos) / 1000).toFixed(1)} KM`, cx + this.w * 0.3, cy + this.h * 0.32 + fs * 2.2, 'right'); if (Math.floor(w.time * 3) % 2) this.t('L', cx + 24, cy - 18, 'left', 1.1, 'bold'); } if (t) this.t(`${(t.pos.distanceTo(w.fm.pos) / NM).toFixed(1)} NM`, cx + this.w * 0.3, cy + this.h * 0.32 + fs, 'right'); this.t(`FOV ${this.cam.fov.toFixed(this.cam.fov < 1 ? 2 : 1)}°`, cx, y - fs, 'center'); this.alerts(w);
  }
}
const d_ = new THREE.Vector3();
