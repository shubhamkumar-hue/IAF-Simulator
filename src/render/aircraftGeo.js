import * as THREE from '../core/three.js';

/**
 * Geometry kernel for the aircraft. Everything opaque on an airframe goes through one Builder and leaves as a single
 * BufferGeometry, so a whole jet is one draw call. Per-vertex attributes carry the surface finish:
 *   color  base colour (white where the livery paints)      aM  livery weight, metalness, roughness, soot
 *   uv     panel coordinates in metres                      aL  distance to the slat, flap and control-end gaps, detail strength
 */
const lin = hex => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };
/** Surface finish. `soot` may be a function of position, `cf` overrides the colour per vertex. */
export const finish = (hex, o = {}) => ({ c: hex == null ? [1, 1, 1] : lin(hex), liv: hex == null ? 1 : 0, met: 0, rgh: 0.62, det: 1, soot: 0, ...o });
export const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export const mix = (a, b, t) => a + (b - a) * t;
export const both = fn => { fn(1); fn(-1); };

/** Monotone cubic interpolation of every column of a table keyed on its first column: smooth, and never overshoots a straight run. */
export function curve(rows) {
  const n = rows.length, m = rows[0].length, T = rows.map(() => new Float64Array(m));
  for (let c = 1; c < m; c++) {
    const d = []; for (let i = 0; i < n - 1; i++) d.push((rows[i + 1][c] - rows[i][c]) / (rows[i + 1][0] - rows[i][0]));
    for (let i = 0; i < n; i++) {
      if (i === 0 || i === n - 1) { T[i][c] = d[i ? n - 2 : 0]; continue; }
      const a = d[i - 1], b = d[i], h0 = rows[i][0] - rows[i - 1][0], h1 = rows[i + 1][0] - rows[i][0];
      T[i][c] = a * b <= 0 ? 0 : 3 * (h0 + h1) / ((2 * h1 + h0) / a + (h1 + 2 * h0) / b);
    }
  }
  const out = new Float64Array(m);
  return z => {
    if (z < rows[0][0] - 1e-6 || z > rows[n - 1][0] + 1e-6) return null;
    let i = 0; while (i < n - 2 && z > rows[i + 1][0]) i++;
    const h = rows[i + 1][0] - rows[i][0], t = (z - rows[i][0]) / h, t2 = t * t, t3 = t2 * t; out[0] = z;
    for (let c = 1; c < m; c++) out[c] = (2 * t3 - 3 * t2 + 1) * rows[i][c] + (t3 - 2 * t2 + t) * h * T[i][c] + (3 * t2 - 2 * t3) * rows[i + 1][c] + (t3 - t2) * h * T[i + 1][c];
    return out;
  };
}
/** Section row: z, half width, top height, bottom height, centre y, top squareness, bottom squareness, centre x. */
const full = r => { const [z, w, ht, hb, y = 0, et = 1, eb, x = 0] = r; return [z, w, ht ?? w, hb ?? ht ?? w, y, et, eb ?? et, x]; };
export const table = rows => curve(rows.map(full));

export class Builder {
  constructor() { this.p = []; this.n = []; this.uv = []; this.c = []; this.m = []; this.l = []; this.i = []; }
  get count() { return this.p.length / 3; }
  vert(p, n, u, v, F, L) {
    const s = typeof F.soot === 'function' ? F.soot(p) : F.soot, c = F.cf ? F.cf(p) : F.c;
    this.p.push(p[0], p[1], p[2]); this.n.push(n[0], n[1], n[2]); this.uv.push(u, v); this.c.push(c[0], c[1], c[2]); this.m.push(F.liv, F.met, F.rgh, s); if (L) this.l.push(L[0], L[1], L[2], F.det); else this.l.push(9, 9, 9, F.det);
  }
  /** Skin a grid of points with smooth, seam-welded normals. o: wrap, fin(j) finish per row, uv(p, j, i), L(j, i), centre(j), flip. */
  grid(rows, o) {
    const R = rows.length, C = rows[0].length, N = new Float64Array(R * C * 3), P = (j, i) => rows[j][i], tri = [];
    const face = (a, b, c) => {
      const A = P(...a), B = P(...b), D = P(...c), ux = B[0] - A[0], uy = B[1] - A[1], uz = B[2] - A[2], vx = D[0] - A[0], vy = D[1] - A[1], vz = D[2] - A[2];
      const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx; if (x * x + y * y + z * z < 1e-14) return;
      for (const q of [a, b, c]) { const k = (q[0] * C + q[1]) * 3; N[k] += x; N[k + 1] += y; N[k + 2] += z; } tri.push(a[0] * C + a[1], b[0] * C + b[1], c[0] * C + c[1]);
    };
    for (let j = 0; j < R - 1; j++) for (let i = 0; i < C - 1; i++) { face([j, i], [j, i + 1], [j + 1, i]); face([j + 1, i], [j, i + 1], [j + 1, i + 1]); }
    const weld = (a, b) => { for (let k = 0; k < 3; k++) N[a * 3 + k] = N[b * 3 + k] = N[a * 3 + k] + N[b * 3 + k]; };
    if (o.wrap) for (let j = 0; j < R; j++) weld(j * C, j * C + C - 1);
    for (const j of [0, R - 1]) { const a = P(j, 0), b = P(j, C >> 2), d = P(j, C >> 1); if (Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) + Math.hypot(a[0] - d[0], a[1] - d[1], a[2] - d[2]) < 1e-5) { let x = 0, y = 0, z = 0; for (let i = 0; i < C; i++) { const k = (j * C + i) * 3; x += N[k]; y += N[k + 1]; z += N[k + 2]; } for (let i = 0; i < C; i++) { const k = (j * C + i) * 3; N[k] = x; N[k + 1] = y; N[k + 2] = z; } } }
    // outward orientation is decided on one reference ring
    const rj = o.ref ?? R >> 1; let cx = 0, cy = 0, cz = 0, dot = 0; for (const q of rows[rj]) { cx += q[0] / C; cy += q[1] / C; cz += q[2] / C; }
    for (let i = 0; i < C; i++) { const q = P(rj, i), k = (rj * C + i) * 3, L = Math.hypot(N[k], N[k + 1], N[k + 2]) || 1; dot += ((q[0] - cx) * N[k] + (q[1] - cy) * N[k + 1] + (q[2] - cz) * N[k + 2]) / L; }
    const s = dot < 0 !== !!o.flip ? -1 : 1, base = this.count;
    for (let j = 0; j < R; j++) for (let i = 0; i < C; i++) {
      const k = (j * C + i) * 3, L = (Math.hypot(N[k], N[k + 1], N[k + 2]) || 1) * s, q = P(j, i), t = o.uv ? o.uv(q, j, i) : [i * 0.1, q[2]];
      this.vert(q, [N[k] / L, N[k + 1] / L, N[k + 2] / L], t[0], t[1], typeof o.fin === 'function' ? o.fin(j) : o.fin, o.L?.(j, i));
    }
    for (let k = 0; k < tri.length; k += 3) s > 0 ? this.i.push(base + tri[k], base + tri[k + 1], base + tri[k + 2]) : this.i.push(base + tri[k], base + tri[k + 2], base + tri[k + 1]);
    return this;
  }
  /** Append a stock Three.js geometry, posed by position, rotation and scale. */
  geo(g, F, pos = [0, 0, 0], rot = [0, 0, 0], scl = [1, 1, 1]) {
    g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...pos), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), new THREE.Vector3(...scl)));
    const P = g.attributes.position, N = g.attributes.normal, base = this.count, ix = g.index;
    for (let i = 0; i < P.count; i++) this.vert([P.getX(i), P.getY(i), P.getZ(i)], [N.getX(i), N.getY(i), N.getZ(i)], P.getX(i) + P.getY(i) * 0.7, P.getZ(i), F);
    const n = ix ? ix.count : P.count; for (let i = 0; i < n; i++) this.i.push(base + (ix ? ix.getX(i) : i)); g.dispose(); return this;
  }
  tube(a, b, r0, r1, F, seg = 12) {
    const A = new THREE.Vector3(...a), D = new THREE.Vector3(...b).sub(A), g = new THREE.CylinderGeometry(r1, r0, D.length(), seg), q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), D.clone().normalize()), e = new THREE.Euler().setFromQuaternion(q);
    return this.geo(g, F, A.addScaledVector(D, 0.5).toArray(), [e.x, e.y, e.z]);
  }
  build() {
    const g = new THREE.BufferGeometry(), f = (a, n) => new THREE.Float32BufferAttribute(a, n);
    g.setAttribute('position', f(this.p, 3)); g.setAttribute('normal', f(this.n, 3)); g.setAttribute('uv', f(this.uv, 2)); g.setAttribute('color', f(this.c, 3)); g.setAttribute('aM', f(this.m, 4)); g.setAttribute('aL', f(this.l, 4)); g.setIndex(this.i); g.computeBoundingSphere(); return g;
  }
}

/** Simple tube through a section table; z0..z1 selects part of it, grow offsets it outwards (frames, seals). */
export function loft(b, rows, F, o = {}) {
  const T = table(rows), z0 = o.z0 ?? rows[0][0], z1 = o.z1 ?? rows.at(-1)[0], n = o.n ?? Math.max(6, Math.ceil((z1 - z0) / (o.step ?? 0.15))), seg = o.seg ?? 32, a0 = o.a0 ?? 0, a1 = o.a1 ?? Math.PI * 2, g = o.grow ?? 0, out = [];
  for (let j = 0; j <= n; j++) {
    let t = j / n; if (o.round) t = t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) * (1 - t); const z = mix(z0, z1, t), [, w, ht, hb, y, et, eb, x] = T(z), row = [];
    for (let i = 0; i <= seg; i++) { const a = a0 + (a1 - a0) * i / seg, c = Math.cos(a), s = Math.sin(a), e = s >= 0 ? et : eb, h = (s >= 0 ? ht : hb) + g; row.push([(o.x ?? 0) + x + Math.sign(c) * Math.abs(c) ** e * (w + g), y + Math.sign(s) * Math.abs(s) ** e * h, z]); }
    out.push(row);
  }
  b.grid(out, { wrap: a1 - a0 > 6.28, fin: F, uv: (p, j, i) => [i / seg * (o.girth ?? 3), p[2]], flip: o.flip }); return T;
}

const ell = (px, py, s) => { const dx = px - s[7], dy = py - s[4], h = dy > 0 ? s[2] : s[3], p = 2 / (dy > 0 ? s[5] : s[6]), L = Math.hypot(dx, dy); if (L < 1e-6) return -s[1]; const N = p === 2 ? Math.hypot(dx / s[1], dy / h) : ((Math.abs(dx) / s[1]) ** p + (Math.abs(dy) / h) ** p) ** (1 / p); return L * (1 - 1 / N); };
/**
 * Blended fuselage. Several section tables (hull, spine, intake trunks, wing-root slab) are smoothly unioned in each cross-section
 * and the outline is traced by rays from the hull axis, so trunks and wing roots flow into the body instead of poking through it.
 * o: prims [table rows], k blend radius, seg points per half ring, step, zones [[zEnd, finish], ...], uvR metres of panel texture per radian.
 */
export function body(b, o) {
  const T = o.prims.map(table), z0 = o.prims[0][0][0], z1 = o.prims[0].at(-1)[0], H = o.seg ?? 30, k = o.k ?? 0.16, zs = [z0], uvR = o.uvR ?? 0.85, th = [], cuts = o.zones.map(q => q[0]).slice(0, -1);
  for (let z = z0; z < z1 - 1e-3;) { const f = Math.min(1, Math.max(0.12, (z - z0) / 1.1)); z = Math.min(z1, z + (o.step ?? 0.15) * f); zs.push(z); }
  for (const c of cuts) { let q = 0; zs.forEach((z, i) => { if (Math.abs(z - c) < Math.abs(zs[q] - c)) q = i; }); zs[q] = c; }
  for (let i = 0; i <= H; i++) { const t = i / H * 2 - 1; th.push(Math.PI / 2 * Math.sign(t) * Math.abs(t) ** 1.4); }
  const rows = zs.map(z => {
    const S = []; for (const f of T) { const r = f(z); if (r) S.push(Float64Array.from(r)); } const cy = S[0][4], half = []; let rm = 0; for (const s of S) rm = Math.max(rm, Math.hypot(s[7] + s[1], Math.abs(s[4] - cy) + Math.max(s[2], s[3])) + k);
    const D = (x, y) => { let d = ell(x, y, S[0]); for (let q = 1; q < S.length; q++) { const e = ell(x, y, S[q]), h = Math.max(k - Math.abs(d - e), 0) / k; d = Math.min(d, e) - h * h * k * 0.25; } return d; };
    for (const a of th) {
      const c = Math.cos(a), s = Math.sin(a); let hi = rm, lo = 0; const st = rm / 14; for (let r = rm; r > 0; r -= st) if (D(r * c, cy + r * s) < 0) { lo = r; hi = r + st; break; }
      for (let q = 0; q < 11; q++) { const m = (lo + hi) / 2; D(m * c, cy + m * s) < 0 ? (lo = m) : (hi = m); } half.push([lo * c, cy + lo * s, z]);
    }
    return [...half, ...half.slice(0, -1).reverse().map(p => [-p[0], p[1], z])];                       // bottom → right → top → left → bottom
  });
  const N = rows[0].length, zone = j => { const z = zs[j]; let i = 0; while (i < o.zones.length - 1 && z > o.zones[i][0] - 1e-6) i++; return o.zones[i][1]; };
  if (o.tailCap) { const l = rows.at(-1), cx = 0, cy = l.reduce((a, p) => a + p[1], 0) / N; rows.push(l.map(p => [cx, cy, p[2]])); zs.push(zs.at(-1)); }
  if (!cuts.length) { b.grid(rows, { wrap: true, fin: o.zones[0][1], uv: (p, j, i) => [(i <= H ? th[i] : th[2 * H - i]) * uvR + 20, p[2]] }); return; }
  // zones share the smooth normals: skin once, then give each strip its own finish by duplicating the boundary ring
  const all = [], tag = []; rows.forEach((r, j) => { all.push(r); tag.push(zone(j)); if (j && j < rows.length - 1 && zone(j) !== zone(j + 1)) { all.push(r.map(p => [...p])); tag.push(zone(j + 1)); } });
  const n0 = b.count; b.grid(all, { wrap: true, ref: all.length >> 1, fin: j => tag[j], uv: (p, j, i) => [(i <= H ? th[i] : th[2 * H - i]) * uvR + 20, p[2]] });
  for (let j = 0; j < all.length - 1; j++) if (all[j][0][2] === all[j + 1][0][2] && tag[j] !== tag[j + 1]) for (let i = 0; i < N; i++) { const a = (n0 + j * N + i) * 3, c = a + N * 3; const x = b.n[a] + b.n[c], y = b.n[a + 1] + b.n[c + 1], z = b.n[a + 2] + b.n[c + 2], L = Math.hypot(x, y, z) || 1; b.n[a] = b.n[c] = x / L; b.n[a + 1] = b.n[c + 1] = y / L; b.n[a + 2] = b.n[c + 2] = z / L; }
}

const naca = c => 5 * (0.2969 * Math.sqrt(c) - 0.126 * c - 0.3516 * c * c + 0.2843 * c ** 3 - 0.1036 * c ** 4);
/**
 * Aerofoil surface through stations [x, y, zLeading, zTrailing, thickness ratio]. Rounded leading edge, sharp trailing edge, rounded tip.
 * o: hinge [[s, z], [s, z]] with part 'fwd' | 'aft' cuts a moving surface out; slat / flap are chord fractions of painted gaps; breaks their span limits.
 */
export function wing(b, st, F, o = {}) {
  const nc = o.nc ?? 9, len = [0]; for (let i = 1; i < st.length; i++) len.push(len[i - 1] + Math.hypot(st[i][0] - st[i - 1][0], st[i][1] - st[i - 1][1]));
  const total = len.at(-1), at = s => { let i = 0; while (i < st.length - 2 && s > len[i + 1]) i++; const t = (s - len[i]) / (len[i + 1] - len[i]), q = [0, 1, 2, 3].map(k => mix(st[i][k], st[i + 1][k], t)); q.push(mix(st[i][4] ?? 0.045, st[i + 1][4] ?? 0.045, t)); return q; };
  const axis = o.axis ?? (Math.abs(st.at(-1)[0] - st[0][0]) > Math.abs(st.at(-1)[1] - st[0][1]) ? 0 : 1), toS = v => { let i = 0; while (i < st.length - 2 && (v - st[i + 1][axis]) * (st[i + 1][axis] - st[i][axis]) > 0) i++; return len[i] + (v - st[i][axis]) / (st[i + 1][axis] - st[i][axis]) * (len[i + 1] - len[i]); };
  const br = (o.breaks ?? []).map(toS).sort((a, c) => a - c), set = new Set(len); for (let i = 0; i < st.length - 1; i++) { const n = o.sub ?? Math.max(1, Math.round((len[i + 1] - len[i]) / 0.9)); for (let k = 1; k < n; k++) set.add(mix(len[i], len[i + 1], k / n)); }
  br.forEach((x, i) => { set.add(x); if (i) set.add((x + br[i - 1]) / 2); }); const ss = [...set].sort((a, c) => a - c).filter((x, i, A) => !i || x - A[i - 1] > 1e-4);
  const d0 = [st[1][0] - st[0][0], st[1][1] - st[0][1]], rows = [], Ls = [], hz = s => { const v = at(s)[axis], [[a, za], [c, zc]] = o.hinge; return mix(za, zc, (v - a) / (c - a)); };
  const ring = (s, off, k) => {
    const q = at(s), c = q[3] - q[2]; let i = 0; while (i < st.length - 2 && s > len[i + 1] - 1e-6) i++; const dx = st[i + 1][0] - st[i][0], dy = st[i + 1][1] - st[i][1], dl = Math.hypot(dx, dy) || 1, nx = -dy / dl, ny = dx / dl, row = [], L = [];
    let c0 = 0, c1 = 1; if (o.hinge) { const h = (hz(s) - q[2]) / c; if (o.part === 'fwd') c1 = h - 0.012 / c; else c0 = h + 0.012 / c; }
    const nearest = br.length ? Math.min(...br.map(x => Math.abs(s - x))) : 9, inBr = br.length && s > br[0] - 1e-4 && s < br.at(-1) + 1e-4;
    const fs = Array.from({ length: nc + 1 }, (_, m) => { const u = m / nc; return c0 + (c1 - c0) * (o.part === 'aft' ? u ** 1.5 : u * u * (1.35 - 0.35 * u)); }); for (const x of [o.slat, o.flap]) if (x) { let q = 1; for (let m = 2; m < nc; m++) if (Math.abs(fs[m] - x) < Math.abs(fs[q] - x)) q = m; fs[q] = x; }   // a vertex row on each gap
    for (let m = -nc; m <= nc; m++) {
      const u = Math.abs(m) / nc, f = fs[Math.abs(m)]; let h = naca(f) * q[4] * c * k; if (o.part === 'aft') h *= Math.sqrt(Math.min(1, u * 5));
      h *= Math.sign(m) || 0; if (o.part === 'aft' && !m) h = 0; row.push([q[0] + nx * h + dx / dl * off, q[1] + ny * h + dy / dl * off, q[2] + f * c]);
      L.push([o.slat && inBr ? (f - o.slat) * c : 9, o.flap && inBr ? (f - o.flap) * c : 9, inBr && ((o.flap && f > o.flap - 0.002) || (o.slat && f < o.slat + 0.002)) ? nearest : 9]);
    }
    rows.push(row); Ls.push(L);
  };
  const qT = at(total), r = o.tip ?? Math.min(0.09, naca(0.3) * qT[4] * (qT[3] - qT[2]) * 0.9);
  if (o.root) ring(0, 0, 0); for (const s of ss) ring(s, 0, 1); for (const a of nc < 6 ? [1.0, 1.5708] : [0.5, 0.85, 1.2, 1.5708]) ring(total, Math.sin(a) * r, Math.cos(a) < 0.01 ? 0 : Math.cos(a));
  const X = o.uvo ?? (Math.abs(d0[0]) > Math.abs(d0[1]) ? 0 : 5), first = rows.length >> 1;
  b.grid(rows, { fin: F, ref: Math.min(first, rows.length - (nc < 6 ? 3 : 5)), L: (j, i) => Ls[j][i], uv: (p, j, i) => [Math.hypot(p[0] - st[0][0], p[1] - st[0][1]) + X + (i < nc ? 3.1 : 0), p[2] + (i < nc ? 1.7 : 0)] });
  if (o.part === 'fwd') { const w = rows.slice(o.root ? 1 : 0).map(r => [r[0], r.at(-1)]), D = finish(0x15181a, { det: 0 }), nb = b.count; w.forEach(([a, c]) => { b.vert(a, [0, 0, 1], 0, 0, D); b.vert(c, [0, 0, 1], 0, 0, D); }); for (let j = 0; j < w.length - 1; j++) { const a = nb + j * 2, A = w[j][0], B = w[j][1], C = w[j + 1][0], z = (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]); z > 0 ? b.i.push(a, a + 1, a + 2, a + 2, a + 1, a + 3) : b.i.push(a, a + 2, a + 1, a + 2, a + 3, a + 1); } }
}

/** Hollow intake: outer trunk, rounded lip and a duct running into darkness. rows: section table starting at the lip; rake [dz per +x, dz per +y] from the centre. */
export function intake(b, rows, F, o = {}) {
  const T = table(rows), zl = rows[0][0], zE = rows.at(-1)[0], seg = o.seg ?? 40, s = o.s ?? 1, L = T(zl), W = L[1], out = [], deep = o.deep ?? 1.7, prof = [], lip = o.lip ?? 0.035;
  const n = Math.ceil((zE - zl) / 0.3); for (let j = n; j >= 1; j--) prof.push([mix(zl + 0.05, zE, (j - 0.0) / n), 0, 0]); prof.push([zl + 0.05, 0, 0], [zl + 0.018, -0.25, 0], [zl + 0.003, -0.55, 0], [zl, -0.85, 0], [zl + 0.01, -1.2, 0], [zl + 0.04, -1.5, 0]);
  for (const d of [0.12, 0.3, 0.6, 1, 1.4, deep]) prof.push([zl + d, -1.7 - d * 1.2, d]);
  const depth = prof.map(p => p[2]);
  for (const [z, g] of prof) { const q = T(Math.min(z, zE)), k = Math.max(0, 1 - (z - zl) / 1.2), row = []; for (let i = 0; i <= seg; i++) { const a = i / seg * Math.PI * 2, c = Math.cos(a), sn = Math.sin(a), e = sn >= 0 ? q[5] : q[6], x = Math.sign(c) * Math.abs(c) ** e * (q[1] + g * lip), y = Math.sign(sn) * Math.abs(sn) ** e * ((sn >= 0 ? q[2] : q[3]) + g * lip); row.push([s * (q[7] + x), q[4] + y, z + k * ((o.rake?.[0] ?? 0) * x + (o.rake?.[1] ?? 0) * y)]); } out.push(row); }
  const ln = o.lin ?? [0.42, 0.44, 0.45], IN = depth.map(d => ({ ...finish(0xffffff, { det: 0.4, rgh: 0.6 }), c: ln.map(v => v * Math.exp(-d * 6) * 0.6 + 0.002) }));
  b.grid(out, { wrap: true, ref: 0, fin: j => (prof[j][1] > -1.45 ? F : IN[j]), uv: (p, j, i) => [i / seg * 3 + 11, p[2]] });
  const e = out.at(-1), cx = e.reduce((a, p) => a + p[0], 0) / e.length, cy = e.reduce((a, p) => a + p[1], 0) / e.length, nb = b.count, K = finish(0x010101, { det: 0, rgh: 1 }); b.vert([cx, cy, e[0][2]], [0, 0, -1], 0, 0, K); for (const p of e) b.vert(p, [0, 0, -1], 0, 0, K); for (let i = 1; i <= seg; i++) s > 0 ? b.i.push(nb, nb + i + 1, nb + i) : b.i.push(nb, nb + i, nb + i + 1);
}

/** Variable nozzle with overlapping petals outside, a dark ribbed liner inside and a flameholder. prof: [[z, r], ...] of the outer skin, front to back. */
export function nozzle(b, x, y, prof, o = {}) {
  const N = o.petals ?? 16, per = 6, seg = N * per, P = curve(prof), z0 = prof[0][0], z1 = prof.at(-1)[0], rE = prof.at(-1)[1], rows = [], tag = [], M = o.fin ?? finish(0x77706a, { met: 0.62, rgh: 0.5, det: 0.25 }), n = 10, from = o.from ?? 0.25;
  const add = (z, r, notch, f) => { const row = []; for (let i = 0; i <= seg; i++) { const q = i % per / per, a = i / seg * Math.PI * 2, seam = Math.min(q, 1 - q) * 2, k = 1 - notch * (1 - Math.min(1, seam * 2.2)) - (Math.floor(i / per) % 2 ? notch * 0.35 : 0) * (seam > 0.1 ? 1 : 0); row.push([x + Math.cos(a) * r * k, y + Math.sin(a) * r * k, z]); } rows.push(row); tag.push(f); };
  for (let j = 0; j <= n; j++) { const t = j / n, z = mix(z0, z1, t); add(z, P(z)[1], t > from ? 0.03 : 0, { ...M, c: M.c.map((c, k) => c * mix(0.62, 1.1, Math.min(1, t * 1.4)) * (t > from && t < from + 0.12 ? 0.5 : 1) * [1.04, 1, 0.97][k]) }); }
  const I = (k, m = 0.5) => finish(0xffffff, { met: m, rgh: 0.6, det: 0, cf: () => [k, k * 0.86, k * 0.74] });
  add(z1 + 0.012, rE * 0.985, 0.03, M); add(z1, rE * 0.955, 0.03, I(0.16)); const L = z1 - z0, thr = o.throat ?? 0.84;
  add(z1 - L * 0.25, rE * mix(0.955, thr, 0.7), 0.025, I(0.11)); add(z1 - L * 0.5, rE * thr, 0.02, I(0.075)); add(z1 - L * 0.8, rE * thr * 1.06, 0.01, I(0.05)); add(z1 - L * 1.5, rE * thr * 1.08, 0, I(0.022));
  b.grid(rows, { wrap: true, ref: 0, fin: j => tag[j], uv: (p, j, i) => [i * 0.03, p[2]] });
  const zf = z1 - L * 1.45, K = I(0.012, 0.2), B = I(0.04, 0.6); b.geo(new THREE.CircleGeometry(rE * thr * 1.1, 28), K, [x, y, zf]); for (const q of [0.35, 0.68]) b.geo(new THREE.TorusGeometry(rE * thr * q, rE * 0.035, 6, 28), B, [x, y, zf + 0.06]); for (let i = 0; i < 6; i++) b.geo(new THREE.BoxGeometry(rE * thr * 2, rE * 0.05, 0.05), B, [x, y, zf + 0.03], [0, 0, i * Math.PI / 6]);
}

/** Axis-aligned projection onto what has been built so far: decals, cockpit deck and gear wells hug the skin. axis 0 looks along x from side `s`, axis 1 along y. */
export function project(b, axis, s, box) {
  const A = axis ? 0 : 2, B = axis ? 2 : 1, p = b.p, tri = []; const [a0, a1, b0, b1] = box;
  for (let i = 0; i < b.i.length; i += 3) { const q = [b.i[i] * 3, b.i[i + 1] * 3, b.i[i + 2] * 3]; const as = q.map(k => p[k + A]), bs = q.map(k => p[k + B]); if (Math.max(...as) < a0 || Math.min(...as) > a1 || Math.max(...bs) < b0 || Math.min(...bs) > b1) continue; if (s * (b.n[q[0] + axis] + b.n[q[1] + axis] + b.n[q[2] + axis]) < 0.05) continue; tri.push(q); }
  return (u, v, max = Infinity) => {
    let best = -Infinity, nn = null; for (const [i, j, k] of tri) {
      const ax = p[i + A], ay = p[i + B], bx = p[j + A] - ax, by = p[j + B] - ay, cx = p[k + A] - ax, cy = p[k + B] - ay, d = bx * cy - by * cx; if (Math.abs(d) < 1e-12) continue; const x = u - ax, y = v - ay, g = (x * cy - y * cx) / d, h = (bx * y - by * x) / d; if (g < -1e-4 || h < -1e-4 || g + h > 1.0002) continue;
      const w = s * (p[i + axis] * (1 - g - h) + p[j + axis] * g + p[k + axis] * h); if (w > best && w < max) { best = w; nn = [0, 1, 2].map(m => b.n[i + m] * (1 - g - h) + b.n[j + m] * g + b.n[k + m] * h); }
    }
    return nn && { d: s * best, n: nn };
  };
}
/** Conformal patch: footprint(u, v) in 0..1 maps to plane coordinates; returned rows lie `lift` above the skin. */
export function patch(b, axis, s, foot, o = {}) {
  const nu = o.nu ?? 8, nv = o.nv ?? 8, pts = []; let a0 = 9e9, a1 = -9e9, b0 = 9e9, b1 = -9e9;
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { const q = foot(i / nu, j / nv); pts.push(q); a0 = Math.min(a0, q[0]); a1 = Math.max(a1, q[0]); b0 = Math.min(b0, q[1]); b1 = Math.max(b1, q[1]); }
  const hit = project(b, axis, s, [a0, a1, b0, b1]), out = { p: [], n: [], uv: [], i: [] }; let last = null; const H = pts.map(q => hit(q[0], q[1], o.max)); last = H.find(Boolean); if (!last) return null;
  pts.forEach((q, k) => { const h = H[k] ?? last; last = h; const l = o.lift ?? 0.006, d = h.d; out.p.push(...(axis ? [q[0] + h.n[0] * l, d + h.n[1] * l, q[1] + h.n[2] * l] : [d + h.n[0] * l, q[1] + h.n[1] * l, q[0] + h.n[2] * l])); out.n.push(...h.n); out.uv.push(k % (nu + 1) / nu, Math.floor(k / (nu + 1)) / nv); });
  const P = m => out.p.slice(m * 3, m * 3 + 3); for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * (nu + 1) + i, c = a + nu + 1, A = P(c), B = P(c + 1), O = P(a), C = [2 * A[0] - O[0], 2 * A[1] - O[1], 2 * A[2] - O[2]], e = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], f = [C[0] - A[0], C[1] - A[1], C[2] - A[2]], n = axis ? e[2] * f[0] - e[0] * f[2] : e[1] * f[2] - e[2] * f[1]; n * s > 0 ? out.i.push(a, a + 1, c, c, a + 1, c + 1) : out.i.push(a, c, a + 1, c, c + 1, a + 1); }
  return out;
}
/** Same, painted straight into the airframe with a plain finish (anti-glare panel, cockpit deck, walkways). */
export function paintPatch(b, axis, s, foot, F, o) { const q = patch(b, axis, s, foot, o); if (!q) return; const n = b.count; for (let i = 0; i < q.p.length / 3; i++) b.vert(q.p.slice(i * 3, i * 3 + 3), q.n.slice(i * 3, i * 3 + 3), q.p[i * 3], q.p[i * 3 + 2], F); for (const i of q.i) b.i.push(n + i); }

/** Merge the static child meshes of a prop group by material, keeping sub-groups. */
export function bake(g, skip = []) {
  const by = new Map(), kids = g.children.filter(x => x.isMesh && !x.children.length && !skip.includes(x)); for (const x of kids) { x.updateMatrix(); (by.get(x.material) ?? by.set(x.material, []).get(x.material)).push(x); }
  for (const [m, L] of by) {
    if (L.length < 2) continue; const p = [], n = [], u = [], ix = []; for (const x of L) { const q = x.geometry.clone().applyMatrix4(x.matrix), base = p.length / 3, P = q.attributes; for (const v of P.position.array) p.push(v); for (const v of P.normal.array) n.push(v); if (P.uv) for (const v of P.uv.array) u.push(v); else for (let i = 0; i < P.position.count; i++) u.push(0, 0); const N = q.index ? q.index.count : P.position.count; for (let i = 0; i < N; i++) ix.push(base + (q.index ? q.index.getX(i) : i)); g.remove(x); }
    const G = new THREE.BufferGeometry(); G.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); G.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); G.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2)); G.setIndex(ix); const x = new THREE.Mesh(G, m); x.castShadow = x.receiveShadow = true; g.add(x);
  }
  return g;
}
