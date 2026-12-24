import * as THREE from '../core/three.js';
import { DEG } from '../core/math.js';

const mat = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.25, side: THREE.DoubleSide, ...o });
/** Two-tone livery with soft camouflage edges, panel lines, rivets and weathering, evaluated in model space. */
function skin(top, belly, patch, o = {}) {
  const m = mat(0xffffff, { roughness: 0.5, metalness: 0.12, ...o }), c = [top, belly, patch].map(x => new THREE.Color(x));
  m.onBeforeCompile = s => {
    s.uniforms.uT = { value: c[0] }; s.uniforms.uB = { value: c[1] }; s.uniforms.uP = { value: c[2] };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vO; varying vec3 vON;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvO = position; vON = normal;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vO, vON; uniform vec3 uT, uB, uP;
      float h2(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
      float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + 1.0), f.x), f.y); }
      float ln(float x, float w, float s){ float d = abs(fract(x / s) - 0.5) * s; float a = max(fwidth(x), 1e-4); return 1.0 - smoothstep(w, w + a * 1.2, (0.5 * s - d)); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      float nb = vn(vO.zx * 0.42 + 3.7) * 0.7 + vn(vO.zx * 1.1) * 0.3; float side = smoothstep(-0.05, 0.12, vO.y + (nb - 0.5) * 0.35 + abs(vON.y) * sign(vON.y) * 0.5);
      vec3 liv = mix(uB, mix(uT, uP, smoothstep(0.52, 0.56, nb)), side);
      float fade = 1.0 - smoothstep(0.02, 0.09, fwidth(vO.z)); float l = max(ln(vO.z, 0.006, 1.15), ln(vO.x + vO.y * 0.6, 0.006, 0.86)); float rv = (1.0 - smoothstep(0.008, 0.016, length(vec2(fract(vO.z * 9.0) - 0.5, (fract((vO.z) / 1.15 + 0.035) - 0.0)) * vec2(0.11, 1.15)))) * 0.4;
      liv *= 1.0 - fade * 0.26 * l; liv *= 0.9 + 0.2 * vn(vO.zx * vec2(1.2, 7.0)); diffuseColor.rgb = liv;`);
  }; m.customProgramCacheKey = () => 'skin'; return m;
}
const M = {
  tTop: skin(0x53635f, 0x858e87, 0x465652), rTop: skin(0x68747c, 0x7f8a90, 0x5d6972), fTop: skin(0x49647c, 0x8fa3ae, 0x2d4051),
  suTop: skin(0x7d8b97, 0xa9b4bd, 0x66778a), mTop: skin(0x6c7f93, 0x9cabb7, 0x55687d), vipBlue: mat(0x1f4fa0, { metalness: 0.1 }),
  grey: mat(0x79838c), greyD: mat(0x5e6870), pod: mat(0x1c2126, { roughness: 0.35 }), dark: mat(0x23272b, { roughness: 0.7 }), metal: mat(0x6b645c, { metalness: 0.85, roughness: 0.38 }), radome: mat(0x3d444a, { roughness: 0.6 }),
  glass: new THREE.MeshStandardMaterial({ color: 0x2b2412, metalness: 0.9, roughness: 0.08, envMapIntensity: 1.6 }),
  white: mat(0xdfe4e8, { metalness: 0.05 }), tyre: mat(0x16181a, { roughness: 0.95 }), missile: mat(0xd9dcdd, { metalness: 0.1 }), hole: new THREE.MeshBasicMaterial({ color: 0x07090a, side: THREE.DoubleSide }),
};
export const HOT = Object.values(M).filter(m => m.emissive);
/** Clear canopy, so the pilot and seat are visible from outside. */
const CLEAR = new THREE.MeshPhysicalMaterial({ color: 0x8fa09c, transparent: true, opacity: 0.4, roughness: 0.04, metalness: 0, side: THREE.DoubleSide, depthWrite: false, envMapIntensity: 2.2, clearcoat: 1 });

/** Loft a skin through elliptical-ish sections: [z, halfWidth, halfHeight, y, squareness]. */
function loft(secs, seg = 28, x0 = 0) {
  const p = [], id = [];
  for (const [z, w, h, y = 0, e = 1] of secs) for (let i = 0; i <= seg; i++) { const a = i / seg * Math.PI * 2, c = Math.cos(a), s = Math.sin(a); p.push(x0 + Math.sign(c) * Math.abs(c) ** e * w, y + Math.sign(s) * Math.abs(s) ** e * h, z); }
  for (let j = 0; j < secs.length - 1; j++) for (let i = 0; i < seg; i++) { const a = j * (seg + 1) + i, b = a + seg + 1; id.push(a, a + 1, b, b, a + 1, b + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(id); g.computeVertexNormals(); return g;
}
/** Thin aerofoil panel between two chords, each [x, y, zLeading, zTrailing]. */
function panel(r, t, tc = 0.05) {
  const cs = [0, 0.04, 0.15, 0.35, 0.65, 1], th = [0, 0.45, 0.85, 1, 0.65, 0.04], p = [], id = [], ring = [];
  const dir = new THREE.Vector3(t[0] - r[0], t[1] - r[1], 0).normalize(), nx = -dir.y, ny = dir.x;
  for (const [i, s] of [[0, r], [1, t]]) { const c = s[3] - s[2]; for (const sg of [1, -1]) for (let k = 0; k < cs.length; k++) { const o = sg * th[k] * c * tc / 2 * (i ? 0.7 : 1); p.push(s[0] + nx * o, s[1] + ny * o, s[2] + cs[k] * c); } }
  const K = cs.length; for (const sg of [0, 1]) for (let k = 0; k < K - 1; k++) { const a = sg * K + k, b = a + 2 * K; id.push(a, a + 1, b, b, a + 1, b + 1); }
  for (let k = 0; k < K - 1; k++) { const a = 2 * K + k, b = 3 * K + k; id.push(a, b, a + 1, a + 1, b, b + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(id); const f = g.toNonIndexed(); f.computeVertexNormals(); return f;
}
const add = (g, geo, m, pos) => { const x = new THREE.Mesh(geo, m); if (pos) x.position.set(...pos); x.castShadow = x.receiveShadow = true; g.add(x); return x; };
const both = fn => { fn(1); fn(-1); };
const cyl = (r1, r2, l, s = 16) => new THREE.CylinderGeometry(r1, r2, l, s).rotateX(Math.PI / 2);

function decalTexture(draw, w = 128, h = 128) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; }
let roundelM, flashM, flashL, serialM, dangerM, scriptM, arrowM;
/** Side markings: roundel, script name, ejection-seat triangle, rescue arrow. */
function stencils(g, s, x, y, z) {
  const q = (m, w, h, dy, dz, dx = 0) => { const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h).rotateY(s * Math.PI / 2), m); p.position.set(s * (x + dx), y + dy, z + dz); g.add(p); };
  q(roundelM, 0.42, 0.42, 0.02, 0.15, 0.025); q(scriptM, 0.72, 0.3, 0.1, -0.72, -0.045); q(dangerM, 0.24, 0.24, 0.22, 0.78, 0.035); q(arrowM, 0.44, 0.13, -0.2, -0.62, -0.02);
}
function decals() {
  if (roundelM) return;
  const dm = t => new THREE.MeshStandardMaterial({ map: t, transparent: true, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, side: THREE.DoubleSide, depthWrite: false });
  roundelM = dm(decalTexture(c => { for (const [r, f] of [[62, '#ec6a28'], [41, '#f5f5f1'], [21, '#1c8048']]) { c.fillStyle = f; c.beginPath(); c.arc(64, 64, r, 0, 7); c.fill(); } }));
  flashM = dm(decalTexture((c, w, h) => { ['#e8712a', '#f2f2ee', '#1f7a3d'].forEach((f, i) => { c.fillStyle = f; c.fillRect(i * w / 3, 0, w / 3 + 1, h); }); }));
  flashL = dm(decalTexture((c, w, h) => { ['#1f7a3d', '#f2f2ee', '#e8712a'].forEach((f, i) => { c.fillStyle = f; c.fillRect(i * w / 3, 0, w / 3 + 1, h); }); }));
  const txt = (s, font, col, w, h) => dm(decalTexture(c => { c.fillStyle = col; c.font = font; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(s, w / 2, h / 2); }, w, h));
  serialM = txt('LA-5031', 'bold 58px Saira, Arial', '#14191d', 256, 64); scriptM = txt('Tejas', 'italic 92px "Snell Roundhand", "Segoe Script", "Brush Script MT", cursive', '#14191d', 256, 107);
  dangerM = dm(decalTexture(c => { c.fillStyle = '#f4f4f0'; c.beginPath(); c.moveTo(4, 8); c.lineTo(124, 8); c.lineTo(64, 122); c.fill(); c.strokeStyle = '#c8232c'; c.lineWidth = 5; c.stroke(); c.fillStyle = '#c8232c'; c.beginPath(); c.moveTo(36, 30); c.lineTo(92, 30); c.lineTo(64, 84); c.fill(); }));
  arrowM = dm(decalTexture(c => { c.fillStyle = '#f0c419'; c.beginPath(); c.moveTo(0, 20); c.lineTo(170, 20); c.lineTo(170, 2); c.lineTo(254, 32); c.lineTo(170, 62); c.lineTo(170, 44); c.lineTo(0, 44); c.fill(); }, 256, 64));
}
function flame(len, r) {
  const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { uP: { value: 0 }, uT: { value: 0 } },
    vertexShader: `varying vec2 vU; uniform float uP; void main(){ vU = uv; vec3 p = position; p.z *= 0.35 + 0.65 * uP; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); }`,
    fragmentShader: `varying vec2 vU; uniform float uP, uT; void main(){ float x = 1.0 - vU.y; float d = 0.6 + 0.4 * sin(x * 34.0 - 1.0) * (1.0 - x); float f = pow(1.0 - x, 1.7) * uP * (0.92 + 0.08 * sin(uT * 90.0 + x * 20.0)); vec3 c = mix(vec3(0.25, 0.32, 1.0), vec3(1.0, 0.5, 0.16), smoothstep(0.02, 0.35, x)); c = mix(c, vec3(1.0, 0.85, 0.6), d * 0.5 * (1.0 - x)); gl_FragColor = vec4(c * f * d * 1.7, 1.0); }` });
  const g = new THREE.CylinderGeometry(r, r * 0.25, len, 20, 8, true).rotateX(-Math.PI / 2).translate(0, 0, len / 2);
  const mesh = new THREE.Mesh(g, m); mesh.userData.flame = m; mesh.renderOrder = 6; return mesh;
}
export function missileMesh(key) {
  if (key === 'lgb' || key === 'agm') {                                     // Paveway-style bomb with seeker and canards, or a winged ASM
    const g = new THREE.Group(), L = key === 'lgb' ? 3.9 : 3.9, r = key === 'lgb' ? 0.19 : 0.2, o = key === 'lgb' ? M.olive ?? M.greyD : M.missile;
    add(g, cyl(r, r * 0.8, L * 0.7), key === 'lgb' ? M.greyD : M.missile, [0, 0, 0.2]); add(g, new THREE.SphereGeometry(r, 14, 10).scale(1, 1, 1.6), M.radome, [0, 0, -L * 0.17]); add(g, cyl(0.08, r * 0.6, 0.7), M.glass, [0, 0, -L * 0.36]);
    for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + Math.PI / 4, fn = add(g, new THREE.BoxGeometry(key === 'lgb' ? 0.55 : 0.9, 0.02, 0.5), M.greyD); fn.position.set(Math.cos(a) * (r + 0.2), Math.sin(a) * (r + 0.2), L * 0.42); fn.rotation.z = a; const c = add(g, new THREE.BoxGeometry(0.28, 0.02, 0.22), M.greyD); c.position.set(Math.cos(a) * (r + 0.1), Math.sin(a) * (r + 0.1), -L * 0.25); c.rotation.z = a; }
    return g;
  }
  if (key === 'manpad') { const g = new THREE.Group(); add(g, cyl(0.04, 0.04, 1.5), M.olive ?? M.greyD, [0, 0, 0]); return g; }
  const g = new THREE.Group(), L = key === 'meteor' || key === 'r77' || key === 'astra' ? 3.6 : 2.9, r = 0.09;
  add(g, cyl(r, r, L * 0.86), M.missile, [0, 0, L * 0.07]); add(g, new THREE.ConeGeometry(r, L * 0.14, 14).rotateX(-Math.PI / 2), M.radome, [0, 0, -L * 0.43]);
  if (key === 'meteor') both(s => add(g, new THREE.BoxGeometry(0.1, 0.11, L * 0.45), M.greyD, [s * 0.1, -0.08, L * 0.16]));
  for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + Math.PI / 4, f = add(g, new THREE.BoxGeometry(0.24, 0.012, 0.26), M.greyD); f.position.set(Math.cos(a) * 0.18, Math.sin(a) * 0.18, L * 0.42); f.rotation.z = a; if (key !== 'meteor') { const e = add(g, new THREE.BoxGeometry(0.12, 0.012, 0.9), M.greyD); e.position.set(Math.cos(a) * 0.13, Math.sin(a) * 0.13, 0); e.rotation.z = a; } }
  return g;
}
function gearLeg(pos, r, twin, len) {
  const g = new THREE.Group(); g.position.set(pos[0], pos[1] + len, pos[2]);
  add(g, new THREE.CylinderGeometry(0.075, 0.09, len, 10), M.white, [0, -len / 2, 0]); add(g, new THREE.CylinderGeometry(0.04, 0.04, len * 0.8, 8), M.white, [0, -len * 0.42, 0.22]).rotation.x = 0.4;
  const w = twin ? [-0.14, 0.14] : [0]; for (const x of w) { add(g, new THREE.CylinderGeometry(r, r, twin ? 0.16 : 0.28, 22).rotateZ(Math.PI / 2), M.tyre, [x, -len + r, 0]); add(g, new THREE.CylinderGeometry(r * 0.5, r * 0.5, twin ? 0.17 : 0.3, 16).rotateZ(Math.PI / 2), M.white, [x, -len + r, 0]); }
  return g;
}

/** Pilot, seat and coaming seen through the clear canopy. */
function pilot(g, x, y, z) {
  const n0 = g.children.length; pilotBody(g, x, y, z); (g.userData.pilotParts ??= []).push(...g.children.slice(n0 + 2));          // seat stays, the pilot can be hidden
}
function pilotBody(g, x, y, z) {
  add(g, new THREE.BoxGeometry(0.4, 0.72, 0.16), M.dark, [x, y - 0.12, z + 0.36]).rotation.x = -0.22; add(g, new THREE.BoxGeometry(0.3, 0.2, 0.14), M.dark, [x, y + 0.27, z + 0.44]);
  const olive = P_OLIVE; add(g, new THREE.CapsuleGeometry(0.17, 0.2, 4, 12).rotateZ(Math.PI / 2), olive, [x, y - 0.22, z + 0.08]); add(g, new THREE.SphereGeometry(0.155, 18, 14).scale(0.95, 1.05, 1.08), M.white, [x, y + 0.06, z]);
  add(g, new THREE.SphereGeometry(0.15, 16, 10, 0, Math.PI, 0.9, 1.0).rotateY(Math.PI), M.glass, [x, y + 0.055, z - 0.035]); add(g, new THREE.ConeGeometry(0.065, 0.11, 10).rotateX(-Math.PI / 2), M.greyD, [x, y - 0.07, z - 0.14]); for (const s of [-1, 1]) { const arm = add(g, new THREE.CapsuleGeometry(0.055, 0.32, 3, 8), olive, [x + s * 0.23, y - 0.38, z - 0.12]); arm.rotation.x = 1.0; }
}
const P_OLIVE = mat(0x4b5140, { roughness: 0.95, metalness: 0 });

export function tejas(loadout) {
  decals(); const g = new THREE.Group(), u = g.userData, sk = M.tTop;
  add(g, loft([[-7.3, 0.012, 0.012, -0.18], [-6.6, 0.018, 0.018, -0.17], [-6.58, 0.03, 0.03, -0.17]], 10), M.white);                         // air-data boom
  add(g, loft([[-6.6, 0.03, 0.03, -0.17], [-6.1, 0.17, 0.17, -0.15], [-5.5, 0.32, 0.33, -0.1], [-4.95, 0.43, 0.45, -0.05]]), M.tTop);
  add(g, loft([[-4.95, 0.43, 0.45, -0.05], [-4.2, 0.53, 0.57, 0], [-3.2, 0.62, 0.66, 0.02], [-2.2, 0.7, 0.72, 0.02], [-1.2, 0.86, 0.74, 0, 0.88], [0.4, 0.95, 0.74, -0.02, 0.86], [2.4, 0.9, 0.7, -0.02, 0.9], [4.2, 0.72, 0.62, 0], [5.3, 0.58, 0.55, 0]], 36), sk);
  add(g, loft([[-2.7, 0.2, 0.3, 0.75], [-1.6, 0.36, 0.42, 0.68], [0.2, 0.34, 0.36, 0.6], [2.4, 0.26, 0.28, 0.55], [4.6, 0.15, 0.15, 0.5]]), sk);
  both(s => {
    add(g, loft([[-2.35, 0.24, 0.46, -0.3, 0.72], [-1.6, 0.34, 0.5, -0.3, 0.75], [-0.4, 0.34, 0.46, -0.26, 0.8], [1.6, 0.16, 0.24, -0.2]], 22, s * 0.86), sk); add(g, new THREE.PlaneGeometry(0.4, 0.8), M.hole, [s * 0.86, -0.3, -2.36]); add(g, new THREE.BoxGeometry(0.02, 0.8, 0.34), sk, [s * 0.65, -0.3, -2.42]);
    // compound delta: shallow inboard sweep, steep outboard panel, slats and elevons
    add(g, panel([s * 0.72, 0.12, -1.35, 3.9], [s * 1.95, 0.06, -0.05, 4.05], 0.035), sk); add(g, panel([s * 1.95, 0.06, -0.05, 4.05], [s * 4.05, -0.03, 2.75, 4.25], 0.042), sk);
    const ev = new THREE.Group(); ev.position.set(0, 0.03, 4.0); add(ev, panel([s * 0.85, 0, -0.04, 0.62], [s * 3.95, -0.05, 0.16, 0.55], 0.05), sk); g.add(ev); (u.elevons ??= []).push({ m: ev, s });
    const r = new THREE.Mesh(new THREE.PlaneGeometry(0.92, 0.92).rotateX(-Math.PI / 2), roundelM); r.position.set(s * 2.75, 0.125, 2.75); g.add(r); const r2 = r.clone(); r2.position.y = -0.1; g.add(r2);
    stencils(g, s, 0.62, 0.02, -3.45);
    const fl = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.4).rotateY(s * Math.PI / 2), s > 0 ? flashM : flashL); fl.position.set(s * 0.085, 1.45, 4.35); g.add(fl);
    const no = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 0.24).rotateY(s * Math.PI / 2), serialM); no.position.set(s * 0.08, 1.86, 4.5); g.add(no);
    for (const [x, z, l] of [[1.6, 1.9, 2], [2.45, 2.4, 1.6], [3.25, 3.0, 1.3]]) add(g, new THREE.BoxGeometry(0.075, 0.3, l), M.greyD, [s * x, -0.13, z]);
  });
  add(g, panel([0, 0.42, 1.55, 5.0], [0, 2.95, 4.45, 5.75], 0.055), sk); add(g, new THREE.CapsuleGeometry(0.075, 0.75, 4, 10).rotateX(Math.PI / 2), M.greyD, [0, 2.92, 5.25]); add(g, new THREE.CapsuleGeometry(0.09, 0.95, 4, 10).rotateX(Math.PI / 2), sk, [0, 0.52, 5.35]);
  const noz = new THREE.CylinderGeometry(0.56, 0.44, 0.95, 28, 1, true).rotateX(-Math.PI / 2).rotateZ(0); add(g, noz, M.metal, [0, 0, 5.72]); add(g, new THREE.CircleGeometry(0.44, 24), M.hole, [0, 0, 5.75]); for (let i = 0; i < 14; i++) { const a = i / 14 * 6.283, p = add(g, new THREE.BoxGeometry(0.02, 0.018, 0.9), M.dark, [Math.cos(a) * 0.5, Math.sin(a) * 0.5, 5.72]); p.rotation.z = a; }
  const f = flame(4.8, 0.4); f.position.set(0, 0, 6.0); g.add(f); u.flames = [f];
  pilot(g, 0, 0.86, -3.45); add(g, loft([[-4.7, 0.05, 0.02, 0.5], [-4.35, 0.26, 0.14, 0.52], [-3.95, 0.33, 0.2, 0.55]], 16), M.dark);
  const can = add(g, loft([[-5.0, 0.03, 0.02, 0.38], [-4.6, 0.24, 0.24, 0.46], [-4.1, 0.36, 0.46, 0.52], [-3.5, 0.41, 0.6, 0.56], [-2.9, 0.38, 0.56, 0.6], [-2.35, 0.24, 0.36, 0.72], [-2.0, 0.1, 0.16, 0.82]], 28), CLEAR); can.castShadow = false; can.renderOrder = 4; u.canopy = can;
  add(g, new THREE.TorusGeometry(0.4, 0.035, 8, 32, Math.PI).scale(0.94, 1.3, 1.4), sk, [0, 0.5, -4.02]).rotation.x = -0.18;
  const probe = add(g, cyl(0.035, 0.05, 1.35), M.greyD, [0.4, 0.42, -4.75]); probe.rotation.x = 0.1; add(g, new THREE.BoxGeometry(0.07, 0.12, 0.35), M.greyD, [0.4, 0.34, -4.2]);
  add(g, new THREE.BoxGeometry(0.02, 0.26, 0.2), M.dark, [0, 1.12, -0.6]); add(g, new THREE.BoxGeometry(0.02, 0.2, 0.16), M.dark, [0, -0.8, 0.6]);
  const pod = new THREE.Group(); add(pod, new THREE.CapsuleGeometry(0.17, 1.55, 6, 16).rotateX(Math.PI / 2), M.pod); add(pod, new THREE.SphereGeometry(0.165, 14, 10), M.glass, [0, 0, -0.85]); add(pod, new THREE.BoxGeometry(0.07, 0.3, 0.9), M.greyD, [0, 0.26, 0.1]); pod.position.set(-0.62, -1.12, -1.2); g.add(pod);                     // LITENING under the intake
  u.stations = {}; const n = loadout?.weapons ?? { bvr: 4, wvr: 2 }, st = (k, x, y, z) => { const m = missileMesh(k); m.position.set(x, y, z); g.add(m); (u.stations[k] ??= []).push(m); };
  if (n.wvr >= 4) both(s => st('asraam', s * 2.45, -0.42, 2.0)); both(s => st('asraam', s * 3.25, -0.42, 2.7)); if (n.bvr >= 4) both(s => st('astra', s * 2.45, -0.42, 1.9)); both(s => st('astra', s * 1.6, -0.42, 1.4));
  u.tanks = []; const tk = (x, y, z) => { const t = new THREE.Group(); add(t, loft([[-2.4, 0.02, 0.02], [-1.8, 0.17, 0.17], [-0.9, 0.26, 0.26], [0.9, 0.26, 0.26], [1.9, 0.15, 0.15], [2.3, 0.03, 0.03]], 18), sk); t.position.set(x, y, z); g.add(t); u.tanks.push(t); };
  if (loadout?.tanks === 1) tk(0, -1.12, 0.5); if (loadout?.tanks === 2) both(s => tk(s * 1.6, -0.66, 1.4)); if (loadout?.tanks === 2) u.stations.astra?.slice(-2).forEach((m, i) => { m.position.x = (i ? -1 : 1) * 2.9; m.position.y = -0.4; });
  u.gear = [gearLeg([0, -2.1, -3.9], 0.25, true, 1.6), gearLeg([1.1, -2.1, 0.75], 0.34, false, 1.55), gearLeg([-1.1, -2.1, 0.75], 0.34, false, 1.55)]; u.gear.forEach(x => g.add(x));
  u.light = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff })); u.light.position.set(0, -1.3, -4.0); g.add(u.light);
  both(s => { const l = new THREE.Mesh(new THREE.SphereGeometry(0.06, 6, 5), new THREE.MeshBasicMaterial({ color: s > 0 ? 0x22ff66 : 0xff3322 })); l.position.set(s * 4.05, 0, 3.0); g.add(l); });
  return g;
}
export function rafale(loadout) {
  decals(); const g = new THREE.Group(), u = g.userData;
  add(g, loft([[-7.95, 0.03, 0.03, -0.12], [-7.6, 0.17, 0.17, -0.1], [-7.0, 0.32, 0.32, -0.05], [-6.35, 0.44, 0.45, 0]]), M.radome);
  add(g, loft([[-6.35, 0.44, 0.45, 0], [-5.6, 0.56, 0.6, 0.05], [-4.6, 0.68, 0.74, 0.1], [-3.4, 0.82, 0.84, 0.12], [-2.2, 1.0, 0.86, 0.1, 0.85], [-0.5, 1.2, 0.84, 0.06, 0.8], [1.8, 1.28, 0.8, 0.02, 0.78], [4.0, 1.25, 0.72, 0, 0.78], [5.6, 1.15, 0.62, 0, 0.8], [6.35, 1.05, 0.55, 0, 0.85]], 36), M.rTop);
  add(g, loft([[-3.3, 0.3, 0.2, 0.85], [-2.2, 0.42, 0.34, 0.78], [0.5, 0.46, 0.34, 0.66], [3.2, 0.34, 0.25, 0.62], [5.4, 0.12, 0.12, 0.6]]), M.rTop);                 // spine
  both(s => {
    add(g, loft([[-3.25, 0.4, 0.42, -0.42, 0.75], [-2.4, 0.48, 0.5, -0.42, 0.72], [-0.8, 0.52, 0.52, -0.38, 0.72], [1.5, 0.45, 0.4, -0.36, 0.8], [3.2, 0.15, 0.15, -0.3]], 24, s * 0.86), M.rTop);  // intake trunk
    add(g, new THREE.CircleGeometry(0.4, 24).scale(0.93, 0.98, 1), M.hole, [s * 0.86, -0.42, -3.27]);
    add(g, panel([s * 1.05, -0.02, -2.5, -1.2], [s * 1.55, -0.04, -0.9, 4.9], 0.02), M.rTop);                                                                            // apex
    add(g, panel([s * 1.0, -0.02, -1.75, 5.15], [s * 5.25, -0.12, 3.55, 5.0], 0.045), M.rTop);
    add(g, cyl(0.06, 0.06, 3.0), M.greyD, [s * 5.32, -0.12, 3.6]);
    const ev = new THREE.Group(); ev.position.set(0, -0.05, 5.0); add(ev, panel([s * 1.25, 0, 0.12, 0.85], [s * 5.0, -0.06, 0.02, 0.45], 0.05), M.greyD); g.add(ev); (u.elevons ??= []).push({ m: ev, s });
    const cn = new THREE.Group(); cn.position.set(s * 0.8, 0.5, -2.9); add(cn, panel([0, 0, -0.85, 0.95], [s * 1.75, 0.05, 0.75, 1.3], 0.045), M.rTop); g.add(cn); (u.canards ??= []).push(cn);
    add(g, cyl(0.46, 0.4, 0.9, 24), M.metal, [s * 0.52, 0, 6.75]); add(g, cyl(0.36, 0.34, 0.5, 24), M.hole, [s * 0.52, 0, 6.98]);
    const f = flame(5.2, 0.35); f.position.set(s * 0.52, 0, 7.1); g.add(f); (u.flames ??= []).push(f);
    const r = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 1.15).rotateX(-Math.PI / 2), roundelM); r.position.set(s * 3.3, 0.06, 3.4); g.add(r); const r2 = r.clone(); r2.position.y = -0.2; g.add(r2);
    const ra = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.7).rotateY(s * Math.PI / 2), roundelM); ra.position.set(s * 1.37, -0.32, -1.3); g.add(ra);
    const fl = new THREE.Mesh(new THREE.PlaneGeometry(0.75, 0.48).rotateY(s * Math.PI / 2), flashM); fl.position.set(s * 0.1, 2.75, 5.35); g.add(fl);
    for (const [x, z] of [[2.55, 2.4], [3.75, 3.2]]) add(g, new THREE.BoxGeometry(0.09, 0.34, 1.7), M.greyD, [s * x, -0.26, z]);
  });
  add(g, panel([0, 0.62, 2.6, 6.0], [0, 3.95, 5.35, 6.75], 0.05), M.rTop); add(g, new THREE.CapsuleGeometry(0.09, 1.1, 4, 10).rotateX(Math.PI / 2), M.greyD, [0, 3.98, 6.2]);
  const can = add(g, loft([[-6.1, 0.05, 0.03, 0.46], [-5.7, 0.27, 0.3, 0.52], [-5.0, 0.4, 0.55, 0.58], [-4.2, 0.43, 0.62, 0.6], [-3.4, 0.36, 0.48, 0.62], [-2.7, 0.16, 0.22, 0.72]], 24), M.glass); u.canopy = can;
  add(g, new THREE.TorusGeometry(0.47, 0.025, 6, 24, Math.PI).scale(0.88, 1.2, 1), M.greyD, [0, 0.6, -5.15]);
  const probe = add(g, cyl(0.045, 0.06, 1.7), M.greyD, [0.42, 0.72, -6.15]); probe.rotation.x = 0.12;
  // stations: name -> meshes, removed as stores are released
  u.stations = {}; const st = (k, x, y, z) => { const m = missileMesh(k); m.position.set(x, y, z); g.add(m); (u.stations[k] ??= []).push(m); };
  const n = loadout?.weapons ?? { bvr: 4, wvr: 2 };
  if (n.bvr >= 2) both(s => st('meteor', s * 0.95, -1.0, 2.6)); if (n.bvr >= 4) both(s => st('meteor', s * 3.75, -0.52, 3.0));
  both(s => st('mica', s * 5.4, -0.24, 3.4)); if (n.wvr >= 4) both(s => st('mica', s * 3.75, -0.52, 3.0));
  u.tanks = []; const tk = (x, y, z) => { const t = new THREE.Group(); add(t, loft([[-2.7, 0.02, 0.02], [-2.0, 0.2, 0.2], [-1.0, 0.3, 0.3], [1.0, 0.3, 0.3], [2.1, 0.17, 0.17], [2.7, 0.03, 0.03]], 18), M.rTop); t.position.set(x, y, z); g.add(t); u.tanks.push(t); };
  if (loadout?.tanks === 1) tk(0, -1.18, 0.6); if (loadout?.tanks === 2) both(s => tk(s * 2.55, -0.74, 2.0));
  u.gear = [gearLeg([0, -2.35, -5.0], 0.27, true, 1.75), gearLeg([1.7, -2.35, 0.9], 0.38, false, 1.8), gearLeg([-1.7, -2.35, 0.9], 0.38, false, 1.8)]; u.gear.forEach(x => g.add(x));
  u.light = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff })); u.light.position.set(0, -1.5, -5.1); g.add(u.light);
  both(s => { const l = new THREE.Mesh(new THREE.SphereGeometry(0.07, 6, 5), new THREE.MeshBasicMaterial({ color: s > 0 ? 0x22ff66 : 0xff3322 })); l.position.set(s * 5.3, -0.12, 2.1); g.add(l); });
  return g;
}
/** Flanker family. `iaf` builds the player's Su-30MKI: IAF grey, canards, gear, markings and its own stores. */
export function flanker(iaf = false, loadout, plaaf = false) {
  if (iaf) decals(); const g = new THREE.Group(), u = g.userData, sk = iaf ? M.suTop : plaaf ? M.j11 : M.fTop;
  add(g, loft([[-11.2, 0.03, 0.03, -0.3], [-10.3, 0.35, 0.33, -0.22], [-9, 0.6, 0.6, -0.08]]), iaf ? M.radome : M.white);
  add(g, loft([[-9, 0.6, 0.6, -0.08], [-7.5, 0.74, 0.86, 0.1], [-6, 0.82, 0.96, 0.18], [-4, 1.0, 0.85, 0.15], [-1, 1.7, 0.6, 0.12, 0.9], [3, 1.9, 0.45, 0.05, 0.9], [7, 1.2, 0.3, 0, 0.9], [9.6, 0.3, 0.25, 0], [10.8, 0.1, 0.1, 0]], 30), sk);
  const can = add(g, loft([[-8.2, 0.05, 0.05, 0.75], [-7.4, 0.42, 0.5, 0.75], [-6.3, 0.48, 0.62, 0.8], [-5, 0.36, 0.42, 0.85], [-3.6, 0.14, 0.16, 0.9]], 20), iaf ? CLEAR : M.glass);
  if (iaf) { can.castShadow = false; can.renderOrder = 4; u.canopy = can; pilot(g, 0, 1.0, -6.55); pilot(g, 0, 1.12, -5.2); }        // two seats
  u.stations = {}; const n = loadout?.weapons ?? { bvr: 4, wvr: 2 }, st = (k, x, y, z) => { const m = missileMesh(k); m.position.set(x, y, z); g.add(m); (u.stations[k] ??= []).push(m); };
  both(s => {
    add(g, loft([[-2.6, 0.62, 0.72, -0.85, 0.6], [0, 0.72, 0.75, -0.75, 0.7], [4, 0.74, 0.72, -0.5, 0.95], [8.2, 0.62, 0.62, -0.25]], 22, s * 1.5), sk); add(g, new THREE.PlaneGeometry(1.15, 1.3), M.hole, [s * 1.5, -0.85, -2.62]);
    add(g, cyl(0.6, 0.5, 1.2, 22), M.metal, [s * 1.5, -0.25, 8.7]); add(g, cyl(0.47, 0.44, 0.6, 22), M.hole, [s * 1.5, -0.25, 9.06]);
    add(g, panel([s * 0.7, 0.15, -6.0, 2], [s * 2.3, 0.05, -1.4, 5.2], 0.02), sk); add(g, panel([s * 2.1, 0.05, -1.6, 5.3], [s * 7.35, 0, 3.3, 5.6], 0.045), sk);
    add(g, panel([s * 2.2, -0.1, 7.0, 10.2], [s * 4.9, -0.15, 9.6, 11.1], 0.04), sk); add(g, panel([s * 2.15, 0.1, 5.2, 8.8], [s * 2.35, 4.1, 8.3, 10.3], 0.04), sk);
    const f = flame(6, 0.46); f.position.set(s * 1.5, -0.25, 9.2); g.add(f); (u.flames ??= []).push(f);
    if (!iaf) { for (const x of [3.6, 5.2]) { const m = missileMesh('r77'); m.position.set(s * x, -0.5, 2.6); g.add(m); } if (plaaf) { const mk = marks(); decal(g, mk.plaaf, 2.4, 1.2, [s * 5.0, 0.07, 3.8], s, true); decal(g, mk.plaaf, 2.4, 1.2, [s * 5.0, -0.12, 3.8], s, true); const f = decal(g, mk.star, 1.1, 1.1, [s * 2.25 + s * 0.06, 2.6, 9.0], s); } return; }
    add(g, panel([s * 0.9, 0.35, -8.3, -6.9], [s * 2.6, 0.32, -7.2, -6.6], 0.04), sk);                                                  // canards
    const r = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 1.3).rotateX(-Math.PI / 2), roundelM); r.position.set(s * 5.2, 0.08, 3.6); g.add(r); const r2 = r.clone(); r2.position.y = -0.12; g.add(r2);
    const fl = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.55).rotateY(Math.PI / 2), s > 0 ? flashM : flashL); fl.position.set(s * 2.25 + 0.04 * s, 3.0, 9.0); g.add(fl);
    const ra = new THREE.Mesh(new THREE.PlaneGeometry(0.75, 0.75).rotateY(s * Math.PI / 2), roundelM); ra.position.set(s * 1.0, 0.1, -4.2); g.add(ra);
    const l = new THREE.Mesh(new THREE.SphereGeometry(0.08, 6, 5), new THREE.MeshBasicMaterial({ color: s > 0 ? 0x22ff66 : 0xff3322 })); l.position.set(s * 7.35, 0, 4.4); g.add(l);
  });
  if (!iaf) return g;
  both(s => st('astra', s * 3.6, -0.5, 2.6)); if (n.bvr >= 4) both(s => st('astra', s * 1.5, -1.75, 1.0));
  both(s => st('r73', s * 5.2, -0.45, 3.4)); if (n.wvr >= 4) both(s => st('r73', s * 7.35, -0.1, 4.2));
  u.tanks = []; if (loadout?.tanks) { const t = new THREE.Group(); add(t, loft([[-2.6, 0.02, 0.02], [-1.9, 0.22, 0.22], [-1, 0.32, 0.32], [1, 0.32, 0.32], [2, 0.18, 0.18], [2.6, 0.03, 0.03]], 18), sk); t.position.set(0, -1.15, 2.0); g.add(t); u.tanks.push(t); }
  u.gear = [gearLeg([0, -2.55, -6.6], 0.33, true, 2.0), gearLeg([2.25, -2.55, 1.2], 0.47, false, 1.95), gearLeg([-2.25, -2.55, 1.2], 0.47, false, 1.95)]; u.gear.forEach(x => g.add(x));
  u.light = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff })); u.light.position.set(0, -1.2, -6.9); g.add(u.light);
  const probe = add(g, cyl(0.05, 0.07, 1.6), M.greyD, [-0.55, 0.75, -8.4]); probe.rotation.x = 0.1;
  return g;
}
/** Mirage 2000: tailless delta, half-cone side intakes, single engine. */
export function mirage(loadout) {
  decals(); const g = new THREE.Group(), u = g.userData, sk = M.mTop;
  add(g, loft([[-7.6, 0.03, 0.03, -0.05], [-7.0, 0.22, 0.22, -0.03], [-6.2, 0.4, 0.42, 0], [-5.4, 0.5, 0.55, 0.02]]), M.radome);
  add(g, loft([[-5.4, 0.5, 0.55, 0.02], [-4.4, 0.56, 0.62, 0.05], [-3.2, 0.6, 0.68, 0.05], [-2.0, 0.8, 0.72, 0, 0.9], [0, 0.92, 0.72, -0.02, 0.88], [2.5, 0.88, 0.68, 0, 0.9], [4.6, 0.7, 0.6, 0], [5.9, 0.55, 0.52, 0]], 36), sk);
  add(g, loft([[-2.6, 0.2, 0.3, 0.7], [-1.4, 0.34, 0.4, 0.62], [1, 0.3, 0.32, 0.55], [3.5, 0.18, 0.2, 0.5], [5.2, 0.08, 0.08, 0.45]]), sk);
  u.canards = []; u.stations = {}; const n = loadout?.weapons ?? { bvr: 4, wvr: 2 }, st = (k, x, y, z) => { const m = missileMesh(k); m.position.set(x, y, z); g.add(m); (u.stations[k] ??= []).push(m); };
  both(s => {
    add(g, loft([[-2.6, 0.22, 0.42, -0.05, 0.8], [-1.4, 0.32, 0.5, -0.05, 0.8], [0.5, 0.3, 0.45, -0.08, 0.85], [2, 0.12, 0.2, -0.05]], 22, s * 0.9), sk);
    add(g, new THREE.PlaneGeometry(0.5, 0.85).rotateY(s * 0.25), M.hole, [s * 0.95, -0.05, -2.62]); add(g, new THREE.ConeGeometry(0.15, 0.55, 14).rotateX(-Math.PI / 2), M.greyD, [s * 0.98, -0.05, -2.85]);
    add(g, panel([s * 0.75, -0.1, -1.8, 5.4], [s * 4.5, -0.2, 4.2, 5.1], 0.04), sk);
    const ev = new THREE.Group(); ev.position.set(0, -0.12, 5.15); add(ev, panel([s * 0.9, 0, 0, 0.55], [s * 4.3, -0.05, 0, 0.45], 0.05), sk); g.add(ev); (u.elevons ??= []).push({ m: ev, s });
    const r = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 0.95).rotateX(-Math.PI / 2), roundelM); r.position.set(s * 3.0, -0.05, 3.6); g.add(r); const r2 = r.clone(); r2.position.y = -0.26; g.add(r2);
    const fl = new THREE.Mesh(new THREE.PlaneGeometry(0.75, 0.45).rotateY(s * Math.PI / 2), s > 0 ? flashM : flashL); fl.position.set(s * 0.08, 2.1, 5.2); g.add(fl);
    stencils(g, s, 0.62, 0.0, -3.6);
    const l = new THREE.Mesh(new THREE.SphereGeometry(0.06, 6, 5), new THREE.MeshBasicMaterial({ color: s > 0 ? 0x22ff66 : 0xff3322 })); l.position.set(s * 4.5, -0.2, 4.6); g.add(l);
  });
  add(g, panel([0, 0.6, 1.8, 5.6], [0, 3.2, 4.9, 5.9], 0.05), sk);
  add(g, cyl(0.52, 0.44, 0.9, 28), M.metal, [0, 0, 6.3]); add(g, new THREE.CircleGeometry(0.44, 24), M.hole, [0, 0, 6.33]);
  const f = flame(5, 0.4); f.position.set(0, 0, 6.6); g.add(f); u.flames = [f];
  pilot(g, 0, 0.86, -4.3);
  const can = add(g, loft([[-5.2, 0.03, 0.02, 0.4], [-4.8, 0.24, 0.24, 0.48], [-4.3, 0.36, 0.46, 0.54], [-3.6, 0.4, 0.58, 0.58], [-3.0, 0.36, 0.52, 0.6], [-2.4, 0.22, 0.32, 0.7], [-2.0, 0.08, 0.12, 0.8]], 28), CLEAR); can.castShadow = false; can.renderOrder = 4; u.canopy = can;
  const probe = add(g, cyl(0.04, 0.05, 1.2), M.greyD, [0.3, 0.55, -5.6]); probe.rotation.x = 0.12;
  both(s => st('micaem', s * 1.25, -0.8, 0.8)); if (n.bvr >= 4) both(s => st('micaem', s * 2.4, -0.48, 2.3));
  both(s => st('mica', s * 3.5, -0.42, 3.6)); if (n.wvr >= 4) both(s => st('mica', s * 0.55, -0.95, 2.9));
  u.tanks = []; const tk = (x, y, z) => { const t = new THREE.Group(); add(t, loft([[-2.4, 0.02, 0.02], [-1.8, 0.18, 0.18], [-0.9, 0.27, 0.27], [0.9, 0.27, 0.27], [1.9, 0.15, 0.15], [2.3, 0.03, 0.03]], 18), sk); t.position.set(x, y, z); g.add(t); u.tanks.push(t); };
  if (loadout?.tanks === 1) tk(0, -1.15, 0.8); if (loadout?.tanks === 2) both(s => tk(s * 2.0, -0.75, 1.6));
  u.gear = [gearLeg([0, -2.2, -4.7], 0.26, true, 1.6), gearLeg([1.6, -2.2, 0.7], 0.36, false, 1.6), gearLeg([-1.6, -2.2, 0.7], 0.36, false, 1.6)]; u.gear.forEach(x => g.add(x));
  u.light = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff })); u.light.position.set(0, -1.2, -4.9); g.add(u.light);
  return g;
}
/** Netra AEW&C; without the dorsal radar it doubles as the VVIP transport. */
export function netra(radar = true, roundel = null) {
  decals(); const g = new THREE.Group();
  add(g, loft([[-14.6, 0.05, 0.05, -0.4], [-13.8, 0.55, 0.5, -0.3], [-12.4, 1.0, 1.0, -0.05], [-10.8, 1.14, 1.16, 0], [6, 1.14, 1.16, 0], [10, 0.8, 0.85, 0.25], [13.6, 0.2, 0.3, 0.7]], 28), M.white);
  add(g, new THREE.BoxGeometry(1.7, 0.4, 0.5), M.glass, [0, 0.42, -12.9]);
  if (radar) { add(g, new THREE.BoxGeometry(0.42, 0.75, 8.4), M.white, [0, 2.1, -1.4]); for (const z of [-4.6, -1.4, 1.8]) add(g, new THREE.BoxGeometry(0.16, 0.9, 0.7), M.white, [0, 1.4, z]); }
  else both(s => { add(g, new THREE.PlaneGeometry(22, 0.32).rotateY(s * Math.PI / 2), M.vipBlue, [s * 1.17, 0.05, -2]); for (let i = 0; i < 9; i++) add(g, new THREE.CircleGeometry(0.13, 10).rotateY(s * Math.PI / 2), M.dark, [s * 1.16, 0.45, -9.5 + i * 1.6]); });
  both(s => {
    add(g, panel([s * 0.9, -0.8, -2.6, 1.9], [s * 9.8, -0.1, 1.6, 2.9], 0.08), M.white); add(g, loft([[4.8, 0.5, 0.5, 0.45], [5.6, 0.68, 0.68, 0.45], [8, 0.62, 0.62, 0.45], [9.2, 0.4, 0.4, 0.45]], 20, s * 2.0), M.white); add(g, new THREE.CircleGeometry(0.55, 20), M.hole, [s * 2, 0.45, 4.95]);
    add(g, new THREE.BoxGeometry(1.2, 0.15, 1.6), M.white, [s * 1.3, 0.45, 7]); add(g, panel([0, 4.5, 11.6, 13.8], [s * 3.8, 4.5, 13.2, 14.3], 0.07), M.white);
    const r = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 1.4).rotateY(s * Math.PI / 2), roundel ?? roundelM); r.position.set(s * 1.17, 0.1, 3.4); g.add(r);
    add(g, new THREE.PlaneGeometry(14, 0.16).rotateY(s * Math.PI / 2), M.dark, [s * 1.165, 0.35, -2.5]);
  });
  add(g, panel([0, 0.9, 8.8, 13.2], [0, 4.5, 11.8, 13.9], 0.08), M.white); return g;
}
// ---------------------------------------------------------------------------------------------------------------
// Opposing aircraft (PAF, PLAAF) and the VVIP Boeing 777, with national markings drawn on canvas.
let MK;
function marks() {
  if (MK) return MK; decals();
  const dm = t => new THREE.MeshStandardMaterial({ map: t, transparent: true, roughness: 0.55, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, side: THREE.DoubleSide, depthWrite: false });
  const crescent = (c, x, y, r, col, bg) => { c.fillStyle = col; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); c.fillStyle = bg; c.beginPath(); c.arc(x + r * 0.3, y - r * 0.22, r * 0.84, 0, 7); c.fill(); };
  const star = (c, x, y, r, col, rot = -Math.PI / 2) => { c.fillStyle = col; c.beginPath(); for (let i = 0; i < 10; i++) { const a = rot + i * Math.PI / 5, q = i % 2 ? r * 0.4 : r; c.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q); } c.closePath(); c.fill(); };
  const G = '#0b5a2a', NAVY = '#1b2a6b';
  MK = {
    paf: dm(decalTexture(c => { c.fillStyle = G; c.beginPath(); c.arc(64, 64, 60, 0, 7); c.fill(); crescent(c, 58, 68, 34, '#f4f4f0', G); star(c, 82, 46, 13, '#f4f4f0', -0.5); })),
    pafFlag: dm(decalTexture((c, w, h) => { c.fillStyle = '#f4f4f0'; c.fillRect(0, 0, w * 0.25, h); c.fillStyle = G; c.fillRect(w * 0.25, 0, w * 0.75, h); crescent(c, w * 0.6, h * 0.54, h * 0.3, '#f4f4f0', G); star(c, w * 0.73, h * 0.36, h * 0.1, '#f4f4f0', -0.5); }, 192, 128)),
    plaaf: dm(decalTexture((c, w, h) => { c.fillStyle = '#f2c200'; c.fillRect(0, h * 0.36, w, h * 0.28); c.fillStyle = '#c8102e'; c.fillRect(0, h * 0.4, w, h * 0.2); star(c, w / 2, h / 2 + 4, h * 0.48, '#f2c200'); star(c, w / 2, h / 2 + 4, h * 0.4, '#c8102e'); c.fillStyle = '#f2c200'; c.font = `bold ${h * 0.24}px "Microsoft YaHei", "SimHei", "Noto Sans CJK SC", sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('八一', w / 2, h / 2 + 8); }, 256, 128)),
    star: dm(decalTexture((c, w, h) => { star(c, w / 2, h / 2 + 4, h * 0.48, '#f2c200'); star(c, w / 2, h / 2 + 4, h * 0.4, '#c8102e'); c.fillStyle = '#f2c200'; c.font = `bold ${h * 0.24}px "Microsoft YaHei", "SimHei", sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('八一', w / 2, h / 2 + 8); })),
    flagIN: dm(decalTexture((c, w, h) => { ['#ff9933', '#ffffff', '#138808'].forEach((f, i) => { c.fillStyle = f; c.fillRect(0, i * h / 3, w, h / 3 + 1); }); const r = h / 7.5; c.strokeStyle = '#000080'; c.lineWidth = 2.2; c.beginPath(); c.arc(w / 2, h / 2, r, 0, 7); c.stroke(); c.lineWidth = 0.9; for (let i = 0; i < 24; i++) { const a = i * Math.PI / 12; c.beginPath(); c.moveTo(w / 2, h / 2); c.lineTo(w / 2 + Math.cos(a) * r, h / 2 + Math.sin(a) * r); c.stroke(); } }, 192, 128)),
    // "भारत ◯ INDIA" titles in navy; a plain ring stands in the middle
    titles: dm(decalTexture((c, w, h) => { c.fillStyle = NAVY; c.textBaseline = 'middle'; c.font = `600 ${h * 0.7}px "Nirmala UI", "Mangal", "Noto Sans Devanagari", sans-serif`; c.textAlign = 'right'; c.fillText('भारत', w * 0.45, h * 0.56); c.textAlign = 'left'; c.font = `500 ${h * 0.66}px "Segoe UI", "Helvetica Neue", Arial, sans-serif`; c.fillText('INDIA', w * 0.55, h * 0.56); c.lineWidth = h * 0.06; c.strokeStyle = NAVY; c.beginPath(); c.arc(w / 2, h * 0.52, h * 0.27, 0, 7); c.stroke(); c.fillStyle = '#c9a227'; c.beginPath(); c.arc(w / 2, h * 0.52, h * 0.12, 0, 7); c.fill(); }, 1024, 96)),
  };
  return MK;
}
const decal = (g, m, w, h, pos, s, up = false) => { const geo = new THREE.PlaneGeometry(w, h); if (up) geo.rotateX(-Math.PI / 2); else geo.rotateY(s * Math.PI / 2); const p = new THREE.Mesh(geo, m); p.position.set(...pos); g.add(p); return p; };
const navLights = (g, x, y, z) => both(s => { const l = new THREE.Mesh(new THREE.SphereGeometry(0.07, 6, 5), new THREE.MeshBasicMaterial({ color: s > 0 ? 0x22ff66 : 0xff3322 })); l.position.set(s * x, y, z); g.add(l); });
const nozzle = (g, u, z, r) => { add(g, cyl(r * 1.15, r, 0.9, 24), M.metal, [0, 0, z]); add(g, new THREE.CircleGeometry(r * 0.95, 22), M.hole, [0, 0, z + 0.44]); const f = flame(5, r * 0.9); f.position.set(0, 0, z + 0.48); g.add(f); u.flames = [f]; };
Object.assign(M, {
  paf: skin(0x7b858b, 0x9ba4a9, 0x6a757c), f16: skin(0x6f7a83, 0x9aa3aa, 0x5d6870), plaaf: skin(0x8d99a5, 0xaab4bd, 0x7a8794), j11: skin(0x89939a, 0xaab2b8, 0x76818a),
  nacelle: mat(0xe9ecef, { roughness: 0.3, metalness: 0.2 }),
});

/** F-16 Block 52, PAF: chin intake, bubble canopy, blended wing, single fin. */
export function f16() {
  const g = new THREE.Group(), u = g.userData, sk = M.f16, mk = marks();
  add(g, loft([[-7.9, 0.03, 0.03, -0.05], [-7.3, 0.25, 0.27, -0.03], [-6.4, 0.42, 0.45, 0]]), M.radome);
  add(g, loft([[-6.4, 0.42, 0.45, 0], [-5.2, 0.52, 0.58, 0.05], [-3.6, 0.58, 0.66, 0.08], [-2.0, 0.8, 0.62, 0.05, 0.85], [0, 1.15, 0.55, 0, 0.8], [2.5, 1.15, 0.55, 0, 0.8], [4.6, 0.85, 0.55, 0, 0.9], [6.4, 0.55, 0.52, 0], [7.0, 0.5, 0.5, 0]], 32), sk);
  add(g, loft([[-3.4, 0.5, 0.36, -0.8, 0.6], [-2.2, 0.52, 0.4, -0.74, 0.65], [0, 0.5, 0.4, -0.62, 0.7], [2.0, 0.35, 0.25, -0.4]], 22), sk); add(g, new THREE.PlaneGeometry(0.95, 0.66), M.hole, [0, -0.8, -3.42]);
  add(g, loft([[-5.7, 0.04, 0.03, 0.42], [-5.2, 0.28, 0.32, 0.5], [-4.3, 0.36, 0.48, 0.55], [-3.2, 0.32, 0.44, 0.58], [-2.2, 0.15, 0.2, 0.62], [-1.6, 0.05, 0.05, 0.62]], 24), M.glass);
  add(g, loft([[-2.2, 0.3, 0.3, 0.55], [0, 0.42, 0.36, 0.48], [4, 0.3, 0.28, 0.42], [6.2, 0.15, 0.15, 0.32]], 18), sk);
  both(s => {
    add(g, panel([s * 0.95, 0, -1.4, 3.4], [s * 4.8, 0, 2.6, 3.6], 0.04), sk); add(g, panel([s * 0.5, 0.12, -4.6, -1.0], [s * 1.05, 0.05, -1.5, -0.9], 0.02), sk);
    add(g, panel([s * 1.0, -0.05, 4.9, 7.0], [s * 2.9, -0.12, 6.4, 7.3], 0.04), sk); add(g, panel([s * 0.45, -0.45, 4.6, 5.8], [s * 0.75, -1.05, 5.3, 6.1], 0.04), sk);
    const m = missileMesh('r73'); m.position.set(s * 4.9, 0, 2.7); g.add(m); const b = missileMesh('r77'); b.position.set(s * 3.3, -0.4, 1.6); g.add(b);
    decal(g, mk.paf, 0.95, 0.95, [s * 3.2, 0.07, 2.2], s, true); decal(g, mk.paf, 0.95, 0.95, [s * 3.2, -0.07, 2.2], s, true);
    decal(g, mk.paf, 0.55, 0.55, [s * 0.52, -0.55, -1.4], s); decal(g, mk.pafFlag, 1.1, 0.73, [s * 0.075, 2.2, 5.7], s);
  });
  add(g, panel([0, 0.6, 3.0, 6.4], [0, 3.6, 5.8, 6.9], 0.05), sk); navLights(g, 4.85, 0, 3.2); nozzle(g, u, 7.3, 0.44);
  return g;
}
/** JF-17 Thunder, PAF: side intakes, long LERX, swept fin. */
export function jf17() {
  const g = new THREE.Group(), u = g.userData, sk = M.paf, mk = marks();
  add(g, loft([[-7.4, 0.03, 0.03, -0.05], [-6.8, 0.24, 0.26, -0.03], [-6.0, 0.4, 0.44, 0]]), M.radome);
  add(g, loft([[-6.0, 0.4, 0.44, 0], [-4.8, 0.5, 0.56, 0.04], [-3.2, 0.56, 0.64, 0.06], [-1.5, 0.75, 0.62, 0.02, 0.88], [1.5, 0.82, 0.6, 0, 0.88], [4.2, 0.7, 0.56, 0, 0.9], [6.0, 0.5, 0.5, 0], [6.6, 0.46, 0.46, 0]], 32), sk);
  add(g, loft([[-5.4, 0.04, 0.03, 0.4], [-4.9, 0.27, 0.3, 0.48], [-4.0, 0.35, 0.46, 0.53], [-3.0, 0.31, 0.42, 0.56], [-2.0, 0.14, 0.18, 0.6], [-1.4, 0.04, 0.04, 0.6]], 24), M.glass);
  add(g, loft([[-2.0, 0.28, 0.3, 0.52], [1, 0.36, 0.34, 0.46], [4.5, 0.25, 0.24, 0.4], [6.0, 0.12, 0.12, 0.3]], 18), sk);
  both(s => {
    add(g, loft([[-3.0, 0.2, 0.42, -0.1, 0.8], [-1.8, 0.33, 0.5, -0.1, 0.8], [0.5, 0.3, 0.46, -0.1, 0.85], [2.2, 0.12, 0.2, -0.05]], 22, s * 0.92), sk);
    add(g, new THREE.PlaneGeometry(0.45, 0.8).rotateY(s * 0.2), M.hole, [s * 0.95, -0.1, -3.02]); add(g, new THREE.SphereGeometry(0.16, 12, 8).scale(1, 1.4, 1.6), sk, [s * 0.78, -0.1, -2.7]);
    add(g, panel([s * 0.95, -0.05, -0.6, 2.9], [s * 4.6, -0.1, 2.2, 3.1], 0.04), sk); add(g, panel([s * 0.6, 0.04, -4.2, -0.8], [s * 1.0, 0.0, -1.0, -0.6], 0.02), sk);
    add(g, panel([s * 0.85, 0, 4.4, 6.3], [s * 2.6, -0.05, 5.9, 6.6], 0.04), sk); add(g, panel([s * 0.4, -0.4, 4.6, 5.8], [s * 0.7, -0.95, 5.3, 6.0], 0.04), sk);
    const m = missileMesh('r73'); m.position.set(s * 4.7, 0, 2.4); g.add(m); const b = missileMesh('r77'); b.position.set(s * 3.0, -0.45, 1.4); g.add(b);
    decal(g, mk.paf, 0.9, 0.9, [s * 3.0, -0.02, 1.9], s, true); decal(g, mk.paf, 0.9, 0.9, [s * 3.0, -0.18, 1.9], s, true); decal(g, mk.pafFlag, 1.05, 0.7, [s * 0.075, 2.1, 5.4], s);
  });
  add(g, panel([0, 0.55, 2.4, 6.2], [0, 3.3, 5.6, 6.6], 0.05), sk); navLights(g, 4.65, -0.1, 2.9); nozzle(g, u, 6.9, 0.42);
  return g;
}
/** J-10C, PLAAF: canard delta, ventral intake, tall fin. */
export function j10() {
  const g = new THREE.Group(), u = g.userData, sk = M.plaaf, mk = marks();
  add(g, loft([[-8.6, 0.03, 0.03, -0.05], [-7.9, 0.27, 0.29, -0.03], [-7.0, 0.48, 0.52, 0.02]]), M.radome);
  add(g, loft([[-7.0, 0.48, 0.52, 0.02], [-5.5, 0.58, 0.66, 0.06], [-3.5, 0.64, 0.72, 0.06], [-1.5, 0.82, 0.72, 0.02, 0.86], [1.5, 0.88, 0.7, 0, 0.86], [4.5, 0.78, 0.64, 0, 0.9], [6.8, 0.55, 0.55, 0], [7.4, 0.5, 0.5, 0]], 32), sk);
  add(g, loft([[-3.0, 0.62, 0.45, -0.98, 0.6], [-1.5, 0.62, 0.48, -0.92, 0.65], [1.0, 0.55, 0.45, -0.76, 0.7], [3.0, 0.35, 0.3, -0.45]], 22), sk); add(g, new THREE.PlaneGeometry(1.15, 0.8), M.hole, [0, -0.98, -3.02]);
  add(g, loft([[-6.4, 0.04, 0.03, 0.5], [-5.8, 0.28, 0.32, 0.58], [-4.9, 0.36, 0.48, 0.62], [-3.8, 0.32, 0.44, 0.64], [-2.8, 0.14, 0.2, 0.66], [-2.2, 0.04, 0.05, 0.66]], 24), M.glass);
  both(s => {
    add(g, panel([s * 0.6, 0.3, -5.0, -3.6], [s * 2.5, 0.3, -3.9, -3.4], 0.03), sk); add(g, panel([s * 0.85, -0.1, -2.2, 5.0], [s * 4.9, -0.15, 4.0, 5.1], 0.04), sk);
    add(g, panel([s * 0.5, -0.5, 4.8, 6.4], [s * 0.9, -1.25, 5.8, 6.6], 0.04), sk);
    const m = missileMesh('r73'); m.position.set(s * 4.3, -0.4, 3.6); g.add(m); const b = missileMesh('r77'); b.position.set(s * 2.6, -0.5, 2.0); g.add(b);
    decal(g, mk.plaaf, 1.8, 0.9, [s * 3.1, -0.04, 3.6], s, true); decal(g, mk.plaaf, 1.8, 0.9, [s * 3.1, -0.2, 3.6], s, true); decal(g, mk.star, 0.9, 0.9, [s * 0.08, 2.4, 5.8], s);
  });
  add(g, panel([0, 0.6, 2.6, 6.6], [0, 4.0, 5.9, 7.2], 0.05), sk); navLights(g, 4.9, -0.15, 4.4); nozzle(g, u, 7.7, 0.46);
  return g;
}

/** Wing Loong style armed drone: slim body, long straight wing, V-tail and a pusher propeller. */
export function uav() {
  const g = new THREE.Group(), sk = M.paf, mk = marks();
  add(g, loft([[-4.6, 0.05, 0.05, 0], [-4.0, 0.42, 0.5, 0.05], [-2.6, 0.55, 0.62, 0.05], [1.5, 0.45, 0.45, 0.05], [4.2, 0.2, 0.2, 0.15]], 20), sk);
  both(s => { add(g, panel([s * 0.4, 0.15, -0.9, 0.4], [s * 8.5, 0.35, -0.3, 0.3], 0.1), sk); add(g, panel([s * 0.15, 0.25, 3.0, 4.0], [s * 1.6, 1.3, 3.6, 4.2], 0.06), sk);
    const m = missileMesh('r73'); m.scale.setScalar(0.6); m.position.set(s * 3.2, -0.2, -0.3); g.add(m); decal(g, mk.paf, 0.7, 0.7, [s * 5, 0.4, -0.1], s, true); });
  const prop = add(g, new THREE.BoxGeometry(2.4, 0.12, 0.05), M.dark, [0, 0.15, 4.35]); g.userData.prop = prop;
  add(g, new THREE.SphereGeometry(0.42, 12, 8), M.radome, [0, -0.35, -3.0]);
  return g;
}
/** Fuselage paint for the VVIP 777: white, navy cheatline over a red pinstripe sweeping up at the tail, cabin windows, flight-deck glazing. */
function aioSkin() {
  const m = mat(0xffffff, { roughness: 0.32, metalness: 0.12 });
  m.onBeforeCompile = s => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vO;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvO = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vO;').replace('#include <color_fragment>', `#include <color_fragment>
      float z = vO.z, y = vO.y, sw = max(z - 18.0, 0.0) * 0.17, side = step(0.6, abs(vO.x));
      vec3 col = vec3(0.95, 0.955, 0.965);
      float navy = step(-1.05 + sw, y) * step(y, -0.4 + sw) * step(-31.0, z) * step(z, 34.0) * side;
      float red = step(-1.36 + sw, y) * step(y, -1.17 + sw) * step(-30.0, z) * step(z, 33.5) * side;
      col = mix(col, vec3(0.11, 0.16, 0.42), navy); col = mix(col, vec3(0.8, 0.1, 0.12), red);
      vec2 wq = vec2((fract(z / 0.53) - 0.5) * 0.53, y - 0.55); float win = (1.0 - smoothstep(0.1, 0.13, length(wq * vec2(1.0, 0.7)))) * step(-29.5, z) * step(z, 24.0) * side;
      float fd = step(-35.4, z) * step(z, -33.6) * step(0.95 + (z + 35.4) * 0.12, y) * step(y, 1.5 + (z + 35.4) * 0.2) * step(0.25, abs(vO.x)) * step(0.06, fract((abs(vO.x) + 0.1) / 0.62));
      col = mix(col, vec3(0.05, 0.07, 0.1), max(win, fd));
      diffuseColor.rgb = col;`);
  }; m.customProgramCacheKey = () => 'aio'; return m;
}
/** Boeing 777-300ER in the VVIP livery: 74 m long, 65 m span, two GE90 engines. Real scale. */
export function b777() {
  const g = new THREE.Group(), mk = marks(), W = M.nacelle, F = aioSkin();
  add(g, loft([[-36.9, 0.05, 0.05, -0.6], [-36.3, 1.0, 0.95, -0.5], [-35.2, 1.8, 1.85, -0.3], [-33.4, 2.5, 2.6, -0.12], [-31, 2.95, 3.05, 0], [-28, 3.1, 3.2, 0], [20, 3.1, 3.2, 0], [26, 2.75, 2.7, 0.45], [31, 1.9, 1.75, 1.1], [35, 0.9, 0.75, 1.7], [36.9, 0.3, 0.3, 1.9]], 40), F);
  add(g, loft([[-10, 2.2, 1.2, -2.5], [-6, 3.2, 1.75, -2.5], [4, 3.3, 1.75, -2.4], [9, 2.3, 1.2, -2.2], [12, 0.8, 0.5, -2.1]], 24), W);              // wing-body fairing
  both(s => {
    add(g, panel([s * 3.0, -1.9, -9.0, 5.5], [s * 32.4, 1.2, 10.0, 12.8], 0.1), W);                                                               // swept wing with raked tip
    add(g, panel([s * 1.6, 1.4, 27.5, 33.5], [s * 10.8, 2.5, 33.5, 36.0], 0.09), W);
    const x = s * 9.7, y = -2.9;                                                                                                                  // GE90: 3.9 m nacelle
    add(g, loft([[-13.2, 1.8, 1.8, y], [-12.6, 1.97, 1.97, y], [-10, 1.97, 1.97, y], [-7, 1.78, 1.78, y - 0.05], [-5.2, 1.25, 1.25, y - 0.1], [-4.0, 0.7, 0.7, y - 0.15]], 30, x), W);
    add(g, new THREE.TorusGeometry(1.86, 0.12, 8, 32), M.metal, [x, y, -13.2]); add(g, new THREE.CircleGeometry(1.8, 30), M.hole, [x, y, -13.0]);
    add(g, new THREE.ConeGeometry(0.55, 1.1, 18).rotateX(-Math.PI / 2), M.greyD, [x, y, -13.1]); add(g, new THREE.ConeGeometry(0.6, 1.6, 18).rotateX(Math.PI / 2), M.metal, [x, y - 0.15, -3.2]);
    add(g, new THREE.BoxGeometry(0.45, 1.1, 7), W, [x, -1.35, -6.2]);
    const t = decal(g, mk.titles, 20, 1.875, [s * 2.64, 1.78, -12], s); t.geometry.rotateZ(s * 32 * DEG);                                                // भारत ◯ INDIA
    decal(g, mk.flagIN, 3.2, 2.13, [s * 0.31, 8.2, 32.3], s);                                                                                    // flag on the fin
  });
  add(g, panel([0, 2.8, 24.5, 34.0], [0, 12.3, 32.5, 36.5], 0.09), W);
  navLights(g, 32.4, 1.2, 11.5);
  for (const y of [3.25, -3.25]) { const b = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff2a1a })); b.position.set(0, y, -2); g.add(b); }
  return g;
}

// ---------------------------------------------------------------------------------------------------------------
// Ground targets and airfield props. Built at real scale around the origin, base on y = 0.
const GM = {
  rock: mat(0x7d7266, { roughness: 1, metalness: 0 }), sand: mat(0x9b8b6c, { roughness: 1, metalness: 0 }), olive: mat(0x4f5639, { roughness: 0.95, metalness: 0 }), conc: mat(0x8e8a80, { roughness: 1, metalness: 0 }),
  tarp: mat(0x6b6a4a, { roughness: 1, metalness: 0 }), crate: mat(0x6e5a3a, { roughness: 0.9, metalness: 0 }), drum: mat(0x3f4a33, { roughness: 0.6, metalness: 0.4 }), steel: mat(0x50565a, { roughness: 0.5, metalness: 0.7 }),
  burnt: mat(0x1a1715, { roughness: 1, metalness: 0 }), skinM: mat(0xb08060, { roughness: 0.8, metalness: 0 }), hiviz: mat(0xd8e23a, { roughness: 0.8, metalness: 0 }), roof: mat(0x6d7468, { roughness: 0.9, metalness: 0.2 }),
};
HOT.push(GM.olive, GM.tarp, GM.crate, GM.drum, GM.steel, GM.conc, GM.sand);                       // warm in the targeting pod's thermal picture
const box = (g, w, h, d, m, x, y, z, ry = 0) => { const b = add(g, new THREE.BoxGeometry(w, h, d), m, [x, y + h / 2, z]); b.rotation.y = ry; return b; };
const person = (g, x, z, m = GM.olive, ry = 0) => { const p = new THREE.Group(); add(p, new THREE.CapsuleGeometry(0.24, 0.9, 4, 8), m, [0, 0.85, 0]); add(p, new THREE.SphereGeometry(0.15, 10, 8), GM.skinM, [0, 1.62, 0]); p.position.set(x, 0, z); p.rotation.y = ry; g.add(p); return p; };
function sangarWall(g, r, h, n = 14) { for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; if (i === 0) continue; const s = add(g, new THREE.DodecahedronGeometry(0.55 + (i % 3) * 0.12, 0), GM.rock, [Math.cos(a) * r, h * 0.45, Math.sin(a) * r]); s.scale.set(1.4, h, 1); s.rotation.y = -a; } }
/** One mesh group per ground-target kind. userData.turret (if any) yaws towards the shooter's aim. */
export function groundModel(kind) {
  const g = new THREE.Group(), u = g.userData;
  if (kind === 'sangar') { sangarWall(g, 3, 1.1); box(g, 2.5, 0.1, 2, GM.tarp, 0, 1.2, 0); person(g, 0.6, -0.4); }
  else if (kind === 'bunker' || kind === 'hq') { const L = kind === 'hq' ? 12 : 8; box(g, L, 2.6, 6, GM.conc, 0, 0, 0); box(g, L + 1, 0.8, 7, GM.sand, 0, 2.6, 0); box(g, L * 0.6, 0.4, 0.2, M.hole, 0, 1.6, -3.05); if (kind === 'hq') { add(g, new THREE.CylinderGeometry(0.05, 0.08, 9, 6), GM.steel, [3, 7.5, 1]); box(g, 3, 1.6, 2.4, GM.tarp, -8, 0, 2); } }
  else if (kind === 'camp') for (let i = 0; i < 5; i++) { const t = add(g, new THREE.ConeGeometry(2.6, 2.8, 4), GM.tarp, [(i % 3) * 7 - 7, 1.4, Math.floor(i / 3) * 7 - 3]); t.rotation.y = Math.PI / 4 + i * 0.2; t.scale.set(1.3, 1, 1); box(g, 1.2, 1, 1.2, GM.crate, (i % 3) * 7 - 4.5, 0, Math.floor(i / 3) * 7 - 1); }
  else if (kind === 'dump') { for (let i = 0; i < 12; i++) box(g, 1.6, 1, 1.1, GM.crate, (i % 4) * 1.8 - 2.7, Math.floor(i / 8), Math.floor(i / 4) % 2 * 1.3 - 0.6); for (let i = 0; i < 10; i++) add(g, new THREE.CylinderGeometry(0.3, 0.3, 0.9, 10), GM.drum, [4 + (i % 4) * 0.7, 0.45, (Math.floor(i / 4)) * 0.7 - 0.7]); add(g, new THREE.PlaneGeometry(13, 8).rotateX(-Math.PI / 2), GM.tarp, [0.8, 2.3, 0]); }
  else if (kind === 'artillery') { add(g, cyl(0.12, 0.09, 5.5, 10), GM.olive, [0, 1.6, -2.4]).rotation.x = -0.35; box(g, 1.6, 0.9, 2.2, GM.olive, 0, 0.5, 0); for (const s of [-1, 1]) add(g, new THREE.CylinderGeometry(0.55, 0.55, 0.3, 14).rotateZ(Math.PI / 2), M.tyre, [s * 1.05, 0.55, 0.2]); for (const s of [-1, 1]) { const t = box(g, 0.2, 0.2, 3.6, GM.olive, s * 0.6, 0.15, 2.2); t.rotation.y = s * 0.25; } sangarWall(g, 4.5, 0.9, 16); }
  else if (kind === 'aaa') { sangarWall(g, 3.6, 1, 16); const t = new THREE.Group(); t.position.y = 1.1; g.add(t); box(t, 1.4, 0.8, 1.6, GM.olive, 0, 0, 0); for (const s of [-1, 1]) { const b = add(t, cyl(0.06, 0.05, 2.6, 8), GM.steel, [s * 0.28, 1.2, -1.1]); b.rotation.x = -0.75; } person(t, 0.9, 0.5); u.turret = t; }
  else if (kind === 'sam') { person(g, 0, 0, GM.olive); person(g, 1.1, 0.6, GM.olive, 0.6); const tube = add(g, cyl(0.07, 0.07, 1.5, 8), GM.olive, [0.25, 1.55, -0.2]); tube.rotation.x = -0.5; sangarWall(g, 2.4, 0.7, 10); }
  else if (kind === 'helipad') { add(g, new THREE.CircleGeometry(9, 24).rotateX(-Math.PI / 2), GM.conc, [0, 0.05, 0]); }
  g.traverse(x => { if (x.isMesh) x.castShadow = x.receiveShadow = true; });
  return g;
}
/** Burnt-out remains: everything charred and slumped. */
export function wreck(g) { g.traverse(x => { if (x.isMesh) x.material = GM.burnt; }); g.scale.y = 0.45; g.rotation.z = 0.08; }
/** ORP props for the scramble: readiness hut, boarding ladder and two ground crew. Local frame: jet at the origin, nose to -z. */
export function orpProps(eye, base = 'Leh') {
  const g = new THREE.Group(), hut = new THREE.Group(); hut.position.set(-52, 0, 26); g.add(hut);
  box(hut, 10, 3.2, 6, GM.conc, 0, 0, 0); box(hut, 11, 0.3, 7, GM.roof, 0, 3.2, 0); box(hut, 0.1, 2.2, 1.2, M.dark, 5.02, 0, 1); box(hut, 0.1, 1, 2.2, M.glass, 5.02, 1.3, -1.6);          // door and window face the jet
  const sign = decalTexture((c, w, h) => { c.fillStyle = '#e9e4d6'; c.fillRect(0, 0, w, h); c.fillStyle = '#1b2a6b'; c.font = 'bold 40px Saira, Arial'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('ORP  ·  ' + base.toUpperCase(), w / 2, h / 2); }, 256, 64);
  add(hut, new THREE.PlaneGeometry(4, 1).rotateY(Math.PI / 2), new THREE.MeshStandardMaterial({ map: sign }), [5.06, 3.9, 0]);
  const lad = new THREE.Group(); lad.position.set(-1.6, 0, eye[2] + 0.2); lad.rotation.z = -0.32; g.add(lad);
  for (const s of [-0.22, 0.22]) box(lad, 0.06, 3.1, 0.06, GM.hiviz, 0, 0, s); for (let i = 0; i < 8; i++) box(lad, 0.05, 0.05, 0.44, GM.steel, 0, 0.3 + i * 0.36, 0);
  g.userData.crew = [person(g, -3.2, eye[2] + 2.5, GM.hiviz, 0.8), person(g, 2.8, -1, GM.hiviz, -1.2)];
  for (const s of [-1, 1]) box(g, 0.5, 0.25, 0.3, GM.hiviz, s * 2.25, 0, 1.9);
  g.traverse(x => { if (x.isMesh) x.castShadow = true; });
  return g;
}

/** IAF fighter pilot on foot: flight suit, G-suit, life vest and harness, white helmet with dark visor and oxygen mask. Jointed for running and climbing. */
const PF = {
  suit: mat(0x5b6347, { roughness: 0.95, metalness: 0 }), gs: mat(0x707152, { roughness: 0.95, metalness: 0 }), vest: mat(0x8a7f45, { roughness: 0.9, metalness: 0 }), strap: mat(0x22262a, { roughness: 0.8, metalness: 0 }),
  helmet: mat(0xe9ebe6, { roughness: 0.35, metalness: 0.05 }), visor: new THREE.MeshStandardMaterial({ color: 0x15120a, metalness: 0.9, roughness: 0.08 }), mask: mat(0x5c6166, { roughness: 0.6, metalness: 0.1 }),
  boot: mat(0x141414, { roughness: 0.7, metalness: 0 }), glove: mat(0x2e2a24, { roughness: 0.8, metalness: 0 }), patch: mat(0x2a5bd7, { roughness: 0.8, metalness: 0 }),
};
const limb = (parent, x, y, z, len, r, m, endM) => { const j = new THREE.Group(); j.position.set(x, y, z); parent.add(j); add(j, new THREE.CapsuleGeometry(r, len - 2 * r, 4, 10), m, [0, -len / 2, 0]); const end = new THREE.Group(); end.position.y = -len; j.add(end); return { j, end }; };
export function pilotFigure() {
  const g = new THREE.Group(), body = new THREE.Group(); g.add(body); const u = g.userData;
  add(body, new THREE.CapsuleGeometry(0.19, 0.42, 4, 12), PF.suit, [0, 1.26, 0]); add(body, new THREE.BoxGeometry(0.42, 0.34, 0.27), PF.vest, [0, 1.36, 0]);                       // torso, life vest
  for (const s of [-1, 1]) { add(body, new THREE.BoxGeometry(0.05, 0.5, 0.29), PF.strap, [s * 0.1, 1.3, 0]); } add(body, new THREE.BoxGeometry(0.44, 0.06, 0.3), PF.strap, [0, 1.12, 0]);   // harness
  add(body, new THREE.PlaneGeometry(0.1, 0.07), PF.patch, [-0.12, 1.47, -0.14]).rotation.y = Math.PI;
  add(body, new THREE.CapsuleGeometry(0.17, 0.12, 4, 12), PF.gs, [0, 1.0, 0]);                                                                                                         // G-suit at the hips
  const head = new THREE.Group(); head.position.y = 1.68; body.add(head);
  add(head, new THREE.SphereGeometry(0.155, 18, 14).scale(0.98, 1.05, 1.12), PF.helmet, [0, 0.03, 0]); add(head, new THREE.SphereGeometry(0.157, 16, 10, Math.PI * 1.12, Math.PI * 0.76, 0.85, 0.75), PF.visor, [0, 0.03, 0]);
  add(head, new THREE.ConeGeometry(0.075, 0.12, 12).rotateX(-Math.PI / 2), PF.mask, [0, -0.07, -0.15]); const hose = add(head, new THREE.CylinderGeometry(0.02, 0.02, 0.32, 6), PF.strap, [0.05, -0.22, -0.1]); hose.rotation.x = 0.5;
  add(head, new THREE.BoxGeometry(0.04, 0.05, 0.06), PF.helmet, [0, 0.19, -0.1]);
  u.arms = [-1, 1].map(s => { const a = limb(body, s * 0.25, 1.5, 0, 0.3, 0.06, PF.suit), f = limb(a.end, 0, 0, 0, 0.28, 0.055, PF.suit); add(f.end, new THREE.SphereGeometry(0.05, 8, 6), PF.glove, [0, 0, 0]); return { s, a: a.j, f: f.j }; });
  u.legs = [-1, 1].map(s => { const t = limb(body, s * 0.11, 0.98, 0, 0.45, 0.085, PF.gs), c = limb(t.end, 0, 0, 0, 0.44, 0.07, PF.gs); add(c.end, new THREE.BoxGeometry(0.11, 0.1, 0.26), PF.boot, [0, -0.02, -0.06]); return { s, t: t.j, c: c.j }; });
  u.body = body; g.traverse(x => { if (x.isMesh) x.castShadow = true; }); return g;
}
/** Run cycle, ladder climb, or standing. t = time, kind = 'run' | 'climb' | 'stand'. */
export function animatePilot(p, kind, t) {
  const u = p.userData, w = kind === 'run' ? t * 9.5 : t * 4;
  for (const L of u.legs) { const ph = Math.sin(w + (L.s > 0 ? Math.PI : 0)); L.t.rotation.x = kind === 'run' ? ph * 0.85 : kind === 'climb' ? -0.6 + ph * 0.45 : 0; L.c.rotation.x = kind === 'run' ? Math.max(0, -Math.cos(w + (L.s > 0 ? Math.PI : 0))) * 1.3 + 0.15 : kind === 'climb' ? 0.9 : 0; }
  for (const A of u.arms) { const ph = Math.sin(w + (A.s > 0 ? 0 : Math.PI)); A.a.rotation.x = kind === 'run' ? ph * 0.9 : kind === 'climb' ? -2.6 + ph * 0.35 : 0; A.f.rotation.x = kind === 'run' ? -1.25 : kind === 'climb' ? -0.3 : -0.1; A.a.rotation.z = A.s * 0.08; }
  u.body.rotation.x = kind === 'run' ? -0.22 : kind === 'climb' ? 0.1 : 0; u.body.position.y = kind === 'run' ? Math.abs(Math.sin(w)) * 0.07 : 0;
}

export const buildModel = (t, lo) => ({ flanker: () => flanker(), su30: () => flanker(true, lo), mirage: () => mirage(lo), tejas: () => tejas(lo), netra: () => netra(), vip: () => b777(), f16: () => f16(), aew: () => netra(true, marks().paf), uav: () => uav(), jf17: () => jf17(), j10: () => j10(), j11: () => flanker(false, lo, true) }[t] ?? (() => rafale(lo)))();

/** Drive moving parts from state. */
export function animate(model, s, time) {
  const u = model.userData; if (u.prop) u.prop.rotation.z = time * 60; if (u.flames) for (const f of u.flames) { f.visible = s.ab > 0.04; f.userData.flame.uniforms.uP.value = s.ab; f.userData.flame.uniforms.uT.value = time; }
  if (u.gear) { const e = s.gear ?? 0; u.gear.forEach((l, i) => { l.visible = e > 0.02; l.rotation.x = (1 - e) * (i ? 1.5 : -1.5); }); u.light.visible = e > 0.9; }
  if (u.canards) { const p = s.pitchCmd ?? 0, r = s.rollCmd ?? 0; for (const c of u.canards) c.rotation.x = (p * 14 + (s.gear ?? 0) * 6 + (s.lift ? -18 : 0)) * DEG; for (const e of u.elevons) e.m.rotation.x = (p * -12 + (s.flap ?? 0) * -6 + e.s * r * 14) * DEG; }
  if (u.stations && s.stores) for (const k in u.stations) u.stations[k].forEach((m, i) => (m.visible = i < (s.stores[k] ?? 0)));
  if (u.tanks) for (const t of u.tanks) t.visible = s.tanks > 0;
}
