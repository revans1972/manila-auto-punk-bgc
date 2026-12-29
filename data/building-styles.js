// Building styles for Manila (card bs1). Four types, each a rule set that facades.js turns into a finished face.
// Method only (Rod 28 Dec 20:45): faces are built in code from a few types with rules, not one photo per building.
//
// MATERIALS (named; facades.js draws them into one atlas + a mask atlas, R = tintable paint, G = glossy/metal, B = window pane that can light up):
//   painted render      cement render over block, sun-faded pastel, rain streaks under every ledge and sill   rough 0.9  metal 0
//   raw / painted concrete  grey, board-marked, soot and water stains                                           rough 0.9  metal 0
//   galvanised tin      corrugated roller shutters + canopies, slightly rusty                                   rough 0.5  metal 0.35
//   tinted glass        curtain wall panes reflecting the sky (scene environment), dark spandrel panels         rough 0.16 metal 0
//   anodised aluminium  mullions, louvre frames, window grilles (dark steel)                                    rough 0.5  metal 0.35
// LIGHT: daytime sun is warm white from the south-west (daycycle.js) with a blue-grey sky fill; at night a window is lit with a warm
//   tungsten (1.0, 0.74, 0.42), sometimes cool white or TV blue, chosen per window from a hash of its cell + the building seed.
// CAMERA: judged from driver height (1.6 m, 28 deg lens) and from 40 m up looking along a street, 900x350 landscape.

export const STYLES = {
  // a. SHOP ROW, 1-3 floors: open shop front (roller shutter / glass / tin canopy), sign band, louvre windows above, AC, wires, roof tank
  shop: {
    label: 'Shop row', groundH: 4.2, floorH: 3.1, bay: 3.3, groundBays: 2, tileBays: 2, tileFloors: 2, parapet: 0.9,
    ground: ['shopShutter', 'shopGlass', 'shopTin'], upper: ['shopUpA', 'shopUpB'],
    walls: [0xe8c9bd, 0xe6dcae, 0xc3dccb, 0xe9e1c9, 0xbfd3df, 0xd9c2dc, 0xf0b9a0, 0x9fd0c6, 0xcfcfc8, 0xeab0b8],   // sun-faded pastel, cream, pale green, grey
    litUpper: 0.45, litGround: 0.8, acPerFloor: 0.8, canopy: 0.85, tank: 0.7, ledge: 0.3,
  },
  // b. OLD CONCRETE WALK-UP, 3-6 floors: painted concrete, rain streaks, deep reveals, window grilles, small balconies with washing
  walkup: {
    label: 'Concrete walk-up', groundH: 4.0, floorH: 3.0, bay: 3.4, groundBays: 2, tileBays: 2, tileFloors: 2, parapet: 0.9,
    ground: ['walkGroundA', 'walkGroundB'], upper: ['walkUpA', 'walkUpB', 'walkUpC', 'walkUpD'],
    walls: [0xa9a9a4, 0x8f9190, 0xc9c2b2, 0xb9b7aa, 0xd7c9ae, 0xaeb8b0, 0xc8a99c, 0xb7b1a6],   // grey concrete, stained cream, washed-out green
    litUpper: 0.5, litGround: 0.6, acPerFloor: 1.2, balcony: 0.28, washing: 0.6, tank: 0.8, ledge: 1.0,
  },
  // c. GLASS OFFICE TOWER (BGC), 12+ floors: curtain wall of mullions + spandrel bands, double-height lobby with canopy, podium, crown/plant screen
  tower: {
    label: 'Glass office tower', groundH: 7.5, podiumH: 7.5, floorH: 3.9, bay: 1.9, groundBays: 4, tileBays: 4, tileFloors: 2, crownH: 4.5,
    ground: ['towerLobbyA', 'towerLobbyB'], podium: 'towerPod', upper: ['towerCurtainA', 'towerCurtainB', 'towerCurtainC', 'towerCurtainD'], crown: 'towerCrown',
    walls: [0xc9dcec, 0xb4d6c8, 0xe8d3b6, 0xaebccc, 0xd0e4ea, 0xc3c9d6],   // blue, green, bronze, steel, pale teal, smoke glass
    litUpper: 0.5, fins: 1, canopy: 1, slabs: 1,
  },
  // d. CONDO BLOCK, 8-30 floors: repeating balcony bays (glass or bar railing), vertical fins, AC ledges, podium car park with slatted screen
  condo: {
    label: 'Condo block', groundH: 3.6, podiumFloors: 3, floorH: 3.0, bay: 3.8, groundBays: 2, tileBays: 2, tileFloors: 2, parapet: 1.1,
    ground: ['condoGround'], podium: 'condoGround', upper: ['condoUpA', 'condoUpB', 'condoUpC', 'condoUpD'],
    walls: [0xeee8d8, 0xd9d6cc, 0xe3d0b4, 0xcdd6d6, 0xe7c9bd, 0xf3f0e8, 0xb8c4b0, 0xd9bfa2],   // cream, off-white, stone, pale grey-green, terracotta
    litUpper: 0.5, balcony: 0.55, fins: 1, ac: 0.6,
  },
  // e. MALL / BIG RETAIL FRONT (card bs2), 2-4 storeys: long glazed front under a deep sign band, blank cladding panels above, entrance canopy, big roof plant + billboard frames
  //    MATERIALS: tinted glass shopfront (rough 0.16), brushed aluminium canopy + mullions (rough 0.5, metal 0.35), painted cement-board cladding (rough 0.9), rain-streaked at the sign band.
  mall: {
    label: 'Mall front', groundH: 6.2, floorH: 5.6, bay: 7, groundBays: 2, tileBays: 2, tileFloors: 1, parapet: 1.4,
    ground: ['mallFront'], upper: ['mallUp'],
    walls: [0xe9e4d6, 0xd8dde0, 0xf0d9c4, 0xcfe0d8, 0xe6d0d8, 0xdcd8c8],   // cream, grey-white, peach, mint, rose-grey
    litUpper: 0.2, litGround: 0.75, canopy: 1, tank: 0.2, billboard: 0.8, plant: 0.9,
  },
  // f. HOTEL, 6-20 floors: regular window grid with sills, glazed lobby with a deep porte-cochere, plant screen under a lit crown band, a sign on the roof
  //    MATERIALS: painted render with stone-coloured spandrels, bronze-tinted window glass, anodised aluminium canopy on slim columns; crown band is lit glass.
  hotel: {
    label: 'Hotel', groundH: 5.2, floorH: 3.3, bay: 3.3, groundBays: 4, tileBays: 2, tileFloors: 2, parapet: 1.0, crownH: 3.6,
    ground: ['hotelGround'], upper: ['hotelUp'], crown: 'hotelCrown',
    walls: [0xeadcc2, 0xe0d4c4, 0xd9c7a8, 0xece3d0, 0xcdbfae, 0xf1e8d8],   // sand, travertine, warm cream
    litUpper: 0.6, litGround: 0.9, litCrown: 1.0, canopy: 1, plant: 0.8, sign: 1,
  },
  // g. CAR PARK / SERVICE BLOCK, 3-7 decks: open decks (slab edge, solid kerb rail, columns, shadowed parked cars), louvre screens on one side, ramps on the front, stair core
  //    MATERIALS: board-marked raw concrete (rough 0.9), galvanised louvres (rough 0.5, metal 0.35), black shadow inside the decks (cars glimpsed).
  carpark: {
    label: 'Car park', groundH: 3.4, floorH: 3.2, bay: 5, groundBays: 2, tileBays: 2, tileFloors: 1, parapet: 0.9,
    ground: ['carDeck'], upper: ['carDeck'], louvre: 'carLouvre',
    walls: [0xbdbbb2, 0xaaa9a2, 0xc9c5b8, 0xb4b8b4],   // greys
    litUpper: 0.35, litGround: 0.4, ramp: 0.8, plant: 0.4, billboard: 0.3, tank: 0.2,
  },
  // h. SMALL HOUSE / COMPOUND, 1-2 floors: painted block walls, window + door, hip roof of corrugated tin or clay tile, low compound wall with a steel gate, a mango tree in the yard
  //    MATERIALS: painted hollow-block (rough 0.9), galvanised corrugated tin (rough 0.5, metal 0.35) or terracotta tile (rough 0.8), black-painted steel gate.
  house: {
    label: 'Small house', groundH: 3.0, floorH: 2.8, bay: 3.0, groundBays: 2, tileBays: 2, tileFloors: 1, parapet: 0,
    ground: ['houseWall'], upper: ['houseWall'],
    walls: [0xf0d9b0, 0xd9e8cf, 0xe8b9a8, 0xcfe0ea, 0xf3ecd2, 0xe0c9e4, 0xb9d9c9, 0xf1c9a0],   // sun-faded pastel
    litUpper: 0.5, litGround: 0.6, wall: 1.7, tree: 0.7, roofs: ['roofTin', 'roofTile'], rise: 1.5,
  },
};

// which type a building gets: footprint area (m2), height (m), the OSM building= tag (when mapped) and a 0..1 roll from its id
export function pickType(tag, h, area, roll) {
  const t = tag || 'yes';
  const home = /apartments|residential|dormitory|house/.test(t), work = /commercial|retail|office|civic|government|hotel/.test(t);
  if (/parking|garage|transportation/.test(t) && h < 40) return 'carpark';                       // mapped car parks and service blocks
  if (t === 'hotel' && h < 70) return 'hotel';
  if (/^house|guardhouse|detached/.test(t) && h < 12) return 'house';                           // mapped houses
  if (h >= 40 && (work || (t === 'yes' && area > 650 && roll < 0.7))) return 'tower';        // BGC glass: tall + commercial (or big unlabelled)
  if (!home && area > 1400 && h < 30) return 'mall';                                         // wide low block with no flats: mall / big retail front
  if (!home && t === 'yes' && h >= 14 && h < 60 && area > 220 && area < 2800 && roll < 0.24) return roll < 0.14 ? 'hotel' : (h <= 30 ? 'carpark' : 'hotel');   // some big unlabelled mid-rise blocks are hotels and car parks
  if (h >= 22) return (home || t === 'hotel' || roll < 0.5) ? 'condo' : (h >= 34 ? 'tower' : 'condo');   // 8-30 floors of flats
  if (h >= 10.5) return 'walkup';                                                              // 3-6 floors
  if (h < 9.5 && area < 160 && (home || roll < 0.5)) return 'house';                            // small plots: compounds
  return 'shop';                                                                                // 1-3 floors
}
