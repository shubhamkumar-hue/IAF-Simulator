# Himalayan Scramble

A browser air-combat simulator: one sector (Ladakh), one base (Leh), one complete sortie from take-off to landing.

```
npm start          # serves http://localhost:8080
npm test           # simulation checks, no browser needed
node tests/run.mjs flight    # one group: core flight weapons sensors landing sortie replay
```

There is nothing to install or build. Both commands need Node 20 or later.

## Sorties and aircraft

- **Missions from history** (default): real IAF operations over Ladakh. Kargil 1999, Operation Safed Sagar, in the Batalik sector: the first strikes on Jubar and Kukarthang, hunting the MANPADS teams, the Mirage 2000 strike on the Muntho Dhalo logistics base, and a what-if escort with PAF F-16s across the LOC. Plus the 2020 LAC patrol at Galwan, where you must turn the J-11s back without firing. Crossing the LOC or LAC fails the mission, as the real orders said.
- **Scramble from base** (Start option, default): the klaxon sounds and you watch the pilot, in flight suit, G-suit, life vest and helmet with visor and oxygen mask, run from the ORP readiness hut to the jet and climb the ladder (Enter skips it). Then you fly it: **Enter** starts the engine, **W** brings the throttle up, **B** releases the brakes. Nothing moves until you do. **Tab** skips straight to engine at idle. Choose *Start in the air* to skip the ground part.
- **Airfields**: Leh, Thoise (Nubra valley) and Nyoma (eastern Ladakh, nearest the LAC). Pick one with the Base option; forward runways are laid along the valley floor from the elevation data, and the tower calls use the right field and runway numbers.
- **Skip the transit**: after take-off, **Tab** or the ⏩ button jumps the flight to the edge of the target area.
- **Ground attack**: bunkers, sangars, supply camps, ammunition dumps, gun positions and command posts, defended by AAA guns and MANPADS that shoot back. The Strike loadout carries Paveway II laser-guided bombs and Kh-29 class air-to-ground missiles: X picks the weapon, T the target, the HUD shows range against maximum release range, and the targeting pod (6) lases the target. Destroyed sites burn and smoke.
- **Real place names**: valleys, passes, towns, peaks and the Kargil-war ridges are labelled in the 3D world, on the tactical map, and in the line at the top of the screen. The terrain is real elevation data, so the valleys are where the names say.
- **Operation Snow Leopard** (default): six fast missions back to back, each starting in the air within about 30 km of the enemy. You are rearmed and repositioned between them. The missions: hot intercept of JF-17s at the LOC; a drone swarm heading for Thoise (two hits fail it); kill the PAF Erieye AWACS before it runs home; save Netra from J-10Cs; an Indus patrol that turns into an ambush; then the PLAAF ace squadron, Dragon flight. Random surprises on the way: pop-up groups on your six, extra raids, or Tiger flight (two Rafales) arriving to help.
- **Endless air defence**: non-stop waves from any direction, bigger and sharper each time. Every third wave adds drones, every fifth is Dragon flight. You are rearmed between waves, and your best wave count is kept.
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

- History missions follow the real events in outline. Target layouts, MANPADS and gun positions are illustrative, the Kargil feature positions are approximate, and the missions fly from Leh (in 1999 the strikes came from Srinagar, Avantipur and Adampur).
- The LOC and LAC lines are coarse traces from public maps, for the game picture only. They are not authoritative boundaries.
- Aircraft and missile performance is tuned from public ballpark figures for believable behaviour. It is not manufacturer data.
- The commit line on the map is a game device. It does not represent any boundary.
- Aircraft and the airfield are original models made by eye, not from drawings; serial numbers are invented. Town buildings and trees are procedural, placed using the satellite image.

## Sources

- Elevation: Terrain Tiles on AWS (Mapzen/Tilezen), from SRTM, GMTED2010 and ETOPO1. `tools/bake_terrain.py` rebuilds the heightmaps.
- Ground imagery: Sentinel-2 cloudless 2016, https://s2maps.eu by EOX IT Services GmbH (contains modified Copernicus Sentinel data 2016), licensed CC BY 4.0. Stitched by `tools/bake_imagery.mjs`, then cloud-cleaned, de-shaded and colour-graded by `tools/grade_imagery.mjs` into `data/*_alb.jpg`.
- Three.js, MIT licence, in `vendor/`.

See `docs/ARCHITECTURE.md` for the stack proposal, module map and expansion order.
