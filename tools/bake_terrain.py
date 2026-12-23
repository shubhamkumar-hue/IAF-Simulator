#!/usr/bin/env python3
"""Bake public elevation tiles into the simulator's heightmaps.

Source: Terrain Tiles on AWS (Mapzen/Tilezen "terrarium" encoding; SRTM, GMTED2010, ETOPO1).
Output PNG channels:  R,G = elevation in metres (R*256+G).
  B = surface wetness: 255 open water or river, 0..200 riverside moisture (drives vegetation).
Usage: python3 tools/bake_terrain.py [cache_dir]
"""
import json, math, os, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from PIL import Image, ImageFilter
import heapq

LAT, LON = 34.13595, 77.54650      # Leh runway midpoint = simulator origin
CACHE = sys.argv[1] if len(sys.argv) > 1 else '.tilecache'
OUT = os.path.join(os.path.dirname(__file__), '..', 'data')
URL = 'https://elevation-tiles-prod.s3.amazonaws.com/terrarium/{}/{}/{}.png'
os.makedirs(CACHE, exist_ok=True)

def world_px(z):
    n = 256 * 2 ** z
    s = math.sin(math.radians(LAT))
    return (LON + 180) / 360 * n, (0.5 - math.log((1 + s) / (1 - s)) / (4 * math.pi)) * n

def tile(z, x, y):
    p = f'{CACHE}/{z}_{x}_{y}.png'
    if not os.path.exists(p):
        subprocess.run(['curl', '-sSf', '--retry', '4', '-o', p, URL.format(z, x, y)], check=True)
    a = np.asarray(Image.open(p).convert('RGB')).astype(np.float64)
    return a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768

def bake(z, size, name):
    cx, cy = world_px(z)
    x0, y0 = round(cx) - size // 2, round(cy) - size // 2
    tx = range(x0 // 256, (x0 + size - 1) // 256 + 1)
    ty = range(y0 // 256, (y0 + size - 1) // 256 + 1)
    jobs = [(z, x, y) for y in ty for x in tx]
    with ThreadPoolExecutor(16) as ex:
        tiles = dict(zip(jobs, ex.map(lambda j: tile(*j), jobs)))
    big = np.block([[tiles[(z, x, y)] for x in tx] for y in ty])
    h = big[y0 - ty[0] * 256:, x0 - tx[0] * 256:][:size, :size]
    # Open water: a large, connected, perfectly level surface.
    flat = np.ones_like(h, bool)
    r = np.round(h, 1)
    for ax in (0, 1):
        for sft in (1, -1, 2, -2):
            flat &= np.abs(np.roll(r, sft, ax) - r) < 0.35
    mpp = 40075016.686 * math.cos(math.radians(LAT)) / (256 * 2 ** z)
    print(name, 'mpp', round(mpp, 3), 'min/max', h.min(), h.max(), 'water', flat.mean())
    return dict(file=name + '.png', size=size, mpp=mpp, ox=(x0 - cx) * mpp, oz=(y0 - cy) * mpp), h, flat

def drainage(h):
    """Priority-flood flow routing on a half-resolution grid. Returns receivers and upstream cell counts."""
    n = h.shape[0]; H = h.ravel(); done = np.zeros(n * n, bool); recv = np.full(n * n, -1, np.int64); order = []; q = []
    for i in range(n):
        for k in (i, (n - 1) * n + i, i * n, i * n + n - 1):
            if not done[k]: done[k] = True; heapq.heappush(q, (float(H[k]), k))
    while q:
        e, k = heapq.heappop(q); order.append(k); y, x = divmod(k, n)
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                yy, xx = y + dy, x + dx
                if 0 <= yy < n and 0 <= xx < n:
                    j = yy * n + xx
                    if not done[j]: done[j] = True; recv[j] = k; heapq.heappush(q, (max(e, float(H[j])), j))
    acc = np.ones(n * n)
    for k in reversed(order):
        if recv[k] >= 0: acc[recv[k]] += acc[k]
    return recv, acc

def rivers(ha, metas):
    """Draw smoothed river centrelines into every output grid; width follows catchment area."""
    from PIL import ImageDraw
    m0 = metas[0][0]; half = ha.reshape(1024, 2, 1024, 2).min((1, 3)); recv, acc = drainage(half); cell = m0['mpp'] * 2
    area = acc * cell * cell / 1e6; is_r = area > 260; heads = np.where(is_r)[0]; up = np.zeros(len(acc), int)
    for k in heads:
        if recv[k] >= 0: up[recv[k]] += 1
    lines, seen = [], set()
    for k in heads:
        if up[k] == 1: continue                     # start at sources and confluences only
        pts = []
        while k >= 0 and k not in seen:
            seen.add(k); pts.append(((k % 1024 + .5) * cell + m0['ox'], (k // 1024 + .5) * cell + m0['oz'], area[k])); k = recv[k]
        if k >= 0: pts.append(((k % 1024 + .5) * cell + m0['ox'], (k // 1024 + .5) * cell + m0['oz'], area[k]))
        if len(pts) > 5:
            p = np.array(pts)
            for _ in range(5): p[1:-1, :2] = (p[:-2, :2] + 2 * p[1:-1, :2] + p[2:, :2]) / 4
            lines.append(p)
    print('river lines', len(lines))
    for m, h, flat in metas:
        n, mpp = m['size'], m['mpp']; sc = 2; wet = Image.new('L', (n * sc, n * sc)); d = ImageDraw.Draw(wet); belt = Image.new('L', (n, n)); db = ImageDraw.Draw(belt)
        for p in lines:
            for a, b in zip(p[:-1], p[1:]):
                w = 30 + 5.5 * math.sqrt(a[2]) ** 0.72; q = [(v[0] - m['ox']) / mpp for v in (a, b)]; r = [(v[1] - m['oz']) / mpp for v in (a, b)]
                d.line([q[0] * sc, r[0] * sc, q[1] * sc, r[1] * sc], fill=255, width=max(1, round(w / mpp * sc))); db.line([q[0], r[0], q[1], r[1]], fill=255, width=max(2, round((420 + w * 5) / mpp)))
        wet = np.asarray(wet.resize((n, n), Image.BOX)).astype(float); belt = np.asarray(belt.filter(ImageFilter.GaussianBlur(520 / mpp))).astype(float)
        gy, gx = np.gradient(h, mpp); steep = np.hypot(gx, gy)
        # no water or meadow on the graded airfield
        jj, ii = np.mgrid[0:n, 0:n]; X = (ii + .5) * mpp + m['ox']; Z = (jj + .5) * mpp + m['oz']; ax = math.sin(math.radians(70)), -math.cos(math.radians(70)); s = X * ax[0] + Z * ax[1]; o = -X * ax[1] + Z * ax[0]
        field = (np.abs(s) < 1900) & (np.abs(o) < 330)
        B = np.clip(belt * 1.15, 0, 200) * np.clip(1.35 - steep * 2.2, 0, 1); B[wet > 95] = 255; B[flat] = 255; B[field] = 0
        e = np.round(h).astype(np.uint16)
        Image.fromarray(np.dstack([e >> 8, e & 255, B]).astype(np.uint8)).save(f"{OUT}/{m['file']}", optimize=True)

a, ha, fa = bake(10, 2048, 'ladakh')
b, hb, fb = bake(12, 1024, 'leh')
rivers(ha, [(a, ha, fa), (b, hb, fb)])
np.save(f'{CACHE}/coarse.npy', ha); np.save(f'{CACHE}/fine.npy', hb)
json.dump(dict(origin=dict(lat=LAT, lon=LON), coarse=a, fine=b), open(f'{OUT}/terrain.json', 'w'), indent=1)
