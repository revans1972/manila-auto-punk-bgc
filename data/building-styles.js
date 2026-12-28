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
    ground: ['walkGroundA', 'walkGroundB'], upper: ['walkUpA', 'walkUpB', 'walkUpC'],
    walls: [0xa9a9a4, 0x8f9190, 0xc9c2b2, 0xb9b7aa, 0xd7c9ae, 0xaeb8b0, 0xc8a99c, 0xb7b1a6],   // grey concrete, stained cream, washed-out green
    litUpper: 0.5, litGround: 0.6, acPerFloor: 1.2, balcony: 0.28, washing: 0.6, tank: 0.8, ledge: 1.0,
  },
  // c. GLASS OFFICE TOWER (BGC), 12+ floors: curtain wall of mullions + spandrel bands, double-height lobby with canopy, podium, crown/plant screen
  tower: {
    label: 'Glass office tower', groundH: 7.5, podiumH: 7.5, floorH: 3.9, bay: 1.9, groundBays: 4, tileBays: 4, tileFloors: 2, crownH: 4.5,
    ground: ['towerLobbyA', 'towerLobbyB'], podium: 'towerPod', upper: ['towerCurtainA', 'towerCurtainB', 'towerCurtainC'], crown: 'towerCrown',
    walls: [0xc9dcec, 0xb4d6c8, 0xe8d3b6, 0xaebccc, 0xd0e4ea, 0xc3c9d6],   // blue, green, bronze, steel, pale teal, smoke glass
    litUpper: 0.5, fins: 1, canopy: 1, slabs: 1,
  },
  // d. CONDO BLOCK, 8-30 floors: repeating balcony bays (glass or bar railing), vertical fins, AC ledges, podium car park with slatted screen
  condo: {
    label: 'Condo block', groundH: 3.6, podiumFloors: 3, floorH: 3.0, bay: 3.8, groundBays: 2, tileBays: 2, tileFloors: 2, parapet: 1.1,
    ground: ['condoGround'], podium: 'condoGround', upper: ['condoUpA', 'condoUpB', 'condoUpC'],
    walls: [0xeee8d8, 0xd9d6cc, 0xe3d0b4, 0xcdd6d6, 0xe7c9bd, 0xf3f0e8, 0xb8c4b0, 0xd9bfa2],   // cream, off-white, stone, pale grey-green, terracotta
    litUpper: 0.5, balcony: 0.55, fins: 1, ac: 0.6,
  },
};

// which type a building gets: footprint area (m2), height (m), the OSM building= tag (when mapped) and a 0..1 roll from its id
export function pickType(tag, h, area, roll) {
  const t = tag || 'yes';
  const home = /apartments|residential|dormitory|house/.test(t), work = /commercial|retail|office|civic|government|hotel/.test(t);
  if (h >= 40 && (work || (t === 'yes' && area > 650 && roll < 0.7))) return 'tower';        // BGC glass: tall + commercial (or big unlabelled)
  if (h >= 22) return (home || t === 'hotel' || roll < 0.5) ? 'condo' : (h >= 34 ? 'tower' : 'condo');   // 8-30 floors of flats
  if (h >= 10.5) return 'walkup';                                                              // 3-6 floors
  return 'shop';                                                                                // 1-3 floors
}
