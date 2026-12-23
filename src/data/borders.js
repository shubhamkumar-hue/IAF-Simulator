/**
 * Approximate Line of Control (Kargil to NJ9842 and north along the Saltoro ridge) and Line of Actual Control
 * (Depsang to Demchok) in sector metres: +x east, +z south, Leh runway at the origin.
 * Traced coarsely from public maps for the game picture only; not an authoritative boundary.
 * `away` is a point on the far side, used to tell which side of the line something is on.
 */
export const BORDERS = {
  loc: { name: 'LOC', label: 'LOC (approx.)', pts: [[-147000, -53700], [-110200, -64800], [-85300, -73700], [-70600, -82600], [-50300, -98100], [-56800, -140000]], away: [-150000, -125000] },
  lac: { name: 'LAC', label: 'LAC (approx.)', pts: [[46400, -138000], [62900, -69200], [101600, -34800], [118000, 39000], [118700, 74000]], away: [150000, -60000] },
};

function raw(b, px, pz) {
  let best = null;
  for (let i = 0; i < b.pts.length - 1; i++) {
    const [ax, az] = b.pts[i], [bx, bz] = b.pts[i + 1], dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz)));
    const x = ax + dx * t, z = az + dz * t, d = Math.hypot(px - x, pz - z); if (!best || d < best.d) best = { x, z, d, dx, dz };
  }
  return best;
}
/** Which way the left-hand normal of the polyline faces: +1 if towards `away`. */
const orient = b => b._o ??= (r => Math.sign(-r.dz * (b.away[0] - r.x) + r.dx * (b.away[1] - r.z)) || 1)(raw(b, ...b.away));

/** Nearest point on a polyline to p {x, z}: position, distance, and the unit normal pointing to the far side. */
export function nearestOn(b, p) {
  const r = raw(b, p.x, p.z), L = Math.hypot(r.dx, r.dz), o = orient(b);
  return { x: r.x, z: r.z, d: r.d, nx: -r.dz / L * o, nz: r.dx / L * o };
}
/** Signed distance from the line: positive on the far side, negative on our side. */
export function beyond(b, p) { const n = nearestOn(b, p); return Math.sign((p.x - n.x) * n.nx + (p.z - n.z) * n.nz) * n.d || 0; }
