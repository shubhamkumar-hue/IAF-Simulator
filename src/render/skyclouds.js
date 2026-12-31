import * as THREE from '../core/three.js';
import { lcg, worley3, smooth, clamp01, billowTexture } from './skynoise.js';

/**
 * Cumulus clouds. A handful of cloud shapes is modelled once as smooth-blended lobes with a flat base and stored as a signed
 * distance in one 3D texture, with the sunlight reaching each cell baked beside it. Each cloud in the sky is a box; the pixels
 * of that box step through the shape by its distance value, so only a few steps are spent outside cloud and edges stay crisp.
 */
const NX = 64, NY = 40, NZ = 64, KINDS = 6, TOP = 1.2;           // reference box: x, z in -1..1, y in 0..TOP, same unit on every axis
const CX = 2 / NX, CY = TOP / NY;

function shape(seed) {
  const r = lcg(seed), big = [], small = [], tall = 0.35 + r() * 0.5, ang = r() * 3.14, ca = Math.cos(ang), sa = Math.sin(ang), thin = 0.45 + r() * 0.4;
  for (let i = 0; i < 9; i++) { const u = (i + 0.5) / 9 * 2 - 1 + (r() - 0.5) * 0.2, k = 1 - u * u * 0.6, v = (r() - 0.5) * thin, s = (0.17 + r() * 0.12) * k + 0.03; big.push([(ca * u - sa * v) * 0.62, 0.13 + s * 0.35, (sa * u + ca * v) * 0.62, s]); }
  const tx = (r() - 0.5) * 0.4, tz = (r() - 0.5) * 0.4; for (let i = 0; i < 7; i++) { const h = i / 6, s = (0.31 - h * 0.12) * (0.8 + r() * 0.4); big.push([tx + (r() - 0.5) * 0.34 * (1 - h * 0.4), 0.2 + h * tall * 0.8, tz + (r() - 0.5) * 0.34 * (1 - h * 0.4), s]); }
  for (let i = 0; i < 46; i++) { const b = big[(r() * big.length) | 0], a = r() * 6.283, y = r() * 1.1 - 0.15, q = Math.sqrt(Math.max(0, 1 - y * y)), s = b[3] * (0.3 + r() * 0.3); small.push([b[0] + Math.cos(a) * q * b[3] * 0.9, b[1] + y * b[3] * 0.85, b[2] + Math.sin(a) * q * b[3] * 0.9, s]); }
  return { big, all: [...big, ...small] };
}

export function buildClouds({ atmo, ATMO_GLSL, relight, sites, hf }) {
  const kinds = Array.from({ length: KINDS }, (_, i) => shape(1009 + i * 733)), N = NX * NY * NZ, sdf = new Float32Array(N * KINDS), out = new Uint16Array(N * KINDS * 4), half = THREE.DataUtils.toHalfFloat, W1 = worley3(5, 61), W2 = worley3(11, 67);
  kinds.forEach((kd, k) => {
    const d = sdf.subarray(k * N, (k + 1) * N).fill(0.35);
    for (const [li, [bx, by, bz, s]] of kd.all.entries()) { const e = li < kd.big.length ? 0.09 : 0.03;                             // blend each lobe into the cells near it
      const R = s + 0.3, x0 = Math.max(0, ((bx - R + 1) / CX) | 0), x1 = Math.min(NX - 1, ((bx + R + 1) / CX) | 0), y0 = Math.max(0, ((by - R) / CY) | 0), y1 = Math.min(NY - 1, ((by + R) / CY) | 0), z0 = Math.max(0, ((bz - R + 1) / CX) | 0), z1 = Math.min(NZ - 1, ((bz + R + 1) / CX) | 0);
      for (let z = z0; z <= z1; z++) for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const dx = (x + 0.5) * CX - 1 - bx, dy = (y + 0.5) * CY - by, dz = (z + 0.5) * CX - 1 - bz, v = Math.sqrt(dx * dx + dy * dy * 1.25 + dz * dz) - s, i = (z * NY + y) * NX + x, o = d[i], h = Math.max(0, e - Math.abs(o - v)) / e; d[i] = Math.min(o, v) - h * h * e * 0.25; }
    }
    for (let z = 0; z < NZ; z++) for (let y = 0; y < NY; y++) for (let x = 0; x < NX; x++) {
      const i = (z * NY + y) * NX + x; let v = d[i]; const u = x / NX, w = z / NZ, q = y * CY / 2;
      if (v < 0.16) v += (W1(u, q, w) - 0.5) * 0.085 + (W2(u, q, w) - 0.5) * 0.06;
      const base = 0.085 - (y + 0.5) * CY + (W1(u, 0.3, w) - 0.5) * 0.035, h = Math.max(0, 0.05 - Math.abs(v - base)) / 0.05; v = Math.max(v, base) + h * h * 0.0125;
      const edge = Math.min(x, NX - 1 - x, z, NZ - 1 - z, NY - 1 - y); if (edge < 2) v = Math.max(v, 0.04 * (2 - edge));
      d[i] = v;
    }
  });
  const tex = new THREE.Data3DTexture(out, NX, NY, NZ * KINDS); tex.format = THREE.RGBAFormat; tex.type = THREE.HalfFloatType; tex.minFilter = tex.magFilter = THREE.LinearFilter; tex.unpackAlignment = 1;
  const cell = (k, x, y, z) => { const i = ((x + 1) / CX) | 0, j = (y / CY) | 0, l = ((z + 1) / CX) | 0; return i < 0 || j < 0 || l < 0 || i >= NX || j >= NY || l >= NZ || x < -1 || y < 0 || z < -1 ? 1 : sdf[k * N + (l * NY + j) * NX + i]; };
  const dens = v => clamp01(-v / 0.05 + 0.1), ONE = half(1);
  const lightBake = (key, sun) => {
    const L = new Float32Array(N), S = new Float32Array(N), sl = [0.03, 0.05, 0.07, 0.09, 0.12, 0.16];
    for (let k = 0; k < KINDS; k++) {
      L.fill(1); S.fill(1);
      for (let z = 0; z < NZ; z++) for (let y = 0; y < NY; y++) for (let x = 0; x < NX; x++) { const i = (z * NY + y) * NX + x; if (sdf[k * N + i] > 0.1) continue;
        const px = (x + 0.5) * CX - 1, py = (y + 0.5) * CY, pz = (z + 0.5) * CX - 1; let a = 0, b = 0, t = 0.01, o = 0;
        for (const s of sl) { t += s; a += dens(cell(k, px + sun.x * t, py + sun.y * t, pz + sun.z * t)) * s; b += dens(cell(k, px, py + t * 0.8, pz)) * s; o += dens(cell(k, px + 0.5 * t, py + t * 0.4, pz - 0.4 * t)) * s + dens(cell(k, px - 0.5 * t, py + t * 0.4, pz + 0.4 * t)) * s; }
        L[i] = Math.exp(-a * 11); S[i] = Math.exp(-(b + o) / 3 * 7);
      }
      for (let z = 0; z < NZ; z++) for (let y = 0; y < NY; y++) for (let x = 0; x < NX; x++) { const i = (z * NY + y) * NX + x, o = (k * N + i) * 4; let l = 0, s = 0, n = 0;   // a light blur removes cell steps
        if (sdf[k * N + i] < 0.1) { for (let c = -1; c < 2; c++) for (let b = -1; b < 2; b++) { const zz = z + c, yy = y + b; if (zz < 0 || yy < 0 || zz >= NZ || yy >= NY) continue; for (let a = -1; a < 2; a++) { const xx = x + a; if (xx < 0 || xx >= NX) continue; const j = (zz * NY + yy) * NX + xx; if (sdf[k * N + j] > 0.1) continue; l += L[j]; s += S[j]; n++; } } }
        out[o] = half(sdf[k * N + i]); out[o + 1] = n ? half(l / n) : ONE; out[o + 2] = n ? half(s / n) : ONE; }
    }
    tex.needsUpdate = true;
  };
  let lit = null; const need = (key, sun) => { if (lit === key) return; lit = key; lightBake(key, sun); }; relight.add(need);

  // placement: each site is a main cloud with a few smaller companions downwind, all sharing a condensation level
  const r = lcg(90210), list = [], puffs = [];
  const add = (x, z, s, k, base = 0) => {
    const y = Math.max(base, 6900, hf.height(x, z) + 900) + (base ? 0 : r() * 250), sx = s * (0.9 + r() * 0.35), sy = s * (0.62 + r() * 0.3), sz = s * (0.9 + r() * 0.35); list.push([x, y, z, sx, sy, sz, k, r()]);
    for (const [bx, by, bz, b] of kinds[k].big) puffs.push([x + bx * sx, y + by * sy - 120, z + bz * sz, b * (sx + sz) / 2, r()]); return y;
  };
  for (const c of sites) { const s = 1700 + c.w * c.w * 3000; const y = add(c.x, c.z, s, (r() * KINDS) | 0); const m = (r() * 3.6) | 0; for (let i = 0; i < m; i++) { const a = c.a * 2 + (r() - 0.5) * 1.6, d = s * (1.5 + r() * 2.6); const x = c.x + Math.cos(a) * d * (i % 2 ? 1 : -1), z = c.z + Math.sin(a) * d * (i % 2 ? 1 : -1); if (Math.hypot(x, z) > 10000) add(x, z, s * (0.35 + r() * 0.4), (r() * KINDS) | 0, y); } }

  const box = new THREE.BoxGeometry(2, 1, 2).translate(0, 0.5, 0), g = new THREE.InstancedBufferGeometry(); g.index = box.index; g.setAttribute('position', box.attributes.position); g.instanceCount = list.length;
  const aP = new THREE.InstancedBufferAttribute(new Float32Array(list.length * 4), 4), aS = new THREE.InstancedBufferAttribute(new Float32Array(list.length * 4), 4); aP.setUsage(THREE.DynamicDrawUsage); aS.setUsage(THREE.DynamicDrawUsage); g.setAttribute('aP', aP); g.setAttribute('aS', aS);
  const order = list.map((c, i) => ({ c, d: 0 })), last = new THREE.Vector3(1e9, 0, 0);
  const sort = p => { if (last.distanceToSquared(p) < 40000) return; last.copy(p); for (const o of order) o.d = (o.c[0] - p.x) ** 2 + (o.c[1] - p.y) ** 2 + (o.c[2] - p.z) ** 2; order.sort((a, b) => b.d - a.d); order.forEach(({ c }, i) => { aP.array.set([c[0], c[1], c[2], c[6]], i * 4); aS.array.set([c[3], c[4], c[5], c[7]], i * 4); }); aP.needsUpdate = aS.needsUpdate = true; };
  sort(new THREE.Vector3());

  const m = new THREE.ShaderMaterial({
    uniforms: { ...atmo, tN: { value: null }, tC: { value: tex }, tB: { value: billowTexture() } }, transparent: true, depthWrite: false, side: THREE.BackSide,
    vertexShader: `attribute vec4 aP, aS; varying vec3 vW; flat varying vec4 vP, vS; void main(){ vP = aP; vS = aS; vW = aP.xyz + position * vec3(1.0, ${TOP.toFixed(2)}, 1.0) * aS.xyz; gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0); }`,
    fragmentShader: `precision highp sampler3D;\n` + ATMO_GLSL + /* glsl */`
uniform sampler3D tC, tB; uniform mat4 projectionMatrix; varying vec3 vW; flat varying vec4 vP, vS;
vec3 cell(vec3 p) { vec3 u = vec3(p.x * 0.5 + 0.5, p.y / ${TOP.toFixed(2)}, clamp(p.z * 0.5 + 0.5, ${(0.5 / NZ).toFixed(5)}, ${(1 - 0.5 / NZ).toFixed(5)})); u.z = (u.z + vP.w) / ${KINDS}.0; return textureLod(tC, u, 0.0).rgb; }
void main() {
  vec3 o = cameraPosition, d = normalize(vW - o), lo = (o - vP.xyz) / vS.xyz, ld = d / vS.xyz, inv = 1.0 / ld;
  vec3 a = (vec3(-1.0, 0.0, -1.0) - lo) * inv, b = (vec3(1.0, ${TOP.toFixed(2)}, 1.0) - lo) * inv, mn = min(a, b), mx = max(a, b);
  float t = max(max(mn.x, mn.y), max(mn.z, 25.0)), t1 = min(mx.x, min(mx.y, mx.z)); if (t1 <= t) discard;
  float S = min(vS.x, vS.y), pix = length(fwidth(d)), amp = S * 0.07, near = 1.0 - smoothstep(15000.0, 60000.0, t), T = 1.0, tHit = 0.0, mu = dot(d, uSun);
  t += fract(52.9829 * fract(dot(gl_FragCoord.xy, vec2(0.06711, 0.00584)))) * (t < 60.0 ? 55.0 : min(18.0, t * 0.004));
  // light scattered many times inside cloud is nearly even; the single-scatter part is strongly forward, which gives the bright rim
  float soft = clamp(S * 0.03, 16.0, 75.0), sig = 3.4 / soft, cellM = clamp(S * 0.55, 420.0, 1500.0); float phase = 0.62 + 0.75 * hg(mu, 0.72) + 0.4 * hg(mu, -0.2); vec3 sun = uSunCol * uPower * 0.36, sky = uAmb * 0.62, col = vec3(0.0);
  for (int i = 0; i < 52; i++) {
    if (t > t1 || T < 0.03) break;
    vec3 p = lo + ld * t, s = cell(p); float v = s.r * S;
    if (v > amp * 0.35) { t += max(v, S * 0.008 + t * 0.0012); continue; }
    vec3 w = (o + d * t - vP.xyz) / cellM + vS.w; float lod = log2(max(t * pix * 48.0 / cellM, 1.0)); vec2 n = textureLod(tB, w, lod).rg; float f = 0.0;
    if (near > 0.0) f = (textureLod(tB, w * 4.3, lod + 2.1).g - 0.6) * near;
    v += (0.86 - n.r * 0.6 - n.g * 0.4) * amp * 1.35 - f * amp * 1.0;
    if (v < 0.0) {
      float st = clamp(-v * 0.55, soft * 0.22 + t * 0.001, 110.0), dens = smoothstep(0.0, 1.0, -v / soft) * smoothstep(60.0, 420.0, t), k = 1.0 - exp(-dens * st * sig);
      if (k > 0.001) {
        float n1 = textureLod(tB, w + uSun * 0.045, lod).r, crease = clamp(1.0 + (n.r - n1) * 3.4 + (f * 1.5 + n.g - 0.62) * 0.5, 0.35, 1.45);      // lobes shade one another toward the light
        float L = s.g, h = clamp(p.y / 0.55, 0.0, 1.0); vec3 c = sun * (L * phase * crease + 0.30 * sqrt(L)) * (0.75 + 0.25 * crease) + sky * (0.30 + 0.70 * s.b) * (0.65 + 0.35 * h) * mix(1.0, crease, 0.35) + vec3(0.30, 0.22, 0.15) * uSunCol * uPower * max(uSun.y, 0.0) * 0.10 * (1.0 - h);
        if (tHit == 0.0) tHit = t; col += c * k * T; T *= 1.0 - k;
      }
      t += st;
    } else t += max(v * 0.8, S * 0.005 + t * 0.001);
  }
  float A = 1.0 - T; if (A < 0.012) discard; col /= A; A = smoothstep(0.0, 0.95, A);
  vec3 hit = o + d * tHit; gl_FragColor = vec4(aerial(col * uCloudK, o, hit), A);
  vec4 q = projectionMatrix * viewMatrix * vec4(hit, 1.0); gl_FragDepth = clamp(q.z / q.w * 0.5 + 0.5, 0.0, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
  });
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = 5; mesh.userData.puffs = puffs; mesh.userData.list = list;
  mesh.onBeforeRender = (_, __, cam) => sort(cam.position); return mesh;
}
