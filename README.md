# Himalayan Scramble

A browser air-combat simulator: one sector (Ladakh), one base (Leh), one complete sortie from take-off to landing.

```
npm start          # serves http://localhost:8080
npm test           # simulation checks, no browser needed
node tests/run.mjs flight    # one group: core flight weapons sensors landing sortie replay
```

There is nothing to install or build. `npm start` needs Python 3, `npm test` needs Node 20 or later.

## Flying

Press `U` for the autopilot. It follows the cue through climb, intercept and landing, and hands back as soon as you move the stick.
The full key list is under Controls in the menu. `]` and `[` change time speed.

## What is approximate

- Aircraft and missile performance is tuned from public ballpark figures for believable behaviour. It is not manufacturer data.
- The commit line on the map is a game device. It does not represent any boundary.
- Aircraft and the airfield are simplified original models. Town buildings and vegetation are procedural.

## Sources

- Elevation: Terrain Tiles on AWS (Mapzen/Tilezen), from SRTM, GMTED2010 and ETOPO1. `tools/bake_terrain.py` rebuilds the heightmaps.
- Three.js, MIT licence, in `vendor/`.

See `docs/ARCHITECTURE.md` for the stack proposal, module map and expansion order.
