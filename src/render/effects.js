import * as THREE from '../core/three.js';

const MAX = 9000;
/** GPU particle ring buffer: motion, growth and fade are evaluated in the shader; the CPU only writes births. */
export class Particles {
  constructor(noise, additive) {
    this.i = 0; this.dirty = [Infinity, -1]; const g = (this.g = new THREE.BufferGeometry());
    const at = (n, s) => { const a = new THREE.BufferAttribute(new Float32Array(MAX * s), s); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(n, a); return a; };
    this.p = at('position', 3); this.v = at('aV', 3); this.a = at('aA', 4); this.c = at('aC', 4); this.a.array.fill(-1e6);
    this.m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, uniforms: { uT: { value: 0 }, uS: { value: 600 }, tN: { value: noise } },
      vertexShader: `attribute vec3 aV; attribute vec4 aA, aC; uniform float uT, uS; varying vec4 vC; varying float vR; void main(){ float t = uT - aA.x, k = t / aA.y; if (k < 0.0 || k > 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; return; }
        vec3 p = position + aV * (1.0 - exp(-t * 1.6)) / 1.6; vec4 m = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * m; float d = max(-m.z, 0.5); gl_PointSize = clamp(mix(aA.z, aA.w, sqrt(k)) * uS / d, 1.0, 900.0);
        float px = mix(aA.z, aA.w, sqrt(k)) * uS / d; vC = vec4(aC.rgb, aC.a * (1.0 - k) * (1.0 - k) * min(1.0, px)); vR = fract(aA.x * 7.13 + position.x); }`,
      fragmentShader: `uniform sampler2D tN; varying vec4 vC; varying float vR; void main(){ vec2 u = gl_PointCoord - 0.5; float n = texture2D(tN, u * 0.3 + vR * 9.0).a; float a = smoothstep(0.5, 0.08, length(u) + (n - 0.5) * 0.35); gl_FragColor = vec4(vC.rgb, vC.a * a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }` });
    this.mesh = new THREE.Points(g, this.m); this.mesh.frustumCulled = false; this.mesh.renderOrder = additive ? 8 : 7;
  }
  emit(t, pos, vel, life, s0, s1, r, g, b, a) {
    const i = this.i; this.i = (i + 1) % MAX;
    this.p.array.set([pos.x, pos.y, pos.z], i * 3); this.v.array.set([vel.x, vel.y, vel.z], i * 3); this.a.array.set([t, life, s0, s1], i * 4); this.c.array.set([r, g, b, a], i * 4);
    this.dirty[0] = Math.min(this.dirty[0], i); this.dirty[1] = Math.max(this.dirty[1], i);
  }
  flush(t, scale) {
    this.m.uniforms.uT.value = t; this.m.uniforms.uS.value = scale; const [lo, hi] = this.dirty; if (hi < 0) return;
    for (const x of [this.p, this.v, this.a, this.c]) { x.clearUpdateRanges(); x.addUpdateRange(lo * x.itemSize, (hi - lo + 1) * x.itemSize); x.needsUpdate = true; }
    this.dirty = [Infinity, -1];
  }
  clear() { this.a.array.fill(-1e6); this.dirty = [0, MAX - 1]; }
}

const tmp = new THREE.Vector3(), t2 = new THREE.Vector3(), Z0 = new THREE.Vector3(), up = new THREE.Vector3();
const R = () => Math.random() - 0.5;
export class Effects {
  constructor(scene, noise) {
    this.smoke = new Particles(noise, false); this.fire = new Particles(noise, true); this.glow = new Particles(noise, true); scene.add(this.smoke.mesh, this.fire.mesh, this.glow.mesh); this.last = new Map();
    const g = new THREE.BufferGeometry(); this.tr = new THREE.BufferAttribute(new Float32Array(400 * 6), 3); g.setAttribute('position', this.tr); this.tracers = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xffc070, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false })); this.tracers.frustumCulled = false; scene.add(this.tracers);
    this.flash = new THREE.PointLight(0xffb060, 0, 1400, 1.2); scene.add(this.flash); this.muz = new THREE.PointLight(0xffc080, 0, 60, 1.5); scene.add(this.muz);
    this.debris = []; this.later = []; this.fires = [];
  }
  /** A destroyed ground target keeps burning: flames at the base, a dark column drifting up for a minute or two. */
  burn(pos, k = 1) { this.fires.push({ p: pos.clone(), k, end: (this.tPrev ?? 0) + 70 + 50 * k, acc: 0 }); if (this.fires.length > 30) this.fires.shift(); }
  reset() { this.smoke.clear(); this.fire.clear(); this.glow.clear(); this.last.clear(); this.debris = []; this.later = []; this.fires = []; }
  /** Sphere-ish random direction scaled to [lo, hi]. */
  rv(v, lo, hi) { do v.set(R() * 2, R() * 2, R() * 2); while (v.lengthSq() > 1 || v.lengthSq() < 0.01); return v.normalize().multiplyScalar(lo + Math.random() * (hi - lo)); }
  /**
   * Warhead or airframe explosion: white-hot flash, expanding fireball, a pale shock shell, fragment sparks, smoking debris
   * that falls under gravity, rolling secondary bursts for a kill, and a dark smoke cloud that rises and lingers.
   * kind: false (missile warhead), true (aircraft destroyed), 'ground' (impact on the terrain).
   */
  explosion(t, pos, big, kind) {
    const k = big ? 2.3 : 1, F = this.fire, S = this.smoke, gnd = kind === 'ground';
    for (let i = 0; i < 6; i++) F.emit(t, pos, this.rv(tmp, 0, 12 * k), 0.09 + Math.random() * 0.08, 14 * k, 34 * k, 3, 2.3, 1.4, 0.8);                         // flash core
    for (let i = 0; i < 26 * k; i++) { const c = Math.random(); F.emit(t, pos, this.rv(tmp, 30 * k, 130 * k), 0.45 + Math.random() * (big ? 1.1 : 0.6), 5 * k, (18 + Math.random() * 14) * k, 1.6, 0.45 + c * 0.5, 0.08 + c * 0.1, 0.5); }
    for (let i = 0; i < 28; i++) S.emit(t, pos, this.rv(tmp, 230 * k, 300 * k), 0.22, 1.2 * k, 5 * k, 0.9, 0.9, 0.92, 0.1);                                // shock / condensation shell
    for (let i = 0; i < 40 * k; i++) F.emit(t, pos, this.rv(tmp, 180, 520 * k), 0.35 + Math.random() * 0.7, 1.1, 0.25, 4, 2.6, 1.2, 1);                    // fragment sparks
    for (let i = 0; i < 22 * k; i++) { const v = this.rv(tmp, 15 * k, 70 * k); v.y += 18 + Math.random() * 14; const d = 0.06 + Math.random() * 0.06; S.emit(t, pos, v, 5 + Math.random() * (big ? 12 : 6), 7 * k, (40 + Math.random() * 30) * k, d, d * 0.95, d * 0.9, 0.78); }
    if (gnd) for (let i = 0; i < 26; i++) { const v = this.rv(tmp, 40, 160); v.y = Math.abs(v.y) * 0.4 + 10; S.emit(t, pos, v, 6 + Math.random() * 6, 10, 60, 0.42, 0.36, 0.28, 0.55); }
    for (let i = 0; i < (big ? 12 : 4); i++) this.debris.push({ p: pos.clone(), v: this.rv(new THREE.Vector3(), 60, big ? 230 : 140), life: 1.5 + Math.random() * (big ? 3.5 : 1.5), id: 'deb' + Math.random(), fire: big && Math.random() < 0.6 });
    if (big) for (let i = 0; i < 4; i++) this.later.push({ at: t + 0.12 + Math.random() * 0.7, p: pos.clone().add(this.rv(tmp, 8, 30)) });
    this.flash.position.copy(pos); this.flash.intensity = Math.max(this.flash.intensity, 90000 * k);
  }
  /** Smaller rolling burst, used for secondaries. */
  burst(t, pos) {
    for (let i = 0; i < 14; i++) this.fire.emit(t, pos, this.rv(tmp, 20, 80), 0.4 + Math.random() * 0.5, 5, 22, 1.9, 0.65 + Math.random() * 0.4, 0.12, 0.8);
    for (let i = 0; i < 8; i++) { const v = this.rv(tmp, 10, 40); v.y += 15; this.smoke.emit(t, pos, v, 6 + Math.random() * 6, 8, 45, 0.07, 0.065, 0.06, 0.7); }
    this.flash.position.copy(pos); this.flash.intensity = Math.max(this.flash.intensity, 40000);
  }
  /** Cannon shell strike: bright sparks, a short flash and a puff of smoke, not a fireball. */
  hit(t, pos) {
    for (let i = 0; i < 12; i++) this.fire.emit(t, pos, this.rv(tmp, 60, 260), 0.15 + Math.random() * 0.25, 0.9, 0.2, 4, 3, 1.6, 1);
    this.fire.emit(t, pos, Z0.set(0, 0, 0), 0.08, 4, 7, 5, 4, 2.6, 1);
    for (let i = 0; i < 3; i++) this.smoke.emit(t, pos, this.rv(tmp, 5, 20), 1.6, 1.5, 7, 0.2, 0.19, 0.18, 0.5);
  }
  /** Muzzle flash at the gun port, travelling with the aircraft. */
  muzzle(t, pos, vel) {
    this.glow.emit(t, pos, tmp.copy(vel).multiplyScalar(0.98), 0.045, 1.8, 3.2, 5, 3.6, 1.6, 1);
    this.muz.position.copy(pos); this.muz.intensity = 1800;
  }
  /** Emit along the segment travelled since the previous frame, so trails stay continuous at any speed. */
  trail(id, pos, gap, fn) {
    const l = this.last.get(id); if (!l) { this.last.set(id, pos.clone()); return; }
    const d = l.distanceTo(pos); if (d > 1500) { l.copy(pos); return; } let n = Math.floor(d / gap); n = Math.min(n, 24);
    for (let i = 1; i <= n; i++) fn(tmp.copy(l).lerp(pos, i / Math.max(n, 1))); if (n) l.copy(pos);
  }
  update(view, scale, live) {
    const t = view.t, S = this.smoke;
    for (const m of view.missiles) {
      const burn = m.burning; t2.copy(m.vel).normalize(); up.copy(m.pos).addScaledVector(t2, -2.4);
      if (burn) { this.trail(m.id, up, m.boost ? 7 : 16, p => S.emit(t, p, tmp.set(R() * 3, R() * 3, R() * 3), m.boost ? 9 : 4, 0.9, m.boost ? 11 : 6, 0.85, 0.86, 0.88, m.boost ? 0.6 : 0.3)); this.fire.emit(t, up, Z0.copy(m.vel).multiplyScalar(0.9), 0.05, m.own ? 1.1 : 2.4, 0.6, 3, 1.9, 0.9, 1); }
    }
    for (const j of view.jets) {
      if (j.dying) this.trail(j.id, j.pos, 7, p => { S.emit(t, p, tmp.set(R() * 9, R() * 9 + 4, R() * 9), 8 + Math.random() * 6, 3, 30, 0.05, 0.047, 0.045, 0.85); this.fire.emit(t, p, tmp.set(R() * 6, R() * 6, R() * 6), 0.45, 6, 3, 3, 1.0 + Math.random() * 0.5, 0.22, 0.9); if (Math.random() < 0.3) this.fire.emit(t, p, this.rv(tmp, 40, 140), 0.5, 0.8, 0.2, 4, 2.4, 1, 1); });
      else if (j.pos.y > 8200) this.trail(j.id, up.set(0, 0, 9).applyQuaternion(j.quat).add(j.pos), 26, p => S.emit(t, p, tmp.set(0, 0, 0), 13, 1.5, 9, 0.95, 0.97, 1, 0.22));
    }
    const pl = view.player;
    if (pl.g > 5 && pl.mach > 0.45) for (const s of [-1, 1]) this.trail('tip' + s, up.set(s * pl.span, 0, pl.tail - 2.2).applyQuaternion(pl.quat).add(pl.pos), 3, p => S.emit(t, p, tmp.set(0, 0, 0), 0.7, 0.28, 0.9, 0.95, 0.97, 1, Math.min(0.5, (pl.g - 5) * 0.16)));
    else { this.last.delete('tip1'); this.last.delete('tip-1'); }
    if (pl.g > 6 && pl.mach > 0.5) for (let i = 0; i < 5; i++) S.emit(t, up.set(R() * 7, 0.5, 1 + R() * 3).applyQuaternion(pl.quat).add(pl.pos), tmp.copy(pl.vel).multiplyScalar(0.93), 0.13, 2, 4, 0.95, 0.97, 1, 0.14);
    if (pl.smoking) this.trail('dmg', up.set(0, 0, pl.tail).applyQuaternion(pl.quat).add(pl.pos), 8, p => S.emit(t, p, tmp.set(R() * 4, R() * 4, R() * 4), 5, 1.5, 13, 0.12, 0.11, 0.1, 0.55));
    for (const c of view.cms) if (c.kind === 'flare' && c.t < 4) { this.fire.emit(t, c.pos, tmp.copy(c.vel), 0.12, 6, 2.5, 4, 3, 1.8, 1); this.trail(c, c.pos, 5, p => S.emit(t, p, tmp.set(R(), R(), R()), 3.5, 0.7, 6, 0.8, 0.8, 0.8, 0.4)); } else if (c.kind === 'chaff' && c.t < 0.5) S.emit(t, c.pos, tmp.set(R() * 9, R() * 9, R() * 9), 2.5, 1.5, 9, 0.8, 0.82, 0.85, 0.35);
    // tracers: a bright streak per round, and every third round a glowing head that is visible at range
    const a = this.tr.array; let n = 0; for (const b of view.bullets) { if (n >= 400) break; a.set([b.pos.x, b.pos.y, b.pos.z, b.pos.x - b.vel.x * 0.02, b.pos.y - b.vel.y * 0.02, b.pos.z - b.vel.z * 0.02], n * 6); if (n % 3 === 0 && live) this.glow.emit(t, b.pos, Z0.set(0, 0, 0), 0.035, 1.4, 1.1, 3.2, 2.1, 0.9, 0.95); n++; } this.tracers.geometry.setDrawRange(0, n * 2); this.tr.needsUpdate = n > 0;
    // burning, smoking debris on ballistic arcs
    const dt = Math.min(view.t - (this.tPrev ?? view.t), 0.1); this.tPrev = view.t;
    if (dt > 0) for (const d of this.debris) { d.life -= dt; d.v.y -= 9.8 * dt; d.v.multiplyScalar(1 - 0.9 * dt); d.p.addScaledVector(d.v, dt); this.trail(d.id, d.p, 4, p => { S.emit(t, p, tmp.set(R() * 2, R() * 2 + 1, R() * 2), 2.5 + Math.random() * 2, 0.8, 7, 0.1, 0.095, 0.09, 0.6); if (d.fire) this.fire.emit(t, p, Z0.set(0, 0, 0), 0.25, 2.2, 0.6, 3, 1.5, 0.4, 0.9); }); }
    if (this.debris.length) { for (const d of this.debris) if (d.life <= 0) this.last.delete(d.id); this.debris = this.debris.filter(d => d.life > 0); }
    if (dt > 0 && this.fires.length) { for (const b of this.fires) { const life = clampN((b.end - t) / 30, 0.15, 1); b.acc += dt * 9 * b.k; while (b.acc >= 1) { b.acc--; tmp.set(R() * 6, 0, R() * 6).add(b.p); this.fire.emit(t, tmp, Z0.set(R() * 2, 4 + Math.random() * 5, R() * 2), 0.6 + Math.random() * 0.5, 3 * b.k, 1.2, 1.7, 0.6, 0.12, 0.8 * life); this.smoke.emit(t, tmp, Z0.set(R() * 3 + 2, 14 + Math.random() * 8, R() * 3), 9 + Math.random() * 6, 4 * b.k, 32 * b.k, 0.07, 0.065, 0.06, 0.55 * life); } } this.fires = this.fires.filter(b => b.end > t); }
    if (this.later.length) { for (const l of this.later) if (t >= l.at) this.burst(t, l.p); this.later = this.later.filter(l => t < l.at); }
    this.flash.intensity *= 0.86; this.muz.intensity *= 0.5; S.flush(t, scale); this.fire.flush(t, scale); this.glow.flush(t, scale); if (this.last.size > 200) this.last.clear();
  }
}

const clampN = (v, a, b) => Math.min(b, Math.max(a, v));
