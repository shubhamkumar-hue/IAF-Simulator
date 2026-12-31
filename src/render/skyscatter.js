import * as THREE from '../core/three.js';
import { DEG } from '../core/math.js';

/**
 * Physically based clear-sky table: Rayleigh, aerosol and ozone with a multiple-scattering term, integrated once per light
 * setting. Rows are view elevation, columns the cosine of azimuth from the sun, two blocks for a low and a high camera.
 * RGB = everything without a sharp phase function, A = aerosol in-scatter, which the shader multiplies by its own phase.
 */
const RG = 6360, RT = 6440, HR = 8, HM = 3.5, BR = [5.802e-3, 13.558e-3, 33.1e-3], OZ = [0.65e-3, 1.881e-3, 0.085e-3];
export const LUT = { W: 32, H: 96, LOW: 3, HIGH: 12, RAY: BR, HR, HM };
const rho = h => [Math.exp(-h / HR), Math.exp(-h / HM), Math.max(0, 1 - Math.abs(h - 25) / 15)];
/** Distance to the ground or to the top of the air from altitude h along elevation sine mu. */
function reach(h, mu) { const r = RG + h, b = r * mu, g = b * b - (r * r - RG * RG); if (mu < 0 && g > 0) return [-b - Math.sqrt(g), true]; return [-b + Math.sqrt(b * b - (r * r - RT * RT)), false]; }

export function bakeSky({ el, turbidity = 1, energy, tint = [1, 1, 1], floor = [0, 0, 0], albedo = 0.22 }) {
  const BM = 2.4e-3 * turbidity, TW = 48, TH = 40, tr = new Float32Array(TW * TH * 3), s0 = Math.sin(el * DEG), c0 = Math.cos(el * DEG);
  for (let j = 0; j < TH; j++) for (let i = 0; i < TW; i++) {
    const h = 80 * (j / (TH - 1)) ** 2, mu = -0.2 + 1.2 * (i / (TW - 1)) ** 2, [L, hit] = reach(h, mu), k = (j * TW + i) * 3; if (hit) continue; let a = 0, b = 0, o = 0; const N = 40;
    for (let n = 0; n < N; n++) { const f0 = (n / N) ** 2, f1 = ((n + 1) / N) ** 2, t = (f0 + f1) / 2 * L, dl = (f1 - f0) * L, r = Math.sqrt((RG + h) ** 2 + t * t + 2 * (RG + h) * t * mu), d = rho(r - RG); a += d[0] * dl; b += d[1] * dl; o += d[2] * dl; }
    for (let c = 0; c < 3; c++) tr[k + c] = Math.exp(-(a * BR[c] + b * BM * 1.11 + o * OZ[c]));
  }
  const trans = (h, mu, out) => { const x = Math.sqrt(Math.max(0, (mu + 0.2) / 1.2)) * (TW - 1), y = Math.sqrt(Math.min(1, Math.max(0, h) / 80)) * (TH - 1), i = Math.min(TW - 2, x | 0), j = Math.min(TH - 2, y | 0), f = Math.min(1, x - i), g = Math.min(1, y - j), k = (j * TW + i) * 3; for (let c = 0; c < 3; c++) out[c] = (tr[k + c] * (1 - f) + tr[k + 3 + c] * f) * (1 - g) + (tr[k + TW * 3 + c] * (1 - f) + tr[k + TW * 3 + 3 + c] * f) * g; return out; };
  const T = [0, 0, 0];
  // isotropic multiple scattering, by altitude
  const MS = 14, ms = [], march = (h, dx, dy, dz, N, fn) => {
    const [L] = reach(h, dy), R0 = RG + h; let tau = [0, 0, 0];
    for (let n = 0; n < N; n++) { const f0 = (n / N) ** 2, f1 = ((n + 1) / N) ** 2, t = (f0 + f1) / 2 * L, dl = (f1 - f0) * L, px = dx * t, py = R0 + dy * t, pz = dz * t, r = Math.sqrt(px * px + py * py + pz * pz), alt = r - RG, d = rho(alt), w = [0, 0, 0]; trans(alt, (px * c0 + py * s0) / r, T);
      for (let c = 0; c < 3; c++) { const e = d[0] * BR[c] + d[1] * BM * 1.11 + d[2] * OZ[c]; w[c] = Math.exp(-tau[c] - e * dl * 0.5) * dl; tau[c] += e * dl; } fn(alt, d, w, T); }
    return tau;
  };
  for (let j = 0; j < MS; j++) {
    const h = 40 * (j / (MS - 1)) ** 2 + 0.05, L2 = [0, 0, 0], F = [0, 0, 0], D = 40;
    for (let i = 0; i < D; i++) { const y = 1 - (i + 0.5) * 2 / D, q = Math.sqrt(1 - y * y), a = i * 2.39996, dx = Math.cos(a) * q, dz = Math.sin(a) * q, hit = reach(h, y)[1];
      const tau = march(h, dx, y, dz, 14, (alt, d, w, t) => { for (let c = 0; c < 3; c++) { const s = d[0] * BR[c] + d[1] * BM; L2[c] += s * w[c] * t[c] / (4 * Math.PI) / D; F[c] += s * w[c] / D; } });
      if (hit) { trans(0, s0, T); for (let c = 0; c < 3; c++) L2[c] += Math.exp(-tau[c]) * T[c] * Math.max(0, s0) * albedo / Math.PI / D; } }
    ms.push(L2.map((v, c) => v / (1 - Math.min(0.92, F[c]))));
  }
  const msAt = (h, c) => { const x = Math.min(MS - 1.001, Math.sqrt(Math.max(0, h) / 40) * (MS - 1)), i = x | 0; return ms[i][c] + (ms[i + 1][c] - ms[i][c]) * (x - i); };
  const { W, H, LOW, HIGH } = LUT, out = new Uint16Array(W * H * 2 * 4), hf = THREE.DataUtils.toHalfFloat, horizon = [0, 0, 0], zenith = [0, 0, 0];
  [LOW + 1.5, HIGH].forEach((cam, b) => { for (let j = 0; j < H; j++) { const y = (j / (H - 1)) ** 2 * 1.06 - 0.06, q = Math.sqrt(Math.max(0, 1 - y * y));
    for (let i = 0; i < W; i++) { const ca = i / (W - 1) * 2 - 1, dx = ca * q, dz = Math.sqrt(1 - ca * ca) * q, mu = dx * c0 + y * s0, pr = 3 / (16 * Math.PI) * (1 + mu * mu), L = [0, 0, 0]; let M = 0;
      march(cam, dx, Math.min(1, y), dz, 30, (alt, d, w, t) => { for (let c = 0; c < 3; c++) L[c] += w[c] * (d[0] * BR[c] * (pr * t[c] + msAt(alt, c)) + d[1] * BM * msAt(alt, c)); M += w[1] * d[1] * BM * t[1]; });
      const k = ((b * H + j) * W + i) * 4; for (let c = 0; c < 3; c++) { const v = L[c] * energy * tint[c] + floor[c] * (1 + 1.5 * Math.exp(-Math.max(y, 0) * 7)); out[k + c] = hf(v); if (!b && y >= 0 && y < 0.03) horizon[c] += v; if (!b && j === H - 1) zenith[c] += v / W; } out[k + 3] = hf(M * energy);
    } } });
  let rows = 0; for (let j = 0; j < H; j++) { const y = (j / (H - 1)) ** 2 * 1.06 - 0.06; if (y >= 0 && y < 0.03) rows++; } for (let c = 0; c < 3; c++) horizon[c] /= rows * W;
  const at = trans(LOW + 2, s0, [0, 0, 0]), top = Math.max(...at, 1e-4), mie = at.map((v, c) => v / Math.max(at[1], 1e-4) * tint[c]);
  return { tex: table(out), horizon, zenith, mie, sun: at.map(v => v / top) };
}
function table(d) { const t = new THREE.DataTexture(d, LUT.W, LUT.H * 2, THREE.RGBAFormat, THREE.HalfFloatType); t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true; return t; }
/** Grey gradient in the same layout, for the infrared picture. */
export function flatSky(lo, hi) { const { W, H } = LUT, d = new Uint16Array(W * H * 8), f = THREE.DataUtils.toHalfFloat; for (let j = 0; j < H * 2; j++) { const y = ((j % H) / (H - 1)) ** 2 * 1.06 - 0.06, v = f(hi + (lo - hi) * Math.exp(-Math.max(y, 0) * 4.2)); for (let i = 0; i < W; i++) d.fill(v, (j * W + i) * 4, (j * W + i) * 4 + 3); } return table(d); }
