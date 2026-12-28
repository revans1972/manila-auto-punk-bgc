// Look settings for the Manila BGC slice. All tunable colours, counts and sizes live here
// so the world can be extended later by changing data, not code.
export const SETTINGS = {
  // slice bounds are implicit: spawn street + first junction (~300 m); do not widen the map
  street: {
    lampSpacing: 35,        // metres between street lamps
    lampOffset: 0.9,        // metres from carriageway edge onto pavement
    lampHeight: 7.2,        // pole height (matches geometry)
    poolSize: 13,            // diameter of the soft road decal
    poolOpacity: 0.8,      // max opacity at night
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
    lampGlow: 0xffcc66,
    pool: 0xffeebb,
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
  // ---- quality levels (card wet): window.__game.quality = high | medium | low; ?q= pins it ----
  quality: {
    autoFps: 40,              // below this fps over the test window, drop one level
    autoWindow: 1.0,          // seconds measured per level (3 levels = 3 s at most)
    guardFps: 26,             // while raining: sustained fps below this drops a level
    levels: {
      high:   { planar: true,  pixelRatio: 2,   rain: 3000, reflectScale: 0.5, streaks: false },
      medium: { planar: false, pixelRatio: 1.5, rain: 1200, streaks: true },
      low:    { planar: false, pixelRatio: 1,   rain: 500,  streaks: true },
    },
  },
  // ---- weather: showers come and go ----
  weather: {
    dryMin: 150, dryMax: 320,   // seconds between showers
    rampUp: 25, holdMin: 60, holdMax: 140, rampDown: 40,
    rainBox: [46, 26, 46],      // metres, rain volume around the camera
    rainSpeed: 17, rainSlant: 2.2, rainLength: 1.1, rainWidth: 1.4,   // m/s, m/s sideways, m, px
    rainAlpha: 0.85,
    lightCut: 0.45,             // directional light loses this share at wet = 1
    fogCut: 0.45,               // fog distance shrinks by this share at wet = 1
    greyFog: 0.5,               // fog colour mixes toward grey by this share at wet = 1
  },
  // ---- road surface ----
  road: {
    dryRough: 0.92, trackRough: 0.74,      // matt dry asphalt; tyre-polished wheel tracks
    wetRough: 0.34, puddleRough: 0.03,     // wet film / standing water
    wetDark: 0.5, puddleDark: 0.3,         // share of brightness lost when wet / in puddles
    puddleThresholdDry: 1.05, puddleThresholdWet: 0.5,   // noise level that holds water (falls as wet rises)
    reflectGain: 1.35, reflectFilm: 0.3,   // mirror strength: puddles = 1, damp film = this share
    grainSlope: 0.5,                       // asphalt grain bump strength
    pavementWetDark: 0.28, pavementWetRough: 0.5,
  },
  // ---- fake light streaks (medium / low) ----
  streaks: { gain: 1.9, width: 1.0, maxDist: 150, fadeFrom: 60, limit: 2600 },
  // ---- dirt at the base of walls and kerbs ----
  dirt: { baseHeight: 1.7, strength: 0.5, kerbStrength: 0.22 },
};
