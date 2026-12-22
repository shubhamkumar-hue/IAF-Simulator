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
- **LOC alert**: air-raid sirens at Leh, scramble, then waves of hostiles from the north-west; land when the sector is clear.
- **VVIP escort**: protect the transport Rajhans One through an ambush. If it is shot down, the sortie fails.
- **Dogfight**: start close to the bandits with weapons free.
- Aircraft: Tejas Mk1A, Rafale, Su-30MKI, Mirage 2000I. Light: morning, midday, last light, night.
- Weapons: *Unlimited, fire at will* (default) or *Realistic* stores and rules of engagement.
- Radio: hold the keys in Controls, or press `Q` and speak (“two, engage”, “cover me”, “rejoin”, “status”, “picture”); needs Chrome or Edge and the microphone.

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
