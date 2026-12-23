import * as THREE from '../core/three.js';
import { DEG } from '../core/math.js';

const V = THREE.Vector3;
export const TIMES = {
  morning: { name: 'Morning', az: 118, el: 24, sun: [1.0, 0.9, 0.74], power: 3.3, zenith: [0.012, 0.125, 0.34], horizon: [0.46, 0.66, 0.76], amb: [0.42, 0.55, 0.78] },
  noon: { name: 'Midday', az: 165, el: 52, sun: [1.0, 0.97, 0.9], power: 3.6, zenith: [0.008, 0.105, 0.33], horizon: [0.38, 0.62, 0.78], amb: [0.45, 0.58, 0.8] },
  dusk: { name: 'Last light', az: 262, el: 9, sun: [1.0, 0.56, 0.24], power: 3.1, zenith: [0.05, 0.1, 0.27], horizon: [0.95, 0.47, 0.2], amb: [0.34, 0.36, 0.52] },
  // the "sun" is the moon: cold, low power, with stars in the sky shader
  night: { name: 'Night (moonlit)', az: 205, el: 38, sun: [0.55, 0.64, 0.85], power: 0.9, zenith: [0.0012, 0.0022, 0.0075], horizon: [0.012, 0.018, 0.036], amb: [0.1, 0.13, 0.22], night: true },
};
/** Uniforms shared by sky, terrain, clouds and water so every surface fades into the same air. */
export const atmo = { uSun: { value: new V(0, 1, 0) }, uSunCol: { value: new V(1, 1, 1) }, uZenith: { value: new V() }, uHorizon: { value: new V() }, uAmb: { value: new V() }, uPower: { value: 3 }, uHaze: { value: 1 / 95000 } };
/** Infrared picture: cold black sky, warm ground. */
export function setFlir(on, key) { if (!on) return setTime(key); atmo.uZenith.value.set(0.01, 0.01, 0.01); atmo.uHorizon.value.set(0.17, 0.17, 0.17); atmo.uAmb.value.set(0.42, 0.42, 0.42); atmo.uSunCol.value.set(0.55, 0.55, 0.55); }
export function setTime(key) {
  const t = TIMES[key];
  atmo.uSun.value.set(Math.sin(t.az * DEG) * Math.cos(t.el * DEG), Math.sin(t.el * DEG), -Math.cos(t.az * DEG) * Math.cos(t.el * DEG));
  atmo.uSunCol.value.fromArray(t.sun); atmo.uZenith.value.fromArray(t.zenith); atmo.uHorizon.value.fromArray(t.horizon); atmo.uAmb.value.fromArray(t.amb); atmo.uPower.value = t.power;
  return t;
}
export const ATMO_GLSL = /* glsl */`
uniform vec3 uSun, uSunCol, uZenith, uHorizon, uAmb; uniform float uPower, uHaze;
vec3 skyColor(vec3 d) {
  float h = max(d.y + 0.015, 0.0), mu = max(dot(d, uSun), 0.0);
  vec3 c = mix(uHorizon, uZenith, 1.0 - exp(-h * 4.2));
  c += uSunCol * (pow(mu, 5.0) * 0.16 * exp(-h * 2.5) + pow(mu, 60.0) * 0.18);
  return c;
}
vec3 aerial(vec3 c, vec3 cam, vec3 p) {
  vec3 v = p - cam; float dist = length(v); vec3 d = v / dist;
  float lo = min(cam.y, p.y), dens = exp(-max(0.5 * (cam.y + p.y) - 3000.0, 0.0) / 6500.0);
  float f = 1.0 - exp(-dist * uHaze * dens * 1.6);
  return mix(c, skyColor(normalize(vec3(d.x, abs(d.y) * 0.15 + 0.01, d.z))) * 0.94, clamp(f, 0.0, 1.0));
}`;

export function makeSky() {
  const m = new THREE.ShaderMaterial({
    uniforms: { ...atmo }, depthWrite: false, depthTest: false, side: THREE.BackSide,
    vertexShader: `varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0); gl_Position = p.xyww; }`,
    fragmentShader: ATMO_GLSL + `varying vec3 vD; void main(){ vec3 d = normalize(vD); vec3 c = skyColor(d); float mu = dot(d, uSun);
      c += uSunCol * smoothstep(0.99994, 0.99997, mu) * 30.0;
      float night = 1.0 - smoothstep(0.8, 2.0, uPower);
      if (night > 0.0) { vec3 q = floor(d * 420.0); float h = fract(sin(dot(q, vec3(12.9898, 78.233, 37.719))) * 43758.5453); float tw = fract(h * 91.7);
        c += vec3(0.85, 0.9, 1.0) * step(0.9975, h) * (0.35 + 0.65 * tw) * 0.5 * night * smoothstep(0.0, 0.12, d.y);
        c += uSunCol * smoothstep(0.9990, 0.9996, mu) * 0.4 * night; }        // moon halo
      gl_FragColor = vec4(c, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
  });
  const s = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 24), m); s.frustumCulled = false; s.renderOrder = -10; return s;
}

export function makeNoise(size = 256) {
  // tiling value noise: R fine, G medium, B broad, A cloud fbm
  const g = (n, seed) => { const a = new Float32Array(n * n); let s = seed; for (let i = 0; i < a.length; i++) { s = (s * 16807) % 2147483647; a[i] = s / 2147483647; } return a; };
  const lat = [8, 16, 32, 64, 128].map((n, i) => [n, g(n, 1234 + i * 77)]);
  const samp = (k, x, y) => { const [n, a] = lat[k], u = x * n / size, v = y * n / size, i = u | 0, j = v | 0, f = u - i, h = v - j, s = f * f * (3 - 2 * f), t = h * h * (3 - 2 * h), q = (a_, b) => a[(b % n) * n + (a_ % n)]; return (q(i, j) * (1 - s) + q(i + 1, j) * s) * (1 - t) + (q(i, j + 1) * (1 - s) + q(i + 1, j + 1) * s) * t; };
  const d = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const o = [0, 1, 2, 3, 4].map(k => samp(k, x, y)), i = (y * size + x) * 4;
    d[i] = (o[4] * 0.5 + o[3] * 0.3 + o[2] * 0.2) * 255; d[i + 1] = (o[2] * 0.6 + o[3] * 0.4) * 255; d[i + 2] = (o[0] * 0.55 + o[1] * 0.45) * 255; d[i + 3] = (o[0] * 0.45 + o[1] * 0.27 + o[2] * 0.16 + o[3] * 0.08 + o[4] * 0.04) * 255;
  }
  const t = new THREE.DataTexture(d, size, size); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; return t;
}

export function makeClouds(rand, hf) {
  const puffs = []; let n = 0;
  while (n < 70) {
    const x = (rand() - 0.5) * 210000, z = (rand() - 0.5) * 210000; if (Math.hypot(x, z) < 11000) continue; n++;
    const y = Math.max(7100, hf.height(x, z) + 1100) + rand() * 900, w = 1400 + rand() * 2600, ang = rand() * 3;
    for (let k = 0; k < 13; k++) { const u = (rand() - 0.5) * 2, r = 1 - u * u * 0.7; puffs.push([x + Math.cos(ang) * u * w * 1.5, y + rand() * 420 * r, z + Math.sin(ang) * u * w * 1.5 + (rand() - 0.5) * w * 0.7, (500 + rand() * 900) * r + 300, rand()]); }
  }
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
  g.setAttribute('aP', new THREE.InstancedBufferAttribute(new Float32Array(puffs.flatMap(p => p.slice(0, 4))), 4)); g.setAttribute('aS', new THREE.InstancedBufferAttribute(new Float32Array(puffs.map(p => p[4])), 1));
  const m = new THREE.ShaderMaterial({
    uniforms: { ...atmo, tN: { value: null } }, transparent: true, depthWrite: false,
    vertexShader: `attribute vec4 aP; attribute float aS; varying vec2 vU; varying vec3 vW; varying float vS, vF;
      void main(){ vec4 c = viewMatrix * vec4(aP.xyz, 1.0); float a = aS * 6.28; vec2 q = mat2(cos(a), sin(a), -sin(a), cos(a)) * position.xy; c.xy += vec2(q.x, q.y * 0.62) * aP.w; vU = position.xy; vS = aS; vW = aP.xyz + vec3(0.0, q.y * aP.w * 0.62, 0.0); vF = smoothstep(90.0, 700.0, length(c.xyz)); gl_Position = projectionMatrix * c; }`,
    fragmentShader: ATMO_GLSL + `uniform sampler2D tN; varying vec2 vU; varying vec3 vW; varying float vS, vF;
      void main(){ float r = length(vU); float n = texture2D(tN, vU * 0.21 + vS * 7.0).a, n2 = texture2D(tN, vU * 0.6 + vS * 3.0).a; float a = smoothstep(1.0, 0.25, r + (n - 0.5) * 1.1 + (n2 - 0.5) * 0.5); a *= 0.5 * vF; if (a < 0.01) discard;
      float up = clamp(0.5 + vU.y * 0.4 + (n - 0.5) * 0.9, 0.0, 1.0); vec3 col = uAmb * 0.75 + uSunCol * uPower * mix(0.12, 0.3, up); col = aerial(col, cameraPosition, vW); gl_FragColor = vec4(col, a);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
  });
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = 5; mesh.userData.puffs = puffs; return mesh;
}
/** How deep inside cloud a point is: 0 in clear air, 1 at the heart of a puff. Puffs are flattened like the sprites. */
export function cloudDensity(clouds, p) {
  let best = 0;
  for (const c of clouds.userData.puffs) {
    const dx = p.x - c[0], dy = (p.y - c[1] - 120) / 0.62, dz = p.z - c[2], r = c[3] * 1.05;
    if (Math.abs(dx) > r || Math.abs(dz) > r || Math.abs(dy) > r) continue;
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz) / r; if (d < 1) best = Math.max(best, 1 - d);
  }
  return Math.min(1, best * 1.8);
}
