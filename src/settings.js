// ---- TRIANGLE BUDGET (m27, 29 Dec 2026; cap 400k) -- measured by check/tri_cat.py, landscape spawn view, high quality ----
// before: 378k land / 359k portrait.  after: 304k land / 274k portrait (draw calls 346 / 293, unchanged; fps 55).
// Cut: game/src/tilecull.js - the four whole-map ground layers are now drawn per 50-200 m tile, only tiles in the camera view
//   (or within 35 m of it) are in the index list. Lossless: check/tc_equiv2.py shows 0 differing pixels over 16 headings.
//   terrain 10 m grid 31.2k -> 6.2k | far ground 12.8k -> 5.2k | pavements+kerbs 27.9k -> ~5k | road paint 21.7k -> ~4k
// Still the top spenders (unchanged): player vehicle+shadow 25.3k, street-kit cells 21.6k+15.3k+10.0k (street kit total ~52k),
//   shadow-casting 22.7k-vert mesh 15.1k, traffic vehicle 9.5k, lot props 8.0k, facade 7.5k. Nothing near the camera was changed.
// Look settings for the Manila BGC slice. All tunable colours, counts and sizes live here
// so the world can be extended later by changing data, not code.
export const SETTINGS = {
  // overhead cables for this district (Rod 28 Dec 22:10: BGC is very clean): 'none' (BGC) | 'few' (Makati) | 'spaghetti' (old Manila, later districts)
  cables: 'none',
  // slice bounds are implicit: spawn street + first junction (~300 m); do not widen the map
  street: {
    lampSpacing: 35,        // metres between street lamps
    lampOffset: 0.9,        // metres from carriageway edge onto pavement
    lampHeight: 7.2,        // pole height (matches geometry)
    poolSize: 10,            // diameter of the soft road decal
    poolOpacity: 0.7, poolWetCut: 0.12,      // max opacity at night
    treeSpacing: 36,        // metres between avenue trees
    parkTreeDensity: 80,    // m² per tree
    parkTreeMin: 4,
    parkTreeMax: 25,
    stopDistance: 12,       // metres from junction centre
    bollardSpacing: 1.4,
    cableMax: 42,           // max pole-to-pole cable length
    cableMin: 6,
  },
  colours: {
    lampMetal: 0x2a2a30,
    lampGlow: 0xffa83c,
    pool: 0xffa24a,
    busStop: 0x8899a6,
    bollard: 0xcc5533,
    bin: 0x445566,
    cable: 0x1a1a1a,
    treeDark: 0x1a4a28,
    treeLight: 0x4a8a3a,
  },
  limits: {
    lamps: 2000,
    pools: 2000,
    trees: 1200,
    stops: 120,
    bollards: 600,
    bins: 200,
  },
  // ---- trees and plants (card m23): four varieties, leaf-card foliage, wind sway; geometry in trees.js ----
  trees: {
    broad:   { bark: 0x6a5a4c, leaf: 0x7fb060, tiers: [[3.2, 2.5, 10, 2.5], [4.2, 2.0, 7, 2.2], [5.1, 1.2, 4, 1.9]] },   // tiers: [height, radius, clumps, clump size]
    palm:    { bark: 0xa08a70, frond: 0x78b84a, nut: 0x9ab040, height: 6.2, lean: 0.7, fronds: 18, frondLength: 3.3, frondWidth: 1.6 },
    slim:    { bark: 0x7a6a58, leaf: 0x9ac05a, height: 6.4, radius: 0.85, clumps: 9, size: 1.3 },
    planter: { concrete: 0xa09a90, soil: 0x2a2018, leaf: 0x86b860, height: 1.15, spread: 0.42, clumps: 10, size: 0.95 },
    banana:  { stem: 0xa8b070, leaf: 0x80b050, leaves: 8, leafLength: 2.9, leafWidth: 0.85 },   // m51
    boug:    { concrete: 0xa09a90, steel: 0x2c3a30, leaf: 0x6a9a4a, halfLength: 1.2 },   // m51 bougainvillea on a trellis
    bush:    { leaf: 0x6fa850, height: 0.95, spread: 0.7, clumps: 9, size: 0.85, flowerShare: 0.4 },   // m37 lawn-edge shrub: leaf clumps + magenta bracts
    twoTone: { lo: 0.42, hi: 0.72, sun: [1.32, 1.22, 0.86], shade: [0.5, 0.64, 0.88] },               // m37 canopy: sun side warm / shade side cool multiplier (applied by the day-cycle sun direction)
    lean: { broad: 0.06, palm: 0.1, slim: 0.09, planter: 0, bush: 0, banana: 0.05, boug: 0 },                              // m37 trunk lean, radians (max)
    scale: { broad: 1.0, palm: 1.0, slim: 1.0, planter: 1.0, bush: 1.0, banana: 1.0, boug: 1.0 },       // base size per variety (times the placement scale)
    tint: { banana: [1.0, 1.0, 0.95], boug: [1.0, 1.0, 1.0], bush: [1.0, 1.0, 0.95], broad: [1.0, 1.0, 0.95], palm: [1.0, 1.0, 0.95], slim: [1.05, 1.0, 0.9], planter: [1.0, 1.0, 1.0] },
    tintJitter: 0.22,                                                 // per-plant random lightness / yellow-blue shift
    mix: { slice: { broad: 0.28, palm: 0.28, slim: 0.1, banana: 0.14, boug: 0.12, planter: 0.08 }, avenue: { broad: 0.3, palm: 0.26, slim: 0.2, banana: 0.1, boug: 0.08, planter: 0.06 } },
    sway: { bend: 0.020, flutter: 0.014, windGain: 0.04 },            // whole-tree bend (m per m^2 of height), leaf flutter (m), extra with rain/wind
  },
  // ---- street props (card m12): smooth modelled trees, shelters, lamps, bins, bollards, pavement detail, market stalls ----
  props: {
    sliceTrees: { spacing: 34, offset: 0.95, scale: 0.9, palmShare: 0.65, lampClear: 4.5, junctionClear: 14 },   // trees planted along the slice street itself
    palmShare: 0.3,                                  // share of trees that are coconut palms (rest are rain trees)
    rain: { trunk: 0x4a3524, trunkLight: 0x6b4f38, crownDark: 0x143f26, crownLight: 0x5c9a3c, layers: [[3.5, 2.15, 0.46], [4.2, 1.75, 0.5], [4.8, 1.05, 0.55]], cards: 10, cardSize: [1.5, 1.2], cardLight: 0x6fb040 },   // layers: [height, radius, squash]
    palm: { trunk: 0x8a7459, trunkRing: 0x6e5a42, height: 5.2, lean: 0.55, fronds: 9, frondLength: 2.6, frondWidth: 0.9, frondColour: 0x4f9a35, nut: 0x6a8a2a },
    lamp: { metal: 0x34363e, housing: 0x5a6070, baseRing: 0x8a8d96, poleBottom: 0.17, poleTop: 0.095, plinth: 0.52 },
    shelter: { frame: 0x56626e, roof: 0x2f9d8f, roofEdge: 0x1f6f66, bench: 0x7a5a3a, glass: 0xaad6e6, glassOpacity: 0.28, lightbox: 0x3b4450, signDisc: 0x1666c0, w: 3.0, d: 1.4, h: 2.55, poster: ['#e8a317', '#d9541a', '#0d8f7a', '#6a1fc2'], posterGlow: 0.9 },
    bollard: { body: 0xd05a34, band: 0xf2f0e6, cap: 0x8a3a20 },
    bin: { body: 0x3f6a58, lid: 0x2a3d4e, band: 0xe8d58a },
    pavement: { tile: 0.6, joint: 0.02, jointDark: 0.3, tileVar: 0.07, fadeAt: 0.35 },   // paving slabs: size m, joint width m, joint darkening, slab-to-slab tone change, fade-out when slabs are < 1/fadeAt pixels
    manholes: { spacing: 21, size: 0.82, colour: 0x2d2f33, rim: 0x6c6d70, limit: 1500 },
    ramps: { width: 1.5, depth: 0.95, farFromJunction: 9.5, colour: 0xd9b320, limit: 1500 },   // tactile kerb-ramp slabs
    stalls: { count: 7, spacing: 24, minLampGap: 2.6, width: 2.5, depth: 1.5, tarps: [0xd9541a, 0x0d5f8c, 0xc0122a, 0xe8a317, 0x0c7a4a, 0x6a1fc2, 0x2f9d8f], frame: 0x707880, table: 0x8a6a46, goods: [0xd9541a, 0xe8c317, 0x4a9a35, 0xc0122a, 0xf0e6c8] },
  },
  // ---- street furniture + wear (m46): benches, planter boxes, drain grates, kerb chips, patched asphalt, oily lane centres (slice only, instanced) ----
  wear: {
    bench: { spacing: 52, limit: 10, inset: 0.35, slab: 0x9b988f, wood: 0x8a5a34 },
    planter: { spacing: 38, limit: 12, inset: 0.35, box: 0xb7b4aa, rim: 0xd0cdc2, soil: 0x2f2419, leaf: 0x2f6f35, leafLight: 0x5f9f3f },
    drain: { spacing: 22, limit: 1500, w: 1.1, d: 0.46 },
    chip: { spacing: 7, limit: 4000, size: 0.4, offset: 0.2, lift: 0.17 },
    patch: { spacing: 8, limit: 4000, w: [1.8, 4.2], d: [1.0, 2.1] },
    oil: { spacing: 3.4, limit: 12000, len: 4.6, width: 0.85 },
    lampKelvin: 2200,   // night street lamps: sodium-warm, glow/cone colours below are that colour in sRGB
  },
  // ---- quality levels (card wet): window.__game.quality = high | medium | low; ?q= pins it ----
  quality: {
    autoFps: 40,              // below this fps over the test window, drop one level
    autoWindow: 1.0,          // seconds measured per level (3 levels = 3 s at most)
    guardFps: 26,             // while raining: sustained fps below this drops a level
    levels: {
      ultra:  { planar: true,  pixelRatio: 2,   rain: 5000, reflectScale: 0.75, streaks: false, post: true, bloom: true, bloomScale: 0.5,  msaa: 4, shadowMap: 4096, shadowBox: 130, ao: true, cones: 140, sprites: 320, headCones: true, fullCars: true, envSize: 256, tier: 'high' },   // look1 HIGH tier (menu: GRAPHICS HIGH; auto on a strong desktop graphics chip): bigger shadows, 3/4-size reflections, full-detail cars, 256 px sky reflections. Budget in check.py --tier high
      high:   { planar: true,  pixelRatio: 2,   rain: 3000, reflectScale: 0.5, streaks: false, post: true, bloom: true, bloomScale: 0.5,  msaa: 4, shadowMap: 2048, cones: 90, sprites: 220, headCones: true, envSize: 128, tier: 'phone' },
      medium: { planar: true,  pixelRatio: 1.5, rain: 1200, reflectScale: 0.4, streaks: false,                    post: true, bloom: true, bloomScale: 0.25, msaa: 2, shadowMap: 2048, cones: 48, sprites: 140, headCones: true },
      low:    { planar: false, pixelRatio: 1,   rain: 500,  streaks: true,                    post: true,  bloom: false,                  msaa: 2, shadowMap: 0, cones: 0,   sprites: 70,  headCones: false },
    },
  },
  // ---- perf2: distance culling of instanced props (distcull.js): a cell farther than this (metres, nearest point) is not drawn ----
  cull: { trees: 260, props: 170 },
  // ---- perf2: the cheap mirror pass of the wet road (reflect.js): no people, no traffic, no instanced props, nothing farther than `far` metres ----
  reflect: { far: 80, tileFar: 55, kitFar: 40, hideNear: true, hideKit: false, noGround: true, noInstanced: true },
  // ---- sun shadows (card t_0ad6b800): one directional shadow map that follows the car ----
  light: { hemiDay: 0.34, sunDay: 1.9, envDay: 0.65, envNight: 0.12 },   // by day: sky fill x hemiDay, sun x sunDay (so shadows have contrast); environment map strength day / night
  sun: { south: 0.72, lift: 0.62, setLen: 6.9 },       // how far south of overhead the sun stands (0 = shadows only along the street)
  shadows: {
    box: 70,                 // metres: the shadow box around the car (square)
    far: 260,                // metres from the light's back plane to the far plane (buildings up to ~100 m)
    bias: -0.0004, normalBias: 0.04, radius: 2.2,   // acne / peter-panning trade-off; PCF soft radius
    rainFrom: 0.55, rainTo: 0.9,   // perf2: wetness at which sun shadows start to fade / are gone (and the shadow pass is not drawn)
    smallProp: 1.0,          // perf2: instanced props (bollard, bin, planter, bush) with a bounding radius under this many metres cast no shadow (saves shadow-pass draw calls)
    nightShadow: 0.45,       // share of the shadow kept when the moon is the light (moon is dim, shadows soft)
  },
  // ---- weather: showers come and go ----
  weather: {
    dryMin: 150, dryMax: 320,   // seconds between showers
    rampUp: 25, holdMin: 60, holdMax: 140, rampDown: 40,
    rainBox: [46, 26, 46],      // metres, rain volume around the camera
    rainSpeed: 17, rainSlant: 2.2, rainLength: 1.1, rainWidth: 1.4,   // m/s, m/s sideways, m, px
    rainAlpha: 0.85, lampRain: 3.0, emitterRain: 2.2,   // lampRain: extra brightness of rain inside a lamp cone
    lightCut: 0.45,             // directional light loses this share at wet = 1
    fogCut: 0.45,               // fog distance shrinks by this share at wet = 1
    greyFog: 0.5,               // fog colour mixes toward grey by this share at wet = 1
  },
  // ---- road surface ----
  road: {
    dryRough: 0.92, trackRough: 0.74,      // matt dry asphalt; tyre-polished wheel tracks
    wetRough: 0.22, puddleRough: 0.02,     // wet film / standing water
    wetDark: 0.7, puddleDark: 0.3,         // share of brightness lost when wet / in puddles
    puddleThresholdDry: 1.05, puddleThresholdWet: 0.4,   // noise level that holds water (falls as wet rises)
    reflectGain: 2.0, reflectFilm: 0.6,   // mirror strength: puddles = 1, damp film = this share
    grainSlope: 0.5,                       // asphalt grain bump strength
    // m22 surface life: broad tone drift, rubbered wheel-lane darkening, oil drips, patch contrast, sealed seams; pavement soot/damp streaks; kerb lip highlight; paint wear
    toneVar: 0.85, tyreDark: 0.75, oil: 1.0, patchGain: 2.1, seam: 0.0, asphLift: 2.4, pavGrime: 0.38, pavStain: 0.3, kerbFace: 0.72, kerbLip: 1.45,
    paintWear: 0.85, paintScuff: 0.6,
    paintNight: 0.34,                                   // road1: night lift of the road paint, in the paint's own colour (white / yellow), under the bloom threshold
    smearLo: 0.2, smearHi: 0.9, smearGain: 4.2,        // road1: wet-road mirror keeps only what is brighter than smearLo (lamps, lit windows, neon); full at smearHi; gain makes up for the cut
    pavementWetDark: 0.78, pavementWetRough: 0.5,
  },
  // ---- coloured light spill from neon / lamps onto the wet ground (m19) ----
  spill: { gain: 1.7, colourGain: 0.7, radius: 6.0, maxDist: 70 },
  // ---- fake light streaks (low only from m19) ----
  streaks: { gain: 4.5, width: 0.7, maxDist: 150, fadeFrom: 70, limit: 2600, smear: 1.25, ripple: 1.0 },
  // ---- dirt at the base of walls and kerbs ----
  dirt: { baseHeight: 1.7, strength: 0.5, kerbStrength: 0.22 },
  // ---- lit shop fronts (m29): glass + painted-metal fronts glow from inside at night; light = interior lamps (linear RGB), ramps with lightsOn() (17:30 -> 19:00 -> off 05:30) ----
  shopLight: {
    palette: [[1.0, 0.42, 0.10], [1.0, 0.47, 0.13], [1.0, 0.37, 0.08], [1.0, 0.62, 0.30], [0.62, 0.86, 1.0], [0.72, 1.0, 0.86], [1.0, 0.22, 0.58], [0.18, 0.82, 1.0]],   // 0-2 tungsten ~2700 K, 3 warm white, 4-5 fluorescent, 6-7 neon accent
    cap: 0.8,                   // fix2: lit shop glass rolls off smoothly to this (under the bloom threshold: never flat yellow / white)
    gain: 1.5,                  // window emission at full night (the light map mask x interior brightness)
    maskLo: 0.02, maskHi: 0.5,  // light-map luminance that counts as window glass (walls stay dark)
    topFade: [2.9, 3.6],         // metres above the pavement where the shop glow fades out (blank sign panels above the doors do not light)
    flickerShare: 0.18, flickerDip: 0.72,   // share of fluorescent / neon shops that stutter slightly, and how low a dip goes
    spillDepth: 3.4, spillGain: 0.8, spillFadeFrom: 90, spillFadeTo: 150,   // pavement glow: metres in front of the shop, strength, camera distance where it fades out
  },
  // ---- night look (card t_60f91613): fill light and glow strengths that must never clip ----
  night: {
    treeGain: 2.4,                 // trees/props use worldShade (made for ground); this lifts them so the shape reads in cool fill light
    groundGlow: 0.035,               // road + pavement texture self-glow at night (was 0.42: lit the pale pavement colour like a lamp)
    paveDim: 0.3,                  // pavement slab brightness multiplier at night (1 = same as day)
    kerbGlow: 0.05,                // pavement + kerb self-glow at night (was 0.55 = brighter than anything else)
    photoFloor: 0.2, photoTint: [0.62, 0.78, 1.2],   // photo walls never go darker than this at night; moonlit blue cast
    glowLo: 0.18, glowHi: 0.7, glowGain: 0.55,       // light-map mask: window patches below Lo stay dark, above Hi glow fully; gain of the glow
  },
  // ---- wide1 (Rod 29 Dec 22:12: "the road is still quite narrow ... Makati roads are a bit wider"): road widths BY RULE (roadwidth.js). ONE place to ask for 'a bit wider'. ----
  // The map stays at true metres; vehicles, people and buildings keep their size. Width = lanes x laneW (+ breath on named through streets),
  // never narrower than before, as far as the buildings and the neighbouring carriageway of a dual road allow (the lane COUNT drops before a lane goes under laneMin).
  wide: {
    laneW: 3.6,          // m per lane we build to (real lanes are 3.0-3.5; a chase camera + thumb steering needs more). 'A bit wider' = raise this one number (3.8, 4.0)
    laneMin: 3.4,        // no drivable lane is ever narrower than this: the lane count drops first
    breath: 2.0,         // m: extra strip on named through streets (secondary, tertiary, primary, unclassified, residential with 2+ lanes) = 1 m each side of two vehicles abreast
    pave: 2.5,           // m of pavement kept between the kerb and a building face (was 3.0): surplus pavement is the first room taken
    paveService: 0.3,    // service alleys keep no pavement, buildings only stand off the tarmac
    shaveMin: 0.6,       // a footprint may be shaved to this share of its size (world.js trimBuildings goes to 0.5) to make room; below that the building is dropped
    serviceTarget: 6.0,  // m: service roads (4.0 before) where the buildings allow ...
    serviceMin: 5.0,     // ... and never a service road between 4 and 5 m: it stays 4.0 and is not used by traffic or rides (they skip service roads)
    roomPct: 0,          // 0 = the tightest kept building sets the limit; 0.1 = ignore the tightest 10 % (they get shaved or dropped)
    gateMax: 9.0,        // m: the race gate spans the road up to this half width
  },
  // ---- parked tricycles: [metres ahead of the spawn, metres right of the road centre (negative = left kerb), livery, extra turn in radians] ----
  parked: { list: [[34, 4.85, 1, 0.06], [58, 4.9, 4, -0.05], [86, -4.85, 7, 0.04]] },   // play1: side = metres right of the road centre; the 8 m street's kerb is at 4.0, so the 1.72 m bodies now stand on the pavement edge, clear of the carriageway
  // ---- wall and cloth surfaces (card t_0ad6b800): textures drawn in code, sampled by world position ----
  surface: {
    photoGain: 1.0, photoLight: 1.6,   // facade photos on the kit walls: brightness, night window glow
    plasterScale: 0.22,      // texture repeats per metre (the 256 px tile covers ~4.5 m)
    bump: 0.55,              // plaster roughness / bump strength
    stain: 0.9, streak: 0.8, // damp stains and rain streaks (share of full strength)
    baseDirt: 0.9, baseHeight: 1.5,   // splash dirt at the foot of walls and kerbs: strength, height in metres
    weaveScale: 6, shutterPitch: 55, grain: 0.18,   // awning cloth repeats per metre, shutter ribs per metre x 2pi, grain on trim
    contactWidth: 0.9, contactAlpha: 0.5,   // dark strip on the pavement where walls meet it: width m, strength
  },
  // ---- building detail (card m13): roof edge, rooftop clutter, window sills, cross-street cables, horizon towers ----
  detail: {
    concrete: [0xb9b3a6, 0xa8a49c, 0xc9c0ae, 0x9c9a96, 0xbfae98], coping: 0xd2cdc2, steel: 0x4a4e56, acFan: 0x1c1d20, tin: 0xb4bcc0, tinRib: 0x8e979c, patch: [0x9a948a, 0x7d7a74, 0xb0a898, 0x2a2a2c, 0x3a3836, 0x2a2a2c], streak: 0x6f6a62, door: 0x4a5a6a,
    tanks: [0x2f5f9a, 0x8b8f94, 0x2a7a64, 0xb06a2c], dish: [0xe6e6e6, 0xc8d4e0, 0xd9cdb8], ac: [0xb8bdc2, 0xd6d2c4, 0x9aa1a8, 0xc4c7b8],
    roof: { corniceH: 0.32, corniceOut: 0.5, parapetH: 0.85, itemsMin: 4, itemsMax: 12, areaPerItem: 40, patchPerArea: 120, tinMin: 1, tinMax: 3, patches: 3, tank: 0.2, antenna: 0.32, dish: 0.42, plant: 0.72 },   // m35: items scale with roof area; tin sheets + repair patches   // item mix: cumulative shares (rest are stair heads)
    sill: { share: 0.8, width: 1.25, depth: 0.16, thick: 0.09, drop: 0.78 },   // window sills under the photo windows: share of windows, size, metres below the window centre
    pipes: { share: 0.35, radius: 0.045 },                                        // vertical drain pipes at the bay edge
    acVariants: { split: 0.3, stacked: 0.15 },                                    // of the air-cons: large split units with slats / two stacked units
    cables: { cross: 1, crossMin: 7, crossMax: 26, radius: 0.018, sag: 0.045, strands: 3 },   // across-the-street bundles between lamp poles (catenary: sag = share of span)
    skyline: { count: 4, seed: 41, spread: 0.2, distMin: 430, distMax: 700, hMin: 150, hMax: 235, wMin: 30, wMax: 50 },   // glass towers ahead of the spawn
  },
  // ---- street kit (card t_f6cdfefb): modelled shop fronts, awnings, balconies, roofs along the slice ----
  // ---- m37 lawns: clipped tropical grass (colour noise, yellow/blue-green patches), ragged edge into a dark wet-soil band. LIGHT: sun key + sky fill (the ground shader does the rest). CAMERA: chase cam, free cam 10 m up ----
  grass: { softR: 3, edge: 0.5, blend: 0.3, band: 0.3, rag: 0.85, soil: 0.7, noise: 0.34, hue: 0.6, bushSpacing: 7, bushRadius: 260 },
  slice: {
    // the slice: spawn street + first junction. Centre = spawn + `ahead` metres forward; radius covers ~300 m of street.
    spawn: { x: 148, y: -257.5, a: 2.8205, lane: 2.0 },   // map metres (y north), heading radians, lane = metres to the right of the road centre
    ahead: 45, radius: 125,
    kitRadius: 330,   // street kit ring (photo walls + modelled fronts) one block around the slice
  },
  // ---- infill (card t_2c5b4ea3): shop buildings placed 3 m behind the kerb on both sides of the slice street, in the gaps between real footprints ----
  infill: { roads: ['27th Street'], gap: 3.2, depths: [11, 8, 6], widths: [12, 18, 24], floorsMin: 2, floorsMax: 5 },
  kit: {
    bayWidth: 6,                 // metres, one kit piece (the Blender pieces are exactly this wide)
    groundHeight: 4.2, floorHeight: 3.3, maxFloors: 5,
    roadGap: 12,                 // an edge faces a street when the carriageway is nearer than this (metres)
    treeClear: 6.5,              // metres: street trees closer than this to a kit shop bay are left out (they hid the shop fronts)
    minEdge: 6.2,                // shorter edges keep the photo wall
    towerFrom: 22.4,             // buildings taller than this keep the photo surface above the kit floors
    photoTint: 0.5, photoDay: 1.0, photoRef: 0.6,   // photo walls: how much of the time-of-day colour tints them, overall brightness
    decoShare: 0.5, trimTint: 0.85,   // share of photo windows that get a balcony / air-con / hood; trim colour = photo average x this
    balconyShare: 0.22,          // share of upper bays that are balcony pieces (rest are plain window bays)
    awning: { seg: 8, sag: 0.05, belly: 0.03, hangMin: 0.07, hangDepth: 0.2, scallopPow: 0.7, flare: 0.03, foldLo: 0.84, back: 0.9, fade: 0.14 },   // m36: canvas awning cloth: segments per 0.55 m band (6 = 11 per metre), sag between ribs (m), valance depth range, fold shade at the ribs, underside shade, sun fade 0..1
    awnMaxDepth: 1.4, awnMinY: 2.4,   // m30: awning / canopy cloth: deepest it may stand out from the wall, lowest edge height above the shop floor
    canopyShare: 0.4,            // share of shop bays with the canopy design (rest have the striped awning)
    litWindows: 0.5,             // share of windows lit at night (stable per window)
    litShops: 0.8,               // share of shop glass lit at night
    hiRadius: 14, midRadius: 28, // metres from the camera: cells inside hiRadius get the full Blender detail on the lowest `hiFloors` floors,
    midSimplify: 0.22,           // metres: awning cloth in the mid tier merges vertices closer than this (0 = off)
    nearR: 15, landScale: 1, landHiScale: 1, landNearR: 14,   // nearR / landNearR: full-detail cells must have their centre this close to the camera (shadows cost triangles, so the detailed tier stays under the car's nose)
     farCutLand: 260,              // sideways view shows more street at once: detail radii shrink by this factor to stay inside the triangle budget
    hiFloors: 1,                 // cells inside midRadius the pieces without frames/trims/plants, further cells a light version (a few hundred tris per bay)
    bakesPerTick: 3,             // cells re-built per tick (spreads the work)
    hiDrop: ['shutter', 'chrome'],                      // parts always left out (triangle budget)
    midDrop: ['frame', 'trim', 'plant', 'pot', 'cloth1', 'cloth2', 'tank'],   // parts also left out of the mid version
    bladeShare: 0.3, bladeHeight: 4.5, potShare: 0.35,   // projecting blade signs (share of shop bays, metres above the pavement) and potted plants
    // m52 shops2: shop-front variants by rule (shopvar.js). All choices come from a seeded hash of the bay, so a shop never changes between visits.
    shopVar: {
      heights: [4.2, 4.2, 3.9, 3.5, 3.1, 2.8],          // shop heights (m); anything under 4.2 gets a painted-block fascia up to the first floor
      widths: [6, 5, 4], widthShare: [0.5, 0.75],      // opening width (m) and cumulative share: 50 % full bay, 25 % 5 m, 25 % 4 m (painted-block piers either side)
      awnShare: [0.34, 0.46, 0.74],                     // cumulative: canvas awning, tin canopy (kit pieces), corrugated tin lean-to, rest = none
      signShare: [0.5, 0.8],                            // under a full-height front: neon board 50 %, plywood 30 %, tarpaulin 20 % (shorter fronts: plywood / tarp only)
      shutterShare: 0.28, shutterLow: [1.0, 1.4, 1.85],  // share with a roll-up shutter half down, height of its bottom bar above the pavement (m)
      tileShare: 0.3, tileTints: [[1, 1, 1], [0.78, 0.95, 0.88], [0.82, 0.9, 1.0], [1.0, 0.93, 0.78]],   // glazed-tile stall riser share and glaze tints
      goodsShare: 0.45, goodsX: [-1.5, -0.9, -0.3, 0.3, 0.9],   // goods on the pavement: share, x offsets (m, clear of the pot spots)
      hangShare: 0.3,                                   // plywood blade board on a bracket at the bay edge
      plyPaints: [['#e8dcc0', '#7a1c1c'], ['#2f6f5e', '#f5e9b8'], ['#1d4f7a', '#ffffff'], ['#c9a227', '#2a1608'], ['#a63a2a', '#f4ead2'], ['#efe7d6', '#1b3a8a'], ['#4b6b2f', '#fff3c4'], ['#6b2d5c', '#ffd9a0']],   // painted board / lettering colours
    },
    chunk: 28,                   // metres, one merged mesh per cell
    dayGain: 4.6, tintShare: 0.3, nightFloor: [0.07, 0.065, 0.09],   // wall tint: palette facadeColor * dayGain, never darker than the floor
    signDay: 0.22, signNight: 1.7, windowNight: 1.5, shopNight: 1.0, glowNight: 2.6,   // emissive strengths
    roughness: 0.82,
    walls: [0xe2d4b0, 0xcf9172, 0x9dbdb8, 0xdcc57a, 0xb6c5d4, 0xd9a3a6, 0xb2c586, 0xd0cabb, 0xe0ac80, 0xc09580],   // sun-faded paint: lower saturation, slight warm grey (signs, awnings and jeepneys stay bright)
    awnings: [0xc0122a, 0x0d5f8c, 0x0c7a4a, 0xd9541a, 0x6a1fc2, 0xe8a317, 0xb0306e],
    signColours: [['#b3122a', '#ffe9a8'], ['#0d3b8c', '#ffffff'], ['#f2b705', '#3a1500'], ['#0c7a4a', '#fff4c2'], ['#ffffff', '#c0122a'], ['#141414', '#39e6ff'], ['#6a1fc2', '#ffd9f4'], ['#d9541a', '#ffffff']],
    litWindowColour: 0xffc46b, litShopColour: 0xfff0c8, darkWindow: 0.55,
  },
  // ---- neon signs (m21): tube lettering, halo sprite, light spill on the wall/awning, flicker ----
  neon: {
    colours: ['#3ef0ff', '#ff33cc', '#ffb02e', '#4dff7a', '#ff4a3a', '#b78cff'],   // tube colours; each sign cell takes one
    panel: '#07040d', border: 0.07, tube: 0.15, coreMix: 0.78, glow: 0.3,           // dark panel; border / tube width (x cell height); how white the hot core is; baked glow blur (x cell height)
    letter: 0.7,                 // letter height as a share of the cell height
    haloSize: 1.6, haloGain: 1.15, haloLift: 0.45,   // halo sprite: size x sign width, strength, metres out from the wall
    spillRadius: 4.8, spillGain: 0.9,                 // coloured light on the wall, awning and shop glass around the sign: metres, strength
    flickerShare: 0.16, flickerRate: 7.0, flickerDip: 0.2,   // share of signs that flicker, flickers per second, brightness when dipped
  },
  // ---- glow, light in the air, colour grading (card grade) ----
  bloom: {
    dayStrength: 0.08, nightStrength: 0.75, radius: 0.55,   // bloom share added to the picture (day / night), blur spread
    dayThreshold: 1.8, nightThreshold: 1.3, smooth: 0.6,   // linear brightness above which things glow: daytime sky and white walls stay under it
    wetBoost: 0.35,                                         // extra strength in rain
  },
  air: {
    range: 150, refresh: 0.4, fadeFrom: 25,                 // metres around the camera that get cones/sprites, seconds between re-picks
    coneHeight: 7.0, coneRadius: 3.4, coneOpacity: 0.75, coneWet: 1.1, coneColour: [1.0, 0.62, 0.28],   // street lamp cones (night, + wet share)
    head: { length: 14, radius: 2.8, opacity: 0.16, drop: 0.03, colour: [1.0, 0.93, 0.76], spread: 0.32, height: 0.85 },   // headlight cones of the player's jeepney
    lampSprite: 2.6, signSprite: 1.5, lampGain: 0.8, signGain: 0.6, headSprite: 0.5, headGain: 0.42,   /* m44: small lamp halo (half-size m) + strength: headlight lens, halogen ~3200 K; the old 1.6 m / gain 1.0 overlapped into a white bloom patch over the road */ tailSprite: 0.34, tailColour: [1.0, 0.1, 0.06],
    distGrow: 0.0025,                           // sprites grow with distance so far lights still read
    hazeNight: [0.03, 0.012, 0.028], hazeWarm: [0.3, 0.14, 0.04], hazeWet: 0.02,   // added to the fog colour: city glow at night, low-sun haze at sunrise/sunset
    fogNightNear: 0.8,                         // fog starts this share nearer at night (soft glow in the distance)
    // card m24: haze follows the sky. Hour table [hour, fogTint hex, tintMix 0..1, nearK, farK, groundFog hex, groundFog strength]:
    // fog colour = the palette's sky-horizon colour pulled toward fogTint (richer, more neon than the grey-brown mix), distances scaled by nearK/farK,
    // plus a low ground mist (thin shells round the camera, 0..mistH metres high, additive) that picks up neon colour at dusk and night. Wraps at 24.
    hazeTable: [
      [0,    0x1c2744, 0.50, 1.00, 1.00, 0x5a4a78, 0.22],   // night: violet haze, magenta-violet mist
      [4.5,  0x1c2744, 0.50, 1.00, 1.00, 0x5a4a78, 0.22],
      [6,    0xff9ab4, 0.45, 1.00, 1.10, 0xffb0a0, 0.30],   // dawn: rosy peach, pale mist in the street
      [8,    0xb4d4f0, 0.35, 1.00, 1.25, 0xdfeaf2, 0.00],   // morning: clean blue-white, no mist
      [16,   0xb4d4f0, 0.35, 1.00, 1.25, 0xdfeaf2, 0.00],
      [18.3, 0xe8a888, 0.30, 1.10, 1.10, 0xf0a880, 0.12],   // sunset: soft peach haze, thin warm mist (look2c: no saturated orange wash)
      [19.7, 0x9a4a6a, 0.50, 1.10, 1.05, 0xc05a60, 0.32],   // dusk: magenta
      [21,   0x1c2744, 0.50, 1.00, 1.00, 0x5a4a78, 0.22],
      [24,   0x1c2744, 0.50, 1.00, 1.00, 0x5a4a78, 0.22],
    ],
    mistH: 7.0, mistR: [60, 130],       // mist height (m), shell radii (m)
    hazeWarmK: 0.45,                            // share of the old orange sunset haze kept (it made the mid-ground muddy)
    // lamp light shafts (cheap upright billboards under street lamps, dusk + night)
    shaftMax: 36, shaftH: 7.5, shaftW: 2.1, shaftGain: 1.3, shaftColour: [1.0, 0.72, 0.38],
    // m24 tail lamp: glow sprite was a blob wider than the jeepney; now about lamp size x3
  },
  grade: {
    // one look per palette; blended by the clock with the same key hours as daycycle.js. exposure/sat/contrast, shadow tint (added in the darks),
    // highlight tints (cool = the blue-ish brights, warm = the orange-ish brights), split = strength of both tints, vig = vignette strength
    keys: [[0, 'night'], [4.5, 'night'], [6, 'sunrise'], [8, 'day'], [16, 'day'], [18.3, 'sunset'], [19.7, 'dusk'], [21, 'night'], [24, 'night']],
    looks: {
      night:   { exposure: 1.6, sat: 1.05, contrast: 1.12, shadow: [0.015, 0.0, 0.09], cool: [0.0, 0.11, 0.17], warm: [0.2, 0.0, 0.12], split: 1.0, vig: 0.04 },
      dusk:    { exposure: 1.35, sat: 1.04, contrast: 1.1, shadow: [0.05, 0.0, 0.07], cool: [0.0, 0.05, 0.1], warm: [0.16, 0.06, 0.0], split: 1.0, vig: 0.04 },
      sunset:  { exposure: 1.3, sat: 1.08, contrast: 1.12, shadow: [-0.01, 0.012, 0.05], cool: [0.0, 0.03, 0.06], warm: [0.07, 0.035, -0.02], split: 1.0, vig: 0.03 },
      sunrise: { exposure: 1.1, sat: 1.05, contrast: 1.06, shadow: [0.03, 0.0, 0.05], cool: [0.0, 0.03, 0.05], warm: [0.1, 0.05, 0.0], split: 1.0, vig: 0.03 },
      day:     { exposure: 1.45, sat: 1.1, contrast: 1.1, shadow: [0.025, 0.012, 0.0], cool: [0.0, 0.0, 0.0], warm: [0.075, 0.042, -0.04], split: 1.0, vig: 0.02 },
    },
    wetSat: 0.12, wetCool: 0.012,              // rain: less colour, a cooler cast
  },
  // ---- driving feel (card m07): speeds are real metres per second; km/h on screen = m/s x 3.6 ----
  // ---- on foot (card m14) ----
  walk: {
    speed: 1.5, backSpeed: 1.0, turnRate: 2.2, stride: 1.4, radius: 0.3,   // m/s, rad/s, metres per full leg cycle, body radius for walls
    enterRange: 3, exitGap: 0.9, exitSide: 0.5,                              // ENTER shows within this many metres of the rear door; where the person steps out
    cam: { dist: 3.6, high: 1.9, look: 1.2, fov: 52, follow: 8 },            // third person, lower and closer than the drive camera
    camLand: { dist: 3.2, high: 1.7, look: 1.2, fov: 40 },
  },
  // play1 (Rod 29 Dec 10:00: 'roads a bit small for the width of everything'): every vehicle is drawn and collides at this fraction of the model size,
  // the map stays as it is. Jeepney 2.40 x 6.73 m -> 2.04 x 5.72 (real ones are ~2.05 wide); tricycle 2.02 -> 1.72; saloon 2.34 -> 1.99. On an 8 m two-way street
  // that leaves 0.98 m spare each side with two jeepneys passing. People, buildings and the street kit are untouched.
  vehicleScale: 0.85,
  drive: {
    // drive1 (Rod 29 Dec: 'touchy, clunky'): fixed physics step, wheel ramp, speed-sensitive turn rate, progressive throttle and brake (see car.js and docs/DRIVE.md)
    step: 1 / 60,                   // fixed physics step (s); the picture is interpolated between steps, so 30, 60 and 120 fps give the same drive
    steer: { up: 2.2, back: 4.5, cross: 7, filter: 9 },   // wheel travel per second: toward the thumb (full lock in 0.45 s), back to centre when it lifts, across when reversed; yaw-rate smoothing (1/s)
    minRadius: 6, latAccel: 6.5,    // tightest turn at a crawl (m, jeepney; tricycle = this / 1.35) and the lateral-acceleration ceiling (m/s2): turn rate <= min(v / radius, latAccel / v)
    thrUp: 5, thrDown: 12, taper: 0.25,   // throttle level per second (full in 0.2 s), lifts in 0.08 s; the last 25 % of the top speed eases in
    brakeDecel: 7, brakeUp: 5, brakeDown: 12, revDelay: 0.4,   // brake: m/s2 at full pedal (ramps in over 0.2 s); seconds of BRAKE held at a standstill before it reverses
    scrapeDrag: 0.6, scrapeAlign: 1.2,    // sliding along a wall: speed kept per second, and how fast (rad/s) the nose is turned along it
    accel: 8.5, vmax: 25,            // 25 m/s = 90 km/h: fast on a city street, 3 s of gas moves about 43 m
    boostAccel: 14, boostVmax: 36,  // boost adds this much acceleration and lifts the cap to 130 km/h
    boostTime: 3, boostRecharge: 8, // seconds of boost, then seconds before it can fire again
    reverseAccel: 6, vmin: -8,
    // vehicles come from data/vehicles.js (drive multipliers); the jeepney is 1, the tricycle lower top speed and tighter turning
    bounce: 0.3, bounceMin: 1.6,      // fraction of impact speed given back as a bounce, and the smallest bounce (m/s)
    // play1 (Rod 29 Dec: 'three or four things and I'm 100 %'): damage = armour x dmgSlope x (impact m/s - dmgFree), nothing below hitMin (15 km/h).
    // town speed 8 m/s = 3 %, 12 m/s = 5 %, flat-out 25 m/s = 12.5 %  ->  about 30 ordinary knocks to 100 %. A touch stays one hit for hitCooldown s (sliding along a wall is one light hit).
    hitMin: 4.2, hitCooldown: 1.0, dmgFree: 2.6, dmgSlope: 0.56, armor: { jeepney: 1, tricycle: 1.35, default: 1 },
    damagePerMs: 0.56,              // kept for old readers; the live curve is dmgFree/dmgSlope above
    shakeMax: 0.9, shakeDecay: 2.6, shakeMetres: 0.55, // camera shake: strength 0-1, decay per second, offset at strength 1
    cam: { dist: 11.5, high: 4.6, look: 1.7, follow: 7, pullBack: 0.07, fovBase: 58, fovPerMs: 0.45, fovMax: 20, fovBoost: 9, lean: 0.06, turnFollow: 4.5, lookAhead: 2.2, lookMax: 1.8, lookFollow: 3 },
    camLand: { dist: 10.2, high: 3.6, look: 1.3, fovBase: 36 },   // phone held sideways (wide view): closer, lower, narrower lens = more street, less sky and roof
  },
  // ---- traffic (card m08): moving vehicles on the OSM road graph; everything tunable here ----
  traffic: {
    mix: { jeepney: 8, tricycle: 7, car: 5 },   // 20 moving vehicles; tricycles are the small traffic
    nearTrikes: 2, nearTrikeDist: 60,           // always at least this many tricycles within this many metres of the player (Rod 28 Dec 20:00: 'I haven't even seen tricycles yet')
    speed: { jeepney: [8, 11.5], tricycle: [6, 8.5], car: [9, 13] }, // cruise m/s per kind (min, max)
    accel: 3.2, brake: 7,           // m/s2
    gap: 3.2, look: 24,             // stop this far behind the vehicle ahead (m); look this far ahead (m)
    oneWayLaneFrom: 6.5, yieldMax: 0.9, yieldBehind: 16, yieldSlow: 0.7,   // play1: one-ways at least this wide use the right lane; a vehicle with the player close behind (or beeping) slides right by up to yieldMax m and eases to this share of its speed
    laneFrac: 0.25, laneMax: 3.3,   // keep right: centre of the right half = width x laneFrac, at most laneMax (m)
    nearDist: 40,                   // full Blender model inside this distance to the camera, simple model beyond
    spawnMin: 85, spawnMax: 150,   // respawn out of sight: this far from the player (m) and outside the camera view
    despawn: 175, minEdge: 9,       // recycle a vehicle beyond this distance (m); ignore road pieces shorter than this
    hitCool: 0.5, bump: 0.6,        // seconds between hits on one vehicle; knock-back speed per m/s of impact
    comfort: 4.5,                   // traffic1: braking a vehicle plans for (m/s2), below the 7 it can do, so it stops in time for anything it sees
    gapPlayer: 6.0,                 // traffic1: bumper-to-bumper gap kept to the player (m)
    sideMargin: 0.25,               // traffic1: extra half-width (m) of the box a vehicle keeps clear ahead of it
    waitGhost: 6,                   // after waiting this long (s) a vehicle ignores whatever blocks it (breaks gridlock)
  },
  // ---- timed loop race (card m15): one lap round the slice blocks; everything tunable here ----
  race: {
    // loop centre-line, map metres (x east, y north): 27th St west, 7th Ave north, 28th St east, 9th Ave south, back to the start
    loop: [[156.7,-259.9],[152.7,-258.6],[146.7,-256.5],[59.8,-227.6],[-23.2,-199.3],[-31.7,-196.4],[-33.5,-195.8],[-30.9,-187.9],[-16.2,-143.4],[-13,-134.2],[-3.5,-137.5],[29.2,-147.8],[74.9,-163],[85.8,-166.6],[167.9,-193.6],[177.3,-196.7],[173.8,-207.2],[168.3,-224],[156.7,-259.9]],
    // wide circuit for the jeepney class and bigger (Rod 28 Dec 20:00): 9th Avenue north, 25th Street east, 10th Avenue south, McKinley Parkway back - all 11.6 m / 4 lanes, one-way respected
    loopWide: [[64.7,-534.9],[66.2,-533.2],[75.3,-505.6],[87.4,-468.9],[90.5,-459.5],[99.2,-462.3],[134.2,-473.5],[178.2,-487.7],[187.4,-490.6],[184.6,-499.3],[170.3,-544.1],[166.6,-555.6],[153.3,-599.3],[150.9,-605.8],[129.3,-596.1],[113.3,-586.9],[97.2,-576.7],[83.9,-566.5],[68.8,-553.7],[64.8,-549.7],[57.7,-542.6],[64.7,-534.9]],
    gateS: 30, gridBack: 14, lane: 2.0,        // gate this far along the loop from its start (m); grid slot this far before the gate; lane offset right of centre
    checkpoints: 6, junctionClear: 13, hitRadius: 7, gateRadius: 7,
    gateHalf: 6.9, gateHeight: 6.0, ringRadius: 3.8, ringTube: 0.2,
    stripW: 7.6, stripD: 1.2,                     // chequered strip painted across the road: width, depth (m)
    lamp: { r: 0.55, gap: 1.6, off: [0.07, 0.01, 0.01], red: [5, 0.25, 0.2], green: [0.3, 4, 0.9] },   // start lights: dome radius, spacing (m); HDR colours so bloom picks them up
    countStep: 0.9,                              // seconds per 3-2-1
    chevrons: 10, chevronGap: 6, chevronSize: 2.0,
    colours: { next: [4.0, 0.7, 2.6], after: [0.3, 1.4, 1.8], trim: [0.2, 1.6, 2.2], trimB: [2.6, 0.25, 1.9], chevron: [0.5, 2.4, 3.2] },
    storeKey: 'manila-race-best-v1',
  },
  // ---- GO TO GARAGE auto-drive (card play1) ----
  tow: { fee: 40, speed: 15, hookT: 1.4, fadeT: 0.55, owedShare: 0.5, warnEvery: 14 },   // nav2: breakdown at 100 %: tow fee (credits, on top of the repair), truck speed m/s, winch time s, fade s, share of each fare taken while owed, seconds between 'Get to a garage' warnings from 75 %
  autoGarage: { from: 50, speed: 11, laneOff: 1.8, bendMin: 4.5, gap: 5, patience: 4, stuckSecs: 5 },   // button from 50 % damage; cruise m/s (40 km/h); metres right of the road centre; stop this far behind traffic; seconds of waiting before easing past; stuck seconds before the fade-and-place
  // ---- damage you can see (card t_0b025d97). MATERIALS: jeepney = enamel paint over sheet steel (dents = vertex push, paint scuffed to dark
  // primer by multiplying the vertex colour), chrome bumper, glass. LIGHT: smoke is lit by the sky so it stays grey by day; sparks are
  // additive HDR orange (they feed the bloom at night). CAMERA: the chase camera shakes on each hit (drive.shake*). ----
  damage: {
    stages: [25, 50, 75, 100],        // % damage at which each look arrives: dents+scuffs / cracked screen + one lamp out / hanging bumper + grey smoke / black smoke, pull, limp
    cracked: 50, lampOut: 50, bumper: 75, greySmoke: 75, blackSmoke: 100,
    limpSpeed: 5.6,                   // m/s = 20 km/h: top speed at 100 % (was 4.1: with real one-way road routes the limp to the garage took > 2.5 min)
    limpAccel: 3.4,                   // m/s2 at 100 %
    topSpeedLoss: 0.22,               // fraction of top speed lost between 50 % and 99 %
    pull: 0.035,                       // rad/s of steering drift at 100 % (towards the damaged side), 0.35 of it from 75 %
    dent: { depth: 0.2, radius: 1.15, radiusGrow: 0.9, max: 0.4, scuff: 2.1, dark: 1.6, grime: 0.0028, maxHits: 16 },   // metres; dark = how much the paint darkens at the centre of a hit
    bumperDrop: [0.3, 0.46],          // metres the loose end of the bumper hangs at 75 % and 100 %
    smoke: { max: 48, rate: [14, 26], size: [0.8, 2.1], life: 1.6, rise: 1.0, grey: [0.55, 0.57, 0.6], black: [0.04, 0.04, 0.05], alpha: 1.0, vent: [0, 1.5, -2.4] },
    sparks: { max: 70, perHit: 22, speed: [2, 7], life: 0.5, size: 0.11, colour: [3.2, 1.5, 0.35] },
    hazard: { blink: 1.5, colour: 0xff9a1f, size: 0.2 },   // traffic vehicles you hit flash their four corner lamps (Hz)
    wreckMax: 10,                     // most traffic vehicles with their own dented copy at once
  },
  // ---- UNSTICK (card save2): free, always in the MENU ----
  unstick: { cooldown: 10, offerAfter: 8, moveM: 2 },   // seconds between uses; the STUCK? button is offered after offerAfter seconds of gas held and less than moveM metres moved
  // ---- credits (the only money in the game; no real money, no ads, no purchases). Prices and rates are ALL here. ----
  credits: {
    start: 150,                       // career start (the tricycle repairs at repairK x the price; the free patch-up means nobody is stuck)
    repairPerPct: 8,                  // credits per 1 % of damage repaired (full repair = 800)
    repairTime: 3,                    // seconds the mechanic takes (paid)
    patchTo: 50, patchTime: 22,       // free patch-up: damage goes down to this %, takes this many seconds
    race: { base: 150, perSecUnderPar: 8, max: 600, parSpeed: 11, newBest: 100, repeatPay: 30, fullEverySec: 600 },   // save2: a lap pays the full amount for a new personal best (per circuit) or once per fullEverySec (10 min); any other lap pays repeatPay, so fares stay the main income
       // finishing the loop: par time = loop length / parSpeed
    clean: { metres: 250, pay: 15 },  // clean driving: paid per this many metres since the last damaging hit
    fare: { base: 30, perMetre: 0.22, stopRadius: 9, stopSpeed: 1.6, dwell: 1.0, minTrip: 110, maxTrip: 650, cooldown: 25 },   // passenger at a marked stop
    saveKey: 'manila-save-v1',
  },
  // ---- ride requests (card t_8df7af71): the fictional ride app 'Pasada Pro' on the in-game phone ----
  rides: {
    firstOffer: 5, gap: [8, 18], answer: 8,           // seconds: first request after the start, pause between requests, time to answer one
    pickupDist: [80, 320], tripDist: [260, 1200],     // straight-line metres: player -> passenger, passenger -> drop-off
    arrive: 12, stopSpeed: 1.8, dwell: 0.6, board: 1.5, // within this many metres + slower than this (m/s) for dwell seconds = stopped; boarding / getting out time (s)
    pay: { base: 24, perMetre: 0.14, speedBonus: 0.35, parSpeed: 9.5, dmgCut: 0.02, minK: 0.4 },   // per head: base + route metres x perMetre; up to +35 % if faster than par; -2 % per damage point taken, never below 40 %
    party: { tricycle: [[1, 16], [2, 22], [3, 24], [4, 18], [5, 12], [6, 8]], jeepney: [[3, 26], [4, 24], [5, 20], [6, 14], [7, 10], [8, 6]] },   // [people, weight]
    cram: { slowPerHead: 0.045, wobble: 0.045, squash: 0.03, squashBounce: 0.012, laughEvery: [4, 9] },   // m48: body height squash per extra head (springs), extra bounce on bumps, seconds between laughs/clucks        // more than the seats: top speed -4.5 % per extra head, and the body rolls a little
    roadArrows: true,                                 // soft arrows on the road ahead (menu switch ARROWS, remembered)
    arrows: { n: 9, spacing: 7, ahead: 8, size: 1.5 },
    speedAvg: 10.5, overhead: 12,                      // used by the balance estimate only: m/s on a ride, seconds per ride lost to boarding + stopping
    targetMinutes: [10, 12],                           // balance aim: minutes of rides to afford the jeepney from the start
  },
  // ---- the two garages: open workshop fronts in the slice. Placed by search (garages.js) on free pavement-side plots ----
  garages: {
    count: 2, nodeNear: 8, w: 12, d: 9.5, apron: 3.4, wallH: 4.3, minApart: 90,
    aim: [60, 170],                   // wanted distance of each garage from the spawn (m)
    colours: { wall: 0xd9d3c4, trim: 0x1f6f66, roof: 0x9aa3a8, floor: 0x5b5d63, drum: [0xd05a34, 0x2a5fb5, 0x3f8a58], rubber: 0x16161a, hazard: 0xf2b705 },
    names: ['MAESTRO AUTO', 'BAYANI GARAGE'],       // sign text comes from data/signs.js (kind 'garage')
    stop: { halfU: 4.2, v0: 2.6, v1: 7.6, speed: 1.3, dwell: 0.6 },     // repair spot in the bay: half width, depth range, speed limit, seconds
  },
  // ---- things you can knock over: bins, bollards, cones, plant pots, A-frame signs ----
  knock: { time: 1.1, slide: 0.32, spacing: 26 },   // seconds to fall, metres slid per m/s of speed, metres between pots / signs / cone groups along the slice street
  // ---- garage (card m16): jeepney paint and decoration; everything tunable here ----
  garage: {
    storeKey: 'manila-garage-v1',
    colours: [null, 0xd61f26, 0xff7a1a, 0xf2b705, 0x19a35a, 0x19c2d8, 0x1746c9, 0x6a1fb5, 0xe6358a, 0x101014, 0xdfe5ea],   // null = the livery's own colour
    roofNames: [null, 'LAKBAY EXPRESS', 'BAHAGHARI', 'LAKAN DAKILA', 'PUSO NG BGC', 'ALON-ALON', 'DAGITAB BOY', 'SAMPAGUITA', 'BINIBINING GABI', 'DIWA 99', 'LUNES-LINGGO', 'MAYNILA 24/7'],   // null = the livery's own name; all invented
    glows: [null, 0x00e5ff, 0xff2fd0, 0x39ff6a, 0xffb020, 0x8a5cff],   // underglow colours, null = off
    glowSize: [3.6, 8.2], glowY: 0.09, glowStrength: 0.95,   // underglow pool on the road: width, length (m), height above road, opacity
    bulbs: { n: 9, size: 0.14, colours: [0xffd9a0, 0xff7ad9, 0x7affc8, 0xffe14d], y: 0.1, inset: 0.05 },  // string lights: bulbs per run, radius (m), colours, drop under the roof edge (m), inset from the roof edge (m)
    flags: { n: 7, w: 0.2, h: 0.28, colours: [0xd61f26, 0xffd60a, 0x1746c9, 0xffffff, 0x0f8a4b], tassel: 0.32 },
  },
  // ---- audio (card m17): everything is synthesised with WebAudio, no files. volume 0..1 is the master level. ----
  // ---- the city in square packs (card bs2) ----
  // The map data is split into square tiles; only tiles within loadR of the camera are built and shown, tiles beyond dropR are thrown away, a tile still in range is never rebuilt.
  tiles: {
    size: 128,        // metres, side of one tile (also the unit one draw call covers)
    loadR: 400,       // metres: build + show tiles whose square is closer than this to the camera
    dropR: 520,       // metres: drop tiles farther than this (the gap stops tiles flickering on and off at the edge)
    nearR: 110,       // metres: the near-detail mesh of a tile (ledges, balconies, canopies) shows only inside this
    propCell: 200,    // metres: street furniture (lamps, bollards, stops) is cut into cells this wide (one draw call per kind per cell in view); wider = fewer calls
    treeCell: 128,    // metres: trees are cut into cells this wide (a tile); every tree in a cell near the shadow box is drawn into the shadow map, so tree cells stay small
    perFrame: 4,      // at most this many buildings are built in one frame ...
    budgetMs: 3.5,    // ... and no more than this many milliseconds of building work per frame (a new tile appears over several frames)
  },
  // ---- far skyline (card bs2): one merged low-detail mesh of the tall buildings, flat walls with a baked window texture, lit windows at night, haze at the foot ----
  // MATERIALS: tinted curtain glass (rough 0.5, metal 0.1) with a dark spandrel row per floor. LIGHT: day sun colour from daycycle (facadeColor); at night windows glow warm tungsten / cool white.
  // CAMERA: seen from 400-1000 m away, driver height up to 60 m high; the fog (160-1000 m) tints it further.
  farSkyline: { minH: 34, inset: 0.9, winW: 3.2, winH: 3.6, hazeFoot: 90, hazeAmount: 0.42, glow: 0.9, tints: [0xc9dcec, 0xb4d6c8, 0xe8d3b6, 0xaebccc, 0xd0e4ea, 0xc3c9d6],
    lowTints: [0xe6d2b4, 0xd9b8a0, 0xc9c4b8, 0xb8c4cc, 0xe0c9a0, 0xc7a99a], roofs: [0x8a5a44, 0x7c7f84, 0x9a948a, 0x5f7a5a, 0x6e7c88, 0xa06a4c] },   // m32: low-rise infill walls (warm plaster) and roofs (rust tin, concrete, green)
  // ---- people (card t_caeb792c): MPFB-made pedestrians, one skinned mesh each (3.4k tris near, 0.9k far), walking the slice pavements ----
  people: {
    models: 8, count: 36, standers: 10, focus: 75,         // distinct models, walkers + people standing at shop fronts / the bus shelter
    nearMax: 8, nearRange: 34, shadowRange: 14, farRange: 80,  // skinned near copies (max, metres); light copy to here; nobody drawn beyond farRange
    speed: [1.2, 1.5], stride: 1.6, walkClip: 1.2,   // m/s, metres per walk cycle, seconds per walk cycle (timeScale = speed * walkClip / stride)
    edge: [1.3, 2.5],                          // metres from the carriageway edge a walker keeps (pavement lanes)
    pauseEnd: [2, 5], pauseMid: [0.06, 2, 4.5], // seconds waiting at a run end (kerb); chance per run per second to stop in the middle, then seconds
    flee: { range: 9, stepBack: 1.1, speed: 2.6, cool: 6, gap: 1.2 },   // car closer than range (m) and heading at them: step back from the road and shout
    body: 0.38, carMargin: 0.45,               // person radius for the soft barrier (car stops, nobody is hurt), extra margin round the jeepney
    farFrame: 3,                               // far copies animate every Nth frame
    blob: { r: 0.42, alpha: 0.72 },             // soft contact shadow under everybody
    shoutGain: 0.5,
  },
  audio: {
    volume: 0.55, storeKey: 'manila-audio-v1',
    horns: ['CLASSIC HONK', 'JEEPNEY TWO-TONE', 'AIR HORN', 'ICE-CREAM CART'],
    longPressMs: 650,                         // hold the HORN button this long to switch to the next horn
    engine: { idle: 0.05, drive: 0.11, base: 42, perMs: 3.1, gearEvery: 4.5, gearStep: 9, cutoff: 260, cutoffPerMs: 38 },
    tyre: { gain: 0.16, perMs: 0.012, maxMs: 22 },
    rain: { gain: 0.34 }, bed: { gain: 0.05, perCar: 0.012, near: 45 },
    crash: { gain: 0.9 },
    honk: { minGap: 3.5, maxGap: 9, range: 110, ref: 14, gain: 0.5, maxAtOnce: 3 },   // traffic honks: gap between honks (s), audible range (m), full-volume distance (m)
    melody: [392, 440, 523, 440, 392, 330, 392, 0, 392, 440, 523, 587, 523, 440, 392, 0], noteLen: 0.17,   // ice-cream-cart tune (0 = rest)
  },
  // bridges1: map levels. Numbers in metres.
  // Tunnel (OSM tunnel=yes, layer -1): cut-and-cover underpass. Floor = painted asphalt (worn, dark grey), walls/ceiling = precast concrete panels with rain streaks
  // (cool grey), strip lights = warm-white sodium-free LED (always on), portal beam = concrete with an amber lit sign band. Camera judged from 4.5 m up, 9 m back, 55-70 deg lens.
  levels: {
    tunnel: { hw: 3.2, depth: 5.9, ramp: 60, clear: 5.0, slab: 0.45, wall: 0.4, cover: 5.35, light: 1.35, lightGap: 6 },
    // Footbridge (OSM bridge=yes on a footway/pedestrian way that crosses a carriageway): painted steel deck on concrete piers.
    bridge: { drawRange: 240, clear: 6.4, walkClear: 3.4, roofH: 2.55, roofMinLen: 35, thick: 0.32, hw: 1.35, rise: 0.17, run: 0.31, rail: 1.05, pierGap: 15, margin: 1.2, lampGap: 14 },
  },
};

// scene1 finish (card t_6d1e450b): the lamp cones / halos / shafts were tuned for 35 m lamps on one side; the showpiece street has 28 m lamps on both sides, so each light is quieter. ?s1=0 keeps the old values.
if (new URLSearchParams(location.search).get("s1") !== "0") { const A = SETTINGS.air; A.coneOpacity *= 0.55; A.lampGain *= 0.6; A.shaftGain *= 0.6; A.signGain *= 0.8; SETTINGS.spill.gain *= 0.75; }
