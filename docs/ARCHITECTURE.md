# Architecture and stack

## Stack proposal

| | Three.js in the browser | Unreal Engine 5 | Godot 4 |
|---|---|---|---|
| Time to a playable slice | Shortest | Longest: editor, assets, builds | Medium |
| Sharing | A link | Multi-gigabyte download | Small download |
| Terrain at sector scale | Custom LOD (done here) | World Partition, Nanite, georeferencing plugins | Custom or add-on |
| Visual ceiling | Good | Highest | Good |
| Automated testing of the simulation | Node, no window needed | Possible, heavier | Possible |
| VR, HOTAS, multiplayer at scale | Limited | Strong | Moderate |

**Recommendation: Three.js for the prototype, then Unreal Engine 5 if you want a standalone product.**
The expensive part to get right is behaviour: flight model, sensors, missiles, controllers and mission flow. That code
is kept free of rendering and browser calls, so it can be tuned here and ported as a tested specification. Godot is the
better second step if a small team and open licensing matter more than visual ceiling.

## Rules that keep it modular

1. `src/core`, `data`, `flight`, `avionics`, `weapons`, `ai`, `comms`, `mission` and `world.js` never touch the DOM or draw. The tests run them in Node.
2. The simulation advances in fixed 120 Hz ticks. Rendering extrapolates between ticks.
3. Modules talk through one event bus (`world.bus`). Radio, audio, effects, scoring and the recorder only listen.
4. Aircraft, weapons and sectors are data. A new one is a table entry plus a model.

## Modules

| Concern | Files |
|---|---|
| Flight model, fly-by-wire, landing gear, pilot G tolerance, autopilot | `src/flight/` |
| Terrain and GIS | `tools/bake_terrain.py`, `src/terrain/` |
| Radar, datalink, RWR, launch zone, landing guidance, warnings | `src/avionics/` |
| HUD, HMD, MFDs, tactical map, input | `src/ui/` |
| Fighter AI, AWACS, tower and wingman radio | `src/ai/`, `src/comms/` |
| Missiles, countermeasures, damage | `src/weapons/`, `src/world.js` |
| Sortie logic, difficulty, scoring | `src/mission/` |
| Replay and telemetry | `src/replay/` |
| Cameras, aircraft, cockpit, sky, effects | `src/render/` |
| Sound and speech | `src/audio/` |

Notes worth knowing:
- The launch-zone cue flies the same equations as the live missile. `tests/run.mjs` checks one against the other.
- The approach to 07 is offset, with a turn at two kilometres, because the modelled ridge blocks a straight-in path.
- Terrain is two heightmaps: 127 m per pixel over 259 km, 32 m per pixel over 32 km around Leh. All of it loads at start. Adding sectors needs tile streaming behind the existing `Heightfield` interface.

## Order of expansion

| Step | Adds | Main work |
|---|---|---|
| 1 | Su-30MKI, Mirage 2000, Jaguar | `AIRFRAMES` entries, models, two-engine asymmetry |
| 2 | Precision strike | Ground targets, targeting-pod designation, glide and cruise weapons, SAM threats |
| 3 | Plains and coastal sectors | Tile streaming, more bases, weather, straight-in ILS |
| 4 | Tankers and refuelling | Tanker orbit, drogue physics, contact envelope |
| 5 | Carrier operations | Moving deck frame, ski-jump, arrestor wire, Rafale M gear loads, deck landing aid |
| 6 | Command mode | Force scheduler, CAP and tanker tasking, radar coverage by sector, take over any jet |

Command mode comes last because it orchestrates everything above it. Today's tactical map is its first piece: one AWACS, one wingman and orders.
