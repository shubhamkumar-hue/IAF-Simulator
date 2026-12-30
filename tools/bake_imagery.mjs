// Bake open satellite imagery onto the exact grid of the heightmaps: node tools/bake_imagery.mjs [cacheDir]
// Source: Sentinel-2 cloudless 2016 by EOX (CC BY 4.0, contains modified Copernicus Sentinel data 2016). See README, Sources.
// No image library needed: a headless Chrome stitches the tiles. Set CHROME to its path if it is not in the default place.
import { spawn } from 'node:child_process'; import { createServer } from 'node:http';
import { mkdirSync, existsSync, readFileSync, writeFileSync } from 'node:fs'; import { join, resolve } from 'node:path'; import { fileURLToPath } from 'node:url';
const LAT = 34.13595, LON = 77.5465, cache = resolve(process.argv[2] ?? '.tilecache'), out = fileURLToPath(new URL('../data/', import.meta.url));
const chrome = process.env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe'; mkdirSync(cache, { recursive: true });
// name, heightmap zoom and size (as in bake_terrain.py), extra zoom levels of imagery, JPEG quality
const SETS = [['ladakh_sat', 10, 2048, 1, 0.86], ['leh_sat', 12, 1024, 2, 0.86]];
const plan = SETS.map(([name, z, size, up, q]) => {
  const n = 256 * 2 ** z, s = Math.sin(LAT * Math.PI / 180), k = 2 ** up, cx = (LON + 180) / 360 * n, cy = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n;
  const x0 = (Math.round(cx) - size / 2) * k, y0 = (Math.round(cy) - size / 2) * k, px = size * k, tiles = [];
  for (let y = Math.floor(y0 / 256); y * 256 < y0 + px; y++) for (let x = Math.floor(x0 / 256); x * 256 < x0 + px; x++) tiles.push({ f: `s2_${z + up}_${x}_${y}.jpg`, u: `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/${z + up}/${y}/${x}.jpg`, dx: x * 256 - x0, dy: y * 256 - y0 });
  return { name, px, q, tiles };
});
const jobs = plan.flatMap(p => p.tiles).filter(t => !existsSync(join(cache, t.f))); console.log('tiles to fetch', jobs.length);
await Promise.all(Array.from({ length: 8 }, async () => { for (let t; (t = jobs.pop());) for (let i = 0; ; i++) { try { const r = await fetch(t.u); if (!r.ok) throw new Error(`${r.status} ${t.u}`); writeFileSync(join(cache, t.f), Buffer.from(await r.arrayBuffer())); break; } catch (e) { if (i > 3) throw e; await new Promise(r => setTimeout(r, 800 * (i + 1))); } } }));
let left = plan.length, br;
const page = `<script type=module>for(const p of ${JSON.stringify(plan)}){const c=new OffscreenCanvas(p.px,p.px),g=c.getContext('2d');await Promise.all(p.tiles.map(async t=>g.drawImage(await createImageBitmap(await(await fetch('/t/'+t.f)).blob()),t.dx,t.dy)));await fetch('/save/'+p.name,{method:'POST',body:await c.convertToBlob({type:'image/jpeg',quality:p.q})})}</script>`;
const srv = createServer(async (q, r) => {
  if (q.url.startsWith('/t/')) return r.end(readFileSync(join(cache, q.url.slice(3).replace(/[^\w.]/g, ''))));
  if (q.method === 'POST') { const b = []; for await (const d of q) b.push(d); const f = plan.find(p => q.url === '/save/' + p.name); if (f) { writeFileSync(join(out, f.name + '.jpg'), Buffer.concat(b)); console.log(f.name, f.px + ' px', (Buffer.concat(b).length / 1e6).toFixed(1) + ' MB'); } r.end(); if (!--left) { br.kill(); srv.close(); process.exit(); } return; }
  r.setHeader('content-type', 'text/html'); r.end(page);
}).listen(0, '127.0.0.1', () => { br = spawn(chrome, ['--headless=new', '--no-first-run', `--user-data-dir=${join(cache, 'chrome')}`, `http://127.0.0.1:${srv.address().port}/`], { stdio: 'ignore' }); });
