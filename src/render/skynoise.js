import * as THREE from '../core/three.js';

// Procedural textures shared by sky, clouds and particle effects. Everything is built once on the CPU at start-up.
const lcg = s => () => (s = (s * 48271) % 2147483647) / 2147483647;
const fade = t => t * t * t * (t * (t * 6 - 15) + 10), lerp = (a, b, t) => a + (b - a) * t, clamp01 = v => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a, b, v) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };

/** Tiling 2D gradient noise with `n` cells per tile, roughly -0.7..0.7. */
function perlin2(n, seed) {
  const r = lcg(seed), g = new Float32Array(n * n * 2); for (let i = 0; i < n * n; i++) { const a = r() * 6.2832; g[i * 2] = Math.cos(a); g[i * 2 + 1] = Math.sin(a); }
  return (u, v) => {
    const x = u * n, y = v * n, i = Math.floor(x), j = Math.floor(y), f = x - i, h = y - j, i0 = ((i % n) + n) % n, j0 = ((j % n) + n) % n, i1 = (i0 + 1) % n, j1 = (j0 + 1) % n;
    const d = (a, b, dx, dy) => { const k = (b * n + a) * 2; return g[k] * dx + g[k + 1] * dy; }, s = fade(f), t = fade(h);
    return lerp(lerp(d(i0, j0, f, h), d(i1, j0, f - 1, h), s), lerp(d(i0, j1, f, h - 1), d(i1, j1, f - 1, h - 1), s), t);
  };
}
/** Tiling 2D cell noise: distance to the nearest feature point, 0 at a point, about 1 between cells. */
function worley2(n, seed) {
  const r = lcg(seed), p = new Float32Array(n * n * 2); for (let i = 0; i < p.length; i++) p[i] = r();
  return (u, v) => {
    const x = u * n, y = v * n, i = Math.floor(x), j = Math.floor(y); let m = 9;
    for (let b = -1; b < 2; b++) for (let a = -1; a < 2; a++) { const k = ((((j + b) % n) + n) % n * n + (((i + a) % n) + n) % n) * 2, dx = i + a + p[k] - x, dy = j + b + p[k + 1] - y; m = Math.min(m, dx * dx + dy * dy); }
    return Math.min(1, Math.sqrt(m));
  };
}
function worley3(n, seed) {
  const r = lcg(seed), p = new Float32Array(n * n * n * 3); for (let i = 0; i < p.length; i++) p[i] = r();
  return (u, v, w) => {
    const x = u * n, y = v * n, z = w * n, i = Math.floor(x), j = Math.floor(y), l = Math.floor(z); let m = 9;
    for (let c = -1; c < 2; c++) for (let b = -1; b < 2; b++) for (let a = -1; a < 2; a++) {
      const k = (((((l + c) % n) + n) % n * n + (((j + b) % n) + n) % n) * n + (((i + a) % n) + n) % n) * 3, dx = i + a + p[k] - x, dy = j + b + p[k + 1] - y, dz = l + c + p[k + 2] - z, d = dx * dx + dy * dy + dz * dz; if (d < m) m = d;
    }
    return Math.min(1, Math.sqrt(m));
  };
}
function tex2(d, w, h, repeat) { const t = new THREE.DataTexture(d, w, h); t.wrapS = t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = repeat ? 4 : 1; t.needsUpdate = true; return t; }

let wisp, atlas, billow;
/** Tiling 2D noise. R smooth fbm, G billows (inverted cells), B streaks for cirrus, A fine fbm. */
export function wispTexture(size = 256) {
  if (wisp) return wisp; const P = [4, 8, 16, 32, 64].map((n, i) => perlin2(n, 91 + i * 131)), Q = [3, 6, 12, 24, 48].map((n, i) => perlin2(n, 777 + i * 97)), W = [6, 12, 24].map((n, i) => worley2(n, 55 + i * 71)), d = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size, v = y / size, i = (y * size + x) * 4, wx = P[0](u + 0.31, v) * 0.16, wy = P[0](u, v + 0.57) * 0.16;
    d[i] = clamp01(0.5 + P[0](u, v) * 0.55 + P[1](u, v) * 0.3 + P[2](u, v) * 0.16 + P[3](u, v) * 0.08) * 255;
    d[i + 1] = clamp01(1.08 - (W[0](u, v) * 0.6 + W[1](u, v) * 0.32 + W[2](u, v) * 0.2)) * 255;
    let s = 0, a = 0.5; for (let k = 0; k < 5; k++) { s += (1 - Math.abs(Q[k](u + wx, v + wy)) * 2.4) * a; a *= 0.52; } d[i + 2] = clamp01(s * 0.98) * 255;
    d[i + 3] = clamp01(0.5 + P[2](u, v) * 0.5 + P[3](u, v) * 0.4 + P[4](u, v) * 0.3) * 255;
  }
  return (wisp = tex2(d, size, size, true));
}
/** 4 x 4 atlas of smoke puffs modelled as heaps of small spheres. RG normal, B thickness, A coverage height used for erosion. */
export function puffAtlas(cell = 160) {
  if (atlas) return atlas; const S = cell * 4, d = new Uint8Array(S * S * 4), r = lcg(4242), N = [8, 16, 32, 64].map((n, i) => perlin2(n, 17 + i * 31)), W = [28, 60].map((n, i) => worley2(n, 311 + i * 17)), h = new Float32Array(cell * cell);
  for (let c = 0; c < 16; c++) {
    const balls = []; for (let i = 0; i < 46; i++) { const a = r() * 6.2832, q = Math.sqrt(r()) * 0.62, s = (0.34 - q * 0.24) * (0.65 + r() * 0.6); balls.push([Math.cos(a) * q, Math.sin(a) * q, s, (r() - 0.35) * 0.5 * (1 - q)]); }
    for (let y = 0; y < cell; y++) for (let x = 0; x < cell; x++) {
      const nu = (x + (c % 4) * cell) / S, nv = (y + (c >> 2) * cell) / S, wx = N[1](nu, nv) * 0.13 + N[2](nu, nv) * 0.09 + N[3](nu, nv) * 0.05, wy = N[1](nv, nu) * 0.13 + N[2](nv, nu) * 0.09 + N[3](nv, nu) * 0.05, u = (x + 0.5) / cell * 2 - 1 + wx, v = (y + 0.5) / cell * 2 - 1 + wy; let m = 0;
      for (const b of balls) { const dx = u - b[0], dy = v - b[1], q = b[2] * b[2] - dx * dx - dy * dy; if (q > 0) { const z = Math.sqrt(q) + b[3] + 0.25; m = m <= 0 ? z : Math.max(m, z) + 0.03 * Math.max(0, 1 - Math.abs(m - z) / 0.1); } }
      const e = 1 - Math.hypot((x + 0.5) / cell * 2 - 1, (y + 0.5) / cell * 2 - 1); if (m > 0) m += (0.42 - W[0](nu, nv)) * 0.20 + (0.42 - W[1](nu, nv)) * 0.09; h[y * cell + x] = Math.max(0, m) * smooth(0.02, 0.3, e);
    }
    for (let y = 0; y < cell; y++) for (let x = 0; x < cell; x++) {
      const at = (a, b) => h[Math.min(cell - 1, Math.max(0, b)) * cell + Math.min(cell - 1, Math.max(0, a))], z = at(x, y), i = ((y + (c >> 2) * cell) * S + x + (c % 4) * cell) * 4;
      let gx = (at(x - 2, y) - at(x + 2, y)) * cell / 8 * 0.55, gy = (at(x, y - 2) - at(x, y + 2)) * cell / 8 * 0.55; const U = (x + 0.5) / cell * 2 - 1, W = (y + 0.5) / cell * 2 - 1; gx += U * 0.9; gy += W * 0.9; const l = Math.hypot(gx, gy, 0.75);
      let soft = 0; for (let b = -2; b < 3; b++) for (let a = -2; a < 3; a++) soft += at(x + a * 2, y + b * 2); soft /= 25;
      d[i] = (gx / l * 0.5 + 0.5) * 255; d[i + 1] = (gy / l * 0.5 + 0.5) * 255; d[i + 2] = clamp01(z * 1.25) * 255; d[i + 3] = clamp01(soft * 1.9) * 255;
    }
  }
  return (atlas = tex2(d, S, S, false));
}
/** Small tiling 3D noise for cloud detail. R coarse billows, G fine billows. 1 = bulge, 0 = crease. */
export function billowTexture(n = 48) {
  if (billow) return billow; const A = worley3(3, 9), B = worley3(6, 19), C = worley3(12, 29), d = new Uint8Array(n * n * n * 2); let i = 0;
  for (let z = 0; z < n; z++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const u = x / n, v = y / n, w = z / n, b = B(u, v, w); d[i++] = clamp01(1.05 - A(u, v, w) * 0.68 - b * 0.34) * 255; d[i++] = clamp01(1.05 - b * 0.55 - C(u, v, w) * 0.5) * 255; }
  const t = new THREE.Data3DTexture(d, n, n, n); t.format = THREE.RGFormat; t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.unpackAlignment = 1; t.needsUpdate = true; return (billow = t);
}
export { lcg, worley3, smooth, clamp01 };
