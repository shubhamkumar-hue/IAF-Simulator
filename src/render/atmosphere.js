import * as THREE from '../core/three.js';
import { DEG } from '../core/math.js';
import { bakeSky, flatSky, LUT } from './skyscatter.js';
import { wispTexture } from './skynoise.js';
import { buildClouds } from './skyclouds.js';

const V = THREE.Vector3;
// `skyEl` is the sun height used to colour the air (lower than the light itself at dusk, for a warmer band); `air` = haze amount, `cloud` = cloud brightness.
export const TIMES = {
  morning: { name: 'Morning', az: 118, el: 24, sun: [1.0, 0.9, 0.74], power: 3.3, amb: [0.42, 0.55, 0.78], energy: 8.0, air: 1.0 },
  noon: { name: 'Midday', az: 165, el: 52, sun: [1.0, 0.97, 0.9], power: 3.6, amb: [0.45, 0.58, 0.8], energy: 8.0, air: 0.9 },
  dusk: { name: 'Last light', az: 262, el: 9, sun: [1.0, 0.56, 0.24], power: 3.1, amb: [0.34, 0.36, 0.52], energy: 12.0, air: 1.8, skyEl: 2.1, glow: 1.7, tint: [1.1, 0.93, 0.92] },
  // the "sun" is the moon: cold, low power, with stars in the sky shader
  night: { name: 'Night (moonlit)', az: 205, el: 38, sun: [0.55, 0.64, 0.85], power: 0.9, amb: [0.1, 0.13, 0.22], energy: 0.2, air: 1.0, tint: [0.62, 0.8, 1.0], floor: [0.0008, 0.0012, 0.0024], cloud: 0.5, night: true },
};
/** Uniforms shared by sky, terrain, clouds, water and particles so every surface fades into the same air. */
export const atmo = {
  uSun: { value: new V(0, 1, 0) }, uSunCol: { value: new V(1, 1, 1) }, uZenith: { value: new V() }, uHorizon: { value: new V() }, uAmb: { value: new V() }, uPower: { value: 3 }, uHaze: { value: 0.8 },
  uSkyT: { value: null }, uMie: { value: new V() }, uRay: { value: new V() }, uAero: { value: 0 }, uCloudK: { value: 1 },
};
const baked = {}, relight = new Set();
const bake = (key, t) => (baked[key] ??= bakeSky({ el: t.skyEl ?? t.el, turbidity: t.air, energy: t.energy, tint: t.tint, floor: t.floor }));
/** Infrared picture: cold black sky, warm ground. */
export function setFlir(on, key) {
  if (!on) return setTime(key);
  atmo.uZenith.value.set(0.01, 0.01, 0.01); atmo.uHorizon.value.set(0.17, 0.17, 0.17); atmo.uAmb.value.set(0.42, 0.42, 0.42); atmo.uSunCol.value.set(0.55, 0.55, 0.55);
  atmo.uSkyT.value = baked.flir ??= flatSky(0.17, 0.01); atmo.uMie.value.set(0, 0, 0); atmo.uRay.value.setScalar(9e-6); atmo.uAero.value = 0;
}
export function setTime(key) {
  const t = TIMES[key], b = bake(key, t);
  atmo.uSun.value.set(Math.sin(t.az * DEG) * Math.cos(t.el * DEG), Math.sin(t.el * DEG), -Math.cos(t.az * DEG) * Math.cos(t.el * DEG));
  atmo.uSunCol.value.fromArray(t.sun); atmo.uZenith.value.fromArray(b.zenith); atmo.uHorizon.value.fromArray(b.horizon); atmo.uAmb.value.fromArray(t.amb); atmo.uPower.value = t.power;
  atmo.uSkyT.value = b.tex; atmo.uMie.value.fromArray(b.mie).multiplyScalar(t.glow ?? 1); atmo.uRay.value.set(7.6e-6, 14e-6, 29e-6); atmo.uAero.value = 4.5e-6 * t.air; atmo.uCloudK.value = t.cloud ?? 1;
  for (const f of relight) f(key, atmo.uSun.value);
  return t;
}
/**
 * skyColor(dir): clear sky without the sun disc. aerial(colour, camera, point): what is left of a colour after the air in between,
 * plus the light that air scatters in. Blue is lost and gained first, so far ridges turn blue before they turn pale.
 */
export const ATMO_GLSL = /* glsl */`
uniform vec3 uSun, uSunCol, uZenith, uHorizon, uAmb, uMie, uRay; uniform float uPower, uHaze, uAero, uCloudK; uniform sampler2D uSkyT;
vec4 skyLut(vec3 d) {
  vec2 h = d.xz, s = uSun.xz; float ca = dot(h, s) / sqrt(max(dot(h, h) * dot(s, s), 1e-8));
  float u = (clamp(ca * 0.5 + 0.5, 0.0, 1.0) * ${LUT.W - 1}.0 + 0.5) / ${LUT.W}.0, v = (sqrt(clamp((d.y + 0.06) / 1.06, 0.0, 1.0)) * ${LUT.H - 1}.0 + 0.5) / ${LUT.H * 2}.0;
  float k = clamp((cameraPosition.y - 4500.0) / 7500.0, 0.0, 1.0);
  return mix(texture2D(uSkyT, vec2(u, v)), texture2D(uSkyT, vec2(u, v + 0.5)), k);
}
float hg(float mu, float g) { float q = 1.0 + g * g - 2.0 * g * mu; return (1.0 - g * g) / (12.566 * q * sqrt(q)); }
vec3 skyColor(vec3 d) { vec4 s = skyLut(d); float mu = dot(d, uSun); return s.rgb + uMie * s.a * (hg(mu, 0.76) * 0.85 + hg(mu, 0.95) * 0.15); }
/** Mean density factor along a segment for an exponential atmosphere of scale height H. */
float airMass(float a, float b, float H) { float x = (b - a) / H; return exp(-a / H) * (abs(x) < 0.01 ? 1.0 - 0.5 * x : (1.0 - exp(-x)) / x); }
void aerialParts(vec3 cam, vec3 p, out vec3 T, out vec3 I) {
  vec3 v = p - cam; float dist = length(v); vec3 d = v / max(dist, 0.01); float a = max(cam.y, 0.0), b = max(p.y, 0.0);
  T = exp(-uHaze * dist * (uRay * airMass(a, b, 8000.0) + uAero * airMass(a, b, 3500.0)));
  vec4 s = skyLut(normalize(vec3(d.x, clamp(d.y * 0.3, -0.005, 0.12) + 0.008, d.z))); I = (s.rgb + uMie * s.a * hg(dot(d, uSun), 0.7)) * (1.0 - T);
}
vec3 aerial(vec3 c, vec3 cam, vec3 p) { vec3 T, I; aerialParts(cam, p, T, I); return c * T + I; }`;

const SKY_FRAG = /* glsl */`
varying vec3 vD; uniform sampler2D tW;
float h21(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
/** One jittered star per cell on the faces of a cube, drawn about a pixel wide with a power-law spread of brightness. */
vec3 stars(vec3 d, float n, float keep, float px) {
  vec3 a = abs(d); vec2 uv; float f; if (a.x > a.y && a.x > a.z) { uv = d.yz / a.x; f = d.x > 0.0 ? 1.0 : 2.0; } else if (a.y > a.z) { uv = d.xz / a.y; f = d.y > 0.0 ? 3.0 : 4.0; } else { uv = d.xy / a.z; f = d.z > 0.0 ? 5.0 : 6.0; }
  vec2 g = uv * n, c = floor(g), s = c + f * 517.0; float h = h21(s); if (h > keep) return vec3(0.0);
  vec2 o = 0.2 + 0.6 * vec2(h21(s + 7.7), h21(s + 13.1)); float r = length(g - c - o) / (n * px), m = h21(s + 31.7), b = pow(m, 14.0) * 2.0 + 0.03;
  return mix(vec3(1.0, 0.8, 0.62), vec3(0.72, 0.83, 1.0), h21(s + 3.3)) * b * exp(-r * r * 1.4);
}
/** High cirrus on a plane at 12.5 km: streaks along the jet stream, broken into patches. */
vec4 cirrus(vec3 d) {
  float up = 12500.0 - cameraPosition.y; if (up < 300.0 || d.y < 0.012) return vec4(0.0);
  vec2 p = (cameraPosition.xz + d.xz / (d.y + 0.02) * up) / 1000.0; p = mat2(0.82, 0.57, -0.57, 0.82) * p;
  float patchy = texture2D(tW, p * vec2(0.0045, 0.0062) + 0.13).r, veil = texture2D(tW, p * vec2(0.0022, 0.0035) + 0.61).r;
  vec2 q = p * vec2(0.010, 0.042) + (texture2D(tW, p * 0.011).r - 0.5) * 0.22; float s = texture2D(tW, q).b, f = texture2D(tW, q * vec2(2.3, 4.1) + 0.4).b;
  float a = smoothstep(0.55, 0.80, patchy) * smoothstep(0.58, 1.02, s * 0.70 + f * 0.36) * 0.7 + smoothstep(0.62, 0.85, veil) * 0.06 * s * s;
  float mu = dot(d, uSun); vec3 c = mix(uSunCol, vec3(1.0), 0.65 * smoothstep(0.17, 0.4, uSun.y)) * uPower * (0.30 + 0.9 * hg(mu, 0.6)) + uAmb * mix(0.22, 0.5, smoothstep(0.17, 0.4, uSun.y));
  return vec4(c * uCloudK, a * smoothstep(0.012, 0.16, d.y));
}
void main() {
  vec3 d = normalize(vD), c = skyColor(d); float mu = dot(d, uSun), px = max(length(fwidth(d)), 1e-5), night = 1.0 - smoothstep(0.8, 2.0, uPower), real = step(50.0, cameraPosition.y);
  float ang = acos(clamp(mu, -1.0, 1.0));
  if (night > 0.0) {
    float hi = smoothstep(-0.01, 0.22, d.y); vec3 gal = normalize(vec3(0.42, 0.48, -0.77)); float w = dot(d, gal), n = texture2D(tW, vec2(atan(d.x, d.z) * 0.6, w * 1.4)).r, n2 = texture2D(tW, d.xz * 1.3 + d.y).g;
    float band = exp(-w * w * 26.0) * smoothstep(0.25, 0.75, n) * (1.0 - 0.75 * smoothstep(0.52, 0.72, n2) * exp(-w * w * 160.0));
    float r = max(px, 0.0009); c += real * hi * (stars(d, 34.0, 0.4, r * 0.95) * 1.5 + stars(d, 110.0, 0.13 + band * 0.7, r * 0.7) * 0.45 + vec3(0.62, 0.72, 1.0) * band * 0.0065);
    // moon: a limb-darkened disc with maria, and a faint glow around it
    float R = 0.0105, q = ang / R; vec3 u = normalize(cross(uSun, vec3(0.0, 1.0, 0.0))), v = cross(u, uSun); vec2 m = vec2(dot(d, u), dot(d, v)) / R;
    float disc = 1.0 - smoothstep(1.0 - px / R, 1.0 + px / R, q), mare = smoothstep(0.42, 0.64, texture2D(tW, m * 0.105 + 0.37).r) * 0.6 + texture2D(tW, m * 0.3).g * 0.2;
    c = mix(c, vec3(1.0, 0.97, 0.9) * 1.7 * (1.0 - mare) * (0.75 + 0.25 * sqrt(max(1.0 - q * q, 0.0))), disc * real);
    c += vec3(0.5, 0.62, 0.85) * (0.05 * exp(-ang * 26.0) + 0.012 * exp(-ang * 6.0)) * (1.0 - disc);
  } else {
    float R = 0.0062, q = ang / R; vec3 sc = mix(uSunCol, vec3(1.0), 0.25);
    c += sc * real * (1.0 - smoothstep(0.92, 1.06, q)) * 42.0 * (0.45 + 0.55 * sqrt(max(1.0 - q * q, 0.0)));
    c += sc * uPower * (0.9 * exp(-ang * 70.0) + 0.10 * exp(-ang * 14.0));                          // aureole
  }
  vec4 ci = cirrus(d); c = mix(c, ci.rgb * exp(-0.3 / max(d.y + 0.05, 0.05) * uRay * 1e4) + c * 0.8, ci.a);
  c *= 1.0 + (h21(gl_FragCoord.xy) - 0.5) * 0.016;                                                // hides banding
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
export function makeSky() {
  const m = new THREE.ShaderMaterial({
    uniforms: { ...atmo, tW: { value: wispTexture() } }, depthWrite: false, depthTest: false, side: THREE.BackSide,
    vertexShader: `varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0); gl_Position = p.xyww; }`,
    fragmentShader: ATMO_GLSL + SKY_FRAG,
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

/** Cumulus field. `userData.puffs` lists the solid lobes of every cloud as [x, y, z, radius, seed]. */
export function makeClouds(rand, hf) {
  const sites = []; let n = 0;
  while (n < 70) {
    const x = (rand() - 0.5) * 210000, z = (rand() - 0.5) * 210000; if (Math.hypot(x, z) < 11000) continue; n++;
    const c = { x, z, u: rand(), w: rand(), a: rand() }; sites.push(c); for (let k = 0; k < 13 * 5; k++) rand();   // keeps the shared generator in step with later seeded placement
  }
  return buildClouds({ atmo, ATMO_GLSL, relight, sites, hf });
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
