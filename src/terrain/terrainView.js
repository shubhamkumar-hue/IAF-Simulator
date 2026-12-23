import * as THREE from '../core/three.js';
import { ATMO_GLSL, atmo } from '../render/atmosphere.js';

const N = 32;                                                    // cells per chunk side
const MAX_LEVEL = 8;

/** Surface normals and sun shadows baked once per grid, so distant ridges keep full detail at any mesh LOD. */
function bakeSurface(grid, sun) {
  const { size: n, mpp, h, water } = grid, px = new Uint8Array(n * n * 4), shade = new Float32Array(n * n);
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
    px[p + 2] = Math.max(0, 1 - (shade[k] - h[k]) / (mpp * 0.35)) * 255; px[p + 3] = water[k] === 255 ? 0 : 255 - water[k] * 0.6;
  }
  const t = new THREE.DataTexture(px, n, n); t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true; return t;
}

const VERT = `varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
const FRAG = ATMO_GLSL + /* glsl */`
uniform sampler2D tC, tF, tN; uniform vec4 uC, uF; uniform float uTime; varying vec3 vW;
void main() {
  vec2 cu = (vW.xz - uC.xy) * uC.z, fu = (vW.xz - uF.xy) * uF.z;
  vec4 s = texture2D(tC, cu);
  vec2 e = min(fu, 1.0 - fu); float inF = smoothstep(0.0, 0.05, min(e.x, e.y));
  if (inF > 0.0) s = mix(s, texture2D(tF, clamp(fu, 0.0, 1.0)), inF);
  float dist = length(vW - cameraPosition), water = 1.0 - smoothstep(0.12, 0.42, s.a), moist = clamp((1.0 - s.a) / 0.45, 0.0, 1.0);
  vec3 n; n.xz = s.rg * 2.0 - 1.0; n.y = sqrt(max(1.0 - dot(n.xz, n.xz), 0.02));
  vec4 a = texture2D(tN, vW.xz / 5200.0), b = texture2D(tN, vW.xz / 640.0), c = texture2D(tN, vW.xz / 71.0), d = texture2D(tN, vW.xz / 9.0);
  float near = 1.0 - smoothstep(300.0, 2600.0, dist), mid = 1.0 - smoothstep(4000.0, 22000.0, dist), vnear = 1.0 - smoothstep(40.0, 420.0, dist);
  float slope = 1.0 - n.y, H = vW.y;
  // relief too small for the elevation data
  float rough = smoothstep(0.02, 0.3, slope);
  vec2 g = (vec2(b.r, texture2D(tN, vW.zx / 610.0 + 0.37).r) - 0.5) * mid * 1.0 + (vec2(c.r, texture2D(tN, vW.zx / 67.0 + 0.61).r) - 0.5) * near * 0.8;
  n = normalize(vec3(n.x + g.x * mix(0.1, 0.75, rough), n.y, n.z + g.y * mix(0.1, 0.75, rough)));
  // Ladakh palette: pale valley gravel, ochre and violet strata, dark cliffs, high snow
  vec3 gravel = mix(vec3(0.38, 0.29, 0.195), vec3(0.52, 0.42, 0.29), b.g);
  float strata = sin(H * 0.012 + a.b * 9.0 + b.b * 2.0) * 0.5 + 0.5;
  vec3 rock = mix(vec3(0.255, 0.155, 0.095), vec3(0.41, 0.265, 0.155), strata);
  rock = mix(rock, vec3(0.19, 0.12, 0.105), smoothstep(0.45, 0.75, a.g) * 0.6);
  rock = mix(rock, vec3(0.135, 0.105, 0.09), smoothstep(0.32, 0.62, slope));
  gravel *= 0.72; rock *= 0.6;
  vec3 col = mix(gravel, rock, smoothstep(0.012, 0.12, slope + (b.r - 0.5) * 0.07));
  // irrigated valley floors: meadow, dark willow and poplar groves, a pale shingle bank at the water's edge
  float green = smoothstep(0.12, 0.62, moist + (b.g - 0.5) * 0.7 + (c.g - 0.5) * 0.25 * near) * (1.0 - smoothstep(0.03, 0.14, slope)) * smoothstep(4700.0, 4100.0, H);
  vec3 meadow = mix(vec3(0.13, 0.215, 0.045), vec3(0.30, 0.33, 0.085), b.r);
  meadow = mix(meadow, vec3(0.045, 0.095, 0.03), smoothstep(0.52, 0.6, mix(b.g, c.g, 0.45)) * 0.85);
  col = mix(col, meadow, green * 0.95);
  col = mix(col, vec3(0.50, 0.48, 0.44) * (0.75 + 0.5 * d.r), smoothstep(0.86, 0.98, moist) * 0.8);
  col *= mix(1.0, 0.72 + 0.56 * c.g, near * 0.8) * mix(1.0, 0.75 + 0.5 * d.r, vnear * 0.7) * (0.82 + 0.36 * a.r);
  float line = 5230.0 + (a.b - 0.5) * 800.0 + (b.g - 0.5) * 420.0 + n.z * 520.0;
  float snow = smoothstep(line, line + 330.0, H) * (1.0 - smoothstep(0.16, 0.36, slope + (b.r - 0.5) * 0.22));
  col = mix(col, vec3(0.50, 0.55, 0.62) * (0.86 + 0.28 * b.g), snow);
  float sun = max(dot(n, uSun), 0.0) * smoothstep(0.1, 0.9, s.b);
  vec3 lit = col * (uAmb * (0.24 + 0.24 * n.y) + uSunCol * uPower * sun * 0.7 + vec3(0.05, 0.04, 0.03) * (1.0 - n.y));
  if (water > 0.01) {
    vec3 v = normalize(vW - cameraPosition); vec2 w = (texture2D(tN, vW.xz / 180.0 + uTime * 0.006).rg + texture2D(tN, vW.zx / 47.0 - uTime * 0.013).rg - 1.0) * 0.05 * (1.0 - smoothstep(2000.0, 25000.0, dist));
    vec3 wn = normalize(vec3(w.x, 1.0, w.y)), r = reflect(v, wn); float fr = 0.03 + 0.97 * pow(1.0 - max(dot(-v, wn), 0.0), 5.0);
    vec3 wc = mix(mix(vec3(0.015, 0.20, 0.27), vec3(0.05, 0.36, 0.36), smoothstep(4200.0, 3900.0, H)) * (0.55 + 0.5 * uSunCol.g * max(uSun.y + 0.25, 0.0)), skyColor(normalize(vec3(r.x, abs(r.y), r.z))), clamp(fr, 0.0, 1.0)) + uSunCol * pow(max(dot(r, uSun), 0.0), 220.0) * 3.0;
    lit = mix(lit, wc, water);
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
    this.mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: { ...atmo, tC: { value: null }, tF: { value: null }, tN: { value: noise }, uTime: { value: 0 },
      uC: { value: new THREE.Vector4(c.ox, c.oz, 1 / (c.size * c.mpp), 0) }, uF: { value: new THREE.Vector4(f.ox, f.oz, 1 / (f.size * f.mpp), 0) } } });
    this.index = this.makeIndex();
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
    this.mat.uniforms.uTime.value = time; this.left = all ? 1e9 : this.budget; const seen = new Set(), h = this.size / 2;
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
