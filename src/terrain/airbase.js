import * as THREE from '../core/three.js';
import { DEG } from '../core/math.js';
import { ATMO_GLSL, atmo } from '../render/atmosphere.js';

const V3 = THREE.Vector3, Y = new V3(0, 1, 0);
const lcg = s => () => (s = (s * 16807) % 2147483647) / 2147483647;
const SINK = 1.2, WARM = [1.04, 1, 0.88], GAIN = 1.95;                                               // scene lights fall on standard materials about half as strong as on the terrain shader

/**
 * Fit a standard material into the landscape: the same distance haze as the terrain, and for flat things a small pull toward
 * the eye (same pixel, nearer depth), so pavement never flickers against coarse terrain far away.
 * o = { key, pull, vert, vertPars, pars, color, uniforms }
 */
function dress(m, o) {
  m.customProgramCacheKey = () => 'field-' + o.key;
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, atmo, o.uniforms);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nvarying vec3 vWq; ${o.vertPars ?? ''}`).replace('#include <project_vertex>', `#include <project_vertex>
      { vec4 q = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        q = instanceMatrix * q;
      #endif
      vWq = (modelMatrix * q).xyz; ${o.vert ?? ''} }
      ${o.pull ? `{ float D = length(mvPosition.xyz); mvPosition.xyz *= 1.0 - mix(0.0006, 0.007, smoothstep(60.0, 2500.0, D)) * float(${o.pull}); gl_Position = projectionMatrix * mvPosition; }` : ''}`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${ATMO_GLSL}\nvarying vec3 vWq; ${o.pars ?? ''}`).replace('#include <color_fragment>', `#include <color_fragment>\n${o.color ?? ''}`)
      .replace('#include <tonemapping_fragment>', 'gl_FragColor.rgb = aerial(gl_FragColor.rgb, cameraPosition, vWq);\n#include <tonemapping_fragment>');
    if (o.leaf) s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', 'float faceDirection = 1.0; vec3 normal = normalize(vNormal), nonPerturbedNormal = normal;');   // both sides of a card are lit alike
  };
  return m;
}
const lambert = (p, o) => dress(new THREE.MeshLambertMaterial(p), o);

/** Runway designators, one per end, white on black. */
function numerals(a, b) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 256; const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, 512, 256); g.fillStyle = '#fff'; g.font = 'bold 250px Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  [a, b].forEach((t, i) => { g.save(); g.translate(128 + i * 256, 138); g.scale(0.86, 1.18); g.fillText(t, 0, 0); g.restore(); });
  const t = new THREE.CanvasTexture(c); t.anisotropy = 8; return t;
}

const PAVE_PARS = /* glsl */`uniform sampler2D tN, tNum; uniform vec2 uRw; varying vec3 vP; varying vec4 vK;
  float line(float x, float h) { float w = fwidth(x) * 0.75 + 0.02; return (1.0 - smoothstep(h - w, h + w, abs(x))) * min(1.0, h / w * 1.2); }
  float span(float x, float a, float b) { return line(x - (a + b) * 0.5, (b - a) * 0.5); }`;
// vP = metres across, metres along, metres from the nearest edge. vK = kind (0 shoulder, 1 taxiway, 2 concrete, 3 runway, 4 road), tint.
const PAVE_COLOR = /* glsl */`{
  float o = vP.x, s = vP.y, D = length(vWq - cameraPosition), nearF = 1.0 - smoothstep(60.0, 500.0, D), k = vK.x;
  vec4 n1 = texture2D(tN, vWq.xz / 37.0), n2 = texture2D(tN, vWq.zx / 230.0 + 0.3), n3 = nearF > 0.0 ? texture2D(tN, vWq.xz / 2.3) : vec4(0.5), n4 = texture2D(tN, vec2(o / 11.0, s / 310.0));
  bool rwy = k > 2.5 && k < 3.5, slab = k > 1.5 && k < 2.5;
  vec3 c = slab ? vec3(0.255, 0.24, 0.21) : rwy ? vec3(0.102, 0.097, 0.089) : k < 0.5 ? vec3(0.165, 0.152, 0.13) : k > 3.5 ? vec3(0.15, 0.142, 0.128) : vec3(0.122, 0.115, 0.103);
  c *= (0.80 + 0.4 * n2.b) * (0.88 + 0.24 * n1.g) * (1.0 + (n3.r - 0.5) * 0.55 * nearF);
  float dust = smoothstep(0.52, 0.75, n1.a * 0.5 + n2.g * 0.5 + (rwy ? smoothstep(12.0, 0.0, vP.z) * 0.16 : 0.1)); c = mix(c, vec3(0.26, 0.225, 0.175), dust * 0.4);
  if (slab) { vec2 j = abs(fract(vP.xy / 7.5) - 0.5) * 7.5; float w = fwidth(o) + fwidth(s); float J = 1.0 - smoothstep(0.03, 0.09 + w, min(3.75 - j.x, 3.75 - j.y)); c *= 1.0 - 0.4 * J * (1.0 - smoothstep(0.4, 2.5, w)); vec2 id = floor(vP.xy / 7.5); c *= 0.93 + 0.14 * fract(sin(dot(id, vec2(12.99, 78.23))) * 43758.5); c *= 1.0 - 0.45 * smoothstep(0.62, 0.8, n1.b * 0.6 + n4.g * 0.4); }
  else {
    // paving lanes laid one by one, sealed joints, a few repair patches
    float lane = floor(o / 7.6), h = fract(sin(lane * 91.7 + floor(s / 410.0 + lane * 0.37) * 17.3) * 4375.5); c *= 0.9 + 0.2 * h;
    float e = abs(fract(o / 7.6) - 0.5) * 7.6; c *= 1.0 - 0.3 * (1.0 - smoothstep(0.02, 0.10 + fwidth(o), 3.8 - e)) * (1.0 - smoothstep(0.3, 2.0, fwidth(o)));
    float crack = abs(n1.b - 0.5 + (n1.r - 0.5) * 0.12); c *= 1.0 - 0.3 * (1.0 - smoothstep(0.001, 0.005, crack)) * nearF * smoothstep(0.5, 0.6, n2.b);
  }
  float paint = 0.0; vec3 pc = vec3(0.56, 0.55, 0.52);
  if (rwy) {
    float t = uRw.x * 0.5 - abs(s), a = abs(o), W = uRw.y * 0.5, sg = s > 0.0 ? 1.0 : -1.0;
    paint = line(a - W + 1.6, 0.45);
    paint = max(paint, line(o, 0.45) * span(mod(t - 82.0, 50.0), 0.0, 30.0) * step(82.0, t));
    paint = max(paint, span(t, 6.0, 36.0) * line(mod(a - 1.8, 3.6) - 1.8, 0.9) * span(a, 1.8, 19.8));
    paint = max(paint, span(t, 300.0, 345.0) * span(a, 6.0, 14.0));
    float q = mod(a - 6.0, 3.0); float bar = span(q, 0.0, 1.8);
    paint = max(paint, bar * (span(t, 150.0, 172.5) * span(a, 5.5, 14.2) + span(t, 450.0, 472.5) * span(a, 5.5, 11.2) + span(t, 600.0, 622.5) * span(a, 5.5, 8.2)));
    if (t > 44.0 && t < 62.0 && a < 9.0) { vec2 u = vec2(-o * sg / 18.0 + 0.5, 1.0 - (62.0 - t) / 18.0); u.x = u.x * 0.5; if (sg > 0.0) u.x += 0.5; u.y = 1.0 - u.y; paint = max(paint, smoothstep(0.35, 0.65, texture2D(tNum, vec2(u.x, 1.0 - u.y)).r)); }
    // tyre rubber: long streaks either side of the centreline through the touchdown zones
    float zone = smoothstep(110.0, 330.0, t) * (1.0 - smoothstep(560.0, 1050.0, t)), tr = exp(-pow((a - 3.2) / 3.3, 2.0)), st = texture2D(tN, vec2(o / 5.5, s / 720.0)).r * 0.6 + texture2D(tN, vec2(o / 1.9, s / 420.0 + 0.4)).r * 0.4;
    float rub = zone * tr * smoothstep(0.30, 0.62, st) * 0.85 + 0.25 * exp(-pow((a - 2.4) / 2.2, 2.0)) * smoothstep(0.35, 0.65, st);
    paint *= 0.70 + 0.30 * smoothstep(0.35, 0.55, n1.r * 0.5 + n3.g * 0.5); paint *= 1.0 - rub * 0.55; c = mix(c, vec3(0.032, 0.031, 0.03), clamp(rub, 0.0, 1.0) * 0.85);
  } else if (k > 0.5 && k < 1.5) { paint = line(o, 0.11 + fwidth(o) * 0.12) * 0.75 * (1.0 - smoothstep(0.5, 1.6, fwidth(o))); pc = vec3(0.50, 0.34, 0.05); paint = max(paint, line(vP.z - 1.2, 0.09) * nearF * 0.6); }
  diffuseColor.rgb = mix(c, pc, paint) * vK.y * ${GAIN.toFixed(2)};
  // sand drifts over the edge, so pavement ends in a ragged line instead of a cut
  float rag = (n1.r - 0.5) * 2.6 + (n3.r - 0.5) * 0.9 + (n4.b - 0.5) * 1.2, soft = rwy ? 0.0 : k > 3.5 ? 1.1 : slab ? 0.7 : k < 0.5 ? 3.0 : 1.4;
  if (soft > 0.0) diffuseColor.a = smoothstep(-0.15, 0.35 + soft, vP.z - soft * 0.55 + rag * soft * 0.42) * (k < 0.5 ? 0.92 : k > 3.5 ? 0.8 : 1.0);
}`;

/** Boxes with a purpose: aKind picks windows, glass, ribbed sheet or plain wall, all worked out in the shader. */
const BOX_VERT = /* glsl */`{ mat4 M = instanceMatrix; vec3 S = vec3(length(M[0].xyz), length(M[1].xyz), length(M[2].xyz)); vB = position * S; vBn = normal; vBs = S; vBk = aKind; }`;
const BOX_COLOR = /* glsl */`{
  float D = length(vWq - cameraPosition), up = step(0.5, vBn.y); vec3 wall = diffuseColor.rgb; float side = abs(vBn.x) > 0.5 ? vB.z : vB.x, len = abs(vBn.x) > 0.5 ? vBs.z : vBs.x, seed = fract(vBk);
  float g = fract(sin(dot(floor(vWq.xz * 0.7), vec2(12.99, 78.23))) * 43758.5), far = 1.0 - smoothstep(500.0, 1800.0, D);
  if (up > 0.5) { vec2 e = vBs.xz * 0.5 - abs(vB.xz); float r = min(e.x, e.y); wall = mix(wall * 0.72, vec3(0.30, 0.265, 0.215), 0.45); wall *= r < 0.35 ? 1.35 : 0.9 + 0.12 * g; if (vBk >= 3.0) wall = diffuseColor.rgb * (0.86 + 0.14 * step(0.5, fract(vB.x * 0.9))); }
  else {
    float k = floor(vBk), y = vB.y;
    wall *= mix(0.72, 1.0, smoothstep(0.0, 1.3, y));                                             // splash and dust at the foot
    if (k == 1.0) {
      float n = max(1.0, floor(len / 2.3)), m = max(1.0, floor(vBs.y / 2.9)); vec2 c = vec2((side / len + 0.5) * n, y / vBs.y * m), f = fract(c); float id = fract(sin(dot(floor(c), vec2(3.1, 7.7)) + seed * 91.0) * 437.5);
      vec2 a = abs(f - vec2(0.5, 0.55)), w = fwidth(c); float fr = (1.0 - smoothstep(0.24 - w.x, 0.24 + w.x, a.x)) * (1.0 - smoothstep(0.24 - w.y, 0.24 + w.y, a.y)), gl = (1.0 - smoothstep(0.18 - w.x, 0.18 + w.x, a.x)) * (1.0 - smoothstep(0.19 - w.y, 0.19 + w.y, a.y)); float on = step(0.22, id);
      wall = mix(wall, mix(vec3(0.16, 0.085, 0.045), vec3(0.62, 0.6, 0.55), step(0.5, seed)) * ${GAIN.toFixed(2)}, fr * on * 0.85); wall = mix(wall, vec3(0.045, 0.052, 0.06), gl * on * 0.9);
      wall *= 1.0 - 0.35 * smoothstep(vBs.y - 0.5, vBs.y - 0.35, y) * (1.0 - smoothstep(vBs.y - 0.3, vBs.y - 0.2, y));   // eaves band
    } else if (k == 2.0) { float f = abs(fract(side / 1.6) - 0.5); wall = mix(vec3(0.02, 0.034, 0.042) + 0.05 * smoothstep(0.0, vBs.y, y), vec3(0.4), step(0.46, f) * far); }
    else if (k == 3.0) wall *= 0.86 + 0.14 * step(0.5, fract(side * 0.9)) * far + 0.07;
  }
  diffuseColor.rgb = wall;
}`;

/** Collects boxes in runway axes, then emits the walls and their flat sun shadows as two draw calls. */
class Boxes {
  constructor() { this.a = []; }
  /** Boxes standing on the ground are sunk by SINK so slopes never show a gap; those on top of others (top) cast no flat shadow. */
  add(p, ry, x, y, z, color, kind = 0, top = false) { this.a.push([p, ry, x, y, z, color, kind, top]); return this; }
  build(mat, shade) {
    this.a.sort((a, b) => a[7] - b[7]); const n = this.a.length, mx = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new V3(), geo = BOX.clone(), k = new Float32Array(n), m = new THREE.InstancedMesh(geo, mat, n), c = new THREE.Color();
    this.a.forEach((b, i) => { m.setMatrixAt(i, mx.compose(b[0], q.setFromAxisAngle(Y, b[1]), s.set(b[2], b[3], b[4]))); m.setColorAt(i, c.setRGB(...b[5].map((v, j) => v * GAIN * WARM[j]))); k[i] = b[6]; });
    geo.setAttribute('aKind', new THREE.InstancedBufferAttribute(k, 1)); m.computeBoundingSphere(); m.castShadow = m.receiveShadow = true;
    const w = new THREE.InstancedMesh(BOX, shade, n); w.count = this.a.filter(b => !b[7]).length; w.instanceMatrix = m.instanceMatrix; w.boundingSphere = m.boundingSphere; w.renderOrder = 1; return [m, w];
  }
}
const BOX = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);

/**
 * Cheap sun shadows on level ground: faces turned to the sun are slid along the light onto the ground, where together they
 * cover the exact shadow once. For trees one upright card facing the sun does the same.
 */
function shadowMaterial(tree) {
  return new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { ...atmo, map: { value: tree ?? null } }, defines: tree ? { TREE: '', LIFT: '0.3' } : { LIFT: SINK.toFixed(1) },
    vertexShader: `uniform vec3 uSun; varying vec3 vW; varying vec2 vU; varying float vH;
      void main() { mat4 M = modelMatrix * instanceMatrix; vec3 o = M[3].xyz; vec2 d = uSun.xz / max(uSun.y, 0.2), u = normalize(uSun.xz); vec4 w; vU = uv; bool lit = true;
      #ifdef TREE
        float S = length(M[1].xyz), R = length(M[0].xyz); w = vec4(o + vec3(u.y, 0.0, -u.x) * position.x * R + vec3(0.0, position.y * S, 0.0), 1.0); vH = position.y;
      #else
        w = M * vec4(position, 1.0); lit = dot(normalize(mat3(M) * (normal / vec3(dot(M[0], M[0]), dot(M[1], M[1]), dot(M[2], M[2])))), uSun) > 0.0; vH = position.y;
      #endif
        float h = w.y - o.y; w.xz -= d * max(h - LIFT, 0.0); w.y = o.y + LIFT + 0.12; vW = w.xyz; vec4 v = viewMatrix * w; v.xyz *= 1.0 - mix(0.0012, 0.009, smoothstep(60.0, 2500.0, length(v.xyz))); gl_Position = lit ? projectionMatrix * v : vec4(2.0, 2.0, 2.0, 1.0); }`,
    fragmentShader: ATMO_GLSL + `varying vec3 vW; varying vec2 vU; varying float vH; uniform sampler2D map;
      void main() { float a = 0.62 * smoothstep(0.02, 0.12, uSun.y) * mix(0.55, 1.0, smoothstep(1.0, 3.0, uPower));
      #ifdef TREE
        a *= smoothstep(0.15, 0.6, texture2D(map, vU).a) * 0.9;
      #endif
        float D = length(vW - cameraPosition); a *= exp(-D * uHaze * 1.6) * (1.0 - 0.35 * vH); gl_FragColor = vec4(uAmb * 0.05, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }` });
}

/** Left half a Lombardy poplar, right half a round willow: painted leaf clumps with a sunlit crown and dark core. */
function treeTexture() {
  const c = document.createElement('canvas'), r = lcg(991); c.width = 256; c.height = 256; const g = c.getContext('2d');
  const blob = (x, y, R, l) => { g.fillStyle = `rgb(${l * 0.86 | 0},${l * 0.96 | 0},${l * 0.64 | 0})`; g.beginPath(); g.ellipse(x, y, R, R * 0.8, r() * 3, 0, 6.3); g.fill(); };
  g.fillStyle = '#5a4c3c'; g.fillRect(61, 190, 6, 66); g.fillRect(188, 170, 9, 86);
  for (let i = 0; i < 1100; i++) { const t = r(), w = 25 * Math.pow(Math.sin(Math.PI * Math.min(1, 0.06 + t * 0.9)), 0.7) * (1 - t * 0.35), a = (r() + r() - 1); blob(64 + a * w * 1.15, 236 - t * 224, 2 + r() * 4.2, 70 + 60 * r() + 60 * i / 1100 + 30 * t - Math.abs(a) * 25); }
  for (let i = 0; i < 1300; i++) { const a = r() * 6.28, q = Math.sqrt(r()), x = Math.cos(a) * q * 54, y = Math.sin(a) * q * 62; blob(192 + x + Math.sin(a * 5) * 4, 100 + y + (y > 30 ? r() * 14 : 0), 2.5 + r() * 5, 60 + 60 * r() + 55 * i / 1300 - y * 0.5); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
/** Three crossed cards. Normals lean outward and up so the crown shades like a volume. */
function treeGeometry(u0) {
  const p = [], n = [], t = [], id = []; for (let k = 0; k < 3; k++) { const a = k * Math.PI / 3, x = Math.cos(a), z = Math.sin(a), b = k * 4; for (const [s, y] of [[-0.5, 0], [0.5, 0], [0.5, 1], [-0.5, 1]]) { p.push(x * s, y, z * s); const v = new V3(x * s * 1.6, 0.35 + y * 0.6, z * s * 1.6).normalize(); n.push(v.x, v.y, v.z); t.push(u0 + (s + 0.5) * 0.5, y); } id.push(b, b + 1, b + 2, b, b + 2, b + 3); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(t, 2)); g.setIndex(id); return g;
}

/** Hardened aircraft shelter: earth-toned arch, thick front frame, dark recessed door, sloped rear. Vertex coloured, opening toward +Z. */
function shelterGeometry() {
  const p = [], c = [], id = [], R = 11.5, L = 34, N = 14, tone = (r, g, b) => [r * GAIN, g * GAIN, b * GAIN], at = (a, r, z) => [Math.cos(a) * r * 1.12, Math.max(0, Math.sin(a) * r * 0.86), z];
  const quad = (a, b, d, e, k) => { const i = p.length / 3; for (const v of [a, b, d, e]) { p.push(...v); c.push(...k); } id.push(i, i + 1, i + 2, i, i + 2, i + 3); };
  for (let i = 0; i < N; i++) {
    const a = i / N * Math.PI, b = (i + 1) / N * Math.PI, f = 0.9 + 0.12 * ((i * 7) % 3) / 2, body = tone(0.235 * f, 0.205 * f, 0.16 * f);
    for (let k = 0; k < 4; k++) quad(at(a, R, L / 2 - k * L / 4), at(a, R, L / 2 - (k + 1) * L / 4), at(b, R, L / 2 - (k + 1) * L / 4), at(b, R, L / 2 - k * L / 4), body.map(v => v * (k % 2 ? 0.95 : 1)));
    quad(at(a, R - 1.5, L / 2), at(a, R, L / 2), at(b, R, L / 2), at(b, R - 1.5, L / 2), tone(0.30, 0.275, 0.23));                 // front frame
    quad(at(a, R - 1.5, L / 2 - 2.5), at(a, R - 1.5, L / 2), at(b, R - 1.5, L / 2), at(b, R - 1.5, L / 2 - 2.5), tone(0.05, 0.046, 0.04));
    quad(at(a, 0, L / 2 - 2.5), at(a, R - 1.5, L / 2 - 2.5), at(b, R - 1.5, L / 2 - 2.5), at(b, 0, L / 2 - 2.5), tone(i % 2 ? 0.052 : 0.045, 0.052, 0.048));
    quad(at(a, R, -L / 2), at(a, 0, -L / 2 - 3), at(b, 0, -L / 2 - 3), at(b, R, -L / 2), tone(0.2, 0.175, 0.14));
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); g.setIndex(id); g.computeVertexNormals(); return g;
}

/** Fold a many-part model into one instanced mesh per material, so a parked line costs what one jet's materials cost. */
function instanceModel(root, mats) {
  root.updateMatrixWorld(true); const by = new Map(), inv = root.matrixWorld.clone().invert(), out = [];
  const walk = (o, vis) => { vis &&= o.visible; if (vis && o.isMesh && !Array.isArray(o.material) && o.material.visible && !o.isInstancedMesh && !o.isSkinnedMesh) { const l = by.get(o.material) ?? []; l.push(o); by.set(o.material, l); } for (const c of o.children) walk(c, vis); }; walk(root, true);
  for (const [mat, list] of by) {
    const need = ['position', 'normal', 'uv', 'color'].filter(k => k === 'position' || k === 'normal' || list.some(o => o.geometry.attributes[k])), D = Object.fromEntries(need.map(k => [k, []])), id = [], size = { position: 3, normal: 3, uv: 2, color: 3 }, v = new V3(); let base = 0;
    for (const o of list) {
      const g = o.geometry, M = inv.clone().multiply(o.matrixWorld), N = new THREE.Matrix3().getNormalMatrix(M), n = g.attributes.position.count, ix = g.index, cnt = ix ? ix.count : n, flip = M.determinant() < 0; if (!g.attributes.normal) g.computeVertexNormals();
      for (const k of need) { const A = g.attributes[k]; for (let i = 0; i < n; i++) if (k === 'position') { v.fromBufferAttribute(A, i).applyMatrix4(M); D[k].push(v.x, v.y, v.z); } else if (k === 'normal') { v.fromBufferAttribute(A, i).applyMatrix3(N).normalize(); D[k].push(v.x, v.y, v.z); } else for (let c = 0; c < size[k]; c++) D[k].push(A ? A.getComponent(i, c) : k === 'color' ? 1 : 0); }
      for (let i = 0; i + 2 < cnt; i += 3) { const a = ix ? ix.getX(i) : i, b = ix ? ix.getX(i + 1) : i + 1, c = ix ? ix.getX(i + 2) : i + 2; id.push(base + a, base + (flip ? c : b), base + (flip ? b : c)); }
      base += n;
    }
    const g = new THREE.BufferGeometry(); for (const k of need) g.setAttribute(k, new THREE.Float32BufferAttribute(D[k], size[k])); g.setIndex(id);
    const m = new THREE.InstancedMesh(g, mat, mats.length); mats.forEach((x, i) => m.setMatrixAt(i, x)); m.computeBoundingSphere(); m.castShadow = !mat.transparent; m.receiveShadow = true; m.renderOrder = list[0].renderOrder; out.push(m);
  }
  return out;
}

let shared;                                                       // materials and models common to every field
function kit(makeParked) {
  if (shared) return shared;
  const noise = noiseTexture(), leaves = treeTexture();
  const boxPars = { vertPars: 'attribute float aKind; varying vec3 vB, vBn, vBs; varying float vBk;', pars: 'varying vec3 vB, vBn, vBs; varying float vBk;', vert: BOX_VERT, color: BOX_COLOR };
  return (shared = { noise, leaves, parked: makeParked(), box: lambert({ color: 0xffffff }, { key: 'box', ...boxPars }), boxShade: shadowMaterial(), treeShade: shadowMaterial(leaves), shelter: lambert({ vertexColors: true, side: THREE.DoubleSide }, { key: 'shelter' }),
    tree: lambert({ map: leaves, alphaTest: 0.35, side: THREE.DoubleSide }, { key: 'tree', leaf: true, color: 'diffuseColor.rgb *= 0.38 + 0.42 * vMapUv.y;' }), shelterGeo: shelterGeometry(), poplar: treeGeometry(0), willow: treeGeometry(0.5) });
}
/** Small tiling noise in the layout of the sky module's: R fine, G medium, B broad, A cloudy. */
function noiseTexture(n = 256) {
  const r = lcg(5519), L = [6, 13, 28, 60, 122].map(k => [k, Float32Array.from({ length: k * k }, r)]), d = new Uint8Array(n * n * 4);
  const f = ([k, a], x, y) => { const u = x * k / n, v = y * k / n, i = u | 0, j = v | 0, p = u - i, q = v - j, s = p * p * (3 - 2 * p), t = q * q * (3 - 2 * q), g = (m, l) => a[(l % k) * k + m % k]; return (g(i, j) * (1 - s) + g(i + 1, j) * s) * (1 - t) + (g(i, j + 1) * (1 - s) + g(i + 1, j + 1) * s) * t; };
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const o = L.map(l => f(l, x, y)), i = (y * n + x) * 4; d[i] = (o[4] * 0.5 + o[3] * 0.3 + o[2] * 0.2) * 255; d[i + 1] = (o[2] * 0.6 + o[3] * 0.4) * 255; d[i + 2] = (o[0] * 0.55 + o[1] * 0.45) * 255; d[i + 3] = (o[0] * 0.4 + o[1] * 0.28 + o[2] * 0.18 + o[3] * 0.09 + o[4] * 0.05) * 255; }
  const t = new THREE.DataTexture(d, n, n); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true; return t;
}

export function buildAirbase(hf, rand, makeParked, { town = true } = {}) {
  const b = hf.base, L = b.length, W = b.width, K = kit(makeParked), g = new THREE.Group(), y0 = (b.elevLow + b.elevHigh) / 2, r = lcg(4000 + Math.round(b.heading * 31)); g.position.set(b.x, y0, b.z);
  // everything is laid out in runway coordinates (s along the landing direction, o to its right), relative to the field's centre
  const P = (s, o, up = 0) => { const p = hf.runwayPoint(s, o); return new V3(p.x - b.x, hf.height(p.x, p.z) + up - y0, p.z - b.z); }, ground = (x, z) => new V3(x - b.x, hf.height(x, z) - y0, z - b.z);
  const yaw = -b.heading * DEG;                                    // local -Z points along the landing direction
  // the apron goes where the ground is level; at Leh that is north of the strip, as in reality
  const bumpy = sd => { let v = 0; for (let s = -800; s <= 900; s += 100) for (const d of [180, 300, 420]) v += Math.abs(P(s, sd * d).y - P(s, 0).y); return v; }, side = town ? -1 : bumpy(1) < bumpy(-1) ? 1 : -1;

  // pavement: one mesh for the runway, one blended mesh for everything else
  const pave = parts => {
    const p = [], n = [], a = [], k = [], id = [];
    for (const { pts, w, kind, tint = 1, lift = 0.05, step = 26 } of parts) {
      let run = 0; for (let e = 0; e < pts.length - 1; e++) {
        const [s0, o0] = pts[e], [s1, o1] = pts[e + 1], len = Math.hypot(s1 - s0, o1 - o0), ds = (s1 - s0) / len, dn = (o1 - o0) / len, m = Math.max(1, Math.ceil(len / step)), c = Math.max(2, Math.ceil(w / 20) * 2), v0 = p.length / 3;
        for (let i = 0; i <= m; i++) for (let j = 0; j <= c; j++) { const t = i / m * len, x = (j / c - 0.5) * w, q = P(s0 + ds * t - dn * x, o0 + dn * t + ds * x, lift); p.push(q.x, q.y, q.z); n.push(0, 1, 0); const end = pts.length === 2 && kind !== 1 && kind !== 4 ? Math.min(t, len - t) : 99; a.push(x, kind === 3 || kind === 0 ? s0 + ds * t : run + t, Math.min(w / 2 - Math.abs(x), end)); k.push(kind, tint, 0, 0); }
        for (let i = 0; i < m; i++) for (let j = 0; j < c; j++) { const q = v0 + i * (c + 1) + j, u = q + c + 1; id.push(q, q + 1, u, u, q + 1, u + 1); } run += len;
      }
    }
    const e = new THREE.BufferGeometry(); e.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); e.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); e.setAttribute('aP', new THREE.Float32BufferAttribute(a, 3)); e.setAttribute('aK', new THREE.Float32BufferAttribute(k, 4)); e.setIndex(id); return e;
  };
  const paveMat = (key, pull, o) => lambert({ color: 0xffffff, side: THREE.DoubleSide, ...o }, { key, pull, uniforms: { tN: { value: K.noise }, tNum: { value: num }, uRw: { value: new THREE.Vector2(L, W) } }, vertPars: 'attribute vec3 aP; attribute vec4 aK; varying vec3 vP; varying vec4 vK;', vert: 'vP = aP; vK = aK;', pars: PAVE_PARS, color: PAVE_COLOR }), num = numerals(b.landing ?? '07', b.takeoff ?? '25');
  const lay = (parts, mat, order) => { const m = new THREE.Mesh(pave(parts), mat); m.receiveShadow = true; m.renderOrder = order; g.add(m); }, S = (s, d) => [s, side * d], A0 = -760, A1 = -185, B0 = 290, B1 = 815, rows = [[A0, A1, 248, 336], [B0, B1, 328, 416]];
  const soft = [
    { pts: [[-L / 2 - 75, 0], [L / 2 + 75, 0]], w: W + 17, kind: 0, lift: 0.03 },
    { pts: [S(A1, 10), S(A1, 336)], w: 18, kind: 1 }, { pts: [S(B1, 10), S(B1, 416)], w: 20, kind: 1 }, { pts: [S(B1, 262), S(1080, 215), S(L / 2 - 40, 60), S(L / 2 - 26, 8)], w: 20, kind: 1 },
    ...rows.flatMap(([s0, s1, d0, d1]) => [{ pts: [S(s0, d0), S(s1, d0)], w: 15, kind: 1 }, { pts: [S(s0, d1), S(s1, d1)], w: 12, kind: 1 }, { pts: [S(s0, d0), S(s0, d1)], w: 12, kind: 1 }]),
    { pts: [S(405, 270), S(735, 270)], w: 92, kind: 2, lift: 0.07 }, { pts: [S(-115, 268), S(150, 268)], w: 80, kind: 2, tint: 0.92, lift: 0.07 }, { pts: [S(A1, 256), S(-110, 260)], w: 14, kind: 1 }, { pts: [S(150, 268), S(405, 278)], w: 12, kind: 1 },
    { pts: [S(-140, 330), S(230, 345), S(270, 470), S(700, 478)], w: 6.5, kind: 4 }, { pts: [S(-880, 390), S(-250, 392), S(-140, 330)], w: 6, kind: 4 }, { pts: [S(-1300, 135), S(-880, 390)], w: 6, kind: 4 },
  ];
  for (const [s0, s1, d0, d1] of rows) for (let i = 0; i < 7; i++) soft.push({ pts: [S(s0 + 42 + i * (s1 - s0 - 60) / 7, d0), S(s0 + 42 + i * (s1 - s0 - 60) / 7, d1 - 34)], w: 17, kind: 2, tint: 0.9 });
  lay(soft, paveMat('pave', 1, { transparent: true, depthWrite: false }), 0); lay([{ pts: [[-L / 2, 0], [L / 2, 0]], w: W, kind: 3, lift: 0.06 }], paveMat('runway', 1.25), 1);

  // lighting: small lamps by day, full strength when the sun is low or down
  const lp = [], lc = [], light = (v, r, gg, bb) => { lp.push(v.x, v.y, v.z); lc.push(r, gg, bb); };
  for (let s = -L / 2; s <= L / 2; s += 60) for (const o of [-W / 2 - 3, W / 2 + 3]) light(P(s, o, 0.4), 1, 0.85, 0.55);
  for (let o = -W / 2; o <= W / 2; o += 4) { light(P(-L / 2 - 2, o, 0.4), 0.2, 1, 0.4); light(P(L / 2 + 2, o, 0.4), 1, 0.15, 0.1); }
  for (let i = 1; i < 11; i++) for (const o of i === 6 ? [-14, -9, -4, 0, 4, 9, 14] : [-1.5, 0, 1.5]) light(P(-L / 2 - i * 42, o, 1.2), 1, 0.95, 0.85);
  const lights = new THREE.BufferGeometry(); lights.setAttribute('position', new THREE.Float32BufferAttribute(lp, 3)); lights.setAttribute('color', new THREE.Float32BufferAttribute(lc, 3));
  const dot = document.createElement('canvas'); dot.width = dot.height = 32; { const c = dot.getContext('2d'), q = c.createRadialGradient(16, 16, 1, 16, 16, 16); q.addColorStop(0, '#fff'); q.addColorStop(0.3, 'rgba(255,255,255,.7)'); q.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = q; c.fillRect(0, 0, 32, 32); }
  const lm = new THREE.PointsMaterial({ map: new THREE.CanvasTexture(dot), size: 1.6, vertexColors: true, sizeAttenuation: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }), lamps = new THREE.Points(lights, lm); lamps.renderOrder = 3; g.add(lamps);
  // PAPI on the left of the landing touchdown zone, set around the published glidepath
  const papi = [0, 1, 2, 3].map(i => { const m = new THREE.Mesh(new THREE.SphereGeometry(0.9, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff })); m.position.copy(P(-L / 2 + b.approach.aim, -W / 2 - 14 - i * 8, 0.9)); g.add(m); return m; });

  // structures
  const near = new THREE.Group(); g.add(near); const B = new Boxes(), box = (s, d, ry, x, y, z, c, k, up = 0) => B.add(P(s, side * d, up - (up ? 0 : SINK)), yaw + ry, x, y + (up ? 0 : SINK), z, c, k, up > 0), sh = [], q = new THREE.Quaternion(), one = new V3(1, 1, 1);
  const sand = [0.30, 0.262, 0.205], pale = [0.40, 0.365, 0.30], grey = [0.20, 0.205, 0.2], olive = [0.075, 0.08, 0.05];
  for (const [s0, s1, , d1] of rows) for (let i = 0; i < 7; i++) {
    const s = s0 + 42 + i * (s1 - s0 - 60) / 7; sh.push(new THREE.Matrix4().compose(P(s, side * (d1 - 27), -0.2), q.setFromAxisAngle(Y, yaw + (side > 0 ? -Math.PI / 2 : Math.PI / 2)).clone(), one));
    if (i < 6) box(s + (s1 - s0 - 60) / 14, d1 - 27, 0, 1.1, 5.2, 30, [0.27, 0.245, 0.2], 0);           // blast wall between bays
  }
  const sm = new THREE.InstancedMesh(K.shelterGeo, K.shelter, sh.length); sh.forEach((m, i) => sm.setMatrixAt(i, m)); sm.computeBoundingSphere(); sm.castShadow = sm.receiveShadow = true; near.add(sm);
  // control tower: shaft, gallery, glazed cab, roof, mast
  box(230, 205, 0, 8.5, 17, 8.5, pale, 1.7); box(230, 205, 0, 11.5, 1, 11.5, [0.42, 0.39, 0.34], 0, 17); box(230, 205, 0.0, 9.6, 3.6, 9.6, grey, 2, 18); box(230, 205, 0, 11.2, 0.8, 11.2, [0.44, 0.42, 0.38], 0, 21.6); box(230, 205, 0, 0.3, 6, 0.3, [0.4, 0.08, 0.05], 0, 22.4); box(230, 222, 0, 20, 5.5, 14, pale, 1.2);
  // hangars, terminal, technical blocks, barracks
  box(20, 338, 0, 40, 12, 58, [0.215, 0.235, 0.235], 3); box(-60, 338, 0, 40, 12, 46, [0.255, 0.235, 0.19], 3); box(18, 308.5, 0, 34, 9, 1.4, [0.06, 0.07, 0.075], 3); box(100, 330, 0, 22, 7, 40, sand, 1.4);
  for (const [s, d, x, y, z, k] of [[330, 505, 16, 7, 44, 1.3], [390, 508, 14, 7, 40, 1.6], [460, 500, 40, 6.5, 14, 1.8], [530, 512, 14, 9, 34, 1.4], [600, 505, 34, 6, 12, 1.1], [668, 512, 13, 6.5, 40, 1.7], [-700, 412, 40, 6, 13, 1.2], [-620, 420, 12, 6.5, 34, 1.6], [-540, 412, 36, 6, 12, 1.9], [-430, 418, 12, 7, 30, 1.3], [-350, 414, 38, 6, 13, 1.5]]) { box(s, d, 0, x, y, z, k % 1 > 0.5 ? sand : pale, k); if (y > 6.4) box(s + 2, d - 4, 0, 4, 2.4, 4, sand, 0, y); }
  // vehicles and stores on the apron
  const car = (s, d, a, c, l = 6.4, h = 2.3) => { B.add(P(s, side * d, 0.5), yaw + a, 2.3, h - 0.5, l * 0.68, c, 0, true); const f = P(s, side * d, 0.5); f.addScaledVector(new V3(Math.sin(yaw + a), 0, Math.cos(yaw + a)), l * 0.44); B.add(f, yaw + a, 2.2, 1.7, l * 0.26, c.map(v => v * 1.15), 2, true); B.add(P(s, side * d, -SINK), yaw + a, 1.9, 0.6 + SINK, l * 0.9, [0.02, 0.02, 0.02], 0); };
  for (const [s, d, a, c, l] of [[452, 306, 1.5, olive, 8], [520, 304, 1.7, olive, 6], [566, 308, 1.4, [0.30, 0.22, 0.03], 5], [650, 305, 1.6, olive, 8], [-20, 246, 0.3, [0.4, 0.4, 0.38], 5], [62, 250, 0.2, olive, 7], [74, 251, 0.2, olive, 7], [86, 249, 0.2, olive, 7], [246, 246, 1.5, [0.34, 0.05, 0.03], 9], [254, 246, 1.5, [0.34, 0.05, 0.03], 9]]) car(s, d, a, c, l);
  // perimeter wall on the apron side
  const wall = [[-1330, 118], [-900, 415], [-240, 440], [-140, 540], [760, 545], [905, 330], [L / 2 - 30, 200], [L / 2 + 160, 80]];
  for (let i = town ? 0 : 1; i < wall.length - 1; i++) { const [s0, d0] = wall[i], [s1, d1] = wall[i + 1], len = Math.hypot(s1 - s0, d1 - d0), n = Math.ceil(len / 24); for (let j = 0; j < n; j++) { const t = (j + 0.5) / n, a = Math.atan2(side * (d1 - d0), s1 - s0); box(s0 + (s1 - s0) * t, d0 + (d1 - d0) * t, -a, 0.35, 2.6, len / n + 0.4, [0.33, 0.30, 0.25], 0); } }
  near.add(...B.build(K.box, K.boxShade));
  // radar head and fuel tanks
  const dome = new THREE.Mesh(new THREE.SphereGeometry(6.5, 20, 14), lambert({ color: new THREE.Color(0.55, 0.54, 0.5).multiplyScalar(1.6) }, { key: 'plain' })); dome.position.copy(P(960, side * 430, 13)); near.add(dome); B.a.length = 0; const st = P(960, side * 430, -0.5); B.add(st, yaw, 7, 9, 7, sand, 1.3);
  near.add(...B.build(K.box, K.boxShade));
  // the flight line, nose out toward the runway
  const jets = [430, 486, 542, 598, 654].map((s, i) => new THREE.Matrix4().compose(P(s, side * 278, 2.35), new THREE.Quaternion().setFromAxisAngle(Y, yaw + (side > 0 ? Math.PI / 2 : -Math.PI / 2)), one)); near.add(...instanceModel(K.parked, jets));

  if (town) settle(hf, g, K, ground, b, r).catch(e => console.warn('Town not placed', e));

  const aim = P(-L / 2 + b.approach.aim, 0).add(g.position), tmp = new V3();
  return { group: g, update(cam) {
    tmp.copy(cam).sub(aim); const d = tmp.length(), el = Math.atan2(tmp.y, Math.hypot(tmp.x, tmp.z)) / DEG, sz = Math.min(9, Math.max(1, d / 900)), day = atmo.uPower.value > 2 ? Math.min(1, Math.max(0, (atmo.uSun.value.y - 0.18) / 0.15)) : 0;
    papi.forEach((m, i) => { m.material.color.setRGB(...(el > b.approach.glide + (1.5 - i) * 0.4 ? [3, 3, 3] : [3, 0.1, 0.05])); m.scale.setScalar(sz * (1 - day * 0.45)); });
    lm.size = Math.min(16, 0.7 + d / 700) * (1 - day * 0.5); lm.opacity = 1 - day * 0.45; g.visible = d < 60000; near.visible = d < 24000; for (const c of g.userData.cells ?? []) c.visible = Math.hypot(cam.x - b.x - c.userData.x, cam.z - b.z - c.userData.z) < c.userData.far;
  } };
}

/** Leh town, the river villages and their groves, planted where the satellite picture shows houses and trees. */
async function settle(hf, g, K, ground, b, r) {
  const f = hf.fine, span = 6400, n = 4096, mpp = f.size * f.mpp / n, w = Math.round(span * 2 / mpp), x0 = Math.round((-span - f.ox) / mpp), z0 = Math.round((-span - f.oz) / mpp);
  const bm = await createImageBitmap(await (await fetch('data/leh_alb.jpg')).blob(), x0, z0, w, w, { colorSpaceConversion: 'none' }), c = new OffscreenCanvas(w, w), cx = c.getContext('2d', { willReadFrequently: true }); cx.drawImage(bm, 0, 0); bm.close(); const px = cx.getImageData(0, 0, w, w).data;
  const at = (x, z) => ((Math.round((z + span) / mpp) * w + Math.round((x + span) / mpp)) * 4), green = (x, z) => { const i = at(x, z); return px[i + 1] - Math.max(px[i], px[i + 2]); }, wet = (x, z) => { const i = at(x, z); return px[i + 2] - px[i] > 6; };
  const flat = (x, z, k) => { const h = hf.height(x, z); return Math.abs(hf.height(x + 20, z) - h) + Math.abs(hf.height(x, z + 20) - h) < k; }, clear = (x, z) => { const dx = x - b.x, dz = z - b.z, s = dx * b.axis.x + dz * b.axis.z, o = -dx * b.axis.z + dz * b.axis.x; return !(o > -570 && o < 230 && Math.abs(s) < 1750) && !(Math.abs(o) < 260 && Math.abs(s) < 3000); };
  const cells = new Map(), CELL = 1600, cell = (x, z) => { const k = Math.floor(x / CELL) + ',' + Math.floor(z / CELL); if (!cells.has(k)) cells.set(k, { x: (Math.floor(x / CELL) + 0.5) * CELL, z: (Math.floor(z / CELL) + 0.5) * CELL, B: new Boxes(), T: [[], []] }); return cells.get(k); };
  // houses: [centre x, z, radius, count, share that needs trees nearby]
  const used = new Set(), WALL = [[0.47, 0.44, 0.38], [0.37, 0.32, 0.25], [0.29, 0.24, 0.18], [0.42, 0.38, 0.31], [0.25, 0.205, 0.15], [0.33, 0.29, 0.23], [0.30, 0.28, 0.25], [0.28, 0.17, 0.115]];
  for (const [X, Z, R, N, lush] of [[2350, -1750, 1050, 1500, 0], [2900, -3000, 1200, 500, 0.8], [-1400, 1150, 700, 90, 0.6], [1900, 1900, 900, 170, 0.5], [4300, 1500, 1100, 420, 0], [-3900, -600, 700, 90, 0.7], [600, 1250, 500, 60, 0]]) for (let k = 0, t = 0; k < N && t < N * 14; t++) {
    const a = r() * 6.283, q = R * Math.sqrt(r()) * (0.55 + 0.6 * r()), turn = Math.sin(X + Math.floor((X + Math.cos(a) * q) / 420) * 2.1 + Math.floor((Z + Math.sin(a) * q) / 420) * 1.3) * 0.5, ca = Math.cos(turn), sa = Math.sin(turn);
    const u = Math.round((Math.cos(a) * q * ca + Math.sin(a) * q * sa) / 17) * 17 + (r() - 0.5) * 4, v = Math.round((-Math.cos(a) * q * sa + Math.sin(a) * q * ca) / 20) * 20 + (r() - 0.5) * 5, x = X + u * ca - v * sa, z = Z + u * sa + v * ca, key = Math.round(x / 14) + ',' + Math.round(z / 14);
    if (Math.max(Math.abs(x), Math.abs(z)) > span - 200 || used.has(key) || !clear(x, z) || green(x, z) > 9 || wet(x, z) || !flat(x, z, 4)) continue;
    if (r() < lush && green(x + 45, z) < 6 && green(x - 45, z) < 6 && green(x, z + 45) < 6 && green(x, z - 45) < 6) continue;
    used.add(key); k++; const C = cell(x, z), p = ground(x, z), sx = 8 + r() * 6, sz = 8 + r() * 7, st = r() < 0.55 ? 2 : r() < 0.6 ? 1 : 3, h = st * 3.05 + 0.5, lit = 0.8 + r() * 0.3, m = WALL[Math.floor(r() * r() * 1.3 * WALL.length) % WALL.length].map(v => v * lit); p.y -= SINK;
    C.B.add(p.clone(), -turn, sx, h + SINK, sz, m, 1 + r() * 0.99);
    if (r() < 0.45) { p.y += h + SINK; C.B.add(new V3(p.x + (sx * 0.22) * (r() < 0.5 ? -1 : 1), p.y, p.z), -turn, sx * 0.45, 2.7, sz * 0.5, m, 1 + r() * 0.99, true); }
    else if (r() < 0.4) { p.y += h + SINK; C.B.add(new V3(p.x + 2, p.y, p.z + 2), -turn, 1.3, 1.5, 1.3, [0.03, 0.03, 0.03], 0, true); }
  }
  // trees: poplars in rows and clumps, willows by the water; density falls away from the field
  let k = 0; for (let t = 0; t < 400000 && k < 26000; t++) {
    const x = (r() - 0.5) * 2 * (span - 100), z = (r() - 0.5) * 2 * (span - 100), gr = green(x, z); if (gr < (Math.hypot(x - 2600, z + 2300) < 1900 ? 2 : 5) || Math.sin(x * 0.021 + Math.sin(z * 0.013) * 2) + Math.sin(z * 0.027 + Math.sin(x * 0.009) * 2.4) < (Math.hypot(x - 2600, z + 2300) < 1900 ? -0.9 : 0.1) || !clear(x, z) || r() < (Math.hypot(x, z) - 1500) / span || used.has(Math.round(x / 14) + ',' + Math.round(z / 14))) continue;
    const kind = r() < 0.6 ? 0 : 1, C = cell(x, z), n = 2 + Math.floor(r() * 5), dir = r() * 3.14; for (let i = 0; i < n; i++) { const xx = x + Math.cos(dir) * i * 6 + r() * 3, zz = z + Math.sin(dir) * i * 6 + r() * 3; C.T[kind].push([ground(xx, zz), kind ? 6 + r() * 4 : 10 + r() * 8, r()]); k++; }
  }
  const mx = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new V3(), col = new THREE.Color(); g.userData.cells = [];
  for (const C of cells.values()) {
    const G = new THREE.Group(); G.userData = { x: C.x - b.x, z: C.z - b.z, far: 15000 }; if (C.B.a.length) G.add(...C.B.build(K.box, K.boxShade));
    const T = new THREE.Group(); T.userData = { x: C.x - b.x, z: C.z - b.z, far: 8000 };
    C.T.forEach((l, kind) => {
      if (!l.length) return; const m = new THREE.InstancedMesh(kind ? K.willow : K.poplar, K.tree, l.length), w = new THREE.InstancedMesh(kind ? CARD[1] : CARD[0], K.treeShade, l.length); w.instanceMatrix = m.instanceMatrix; w.renderOrder = 1;
      l.forEach(([p, h, v], i) => { p.y -= 0.3; m.setMatrixAt(i, mx.compose(p, q.setFromAxisAngle(Y, v * 6.28), s.set(kind ? h * 1.05 : h * 0.42, h, kind ? h * 1.05 : h * 0.42))); m.setColorAt(i, col.setRGB(0.6 + v * 0.35, 0.68 + (v * 7 % 1) * 0.28, 0.45 + v * 0.2)); }); m.computeBoundingSphere(); w.boundingSphere = m.boundingSphere; T.add(m, w);
    });
    g.add(G, T); g.userData.cells.push(G, T);
  }
}
const card = u => { const g = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0), t = g.attributes.uv; for (let i = 0; i < t.count; i++) t.setX(i, u + t.getX(i) * 0.5); return g; }, CARD = [card(0), card(0.5)];
