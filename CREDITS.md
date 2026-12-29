# Credits (assets and tools)

Map data (c) OpenStreetMap contributors (shown on screen in the game).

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
