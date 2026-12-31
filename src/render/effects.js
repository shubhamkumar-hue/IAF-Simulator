import * as THREE from '../core/three.js';
import { atmo, ATMO_GLSL } from './atmosphere.js';
import { puffAtlas, wispTexture } from './skynoise.js';

const MAX = 9000, STRIDE = 20;
/** Particle looks. SMOKE is lit by sun and sky; FIRE starts as flame and cools into lit smoke; GLOW and SPARK only add light; VAPOUR is thin white condensation. */
export const SMOKE = 0, FIRE = 1, GLOW = 2, SPARK = 3, VAPOUR = 4;
const LIGHT_GLSL = /* glsl */`
/** Sun and sky light on a puff of smoke. n and L in view space; thick 0..1; through = how much sun shines toward the eye through thin parts. */
vec3 smokeLight(vec3 albedo, vec3 n, vec3 L, vec3 U, float thick, float through, float side) {
  float nl = dot(n, L), wrap = clamp(nl * 0.6 + 0.4 + side, 0.0, 1.2);
  vec3 sun = uSunCol * uPower * (0.40 * wrap * wrap + 0.05 + through * (1.0 - thick) * 0.5), sky = uAmb * (0.36 + 0.24 * dot(n, U)) * (0.75 + 0.25 * thick);
  return albedo * (sun + sky);
}`;
/**
 * GPU particles. Motion, growth, cooling and fading are evaluated in the vertex shader from birth data; the CPU writes births and,
 * once per frame, packs the living ones back to front so smoke and flame overlap in the right order in a single draw call.
 */
export class Particles {
  constructor(noise, additive) {
    this.def = additive ? GLOW : SMOKE; this.i = 0; this.n = 0; this.d = new Float32Array(MAX * STRIDE); this.alive = new Int32Array(MAX); this.key = new Float32Array(MAX); this.out = new Float32Array(MAX * STRIDE); this.eye = new THREE.Vector3(); this.fw = new THREE.Vector3(0, 0, -1);
    const g = (this.g = new THREE.InstancedBufferGeometry()); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.instanceCount = 0;
    this.buf = new THREE.InstancedInterleavedBuffer(this.out, STRIDE); this.buf.setUsage(THREE.DynamicDrawUsage); ['aP', 'aV', 'aC', 'aS', 'aK'].forEach((n, i) => g.setAttribute(n, new THREE.InterleavedBufferAttribute(this.buf, 4, i * 4)));
    this.m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation,
      uniforms: { ...atmo, uT: { value: 0 }, uS: { value: 600 }, tA: { value: puffAtlas() }, tW: { value: wispTexture() } },
      vertexShader: ATMO_GLSL + /* glsl */`
attribute vec4 aP, aV, aC, aS, aK; uniform float uT, uS;                 // position+birth, velocity+life, colour+alpha, size0 size1 seed kind, drag rise heat turbulence
varying vec2 vQ, vUV; varying vec4 vC; flat varying vec4 vI; varying vec3 vT, vIn, vL, vU; varying float vA, vThru;
void main() {
  float t = uT - aP.w, k = t / aV.w; vC = vec4(0.0); if (k < 0.0 || k > 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float kind = aS.w, seed = aS.z, drag = aK.x, e = (1.0 - exp(-t * drag)) / drag;
  vec3 p = aP.xyz + aV.xyz * e; p.y += aK.y * (t - (1.0 - exp(-t * 0.7)) / 0.7);
  vec3 w = aP.xyz * 0.021 + uT * 0.11; p += (sin(w.yzx * 1.7 + w.zxy) + 0.5 * sin(w.zxy * 4.1 + seed * 3.0)) * aK.w * min(t, 14.0) + vec3(1.6, 0.0, 0.7) * aK.w * t * 0.5;
  float grow = kind < 1.5 ? 1.0 - pow(1.0 - k, 2.6) : sqrt(k), s = mix(aS.x, aS.y, grow); vec4 m = viewMatrix * vec4(p, 1.0); float d = max(-m.z, 0.3), px = s * uS / d;
  if (px < 0.7) { vC.a *= px / 0.7; s *= 0.7 / px; }
  vec2 q = position.xy; vQ = q;
  if (kind > 2.5 && kind < 3.5) {                                         // sparks are streaks along their motion
    vec3 v = (viewMatrix * vec4(aV.xyz * exp(-t * drag) - vec3(0.0, 9.8 * t, 0.0) * 0.6, 0.0)).xyz; float l = length(v.xy); vec2 a = l > 0.01 ? v.xy / l : vec2(1.0, 0.0); m.y -= 0.0; m.xy += a * q.x * (s + l * 0.016) + vec2(-a.y, a.x) * q.y * s;
  } else { float a = seed * 6.283 + (seed - 0.5) * t * (kind < 1.5 ? 0.5 : 0.1), c = cos(a), n = sin(a); m.xy += (mat2(c, n, -n, c) * q) * s; vI = vec4(c, n, k, kind); }
  if (kind > 2.5 && kind < 3.5) vI = vec4(1.0, 0.0, k, kind);
  float cell = floor(fract(seed * 57.3) * 16.0); vUV = (vec2(mod(cell, 4.0), floor(cell / 4.0)) + 0.5 + q * 0.49) / 4.0;
  // never let one puff fill the screen: fade as the eye enters it
  float near = kind < 1.5 || kind > 3.5 ? smoothstep(0.35, 1.5, d / s) * smoothstep(1.0, 7.0, d) : 1.0;
  float fade = kind < 0.5 ? smoothstep(0.0, 0.04, k) * pow(1.0 - k, 0.7) : kind < 1.5 ? 1.0 - smoothstep(0.55, 1.0, k) : kind < 2.5 ? (1.0 - k) : 1.0 - k * k;
  vC = vec4(aC.rgb, aC.a * fade * near * min(1.0, px / 0.7)); if (vC.a < 0.004) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vL = mat3(viewMatrix) * uSun; vU = mat3(viewMatrix) * vec3(0.0, 1.0, 0.0); vA = aK.z; vThru = pow(max(dot(normalize(p - cameraPosition), uSun), 0.0), 6.0);
  float vl = length(aV.xyz); vL.xyz *= 1.0; vI.z = k; aerialParts(cameraPosition, p, vT, vIn);
  gl_Position = projectionMatrix * m;
}`,
      fragmentShader: ATMO_GLSL + LIGHT_GLSL + /* glsl */`
uniform sampler2D tA, tW; varying vec2 vQ, vUV; varying vec4 vC; flat varying vec4 vI; varying vec3 vT, vIn, vL, vU; varying float vA, vThru;
/** Black-body style ramp: soot, dark red, orange, yellow, white. */
vec3 flame(float t) { return vec3(9.0, 6.6, 3.6) * smoothstep(0.72, 1.0, t) + vec3(7.5, 2.7, 0.42) * smoothstep(0.42, 0.78, t) + vec3(3.2, 0.62, 0.05) * smoothstep(0.16, 0.5, t) + vec3(0.35, 0.03, 0.0) * smoothstep(0.02, 0.2, t); }
void main() {
  float kind = vI.w, k = vI.z, a, r2 = dot(vQ, vQ); vec3 c;
  if (r2 > 1.0) discard;
  if (kind > 1.5 && kind < 3.5) {
    a = kind < 2.5 ? pow(1.0 - sqrt(r2), 2.4) + smoothstep(0.10, 0.02, r2) : (1.0 - vQ.y * vQ.y) * (1.0 - vQ.x * vQ.x); a *= vC.a; if (a < 0.004) discard;
    gl_FragColor = vec4(vC.rgb * a * vT, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    gl_FragColor.a = 0.0; return;
  }
  vec4 s = texture2D(tA, vUV); if (s.a < 0.03) discard;
  vec4 w1 = texture2D(tW, vQ * 0.17 + vI.xy * 0.37), w2 = texture2D(tW, vQ * 0.46 + vI.yx * 0.61); float n = w1.g, f = w2.g, h = s.a * 0.6 + s.b * 0.4 + (f - 0.5) * 0.30, er = kind > 3.5 ? 0.12 : mix(0.06, 0.74, k * k * 0.4 + k * 0.6) + (n - 0.5) * mix(0.35, 0.75, k);
  a = smoothstep(er, er + mix(0.32, 0.6, k), h) * vC.a; if (a < 0.006) discard;
  vec2 g = s.rg * 2.0 - 1.0 + (w2.ra - 0.5) * 0.9; g *= min(1.0, 0.97 / max(length(g), 0.01)); g = vec2(vI.x * g.x - vI.y * g.y, vI.y * g.x + vI.x * g.y); vec3 nrm = vec3(g, sqrt(max(1.0 - dot(g, g), 0.03)));
  float thick = kind > 3.5 ? 0.15 : clamp(a * (0.4 + s.b), 0.0, 1.0);
  c = smokeLight(vC.rgb, nrm, normalize(vL), vU, thick, vThru, 0.0) * mix(0.6, 1.2, s.b * 0.6 + f * 0.4);
  c = c * vT + vIn;
  if (kind > 0.5 && kind < 1.5) {                                        // flame lives in the thick, creased heart and dies from the rim inward
    float T = vA * (1.06 - k * 1.45) + (n - 0.5) * 0.55 + (f - 0.5) * 0.45 + (s.b - 0.55) * 0.25 - r2 * 0.12; vec3 f = flame(clamp(T, 0.0, 1.05)) * vT; c = c * (1.0 - smoothstep(0.2, 0.6, T)) + f; 
  }
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor.rgb *= a; gl_FragColor.a = a;
}` });
    this.mesh = new THREE.Mesh(g, this.m); this.mesh.frustumCulled = false; this.mesh.renderOrder = 7; this.mesh.visible = true;
    this.mesh.onBeforeRender = (_, __, cam) => { if (this.seen) return; this.seen = true; this.eye.copy(cam.position); cam.getWorldDirection(this.fw); };
  }
  /** Colour is albedo for smoke and linear light for glows. `o`: { kind, drag, rise (m/s), heat (0..1), turb (m/s) }. */
  emit(t, pos, vel, life, s0, s1, r, g, b, a, o) {
    const i = this.i * STRIDE, d = this.d; this.i = (this.i + 1) % MAX; this.n = Math.min(MAX, this.n + 1);
    d[i] = pos.x; d[i + 1] = pos.y; d[i + 2] = pos.z; d[i + 3] = t; d[i + 4] = vel.x; d[i + 5] = vel.y; d[i + 6] = vel.z; d[i + 7] = life; d[i + 8] = r; d[i + 9] = g; d[i + 10] = b; d[i + 11] = a; d[i + 12] = s0; d[i + 13] = s1; d[i + 14] = Math.random(); d[i + 15] = o?.kind ?? this.def; d[i + 16] = o?.drag ?? 1.6; d[i + 17] = o?.rise ?? 0; d[i + 18] = o?.heat ?? 1; d[i + 19] = o?.turb ?? 0;
  }
  flush(t, scale) {
    this.m.uniforms.uT.value = t; this.m.uniforms.uS.value = scale; this.seen = false; const { d, key, eye, fw } = this; let n = 0; const ids = this.alive;
    for (let j = 0; j < this.n; j++) { const i = j * STRIDE, a = t - d[i + 3]; if (a < 0 || a > d[i + 7]) continue; const q = d[i + 16], e = (1 - Math.exp(-a * q)) / q; key[j] = (d[i] + d[i + 4] * e - eye.x) * fw.x + (d[i + 1] + d[i + 5] * e + d[i + 17] * a - eye.y) * fw.y + (d[i + 2] + d[i + 6] * e - eye.z) * fw.z; ids[n++] = j; }
    const live = ids.subarray(0, n).sort((a, b) => key[b] - key[a]), out = this.out; for (let j = 0; j < n; j++) { const s = live[j] * STRIDE, o = j * STRIDE; for (let c = 0; c < STRIDE; c++) out[o + c] = d[s + c]; }
    this.g.instanceCount = n; this.mesh.visible = n > 0; if (n) { this.buf.clearUpdateRanges(); this.buf.addUpdateRange(0, n * STRIDE); this.buf.needsUpdate = true; }
  }
  clear() { this.n = this.i = 0; this.g.instanceCount = 0; }
}

const SEG = 6000, RS = 24;
/**
 * Continuous trails. Every segment is one camera-facing quad between two points of a path, sharing its edge direction with its
 * neighbours, so a missile trail is a single unbroken body of smoke lit as a round column. It widens, drifts and frays with age.
 */
export class Ribbons {
  constructor() {
    this.i = this.n = 0; this.d = new Float32Array(SEG * RS); this.end = -1e9; this.last = new Map();
    const g = (this.g = new THREE.InstancedBufferGeometry()); g.setAttribute('position', new THREE.Float32BufferAttribute([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.instanceCount = 0;
    this.buf = new THREE.InstancedInterleavedBuffer(this.d, RS); this.buf.setUsage(THREE.DynamicDrawUsage); ['aA', 'aB', 'aTa', 'aTb', 'aC', 'aW'].forEach((n, i) => g.setAttribute(n, new THREE.InterleavedBufferAttribute(this.buf, 4, i * 4)));
    this.m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, uniforms: { ...atmo, uT: { value: 0 }, uS: { value: 600 }, tW: { value: wispTexture() } },
      vertexShader: ATMO_GLSL + /* glsl */`
attribute vec4 aA, aB, aTa, aTb, aC, aW; uniform float uT, uS;           // point+birth twice, direction+length twice, colour+alpha, width0 width1 life heat
varying vec2 vUV; varying vec4 vC; varying vec3 vT, vIn, vN, vF; varying float vK, vAge, vH, vW; flat varying float vSd;
vec3 drift(vec3 p, float t) { vec3 w = p * 0.011; return (sin(w.yzx + p.zxy * 0.004) + 0.45 * sin(w.zxy * 3.7 + 1.3) + 0.2 * sin(w.xyz * 9.1)) * min(t, 16.0) * 0.55 + vec3(1.6, 0.1, 0.7) * t * 0.45; }
void main() {
  bool e = position.x > 0.5; vec4 P = e ? aB : aA; vec3 T = e ? aTb.xyz : aTa.xyz; float t = uT - P.w, k = t / aW.z; if (uT < aA.w || uT - aB.w > aW.z) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  k = clamp(k, 0.0, 1.0); t = max(t, 0.0); vec3 p = P.xyz + drift(P.xyz, t) * (aW.y > 3.0 ? 1.0 : 0.25); vec3 v = p - cameraPosition; float d = length(v);
  vec3 s = cross(T, v / d); float sl = length(s); s = sl > 0.02 ? s / sl : vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  float un = e ? aTb.w : aTa.w, w = mix(aW.x, aW.y, 1.0 - pow(1.0 - k, 2.0)) * (1.0 + min(t * 0.8, 1.0) * (0.26 * sin(un * 0.13 + 2.0 * sin(un * 0.041)) + 0.2 * sin(un * 0.37 + 1.7))); float px = w * uS / d, W = w * max(1.0, 0.8 / px); vW = w; p += s * position.y * W;
  vUV = vec2(e ? aTb.w : aTa.w, position.y); vK = k; vAge = t; vH = aW.w; vN = s; vF = -v / d; vSd = aA.w;
  float a = pow(1.0 - k, 1.3) * min(1.0, px / 0.8) * smoothstep(1.5, 12.0, d) * smoothstep(0.3, 1.3, d / w); vC = vec4(aC.rgb, aC.a * a);
  aerialParts(cameraPosition, p, vT, vIn); gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`,
      fragmentShader: ATMO_GLSL + LIGHT_GLSL + /* glsl */`
uniform sampler2D tW; varying vec2 vUV; varying vec4 vC; varying vec3 vT, vIn, vN, vF; varying float vK, vAge, vH, vW; flat varying float vSd;
void main() {
  if (vC.a < 0.004) discard; float v = vUV.y, u = vUV.x;
  vec4 n = texture2D(tW, vec2(u * 0.021, v * 0.15 + 0.21)), f = texture2D(tW, vec2(u * 0.088 + 0.3, v * 0.36 + vAge * 0.01));
  float b = n.g * 0.5 + f.g * 0.5, prof = 1.0 - v * v, er = mix(0.12, 0.62, vK), h = prof * (0.55 + 0.45 * vC.a) + (b - 0.55) * mix(1.3, 2.0, sqrt(vK));
  float a = smoothstep(er, er + mix(0.3, 0.65, vK), h) * smoothstep(0.0, 0.12, prof) * vC.a; if (a < 0.006) discard;
  float vv = clamp(v + (f.g - n.r) * 0.5, -0.98, 0.98); vec3 nrm = normalize(vN * vv + vF * sqrt(1.0 - vv * vv) + vec3(0.0, (b - 0.5) * 0.7, 0.0));
  float thru = pow(max(dot(-vF, uSun), 0.0), 6.0); vec3 c = smokeLight(vC.rgb, nrm, uSun, vec3(0.0, 1.0, 0.0), a, thru, 0.0) * mix(0.55, 1.3, b); c = c * vT + vIn;
  c += vec3(7.0, 3.0, 0.8) * vH * exp(-vAge * 16.0) * vT;                  // fresh smoke is lit from inside by the motor
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor.rgb *= a; gl_FragColor.a = a;
}` });
    this.mesh = new THREE.Mesh(g, this.m); this.mesh.frustumCulled = false; this.mesh.renderOrder = 6; this.mesh.visible = false;
  }
  /** Extend trail `id` to `pos`; a new segment starts every `gap` metres. o: { life, w0, w1, c: [r, g, b], a, heat }. */
  add(id, t, pos, gap, o) {
    let l = this.last.get(id); if (!l) { this.last.set(id, { p: pos.clone(), t, d: null, u: Math.random() * 400 }); return; }
    const D = l.p.distanceTo(pos); if (D > 1500 || t < l.t) { l.p.copy(pos); l.t = t; l.d = null; l.seg = -1; return; } if (D < 0.05) return; const full = D >= gap; if (l.seg == null || l.seg < 0) { l.seg = this.i; this.i = (this.i + 1) % SEG; this.n = Math.max(this.n ?? 0, l.seg + 1); }
    const dir = new THREE.Vector3().subVectors(pos, l.p).divideScalar(D), was = l.d ?? dir, i = l.seg * RS, q = this.d;
    q.set([l.p.x, l.p.y, l.p.z, l.t, pos.x, pos.y, pos.z, t, was.x, was.y, was.z, l.u, dir.x, dir.y, dir.z, l.u + D, o.c[0], o.c[1], o.c[2], o.a, o.w0, o.w1, o.life, o.heat ?? 0], i);
    this.mark(i, RS); this.end = Math.max(this.end, t + o.life); if (full) { l.p.copy(pos); l.t = t; l.d = dir; l.u += D; l.seg = -1; }
  }
  mark(i, n) { (this.dirty ??= []).push([i, n]); }
  cut(id) { this.last.delete(id); }
  flush(t, scale) {
    this.m.uniforms.uT.value = t; this.m.uniforms.uS.value = scale; const on = t < this.end; this.mesh.visible = on; if (!on && !this.dirty && !this.last.size) this.n = this.i = 0; this.g.instanceCount = this.n ?? 0; if (!this.dirty) return;
    this.buf.clearUpdateRanges(); let a = Infinity, b = 0; for (const [i, n] of this.dirty) { a = Math.min(a, i); b = Math.max(b, i + n); } this.buf.addUpdateRange(a, b - a); this.buf.needsUpdate = true; this.dirty = null;
  }
  clear() { this.i = this.n = 0; this.end = -1e9; this.last.clear(); this.g.instanceCount = 0; this.dirty = null; }
}

const tmp = new THREE.Vector3(), t2 = new THREE.Vector3(), Z0 = new THREE.Vector3(), up = new THREE.Vector3();
const R = () => Math.random() - 0.5, U = (a, b) => a + Math.random() * (b - a);
const ROCKET = { life: 20, w0: 1.0, w1: 12, c: [0.92, 0.92, 0.93], a: 0.96, heat: 1 }, SUSTAIN = { life: 7, w0: 0.6, w1: 6, c: [0.9, 0.9, 0.92], a: 0.4, heat: 0.7 }, CONTRAIL = { life: 16, w0: 0.9, w1: 8, c: [0.98, 0.98, 1], a: 0.5 },
  FLARE = { life: 6, w0: 0.7, w1: 6.5, c: [0.94, 0.94, 0.94], a: 0.75, heat: 0.8 }, DEBRIS = { life: 5, w0: 0.4, w1: 6, c: [0.13, 0.12, 0.115], a: 0.85, heat: 0.7 }, DAMAGE = { life: 7, w0: 1.0, w1: 10, c: [0.16, 0.15, 0.145], a: 0.6 };
export class Effects {
  constructor(scene, noise) {
    // one sorted particle system draws smoke, flame and glow together; the three names are kept for callers
    this.smoke = new Particles(noise, false); this.fire = this.glow = this.smoke; this.ribbons = new Ribbons(); scene.add(this.ribbons.mesh, this.smoke.mesh); this.last = new Map();
    const g = new THREE.BufferGeometry(); this.tr = new THREE.BufferAttribute(new Float32Array(400 * 6), 3); g.setAttribute('position', this.tr); this.tracers = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: new THREE.Color(5, 2.6, 0.9), transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false })); this.tracers.frustumCulled = false; scene.add(this.tracers);
    this.flash = new THREE.PointLight(0xffb060, 0, 1400, 1.2); scene.add(this.flash); this.muz = new THREE.PointLight(0xffc080, 0, 60, 1.5); scene.add(this.muz);
    this.debris = []; this.later = []; this.fires = [];
  }
  /** A destroyed ground target keeps burning: flames at the base, a dark column drifting up for a minute or two. */
  burn(pos, k = 1) { this.fires.push({ p: pos.clone(), k, end: (this.tPrev ?? 0) + 70 + 50 * k, acc: 0 }); if (this.fires.length > 30) this.fires.shift(); }
  reset() { this.smoke.clear(); this.ribbons.clear(); this.last.clear(); this.debris = []; this.later = []; this.fires = []; }
  /** Sphere-ish random direction scaled to [lo, hi]. */
  rv(v, lo, hi) { do v.set(R() * 2, R() * 2, R() * 2); while (v.lengthSq() > 1 || v.lengthSq() < 0.01); return v.normalize().multiplyScalar(lo + Math.random() * (hi - lo)); }
  /**
   * Warhead or airframe explosion: a one-frame flash and a fast pale shock shell, a boiling fireball that cools into its own dark
   * smoke, streaking fragments, smoking debris that falls under gravity, and secondary bursts for a kill.
   * kind: false (missile warhead), true (aircraft destroyed), 'ground' (impact on the terrain).
   */
  explosion(t, pos, big, kind) {
    const k = big ? 2 : 1, F = this.smoke, v0 = new THREE.Vector3(), gnd = kind === 'ground';
    F.emit(t, pos, Z0.set(0, 0, 0), 0.10, 26 * k, 62 * k, 16, 13, 9, 1, { kind: GLOW }); F.emit(t, pos, Z0, 0.55, 40 * k, 70 * k, 2.4, 1.0, 0.28, 0.9, { kind: GLOW });
    for (let i = 0; i < 16; i++) F.emit(t, pos, this.rv(tmp, 250 * k, 290 * k), 0.24, 2 * k, 15 * k, 0.95, 0.96, 1, 0.16, { kind: VAPOUR, drag: 2 });                                                                      // shock shell
    for (let i = 0; i < 34 * k; i++) { const v = this.rv(tmp, 8 * k, 92 * k); if (gnd) v.y = Math.abs(v.y) * 1.2; const q = U(0.08, 0.14); F.emit(t, pos, v, U(1.5, 2.7) * (big ? 1.35 : 0.9), U(2.5, 5) * k, U(7, 15) * k, q, q * 0.93, q * 0.88, 0.97, { kind: FIRE, drag: 3.2, rise: 9, heat: U(0.95, 1.25), turb: 0.5 }); }
    for (let i = 0; i < 20 * k; i++) { const v = this.rv(tmp, 10 * k, 78 * k); if (gnd) v.y = Math.abs(v.y); const q = U(0.09, 0.17); F.emit(t + U(0.2, 0.9), v0.copy(pos).addScaledVector(v, U(0.05, 0.3)), v.multiplyScalar(0.55), U(6, 11) * (big ? 1.5 : 1), 6 * k, U(16, 28) * k, q, q * 0.95, q * 0.9, 0.86, { drag: 2.6, rise: U(4, 9), turb: 1 }); }   // smoke body, rolling upward
    for (let i = 0; i < 38 * k; i++) F.emit(t, pos, this.rv(tmp, 140, 430 * k), U(0.35, 1.3), U(0.14, 0.4), 0.1, 8, 3, 0.6, 1, { kind: SPARK, drag: 1.9 });
    if (gnd) {
      for (let i = 0; i < 30; i++) { const a = Math.random() * 6.283, s = U(50, 130) * (0.6 + 0.4 * k); F.emit(t, pos, tmp.set(Math.cos(a) * s, U(4, 16), Math.sin(a) * s), U(5, 10), 7, U(24, 42), 0.52, 0.38, 0.235, 0.7, { drag: 2.1, rise: 1.6, turb: 0.8 }); }                 // dust skirt
      for (let i = 0; i < 26; i++) { const a = Math.random() * 6.283, s = U(4, 34); F.emit(t, pos, tmp.set(Math.cos(a) * s, U(60, 190), Math.sin(a) * s), U(4, 8), 4, U(14, 26), 0.42, 0.30, 0.185, 0.85, { drag: 1.9, rise: -2, turb: 0.6 }); }                                    // thrown earth
    }
    for (let i = 0; i < (big ? 13 : 5); i++) { const v = this.rv(new THREE.Vector3(), 60, big ? 230 : 140); if (gnd) v.y = Math.abs(v.y) + 25; this.debris.push({ p: pos.clone(), v, life: 1.5 + Math.random() * (big ? 3.5 : 1.5), id: 'deb' + Math.random(), fire: big && Math.random() < 0.6 }); }
    if (big) for (let i = 0; i < 4; i++) this.later.push({ at: t + U(0.12, 0.8), p: pos.clone().add(this.rv(tmp, 8, 32)) });
    this.flash.position.copy(pos); this.flash.intensity = Math.max(this.flash.intensity, 90000 * k);
  }
  /** Smaller rolling burst, used for secondaries. */
  burst(t, pos) {
    const F = this.smoke; F.emit(t, pos, Z0.set(0, 0, 0), 0.12, 14, 34, 9, 6, 3, 0.8, { kind: GLOW });
    for (let i = 0; i < 12; i++) { const q = U(0.05, 0.09); F.emit(t, pos, this.rv(tmp, 10, 80), U(1.2, 2.4), 5, U(16, 27), q, q * 0.93, q * 0.88, 0.95, { kind: FIRE, drag: 2.8, rise: 9, heat: U(0.9, 1.2), turb: 0.5 }); }
    this.flash.position.copy(pos); this.flash.intensity = Math.max(this.flash.intensity, 40000);
  }
  /** Cannon shell strike: bright sparks, a short flash and a puff of smoke, not a fireball. */
  hit(t, pos) {
    for (let i = 0; i < 14; i++) this.smoke.emit(t, pos, this.rv(tmp, 60, 260), U(0.15, 0.45), 0.12, 0.05, 11, 7, 3, 1, { kind: SPARK, drag: 2.2 });
    this.smoke.emit(t, pos, Z0.set(0, 0, 0), 0.08, 4, 7, 9, 7, 4, 1, { kind: GLOW });
    for (let i = 0; i < 4; i++) this.smoke.emit(t, pos, this.rv(tmp, 4, 20), 1.8, 1.2, 6.5, 0.3, 0.28, 0.26, 0.6);
  }
  /** Muzzle flash at the gun port, travelling with the aircraft. */
  muzzle(t, pos, vel) {
    this.smoke.emit(t, pos, tmp.copy(vel).multiplyScalar(0.98), 0.045, 1.8, 3.2, 8, 5, 2, 1, { kind: GLOW, drag: 0.01 });
    this.muz.position.copy(pos); this.muz.intensity = 1800;
  }
  /** Emit along the segment travelled since the previous frame, so trails stay continuous at any speed. */
  trail(id, pos, gap, fn) {
    const l = this.last.get(id); if (!l) { this.last.set(id, pos.clone()); return; }
    const d = l.distanceTo(pos); if (d > 1500) { l.copy(pos); return; } let n = Math.floor(d / gap); n = Math.min(n, 24);
    for (let i = 1; i <= n; i++) fn(tmp.copy(l).lerp(pos, i / Math.max(n, 1))); if (n) l.copy(pos);
  }
  update(view, scale, live) {
    const t = view.t, S = this.smoke, B = this.ribbons, v0 = new THREE.Vector3();
    for (const m of view.missiles) {
      if (!m.burning) { B.cut(m.id); continue; } t2.copy(m.vel).normalize(); up.copy(m.pos).addScaledVector(t2, -2.2);
      B.add(m.id, t, up, m.boost ? 9 : 14, m.boost ? ROCKET : SUSTAIN);
      if (m.boost) this.trail(m.id, up, 21, p => { v0.copy(p); S.emit(t, v0, tmp.set(R() * 5, R() * 5, R() * 5), U(6, 14), 0.9, U(5, 12), 0.92, 0.92, 0.93, 0.34, { turb: 0.55 }); });                      // loose puffs break up the outline
      const f = m.boost ? 1 : 0.55, j = U(0.85, 1.15); S.emit(t, up, tmp.copy(m.vel), 0.03, 2.6 * f * j, 2.2 * f, 9, 5.2, 2.2, 1, { kind: GLOW, drag: 0.01 }); S.emit(t, up, tmp.copy(m.vel), 0.03, 0.75 * f * j, 0.7 * f, 30, 24, 16, 1, { kind: GLOW, drag: 0.01 });
      for (let i = 1; i < 4; i++) { v0.copy(up).addScaledVector(t2, -1.1 * i * f); S.emit(t, v0, tmp.copy(m.vel), 0.03, (0.85 - i * 0.14) * f * j, 0.4 * f, 14 / i, 7 / i, 2.2 / i, 1, { kind: GLOW, drag: 0.01 }); }
    }
    for (const j of view.jets) {
      if (j.dying) {
        this.trail(j.id, j.pos, 8, p => { v0.copy(p); const q = U(0.045, 0.085); S.emit(t, v0, tmp.set(R() * 9, R() * 9 + 3, R() * 9), U(6, 11), 3, U(15, 25), q, q * 0.95, q * 0.9, 0.9, { rise: 2, turb: 0.8 }); S.emit(t, v0, tmp.set(R() * 8, R() * 8, R() * 8), U(0.7, 1.2), 3.4, 6, q, q, q, 0.95, { kind: FIRE, heat: U(0.95, 1.2), rise: 4 }); if (Math.random() < 0.3) S.emit(t, v0, this.rv(tmp, 40, 140), 0.6, 0.2, 0.1, 10, 5, 1.6, 1, { kind: SPARK }); });
        S.emit(t, j.pos, tmp.copy(j.vel ?? Z0.set(0, 0, 0)), 0.04, 13, 12, 3.4, 1.4, 0.35, 0.8, { kind: GLOW, drag: 0.01 });
      } else if (j.pos.y > 8200) B.add('c' + j.id, t, up.set(0, 0, 15).applyQuaternion(j.quat).add(j.pos), 24, CONTRAIL); else B.cut('c' + j.id);
    }
    const pl = view.player;
    if (pl.g > 5 && pl.mach > 0.45) { const a = Math.min(0.62, (pl.g - 5) * 0.2 + 0.06); for (const s of [-1, 1]) B.add('tip' + s, t, up.set(s * pl.span, 0, pl.tail - 2.2).applyQuaternion(pl.quat).add(pl.pos), 3, { life: 0.8, w0: 0.1, w1: 0.55, c: [0.97, 0.98, 1], a }); }
    else { B.cut('tip1'); B.cut('tip-1'); }
    if (pl.g > 6 && pl.mach > 0.5) for (let i = 0; i < 6; i++) S.emit(t, up.set(R() * pl.span * 1.3, 0.5, 1 + R() * 3).applyQuaternion(pl.quat).add(pl.pos), tmp.copy(pl.vel).multiplyScalar(0.94), 0.14, 1.1, 2.6, 0.97, 0.98, 1, Math.min(0.32, (pl.g - 6) * 0.1 + 0.08), { kind: VAPOUR, drag: 0.5 });
    if (pl.smoking) B.add('dmg', t, up.set(0, 0, pl.tail).applyQuaternion(pl.quat).add(pl.pos), 7, DAMAGE); else B.cut('dmg');
    for (const c of view.cms) if (c.kind === 'flare' && c.t < 4.2) {
      const f = Math.min(1, c.t * 8 + 0.3) * Math.min(1, (4.2 - c.t) * 1.2), j = U(0.8, 1.2); B.add(c, t, c.pos, 4, FLARE);
      S.emit(t, c.pos, tmp.copy(c.vel), 0.035, 7.5 * f * j, 7 * f, 5, 2.9, 1.3, 1, { kind: GLOW, drag: 0.01 }); S.emit(t, c.pos, tmp.copy(c.vel), 0.035, 1.5 * f, 1.4 * f, 45, 38, 28, 1, { kind: GLOW, drag: 0.01 });
      if (Math.random() < 0.6) S.emit(t, c.pos, this.rv(tmp, 4, 22).addScaledVector(c.vel, 0.8), U(0.25, 0.7), 0.13, 0.05, 12, 8, 4, 1, { kind: SPARK, drag: 1.2 });
    } else if (c.kind === 'flare') B.cut(c); else if (c.kind === 'chaff' && c.t < 0.5) { S.emit(t, c.pos, tmp.set(R() * 9, R() * 9, R() * 9), 2.5, 1.2, 7, 0.7, 0.72, 0.75, 0.3); if (live) S.emit(t, c.pos, this.rv(tmp, 6, 26), U(0.3, 1), 0.12, 0.08, 2.4, 2.5, 2.7, 1, { kind: SPARK }); }
    // tracers: a bright streak per round, and every third round a glowing head that is visible at range
    const a = this.tr.array; let n = 0; for (const b of view.bullets) { if (n >= 400) break; a.set([b.pos.x, b.pos.y, b.pos.z, b.pos.x - b.vel.x * 0.02, b.pos.y - b.vel.y * 0.02, b.pos.z - b.vel.z * 0.02], n * 6); if (n % 3 === 0 && live) S.emit(t, b.pos, Z0.copy(b.vel), 0.03, 0.9, 0.8, 9, 4.8, 1.6, 1, { kind: GLOW, drag: 0.01 }); n++; } this.tracers.geometry.setDrawRange(0, n * 2); this.tr.needsUpdate = n > 0;
    // burning, smoking debris on ballistic arcs
    const dt = Math.min(view.t - (this.tPrev ?? view.t), 0.1); this.tPrev = view.t;
    if (dt > 0) for (const d of this.debris) { d.life -= dt; d.v.y -= 9.8 * dt; d.v.multiplyScalar(1 - 0.9 * dt); d.p.addScaledVector(d.v, dt); B.add(d.id, t, d.p, 3, DEBRIS); if (d.fire) { S.emit(t, d.p, tmp.copy(d.v), 0.035, 2.2, 2, 3.2, 1.2, 0.25, 1, { kind: GLOW, drag: 0.01 }); this.trail(d.id, d.p, 4, p => { v0.copy(p); S.emit(t, v0, Z0.set(0, 1, 0), 0.5, 1.4, 1.8, 0.07, 0.065, 0.06, 0.9, { kind: FIRE, heat: 1 }); }); } }
    if (this.debris.length) { for (const d of this.debris) if (d.life <= 0) { this.last.delete(d.id); B.cut(d.id); } this.debris = this.debris.filter(d => d.life > 0); }
    if (dt > 0 && this.fires.length) { for (const b of this.fires) { const life = clampN((b.end - t) / 30, 0.15, 1); b.acc += dt * 8 * b.k; while (b.acc >= 1) { b.acc--; v0.set(R() * 6, 0, R() * 6).add(b.p); const q = U(0.05, 0.09); S.emit(t, v0, Z0.set(R() * 2, U(4, 9), R() * 2), U(0.9, 1.7), 2.2 * b.k, 3.4 * b.k, q, q, q, 0.95 * life, { kind: FIRE, heat: 1.05, rise: 5 }); if (Math.random() < 0.75) S.emit(t, v0, Z0.set(R() * 3 + 2, U(14, 24), R() * 3), U(9, 15), 3 * b.k, U(18, 28) * b.k, q, q * 0.95, q * 0.9, 0.7 * life, { drag: 0.7, rise: 5, turb: 1.2 }); } } this.fires = this.fires.filter(b => b.end > t); }
    if (this.later.length) { for (const l of this.later) if (t >= l.at) this.burst(t, l.p); this.later = this.later.filter(l => t < l.at); }
    this.flash.intensity *= 0.86; this.muz.intensity *= 0.5; S.flush(t, scale); B.flush(t, scale); if (this.last.size > 200) this.last.clear(); if (B.last.size > 260) B.last.clear();
  }
}

const clampN = (v, a, b) => Math.min(b, Math.max(a, v));
