import { NM, FT, KT, DEG, clamp, pad3, bearing } from '../core/math.js';
import { BORDERS } from '../data/borders.js';
import { PLACES } from '../data/places.js';

/** Sector picture: shaded relief from the same elevation data, datalink tracks, coverage, recovery path and orders. */
export class TacMap {
  constructor(canvas, hf) { this.c = canvas; this.hf = hf; this.g = canvas.getContext('2d'); this.k = 1 / 130; this.x = 30000; this.z = 0; this.relief = this.bake(); this.hits = []; }
  bake() {
    const n = 1024, c = document.createElement('canvas'); c.width = c.height = n; const g = c.getContext('2d'), im = g.createImageData(n, n), { h, size, water, mpp } = this.hf.coarse, s = size / n;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const k = Math.min(j * s, size - 2) * size + Math.min(i * s, size - 2), H = h[k], sh = clamp(0.62 + ((H - h[k + 1]) + (H - h[k + size])) / mpp * -0.62, 0.22, 1.15), t = clamp((H - 2800) / 3800), wet = water[k] === 255, mo = wet ? 0 : water[k] / 230, p = (j * n + i) * 4; const a = wet ? [38, 138, 160] : [(150 + 92 * t) * (1 - mo * 0.4), (128 + 112 * t) * (1 + mo * 0.12), (98 + 148 * t) * (1 - mo * 0.45)]; for (let q = 0; q < 3; q++) im.data[p + q] = a[q] * (wet ? 1 : sh); im.data[p + 3] = 255; }
    g.putImageData(im, 0, 0); return c;
  }
  size(w, h, d) { this.w = w; this.h = h; this.c.width = w * d; this.c.height = h * d; this.d = d; }
  pan(dx, dy) { this.x -= dx / this.k; this.z -= dy / this.k; } zoom(d) { this.k = clamp(this.k * (d < 0 ? 1.2 : 0.83), 1 / 400, 1 / 14); }
  P(p) { return [(p.x - this.x) * this.k + this.w / 2, (p.z - this.z) * this.k + this.h / 2]; }
  pick(x, y) { let b = null, d = 26; for (const h of this.hits) { const r = Math.hypot(h.x - x, h.y - y); if (r < d) { d = r; b = h.id; } } return b; }
  draw(w) {
    const g = this.g, k = this.k; g.setTransform(this.d, 0, 0, this.d, 0, 0); g.fillStyle = '#9fb4bd'; g.fillRect(0, 0, this.w, this.h); const H = this.hf.half, [ox, oy] = this.P({ x: this.hf.coarse.ox, z: this.hf.coarse.oz }); g.imageSmoothingEnabled = true; g.drawImage(this.relief, ox, oy, H * 2 * k, H * 2 * k);
    const t = (s, x, y, c, n = 13, al = 'left', b = '600') => { g.font = `${b} ${n}px Saira, sans-serif`; g.textAlign = al; g.textBaseline = 'middle'; g.lineWidth = 3; g.strokeStyle = 'rgba(240,246,248,.85)'; g.strokeText(s, x, y); g.fillStyle = c; g.fillText(s, x, y); };
    const ring = (p, r, c, dash) => { const [x, y] = this.P(p); g.strokeStyle = c; g.lineWidth = 1.6; g.setLineDash(dash ?? []); g.beginPath(); g.arc(x, y, r * k, 0, 7); g.stroke(); g.setLineDash([]); return [x, y]; };
    const ink = '#0d2230', blue = '#0a4f9c', red = '#b8231a', amb = '#a85a00', b = this.hf.base, sec = w.sector;
    // commit line, CAP station, AWACS coverage
    for (const bd of Object.values(BORDERS)) { g.strokeStyle = red; g.lineWidth = 2.6; g.setLineDash([16, 6, 3, 6]); g.beginPath(); bd.pts.forEach(([x, z], i) => { const [px, py] = this.P({ x, z }); i ? g.lineTo(px, py) : g.moveTo(px, py); }); g.stroke(); g.setLineDash([]); const q = bd.pts[2], [px, py] = this.P({ x: q[0], z: q[1] }); t(bd.label, px + 10, py + 2, red, 13); }
    if (!w.mission?.axis?.border) { const m = w.mission, ax = m?.axis, a = ax ? m.at(ax.line, -H) : { x: sec.line, z: -H }, c = ax ? m.at(ax.line, H) : { x: sec.line, z: H }, [x0, y0] = this.P(a), [x1, y1] = this.P(c), mid = this.P(ax ? m.at(ax.line, 0) : { x: sec.line, z: 0 });
      g.strokeStyle = amb; g.lineWidth = 2; g.setLineDash([12, 7]); g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); g.setLineDash([]); t(ax?.label ?? 'Commit line (notional)', mid[0] + 8, mid[1] - 10, amb); }
    { const [x, y] = this.P(sec.cap), r = 9000 * k; g.strokeStyle = blue; g.lineWidth = 2; g.beginPath(); g.ellipse(x, y, r * 0.45, r, 0, 0, 7); g.stroke(); t('CAP', x, y, blue, 13, 'center'); }
    if (w.awacs) { const [x, y] = ring(w.awacs.pos, 110000, 'rgba(10,79,156,.5)', [5, 6]); t('Netra low-level coverage', x, y - 110000 * k + 12, blue, 12, 'center'); }
    // recovery path
    g.strokeStyle = ink; g.lineWidth = 2; g.beginPath(); for (const [i, d] of [[0, 24000], [1, w.ils.legA], [2, 0]]) { const [x, y] = this.P(w.ils.point(d)); i ? g.lineTo(x, y) : g.moveTo(x, y); } g.stroke();
    { const a = this.P(this.hf.runwayPoint(-b.length / 2)), c = this.P(this.hf.runwayPoint(b.length / 2)); g.lineWidth = Math.max(4, 46 * k); g.strokeStyle = '#fff'; g.beginPath(); g.moveTo(...a); g.lineTo(...c); g.stroke(); t(`${b.name}  ${b.landing}/${b.takeoff}`, c[0] + 10, c[1] + 14, ink, 14); }
    // real names: valleys in italics, passes and peaks with a marker, towns with a dot
    for (const q of PLACES) { if (q.kind === 'town' && k < 1 / 260) continue; const [x, y] = this.P(q); if (x < -80 || y < -20 || x > this.w + 80 || y > this.h + 20) continue;
      if (q.kind === 'valley' || q.kind === 'glacier' || q.kind === 'lake') { g.font = `italic 600 ${q.kind === 'valley' ? 14 : 13}px Saira, sans-serif`; g.textAlign = 'center'; g.fillStyle = q.kind === 'valley' ? 'rgba(20,70,90,.85)' : 'rgba(30,80,120,.85)'; g.fillText(q.name.toUpperCase(), x, y); continue; }
      if (q.kind === 'pass' || q.kind === 'peak') { g.fillStyle = '#5b2c0c'; g.beginPath(); g.moveTo(x, y - 6); g.lineTo(x + 5, y + 3); g.lineTo(x - 5, y + 3); g.fill(); t(q.name, x + 8, y, '#5b2c0c', 11.5, 'left', '600'); continue; }
      if (q.kind === 'ridge' || q.kind === 'sector') { t(q.name, x, y, q.kind === 'sector' ? '#8a1a10' : '#4a3a2a', q.kind === 'sector' ? 13 : 11.5, 'center', q.kind === 'sector' ? '700' : '600'); continue; }
      g.fillStyle = ink; g.beginPath(); g.arc(x, y, q.kind === 'base' ? 4 : 2.6, 0, 7); g.fill(); t(q.name, x + 6, y, 'rgba(13,34,48,.85)', q.kind === 'base' ? 12.5 : 11, 'left', q.kind === 'base' ? '700' : '500'); }
    // ground targets from the intelligence picture
    for (const gt of w.ground ?? []) { if (!gt.known) continue; const [x, y] = this.P(gt.pos); g.strokeStyle = gt.alive ? (gt.K.threat ? amb : red) : '#555'; g.lineWidth = 2; if (gt.alive) g.strokeRect(x - 4, y - 4, 8, 8); else { g.beginPath(); g.moveTo(x - 4, y - 4); g.lineTo(x + 4, y + 4); g.moveTo(x + 4, y - 4); g.lineTo(x - 4, y + 4); g.stroke(); } if (gt.id === w.gsel) { g.beginPath(); g.arc(x, y, 11, 0, 7); g.stroke(); } }
    for (const ob of this.hf.bases) { if (ob === b) continue; const a = this.P(this.hf.runwayPoint.call({ base: ob, axis: ob.axis }, -ob.length / 2)), c = this.P(this.hf.runwayPoint.call({ base: ob, axis: ob.axis }, ob.length / 2)); g.lineWidth = Math.max(3, 46 * k); g.strokeStyle = '#fff'; g.beginPath(); g.moveTo(...a); g.lineTo(...c); g.stroke(); t(`${ob.name} ${ob.landing}/${ob.takeoff}`, c[0] + 10, c[1] + 14, ink, 13); }
    const st = w.mission?.steer; const own = this.P(w.fm.pos); if (st?.label) { const [x, y] = this.P(st.pos); g.strokeStyle = blue; g.lineWidth = 1.5; g.setLineDash([4, 5]); g.beginPath(); g.moveTo(...own); g.lineTo(x, y); g.stroke(); g.setLineDash([]); }
    const sym = (x, y, vel, c, kind, r = 9) => { const a = Math.atan2(vel.x, -vel.z), l = vel.length() * 60 * k; g.strokeStyle = c; g.lineWidth = 2; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.sin(a) * l, y - Math.cos(a) * l); g.stroke(); g.fillStyle = c; g.strokeStyle = '#fff'; g.beginPath(); if (kind === 'f') g.arc(x, y, r, 0, 7); else if (kind === 'h') { g.moveTo(x, y - r - 2); g.lineTo(x + r + 2, y + r - 1); g.lineTo(x - r - 2, y + r - 1); g.closePath(); } else g.rect(x - r, y - r, r * 2, r * 2); g.fill(); g.stroke(); };
    this.hits = []; const lab = [own]; for (const q of w.sensors.tracks.values()) { const [x, y] = this.P(q.pos), c = q.iff === 'friend' ? blue : q.iff === 'hostile' ? red : amb; sym(x, y, q.vel, c, q.iff === 'friend' ? 'f' : q.iff === 'hostile' ? 'h' : 'u'); if (q.id === w.sensors.sel) { g.strokeStyle = ink; g.lineWidth = 2.5; g.beginPath(); g.arc(x, y, 18, 0, 7); g.stroke(); } if (q.iff !== 'friend') this.hits.push({ x, y, id: q.id }); if (lab.some(l => Math.hypot(l[0] - x, l[1] - y) < 34)) continue; lab.push([x, y]); t(q.iff === 'friend' ? q.ent.callsign : q.iff === 'hostile' ? 'Hostile' : 'Unknown', x + 16, y - 7, c, 13); t(`${Math.round(q.pos.y / FT / 1000)} thousand ft, ${Math.round(q.vel.length() / KT)} kt`, x + 16, y + 9, ink, 11.5, 'left', '500'); }
    for (const m of w.missiles) if (m.side === 'blue') { const [x, y] = this.P(m.pos); g.fillStyle = blue; g.beginPath(); g.arc(x, y, 3, 0, 7); g.fill(); }
    g.save(); g.translate(...own); g.rotate(w.fm.heading * DEG); g.fillStyle = '#e07a12'; g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.moveTo(0, -15); g.lineTo(10, 11); g.lineTo(0, 6); g.lineTo(-10, 11); g.closePath(); g.fill(); g.stroke(); g.restore(); t('Vajra One', own[0] + 16, own[1], '#8a4300', 13);
    const nice = [5, 10, 20, 40].find(n => n * NM * k > 70) ?? 40; g.strokeStyle = ink; g.lineWidth = 3; const bx = 24, by = this.h - 26; g.beginPath(); g.moveTo(bx, by); g.lineTo(bx + nice * NM * k, by); g.stroke(); t(nice + ' NM', bx, by - 13, ink);
  }
}
