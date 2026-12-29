// The vehicle ladder (career mode, card t_8df7af71). DATA ONLY - the game reads it, nothing here runs.
// tricycle (owned from the start) -> jeepney -> tuner -> luxury (SUV, saloon, limo) -> supercar. Only the first two have models today;
// the rest are 'coming soon' cards in the garage (soon: true) until their models exist.
// All joke names are invented sound-alikes (Rod, 28 Dec): never a real badge, logo or exact body copy. Badges are drawn in code (badge.js).
// seats: how many people it can carry. The fare multiplier follows the seats: fareK = sqrt(seats / 3), so a tricycle (3) pays x1 per head
// and a jeepney (16) x2.3 per head - and it can take a bigger party. `party` = most people on one ride request (the tricycle crams in more than its seats: the joke).
// drive: multipliers on the base driving numbers in settings.js (vmax top speed, accel, turn = steering rate; 1 = the jeepney).
// price: credits. ladder: 0 start .. 4. class names the race list / ride customers (races + customers per class are later cards).
export const VEHICLES = [
  { id: 'tricycle', cls: 'tricycle', name: 'Tricycle', model: 'tricycle', ladder: 0, price: 0, seats: 3, party: 6, repairK: 0.125, owned: true,
    drive: { vmax: 0.64, accel: 0.78, turn: 1.35 }, customers: 'short cheap hops', note: 'Where everyone starts. Small, nippy, tight turns.' },
  { id: 'jeepney', cls: 'jeepney', name: 'Jeepney', model: 'jeepney', ladder: 1, price: 1800, seats: 16, party: 8, repairK: 1,
    drive: { vmax: 1, accel: 1, turn: 1 }, customers: 'families and market loads', note: 'Faster, bigger, more passengers. Earn it from ride requests.' },
  { id: 'tuner', cls: 'tuner', name: 'Street Tuner', ladder: 2, price: 9000, seats: 4, party: 3, soon: true, repairK: 1.5, badge: { shape: 'bolt', a: '#ff3d7f', b: '#ffd34d' },
    customers: 'night-out crowds', note: 'Low, wide, big wing, under-glow. Coming soon.' },
  { id: 'pooch_aso', cls: 'luxury', name: 'Pooch Aso', ladder: 3, price: 40000, seats: 5, party: 3, soon: true, repairK: 2.5, badge: { shape: 'dog', a: '#2b2f3a', b: '#e8c26a' },
    joke: 'a Porsche, but "aso" is dog', customers: 'rich clients: hotels and offices', note: 'Luxury SUV. Coming soon.' },
  { id: 'fenani_kuneho', cls: 'luxury', name: 'Fenani Kuneho', ladder: 3, price: 70000, seats: 4, party: 3, soon: true, repairK: 3, badge: { shape: 'rabbit', a: '#b3121b', b: '#fff2c4' },
    joke: 'a Ferrari, but "kuneho" is rabbit', customers: 'rich clients', note: 'Luxury saloon. Coming soon.' },
  { id: 'rolls_rice', cls: 'luxury', name: 'Rolls Rice', ladder: 3, price: 120000, seats: 6, party: 4, soon: true, repairK: 4, badge: { shape: 'rice', a: '#eee8d6', b: '#8a6d1f' },
    joke: 'a Rolls-Royce, but made of rice', customers: 'the richest: airport and gala trips', note: 'The limo. Coming soon.' },
  { id: 'lambo_anghel', cls: 'supercar', name: 'Lambo Anghel', ladder: 4, price: 250000, seats: 2, party: 2, soon: true, repairK: 5, badge: { shape: 'angel', a: '#f2b705', b: '#ffffff' },
    joke: 'a Lamborghini, but "anghel" is angel', customers: 'celebrities', note: 'Supercar. Coming soon.' },
];
export const BY_ID = Object.fromEntries(VEHICLES.map(v => [v.id, v]));
/** fare multiplier per head, from the seats */
export const fareK = v => Math.sqrt(v.seats / 3);
export const GARAGE_VEHICLES = VEHICLES;   // the older name
