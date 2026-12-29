# game/ - map of the files (read this first)

Everything runs from plain files: no build step, no CDN. `index.html` loads the two data scripts (classic scripts that set `window.BGC`) and then `src/main.js` as an ES module. All modules import three.js from `vendor/three.module.min.js` (`import * as T from '../vendor/three.module.min.js'`). Check with `py -3.12 check/check.py --label <card>`; publish with `py -3.12 publish.py`.

**index.html** - page shell only: styles, HUD text, d-pad / GAS / BRAKE divs, the OSM credit line (keep it), `<meta name="build">` (publish.py stamps it - never edit by hand), and the script tags. New HUD elements go here.

**vendor/three.module.min.js** - three.js r170 (MIT, licence comment at top). Never edit; never add other libraries.

**data/elevation.js** - `window.BGC.elev = {S, N, g}`: a 41x41 grid of ground heights in metres, 60 m apart, centred on BGC. Used only through `ground(x, y)` in world.js.

**data/city.js** - `window.BGC.city = {B, R, P}`: B = buildings `{p: footprint [[x,y]...], h: height m, est: true if height was guessed, id: OSM way id, t: building type, l: levels when tagged}`, R = roads `{t: OSM highway type, p: [[x,y]...]}`, P = park polygons. Units are metres from the map centre, x = east, y = north. In three.js space this becomes (x, height, -y): **world z = -y**. Do not hand-edit; regenerate with `py -3.12 data/build_city.py`. Buildings come from `data/bgc-geom.json` (OpenStreetMap contributors).

### Building height rule (card m03)
Only OSM `height` tags are kept as-is (`est: false`). If a building has no `height` but has `building:levels`, height = `levels * 3.2 m`. Otherwise the height is estimated deterministically from the OSM way id seed, the footprint area, and the building type:
- tower types (`apartments`, `hotel`, `office`, `commercial`, `government`, `civic`): big footprint (>1200 m²) 80-220 m, mid (400-1200 m²) 30-80 m, small (<400 m²) 6-20 m.
- mid types (`retail`, `yes`, `construction`, `residential`): big (>1500 m²) 40-90 m, mid (500-1500 m²) 18-50 m, small (<500 m²) 6-20 m.
- others (`house`, `roof`, etc.): larger 12-25 m, smaller 4-12 m.
Tall towers (>=60 m) also get a setback top and one of three roof features: a mast with a red blinking light, a plant room box, or a glowing crown line. Geometry is merged per material so draw calls stay within budget.

### Road widths and lane paint (card m04)
Carriageway widths are set by OSM class, then grown if the tagged `lanes` value would make a lane narrower than a 2.6 m jeepney. Base widths:
- motorway / trunk / primary: 14 m
- secondary: 11 m
- tertiary: 10 m
- residential / unclassified / living_street: 8 m
- service / footway / path / steps / pedestrian: 4 m
If `lanes` is tagged, width = max(base, lanes × 2.9 m) so every lane is at least 2.9 m wide.
Lane paint respects `oneway=yes` (no centre line) and `lanes` where tagged; otherwise width ≥ 11 m is treated as 4 lanes and narrower carriageways as 2 lanes. Dashed white lane lines sit between lanes, solid white lines mark the edges, and a yellow centre line splits two-way traffic. Stop lines and zebra crossings are painted on the arms of every junction (a node shared by 3+ road segments). Kerbs are raised geometry along the road edge with a slight emissive lift so they read after dark.

**src/world.js** - everything static: `ground(x,y)` height lookup, `buildWorld(scene)` which calls one `addXxx(scene)` per feature (addGround, addParks, addRoads, addPavements, addBuildings), plus `hitsBuilding(x,y)` collision and `findSpawn()`. **To add a world feature** (street lamps, lane paint, signs, trees): write `function addLamps(scene) {...}` in world.js (or a new `src/lamps.js` exporting it), loop over `D.R` / `D.B`, merge many small shapes into few meshes (draw-call budget is 400, triangles 400,000), and call it from `buildWorld`. Lights/sky/fog live in main.js.

**src/car.js** - the player: `st` (x, y, a heading, v speed - check.py reads it), `jeepney(color, accent)` model builder (reused by traffic), `createCar`, and `step(dt, keys)` driving physics + speedometer. New vehicle models or handling changes go here.

**src/traffic.js** - other vehicles. `createTraffic(scene, spawn)` and `updateTraffic(dt)`; currently two parked rivals. AI cars and pedestrians go here.

**src/controls.js** - `keys` object (up, down, left, right, gas, brake) and `initControls()` wiring touch buttons and keyboard. A new input = add a key name and bind it here.

**src/camera.js** - chase camera: `camera`, `initCamera()`, `updateCamera()` (follow offset, speed-based FOV).

**src/main.js** - entry: creates renderer, scene, sky colour, fog and lights, calls the build/init functions in order, exposes `window.__game = { st, keys, renderer, scene, camera, build }` (the check reads this - keep it), and runs the render loop. New per-frame updates go in `loop()`.

## Time of day (card m02b) - use this, never hard-code night
`src/daycycle.js` owns the 24 h clock: `window.__game.time` (0-24). Default: 12 real minutes per day, starts 17:00. URL: `?t=21.5` pins the hour, `?day=<minutes>` sets the day length.
- `lightsOn()` -> 0..1: 0 at midday, 1 from dusk to night, fading out after sunrise. Use it for anything that glows.
- `registerLight(material, baseIntensity)` -> that material's `emissiveIntensity` = base * lightsOn() every frame (windows, head/tail lights, signs, street lamps). Do NOT set emissive yourself.
- `registerTint(material, baseHex)` -> ground-type materials (road, grass): colour = base * `state.worldShade`, darker at night. Paint uses `registerLight` instead so the white/yellow markings stay readable at dusk.
- `state` (read only): `hour, lights, sunUp, moonUp, sunDir, moonDir, facadeColor, fogColor, worldShade`. `onTick(fn)` runs fn(state) every frame. `setHour(h)` jumps the clock.
- Palettes: `src/palette/{night,sunrise,day,sunset,dusk}.js`, same export names (sky colours, fog, light, facade, `lights`); blended by keyframes in `daycycle.js` (KEYS). Add a new blended value = add the name to every palette file + FIELDS_C/FIELDS_N.
- `src/sky.js` draws dome, stars, sun and moon discs. No real lights or shadows (fps ~32): blend colours and material values only.
- Check any look at hours 06, 12, 18, 19.5 and 23 (`?t=6`, ...): `py -3.12 check/shots_m02b.py` writes the strip.

## Photo buildings, neon, spawn (card photo)
- `tex/` - photo facades + night light maps made by `tools/prep_tex.py` from our own GPU stills (`<name>.jpg`, `<name>_light.jpg`); `tex/index.js` = `window.BGC.tex` list `{name, kind: office|condo|mid|old|shop, wm, hm}` = metres one tile covers. Re-run the tool to change crops (table `CROPS`; rejected stills + reasons in `REJECT`).
- `src/photo.js` - one MeshStandardMaterial per texture (map = photo, emissiveMap = light map via `registerLight`), mirrored repeat, tinted by the hour.
- `src/buildings.js` - every footprint = shop-row podium (5.5 m) + photo facade (UVs in real metres), tall >= 40 m office/condo, 14-40 m mid, below old; setback top >= 60 m; plain roofs; roof glow lines on some towers. Merged per texture (~21 materials).
- `src/signs.js` - neon boards + blades from the lists `BOARD_NAMES` / `BLADE_NAMES` (fictional names, canvas atlas, some flicker). Add a name = add a line.
- `src/geom.js` - `mulberry32`, `mergeGeometries`, `Bucket` (raw quads). `facades.js` (code-drawn windows) is gone.
- `world.js`: `trimBuildings()` shrinks/drops footprints closer than 3 m to a street edge; `roadDist(x,y)`; `findSpawn()` = middle of the widest long straight primary/secondary road, >= 150 m clear ahead.
- Shots: `check/shots_photo.py` (day/night, drive/high), `check/shots_close.py`, `check/shots_sign.py`; `check.py --query "?t=21.5"` pins the hour.

## Damage, garages and credits (card t_0b025d97)
- **damage.js** - visible damage. Wreck engine: keeps original vertices + a hit list, dents the sheet metal (vertex push) and paints scuffs/dents per pixel (onBeforeCompile on the cloned paint materials: dark primer, scratches, rust, bent normal). Player stages at 25/50/75/100 %: dents + scuffs, cracked windscreen + one lamp out (the beam too), hanging bumper + grey smoke, black smoke + pull + limp. Sparks on every hit. Traffic you hit gets its own dented copy + flashing hazards (undone when recycled). Numbers: `SETTINGS.damage`.
- **knock.js** - bins, bollards, cones, plant pots, A-frame signs tip over when touched (instanced, per-cell). `registerKnock` / `addKnockSet`.
- **garages.js** - finds free plots beside the slice street and builds two open workshop fronts (sign text from `data/signs.js` kind 'garage'); walls are solid (`world.js` `solids`); drive in and stop -> **workshop.js** (REPAIR / UPGRADES / TIMES; free patch-up to 50 % if you cannot pay).
- **save.js** - the ONLY place that touches localStorage for progress (one versioned JSON blob `manila-save-v1`). **wallet.js** - the only place credits change (earn / spend / buy). Shop rows: `data/shop.js`. UI prefs (control side, mini-map fold, audio mute/horn) still use their own keys.
- **fares.js** - marked stops (yellow bay + gold beam), pick up and drop passengers for a fare. **economy.js** - clean-driving pay. **race.js** pays for finishing. **ui.js** - credits chip, GO TO THE GARAGE banner, +/- pop-ups. **markers.js** - map markers (garages, stops) drawn by map.js.
- All prices and rates: `SETTINGS.credits`; garages: `SETTINGS.garages`.
