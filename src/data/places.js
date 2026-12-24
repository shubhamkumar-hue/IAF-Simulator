/**
 * Real place names of Ladakh on the game terrain. The terrain itself is real elevation data, so these valleys, passes
 * and ridges are where the names say. Positions are from public maps, converted to sector metres (+x east, +z south,
 * Leh runway at the origin, about 34.136 N 77.547 E). The Kargil-war features in the Batalik sector are approximate.
 * kind: town, base (airfield), valley, pass, river, lake, glacier, peak, ridge, sector.
 */
const LAT0 = 34.1359, LON0 = 77.5465, KX = 92100, KZ = 110950;
export const xz = (lat, lon) => ({ x: Math.round((lon - LON0) * KX), z: Math.round(-(lat - LAT0) * KZ) });

const RAW = [
  ['Leh', 'town', 34.164, 77.585], ['Thoise', 'base', 34.652, 77.376], ['Diskit', 'town', 34.551, 77.552], ['Hunder', 'town', 34.583, 77.477], ['Turtuk', 'town', 34.847, 76.826],
  ['Khalsar', 'town', 34.515, 77.684], ['Panamik', 'town', 34.787, 77.532], ['Sasoma', 'town', 34.866, 77.479], ['Nimmu', 'town', 34.192, 77.340], ['Basgo', 'town', 34.219, 77.276],
  ['Alchi', 'town', 34.224, 77.175], ['Khaltse', 'town', 34.326, 76.882], ['Lamayuru', 'town', 34.283, 76.774], ['Hemis', 'town', 33.912, 77.703], ['Thiksey', 'town', 34.056, 77.667],
  ['Karu', 'town', 33.902, 77.806], ['Upshi', 'town', 33.830, 77.814], ['Chushul', 'town', 33.597, 78.650], ['Tangtse', 'town', 34.021, 78.169], ['Durbuk', 'town', 34.083, 78.124],
  ['Shyok', 'town', 34.186, 78.170], ['Batalik', 'town', 34.660, 76.340], ['Dah', 'town', 34.600, 76.540], ['Hanu', 'town', 34.567, 76.570],
  ['Indus valley', 'valley', 34.120, 77.150], ['Indus valley', 'valley', 33.960, 77.760], ['Indus valley', 'valley', 34.450, 76.560], ['Nubra valley', 'valley', 34.680, 77.560],
  ['Shyok valley', 'valley', 34.720, 77.150], ['Shyok valley', 'valley', 34.300, 78.020], ['Galwan valley', 'valley', 34.740, 78.150], ['Markha valley', 'valley', 33.850, 77.420],
  ['Zanskar gorge', 'valley', 33.990, 77.120], ['Chang Chenmo', 'valley', 34.300, 78.650], ['Wari La valley', 'valley', 34.300, 77.850],
  ['Khardung La', 'pass', 34.278, 77.604], ['Chang La', 'pass', 34.047, 77.931], ['Wari La', 'pass', 34.270, 77.940], ['Digar La', 'pass', 34.330, 77.760], ['Tanglang La', 'pass', 33.505, 77.770],
  ['Sasser La', 'pass', 35.060, 77.800], ['Fotu La', 'pass', 34.240, 76.690], ['Kongka La approach', 'pass', 34.350, 78.700],
  ['Pangong Tso', 'lake', 33.760, 78.690], ['Siachen glacier', 'glacier', 35.230, 77.220], ['Rimo glacier', 'glacier', 35.350, 77.500],
  ['Stok Kangri', 'peak', 33.983, 77.460], ['Saser Kangri', 'peak', 34.867, 77.752], ['Saltoro ridge', 'ridge', 35.250, 76.950], ['Ladakh range', 'ridge', 34.420, 77.200],
  ['Batalik sector', 'sector', 34.625, 76.455], ['Kukarthang ridge', 'ridge', 34.690, 76.300], ['Jubar heights', 'ridge', 34.675, 76.395], ['Muntho Dhalo', 'ridge', 34.705, 76.430], ['Khalubar', 'ridge', 34.700, 76.350],
  ['Galwan', 'sector', 34.760, 78.220], ['Depsang approach', 'sector', 35.150, 78.050],
];
export const PLACES = RAW.map(([name, kind, lat, lon]) => ({ name, kind, lat, lon, ...xz(lat, lon) }));

/** The best short description of where a point is: the nearest valley or sector, and the nearest town or feature. */
export function regionAt(p) {
  let area = null, ad = 1e9, spot = null, sd = 1e9;
  for (const q of PLACES) {
    const d = Math.hypot(q.x - p.x, q.z - p.z);
    if ((q.kind === 'valley' || q.kind === 'sector' || q.kind === 'glacier' || q.kind === 'lake') && d < ad) { ad = d; area = q; }
    else if (q.kind !== 'valley' && d < sd) { sd = d; spot = q; }
  }
  return { area: ad < 30000 ? area.name : null, spot: sd < 15000 ? spot.name : null, spotDist: sd };
}
