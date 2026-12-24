import * as THREE from '../core/three.js';
import { DEG } from '../core/math.js';

const std = (c, o) => new THREE.MeshStandardMaterial({ color: c, roughness: 1, metalness: 0, envMapIntensity: 0.45, ...o });

function runwayTexture(b) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 4096; const g = c.getContext('2d'), k = c.height / b.length, w = c.width / b.width;
  g.fillStyle = '#4b4b4a'; g.fillRect(0, 0, 256, 4096);
  for (let i = 0; i < 9000; i++) { g.fillStyle = `rgba(${Math.random() < 0.5 ? '20,20,20' : '130,125,115'},${Math.random() * 0.09})`; g.fillRect(Math.random() * 256, Math.random() * 4096, 2 + Math.random() * 7, 8 + Math.random() * 70); }
  const box = (x, y, bw, bl) => g.fillRect((x - bw / 2 + b.width / 2) * w, y * k, bw * w, bl * k);
  for (const [z, n] of [[420, 1], [b.length - 420, 1]]) { const gr = g.createRadialGradient(128, z * k, 5, 128, z * k, 330); gr.addColorStop(0, 'rgba(15,15,15,.6)'); gr.addColorStop(1, 'rgba(15,15,15,0)'); g.save(); g.translate(128, 0); g.scale(0.28, 1); g.translate(-128, 0); g.fillStyle = gr; g.fillRect(0, z * k - 340, 256, 680); g.restore(); }
  g.fillStyle = '#e9e7df';
  for (const o of [-b.width / 2 + 1, b.width / 2 - 1]) box(o, 0, 0.9, b.length);
  for (let y = 120; y < b.length - 140; y += 50) box(0, y, 0.9, 30);
  const end = (flip, num) => {
    g.save(); if (flip) { g.translate(256, 4096); g.rotate(Math.PI); }
    for (let i = 0; i < 12; i++) { const x = (i < 6 ? -20.5 + i * 3.3 : 4 + (i - 6) * 3.3); box(x, 8, 1.8, 32); }
    for (const s of [-1, 1]) { box(s * 8, 300, 6, 48); for (const [y, n] of [[150, 3], [450, 2], [600, 1]]) for (let i = 0; i < n; i++) box(s * (8 + i * 3), y, 1.8, 24); }
    g.save(); g.translate(128, 78 * k); g.scale(1, -1 * k / w * 1.9); g.scale(1, -1); g.scale(1, -1); g.font = 'bold 92px Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.scale(1, -1); g.scale(1, -1); g.fillText(num, 0, 0); g.restore(); g.restore();
  };
  // canvas y runs from the 25 end (v=1) down to the 07 end
  g.save(); end(true, b.landing ?? '07'); g.restore(); end(false, b.takeoff ?? '25');
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 16; return t;
}

export function buildAirbase(hf, rand, makeParked, { town = true } = {}) {
  const g = new THREE.Group(), b = hf.base, L = b.length, W = b.width; const P = (s, o, up = 0) => { const p = hf.runwayPoint(s, o); return new THREE.Vector3(p.x, hf.height(p.x, p.z) + up, p.z); };
  const yaw = -b.heading * DEG;                                    // local -Z points along runway 07
  const strip = (s0, s1, o0, o1, n, m, lift, uv) => {
    const p = [], t = [], id = [], w = Math.max(1, Math.ceil(Math.abs(o1 - o0) / 40));
    for (let i = 0; i <= n; i++) for (let j = 0; j <= w; j++) { const s = s0 + (s1 - s0) * i / n, o = o0 + (o1 - o0) * j / w, q = P(s, o, lift); p.push(q.x, q.y, q.z); t.push(j / w * (uv?.[0] ?? 1), i / n * (uv?.[1] ?? 1)); }
    for (let i = 0; i < n; i++) for (let j = 0; j < w; j++) { const a = i * (w + 1) + j, c = a + w + 1; id.push(a, a + 1, c, c, a + 1, c + 1); }
    const e = new THREE.BufferGeometry(); e.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); e.setAttribute('uv', new THREE.Float32BufferAttribute(t, 2)); e.setIndex(id); e.computeVertexNormals(); const x = new THREE.Mesh(e, m); x.receiveShadow = true; g.add(x); return x;
  };
  const off = { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -40, side: THREE.DoubleSide };
  const matte = (c, o) => new THREE.MeshLambertMaterial({ color: c, ...o });   // no grazing-angle sheen at dusk
  const tarmac = matte(0x565450, off), concrete = matte(0x8d877b, off);
  strip(-L / 2 - 60, L / 2 + 60, -W / 2 - 6, W / 2 + 6, 110, matte(0x5d5a53, { ...off, polygonOffsetUnits: -30 }), 0.03);
  strip(-L / 2, L / 2, -W / 2, W / 2, 110, matte(0xffffff, { map: runwayTexture(b), ...off, polygonOffsetUnits: -80, polygonOffsetFactor: -4 }), 0.05);
  strip(-900, L / 2 - 20, 95, 113, 60, tarmac, 0.06); for (const s of [-890, 60, L / 2 - 38]) strip(s - 10, s + 10, W / 2, 104, 3, tarmac, 0.06);
  strip(150, 760, 113, 235, 20, concrete, 0.06);
  // lighting
  const lp = [], lc = [], light = (v, r, gg, bb) => { lp.push(v.x, v.y, v.z); lc.push(r, gg, bb); };
  for (let s = -L / 2; s <= L / 2; s += 60) for (const o of [-W / 2 - 3, W / 2 + 3]) light(P(s, o, 0.5), 1, 0.85, 0.55);
  for (let o = -W / 2; o <= W / 2; o += 4) { light(P(-L / 2 - 2, o, 0.4), 0.2, 1, 0.4); light(P(L / 2 + 2, o, 0.4), 1, 0.15, 0.1); }
  for (let i = 1; i < 11; i++) for (const o of i === 6 ? [-14, -9, -4, 0, 4, 9, 14] : [-1.5, 0, 1.5]) light(P(-L / 2 - i * 42, o, 1.2), 1, 0.95, 0.85);
  const lights = new THREE.BufferGeometry(); lights.setAttribute('position', new THREE.Float32BufferAttribute(lp, 3)); lights.setAttribute('color', new THREE.Float32BufferAttribute(lc, 3));
  const dot = document.createElement('canvas'); dot.width = dot.height = 32; { const c = dot.getContext('2d'), r = c.createRadialGradient(16, 16, 1, 16, 16, 16); r.addColorStop(0, '#fff'); r.addColorStop(0.3, 'rgba(255,255,255,.7)'); r.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = r; c.fillRect(0, 0, 32, 32); }
  const lm = new THREE.PointsMaterial({ map: new THREE.CanvasTexture(dot), size: 1.6, vertexColors: true, sizeAttenuation: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }); g.add(new THREE.Points(lights, lm));
  // PAPI on the left of the 07 touchdown zone, set around the published glidepath
  const papi = [0, 1, 2, 3].map(i => { const m = new THREE.Mesh(new THREE.SphereGeometry(0.9, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff })); m.position.copy(P(-L / 2 + b.approach.aim, -W / 2 - 14 - i * 8, 0.9)); g.add(m); return m; });
  // buildings
  const put = (m, s, o, up, ry = 0) => { m.position.copy(P(s, o, up)); m.rotation.y = yaw + ry; m.castShadow = m.receiveShadow = true; g.add(m); return m; };
  const shell = new THREE.CylinderGeometry(11, 11, 30, 20, 1, false, -Math.PI / 2, Math.PI).rotateX(Math.PI / 2).rotateZ(0);
  const camo = std(0x8b7c62, { side: THREE.DoubleSide });
  for (let i = 0; i < 7; i++) { put(new THREE.Mesh(shell, camo), 200 + i * 78, 262, 0, Math.PI / 2); put(new THREE.Mesh(new THREE.PlaneGeometry(15, 7.5), std(0x2c2a27, { side: THREE.DoubleSide })), 200 + i * 78, 246.5, 3.6, Math.PI / 2); }
  put(new THREE.Mesh(new THREE.BoxGeometry(9, 20, 9), std(0xcfc6b2)), -60, 175, 10); put(new THREE.Mesh(new THREE.CylinderGeometry(7.6, 6, 5, 8), new THREE.MeshStandardMaterial({ color: 0x20313a, metalness: 0.7, roughness: 0.15 })), -60, 175, 22.5); put(new THREE.Mesh(new THREE.CylinderGeometry(8.2, 8.2, 0.9, 8), std(0xe7e1d2)), -60, 175, 25.4);
  put(new THREE.Mesh(new THREE.BoxGeometry(60, 11, 26), std(0xb9ab90)), -190, 190, 5.5); put(new THREE.Mesh(new THREE.BoxGeometry(48, 14, 40), std(0x9aa2a3)), -330, 200, 7); put(new THREE.Mesh(new THREE.SphereGeometry(8, 20, 14), std(0xeeeeea)), -450, 230, 13); put(new THREE.Mesh(new THREE.CylinderGeometry(4, 5, 9, 12), std(0x9b907c)), -450, 230, 4);
  for (let i = 0; i < 4; i++) { const m = makeParked(); put(m, 230 + i * 78, 190, 2.35, Math.PI / 2); m.traverse(x => { x.castShadow = i < 2; }); }
  // settlement: flat-roofed houses and poplars on level ground away from the strip
  const H = [], T = []; let tries = 0;
  while (town && (H.length < 900 || T.length < 1100) && tries++ < 30000) {
    const cl = rand() < 0.72, r = Math.sqrt(rand()) * (cl ? 2300 : 6500), a = rand() * 6.283, x = (cl ? 900 : 0) + Math.cos(a) * r, z = (cl ? -2300 : 600) + Math.sin(a) * r * (cl ? 0.75 : 1), { s, o } = hf.runwayCoords(x, z);
    if (Math.abs(o) < 340 && Math.abs(s) < L / 2 + 1700) continue; const h = hf.height(x, z); if (Math.abs(hf.height(x + 25, z) - h) + Math.abs(hf.height(x, z + 25) - h) > 5) continue;
    if (H.length < 900) H.push([x, h, z, 7 + rand() * 11, 3.2 + rand() * 5, 7 + rand() * 9, rand() * 0.6 + 0.4, rand()]); else T.push([x, h, z, 5 + rand() * 8, rand()]);
  }
  const mx = new THREE.Matrix4(), q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0), col = new THREE.Color();
  const hm = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.4, 0), std(0xffffff), H.length);
  H.forEach((e, i) => { hm.setMatrixAt(i, mx.compose(new THREE.Vector3(e[0], e[1], e[2]), q.setFromAxisAngle(Y, e[6]), new THREE.Vector3(e[3], e[4], e[5]))); hm.setColorAt(i, e[7] < 0.6 ? col.setRGB(0.62, 0.55, 0.45).multiplyScalar(0.8 + e[7] * 0.4) : e[7] < 0.92 ? col.setRGB(0.8, 0.77, 0.7) : col.setRGB(0.5, 0.2, 0.15)); }); g.add(hm);
  const tm = new THREE.InstancedMesh(new THREE.ConeGeometry(0.17, 1, 6).translate(0, 0.5, 0), std(0xffffff), T.length);
  T.forEach((e, i) => { tm.setMatrixAt(i, mx.compose(new THREE.Vector3(e[0], e[1], e[2]), q.identity(), new THREE.Vector3(e[3], e[3], e[3]))); tm.setColorAt(i, col.setRGB(0.13 + e[4] * 0.14, 0.2 + e[4] * 0.05, 0.07)); }); g.add(tm);
  const aim = P(-L / 2 + b.approach.aim, 0), tmp = new THREE.Vector3();
  return { group: g, update(cam) {
    tmp.copy(cam).sub(aim); const el = Math.atan2(tmp.y, Math.hypot(tmp.x, tmp.z)) / DEG, sz = Math.min(9, Math.max(1, tmp.length() / 900));
    papi.forEach((m, i) => { m.material.color.setRGB(...(el > b.approach.glide + (1.5 - i) * 0.4 ? [3, 3, 3] : [3, 0.1, 0.05])); m.scale.setScalar(sz); });
    lm.size = Math.min(16, 0.7 + tmp.length() / 700);
  } };
}
