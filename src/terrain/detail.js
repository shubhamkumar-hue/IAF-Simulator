import * as THREE from '../core/three.js';

/** Small deterministic generator, so the ground looks the same on every start. */
const lcg = s => () => (s = (s * 16807) % 2147483647) / 2147483647;

/** Tiling value-gradient noise with an n x n lattice, sampled over [0,1)². */
function lattice(n, r) {
  const gx = new Float32Array(n * n), gy = new Float32Array(n * n); for (let i = 0; i < n * n; i++) { const a = r() * 6.2832; gx[i] = Math.cos(a); gy[i] = Math.sin(a); }
  return (u, v) => {
    u *= n; v *= n; const i = Math.floor(u), j = Math.floor(v), f = u - i, g = v - j, s = f * f * f * (f * (f * 6 - 15) + 10), t = g * g * g * (g * (g * 6 - 15) + 10);
    const c = (a, b, x, y) => { const k = (((b % n) + n) % n) * n + (((a % n) + n) % n); return gx[k] * x + gy[k] * y; };
    return ((c(i, j, f, g) * (1 - s) + c(i + 1, j, f - 1, g) * s) * (1 - t) + (c(i, j + 1, f, g - 1) * (1 - s) + c(i + 1, j + 1, f - 1, g - 1) * s) * t) * 1.5;
  };
}

function pack(h, alb, n, k) {
  const px = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = y * n + x, dx = h[y * n + (x + 1) % n] - h[y * n + (x + n - 1) % n], dy = h[((y + 1) % n) * n + x] - h[((y + n - 1) % n) * n + x], l = 1 / Math.hypot(dx * k, dy * k, 1);
    px[i * 4] = 127.5 - dx * k * l * 127; px[i * 4 + 1] = 127.5 - dy * k * l * 127; px[i * 4 + 2] = Math.min(255, Math.max(0, alb[i] * 255)); px[i * 4 + 3] = Math.min(255, Math.max(0, h[i] * 255));
  }
  const t = new THREE.DataTexture(px, n, n); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; return t;
}

/** Gravel plain: loose stones of many sizes over sand. RG slope, B brightness (0.5 is neutral), A height. */
export function gravelTexture(n = 512) {
  const r = lcg(7717), h = new Float32Array(n * n), a = new Float32Array(n * n), N = [8, 24, 80].map(k => lattice(k, r));
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const u = x / n, v = y / n, i = y * n + x, b = N[0](u, v), m = N[1](u, v), f = N[2](u, v); h[i] = 0.28 + b * 0.1 + m * 0.07 + f * 0.04; a[i] = 0.47 + b * 0.09 + m * 0.08 + f * 0.09 + (r() - 0.5) * 0.09; }
  for (let k = 0; k < 5200; k++) {
    const cx = r() * n, cy = r() * n, q = r(), R = 1.1 + 3.6 * q ** 8 + 1.2 * r(), e = 0.65 + r() * 0.35, an = r() * 3.14, ca = Math.cos(an), sa = Math.sin(an), br = 0.5 + (r() - 0.45) * 0.42, H = 0.3 + 0.045 * R;
    for (let y = Math.floor(cy - R - 1); y <= cy + R + 1; y++) for (let x = Math.floor(cx - R - 1); x <= cx + R + 1; x++) {
      const dx = x - cx, dy = y - cy, p = (dx * ca + dy * sa) / R, w = (-dx * sa + dy * ca) / (R * e), d = p * p + w * w; if (d > 1.3 || (d > 0.55 && r() < 0.12)) continue; const i = ((y % n + n) % n) * n + ((x % n + n) % n);
      if (d > 1) { a[i] *= 0.86; continue; }
      const z = H + 0.035 * R * Math.sqrt(1 - d) ; if (z > h[i]) { h[i] = z; a[i] = br + (r() - 0.5) * 0.05; }
    }
  }
  return pack(h, a, n, 5);
}

/** Broken rock: every cell of a jittered grid is a flat facet with its own height and tilt. Returns [height, distance to the nearest joint, tone]. */
function facets(n, r) {
  const c = Float32Array.from({ length: n * n * 6 }, r);
  return (u, v) => {
    u *= n; v *= n; const i = Math.floor(u), j = Math.floor(v); let d1 = 9, d2 = 9, h = 0, t = 0;
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const k = ((((j + b) % n) + n) % n * n + (((i + a) % n) + n) % n) * 6, dx = u - i - a - c[k], dy = v - j - b - c[k + 1], d = dx * dx + dy * dy; if (d < d1) { d2 = d1; d1 = d; h = c[k + 2] + dx * (c[k + 3] - 0.5) * 1.5 + dy * (c[k + 4] - 0.5) * 1.5; t = c[k + 5]; } else if (d < d2) d2 = d; }
    return [h, Math.sqrt(d2) - Math.sqrt(d1), t];
  };
}

/** Weathered rock: a few eroded ribs, broken into angular blocks and rubble. Same channels. */
export function rockTexture(n = 512) {
  const r = lcg(4243), h = new Float32Array(n * n), a = new Float32Array(n * n), N = [4, 9, 21].map(k => lattice(k, r)), W = [lattice(9, r), lattice(9, r)], F = [facets(15, r), facets(41, r), facets(104, r)];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = y * n + x, u = x / n, v = y / n, wx = u + W[0](u, v) * 0.03, wy = v + W[1](u, v) * 0.03; let s = 0, w = 0.5; for (const f of N) { const g = Math.max(0, 1 - Math.abs(f(wx, wy)) * 1.8); s += g * w; w *= 0.5; }
    const [A, B, C] = F.map(f => f(wx, wy)), rub = Math.min(1, Math.max(0, N[1](u, v) * 1.4 + 0.5)), j = Math.min(1, A[1] / 0.1), k = Math.min(1, B[1] / 0.14);
    h[i] = s * 0.75 + (A[0] * 0.13 - (1 - j) * 0.03) * (1 - rub * 0.6) + B[0] * 0.07 - (1 - k) * 0.012 + C[0] * 0.03 * (0.4 + rub);
    a[i] = 0.3 + s * 0.17 + (A[2] - 0.5) * 0.1 + (B[2] - 0.5) * 0.13 + (C[2] - 0.5) * 0.17 * (0.5 + rub) - (1 - j) * 0.07 * (1 - rub) - (1 - k) * 0.05 + (r() - 0.5) * 0.07;
  }
  let lo = 1e9, hi = -1e9, m = 0; for (let i = 0; i < n * n; i++) { lo = Math.min(lo, h[i]); hi = Math.max(hi, h[i]); m += a[i]; } m = 0.5 - m / (n * n); for (let i = 0; i < n * n; i++) { h[i] = (h[i] - lo) / (hi - lo); a[i] += m; }
  return pack(h, a, n, 9);
}
