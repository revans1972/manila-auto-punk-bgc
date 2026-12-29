// Named places for ride drop-offs (card t_8df7af71). Each one is anchored to a REAL street name that exists in the map data (data/city.js,
// OpenStreetMap, c OpenStreetMap contributors), so the player learns the town: the place is found on that street at `at` (0..1 along the
// longest piece of it) and snapped to the nearest road-graph point. Streets without a landmark become 'corner' places automatically
// (two named streets meeting: 'Corner of 26th Street and 9th Avenue') - see rides.js.
// kind picks the passenger chatter / fare mood later (shopping, office, hotel, park, civic, home).
export const PLACES = [
  { name: 'Bonifacio High Street',   street: 'Bonifacio High Street',      at: 0.5,  kind: 'shopping' },
  { name: 'Bonifacio High Street (east end)', street: 'Bonifacio High Street', at: 0.9, kind: 'shopping' },
  { name: 'SM Aura',                 street: 'SM Aura Office Tower Driveway', at: 0.5, kind: 'shopping' },
  { name: 'Gallery Place',           street: 'East Gallery Place Lobby Road', at: 0.5, kind: 'office' },
  { name: 'Gallery Place West',      street: 'West Gallery Place Lobby Road', at: 0.5, kind: 'office' },
  { name: 'Manila American Cemetery', street: 'Manila American Cemetery and Memorial Entrance Road', at: 0.5, kind: 'civic' },
  { name: 'Fiesta Drop-off',         street: 'Fiesta Drop-off',            at: 0.5,  kind: 'shopping' },
  { name: 'McKinley Parkway north',  street: 'McKinley Parkway',           at: 0.15, kind: 'home' },
  { name: 'McKinley Parkway south',  street: 'McKinley Parkway',           at: 0.85, kind: 'home' },
  { name: 'Rizal Drive',             street: 'Rizal Drive',                at: 0.5,  kind: 'office' },
  { name: 'Federacion Drive',        street: 'Federacion Drive',           at: 0.5,  kind: 'home' },
  { name: 'Bonifacio South Street',  street: 'Bonifacio South Street',     at: 0.5,  kind: 'office' },
  { name: 'Carlos P. Garcia Avenue', street: 'Carlos P. Garcia Avenue',    at: 0.5,  kind: 'office' },
  { name: 'Old Lawton Avenue',       street: 'Old Lawton Avenue',          at: 0.5,  kind: 'home' },
  { name: '5th Avenue',              street: '5th Avenue',                 at: 0.5,  kind: 'hotel' },
  { name: '7th Avenue',              street: '7th Avenue',                 at: 0.5,  kind: 'office' },
  { name: '9th Avenue',              street: '9th Avenue',                 at: 0.5,  kind: 'shopping' },
  { name: '11th Avenue',             street: '11th Avenue',                at: 0.5,  kind: 'home' },
  { name: '26th Street',             street: '26th Street',                at: 0.5,  kind: 'home' },
  { name: '28th Street',             street: '28th Street',                at: 0.5,  kind: 'office' },
  { name: '30th Street',             street: '30th Street',                at: 0.5,  kind: 'hotel' },
];
// Passenger names: invented, mixed Filipino first names + nicknames.
export const PASSENGERS = ['Maricel', 'Jun-jun', 'Bong', 'Aileen', 'Tonyo', 'Jenny', 'Carlo', 'Liza', 'Nene', 'Ramon', 'Kath', 'Migs', 'Tita Baby', 'Lolo Ben', 'Rhea', 'Dodong', 'Marites', 'Jomar', 'Bea', 'Kuya Rey'];
