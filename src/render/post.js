import * as THREE from '../core/three.js';

const VERT = `varying vec2 vU; void main(){ vU = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const LEVELS = 6;
/**
 * Camera pipeline for the high graphics setting: the world is drawn in HDR with multisampling, then bright light blooms,
 * the jet exhaust shimmers, and the picture is tone-mapped, sharpened and lightly graded, as a real lens and sensor would.
 * The internal resolution follows the frame rate, so slower graphics chips stay smooth.
 */
export class Post {
  constructor(renderer) {
    this.r = renderer; this.scale = 1; this.slow = 0; this.fast = 0; this.w = this.h = 0;
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); this.quad.frustumCulled = false; this.scene = new THREE.Scene(); this.scene.add(this.quad);
    const opt = { type: THREE.HalfFloatType, depthBuffer: false, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter };
    this.hdr = new THREE.WebGLRenderTarget(4, 4, { ...opt, depthBuffer: true, samples: 4 });
    this.down = Array.from({ length: LEVELS }, () => new THREE.WebGLRenderTarget(4, 4, opt)); this.up = Array.from({ length: LEVELS - 1 }, () => new THREE.WebGLRenderTarget(4, 4, opt));
    const mk = (u, f) => new THREE.ShaderMaterial({ uniforms: u, vertexShader: VERT, fragmentShader: f, depthTest: false, depthWrite: false });
    // dual filter: five taps down, eight up, wide and smooth for very little work
    this.mDown = mk({ t: { value: null }, px: { value: new THREE.Vector2() }, first: { value: 0 } }, `uniform sampler2D t; uniform vec2 px; uniform float first; varying vec2 vU;
      vec3 s(vec2 o){ vec3 c = texture2D(t, vU + o * px).rgb; c = all(greaterThanEqual(c, vec3(0.0))) ? min(c, vec3(48.0)) : vec3(0.0);   /* rejects NaN */ if (first > 0.5) { float l = max(c.r, max(c.g, c.b)); c *= smoothstep(0.9, 2.6, l) / (1.0 + l * 0.02); } return c; }
      void main(){ gl_FragColor = vec4((s(vec2(0.0)) * 4.0 + s(vec2(1.0)) + s(vec2(-1.0)) + s(vec2(1.0, -1.0)) + s(vec2(-1.0, 1.0))) / 8.0, 1.0); }`);
    this.mUp = mk({ t: { value: null }, b: { value: null }, px: { value: new THREE.Vector2() }, k: { value: 0.8 } }, `uniform sampler2D t, b; uniform vec2 px; uniform float k; varying vec2 vU; vec3 s(float x, float y){ return texture2D(t, vU + vec2(x, y) * px).rgb; }
      void main(){ vec3 c = (s(-2.0, 0.0) + s(2.0, 0.0) + s(0.0, 2.0) + s(0.0, -2.0) + 2.0 * (s(1.0, 1.0) + s(-1.0, 1.0) + s(1.0, -1.0) + s(-1.0, -1.0))) / 12.0; gl_FragColor = vec4(texture2D(b, vU).rgb + c * k, 1.0); }`);
    this.mOut = mk({ t: { value: null }, b: { value: null }, wide: { value: null }, px: { value: new THREE.Vector2() }, asp: { value: 1 }, time: { value: 0 }, bloom: { value: 0.075 }, sun: { value: new THREE.Vector3() }, hA: { value: new THREE.Vector3() }, hB: { value: new THREE.Vector3() }, heat: { value: 0 }, plain: { value: 0 } },
      `uniform sampler2D t, b, wide; uniform vec2 px; uniform float asp, time, bloom, heat, plain; uniform vec3 sun, hA, hB; varying vec2 vU;
      float h1(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
      float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h1(i), h1(i + vec2(1, 0)), f.x), mix(h1(i + vec2(0, 1)), h1(i + 1.0), f.x), f.y); }
      void main(){
        vec2 u = vU;
        if (heat > 0.001) {                                                  // hot exhaust bends the light behind the nozzle
          vec2 s = vec2(asp, 1.0), a = hA.xy * s, d = hB.xy * s - a, p = u * s - a; float L = max(dot(d, d), 1e-6), k = clamp(dot(p, d) / L, 0.0, 1.0), r = length(p - d * k) / mix(hA.z, hB.z, k);
          float m = (1.0 - smoothstep(0.25, 1.0, r)) * smoothstep(0.0, 0.1, k) * (1.0 - k) * heat;
          if (m > 0.001) { vec2 q = p / hA.z * 1.6 - normalize(d) * time * 9.0; u += (vec2(vn(q), vn(q + 17.3)) - 0.5) * m * hA.z * 0.28 / s; }
        }
        vec3 c = texture2D(t, u).rgb;
        // contrast-limited sharpening, in a compressed range so highlights do not ring
        vec3 n = texture2D(t, u + vec2(0.0, px.y)).rgb, e = texture2D(t, u + vec2(px.x, 0.0)).rgb, w = texture2D(t, u - vec2(px.x, 0.0)).rgb, o = texture2D(t, u - vec2(0.0, px.y)).rgb;
        vec3 lo = min(c, min(min(n, e), min(w, o))), hi = max(c, max(max(n, e), max(w, o))); vec3 amt = clamp((c * 4.0 - n - e - w - o) * 0.22 / (1.0 + hi), -0.12, 0.12); c = clamp(c + amt, lo * 0.94, hi * 1.06);
        if (plain < 0.5) {
          c += texture2D(b, u).rgb * bloom;
          if (sun.z > 0.0) {                                                 // veiling glare and faint ghosts, only as strong as the sun that really shows
            vec3 g = min(texture2D(wide, sun.xy).rgb, vec3(6.0)) * sun.z; vec2 v = (u - sun.xy) * vec2(asp, 1.0); c += g * 0.016 / (0.12 + dot(v, v) * 3.0);
            vec2 ax = vec2(0.5) - sun.xy; for (int i = 0; i < 3; i++) { float k = 1.35 + float(i) * 0.42, rr = 0.035 + float(i) * 0.03; float q = length((u - sun.xy - ax * k) * vec2(asp, 1.0)) / rr; c += g * (i == 1 ? vec3(0.5, 0.9, 0.7) : vec3(0.9, 0.65, 0.5)) * 0.0022 * (1.0 - smoothstep(0.82, 1.0, q)) * (0.4 + 0.6 * q); }
          }
          vec2 q = (vU - 0.5) * vec2(1.0, 0.85); c *= 1.0 - dot(q, q) * 0.42;
        }
        gl_FragColor = vec4(max(c, 0.0), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        gl_FragColor.rgb += (h1(gl_FragCoord.xy + fract(time) * 61.0) - 0.5) * 0.012;   // sensor grain, which also hides banding in the sky
      }`);
  }
  /** Width and height of the canvas in device pixels. */
  size(w, h) { this.cw = w; this.ch = h; this.fit(); }
  fit() {
    const w = Math.max(8, Math.round(this.cw * this.scale)), h = Math.max(8, Math.round(this.ch * this.scale)); if (w === this.w && h === this.h) return; this.w = w; this.h = h; this.hdr.setSize(w, h);
    for (let i = 0, a = w, b = h; i < LEVELS; i++) { a = Math.max(2, a >> 1); b = Math.max(2, b >> 1); this.down[i].setSize(a, b); this.up[i]?.setSize(a, b); }
  }
  /**
   * Lower the internal resolution when frames run late, and raise it again when there is headroom. A drop that does not
   * buy speed is undone: the limit is then the processor or a capped display (on battery, say), and only sharpness is lost.
   */
  adapt(dt) {
    if (dt > 0.09) return; this.avg = (this.avg ?? 0.016) * 0.96 + dt * 0.04; this.hold = Math.max(0, (this.hold ?? 0) - dt);
    if (this.trial) { if ((this.trial.t += dt) < 1.6) return; const { was, from } = this.trial; this.trial = null; if (this.avg > was * 0.93) { this.scale = from; this.hold = 25; this.fit(); } return; }
    this.slow = this.avg > 0.0215 ? this.slow + dt : 0; this.fast = this.avg < 0.0178 ? this.fast + dt : 0; if (this.hold) return;
    if (this.slow > 1.2 && this.scale > 0.65) { this.trial = { t: 0, was: this.avg, from: this.scale }; this.scale = Math.max(0.6, this.scale - 0.15); this.slow = 0; this.fit(); }
    else if (this.fast > 10 && this.scale < 1) { this.scale = Math.min(1, this.scale + 0.15); this.fast = 0; this.hold = 5; this.fit(); }
  }
  begin() { this.r.setRenderTarget(this.hdr); this.r.clear(); }
  pass(m, to) { this.quad.material = m; this.r.setRenderTarget(to); this.r.render(this.scene, this.cam); }
  /** opt: sun {x, y, k} in screen units, heat {a, b, k} from Post.exhaust, plain (thermal picture: no lens effects). */
  end(time, opt = {}) {
    const D = this.mDown.uniforms, U = this.mUp.uniforms, O = this.mOut.uniforms, d = this.down;
    if (!opt.plain) {
      for (let i = 0; i < LEVELS; i++) { const src = i ? d[i - 1] : this.hdr; D.t.value = src.texture; D.px.value.set(1 / src.width, 1 / src.height); D.first.value = i ? 0 : 1; this.pass(this.mDown, d[i]); }
      for (let i = LEVELS - 2; i >= 0; i--) { const src = i === LEVELS - 2 ? d[LEVELS - 1] : this.up[i + 1]; U.t.value = src.texture; U.b.value = d[i].texture; U.px.value.set(0.5 / src.width, 0.5 / src.height); this.pass(this.mUp, this.up[i]); }
    }
    O.t.value = this.hdr.texture; O.b.value = this.up[0].texture; O.wide.value = d[3].texture; O.px.value.set(1 / this.w, 1 / this.h); O.asp.value = this.w / this.h; O.time.value = time % 1000; O.plain.value = opt.plain ? 1 : 0;
    O.sun.value.set(opt.sun?.x ?? 0, opt.sun?.y ?? 0, opt.sun?.k ?? 0); O.heat.value = opt.heat?.k ?? 0; if (opt.heat) { O.hA.value.copy(opt.heat.a); O.hB.value.copy(opt.heat.b); }
    this.pass(this.mOut, null);
  }
}

const v = new THREE.Vector3(), S = { x: 0, y: 0, k: 0 }, H = { a: new THREE.Vector3(), b: new THREE.Vector3(), k: 0 };
/** Where the sun sits on screen, fading out near the edges. */
export function sunOnScreen(cam, dir) {
  v.copy(dir).transformDirection(cam.matrixWorldInverse); if (v.z > -0.05) { S.k = 0; return S; }
  v.applyMatrix4(cam.projectionMatrix); S.x = v.x * 0.5 + 0.5; S.y = v.y * 0.5 + 0.5; const e = Math.max(Math.abs(v.x), Math.abs(v.y)); S.k = Math.min(1, Math.max(0, (1.02 - e) * 8)); return S;
}
/** Screen-space capsule covering the exhaust of a jet at pos/quat. `tail` = nozzle distance behind the origin. */
export function exhaust(cam, pos, quat, tail, k) {
  const at = (o, z, r) => { v.set(0, 0, z).applyQuaternion(quat).add(pos).applyMatrix4(cam.matrixWorldInverse); const d = -v.z; if (d < 2) return false; v.applyMatrix4(cam.projectionMatrix); o.set(v.x * 0.5 + 0.5, v.y * 0.5 + 0.5, r / d * cam.projectionMatrix.elements[5] * 0.5); return true; };
  H.k = at(H.a, tail + 0.4, 1.1) && at(H.b, tail + 17, 2.4) ? k : 0; return H;
}
