// Future player vehicles (career mode): data only. The career card reads this; nothing in the game uses it yet.
// All names are invented sound-alike jokes (Rod, 28 Dec): never a real badge, logo or exact body copy. Models: game/models/car_*.glb.
// ladder: tricycle -> jeepney -> luxury -> supercar. price in credits (placeholder numbers, to be tuned by the career card).
export const GARAGE_VEHICLES = [
  { id: 'tricycle',  name: 'Tricycle',        model: 'tricycle', ladder: 0, price: 0,       locked: false, note: 'Where everyone starts.' },
  { id: 'jeepney',   name: 'Jeepney',         model: 'jeepney',  ladder: 1, price: 25000,   locked: false, note: 'Earn it from ride requests.' },
  { id: 'pooch_aso', name: 'Pooch Aso',       model: 'car_suv',    kind: 'suv',    ladder: 2, price: 120000,  locked: true, joke: 'a Porsche, but "aso" is dog', note: 'Luxury SUV.' },
  { id: 'fenani_kuneho', name: 'Fenani Kuneho', model: 'car_saloon', kind: 'saloon', ladder: 2, price: 220000, locked: true, joke: 'a Ferrari, but "kuneho" is rabbit', note: 'Luxury saloon.' },
  { id: 'lambo_anghel',  name: 'Lambo Anghel',  model: 'car_sports', kind: 'sports', ladder: 3, price: 450000, locked: true, joke: 'a Lamborghini, but "anghel" is angel', note: 'Supercar.' },
];
export const BY_ID = Object.fromEntries(GARAGE_VEHICLES.map(v => [v.id, v]));
