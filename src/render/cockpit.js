import * as THREE from '../core/three.js';

const std = (c, o) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.8, metalness: 0.05, side: THREE.DoubleSide, ...o });
const V = (x, y, z) => new THREE.Vector3(x, y, z);

/** Small tiling height and grain textures, drawn once: cast paint, woven fabric. */
function grain(kind, n = 128) {
  const c = document.createElement('canvas'); c.width = c.height = n; const g = c.getContext('2d'), d = g.createImageData(n, n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const k = (y * n + x) * 4, r = Math.random(), v = kind === 'cloth' ? 120 + 60 * Math.sin(x * Math.PI / 2) * Math.sin(y * Math.PI / 2) + r * 60 : 150 + (r - 0.5) * 90; d.data[k] = d.data[k + 1] = d.data[k + 2] = v; d.data[k + 3] = 255; }
  g.putImageData(d, 0, 0); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; return t;
}
/** Printed panel: paint wear, Dzus fasteners, engraved captions. Returns colour and backlight textures. */
function printed(w, h, blocks, base = '#4d5458') {
  const mk = bg => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.fillStyle = bg; g.fillRect(0, 0, w, h); g.textAlign = 'center'; g.textBaseline = 'middle'; return [c, g]; }, [c, g] = mk(base), [e, q] = mk('#000');
  for (let i = 0; i < w * h / 500; i++) { g.fillStyle = `rgba(${Math.random() < 0.5 ? '15,18,20' : '190,195,195'},${Math.random() * 0.05})`; g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 14, 1 + Math.random() * 2); }
  for (const b of blocks) {
    const [x, y, bw, bh, title, items = [], cols = 3] = b; g.fillStyle = '#2b3033'; g.fillRect(x, y, bw, bh); g.strokeStyle = 'rgba(0,0,0,.75)'; g.lineWidth = 3; g.strokeRect(x, y, bw, bh); g.strokeStyle = 'rgba(210,215,215,.22)'; g.lineWidth = 1.2; g.strokeRect(x + 3, y + 3, bw - 6, bh - 6);
    for (const [sx, sy] of [[11, 11], [bw - 11, 11], [11, bh - 11], [bw - 11, bh - 11]]) { g.fillStyle = '#878d8e'; g.beginPath(); g.arc(x + sx, y + sy, 5, 0, 7); g.fill(); g.strokeStyle = '#25292b'; g.lineWidth = 1.6; g.beginPath(); g.moveTo(x + sx - 3.5, y + sy - 2.5); g.lineTo(x + sx + 3.5, y + sy + 2.5); g.stroke(); }
    const print = (s, px, py, f) => { for (const [k, col] of [[g, '#dfe4e0'], [q, '#9fe0b0']]) { k.font = `${f}px "B612 Mono", Consolas, monospace`; k.fillStyle = col; k.fillText(s, px, py); } };
    if (title) print(title, x + bw / 2, y + 15, 15);
    items.forEach((s, i) => { const px = x + bw * ((i % cols) + 0.5) / cols, rows = Math.ceil(items.length / cols), py = y + 24 + (bh - 30) * (Math.floor(i / cols) + 0.5) / rows; g.fillStyle = '#17191a'; g.beginPath(); g.arc(px, py + 7, 12, 0, 7); g.fill(); print(s, px, py - 14, 11); });
  }
  return [c, e].map((x, i) => { const t = new THREE.CanvasTexture(x); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; });
}
/** Box with rounded edges along its depth. */
function rbox(w, h, d, r = 0.008) {
  const s = new THREE.Shape(), x = w / 2 - 0.002, y = h / 2 - 0.002; r = Math.min(r, x * 0.9, y * 0.9); s.moveTo(-x + r, -y); s.lineTo(x - r, -y); s.quadraticCurveTo(x, -y, x, -y + r); s.lineTo(x, y - r); s.quadraticCurveTo(x, y, x - r, y); s.lineTo(-x + r, y); s.quadraticCurveTo(-x, y, -x, y - r); s.lineTo(-x, -y + r); s.quadraticCurveTo(-x, -y, -x + r, -y);
  return new THREE.ExtrudeGeometry(s, { depth: Math.max(d - 0.004, 0.001), bevelEnabled: true, bevelSize: 0.002, bevelThickness: 0.002, bevelSegments: 2, curveSegments: 5 }).translate(0, 0, -d / 2 + 0.002);
}
/** Sweep a flat closed profile [[across, outward], ...] along a curve; `out(p)` gives the outward direction. */
function sweep(pts, prof, out) {
  const p = [], id = [], n = prof.length, T = V(0, 0, 0), O = V(0, 0, 0), B = V(0, 0, 0);
  pts.forEach((c, i) => { T.copy(pts[Math.min(i + 1, pts.length - 1)]).sub(pts[Math.max(i - 1, 0)]).normalize(); O.copy(out(c)); O.addScaledVector(T, -O.dot(T)).normalize(); B.crossVectors(T, O); for (const [a, b] of prof) p.push(c.x + B.x * a + O.x * b, c.y + B.y * a + O.y * b, c.z + B.z * a + O.z * b); });
  for (let i = 0; i < pts.length - 1; i++) for (let j = 0; j < n; j++) { const a = i * n + j, b = i * n + (j + 1) % n; id.push(a, b, a + n, b, b + n, a + n); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(id); g.computeVertexNormals(); return g;
}
/** Push a smooth limb into cloth folds: tight across, long along, deeper towards the joints. */
function folds(g, k = 0.004) {
  g.computeBoundingBox(); const p = g.attributes.position, n = g.attributes.normal, h = g.boundingBox.max.y;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), a = Math.atan2(z, x), e = 0.5 + 0.9 * Math.abs(y / h), d = (Math.sin(y * 150 + Math.sin(a * 2) * 2.4) * 0.5 + Math.sin(y * 83 - a * 3) * 0.6 + Math.sin(a * 5 + y * 31) * 0.4) * k * e; p.setXYZ(i, x + n.getX(i) * d, y + n.getY(i) * d * 0.3, z + n.getZ(i) * d); }
  g.computeVertexNormals(); return g;
}
const limb = (r, l) => folds(new THREE.CylinderGeometry(r, r * 0.94, l, 40, 60, false));
/** Join geometries into one, so the whole cockpit is a handful of draw calls. */
function join(list) {
  const P = [], N = [], U = []; for (let g of list) { if (g.index) g = g.toNonIndexed(); const c = g.attributes.position.count; P.push(g.attributes.position.array); N.push(g.attributes.normal.array); U.push(g.attributes.uv?.array ?? new Float32Array(c * 2)); }
  const cat = (a, s) => { const o = new Float32Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return new THREE.BufferAttribute(o, s); };
  const g = new THREE.BufferGeometry(); g.setAttribute('position', cat(P, 3)); g.setAttribute('normal', cat(N, 3)); g.setAttribute('uv', cat(U, 2)); return g;
}

/** Cockpit interior in body axes with the pilot's eye at the origin, drawn in its own pass after the world. */
export class Cockpit {
  constructor(pages) {
    this.scene = new THREE.Scene(); this.cam = new THREE.PerspectiveCamera(60, 1, 0.02, 10); const s = this.scene;
    // the sun throws the canopy frame's shadow across the panel as the jet turns
    this.sun = new THREE.DirectionalLight(0xffffff, 3); this.sun.castShadow = true; this.sun.shadow.mapSize.set(1024, 1024); { const c = this.sun.shadow.camera; c.left = c.bottom = -1.25; c.right = c.top = 1.25; c.near = 0.1; c.far = 6; } this.sun.shadow.bias = -0.0008; this.sun.shadow.normalBias = 0.004; this.sun.shadow.radius = 2; this.sun.target.position.set(0, -0.3, -0.45); s.add(this.sun, this.sun.target);
    this.fill = new THREE.HemisphereLight(0xc9ccca, 0x6a5e50, 1.1); s.add(this.fill); this.glow = new THREE.PointLight(0x7fe0b0, 0, 1.2, 1.6); this.glow.position.set(0, -0.3, 0.05); s.add(this.glow);
    const cast = grain('cast'), cloth = grain('cloth'), rep = (t, k) => { const c = t.clone(); c.repeat.set(k, k); c.needsUpdate = true; return c; };
    const M = {
      black: std(0x26292b, { bumpMap: rep(cast, 6), bumpScale: 0.35, roughness: 0.72 }), grey: std(0x59626a, { bumpMap: rep(cast, 6), bumpScale: 0.3, roughness: 0.62 }), frame: std(0x4c555b, { bumpMap: rep(cast, 5), bumpScale: 0.25, roughness: 0.55, metalness: 0.2 }),
      hood: std(0x202325, { bumpMap: rep(cloth, 14), bumpScale: 0.8, roughness: 1 }), trim: std(0x8d9698, { metalness: 0.75, roughness: 0.38 }), key: std(0x34393c, { roughness: 0.6 }), rubber: std(0x121416, { roughness: 0.95 }), floor: std(0x191c1e, { roughness: 1 }),
      suit: std(0x5d5e48, { bumpMap: rep(cloth, 18), bumpScale: 0.9, roughness: 1 }), glove: std(0x3f4234, { bumpMap: rep(cloth, 9), bumpScale: 0.6, roughness: 0.92 }), leather: std(0x8c8263, { roughness: 0.75 }), red: std(0xb3341f, { roughness: 0.5 }), yellow: std(0xd9a719, { roughness: 0.6 }), seat: std(0x3a4034, { roughness: 1 }),
    };
    const bins = new Map(), put = (m, g, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => { g.applyMatrix4(new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), V(1, 1, 1))); (bins.get(m) ?? bins.set(m, []).get(m)).push(g); return g; };
    const mesh = (g, m, parent = s, shadow = true) => { const x = new THREE.Mesh(g, m); x.castShadow = x.receiveShadow = shadow; parent.add(x); return x; };

    // glareshield: a swept, crowned hood in anti-glare fabric with a stitched lip
    const sh = new THREE.Shape(); sh.moveTo(-0.52, -0.27); sh.bezierCurveTo(-0.46, -0.215, -0.3, -0.178, 0, -0.17); sh.bezierCurveTo(0.3, -0.178, 0.46, -0.215, 0.52, -0.27); sh.lineTo(0.52, -0.285); sh.bezierCurveTo(0.3, -0.215, -0.3, -0.215, -0.52, -0.285);
    put(M.hood, new THREE.ExtrudeGeometry(sh, { depth: 0.46, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.012, bevelSegments: 4, curveSegments: 32 }), 0, 0, -1.215);

    // main panel, printed, on its own tilted plane
    const pnl = new THREE.Group(); pnl.position.set(0, -0.5, -0.77); pnl.rotation.x = -0.36; s.add(pnl);
    const [pc, pe] = printed(1024, 512, [[330, 398, 364, 104, 'STANDBY', ['ATT', 'ALT', 'ASI', 'VSI', 'HDG', 'CLK'], 6], [150, 398, 168, 104, 'HYD', ['1', '2'], 2], [706, 398, 168, 104, 'ELEC', ['A', 'B'], 2], [14, 60, 120, 210, 'LDG GEAR'], [14, 290, 120, 200, 'BRAKE', ['PARK', 'NORM', 'ANTI-SKID', 'OFF'], 2], [890, 60, 120, 210, 'WARN'], [890, 290, 120, 200, 'ENGINE', ['START', 'BATT', 'GEN', 'FUEL'], 2]]);
    this.lit = [new THREE.MeshStandardMaterial({ map: pc, emissiveMap: pe, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.75, metalness: 0.05 })];
    mesh(new THREE.PlaneGeometry(1.02, 0.5), this.lit[0], pnl).position.z = 0.0155; put(M.black, rbox(1.02, 0.5, 0.028), 0, -0.5, -0.77, -0.36);

    // three displays driven by live canvases, each in a cast bezel with soft keys
    this.screens = [['stores', -0.275, -0.425, -0.735, 0.2, 0.22], ['radar', 0, -0.43, -0.752, 0.28, 0], ['defence', 0.275, -0.425, -0.735, 0.2, -0.22]].map(([k, x, y, z, w, ry]) => {
      const f = new THREE.Group(); f.position.set(x, y, z); f.rotation.set(-0.42, ry, 0); s.add(f); f.updateMatrix(); const on = (m, g, px, py, pz) => { g.translate(px, py, pz).applyMatrix4(f.matrix); (bins.get(m) ?? bins.set(m, []).get(m)).push(g); };
      const o = w / 2 + 0.024, i = w / 2 + 0.001, fr = new THREE.Shape(); fr.moveTo(-o, -o); fr.lineTo(o, -o); fr.lineTo(o, o); fr.lineTo(-o, o); fr.lineTo(-o, -o); const hole = new THREE.Path(); hole.moveTo(-i, -i); hole.lineTo(-i, i); hole.lineTo(i, i); hole.lineTo(i, -i); hole.lineTo(-i, -i); fr.holes.push(hole);
      on(M.key, new THREE.ExtrudeGeometry(fr, { depth: 0.02, bevelEnabled: true, bevelSize: 0.0025, bevelThickness: 0.003, bevelSegments: 3 }), 0, 0, -0.004);
      const t = new THREE.CanvasTexture(pages.canvas[k]); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
      // the glass over the display picks up a little of the sky
      const p = mesh(new THREE.PlaneGeometry(w, w), new THREE.MeshPhysicalMaterial({ color: 0x050706, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 1, roughness: 0.22, metalness: 0, clearcoat: 0.5, clearcoatRoughness: 0.12, envMapIntensity: 0.5 }), f); p.position.z = 0.006; p.castShadow = false; (this.glass ??= []).push(p.material);
      for (let n = 0; n < 5; n++) for (const e of [-1, 1]) { on(M.rubber, rbox(0.012, 0.015, 0.007, 0.003), e * (w / 2 + 0.013), (n - 2) * w * 0.18, 0.021); on(M.rubber, rbox(0.015, 0.012, 0.007, 0.003), (n - 2) * w * 0.18, e * (w / 2 + 0.013), 0.021); }
      for (const [a, b] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) on(M.trim, new THREE.CylinderGeometry(0.0055, 0.0065, 0.012, 14).rotateX(Math.PI / 2), a * (w / 2 + 0.014), b * (w / 2 + 0.014), 0.024);
      return t;
    });

    // HUD: projector housing, up-front keypad, and a combiner held by slim arms
    put(M.black, rbox(0.17, 0.05, 0.17), 0, -0.17, -0.68); put(M.black, rbox(0.235, 0.022, 0.085), 0, -0.139, -0.625); put(M.trim, new THREE.CylinderGeometry(0.052, 0.056, 0.006, 40), 0, -0.126, -0.625);
    const [kc, ke] = printed(512, 180, [[4, 4, 504, 172, 'UFC', ['COM1', '1', '2', '3', 'NAV', 'COM2', '4', '5', '6', 'AP'], 5]]); this.lit.push(new THREE.MeshStandardMaterial({ map: kc, emissiveMap: ke, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.7 }));
    const ufc = mesh(new THREE.PlaneGeometry(0.17, 0.05), this.lit[1]); ufc.position.set(0, -0.1702, -0.5945); put(M.rubber, rbox(0.178, 0.058, 0.02), 0, -0.17, -0.606);
    for (const e of [-1, 1]) { put(M.black, rbox(0.007, 0.2, 0.02, 0.003), e * 0.122, -0.035, -0.6, -0.22, 0, e * -0.02); put(M.black, rbox(0.012, 0.05, 0.05), e * 0.12, -0.125, -0.612); }
    const glass = mesh(new THREE.PlaneGeometry(0.238, 0.195), new THREE.MeshPhysicalMaterial({ color: 0xbfe8d4, transparent: true, opacity: 0.05, roughness: 0.03, side: THREE.DoubleSide, depthWrite: false, envMapIntensity: 1.2 }), s, false); glass.position.set(0, -0.026, -0.6); glass.rotation.x = -0.22; glass.renderOrder = 3;

    // canopy bow: a flat riveted frame, not a tube, with a rubber seal inside it
    const arch = (w, h, y0, z0, lean, a0 = -0.12) => Array.from({ length: 61 }, (_, i) => { const a = a0 + (Math.PI - 2 * a0) * i / 60, y = Math.sin(a) * h; return V(Math.cos(a) * w, y0 + y, z0 + y * lean); }), out = c => V(c.x, c.y + 0.12, 0);
    const bow = arch(0.555, 0.555, -0.2, -0.78, 0.34); put(M.frame, sweep(bow, [[-0.021, 0], [-0.019, 0.005], [0.019, 0.005], [0.021, 0], [0.019, -0.009], [-0.019, -0.009]], out)); put(M.rubber, sweep(bow, [[-0.027, 0.004], [-0.021, 0.008], [-0.021, -0.004], [-0.027, -0.002]], out));
    for (let i = 3; i < 60; i += 3) { const c = bow[i], o = out(c).normalize(); for (const k of [-0.012, 0.012]) put(M.trim, new THREE.SphereGeometry(0.0026, 6, 4), c.x - o.x * 0.009, c.y - o.y * 0.009, c.z + k); }
    // three mirrors on the bow
    for (const [x, y, z, ry] of [[0, 0.315, -0.55, 0], [-0.27, 0.235, -0.57, 0.35], [0.27, 0.235, -0.57, -0.35]]) { put(M.black, rbox(0.115, 0.048, 0.016, 0.014), x, y, z, 0.18, ry); const m = mesh(rbox(0.103, 0.037, 0.004, 0.011), std(0xdfe8ee, { metalness: 1, roughness: 0.03, envMapIntensity: 1.3 })); m.position.set(x, y, z + 0.0085); m.rotation.set(0.18, ry, 0); }

    // canopy rails, side walls and consoles
    const [cc, ce] = printed(512, 1024, [[20, 20, 472, 220, 'RADIO', ['V/UHF', 'IFF', 'CRYPTO', 'VOL', 'SQL', 'MODE'], 3], [20, 256, 472, 180, 'LIGHTING', ['PANEL', 'DISPLAY', 'FORM', 'NAV'], 4], [20, 452, 472, 240, 'ECS / OXYGEN', ['TEMP', 'FLOW', '100%', 'SUPPLY', 'TEST', 'DEFOG'], 3], [20, 708, 472, 290, 'SYSTEMS', ['HYD 1', 'HYD 2', 'FCS', 'INS', 'MAWS', 'CMDS', 'ECM', 'RWR'], 4]]);
    this.lit.push(new THREE.MeshStandardMaterial({ map: cc, emissiveMap: ce, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.78 }));
    for (const e of [-1, 1]) {
      const rail = Array.from({ length: 12 }, (_, i) => V(e * (0.535 + i * 0.004), -0.262 + i * 0.002, -0.86 + i * 0.17)); put(M.frame, sweep(rail, [[-0.03, 0.012], [-0.022, 0.024], [0.022, 0.024], [0.03, 0.012], [0.03, -0.03], [-0.03, -0.03]], () => V(0, 1, 0)));
      for (let i = 0; i < 9; i++) put(M.trim, new THREE.CylinderGeometry(0.005, 0.005, 0.003, 10), e * (0.537 + i * 0.004), -0.236, -0.8 + i * 0.13);
      put(M.black, new THREE.BoxGeometry(0.03, 0.78, 2.0), e * 0.565, -0.66, 0.02); put(M.black, new THREE.BoxGeometry(0.14, 0.5, 0.02), e * 0.545, -0.55, -0.79); put(M.grey, rbox(0.23, 0.06, 0.8), e * 0.43, -0.462, 0.0);
      const top = mesh(new THREE.PlaneGeometry(0.2, 0.62).rotateX(-Math.PI / 2), this.lit[2]); top.position.set(e * 0.435, -0.4305, 0.03); top.castShadow = false;
      put(M.black, rbox(0.16, 0.06, 0.02), e * 0.475, -0.35, -0.66, -0.3, e * -0.35);
      for (let i = 0; i < 12; i++) { const x = e * 0.435 + ((i % 4) - 1.5) * 0.044, z = -0.2 + Math.floor(i / 4) * 0.19; if (i % 3) { put(M.trim, new THREE.CylinderGeometry(0.0022, 0.003, 0.022, 8), x, -0.42, z, 0.3 * (i % 2 ? 1 : -1)); } else { put(M.rubber, new THREE.CylinderGeometry(0.011, 0.013, 0.016, 18), x, -0.422, z); put(M.trim, new THREE.BoxGeometry(0.002, 0.003, 0.01), x, -0.413, z - 0.004); } }
      put(M.seat, new THREE.CapsuleGeometry(0.045, 0.3, 6, 14), e * 0.2, -0.38, 0.3, 0.12);                                                                   // seat bolster
      // pilot's legs in a G-suit, with a checklist strapped to the right knee
      put(M.suit, limb(0.084, 0.52), e * 0.135, -0.665, -0.2, 1.38, 0, e * -0.05); put(M.suit, limb(0.066, 0.42), e * 0.15, -0.8, -0.5, 0.42);
      put(M.suit, new THREE.SphereGeometry(0.086, 28, 20), e * 0.146, -0.622, -0.455); put(M.rubber, new THREE.TorusGeometry(0.086, 0.006, 6, 24), e * 0.135, -0.65, -0.3, 0.1);
      put(M.black, rbox(0.1, 0.17, 0.02), e * 0.14, -0.87, -0.76, -0.55);
    }
    put(M.leather, rbox(0.1, 0.15, 0.006), 0.135, -0.572, -0.26, -1.42); put(M.yellow, new THREE.TorusGeometry(0.03, 0.006, 8, 24), 0, -0.6, -0.02, 0.3);
    put(M.floor, new THREE.BoxGeometry(1.1, 0.02, 2), 0, -0.98, 0); put(M.floor, new THREE.BoxGeometry(1.1, 0.7, 0.02), 0, -0.72, -0.92); put(M.seat, rbox(0.42, 0.75, 0.12), 0, -0.2, 0.42); put(M.grey, rbox(0.22, 0.36, 0.2), 0, -0.86, -0.66, -0.25);

    // side stick (right) and throttle (left), each with a gloved hand
    const hand = (g, e) => { const f = []; const cap = (r, l, x, y, z, rx, ry, rz) => f.push(new THREE.CapsuleGeometry(r, l, 5, 12).applyMatrix4(new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), V(1, 1, 1)))); for (let i = 0; i < 4; i++) cap(0.0105 - i * 0.0006, 0.034, -e * 0.004, 0.092 - i * 0.021, -0.026, 0, 0, Math.PI / 2 + e * 0.12); cap(0.011, 0.036, -e * 0.026, 0.108, 0.002, 1.1, 0, e * 0.4); cap(0.026, 0.04, e * 0.024, 0.062, 0.012, 0.25, 0, e * 0.1); cap(0.03, 0.05, e * 0.03, 0.03, 0.06, 1.1, 0, 0); mesh(join(f), M.glove, g); mesh(limb(0.041, 0.42).applyMatrix4(new THREE.Matrix4().compose(V(e * 0.035, 0.052, 0.27), new THREE.Quaternion().setFromEuler(new THREE.Euler(1.36, 0, 0)), V(1, 1, 1))), M.suit, g); };
    this.stick = new THREE.Group(); this.stick.position.set(0.4, -0.42, -0.2); mesh(new THREE.CapsuleGeometry(0.018, 0.09, 6, 16), M.rubber, this.stick).position.y = 0.07; mesh(rbox(0.042, 0.034, 0.05, 0.01), M.rubber, this.stick).position.set(0, 0.132, -0.004); { const b = mesh(new THREE.SphereGeometry(0.0065, 12, 8), M.red, this.stick); b.position.set(-0.01, 0.151, -0.004); } mesh(new THREE.CylinderGeometry(0.026, 0.04, 0.03, 20), M.rubber, this.stick); hand(this.stick, 1); s.add(this.stick);
    this.thr = new THREE.Group(); this.thr.position.set(-0.4, -0.41, -0.18); mesh(rbox(0.05, 0.075, 0.06, 0.014), M.rubber, this.thr).position.y = 0.06; mesh(new THREE.BoxGeometry(0.014, 0.05, 0.03), M.trim, this.thr).position.y = 0.012; hand(this.thr, -1); s.add(this.thr); put(M.rubber, new THREE.BoxGeometry(0.02, 0.004, 0.3), -0.4, -0.429, -0.2);

    // lamps and the gear lever, laid out on the main panel's own plane
    const lamp = (x, y, w, h, col) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: 0x0c0d0d })); m.position.set(x, y, 0.0225); m.userData.on = new THREE.Color(col).multiplyScalar(2.2); m.userData.off = new THREE.Color(0x141616); pnl.add(m); mesh(rbox(w + 0.009, h + 0.009, 0.006, 0.003), M.rubber, pnl).position.set(x, y, 0.0185); return m; };
    this.lamps = { gear: [lamp(-0.455, 0.06, 0.016, 0.016, 0x22ff55), lamp(-0.475, 0.03, 0.016, 0.016, 0x22ff55), lamp(-0.435, 0.03, 0.016, 0.016, 0x22ff55)], transit: lamp(-0.455, 0.1, 0.03, 0.012, 0xff3322),
      caution: lamp(-0.455, 0.2, 0.05, 0.022, 0xffb000), launch: lamp(0.455, 0.2, 0.05, 0.022, 0xff2010), ab: lamp(0.455, 0.15, 0.05, 0.016, 0xff8a1a), lock: lamp(0.455, 0.105, 0.05, 0.016, 0x40e0ff) };
    this.gearLever = new THREE.Group(); this.gearLever.position.set(-0.455, -0.07, 0.02); mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.07, 10), M.trim, this.gearLever).position.y = 0.035; mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.012, 24).rotateZ(Math.PI / 2), std(0xe4e4de), this.gearLever).position.y = 0.072; pnl.add(this.gearLever);
    mesh(new THREE.BoxGeometry(0.012, 0.1, 0.004), M.rubber, pnl).position.set(-0.455, -0.04, 0.018);
    this.pedals = [-1, 1].map(e => { const p = mesh(rbox(0.09, 0.14, 0.02), M.trim); p.position.set(e * 0.14, -0.86, -0.75); p.rotation.x = -0.6; return p; });
    for (const [m, l] of bins) mesh(join(l), m);

    // acrylic canopy: faint sky reflection towards the edges, and micro-scratches that ring the sun
    this.canopy = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.BackSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, uniforms: { sun: { value: V(0, 1, 0) }, col: { value: V(1, 1, 1) }, sky: { value: V(0.3, 0.45, 0.6) } },
      vertexShader: `varying vec3 vP, vN; void main(){ vP = position; vN = normal; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `uniform vec3 sun, col, sky; varying vec3 vP, vN; float h(vec2 p){ return fract(sin(dot(p, vec2(12.99, 78.23))) * 43758.5); }
        void main(){ vec3 d = normalize(vP), n = normalize(vN); float f = pow(1.0 - abs(dot(d, n)), 4.0), mu = max(dot(d, sun), 0.0);
          vec3 s = normalize(cross(d, sun) + 1e-4), t = cross(s, d); vec2 a = vec2(atan(d.x, -d.z), asin(clamp(d.y, -1.0, 1.0))) * 150.0, c = floor(a); float r = h(c) * 6.283; vec2 dir = vec2(cos(r), sin(r)), q = fract(a) - 0.5; float w = fwidth(a.x) + 0.02;
          float len = 0.18 + 0.3 * h(c + 7.0), line = (1.0 - smoothstep(0.0, w * 0.9, abs(dot(q, dir)))) * step(abs(dot(q, dir.yx * vec2(-1.0, 1.0))), len) * step(0.62, h(c + 3.0));
          float aim = abs(dot(normalize(dir), normalize(vec2(dot(sun, vec3(1.0, 0.0, 0.0)) - d.x, sun.y - d.y) + 1e-4)));                         // a scratch only glints when it lies across the light
          vec3 k = sky * f * 0.35 + col * (line * pow(aim, 6.0) * pow(mu, 30.0) * 0.08 + pow(mu, 40.0) * 0.035); gl_FragColor = vec4(k, f * 0.12);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }` });
    const shell = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24, 0, Math.PI * 2, 0, Math.PI * 0.62).scale(0.62, 0.52, 1.7), this.canopy); shell.position.set(0, -0.1, 0.1); shell.renderOrder = 5; s.add(shell);
  }
  /** `st`: gear, gearDown, caution, ab, launch (missile inbound), lock. `env`: power of the sun, fresh = the displays were redrawn. */
  update(head, fov, aspect, sunBody, sunCol, ctl, st = {}, t = 0, env = {}) {
    this.cam.fov = fov; this.cam.aspect = aspect; this.cam.quaternion.copy(head); this.cam.updateProjectionMatrix(); const pw = env.power ?? 3.3, day = Math.min(1, pw / 3), night = pw < 1.5 ? 1 : 0;
    this.sun.position.copy(sunBody).multiplyScalar(3).add(this.sun.target.position); this.sun.color.setRGB(...sunCol); this.sun.intensity = pw * 1.05; this.fill.intensity = night ? 0.1 : 2.3; this.glow.intensity = night * 0.035;
    this.canopy.uniforms.sun.value.copy(sunBody); this.canopy.uniforms.col.value.fromArray(sunCol).multiplyScalar(day * (night ? 0.2 : 1)); this.canopy.uniforms.sky.value.set(0.32, 0.45, 0.6).multiplyScalar(night ? 0.03 : 1);
    for (const m of this.lit) m.emissiveIntensity = night * 0.55; for (const m of this.glass) m.emissiveIntensity = night ? 0.7 : 1.5;
    this.stick.rotation.set(ctl.pitch * 0.22, 0, -ctl.roll * 0.22); this.thr.position.z = -0.1 - ctl.throttle * 0.16; if (env.fresh !== false) for (const x of this.screens) x.needsUpdate = true;
    const L = this.lamps, on = (m, v) => m.material.color.copy(v ? m.userData.on : m.userData.off), blink = Math.floor(t * 4) % 2 === 0;
    for (const m of L.gear) on(m, (st.gear ?? 1) > 0.98); on(L.transit, (st.gear ?? 1) > 0.02 && (st.gear ?? 1) < 0.98); on(L.caution, st.caution && blink); on(L.launch, st.launch && Math.floor(t * 8) % 2 === 0); on(L.ab, (st.ab ?? 0) > 0.3); on(L.lock, st.lock);
    this.gearLever.rotation.x = st.gearDown === false ? -0.55 : 0.45; this.pedals[0].position.z = -0.75 + (ctl.yaw ?? 0) * 0.04; this.pedals[1].position.z = -0.75 - (ctl.yaw ?? 0) * 0.04;
  }
}
