import { NM, FT, KT, DEG, clamp, pad3, bearing } from '../core/math.js';
import { WEAPONS } from '../data/weapons.js';
import { BORDERS, nearestOn } from '../data/borders.js';

const S = 512, C = { g: '#6dffb0', dim: '#2f8f66', w: '#e9f4ef', a: '#ffb347', r: '#ff5a4a', b: '#6fc3ff', bg: '#05100d' };
const F = (n, b = '') => `${b} ${n}px "B612 Mono", Menlo, Consolas, monospace`;
/** The three head-down displays. Each page is a plain canvas, reused by the 3D cockpit and the external-view overlay. */
export class MfdPages {
  constructor() { this.canvas = {}; this.ctx = {}; for (const k of ['stores', 'radar', 'defence']) { const c = document.createElement('canvas'); c.width = c.height = S; this.canvas[k] = c; this.ctx[k] = c.getContext('2d', { willReadFrequently: true });   /* kept in memory: reading a GPU canvas back for the cockpit halves the frame rate */ } this.t = 0; }
  update(w, dt) { this.t -= dt; if (this.t > 0) return false; this.t = 0.07; this.radar(w); this.stores(w); this.defence(w); return true; }
  begin(k) { const g = this.ctx[k]; g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = C.bg; g.fillRect(0, 0, S, S); g.textBaseline = 'middle'; g.textAlign = 'left'; g.lineWidth = 2; g.setLineDash([]); return g; }
  text(g, s, x, y, c = C.g, n = 20, al = 'left', b = '') { g.fillStyle = c; g.font = F(n, b); g.textAlign = al; g.fillText(s, x, y); }

  radar(w) {
    const g = this.begin('radar'), fm = w.fm, sx = w.sensors, cx = 256, cy = 350, R = 290, k = R / (sx.rangeNm * NM);
    g.strokeStyle = C.dim; g.lineWidth = 1.5; for (const f of [0.25, 0.5, 0.75, 1]) { g.beginPath(); g.arc(cx, cy, R * f, 0, 7); g.stroke(); }
    if (sx.radarOn) { const s = Math.sin(sx.sweep * 2.6) * 60 * DEG; g.fillStyle = 'rgba(80,255,170,.06)'; g.beginPath(); g.moveTo(cx, cy); g.arc(cx, cy, R, -Math.PI / 2 - 62 * DEG, -Math.PI / 2 + 62 * DEG); g.fill(); g.strokeStyle = 'rgba(110,255,180,.6)'; g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.sin(s) * R, cy - Math.cos(s) * R); g.stroke(); }
    // compass rose
    for (let a = 0; a < 360; a += 30) { const r = (a - fm.heading) * DEG, x = Math.sin(r), y = -Math.cos(r); this.text(g, a % 90 ? String(a / 10).padStart(2, '0') : 'NESW'[a / 90], cx + x * (R * 0.75 + 14), cy + y * (R * 0.75 + 14), a % 90 ? C.dim : C.g, 17, 'center'); }
    const at = p => { const dx = p.x - fm.pos.x, dz = p.z - fm.pos.z, d = Math.hypot(dx, dz) * k, r = (bearing(fm.pos, p) - fm.heading) * DEG; return [cx + Math.sin(r) * d, cy - Math.cos(r) * d]; };
    // LOC and LAC (approximate) from the moving map: dashed red, with ticks on the far side
    g.save(); g.beginPath(); g.arc(cx, cy, R, 0, 7); g.clip(); g.strokeStyle = 'rgba(255,90,74,.9)'; g.lineWidth = 2.5;
    for (const b of Object.values(BORDERS)) {
      g.setLineDash([12, 7]); g.beginPath(); b.pts.forEach(([x, z], i) => { const [px, py] = at({ x, z }); i ? g.lineTo(px, py) : g.moveTo(px, py); }); g.stroke(); g.setLineDash([]);
      g.lineWidth = 1.5; g.beginPath(); const step = Math.max(3000, 26 / k);
      for (let i = 0; i < b.pts.length - 1; i++) { const [ax, az] = b.pts[i], [bx, bz] = b.pts[i + 1], L = Math.hypot(bx - ax, bz - az); for (let d = step / 2; d < L; d += step) { const p = { x: ax + (bx - ax) * d / L, z: az + (bz - az) * d / L }, n = nearestOn(b, p), [x0, y0] = at(p), [x1, y1] = at({ x: p.x + n.nx * 9 / k, z: p.z + n.nz * 9 / k }); g.moveTo(x0, y0); g.lineTo(x1, y1); } }
      g.stroke(); g.lineWidth = 2.5;
      const n = nearestOn(b, fm.pos); if (n.d < sx.rangeNm * NM * 0.95) { const [lx, ly] = at(n); this.text(g, `${b.name} ${Math.round(n.d / NM)}`, lx + 8, ly - 12, C.r, 17, 'left', 'bold'); }
    }
    g.restore();
    const st = w.mission?.steer; if (st?.label) { const [x, y] = at(st.pos); g.strokeStyle = C.b; g.setLineDash([6, 6]); g.beginPath(); g.moveTo(cx, cy); g.lineTo(x, y); g.stroke(); g.setLineDash([]); g.strokeRect(x - 6, y - 6, 12, 12); }
    { const [x, y] = at(w.hf.base); g.strokeStyle = C.b; g.beginPath(); g.arc(x, y, 8, 0, 7); g.moveTo(x - 13, y); g.lineTo(x + 13, y); g.stroke(); this.text(g, w.hf.base.tacan, x + 14, y + 14, C.b, 15); }
    for (const t of sx.tracks.values()) {
      const [x, y] = at(t.pos), col = t.iff === 'friend' ? C.b : t.iff === 'hostile' ? C.r : C.a, h = (Math.atan2(t.vel.x, -t.vel.z) / DEG - fm.heading) * DEG;
      g.strokeStyle = col; g.fillStyle = col; g.lineWidth = 2.5; g.beginPath();
      if (t.iff === 'friend') g.arc(x, y, 8, 0, 7); else if (t.iff === 'hostile') { g.moveTo(x, y - 11); g.lineTo(x + 10, y + 7); g.lineTo(x - 10, y + 7); g.closePath(); } else g.rect(x - 8, y - 8, 16, 16);
      t.own ? g.fill() : g.stroke(); g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.sin(h) * 26, y - Math.cos(h) * 26); g.stroke();
      this.text(g, Math.round(t.pos.y / FT / 1000), x + 14, y - 12, col, 16); if (t.type && t.type !== 'UNKNOWN' && t.ent?.T?.short) this.text(g, t.ent.T.short, x + 14, y + 8, col, 14);
      if (t.id === sx.sel) { g.strokeStyle = C.w; g.beginPath(); g.arc(x, y, 18, 0, 7); g.stroke(); }
    }
    g.fillStyle = C.w; g.beginPath(); g.moveTo(cx, cy - 12); g.lineTo(cx + 8, cy + 9); g.lineTo(cx - 8, cy + 9); g.fill();
    g.fillStyle = 'rgba(5,16,13,.85)'; g.fillRect(0, 0, S, 58); g.fillRect(0, 446, S, 66);
    this.text(g, !sx.radarOn ? 'RDR OFF' : fm.damage.radar < 0.4 ? 'RDR FAIL' : sx.stt ? 'STT' : 'TWS', 14, 20, C.w, 22, 'left', 'bold'); this.text(g, sx.rangeNm + ' NM', 498, 20, C.w, 22, 'right'); this.text(g, sx.linkUp ? 'LINK NETRA' : 'LINK MASKED', 14, 44, sx.linkUp ? C.b : C.a, 16);
    const t = sx.target;
    if (t) { const r = t.pos.distanceTo(fm.pos), cl = -(t.vel.clone().sub(fm.vel).dot(t.pos.clone().sub(fm.pos)) / r); this.text(g, `${t.iff.toUpperCase()}  ${t.type}`, 14, 466, t.iff === 'hostile' ? C.r : C.a, 19); this.text(g, `BRG ${pad3(bearing(fm.pos, t.pos))}  RNG ${(r / NM).toFixed(1)}  ALT ${(t.pos.y / FT / 1000).toFixed(1)}  VC ${Math.round(cl / KT)}`, 14, 492, C.w, 18); this.text(g, [t.own && 'RDR', t.link && 'DL'].filter(Boolean).join('+'), 498, 466, C.g, 18, 'right'); }
    else this.text(g, `${sx.tracks.size} TRACKS   T: SELECT`, 14, 480, C.dim, 18);
  }
  stores(w) {
    const g = this.begin('stores'), f = w.fm; this.text(g, 'STORES', 14, 22, C.w, 22, 'left', 'bold'); this.text(g, w.roe === 'free' ? 'WPN FREE' : 'WPN HOLD', 498, 22, w.roe === 'free' ? C.r : C.a, 20, 'right');
    // planform
    g.strokeStyle = C.dim; g.lineWidth = 2; g.beginPath(); for (const [i, p] of [[0, -120], [13, -80], [16, -44], [42, -34], [18, -26], [24, -10], [96, 62], [96, 82], [24, 88], [14, 112]].entries()) i ? g.lineTo(256 + p[0], 160 + p[1]) : g.moveTo(256, 160 + p[1]); g.stroke(); g.beginPath(); for (const [i, p] of [[0, -120], [13, -80], [16, -44], [42, -34], [18, -26], [24, -10], [96, 62], [96, 82], [24, 88], [14, 112]].entries()) i ? g.lineTo(256 - p[0], 160 + p[1]) : g.moveTo(256, 160 + p[1]); g.stroke();
    const row = (k, n, tot, y) => { const on = w.weapon === k, c = on ? C.w : n ? C.g : C.dim; if (on) { g.fillStyle = 'rgba(109,255,176,.16)'; g.fillRect(8, y - 17, 236, 34); } this.text(g, k === 'gun' ? 'GUN 30' : WEAPONS[k].name, 16, y, c, 22, 'left', on ? 'bold' : ''); this.text(g, tot ? `${n}/${tot}` : n, 236, y, c, 22, 'right'); };
    const ks = [f.arms.bvr, f.arms.wvr, 'lgb', 'agm'].filter(k => f.full[k]); ks.forEach((k, i) => row(k, f.stores[k] ?? 0, f.full[k], 296 - Math.max(0, ks.length - 2) * 34 + i * 34)); row('gun', w.gunRounds, 0, 376);
    this.text(g, `CHAFF ${w.cm.chaff}`, 16, 420, w.cm.chaff < 8 ? C.a : C.g, 20); this.text(g, `FLARE ${w.cm.flare}`, 16, 448, w.cm.flare < 8 ? C.a : C.g, 20); this.text(g, f.tanks ? `TANKS ${Math.round(f.tankFuel)}` : 'TANKS NONE', 16, 480, f.tanks ? C.g : C.dim, 20);
    // engines and fuel
    const bar = (x, v, l, c) => { g.strokeStyle = C.dim; g.strokeRect(x, 296, 30, 150); g.fillStyle = c; g.fillRect(x + 2, 444 - 146 * clamp(v), 26, 146 * clamp(v)); this.text(g, l, x + 15, 464, C.w, 15, 'center'); };
    const th = f.damage; bar(280, f.rpm * th.engineL, 'L', th.engineL < 0.6 ? C.r : C.g); bar(320, f.rpm * th.engineR, 'R', th.engineR < 0.6 ? C.r : C.g); bar(360, f.ab, 'AB', C.a);
    bar(432, f.fuelTotal / f.fuelMax, 'FUEL', f.fuelTotal < w.warnings.bingo ? C.a : C.b); g.strokeStyle = C.a; g.beginPath(); const by = 444 - 146 * w.warnings.bingo / f.fuelMax; g.moveTo(424, by); g.lineTo(470, by); g.stroke();
    this.text(g, Math.round(f.fuelTotal) + ' KG', 500, 488, C.w, 20, 'right'); this.text(g, Math.round((f.fuelFlow ?? 0) * 60) + ' KG/MIN', 280, 488, C.dim, 16);
  }
  defence(w) {
    const g = this.begin('defence'), sx = w.sensors, cx = 256, cy = 200, R = 160; this.text(g, 'RWR / MAWS', 14, 22, C.w, 22, 'left', 'bold');
    g.strokeStyle = C.dim; for (const f of [0.33, 0.66, 1]) { g.beginPath(); g.arc(cx, cy, R * f, 0, 7); g.stroke(); } for (let a = 0; a < 360; a += 30) { const s = Math.sin(a * DEG), c = -Math.cos(a * DEG); g.beginPath(); g.moveTo(cx + s * R, cy + c * R); g.lineTo(cx + s * (R - 9), cy + c * (R - 9)); g.stroke(); }
    const bl = Math.floor(w.time * 6) % 2;
    for (const e of sx.rwr) { const r = R * (e.level === 3 ? 0.4 : e.level === 2 ? 0.62 : 0.88), x = cx + Math.sin(e.brg * DEG) * r, y = cy - Math.cos(e.brg * DEG) * r, c = e.level === 3 ? C.r : e.level === 2 ? C.a : C.g; if (e.level === 3 && bl) continue; this.text(g, e.label, x, y, c, 26, 'center', 'bold'); g.strokeStyle = c; g.lineWidth = 2.5; if (e.level > 1) { g.beginPath(); g.arc(x, y, 19, 0, 7); g.stroke(); } }
    for (const m of sx.maws) { const a = m.brg * DEG; g.strokeStyle = C.r; g.lineWidth = 5; g.beginPath(); g.arc(cx, cy, R + 10, a - Math.PI / 2 - 0.16, a - Math.PI / 2 + 0.16); g.stroke(); this.text(g, m.tti.toFixed(0) + 's', cx + Math.sin(a) * (R + 32), cy - Math.cos(a) * (R + 32), C.r, 20, 'center', 'bold'); }
    g.fillStyle = C.w; g.beginPath(); g.moveTo(cx, cy - 11); g.lineTo(cx + 7, cy + 8); g.lineTo(cx - 7, cy + 8); g.fill();
    const on = Object.entries(w.warnings.on); this.text(g, 'CAUTIONS', 14, 402, C.dim, 16); if (!on.length) this.text(g, 'ALL SYSTEMS NORMAL', 14, 430, C.g, 20);
    on.slice(0, 6).forEach(([k, l], i) => { const x = 14 + (i % 2) * 246, y = 428 + Math.floor(i / 2) * 32; g.fillStyle = l === 'warning' ? C.r : C.a; g.fillRect(x, y - 14, 236, 28); this.text(g, k, x + 118, y + 1, '#111', 19, 'center', 'bold'); });
  }
}
