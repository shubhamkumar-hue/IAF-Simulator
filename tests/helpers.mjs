import { xz } from '../src/data/places.js';
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { Heightfield } from '../src/terrain/heightfield.js';
import { SECTORS } from '../src/data/sectors.js';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
const root = fileURLToPath(new URL('..', import.meta.url));   // a real path on every OS (URL.pathname breaks on Windows)
/** Minimal 8-bit PNG reader, enough for the baked heightmaps. */
function png(path) {
  const b = readFileSync(path); let p = 8, w, h, ct; const id = [];
  while (p < b.length) { const n = b.readUInt32BE(p), t = b.toString('latin1', p + 4, p + 8), d = b.subarray(p + 8, p + 8 + n); if (t === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); ct = d[9]; } if (t === 'IDAT') id.push(d); p += n + 12; }
  const s = ct === 6 ? 4 : 3, raw = inflateSync(Buffer.concat(id)), out = new Uint8Array(w * h * s), L = w * s;
  for (let y = 0, q = 0; y < h; y++) { const f = raw[q++]; for (let x = 0; x < L; x++, q++) {
    const i = y * L + x, a = x >= s ? out[i - s] : 0, u = y ? out[i - L] : 0, c = x >= s && y ? out[i - L - s] : 0; let v = raw[q];
    if (f === 1) v += a; else if (f === 2) v += u; else if (f === 3) v += (a + u) >> 1; else if (f === 4) { const e = a + u - c, A = Math.abs(e - a), B = Math.abs(e - u), C = Math.abs(e - c); v += A <= B && A <= C ? a : B <= C ? u : c; }
    out[i] = v; } }
  return { data: out, stride: s };
}
const io = { json: async u => JSON.parse(readFileSync(join(root, u))), png: async u => png(join(root, u)) };
let cache;
export const sector = SECTORS.ladakh;
export const loadTerrain = async () => { if (!cache) { const hf = await Heightfield.load(sector.terrain, io, sector.base); for (const fb of sector.forward ?? []) hf.addBase({ ...fb, ...xz(fb.lat, fb.lon) }); cache = hf; } return cache; };
