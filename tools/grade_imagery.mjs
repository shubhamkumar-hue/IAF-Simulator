// Turn the raw satellite mosaics into ground albedo for the renderer: node tools/grade_imagery.mjs
// Reads data/{ladakh,leh}_sat.jpg and the heightmaps, writes data/{ladakh,leh}_alb.jpg on the same grid. Run after bake_imagery.mjs.
// Steps: remove clouds and their shadows, divide out the sun shading of the photo, even out exposure, grade to real reflectance.
// Hue is a code the terrain shader relies on: ground r >= g >= b, vegetation g highest, water b well above r, snow neutral and bright.
// No image library needed: a headless Chrome does the work. Set CHROME to its path if it is not in the default place.
import { spawn } from 'node:child_process'; import { createServer } from 'node:http'; import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path'; import { tmpdir } from 'node:os'; import { fileURLToPath } from 'node:url';
const data = fileURLToPath(new URL('../data/', import.meta.url)), chrome = process.env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe', prof = mkdtempSync(join(tmpdir(), 'grade-'));

async function work() {
  const softmax = (a, b) => { const k = 0.06; return b + (a - b > 8 * k ? a - b : k * Math.log1p(Math.exp((a - b) / k))); };
  const log = s => fetch('/log', { method: 'POST', body: String(s) }), clamp = (x, a = 0, b = 1) => x < a ? a : x > b ? b : x, ss = (a, b, x) => { x = clamp((x - a) / (b - a)); return x * x * (3 - 2 * x); };
  const pixels = async f => { const b = await createImageBitmap(await (await fetch('/d/' + f)).blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }), c = new OffscreenCanvas(b.width, b.height), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(b, 0, 0); return g.getImageData(0, 0, b.width, b.height); };
  const lin = Float32Array.from({ length: 256 }, (_, i) => { const c = i / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  const enc = x => { x = clamp(x); return 255 * (x <= 0.0031308 ? x * 12.92 : 1.055 * x ** (1 / 2.4) - 0.055); };
  /** Running-sum box blur, three passes, in place. */
  const blur = (a, n, r, passes = 3) => {
    const line = new Float32Array(n), w = 1 / (2 * r + 1);
    for (let p = 0; p < passes; p++) for (const [st, nx] of [[1, n], [n, 1]]) for (let j = 0; j < n; j++) {
      const o = j * nx; let s = 0; for (let i = 0; i < n; i++) line[i] = a[o + i * st];
      for (let i = -r; i <= r; i++) s += line[clamp(i, 0, n - 1)];
      for (let i = 0; i < n; i++) { a[o + i * st] = s * w; s += line[Math.min(i + r + 1, n - 1)] - line[Math.max(i - r, 0)]; }
    }
    return a;
  };
  const half = (a, n, k) => { const m = n / k, o = new Float32Array(m * m); for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) { let s = 0; for (let v = 0; v < k; v++) for (let u = 0; u < k; u++) s += a[(j * k + v) * n + i * k + u]; o[j * m + i] = s / (k * k); } return o; };
  const sampler = (a, m, k) => (x, y) => { const u = clamp((x + 0.5) / k - 0.5, 0, m - 1.001), v = clamp((y + 0.5) / k - 0.5, 0, m - 1.001), i = u | 0, j = v | 0, f = u - i, g = v - j, q = j * m + i; return (a[q] * (1 - f) + a[q + 1] * f) * (1 - g) + (a[q + m] * (1 - f) + a[q + m + 1] * f) * g; };
  /** Blur of a over the pixels where w is set, evaluated at 1/k resolution: returns a full-resolution sampler. */
  const local = (a, w, n, k, r) => { const m = n / k, t = new Float32Array(n * n); for (let i = 0; i < n * n; i++) t[i] = a[i] * w[i]; const A = blur(half(t, n, k), m, r), W = blur(half(w, n, k), m, r); for (let i = 0; i < m * m; i++) A[i] = W[i] > 1e-4 ? A[i] / W[i] : NaN; let last = 0; for (let i = 0; i < m * m; i++) { if (Number.isNaN(A[i])) A[i] = last; else last = A[i]; } return sampler(A, m, k); };

  const meta = await (await fetch('/d/terrain.json')).json();
  for (const [name, grid] of [['leh', meta.fine], ['ladakh', meta.coarse]]) {
    const im = await pixels(name + '_sat.jpg'), n = im.width, N = n * n, dem = await pixels(name + '.png'), m = dem.width, k = n / m, px = grid.mpp / k, src = im.data, leh = name === 'leh';
    const h = new Float32Array(m * m), wet = new Float32Array(m * m), lake = new Float32Array(m * m);
    for (let i = 0; i < m * m; i++) { h[i] = dem.data[i * 4] * 256 + dem.data[i * 4 + 1]; wet[i] = dem.data[i * 4 + 2] > 20 ? 1 : 0; lake[i] = dem.data[i * 4 + 2] === 255 ? 1 : 0; }
    // lakes are wide water in the height data; the river lines there are only rough, so rivers come from the picture
    const lk = blur(lake.slice(), m, 3, 1); for (let i = 0; i < m * m; i++) lake[i] = !leh && lk[i] > 0.62 ? 1 : 0; blur(lake, m, 3, 1);
    const near = blur(wet.slice(), m, leh ? 6 : 3, 2), nx = new Float32Array(m * m), nz = new Float32Array(m * m), ny = new Float32Array(m * m);
    for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) { const q = j * m + i, dx = (h[i < m - 1 ? q + 1 : q] - h[i ? q - 1 : q]) / (2 * grid.mpp), dz = (h[j < m - 1 ? q + m : q] - h[j ? q - m : q]) / (2 * grid.mpp), l = 1 / Math.hypot(dx, dz, 1); nx[q] = -dx * l; nz[q] = -dz * l; ny[q] = l; }
    const H = sampler(h, m, k), NX = sampler(nx, m, k), NY = sampler(ny, m, k), NZ = sampler(nz, m, k), WET = sampler(near, m, k), LAKE = sampler(lake, m, k);
    const L = new Float32Array(N), U = new Float32Array(N), V = new Float32Array(N), good = new Float32Array(N), veg = new Float32Array(N), water = new Float32Array(N), white = new Float32Array(N), dark = new Float32Array(N), grey = new Float32Array(N);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const i = y * n + x, r8 = src[i * 4], g8 = src[i * 4 + 1], b8 = src[i * 4 + 2], r = lin[r8] + 0.002, g = lin[g8] + 0.002, b = lin[b8] + 0.002, l = 0.3 * r + 0.55 * g + 0.15 * b, sat = (Math.max(r8, g8, b8) - Math.min(r8, g8, b8)) / (Math.max(r8, g8, b8) + 1), el = H(x, y), up = NY(x, y);
      L[i] = Math.log(l); const clip = ss(238, 255, r8); U[i] = Math.log(r / g) * (1 - clip) + Math.max(Math.log(r / g), 0.36) * clip; V[i] = Math.log(b / g);  // red is burnt out on pale ground
      veg[i] = ss(0.0, 0.16, Math.log(g / r)) * ss(-0.05, 0.12, Math.log(g / b)) * ss(4750, 4450, el) * ss(0.80, 0.9, up) * (leh || el < 3900 ? 1 : ss(0.93, 0.98, up)) * ss(0.30, 0.16, l);
      water[i] = LAKE(x, y);
      grey[i] = ss(0.34, 0.2, sat) * WET(x, y) * (1 - veg[i]) * ss(0.4, 0.25, l) * ss(0.95, 0.985, up);
      white[i] = ss(0.5, 0.75, l) * (leh ? ss(0.24, 0.13, sat) * ss(3500, 3800, el) : ss(0.36, 0.2, sat)); dark[i] = ss(0.05, 0.022, l) * (1 - veg[i]) * (1 - water[i]);
    }
    // the photo's own sun: fit log brightness to the slope, then divide most of that shading out
    let A = Array.from({ length: 4 }, () => new Float64Array(5));
    for (let y = 4; y < n; y += 5) for (let x = 4; x < n; x += 5) { const i = y * n + x; if (veg[i] + water[i] + white[i] + dark[i] > 0.05) continue; const v = [1, NX(x, y), NZ(x, y), NY(x, y), L[i]]; for (let a = 0; a < 4; a++) for (let b = 0; b < 5; b++) A[a][b] += v[a] * v[b]; }
    for (let a = 0; a < 4; a++) { const p = A[a][a]; for (let b = a; b < 5; b++) A[a][b] /= p; for (let c = 0; c < 4; c++) if (c !== a) { const f = A[c][a]; for (let b = a; b < 5; b++) A[c][b] -= f * A[a][b]; } }
    const [, kx, kz, ky] = A.map(r => r[4]); log(`${name} shading fit x ${kx.toFixed(2)} z ${kz.toFixed(2)} y ${ky.toFixed(2)}`);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) L[y * n + x] -= 0.75 * (kx * NX(x, y) + kz * NZ(x, y) + ky * (NY(x, y) - 1));
    // white is snow only high up, or where it is part of a wide snowfield; anything else is cloud
    const frac = sampler(blur(half(white, n, 8), n / 8, Math.round(1500 / (px * 8)) || 1), n / 8, 8), snow = new Float32Array(N), bad = new Float32Array(N);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const i = y * n + x; snow[i] = white[i] * ss(5150, 5550, H(x, y) + (frac(x, y) - 0.3) * 900) * ss(0.62, 0.76, NY(x, y)); bad[i] = Math.max(white[i] * (1 - snow[i]), dark[i]); }
    // patches spread a little past their visible edge
    const spread = sampler(blur(half(bad, n, 2), n / 2, Math.max(1, Math.round(40 / (px * 2))), 3), n / 2, 2);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const i = y * n + x; bad[i] = Math.max(bad[i], ss(0.03, 0.42, spread(x, y))) * (1 - veg[i]) * (1 - water[i]); good[i] = Math.max(0.0005, (1 - bad[i]) * (1 - veg[i]) * (1 - water[i]) * (1 - snow[i]) * (1 - white[i])); }
    // even exposure: small-scale brightness is pulled toward the district's, hardest where a cloud shadow is likely
    const s = Math.round((leh ? 110 : 190) / px), wide = leh ? 16 : 8, mid = local(L, good, n, 4, Math.max(1, Math.round(s / 4))), big = local(L, good, n, wide, Math.round(3200 / (px * wide))), mU = local(U, good, n, 4, Math.max(2, s)), mV = local(V, good, n, 4, Math.max(2, s));
    let mL = 0, mu = 0, mv = 0, c = 0; for (let i = 0; i < N; i += 7) if (good[i] > 0.9) { mL += L[i]; mu += U[i]; mv += V[i]; c++; } mL /= c; mu /= c; mv /= c; log(`${name} mean L ${Math.exp(mL).toFixed(3)} r/g ${Math.exp(mu).toFixed(2)} b/g ${Math.exp(mv).toFixed(2)} good ${(c / (N / 7)).toFixed(2)}`);
    // the river: grey, darker than its bed; on the Leh tile a least-cost path keeps the channel unbroken
    const bed = local(L, grey.map(v => v + 0.0005), n, 4, Math.max(2, Math.round(260 / (px * 4)))), river = new Float32Array(N);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const i = y * n + x; river[i] = grey[i] * ss(leh ? 0.12 : 0.02, leh ? -0.12 : -0.2, L[i] - bed(x, y)); }
    if (leh) {
      const q = 4, w = n / q, C = half(river, n, q), G = half(grey, n, q), VV = half(veg, n, q), cost = new Float32Array(w * w), dist = new Float64Array(w * w).fill(1e9), from = new Int32Array(w * w).fill(-1), wt = i => wet[((i / w | 0) * q / k | 0) * m + ((i % w) * q / k | 0)];
      for (let i = 0; i < w * w; i++) cost[i] = 0.04 + (1 - Math.min(1, C[i] * 1.6)) * 0.6 + (1 - G[i]) * 0.5 + VV[i] * 0.4 + (wt(i) ? 0 : 5) + ss(0.985, 0.95, NY((i % w) * q, (i / w | 0) * q)) * 2;
      const edge = (f, a, b) => { let best = -1; for (let i = a; i < b; i++) { const e = f(i); if (dem.data[(((e / w | 0) * q / k | 0) * m + ((e % w) * q / k | 0)) * 4 + 2] === 255) best = e; } return best; };
      const start = edge(i => i * w + 1, Math.round(w * 0.3), w * 0.6), goal = edge(i => (w - 2) * w + i, Math.round(w * 0.6), w - 1) ; log('river ends ' + start + ' ' + goal);
      if (start >= 0 && goal >= 0) {
        const B = Array.from({ length: 4096 }, () => []), W = 200; dist[start] = 0; B[0].push(start); let left = 1;       // bucket queue
        for (let b = 0; left > 0; b++) { const u = B[b % 4096]; while (u.length) { const i = u.pop(); left--; if (Math.floor(dist[i] * W) < b) continue; const x = i % w, y = i / w | 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = x + dx, Y = y + dy; if ((!dx && !dy) || X < 0 || Y < 0 || X >= w || Y >= w) continue; const j = Y * w + X, d = dist[i] + cost[j] * Math.hypot(dx, dy); if (d < dist[j] - 1e-6) { dist[j] = d; from[j] = i; B[Math.floor(d * W) % 4096].push(j); left++; } } } }
        let P = []; for (let i = goal; i >= 0; i = from[i]) P.push([(i % w + 0.5) * q, ((i / w | 0) + 0.5) * q]);
        for (let r = 0; r < 4; r++) P = P.map((p, i) => i && i < P.length - 1 ? [(P[i - 1][0] + p[0] * 2 + P[i + 1][0]) / 4, (P[i - 1][1] + p[1] * 2 + P[i + 1][1]) / 4] : p);
        for (let i = 0; i < P.length - 1; i++) for (let t = 0; t < 1; t += 0.2) { const X = P[i][0] + (P[i + 1][0] - P[i][0]) * t, Y = P[i][1] + (P[i + 1][1] - P[i][1]) * t, R = 3.4 + Math.sin(i * 0.11) * 0.9; for (let y = Math.max(0, Y - 7 | 0); y < Math.min(n, Y + 8); y++) for (let x = Math.max(0, X - 7 | 0); x < Math.min(n, X + 8); x++) { const e = y * n + x; river[e] = Math.max(river[e], ss(R + 1.4, R - 1.4, Math.hypot(x - X, y - Y))); } }
      }
    }
    // the real runway and overruns lie beside the modelled strip: lift them out of the picture
    const cover = new Float32Array(N); if (leh) { const [ax, az] = [Math.sin(70.8 * Math.PI / 180), -Math.cos(70.8 * Math.PI / 180)]; for (let y = 1900; y < 2200; y++) for (let x = 1750; x < 2300; x++) { const X = (x - 2028) * px, Z = (y - 2052) * px, a = X * ax + Z * az, o = -X * az + Z * ax; cover[y * n + x] = ss(48, 34, Math.abs(o)) * ss(1900, 1840, Math.abs(a + 40)); } }
    const HOP = [[190, 60], [-170, 110], [70, -210], [-90, -260], [330, -150], [-380, 40], [120, 420], [-300, -470], [610, 200], [-700, 330], [250, -820]], out = im.data; let hs = 7;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const i = y * n + x, lm = mid(x, y), lb = big(x, y), d = lm - lb, el = H(x, y), cv = cover[i];
      const pull = leh ? (d < 0 ? 0.55 + 0.3 * ss(-0.3, -0.9, d) : 0.45) : d < 0 ? 0.35 + 0.5 * ss(-0.3, -0.9, d) : 0.4;
      let bd = Math.max(bad[i], cv); hs = (hs * 16807) % 2147483647; const rnd = hs / 2147483647 - 0.5;
      let l = L[i] - pull * d;
      // patched ground borrows fine texture from good ground nearby
      if (bd > 0.02) { let t = 0; for (const [dx, dy] of HOP) { const X = x + dx, Y = y + dy, j = Y * n + X; if (X > 0 && Y > 0 && X < n && Y < n && good[j] > 0.95) { t = clamp(L[j] - mid(X, Y), -0.4, 0.4); break; } } l = l * (1 - bd) + (lb + (lm - lb) * (1 - pull) * (1 - bd) + t) * bd; }
      let u = U[i] * (1 - bd) + mU(x, y) * bd, v = V[i] * (1 - bd) + mV(x, y) * bd;
      // reflectance of bare Ladakh ground: pale buff-grey, with the photo's contrast and colour toned down
      let a = 0.195 * Math.exp(clamp((l - mL) * 0.8, -1.2, 0.5)); const g = a, r = a * 1.2 * Math.exp((u - mu) * 0.62), b = a * 0.72 * Math.exp((v - mv) * 0.5);
      let R = g * softmax(r / g, 1.13), G = g, B = g * -softmax(-b / g, -0.82);
      const vg = veg[i] * (1 - cv); if (vg > 0) { const t = clamp(0.5 + (Math.log(0.3 * lin[src[i * 4]] + 0.55 * lin[src[i * 4 + 1]] + 0.15 * lin[src[i * 4 + 2]] + 0.003) + 3.2) * 0.5, 0, 1.6); R += (0.043 + 0.05 * t - R) * vg; G += (0.06 + 0.052 * t - G) * vg; B += (0.026 + 0.02 * t - B) * vg; }
      const sn = snow[i]; if (sn > 0) { R += (0.70 - R) * sn; G += (0.72 - G) * sn; B += (0.745 - B) * sn; }
      const rv = river[i] * (1 - water[i]); if (rv > 0) { R += (0.066 - R) * rv; G += (0.105 - G) * rv; B += (0.108 - B) * rv; }
      const wt = ss(0.3, 0.7, water[i]); if (wt > 0) { R += (0.010 - R) * wt; G += (0.045 - G) * wt; B += (0.075 - B) * wt; }
      out[i * 4] = enc(R) + rnd; out[i * 4 + 1] = enc(G) + rnd; out[i * 4 + 2] = enc(B) + rnd; out[i * 4 + 3] = 255;
    }
    const cv = new OffscreenCanvas(n, n); cv.getContext('2d').putImageData(im, 0, 0);
    await fetch('/save/' + name + '_alb.jpg', { method: 'POST', body: await cv.convertToBlob({ type: 'image/jpeg', quality: 0.86 }) });
  }
}
let br; const done = () => { br.kill(); srv.close(); setTimeout(() => { try { rmSync(prof, { recursive: true, force: true }); } catch {} process.exit(); }, 800); };
const srv = createServer(async (q, r) => {
  if (q.url.startsWith('/d/')) return r.end(readFileSync(join(data, q.url.slice(3).replace(/[^\w.]/g, ''))));
  if (q.method === 'POST') { const b = []; for await (const d of q) b.push(d); const B = Buffer.concat(b); r.end(); if (q.url === '/log') console.log(B.toString()); else if (q.url === '/end') done(); else { const f = q.url.slice(6).replace(/[^\w.]/g, ''); writeFileSync(join(data, f), B); console.log(f, (B.length / 1e6).toFixed(1) + ' MB'); } return; }
  r.setHeader('content-type', 'text/html'); r.end(`<script type=module>try{await (${work})()}catch(e){await fetch('/log',{method:'POST',body:'FAILED '+e.stack})}fetch('/end',{method:'POST'})</script>`);
}).listen(0, '127.0.0.1', () => { br = spawn(chrome, ['--headless=new', '--no-first-run', `--user-data-dir=${prof}`, `http://127.0.0.1:${srv.address().port}/`], { stdio: 'ignore' }); });
