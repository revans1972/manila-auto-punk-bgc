# Credits (assets and tools)

Map data (c) OpenStreetMap contributors, ODbL - https://www.openstreetmap.org/copyright (shown on screen in the game, in the MENU About line and on the big map).

## Everything else (card perf2, 30 Dec 2026)
| What | Source | Licence / wording |
|---|---|---|
| Streets, buildings, parks (`data/city.js`, `data/*.js`) | OpenStreetMap, pulled from Overpass 27 Dec 2026 | (c) OpenStreetMap contributors, Open Database Licence (ODbL) 1.0 - https://www.openstreetmap.org/copyright . The files are a derived database: building heights that OSM does not have were added by `build_city.py`. The derived data is in `game/data/` and is served with the game |
| Elevation (`data/elevation.js`) | AWS Open Data "Terrain Tiles" (Terrarium format, zoom 14, tile 13701/7522), https://registry.opendata.aws/terrain-tiles/ . For this place the heights come from SRTM | Terrain tiles contain 3DEP, SRTM and GMTED2010 content courtesy of the U.S. Geological Survey, and ETOPO1 content courtesy of the U.S. National Oceanic and Atmospheric Administration (credit wording from https://github.com/tilezen/joerd/blob/master/docs/attribution.md). Public-domain data, credit requested |
| three.js r170 (`vendor/three.module.min.js`, `vendor/jsm/*`) | https://threejs.org , npm package `three@0.170.0` | MIT, (c) 2010-2024 three.js authors. Full licence text: `vendor/LICENSE`. Five `jsm` files differ only in their import path; `LuminosityHighPassShader.js` carries three marked `// Manila:` lines. `RoomEnvironment.js` says it is based on google/model-viewer (Apache-2.0, text in `docs/licences/Apache-2.0.txt`) |
| Building facade pictures (`tex/*.jpg`, 23 + 23 light maps) | made by us on 28 Dec 2026 with the FLUX.1 [schnell] image model (Black Forest Labs) run locally, then cropped by `tools/prep_tex.py`. No photograph, no outside picture is used | FLUX.1 [schnell] is released under Apache-2.0. Licence text copied to `docs/licences/Apache-2.0.txt` (source of the model file: https://huggingface.co/Comfy-Org/flux1-schnell ). The output pictures are ours |
| Vehicles, street kit, props (`models/*.glb`) | Blender scripts of ours (`manila-game-examples/blender/*.py`, Blender 5.3), flat colours, no texture files | ours. Original designs, no real make or badge |
| People (`models/people/*.glb`) | see the People section below | ours, built on MPFB CC0 base assets |
| Sounds | synthesised in the browser (WebAudio, `src/audio.js`); no audio file ships | ours |
| Fonts | the phone's own sans-serif; no font file ships | - |


## People (card t_caeb792c, 29 Dec 2026)
| What | Name | Source | Licence |
|---|---|---|---|
| Human maker (Blender add-on) | MPFB 2.0.18 (MakePeople For Blender), by Joel Palmius / MakeHuman Community | https://extensions.blender.org/add-ons/mpfb/ , https://github.com/makehumancommunity/mpfb2 | add-on code GPL-3.0-or-later; output is ours |
| Base body mesh, body targets (age / weight / height / gender / proportions), rigs ("game_engine"), UV layout | MPFB bundled core assets | https://github.com/makehumancommunity/mpfb2/blob/master/LICENSE.md (section C) | CC0 1.0 (public domain); statement: https://static.makehumancommunity.org/mpfb/faq/can_i_sell_models.html |
| Skin, face, clothes, hair, walk / idle / wave / sit animations | made by us in `tools/people/build_people.py` (no asset pack used) | - | ours |

No MPFB asset pack (skins / clothes / hair / Moveset Free) was downloaded or used: the clothes are body-mesh shells and the hair is a head-mesh shell, built in the script, so nothing needs an external licence.
The built models are in `game/models/people/` (`pN.glb` skinned ~3.4k triangles with clips; `pN-lo.glb` ~0.9k triangles, same bones).

To rebuild: `"C:/Program Files/Blender Foundation/Blender 5.3/blender.exe" -b -P tools/people/build_people.py -- game/models/people`
(then delete the `*.blend`, `*_atlas.png`, `*_facepaint.png` it also writes), pictures: `py -3.12 tools/people/shoot.py <glb> <prefix>`.
