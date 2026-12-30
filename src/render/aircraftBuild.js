import * as THREE from '../core/three.js';
import { Builder, finish, wing, loft, patch, paintPatch, nozzle, both } from './aircraftGeo.js';
import { paint, canopyGlass, flame, decalMaterial, UV } from './aircraftPaint.js';

/** Shared finishes. */
export const LIV = finish(null, { rgh: 0.6 });
export const F = {
  grey: finish(0x868d91), greyD: finish(0x5d656a), dark: finish(0x1b1e21, { rgh: 0.8, det: 0.3 }), black: finish(0x0a0b0c, { rgh: 0.9, det: 0 }), radome: finish(0x4a5054, { rgh: 0.5, det: 0.12 }), radomeL: finish(0x9aa0a1, { rgh: 0.5, det: 0.12 }),
  metal: finish(0x6a645c, { met: 0.8, rgh: 0.42, det: 0.3 }), chrome: finish(0xc8ccd0, { met: 1, rgh: 0.16, det: 0 }), gear: finish(0xc9ccca, { rgh: 0.45, det: 0.2 }), tyre: finish(0x141516, { rgh: 0.95, det: 0 }), anti: finish(0x34393c, { rgh: 0.88, det: 0.5 }),
  glass: finish(0x0d1013, { met: 0.6, rgh: 0.08, det: 0 }), amber: finish(0x3a2408, { met: 0.8, rgh: 0.08, det: 0 }), white: finish(0xd8dbdb, { rgh: 0.5, det: 0.25 }), helmet: finish(0xd3d5d1, { rgh: 0.3, det: 0 }), suit: finish(0x4a5038, { rgh: 0.95, det: 0 }), strap: finish(0x2b2a24, { rgh: 0.9, det: 0 }), seat: finish(0x1e2124, { rgh: 0.85, det: 0 }), cushion: finish(0x454a38, { rgh: 0.95, det: 0 }), screen: finish(0x0a1a14, { rgh: 0.15, det: 0 }),
};
export const PARTS = paint(0x868d91, 0x868d91, 0x868d91);                               // stores, gear and pilots: vertex colours only
const GLASS = canopyGlass(), GOLD = canopyGlass(0x8a6a2c, 0.26), GLOW = new THREE.MeshBasicMaterial({ vertexColors: true });
export const HOTM = [PARTS];
export const livery = (...a) => { const m = paint(...a); HOTM.push(m); return m; };
const mirror = (s, st) => st.map(q => [q[0] * s, ...q.slice(1)]);
const cache = new Map(), once = (k, f) => { if (!cache.has(k)) cache.set(k, f()); return cache.get(k); };
const mesh = (geo, m, shadow = true) => { const x = new THREE.Mesh(geo, m); x.castShadow = x.receiveShadow = shadow; return x; };

/** One aircraft being assembled: a merged body, hinged parts, decals, lights. */
export class Air {
  constructor() { this.b = new Builder(); this.parts = []; this.dec = { p: [], n: [], uv: [], i: [] }; this.light = new Builder(); this.pilots = new Builder(); this.can = null; }
  wing(s, st, o, f = LIV) { wing(this.b, mirror(s, st), f, { ...o, hinge: o?.hinge?.map(q => [q[0] * s, q[1]]), breaks: o?.breaks?.map(x => x * s) }); return this; }
  /** Vertical surface in the plane x = const, optionally canted through station x. */
  fin(st, o, f = LIV) { wing(this.b, st, f, { axis: 1, ...o }); return this; }
  /** Hinged surface: its own mesh, turning about the axis through `at` along `dir`. */
  moving(kind, s, at, dir, st, o, f = LIV) {
    const b = new Builder(); wing(b, mirror(s, st), f, { root: true, ...o, hinge: o?.hinge?.map(q => [q[0] * s, q[1]]), breaks: o?.breaks?.map(x => x * s) });
    const x = new THREE.Vector3(dir[0], dir[1] * s, dir[2] * s).normalize(), y = new THREE.Vector3(0, 1, 0), z = new THREE.Vector3().crossVectors(x, y).normalize(); y.crossVectors(z, x); const M = new THREE.Matrix4().makeBasis(x, y, z).setPosition(at[0] * s, at[1], at[2]);
    this.parts.push({ kind, s, geo: b.build().applyMatrix4(M.clone().invert()), M }); return this;
  }
  pylon(s, x, y0, y1, z, l, w = 0.13, f = LIV) { wing(this.b, [[s * x, y0, z - l / 2, z + l / 2, w / l], [s * x, y1, z - l / 2 + (y0 - y1) * 0.5, z + l / 2 - (y0 - y1) * 0.2, w / l]], f, { axis: 1, sub: 1, nc: 7, tip: 0.02 }); return this; }
  rail(s, x, y, z, l, f = F.grey) { this.b.geo(new THREE.CapsuleGeometry(0.05, l, 3, 8).rotateX(Math.PI / 2), f, [s * x, y, z]); return this; }
  decal(k, axis, s, c, w, h, o = {}) {
    decalMaterial(); const [u0, v0, u1, v1] = UV[k], r = o.rot ?? 0, C = Math.cos(r), S = Math.sin(r), n = o.n ?? 7;
    const q = patch(this.b, axis, s, (u, v) => { const a = (u - 0.5) * w, b = (v - 0.5) * h, p = a * C - b * S, t = a * S + b * C; return axis ? [c[0] + p * (o.under ? s : 1), c[1] - t] : [c[0] - s * p, c[1] + t]; }, { nu: n, nv: n, lift: 0.007, max: o.max });
    if (!q) return this; const D = this.dec, base = D.p.length / 3; D.p.push(...q.p); D.n.push(...q.n); for (let i = 0; i < q.uv.length; i += 2) { const u = o.flip ? 1 - q.uv[i] : q.uv[i]; D.uv.push(u0 + (u1 - u0) * u, v0 + (v1 - v0) * q.uv[i + 1]); } for (const i of q.i) D.i.push(base + i); return this;
  }
  nav(x, y, z, r = 0.05) { both(s => this.glow(s > 0 ? [0.15, 4, 1] : [5, 0.35, 0.2], [s * x, y, z], r)); return this; }
  glow(c, p, r = 0.05) { this.light.geo(new THREE.SphereGeometry(r, 8, 6).scale(1, 0.8, 1.6), { ...F.black, cf: () => c }, p); return this; }
  nozzle(x, y, prof, o) { nozzle(this.b, x, y, prof, o); return this; }
  /** Canopy glass with bow frames and sill, a dark cockpit deck under it, coaming, seats and pilots. seats: [[y, z], ...] of each head. */
  cockpit(rows, seats, o = {}) {
    const c = new Builder(), T = loft(c, rows, finish(0xffffff, { det: 0 }), { n: 34, seg: 36, a0: -0.25, a1: Math.PI + 0.25 }), z0 = rows[0][0], z1 = rows.at(-1)[0], b = this.b, fr = o.frame ?? F.greyD; this.can = c.build(); this.gold = o.gold;
    const dz0 = z0 + (z1 - z0) * 0.07, dz1 = o.deck ?? z0 + (z1 - z0) * 0.8;
    paintPatch(b, 1, 1, (u, v) => { const z = dz0 + (dz1 - dz0) * v, t = T(z); return [(u * 2 - 1) * t[1] * 0.95, z]; }, F.seat, { nu: 10, nv: 22, lift: 0.014 });
    for (const [a, w] of o.bows ?? [[0.3, 0.05]]) loft(b, rows, fr, { z0: z0 + (z1 - z0) * a, z1: z0 + (z1 - z0) * a + w, n: 2, seg: 30, a0: -0.1, a1: Math.PI + 0.1, grow: 0.008 });
    both(s => { const n = 26, R = [[], []], up = []; for (let i = 0; i <= n; i++) { const z = z0 + (z1 - z0) * (0.02 + 0.96 * i / n), t = T(z), h = t[2]; for (const [k, a] of [[0, -0.12], [1, 0.1]]) { const e = a > 0 ? t[5] : t[6]; R[k].push([s * (Math.cos(a) ** t[5] * t[1] + 0.012), t[4] + Math.sign(a) * Math.abs(Math.sin(a)) ** e * h, z]); } } const rows2 = R[0].map((p, i) => [p, R[1][i]]); b.grid(rows2, { fin: fr, uv: p => [p[1], p[2]] }); if (s * b.n[(b.count - 2) * 3] < 0) flipLast(b, rows2.length * 2); });
    const w = T(seats[0][1] - 0.75)?.[1] ?? 0.3; b.geo(new THREE.SphereGeometry(1, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2), F.anti, [0, seats[0][0] - 0.33, seats[0][1] - 0.7], [0.1, 0, 0], [w * 0.74, 0.11, 0.34]);
    both(s => b.tube([s * 0.09, seats[0][0] - 0.24, seats[0][1] - 0.66], [s * 0.08, seats[0][0] - 0.04, seats[0][1] - 0.58], 0.008, 0.006, F.anti, 5));
    seats.forEach(([y, z], i) => { seat(b, y, z); pilotIn(this.pilots, y, z); if (i) b.geo(new THREE.SphereGeometry(1, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), F.anti, [0, y - 0.42, z - 0.62], [0, 0, 0], [0.26, 0.12, 0.16]); }); return this;
  }
  finish(mat) { const D = this.dec; let dg = null; if (D.i.length) { dg = new THREE.BufferGeometry(); dg.setAttribute('position', new THREE.Float32BufferAttribute(D.p, 3)); dg.setAttribute('normal', new THREE.Float32BufferAttribute(D.n, 3)); dg.setAttribute('uv', new THREE.Float32BufferAttribute(D.uv, 2)); dg.setIndex(D.i); } return { mat, body: this.b.build(), parts: this.parts, dg, light: this.light.count ? this.light.build() : null, pilots: this.pilots.count ? this.pilots.build() : null, can: this.can, gold: this.gold, flames: this.flames ?? [] }; }
}
function flipLast(b, n) { const k = b.count - n; for (let i = k * 3; i < b.n.length; i++) b.n[i] *= -1; for (let i = b.i.length - 3; i >= 0 && b.i[i] >= k; i -= 3) { const t = b.i[i + 1]; b.i[i + 1] = b.i[i + 2]; b.i[i + 2] = t; } }
const box = (b, w, h, d, f, p, r) => b.geo(new THREE.BoxGeometry(w, h, d), f, p, r), S3 = THREE.SphereGeometry, CAP = THREE.CapsuleGeometry;
function seat(b, y, z) {
  box(b, 0.42, 0.8, 0.12, F.seat, [0, y - 0.2, z + 0.34], [-0.22, 0, 0]); box(b, 0.3, 0.62, 0.05, F.cushion, [0, y - 0.24, z + 0.26], [-0.22, 0, 0]); box(b, 0.27, 0.2, 0.15, F.seat, [0, y + 0.14, z + 0.32], [-0.22, 0, 0]); both(s => box(b, 0.05, 0.62, 0.2, F.greyD, [s * 0.2, y - 0.2, z + 0.36], [-0.22, 0, 0])); b.geo(new THREE.TorusGeometry(0.05, 0.012, 6, 12), finish(0xc9a227, { det: 0 }), [0, y - 0.5, z - 0.12]);
}
function pilotIn(b, y, z) {
  b.geo(new CAP(0.16, 0.2, 4, 12).rotateZ(Math.PI / 2), F.suit, [0, y - 0.24, z + 0.12]); b.geo(new CAP(0.15, 0.24, 4, 12), F.suit, [0, y - 0.38, z + 0.1]); box(b, 0.3, 0.22, 0.2, F.cushion, [0, y - 0.3, z + 0.03]); both(s => box(b, 0.045, 0.32, 0.03, F.strap, [s * 0.08, y - 0.28, z - 0.07], [-0.1, 0, 0]));
  b.geo(new S3(0.14, 16, 12), F.helmet, [0, y, z + 0.01], [0, 0, 0], [0.92, 1.02, 1.1]); b.geo(new S3(0.143, 14, 7, Math.PI * 1.1, Math.PI * 0.8, 0.95, 0.72), F.glass, [0, y, z + 0.01], [0, 0, 0], [0.95, 1.02, 1.12]); b.geo(new THREE.CylinderGeometry(0.035, 0.062, 0.1, 12).rotateX(-Math.PI / 2 + 0.3), F.greyD, [0, y - 0.075, z - 0.135]); b.tube([0, y - 0.1, z - 0.16], [0.09, y - 0.3, z - 0.1], 0.018, 0.018, F.strap, 7);
  both(s => { b.geo(new CAP(0.052, 0.24, 3, 8), F.suit, [s * 0.22, y - 0.36, z + 0.02], [0.35, 0, s * 0.15]); b.geo(new CAP(0.045, 0.2, 3, 8), F.suit, [s * 0.23, y - 0.52, z - 0.14], [1.35, 0, 0]); });
}

/** Instantiate a cached design with its stores. lo.st lists [key, x, y, z, station name]. */
export function assemble(key, make) {
  const D = once(key, make), g = new THREE.Group(), u = g.userData; g.add(mesh(D.body, D.mat));
  for (const p of D.parts) { const h = new THREE.Group(); h.applyMatrix4(p.M); const m = mesh(p.geo, D.mat); h.add(m); g.add(h); (u[p.kind] ??= []).push(p.kind === 'elevons' ? { m, s: p.s } : m); }
  if (D.dg) { const d = mesh(D.dg, decalMaterial(), false); d.receiveShadow = true; d.renderOrder = 1; g.add(d); } if (D.light) g.add(mesh(D.light, GLOW, false));
  if (D.pilots) { const p = mesh(D.pilots, PARTS); g.add(p); u.pilotParts = [p]; }
  if (D.can) { const c = mesh(D.can, D.gold ? GOLD : GLASS, false); c.renderOrder = 4; g.add(c); u.canopy = c; }
  if (D.flames.length) u.flames = D.flames.map(([x, y, z, len, r]) => { const f = flame(len, r); f.position.set(x, y, z); g.add(f); return f; });
  return g;
}

/** Stores: ogive body, colour bands, thin aerofoil fins; one mesh each. */
export function missileMesh(key) { const g = new THREE.Group(); g.add(mesh(once('m:' + key, () => missileGeo(key)), PARTS)); return g; }
const BODY = finish(0xb9bdbd, { rgh: 0.5, det: 0.25 }), FIN = finish(0x868c8f, { rgh: 0.5, det: 0.3 }), OLIVE = finish(0x565b45, { rgh: 0.8, det: 0.3 }), BROWN = finish(0x5e3b22, { det: 0 }), YEL = finish(0xc39b22, { det: 0 });
function missileGeo(key) {
  const b = new Builder(), fins = (r, z0, z1, span, sweep, n = 4, f = FIN, rot = Math.PI / 4, t = 0.03) => { for (let i = 0; i < n; i++) { const a = rot + i * 2 * Math.PI / n, c = Math.cos(a), s = Math.sin(a); wing(b, [[c * r * 0.9, s * r * 0.9, z0, z1, t], [c * (r + span), s * (r + span), z0 + sweep, z1, t]], f, { axis: Math.abs(c) > 0.5 ? 0 : 1, nc: 4, sub: 1, tip: 0.004 }); } };
  if (key === 'manpad') { b.tube([0, 0, -0.75], [0, 0, 0.75], 0.036, 0.036, OLIVE); return b.build(); }
  if (key === 'lgb') {
    loft(b, [[-1.45, 0.05], [-1.2, 0.13], [-0.8, 0.19], [0.4, 0.19], [1.1, 0.15], [1.45, 0.11]], OLIVE, { seg: 20 }); b.tube([0, 0, -1.95], [0, 0, -1.4], 0.06, 0.09, FIN, 16); b.geo(new S3(0.062, 12, 8), F.glass, [0, 0, -1.95]); b.geo(new THREE.CylinderGeometry(0.1, 0.1, 0.05, 16).rotateX(Math.PI / 2), FIN, [0, 0, -1.85]); fins(0.08, -1.65, -1.42, 0.17, 0.08, 4, FIN); fins(0.12, 1.0, 1.6, 0.34, 0.2, 4, OLIVE); b.tube([0, 0, -0.75], [0, 0, -0.7], 0.193, 0.193, YEL, 20); return b.build();
  }
  if (key === 'agm') { loft(b, [[-1.95, 0.02], [-1.8, 0.11], [-1.4, 0.18], [-1, 0.2], [1.3, 0.2], [1.95, 0.17]], BODY, { seg: 20 }); b.geo(new S3(0.1, 12, 8), F.glass, [0, 0, -1.86]); fins(0.19, 1.2, 1.85, 0.4, 0.3); fins(0.19, -0.5, 0.6, 0.25, 0.7); b.tube([0, 0, 1.94], [0, 0, 1.98], 0.12, 0.12, F.black, 16); return b.build(); }
  const W = { meteor: [3.65, 0.089], astra: [3.6, 0.089], r77: [3.6, 0.1], r73: [2.9, 0.085], mica: [3.1, 0.08], micaem: [3.1, 0.08], asraam: [2.9, 0.083] }[key] ?? [3, 0.085], [L, r] = W, a = -L / 2, e = L / 2, ir = key === 'r73' || key === 'mica' || key === 'asraam';
  const ND = ir ? FIN : finish(key === 'astra' ? 0xd5d6d2 : 0x8e9290, { rgh: 0.45, det: 0 });
  if (ir) loft(b, [[a + 0.03, 0.035], [a + 0.1, r * 0.72], [a + 0.24, r * 0.97], [a + 0.34, r]], ND, { seg: 14, step: 0.04 }); else loft(b, [[a, 0.004], [a + 0.06, r * 0.3], [a + 0.2, r * 0.66], [a + 0.4, r * 0.93], [a + 0.55, r]], ND, { seg: 14, step: 0.06 });
  if (ir) b.geo(new S3(0.045, 12, 8), F.glass, [0, 0, a + 0.045]);
  b.tube([0, 0, a + (ir ? 0.34 : 0.55)], [0, 0, e], r, r, BODY, 14); b.tube([0, 0, e - 0.03], [0, 0, e + 0.012], r * 0.8, r * 0.72, F.metal, 14); b.geo(new THREE.CircleGeometry(r * 0.66, 14), F.black, [0, 0, e + 0.014]);
  for (const [z, f] of [[a + 0.75, YEL], [a + L * 0.52, BROWN]]) b.tube([0, 0, z], [0, 0, z + 0.05], r + 0.0015, r + 0.0015, f, 14); for (const z of [a + 1.05, a + L * 0.72]) b.tube([0, 0, z], [0, 0, z + 0.015], r + 0.001, r + 0.001, F.greyD, 14);
  if (key === 'meteor') { both(s => { loft(b, [[-0.1, 0.03, 0.045, 0.045], [0.1, 0.05, 0.055, 0.055, 0, 0.6], [1.5, 0.05, 0.055, 0.055, 0, 0.6], [1.75, 0.02, 0.03, 0.03]], FIN, { x: s * 0.11, seg: 12 }); box(b, 0.07, 0.085, 0.02, F.black, [s * 0.11, 0, -0.1]); }); fins(r, e - 0.42, e - 0.05, 0.2, 0.2); }
  else if (key === 'r77') { fins(r, -0.3, 0.45, 0.13, 0.55); for (let i = 0; i < 4; i++) { const t = Math.PI / 4 + i * Math.PI / 2; box(b, 0.3, 0.2, 0.05, FIN, [Math.cos(t) * 0.24, Math.sin(t) * 0.24, e - 0.2], [0, 0, t]); } }
  else if (key === 'r73') { fins(r, a + 0.42, a + 0.6, 0.12, 0.1); fins(r, a + 0.72, a + 0.98, 0.16, 0.16); fins(r, e - 0.5, e - 0.1, 0.2, 0.22); }
  else if (key === 'asraam') fins(r, e - 0.36, e - 0.06, 0.18, 0.2);
  else { fins(r, key === 'astra' ? -0.35 : -0.5, key === 'astra' ? 0.75 : 1.0, 0.095, 0.7); fins(r, e - 0.36, e - 0.06, 0.17, 0.2); }
  return b.build();
}
export function tank(L, r, mat, at) { const g = new THREE.Group(), k = 'tk' + L + r; g.add(mesh(once(k, () => { const b = new Builder(); loft(b, [[-L, 0.01], [-L * 0.93, r * 0.28], [-L * 0.78, r * 0.62], [-L * 0.5, r * 0.94], [-L * 0.3, r], [L * 0.3, r], [L * 0.6, r * 0.84], [L * 0.88, r * 0.38], [L, 0.02]], LIV, { seg: 28, n: 30 }); both(s => wing(b, [[s * r * 0.4, 0, L * 0.6, L * 0.95, 0.04], [s * r * 1.5, -0.04, L * 0.76, L * 0.96, 0.04]], LIV, { sub: 1, nc: 5 })); return b.build(); }), mat)); g.position.set(...at); return g; }

/** Undercarriage leg: pivot at the top, wheels at the contact point. Oleo, drag brace, scissors, brake stack and a door that travels with the leg. */
export function gearLeg(pos, r, twin, len, side = 0) {
  const g = new THREE.Group(); g.position.set(pos[0], pos[1] + len, pos[2]); g.add(mesh(once(['g', r, twin, len, side].join(), () => {
    const b = new Builder(), ax = -len + r, w = twin ? [-0.15, 0.15] : [side * 0.12], tw = twin ? 0.13 : 0.24, G = F.gear, out = twin ? 0 : side * -0.12;
    b.tube([out, 0.1, 0], [out, -len * 0.55, 0], 0.085, 0.075, G, 14); b.tube([out, -len * 0.5, 0], [out, ax + 0.02, 0], 0.05, 0.05, F.chrome, 12); b.tube([out, -len * 0.55, 0], [out, -len * 0.6, 0], 0.092, 0.092, G, 14); b.tube([out, -len * 0.42, 0], [out, 0.05, twin ? 0.75 : -0.7], 0.034, 0.034, G, 8); b.tube([out + 0.05, -0.1, 0.05], [out + 0.05, -len * 0.8, 0.07], 0.012, 0.012, F.black, 6);
    box(b, 0.05, 0.2, 0.03, G, [out, -len * 0.62, 0.12], [0.5, 0, 0]); box(b, 0.05, 0.2, 0.03, G, [out, -len * 0.62 - 0.13, 0.12], [-0.5, 0, 0]); b.tube([out - 0.05, ax, 0], [out + 0.05, ax, 0], 0.075, 0.075, G, 12); b.tube([twin ? -0.2 : out, ax, 0], [twin ? 0.2 : w[0], ax, 0], 0.045, 0.045, G, 10);
    for (const x of w) {
      const T = [], k = 40, pr = [[-0.5, 0.62], [-0.5, 0.82], [-0.44, 0.94], [-0.28, 0.99], [0, 1], [0.28, 0.99], [0.44, 0.94], [0.5, 0.82], [0.5, 0.62]]; for (const [q, m] of pr) { const row = []; for (let i = 0; i <= k; i++) { const a = i / k * Math.PI * 2; row.push([x + q * tw, ax + Math.cos(a) * r * m, Math.sin(a) * r * m]); } T.push(row); } b.grid(T, { wrap: true, fin: F.tyre, ref: 4, uv: () => [0, 0] });
      b.geo(new THREE.CylinderGeometry(r * 0.63, r * 0.63, tw * 0.72, 26).rotateZ(Math.PI / 2), G, [x, ax, 0]); both(s => { b.geo(new THREE.CylinderGeometry(r * 0.2, r * 0.26, tw * 0.3, 14).rotateZ(-s * Math.PI / 2), F.metal, [x + s * tw * 0.42, ax, 0]); for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; b.geo(new THREE.CylinderGeometry(r * 0.075, r * 0.075, 0.012, 8).rotateZ(Math.PI / 2), F.black, [x + s * tw * 0.365, ax + Math.cos(a) * r * 0.43, Math.sin(a) * r * 0.43]); } });
    }
    const D = finish(0xb4b9ba, { rgh: 0.55 }); if (twin) both(s => { box(b, 0.022, 0.42, 1.0, D, [s * 0.3, -0.08, 0.32], [0, 0, s * 0.12]); }); else { box(b, 0.028, len * 0.62, 0.62, D, [side * 0.26, -len * 0.26, 0.02], [0, 0, side * 0.08]); box(b, 0.022, 0.4, 0.95, D, [-side * 0.5, -0.05, 0.1], [0, 0, -side * 0.2]); }
    return b.build();
  }), PARTS)); return g;
}
/** Gear-bay darkness on the belly, shown while the gear is out. wells: [[x, z, w, l], ...] */
export const wells = (key, make, list) => { const D = once(key, make); return mesh(once('w:' + key, () => { const src = { p: D.body.attributes.position.array, n: D.body.attributes.normal.array, i: D.body.index.array }, b = new Builder(); for (const [x, z, w, l] of list) { const q = patch(src, 1, -1, (u, v) => [x + (u - 0.5) * w, z + (v - 0.5) * l], { nu: 6, nv: 8, lift: 0.012 }); if (q) { const n = b.count; for (let i = 0; i < q.p.length / 3; i++) b.vert(q.p.slice(i * 3, i * 3 + 3), q.n.slice(i * 3, i * 3 + 3), 0, 0, F.black); for (const i of q.i) b.i.push(n + i); } } return b.build(); }), PARTS, false); };
/** Airman: flight-line figure with separate limbs, boots, gloves, vest and ear defenders. */
export function airman(vest, cloth, helmet) {
  return mesh(once('man' + vest + cloth, () => {
    const b = new Builder(), V = finish(vest, { rgh: 0.85, det: 0 }), C = finish(cloth, { rgh: 0.95, det: 0 }), S = finish(0x9a6d50, { rgh: 0.75, det: 0 }), K = F.black, R = finish(0xc9cdcf, { rgh: 0.3, det: 0 });
    loft(b, [[-1.5, 0.05, 0.05], [-1.46, 0.17, 0.1], [-1.36, 0.215, 0.125], [-1.2, 0.2, 0.13], [-1.02, 0.165, 0.115], [-0.9, 0.18, 0.12]], V, { seg: 16, n: 10 }); if (vest !== cloth) loft(b, [[-1.2, 0.202, 0.132], [-1.15, 0.196, 0.13]], R, { seg: 16, n: 1, grow: 0.004 }); loft(b, [[-0.98, 0.17, 0.115], [-0.88, 0.18, 0.125], [-0.8, 0.15, 0.11]], C, { seg: 16, n: 4 });
    both(s => { b.tube([s * 0.09, 0, 0.86], [s * 0.115, 0.01, 0.48], 0.082, 0.062, C, 10); b.tube([s * 0.115, 0.01, 0.5], [s * 0.12, -0.02, 0.1], 0.062, 0.05, C, 10); b.geo(new THREE.BoxGeometry(0.1, 0.27, 0.1), K, [s * 0.12, 0.05, 0.05]); b.tube([s * 0.21, 0, 1.42], [s * 0.27, -0.01, 1.14], 0.055, 0.045, C, 8); b.tube([s * 0.27, -0.01, 1.15], [s * 0.26, 0.1, 0.9], 0.045, 0.036, C, 8); b.geo(new S3(0.045, 8, 6), S, [s * 0.26, 0.11, 0.87]); b.geo(new S3(0.075, 8, 6), C, [s * 0.2, 0, 1.42]); });
    // lofts run along z: stand the figure up afterwards
    for (let i = 0; i < b.p.length; i += 3) { const y = b.p[i + 1], z = b.p[i + 2], up = z < 0 ? -z : z, ny = b.n[i + 1], nz = b.n[i + 2]; b.p[i + 1] = up; b.p[i + 2] = -y; b.n[i + 1] = z < 0 ? -nz : nz; b.n[i + 2] = -ny; }
    for (let i = 0; i < b.i.length; i += 3) { const [a, c, d] = [b.i[i] * 3, b.i[i + 1] * 3, b.i[i + 2] * 3], p = b.p, ux = p[c] - p[a], uy = p[c + 1] - p[a + 1], uz = p[c + 2] - p[a + 2], vx = p[d] - p[a], vy = p[d + 1] - p[a + 1], vz = p[d + 2] - p[a + 2]; if ((uy * vz - uz * vy) * b.n[a] + (uz * vx - ux * vz) * b.n[a + 1] + (ux * vy - uy * vx) * b.n[a + 2] < 0) { const t = b.i[i + 1]; b.i[i + 1] = b.i[i + 2]; b.i[i + 2] = t; } }
    b.tube([0, 1.46, 0], [0, 1.58, -0.01], 0.055, 0.052, S, 10); b.geo(new S3(0.1, 14, 10), S, [0, 1.65, -0.01], [0, 0, 0], [0.9, 1.18, 1]); b.geo(new S3(0.112, 14, 8, 0, Math.PI * 2, 0, 1.5), finish(helmet, { rgh: 0.6, det: 0 }), [0, 1.67, 0.005], [0.1, 0, 0], [0.95, 1.1, 1.05]); if (vest !== cloth) both(s => b.geo(new THREE.CylinderGeometry(0.045, 0.045, 0.04, 12).rotateZ(Math.PI / 2), K, [s * 0.11, 1.65, 0])); return b.build();
  }), PARTS);
}
export { mesh, once };
