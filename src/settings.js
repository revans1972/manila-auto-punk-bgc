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
  }
};
