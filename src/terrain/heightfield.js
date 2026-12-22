import { clamp, lerp, smooth, dirFrom } from '../core/math.js';

class Grid {
  constructor(meta, h, water) { Object.assign(this, meta); this.h = h; this.water = water; }
  sample(x, z) {
    const n = this.size, u = clamp((x - this.ox) / this.mpp - 0.5, 0, n - 1.001), v = clamp((z - this.oz) / this.mpp - 0.5, 0, n - 1.001);
    const i = u | 0, j = v | 0, fu = u - i, fv = v - j, k = j * n + i, h = this.h;
    return (h[k] * (1 - fu) + h[k + 1] * fu) * (1 - fv) + (h[k + n] * (1 - fu) + h[k + n + 1] * fu) * fv;
  }
}

/** Ground truth for physics, sensors and rendering: coarse sector DEM + fine airfield DEM + graded runway. */
export class Heightfield {
  constructor(coarse, fine, base) {
    this.coarse = coarse; this.fine = fine; this.base = base;
    this.half = coarse.size * coarse.mpp / 2;
    this.fineHalf = fine.size * fine.mpp / 2;
    this.axis = dirFrom(base.heading);
  }
  /** io = { json(url), png(url, size, onProgress) -> {data, stride} }, so Node tests and browsers share this. */
  static async load(url, io, base, onProgress = () => {}) {
    const dir = url.slice(0, url.lastIndexOf('/') + 1), meta = await io.json(url);
    const grid = async m => {
      const { data, stride } = await io.png(dir + m.file, m.size, onProgress);
      const n = m.size * m.size, h = new Float32Array(n), w = new Uint8Array(n);
      for (let i = 0, p = 0; i < n; i++, p += stride) { h[i] = data[p] * 256 + data[p + 1]; w[i] = data[p + 2]; }
      return new Grid(m, h, w);
    };
    const [c, f] = await Promise.all([grid(meta.coarse), grid(meta.fine)]);
    return new Heightfield(c, f, base);
  }
  /** Runway coordinates: s = metres along 07 from the midpoint, o = metres right of centreline. */
  runwayCoords(x, z) {
    const b = this.base, dx = x - b.x, dz = z - b.z;
    return { s: dx * this.axis.x + dz * this.axis.z, o: -dx * this.axis.z + dz * this.axis.x };
  }
  runwayPoint(s, o = 0) {
    const b = this.base, a = this.axis;
    return { x: b.x + a.x * s - a.z * o, z: b.z + a.z * s + a.x * o };
  }
  runwayElev(s) { const b = this.base; return lerp(b.elevLow, b.elevHigh, s / b.length + 0.5); }
  onRunway(x, z) {
    const { s, o } = this.runwayCoords(x, z);
    return Math.abs(s) < this.base.length / 2 + 60 && Math.abs(o) < this.base.width / 2 + 4;
  }
  height(x, z) {
    let h;
    const e = this.fineHalf - Math.max(Math.abs(x), Math.abs(z));
    if (e <= 0) return this.coarse.sample(x, z);
    h = this.fine.sample(x, z);
    if (e < 1600) h = lerp(this.coarse.sample(x, z), h, smooth(0, 1600, e));
    if (Math.abs(x) < 2600 && Math.abs(z) < 2600) {
      const { s, o } = this.runwayCoords(x, z), L = this.base.length / 2;
      const w = (1 - smooth(130, 420, Math.abs(o))) * (1 - smooth(L + 120, L + 500, Math.abs(s)));
      if (w > 0) h = lerp(h, this.runwayElev(clamp(s, -L - 200, L + 200)), w);
    }
    return h;
  }
  normal(x, z, out, d = 20) {
    const hx = this.height(x + d, z) - this.height(x - d, z), hz = this.height(x, z + d) - this.height(x, z - d);
    return out.set(-hx, 2 * d, -hz).normalize();
  }
  /** Terrain masking test between two positions. */
  los(a, b, clearance = 10) {
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, dist = Math.hypot(dx, dz);
    if (Math.min(a.y, b.y) > 7750) return true;
    const n = clamp(Math.ceil(dist / 250), 2, 500);
    for (let i = 1; i < n; i++) {
      const t = i / n, y = a.y + dy * t;
      if (y < 7650 && this.height(a.x + dx * t, a.z + dz * t) + clearance > y) return false;
    }
    return true;
  }
}
