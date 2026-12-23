# Himalayan Scramble

A browser air-combat simulator: one sector (Ladakh), one base (Leh), one complete sortie from take-off to landing.

```
npm start          # serves http://localhost:8080
npm test           # simulation checks, no browser needed
node tests/run.mjs flight    # one group: core flight weapons sensors landing sortie replay
```

There is nothing to install or build. `npm start` needs Python 3, `npm test` needs Node 20 or later.

## Sorties and aircraft

- Scramble, On patrol, Landing practice, Free flight.
- **LOC alert**: air-raid sirens at Leh, scramble, then waves of PAF JF-17s and F-16s from beyond the LOC. They are declared hostile when they cross it. Land when the sector is clear.
- **VVIP escort**: fly close escort beside Air India One, the VVIP Boeing 777, westbound along the LOC towards Srinagar. PAF JF-17s and F-16s come across the LOC to ambush it. If it is shot down, the sortie fails; staying within 3 km scores extra.
- **Dogfight**: start close to PLAAF J-10Cs and J-11s with weapons free. The classic sorties from the east face J-11s.
- **Borders on the radar**: the LOC and LAC are drawn as dashed red lines on the radar MFD (with range in NM) and on the tactical map, ticked on the far side.
- **Explosions and guns**: a flash and fireball, then a shock shell, fragment sparks and burning debris on falling arcs. A kill adds secondary bursts and leaves a rising smoke column. Cannon rounds show muzzle flash, glowing tracers and hit sparks.
- Aircraft: Tejas Mk1A, Rafale, Su-30MKI, Mirage 2000I. Light: morning, midday, last light, night.
- Weapons: *Unlimited, fire at will* (default) or *Realistic* stores and rules of engagement.
- Radio: hold the keys in Controls, or press `Q` and speak (“two, engage”, “cover me”, “rejoin”, “status”, “picture”); needs Chrome or Edge and the microphone.

## Flying

Press `U` for the autopilot. It follows the cue through climb, intercept and landing, and hands back as soon as you move the stick.
The full key list is under Controls in the menu. `]` and `[` change time speed.

## What is approximate

- The LOC and LAC lines are coarse traces from public maps, for the game picture only. They are not authoritative boundaries.
- Aircraft and missile performance is tuned from public ballpark figures for believable behaviour. It is not manufacturer data.
- The commit line on the map is a game device. It does not represent any boundary.
- Aircraft and the airfield are simplified original models. Town buildings and vegetation are procedural.

## Sources

- Elevation: Terrain Tiles on AWS (Mapzen/Tilezen), from SRTM, GMTED2010 and ETOPO1. `tools/bake_terrain.py` rebuilds the heightmaps.
- Three.js, MIT licence, in `vendor/`.

See `docs/ARCHITECTURE.md` for the stack proposal, module map and expansion order.
