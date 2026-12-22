/** Sector definitions. The runway slope and position come from the elevation data itself. */
export const SECTORS = {
  ladakh: {
    name: 'Ladakh', terrain: 'data/terrain.json',
    base: {
      name: 'Leh', tacan: 'LEH', x: 0, z: 0, heading: 70, length: 2752, width: 46,
      elevLow: 3225, elevHigh: 3307,          // threshold 07, threshold 25
      landing: '07', takeoff: '25',
      // Terrain blocks a straight-in final, so guidance is an offset leg and a dogleg.
      approach: { glide: 4.5, offsetCourse: 93, turnDist: 2000, aim: 300, length: 24000 },
    },
    cap: { x: 38000, z: 2000, alt: 9000 },              // patrol station
    line: 72000,                                        // notional commit line, metres east; not a border
    awacs: { x: -45000, z: 25000, alt: 9100 },
    wind: { from: 250, speed: 5 },
  },
};
