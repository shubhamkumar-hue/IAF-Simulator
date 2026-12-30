import * as THREE from '../core/three.js';
import { ATMO_GLSL, atmo } from '../render/atmosphere.js';
import { gravelTexture, rockTexture } from './detail.js';

const N = 32;                                                    // cells per chunk side
const MAX_LEVEL = 8;

/** Open-sky fraction from how far each cell lies below its surroundings, at two scales. */
function bakeOcclusion({ size: n, mpp, h }) {
  const out = new Float32Array(n * n).fill(1), t = new Float32Array(n * n), u = new Float32Array(n * n);
  for (const [m, k] of [[90, 1.5], [450, 1.1]]) {
    const r = Math.max(1, Math.round(m / mpp)), w = 1 / (2 * r + 1);
    for (const [src, dst, st, nx] of [[h, t, 1, n], [t, u, n, 1]]) for (let j = 0; j < n; j++) { const o = j * nx; let s = 0; for (let i = -r; i <= r; i++) s += src[o + Math.max(i, 0) * st]; for (let i = 0; i < n; i++) { dst[o + i * st] = s * w; s += src[o + Math.min(i + r + 1, n - 1) * st] - src[o + Math.max(i - r, 0) * st]; } }
    for (let i = 0; i < n * n; i++) out[i] *= Math.min(1.12, Math.max(0.45, 1 - k * (u[i] - h[i]) / (r * mpp)));
  }
  return out;
}

/** Surface normals and sun shadows baked once per grid, so distant ridges keep full detail at any mesh LOD. */
function bakeSurface(grid, sun) {
  const sky = (grid.sky ??= bakeOcclusion(grid));
  const { size: n, mpp, h } = grid, px = new Uint8Array(n * n * 4), shade = new Float32Array(n * n);
  // sweep away from the sun: each cell inherits the shadow height of the cell nearer the sun
  const L = Math.hypot(sun.x, sun.z), sx = sun.x / L, sz = sun.z / L, tan = sun.y / L, xMajor = Math.abs(sx) > Math.abs(sz);
  const st = 1 / Math.max(Math.abs(sx), Math.abs(sz)), drop = st * mpp * tan, other = xMajor ? sz * st : sx * st, major = xMajor ? sx : sz;
  for (let a0 = 0; a0 < n; a0++) {
    const a = major > 0 ? n - 1 - a0 : a0, pa = a + Math.sign(major);
    for (let b = 0; b < n; b++) {
      const k = xMajor ? b * n + a : a * n + b; let s = -1e9;
      if (pa >= 0 && pa < n) { const pb = b + other, i = Math.floor(pb), f = pb - i; if (i >= 0 && i < n - 1) { const k0 = xMajor ? i * n + pa : pa * n + i, k1 = xMajor ? k0 + n : k0 + 1; s = shade[k0] * (1 - f) + shade[k1] * f - drop; } }
      shade[k] = Math.max(s, h[k]);
    }
  }
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const k = j * n + i, x0 = i ? k - 1 : k, x1 = i < n - 1 ? k + 1 : k, z0 = j ? k - n : k, z1 = j < n - 1 ? k + n : k;
    const dx = (h[x1] - h[x0]) / (2 * mpp), dz = (h[z1] - h[z0]) / (2 * mpp), l = 1 / Math.sqrt(dx * dx + dz * dz + 1), p = k * 4;
    px[p] = (-dx * l * 0.5 + 0.5) * 255; px[p + 1] = (-dz * l * 0.5 + 0.5) * 255;
    px[p + 2] = Math.max(0, 1 - (shade[k] - h[k]) / (mpp * 0.35)) * 255; px[p + 3] = Math.min(1, sky[k]) * 255;
  }
  const t = new THREE.DataTexture(px, n, n); t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true; return t;
}

const VERT = `varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
const FRAG = ATMO_GLSL + /* glsl */`
uniform sampler2D tC, tF, tN, tSC, tSF, tG, tR; uniform vec4 uC, uF; uniform float uTime, uSat, uAO; varying vec3 vW;
/** One layer of ground texture: stones on the flats, fractured rock on slopes. k is repeats per metre. Returns slope xy, brightness, height. */
vec4 ground(vec2 p, vec2 gx, vec2 gy, float k, float rock) {
  p *= k; gx *= k; gy *= k; vec4 a = vec4(0.5), b = vec4(0.5);
  if (rock < 0.98) a = textureGrad(tG, p, gx, gy);
  if (rock > 0.02) b = textureGrad(tR, p, gx, gy);
  return mix(a, b, rock) - 0.5;
}
void main() {
  vec2 cu = (vW.xz - uC.xy) * uC.z, fu = (vW.xz - uF.xy) * uF.z, e = min(fu, 1.0 - fu);
  float inF = smoothstep(0.0, 0.05, min(e.x, e.y)), dist = length(vW - cameraPosition), H = vW.y;
  vec2 cx = dFdx(cu), cy = dFdy(cu), fx = dFdx(fu), fy = dFdy(fu), px = dFdx(vW.xz), py = dFdy(vW.xz); float hx = dFdx(H), hy = dFdy(H);
  vec4 s = vec4(0.0); vec3 alb = vec3(0.0);
  if (inF < 1.0) { s = textureGrad(tC, cu, cx, cy); if (uSat > 0.0) alb = textureGrad(tSC, cu, cx, cy).rgb; }
  if (inF > 0.0) { s = mix(s, textureGrad(tF, fu, fx, fy), inF); if (uSat > 0.0) alb = mix(alb, textureGrad(tSF, fu, fx, fy).rgb, inF); }
  vec3 n; n.xz = s.rg * 2.0 - 1.0; n.y = sqrt(max(1.0 - dot(n.xz, n.xz), 0.02));
  float slope = 1.0 - n.y, rough = smoothstep(0.015, 0.16, slope);
  vec4 a = texture2D(tN, vW.xz / 5200.0), b = texture2D(tN, vW.xz / 640.0);

  // colour: satellite reflectance; a plain rock and gravel palette stands in until it has loaded
  float water = 0.0, green = 0.0, snowSat = 0.0, deep = 0.0;
  if (uSat < 1.0) {
    vec3 rock = mix(vec3(0.17, 0.125, 0.09), vec3(0.24, 0.18, 0.125), sin(H * 0.012 + a.b * 9.0) * 0.5 + 0.5);
    alb = mix(mix(mix(vec3(0.24, 0.20, 0.15), vec3(0.31, 0.26, 0.19), b.g), rock, rough), alb, uSat);
  }
  if (uSat > 0.0) {
    float lum = dot(alb, vec3(0.3, 0.55, 0.15)), mx = max(alb.r, alb.b);
    float bl = (alb.b - alb.r) / (lum + 0.01); water = smoothstep(0.08, 0.36, bl) * (1.0 - smoothstep(0.22, 0.4, lum)); deep = smoothstep(0.7, 1.2, bl);
    green = smoothstep(0.04, 0.24, (alb.g - mx) / (alb.g + 0.01)) * (1.0 - water);
    snowSat = smoothstep(0.38, 0.56, lum) * smoothstep(0.42, 0.24, slope);
  }
  float dry = (1.0 - water) * (1.0 - green);

  // relief and texture finer than the elevation data, one octave per range band
  float f1 = 1.0 - smoothstep(9000.0, 26000.0, dist), f2 = 1.0 - smoothstep(1800.0, 6500.0, dist), f3 = 1.0 - smoothstep(260.0, 1100.0, dist), f4 = 1.0 - smoothstep(35.0, 170.0, dist);
  float wall = smoothstep(0.26, 0.46, slope), tone = 0.0, ht = 0.0; vec3 q = vec3(0.0);
  vec2 wp = abs(n.x) > abs(n.z) ? vec2(vW.z, H * 0.7) : vec2(vW.x, H * 0.7), wx = abs(n.x) > abs(n.z) ? vec2(px.y, hx * 0.7) : vec2(px.x, hx * 0.7), wy = abs(n.x) > abs(n.z) ? vec2(py.y, hy * 0.7) : vec2(py.x, hy * 0.7);
  vec3 wa = abs(n.x) > abs(n.z) ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0);
  if (f1 > 0.0) {
    const mat2 R = mat2(0.8, 0.6, -0.6, 0.8);                    // turn each octave so repeats never line up
    vec4 d = ground(R * vW.xz, R * px, R * py, 1.0 / 1130.0, 1.0); d.xy = d.xy * R; float w = f1 * mix(0.1, 0.8, rough); q += vec3(d.x, 0.0, d.y) * w; tone += d.z * f1 * mix(0.6, 0.95, rough);
  }
  if (f2 > 0.0) {
    const mat2 R = mat2(0.28, 0.96, -0.96, 0.28); vec4 d;
    if (wall < 1.0) { d = ground(R * vW.xz, R * px, R * py, 1.0 / 163.0, max(rough, 0.3)); d.xy = d.xy * R; float w = f2 * (1.0 - wall) * mix(0.16, 0.9, rough); q += vec3(d.x, 0.0, d.y) * w; tone += d.z * f2 * (1.0 - wall) * 1.5; }
    if (wall > 0.0) { d = ground(wp, wx, wy, 1.0 / 210.0, 1.0); q += (wa * d.x + vec3(0.0, d.y, 0.0)) * f2 * wall * 0.9; tone += d.z * f2 * wall; }
  }
  if (f3 > 0.0) {
    vec4 d; float rk = smoothstep(0.3, 0.8, rough);
    if (wall < 1.0) { d = ground(vW.xz, px, py, 1.0 / 21.0, rk * 0.8); q += vec3(d.x, 0.0, d.y) * f3 * (1.0 - wall) * mix(0.35, 0.8, rk); tone += d.z * f3 * (1.0 - wall) * 1.5; ht = d.a; }
    if (wall > 0.0) { d = ground(wp, wx, wy, 1.0 / 27.0, 1.0); q += (wa * d.x + vec3(0.0, d.y, 0.0)) * f3 * wall * 0.8; tone += d.z * f3 * wall; }
  }
  if (f4 > 0.0) { const mat2 R = mat2(0.96, 0.28, -0.28, 0.96); vec4 d = ground(R * vW.xz, R * px, R * py, 1.0 / 3.1, wall); d.xy = d.xy * R; q += vec3(d.x, 0.0, d.y) * f4 * 0.55; tone += d.z * f4 * 1.2; }
  vec3 nb = n; n = normalize(n + q * dry * 1.15);
  alb *= clamp(1.0 + tone * mix(0.35, 1.0, dry) * 1.15, 0.35, 1.9);
  alb *= 0.87 + 0.26 * mix(a.r, b.b, 0.5);
  alb = mix(alb, alb * vec3(0.80, 0.76, 0.75), smoothstep(0.2, 0.5, slope) * dry * (1.0 - snowSat));
  // groves: dark crowns with sunlit tops over paler fields
  if (green > 0.01 && f1 > 0.0) {
    vec4 c = texture2D(tN, vW.xz / 210.0), d = texture2D(tN, vW.zx / 58.0); float crown = smoothstep(0.42, 0.62, c.r * 0.5 + d.g * 0.5);
    alb = mix(alb, alb * mix(vec3(1.45, 1.3, 1.25), vec3(0.55, 0.62, 0.55), crown), green * f1 * 0.8);
    n = normalize(n + vec3(c.r + d.r - 1.0, 0.0, c.g + d.b - 1.0) * green * f2 * 0.9);
  }
  // snow: what the satellite saw, plus fresh snow above a ragged line, thin on steep and sunny faces
  float line = 5380.0 + (a.b - 0.5) * 700.0 + (b.g - 0.5) * 380.0 + nb.z * 620.0 - tone * 260.0;
  float snow = smoothstep(line, line + 260.0, H) * (1.0 - smoothstep(0.17, 0.34, slope + (b.r - 0.5) * 0.2 - tone * 0.12)); snow = max(snow * (1.0 - water), snowSat);
  alb = mix(alb, vec3(0.70, 0.73, 0.78) * (0.92 + 0.16 * b.g), snow); n = normalize(mix(n, nb, snow * 0.6));
  alb *= 1.0 - 0.4 * smoothstep(0.02, 0.5, water) * (1.0 - snow);       // damp bank

  float ao = mix(1.0, s.a, uAO), sh = smoothstep(0.12, 0.88, s.b + tone * 0.18 * s.b), mu = dot(n, uSun);
  // stony ground is matte: a little light wraps past the terminator and grazing light stays strong
  float sun = max(mu, 0.0) * sh * mix(1.0, ao, 0.35);
  vec3 lit = alb * (uAmb * ao * (0.26 + 0.24 * n.y) + uSunCol * uPower * (sun * 0.7 + 0.045 * max(uSun.y, 0.0) * (1.15 - n.y) * ao));
  if (water > 0.01) {
    vec3 v = normalize(vW - cameraPosition); float calm = 1.0 - smoothstep(1500.0, 14000.0, dist);
    vec2 w = (texture2D(tN, vW.xz / 97.0 + uTime * 0.008).rg + texture2D(tN, vW.zx / 23.0 - uTime * 0.021).gr - 1.0) * (0.03 + 0.07 * calm);
    vec3 wn = normalize(vec3(w.x, 1.0, w.y)), r = reflect(v, wn); r.y = abs(r.y); float fr = 0.02 + 0.98 * pow(1.0 - max(dot(-v, wn), 0.0), 5.0); fr *= mix(0.45, 0.9, calm);
    vec3 body = mix(vec3(0.088, 0.108, 0.092), vec3(0.008, 0.042, 0.068), deep) * (0.9 + 0.5 * (b.r - 0.5));   // glacial silt; clear deep lakes
    vec3 wc = body * (uAmb * 0.5 + uSunCol * uPower * 0.7 * max(uSun.y, 0.0) * sh);
    float hot = max(dot(r, uSun), 0.0); vec3 rim = vec3(0.21, 0.18, 0.145) * (uAmb * 0.4 + uSunCol * uPower * 0.25 * max(uSun.y + 0.1, 0.0));   // low rays meet the valley walls, not sky
    wc = mix(wc, mix(rim, skyColor(normalize(r)), smoothstep(0.04, 0.32, r.y)), fr) + uSunCol * uPower * (pow(hot, 900.0) * 5.0 + pow(hot, 90.0) * 0.22) * sh * (0.15 + fr);
    lit = mix(lit, wc, smoothstep(0.3, 0.8, water));
  }
  gl_FragColor = vec4(aerial(lit, cameraPosition, vW), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** Quadtree of terrain chunks, split by distance and built a few per frame so flight never hitches. */
export class TerrainView {
  constructor(hf, noise) {
    this.hf = hf; this.group = new THREE.Group(); this.nodes = new Map(); this.size = hf.half * 2 - 400; this.detail = 2.2; this.budget = 6;
    const c = hf.coarse, f = hf.fine;
    this.mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: { ...atmo, tC: { value: null }, tF: { value: null }, tN: { value: noise }, uTime: { value: 0 }, tSC: { value: null }, tSF: { value: null }, tG: { value: gravelTexture() }, tR: { value: rockTexture() }, uSat: { value: 0 }, uAO: { value: 1 },
      uC: { value: new THREE.Vector4(c.ox, c.oz, 1 / (c.size * c.mpp), 0) }, uF: { value: new THREE.Vector4(f.ox, f.oz, 1 / (f.size * f.mpp), 0) } } });
    this.index = this.makeIndex(); this.loadImagery();
  }
  /** Satellite reflectance (see tools/grade_imagery.mjs), decoded off the main thread; the plain palette stays if it cannot be loaded. */
  async loadImagery() {
    const get = async (url, u) => {
      const b = await createImageBitmap(await (await fetch(url)).blob(), { colorSpaceConversion: 'none' }), t = new THREE.Texture(b);
      t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true; t.onUpdate = () => { b.close(); t.onUpdate = null; };
      this.mat.uniforms[u].value = t;
    };
    try { await Promise.all([get('data/ladakh_alb.jpg', 'tSC'), get('data/leh_alb.jpg', 'tSF')]); this.sat = true; } catch (e) { console.warn('Satellite imagery not loaded', e); }
  }
  light() {
    for (const k of ['tC', 'tF']) this.mat.uniforms[k].value?.dispose();
    this.mat.uniforms.tC.value = bakeSurface(this.hf.coarse, atmo.uSun.value); this.mat.uniforms.tF.value = bakeSurface(this.hf.fine, atmo.uSun.value);
  }
  makeIndex() {
    const id = [], W = N + 3;                                    // one skirt ring hides cracks between levels
    for (let j = 0; j < W - 1; j++) for (let i = 0; i < W - 1; i++) { const a = j * W + i; id.push(a, a + W, a + 1, a + 1, a + W, a + W + 1); }
    return new THREE.BufferAttribute(new Uint16Array(id), 1);
  }
  build(x, z, s) {
    const W = N + 3, p = new Float32Array(W * W * 3), hf = this.hf, st = s / N, drop = s * 0.05 + 12; let lo = 1e9, hi = -1e9;
    const cy = hf.height(x + s / 2, z + s / 2);
    for (let j = 0, k = 0; j < W; j++) for (let i = 0; i < W; i++, k += 3) {
      const ci = Math.min(Math.max(i - 1, 0), N), cj = Math.min(Math.max(j - 1, 0), N), edge = ci !== i - 1 || cj !== j - 1;
      const h = hf.height(x + ci * st, z + cj * st) - (edge ? drop : 0); lo = Math.min(lo, h); hi = Math.max(hi, h);
      p[k] = ci * st - s / 2; p[k + 1] = h - cy; p[k + 2] = cj * st - s / 2;
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setIndex(this.index);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, (lo + hi) / 2 - cy, 0), Math.hypot(s * 0.7072, (hi - lo) / 2));
    const m = new THREE.Mesh(g, this.mat); m.position.set(x + s / 2, cy, z + s / 2); m.updateMatrixWorld(); m.matrixAutoUpdate = false; this.group.add(m); return m;
  }
  update(cam, time, all = false) {
    const U = this.mat.uniforms; U.uTime.value = time; if (this.sat && U.uSat.value < 1) U.uSat.value = Math.min(1, U.uSat.value + 0.04); this.left = all ? 1e9 : this.budget; const seen = new Set(), h = this.size / 2;
    const visit = (x, z, s, l) => {
      const key = l + ':' + Math.round((x + h) / s) + ':' + Math.round((z + h) / s); seen.add(key);
      let n = this.nodes.get(key);
      if (!n) { if (this.left <= 0 && l > 0) return false; this.left--; n = { mesh: this.build(x, z, s), used: 0 }; n.mesh.visible = false; this.nodes.set(key, n); }
      n.used = time;
      const cx = Math.max(Math.abs(cam.x - x - s / 2) - s / 2, 0), cz = Math.max(Math.abs(cam.z - z - s / 2) - s / 2, 0), dist = Math.hypot(cx, cz, Math.max(0, cam.y - n.mesh.position.y) * 0.8);
      const inFine = Math.abs(x + s / 2) < this.hf.fineHalf && Math.abs(z + s / 2) < this.hf.fineHalf;
      if (l < (inFine ? MAX_LEVEL : MAX_LEVEL - 2) && dist < s * this.detail) {
        const q = s / 2, kids = [[x, z], [x + q, z], [x, z + q], [x + q, z + q]].map(([a, b]) => [a, b, visit(a, b, q, l + 1)]);
        if (kids.every(k => k[2])) { n.mesh.visible = false; return true; }
        for (const [a, b] of kids) this.hide(a, b, q, l + 1);     // children still streaming in: keep the parent
      }
      n.mesh.visible = true; return true;
    };
    visit(-h, -h, this.size, 0);
    if (this.nodes.size > 900) for (const [k, n] of this.nodes) if (!seen.has(k)) { this.group.remove(n.mesh); n.mesh.geometry.dispose(); this.nodes.delete(k); }
    for (const [k, n] of this.nodes) if (!seen.has(k)) n.mesh.visible = false;
  }
  hide(x, z, s, l) {
    const h = this.size / 2, n = this.nodes.get(l + ':' + Math.round((x + h) / s) + ':' + Math.round((z + h) / s)); if (!n) return;
    n.mesh.visible = false; if (l < MAX_LEVEL) { const q = s / 2; for (const [a, b] of [[x, z], [x + q, z], [x, z + q], [x + q, z + q]]) this.hide(a, b, q, l + 1); }
  }
}
