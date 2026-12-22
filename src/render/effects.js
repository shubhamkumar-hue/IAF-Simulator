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
    this.smoke = new Particles(noise, false); this.fire = new Particles(noise, true); scene.add(this.smoke.mesh, this.fire.mesh); this.last = new Map();
    const g = new THREE.BufferGeometry(); this.tr = new THREE.BufferAttribute(new Float32Array(400 * 6), 3); g.setAttribute('position', this.tr); this.tracers = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xffd9a0, transparent: true, opacity: 0.9 })); this.tracers.frustumCulled = false; scene.add(this.tracers);
    this.flash = new THREE.PointLight(0xffb060, 0, 900, 1.2); scene.add(this.flash);
  }
  reset() { this.smoke.clear(); this.fire.clear(); this.last.clear(); }
  explosion(t, pos, big) {
    const n = big ? 60 : 34, k = big ? 2.2 : 1;
    for (let i = 0; i < n; i++) { tmp.set(R(), R(), R()).multiplyScalar(120 * k); this.fire.emit(t, pos, tmp, 0.4 + Math.random() * 0.7, 5 * k, 26 * k, 3, 1.3 + Math.random(), 0.35, 0.9); tmp.multiplyScalar(0.7); this.smoke.emit(t, pos, tmp, 3 + Math.random() * 5, 8 * k, 46 * k, 0.09, 0.085, 0.08, 0.75); }
    this.flash.position.copy(pos); this.flash.intensity = 60000 * k;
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
      if (j.dying) this.trail(j.id, j.pos, 9, p => { S.emit(t, p, tmp.set(R() * 9, R() * 9, R() * 9), 6, 3, 24, 0.06, 0.055, 0.05, 0.8); this.fire.emit(t, p, Z0.set(0, 0, 0), 0.35, 5, 2, 3, 1.1, 0.25, 0.8); });
      else if (j.pos.y > 8200) this.trail(j.id, up.set(0, 0, 9).applyQuaternion(j.quat).add(j.pos), 26, p => S.emit(t, p, tmp.set(0, 0, 0), 13, 1.5, 9, 0.95, 0.97, 1, 0.22));
    }
    const pl = view.player;
    if (pl.g > 5 && pl.mach > 0.45) for (const s of [-1, 1]) this.trail('tip' + s, up.set(s * pl.span, 0, pl.tail - 2.2).applyQuaternion(pl.quat).add(pl.pos), 3, p => S.emit(t, p, tmp.set(0, 0, 0), 0.7, 0.28, 0.9, 0.95, 0.97, 1, Math.min(0.5, (pl.g - 5) * 0.16)));
    else { this.last.delete('tip1'); this.last.delete('tip-1'); }
    if (pl.g > 6 && pl.mach > 0.5) for (let i = 0; i < 5; i++) S.emit(t, up.set(R() * 7, 0.5, 1 + R() * 3).applyQuaternion(pl.quat).add(pl.pos), tmp.copy(pl.vel).multiplyScalar(0.93), 0.13, 2, 4, 0.95, 0.97, 1, 0.14);
    if (pl.smoking) this.trail('dmg', up.set(0, 0, pl.tail).applyQuaternion(pl.quat).add(pl.pos), 8, p => S.emit(t, p, tmp.set(R() * 4, R() * 4, R() * 4), 5, 1.5, 13, 0.12, 0.11, 0.1, 0.55));
    for (const c of view.cms) if (c.kind === 'flare' && c.t < 4) { this.fire.emit(t, c.pos, tmp.copy(c.vel), 0.12, 6, 2.5, 4, 3, 1.8, 1); this.trail(c, c.pos, 5, p => S.emit(t, p, tmp.set(R(), R(), R()), 3.5, 0.7, 6, 0.8, 0.8, 0.8, 0.4)); } else if (c.kind === 'chaff' && c.t < 0.5) S.emit(t, c.pos, tmp.set(R() * 9, R() * 9, R() * 9), 2.5, 1.5, 9, 0.8, 0.82, 0.85, 0.35);
    const a = this.tr.array; let n = 0; for (const b of view.bullets) { if (n >= 400) break; a.set([b.pos.x, b.pos.y, b.pos.z, b.pos.x - b.vel.x * 0.012, b.pos.y - b.vel.y * 0.012, b.pos.z - b.vel.z * 0.012], n * 6); n++; } this.tracers.geometry.setDrawRange(0, n * 2); this.tr.needsUpdate = n > 0;
    this.flash.intensity *= 0.86; S.flush(t, scale); this.fire.flush(t, scale); if (this.last.size > 200) this.last.clear();
  }
}
