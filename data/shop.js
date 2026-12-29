// Garage shop items (credits only - no real money anywhere). One row per item; the game reads these, nothing else knows the prices.
// effect keys (multipliers unless noted): accel, vmax (engine), brake (brakes), turn (tyres: steering), grip (tyres: less slowdown off the road),
// horns (bool: unlocks the air horn and ice-cream cart), glow (bool: unlocks underglow lights), volume (sound system: master volume).
// Later paid add-on packs would be more rows here with `pack: true`; there is no payment code in this build.
export const SHOP = [
  { id: 'engine',   name: 'TUNED ENGINE',   blurb: 'Quicker off the line, higher top speed', price: 650, effect: { accel: 1.2, vmax: 1.07 } },
  { id: 'brakes',   name: 'SPORT BRAKES',   blurb: 'Stops in a shorter distance',            price: 350, effect: { brake: 1.35 } },
  { id: 'tyres',    name: 'GRIP TYRES',     blurb: 'Sharper steering, less drag off the road', price: 450, effect: { turn: 1.15, grip: 1.6 } },
  { id: 'horns',    name: 'HORN SET',       blurb: 'Unlocks AIR HORN and ICE-CREAM CART',     price: 150, effect: { horns: true } },
  { id: 'underglow', name: 'UNDER-GLOW',    blurb: 'Neon lights under the jeepney',           price: 400, effect: { glow: true } },
  { id: 'sound',    name: 'SOUND SYSTEM',   blurb: 'Louder engine, horn and street',          price: 500, effect: { volume: 1.3 } },
];
