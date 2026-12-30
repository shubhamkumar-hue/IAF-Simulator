import * as THREE from '../core/three.js';

// ---------------------------------------------------------------------------------------------------------------
// Baked surface detail. One tile covers 8 x 8 m at 4 mm per texel: panel gaps, access hatches and fasteners as a normal map
// (RG), darkness of the gaps (B) and panel-to-panel tone (A). Mip-mapping fades it with distance, so nothing shimmers.
const rng = s => () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
const canvas = (w, h = w) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
function panelTexture(S = 2048) {
  const R = rng(4711), px = S / 8, L = canvas(S), T = canvas(S), l = L.getContext('2d', { willReadFrequently: true }), t = T.getContext('2d', { willReadFrequently: true });
  l.fillStyle = '#000'; l.fillRect(0, 0, S, S); t.fillStyle = '#808080'; t.fillRect(0, 0, S, S);
  const rivets = (x0, y0, x1, y1, a = 0.3) => { const d = Math.hypot(x1 - x0, y1 - y0), n = Math.floor(d / (0.042 * px)); l.fillStyle = `rgba(255,255,255,${a})`; for (let i = 1; i < n; i++) l.fillRect(x0 + (x1 - x0) * i / n - 0.8, y0 + (y1 - y0) * i / n - 0.8, 1.7, 1.7); };
  const line = (x0, y0, x1, y1, w = 1.6, a = 0.85) => { l.strokeStyle = `rgba(255,255,255,${a})`; l.lineWidth = w; l.beginPath(); l.moveTo(x0, y0); l.lineTo(x1, y1); l.stroke(); };
  const cell = (x, y, w, h, d) => {
    const W = w / px, H = h / px, stop = d > 2 && W < 1.5 && H < 2.1 && R() < 0.45;
    if (!stop && (W > 0.75 || H > 1.1) && d < 9) {
      if (W * 1.35 > H) { const k = w * (0.28 + R() * 0.44); cell(x, y, k, h, d + 1); cell(x + k, y, w - k, h, d + 1); line(x + k, y, x + k, y + h, 1.5, 0.55 + R() * 0.4); if (R() < 0.6) rivets(x + k + 5, y, x + k + 5, y + h); if (R() < 0.4) rivets(x + k - 5, y, x + k - 5, y + h); }
      else { const k = h * (0.28 + R() * 0.44); cell(x, y, w, k, d + 1); cell(x, y + k, w, h - k, d + 1); line(x, y + k, x + w, y + k, 1.5, 0.55 + R() * 0.4); if (R() < 0.7) rivets(x, y + k + 5, x + w, y + k + 5); if (R() < 0.5) rivets(x, y + k - 5, x + w, y + k - 5); }
      return;
    }
    const g = 118 + R() * 20; t.fillStyle = `rgb(${g},${g},${g})`; t.fillRect(x, y, w, h);
    const q = R(); if (q < 0.42 && w > 60 && h > 60) {                                                                  // access hatch with its ring of fasteners
      const hw = Math.min(w * 0.6, (0.12 + R() * 0.3) * px), hh = Math.min(h * 0.6, (0.1 + R() * 0.35) * px), hx = x + (w - hw) * (0.2 + R() * 0.6), hy = y + (h - hh) * (0.2 + R() * 0.6), r = Math.min(hw, hh) * (R() < 0.3 ? 0.5 : 0.14);
      const g2 = g + (R() - 0.5) * 16; t.fillStyle = `rgb(${g2},${g2},${g2})`; l.strokeStyle = 'rgba(255,255,255,.8)'; l.lineWidth = 1.4; for (const c of [t, l]) { c.beginPath(); c.roundRect(hx, hy, hw, hh, r); c === t ? c.fill() : c.stroke(); }
      rivets(hx + 5, hy + 5, hx + hw - 5, hy + 5, 0.45); rivets(hx + 5, hy + hh - 5, hx + hw - 5, hy + hh - 5, 0.45); rivets(hx + 5, hy + 5, hx + 5, hy + hh - 5, 0.45); rivets(hx + hw - 5, hy + 5, hx + hw - 5, hy + hh - 5, 0.45);
    } else if (q < 0.52 && w > 50 && h > 50) { l.strokeStyle = 'rgba(255,255,255,.7)'; l.lineWidth = 1.3; l.beginPath(); l.arc(x + w * 0.5, y + h * 0.4, 0.045 * px, 0, 7); l.stroke(); }
    else if (q < 0.6 && h > 90) { l.fillStyle = 'rgba(255,255,255,.8)'; for (let i = 0; i < 4; i++) l.fillRect(x + w * 0.4 + i * 7, y + h * 0.3, 3, 0.11 * px); }                                                   // louvres
  };
  cell(0, 0, S, S, 0); line(0, 0, S, 0); line(0, 0, 0, S);
  const A = l.getImageData(0, 0, S, S).data, B = t.getImageData(0, 0, S, S).data, D = new Uint8Array(S * S * 4), M = S - 1;
  for (let y = 0; y < S; y++) { const yu = ((y - 1) & M) * S, yd = ((y + 1) & M) * S, yy = y * S; for (let x = 0; x < S; x++) { const i = (yy + x) * 4, xl = (x - 1) & M, xr = (x + 1) & M; D[i] = 127.5 + (A[(yy + xr) * 4] - A[(yy + xl) * 4]) * 0.32; D[i + 1] = 127.5 + (A[(yd + x) * 4] - A[(yu + x) * 4]) * 0.32; D[i + 2] = A[i]; D[i + 3] = B[i]; } }
  const x = new THREE.DataTexture(D, S, S); x.wrapS = x.wrapT = THREE.RepeatWrapping; x.magFilter = THREE.LinearFilter; x.minFilter = THREE.LinearMipmapLinearFilter; x.generateMipmaps = true; x.anisotropy = 8; x.needsUpdate = true; return x;
}
/** Tiling cloud noise at two scales, for grime, streaks and camouflage edges. */
function noiseTexture(S = 256) {
  const R = rng(99), lat = [4, 8, 16, 32, 64].map(n => [n, Float32Array.from({ length: n * n }, R)]), D = new Uint8Array(S * S * 4);
  const v = (k, x, y) => { const [n, a] = lat[k], u = x * n / S, w = y * n / S, i = u | 0, j = w | 0, f = u - i, g = w - j, s = f * f * (3 - 2 * f), t = g * g * (3 - 2 * g), q = (p, r) => a[(r % n) * n + p % n]; return (q(i, j) * (1 - s) + q(i + 1, j) * s) * (1 - t) + (q(i, j + 1) * (1 - s) + q(i + 1, j + 1) * s) * t; };
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const o = lat.map((_, k) => v(k, x, y)), i = (y * S + x) * 4; D[i] = (o[0] * 0.55 + o[1] * 0.3 + o[2] * 0.15) * 255; D[i + 1] = (o[2] * 0.4 + o[3] * 0.35 + o[4] * 0.25) * 255; D[i + 2] = o[4] * 255; D[i + 3] = (o[1] * 0.4 + o[2] * 0.35 + o[3] * 0.25) * 255; }
  const t = new THREE.DataTexture(D, S, S); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t;
}
const tPanel = { value: null }, tNoise = { value: null };
const textures = () => { if (!tPanel.value) { tPanel.value = panelTexture(); tNoise.value = noiseTexture(); } };

/** Airframe material: livery, weathering, panel relief, gaps and soot from the vertex attributes written by aircraftGeo. */
export function paint(top, belly, patch, o = {}) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 1, vertexColors: true, envMapIntensity: o.env ?? 1 }), c = [top, belly, patch].map(x => ({ value: new THREE.Color(x) })), K = { value: new THREE.Vector4(o.patch ?? 1, o.wear ?? 1, o.edge ?? 0.12, o.bump ?? 1) };
  m.onBeforeCompile = s => {
    textures(); Object.assign(s.uniforms, { uT: c[0], uB: c[1], uP: c[2], uK: K, tPanel, tNoise });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aM, aL; varying vec4 vM, vL; varying vec3 vO, vON; varying vec2 vPu;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvO = position; vON = normal; vM = aM; vL = aL; vPu = uv;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec4 vM, vL; varying vec3 vO, vON; varying vec2 vPu; uniform vec3 uT, uB, uP; uniform vec4 uK; uniform sampler2D tPanel, tNoise;
      vec4 gPan; float gGap, gGrime, gSoot;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      gPan = texture2D(tPanel, vPu / 8.0); vec4 n1 = texture2D(tNoise, vO.xz * vec2(0.085, 0.06) + 0.31), n2 = texture2D(tNoise, vec2(vPu.x * 0.55, vPu.y * 0.045)), n3 = texture2D(tNoise, vPu * 0.31);
      vec3 al = abs(vL.xyz), aw = max(fwidth(vL.xyz), vec3(1e-4)); vec3 g3 = (1.0 - smoothstep(vec3(0.0), aw * 1.1 + 0.007, al)) * clamp(0.014 / aw, 0.0, 1.0); gGap = max(g3.x, max(g3.y, g3.z));
      float e = uK.z, camo = smoothstep(0.5 - e * 0.5, 0.5 + e * 0.5, n1.r + (n1.g - 0.5) * 0.12) * uK.x, side = smoothstep(-0.42, -0.12, vON.y + (n1.a - 0.5) * 0.3);
      vec3 liv = mix(uB, mix(uT, uP, camo), side);
      diffuseColor.rgb *= mix(vec3(1.0), liv, vM.x);
      float det = vL.w, str = n2.g, up = smoothstep(0.1, 0.8, vON.y);
      gGrime = clamp(smoothstep(0.52, 0.8, str) * 0.8 + smoothstep(0.55, 0.85, n3.r) * 0.45, 0.0, 1.0) * uK.y * det;
      diffuseColor.rgb *= 1.0 + ((gPan.a - 0.5) * 1.1 + (n3.a - 0.5) * 0.12) * det;
      diffuseColor.rgb *= 1.0 - 0.2 * gGrime; diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.33))) * vec3(1.22, 1.17, 1.08), up * det * vM.x * uK.y * 0.2 * smoothstep(0.3, 0.85, n3.r));    // sun-bleached tops
      diffuseColor.rgb *= 1.0 - gPan.b * det * 0.5; diffuseColor.rgb *= 1.0 - gGap * 0.78;
      gSoot = clamp(vM.w * (0.55 + 0.9 * n2.g), 0.0, 1.0); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.022, 0.019, 0.016), gSoot * 0.85);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(vM.z + (0.5 - n3.g) * 0.22 * vL.w + gGrime * 0.14 + gSoot * 0.2 - gPan.a * 0.0, 0.05, 1.0);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vM.y * (1.0 - gSoot * 0.7);')
      .replace('#include <normal_fragment_maps>', `
      { vec2 b = (gPan.xy * 2.0 - 1.0) * vL.w * 0.55 * uK.w + (n3.ba - 0.5) * 0.045 * vL.w; vec3 q0 = dFdx(-vViewPosition), q1 = dFdy(-vViewPosition); vec2 s0 = dFdx(vPu), s1 = dFdy(vPu);
        vec3 a = cross(q1, normal), c = cross(normal, q0), Tn = a * s0.x + c * s1.x, Bn = a * s0.y + c * s1.y; float dm = max(dot(Tn, Tn), dot(Bn, Bn)); if (dm > 0.0) normal = normalize(normal + (Tn * b.x + Bn * b.y) * inversesqrt(dm)); }`)
      .replace('#include <aomap_fragment>', '#include <aomap_fragment>\nreflectedLight.indirectDiffuse *= 1.0 - 0.6 * max(gGap, gPan.b * vL.w * 0.6); reflectedLight.indirectSpecular *= 1.0 - gGap; reflectedLight.indirectDiffuse = mix(reflectedLight.indirectDiffuse, vec3(dot(reflectedLight.indirectDiffuse, vec3(0.2126, 0.7152, 0.0722))) * vec3(1.0, 1.0, 1.02), 0.6); reflectedLight.indirectSpecular = mix(reflectedLight.indirectSpecular, vec3(dot(reflectedLight.indirectSpecular, vec3(0.2126, 0.7152, 0.0722))), 0.4);');
  };
  m.customProgramCacheKey = () => 'airframe'; return m;
}

/** Clear canopy: faint smoke tint seen straight on, strong sky reflection at grazing angles, highlights kept at full strength. */
export function canopyGlass(tint = 0x7f8b8c, base = 0.24) {
  const m = new THREE.MeshStandardMaterial({ color: tint, transparent: true, roughness: 0.05, metalness: 0, depthWrite: false, envMapIntensity: 1.5 });
  m.onBeforeCompile = s => { s.uniforms.uA = { value: base }; s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uA;').replace('#include <opaque_fragment>', `
    float fr = pow(1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0), 2.6); vec3 sp = totalSpecular * (1.6 + fr * 2.2); float a = clamp(uA + fr * 0.5 + max(sp.r, max(sp.g, sp.b)) * 0.8, 0.0, 0.96);
    gl_FragColor = vec4((totalDiffuse * uA + sp) / max(a, 0.05), a);`); };
  m.customProgramCacheKey = () => 'canopy'; return m;
}

// ---------------------------------------------------------------------------------------------------------------
// Afterburner: a short ray march through an axisymmetric glowing gas column, so it is soft from every side and has no outline.
const flameGeo = new Map();
export function flame(len, r) {
  const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.BackSide, uniforms: { uP: { value: 0 }, uT: { value: 0 }, uR: { value: r }, uL: { value: len } },
    vertexShader: `uniform float uP, uL; varying vec3 vP; flat varying vec3 vC; void main(){ vec3 p = position; p.z = p.z < 0.0 ? p.z : p.z * (0.4 + 0.6 * uP); vP = p; vC = (inverse(modelViewMatrix) * vec4(0.0, 0.0, 0.0, 1.0)).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); }`,
    fragmentShader: `uniform float uP, uT, uR, uL; varying vec3 vP; flat varying vec3 vC;
      vec3 gas(vec3 p){
        float L = uL * (0.4 + 0.6 * uP), z = p.z, x = clamp(z / L, 0.0, 1.0), w = 0.007 * z; p.x += sin(z * 5.0 - uT * 71.0) * w; p.y += cos(z * 6.1 - uT * 83.0) * w;
        float r = length(p.xy) / uR, cell = 2.3 * uR, ph = z / cell, dia = pow(0.5 + 0.5 * cos(6.28318 * (ph - 0.42)), 3.0) * exp(-ph * 0.62) * step(0.0, z);
        float wid = 0.62 + 0.10 * cos(6.28318 * ph) * exp(-ph * 0.3) + 0.35 * x, tail = pow(1.0 - x, 2.1) * smoothstep(-uR * 1.6, 0.0, z + uR * 0.8);
        float core = exp(-pow(r / (wid * 0.62), 2.0) * 1.7), sheath = exp(-pow((r - wid * 0.72) / 0.24, 2.0)) * exp(-x * 3.2), dd = exp(-pow(r / (0.34 * (1.05 - 0.25 * x)), 2.0));
        float fl = 0.9 + 0.1 * sin(uT * 57.0 - z * 9.0) * sin(uT * 91.0 + z * 4.0);
        vec3 c = mix(vec3(1.0, 0.60, 0.40), vec3(1.0, 0.33, 0.09), smoothstep(0.08, 0.6, x)) * core * tail * 1.05;
        c += vec3(0.20, 0.24, 1.0) * sheath * 0.34 * tail + vec3(0.42, 0.30, 0.95) * core * tail * exp(-x * 5.0) * 0.4;
        c += vec3(1.0, 0.70, 0.46) * dd * dia * 2.3 * (1.0 - smoothstep(0.35, 1.0, x)); c += vec3(1.0, 0.55, 0.26) * exp(-r * r * 2.2) * (1.0 - smoothstep(-0.2, 0.55, z / uR)) * 1.6;
        return c * fl; }
      void main(){
        vec3 d = normalize(vP - vC); float R = uR * 1.75, a = dot(d.xy, d.xy), b = dot(vC.xy, d.xy), c = dot(vC.xy, vC.xy) - R * R, h = b * b - a * c, t1 = length(vP - vC), t0 = 0.0;
        if (a > 1e-6) { if (h < 0.0) discard; t0 = max(0.0, (-b - sqrt(h)) / a); t1 = min(t1, (-b + sqrt(h)) / a); }
        float zA = -uR * 1.6, zB = uL * (0.4 + 0.6 * uP); if (abs(d.z) > 1e-5) { float q0 = (zA - vC.z) / d.z, q1 = (zB - vC.z) / d.z; t0 = max(t0, min(q0, q1)); t1 = min(t1, max(q0, q1)); }
        float dt = max(t1 - t0, 0.0) / 16.0, j = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))); vec3 s = vec3(0.0);
        for (int i = 0; i < 16; i++) s += gas(vC + d * (t0 + (float(i) + j) * dt));
        s *= dt / uR * smoothstep(0.0, 0.25, uP) * (0.45 + 0.55 * uP); s = s / (1.0 + dot(s, vec3(0.05)));
        gl_FragColor = vec4(s, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }` });
  const k = len + ':' + r; if (!flameGeo.has(k)) flameGeo.set(k, new THREE.CylinderGeometry(r * 1.75, r * 1.75, len + r * 1.6, 16, 1).rotateX(Math.PI / 2).translate(0, 0, len / 2 - r * 0.8));
  const mesh = new THREE.Mesh(flameGeo.get(k), m); mesh.userData.flame = m; mesh.renderOrder = 6;
  // burning gas seen inside the jet pipe: flameholder disc and liner
  if (!flameGeo.has('i' + r)) flameGeo.set('i' + r, new THREE.LatheGeometry([[0.001, -1.15], [0.3, -1.15], [0.55, -1.12], [0.7, -1.05], [0.75, -0.6], [0.83, -0.1], [0.9, 0.5]].map(q => new THREE.Vector2(q[0] * r, q[1] * r)), 32).rotateX(Math.PI / 2));
  const inner = new THREE.Mesh(flameGeo.get('i' + r), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: m.uniforms, vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform float uP, uT, uR; varying vec3 vP; void main(){ float r = length(vP.xy) / uR, z = vP.z / uR, f = 0.9 + 0.1 * sin(uT * 63.0 + vP.x * 20.0) * sin(uT * 47.0 + vP.y * 23.0), ring = 0.65 + 0.35 * sin(r * 22.0), deep = 1.0 - smoothstep(-1.0, 0.55, z);
      gl_FragColor = vec4(mix(vec3(0.9, 0.22, 0.05), vec3(1.0, 0.62, 0.34) * ring * 1.9, deep) * deep * f * smoothstep(0.0, 0.3, uP) * 1.1, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }` })); inner.renderOrder = 5; mesh.add(inner); return mesh;
}

// ---------------------------------------------------------------------------------------------------------------
// Markings: one atlas, one material, one merged decal mesh per aircraft.
export const UV = {}; let decalM;
export function decalMaterial() {
  if (decalM) return decalM; const W = 2048, H = 1024, cv = canvas(W, H), c = cv.getContext('2d'); let X = 0, Y = 0, row = 0;
  const cell = (k, w, h, f) => { if (X + w > W) { X = 0; Y += row + 8; row = 0; } c.save(); c.beginPath(); c.rect(X, Y, w, h); c.clip(); c.translate(X, Y); f(w, h); c.restore(); UV[k] = [X / W, 1 - (Y + h) / H, (X + w) / W, 1 - Y / H]; X += w + 8; row = Math.max(row, h); };
  const disc = (x, y, r, f) => { c.fillStyle = f; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); }, bars = f => (w, h) => f.forEach((q, i) => { c.fillStyle = q; c.fillRect(i * w / 3, 0, w / 3 + 1, h); });
  const crescent = (x, y, r, col, bg) => { disc(x, y, r, col); disc(x + r * 0.3, y - r * 0.22, r * 0.84, bg); };
  const star = (x, y, r, col, rot = -Math.PI / 2) => { c.fillStyle = col; c.beginPath(); for (let i = 0; i < 10; i++) { const a = rot + i * Math.PI / 5, q = i % 2 ? r * 0.4 : r; c.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q); } c.closePath(); c.fill(); };
  const G = '#1d5b36', cn = h => { c.fillStyle = '#d9b321'; c.font = `bold ${h * 0.24}px "Microsoft YaHei", "SimHei", sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; };
  const OR = '#d9713a', WH = '#e4e4dd', GR = '#2f7a4c', INK = '#23292e';
  cell('roundel', 256, 256, w => { disc(128, 128, 126, OR); disc(128, 128, 84, WH); disc(128, 128, 42, GR); });
  cell('flash', 192, 128, bars([OR, WH, GR]));
  cell('paf', 256, 256, () => { disc(128, 128, 122, WH); disc(128, 128, 114, G); crescent(116, 136, 66, WH, G); star(164, 92, 26, WH, -0.5); });
  cell('pafFlag', 288, 192, (w, h) => { c.fillStyle = WH; c.fillRect(0, 0, w * 0.25, h); c.fillStyle = G; c.fillRect(w * 0.25, 0, w * 0.75, h); crescent(w * 0.6, h * 0.54, h * 0.3, WH, G); star(w * 0.73, h * 0.36, h * 0.1, WH, -0.5); });
  cell('plaaf', 512, 256, (w, h) => { c.fillStyle = '#d9b321'; c.fillRect(0, h * 0.38, w, h * 0.26); c.fillStyle = '#b3202f'; c.fillRect(0, h * 0.41, w, h * 0.2); star(w / 2, h / 2 + 8, h * 0.48, '#d9b321'); star(w / 2, h / 2 + 8, h * 0.4, '#b3202f'); cn(h); c.fillText('八一', w / 2, h / 2 + 14); });
  cell('star', 256, 256, (w, h) => { star(w / 2, h / 2 + 8, h * 0.48, '#d9b321'); star(w / 2, h / 2 + 8, h * 0.4, '#b3202f'); cn(h); c.fillText('八一', w / 2, h / 2 + 14); });
  const txt = (k, s, w, h, font, col = INK) => cell(k, w, h, () => { c.fillStyle = col; c.font = font; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(s, w / 2, h / 2); });
  for (const [k, s] of [['LA-5031', 'LA-5031'], ['SB 214', 'SB 214'], ['RB 008', 'RB 008'], ['KF 119', 'KF 119'], ['19-263', '19-263'], ['92731', '92731'], ['78231', '78231'], ['61276', '61276']]) txt(k, s, 256, 64, 'bold 54px "Arial Narrow", Saira, Arial');
  txt('script', 'Tejas', 384, 160, 'italic 130px "Snell Roundhand", "Segoe Script", "Brush Script MT", cursive'); txt('iaf', 'भारतीय वायु सेना', 512, 80, '600 54px "Nirmala UI", "Mangal", sans-serif'); txt('iafe', 'INDIAN AIR FORCE', 512, 64, 'bold 46px "Arial Narrow", Arial');
  cell('danger', 128, 128, () => { c.fillStyle = WH; c.beginPath(); c.moveTo(4, 8); c.lineTo(124, 8); c.lineTo(64, 122); c.fill(); c.strokeStyle = '#b5333a'; c.lineWidth = 6; c.stroke(); c.fillStyle = '#b5333a'; c.beginPath(); c.moveTo(36, 30); c.lineTo(92, 30); c.lineTo(64, 84); c.fill(); });
  cell('arrow', 256, 64, () => { c.fillStyle = '#d3ae3a'; c.beginPath(); c.moveTo(2, 22); c.lineTo(170, 22); c.lineTo(170, 4); c.lineTo(252, 32); c.lineTo(170, 60); c.lineTo(170, 42); c.lineTo(2, 42); c.fill(); c.fillStyle = INK; c.font = 'bold 19px Arial'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('RESCUE', 92, 33); });
  cell('stencil', 384, 160, w => { c.fillStyle = INK; c.textAlign = 'left'; const R = rng(7), L = ['NO STEP', 'GROUND HERE', 'HYD SYS 1  28 MPa', 'FUEL  F-34', 'JACK POINT', 'INSPECT SEAL BEFORE FLIGHT']; for (let i = 0; i < 7; i++) { c.globalAlpha = 0.6; c.font = (i % 4 ? 9 : 13) + 'px Arial'; c.fillText(L[i % 6], R() * (w - 130), 14 + i * 22); } });
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  decalM = new THREE.MeshStandardMaterial({ map: t, transparent: true, opacity: 0.88, roughness: 0.7, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, depthWrite: false, alphaTest: 0.02 }); return decalM;
}
